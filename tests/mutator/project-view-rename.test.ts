/**
 * Renaming a view in a workspace under the released write permissions
 * (lc4m-59 US-1, SC-001, Binding rule, INV-4; rows R021–R024 of the lc4m-59
 * test matrix): a project root's sources are editable only there, and
 * `shared/` — outside every root, reached through `include.paths` — is
 * read-only in every project that reads it.  The id collision per
 * interpretation, shared references that keep their targets, the
 * `interpretation-conflict` refusal with each project's binding, and the
 * protected and unprovable references.
 *
 * Expected sides: the fixture's own positions (1-based lines and columns
 * counted from the literal sources), the refusal fields and reasons the
 * spec names, and the bytes of every file the write must not touch.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import type { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError, ViewIdentityError } from '../../src/mutator/write-checks.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

/** Two lines: a specification and a model with `s`. */
const HEAD = 'specification { element system }\nmodel { s = system }\n';
/** `views { view <id> { include * } }`: the name `<id>` is on line 2 of the block, column 8. */
const VIEW = (id: string) => `views {\n  view ${id} {\n    include *\n  }\n}\n`;
/** A view `x` whose `navigateTo <name>` is on line 3, column 33. */
const NAVIGATE = (name: string) => `views {\n  view x {\n    include s with { navigateTo ${name} }\n  }\n}\n`;
const config = (name: string, shared: boolean) => JSON.stringify(shared ? { name, include: { paths: ['../shared'] } } : { name });

async function bound(files: Files, configs: Files, project: string): Promise<LikeC4Mutator> {
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind(project);
}

/** `write` throws on `field`; every file of `files` keeps its bytes.  Returns the error. */
function refused(mutator: LikeC4Mutator, files: Files, field: string, write: () => unknown): InvalidWriteError {
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, field).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(mutator.serialize()).toMatchObject(files);
  return error as InvalidWriteError;
}

const BOTH_SHARED = { 'p1/likec4.config.json': config('p1', true), 'p2/likec4.config.json': config('p2', true) };

describe('the new id is checked in the interpretations that read an edited file (R021)', SLOW, () => {
  it('(a) w declared in the read-only shared file p1 reads: refused on newId', async () => {
    const files = { 'p1/views.c4': HEAD + VIEW('v'), 'p2/a.c4': HEAD, 'shared/s.c4': VIEW('w') };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    refused(p1, files, 'newId', () => p1.renameView('v', 'w'));
  });

  it('(b) w declared only in p2, which reads no file of p1: accepted, only p1/views.c4 changes', async () => {
    const files = { 'p1/views.c4': HEAD + VIEW('v'), 'p2/a.c4': HEAD + VIEW('w'), 'shared/s.c4': 'model {\n}\n' };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    expect(p1.renameView('v', 'w')).toEqual({ changedFiles: ['p1/views.c4'] });
    expect(p1.serialize()).toMatchObject({ ...files, 'p1/views.c4': HEAD + VIEW('w') });
  });

  it("(b′) p2, which reads no file of p1, holding an unprovable navigateTo v of its own: not checked, the rename is written", async () => {
    // p2 declares v twice, so its `navigateTo v` cannot be proved; p1 reads no shared file, so p2 reads nothing p1 reads.
    const files = { 'p1/a.c4': HEAD + VIEW('v'), 'p2/a.c4': HEAD + VIEW('v') + NAVIGATE('v'), 'p2/b.c4': VIEW('v'), 'shared/s.c4': 'model {\n}\n' };
    const configs = { 'p1/likec4.config.json': config('p1', false), 'p2/likec4.config.json': config('p2', true) };
    const p1 = await bound(files, configs, 'p1');

    expect(p1.renameView('v', 'w')).toEqual({ changedFiles: ['p1/a.c4'] });
    expect(p1.serialize()).toMatchObject({ ...files, 'p1/a.c4': HEAD + VIEW('w') });
  });

  it('(c) a view declared in the read-only shared file is not renamed: refused on the selector id', async () => {
    const files = { 'p1/views.c4': HEAD + VIEW('v'), 'p2/a.c4': HEAD, 'shared/s.c4': VIEW('w') };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    expect(refused(p1, files, 'id', () => p1.renameView('w', 'z'))).not.toBeInstanceOf(ViewIdentityError);
  });
});

describe('the owning project edits; shared references keep their targets (R022)', SLOW, () => {
  it("p1's references are rewritten; shared/s.c4, linking to p2's own v and to nothing in p3, stays", async () => {
    const files = {
      'p1/views.c4': HEAD + VIEW('v'),
      'p1/refs.c4': NAVIGATE('v'),
      'p2/a.c4': HEAD + VIEW('v'),
      'p3/a.c4': HEAD,
      'shared/s.c4': NAVIGATE('v'),
    };
    const configs = { 'p1/likec4.config.json': config('p1', false), 'p2/likec4.config.json': config('p2', true), 'p3/likec4.config.json': config('p3', true) };
    const p2Before = (await bound(files, configs, 'p2')).getView('v');
    const p1 = await bound(files, configs, 'p1');

    const result = p1.renameView('v', 'w');

    expect(new Set(result.changedFiles)).toEqual(new Set(['p1/views.c4', 'p1/refs.c4']));
    expect(result.changedFiles).toHaveLength(2);
    const after = p1.serialize();
    expect(after).toMatchObject({ ...files, 'p1/views.c4': HEAD + VIEW('w'), 'p1/refs.c4': NAVIGATE('w') });
    expect(after['shared/s.c4']).toBe(files['shared/s.c4']);
    expect(after['p2/a.c4']).toBe(files['p2/a.c4']);
    const reread = { ...files, 'p1/views.c4': after['p1/views.c4']!, 'p1/refs.c4': after['p1/refs.c4']! };
    expect((await bound(reread, configs, 'p2')).getView('v')).toEqual(p2Before);
  });
});

describe('interpretation-conflict (R023)', SLOW, () => {
  it("a shared reference linking to p1's v and to p2's own v refuses with both bindings, keyed by declaration", async () => {
    const files = { 'p1/a.c4': HEAD + VIEW('v'), 'p2/a.c4': HEAD + VIEW('v'), 'shared/s.c4': NAVIGATE('v') };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    const error = refused(p1, files, 'newId', () => p1.renameView('v', 'w'));

    expect(error).toBeInstanceOf(ViewIdentityError);
    expect((error as ViewIdentityError).reason).toBe('interpretation-conflict');
    // shared/s.c4 `navigateTo v`: line 3, column 33; p2/a.c4 `  view v {`: line 4, column 8.
    expect((error as ViewIdentityError).conflicts).toEqual([{
      file: 'shared/s.c4', line: 3, column: 33, text: 'v',
      bindings: [{ project: 'p1', binding: 'edited' }, { project: 'p2', binding: 'other', file: 'p2/a.c4', line: 4, column: 8 }],
    }]);
  });

  it('two such shared references are both listed, each with its position and bindings', async () => {
    const shared = 'views {\n  view x {\n    include s with { navigateTo v }\n  }\n  view y {\n    include s with { navigateTo v }\n  }\n}\n';
    const files = { 'p1/a.c4': HEAD + VIEW('v'), 'p2/a.c4': HEAD + VIEW('v'), 'shared/s.c4': shared };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    const error = refused(p1, files, 'newId', () => p1.renameView('v', 'w'));

    expect(error).toBeInstanceOf(ViewIdentityError);
    expect((error as ViewIdentityError).reason).toBe('interpretation-conflict');
    // shared/s.c4 `navigateTo v` on lines 3 and 6, column 33; p2/a.c4 `  view v {`: line 4, column 8.
    const bindings = [{ project: 'p1', binding: 'edited' }, { project: 'p2', binding: 'other', file: 'p2/a.c4', line: 4, column: 8 }];
    expect((error as ViewIdentityError).conflicts).toEqual([
      { file: 'shared/s.c4', line: 3, column: 33, text: 'v', bindings },
      { file: 'shared/s.c4', line: 6, column: 33, text: 'v', bindings },
    ]);
  });
});

describe('protected and unprovable references (R024)', SLOW, () => {
  it('(a) a shared reference to rewrite, edited in p1 and none in p2: interpretation-conflict on newId with both bindings', async () => {
    const files = { 'p1/a.c4': HEAD + VIEW('v'), 'p2/a.c4': HEAD, 'shared/s.c4': NAVIGATE('v') };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    const error = refused(p1, files, 'newId', () => p1.renameView('v', 'w'));

    expect(error).toBeInstanceOf(ViewIdentityError);
    expect((error as ViewIdentityError).reason).toBe('interpretation-conflict');
    expect((error as ViewIdentityError).conflicts).toEqual([{
      file: 'shared/s.c4', line: 3, column: 33, text: 'v',
      bindings: [{ project: 'p1', binding: 'edited' }, { project: 'p2', binding: 'none' }],
    }]);
  });

  it.each([
    {
      // `navigateTo q` (q declared in p2 only) comes first in the shared file: `navigateTo v` is on line 4.
      name: 'another navigateTo before it in the shared file',
      files: {
        'p1/a.c4': HEAD + VIEW('v'),
        'p2/a.c4': HEAD + VIEW('q'),
        'shared/s.c4': 'views {\n  view x {\n    include s with { navigateTo q }\n    include s with { navigateTo v }\n  }\n}\n',
      },
      line: 4,
    },
    {
      // p2/a.c4 holds `navigateTo q`, linking to p2's own q, at the same offset as the shared `navigateTo v`.
      name: "a navigateTo at the same offset in an earlier file of p2",
      files: { 'p1/a.c4': HEAD + VIEW('v'), 'p2/a.c4': NAVIGATE('q'), 'p2/b.c4': HEAD + VIEW('q'), 'shared/s.c4': NAVIGATE('v') },
      line: 3,
    },
  ])('(a) with $name: the binding in p2 is that of the shared reference itself', async ({ files, line }) => {
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    const error = refused(p1, files, 'newId', () => p1.renameView('v', 'w'));

    expect(error).toBeInstanceOf(ViewIdentityError);
    expect((error as ViewIdentityError).reason).toBe('interpretation-conflict');
    expect((error as ViewIdentityError).conflicts).toEqual([{
      file: 'shared/s.c4', line, column: 33, text: 'v',
      bindings: [{ project: 'p1', binding: 'edited' }, { project: 'p2', binding: 'none' }],
    }]);
  });

  it('(a′) a reference to rewrite in a read-only file only p1 reads: the released read-only refusal, naming its location', async () => {
    const files = { 'p1/a.c4': HEAD + VIEW('v'), 'p2/a.c4': HEAD, 'shared/s.c4': NAVIGATE('v') };
    const configs = { 'p1/likec4.config.json': config('p1', true), 'p2/likec4.config.json': config('p2', false) };
    const p1 = await bound(files, configs, 'p1');
    const error = refused(p1, files, 'newId', () => p1.renameView('v', 'w'));

    expect(error).not.toBeInstanceOf(ViewIdentityError);
    expect(error.related).toMatchObject([{ project: 'p1', file: 'shared/s.c4', line: 3, column: 33 }]);
  });

  it.each([
    { name: '(b) the old id', text: 'x.v' },
    { name: '(c) the new id', text: 'x.w' },
  ])('$name as a later segment of a dotted name in unrecovered shared text is refused on newId', async ({ text }) => {
    const files = { 'p1/a.c4': HEAD + VIEW('v'), 'p2/a.c4': HEAD, 'shared/s.c4': NAVIGATE(text) };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    const error = refused(p1, files, 'newId', () => p1.renameView('v', 'w'));

    expect(error).not.toBeInstanceOf(ViewIdentityError);
    // The parser recovers `navigateTo x`; the unrecovered `.v` / `.w` leaves the hit at its last segment:
    // line 3, character 35 (offset 19 + 34), one character long.
    expect(error.related).toStrictEqual([{
      project: 'p1', file: 'shared/s.c4', line: 3, column: 35,
      range: { offset: 53, end: 54, line: 2, column: 34 }, construct: 'project-reference',
    }]);
  });

  it('(c′) the new id as a one-character name directly before a line break in unrecovered shared text: its column on its own line', async () => {
    const files = { 'p1/a.c4': HEAD + VIEW('v'), 'p2/a.c4': HEAD, 'shared/s.c4': 'model {\n  ]] w\n}\n' };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    const error = refused(p1, files, 'newId', () => p1.renameView('v', 'w'));

    expect(error).not.toBeInstanceOf(ViewIdentityError);
    // `  ]] w` is line 2 (from offset 8): `w` is its 6th character, offset 13.
    expect(error.related).toStrictEqual([{
      project: 'p1', file: 'shared/s.c4', line: 2, column: 6,
      range: { offset: 13, end: 14, line: 1, column: 5 }, construct: 'project-reference',
    }]);
  });

  it('(d) a shared reference ambiguous in p2 refuses in the released "cannot be proved" form', async () => {
    const files = {
      'p1/a.c4': HEAD + VIEW('v'),
      'p2/a.c4': HEAD + VIEW('v'),
      'p2/b.c4': VIEW('v'),
      'shared/s.c4': NAVIGATE('v'),
    };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    const error = refused(p1, files, 'newId', () => p1.renameView('v', 'w'));

    expect(error).not.toBeInstanceOf(ViewIdentityError);
    expect(error.related).toMatchObject([{ project: 'p2', file: 'shared/s.c4', line: 3, column: 33 }]);
  });

  it('(d′) the same ambiguity in p1, listed first, while the rename runs in p2: still refused in the released form', async () => {
    const files = {
      'p1/a.c4': HEAD + VIEW('v'),
      'p1/b.c4': VIEW('v'),
      'p2/a.c4': HEAD + VIEW('v'),
      'shared/s.c4': NAVIGATE('v'),
    };
    const p2 = await bound(files, BOTH_SHARED, 'p2');
    const error = refused(p2, files, 'newId', () => p2.renameView('v', 'w'));

    expect(error).not.toBeInstanceOf(ViewIdentityError);
    expect(error.related).toMatchObject([{ project: 'p1', file: 'shared/s.c4', line: 3, column: 33 }]);
  });
});
