import { expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

const main = 'app/main.c4';
const plain = 'app/plain.c4';
const provider = 'provider/model.c4';
const configs = {
  'app/likec4.config.json': '{name:"app"}',
  'provider/likec4.config.json': '{name:"provider"}',
};
const configuredProjects = [
  { root: 'app', config: { name: 'app' }, members: [main, plain] },
  { root: 'provider', config: { name: 'provider' }, members: [provider] },
];
const files = {
  [main]: `import remote from 'provider'
specification { element service }
model {
  client = service
  other = service
}
views {
  dynamic view flow {
    opt 'Call' { client -> remote.api }
  }
}
`,
  [plain]: `views {
  view plainView { include client }
  dynamic view plainFlow { client -> other }
}
`,
  [provider]: `specification { element service }
model {
  remote = service {
    api = service
    db = service
  }
}
`,
};

it('I06 writes scoped view rules, global rules and nested dynamic steps with imported targets', async () => {
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const valid = () => expectValidLikeC4(app.serialize(), { configuredProjects });
  app.addView({ type: 'element', id: 'context', target: '@provider.remote', includes: ['api'], file: main });
  await valid();
  expect(app.getView('context')).toMatchObject({
    of: { text: 'remote', target: '@provider.remote' },
  });
  expect(app.getView('context')?.rules?.find(rule => rule.kind === 'include')).toMatchObject({
    items: [{ expression: { ref: { text: 'api', target: '@provider.remote.api' } } }],
  });
  app.addViewRule('context', { kind: 'style', targets: 'db', style: { color: 'amber' } });
  await valid();
  expect(app.getView('context')?.rules).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'style', targets: [expect.objectContaining({ expression: expect.objectContaining({ ref: expect.objectContaining({ target: '@provider.remote.db' }) }) })] }),
  ]));
  app.addViewsBlockStyle({ file: main, index: 0 }, { kind: 'style', targets: 'remote.db', style: { color: 'primary' } });
  await valid();
  app.addGlobalPredicateGroup('services', [{ kind: 'include', expression: 'remote.api' }], { file: main });
  await valid();
  app.addGlobalStyle('accent', { targets: 'remote.db', style: { color: 'amber' } }, { file: main });
  await valid();
  const globals = app.getGlobals();
  expect(globals.styles[0]).toMatchObject({ file: main, targets: [{ expression: { ref: { text: 'remote.db', target: { model: '@provider.remote.db' } } } }] });
  expect(globals.predicateGroups[0]).toMatchObject({ file: main, predicates: [{ items: [{ expression: { ref: { text: 'remote.api', target: { model: '@provider.remote.api' } } } }] }] });
  expect(app.listViewsBlocks({ file: main })[0]?.styles).toMatchObject([{ targets: [{ expression: { ref: { target: { model: '@provider.remote.db' } } } }] }]);

  app.addViewStep('flow', { source: 'client', target: '@provider.remote.api', title: 'Nested' }, { path: [0, 1] });
  await valid();
  app.updateViewStep('flow', { path: [0, 1] }, { target: '@provider.remote.db' });
  await valid();
  expect(app.getView('flow')?.steps).toMatchObject([{ flow: { statements: [
    { step: { target: { text: 'remote.api', target: '@provider.remote.api' } } },
    { step: { target: { text: 'remote.db', target: '@provider.remote.db' } } },
  ] } }]);
  expect(app.serialize()[main]).toContain("client -> remote.db 'Nested'");
  const links = await linkedCatalogueReferences(app.serialize(), { configuredProjects, declarationLocations: true });
  expect(links).toEqual(expect.arrayContaining(['view-of', 'predicate-item', 'style-target', 'step-endpoint'].map(role =>
    expect.objectContaining({ file: main, role, declaration: expect.objectContaining({ file: provider }) }),
  )));

  const providerModel = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: app.serialize(), configs })).bind('provider');
  const before = providerModel.serialize();
  expect(() => providerModel.renameElement('remote.api', 'worker')).toThrow(expect.objectContaining({
    field: 'newName', related: [expect.objectContaining({ file: main })],
  }));
  expect(providerModel.serialize()).toEqual(before);
});

it('I06 refuses references where the destination document has no imported spelling', async () => {
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const imported = '@provider.remote.api';
  const writes: Array<[string, () => unknown]> = [
    ['target', () => app.addView({ type: 'element', id: 'hidden', target: imported, file: plain })],
    ['includes[0]', () => app.addView({ type: 'element', id: 'hidden', file: plain, includes: ['remote.api'] })],
    ['rule.expression', () => app.addViewRule('plainView', { kind: 'include', expression: 'remote.api' })],
    ['rule.targets', () => app.addViewsBlockStyle({ file: plain, index: 0 }, { kind: 'style', targets: 'remote.api', style: { color: 'amber' } })],
    ['predicates[0].expression', () => app.addGlobalPredicateGroup('hidden', [{ kind: 'include', expression: 'remote.api' }], { file: plain })],
    ['targets', () => app.addGlobalStyle('hidden', { targets: 'remote.api', style: { color: 'amber' } }, { file: plain })],
    ['step.target', () => app.addViewStep('plainFlow', { source: 'client', target: imported })],
    ['patch.target', () => app.updateViewStep('plainFlow', { path: [0] }, { target: imported })],
  ];
  for (const [field, write] of writes) {
    expect(write).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
    expect(app.serialize()).toEqual(files);
  }
});

it('I06 retargets of to an imported element through its imported spelling', async () => {
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  app.addView({ type: 'element', id: 'context', target: '@provider.remote', includes: ['api'], file: main });
  expect(app.updateView('context', { target: '@provider.remote.api' })).toEqual({ changedFiles: [main] });
  expect(app.getView('context')?.of).toEqual({ text: 'remote.api', target: '@provider.remote.api' });
  expect(app.serialize()[main]).toContain('  view context of remote.api {\n');
  await expectValidLikeC4(app.serialize(), { configuredProjects });
});

it('an import that does not resolve does not stop a view write by id', async () => {
  const withMissing = { ...files, [main]: `import missing from 'provider'\n${files[main]}` };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: withMissing, configs })).bind('app');
  // P: the import item `missing` names nothing in the provider.
  expect(app.listImports().flatMap((declaration) => declaration.items).find((entry) => entry.name === 'missing')?.target).toBeNull();
  expect(app.updateView('flow', { title: 'T' })).toEqual({ changedFiles: [main] });
  expect(app.getView('flow')?.title).toBe('T');
});
