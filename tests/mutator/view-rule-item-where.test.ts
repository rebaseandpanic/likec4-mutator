/**
 * The `where` part of an item update (lc4m-64 US-3, SC-003, INV-7, SC-008;
 * rows 16–22 of the test matrix): the whole condition set, replaced or
 * removed; node edits addressed by the read's flattened paths; written
 * chains and their connectors and comments; parentheses only where US-3
 * needs them; leaf patches; rejections on the `patch.where.*` fields; the
 * names a leaf patch writes, managed as authored ones.
 *
 * Expected values come from the spec and the inputs: literal texts written
 * by hand, the read's condition tree (`getView(...).rules[0].items[i].where`)
 * and LikeC4's linker (`linkedKindReferences`).
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import type { RuleItemPatch, WherePatch } from '../../src/mutator/rule-specs.js';
import { InvalidWriteError, ReferencedRemovalError } from '../../src/mutator/write-checks.js';
import type { ViewRuleInfo, ViewWhereCondition } from '../../src/query/types.js';
import { expectValidLikeC4, linkedKindReferences } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const SOURCE = `specification {
  element service
  element queue
  deploymentNode vm
  relationship calls
  relationship sends
  tag a
  tag b
  tag c
  tag x
  tag y
}
model {
  s = service
  q = queue
  s -[calls]-> q
}
views {
  view v {
    include q, ITEM
  }
}
`;

/** The file with the second item of `v` reading `item`. */
function at(item: string): Files {
  return { 'm.c4': SOURCE.replace('ITEM', item) };
}

function patchWhere(m: LikeC4Mutator, where: WherePatch): unknown {
  return m.updateViewRuleItem('v', { index: 0, item: { index: 1 } }, { where });
}

/** The condition of the second item as the read reports it. */
function readWhere(m: LikeC4Mutator): ViewWhereCondition | undefined {
  return m.getView('v')?.rules?.[0]?.items?.[1]?.where;
}

/** `where` on `item` writes `after`; the read reports `tree`. */
function expectWritten(item: string, where: WherePatch, after: string, tree: ViewWhereCondition | undefined): LikeC4Mutator {
  const m = LikeC4Mutator.fromFiles(at(item));
  expect(patchWhere(m, where)).toEqual({ changedFiles: ['m.c4'] });
  expect(m.serialize()).toEqual(at(after));
  expect(readWhere(m)).toEqual(tree);
  return m;
}

/** `where` on `item` is rejected on `field`; nothing changes. */
function expectRejected(item: string, where: WherePatch, field: string): void {
  const m = LikeC4Mutator.fromFiles(at(item));
  let error: unknown;
  try {
    patchWhere(m, where);
  } catch (err) {
    error = err;
  }
  expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field, (error as InvalidWriteError).detail).toBe(field);
  expect(m.serialize()).toEqual(at(item));
}

const tag = (value: string, operator: 'is' | 'is not' = 'is'): ViewWhereCondition => ({ field: 'tag', operator, value });
const meta = (key: string): ViewWhereCondition => ({ field: 'metadata', key });
const A = 'tag is #a';
const B = 'tag is #b';
const C = 'tag is #c';
const X = 'tag is #x';
const Y = 'tag is #y';

// ---------------------------------------------------------------------------
// Row 16: the whole where
// ---------------------------------------------------------------------------

describe('the whole where (row 16)', () => {
  it('adds a where after the expression', () => {
    expectWritten('s', A, `s where ${A}`, tag('a'));
    // A written `where` without a condition takes the condition after its keyword.
    expectWritten('s where', A, `s where ${A}`, tag('a'));
  });

  it('adds a where after the expression and before the with', () => {
    expectWritten("s with { title 'S' }", A, `s where ${A} with { title 'S' }`, tag('a'));
  });

  it('replaces the condition', () => {
    expectWritten(`s where ${A} and ${B}`, C, `s where ${C}`, tag('c'));
  });

  it('removes the condition with its keyword', () => {
    expectWritten(`s where ${A}`, null, 's', undefined);
    expectWritten(`s where ${A} with { title 'S' }`, null, "s with { title 'S' }", undefined);
    // A comment between the expression and `where` is not the condition's: it stays, a `//` one with its line break,
    // whether the item ends there or goes on.
    expectWritten(`s /* c */ where ${A}`, null, 's /* c */', undefined);
    expectWritten(`s/* c */where ${A}`, null, 's/* c */', undefined);
    expectWritten(`s // c\n      where ${A}`, null, 's // c\n      ', undefined);
    expectWritten(`/* c0 */ s where /* d */ ${A}`, null, '/* c0 */ s', undefined);
    expectWritten(`s /* c */ where ${A} with { title 'S' }`, null, "s /* c */ with { title 'S' }", undefined);
    expectWritten(`s/* c */where ${A} with { title 'S' }`, null, "s/* c */ with { title 'S' }", undefined);
    expectWritten(`s // c\n      where ${A} with { title 'S' }`, null, "s // c\n       with { title 'S' }", undefined);
    // An item without a where: nothing to remove, nothing written.
    const m = LikeC4Mutator.fromFiles(at('s'));
    expect(patchWhere(m, null)).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual(at('s'));
  });

  it.each([`${A} and`, `${A}, b`, `${A} )`, ''])('rejects %j, which is not exactly one condition, on patch.where', (text) => {
    expectRejected('s', text, 'patch.where');
    expectRejected(`s where ${B}`, text, 'patch.where');
  });
});

// ---------------------------------------------------------------------------
// Row 17: node edits
// ---------------------------------------------------------------------------

describe('node edits by the read paths (row 17)', () => {
  it('replaces the root', () => {
    expectWritten(`s where ${A} and ${B}`, { at: [], replace: C }, `s where ${C}`, tag('c'));
  });

  it('replaces the operand of a not', () => {
    expectWritten(`s where not ${A}`, { at: [0], replace: B }, `s where not ${B}`, { not: tag('b') });
    // The same in a relation predicate.
    expectWritten(`s -> q where not ${A}`, { at: [0], replace: B }, `s -> q where not ${B}`, { not: tag('b') });
  });

  it('replaces an operand of a flat list with a same-operator list, and the next path addresses the shifted operand', () => {
    const m = expectWritten(`s where ${A} and ${B} and ${C}`, { at: [1], replace: `${X} and ${Y}` }, `s where ${A} and ${X} and ${Y} and ${C}`, {
      and: [tag('a'), tag('x'), tag('y'), tag('c')],
    });
    patchWhere(m, { at: [3], replace: B });
    expect(m.serialize()).toEqual(at(`s where ${A} and ${X} and ${Y} and ${B}`));
  });

  it.each(['and', 'or'] as const)('removes the first, the middle and the last operand of an %s list with one connector', (o) => {
    const list = `s where ${A} ${o} ${B} ${o} ${C}`;
    expectWritten(list, { at: [0], remove: true }, `s where ${B} ${o} ${C}`, { [o]: [tag('b'), tag('c')] } as ViewWhereCondition);
    expectWritten(list, { at: [1], remove: true }, `s where ${A} ${o} ${C}`, { [o]: [tag('a'), tag('c')] } as ViewWhereCondition);
    expectWritten(list, { at: [2], remove: true }, `s where ${A} ${o} ${B}`, { [o]: [tag('a'), tag('b')] } as ViewWhereCondition);
  });

  it('adds with the same operator into the list, before and after', () => {
    expectWritten(`s where ${A} and ${B}`, { at: [0], add: X, operator: 'and', position: 'before' }, `s where ${X} and ${A} and ${B}`, {
      and: [tag('x'), tag('a'), tag('b')],
    });
    expectWritten(`s where ${A} and ${B}`, { at: [1], add: X, operator: 'and', position: 'after' }, `s where ${A} and ${B} and ${X}`, {
      and: [tag('a'), tag('b'), tag('x')],
    });
    // A comment between the operand and its connector stays with the operand.
    expectWritten(`s where ${A} /* c */ and ${B}`, { at: [0], add: X, operator: 'and', position: 'after' }, `s where ${A} /* c */ and ${X} and ${B}`, {
      and: [tag('a'), tag('x'), tag('b')],
    });
  });

  it('adds with another operator as a new group of two', () => {
    expectWritten(`s where ${A} and ${B}`, { at: [1], add: X, operator: 'or', position: 'after' }, `s where ${A} and (${B} or ${X})`, {
      and: [tag('a'), { or: [tag('b'), tag('x')] }],
    });
    expectWritten(`s where ${A}`, { at: [], add: X, operator: 'or', position: 'before' }, `s where ${X} or ${A}`, { or: [tag('x'), tag('a')] });
  });
});

// ---------------------------------------------------------------------------
// Row 18: written chains
// ---------------------------------------------------------------------------

describe('written chains, connectors and comments (row 18)', () => {
  it('removes an operand of an and chain inside an or', () => {
    const item = 's where metadata.a or metadata.b and metadata.c';
    const m = LikeC4Mutator.fromFiles(at(item));
    expect(readWhere(m)).toEqual({ or: [meta('a'), { and: [meta('b'), meta('c')] }] });
    expectWritten(item, { at: [1, 0], remove: true }, 's where metadata.a or metadata.c', { or: [meta('a'), meta('c')] });
    expectWritten(item, { at: [1, 1], remove: true }, 's where metadata.a or metadata.b', { or: [meta('a'), meta('b')] });
    // An and chain as the left operand of an or: its connector, not the or.
    expectWritten('s where metadata.a and metadata.b or metadata.c', { at: [0, 1], remove: true }, 's where metadata.a or metadata.c', {
      or: [meta('a'), meta('c')],
    });
  });

  it('takes the connector of the operand\'s own chain inside written parentheses', () => {
    const item = 's where (metadata.a and metadata.b) and metadata.c';
    expectWritten(item, { at: [1], remove: true }, 's where (metadata.a) and metadata.c', { and: [meta('a'), meta('c')] });
    expectWritten(item, { at: [0], remove: true }, 's where (metadata.b) and metadata.c', { and: [meta('b'), meta('c')] });
    // The operand after the written group takes the connector outside it.
    expectWritten(item, { at: [2], remove: true }, 's where (metadata.a and metadata.b)', { and: [meta('a'), meta('b')] });
  });

  it.each([
    ['a block comment', '/* to b */ '],
    ['a line comment', '// to b\n      '],
  ])('%s before a removed middle operand goes with it (review W2-C5)', (_, comment) => {
    expectWritten(`s where metadata.a and ${comment}metadata.b and metadata.c`, { at: [1], remove: true }, 's where metadata.a and metadata.c', {
      and: [meta('a'), meta('c')],
    });
  });

  it('a comment before a removed first operand goes with it (review W2-C5)', () => {
    expectWritten('s where /* to a */ metadata.a and metadata.b', { at: [0], remove: true }, 's where metadata.b', meta('b'));
    // A comment right against the operand goes too; one before `where` is not the operand's.
    expectWritten('s where /* to a */metadata.a and metadata.b', { at: [0], remove: true }, 's where metadata.b', meta('b'));
    expectWritten('s /* s */ where metadata.a and metadata.b', { at: [0], remove: true }, 's /* s */ where metadata.b', meta('b'));
    expectWritten('s where (/* to a */ metadata.a and metadata.b) and metadata.c', { at: [0], remove: true }, 's where (metadata.b) and metadata.c', {
      and: [meta('b'), meta('c')],
    });
  });

  it('takes a block comment before the removed connector with it', () => {
    expectWritten('s where (metadata.a /* to b */ and metadata.b) and metadata.c', { at: [1], remove: true }, 's where (metadata.a) and metadata.c', {
      and: [meta('a'), meta('c')],
    });
    // The same in a chain of three written without parentheses.
    expectWritten('s where metadata.a and metadata.b /* to b */ and metadata.c', { at: [1], remove: true }, 's where metadata.a and metadata.c', {
      and: [meta('a'), meta('c')],
    });
  });

  it('keeps a block comment before the surviving operand', () => {
    expectWritten('s where metadata.a and /* keep */ metadata.b', { at: [0], remove: true }, 's where /* keep */ metadata.b', meta('b'));
  });

  it('keeps a line comment before the surviving operand, which stays on its own line', () => {
    expectWritten('s where metadata.a and // keep\n      metadata.b', { at: [0], remove: true }, 's where // keep\n      metadata.b', meta('b'));
  });

  it('a line comment before the removed connector goes with it and does not swallow the next token', async () => {
    const m = expectWritten('s where metadata.a // note\n      and metadata.b, s', { at: [1], remove: true }, 's where metadata.a, s', meta('a'));
    expect(m.getView('v')?.rules?.[0]?.items?.map((i) => i.text)).toEqual(['q', 's where metadata.a', 's']);
    await expectValidLikeC4(m.serialize());
  });
});

// ---------------------------------------------------------------------------
// Row 19: parentheses
// ---------------------------------------------------------------------------

describe('parentheses only where US-3 needs them (row 19)', () => {
  it('a not that gets a following sibling', () => {
    expectWritten(`s where not ${A}`, { at: [], add: C, operator: 'and', position: 'after' }, `s where (not ${A}) and ${C}`, {
      and: [{ not: tag('a') }, tag('c')],
    });
    // A written not takes parentheses only when a connector follows it.
    const ab = `s where ${A} and ${B}`;
    expectWritten(ab, { at: [0], replace: `not ${X}` }, `s where (not ${X}) and ${B}`, { and: [{ not: tag('x') }, tag('b')] });
    expectWritten(ab, { at: [1], replace: `not ${X}` }, `s where ${A} and not ${X}`, { and: [tag('a'), { not: tag('x') }] });
    expectWritten(ab, { at: [0], add: `not ${X}`, operator: 'and', position: 'before' }, `s where (not ${X}) and ${A} and ${B}`, {
      and: [{ not: tag('x') }, tag('a'), tag('b')],
    });
    expectWritten(ab, { at: [1], add: `not ${X}`, operator: 'or', position: 'after' }, `s where ${A} and (${B} or not ${X})`, {
      and: [tag('a'), { or: [tag('b'), { not: tag('x') }] }],
    });
    expectWritten(`s where ${A}`, { at: [], add: `not ${X}`, operator: 'or', position: 'before' }, `s where (not ${X}) or ${A}`, {
      or: [{ not: tag('x') }, tag('a')],
    });
    expectWritten('s where (metadata.a) and metadata.c', { at: [0], add: 'not metadata.x', operator: 'and', position: 'after' }, 's where (metadata.a and not metadata.x) and metadata.c', {
      and: [meta('a'), { not: meta('x') }, meta('c')],
    });
    // A last-operand not that gets a following sibling; one that gets a sibling before it stays bare.
    expectWritten(`s where ${B} and not ${A}`, { at: [1], add: C, operator: 'and', position: 'after' }, `s where ${B} and (not ${A}) and ${C}`, {
      and: [tag('b'), { not: tag('a') }, tag('c')],
    });
    expectWritten(`s where ${B} and not ${A}`, { at: [1], add: X, operator: 'and', position: 'before' }, `s where ${B} and ${X} and not ${A}`, {
      and: [tag('b'), tag('x'), { not: tag('a') }],
    });
    // A not in its own written parentheses keeps them for itself; the sibling goes outside.
    expectWritten(`s where (not ${A}) and ${B}`, { at: [0], add: X, operator: 'and', position: 'after' }, `s where (not ${A}) and ${X} and ${B}`, {
      and: [{ not: tag('a') }, tag('x'), tag('b')],
    });
  });

  it('an or that becomes an operand of an and, inside written parentheses', () => {
    expectWritten(`s where (${A} and ${B}) and ${C}`, { at: [0], add: X, operator: 'or', position: 'after' }, `s where ((${A} or ${X}) and ${B}) and ${C}`, {
      and: [{ or: [tag('a'), tag('x')] }, tag('b'), tag('c')],
    });
    // A root or gets parentheses for a new and group unless they are written already.
    const tree: ViewWhereCondition = { and: [{ or: [tag('a'), tag('b')] }, tag('x')] };
    expectWritten(`s where (${A} or ${B})`, { at: [], add: X, operator: 'and', position: 'after' }, `s where (${A} or ${B}) and ${X}`, tree);
    expectWritten(`s where ${A} or ${B}`, { at: [], add: X, operator: 'and', position: 'after' }, `s where (${A} or ${B}) and ${X}`, tree);
  });

  it('a replacement or in an and place', () => {
    expectWritten(`s where ${A} and ${B}`, { at: [1], replace: `${X} or ${Y}` }, `s where ${A} and (${X} or ${Y})`, {
      and: [tag('a'), { or: [tag('x'), tag('y')] }],
    });
    // A replacement in written parentheses of its own takes none; one that only starts with a pair does.
    expectWritten(`s where ${A} and ${B}`, { at: [1], replace: `(${X} or ${Y})` }, `s where ${A} and (${X} or ${Y})`, {
      and: [tag('a'), { or: [tag('x'), tag('y')] }],
    });
    expectWritten(`s where ${A} and ${B}`, { at: [1], replace: `(${X}) or ${Y}` }, `s where ${A} and ((${X}) or ${Y})`, {
      and: [tag('a'), { or: [tag('x'), tag('y')] }],
    });
  });

  it('a replacement with the same or a tighter operator and an add with the same operator take none', () => {
    expectWritten(`s where ${A} or ${B}`, { at: [1], replace: `${X} and ${Y}` }, `s where ${A} or ${X} and ${Y}`, {
      or: [tag('a'), { and: [tag('x'), tag('y')] }],
    });
    expectWritten(`s where ${A} or ${B}`, { at: [1], replace: `${X} or ${Y}` }, `s where ${A} or ${X} or ${Y}`, { or: [tag('a'), tag('x'), tag('y')] });
    expectWritten(`s where ${A} or ${B}`, { at: [0], add: X, operator: 'or', position: 'after' }, `s where ${A} or ${X} or ${B}`, {
      or: [tag('a'), tag('x'), tag('b')],
    });
  });

  it('the only survivor keeps its parentheses and those of the group', () => {
    expectWritten(`s where (${A} or ${B}) and ${C}`, { at: [0, 1], remove: true }, `s where (${A}) and ${C}`, { and: [tag('a'), tag('c')] });
    // The survivor under a not reads as the not of it.
    expectWritten(`s where not (${A} or ${B})`, { at: [0, 1], remove: true }, `s where not (${A})`, { not: tag('a') });
  });

  it.each([
    ['or', 'after', '(metadata.a or metadata.x) and metadata.c', { and: [{ or: [meta('a'), meta('x')] }, meta('c')] }],
    ['or', 'before', '(metadata.x or metadata.a) and metadata.c', { and: [{ or: [meta('x'), meta('a')] }, meta('c')] }],
    ['and', 'after', '(metadata.a and metadata.x) and metadata.c', { and: [meta('a'), meta('x'), meta('c')] }],
  ] as const)('an operand in its own written parentheses gets an %s sibling %s inside them (review W2-C4)', (operator, position, after, tree) => {
    expectWritten('s where (metadata.a) and metadata.c', { at: [0], add: 'metadata.x', operator, position }, `s where ${after}`, tree as ViewWhereCondition);
  });

  it('an operand in written parentheses that gets a sibling has it written inside them', () => {
    expectWritten(`s where (${A} and ${B}) and ${C}`, { at: [1], add: X, operator: 'and', position: 'after' }, `s where (${A} and ${B} and ${X}) and ${C}`, {
      and: [tag('a'), tag('b'), tag('x'), tag('c')],
    });
    expectWritten(`s where ${C} and (${A} and ${B})`, { at: [1], add: X, operator: 'and', position: 'before' }, `s where ${C} and (${X} and ${A} and ${B})`, {
      and: [tag('c'), tag('x'), tag('a'), tag('b')],
    });
  });
});

// ---------------------------------------------------------------------------
// Row 20: leaf patches
// ---------------------------------------------------------------------------

describe('leaf patches (row 20)', () => {
  it.each([
    [{ operator: '!=' }, "s where metadata.k != 'v'", { field: 'metadata', key: 'k', operator: '!=', value: 'v' }],
    [{ value: 'w' }, "s where metadata.k = 'w'", { field: 'metadata', key: 'k', operator: '=', value: 'w' }],
    [{ operator: 'is', value: 'w' }, "s where metadata.k is 'w'", { field: 'metadata', key: 'k', operator: 'is', value: 'w' }],
    [{ operator: 'is not' }, "s where metadata.k is not 'v'", { field: 'metadata', key: 'k', operator: 'is not', value: 'v' }],
    [{ value: false }, 's where metadata.k = false', { field: 'metadata', key: 'k', operator: '=', value: 'false' }],
    [{ value: 'false' }, "s where metadata.k = 'false'", { field: 'metadata', key: 'k', operator: '=', value: 'false' }],
    [{ value: null }, 's where metadata.k', meta('k')],
    // A metadata value keeps a leading #.
    [{ value: '#w' }, "s where metadata.k = '#w'", { field: 'metadata', key: 'k', operator: '=', value: '#w' }],
  ] as const)('patches a metadata comparison with %j', (leaf, after, tree) => {
    expectWritten("s where metadata.k = 'v'", { at: [], ...leaf } as WherePatch, after, tree as ViewWhereCondition);
  });

  it.each([
    ["s where metadata.k == 'v'", "s where metadata.k == 'w'"],
    ["s where metadata.k !== 'v'", "s where metadata.k !== 'w'"],
  ])('a value-only patch keeps the written operator of %s', (item, after) => {
    const m = LikeC4Mutator.fromFiles(at(item));
    patchWhere(m, { at: [], value: 'w' });
    expect(m.serialize()).toEqual(at(after));
  });

  it('patches a tag leaf with each operator', () => {
    expectWritten(`s where ${A}`, { at: [], operator: 'is not' }, 's where tag is not #a', tag('a', 'is not'));
    expectWritten(`s where ${A}`, { at: [], value: 'b' }, `s where ${B}`, tag('b'));
    expectWritten('s where tag is not #a', { at: [], operator: 'is', value: 'c' }, `s where ${C}`, tag('c'));
    // One leading # of a tag name is the reference's own (formatTag).
    expectWritten(`s where ${A}`, { at: [], value: '#b' }, `s where ${B}`, tag('b'));
  });

  it('adds a comparison to a key-only metadata leaf with both fields', () => {
    expectWritten('s where metadata.k', { at: [], operator: '=', value: 'v' }, "s where metadata.k = 'v'", { field: 'metadata', key: 'k', operator: '=', value: 'v' });
    // value: null of a key-only leaf has no comparison to remove: nothing is written.
    const m = LikeC4Mutator.fromFiles(at('s where metadata.k'));
    expect(patchWhere(m, { at: [], value: null })).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual(at('s where metadata.k'));
  });

  it.each([
    ["s where metadata.k = 'v'", { operator: '=', value: null }, 'patch.where.operator'],
    ['s where metadata.k', { operator: '=' }, 'patch.where.value'],
    ['s where metadata.k', { value: 'v' }, 'patch.where.operator'],
    [`s where ${A}`, { value: null }, 'patch.where.value'],
    [`s where ${A}`, { operator: null }, 'patch.where.operator'],
    [`s where ${A}`, {}, 'patch.where'],
    ["s where metadata.k = 'v'", { operator: null }, 'patch.where.operator'],
  ] as const)('rejects %s with %j on %s', (item, leaf, field) => {
    expectRejected(item, { at: [], ...leaf } as WherePatch, field);
  });
});

// ---------------------------------------------------------------------------
// Row 21: rejections
// ---------------------------------------------------------------------------

describe('rejections of a node edit (row 21)', () => {
  it.each([
    ['removing the root', `s where ${A} and ${B}`, { at: [], remove: true }, 'patch.where.at'],
    ['removing the only operand of a not', `s where not ${A}`, { at: [0], remove: true }, 'patch.where.at'],
    ['a path that names no node', `s where ${A} and ${B}`, { at: [5], replace: C }, 'patch.where.at'],
    ['a path below a leaf', `s where ${A} and ${B}`, { at: [0, 0], replace: C }, 'patch.where.at'],
    ['a path two levels below a leaf', `s where ${A} and ${B}`, { at: [0, 0, 0], replace: C }, 'patch.where.at'],
    ['a leaf patch of a list', `s where ${A} and ${B}`, { at: [], value: 'c' }, 'patch.where.at'],
    ['a leaf patch of a not', `s where not ${A}`, { at: [], operator: 'is' }, 'patch.where.at'],
    ['a replace that is not one condition', `s where ${A} and ${B}`, { at: [0], replace: `${C} and` }, 'patch.where.replace'],
    ['an add that is not one condition', `s where ${A} and ${B}`, { at: [0], add: `${C},`, operator: 'and', position: 'after' }, 'patch.where.add'],
    ['an undeclared tag in a replace', `s where ${A} and ${B}`, { at: [0], replace: 'tag is #nope' }, 'patch.where.replace'],
    ['an undeclared kind in a replace', `s where ${A} and ${B}`, { at: [0], replace: 'kind is nokind' }, 'patch.where.replace'],
    ['an undeclared tag in an add', `s where ${A}`, { at: [], add: 'tag is #nope', operator: 'and', position: 'after' }, 'patch.where.add'],
    ['an undeclared tag in a value', `s where ${A}`, { at: [], value: 'nope' }, 'patch.where.value'],
    ['an undeclared kind in a value', 's where kind is service', { at: [], value: 'nokind' }, 'patch.where.value'],
    ['a boolean value of a kind leaf', 's where kind is service', { at: [], value: true }, 'patch.where.value'],
    ['a kind value that is not one name', 's where kind is service', { at: [], value: 'queue ' }, 'patch.where.value'],
    ['a source leaf in an element predicate', `s where ${A}`, { at: [], replace: 'source.tag is #a' }, 'patch.where.replace'],
    ['a target leaf added to an element predicate', `s where ${A}`, { at: [], add: 'target.kind is queue', operator: 'and', position: 'after' }, 'patch.where.add'],
  ] as const)('%s', (_, item, where, field) => {
    expectRejected(item, where as WherePatch, field);
  });
});

// ---------------------------------------------------------------------------
// Row 22: names written by a leaf value
// ---------------------------------------------------------------------------

describe('names written by a leaf value patch (row 22)', SLOW, () => {
  /** `item` patched at its root leaf to `value`: the mutator and the files it wrote. */
  function written(item: string, value: string, after: string): LikeC4Mutator {
    const m = LikeC4Mutator.fromFiles(at(item));
    patchWhere(m, { at: [], value });
    expect(m.serialize()).toEqual(at(after));
    return m;
  }

  /** LikeC4's linker binds the name written at the leaf of `text` to `target`. */
  async function expectLinked(m: LikeC4Mutator, leaf: string, target: string): Promise<void> {
    const text = m.serialize()['m.c4']!;
    const offset = text.indexOf(leaf) + leaf.length - target.length;
    const found = (await linkedKindReferences(m.serialize())).filter((r) => r.offset === offset || r.offset === offset - 1);
    expect(found.map((r) => [r.text.replace(/^#/, ''), r.target])).toEqual([[target, target]]);
  }

  function expectRemovalRejected(m: LikeC4Mutator, remove: () => unknown): void {
    const before = m.serialize();
    let error: unknown;
    try {
      remove();
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(ReferencedRemovalError);
    expect((error as ReferencedRemovalError).field).toBe('name');
    expect((error as ReferencedRemovalError).references.filter((r) => r.view === 'v')).toHaveLength(1);
    expect(m.serialize()).toEqual(before);
  }

  it('a tag: renameTag rewrites it, removeTag rejects', async () => {
    const m = written(`s where ${A}`, 'b', `s where ${B}`);
    await expectLinked(m, 'where tag is #b', 'b');
    expectRemovalRejected(m, () => m.removeTag('b'));
    m.renameTag('b', 'bb');
    expect(m.serialize()).toEqual({ 'm.c4': at('s where tag is #bb')['m.c4']!.replace('  tag b\n', '  tag bb\n') });
  });

  it('an element kind: renameKind rewrites it, removeKind rejects', async () => {
    const m = written('s where kind is service', 'queue', 's where kind is queue');
    await expectLinked(m, 'where kind is queue', 'queue');
    expectRemovalRejected(m, () => m.removeKind('element', 'queue'));
    m.renameKind('element', 'queue', 'topic');
    expect(m.serialize()).toEqual({
      'm.c4': at('s where kind is topic')['m.c4']!.replace('  element queue\n', '  element topic\n').replace('q = queue', 'q = topic'),
    });
  });

  it.each([
    ['a kind leaf', 's where kind is service', 's where kind is vm', 's where kind is box'],
    ['a source.kind leaf', 's -> q where source.kind is service', 's -> q where source.kind is vm', 's -> q where source.kind is box'],
    ['a target.kind leaf', 's -> q where target.kind is service', 's -> q where target.kind is vm', 's -> q where target.kind is box'],
  ])('a deployment node kind in %s: renameKind rewrites it, removeKind rejects', async (_, item, after, renamed) => {
    const m = written(item, 'vm', after);
    await expectLinked(m, `${after.slice(after.indexOf('where'))}`, 'vm');
    expectRemovalRejected(m, () => m.removeKind('deploymentNode', 'vm'));
    m.renameKind('deploymentNode', 'vm', 'box');
    expect(m.serialize()).toEqual({ 'm.c4': at(renamed)['m.c4']!.replace('  deploymentNode vm\n', '  deploymentNode box\n') });
  });

  it('a relationship kind in a relation kind leaf: renameKind rewrites it, removeKind rejects', async () => {
    const m = written('s -> q where kind is calls', 'sends', 's -> q where kind is sends');
    await expectLinked(m, 'where kind is sends', 'sends');
    expectRemovalRejected(m, () => m.removeKind('relationship', 'sends'));
    m.renameKind('relationship', 'sends', 'posts');
    expect(m.serialize()).toEqual({ 'm.c4': at('s -> q where kind is posts')['m.c4']!.replace('  relationship sends\n', '  relationship posts\n') });
  });
});

// ---------------------------------------------------------------------------
// Items the parser recovers without an operand (lc4m-61, rows 9–11)
// ---------------------------------------------------------------------------

describe('a where patch of an item recovered without an operand (lc4m-61)', () => {
  const HEAD = SOURCE.slice(0, SOURCE.indexOf('views {'));

  interface Container {
    name: string;
    /** The file whose first rule holds only `item`, the one damage of the file; the second rule is complete. */
    files: (item: string) => Files;
    /** Patches the first item of the rule `rule`. */
    patch: (m: LikeC4Mutator, rule: number, patch: RuleItemPatch) => unknown;
    rules: (m: LikeC4Mutator) => ViewRuleInfo[];
  }
  const body = (item: string): string => `    include ${item}\n    include s where ${A}, q\n`;
  const address = (index: number) => ({ index, item: { index: 0 } });
  const VIEW: Container = {
    name: 'a view',
    files: (item) => ({ 'm.c4': `${HEAD}views {\n  view v {\n${body(item)}  }\n}\n` }),
    patch: (m, rule, patch) => m.updateViewRuleItem('v', address(rule), patch),
    rules: (m) => m.getView('v')!.rules,
  };
  const PREDICATE_GROUP: Container = {
    name: 'a predicateGroup',
    files: (item) => ({ 'm.c4': `${HEAD}global {\n  predicateGroup g {\n${body(item)}  }\n}\n` }),
    patch: (m, rule, patch) => m.updateGlobalRuleItem('predicateGroup', 'g', address(rule), patch),
    rules: (m) => m.getGlobals().predicateGroups[0]!.predicates,
  };
  const DYNAMIC_GROUP: Container = {
    name: 'a dynamicPredicateGroup',
    files: (item) => ({ 'm.c4': `${HEAD}global {\n  dynamicPredicateGroup g {\n${body(item)}  }\n}\n` }),
    patch: (m, rule, patch) => m.updateGlobalRuleItem('dynamicPredicateGroup', 'g', address(rule), patch),
    rules: (m) => m.getGlobals().dynamicPredicateGroups[0]!.predicates,
  };

  function expectRefused(m: LikeC4Mutator, container: Container, patch: RuleItemPatch, field: string): void {
    const before = m.serialize();
    let error: unknown;
    try {
      container.patch(m, 0, patch);
    } catch (err) {
      error = err;
    }
    const label = JSON.stringify(patch);
    expect(error, label).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field, label).toBe(field);
    expect(m.serialize(), label).toEqual(before);
  }

  const INCOMPLETE = [
    '->',
    '-> ->',
    "-> with { title 'x' }",
    '-> where kind is calls',
    "-> -> where kind is calls with { title 'x' }",
    '* where not',
    "* where not with { title 'x' }",
    '* where not not',
    `* where (not) and ${A}`,
    `* where ((not) or ${A}) and ${B}`,
  ];
  const WHERE: WherePatch[] = [null, B, { at: [], replace: B }];
  // `s` completes the item in every container: a dynamic group would refuse a relation on `patch.expression`.
  const PATCHES: RuleItemPatch[] = WHERE.flatMap((where) => [{ where }, { expression: 's', where }]);

  it.each([VIEW, PREDICATE_GROUP, DYNAMIC_GROUP].flatMap((container) => INCOMPLETE.map((item) => ({ name: container.name, item, container }))))(
    'row 9: `$item` in $name is refused on patch.where; a complete item of the file is not',
    ({ item, container }) => {
      const m = LikeC4Mutator.fromFiles(container.files(item));
      const read = container.rules(m);
      expect(read.map((r) => r.items!.map((i) => i.text))).toEqual([[item], [`s where ${A}`, 'q']]);
      for (const patch of PATCHES) expectRefused(m, container, patch, 'patch.where');
      expect(container.patch(m, 1, { where: A })).toEqual({ changedFiles: [] });
      expect(m.serialize()).toEqual(container.files(item));
      expect(container.rules(m)).toEqual(read);
    },
  );

  it.each([VIEW, PREDICATE_GROUP])('row 10: the refusal keeps its place among the checks of `->` in $name', (container) => {
    const queue = { style: { shape: 'queue' } } as const;
    const cases: Array<[RuleItemPatch, string]> = [
      [{ where: { at: [-1], remove: true } }, 'patch.where.at'],
      [{ expression: '* where kind is service', where: null }, 'patch.expression'],
      [{ where: null, with: queue }, 'patch.with.style.shape'],
      [{ where: null, with: { navigateTo: 'other color red' } }, 'patch.with.navigateTo'],
      [{ expression: '*', where: null, with: queue }, 'patch.where'],
      [{ where: { at: [0], remove: true } }, 'patch.where'],
      [{ expression: 'missing', where: null }, 'patch.where'],
    ];
    const m = LikeC4Mutator.fromFiles(container.files('->'));
    for (const [patch, field] of cases) expectRefused(m, container, patch, field);
  });

  it.each(
    [VIEW, PREDICATE_GROUP].flatMap((container) =>
      ([
        ['->', { expression: '*' }, '*'],
        ['* where (', { where: null }, '*'],
        ['* where (', { where: B }, `* where ${B}`],
        [`* where not and ${A}`, { where: null }, '*'],
        [`* where not and ${A}`, { where: B }, `* where ${B}`],
        ['-> nope', { where: null }, '-> nope'],
        ['-> nope', { where: B }, `-> nope where ${B}`],
      ] satisfies Array<[string, RuleItemPatch, string]>).map(([item, patch, after]) => ({ name: container.name, container, item, patch, after })),
    ),
  )('row 11: $patch on `$item` in $name gives `$after`', ({ container, item, patch, after }) => {
    const m = LikeC4Mutator.fromFiles(container.files(item));
    expect(container.patch(m, 0, patch)).toEqual({ changedFiles: after === item ? [] : ['m.c4'] });
    expect(m.serialize()).toEqual(container.files(after));
  });
});
