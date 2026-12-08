import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, type MoveDeploymentNodeTarget } from '../../src/index.js';
import { buildLikeC4Model, computedViews, linkedCatalogueReferences } from '../helpers/likec4-model.js';

const spec = 'specification { deploymentNode zone element service }\n';

function refuse(m: LikeC4Mutator, id: string, target: MoveDeploymentNodeTarget, field: string) {
  const files = m.serialize();
  const nodes = m.listDeploymentNodes();
  const relationships = m.listDeploymentRelationships();
  const icon = m.getLibraryIcon('tech:move-proof');
  expect(() => m.moveDeploymentNode(id, target)).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
  expect(m.serialize()).toEqual(files);
  expect(m.listDeploymentNodes()).toEqual(nodes);
  expect(m.listDeploymentRelationships()).toEqual(relationships);
  expect(m.getLibraryIcon('tech:move-proof')).toEqual(icon);
}

it.each(['zone dest', 'zone dest { zone retained }'])('TC-016 moves to the declared body of %s in file load order', target => {
  const m = LikeC4Mutator.fromFiles({
    'z-destination.c4': `deployment { ${target} }\n`,
    'a-origin.c4': spec + 'deployment { zone worker }\n',
  });
  expect(m.moveDeploymentNode('worker', { parent: 'dest' })).toEqual({ id: 'dest.worker', changedFiles: ['z-destination.c4', 'a-origin.c4'] });
  expect(m.getDeploymentNode('dest.worker')).toMatchObject({ file: 'z-destination.c4', parentId: 'dest' });
  expect(m.serialize()['z-destination.c4']).toContain('zone worker');
  expect(m.getDeploymentNode('worker')).toBeNull();
});

it('TC-016 distinguishes same-id root blocks and multiple extension bodies', () => {
  const files = {
    'main.c4': spec + `deployment { zone root
  extend root { zone first }
  extend root { zone second }
}
deployment { zone worker }
`,
  };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.moveDeploymentNode('worker', { parent: null })).toEqual({ id: 'worker', changedFiles: ['main.c4'] });
  const first = m.serialize()['main.c4']!;
  expect(first.indexOf('zone worker')).toBeLessThan(first.lastIndexOf('deployment'));
  expect(m.moveDeploymentNode('worker', { parent: null })).toEqual({ id: 'worker', changedFiles: [] });
  expect(m.serialize()['main.c4']).toBe(first);
  expect(m.moveDeploymentNode('worker', { parent: 'root' }).id).toBe('root.worker');
  const direct = m.serialize()['main.c4']!;
  const target = { parent: 'root', extend: { file: 'main.c4', occurrence: 2 } };
  expect(m.moveDeploymentNode('root.worker', target)).toEqual({ id: 'root.worker', changedFiles: ['main.c4'] });
  const extension = m.serialize()['main.c4']!;
  expect(direct.indexOf('zone worker')).toBeLessThan(direct.indexOf('zone first'));
  expect(extension.indexOf('zone worker')).toBeGreaterThan(extension.indexOf('zone second'));
  expect(m.moveDeploymentNode('root.worker', target).changedFiles).toEqual([]);
});

it.each(['deployment { zone peer }\n', '// no deployment block\n'])('TC-016 selects a root and creates a deployment block when needed', source => {
  const m = LikeC4Mutator.fromFiles({ 'dest.c4': source, 'owner.c4': spec + 'deployment { zone root { zone worker } }\n' });
  expect(m.moveDeploymentNode('root.worker', { parent: null, file: 'dest.c4' })).toEqual({ id: 'worker', changedFiles: ['dest.c4', 'owner.c4'] });
  expect(m.getDeploymentNode('worker')).toMatchObject({ file: 'dest.c4' });
});

it('TC-017 uses an editable extension of a shared parent and rejects read-only direct placements and sources', async () => {
  const files = {
    'app/owner.c4': spec + 'deployment { zone worker extend shared { zone existing } }\n',
    'shared/nodes.c4': 'deployment { zone shared }\n',
  };
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
  } })).bind('app');
  refuse(m, 'worker', { parent: 'shared' }, 'parent');
  refuse(m, 'worker', { parent: null, file: 'shared/nodes.c4' }, 'file');
  refuse(m, 'shared', { parent: 'worker' }, 'id');
  expect(m.moveDeploymentNode('worker', { parent: 'shared', extend: { file: 'app/owner.c4' } }))
    .toEqual({ id: 'shared.worker', changedFiles: ['app/owner.c4'] });
  expect(m.getDeploymentNode('shared.worker')).toMatchObject({ file: 'app/owner.c4', parentId: 'shared' });
  expect(m.serialize()['shared/nodes.c4']).toBe(files['shared/nodes.c4']);
});

it('TC-018 carries attached comments and preserves literal values and stationary extension resources', async () => {
  const origin = spec + `deployment {
  zone root {
    // stays with root

    // moves with worker
    zone worker {
      description 'first line
  literal indent'
    } // worker tail
    zone neighbor
  }
}
`;
  const files = {
    'origin.c4': origin,
    'destination.c4': 'deployment {\r\n  zone dest {\r\n    zone existing\r\n  }\r\n}\r\n',
    'extension.c4': 'deployment { extend root.worker { link ./stationary.html zone side } }\n',
  };
  const before = await buildLikeC4Model(files);
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.moveDeploymentNode('root.worker', { parent: 'dest' }).id).toBe('dest.worker');
  const after = m.serialize();
  expect(after['origin.c4']).toContain('// stays with root');
  expect(after['origin.c4']).not.toContain('moves with worker');
  expect(after['destination.c4']).toContain('    // moves with worker\r\n    zone worker');
  expect(after['destination.c4']).toContain('} // worker tail\r\n');
  expect(after['extension.c4']).toBe(files['extension.c4'].replace('root.worker', 'dest.worker'));
  const model = await buildLikeC4Model(after);
  expect(model.deployments.getters['dest.worker']?.description).toBe(before.deployments.getters['root.worker']?.description);
  expect(model.deployments.elements['dest.worker.side']).toBeDefined();
});

it('TC-019 refuses self, descendants, colliding children and relative resources across files', () => {
  const m = LikeC4Mutator.fromFiles({
    'origin.c4': spec + 'deployment { zone root { zone worker { zone child { link ./near.html } } } zone same }\n',
    'other.c4': 'deployment { zone dest extend dest { zone worker } zone independent }\n',
  });
  for (const parent of ['root.worker', 'root.worker.child', 'dest', 'independent']) refuse(m, 'root.worker', { parent }, 'parent');
  expect(m.moveDeploymentNode('root.worker', { parent: 'same' }).id).toBe('same.worker');
  expect(m.serialize()['origin.c4']).toContain('link ./near.html');
});

it('TC-020 rewrites affected view and relation sites while computing the wildcard against the new hierarchy', async () => {
  const files = {
    'owner.c4': spec + 'model { worker = service }\ndeployment { zone root { zone worker { -> peer } } zone dest zone peer }\n',
    'extra.c4': 'deployment { extend root.worker { zone contribution } }\n',
    'views.c4': `views { deployment view overview {
  include root.*, dest.*, peer
  exclude root.worker.contribution
  style root.worker { color green }
} }
`,
  };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.moveDeploymentNode('root.worker', { parent: 'dest' }).id).toBe('dest.worker');
  const written = m.serialize();
  expect(written['owner.c4']).toContain('model { worker = service }');
  expect(written['owner.c4']).toContain('-> peer');
  expect(written['extra.c4']).toBe(files['extra.c4'].replace('root.worker', 'dest.worker'));
  expect(written['views.c4']).toBe(files['views.c4'].replaceAll('root.worker', 'dest.worker'));
  expect((await computedViews(written)).overview?.nodes).toContain('dest.worker');
});

it('TC-021 proves each carried instance against its original provider and rejects missing or replaced providers', async () => {
  const provider = spec + 'model { remote = service { leaf = service } alternate = service }\n';
  const imports = "import { remote, alternate } from 'provider'\n";
  const files = {
    'provider/model.c4': provider,
    'other/model.c4': spec + 'model { alternate = service }\n',
    'app/source.c4': imports + spec + 'deployment { zone origin { zone worker { instanceOf remote replica = instanceOf alternate } } }\n',
    'app/destination.c4': imports + 'deployment { zone dest zone peer origin.worker.remote.leaf -> peer }\n',
  };
  const configs = Object.fromEntries(['provider', 'other', 'app'].map(name => [`${name}/likec4.config.json`, JSON.stringify({ name })]));
  const workspace = (sources = files) => LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs });
  const nativeImports = async (sources: Record<string, string>, file: string) => {
    const links = await linkedCatalogueReferences(sources, { projects: ['app', 'other', 'provider'], importLocations: true, declarationLocations: true });
    for (const name of ['remote', 'alternate']) {
      expect(links).toContainEqual(expect.objectContaining({
        file, role: 'instance-of', text: name,
        importSite: { file, offset: imports.indexOf(name) },
        declaration: { file: 'provider/model.c4', offset: provider.indexOf(`${name} =`) },
      }));
    }
  };
  const m = (await workspace()).bind('app');
  await nativeImports(files, 'app/source.c4');
  expect(m.listDeploymentInstances().map(x => x.id)).toEqual(expect.arrayContaining(['origin.worker.remote', 'origin.worker.replica']));
  expect(m.moveDeploymentNode('origin.worker', { parent: 'dest' }).id).toBe('dest.worker');
  expect(m.listDeploymentInstances().map(({ id, element }) => ({ id, element }))).toEqual(expect.arrayContaining([
    { id: 'dest.worker.remote', element: '@provider.remote' }, { id: 'dest.worker.replica', element: '@provider.alternate' },
  ]));
  expect(m.getDeploymentInstance('origin.worker.remote')).toBeNull();
  expect(m.getDeploymentInstance('origin.worker.replica')).toBeNull();
  expect(m.serialize()['app/destination.c4']).toContain('instanceOf remote replica = instanceOf alternate');
  await nativeImports(m.serialize(), 'app/destination.c4');
  expect(m.listDeploymentRelationships()).toContainEqual(expect.objectContaining({ source: { id: 'dest.worker.remote', element: '@provider.remote.leaf' } }));
  for (const replacement of ["import remote from 'provider'\n", "import remote from 'provider'\nimport alternate from 'other'\n"]) {
    const invalid = (await workspace({ ...files, 'app/destination.c4': files['app/destination.c4'].replace(imports, replacement) })).bind('app');
    refuse(invalid, 'origin.worker', { parent: 'dest' }, 'parent');
  }
});

it('TC-022 verifies effective presence independently of incoming references', async () => {
  const m = LikeC4Mutator.fromFiles({ 'owner.c4': spec + 'deployment { zone worker { zone child } absent bad zone good }\n' });
  expect(m.getDeploymentNode('bad')).toBeNull();
  refuse(m, 'worker', { parent: 'bad' }, 'parent');
  expect(m.moveDeploymentNode('worker', { parent: 'good' }).id).toBe('good.worker');
  expect((await buildLikeC4Model(m.serialize())).deployments.elements['good.worker.child']).toBeDefined();
});

it('TC-023 refuses an ambiguous destination and an empty orphan that would bind', () => {
  const m = LikeC4Mutator.fromFiles({ 'owner.c4': spec + `deployment {
  zone worker
  zone root { zone branch { zone leaf } zone branch }
  extend root.branch.leaf { zone existing }
  zone dest
  extend dest.worker {}
}
` });
  refuse(m, 'worker', { parent: 'root.branch.leaf', extend: { file: 'owner.c4' } }, 'parent');
  refuse(m, 'root.branch.leaf.existing', { parent: 'dest' }, 'id');
  refuse(m, 'worker', { parent: 'dest' }, 'parent');
});

it.each(['implicit', 'explicit'])('TC-024 checks ancestry for %s sources through a logical leaf', async form => {
  const relation = form === 'implicit' ? 'zone a { -> b.api.leaf }' : 'zone a a -> b.api.leaf';
  const source = spec + `model { service api { service leaf } }\n` + `deployment { ${relation} zone b { instanceOf api } zone c }\n` +
    'likec4lib { icons { tech:move-proof } }\n';
  const m = LikeC4Mutator.fromFiles({ 'owner.c4': source });
  const candidate = spec + `model { service api { service leaf } }\n` + (form === 'implicit'
    ? 'deployment { zone a { zone b { instanceOf api } -> a.b.api.leaf } }\n'
    : 'deployment { zone a { zone b { instanceOf api } } a -> a.b.api.leaf }\n');
  expect(await linkedCatalogueReferences({ 'owner.c4': candidate })).toContainEqual(expect.objectContaining({
    role: 'deployment-relationship-endpoint', target: { deployment: 'a.b.api', element: 'api.leaf' },
  }));
  expect((await buildLikeC4Model({ 'owner.c4': candidate })).errors).not.toEqual([]);
  refuse(m, 'b', { parent: 'a' }, 'parent');
  expect(m.moveDeploymentNode('b', { parent: 'c' }).id).toBe('c.b');
  expect(m.listDeploymentRelationships()).toContainEqual(expect.objectContaining({
    source: { id: 'a' }, target: { id: 'c.b.api', element: 'api.leaf' },
  }));
});

it.each(['-> child', '-> missing'])('TC-025 refuses carrying the invalid relationship %s', async relation => {
  const files = { 'owner.c4': spec + `deployment { zone worker { zone child ${relation} } zone dest }\nlikec4lib { icons { tech:move-proof } }\n` };
  const m = LikeC4Mutator.fromFiles(files);
  expect((await buildLikeC4Model(files)).errors).not.toEqual([]);
  expect(await linkedCatalogueReferences(files)).toContainEqual(expect.objectContaining({
    text: relation.slice(3), target: relation === '-> child' ? { deployment: 'worker.child' } : null,
  }));
  refuse(m, 'worker', { parent: 'dest' }, 'parent');
});

it.each(['b -> missing', 'missing -> b'])('TC-026 refuses a stationary incomplete relationship %s with one affected end', async relation => {
  const files = { 'owner.c4': spec + `deployment { zone dest zone b ${relation} }\nlikec4lib { icons { tech:move-proof } }\n` };
  const m = LikeC4Mutator.fromFiles(files);
  const links = (await linkedCatalogueReferences(files)).filter(x => x.role === 'deployment-relationship-endpoint');
  expect(links.map(x => x.target)).toEqual(relation.startsWith('b') ? [{ deployment: 'b' }, null] : [null, { deployment: 'b' }]);
  expect((await buildLikeC4Model({ 'candidate.c4': spec + `deployment { zone dest { zone b } ${relation} }\n` })).deployments.elements['dest.b']).toBeDefined();
  refuse(m, 'b', { parent: 'dest' }, 'parent');
});

it('TC-026 retains the independent invalid relationship after a different node moves', async () => {
  const m = LikeC4Mutator.fromFiles({ 'owner.c4': spec + `deployment {
  zone worker
  zone b
  b -> missing
  zone dest
}
` });
  const before = await linkedCatalogueReferences(m.serialize());
  expect(m.moveDeploymentNode('worker', { parent: 'dest' }).id).toBe('dest.worker');
  const written = m.serialize();
  const after = await linkedCatalogueReferences(written);
  const oldMissing = before.find(x => x.text === 'missing');
  const newMissing = after.find(x => x.text === 'missing');
  expect(oldMissing).toMatchObject({ target: null });
  expect(newMissing).toMatchObject({ target: null });
  expect(newMissing?.offset).not.toBe(oldMissing?.offset);
  expect((await buildLikeC4Model(written)).errors).not.toEqual([]);
});
