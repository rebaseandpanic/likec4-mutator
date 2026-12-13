/**
 * Converting a view between the three view types through `updateView`
 * `type` (lc4m-59 US-4, US-5, SC-004, INV-3, P4; rows R049, R050, R051,
 * R052 (a)–(d) and the accepted self-link, R053, R054 and R056 of the
 * lc4m-59 test matrix): the six directions on compatible content, the
 * `incompatible-conversion` inventory by item kind and its field rule, the
 * completeness of one refusal, `reference` items under the binding rule of
 * the target type, the shared styles of the final `views` block, the
 * one-patch combinations with the clauses, and the bytes around the
 * header keyword.
 *
 * Expected sides: the converted text written by hand (only the header
 * keyword differs), LikeC4 1.60.0's parse (`parsedViews`) and linking
 * (`linkedViewReferences`) of hand-written sources, the item positions
 * counted in the literal fixture sources (1-based line and column of the
 * item's first character), and the refusal fields the contract names.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError, ViewIdentityError, type IncompatibleItem } from '../../src/mutator/write-checks.js';
import type { UpdateViewPatch } from '../../src/mutator/view-ops.js';
import type { ViewSelector } from '../../src/index.js';
import { linkedViewReferences, parsedViews } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

/**
 * `app` and `other` (each with a child `api`), the relationship
 * `app -> other`, the deployment node `prod` with the instance `a1` of
 * `app` and `o1` of `other`, the tag `t`, the element predicate group `g`
 * and the dynamic predicate group `dg`.
 */
const SPEC = `specification {
  element system
  deploymentNode node
  tag t
}
model {
  app = system {
    api = system
  }
  other = system {
    api = system
  }
  app -> other
}
deployment {
  node prod {
    a1 = instanceOf app
    o1 = instanceOf other
  }
}
global {
  predicateGroup g {
    include *
  }
  dynamicPredicateGroup dg {
    include *
  }
}
`;

const views = (body: string, spec = SPEC): Files => ({ 'v.c4': `${spec}views {\n${body}}\n` });

/** The 1-based line and column of the `nth` (0-based) occurrence of `needle` in `source`. */
function at(source: string, needle: string, nth = 0): { line: number; column: number } {
  let offset = -1;
  for (let i = 0; i <= nth; i++) {
    offset = source.indexOf(needle, offset + 1);
    if (offset < 0) throw new Error(`fixture has no occurrence ${nth} of ${JSON.stringify(needle)}`);
  }
  const before = source.slice(0, offset);
  return { line: before.split('\n').length, column: offset - before.lastIndexOf('\n') };
}

/** The item of `kind` at the `nth` occurrence of `text` in `source` of `file`. */
function item(files: Files, file: string, kind: IncompatibleItem['kind'], text: string, nth = 0, needle = text): IncompatibleItem {
  return { file, ...at(files[file]!, needle, nth), kind, text };
}

function converted(files: Files, id: ViewSelector, patch: UpdateViewPatch): Files {
  const mutator = LikeC4Mutator.fromFiles(files);
  mutator.updateView(id, patch);
  return mutator.serialize();
}

/** `updateView(id, patch)` refuses with `incompatible-conversion` on `field`, every file keeping its bytes. */
function incompatible(files: Files, id: ViewSelector, patch: UpdateViewPatch, field: string): ViewIdentityError {
  const mutator = LikeC4Mutator.fromFiles(files);
  let error: unknown;
  try {
    mutator.updateView(id, patch);
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(ViewIdentityError);
  const refusal = error as ViewIdentityError;
  expect(refusal.name).toBe('ViewIdentityError');
  expect(refusal.reason).toBe('incompatible-conversion');
  expect(refusal.field).toBe(field);
  // The conflicts of an interpretation-conflict are not a property of this reason.
  expect(refusal).not.toHaveProperty('conflicts');
  expect(mutator.serialize()).toEqual(files);
  return refusal;
}

/** `updateView(id, patch)` is a plain refusal on `field` (no reason), every file keeping its bytes. */
function refusedPlain(files: Files, id: ViewSelector, patch: UpdateViewPatch, field: string): InvalidWriteError {
  const mutator = LikeC4Mutator.fromFiles(files);
  let error: unknown;
  try {
    mutator.updateView(id, patch);
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).not.toBeInstanceOf(ViewIdentityError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(mutator.serialize()).toEqual(files);
  return error as InvalidWriteError;
}

/** What LikeC4 parses of view `id` apart from its type: the content a conversion keeps. */
async function content(files: Files, id: string): Promise<{ type: string; kept: unknown }> {
  const view = (await parsedViews(files)).find((entry) => entry.view.id === id)!.view as unknown as Record<string, unknown>;
  return { type: view._type as string, kept: [view.title, view.description, view.tags, view.links, view.rules] };
}

describe('the six directions on compatible content (R049)', SLOW, () => {
  /** Tags, title with a comment, description, link and rules every type accepts. */
  const BODY = `    #t
    title 'Title' // keep
    description 'D'
    link https://example.com/docs 'Docs'
    include *
    autoLayout LeftRight
  }
`;
  const KEYWORD = { element: 'view', dynamic: 'dynamic view', deployment: 'deployment view' } as const;
  const source = (type: keyof typeof KEYWORD): Files => views(`  ${KEYWORD[type]} v {\n${BODY}`);
  const directions = [
    ['element', 'dynamic'], ['element', 'deployment'], ['dynamic', 'element'],
    ['dynamic', 'deployment'], ['deployment', 'element'], ['deployment', 'dynamic'],
  ] as const;

  for (const [from, to] of directions) {
    it(`${from} → ${to}: only the header keyword changes, and LikeC4 parses the same content as a ${to} view`, async () => {
      const after = converted(source(from), 'v', { type: to });
      expect(after).toEqual(source(to));
      const [was, now] = [await content(source(from), 'v'), await content(after, 'v')];
      expect([was.type, now.type]).toEqual([from, to]);
      expect(now.kept).toEqual(was.kept);
    });
  }

  it.each([
    { name: 'a tab between the keywords goes with the type keyword', written: 'dynamic\tview v', expected: 'view v' },
    { name: 'a comment between the keywords stays', written: 'dynamic /* c */ view v', expected: '/* c */ view v' },
  ])('into element, $name', async ({ written, expected }) => {
    const after = converted(views(`  ${written} {\n${BODY}`), 'v', { type: 'element' });
    expect(after).toEqual(views(`  ${expected} {\n${BODY}`));
    expect((await content(after, 'v')).type).toBe('element');
  });

  it('a declaration without a body converts its keyword only: no deployment body is invented', () => {
    expect(converted(views('  view v\n'), 'v', { type: 'deployment' })).toEqual(views('  deployment view v\n'));
  });
});

describe('the incompatibility inventory, one item kind at a time (R050)', SLOW, () => {
  it('a relation predicate into dynamic: rule, on type', () => {
    const files = views('  view v {\n    include app -> other\n  }\n');
    expect(incompatible(files, 'v', { type: 'dynamic' }, 'type').incompatible).toEqual([item(files, 'v.c4', 'rule', 'app -> other', 1)]);
  });

  it("include * with { color red } into dynamic — grammar-accepted, refused by the rule check: rule", () => {
    const files = views('  view v {\n    include * with { color red }\n  }\n');
    expect(incompatible(files, 'v', { type: 'dynamic' }, 'type').incompatible)
      .toEqual([item(files, 'v.c4', 'rule', '* with { color red }')]);
  });

  it('a rule kind the target grammar lacks (exclude into dynamic, includeAncestors into element): rule', () => {
    const excluded = views('  view v {\n    include *\n    exclude other\n  }\n');
    expect(incompatible(excluded, 'v', { type: 'dynamic' }, 'type').incompatible).toEqual([item(excluded, 'v.c4', 'rule', 'exclude other')]);
    const ancestors = views('  deployment view v {\n    include *\n    includeAncestors false\n  }\n');
    expect(incompatible(ancestors, 'v', { type: 'element' }, 'type').incompatible)
      .toEqual([item(ancestors, 'v.c4', 'rule', 'includeAncestors false')]);
  });

  it('a nested rule item the target grammar lacks: a group into dynamic is one rule item', () => {
    const files = views('  view v {\n    group {\n      include app\n    }\n  }\n');
    expect(incompatible(files, 'v', { type: 'dynamic' }, 'type').incompatible)
      .toEqual([item(files, 'v.c4', 'rule', 'group { include app }', 0, 'group {')]);
  });

  it('a global predicate: rule, from element and from dynamic', () => {
    const element = views('  view v {\n    global predicate g\n  }\n');
    expect(incompatible(element, 'v', { type: 'dynamic' }, 'type').incompatible).toEqual([item(element, 'v.c4', 'rule', 'global predicate g')]);
    const dynamic = views('  dynamic view v {\n    global predicate dg\n  }\n');
    expect(incompatible(dynamic, 'v', { type: 'element' }, 'type').incompatible).toEqual([item(dynamic, 'v.c4', 'rule', 'global predicate dg')]);
  });

  it('a step into element: step', () => {
    const files = views('  dynamic view v {\n    app -> other\n  }\n');
    expect(incompatible(files, 'v', { type: 'element' }, 'type').incompatible).toEqual([item(files, 'v.c4', 'step', 'app -> other', 1)]);
  });

  it('a navigateTo inside a step item is that step only, not also an incoming reference', () => {
    const files = views('  dynamic view d {\n    include *\n    app -> other { navigateTo d }\n  }\n');
    expect(incompatible(files, 'd', { type: 'element' }, 'type').incompatible).toEqual([item(files, 'v.c4', 'step', 'app -> other { navigateTo d }')]);
  });

  it('a dynamic-only property: LikeC4 1.60.0 has none besides variant, a clause; every other property converts', () => {
    const files = views("  view v {\n    title 'T'\n    description 'D'\n    order 2\n    routing ortho\n  }\n");
    expect(converted(files, 'v', { type: 'deployment' })['v.c4']).toBe(files['v.c4']!.replace('  view v {', '  deployment view v {'));
  });

  it('a leftover of: clause, on target', () => {
    const files = views('  view v of app {\n    include *\n  }\n');
    expect(incompatible(files, 'v', { type: 'dynamic' }, 'target').incompatible).toEqual([item(files, 'v.c4', 'clause', 'of app')]);
  });

  it('a leftover extends: clause, on extends', () => {
    const files = views('  view p {\n    include *\n  }\n  view v extends p {\n    include *\n  }\n');
    expect(incompatible(files, 'v', { type: 'deployment' }, 'extends').incompatible).toEqual([item(files, 'v.c4', 'clause', 'extends p')]);
  });

  it('a leftover variant: clause, on variant', () => {
    const files = views('  dynamic view v {\n    variant sequence\n  }\n');
    expect(incompatible(files, 'v', { type: 'element' }, 'variant').incompatible).toEqual([item(files, 'v.c4', 'clause', 'variant sequence')]);
  });

  it('an incoming extends naming the converted element view: incoming-reference', () => {
    const files = views('  view v {\n    include *\n  }\n  view c extends v {\n    include *\n  }\n');
    expect(incompatible(files, 'v', { type: 'dynamic' }, 'type').incompatible)
      .toEqual([item(files, 'v.c4', 'incoming-reference', 'extends v', 0, 'v {\n    include *\n  }\n}')]);
  });

  describe('an incoming navigateTo that requires the converted dynamic view: incoming-reference', () => {
    const D = '  dynamic view d {\n    include *\n  }\n';
    const cases: Array<[string, Files]> = [
      ['in a relation predicate with', views(`${D}  view e {\n    include app -> other with {\n      navigateTo d\n    }\n  }\n`)],
      ['in a step', views(`${D}  dynamic view s {\n    app -> other {\n      navigateTo d\n    }\n  }\n`)],
      ['in a model relationship', views(D, SPEC.replace('  app -> other\n', '  app -> other {\n    navigateTo d\n  }\n'))],
      ['in a deployment relationship', views(D, SPEC.replace('    o1 = instanceOf other\n  }\n', '    o1 = instanceOf other\n  }\n  prod.a1 -> prod.o1 {\n    navigateTo d\n  }\n'))],
    ];
    for (const [where, files] of cases) {
      for (const type of ['element', 'deployment'] as const) {
        it(`${where}, into ${type}`, () => {
          expect(incompatible(files, 'd', { type }, 'type').incompatible)
            .toEqual([item(files, 'v.c4', 'incoming-reference', 'navigateTo d', 0, 'd\n')]);
        });
      }
    }
  });

  it('a navigateTo in an element predicate takes any view type: converting its target to dynamic changes only the header', () => {
    const files = views('  view v {\n    include *\n  }\n  view e {\n    include app with { navigateTo v }\n  }\n');
    expect(converted(files, 'v', { type: 'dynamic' })).toEqual({ 'v.c4': files['v.c4']!.replace('  view v {', '  dynamic view v {') });
  });

  it('an unnamed source converted to dynamic: unnamed, on id', () => {
    const files = views('  view {\n    include *\n  }\n');
    expect(incompatible(files, { file: 'v.c4', occurrence: 1 }, { type: 'dynamic' }, 'id').incompatible)
      .toEqual([item(files, 'v.c4', 'unnamed', 'view', 0, 'view {')]);
  });

  it('an unnamed source without a body: unnamed, its whole declaration, on id', () => {
    const files = views('  view of app\n');
    expect(incompatible(files, { file: 'v.c4', occurrence: 1 }, { type: 'dynamic', target: null }, 'id').incompatible)
      .toEqual([item(files, 'v.c4', 'unnamed', 'view of app')]);
  });

  it('the unnamed source of the trial write takes a name no loaded file spells: no reference changes its view', async () => {
    const files: Files = {
      'spec.c4': SPEC,
      'v.c4': 'views {\n  view {\n    include *\n  }\n  dynamic view s {\n    app -> other {\n      navigateTo unnamedView1\n    }\n    app -> other {\n      navigateTo undefined\n    }\n  }\n}\n',
      'w.c4': 'views {\n  dynamic view unnamedView1 {\n    include *\n  }\n  dynamic view undefined {\n    include *\n  }\n}\n',
    };
    // P: both navigateTo link to the dynamic views of w.c4 before the write.
    const targets = (await linkedViewReferences(files)).filter((r) => r.role === 'stepNavigateTo').map((r) => r.target);
    expect(targets).toEqual([{ view: 'unnamedView1' }, { view: 'undefined' }]);
    expect(incompatible(files, { file: 'v.c4', occurrence: 1 }, { type: 'dynamic' }, 'id').incompatible)
      .toEqual([item(files, 'v.c4', 'unnamed', 'view', 0, 'view {')]);
  });

  it('an unnamed source is judged by the binding rule too: unnamed and reference in one refusal, on id', () => {
    const files = views('  view of app {\n    include api\n  }\n');
    expect(incompatible(files, { file: 'v.c4', occurrence: 1 }, { type: 'deployment', target: null }, 'id').incompatible).toEqual([
      item(files, 'v.c4', 'unnamed', 'view of app'),
      item(files, 'v.c4', 'reference', 'api', 0, 'api\n'),
    ]);
  });
});

describe('completeness: one refusal lists every item (R051)', SLOW, () => {
  it('a relation predicate, a global predicate and an of, converted to dynamic: three items in source order, on type', () => {
    const files = views('  view v of app {\n    include app -> other\n    global predicate g\n  }\n');
    expect(incompatible(files, 'v', { type: 'dynamic' }, 'type').incompatible).toEqual([
      item(files, 'v.c4', 'clause', 'of app'),
      item(files, 'v.c4', 'rule', 'app -> other', 1),
      item(files, 'v.c4', 'rule', 'global predicate g'),
    ]);
  });

  it('an incoming extends written before the view comes first, then the rule item', () => {
    const files = views('  view c extends v {\n    include *\n  }\n  view v {\n    include app -> other\n  }\n');
    expect(incompatible(files, 'v', { type: 'dynamic' }, 'type').incompatible).toEqual([
      item(files, 'v.c4', 'incoming-reference', 'extends v', 0, 'v {\n    include *'),
      item(files, 'v.c4', 'rule', 'app -> other', 1),
    ]);
  });

  it('an incoming extends in another file is listed even where its offset falls inside the rule item of the view', () => {
    const source = views('  view v {\n    include app -> other\n  }\n')['v.c4']!;
    // a.c4 is padded so that the `v` of its `extends v` sits at the offset of the rule item's second character in v.c4
    // (the last `app -> other`; the first is the model relation of SPEC).
    const head = 'views {\n  view c extends ';
    const files: Files = {
      'a.c4': `//${' '.repeat(source.lastIndexOf('app -> other') + 1 - head.length - 3)}\n${head}v {\n    include *\n  }\n}\n`,
      'v.c4': source,
    };
    expect(files['a.c4']!.indexOf('extends v') + 'extends '.length).toBe(source.lastIndexOf('app -> other') + 1);
    expect(incompatible(files, 'v', { type: 'dynamic' }, 'type').incompatible).toEqual([
      item(files, 'a.c4', 'incoming-reference', 'extends v', 0, 'v {'),
      item(files, 'v.c4', 'rule', 'app -> other', 1),
    ]);
  });

  it('a rule item whose reference starts at the item start is listed once, as the rule item', () => {
    // api, bound through of app, would be ambiguous in the dynamic view; it starts where the rule item does.
    const files = views('  view v of app {\n    include api -> other\n  }\n');
    expect(incompatible(files, 'v', { type: 'dynamic', target: null }, 'type').incompatible)
      .toEqual([item(files, 'v.c4', 'rule', 'api -> other')]);
  });

  it('two items the declaration shows by itself on one line are ordered by column', () => {
    const files = views('  view v of app { include app -> other }\n');
    expect(incompatible(files, 'v', { type: 'dynamic' }, 'type').incompatible).toEqual([
      item(files, 'v.c4', 'clause', 'of app'),
      item(files, 'v.c4', 'rule', 'app -> other', 1),
    ]);
  });

  it('two items on one line are ordered by column', () => {
    const spec = SPEC.replace('  app -> other\n', '  solo = system\n  app -> other\n');
    const files = views('  view v {\n    include prod, solo\n  }\n', spec);
    expect(incompatible(files, 'v', { type: 'deployment' }, 'type').incompatible).toEqual([
      item(files, 'v.c4', 'reference', 'prod', 1),
      item(files, 'v.c4', 'rule', 'solo', 1),
    ]);
  });
});

describe('reference items: the binding rule under the target type (R052)', SLOW, () => {
  it('(a) stops resolving: api, bound through of app, is ambiguous once the view is a deployment view without of', () => {
    const files = views('  view v of app {\n    include api\n  }\n');
    expect(incompatible(files, 'v', { type: 'deployment', target: null }, 'type').incompatible)
      .toEqual([item(files, 'v.c4', 'reference', 'api', 0, 'api\n')]);
  });

  it('(a′) a model element LikeC4 keeps linked in a deployment view is a rule item: it reports the predicate', () => {
    const spec = SPEC.replace('  app -> other\n', '  solo = system\n  app -> other\n');
    const files = views('  view v {\n    include solo\n  }\n', spec);
    expect(incompatible(files, 'v', { type: 'deployment' }, 'type').incompatible).toEqual([item(files, 'v.c4', 'rule', 'solo', 1)]);
  });

  it('(a′) a one-character item at the end of its line keeps its own column', () => {
    const spec = SPEC.replace('  app -> other\n', '  x = system\n  app -> other\n');
    const files = views('  view v {\n    include x\n  }\n', spec);
    expect(incompatible(files, 'v', { type: 'deployment' }, 'type').incompatible).toEqual([item(files, 'v.c4', 'rule', 'x', 0, 'x\n')]);
  });

  it('(a′) an exclude item is judged as an include item is', () => {
    const spec = SPEC.replace('  app -> other\n', '  solo = system\n  app -> other\n');
    const files = views('  view v {\n    include *\n    exclude solo\n  }\n', spec);
    expect(incompatible(files, 'v', { type: 'deployment' }, 'type').incompatible).toEqual([item(files, 'v.c4', 'rule', 'solo', 1)]);
  });

  it('(b) dangling → another declaration: prod, unresolved in an element view, would link to the deployment node', () => {
    const files = views('  view v {\n    include prod\n  }\n');
    expect(incompatible(files, 'v', { type: 'deployment' }, 'type').incompatible).toEqual([item(files, 'v.c4', 'reference', 'prod', 1)]);
  });

  it('(b″) dangling → ambiguous: stage, unresolved in an element view, names a deployment node declared in two files', () => {
    const files: Files = {
      ...views('  view v {\n    include stage\n  }\n'),
      'w.c4': 'deployment {\n  node stage\n}\n',
      'x.c4': 'deployment {\n  node stage\n}\n',
    };
    expect(incompatible(files, 'v', { type: 'deployment' }, 'type').incompatible).toEqual([item(files, 'v.c4', 'reference', 'stage')]);
  });

  describe('(c) and (d): a model element prod and a deployment node prod', () => {
    const spec = SPEC.replace('  app -> other\n', '  prod = system\n  app -> other\n');
    const files = views('  view v {\n    include prod\n  }\n', spec);

    it('(c) one target → another, as LikeC4 links prod in each type', async () => {
      const as = async (source: Files) => (await linkedViewReferences(source)).find((r) => r.view === 'v' && r.text === 'prod')!.target;
      expect(await as(files)).toEqual({ model: 'prod' });
      expect(await as({ 'v.c4': files['v.c4']!.replace('  view v {', '  deployment view v {') })).toEqual({ deployment: 'prod' });
      expect(incompatible(files, 'v', { type: 'deployment' }, 'type').incompatible).toEqual([item(files, 'v.c4', 'reference', 'prod', 2)]);
    });

    it('(d) one target → ambiguous: the deployment node prod is declared in two files', () => {
      const twice = { ...files, 'w.c4': 'deployment {\n  node prod\n}\n' };
      expect(incompatible(twice, 'v', { type: 'deployment' }, 'type').incompatible).toEqual([item(twice, 'v.c4', 'reference', 'prod', 2)]);
    });
  });

  it('accepted: a dangling navigateTo t links to t once t itself is a dynamic view', async () => {
    const files = views('  view t {\n    include *\n  }\n  dynamic view s {\n    app -> other {\n      navigateTo t\n    }\n  }\n');
    const target = async (source: Files) => (await linkedViewReferences(source)).find((r) => r.role === 'stepNavigateTo')!.target;
    expect(await target(files)).toBeNull();
    const after = converted(files, 't', { type: 'dynamic' });
    expect(after).toEqual({ 'v.c4': files['v.c4']!.replace('  view t {', '  dynamic view t {') });
    expect(await target(after)).toEqual({ view: 't' });
  });

  describe('(e) and (f): api under root, declared as root.a.api and root.b.api', () => {
    const spec = 'specification {\n  element system\n}\nmodel {\n  root = system {\n    a = system {\n      api = system\n    }\n    b = system {\n      api = system\n    }\n  }\n}\n';

    it('(e) a reference unprovable before the write and rescoped by the conversion is a reference item', () => {
      const files = views('  view v of root {\n    include api.*\n  }\n', spec);
      expect(incompatible(files, 'v', { type: 'dynamic', target: null }, 'type').incompatible)
        .toEqual([item(files, 'v.c4', 'reference', 'api', 0, 'api.*')]);
    });

    it('(f) an unprovable reference outside the converted view does not refuse the conversion', () => {
      const files = views('  view v of root {\n    include api.*\n  }\n  view w {\n    include *\n  }\n', spec);
      expect(converted(files, 'w', { type: 'dynamic' })).toEqual({ 'v.c4': files['v.c4']!.replace('  view w {', '  dynamic view w {') });
    });

    it('(f) a bodyless view converts in a file that holds an unprovable reference', () => {
      const files = views('  view v\n  view w of root {\n    include api.*\n  }\n', spec);
      expect(converted(files, 'v', { type: 'dynamic' })).toEqual({ 'v.c4': files['v.c4']!.replace('  view v\n', '  dynamic view v\n') });
    });
  });
});

describe('shared styles of the final views block (R053)', SLOW, () => {
  const STYLE = "  style * {\n    color red\n  }\n";
  const two = (first: string, second: string): Files => ({ 'v.c4': `${SPEC}views 'Ops' {\n${STYLE}${first}}\nviews 'Ops' {\n${second}}\nviews {\n  view plain {\n  }\n}\n` });

  it('(a) a view in the second, unstyled Ops block: { type: deployment, folder: Ops } keeps that block and succeeds', () => {
    const files = two('  view a {\n  }\n', '  view v {\n  }\n');
    expect(converted(files, 'v', { type: 'deployment', folder: 'Ops' })['v.c4']).toBe(files['v.c4']!.replace('  view v {', '  deployment view v {'));
  });

  it("(b) the same patch for a view in the first, styled block: a shared-style item at that block's style", () => {
    const files = two('  view v {\n  }\n', '  view a {\n  }\n');
    expect(incompatible(files, 'v', { type: 'deployment', folder: 'Ops' }, 'type').incompatible)
      .toEqual([item(files, 'v.c4', 'shared-style', 'style * { color red }', 0, 'style *')]);
  });

  it('(c) { type: deployment, folder } from the styled block into an unstyled one succeeds', () => {
    const files = two('  view v {\n  }\n', '  view a {\n  }\n');
    const after = converted(files, 'v', { type: 'deployment', folder: null })['v.c4']!;
    expect(after).toBe(`${SPEC}views 'Ops' {\n${STYLE}}\nviews 'Ops' {\n  view a {\n  }\n}\nviews {\n  view plain {\n  }\n  deployment view v {\n  }\n}\n`);
  });

  it('(d) deployment → element into a styled block is refused', () => {
    const files = { 'v.c4': `${SPEC}views 'Ops' {\n${STYLE}}\nviews {\n  deployment view v {\n  }\n}\n` };
    expect(incompatible(files, 'v', { type: 'element', folder: 'Ops' }, 'type').incompatible)
      .toEqual([item(files, 'v.c4', 'shared-style', 'style * { color red }', 0, 'style *')]);
  });

  it("(f) without folder the final block is the view's own: a styled Ops block refuses deployment", () => {
    const files = two('  view v {\n  }\n', '  view a {\n  }\n');
    expect(incompatible(files, 'v', { type: 'deployment' }, 'type').incompatible)
      .toEqual([item(files, 'v.c4', 'shared-style', 'style * { color red }', 0, 'style *')]);
  });

  it("(g) a styled Ops block of another file is not the final block: v moves into a new Ops block of its own file", () => {
    const w = "views 'Ops' {\n  style * {\n    color red\n  }\n}\n";
    const files: Files = { 'w.c4': w, 'v.c4': `${SPEC}views {\n  view v {\n  }\n}\n` };
    const after = converted(files, 'v', { type: 'deployment', folder: 'Ops' });
    expect(after).toEqual({ 'w.c4': w, 'v.c4': `${SPEC}views {\n}\n\nviews 'Ops' {\n  deployment view v {\n  }\n}\n` });
  });

  it('(h) a folder no block of the file has: the conversion succeeds into a new block', () => {
    expect(converted(views('  view v {\n  }\n'), 'v', { type: 'deployment', folder: 'Fresh' })['v.c4'])
      .toBe(`${SPEC}views {\n}\n\nviews 'Fresh' {\n  deployment view v {\n  }\n}\n`);
  });

  for (const [from, to] of [['view', 'dynamic view'], ['dynamic view', 'view']] as const) {
    it(`(e) ${from} → ${to} inside a styled block succeeds, and LikeC4 keeps the block style first`, async () => {
      const files = two(`  ${from} v {\n    include *\n  }\n`, '  view a {\n  }\n');
      const after = converted(files, 'v', { type: to === 'view' ? 'element' : 'dynamic' });
      expect(after['v.c4']).toBe(files['v.c4']!.replace(`  ${from} v {`, `  ${to} v {`));
      const entry = (await parsedViews(after)).find((e) => e.view.id === 'v')!;
      expect(entry.prepended).toHaveLength(1);
    });
  }
});

describe('one-patch combinations with the clauses (R054)', SLOW, () => {
  it("entering dynamic with variant 'sequence' writes both", () => {
    const files = views('  view v {\n    include app\n  }\n');
    expect(converted(files, 'v', { type: 'dynamic', variant: 'sequence' })['v.c4'])
      .toBe(files['v.c4']!.replace('  view v {\n', '  dynamic view v {\n    variant sequence\n'));
  });

  it('leaving dynamic with variant null removes the variant', () => {
    const files = views('  dynamic view v {\n    variant sequence\n    include app\n  }\n');
    expect(converted(files, 'v', { type: 'element', variant: null })['v.c4']).toBe(views('  view v {\n    include app\n  }\n')['v.c4']);
  });

  it("{ type: element, variant: 'sequence' } is a plain refusal on variant, with or without a written variant", () => {
    refusedPlain(views('  dynamic view v {\n    variant sequence\n  }\n'), 'v', { type: 'element', variant: 'sequence' }, 'variant');
    refusedPlain(views('  dynamic view v {\n  }\n'), 'v', { type: 'element', variant: 'sequence' }, 'variant');
  });

  it('leaving element with target null or extends null succeeds', () => {
    const of = views('  view v of app {\n    include *\n  }\n');
    expect(converted(of, 'v', { type: 'dynamic', target: null })['v.c4']).toBe(views('  dynamic view v {\n    include *\n  }\n')['v.c4']);
    const ext = views('  view p {\n    include *\n  }\n  view v extends p {\n    include *\n  }\n');
    expect(converted(ext, 'v', { type: 'dynamic', extends: null })['v.c4'])
      .toBe(views('  view p {\n    include *\n  }\n  dynamic view v {\n    include *\n  }\n')['v.c4']);
  });

  it('a null for an unwritten clause the source or the final type allows is a no-op', () => {
    expect(converted(views('  view v {\n    include *\n  }\n'), 'v', { type: 'dynamic', target: null })['v.c4'])
      .toBe(views('  dynamic view v {\n    include *\n  }\n')['v.c4']);
    expect(converted(views('  dynamic view v {\n    include *\n  }\n'), 'v', { type: 'element', target: null })['v.c4'])
      .toBe(views('  view v {\n    include *\n  }\n')['v.c4']);
  });

  it('{ type: deployment, target: null } clears of', () => {
    const files = views('  view v of app {\n    include *\n  }\n');
    expect(converted(files, 'v', { type: 'deployment', target: null })['v.c4']).toBe(views('  deployment view v {\n    include *\n  }\n')['v.c4']);
  });

  it('a same-type type with title applies the title', () => {
    const files = views('  view v {\n    include *\n  }\n');
    expect(converted(files, 'v', { type: 'element', title: 'X' })['v.c4']).toBe(views("  view v {\n    title 'X'\n    include *\n  }\n")['v.c4']);
  });

  it('variant null on a non-dynamic view without conversion refuses as released', () => {
    refusedPlain(views('  view v {\n  }\n'), 'v', { variant: null }, 'variant');
  });

  it('a type that is not a view type is a plain refusal on type', () => {
    refusedPlain(views('  view v {\n  }\n'), 'v', { type: 'flow' as never }, 'type');
    // Values whose written keyword the parser would accept are refused before anything is written too.
    refusedPlain(views('  view v {\n  }\n'), 'v', { type: 'dynamic ' as never }, 'type');
    refusedPlain(views('  view v {\n  }\n'), 'v', { type: ['dynamic'] as never }, 'type');
  });

  it('a conversion of a view in a file with unrecoverable text outside the view is a plain refusal on type', () => {
    refusedPlain({ 'v.c4': `${SPEC}views {\n  view v {\n    include *\n  }\n}\n]]\n` }, 'v', { type: 'dynamic' }, 'type');
  });

  it('a conversion whose new of names an element declared twice is a plain refusal on target', () => {
    const spec = SPEC.replace('  app -> other\n', '  dup = system\n  app -> other\n');
    refusedPlain({ ...views('  dynamic view d {\n    include *\n  }\n', spec), 'w.c4': 'model {\n  dup = system\n}\n' }, 'd', { type: 'element', target: 'dup' }, 'target');
  });
});

describe('INV-3 for conversion (R056)', SLOW, () => {
  it('clearing of in the patch that changes the type keeps a comment between its tokens (review G7)', () => {
    const files = views('  view v of /* keep */ app {\n    include *\n  }\n');
    expect(converted(files, 'v', { type: 'dynamic', target: null })['v.c4'])
      .toBe(views('  dynamic view v /* keep */ {\n    include *\n  }\n')['v.c4']);
  });

  it('a tab before a leftover of: the one clause item, on target', () => {
    const files = views('  view v\tof app {\n    include *\n  }\n');
    expect(incompatible(files, 'v', { type: 'dynamic' }, 'target').incompatible).toEqual([item(files, 'v.c4', 'clause', 'of app')]);
  });

  it('a BOM + CRLF file keeps the BOM, the CRLF and the header-line comment', () => {
    const source = `﻿${SPEC.replaceAll('\n', '\r\n')}views {\r\n  view v { // header\r\n    include *\r\n  }\r\n}\r\n`;
    const after = converted({ 'v.c4': source }, 'v', { type: 'dynamic' })['v.c4'];
    expect(after).toBe(source.replace('  view v { // header', '  dynamic view v { // header'));
  });
});

describe('the extends cycle of the final declaration (review G2)', SLOW, () => {
  /** `p extends v` is dead while `v` is dynamic: an element view's extends links only to an element view. */
  const files = views('  dynamic view v {\n    include app\n  }\n  view p extends v {\n    include *\n  }\n  view q {\n    include *\n  }\n');

  it('{ type: element, extends: p } would make p → v live and close v → p → v: refused on extends', () => {
    refusedPlain(files, 'v', { type: 'element', extends: 'p' }, 'extends');
  });

  it('{ type: element, extends: p } where p and q extend each other: a cycle of other views, refused on extends', () => {
    const cycle = views('  dynamic view v {\n    include *\n  }\n  view p extends q {\n    include *\n  }\n  view q extends p {\n    include *\n  }\n');
    refusedPlain(cycle, 'v', { type: 'element', extends: 'p' }, 'extends');
  });

  it('{ type: element, extends: q } closes no cycle and is written', () => {
    expect(converted(files, 'v', { type: 'element', extends: 'q' })['v.c4'])
      .toBe(files['v.c4']!.replace('  dynamic view v {', '  view v extends q {'));
  });
});
