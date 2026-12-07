import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, type SourceAddress } from '../../src/index.js';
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

const bindImports = async (text: string) => (await LikeC4Workspace.fromFiles({
  rootName: 'workspace', files: { ...base, [b]: text }, configs,
})).bind('app');

it('adds and removes the sole import in a signed source without consuming the signature', async () => {
  const signed = "\uFEFFimport remote from 'provider'";

  const empty = await bindImports('\uFEFF');
  expect(empty.addImport({ project: 'provider', name: 'remote', file: b })).toEqual({ changedFiles: [b] });
  expect(empty.serialize()[b]).toBe(signed + '\n');
  expect(empty.listImports()).toMatchObject([{ file: b, items: [{ name: 'remote', target: { fqn: '@provider.remote' } }] }]);

  const populated = await bindImports(signed);
  const address = populated.listImports()[0]!.items[0]!.address;
  expect(populated.removeImport({ address })).toEqual({ changedFiles: [b] });
  expect(populated.serialize()).toEqual({ ...base, [b]: '\uFEFF' });
});

it.each([
  {
    position: 'first before a neighbor and comment', index: 0,
    source: "\uFEFFimport remote from 'provider'\r\nimport peer from 'provider'\r\n// keep\r\n",
    expected: "\uFEFFimport peer from 'provider'\r\n// keep\r\n",
  },
  {
    position: 'last without a final newline', index: 1,
    source: "\uFEFFimport peer from 'provider'\r\nimport remote from 'provider'",
    expected: "\uFEFFimport peer from 'provider'",
  },
])('removes the $position import in a signed CRLF source without changing its neighbor', async ({ source, index, expected }) => {
  const mutator = await bindImports(source);
  const removed = mutator.listImports()[index]!.items[0]!;
  expect(removed.name).toBe('remote');
  expect(mutator.removeImport({ address: removed.address }))
    .toEqual({ changedFiles: [b] });
  expect(mutator.serialize()).toEqual({ ...base, [b]: expected });
  expect(mutator.listImports()).toMatchObject([{ file: b, items: [{ name: 'peer', target: { fqn: '@provider.peer' } }] }]);
});

it('requires a fresh import address after replacing or removing only the signature', async () => {
  const payload = "import { peer, remote } from 'provider'\n";
  const files = (prefix: string) => ({ ...base, [b]: prefix + payload });
  const workspace = (prefix: string) => LikeC4Workspace.fromFiles({
    rootName: 'workspace', files: files(prefix), configs,
  });
  const signed = await workspace('\uFEFF');
  const address = signed.bind('app').listImports()[0]!.items[1]!.address;
  const freshSigned = signed.bind('app');
  expect(freshSigned.removeImport({ address })).toEqual({ changedFiles: [b] });
  expect(freshSigned.serialize()[b]).toBe("\uFEFFimport { peer } from 'provider'\n");

  for (const sample of [
    { prefix: ' ', offset: address.offset, end: address.end },
    { prefix: '', offset: address.offset - 1, end: address.end - 1 },
  ]) {
    const changed = (await workspace(sample.prefix)).bind('app');
    const current = changed.listImports()[0]!.items[1]!.address;
    expect(current).toMatchObject({ offset: sample.offset, end: sample.end });
    expect(current.fingerprint).not.toBe(address.fingerprint);
    expect(() => changed.removeImport({ address })).toThrow(
      expect.objectContaining({ name: 'InvalidWriteError', field: 'address' }),
    );
    expect(changed.serialize()).toEqual(files(sample.prefix));
    expect(changed.removeImport({ address: current })).toEqual({ changedFiles: [b] });
    expect(changed.listImports()[0]!.items).toMatchObject([{ name: 'peer', target: { fqn: '@provider.peer' } }]);
  }
});

it('I01 edits one source occurrence and keeps the other file linked', async () => {
  const first = `import { peer, /* neighbor */ remote } from "provider"\n// keep model\n${base[a]}`.replaceAll('\n', '\r\n');
  const secondProvider = 'other/model.c4';
  const scope = [...configuredProjects, { root: 'other', config: { name: 'other' }, members: [secondProvider] }];
  const files = { ...base, [a]: first, [secondProvider]: base[provider] };
  const app = (await LikeC4Workspace.fromFiles({
    rootName: 'workspace',
    files,
    configs: { ...configs, 'other/likec4.config.json': '{name:"other"}' },
  })).bind('app');
  const valid = () => expectValidLikeC4(app.serialize(), { configuredProjects: scope });

  expect(app.addImport({ project: 'other', name: 'remote', file: b })).toEqual({ changedFiles: [b] });
  await valid();
  expect(app.listImports()).toMatchObject([
    { file: a, items: [{ name: 'peer' }, { name: 'remote', target: { fqn: '@provider.remote', file: provider } }] },
    { file: b, items: [{ name: 'remote', target: { fqn: '@other.remote', file: secondProvider } }] },
  ]);
  app.addRelationship('client', '@other.remote.leaf', 'use', { file: b });
  await valid();
  expect(app.addImport({ project: 'default', name: 'helper', file: b, form: 'list' })).toEqual({ changedFiles: [b] });
  await valid();
  expect(app.listImports().find(({ project }) => project === 'default')).toMatchObject({
    form: 'list', items: [{ name: 'helper', target: { fqn: '@default.helper' } }],
  });
  expect(app.removeImport({ project: 'default', name: 'helper' })).toEqual({ changedFiles: [b] });
  await valid();
  expect(app.serialize()[b]).not.toContain('helper');

  expect(app.removeImport({ project: 'provider', name: 'remote', file: a })).toEqual({ changedFiles: [a] });
  await valid();
  expect(app.serialize()[a]).toBe(first.replace('peer, /* neighbor */ remote', 'peer /* neighbor */ '));
  expect(app.getRelationships({ sourceFqn: 'client' }).map(({ targetFqn }) => targetFqn)).toEqual(['@other.remote.leaf']);
  const links = await linkedCatalogueReferences(app.serialize(), { configuredProjects: scope, declarationLocations: true });
  expect(links.find(ref => ref.file === b && ref.text === 'remote.leaf')).toMatchObject({
    target: { model: 'remote.leaf' },
    declaration: { file: secondProvider },
  });

  app.removeImport({ project: 'provider', name: 'peer', file: a });
  await valid();
  expect(app.serialize()[a]).toBe(`/* neighbor */\n// keep model\n${base[a]}`.replaceAll('\n', '\r\n'));
  app.removeRelationship('client', '@other.remote.leaf');
  await valid();
  app.removeImport({ project: 'other', name: 'remote', file: b });
  await valid();
  expect(app.listImports()).toEqual([]);
  expect(app.serialize()[provider]).toBe(files[provider]);
  expect(app.serialize()[secondProvider]).toBe(files[secondProvider]);

  app.addElement(null, { name: 'peer', kind: 'service', file: b });
  app.addRelationship('client', 'peer', 'Local peer', { file: b });
  expect(app.addImport({ project: 'provider', name: 'peer', file: b, form: 'single' })).toEqual({ changedFiles: [b] });
  expect(app.listImports()).toMatchObject([{ file: b, items: [{ name: 'peer', target: { fqn: '@provider.peer', file: provider } }] }]);
  const peerLinks = await linkedCatalogueReferences(app.serialize(), { configuredProjects: scope, declarationLocations: true });
  expect(peerLinks.filter(ref => ref.file === b && ref.text === 'peer')).toMatchObject([
    { role: 'relationship-endpoint', target: { model: 'peer' }, declaration: { file: b } },
    { role: 'global-or-import', target: { model: 'peer' } },
  ]);
});

it('I01 removes a list item and its preceding comma on a separate line', async () => {
  const source = "import {\n  peer\n  ,\n  remote\n} from 'provider'\n";
  const app = await bindImports(source);
  await expectValidLikeC4(app.serialize(), { configuredProjects });
  expect(app.listImports()).toMatchObject([{ file: b, items: [{ name: 'peer' }, { name: 'remote' }] }]);
  expect(app.removeImport({ project: 'provider', name: 'remote', file: b })).toEqual({ changedFiles: [b] });
  expect(app.serialize()).toEqual({ ...base, [b]: "import {\n  peer\n} from 'provider'\n" });
  expect(app.listImports()).toMatchObject([{ file: b, items: [{ name: 'peer', target: { fqn: '@provider.peer' } }] }]);
  await expectValidLikeC4(app.serialize(), { configuredProjects });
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
  {
    name: 'a list with the provider clause on the next line',
    before: "import {\n  peer, spare\n}\nfrom 'provider'\n",
    after: "import {\n  peer, spare,\n  remote\n}\nfrom 'provider'\n",
    names: ['peer', 'spare', 'remote'],
  },
  {
    name: 'a list with a comment immediately before the closing brace',
    before: "import {\n  peer\n  /* keep */ } from 'provider'\n",
    after: "import {\n  peer,\n  /* keep */ remote } from 'provider'\n",
    names: ['peer', 'remote'],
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
  { from: 'provider', name: 'peer', clause: 'peer', form: 'single' },
  { from: 'default', name: 'helper', clause: '{ helper }', form: 'list' },
])('I01 opens a separate list after $form from $from', async ({ from, name, clause, form }) => {
  const original = `import ${clause} from '${from}'\n${base[a]}`;
  const files = { ...base, [a]: original };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(app.addImport({ project: 'provider', name: 'remote', file: a, form: 'list' })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual({ ...files, [a]: `${original}import { remote } from 'provider'\n` });
  expect(app.listImports()).toMatchObject([
    { project: from, form, items: [{ name, target: { fqn: `@${from}.${name}` } }] },
    { project: 'provider', form: 'list', items: [{ name: 'remote', target: { fqn: '@provider.remote' } }] },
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
  expect(app.validate()).not.toEqual([]);
  expect(() => app.addImport({ project: 'provider', name: 'remote', file: a }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'file' }));
  expect(app.serialize()).toEqual(files);
  expect(app.removeImport({ address: app.listImports()[0]!.items[0]!.address })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual(base);
  expect(app.validate()).toEqual([]);
});

it('I02 rejects collisions, unavailable roots and removal of a live binding atomically', async () => {
  const source = `import { remote } from 'provider'\n${base[a].replace('client = service', 'client = service\n  client -> remote.leaf')}`;
  const shared = 'shared/imports.c4';
  const multilineProvider = 'remote\nteam';
  const files = {
    ...base,
    [a]: source,
    [b]: "import { spare, remote } from 'provider'\nmodel {}\n",
    [shared]: "import remote from 'beta'\nmodel {}\n",
    [provider]: base[provider].replace('  peer = service', '  duplicate = service\n  spare = service\n  self = service'),
    'provider/other.c4': 'model { duplicate = service }',
    'provider/excluded.c4': 'model { hidden = service }',
    'beta/model.c4': 'specification { element service }\nmodel { remote = service }\nviews { view overview }',
    'multiline/model.c4': 'specification { element service }\nmodel { available = service }',
  };
  const allConfigs = {
    ...configs,
    'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}',
    'provider/likec4.config.json': '{name:"provider",exclude:["**/excluded.c4"]}',
    'beta/likec4.config.json': '{name:"beta"}',
    'multiline/likec4.config.json': JSON.stringify({ name: multilineProvider }),
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: allConfigs });
  expect(workspace.bind('provider').getElement('self')).toMatchObject({ fqn: 'self' });
  expect(workspace.bind(multilineProvider).getElement('available')).toMatchObject({ fqn: 'available' });
  const app = workspace.bind('app');
  const before = app.serialize();
  for (const [project, name, field] of [
    ['provider', 'remote', 'name'], ['beta', 'remote', 'name'], ['unknown', 'remote', 'project'],
    ['app', 'client', 'project'], ['provider', 'leaf', 'name'], ['provider', 'missing', 'name'],
    ['provider', 'hidden', 'name'], ['provider', 'duplicate', 'name'], ['beta', 'overview', 'name'],
    ['provider', 'two words', 'name'], ['provider', 'self', 'name'], [multilineProvider, 'available', 'project'],
  ]) {
    expect(() => app.addImport({ project: project!, name: name!, file: a, form: 'single' }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
    expect(app.serialize()).toEqual(before);
  }
  expect(() => app.addImport({ project: 'provider', name: 'remote', file: b }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'name' }));
  expect(app.serialize()).toEqual(before);
  const live = app.listImports().find(entry => entry.file === a)!.items[0]!;
  const readOnly = app.listImports().find(entry => entry.file === shared)!.items[0]!;
  expect(live.target?.fqn).toBe('@provider.remote');
  expect(app.project?.editableFiles).not.toContain(shared);
  expect(() => app.removeImport({ project: 'provider', name: 'remote' })).toThrow(expect.objectContaining({ field: 'name' }));
  expect(() => app.removeImport({ project: 'beta', name: 'remote', file: b }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'name' }));
  expect(() => app.removeImport({ address: readOnly.address }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'address' }));
  expect(() => app.removeImport({ project: 'beta', name: 'remote', file: shared }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'file' }));
  expect(() => app.removeImport({ address: live.address })).toThrow(expect.objectContaining({
    name: 'InvalidWriteError', field: 'address', related: [expect.objectContaining({ file: a, line: 4 })],
  }));
  expect(app.getRelationships({ sourceFqn: 'client' })[0]?.targetFqn).toBe('@provider.remote.leaf');
  expect(app.serialize()).toEqual(before);

  const repeated = `import remote from 'provider'\n${source}`;
  const duplicate = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: { ...files, [a]: repeated }, configs: allConfigs })).bind('app');
  expect(duplicate.listImports().filter(item => item.file === a).map(item => item.items[0]?.target?.fqn))
    .toEqual(['@provider.remote', '@provider.remote']);
  const duplicateAddress = duplicate.listImports().find(entry => entry.file === a)!.items[0]!.address;
  expect(() => duplicate.removeImport({ address: duplicateAddress }))
    .toThrow(expect.objectContaining({ field: 'address', related: [expect.objectContaining({ file: a, line: 5 })] }));
  expect(duplicate.serialize()[a]).toBe(repeated);

  const flat = LikeC4Mutator.fromFiles({ [b]: files[b] });
  expect(flat.listImports()).toMatchObject([{ file: b, items: [
    { name: 'spare', target: null, address: { project: 'default' } },
    { name: 'remote', target: null, address: { project: 'default' } },
  ] }]);
  expect(() => flat.addImport({ project: 'provider', name: 'remote', file: b }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'project' }));
  expect(() => flat.removeImport({ project: 'provider', name: 'remote' }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'name' }));
  expect(flat.serialize()).toEqual({ [b]: files[b] });

  const unused = (await LikeC4Workspace.fromFiles({
    rootName: 'workspace',
    files: { ...base, [b]: "import remote from 'provider'\nmodel {}\n" },
    configs,
  })).bind('app');
  expect(unused.addElement(null, { name: 'remote', kind: 'service', file: b })).toBe('remote');
  expect(unused.listImports()).toMatchObject([{ file: b, items: [{ name: 'remote', target: { fqn: '@provider.remote' } }] }]);
  expect(unused.getElement('remote')).toMatchObject({ kind: 'service' });

  const brokenFiles = { ...base, [b]: base[b] + 'model {\n' };
  const broken = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: brokenFiles, configs })).bind('app');
  expect(broken.validate()).not.toEqual([]);
  expect(() => broken.addImport({ project: 'provider', name: 'remote', file: b }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'name' }));
  expect(broken.serialize()).toEqual(brokenFiles);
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
  const current = app.listImports()[0]!.items[1]!.address;
  const { revision, ...portable } = current;
  const fresh = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: restored, configs })).bind('app');
  const freshRevision = fresh.listImports()[0]!.items[1]!.address.revision;
  expect(freshRevision?.issuer).not.toBe(revision?.issuer);
  expect(freshRevision?.version).not.toBe(revision?.version);
  expect(fresh.removeImport({ address: current })).toEqual({ changedFiles: [a] });
  expect(fresh.listImports()[0]!.items.map(({ name }) => name)).toEqual(['peer']);
  expect(fresh.serialize()[b]).toBe(restored[b]);
  expect(app.serialize()).toEqual(restored);

  const foreignRevision = foreign.revision!;
  for (const invalid of [
    foreign,
    { ...portable, kind: 'icon' },
    { ...portable, file: b },
    { ...portable, offset: portable.offset + 1 },
    { ...portable, end: portable.end - 1 },
    { ...portable, revision: { ...foreignRevision, version: 0.5 } },
    { ...portable, revision: { ...foreignRevision, version: -1 } },
    { ...portable, revision: { ...foreignRevision, issuer: 42 } },
    { ...portable, revision: null },
  ]) {
    expect(() => app.removeImport({ address: invalid as SourceAddress }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'address' }));
    expect(app.serialize()).toEqual(restored);
  }
  expect(app.removeImport({ address: portable })).toEqual({ changedFiles: [a] });
  await valid();
  expect(app.listImports()[0]!.items.map(({ name }) => name)).toEqual(['peer']);

  const unresolved = "import remote from 'missing'\n";
  const ghost = 'model { client -> ghost }\n';
  const pending = (await LikeC4Workspace.fromFiles({
    rootName: 'workspace',
    files: { ...base, [a]: unresolved + unresolved + base[a], [b]: ghost },
    configs,
  })).bind('app');
  expect(pending.listImports().map(({ items }) => items[0]?.target)).toEqual([null, null]);
  const [removed, retained] = pending.listImports();
  expect(pending.removeImport({ address: removed!.items[0]!.address })).toEqual({ changedFiles: [a] });
  expect(pending.serialize()).toEqual({ ...base, [a]: unresolved + base[a], [b]: ghost });
  expect(pending.listImports()).toMatchObject([{ project: retained!.project, file: a, items: [{ name: 'remote' }] }]);
  const links = await linkedCatalogueReferences(pending.serialize(), { configuredProjects });
  expect(links.find(ref => ref.file === b && ref.text === 'ghost')?.target).toBeNull();
});

it('I03 fingerprints changes to individual UTF-16 code units', async () => {
  const snapshot = (comment: string) => ({ ...base, [a]: `// ${comment}\nimport { peer, remote } from 'provider'\n${base[a]}` });
  const first = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: snapshot('\uD800'), configs })).bind('app');
  const changed = snapshot('\uD801');
  const next = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: changed, configs })).bind('app');
  const prior = first.listImports()[0]!.items[1]!.address;
  const current = next.listImports()[0]!.items[1]!.address;
  expect([current.offset, current.end]).toEqual([prior.offset, prior.end]);
  expect(current.fingerprint).not.toBe(prior.fingerprint);
  expect(() => next.removeImport({ address: prior })).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'address' }));
  expect(next.serialize()).toEqual(changed);
  expect(next.removeImport({ address: current })).toEqual({ changedFiles: [a] });
  expect(next.listImports()[0]!.items.map(({ name }) => name)).toEqual(['peer']);
});
