/**
 * Checks of an item write of an `include` / `exclude` rule (lc4m-64 US-2,
 * US-3, SC-002; rows 7–11 of the lc4m-64 test matrix).
 *
 * `checkRuleItemAt` on a patch that turns an element expression into a
 * relation expression: a `kind is …` leaf would then name a relationship
 * kind.  A leaf whose value the same patch rewrites names the new kind and
 * is accepted (US-2 «Context of an item's parts», US-3 leaf `value`); a
 * leaf the patch keeps — its operator rewritten or not — names the old
 * element kind and is rejected on `patch.expression`.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import type { RuleItemPatch } from '../../src/mutator/rule-specs.js';
import { computedViews } from '../helpers/likec4-model.js';
import { checkRuleItemAt, InvalidWriteError, type WrittenRange } from '../../src/mutator/write-checks.js';
import { C4Parser } from '../../src/parser/parser.js';
import { DeploymentIndex } from '../../src/query/deployment-index.js';
import { ViewIndex } from '../../src/query/view-index.js';
import { ViewReferenceResolver } from '../../src/query/view-resolver.js';
import { WorkspaceIndex } from '../../src/query/workspace-index.js';

type Files = Record<string, string>;

const SOURCE = `specification {
  element service
  relationship calls
}
model {
  a = service
  b = service
  a -[calls]-> b
}
`;

function checkPatch(before: string, text: string, written: WrittenRange[]): void {
  const documents = [{ file: 'a.c4', ast: new C4Parser().parse(SOURCE).ast }];
  const workspace = new WorkspaceIndex(documents);
  const resolver = new ViewReferenceResolver(workspace, new DeploymentIndex(documents), new ViewIndex(documents));
  checkRuleItemAt(
    { kind: 'include', text, place: { type: 'element', document: 0 }, resolver, workspace },
    written,
    { before, writesWith: false, writesIcon: false },
    { patch: 'patch' },
  );
}

/** The range of `part` in `text`, written to `field`. */
function range(text: string, part: string, field: string): WrittenRange {
  const offset = text.indexOf(part);
  return { offset, end: offset + part.length, field };
}

describe('a kind leaf across an expression class change (C2)', () => {
  it('accepts the leaf value the same patch rewrites', () => {
    const text = 'a -> b where kind is calls';
    expect(() =>
      checkPatch('a where kind is service', text, [range(text, 'a -> b', 'patch.expression'), range(text, 'calls', 'patch.where.value')]),
    ).not.toThrow();
  });

  it('rejects a kept leaf whose operator alone is rewritten, on patch.expression', () => {
    const text = 'a -> b where kind is not service';
    let error: unknown;
    try {
      checkPatch('a where kind is service', text, [range(text, 'a -> b', 'patch.expression'), range(text, 'is not', 'patch.where.operator')]);
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('patch.expression');
  });
});

// ---------------------------------------------------------------------------
// Item writes through the mutator (rows 7–11)
// ---------------------------------------------------------------------------

/**
 * The model of rows 7–9: an element view with an include, an exclude, a
 * nested group and a global predicate reference; a dynamic view; a
 * deployment view; a predicate group a view uses, one no view uses, and a
 * dynamic predicate group.
 */
const PLACES = `specification {
  element system
  element service
  deploymentNode zone
  deploymentNode vm
  relationship calls
  tag hot
  color brand #ff0000
}
model {
  app = system {
    api = service
    db = service
  }
  other = system
  app.api -[calls]-> app.db
}
deployment {
  zone prod {
    vm host {
      inst = instanceOf app
    }
  }
}
global {
  predicateGroup pg {
    include app.api
  }
  predicateGroup lone {
    include app.api
  }
  dynamicPredicateGroup dg {
    include app.api
  }
}
views {
  view main {
    include app.api
    exclude other
    group {
      include app.api
    }
    global predicate pg
  }
  dynamic view flow {
    app.api -> app.db
    include app.api
  }
  view nav {
    include app
  }
  deployment view dep {
    include prod
    exclude prod.host
  }
}
`;

/** A predicate rule: of a view, at its address, or the first rule of a global group. */
type Place =
  | { view: string; rule: { index?: number; path?: number[] }; line: string }
  | { type: 'predicateGroup' | 'dynamicPredicateGroup'; name: string; line: string };

const MAIN: Place = { view: 'main', rule: { index: 0 }, line: '  view main {\n    include app.api\n' };
const MAIN_EXCLUDE: Place = { view: 'main', rule: { index: 1 }, line: '    include app.api\n    exclude other\n' };
const GROUP: Place = { view: 'main', rule: { path: [2, 0] }, line: '    group {\n      include app.api\n' };
const FLOW: Place = { view: 'flow', rule: { index: 0 }, line: '    app.api -> app.db\n    include app.api\n' };
const DEP: Place = { view: 'dep', rule: { index: 0 }, line: '  deployment view dep {\n    include prod\n' };
const DEP_EXCLUDE: Place = { view: 'dep', rule: { index: 1 }, line: '    include prod\n    exclude prod.host\n' };
const PG: Place = { type: 'predicateGroup', name: 'pg', line: '  predicateGroup pg {\n    include app.api\n' };
const LONE: Place = { type: 'predicateGroup', name: 'lone', line: '  predicateGroup lone {\n    include app.api\n' };
const DG: Place = { type: 'dynamicPredicateGroup', name: 'dg', line: '  dynamicPredicateGroup dg {\n    include app.api\n' };

function addItem(m: LikeC4Mutator, place: Place, item: string): unknown {
  return 'view' in place ? m.addViewRuleItem(place.view, place.rule as never, item) : m.addGlobalRuleItem(place.type, place.name, { index: 0 }, item);
}

function updateItem(m: LikeC4Mutator, place: Place, index: number, patch: RuleItemPatch): unknown {
  return 'view' in place
    ? m.updateViewRuleItem(place.view, { ...place.rule, item: { index } } as never, patch)
    : m.updateGlobalRuleItem(place.type, place.name, { index: 0, item: { index } }, patch);
}

function removeItem(m: LikeC4Mutator, place: Place, index: number): unknown {
  return 'view' in place
    ? m.removeViewRuleItem(place.view, { ...place.rule, item: { index } } as never)
    : m.removeGlobalRuleItem(place.type, place.name, { index: 0, item: { index } });
}

/** `source` with the last line of `place.line` reading `items` after its keyword. */
function withItems(source: string, place: Place, items: string): string {
  const lines = place.line.split('\n');
  const last = lines[lines.length - 2]!;
  const keyword = /^(\s*(?:include|exclude) )/.exec(last)![1]!;
  const replaced = [...lines.slice(0, -2), `${keyword}${items}`, ''].join('\n');
  if (source.indexOf(place.line) < 0) throw new Error(`test: the place '${place.line}' is not in the source`);
  return source.replace(place.line, replaced);
}

/** The current items text of the rule at `place` (the last line of `place.line`). */
function itemsOf(place: Place): string {
  const lines = place.line.split('\n');
  return lines[lines.length - 2]!.replace(/^\s*(?:include|exclude) /, '');
}

/** `write` is rejected on `field` and changes nothing. */
function expectRejectedOn(m: LikeC4Mutator, field: string, write: () => unknown): InvalidWriteError {
  const before = m.serialize();
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field, (error as InvalidWriteError).detail).toBe(field);
  expect(m.serialize()).toEqual(before);
  return error as InvalidWriteError;
}

interface PlaceCase {
  name: string;
  place: Place;
  /** The item rejected at `place` */
  rejected: string;
  /**
   * The same rejection through a patch of the rule's first item: its
   * expression (`patch.expression`), or a `with` value and its field; none
   * where that item takes the value (row 9 covers the wrapper of a patch)
   */
  patch?: { patch: RuleItemPatch; field: string };
  /** Where the accepted item goes, and the item */
  accepted: { place: Place; item: string };
}

const ON_KIND_WITH = 'element.kind = service with { color red }';
/** The rejected item as the patched expression of the first item: marker, replaced per case. */
const EXPRESSION = { patch: {}, field: 'patch.expression' };
const WITH_COLOR = { patch: { with: { style: { color: 'red' } } }, field: 'patch.with' };

const PLACE_RESTRICTIONS: PlaceCase[] = [
  { name: 'with in an exclude ↔ in an include', place: MAIN_EXCLUDE, rejected: 'app.db with { color red }', patch: WITH_COLOR, accepted: { place: MAIN, item: 'app.db with { color red }' } },
  { name: 'with in a deployment view ↔ without', place: DEP, rejected: 'prod.host with { color red }', patch: WITH_COLOR, accepted: { place: DEP, item: 'prod.host' } },
  { name: 'a model element in a deployment include ↔ in a relation predicate of an exclude', place: DEP, rejected: 'app.api', patch: EXPRESSION, accepted: { place: DEP_EXCLUDE, item: 'app.api -> app.db' } },
  { name: 'a reference into an instance ↔ in a relation predicate', place: DEP, rejected: 'prod.host.inst.api', patch: EXPRESSION, accepted: { place: DEP, item: 'prod.host.inst.api -> prod.host.inst.db' } },
  { name: 'a relation predicate in a dynamic view ↔ in an element view', place: FLOW, rejected: 'app.api -> app.db', patch: EXPRESSION, accepted: { place: MAIN, item: 'app.api -> app.db' } },
  { name: 'with on a wildcard in a dynamic view ↔ on a reference', place: FLOW, rejected: '* with { color red }', accepted: { place: FLOW, item: 'app.db with { color red }' } },
  { name: 'with on element.kind in a dynamic view ↔ on a reference', place: FLOW, rejected: ON_KIND_WITH, accepted: { place: FLOW, item: 'app.db with { color red }' } },
  { name: 'with on element.tag in a dynamic view ↔ on a reference', place: FLOW, rejected: 'element.tag = #hot with { color red }', accepted: { place: FLOW, item: 'app.db with { color red }' } },
  { name: 'a relation predicate in a dynamic predicate group ↔ in a predicate group', place: DG, rejected: 'app.api -> app.db', patch: EXPRESSION, accepted: { place: PG, item: 'app.api -> app.db' } },
  { name: 'with on a wildcard in a dynamic predicate group ↔ on a reference', place: DG, rejected: '* with { color red }', accepted: { place: DG, item: 'app.db with { color red }' } },
  { name: 'with on element.kind in a dynamic predicate group ↔ on a reference', place: DG, rejected: ON_KIND_WITH, accepted: { place: DG, item: 'app.db with { color red }' } },
  ...[MAIN, GROUP, PG, LONE].map((place): PlaceCase => ({
    name: `with on element.kind in ${'view' in place ? `${place.view} ${JSON.stringify(place.rule)}` : place.name} ↔ without`,
    place, rejected: ON_KIND_WITH, accepted: { place, item: 'element.kind = service' },
  })),
  { name: 'with on element.tag ↔ on a reference', place: MAIN, rejected: 'element.tag = #hot with { color red }', accepted: { place: MAIN, item: 'app.db with { color red }' } },
  ...[PG, LONE, DG].flatMap((place): PlaceCase[] => [
    { name: `a deployment node in ${place.line.trim().split(' ')[1]} ↔ an element`, place, rejected: 'prod.host', patch: EXPRESSION, accepted: { place, item: 'app.db' } },
    { name: `an instance in ${place.line.trim().split(' ')[1]} ↔ an element`, place, rejected: 'prod.host.inst', patch: EXPRESSION, accepted: { place, item: 'app.db' } },
    { name: `an element through an instance in ${place.line.trim().split(' ')[1]} ↔ the element`, place, rejected: 'prod.host.inst.api', patch: EXPRESSION, accepted: { place, item: 'app.db' } },
  ]),
  { name: 'an undeclared element kind ↔ a declared one', place: MAIN, rejected: 'element.kind = nokind', patch: EXPRESSION, accepted: { place: MAIN, item: 'element.kind = service' } },
  { name: 'an undeclared tag ↔ a declared one', place: MAIN, rejected: 'element.tag = #nope', patch: EXPRESSION, accepted: { place: MAIN, item: 'element.tag = #hot' } },
  { name: 'an undeclared color ↔ a declared one', place: MAIN, rejected: 'app.db with { color nocolor }', patch: { patch: { with: { style: { color: 'nocolor' } } }, field: 'patch.with.style.color' }, accepted: { place: MAIN, item: 'app.db with { color brand }' } },
  { name: 'an unknown library icon ↔ a known one', place: MAIN, rejected: 'app.db with { icon tech:no-such-icon }', patch: { patch: { with: { style: { icon: 'tech:no-such-icon' } } }, field: 'patch.with.style.icon' }, accepted: { place: MAIN, item: 'app.db with { icon tech:postgresql }' } },
  { name: 'navigateTo of a relation to an element view ↔ to a dynamic view', place: MAIN, rejected: 'app.api -> app.db with { navigateTo nav }', accepted: { place: MAIN, item: 'app.api -> app.db with { navigateTo flow }' } },
];

describe('place restrictions of one item, rejected ↔ accepted (row 7)', () => {
  it.each(PLACE_RESTRICTIONS.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': PLACES });
    expectRejectedOn(m, 'item', () => addItem(m, c.place, c.rejected));
    if (c.patch === EXPRESSION) expectRejectedOn(m, 'patch.expression', () => updateItem(m, c.place, 0, { expression: c.rejected }));
    else if (c.patch) expectRejectedOn(m, c.patch.field, () => updateItem(m, c.place, 0, c.patch!.patch));
    const { place, item } = c.accepted;
    expect(addItem(m, place, item)).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()['m.c4']).toBe(withItems(PLACES, place, `${itemsOf(place)}, ${item}`));
  });

  it.each(['element.kind = service', 'element.tag = #hot'])('accepts %s in a deployment view as the released rule write does', async (item) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': PLACES });
    m.addViewRuleItem('dep', { index: 0 }, item);
    const hand = { 'm.c4': withItems(PLACES, DEP, `prod, ${item}`) };
    expect(m.serialize()).toEqual(hand);
    expect(m.getView('dep')?.rules?.[0]?.items?.map((i) => i.text)).toEqual(['prod', item]);
    const released = LikeC4Mutator.fromFiles({ 'm.c4': PLACES });
    released.replaceViewRule('dep', { index: 0 }, { kind: 'include', expression: `prod, ${item}` });
    expect(released.serialize()).toEqual(hand);
    expect((await computedViews(m.serialize()))['dep']).toEqual((await computedViews(hand))['dep']);
  });
});

// ---------------------------------------------------------------------------
// Row 8: untouched parts are not re-judged
// ---------------------------------------------------------------------------

describe('an authored item a new write would reject stays as written beside the write (row 8)', () => {
  const NEIGHBOURS: Array<[string, Place, string]> = [
    ['element.kind with a with in an element view', MAIN, ON_KIND_WITH],
    ['a model element in a deployment include', DEP, 'app.api'],
    ['a wildcard with a with in a dynamic view', FLOW, '* with { color red }'],
    ['a wildcard with a with in a dynamic predicate group', DG, '* with { color red }'],
  ];

  describe.each(NEIGHBOURS)('%s', (_, place, authored) => {
    const neighbour = 'view' in place && place.view === 'dep' ? 'prod.host' : 'app.db';
    const source = withItems(PLACES, place, `${authored}, ${itemsOf(place)}`);

    it('add, replace and remove of the neighbour succeed; the authored item keeps its bytes', () => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
      addItem(m, place, neighbour);
      expect(m.serialize()['m.c4']).toBe(withItems(PLACES, place, `${authored}, ${itemsOf(place)}, ${neighbour}`));
      updateItem(m, place, 1, { expression: neighbour });
      expect(m.serialize()['m.c4']).toBe(withItems(PLACES, place, `${authored}, ${neighbour}, ${neighbour}`));
      removeItem(m, place, 2);
      removeItem(m, place, 1);
      expect(m.serialize()['m.c4']).toBe(withItems(PLACES, place, authored));
    });
  });
});

// ---------------------------------------------------------------------------
// Row 9: check scopes
// ---------------------------------------------------------------------------

describe('the scopes of a failure (row 9)', () => {
  const WRAPPERS: Array<[string, Place, string]> = [
    ['an exclude of a view', MAIN_EXCLUDE, "other with { title 'T' }"],
    ['a deployment view', DEP, "prod with { title 'T' }"],
    ['a wildcard in a dynamic view', FLOW, "* with { title 'T' }"],
    ['element.kind in a dynamic view', FLOW, "element.kind = service with { title 'T' }"],
    ['element.tag in a dynamic view', FLOW, "element.tag = #hot with { title 'T' }"],
    ['a wildcard in a dynamic predicate group', DG, "* with { title 'T' }"],
    ['element.kind in a dynamic predicate group', DG, "element.kind = service with { title 'T' }"],
    ['element.tag in a dynamic predicate group', DG, "element.tag = #hot with { title 'T' }"],
  ];

  describe.each(WRAPPERS)('wrapper: an authored with on %s', (_, place, authored) => {
    const source = withItems(PLACES, place, authored);
    const bare = authored.replace(" with { title 'T' }", '');

    it('a value patch of a field or of the style is rejected on patch.with', () => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
      expectRejectedOn(m, 'patch.with', () => updateItem(m, place, 0, { with: { title: 'x' } }));
      expectRejectedOn(m, 'patch.with', () => updateItem(m, place, 0, { with: { style: { color: 'red' } } }));
      // A value beside a null still writes a value.
      expectRejectedOn(m, 'patch.with', () => updateItem(m, place, 0, { with: { title: 'x', description: null } }));
      expectRejectedOn(m, 'patch.with', () => updateItem(m, place, 0, { with: { style: { color: 'red', shape: null } } }));
    });

    it('a null-only patch is accepted and removes the property', () => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
      expect(updateItem(m, place, 0, { with: { title: null } })).toEqual({ changedFiles: ['m.c4'] });
      expect(m.serialize()['m.c4']).toBe(withItems(PLACES, place, bare));
      // A null of an absent field changes nothing and does not judge the kept with.
      const absent = LikeC4Mutator.fromFiles({ 'm.c4': source });
      expect(updateItem(absent, place, 0, { with: { description: null } })).toEqual({ changedFiles: [] });
      expect(absent.serialize()['m.c4']).toBe(source);
      // The forbidden with stays after the removal, still not judged.
      const twoProps = withItems(PLACES, place, `${bare} with { title 'T' color red }`);
      const field = LikeC4Mutator.fromFiles({ 'm.c4': twoProps });
      expect(updateItem(field, place, 0, { with: { title: null } })).toEqual({ changedFiles: ['m.c4'] });
      expect(field.serialize()['m.c4']).toBe(withItems(PLACES, place, `${bare} with { color red }`));
      const style = LikeC4Mutator.fromFiles({ 'm.c4': twoProps });
      expect(updateItem(style, place, 0, { with: { style: { color: null } } })).toEqual({ changedFiles: ['m.c4'] });
      expect(style.serialize()['m.c4']).toBe(withItems(PLACES, place, `${bare} with { title 'T' }`));
    });

    it('an add of the forbidden with is rejected on item', () => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
      expectRejectedOn(m, 'item', () => addItem(m, place, authored));
    });
  });

  it.each([
    ['a dynamic view', FLOW],
    ['a dynamic predicate group', DG],
  ] as const)('an expression change keeping a with, to a form without with, is rejected on patch.expression (%s)', (_, place) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': withItems(PLACES, place, 'app.db with { color red }') });
    expectRejectedOn(m, 'patch.expression', () => updateItem(m, place, 0, { expression: '*' }));
  });

  it('item form: a relation predicate in a dynamic view is rejected on item and on patch.expression', () => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': PLACES });
    expectRejectedOn(m, 'item', () => addItem(m, FLOW, 'app.api -> app.db'));
    expectRejectedOn(m, 'patch.expression', () => updateItem(m, FLOW, 0, { expression: 'app.api -> app.db' }));
    // An authored relation predicate is not re-judged by a with patch that keeps the expression.
    const authored = LikeC4Mutator.fromFiles({ 'm.c4': withItems(PLACES, FLOW, 'app.api -> app.db') });
    expect(updateItem(authored, FLOW, 0, { with: { title: 'x' } })).toEqual({ changedFiles: ['m.c4'] });
    expect(authored.serialize()['m.c4']).toBe(withItems(PLACES, FLOW, "app.api -> app.db with { title 'x' }"));
  });

  describe('a duplicate icon', () => {
    const TWICE = 'app.api with { icon tech:react icon https://example.com/b.svg }';

    it('an add with two icons is rejected on item; one icon is accepted', () => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': PLACES });
      expectRejectedOn(m, 'item', () => addItem(m, MAIN, TWICE));
      addItem(m, MAIN, 'app.api with { icon tech:react }');
      expect(m.serialize()['m.c4']).toBe(withItems(PLACES, MAIN, 'app.api, app.api with { icon tech:react }'));
    });

    it('a style.icon patch leaves exactly the one written icon', () => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': withItems(PLACES, MAIN, TWICE) });
      updateItem(m, MAIN, 0, { with: { style: { icon: 'https://example.com/c.svg' } } });
      expect(m.serialize()['m.c4']).toBe(withItems(PLACES, MAIN, 'app.api with { icon https://example.com/c.svg }'));
    });

    it('a patch of another style field keeps both icons byte for byte', () => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': withItems(PLACES, MAIN, TWICE) });
      updateItem(m, MAIN, 0, { with: { style: { color: 'red' } } });
      expect(m.serialize()['m.c4']).toBe(withItems(PLACES, MAIN, 'app.api with { icon tech:react icon https://example.com/b.svg color red }'));
      // An expression change writes no icon: the duplicate stays.
      const expression = LikeC4Mutator.fromFiles({ 'm.c4': withItems(PLACES, MAIN, TWICE) });
      updateItem(expression, MAIN, 0, { expression: 'app.db' });
      expect(expression.serialize()['m.c4']).toBe(withItems(PLACES, MAIN, 'app.db with { icon tech:react icon https://example.com/b.svg }'));
    });
  });
});

// ---------------------------------------------------------------------------
// Row 10: the two contexts of an expression change
// ---------------------------------------------------------------------------

describe('an expression class change in both directions (row 10)', () => {
  const CONTEXTS = `specification {
  element service
  element queue
  relationship queue
}
model {
  a = service
  b = service
  a -> b
}
views {
  view v {
    include ITEM
  }
}
`;
  const at = (item: string): Files => ({ 'm.c4': CONTEXTS.replace('ITEM', item) });
  const patchV = (m: LikeC4Mutator, patch: RuleItemPatch): unknown => m.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, patch);
  const RELATION = 'a -> b where source.kind is service with { line dashed }';

  it('relation → element: the old where and with field removed, a new one written', () => {
    const m = LikeC4Mutator.fromFiles(at(RELATION));
    patchV(m, { expression: 'a', where: null, with: { style: { line: null, shape: 'cylinder' } } });
    expect(m.serialize()).toEqual(at('a with { shape cylinder }'));
  });

  it('relation → element: the where replaced instead of removed', () => {
    const m = LikeC4Mutator.fromFiles(at(RELATION));
    patchV(m, { expression: 'a', where: 'kind is service', with: { style: { line: null, shape: 'cylinder' } } });
    expect(m.serialize()).toEqual(at('a where kind is service with { shape cylinder }'));
  });

  it('element → relation: the element field removed, a relation field written', () => {
    const m = LikeC4Mutator.fromFiles(at('a with { shape cylinder }'));
    patchV(m, { expression: 'a -> b', with: { style: { shape: null, line: 'dotted' } } });
    expect(m.serialize()).toEqual(at('a -> b with { line dotted }'));
    // A new relation condition is checked after the final expression.
    const where = LikeC4Mutator.fromFiles(at('a with { shape cylinder }'));
    patchV(where, { expression: 'a -> b', where: 'source.kind is service', with: { style: { shape: null, line: 'dotted' } } });
    expect(where.serialize()).toEqual(at('a -> b where source.kind is service with { line dotted }'));
  });

  it.each([
    ['a kept source.kind leaf after an element expression', 'a -> b where source.kind is service', { expression: 'a' }, 'patch.expression'],
    ['a kept relation field after an element expression', 'a -> b with { line dashed }', { expression: 'a' }, 'patch.expression'],
    ['a kept kind leaf whose name is also a relationship kind', 'a where kind is queue', { expression: 'a -> b' }, 'patch.expression'],
    ['a written relation field on the final element', RELATION, { expression: 'a', where: null, with: { style: { line: 'dotted' } } }, 'patch.with.style.line'],
    ['a written element field on the final relation', 'a with { shape cylinder }', { expression: 'a -> b', with: { style: { shape: 'cylinder' } } }, 'patch.with.style.shape'],
    ['a null of a field of neither class', 'a with { shape cylinder }', { with: { style: { line: null } } }, 'patch.with.style.line'],
    ['an unresolved expression with a new where', 'a', { expression: 'nope', where: 'kind is service' }, 'patch.expression'],
    ['a kept kind leaf of a relation item with a with, a with field written after it', "a -> b where kind is queue with { title 'T' }", { expression: 'a', with: { description: 'D' } }, 'patch.expression'],
  ] as const)('%s is rejected on its field', (_, item, patch, field) => {
    const m = LikeC4Mutator.fromFiles(at(item));
    expectRejectedOn(m, field, () => patchV(m, patch as RuleItemPatch));
  });

  it.each([
    ['removed', null],
    ['replaced', 'kind is service'],
  ] as const)('a where %s with a kept relation field after an element expression is rejected on patch.expression (review W2-C2)', (_, where) => {
    const m = LikeC4Mutator.fromFiles(at(RELATION));
    expectRejectedOn(m, 'patch.expression', () => patchV(m, { expression: 'a', where }));
  });

  it('a patch that repeats the expression does not re-judge the kept parts (review W2-C6)', () => {
    const m = LikeC4Mutator.fromFiles(at('a with { color nocolor }'));
    expect(patchV(m, { expression: 'a', with: { title: 'A' } })).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual(at("a with { color nocolor title 'A' }"));
    // A changed expression re-judges the kept with.
    const changed = LikeC4Mutator.fromFiles(at('a with { color nocolor }'));
    expectRejectedOn(changed, 'patch.expression', () => patchV(changed, { expression: 'b' }));
  });

  it('a patch without an expression change does not re-judge the kept parts', () => {
    const m = LikeC4Mutator.fromFiles(at('a with { color nocolor }'));
    patchV(m, { with: { title: 'A' } });
    expect(m.serialize()).toEqual(at("a with { color nocolor title 'A' }"));
    // A kept undeclared kind before the written with.
    const kind = LikeC4Mutator.fromFiles(at('a where kind is nokind'));
    patchV(kind, { with: { title: 'A' } });
    expect(kind.serialize()).toEqual(at("a where kind is nokind with { title 'A' }"));
    // A kept property as long as the separator before the property written after it.
    const multiline = LikeC4Mutator.fromFiles(at('a with {\n      color x\n    }'));
    patchV(multiline, { with: { title: 'A' } });
    expect(multiline.serialize()).toEqual(at("a with {\n      color x\n      title 'A'\n    }"));
  });
});

// ---------------------------------------------------------------------------
// Row 11: kinds by role
// ---------------------------------------------------------------------------

describe('element, deployment node and relationship kinds by role (row 11)', () => {
  const at = (item: string): Files => ({ 'm.c4': PLACES.replace('  view main {\n    include app.api\n', `  view main {\n    include ${item}\n`) });

  it('a deployment-node-only kind in element.kind is rejected on item and on patch.expression', () => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': PLACES });
    expectRejectedOn(m, 'item', () => addItem(m, MAIN, 'element.kind = vm'));
    expectRejectedOn(m, 'patch.expression', () => updateItem(m, MAIN, 0, { expression: 'element.kind = vm' }));
  });

  it.each([
    'element.kind = service',
    '* where kind is vm',
    '* where kind is service',
    'app.* -> * where source.kind is vm',
    '* -> app.* where target.kind is vm',
    'app.* -> * where source.kind is service',
    'app.* -> * where kind is calls',
  ])('accepts %s through an add', (item) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': PLACES });
    addItem(m, MAIN, item);
    expect(m.serialize()).toEqual(at(`app.api, ${item}`));
  });

  it.each([
    ['* where kind is service', [], 'vm', '* where kind is vm'],
    ['app.* -> * where source.kind is service', [], 'vm', 'app.* -> * where source.kind is vm'],
    ['* -> app.* where target.kind is service', [], 'vm', '* -> app.* where target.kind is vm'],
  ] as const)('accepts a leaf value patch of %s to %s', (item, path, value, after) => {
    const m = LikeC4Mutator.fromFiles(at(item));
    updateItem(m, MAIN, 0, { where: { at: [...path], value } });
    expect(m.serialize()).toEqual(at(after));
  });

  it('an element kind in a relation kind leaf is rejected on item and on the leaf value', () => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': PLACES });
    expectRejectedOn(m, 'item', () => addItem(m, MAIN, 'app.* -> * where kind is service'));
    const patched = LikeC4Mutator.fromFiles(at('app.* -> * where kind is calls'));
    expectRejectedOn(patched, 'patch.where.value', () => updateItem(patched, MAIN, 0, { where: { at: [], value: 'service' } }));
  });
});
