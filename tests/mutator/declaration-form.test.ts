import { expect, it } from 'vitest';
import { createLanguageServices, NoFileSystem, NoLikeC4ManualLayouts } from '@likec4/language-server/module';
import { AstUtils, GrammarUtils, URI, type AstNode, type Reference } from 'langium';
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

const convertedTargets = [
  { receiver: 'element', nesting: 'root', id: 'app', name: 'app', kind: 'service', suffix: " 'T' /* literal */ 'S' 'Tech' 'opaque'" },
  { receiver: 'element', nesting: 'nested', id: 'root.app', name: 'app', kind: 'service', suffix: " 'T' /* literal */ 'S' 'Tech' 'opaque'" },
  { receiver: 'node', nesting: 'root', id: 'host', name: 'host', kind: 'vm', suffix: " 'T' /* literal */ 'S'" },
  { receiver: 'node', nesting: 'nested', id: 'prod.host', name: 'host', kind: 'vm', suffix: " 'T' /* literal */ 'S'" },
] as const;

it.each(convertedTargets)('F01 converts both directions for a $nesting $receiver and preserves header trivia', async ({
  receiver, nesting, id, name, kind, suffix,
}) => {
  const logical = receiver === 'element';
  const block = logical ? 'model' : 'deployment';
  const enclosingName = logical ? 'root' : 'prod';
  const beforeHeader = `\ufeffspecification { element service deploymentNode vm }\r\n${block} {\r\n  ` +
    (nesting === 'nested' ? `${enclosingName} = ${kind} {\r\n    ` : '');
  const afterHeader = suffix + " {\r\n    description 'Own'\r\n  }\r\n" +
    (nesting === 'nested' ? '  }\r\n' : '') + '}\r\n// outside\r\n';
  const beforeEq = ' /* before\n     equals */ ';
  const afterEq = ' // after equals\r\n    ';
  const original = beforeHeader + name + beforeEq + '=' + afterEq + kind + afterHeader;
  const kindFirst = beforeHeader + kind + beforeEq + afterEq + name + afterHeader;
  const nameFirst = beforeHeader + name + beforeEq + afterEq + '= ' + kind + afterHeader;
  const mutator = LikeC4Mutator.fromFiles({ 'form.c4': original });
  const update = (form: DeclarationForm) => logical ? mutator.updateElement(id, { declarationForm: form })
    : mutator.updateDeploymentNode(id, { declarationForm: form });
  expect(update('kind-first').changedFiles).toEqual(['form.c4']);
  expect(mutator.serialize()['form.c4']).toBe(kindFirst);
  expect(update('kind-first').changedFiles).toEqual([]);
  expect(mutator.serialize()['form.c4']).toBe(kindFirst);
  expect(update('name-first').changedFiles).toEqual(['form.c4']);
  expect(mutator.serialize()['form.c4']).toBe(nameFirst);

  for (const source of [original, kindFirst, nameFirst]) {
    // The SDK assertions above cover the signature. LikeC4 reads the source payload.
    const native = await buildLikeC4Model({ 'form.c4': source.slice(1) });
    expect(native.errors).toEqual([]);
    const receiver = logical ? native.elements[id] : native.deployments.elements[id];
    expect(receiver?.title).toBe('T');
    if (logical) expect(receiver?.technology).toBe('Tech');
  }
  const element = logical ? mutator.getElement(id) : mutator.getDeploymentNode(id);
  expect(element).toMatchObject({ kind, title: 'T', summary: 'S', description: 'Own' });
});

it.each(['=', '=='])('F01 converts touching header tokens with %s for elements and deployment nodes', async (equals) => {
  const before = `specification { element service deploymentNode vm }\nmodel { app${equals}service 'Title' }\n` +
    `deployment { host${equals}vm 'Host' }\n`;
  const kindFirst = before.replace(`app${equals}service`, 'service app').replace(`host${equals}vm`, 'vm host');
  const nameFirst = before.replace(`app${equals}service`, 'app = service').replace(`host${equals}vm`, 'host = vm');
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': before });
  expect(mutator.validate()).toEqual([]);
  expect(mutator.updateElement('app', { declarationForm: 'name-first' }).changedFiles).toEqual([]);
  expect(mutator.updateDeploymentNode('host', { declarationForm: 'name-first' }).changedFiles).toEqual([]);
  expect(mutator.serialize()).toEqual({ 'model.c4': before });
  for (const [declarationForm, source] of [['kind-first', kindFirst], ['name-first', nameFirst]] as const) {
    expect(mutator.updateElement('app', { declarationForm }).changedFiles).toEqual(['model.c4']);
    expect(mutator.updateDeploymentNode('host', { declarationForm }).changedFiles).toEqual(['model.c4']);
    expect(mutator.serialize()).toEqual({ 'model.c4': source });
    const native = await buildLikeC4Model(mutator.serialize());
    expect(native.errors).toEqual([]);
    expect(native.elements.app).toMatchObject({ kind: 'service', title: 'Title' });
    expect(native.deployments.elements.host).toMatchObject({ title: 'Host' });
  }
});

interface LinkSegment extends AstNode {
  value?: Reference;
  parent?: LinkSegment;
}

function linkName(node: AstNode, property: string): { file: string; offset: number; end: number } {
  const name = GrammarUtils.findNodeForProperty(node.$cstNode, property);
  expect(name).toBeDefined();
  return { file: AstUtils.getDocument(node).uri.path.slice('/form/'.length), offset: name!.offset, end: name!.end };
}

async function resolveWrittenChains(sources: Record<string, string>) {
  const services = createLanguageServices({ ...NoFileSystem, ...NoLikeC4ManualLayouts }).likec4;
  const folder = { name: 'workspace', uri: 'file:///form' };
  const manager = services.shared.workspace.WorkspaceManager;
  manager.initialize({ capabilities: {}, processId: null, rootUri: folder.uri, workspaceFolders: [folder] });
  await manager.initializeWorkspace([folder]);
  await services.shared.workspace.ProjectsManager.registerProject({
    config: { name: 'provider' }, folderUri: URI.parse('file:///form/provider'),
  });
  await services.shared.workspace.ProjectsManager.registerProject({
    config: { name: 'consumer', include: { paths: ['../shared'] } }, folderUri: URI.parse('file:///form/consumer'),
  });
  const docs = Object.entries(sources).map(([file, source]) => {
    const document = services.shared.workspace.LangiumDocumentFactory.fromString(source, URI.parse(`file:///form/${file}`));
    services.shared.workspace.LangiumDocuments.addDocument(document);
    return [file, document] as const;
  });
  await services.shared.workspace.DocumentBuilder.build(docs.map(([, document]) => document), { validation: true });
  const documents = new Map(docs);
  return (file: string, marker: string, terminal: string) => {
    const source = sources[file]!;
    const start = source.indexOf(marker);
    expect(start).toBeGreaterThanOrEqual(0);
    const offset = start + marker.lastIndexOf(terminal);
    const segment = AstUtils.streamAllContents(documents.get(file)!.parseResult.value).find(node =>
      (node.$type === 'FqnRef' || node.$type === 'StrictFqnRef') && (node as LinkSegment).value?.$refNode?.offset === offset,
    ) as LinkSegment | undefined;
    expect(segment).toBeDefined();
    const chain = [];
    for (let hop = segment; hop; hop = hop.parent) {
      const linked = hop.value?.ref;
      expect(linked).toBeDefined();
      if (linked!.$type === 'Imported') {
        const provider = (linked as AstNode & { imported: Reference }).imported.ref;
        expect(provider).toBeDefined();
        chain.unshift(linkName(linked!, 'imported'), linkName(provider!, 'name'));
      } else {
        chain.unshift(linkName(linked!, 'name'));
      }
    }
    return chain;
  };
}

it('F02 keeps configured physical import, instance and parent bindings while moving name tokens', async () => {
  const first = 'provider/elements.c4';
  const second = 'consumer/local.c4';
  const shared = 'shared/common.c4';
  const sources = {
    [first]: 'specification { element service element storage }\nmodel { remote = service { leaf = service } }\n',
    [second]: "import remote from 'provider'\nspecification { element service deploymentNode vm }\n" +
      'model { client = service client -> remote.leaf }\n' +
      'deployment { prod = vm { zone = vm { replica = instanceOf remote } } }\n',
    [shared]: "import remote from 'provider'\nmodel { client -> remote.leaf }\n" +
      'deployment { extend prod.zone { spare = vm } prod.zone.spare -> prod.zone.replica.leaf }\n',
  };
  const configs = {
    'provider/likec4.config.json': '{"name":"provider"}',
    'consumer/likec4.config.json': '{"name":"consumer","include":{"paths":["../shared"]}}',
  };
  const open = (files: Record<string, string>) => LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const provider = (await open(sources)).bind('provider');
  expect(provider.updateElement('remote', { declarationForm: 'kind-first' }).changedFiles).toEqual([first]);
  const formOnly = provider.serialize();
  expect(formOnly[first]).toBe(sources[first].replace('remote = service', 'service remote'));
  expect(provider.updateElement('remote', { kind: 'storage', declarationForm: 'name-first' }).changedFiles).toEqual([first]);
  const mixed = provider.serialize();
  expect(mixed[first]).toBe(sources[first].replace('remote = service', 'remote = storage'));
  const consumer = (await open(mixed)).bind('consumer');
  expect(consumer.updateDeploymentNode('prod.zone', { declarationForm: 'kind-first' }).changedFiles).toEqual([second]);
  const deployment = consumer.serialize();
  expect(deployment[second]).toBe(sources[second].replace('zone = vm', 'vm zone'));

  const snapshots: Record<string, string>[] = [sources, formOnly, mixed, deployment];
  for (const snapshot of snapshots) {
    const chain = await resolveWrittenChains(snapshot);
    const name = (file: string, marker: string, token: string) => {
      const i = snapshot[file]!.indexOf(marker);
      expect(i).toBeGreaterThanOrEqual(0);
      const offset = i + marker.indexOf(token);
      return { file, offset, end: offset + token.length };
    };
    const remote = name(first, snapshot === formOnly ? 'service remote' : 'remote = ', 'remote');
    const leaf = name(first, 'leaf = service', 'leaf');
    const prod = name(second, 'prod = vm', 'prod');
    const zone = name(second, snapshot === deployment ? 'vm zone' : 'zone = vm', 'zone');
    const replica = name(second, 'replica = instanceOf', 'replica');
    const importedLocal = name(second, 'import remote', 'remote');
    const importedShared = name(shared, 'import remote', 'remote');
    expect(chain(second, 'remote.leaf', 'leaf')).toEqual([importedLocal, remote, leaf]);
    expect(chain(shared, 'remote.leaf', 'leaf')).toEqual([importedShared, remote, leaf]);
    expect(chain(second, 'instanceOf remote', 'remote')).toEqual([importedLocal, remote]);
    expect(chain(shared, 'extend prod.zone', 'zone')).toEqual([prod, zone]);
    expect(chain(shared, 'prod.zone.replica.leaf', 'leaf')).toEqual([prod, zone, replica, leaf]);
    expect(snapshot[shared]).toBe(sources[shared]);
  }
});

it('F03 validates forms and selector uniqueness before byte-identical no-ops', () => {
  const sources = { 'source.c4': parent };
  const mutator = LikeC4Mutator.fromFiles(sources);
  const bad = 'mixed' as DeclarationForm;
  const writes = [
    () => mutator.updateElement('system', { declarationForm: bad }),
    () => mutator.updateDeploymentNode('prod', { declarationForm: bad }),
  ];
  for (const write of writes) expect(write).toThrow(expect.objectContaining({ field: 'declarationForm' }));
  expect(mutator.updateElement('system', { declarationForm: 'name-first' }).changedFiles).toEqual([]);
  expect(mutator.updateDeploymentNode('prod', { declarationForm: 'name-first' }).changedFiles).toEqual([]);
  expect(mutator.serialize()).toEqual(sources);
  expect(() => mutator.updateElement('missing', { declarationForm: 'name-first' })).toThrow(expect.objectContaining({ field: 'fqn' }));
  expect(() => mutator.updateDeploymentNode('missing', { declarationForm: 'name-first' })).toThrow(expect.objectContaining({ field: 'id' }));

  const duplicates = { ...sources, 'duplicates.c4': 'model { system = service } deployment { prod = vm }' };
  const ambiguous = LikeC4Mutator.fromFiles(duplicates);
  expect(() => ambiguous.updateElement('system', { declarationForm: 'name-first' })).toThrow(expect.objectContaining({ field: 'fqn' }));
  expect(() => ambiguous.updateDeploymentNode('prod', { declarationForm: 'name-first' })).toThrow(expect.objectContaining({ field: 'id' }));
  expect(ambiguous.serialize()).toEqual(duplicates);

  const erroneous = { 'source.c4': parent + '}\n' };
  const recovered = LikeC4Mutator.fromFiles(erroneous);
  expect(recovered.validate().length).toBeGreaterThan(0);
  expect(() => recovered.updateElement('system', { declarationForm: 'kind-first' })).toThrow(expect.objectContaining({ field: 'declarationForm' }));
  expect(() => recovered.updateDeploymentNode('prod', { declarationForm: 'kind-first' })).toThrow(expect.objectContaining({ field: 'declarationForm' }));
  expect(recovered.getElement('system')?.kind).toBe('service');
  expect(recovered.getDeploymentNode('prod')?.title).toBe('prod');
  for (const write of [
    () => recovered.updateElement('system', { kind: 'service', declarationForm: 'kind-first' }),
    () => recovered.updateElement('system', { declarationForm: 'name-first', title: 'Changed' }),
    () => recovered.updateDeploymentNode('prod', { declarationForm: 'name-first', title: 'Changed' }),
  ]) {
    expect(write).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'declarationForm' }));
    expect(recovered.serialize()).toEqual(erroneous);
  }
});

it('F03 rejects read-only declarations and an instance form without publishing another edit', async () => {
  const files = { 'app/model.c4': '// App\n', 'shared/model.c4': parent };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
  } });
  const app = workspace.bind('app');
  expect(() => app.updateElement('system', { declarationForm: 'name-first' })).toThrow(expect.objectContaining({ field: 'fqn' }));
  expect(() => app.updateDeploymentNode('prod', { declarationForm: 'name-first' })).toThrow(expect.objectContaining({ field: 'id' }));
  expect(app.serialize()).toEqual(files);

  const flat = LikeC4Mutator.fromFiles(files);
  const invalid = { declarationForm: 'kind-first', title: 'Renamed' };
  expect(() => flat.updateDeploymentInstance('prod.unit', invalid)).toThrow(expect.objectContaining({ field: 'declarationForm' }));
  expect(flat.serialize()).toEqual(files);
  expect(flat.updateDeploymentInstance('prod.unit', { title: 'Renamed' }).changedFiles).toEqual(['shared/model.c4']);
  expect(flat.getDeploymentInstance('prod.unit')?.title).toBe('Renamed');
});
