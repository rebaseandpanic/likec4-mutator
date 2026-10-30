/**
 * Moving view rules with `moveViewRule` (lc4m-15.32.1 US-6 move, D178, P19;
 * rows 26, 27, 65): between top-level positions, into, out of and between
 * groups at any depth, with addresses in the pre-move state; own-boundary
 * no-ops; `autoLayout` moved; moves into the rule itself or into a
 * container that does not take the kind rejected.
 *
 * Expected values come from LikeC4 1.60.0 (`validateLikeC4`, `computedViews`),
 * hand-written literal texts and the container kind table of the plan (P4).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { computedViews, expectValidLikeC4, validateLikeC4, type LikeC4ComputedView } from '../helpers/likec4-model.js';
import { expectValidViewWrite, expectViewWriteOnInvalidInput } from '../helpers/view-writes.js';

const HEAD = `specification {
  element e
}
model {
  a = e
  b = e
  c = e
  d = e
  f = e
  g = e
  h = e
  k = e
}
`;

/**
 * The view's body lines, by rule: [0] group A › [0,0] group A1 (a, b, c,
 * [0,0,3] group Deep › k) and [0,1] group A2 (d); [1] include f; [2]
 * include g; [3] group B (h); [4] a style.
 */
const BODY = {
  A1: "      group 'A1' {\n        include a\n        include b\n        include c\n        group 'Deep' {\n          include k\n        }\n      }\n",
  A2: "      group 'A2' {\n        include d\n      }\n",
  F: '    include f\n',
  G: '    include g\n',
  B: "    group 'B' {\n      include h\n    }\n",
  S: '    style f {\n      color red\n    }\n',
};
const view = (parts: { A1?: string; A2?: string; F?: string; G?: string; B?: string; S?: string; order?: Array<'F' | 'G' | 'B' | 'S'>; tail?: string }) => {
  const p = { ...BODY, ...parts };
  const order = parts.order ?? ['F', 'G', 'B', 'S'];
  return `${HEAD}views {\n  view v {\n    group 'A' {\n${p.A1}${p.A2}    }\n${order.map((k) => p[k]).join('')}${parts.tail ?? ''}  }\n}\n`;
};
const FILES = { 'm.c4': view({}) };

/** The computed groups of view `v` as [title, sorted members, nested] trees. */
async function groupTree(files: Record<string, string>): Promise<unknown[]> {
  const tree = (groups: LikeC4ComputedView['groups']): unknown[] => groups.map((g) => [g.title, [...g.members].sort(), tree(g.groups)]);
  return tree((await computedViews(files)).v!.groups);
}

describe('moving rules (row 26)', () => {
  it('the input is valid and computes its groups', async () => {
    await expectValidLikeC4(FILES);
    expect(await groupTree(FILES)).toEqual([['A', [], [['A1', ['a', 'b', 'c'], [['Deep', ['k'], []]]], ['A2', ['d'], []]]], ['B', ['h'], []]]);
  });

  it.each([
    ['top level, forward', { index: 1 }, [3], { order: ['G', 'F', 'B', 'S'] as const }],
    ['top level, back', { index: 2 }, [1], { order: ['G', 'F', 'B', 'S'] as const }],
    ['into a group (its end)', { index: 1 }, [3, 1], { order: ['G', 'B', 'S'] as const, B: "    group 'B' {\n      include h\n      include f\n    }\n" }],
    ['out of a group (the end of the view)', { path: [3, 0] }, [5], { B: "    group 'B' {\n    }\n", tail: '    include h\n' }],
    ['between groups', { path: [0, 1, 0] }, [3, 0], { A2: "      group 'A2' {\n      }\n", B: "    group 'B' {\n      include d\n      include h\n    }\n" }],
    [
      'a real reorder at depth 3: [0,0,0] → [0,0,2]',
      { path: [0, 0, 0] },
      [0, 0, 2],
      { A1: "      group 'A1' {\n        include b\n        include a\n        include c\n        group 'Deep' {\n          include k\n        }\n      }\n" },
    ],
    [
      'a transfer at depth 3: [0,0,0] → [0,1,0]',
      { path: [0, 0, 0] },
      [0, 1, 0],
      {
        A1: "      group 'A1' {\n        include b\n        include c\n        group 'Deep' {\n          include k\n        }\n      }\n",
        A2: "      group 'A2' {\n        include a\n        include d\n      }\n",
      },
    ],
    [
      'to the end of a container: [0,0,0] → [0,0,4]',
      { path: [0, 0, 0] },
      [0, 0, 4],
      { A1: "      group 'A1' {\n        include b\n        include c\n        group 'Deep' {\n          include k\n        }\n        include a\n      }\n" },
    ],
    [
      'a group into its sibling group: [0,1] → [0,0,1]',
      { path: [0, 1] },
      [0, 0, 1],
      {
        A1: "      group 'A1' {\n        include a\n        group 'A2' {\n          include d\n        }\n        include b\n        include c\n        group 'Deep' {\n          include k\n        }\n      }\n",
        A2: '',
      },
    ],
    [
      'a group out of two groups: [0,0,3] → [4]',
      { path: [0, 0, 3] },
      [4],
      { A1: "      group 'A1' {\n        include a\n        include b\n        include c\n      }\n", order: ['F', 'G', 'B'] as const, tail: "    group 'Deep' {\n      include k\n    }\n" + BODY.S },
    ],
  ] as const)('%s', async (_, from, to, parts) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expect(mutator.moveViewRule('v', from, [...to])).toEqual({ changedFiles: ['m.c4'] });
    expect(mutator.serialize()).toEqual({ 'm.c4': view(parts as Parameters<typeof view>[0]) });
    await expectValidViewWrite(mutator, FILES);
  });

  it('computes the groups the moves give', async () => {
    const transfer = LikeC4Mutator.fromFiles(FILES);
    transfer.moveViewRule('v', { path: [0, 0, 0] }, [0, 1, 0]);
    expect(await groupTree(transfer.serialize())).toEqual([['A', [], [['A1', ['b', 'c'], [['Deep', ['k'], []]]], ['A2', ['a', 'd'], []]]], ['B', ['h'], []]]);
    const between = LikeC4Mutator.fromFiles(FILES);
    between.moveViewRule('v', { path: [0, 1, 0] }, [3, 0]);
    expect(await groupTree(between.serialize())).toEqual([['A', [], [['A1', ['a', 'b', 'c'], [['Deep', ['k'], []]]], ['A2', [], []]]], ['B', ['d', 'h'], []]]);
    const nested = LikeC4Mutator.fromFiles(FILES);
    nested.moveViewRule('v', { path: [0, 1] }, [0, 0, 1]);
    expect(await groupTree(nested.serialize())).toEqual([['A', [], [['A1', ['a', 'b', 'c'], [['A2', ['d'], []], ['Deep', ['k'], []]]]]], ['B', ['h'], []]]);
    const out = LikeC4Mutator.fromFiles(FILES);
    out.moveViewRule('v', { path: [3, 0] }, [5]);
    const computed = (await computedViews(out.serialize())).v!;
    expect([computed.nodeDetails['h']!.parent, (await groupTree(out.serialize()))[1]]).toEqual([null, ['B', [], []]]);
  });

  it.each([
    ['before itself', [0, 0, 0]],
    ['right after itself', [0, 0, 1]],
  ])('moving a rule %s changes nothing', (_, to) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expect(mutator.moveViewRule('v', { path: [0, 0, 0] }, to)).toEqual({ changedFiles: [] });
    expect(mutator.serialize()).toEqual(FILES);
  });

  it('a rule with a blank line moves with the line empty', async () => {
    const files = { 'm.c4': `${HEAD}views {\n  view v {\n    group 'A' {\n      include a\n\n      include b\n    }\n    include *\n  }\n}\n` };
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.moveViewRule('v', { index: 0 }, [2]);
    expect(mutator.serialize()['m.c4']).toBe(`${HEAD}views {\n  view v {\n    include *\n    group 'A' {\n      include a\n\n      include b\n    }\n  }\n}\n`);
    await expectValidViewWrite(mutator, files);
  });

  it('moves an autoLayout rule: the last one written is what LikeC4 uses (rationale §4f)', async () => {
    const files = {
      'm.c4': "specification {\n  element e\n}\nmodel {\n  app = e\n}\nviews {\n  view v {\n    include *\n    autoLayout TopBottom\n    group 'G' {\n      include app\n    }\n    autoLayout LeftRight\n  }\n}\n",
    };
    expect((await computedViews(files)).v!.autoLayout.direction).toBe('LR');
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.moveViewRule('v', { index: 1, text: 'autoLayout TopBottom' }, [4]);
    expect(mutator.serialize()['m.c4']).toBe(
      "specification {\n  element e\n}\nmodel {\n  app = e\n}\nviews {\n  view v {\n    include *\n    group 'G' {\n      include app\n    }\n    autoLayout LeftRight\n    autoLayout TopBottom\n  }\n}\n",
    );
    expect((await computedViews(mutator.serialize())).v!.autoLayout.direction).toBe('TB');
    await expectValidViewWrite(mutator, files);
  });
});

/** BI: rejected on `field`, sources and reads unchanged. */
function expectRejected(mutator: LikeC4Mutator, field: string, write: () => unknown): void {
  const before = [mutator.serialize(), mutator.listViews(), mutator.listViewsBlocks(), mutator.getGlobals()];
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect([mutator.serialize(), mutator.listViews(), mutator.listViewsBlocks(), mutator.getGlobals()]).toEqual(before);
}

describe('a read path changed by the caller', () => {
  const files = {
    'm.c4': 'specification {\n  element e\n}\nmodel {\n  a = e\n  b = e\n  c = e\n}\nviews {\n  view v {\n    include a\n    include b\n    include c\n  }\n}\n',
  };

  it('leaves the addresses of later reads and writes as written', async () => {
    const mutator = LikeC4Mutator.fromFiles(files);
    const to = mutator.getView('v')!.rules[0]!.path;
    to[0] = 2;
    expect(mutator.getView('v')!.rules.map((r) => r.path)).toEqual([[0], [1], [2]]);
    expect(mutator.listViews().find((v) => v.id === 'v')!.rules.map((r) => r.path)).toEqual([[0], [1], [2]]);
    expect(mutator.moveViewRule('v', { index: 0 }, to)).toEqual({ changedFiles: ['m.c4'] });
    expect(mutator.serialize()['m.c4']).toBe(
      'specification {\n  element e\n}\nmodel {\n  a = e\n  b = e\n  c = e\n}\nviews {\n  view v {\n    include b\n    include a\n    include c\n  }\n}\n',
    );
    const computed = (await computedViews(mutator.serialize())).v!;
    expect(Object.keys(computed.nodeDetails).sort()).toEqual(['a', 'b', 'c']);
    expect(['a', 'b', 'c'].map((n) => computed.nodeDetails[n]!.parent)).toEqual([null, null, null]);
    await expectValidViewWrite(mutator, files);
  });
});

describe('rejected moves (row 27)', () => {
  it.each([
    ['a group into itself', { index: 0 }, [0, 0]],
    ['a group into a descendant at depth 2', { index: 0 }, [0, 1, 0]],
    ['a group into a descendant at depth 3', { index: 0 }, [0, 0, 3, 0]],
    ['a nested group into itself', { path: [0, 0] }, [0, 0, 1]],
    ['a style rule into a group', { index: 4 }, [3, 0]],
    ['a boundary past the end of its container', { index: 1 }, [3, 2]],
    ['an empty boundary', { index: 1 }, []],
    ['a negative boundary', { index: 1 }, [-1]],
    ['a negative boundary inside a group', { index: 1 }, [3, -1]],
    ['a boundary inside a rule that is not a group', { index: 2 }, [1, 0]],
  ])('%s → to', (_, from, to) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, 'to', () => mutator.moveViewRule('v', from, to));
  });

  it('an autoLayout rule into a group → to', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'm.c4': view({ tail: '    autoLayout TopBottom\n' }) });
    expectRejected(mutator, 'to', () => mutator.moveViewRule('v', { index: 5 }, [3, 0]));
  });

  it('a source out of range → from.path, an unknown id → id', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, 'from.path', () => mutator.moveViewRule('v', { path: [0, 2] }, [1]));
    expectRejected(mutator, 'id', () => mutator.moveViewRule('nope', { index: 0 }, [1]));
  });
});

describe('a move on an input with an unrelated LikeC4 error (row 65)', () => {
  it('moves a rule into a group, introducing no error', async () => {
    const root = join(import.meta.dirname, '..', 'fixtures', 'views-catalog');
    const files = {
      ...Object.fromEntries(readdirSync(root).sort().map((f) => [f, readFileSync(join(root, f), 'utf8')])),
      'broken.c4': 'model {\n  x -> ghost\n}\n',
    };
    expect((await validateLikeC4(files)).some((m) => m.startsWith('broken.c4'))).toBe(true);
    const mutator = LikeC4Mutator.fromFiles(files);
    const rules = mutator.getView('shopView')!.rules;
    const group = rules.findIndex((r) => r.kind === 'group');
    const predicate = rules.findIndex((r) => r.kind === 'globalPredicate');
    mutator.moveViewRule('shopView', { index: predicate }, [group, rules[group]!.rules!.length]);
    const from = "    group 'Core' {\n      color green\n      include shop.orders\n    }\n";
    const line = '    global predicate coreServices\n';
    const source = files['views.c4']!;
    expect([source.split(from).length, source.split(line).length]).toEqual([2, 2]);
    expect(mutator.serialize()['views.c4']).toBe(
      source.replace(line, '').replace(from, "    group 'Core' {\n      color green\n      include shop.orders\n      global predicate coreServices\n    }\n"),
    );
    await expectViewWriteOnInvalidInput(mutator, files);
  });
});
