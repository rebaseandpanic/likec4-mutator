/**
 * Updating global definitions (lc4m-15.32.1 US-9, D187, D195, INV-10;
 * rows 39, 40 and 72): a global style patched in place, the rules of the
 * groups added, updated (a predicate replaced whole, a style patched) and
 * removed — never the last one; the kind table of the global groups.
 *
 * Expected values come from the spec and LikeC4 1.60.0: literal output
 * texts written by hand from the inputs, the computed views of views
 * referencing a definition compared with the same view with the new
 * definition written inline (CMP+), and `validateLikeC4`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import type { ViewRuleSpec } from '../../src/mutator/rule-specs.js';
import { computedViews, expectValidLikeC4, validateLikeC4 } from '../helpers/likec4-model.js';
import { expectSameComputedView, expectValidViewWrite, expectViewWriteOnInvalidInput } from '../helpers/view-writes.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

function readWorkspace(name: string): Files {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  return Object.fromEntries(readdirSync(root).sort().map((file) => [file, readFileSync(join(root, file), 'utf8')]));
}

/** `text` with `from` replaced by `to`; `from` must occur exactly once. */
function replacedOnce(text: string, from: string, to: string): string {
  expect(text.split(from).length, `'${from}' once`).toBe(2);
  return text.replace(from, to);
}

/** Every read the writes are checked against (BI). */
function reads(mutator: LikeC4Mutator): string {
  return JSON.stringify([mutator.listViews(), mutator.listViewsBlocks(), mutator.getGlobals()]);
}

/** BI: `write` throws an `InvalidWriteError` on `field`; the sources and the reads are unchanged. */
function expectRejected(mutator: LikeC4Mutator, field: string, write: () => unknown): void {
  const sources = mutator.serialize();
  const before = reads(mutator);
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, field).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(mutator.serialize()).toEqual(sources);
  expect(reads(mutator)).toBe(before);
}

const MODEL = `specification {
  element e
}
model {
  app = e {
    api = e
    db = e
    web = e
    web -> api
  }
}
`;
const GLOBAL = `global {
  predicateGroup pg {
    include app.api
  }
  predicateGroup two {
    include app.api
    include app.db
  }
  dynamicPredicateGroup dg {
    include app.api
  }
  style hot app.api {
    color red
    // kept
    opacity 40%
    notation 'Hot'
  }
  styleGroup sg {
    style app.api {
      color green
    }
  }
}
`;
const VIEWS = `views {
  view pv {
    global predicate pg
  }
  view tv {
    global predicate two
  }
  dynamic view dv {
    app.web -> app.api
    global predicate dg
  }
  view sv {
    include app.*
    global style hot
  }
  view gv {
    include app.*
    global style sg
  }
}
`;
const FILES: Files = { 'm.c4': `${MODEL}${GLOBAL}${VIEWS}` };

/** The workspace with `global` replaced by `edit` of it. */
const withGlobal = (edit: (global: string) => string): Files => ({ 'm.c4': `${MODEL}${edit(GLOBAL)}${VIEWS}` });
/** A workspace holding the model and `views { <view> }` only (the expected texts of CMP+). */
const inline = (view: string): Files => ({ 'm.c4': `${MODEL}views {\n${view}}\n` });

describe('global style update and group rules (row 39)', SLOW, () => {
  it('the input is valid', async () => {
    await expectValidLikeC4(FILES);
    const views = await computedViews(FILES);
    expect([views.sv!.nodeDetails['app.api']!.color, views.gv!.nodeDetails['app.api']!.color]).toEqual(['red', 'green']);
  });

  it('updateGlobalStyle: targets replaced; the referencing view follows', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expect(mutator.updateGlobalStyle('hot', { targets: 'app.db' })).toEqual({ changedFiles: ['m.c4'] });
    expect(mutator.serialize()).toEqual(withGlobal((g) => replacedOnce(g, 'style hot app.api {', 'style hot app.db {')));
    const sv = (await computedViews(mutator.serialize())).sv!;
    expect([sv.nodeDetails['app.db']!.color, sv.nodeDetails['app.api']!.color]).toEqual(['red', 'primary']);
    await expectValidViewWrite(mutator, FILES);
  });

  it('updateGlobalStyle: fields merged, a comment kept, notation replaced and removed', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.updateGlobalStyle('hot', { style: { color: 'amber', shape: 'cylinder', opacity: null }, notation: 'Warm' });
    expect(mutator.serialize()).toEqual(
      withGlobal((g) =>
        replacedOnce(g, "    color red\n    // kept\n    opacity 40%\n    notation 'Hot'\n", "    color amber\n    // kept\n    notation 'Warm'\n    shape cylinder\n"),
      ),
    );
    const after = mutator.serialize();
    const [referenced, expected] = await Promise.all([
      computedViews(after),
      computedViews(inline("  view sv {\n    include app.*\n    style app.api {\n      color amber\n      shape cylinder\n      notation 'Warm'\n    }\n  }\n")),
    ]);
    const api = referenced.sv!.nodeDetails['app.api']!;
    expect([api.color, api.shape, api.notation]).toEqual(['amber', 'cylinder', 'Warm']);
    expect(referenced.sv!.nodeDetails).toEqual(expected.sv!.nodeDetails);
    mutator.updateGlobalStyle('hot', { notation: null });
    expect((await computedViews(mutator.serialize())).sv!.nodeDetails['app.api']!.notation ?? null).toBeNull();
    await expectValidViewWrite(mutator, FILES);
  });

  it('updateGlobalRule replaces a predicate whole: a kind change', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expect(mutator.updateGlobalRule('predicateGroup', 'two', { index: 1, text: 'include app.db' }, { kind: 'exclude', expression: 'app.db' })).toEqual({
      changedFiles: ['m.c4'],
    });
    expect(mutator.serialize()).toEqual(withGlobal((g) => replacedOnce(g, '    include app.api\n    include app.db\n', '    include app.api\n    exclude app.db\n')));
    await expectSameComputedView(mutator.serialize(), inline('  view tv {\n    include app.api\n    exclude app.db\n  }\n'), 'tv');
    await expectValidViewWrite(mutator, FILES);
  });

  it("updateGlobalRule changes the group's last predicate without emptying it: an expression change", async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.updateGlobalRule('predicateGroup', 'pg', { index: 0 }, { kind: 'include', expression: 'app.db, app.web' });
    expect(mutator.serialize()).toEqual(withGlobal((g) => replacedOnce(g, '  predicateGroup pg {\n    include app.api\n', '  predicateGroup pg {\n    include app.db, app.web\n')));
    expect(mutator.getGlobals().predicateGroups.find((g) => g.name === 'pg')!.predicates.map((p) => p.text)).toEqual(['include app.db, app.web']);
    const pv = (await computedViews(mutator.serialize())).pv!;
    expect([...pv.nodes].sort()).toEqual(['app.db', 'app.web']);
    await expectSameComputedView(mutator.serialize(), inline('  view pv {\n    include app.db, app.web\n  }\n'), 'pv');
    await expectValidViewWrite(mutator, FILES);
  });

  it('a dynamic predicate group: a rule replaced and one added; the dynamic view follows', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.updateGlobalRule('dynamicPredicateGroup', 'dg', { index: 0 }, { kind: 'include', expression: 'app.web' });
    mutator.addGlobalRule('dynamicPredicateGroup', 'dg', { kind: 'include', expression: 'app.db' });
    expect(mutator.serialize()).toEqual(
      withGlobal((g) => replacedOnce(g, '  dynamicPredicateGroup dg {\n    include app.api\n', '  dynamicPredicateGroup dg {\n    include app.web\n    include app.db\n')),
    );
    await expectSameComputedView(mutator.serialize(), inline('  dynamic view dv {\n    app.web -> app.api\n    include app.web\n    include app.db\n  }\n'), 'dv');
    await expectValidViewWrite(mutator, FILES);
  });

  it('a style group: a rule patched, one added and one of two removed; the view follows', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.updateGlobalRule('styleGroup', 'sg', { index: 0 }, { kind: 'style', style: { color: 'amber' } });
    mutator.addGlobalRule('styleGroup', 'sg', { kind: 'style', targets: 'app.db', style: { color: 'red' } });
    const added = withGlobal((g) =>
      replacedOnce(g, '    style app.api {\n      color green\n    }\n', '    style app.api {\n      color amber\n    }\n    style app.db {\n      color red\n    }\n'),
    );
    expect(mutator.serialize()).toEqual(added);
    const [referenced, expected] = await Promise.all([
      computedViews(mutator.serialize()),
      computedViews(inline('  view gv {\n    include app.*\n    style app.api {\n      color amber\n    }\n    style app.db {\n      color red\n    }\n  }\n')),
    ]);
    expect([referenced.gv!.nodeDetails['app.api']!.color, referenced.gv!.nodeDetails['app.db']!.color]).toEqual(['amber', 'red']);
    expect(referenced.gv!.nodeDetails).toEqual(expected.gv!.nodeDetails);
    // Removing one of two is accepted.
    mutator.removeGlobalRule('styleGroup', 'sg', { index: 1, text: 'style app.db {\n      color red\n    }' });
    expect(mutator.serialize()).toEqual(withGlobal((g) => replacedOnce(g, '      color green\n', '      color amber\n')));
    await expectValidViewWrite(mutator, FILES);
  });

  it('a predicate group: one of two removed is accepted; the last rule of each group type is not (NE)', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.removeGlobalRule('predicateGroup', 'two', { index: 0 });
    expect(mutator.serialize()).toEqual(withGlobal((g) => replacedOnce(g, '  predicateGroup two {\n    include app.api\n    include app.db\n', '  predicateGroup two {\n    include app.db\n')));
    await expectValidViewWrite(mutator, FILES);
    expectRejected(mutator, 'address', () => mutator.removeGlobalRule('predicateGroup', 'two', { index: 0 }));
    expectRejected(mutator, 'address', () => mutator.removeGlobalRule('predicateGroup', 'pg', { index: 0 }));
    expectRejected(mutator, 'address', () => mutator.removeGlobalRule('dynamicPredicateGroup', 'dg', { index: 0 }));
    expectRejected(mutator, 'address', () => mutator.removeGlobalRule('styleGroup', 'sg', { index: 0 }));
  });

  it('an invalid replacement or patch is rejected, the group keeping its rule', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, 'rule.expression', () => mutator.updateGlobalRule('predicateGroup', 'pg', { index: 0 }, { kind: 'include', expression: 'nope' }));
    expectRejected(mutator, 'rule.style.color', () => mutator.updateGlobalRule('styleGroup', 'sg', { index: 0 }, { kind: 'style', style: { color: 'nocolor' } }));
    expectRejected(mutator, 'patch.targets', () => mutator.updateGlobalStyle('hot', { targets: 'nope' }));
    expectRejected(mutator, 'patch.style.color', () => mutator.updateGlobalStyle('hot', { style: { color: 'nocolor' } }));
    expectRejected(mutator, 'patch.notation', () => mutator.updateGlobalStyle('hot', { notation: 'a\nb' }));
    expectRejected(mutator, 'patch.kind', () => mutator.updateGlobalStyle('hot', { kind: 'style' } as never));
    expect(mutator.getGlobals().predicateGroups.find((g) => g.name === 'pg')!.predicates.map((p) => p.text)).toEqual(['include app.api']);
  });
});

describe('the kind table of global groups, addresses (row 40)', () => {
  const OTHER_KINDS: ViewRuleSpec[] = [
    { kind: 'group', rules: [{ kind: 'include', expression: 'app.api' }] },
    { kind: 'rank', targets: 'app.api, app.db' },
    { kind: 'includeAncestors', value: true },
    { kind: 'globalPredicate', name: 'pg' },
    { kind: 'globalStyle', name: 'hot' },
  ];

  it('a predicate group takes include and exclude', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.addGlobalRule('predicateGroup', 'pg', { kind: 'exclude', expression: 'app.db' });
    mutator.addGlobalRule('predicateGroup', 'pg', { kind: 'include', expression: 'app.web' }, { before: { index: 0 } });
    expect(mutator.getGlobals().predicateGroups.find((g) => g.name === 'pg')!.predicates.map((p) => p.text)).toEqual([
      'include app.web',
      'include app.api',
      'exclude app.db',
    ]);
  });

  it.each([...OTHER_KINDS, { kind: 'style', targets: 'app.api' } as ViewRuleSpec].map((rule) => [rule.kind, rule] as const))(
    'a predicate group rejects %s on rule.kind',
    (_, rule) => {
      const mutator = LikeC4Mutator.fromFiles(FILES);
      expectRejected(mutator, 'rule.kind', () => mutator.addGlobalRule('predicateGroup', 'pg', rule));
    },
  );

  it.each([...OTHER_KINDS, { kind: 'exclude', expression: 'app.db' } as ViewRuleSpec, { kind: 'style', targets: 'app.api' } as ViewRuleSpec].map(
    (rule) => [rule.kind, rule] as const,
  ))('a dynamic predicate group rejects %s on rule.kind', (_, rule) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, 'rule.kind', () => mutator.addGlobalRule('dynamicPredicateGroup', 'dg', rule));
    expectRejected(mutator, 'rule.kind', () => mutator.updateGlobalRule('dynamicPredicateGroup', 'dg', { index: 0 }, rule as never));
  });

  it.each([...OTHER_KINDS, { kind: 'include', expression: 'app.db' } as ViewRuleSpec].map((rule) => [rule.kind, rule] as const))(
    'a style group rejects %s on rule.kind',
    (_, rule) => {
      const mutator = LikeC4Mutator.fromFiles(FILES);
      expectRejected(mutator, 'rule.kind', () => mutator.addGlobalRule('styleGroup', 'sg', rule));
    },
  );

  it('rejects an unknown or ambiguous definition, an invalid type, and rules of a global style', () => {
    const files = { ...FILES, 'twice.c4': 'global {\n  predicateGroup pg {\n    include app.db\n  }\n}\n' };
    const mutator = LikeC4Mutator.fromFiles(files);
    expectRejected(mutator, 'name', () => mutator.addGlobalRule('predicateGroup', 'nope', { kind: 'include', expression: 'app' }));
    expectRejected(mutator, 'name', () => mutator.addGlobalRule('predicateGroup', 'pg', { kind: 'include', expression: 'app' }));
    expectRejected(mutator, 'name', () => mutator.removeGlobalRule('dynamicPredicateGroup', 'pg', { index: 0 }));
    expectRejected(mutator, 'name', () => mutator.updateGlobalStyle('sg', { notation: 'x' }));
    expectRejected(mutator, 'type', () => mutator.addGlobalRule('bogus' as never, 'two', { kind: 'include', expression: 'app' }));
    expectRejected(mutator, 'type', () => mutator.addGlobalRule('style', 'hot', { kind: 'style', targets: 'app' }));
    expectRejected(mutator, 'address.index', () => mutator.updateGlobalRule('predicateGroup', 'two', { index: 2 }, { kind: 'include', expression: 'app' }));
    expectRejected(mutator, 'address.text', () => mutator.removeGlobalRule('predicateGroup', 'two', { index: 0, text: 'include app.db' }));
    expectRejected(mutator, 'before.index', () => mutator.addGlobalRule('predicateGroup', 'two', { kind: 'include', expression: 'app' }, { before: { index: 9 } }));
  });
});

describe('global writes on an input with an unrelated LikeC4 error (row 72)', SLOW, () => {
  const INVALID = {
    ...readWorkspace('views-catalog'),
    'broken.c4': 'model {\n  x -> ghost\n}\n',
    'refs.c4': "global {\n  predicateGroup pg2 {\n    include shop\n  }\n  styleGroup sg2 {\n    style shop {\n      color red\n    }\n  }\n}\nviews 'Refs' {\n  view refs {\n    global predicate pg2\n    global style sg2\n  }\n}\n",
  };

  it('a merge patch of a global style and a predicate replaced, introducing no error', async () => {
    // P: the input has a LikeC4 error and parses; the groups are referenced.
    expect((await validateLikeC4(INVALID)).some((m) => m.startsWith('broken.c4'))).toBe(true);
    expect((await computedViews(INVALID)).refs!.nodeDetails['shop']!.color).toBe('red');
    const mutator = LikeC4Mutator.fromFiles(INVALID);
    expect(mutator.updateGlobalStyle('faded', { style: { color: 'muted' } })).toEqual({ changedFiles: ['spec.c4'] });
    expect(mutator.updateGlobalRule('predicateGroup', 'pg2', { index: 0 }, { kind: 'include', expression: 'shop, customer' })).toEqual({ changedFiles: ['refs.c4'] });
    expect(mutator.serialize()).toEqual({
      ...INVALID,
      'spec.c4': replacedOnce(INVALID['spec.c4']!, '  style faded * {\n    opacity 40%\n  }\n', '  style faded * {\n    opacity 40%\n    color muted\n  }\n'),
      'refs.c4': replacedOnce(INVALID['refs.c4']!, '    include shop\n', '    include shop, customer\n'),
    });
    const globals = mutator.getGlobals();
    expect(globals.styles.find((s) => s.name === 'faded')!.style).toEqual({ opacity: '40%', color: 'muted' });
    expect(globals.predicateGroups.find((g) => g.name === 'pg2')!.predicates.map((p) => p.text)).toEqual(['include shop, customer']);
    await expectViewWriteOnInvalidInput(mutator, INVALID);
  });
});
