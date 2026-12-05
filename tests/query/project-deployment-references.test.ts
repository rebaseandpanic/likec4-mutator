import { expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { linkedCatalogueReferences } from '../helpers/likec4-model.js';

it('R04 keeps instance targets, deployment endpoints and logical descendants distinct', async () => {
  const source = `import remote from 'provider'
specification { deploymentNode zone }
deployment {
  zone prod { copy = instanceOf remote }
  zone origin
  zone remote
  origin -> prod.copy.leaf 'descends'
  origin -> remote 'node'
  origin -> remote.leaf 'invalid direct logical endpoint'
}
views {
  deployment view infra {
    include remote
    include prod.copy.leaf
  }
}
`;
  const files = {
    'provider/model.c4': `specification { element service }
model { remote = service { leaf = service } }`,
    'app/deployed.c4': source,
    'app/plain.c4': 'deployment { zone other { missing = instanceOf remote } }',
  };
  const configs = {
    'app/likec4.config.json': '{name:"app"}',
    'provider/likec4.config.json': '{name:"provider"}',
  };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const instances = app.listDeploymentInstances({ nodeId: 'prod', element: '@provider.remote' });
  expect(instances.map(instance => [instance.id, instance.element])).toEqual([['prod.copy', '@provider.remote']]);
  expect(app.listDeploymentInstances({ element: 'remote' })).toEqual([]);
  expect(app.getDeploymentInstance('other.missing')).toBeNull();
  const [descendant] = app.listDeploymentRelationships({ source: 'origin', target: 'prod.copy' });
  expect(descendant).toMatchObject({ source: { id: 'origin' }, target: { id: 'prod.copy', element: '@provider.remote.leaf' } });
  expect(source.slice(descendant!.sourceRange.offset, descendant!.sourceRange.end)).toContain('prod.copy.leaf');
  expect(app.listDeploymentRelationships({ target: 'remote' }).map(relation => relation.target)).toEqual([{ id: 'remote' }]);
  expect(app.listDeploymentRelationships({ source: 'origin' })).toHaveLength(2);
  expect(app.getView('infra')?.rules).toMatchObject([
    { items: [{ expression: { ref: { text: 'remote', target: { deployment: 'remote' } } } }] },
    { items: [{ expression: { ref: { text: 'prod.copy.leaf', target: { deployment: 'prod.copy', element: '@provider.remote.leaf' } } } }] },
  ]);

  const oracle = await linkedCatalogueReferences(files, { projects: ['app', 'provider'] });
  const links = (text: string) => oracle.filter(reference => reference.text === text).map(reference => reference.target);
  expect(links('prod.copy.leaf')).toEqual([
    { deployment: 'prod.copy', element: 'remote.leaf' }, { deployment: 'prod.copy', element: 'remote.leaf' },
  ]);
  expect(links('remote.leaf')).toEqual([null]);
  expect(oracle.find(reference => reference.file === 'app/plain.c4' && reference.text === 'remote')?.target).toBeNull();
});
