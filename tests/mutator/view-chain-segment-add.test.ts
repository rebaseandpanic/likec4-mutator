import { describe, expect, it } from 'vitest';
import {
  InvalidWriteError, LikeC4Mutator, LikeC4Workspace, ReferencedRemovalError, type ViewChainAddress, type ViewChainFirstSegmentSpec,
} from '../../src/index.js';
import { computedViews, linkedCatalogueReferences, linkedKindReferences, observeDynamicFlow, parsedViews } from '../helpers/likec4-model.js';
import { stepSequence } from '../helpers/view-writes.js';

const SLOW = { timeout: 120_000 };
const MODEL = 'specification { element service relationship http }\n'
  + 'model { a = service b = service c = service d = service x = service p = service { child = service } q = service }\n';
const VIEWS = '  dynamic view later { d -> a }\n  view index { include * }\n';
const FILE = 'm.c4';
const files = (body: string, eol = '\n') => ({
  [FILE]: (MODEL + 'views {\n  dynamic view flow {\n' + body + '  }\n' + VIEWS + '}\n').replaceAll('\n', eol),
  'other.c4': '// unchanged\n',
});
const top = (chain: string) => files('    ' + chain + '\n');

function rejects(m: LikeC4Mutator, field: string, run: () => unknown, name = InvalidWriteError.name): void {
  const before = m.serialize();
  const view = m.getView('flow');
  expect(run).toThrow(expect.objectContaining({ name, field }));
  expect(m.serialize()).toEqual(before);
  expect(m.getView('flow')).toEqual(view);
}

function reads(m: LikeC4Mutator, path: number[]) {
  let entries = m.getView('flow')?.steps ?? [];
  for (let depth = 0; depth < path.length; depth++) {
    const entry = entries[path[depth]!];
    if (depth === path.length - 1 && entry?.type === 'chain') return entry;
    if (entry?.type === 'parallel') entries = entry.statements;
    else if (entry?.type === 'opaque' && entry.flow) {
      entries = entry.flow.parts.length ? entry.flow.parts[path[++depth]!]?.statements ?? [] : entry.flow.statements;
    } else break;
  }
  throw new Error('Missing written chain ' + JSON.stringify(path));
}

const nativeSteps = async (source: Record<string, string>) => (await stepSequence(source, 'flow')).flatMap((group) => group.steps);
const directions = async (source: Record<string, string>) => (await nativeSteps(source)).map(({ backward }) => backward);

describe('insertion at hop boundaries (row 21)', SLOW, () => {
  const cases = [
    { name: 'first at the root', path: [0], at: 0, segment: { source: 'd', target: 'x', title: 'New' },
      before: "    a -> b 'Keep' -> c\n", after: "    d -> x 'New' -> b 'Keep' -> c\n", pairs: [['d', 'x'], ['x', 'b'], ['b', 'c']] },
    { name: 'middle in an ordinary flow, in CRLF', path: [0, 0], at: 1, segment: { target: 'x', title: 'New' }, eol: '\r\n',
      before: "    opt {\n      a -> b 'Keep'\n        -> c // neighbour\n    }\n",
      after: "    opt {\n      a -> b 'Keep' -> x 'New'\n        -> c // neighbour\n    }\n", pairs: [['a', 'b'], ['b', 'x'], ['x', 'c']] },
    { name: 'tail in a branch', path: [0, 0, 0], at: 2, segment: { target: 'x', title: 'New', kind: 'http' },
      before: "    alt {\n      when {\n        a -> b 'Keep' -> c\n      }\n    }\n",
      after: "    alt {\n      when {\n        a -> b 'Keep' -> c -[http]-> x 'New'\n      }\n    }\n", pairs: [['a', 'b'], ['b', 'c'], ['c', 'x']] },
    { name: 'middle in par', path: [0, 0], at: 1, segment: { target: 'x', title: 'New', description: 'Details', line: 'dashed' },
      before: "    par {\n      a -> b 'Keep' -> c\n    }\n",
      after: "    par {\n      a -> b 'Keep' -> x 'New' {\n        description 'Details'\n        line dashed\n      } -> c\n    }\n",
      pairs: [['a', 'b'], ['b', 'x'], ['x', 'c']] },
  ];

  it.each(cases)('inserts $name with the neighbouring text intact', async ({ path, at, segment, eol, before, after, pairs }) => {
    const m = LikeC4Mutator.fromFiles(files(before, eol));
    const old = reads(m, path);
    expect(m.addViewChainSegment('flow', { path, text: old.text }, at, segment)).toEqual({ changedFiles: [FILE] });
    expect(m.serialize()).toEqual(files(after, eol));
    const chain = reads(m, path);
    expect(chain.segments.map(({ source, target }) => [source.target, target.target])).toEqual(pairs);
    expect(chain.segments[at]).toMatchObject({ title: 'New', direction: 'forward' });
    expect(chain.segments.filter((_, index) => index !== at).map(({ text }) => text.replace(/^\S+(?= ->)/, '')))
      .toEqual(old.segments.map(({ text }) => text.replace(/^\S+(?= ->)/, '')));
    const native = await nativeSteps(m.serialize());
    expect(native.map(({ source, target }) => [source, target])).toEqual(pairs);
    expect(native.map(({ backward }) => backward)).toEqual([false, false, false]);
  });
});

describe('preserving surviving directions (row 22)', SLOW, () => {
  it.each([
    ['b -> a -> b -> a', 3, 'c', 'b -> a -> b -> a -> c', [false, true, false, false]],
    ['c -> b -> a -> b -> a', 3, 'c', 'c -> b -> a -> b -> c -> a', [false, false, true, true, false]],
  ] as const)('uses original indices before and after the insertion in %s', async (before, at, target, after, backward) => {
    const m = LikeC4Mutator.fromFiles(top(before));
    expect(m.addViewChainSegment('flow', { path: [0] }, at, { target })).toEqual({ changedFiles: [FILE] });
    expect(m.serialize()).toEqual(top(after));
    expect(reads(m, [0]).segments.map(({ direction }) => direction === 'backward')).toEqual(backward);
    expect(await directions(m.serialize())).toEqual(backward);
  });

  it('rejects a direction change in the same chain in active and inactive bodies', async () => {
    const before = 'a -> b -> c -> b -> a';
    const wouldBe = 'a -> b -> x -> c -> b -> a';
    expect(await directions(top(before))).toEqual([false, false, true, true]);
    expect(await directions(top(wouldBe))).toEqual([false, false, false, false, true]);
    const inactive = files('    try { } catch { ' + before + ' }\n    d -> q\n');
    const native = await observeDynamicFlow(inactive, 'flow');
    expect(native.edgeEndpoints).toEqual([['d', 'q']]);
    expect(native.parsed).toMatchObject([{ type: 'step', step: { source: 'd', target: 'q' } }]);
    for (const [source, path] of [[top(before), [0]], [inactive, [0, 1, 0]]] as const) {
      const m = LikeC4Mutator.fromFiles(source);
      expect(reads(m, [...path]).segments[2]).toMatchObject({ direction: 'backward' });
      rejects(m, 'at', () => m.addViewChainSegment('flow', { path: [...path] }, 1, { target: 'x' }));
    }
  });

  it('keeps a returning direction even when the reverse hop now matches an earlier pair', async () => {
    const before = top('b -> c -> a -> b -> a');
    const after = top('a -> b -> c -> a -> b -> a');
    expect(await directions(before)).toEqual([false, false, false, true]);
    expect(await directions(after)).toEqual([false, false, false, false, true]);
    const m = LikeC4Mutator.fromFiles(before);
    m.addViewChainSegment('flow', { path: [0] }, 0, { source: 'a', target: 'b' });
    expect(m.serialize()).toEqual(after);
    expect(reads(m, [0]).segments.map(({ direction }) => direction)).toEqual(['forward', 'forward', 'forward', 'forward', 'backward']);
  });

  it('preserves parsed directions while the diagram changes its rendering of the edge', async () => {
    const before = top('a -> b -> c -> a');
    const after = top('c -> a -> b -> c -> a');
    expect(await directions(before)).toEqual([false, false, false]);
    expect(await directions(after)).toEqual([false, false, false, false]);
    expect((await computedViews(before)).flow!.steps.at(-1)).toMatchObject({ source: 'c', target: 'a', backward: true });
    expect((await computedViews(after)).flow!.steps.at(-1)).toMatchObject({ source: 'c', target: 'a', backward: false });
    const m = LikeC4Mutator.fromFiles(before);
    m.addViewChainSegment('flow', { path: [0] }, 0, { source: 'c', target: 'a' });
    expect(m.serialize()).toEqual(after);
    expect(reads(m, [0]).segments.at(-1)).toMatchObject({ direction: 'forward' });
  });
});

describe('chain preconditions and address fields (row 23)', SLOW, () => {
  it('describes why a single step cannot be addressed as a chain', () => {
    const input = top('a -> b');
    const m = LikeC4Mutator.fromFiles(input);
    expect(() => m.addViewChainSegment('flow', { path: [0] }, 1, { target: 'x' })).toThrow(expect.objectContaining({
      name: InvalidWriteError.name, field: 'path', detail: 'expected the address of a chain',
    }));
    expect(m.serialize()).toEqual(input);
  });

  it.each(['a -> missing -> c', 'a <- b -> c'])('rejects a dropped chain %s', async (chain) => {
    const source = files('    ' + chain + '\n    d -> q\n');
    expect((await observeDynamicFlow(source, 'flow')).edgeEndpoints).toEqual([['d', 'q']]);
    const m = LikeC4Mutator.fromFiles(source);
    rejects(m, 'address', () => m.addViewChainSegment('flow', { path: [0] }, 2, { target: 'x' }));
  });

  it('accepts a written parent–child chain and an intrinsically present chain in an inactive handler', async () => {
    const parentChild = top('p -> p.child -> q');
    const native = await observeDynamicFlow(parentChild, 'flow');
    expect(native.edgeEndpoints).toEqual([['p', 'p.child'], ['p.child', 'q']]);
    expect(native.parsed).toMatchObject([{ type: 'series' }]);
    const m = LikeC4Mutator.fromFiles(parentChild);
    rejects(m, 'at', () => m.addViewChainSegment('flow', { path: [0] }, 0, { source: 'x', target: 'p' }));
    m.addViewChainSegment('flow', { path: [0] }, 1, { target: 'x' });
    expect(m.serialize()).toEqual(top('p -> p.child -> x -> q'));
    expect(reads(m, [0]).segments.map(({ target }) => target.target)).toEqual(['p.child', 'x', 'q']);
    const inactive = LikeC4Mutator.fromFiles(files('    try { } catch { a -> b -> c }\n    d -> q\n'));
    inactive.addViewChainSegment('flow', { path: [0, 1, 0] }, 2, { target: 'x' });
    expect(reads(inactive, [0, 1, 0]).segments.map(({ target }) => target.target)).toEqual(['b', 'c', 'x']);
    expect((await observeDynamicFlow(inactive.serialize(), 'flow')).edgeEndpoints).toEqual([['d', 'q']]);
  });

  it.each([
    ['address', null], ['path', {}], ['path', { path: [9] }], ['path', { path: [1] }],
    ['path', { path: [2] }], ['text', { path: [0], text: 'stale' }], ['address.segment', { path: [0], segment: 0 }],
  ])('rejects an invalid chain address on %s', (field, address) => {
    const m = LikeC4Mutator.fromFiles(files('    a -> b -> c\n    a -> b\n    loop { d -> q }\n'));
    rejects(m, field, () => m.addViewChainSegment('flow', address as ViewChainAddress, 1, { target: 'x' }));
  });

  it('checks editability at selection and requires the edited file to parse', async () => {
    const m = LikeC4Mutator.fromFiles(top('a -> b -> c'));
    for (const id of ['missing', 'index']) rejects(m, 'id', () => m.addViewChainSegment(id, { path: [0] }, 1, { target: 'x' }));
    const broken = LikeC4Mutator.fromFiles({ ...top('a -> b -> c'), [FILE]: top('a -> b -> c')[FILE] + 'model {' });
    rejects(broken, 'at', () => broken.addViewChainSegment('flow', { path: [0] }, 1, { target: 'x' }));
    const bound = (await LikeC4Workspace.fromFiles({
      rootName: 'workspace', files: { 'app/model.c4': MODEL, 'shared/v.c4': 'views { dynamic view flow { a -> b -> c } }' },
      configs: { 'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}' },
    })).bind('app');
    rejects(bound, 'id', () => bound.addViewChainSegment('flow', { path: [] }, 1, { target: 'x' }));
  });
});

describe('authored check of each changed hop (row 24)', SLOW, () => {
  it('explains an invalid boundary and a parent-child hop', () => {
    const m = LikeC4Mutator.fromFiles(top('a -> b -> c'));
    const address = { path: [0] };
    expect(() => m.addViewChainSegment('flow', address, 3, { target: 'x' })).toThrow(expect.objectContaining({
      name: InvalidWriteError.name, field: 'at', detail: 'expected a hop boundary from 0 through the chain length',
    }));
    expect(() => m.addViewChainSegment('flow', address, 0, { source: 'p', target: 'p.child' })).toThrow(expect.objectContaining({
      name: InvalidWriteError.name, field: 'segment.target', detail: expect.stringContaining('are a parent and its descendant'),
    }));
    expect(m.serialize()).toEqual(top('a -> b -> c'));
  });

  it.each([
    ['at', -1, { target: 'x' }], ['at', 1.5, { target: 'x' }], ['at', 3, { target: 'x' }],
    ['segment', 1, null], ['segment.source', 0, { target: 'c' }], ['segment.source', 1, { source: 'b', target: 'x' }],
    ['segment.target', 1, {}], ['segment.direction', 1, { target: 'x', direction: 'forward' }],
    ['segment.extra', 1, { target: 'x', extra: true }], ['segment.target', 1, { target: 'missing' }],
    ['segment.target', 0, { source: 'p', target: 'p.child' }], ['segment.kind', 1, { target: 'x', kind: 'unknown' }],
    ['segment.navigateTo', 1, { target: 'x', navigateTo: 'index' }], ['segment.color', 1, { target: 'x', color: 'unknown' }],
    ['segment.title', 1, { target: 'x', title: '\ud800' }],
  ] as const)('rejects %s for boundary %s and hop %j', (field, at, hop) => {
    const m = LikeC4Mutator.fromFiles(top('a -> b -> c'));
    rejects(m, field, () => m.addViewChainSegment('flow', { path: [0] }, at, hop as ViewChainFirstSegmentSpec));
  });

  it('checks all properties of the rebound hop and leaves an untouched hop alone', async () => {
    const m = LikeC4Mutator.fromFiles(top('a -> b -> c { navigateTo index }'));
    expect((await observeDynamicFlow(m.serialize(), 'flow')).edgeEndpoints).toEqual([['a', 'b'], ['b', 'c']]);
    rejects(m, 'at', () => m.addViewChainSegment('flow', { path: [0] }, 1, { target: 'x' }));
    m.addViewChainSegment('flow', { path: [0] }, 2, { target: 'x' });
    expect(m.serialize()).toEqual(top('a -> b -> c { navigateTo index } -> x'));
    expect(reads(m, [0]).segments).toMatchObject([
      { target: { target: 'b' } }, { text: ' -> c { navigateTo index }' }, { target: { target: 'x' } },
    ]);
    const rebound = LikeC4Mutator.fromFiles(top('a -> b -> p.child'));
    rejects(rebound, 'at', () => rebound.addViewChainSegment('flow', { path: [0] }, 1, { target: 'p' }));
  });

  it('accepts a self-loop as the released step writer does', () => {
    const m = LikeC4Mutator.fromFiles(top('a -> b -> x'));
    const control = LikeC4Mutator.fromFiles(top('a -> b -> x'));
    control.addViewStep('flow', { source: 'x', target: 'x' });
    m.addViewChainSegment('flow', { path: [0] }, 2, { target: 'x' });
    expect(control.serialize()).toEqual(files('    a -> b -> x\n    x -> x\n'));
    expect(m.serialize()).toEqual(top('a -> b -> x -> x'));
    const hop = (source: string, target: string) => ({ source: { target: source }, target: { target }, direction: 'forward' });
    const existing = [{ ...hop('a', 'b'), segment: 0 }, { ...hop('b', 'x'), segment: 1 }];
    const loop = hop('x', 'x');
    expect(control.getView('flow')!.steps).toMatchObject([
      { type: 'chain', path: [0], segments: existing }, { type: 'step', path: [1], step: loop },
    ]);
    expect(m.getView('flow')!.steps).toMatchObject([
      { type: 'chain', path: [0], segments: [...existing, { ...loop, segment: 2 }] },
    ]);
  });
});

describe('physical references during hop insertion (row 25)', SLOW, () => {
  it.each([0, 2])('preserves the references outside insertion at %s in both projects', async (at) => {
    const declaration = 'app/model.c4';
    const view = 'app/view.c4';
    const old = 'a -[http]-> b { navigateTo later } .http c';
    const next = at === 0 ? 'd -> x -[http]-> b { navigateTo later } .http c' : old + ' -> x';
    const sources = { [declaration]: MODEL + 'views {\n' + VIEWS + '}\n', [view]: 'views { dynamic view flow { ' + old + ' } }\n' };
    const configs = {
      'app/likec4.config.json': '{"name":"app"}',
      'reader/likec4.config.json': '{"name":"reader","include":{"paths":["../app"]}}',
    };
    const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs })).bind('app');
    m.addViewChainSegment('flow', { path: [0] }, at, at === 0 ? { source: 'd', target: 'x' } : { target: 'x' });
    const after = { ...sources, [view]: sources[view].replace(old, next) };
    expect(m.serialize()).toEqual(after);
    expect(reads(m, [0]).segments.map(({ target }) => target.target)).toEqual(at === 0 ? ['x', 'b', 'c'] : ['b', 'c', 'x']);
    for (const project of ['app', 'reader']) {
      const config = project === 'reader' ? { name: project, include: { paths: ['../app'] } } : { name: project };
      const configuredProjects = [{ root: project, config, members: [view, declaration] }];
      const refs = async (input: Record<string, string>) => (await linkedCatalogueReferences(input, {
        configuredProjects, declarationLocations: true, viewDeclarationLocations: true,
      })).filter((ref) => ref.file === view).map(({ offset, text, declaration, target }) => ({ offset, text, declaration, target }));
      const prior = await refs(sources);
      const physical = (name: string) => ({ file: declaration, offset: MODEL.indexOf(`${name} = service`) });
      const endpoint = (name: string, offset: number) => ({ text: name, offset, target: { model: name }, declaration: physical(name) });
      expect(prior).toEqual([
        endpoint('a', sources[view].indexOf(old)), endpoint('b', sources[view].indexOf('b {')),
        { text: 'later', offset: sources[view].indexOf('later'), target: { view: 'later' },
          declaration: { file: declaration, offset: sources[declaration].indexOf('dynamic view later') } },
        endpoint('c', sources[view].indexOf('c }')),
      ]);
      const shift = at === 0 ? 'd -> x'.length - 'a'.length : 0;
      const current = await refs(after);
      const untouched = (at === 0 ? prior.slice(1) : prior).map((ref) => ({ ...ref, offset: ref.offset + shift }));
      expect(at === 0 ? current.slice(2) : current.slice(0, -1)).toEqual(untouched);
      expect(current.find(({ text }) => text === 'x')).toEqual(endpoint('x', after[view].indexOf(at === 0 ? 'x -[' : 'x }')));
      if (at === 0) expect(current[0]).toEqual(endpoint('d', after[view].indexOf(next)));
      for (const input of [sources, after]) {
        expect((await parsedViews(input, undefined, configuredProjects)).filter(({ view }) => view.id === 'later'))
          .toMatchObject([{ file: declaration }]);
        const kindRefs = (await linkedKindReferences(input, { configuredProjects, declarationLocations: true }))
          .filter((ref) => ref.file === view && ref.kindType === 'relationship');
        expect(kindRefs).toMatchObject(['[http]', '.http'].map((written) => ({
          offset: input[view].indexOf(written) + 1, target: 'http', place: { construct: 'connector', context: 'step' },
          declaration: { file: declaration, offset: MODEL.indexOf('http') },
        })));
      }
    }
  });
});

describe('released mutations on a chain after insertion (row 26)', () => {
  it.each([false, true])('matches handwritten text when a cascade encounters the last contribution (%s)', (last) => {
    const body = '    opt {\n      a -> b -> c\n    }\n' + (last ? '' : '    d -> a\n');
    const m = LikeC4Mutator.fromFiles(files(body));
    m.addViewChainSegment('flow', { path: [0, 0] }, 1, { target: 'x' });
    const manual = LikeC4Mutator.fromFiles(files(body.replace('a -> b -> c', 'a -> b -> x -> c')));
    for (const current of [m, manual]) {
      current.updateViewStep('flow', { path: [0, 0], segment: 1 }, { title: 'Inserted' });
      current.renameElement('x', 'relay');
      expect(reads(current, [0, 0]).segments[1]).toMatchObject({ direction: 'forward', title: 'Inserted', target: { target: 'relay' } });
      rejects(current, 'fqn', () => current.removeElement('c'), ReferencedRemovalError.name);
      if (last) rejects(current, 'fqn', () => current.removeElement('c', { cascade: true }), ReferencedRemovalError.name);
      else {
        expect(current.removeElement('c', { cascade: true }).implicitFlowRemovals).toEqual([{ kind: 'opt', view: 'flow', path: [0] }]);
        expect(current.getView('flow')!.steps).toMatchObject([{ type: 'step', step: { source: { target: 'd' } } }]);
      }
    }
    expect(m.serialize()).toEqual(manual.serialize());
    expect(m.listViews()).toEqual(manual.listViews());
  });
});
