import { expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Workspace, type LikeC4Mutator } from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

const config = (name: string, shared = false) => ({ name, ...(shared ? { include: { paths: ['../shared'] } } : {}) });
const configs = {
  'provider/likec4.config.json': JSON.stringify(config('provider')),
  'app/likec4.config.json': JSON.stringify(config('app')),
};
const providerFile = 'provider/model.c4';
const appFile = 'app/model.c4';
const providerSource = `specification { element service }
model {
  remote = service {
    leaf = service
  }
  destination = service
  standalone = service
  standalone -> destination 'local edge'
}
`;
const appSource = `import remote from 'provider'
specification {
  element service
  deploymentNode zone
}
model { client = service }
`;

function assertBlockedAt(write: () => unknown, field: string, project: string, file: string, source: string, text: string): void {
  const offset = source.lastIndexOf(text);
  expect(offset).toBeGreaterThanOrEqual(0);
  const prefix = source.slice(0, offset).split('\n');
  const line = prefix.length - 1;
  const column = prefix.at(-1)!.length;
  let error: unknown;
  try {
    write();
  } catch (thrown) {
    error = thrown;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({
    field,
    related: [expect.objectContaining({
      project, file, line: line + 1, column: column + 1,
      range: { offset, end: offset + text.length, line, column },
    })],
  });
}

it.each([
  { operation: 'rename', field: 'newName', write: (provider: LikeC4Mutator) => provider.renameElement('remote', 'renamed') },
  { operation: 'move', field: 'parent', write: (provider: LikeC4Mutator) => provider.moveElement('remote', { parent: 'destination' }) },
  { operation: 'cascade', field: 'fqn', write: (provider: LikeC4Mutator) => provider.removeElement('remote', { cascade: true }) },
])('R05 rejects a provider root $operation at the surviving import item', async ({ field, write }) => {
  const files = { [providerFile]: providerSource, [appFile]: appSource };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const provider = workspace.bind('provider');
  expect(workspace.bind('app').listImports()[0]?.items[0]?.target?.fqn).toBe('@provider.remote');
  assertBlockedAt(() => write(provider), field, 'app', appFile, appSource, 'remote');
  expect(provider.serialize()).toEqual(files);
  expect(provider.getElement('remote.leaf')?.fqn).toBe('remote.leaf');
});

const descendantConsumers: ReadonlyArray<{ name: string; dsl: string; read: (app: LikeC4Mutator) => unknown; target: unknown }> = [
  {
    name: 'logical relationship', dsl: 'model { client -> remote.leaf }',
    read: app => app.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn,
    target: '@provider.remote.leaf',
  },
  {
    name: 'view predicate', dsl: 'views { view scoped { include remote.leaf } }',
    read: app => app.getView('scoped')?.rules[0]?.items?.[0]?.expression,
    target: { type: 'element', ref: { text: 'remote.leaf', target: '@provider.remote.leaf' } },
  },
  {
    name: 'global style', dsl: 'global { style accent remote.leaf { color amber } }',
    read: app => app.getGlobals().styles[0]?.targets[0]?.expression,
    target: { type: 'element', ref: { text: 'remote.leaf', target: { model: '@provider.remote.leaf' } } },
  },
  {
    name: 'dynamic step', dsl: 'views { dynamic view flow { client -> remote.leaf } }',
    read: app => app.getView('flow')?.steps?.[0],
    target: expect.objectContaining({
      type: 'step', step: expect.objectContaining({ target: { text: 'remote.leaf', target: '@provider.remote.leaf' } }),
    }),
  },
  {
    name: 'deployed instance', dsl: 'deployment { zone prod { replica = instanceOf remote.leaf } }',
    read: app => app.getDeploymentInstance('prod.replica')?.element,
    target: '@provider.remote.leaf',
  },
];

it('R05 rejects moving a reference onto a physically different declaration with the same FQN', async () => {
  const origin = 'provider/a.c4';
  const destination = 'provider/z.c4';
  const source = `specification { element service }
model {
  slot = service 'First'
  traveler = service {
    -> slot
  }
}
`;
  const files = {
    [origin]: source,
    [destination]: "model {\r\n  slot = service 'Second'\r\n}\r\n",
  };
  const configuredProjects = [{ root: 'provider', config: config('provider'), members: [origin, destination] }];
  const provider = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'provider/likec4.config.json': configs['provider/likec4.config.json'],
  } })).bind('provider');
  const selected = async (sources: Record<string, string>, file: string) => {
    const linked = await linkedCatalogueReferences(sources, { configuredProjects, declarationLocations: true });
    return linked.find(ref => ref.file === file && ref.role === 'relationship-endpoint' && ref.text === 'slot');
  };
  expect(provider.getRelationships({ sourceFqn: 'traveler' })).toMatchObject([{ targetFqn: 'slot' }]);
  const first = { target: { model: 'slot' }, declaration: { file: origin, offset: source.indexOf('slot = service') } };
  expect(await selected(files, origin)).toMatchObject(first);
  // Independent counterexample: transplanting the spelling in this scope selects the second declaration.
  const other = {
    [origin]: "specification { element service }\nmodel { slot = service 'First' }\n",
    [destination]: "model {\r\n  slot = service 'Second'\r\n  traveler = service { -> slot }\r\n}\r\n",
  };
  expect(await selected(other, destination)).toMatchObject({
    target: { model: 'slot' }, declaration: { file: destination, offset: other[destination].indexOf('slot = service') },
  });
  assertBlockedAt(() => provider.moveElement('traveler', { parent: null, file: destination }), 'file', 'provider', origin, source, 'slot');
  expect(provider.serialize()).toEqual(files);
  expect(provider.getElement('traveler')?.fqn).toBe('traveler');
  expect(provider.getRelationships({ sourceFqn: 'traveler' })).toMatchObject([{ targetFqn: 'slot' }]);
  expect(await selected(provider.serialize(), origin)).toMatchObject(first);
});

it('R05 keeps the exact targets of a moved branch through reference rewrites and CRLF layout', async () => {
  const origin = 'provider/a.c4';
  const destination = 'provider/z.c4';
  const files = {
    [origin]: `specification { element service }
model {
  holder = service { endpoint = service 'Original' }
  stable = service
  traveler = service {
    module = service
    module -> endpoint 'rewrite'
    module -> stable 'leave form'
  }
}
`,
    [destination]: "model {\r\n  endpoint = service 'Different name in the new scope'\r\n}\r\n",
  };
  const configuredProjects = [{ root: 'provider', config: config('provider'), members: [origin, destination] }];
  const provider = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'provider/likec4.config.json': configs['provider/likec4.config.json'],
  } })).bind('provider');
  expect(provider.getRelationships({ sourceFqn: 'traveler.module' }).map(rel => rel.targetFqn)).toEqual(['holder.endpoint', 'stable']);
  expect(provider.moveElement('traveler', { parent: null, file: destination }).fqn).toBe('traveler');
  const updated = provider.serialize();
  expect(updated[destination]).toContain("module -> holder.endpoint 'rewrite'\r\n");
  expect(updated[destination]).toContain("module -> stable 'leave form'\r\n");
  expect(updated[destination]!.replace(/\r\n/g, '')).not.toContain('\n');
  expect(provider.getRelationships({ sourceFqn: 'traveler.module' }).map(rel => rel.targetFqn)).toEqual(['holder.endpoint', 'stable']);
  await expectValidLikeC4(updated, { configuredProjects });
  const linked = await linkedCatalogueReferences(updated, { configuredProjects, declarationLocations: true });
  const inMovedBranch = (name: string) => linked.filter(ref => ref.file === destination && ref.text === name);
  expect(inMovedBranch('holder.endpoint')).toMatchObject([{
    declaration: { file: origin, offset: updated[origin]!.indexOf('endpoint = service') }, target: { model: 'holder.endpoint' },
  }]);
  expect(inMovedBranch('stable')).toMatchObject([{
    declaration: { file: origin, offset: updated[origin]!.indexOf('stable = service') }, target: { model: 'stable' },
  }]);
  expect(inMovedBranch('module')).toMatchObject([
    { declaration: { file: destination, offset: updated[destination]!.indexOf('module = service') } },
    { declaration: { file: destination, offset: updated[destination]!.indexOf('module = service') } },
  ]);
});

it('R05 rejects a carried view reference whose original physical declaration cannot be established', async () => {
  const origin = 'provider/a.c4';
  const destination = 'provider/z.c4';
  const source = `specification { element service }
views { dynamic view trace { traveler -> endpoint } }
model {
  endpoint = service
  traveler = service {
    -> endpoint { navigateTo trace }
  }
}
`;
  const files = {
    [origin]: source,
    [destination]: 'views { dynamic view trace { endpoint -> traveler } }\n',
  };
  const provider = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'provider/likec4.config.json': configs['provider/likec4.config.json'],
  } })).bind('provider');
  expect(provider.getView('trace')?.id).toBe('trace');
  const linked = await linkedCatalogueReferences(files, { projects: ['provider'] });
  expect(linked.find(ref => ref.file === origin && ref.role === 'navigate-to' && ref.text === 'trace')?.target).toEqual({ view: 'trace' });
  assertBlockedAt(() => provider.moveElement('traveler', { parent: null, file: destination }),
    'file', 'provider', origin, source, 'trace');
  expect(provider.serialize()).toEqual(files);
});

it('R05 keeps a live import and its descendant bound when the same root moves to another owned file', async () => {
  const destination = 'provider/destination.c4';
  const files = {
    [providerFile]: providerSource,
    [destination]: 'model { auxiliary = service }\n',
    [appFile]: `${appSource}model { client -> remote.leaf }\n`,
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const provider = workspace.bind('provider');
  expect(workspace.bind('app').listImports()[0]?.items[0]?.target).toMatchObject({ project: 'provider', file: providerFile, fqn: '@provider.remote' });
  expect(workspace.bind('app').getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.leaf');

  expect(provider.moveElement('remote', { parent: null, file: destination })).toMatchObject({ fqn: 'remote' });
  const updated = provider.serialize();
  expect(updated[providerFile]).not.toContain('remote = service');
  expect(updated[destination]).toContain('leaf = service');
  expect(updated[appFile]).toBe(files[appFile]);
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: updated, configs })).bind('app');
  expect(app.listImports()[0]?.items[0]?.target).toMatchObject({ project: 'provider', file: destination, fqn: '@provider.remote' });
  expect(app.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.leaf');
  const configuredProjects = [
    { root: 'app', config: config('app'), members: [appFile] },
    { root: 'provider', config: config('provider'), members: [destination, providerFile] },
  ];
  await expectValidLikeC4(updated, { configuredProjects });
  const linked = await linkedCatalogueReferences(updated, { configuredProjects });
  expect(linked.find(ref => ref.file === appFile && ref.text === 'remote.leaf')?.target).toEqual({ model: 'remote.leaf' });
});

it('R05 retains live bindings through compact-body formatting and refuses a subsequent descendant retarget', async () => {
  const source = `${appSource}model { client -> remote.leaf }\n`;
  const files = {
    [providerFile]: `import client from 'app'
specification { element service }
model {
  remote = service { branch = service { leaf = service 'leaf' }
    leafReplica = service
    leafReplica -> client
  }
}
`,
    [appFile]: source,
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const provider = workspace.bind('provider');
  expect(provider.getRelationships({ sourceFqn: 'remote.leafReplica' })[0]?.targetFqn).toBe('@app.client');
  expect(workspace.bind('app').getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.branch.leaf');

  expect(provider.addElement('remote', { name: 'peer', kind: 'service' })).toBe('remote.peer');
  const updated = provider.serialize();
  expect(updated[providerFile]).toContain('remote = service {\n');
  expect(updated[appFile]).toBe(source);
  expect(provider.getRelationships({ sourceFqn: 'remote.leafReplica' })[0]?.targetFqn).toBe('@app.client');
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: updated, configs })).bind('app');
  expect(app.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.branch.leaf');
  const configuredProjects = [
    { root: 'app', config: config('app'), members: [appFile] },
    { root: 'provider', config: config('provider'), members: [providerFile] },
  ];
  await expectValidLikeC4(updated, { configuredProjects });
  const linked = await linkedCatalogueReferences(updated, { configuredProjects });
  expect(linked.find(ref => ref.file === appFile && ref.text === 'remote.leaf')?.target).toEqual({ model: 'remote.branch.leaf' });
  expect(linked.find(ref => ref.file === providerFile && ref.role === 'relationship-endpoint' && ref.text === 'client')?.target)
    .toEqual({ model: 'client' });

  assertBlockedAt(() => provider.addElement('remote', { name: 'leaf', kind: 'service' }), 'name', 'app', appFile, source, 'remote.leaf');
  expect(provider.serialize()).toEqual(updated);
  expect(provider.getElement('remote.branch.leaf')?.title).toBe('leaf');
  expect(provider.getElement('remote.leaf')).toBeNull();
});

it.each(descendantConsumers)('R05 keeps the import root and rolls back the live $name', async ({ dsl, read, target }) => {
  const source = `${appSource}${dsl}\n`;
  const files = {
    [providerFile]: providerSource,
    'provider/import.c4': "import client from 'app'\n",
    [appFile]: source,
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const app = workspace.bind('app');
  const provider = workspace.bind('provider');
  const beforeAddress = provider.listImports()[0]?.items[0]?.address;
  expect(beforeAddress?.file).toBe('provider/import.c4');
  const beforeImport = app.listImports()[0]?.items[0];
  expect(beforeImport?.target?.fqn).toBe('@provider.remote');
  expect(read(app)).toEqual(target);

  assertBlockedAt(() => provider.renameElement('remote.leaf', 'renamed'), 'newName', 'app', appFile, source, 'remote.leaf');
  expect(provider.serialize()).toEqual(files);
  expect(provider.listImports()[0]?.items[0]?.address).toEqual(beforeAddress);
  const rebound = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: provider.serialize(), configs })).bind('app');
  expect(read(rebound)).toEqual(target);
  expect(rebound.listImports()[0]?.items[0]).toMatchObject({
    target: beforeImport?.target,
    address: { fingerprint: beforeImport?.address.fingerprint, offset: beforeImport?.address.offset, end: beforeImport?.address.end },
  });
});

it('R05 checks the shared occurrence under both project contexts', async () => {
  const sharedFile = 'shared/references.c4';
  const shared = "import remote from 'provider'\nmodel { client -> remote.leaf }\n";
  const files = {
    [providerFile]: `import client from 'app'\n${providerSource}model { standalone -> client 'observes' }\n`,
    [appFile]: 'specification { element service }\nmodel { client = service }\n',
    'peer/model.c4': 'specification { element service }\nmodel { client = service; remote = service { leaf = service } }\n',
    [sharedFile]: shared,
  };
  const withShared = {
    ...configs,
    'app/likec4.config.json': JSON.stringify(config('app', true)),
    'peer/likec4.config.json': JSON.stringify(config('peer', true)),
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: withShared });
  const provider = workspace.bind('provider');
  const target = (name: string) => workspace.bind(name).getRelationships({ sourceFqn: 'client' })[0]?.targetFqn;
  expect(target('app')).toBe('@provider.remote.leaf');
  expect(target('peer')).toBe('remote.leaf');
  const leaf = provider.getElement('remote.leaf');
  expect(leaf).toMatchObject({ fqn: 'remote.leaf', title: 'leaf' });
  const imports = provider.listImports();
  expect(imports[0]?.items[0]).toMatchObject({
    address: { file: providerFile, project: 'provider', revision: { version: 0 } },
    target: { project: 'app', file: appFile, fqn: '@app.client' },
  });
  const liveLink = () => provider.getRelationships({ sourceFqn: 'standalone', targetFqn: '@app.client' });
  expect(liveLink()).toMatchObject([{ targetFqn: '@app.client', title: 'observes' }]);

  assertBlockedAt(() => provider.renameElement('remote.leaf', 'renamed'), 'newName', 'app', sharedFile, shared, 'remote.leaf');
  expect(provider.serialize()).toEqual(files);
  expect(provider.getElement('remote.leaf')).toEqual(leaf);
  expect(provider.getElement('remote.renamed')).toBeNull();
  expect(provider.listImports()).toEqual(imports);
  expect(liveLink()).toMatchObject([{ targetFqn: '@app.client', title: 'observes' }]);

  assertBlockedAt(() => provider.removeElement('remote.leaf', { cascade: true }), 'fqn', 'app', sharedFile, shared, 'remote.leaf');
  expect(provider.serialize()).toEqual(files);
  expect(provider.getElement('remote.leaf')).toEqual(leaf);
  expect(provider.listImports()).toEqual(imports);
  expect(liveLink()).toMatchObject([{ targetFqn: '@app.client', title: 'observes' }]);
});

it('R05 permits a shared-file consumer to stay unresolved in its other contribution', async () => {
  const ownerFile = 'aa-app/model.c4';
  const peerFile = 'zz-peer/model.c4';
  const sharedFile = 'shared/references.c4';
  const files = {
    [ownerFile]: 'specification { element service }\nmodel { remote = service { inner = service { leaf = service } } }\n',
    [peerFile]: 'specification { element service }\n',
    [sharedFile]: `model {
  client = service
  client -> remote.leaf
}
views {
  view sharedView {
    include client, remote.inner.leaf
  }
}
`,
  };
  const appConfig = config('app', true);
  const peerConfig = config('peer', true);
  const withShared = {
    'aa-app/likec4.config.json': JSON.stringify(appConfig),
    'zz-peer/likec4.config.json': JSON.stringify(peerConfig),
  };
  const configuredProjects = [
    { root: 'aa-app', config: appConfig, members: [ownerFile, sharedFile] },
    { root: 'zz-peer', config: peerConfig, members: [peerFile, sharedFile] },
  ];
  const open = (sources: Record<string, string>) => LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs: withShared });
  const workspace = await open(files);
  const app = workspace.bind('app');
  const peer = workspace.bind('peer');
  expect(app.project?.files).toEqual([ownerFile, sharedFile]);
  expect(peer.project?.files).toEqual([sharedFile, peerFile]);
  const targets = (selected: LikeC4Mutator) => selected.getRelationships({ sourceFqn: 'client' }).map(relation => relation.targetFqn);
  const assertSharedPredicate = (selected: LikeC4Mutator, target: string | null) => {
    expect(selected.getView('sharedView')).toMatchObject({ file: sharedFile, rules: [{ items: [
      { expression: { ref: { text: 'client', target: 'client' } } },
      { expression: { ref: { text: 'remote.inner.leaf', target } } },
    ] }] });
  };
  expect(targets(app)).toEqual(['remote.inner.leaf']);
  expect(targets(peer)).toEqual(['remote.leaf']);
  assertSharedPredicate(app, 'remote.inner.leaf');
  assertSharedPredicate(peer, null);

  app.updateElement('remote.inner.leaf', { title: 'Still linked' });
  const updated = app.serialize();
  expect(updated[sharedFile]).toBe(files[sharedFile]);
  expect(updated[peerFile]).toBe(files[peerFile]);
  expect(app.getElement('remote.inner.leaf')?.title).toBe('Still linked');
  expect(targets(app)).toEqual(['remote.inner.leaf']);
  assertSharedPredicate(app, 'remote.inner.leaf');
  const updatedPeer = (await open(updated)).bind('peer');
  expect(targets(updatedPeer)).toEqual(['remote.leaf']);
  assertSharedPredicate(updatedPeer, null);

  // The installed linker builds one physical shared document in its first owner's scope.
  // The SDK assertions above also observe the separate unresolved peer contribution.
  await expectValidLikeC4(updated, { configuredProjects });
  const linked = await linkedCatalogueReferences(updated, { configuredProjects });
  expect(linked.find(ref => ref.file === sharedFile && ref.text === 'remote.leaf')?.target).toEqual({ model: 'remote.inner.leaf' });
});

it('R05 refuses a label that would change the attachment of a shared extension with an imported endpoint', async () => {
  const sharedFile = 'shared/relations.c4';
  const files = {
    [providerFile]: providerSource,
    [appFile]: `${appSource}model {\n  client -> remote.leaf 'current'\n  client -> remote.leaf 'reserved'\n}\n`,
    [sharedFile]: `import remote from 'provider'\nmodel {\n  extend client -> remote.leaf 'reserved' { metadata { owner 'Shared' } }\n}\n`,
  };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    ...configs,
    'app/likec4.config.json': JSON.stringify(config('app', true)),
  } })).bind('app');
  const selector = { source: 'client', target: '@provider.remote.leaf' };
  const expected = [
    { title: 'current', targetFqn: '@provider.remote.leaf', owner: undefined },
    { title: 'reserved', targetFqn: '@provider.remote.leaf', owner: 'Shared' },
  ];
  const relations = () => app.getRelationships({ sourceFqn: 'client', targetFqn: '@provider.remote.leaf' })
    .map(({ title, targetFqn, metadata }) => ({ title, targetFqn, owner: metadata?.owner }));
  expect(relations()).toEqual(expected);
  expect(() => app.updateRelationship({ ...selector, matchTitle: 'current' }, { label: 'reserved' }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'label',
      related: [expect.objectContaining({ file: sharedFile, construct: 'extend-block' })],
    }));
  expect(() => app.updateRelationship({ ...selector, matchTitle: 'reserved' }, { label: 'different' }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'label' }));
  expect(app.serialize()).toEqual(files);
  expect(relations()).toEqual(expected);
});

it('R06 restricts structural edits to the selected owner and preserves foreign links after a permitted edit', async () => {
  const files = { [providerFile]: providerSource, [appFile]: `${appSource}model { client -> remote.leaf }\n` };
  const configuredProjects = [
    { root: 'app', config: config('app'), members: [appFile] },
    { root: 'provider', config: config('provider'), members: [providerFile] },
  ];
  const assertWritesKeepLinks = async (sources: Record<string, string>) => {
    await expectValidLikeC4(sources, { configuredProjects });
    const linked = await linkedCatalogueReferences(sources, { configuredProjects });
    const endpoints = linked.filter(ref => ref.role === 'relationship-endpoint').map(({ file, text, target }) => ({ file, text, target }));
    expect(endpoints).toHaveLength(4);
    expect(endpoints).toEqual(expect.arrayContaining([
      { file: appFile, text: 'client', target: { model: 'client' } },
      { file: appFile, text: 'remote.leaf', target: { model: 'remote.leaf' } },
      { file: providerFile, text: 'renamed', target: { model: 'renamed' } },
      { file: providerFile, text: 'destination', target: { model: 'destination' } },
    ]));
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const app = workspace.bind('app');
  const imported = '@provider.remote';
  expect(app.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.leaf');
  const denied: ReadonlyArray<readonly [string, () => unknown]> = [
    ['parent', () => app.addElement(imported, { kind: 'service', name: 'unwanted' })],
    ['fqn', () => app.addElementExtend(imported, { file: appFile, metadata: { area: 'foreign' } })],
    ['source', () => app.addRelationshipExtend({ source: 'standalone', target: 'destination' }, { file: appFile, metadata: { area: 'foreign' } })],
    ['fqn', () => app.updateElement(imported, { title: 'Foreign' })],
    ['fqn', () => app.renameElement(imported, 'foreign')],
    ['fqn', () => app.moveElement(imported, { parent: null })],
    ['fqn', () => app.removeElement(imported, { cascade: true })],
    ['file', () => app.addElement(null, { kind: 'service', name: 'unwanted', file: providerFile })],
  ];
  for (const [field, write] of denied) {
    expect(write).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
    expect(app.serialize()).toEqual(files);
  }

  const provider = workspace.bind('provider');
  expect(provider.renameElement('standalone', 'renamed').fqn).toBe('renamed');
  expect(provider.getRelationships({ sourceFqn: 'renamed' })[0]?.targetFqn).toBe('destination');
  const renamed = provider.serialize();
  await assertWritesKeepLinks(renamed);
  provider.updateElement('remote.leaf', { title: 'Updated by owner' });
  const updated = provider.serialize();
  expect(updated[appFile]).toBe(files[appFile]);
  expect(provider.getElement('remote.leaf')?.title).toBe('Updated by owner');
  const rebound = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: updated, configs })).bind('app');
  expect(rebound.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.leaf');
  await assertWritesKeepLinks(updated);
});
