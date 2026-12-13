/**
 * Explicit creation of an unnamed element view through the SDK (lc4m-59
 * US-2, SC-002, INV-1; row R013 of the lc4m-59 test matrix): `addView` with
 * `id: null` without a clause, with `target` and with `extends`, the address
 * it returns, and the named-creation checks it shares.
 *
 * Expected sides: the address `listViews` reports after the write (the
 * contract's single address fact), LikeC4 1.60.0's parse of the written
 * file, and the text a named creation with the same options writes, minus
 * the name token (US-2: "the same placement and checks as a named view").
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, type AddUnnamedViewOpts } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { expectValidLikeC4, parsedViews } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

/**
 * The folder `Team` is the first block of `v.c4`; a later block holds an
 * unnamed element view, so a view added to `Team` is the file's first
 * unnamed view, not its last.
 */
const FILES = {
  'v.c4': `specification {
  element system
  element container
}
model {
  app = system {
    web = container
    api = container
  }
}
views 'Team' {
  view parent {
    include *
  }
  dynamic view dyn {
    include app.web
  }
}
views 'Later' {
  view of app.api {
    include *
  }
}
`,
};

type Clause = Pick<AddUnnamedViewOpts, 'target' | 'extends'>;

const CREATIONS: Array<{ name: string; clause: Clause; native: { viewOf?: string; extends?: string } }> = [
  { name: 'without a clause', clause: {}, native: {} },
  { name: 'with target', clause: { target: 'app.web' }, native: { viewOf: 'app.web' } },
  { name: 'with extends', clause: { extends: 'parent' }, native: { extends: 'parent' } },
];

describe('addView with id: null (R013)', SLOW, () => {
  it.each(CREATIONS)('creates an unnamed element view $name and returns the address listViews reports', async ({ clause, native }) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const result = m.addView({ id: null, type: 'element', folder: 'Team', title: 'Fresh', ...clause });

    // The new view is the first unnamed view of the file: the one in `Later` is now second.
    expect(result).toEqual({ address: { file: 'v.c4', occurrence: 1 } });
    const reread = m.listViews().filter((view) => view.title === 'Fresh');
    expect(reread).toHaveLength(1);
    expect(reread[0]!.id).toBeNull();
    expect(reread[0]!.address).toEqual(result.address);
    expect(m.getView(result.address)?.title).toBe('Fresh');

    const after = m.serialize();
    await expectValidLikeC4(after);
    const unnamed = (await parsedViews(after)).filter((entry) => !entry.named && entry.view.title?.endsWith('Fresh'));
    expect(unnamed).toHaveLength(1);
    expect(unnamed[0]!.view._type).toBe('element');
    expect(unnamed[0]!.view.viewOf).toBe(native.viewOf);
    expect(unnamed[0]!.view.extends).toBe(native.extends);
  });

  it.each(CREATIONS)('writes the text of a named creation $name, minus the name token', ({ clause }) => {
    const named = LikeC4Mutator.fromFiles(FILES);
    expect(named.addView({ id: 'fresh', type: 'element', folder: 'Team', title: 'Fresh', ...clause })).toBeUndefined();
    const unnamed = LikeC4Mutator.fromFiles(FILES);
    unnamed.addView({ id: null, type: 'element', folder: 'Team', title: 'Fresh', ...clause });

    const namedText = named.serialize()['v.c4']!;
    expect(namedText.split('view fresh').length).toBe(2);
    expect(unnamed.serialize()['v.c4']).toBe(namedText.replace('view fresh', 'view'));
  });

  it('after an unnamed view of the same block: the second unnamed view of the file', () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const result = m.addView({ id: null, type: 'element', folder: 'Later', title: 'Fresh' });
    expect(result).toEqual({ address: { file: 'v.c4', occurrence: 2 } });
    expect(m.listViews().filter((view) => view.id === null).map((view) => [view.title, view.address]))
      .toEqual([[undefined, { file: 'v.c4', occurrence: 1 }], ['Fresh', { file: 'v.c4', occurrence: 2 }]]);
  });

  it("the address is the target file's own, even where another file's views start at offsets inside the inserted text", () => {
    const B = 'views {\n  view {\n  }\n}\n';
    const files = {
      'a.c4': `//${' '.repeat(12)}\nviews {\n  view x {\n  }\n  view {\n  }\n}\n`,
      'b.c4': B,
      's.c4': 'specification {\n  element system\n}\nmodel {\n  app = system\n}\n',
    };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.addView({ id: null, type: 'element', file: 'b.c4' })).toEqual({ address: { file: 'b.c4', occurrence: 2 } });
    const after = m.serialize()['b.c4']!;
    expect(after).toBe('views {\n  view {\n  }\n  view {\n    include *\n    autoLayout TopBottom\n  }\n}\n');
    // P: the named and the unnamed view of a.c4 start inside the range of b.c4 the write inserted.
    const start = B.lastIndexOf('}');
    const end = start + after.length - B.length;
    for (const offset of [files['a.c4'].indexOf('view x'), files['a.c4'].indexOf('view {')]) {
      expect(offset).toBeGreaterThanOrEqual(start);
      expect(offset).toBeLessThan(end);
    }
    expect(m.getView({ file: 'b.c4', occurrence: 2 })).toMatchObject({ id: null, address: { file: 'b.c4', occurrence: 2 } });
  });
});

describe('addView with id: null refuses as a named creation does (R013)', SLOW, () => {
  it.each([
    { name: 'a target that does not resolve', opts: { target: 'nope' }, field: 'target' },
    { name: 'extends naming a dynamic view', opts: { extends: 'dyn' }, field: 'extends' },
    { name: 'both target and extends', opts: { target: 'app.web', extends: 'parent' }, field: 'extends' },
  ])('$name is refused on $field and writes nothing', ({ opts, field }) => {
    const named = LikeC4Mutator.fromFiles(FILES);
    const namedError = refusal(() => named.addView({ id: 'fresh', type: 'element', ...opts }));
    expect(namedError.field).toBe(field);

    const m = LikeC4Mutator.fromFiles(FILES);
    const error = refusal(() => m.addView({ id: null, type: 'element', ...opts }));
    expect(error.field).toBe(field);
    expect(m.serialize()).toEqual(FILES);
  });
});

function refusal(write: () => unknown): InvalidWriteError {
  try {
    write();
  } catch (err) {
    expect(err).toBeInstanceOf(InvalidWriteError);
    return err as InvalidWriteError;
  }
  throw new Error('the write was not refused');
}
