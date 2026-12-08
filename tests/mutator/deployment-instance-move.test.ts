import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, type MoveDeploymentInstanceTarget } from '../../src/index.js';
import { buildLikeC4Model, linkedCatalogueReferences, nativeDeploymentIds, nativeDeploymentRelation } from '../helpers/likec4-model.js';
import { deploymentMoveRevisions, expectAuthoredDeploymentRelation } from '../helpers/deployment-move.js';

const spec = "specification { deploymentNode zone element service { technology 'TypeScript' } }\n";
const model = 'model { service api { service leaf } }\n';
const revisionIcon = 'likec4lib { icons { tech:instance-move-revision } }\n';

function refuse(m: LikeC4Mutator, id: string, target: MoveDeploymentInstanceTarget, field: string, statement?: string) {
  const source = m.serialize();
  const instance = m.getDeploymentInstance(id);
  const relations = m.listDeploymentRelationships();
  const revisions = deploymentMoveRevisions(m);
  const offset = statement === undefined ? undefined : source['model.c4']!.indexOf(statement);
  expect(() => m.moveDeploymentInstance(id, target)).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field,
    ...(offset !== undefined && { related: [expect.objectContaining({ file: 'model.c4', construct: 'relationship',
      range: expect.objectContaining({ offset, end: offset + statement!.length }),
    })] }),
  }));
  expect(m.serialize()).toEqual(source);
  expect(m.getDeploymentInstance(id)).toEqual(instance);
  expect(m.listDeploymentRelationships()).toEqual(relations);
  expect(deploymentMoveRevisions(m)).toEqual(revisions);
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

it('TC-034 carries an instance tail from the opening line and keeps unrelated comments', () => {
  const files = {
    'origin.c4': spec + model + 'deployment {\n  zone origin { instanceOf api // instance tail\n    // separate\n  }\n}\n',
    'dest.c4': 'deployment {\n  zone dest {\n    // destination note\n  }\n}\n',
  };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.moveDeploymentInstance('origin.api', { parent: 'dest' })).toEqual({ id: 'dest.api', changedFiles: ['origin.c4', 'dest.c4'] });
  expect(m.serialize()).toEqual({
    'origin.c4': files['origin.c4'].replace(' instanceOf api // instance tail', ''),
    'dest.c4': files['dest.c4'].replace('    // destination note\n', '    // destination note\n    instanceOf api // instance tail\n'),
  });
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
  const files = {
    'owner.c4': spec + model + `deployment { zone origin { instanceOf api { link ./near.html } }
      zone duplicate zone duplicate missing ineffective zone dest { zone api }
      zone parent { zone branch { zone leaf } zone branch }
      extend parent.branch.leaf { instanceOf api } }
`,
    'other.c4': 'deployment { zone outside }\n',
  };
  const m = LikeC4Mutator.fromFiles(files);
  for (const target of [null, undefined, { parent: null }]) {
    refuse(m, 'absent.api', target as unknown as MoveDeploymentInstanceTarget, 'parent');
  }
  for (const parent of ['origin.api', 'duplicate', 'ineffective', 'dest']) {
    refuse(m, 'origin.api', { parent } as MoveDeploymentInstanceTarget, 'parent');
  }
  refuse(m, 'origin.api', { parent: 'parent.branch.leaf', extend: { file: 'owner.c4' } }, 'parent');
  refuse(m, 'parent.branch.leaf.api', { parent: 'origin' }, 'id');
  const file = 'owner.c4';
  const relativeFiles = { [file]: spec + model + 'deployment { zone origin { instanceOf api { link ./near.html } } }\n',
    'other.c4': files['other.c4'] };
  const relative = LikeC4Mutator.fromFiles(relativeFiles);
  const offset = relativeFiles[file].indexOf('link ./near.html');
  const line = relativeFiles[file].slice(0, offset).split('\n').length;
  const column = offset - relativeFiles[file].lastIndexOf('\n', offset);
  expect(() => relative.moveDeploymentInstance('origin.api', { parent: 'outside' })).toThrow(expect.objectContaining({ field: 'parent', related: [{
    project: 'default', file, line, column, construct: 'deployment-path',
    range: { offset, end: offset + './near.html'.length, line: line - 1, column: column - 1 },
  }] }));
  expect(relative.serialize()).toEqual(relativeFiles);
  const clean = LikeC4Mutator.fromFiles({ ...relativeFiles, [file]: relativeFiles[file].replace('link ./near.html', '') });
  expect(clean.moveDeploymentInstance('origin.api', { parent: 'outside' }).id).toBe('outside.api');
});

it('TC-035 refuses a recovered instance even when moved to its present body', async () => {
  const file = 'model.c4';
  const declaration = 'instanceOf api { ☃ }';
  const files = { [file]: spec + model + `deployment { zone origin { ${declaration} } }\n` };
  const m = LikeC4Mutator.fromFiles(files);
  const offset = files[file].indexOf(declaration);
  expect(m.validate()).not.toEqual([]);
  expect(m.getDeploymentInstance('origin.api')).toMatchObject({ element: 'api' });
  expect(await linkedCatalogueReferences(files)).toContainEqual(expect.objectContaining({ role: 'instance-of', target: { model: 'api' } }));
  expect(() => m.moveDeploymentInstance('origin.api', { parent: 'origin' })).toThrow(expect.objectContaining({ field: 'id',
    related: [expect.objectContaining({ file, construct: 'deployment-path', range: expect.objectContaining({ offset, end: offset + declaration.length }) })],
  }));
  expect(m.serialize()).toEqual(files);
});

it.each(['instanceOf remote', 'remote = instanceOf remote'])('TC-036 moves %s between distinct imports of the same native provider', async header => {
  const imports = "import remote from 'provider'\n";
  const fromFile = 'app/source.c4';
  const toFile = 'app/dest.c4';
  const provider = 'specification { element service }\nmodel { service remote { service leaf } }\n';
  const files = {
    'provider/model.c4': provider,
    'other/model.c4': provider,
    [fromFile]: imports + spec + `deployment { zone origin { ${header} } }\n` + revisionIcon,
    [toFile]: imports + 'deployment { zone dest zone peer peer -> origin.remote.leaf }\nlikec4lib { icons { tech:destination-revision } }\n',
  };
  const projects = ['provider', 'other', 'app'];
  const configs = Object.fromEntries(projects.map(name => [`${name}/likec4.config.json`, JSON.stringify({ name })]));
  const open = (sources: Record<string, string>) => LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs });
  const prove = async (sources: Record<string, string>, file: string, id: string, absent: string) => {
    const links = await linkedCatalogueReferences(sources, { projects, importLocations: true, declarationLocations: true });
    expect(links).toContainEqual(expect.objectContaining({ file, role: 'instance-of', text: 'remote',
      importSite: { file, offset: imports.indexOf('remote') }, declaration: { file: 'provider/model.c4', offset: provider.indexOf('service remote') } }));
    const statement = `peer -> ${id}.leaf`;
    const relation = await nativeDeploymentRelation(sources, toFile, sources[toFile]!.indexOf(statement), projects);
    expect(relation.text).toBe(statement);
    expect(relation.source).toMatchObject({ text: 'peer', binding: { deployment: 'peer' } });
    expect(relation.target).toMatchObject({ text: `${id}.leaf`, binding: { deployment: id, element: 'remote.leaf' },
      declaration: { file: 'provider/model.c4', offset: provider.indexOf('service leaf') } });
    const effective = await nativeDeploymentIds({ ...sources, [toFile]: sources[toFile]!.replace(statement, '') }, projects, 'app');
    expect(effective).toContain(id);
    expect(effective).not.toContain(absent);
  };
  const m = (await open(files)).bind('app');
  await prove(files, fromFile, 'origin.remote', 'dest.remote');
  expect(m.getDeploymentInstance('origin.remote')).toMatchObject({ element: '@provider.remote' });
  expect(m.moveDeploymentInstance('origin.remote', { parent: 'dest' }).id).toBe('dest.remote');
  expect(m.getDeploymentInstance('origin.remote')).toBeNull();
  expect(m.getDeploymentInstance('dest.remote')).toMatchObject({ element: '@provider.remote' });
  expect(m.serialize()[toFile]).toContain(header);
  await prove(m.serialize(), toFile, 'dest.remote', 'origin.remote');
  for (const replacement of ['', "import remote from 'other'\n"]) {
    const invalid = (await open({ ...files, [toFile]: files[toFile].replace(imports, replacement) })).bind('app');
    expect(deploymentMoveRevisions(invalid)).toEqual(expect.arrayContaining([fromFile, toFile].map(file => ({
      file, revision: { version: 0, issuer: expect.any(String) },
    }))));
    refuse(invalid, 'origin.remote', { parent: 'dest' }, 'parent');
  }
});

it.each(['missing', 'origin', 'ghost'])('TC-037 refuses a carried instance relationship to %s', async endpoint => {
  const file = 'model.c4';
  const statement = `-> ${endpoint}`;
  const ghost = endpoint === 'ghost' ? 'absent ghost ' : '';
  const files = { [file]: spec + model + `deployment { ${ghost}zone origin { instanceOf api { ${statement} } zone next } }\n` + revisionIcon };
  const candidate = { [file]: spec + model + `deployment { ${ghost}zone origin { zone next { instanceOf api { ${statement} } } } }\n` };
  const m = LikeC4Mutator.fromFiles(files);
  const target = [endpoint, endpoint === 'missing' ? null : { deployment: endpoint }] as const;
  const diagnostic = endpoint === 'missing' ? 'target-link' : endpoint === 'origin' ? 'ancestry' : undefined;
  const before = await expectAuthoredDeploymentRelation(files, file, statement, { deployment: 'origin.api', declaration: 'instanceOf api' }, target, diagnostic);
  const after = await expectAuthoredDeploymentRelation(candidate, file, statement, { deployment: 'origin.next.api', declaration: 'instanceOf api' }, target, diagnostic);
  expect(after.range.offset).not.toBe(before.range.offset);
  const native = await buildLikeC4Model(candidate);
  expect(native.deployments.elements['origin.next.api']).toMatchObject({ element: 'api' });
  if (endpoint === 'ghost') {
    expect(native.deployments.elements.ghost).toBeUndefined();
    expect(native.deployments.relations).toEqual([]);
  }
  refuse(m, 'origin.api', { parent: 'origin.next' }, 'parent', statement);
});

it.each(['origin.api -> missing', 'missing -> origin.api'])('TC-037 refuses a stationary incomplete instance relationship %s', async statement => {
  const file = 'model.c4';
  const files = { [file]: spec + model + `deployment { zone origin { instanceOf api } zone dest ${statement} }\n` + revisionIcon };
  const candidateStatement = statement.replace('origin.api', 'dest.api');
  const candidate = { [file]: spec + model + `deployment { zone origin zone dest { instanceOf api } ${candidateStatement} }\n` };
  const missing = ['missing', null] as const;
  const sourceBound = statement.startsWith('origin');
  const verify = (input: Record<string, string>, text: string, id: string) => {
    const bound = [id, { deployment: id }] as const;
    return expectAuthoredDeploymentRelation(input, file, text, sourceBound ? bound : missing, sourceBound ? missing : bound,
      sourceBound ? 'target-link' : 'source-link');
  };
  await verify(files, statement, 'origin.api');
  await verify(candidate, candidateStatement, 'dest.api');
  expect((await buildLikeC4Model(candidate)).deployments.elements['dest.api']).toMatchObject({ element: 'api' });
  refuse(LikeC4Mutator.fromFiles(files), 'origin.api', { parent: 'dest' }, 'parent', statement);
});

it('TC-037 refuses a carried ancestry violation when changing to an extension with the same ID', async () => {
  const file = 'model.c4';
  const declaration = 'instanceOf api { -> origin }';
  const files = { [file]: spec + model + `deployment { zone origin { ${declaration} } extend origin {} }\n` + revisionIcon };
  const candidate = { [file]: spec + model + `deployment { zone origin extend origin { ${declaration} } }\n` };
  for (const input of [files, candidate]) {
    await expectAuthoredDeploymentRelation(input, file, '-> origin', { deployment: 'origin.api', declaration: 'instanceOf api' },
      ['origin', { deployment: 'origin' }], 'ancestry');
  }
  const m = LikeC4Mutator.fromFiles(files);
  refuse(m, 'origin.api', { parent: 'origin', extend: { file } }, 'extend.file', '-> origin');
});

it('TC-037 leaves shifted baseline diagnostics on unrelated authored relationships', async () => {
  const m = LikeC4Mutator.fromFiles({ 'model.c4': spec + model + `deployment {
  zone origin { instanceOf api }
  zone peer
  peer -> missing
  zone dest
}
` });
  const observe = () => expectAuthoredDeploymentRelation(m.serialize(), 'model.c4', 'peer -> missing',
    ['peer', { deployment: 'peer' }], ['missing', null], 'target-link');
  const prior = await observe();
  expect(m.moveDeploymentInstance('origin.api', { parent: 'dest' }).id).toBe('dest.api');
  expect((await observe()).range.offset).not.toBe(prior.range.offset);
  expect((await buildLikeC4Model(m.serialize())).deployments.elements['dest.api']).toMatchObject({ element: 'api' });
});

it.each(['zone a { -> b.api.leaf }', 'zone a a -> b.api.leaf'])('TC-038 rejects ancestry through a logical leaf in %s and allows another destination', async relation => {
  const file = 'model.c4';
  const files = { [file]: spec + model + `deployment { zone b { instanceOf api } ${relation} zone c }\n` + revisionIcon };
  const candidate = spec + model + (relation.startsWith('zone a {')
    ? 'deployment { zone a { instanceOf api -> a.api.leaf } }\n'
    : 'deployment { zone a { instanceOf api } a -> a.api.leaf }\n');
  const implicit = relation.startsWith('zone a {');
  const statement = (path: string) => `${implicit ? '' : 'a '}-> ${path}.leaf`;
  const source = implicit ? { deployment: 'a', declaration: 'zone a' } : ['a', { deployment: 'a' }] as const;
  const leaf = (input: Record<string, string>, path: string, diagnostic?: 'ancestry') =>
    expectAuthoredDeploymentRelation(input, file, statement(path), source, [`${path}.leaf`, { deployment: path, element: 'api.leaf' }], diagnostic);
  const before = await leaf(files, 'b.api');
  expect(before.target.declaration).toEqual({ file, offset: files[file].indexOf('service leaf') });
  expect((await buildLikeC4Model(files)).errors).toEqual([]);
  expect((await leaf({ [file]: candidate }, 'a.api', 'ancestry')).target.declaration).toEqual(before.target.declaration);
  const m = LikeC4Mutator.fromFiles(files);
  refuse(m, 'b.api', { parent: 'a' }, 'parent', statement('b.api'));
  expect(m.moveDeploymentInstance('b.api', { parent: 'c' }).id).toBe('c.api');
  expect(m.listDeploymentRelationships()).toContainEqual(expect.objectContaining({
    source: { id: 'a' }, target: { id: 'c.api', element: 'api.leaf' },
  }));
  expect((await leaf(m.serialize(), 'c.api')).target.declaration).toEqual(before.target.declaration);
  expect((await buildLikeC4Model(m.serialize())).errors).toEqual([]);
});
