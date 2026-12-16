import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, type BlockAddress } from '../../src/index.js';
import { expectRelationshipsAgreeWithLikeC4, linkedCatalogueReferences, linkedReferences } from '../helpers/likec4-model.js';

const file = 'm.c4';
const first = { file, index: 0 };
const block = { file, index: 1 };
const spec = 'specification { element service deploymentNode zone }\n';
const a = 'model {\n  a = service\n}\n';
const b = 'model {\n  b = service\n}\n';
const files = { [file]: spec + a + b };
const fresh = { name: 'fresh', kind: 'service' };
const refused = (m: LikeC4Mutator, field: string, write: () => unknown) => {
  const before = m.serialize();
  const blocks = m.listBlocks();
  expect(write).toThrow(expect.objectContaining({ field }));
  expect(m.serialize()).toEqual(before);
  expect(m.listBlocks()).toEqual(blocks);
};

it.each([
  [undefined, 'model {\n  a = service\n  fresh = service\n}\n' + b, 'model {\n  a = service\n  a -> b\n}\n' + b],
  [block, a + 'model {\n  b = service\n  fresh = service\n}\n', a + 'model {\n  b = service\n  a -> b\n}\n'],
] as const)('appends to the selected or default model block (row 34) %#', (block, element, relationship) => {
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.addElement(null, { ...fresh, block })).toBe('fresh');
  expect(m.serialize()[file]).toBe(spec + element);
  const r = LikeC4Mutator.fromFiles(files);
  r.addRelationship('a', 'b', undefined, { block });
  expect(r.serialize()[file]).toBe(spec + relationship);
});

it('checks both endpoints in the addressed scope (row 35)', async () => {
  const input = { [file]: spec + 'model { left = service { api = service } }\n'
    + 'model { right = service { api = service edge = service } }\nmodel { third = service { edge = service } }\n' };
  const m = LikeC4Mutator.fromFiles(input);
  refused(m, 'target', () => m.addRelationship('api', 'right', undefined, { block }));
  refused(m, 'target', () => m.addRelationship('left', 'edge', undefined, { block: first }));
  m.addRelationship('api', 'right', undefined, { block: first });
  m.addRelationship('left', 'edge', undefined, { block });
  expect(m.getRelationships()).toMatchObject([
    { sourceFqn: 'left.api', targetFqn: 'right' }, { sourceFqn: 'left', targetFqn: 'right.edge' },
  ]);
  await expectRelationshipsAgreeWithLikeC4(m.serialize(), m.getRelationships());
});

it('rejects parent, extension, nested and conflicting file selectors (row 36)', () => {
  const extend = { file, occurrence: 1 };
  const m = LikeC4Mutator.fromFiles({ [file]: files[file] + 'model { extend a { child = service } }\n', 'other.c4': 'model {}' });
  const conflict = { file: 'other.c4', block };
  for (const write of [
    () => m.addElement('a', { ...fresh, block }),
    () => m.addElement('a', { ...fresh, block, extend }),
    () => m.addElement(null, { ...fresh, block, extend }),
    () => m.addRelationship('a', 'b', undefined, { placement: 'nested', block }),
    () => m.addRelationship('a', 'b', undefined, { extend, block }),
    () => m.moveElement('b', { parent: 'a', block }),
    () => m.moveElement('b', { parent: 'a', extend, block }),
    () => m.moveElement('b', { parent: 'a', extend: { file, occurrence: 9 }, block }),
    () => m.moveElement('b', { parent: null, extend, block }),
    () => m.addElement(null, { ...fresh, ...conflict }),
    () => m.addRelationship('a', 'b', undefined, conflict),
    () => m.moveElement('a', { parent: null, ...conflict }),
  ]) refused(m, 'block', write);
});

describe('top-level moves (row 37)', () => {
  it('does not reappend the first sibling within its own block', () => {
    const input = { [file]: spec + 'model {\n  a = service\n  // next\n  b = service\n}\n' };
    const m = LikeC4Mutator.fromFiles(input);
    expect(m.moveElement('a', { parent: null, block: first })).toEqual({ fqn: 'a', changedFiles: [] });
    expect(m.serialize()).toEqual(input);
  });

  it('allows an editable view to follow a lifted element while protecting its original binding on capture', async () => {
    const path = 'app/m.c4';
    const source = spec + 'model { app = service { api = service } }\nviews { view v { include api } }\n';
    const input = { [path]: source };
    const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: input,
      configs: { 'app/.likec4rc': '{name:"app"}' } })).bind('app');
    const block = { file: path, index: 0 };
    const offset = source.lastIndexOf('api');
    expect(await linkedCatalogueReferences(input)).toMatchObject([{ target: { model: 'app.api' } }]);
    expect(() => m.addElement(null, { name: 'api', kind: 'service', block })).toThrow(expect.objectContaining({
      field: 'name', related: [{ file: path, project: 'app', line: 3, column: 26, construct: 'project-reference',
        range: { offset, end: offset + 3, line: 2, column: 25 } }],
    }));
    expect(m.serialize()).toEqual(input);
    expect(m.moveElement('app.api', { parent: null, block })).toEqual({ fqn: 'api', changedFiles: [path] });
    expect(await linkedCatalogueReferences(m.serialize())).toMatchObject([{ text: 'api', target: { model: 'api' } }]);
  });

  it('moves comments and preserves linked uses, with a no-op only at the exact destination', async () => {
    const uses = 'deployment { zone prod { x = instanceOf a } }\n';
    const original = spec + 'model {\n  // own\n  a = service // tail\n}\n' + b + uses;
    const m = LikeC4Mutator.fromFiles({ [file]: original });
    refused(m, 'parent', () => m.moveElement('a', { parent: null }));
    expect(m.moveElement('a', { parent: null, block: first })).toEqual({ changedFiles: [], fqn: 'a' });
    expect(m.serialize()[file]).toBe(original);
    expect(m.moveElement('a', { parent: null, block })).toEqual({ changedFiles: [file], fqn: 'a' });
    expect(m.serialize()[file]).toBe(spec + 'model {\n}\nmodel {\n  b = service\n  // own\n  a = service // tail\n}\n' + uses);
    expect(await linkedReferences(m.serialize())).toMatchObject([{ target: { model: 'a' } }]);
    expect(m.listBlocks({ type: 'model' }).map(b => b.index)).toEqual([0, 1]);
  });

  it.each(['a = service', 'extend a'])('lifts a child from %s and rewrites descendants', async owner => {
    const other = owner === 'extend a' ? 'model { a = service }\n' : '';
    const m = LikeC4Mutator.fromFiles({ [file]: spec + 'model {\n  ' + owner + ' {\n    api = service { db = service }\n  }\n}\n' + other,
      'uses.c4': 'deployment { zone prod { x = instanceOf a.api y = instanceOf a.api.db } }\n' });
    const moved = m.moveElement('a.api', { parent: null, block: first });
    expect(moved.fqn).toBe('api');
    expect(m.serialize()[file]).toContain('\n  api = service { db = service }\n}');
    expect(m.serialize()['uses.c4']).toBe('deployment { zone prod { x = instanceOf api y = instanceOf api.db } }\n');
    expect(await linkedReferences(m.serialize())).toMatchObject([{ target: { model: 'api' } }, { target: { model: 'api.db' } }]);
  });
});

type Destination = { file?: string; block: BlockAddress };
const paths = [
  ['element', (m: LikeC4Mutator, opts: Destination) => m.addElement(null, { ...fresh, ...opts })],
  ['relationship', (m: LikeC4Mutator, opts: Destination) => m.addRelationship('a', 'b', undefined, opts)],
  ['move', (m: LikeC4Mutator, opts: Destination) => m.moveElement('a', { parent: null, ...opts })],
] as const;

describe('model destination fields (row 38)', () => {
  it.each([[{ block }, 'block'], [{ block, file }, 'file']] as const)(
    'attributes generated link damage and a failed reference rewrite to %s', (opts, field) => {
      const links = [{ url: '/*x*/' }];
      const clean = LikeC4Mutator.fromFiles(files);
      refused(clean, field, () => clean.addElement(null, { ...fresh, ...opts, links }));
      refused(clean, field, () => clean.addRelationship('a', 'b', undefined, { ...opts, links }));
      const moving = LikeC4Mutator.fromFiles({ [file]: spec + 'model {}\nmodel {}\n',
        'from.c4': 'model { a = service { api = service } }\n',
        'uses.c4': 'deployment { zone prod { x = instanceOf a.api } }\n§' });
      refused(moving, field, () => moving.moveElement('a.api', { parent: null, ...opts }));
    },
  );

  it.each(paths)('distinguishes bad index and destination syntax for %s', (op, write) => {
    const open = LikeC4Mutator.fromFiles({ [file]: spec + a + 'model {\n  b = service\n' });
    refused(open, 'block', () => write(open, { block }));
    refused(open, 'file', () => write(open, { block, file }));
    const m = LikeC4Mutator.fromFiles({ [file]: files[file] + 'views {' });
    refused(m, 'block', () => write(m, { block }));
    refused(m, 'file', () => write(m, { block, file }));
    refused(m, 'block.index', () => write(m, { block: { file, index: 2 } }));
    if (op === 'element') refused(m, 'name', () => m.addElement(null, { ...fresh, name: 'a', block }));
    if (op === 'relationship') refused(m, 'target', () => m.addRelationship('a', 'a', undefined, { block }));
    if (op === 'move') refused(m, 'fqn', () => m.moveElement('unknown', { parent: null, block }));
  });
  it.each(['icon ./icon.svg', 'link ./intro.md'])('attributes a relative %s to the destination', property => {
    const m = LikeC4Mutator.fromFiles({ ...files, 'other.c4': 'model { x = service { ' + property + ' } }' });
    refused(m, 'block', () => m.moveElement('x', { parent: null, block }));
    refused(m, 'file', () => m.moveElement('x', { parent: null, block, file }));
  });
  it('refuses a destination without the original import', async () => {
    const dest = { file: 'app/to.c4', index: 0 };
    const files = { 'app/from.c4': "import remote from 'p'\n" + spec + 'model { a = service { -> remote } }',
      [dest.file]: 'model {}', 'p/p.c4': spec + 'model { remote = service }' };
    const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files,
      configs: { 'app/.likec4rc': '{name:"app"}', 'p/.likec4rc': '{name:"p"}' } })).bind('app');
    refused(m, 'block', () => m.moveElement('a', { parent: null, block: dest }));
    refused(m, 'file', () => m.moveElement('a', { parent: null, block: dest, file: dest.file }));
  });
});

it.each([undefined, first])('preserves the ordinary model capture policy (row 39) %#', async block => {
  const uses = 'deployment { zone prod { x = instanceOf api } }\n';
  const missing = { [file]: spec + a + uses };
  expect(await linkedReferences(missing)).toMatchObject([{ target: null }]);
  const m = LikeC4Mutator.fromFiles(missing);
  m.addElement(null, { kind: 'service', name: 'api', block });
  expect(await linkedReferences(m.serialize())).toMatchObject([{ target: { model: 'api' } }]);
  const present = { [file]: spec + 'model { app = service { api = service } }\nviews { view v { include api } }\n' };
  const original = LikeC4Mutator.fromFiles(present);
  const refs = await linkedCatalogueReferences(present);
  expect(refs).toMatchObject([{ target: { model: 'app.api' } }]);
  refused(original, 'name', () => original.addElement(null, { kind: 'service', name: 'api', block }));
  expect(await linkedCatalogueReferences(original.serialize())).toEqual(refs);
  const moving = LikeC4Mutator.fromFiles({ ...present, 'other.c4': 'model { x = service { api = service } }' });
  refused(moving, 'file', () => moving.moveElement('x.api', { parent: null, file, block }));
  expect(await linkedCatalogueReferences(moving.serialize())).toEqual(refs);
});
