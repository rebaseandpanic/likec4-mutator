import { expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

it('I05 round-trips a canonical endpoint without selecting the other provider', async () => {
  const a = 'app/a.c4';
  const b = 'app/b.c4';
  const plain = 'app/plain.c4';
  const alpha = 'alpha/model.c4';
  const beta = 'beta/model.c4';
  const files = {
    [a]: `import remote from 'alpha'\nspecification { element service }\nmodel { client = service }\n`,
    [b]: `import remote from 'beta'\nmodel { client -> remote.leaf 'Other provider' }\n`,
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
  const saved = app.serialize();
  expect(() => app.addRelationship('client', imported, 'Invisible', { file: plain }))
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
  const provider = 'provider/model.c4';
  const files = {
    [main]: `import remote from 'provider'
specification {
  element service
  tag observed
}
model {
  client = service
  client -> remote.api 'Request'
  remote.api -> client 'Reply'
}
`,
    [extension]: "import remote from 'provider'\n",
    [plain]: 'model {}\n',
    [provider]: 'specification { element service }\nmodel { remote = service { api = service } }\n',
  };
  const configs = {
    'app/likec4.config.json': '{name:"app"}',
    'provider/likec4.config.json': '{name:"provider"}',
  };
  const configuredProjects = [
    { root: 'app', config: { name: 'app' }, members: [main, extension, plain] },
    { root: 'provider', config: { name: 'provider' }, members: [provider] },
  ];
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const valid = () => expectValidLikeC4(app.serialize(), { configuredProjects });
  const remote = '@provider.remote.api';
  const request = { source: 'client', target: remote };

  expect(() => app.addRelationshipExtend(request, { file: plain, tags: ['observed'] }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'target' }));
  expect(() => app.addRelationshipExtend({ source: remote, target: 'client' }, { file: plain, tags: ['observed'] }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'source' }));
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
});
