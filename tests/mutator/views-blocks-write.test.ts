/**
 * Writes of `views` blocks (lc4m-15.32.1 US-8, D179, P11; rows 35, 36 and
 * 68): the block's folder set and removed, its shared styles (`style`,
 * `global style`) added, updated and removed; the rejections, the `views`
 * row of the kind table among them.
 *
 * Expected values come from the spec and LikeC4 1.60.0: literal output
 * texts written by hand from the inputs, the computed views (title paths,
 * node styles — LikeC4 applies a block's shared styles to its element and
 * dynamic views, not to its deployment views) and `validateLikeC4`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { C4Parser } from '../../src/parser/parser.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import type { ViewRuleSpec } from '../../src/mutator/rule-specs.js';
import { computedViews, expectValidLikeC4, validateLikeC4 } from '../helpers/likec4-model.js';
import { expectValidViewWrite, expectViewWriteOnInvalidInput } from '../helpers/view-writes.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

it('Shared style notation form', SLOW, async () => {
  const source = `specification { element service }
model { a = service b = service }
views 'Shared' {
  style b { color gray notation 'Neighbour' }
  // Keep this view and its rule.
  view systems { include * }
}\n`;
  const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
  const block = { file: 'm.c4', index: 0 };
  const note = () => {
    const files = m.serialize();
    const parsed = new C4Parser().parse(files['m.c4']!);
    expect(parsed.errors).toEqual([]);
    return parsed.ast.views[0].styles[1].props.find((p: { $type: string }) => p.$type === 'NotationProperty').value;
  };
  m.addViewsBlockStyle(block, { kind: 'style', targets: 'a', style: { color: 'green' }, notation: 'Shared\nLegend' });
  expect(note().markdown).toContain('Legend');
  expect(m.listViewsBlocks()[0]!.styles[1]).toMatchObject({ notation: 'Shared\nLegend' });
  const added = (await computedViews(m.serialize())).systems!;
  expect(added.nodeDetails.a).toMatchObject({ notation: 'Shared\nLegend', color: 'green' });
  m.updateViewsBlockStyle(block, { index: 1 }, { kind: 'style', notation: { txt: 'Ordinary legend' } });
  expect(note()).toMatchObject({ text: 'Ordinary legend' });
  m.updateViewsBlockStyle(block, { index: 1 }, { kind: 'style', notation: { md: 'Tagged legend' } });
  expect(note().markdown).toContain('Tagged legend');
  expect(m.listViewsBlocks()[0]!.styles[1]).toMatchObject({ notation: 'Tagged legend', style: { color: 'green' } });
  const output = m.serialize();
  expect(output['m.c4']).toContain("  style b { color gray notation 'Neighbour' }\n");
  expect(output['m.c4']).toContain('  // Keep this view and its rule.\n  view systems { include * }');
  const updated = (await computedViews(output)).systems!;
  expect(updated.nodeDetails.a).toMatchObject({ notation: 'Tagged legend', color: 'green' });
  expect(updated.nodeDetails.b).toEqual(added.nodeDetails.b);
  await expectValidLikeC4(output);
});

type Files = Record<string, string>;

function readWorkspace(name: string): Files {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  return Object.fromEntries(readdirSync(root).sort().map((file) => [file, readFileSync(join(root, file), 'utf8')]));
}

/** `files` with `from` replaced by `to` in `file`; `from` must occur there exactly once. */
function edited(files: Files, file: string, from: string, to: string): Files {
  const source = files[file]!;
  expect(source.split(from).length, `'${from}' once in ${file}`).toBe(2);
  return { ...files, [file]: source.replace(from, to) };
}

/** Every read the view writes are checked against (BI). */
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

const CATALOG = readWorkspace('styles-catalog');
const FLOWS = readWorkspace('styles-flows');
/** The first `views` block of views.c4: landscape, apiView, checkout */
const MAIN = { file: 'views.c4', index: 0 };
/** `views 'Platform / Core'`: coreView and the deployment view prodDeploy */
const CORE = { file: 'views.c4', index: 1 };

const CORE_STYLES = "  style app.db {\n    color ink\n    icon tech:postgresql\n  }\n  global style faded\n";

describe('views block writes (row 35)', SLOW, () => {
  it('fixture preconditions (FX-P)', async () => {
    await expectValidLikeC4(CATALOG);
    await expectValidLikeC4(FLOWS);
    const views = await computedViews(CATALOG);
    for (const id of ['prodDeploy', 'stageDeploy']) expect(views[id]!.nodes.length).toBeGreaterThan(0);
    expect(views.prodDeploy!.nodes).toEqual(expect.arrayContaining(['prod.vm1', 'prod.vm1.apiI']));
    // The views the writes below are observed in.
    expect([views.checkout!.nodes, views.apiView!.nodes, views.coreView!.nodes].map((nodes) => nodes.includes('app.api'))).toEqual([true, true, true]);
    expect(views.coreView!.nodes).toContain('app.db');
  });

  it('sets the folder of a block, and every view of the block reads it', async () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expect(mutator.updateViewsBlock(CORE, { folder: 'Platform / Edge' })).toEqual({ changedFiles: ['views.c4'] });
    expect(mutator.serialize()).toEqual(edited(CATALOG, 'views.c4', "views 'Platform / Core' {", "views 'Platform / Edge' {"));
    expect([mutator.getView('coreView')!.folder, mutator.getView('prodDeploy')!.folder]).toEqual(['Platform / Edge', 'Platform / Edge']);
    const computed = await computedViews(mutator.serialize());
    expect([computed.coreView!.title, computed.prodDeploy!.title]).toEqual(['Platform / Edge / Core', 'Platform / Edge / Production']);
    await expectValidViewWrite(mutator, CATALOG);
  });

  it('writes a folder on a block without one', async () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    mutator.updateViewsBlock(MAIN, { folder: 'Main' });
    expect(mutator.serialize()).toEqual(edited(CATALOG, 'views.c4', 'views {\n  style * {\n    color secondary', "views 'Main' {\n  style * {\n    color secondary"));
    const computed = await computedViews(mutator.serialize());
    expect([computed.landscape!.title, computed.checkout!.title]).toEqual(['Main / Landscape', 'Main / Checkout']);
    await expectValidViewWrite(mutator, CATALOG);
  });

  it.each([['null', null], ["''", '']] as const)('removes the folder with %s', async (_, folder) => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    mutator.updateViewsBlock(CORE, { folder });
    expect(mutator.serialize()).toEqual(edited(CATALOG, 'views.c4', "views 'Platform / Core' {", 'views {'));
    expect(mutator.getView('coreView')!.folder).toBeUndefined();
    const computed = await computedViews(mutator.serialize());
    expect([computed.coreView!.title, computed.prodDeploy!.title]).toEqual(['Core', 'Production']);
    await expectValidViewWrite(mutator, CATALOG);
  });

  it('the folder the block already has changes nothing', () => {
    for (const [block, folder] of [[CORE, 'Platform / Core'], [MAIN, null], [MAIN, ''], [MAIN, '  ']] as const) {
      const mutator = LikeC4Mutator.fromFiles(CATALOG);
      expect(mutator.updateViewsBlock(block, { folder })).toEqual({ changedFiles: [] });
      expect(mutator.serialize()).toEqual(CATALOG);
    }
  });

  it('adds a shared style: every element and dynamic view of the block computes with it', async () => {
    const before = await computedViews(CATALOG);
    expect([before.checkout!, before.apiView!, before.coreView!].map((v) => v.nodeDetails['app.api']!.style.size)).toEqual(['md', 'md', 'md']);
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expect(mutator.addViewsBlockStyle(MAIN, { kind: 'style', targets: 'app.api', style: { size: 'xl' } })).toEqual({ changedFiles: ['views.c4'] });
    // After the block's last shared style, at its indentation.
    expect(mutator.serialize()).toEqual(edited(CATALOG, 'views.c4', '  global style muted\n\n  view landscape', '  global style muted\n  style app.api {\n    size xl\n  }\n\n  view landscape'));
    expect(mutator.listViewsBlocks()[0]!.styles.map((s) => s.text)).toEqual(['style * {\n    color secondary\n  }', 'global style muted', 'style app.api {\n    size xl\n  }']);
    const after = await computedViews(mutator.serialize());
    expect([after.checkout!, after.apiView!].map((v) => v.nodeDetails['app.api']!.style.size)).toEqual(['xl', 'xl']);
    // A view of another block is unchanged.
    expect(after.coreView).toEqual(before.coreView);
    await expectValidViewWrite(mutator, CATALOG);
  });

  it('adds a shared style and a global style to a block with a deployment view, which is unchanged', async () => {
    const before = await computedViews(CATALOG);
    expect([before.coreView!.nodeDetails['app.api']!.color, before.coreView!.nodeDetails['app.api']!.notation]).toEqual(['primary', 'Faded']);
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    mutator.addViewsBlockStyle(CORE, { kind: 'style', targets: 'app.api', style: { size: 'xs' } });
    mutator.addViewsBlockStyle(CORE, { kind: 'globalStyle', name: 'emphasis' });
    expect(mutator.serialize()).toEqual(
      edited(CATALOG, 'views.c4', CORE_STYLES, `${CORE_STYLES}  style app.api {\n    size xs\n  }\n  global style emphasis\n`),
    );
    const after = await computedViews(mutator.serialize());
    const api = after.coreView!.nodeDetails['app.api']!;
    // The style group `emphasis` (color ink, notation 'Core') comes after `faded` (notation 'Faded') and wins.
    expect([api.style.size, api.color, api.notation]).toEqual(['xs', 'ink', 'Core']);
    expect(after.prodDeploy).toEqual(before.prodDeploy);
    expect(after.checkout).toEqual(before.checkout);
    await expectValidViewWrite(mutator, CATALOG);
  });

  describe('adds a shared style after a last one that shares its line with the closing brace', () => {
    const HEAD =
      'specification {\n  element e\n}\nmodel {\n  a = e\n}\n' +
      'global {\n  style s1 a {\n    color amber\n  }\n  style s2 a {\n    color green\n  }\n}\n' +
      'views {\n  view v {\n    include *\n  }\n';

    it('LikeC4 applies the shared style written last (precondition)', async () => {
      const handWritten = { 'm.c4': `${HEAD}  global style s1\n  global style s2\n}\n` };
      await expectValidLikeC4(handWritten);
      expect((await computedViews(handWritten)).v!.nodeDetails['a']!.color).toBe('green');
    });

    it.each([
      ['a blank and the brace', '  global style s1 }\n'],
      ['a blank and the brace, no final line break', '  global style s1 }'],
      ['the brace right after it', '  global style s1}\n'],
    ])('%s', async (_, last) => {
      const files = { 'm.c4': `${HEAD}${last}` };
      await expectValidLikeC4(files);
      const mutator = LikeC4Mutator.fromFiles(files);
      expect(mutator.addViewsBlockStyle({ file: 'm.c4', index: 0 }, { kind: 'globalStyle', name: 's2' })).toEqual({ changedFiles: ['m.c4'] });
      const after = mutator.serialize();
      expect(after['m.c4']!.startsWith(`${HEAD}  global style s1`)).toBe(true);
      expect(mutator.listViewsBlocks()[0]!.styles.map((style) => style.text)).toEqual(['global style s1', 'global style s2']);
      expect((await computedViews(after)).v!.nodeDetails['a']!.color).toBe('green');
      await expectValidViewWrite(mutator, files);
    });
  });

  it('adds a shared style before the one at an address', () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    mutator.addViewsBlockStyle(CORE, { kind: 'style', targets: 'app.web', style: { color: 'red' } }, { before: { index: 1, text: 'global style faded' } });
    expect(mutator.serialize()).toEqual(
      edited(CATALOG, 'views.c4', CORE_STYLES, CORE_STYLES.replace('  global style faded\n', '  style app.web {\n    color red\n  }\n  global style faded\n')),
    );
  });

  it('adds the first shared style of a block before its first view', () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    mutator.addViewsBlockStyle({ file: 'views.c4', index: 2 }, { kind: 'style', targets: 'partner', style: { color: 'red' } });
    expect(mutator.serialize()).toEqual(edited(CATALOG, 'views.c4', "views '' {\n  view legacyView", "views '' {\n  style partner {\n    color red\n  }\n  view legacyView"));
  });

  it('updates a shared style and a global style in place', async () => {
    const before = await computedViews(CATALOG);
    expect(before.coreView!.nodeDetails['app.db']!.color).toBe('ink');
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expect(mutator.updateViewsBlockStyle(CORE, { index: 0 }, { kind: 'style', style: { color: 'green' } })).toEqual({ changedFiles: ['views.c4'] });
    mutator.updateViewsBlockStyle(CORE, { index: 1, text: 'global style faded' }, { kind: 'globalStyle', name: 'emphasis' });
    expect(mutator.serialize()).toEqual(
      edited(CATALOG, 'views.c4', CORE_STYLES, '  style app.db {\n    color green\n    icon tech:postgresql\n  }\n  global style emphasis\n'),
    );
    const after = await computedViews(mutator.serialize());
    expect(after.coreView!.nodeDetails['app.db']!.color).toBe('green');
    // `faded` (opacity 40%, notation 'Faded') is replaced by `emphasis` (color ink, notation 'Core').
    const api = after.coreView!.nodeDetails['app.api']!;
    expect([api.color, api.notation]).toEqual(['ink', 'Core']);
    expect(api.style.opacity).not.toBe(40);
    expect(after.prodDeploy).toEqual(before.prodDeploy);
    await expectValidViewWrite(mutator, CATALOG);
  });

  it("patches a shared style's targets: the style moves to the new target", async () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expect(mutator.updateViewsBlockStyle(CORE, { index: 0 }, { kind: 'style', targets: 'app.api' })).toEqual({ changedFiles: ['views.c4'] });
    expect(mutator.serialize()).toEqual(edited(CATALOG, 'views.c4', CORE_STYLES, CORE_STYLES.replace('  style app.db {', '  style app.api {')));
    const core = (await computedViews(mutator.serialize())).coreView!;
    expect(core.nodeDetails['app.api']!.color).toBe('ink');
    expect(core.nodeDetails['app.db']!.color).not.toBe('ink');
    await expectValidViewWrite(mutator, CATALOG);
  });

  it('an explicit targets: undefined changes no targets, next to another shared style on the same target', async () => {
    const files = edited(CATALOG, 'views.c4', CORE_STYLES, `${CORE_STYLES}  style app.db {\n    shape cylinder\n  }\n`);
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.updateViewsBlockStyle(CORE, { index: 0 }, { kind: 'style', targets: undefined, style: { color: 'green' } })).toEqual({
      changedFiles: ['views.c4'],
    });
    expect(mutator.serialize()).toEqual(edited(files, 'views.c4', '  style app.db {\n    color ink\n', '  style app.db {\n    color green\n'));
    expect((await computedViews(mutator.serialize())).coreView!.nodeDetails['app.db']!.color).toBe('green');
    await expectValidViewWrite(mutator, files);
  });

  it('an empty patch of a block changes nothing, its folder kept', () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expect(mutator.updateViewsBlock(CORE, {})).toEqual({ changedFiles: [] });
    expect(mutator.serialize()).toEqual(CATALOG);
    expect(mutator.listViewsBlocks()[1]!.folder).toBe('Platform / Core');
  });

  it('removes a shared style: the block computes without it', async () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expect(mutator.removeViewsBlockStyle(CORE, { index: 0, text: 'style app.db {\n    color ink\n    icon tech:postgresql\n  }' })).toEqual({ changedFiles: ['views.c4'] });
    expect(mutator.serialize()).toEqual(edited(CATALOG, 'views.c4', CORE_STYLES, '  global style faded\n'));
    const db = (await computedViews(mutator.serialize())).coreView!.nodeDetails['app.db']!;
    expect(db.color).not.toBe('ink');
    expect(db.icon).toBeUndefined();
    await expectValidViewWrite(mutator, CATALOG);
  });
});

describe('views block rejections (row 36)', () => {
  /** The KT `views` row (tests-rationale §3): style and global style only. */
  const NOT_IN_BLOCK: Array<[string, ViewRuleSpec | Record<string, unknown>]> = [
    ['include', { kind: 'include', expression: 'app.api' }],
    ['exclude', { kind: 'exclude', expression: 'app.api' }],
    ['group', { kind: 'group', rules: [{ kind: 'include', expression: 'app.api' }] }],
    ['rank', { kind: 'rank', value: 'same', targets: 'app.api, app.db' }],
    ['includeAncestors', { kind: 'includeAncestors', value: true }],
    ['globalPredicate', { kind: 'globalPredicate', name: 'coreOnly' }],
    ['autoLayout', { kind: 'autoLayout', direction: 'LeftRight' }],
  ];

  it.each(NOT_IN_BLOCK)('rejects a %s rule on rule.kind', (_, rule) => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expectRejected(mutator, 'rule.kind', () => mutator.addViewsBlockStyle(MAIN, rule as ViewRuleSpec));
  });

  it('accepts style and global style (control)', () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expect(mutator.addViewsBlockStyle(MAIN, { kind: 'style', targets: 'app.api', style: { color: 'red' } }).changedFiles).toEqual(['views.c4']);
    expect(mutator.addViewsBlockStyle(MAIN, { kind: 'globalStyle', name: 'faded' }).changedFiles).toEqual(['views.c4']);
  });

  it('rejects an unknown block', () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expectRejected(mutator, 'block.index', () => mutator.updateViewsBlock({ file: 'views.c4', index: 9 }, { folder: 'X' }));
    expectRejected(mutator, 'block.index', () => mutator.addViewsBlockStyle({ file: 'model.c4', index: 0 }, { kind: 'globalStyle', name: 'faded' }));
    expectRejected(mutator, 'block.file', () => mutator.removeViewsBlockStyle({ file: 'nope.c4', index: 0 }, { index: 0 }));
    expectRejected(mutator, 'block.index', () => mutator.updateViewsBlockStyle({ file: 'views.c4', index: -1 }, { index: 0 }, { kind: 'style', style: { color: 'red' } }));
    expectRejected(mutator, 'block', () => mutator.updateViewsBlock(null as never, { folder: 'X' }));
    expectRejected(mutator, 'block', () => mutator.updateViewsBlock('x' as never, { folder: 'X' }));
  });

  it('rejects a target unresolved in the global scope and a bad color', () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expectRejected(mutator, 'rule.targets', () => mutator.addViewsBlockStyle(MAIN, { kind: 'style', targets: 'nope', style: { color: 'red' } }));
    expectRejected(mutator, 'rule.style.color', () => mutator.addViewsBlockStyle(MAIN, { kind: 'style', targets: 'app.api', style: { color: 'nocolor' } }));
    expectRejected(mutator, 'patch.targets', () => mutator.updateViewsBlockStyle(CORE, { index: 0 }, { kind: 'style', targets: 'nope' }));
    expectRejected(mutator, 'patch.style.color', () => mutator.updateViewsBlockStyle(CORE, { index: 0 }, { kind: 'style', style: { color: 'nocolor' } }));
  });

  it('rejects a target resolving to a deployment node in a shared style (D186)', () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expect(mutator.getElement('prod')).toBeNull();
    expectRejected(mutator, 'rule.targets', () => mutator.addViewsBlockStyle(MAIN, { kind: 'style', targets: 'prod', style: { color: 'red' } }));
  });

  it('rejects a folder with a line break', () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expectRejected(mutator, 'folder', () => mutator.updateViewsBlock(CORE, { folder: 'A\nB' }));
    expectRejected(mutator, 'folder', () => mutator.updateViewsBlock(CORE, { folder: 42 as never }));
  });

  it('rejects a block patch that is not an object', () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expectRejected(mutator, 'patch', () => mutator.updateViewsBlock(CORE, null as never));
    expectRejected(mutator, 'patch', () => mutator.updateViewsBlock(CORE, 5 as never));
  });

  it('rejects an unknown shared-style address or guard', () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expectRejected(mutator, 'address.index', () => mutator.removeViewsBlockStyle(CORE, { index: 9 }));
    expectRejected(mutator, 'address.index', () => mutator.removeViewsBlockStyle(CORE, { index: -1 }));
    expectRejected(mutator, 'address', () => mutator.removeViewsBlockStyle(CORE, null as never));
    expectRejected(mutator, 'address', () => mutator.removeViewsBlockStyle(CORE, 'x' as never));
    expectRejected(mutator, 'address.text', () => mutator.removeViewsBlockStyle(CORE, { index: 1, text: 'global style muted' }));
    expectRejected(mutator, 'address.index', () => mutator.updateViewsBlockStyle(CORE, { index: 2 }, { kind: 'style', style: { color: 'red' } }));
    expectRejected(mutator, 'before.index', () => mutator.addViewsBlockStyle(CORE, { kind: 'globalStyle', name: 'faded' }, { before: { index: 5 } }));
  });
});

describe('views block writes on an input with an unrelated LikeC4 error (row 68)', SLOW, () => {
  const INVALID = { ...readWorkspace('views-catalog'), 'broken.c4': 'model {\n  x -> ghost\n}\n' };

  it('adds a shared style and sets a folder, introducing no error', async () => {
    // P: the input has a LikeC4 error and parses.
    expect((await validateLikeC4(INVALID)).some((m) => m.startsWith('broken.c4'))).toBe(true);
    const mutator = LikeC4Mutator.fromFiles(INVALID);
    expect(mutator.addViewsBlockStyle({ file: 'operations.c4', index: 0 }, { kind: 'style', targets: 'shop', style: { color: 'red' } })).toEqual({
      changedFiles: ['operations.c4'],
    });
    expect(mutator.updateViewsBlock({ file: 'views.c4', index: 0 }, { folder: 'Main' })).toEqual({ changedFiles: ['views.c4'] });
    // operations.c4 is written with CRLF.
    expect(mutator.serialize()['operations.c4']).toBe(
      INVALID['operations.c4']!.replace('    color muted\r\n  }\r\n', '    color muted\r\n  }\r\n  style shop {\r\n    color red\r\n  }\r\n'),
    );
    expect(mutator.serialize()['views.c4']).toBe(INVALID['views.c4']!.replace(/^views \{/, "views 'Main' {"));
    await expectViewWriteOnInvalidInput(mutator, INVALID);
  });
});

describe('comments next to the folder of a views block are kept (INV-5)', () => {
  const MODEL = 'specification {\n  element e\n}\nmodel {\n  app = e\n}\n';
  const VIEW = "  view a {\n    include *\n  }\n}\n";
  const crlf = (text: string): string => text.replace(/\n/g, '\r\n');
  const BLOCK = { file: 'm.c4', index: 0 };

  it.each([
    ['a block comment, folder replaced', "views /* lead */ 'Ops' {\n", 'Team', "views /* lead */ 'Team' {\n"],
    ['a block comment, folder removed', "views /* lead */ 'Ops' {\n", null, 'views /* lead */ {\n'],
    ['a line comment, folder replaced', "views // lead\n  'Ops' {\n", 'Team', "views // lead\n  'Team' {\n"],
    ['a line comment, folder removed', "views // lead\n  'Ops' {\n", null, 'views // lead\n  {\n'],
    ['a comment after the folder, folder removed', "views 'Ops' /* tail */ {\n", null, 'views /* tail */ {\n'],
  ] as const)('%s', async (_, head, folder, expected) => {
    for (const eol of [(t: string) => t, crlf]) {
      const files = { 'm.c4': eol(`${MODEL}${head}${VIEW}`) };
      await expectValidLikeC4(files);
      const mutator = LikeC4Mutator.fromFiles(files);
      expect(mutator.updateViewsBlock(BLOCK, { folder })).toEqual({ changedFiles: ['m.c4'] });
      expect(mutator.serialize()['m.c4']).toBe(eol(`${MODEL}${expected}${VIEW}`));
      expect(mutator.listViewsBlocks()[0]!.folder).toBe(folder ?? undefined);
      await expectValidViewWrite(mutator, files);
    }
  });
});
