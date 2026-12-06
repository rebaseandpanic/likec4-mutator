/**
 * `updateViewStep` (US-10, D31, D36, D38; rows 78–81 of the lc4m-15.29 test
 * matrix): token-level patches of single steps and chain segments, D38 on
 * the final state, and the rejections.
 *
 * Expected texts are written by hand from the patch and the input (the
 * whole file is compared, so every untouched byte is checked); expected
 * sequences are LikeC4 1.60.0's computed sequence before the write with the
 * patched step changed (SEQ); every accepted write passes the conventions
 * of `view-writes.ts`.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, type ViewStepPatch } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { C4Parser } from '../../src/parser/parser.js';
import type { ViewStepAddress, ViewStepInfo, ViewStepStatementInfo } from '../../src/query/types.js';
import { computedViews, expectValidLikeC4, observeDynamicFlow, parsedStepAt, plainText } from '../helpers/likec4-model.js';
import { editedLines, expectFlowTree, expectStepSequence, expectValidViewWrite, stepSequence, type SequenceGroup, type SequenceStep } from '../helpers/view-writes.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

it.each([
  ['standalone', { path: [0] }, ['a', 'b'], 'First inline', 'Fallback first'],
  ['parallel', { path: [1, 0] }, ['b', 'c'], 'Parallel inline', 'Fallback parallel'],
  ['chain', { path: [2], segment: 1 }, ['c', 'd'], 'Chain inline', 'Fallback chain'],
] as Array<[string, ViewStepAddress, [string, string], string, string]>)('Markdown patches and title fallback on addressed dynamic steps (%s)', SLOW, async (placement, address, endpoints, original, fallback) => {
  const source = `specification { element service }
model {
  a = service
  b = service
  c = service
  d = service
  a -> b 'Fallback first'
  b -> c 'Fallback parallel'
  c -> d 'Fallback chain'
}
views {
  dynamic view flow {
    a -> b 'First inline' { title """First body""" }
    par {
      b -> c 'Parallel inline' { title """Parallel body""" }
      d -> a 'Parallel neighbour'
    }
    a -> c 'Chain neighbour' -> d 'Chain inline' { title """Chain body""" }
  }
}\n`;
  const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
  const read = (): ViewStepInfo => {
    const statement = m.getView('flow')!.steps![address.path[0]!]!;
    if (statement.type === 'step') return statement.step;
    if (statement.type === 'chain') return statement.segments[address.segment!]!;
    if (statement.type === 'parallel') {
      const child = statement.statements[address.path[1]!]!;
      if (child.type === 'step') return child.step;
    }
    throw new Error('Missing step at the test address');
  };
  async function stepWithTitle(title: string) {
    const files = m.serialize();
    const parsed = new C4Parser().parse(files['m.c4']!);
    expect(parsed.errors).toEqual([]);
    const { sequence } = read();
    const steps = (await computedViews(files)).flow!.steps;
    expect(steps.map(({ source, target }) => [source, target])).toEqual([['a', 'b'], ['b', 'c'], ['d', 'a'], ['a', 'c'], ['c', 'd']]);
    const edge = steps.find((candidate) => candidate.step === sequence?.step && candidate.parallel === sequence?.parallel)!;
    expect([edge.source, edge.target]).toEqual(endpoints);
    expect([edge.title, plainText(edge.description), edge.technology, plainText(edge.notes)]).toEqual([
      title, '**Description**', 'Runtime\nDetails', 'Notes',
    ]);
    expect(await parsedStepAt(files, 'flow', sequence!)).toMatchObject({
      description: { md: '**Description**' }, technology: 'Runtime\nDetails', notes: { txt: 'Notes' }, notation: 'Legend',
    });
  }
  expect(read().title).toBe(original);
  expect(read().body?.title).toContain('body');
  m.updateViewStep('flow', address, {
    title: `${placement}\nMarkdown`, description: { md: '**Description**' }, technology: 'Runtime\nDetails',
    notes: { txt: 'Notes' }, notation: { md: 'Legend' },
  });
  expect(read().title).toBe(original);
  expect(read().body?.title).toBe(`${placement}\nMarkdown`);
  await stepWithTitle(`${placement}\nMarkdown`);
  m.updateViewStep('flow', address, { title: 'Still Markdown' });
  expect(read().text).toMatch(/title """\n\s+Still Markdown/);
  await stepWithTitle('Still Markdown');
  m.updateViewStep('flow', address, { title: { txt: 'Ordinary body title' } });
  expect(read().text).toContain("title 'Ordinary body title'");
  expect(read().title).toBe(original);
  await stepWithTitle('Ordinary body title');
  m.updateViewStep('flow', address, { title: null });
  expect(read().title).toBeUndefined();
  expect(read().body?.title).toBeUndefined();
  expect(read().text).not.toContain(original);
  const final = m.serialize();
  expect(final['m.c4']).toContain("d -> a 'Parallel neighbour'\n");
  expect(final['m.c4']).toContain("a -> c 'Chain neighbour' ->");
  await stepWithTitle(fallback);
  await expectValidLikeC4(final);
  expectRejected(m, () => m.updateViewStep('flow', address, { title: { txt: 'Invalid\nordinary' } }), 'patch.title');
});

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
const STEP0 = "    user -> app.api 'Calls' {\n      // keep this comment\n      technology 'http'\n      color red\n    }\n";
const STEP1 = '    app.api -[async]-> app.db\n';
const STEP2 = "    app.db <- user 'Reads'\n";
const CHAIN = "    user -> app.api -[async]-> app.db -> app.api 'returns' -> user\n";
const OPT = '    opt {\n      app.db -> user\n    }\n';
const REST = '  dynamic view later {\n    user -> app.db\n  }\n  view index {\n    include *\n  }\n';

/** The workspace with the statements of the flow view replaced as given. */
function workspace(statements: { step0?: string; step1?: string; step2?: string; chain?: string } = {}): Record<string, string> {
  const flow = `  dynamic view flow {\n${statements.step0 ?? STEP0}${statements.step1 ?? STEP1}${statements.step2 ?? STEP2}${statements.chain ?? CHAIN}${OPT}  }\n`;
  return { 'm.c4': `${MODEL}views {\n${flow}${REST}}\n` };
}
const BASE = workspace();

/** Replace the step at index `index` of the flat step list of `groups` by `patch(step)`. */
function patchStep(index: number, patch: (step: SequenceStep) => SequenceStep): (groups: SequenceGroup[]) => SequenceGroup[] {
  return (groups) => {
    let i = 0;
    return groups.map((group) => ({ ...group, steps: group.steps.map((step) => (i++ === index ? patch(step) : step)) }));
  };
}

/** The accepted patch: the expected text, Wv and SEQ. */
async function expectPatched(
  address: ViewStepAddress,
  patch: ViewStepPatch,
  expected: Record<string, string>,
  edit: (groups: SequenceGroup[]) => SequenceGroup[],
): Promise<LikeC4Mutator> {
  await expectValidLikeC4(BASE);
  const m = LikeC4Mutator.fromFiles(BASE);
  expect(m.updateViewStep('flow', address, patch)).toEqual({ changedFiles: ['m.c4'] });
  const after = m.serialize();
  expect(after).toEqual(expected);
  await expectValidViewWrite(m, BASE, editedLines(BASE, after, 'm.c4'));
  await expectStepSequence(BASE, after, 'flow', edit);
  return m;
}

// ---------------------------------------------------------------------------
// Row 78: single steps
// ---------------------------------------------------------------------------

describe('updateViewStep on a single step (row 78)', SLOW, () => {
  it.each([
    {
      name: 'replaces the title',
      address: { path: [0] },
      patch: { title: 'Invokes' },
      statements: { step0: STEP0.replace("'Calls'", "'Invokes'") },
      edit: patchStep(0, (s) => ({ ...s, title: 'Invokes' })),
    },
    {
      name: 'removes the title given null',
      address: { path: [0] },
      patch: { title: null },
      statements: { step0: STEP0.replace(" 'Calls'", '') },
      edit: patchStep(0, (s) => ({ ...s, title: null })),
    },
    {
      name: 'adds a title',
      address: { path: [1] },
      patch: { title: 'Stores' },
      statements: { step1: "    app.api -[async]-> app.db 'Stores'\n" },
      edit: patchStep(1, (s) => ({ ...s, title: 'Stores' })),
    },
    {
      name: 'replaces the source',
      address: { path: [1] },
      patch: { source: 'user' },
      statements: { step1: '    user -[async]-> app.db\n' },
      edit: patchStep(1, (s) => ({ ...s, source: 'user' })),
    },
    {
      name: 'turns a forward step backward, written <- (D36)',
      address: { path: [0] },
      patch: { direction: 'backward' },
      statements: { step0: STEP0.replace('user -> app.api', 'app.api <- user') },
      edit: patchStep(0, (s) => ({ ...s, backward: true })),
    },
    {
      name: 'turns a backward step forward',
      address: { path: [2] },
      patch: { direction: 'forward' },
      statements: { step2: "    user -> app.db 'Reads'\n" },
      edit: patchStep(2, (s) => ({ ...s, backward: false })),
    },
    {
      name: 'writes the kind in dot form',
      address: { path: [1] },
      patch: { kindForm: 'dot' },
      statements: { step1: '    app.api .async app.db\n' },
      edit: (g: SequenceGroup[]) => g,
    },
    {
      name: 'removes the kind given null',
      address: { path: [1] },
      patch: { kind: null },
      statements: { step1: '    app.api -> app.db\n' },
      edit: patchStep(1, ({ kind: _kind, ...s }) => s),
    },
    {
      name: 'patches body properties per field, keeping the comment',
      address: { path: [0], text: STEP0.trim() },
      patch: { technology: 'grpc', color: null, notes: 'Retried' },
      statements: { step0: "    user -> app.api 'Calls' {\n      // keep this comment\n      technology 'grpc'\n      notes 'Retried'\n    }\n" },
      edit: (g: SequenceGroup[]) => g,
    },
    {
      name: 'creates a body for a step without one',
      address: { path: [2] },
      patch: { navigateTo: 'later', color: 'brand' },
      statements: { step2: "    app.db <- user 'Reads' {\n      navigateTo later\n      color brand\n    }\n" },
      edit: (g: SequenceGroup[]) => g,
    },
  ] as Array<{ name: string; address: ViewStepAddress; patch: ViewStepPatch; statements: Parameters<typeof workspace>[0]; edit: (g: SequenceGroup[]) => SequenceGroup[] }>)(
    '$name',
    async ({ address, patch, statements, edit }) => {
      const m = await expectPatched(address, patch, workspace(statements), edit);
      const read = m.getView('flow')!.steps![address.path[0]!]!;
      expect(read.type).toBe('step');
    },
  );
});

// ---------------------------------------------------------------------------
// Row 79: chain segments (D31)
// ---------------------------------------------------------------------------

describe('chain segments (row 79)', SLOW, () => {
  it('changes the title, body strings, navigateTo and style of a segment in place', async () => {
    await expectPatched(
      { path: [3], segment: 1 },
      { title: 'Stores', notes: 'Kept', navigateTo: 'later', color: 'brand' },
      workspace({
        chain: "    user -> app.api -[async]-> app.db 'Stores' {\n      notes 'Kept'\n      navigateTo later\n      color brand\n    } -> app.api 'returns' -> user\n",
      }),
      patchStep(4, (s) => ({ ...s, title: 'Stores' })),
    );
  });

  it('changes the kind of a returning segment, which stays backward', async () => {
    // OP: LikeC4 parses the third and fourth segments as backward (they return along the chain).
    const backward = async (files: Record<string, string>) =>
      (await stepSequence(files, 'flow')).flatMap((g) => g.steps.map((s) => s.backward));
    expect((await backward(BASE)).slice(3, 7)).toEqual([false, false, true, true]);
    const m = await expectPatched(
      { path: [3], segment: 2 },
      { kind: 'async' },
      workspace({ chain: "    user -> app.api -[async]-> app.db -[async]-> app.api 'returns' -> user\n" }),
      patchStep(5, (s) => ({ ...s, kind: 'async' })),
    );
    expect((await backward(m.serialize())).slice(3, 7)).toEqual([false, false, true, true]);
  });

  it.each([
    { name: 'an endpoint', address: { path: [3], segment: 2 }, patch: { target: 'user' }, field: 'patch.target' },
    { name: 'the source of the first segment', address: { path: [3], segment: 0 }, patch: { source: 'app.db' }, field: 'patch.source' },
    { name: 'the direction', address: { path: [3], segment: 1 }, patch: { direction: 'backward' }, field: 'patch.direction' },
  ] as Array<{ name: string; address: ViewStepAddress; patch: ViewStepPatch; field: string }>)('rejects changing $name of a segment, naming the chain', ({ address, patch, field }) => {
    const m = LikeC4Mutator.fromFiles(BASE);
    expectRejected(m, () => m.updateViewStep('flow', address, patch), field);
  });

  it('rejects addressing a chain without a segment on segment', () => {
    const m = LikeC4Mutator.fromFiles(BASE);
    expectRejected(m, () => m.updateViewStep('flow', { path: [3] }, { title: 'x' }), 'segment');
  });
});

// ---------------------------------------------------------------------------
// Row 80: D38 on the final state
// ---------------------------------------------------------------------------

describe('D38 on the final state (row 80)', SLOW, () => {
  it('rejects turning a kind-bearing step backward', () => {
    const m = LikeC4Mutator.fromFiles(BASE);
    expectRejected(m, () => m.updateViewStep('flow', { path: [1] }, { direction: 'backward' }), 'patch.direction');
  });

  it('accepts turning it backward when the same patch removes the kind', async () => {
    await expectPatched(
      { path: [1] },
      { direction: 'backward', kind: null },
      workspace({ step1: '    app.db <- app.api\n' }),
      patchStep(1, ({ kind: _kind, ...s }) => ({ ...s, backward: true })),
    );
  });

  it('rejects a kind on a backward step', () => {
    const m = LikeC4Mutator.fromFiles(BASE);
    expectRejected(m, () => m.updateViewStep('flow', { path: [2] }, { kind: 'async' }), 'patch.kind');
  });

  it('accepts a kind when the same patch makes the step forward', async () => {
    await expectPatched(
      { path: [2] },
      { kind: 'async', direction: 'forward' },
      workspace({ step2: "    user -[async]-> app.db 'Reads'\n" }),
      patchStep(2, (s) => ({ ...s, kind: 'async', backward: false })),
    );
  });
});

// ---------------------------------------------------------------------------
// Row 81: rejections
// ---------------------------------------------------------------------------

describe('updateViewStep rejections (row 81)', () => {
  it.each([
    { name: 'an ambiguous endpoint', patch: { source: 'api' }, field: 'patch.source' },
    { name: 'an endpoint that smuggles DSL', patch: { target: 'app.db { }' }, field: 'patch.target' },
    { name: 'a parent–child pair', patch: { source: 'app' }, field: 'patch.target' },
    { name: 'an undeclared kind', patch: { kind: 'nokind' }, field: 'patch.kind' },
    { name: 'navigateTo an element view', patch: { navigateTo: 'index' }, field: 'patch.navigateTo' },
    { name: 'an undeclared color', patch: { color: 'nocolor' }, field: 'patch.color' },
    { name: 'a string that is not a string', patch: { technology: 5 as unknown as string }, field: 'patch.technology' },
  ] as Array<{ name: string; patch: ViewStepPatch; field: string }>)('rejects $name on $field', ({ patch, field }) => {
    const m = LikeC4Mutator.fromFiles(BASE);
    expectRejected(m, () => m.updateViewStep('flow', { path: [1] }, patch), field);
  });

  it('rejects a text guard that does not match on text', () => {
    const m = LikeC4Mutator.fromFiles(BASE);
    expectRejected(m, () => m.updateViewStep('flow', { path: [1], text: 'app.api -> app.db' }, { title: 'x' }), 'text');
  });

  it('patches a nested opt leaf selected by its exact text', async () => {
    const m = LikeC4Mutator.fromFiles(BASE);
    const address = { path: [4, 0], text: 'app.db -> user' };
    expectRejected(m, () => m.updateViewStep('flow', { ...address, text: 'app.db -> user ' }, { title: 'Close' }), 'text');
    expect(m.updateViewStep('flow', address, { title: 'Close' }).changedFiles).toEqual(['m.c4']);
    const expected = { 'm.c4': BASE['m.c4']!.replace(OPT, "    opt {\n      app.db -> user 'Close'\n    }\n") };
    expect(m.serialize()).toEqual(expected);
    expect(m.getView('flow')!.steps![4]).toMatchObject({
      flow: { statements: [{ path: [4, 0], text: "app.db -> user 'Close'", step: { title: 'Close', inModel: true } }] },
    });
    const observed = await observeDynamicFlow(expected, 'flow');
    expect(observed.diagnostics).toEqual([]);
    expectFlowTree(observed.computed.filter(({ type }) => type === 'opt'), [{ type: 'opt', children: [
      { type: 'step', step: { source: 'app.db', target: 'user', label: 'Close' } },
    ] }], 'patched nested leaf');
  });

  it('rejects addressing a block that is not a step on path', () => {
    const m = LikeC4Mutator.fromFiles(BASE);
    expectRejected(m, () => m.updateViewStep('flow', { path: [4] }, { title: 'x' }), 'path');
  });

  it('rejects an unknown id, an id declared in two files and a generated id on id', async () => {
    const m = LikeC4Mutator.fromFiles(BASE);
    expectRejected(m, () => m.updateViewStep('nope', { path: [0] }, { title: 'x' }), 'id');
    const twice = LikeC4Mutator.fromFiles({ ...BASE, 'z.c4': 'views {\n  dynamic view flow {\n    user -> app.db\n  }\n}\n' });
    expectRejected(twice, () => twice.updateViewStep('flow', { path: [0] }, { title: 'x' }), 'id');
    const files = { ...BASE, 'z.c4': 'views {\n  view of app {\n    include *\n  }\n}\n' };
    const generated = Object.keys(await computedViews(files)).filter((id) => !['flow', 'later', 'index'].includes(id));
    expect(generated).toHaveLength(1);
    const unnamed = LikeC4Mutator.fromFiles(files);
    expectRejected(unnamed, () => unnamed.updateViewStep(generated[0]!, { path: [0] }, { title: 'x' }), 'id');
  });
});

function nested(body: string): Record<string, string> {
  return { 'm.c4': MODEL + 'views {\n  dynamic view flow {\n' + body + '  }\n' + REST + '}\n' };
}

describe('nested StepSeries writes and validation', SLOW, () => {
  it.each([['-[async]->', 'bracket'], ['.async', 'dot']] as const)(
    'patches a nested chain return whose written connector is %s', async (arrow, form) => {
      const outbound = "user -> app.api 'Outbound'";
      const returning = ' ' + arrow + ' user {\n        title """**Return**"""\n        technology \'HTTP\'\n        notes """**Notes**"""\n        navigateTo later\n      }';
      const before = nested('    opt {\n      ' + outbound + returning + '\n    }\n');
      const m = LikeC4Mutator.fromFiles(before);
      const address = { path: [0, 0], segment: 1, text: returning };
      for (const [key, patch] of [
        ['source', { source: 'app.db' }], ['target', { target: 'app.db' }], ['direction', { direction: 'backward' }],
      ] as Array<[string, ViewStepPatch]>) {
        expectRejected(m, () => m.updateViewStep('flow', address, patch), 'patch.' + key);
      }
      expect(m.updateViewStep('flow', address, {}).changedFiles).toEqual([]);
      expect(m.updateViewStep('flow', address, { technology: 'gRPC' }).changedFiles).toEqual(['m.c4']);
      const revised = returning.replace("'HTTP'", "'gRPC'");
      const expected = nested('    opt {\n      ' + outbound + revised + '\n    }\n');
      expect(m.serialize()).toEqual(expected);
      const wrapper = m.getView('flow')!.steps![0] as Extract<ViewStepStatementInfo, { type: 'opaque' }>;
      expect(wrapper.flow!.statements[0]).toMatchObject({
        path: [0, 0], type: 'chain', segments: [
          { segment: 0, text: outbound, direction: 'forward' },
          { segment: 1, text: revised, arrow, direction: 'backward', kind: { name: 'async', form },
            source: { target: 'app.api' }, target: { target: 'user' },
            body: { title: '**Return**', technology: 'gRPC', notes: { md: '**Notes**' }, navigateTo: { text: 'later', target: 'later' } } },
        ],
      });
      const result = await observeDynamicFlow(expected, 'flow');
      expect(result.diagnostics).toEqual([]);
      expectFlowTree(result.computed, [{ type: 'opt', children: [
        { type: 'step', step: { source: 'user', target: 'app.api', label: 'Outbound', dir: undefined } },
        { type: 'step', step: { source: 'app.api', target: 'user', label: '**Return**', dir: 'back', kind: 'async', technology: 'gRPC' } },
      ] }], 'written return is computed in reverse');
      m.updateViewStep('flow', { ...address, text: revised }, { notes: null });
      expect(m.serialize()).toEqual(nested('    opt {\n      ' + outbound + revised.replace('        notes """**Notes**"""\n', '') + '\n    }\n'));
    },
  );

  it.each([
    { name: 'ambiguous source', step: { source: 'api' }, patch: { source: 'api' }, field: 'source' },
    { name: 'absent target', step: { target: 'unknown' }, patch: { target: 'unknown' }, field: 'target',
      written: 'user -[async]-> app.db', rawFields: ['source', 'target', 'direction', 'kindForm'] },
    { name: 'parent-child pair', step: { source: 'app', target: 'app.api' }, patch: { source: 'app', target: 'app.api' }, field: 'target' },
    { name: 'undeclared kind', step: { kind: 'unknown' }, patch: { kind: 'unknown' }, field: 'kind' },
    { name: 'non-dynamic navigation', step: { navigateTo: 'index' }, patch: { navigateTo: 'index' }, field: 'navigateTo' },
    { name: 'kind on a literal backward step', step: { direction: 'backward', kind: 'async' }, patch: { kind: 'async' }, field: 'kind', written: 'app.db <- user' },
  ] as const)('rejects $name at the nested add and patch field', (entry) => {
    const { step, patch, field } = entry;
    const source = 'written' in entry ? entry.written : 'user -> app.db';
    const before = nested('    try { user -> app.api }\n    finally { ' + source + ' }\n');
    const m = LikeC4Mutator.fromFiles(before);
    expectRejected(m, () => m.addViewStep('flow', { source: 'user', target: 'app.db', ...step }, { path: [0, 1, 0] }), 'step.' + field);
    const address = { path: [0, 1, 0], text: source };
    expectRejected(m, () => m.updateViewStep('flow', address, patch), 'patch.' + field);
    for (const key of entry.rawFields ?? []) {
      const rawPatch = { [key]: null } as ViewStepPatch;
      expectRejected(m, () => m.updateViewStep('flow', address, rawPatch), 'patch.' + key);
    }
    expectRejected(m, () => m.updateViewStep('flow', { path: [0, 1] }, { title: 'Ignored' }), 'path');
    expect(m.serialize()).toEqual(before);
  });

  it('allows safe edits, repair and removal of a diagnosed parent-child step', async () => {
    const prefix = '    alt { when {\n';
    const suffix = '      user -> app.api\n    } }\n';
    const input = nested(prefix + '      app -> app.api\n' + suffix);
    const observed = await observeDynamicFlow(input, 'flow');
    const offset = input['m.c4']!.indexOf('app -> app.api');
    expect(observed.diagnostics).toHaveLength(1);
    expect(observed.diagnostics[0]).toMatchObject({ file: 'm.c4', severity: 1, offset, end: offset + 'app -> app.api'.length });
    const m = LikeC4Mutator.fromFiles(input);
    const address = { path: [0, 0, 0], text: 'app -> app.api' };
    m.updateViewStep('flow', address, { title: 'Observed' });
    const titled = nested(prefix + "      app -> app.api 'Observed'\n" + suffix);
    expect(m.serialize()).toEqual(titled);
    expect((await observeDynamicFlow(titled, 'flow')).diagnostics).toHaveLength(1);
    m.updateViewStep('flow', { ...address, text: "app -> app.api 'Observed'" }, { target: 'user' });
    const repaired = nested(prefix + "      app -> user 'Observed'\n" + suffix);
    expect(m.serialize()).toEqual(repaired);
    const result = await observeDynamicFlow(repaired, 'flow');
    expect(result.diagnostics).toEqual([]);
    expect(result.edgeEndpoints).toEqual([['app', 'user'], ['user', 'app.api']]);
    const removed = LikeC4Mutator.fromFiles(input);
    removed.removeViewStep('flow', address);
    expect(removed.serialize()).toEqual(nested(prefix + suffix));
    expect((await observeDynamicFlow(removed.serialize(), 'flow')).diagnostics).toEqual([]);
  });

  it('rejects repairing a primary endpoint when that would activate an invalid catch', async () => {
    const input = nested('    user -> app.api\n    try { unknown -> app.db }\n    catch { app.db -> user { color nocolor } }\n');
    const before = await observeDynamicFlow(input, 'flow');
    expect(before.edgeEndpoints).toEqual([['user', 'app.api']]);
    const m = LikeC4Mutator.fromFiles(input);
    const address = { path: [1, 0, 0], text: 'unknown -> app.db' };
    expect(m.updateViewStep('flow', address, { target: 'app.api' })).toEqual({ changedFiles: ['m.c4'] });
    const updated = nested('    user -> app.api\n    try { unknown -> app.api }\n    catch { app.db -> user { color nocolor } }\n');
    expect(m.serialize()).toEqual(updated);
    const unknownOffset = updated['m.c4']!.indexOf('unknown');
    const after = await observeDynamicFlow(updated, 'flow');
    expect(after.diagnostics).toContainEqual(expect.objectContaining({
      file: 'm.c4', severity: 1, offset: unknownOffset, end: unknownOffset + 'unknown'.length,
    }));
    expect(after.computed).toEqual(before.computed);
    expectRejected(m, () => m.updateViewStep('flow', { ...address, text: 'unknown -> app.api' }, { source: 'user' }), 'patch');
    expect(m.serialize()).toEqual(updated);
    expect((await observeDynamicFlow(m.serialize(), 'flow')).computed).toEqual(before.computed);
  });
});
