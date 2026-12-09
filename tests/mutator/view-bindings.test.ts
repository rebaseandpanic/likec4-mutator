/**
 * The binding proof of view identity writes (lc4m-59 P1, P2), on the
 * internal level: no public operation uses it before T007–T010, so a staged
 * edit is verified through the mutator's own verification adapter, as the
 * operations will.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import type { LikeC4Mutator } from '../../src/mutator/mutator.js';
import type { TextEdit } from '../../src/mutator/text-edit.js';
import type { EditedDeclaration, RewrittenText, ViewBindingCheck } from '../../src/mutator/view-bindings.js';
import { InvalidWriteError, ViewIdentityError } from '../../src/mutator/write-checks.js';
import type { CarryReferenceLocation, ReferenceLocation } from '../../src/query/reference-snapshot.js';
import { viewDeclarationLocation } from '../../src/query/reference-catalogue.js';
import type { ViewIndex } from '../../src/query/view-index.js';

/** The internals a view identity operation drives (private members of the mutator). */
interface Internals {
  views: ViewIndex;
  viewBindingCheck(): ViewBindingCheck;
  viewBindingVerification(
    check: ViewBindingCheck, field: string, files: Iterable<string>,
    staged: (carry: CarryReferenceLocation) => { rewritten: Omit<RewrittenText, 'carry'>; edited: EditedDeclaration },
  ): unknown;
  applyEditGroups(
    edits: Map<string, TextEdit[]>, field?: string, moved?: undefined, verify?: undefined,
    strict?: undefined, authored?: undefined, verification?: unknown,
  ): string[];
}

const internals = (mutator: LikeC4Mutator): Internals => mutator as unknown as Internals;

/** The key token of the one view `id` the mutator's interpretation declares. */
function viewKey(mutator: LikeC4Mutator, id: string): ReferenceLocation {
  const [declaration] = internals(mutator).views.declarationsOf(id);
  const location = declaration && viewDeclarationLocation(declaration);
  if (!location) throw new Error(`no declaration of view '${id}'`);
  return { file: location.file, range: { offset: location.range.offset, end: location.range.end } };
}

/**
 * Stage `edits` in `mutator` under the Binding rule, the edited view keyed
 * by `edited` before and `after` after the write, with nothing rewritten on
 * purpose, and return what the write threw (undefined when it was applied).
 */
function stageVerified(
  mutator: LikeC4Mutator, field: string, edits: Record<string, TextEdit[]>, edited: EditedDeclaration,
): unknown {
  const inner = internals(mutator);
  const verification = inner.viewBindingVerification(inner.viewBindingCheck(), field, Object.keys(edits), () => ({ rewritten: {}, edited }));
  try {
    inner.applyEditGroups(new Map(Object.entries(edits)), field, undefined, undefined, undefined, undefined, verification);
    return undefined;
  } catch (error) {
    return error;
  }
}

/** The edit replacing the first `text` after `after` in `source`. */
function replaceIn(source: string, after: string, text: string, newText: string): TextEdit {
  const offset = source.indexOf(text, source.indexOf(after) + after.length);
  return { offset, end: offset + text.length, newText };
}

describe('F1: a reference in a read-only shared file is checked in every project that reads it', () => {
  const sharedConfig = (name: string) => JSON.stringify({ name, include: { paths: ['../shared'] } });
  const local = 'specification { element system }\nmodel { s = system }\nviews {\n  view v {\n    include *\n  }\n}\n';
  const shared = 'views {\n  view child extends v {\n    include *\n  }\n}\n';
  const files = { 'app/views.c4': local, 'lib/views.c4': local, 'shared/views.c4': shared };
  const configs = { 'app/likec4.config.json': sharedConfig('app'), 'lib/likec4.config.json': sharedConfig('lib') };

  it('renaming app\'s v, which shared `extends v` links to in app but lib links to lib\'s own v, is refused as interpretation-conflict with both bindings', async () => {
    const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
    const key = viewKey(app, 'v');
    // `v` → `w`: one character, so the key token keeps its offset after the write.
    const error = stageVerified(app, 'newId', { 'app/views.c4': [replaceIn(local, 'view', ' v', ' w')] }, { before: key, after: key });

    expect(error).toBeInstanceOf(ViewIdentityError);
    const refusal = error as ViewIdentityError;
    expect(refusal).toMatchObject({ field: 'newId', reason: 'interpretation-conflict' });
    // `  view child extends v` (line 2): `v` is the 22nd character; lib's `  view v` (line 4): the 8th.
    expect(refusal.conflicts).toEqual([{
      file: 'shared/views.c4', line: 2, column: 22, text: 'v',
      bindings: expect.arrayContaining([
        { project: 'app', binding: 'edited' },
        { project: 'lib', binding: 'other', file: 'lib/views.c4', line: 4, column: 8 },
      ]) as unknown,
    }]);
    expect(refusal.conflicts?.[0]?.bindings).toHaveLength(2);
    expect(app.serialize()).toMatchObject(files);
  });

  it('when lib links the shared reference to nothing, the bindings still differ (edited / none): interpretation-conflict', async () => {
    const without = { ...files, 'lib/views.c4': 'specification { element system }\nmodel { s = system }\n' };
    const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: without, configs })).bind('app');
    const key = viewKey(app, 'v');
    const error = stageVerified(app, 'newId', { 'app/views.c4': [replaceIn(local, 'view', ' v', ' w')] }, { before: key, after: key });

    expect(error).toBeInstanceOf(ViewIdentityError);
    expect((error as ViewIdentityError).conflicts).toEqual([{
      file: 'shared/views.c4', line: 2, column: 22, text: 'v',
      bindings: expect.arrayContaining([{ project: 'app', binding: 'edited' }, { project: 'lib', binding: 'none' }]) as unknown,
    }]);
    expect(app.serialize()).toMatchObject(without);
  });

  it('when only app reads the shared file, the lost binding is refused in the released form, without reason', async () => {
    const appOnly = { ...configs, 'lib/likec4.config.json': JSON.stringify({ name: 'lib' }) };
    const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: appOnly })).bind('app');
    const key = viewKey(app, 'v');
    const error = stageVerified(app, 'newId', { 'app/views.c4': [replaceIn(local, 'view', ' v', ' w')] }, { before: key, after: key });

    expect(error).toBeInstanceOf(InvalidWriteError);
    expect(error).not.toBeInstanceOf(ViewIdentityError);
    expect(error).toMatchObject({ field: 'newId', related: [{ project: 'app', file: 'shared/views.c4', line: 2, column: 22 }] });
    expect(app.serialize()).toMatchObject(files);
  });
});

    expect(error).toBeInstanceOf(InvalidWriteError);
    expect(error).not.toBeInstanceOf(ViewIdentityError);
    expect(error).toMatchObject({ field: 'newId', related: [{ project: 'app', file: 'shared/views.c4', line: 2, column: 22 }] });
    expect(app.serialize()).toMatchObject(onlyApp);
  });
});
