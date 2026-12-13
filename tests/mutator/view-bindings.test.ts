/**
 * The binding proof of view identity writes (lc4m-59 P1, P2), on the
 * internal level: no public operation uses it before T007–T010, so a staged
 * edit is verified through the mutator's own verification adapter, as the
 * operations will.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import type { TextEdit } from '../../src/mutator/text-edit.js';
import { proveBinding, type EditedDeclaration, type Interpretation, type RewrittenText, type ViewBindingCheck } from '../../src/mutator/view-bindings.js';
import { InvalidWriteError, ViewIdentityError } from '../../src/mutator/write-checks.js';
import type { CarryReferenceLocation, ReferenceLocation } from '../../src/query/reference-snapshot.js';
import { viewDeclarationLocation } from '../../src/query/reference-catalogue.js';
import type { ViewIndex } from '../../src/query/view-index.js';

/** The internals a view identity operation drives (private members of the mutator). */
interface Internals {
  views: ViewIndex;
  interpretationBefore(project: string): Interpretation;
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
  rewritten: Omit<RewrittenText, 'carry'> = {},
): unknown {
  const inner = internals(mutator);
  const verification = inner.viewBindingVerification(inner.viewBindingCheck(), field, Object.keys(edits), () => ({ rewritten, edited }));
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
  // The name token of `view v {` (not the `v` of `views`): `v` → `w`.
  const nameAt = local.indexOf('  view v {') + '  view '.length;
  const renameV: TextEdit = { offset: nameAt, end: nameAt + 1, newText: 'w' };

  it('renaming app\'s v, which shared `extends v` links to in app but lib links to lib\'s own v, is refused as interpretation-conflict with both bindings', async () => {
    const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
    const key = viewKey(app, 'v');
    // `v` → `w`: one character, so the key token keeps its offset after the write.
    const error = stageVerified(app, 'newId', { 'app/views.c4': [renameV] }, { before: key, after: key });

    expect(error).toBeInstanceOf(ViewIdentityError);
    const refusal = error as ViewIdentityError;
    expect(refusal).toMatchObject({ field: 'newId', reason: 'interpretation-conflict' });
    // The items of an incompatible-conversion are not a property of this reason.
    expect(refusal).not.toHaveProperty('incompatible');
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
    const error = stageVerified(app, 'newId', { 'app/views.c4': [renameV] }, { before: key, after: key });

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
    const error = stageVerified(app, 'newId', { 'app/views.c4': [renameV] }, { before: key, after: key });

    expect(error).toBeInstanceOf(InvalidWriteError);
    expect(error).not.toBeInstanceOf(ViewIdentityError);
    expect(error).toMatchObject({ field: 'newId', related: [{ project: 'app', file: 'shared/views.c4', line: 2, column: 22 }] });
    expect(app.serialize()).toMatchObject(files);
  });
});

describe('F2: an element reference whose name has several candidates is not provable', () => {
  const model = (api: string) => [
    'specification { element system }',
    'model {',
    '  root = system {',
    '    a = system {',
    '      api = system',
    '    }',
    `    b = system {${api}}`,
    '  }',
    '}',
  ].join('\n');
  const views = (body: string) => `\nviews {\n  view v of root {\n${body}\n  }\n}\n`;
  /** The proof of the reference written as `text` in the flat interpretation of `source`. */
  const proofOf = (source: string, text: string) => {
    const interpretation = internals(LikeC4Mutator.fromFiles({ 'a.c4': source })).interpretationBefore('default');
    const entry = interpretation.catalogue.entries().find((candidate) => candidate.text === text);
    if (!entry) throw new Error(`no reference '${text}'`);
    return proveBinding(entry, interpretation);
  };

  it('`api` in `include api.*` of `view v of root` with root.a.api and root.b.api is unprovable, not none', () => {
    expect(proofOf(model('\n      api = system\n    ') + views('    include api.*'), 'api')).toEqual({ kind: 'unprovable' });
  });

  it('with root.a.api alone, `api` is a proven target: the declaration of root.a.api (line 5)', () => {
    expect(proofOf(model('') + views('    include api.*'), 'api')).toMatchObject({ kind: 'target', key: { file: 'a.c4' }, at: { line: 4 } });
  });

  it('a name no declaration bears is proven none', () => {
    expect(proofOf(model('\n      api = system\n    ') + views('    include nothere'), 'nothere')).toEqual({ kind: 'none' });
  });

  it('a dangling name that an import also spells is proven none: only text the parser could not recover makes it unprovable', () => {
    const source = "import { ghost } from 'q'\n" + model('') + views('    include ghost');
    const interpretation = internals(LikeC4Mutator.fromFiles({ 'a.c4': source })).interpretationBefore('default');
    const included = interpretation.catalogue.entries().find((entry) => entry.text === 'ghost' && entry.role === 'predicate-item');
    if (!included) throw new Error("no reference 'ghost' in the view");

    expect(proveBinding(included, interpretation)).toEqual({ kind: 'none' });
  });

  it.each([
    ['an element reference', '    include nothere', 'nothere'],
    ['a view reference', '    include root with { navigateTo nowhere }', 'nowhere'],
  ])('%s that resolves to nothing, whose name text the parser could not recover also spells, is unprovable', (_, body, name) => {
    const unrecovered = `\nmodel {\n  ${name} ]]\n}\n`;

    expect(proofOf(model('') + views(body) + unrecovered, name)).toEqual({ kind: 'unprovable' });
  });

  it('a view reference with no view candidate is none even when an element name is ambiguous', () => {
    expect(proofOf(model('\n      api = system\n    ') + views('    include root with { navigateTo api }'), 'api')).toEqual({ kind: 'none' });
  });

  it('an unresolved global reference is none even when an element name is ambiguous', () => {
    expect(proofOf(model('\n      api = system\n    ') + views('    global predicate api'), 'api')).toEqual({ kind: 'none' });
  });

  it('root.api, with only api ambiguous, is unprovable', () => {
    expect(proofOf(model('\n      api = system\n    ') + views('    include root.api'), 'root.api')).toEqual({ kind: 'unprovable' });
  });

  it('a reference to an element declared twice is unprovable', () => {
    const source = 'specification { element system }\nmodel {\n  a = system\n  a = system\n}\nviews {\n  view v {\n    include a\n  }\n}\n';
    expect(proofOf(source, 'a')).toEqual({ kind: 'unprovable' });
  });

  describe('deployment names', () => {
    const deployment = (body: string) =>
      'specification {\n  element system\n  deploymentNode node\n}\nmodel {\n  app = system\n}\n' + body + 'views {\n  deployment view d {\n    include x\n    include a.y\n    include i\n  }\n}\n';
    const nodes = deployment('deployment {\n  a = node {\n    x = node\n  }\n  b = node {\n    x = node\n    y = node\n  }\n  n = node {\n    i = node\n  }\n  n = node\n}\n');

    it('a deployment name borne by two declarations is unprovable', () => {
      expect(proofOf(nodes, 'x')).toEqual({ kind: 'unprovable' });
    });

    it('an unresolved deployment path whose names are each declared once is none', () => {
      expect(proofOf(nodes, 'a.y')).toEqual({ kind: 'none' });
    });

    it('a name LikeC4 links to the child of a node declared twice is a proven target: the declaration of n.i (line 17)', () => {
      expect(proofOf(nodes, 'i')).toMatchObject({ kind: 'target', key: { file: 'a.c4' }, at: { line: 16, column: 4 } });
    });
  });

  it('retargeting `of`, which changes the scope of the ambiguous `api.*`, is refused as unprovable on the field, in the released form', () => {
    const source = model('\n      api = system\n    ') + views('    include api.*');
    const mutator = LikeC4Mutator.fromFiles({ 'a.c4': source });
    const key = viewKey(mutator, 'v');
    const body = { offset: source.indexOf('view v'), end: source.lastIndexOf('}') };
    const error = stageVerified(mutator, 'target', { 'a.c4': [replaceIn(source, 'view v of', ' root', ' root.a')] }, { before: key, after: key }, {
      rescoped: (entry) => entry.file === 'a.c4' && entry.range.offset > body.offset && entry.range.offset < body.end,
    });

    expect(error).toBeInstanceOf(InvalidWriteError);
    expect(error).not.toBeInstanceOf(ViewIdentityError);
    // `    include api.*` is line 14 of the source: `api` starts at its 13th character.
    expect(error).toMatchObject({ field: 'target', related: [{ file: 'a.c4', line: 14, column: 13 }] });
    // The released form: a refusal without a machine reason.
    expect(error).not.toHaveProperty('reason');
    expect(mutator.serialize()).toEqual({ 'a.c4': source });
  });

  it('through the public updateView: retargeting `of` to root.a is refused on target at the ambiguous `api`, nothing written', () => {
    const source = model('\n      api = system\n    ') + views('    include api.*');
    const mutator = LikeC4Mutator.fromFiles({ 'a.c4': source });
    let error: unknown;
    try {
      mutator.updateView('v', { target: 'root.a' });
    } catch (thrown) {
      error = thrown;
    }

    expect(error).toBeInstanceOf(InvalidWriteError);
    expect(error).not.toBeInstanceOf(ViewIdentityError);
    expect(error).not.toHaveProperty('reason');
    // `    include api.*` is line 14 of the source; `api` is its 13th character, offset 188.
    expect((error as InvalidWriteError).field).toBe('target');
    expect((error as InvalidWriteError).related).toStrictEqual([{
      project: 'default',
      file: 'a.c4',
      line: 14,
      column: 13,
      range: { offset: 188, end: 191, line: 13, column: 12 },
      construct: 'project-reference',
    }]);
    expect(mutator.serialize()).toEqual({ 'a.c4': source });
  });

  it('through the public updateView: with root.a.api alone the same retargeting is written', () => {
    const source = model('') + views('    include api.*');
    const mutator = LikeC4Mutator.fromFiles({ 'a.c4': source });

    expect(mutator.updateView('v', { target: 'root.a' })).toEqual({ changedFiles: ['a.c4'] });
    expect(mutator.serialize()).toEqual({ 'a.c4': source.replace('view v of root {', 'view v of root.a {') });
  });
});

describe('F3: a reference keeps its pair when the view type changes its description', () => {
  it('`include app` of `view v`, staged as `deployment view v`, still links to model app: the conversion passes the Binding rule', () => {
    const source = 'specification { element system }\nmodel { app = system }\nviews {\n  view v {\n    include app\n  }\n}\n';
    const mutator = LikeC4Mutator.fromFiles({ 'a.c4': source });
    const key = viewKey(mutator, 'v');
    const inserted = 'deployment ';
    const converted = source.replace('  view v', `  ${inserted}view v`);
    const after = { file: key.file, range: { offset: key.range.offset + inserted.length, end: key.range.end + inserted.length } };
    const at = source.indexOf('  view v') + 2;

    const error = stageVerified(mutator, 'type', { 'a.c4': [{ offset: at, end: at, newText: inserted }] }, { before: key, after });

    expect(error).toBeUndefined();
    expect(mutator.serialize()).toEqual({ 'a.c4': converted });
  });

  it('the `app` of `view v of app`, staged as `view v extends app`, is no longer a view-of reference: refused at it, nothing written', () => {
    const source = 'specification { element system }\nmodel { app = system }\nviews {\n  view p {\n    include *\n  }\n  view v of app {\n    include *\n  }\n}\n';
    const mutator = LikeC4Mutator.fromFiles({ 'a.c4': source });
    const key = viewKey(mutator, 'v');
    const at = source.indexOf('view v of') + 'view v '.length;

    const error = stageVerified(mutator, 'type', { 'a.c4': [{ offset: at, end: at + 'of'.length, newText: 'extends' }] }, { before: key, after: key });

    expect(error).toBeInstanceOf(InvalidWriteError);
    expect(error).not.toBeInstanceOf(ViewIdentityError);
    // `  view v of app {` is line 7: `app` starts at its 13th character.
    expect(error).toMatchObject({ field: 'type', related: [{ file: 'a.c4', line: 7, column: 13 }] });
    expect(mutator.serialize()).toEqual({ 'a.c4': source });
  });
});
