import { expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Workspace } from '../../src/index.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

const model = (title: string) => `specification {
  element service
  deploymentNode environment
}
model { api = service '${title}' }
`;

it('W10 places writes in editable files and preserves the snapshot on rejected destinations', async () => {
  const files = {
    'aa-shared/shared.c4': `model {
  sharedApi = service 'Shared'
  sharedApi -> api
}
global {
  predicateGroup sharedRules { include api }
}
views {
  view sharedIndex { include * }
  dynamic view sharedFlow {
    par {
      sharedApi -> api 'Parallel one'
      sharedApi -> api 'Parallel two'
    }
    sharedApi -> api 'First'
    sharedApi -> api 'Second'
  }
}
deployment {
  environment live { example = instanceOf sharedApi }
  environment spare
  live -> spare
}
`,
    'aa-shared/omit.c4': 'model { excluded = service }',
    'app/a.c4': model('App'),
    'app/b.c4': 'model { sink = service }',
    'app/nested/nested.c4': model('Nested'),
    'sibling/sibling.c4': model('Sibling'),
  };
  const app = {
    name: 'app',
    include: { paths: ['../aa-shared'] },
    exclude: ['**/nested/**', '**/omit.c4'],
  };
  const configs = {
    'app/.likec4rc': JSON.stringify(app),
    'app/nested/.likec4rc': '{name:"nested"}',
    'sibling/.likec4rc': '{name:"sibling"}',
  };
  const configuredProjects = [
    { root: 'app', config: app, members: ['aa-shared/shared.c4', 'app/a.c4', 'app/b.c4'] },
    { root: 'app/nested', config: { name: 'nested' }, members: ['app/nested/nested.c4'] },
    { root: 'sibling', config: { name: 'sibling' }, members: ['sibling/sibling.c4'] },
  ];
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const selected = workspace.bind('app');
  const baseline = selected.serialize();
  expect(selected.getElement('api')?.title).toBe('App');
  expect(selected.getElement('sharedApi')?.title).toBe('Shared');
  expect(selected.getView('sharedFlow')).toMatchObject({ file: 'aa-shared/shared.c4', type: 'dynamic' });
  expect(selected.getGlobals().predicateGroups).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'sharedRules', file: 'aa-shared/shared.c4' }),
  ]));
  expect(selected.getDeploymentNode('live')).toMatchObject({ file: 'aa-shared/shared.c4', id: 'live' });
  expect(selected.project?.editableFiles).toEqual(['app/a.c4', 'app/b.c4']);
  expect(baseline).not.toHaveProperty(['aa-shared/omit.c4']);

  selected.updateElement('api', { title: 'Updated app' });
  expect(selected.getElement('api')?.title).toBe('Updated app');
  expect(workspace.bind('app').getElement('api')?.title).toBe('App');
  expect(workspace.bind('nested').getElement('api')?.title).toBe('Nested');
  expect(workspace.bind('sibling').getElement('api')?.title).toBe('Sibling');
  const updated = selected.serialize();
  expect(updated['app/nested/nested.c4']).toBe(files['app/nested/nested.c4']);
  expect(updated['sibling/sibling.c4']).toBe(files['sibling/sibling.c4']);
  expect(updated['aa-shared/shared.c4']).toBe(files['aa-shared/shared.c4']);
  await expectValidLikeC4(updated, { configuredProjects });

  for (const file of ['sibling/sibling.c4', 'aa-shared/shared.c4', 'aa-shared/omit.c4', 'app/unknown.c4']) {
    const write = () => selected.addElement(null, { name: 'denied', kind: 'service', file });
    expect(write).toThrow(InvalidWriteError);
    expect(write).toThrow(expect.objectContaining({ field: 'file' }));
    expect(selected.serialize()).toEqual(updated);
  }
  expect(() => selected.addElement('sharedApi', { name: 'denied', kind: 'service' }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'parent' }));
  expect(() => selected.updateViewsBlock({ file: 'aa-shared/shared.c4', index: 0 }, { folder: 'Denied' }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'block.file' }));
  const readOnlyWrites: ReadonlyArray<readonly [string, () => unknown]> = [
    ['fqn', () => selected.updateElement('sharedApi', {})],
    ['fqn', () => selected.removeElement('sharedApi')],
    ['fqn', () => selected.renameElement('sharedApi', 'renamedShared')],
    ['fqn', () => selected.moveElement('sharedApi', { parent: null, file: 'app/b.c4' })],
    ['parent', () => selected.moveElement('sink', { parent: 'sharedApi' })],
    ['fqn', () => selected.addElementExtend('sharedApi', { file: 'app/b.c4', metadata: { owner: 'Denied' } })],
    ['source', () => selected.updateRelationship({ source: 'sharedApi', target: 'api' }, {})],
    ['position', () => selected.updateRelationship({
      source: 'sharedApi', target: 'api', position: { file: 'aa-shared/shared.c4', line: 3, column: 3 },
    }, { label: 'Denied' })],
    ['source', () => selected.addRelationshipExtend({ source: 'sharedApi', target: 'api' }, {
      file: 'app/b.c4', metadata: { owner: 'Denied' },
    })],
    ['source', () => selected.addRelationship('sharedApi', 'sink', undefined, { placement: 'nested' })],
    ['id', () => selected.updateView('sharedIndex', {})],
    ['id', () => selected.removeView('sharedIndex')],
    ['id', () => selected.moveViewRule('sharedIndex', { index: 0 }, [0])],
    ['newName', () => selected.renameGlobal('predicateGroup', 'sharedRules', 'renamedRules')],
    ['name', () => selected.removeGlobal('predicateGroup', 'sharedRules')],
    ['id', () => selected.updateViewFlow('sharedFlow', { path: [0] }, { title: 'Denied' })],
    ['id', () => selected.updateViewStep('sharedFlow', { path: [1] }, { title: 'Denied' })],
    ['id', () => selected.moveViewStep('sharedFlow', { path: [1] }, [3])],
    ['parent', () => selected.addDeploymentNode('live', { name: 'denied', kind: 'environment' })],
    ['id', () => selected.updateDeploymentNode('live', {})],
    ['id', () => selected.updateDeploymentInstance('live.example', {})],
    ['source', () => selected.updateDeploymentRelationship({ source: { id: 'live' }, target: { id: 'spare' } }, {})],
  ];
  for (const [field, write] of readOnlyWrites) {
    expect(write).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
    expect(selected.serialize()).toEqual(updated);
  }
  expect(() => selected.renameElement('api', 'renamed'))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'file' }));
  expect(selected.serialize()).toEqual(updated);
  expect(selected.getElement('api')?.title).toBe('Updated app');
  expect(selected.getElement('renamed')).toBeNull();
  expect(selected.getElement('sharedApi')?.title).toBe('Shared');
  expect(selected.project?.config).toEqual(workspace.select('app').config);

  expect(selected.addElement(null, { name: 'defaultPlaced', kind: 'service' })).toBe('defaultPlaced');
  const defaultPlaced = selected.serialize();
  expect(defaultPlaced['app/a.c4']).toContain('defaultPlaced = service');
  expect(defaultPlaced['app/b.c4']).toBe(updated['app/b.c4']);
  expect(defaultPlaced['aa-shared/shared.c4']).toBe(updated['aa-shared/shared.c4']);
  await expectValidLikeC4(defaultPlaced, { configuredProjects });

  expect(selected.addElement(null, { name: 'explicitlyPlaced', kind: 'service', file: 'app/b.c4' })).toBe('explicitlyPlaced');
  const explicit = selected.serialize();
  expect(explicit['app/b.c4']).toContain('explicitlyPlaced = service');
  expect(explicit['app/a.c4']).toBe(defaultPlaced['app/a.c4']);
  await expectValidLikeC4(explicit, { configuredProjects });
});

it('W10 rejects implicit placement in a shared-only project', async () => {
  const shared = model('Shared') + 'model { sink = service }\n';
  const workspace = await LikeC4Workspace.fromFiles({
    rootName: 'workspace',
    files: { 'shared/model.c4': shared },
    configs: { 'empty/.likec4rc': '{name:"empty", include:{paths:["../shared"]}}' },
  });
  const selected = workspace.bind();
  expect(selected.getElement('api')?.title).toBe('Shared');
  expect(selected.getElement('sink')?.fqn).toBe('sink');
  expect(selected.project?.editableFiles).toEqual([]);
  expect(() => selected.addElement(null, { name: 'denied', kind: 'service' }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'file' }));
  expect(() => selected.addRelationship('api', 'sink', undefined, { placement: 'nested' }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'source' }));
  expect(selected.serialize()).toEqual({ 'shared/model.c4': shared });
});

it('W10 validates the exact implicit and single configured view scopes after a write', async () => {
  const files = {
    'project/model.c4': model('Named') + 'views { view namedIndex { include * } }',
    'loose.c4': model('Loose') + 'views { view looseIndex { include * } }',
  };
  const workspace = await LikeC4Workspace.fromFiles({
    rootName: 'workspace',
    files,
    configs: { 'project/.likec4rc': '{name:"named"}' },
  });
  const implicit = workspace.bind('default');
  expect(implicit.listViews().map(({ id }) => id)).toEqual(['looseIndex']);
  expect(workspace.bind().listViews().map(({ id }) => id)).toEqual(['namedIndex']);
  implicit.updateElement('api', { title: 'Updated loose' });
  const updated = implicit.serialize();
  expect(implicit.getElement('api')?.title).toBe('Updated loose');
  expect(updated['project/model.c4']).toBe(files['project/model.c4']);
  await expectValidLikeC4(updated, {
    configuredProjects: [{ root: 'project', config: { name: 'named' }, members: ['project/model.c4'] }],
    expectedViews: { named: ['index', 'namedIndex'], default: ['index', 'looseIndex'] },
  });
});
