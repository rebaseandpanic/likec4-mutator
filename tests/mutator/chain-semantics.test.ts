import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, type ViewChainSegmentSpec, type ViewChainSpec, type ViewStepInfo } from '../../src/index.js';
import { chainHopsAt, checkSurvivingHops, checkViewChain, checkViewChainSpec, renderViewChain } from '../../src/mutator/chain-ops.js';
import { generateChainHop } from '../../src/mutator/codegen.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { C4Parser } from '../../src/parser/parser.js';
import { DeploymentIndex } from '../../src/query/deployment-index.js';
import { ViewIndex } from '../../src/query/view-index.js';
import { ViewReferenceResolver } from '../../src/query/view-resolver.js';
import { WorkspaceIndex } from '../../src/query/workspace-index.js';
import { computedViews, observeDynamicFlow } from '../helpers/likec4-model.js';

const FILE = 'flow.c4';
const INDENT = '    ';
const SLOW = { timeout: 120_000 };

function filesWith(body: string, eol: '\n' | '\r\n' = '\n'): Record<string, string> {
  return {
    [FILE]: [
      'specification {', '  element service', '  relationship http', '}',
      'model {', '  a = service', '  b = service', '  c = service', '  d = service',
      '  p = service { child = service }', '  q = service', '}',
      'views {', '  dynamic view flow {', body, '  }', '  dynamic view later { a -> b }', '}', '',
    ].join(eol),
  };
}

function readContext(files: Record<string, string>) {
  const documents = [{ file: FILE, ast: new C4Parser().parse(files[FILE]!).ast }];
  const views = new ViewIndex(documents);
  const workspace = new WorkspaceIndex(documents);
  const resolver = new ViewReferenceResolver(workspace, new DeploymentIndex(documents), views);
  const view = views.declarations().find(({ id }) => id === 'flow');
  if (!view) throw new Error('Missing flow view in fixture');
  return { view, resolver, workspace };
}

describe('chain rendering (row 4)', SLOW, () => {
  it('writes and reads hop properties that object spread would omit', () => {
    class FirstHop {
      #title = 'Read through a getter';
      get source() { return 'a'; }
      get target() { return 'b'; }
      get title() { return this.#title; }
    }
    const later = Object.defineProperties({}, {
      target: { value: 'c' },
      title: { value: 'Read a non-enumerable title' },
    }) as ViewChainSegmentSpec;
    const chain: ViewChainSpec = { segments: [new FirstHop(), later] };
    const { view, resolver, workspace } = readContext(filesWith(`${INDENT}a -> b`));
    checkViewChainSpec(chain, 'chain');
    const text = renderViewChain(checkViewChain(view, chain, resolver, workspace, 'chain'), '\n')(INDENT);
    expect(text).toBe("    a -> b 'Read through a getter' -> c 'Read a non-enumerable title'");
    const read = LikeC4Mutator.fromFiles(filesWith(text)).getView('flow')!.steps![0];
    expect(read).toMatchObject({ type: 'chain', segments: [
      { source: { target: 'a' }, target: { target: 'b' }, title: 'Read through a getter' },
      { source: { target: 'b' }, target: { target: 'c' }, title: 'Read a non-enumerable title' },
    ] });
  });

  it('keeps a chain connector forward when a segment inherits a step direction', () => {
    class FirstHop {
      get source() { return 'a'; }
      get target() { return 'b'; }
      get direction() { return 'backward' as const; }
    }
    const m = LikeC4Mutator.fromFiles(filesWith('    d -> a'));
    m.addViewChain('flow', { segments: [new FirstHop(), { target: 'c' }] });
    expect(m.serialize()).toEqual(filesWith('    d -> a\n    a -> b -> c'));
  });

  it.each([['LF', '\n'], ['CRLF', '\r\n']] as const)('writes and reads all hop fields with %s', async (_name, eol) => {
    const plain = generateChainHop({ indent: INDENT, target: 'b', kindForm: 'dot', title: 'Calls', notes: '' }, eol);
    expect(plain).toBe(" -> b 'Calls'");
    const chain: ViewChainSpec = {
      segments: [
        { source: 'a', target: 'b', kindForm: 'dot', title: 'Calls' },
        {
          target: 'c', kind: 'http', title: { md: '**Details**' }, description: 'Request data', technology: 'HTTP',
          notes: 'Retry once', notation: 'Read', navigateTo: 'later', color: 'red', line: 'dotted', head: 'vee', tail: 'crow',
        },
        { target: 'd', kind: 'http', kindForm: 'dot', title: 'Another\nline', description: '', technology: '', notes: '', notation: '' },
      ],
    };
    const { view, resolver, workspace } = readContext(filesWith(`${INDENT}a -> b`, eol));
    const text = renderViewChain(checkViewChain(view, chain, resolver, workspace, 'chain'), eol)(INDENT);
    expect(text).toMatch(/^    a -> b 'Calls' -\[http\]-> c \{/);
    expect(text).toContain(`${eol}      description 'Request data'${eol}`);
    expect(text).toContain(`${eol}    } .http d {${eol}`);
    expect(text.endsWith(`${eol}    }`)).toBe(true);
    expect(text.split(eol).join('')).not.toMatch(/[\r\n]/);

    const files = filesWith(text, eol);
    const steps = LikeC4Mutator.fromFiles(files).getView('flow')!.steps!;
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({ type: 'chain', path: [0] });
    if (steps[0]?.type !== 'chain') throw new Error('Expected a chain statement');
    const { segments } = steps[0];
    expect(segments.map(({ source, target }) => [source.target, target.target])).toEqual([['a', 'b'], ['b', 'c'], ['c', 'd']]);
    expect(segments[0]).toMatchObject({ arrow: '->', title: 'Calls' });
    expect(segments[0]).not.toHaveProperty('kind');
    expect(segments[1]!.text).toMatch(/^[ \t]*title (?:'''|""")\r?\n/m);
    expect(segments[1]).toMatchObject({
      arrow: '-[http]->', kind: { name: 'http', form: 'bracket' },
      body: {
        title: '**Details**', description: { txt: 'Request data' }, technology: 'HTTP', notes: { txt: 'Retry once' },
        notation: 'Read', navigateTo: { text: 'later', target: 'later' },
        style: { color: 'red', line: 'dotted', head: 'vee', tail: 'crow' },
      },
    });
    expect(segments[2]).toMatchObject({ arrow: '.http', kind: { name: 'http', form: 'dot' } });
    expect(segments[2]!.body).toEqual({ title: `Another${eol}line` });
    const observed = await observeDynamicFlow(files, 'flow');
    expect(observed.diagnostics).toEqual([]);
    expect(observed.edgeEndpoints).toEqual([['a', 'b'], ['b', 'c'], ['c', 'd']]);
  });
});

type ParsedNode = Awaited<ReturnType<typeof observeDynamicFlow>>['parsed'][number];

function children(node: ParsedNode | undefined, type: Exclude<ParsedNode['type'], 'step'>): ParsedNode[] {
  if (!node || node.type === 'step' || node.type !== type) throw new Error(`Expected parsed ${type}`);
  return node.children;
}

function parsedDirection(node: ParsedNode | undefined): ViewStepInfo['direction'] {
  if (node?.type !== 'step') throw new Error('Expected a parsed step');
  return node.step.isBackward ? 'backward' : 'forward';
}

describe('LikeC4 direction at a written path (row 5)', SLOW, () => {
  it('takes the cycle direction from the parse even when the computed edge draws backward', async () => {
    const files = filesWith(`${INDENT}a -> b -> c -> a`);
    const { view, resolver } = readContext(files);
    const observed = await observeDynamicFlow(files, 'flow');
    const parsed = children(observed.parsed[0], 'series').map(parsedDirection);
    expect(parsed).toEqual(['forward', 'forward', 'forward']);
    expect(chainHopsAt(view, resolver, [0])).toEqual(parsed);
    const computed = (await computedViews(files)).flow!.steps;
    expect(computed[2]).toMatchObject({ source: 'c', target: 'a', backward: true });
  });

  it('follows written paths into ordinary blocks, parallel blocks and parts', async () => {
    const files = filesWith(`    opt {
      a -> b -> c -> b -> a
      par { a -> b -> c -> d -> b -> a }
    }
    alt { when { b -> c -> b } }
    a <- b`);
    const { view, resolver } = readContext(files);
    const { parsed } = await observeDynamicFlow(files, 'flow');
    const [ordinary, parallel] = children(parsed[0], 'opt');
    const [branch] = children(parsed[1], 'alt');
    expect(chainHopsAt(view, resolver, [0, 0])).toEqual(children(ordinary, 'series').map(parsedDirection));
    const parallelChain = children(children(parallel, 'par')[0], 'series').map(parsedDirection);
    expect(parallelChain).toEqual(['forward', 'forward', 'forward', 'forward', 'backward']);
    expect(chainHopsAt(view, resolver, [0, 1, 0])).toEqual(parallelChain);
    expect(chainHopsAt(view, resolver, [1, 0, 0])).toEqual(children(children(branch, 'alt-when')[0], 'series').map(parsedDirection));
    expect(chainHopsAt(view, resolver, [2])).toEqual([parsedDirection(parsed[2])]);
  });

  it('uses the active parse of the same chain for a handler that contributes no steps', async () => {
    const chain = 'a -> b -> c -> b -> a';
    const inactive = filesWith(`    try { } catch { ${chain} }\n    d -> c`);
    const active = filesWith(`    ${chain}`);
    const { view, resolver } = readContext(inactive);
    const observed = await observeDynamicFlow(inactive, 'flow');
    expect(observed.parsed).toMatchObject([{ type: 'step', step: { source: 'd', target: 'c' } }]);
    expect(observed.edgeEndpoints).toEqual([['d', 'c']]);
    const directions = children((await observeDynamicFlow(active, 'flow')).parsed[0], 'series').map(parsedDirection);
    expect(directions).toEqual(['forward', 'forward', 'backward', 'backward']);
    expect(chainHopsAt(view, resolver, [0, 1, 0])).toEqual(directions);
  });
});

describe('intrinsic chain contribution (T002)', SLOW, () => {
  it.each([
    { name: 'an unresolved later endpoint', chain: 'a -> b -> missing', hops: [] },
    { name: 'a backward first connector', chain: 'a <- b -> c', hops: [] },
    { name: 'a parent and its descendant', chain: 'p -> p.child -> q', hops: [['p', 'p.child'], ['p.child', 'q']] },
    { name: 'ordinary endpoints', chain: 'a -> b -> c', hops: [['a', 'b'], ['b', 'c']] },
  ])('agrees with LikeC4 for $name', async ({ chain, hops }) => {
    const files = filesWith(`${INDENT}c -> d\n${INDENT}${chain}`);
    const { view, resolver } = readContext(files);
    const statement = view.steps[1]!;
    expect(statement.form).toBe('chain');
    const computed = (await computedViews(files)).flow!.steps.map(({ source, target }) => [source, target]);
    expect(computed).toEqual([['c', 'd'], ...hops]);
    expect(resolver.stepContribution(view).intrinsic(statement)).toBe(computed.length > 1);
  });
});

describe('surviving hop invariants (row 6)', () => {
  it('accepts insertion before the first hop when both old directions survive at their shifted positions', () => {
    // US-3: a → b → a becomes d → a → b → a.
    const before = { directions: ['forward', 'backward'], effective: true } as const;
    const after = { directions: ['forward', 'forward', 'backward'], effective: true } as const;
    const newIndices = [1, 2];
    expect(() => checkSurvivingHops(before, after, (index) => newIndices[index], 'at')).not.toThrow();
  });

  it('compares insertion positions and rejects a changed direction on the addressed hop', () => {
    const before = { directions: ['forward', 'forward', 'backward', 'backward'], effective: true } as const;
    const after = { directions: ['forward', 'forward', 'forward', 'forward', 'forward'], effective: true } as const;
    const newIndices = [0, 2, 3, 4];
    expect(() => checkSurvivingHops(before, after, (index) => newIndices[index], 'at')).toThrow(expect.objectContaining({
      name: InvalidWriteError.name, field: 'at', detail: expect.stringMatching(/\b2\b/),
    }));
  });

  it('accepts removal when a later hop still returns to a different earlier pair', () => {
    // US-4: a → b → c → a → b → a becomes b → c → a → b → a.
    const before = { directions: ['forward', 'forward', 'forward', 'forward', 'backward'], effective: true } as const;
    const after = { directions: ['forward', 'forward', 'forward', 'backward'], effective: true } as const;
    const newIndices = [undefined, 0, 1, 2, 3];
    expect(() => checkSurvivingHops(before, after, (index) => newIndices[index], 'segment')).not.toThrow();
  });

  it('checks the contribution of surviving hops even when the directions agree', () => {
    const before = { directions: ['forward', 'forward', 'forward'], effective: false } as const;
    const after = { directions: ['forward', 'forward'], effective: true } as const;
    const newIndices = [0, undefined, 1];
    expect(() => checkSurvivingHops(before, after, (index) => newIndices[index], 'segment')).toThrow(expect.objectContaining({
      name: InvalidWriteError.name, field: 'segment', detail: expect.stringMatching(/\b0\b/),
    }));
    expect(() => checkSurvivingHops(before, { ...after, effective: false }, (index) => newIndices[index], 'segment')).not.toThrow();
  });
});
