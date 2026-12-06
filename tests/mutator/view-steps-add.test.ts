/**
 * `addViewStep` (US-9, D24, D25, D36, D38; rows 73–77 of the lc4m-15.29
 * test matrix): insertion paths, the round trip of every single step of
 * both fixtures, every step field, the rejections, and bodyless, one-line
 * and CRLF views.
 *
 * Expected texts are written by hand; expected sequences are LikeC4
 * 1.60.0's computed sequence before the write with the new step put where
 * the spec says (SEQ); every accepted write passes the conventions of
 * `view-writes.ts`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AstUtils, type AstNode } from 'langium';
import { LikeC4Mutator, type ViewStepSpec } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { C4Parser } from '../../src/parser/parser.js';
import type { ViewStepInfo, ViewStepStatementInfo } from '../../src/query/types.js';
import { computedViews, expectValidLikeC4, observeDynamicFlow, parsedStepAt, plainText } from '../helpers/likec4-model.js';
import { expectFlowTree, expectStepSequence, expectValidViewWrite, stepSequence, type SequenceGroup, type SequenceStep } from '../helpers/view-writes.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

/** The write is rejected on `field` and changes nothing (BI). */
function expectRejected(m: LikeC4Mutator, write: () => unknown, field: string): void {
  const files = m.serialize();
  const views = m.listViews();
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(m.serialize()).toEqual(files);
  expect(m.listViews()).toEqual(views);
}

const MODEL = `specification {
  element system
  element service
  relationship async
  color brand #3366ff
}
model {
  app = system {
    api = service
    db = service
  }
  other = system {
    api = service
  }
  user = system
}
`;
const FLOW = `  dynamic view flow {
    user -> app.api
    par {
      app.api -> app.db
    }
    user -> app.api -> app.db
    opt {
      app.db -> user
    }
    include app
    autoLayout TopBottom
  }
`;
const OTHER_VIEWS = '  dynamic view later {\n    user -> app.db\n  }\n  view index {\n    include *\n  }\n';
const OTHER = 'model {\n  ext = system {\n    deep = service\n  }\n}\n';

/** The workspace with the flow view written as `flow`. */
const workspace = (flow = FLOW): Record<string, string> => ({ 'm.c4': `${MODEL}views {\n${flow}${OTHER_VIEWS}}\n`, 'n.c4': OTHER });
const BASE = workspace();

it('existing step insertion and segment selection', () => {
  const m = LikeC4Mutator.fromFiles(BASE);
  m.addViewStep('flow', { source: 'app.db', target: 'user', title: 'reply' }, { path: [1, 1] });
  m.updateViewStep('flow', { path: [2], segment: 1, text: ' -> app.db' }, { title: 'writes' });
  const expected = workspace(`  dynamic view flow {
    user -> app.api
    par {
      app.api -> app.db
      app.db -> user 'reply'
    }
    user -> app.api -> app.db 'writes'
    opt {
      app.db -> user
    }
    include app
    autoLayout TopBottom
  }
`);
  expect(m.serialize()).toEqual(expected);
  expectRejected(m, () => m.updateViewStep('flow', { path: [2], segment: 1, text: ' -> app.db' }, { title: 'stale' }), 'text');
  expect(m.serialize()).toEqual(expected);
});

/** A computed step entry, as the sequence comparison sees it. */
const step = (source: string, target: string, title: string | null, extra: Partial<SequenceStep> = {}): SequenceStep => ({
  source,
  target,
  title,
  backward: false,
  ...extra,
});

/** Wv and SEQ for an accepted step write; the files after it. */
async function expectAccepted(
  m: LikeC4Mutator,
  before: Record<string, string>,
  id: string,
  edit: (groups: SequenceGroup[]) => SequenceGroup[],
): Promise<Record<string, string>> {
  const after = m.serialize();
  await expectValidViewWrite(m, before);
  await expectStepSequence(before, after, id, edit);
  return after;
}

/** The statement at `path` of view `id`. */
function statementAt(m: LikeC4Mutator, id: string, path: number[]): ViewStepStatementInfo {
  let statements = m.getView(id)!.steps!;
  let statement = statements[path[0]!]!;
  if (path.length === 2) {
    expect(statement.type).toBe('parallel');
    statements = (statement as Extract<ViewStepStatementInfo, { type: 'parallel' }>).statements;
    statement = statements[path[1]!]!;
  }
  return statement;
}

it('Text form on supported dynamic step placements', SLOW, async () => {
  const m = LikeC4Mutator.fromFiles({
    'flow.c4': `specification { element service }
model { a = service b = service c = service }
views {
  dynamic view flow {
    a -> b -> c
  }
}\n`,
  });
  m.updateViewStep('flow', { path: [0], segment: 1 }, {
    title: { md: 'Chain title' }, description: { txt: 'Chain description' }, technology: { md: 'Chain tech' },
    notes: 'Chain notes\nSecond line', notation: { md: 'Chain legend' },
  });
  m.addViewStep('flow', {
    source: 'c', target: 'a', title: 'Standalone\nTitle', description: { md: '**Standalone description**' },
    technology: { txt: 'Standalone tech' }, notes: { txt: 'Standalone notes' }, notation: 'Standalone\nLegend',
  });
  m.addViewParallel('flow', { steps: [
    { source: 'a', target: 'c', title: { txt: 'Parallel title' }, description: 'Parallel description',
      technology: 'Parallel tech', notes: { md: '**Parallel notes**' }, notation: { txt: 'Parallel legend' } },
    { source: 'b', target: 'a', title: 'Other parallel step' },
  ] });
  const files = m.serialize();
  const ast = new C4Parser().parse(files['flow.c4']!);
  expect(ast.errors).toEqual([]);
  type StepNode = AstNode & { title?: string; custom?: { props: Array<{ key: string; value: unknown }> } };
  const sourceSteps = [...AstUtils.streamAst(ast.ast)].filter((node) => ['Step', 'StepSeries'].includes(node.$type)) as StepNode[];
  expect(sourceSteps.flatMap((node) => node.custom?.props ?? []).filter((prop) => prop.key === 'title').map((prop) => prop.value)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ markdown: expect.stringContaining('Chain title') }),
      expect.objectContaining({ markdown: expect.stringContaining('Standalone') }),
    ]),
  );
  expect(sourceSteps.find((node) => node.title === 'Parallel title')?.custom?.props.map((p) => p.key)).toEqual(['description', 'technology', 'notes', 'notation']);

  const chain = (statementAt(m, 'flow', [0]) as Extract<ViewStepStatementInfo, { type: 'chain' }>).segments[1]!;
  const standalone = (statementAt(m, 'flow', [1]) as Extract<ViewStepStatementInfo, { type: 'step' }>).step;
  const parallel = (statementAt(m, 'flow', [2, 0]) as Extract<ViewStepStatementInfo, { type: 'step' }>).step;
  expect(chain.body).toMatchObject({ title: 'Chain title', notes: { md: 'Chain notes\nSecond line' }, notation: 'Chain legend' });
  expect(standalone.body).toMatchObject({ title: 'Standalone\nTitle', description: { md: '**Standalone description**' }, notation: 'Standalone\nLegend' });
  expect(parallel).toMatchObject({ title: 'Parallel title', body: { notes: { md: '**Parallel notes**' }, notation: 'Parallel legend' } });
  const computed = (await computedViews(files)).flow!.steps;
  expect(computed.map(({ source, target }) => [source, target])).toEqual([['a', 'b'], ['b', 'c'], ['c', 'a'], ['a', 'c'], ['b', 'a']]);
  for (const [index, info, label, description, technology, notes, notation] of [
    [1, chain, 'Chain title', 'Chain description', 'Chain tech', 'Chain notes\nSecond line', 'Chain legend'],
    [2, standalone, 'Standalone\nTitle', '**Standalone description**', 'Standalone tech', 'Standalone notes', 'Standalone\nLegend'],
    [3, parallel, 'Parallel title', 'Parallel description', 'Parallel tech', '**Parallel notes**', 'Parallel legend'],
  ] as const) {
    const edge = computed[index]!;
    expect([edge.title, plainText(edge.description), edge.technology, plainText(edge.notes)]).toEqual([label, description, technology, notes]);
    expect(await parsedStepAt(files, 'flow', info.sequence!)).toMatchObject({ title: label, technology, notation });
  }
  await expectValidLikeC4(files);
});

// ---------------------------------------------------------------------------
// Row 73: insertion paths
// ---------------------------------------------------------------------------

describe('addViewStep paths (row 73)', SLOW, () => {
  const NEW: ViewStepSpec = { source: 'app.db', target: 'user', title: 'reply' };
  const ENTRY = step('app.db', 'user', 'reply');

  it.each([
    {
      name: 'the default: after the last step statement, before the rules after it',
      path: undefined,
      readAt: [4],
      flow: FLOW.replace('    include app\n', "    app.db -> user 'reply'\n    include app\n"),
      edit: (g: SequenceGroup[]) => [...g, { parallel: false, steps: [ENTRY] }],
    },
    {
      name: '[0]: before the first top-level statement',
      path: [0],
      readAt: [0],
      flow: FLOW.replace('    user -> app.api\n    par', "    app.db -> user 'reply'\n    user -> app.api\n    par"),
      edit: (g: SequenceGroup[]) => [{ parallel: false, steps: [ENTRY] }, ...g],
    },
    {
      name: '[1, 0]: inside the par block, before its statement',
      path: [1, 0],
      readAt: [1, 0],
      flow: FLOW.replace('    par {\n      app.api -> app.db\n', "    par {\n      app.db -> user 'reply'\n      app.api -> app.db\n"),
      edit: (g: SequenceGroup[]) => [g[0]!, { parallel: true, steps: [ENTRY, ...g[1]!.steps] }, ...g.slice(2)],
    },
    {
      name: '[1, 1]: appended to the par block',
      path: [1, 1],
      readAt: [1, 1],
      flow: FLOW.replace('    par {\n      app.api -> app.db\n', "    par {\n      app.api -> app.db\n      app.db -> user 'reply'\n"),
      edit: (g: SequenceGroup[]) => [g[0]!, { parallel: true, steps: [...g[1]!.steps, ENTRY] }, ...g.slice(2)],
    },
  ])('$name', async ({ path, readAt, flow, edit }) => {
    await expectValidLikeC4(BASE);
    const m = LikeC4Mutator.fromFiles(BASE);
    expect(m.addViewStep('flow', NEW, path ? { path } : {})).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual(workspace(flow));
    const read = statementAt(m, 'flow', readAt);
    expect(read).toMatchObject({ type: 'step', path: readAt, step: { source: { target: 'app.db' }, target: { target: 'user' }, direction: 'forward', title: 'reply' } });
    await expectAccepted(m, BASE, 'flow', edit);
  });
});

// ---------------------------------------------------------------------------
// Row 74: D36 round trip, both fixtures
// ---------------------------------------------------------------------------

/** Every `.c4` file of a fixture workspace by its path relative to the workspace. */
function readWorkspace(name: string): Record<string, string> {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  const files: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir).sort()) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (entry.endsWith('.c4')) files[relative(root, path)] = readFileSync(path, 'utf-8');
    }
  };
  walk(root);
  return files;
}

/** The single steps of `statements`, inside `par` blocks too. */
function singleSteps(statements: ViewStepStatementInfo[]): ViewStepInfo[] {
  return statements.flatMap((s) => (s.type === 'step' ? [s.step] : s.type === 'parallel' ? singleSteps(s.statements) : []));
}

/** The text of a `ViewText`. */
const plain = (value: { md: string } | { txt: string } | undefined): string | undefined =>
  value === undefined ? undefined : 'md' in value ? value.md : value.txt;

/** The fields `addViewStep` takes, from a read step (D36: written back, they produce the same interaction). */
function specOf(read: ViewStepInfo): ViewStepSpec {
  const body = read.body ?? {};
  const spec: ViewStepSpec = { source: read.source.text, target: read.target.text, direction: read.direction };
  if (read.kind) Object.assign(spec, { kind: read.kind.name, kindForm: read.kind.form });
  const title = body.title ?? read.title;
  if (title !== undefined) spec.title = title;
  const description = plain(body.description);
  if (description !== undefined) spec.description = description;
  const notes = plain(body.notes);
  if (notes !== undefined) spec.notes = notes;
  if (body.technology !== undefined) spec.technology = body.technology;
  if (body.notation !== undefined) spec.notation = body.notation;
  if (body.navigateTo) spec.navigateTo = body.navigateTo.text;
  Object.assign(spec, body.style ?? {});
  return spec;
}


describe.each([
  { fixture: 'views-flows', file: 'flows.c4', anchor: '  dynamic view later\n' },
  { fixture: 'views-catalog', file: 'views.c4', anchor: '  dynamic view orderFlow {' },
])('D36 round trip of every single step of $fixture (row 74)', ({ fixture, file, anchor }) => {
  it('writes each read step back into a scratch view, where LikeC4 parses it equally', { timeout: 900_000 }, async () => {
    const original = readWorkspace(fixture);
    const files = { ...original, [file]: original[file]!.replace(anchor, `  dynamic view scratch {\n  }\n${anchor}`) };
    // P: the input is valid and has single steps of every form the round trip covers.
    await expectValidLikeC4(files);
    const m = LikeC4Mutator.fromFiles(files);
    const reads = m
      .listViews({ type: 'dynamic' })
      .filter((v) => v.id !== 'scratch')
      .flatMap((v) => singleSteps(v.steps ?? []).filter((s) => s.sequence !== undefined).map((s) => ({ view: v.id!, step: s })));
    expect(reads.length).toBeGreaterThan(0);
    if (fixture === 'views-flows') {
      expect(reads.some((r) => r.step.direction === 'backward')).toBe(true);
      expect(reads.some((r) => r.step.kind?.form === 'dot')).toBe(true);
      expect(reads.some((r) => r.step.kind?.form === 'bracket')).toBe(true);
      expect(reads.some((r) => r.step.body?.notation !== undefined && r.step.body?.navigateTo !== undefined)).toBe(true);
    }

    for (const { view, step: read } of reads) {
      const before = m.serialize();
      const spec = specOf(read);
      m.addViewStep('scratch', spec);
      const after = m.serialize();
      const statements = m.getView('scratch')!.steps!;
      const written = statements.at(-1)!;
      expect(written.type).toBe('step');
      const back = (written as Extract<ViewStepStatementInfo, { type: 'step' }>).step;
      if (read.direction === 'backward') expect(back.arrow).toBe('<-');
      // LikeC4's parsed new step equals its parsed original.
      expect(await parsedStepAt(after, 'scratch', back.sequence!)).toEqual(await parsedStepAt(after, view, read.sequence!));
      await expectValidViewWrite(m, before);
      const last = (await stepSequence(after, 'scratch')).at(-1)!;
      await expectStepSequence(before, after, 'scratch', (g) => [...g, last]);
      expect(last.steps).toHaveLength(1);
      expect(last.parallel).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// Row 75: every step field
// ---------------------------------------------------------------------------

describe('every step field (row 75)', SLOW, () => {
  it.each([
    {
      name: 'a bracket kind and every body field',
      spec: {
        source: 'user',
        target: 'app.db',
        kind: 'async',
        title: 'Store',
        description: 'Stores the order',
        technology: 'sql',
        notes: 'Retried',
        notation: 'Write',
        navigateTo: 'later',
        color: 'brand',
        line: 'dotted',
        head: 'vee',
        tail: 'crow',
      },
      text: "    user -[async]-> app.db 'Store' {\n      description 'Stores the order'\n      technology 'sql'\n      notes 'Retried'\n      notation 'Write'\n      navigateTo later\n      line dotted\n      color brand\n      head vee\n      tail crow\n    }\n",
      parsed: {
        source: 'user',
        target: 'app.db',
        kind: 'async',
        title: 'Store',
        description: { txt: 'Stores the order' },
        technology: 'sql',
        notes: { txt: 'Retried' },
        notation: 'Write',
        navigateTo: 'later',
        color: 'brand',
        line: 'dotted',
        head: 'vee',
        tail: 'crow',
      },
    },
    {
      name: 'a dot kind',
      spec: { source: 'user', target: 'app.db', kind: 'async', kindForm: 'dot' },
      text: '    user .async app.db\n',
      parsed: { source: 'user', target: 'app.db', kind: 'async' },
    },
  ] as Array<{ name: string; spec: ViewStepSpec; text: string; parsed: Record<string, unknown> }>)('$name', async ({ spec, text, parsed }) => {
    const m = LikeC4Mutator.fromFiles(BASE);
    m.addViewStep('flow', spec);
    const after = m.serialize();
    expect(after).toEqual(workspace(FLOW.replace('    include app\n', `${text}    include app\n`)));
    const read = (statementAt(m, 'flow', [4]) as Extract<ViewStepStatementInfo, { type: 'step' }>).step;
    expect(read).toMatchObject({ source: { text: 'user' }, target: { text: 'app.db' }, kind: { name: 'async', form: spec.kindForm ?? 'bracket' } });
    if (spec.navigateTo) {
      expect(read).toMatchObject({
        title: 'Store',
        body: {
          description: { txt: 'Stores the order' },
          technology: 'sql',
          notes: { txt: 'Retried' },
          notation: 'Write',
          navigateTo: { text: 'later', target: 'later' },
          style: { color: 'brand', line: 'dotted', head: 'vee', tail: 'crow' },
        },
      });
    }
    // LikeC4's parsed step has the same values.
    expect(await parsedStepAt(after, 'flow', read.sequence!)).toMatchObject(parsed);
    await expectAccepted(m, BASE, 'flow', (g) => [...g, { parallel: false, steps: [step('user', 'app.db', typeof spec.title === 'string' ? spec.title : null, { kind: 'async' })] }]);
  });
});

// ---------------------------------------------------------------------------
// Row 76: rejections
// ---------------------------------------------------------------------------

describe('nested step insertion boundaries', SLOW, () => {
  it('inserts before the first leaf of a written opt', async () => {
    const m = LikeC4Mutator.fromFiles(BASE);
    const inserted = m.addViewStep('flow', { source: 'user', target: 'app.db', title: 'First' }, { path: [3, 0] });
    const expected = workspace(FLOW.replace('    opt {\n      app.db', "    opt {\n      user -> app.db 'First'\n      app.db"));
    expect(inserted.changedFiles).toEqual(['m.c4']);
    expect(m.serialize()).toEqual(expected);
    expect(m.getView('flow')!.steps![3]).toMatchObject({ path: [3], flow: { statements: [
      { path: [3, 0], text: "user -> app.db 'First'" }, { path: [3, 1], text: 'app.db -> user' },
    ] } });
    const observed = await observeDynamicFlow(expected, 'flow');
    expect(observed.diagnostics).toEqual([]);
    expectFlowTree(observed.computed.filter(({ type }) => type === 'opt'), [{ type: 'opt', children: [
      { type: 'step', step: { source: 'user', target: 'app.db', label: 'First' } },
      { type: 'step', step: { source: 'app.db', target: 'user' } },
    ] }], 'opt step order');

    const prefix = '  dynamic view flow {\n    loop {\n';
    const suffix = '      opt { unknown -> app.db }\n    }\n    opt { absent -> user }\n    user -> app.api\n  }\n';
    const diagnosedInput = workspace(prefix + suffix);
    const diagnostics = (await observeDynamicFlow(diagnosedInput, 'flow')).diagnostics;
    expect([...new Set(diagnostics.map(({ offset }) => offset))]).toEqual([
      diagnosedInput['m.c4']!.indexOf('unknown'), diagnosedInput['m.c4']!.indexOf('absent'),
    ]);
    const diagnosed = LikeC4Mutator.fromFiles(diagnosedInput);
    expect(diagnosed.addViewStep('flow', { source: 'app.api', target: 'app.db' }, { path: [0, 0] }).changedFiles).toEqual(['m.c4']);
    const addedLine = '      app.api -> app.db\n';
    const diagnosedExpected = workspace(prefix + addedLine + suffix);
    expect(diagnosed.serialize()).toEqual(diagnosedExpected);
    const [loop, otherOpt] = diagnosed.getView('flow')!.steps!;
    expect(loop).toMatchObject({ flow: { statements: [
      { path: [0, 0], text: 'app.api -> app.db' },
      { path: [0, 1], flow: { statements: [{ path: [0, 1, 0], text: 'unknown -> app.db', inModel: false }] } },
    ] } });
    expect(otherOpt).toMatchObject({ flow: { statements: [{ path: [1, 0], text: 'absent -> user', inModel: false }] } });
    const diagnosedAfter = await observeDynamicFlow(diagnosedExpected, 'flow');
    expect(diagnosedAfter.diagnostics.map(({ offset, end, ...issue }) => ({ ...issue, offset: offset - addedLine.length, end: end - addedLine.length }))).toEqual(diagnostics);
    expect(diagnosedAfter.edgeEndpoints).toEqual([['app.api', 'app.db'], ['user', 'app.api']]);
  });

  it('inserts and appends in finally at part index one when catch is absent', async () => {
    const body = "    try 'Work' {\n      user -> app.api\n    } finally 'Close' {\n      app.db -> user 'Original'\n    }\n";
    const prefix = '  dynamic view flow {\n    user -> app.api\n    app.api -> app.db\n';
    const m = LikeC4Mutator.fromFiles(workspace(prefix + body + '  }\n'));
    m.addViewStep('flow', { source: 'app.api', target: 'app.db', title: 'First' }, { path: [2, 1, 0] });
    m.addViewStep('flow', { source: 'user', target: 'app.db', title: 'Last' }, { path: [2, 1, 2] });
    const expected = workspace(prefix + [
      "    try 'Work' {", '      user -> app.api', "    } finally 'Close' {",
      "      app.api -> app.db 'First'", "      app.db -> user 'Original'", "      user -> app.db 'Last'", '    }', '  }', '',
    ].join('\n'));
    expect(m.serialize()).toEqual(expected);
    expect(m.getView('flow')!.steps![2]).toMatchObject({ path: [2], flow: { parts: [
      { keyword: 'try', path: [2, 0], statements: [{ path: [2, 0, 0] }] },
      { keyword: 'finally', path: [2, 1], statements: [
        { path: [2, 1, 0], text: "app.api -> app.db 'First'" },
        { path: [2, 1, 1], text: "app.db -> user 'Original'" },
        { path: [2, 1, 2], text: "user -> app.db 'Last'" },
      ] },
    ] } });
    const observed = await observeDynamicFlow(expected, 'flow');
    expect(observed.diagnostics).toEqual([]);
    expectFlowTree(observed.computed.slice(2), [{ type: 'try', children: [
      { type: 'try-block', title: 'Work', children: [{ type: 'step', step: { source: 'user', target: 'app.api' } }] },
      { type: 'try-finally', title: 'Close', children: [
        { type: 'step', step: { source: 'app.api', target: 'app.db', label: 'First' } },
        { type: 'step', step: { source: 'app.db', target: 'user', label: 'Original' } },
        { type: 'step', step: { source: 'user', target: 'app.db', label: 'Last' } },
      ] },
    ] }], 'try part order');
  });

  const loneSurrogate = '\uD800';
  it.each([
    ['a handler with an undeclared color', "app.db -> user { color nocolor }"],
    ['a handler with a chain after a backward step', 'app.db <- user -> app.api'],
    ['a catch with an undeclared color', 'app.db -> user { color nocolor }', 'catch'],
    ['a catch with an in-memory surrogate in description', `app.db -> user { description '${loneSurrogate}' }`, 'catch', { description: { txt: loneSurrogate } }],
    ['a catch with an in-memory surrogate in Markdown notes', `app.db -> user { notes """${loneSurrogate}""" }`, 'catch', { notes: { md: loneSurrogate } }],
    ['a finally with an in-memory surrogate in notation', `app.db -> user { notation '${loneSurrogate}' }`, 'finally', { notation: loneSurrogate }],
  ] satisfies Array<[string, string, string?, ViewStepInfo['body']?]>)('rejects filling an empty primary when it would activate %s', async (_name, hidden, handlerKeyword = 'finally', body?: ViewStepInfo['body']) => {
    const prefix = '  dynamic view flow {\n    user -> app.api\n    try { }\n';
    const input = workspace(prefix + `    ${handlerKeyword} 'Close' { ${hidden} }\n  }\n`);
    const before = await observeDynamicFlow(input, 'flow');
    expect(before.edgeEndpoints).toEqual([['user', 'app.api']]);
    const m = LikeC4Mutator.fromFiles(input);
    if (body) {
      expect(m.getView('flow')!.steps![1]).toMatchObject({ flow: { parts: [
        { keyword: 'try' }, { keyword: handlerKeyword, statements: [{ step: { body, inModel: false } }] },
      ] } });
    }
    expectRejected(m, () => m.addViewStep('flow', { source: 'app.api', target: 'app.db' }, { path: [1, 0, 0] }), 'step');
    expect(m.serialize()).toEqual(input);
    const after = await observeDynamicFlow(m.serialize(), 'flow');
    expect(after.computed).toEqual(before.computed);
  });

  it('activates a handler with valid written style, text and navigation when its primary gains a step', async () => {
    const primary = '    try { }\n';
    const handler = "    finally 'Close' { app.db -> user { color brand line dotted head vee tail crow notes \"\"\"**End**\"\"\" technology 'HTTP' navigateTo later } }\n";
    const prefix = '  dynamic view flow {\n    user -> app.api\n';
    const input = workspace(prefix + primary + handler + '  }\n');
    expect((await observeDynamicFlow(input, 'flow')).edgeEndpoints).toEqual([['user', 'app.api']]);
    const m = LikeC4Mutator.fromFiles(input);
    m.addViewStep('flow', { source: 'app.api', target: 'app.db', title: 'Enables cleanup' }, { path: [1, 0, 0] });
    const expected = workspace(prefix + "    try {\n      app.api -> app.db 'Enables cleanup'\n    }\n" + handler + '  }\n');
    expect(m.serialize()).toEqual(expected);
    const completed = await observeDynamicFlow(expected, 'flow');
    expect(completed.diagnostics).toEqual([]);
    expectFlowTree(completed.computed, [
      { type: 'step', step: { source: 'user', target: 'app.api' } },
      { type: 'try', children: [
        { type: 'try-block', children: [{ type: 'step', step: { source: 'app.api', target: 'app.db', label: 'Enables cleanup' } }] },
        { type: 'try-finally', title: 'Close', children: [{ type: 'step', step: { source: 'app.db', target: 'user', technology: 'HTTP' } }] },
      ] },
    ], 'activation by adding the first primary step');

    const invalidPrimary = '    try {\n      missing -> user\n    }\n';
    const repairInput = workspace(prefix + invalidPrimary + handler + '  }\n');
    const previous = await observeDynamicFlow(repairInput, 'flow');
    const missingOffset = repairInput['m.c4']!.indexOf('missing');
    expect(previous.diagnostics).toContainEqual(expect.objectContaining({
      file: 'm.c4', severity: 1, offset: missingOffset, end: missingOffset + 'missing'.length,
    }));
    expect(previous.edgeEndpoints).toEqual([['user', 'app.api']]);
    const repair = LikeC4Mutator.fromFiles(repairInput);
    expect(repair.addViewStep('flow', { source: 'app.api', target: 'app.db' }, { path: [1, 0, 1] }).changedFiles).toEqual(['m.c4']);
    const repairExpected = workspace(prefix + '    try {\n      missing -> user\n      app.api -> app.db\n    }\n' + handler + '  }\n');
    expect(repair.serialize()).toEqual(repairExpected);
    const repaired = await observeDynamicFlow(repairExpected, 'flow');
    expect(repaired.diagnostics).toEqual(previous.diagnostics);
    expect(repaired.edgeEndpoints).toEqual([['user', 'app.api'], ['app.api', 'app.db'], ['app.db', 'user']]);

    const suppressedInput = workspace(prefix + primary + "    finally 'Suppressed' {\n      missing -> user\n    }\n  }\n");
    const suppressed = LikeC4Mutator.fromFiles(suppressedInput);
    const hiddenStep = { source: 'app.api', target: 'app.db' };
    const hiddenPath = [1, 1, 1];
    expectRejected(suppressed, () => suppressed.addViewFlow('flow', hiddenPath, { keyword: 'opt', statements: [hiddenStep] }), 'flow');
    expect(suppressed.addViewStep('flow', hiddenStep, { path: hiddenPath }).changedFiles).toEqual(['m.c4']);
    const suppressedExpected = workspace(prefix + primary + "    finally 'Suppressed' {\n      missing -> user\n      app.api -> app.db\n    }\n  }\n");
    expect(suppressed.serialize()).toEqual(suppressedExpected);
    expect(suppressed.getView('flow')!.steps![1]).toMatchObject({ flow: { parts: [
      { keyword: 'try', inModel: false },
      { keyword: 'finally', inModel: false, statements: [
        { text: 'missing -> user', step: { inModel: false } },
        { path: hiddenPath, text: 'app.api -> app.db', step: { inModel: false } },
      ] },
    ] } });
    const beforeSuppressed = await observeDynamicFlow(suppressedInput, 'flow');
    const afterSuppressed = await observeDynamicFlow(suppressedExpected, 'flow');
    expect(afterSuppressed.diagnostics).toEqual(beforeSuppressed.diagnostics);
    expect(afterSuppressed.edgeEndpoints).toEqual([['user', 'app.api']]);

    const backwardCatch = "    catch 'Return' { app.db <- user { multiple true } }\n";
    const backwardInput = workspace(prefix + primary + backwardCatch + '  }\n');
    expect((await observeDynamicFlow(backwardInput, 'flow')).edgeEndpoints).toEqual([['user', 'app.api']]);
    const backward = LikeC4Mutator.fromFiles(backwardInput);
    expect(backward.addViewStep('flow', hiddenStep, { path: [1, 0, 0] }).changedFiles).toEqual(['m.c4']);
    const backwardExpected = workspace(prefix + '    try {\n      app.api -> app.db\n    }\n' + backwardCatch + '  }\n');
    expect(backward.serialize()).toEqual(backwardExpected);
    expect(backward.getView('flow')!.steps![1]).toMatchObject({ flow: { parts: [
      { keyword: 'try' },
      { keyword: 'catch', statements: [{ step: { direction: 'backward', arrow: '<-' } }] },
    ] } });
    const backwardRead = await observeDynamicFlow(backwardExpected, 'flow');
    expect(backwardRead.diagnostics).toEqual([]);
    expectFlowTree(backwardRead.computed.slice(1), [{ type: 'try', children: [
      { type: 'try-block', children: [{ type: 'step', step: { source: 'app.api', target: 'app.db' } }] },
      { type: 'try-catch', title: 'Return', children: [{ type: 'step', step: { source: 'user', target: 'app.db' } }] },
    ] }], 'written backward step with multiple enabled becomes active');
  });
});

describe('addViewStep rejections (row 76)', SLOW, () => {
  it.each([
    { name: 'an ambiguous endpoint', rejected: { source: 'api', target: 'user' }, field: 'step.source', accepted: { source: 'app.api', target: 'user' }, entry: step('app.api', 'user', null) },
    { name: 'an endpoint declared only in another file', rejected: { source: 'user', target: 'deep' }, field: 'step.target', accepted: { source: 'user', target: 'ext.deep' }, entry: step('user', 'ext.deep', null) },
    { name: 'a parent–child pair', rejected: { source: 'app', target: 'app.api' }, field: 'step.target', accepted: { source: 'app', target: 'user' }, entry: step('app', 'user', null) },
    { name: 'an undeclared kind', rejected: { source: 'user', target: 'app.db', kind: 'nokind' }, field: 'step.kind', accepted: { source: 'user', target: 'app.db', kind: 'async' }, entry: step('user', 'app.db', null, { kind: 'async' }) },
    { name: 'a backward step with a kind (D38)', rejected: { source: 'user', target: 'app.db', direction: 'backward', kind: 'async' }, field: 'step.kind', accepted: { source: 'user', target: 'app.db', direction: 'backward' }, entry: step('user', 'app.db', null, { backward: true }) },
    { name: 'null direction', rejected: { source: 'user', target: 'app.db', direction: null }, field: 'step.direction', accepted: { source: 'user', target: 'app.db' }, entry: step('user', 'app.db', null) },
    { name: 'navigateTo an element view', rejected: { source: 'user', target: 'app.db', navigateTo: 'index' }, field: 'step.navigateTo', accepted: { source: 'user', target: 'app.db', navigateTo: 'later' }, entry: step('user', 'app.db', null) },
    { name: 'navigateTo an unknown view', rejected: { source: 'user', target: 'app.db', navigateTo: 'nope' }, field: 'step.navigateTo', accepted: { source: 'user', target: 'app.db', navigateTo: 'later' }, entry: step('user', 'app.db', null) },
    { name: 'an undeclared color', rejected: { source: 'user', target: 'app.db', color: 'nocolor' }, field: 'step.color', accepted: { source: 'user', target: 'app.db', color: 'brand' }, entry: step('user', 'app.db', null) },
    { name: 'a non-string source', rejected: { source: 7 as unknown as string, target: 'app.db' }, field: 'step.source', accepted: { source: 'user', target: 'app.db' }, entry: step('user', 'app.db', null) },
    { name: 'a non-string target', rejected: { source: 'user', target: null as unknown as string }, field: 'step.target', accepted: { source: 'user', target: 'app.db' }, entry: step('user', 'app.db', null) },
    { name: 'an endpoint that smuggles DSL', rejected: { source: 'user -> app.api', target: 'app.db' }, field: 'step.source', accepted: { source: 'user', target: 'app.db' }, entry: step('user', 'app.db', null) },
    { name: 'a kind that smuggles DSL', rejected: { source: 'user', target: 'app.db', kind: 'async]-> app.api' }, field: 'step.kind', accepted: { source: 'user', target: 'app.db', kind: 'async' }, entry: step('user', 'app.db', null, { kind: 'async' }) },
    { name: 'a navigateTo that smuggles DSL', rejected: { source: 'user', target: 'app.db', navigateTo: 'later }' }, field: 'step.navigateTo', accepted: { source: 'user', target: 'app.db', navigateTo: 'later' }, entry: step('user', 'app.db', null) },
  ] as Array<{ name: string; rejected: ViewStepSpec; field: string; accepted: ViewStepSpec; entry: SequenceStep }>)(
    '$name → $field',
    async ({ rejected, field, accepted, entry }) => {
      const m = LikeC4Mutator.fromFiles(BASE);
      expectRejected(m, () => m.addViewStep('flow', rejected), field);
      m.addViewStep('flow', accepted);
      await expectAccepted(m, BASE, 'flow', (g) => [...g, { parallel: false, steps: [entry] }]);
    },
  );

  it.each([
    { name: 'a path that does not exist', opts: { path: [9] }, field: 'path' },
    { name: 'a path inside a par block that does not exist', opts: { path: [1, 5] }, field: 'path' },
    { name: 'a path into a single step', opts: { path: [0, 0] }, field: 'path' },
    { name: 'a path into a chain', opts: { path: [2, 0] }, field: 'path' },
    { name: 'a path that is not a list of indices', opts: { path: [-1] }, field: 'path' },
    { name: 'null options', opts: null, field: 'opts' },
    { name: 'an unknown option', opts: { path: [0], extra: true }, field: 'opts.extra' },
  ])('rejects $name on $field', ({ opts, field }) => {
    const m = LikeC4Mutator.fromFiles(BASE);
    expectRejected(m, () => m.addViewStep('flow', { source: 'user', target: 'app.db' }, opts as Parameters<LikeC4Mutator['addViewStep']>[2]), field);
  });

  it('rejects an unknown id, an id declared in two files and a generated id on id', async () => {
    const m = LikeC4Mutator.fromFiles(BASE);
    expectRejected(m, () => m.addViewStep('nope', { source: 'user', target: 'app.db' }), 'id');
    const twice = LikeC4Mutator.fromFiles({ ...BASE, 'z.c4': 'views {\n  dynamic view flow {\n    user -> app.db\n  }\n}\n' });
    expectRejected(twice, () => twice.addViewStep('flow', { source: 'user', target: 'app.db' }), 'id');
    const files = { ...BASE, 'z.c4': 'views {\n  view of app {\n    include *\n  }\n}\n' };
    const generated = Object.keys(await computedViews(files)).filter((id) => !['flow', 'later', 'index'].includes(id));
    expect(generated).toHaveLength(1);
    const unnamed = LikeC4Mutator.fromFiles(files);
    expectRejected(unnamed, () => unnamed.addViewStep(generated[0]!, { source: 'user', target: 'app.db' }), 'id');
  });
});

// ---------------------------------------------------------------------------
// Row 77: bodyless, one-line and CRLF dynamic views
// ---------------------------------------------------------------------------

describe('bodyless, one-line and CRLF dynamic views (row 77)', SLOW, () => {
  const NEW: ViewStepSpec = { source: 'app.db', target: 'user' };
  const ENTRY = step('app.db', 'user', null);

  it('gives a bodyless dynamic view a body', async () => {
    const before = { 'm.c4': `${MODEL}views {\n  dynamic view d\n  dynamic view keep {\n    user -> app.api\n  }\n}\n` };
    await expectValidLikeC4(before);
    const m = LikeC4Mutator.fromFiles(before);
    m.addViewStep('d', NEW);
    const after = m.serialize();
    expect(after).toEqual({ 'm.c4': `${MODEL}views {\n  dynamic view d {\n    app.db -> user\n  }\n  dynamic view keep {\n    user -> app.api\n  }\n}\n` });
    await expectValidViewWrite(m, before);
    // SEQ: LikeC4 computes no view from the bodyless declaration before the write.
    expect(Object.keys(await computedViews(before))).not.toContain('d');
    expect(await stepSequence(after, 'd')).toEqual([{ parallel: false, steps: [ENTRY] }]);
  });

  it('adds a second step to a one-line body', async () => {
    const before = { 'm.c4': `${MODEL}views {\n  dynamic view d { user -> app.api }\n}\n` };
    await expectValidLikeC4(before);
    const m = LikeC4Mutator.fromFiles(before);
    m.addViewStep('d', NEW);
    expect(m.serialize()).toEqual({ 'm.c4': `${MODEL}views {\n  dynamic view d {\n    user -> app.api\n    app.db -> user\n  }\n}\n` });
    await expectAccepted(m, before, 'd', (g) => [...g, { parallel: false, steps: [ENTRY] }]);
  });

  it('keeps both existing steps when inserting inside a compact body', async () => {
    const before = {
      'm.c4': `${MODEL}views {
  dynamic view d { user -> app.api 'First'
    app.api -> app.db 'Last' }
}
`,
    };
    await expectValidLikeC4(before);
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.addViewStep('d', NEW, { path: [1] })).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual({
      'm.c4': `${MODEL}views {
  dynamic view d {
    user -> app.api 'First'
    app.db -> user
    app.api -> app.db 'Last'
  }
}
`,
    });
    await expectAccepted(m, before, 'd', ([first, last]) => [
      first!, { parallel: false, steps: [ENTRY] }, last!,
    ]);
  });

  it('writes CRLF into a CRLF file, the rest unchanged', async () => {
    const head = `${MODEL}views {\n  dynamic view d {\n    user -> app.api\n`.replace(/\n/g, '\r\n');
    const tail = '  }\r\n}\r\n';
    const before = { 'm.c4': head + tail };
    await expectValidLikeC4(before);
    const m = LikeC4Mutator.fromFiles(before);
    m.addViewStep('d', NEW);
    const text = m.serialize()['m.c4']!;
    expect(text).toBe(head + '    app.db -> user\r\n' + tail);
    expect(/(?<!\r)\n/.test(text)).toBe(false);
    await expectAccepted(m, before, 'd', (g) => [...g, { parallel: false, steps: [ENTRY] }]);
  });

  const crlfHead = `${MODEL}views {\n  dynamic view d {\n`.replace(/\n/g, '\r\n');
  const crlfTail = '  }\r\n  dynamic view later {\r\n    user -> app.db\r\n  }\r\n}\r\n';
  const carriedLiteral = "'''\n        Original\n        continuation\n      '''";
  const existing = "    user -> app.api {\r\n      description " + carriedLiteral + "\r\n    }\r\n";
  const detailedStep: ViewStepSpec = {
    ...NEW, description: 'Recorded response', navigateTo: 'later', line: 'dotted',
  };

  it.each([
    {
      name: 'addViewStep',
      write: (m: LikeC4Mutator) => m.addViewStep('d', detailedStep),
      expected: existing + "    app.db -> user {\r\n      description 'Recorded response'\r\n      navigateTo later\r\n      line dotted\r\n    }\r\n",
    },
    {
      name: 'addViewParallel',
      write: (m: LikeC4Mutator) => m.addViewParallel('d', { statements: [[0]], steps: [detailedStep] }),
      expected: '    par {\r\n' +
        "      user -> app.api {\r\n        description " + carriedLiteral + "\r\n      }\r\n" +
        "      app.db -> user {\r\n        description 'Recorded response'\r\n        navigateTo later\r\n        line dotted\r\n      }\r\n" +
        '    }\r\n',
    },
  ])('writes generated step bodies with CRLF through $name and preserves existing literal bytes', async ({ write, expected }) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': crlfHead + existing + crlfTail });
    expect(write(m).changedFiles).toEqual(['m.c4']);
    const actual = m.serialize();
    expect(actual).toEqual({ 'm.c4': crlfHead + expected + crlfTail });
    await expectValidLikeC4(actual);
  });
});
