/**
 * The `global { }` blocks through the public read `getGlobals` (lc4m-15.32.1
 * US-5, D182; row 10): every predicate group, dynamic predicate group,
 * global style and style group, as written, with `declarationCount` per
 * namespace, and the references inside resolved as LikeC4 links them.
 *
 * Expected values come from LikeC4 1.60.0's parse of the same files
 * (`expectGlobalsAgreeWithLikeC4`: per document and merged, with its
 * `Duplicate …` diagnostics), its linker (`linkedCatalogueReferences`), the
 * container kind table of the plan (P4) and the input text itself.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import type { GlobalsInfo, ViewElementExpression, ViewPredicateItem, ViewRuleInfo } from '../../src/query/types.js';
import { expectGlobalsAgreeWithLikeC4, expectValidLikeC4, linkedCatalogueReferences, validateLikeC4 } from '../helpers/likec4-model.js';

/** Every `.c4` file of a fixture workspace. */
function readWorkspace(name: string): Record<string, string> {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  return Object.fromEntries(readdirSync(root).sort().map((file) => [file, readFileSync(join(root, file), 'utf8')]));
}

const FIXTURES = ['styles-catalog', 'styles-flows'] as const;

/**
 * The oracle's references written inside the `global { }` blocks of `files`
 * (the references to global definitions excluded), by position: LikeC4
 * classifies them by their places since lc4m-15.32.1 (D184, INV-7).
 */
async function referencesInGlobals(files: Record<string, string>) {
  const blocks = new Map<string, Array<{ offset: number; end: number }>>();
  for (const [file, text] of Object.entries(files)) {
    for (const match of text.matchAll(/^global\s*\{/gm)) {
      const close = text.indexOf('\n}', match.index);
      blocks.set(file, [...(blocks.get(file) ?? []), { offset: match.index, end: close === -1 ? text.length : close }]);
    }
  }
  const linked = (await linkedCatalogueReferences(files)).filter(
    (r) => r.role !== 'global-reference' && (blocks.get(r.file) ?? []).some((b) => b.offset <= r.offset && r.offset < b.end),
  );
  // P: the selection is not empty, so the comparison below checks something.
  expect(linked.length, 'references inside global blocks').toBeGreaterThan(0);
  return linked;
}

/** Every definition of `globals`, with its type. */
function definitions(globals: GlobalsInfo) {
  return [
    ...globals.predicateGroups.map((d) => ({ type: 'predicateGroup', ...d })),
    ...globals.dynamicPredicateGroups.map((d) => ({ type: 'dynamicPredicateGroup', ...d })),
    ...globals.styles.map((d) => ({ type: 'style', ...d })),
    ...globals.styleGroups.map((d) => ({ type: 'styleGroup', ...d })),
  ];
}

/** The references written in an element expression, in source order. */
function expressionReferences(e: ViewElementExpression): Array<{ text: string; target: unknown }> {
  return e.type === 'element' ? [e.ref] : [];
}

/** The references of a predicate item, in source order: the expression's, then a `navigateTo`. */
function itemReferences(item: ViewPredicateItem): Array<{ text: string; target: unknown }> {
  const e = item.expression;
  const refs =
    e.type === 'direct'
      ? [...expressionReferences(e.source), ...expressionReferences(e.target)]
      : e.type === 'incoming'
        ? expressionReferences(e.target)
        : e.type === 'outgoing'
          ? expressionReferences(e.source)
          : e.type === 'inOut'
            ? expressionReferences(e.element)
            : expressionReferences(e);
  const navigate = item.with?.navigateTo;
  return navigate ? [...refs, { text: navigate.text, target: navigate.target === null ? null : { view: navigate.target } }] : refs;
}

/** The references of a rule inside a global definition, in source order. */
function ruleReferences(rule: ViewRuleInfo): Array<{ text: string; target: unknown }> {
  return [...(rule.items ?? []).flatMap(itemReferences), ...(rule.targets ?? []).flatMap((t) => expressionReferences(t.expression))];
}

describe('getGlobals on the styles fixtures (row 10)', () => {
  it('Global sizing in local and merged definitions', async () => {
    const files = {
      'm.c4': `${SPEC}global {
  style sizingRule a { sizing fixed }
  styleGroup sizingGroup {
    style a { sizing auto }
  }
  predicateGroup sizingPredicate {
    include a with { sizing fixed }
  }
}
`,
    };
    await expectValidLikeC4(files);
    const globals = LikeC4Mutator.fromFiles(files).getGlobals();
    expect(globals.styles.find((style) => style.name === 'sizingRule')?.style.sizing).toBe('fixed');
    expect(globals.styleGroups.find((style) => style.name === 'sizingGroup')?.styles[0]?.style?.sizing).toBe('auto');
    expect(globals.predicateGroups.find((group) => group.name === 'sizingPredicate')?.predicates[0]?.items?.[0]?.with?.style)
      .toEqual({ sizing: 'fixed' });
    await expectGlobalsAgreeWithLikeC4(globals, files);
  });

  it.each(FIXTURES)('%s: equals LikeC4\'s parsed globals, per document and merged', async (fixture) => {
    const files = readWorkspace(fixture);
    // FX-P: valid.
    await expectValidLikeC4(files);
    const globals = LikeC4Mutator.fromFiles(files).getGlobals();
    expect(definitions(globals).length).toBeGreaterThan(0);
    await expectGlobalsAgreeWithLikeC4(globals, files);
  });

  it.each(FIXTURES)('%s: references inside the definitions resolve as LikeC4 links them', async (fixture) => {
    const files = readWorkspace(fixture);
    const globals = LikeC4Mutator.fromFiles(files).getGlobals();
    const linked = await referencesInGlobals(files);
    for (const file of Object.keys(files)) {
      const reported = definitions(globals)
        .filter((d) => d.file === file)
        .sort((a, b) => a.sourceRange.offset - b.sourceRange.offset)
        .flatMap((d) =>
          'predicates' in d
            ? d.predicates.flatMap(ruleReferences)
            : 'styles' in d
              ? d.styles.flatMap(ruleReferences)
              : d.targets.flatMap((t) => expressionReferences(t.expression)),
        );
      expect(reported, file).toEqual(linked.filter((r) => r.file === file).map((r) => ({ text: r.text, target: r.target })));
    }
  });

  it('covers every legal global-group pair of the container kind table, and the parts of a global style', () => {
    const all = FIXTURES.map((fixture) => LikeC4Mutator.fromFiles(readWorkspace(fixture)).getGlobals());
    const kinds = (lists: ViewRuleInfo[][]) => [...new Set(lists.flat().map((r) => r.kind))].sort();
    expect(kinds(all.flatMap((g) => g.predicateGroups.map((d) => d.predicates)))).toEqual(['exclude', 'include']);
    expect(kinds(all.flatMap((g) => g.dynamicPredicateGroups.map((d) => d.predicates)))).toEqual(['include']);
    expect(kinds(all.flatMap((g) => g.styleGroups.map((d) => d.styles)))).toEqual(['style']);
    const styles = all.flatMap((g) => g.styles);
    expect(styles.some((s) => s.targets.length > 1), 'several targets').toBe(true);
    expect(styles.some((s) => Object.keys(s.style).length > 1), 'several style fields').toBe(true);
    expect(styles.some((s) => s.notation !== undefined), 'a notation').toBe(true);
    // Paths of the rules inside groups.
    for (const g of all) {
      for (const d of [...g.predicateGroups, ...g.dynamicPredicateGroups]) expect(d.predicates.map((r) => r.path)).toEqual(d.predicates.map((_, i) => [i]));
      for (const d of g.styleGroups) expect(d.styles.map((r) => r.path)).toEqual(d.styles.map((_, i) => [i]));
    }
  });
});

const SPEC = `specification {
  element e
  deploymentNode zone
}
model {
  a = e
  shared = e
}
deployment {
  zone shared
}
`;

describe('duplicate, cross-namespace and empty definitions (row 10)', () => {
  it('reports a name written twice in its namespace for each definition, declarationCount 2', async () => {
    const files = { 'm.c4': `${SPEC}global {\n  predicateGroup g {\n    include a\n  }\n  predicateGroup g {\n    include shared\n  }\n}\n` };
    // P: LikeC4 reports the duplicate.
    expect((await validateLikeC4(files)).filter((m) => m.includes("Duplicate GlobalPredicateGroup or GlobalDynamicPredicateGroup name 'g'"))).toHaveLength(2);
    const globals = LikeC4Mutator.fromFiles(files).getGlobals();
    expect(globals.predicateGroups.map((d) => [d.name, d.declarationCount, d.predicates.length])).toEqual([
      ['g', 2, 1],
      ['g', 2, 1],
    ]);
    await expectGlobalsAgreeWithLikeC4(globals, files);
  });

  it('reports a name reused across namespaces once in each, declarationCount 1', async () => {
    const files = { 'm.c4': `${SPEC}global {\n  predicateGroup g {\n    include a\n  }\n  style g * {\n    color red\n  }\n}\n` };
    // P: no LikeC4 error.
    await expectValidLikeC4(files);
    const globals = LikeC4Mutator.fromFiles(files).getGlobals();
    expect(definitions(globals).map((d) => [d.type, d.name, d.declarationCount])).toEqual([
      ['predicateGroup', 'g', 1],
      ['style', 'g', 1],
    ]);
    await expectGlobalsAgreeWithLikeC4(globals, files);
  });

  it('reports an empty group as written', async () => {
    const files = { 'm.c4': `${SPEC}global {\n  predicateGroup empty {\n  }\n  styleGroup none {\n  }\n}\n` };
    const globals = LikeC4Mutator.fromFiles(files).getGlobals();
    expect([globals.predicateGroups.map((d) => [d.name, d.predicates]), globals.styleGroups.map((d) => [d.name, d.styles])]).toEqual([
      [['empty', []]],
      [['none', []]],
    ]);
    await expectGlobalsAgreeWithLikeC4(globals, files);
  });

  it('resolves a name that is both an element and a deployment node to the element', async () => {
    const files = { 'm.c4': `${SPEC}global {\n  predicateGroup g {\n    include shared\n  }\n}\n` };
    await expectValidLikeC4(files);
    const linked = await referencesInGlobals(files);
    expect(linked.map((r) => [r.text, r.target])).toEqual([['shared', { model: 'shared' }]]);
    const item = LikeC4Mutator.fromFiles(files).getGlobals().predicateGroups[0]!.predicates[0]!.items![0]!;
    expect(item.expression).toEqual({ type: 'element', ref: { text: 'shared', target: { model: 'shared' } } });
  });
});

describe('items recovered without an operand (lc4m-61 row 8)', () => {
  const SOURCE = `specification {
  element e
  relationship calls
  tag a
}
model {
  s = e
  q = e
}
global {
  predicateGroup pg {
    include ->, s
    exclude s, * where (not) and tag is #a, q
    exclude -> -> where kind is calls with { title 'x' }
    include -> where
    include -> with { }
    include * where not with { title 'y' }
    include ->,, q,
    include s where tag is #a
  }
  dynamicPredicateGroup dg {
    include ->, s
    include -> ->
    include * where not, q
    include -> -> with { title 'x' }
    include * where (not) and tag is #a
    include -> -> where kind is calls with { title 'x' }
    include q
  }
  predicateGroup other {
    exclude q
  }
  style plain s {
    color red
  }
}
`;
  type Content = Omit<ViewPredicateItem, 'text' | 'sourceRange'>;
  const EMPTY = { type: 'element' as const, ref: { text: '', target: null } };
  const INCOMING: Content = { expression: { type: 'incoming', target: EMPTY } };
  const IN_OUT: Content = { expression: { type: 'inOut', element: EMPTY } };
  const WILDCARD: Content = { expression: { type: 'wildcard' } };
  const element = (name: string): Content => ({ expression: { type: 'element', ref: { text: name, target: { model: name } } } });
  const s = element('s');
  const q = element('q');
  const A = { field: 'tag' as const, operator: 'is' as const, value: 'a' };

  /** `{ offset, end, line, column }` of `text` in the file, at or after `from`. */
  function rangeOf(text: string, from: number) {
    const offset = SOURCE.indexOf(text, from);
    expect(offset, text).toBeGreaterThanOrEqual(0);
    const before = SOURCE.slice(0, offset);
    return { offset, end: offset + text.length, line: before.split('\n').length - 1, column: offset - (before.lastIndexOf('\n') + 1) };
  }

  /** The rules of the group whose text starts with `head`: each its text and its items, in source order. */
  function rules(head: string, expected: Array<[string, Array<[string, Content]>]>): ViewRuleInfo[] {
    let cursor = SOURCE.indexOf(head) + head.length;
    return expected.map(([text, items], index) => {
      const sourceRange = rangeOf(text, cursor);
      const kind = text.startsWith('include') ? 'include' : 'exclude';
      let at = sourceRange.offset + kind.length;
      cursor = sourceRange.end;
      return {
        index, path: [index], kind, text, sourceRange,
        items: items.map(([itemText, content]) => {
          const range = rangeOf(itemText, at);
          at = range.end;
          return { text: itemText, sourceRange: range, ...content };
        }),
      };
    });
  }

  it('getGlobals reports them in both kinds of predicate group, with their neighbours', () => {
    const globals = LikeC4Mutator.fromFiles({ 'm.c4': SOURCE }).getGlobals();
    expect(globals.predicateGroups.map((g) => [g.name, g.declarationCount])).toEqual([['pg', 1], ['other', 1]]);
    expect(globals.predicateGroups[0]!.predicates).toStrictEqual(rules('predicateGroup pg {', [
      ['include ->, s', [['->', INCOMING], ['s', s]]],
      ['exclude s, * where (not) and tag is #a, q', [['s', s], ['* where (not) and tag is #a', { ...WILDCARD, where: { and: [A] } }], ['q', q]]],
      ["exclude -> -> where kind is calls with { title 'x' }", [
        ["-> -> where kind is calls with { title 'x' }", { ...IN_OUT, where: { field: 'kind', operator: 'is', value: 'calls' }, with: { title: 'x' } }],
      ]],
      ['include -> where', [['-> where', INCOMING]]],
      ['include -> with { }', [['-> with { }', { ...INCOMING, with: {} }]]],
      ["include * where not with { title 'y' }", [["* where not with { title 'y' }", { ...WILDCARD, with: { title: 'y' } }]]],
      ['include ->,, q,', [['->', INCOMING], ['q', q]]],
      ['include s where tag is #a', [['s where tag is #a', { ...s, where: A }]]],
    ]));
    expect(globals.dynamicPredicateGroups.map((g) => [g.name, g.declarationCount])).toEqual([['dg', 1]]);
    expect(globals.dynamicPredicateGroups[0]!.predicates).toStrictEqual(rules('dynamicPredicateGroup dg {', [
      ['include ->, s', [['->', INCOMING], ['s', s]]],
      ['include -> ->', [['-> ->', IN_OUT]]],
      ['include * where not, q', [['* where not', WILDCARD], ['q', q]]],
      ["include -> -> with { title 'x' }", [["-> -> with { title 'x' }", { ...IN_OUT, with: { title: 'x' } }]]],
      ['include * where (not) and tag is #a', [['* where (not) and tag is #a', { ...WILDCARD, where: { and: [A] } }]]],
      ["include -> -> where kind is calls with { title 'x' }", [
        ["-> -> where kind is calls with { title 'x' }", { ...IN_OUT, where: { field: 'kind', operator: 'is', value: 'calls' }, with: { title: 'x' } }],
      ]],
      ['include q', [['q', q]]],
    ]));
    expect(globals.predicateGroups[1]!.predicates).toStrictEqual(rules('predicateGroup other {', [['exclude q', [['q', q]]]]));
    expect(globals.styles).toMatchObject([
      { name: 'plain', declarationCount: 1, targets: [{ text: 's', sourceRange: rangeOf('s', SOURCE.indexOf('plain s') + 'plain '.length), ...s }], style: { color: 'red' } },
    ]);
    expect(globals.styleGroups).toEqual([]);
  });
});
