import { describe, expect, it } from 'vitest';
import {
  LikeC4Mutator, type ViewFlowAddress, type ViewFlowPartSpec, type ViewFlowSpec, type ViewFlowTitlePatch,
} from '../../src/index.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import type { ViewFlowInfo, ViewStepStatementInfo } from '../../src/query/types.js';
import { linkedViewReferences, observeDynamicFlow, type LikeC4FlowNode } from '../helpers/likec4-model.js';
import { expectFlowTree } from '../helpers/view-writes.js';

const SOURCE = `specification {
  element system
}
model {
  a = system {
    inner = system
  }
  b = system
  c = system
  d = system
}
views {
`;
const stable = '    d -> a\n';
const workspace = (body: string, declaration = '  dynamic view d {\n', suffix = '  }\n}\n') => ({
  'main.c4': SOURCE + declaration + body + suffix,
  'separate.c4': 'views {\n  dynamic view later\n  view index { include * }\n}\n',
});
type Files = ReturnType<typeof workspace>;
type Node = LikeC4FlowNode<{ source: string; target: string }>;
const hop = (source: string, target: string): Node => ({ type: 'step', step: { source, target } });
const ah = { source: 'a', target: 'b' };
const bh = { source: 'b', target: 'c' };
const ch = { source: 'c', target: 'd' };
const together = { timeout: 120_000 };

function flow(m: LikeC4Mutator, index = 0): ViewFlowInfo {
  return asFlow(m.getView('d')!.steps![index]!);
}

function asFlow(entry: ViewStepStatementInfo): ViewFlowInfo {
  expect(entry).toMatchObject({ type: 'opaque', flow: expect.any(Object) });
  return (entry as Extract<ViewStepStatementInfo, { type: 'opaque' }>).flow!;
}

function rejects(m: LikeC4Mutator, field: string, write: () => unknown): void {
  const files = m.serialize();
  const before = m.listViews();
  let failure: unknown;
  try {
    write();
  } catch (error) {
    failure = error;
  }
  expect(failure).toBeInstanceOf(InvalidWriteError);
  expect(failure).toHaveProperty('field', field);
  expect(m.serialize()).toEqual(files);
  expect(m.listViews()).toEqual(before);
}

async function model(files: Files, computed: Node[], parsed = computed): Promise<void> {
  const result = await observeDynamicFlow(files, 'd');
  expect(result.diagnostics).toEqual([]);
  expectFlowTree(result.parsed, parsed, 'parsed hierarchy');
  expectFlowTree(result.computed, computed, 'computed hierarchy');
}

describe('authoring written flow statements and parts', together, () => {
  it.each([
    { keyword: 'opt', title: 'Choice' }, { keyword: 'loop', title: undefined }, { keyword: 'break', title: 'Stop' },
  ] as const)('creates a root $keyword at its statement boundary', async ({ keyword, title }) => {
    const tail = '    autoLayout LeftRight\n';
    const m = LikeC4Mutator.fromFiles(workspace('    include a\n' + stable + tail));
    const result = m.addViewFlow('d', [1], { keyword, title, statements: [ah] });
    const expected = workspace('    include a\n' + stable + `    ${keyword}${title ? ` '${title}'` : ''} {\n      a -> b\n    }\n` + tail);
    expect(result.changedFiles).toEqual(['main.c4']);
    expect(m.serialize()).toEqual(expected);
    expect(flow(m, 1)).toMatchObject({ keyword, path: [1], statements: [{ path: [1, 0], text: 'a -> b' }] });
    await model(expected, [hop('d', 'a'), { type: keyword, title, children: [hop('a', 'b')] }]);
  });

  it('opens a bodyless view with ordered repeated alternative branches', async () => {
    const input = workspace('', '  dynamic view d\n', '}\n');
    const m = LikeC4Mutator.fromFiles(input);
    m.addViewFlow('d', [0], { keyword: 'alt', title: 'Checkout outcome', parts: [
      { keyword: 'if', statements: [ah] }, { keyword: 'if', statements: [bh] },
      { keyword: 'when', statements: [ch] }, { keyword: 'when', statements: [ah] },
      { keyword: 'else', statements: [bh] },
    ] });
    const expected = workspace(`    alt 'Checkout outcome' {
      if {
        a -> b
      }
      if {
        b -> c
      }
      when {
        c -> d
      }
      when {
        a -> b
      }
      else {
        b -> c
      }
    }
`);
    expect(m.serialize()).toEqual(expected);
    await model(expected, [{ type: 'alt', title: 'Checkout outcome', children: [
      { type: 'alt-if', children: [hop('a', 'b')] }, { type: 'alt-if', children: [hop('b', 'c')] },
      { type: 'alt-when', children: [hop('c', 'd')] }, { type: 'alt-when', children: [hop('a', 'b')] },
      { type: 'alt-else', children: [hop('b', 'c')] },
    ] }]);
  });

  it.each([
    { name: 'primary only', parts: {}, handlers: '', children: [] },
    { name: 'with catch', parts: { catch: { title: 'Retry', statements: [bh] } }, handlers: " catch 'Retry' {\n          b -> c\n        }",
      children: [{ type: 'try-catch', title: 'Retry', children: [hop('b', 'c')] }] },
    { name: 'with finally', parts: { finally: { statements: [ch] } }, handlers: ' finally {\n          c -> d\n        }',
      children: [{ type: 'try-finally', children: [hop('c', 'd')] }] },
    { name: 'with both handlers', parts: { finally: { statements: [ch] }, catch: { statements: [bh] } },
      handlers: ' catch {\n          b -> c\n        } finally {\n          c -> d\n        }',
      children: [{ type: 'try-catch', children: [hop('b', 'c')] }, { type: 'try-finally', children: [hop('c', 'd')] }] },
  ] satisfies Array<{ name: string; parts: Partial<Extract<ViewFlowSpec, { keyword: 'try' }>>; handlers: string; children: Node[] }>)(
    'creates an indirect parallel and nested try $name', async ({ parts, handlers, children }) => {
      const m = LikeC4Mutator.fromFiles(workspace('    par {\n      d -> a\n    }\n'));
      m.addViewFlow('d', [0, 1], { keyword: 'opt', statements: [
        { keyword: 'parallel', statements: [ah] }, { keyword: 'try', title: 'Work', statements: [ah], ...parts },
      ] });
      const expected = workspace(`    par {
      d -> a
      opt {
        parallel {
          a -> b
        }
        try 'Work' {
          a -> b
        }${handlers}
      }
    }
`);
      expect(m.serialize()).toEqual(expected);
      await model(expected, [{ type: 'par', children: [hop('d', 'a'), { type: 'opt', children: [
        { type: 'par', children: [hop('a', 'b')] },
        { type: 'try', children: [{ type: 'try-block', title: 'Work', children: [hop('a', 'b')] }, ...children] },
      ] }] }]);
    },
  );

  it('inserts an authored flow before an inline statement', async () => {
    const m = LikeC4Mutator.fromFiles(workspace(' d -> a ', '  dynamic view d {', '}\n}\n'));
    m.addViewFlow('d', [0], { keyword: 'opt', statements: [ah] });
    const expected = workspace('    opt {\n      a -> b\n    }\n    d -> a\n');
    expect(m.serialize()).toEqual(expected);
    await model(expected, [{ type: 'opt', children: [hop('a', 'b')] }, hop('d', 'a')]);
  });

  it('inserts branches at an index and appends at the written length', async () => {
    const m = LikeC4Mutator.fromFiles(workspace("    alt {\n      when 'First' { a -> b }\n      when 'Last' { d -> a }\n    }\n"));
    m.addViewFlowPart('d', [0, 1], { keyword: 'if', title: 'Middle', statements: [bh] });
    m.addViewFlowPart('d', [0, 3], { keyword: 'when', statements: [ch] });
    m.addViewFlowPart('d', [0, 4], { keyword: 'else', statements: [ah] });
    const expected = workspace(`    alt {
      when 'First' { a -> b }
      if 'Middle' {
        b -> c
      }
      when 'Last' { d -> a }
      when {
        c -> d
      }
      else {
        a -> b
      }
    }
`);
    expect(m.serialize()).toEqual(expected);
    expect(flow(m).parts[2]).toMatchObject({ path: [0, 2], text: "when 'Last' { d -> a }" });
    await model(expected, [{ type: 'alt', children: [
      { type: 'alt-when', title: 'First', children: [hop('a', 'b')] },
      { type: 'alt-if', title: 'Middle', children: [hop('b', 'c')] },
      { type: 'alt-when', title: 'Last', children: [hop('d', 'a')] },
      { type: 'alt-when', children: [hop('c', 'd')] },
      { type: 'alt-else', children: [hop('a', 'b')] },
    ] }]);
  });

  it.each(['catch', 'finally'] as const)('inserts %s in the try’s handler order', async (keyword) => {
    const primary = "    try 'Primary' { a -> b } // primary tail\n";
    const existing = keyword === 'catch'
      ? "    // keep with finally\n    finally 'Close' { c -> d }\n"
      : "    // keep with catch\n    catch 'Catch' { b -> c }\n";
    const added = keyword === 'catch' ? '    catch {\n      b -> c\n    }\n' : '    finally {\n      c -> d\n    }\n';
    const m = LikeC4Mutator.fromFiles(workspace(primary + existing + stable));
    const part = { keyword, statements: [keyword === 'catch' ? bh : ch] };
    m.addViewFlowPart('d', [0], part);
    const expected = workspace(primary + (keyword === 'catch' ? added + existing : existing + added) + stable);
    expect(m.serialize()).toEqual(expected);
    expect(flow(m).parts.map(({ keyword, path }) => [keyword, path])).toEqual([
      ['try', [0, 0]], ['catch', [0, 1]], ['finally', [0, 2]],
    ]);
    const tryFlow: Node = { type: 'try', children: [
      { type: 'try-block', title: 'Primary', children: [hop('a', 'b')] },
      { type: 'try-catch', title: keyword === 'finally' ? 'Catch' : undefined, children: [hop('b', 'c')] },
      { type: 'try-finally', title: keyword === 'catch' ? 'Close' : undefined, children: [hop('c', 'd')] },
    ] };
    await model(expected, [tryFlow, hop('d', 'a')]);

    const inline = keyword === 'catch'
      ? "    try 'Primary' { a -> b } finally 'Close' { c -> d } d -> a\n"
      : "    try 'Primary' { a -> b } catch 'Catch' { b -> c } d -> a\n";
    const inlineMutator = LikeC4Mutator.fromFiles(workspace(inline));
    inlineMutator.addViewFlowPart('d', [0], part);
    const inlineExpected = workspace(keyword === 'catch'
      ? "    try 'Primary' { a -> b } catch {\n      b -> c\n    } finally 'Close' { c -> d } d -> a\n"
      : "    try 'Primary' { a -> b } catch 'Catch' { b -> c } finally {\n      c -> d\n    } d -> a\n");
    expect(inlineMutator.serialize()).toEqual(inlineExpected);
    await model(inlineExpected, [tryFlow, hop('d', 'a')]);
  });
});

const PRIMARY = "    try 'Primary' { a -> b }\n";
const CATCH = "    catch 'Catch' { b -> inner }\n";
const FINALLY = "    finally 'Close' { inner -> c }\n";
const beforeCatch = '    // preceding catch\n';
const beforeFinally = '    // preceding finally\n';
const handlers = () => workspace(PRIMARY + beforeCatch + CATCH + beforeFinally + FINALLY + stable);

describe('title editing and strict authoring', together, () => {
  it('patches exact titles with omission, null and plain string quoting', async () => {
    const original = workspace("    opt 'Choice' { d -> a }\n" + PRIMARY + beforeCatch + CATCH + beforeFinally + FINALLY);
    const m = LikeC4Mutator.fromFiles(original);
    const flowText = "opt 'Choice' { d -> a }";
    const catchText = "catch 'Catch' { b -> inner }";
    rejects(m, 'text', () => m.updateViewFlow('d', { path: [0], text: flowText + ' ' }, { title: '' }));
    rejects(m, 'text', () => m.updateViewFlowPart('d', { path: [1, 1], text: catchText + ' ' }, { title: 'Recovered' }));
    expect(m.updateViewFlow('d', { path: [0], text: flowText }, {}).changedFiles).toEqual([]);
    expect(m.updateViewFlowPart('d', { path: [1, 1], text: catchText }, {}).changedFiles).toEqual([]);
    expect(m.updateViewFlow('d', { path: [0], text: flowText }, { title: 'Choice' }).changedFiles).toEqual([]);
    expect(m.updateViewFlowPart('d', { path: [1, 1], text: catchText }, { title: 'Catch' }).changedFiles).toEqual([]);
    expect(m.serialize()).toEqual(original);

    expect(m.updateViewFlow('d', { path: [0], text: flowText }, { title: '' }).changedFiles).toEqual(['main.c4']);
    const title = "A 'quote' and \"quote\" \\ next\rline\nend";
    const writtenTry = String.raw`try 'A \'quote\' and "quote" \\ next\rline\nend' { a -> b }`;
    m.updateViewFlow('d', { path: [1] }, { title });
    m.updateViewFlowPart('d', { path: [1, 1], text: catchText }, { title: null });
    m.updateViewFlowPart('d', { path: [1, 2], text: "finally 'Close' { inner -> c }" }, { title: 'Done' });
    const expected = workspace(
      `    opt '' { d -> a }\n    ${writtenTry}\n` +
      beforeCatch + '    catch { b -> inner }\n' + beforeFinally + "    finally 'Done' { inner -> c }\n",
    );
    expect(m.serialize()).toEqual(expected);
    expect(flow(m).title).toBe('');
    expect(flow(m, 1).title).toBe(title);
    expect(flow(m, 1).parts.map(({ title, text }) => [title, text])).toEqual([
      [title, writtenTry],
      [undefined, 'catch { b -> inner }'], ['Done', "finally 'Done' { inner -> c }"],
    ]);
    expect(m.updateViewFlowPart('d', { path: [1, 1], text: 'catch { b -> inner }' }, { title: null }).changedFiles).toEqual([]);
    expect(m.serialize()).toEqual(expected);

    const parts: Node[] = [
      { type: 'try-block', title, children: [hop('a', 'b')] },
      { type: 'try-catch', children: [hop('b', 'a.inner')] },
      { type: 'try-finally', title: 'Done', children: [hop('a.inner', 'c')] },
    ];
    await model(expected,
      [{ type: 'opt', children: [hop('d', 'a')] }, { type: 'try', children: parts }],
      [{ type: 'opt', title: '', children: [hop('d', 'a')] }, { type: 'try', children: parts }],
    );

    m.updateViewFlowPart('d', { path: [1, 0] }, { title: null });
    expect(m.serialize()).toEqual(workspace(
      "    opt '' { d -> a }\n    try { a -> b }\n" + beforeCatch + '    catch { b -> inner }\n' + beforeFinally +
      "    finally 'Done' { inner -> c }\n",
    ));

    const nested = "    opt {\n      alt {\n        when 'First' { a -> b }\n        when 'Second' { b -> c }\n      }\n    }\n";
    const nestedTitle = LikeC4Mutator.fromFiles(workspace(stable + nested));
    expect(nestedTitle.updateViewFlowPart('d', { path: [1, 0, 1], text: "when 'Second' { b -> c }" }, { title: 'Revised' }).changedFiles).toEqual(['main.c4']);
    expect(nestedTitle.serialize()).toEqual(workspace(stable + nested.replace("'Second'", "'Revised'")));
    expect(asFlow(flow(nestedTitle, 1).statements[0]!).parts.map(({ path, title }) => [path, title])).toEqual([
      [[1, 0, 0], 'First'], [[1, 0, 1], 'Revised'],
    ]);
  });

  it('rejects malformed bodies and title inputs at the exact field while preserving the workspace', () => {
    const prefix = '    par { d -> a }\n    alt { when { a -> b } }\n';
    const m = LikeC4Mutator.fromFiles(workspace(prefix + PRIMARY + CATCH + stable));
    const flowWrite = (value: unknown, path = [0]) => () => m.addViewFlow('d', path, value as ViewFlowSpec);
    const partWrite = (value: unknown, path = [1, 1]) => () => m.addViewFlowPart('d', path, value as ViewFlowPartSpec);
    const updateFlow = (address: unknown, patch: unknown) => () => m.updateViewFlow('d', address as ViewFlowAddress, patch as ViewFlowTitlePatch);
    const updatePart = (path: number[]) => () => m.updateViewFlowPart('d', { path }, {});
    const removePart = (address: unknown) => () => m.removeViewFlowPart('d', address as ViewFlowAddress);
    const badTitle = '\uD800';
    const authoredOpt: ViewFlowSpec = { keyword: 'opt', statements: [ah] };
    const authoredHandler: ViewFlowPartSpec = { keyword: 'finally', statements: [bh] };
    const authoredBranch: ViewFlowPartSpec = { keyword: 'when', statements: [ah] };
    const recursiveOpt: ViewFlowSpec = { keyword: 'opt', statements: [] };
    recursiveOpt.statements.push(recursiveOpt);
    const leafWithExtra = { ...ah, extra: 3 };
    const unresolvedLeaf = { ...ah, target: 'missing' };
    const checks: Array<[string, () => unknown]> = [
      ['flow.title', flowWrite({ keyword: 'opt', title: badTitle, statements: [ah] })],
      ['part.title', partWrite({ keyword: 'else', title: badTitle, statements: [ah] })],
      ['patch.title', () => m.updateViewFlow('d', { path: [0] }, { title: badTitle })],
      ['patch.title', () => m.updateViewFlowPart('d', { path: [2, 1] }, { title: badTitle })],
      ['flow.title', flowWrite({ keyword: 'opt', title: null, statements: [ah] })],
      ['flow.keyword', flowWrite({ keyword: 'when', statements: [ah] })],
      ['flow.keyword', flowWrite({ keyword: 'parallel', statements: [ah] }, [0, 1])],
      ['part.keyword', partWrite({ keyword: 'catch', statements: [bh] }, [2])],
      ['path', partWrite({ keyword: 'if', statements: [ah] }, [0, 1])],
      ['path[1]', partWrite({ keyword: 'when', statements: [ah] }, [1, 0.5])],
      ['path[1]', partWrite({ keyword: 'when', statements: [ah] }, [1, -1])],
      ['path[1]', flowWrite(authoredOpt, [0, -1])],
      ['path', flowWrite(authoredOpt, [9])],
      ['path', flowWrite(authoredOpt, [1, 1])],
      ['path', partWrite(authoredHandler, [0])],
      ['path', partWrite(authoredHandler, [0, 3])],
      ['path', partWrite(authoredBranch, [0])],
      ['path', partWrite(authoredBranch, [2, 1])],
      ['flow', flowWrite([])],
      ['flow', flowWrite(null)],
      ['flow', flowWrite('opt')],
      ['address', updateFlow(null, { title: 'Kept' })],
      ['address.extra', updateFlow({ path: [0], extra: true }, { title: 'Kept' })],
      ['address.path', updateFlow({ path: [] }, { title: 'Kept' })],
      ['address.text', updateFlow({ path: [0], text: 1 }, { title: 'Kept' })],
      ['address', updateFlow({ path: [0, 0] }, {})],
      ['address.path', updatePart([0, 0])],
      ['address.path', updatePart([9, 0])],
      ['address', removePart(null)],
      ['address.extra', removePart({ path: [2, 1], extra: true })],
      ['address.path', removePart({ path: [0, 0] })],
      ['address', removePart({ path: [2, 0] })],
      ['patch', updateFlow({ path: [0] }, null)],
      ['flow.statements[0]', flowWrite(recursiveOpt)],
      ['flow.title', flowWrite({ keyword: 'alt', title: 3, parts: [{ keyword: 'if', statements: [ah] }] })],
      ['flow.parts', flowWrite({ keyword: 'alt', parts: {} })],
      ['flow.parts', flowWrite({ keyword: 'alt', parts: [] })],
      ['flow.parts[0].statements[0].extra', flowWrite({ keyword: 'alt', parts: [{ keyword: 'if', statements: [{ ...ah, extra: 3 }] }] })],
      ['flow.parts[0].keyword', flowWrite({ keyword: 'alt', parts: [{ keyword: 'catch', statements: [ah] }] })],
      ['flow.statements[0].extra', flowWrite({ keyword: 'try', statements: [leafWithExtra] })],
      ['flow.catch.extra', flowWrite({ keyword: 'try', statements: [ah], catch: { statements: [bh], extra: 3 } })],
      ['flow.catch.statements[0].extra', flowWrite({ keyword: 'try', statements: [ah], catch: { statements: [leafWithExtra] } })],
      ['flow.statements[0].extra', flowWrite({ keyword: 'opt', statements: [leafWithExtra] })],
      ['flow.catch.keyword', flowWrite({ keyword: 'try', statements: [ah], catch: { keyword: 'catch', statements: [bh] } })],
      ['flow.statements', flowWrite({ keyword: 'opt', statements: [] })],
      ['flow.statements', flowWrite({ keyword: 'opt', statements: {} })],
      ['flow.statements[0].target', flowWrite({ keyword: 'opt', statements: [unresolvedLeaf] })],
      ['flow.parts[0].statements[0].target', flowWrite({ keyword: 'alt', parts: [{ keyword: 'when', statements: [unresolvedLeaf] }] })],
      ['flow.finally.statements', flowWrite({ keyword: 'try', statements: [ah], finally: { statements: [] } })],
      ['part.statements', partWrite({ keyword: 'when', statements: [] })],
      ['part.statements', partWrite({ keyword: 'finally', statements: [] }, [2])],
      ['patch.extra', () => m.updateViewFlow('d', { path: [0] }, { extra: 'wrong' } as ViewFlowTitlePatch)],
    ];
    for (const [field, write] of checks) rejects(m, field, write);

    const inMemorySource = workspace(`    opt '${badTitle}' { a -> b }\n`);
    const inMemory = LikeC4Mutator.fromFiles(inMemorySource);
    expect(flow(inMemory).title).toBe(badTitle);
    rejects(inMemory, 'patch.title', () => inMemory.updateViewFlow('d', { path: [0] }, { title: badTitle }));
    expect(inMemory.serialize()).toEqual(inMemorySource);

    expect(m.updateViewFlow('d', { path: [0], text: 'par { d -> a }' }, { title: 'Kept' }).changedFiles).toEqual(['main.c4']);
    expect(m.serialize()).toEqual(workspace(prefix.replace('par {', "par 'Kept' {") + PRIMARY + CATCH + stable));

    const brokenSource = workspace(prefix + PRIMARY + CATCH + stable, undefined, '  }\n}\n}\n');
    const broken = LikeC4Mutator.fromFiles(brokenSource);
    expect(broken.validate()).not.toHaveLength(0);
    expect(broken.getView('d')!.steps!.map(({ path, type }) => [path, type])).toEqual([
      [[0], 'parallel'], [[1], 'opaque'], [[2], 'opaque'], [[3], 'step'],
    ]);
    const writes: Array<[string, () => unknown]> = [
      ['patch.title', () => broken.updateViewFlow('d', { path: [0] }, { title: 'New' })],
      ['patch', () => broken.updateViewStep('d', { path: [0, 0] }, { title: 'New' })],
      ['to', () => broken.moveViewStep('d', { path: [3] }, [0])],
      ['address', () => broken.removeViewFlowPart('d', { path: [2, 1] })],
      ['statements', () => broken.addViewParallel('d', { steps: [bh] })],
      ['flow', () => broken.addViewFlow('d', [3], authoredOpt)],
    ];
    for (const [field, write] of writes) rejects(broken, field, write);
    expect(broken.serialize()).toEqual(brokenSource);
  });

  it('allows safe title changes in diagnosed source and with diagnostics confined to another file', async () => {
    const loose = "    when 'Loose' { b -> inner }\n";
    const before = workspace(loose + stable);
    const m = LikeC4Mutator.fromFiles(before);
    m.updateViewFlow('d', { path: [0], text: "when 'Loose' { b -> inner }" }, { title: 'Kept' });
    const expected = workspace(loose.replace('Loose', 'Kept') + stable);
    expect(m.serialize()).toEqual(expected);
    for (const files of [before, expected]) {
      const observed = await observeDynamicFlow(files, 'd');
      expectFlowTree(observed.computed, [hop('d', 'a')], 'loose branch is excluded');
      const offset = files['main.c4'].indexOf('when ');
      expect(observed.diagnostics.map(({ file, severity, offset, end }) => [file, severity, offset, end])).toEqual([
        ['main.c4', 1, offset, offset + 'when'.length],
      ]);
      const links = await linkedViewReferences(files);
      expect(links.filter(({ view, role }) => view === 'd' && role === 'step').map(({ text, target }) => [text, target])).toEqual([
        ['b', { model: 'b' }], ['inner', { model: 'a.inner' }], ['d', { model: 'd' }], ['a', { model: 'a' }],
      ]);
    }
    const split = { ...workspace("    opt 'Old' { a -> b }\n"), 'separate.c4': 'views { dynamic view other { when { a -> b } } }\n' };
    const separate = LikeC4Mutator.fromFiles(split);
    expect(separate.updateViewFlow('d', { path: [0] }, { title: 'New' }).changedFiles).toEqual(['main.c4']);
    expect(separate.serialize()).toEqual({ ...split, 'main.c4': workspace("    opt 'New' { a -> b }\n")['main.c4'] });
    const observed = await observeDynamicFlow(separate.serialize() as Files, 'd');
    expect(observed.diagnostics.map(({ file }) => file)).toEqual(['separate.c4']);

    const unclosed = workspace('    alt { when { d -> a } when { a -> b', undefined, '');
    const partial = LikeC4Mutator.fromFiles(unclosed);
    expect(flow(partial).parts[1]).toMatchObject({ keyword: 'when', path: [0, 1] });
    expect(flow(partial).parts[1]).not.toHaveProperty('text');
    rejects(partial, 'path', () => partial.addViewFlowPart('d', [0, 1], { keyword: 'when', statements: [bh] }));
    rejects(partial, 'address', () => partial.removeViewFlowPart('d', { path: [0, 1] }));
    rejects(partial, 'from', () => partial.moveViewStep('d', { path: [0, 1, 0] }, [0]));
    expect(partial.serialize()).toEqual(unclosed);

    const unclosedTry = workspace('    try { a -> b', undefined, '');
    const partialTry = LikeC4Mutator.fromFiles(unclosedTry);
    expect(flow(partialTry).parts[0]).toMatchObject({ keyword: 'try', path: [0, 0] });
    expect(flow(partialTry).parts[0]).not.toHaveProperty('text');
    rejects(partialTry, 'path', () => partialTry.addViewFlowPart('d', [0], { keyword: 'finally', statements: [bh] }));
    expect(partialTry.serialize()).toEqual(unclosedTry);
  });
});

describe('explicit and implicit flow removal', together, () => {
  it.each([
    { keyword: 'catch', index: 1, selected: CATCH, remaining: 'finally', remainingLine: FINALLY,
      remainingNode: { type: 'try-finally', title: 'Close', children: [hop('a.inner', 'c')] } },
    { keyword: 'finally', index: 2, selected: FINALLY, remaining: 'catch', remainingLine: CATCH,
      remainingNode: { type: 'try-catch', title: 'Catch', children: [hop('b', 'a.inner')] } },
  ] satisfies Array<{ keyword: string; index: number; selected: string; remaining: string; remainingLine: string; remainingNode: Node }>)(
    'removes $keyword explicitly or when its last leaf is deleted', async ({ keyword, index, selected, remaining, remainingLine, remainingNode }) => {
      const before = handlers();
      const expected = keyword === 'catch'
        ? workspace(PRIMARY + beforeCatch + beforeFinally + FINALLY + stable)
        : workspace(PRIMARY + beforeCatch + CATCH + beforeFinally + stable);
      const written = selected.trim();
      for (const route of ['part', 'leaf']) {
        const m = LikeC4Mutator.fromFiles(before);
        rejects(m, 'text', () => m.removeViewFlowPart('d', { path: [0, index], text: written + ' ' }));
        const result = route === 'part'
          ? m.removeViewFlowPart('d', { path: [0, index], text: written })
          : m.removeViewStep('d', { path: [0, index, 0] });
        expect(result.changedFiles).toEqual(['main.c4']);
        if (route === 'part') expect(result).not.toHaveProperty('implicitFlowRemovals');
        else expect(result.implicitFlowRemovals).toEqual([{ kind: keyword, view: 'd', path: [0, index] }]);
        expect(m.serialize()).toEqual(expected);
        expect(flow(m).parts.map(({ path, keyword, text }) => [path, keyword, text])).toEqual([
          [[0, 0], 'try', PRIMARY.trim()], [[0, 1], remaining, remainingLine.trim()],
        ]);
      }
      await model(expected, [{ type: 'try', children: [
        { type: 'try-block', title: 'Primary', children: [hop('a', 'b')] }, remainingNode,
      ] }, hop('d', 'a')]);
      const occurrences = (await linkedViewReferences(expected)).filter(({ view, role }) => view === 'd' && role === 'step');
      expect(occurrences.map(({ text, target }) => [text, target])).toEqual([
        ['a', { model: 'a' }], ['b', { model: 'b' }],
        ...(keyword === 'catch' ? [['inner', { model: 'a.inner' }], ['c', { model: 'c' }]] : [['b', { model: 'b' }], ['inner', { model: 'a.inner' }]]),
        ['d', { model: 'd' }], ['a', { model: 'a' }],
      ]);
    },
  );

  it('removes an empty try only after checking whether handlers survive the selection', async () => {
    const m = LikeC4Mutator.fromFiles(workspace(PRIMARY + stable));
    expect(m.removeViewStep('d', { path: [0, 0, 0] }).implicitFlowRemovals).toEqual([
      { kind: 'try', view: 'd', path: [0] },
    ]);
    expect(m.serialize()).toEqual(workspace(stable));
    const kept = LikeC4Mutator.fromFiles(workspace(PRIMARY + '    finally { } \n' + stable));
    rejects(kept, 'address', () => kept.removeViewStep('d', { path: [0, 0, 0] }));
    expect(kept.removeViewStep('d', { path: [0] })).not.toHaveProperty('implicitFlowRemovals');
    expect(kept.serialize()).toEqual(workspace(stable));
    await model(workspace(stable), [hop('d', 'a')]);

    const finallyAfter = ' finally { c -> d }\n';
    const excluded = workspace('    try { missing -> b }' + finallyAfter + stable);
    const before = await observeDynamicFlow(excluded, 'd');
    expect(before.edgeEndpoints).toEqual([['d', 'a']]);
    const recovered = LikeC4Mutator.fromFiles(excluded);
    const cleanup = recovered.removeViewStep('d', { path: [0, 0, 0] });
    expect(cleanup.changedFiles).toEqual(['main.c4']);
    expect(cleanup.removedParallelBlocks).toEqual([]);
    expect(cleanup).not.toHaveProperty('implicitFlowRemovals');
    const expected = workspace('    try { }' + finallyAfter + stable);
    expect(recovered.serialize()).toEqual(expected);
    expect(flow(recovered).parts).toMatchObject([
      { keyword: 'try', path: [0, 0], statements: [] },
      { keyword: 'finally', path: [0, 1], inModel: false, statements: [{ text: 'c -> d' }] },
    ]);
    await model(expected, [hop('d', 'a')]);
  });

  it('preserves source in a suppressed finally and refuses the same removal in an active finally', async () => {
    const final = '    finally {\n      b -> c\n      opt { }\n    }\n';
    const before = workspace('    try { }\n' + final + stable);
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.removeViewStep('d', { path: [0, 1, 0] })).not.toHaveProperty('implicitFlowRemovals');
    const expected = workspace('    try { }\n    finally {\n      opt { }\n    }\n' + stable);
    expect(m.serialize()).toEqual(expected);
    expect(flow(m).parts[1]).toMatchObject({ path: [0, 1], inModel: false, statements: [{ path: [0, 1, 0], text: 'opt { }' }] });
    await model(before, [hop('d', 'a')]);
    await model(expected, [hop('d', 'a')]);

    const active = workspace(PRIMARY + final + stable);
    const kept = LikeC4Mutator.fromFiles(active);
    rejects(kept, 'address', () => kept.removeViewStep('d', { path: [0, 1, 0] }));
    await model(active, [{ type: 'try', children: [
      { type: 'try-block', title: 'Primary', children: [hop('a', 'b')] },
      { type: 'try-finally', children: [hop('b', 'c')] },
    ] }, hop('d', 'a')]);
  });

  it('removes only the selected branch, rejecting loss of an alternative with written siblings', async () => {
    const start = stable + '    // outside choice\n    opt {\n      alt {\n';
    const end = '      }\n    }\n    // outside trailing\n';
    const selected = "        if 'Chosen' { a -> b }\n";
    const surviving = "        else 'Kept' { b -> c }\n";
    const input = workspace(start + selected + surviving + end);
    const address = { path: [1, 0, 0], text: selected.trim() };
    const m = LikeC4Mutator.fromFiles(input);
    expect(m.removeViewFlowPart('d', address)).not.toHaveProperty('implicitFlowRemovals');
    const expected = workspace(start + surviving + end);
    expect(m.serialize()).toEqual(expected);
    expect(asFlow(flow(m, 1).statements[0]!).parts[0]).toMatchObject({ text: surviving.trim(), path: [1, 0, 0], inModel: true });
    await model(expected, [hop('d', 'a'), { type: 'opt', children: [{ type: 'alt', children: [
      { type: 'alt-else', title: 'Kept', children: [hop('b', 'c')] },
    ] }] }]);

    const emptyNeighbor = LikeC4Mutator.fromFiles(workspace(start + selected + '        else { }\n' + end));
    rejects(emptyNeighbor, 'address', () => emptyNeighbor.removeViewFlowPart('d', address));

    const alone = LikeC4Mutator.fromFiles(workspace(start + selected + end));
    const result = alone.removeViewFlowPart('d', address);
    expect(result.changedFiles).toEqual(['main.c4']);
    expect(result.implicitFlowRemovals).toEqual([
      { kind: 'alt', view: 'd', path: [1, 0] }, { kind: 'opt', view: 'd', path: [1] },
    ]);
    expect(alone.serialize()).toEqual(workspace(stable + '    // outside choice\n    // outside trailing\n'));
  });
});
