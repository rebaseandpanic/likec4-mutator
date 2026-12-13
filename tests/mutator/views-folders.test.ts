/**
 * View folders (lc4m-15.32.1 US-8, D180, P12, P20; rows 32–34 and 67): a
 * view's declaration moves into the first `views` block of its file with
 * the folder, or into a new block at the end of the file; `addView` writes
 * into the block of its folder.
 *
 * Expected values come from the spec and LikeC4 1.60.0: literal output
 * texts written by hand from the inputs, the computed views (title path,
 * node styles of the block's shared styles), LikeC4's linker
 * (`linkedCatalogueReferences`) and `validateLikeC4`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { computedViews, expectValidLikeC4, linkedCatalogueReferences, validateLikeC4 } from '../helpers/likec4-model.js';
import { expectValidViewWrite, expectViewWriteOnInvalidInput } from '../helpers/view-writes.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

function readWorkspace(name: string): Files {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  return Object.fromEntries(readdirSync(root).sort().map((file) => [file, readFileSync(join(root, file), 'utf8')]));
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
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(mutator.serialize()).toEqual(sources);
  expect(reads(mutator)).toBe(before);
}

/**
 * CAT-LINK: every reference LikeC4's linker sees in `before` — keyed by
 * file, role, text and ordinal among equal ones — is there in `after` with
 * the same target, and no other is (a move within one file keeps them all).
 */
async function expectCatalogueLinksKept(before: Files, after: Files): Promise<void> {
  const keyed = async (files: Files): Promise<Record<string, unknown>> => {
    const counts = new Map<string, number>();
    const result: Record<string, unknown> = {};
    for (const reference of await linkedCatalogueReferences(files)) {
      const prefix = JSON.stringify([reference.file, reference.role, reference.text]);
      const ordinal = counts.get(prefix) ?? 0;
      counts.set(prefix, ordinal + 1);
      result[`${prefix}#${ordinal}`] = reference.target;
    }
    return result;
  };
  const was = await keyed(before);
  expect(Object.values(was).filter((target) => target !== null).length, 'resolved references before the write').toBeGreaterThan(0);
  expect(await keyed(after)).toEqual(was);
}

const SPEC = `specification {
  element e
}
model {
  app = e {
    api = e
    db = e
  }
  web = e
}
`;

/** The moved view, as written in the `Ops` block: indented four spaces, with a comment above it. */
const MOVED_IN_OPS = `    // the moved view
    view moved extends base {
      title 'Moved'
      include app.api with {
        navigateTo base
      }
      include app.db
    }
`;

/** The same declaration at two spaces, as it reads after a move into a block indented two spaces. */
const MOVED = `  // the moved view
  view moved extends base {
    title 'Moved'
    include app.api with {
      navigateTo base
    }
    include app.db
  }
`;

const BLOCK_0 = `views {
  style app.api {
    color red
  }
  view base {
    include *
  }
}
`;
const OPS_HEAD = `views 'Ops' {
    style app.db {
      color green
    }
`;
const TEAM_BLOCK = `views 'Team' {
  style web {
    color amber
  }
  view other {
    include web
  }
}
`;

/** Row 32: three blocks with shared styles carrying references; `moved` in `Ops`. */
const FOLDERS: Files = { 'm.c4': `${SPEC}${BLOCK_0}${OPS_HEAD}${MOVED_IN_OPS}}\n${TEAM_BLOCK}` };

describe('a view moved into the block of its folder (row 32)', SLOW, () => {
  it('the input is valid; the Ops style applies to moved, the Team style does not', async () => {
    await expectValidLikeC4(FOLDERS);
    const moved = (await computedViews(FOLDERS)).moved!;
    expect(moved.title).toBe('Ops / Moved');
    expect([moved.nodeDetails['app.db']!.color, moved.nodeDetails['web']!.color]).toEqual(['green', 'primary']);
  });

  it('moves the declaration into the existing block of the folder', async () => {
    const mutator = LikeC4Mutator.fromFiles(FOLDERS);
    expect(mutator.updateView('moved', { folder: 'Team' })).toEqual({ changedFiles: ['m.c4'] });
    const after = mutator.serialize();
    // The text moves as written, re-indented; the block it leaves stays.
    expect(after['m.c4']).toBe(`${SPEC}${BLOCK_0}${OPS_HEAD}}\n${TEAM_BLOCK.replace(/\}\n$/, `${MOVED}}\n`)}`);
    expect(mutator.getView('moved')!.folder).toBe('Team');
    expect(mutator.listViewsBlocks().map((b) => [b.folder ?? null, b.views])).toEqual([
      [null, ['base']],
      ['Ops', []],
      ['Team', ['other', 'moved']],
    ]);
    const moved = (await computedViews(after)).moved!;
    expect(moved.title).toBe('Team / Moved');
    // The new block's shared style applies, the old one's no longer does.
    expect([moved.nodeDetails['app.db']!.color, moved.nodeDetails['web']!.color]).toEqual(['primary', 'amber']);
    await expectValidViewWrite(mutator, FOLDERS);
    await expectCatalogueLinksKept(FOLDERS, after);
  });

  it('moves the declaration into a new block at the end of the file', async () => {
    const mutator = LikeC4Mutator.fromFiles(FOLDERS);
    expect(mutator.updateView('moved', { folder: 'New' })).toEqual({ changedFiles: ['m.c4'] });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(`${SPEC}${BLOCK_0}${OPS_HEAD}}\n${TEAM_BLOCK}\nviews 'New' {\n${MOVED}}\n`);
    expect(mutator.listViewsBlocks().map((b) => [b.index, b.folder ?? null, b.views])).toEqual([
      [0, null, ['base']],
      [1, 'Ops', []],
      [2, 'Team', ['other']],
      [3, 'New', ['moved']],
    ]);
    const moved = (await computedViews(after)).moved!;
    expect(moved.title).toBe('New / Moved');
    expect([moved.nodeDetails['app.db']!.color, moved.nodeDetails['web']!.color]).toEqual(['primary', 'primary']);
    await expectValidViewWrite(mutator, FOLDERS);
    await expectCatalogueLinksKept(FOLDERS, after);
  });

  it('an update without a folder keeps the view in its block', () => {
    const mutator = LikeC4Mutator.fromFiles(FOLDERS);
    expect(mutator.updateView('moved', { title: 'Renamed' })).toEqual({ changedFiles: ['m.c4'] });
    expect(mutator.serialize()['m.c4']).toBe(FOLDERS['m.c4']!.replace("      title 'Moved'\n", "      title 'Renamed'\n"));
    expect(mutator.getView('moved')!.folder).toBe('Ops');
    expect(mutator.listViewsBlocks().map((b) => [b.folder ?? null, b.views])).toEqual([
      [null, ['base']],
      ['Ops', ['moved']],
      ['Team', ['other']],
    ]);
  });

  it("a move keeps another file's references untouched", async () => {
    // References of n.c4 lie at offsets before, inside and after the moved declaration's range in m.c4.
    const files: Files = { ...FOLDERS, 'n.c4': `model {\n${'  web -> app.api\n'.repeat(80)}}\n` };
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.updateView('moved', { folder: 'Team' })).toEqual({ changedFiles: ['m.c4'] });
    const after = mutator.serialize();
    expect(after['n.c4']).toBe(files['n.c4']);
    expect(after['m.c4']).toBe(`${SPEC}${BLOCK_0}${OPS_HEAD}}\n${TEAM_BLOCK.replace(/\}\n$/, `${MOVED}}\n`)}`);
    await expectValidViewWrite(mutator, files);
  });
});

describe('an unnamed view whose body holds a reference moves among other unnamed views (row 32)', SLOW, () => {
  const MODEL = 'specification {\n  element system\n}\nmodel {\n  app = system\n}\n';
  /** An unnamed view titled `title` that includes `app`. */
  const unnamed = (title: string) => `  view {\n    title '${title}'\n    include app\n  }\n`;
  const A = unnamed('A');
  /**
   * The first block holds the named n, then the unnamed B, A (m.c4 #2) and C; the `X` block holds
   * three unnamed views around a named one.  n.c4 holds three unnamed views in its first block.
   */
  const M = `${MODEL}views {\n  view n {\n    include app\n  }\n${unnamed('B')}${A}${unnamed('C')}}\n` +
    `views 'X' {\n${unnamed('X1')}  view d {\n    include app\n  }\n${unnamed('X2')}${unnamed('X3')}}\n`;
  const N = `views {\n${unnamed('N1')}${unnamed('N2')}${unnamed('N3')}}\n`;

  it.each([
    { name: 'into the X block, after its views', files: { 'm.c4': M, 'n.c4': N }, folder: 'X', after: M.replace(A, '').replace(`${unnamed('X3')}}\n`, `${unnamed('X3')}${A}}\n`) },
    { name: 'into an existing empty block', files: { 'm.c4': `${M}views 'Y' {\n}\n`, 'n.c4': N }, folder: 'Y', after: `${M.replace(A, '')}views 'Y' {\n${A}}\n` },
  ])('$name: written, every other file unchanged, and the view read at its new address', async ({ files, folder, after }) => {
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.updateView({ file: 'm.c4', occurrence: 2 }, { folder })).toEqual({ changedFiles: ['m.c4'] });
    expect(mutator.serialize()).toEqual({ ...files, 'm.c4': after });
    // B, C, then X1, X2, X3 come before the moved A among the unnamed views of m.c4.
    expect(mutator.getView({ file: 'm.c4', occurrence: 6 })).toMatchObject({ title: 'A', folder });
    expect(mutator.getView({ file: 'm.c4', occurrence: 2 })).toMatchObject({ title: 'C' });
    await expectValidLikeC4(mutator.serialize());
  });

  it('a named view moves out of a block that holds thirteen unnamed views with references: written, each keeps its address', async () => {
    const view = '  view a {\n    include app\n  }\n';
    const titles = Array.from({ length: 13 }, (_, i) => `U${i}`);
    const many = titles.map(unnamed).join('');
    const mutator = LikeC4Mutator.fromFiles({ 'm.c4': `${MODEL}views {\n${view}${many}}\n` });
    expect(mutator.updateView('a', { folder: 'X' })).toEqual({ changedFiles: ['m.c4'] });
    expect(mutator.serialize()).toEqual({ 'm.c4': `${MODEL}views {\n${many}}\n\nviews 'X' {\n${view}}\n` });
    expect(titles.map((_, i) => mutator.getView({ file: 'm.c4', occurrence: i + 1 })?.title)).toEqual(titles);
    await expectValidLikeC4(mutator.serialize());
  });
});

describe('folder edges (row 33)', SLOW, () => {
  /** `moved` in `Ops`, and the first block of the file has no folder. */
  const OPS_FIRST: Files = { 'm.c4': `${SPEC}${OPS_HEAD}${MOVED_IN_OPS}}\n${BLOCK_0}` };

  it.each([['null', null], ["''", ''], ["'   '", '   ']] as const)(
    'folder %s goes to the first block without a folder',
    async (_, folder) => {
      await expectValidLikeC4(OPS_FIRST);
      const mutator = LikeC4Mutator.fromFiles(OPS_FIRST);
      expect(mutator.updateView('moved', { folder })).toEqual({ changedFiles: ['m.c4'] });
      expect(mutator.serialize()['m.c4']).toBe(`${SPEC}${OPS_HEAD}}\n${BLOCK_0.replace(/\}\n$/, `${MOVED}}\n`)}`);
      expect(mutator.getView('moved')!.folder).toBeUndefined();
      expect((await computedViews(mutator.serialize())).moved!.title).toBe('Moved');
      await expectValidViewWrite(mutator, OPS_FIRST);
    },
  );

  it.each([['null', null], ["''", ''], ["'   '", '   ']] as const)(
    'folder %s writes a new views block without a folder when the file has none',
    async (_, folder) => {
      const files = { 'm.c4': `${SPEC}${OPS_HEAD}${MOVED_IN_OPS}  view base {\n    include *\n  }\n}\n` };
      await expectValidLikeC4(files);
      const mutator = LikeC4Mutator.fromFiles(files);
      mutator.updateView('moved', { folder });
      const after = mutator.serialize()['m.c4']!;
      expect(after).toBe(`${SPEC}${OPS_HEAD}  view base {\n    include *\n  }\n}\n\nviews {\n${MOVED}}\n`);
      expect(after).not.toContain("views ''");
      await expectValidViewWrite(mutator, files);
    },
  );

  it('the folder the view already has changes nothing', () => {
    for (const [id, folder] of [['moved', 'Ops'], ['base', null], ['base', ''], ['base', '  ']] as const) {
      const mutator = LikeC4Mutator.fromFiles(FOLDERS);
      expect(mutator.updateView(id, { folder }), `${id} → ${JSON.stringify(folder)}`).toEqual({ changedFiles: [] });
      expect(mutator.serialize()).toEqual(FOLDERS);
    }
  });

  it("writes a folder with ' and } escaped, and it reads back equal", async () => {
    const mutator = LikeC4Mutator.fromFiles(FOLDERS);
    mutator.updateView('moved', { folder: "It's {x}" });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(`${SPEC}${BLOCK_0}${OPS_HEAD}}\n${TEAM_BLOCK}\nviews 'It\\'s {x}' {\n${MOVED}}\n`);
    expect(mutator.getView('moved')!.folder).toBe("It's {x}");
    expect((await computedViews(after)).moved!.title).toBe("It's {x} / Moved");
    await expectValidViewWrite(mutator, FOLDERS);
  });

  it('keeps CRLF line endings', async () => {
    const crlf = (text: string): string => text.replace(/\n/g, '\r\n');
    const files = { 'm.c4': crlf(FOLDERS['m.c4']!) };
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.updateView('moved', { folder: 'Team' });
    expect(mutator.serialize()['m.c4']).toBe(crlf(`${SPEC}${BLOCK_0}${OPS_HEAD}}\n${TEAM_BLOCK.replace(/\}\n$/, `${MOVED}}\n`)}`));
    mutator.updateView('moved', { folder: 'New' });
    expect(mutator.serialize()['m.c4']).toBe(crlf(`${SPEC}${BLOCK_0}${OPS_HEAD}}\n${TEAM_BLOCK}\nviews 'New' {\n${MOVED}}\n`));
    await expectValidViewWrite(mutator, files);
  });

  it('rejects a folder with a line break, and an unknown view', () => {
    const mutator = LikeC4Mutator.fromFiles(FOLDERS);
    expectRejected(mutator, 'folder', () => mutator.updateView('moved', { folder: 'A\nB' }));
    expectRejected(mutator, 'folder', () => mutator.updateView('moved', { folder: 'A\r\nB' }));
    expectRejected(mutator, 'folder', () => mutator.updateView('moved', { title: 'T', folder: 'A\rB' }));
    expectRejected(mutator, 'id', () => mutator.updateView('nope', { folder: 'Team' }));
  });
});

describe('addView with a folder (row 34)', SLOW, () => {
  it('writes into the block of that folder of the chosen file', async () => {
    const mutator = LikeC4Mutator.fromFiles(FOLDERS);
    mutator.addView({ id: 'fresh', type: 'element', title: 'Fresh', folder: 'Ops' });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(
      // A block's new member is indented one level from the block, as addView writes without a folder.
      `${SPEC}${BLOCK_0}${OPS_HEAD}${MOVED_IN_OPS}  view fresh {\n    title 'Fresh'\n    include *\n    autoLayout TopBottom\n  }\n}\n${TEAM_BLOCK}`,
    );
    expect(mutator.getView('fresh')!.folder).toBe('Ops');
    expect((await computedViews(after)).fresh!.title).toBe('Ops / Fresh');
    await expectValidViewWrite(mutator, FOLDERS);
  });

  it('writes a new block at the end of the file for a new folder', async () => {
    const mutator = LikeC4Mutator.fromFiles(FOLDERS);
    mutator.addView({ id: 'fresh', type: 'element', folder: 'New' });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(`${FOLDERS['m.c4']}\nviews 'New' {\n  view fresh {\n    include *\n    autoLayout TopBottom\n  }\n}\n`);
    expect((await computedViews(after)).fresh!.title).toBe('New / fresh');
    await expectValidViewWrite(mutator, FOLDERS);
  });

  it('without a folder writes into the first block of the file, whatever its folder', async () => {
    const files = { 'm.c4': `${SPEC}${TEAM_BLOCK}${BLOCK_0}` };
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.addView({ id: 'fresh', type: 'element' });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(
      `${SPEC}${TEAM_BLOCK.replace(/\}\n$/, '  view fresh {\n    include *\n    autoLayout TopBottom\n  }\n}\n')}${BLOCK_0}`,
    );
    expect(mutator.getView('fresh')!.folder).toBe('Team');
    expect((await computedViews(after)).fresh!.title).toBe('Team / fresh');
    await expectValidViewWrite(mutator, files);
  });

  it('a null folder writes into the first block without a folder', () => {
    const files = { 'm.c4': `${SPEC}${TEAM_BLOCK}${BLOCK_0}` };
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.addView({ id: 'fresh', type: 'element', folder: null });
    expect(mutator.serialize()['m.c4']).toBe(
      `${SPEC}${TEAM_BLOCK}${BLOCK_0.replace(/\}\n$/, '  view fresh {\n    include *\n    autoLayout TopBottom\n  }\n}\n')}`,
    );
  });

  it.each([['null', null], ["''", ''], ["'   '", '   ']] as const)(
    'folder %s writes a new views block without a folder when the file has none',
    async (_, folder) => {
      const files = { 'm.c4': `${SPEC}${TEAM_BLOCK}` };
      const mutator = LikeC4Mutator.fromFiles(files);
      mutator.addView({ id: 'fresh', type: 'element', folder });
      const after = mutator.serialize()['m.c4']!;
      expect(after).toBe(`${SPEC}${TEAM_BLOCK}\nviews {\n  view fresh {\n    include *\n    autoLayout TopBottom\n  }\n}\n`);
      expect(after).not.toContain("views ''");
      expect(mutator.getView('fresh')!.folder).toBeUndefined();
      await expectValidViewWrite(mutator, files);
    },
  );

  it('rejects a folder with a line break', () => {
    const mutator = LikeC4Mutator.fromFiles(FOLDERS);
    expectRejected(mutator, 'folder', () => mutator.addView({ id: 'fresh', type: 'element', folder: 'A\nB' }));
  });
});

describe('a folder move on an input with an unrelated LikeC4 error (row 67)', SLOW, () => {
  const INVALID = { ...readWorkspace('views-catalog'), 'broken.c4': 'model {\n  x -> ghost\n}\n' };

  it('moves the view into a new block, introducing no error', async () => {
    // P: the input has a LikeC4 error and parses.
    expect((await validateLikeC4(INVALID)).some((m) => m.startsWith('broken.c4'))).toBe(true);
    const mutator = LikeC4Mutator.fromFiles(INVALID);
    expect(mutator.updateView('operations', { folder: 'New' })).toEqual({ changedFiles: ['operations.c4'] });
    // The fixture is written with CRLF; the declaration's lines go, the blank lines around them stay.
    expect(INVALID['operations.c4']).toContain('\r\n');
    expect(mutator.serialize()['operations.c4']).toBe(
      (
        "views 'Operations' {\n  style * {\n    color muted\n  }\n\n\n  dynamic view settlement {\n    shop.orders -> shop.ledger\n  }\n}\n" +
        "\nviews 'New' {\n  view operations {\n    include shop.**\n  }\n}\n"
      ).replace(/\n/g, '\r\n'),
    );
    expect(mutator.getView('operations')!.folder).toBe('New');
    await expectViewWriteOnInvalidInput(mutator, INVALID);
  });
});
