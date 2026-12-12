/**
 * `of` and `extends` updates in a workspace under the released write
 * permissions (lc4m-59 US-5, SC-005, INV-4, P5; rows R043 and R044 of the
 * lc4m-59 test matrix): `shared/` — outside every project root, reached
 * through `include.paths` — is read-only in every project that reads it.
 * The final-`extends` cycle through a shared view, a shared child whose
 * explicit reference would change target, and updates of shared views.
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

const SPEC = 'specification { element system }\n';
const config = (name: string) => JSON.stringify({ name, include: { paths: ['../shared'] } });
const CONFIGS = { 'p1/likec4.config.json': config('p1'), 'p2/likec4.config.json': config('p2') };

async function bound(files: Files, name: string): Promise<LikeC4Mutator> {
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: CONFIGS })).bind(name);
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
  expect(mutator.serialize()).toEqual(files);
  return error as InvalidWriteError;
}

describe('a cycle through a view in the read-only shared file (R043)', SLOW, () => {
  const FILES = {
    'p1/a.c4': `${SPEC}model { app = system }\nviews {\n  view v {\n    include *\n  }\n  view q extends v {\n    include *\n  }\n}\n`,
    'p2/a.c4': `${SPEC}model { app = system }\nviews {\n  view q {\n    include *\n  }\n}\n`,
    'shared/s.c4': 'views {\n  view p extends q {\n    include *\n  }\n}\n',
  };

  it("(a) extends p would close v → p → q → v in p1: refused on extends, naming p1", async () => {
    const p1 = await bound(FILES, 'p1');
    expect(refused(p1, FILES, 'extends', () => p1.updateView('v', { extends: 'p' })).message)
      .toBe("Invalid extends: extends 'p' would close an extends cycle in project 'p1' (v → p → q → v), and LikeC4 drops every view of a cycle");
  });

  it('(b) an update of the shared view p is refused on the selector id', async () => {
    const p1 = await bound(FILES, 'p1');
    refused(p1, FILES, 'id', () => p1.updateView('p', { title: 'x' }));
  });
});

describe('a child declared in the read-only shared file (R044)', SLOW, () => {
  const files = (child: string): Files => ({
    'p1/a.c4': `${SPEC}model {\n  app = system {\n    api = system\n  }\n  other = system\n}\nviews {\n  view B of app {\n    include *\n  }\n}\n`,
    'p2/a.c4': `${SPEC}model {\n  app2 = system\n}\nviews {\n  view B of app2 {\n    include *\n  }\n}\n`,
    'shared/s.c4': `views {\n  view C extends B {\n    ${child}\n  }\n}\n`,
  });

  it("(a) the shared C's include api would leave app.api in p1: refused on target, with each project's binding", async () => {
    const before = files('include api');
    const p1 = await bound(before, 'p1');
    const error = refused(p1, before, 'target', () => p1.updateView('B', { target: 'other' }));
    // `api` of `include api`: line 3, column 13 of shared/s.c4; in p1 it links to app.api (p1/a.c4:4:5), in p2 to nothing.
    expect(error).toBeInstanceOf(ViewIdentityError);
    expect((error as ViewIdentityError).reason).toBe('interpretation-conflict');
    expect((error as ViewIdentityError).conflicts).toEqual([{
      file: 'shared/s.c4', line: 3, column: 13, text: 'api',
      bindings: [{ project: 'p1', binding: 'other', file: 'p1/a.c4', line: 4, column: 5 }, { project: 'p2', binding: 'none' }],
    }]);
  });

  it('(b) with only include * in C, the patch is accepted and shared/s.c4 is byte-identical', async () => {
    const before = files('include *');
    const p1 = await bound(before, 'p1');
    expect(p1.updateView('B', { target: 'other' })).toEqual({ changedFiles: ['p1/a.c4'] });
    expect(p1.serialize()['shared/s.c4']).toBe(before['shared/s.c4']);
    expect(p1.getView('B')?.of?.text).toBe('other');
  });

  it('(c) an update of the shared view C is refused on the selector id', async () => {
    const before = files('include *');
    const p1 = await bound(before, 'p1');
    refused(p1, before, 'id', () => p1.updateView('C', { target: 'app' }));
  });
});
