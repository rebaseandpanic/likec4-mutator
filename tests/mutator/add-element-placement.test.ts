/**
 * Where `addElement` writes (US-5; rows 25, 27 and 28 of the lc4m-15.30
 * test matrix):
 *
 *  - a parent written without a body is given one, in both declaration
 *    forms, with and without inline strings (D64, row 25);
 *  - a model-level element goes into the chosen `file`: its `model` block,
 *    else a new block at its end (row 27);
 *  - `file` is rejected together with a parent, and when it is not exactly
 *    the name of a loaded file (D63, row 28).
 *
 * Expected texts come from D64 / FR-021 and the request (`name = kind` is the
 * form the write produces); expected element values are the ones LikeC4
 * 1.60.0 computes from the written files (`expectAgreesWithLikeC4`); every
 * accepted write passes the accepted-write bundle.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { buildLikeC4Model, expectAcceptedWrite, expectAgreesWithLikeC4, expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 60_000 };

const SPEC = `specification {
  element system
  element service
}
`;

/** The names of the files whose text differs between `before` and `after`. */
function changed(before: Record<string, string>, after: Record<string, string>): string[] {
  return Object.keys(after).filter((name) => after[name] !== before[name]);
}

// ---------------------------------------------------------------------------
// Row 25: a bodiless parent is given a body
// ---------------------------------------------------------------------------

describe('a parent without a body is given one (row 25)', SLOW, () => {
  it.each([
    { form: 'name = kind', declaration: 'app = system' },
    { form: 'name = kind with inline strings', declaration: "app = system 'App' 'The application'" },
    { form: 'kind name', declaration: 'system app' },
    { form: 'kind name with inline strings', declaration: "system app 'App' 'The application'" },
  ])('$form', async ({ declaration }) => {
    const files = { 'm.c4': `${SPEC}model {\n  ${declaration}\n  other = system\n}\n` };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.addElement('app', { name: 'svc', kind: 'service' })).toBe('app.svc');
    const after = m.serialize();
    // The declaration is kept byte for byte; the body follows it.
    expect(after['m.c4']).toBe(`${SPEC}model {\n  ${declaration} {\n    svc = service\n  }\n  other = system\n}\n`);
    expect(m.getElement('app')!.children).toEqual(['app.svc']);
    await expectAgreesWithLikeC4(after, 'app', m.getElement('app')!);
    await expectAgreesWithLikeC4(after, 'app.svc', m.getElement('app.svc')!);
    await expectAcceptedWrite(files, after);
  });
});

// ---------------------------------------------------------------------------
// Row 27: a model-level element in the chosen file
// ---------------------------------------------------------------------------

describe('a model-level element goes into the chosen file (row 27)', SLOW, () => {
  // a.c4 is the default file (first in document order with a model block).
  const FILES = {
    'a.c4': 'model {\n  first = system\n}\n',
    'b.c4': `${SPEC}model {\n  second = system\n}\n`,
    'c.c4': '// notes\n',
  };

  it.each([
    { name: 'a file with a model block', file: 'b.c4', expected: `${SPEC}model {\n  second = system\n  added = system\n}\n` },
    { name: 'a file without one (a block is appended)', file: 'c.c4', expected: '// notes\n\nmodel {\n  added = system\n}\n' },
  ])('$name', async ({ file, expected }) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expect(m.addElement(null, { name: 'added', kind: 'system', file })).toBe('added');
    const after = m.serialize();
    expect(changed(FILES, after)).toEqual([file]);
    expect(after[file]).toBe(expected);
    expect(m.getElement('added')).toMatchObject({ fqn: 'added', kind: 'system' });
    await expectAcceptedWrite(FILES, after);
  });
});

// ---------------------------------------------------------------------------
// Row 28: `file` rejections
// ---------------------------------------------------------------------------

describe('file rejections (row 28)', () => {
  const FILES = { 'm.c4': `${SPEC}model {\n  app = system {\n  }\n}\n` };

  it.each([
    { name: 'file together with a parent', parent: 'app', file: 'm.c4' },
    { name: 'a file that is not loaded', parent: null, file: 'new.c4' },
    { name: 'a loaded file only after normalization', parent: null, file: './m.c4' },
  ])('$name → InvalidWriteError on file, nothing changed', ({ parent, file }) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const elements = m.listElements();
    let error: unknown;
    try {
      m.addElement(parent, { name: 'added', kind: 'service', file });
    } catch (err) {
      error = err;
    }
    expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('file');
    expect(m.serialize()).toEqual(FILES);
    expect(m.listElements()).toEqual(elements);
  });
});

describe('adding a child to a selected authored extension', () => {
  const direct = '  app = system {\n    ui = service\n  }\n';
  const first = '  extend app {\n    one = service\n  }\n';
  const second = '  extend app {\n    two = service\n  }\n';
  const declarations = SPEC + 'model {\n' + direct + '}\n';
  const extensions = 'model {\n' + first + second + '}\n';
  const written = '  extend app {\n    two = service\n    api = service\n  }\n';

  function reject(m: LikeC4Mutator, field: string, write: () => unknown) {
    const before = m.serialize();
    const elements = m.listElements();
    let error: unknown;
    try {
      write();
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect(error).toMatchObject({ field });
    expect(m.serialize()).toEqual(before);
    expect(m.listElements()).toEqual(elements);
  }

  it.each([
    { owner: 'shared/base.c4', extension: 'app/ext.c4', editable: true },
    { owner: 'app/base.c4', extension: 'shared/ext.c4', editable: false },
  ])('checks the selected file independently of the owner in $owner', async ({ owner, extension, editable }) => {
    const additional = 'shared/other.c4';
    const files = { [owner]: declarations, [extension]: extensions, [additional]: 'model { extend app { spare = service } }\n' };
    const workspace = await LikeC4Workspace.fromFiles({
      rootName: 'workspace', files,
      configs: { 'app/likec4.config.json': JSON.stringify({ name: 'app', include: { paths: ['../shared'] } }) },
    });
    const m = workspace.bind('app');
    const extend = { file: extension, occurrence: 2 };
    expect(m.getElement('app')?.extendedBy.map(e => e.address)).toContainEqual({ file: additional, occurrence: 1 });
    expect(m.getElement('app')?.extendedBy.map(e => e.address)).toContainEqual(extend);
    const add = () => m.addElement('app', { name: 'api', kind: 'service', extend });
    if (editable) {
      expect(add()).toBe('app.api');
      expect(m.serialize()).toEqual({ ...files, [extension]: 'model {\n' + first + written + '}\n' });
    } else {
      reject(m, 'extend.file', add);
    }
  });

  it('places the child only in the second body selected from the read address', async () => {
    const files = { 'base.c4': declarations, 'ext.c4': extensions, 'other.c4': 'model { spare = system }\n' };
    const m = LikeC4Mutator.fromFiles(files);
    const extend = m.getElement('app')!.extendedBy[1]!.address!;
    expect(extend).toEqual({ file: 'ext.c4', occurrence: 2 });
    expect(m.addElement('app', { name: 'api', kind: 'service', extend })).toBe('app.api');
    const after = m.serialize();
    expect(after).toEqual({ ...files, 'ext.c4': 'model {\n' + first + written + '}\n' });
    const slices = m.getElement('app')!.extendedBy.map(({ sourceRange }) => after['ext.c4']!.slice(sourceRange.offset, sourceRange.end));
    expect(slices).toEqual([first.trim(), written.trim()]);
    expect(m.getElement('app.api')).toMatchObject({ fqn: 'app.api', sourceRange: { offset: after['ext.c4']!.indexOf('api = service') } });
    await expectValidLikeC4(after);
  });

  it.each([
    { site: 'direct body', base: declarations.replace('ui = service', 'api = service'), blocks: extensions, field: 'name' },
    { site: 'first extension', base: declarations, blocks: extensions.replace('one = service', 'api = service'), field: 'name' },
    { site: 'second extension', base: declarations, blocks: extensions.replace('two = service', 'api = service'), field: 'name' },
    { site: 'ambiguous parent', base: declarations + 'model { app = system }\n', blocks: extensions, field: 'parent' },
    { site: 'missing parent', base: SPEC + 'model { other = system }\n', blocks: extensions, field: 'parent' },
  ])('refuses selected placement when blocked by $site', ({ base, blocks, field }) => {
    const m = LikeC4Mutator.fromFiles({ 'base.c4': base, 'ext.c4': blocks });
    reject(m, field, () => m.addElement('app', { name: 'api', kind: 'service', extend: { file: 'ext.c4', occurrence: 2 } }));
  });

  it('preserves a pre-existing short reference to a unique descendant', async () => {
    const files = {
      'base.c4': SPEC + 'model { app = system { inner = service { y = service } } client = system }\n',
      'ext.c4': 'model {\n  extend app {\n  }\n}\n',
      'consumer.c4': 'model { client -> app.y }\n',
    };
    const before = await buildLikeC4Model(files);
    expect(before.errors).toEqual([]);
    expect(before.relations.map(r => r.target.model)).toEqual(['app.inner.y']);
    const prospective = await buildLikeC4Model({ ...files, 'ext.c4': 'model {\n  extend app {\n    y = service\n  }\n}\n' });
    expect(prospective.errors).toEqual([]);
    expect(prospective.relations.map(r => r.target.model)).toEqual(['app.y']);
    const m = LikeC4Mutator.fromFiles(files);
    reject(m, 'name', () => m.addElement('app', { name: 'y', kind: 'service', extend: { file: 'ext.c4' } }));
    expect(m.getRelationships().map(r => r.targetFqn)).toEqual(['app.inner.y']);
  });

  it('protects an unrecovered token and permits an ordinary reference to acquire the new binding', async () => {
    const files = {
      'base.c4': declarations + 'model { client = system }\n',
      'ext.c4': extensions,
      'consumer.c4': "model {\n  client -> -> zork.zap 'unrecovered'\n}\n",
    };
    const add = (m: LikeC4Mutator) => m.addElement('app', { name: 'zork', kind: 'service', extend: { file: 'ext.c4', occurrence: 2 } });
    const damaged = LikeC4Mutator.fromFiles(files);
    expect(damaged.validate()).not.toEqual([]);
    reject(damaged, 'name', () => add(damaged));

    const ordinary = { ...files, 'consumer.c4': 'model { client -> app.zork }\n' };
    const control = LikeC4Mutator.fromFiles(ordinary);
    expect(await linkedCatalogueReferences(ordinary)).toContainEqual(expect.objectContaining({ text: 'app.zork', target: null }));
    expect(add(control)).toBe('app.zork');
    expect(await linkedCatalogueReferences(control.serialize())).toContainEqual(expect.objectContaining({ text: 'app.zork', target: { model: 'app.zork' } }));
    expect(control.serialize()['consumer.c4']).toBe(ordinary['consumer.c4']);
  });
});
