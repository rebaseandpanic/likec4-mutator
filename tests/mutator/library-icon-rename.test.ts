import { sep } from 'node:path';
import { expect, it } from 'vitest';
import {
  InvalidWriteError, LikeC4Mutator, LikeC4Workspace, type RenameLibraryIconSelector, type SourceAddress,
} from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

const icons = 'app/icons.c4';
const model = 'app/model.c4';
const secondary = 'app/secondary.c4';
const reader = 'reader/model.c4';
const shared = 'shared/common.c4';
const config = { 'app/likec4.config.json': '{name:"app"}' };
const projects = [{ root: 'app', config: { name: 'app' } }];
const spec = 'specification { element service }\n';
const library = (names: string) => `likec4lib { icons { ${names} } }\n`;
const use = (name: string, id = 'a') => `model { ${id} = service { icon ${name} } }\n`;

async function bind(files: Record<string, string>, configs: Record<string, string> = config, project = 'app') {
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind(project);
}

function custom(app: LikeC4Mutator, name: string, file = icons, occurrence = 0) {
  const icon = app.listLibraryIcons({ kind: 'custom' }).filter(entry =>
    entry.kind === 'custom' && entry.name === name && entry.file === file)[occurrence];
  if (icon?.kind !== 'custom') throw new Error(`Missing ${name} in ${file}`);
  return icon;
}

async function nativeTargets(files: Record<string, string>, name: string, count: number, configuredProjects = projects) {
  const links = await linkedCatalogueReferences(files, {
    configuredProjects, declarationLocations: true, libraryIconReferences: true,
  });
  const uses = links.filter(link => link.role === 'library-icon' && link.text === name);
  expect(uses).toHaveLength(count);
  for (const link of uses) {
    expect(link.target).toEqual({ icon: name });
    expect(link.declaration).toEqual({ file: icons, offset: 20 });
  }
}

it('I09 I10 rewrites only bound tokens in every icon placement and keeps native targets', async () => {
  const old = 'tech:team-cache';
  const next = 'bootstrap:team-cache';
  const configuredProjects = [{ root: 'app', config: { name: 'app', imageAliases: { '@alias': './assets' } } }];
  const sources = (name: string) => ({
    [icons]: `likec4lib { icons { ${name} } }
specification {
  element service { style { icon ${name} } }
  deploymentNode zone { style { icon ${name} } }
}
`,
    [model]: [
      'model {',
      `  cache = service { icon: /* stay */ ${name}; // tech:team-cache`,
      `    style { icon ${name} }`,
      '  }',
      '  other = service { icon tech:go }',
      '  url = service { icon https://example.org/logo.svg }',
      '  local = service { icon ./logo.svg }',
      '  alias = service { icon @alias/cache.svg }',
      '  blank = service { icon none }',
      '}', '',
    ].join('\r\n'),
    'app/views.c4': `deployment {
  zone prod {
    style { icon ${name} }
    worker = instanceOf cache { style { icon ${name} } }
  }
}
global { style mark cache { icon ${name} } }
views {
  style cache { icon ${name} }
  view overview {
    include cache with { icon ${name} }
    style cache { icon ${name} }
  }
}
`,
  });
  const app = await bind(sources(old), { 'app/likec4.config.json': JSON.stringify(configuredProjects[0].config) });
  const result = app.renameLibraryIcon({ name: old }, next);
  expect(result.changedFiles.sort()).toEqual([icons, model, 'app/views.c4']);
  expect(app.serialize()).toEqual(sources(next));
  const renamed = custom(app, next);
  expect(app.listLibraryIcons({ kind: 'custom' })).toEqual([renamed]);
  expect(app.getLibraryIcon(next)).toEqual(renamed);
  expect(app.getLibraryIcon(old)).toBeNull();
  const uses = app.listLibraryIconUses({ name: next });
  expect(uses).toHaveLength(10);
  for (const ref of uses) expect(ref.target).toEqual(renamed);
  expect(app.listLibraryIconUses({ name: old })).toEqual([]);
  await expectValidLikeC4(app.serialize(), { configuredProjects });
  await nativeTargets(app.serialize(), next, 10, configuredProjects);
});

it.each(['address', 'name'])('I11 selects the single icon of the second block by %s', kind => {
  const source = (name: string) => library('tech:kept') + '\n// second\n' + library(name) + use(name) + use(name, 'b');
  const app = LikeC4Mutator.fromFiles({ [icons]: source('tech:second') });
  const selector = kind === 'address' ? { address: custom(app, 'tech:second').address } : { name: 'tech:second', file: icons };
  expect(app.renameLibraryIcon(selector, 'tech:next')).toEqual({ changedFiles: [icons] });
  expect(app.serialize()[icons]).toBe(source('tech:next'));
});

const duplicates = {
  [icons]: library('tech:dup'), [model]: spec + use('tech:dup'),
  [secondary]: library('tech:dup'), 'app/use.c4': use('tech:dup', 'b'),
};

it('I12 moves both links with the first duplicate and exposes the later declaration', async () => {
  const app = await bind(duplicates);
  app.renameLibraryIcon({ address: custom(app, 'tech:dup').address }, 'tech:renamed');
  expect(app.serialize()).toEqual({
    ...duplicates, [icons]: library('tech:renamed'), [model]: spec + use('tech:renamed'), 'app/use.c4': use('tech:renamed', 'b'),
  });
  expect(app.getLibraryIcon('tech:dup')).toEqual(custom(app, 'tech:dup', secondary));
  expect(app.listLibraryIconUses({ name: 'tech:dup' })).toEqual([]);
  const target = custom(app, 'tech:renamed');
  expect(app.listLibraryIconUses()).toMatchObject([{ target }, { target }]);
  await nativeTargets(app.serialize(), 'tech:renamed', 2);
});

it.each(['file', 'address', 'same file'])('I13 renames only the shadowed occurrence by %s', async mode => {
  const adjacent = mode === 'same file';
  const file = adjacent ? icons : secondary;
  const files = adjacent ? { [icons]: library('tech:dup tech:dup'), [model]: spec + use('tech:dup') } : duplicates;
  const app = await bind(files);
  const byName = { name: 'tech:dup', file };
  if (adjacent) {
    expect(() => app.renameLibraryIcon(byName, 'tech:second')).toThrow(expect.objectContaining({ field: 'name' }));
    expect(app.serialize()).toEqual(files);
  }
  const address = custom(app, 'tech:dup', file, adjacent ? 1 : 0).address;
  expect(app.renameLibraryIcon(mode === 'file' ? byName : { address }, 'tech:second')).toEqual({ changedFiles: [file] });
  expect(app.serialize()).toEqual({ ...files, [file]: library(adjacent ? 'tech:dup tech:second' : 'tech:second') });
  const uses = app.listLibraryIconUses();
  expect(uses).toHaveLength(adjacent ? 1 : 2);
  for (const ref of uses) {
    expect(ref).toMatchObject({ name: 'tech:dup', target: { kind: 'custom', file: icons, range: { offset: 20, end: 28 } } });
  }
  expect(app.renameLibraryIcon({ address: custom(app, 'tech:dup').address }, 'tech:active').changedFiles).toContain(icons);
});

it('I14 keeps the custom target when the old name becomes built-in', async () => {
  const app = await bind({ [icons]: library('tech:postgresql'), [model]: spec + use('tech:postgresql') + use('tech:postgresql', 'b') });
  app.renameLibraryIcon({ name: 'tech:postgresql' }, 'tech:team-db');
  expect(app.getLibraryIcon('tech:postgresql')).toEqual({ kind: 'builtin', name: 'tech:postgresql' });
  const ref = { name: 'tech:team-db', target: { kind: 'custom', file: icons, name: 'tech:team-db' } };
  expect(app.listLibraryIconUses()).toMatchObject([ref, ref]);
  await nativeTargets(app.serialize(), 'tech:team-db', 2);
});

const literal = 'app/a\\a.c4';
const first = 'app/a/z.c4';
const collision = 'app/a/a.c4';
function orderedPair(path: string, name: string) {
  return { [literal]: library(name) + use(name, 'b'), [path]: library(name) + spec + use(name) };
}

function renamePair(app: LikeC4Mutator, path: string, name: string, active: boolean) {
  const file = active ? path : literal;
  const address = custom(app, name, file).address;
  const next = 'tech:renamed';
  const result = app.renameLibraryIcon({ address }, next);
  expect(result.changedFiles.sort()).toEqual(active ? [path, literal] : [literal]);
  const bound = active ? next : name;
  expect(app.serialize()).toEqual({
    [path]: library(bound) + spec + use(bound), [literal]: library(active ? name : next) + use(bound, 'b'),
  });
  const ref = { name: bound, target: { file: path, kind: 'custom', name: bound } };
  expect(app.listLibraryIconUses()).toMatchObject([{ file: path, ...ref }, { file: literal, ...ref }]);
}

it.skipIf(sep === '\\').each([
  { row: 'I15', path: first, name: 'tech:order-dup' },
  { row: 'I34', path: collision, name: 'tech:order-pair' },
])('$row distinguishes both physical files for $path in a workspace', async ({ path, name }) => {
  for (const active of [true, false]) {
    const app = await bind(orderedPair(path, name));
    renamePair(app, path, name, active);
    const written = await LikeC4Workspace.fromFiles({ rootName: 'workspace', configs: config, files: app.serialize() });
    expect(await written.validateModel({ layout: false })).toEqual([]);
  }
});

it('I34 renames flat duplicates in either insertion order', () => {
  const files = orderedPair(first, 'tech:order-dup');
  for (const sources of [files, Object.fromEntries(Object.entries(files).reverse())]) {
    for (const active of [true, false]) renamePair(LikeC4Mutator.fromFiles(sources), first, 'tech:order-dup', active);
  }
});

function refusal(app: LikeC4Mutator, selector: RenameLibraryIconSelector, next: string, field: string) {
  const files = app.serialize();
  const before = app.listLibraryIcons();
  let error: unknown;
  try {
    app.renameLibraryIcon(selector, next);
  } catch (cause) {
    error = cause;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({ field });
  expect(app.serialize()).toEqual(files);
  expect(app.listLibraryIcons()).toEqual(before);
  return (error as InvalidWriteError).related;
}

const live = 'tech:live';
const fresh = 'tech:renamed';
const unmet = 'tech:unmet';
const sharedConfigs = {
  'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}',
  'reader/likec4.config.json': '{name:"reader"}',
};
const commonFiles = {
  [icons]: library('tech:live tech:dup'),
  [model]: library('tech:marker tech:dup') + spec + use(live),
  [reader]: library('tech:foreign'),
  [shared]: library('tech:shared'),
};

it.each([
  ...['tech:a tech:b', ' tech:x', 'tech:x /* c */', 'unqualified', 'tech', 'tech:postgresql', 'tech:foreign']
    .map(next => ({ reason: next, next, field: 'newName' })),
  { reason: 'shared by name', next: fresh, field: 'file' },
  { reason: 'shared by address', next: fresh, field: 'address' },
  { reason: 'missing', next: fresh, field: 'name' },
  { reason: 'ambiguous', next: fresh, field: 'name' },
  { reason: 'builtin only', next: fresh, field: 'name' },
  { reason: 'stale', next: fresh, field: 'address' },
  { reason: 'foreign address', next: fresh, field: 'address' },
  { reason: 'broken declaration', next: fresh, field: 'name' },
  { reason: 'broken use', next: fresh, field: 'address' },
])('I16 refuses $reason without changing files or revisions', async ({ reason, next, field }) => {
  const files = { ...commonFiles };
  if (reason === 'broken declaration') files[icons] += 'model {\n';
  if (reason === 'broken use') files[model] += 'model {\n';
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: sharedConfigs });
  const app = workspace.bind('app');
  const address = custom(app, live).address;
  let selector: RenameLibraryIconSelector = { name: live };
  switch (reason) {
    case 'shared by name': selector = { name: 'tech:shared', file: shared }; break;
    case 'shared by address': selector = { address: custom(app, 'tech:shared', shared).address }; break;
    case 'missing': selector = { name: 'tech:missing' }; break;
    case 'ambiguous': selector = { name: 'tech:dup' }; break;
    case 'builtin only': selector = { name: 'tech:postgresql' }; break;
    case 'foreign address': selector = { address: custom(workspace.bind('reader'), live).address }; break;
    case 'stale':
      app.addLibraryIcon({ name: 'tech:another', file: icons });
      selector = { address };
      break;
    case 'broken use': selector = { address }; break;
  }
  refusal(app, selector, next, field);
  if (field === 'newName') expect(app.renameLibraryIcon({ address }, fresh).changedFiles.sort()).toEqual([icons, model]);
});

const readerLive = { file: reader, project: 'reader', line: 1, column: 28, construct: 'project-reference',
  range: { line: 0, column: 27, offset: 27, end: 36 } };
const readerUnmet = { ...readerLive, range: { line: 0, column: 27, offset: 27, end: 37 } };

it.each([
  { defect: 'missing before token', name: 'tech:missing', next: 'tech:a tech:b', field: 'name' },
  { defect: 'ownership before no-op', name: 'tech:shared', next: 'tech:shared', field: 'file' },
  { defect: 'ownership before token', name: 'tech:shared', next: 'invalid', field: 'file' },
  { defect: 'address ownership before token', name: 'tech:shared', address: true, next: 'invalid', field: 'address' },
  ...['invalid', 'tech:dup', 'tech:postgresql'].map(next => ({ defect: next + ' before use ownership', name: live, next, field: 'newName' })),
  { defect: 'use ownership before capture', name: live, next: unmet, field: 'name', related: [readerLive] },
  { defect: 'capture before syntax', name: live, next: unmet, field: 'newName', broken: true, capture: true, related: [readerUnmet] },
  { defect: 'use ownership before syntax', name: live, next: fresh, field: 'name', broken: true, related: [readerLive] },
])('I17 checks $defect', async sample => {
  const files = {
    ...commonFiles,
    [icons]: commonFiles[icons] + ('broken' in sample ? 'model {\n' : ''),
    [reader]: 'capture' in sample ? use(unmet) : use(live) + use(unmet, 'b'),
  };
  const app = await bind(files, sharedConfigs);
  const selector = 'address' in sample ? { address: custom(app, sample.name, shared).address } : { name: sample.name };
  expect(refusal(app, selector, sample.next, sample.field)).toEqual('related' in sample ? sample.related : undefined);
});

it('I18 reports each inaccessible reference once under its first project', async () => {
  const files = {
    'owner/icons.c4': library(live),
    [reader]: 'model { a = service { icon tech:live } b = service { icon tech:live } }\n',
    [shared]: use(live),
  };
  const app = await bind(files, {
    'owner/likec4.config.json': '{name:"owner",include:{paths:["../shared"]}}',
    'beta/likec4.config.json': '{name:"beta",include:{paths:["../shared"]}}',
    'reader/likec4.config.json': '{name:"reader"}',
  }, 'owner');
  const address = custom(app, live, 'owner/icons.c4').address;
  for (const [field, selector] of [['name', { name: live }], ['address', { address }]] as const) {
    expect(refusal(app, selector, fresh, field)).toEqual([
      readerLive,
      { ...readerLive, column: 59, range: { line: 0, column: 58, offset: 58, end: 67 } },
      { ...readerLive, file: shared, project: 'beta' },
    ]);
  }
});

it('I19 reports all dangling references at their original coordinates', async () => {
  const app = await bind({
    [icons]: library(live),
    [model]: 'model { a = service { icon tech:live } b = service { icon tech:unmet } }\n',
    [reader]: 'model { a = service { icon tech:unmet } b = service { icon tech:unmet } }\n',
  }, { ...config, 'reader/likec4.config.json': '{name:"reader"}' });
  const address = custom(app, live).address;
  const related = refusal(app, { address }, unmet, 'newName');
  expect(related).toEqual([
    { ...readerUnmet, file: model, project: 'app', column: 59, range: { line: 0, column: 58, offset: 58, end: 68 } },
    readerUnmet,
    { ...readerUnmet, column: 60, range: { line: 0, column: 59, offset: 59, end: 69 } },
  ]);
  const range = related?.[0]?.range;
  if (!range) throw new Error('Expected a range for the first dangling reference');
  range.offset++;
  expect(app.listLibraryIconUses({ file: model, name: unmet })).toMatchObject([
    { range: { line: 0, column: 58, offset: 58, end: 68 } },
  ]);
  expect(app.renameLibraryIcon({ address }, fresh).changedFiles.sort()).toEqual([icons, model]);
});

it.each(['active', 'foreign use', 'shadowed', 'builtin shadow'])('I20 leaves %s unchanged on a no-op', async mode => {
  const name = mode === 'builtin shadow' ? 'tech:postgresql' : live;
  const files = {
    [icons]: library(name), [model]: spec + use(name),
    [secondary]: mode === 'shadowed' ? library(name) : '',
    [reader]: mode === 'foreign use' ? use(name, 'b') : '',
  };
  const app = await bind(files, { ...config, 'reader/likec4.config.json': '{name:"reader"}' });
  const address = custom(app, name, mode === 'shadowed' ? secondary : icons).address;
  const before = app.listLibraryIcons();
  const uses = app.listLibraryIconUses();
  expect(app.renameLibraryIcon({ address }, name)).toEqual({ changedFiles: [] });
  expect(app.serialize()).toEqual(files);
  expect(app.listLibraryIcons()).toEqual(before);
  expect(app.listLibraryIconUses()).toEqual(uses);
  expect(app.getLibraryIcon(name)).toEqual(custom(app, name));
  if (mode === 'foreign use') expect(refusal(app, { address }, fresh, 'address')).toEqual([readerLive]);
  else expect(app.renameLibraryIcon({ address }, fresh).changedFiles).toContain(address.file);
});

it('I21 tracks revisions of the declaration and reference files through a round trip', async () => {
  const files = { [icons]: library('tech:live tech:neighbor'), [model]: library('tech:marker') + spec + use(live), [secondary]: library('tech:kept') };
  const app = await bind(files);
  const stale = [custom(app, 'tech:neighbor'), custom(app, 'tech:marker', model)];
  const kept = custom(app, 'tech:kept', secondary);
  const withoutRevision = ({ revision, ...rest }: SourceAddress) => rest;
  app.renameLibraryIcon({ name: live }, fresh);
  for (const { address, name } of stale) {
    refusal(app, { address }, name, 'address');
    refusal(app, { address: withoutRevision(address) }, name, 'address');
  }
  expect(app.renameLibraryIcon({ address: kept.address }, kept.name)).toEqual({ changedFiles: [] });
  app.renameLibraryIcon({ name: fresh }, live);
  expect(app.serialize()).toEqual(files);
  for (const { address, name } of stale) {
    refusal(app, { address }, name, 'address');
    expect(app.renameLibraryIcon({ address: withoutRevision(address) }, name)).toEqual({ changedFiles: [] });
  }
  expect(app.renameLibraryIcon({ address: kept.address }, 'tech:untouched')).toEqual({ changedFiles: [secondary] });
});

it.each([null, [], 'tech:x', undefined].map(selector => ({ selector })))('I22 rejects non-object selector $selector', ({ selector }) => {
  const app = LikeC4Mutator.fromFiles({ [icons]: library('tech:x') });
  refusal(app, selector as unknown as RenameLibraryIconSelector, 'tech:y', 'address');
});

it.each([['tech:live', 'aws:'], ['gcp:', 'tech:a_b-9']])('I35 accepts boundary tokens %s to %s', (name, next) => {
  const app = LikeC4Mutator.fromFiles({ [icons]: library(name) + use(name) });
  expect(app.renameLibraryIcon({ name }, next)).toEqual({ changedFiles: [icons] });
  expect(app.serialize()[icons]).toBe(library(next) + use(next));
  expect(app.listLibraryIconUses()).toMatchObject([{ name: next, target: { kind: 'custom', name: next, file: icons } }]);
});

it.each([true, false])('I36 preserves unrelated targets across a length change, dangling %s', async dangling => {
  const app = await bind({
    [icons]: library('tech:a tech:other') + spec + use('tech:a') + use('tech:other', 'b') + use('tech:go', 'c'),
    [reader]: library('tech:remote') + spec + use('tech:remote') + use('tech:other', 'b') + (dangling ? use('tech:nowhere', 'c') : ''),
  }, { ...config, 'reader/likec4.config.json': '{name:"reader"}' });
  function check(name: string, range: { offset: number; end: number }) {
    const other = { name: 'tech:other', target: { kind: 'custom', name: 'tech:other', file: icons, range } };
    expect(app.listLibraryIconUses()).toMatchObject([
      { file: icons, name, target: { file: icons, kind: 'custom', name } },
      { file: icons, ...other },
      { file: icons, name: 'tech:go', target: { kind: 'builtin', name: 'tech:go' } },
      { file: reader, name: 'tech:remote', target: { kind: 'custom', file: reader, range: { offset: 20, end: 31 } } },
      { file: reader, ...other },
      ...(dangling ? [{ file: reader, name: 'tech:nowhere', target: null }] : []),
    ]);
  }
  check('tech:a', { offset: 27, end: 37 });
  app.renameLibraryIcon({ name: 'tech:a' }, 'tech:renamed-longer');
  check('tech:renamed-longer', { offset: 40, end: 50 });
  if (!dangling) await expectValidLikeC4(app.serialize(), { configuredProjects: [...projects, { root: 'reader', config: { name: 'reader' } }] });
});

it('I37 recomputes inferred technology and preserves authored technology', async () => {
  const app = await bind({
    [icons]: library('tech:team-cache'),
    [model]: spec + `model {
  cache = service { icon tech:team-cache }
  pinned = service { technology 'Authored' icon tech:team-cache }
}
`,
  });
  expect(app.getElement('cache')?.technology).toBe('Team Cache');
  expect(app.getElement('pinned')?.technology).toBe('Authored');
  app.renameLibraryIcon({ name: 'tech:team-cache' }, 'bootstrap:team-cache');
  expect(app.getElement('cache')).toMatchObject({ bodyIcon: 'bootstrap:team-cache', technology: undefined });
  expect(app.getElement('pinned')?.technology).toBe('Authored');
});
