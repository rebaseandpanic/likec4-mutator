/**
 * Removing global definitions (lc4m-15.32.1 US-9, D183, P9, FR-003, INV-9;
 * rows 43, 44, 45 and 71): references in view rules, nested groups and the
 * shared styles of `views` blocks reject the removal or are cascaded; a
 * view's last content — a `global predicate` to a non-empty group counts
 * (CP) — is protected in both modes.
 *
 * Expected values come from the spec and LikeC4 1.60.0: literal output
 * texts and reference lists written by hand from the inputs, the computed
 * views compared with hand-written texts (CMP+), and `validateLikeC4`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError, ReferencedRemovalError, type RemovalReference } from '../../src/mutator/write-checks.js';
import { computedViews, expectAcceptedWrite, expectValidLikeC4, validateLikeC4 } from '../helpers/likec4-model.js';
import { expectSameComputedView, expectViewWriteOnInvalidInput } from '../helpers/view-writes.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

function readWorkspace(name: string): Files {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  return Object.fromEntries(readdirSync(root).sort().map((file) => [file, readFileSync(join(root, file), 'utf8')]));
}

/** `{ file, line, column }` of the `occurrence`-th `needle` in `files[file]` (1-based), from the test's own input. */
function at(files: Files, file: string, needle: string, occurrence = 0): { file: string; line: number; column: number } {
  const text = files[file]!;
  let offset = -1;
  for (let i = 0; i <= occurrence; i++) {
    offset = text.indexOf(needle, offset + 1);
    if (offset < 0) throw new Error(`test input: '${needle}' #${occurrence} not found in ${file}`);
  }
  const before = text.slice(0, offset);
  const line = before.split('\n').length;
  return { file, line, column: offset - (before.lastIndexOf('\n') + 1) + 1 };
}

/** The `global-reference` entry of the name written after the `occurrence`-th `keyword` (`global predicate g`). */
function ref(files: Files, file: string, keyword: string, place: { view: string } | { viewsBlock: { file: string; index: number } }, occurrence = 0): RemovalReference {
  const found = at(files, file, keyword, occurrence);
  return { ...found, column: found.column + keyword.lastIndexOf(' ') + 1, role: 'global-reference', cascadable: true, ...place };
}

/** RRE: `write` throws a `ReferencedRemovalError` on `name`; sources and reads are unchanged. */
function expectRRE(mutator: LikeC4Mutator, write: () => unknown): ReferencedRemovalError {
  const sources = mutator.serialize();
  const reads = JSON.stringify([mutator.listViews(), mutator.listViewsBlocks(), mutator.getGlobals()]);
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(ReferencedRemovalError);
  expect((error as ReferencedRemovalError).field).toBe('name');
  expect(mutator.serialize()).toEqual(sources);
  expect(JSON.stringify([mutator.listViews(), mutator.listViewsBlocks(), mutator.getGlobals()])).toBe(reads);
  return error as ReferencedRemovalError;
}

const HEAD = `specification {
  element e
  deploymentNode node
}
model {
  app = e {
    api = e
    db = e
  }
}
deployment {
  prod = node
}
`;
const GLOBAL = `global {
  predicateGroup g {
    include app.api
  }
  style s app.db {
    color red
  }
}
`;
const VIEWS = `views {
  global style s
  view v {
    include app
    global predicate g
    group {
      group {
        global predicate g
      }
    }
    global style s
  }
}
views 'Bare' {
  global style s
}
views 'Deploy' {
  global style s
  deployment view d {
    include prod
  }
}
`;
const FILES: Files = { 'm.c4': `${HEAD}${GLOBAL}${VIEWS}` };

describe('removeGlobal: references from view rules, nested groups and the three block forms (row 43)', SLOW, () => {
  it('the input is valid', async () => {
    await expectValidLikeC4(FILES);
  });

  it('rejects by default, listing every reference with its view or views block', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expect(expectRRE(mutator, () => mutator.removeGlobal('predicateGroup', 'g')).references).toEqual([
      ref(FILES, 'm.c4', 'global predicate g', { view: 'v' }, 0),
      ref(FILES, 'm.c4', 'global predicate g', { view: 'v' }, 1),
    ]);
    expect(expectRRE(mutator, () => mutator.removeGlobal('style', 's')).references).toEqual([
      ref(FILES, 'm.c4', 'global style s', { viewsBlock: { file: 'm.c4', index: 0 } }, 0),
      ref(FILES, 'm.c4', 'global style s', { view: 'v' }, 1),
      ref(FILES, 'm.c4', 'global style s', { viewsBlock: { file: 'm.c4', index: 1 } }, 2),
      ref(FILES, 'm.c4', 'global style s', { viewsBlock: { file: 'm.c4', index: 2 } }, 3),
    ]);
  });

  it("lists a views block of a second file by its index in that file", () => {
    const files = { ...FILES, 'n.c4': 'views {\n  global style s\n}\n' };
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(expectRRE(mutator, () => mutator.removeGlobal('style', 's')).references).toEqual([
      ref(files, 'm.c4', 'global style s', { viewsBlock: { file: 'm.c4', index: 0 } }, 0),
      ref(files, 'm.c4', 'global style s', { view: 'v' }, 1),
      ref(files, 'm.c4', 'global style s', { viewsBlock: { file: 'm.c4', index: 1 } }, 2),
      ref(files, 'm.c4', 'global style s', { viewsBlock: { file: 'm.c4', index: 2 } }, 3),
      ref(files, 'n.c4', 'global style s', { viewsBlock: { file: 'n.c4', index: 0 } }, 0),
    ]);
  });

  it('cascade removes the referring rules and the groups they empty', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    const result = mutator.removeGlobal('predicateGroup', 'g', { cascade: true });
    expect(result.changedFiles).toEqual(['m.c4']);
    expect(result.cascaded).toEqual(
      [0, 1].map((i) => {
        const { file, line, column } = ref(FILES, 'm.c4', 'global predicate g', { view: 'v' }, i);
        return { file, line, column, role: 'global-reference' };
      }),
    );
    const views = VIEWS.replace('    global predicate g\n    group {\n      group {\n        global predicate g\n      }\n    }\n', '');
    const after = mutator.serialize();
    expect(after).toEqual({ 'm.c4': `${HEAD}${GLOBAL.replace('  predicateGroup g {\n    include app.api\n  }\n', '')}${views}` });
    await expectSameComputedView(after, { 'm.c4': `${HEAD}views {\n  view v {\n    include app\n  }\n}\n` }, 'v');
    await expectAcceptedWrite(FILES, mutator.serialize());
  });

  it('cascade removes the shared styles of a block with views, a block without views and a block with only deployment views', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    const result = mutator.removeGlobal('style', 's', { cascade: true });
    expect(result.cascaded!.map((r) => r.line)).toEqual([0, 1, 2, 3].map((i) => at(FILES, 'm.c4', 'global style s', i).line));
    const after = mutator.serialize();
    expect(after).toEqual({ 'm.c4': `${HEAD}${GLOBAL.replace('  style s app.db {\n    color red\n  }\n', '')}${VIEWS.split('    global style s\n').join('').split('  global style s\n').join('')}` });
    expect(mutator.listViewsBlocks().map((b) => b.styles.length)).toEqual([0, 0, 0]);
    // app.db is no longer red in v.
    expect((await computedViews(after)).v!.nodeDetails['app.db']?.color ?? 'absent').not.toBe('red');
    await expectAcceptedWrite(FILES, mutator.serialize());
  });
});

describe('the last-content guard, with accepted controls; atomicity (row 44)', SLOW, () => {
  it("a view whose only content is the global predicate is protected in both modes", () => {
    const files = { 'm.c4': `${HEAD}${GLOBAL}views {\n  view w {\n    global predicate g\n  }\n}\n` };
    const mutator = LikeC4Mutator.fromFiles(files);
    expectRRE(mutator, () => mutator.removeGlobal('predicateGroup', 'g'));
    const error = expectRRE(mutator, () => mutator.removeGlobal('predicateGroup', 'g', { cascade: true }));
    expect(error.references).toEqual([ref(files, 'm.c4', 'global predicate g', { view: 'w' })]);
  });

  it('control: the same view with an include keeps it; the cascade removes the reference', async () => {
    const files = { 'm.c4': `${HEAD}${GLOBAL}views {\n  view w {\n    include app\n    global predicate g\n  }\n}\n` };
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.removeGlobal('predicateGroup', 'g', { cascade: true });
    expect(mutator.serialize()).toEqual({ 'm.c4': `${HEAD}${GLOBAL.replace('  predicateGroup g {\n    include app.api\n  }\n', '')}views {\n  view w {\n    include app\n  }\n}\n` });
    expect(Object.keys(await computedViews(mutator.serialize()))).toContain('w');
    await expectAcceptedWrite(files, mutator.serialize());
  });

  it('control: an unreferenced definition is removed', async () => {
    const files = { 'm.c4': `${HEAD}${GLOBAL}` };
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.removeGlobal('style', 's')).toEqual({ changedFiles: ['m.c4'] });
    expect(mutator.serialize()).toEqual({ 'm.c4': `${HEAD}global {\n  predicateGroup g {\n    include app.api\n  }\n}\n` });
    await expectValidLikeC4(mutator.serialize());
  });

  it('a removal from a file that would not parse is refused on name, changing nothing', () => {
    // A stray `}` at the end: the file has a syntax error before the write.
    const files = { 'm.c4': `${HEAD}${GLOBAL}}\n` };
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.getGlobals().styles.map((d) => d.name)).toEqual(['s']);
    let error: unknown;
    try {
      mutator.removeGlobal('style', 's');
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('name');
    expect(mutator.serialize()).toEqual(files);
  });

  it('a cascade rejected for a view in the second file leaves the first byte-identical (FR-003)', () => {
    const files = {
      'a.c4': `${HEAD}${GLOBAL}views {\n  view v {\n    include app\n    global predicate g\n  }\n}\n`,
      'b.c4': 'views {\n  view w {\n    global predicate g\n  }\n}\n',
    };
    const mutator = LikeC4Mutator.fromFiles(files);
    expectRRE(mutator, () => mutator.removeGlobal('predicateGroup', 'g', { cascade: true }));
    expect(mutator.serialize()).toEqual(files);
  });

  it('rejects an unknown definition or type', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    for (const [type, name, field] of [['predicateGroup', 'nope', 'name'], ['styleGroup', 's', 'name'], ['bogus', 'g', 'type']] as const) {
      let error: unknown;
      try {
        mutator.removeGlobal(type as never, name);
      } catch (err) {
        error = err;
      }
      expect(error).toBeInstanceOf(InvalidWriteError);
      expect((error as InvalidWriteError).field).toBe(field);
    }
    expect(mutator.serialize()).toEqual(FILES);
  });
});

describe('CP on removeElement with cascade (row 45)', SLOW, () => {
  const withGroup = (group: string): Files => ({
    'm.c4': `${HEAD}global {\n  predicateGroup g {${group}}\n}\nviews {\n  view v {\n    include app.api\n    global predicate g\n  }\n}\n`,
  });

  it('(a) a global predicate to a non-empty group is content: the view keeps it and is computed', async () => {
    const files = withGroup('\n    include app.db\n  ');
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.removeElement('app.api', { cascade: true });
    const after = mutator.serialize()['m.c4']!;
    expect(after).toBe(
      files['m.c4']!.replace('    api = e\n', '').replace('    include app.api\n    global predicate g\n', '    global predicate g\n'),
    );
    expect((await computedViews(mutator.serialize())).v!.nodes).toEqual(['app.db']);
    await expectAcceptedWrite(files, mutator.serialize());
  });

  it('(b) a global predicate to an empty group is no content: the cascade is rejected (D77)', () => {
    const files = withGroup(' ');
    const mutator = LikeC4Mutator.fromFiles(files);
    let error: unknown;
    try {
      mutator.removeElement('app.api', { cascade: true });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(ReferencedRemovalError);
    expect((error as ReferencedRemovalError).field).toBe('fqn');
    expect(mutator.serialize()).toEqual(files);
  });
});

describe('a global removal on an input with an unrelated LikeC4 error (row 71)', SLOW, () => {
  const INVALID = { ...readWorkspace('views-catalog'), 'broken.c4': 'model {\n  x -> ghost\n}\n' };

  it('removes a referenced predicate group with cascade, introducing no error', async () => {
    // P: the input has a LikeC4 error and parses.
    expect((await validateLikeC4(INVALID)).some((m) => m.startsWith('broken.c4'))).toBe(true);
    const mutator = LikeC4Mutator.fromFiles(INVALID);
    const result = mutator.removeGlobal('predicateGroup', 'coreServices', { cascade: true });
    expect(result.changedFiles).toEqual(['spec.c4', 'views.c4']);
    expect(mutator.serialize()).toEqual({
      ...INVALID,
      'spec.c4': INVALID['spec.c4']!.replace('  predicateGroup coreServices {\n    include element.kind = service\n  }\n', ''),
      'views.c4': INVALID['views.c4']!.replace('    global predicate coreServices\n', ''),
    });
    await expectViewWriteOnInvalidInput(mutator, INVALID);
  });
});
