import { expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

it('I07 deploys imported elements and addresses a logical descendant through an instance', async () => {
  const main = 'app/main.c4';
  const plain = 'app/plain.c4';
  const provider = 'provider/model.c4';
  const files = {
    [main]: `import { remote, different, final } from 'provider'
specification {
  element service
  deploymentNode zone
}
model { local = service leaf = service l = service }
deployment {
  zone prod { instanceOf local }
  zone origin
  zone same { instanceOf leaf }
  zone character { instanceOf l }
  zone nested { instanceOf l }
  origin -> prod.local 'Stable deployment id'
}
`,
    [plain]: 'deployment { zone plain { copy = instanceOf local } }\n',
    [provider]: `specification {
  element service
  deploymentNode zone
}
model {
  remote = service 'Remote system' {
    leaf = service
    l = service { next = service }
  }
  different = service { leaf = service }
  final = service
}
deployment { zone foreign }\n`,
  };
  const configs = {
    'app/likec4.config.json': '{name:"app"}',
    'provider/likec4.config.json': '{name:"provider"}',
  };
  const configuredProjects = [
    { root: 'app', config: { name: 'app' }, members: [main, plain] },
    { root: 'provider', config: { name: 'provider' }, members: [provider] },
  ];
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const valid = () => expectValidLikeC4(app.serialize(), { configuredProjects });
  const imported = '@provider.remote';
  expect(app.updateDeploymentInstance('same.leaf', { element: '@provider.remote.leaf' })).toEqual({ changedFiles: [main] });
  expect(app.getDeploymentInstance('same.leaf')).toMatchObject({ element: '@provider.remote.leaf' });
  expect(app.serialize()[main]).toContain('zone same { instanceOf remote.leaf }');
  expect(app.updateDeploymentInstance('character.l', { element: '@provider.final' })).toEqual({ changedFiles: [main] });
  expect(app.getDeploymentInstance('character.l')).toMatchObject({ element: '@provider.final' });
  expect(app.serialize()[main]).toContain('zone character { l = instanceOf final }');
  expect(app.updateDeploymentInstance('nested.l', { element: '@provider.remote.l.next' })).toEqual({ changedFiles: [main] });
  expect(app.getDeploymentInstance('nested.l')).toMatchObject({ element: '@provider.remote.l.next' });
  expect(app.serialize()[main]).toContain('zone nested { l = instanceOf remote.l.next }');
  await valid();
  expect(app.addDeploymentInstance('prod', { name: 'newCopy', element: imported })).toBe('prod.newCopy');
  await valid();
  expect(app.getDeploymentInstance('prod.newCopy')).toMatchObject({ file: main, element: imported, title: 'Remote system' });
  expect(app.updateDeploymentInstance('prod.local', { element: imported, title: 'Retargeted' })).toEqual({ changedFiles: [main] });
  await valid();
  expect(app.serialize()[main]).toContain("local = instanceOf remote 'Retargeted'");
  expect(app.getDeploymentInstance('prod.local')).toMatchObject({ element: imported, title: 'Retargeted' });
  expect(app.listDeploymentRelationships({ target: 'prod.local' }).map(({ target }) => target)).toEqual([{ id: 'prod.local' }]);
  const unchanged = app.serialize();
  expect(app.updateDeploymentInstance('prod.local', { element: imported })).toEqual({ changedFiles: [] });
  expect(app.serialize()).toEqual(unchanged);

  const from = { id: 'origin' };
  const to = { id: 'prod.local', element: '@provider.remote.leaf' };
  const checkDescendant = async () => {
    const written = app.serialize();
    const links = await linkedCatalogueReferences(written, { configuredProjects, declarationLocations: true });
    expect(links.find(link => link.file === main && link.text === 'prod.local.leaf')).toMatchObject({
      role: 'deployment-relationship-endpoint',
      target: { deployment: 'prod.local', element: 'remote.leaf' },
      declaration: { file: provider, offset: files[provider].indexOf('leaf = service') },
    });
    // The native 1.60.0 AST links to the correct provider. Its deployment model
    // drops the project qualifier when it looks up a descendant through an instance.
    await expectValidLikeC4(written, {
      configuredProjects,
      expectedNativeModelError: { project: 'app', message: 'Element remote.leaf not found' },
    });
  };
  app.addDeploymentRelationship(from, to, { title: 'Descendant call', file: main });
  await checkDescendant();
  expect(app.serialize()[main]).toContain("origin -> prod.local.leaf 'Descendant call'");
  const descendant = app.listDeploymentRelationships({ source: 'origin', target: 'prod.local' }).find(relation => relation.title === 'Descendant call')!;
  expect(descendant).toMatchObject({ source: from, target: to });
  expect(app.updateDeploymentRelationship({ source: descendant.source, target: descendant.target }, { title: 'Updated call' }))
    .toEqual({ changedFiles: [main] });
  await checkDescendant();
  expect(app.listDeploymentRelationships({ target: 'prod.local' }).find(relation => relation.title === 'Updated call')?.target).toEqual(to);
  const links = await linkedCatalogueReferences(app.serialize(), { configuredProjects, declarationLocations: true });
  expect(links.find(link => link.file === main && link.role === 'instance-of' && link.text === 'remote')).toMatchObject({
    target: { model: 'remote' }, declaration: { file: provider },
  });

  const frozen = app.serialize();
  const writes: Array<[string, () => unknown]> = [
    ['source.id', () => app.addDeploymentRelationship({ id: imported }, to, { file: main })],
    ['target.id', () => app.addDeploymentRelationship(from, { id: 'remote.leaf' }, { file: main })],
    ['target.element', () => app.addDeploymentRelationship(from, { id: to.id, element: '@provider.different.leaf' }, { file: main })],
    ['element', () => app.addDeploymentInstance('plain', { element: imported })],
    ['element', () => app.updateDeploymentInstance('plain.copy', { element: imported })],
    ['element', () => app.updateDeploymentInstance('prod.local', { element: 'not a reference' })],
    ['node', () => app.addDeploymentInstance('foreign', { element: imported })],
    ['file', () => app.addDeploymentRelationship(from, to, { file: provider })],
  ];
  for (const [field, write] of writes) {
    expect(write).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
    expect(app.serialize()).toEqual(frozen);
  }
  expect(() => app.updateDeploymentInstance('prod.local', { element: '@provider.different' })).toThrow(expect.objectContaining({
    field: 'element', related: [expect.objectContaining({ file: main })],
  }));
  expect(app.getDeploymentInstance('prod.local')?.element).toBe(imported);
  expect(app.serialize()).toEqual(frozen);
});
