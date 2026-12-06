import { expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Workspace } from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

const a = 'app/a.c4';
const b = 'app/b.c4';
const provider = 'provider/model.c4';
const loose = 'loose.c4';
const configs = {
  'app/likec4.config.json': '{name:"app"}',
  'provider/likec4.config.json': '{name:"provider"}',
};
const configuredProjects = [
  { root: 'app', config: { name: 'app' }, members: [a, b] },
  { root: 'provider', config: { name: 'provider' }, members: [provider] },
];
const base = {
  [a]: 'specification { element service }\nmodel { client = service }\n',
  [b]: 'model {}\n',
  [provider]: 'specification { element service }\nmodel {\n  peer = service\n  remote = service { leaf = service }\n}\n',
  [loose]: 'specification { element service }\nmodel { helper = service }\n',
};

it('I01 edits one source occurrence and keeps the other file linked', async () => {
  const first = `import { peer, /* neighbor */ remote } from "provider"\n// keep model\n${base[a]}`.replaceAll('\n', '\r\n');
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: { ...base, [a]: first }, configs })).bind('app');
  const valid = () => expectValidLikeC4(app.serialize(), { configuredProjects });

  expect(app.addImport({ project: 'provider', name: 'remote', file: b })).toEqual({ changedFiles: [b] });
  await valid();
  app.addRelationship('client', '@provider.remote.leaf', 'use', { file: b });
  await valid();
  expect(app.addImport({ project: 'default', name: 'helper', file: b, form: 'list' })).toEqual({ changedFiles: [b] });
  await valid();
  expect(app.listImports().find(({ project }) => project === 'default')).toMatchObject({
    form: 'list', items: [{ name: 'helper', target: { fqn: '@default.helper' } }],
  });
  expect(app.removeImport({ project: 'default', name: 'helper', file: b })).toEqual({ changedFiles: [b] });
  await valid();
  expect(app.serialize()[b]).not.toContain('helper');

  expect(app.removeImport({ project: 'provider', name: 'remote', file: a })).toEqual({ changedFiles: [a] });
  await valid();
  expect(app.serialize()[a]).toBe(first.replace('peer, /* neighbor */ remote', 'peer /* neighbor */ '));
  expect(app.getRelationships({ sourceFqn: 'client' }).map(({ targetFqn }) => targetFqn)).toEqual(['@provider.remote.leaf']);
  const links = await linkedCatalogueReferences(app.serialize(), { configuredProjects });
  expect(links.find(ref => ref.file === b && ref.text === 'remote.leaf')?.target).toEqual({ model: 'remote.leaf' });

  app.removeImport({ project: 'provider', name: 'peer', file: a });
  await valid();
  expect(app.serialize()[a]).toBe(`/* neighbor */\n// keep model\n${base[a]}`.replaceAll('\n', '\r\n'));
  app.removeRelationship('client', '@provider.remote.leaf');
  await valid();
  app.removeImport({ project: 'provider', name: 'remote', file: b });
  await valid();
  expect(app.listImports()).toEqual([]);
  expect(app.serialize()[provider]).toBe(base[provider]);
});

it('C1 keeps the declaration after a removed import with inner comments', async () => {
  const head = 'specification { element service }\n';
  const tail = ' model { client = service }\nviews { view kept { include client } }\n';
  const source = `${head}import { /* block */ peer // line\n} from 'provider'${tail}`.replaceAll('\n', '\r\n');
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: { ...base, [a]: source }, configs })).bind('app');
  expect(app.removeImport({ project: 'provider', name: 'peer', file: a })).toEqual({ changedFiles: [a] });
  expect(app.serialize()[a]).toBe(`${head}/* block */\n// line\n${tail}`.replaceAll('\n', '\r\n'));
  expect(app.getElement('client')?.fqn).toBe('client');
  await expectValidLikeC4(app.serialize(), { configuredProjects });
});

it.each([
  {
    name: 'a list with an internal terminator after a comment',
    before: "import {\n  peer /* after peer */; // list terminator\n} from 'provider'; // declaration terminator\n",
    after: "import {\n  peer /* after peer */, remote; // list terminator\n} from 'provider'; // declaration terminator\n",
    names: ['peer', 'remote'],
  },
  {
    name: 'a list with its terminator next to an identifier',
    before: "import {\n  peer; // list terminator\n} from 'provider'\n",
    after: "import {\n  peer, remote; // list terminator\n} from 'provider'\n",
    names: ['peer', 'remote'],
  },
  {
    name: 'a list with two entries and only a declaration terminator',
    before: "import { peer, spare } from 'provider';\n",
    after: "import { peer, spare, remote } from 'provider';\n",
    names: ['peer', 'spare', 'remote'],
  },
])('W1 appends an import to $name', async ({ before, after, names }) => {
  const providerModel = base[provider].replace('peer = service', 'peer = service\n  spare = service');
  const files = { ...base, [a]: before + base[a], [provider]: providerModel };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(app.addImport({ project: 'provider', name: 'remote', file: a })).toEqual({ changedFiles: [a] });
  expect(app.serialize()[a]).toBe(after + base[a]);
  expect(app.listImports()).toMatchObject([{
    form: 'list', items: names.map(name => ({ name, target: { fqn: `@provider.${name}` } })),
  }]);
  await expectValidLikeC4(app.serialize(), { configuredProjects });
  const linked = await linkedCatalogueReferences(app.serialize(), { configuredProjects });
  expect(linked.filter(ref => ref.file === a && ref.role === 'global-or-import').map(ref => ref.target))
    .toEqual(names.map(name => ({ model: name })));
});

it('I01 appends an explicit bare import after an unterminated source line', async () => {
  const source = `import { peer } from 'provider'\n${base[a]}// keep this comment`;
  const files = { ...base, [a]: source };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(app.addImport({ project: 'provider', name: 'remote', file: a, form: 'single' })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual({ ...files, [a]: `${source}\nimport remote from 'provider'\n` });
  expect(app.listImports()).toMatchObject([
    { form: 'list', items: [{ name: 'peer' }] },
    { form: 'single', items: [{ name: 'remote', target: { fqn: '@provider.remote' } }] },
  ]);
  await expectValidLikeC4(app.serialize(), { configuredProjects });
});

it.each([
  { clause: '{peer,remote}', removed: 'peer', retained: 'remote', preserved: '// model follows' },
  { clause: '{peer,remote}', removed: 'remote', retained: 'peer', preserved: '// model follows' },
  { clause: '{\n  peer, // keep this comment\n  remote\n}', removed: 'peer', retained: 'remote', preserved: '// keep this comment' },
])('I01 removes $removed from $clause without losing the neighboring import or comment', async ({ clause, removed, retained, preserved }) => {
  const files = { ...base, [a]: `import ${clause} from 'provider'\n// model follows\n${base[a]}` };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(app.removeImport({ project: 'provider', name: removed, file: a })).toEqual({ changedFiles: [a] });
  expect(app.listImports()).toMatchObject([{ items: [{ name: retained, target: { fqn: `@provider.${retained}` } }] }]);
  expect(app.serialize()[a]).toContain(preserved);
  expect(app.serialize()[b]).toBe(files[b]);
  await expectValidLikeC4(app.serialize(), { configuredProjects });
});

it('W1 rejects an append to a recovered import list without its closing brace', async () => {
  const files = { ...base, [a]: `import { peer from 'provider'\n${base[a]}` };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(app.listImports()[0]).toMatchObject({ form: 'list', project: 'provider', items: [{ name: 'peer' }] });
  expect(() => app.addImport({ project: 'provider', name: 'remote', file: a }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'file' }));
  expect(app.serialize()).toEqual(files);
});

it('I02 rejects collisions, unavailable roots and removal of a live binding atomically', async () => {
  const source = `import { remote } from 'provider'\n${base[a].replace('client = service', 'client = service\n  client -> remote.leaf')}`;
  const files = {
    ...base,
    [a]: source,
    [b]: "import remote from 'provider'\nmodel {}\n",
    [provider]: base[provider].replace('  peer = service', '  duplicate = service'),
    'provider/other.c4': 'model { duplicate = service }',
    'provider/excluded.c4': 'model { hidden = service }',
    'beta/model.c4': 'specification { element service }\nmodel { remote = service }\nviews { view overview }',
  };
  const allConfigs = {
    ...configs,
    'provider/likec4.config.json': '{name:"provider",exclude:["**/excluded.c4"]}',
    'beta/likec4.config.json': '{name:"beta"}',
  };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: allConfigs })).bind('app');
  const before = app.serialize();
  for (const [project, name, field] of [
    ['provider', 'remote', 'name'], ['beta', 'remote', 'name'], ['unknown', 'remote', 'project'],
    ['app', 'client', 'project'], ['provider', 'leaf', 'name'], ['provider', 'missing', 'name'],
    ['provider', 'hidden', 'name'], ['provider', 'duplicate', 'name'], ['beta', 'overview', 'name'],
  ]) {
    expect(() => app.addImport({ project: project!, name: name!, file: a, form: 'single' }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
    expect(app.serialize()).toEqual(before);
  }
  const live = app.listImports()[0]!.items[0]!;
  expect(live.target?.fqn).toBe('@provider.remote');
  expect(() => app.removeImport({ project: 'provider', name: 'remote' })).toThrow(expect.objectContaining({ field: 'name' }));
  expect(() => app.removeImport({ address: live.address })).toThrow(expect.objectContaining({
    name: 'InvalidWriteError', field: 'address', related: [expect.objectContaining({ file: a, line: 4 })],
  }));
  expect(app.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.leaf');
  expect(app.serialize()).toEqual(before);

  const repeated = `import remote from 'provider'\n${source}`;
  const duplicate = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: { ...files, [a]: repeated }, configs: allConfigs })).bind('app');
  expect(duplicate.listImports().filter(item => item.file === a).map(item => item.items[0]?.target?.fqn))
    .toEqual(['@provider.remote', '@provider.remote']);
  expect(() => duplicate.removeImport({ address: duplicate.listImports()[0]!.items[0]!.address }))
    .toThrow(expect.objectContaining({ field: 'address', related: [expect.objectContaining({ file: a, line: 5 })] }));
  expect(duplicate.serialize()[a]).toBe(repeated);
});

it('I03 scopes an import address to the live file revision and selected project', async () => {
  const first = `import { peer, remote } from 'provider'\n${base[a]}`;
  const files = { ...base, [a]: first, [b]: 'model { sibling = service }\n' };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const valid = () => expectValidLikeC4(app.serialize(), { configuredProjects });
  const address = app.listImports()[0]!.items[1]!.address;
  app.updateElement('sibling', { title: 'Kept' });
  await valid();
  expect(app.removeImport({ address })).toEqual({ changedFiles: [a] });
  await valid();
  const retry = () => app.removeImport({ address });
  expect(retry).toThrow(expect.objectContaining({ field: 'address' }));
  expect(app.listImports()[0]!.items.map(({ name }) => name)).toEqual(['peer']);
  app.addImport({ project: 'provider', name: 'remote', file: a });
  await valid();
  expect(app.serialize()[a]).toBe(first);
  expect(retry).toThrow(expect.objectContaining({ field: 'address' }));

  const otherConfigs = { ...configs, 'app/likec4.config.json': '{name:"other"}' };
  const other = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: otherConfigs })).bind('other');
  const foreign = other.listImports()[0]!.items[1]!.address;
  const restored = app.serialize();
  expect(() => app.removeImport({ address: foreign })).toThrow(InvalidWriteError);
  expect(() => app.removeImport({ address: foreign })).toThrow(expect.objectContaining({ field: 'address' }));
  expect(app.serialize()).toEqual(restored);
  expect(app.removeImport({ address: app.listImports()[0]!.items[1]!.address })).toEqual({ changedFiles: [a] });
  await valid();
  expect(app.listImports()[0]!.items.map(({ name }) => name)).toEqual(['peer']);
});
