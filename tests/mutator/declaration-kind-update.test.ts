import { createLanguageServices, NoFileSystem, NoLikeC4ManualLayouts } from '@likec4/language-server/module';
import { AstUtils, GrammarUtils, URI, type AstNode, type LangiumDocument, type Reference } from 'langium';
import { expect, it } from 'vitest';
import { C4Parser, InvalidWriteError, LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { DeploymentIndex } from '../../src/query/deployment-index.js';
import { importBindings } from '../../src/query/import-index.js';
import { buildReferenceCatalogue, type CatalogueEntry, type ReferenceCatalogue } from '../../src/query/reference-catalogue.js';
import { changedRequiredReference, takeReferenceSnapshot, type CarryReferenceLocation } from '../../src/query/reference-snapshot.js';
import { ViewIndex } from '../../src/query/view-index.js';
import { WorkspaceIndex } from '../../src/query/workspace-index.js';
import { buildLikeC4Model, computedViews, linkedCatalogueReferences, plainText } from '../helpers/likec4-model.js';

const spec = 'specification { element service element storage deploymentNode zone }\n';
const configs = {
  'provider/likec4.config.json': '{"name":"provider"}',
  'consumer/likec4.config.json': '{"name":"consumer","include":{"paths":["../shared"]}}',
};
const open = (files: Record<string, string>) => LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
const carryUnchanged = <T>(location: T) => location;

function expectRefusal(mutator: LikeC4Mutator, write: () => unknown, field: string): void {
  const before = mutator.serialize();
  expect(write).toThrow(InvalidWriteError);
  expect(write).toThrow(expect.objectContaining({ field }));
  expect(mutator.serialize()).toEqual(before);
}

function expectReferenceRefusal(
  mutator: LikeC4Mutator, id: string, project: string, file: string, text: string,
): void {
  const before = mutator.serialize();
  const source = before[file]!;
  const offset = source.indexOf(text);
  expect(offset).toBeGreaterThanOrEqual(0);
  const preceding = source.slice(0, offset).split('\n');
  const line = preceding.length;
  const column = preceding.at(-1)!.length + 1;
  const write = () => mutator.updateElement(id, { kind: 'storage' });
  expect(write).toThrow(expect.objectContaining({
    name: 'InvalidWriteError', field: 'kind',
    related: [{
      project, file, line, column, construct: 'project-reference',
      range: { offset, end: offset + text.length, line: line - 1, column: column - 1 },
    }],
  }));
  expect(mutator.serialize()).toEqual(before);
  expect(mutator.getElement(id)?.kind).toBe('service');
}

interface NativeSegment extends AstNode {
  parent?: NativeSegment;
  value?: Reference;
}

function nativeName(node: AstNode, key: string) {
  const name = GrammarUtils.findNodeForProperty(node.$cstNode, key);
  expect(name).toBeDefined();
  return {
    file: AstUtils.getDocument(node).uri.path.replace('/workspace/', ''),
    start: name!.offset, end: name!.end,
  };
}

function expectedName(files: Record<string, string>, file: string, marker: string, token: string) {
  const base = files[file]!.indexOf(marker);
  expect(base).toBeGreaterThanOrEqual(0);
  const start = base + marker.indexOf(token);
  return { file, start, end: start + token.length };
}

function physicalNames(catalogue: ReferenceCatalogue, entry: CatalogueEntry) {
  return catalogue.physicalBinding(entry)?.map(({ file, range }) => ({ file, start: range.offset, end: range.end }));
}

function consumerCatalogue(workspace: LikeC4Workspace) {
  const parser = new C4Parser();
  const parsed = new Map(Object.entries(workspace.sources).map(([file, source]) => [file, parser.parse(source).ast]));
  const documents = new Map(workspace.projects.map(project =>
    [project.id, project.files.map(file => ({ file, ast: parsed.get(file)! }))] as const));
  const indexes = new Map([...documents].map(([id, docs]) => [id, new WorkspaceIndex(docs)]));
  const { id } = workspace.select('consumer');
  const docs = documents.get(id)!;
  const index = indexes.get(id)!;
  const imports = workspace.bind(id).listImports();
  for (const { file, ast } of docs) {
    const declarations = imports.filter(item => item.file === file);
    index.bindDocumentImports(ast, importBindings(declarations), indexes, declarations);
  }
  return buildReferenceCatalogue(index, new DeploymentIndex(docs), new ViewIndex(docs), id);
}

async function nativeDocuments(files: Record<string, string>) {
  const services = createLanguageServices({ ...NoFileSystem, ...NoLikeC4ManualLayouts }).likec4;
  const manager = services.shared.workspace.WorkspaceManager;
  const folder = { name: 'workspace', uri: 'file:///workspace' };
  manager.initialize({ capabilities: {}, processId: null, rootUri: folder.uri, workspaceFolders: [folder] });
  await manager.initializeWorkspace([folder]);
  if (Object.hasOwn(files, 'provider/model.c4')) {
    await services.shared.workspace.ProjectsManager.registerProject({
      config: { name: 'provider' }, folderUri: URI.parse('file:///workspace/provider'),
    });
    await services.shared.workspace.ProjectsManager.registerProject({
      config: { name: 'consumer', include: { paths: ['../shared'] } },
      folderUri: URI.parse('file:///workspace/consumer'),
    });
  }
  const documents = Object.entries(files).map(([file, text]) => {
    const document = services.shared.workspace.LangiumDocumentFactory.fromString(text, URI.parse(`file:///workspace/${file}`));
    services.shared.workspace.LangiumDocuments.addDocument(document);
    return [file, document] as const;
  });
  await services.shared.workspace.DocumentBuilder.build(documents.map(([, doc]) => doc), { validation: true });
  return new Map(documents);
}

function nativePath(document: LangiumDocument, offset: number) {
  const nodes = AstUtils.streamAllContents(document.parseResult.value);
  const terminal = nodes.find((node): node is NativeSegment =>
    (node.$type === 'FqnRef' || node.$type === 'StrictFqnRef') &&
    (node as NativeSegment).value?.$refNode?.offset === offset,
  ) as NativeSegment | undefined;
  expect(terminal).toBeDefined();
  const names = [];
  for (let segment = terminal; segment; segment = segment.parent) {
    const ref = segment.value?.ref;
    expect(ref).toBeDefined();
    if (ref!.$type === 'Imported') {
      const original = (ref as AstNode & { imported: Reference }).imported.ref;
      expect(original).toBeDefined();
      names.unshift(nativeName(ref!, 'imported'), nativeName(original!, 'name'));
    } else {
      names.unshift(nativeName(ref!, 'name'));
    }
  }
  return names;
}

it('K01 reassigns an extension child in place and keeps native links to its declaration', async () => {
  const files = {
    'model.c4': spec + 'model { root = service other = service }\n',
    'extra.c4': "model { extend root { api = service 'Title' 'Summary' 'Tech' 'opaque' { leaf = service } } }\n",
    'links.c4': 'model { other -> root.api.leaf }\nviews { view inventory of root.api { include * } }\n' +
      'deployment { zone host { replica = instanceOf root.api } }\n',
  };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateElement('root.api', { kind: 'storage' }).changedFiles).toEqual(['extra.c4']);
  const after = mutator.serialize();
  expect(after).toEqual({ ...files, 'extra.c4': files['extra.c4'].replace('api = service', 'api = storage') });
  for (const source of [files, after]) {
    const docs = await nativeDocuments(source);
    const root = expectedName(source, 'model.c4', 'root = service', 'root');
    const api = expectedName(source, 'extra.c4', 'api = ', 'api');
    const leaf = expectedName(source, 'extra.c4', 'leaf = service', 'leaf');
    const links = source['links.c4']!;
    expect(nativePath(docs.get('links.c4')!, links.indexOf('root.api.leaf') + 'root.api.'.length)).toEqual([root, api, leaf]);
    expect(nativePath(docs.get('links.c4')!, links.indexOf('of root.api') + 'of root.'.length)).toEqual([root, api]);
    expect(nativePath(docs.get('links.c4')!, links.indexOf('instanceOf root.api') + 'instanceOf root.'.length)).toEqual([root, api]);
    const { elements } = await buildLikeC4Model(source);
    expect(elements['root.api']?.title).toBe('Title');
    expect(plainText(elements['root.api']?.summary)).toBe('Summary');
    expect(elements['root.api']?.technology).toBe('Tech');
  }
  expect(mutator.getElement('root.api')).toMatchObject({ kind: 'storage', title: 'Title' });
  expect(mutator.getElement('root.api.leaf')?.kind).toBe('service');
});

it.each([
  { path: 'missing', declarations: 'root = service' },
  { path: 'root', declarations: 'root = service root = service' },
  { path: 'root.branch', declarations: 'root = service { branch = service } root = service' },
  { path: 'root.branch.leaf', declarations: 'root = service { branch = service { leaf = service } branch = service }' },
])('R1 refuses updates to a child of an unproved extension path $path', ({ path, declarations }) => {
  const files = {
    'model.c4': spec + `model { ${declarations} }`,
    'children.c4': `model { local = service peer = service local -> peer extend ${path} { api = service } }`,
  };
  expect(generation(files).catalogue.entries()).toContainEqual(expect.objectContaining({
    file: 'children.c4', role: 'relationship-endpoint', text: 'peer', target: { model: 'peer' },
  }));
  const mutator = LikeC4Mutator.fromFiles(files);
  expectRefusal(mutator, () => mutator.updateElement(`${path}.api`, { kind: 'storage' }), 'fqn');
  expectRefusal(mutator, () => mutator.updateElement(`${path}.api`, { kind: 'service' }), 'fqn');
});

it('R1 updates a child through a unique extension despite an earlier unrelated broken extension', () => {
  const files = {
    'model.c4': spec + 'model { root = service { branch = service } }',
    'children.c4': 'model { extend missing { spare = service } extend root.branch { api = service } }',
  };
  const before = generation(files).catalogue.entries().filter(entry => entry.role === 'extend-element-target');
  expect(before.map(({ text, target }) => [text, target])).toEqual([
    ['missing', undefined], ['root.branch', { model: 'root.branch' }],
  ]);
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateElement('root.branch.api', { kind: 'storage' }).changedFiles).toEqual(['children.c4']);
  expect(mutator.serialize()).toEqual({ ...files, 'children.c4': files['children.c4'].replace('api = service', 'api = storage') });
  expect(mutator.getElement('root.branch.api')?.kind).toBe('storage');
});

it('K02 preserves the exact configured import and deployment chain and updates provider defaults', async () => {
  const files = {
    'provider/model.c4': `specification {
  tag first
  tag second
  element service { #first; summary 'First'; style { color blue } }
  element storage {
    #second;
    summary 'Second';
    description 'Stored';
    technology 'SQL';
    link https://example.com/new 'New';
    style { color green }
  }
}
model { remote = service 'Own title' { leaf = service } }
`,
    'consumer/a.c4': "import remote from 'provider'\nspecification { element service deploymentNode zone }\n" +
      'model { client = service client -> remote.leaf }\n' +
      'deployment { zone prod { zone vm { replica = instanceOf remote } } }\n',
    'shared/b.c4': "import remote from 'provider'\nmodel { client -> remote.leaf }\n" +
      'deployment { extend prod.vm { zone spare } prod.vm.spare -> prod.vm.replica.leaf }\n',
  };
  const workspace = await open(files);
  const provider = workspace.bind('provider');
  expect(workspace.bind('consumer').getDeploymentInstance('prod.vm.replica')).toMatchObject({ summary: 'First' });
  expect(provider.updateElement('remote', { kind: 'storage' }).changedFiles).toEqual(['provider/model.c4']);
  const after = provider.serialize();
  expect(after).toEqual({
    ...files, 'provider/model.c4': files['provider/model.c4']!.replace('remote = service', 'remote = storage'),
  });
  const updatedWorkspace = await open(after);
  for (const [source, configured] of [[files, workspace], [after, updatedWorkspace]] as const) {
    const docs = await nativeDocuments(source);
    const providerName = expectedName(source, 'provider/model.c4', 'remote = ', 'remote');
    const leaf = expectedName(source, 'provider/model.c4', 'leaf = service', 'leaf');
    const prod = expectedName(source, 'consumer/a.c4', 'zone prod', 'prod');
    const vm = expectedName(source, 'consumer/a.c4', 'zone vm', 'vm');
    const replica = expectedName(source, 'consumer/a.c4', 'replica = instanceOf', 'replica');
    const importA = expectedName(source, 'consumer/a.c4', 'import remote', 'remote');
    const importB = expectedName(source, 'shared/b.c4', 'import remote', 'remote');
    const a = source['consumer/a.c4']!;
    const b = source['shared/b.c4']!;
    expect(nativePath(docs.get('consumer/a.c4')!, a.indexOf('remote.leaf') + 'remote.'.length)).toEqual([importA, providerName, leaf]);
    expect(nativePath(docs.get('shared/b.c4')!, b.indexOf('remote.leaf') + 'remote.'.length)).toEqual([importB, providerName, leaf]);
    expect(nativePath(docs.get('consumer/a.c4')!, a.indexOf('instanceOf remote') + 'instanceOf '.length)).toEqual([importA, providerName]);
    expect(nativePath(docs.get('shared/b.c4')!, b.indexOf('extend prod.vm') + 'extend prod.'.length)).toEqual([prod, vm]);
    expect(nativePath(docs.get('shared/b.c4')!, b.indexOf('prod.vm.replica.leaf') + 'prod.vm.replica.'.length)).toEqual([prod, vm, replica, leaf]);

    const catalogue = consumerCatalogue(configured);
    for (const { file, text, role, target, names } of [
      {
        file: 'consumer/a.c4', text: 'remote.leaf', role: 'relationship-endpoint',
        target: { model: '@provider.remote.leaf' }, names: [importA, leaf],
      },
      {
        file: 'shared/b.c4', text: 'remote.leaf', role: 'relationship-endpoint',
        target: { model: '@provider.remote.leaf' }, names: [importB, leaf],
      },
      {
        file: 'consumer/a.c4', text: 'remote', role: 'instance-of',
        target: { model: '@provider.remote' }, names: [importA, providerName],
      },
      {
        file: 'shared/b.c4', text: 'prod.vm.replica.leaf', role: 'deployment-relationship-endpoint',
        target: { deployment: 'prod.vm.replica', element: '@provider.remote.leaf' }, names: [prod, vm, replica, importA, leaf],
      },
    ]) {
      const sites = catalogue.entries().filter(entry => entry.file === file && entry.text === text && entry.role === role);
      expect(sites).toHaveLength(1);
      expect(sites[0]!.target).toEqual(target);
      expect(physicalNames(catalogue, sites[0]!)).toEqual(names);
    }
  }
  const consumer = updatedWorkspace.bind('consumer');
  const nextDefaults = { title: 'Own title', summary: 'Second', description: 'Stored', technology: 'SQL',
    tags: ['second'], style: { color: 'green' }, links: [{ url: 'https://example.com/new', label: 'New' }] };
  expect(provider.getElement('remote')).toMatchObject({ kind: 'storage', ...nextDefaults });
  expect(consumer.getElement('@provider.remote')).toMatchObject({ kind: 'storage', ...nextDefaults });
  expect(consumer.getDeploymentInstance('prod.vm.replica')).toMatchObject(nextDefaults);
  expect(consumer.getElement('client')?.kind).toBe('service');
});

it.each([
  {
    file: 'consumer/views.c4', text: 'remote.absent.deep', prefix: 'remote',
    source: "import remote from 'provider'\nviews { view broken of remote.absent.deep { include * } }\n",
    target: { model: '@provider.remote' },
  },
  {
    file: 'shared/b.c4', text: 'prod.replica.absent', prefix: 'prod.replica',
    source: 'views { deployment view broken { include prod.replica.absent } }\n',
    target: { deployment: 'prod.replica' },
  },
])('K02 refuses a provider kind change through the unresolved consumer path $text', async ({ file, text, prefix, source, target }) => {
  const files = {
    'provider/model.c4': spec + 'model { remote = service }\n',
    'consumer/a.c4': "import remote from 'provider'\n" + spec +
      'deployment { zone prod { replica = instanceOf remote } }\n',
    [file]: source,
  };
  const workspace = await open(files);
  const catalogue = consumerCatalogue(workspace);
  const sites = catalogue.entries().filter(entry => entry.file === file && entry.text === text);
  expect(sites).toHaveLength(1);
  expect(sites[0]!.target).toBeUndefined();
  expect(catalogue.resolveAt(sites[0]!.place, prefix)).toEqual(target);
  expect(workspace.bind('consumer').getDeploymentInstance('prod.replica')?.element).toBe('@provider.remote');
  expectReferenceRefusal(workspace.bind('provider'), 'remote', 'consumer', file, text);
});

it('K02 allows a provider kind change with the same unresolved spelling in a peer without an import', async () => {
  const providerFile = 'provider/model.c4';
  const peerFile = 'peer/views.c4';
  const text = 'remote.absent.deep';
  const files = { [providerFile]: spec + 'model { remote = service }\n',
    [peerFile]: `views { view broken of ${text} { include * } }\n` };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    ...configs, 'peer/likec4.config.json': '{"name":"peer"}',
  } });
  expect(workspace.select('peer').files).toEqual([peerFile]);
  expect(workspace.bind('peer').listImports()).toEqual([]);
  expect(await linkedCatalogueReferences(files, { projects: ['provider', 'peer'] })).toContainEqual(expect.objectContaining({
    file: peerFile, role: 'view-of', text, target: null,
  }));
  const provider = workspace.bind('provider');
  expect(provider.updateElement('remote', { kind: 'storage' }).changedFiles).toEqual([providerFile]);
  expect(provider.getElement('remote')?.kind).toBe('storage');
  expect(provider.serialize()).toEqual({ ...files, [providerFile]: files[providerFile].replace('remote = service', 'remote = storage') });
});

it.each([
  { provider: 'provider', item: 'remote', protects: true },
  { provider: 'provider', item: 'missing', protects: false },
  { provider: 'peer', item: 'remote', protects: false },
])('K02 checks the provider and root of an unresolved import $item from $provider', async ({ provider, item, protects }) => {
  const model = 'provider/model.c4';
  const file = 'consumer/a.c4';
  const files = {
    [model]: spec + 'model { remote = service { branch = service } remote = service }\n',
    [file]: `import { ${item}, spare } from '${provider}'\n`,
    'peer/model.c4': spec + 'model { spare = service }\n',
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    ...configs, 'peer/likec4.config.json': '{"name":"peer"}',
  } });
  const editing = workspace.bind('provider');
  expect(editing.validate()).toEqual([]);
  expect(editing.getElement('remote.branch')?.kind).toBe('service');
  expect(workspace.bind('consumer').listImports().flatMap(declaration => declaration.items)).toContainEqual(
    expect.objectContaining({ name: item, target: null }),
  );
  if (protects) {
    expectReferenceRefusal(editing, 'remote.branch', 'consumer', file, item);
  } else {
    expect(editing.updateElement('remote.branch', { kind: 'storage' }).changedFiles).toEqual([model]);
    expect(editing.getElement('remote.branch')?.kind).toBe('storage');
    expect(editing.serialize()).toEqual({ ...files, [model]: files[model].replace('branch = service', 'branch = storage') });
  }
});

it('K03 recomputes kind, inherited tag, style and rank rules without rewriting them', async () => {
  const files = { 'model.c4': `specification {
  tag first
  element service { #first }
  element neutral
  element storage { style { color green } }
}
model { item = service steady = neutral second = neutral }
views {
  view byKind { include steady, element.kind = service }
  view byTag { include steady, element.tag = #first }
  view styled {
    include *
    style element.kind = service { color red }
    rank same { element.kind = service, steady, second }
  }
}
` };
  const before = await computedViews(files);
  expect(before.byKind?.nodes).toEqual(expect.arrayContaining(['item', 'steady']));
  expect(before.byTag?.nodes).toEqual(expect.arrayContaining(['item', 'steady']));
  expect(before.styled?.nodeDetails.item?.color).toBe('red');
  expect(before.styled?.ranks).toContainEqual({ type: 'same', nodes: expect.arrayContaining(['item', 'steady', 'second']) });
  const mutator = LikeC4Mutator.fromFiles(files);
  mutator.updateElement('item', { kind: 'storage' });
  const after = mutator.serialize();
  expect(after).toEqual({ 'model.c4': files['model.c4'].replace('item = service', 'item = storage') });
  const computed = await computedViews(after);
  expect(computed.byKind?.nodes).toEqual(['steady']);
  expect(computed.byTag?.nodes).toEqual(['steady']);
  expect(computed.styled?.nodeDetails.item?.color).toBe('green');
  expect(computed.styled?.ranks).toEqual([{ type: 'same', nodes: expect.arrayContaining(['steady', 'second']) }]);
  expect(computed.styled?.ranks[0]?.nodes).not.toContain('item');
});

it.each([
  { label: 'same file', files: { 'a.c4': spec + 'model { root = service root = service }' }, fqn: 'root' },
  { label: 'different files', files: { 'a.c4': spec + 'model { root = service }', 'b.c4': 'model { root = service }' }, fqn: 'root' },
  { label: 'extension', files: { 'a.c4': spec + 'model { root = service { api = service } extend root { api = service } }' }, fqn: 'root.api' },
])('K04 rejects ambiguous declarations in $label before a same-kind no-op', ({ files, fqn }) => {
  const mutator = LikeC4Mutator.fromFiles(files as Record<string, string>);
  expectRefusal(mutator, () => mutator.updateElement(fqn, { kind: 'service' }), 'fqn');
});

it.each([false, true])('K04 rejects protected or imported-only declarations in either file order (%s)', async (reverse) => {
  const files = Object.fromEntries([
    ['provider/model.c4', spec + 'model { remote = service }'],
    ['consumer/a.c4', "import remote from 'provider'\n" + spec + 'model { local = service }'],
    ['shared/b.c4', 'model { protectedApp = service local = service }'],
  ]);
  const sources = reverse ? Object.fromEntries(Object.entries(files).reverse()) : files;
  const consumer = (await open(sources)).bind('consumer');
  for (const fqn of ['local', 'protectedApp', '@provider.remote']) {
    expectRefusal(consumer, () => consumer.updateElement(fqn, { kind: 'service' }), 'fqn');
  }
});

it.each([
  ['absent', '', 'absentKind'],
  ['deployment-only', 'deploymentNode machine', 'machine'],
  ['duplicate of current kind', 'element service', 'service'],
  ['duplicate new kind', 'element storage element storage', 'storage'],
])('K05 refuses a %s requested kind', (_label, declarations, kind) => {
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': `specification { element service ${declarations} } model { app = service }` });
  expectRefusal(mutator, () => mutator.updateElement('app', { kind }), 'kind');
});

it('K05 counts kinds in the selected project before identifying a no-op', async () => {
  const files = {
    'provider/model.c4': 'specification { element service element foreign } model { remote = foreign }',
    'consumer/a.c4': spec + 'model { client = service }',
  };
  const consumer = (await open(files)).bind('consumer');
  expectRefusal(consumer, () => consumer.updateElement('client', { kind: 'foreign' }), 'kind');
  expect(consumer.updateElement('client', { kind: 'service' }).changedFiles).toEqual([]);
  expect(consumer.serialize()).toEqual(files);
});

it('K05 validates kind before an unknown selector and retains a legacy title update with an extra key', () => {
  const source = spec + "model { app = service 'Own title' }\n";
  const files = { 'model.c4': source };
  const mutator = LikeC4Mutator.fromFiles(files);
  expectRefusal(mutator, () => mutator.updateElement('missing', { kind: 'bad.kind' }), 'kind');
  const legacy = { file: 'model.c4', title: 'Renamed' };
  expect(mutator.updateElement('app', legacy).changedFiles).toEqual(['model.c4']);
  expect(mutator.serialize()).toEqual({ 'model.c4': source.replace('Own title', 'Renamed') });
  expect(mutator.getElement('app')).toMatchObject({ kind: 'service', title: 'Renamed' });
});

it.each([false, true])('K06 refuses an unresolved affected site in flat or configured scope (%s)', async (configured) => {
  const folder = configured ? 'provider/' : '';
  const file = folder + 'views.c4';
  const files = { [folder + 'model.c4']: spec + 'model { app = service }\n',
    [file]: 'views { view broken of app.absent { include * } }\n' };
  const links = await linkedCatalogueReferences(files, configured ? { projects: ['provider'] } : {});
  expect(links).toContainEqual(expect.objectContaining({ file, role: 'view-of', text: 'app.absent', target: null }));
  const mutator = configured ? (await open(files)).bind('provider') : LikeC4Mutator.fromFiles(files);
  expectReferenceRefusal(mutator, 'app', configured ? 'provider' : 'default', file, 'app.absent');
});

it('K06 rejects syntax remaining in a changed document and allows an unrelated semantic diagnostic', async () => {
  const declaration = "app = service 'Own title' { other = service }";
  const source = spec + `model { ${declaration} }\n`;
  const malformed = { 'model.c4': source + '}\n' };
  const withSyntax = LikeC4Mutator.fromFiles(malformed);
  expect(withSyntax.validate().length).toBeGreaterThan(0);
  expect(withSyntax.getElement('app')).toMatchObject({ kind: 'service', title: 'Own title' });
  expectRefusal(withSyntax, () => withSyntax.updateElement('app', { kind: 'storage' }), 'kind');
  expectRefusal(withSyntax, () => withSyntax.updateElement('app', { kind: 'service', title: 'Changed' }), 'kind');
  expect(withSyntax.updateElement('app', { kind: 'service', title: 'Own title' }).changedFiles).toEqual([]);
  expect(withSyntax.serialize()).toEqual(malformed);

  const view = 'views { view broken of missing.absent { include * } }\n';
  const declarationStart = source.indexOf(declaration);
  const offset = declarationStart + 'app = service '.length;
  const file = 'views.c4';
  const diagnostic = { file, text: 'missing.absent', offset, target: null };
  const files = { 'model.c4': source, [file]: view.padStart(view.length + offset - view.indexOf(diagnostic.text)) };
  expect(offset + diagnostic.text.length).toBeLessThanOrEqual(declarationStart + declaration.length);
  const before = await linkedCatalogueReferences(files);
  expect(before).toContainEqual(expect.objectContaining(diagnostic));
  const semantic = LikeC4Mutator.fromFiles(files);
  expect(semantic.updateElement('app', { kind: 'storage' }).changedFiles).toEqual(['model.c4']);
  expect(semantic.serialize()).toEqual({ ...files, 'model.c4': source.replace('app = service', 'app = storage') });
  expect(await linkedCatalogueReferences(semantic.serialize())).toContainEqual(expect.objectContaining(diagnostic));
  expect(semantic.getElement('app')?.kind).toBe('storage');
});

it('K06 rejects an affected strict extension in another file', async () => {
  const file = 'extension.c4';
  const text = 'root.branch.absent';
  const files = { 'model.c4': spec + 'model { root = service { branch = service } }\n',
    [file]: `model { extend ${text} { child = service } }\n` };
  const built = generation(files).catalogue;
  const sites = built.entries().filter(entry => entry.file === file && entry.role === 'extend-element-target');
  expect(sites).toHaveLength(1);
  expect(sites[0]).toMatchObject({ text, target: undefined });
  expect(built.resolveAt(sites[0]!.place, 'root.branch')).toEqual({ model: 'root.branch' });
  expect(await linkedCatalogueReferences(files)).toContainEqual(expect.objectContaining({ file, text, target: null }));
  expectReferenceRefusal(LikeC4Mutator.fromFiles(files), 'root.branch', 'default', file, text);
});

it('K06 protects an unresolved path written with the short name of an affected logical descendant', () => {
  const file = 'views.c4';
  const text = 'workload.absent';
  const files = { 'model.c4': spec + 'model { root = service { branch = service { workload = service } } }\n',
    [file]: `views { view broken of ${text} { include * } }\n` };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.getElement('root.branch.workload')?.kind).toBe('service');
  const catalogue = generation(files).catalogue;
  const sites = catalogue.entries().filter(entry => entry.file === file && entry.role === 'view-of');
  expect(sites).toHaveLength(1);
  expect(sites[0]).toMatchObject({ text, target: undefined });
  expect(catalogue.resolveAt(sites[0]!.place, 'workload')).toBeUndefined();
  expectReferenceRefusal(mutator, 'root.branch', 'default', file, text);
});

it.each([
  {
    role: 'predicate-item', text: 'unrelated.absent',
    source: 'deployment { zone unrelated }\nviews { deployment view broken { include unrelated.absent } }\n',
  },
  {
    role: 'navigate-to', text: 'app',
    source: 'model { other = service peer = service other -> peer { navigateTo app } }\n',
  },
])('K06 keeps an unrelated unresolved $role during a kind change', async ({ role, text, source }) => {
  const file = 'unrelated.c4';
  const files = { 'model.c4': spec + 'model { app = service }\n', [file]: source };
  const diagnostic = expect.objectContaining({ file, role, text, target: null });
  expect(await linkedCatalogueReferences(files)).toContainEqual(diagnostic);
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateElement('app', { kind: 'storage' }).changedFiles).toEqual(['model.c4']);
  expect(mutator.serialize()).toEqual({ ...files, 'model.c4': spec + 'model { app = storage }\n' });
  expect(await linkedCatalogueReferences(mutator.serialize())).toContainEqual(diagnostic);
});

it('K07 reassigns deployment node kinds and retains instance and namespace validation', () => {
  const files = { 'model.c4': spec + 'specification { deploymentNode vm }\n' +
    'model { app = service } deployment { zone host { replica = instanceOf app } }' };
  const mutator = LikeC4Mutator.fromFiles(files);
  expectRefusal(mutator, () => mutator.updateDeploymentNode('host', { kind: 'storage', title: 'Refused' }), 'kind');
  const patch = { kind: 'vm', title: 'Reassigned' };
  expectRefusal(mutator, () => mutator.updateDeploymentInstance('host.replica', patch), 'kind');
  expect(mutator.updateDeploymentNode('host', patch).changedFiles).toEqual(['model.c4']);
  expect(mutator.getDeploymentNode('host')).toMatchObject({ kind: 'vm', title: 'Reassigned' });
  mutator.updateDeploymentNode('host', { title: 'Changed' });
  mutator.updateDeploymentInstance('host.replica', { title: 'Changed' });
  expect(mutator.getDeploymentNode('host')?.title).toBe('Changed');
  expect(mutator.getDeploymentInstance('host.replica')?.title).toBe('Changed');
});

it('K08 refuses a native-resolved navigation with ambiguous physical view identity', async () => {
  const origin = 'provider/model.c4';
  const other = 'provider/other.c4';
  const source = spec + 'views { dynamic view trace { traveler -> endpoint } }\n' +
    'model { endpoint = service traveler = service { -> endpoint { navigateTo trace } } }\n';
  const duplicate = 'views { dynamic view trace { endpoint -> traveler } }\n';
  const files = { [origin]: source, [other]: duplicate };
  const native = await nativeDocuments(files);
  for (const file of [origin, other]) {
    const views = AstUtils.streamAllContents(native.get(file)!.parseResult.value).filter(node => node.$type === 'DynamicView').toArray();
    expect(views).toHaveLength(1);
    expect(nativeName(views[0]!, 'name')).toEqual(expectedName(files, file, 'view trace', 'trace'));
  }
  const nav = { file: origin, role: 'navigate-to', text: 'trace', target: { view: 'trace' },
    offset: source.indexOf('navigateTo trace') + 'navigateTo '.length };
  expect(await linkedCatalogueReferences(files, { projects: ['provider'] })).toContainEqual(expect.objectContaining(nav));
  const provider = (await open(files)).bind('provider');
  expectRefusal(provider, () => provider.updateElement('traveler', { kind: 'storage' }), 'kind');

  const unique = (await open({ [origin]: source })).bind('provider');
  expect(unique.updateElement('traveler', { kind: 'storage' }).changedFiles).toEqual([origin]);
  expect(await linkedCatalogueReferences(unique.serialize(), { projects: ['provider'] })).toContainEqual(expect.objectContaining(nav));
});

function generation(files: Record<string, string>) {
  const parser = new C4Parser();
  const docs = Object.entries(files).map(([file, source]) => ({ file, ast: parser.parse(source).ast }));
  const deployments = new DeploymentIndex(docs);
  const catalogue = buildReferenceCatalogue(new WorkspaceIndex(docs), deployments, new ViewIndex(docs));
  return { catalogue, snapshot: takeReferenceSnapshot(catalogue, deployments) };
}

it('K09 required site comparison rejects missing sites, changed physical targets and missing carry', async () => {
  const before = { 'spec.c4': spec, 'original.c4': 'model { app = service }', 'site.c4': 'views { view chosen of app { include * } }' };
  const moved = { 'spec.c4': spec, 'alternate.c4': before['original.c4'], 'site.c4': before['site.c4'] };
  const removed = { ...before, 'site.c4': 'views { view chosen { include * } }' };
  const targetRemoved = { 'spec.c4': spec, 'site.c4': before['site.c4'] };
  const original = await linkedCatalogueReferences(before, { declarationLocations: true });
  const alternate = await linkedCatalogueReferences(moved, { declarationLocations: true });
  const ref = { file: 'site.c4', role: 'view-of', text: 'app', offset: before['site.c4'].indexOf('app') };
  expect(original).toContainEqual(expect.objectContaining({ ...ref, target: { model: 'app' }, declaration: { file: 'original.c4', offset: 8 } }));
  expect(alternate).toContainEqual(expect.objectContaining({ ...ref, target: { model: 'app' }, declaration: { file: 'alternate.c4', offset: 8 } }));
  expect(await linkedCatalogueReferences(removed)).toEqual([]);
  const old = generation(before);
  const required = (entry: { file: string; offset: number }) => entry.file === ref.file && entry.offset === ref.offset;
  const unresolved = generation(targetRemoved);
  const initialSites = old.snapshot.records.filter(record => required(record.entry));
  const unresolvedSites = unresolved.snapshot.records.filter(record => required(record.entry));
  expect(initialSites).toHaveLength(1);
  expect(initialSites[0]!.entry).toMatchObject({ ...ref, target: { model: 'app' } });
  expect(unresolvedSites).toHaveLength(1);
  expect(unresolvedSites[0]!.entry).toMatchObject(ref);
  expect(unresolvedSites[0]!.target).toBeUndefined();
  expect(changedRequiredReference(old, unresolved, carryUnchanged, required)).toBe(initialSites[0]);
  for (const after of [generation(moved), generation(removed)]) {
    expect(changedRequiredReference(old, after, carryUnchanged, required)?.entry).toMatchObject(ref);
  }
  expect(changedRequiredReference(old, old, location => location.file === ref.file ? undefined : location, required)?.entry).toMatchObject(ref);
  expect(changedRequiredReference(old, old, carryUnchanged, required)).toBeUndefined();
  expect(changedRequiredReference(old, generation(removed), carryUnchanged, required, entry =>
    required(entry) && entry.end === ref.offset + 'app'.length)).toBeUndefined();
});

it('K09 reports a required site when only its intermediate deployment declaration cannot be carried', async () => {
  const file = 'model.c4';
  const files = { [file]: spec + 'model { app = service { leaf = service } }\n' +
    'deployment { zone prod { zone vm { replica = instanceOf app } } zone peer peer -> prod.vm.replica.leaf }\n' };
  const text = 'prod.vm.replica.leaf';
  const role = 'deployment-relationship-endpoint';
  const target = { deployment: 'prod.vm.replica', element: 'app.leaf' };
  expect(await linkedCatalogueReferences(files)).toContainEqual(expect.objectContaining({ file, text, role, target }));

  const old = generation(files);
  const after = generation(files);
  const required = (entry: CatalogueEntry) => entry.file === file && entry.text === text && entry.role === role;
  const sites = old.snapshot.records.filter(record => required(record.entry));
  expect(sites).toHaveLength(1);
  const site = sites[0]!;
  expect(site.entry.target).toEqual(target);
  const vm = expectedName(files, file, 'zone vm', 'vm');
  expect(physicalNames(old.catalogue, site.entry)).toEqual([
    expectedName(files, file, 'zone prod', 'prod'),
    vm,
    expectedName(files, file, 'replica = instanceOf', 'replica'),
    expectedName(files, file, 'leaf = service', 'leaf'),
  ]);
  expect(changedRequiredReference(old, after, carryUnchanged, required)).toBeUndefined();
  const withoutVm: CarryReferenceLocation = location =>
    location.file === vm.file && location.range.offset === vm.start && location.range.end === vm.end ? undefined : location;
  expect(changedRequiredReference(old, after, withoutVm, required)).toBe(site);
});
