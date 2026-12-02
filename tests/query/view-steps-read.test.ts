/**
 * The step statements of dynamic views (US-4), read by the step builder of
 * `src/query/view-query.ts`.
 *
 * Expected values come from LikeC4 1.60.0's own parse and computed views of
 * the same files (`parsedViews`, `computedViews`, compared through
 * `expectStepsAgreeWithLikeC4`), its linker (`linkedViewReferences`), its
 * diagnostics, and from the input text itself (paths, ranges, written
 * arrows and keywords).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { C4Parser } from '../../src/parser/parser.js';
import { DeploymentIndex } from '../../src/query/deployment-index.js';
import { toSourceRange } from '../../src/query/source-range.js';
import type { ViewFlowInfo, ViewRuleInfo, ViewStepInfo, ViewStepStatementInfo } from '../../src/query/types.js';
import { ViewIndex } from '../../src/query/view-index.js';
import { buildViewRules, buildViewSteps } from '../../src/query/view-query.js';
import { ViewReferenceResolver } from '../../src/query/view-resolver.js';
import { WorkspaceIndex } from '../../src/query/workspace-index.js';
import {
  buildLikeC4Model,
  computedViews,
  expectStepsAgreeWithLikeC4,
  expectValidLikeC4,
  linkedViewReferences,
  observeDynamicFlow,
  parsedViews,
  type LikeC4FlowNode,
  type ReportedViewSteps,
} from '../helpers/likec4-model.js';
import { expectFlowTree } from '../helpers/view-writes.js';

/** Every `.c4` file of a fixture workspace, keyed by its path relative to the workspace. */
function readWorkspace(name: string): Record<string, string> {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  const files: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir).sort()) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith('.c4')) files[relative(root, path)] = readFileSync(path, 'utf8');
    }
  };
  walk(root);
  return files;
}

/** The library's steps (and rules) of every view declaration of `files`. */
function libraryViews(files: Record<string, string>): Array<Omit<ReportedViewSteps, 'steps'> & { steps: ViewStepStatementInfo[]; rules: ViewRuleInfo[] }> {
  const parser = new C4Parser();
  const documents = Object.entries(files).map(([file, source]) => ({ file, ast: parser.parse(source).ast }));
  const views = new ViewIndex(documents);
  const resolver = new ViewReferenceResolver(new WorkspaceIndex(documents), new DeploymentIndex(documents), views);
  return views.declarations().map((view) => ({
    id: view.id ?? null,
    type: view.type,
    file: view.file!,
    sourceRange: toSourceRange(view.node.$cstNode),
    inModel: view.body !== undefined,
    steps: buildViewSteps(view, resolver),
    rules: buildViewRules(view, resolver),
  }));
}

/** The library's step statements of the view `id`. */
function stepsOf(files: Record<string, string>, id: string): ViewStepStatementInfo[] {
  const view = libraryViews(files).find((v) => v.id === id);
  expect(view, id).toBeDefined();
  return view!.steps;
}

/** The step of a single-step statement. */
function single(statement: ViewStepStatementInfo | undefined): ViewStepInfo {
  expect(statement?.type).toBe('step');
  return (statement as Extract<ViewStepStatementInfo, { type: 'step' }>).step;
}

function flow(statement: ViewStepStatementInfo | undefined): ViewFlowInfo {
  expect(statement).toMatchObject({ type: 'opaque', flow: expect.any(Object) });
  return (statement as Extract<ViewStepStatementInfo, { type: 'opaque' }>).flow!;
}

const SPEC = `specification {
  element system
  element container
  relationship async
}
`;

const MODEL = `model {
  ext = system 'External'
  app = system 'App' {
    web = container 'Web'
    api = container 'API'
    db = container 'DB'
  }
  app.web -> app.api 'calls'
  app.api -[async]-> ext 'notifies'
}
`;

/** One document with a dynamic view `d` whose body is `body`. */
const dynamic = (body: string, extraViews = '') => ({
  'a.c4': `${SPEC}${MODEL}views {\n${extraViews}  dynamic view d {\n${body}\n  }\n}\n`,
});

describe('T001 upstream hierarchical oracle and legacy sequence baseline', () => {
  type Leaf = {
    source: string;
    target: string;
    title?: string;
    label?: string | null;
    kind?: string;
    technology?: string;
    isBackward?: boolean;
    dir?: 'back';
  };
  type Node = LikeC4FlowNode<Leaf>;
  const step = (source: string, target: string, properties: Omit<Leaf, 'source' | 'target'> = {}): Node =>
    ({ type: 'step', step: { source, target, ...properties } });

  const tries = `
    try { } finally 'Suppressed' { ext -> app.db }
    try 'Work' { app.web -> app.db 'Writes' }
    finally 'Cleanup' { app.db -> ext 'Closes' }`;

  it.each(['diagram', 'sequence'] as const)('keeps upstream parentage and leaf order in the %s variant', async (variant) => {
    const files = dynamic(`    variant ${variant}
    alt 'Select' {
      when 'First' {
        app.web -> app.api 'Starts'
        parallel '' { app.api -> app.db -[async]-> app.api 'Returns' { technology 'HTTPS' } }
      }
      when 'Second' { app.api -> ext 'Ends' }
    }${tries}`, `  dynamic view shifted {
    variant ${variant}
    alt 'Select' {
      when 'First' { app.web -> app.api 'Starts' }
      when 'Second' {
        parallel '' { app.api -> app.db -[async]-> app.api 'Returns' { technology 'HTTPS' } }
        app.api -> ext 'Ends'
      }
    }${tries}
  }
`);

    const parsedPar: Node = {
      type: 'par', title: '', children: [{
        type: 'series', children: [
          step('app.api', 'app.db', { title: undefined, kind: undefined, technology: undefined, isBackward: undefined }),
          step('app.db', 'app.api', { title: 'Returns', kind: 'async', technology: 'HTTPS', isBackward: true }),
        ],
      }],
    };
    const computedPar: Node = {
      type: 'par', children: [
        step('app.api', 'app.db', { label: null, kind: undefined, technology: undefined, dir: undefined }),
        step('app.db', 'app.api', { label: 'Returns', kind: 'async', technology: 'HTTPS', dir: 'back' }),
      ],
    };
    const parsedFirst = step('app.web', 'app.api', { title: 'Starts' });
    const parsedLast = step('app.api', 'ext', { title: 'Ends' });
    const computedFirst = step('app.web', 'app.api', { label: 'Starts' });
    const computedLast = step('app.api', 'ext', { label: 'Ends' });
    const alternative = (first: Node[], second: Node[]): Node => ({
      type: 'alt', title: 'Select', children: [
        { type: 'alt-when', title: 'First', children: first },
        { type: 'alt-when', title: 'Second', children: second },
      ],
    });
    const parsedTry: Node = {
      type: 'try', children: [
        { type: 'try-block', title: 'Work', children: [step('app.web', 'app.db', { title: 'Writes' })] },
        { type: 'try-finally', title: 'Cleanup', children: [step('app.db', 'ext', { title: 'Closes' })] },
      ],
    };
    const computedTry: Node = {
      type: 'try', children: [
        { type: 'try-block', title: 'Work', children: [step('app.web', 'app.db', { label: 'Writes' })] },
        { type: 'try-finally', title: 'Cleanup', children: [step('app.db', 'ext', { label: 'Closes' })] },
      ],
    };

    for (const { id, parsed, computed } of [
      {
        id: 'd',
        parsed: [alternative([parsedFirst, parsedPar], [parsedLast]), parsedTry],
        computed: [alternative([computedFirst, computedPar], [computedLast]), computedTry],
      },
      {
        id: 'shifted',
        parsed: [alternative([parsedFirst], [parsedPar, parsedLast]), parsedTry],
        computed: [alternative([computedFirst], [computedPar, computedLast]), computedTry],
      },
    ]) {
      const observed = await observeDynamicFlow(files, id);
      expect(observed.variant, id).toBe(variant);
      expectFlowTree(observed.parsed, parsed, `${id}: parsed flow`);
      expectFlowTree(observed.computed, computed, `${id}: computed flow`);
      expect(observed.edgeEndpoints, `${id}: computed edges in order`).toEqual([
        ['app.web', 'app.api'],
        ['app.api', 'app.db'],
        ['app.db', 'app.api'],
        ['app.api', 'ext'],
        ['app.web', 'app.db'],
        ['app.db', 'ext'],
      ]);
      expect(observed.diagnostics, id).toEqual([]);
      expect(stepsOf(files, id)[1]).toMatchObject({
        type: 'opaque', path: [1], text: "try { } finally 'Suppressed' { ext -> app.db }",
      });
    }
  });

  it('keeps diagnosed parallel nesting in the upstream tree and preserves the legacy sequence', async () => {
    const files = dynamic(`    app.web -> app.api
    app.api -> app.db
    par 'Outer' {
      parallel 'Diagnosed' { app.db -> ext }
      app.api -> ext
    }
    ext -> app.web`);
    const unwritten = { title: undefined, kind: undefined, technology: undefined, isBackward: undefined };
    const parsed: Node[] = [
      step('app.web', 'app.api', unwritten),
      step('app.api', 'app.db', unwritten),
      { type: 'par', title: 'Outer', children: [
        { type: 'par', title: 'Diagnosed', children: [step('app.db', 'ext', unwritten)] },
        step('app.api', 'ext', unwritten),
      ] },
      step('ext', 'app.web', unwritten),
    ];
    const computed: Node[] = [
      step('app.web', 'app.api', { label: 'calls', kind: undefined }),
      step('app.api', 'app.db', { label: null, kind: undefined }),
      { type: 'par', title: 'Outer', children: [
        { type: 'par', title: 'Diagnosed', children: [step('app.db', 'ext', { label: null, kind: undefined })] },
        step('app.api', 'ext', { label: 'notifies', kind: 'async' }),
      ] },
      step('ext', 'app.web', { label: null, kind: undefined }),
    ];
    const observed = await observeDynamicFlow(files, 'd');
    expectFlowTree(observed.parsed, parsed, 'diagnosed parallel parsed flow');
    expectFlowTree(observed.computed, computed, 'diagnosed parallel computed flow');

    const source = files['a.c4'];
    const offset = source.indexOf("parallel 'Diagnosed'");
    expect(observed.diagnostics.map(({ file, severity, offset, end }) => ({ file, severity, offset, end }))).toEqual([
      { file: 'a.c4', severity: 1, offset, end: offset + 'parallel'.length },
    ]);

    const legacy = (await computedViews(files)).d!.steps;
    expect(legacy.map(({ step, parallel }) => [step, parallel])).toEqual([
      [1, undefined], [2, undefined], [3, 1], [3, 2], [4, undefined],
    ]);
    const [first, second, outer, last] = stepsOf(files, 'd');
    expect([single(first).sequence, single(second).sequence, single(last).sequence]).toStrictEqual([
      { step: 1 }, { step: 2 }, { step: 4 },
    ]);
    expect(outer).toMatchObject({ type: 'parallel', statements: [
      { type: 'parallel', statements: [{ type: 'step', step: { sequence: { step: 1, parallel: 1 } } }] },
      { type: 'step', step: { sequence: { step: 3, parallel: 2 } } },
    ] });
  });
});

describe('legacy view presence and sequence', () => {
  it.each([
    { name: 'contributing primary', primary: 'app.web -> app.db', present: true, next: 3 },
    { name: 'empty primary with a populated finally', primary: '', present: false, next: 2 },
  ])('$name', async ({ primary, present, next }) => {
    const files = dynamic(`    app.web -> app.api
    try { ${primary} } finally { app.db -> ext }
    ext -> app.web`);
    const m = LikeC4Mutator.fromFiles(files);
    const steps = m.getView('d')!.steps!;
    expect(steps[1]).toMatchObject({ type: 'opaque', keyword: 'try', path: [1], inModel: present });
    expect(single(steps[2]).sequence).toStrictEqual({ step: next });
    const upstream = await observeDynamicFlow(files, 'd');
    expect(upstream.diagnostics).toEqual([]);
    expect(upstream.computed.map(({ type }) => type)).toEqual(present ? ['step', 'try', 'step'] : ['step', 'step']);
  });

  it('preserves the sequence of a diagnosed parallel inside another parallel', async () => {
    const files = dynamic(`    app.web -> app.api
    app.api -> app.db
    par {
      parallel { app.db -> ext }
    }
    ext -> app.web`);
    const steps = LikeC4Mutator.fromFiles(files).getView('d')!.steps!;
    expect(steps[2]).toMatchObject({ type: 'parallel', inModel: true, statements: [
      { type: 'parallel', inModel: true, statements: [{ type: 'step', step: { sequence: { step: 1, parallel: 1 } } }] },
    ] });
    expect(single(steps[3]).sequence).toStrictEqual({ step: 4 });
    const upstream = await observeDynamicFlow(files, 'd');
    expect(upstream.computed[2]).toMatchObject({ type: 'par', children: [
      { type: 'par', children: [{ type: 'step', step: { source: 'app.db', target: 'ext' } }] },
    ] });
    const offset = files['a.c4'].indexOf('parallel {');
    expect(upstream.diagnostics.map(({ file, severity, offset, end }) => ({ file, severity, offset, end }))).toEqual([
      { file: 'a.c4', severity: 1, offset, end: offset + 'parallel'.length },
    ]);
  });
});

describe('steps equal LikeC4 parsed steps (row 16)', () => {
  it('on both fixtures, every step equals LikeC4\'s parsed steps and sequence', async () => {
    const fixtures = ['views-catalog', 'views-flows'].map((name) => ({ name, files: readWorkspace(name) }));
    // P: both fixtures are valid and parse dynamic views with steps; together
    // they hold every step form (the flows fixture's checkout view).
    const json: string[] = [];
    const sources: string[] = [];
    for (const { name, files } of fixtures) {
      await expectValidLikeC4(files);
      const parsed = (await parsedViews(files)).filter((p) => p.view._type === 'dynamic');
      expect(parsed.some((p) => (p.view.steps ?? []).length > 0), name).toBe(true);
      json.push(...parsed.map((p) => JSON.stringify(p.view.steps)));
      sources.push(...Object.values(files));
    }
    const steps = json.join('\n');
    const source = sources.join('\n');
    const forms: Array<[string, boolean]> = [
      ['->', / -> /.test(source)],
      ['<-', steps.includes('"isBackward":true') && / <- /.test(source)],
      ['-[k]->', /-\[\w+\]->/.test(source)],
      ['.k', /\w \.\w+ \w/.test(source)],
      ['chain', steps.includes('"_type":"series"')],
      ['returning chain', /"_type":"series","steps":\[[^\]]*"isBackward":true/.test(steps)],
      ['body with every property', ['title', 'description', 'technology', 'notes', 'notation', 'navigateTo', 'color', 'line', 'head', 'tail'].every((k) => steps.includes(`"${k}":`))],
      ['par', steps.includes('"_type":"par"')],
      ['parallel', /parallel '/.test(source)],
      ['stage-6 blocks with steps', ['opt', 'loop', 'alt', 'try', 'break'].every((k) => steps.includes(`"_type":"${k}"`))],
    ];
    expect(forms.filter(([, present]) => !present).map(([form]) => form)).toEqual([]);

    for (const { files } of fixtures) {
      await expectStepsAgreeWithLikeC4(libraryViews(files), files);
    }
  });
});

describe('D36: backward step and returning chain (row 17)', () => {
  it('`a <- b` and the returning segment of `a -> b -> a`', async () => {
    const files = dynamic('    app.web <- app.api\n    app.web -> app.api -> app.web');
    // OP: LikeC4's parsed steps carry isBackward with LikeC4's endpoints.
    const steps = (await parsedViews(files)).find((p) => p.view.id === 'd')!.view.steps;
    expect(steps).toEqual([
      expect.objectContaining({ source: 'app.api', target: 'app.web', isBackward: true }),
      {
        _type: 'series',
        steps: [
          expect.objectContaining({ source: 'app.web', target: 'app.api' }),
          expect.objectContaining({ source: 'app.api', target: 'app.web', isBackward: true }),
        ],
      },
    ]);
    const [backward, chain] = stepsOf(files, 'd');
    expect(single(backward)).toMatchObject({
      source: { text: 'app.api', target: 'app.api' },
      target: { text: 'app.web', target: 'app.web' },
      direction: 'backward',
      arrow: '<-',
    });
    expect(chain!.type).toBe('chain');
    const segments = (chain as Extract<ViewStepStatementInfo, { type: 'chain' }>).segments;
    expect(segments.map((s) => [s.source.target, s.target.target, s.direction, s.arrow])).toEqual([
      ['app.web', 'app.api', 'forward', '->'],
      ['app.api', 'app.web', 'backward', '->'],
    ]);
  });
});

describe('addresses and source-only step fields (row 18)', () => {
  const files = readWorkspace('views-flows');
  const source = files['flows.c4']!;
  const statements = stepsOf(files, 'checkout');

  it('top-level paths, statement texts and ranges', () => {
    expect(statements.map((s) => s.path)).toEqual(statements.map((_, i) => [i]));
    for (const statement of statements) {
      expect(source.slice(statement.sourceRange.offset, statement.sourceRange.end)).toBe(statement.text);
    }
    expect(statements.map((s) => s.type)).toEqual([
      'step', 'step', 'step', 'step', 'chain', 'chain', 'step', 'parallel', 'parallel', 'parallel', 'parallel',
      'opaque', 'opaque', 'opaque', 'opaque', 'opaque',
    ]);
  });

  it('`par` and `parallel` keep their keyword and [i, j] paths', () => {
    const blocks = statements.filter((s): s is Extract<ViewStepStatementInfo, { type: 'parallel' }> => s.type === 'parallel');
    expect(blocks.map((b) => b.keyword)).toEqual(['par', 'parallel', 'par', 'par']);
    expect(blocks[1]!.title).toBe('Fan-out');
    expect(blocks[1]!.statements.map((s) => [s.path, s.type])).toEqual([
      [[8, 0], 'step'],
      [[8, 1], 'chain'],
    ]);
  });

  it('chain segments: numbers and adjacent, non-overlapping ranges', () => {
    const chain = statements[5] as Extract<ViewStepStatementInfo, { type: 'chain' }>;
    expect(chain.text).toBe("portal.gateway -> portal.worker -> portal.gateway 'answers'");
    expect(chain.segments.map((s) => s.segment)).toEqual([0, 1]);
    expect(chain.segments.map((s) => s.text)).toEqual(['portal.gateway -> portal.worker', " -> portal.gateway 'answers'"]);
    expect(chain.segments[0]!.sourceRange.offset).toBe(chain.sourceRange.offset);
    expect(chain.segments[1]!.sourceRange.offset).toBe(chain.segments[0]!.sourceRange.end);
    expect(chain.segments[1]!.sourceRange.end).toBe(chain.sourceRange.end);
    for (const segment of chain.segments) {
      expect(source.slice(segment.sourceRange.offset, segment.sourceRange.end)).toBe(segment.text);
    }
  });

  it('arrow and kind form', () => {
    expect(statements.slice(0, 4).map((s) => [single(s).arrow, single(s).kind?.form])).toEqual([
      ['->', undefined],
      ['<-', undefined],
      ['-[call]->', 'bracket'],
      ['.publish', 'dot'],
    ]);
  });

  it('preserves the legacy opaque envelope and exposes the written flow structure', () => {
    const opaque = statements.filter((s): s is Extract<ViewStepStatementInfo, { type: 'opaque' }> => s.type === 'opaque');
    expect(opaque.map((s) => s.keyword)).toEqual(['opt', 'loop', 'alt', 'try', 'break']);
    expect(opaque.map((s) => s.text.split(/\s*\{/)[0])).toEqual(["opt 'Optional'", 'loop', "alt 'Outcome'", 'try', "break 'Stop'"]);
    expect(opaque.every((s) => !('statements' in s))).toBe(true);
    expect(opaque.map(({ path, inModel }) => [path, inModel])).toEqual([
      [[11], true], [[12], true], [[13], true], [[14], true], [[15], true],
    ]);
    expect(opaque.map((entry) => flow(entry).path)).toEqual([[11], [12], [13], [14], [15]]);
    expect(flow(opaque[0]).statements[0]).toMatchObject({ path: [11, 0], type: 'step' });
    expect(flow(opaque[2]).parts.map(({ keyword, path, title }) => [keyword, path, title])).toEqual([
      ['if', [13, 0], 'ok'], ['when', [13, 1], 'retry'], ['else', [13, 2], undefined],
    ]);
    expect(flow(opaque[3]).parts.map(({ keyword, path, title }) => [keyword, path, title])).toEqual([
      ['try', [14, 0], undefined], ['catch', [14, 1], 'error'], ['finally', [14, 2], undefined],
    ]);
    expect(flow(opaque[4]).sourceRange).toEqual(opaque[4]!.sourceRange);
  });
});

describe('written flow paths and effective presence', () => {
  it('keeps repeated branches, exact part spans and nested chain properties', () => {
    const inline = ["try '' { app.web -> app.api }", "catch 'Inline' { app.api -> ext }", 'finally { ext -> app.web }'];
    const multiline = ["try 'Work' {\n      app.web -> app.db\n    }", "finally 'Close' {\n      app.db -> ext\n    }"];
    const hop = " -[async]-> app.api 'Returns' { description 'Response' technology 'HTTPS' notes 'Retry' notation 'Return' navigateTo next color red line dotted head vee tail crow }";
    const choiceText = `alt 'Choice' {
      if '' { app.web -> app.api }
      if { app.web -> app.db }
      when {
        parallel '' { app.api -> app.db${hop} }
      }
      when 'Last' { ext -> app.web }
    }`;
    const files = dynamic(`    include app
    ${choiceText}
    ${inline.join(' ')}
    // before work
    ${multiline[0]}
    // before cleanup
    ${multiline[1]}`, '  dynamic view next\n');
    const entries = stepsOf(files, 'd');
    expect(entries.map(({ path }) => path)).toEqual([[0], [1], [2]]);
    const choice = flow(entries[0]);
    expect(choice).toMatchObject({ keyword: 'alt', title: 'Choice', path: [0] });
    expect(choice.parts.map(({ keyword, path, title }) => [keyword, path, title])).toEqual([
      ['if', [0, 0], ''], ['if', [0, 1], undefined], ['when', [0, 2], undefined], ['when', [0, 3], 'Last'],
    ]);
    expect(Object.hasOwn(choice.parts[1]!, 'title')).toBe(false);
    expect(Object.hasOwn(choice.parts[2]!, 'title')).toBe(false);
    const parallel = choice.parts[2]!.statements[0] as Extract<ViewStepStatementInfo, { type: 'parallel' }>;
    expect(parallel).toMatchObject({ type: 'parallel', keyword: 'parallel', title: '', path: [0, 2, 0] });
    const chain = parallel.statements[0] as Extract<ViewStepStatementInfo, { type: 'chain' }>;
    expect(chain).toMatchObject({ type: 'chain', path: [0, 2, 0, 0] });
    expect(chain.segments).toHaveLength(2);
    expect(chain.segments[0]).toMatchObject({
      source: { text: 'app.api', target: 'app.api' }, target: { text: 'app.db', target: 'app.db' },
      text: 'app.api -> app.db', arrow: '->', segment: 0,
    });
    expect(chain.segments[1]).toMatchObject({
      source: { text: 'app.db', target: 'app.db' }, target: { text: 'app.api', target: 'app.api' },
      text: hop, arrow: '-[async]->', direction: 'backward', kind: { name: 'async', form: 'bracket' }, segment: 1, title: 'Returns',
      body: {
        description: { txt: 'Response' }, technology: 'HTTPS', notes: { txt: 'Retry' }, notation: 'Return',
        navigateTo: { text: 'next', target: 'next' }, style: { color: 'red', line: 'dotted', head: 'vee', tail: 'crow' },
      },
    });
    const source = files['a.c4'];
    const choiceOffset = source.indexOf(choiceText);
    const choiceLine = source.slice(0, choiceOffset).split('\n').length - 1;
    expect(choice.sourceRange).toEqual({ offset: choiceOffset, end: choiceOffset + choiceText.length, line: choiceLine, column: 4 });
    expect(source.slice(choice.sourceRange.offset, choice.sourceRange.end)).toBe(choiceText);
    const hopOffset = source.indexOf(hop);
    expect(chain.segments[1]!.sourceRange).toMatchObject({ offset: hopOffset, end: hopOffset + hop.length });
    for (const [index, texts] of [[1, inline], [2, multiline]] as const) {
      const parts = flow(entries[index]).parts;
      expect(parts.map(({ text }) => text)).toEqual(texts);
      for (const [partIndex, part] of parts.entries()) {
        const expected = texts[partIndex]!;
        const offset = source.indexOf(expected);
        expect(part.sourceRange).toMatchObject({ offset, end: offset + expected.length });
        expect(part.path).toEqual([index, partIndex]);
      }
    }
    expect(flow(entries[1]).parts.map(({ keyword, title }) => [keyword, title])).toEqual([
      ['try', ''], ['catch', 'Inline'], ['finally', undefined],
    ]);
    const cleanup = flow(entries[2]).parts[1]!;
    expect(cleanup).toMatchObject({ keyword: 'finally', title: 'Close', path: [2, 1] });
    expect(cleanup.statements[0]).toMatchObject({ path: [2, 1, 0], text: 'app.db -> ext' });
  });

  it('projects ancestor-sensitive presence without creating new sequence identities', async () => {
    const files = dynamic(`    when 'Loose' { app.web -> ext }
    try { } finally { app.db -> ext }
    par {
      opt {
        parallel 'Nested' { app.api -> app.db -> app.api }
      }
    }
    ext -> app.web`);
    const [loose, handled, outer, last] = stepsOf(files, 'd');
    const dropped = flow(loose);
    expect(dropped.inModel).toBe(false);
    expect(single(dropped.statements[0])).toMatchObject({ inModel: false, source: { target: 'app.web' }, target: { target: 'ext' } });
    const suppressed = flow(handled).parts[1]!;
    expect(suppressed.inModel).toBe(false);
    expect(single(suppressed.statements[0]).inModel).toBe(false);
    const top = outer as Extract<ViewStepStatementInfo, { type: 'parallel' }>;
    expect(top).toMatchObject({ type: 'parallel', inModel: true, path: [2] });
    const inner = flow(top.statements[0]).statements[0] as Extract<ViewStepStatementInfo, { type: 'parallel' }>;
    expect(inner).toMatchObject({ type: 'parallel', inModel: true, path: [2, 0, 0] });
    const chain = inner.statements[0] as Extract<ViewStepStatementInfo, { type: 'chain' }>;
    expect(chain.path).toEqual([2, 0, 0, 0]);
    expect(chain.segments.map(({ inModel, source, target }) => [inModel, source.target, target.target])).toEqual([
      [true, 'app.api', 'app.db'], [true, 'app.db', 'app.api'],
    ]);
    for (const segment of chain.segments) {
      expect(segment).not.toHaveProperty('sequence');
      expect(segment).not.toHaveProperty('edgeId');
    }
    const lastStep = single(last);
    expect(Object.hasOwn(last!, 'inModel')).toBe(false);
    expect(Object.hasOwn(lastStep, 'inModel')).toBe(false);
    expect(lastStep.sequence).toEqual({ step: 2 });
    const result = await observeDynamicFlow(files, 'd');
    expectFlowTree(result.computed, [
      { type: 'par', children: [{ type: 'opt', children: [{ type: 'par', title: 'Nested', children: [
        { type: 'step', step: { source: 'app.api', target: 'app.db' } },
        { type: 'step', step: { source: 'app.db', target: 'app.api' } },
      ] }] }] },
      { type: 'step', step: { source: 'ext', target: 'app.web' } },
    ], 'computed tree omits the misplaced branch and suppressed try');
    const offset = files['a.c4'].indexOf("when 'Loose'");
    expect(result.diagnostics.map(({ file, severity, offset, end }) => ({ file, severity, offset, end }))).toEqual([
      { file: 'a.c4', severity: 1, offset, end: offset + 'when'.length },
    ]);

    const recovered = dynamic('    alt { opt { app.web -> ext } when { ext -> app.web } }');
    const alternative = flow(stepsOf(recovered, 'd')[0]);
    expect(alternative.parts.map(({ keyword, path, inModel, statements }) => [keyword, path, inModel, single(statements[0]).inModel])).toEqual([
      ['opt', [0, 0], false, false], ['when', [0, 1], true, true],
    ]);
    const independent = await observeDynamicFlow(recovered, 'd');
    expectFlowTree(independent.computed, [{ type: 'alt', children: [
      { type: 'alt-when', children: [{ type: 'step', step: { source: 'ext', target: 'app.web' } }] },
    ] }], 'only the recognized branch survives an alternative');
  });

  it('returns independently owned paths, parts and segment data on every read', () => {
    const partialSources = [
      ['try { app.web -> app.api', 'try', [0, 0]],
      ['alt { when { ext -> app.web } when { app.web -> ext', 'when', [0, 1]],
    ] as const;
    for (const [body, keyword, path] of partialSources) {
      const source = `${SPEC}${MODEL}views { dynamic view d { ${body}`;
      const recovered = LikeC4Mutator.fromFiles({ 'a.c4': source });
      const recoveredPart = flow(recovered.getView('d')!.steps![0]).parts[path[1]]!;
      expect(recoveredPart).toMatchObject({ keyword, path, statements: [{ type: 'step' }] });
      expect(Object.hasOwn(recoveredPart, 'text')).toBe(false);
      expect(Object.hasOwn(recoveredPart, 'sourceRange')).toBe(false);
    }

    const blockText = "alt { when 'Keep' { app.api -> app.db -> ext 'End' } }";
    const files = dynamic(`    ${blockText}`);
    const offset = files['a.c4'].indexOf(blockText);
    const first = LikeC4Mutator.fromFiles(files);
    const returned = first.getView('d')!.steps![0]!;
    const block = flow(returned);
    const part = block.parts[0]!;
    expect(Object.hasOwn(block, 'title')).toBe(false);
    block.sourceRange.offset = -1;
    expect(returned.sourceRange.offset).toBe(offset);
    returned.path.push(7);
    expect(block.path).toEqual([0]);
    part.path[1] = 42;
    const chain = part.statements[0] as Extract<ViewStepStatementInfo, { type: 'chain' }>;
    expect(chain.path).toEqual([0, 0, 0]);
    chain.segments[1]!.target.text = 'wrong';
    chain.segments.pop();
    part.statements.splice(0, 1);
    block.parts.length = 0;

    for (const instance of [first, LikeC4Mutator.fromFiles(files)]) {
      const original = instance.getView('d')!.steps![0]!;
      expect(original.path).toEqual([0]);
      const originalFlow = flow(original);
      expect(originalFlow.sourceRange.offset).toBe(offset);
      const originalPart = originalFlow.parts[0]!;
      expect(originalPart).toMatchObject({ path: [0, 0], keyword: 'when', title: 'Keep' });
      const originalChain = originalPart.statements[0] as Extract<ViewStepStatementInfo, { type: 'chain' }>;
      expect(originalChain.path).toEqual([0, 0, 0]);
      expect(originalChain.segments.map(({ target, title }) => [target.text, title])).toEqual([
        ['app.db', undefined], ['ext', 'End'],
      ]);
    }
  });
});

describe('`inModel` of `par` blocks (row 19)', () => {
  it('from the fixture: `par { }` and `par { opt { } }` read false and are absent from LikeC4', async () => {
    const files = readWorkspace('views-flows');
    const blocks = stepsOf(files, 'checkout').filter((s): s is Extract<ViewStepStatementInfo, { type: 'parallel' }> => s.type === 'parallel');
    expect(blocks.map((b) => [b.text.replace(/\s+/g, ' '), b.inModel])).toEqual([
      ['par { portal.gateway -> portal.jobs portal.gateway -> mailer }', true],
      ["parallel 'Fan-out' { portal.jobs -> portal.worker portal.worker -> mailer -> portal.worker }", true],
      ['par { }', false],
      ['par { opt { } }', false],
    ]);
    // OP: LikeC4 parses two `par` blocks of the four.
    const steps = (await parsedViews(files)).find((p) => p.view.id === 'checkout')!.view.steps as Array<{ _type?: string }>;
    expect(steps.filter((s) => s._type === 'par')).toHaveLength(2);
  });

  // Inline, LikeC4-invalid inputs (read only).  LikeC4 keeps a parent-child
  // step in its parse despite its validation error (decision D49), so a
  // block holding one contributes.
  it.each([
    { name: 'only a stray `if { … }`', block: 'par { if { app.web -> app.api } }', inModel: false },
    { name: 'only a parent-child step', block: 'par { app -> app.api }', inModel: true },
    { name: 'only a chain after a backward step', block: 'par { app.web <- app.api -> ext }', inModel: false },
    { name: '`a -> b` and an empty `opt { }`', block: 'par { app.web -> app.api\n      opt { } }', inModel: true },
  ])('$name', async ({ block, inModel }) => {
    const files = dynamic(`    ${block}`);
    const [statement] = stepsOf(files, 'd');
    expect(statement).toMatchObject({ type: 'parallel', inModel });
    // OP: the block is present in LikeC4's parsed steps exactly when it is in the model.
    const steps = (await parsedViews(files)).find((p) => p.view.id === 'd')!.view.steps as Array<{ _type?: string }>;
    expect(steps.filter((s) => s._type === 'par')).toHaveLength(inModel ? 1 : 0);
  });
});

describe('interleaved rules and steps (row 20)', () => {
  it('steps have paths [0] [1] [2], rules have indices 0 1, the sequence is LikeC4\'s', async () => {
    const files = dynamic('    app.web -> app.api\n    include ext\n    app.api -> app.db\n    autoLayout LeftRight\n    app.api -> ext');
    const view = libraryViews(files).find((v) => v.id === 'd')!;
    expect(view.steps.map((s) => s.path)).toEqual([[0], [1], [2]]);
    expect(view.rules.map((r) => [r.index, r.kind])).toEqual([
      [0, 'include'],
      [1, 'autoLayout'],
    ]);
    const computed = (await computedViews(files))['d']!.steps.map((s) => [s.step, s.source, s.target]);
    expect(view.steps.map((s) => [single(s).sequence?.step, single(s).source.target, single(s).target.target])).toEqual(computed);
    await expectStepsAgreeWithLikeC4([view], files);
  });
});

describe('the step reader uses the view resolver (row 21)', () => {
  const OTHER_API = `model {\n  ops = system 'Ops' {\n    api = container 'Ops API'\n  }\n}\n`;

  it('endpoints resolve in the document scope', async () => {
    const files = dynamic('    web -> db');
    const linked = (await linkedViewReferences(files)).filter((r) => r.role === 'step').map((r) => r.target);
    expect(linked).toEqual([{ model: 'app.web' }, { model: 'app.db' }]);
    const step = single(stepsOf(files, 'd')[0]);
    expect([step.source, step.target]).toEqual([
      { text: 'web', target: 'app.web' },
      { text: 'db', target: 'app.db' },
    ]);
  });

  it('an ambiguous endpoint is unresolved, and LikeC4 drops the step', async () => {
    const files = { 'a.c4': dynamic('    api -> app.db')['a.c4']!.replace('views {', `${OTHER_API}views {`) };
    const linked = (await linkedViewReferences(files)).filter((r) => r.role === 'step').map((r) => r.target);
    expect(linked).toEqual([null, { model: 'app.db' }]);
    const step = single(stepsOf(files, 'd')[0]);
    expect(step.source).toEqual({ text: 'api', target: null });
    expect(step.sequence).toBeUndefined();
  });

  it('an endpoint declared only in another file is unresolved', async () => {
    const files = {
      'a.c4': `${SPEC}${MODEL}`,
      'v.c4': 'views {\n  dynamic view d {\n    web -> app.db\n  }\n}\n',
    };
    const linked = (await linkedViewReferences(files)).filter((r) => r.role === 'step').map((r) => r.target);
    expect(linked).toEqual([null, { model: 'app.db' }]);
    expect(single(stepsOf(files, 'd')[0]).source).toEqual({ text: 'web', target: null });
  });

  it('a step `navigateTo` to an element view is unresolved', async () => {
    const files = dynamic('    app.web -> app.api {\n      navigateTo t\n    }', '  view t {\n    include *\n  }\n');
    const linked = (await linkedViewReferences(files)).find((r) => r.role === 'stepNavigateTo')!;
    expect(linked.target).toBeNull();
    expect(single(stepsOf(files, 'd')[0]).body?.navigateTo).toEqual({ text: 't', target: null });
  });
});

describe('`inModel` of `par` blocks: `try` and `alt` (row 95)', () => {
  /** Diagnostics of `files` at the line of the first `par` (1-based). */
  const diagnosticsOfBlock = async (files: Record<string, string>) => {
    const line = files['a.c4']!.split('\n').findIndex((l) => l.includes('par {')) + 1;
    const { diagnostics } = await buildLikeC4Model(files);
    return diagnostics.filter((d) => d.startsWith(`a.c4:${line}:`));
  };

  it.each([
    { name: 'try: the `try` part contributes', block: 'par { try { app.web -> app.api } catch { } }', inModel: true, id: 'try.01' },
    { name: 'try: only `catch` contributes', block: 'par { try { } catch { app.web -> app.api } }', inModel: false, id: '' },
    { name: 'try: only `finally` contributes', block: 'par { try { } finally { app.web -> app.api } }', inModel: false, id: '' },
    { name: 'alt: the `if` branch contributes', block: 'par { alt { if { app.web -> app.api } } }', inModel: true, id: 'alt.01' },
    { name: 'alt: only the `else` branch contributes', block: 'par { alt { if { } else { app.web -> app.api } } }', inModel: true, id: 'alt.01' },
    { name: 'alt: no branch contributes', block: 'par { alt { if { } else { } } }', inModel: false, id: '' },
  ])('$name', async ({ block, inModel, id }) => {
    const files = dynamic(`    ${block}\n    app.api -> app.db`);
    const statements = stepsOf(files, 'd');
    expect(statements[0]).toMatchObject({ type: 'parallel', inModel });
    // OP: a block that contributes no step is absent from LikeC4's parse, without a diagnostic;
    // one that contributes is present, its step id under `try.01` / `alt.01`.
    const steps = (await parsedViews(files)).find((p) => p.view.id === 'd')!.view.steps as Array<{ _type?: string }>;
    expect(steps.filter((s) => s._type === 'par')).toHaveLength(inModel ? 1 : 0);
    if (inModel) {
      expect((await computedViews(files))['d']!.steps.some((s) => s.id.startsWith(`step-01:par.01:${id}`))).toBe(true);
    } else {
      expect(await diagnosticsOfBlock(files)).toEqual([]);
    }
    // The sequence of the surrounding step follows LikeC4's numbering.
    await expectStepsAgreeWithLikeC4(libraryViews(files), files);
  });

  it.each([
    { name: 'a top-level `try { } catch { a -> b }`', block: 'try { } catch { app.web -> app.api }' },
    { name: 'a top-level `alt { if { } }`', block: 'alt { if { } }' },
  ])('$name contributes no step, in LikeC4 either', async ({ block }) => {
    const files = dynamic(`    ${block}\n    app.api -> app.db`);
    expect(stepsOf(files, 'd')[0]).toMatchObject({ type: 'opaque', inModel: false });
    const steps = (await parsedViews(files)).find((p) => p.view.id === 'd')!.view.steps as Array<{ _type?: string }>;
    expect(steps.map((s) => s._type ?? 'step')).toEqual(['step']);
    await expectStepsAgreeWithLikeC4(libraryViews(files), files);
  });
});
