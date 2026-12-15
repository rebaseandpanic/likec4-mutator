import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, type CustomLibraryIcon, type RemoveLibraryIconSelector } from '../../src/index.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

const model = 'app/model.c4';
const icons = 'app/icons.c4';
const reader = 'reader/model.c4';
const shared = 'shared/icons.c4';
const declaration = (...names: string[]) => `likec4lib {\n  icons {\n${names.map(name => `    ${name}\n`).join('')}  }\n}\n`;
const rawModel = 'specification { element service }\nmodel { client = service }\n';
const configs = {
  'app/likec4.config.json': '{name:"app"}',
  'reader/likec4.config.json': '{name:"reader"}',
};
const configuredProjects = [
  { root: 'app', config: { name: 'app' }, members: [icons, model] },
  { root: 'reader', config: { name: 'reader' }, members: [reader] },
];

function customAt(app: LikeC4Mutator, name: string, file?: string): CustomLibraryIcon {
  const icon = app.listLibraryIcons({ kind: 'custom' }).find(icon => icon.kind === 'custom' && icon.name === name && (file === undefined || file === icon.file));
  if (icon?.kind !== 'custom') throw new Error(`Missing declaration for ${name}`);
  return icon;
}

it('requires a fresh icon address after replacing or removing only the signature', async () => {
  const unused = 'tech:signed-unused';
  const neighbor = 'tech:signed-neighbor';
  const files = (prefix: string) => ({
    [icons]: prefix + declaration(unused, neighbor),
    [model]: 'specification { element service }\nmodel { client = service { icon tech:signed-neighbor } }\n',
    [reader]: 'model {}\n',
  });
  const workspace = (prefix: string) => LikeC4Workspace.fromFiles({
    rootName: 'workspace', files: files(prefix), configs,
  });
  const checkNeighbor = (app: LikeC4Mutator) => expect(app.listLibraryIconUses({ name: neighbor }))
    .toMatchObject([{ file: model, target: { file: icons, kind: 'custom', name: neighbor } }]);
  const signed = await workspace('\uFEFF');
  const freshSigned = signed.bind('app');
  const address = customAt(signed.bind('app'), unused).address;
  checkNeighbor(freshSigned);
  expect(freshSigned.removeLibraryIcon({ address })).toEqual({ changedFiles: [icons] });
  expect(freshSigned.serialize()[icons]).toBe('\uFEFF' + declaration(neighbor));
  checkNeighbor(freshSigned);

  for (const sample of [
    { prefix: ' ', offset: address.offset, end: address.end },
    { prefix: '', offset: address.offset - 1, end: address.end - 1 },
  ]) {
    const changed = (await workspace(sample.prefix)).bind('app');
    checkNeighbor(changed);
    const current = customAt(changed, unused).address;
    expect(current).toMatchObject({ offset: sample.offset, end: sample.end });
    expect(current.fingerprint).not.toBe(address.fingerprint);
    expect(() => changed.removeLibraryIcon({ address })).toThrow(
      expect.objectContaining({ name: 'InvalidWriteError', field: 'address' }),
    );
    expect(changed.serialize()).toEqual(files(sample.prefix));
    expect(changed.removeLibraryIcon({ address: current })).toEqual({ changedFiles: [icons] });
    expect(changed.serialize()[icons]).toBe(sample.prefix + declaration(neighbor));
    expect(changed.listLibraryIcons({ kind: 'custom' })).toMatchObject([{ name: neighbor, file: icons }]);
    checkNeighbor(changed);
  }
});

it('K03 creates, uses and removes one icon and preserves an existing library', async () => {
  const neighbor = 'tech:storefront-neighbor';
  const newIcon = 'tech:storefront-inline';
  const preferred = 'tech:storefront-preferred';
  const library = declaration(neighbor).replace(neighbor, `${neighbor} // retained comment`).replaceAll('\n', '\r\n');
  const files = { [model]: rawModel, [icons]: library, [reader]: 'model {}\n' };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const valid = () => expectValidLikeC4(app.serialize(), { configuredProjects });

  expect(app.addLibraryIcon({ name: newIcon, file: model })).toEqual({ changedFiles: [model] });
  await valid();
  expect(app.serialize()[model]).toBe(`${rawModel}\n${declaration(newIcon)}`);
  const added = customAt(app, newIcon, model);
  app.updateElement('client', { bodyIcon: newIcon });
  await valid();
  expect(app.getElement('client')?.bodyIcon).toBe(newIcon);
  expect(app.listLibraryIconUses({ name: newIcon })).toMatchObject([{ file: model, target: { file: model, kind: 'custom', name: newIcon } }]);
  app.updateElement('client', { bodyIcon: null });
  await valid();
  expect(app.listLibraryIconUses({ name: newIcon })).toEqual([]);
  expect(added.file).toBe(model);
  expect(app.removeLibraryIcon({ address: customAt(app, newIcon, model).address })).toEqual({ changedFiles: [model] });
  await valid();
  expect(app.getLibraryIcon(newIcon)).toBeNull();

  expect(app.addLibraryIcon({ name: preferred })).toEqual({ changedFiles: [icons] });
  await valid();
  expect(app.serialize()[icons]).toBe(library.replace('  }\r\n', `    ${preferred}\r\n  }\r\n`));
  expect(app.removeLibraryIcon({ name: preferred, file: icons })).toEqual({ changedFiles: [icons] });
  await valid();
  expect(app.serialize()[icons]).toBe(library);
});

it.each([
  { name: 'inline', library: 'likec4lib { icons { tech:neighbor } }\n' },
  { name: 'closing brace beside the name', library: 'likec4lib {\n  icons {\n    tech:neighbor }\n}\n' },
  { name: 'name beside the opening brace', library: 'likec4lib {\n  icons { tech:neighbor\n  }\n}\n' },
])('K03 adds one declaration to an existing library with $name', async ({ library }) => {
  const files = { [model]: rawModel, [icons]: library, [reader]: 'model {}\n' };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(app.addLibraryIcon({ name: 'tech:added', file: icons })).toEqual({ changedFiles: [icons] });
  const written = app.serialize();
  expect({ ...written, [icons]: library }).toEqual(files);
  const original = customAt(app, 'tech:neighbor', icons).address;
  const added = customAt(app, 'tech:added', icons).address;
  expect(original.offset).toBeLessThan(added.offset);
  expect(written[icons]!.slice(original.offset, original.end)).toBe('tech:neighbor');
  expect(written[icons]!.slice(added.offset, added.end)).toBe('tech:added');
  expect(app.listLibraryIcons({ kind: 'custom' })).toHaveLength(2);
  await expectValidLikeC4(written, { configuredProjects });
});

it('C2 keeps the declaration after a removed icon library with CRLF comments', async () => {
  const name = 'tech:storefront-last';
  const tail = ` ${rawModel}views { view kept { include client } }\n`;
  const source = `likec4lib { icons { /* block */ ${name} // line\n} }${tail}`.replaceAll('\n', '\r\n');
  const files = { [icons]: source, [model]: 'model {}\r\n', [reader]: 'model {}\r\n' };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(app.removeLibraryIcon({ address: customAt(app, name).address })).toEqual({ changedFiles: [icons] });
  expect(app.serialize()[icons]).toBe(`/* block */\n// line\n${tail}`.replaceAll('\n', '\r\n'));
  expect(app.getElement('client')?.fqn).toBe('client');
  expect(app.getLibraryIcon(name)).toBeNull();
  await expectValidLikeC4(app.serialize(), { configuredProjects });
});

it('K04 guards the exact active icon binding across projects', async () => {
  const duplicate = 'tech:storefront-duplicate';
  const foreignOnly = 'tech:storefront-live';
  const later = 'app/secondary.c4';
  const files = {
    [icons]: declaration(duplicate, foreignOnly),
    [model]: rawModel,
    [later]: declaration(duplicate),
    [reader]: `specification { element consumer }\nmodel {\n  report = consumer { icon ${duplicate} }\n  job = consumer { icon ${foreignOnly} }\n}\n`,
    [shared]: declaration('tech:storefront-shared'),
  };
  const localConfigs = {
    ...configs,
    'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}',
    'guest/likec4.config.json': '{name:"guest",include:{paths:["../shared"]}}',
    'empty/likec4.config.json': '{name:"empty"}',
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: localConfigs });
  const app = workspace.bind('app');
  expect(workspace.select('guest').files).toEqual([shared]);
  expect(workspace.select('guest').editableFiles).toEqual([]);
  expect(workspace.select('empty').files).toEqual([]);
  const original = app.serialize();
  const uses = app.listLibraryIconUses({ file: reader });
  expect(uses.map(({ name, target }) => [name, target?.kind === 'custom' && target.file]))
    .toEqual([[duplicate, icons], [foreignOnly, icons]]);
  expect(customAt(app, duplicate, later).range).toEqual(customAt(app, duplicate, icons).range);
  expect(app.getLibraryIcon(duplicate)).toEqual(customAt(app, duplicate, icons));
  const refuses: Array<[string, () => unknown]> = [
    ['name', () => app.addLibraryIcon({ name: 'tech:postgresql' })],
    ['name', () => app.addLibraryIcon({ name: duplicate, file: model })],
    ['name', () => app.addLibraryIcon({ name: 'tech:first tech:second' })],
    ['name', () => app.addLibraryIcon({ name: 'unqualified' })],
    ['name', () => app.addLibraryIcon({ name: ' tech:storefront-fixture ' })],
    ['name', () => app.removeLibraryIcon(null as unknown as RemoveLibraryIconSelector)],
    ['name', () => app.removeLibraryIcon(undefined as unknown as RemoveLibraryIconSelector)],
    ['name', () => app.removeLibraryIcon({ name: 'tech:storefront-unknown' })],
    ['name', () => app.removeLibraryIcon({ name: duplicate })],
    ['file', () => app.addLibraryIcon({ name: 'tech:storefront-new', file: reader })],
    ['file', () => app.addLibraryIcon({ name: 'tech:storefront-new', file: shared })],
    ['address', () => app.removeLibraryIcon({ address: customAt(app, 'tech:storefront-shared').address })],
    ['file', () => app.removeLibraryIcon({ name: 'tech:storefront-shared', file: shared })],
    ['file', () => workspace.bind('guest').addLibraryIcon({ name: 'tech:storefront-new' })],
    ['file', () => workspace.bind('empty').addLibraryIcon({ name: 'tech:storefront-new' })],
  ];
  for (const [field, write] of refuses) {
    expect(write).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
    expect(app.serialize()).toEqual(original);
  }
  for (const [name, line, column] of [[duplicate, 3, 28], [foreignOnly, 4, 25]] as const) {
    const offset = files[reader].indexOf(name);
    expect(() => app.removeLibraryIcon({ address: customAt(app, name, icons).address })).toThrow(expect.objectContaining({
      name: 'InvalidWriteError',
      field: 'address',
      related: [{
        file: reader,
        project: 'reader',
        construct: 'project-reference',
        line,
        column,
        range: { line: line - 1, column: column - 1, offset, end: offset + name.length },
      }],
    }));
    expect(app.serialize()).toEqual(original);
    expect(app.listLibraryIconUses({ file: reader })).toEqual(uses);
  }
  expect(app.removeLibraryIcon({ name: duplicate, file: later })).toEqual({ changedFiles: [later] });
  await expectValidLikeC4(app.serialize(), { configuredProjects: [
    { root: 'app', config: { name: 'app', include: { paths: ['../shared'] } } },
    { root: 'guest', config: { name: 'guest', include: { paths: ['../shared'] } } },
    { root: 'reader', config: { name: 'reader' }, members: [reader] },
    { root: 'empty', config: { name: 'empty' }, members: [] },
  ] });
  expect(app.listLibraryIconUses({ file: reader })).toEqual(uses);
  expect(app.serialize()[later]).toBe('');
  expect(app.serialize()[icons]).toBe(files[icons]);
  expect(app.getLibraryIcon(duplicate)).toEqual(customAt(app, duplicate, icons));

  const adjacentFiles = {
    [icons]: declaration(duplicate, duplicate),
    [model]: rawModel.replace('client = service', 'client = service { icon ' + duplicate + ' }'),
  };
  const adjacent = LikeC4Mutator.fromFiles(adjacentFiles);
  const [active, shadow] = adjacent.listLibraryIcons({ kind: 'custom' });
  expect(active).toMatchObject({ name: duplicate, address: { project: 'default' } });
  expect(shadow).toMatchObject({ name: duplicate, file: icons });
  expect(adjacent.getLibraryIcon(duplicate)).toEqual(active);
  const activeRange = customAt(adjacent, duplicate).range;
  const adjacentUses = adjacent.listLibraryIconUses({ file: model });
  expect(adjacentUses).toMatchObject([{ target: active }]);

  expect(() => adjacent.removeLibraryIcon({ address: customAt(adjacent, duplicate, icons).address }))
    .toThrow(expect.objectContaining({
      name: 'InvalidWriteError',
      field: 'address',
      related: [expect.objectContaining({ file: model, project: 'default', construct: 'project-reference' })],
    }));
  expect(adjacent.serialize()).toEqual(adjacentFiles);
  expect(adjacent.listLibraryIconUses({ file: model })).toEqual(adjacentUses);
  if (shadow?.kind !== 'custom') throw new Error('Expected the second custom declaration');
  expect(adjacent.removeLibraryIcon({ address: shadow.address })).toEqual({ changedFiles: [icons] });
  expect(adjacent.serialize()).toEqual({ ...adjacentFiles, [icons]: declaration(duplicate) });
  expect(adjacent.getLibraryIcon(duplicate)).toMatchObject({ kind: 'custom', file: icons, range: activeRange });
  await expectValidLikeC4(adjacent.serialize());

  const broken = { ...files, [model]: rawModel + 'model {\n' };
  const invalid = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: broken, configs: localConfigs })).bind('app');
  expect(() => invalid.addLibraryIcon({ name: 'tech:storefront-new', file: model }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'file' }));
  expect(invalid.serialize()).toEqual(broken);
});

it('K05 rejects stale and cross-project addresses after byte-identical recreation', async () => {
  const first = 'tech:cycle-first';
  const other = 'tech:cycle-other';
  const files = { [icons]: declaration(first, other), [model]: rawModel, [reader]: 'model {}\n' };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const app = workspace.bind('app');
  const valid = () => expectValidLikeC4(app.serialize(), { configuredProjects });
  const old = customAt(app, first).address;
  app.updateElement('client', { title: 'Unrelated file' });
  await valid();
  expect(app.removeLibraryIcon({ address: old })).toEqual({ changedFiles: [icons] });
  await valid();
  const retry = () => app.removeLibraryIcon({ address: old });
  expect(customAt(app, other).address).toMatchObject({ offset: old.offset, end: old.end });
  expect(retry).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'address' }));
  expect(app.serialize()[icons]).toBe(declaration(other));
  app.removeLibraryIcon({ name: other });
  await valid();
  app.addLibraryIcon({ name: first, file: icons });
  await valid();
  app.addLibraryIcon({ name: other, file: icons });
  await valid();
  expect(app.serialize()[icons]).toBe(files[icons]);

  const fresh = customAt(app, first).address;
  expect(fresh.fingerprint).toBe(old.fingerprint);
  expect(retry).toThrow(expect.objectContaining({ field: 'address' }));
  const foreign = customAt(workspace.bind('reader'), first).address;
  expect(() => app.removeLibraryIcon({ address: foreign })).toThrow(expect.objectContaining({ field: 'address' }));
  expect(app.serialize()[icons]).toBe(files[icons]);
  expect(app.removeLibraryIcon({ address: fresh })).toEqual({ changedFiles: [icons] });
  await valid();
  expect(app.serialize()[icons]).toBe(declaration(other));
});

it('K05 removes the final icon of the second library in one file', async () => {
  const first = 'tech:first-library';
  const other = 'tech:second-library';
  const files = { [icons]: declaration(first) + declaration(other), [model]: rawModel, [reader]: 'model {}\n' };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(app.removeLibraryIcon({ address: customAt(app, other, icons).address })).toEqual({ changedFiles: [icons] });
  expect(app.serialize()).toEqual({ ...files, [icons]: declaration(first) });
  expect(app.listLibraryIcons({ kind: 'custom' })).toMatchObject([{ name: first, file: icons }]);
  await expectValidLikeC4(app.serialize(), { configuredProjects });
});
