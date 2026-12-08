import { expect, it } from 'vitest';
import { C4Parser, InvalidWriteError, LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { expectDeploymentDecodeError } from '../helpers/deployment-cli.js';
import { buildLikeC4Model, expectValidLikeC4, linkedCatalogueReferences, nativeLogicalProjects } from '../helpers/likec4-model.js';

const extensionSelector = { source: 'client', target: 'sink', matchKind: 'calls', matchTitle: 'reads' };
const extensionFile = 'extension.c4';
const relationshipSpec = 'specification { element service relationship calls relationship streams }\n';
const inheritedTitleModel = 'app/model.c4';
const inheritedTitleExtension = 'app/extension.c4';
const inheritedTitleProject = [{ root: 'app', config: { name: 'app' } }];
const inheritedTitleSource = `specification {
  element service
  relationship calls { title 'reads' }
}
model {
  a = service
  b = service
  a -[calls]-> b
`;
const inheritedTitleSelector = { source: 'a', target: 'b', position: { file: inheritedTitleModel, line: 8, column: 3 } };

it.each(['create', 'merge'] as const)('E01 dot %s proves applicability to both consented receivers with inherited and authored titles', async mode => {
  const merging = mode === 'merge';
  const baselineHeader = "extend a -[calls]-> b 'reads'";
  const model = inheritedTitleSource + "  a -[calls]-> b 'reads'\n}\n";
  const files = {
    [inheritedTitleModel]: model,
    [inheritedTitleExtension]: merging ? `model { ${baselineHeader} { metadata { old 'existing' } } }\n` : 'model {}\n',
  };
  const before = (await nativeLogicalProjects(files, inheritedTitleProject)).app;
  const receivers = [model.indexOf('a -[calls]-> b\n'), model.indexOf("a -[calls]-> b 'reads'")];
  const nativeSites = (project: typeof before) => project.relations.map(({ file, offset, source, target, title }) =>
    [file, offset, source, target, title]);
  expect(nativeSites(before)).toEqual(receivers.map(offset => [inheritedTitleModel, offset, { model: 'a' }, { model: 'b' }, 'reads']));
  expect(before.relations.map(({ metadata }) => [metadata?.old, metadata?.fresh]))
    .toEqual(receivers.map(() => [merging ? 'existing' : undefined, undefined]));
  expect(before.warnings).toEqual([]);

  const mutator = LikeC4Mutator.fromFiles(files);
  const options = { file: inheritedTitleExtension, kindForm: 'dot', metadata: { fresh: 'dot' } } as const;
  expect(() => mutator.addRelationshipExtend(inheritedTitleSelector, options)).toThrow(expect.objectContaining({ field: 'shared' }));
  expect(mutator.serialize()).toEqual(files);
  expect(mutator.addRelationshipExtend(inheritedTitleSelector, { ...options, shared: true }))
    .toEqual({ changedFiles: [inheritedTitleExtension], merged: merging });
  const staged = mutator.serialize();
  expect(staged[inheritedTitleModel]).toBe(model);
  expect(staged[inheritedTitleExtension]).toContain(merging ? baselineHeader : "extend a .calls b 'reads'");
  const after = (await nativeLogicalProjects(staged, inheritedTitleProject)).app;
  expect(nativeSites(after)).toEqual(nativeSites(before));
  expect(after.relations.map(({ id }) => id)).toEqual(before.relations.map(({ id }) => id));
  expect(after.relations.map(({ metadata }) => [metadata?.old, metadata?.fresh]))
    .toEqual(receivers.map(() => [merging ? 'existing' : undefined, 'dot']));
  expect(after.bindings.map(({ text, declaration }) => [text, declaration])).toEqual([
    ['a', { file: inheritedTitleModel, offset: model.indexOf('a = service') }],
    ['b', { file: inheritedTitleModel, offset: model.indexOf('b = service') }],
  ]);
  expect(after.warnings).toEqual([]);
});

it('E01 refuses dot when only an inherited title matches the builder and keeps the legacy guard', async () => {
  const files = { [inheritedTitleModel]: inheritedTitleSource + '}\n', [inheritedTitleExtension]: 'model {}\n' };
  const warningBlock = "model { extend a .calls b 'reads' { metadata { fresh 'dot' } } }\n";
  const oracle = (await nativeLogicalProjects({ ...files, [inheritedTitleExtension]: warningBlock }, inheritedTitleProject)).app;
  expect(oracle.relations).toHaveLength(1);
  expect(oracle.relations[0]?.metadata?.fresh).toBe('dot');
  expect(oracle.warnings).toEqual([{ file: inheritedTitleExtension, offset: warningBlock.indexOf('extend') }]);
  const mutator = LikeC4Mutator.fromFiles(files);
  for (const kindForm of ['dot', 'bracket', undefined] as const) {
    expect(() => mutator.addRelationshipExtend(inheritedTitleSelector, {
      file: inheritedTitleExtension, kindForm, metadata: { fresh: 'dot' },
    })).toThrow(expect.objectContaining({ field: 'source' }));
    expect(mutator.serialize()).toEqual(files);
  }
});

it.each([
  { kindForm: 'dot', connector: '.calls' },
  { kindForm: 'bracket', connector: '-[calls]->' },
  { kindForm: undefined, connector: '-[calls]->' },
] as const)('E01 creates a relationship extension with $kindForm spelling', async ({ kindForm, connector }) => {
  const mutator = LikeC4Mutator.fromFiles({
    'model.c4': relationshipSpec + `model {
  client = service
  sink = service
  client -[calls]-> sink 'reads'
  client -[streams]-> sink 'reads'
  client -[calls]-> sink 'writes'
}`,
    [extensionFile]: 'model { }\n',
  });
  expect(mutator.addRelationshipExtend(extensionSelector, { file: extensionFile, kindForm, metadata: { slo: 'fresh' } }))
    .toEqual({ changedFiles: [extensionFile], merged: false });
  const files = mutator.serialize();
  expect(files[extensionFile]).toContain(`extend client ${connector} sink 'reads'`);
  const native = await buildLikeC4Model(files);
  expect(native.diagnostics).toEqual([]);
  expect(native.relations.map(({ kind, title, metadata }) => [kind, title, metadata?.slo])).toEqual([
    ['calls', 'reads', 'fresh'], ['streams', 'reads', undefined], ['calls', 'writes', undefined],
  ]);
});

const scopedFile = 'app/destination.c4';
const sharedFile = 'shared/health.c4';
const guestFile = 'guest/base.c4';
const appConfig = { name: 'app', include: { paths: ['../shared'] } };
const guestConfig = { name: 'guest', include: { paths: ['../shared'] } };
const scopedConfigs = {
  'app/likec4.config.json': JSON.stringify(appConfig),
  'guest/likec4.config.json': JSON.stringify(guestConfig),
};
const scopedProjects = [{ root: 'app', config: appConfig }, { root: 'guest', config: guestConfig }];
const sharedHealth = relationshipSpec + `model {
  monitor = service
  registry = service
  monitor -[calls]-> registry 'health'
  extend monitor -[calls]-> registry 'health' { metadata { owner 'ops' } }
}\n`;

it.each(['imported', 'early child', 'recovered kind'] as const)('E01 applies a directed dot extension to the native %s receiver', async scope => {
  const owner = 'app/z-owner.c4';
  const earlier = 'app/a-child.c4';
  const destination = 'app/extension.c4';
  const provider = 'provider/model.c4';
  const damaged = 'app/damaged.c4';
  const imported = scope === 'imported';
  const target = imported ? 'remote.child' : 'parent.child';
  const statement = `client -[calls]-> ${target} 'reads'`;
  const directive = imported ? "import remote from 'provider'\n" : '';
  const files = {
    [owner]: directive + relationshipSpec + `model { client = service ${imported ? '' : 'parent = service '}${statement} }\n`,
    [destination]: directive + 'model {}\n',
    ...(imported ? { [provider]: 'specification { element service }\nmodel { remote = service { child = service } }\n' }
      : { [earlier]: 'model { extend parent { child = service } }\n' }),
    ...(scope === 'recovered kind' && { [damaged]: 'model { unrelated =\n}\n' }),
  };
  if (scope === 'recovered kind') {
    const parsed = new C4Parser().parse(files[damaged]!);
    expect(parsed.errors.length).toBeGreaterThan(0);
    const element = parsed.ast.models[0]?.elements[0];
    expect(element).toMatchObject({ name: 'unrelated' });
    expect(element.kind).toBeUndefined();
  }
  const projects = (imported ? ['app', 'provider'] : ['app']).map(name => ({ root: name, config: { name } }));
  const configs = Object.fromEntries(projects.map(({ root, config }) => [`${root}/likec4.config.json`, JSON.stringify(config)]));
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const before = (await nativeLogicalProjects(files, projects)).app;
  expect(before.relations).toMatchObject([{ file: owner, offset: files[owner].indexOf(statement), title: 'reads' }]);
  expect(app.addRelationshipExtend({ ...extensionSelector, target: imported ? '@provider.remote.child' : target }, {
    file: destination, kindForm: 'dot', metadata: { proof: scope },
  })).toEqual({ changedFiles: [destination], merged: false });
  const edited = app.serialize();
  if (scope === 'recovered kind') expect(edited[damaged]).toBe(files[damaged]);
  expect(edited[destination]).toContain(`extend client .calls ${target} 'reads'`);
  const after = (await nativeLogicalProjects(edited, projects)).app;
  expect(after.relations).toEqual(before.relations.map(relation => ({ ...relation, metadata: { proof: scope } })));
  const sourceFile = imported ? provider : earlier;
  expect(after.bindings.map(({ text, declaration }) => [text, declaration])).toEqual([
    ['client', { file: owner, offset: files[owner].indexOf('client = service') }],
    [target, { file: sourceFile, offset: files[sourceFile]!.indexOf('child = service') }],
  ]);
  expect(after.warnings).toEqual([]);
});

it.each(['create', 'merge'] as const)('E02 proves the physical scope and native receivers on dot %s', async mode => {
  const existingHeader = "extend client -[calls]-> worker 'reads'";
  const neighbor = "extend monitor -[calls]-> registry 'health' { metadata { untouched 'neighbor' } }";
  const files = {
    [scopedFile]: `model {
  client = service
  east = service { worker = service }
  client -[calls]-> worker 'reads'
}
model {
  west = service { worker = service }
  client -[calls]-> worker 'reads'
  ${existingHeader} { metadata { old 'value' } }
  ${neighbor}
}\n`,
    [sharedFile]: sharedHealth,
    [guestFile]: "model { backup = service }\n",
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: scopedConfigs });
  expect([...workspace.select('app').files].sort()).toEqual([scopedFile, sharedFile]);
  expect(workspace.select('app').editableFiles).toEqual([scopedFile]);
  expect([...workspace.select('guest').files].sort()).toEqual([guestFile, sharedFile]);
  expect(workspace.select('guest').editableFiles).toEqual([guestFile]);
  const mutator = workspace.bind('app');
  const before = await nativeLogicalProjects(files, scopedProjects);
  expect(before.app.files).toEqual([scopedFile, sharedFile]);
  expect(before.guest.files).toEqual([guestFile, sharedFile]);
  const workerBindings = before.app.bindings.filter(ref => ref.file === scopedFile && ref.text === 'worker');
  expect(workerBindings.map(({ declaration }) => declaration)).toEqual([
    { file: scopedFile, offset: files[scopedFile].lastIndexOf('worker = service') },
  ]);
  const nativeMap = (model: typeof before.app) => model.relations.map(({ file, offset, target, metadata }) =>
    [file, offset, 'model' in target ? target.model : undefined, metadata?.old, metadata?.fresh, metadata?.owner]);
  expect(nativeMap(before.app).filter(([file]) => file === scopedFile)).toEqual([
    [scopedFile, files[scopedFile].indexOf("client -[calls]-> worker 'reads'"), 'east.worker', undefined, undefined, undefined],
    [scopedFile, files[scopedFile].lastIndexOf("client -[calls]-> worker 'reads'", files[scopedFile].indexOf(existingHeader) - 1),
      'west.worker', 'value', undefined, undefined],
  ]);
  expect(before.app.warnings).toEqual([]);
  expect(before.guest.relations.map(({ metadata }) => metadata?.owner)).toEqual(['ops']);
  const target = mode === 'create' ? 'east.worker' : 'west.worker';
  expect(mutator.addRelationshipExtend({ ...extensionSelector, target }, {
    file: scopedFile, kindForm: 'dot', metadata: { fresh: 'extension' },
  })).toEqual({ changedFiles: [scopedFile], merged: mode === 'merge' });
  const edited = mutator.serialize();
  expect(edited[scopedFile]).toContain(mode === 'merge' ? existingHeader : "extend client .calls east.worker 'reads'");
  expect(edited[scopedFile]).toContain(neighbor);
  expect(edited[sharedFile]).toBe(files[sharedFile]);
  const after = await nativeLogicalProjects({ ...files, ...edited }, scopedProjects);
  expect(after.app.warnings).toEqual([]);
  expect(after.guest).toEqual(before.guest);
  expect(nativeMap(after.app).filter(([file]) => file !== scopedFile))
    .toEqual(nativeMap(before.app).filter(([file]) => file !== scopedFile));
  const stagedRelations = [...edited[scopedFile]!.matchAll(/^  client -\[calls\]-> worker 'reads'$/gm)];
  expect(stagedRelations).toHaveLength(2);
  const [east, west] = stagedRelations.map(line => line.index + 2);
  expect(nativeMap(after.app).filter(([file]) => file === scopedFile)).toEqual([
    [scopedFile, east, 'east.worker', undefined, mode === 'create' ? 'extension' : undefined, undefined],
    [scopedFile, west, 'west.worker', 'value', mode === 'merge' ? 'extension' : undefined, undefined],
  ]);
  const physical = after.app.bindings.filter(ref => ref.file === scopedFile && /(?:^|\.)worker$/.test(ref.text));
  expect(physical.map(ref => ref.declaration?.offset)).toEqual(mode === 'merge'
    ? [edited[scopedFile]!.lastIndexOf('worker = service')]
    : [edited[scopedFile]!.indexOf('worker = service'), edited[scopedFile]!.lastIndexOf('worker = service')]);
});

it.each([false, true])('E03 rejects dot when an authored receiver is absent from the native builder (merge=%s)', async merge => {
  const owner = 'app/base.c4';
  const target = merge ? 'parent.sink' : 'sink';
  const files = {
    [owner]: `model {
  client = service
  ${merge ? 'parent = unknown { sink = service }' : 'sink = unknown'}
  client -[calls]-> ${target} 'reads'
}\n`,
    [scopedFile]: merge ? `model { extend client -[calls]-> ${target} 'reads' { metadata { old 'value' } } }\n` : 'model {}\n',
    [sharedFile]: sharedHealth,
    [guestFile]: "model { backup = service }\n",
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: scopedConfigs });
  const mutator = workspace.bind('app');
  expect(workspace.select('app').files).toContain(sharedFile);
  expect(workspace.select('app').editableFiles).not.toContain(sharedFile);
  const before = mutator.serialize();
  const nativeBefore = await nativeLogicalProjects(files, scopedProjects);
  const filter = { sourceFqn: 'client', targetFqn: target };
  const authored = mutator.getRelationships(filter);
  expect(authored).toHaveLength(1);
  expect(authored[0]?.extendedBy ?? []).toHaveLength(merge ? 1 : 0);
  expect(nativeBefore.app.relations.map(({ title }) => title)).toEqual(['health']);
  expect(nativeBefore.app.warnings).toEqual([]);
  const links = await linkedCatalogueReferences(files, { configuredProjects: scopedProjects, declarationLocations: true });
  expect(links.filter(ref => ref.file === owner && ref.role === 'relationship-endpoint').map(({ text, declaration }) => [text, declaration])).toEqual([
    ['client', { file: owner, offset: files[owner].indexOf('client = service') }],
    [target, { file: owner, offset: files[owner].indexOf(merge ? 'sink = service' : 'sink = unknown') }],
  ]);
  expect(() => mutator.addRelationshipExtend({ ...extensionSelector, target }, { file: scopedFile, kindForm: 'dot', metadata: { new: 'value' } }))
    .toThrow(expect.objectContaining({ name: InvalidWriteError.name, field: 'source', ...(merge && {
      related: [expect.objectContaining({ file: scopedFile, line: 1, column: 9, construct: 'extend-block' })],
    }) }));
  expect(mutator.serialize()).toEqual(before);
  expect(mutator.getRelationships(filter)).toEqual(authored);
  expect(await nativeLogicalProjects({ ...files, ...mutator.serialize() }, scopedProjects)).toEqual(nativeBefore);
});

it.each(['unrecovered receiver', 'damaged destination'] as const)('E03 refuses a dot extension with a %s', async scenario => {
  const owner = 'app/base.c4';
  const damaged = scenario === 'damaged destination' ? scopedFile : 'app/damaged.c4';
  const files = {
    [owner]: relationshipSpec + "model { client = service sink = service client -[calls]-> sink 'reads' }\n",
    [scopedFile]: 'model {}\n',
    [damaged]: scenario === 'damaged destination' ? 'model {}\nviews {\n' : "model {}\nclient -[calls]-> sink 'reads'\n",
  };
  const projects = [{ root: 'app', config: { name: 'app' } }];
  expect(new C4Parser().parse(files[damaged]).errors.length).toBeGreaterThan(0);
  const native = await nativeLogicalProjects(files, projects);
  expect(native.app.relations.map(r => [r.file, r.title])).toEqual([[owner, 'reads']]);
  const configs = { 'app/likec4.config.json': '{name:"app"}' };
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const before = m.getRelationships();
  expect(before).toMatchObject([{ sourceFqn: 'client', targetFqn: 'sink' }]);
  expect(() => m.addRelationshipExtend(extensionSelector, { file: scopedFile, kindForm: 'dot', metadata: { proof: 'new' } }))
    .toThrow(expect.objectContaining({ name: InvalidWriteError.name, field: 'source' }));
  expect(m.serialize()).toEqual(files);
  expect(m.getRelationships()).toEqual(before);
});

it.each([
  { connector: '-[calls]->', form: 'unknown' },
  { connector: '->', form: 'dot' },
  { connector: '-[unknown]->', form: 'dot' },
  { connector: '-[calls]<->', form: 'dot' },
] as const)('E03 rejects $form for $connector when merging could otherwise apply', ({ connector, form }) => {
  const files = { [extensionFile]: relationshipSpec + `model {
    client = service
    sink = service
    client ${connector} sink 'reads'
    extend client ${connector} sink 'reads' { metadata { old 'value' } }
  }` };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(() => mutator.addRelationshipExtend({ source: 'client', target: 'sink' }, {
    file: extensionFile, kindForm: form as 'dot', metadata: { new: 'value' },
  })).toThrow(expect.objectContaining({ field: 'kindForm' }));
  expect(mutator.serialize()).toEqual(files);
  if (form === 'unknown') {
    expectDeploymentDecodeError({ op: 'addRelationshipExtend', ...extensionSelector, file: extensionFile, kindForm: form,
      metadata: { new: 'value' } }, 'kindForm');
  }
});

it('E03 refuses a competing unresolved destination extension with its exact source site', () => {
  const files = {
    'model.c4': relationshipSpec + "model { client = service east = service { sink = service } client -[calls]-> east.sink 'reads' }\n",
    [extensionFile]: "model { west = service { sink = service } }\nmodel { elsewhere = service { sink = service } }\nmodel {\n  extend client -[calls]-> sink 'reads' { metadata { old 'value' } }\n}\n",
  };
  const mutator = LikeC4Mutator.fromFiles(files);
  const before = mutator.getRelationships();
  expect(() => mutator.addRelationshipExtend({ ...extensionSelector, target: 'east.sink' }, {
    file: extensionFile, kindForm: 'dot', metadata: { fresh: 'value' },
  })).toThrow(expect.objectContaining({ name: InvalidWriteError.name, field: 'source',
    related: [{ file: extensionFile, line: 4, column: 3, construct: 'extend-block' }],
  }));
  expect(mutator.serialize()).toEqual(files);
  expect(mutator.getRelationships()).toEqual(before);
});

it.each(['dot missing target', 'bound missing source', 'flat unresolved'] as const)('E03 keeps the endpoint contract for %s', async mode => {
  const owner = 'app/owner.c4';
  const destination = 'app/extension.c4';
  const sourceMissing = mode === 'bound missing source';
  const source = sourceMissing ? 'missing' : 'client';
  const target = sourceMissing ? 'sink' : 'missing';
  const files = { [owner]: relationshipSpec + `model { ${sourceMissing ? 'sink' : 'client'} = service ${source} -[calls]-> ${target} 'reads' }\n`,
    [destination]: 'model {}\n' };
  const mutator = mode === 'flat unresolved' ? LikeC4Mutator.fromFiles(files)
    : (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: { 'app/likec4.config.json': '{name:"app"}' } })).bind('app');
  const add = () => mutator.addRelationshipExtend({ source, target }, {
    file: destination, kindForm: mode === 'dot missing target' ? 'dot' : 'bracket', metadata: { old: 'authored' },
  });
  if (mode === 'flat unresolved') {
    expect(add()).toEqual({ changedFiles: [destination], merged: false });
    expect(mutator.serialize()[destination]).toContain(`extend ${source} -[calls]-> ${target} 'reads'`);
    expect(mutator.serialize()[owner]).toBe(files[owner]);
  } else {
    expect(add).toThrow(expect.objectContaining({ name: InvalidWriteError.name, field: 'source' }));
    expect(mutator.serialize()).toEqual(files);
  }
});

it('E03 keeps shared consent and metadata conflict checks on dot merge', async () => {
  const first = 'model.c4';
  const files = {
    [first]: relationshipSpec + `model {
  client = service
  sink = service
  client -[calls]-> sink 'reads' { metadata { sla '99' } }
  client .calls sink 'reads'
}`,
    [extensionFile]: "model { extend client -[calls]-> sink 'reads' { metadata { old 'value' } } }\n",
  };
  const mutator = LikeC4Mutator.fromFiles(files);
  const selector = { ...extensionSelector, position: { file: first, line: 5, column: 3 } };
  const opts = { file: extensionFile, kindForm: 'dot' } as const;
  expect(() => mutator.addRelationshipExtend(selector, { ...opts, metadata: { new: 'value' } }))
    .toThrow(expect.objectContaining({ field: 'shared' }));
  expect(() => mutator.addRelationshipExtend(selector, { ...opts, shared: true, metadata: { sla: '100' } }))
    .toThrow(expect.objectContaining({ field: 'metadata.sla' }));
  expect(mutator.serialize()).toEqual(files);
  expect(mutator.addRelationshipExtend(selector, { ...opts, shared: true, metadata: { new: 'value' } }))
    .toEqual({ changedFiles: [extensionFile], merged: true });
  const native = await buildLikeC4Model(mutator.serialize());
  expect(native.diagnostics).toEqual([]);
  expect(native.relations.map(({ metadata }) => [metadata?.sla, metadata?.new])).toEqual([['99', 'value'], [undefined, 'value']]);
});

it('E03 refuses a same-spelled endpoint in a different provider', async () => {
  const original = 'app/base.c4';
  const alpha = 'alpha/base.c4';
  const beta = 'beta/base.c4';
  const files = {
    [original]: "import sink from 'alpha'\n" + relationshipSpec + "model { client = service client -[calls]-> sink 'reads' }\n",
    [scopedFile]: "import sink from 'beta'\nmodel { extend client -[calls]-> sink 'reads' { metadata { old 'value' } } }\n",
    [alpha]: 'specification { element service }\nmodel { sink = service }\n',
    [beta]: 'specification { element service }\nmodel { sink = service }\n',
  };
  const configs = {
    'app/likec4.config.json': '{name:"app"}',
    'alpha/likec4.config.json': '{name:"alpha"}',
    'beta/likec4.config.json': '{name:"beta"}',
  };
  const configuredProjects = ['app', 'alpha', 'beta'].map(name => ({ root: name, config: { name } }));
  const mutator = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const before = mutator.serialize();
  const bindings = await linkedCatalogueReferences(files, { configuredProjects, declarationLocations: true });
  expect(bindings.filter(ref => ref.text === 'sink' && /relationship-endpoint/.test(ref.role)).map(ref => ref.declaration?.file))
    .toEqual([alpha, beta]);
  expect(() => mutator.addRelationshipExtend({ ...extensionSelector, target: '@alpha.sink' }, {
    file: scopedFile, kindForm: 'dot', metadata: { added: 'fresh' },
  })).toThrow(expect.objectContaining({ field: 'source' }));
  expect(mutator.serialize()).toEqual(before);
});

it('binds an implicit relationship through the selected extension file import', async () => {
  const owner = 'app/owner.c4';
  const selected = 'app/selected.c4';
  const invisible = 'app/invisible.c4';
  const wrong = 'app/wrong.c4';
  const alpha = 'alpha/model.c4';
  const beta = 'beta/model.c4';
  const block = 'model {\n  extend client {\n  }\n}\n';
  const files = {
    [owner]: "import remote from 'beta'\nspecification { element service }\nmodel { client = service }\n",
    [selected]: "import remote from 'alpha'\n" + block,
    [wrong]: "import remote from 'beta'\n" + block,
    [invisible]: block,
    [alpha]: 'specification { element service }\nmodel { remote = service { leaf = service } }\n',
    [beta]: "specification { element service }\nmodel { remote = service 'Beta' { leaf = service } }\n",
  };
  const configs = {
    'app/likec4.config.json': '{name:"app"}',
    'alpha/likec4.config.json': '{name:"alpha"}',
    'beta/likec4.config.json': '{name:"beta"}',
  };
  const configuredProjects = [
    { root: 'app', config: { name: 'app' }, members: [owner, selected, invisible, wrong] },
    { root: 'alpha', config: { name: 'alpha' }, members: [alpha] },
    { root: 'beta', config: { name: 'beta' }, members: [beta] },
  ];
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const target = '@alpha.remote.leaf';
  const before = app.serialize();
  for (const file of [wrong, invisible]) {
    expect(() => app.addRelationship('client', target, 'Selected request', { extend: { file } }))
      .toThrow(expect.objectContaining({ field: 'target' }));
    expect(app.serialize()).toEqual(before);
  }
  app.addRelationship('client', target, 'Selected request', { extend: { file: selected }, placement: 'nested' });
  const after = app.serialize();
  expect(after).toEqual({ ...before, [selected]: "import remote from 'alpha'\nmodel {\n  extend client {\n    -> remote.leaf 'Selected request'\n  }\n}\n" });
  expect(app.getRelationships({ sourceFqn: 'client', targetFqn: target })).toMatchObject([{ title: 'Selected request' }]);
  const linked = await linkedCatalogueReferences(after, { configuredProjects, declarationLocations: true });
  expect(linked.find(ref => ref.file === selected && ref.text === 'remote.leaf')).toMatchObject({ declaration: { file: alpha } });
});

it('I05 round-trips a canonical endpoint without selecting the other provider', async () => {
  const a = 'app/a.c4';
  const b = 'app/b.c4';
  const plain = 'app/plain.c4';
  const alpha = 'alpha/model.c4';
  const beta = 'beta/model.c4';
  const files = {
    [a]: `import remote from 'alpha'
specification { element service }
model {
  client = service { sink = service }
  sink = service
  east = service { worker = service }
}
model { west = service { worker = service } }
`,
    [b]: `import remote from 'beta'
model {
  betaClient = service
  client -> remote.leaf 'Other provider'
}
`,
    [plain]: 'model {}\n',
    [alpha]: 'specification { element service }\nmodel { remote = service { leaf = service } }\n',
    [beta]: "specification { element service }\nmodel { remote = service 'Beta' { leaf = service } }\n",
  };
  const configs = {
    'app/likec4.config.json': '{name:"app"}',
    'alpha/likec4.config.json': '{name:"alpha"}',
    'beta/likec4.config.json': '{name:"beta"}',
  };
  const configuredProjects = [
    { root: 'app', config: { name: 'app' }, members: [a, b, plain] },
    { root: 'alpha', config: { name: 'alpha' }, members: [alpha] },
    { root: 'beta', config: { name: 'beta' }, members: [beta] },
  ];
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const valid = () => expectValidLikeC4(app.serialize(), { configuredProjects });
  const imported = '@alpha.remote.leaf';
  app.addRelationship('client', imported, 'Request', { file: a });
  await valid();
  const [created] = app.getRelationships({ sourceFqn: 'client', targetFqn: imported });
  expect(created).toMatchObject({ sourceFqn: 'client', targetFqn: imported, title: 'Request' });
  expect(app.serialize()[a]).toContain("client -> remote.leaf 'Request'");
  const linked = await linkedCatalogueReferences(app.serialize(), { configuredProjects, declarationLocations: true });
  expect(linked.filter(ref => ref.text === 'remote.leaf').map(({ file, declaration, target }) => [file, declaration?.file, target]))
    .toEqual([[a, alpha, { model: 'remote.leaf' }], [b, beta, { model: 'remote.leaf' }]]);

  const selector = { source: created!.sourceFqn, target: created!.targetFqn };
  expect(app.updateRelationship(selector, { label: 'Updated' })).toEqual({ changedFiles: [a] });
  await valid();
  expect(app.getRelationships({ targetFqn: imported })[0]?.title).toBe('Updated');
  app.removeRelationship(selector);
  await valid();
  expect(app.getRelationships({ targetFqn: imported })).toEqual([]);
  expect(app.getRelationships({ targetFqn: '@beta.remote.leaf' })[0]?.title).toBe('Other provider');
  expect(app.serialize()[b]).toBe(files[b]);
  const afterRemoval = app.serialize();
  expect(() => app.removeRelationship(selector)).toThrow();
  expect(app.serialize()).toEqual(afterRemoval);

  // The pinned language server warns when the source is imported and the target is local.
  app.addRelationship('remote.leaf', 'client', 'Reply', { file: a });
  await valid();
  expect(app.getRelationships({ sourceFqn: imported }).map(({ targetFqn }) => targetFqn)).toEqual(['client']);
  app.addRelationship('client', imported, 'Nested request', { placement: 'nested' });
  await valid();
  expect(app.serialize()[a]).toContain("-> remote.leaf 'Nested request'");
  app.addRelationship('betaClient', '@beta.remote.leaf', 'Nested in the other file', { placement: 'nested' });
  expect(app.serialize()[b]).toContain("-> remote.leaf 'Nested in the other file'");
  expect(app.getRelationships({ sourceFqn: 'betaClient' })).toMatchObject([{ targetFqn: '@beta.remote.leaf' }]);

  app.addRelationship('worker', 'sink', 'First model source', { file: a });
  app.addRelationship('client', 'worker', 'First model target', { file: a });
  app.addRelationship('client', 'sink', 'Model root target', { file: a });
  expect(app.getRelationships({ sourceFqn: 'east.worker', targetFqn: 'sink' })).toMatchObject([{ title: 'First model source' }]);
  expect(app.getRelationships({ sourceFqn: 'client', targetFqn: 'east.worker' })).toMatchObject([{ title: 'First model target' }]);
  expect(app.getRelationships({ sourceFqn: 'client', targetFqn: 'sink' })).toMatchObject([{ title: 'Model root target' }]);
  await valid();
  const scoped = await linkedCatalogueReferences(app.serialize(), { configuredProjects, declarationLocations: true });
  expect(scoped.filter(ref => ref.file === a && ref.role === 'relationship-endpoint' && ref.text === 'worker').map(ref => ref.target))
    .toEqual([{ model: 'east.worker' }, { model: 'east.worker' }]);
  const nestedTargetOffset = app.serialize()[b]!.indexOf("remote.leaf 'Nested in the other file'");
  expect(scoped.find(ref => ref.file === b && ref.offset === nestedTargetOffset)).toMatchObject({
    text: 'remote.leaf',
    target: { model: 'remote.leaf' },
    declaration: { file: beta },
  });

  const saved = app.serialize();
  for (const [field, source, target] of [
    ['source', { fqn: 'client' }, imported],
    ['target', 'client', 42],
  ] as const) {
    expect(() => app.addRelationship(source as unknown as string, target as unknown as string, undefined, { file: a }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
    expect(app.serialize()).toEqual(saved);
  }
  expect(() => app.addRelationship('client', imported, 'Invisible', { file: plain }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'target' }));
  expect(() => app.addRelationship('betaClient', imported, 'Invisible at the nested source', { placement: 'nested' }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'target' }));
  expect(() => app.addRelationship(imported, 'client', 'Foreign body', { placement: 'nested' }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'source' }));
  expect(app.serialize()).toEqual(saved);

  const bidirectional = {
    ...files,
    [b]: "import remote from 'beta'\nmodel { group.client -> remote.leaf 'Other provider' }\n",
    [a]: `import remote from 'alpha'
specification { element service }
model {
  group = service { client = service }
  client <-> remote.leaf 'Bidirectional request'
}
`,
  };
  const mixed = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: bidirectional, configs })).bind('app');
  const reversed = { source: imported, target: 'client', bidirectional: true };
  expect(mixed.updateRelationship(reversed, { label: 'Updated bidirectional request' })).toEqual({ changedFiles: [a] });
  expect(mixed.getRelationships({ sourceFqn: 'group.client', targetFqn: imported })[0]?.title).toBe('Updated bidirectional request');
  const afterUpdate = mixed.serialize();
  expect(afterUpdate[b]).toBe(bidirectional[b]);
  expect(() => mixed.removeRelationship({ ...reversed, source: '@beta.remote.leaf' })).toThrow();
  expect(mixed.serialize()).toEqual(afterUpdate);
  await expectValidLikeC4(afterUpdate, { configuredProjects });
});

it('W2 creates and merges an extension using the imported endpoint in the destination file', async () => {
  const main = 'app/main.c4';
  const extension = 'app/extensions.c4';
  const plain = 'app/plain.c4';
  const alternate = 'app/alternate.c4';
  const shadow = 'app/shadow.c4';
  const provider = 'provider/model.c4';
  const other = 'other/model.c4';
  const multiline = 'First line\nSecond line';
  const files = {
    [main]: `import remote from 'provider'
specification {
  element service
  tag observed
}
model {
  client = service
  observer = service
  worker = service
  work = service { localTarget = service }
  client -> remote.api 'Request'
  remote.api -> client 'Reply'
  observer -> remote.api
  worker -> remote.api 'First line\\nSecond line'
  client -> work.localTarget 'Internal'
}
`,
    [extension]: "import remote from 'provider'\n",
    [plain]: 'model {}\n',
    [alternate]: "import remote from 'other'\nmodel {}\n",
    [shadow]: 'model { first = service { work = service { localTarget = service } } }\n'
      + 'model { second = service { work = service { localTarget = service } } }\n',
    [provider]: 'specification { element service }\nmodel { remote = service { api = service } }\n',
    [other]: 'specification { element service }\nmodel { remote = service { api = service } }\n',
  };
  const configs = {
    'app/likec4.config.json': '{name:"app"}',
    'provider/likec4.config.json': '{name:"provider"}',
    'other/likec4.config.json': '{name:"other"}',
  };
  const configuredProjects = [
    { root: 'app', config: { name: 'app' }, members: [main, extension, plain, alternate, shadow] },
    { root: 'provider', config: { name: 'provider' }, members: [provider] },
    { root: 'other', config: { name: 'other' }, members: [other] },
  ];
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const valid = () => expectValidLikeC4(app.serialize(), { configuredProjects });
  const remote = '@provider.remote.api';
  const request = { source: 'client', target: remote };

  expect(() => app.addRelationshipExtend(request, { file: plain, tags: ['observed'] }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'target' }));
  expect(() => app.addRelationshipExtend({ source: remote, target: 'client' }, { file: plain, tags: ['observed'] }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'source' }));
  expect(() => app.addRelationshipExtend(request, { file: alternate, tags: ['observed'] }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'target' }));
  expect(() => app.addRelationshipExtend({ source: 'client', target: 'work.localTarget' }, { file: shadow, tags: ['observed'] }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'target' }));
  expect(app.serialize()).toEqual(files);

  expect(app.addRelationshipExtend(request, { file: extension, tags: ['observed'] })).toEqual({ changedFiles: [extension], merged: false });
  await valid();
  expect(app.serialize()[extension]).toContain("extend client -> remote.api 'Request'");
  const links = await linkedCatalogueReferences(app.serialize(), { configuredProjects, declarationLocations: true });
  expect(links.filter(link => link.file === extension && link.role === 'extend-relationship-endpoint')).toMatchObject([
    { text: 'client', target: { model: 'client' }, declaration: { file: main } },
    { text: 'remote.api', target: { model: 'remote.api' }, declaration: { file: provider } },
  ]);

  expect(app.addRelationshipExtend(request, { file: extension, metadata: { tier: 'observed' } })).toEqual({ changedFiles: [extension], merged: true });
  await valid();
  expect(app.getRelationships({ sourceFqn: 'client', targetFqn: remote })[0]).toMatchObject({
    extendedBy: [{ file: extension, tags: ['observed'], metadata: { tier: 'observed' } }],
  });

  app.updateRelationship(request, { label: 'Renamed' });
  await valid();
  expect(app.serialize()[extension]).toContain("extend client -> remote.api 'Renamed'");
  expect(app.getRelationships({ sourceFqn: 'client', targetFqn: remote })[0]).toMatchObject({
    title: 'Renamed', tags: ['observed'], metadata: { tier: 'observed' }, extendedBy: [{ file: extension }],
  });
  expect(app.getRelationships({ sourceFqn: remote })[0]?.extendedBy).toEqual([]);

  expect(app.addRelationshipExtend({ source: 'observer', target: remote }, { file: extension, tags: ['observed'] }))
    .toEqual({ changedFiles: [extension], merged: false });
  expect(app.addRelationshipExtend({ source: 'worker', target: remote, matchTitle: multiline }, { file: extension, tags: ['observed'] }))
    .toEqual({ changedFiles: [extension], merged: false });
  expect(app.serialize()[extension]).toContain('extend observer -> remote.api {');
  expect(app.getRelationships({ sourceFqn: 'observer', targetFqn: remote })).toMatchObject([{ tags: ['observed'] }]);
  expect(app.getRelationships({ sourceFqn: 'worker', targetFqn: remote })).toMatchObject([{
    title: multiline, tags: ['observed'], extendedBy: [{ file: extension }],
  }]);
  await valid();

  const recovered = 'app/unbound.c4';
  const unboundFiles = {
    ...files,
    [recovered]: "model { shell = service { work = service }\n  client -> work.localTarget 'Unbound'\n}\n",
  };
  const unbound = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: unboundFiles, configs })).bind('app');
  const unboundSelector = { source: 'client', target: 'work.localTarget', matchTitle: 'Unbound' };
  expect(() => unbound.addRelationshipExtend(unboundSelector, { file: plain, tags: ['observed'] }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'target' }));
  expect(unbound.serialize()).toEqual(unboundFiles);

  const duplicate = 'app/duplicate.c4';
  const duplicateFiles = { ...files, [duplicate]: 'model { client = service }\n' };
  const ambiguous = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: duplicateFiles, configs })).bind('app');
  expect(ambiguous.addRelationshipExtend(request, { file: main, tags: ['observed'] }))
    .toEqual({ changedFiles: [main], merged: false });
  expect(ambiguous.getRelationships({ sourceFqn: 'client', targetFqn: remote })).toMatchObject([{
    title: 'Request', extendedBy: [{ file: main, tags: ['observed'] }],
  }]);
  const duplicateScope = configuredProjects.map(project => project.root === 'app'
    ? { ...project, members: [...project.members, duplicate] }
    : project);
  const duplicateLinks = await linkedCatalogueReferences(ambiguous.serialize(), {
    configuredProjects: duplicateScope,
    declarationLocations: true,
  });
  expect(duplicateLinks.find(ref => ref.file === main && ref.role === 'extend-relationship-endpoint' && ref.text === 'client'))
    .toMatchObject({ target: { model: 'client' }, declaration: { file: main, offset: files[main].indexOf('client = service') } });
});
