/**
 * The `autoLayout` patch of `updateViewRule` (lc4m-64 US-7, SC-007; rows
 * 52–55 of the test matrix): direction, rankSep, nodeSep and routing set,
 * replaced and removed in place, in grammar order, with comments and the
 * rule's position kept; the rejections on their fields; the rule's own read
 * versus the computed layout; and only `updateViewRule` taking the kind.
 *
 * Expected values come from the spec: the rule texts written by hand, the
 * read of exactly the written fields, LikeC4's computed views of the
 * hand-written files and the field paths of US-7.
 */
import { describe, expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator } from '../../src/index.js';
import type { AutoLayoutRulePatch } from '../../src/index.js';
import { computedViews, expectValidLikeC4 } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const MODEL = `specification {
  element service
  deploymentNode node
}
model {
  a = service
  b = service
  a -> b
}
deployment {
  node n {
    i = instanceOf a
  }
}
`;

/** The file with the views `views` (written with LF). */
const files = (views: string): Files => ({ 'm.c4': `${MODEL}views {\n${views}}\n` });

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

const MAX = 9007199254740991;

// ----- row 52 ---------------------------------------------------------------

describe('row 52: each field is set, replaced and removed in place, in grammar order', SLOW, () => {
  /** A view of `type` whose top-level rule 1 is `rule`, a comment before it and after it */
  const KINDS = [
    ['an element view', (rule: string) => `  view v {\n    include *\n    // before\n    ${rule} // after\n  }\n`],
    ['a dynamic view', (rule: string) => `  dynamic view v {\n    a -> b\n    include a\n    // before\n    ${rule} // after\n  }\n`],
    ['a deployment view', (rule: string) => `  deployment view v {\n    include *\n    // before\n    ${rule} // after\n  }\n`],
  ] as const;

  const CASES: Array<[string, string, AutoLayoutRulePatch, string, Record<string, unknown>]> = [
    ['direction replaced', 'autoLayout LeftRight', { kind: 'autoLayout', direction: 'RightLeft' }, 'autoLayout RightLeft', { direction: 'RightLeft' }],
    ['rankSep set', 'autoLayout LeftRight', { kind: 'autoLayout', rankSep: 120 }, 'autoLayout LeftRight 120', { direction: 'LeftRight', rankSep: 120 }],
    ['rankSep and nodeSep set', 'autoLayout LeftRight', { kind: 'autoLayout', rankSep: 120, nodeSep: 40 }, 'autoLayout LeftRight 120 40', { direction: 'LeftRight', rankSep: 120, nodeSep: 40 }],
    ['nodeSep set after a written rankSep', 'autoLayout LeftRight 120 ortho', { kind: 'autoLayout', nodeSep: 40 }, 'autoLayout LeftRight 120 40 ortho', { direction: 'LeftRight', rankSep: 120, nodeSep: 40, routing: 'ortho' }],
    ['routing set', 'autoLayout LeftRight', { kind: 'autoLayout', routing: 'ortho' }, 'autoLayout LeftRight ortho', { direction: 'LeftRight', routing: 'ortho' }],
    ['every field set', 'autoLayout LeftRight', { kind: 'autoLayout', direction: 'BottomTop', rankSep: 1, nodeSep: 2, routing: 'spline' }, 'autoLayout BottomTop 1 2 spline', { direction: 'BottomTop', rankSep: 1, nodeSep: 2, routing: 'spline' }],
    ['rankSep replaced', 'autoLayout TopBottom 100 50 ortho', { kind: 'autoLayout', rankSep: 200 }, 'autoLayout TopBottom 200 50 ortho', { direction: 'TopBottom', rankSep: 200, nodeSep: 50, routing: 'ortho' }],
    ['nodeSep replaced', 'autoLayout TopBottom 100 50 ortho', { kind: 'autoLayout', nodeSep: 7 }, 'autoLayout TopBottom 100 7 ortho', { direction: 'TopBottom', rankSep: 100, nodeSep: 7, routing: 'ortho' }],
    ['routing replaced', 'autoLayout TopBottom 100 50 ortho', { kind: 'autoLayout', routing: 'spline' }, 'autoLayout TopBottom 100 50 spline', { direction: 'TopBottom', rankSep: 100, nodeSep: 50, routing: 'spline' }],
    ['nodeSep removed', 'autoLayout TopBottom 100 50 ortho', { kind: 'autoLayout', nodeSep: null }, 'autoLayout TopBottom 100 ortho', { direction: 'TopBottom', rankSep: 100, routing: 'ortho' }],
    ['routing removed', 'autoLayout TopBottom 100 50 ortho', { kind: 'autoLayout', routing: null }, 'autoLayout TopBottom 100 50', { direction: 'TopBottom', rankSep: 100, nodeSep: 50 }],
    ['rankSep removed without a nodeSep', 'autoLayout TopBottom 100 ortho', { kind: 'autoLayout', rankSep: null }, 'autoLayout TopBottom ortho', { direction: 'TopBottom', routing: 'ortho' }],
    ['rankSep and nodeSep removed together', 'autoLayout TopBottom 100 50 ortho', { kind: 'autoLayout', rankSep: null, nodeSep: null }, 'autoLayout TopBottom ortho', { direction: 'TopBottom', routing: 'ortho' }],
    ['nodeSep removed and routing set', 'autoLayout TopBottom 100 50', { kind: 'autoLayout', nodeSep: null, routing: 'ortho' }, 'autoLayout TopBottom 100 ortho', { direction: 'TopBottom', rankSep: 100, routing: 'ortho' }],
    ['the largest exact integer', 'autoLayout LeftRight', { kind: 'autoLayout', rankSep: MAX, nodeSep: MAX }, 'autoLayout LeftRight 9007199254740991 9007199254740991', { direction: 'LeftRight', rankSep: MAX, nodeSep: MAX }],
    ['zero', 'autoLayout LeftRight 10 10', { kind: 'autoLayout', rankSep: 0, nodeSep: 0 }, 'autoLayout LeftRight 0 0', { direction: 'LeftRight', rankSep: 0, nodeSep: 0 }],
  ];

  describe.each(KINDS)('in %s', (_, view) => {
    it.each(CASES)('%s', async (_, rule, patch, written, read) => {
      const m = LikeC4Mutator.fromFiles(files(view(rule)));
      expect(m.updateViewRule('v', { index: 1 }, patch)).toEqual({ changedFiles: ['m.c4'] });
      const expected = files(view(written));
      expect(m.serialize()).toEqual(expected);
      expect(m.getView('v')!.rules[1]!.autoLayout).toStrictEqual(read);
      await expectValidLikeC4(expected);
    });
  });

  it('a CRLF file keeps its line endings and the comments around the rule', () => {
    const view = (rule: string): string => `  view v {\n    include *\n    // before\n    ${rule} // after\n  }\n`;
    const crlf = (f: Files): Files => ({ 'm.c4': f['m.c4']!.replaceAll('\n', '\r\n') });
    const m = LikeC4Mutator.fromFiles(crlf(files(view('autoLayout LeftRight'))));
    m.updateViewRule('v', { index: 1 }, { kind: 'autoLayout', rankSep: 5, routing: 'ortho' });
    expect(m.serialize()).toEqual(crlf(files(view('autoLayout LeftRight 5 ortho'))));
    // A written rankSep replaced in a CRLF file.
    expect(m.updateViewRule('v', { index: 1 }, { kind: 'autoLayout', rankSep: 7 })).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual(crlf(files(view('autoLayout LeftRight 7 ortho'))));
  });
});

// ----- row 53 ---------------------------------------------------------------

describe('row 53: the rejections, with nothing changed', () => {
  const FILES = files(`  view v {\n    include *\n    autoLayout TopBottom 100 50\n    autoLayout LeftRight\n    style a {\n      color red\n    }\n  }\n`);
  const patch = (fields: Record<string, unknown>): AutoLayoutRulePatch => ({ kind: 'autoLayout', ...fields }) as AutoLayoutRulePatch;

  it.each([
    ['direction null', 1, patch({ direction: null }), 'patch.direction'],
    ['a patch without a field', 1, patch({}), 'patch'],
    ['a patch whose fields are all undefined', 1, patch({ direction: undefined, rankSep: undefined }), 'patch'],
    ['rankSep removed while nodeSep stays', 1, patch({ rankSep: null }), 'patch.rankSep'],
    ['nodeSep without a rankSep', 2, patch({ nodeSep: 10 }), 'patch.nodeSep'],
    ['rankSep -1', 1, patch({ rankSep: -1 }), 'patch.rankSep'],
    ['nodeSep 1.5', 1, patch({ nodeSep: 1.5 }), 'patch.nodeSep'],
    ['rankSep 9007199254740992', 1, patch({ rankSep: 9007199254740992 }), 'patch.rankSep'],
    ["rankSep '10'", 1, patch({ rankSep: '10' }), 'patch.rankSep'],
    ['nodeSep NaN', 1, patch({ nodeSep: Number.NaN }), 'patch.nodeSep'],
    ['an unknown direction', 1, patch({ direction: 'Sideways' }), 'patch.direction'],
    ['an unknown routing', 1, patch({ routing: 'curvy' }), 'patch.routing'],
    ['an autoLayout patch on a style rule', 3, patch({ direction: 'LeftRight' }), 'patch.kind'],
    ['a style patch on an autoLayout rule', 1, { kind: 'style', style: { color: 'red' } }, 'patch.kind'],
  ] as const)('%s', (_, index, value, field) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expectRejected(m, field, () => m.updateViewRule('v', { index }, value as never));
  });

  it('nodeSep with a rankSep in the same patch is accepted', () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    m.updateViewRule('v', { index: 2 }, { kind: 'autoLayout', rankSep: 10, nodeSep: 20 });
    expect(m.serialize()).toEqual(files(`  view v {\n    include *\n    autoLayout TopBottom 100 50\n    autoLayout LeftRight 10 20\n    style a {\n      color red\n    }\n  }\n`));
  });
});

// ----- row 54 ---------------------------------------------------------------

describe('row 54: the rule read and the computed layout are two observations', SLOW, () => {
  // Two autoLayout rules; the rules' routing differs from the routing of the view body.
  const view = (first: string, last: string, body = ''): Files =>
    files(`  view v {\n${body}    include *\n    ${first}\n    ${last}\n  }\n`);
  const FIRST = 'autoLayout LeftRight 50 ortho';
  const LAST = 'autoLayout TopBottom 80 30 spline';
  const layout = async (f: Files): Promise<unknown> => {
    const computed = (await computedViews(f)).v!;
    return { autoLayout: computed.autoLayout, routing: computed.routing };
  };

  it('a patch of the rule that is not the last is read but does not change the computed layout', async () => {
    const before = view(FIRST, LAST);
    const m = LikeC4Mutator.fromFiles(before);
    m.updateViewRule('v', { index: 1 }, { kind: 'autoLayout', rankSep: 120 });
    expect(m.getView('v')!.rules[1]!.autoLayout).toStrictEqual({ direction: 'LeftRight', rankSep: 120, routing: 'ortho' });
    expect(m.serialize()).toEqual(view('autoLayout LeftRight 120 ortho', LAST));
    expect(await layout(m.serialize())).toEqual(await layout(before));
  });

  it('the same patch of the last rule changes the computed layout as the hand-written file', async () => {
    const before = view(FIRST, LAST);
    const m = LikeC4Mutator.fromFiles(before);
    m.updateViewRule('v', { index: 2 }, { kind: 'autoLayout', rankSep: 120 });
    expect(m.getView('v')!.rules[2]!.autoLayout).toStrictEqual({ direction: 'TopBottom', rankSep: 120, nodeSep: 30, routing: 'spline' });
    const expected = view(FIRST, 'autoLayout TopBottom 120 30 spline');
    expect(m.serialize()).toEqual(expected);
    expect(await layout(m.serialize())).toEqual(await layout(expected));
    expect(await layout(m.serialize())).not.toEqual(await layout(before));
  });

  it('a rankSep of 0 is read as 0; the computed layout is that of the hand-written file with 0', async () => {
    const m = LikeC4Mutator.fromFiles(view(FIRST, LAST));
    m.updateViewRule('v', { index: 2 }, { kind: 'autoLayout', rankSep: 0 });
    expect(m.getView('v')!.rules[2]!.autoLayout).toStrictEqual({ direction: 'TopBottom', rankSep: 0, nodeSep: 30, routing: 'spline' });
    const zero = view(FIRST, 'autoLayout TopBottom 0 30 spline');
    expect(m.serialize()).toEqual(zero);
    expect(await layout(m.serialize())).toEqual(await layout(zero));
    expect(await layout(m.serialize())).not.toEqual(await layout(view(FIRST, 'autoLayout TopBottom 80 30 spline')));
  });

  it('a routing written in the view body takes precedence over the routing of the rule', async () => {
    // LikeC4 warns on a view routing next to an autoLayout routing and computes the view's.
    const body = '    routing spline\n';
    const before = view(FIRST, LAST, body);
    const m = LikeC4Mutator.fromFiles(before);
    m.updateViewRule('v', { index: 2 }, { kind: 'autoLayout', routing: 'ortho' });
    const expected = view(FIRST, 'autoLayout TopBottom 80 30 ortho', body);
    expect(m.serialize()).toEqual(expected);
    expect(m.getView('v')!.rules[2]!.autoLayout).toStrictEqual({ direction: 'TopBottom', rankSep: 80, nodeSep: 30, routing: 'ortho' });
    expect((await computedViews(m.serialize())).v!.routing).toBeUndefined();
    expect((await computedViews(view(FIRST, 'autoLayout TopBottom 80 30 ortho'))).v!.routing).toBe('ortho');
  });

  it('removing the routing of the last rule leaves the routing of the hand-written file without it', async () => {
    const m = LikeC4Mutator.fromFiles(view(FIRST, LAST));
    m.updateViewRule('v', { index: 2 }, { kind: 'autoLayout', routing: null });
    const expected = view(FIRST, 'autoLayout TopBottom 80 30');
    expect(m.serialize()).toEqual(expected);
    expect(await layout(m.serialize())).toEqual(await layout(expected));
  });

  it('updateView({ autoLayout }) still writes the last rule', () => {
    const m = LikeC4Mutator.fromFiles(view(FIRST, LAST));
    m.updateView('v', { autoLayout: 'RightLeft 10' });
    expect(m.getView('v')!.rules[1]!.autoLayout).toStrictEqual({ direction: 'LeftRight', rankSep: 50, routing: 'ortho' });
    expect(m.getView('v')!.rules[2]!.autoLayout?.direction).toBe('RightLeft');
  });
});

// ----- row 55 ---------------------------------------------------------------

describe('row 55: only updateViewRule takes the autoLayout kind', () => {
  const FILES = files(`  style a {\n    color red\n  }\n  view v {\n    include *\n    autoLayout LeftRight\n  }\n}\nglobal {\n  styleGroup sg {\n    style a {\n      color red\n    }\n  }\n`);
  const AUTO = { kind: 'autoLayout', direction: 'TopBottom' };

  it('updateViewsBlockStyle rejects it on patch.kind', () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expectRejected(m, 'patch.kind', () => m.updateViewsBlockStyle({ file: 'm.c4', index: 0 }, { index: 0 }, AUTO as never));
  });

  it('updateGlobalRule rejects it on rule.kind', () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expectRejected(m, 'rule.kind', () => m.updateGlobalRule('styleGroup', 'sg', { index: 0 }, AUTO as never));
  });

  it('addViewRule and replaceViewRule reject an autoLayout rule on rule.kind', () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expectRejected(m, 'rule.kind', () => m.addViewRule('v', AUTO as never));
    expectRejected(m, 'rule.kind', () => m.replaceViewRule('v', { index: 1 }, AUTO as never));
  });

  it('replaceViewRule still replaces an autoLayout rule by a kind it takes', () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expect(m.replaceViewRule('v', { index: 1 }, { kind: 'include', expression: 'b' })).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()['m.c4']).toContain('    include *\n    include b\n  }');
  });
});

// ----- review W4-C2 ---------------------------------------------------------

describe('a patch that leaves the bytes as they are changes no file (review W4-C2)', () => {
  const view = (rule: string): Files => files(`  view v {\n    include *\n    ${rule}\n    group 'a\nb' {\n      include b\n    }\n  }\n`);

  it.each([
    ['the same rankSep', 'autoLayout TopBottom 100', { kind: 'autoLayout', rankSep: 100 }],
    ['the same direction, rankSep, nodeSep and routing', 'autoLayout TopBottom 100 50 ortho', { kind: 'autoLayout', direction: 'TopBottom', rankSep: 100, nodeSep: 50, routing: 'ortho' }],
    ['the removal of an absent routing', 'autoLayout TopBottom 100', { kind: 'autoLayout', routing: null }],
    ['the removal of an absent nodeSep and rankSep', 'autoLayout TopBottom', { kind: 'autoLayout', rankSep: null, nodeSep: null }],
  ] as const)('%s', (_, rule, patch) => {
    const m = LikeC4Mutator.fromFiles(view(rule));
    expect(m.updateViewRule('v', { index: 1 }, patch)).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual(view(rule));
  });

  it('the same multi-line group title', () => {
    const m = LikeC4Mutator.fromFiles(view('autoLayout TopBottom'));
    expect(m.updateViewRule('v', { index: 2 }, { kind: 'group', title: 'a\nb' })).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual(view('autoLayout TopBottom'));
  });

  it('a patch that changes a byte still reports the file', () => {
    const m = LikeC4Mutator.fromFiles(view('autoLayout TopBottom 100'));
    expect(m.updateViewRule('v', { index: 1 }, { kind: 'autoLayout', rankSep: 101 })).toEqual({ changedFiles: ['m.c4'] });
    expect(m.updateViewRule('v', { index: 2 }, { kind: 'group', title: 'a\nc' })).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()['m.c4']).toContain("    autoLayout TopBottom 101\n    group 'a\nc' {\n");
    // A one-line title keeps the released result: the file, even when it is written again.
    expect(m.updateViewRule('v', { index: 2 }, { kind: 'group', title: 'x' })).toEqual({ changedFiles: ['m.c4'] });
    expect(m.updateViewRule('v', { index: 2 }, { kind: 'group', title: 'x' })).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()['m.c4']).toContain("    autoLayout TopBottom 101\n    group 'x' {\n");
  });
});

// ----- row 52, review W4-W3: comments between the tokens ---------------------

describe('row 52: comments between the tokens stay where they are (review W4-W3)', SLOW, () => {
  const view = (rule: string): Files => files(`  view v {\n    include *\n    ${rule}\n  }\n`);
  const LINES = 'autoLayout TopBottom // dir\n      100 // rank\n      ortho // routing';
  const CASES: Array<[string, string, AutoLayoutRulePatch, string, Record<string, unknown>]> = [
    ['a nodeSep inserted after a rankSep glued to a block comment', 'autoLayout TopBottom/*d*/100 // after', { kind: 'autoLayout', nodeSep: 50 }, 'autoLayout TopBottom/*d*/100 50 // after', { direction: 'TopBottom', rankSep: 100, nodeSep: 50 }],
    ['a routing inserted after a block comment and a rankSep', 'autoLayout TopBottom /*d*/ 100/*r*/', { kind: 'autoLayout', routing: 'ortho' }, 'autoLayout TopBottom /*d*/ 100 ortho/*r*/', { direction: 'TopBottom', rankSep: 100, routing: 'ortho' }],
    ['a rankSep inserted after a direction glued to a block comment', 'autoLayout TopBottom/*d*/ortho', { kind: 'autoLayout', rankSep: 10 }, 'autoLayout TopBottom 10/*d*/ortho', { direction: 'TopBottom', rankSep: 10, routing: 'ortho' }],
    ['a rankSep glued to a block comment removed', 'autoLayout TopBottom/*d*/100 ortho', { kind: 'autoLayout', rankSep: null }, 'autoLayout TopBottom/*d*/ ortho', { direction: 'TopBottom', routing: 'ortho' }],
    ['a routing glued to a block comment removed', 'autoLayout TopBottom 100/*r*/ortho/*e*/', { kind: 'autoLayout', routing: null }, 'autoLayout TopBottom 100/*r*//*e*/', { direction: 'TopBottom', rankSep: 100 }],
    ['a nodeSep inserted on a line of its own', LINES, { kind: 'autoLayout', nodeSep: 50 }, 'autoLayout TopBottom // dir\n      100 50 // rank\n      ortho // routing', { direction: 'TopBottom', rankSep: 100, nodeSep: 50, routing: 'ortho' }],
    ['a rankSep on a line of its own removed', LINES, { kind: 'autoLayout', rankSep: null }, 'autoLayout TopBottom // dir\n // rank\n      ortho // routing', { direction: 'TopBottom', routing: 'ortho' }],
    ['a routing on a line of its own removed', LINES, { kind: 'autoLayout', routing: null }, 'autoLayout TopBottom // dir\n      100 // rank\n // routing', { direction: 'TopBottom', rankSep: 100 }],
    ['a routing inserted after a rankSep on a line of its own', 'autoLayout TopBottom // dir\n      100 // rank', { kind: 'autoLayout', routing: 'spline' }, 'autoLayout TopBottom // dir\n      100 spline // rank', { direction: 'TopBottom', rankSep: 100, routing: 'spline' }],
    ['a nodeSep removed and a routing inserted, a block comment between the spacings', 'autoLayout TopBottom 100/*n*/ 50', { kind: 'autoLayout', nodeSep: null, routing: 'ortho' }, 'autoLayout TopBottom 100 ortho/*n*/', { direction: 'TopBottom', rankSep: 100, routing: 'ortho' }],
    ['a direction replaced between line comments', LINES, { kind: 'autoLayout', direction: 'LeftRight' }, 'autoLayout LeftRight // dir\n      100 // rank\n      ortho // routing', { direction: 'LeftRight', rankSep: 100, routing: 'ortho' }],
  ];

  it.each(CASES)('%s', async (_, rule, patch, written, read) => {
    const m = LikeC4Mutator.fromFiles(view(rule));
    expect(m.updateViewRule('v', { index: 1 }, patch)).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual(view(written));
    expect(m.getView('v')!.rules[1]!.autoLayout).toStrictEqual(read);
    await expectValidLikeC4(m.serialize());
  });
});
