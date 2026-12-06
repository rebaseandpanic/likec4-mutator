import { expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { linkedCatalogueReferences } from '../helpers/likec4-model.js';

it('R04 keeps instance targets, deployment endpoints and logical descendants distinct', async () => {
  const source = `import remote from 'p'
specification { deploymentNode zone }
deployment {
  zone prod { copy = instanceOf remote }
  zone origin
  zone remote
  origin -> prod.copy.leaf 'descends'
  origin -> remote 'node'
  origin -> remote.leaf 'invalid direct logical endpoint'
}
`;
  const consumerFile = 'app/a-consumer.c4';
  const consumer = `deployment { zone other { missing = instanceOf remote } }
views {
  deployment view infra {
    include remote
    include prod.copy.leaf
  }
}
`;
  const files = {
    'p/model.c4': `specification { element service }
model { remote = service { leaf = service } }`,
    'app/deployed.c4': source,
    [consumerFile]: consumer,
  };
  const configs = {
    'app/likec4.config.json': '{name:"app"}',
    'p/likec4.config.json': '{name:"p"}',
  };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const instances = app.listDeploymentInstances({ nodeId: 'prod', element: '@p.remote' });
  expect(instances.map(instance => [instance.id, instance.element])).toEqual([['prod.copy', '@p.remote']]);
  expect(app.listDeploymentInstances({ element: 'remote' })).toEqual([]);
  expect(app.getDeploymentInstance('other.missing')).toBeNull();
  const [descendant] = app.listDeploymentRelationships({ source: 'origin', target: 'prod.copy' });
  expect(descendant).toMatchObject({ source: { id: 'origin' }, target: { id: 'prod.copy', element: '@p.remote.leaf' } });
  expect(source.slice(descendant!.sourceRange.offset, descendant!.sourceRange.end)).toContain('prod.copy.leaf');
  expect(app.listDeploymentRelationships({ target: 'remote' }).map(relation => relation.target)).toEqual([{ id: 'remote' }]);
  expect(app.listDeploymentRelationships({ source: 'origin' })).toHaveLength(2);
  expect(app.getView('infra')?.rules).toMatchObject([
    { items: [{ expression: { ref: { text: 'remote', target: { deployment: 'remote' } } } }] },
    { items: [{ expression: { ref: { text: 'prod.copy.leaf', target: { deployment: 'prod.copy', element: '@p.remote.leaf' } } } }] },
  ]);

  const oracle = await linkedCatalogueReferences(files, { projects: ['app', 'p'] });
  const links = (text: string) => oracle.filter(reference => reference.text === text).map(reference => reference.target);
  expect(links('prod.copy.leaf')).toEqual([
    { deployment: 'prod.copy', element: 'remote.leaf' }, { deployment: 'prod.copy', element: 'remote.leaf' },
  ]);
  expect(links('remote.leaf')).toEqual([null]);
  expect(oracle.find(reference => reference.file === consumerFile && reference.role === 'instance-of' && reference.text === 'remote')?.target).toBeNull();

  expect(app.addDeploymentInstance('prod', { name: 'qualified', element: '@p.remote' })).toBe('prod.qualified');
  expect(app.getDeploymentInstance('prod.qualified')?.element).toBe('@p.remote');
  expect(app.serialize()[consumerFile]).toBe(consumer);

  const ambiguousSources = { ...files, 'app/deployed.c4': `import remote from 'p'\n${source}` };
  const ambiguous = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: ambiguousSources, configs })).bind('app');
  expect(ambiguous.getView('infra')?.rules[1]).toMatchObject({
    items: [{ expression: { ref: { text: 'prod.copy.leaf', target: null } } }],
  });
  const duplicateImport = ambiguous.listImports()[0]!.items[0]!;
  expect(() => ambiguous.removeImport({ address: duplicateImport.address })).toThrow(expect.objectContaining({
    name: 'InvalidWriteError', field: 'address',
    related: [expect.objectContaining({ file: consumerFile, line: 5, column: 13, project: 'app' })],
  }));
  expect(ambiguous.serialize()).toEqual(ambiguousSources);
});
