import { describe, expect, it } from 'vitest';
import {
  InvalidWriteError, LikeC4Mutator, LikeC4Workspace, type ViewChainSegmentAddress,
} from '../../src/index.js';
import { linkedCatalogueReferences, linkedKindReferences, observeDynamicFlow, parsedViews } from '../helpers/likec4-model.js';
import { stepSequence } from '../helpers/view-writes.js';

const SLOW = { timeout: 120_000 };
const MODEL = 'specification { element service relationship http relationship rpc }\n'
  + 'model { a = service { child = service } b = service c = service d = service x = service p = service { child = service } q = service }\n';
const OTHER = '  dynamic view later { d -> a }\n  view index { include * }\n';
const FILE = 'm.c4';
const files = (body: string) => ({
  [FILE]: MODEL + 'views {\n  dynamic view flow {\n' + body + '  }\n' + OTHER + '}\n',
  'other.c4': '// keep\n',
});
const root = (chain: string) => files('    ' + chain + '\n');

function rejects(m: LikeC4Mutator, field: string, run: () => unknown): void {
  const before = m.serialize();
  const view = m.getView('flow');
  expect(run).toThrow(expect.objectContaining({ field }));
  expect(m.serialize()).toEqual(before);
  expect(m.getView('flow')).toEqual(view);
}

function selected(m: LikeC4Mutator, path: number[]) {
  let entries = m.getView('flow')?.steps ?? [];
  for (let depth = 0; depth < path.length; depth++) {
    const entry = entries[path[depth]!];
    if (depth === path.length - 1 && (entry?.type === 'chain' || entry?.type === 'step')) return entry;
    if (entry?.type === 'parallel') entries = entry.statements;
    else if (entry?.type === 'opaque' && entry.flow) {
      entries = entry.flow.parts.length ? entry.flow.parts[path[++depth]!]?.statements ?? [] : entry.flow.statements;
    } else break;
  }
  throw new Error('Missing written step or chain at ' + JSON.stringify(path));
}

function hops(m: LikeC4Mutator, path: number[]) {
  const leaf = selected(m, path);
  return leaf.type === 'step' ? [leaf.step] : leaf.segments;
}

const native = async (source: Record<string, string>) => (await stepSequence(source, 'flow')).flatMap((group) => group.steps);

describe('written hop removals (row 29)', SLOW, () => {
  it.each([
    { name: 'first hop, reducing to one step', path: [0], segment: 0,
      before: "    // Chain owner\n    a -> b 'old' { /* gone */ navigateTo later } -> c 'keep' // outside\n",
      after: "    // Chain owner\n    b -> c 'keep' // outside\n", pairs: [['b', 'c']], titles: ['keep'] },
    { name: 'middle hop inside a branch', path: [0, 0, 0], segment: 1,
      before: "    alt {\n      when {\n        a -> b 'first' { /* kept */ notes 'Note' } -> x 'old' { /* gone */ notes 'Old' } .http c 'last'\n      }\n    }\n",
      after: "    alt {\n      when {\n        a -> b 'first' { /* kept */ notes 'Note' } .http c 'last'\n      }\n    }\n",
      pairs: [['a', 'b'], ['b', 'c']], titles: ['first', 'last'] },
    { name: 'tail inside an ordinary flow', path: [0, 0], segment: 2,
      before: "    opt {\n      a -> b 'first' -[http]-> x 'middle' -> c 'old' { /* gone */ notes 'Old' } // outside\n    }\n",
      after: "    opt {\n      a -> b 'first' -[http]-> x 'middle' // outside\n    }\n",
      pairs: [['a', 'b'], ['b', 'x']], titles: ['first', 'middle'] },
  ])('removes the $name and leaves neighbours intact', async ({ path, segment, before, after, pairs, titles }) => {
    const m = LikeC4Mutator.fromFiles(files(before));
    expect(m.removeViewChainSegment('flow', { path, segment, text: hops(m, path)[segment]!.text })).toEqual({ changedFiles: [FILE] });
    expect(m.serialize()).toEqual(files(after));
    expect(selected(m, path).type).toBe(pairs.length === 1 ? 'step' : 'chain');
    expect(hops(m, path).map(({ source, target }) => [source.target, target.target])).toEqual(pairs);
    expect(hops(m, path).map(({ title }) => title)).toEqual(titles);
    const steps = await native(m.serialize());
    expect(steps.map(({ source, target }) => [source, target])).toEqual(pairs);
    expect(steps.map(({ backward }) => backward)).toEqual(pairs.map(() => false));
  });
});

describe('physical references of surviving hops (row 30)', SLOW, () => {
  it('carries the kind declaration when it follows the changed chain in the same file', () => {
    const withLateKind = (chain: string) => {
      const input = root(chain);
      return { ...input, [FILE]: input[FILE].replace(' relationship http', '') + 'specification { relationship http }\n' };
    };
    const m = LikeC4Mutator.fromFiles(withLateKind('a -> b .http c'));
    expect(m.removeViewChainSegment('flow', { path: [0], segment: 0 })).toEqual({ changedFiles: [FILE] });
    expect(m.serialize()).toEqual(withLateKind('b .http c'));
    expect(hops(m, [0])).toMatchObject([{ kind: { name: 'http', form: 'dot' } }]);
  });

  it('retains an authored connector whose kind already has no declaration', () => {
    const m = LikeC4Mutator.fromFiles(root('a -[unknown]-> b -> c'));
    expect(m.removeViewChainSegment('flow', { path: [0], segment: 1 })).toEqual({ changedFiles: [FILE] });
    expect(m.serialize()).toEqual(root('a -[unknown]-> b'));
    expect(hops(m, [0])).toMatchObject([{ kind: { name: 'unknown', form: 'bracket' } }]);
  });

  it.each([
    { segment: 0, next: 'b .rpc c { navigateTo later } -[http]-> d { navigateTo later }' },
    { segment: 1, next: 'a -[http]-> b { navigateTo later } -[http]-> d { navigateTo later }' },
    { segment: 2, next: 'a -[http]-> b { navigateTo later } .rpc c { navigateTo later }' },
  ])('drops the owned references of hop $segment and keeps the rest by source position', async ({ segment, next }) => {
    const chain = 'a -[http]-> b { navigateTo later } .rpc c { navigateTo later } -[http]-> d { navigateTo later }';
    const before = root(chain);
    const after = root(next);
    const m = LikeC4Mutator.fromFiles(before);
    m.removeViewChainSegment('flow', { path: [0], segment });
    expect(m.serialize()).toEqual(after);
    expect(m.getView('flow')!.steps).toEqual(LikeC4Mutator.fromFiles(after).getView('flow')!.steps);
    const start = before[FILE].indexOf(chain);
    const refs = async (source: Record<string, string>, length: number) => (await linkedCatalogueReferences(source, {
      declarationLocations: true,
    })).filter(({ offset, file }) => file === FILE && start <= offset && offset < start + length);
    const sites = (text: string) => Array.from(text.matchAll(/\b(a|b|c|d|later)\b/g), ({ 0: spelling, index }) => ({
      offset: start + index,
      text: spelling,
      ...(spelling === 'later' ? { role: 'navigate-to', target: { view: 'later' } }
        : { role: 'step-endpoint', target: { model: spelling }, declaration: { file: FILE, offset: MODEL.indexOf(' ' + spelling + ' = service') + 1 } }),
    }));
    expect(await refs(before, chain.length)).toMatchObject(sites(chain));
    expect(await refs(after, next.length)).toMatchObject(sites(next));
    expect((await parsedViews(after)).filter(({ view }) => view.id === 'later')).toMatchObject([{ file: FILE }]);
    expect(MODEL.match(/\brelationship (?:http|rpc)\b/g)).toEqual(['relationship http', 'relationship rpc']);
    for (const [source, text] of [[before, chain], [after, next]] as const) {
      const kinds = (await linkedKindReferences(source)).filter(({ offset, file }) => file === FILE && start <= offset && offset < start + text.length);
      expect(kinds).toMatchObject(Array.from(text.matchAll(/\b(http|rpc)\b/g), ({ 0: kind, index }) => ({
        offset: start + index, target: kind, place: { construct: 'connector', context: 'step' },
      })));
    }
  });

  it('keeps the first target token when a chain becomes a step and proves both shared bindings', async () => {
    const app = 'app/model.c4';
    const reader = 'reader/model.c4';
    const view = 'app/flow.c4';
    const shared = 'shared/flow.c4';
    const alpha = 'alpha/model.c4';
    const external = 'specification { element service }\nmodel { remote = service { api = service } }\n';
    const chain = "a -> b 'old' { navigateTo later } .http remote.api 'keep'";
    const kept = "b .http remote.api 'keep'";
    const written = (id: string, body: string) => `import remote from 'alpha'\nviews { dynamic view ${id} { ${body} } }\n`;
    const definitions = MODEL + 'views {\n' + OTHER + '}\n';
    const input = {
      [app]: definitions, [reader]: '// independent reader declarations\n' + definitions,
      [view]: written('flow', chain), [shared]: written('sharedFlow', chain), [alpha]: external,
    };
    const appConfig = { name: 'app', include: { paths: ['../shared'] } };
    const readerConfig = { name: 'reader', include: { paths: ['../shared'] } };
    const providerConfig = { name: 'alpha' };
    const configs = {
      'app/likec4.config.json': JSON.stringify(appConfig), 'alpha/likec4.config.json': JSON.stringify(providerConfig),
      'reader/likec4.config.json': JSON.stringify(readerConfig),
    };
    const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: input, configs });
    for (const project of ['app', 'reader']) {
      expect(workspace.select(project).files).toContain(shared);
      expect(workspace.select(project).editableFiles).not.toContain(shared);
      expect(workspace.bind(project).getView('sharedFlow')?.steps).toMatchObject([{ type: 'chain', path: [0] }]);
    }
    const m = workspace.bind('app');
    rejects(m, 'address', () => m.removeViewChainSegment('sharedFlow', { path: [0], segment: 0 }));
    m.removeViewChainSegment('flow', { path: [0], segment: 0 });
    const after = { ...input, [view]: written('flow', kept) };
    expect(m.serialize()).toEqual(after);
    const step = { type: 'step', path: [0], step: {
        source: { text: 'b', target: 'b' }, target: { text: 'remote.api', target: '@alpha.remote.api' },
        direction: 'forward', kind: { name: 'http', form: 'dot' }, title: 'keep',
    } };
    expect(selected(m, [0])).toMatchObject(step);
    // Reopen the authored result as shared input. Shared input is read-only in both projections.
    const sharedAfter = { ...after, [shared]: written('sharedFlow', kept) };
    const reloaded = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sharedAfter, configs });
    for (const [config, model] of [[appConfig, app], [readerConfig, reader]] as const) {
      expect(reloaded.bind(config.name).getView('sharedFlow')?.steps).toMatchObject([step]);
      const configuredProjects = [
        { root: config.name, config, members: [shared, model] },
        { root: providerConfig.name, config: providerConfig, members: [alpha] },
      ];
      for (const [source, body] of [[input, chain], [sharedAfter, kept]] as const) {
        const files = { [model]: source[model], [shared]: source[shared], [alpha]: source[alpha] };
        const refs = await linkedCatalogueReferences(files, { configuredProjects, declarationLocations: true, viewDeclarationLocations: true });
        const start = source[shared].indexOf(body);
        const physical = (name: string) => ({ file: model, offset: source[model].indexOf(` ${name} = service`) + 1 });
        expect(refs.filter((ref) => ref.file === shared && ref.offset >= start)).toMatchObject([
          ...(body === chain ? [{ text: 'a', offset: start, declaration: physical('a') }] : []),
          { text: 'b', offset: start + body.indexOf('b '), declaration: physical('b') },
          ...(body === chain ? [{ text: 'later', role: 'navigate-to', offset: start + body.indexOf('later'),
            declaration: { file: model, offset: source[model].indexOf('dynamic view later') } }] : []),
          { text: 'remote.api', offset: start + body.indexOf('remote.api'), declaration: { file: alpha, offset: external.indexOf('api = service') } },
        ]);
        expect((await linkedKindReferences(files, { configuredProjects, declarationLocations: true })).filter((ref) => ref.file === shared))
          .toMatchObject([{ target: 'http', offset: start + body.indexOf('http'), place: { construct: 'connector', context: 'step' },
            declaration: { file: model, offset: source[model].indexOf('relationship http') + 'relationship '.length } }]);
      }
      const rebound = written('sharedFlow', "d .http remote.api 'keep'");
      const refs = await linkedCatalogueReferences({ [model]: after[model], [shared]: rebound, [alpha]: external }, {
        configuredProjects, declarationLocations: true,
      });
      expect(refs.filter((ref) => ref.file === shared && ref.role === 'step-endpoint')).toMatchObject([
        { text: 'd', offset: sharedAfter[shared].indexOf(kept), declaration: { file: model, offset: after[model].indexOf(' d = service') + 1 } },
        { text: 'remote.api', declaration: { file: alpha, offset: external.indexOf('api = service') } },
      ]);
    }
  });
});

describe('removal preconditions and rejections (row 31)', SLOW, () => {
  it('distinguishes a non-chain address from a written chain that cannot contribute', () => {
    const before = files('    a -> b\n    a -> missing -> c\n');
    const m = LikeC4Mutator.fromFiles(before);
    expect(() => m.removeViewChainSegment('flow', { path: [0], segment: 0 })).toThrow(expect.objectContaining({
      name: InvalidWriteError.name, field: 'path', detail: 'expected the address of a chain',
    }));
    expect(() => m.removeViewChainSegment('flow', { path: [1], segment: 0 })).toThrow(expect.objectContaining({
      name: InvalidWriteError.name, field: 'address', detail: 'the chain does not contribute on its own',
    }));
    expect(m.serialize()).toEqual(before);
  });

  it('preserves parsed direction across thinning, including a changed returning pair', async () => {
    const input = root('a -> b -> c -> a -> b -> a');
    const expected = root('b -> c -> a -> b -> a');
    expect((await native(input)).map(({ backward }) => backward)).toEqual([false, false, false, false, true]);
    expect((await native(expected)).map(({ backward }) => backward)).toEqual([false, false, false, true]);
    const m = LikeC4Mutator.fromFiles(input);
    m.removeViewChainSegment('flow', { path: [0], segment: 0 });
    expect(m.serialize()).toEqual(expected);
    expect(hops(m, [0]).map(({ direction }) => direction)).toEqual(['forward', 'forward', 'forward', 'backward']);
    const pair = LikeC4Mutator.fromFiles(root('a -> b -> a'));
    rejects(pair, 'segment', () => pair.removeViewChainSegment('flow', { path: [0], segment: 0 }));
  });

  it('checks the rebound hop with its new source and all of its authored fields', async () => {
    const hierarchical = LikeC4Mutator.fromFiles(root('q -> a -> x -> a.child'));
    rejects(hierarchical, 'segment', () => hierarchical.removeViewChainSegment('flow', { path: [0], segment: 1 }));
    const old = 'a -> b -> x -> c { navigateTo index }';
    const m = LikeC4Mutator.fromFiles(root(old));
    expect((await observeDynamicFlow(root(old), 'flow')).edgeEndpoints).toEqual([['a', 'b'], ['b', 'x'], ['x', 'c']]);
    rejects(m, 'segment', () => m.removeViewChainSegment('flow', { path: [0], segment: 1 }));
    m.removeViewChainSegment('flow', { path: [0], segment: 0 });
    expect(m.serialize()).toEqual(root('b -> x -> c { navigateTo index }'));
    expect(m.getView('flow')!.steps).toMatchObject([{ type: 'chain', path: [0], segments: [
      { segment: 0, source: { target: 'b' }, target: { target: 'x' }, direction: 'forward', text: 'b -> x' },
      { segment: 1, source: { target: 'x' }, target: { target: 'c' }, direction: 'forward', text: ' -> c { navigateTo index }',
        body: { navigateTo: { text: 'index', target: null } } },
    ] }]);
  });

  it('keeps a surviving written parent–child hop and rejects dropped chains on address', async () => {
    const retained = root('p -> p.child -> q');
    expect((await observeDynamicFlow(retained, 'flow')).edgeEndpoints).toEqual([['p', 'p.child'], ['p.child', 'q']]);
    const m = LikeC4Mutator.fromFiles(retained);
    m.removeViewChainSegment('flow', { path: [0], segment: 1 });
    expect(m.serialize()).toEqual(root('p -> p.child'));
    expect(selected(m, [0])).toMatchObject({ type: 'step', step: { target: { target: 'p.child' } } });
    for (const chain of ['a -> missing -> c', 'a <- b -> c']) {
      const invalid = LikeC4Mutator.fromFiles(root(chain));
      rejects(invalid, 'address', () => invalid.removeViewChainSegment('flow', { path: [0], segment: 0 }));
    }
  });

  it.each([
    ['address', null], ['path', { path: [], segment: 0 }], ['path', { path: [9], segment: 0 }],
    ['path', { path: [1], segment: 0 }], ['segment', { path: [0] }],
    ['segment', { path: [0], segment: 8 }], ['text', { path: [0], segment: 1, text: 'old' }],
  ])('names the defective removal address field %s', (field, address) => {
    const m = LikeC4Mutator.fromFiles(files('    a -> b -> c\n    d -> a\n'));
    rejects(m, field, () => m.removeViewChainSegment('flow', address as ViewChainSegmentAddress));
  });

  it('preserves source on selection, permissions and parser rejection', async () => {
    const m = LikeC4Mutator.fromFiles(root('a -> b -> c'));
    for (const id of ['missing', 'index']) rejects(m, 'id', () => m.removeViewChainSegment(id, { path: [0], segment: 1 }));
    const broken = LikeC4Mutator.fromFiles({ ...root('a -> b -> c'), [FILE]: root('a -> b -> c')[FILE] + 'model {' });
    rejects(broken, 'address', () => broken.removeViewChainSegment('flow', { path: [0], segment: 1 }));
    const bound = (await LikeC4Workspace.fromFiles({
      rootName: 'workspace', files: { 'app/model.c4': MODEL, 'shared/v.c4': 'views { dynamic view flow { a -> b -> c } }' },
      configs: { 'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}' },
    })).bind('app');
    rejects(bound, 'address', () => bound.removeViewChainSegment('flow', { path: [0], segment: 1 }));
  });
});

describe('released mutations after hop removal (row 32)', () => {
  it('treats the surviving chain the same as authored DSL', () => {
    const m = LikeC4Mutator.fromFiles(root('a -> b -> c -> d'));
    m.removeViewChainSegment('flow', { path: [0], segment: 0 });
    const manual = LikeC4Mutator.fromFiles(root('b -> c -> d'));
    for (const current of [m, manual]) {
      const before = current.serialize();
      expect(() => current.moveElement('d', { parent: 'c' })).toThrow(InvalidWriteError);
      expect(current.serialize()).toEqual(before);
      current.renameElement('b', 'relay');
      expect(hops(current, [0])[0]).toMatchObject({ source: { text: 'relay', target: 'relay' }, target: { target: 'c' } });
      current.removeViewStep('flow', { path: [0] });
      expect(current.getView('flow')?.steps).toEqual([]);
    }
    expect(m.serialize()).toEqual(manual.serialize());
    expect(m.listViews()).toEqual(manual.listViews());
  });
});
