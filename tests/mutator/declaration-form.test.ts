import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, type DeclarationForm } from '../../src/index.js';
import { buildLikeC4Model, linkedCatalogueReferences } from '../helpers/likec4-model.js';

const parent = 'specification { element service deploymentNode vm }\n'
  + 'model { system = service { api = service { leaf = service } } }\n'
  + 'deployment { prod = vm { unit = instanceOf system } }\n';
const files = {
  'parents.c4': parent,
  'target.c4': '// Eligible target\n',
  'kept.c4': '// Leave intact\n',
};

const forms: Array<[DeclarationForm | undefined, string, string, string, string]> = [
  [undefined, 'root = service', 'child = service', 'machine = vm', 'pod = vm'],
  ['name-first', 'root = service', 'child = service', 'machine = vm', 'pod = vm'],
  ['kind-first', 'service root', 'service child', 'vm machine', 'vm pod'],
];

it.each(forms)('creates %s logical elements and deployment nodes at root and child placements', async (
  declarationForm, root, child, machine, pod,
) => {
  const mutator = LikeC4Mutator.fromFiles(files);
  const common = { declarationForm, title: 'Created', technology: 'TS' };
  expect(mutator.addElement(null, { ...common, name: 'root', kind: 'service', file: 'target.c4' })).toBe('root');
  expect(mutator.addElement('system', { ...common, name: 'child', kind: 'service' })).toBe('system.child');
  expect(mutator.addDeploymentNode(null, { ...common, name: 'machine', kind: 'vm', file: 'target.c4' })).toBe('machine');
  expect(mutator.addDeploymentNode('prod', { ...common, name: 'pod', kind: 'vm' })).toBe('prod.pod');
  const edited = mutator.serialize();
  expect(edited['target.c4']).toBe("// Eligible target\n\nmodel {\n  " + root
    + " 'Created' {\n    technology 'TS'\n  }\n}\n\ndeployment {\n  " + machine
    + " 'Created' {\n    technology 'TS'\n  }\n}\n");
  expect(edited['parents.c4']).toContain(child + " 'Created' {");
  expect(edited['parents.c4']).toContain(pod + " 'Created' {");
  expect(edited['kept.c4']).toBe('// Leave intact\n');
  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  for (const fqn of ['root', 'system.child']) expect(native.elements[fqn]).toMatchObject({ title: 'Created', technology: 'TS' });
  for (const id of ['machine', 'prod.pod']) expect(native.deployments.elements[id])
    .toMatchObject({ id, kind: 'vm', title: 'Created', technology: 'TS' });
});

it('keeps configured placement and reference protections when selecting kind-first', async () => {
  const sources = {
    'app/model.c4': parent + 'global { predicateGroup tracked { include api.leaf, unit } }\n',
    'app/target.c4': '// Editable\n',
    'shared/common.c4': '// Included but read-only\n',
    'other/model.c4': '// Foreign\n',
  };
  const configs = {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
    'other/likec4.config.json': '{"name":"other"}',
  };
  const mutator = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs })).bind('app');
  const oldRefs = await linkedCatalogueReferences(sources, { configuredProjects: [
    { root: 'app', config: { name: 'app' }, members: ['app/model.c4', 'app/target.c4', 'shared/common.c4'] },
    { root: 'other', config: { name: 'other' }, members: ['other/model.c4'] },
  ] });
  expect(oldRefs.filter(ref => ref.role === 'predicate-item').map(ref => ref.target))
    .toEqual([{ model: 'system.api.leaf' }, { deployment: 'prod.unit' }]);

  const declarationForm = 'kind-first';
  for (const [operation, target] of [
    [() => mutator.addElement('system', { declarationForm, name: 'fresh', kind: 'service', file: 'app/target.c4' }), 'file'],
    [() => mutator.addDeploymentNode('prod', { declarationForm, name: 'fresh', kind: 'vm', file: 'app/target.c4' }), 'file'],
    [() => mutator.addElement(null, { declarationForm, name: 'fresh', kind: 'service', file: 'shared/common.c4' }), 'file'],
    [() => mutator.addDeploymentNode(null, { declarationForm, name: 'fresh', kind: 'vm', file: 'other/model.c4' }), 'file'],
    [() => mutator.addElement(null, { declarationForm, name: 'api', kind: 'service' }), 'name'],
    [() => mutator.addDeploymentNode(null, { declarationForm, name: 'unit', kind: 'vm' }), 'name'],
  ] as const) {
    expect(operation).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: target }));
    expect(mutator.serialize()).toEqual(sources);
  }
  expect(mutator.addElement(null, { declarationForm, name: 'fresh', kind: 'service', file: 'app/target.c4' })).toBe('fresh');
  expect(mutator.serialize()['app/target.c4']).toContain('  service fresh\n');
});

it('rejects invalid declaration forms for both SDK writes without changing the snapshot', () => {
  const mutator = LikeC4Mutator.fromFiles(files);
  const invalid = 'mixed' as DeclarationForm;
  const element = (declarationForm: DeclarationForm) => mutator.addElement(null, {
    declarationForm, name: 'fresh', kind: 'service', file: 'target.c4',
  });
  const deployment = (declarationForm: DeclarationForm) => mutator.addDeploymentNode(null, {
    declarationForm, name: 'machine', kind: 'vm', file: 'target.c4',
  });
  for (const add of [element, deployment]) {
    expect(() => add(invalid)).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'declarationForm' }));
    expect(mutator.serialize()).toEqual(files);
  }
  expect(element('kind-first')).toBe('fresh');
  expect(deployment('kind-first')).toBe('machine');
});

it.each([
  {
    block: 'model',
    update: (mutator: LikeC4Mutator) => mutator.updateElement('broken', { title: 'Updated' }),
  },
  {
    block: 'deployment',
    update: (mutator: LikeC4Mutator) => mutator.updateDeploymentNode('broken', { title: 'Updated' }),
  },
])('refuses the title edit on a named $block declaration with a missing kind', ({ block, update }) => {
  const source = { 'broken.c4': `specification { element service deploymentNode vm }\n${block} {\n  broken = { }\n}\n` };
  const mutator = LikeC4Mutator.fromFiles(source);
  expect(mutator.validate().length).toBeGreaterThan(0);
  expect(() => update(mutator)).toThrow(/^Edit produced parse errors/);
  expect(mutator.serialize()).toEqual(source);
});
