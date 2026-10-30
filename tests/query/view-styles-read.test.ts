/**
 * Structured view rules (lc4m-15.32.1 US-1, US-2): `style` rules with their
 * targets, fields and notation; groups with their props and nested rules;
 * `rank`; `includeAncestors`; references to global definitions; the path
 * of every rule at every depth (rows 2–4).
 *
 * Expected values come from LikeC4 1.60.0's parse of the same files
 * (`parsedViews`, compared field by field through
 * `expectRulesAgreeWithLikeC4`), its computed views and linker
 * (`computedViews`, `linkedCatalogueReferences`), its diagnostics, the
 * container kind table of the plan (P4) and the input text itself.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import type { ViewInfo, ViewRuleInfo } from '../../src/query/types.js';
import {
  computedViews,
  expectRulesAgreeWithLikeC4,
  expectValidLikeC4,
  linkedCatalogueReferences,
  parsedViews,
  validateLikeC4,
} from '../helpers/likec4-model.js';

/** Every `.c4` file of a fixture workspace. */
function readWorkspace(name: string): Record<string, string> {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  return Object.fromEntries(readdirSync(root).sort().map((file) => [file, readFileSync(join(root, file), 'utf8')]));
}

const FIXTURES = ['styles-catalog', 'styles-flows'] as const;

/** Every rule of `rules`, groups' rules included, depth first. */
function flatten(rules: ViewRuleInfo[]): ViewRuleInfo[] {
  return rules.flatMap((rule) => [rule, ...flatten(rule.rules ?? [])]);
}

/**
 * FX-P: the fixture is valid, and every deployment view computes a
 * nonempty node set that holds each node a `style` rule of it targets.
 */
async function fixturePreconditions(files: Record<string, string>, views: ViewInfo[]): Promise<void> {
  await expectValidLikeC4(files);
  const computed = await computedViews(files);
  for (const view of views.filter((v) => v.type === 'deployment')) {
    const nodes = computed[view.id!]?.nodes ?? [];
    expect(nodes.length, `${view.id} computes nodes`).toBeGreaterThan(0);
    for (const rule of view.rules.filter((r) => r.kind === 'style')) {
      for (const target of rule.targets ?? []) {
        if (target.expression.type !== 'element') continue;
        const ref = target.expression.ref.target as { deployment?: string } | null;
        expect(nodes, `${view.id}: styled ${target.text}`).toContain(ref?.deployment);
      }
    }
  }
}

/** The `FqnExpr` target forms of US-1, as the library reports them. */
const TARGET_FORMS = [
  'wildcard',
  'element',
  'element children',
  'element descendants',
  'element expanded',
  'elementKind =',
  'elementKind !=',
  'elementTag =',
  'elementTag !=',
] as const;

/** The alternatives of the grammar's `StyleProperty` that the library reports (`sizing` is not reported, D188). */
const STYLE_FIELDS = ['color', 'shape', 'border', 'opacity', 'icon', 'iconColor', 'multiple', 'size', 'padding', 'textSize', 'iconSize', 'iconPosition'];

/** The form of a target expression, in the terms of {@link TARGET_FORMS}. */
function formOf(rule: ViewRuleInfo): string[] {
  return (rule.targets ?? []).map(({ expression: e }) => {
    switch (e.type) {
      case 'wildcard':
        return 'wildcard';
      case 'element':
        return e.selector ? `element ${e.selector}` : 'element';
      case 'elementKind':
        return `elementKind ${e.operator}`;
      case 'elementTag':
        return `elementTag ${e.operator}`;
    }
  });
}

describe('style rules (row 2)', () => {
  it.each(FIXTURES)('%s: every style rule of every view equals LikeC4\'s parse field by field', async (fixture) => {
    const files = readWorkspace(fixture);
    const views = LikeC4Mutator.fromFiles(files).listViews();
    await fixturePreconditions(files, views);
    await expectRulesAgreeWithLikeC4(views, files);
    // Scope: deployment-view targets are deployment references, element and dynamic view targets element references.
    for (const view of views) {
      for (const rule of flatten(view.rules).filter((r) => r.kind === 'style')) {
        for (const target of rule.targets ?? []) {
          if (target.expression.type !== 'element') continue;
          const resolved = target.expression.ref.target;
          expect(resolved, `${view.id}: ${target.text}`).not.toBeNull();
          if (view.type === 'deployment') expect(resolved, `${view.id}: ${target.text}`).toHaveProperty('deployment');
          else expect(typeof resolved, `${view.id}: ${target.text}`).toBe('string');
        }
      }
    }
  });

  it('covers every target form in element and dynamic views, and every style field, across the fixtures', () => {
    const views = FIXTURES.flatMap((fixture) => LikeC4Mutator.fromFiles(readWorkspace(fixture)).listViews());
    const styles = (type: ViewInfo['type']): ViewRuleInfo[] =>
      views.filter((v) => v.type === type).flatMap((v) => flatten(v.rules).filter((r) => r.kind === 'style'));
    for (const type of ['element', 'dynamic'] as const) {
      const forms = new Set(styles(type).flatMap(formOf));
      expect(TARGET_FORMS.filter((form) => !forms.has(form)), `${type} views: target forms missing`).toEqual([]);
    }
    // Deployment-view styles target nodes and instances only.
    expect(new Set(styles('deployment').flatMap(formOf))).toEqual(new Set(['element']));
    const all = [...styles('element'), ...styles('dynamic'), ...styles('deployment')];
    const fields = new Set(all.flatMap((r) => Object.keys(r.style ?? {})));
    expect(STYLE_FIELDS.filter((field) => !fields.has(field)), 'style fields missing').toEqual([]);
    expect(fields.has('sizing'), 'sizing is not reported').toBe(false);
    expect(all.some((r) => /\bsizing\b/.test(r.text)), 'a style rule writes sizing').toBe(true);
    const icons = all.map((r) => (r.style as { icon?: string } | undefined)?.icon).filter((i) => i !== undefined);
    expect(icons.some((i) => i === 'none'), 'icon none').toBe(true);
    expect(icons.some((i) => /^https:/.test(i!)), 'icon URI').toBe(true);
    expect(icons.some((i) => /^[a-z]+:[a-z]/.test(i!) && !/^https:/.test(i!)), 'library icon').toBe(true);
    expect(all.some((r) => r.notation !== undefined), 'a notation').toBe(true);
  });
});

const SPEC = `specification {
  element e
  deploymentNode zone
}
`;

const MODEL = `model {
  a = e {
    b = e
  }
  d = e
}
deployment {
  zone z {
    ai = instanceOf a
  }
}
`;

const GLOBALS = `global {
  predicateGroup pg {
    include a
  }
  dynamicPredicateGroup dg {
    include a
  }
  style st * {
    color red
  }
  styleGroup sg {
    style a {
      color blue
    }
  }
  predicateGroup onlyPredicate {
    include d
  }
  predicateGroup emptyGroup {
  }
}
`;

const VIEWS = `views {
  view v {
    include *
    group 'Outer' {
      color red
      border dashed
      opacity 30%
      include a
      group {
        group 'Inner' {
          exclude d
          global predicate pg
        }
      }
    }
    group 'Props only' {
      color amber
    }
    rank {
      a, d
    }
    rank min {
      a, d
    }
    global predicate pg
    global predicate dg
    global style st
    global style sg
    global style onlyPredicate
    global predicate emptyGroup
  }
  dynamic view dv {
    include a
    global predicate dg
  }
  deployment view dep {
    include z.ai
    includeAncestors true
  }
}
`;

describe('an empty notation (row 2)', () => {
  it('is dropped, as LikeC4 drops it', async () => {
    const files = { 'm.c4': `${SPEC}${MODEL}views {\n  view v {\n    include *\n    style * {\n      notation ''\n    }\n  }\n}\n` };
    await expectValidLikeC4(files);
    const lc4 = (await parsedViews(files)).find((p) => p.view.id === 'v')!;
    expect('notation' in (lc4.view.rules[lc4.prepended.length + 1] as Record<string, unknown>)).toBe(false);
    const rule = LikeC4Mutator.fromFiles(files).getView('v')!.rules[1]!;
    expect(rule.kind).toBe('style');
    expect('notation' in rule).toBe(false);
  });
});

describe('groups, rank, includeAncestors and global references (row 3)', () => {
  const files = { 'm.c4': `${SPEC}${MODEL}${GLOBALS}${VIEWS}` };
  const read = (id: string): ViewInfo => LikeC4Mutator.fromFiles(files).getView(id)!;

  it('reports groups at every depth with paths, index in the enclosing list, title and props as written', () => {
    const rules = read('v').rules;
    const outer = rules[1]!;
    expect([outer.kind, outer.index, outer.path, outer.title, outer.color, outer.border, outer.opacity]).toEqual([
      'group',
      1,
      [1],
      'Outer',
      'red',
      'dashed',
      '30%',
    ]);
    expect(outer.rules!.map((r) => [r.kind, r.index, r.path])).toEqual([
      ['include', 0, [1, 0]],
      ['group', 1, [1, 1]],
    ]);
    const untitled = outer.rules![1]!;
    expect(untitled.title).toBeUndefined();
    const inner = untitled.rules![0]!;
    expect([inner.kind, inner.index, inner.path, inner.title]).toEqual(['group', 0, [1, 1, 0], 'Inner']);
    expect(inner.rules!.map((r) => [r.kind, r.index, r.path, r.text])).toEqual([
      ['exclude', 0, [1, 1, 0, 0], 'exclude d'],
      ['globalPredicate', 1, [1, 1, 0, 1], 'global predicate pg'],
    ]);
    const propsOnly = rules[2]!;
    expect([propsOnly.title, propsOnly.color, propsOnly.rules]).toEqual(['Props only', 'amber', []]);
    // Top-level indices and paths are positions in the view's list.
    expect(rules.map((r) => r.path)).toEqual(rules.map((_, i) => [i]));
  });

  it('reports a rank value only when written, its targets, and the includeAncestors boolean', () => {
    const ranks = read('v').rules.filter((r) => r.kind === 'rank');
    expect(ranks.map((r) => [r.value, r.targets!.map((t) => [t.text, t.expression])])).toEqual([
      [undefined, [['a', { type: 'element', ref: { text: 'a', target: 'a' } }], ['d', { type: 'element', ref: { text: 'd', target: 'd' } }]]],
      ['min', [['a', { type: 'element', ref: { text: 'a', target: 'a' } }], ['d', { type: 'element', ref: { text: 'd', target: 'd' } }]]],
    ]);
    expect(read('dep').rules.filter((r) => r.kind === 'includeAncestors').map((r) => r.value)).toEqual([true]);
  });

  it('resolves global references as LikeC4 links them, by the type the place accepts', async () => {
    const linked = (await linkedCatalogueReferences(files, { globalReferences: true })).filter((r) => r.role === 'global-reference');
    const reported = ['v', 'dv'].flatMap((id) => flatten(read(id).rules).filter((r) => r.global !== undefined));
    // Literal resolution of each case (written order), the linker agreeing.
    expect(reported.map((r) => [r.global!.text, r.global!.target])).toEqual([
      ['pg', { type: 'predicateGroup', name: 'pg' }], // in a group of an element view
      ['pg', { type: 'predicateGroup', name: 'pg' }], // element view → predicate group
      ['dg', null], // element view → dynamic predicate group
      ['st', { type: 'style', name: 'st' }], // global style → style
      ['sg', { type: 'styleGroup', name: 'sg' }], // global style → style group
      ['onlyPredicate', null], // global style naming only a predicate group
      ['emptyGroup', { type: 'predicateGroup', name: 'emptyGroup' }], // a hand-written empty group
      ['dg', { type: 'dynamicPredicateGroup', name: 'dg' }], // dynamic view → dynamic predicate group
    ]);
    const NAMESPACE = { predicateGroup: 'predicate', dynamicPredicateGroup: 'predicate', style: 'style', styleGroup: 'style' } as const;
    expect(linked.map((r) => [r.text, r.target])).toEqual(
      reported.map(({ global }) => [global!.text, global!.target && { global: { namespace: NAMESPACE[global!.target.type], name: global!.target.name } }]),
    );
  });
});

/** The container kind table (P4) for the containers of views: element, dynamic, deployment view and group (tests-rationale §3). */
const KT: Record<string, readonly string[]> = {
  element: ['include', 'exclude', 'globalPredicate', 'group', 'style', 'globalStyle', 'autoLayout', 'rank'],
  dynamic: ['include', 'globalPredicate', 'style', 'globalStyle', 'autoLayout'],
  deployment: ['include', 'exclude', 'style', 'autoLayout', 'includeAncestors'],
  group: ['include', 'exclude', 'globalPredicate', 'group'],
};

/** The rule kind of a rule as LikeC4 parses it (the keys its parser writes). */
function lc4Kind(rule: Record<string, unknown>): string {
  if ('include' in rule) return 'include';
  if ('exclude' in rule) return 'exclude';
  if ('predicateId' in rule) return 'globalPredicate';
  if ('styleId' in rule) return 'globalStyle';
  if ('groupRules' in rule) return 'group';
  if ('rank' in rule) return 'rank';
  if ('includeAncestors' in rule) return 'includeAncestors';
  if ('direction' in rule) return 'autoLayout';
  if ('targets' in rule) return 'style';
  throw new Error(`unknown rule ${JSON.stringify(rule)}`);
}

describe('container kinds, INV-4 exceptions and a broken neighbour (row 4)', () => {
  it('covers every legal (container, kind) pair of views and groups in LikeC4\'s parse of the fixtures', async () => {
    const pairs = new Set<string>();
    const collect = (container: string, rules: unknown[]): void => {
      for (const rule of rules as Array<Record<string, unknown>>) {
        const kind = lc4Kind(rule);
        pairs.add(`${container} ${kind}`);
        if (kind === 'group') collect('group', rule.groupRules as unknown[]);
      }
    };
    for (const fixture of FIXTURES) {
      for (const entry of await parsedViews(readWorkspace(fixture))) collect(entry.view._type, entry.view.rules.slice(entry.prepended.length));
    }
    const legal = Object.entries(KT).flatMap(([container, kinds]) => kinds.map((kind) => `${container} ${kind}`));
    expect([...pairs].sort()).toEqual(legal.sort());
  });

  const EXCEPTIONS = {
    'm.c4': `${SPEC}${MODEL}views {
  view v {
    include *
    style a {
      opacity 40%
      size large
      icon ./icons/a.svg
      sizing fixed
      color red
    }
    style * {
    }
    rank {
      a, d
    }
  }
  deployment view dep {
    include z.ai
    includeAncestors true
    includeAncestors false
  }
}
`,
  };

  it('reports each INV-4 exception as written, LikeC4 parsing it otherwise', async () => {
    await expectValidLikeC4(EXCEPTIONS);
    const mutator = LikeC4Mutator.fromFiles(EXCEPTIONS);
    const [, written, empty, rank] = mutator.getView('v')!.rules;
    // D18 written forms (opacity, icon path); a long size token in its short spelling, as for element styles; sizing not reported.
    expect(written!.style).toEqual({ opacity: '40%', size: 'lg', icon: './icons/a.svg', color: 'red' });
    // `style * { }`: no fields, no notation.
    expect([empty!.style, empty!.notation, formOf(empty!)]).toEqual([{}, undefined, ['wildcard']]);
    // A rank without a value.
    expect(rank!.value).toBeUndefined();
    // includeAncestors written twice: both reported.
    expect(mutator.getView('dep')!.rules.filter((r) => r.kind === 'includeAncestors').map((r) => r.value)).toEqual([true, false]);
    // LikeC4's side of the same text.
    const lc4 = Object.fromEntries((await parsedViews(EXCEPTIONS)).map((p) => [p.view.id, p.view.rules as Array<Record<string, unknown>>]));
    expect(lc4.v![1]).toMatchObject({ style: { opacity: 40, size: 'lg', sizing: 'fixed', color: 'red' } });
    expect(lc4.v![3]).toMatchObject({ rank: 'same' });
    expect(lc4.dep!.filter((r) => 'includeAncestors' in r)).toEqual([{ includeAncestors: true }, { includeAncestors: false }]);
    // The labelled exceptions are exactly what differs: the full comparison passes.
    await expectRulesAgreeWithLikeC4(mutator.listViews(), EXCEPTIONS);
  });

  it('reads the rules of a valid file next to an unparsable one', async () => {
    const valid = { 'm.c4': `${SPEC}${MODEL}${GLOBALS}${VIEWS}` };
    const broken = { ...valid, 'z.c4': 'views {\n  view x {\n    style {\n' };
    // P: the second file is broken for LikeC4.
    expect((await validateLikeC4(broken)).some((m) => m.startsWith('z.c4'))).toBe(true);
    expect(LikeC4Mutator.fromFiles(broken).getView('v')!.rules).toEqual(LikeC4Mutator.fromFiles(valid).getView('v')!.rules);
  });

  it('reads and writes next to a file holding a nameless global definition', () => {
    const valid = { 'm.c4': `${SPEC}${MODEL}${GLOBALS}${VIEWS}` };
    const mutator = LikeC4Mutator.fromFiles({ ...valid, 'z.c4': 'global {\n  style {\n  }\n}\n' });
    const styles = mutator.getGlobals().styles;
    expect(styles.filter((d) => d.file === 'z.c4').map((d) => d.name)).toEqual(['']);
    expect(styles.filter((d) => d.file === 'm.c4')).toEqual(LikeC4Mutator.fromFiles(valid).getGlobals().styles);
    expect(mutator.addViewRule('v', { kind: 'include', expression: 'd' })).toEqual({ changedFiles: ['m.c4'] });
  });

  it('reads and writes next to a file holding a nameless global reference', () => {
    const valid = { 'm.c4': `${SPEC}${MODEL}${GLOBALS}${VIEWS}` };
    const mutator = LikeC4Mutator.fromFiles({ ...valid, 'y.c4': 'views {\n  view w {\n    include *\n    global style\n  }\n}\n' });
    expect(mutator.getView('w')!.rules[1]!.global).toEqual({ text: '', target: null });
    expect(mutator.addViewRule('v', { kind: 'include', expression: 'd' })).toEqual({ changedFiles: ['m.c4'] });
  });
});
