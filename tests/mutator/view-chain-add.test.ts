import { describe, expect, it } from 'vitest';
import {
  InvalidWriteError, LikeC4Mutator, LikeC4Workspace, ReferencedRemovalError, type ViewAuthoredFlowPartSpec, type ViewAuthoredFlowSpec,
  type ViewChainSpec, type ViewSelector,
} from '../../src/index.js';
import {
  computedViews, linkedCatalogueReferences, linkedKindReferences, observeDynamicFlow, parsedViews,
} from '../helpers/likec4-model.js';
import { stepSequence } from '../helpers/view-writes.js';

const FILE = 'm.c4';
const SLOW = { timeout: 120_000 };
const SPEC = 'specification { element service relationship http }\n';
const MODEL = 'model { a = service { child = service } b = service c = service d = service }\n';
const OTHER_VIEWS = '  dynamic view later { b -> d }\n  view index { include * }\n';
const CHAIN: ViewChainSpec = {
  segments: [{ source: 'a', target: 'b', title: 'Calls' }, { target: 'c', kind: 'http', kindForm: 'dot' }],
};
const CHAIN_TEXT = "a -> b 'Calls' .http c";
const CALLS = [
  { source: { target: 'a' }, target: { target: 'b' }, title: 'Calls', direction: 'forward' },
  { source: { target: 'b' }, target: { target: 'c' }, kind: { name: 'http', form: 'dot' }, direction: 'forward' },
];

type Files = Record<string, string>;

function fixture(declaration: string, eol = '\n'): Files {
  return {
    [FILE]: (SPEC + MODEL + 'views {\n' + declaration + '\n' + OTHER_VIEWS + '}\n').replaceAll('\n', eol),
    'other.c4': '// unchanged\n',
  };
}

function flow(body: string): Files {
  return fixture('  dynamic view flow {\n' + body + '  }');
}

function rejects(m: LikeC4Mutator, field: string, run: () => unknown, name = InvalidWriteError.name): void {
  const files = m.serialize();
  const before = m.listViews();
  expect(run).toThrow(expect.objectContaining({ name, field }));
  expect(m.serialize()).toEqual(files);
  expect(m.listViews()).toEqual(before);
}

function writtenChains(m: LikeC4Mutator) {
  const result: Array<{ path: number[]; text: string; segments: unknown[] }> = [];
  const visit = (entries: NonNullable<ReturnType<LikeC4Mutator['getView']>>['steps'] = []) => {
    for (const entry of entries ?? []) {
      if (entry.type === 'chain') result.push(entry);
      if (entry.type === 'parallel') visit(entry.statements);
      if (entry.type === 'opaque' && entry.flow) {
        visit(entry.flow.statements);
        entry.flow.parts.forEach((part) => visit(part.statements));
      }
    }
  };
  visit(m.getView('flow')!.steps);
  return result;
}

describe('addViewChain boundaries (row 7)', () => {
  it.each([
    { name: 'default ahead of autoLayout', path: undefined, at: [1], eol: '\n',
      input: "  dynamic view flow {\n    d -> a // first\n    autoLayout TopBottom\n  }",
      output: "  dynamic view flow {\n    d -> a // first\n    " + CHAIN_TEXT + "\n    autoLayout TopBottom\n  }" },
    { name: 'root before an attached comment', path: [0], at: [0], eol: '\n',
      input: '  dynamic view flow {\n    // first step\n    d -> a\n  }',
      output: '  dynamic view flow {\n    ' + CHAIN_TEXT + '\n    // first step\n    d -> a\n  }' },
    { name: 'ordinary flow body in CRLF', path: [0, 1], at: [0, 1], eol: '\r\n',
      input: '  dynamic view flow {\n    opt {\n      d -> a // keep\n    }\n  }',
      output: '  dynamic view flow {\n    opt {\n      d -> a // keep\n      ' + CHAIN_TEXT + '\n    }\n  }' },
    { name: 'branch body', path: [0, 0, 0], at: [0, 0, 0], eol: '\n',
      input: '  dynamic view flow {\n    alt {\n      when {\n        d -> a\n      }\n    }\n  }',
      output: '  dynamic view flow {\n    alt {\n      when {\n        ' + CHAIN_TEXT + '\n        d -> a\n      }\n    }\n  }' },
    { name: 'handler body', path: [0, 1, 1], at: [0, 1, 1], eol: '\n',
      input: '  dynamic view flow {\n    try { a -> d }\n    catch {\n      d -> a\n    }\n  }',
      output: '  dynamic view flow {\n    try { a -> d }\n    catch {\n      d -> a\n      ' + CHAIN_TEXT + '\n    }\n  }' },
    { name: 'bodyless view', path: undefined, at: [0], eol: '\n',
      input: '  dynamic view flow',
      output: '  dynamic view flow {\n    ' + CHAIN_TEXT + '\n  }' },
    { name: 'one-line view', path: undefined, at: [1], eol: '\n',
      input: '  dynamic view flow { d -> a }',
      output: '  dynamic view flow {\n    d -> a\n    ' + CHAIN_TEXT + '\n  }' },
  ])('writes an addressed chain in a $name', ({ input, output, path, at, eol }) => {
    const m = LikeC4Mutator.fromFiles(fixture(input, eol));
    const expected = fixture(output, eol);
    expect(m.addViewChain('flow', CHAIN, { path })).toEqual({ changedFiles: [FILE] });
    expect(m.serialize()).toEqual(expected);
    expect(m.getView('flow')!.steps).toEqual(LikeC4Mutator.fromFiles(expected).getView('flow')!.steps);
    expect(writtenChains(m)).toMatchObject([{ path: at, text: CHAIN_TEXT, segments: CALLS }]);
  });
});

describe('computed and parsed directions of a new chain (row 8)', SLOW, () => {
  it.each([
    { name: 'cycle', end: [{ target: 'a' }], pairs: [['a', 'b'], ['b', 'c'], ['c', 'a']],
      backward: [false, false, false], text: 'a -> b -> c -> a' },
    { name: 'typed returning hops', end: [{ target: 'b', kind: 'http' }, { target: 'a' }],
      pairs: [['a', 'b'], ['b', 'c'], ['c', 'b'], ['b', 'a']],
      backward: [false, false, true, true], text: 'a -> b -> c -[http]-> b -> a' },
  ])('matches native endpoints and parsed directions for $name', async ({ name, end, pairs, backward, text }) => {
    const m = LikeC4Mutator.fromFiles(flow(''));
    m.addViewChain('flow', { segments: [{ source: 'a', target: 'b' }, { target: 'c' }, ...end] });
    expect(m.serialize()).toEqual(flow('    ' + text + '\n'));
    const native = (await stepSequence(m.serialize(), 'flow')).flatMap((group) => group.steps);
    expect(native.map(({ source, target }) => [source, target])).toEqual(pairs);
    expect(native.map((hop) => hop.backward)).toEqual(backward);
    expect(writtenChains(m)).toMatchObject([{ path: [0], segments: pairs.map(([source, target], i) => ({
      source: { target: source }, target: { target }, direction: backward[i] ? 'backward' : 'forward',
      ...(end[0]!.kind && i === 2 ? { kind: { name: 'http', form: 'bracket' } } : {}),
    })) }]);
    if (name === 'cycle') expect((await computedViews(m.serialize())).flow!.steps[2]).toMatchObject({ backward: true });
  });
});

describe('written and canonical endpoint bindings (row 9)', SLOW, () => {
  const view = 'app/views.c4';
  const definitions = 'app/model.c4';
  const provider = 'provider/model.c4';
  const ownView = "import remote from 'provider'\nviews {\n  dynamic view flow {\n    b .http a { navigateTo later }\n  }\n}\n";
  const appModel = SPEC + MODEL + 'views {\n' + OTHER_VIEWS + '}\n';
  const remoteModel = 'specification { element service }\nmodel { remote = service { api = service } }\n';
  const files: Files = { [view]: ownView, [definitions]: appModel, [provider]: remoteModel };
  const configs = {
    'app/likec4.config.json': '{"name":"app"}',
    'reader/likec4.config.json': '{"name":"reader","include":{"paths":["../app"]}}',
    'provider/likec4.config.json': '{"name":"provider"}',
  };

  it('keeps physical bindings in the owner and the project that reads the same file', async () => {
    const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
    const m = workspace.bind('app');
    const spec: ViewChainSpec = { segments: [
      { source: 'a', target: '@provider.remote.api', kind: 'http', navigateTo: 'later' },
      { target: 'c', kind: 'http', kindForm: 'dot' },
    ] };
    const insert = '    a -[http]-> remote.api {\n      navigateTo later\n    } .http c\n';
    const existing = '    b .http a { navigateTo later }\n';
    const start = ownView.indexOf(existing);
    expect(m.addViewChain('flow', spec, { path: [0] })).toEqual({ changedFiles: [view] });
    const after: Files = { ...files, [view]: ownView.replace(existing, insert + existing) };
    expect(m.serialize()).toEqual(after);
    expect(writtenChains(m)).toMatchObject([{ path: [0], segments: [
      { target: { text: 'remote.api', target: '@provider.remote.api' }, kind: { name: 'http', form: 'bracket' },
        body: { navigateTo: { target: 'later' } } },
      { source: { target: '@provider.remote.api' }, target: { target: 'c' }, kind: { name: 'http', form: 'dot' } },
    ] }]);
    const separateMutator = workspace.bind('app');
    separateMutator.addViewStep('flow', spec.segments[0], { path: [0] });
    separateMutator.addViewStep('flow', { ...spec.segments[1], source: 'remote.api' }, { path: [1] });
    for (const project of ['app', 'reader']) {
      const configuredProjects = [
        { root: project, config: project === 'reader' ? { name: project, include: { paths: ['../app'] } } : { name: project },
          members: [view, definitions] },
        { root: 'provider', config: { name: 'provider' }, members: [provider] },
      ];
      const refs = async (source: Files) => (await linkedCatalogueReferences(source, {
        configuredProjects, declarationLocations: true, viewDeclarationLocations: true,
      })).filter((ref) => ref.file === view && (ref.role === 'step-endpoint' || ref.role === 'navigate-to'))
        .map(({ offset, role, text, target, declaration }) => ({ offset, role, text, target, declaration }));
      const later = { file: definitions, offset: appModel.indexOf('dynamic view later') };
      const beforeRefs = await refs(files);
      expect(beforeRefs).toMatchObject([
        { offset: start + existing.indexOf('b .'), declaration: { file: definitions, offset: appModel.indexOf('b = service') } },
        { offset: start + existing.indexOf('a {'), declaration: { file: definitions, offset: appModel.indexOf('a = service') } },
        { offset: start + existing.indexOf('later'), target: { view: 'later' }, declaration: later },
      ]);
      const created = (await refs(after)).filter(({ offset }) => offset < start + insert.length);
      expect(created).toMatchObject([
        { offset: start + insert.indexOf('a -['), declaration: { file: definitions, offset: appModel.indexOf('a = service') } },
        { offset: start + insert.indexOf('remote.api'), declaration: { file: provider, offset: remoteModel.indexOf('api = service') } },
        { offset: start + insert.indexOf('later'), target: { view: 'later' }, declaration: later },
        { offset: start + insert.indexOf('c\n'), declaration: { file: definitions, offset: appModel.indexOf('c = service') } },
      ]);
      const stepRefs = (await refs(separateMutator.serialize())).slice(0, 5);
      expect(created.map(({ offset: _offset, ...ref }) => ref)).toEqual(
        [stepRefs[0]!, stepRefs[1]!, stepRefs[2]!, stepRefs[4]!].map(({ offset: _offset, ...ref }) => ref),
      );
      expect((await refs(after)).slice(created.length)).toEqual(beforeRefs.map((ref) => ({ ...ref, offset: ref.offset + insert.length })));
      const steps = separateMutator.serialize();
      for (const input of [files, after, steps]) {
        expect((await parsedViews(input, undefined, configuredProjects)).filter(({ view }) => view.id === 'later'))
          .toMatchObject([{ file: definitions }]);
      }
      const kinds = async (input: Files) => (await linkedKindReferences(input, {
        configuredProjects, declarationLocations: true,
      })).filter((ref) => ref.file === view && ref.kindType === 'relationship').map(({ offset, target, place, declaration }) => ({
        offset, target, place, declaration, prefix: input[view]![offset - 1],
      }));
      const http = { target: 'http', place: { construct: 'connector', context: 'step' },
        declaration: { file: definitions, offset: SPEC.indexOf('http') } };
      const priorKinds = await kinds(files);
      expect(priorKinds).toEqual([{ ...http, offset: start + existing.indexOf('http'), prefix: '.' }]);
      const writtenKinds = await kinds(after);
      expect(writtenKinds).toEqual([
        { ...http, offset: start + insert.indexOf('http'), prefix: '[' },
        { ...http, offset: start + insert.lastIndexOf('http'), prefix: '.' },
        ...priorKinds.map((kind) => ({ ...kind, offset: kind.offset + insert.length })),
      ]);
      expect(writtenKinds.map(({ offset: _offset, ...kind }) => kind))
        .toEqual((await kinds(steps)).map(({ offset: _offset, ...kind }) => kind));
    }
  });
});

describe('addViewChain rejections and activation (rows 10–12)', SLOW, () => {
  it.each([
    { field: 'target', first: { target: 'missing' }, later: { target: 'missing' } },
    { field: 'target', first: { target: 'a.child' }, later: { target: 'b.child' }, parentChild: true },
    { field: 'kind', first: { kind: 'undeclared' }, later: { kind: 'undeclared' } },
    { field: 'navigateTo', first: { navigateTo: 'index' }, later: { navigateTo: 'index' } },
    { field: 'color', first: { color: 'undeclared' }, later: { color: 'undeclared' } },
    { field: 'title', first: { title: '\ud800' }, later: { title: '\ud800' } },
  ])('checks $field on the first and later hop (row 10)', ({ field, first, later, parentChild }) => {
    const sources = flow('');
    if (parentChild) sources[FILE] = sources[FILE]!.replace('b = service', 'b = service { child = service }');
    const m = LikeC4Mutator.fromFiles(sources);
    rejects(m, 'chain.segments[0].' + field, () => m.addViewChain('flow', {
      segments: [{ source: 'a', target: 'b', ...first }, { target: 'c' }],
    }));
    rejects(m, 'chain.segments[1].' + field, () => m.addViewChain('flow', {
      segments: [{ source: 'a', target: 'b' }, { target: 'c', ...later }],
    }));
  });

  const shapeCases: Array<[string, unknown]> = [
    ['chain', null], ['chain.extra', { ...CHAIN, extra: true }], ['chain.segments', { segments: null }],
    ['chain.segments', { segments: [CHAIN.segments[0]] }], ['chain.segments[1]', { segments: [CHAIN.segments[0], null] }],
    ['chain.segments[0].source', { segments: [{ target: 'b' }, CHAIN.segments[1]] }],
    ['chain.segments[1].target', { segments: [CHAIN.segments[0], {}] }],
    ['chain.segments[1].source', { segments: [CHAIN.segments[0], { source: 'b', target: 'c' }] }],
    ['chain.segments[0].direction', { segments: [{ ...CHAIN.segments[0], direction: 'forward' }, CHAIN.segments[1]] }],
    ['chain.segments[1].direction', { segments: [CHAIN.segments[0], { ...CHAIN.segments[1], direction: 'forward' }] }],
  ];

  it.each(shapeCases)('rejects malformed chain input on %s (row 11)', (field, value) => {
    const m = LikeC4Mutator.fromFiles(flow(''));
    rejects(m, field, () => m.addViewChain('flow', value as ViewChainSpec));
  });

  it.each([
    ['path', { path: [] }], ['path[0]', { path: [-1] }], ['path', { path: [2] }],
    ['opts.extra', { extra: true }], ['opts', null],
  ] as const)('rejects malformed boundary options on %s (row 11)', (field, opts) => {
    const m = LikeC4Mutator.fromFiles(flow('    d -> a\n'));
    rejects(m, field, () => m.addViewChain('flow', CHAIN, opts as Parameters<LikeC4Mutator['addViewChain']>[2]));
  });

  it('selects the view first and names read-only and broken source files on chain (row 11)', async () => {
    const input = flow('');
    input[FILE] = input[FILE]!.replace('  view index', '  view of a { include * }\n  view index');
    const m = LikeC4Mutator.fromFiles(input);
    for (const id of ['unknown', 'index', { file: FILE, occurrence: 1 }] satisfies ViewSelector[]) {
      rejects(m, 'id', () => m.addViewChain(id, { segments: [] } as unknown as ViewChainSpec));
    }
    const broken = LikeC4Mutator.fromFiles({ ...flow(''), [FILE]: flow('')[FILE]! + 'model {' });
    rejects(broken, 'chain', () => broken.addViewChain('flow', CHAIN));
    const elsewhere = LikeC4Mutator.fromFiles({ ...flow(''), 'other.c4': 'model {' });
    expect(elsewhere.addViewChain('flow', CHAIN)).toEqual({ changedFiles: [FILE] });
    expect(writtenChains(elsewhere)).toMatchObject([{ path: [0], segments: CALLS }]);
    const config = '{"name":"app","include":{"paths":["../shared"]}}';
    const bound = (await LikeC4Workspace.fromFiles({
      rootName: 'workspace', files: { 'app/model.c4': SPEC + MODEL, 'shared/flow.c4': 'views { dynamic view flow }' },
      configs: { 'app/likec4.config.json': config },
    })).bind('app');
    rejects(bound, 'chain', () => bound.addViewChain('flow', CHAIN));
  });

  it('authors an intrinsically present chain in an inactive handler (row 12)', async () => {
    const files = flow('    try { } catch {\n    }\n    d -> a\n');
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.addViewChain('flow', CHAIN, { path: [0, 1, 0] })).toEqual({ changedFiles: [FILE] });
    expect(writtenChains(m)).toMatchObject([{ path: [0, 1, 0], segments: CALLS }]);
    for (const source of [files, m.serialize()]) {
      const native = await observeDynamicFlow(source, 'flow');
      expect(native.edgeEndpoints).toEqual([['d', 'a']]);
      expect(native.parsed).toMatchObject([{ type: 'step', step: { source: 'd', target: 'a' } }]);
    }
  });

  it('rejects activation of invalid content and accepts the same insertion with a valid handler (row 12)', async () => {
    const bad = LikeC4Mutator.fromFiles(flow('    try { } catch { missing -> d }\n    d -> a\n'));
    rejects(bad, 'chain', () => bad.addViewChain('flow', CHAIN, { path: [0, 0, 0] }));
    const files = flow('    try { } catch { c -> d }\n    d -> a\n');
    const m = LikeC4Mutator.fromFiles(files);
    expect((await observeDynamicFlow(files, 'flow')).edgeEndpoints).toEqual([['d', 'a']]);
    m.addViewChain('flow', CHAIN, { path: [0, 0, 0] });
    expect(writtenChains(m)).toMatchObject([{ path: [0, 0, 0], segments: CALLS }]);
    expect((await observeDynamicFlow(m.serialize(), 'flow')).edgeEndpoints).toEqual([['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'a']]);
  });
});

describe('authored chain statements inside flows and parts (rows 13–15)', SLOW, () => {
  it('writes independently addressed chains into a top-level try and each handler', () => {
    const m = LikeC4Mutator.fromFiles(flow(''));
    const first = { segments: [{ source: 'd', target: 'c' }, { target: 'a' }] } satisfies ViewChainSpec;
    m.addViewFlow('flow', [0], { keyword: 'try', statements: [first], catch: { statements: [CHAIN] }, finally: { statements: [first] } });
    expect(m.serialize()).toEqual(flow('    try {\n      d -> c -> a\n    } catch {\n      ' + CHAIN_TEXT
      + '\n    } finally {\n      d -> c -> a\n    }\n'));
    expect(writtenChains(m).map(({ path, text }) => ({ path, text }))).toEqual([
      { path: [0, 0, 0], text: 'd -> c -> a' }, { path: [0, 1, 0], text: CHAIN_TEXT }, { path: [0, 2, 0], text: 'd -> c -> a' },
    ]);
  });

  it('uses the first active chain location when two chains activate an invalid handler', () => {
    const bad = LikeC4Mutator.fromFiles(flow('    try { alt { } } catch { missing -> d }\n'));
    rejects(bad, 'flow.statements[0]', () => bad.addViewFlow('flow', [0, 0, 1], {
      keyword: 'opt', statements: [CHAIN, CHAIN],
    }));
    rejects(bad, 'part.statements[0]', () => bad.addViewFlowPart('flow', [0, 0, 0, 0], {
      keyword: 'when', statements: [CHAIN, CHAIN],
    }));
  });

  it('checks activated content after a branch with just a step and refuses an inactive branch', () => {
    const step = { source: 'd', target: 'a' };
    const bad = LikeC4Mutator.fromFiles(flow('    try { alt { } } catch { missing -> d }\n'));
    rejects(bad, 'part', () => bad.addViewFlowPart('flow', [0, 0, 0, 0], { keyword: 'when', statements: [step] }));
    const inactive = LikeC4Mutator.fromFiles(flow('    try { } catch { alt { when { d -> a } } }\n'));
    rejects(inactive, 'part', () => inactive.addViewFlowPart('flow', [0, 1, 0, 1], { keyword: 'when', statements: [CHAIN] }));
  });

  it('writes chains in every body, alone and alongside steps and flows (row 13)', async () => {
    const m = LikeC4Mutator.fromFiles(flow(''));
    const control = { source: 'd', target: 'a' };
    const result = m.addViewFlow('flow', [0], { keyword: 'opt', statements: [
      CHAIN,
      { keyword: 'alt', parts: [
        { keyword: 'when', statements: [CHAIN, { keyword: 'par', statements: [CHAIN, control] }] },
        { keyword: 'if', statements: [CHAIN] },
        { keyword: 'else', statements: [CHAIN] },
      ] },
      { keyword: 'try', statements: [CHAIN], catch: { statements: [CHAIN] }, finally: { statements: [CHAIN] } },
    ] });
    expect(result).toEqual({ changedFiles: [FILE] });
    expect(m.addViewFlowPart('flow', [0, 1, 3], { keyword: 'when', title: 'Extra', statements: [CHAIN] }))
      .toEqual({ changedFiles: [FILE] });
    const expected = flow([
      '    opt {', '      ' + CHAIN_TEXT, '      alt {',
      '        when {', '          ' + CHAIN_TEXT, '          par {', '            ' + CHAIN_TEXT, '            d -> a', '          }', '        }',
      '        if {', '          ' + CHAIN_TEXT, '        }',
      '        else {', '          ' + CHAIN_TEXT, '        }',
      "        when 'Extra' {", '          ' + CHAIN_TEXT, '        }', '      }',
      '      try {', '        ' + CHAIN_TEXT, '      } catch {', '        ' + CHAIN_TEXT,
      '      } finally {', '        ' + CHAIN_TEXT, '      }', '    }', '',
    ].join('\n'));
    expect(m.serialize()).toEqual(expected);
    expect(m.getView('flow')!.steps).toEqual(LikeC4Mutator.fromFiles(expected).getView('flow')!.steps);
    const addresses = [[0, 0], [0, 1, 0, 0], [0, 1, 0, 1, 0], [0, 1, 1, 0],
      [0, 1, 2, 0], [0, 1, 3, 0], [0, 2, 0, 0], [0, 2, 1, 0], [0, 2, 2, 0]];
    expect(writtenChains(m)).toMatchObject(addresses.map((path) => ({ path, text: CHAIN_TEXT, segments: CALLS })));
    const direct = LikeC4Mutator.fromFiles(flow('    opt {\n    }\n'));
    direct.addViewChain('flow', CHAIN, { path: [0, 0] });
    expect(writtenChains(direct)[0]!.text).toBe(writtenChains(m)[0]!.text);
    const native = await observeDynamicFlow(m.serialize(), 'flow');
    const literal = await observeDynamicFlow(expected, 'flow');
    expect(native.parsed).toEqual(literal.parsed);
    expect(native.computed).toEqual(literal.computed);
    const hops = (await stepSequence(m.serialize(), 'flow')).flatMap((group) => group.steps);
    expect(hops).toHaveLength(19);
    expect(hops.every((hop) => !hop.backward)).toBe(true);
  });

  it('keeps recursive shape, hop and activated-content fields (row 14)', () => {
    const m = LikeC4Mutator.fromFiles(flow('    alt { when { d -> a } }\n'));
    const malformed = [
      { field: 'segments[0].source', value: { segments: [{ target: 'b' }, { target: 'c' }] } },
      { field: 'segments[1].extra', value: { segments: [CHAIN.segments[0], { target: 'c', extra: true }] } },
      { field: 'segments', value: { keyword: 'opt', ...CHAIN } },
      { field: 'source', value: { source: 'a', ...CHAIN } },
      { field: 'source', value: { keyword: 'opt', source: 'a' } },
      { field: 'segments[1].kind', value: { segments: [CHAIN.segments[0], { target: 'c', kind: 'undeclared' }] } },
    ];
    for (const { field, value } of malformed) {
      const statements = [{ source: 'd', target: 'a' }, value] as ViewAuthoredFlowPartSpec['statements'];
      rejects(m, 'flow.parts[0].statements[1].' + field, () => m.addViewFlow('flow', [1], {
        keyword: 'alt', parts: [{ keyword: 'when', statements }],
      }));
      rejects(m, 'part.statements[1].' + field, () => m.addViewFlowPart('flow', [0, 1], { keyword: 'else', statements }));
    }
    const primary = LikeC4Mutator.fromFiles(flow('    try { alt { } } catch { missing -> d }\n'));
    rejects(primary, 'flow.statements[0]', () => primary.addViewFlow('flow', [0, 0, 1], { keyword: 'opt', statements: [CHAIN] }));
    rejects(primary, 'part.statements[0]', () => primary.addViewFlowPart('flow', [0, 0, 0, 0], {
      keyword: 'when', statements: [CHAIN],
    }));
  });

  it.each([{ source: 'a', target: 'b' }, CHAIN])('applies the released parallel and contribution rules with %j (row 15)', (statement) => {
    const before = flow('    alt { when { d -> a } }\n');
    const m = LikeC4Mutator.fromFiles(before);
    const parallel: ViewAuthoredFlowSpec = { keyword: 'par', statements: [statement] };
    rejects(m, 'flow.statements[0].keyword', () => m.addViewFlow('flow', [1], { keyword: 'par', statements: [parallel] }));
    // Parts do not have a parallel keyword. A parallel nested directly in another parallel
    // inside a part therefore has one more statement component in its field.
    rejects(m, 'part.statements[0].statements[0].keyword', () => m.addViewFlowPart('flow', [0, 1], {
      keyword: 'else', statements: [{ keyword: 'par', statements: [parallel] }],
    }));
    rejects(m, 'flow.parts[1].statements', () => m.addViewFlow('flow', [1], {
      keyword: 'alt', parts: [{ keyword: 'when', statements: [parallel] }, { keyword: 'else', statements: [] }],
    }));
    rejects(m, 'part.statements[1].statements', () => m.addViewFlowPart('flow', [0, 1], {
      keyword: 'else', statements: [parallel, { keyword: 'loop', statements: [] }],
    }));
    const emptyChild: ViewAuthoredFlowSpec = { keyword: 'par', statements: [statement, { keyword: 'loop', statements: [] }] };
    rejects(m, 'flow.parts[0].statements[0].statements[1].statements', () => m.addViewFlow('flow', [1], {
      keyword: 'alt', parts: [{ keyword: 'when', statements: [emptyChild] }],
    }));
    rejects(m, 'part.statements[0].statements[1].statements', () => m.addViewFlowPart('flow', [0, 1], {
      keyword: 'else', statements: [emptyChild],
    }));
    m.addViewFlowPart('flow', [0, 1], { keyword: 'else', statements: [parallel] });
    const leaf = (path: number[]) => 'segments' in statement ? { type: 'chain', path, segments: CALLS } : {
      type: 'step', path, step: { source: { target: 'a' }, target: { target: 'b' }, direction: 'forward' },
    };
    const parallelRead = (path: number[]) => ({ type: 'parallel', keyword: 'par', path, statements: [leaf([...path, 0])] });
    const first = { keyword: 'when', path: [0, 0], statements: [
      { type: 'step', path: [0, 0, 0], step: { source: { target: 'd' }, target: { target: 'a' } } },
    ] };
    expect(m.getView('flow')!.steps).toMatchObject([
      { type: 'opaque', keyword: 'alt', path: [0], flow: { parts: [
        first, { keyword: 'else', path: [0, 1], statements: [parallelRead([0, 1, 0])] },
      ] } },
    ]);
    const other = LikeC4Mutator.fromFiles(before);
    other.addViewFlow('flow', [1], { keyword: 'alt', parts: [{ keyword: 'when', statements: [parallel] }] });
    expect(other.getView('flow')!.steps).toMatchObject([
      { type: 'opaque', keyword: 'alt', path: [0], flow: { parts: [first] } },
      { type: 'opaque', keyword: 'alt', path: [1], flow: { parts: [
        { keyword: 'when', path: [1, 0], statements: [parallelRead([1, 0, 0])] },
      ] } },
    ]);
  });
});

describe('released lookups and edits on newly written chains (row 16)', SLOW, () => {
  it('updates one returning hop, moves and removes the whole statement', async () => {
    const m = LikeC4Mutator.fromFiles(flow('    d -> c\n'));
    m.addViewChain('flow', { segments: [{ source: 'a', target: 'b' }, { target: 'a' }] }, { path: [0] });
    const manual = LikeC4Mutator.fromFiles(flow('    a -> b -> a\n    d -> c\n'));
    for (const current of [m, manual]) {
      current.updateViewStep('flow', { path: [0], segment: 1 }, { title: 'Return' });
      const native = await stepSequence(current.serialize(), 'flow');
      expect(native.flatMap((group) => group.steps)[1]).toMatchObject({ source: 'b', target: 'a', backward: true, title: 'Return' });
      expect(writtenChains(current)).toMatchObject([{ path: [0], segments: [{ direction: 'forward' }, { direction: 'backward', title: 'Return' }] }]);
      current.moveViewStep('flow', { path: [0] }, [2]);
      expect(current.serialize()).toEqual(flow("    d -> c\n    a -> b -> a 'Return'\n"));
      expect(writtenChains(current)).toMatchObject([{ path: [1], text: "a -> b -> a 'Return'" }]);
      current.removeViewStep('flow', { path: [1] });
      expect(current.serialize()).toEqual(flow('    d -> c\n'));
      expect(current.getView('flow')!.steps).toMatchObject([{ type: 'step', path: [0] }]);
    }
  });

  it('honours parallel cleanup and accepts a chain by address while protecting steps input', () => {
    const m = LikeC4Mutator.fromFiles(flow('    d -> a\n'));
    m.addViewChain('flow', CHAIN);
    rejects(m, 'steps[1].segments', () => m.addViewParallel('flow', { steps: [{ source: 'd', target: 'a' }, CHAIN] as never }));
    const manual = LikeC4Mutator.fromFiles(flow('    d -> a\n    ' + CHAIN_TEXT + '\n'));
    for (const current of [m, manual]) {
      current.addViewParallel('flow', { statements: [[1]] });
      expect(writtenChains(current)).toMatchObject([{ path: [1, 0], segments: CALLS }]);
      expect(current.removeViewStep('flow', { path: [1, 0] }).removedParallelBlocks).toEqual([[1]]);
      expect(current.serialize()).toEqual(flow('    d -> a\n'));
      expect(current.getView('flow')!.steps).toMatchObject([{ type: 'step', path: [0] }]);
    }
  });

  it('follows the released kind and navigateTo reference policies', () => {
    const m = LikeC4Mutator.fromFiles(flow(''));
    m.addViewChain('flow', { segments: [{ source: 'a', target: 'b' }, { target: 'c', kind: 'http', navigateTo: 'later' }] });
    const manual = LikeC4Mutator.fromFiles(flow('    a -> b -[http]-> c {\n      navigateTo later\n    }\n'));
    for (const current of [m, manual]) {
      rejects(current, 'name', () => current.removeKind('relationship', 'http'), ReferencedRemovalError.name);
      rejects(current, 'id', () => current.removeView('later'), ReferencedRemovalError.name);
      current.renameKind('relationship', 'http', 'calls');
      current.renameView('later', 'details');
      expect(writtenChains(current)).toMatchObject([{ path: [0], segments: [{}, {
        kind: { name: 'calls', form: 'bracket' }, body: { navigateTo: { text: 'details', target: 'details' } },
      }] }]);
    }
    expect(m.serialize()).toEqual(manual.serialize());
    expect(m.listViews()).toEqual(manual.listViews());
  });
});
