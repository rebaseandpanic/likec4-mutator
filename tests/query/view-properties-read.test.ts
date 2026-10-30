/**
 * The view properties `order`, `routing` and `variant`, and the routing of
 * `autoLayout` (lc4m-15.32.1 US-3, D181, P13; rows 6, 7): own values, read
 * from their first occurrence; an invalid `order` read as the literal
 * written, with LikeC4's applicability.
 *
 * Expected values come from LikeC4 1.60.0's parse of the same text
 * (`parsedViews`, `expectViewsAgreeWithLikeC4`), its diagnostics, and the
 * input text itself.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { computedViews, expectValidLikeC4, expectViewsAgreeWithLikeC4, parsedViews } from '../helpers/likec4-model.js';

/** Every `.c4` file of a fixture workspace. */
function readWorkspace(name: string): Record<string, string> {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  return Object.fromEntries(readdirSync(root).sort().map((file) => [file, readFileSync(join(root, file), 'utf8')]));
}

const SPEC = `specification {
  element e
}
model {
  a = e
}
`;

/** One file with `views` written as given. */
const withViews = (views: string): Record<string, string> => ({ 'm.c4': `${SPEC}views {\n${views}}\n` });

/** LikeC4's parsed view `id` of `files`. */
async function lc4View(files: Record<string, string>, id: string) {
  const entry = (await parsedViews(files)).find((p) => p.view.id === id);
  expect(entry, `LikeC4 parses view ${id}`).toBeDefined();
  return entry!.view;
}

describe('own view properties (row 6)', () => {
  it.each(['styles-catalog', 'styles-flows'])('%s: every view agrees with LikeC4 on order, routing and variant', async (fixture) => {
    const files = readWorkspace(fixture);
    // FX-P: valid, and every deployment view computes nodes.
    await expectValidLikeC4(files);
    const views = LikeC4Mutator.fromFiles(files).listViews();
    const computed = await computedViews(files);
    for (const view of views.filter((v) => v.type === 'deployment')) expect(computed[view.id!]?.nodes.length, view.id!).toBeGreaterThan(0);
    // P: the fixture writes each property.
    expect(views.some((v) => v.order !== undefined)).toBe(true);
    expect(views.some((v) => v.routing !== undefined) || views.some((v) => v.rules.some((r) => r.autoLayout?.routing))).toBe(true);
    await expectViewsAgreeWithLikeC4(views, files);
  });

  it('reads order, routing, variant and autoLayout routing as written', async () => {
    const files = withViews(`  view v {
    order 3
    routing ortho
    include *
    autoLayout LeftRight 10 20 ortho
  }
  view w {
    routing spline
    include *
  }
  dynamic view d {
    variant sequence
    include a
  }
  dynamic view f {
    variant diagram
    include a
  }
`);
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    const v = mutator.getView('v')!;
    expect([v.order, v.routing, v.variant]).toEqual([{ value: 3, inModel: true }, 'ortho', undefined]);
    expect(v.rules.find((r) => r.kind === 'autoLayout')!.autoLayout).toEqual({ direction: 'LeftRight', rankSep: 10, nodeSep: 20, routing: 'ortho' });
    expect(mutator.getView('w')!.routing).toBe('spline');
    expect([mutator.getView('d')!.variant, mutator.getView('f')!.variant]).toEqual(['sequence', 'diagram']);
    expect((await lc4View(files, 'v')).order).toBe(3);
    await expectViewsAgreeWithLikeC4(mutator.listViews(), files);
  });

  it('reads the first of a repeated order', async () => {
    const files = withViews(`  view v {
    order 2
    order 5
    include *
  }
`);
    expect((await lc4View(files, 'v')).order).toBe(2);
    expect(LikeC4Mutator.fromFiles(files).getView('v')!.order).toEqual({ value: 2, inModel: true });
  });

  it.each([
    ['the property only', '    routing ortho\n    include *\n    autoLayout TopBottom\n', 'ortho', 'ortho'],
    ['an autoLayout routing only', '    include *\n    autoLayout TopBottom ortho\n', undefined, 'ortho'],
    ['both', '    routing spline\n    include *\n    autoLayout TopBottom ortho\n', 'spline', 'spline'],
  ])('own routing with %s; LikeC4 uses the property, else the last autoLayout', async (_, body, own, effective) => {
    const files = withViews(`  view v {\n${body}  }\n`);
    await expectValidLikeC4(files);
    expect(LikeC4Mutator.fromFiles(files).getView('v')!.routing).toBe(own);
    expect((await lc4View(files, 'v')).routing).toBe(effective);
  });

  it('reports only the own properties of a view that extends another', async () => {
    const files = withViews(`  view parent {
    order 4
    routing ortho
    include *
  }
  view child extends parent {
    include a
  }
`);
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.getView('parent')!.order).toEqual({ value: 4, inModel: true });
    const child = mutator.getView('child')!;
    expect([child.order, child.routing]).toEqual([undefined, undefined]);
    expect((await lc4View(files, 'child')).order).toBeUndefined();
  });
});

describe('an invalid order: the literal written and LikeC4\'s applicability (row 7)', () => {
  /** The view `v` with `order` written as in rationale §4b, four-space indentation. */
  const LAYOUTS: Array<[string, string, number | undefined, boolean]> = [
    ['order -1; alone on its line', '  view v {\n    order -1;\n    include *\n  }\n', -1, true],
    ['order -1 include * } on one line', '  view v {\n    order -1 include * }\n', -1, true],
    ['order 1.5 include * } on one line', '  view v {\n    order 1.5 include * }\n', 1.5, true],
    ['order 1.5 }', '  view v {\n    order 1.5 }\n', 1.5, false],
    ['the keyword and -1 on two lines', '  view v {\n    order\n    -1\n    include *\n  }\n', -1, true],
    ['the keyword and 1.5 on two lines', '  view v {\n    order\n    1.5\n    include *\n  }\n', 1.5, true],
    ['a block comment before -1', '  view v {\n    order /* c */ -1\n    include *\n  }\n', -1, true],
    ['a line comment before -1', '  view v {\n    order // c\n    -1\n    include *\n  }\n', -1, true],
    ['no literal', '  view v {\n    order include *\n  }\n', undefined, true],
    ['a lexer error before the literal', '  view v {\n    order % 3\n    include *\n  }\n', 3, true],
    ['a comment holding "order-" after the keyword', '  view v {\n    order/*order-*/ 2\n    include *\n  }\n', 2, true],
    ['an unsafe integer', '  view v {\n    order 9007199254740992\n    include *\n  }\n', 9007199254740992, true],
  ];

  it.each(LAYOUTS)('%s', async (_, views, written, followedByInclude) => {
    const files = withViews(views);
    const view = LikeC4Mutator.fromFiles(files).getView('v')!;
    // The literal as written; none when no literal follows the keyword.
    expect(view.order?.value, 'value').toBe(written);
    // Applicability: whether LikeC4's parse holds an order for the view.
    const lc4 = await lc4View(files, 'v');
    expect(view.order?.inModel ?? false, 'inModel').toBe(lc4.order !== undefined);
    // Syntax after the literal still reads.
    if (followedByInclude) expect(view.rules.map((r) => r.kind)).toContain('include');
  });

  it('applies the unsigned value after a comment, as LikeC4 does, and drops the other negative and fractional layouts', async () => {
    const applied = await Promise.all(LAYOUTS.map(async ([, views]) => (await lc4View(withViews(views), 'v')).order));
    // P (oracle facts the cases above rely on): only the comment layouts keep an order.
    expect(applied).toEqual([undefined, undefined, undefined, undefined, undefined, undefined, 1, 1, undefined, 3, 2, undefined]);
  });
});

describe('every order of one document reads its own literal', () => {
  it('after comments holding numbers, a long comment and at the end of the file', () => {
    const long = `/* ${'7 '.repeat(2000)}*/`;
    const files = withViews(
      [
        '  view v1 {\n    order 3\n    include *\n  }\n',
        '  view v2 {\n    order /* 9 */ -2\n    include *\n  }\n',
        `  view v3 {\n    // 8\n    order ${long}\n    1.5\n    include *\n  }\n`,
        '  view v4 {\n    order 12 }\n',
      ].join(''),
    );
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(['v1', 'v2', 'v3', 'v4'].map((id) => mutator.getView(id)!.order?.value)).toEqual([3, -2, 1.5, 12]);
    expect(mutator.listViews().map((v) => [v.id, v.order?.value])).toEqual([
      ['v1', 3],
      ['v2', -2],
      ['v3', 1.5],
      ['v4', 12],
    ]);
  });
});
