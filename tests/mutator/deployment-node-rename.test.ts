import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { buildLikeC4Model, linkedCatalogueReferences } from '../helpers/likec4-model.js';

const specification = 'specification { deploymentNode zone element service }\n';

it.each([['east = zone', 'west = zone'], ['zone east', 'zone west']])(
  'TC-010 renames a node written as %s and preserves strict receiver sites and descendants', async (header, renamed) => {
    const owner = specification + `model { east = service { part = service } }
deployment {
  ${header} {
    zone middle {
      zone leaf { instanceOf east
        -> peer
      }
    }
  }
  zone peer
}
`;
    const refs = `deployment {
  extend east.middle { zone contributed }
  extend east.middle.leaf { zone extra }
  east.middle.leaf.east.part -> peer
}
views { deployment view topology {
  include east.middle.*
  exclude east.middle.leaf.*
  style east.middle { color red }
} }
`;
    const files = { 'z-references.c4': refs, 'a-owner.c4': owner };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.renameDeploymentNode('east', 'west')).toEqual({ id: 'west', changedFiles: ['z-references.c4', 'a-owner.c4'] });
    const written = m.serialize();
    expect(written).toEqual({ 'z-references.c4': refs.replaceAll('east.middle', 'west.middle'), 'a-owner.c4': owner.replace(`  ${header}`, `  ${renamed}`) });
    expect(m.getDeploymentNode('east.middle')).toBeNull();
    expect(m.listDeploymentNodes().map(({ id }) => id)).toEqual(expect.arrayContaining([
      'west', 'west.middle', 'west.middle.leaf', 'west.middle.contributed', 'west.middle.leaf.extra',
    ]));
    const position = (offset: number) => ({ file: 'a-owner.c4', offset });
    const path = [position(owner.indexOf(header)), position(owner.indexOf('zone middle'))];
    const leaf = position(owner.indexOf('zone leaf'));
    for (const [sources, root] of [[files, 'east'], [written, 'west']] as const) {
      const links = await linkedCatalogueReferences(sources, { strictDeploymentPathLocations: true });
      expect(links.filter(({ role }) => role === 'extend-node-target')).toMatchObject([
        { file: 'z-references.c4', text: `${root}.middle`, deploymentPath: path },
        { file: 'z-references.c4', text: `${root}.middle.leaf`, deploymentPath: [...path, leaf] },
      ]);
      expect(links).toContainEqual(expect.objectContaining({
        role: 'deployment-relationship-endpoint', target: { deployment: `${root}.middle.leaf.east`, element: 'east.part' },
      }));
    }
  },
);

it('TC-010 renames a node authored inside an editable extension', async () => {
  const files = {
    'root.c4': specification + 'deployment { zone root zone peer }\n',
    'child.c4': 'deployment { extend root { zone east { zone leaf } } }\n',
    'refs.c4': 'deployment { root.east.leaf -> peer }\n',
  };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.renameDeploymentNode('root.east', 'west')).toEqual({ id: 'root.west', changedFiles: ['child.c4', 'refs.c4'] });
  expect(m.serialize()).toEqual({
    ...files, 'child.c4': 'deployment { extend root { zone west { zone leaf } } }\n',
    'refs.c4': 'deployment { root.west.leaf -> peer }\n',
  });
  expect((await buildLikeC4Model(m.serialize())).deployments.elements['root.west.leaf']).toMatchObject({ kind: 'zone' });
});

it('TC-011 keeps a working local reference, edits one segment and qualifies a captured name', async () => {
  const source = specification + `deployment {
  zone root {
    zone east { -> peer }
    zone branch {
      zone west
      -> /* keep */ east
    }
    east -> peer
  }
  zone peer
}
`;
  const m = LikeC4Mutator.fromFiles({ 'model.c4': source });
  m.renameDeploymentNode('root.east', 'west');
  const written = m.serialize();
  expect(written['model.c4']).toBe(source.replace('zone east', 'zone west').replace('/* keep */ east', '/* keep */ root.west').replace('east -> peer', 'west -> peer'));
  const native = await buildLikeC4Model(written);
  expect(native.errors).toEqual([]);
  expect(native.deployments.relations).toContainEqual(expect.objectContaining({
    source: { deployment: 'root.branch' }, target: { deployment: 'root.west' },
  }));
});

it.each([
  'zone root { zone east zone west }',
  'zone root { zone east west = instanceOf app }',
  'zone root { zone east } extend root { zone west }',
  'zone root { zone east { zone leaf zone leaf } }',
])('TC-012 refuses an authored deployment collision with %s', contents => {
  const files = { 'model.c4': specification + `model { app = service }\ndeployment { ${contents} }\n` };
  const m = LikeC4Mutator.fromFiles(files);
  expect(() => m.renameDeploymentNode('root.east', 'west')).toThrow(expect.objectContaining({ field: 'newName' }));
  expect(m.serialize()).toEqual(files);
});

it.each([
  ['an affected descendant in unrecovered text', 'foreign.leaf\n'],
  ['a newly captured name in unrecovered text', 'west.child\n'],
])('TC-012 refuses %s independently of destination collisions', async (_, reference) => {
  const files = {
    'owner.c4': specification + 'deployment { zone east { zone leaf } }\n',
    'reference.c4': reference,
  };
  const m = LikeC4Mutator.fromFiles(files);
  expect((await linkedCatalogueReferences(files)).filter(link => link.file === 'reference.c4')).toEqual([]);
  expect(m.validate()).not.toEqual([]);
  expect(m.getDeploymentNode('east.leaf')).toBeDefined();
  expect(() => m.renameDeploymentNode('east', 'west')).toThrow(expect.objectContaining({ field: 'newName' }));
  expect(m.serialize()).toEqual(files);
  expect(LikeC4Mutator.fromFiles({ 'owner.c4': files['owner.c4'] }).renameDeploymentNode('east', 'west'))
    .toEqual({ id: 'west', changedFiles: ['owner.c4'] });
});

it('TC-012 refuses a strict path through a duplicate descendant', () => {
  const files = {
    'owner.c4': specification + 'deployment { zone east { zone branch { zone leaf } zone branch } }\n',
    'reference.c4': 'deployment { extend east.branch.leaf { zone child } }\n',
  };
  const m = LikeC4Mutator.fromFiles(files);
  expect(() => m.renameDeploymentNode('east', 'west')).toThrow(expect.objectContaining({ field: 'newName' }));
  expect(m.serialize()).toEqual(files);
});

it('TC-012 refuses a rewrite in a shared file and allows equal ids in independent projects', async () => {
  const files = {
    'app/owner.c4': specification + 'deployment { zone east zone peer }\n',
    'shared/refs.c4': 'deployment { east -> peer }\n',
    'other/owner.c4': specification + 'deployment { zone west }\n',
  };
  const workspace = (references: string) => LikeC4Workspace.fromFiles({ rootName: 'workspace',
    files: { ...files, 'shared/refs.c4': references }, configs: {
      'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
      'other/likec4.config.json': '{"name":"other"}',
    },
  });
  const shared = (await workspace(files['shared/refs.c4'])).bind('app');
  const offset = files['shared/refs.c4'].indexOf('east');
  expect(() => shared.renameDeploymentNode('east', 'west')).toThrow(expect.objectContaining({ field: 'newName', related: [{
    project: 'app', file: 'shared/refs.c4', line: 1, column: offset + 1, construct: 'project-reference',
    range: { offset, end: offset + 'east'.length, line: 0, column: offset },
  }] }));
  expect(shared.serialize()).toEqual(files);
  const independent = (await workspace('deployment {}\n')).bind('app');
  expect(independent.renameDeploymentNode('east', 'west')).toEqual({ id: 'west', changedFiles: ['app/owner.c4'] });
  expect(independent.serialize()['other/owner.c4']).toBe(files['other/owner.c4']);
});

it.each(['', 'zone child'])('TC-013 refuses activating an unresolved strict receiver containing %j', contents => {
  const files = { 'owner.c4': specification + 'deployment { zone east }\n', 'orphan.c4': `deployment { extend west { ${contents} } }\n` };
  const m = LikeC4Mutator.fromFiles(files);
  const offset = files['orphan.c4'].indexOf('west');
  expect(() => m.renameDeploymentNode('east', 'west')).toThrow(expect.objectContaining({ field: 'newName', related: [{
    project: 'default', file: 'orphan.c4', line: 1, column: offset + 1, construct: 'project-reference',
    range: { offset, end: offset + 'west'.length, line: 0, column: offset },
  }] }));
  expect(m.serialize()).toEqual(files);
});

it('TC-013 leaves an unrelated unresolved ordinary reference written', async () => {
  const source = specification + 'deployment { zone east zone peer peer -> absent }\n';
  const m = LikeC4Mutator.fromFiles({ 'model.c4': source });
  expect(m.renameDeploymentNode('east', 'west').changedFiles).toEqual(['model.c4']);
  expect(m.serialize()['model.c4']).toBe(source.replace('zone east', 'zone west'));
  expect(await linkedCatalogueReferences(m.serialize())).toContainEqual(expect.objectContaining({ text: 'absent', target: null }));
});

it('TC-013 refuses capturing a typed unmodelled import name in flat files', async () => {
  const owner = 'owner.c4';
  const imports = 'imports.c4';
  const files = { [owner]: specification + 'deployment { zone east }\n', [imports]: "import west from 'provider'\n" };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.validate()).toEqual([]);
  expect(await linkedCatalogueReferences(files)).toContainEqual(expect.objectContaining({
    file: imports, offset: 'import '.length, role: 'global-or-import', text: 'west', unmodelled: true,
  }));
  expect(() => m.renameDeploymentNode('east', 'west')).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'newName' }));
  expect(m.serialize()).toEqual(files);
  expect(m.renameDeploymentNode('east', 'south')).toEqual({ id: 'south', changedFiles: [owner] });
  expect(m.serialize()).toEqual({ ...files, [owner]: files[owner].replace('zone east', 'zone south') });
});

it('TC-014 validates names and sources before a same-name rename and keeps its revision', () => {
  const files = { 'reference.c4': 'east.item\n', 'model.c4': specification + `model { item = service }
deployment { zone east { instanceOf item } zone duplicate zone duplicate }
likec4lib { icons { tech:rename-revision } }
` };
  const m = LikeC4Mutator.fromFiles(files);
  const readRevision = () => {
    const icon = m.getLibraryIcon('tech:rename-revision');
    return icon?.kind === 'custom' ? icon.address.revision : undefined;
  };
  const revision = readRevision();
  expect(revision).toMatchObject({ version: 0 });
  expect(m.renameDeploymentNode('east', 'east')).toEqual({ id: 'east', changedFiles: [] });
  expect(() => m.renameDeploymentNode('east', 'west')).toThrow(expect.objectContaining({ field: 'newName' }));
  for (const [id, name] of [['absent', 'absent'], ['east..item', 'item'], ['east.item', 'item'], ['duplicate', 'duplicate']] as const) {
    expect(() => m.renameDeploymentNode(id, name)).toThrow(expect.objectContaining({ field: 'id' }));
  }
  expect(() => m.renameDeploymentNode('east', 'a.b')).toThrow(expect.objectContaining({ field: 'newName' }));
  expect(m.serialize()).toEqual(files);
  expect(readRevision()).toEqual(revision);
});

it('TC-014 refuses a same-name rename within an ambiguous strict receiver', () => {
  const files = { 'model.c4': specification + 'deployment { zone root { zone middle { zone leaf } zone middle } extend root.middle.leaf { zone host } }\n' };
  const m = LikeC4Mutator.fromFiles(files);
  expect(() => m.renameDeploymentNode('root.middle.leaf.host', 'host')).toThrow(expect.objectContaining({ field: 'id' }));
  expect(m.serialize()).toEqual(files);
});

it('TC-014 checks read-only ownership before returning a same-name no-op', async () => {
  const files = { 'app/kinds.c4': specification, 'shared/nodes.c4': 'deployment { zone east }\n' };
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
  } })).bind('app');
  expect(() => m.renameDeploymentNode('east', 'east')).toThrow(expect.objectContaining({ field: 'id' }));
  expect(m.serialize()).toEqual(files);
});
