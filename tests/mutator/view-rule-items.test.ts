/**
 * Item writes of `include` / `exclude` rules (lc4m-64 US-1, SC-001; rows
 * 1–6 of the lc4m-64 test matrix).
 *
 * The minimal list edit planner (`list-edits.ts`) on a compact list: the
 * rule keyword is written right before the first item's comment or the
 * first item itself.  Expected texts are written by hand from the list edit
 * rule of the plan: the changed part is the item, its own comments and one
 * comma, and the result is the same rule with the item gone or added — so
 * the keyword stays a keyword.
 */
import { AstUtils, type AstNode } from 'langium';
import { describe, expect, it } from 'vitest';
import { addListItemEdit, listLayout, removeListItemEdit, type ListLayout } from '../../src/mutator/list-edits.js';
import { applyEdits, type TextEdit } from '../../src/mutator/text-edit.js';
import { C4Parser } from '../../src/parser/parser.js';
import type { ViewAstNode } from '../../src/query/view-index.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import type { RuleItemPatch } from '../../src/mutator/rule-specs.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import type { ViewRuleInfo } from '../../src/query/types.js';
import { computedViews, expectValidLikeC4, type LinkedViewReference } from '../helpers/likec4-model.js';
import { expectValidViewWrite } from '../helpers/view-writes.js';

/** A document with one element view holding the rule `rule`. */
const documentWith = (rule: string): string => `views {\n  view v {\n    ${rule}\n  }\n}\n`;

/** The layout of the item list of the only rule of `source`. */
function layoutOf(source: string): ListLayout {
  const parsed = new C4Parser().parse(source);
  const list = AstUtils.streamAst(parsed.ast as AstNode).find(
    (node) => node.$type === 'Expressions' && node.$container?.$type !== 'Expressions',
  );
  if (!list) throw new Error('the document has no item list');
  return listLayout(list as unknown as ViewAstNode, parsed.fullText);
}

const applied = (source: string, edit: TextEdit): string => applyEdits(source, [edit]);

describe('list edits of a compact item list keep the rule keyword apart (C1)', () => {
  it('removing the first item after a comment that touches the keyword', () => {
    const source = documentWith('include/* own */a,b');
    expect(applied(source, removeListItemEdit(layoutOf(source), 0))).toBe(documentWith('include b'));
    // The next item's own comment stays and separates it from the keyword; the kept text has no token.
    const commented = documentWith('include/* own */a,/* to b */ b');
    expect(applied(commented, removeListItemEdit(layoutOf(commented), 0))).toBe(documentWith('include/* to b */ b'));
  });

  it('adding before the first item after a comment that touches the keyword', () => {
    const source = documentWith('include/* own */a,b');
    expect(applied(source, addListItemEdit(layoutOf(source), 'x', 0))).toBe(documentWith('include x, /* own */a,b'));
  });

  it('adding a named item before a wildcard that touches the keyword', () => {
    const source = documentWith('include*');
    expect(applied(source, addListItemEdit(layoutOf(source), 'x', 0))).toBe(documentWith('include x, *'));
    // A comment before the rule keyword is no comment of the first item: the item goes after the keyword.
    const keep = documentWith('/* keep */ include*');
    expect(applied(keep, addListItemEdit(layoutOf(keep), 'x', 0))).toBe(documentWith('/* keep */ include x, *'));
  });

  it('a list written with a space keeps its spacing (control)', () => {
    const source = documentWith('include /* own */ a, b');
    expect(applied(source, removeListItemEdit(layoutOf(source), 0))).toBe(documentWith('include b'));
    expect(applied(source, addListItemEdit(layoutOf(source), 'x', 0))).toBe(documentWith('include x, /* own */ a, b'));
  });
});

// ---------------------------------------------------------------------------
// Item writes through the mutator (rows 1–6)
// ---------------------------------------------------------------------------

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

/**
 * The model of row 1: every container of an item list, each slot `@NAME@`
 * holding a two-item rule.  `pgUser`, `pgxUser` and `dgUser` use the
 * global groups.
 */
const CONTAINERS = `specification {
  element service
  deploymentNode zone
  deploymentNode node
}
model {
  s = service
  q = service
  t = service
  s -> q
  q -> t
}
deployment {
  zone prod {
    n1 = node
    n2 = node
    n3 = node
  }
}
global {
  predicateGroup pg {
    @PG_INCLUDE@
  }
  predicateGroup pgx {
    include *
    @PG_EXCLUDE@
  }
  dynamicPredicateGroup dg {
    @DG_INCLUDE@
  }
}
views {
  view v {
    @V_INCLUDE@
    @V_EXCLUDE@
    group {
      group {
        @G_INCLUDE@
        @G_EXCLUDE@
      }
    }
  }
  view pgUser {
    global predicate pg
  }
  view pgxUser {
    global predicate pgx
  }
  dynamic view flow {
    s -> q
    @F_INCLUDE@
  }
  dynamic view dgUser {
    s -> q
    global predicate dg
  }
  deployment view dep {
    @D_INCLUDE@
    @D_EXCLUDE@
  }
}
`;

const ELEMENTS = { a: 's', b: 'q', x: 't' };
const NODES = { a: 'prod.n1', b: 'prod.n2', x: 'prod.n3' };

interface Container {
  name: string;
  slot: string;
  keyword: 'include' | 'exclude';
  names: { a: string; b: string; x: string };
  /** The addressed rule: of a view (with the view whose computed form is compared), or of a global group and its consumer view */
  at:
    | { view: string; rule: { index: number } | { path: number[] } }
    | { type: 'predicateGroup' | 'dynamicPredicateGroup'; group: string; index: number; consumer: string };
}

const CONTAINER_CASES: Container[] = [
  { name: 'element view include', slot: 'V_INCLUDE', keyword: 'include', names: ELEMENTS, at: { view: 'v', rule: { index: 0 } } },
  { name: 'element view exclude', slot: 'V_EXCLUDE', keyword: 'exclude', names: ELEMENTS, at: { view: 'v', rule: { index: 1 } } },
  { name: 'include of a group at depth 2', slot: 'G_INCLUDE', keyword: 'include', names: ELEMENTS, at: { view: 'v', rule: { path: [2, 0, 0] } } },
  { name: 'exclude of a group at depth 2', slot: 'G_EXCLUDE', keyword: 'exclude', names: ELEMENTS, at: { view: 'v', rule: { path: [2, 0, 1] } } },
  { name: 'dynamic view include', slot: 'F_INCLUDE', keyword: 'include', names: ELEMENTS, at: { view: 'flow', rule: { index: 0 } } },
  { name: 'deployment view include', slot: 'D_INCLUDE', keyword: 'include', names: NODES, at: { view: 'dep', rule: { index: 0 } } },
  { name: 'deployment view exclude', slot: 'D_EXCLUDE', keyword: 'exclude', names: NODES, at: { view: 'dep', rule: { index: 1 } } },
  { name: 'predicateGroup include', slot: 'PG_INCLUDE', keyword: 'include', names: ELEMENTS, at: { type: 'predicateGroup', group: 'pg', index: 0, consumer: 'pgUser' } },
  { name: 'predicateGroup exclude', slot: 'PG_EXCLUDE', keyword: 'exclude', names: ELEMENTS, at: { type: 'predicateGroup', group: 'pgx', index: 1, consumer: 'pgxUser' } },
  { name: 'dynamicPredicateGroup include', slot: 'DG_INCLUDE', keyword: 'include', names: ELEMENTS, at: { type: 'dynamicPredicateGroup', group: 'dg', index: 0, consumer: 'dgUser' } },
];

/** The default text of every slot: a two-item rule of its container. */
const SLOT_DEFAULTS: Record<string, string> = {
  V_INCLUDE: 'include s, q',
  V_EXCLUDE: 'exclude s, q',
  G_INCLUDE: 'include s, q',
  G_EXCLUDE: 'exclude s, q',
  F_INCLUDE: 'include s, q',
  D_INCLUDE: 'include prod.n1, prod.n2',
  D_EXCLUDE: 'exclude prod.n1, prod.n2',
  PG_INCLUDE: 'include s, q',
  PG_EXCLUDE: 'exclude s, q',
  DG_INCLUDE: 'include s, q',
};

/** The containers file with the slot of `c` reading `items` after its keyword. */
function containers(c: Container | undefined, items?: string): Files {
  let text = CONTAINERS;
  for (const [slot, rule] of Object.entries(SLOT_DEFAULTS)) {
    text = text.replace(`@${slot}@`, c && slot === c.slot ? `${c.keyword} ${items}` : rule);
  }
  return { 'm.c4': text };
}

function addTo(m: LikeC4Mutator, c: Container, item: string, before?: number): unknown {
  const opts = before === undefined ? {} : { before: { index: before } };
  return 'view' in c.at
    ? m.addViewRuleItem(c.at.view, c.at.rule as never, item, opts)
    : m.addGlobalRuleItem(c.at.type, c.at.group, { index: c.at.index }, item, opts);
}

function updateAt(m: LikeC4Mutator, c: Container, index: number, patch: RuleItemPatch): unknown {
  return 'view' in c.at
    ? m.updateViewRuleItem(c.at.view, { ...c.at.rule, item: { index } } as never, patch)
    : m.updateGlobalRuleItem(c.at.type, c.at.group, { index: c.at.index, item: { index } }, patch);
}

function removeAt(m: LikeC4Mutator, c: Container, index: number): unknown {
  return 'view' in c.at
    ? m.removeViewRuleItem(c.at.view, { ...c.at.rule, item: { index } } as never)
    : m.removeGlobalRuleItem(c.at.type, c.at.group, { index: c.at.index, item: { index } });
}

/** The items the read reports for the rule of `c`. */
function readItems(m: LikeC4Mutator, c: Container): string[] | undefined {
  if ('view' in c.at) {
    const { rule } = c.at;
    let rules = m.getView(c.at.view)?.rules;
    const path = 'path' in rule ? rule.path : [rule.index];
    let found: ViewRuleInfo | undefined;
    for (const [depth, index] of path.entries()) {
      found = rules?.[index];
      if (depth < path.length - 1) rules = found?.rules;
    }
    return found?.items?.map((i) => i.text);
  }
  const { type, group, index } = c.at;
  const globals = m.getGlobals();
  const definition = (type === 'predicateGroup' ? globals.predicateGroups : globals.dynamicPredicateGroups).find((g) => g.name === group);
  return definition?.predicates[index]?.items?.map((i) => i.text);
}

describe('item writes in every container (row 1)', SLOW, () => {
  describe.each(CONTAINER_CASES.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const { a, b, x } = c.names;
    const before = containers(c, `${a}, ${b}`);
    const view = 'view' in c.at ? c.at.view : c.at.consumer;
    const scope = 'view' in c.at ? c.at.view : null;
    const OPS: Array<{ op: string; write: (m: LikeC4Mutator) => unknown; items: string[]; removed?: string; inserted?: string }> = [
      { op: 'add at the end', write: (m) => addTo(m, c, x), items: [a, b, x], inserted: x },
      { op: 'add before the first', write: (m) => addTo(m, c, x, 0), items: [x, a, b], inserted: x },
      { op: 'replace', write: (m) => updateAt(m, c, 1, { expression: x }), items: [a, x], removed: b, inserted: x },
      { op: 'remove', write: (m) => removeAt(m, c, 0), items: [b], removed: a },
    ];

    it.each(OPS.map((o) => [o.op, o] as const))('%s', async (__, o) => {
      const m = LikeC4Mutator.fromFiles(before);
      expect(o.write(m)).toEqual({ changedFiles: ['m.c4'] });
      const hand = containers(c, o.items.join(', '));
      expect(m.serialize()).toEqual(hand);
      expect(readItems(m, c)).toEqual(o.items);
      const mine = (r: LinkedViewReference, text: string | undefined): boolean => r.view === scope && r.role === 'rule' && r.text === text;
      await expectValidViewWrite(m, before, { editedBefore: (r) => mine(r, o.removed), insertedAfter: (r) => mine(r, o.inserted) });
      const computed = (await computedViews(m.serialize()))[view];
      expect(computed).toEqual((await computedViews(hand))[view]);
      if (!('view' in c.at)) expect(computed).not.toEqual((await computedViews(before))[view]);
    });
  });

  it('a replaced expression that touches the rule keyword stays apart from it (review W2-C3)', () => {
    const file = (rule: string): Files => ({
      'm.c4': `specification {\n  element service\n}\nmodel {\n  s = service\n  q = service\n}\nviews {\n  view v {\n    ${rule}\n  }\n}\n`,
    });
    const m = LikeC4Mutator.fromFiles(file('include*'));
    expect(m.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, { expression: 's' })).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual(file('include s'));
    const both = LikeC4Mutator.fromFiles(file('include*'));
    both.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, { expression: 's', where: 'kind is service', with: { title: 'S' } });
    expect(both.serialize()).toEqual(file("include s where kind is service with { title 'S' }"));
    // A `where` that touches the replaced expression on its right stays apart from it.
    const where = LikeC4Mutator.fromFiles(file('include *where kind is service'));
    expect(where.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, { expression: 's' })).toEqual({ changedFiles: ['m.c4'] });
    expect(where.serialize()).toEqual(file('include s where kind is service'));
  });

  it('a replaced expression keeps the item where and with', () => {
    const c = CONTAINER_CASES[0]!;
    const m = LikeC4Mutator.fromFiles(containers(c, "s where kind is service with { title 'S' }, q"));
    updateAt(m, c, 0, { expression: 't' });
    expect(m.serialize()).toEqual(containers(c, "t where kind is service with { title 'S' }, q"));
    // Whitespace around the expression is not written.
    const spaced = LikeC4Mutator.fromFiles(containers(c, "s where kind is service with { title 'S' }, q"));
    updateAt(spaced, c, 0, { expression: ' t ' });
    expect(spaced.serialize()).toEqual(containers(c, "t where kind is service with { title 'S' }, q"));
  });

  it('a write into a nested group leaves the top-level rules as written', () => {
    const c = CONTAINER_CASES[2]!;
    const m = LikeC4Mutator.fromFiles(containers(c, 's, q'));
    removeAt(m, c, 0);
    expect(m.serialize()['m.c4']).toContain('    include s, q\n    exclude s, q\n    group {\n      group {\n        include q\n');
  });

  // US-1 sets no line layout for a new item: it is written with its comma before the first item, on its line.
  it('adding before the first item writes no leading or doubled comma, in one line and in many', () => {
    const c = CONTAINER_CASES[0]!;
    const m = LikeC4Mutator.fromFiles(containers(c, 's, q'));
    addTo(m, c, 't', 0);
    expect(m.serialize()).toEqual(containers(c, 't, s, q'));
    const multi = LikeC4Mutator.fromFiles(containers(c, '\n      s,\n      q'));
    addTo(multi, c, 't', 0);
    expect(multi.serialize()).toEqual(containers(c, '\n      t, s,\n      q'));
    // Whitespace around the item is not written.
    const spaced = LikeC4Mutator.fromFiles(containers(c, 's, q'));
    addTo(spaced, c, '  t  ', 0);
    expect(spaced.serialize()).toEqual(containers(c, 't, s, q'));
    // Before a middle item the separator copies the line break after the comma before it, not the one after the
    // authored trailing comma.
    const middle = LikeC4Mutator.fromFiles(containers(c, '\n      s,\n      q,'));
    addTo(middle, c, 't', 1);
    expect(middle.serialize()).toEqual(containers(c, '\n      s,\n      t,\n      q,'));
  });

  describe('an unnamed view is addressed by file and occurrence', () => {
    const UNNAMED = `model {
  s = service
  q = service
  t = service
}
views {
  view {
    include s, q
  }
  view {
    include s, q
  }
}
`;
    const SPEC = { 'spec.c4': 'specification {\n  element service\n}\n' };

    it('the second of two unnamed views is written; the first keeps its bytes', async () => {
      const before = { ...SPEC, 'x.c4': UNNAMED };
      const m = LikeC4Mutator.fromFiles(before);
      expect(m.addViewRuleItem({ file: 'x.c4', occurrence: 2 }, { index: 0 }, 't')).toEqual({ changedFiles: ['x.c4'] });
      const at = UNNAMED.lastIndexOf('include s, q');
      const hand = { ...SPEC, 'x.c4': `${UNNAMED.slice(0, at)}include s, q, t${UNNAMED.slice(at + 'include s, q'.length)}` };
      expect(m.serialize()).toEqual(hand);
      expect(await computedViews(m.serialize())).toEqual(await computedViews(hand));
      await expectValidViewWrite(m, before, { insertedAfter: (r) => r.text === 't' });
    });
  });
});

// ---------------------------------------------------------------------------
// Row 2: the list edit rule
// ---------------------------------------------------------------------------

describe('the list edit rule (row 2)', () => {
  const C = CONTAINER_CASES[0]!;
  /** `template` with a, b, c, x standing for s, q, t, t. */
  const sx = (template: string): string => template.replace(/\bx\b/g, 'X').replace(/\ba\b/g, 's').replace(/\bb\b/g, 'q').replace(/\bc\b/g, 't').replace(/\bX\b/g, 't');

  function expectList(items: string, write: (m: LikeC4Mutator) => unknown, after: string, read?: string[]): void {
    const m = LikeC4Mutator.fromFiles(containers(C, sx(items)));
    write(m);
    expect(m.serialize()).toEqual(containers(C, sx(after)));
    if (read) expect(readItems(m, C)).toEqual(read);
  }

  describe.each([
    ['one line', 'a, b, c', ', '],
    ['one item a line', '\n      a,\n      b,\n      c', ',\n      '],
  ])('%s', (_, items, separator) => {
    const join = (...xs: string[]): string => (items.startsWith('\n') ? `\n      ${xs.join(separator)}` : xs.join(separator));

    it('removes the first, the middle and the last item', () => {
      expectList(items, (m) => removeAt(m, C, 0), join('b', 'c'), ['q', 't']);
      expectList(items, (m) => removeAt(m, C, 1), join('a', 'c'), ['s', 't']);
      expectList(items, (m) => removeAt(m, C, 2), join('a', 'b'), ['s', 'q']);
    });

    it('replaces the middle item', () => {
      expectList(items, (m) => updateAt(m, C, 1, { expression: 'element.kind = service' }), join('a', 'element.kind = service', 'c'));
    });
  });

  it('a comment before a surviving item stays when the item before it goes', () => {
    expectList('a, b, /* to c */ c', (m) => removeAt(m, C, 1), 'a, /* to c */ c', ['s', 't']);
    expectList('\n      a,\n      b,\n      // to c\n      c', (m) => removeAt(m, C, 1), '\n      a,\n      // to c\n      c', ['s', 't']);
  });

  it('the comment of the removed item goes with it', () => {
    expectList('a, /* to b */ b, c', (m) => removeAt(m, C, 1), 'a, c', ['s', 't']);
    expectList('\n      a,\n      // to b\n      b,\n      c', (m) => removeAt(m, C, 1), '\n      a,\n      c', ['s', 't']);
  });

  it('an authored trailing comma stays', () => {
    expectList('a, b,', (m) => removeAt(m, C, 1), 'a,', ['s']);
    expectList('a, b,', (m) => addTo(m, C, 't'), 'a, b, x,', ['s', 'q', 't']);
    expectList('a, b,', (m) => updateAt(m, C, 1, { expression: 't' }), 'a, x,', ['s', 't']);
  });

  it('inner empty positions stay', () => {
    expectList('a,, b, c', (m) => removeAt(m, C, 2), 'a,, b', ['s', 'q']);
    expectList('a,, b, c', (m) => updateAt(m, C, 2, { expression: 'element.kind = service' }), 'a,, b, element.kind = service');
    expectList('a,, b, c', (m) => removeAt(m, C, 1), 'a,, c', ['s', 't']);
  });

  it('an empty position at a boundary goes with the boundary item', () => {
    expectList('a,, b', (m) => removeAt(m, C, 0), 'b', ['q']);
    expectList('a,, b', (m) => removeAt(m, C, 1), 'a', ['s']);
    expectList('a,, b,', (m) => removeAt(m, C, 1), 'a,', ['s']);
  });
});

// ---------------------------------------------------------------------------
// Row 3: the end of a line comment
// ---------------------------------------------------------------------------

describe('the end of a line comment in an item list (row 3)', () => {
  const C = CONTAINER_CASES[0]!;

  async function expectSound(m: LikeC4Mutator, items: string[]): Promise<void> {
    const text = m.serialize();
    await expectValidLikeC4(text);
    expect(m.getView('v')?.rules?.map((r) => r.kind)).toEqual(['include', 'exclude', 'group']);
    expect(readItems(m, C)).toEqual(items);
    expect(text['m.c4']).toContain('// to a\n');
  }

  it('removing the item on the line after a comment keeps the line break', async () => {
    const m = LikeC4Mutator.fromFiles(containers(C, 's // to a\n      , q'));
    removeAt(m, C, 1);
    expect(m.serialize()).toEqual(containers(C, 's // to a\n      '));
    await expectSound(m, ['s']);
  });

  it('adding after a comment and a comma on the next line writes a token, not comment text', async () => {
    const m = LikeC4Mutator.fromFiles(containers(C, 's // to a\n      ,'));
    addTo(m, C, 't');
    expect(m.serialize()['m.c4']).not.toContain('// to a t');
    await expectSound(m, ['s', 't']);
  });

  it('removing the last item after a kept comment leaves the next rule a rule', async () => {
    // `// to a` lies between `s` and the comma after it: it belongs to `s` (US-1).
    const m = LikeC4Mutator.fromFiles(containers(C, 's // to a\n      ,\n      q'));
    removeAt(m, C, 1);
    await expectSound(m, ['s']);
  });
  // An item or an expression that holds a line comment is not one item: it is rejected on its field before any edit,
  // so no written comment can take the separator or the next item into it (review W2-R1b).
  const PG = CONTAINER_CASES.find((c) => c.slot === 'PG_INCLUDE')!;
  it.each([
    ['an add before the first item', C, 'item', (m: LikeC4Mutator, text: string) => addTo(m, C, text, 0)],
    ['an add at the end', C, 'item', (m: LikeC4Mutator, text: string) => addTo(m, C, text)],
    ['a replace of the first item', C, 'patch.expression', (m: LikeC4Mutator, text: string) => updateAt(m, C, 0, { expression: text })],
    ['a global add before the first item', PG, 'item', (m: LikeC4Mutator, text: string) => addTo(m, PG, text, 0)],
    ['a global replace of the first item', PG, 'patch.expression', (m: LikeC4Mutator, text: string) => updateAt(m, PG, 0, { expression: text })],
  ] as const)('%s by a text that ends in a line comment is rejected, nothing written', (_, c, field, write) => {
    for (const text of ['t // note', 't // note\n', 't // s, q']) {
      const m = LikeC4Mutator.fromFiles(containers(c, 's, q'));
      expectRejectedOn(m, field, () => write(m, text));
      expect(m.serialize()).toEqual(containers(c, 's, q'));
      expect(readItems(m, c)).toEqual(['s', 'q']);
    }
  });
});

// ---------------------------------------------------------------------------
// Row 4: addresses
// ---------------------------------------------------------------------------

/** `write` is rejected on `field`; the files and the reads are as before. */
function expectRejectedOn(m: LikeC4Mutator, field: string, write: () => unknown): void {
  const before = m.serialize();
  const views = JSON.stringify(m.listViews());
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field, (error as InvalidWriteError).detail).toBe(field);
  expect(m.serialize()).toEqual(before);
  expect(JSON.stringify(m.listViews())).toBe(views);
}

describe('addresses (row 4)', () => {
  const V = CONTAINER_CASES[0]!;

  it('an item index counts neither empty positions nor a trailing comma', () => {
    const m = LikeC4Mutator.fromFiles(containers(V, 's,, q,'));
    updateAt(m, V, 1, { expression: 't' });
    expect(m.serialize()).toEqual(containers(V, 's,, t,'));
  });

  it('two items of the same text are told apart by the index alone', () => {
    const m = LikeC4Mutator.fromFiles(containers(V, 's, q, s'));
    m.removeViewRuleItem('v', { index: 0, item: { index: 2, text: 's' } });
    expect(m.serialize()).toEqual(containers(V, 's, q'));
    const first = LikeC4Mutator.fromFiles(containers(V, 's, q, s'));
    first.removeViewRuleItem('v', { index: 0, item: { index: 0, text: 's' } });
    expect(first.serialize()).toEqual(containers(V, 'q, s'));
  });

  it.each([
    ['an item index equal to the count', (m: LikeC4Mutator) => m.removeViewRuleItem('v', { index: 0, item: { index: 2 } }), 'address.item.index'],
    ['a stale item text', (m: LikeC4Mutator) => m.removeViewRuleItem('v', { index: 0, item: { index: 0, text: 'q' } }), 'address.item.text'],
    ['a before index out of range', (m: LikeC4Mutator) => m.addViewRuleItem('v', { index: 0 }, 't', { before: { index: 5 } }), 'before.index'],
    ['a stale before text', (m: LikeC4Mutator) => m.addViewRuleItem('v', { index: 0 }, 't', { before: { index: 0, text: 'q' } }), 'before.text'],
    ['a view rule index, add', (m: LikeC4Mutator) => m.addViewRuleItem('v', { index: 9 }, 't'), 'rule.index'],
    ['a view rule path, add', (m: LikeC4Mutator) => m.addViewRuleItem('v', { path: [2, 5] }, 't'), 'rule.path'],
    ['a view rule text, add', (m: LikeC4Mutator) => m.addViewRuleItem('v', { index: 0, text: 'include t' }, 't'), 'rule.text'],
    ['a view rule index, update', (m: LikeC4Mutator) => m.updateViewRuleItem('v', { index: 9, item: { index: 0 } }, { expression: 't' }), 'address.index'],
    ['a view rule path, update', (m: LikeC4Mutator) => m.updateViewRuleItem('v', { path: [2, 5], item: { index: 0 } }, { expression: 't' }), 'address.path'],
    ['a view rule text, update', (m: LikeC4Mutator) => m.updateViewRuleItem('v', { index: 0, text: 'include t', item: { index: 0 } }, { expression: 't' }), 'address.text'],
    ['a view rule index, remove', (m: LikeC4Mutator) => m.removeViewRuleItem('v', { index: 9, item: { index: 0 } }), 'address.index'],
    ['a view rule path, remove', (m: LikeC4Mutator) => m.removeViewRuleItem('v', { path: [2, 5], item: { index: 0 } }), 'address.path'],
    ['a view rule text, remove', (m: LikeC4Mutator) => m.removeViewRuleItem('v', { index: 0, text: 'include t', item: { index: 0 } }), 'address.text'],
    ['a global rule index, add', (m: LikeC4Mutator) => m.addGlobalRuleItem('predicateGroup', 'pg', { index: 9 }, 't'), 'rule.index'],
    ['a global rule text, add', (m: LikeC4Mutator) => m.addGlobalRuleItem('predicateGroup', 'pg', { index: 0, text: 'include t' }, 't'), 'rule.text'],
    ['a global rule index, update', (m: LikeC4Mutator) => m.updateGlobalRuleItem('predicateGroup', 'pg', { index: 9, item: { index: 0 } }, { expression: 't' }), 'address.index'],
    ['a global rule text, update', (m: LikeC4Mutator) => m.updateGlobalRuleItem('predicateGroup', 'pg', { index: 0, text: 'include t', item: { index: 0 } }, { expression: 't' }), 'address.text'],
    ['a global rule index, remove', (m: LikeC4Mutator) => m.removeGlobalRuleItem('predicateGroup', 'pg', { index: 9, item: { index: 0 } }), 'address.index'],
    ['a global rule text, remove', (m: LikeC4Mutator) => m.removeGlobalRuleItem('predicateGroup', 'pg', { index: 0, text: 'include t', item: { index: 0 } }), 'address.text'],
    // A value that is not an object is rejected on its own field.
    ['an address that is null', (m: LikeC4Mutator) => m.removeViewRuleItem('v', null as never), 'address'],
    ['an item address that is a number', (m: LikeC4Mutator) => m.removeViewRuleItem('v', { index: 0, item: 5 } as never), 'address.item'],
    ['a rule address that is a number', (m: LikeC4Mutator) => m.addViewRuleItem('v', 5 as never, 't'), 'rule'],
    ['a patch that is null', (m: LikeC4Mutator) => m.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, null as never), 'patch'],
    ['a with patch that is a string', (m: LikeC4Mutator) => m.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, { with: 'x' } as never), 'patch.with'],
    // A missing item address.
    ['an address without its item', (m: LikeC4Mutator) => m.removeViewRuleItem('v', { index: 0 } as never), 'address.item'],
    // A value JSON cannot write is still an input error.
    ['an item that is a symbol', (m: LikeC4Mutator) => m.addViewRuleItem('v', { index: 0 }, Symbol('s') as never), 'item'],
    // The input form is checked before the view or the definition is selected.
    ['an item index that is not an integer, before the view', (m: LikeC4Mutator) => m.removeViewRuleItem('nope', { index: 0, item: { index: 1.5 } }), 'address.item.index'],
    ['an item text that is not a string, before the view', (m: LikeC4Mutator) => m.removeViewRuleItem('nope', { index: 0, item: { index: 0, text: 1 } } as never), 'address.item.text'],
    ['a rule text that is not a string, before the view', (m: LikeC4Mutator) => m.addViewRuleItem('nope', { index: 0, text: 1 } as never, 't'), 'rule.text'],
    ['a global rule address without its index, before the definition', (m: LikeC4Mutator) => m.removeGlobalRuleItem('predicateGroup', 'nope', { item: { index: 0 } } as never), 'address.index'],
    ['a global rule text that is not a string, before the definition', (m: LikeC4Mutator) => m.removeGlobalRuleItem('predicateGroup', 'nope', { index: 0, text: 1, item: { index: 0 } } as never), 'address.text'],
    ['an item that is not a string, before the view', (m: LikeC4Mutator) => m.addViewRuleItem('nope', { index: 0 }, 1 as never), 'item'],
    ['an expression that is not a string, before the view', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { expression: 1 } as never), 'patch.expression'],
    ['a where path that is not a list, before the view', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { where: { at: 0, remove: true } } as never), 'patch.where.at'],
    ['a where remove with an unknown key, before the view', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { where: { at: [0], remove: true, foo: 1 } } as never), 'patch.where'],
    ['a where remove that is not true, before the view', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { where: { at: [0], remove: false } } as never), 'patch.where'],
    ['a where leaf patch without operator and value, before the view', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { where: { at: [0] } }), 'patch.where'],
    ['a where leaf operator out of its form, before the view', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { where: { at: [0], operator: 'xor' } } as never), 'patch.where.operator'],
    ['a where leaf operator null is a well-formed input: the view decides', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { where: { at: [0], operator: null } }), 'id'],
    ['a with title that is not a text, before the view', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { with: { title: 1 } } as never), 'patch.with.title'],
    ['a with navigateTo that is not a string, before the view', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { with: { navigateTo: 1 } } as never), 'patch.with.navigateTo'],
    ['a with multiple that is not a boolean, before the view', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { with: { multiple: 'x' } } as never), 'patch.with.multiple'],
    ['a with style of undefined fields only, before the view', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { with: { style: { color: undefined } } }), 'patch.with.style'],
    ['a with style color that is not a string, before the view', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { with: { style: { color: 1 } } } as never), 'patch.with.style.color'],
    ['a with style multiple that is not a boolean, before the view', (m: LikeC4Mutator) => m.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { with: { style: { multiple: 'x' } } } as never), 'patch.with.style.multiple'],
  ] as const)('%s', (_, write, field) => {
    const m = LikeC4Mutator.fromFiles(containers(undefined));
    expectRejectedOn(m, field, () => write(m));
  });

  it('a global group defined twice is rejected on name', () => {
    const m = LikeC4Mutator.fromFiles({ ...containers(undefined), 'b.c4': 'global {\n  predicateGroup pg {\n    include q\n  }\n}\n' });
    expectRejectedOn(m, 'name', () => m.addGlobalRuleItem('predicateGroup', 'pg', { index: 0 }, 't'));
  });

  describe('an unnamed view selector', () => {
    const files = { 'spec.c4': 'specification {\n  element service\n}\n', 'x.c4': 'model {\n  s = service\n}\nviews {\n  view {\n    include s\n  }\n  view {\n    include s\n  }\n}\n' };

    it.each([
      ['an occurrence past the views of the file', { file: 'x.c4', occurrence: 3 }, 'id.occurrence'],
      ['an unknown file', { file: 'nope.c4', occurrence: 1 }, 'id.file'],
      ['a file of the wrong type', { file: 1, occurrence: 1 }, 'id.file'],
    ] as const)('%s', (_, id, field) => {
      const m = LikeC4Mutator.fromFiles(files);
      expectRejectedOn(m, field, () => m.addViewRuleItem(id as never, { index: 0 }, 's'));
    });
  });
});

// ---------------------------------------------------------------------------
// Row 5: rejections
// ---------------------------------------------------------------------------

describe('rejections (row 5)', () => {
  const RULES = `specification {
  element service
}
model {
  s = service
  q = service
}
global {
  predicateGroup pg {
    include s
  }
  styleGroup sg {
    style * {
      color red
    }
  }
  style st * {
    color red
  }
}
views {
  view v {
    include s
    style s {
      color red
    }
    group {
      include q
    }
    rank same {
      s, q
    }
    global predicate pg
    autoLayout TopBottom
  }
}
`;
  const fresh = (): LikeC4Mutator => LikeC4Mutator.fromFiles({ 'm.c4': RULES });

  it('the only item cannot be removed; the rule stays', () => {
    const m = fresh();
    expectRejectedOn(m, 'address.item', () => m.removeViewRuleItem('v', { index: 0, item: { index: 0 } }));
    const g = fresh();
    expectRejectedOn(g, 'address.item', () => g.removeGlobalRuleItem('predicateGroup', 'pg', { index: 0, item: { index: 0 } }));
  });

  describe.each([
    ['style', 1],
    ['group', 2],
    ['rank', 3],
    ['globalPredicate', 4],
    ['autoLayout', 5],
  ] as const)('a %s rule holds no items', (_, index) => {
    it('add is rejected on rule', () => {
      const m = fresh();
      expectRejectedOn(m, 'rule', () => m.addViewRuleItem('v', { index }, 'q'));
    });

    it('update and remove are rejected on address', () => {
      const m = fresh();
      expectRejectedOn(m, 'address', () => m.updateViewRuleItem('v', { index, item: { index: 0 } }, { expression: 'q' }));
      expectRejectedOn(m, 'address', () => m.removeViewRuleItem('v', { index, item: { index: 0 } }));
    });
  });

  it.each([
    ['style', 'st'],
    ['styleGroup', 'sg'],
  ])('a global %s is rejected on type', (type, name) => {
    const m = fresh();
    expectRejectedOn(m, 'type', () => m.addGlobalRuleItem(type as never, name, { index: 0 }, 'q'));
    expectRejectedOn(m, 'type', () => m.removeGlobalRuleItem(type as never, name, { index: 0, item: { index: 0 } }));
  });

  it('an empty patch is rejected on patch', () => {
    const m = fresh();
    expectRejectedOn(m, 'patch', () => m.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, {}));
  });

  it.each(['s, q', 's }', "s with { title 'x' } q", ''])('an item text %j that is not one item is rejected on item', (item) => {
    const m = fresh();
    expectRejectedOn(m, 'item', () => m.addViewRuleItem('v', { index: 0 }, item));
  });

  it.each(['s, q', 's where kind is service', "s with { title 'x' }", 's }', ''])('an expression %j is rejected on patch.expression', (expression) => {
    const m = fresh();
    expectRejectedOn(m, 'patch.expression', () => m.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, { expression }));
  });
});

// ---------------------------------------------------------------------------
// Row 6: bytes outside the change
// ---------------------------------------------------------------------------

describe('bytes outside the change (row 6)', () => {
  const LITERALS = `specification {
  element service
}
model {
  s = service
  q = service
  t = service
}
views {
  view v {
    group 'first
line' {
      group 'second
line' {
        include s
      }
    }
    include s, q with { notes '''
        n1
        n2
      ''' }
    style s {
      notation 'a
b'
    }
  }
}
`;
  const RULE = 'include s, q';
  /** Each write with the field it is refused on in a file that would not parse after it. */
  const OPS: Array<[string, (m: LikeC4Mutator) => unknown, (text: string) => string, string]> = [
    ['add', (m) => m.addViewRuleItem('v', { index: 1 }, 't'), (text) => text.replace("      ''' }\n", "      ''' }, t\n"), 'item'],
    ['replace', (m) => m.updateViewRuleItem('v', { index: 1, item: { index: 0 } }, { expression: 't' }), (text) => text.replace(RULE, 'include t, q'), 'patch.expression'],
    ['remove', (m) => m.removeViewRuleItem('v', { index: 1, item: { index: 0 } }), (text) => text.replace(RULE, 'include q'), 'address'],
    // The field of a refused where-only and with-only patch
    ['where', (m) => m.updateViewRuleItem('v', { index: 1, item: { index: 0 } }, { where: 'kind is service' }), (text) => text.replace(RULE, 'include s where kind is service, q'), 'patch.where'],
    ['with', (m) => m.updateViewRuleItem('v', { index: 1, item: { index: 0 } }, { with: { title: 'T' } }), (text) => text.replace(RULE, "include s with { title 'T' }, q"), 'patch.with'],
  ];
  const FORMS: Array<[string, (text: string) => string]> = [
    ['LF', (text) => text],
    ['CRLF', (text) => text.replaceAll('\n', '\r\n')],
    ['BOM', (text) => `﻿${text}`],
    ['BOM and CRLF', (text) => `﻿${text.replaceAll('\n', '\r\n')}`],
  ];

  it('a where whose bytes are the same after the CRLF line endings changes nothing (review W2-W2)', () => {
    const crlf = LITERALS.replace(RULE, 'include s where metadata.a\n      and metadata.b, q').replaceAll('\n', '\r\n');
    const m = LikeC4Mutator.fromFiles({ 'm.c4': crlf });
    expect(m.updateViewRuleItem('v', { index: 1, item: { index: 0 } }, { where: 'metadata.a\n      and metadata.b' })).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual({ 'm.c4': crlf });
  });

  describe.each(FORMS)('%s', (_, form) => {
    it.each(OPS)('%s keeps line endings, the BOM and the multi-line literals of other rules', (__, write, change, field) => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': form(LITERALS) });
      expect(write(m)).toEqual({ changedFiles: ['m.c4'] });
      expect(m.serialize()).toEqual({ 'm.c4': form(change(LITERALS)) });
      // A stray `}` at the end: the edited file would not parse, so the write is refused on the input that writes the text.
      const broken = LikeC4Mutator.fromFiles({ 'm.c4': form(`${LITERALS}}\n`) });
      expectRejectedOn(broken, field, () => write(broken));
    });

    it('a no-op changes nothing', () => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': form(LITERALS) });
      expect(m.updateViewRuleItem('v', { index: 1, item: { index: 0 } }, { expression: 's' })).toEqual({ changedFiles: [] });
      expect(m.serialize()).toEqual({ 'm.c4': form(LITERALS) });
      // Nothing is written, so a file that does not parse refuses nothing: the same expression, the same condition.
      const broken = { 'm.c4': form(`${LITERALS.replace(RULE, 'include s where kind is service, q')}}\n`) };
      const same = LikeC4Mutator.fromFiles(broken);
      expect(same.updateViewRuleItem('v', { index: 1, item: { index: 0 } }, { expression: 's' })).toEqual({ changedFiles: [] });
      expect(same.updateViewRuleItem('v', { index: 1, item: { index: 0 } }, { where: 'kind is service' })).toEqual({ changedFiles: [] });
      expect(same.serialize()).toEqual(broken);
    });
  });
});
