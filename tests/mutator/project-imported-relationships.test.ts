import { expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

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
