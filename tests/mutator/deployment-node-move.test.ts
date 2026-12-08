import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, type MoveDeploymentNodeTarget } from '../../src/index.js';
import { buildLikeC4Model, computedViews, linkedCatalogueReferences, nativeDeploymentIds, nativeDeploymentRelation } from '../helpers/likec4-model.js';
import { deploymentMoveRevisions, expectAuthoredDeploymentRelation } from '../helpers/deployment-move.js';

const spec = 'specification { deploymentNode zone element service }\n';

function refuse(m: LikeC4Mutator, id: string, target: MoveDeploymentNodeTarget, field: string,
  site?: { file: string; text: string; construct?: 'deployment-path' | 'project-reference' }) {
  const files = m.serialize();
  const nodes = m.listDeploymentNodes();
  const instances = m.listDeploymentInstances();
  const relationships = m.listDeploymentRelationships();
  const revisions = deploymentMoveRevisions(m);
  const error = { name: 'InvalidWriteError', field };
  if (site) {
    const source = files[site.file]!;
    const offset = source.indexOf(site.text);
    const preceding = source.slice(0, offset).split('\n');
    const line = preceding.length - 1;
    const column = preceding.at(-1)!.length;
    expect(() => m.moveDeploymentNode(id, target)).toThrow(expect.objectContaining({ ...error, related: [{
      project: 'default', file: site.file, line: line + 1, column: column + 1, construct: site.construct ?? 'relationship',
      range: { offset, end: offset + site.text.length, line, column },
    }] }));
  } else {
    expect(() => m.moveDeploymentNode(id, target)).toThrow(expect.objectContaining(error));
  }
  expect(m.serialize()).toEqual(files);
  expect(m.listDeploymentNodes()).toEqual(nodes);
  expect(m.listDeploymentInstances()).toEqual(instances);
  expect(m.listDeploymentRelationships()).toEqual(relationships);
  expect(deploymentMoveRevisions(m)).toEqual(revisions);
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

it('TC-016 moves to the first root body while rewriting a receiver in the same body', async () => {
  const files = { 'm.c4': spec + 'deployment { zone root { zone worker }\n  extend root./* receiver hint */worker { zone leaf }\n}\n' };
  const m = LikeC4Mutator.fromFiles(files);
  expect((await buildLikeC4Model(files)).deployments.elements['root.worker.leaf']).toBeDefined();
  expect(m.moveDeploymentNode('root.worker', { parent: null })).toEqual({ id: 'worker', changedFiles: ['m.c4'] });
  const after = m.serialize();
  expect(after['m.c4']).toMatch(/extend\s+worker\s*\/\* receiver hint \*\/\s*\{ zone leaf \}/);
  expect(after['m.c4']!.match(/receiver hint/g)).toHaveLength(1);
  expect(await linkedCatalogueReferences(after, { strictDeploymentPathLocations: true })).toContainEqual(expect.objectContaining({
    role: 'extend-node-target', text: 'worker', target: { deployment: 'worker' },
    deploymentPath: [{ file: 'm.c4', offset: after['m.c4']!.indexOf('zone worker') }],
  }));
  const native = await buildLikeC4Model(after);
  expect(native.errors).toEqual([]);
  expect(native.deployments.elements['worker.leaf']).toMatchObject({ kind: 'zone' });
  expect(native.deployments.elements['root.worker.leaf']).toBeUndefined();
});

it('TC-016 rewrites all three old receiver segments when moving to a three-letter root name', async () => {
  const file = 'm.c4';
  const files = { [file]: spec + 'deployment { zone west { zone x { zone app } }\n  extend west.x.app { zone leaf }\n}\n' };
  const observe = async (sources: Record<string, string>, id: string) => {
    expect(await linkedCatalogueReferences(sources, { strictDeploymentPathLocations: true })).toContainEqual(expect.objectContaining({
      file, role: 'extend-node-target', text: id, target: { deployment: id },
      deploymentPath: expect.arrayContaining([{ file, offset: sources[file]!.indexOf('zone app') }]),
    }));
    const native = await buildLikeC4Model(sources);
    expect(native.errors).toEqual([]);
    expect(native.deployments.elements[`${id}.leaf`]).toBeDefined();
  };
  await observe(files, 'west.x.app');
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.moveDeploymentNode('west.x.app', { parent: null })).toEqual({ id: 'app', changedFiles: [file] });
  await observe(m.serialize(), 'app');
});

it.each([['\r\n', '\n'], ['\n', '\r\n']])('TC-018 moves a verbatim literal into a new root block with different line endings', async (fromEol, toEol) => {
  const literal = `first${fromEol}  second`;
  const specWithEol = spec.replaceAll('\n', fromEol);
  const original = specWithEol + ['deployment {', '  zone root {', '    zone worker {',
    `      description '${literal}'`, '    } // tail', '  }', '}', ''].join(fromEol);
  const files = { 'origin.c4': original, 'dest.c4': `// destination${toEol}` };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.moveDeploymentNode('root.worker', { parent: null, file: 'dest.c4' }))
    .toEqual({ id: 'worker', changedFiles: ['origin.c4', 'dest.c4'] });
  const after = m.serialize();
  expect(after).toEqual({
    'origin.c4': specWithEol + ['deployment {', '  zone root {', '  }', '}', ''].join(fromEol),
    'dest.c4': ['// destination', '', 'deployment {', '  zone worker {', `    description '${literal}'`, '  } // tail', '}', ''].join(toEol),
  });
  const beforeNative = await buildLikeC4Model(files);
  const afterNative = await buildLikeC4Model(after);
  expect([beforeNative.errors, afterNative.errors]).toEqual([[], []]);
  expect(beforeNative.deployments.getters['root.worker']?.description).toBe(literal);
  expect(afterNative.deployments.getters.worker?.description).toBe(literal);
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

it('TC-018 carries a node tail from the opening line and keeps unrelated comments', () => {
  const files = {
    'origin.c4': spec + 'deployment { zone worker // worker tail\n  // separate\n  zone peer // peer tail\n}\n',
    'dest.c4': 'deployment {\n  zone dest {\n    // destination note\n  }\n}\n',
  };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.moveDeploymentNode('worker', { parent: 'dest' })).toEqual({ id: 'dest.worker', changedFiles: ['origin.c4', 'dest.c4'] });
  expect(m.serialize()).toEqual({
    'origin.c4': files['origin.c4'].replace(' zone worker // worker tail', ''),
    'dest.c4': files['dest.c4'].replace('    // destination note\n', '    // destination note\n    zone worker // worker tail\n'),
  });
});

it('TC-019 refuses self, descendants, colliding children and relative resources across files', () => {
  const files = {
    'origin.c4': spec + 'model { service api }\ndeployment { zone root { zone worker { zone child { link ./near.html } } instanceOf api } zone same }\n',
    'other.c4': 'deployment { zone dest extend dest { zone worker } zone independent extend independent { zone retained } }\n',
  };
  const m = LikeC4Mutator.fromFiles(files);
  for (const target of [null, undefined]) refuse(m, 'root.worker', target as unknown as MoveDeploymentNodeTarget, 'parent');
  for (const parent of ['root.worker', 'root.worker.child', 'dest']) refuse(m, 'root.worker', { parent }, 'parent');
  refuse(m, 'root.worker', { parent: null, file: 'missing.c4' }, 'file');
  expect(m.getDeploymentInstance('root.api')).toMatchObject({ element: 'api' });
  for (const id of ['root.absent', 'root.api']) refuse(m, id, { parent: 'same' }, 'id');
  const offset = files['origin.c4'].indexOf('link ./near.html');
  const column = offset - files['origin.c4'].lastIndexOf('\n', offset);
  for (const [target, field] of [
    [{ parent: 'independent' }, 'parent'],
    [{ parent: 'independent', extend: { file: 'other.c4' } }, 'extend.file'],
  ] as const) {
    expect(() => m.moveDeploymentNode('root.worker', target)).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field, related: [{
      project: 'default', file: 'origin.c4', line: 3, column, construct: 'deployment-path',
      range: { offset, end: offset + './near.html'.length, line: 2, column: column - 1 },
    }] }));
    expect(m.serialize()).toEqual(files);
    const clean = LikeC4Mutator.fromFiles({ ...files, 'origin.c4': files['origin.c4'].replace('link ./near.html', '') });
    expect(clean.moveDeploymentNode('root.worker', target).id).toBe('independent.worker');
  }
  expect(m.moveDeploymentNode('root.worker', { parent: 'same' }).id).toBe('same.worker');
  expect(m.serialize()['origin.c4']).toContain('link ./near.html');
});

it('TC-019 rejects a recovered destination body even when it already owns the node', () => {
  const files = { 'm.c4': spec + 'deployment { zone dest { ☃ zone worker } }\n' };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.getDeploymentNode('dest.worker')).toMatchObject({ parentId: 'dest' });
  expect(m.validate()).not.toEqual([]);
  const offset = files['m.c4'].indexOf('zone dest');
  expect(() => m.moveDeploymentNode('dest.worker', { parent: 'dest' })).toThrow(expect.objectContaining({
    field: 'parent', related: [expect.objectContaining({ file: 'm.c4', construct: 'deployment-path', range: expect.objectContaining({ offset }) })],
  }));
  expect(m.serialize()).toEqual(files);
});

it('TC-020 rewrites affected view and relation sites while computing the wildcard against the new hierarchy', async () => {
  const files = {
    'owner.c4': spec + 'model { worker = service }\ndeployment { zone origin { zone worker { -> peer } } zone other zone peer peer -> origin.worker }\n',
    'extra.c4': 'deployment { extend origin.worker { zone contribution } }\n',
    'views.c4': `views { deployment view overview {
  include origin.*, other.*, peer
  exclude origin.worker.contribution
  style origin.worker { color green }
} }
`,
  };
  const file = 'owner.c4';
  const observe = (sources: Record<string, string>, id: string) => expectAuthoredDeploymentRelation(sources, file, `peer -> ${id}`,
    ['peer', { deployment: 'peer' }], [id, { deployment: id }]);
  const before = await observe(files, 'origin.worker');
  expect(before.target.declaration).toEqual({ file, offset: files[file].indexOf('zone worker') });
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.moveDeploymentNode('origin.worker', { parent: 'other' }).id).toBe('other.worker');
  const written = m.serialize();
  expect(written['owner.c4']).toContain('model { worker = service }');
  expect(written['owner.c4']).toContain('-> peer');
  expect(written['extra.c4']).toBe(files['extra.c4'].replace('origin.worker', 'other.worker'));
  expect(written['views.c4']).toBe(files['views.c4'].replaceAll('origin.worker', 'other.worker'));
  const after = await observe(written, 'other.worker');
  expect(after.target.declaration).toEqual({ file, offset: written[file]!.indexOf('zone worker') });
  expect((await computedViews(written)).overview?.nodes).toContain('other.worker');
});

it.each([false, true])('TC-020 preserves a scoped instance leaf or refuses when its full path is shadowed (%s)', async shadowed => {
  const file = 'owner.c4';
  const model = spec + 'model { service app { service leaf } }\n';
  const peer = 'peer = instanceOf app';
  const destination = (body = '') => `zone dest { ${peer}${shadowed ? ` zone origin { ${peer} }` : ''}${body} }`;
  const original = 'peer.leaf -> out';
  const worker = `zone worker { ${original} }`;
  const files = { [file]: model + `deployment { zone origin { ${peer} ${worker} } ${destination()} zone out }\n`
    + 'likec4lib { icons { tech:move-scoped-leaf } }\n' };
  const out = ['out', { deployment: 'out' }] as const;
  const source = { deployment: 'origin.peer', element: 'app.leaf' };
  const before = await expectAuthoredDeploymentRelation(files, file, original, ['peer.leaf', source], out);
  expect(before.source.declaration).toEqual({ file, offset: model.indexOf('service leaf') });
  const m = LikeC4Mutator.fromFiles(files);
  const written = 'origin.peer.leaf -> out';
  const candidate = (statement: string) => ({
    [file]: model + `deployment { zone origin { ${peer} } ${destination(` zone worker { ${statement} }`)} zone out }\n`,
  });
  await expectAuthoredDeploymentRelation(candidate(original), file, original,
    ['peer.leaf', { deployment: 'dest.peer', element: 'app.leaf' }], out);
  if (shadowed) {
    await expectAuthoredDeploymentRelation(candidate(written), file, written,
      ['origin.peer.leaf', { deployment: 'dest.origin.peer', element: 'app.leaf' }], out);
    expect(deploymentMoveRevisions(m)).toHaveLength(1);
    refuse(m, 'origin.worker', { parent: 'dest' }, 'parent', { file, text: 'peer.leaf', construct: 'project-reference' });
  } else {
    expect(m.moveDeploymentNode('origin.worker', { parent: 'dest' })).toEqual({ id: 'dest.worker', changedFiles: [file] });
    const after = await expectAuthoredDeploymentRelation(m.serialize(), file, written, ['origin.peer.leaf', source], out);
    expect(after.source.declaration).toEqual(before.source.declaration);
    expect((await buildLikeC4Model(m.serialize())).errors).toEqual([]);
  }
});

it('TC-021 proves each carried instance against its original provider and rejects missing or replaced providers', async () => {
  const provider = spec + 'model { remote = service { leaf = service } alternate = service }\n';
  const imports = "import { remote, alternate } from 'provider'\n";
  const fromFile = 'app/source.c4';
  const toFile = 'app/destination.c4';
  const marker = (name: string) => `likec4lib { icons { tech:${name} } }\n`;
  const files = {
    'provider/model.c4': provider,
    'other/model.c4': spec + 'model { alternate = service }\n',
    [fromFile]: imports + spec + 'deployment { zone origin { zone worker { instanceOf remote replica = instanceOf alternate } } }\n' + marker('origin-revision'),
    [toFile]: imports + 'deployment { zone dest zone peer origin.worker.remote.leaf -> peer }\n' + marker('target-revision'),
  };
  const projects = ['provider', 'other', 'app'];
  const configs = Object.fromEntries(projects.map(name => [`${name}/likec4.config.json`, JSON.stringify({ name })]));
  const workspace = (sources = files) => LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs });
  const nativeImports = async (sources: Record<string, string>, file: string) => {
    const links = await linkedCatalogueReferences(sources, { projects, importLocations: true, declarationLocations: true });
    for (const name of ['remote', 'alternate']) {
      expect(links).toContainEqual(expect.objectContaining({
        file, role: 'instance-of', text: name,
        importSite: { file, offset: imports.indexOf(name) },
        declaration: { file: 'provider/model.c4', offset: provider.indexOf(`${name} =`) },
      }));
    }
  };
  const observe = async (sources: Record<string, string>, prefix: string, absent: string) => {
    const statement = `${prefix}.remote.leaf -> peer`;
    const relation = await nativeDeploymentRelation(sources, toFile, sources[toFile]!.indexOf(statement), projects);
    expect(relation.text).toBe(statement);
    expect(relation.source).toMatchObject({ text: `${prefix}.remote.leaf`,
      binding: { deployment: `${prefix}.remote`, element: 'remote.leaf' },
      declaration: { file: 'provider/model.c4', offset: provider.indexOf('leaf =') },
    });
    expect(relation.target.binding).toEqual({ deployment: 'peer' });
    // The linked leaf through an imported instance is supported by the linker, and the separate model input exercises its root import.
    const effective = await nativeDeploymentIds({ ...sources, [toFile]: sources[toFile]!.replace(statement, '') }, projects, 'app');
    for (const name of ['remote', 'replica']) {
      expect(effective).toContain(`${prefix}.${name}`);
      expect(effective).not.toContain(`${absent}.${name}`);
    }
  };
  const m = (await workspace()).bind('app');
  await nativeImports(files, fromFile);
  await observe(files, 'origin.worker', 'dest.worker');
  expect(m.listDeploymentInstances().map(x => x.id)).toEqual(expect.arrayContaining(['origin.worker.remote', 'origin.worker.replica']));
  expect(m.moveDeploymentNode('origin.worker', { parent: 'dest' }).id).toBe('dest.worker');
  expect(m.listDeploymentInstances().map(({ id, element }) => ({ id, element }))).toEqual(expect.arrayContaining([
    { id: 'dest.worker.remote', element: '@provider.remote' }, { id: 'dest.worker.replica', element: '@provider.alternate' },
  ]));
  expect(m.getDeploymentInstance('origin.worker.remote')).toBeNull();
  expect(m.getDeploymentInstance('origin.worker.replica')).toBeNull();
  expect(m.serialize()[toFile]).toContain('instanceOf remote replica = instanceOf alternate');
  await nativeImports(m.serialize(), toFile);
  await observe(m.serialize(), 'dest.worker', 'origin.worker');
  expect(m.listDeploymentRelationships()).toContainEqual(expect.objectContaining({ source: { id: 'dest.worker.remote', element: '@provider.remote.leaf' } }));
  for (const replacement of ["import remote from 'provider'\n", "import remote from 'provider'\nimport alternate from 'other'\n"]) {
    const invalid = (await workspace({ ...files, [toFile]: files[toFile].replace(imports, replacement) })).bind('app');
    expect(deploymentMoveRevisions(invalid)).toEqual(expect.arrayContaining([fromFile, toFile].map(file => ({
      file, revision: { version: 0, issuer: expect.any(String) },
    }))));
    refuse(invalid, 'origin.worker', { parent: 'dest' }, 'parent');
  }
});

it('TC-021 refuses carrying an already unresolved instanceOf at its original token', async () => {
  const file = 'owner.c4';
  const sources = { [file]: spec + 'deployment { zone worker { instanceOf missing } zone dest }\nlikec4lib { icons { tech:move-proof } }\n' };
  const offset = sources[file].indexOf('missing');
  const column = offset - sources[file].lastIndexOf('\n', offset);
  expect(await linkedCatalogueReferences(sources)).toContainEqual(expect.objectContaining({ file, offset, role: 'instance-of', target: null }));
  const m = LikeC4Mutator.fromFiles(sources);
  const revision = deploymentMoveRevisions(m);
  expect(revision).toHaveLength(1);
  expect(() => m.moveDeploymentNode('worker', { parent: 'dest' })).toThrow(expect.objectContaining({ field: 'parent', related: [{
    project: 'default', file, line: 2, column, construct: 'project-reference',
    range: { offset, end: offset + 'missing'.length, line: 1, column: column - 1 },
  }] }));
  expect(m.serialize()).toEqual(sources);
  expect(deploymentMoveRevisions(m)).toEqual(revision);
  expect(m.getDeploymentNode('worker')).toBeDefined();
});

it('TC-022 verifies effective presence independently of incoming references', async () => {
  const file = 'owner.c4';
  const files = { [file]: spec + 'deployment { zone worker { zone child } absent bad zone good }\n' };
  const m = LikeC4Mutator.fromFiles(files);
  expect((await buildLikeC4Model(files)).deployments.elements.worker).toBeDefined();
  expect(m.getDeploymentNode('bad')).toBeNull();
  refuse(m, 'worker', { parent: 'bad' }, 'parent', { file, text: 'worker', construct: 'deployment-path' });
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
  const file = 'owner.c4';
  const files = { [file]: source };
  const m = LikeC4Mutator.fromFiles(files);
  const candidate = spec + `model { service api { service leaf } }\n` + (form === 'implicit'
    ? 'deployment { zone a { zone b { instanceOf api } -> a.b.api.leaf } }\n'
    : 'deployment { zone a { zone b { instanceOf api } } a -> a.b.api.leaf }\n');
  const writtenSource = form === 'implicit' ? '' : 'a ';
  const sourceRole = form === 'implicit' ? { deployment: 'a', declaration: 'zone a' } : ['a', { deployment: 'a' }] as const;
  const before = await expectAuthoredDeploymentRelation(files, file, `${writtenSource}-> b.api.leaf`, sourceRole,
    ['b.api.leaf', { deployment: 'b.api', element: 'api.leaf' }]);
  expect(before.target.declaration).toEqual({ file, offset: source.indexOf('service leaf') });
  expect((await buildLikeC4Model(files)).errors).toEqual([]);
  const rejected = await expectAuthoredDeploymentRelation({ [file]: candidate }, file, `${writtenSource}-> a.b.api.leaf`, sourceRole,
    ['a.b.api.leaf', { deployment: 'a.b.api', element: 'api.leaf' }], 'ancestry');
  expect(rejected.target.declaration).toEqual(before.target.declaration);
  refuse(m, 'b', { parent: 'a' }, 'parent', { file, text: `${writtenSource}-> b.api.leaf` });
  expect(m.moveDeploymentNode('b', { parent: 'c' }).id).toBe('c.b');
  expect(m.listDeploymentRelationships()).toContainEqual(expect.objectContaining({
    source: { id: 'a' }, target: { id: 'c.b.api', element: 'api.leaf' },
  }));
  const allowed = await expectAuthoredDeploymentRelation(m.serialize(), file, `${writtenSource}-> b.api.leaf`, sourceRole,
    ['b.api.leaf', { deployment: 'c.b.api', element: 'api.leaf' }]);
  expect(allowed.target.declaration).toEqual(before.target.declaration);
  expect((await buildLikeC4Model(m.serialize())).errors).toEqual([]);
});

it.each(['child', 'missing', 'ghost'])('TC-025 refuses carrying the invalid relationship to %s', async endpoint => {
  const file = 'owner.c4';
  const relation = `-> ${endpoint}`;
  const ghost = endpoint === 'ghost' ? 'absent ghost ' : '';
  const files = { [file]: spec + `deployment { ${ghost}zone worker { zone child ${relation} } zone dest }\nlikec4lib { icons { tech:move-proof } }\n` };
  const m = LikeC4Mutator.fromFiles(files);
  const candidate = { [file]: spec + `deployment { ${ghost}zone dest { zone worker { zone child ${relation} } } }\n` };
  const diagnostic = endpoint === 'child' ? 'ancestry' : endpoint === 'missing' ? 'target-link' : undefined;
  const binding = (id: string) => endpoint === 'child' ? { deployment: `${id}.child` } : endpoint === 'ghost' ? { deployment: 'ghost' } : null;
  const before = await expectAuthoredDeploymentRelation(files, file, relation, { deployment: 'worker', declaration: 'zone worker' },
    [endpoint, binding('worker')], diagnostic);
  const after = await expectAuthoredDeploymentRelation(candidate, file, relation, { deployment: 'dest.worker', declaration: 'zone worker' },
    [endpoint, binding('dest.worker')], diagnostic);
  expect(after.range.offset).not.toBe(before.range.offset);
  const native = await buildLikeC4Model(candidate);
  expect(native.deployments.elements['dest.worker']).toBeDefined();
  if (endpoint === 'ghost') {
    expect(native.deployments.elements.ghost).toBeUndefined();
    expect(native.deployments.relations).toEqual([]);
  }
  refuse(m, 'worker', { parent: 'dest' }, 'parent', { file, text: relation });
});

it.each(['b -> missing', 'missing -> b'])('TC-026 refuses a stationary incomplete relationship %s with one affected end', async relation => {
  const file = 'owner.c4';
  const files = { [file]: spec + `deployment { zone dest zone b ${relation} }\nlikec4lib { icons { tech:move-proof } }\n` };
  const m = LikeC4Mutator.fromFiles(files);
  const missing = ['missing', null] as const;
  const hasSource = relation.startsWith('b');
  const observe = (sources: Record<string, string>, id: string, statement: string) => {
    const bound = [id, { deployment: id }] as const;
    return expectAuthoredDeploymentRelation(sources, file, statement, hasSource ? bound : missing, hasSource ? missing : bound,
      hasSource ? 'target-link' : 'source-link');
  };
  await observe(files, 'b', relation);
  const candidate = { [file]: spec + `deployment { zone dest { zone b } ${relation.replace('b', 'dest.b')} }\n` };
  await observe(candidate, 'dest.b', relation.replace('b', 'dest.b'));
  expect((await buildLikeC4Model(candidate)).deployments.elements['dest.b']).toBeDefined();
  refuse(m, 'b', { parent: 'dest' }, 'parent', { file, text: relation });
});

it('TC-025 refuses a carried ancestry violation when moving to another root block with the same ID', async () => {
  const file = 'owner.c4';
  const body = 'zone worker { zone child -> child }';
  const files = { [file]: spec + `deployment {}\ndeployment { ${body} }\nlikec4lib { icons { tech:move-proof } }\n` };
  const candidate = { [file]: spec + `deployment { ${body} }\ndeployment {}\n` };
  for (const input of [files, candidate]) {
    await expectAuthoredDeploymentRelation(input, file, '-> child', { deployment: 'worker', declaration: 'zone worker' },
      ['child', { deployment: 'worker.child' }], 'ancestry');
  }
  const m = LikeC4Mutator.fromFiles(files);
  refuse(m, 'worker', { parent: null }, 'parent', { file, text: '-> child' });
});

it.each([false, true])('TC-026 refuses activating an old unbound endpoint (the source is already bound: %s)', async sourceBound => {
  const file = 'owner.c4';
  const text = sourceBound ? 'peer -> dest.worker' : 'dest.worker -> missing';
  const files = { [file]: spec + `deployment { zone peer zone worker zone dest ${text} }\nlikec4lib { icons { tech:move-proof } }\n` };
  const candidate = { [file]: spec + `deployment { zone peer zone dest { zone worker } ${text} }\n` };
  const before = await nativeDeploymentRelation(files, file, files[file].indexOf(text));
  expect([before.source.binding, before.target.binding]).toEqual([sourceBound ? { deployment: 'peer' } : null, null]);
  if (sourceBound) {
    await expectAuthoredDeploymentRelation(candidate, file, text,
      ['peer', { deployment: 'peer' }], ['dest.worker', { deployment: 'dest.worker' }]);
    expect((await buildLikeC4Model(candidate)).errors).toEqual([]);
  } else {
    await expectAuthoredDeploymentRelation(candidate, file, text,
      ['dest.worker', { deployment: 'dest.worker' }], ['missing', null], 'target-link');
  }
  const m = LikeC4Mutator.fromFiles(files);
  refuse(m, 'worker', { parent: 'dest' }, 'parent', { file, text });
});

it('TC-026 retains the independent invalid relationship after a different node moves', async () => {
  const m = LikeC4Mutator.fromFiles({ 'owner.c4': spec + `deployment {
  zone worker
  zone b
  b -> missing
  zone dest
}
` });
  const observe = (files: Record<string, string>) => expectAuthoredDeploymentRelation(files, 'owner.c4', 'b -> missing',
    ['b', { deployment: 'b' }], ['missing', null], 'target-link');
  const before = await observe(m.serialize());
  expect(m.moveDeploymentNode('worker', { parent: 'dest' }).id).toBe('dest.worker');
  const written = m.serialize();
  const after = await observe(written);
  expect(after.range.offset).not.toBe(before.range.offset);
  expect((await buildLikeC4Model(written)).deployments.elements['dest.worker']).toBeDefined();
});

it('TC-026 distinguishes a relation at the same numeric offset in another file', async () => {
  const owner = spec + "deployment { zone worker { description 'Long enough for the separate statement' } zone peer zone dest }\n";
  const offset = owner.indexOf('description');
  const text = 'peer -> missing';
  const file = 'refs.c4';
  const files = { 'owner.c4': owner, [file]: ' '.repeat(offset - 'deployment { '.length) + `deployment { ${text} }\n` };
  const observe = (input: Record<string, string>) => expectAuthoredDeploymentRelation(input, file, text,
    ['peer', { deployment: 'peer' }], ['missing', null], 'target-link');
  expect((await observe(files)).range.offset).toBe(offset);
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.moveDeploymentNode('worker', { parent: 'dest' })).toEqual({ id: 'dest.worker', changedFiles: ['owner.c4'] });
  expect(m.serialize()[file]).toBe(files[file]);
  expect((await observe(m.serialize())).range.offset).toBe(offset);
});

it('TC-026 keeps a stationary abbreviated binding with an ambiguous intermediate ID', async () => {
  const file = 'owner.c4';
  const source = spec + `deployment {
  zone worker
  zone b { zone branch { zone leaf } zone branch }
  zone peer
  b.leaf -> peer
  zone dest
}
likec4lib { icons { tech:move-proof } }
`;
  const m = LikeC4Mutator.fromFiles({ [file]: source });
  const observe = async (input: Record<string, string>) => {
    const written = input[file]!;
    const relation = await expectAuthoredDeploymentRelation(input, file, 'b.leaf -> peer',
      ['b.leaf', { deployment: 'b.branch.leaf' }], ['peer', { deployment: 'peer' }]);
    expect(relation.source.declaration).toEqual({ file, offset: written.indexOf('zone leaf') });
    expect(relation.diagnostics).toEqual(expect.arrayContaining([...written.matchAll(/zone branch/g)].map(match => ({
      code: undefined, offset: match.index! + 'zone '.length, end: match.index! + 'zone branch'.length,
    }))));
    return relation;
  };
  const before = await observe(m.serialize());
  expect(m.moveDeploymentNode('worker', { parent: 'dest' })).toEqual({ id: 'dest.worker', changedFiles: [file] });
  const after = await observe(m.serialize());
  expect(after.range.offset).not.toBe(before.range.offset);
  expect(m.getDeploymentNode('dest.worker')).toBeDefined();
  refuse(m, 'b.branch.leaf', { parent: 'dest' }, 'parent');
});
