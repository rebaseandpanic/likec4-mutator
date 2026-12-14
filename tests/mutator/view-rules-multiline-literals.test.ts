/**
 * Multi-line literals under rule and view writes (lc4m-64 US-6, SC-006,
 * OQ-4; rows 48–51 of the test matrix): `moveViewRule` carries the range of
 * the rule's node, re-indents its structural lines with the file's line
 * ending and keeps every multi-line literal of the rule and its nested
 * rules byte for byte; comments outside the range follow the released
 * removal; `moveView` to another file keeps the literals byte for byte;
 * `updateView({ folder })` within one file keeps the released
 * normalisation; the released rule writes keep the literals of their
 * neighbours.
 *
 * Expected values are written by hand: the bodies below with their
 * structural line breaks in the file's line ending and the literals
 * substituted as written, the titles LikeC4 shows, and the field paths of
 * the released rejections.
 */
import { describe, expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator } from '../../src/index.js';
import { computedViews, expectValidLikeC4, type LikeC4ComputedGroup } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;
type Eol = '\n' | '\r\n';
const EOLS = ['\n', '\r\n'] as const;

const MODEL = `specification {
  element service
}
model {
  a = service
  b = service
  c = service
}
`;

/**
 * The literals of the fixtures for a file with `eol` line breaks: `OUTER`
 * and `NOTES` with the file's line ending, `INNER` with the other one
 * (mixed), `NOTATION` with the file's; the continuation lines of `OUTER`
 * and `INNER` are shorter than the indentation of their rule.
 */
function literals(eol: Eol): Record<string, string> {
  const other = eol === '\n' ? '\r\n' : '\n';
  return {
    OUTER: `Outer${eol}title`,
    INNER: `Inner${other}   title`,
    NOTES: `note one${eol}  note two`,
    NOTATION: `Line one${eol}  two`,
    // Both line endings in one literal, whatever the file's (review W4-W2).
    MIXED: 'Mixed\r\n  one\n   two',
  };
}

/** `text` (structural line breaks written as LF) with its line breaks as `eol` and each `@NAME@` replaced by the literal `NAME` as written. */
function written(text: string, eol: Eol): string {
  let result = text.replaceAll('\n', eol);
  for (const [name, value] of Object.entries(literals(eol))) result = result.replaceAll(`@${name}@`, value);
  return result;
}

/** The file of the view `v` with the body `body`. */
function view(body: string, eol: Eol): Files {
  return { 'm.c4': written(`${MODEL}views {\n  view v {\n${body}  }\n}\n`, eol) };
}

/**
 * The text of `text` outside the literals `names` of `eol`, and whether each
 * of them appears exactly once, byte for byte.
 */
function outsideLiterals(text: string, eol: Eol, names: readonly string[]): string {
  let rest = text;
  for (const name of names) {
    const value = `'${literals(eol)[name]!}'`;
    expect(rest.split(value).length, `the literal ${name} appears once, byte for byte`).toBe(2);
    rest = rest.replace(value, "''");
  }
  return rest;
}

/** Every structural line break of `text` (outside `names`) is `eol`. */
function expectStructuralEol(text: string, eol: Eol, names: readonly string[]): void {
  const rest = outsideLiterals(text, eol, names);
  if (eol === '\r\n') expect(/(?<!\r)\n/.test(rest), 'no bare LF outside the literals').toBe(false);
  else expect(rest.includes('\r'), 'no CR outside the literals').toBe(false);
}

/** The titles of every group LikeC4 computes for `v`, sorted. */
async function groupTitles(files: Files): Promise<string[]> {
  const titles: string[] = [];
  const walk = (groups: readonly LikeC4ComputedGroup[]): void => {
    for (const group of groups) {
      titles.push(group.title);
      walk(group.groups);
    }
  };
  walk((await computedViews(files)).v!.groups);
  return titles.sort();
}

const STYLE = "    style a {\n      color red\n      notation '@NOTATION@'\n    }\n";
const OUTER = "    group '@OUTER@' {\n      group '@INNER@' {\n        include b\n      }\n      include a with {\n        notes '@NOTES@'\n      }\n    }\n";
const G = "    group 'g' {\n      include c\n    }\n";
const BASE = `    include *\n${STYLE}${OUTER}${G}`;
const ALL = ['OUTER', 'INNER', 'NOTES', 'NOTATION'];

// ----- row 48 ---------------------------------------------------------------

describe('row 48: moveViewRule keeps the bytes of every multi-line literal', SLOW, () => {
  const MOVES: Array<[string, (m: LikeC4Mutator) => unknown, string]> = [
    ['a group with nested literals at the same depth', (m) => m.moveViewRule('v', { index: 2 }, [1]), `    include *\n${OUTER}${STYLE}${G}`],
    [
      'a group with nested literals into another group',
      (m) => m.moveViewRule('v', { index: 2 }, [3, 1]),
      `    include *\n${STYLE}    group 'g' {\n      include c\n      group '@OUTER@' {\n        group '@INNER@' {\n          include b\n        }\n        include a with {\n          notes '@NOTES@'\n        }\n      }\n    }\n`,
    ],
    [
      'a nested group out to the top level',
      (m) => m.moveViewRule('v', { path: [2, 0] }, [4]),
      `    include *\n${STYLE}    group '@OUTER@' {\n      include a with {\n        notes '@NOTES@'\n      }\n    }\n${G}    group '@INNER@' {\n      include b\n    }\n`,
    ],
    ['a top-level style with a multi-line notation', (m) => m.moveViewRule('v', { index: 1 }, [4]), `    include *\n${OUTER}${G}${STYLE}`],
    ['a neighbour of the literals', (m) => m.moveViewRule('v', { index: 3 }, [1]), `    include *\n${G}${STYLE}${OUTER}`],
  ];

  describe.each(EOLS)('in a file with %j line breaks', (eol) => {
    it.each(MOVES)('%s', async (_, move, body) => {
      const before = view(BASE, eol);
      const m = LikeC4Mutator.fromFiles(before);
      expect(move(m)).toEqual({ changedFiles: ['m.c4'] });
      const expected = view(body, eol);
      expect(m.serialize()).toEqual(expected);
      expectStructuralEol(expected['m.c4']!, eol, ALL);
      expect(await groupTitles(expected)).toEqual(await groupTitles(before));
      await expectValidLikeC4(expected);
    });

    const COMPACT = `    include *\n    group '@MIXED@' {\n      include b\n    }\n    group 'h' { include c }\n    group 'e' { }\n`;
    it.each([
      ['a compact group', [2, 1], `    include *\n    group 'h' {\n      include c\n      group '@MIXED@' {\n        include b\n      }\n    }\n    group 'e' { }\n`],
      ['an empty group', [3, 0], `    include *\n    group 'h' { include c }\n    group 'e' {\n      group '@MIXED@' {\n        include b\n      }\n    }\n`],
    ])('into %s, whose body the insertion lays out on lines', async (_, to, body) => {
      const before = view(COMPACT, eol);
      const m = LikeC4Mutator.fromFiles(before);
      expect(m.moveViewRule('v', { index: 1 }, to)).toEqual({ changedFiles: ['m.c4'] });
      const text = m.serialize()['m.c4']!;
      // (1) the structural lines end in the file's line ending; (2) the literal keeps its own bytes.
      expectStructuralEol(text, eol, ['MIXED']);
      expect(text).toContain(`'${literals(eol).MIXED!}'`);
      expect(m.serialize()).toEqual(view(body, eol));
      expect(await groupTitles(m.serialize())).toEqual(await groupTitles(before));
      await expectValidLikeC4(m.serialize());
    });
  });
});

// ----- row 49 ---------------------------------------------------------------

describe('row 49: moveViewRule carries the range of the rule; outside comments follow the released removal', SLOW, () => {
  const CASES: Array<[string, string, number, number[], string]> = [
    [
      'a rule alone on its lines with a // tail: its lines go with the tail, the comment above stays',
      "    include *\n    // above\n    group '@OUTER@' {\n      // inside\n      include a\n\n      include b\n    } // tail\n" + G,
      1,
      [3],
      "    include *\n    // above\n" + G + "    group '@OUTER@' {\n      // inside\n      include a\n\n      include b\n    }\n",
    ],
    [
      'a rule sharing its lines with other code: only its range goes, one space between the code left',
      "    include *\n    include a group '@OUTER@' {\n      include b\n    } include c\n" + G,
      2,
      [5],
      "    include *\n    include a include c\n" + G + "    group '@OUTER@' {\n      include b\n    }\n",
    ],
    [
      'a /* tail */ after the closing brace stays in the source line',
      "    include *\n    group '@OUTER@' {\n      include a\n    } /* tail */\n" + G,
      1,
      [3],
      "    include *\n    /* tail */\n" + G + "    group '@OUTER@' {\n      include a\n    }\n",
    ],
  ];

  describe.each(EOLS)('in a file with %j line breaks', (eol) => {
    it.each(CASES)('%s', async (_, body, index, to, after) => {
      const m = LikeC4Mutator.fromFiles(view(body, eol));
      expect(m.moveViewRule('v', { index }, to)).toEqual({ changedFiles: ['m.c4'] });
      expect(m.serialize()).toEqual(view(after, eol));
      await expectValidLikeC4(m.serialize());
    });
  });
});

// ----- row 50 ---------------------------------------------------------------

/** `write` throws an `InvalidWriteError` on `field`, and no file changes. */
function expectRejected(m: LikeC4Mutator, field: string, write: () => unknown): void {
  const before = m.serialize();
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, field).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(m.serialize()).toEqual(before);
}

describe('row 50: the three paths that move a view', SLOW, () => {
  const BODY = `    include *\n${STYLE}${OUTER}`;
  const source = (eol: Eol): string => written(`${MODEL}views {\n  view v {\n${BODY}  }\n}\n`, eol);

  it.each([
    ['\n', '\r\n'],
    ['\r\n', '\n'],
  ] as const)('moveView from a %j file into a %j file keeps every literal byte for byte', async (from, to) => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': source(from), 'b.c4': 'views {\n}\n'.replaceAll('\n', to) });
    // A title written by this feature joins the authored literals.
    m.addViewRule('v', { kind: 'group', title: 'w1\nw2', rules: [{ kind: 'include', expression: 'c' }] });
    m.moveView('v', { file: 'b.c4' });
    const moved = m.serialize()['b.c4']!;
    for (const name of ALL) expect(moved, name).toContain(`'${literals(from)[name]!}'`);
    expect(moved).toContain("'w1\nw2'");
    expect(m.serialize()['a.c4']).not.toContain('view v');
    expect(await groupTitles({ 'a.c4': m.serialize()['a.c4']!, 'b.c4': moved })).toEqual(
      // LikeC4 joins the lines of a title at LF and keeps an authored CR.
      (from === '\n' ? ['Outer title', 'Inner\r    title'] : ['Outer\r title', 'Inner    title']).concat('w1 w2').sort(),
    );
    await expectValidLikeC4(m.serialize());
  });

  it('moveView into the view\'s own file is rejected on file', () => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': source('\n') });
    expectRejected(m, 'file', () => m.moveView('v', { file: 'a.c4' }));
  });

  it('a moveView the released checks reject changes nothing', () => {
    // A relative link would resolve from another file: the released move refuses it.
    const withLink = written(`${MODEL}views {\n  view v {\n    link ./x.md\n${BODY}  }\n}\n`, '\n');
    const m = LikeC4Mutator.fromFiles({ 'a.c4': withLink, 'sub/b.c4': 'views {\n}\n' });
    expectRejected(m, 'file', () => m.moveView('v', { file: 'sub/b.c4' }));
  });

  describe.each(EOLS)('updateView({ folder }) into another block of a %j file', (eol) => {
    const other = eol === '\n' ? '\r\n' : '\n';
    const file = (title: string): string =>
      `${MODEL}views {\n  view v {\n    include *\n    group 'TITLE' {\n      include a\n    }\n  }\n}\nviews 'F' {\n}\n`.replaceAll('\n', eol).replace('TITLE', title);
    const moved = (title: string): string =>
      `${MODEL}views {\n}\nviews 'F' {\n  view v {\n    include *\n    group 'TITLE' {\n      include a\n    }\n  }\n}\n`.replaceAll('\n', eol).replace('TITLE', title);

    it('keeps a literal whose line breaks are the file\'s byte for byte', () => {
      const title = `a${eol}  b`;
      const m = LikeC4Mutator.fromFiles({ 'm.c4': file(title) });
      m.updateView('v', { folder: 'F' });
      expect(m.serialize()['m.c4']).toBe(moved(title));
    });

    it('writes the LF and CRLF line breaks of a mixed literal with the file\'s line ending and keeps a lone CR, as released', () => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': file(`a${other}b${eol}c\rd`) });
      m.updateView('v', { folder: 'F' });
      expect(m.serialize()['m.c4']).toBe(moved(`a${eol}b${eol}c\rd`));
    });
  });
});

// ----- row 51 ---------------------------------------------------------------

describe('row 51: the released rule writes keep the literals of their neighbours', SLOW, () => {
  const WRITES: Array<[string, (m: LikeC4Mutator) => unknown, string[]]> = [
    ['addViewRule at the top level', (m) => m.addViewRule('v', { kind: 'include', expression: 'b' }), ALL],
    ['addViewRule into a group', (m) => m.addViewRule('v', { kind: 'include', expression: 'c' }, { into: { index: 2 } }), ALL],
    ['replaceViewRule of another rule', (m) => m.replaceViewRule('v', { index: 3 }, { kind: 'group', title: 'h', rules: [{ kind: 'include', expression: 'c' }] }), ALL],
    ['replaceViewRule of a nested rule', (m) => m.replaceViewRule('v', { path: [2, 0] }, { kind: 'include', expression: 'b' }), ['OUTER', 'NOTES', 'NOTATION']],
    ['updateViewRule of a prop of another rule', (m) => m.updateViewRule('v', { index: 3 }, { kind: 'group', color: 'red' }), ALL],
    ['updateViewRule of a prop of a nested group', (m) => m.updateViewRule('v', { path: [2, 0] }, { kind: 'group', color: 'red' }), ALL],
    ['updateViewRule of the title of a nested group', (m) => m.updateViewRule('v', { path: [2, 0] }, { kind: 'group', title: 'New' }), ['OUTER', 'NOTES', 'NOTATION']],
    ['removeViewRule of another rule', (m) => m.removeViewRule('v', { index: 3 }), ALL],
    ['removeViewRule of a nested rule', (m) => m.removeViewRule('v', { path: [2, 0] }), ['OUTER', 'NOTES', 'NOTATION']],
  ];

  describe.each(EOLS)('in a file with %j line breaks', (eol) => {
    it.each(WRITES)('%s', async (_, write, kept) => {
      const m = LikeC4Mutator.fromFiles(view(BASE, eol));
      expect(write(m)).toEqual({ changedFiles: ['m.c4'] });
      expectStructuralEol(m.serialize()['m.c4']!, eol, kept);
      await expectValidLikeC4(m.serialize());
    });
  });
});

// ----- review W4-C1 ---------------------------------------------------------

describe('a generated rule writes its structural line breaks with the file\'s line ending (review W4-C1)', SLOW, () => {
  // `rank` targets may span lines; the line break between them is structural, not a literal.
  describe.each(EOLS)('in a file with %j line breaks', (eol) => {
    it('addViewRule of a rank whose targets hold a line break', async () => {
      const m = LikeC4Mutator.fromFiles(view('    include *\n', eol));
      expect(m.addViewRule('v', { kind: 'rank', value: 'min', targets: 'a,\nb' })).toEqual({ changedFiles: ['m.c4'] });
      expect(m.serialize()).toEqual(view('    include *\n    rank min { a,\nb }\n', eol));
      await expectValidLikeC4(m.serialize());
    });

    it('replaceViewRule by a rank whose targets hold a line break', async () => {
      const m = LikeC4Mutator.fromFiles(view('    include *\n    rank max { a }\n', eol));
      expect(m.replaceViewRule('v', { index: 1 }, { kind: 'rank', value: 'min', targets: 'a,\nb' })).toEqual({ changedFiles: ['m.c4'] });
      expect(m.serialize()).toEqual(view('    include *\n    rank min { a,\nb }\n', eol));
      await expectValidLikeC4(m.serialize());
    });
  });
});
