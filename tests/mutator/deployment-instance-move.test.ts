import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, type MoveDeploymentInstanceTarget } from '../../src/index.js';
import { buildLikeC4Model, linkedCatalogueReferences } from '../helpers/likec4-model.js';

const spec = "specification { deploymentNode zone element service { technology 'TypeScript' } }\n";
const model = 'model { service api { service leaf } }\n';
const revisionIcon = 'likec4lib { icons { tech:instance-move-revision } }\n';

function refuse(m: LikeC4Mutator, id: string, target: MoveDeploymentInstanceTarget, field: string) {
  const source = m.serialize();
  const instance = m.getDeploymentInstance(id);
  const relations = m.listDeploymentRelationships();
  const revision = m.getLibraryIcon('tech:instance-move-revision');
  expect(() => m.moveDeploymentInstance(id, target)).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
  expect(m.serialize()).toEqual(source);
  expect(m.getDeploymentInstance(id)).toEqual(instance);
  expect(m.listDeploymentRelationships()).toEqual(relations);
  expect(m.getLibraryIcon('tech:instance-move-revision')).toEqual(revision);
}

it.each(['instanceOf api', 'api = instanceOf api'])('TC-034 moves %s between authored bodies and leaves an exact-body repeat unchanged', header => {
  const files = {
    'z-destination.c4': 'deployment {\n  zone dest\n  extend dest { zone first }\n  extend dest { zone second }\n}\n' + revisionIcon,
    'a-origin.c4': spec + model + `deployment {\n  zone origin {\n    // moves with instance\n    ${header} // tail\n  }\n}\n`,
  };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.moveDeploymentInstance('origin.api', { parent: 'dest' })).toEqual({ id: 'dest.api', changedFiles: ['z-destination.c4', 'a-origin.c4'] });
  expect(m.getDeploymentInstance('dest.api')).toMatchObject({ file: 'z-destination.c4', element: 'api', technology: 'TypeScript' });
  expect(m.serialize()['z-destination.c4']).toContain(`// moves with instance\n    ${header} // tail`);
  const target = { parent: 'dest', extend: { file: 'z-destination.c4', occurrence: 2 } };
  expect(m.moveDeploymentInstance('dest.api', target)).toEqual({ id: 'dest.api', changedFiles: ['z-destination.c4'] });
  const source = m.serialize();
  expect(source['z-destination.c4']!.indexOf(header)).toBeGreaterThan(source['z-destination.c4']!.indexOf('zone second'));
  const first = { parent: 'dest', extend: { file: 'z-destination.c4', occurrence: 1 } };
  expect(m.moveDeploymentInstance('dest.api', first)).toEqual({ id: 'dest.api', changedFiles: ['z-destination.c4'] });
  const repeated = m.serialize();
  expect(repeated['z-destination.c4']!.indexOf(header)).toBeLessThan(repeated['z-destination.c4']!.indexOf('zone second'));
  const revision = m.getLibraryIcon('tech:instance-move-revision');
  expect(revision).toMatchObject({ address: { revision: { version: 3 } } });
  expect(m.moveDeploymentInstance('dest.api', first)).toEqual({ id: 'dest.api', changedFiles: [] });
  expect(m.serialize()).toEqual(repeated);
  expect(m.getLibraryIcon('tech:instance-move-revision')).toEqual(revision);
});

it('TC-035 allows an editable extension of a shared parent while enforcing source and direct-body ownership', async () => {
  const files = {
    'app/owner.c4': spec + model + 'deployment { zone origin { instanceOf api } extend shared { zone inside } }\n',
    'shared/parent.c4': 'deployment { zone shared { other = instanceOf api } }\n',
  };
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
  } })).bind('app');
  refuse(m, 'shared.other', { parent: 'origin' }, 'id');
  refuse(m, 'origin', { parent: 'shared' }, 'id');
  refuse(m, 'origin.api', { parent: 'shared' }, 'parent');
  expect(m.moveDeploymentInstance('origin.api', { parent: 'shared', extend: { file: 'app/owner.c4' } })).toEqual({
    id: 'shared.api', changedFiles: ['app/owner.c4'],
  });
  expect(m.getDeploymentInstance('shared.api')).toMatchObject({ file: 'app/owner.c4', element: 'api' });
});

it('TC-035 refuses null, unavailable, ambiguous and colliding destinations and relative resources', () => {
  const m = LikeC4Mutator.fromFiles({
    'owner.c4': spec + model + `deployment { zone origin { instanceOf api { link ./near.html } }
      zone duplicate zone duplicate missing ineffective zone dest { zone api }
      zone parent { zone branch { zone leaf } zone branch }
      extend parent.branch.leaf { instanceOf api } }
`,
    'other.c4': 'deployment { zone outside }\n',
  });
  for (const parent of [null, 'origin.api', 'duplicate', 'ineffective', 'dest', 'outside']) {
    refuse(m, 'origin.api', { parent } as MoveDeploymentInstanceTarget, 'parent');
  }
  refuse(m, 'origin.api', { parent: 'parent.branch.leaf', extend: { file: 'owner.c4' } }, 'parent');
  refuse(m, 'parent.branch.leaf.api', { parent: 'origin' }, 'id');
});

it.each(['instanceOf remote', 'remote = instanceOf remote'])('TC-036 moves %s between distinct imports of the same native provider', async header => {
  const imports = "import remote from 'provider'\n";
  const provider = 'specification { element service }\nmodel { service remote { service leaf } }\n';
  const files = {
    'provider/model.c4': provider,
    'other/model.c4': provider,
    'app/source.c4': imports + spec + `deployment { zone origin { ${header} } }\n` + revisionIcon,
    'app/dest.c4': imports + 'deployment { zone dest zone peer peer -> origin.remote.leaf }\n',
  };
  const projects = ['provider', 'other', 'app'];
  const configs = Object.fromEntries(projects.map(name => [`${name}/likec4.config.json`, JSON.stringify({ name })]));
  const open = (sources: Record<string, string>) => LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs });
  const prove = async (sources: Record<string, string>, file: string) => {
    const links = await linkedCatalogueReferences(sources, { projects, importLocations: true, declarationLocations: true });
    expect(links).toContainEqual(expect.objectContaining({ file, role: 'instance-of', text: 'remote',
      importSite: { file, offset: imports.indexOf('remote') }, declaration: { file: 'provider/model.c4', offset: provider.indexOf('service remote') } }));
    expect(links).toContainEqual(expect.objectContaining({ role: 'deployment-relationship-endpoint',
      declaration: { file: 'provider/model.c4', offset: provider.indexOf('service leaf') } }));
  };
  const m = (await open(files)).bind('app');
  await prove(files, 'app/source.c4');
  expect(m.getDeploymentInstance('origin.remote')).toMatchObject({ element: '@provider.remote' });
  expect(m.moveDeploymentInstance('origin.remote', { parent: 'dest' }).id).toBe('dest.remote');
  expect(m.getDeploymentInstance('origin.remote')).toBeNull();
  expect(m.getDeploymentInstance('dest.remote')).toMatchObject({ element: '@provider.remote' });
  expect(m.serialize()['app/dest.c4']).toContain(header);
  await prove(m.serialize(), 'app/dest.c4');
  for (const replacement of ['', "import remote from 'other'\n"]) {
    const invalid = (await open({ ...files, 'app/dest.c4': files['app/dest.c4'].replace(imports, replacement) })).bind('app');
    refuse(invalid, 'origin.remote', { parent: 'dest' }, 'parent');
  }
});

it.each([
  ['carried incomplete', 'zone origin { instanceOf api { -> missing } zone next }', 'origin.next'],
  ['carried already invalid', 'zone origin { instanceOf api { -> origin } zone next }', 'origin.next'],
  ['stationary resolved source', 'zone origin { instanceOf api } zone dest origin.api -> missing', 'dest'],
  ['stationary resolved target', 'zone origin { instanceOf api } zone dest missing -> origin.api', 'dest'],
])('TC-037 refuses a %s deployment relationship', async (_, body, parent) => {
  const files = { 'model.c4': spec + model + `deployment { ${body} }\n` + revisionIcon };
  const m = LikeC4Mutator.fromFiles(files);
  expect((await buildLikeC4Model(files)).errors).not.toEqual([]);
  const links = (await linkedCatalogueReferences(files)).filter(x => x.role === 'deployment-relationship-endpoint');
  expect(links.length).toBeGreaterThan(0);
  expect(links).toContainEqual(expect.objectContaining(body.includes('missing') ? { text: 'missing', target: null } : { text: 'origin', target: { deployment: 'origin' } }));
  refuse(m, 'origin.api', { parent }, 'parent');
});

it('TC-037 leaves shifted baseline diagnostics on unrelated authored relationships', async () => {
  const m = LikeC4Mutator.fromFiles({ 'model.c4': spec + model + `deployment {
  zone origin { instanceOf api }
  zone peer
  peer -> missing
  zone dest
}
` });
  const prior = m.serialize()['model.c4']!.indexOf('peer -> missing');
  expect(m.moveDeploymentInstance('origin.api', { parent: 'dest' }).id).toBe('dest.api');
  expect(m.serialize()['model.c4']!.indexOf('peer -> missing')).not.toBe(prior);
  expect(await linkedCatalogueReferences(m.serialize())).toContainEqual(expect.objectContaining({ text: 'missing', target: null }));
  expect((await buildLikeC4Model(m.serialize())).errors).not.toEqual([]);
});

it.each(['zone a { -> b.api.leaf }', 'zone a a -> b.api.leaf'])('TC-038 rejects ancestry through a logical leaf in %s and allows another destination', async relation => {
  const files = { 'model.c4': spec + model + `deployment { zone b { instanceOf api } ${relation} zone c }\n` + revisionIcon };
  const candidate = spec + model + (relation.startsWith('zone a {')
    ? 'deployment { zone a { instanceOf api -> a.api.leaf } }\n'
    : 'deployment { zone a { instanceOf api } a -> a.api.leaf }\n');
  expect(await linkedCatalogueReferences({ 'model.c4': candidate })).toContainEqual(expect.objectContaining({
    target: { deployment: 'a.api', element: 'api.leaf' }, role: 'deployment-relationship-endpoint',
  }));
  expect((await buildLikeC4Model({ 'model.c4': candidate })).errors).not.toEqual([]);
  const m = LikeC4Mutator.fromFiles(files);
  refuse(m, 'b.api', { parent: 'a' }, 'parent');
  expect(m.moveDeploymentInstance('b.api', { parent: 'c' }).id).toBe('c.api');
  expect(m.listDeploymentRelationships()).toContainEqual(expect.objectContaining({
    source: { id: 'a' }, target: { id: 'c.api', element: 'api.leaf' },
  }));
  expect((await buildLikeC4Model(m.serialize())).errors).toEqual([]);
});
