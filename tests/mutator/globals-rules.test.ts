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
function expectRejected(mutator: LikeC4Mutator, field: string | RegExp, write: () => unknown): void {
  const sources = mutator.serialize();
  const before = reads(mutator);
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, String(field)).toBeInstanceOf(InvalidWriteError);
  if (typeof field === 'string') expect((error as InvalidWriteError).field).toBe(field);
  else expect((error as InvalidWriteError).field).toMatch(field);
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
    expect(mutator.updateGlobalRule('styleGroup', 'sg', { index: 0 }, { kind: 'style', style: { color: 'amber' } })).toEqual({ changedFiles: ['m.c4'] });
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
    expect(mutator.removeGlobalRule('styleGroup', 'sg', { index: 1, text: 'style app.db {\n      color red\n    }' })).toEqual({ changedFiles: ['m.c4'] });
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

  it('a style group rule: targets replaced; the view follows', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expect(mutator.updateGlobalRule('styleGroup', 'sg', { index: 0 }, { kind: 'style', targets: 'app.db' })).toEqual({ changedFiles: ['m.c4'] });
    expect(mutator.serialize()).toEqual(withGlobal((g) => replacedOnce(g, '    style app.api {\n      color green\n', '    style app.db {\n      color green\n')));
    expect((await computedViews(mutator.serialize())).gv!.nodeDetails['app.db']!.color).toBe('green');
    await expectValidViewWrite(mutator, FILES);
  });

  it('a write into a file that would not parse is refused on the input that addresses the text', () => {
    // A stray `}` after the views block: the file has a syntax error before any write.
    const broken: Files = { 'm.c4': `${MODEL}${GLOBAL}${VIEWS}}\n` };
    const mutator = LikeC4Mutator.fromFiles(broken);
    const globals = mutator.getGlobals();
    expect([globals.styles.map((d) => d.name), globals.styleGroups.map((d) => d.name), globals.predicateGroups.map((d) => d.name)]).toEqual([['hot'], ['sg'], ['pg', 'two']]);
    expectRejected(mutator, 'patch.targets', () => mutator.updateGlobalStyle('hot', { targets: 'app.db' }));
    expectRejected(mutator, 'rule.targets', () => mutator.updateGlobalRule('styleGroup', 'sg', { index: 0 }, { kind: 'style', targets: 'app.db' }));
    // A patch of style fields only: the refusal names the rule, not an input it was not given.
    expectRejected(mutator, /^rule(?!\.targets)/, () => mutator.updateGlobalRule('styleGroup', 'sg', { index: 0 }, { kind: 'style', style: { color: 'amber' } }));
    expectRejected(mutator, 'rule.expression', () => mutator.updateGlobalRule('predicateGroup', 'two', { index: 0 }, { kind: 'exclude', expression: 'app.api' }));
    expectRejected(mutator, 'rule.expression', () => mutator.addGlobalRule('predicateGroup', 'two', { kind: 'include', expression: 'app.web' }));
    expectRejected(mutator, 'rule.expression', () => mutator.addGlobalRule('predicateGroup', 'two', { kind: 'exclude', expression: 'app.web' }));
    expectRejected(mutator, 'rule.targets', () => mutator.addGlobalRule('styleGroup', 'sg', { kind: 'style', targets: 'app.db', style: { color: 'red' } }));
    expectRejected(mutator, 'address', () => mutator.removeGlobalRule('predicateGroup', 'two', { index: 0 }));
    // One of the inputs addGlobalPredicateGroup documents.
    expectRejected(mutator, /^(name|file)$/, () => mutator.addGlobalPredicateGroup('h', [{ kind: 'include', expression: 'app' }], { file: 'm.c4' }));
  });

  it('an invalid replacement or patch is rejected, the group keeping its rule', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, 'rule.expression', () => mutator.updateGlobalRule('predicateGroup', 'pg', { index: 0 }, { kind: 'include', expression: 'nope' }));
    expectRejected(mutator, 'rule.style.color', () => mutator.updateGlobalRule('styleGroup', 'sg', { index: 0 }, { kind: 'style', style: { color: 'nocolor' } }));
    expectRejected(mutator, 'patch.targets', () => mutator.updateGlobalStyle('hot', { targets: 'nope' }));
    expectRejected(mutator, 'patch.style.color', () => mutator.updateGlobalStyle('hot', { style: { color: 'nocolor' } }));
    expectRejected(mutator, 'patch.notation', () => mutator.updateGlobalStyle('hot', { notation: { txt: 'a\nb' } }));
    expectRejected(mutator, 'patch.kind', () => mutator.updateGlobalStyle('hot', { kind: 'style' } as never));
    expectRejected(mutator, 'patch', () => mutator.updateGlobalStyle('hot', null as never));
    expectRejected(mutator, 'patch', () => mutator.updateGlobalStyle('hot', 5 as never));
    expect(mutator.getGlobals().predicateGroups.find((g) => g.name === 'pg')!.predicates.map((p) => p.text)).toEqual(['include app.api']);
  });
});

it('Global style and group notation patches', SLOW, async () => {
  const m = LikeC4Mutator.fromFiles({
    'm.c4': `specification { element service }
model { a = service b = service }
global {
  style namedLegend a {
    notation """Existing named""" // named comment
    color amber
  }
  styleGroup legends {
    style a {
      notation '''Existing group''' // group comment
      color green
    }
    style b { notation 'Neighbour legend' color red }
  }
}
views {
  view namedView { include a, b global style namedLegend }
  view groupedView { include a, b global style legends }
}\n`,
  });
  m.updateGlobalStyle('namedLegend', { notation: 'Named\nMarkdown' });
  m.updateGlobalRule('styleGroup', 'legends', { index: 0 }, { kind: 'style', notation: 'Group still Markdown' });
  expect(m.serialize()['m.c4']).toMatch(/notation """\n\s+Named\n\s+Markdown\n\s+""" \/\/ named comment/);
  expect(m.serialize()['m.c4']).toMatch(/notation '''\n\s+Group still Markdown\n\s+''' \/\/ group comment/);
  const first = await computedViews(m.serialize());
  expect(first.namedView!.nodeDetails.a).toMatchObject({ notation: 'Named\nMarkdown', color: 'amber' });
  expect(first.groupedView!.nodeDetails.a).toMatchObject({ notation: 'Group still Markdown', color: 'green' });
  m.updateGlobalStyle('namedLegend', { notation: { txt: 'Ordinary named legend' } });
  m.updateGlobalRule('styleGroup', 'legends', { index: 0 }, { kind: 'style', notation: { md: 'Explicit **Markdown**' } });
  expect(m.serialize()['m.c4']).toContain("notation 'Ordinary named legend' // named comment");
  expect(m.getGlobals().styleGroups[0]!.styles[0]).toMatchObject({ notation: 'Explicit **Markdown**' });
  const second = await computedViews(m.serialize());
  expect(second.namedView!.nodeDetails.a?.notation).toBe('Ordinary named legend');
  expect(second.groupedView!.nodeDetails.a?.notation).toBe('Explicit **Markdown**');
  m.updateGlobalStyle('namedLegend', { notation: null });
  m.updateGlobalRule('styleGroup', 'legends', { index: 0 }, { kind: 'style', notation: null });
  const files = m.serialize();
  expect(files['m.c4']).toContain('// named comment\n');
  expect(files['m.c4']).toContain('// group comment\n');
  expect(files['m.c4']).toContain("style b { notation 'Neighbour legend' color red }");
  const cleared = await computedViews(files);
  expect(cleared.namedView!.nodeDetails.a?.notation ?? null).toBeNull();
  expect(cleared.groupedView!.nodeDetails.a?.notation ?? null).toBeNull();
  expect(cleared.groupedView!.nodeDetails.b).toEqual(first.groupedView!.nodeDetails.b);
  await expectValidLikeC4(files);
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
    expect(mutator.addGlobalRule('predicateGroup', 'pg', { kind: 'exclude', expression: 'app.db' })).toEqual({ changedFiles: ['m.c4'] });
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
    expectRejected(mutator, 'address.index', () => mutator.removeGlobalRule('predicateGroup', 'two', { index: -1 }));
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

  it('a global predicate written next to unresolved references, one inside a predicate group, introducing no error', async () => {
    const files = { ...INVALID, 'ghost.c4': 'global {\n  predicateGroup pg3 {\n    include ghost\n  }\n}\n' };
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.addViewRule('refs', { kind: 'globalPredicate', name: 'coreServices' })).toEqual({ changedFiles: ['refs.c4'] });
    expect(mutator.serialize()).toEqual({
      ...files,
      'refs.c4': replacedOnce(files['refs.c4']!, '    global style sg2\n', '    global style sg2\n    global predicate coreServices\n'),
    });
    await expectViewWriteOnInvalidInput(mutator, files);
  });
});

describe('deployment targets in global predicates (row 73, FR-002, INV-9)', SLOW, () => {
  const SPEC = 'specification {\n  element e\n  deploymentNode node\n}\n';
  const MODEL = 'model {\n  app = e {\n    api = e\n  }\n  other = e\n  other -> app\n}\ndeployment {\n  node prod {\n    node vm {\n      i = instanceOf app\n    }\n  }\n}\n';
  const VIEWS =
    'views {\n  view ev {\n    include other\n    global predicate g\n  }\n  view gv {\n    include other\n    group {\n      global predicate g\n    }\n  }\n' +
    '  dynamic view dv {\n    other -> app\n    global predicate d\n  }\n}\n';
  /** The workspace with the global block `global` (its definitions, as written). */
  const files = (global: string, views = VIEWS): Files => ({ 'm.c4': `${SPEC}${MODEL}global {\n${global}}\n${views}` });
  const GROUPS = '  predicateGroup g {\n    include app\n  }\n  dynamicPredicateGroup d {\n    include app\n  }\n';
  const FILES = files(GROUPS);
  const ALL = ['dv', 'ev', 'gv'];
  const computedIds = async (f: Files): Promise<string[]> => Object.keys(await computedViews(f)).filter((id) => ALL.includes(id)).sort();

  it('the input is valid and every view is computed', async () => {
    await expectValidLikeC4(FILES);
    expect(await computedIds(FILES)).toEqual(ALL);
  });

  // Each rejected write, the field, and the hand-written text it would produce, with the view LikeC4 would lose.
  const REJECTED: Array<[string, (m: LikeC4Mutator) => unknown, string, Files, string]> = [
    [
      'updateGlobalRule to a node',
      (m) => m.updateGlobalRule('predicateGroup', 'g', { index: 0 }, { kind: 'include', expression: 'prod' }),
      'rule.expression',
      files(GROUPS.replace('    include app\n  }\n  dynamic', '    include prod\n  }\n  dynamic')),
      'ev',
    ],
    [
      'updateGlobalRule to a node by a later segment',
      (m) => m.updateGlobalRule('predicateGroup', 'g', { index: 0 }, { kind: 'include', expression: 'prod.vm' }),
      'rule.expression',
      files(GROUPS.replace('    include app\n  }\n  dynamic', '    include prod.vm\n  }\n  dynamic')),
      'gv',
    ],
    [
      'addGlobalRule of an instance to a predicate group',
      (m) => m.addGlobalRule('predicateGroup', 'g', { kind: 'exclude', expression: 'prod.vm.i' }),
      'rule.expression',
      files(GROUPS.replace('    include app\n  }\n  dynamic', '    include app\n    exclude prod.vm.i\n  }\n  dynamic')),
      'ev',
    ],
    [
      'addGlobalRule of a node to a dynamic predicate group',
      (m) => m.addGlobalRule('dynamicPredicateGroup', 'd', { kind: 'include', expression: 'prod.vm' }),
      'rule.expression',
      files(`${GROUPS.replace(/    include app\n  }\n$/, '    include app\n    include prod.vm\n  }\n')}`),
      'dv',
    ],
    [
      'updateGlobalRule to an element through an instance',
      (m) => m.updateGlobalRule('predicateGroup', 'g', { index: 0 }, { kind: 'include', expression: 'prod.vm.i.api' }),
      'rule.expression',
      files(GROUPS.replace('    include app\n  }\n  dynamic', '    include prod.vm.i.api\n  }\n  dynamic')),
      'ev',
    ],
    [
      'addGlobalRule of a relation to an element through an instance to a predicate group',
      (m) => m.addGlobalRule('predicateGroup', 'g', { kind: 'include', expression: 'other -> prod.vm.i.api' }),
      'rule.expression',
      files(GROUPS.replace('    include app\n  }\n  dynamic', '    include app\n    include other -> prod.vm.i.api\n  }\n  dynamic')),
      'gv',
    ],
    [
      'addGlobalRule of an element through an instance to a dynamic predicate group',
      (m) => m.addGlobalRule('dynamicPredicateGroup', 'd', { kind: 'include', expression: 'prod.vm.i.api.*' }),
      'rule.expression',
      files(`${GROUPS.replace(/    include app\n  }\n$/, '    include app\n    include prod.vm.i.api.*\n  }\n')}`),
      'dv',
    ],
    [
      'addGlobalPredicateGroup with a node',
      (m) => m.addGlobalPredicateGroup('h', [{ kind: 'include', expression: 'prod' }]),
      'predicates[0].expression',
      files(`${GROUPS}  predicateGroup h {\n    include prod\n  }\n`, VIEWS.replace('    global predicate g\n  }\n  view gv', '    global predicate h\n  }\n  view gv')),
      'ev',
    ],
    [
      'addGlobalDynamicPredicateGroup with a node',
      (m) => m.addGlobalDynamicPredicateGroup('h', [{ kind: 'include', expression: 'prod' }]),
      'predicates[0].expression',
      files(`${GROUPS}  dynamicPredicateGroup h {\n    include prod\n  }\n`, VIEWS.replace('    global predicate d\n', '    global predicate h\n')),
      'dv',
    ],
  ];

  it.each(REJECTED)('%s is rejected; LikeC4 would stop computing the view', async (_, write, field, handWritten, lost) => {
    // P: LikeC4 1.60.0 computes no such view from the hand-written text.
    expect(await computedIds(handWritten)).not.toContain(lost);
    const m = LikeC4Mutator.fromFiles(FILES);
    expectRejected(m, field, () => write(m));
    expect(await computedIds(m.serialize())).toEqual(ALL);
  });

  it.each([
    ['updateGlobalRule to an element', (m: LikeC4Mutator) => m.updateGlobalRule('predicateGroup', 'g', { index: 0 }, { kind: 'include', expression: 'other' }), files(GROUPS.replace('    include app\n  }\n  dynamic', '    include other\n  }\n  dynamic'))],
    ['addGlobalRule of an element to a dynamic predicate group', (m: LikeC4Mutator) => m.addGlobalRule('dynamicPredicateGroup', 'd', { kind: 'include', expression: 'other' }), files(GROUPS.replace(/    include app\n  }\n$/, '    include app\n    include other\n  }\n'))],
    [
      'updateGlobalRule to the logical element of an instance',
      (m: LikeC4Mutator) => m.updateGlobalRule('predicateGroup', 'g', { index: 0 }, { kind: 'include', expression: 'app.api' }),
      files(GROUPS.replace('    include app\n  }\n  dynamic', '    include app.api\n  }\n  dynamic')),
    ],
  ] as const)('control: %s is accepted, and every view is computed', async (_, write, expected) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    write(m);
    expect(m.serialize()).toEqual(expected);
    expect(await computedIds(m.serialize())).toEqual(ALL);
    await expectValidViewWrite(m, FILES);
  });

  const WITH_HP = files(
    `${GROUPS}  predicateGroup hp {\n    include prod\n  }\n  predicateGroup hi {\n    include prod.vm.i.api\n  }\n  predicateGroup hm {\n    include other\n  }\n` +
      '  dynamicPredicateGroup hdi {\n    include prod.vm.i.api\n  }\n  dynamicPredicateGroup hdr {\n    include other -> prod.vm.i.api\n  }\n' +
      '  predicateGroup hr {\n    include other -> prod.vm.i.api\n  }\n  style hp app {\n    color red\n  }\n',
  );
  /** The workspace text with `global predicate <name>` written after the global predicate of view `id`. */
  const withRule = (text: string, id: 'ev' | 'gv' | 'dv', name: string): string => {
    const [anchor, indent] = ({ ev: ['    global predicate g\n  }\n  view gv', '    '], gv: ['      global predicate g\n', '      '], dv: ['    global predicate d\n', '    '] } as const)[id];
    const first = `${anchor.split('\n')[0]}\n`;
    return text.replace(anchor, `${first}${indent}global predicate ${name}\n${anchor.slice(first.length)}`);
  };
  const PLACES = {
    ev: { into: {}, address: { index: 1 } },
    gv: { into: { into: { path: [1] } }, address: { path: [1, 0] } },
    dv: { into: {}, address: { index: 0 } },
  } as const;

  it.each([
    ['a node', 'a view', 'ev', 'hp'],
    ['a node', 'a group of a view', 'gv', 'hp'],
    ['an element through an instance', 'a view', 'ev', 'hi'],
    ['an element through an instance', 'a group of a view', 'gv', 'hi'],
    ['an element through an instance', 'a dynamic view', 'dv', 'hdi'],
    ['a relation to an element through an instance', 'a view', 'ev', 'hr'],
  ] as const)('a global predicate to a hand-written group with %s is rejected in %s', async (_, __, id, name) => {
    // P: LikeC4 1.60.0 stops computing the view when the reference is written by hand.
    expect(await computedIds({ 'm.c4': withRule(WITH_HP['m.c4']!, id, name) })).not.toContain(id);
    const { into, address } = PLACES[id];
    const m = LikeC4Mutator.fromFiles(WITH_HP);
    expectRejected(m, 'rule.name', () => m.addViewRule(id, { kind: 'globalPredicate', name }, into));
    expectRejected(m, 'rule.name', () => m.replaceViewRule(id, address, { kind: 'globalPredicate', name }));
    expectRejected(m, 'patch.name', () => m.updateViewRule(id, address, { kind: 'globalPredicate', name }));
    expectRejected(m, 'rule.rules[0].name', () => m.addViewRule(id === 'dv' ? 'ev' : id, { kind: 'group', rules: [{ kind: 'globalPredicate', name: id === 'dv' ? 'hi' : name }] }));
    expect(await computedIds(m.serialize())).toEqual(ALL);
  });

  it.each([
    ['a model-only group', 'ev', 'hm'],
    ['a dynamic group with a relation to an element through an instance', 'dv', 'hdr'],
  ] as const)('control: a global predicate to %s is accepted', async (_, id, name) => {
    const m = LikeC4Mutator.fromFiles(WITH_HP);
    m.addViewRule(id, { kind: 'globalPredicate', name });
    expect(m.serialize()['m.c4']).toBe(withRule(WITH_HP['m.c4']!, id, name));
    expect(await computedIds(m.serialize())).toEqual(ALL);
    await expectValidViewWrite(m, WITH_HP);
  });

  it('control: a global style rule named like a hand-written predicate group with a node is accepted', async () => {
    const m = LikeC4Mutator.fromFiles(WITH_HP);
    m.addViewRule('ev', { kind: 'globalStyle', name: 'hp' });
    expect(m.serialize()['m.c4']).toBe(replacedOnce(WITH_HP['m.c4']!, '    global predicate g\n  }\n  view gv', '    global predicate g\n    global style hp\n  }\n  view gv'));
    expect(await computedIds(m.serialize())).toEqual(ALL);
    await expectValidViewWrite(m, WITH_HP);
  });

  it('control: a global style named like a predicate group with a node is accepted (separate namespaces)', async () => {
    const styled = (name: string): Files =>
      files(
        `${GROUPS}  predicateGroup hp {\n    include prod\n  }\n  style hp other {\n    color red\n  }\n  style h other {\n    color green\n  }\n`,
        VIEWS.replace('    global predicate g\n  }\n  view gv', `    global predicate g\n    global style ${name}\n  }\n  view gv`),
      );
    const before = styled('h');
    await expectValidLikeC4(before);
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.updateViewRule('ev', { index: 2 }, { kind: 'globalStyle', name: 'hp' })).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual(styled('hp'));
    const computed = await computedViews(m.serialize());
    expect(computed.ev!.nodeDetails['other']!.color).toBe('red');
    expect(await computedIds(m.serialize())).toEqual(ALL);
    await expectValidViewWrite(m, before);
  });
});
