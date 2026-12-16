import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, type BlockAddress } from '../../src/index.js';
import { linkedCatalogueReferences } from '../helpers/likec4-model.js';
import { expectDeploymentDecodeError } from '../helpers/deployment-cli.js';

const file = 'm.c4';
const first = { file, index: 0 };
const block = { file, index: 1 };
const spec = 'specification { deploymentNode zone element service }\n';
const left = 'deployment {\n  zone west\n}\n';
const right = 'deployment {\n  zone east\n}\n';
const west = { id: 'west' };
const east = { id: 'east' };
const fresh = { name: 'fresh', kind: 'zone' };
function denied(m: LikeC4Mutator, field: string, write: () => unknown) {
  const before = m.serialize();
  const blocks = m.listBlocks();
  expect(write).toThrow(expect.objectContaining({ field }));
  expect(m.serialize()).toEqual(before);
  expect(m.listBlocks()).toEqual(blocks);
}

it('appends to the second deployment block in its own scope (row 45)', async () => {
  const middle = 'deployment {\n  zone east { zone edge zone worker }\n';
  const last = 'deployment { zone south { zone edge zone worker } }\n';
  const m = LikeC4Mutator.fromFiles({ [file]: spec + left + middle + '}\n' + last });
  denied(m, 'source.id', () => m.addDeploymentRelationship({ id: 'edge' }, west, { block: first }));
  denied(m, 'target.id', () => m.addDeploymentRelationship(west, { id: 'worker' }, { block: first }));
  expect(m.addDeploymentNode(null, { ...fresh, block })).toBe('fresh');
  m.addDeploymentRelationship({ id: 'edge' }, { id: 'worker' }, { block });
  expect(m.serialize()[file]).toBe(spec + left + middle + '  fresh = zone\n  edge -> worker\n}\n' + last);
  expect(await linkedCatalogueReferences(m.serialize())).toMatchObject([
    { target: { deployment: 'east.edge' } }, { target: { deployment: 'east.worker' } },
  ]);
});

it('rejects nested and extension destinations and conflicting files (row 46)', () => {
  const m = LikeC4Mutator.fromFiles({ [file]: spec + left + right + 'deployment { extend west { zone child } }' });
  const extend = { file, occurrence: 1 };
  const conflict = { file: 'other.c4', block };
  for (const write of [
    () => m.addDeploymentNode('west', { ...fresh, block }),
    () => m.addDeploymentNode('west', { ...fresh, block, extend }),
    () => m.addDeploymentRelationship(west, east, { placement: 'nested', block }),
    () => m.addDeploymentRelationship(west, east, { extend: { node: 'west', ...extend }, block }),
    () => m.moveDeploymentNode('east', { parent: 'west', block }),
    () => m.moveDeploymentNode('east', { parent: 'west', extend, block }),
    () => m.moveDeploymentNode('west', { parent: null, ...conflict }),
    () => m.addDeploymentRelationship(west, east, conflict),
    () => m.addDeploymentNode(null, { ...fresh, ...conflict }),
  ]) denied(m, 'block', write);
  expectDeploymentDecodeError({ op: 'moveDeploymentInstance', id: 'west.app', parent: 'east', block }, 'block');
});

it('distinguishes same-block and same-file moves (row 47)', () => {
  const files = { [file]: spec + left + right };
  const m = LikeC4Mutator.fromFiles(files);
  for (const opts of [{}, { block: first }]) {
    expect(m.moveDeploymentNode('west', { parent: null, ...opts })).toEqual({ changedFiles: [], id: 'west' });
    expect(m.serialize()).toEqual(files);
  }
  expect(m.moveDeploymentNode('west', { parent: null, block })).toEqual({ changedFiles: [file], id: 'west' });
  expect(m.serialize()[file]).toBe(spec + 'deployment {\n}\ndeployment {\n  zone east\n  zone west\n}\n');
  expect(m.listBlocks({ type: 'deployment' }).map(b => b.index)).toEqual([0, 1]);
});

it.each([false, true])('lifts a subtree and keeps all its linked uses, extension = %s (row 47)', async extension => {
  const source = spec + 'model { a = service }\ndeployment {\n  zone east\n'
    + (extension ? '  zone west\n  extend west' : '  zone west') + ' {\n    zone rack { x = instanceOf a }\n  }\n'
    + '  west.rack.x -> east\n}\nviews { deployment view v { include west.rack, west.rack.x } }\n';
  const m = LikeC4Mutator.fromFiles({ [file]: source });
  expect(m.moveDeploymentNode('west.rack', { parent: null, block: first })).toEqual({ changedFiles: [file], id: 'rack' });
  expect(m.serialize()[file]).toContain('\n  zone rack { x = instanceOf a }\n}');
  const links = await linkedCatalogueReferences(m.serialize());
  expect(links.filter(r => r.role === 'instance-of')).toMatchObject([{ target: { model: 'a' } }]);
  expect(links.filter(r => r.role === 'deployment-relationship-endpoint')).toMatchObject([
    { target: { deployment: 'rack.x' } }, { target: { deployment: 'east' } },
  ]);
  expect(links.filter(r => r.role === 'predicate-item')).toMatchObject([
    { target: { deployment: 'rack' } }, { target: { deployment: 'rack.x' } },
  ]);
});

type Options = { block: BlockAddress; file?: string };
it.each([
  ['node', (m: LikeC4Mutator, opts: Options) => m.addDeploymentNode(null, { ...fresh, ...opts })],
  ['relationship', (m: LikeC4Mutator, opts: Options) => m.addDeploymentRelationship(west, east, opts)],
  ['move', (m: LikeC4Mutator, opts: Options) => m.moveDeploymentNode('west', { parent: null, ...opts })],
] as const)('preserves destination and content fields for %s (row 48)', (op, write) => {
  const open = LikeC4Mutator.fromFiles({ [file]: spec + left + 'deployment {\n  zone east\n' });
  denied(open, 'block', () => write(open, { block }));
  denied(open, 'file', () => write(open, { file, block }));
  const m = LikeC4Mutator.fromFiles({ [file]: spec + left + right + 'views {' });
  denied(m, 'block', () => write(m, { block }));
  denied(m, 'file', () => write(m, { file, block }));
  denied(m, 'block.index', () => write(m, { block: { file, index: 2 } }));
  if (op === 'node') denied(m, 'name', () => m.addDeploymentNode(null, { name: 'east', kind: 'zone', block }));
  if (op === 'relationship') denied(m, 'target.id', () => m.addDeploymentRelationship(west, { id: 'missing' }, { block }));
  if (op === 'move') denied(m, 'id', () => m.moveDeploymentNode('unknown', { parent: null, block }));
});

it.each([[{ block }, 'block'], [{ block, file }, 'file']] as const)(
  'attributes a generated link without a URI to the addressed deployment destination (%#)', (opts, field) => {
    const m = LikeC4Mutator.fromFiles({ [file]: spec + left + right });
    const links = [{ url: '/*x*/' }];
    denied(m, field, () => m.addDeploymentNode(null, { ...fresh, ...opts, links }));
    denied(m, field, () => m.addDeploymentRelationship(west, east, { ...opts, links }));
  },
);

it('keeps ordinary deployment syntax errors without an address (row 48)', () => {
  const files = { [file]: spec + left + right + 'views {' };
  const m = LikeC4Mutator.fromFiles(files);
  for (const write of [
    () => m.addDeploymentNode(null, fresh),
    () => m.addDeploymentRelationship(west, east),
  ]) {
    expect(write).toThrow(expect.objectContaining({ code: 'INVALID_EDIT_SYNTAX' }));
    expect(m.serialize()).toEqual(files);
  }
  const moving = LikeC4Mutator.fromFiles({ [file]: spec + left, 'other.c4': 'deployment { zone east {} }\nviews {' });
  denied(moving, 'parent', () => moving.moveDeploymentNode('west', { parent: 'east' }));
});

it('distinguishes local shadowing from a lost import when moving an instance owner (row 48)', () => {
  const files = {
    'source.c4': spec + 'model { root = service { leaf = service } }\ndeployment { zone origin { x = instanceOf leaf } }\n',
    [file]: 'model { holder = service { root = service } }\ndeployment {}\n',
  };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.getDeploymentInstance('origin.x')?.element).toBe('root.leaf');
  denied(m, 'parent', () => m.moveDeploymentNode('origin', { parent: null, block: first }));
});

it.each(['icon ./icon.svg', 'link ./doc.md'])('names the destination for a relative %s (row 48)', property => {
  const m = LikeC4Mutator.fromFiles({ [file]: spec + left + right, 'from.c4': 'deployment { zone moved { ' + property + ' } }' });
  denied(m, 'block', () => m.moveDeploymentNode('moved', { parent: null, block }));
  denied(m, 'file', () => m.moveDeploymentNode('moved', { parent: null, file, block }));
});

it.each([
  ['', {}, 'block'], ['', { file: 'app/to.c4' }, 'file'],
  ["import remote from 'other'\n", {}, 'parent'], ["import remote from 'other'\n", { file: 'app/to.c4' }, 'file'],
] as const)('distinguishes a lost instance import from a changed provider with %j and %j (row 48)', async (imports, options, field) => {
  const provider = 'specification { element service }\nmodel { remote = service }\n';
  const destination = { file: 'app/to.c4', index: 0 };
  const files = {
    'provider/m.c4': provider, 'other/m.c4': provider,
    'app/source.c4': "import remote from 'provider'\n" + spec + 'deployment { zone origin { instanceOf remote } }\n',
    [destination.file]: imports + 'deployment {}\n',
  };
  const configs = Object.fromEntries(['app', 'provider', 'other'].map(name => [name + '/.likec4rc', JSON.stringify({ name })]));
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(m.getDeploymentInstance('origin.remote')?.element).toBe('@provider.remote');
  denied(m, field, () => m.moveDeploymentNode('origin', { parent: null, block: destination, ...options }));
  expect(m.getDeploymentInstance('origin.remote')?.element).toBe('@provider.remote');
});

it('identifies the protected shared use before local deployment capture (row 49)', async () => {
  const path = 'app/m.c4';
  const shared = 'shared/s.c4';
  const files = {
    [path]: spec + 'model { fresh = service }\ndeployment {}\nviews { deployment view local { include fresh } }\n',
    [shared]: 'views { deployment view external { include fresh } }\n',
  };
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files,
    configs: { 'app/.likec4rc': '{name:"app",include:{paths:["../shared"]}}' } })).bind('app');
  const offset = files[shared].indexOf('fresh');
  expect(() => m.addDeploymentNode(null, { ...fresh, block: { file: path, index: 0 } }))
    .toThrow(expect.objectContaining({ field: 'name', related: [expect.objectContaining({
      project: 'app', file: shared, construct: 'project-reference', range: { offset, end: offset + 5, line: 0, column: offset },
    })] }));
  expect(m.serialize()).toEqual(files);
});

it.each([undefined, first])('keeps the ordinary deployment capture policy (row 49) %#', async block => {
  const target = async (m: LikeC4Mutator) => (await linkedCatalogueReferences(m.serialize())).find(r => r.text === 'fresh')?.target;
  const uses = 'views { deployment view v { include fresh } }\n';
  const ok = LikeC4Mutator.fromFiles({ [file]: spec + left + uses });
  expect(await target(ok)).toBeNull();
  ok.addDeploymentNode(null, { ...fresh, block });
  expect(await target(ok)).toEqual({ deployment: 'fresh' });
  const bad = LikeC4Mutator.fromFiles({ [file]: spec + 'deployment { zone west { zone fresh } }\n' + uses });
  expect(await target(bad)).toEqual({ deployment: 'west.fresh' });
  denied(bad, 'name', () => bad.addDeploymentNode(null, { ...fresh, block }));
  expect(await target(bad)).toEqual({ deployment: 'west.fresh' });
});
