/**
 * Converting a view in a workspace under the released write permissions
 * (lc4m-59 US-4, B1; row R052 (e) of the lc4m-59 test matrix): `shared/`,
 * outside every project root and reached through `include.paths`, is
 * read-only in every project that reads it.  An incoming `extends` there
 * that links to the converted view in its own project refuses the
 * conversion with an `incoming-reference` item at the shared position; a
 * shared `extends v` that links to another project's `v`, or to nothing,
 * leaves the conversion free and the shared file unchanged.
 *
 * Expected sides: the shared file's own positions (1-based, counted from
 * the literal source), the refusal field and reason the contract names,
 * and the bytes of every file.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { ViewIdentityError } from '../../src/mutator/write-checks.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const SPEC = 'specification { element system }\n';
const SHARED = 'views {\n  view child extends v {\n    include *\n  }\n}\n';
const config = (name: string, shared: boolean) =>
  JSON.stringify(shared ? { name, include: { paths: ['../shared'] } } : { name });

async function bound(files: Files, configs: Files, name: string) {
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind(name);
}

describe('an incoming extends in the read-only shared file (R052 e)', SLOW, () => {
  it('shared/s.c4, read by p1 and p2, extends p1\'s v in p1: converting v to dynamic lists it, on type', async () => {
    const files: Files = {
      'p1/a.c4': `${SPEC}model { app = system }\nviews {\n  view v {\n    include *\n  }\n}\n`,
      'p2/a.c4': `${SPEC}model { app = system }\n`,
      'shared/s.c4': SHARED,
    };
    const configs = { 'p1/likec4.config.json': config('p1', true), 'p2/likec4.config.json': config('p2', true) };
    const p1 = await bound(files, configs, 'p1');
    let error: unknown;
    try {
      p1.updateView('v', { type: 'dynamic' });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(ViewIdentityError);
    const refusal = error as ViewIdentityError;
    expect([refusal.field, refusal.reason]).toEqual(['type', 'incompatible-conversion']);
    expect(refusal.incompatible).toEqual([{ file: 'shared/s.c4', line: 2, column: 22, kind: 'incoming-reference', text: 'extends v' }]);
    expect(p1.serialize()).toEqual(files);
  });

  it('read only by p2 (its own v) and p3 (no v): converting p1\'s v is accepted, the shared file unchanged', async () => {
    const files: Files = {
      'p1/a.c4': `${SPEC}model { app = system }\nviews {\n  view v {\n    include *\n  }\n}\n`,
      'p2/a.c4': `${SPEC}model { app = system }\nviews {\n  view v {\n    include *\n  }\n}\n`,
      'p3/a.c4': `${SPEC}model { app = system }\n`,
      'shared/s.c4': SHARED,
    };
    const configs = {
      'p1/likec4.config.json': config('p1', false),
      'p2/likec4.config.json': config('p2', true),
      'p3/likec4.config.json': config('p3', true),
    };
    const p1 = await bound(files, configs, 'p1');
    expect(p1.updateView('v', { type: 'dynamic' })).toEqual({ changedFiles: ['p1/a.c4'] });
    expect(p1.serialize()).toEqual({ ...files, 'p1/a.c4': files['p1/a.c4']!.replace('  view v {', '  dynamic view v {') });
  });
});
