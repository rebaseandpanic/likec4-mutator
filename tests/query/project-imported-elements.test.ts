import { expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

it('I04 projects one provider subtree with its source and separates colliding local names', async () => {
  const a = 'app/a.c4';
  const b = 'app/b.c4';
  const provider = 'provider/model.c4';
  const root = 'remote = service {\n    leaf = service \'Provider leaf\' { style { shape cylinder } }\n  }';
  const child = "leaf = service 'Provider leaf' { style { shape cylinder } }";
  const files = {
    [a]: `import remote from 'provider'\nspecification { element service }\nmodel {\n  client = service\n  client -> remote.leaf\n}\n`,
    [b]: `import { remote } from 'provider'\nmodel { shell = service { leaf = service 'Local leaf' } }\n`,
    [provider]: `specification { element service { style { color amber } } }\nmodel {\n  ${root}\n  elsewhere = service\n}\n`,
  };
  const configs = {
    'app/likec4.config.json': '{name:"app"}',
    'provider/likec4.config.json': '{name:"provider"}',
  };
  const configuredProjects = [
    { root: 'app', config: { name: 'app' }, members: [a, b] },
    { root: 'provider', config: { name: 'provider' }, members: [provider] },
  ];
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const app = workspace.bind('app');
  const rootId = '@provider.remote';
  const childId = '@provider.remote.leaf';
  expect(app.listElements().map(({ fqn }) => fqn)).toEqual(['client', 'shell', 'shell.leaf', rootId, childId]);
  expect(app.listElements({ parentFqn: rootId, kind: 'service' }).map(({ fqn }) => fqn)).toEqual([childId]);
  expect(app.getElement(rootId)?.children).toEqual([childId]);
  expect(app.getElement('shell.leaf')).toMatchObject({ title: 'Local leaf', parentFqn: 'shell' });
  expect(app.getElement('shell.leaf')?.importedFrom).toBeUndefined();
  expect(app.getElement('@provider.elsewhere')).toBeNull();
  expect(app.getElementSource('@provider.elsewhere')).toBeNull();

  const originOffset = files[provider].indexOf(child);
  const element = app.getElement(childId);
  expect(element).toMatchObject({
    parentFqn: rootId, title: 'Provider leaf', ownStyle: { shape: 'cylinder' }, style: { shape: 'cylinder', color: 'amber' },
    fromSpecification: { file: provider, style: { color: 'amber' } },
    importedFrom: {
      project: 'provider', file: provider, localFqn: 'remote.leaf',
      range: { offset: originOffset, end: originOffset + child.length, line: 3, column: 4 },
      imports: [
        { file: a, range: { offset: 7, end: 13, line: 0, column: 7 }, address: { project: 'app', file: a, kind: 'import' } },
        { file: b, range: { offset: 9, end: 15, line: 0, column: 9 }, address: { project: 'app', file: b, kind: 'import' } },
      ],
    },
  });
  expect(app.getElementSource(rootId)).toBe(root);
  expect(app.getElementSource(childId)).toBe(child);
  expect(workspace.bind('provider').getElementSource('remote.leaf')).toBe(child);
  expect(app.getRelationships({ targetFqn: element!.fqn }).map(({ sourceFqn }) => sourceFqn)).toEqual(['client']);
  expect(() => app.updateElement(childId, { title: 'Changed' })).toThrow(expect.objectContaining({ field: 'fqn' }));
  expect(app.serialize()).toEqual(files);

  await expectValidLikeC4(files, { configuredProjects });
  const links = await linkedCatalogueReferences(files, { configuredProjects, declarationLocations: true });
  expect(links.find(link => link.file === a && link.text === 'remote.leaf')).toMatchObject({
    target: { model: 'remote.leaf' }, declaration: { file: provider, offset: originOffset },
  });
});
