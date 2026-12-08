import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { C4Parser } from '../../src/parser/parser.js';
import { buildLikeC4Model, linkedCatalogueReferences } from '../helpers/likec4-model.js';

const spec = "specification { deploymentNode zone element service { technology 'Node.js' } }\n";
const model = 'model { service api { service leaf } }\n';

it.each([true, false])('TC-030 renames a cross-file instance while preserving the logical leaf and inheritance (implicit %s)', async implicit => {
  const header = implicit ? 'instanceOf api' : 'api = instanceOf api';
  const files = {
    'z-references.c4': 'deployment { prod.api.leaf -> peer }\nviews { deployment view v { include prod.api } }\n',
    'a-owner.c4': spec + model + `deployment { zone prod { ${header} { description 'Own' } } zone peer }\n`,
  };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.renameDeploymentInstance('prod.api', 'gateway')).toEqual({ id: 'prod.gateway', changedFiles: ['z-references.c4', 'a-owner.c4'] });
  const written = m.serialize();
  expect(written).toEqual({
    'z-references.c4': 'deployment { prod.gateway.leaf -> peer }\nviews { deployment view v { include prod.gateway } }\n',
    'a-owner.c4': files['a-owner.c4'].replace(header, 'gateway = instanceOf api'),
  });
  expect(m.getDeploymentInstance('prod.api')).toBeNull();
  const links = await linkedCatalogueReferences(written, { deploymentPathLocations: true });
  expect(links).toEqual(expect.arrayContaining([
    expect.objectContaining({ role: 'deployment-relationship-endpoint', target: { deployment: 'prod.gateway', element: 'api.leaf' },
      deploymentPath: expect.arrayContaining([{ file: 'a-owner.c4', offset: files['a-owner.c4'].indexOf('service leaf') }]) }),
    expect.objectContaining({ role: 'predicate-item', target: { deployment: 'prod.gateway' } }),
  ]));
  expect((await buildLikeC4Model(written)).deployments.getters['prod.gateway']).toMatchObject({ technology: 'Node.js', description: 'Own' });
});

it.each(['instanceOf api', 'api = instanceOf api'])('TC-030 renames %s inside its authored extension', header => {
  const files = { 'owner.c4': spec + model + 'deployment { zone prod }\n', 'extra.c4': `deployment { extend prod { ${header} } }\n` };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.renameDeploymentInstance('prod.api', 'gateway')).toEqual({ id: 'prod.gateway', changedFiles: ['extra.c4'] });
  expect(m.serialize()['extra.c4']).toBe('deployment { extend prod { gateway = instanceOf api } }\n');
  expect(m.getDeploymentInstance('prod.gateway')).toMatchObject({ element: 'api', file: 'extra.c4' });
});

it('TC-031 validates instance no-ops and preserves implicit spelling and source revision', () => {
  const files = { 'owner.c4': spec + model + `deployment {
  zone prod { instanceOf api explicit = instanceOf api duplicate = instanceOf api duplicate = instanceOf api }
  extend missing { instanceOf api }
  zone root { zone branch { zone leaf } zone branch }
  extend root.branch.leaf { instanceOf api }
}
likec4lib { icons { tech:rename-instance-revision } }
` };
  const m = LikeC4Mutator.fromFiles(files);
  const icon = m.getLibraryIcon('tech:rename-instance-revision');
  expect(icon).toMatchObject({ kind: 'custom', address: { revision: { version: 0 } } });
  for (const id of ['prod.api', 'prod.explicit']) {
    expect(m.renameDeploymentInstance(id, id.split('.').at(-1)!)).toEqual({ id, changedFiles: [] });
  }
  for (const id of ['prod.absent', 'prod.duplicate', 'prod', 'missing.api', 'root.branch.leaf.api']) {
    expect(() => m.renameDeploymentInstance(id, id.split('.').at(-1)!)).toThrow(expect.objectContaining({ field: 'id' }));
  }
  expect(() => m.renameDeploymentInstance('prod..api', 'gateway')).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'id' }));
  expect(() => m.renameDeploymentInstance('prod.api', 'a.b')).toThrow(expect.objectContaining({ field: 'newName' }));
  expect(m.serialize()).toEqual(files);
  expect(m.getLibraryIcon('tech:rename-instance-revision')).toEqual(icon);
});

it.each(['before', 'after'] as const)('TC-031 keeps the instance no-op when a syntax error is %s its declaration', async position => {
  const file = 'owner.c4';
  const marker = 'likec4lib { icons { tech:rename-outside-error } }\n';
  const statement = 'api = instanceOf api';
  const deployment = `deployment { zone prod { ${statement} } }\n`;
  const source = spec + model + (position === 'before' ? `☃\n${deployment}${marker}` : `${deployment}${marker}}\n`);
  const files = { [file]: source };
  const offset = source.indexOf(statement);
  const errors = new C4Parser().parse(source).errors;
  expect(errors.length).toBeGreaterThan(0);
  for (const error of errors) {
    if (position === 'before') expect(error.offset + error.length).toBeLessThanOrEqual(offset);
    else expect(error.offset).toBeGreaterThan(offset + statement.length);
  }
  expect(await linkedCatalogueReferences(files)).toContainEqual(expect.objectContaining({
    file, role: 'instance-of', text: 'api', target: { model: 'api' },
  }));
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.getDeploymentInstance('prod.api')).toMatchObject({ element: 'api' });
  const diagnostics = m.validate();
  const icon = m.getLibraryIcon('tech:rename-outside-error');
  expect(diagnostics.length).toBeGreaterThan(0);
  expect(icon).toMatchObject({ kind: 'custom', address: { revision: { version: 0 } } });
  expect(m.renameDeploymentInstance('prod.api', 'api')).toEqual({ id: 'prod.api', changedFiles: [] });
  expect(m.serialize()).toEqual(files);
  expect(m.validate()).toEqual(diagnostics);
  expect(m.getLibraryIcon('tech:rename-outside-error')).toEqual(icon);
});

it('TC-031 refuses a recovered instance with a valid original logical target before a same-name no-op', async () => {
  const file = 'owner.c4';
  const statement = 'api = instanceOf api { ☃ }';
  const files = { [file]: spec + model + `deployment { zone prod { ${statement} } }\n` };
  const m = LikeC4Mutator.fromFiles(files);
  const offset = files[file].indexOf(statement);
  const column = offset - files[file].lastIndexOf('\n', offset);
  expect(m.validate()).not.toEqual([]);
  expect(m.getDeploymentInstance('prod.api')).toMatchObject({ element: 'api' });
  expect(await linkedCatalogueReferences(files)).toContainEqual(expect.objectContaining({
    file, role: 'instance-of', text: 'api', target: { model: 'api' },
  }));
  expect(() => m.renameDeploymentInstance('prod.api', 'api')).toThrow(expect.objectContaining({ field: 'id', related: [{
    project: 'default', file, line: 3, column, construct: 'deployment-path',
    range: { offset, end: offset + statement.length, line: 2, column: column - 1 },
  }] }));
  expect(m.serialize()).toEqual(files);
});

it.each(['zone gateway', 'gateway = instanceOf api'])('TC-032 refuses a collision against %s', other => {
  const files = { 'owner.c4': spec + model + `deployment { zone prod { instanceOf api ${other} } }\n` };
  const m = LikeC4Mutator.fromFiles(files);
  expect(() => m.renameDeploymentInstance('prod.api', 'gateway')).toThrow(expect.objectContaining({ field: 'newName' }));
  expect(m.serialize()).toEqual(files);
});

it('TC-031 and TC-032 enforce shared source and dependent permissions within the selected project', async () => {
  const files = {
    'app/owner.c4': spec + model + 'deployment { zone prod { instanceOf api } zone peer }\n',
    'shared/link.c4': 'deployment { zone shared { copy = instanceOf api } prod.api -> peer }\n',
    'other/owner.c4': spec + model + 'deployment { zone prod { gateway = instanceOf api } }\n',
  };
  const open = (sources: Record<string, string>) => LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs: {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}', 'other/likec4.config.json': '{"name":"other"}',
  } });
  const m = (await open(files)).bind('app');
  expect(() => m.renameDeploymentInstance('shared.copy', 'copy')).toThrow(expect.objectContaining({ field: 'id' }));
  expect(() => m.renameDeploymentInstance('prod.api', 'gateway')).toThrow(expect.objectContaining({ field: 'newName' }));
  expect(m.serialize()).toEqual(files);
  const isolated = (await open({ ...files, 'shared/link.c4': 'deployment {}\n' })).bind('app');
  expect(isolated.renameDeploymentInstance('prod.api', 'gateway')).toEqual({ id: 'prod.gateway', changedFiles: ['app/owner.c4'] });
  expect(isolated.serialize()['other/owner.c4']).toBe(files['other/owner.c4']);
});
