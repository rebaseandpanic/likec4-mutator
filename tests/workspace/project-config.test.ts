import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '@likec4/config/node';
import { afterEach, expect, it, vi } from 'vitest';
import { LikeC4Workspace, WorkspaceConfigError, WorkspacePathError } from '../../src/index.js';

const roots: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function fixture(files: Readonly<Record<string, string>>): string {
  const root = fs.mkdtempSync(join(tmpdir(), 'likec4-config-'));
  roots.push(root);
  for (const [file, text] of Object.entries(files)) {
    const path = join(root, file);
    fs.mkdirSync(dirname(path), { recursive: true });
    fs.writeFileSync(path, text);
  }
  return root;
}

function observeContentReads() {
  const sync = vi.spyOn(fs, 'readFileSync');
  const async = vi.spyOn(fs.promises, 'readFile');
  syncBuiltinESMExports();
  return {
    paths: () => [...sync.mock.calls, ...async.mock.calls].map(([path]) =>
      path instanceof URL ? fileURLToPath(path) : String(path)),
    restore() {
      sync.mockRestore();
      async.mockRestore();
      syncBuiltinESMExports();
    },
  };
}

const configNames = ['likec4.config.json', '.likec4.config.json', '.likec4rc'];
const source = "specification { element service }\nmodel { app = service }";

it.each(configNames)('W06 loads JSON5, derives the name and retains a snapshot for %s', async file => {
  const text = '/* project */ { implicitViews: true, metadata: { owner: null, }, }';
  const path = `store/${file}`;
  const root = fixture({ [path]: text, 'store/app.c4': source });
  const disk = await LikeC4Workspace.fromDirectory(root);
  const supplied = await LikeC4Workspace.fromFiles({
    rootName: 'outside', files: { 'store/app.c4': source }, configs: { [path]: text },
  });
  expect(disk.select()).toMatchObject({ id: 'store', configFile: path, config: { implicitViews: true } });
  expect(supplied.projects).toEqual(disk.projects);
  const virtual = await LikeC4Workspace.fromFiles({
    rootName: 'virtual', files: { 'app.c4': source }, configs: { [file]: text },
  });
  expect(virtual.select().id).toBe('virtual');
  const bound = disk.bind();
  const config = disk.select().config;
  expect(config.metadata).toEqual({ owner: null });
  Reflect.set(config, 'implicitViews', false);
  Reflect.set(config.metadata!, 'owner', 'external edit');
  expect(disk.select().config).toMatchObject({ implicitViews: true, metadata: { owner: null } });
  fs.writeFileSync(join(root, path), '{ name: "renamed", implicitViews: false }');
  const reloaded = await LikeC4Workspace.fromDirectory(root);
  expect(reloaded.bind().project).toMatchObject({ id: 'renamed', config: { implicitViews: false } });
  expect(bound.project).toMatchObject({ id: 'store', config: { implicitViews: true } });
  const blank = await LikeC4Workspace.fromFiles({
    rootName: 'blank', files: { 'app.c4': source }, configs: { [file]: ' \n\t ' },
  });
  expect(blank.select()).toMatchObject({ id: 'blank', configFile: file, files: ['app.c4'] });
  await expect(LikeC4Workspace.fromFiles({
    rootName: 'invalid.root', files: {}, configs: { [file]: text },
  })).rejects.toMatchObject({ name: 'WorkspaceConfigError', file, field: 'name' });
  await expect(LikeC4Workspace.fromDirectory(fixture({ [`invalid.root/${file}`]: text })))
    .rejects.toMatchObject({ name: 'WorkspaceConfigError', file: `invalid.root/${file}`, field: 'name' });
});

it('W07 merges inherited styles in LikeC4 order and keeps root settings', async () => {
  const files = {
    'app/.likec4rc': `{
      name: "app",
      extends: ["../base/first.json", "../base/later.json"],
      styles: {defaults: {color: "blue"}},
      imageAliases: {"@": "./assets", "@other": "../assets"},
      implicitViews: true,
      inferTechnologyFromIcon: false
    }`,
    'app/app.c4': source,
    'clean/.likec4rc': '{name:"clean"}',
    'spacing/.likec4rc': '{styles:{defaults:{padding:"xl"}}}',
    'type/.likec4rc': '{styles:{defaults:{text:"xs"}}}',
    'base/first.json': '{extends:"nested/deep.json", styles:{defaults:{color:"red", border:"solid"}}}',
    'base/later.json': '{name:"ancestor", styles:{defaults:{border:"dashed"}}, inferTechnologyFromIcon:true}',
    'base/nested/deep.json': '{include:{paths:["../../external"]}, styles:{defaults:{size:"lg"}}}',
    'external/loose.c4': 'model { loose = service }',
  };
  const root = fixture(files);
  const pinned = await loadConfig(join(root, 'app/.likec4rc'));
  const workspace = await LikeC4Workspace.fromDirectory(root);
  const app = workspace.select('app');
  expect(app.config.styles?.defaults).toMatchObject({ color: 'blue', border: 'dashed', size: 'lg' });
  expect(app.config.styles).toEqual(pinned.styles);
  expect(app.files).toEqual(['app/app.c4']);
  expect(app.config).toMatchObject({
    name: 'app',
    imageAliases: { '@': './assets', '@other': '../assets' },
    inferTechnologyFromIcon: false,
    implicitViews: true,
  });
  expect(workspace.select('clean').config).toMatchObject({
    imageAliases: { '@': './images' }, inferTechnologyFromIcon: true, implicitViews: false,
  });
  expect(workspace.select('clean').config).not.toHaveProperty('styles');
  expect(workspace.select('spacing').config.styles?.defaults).toStrictEqual({ padding: 'xl' });
  expect(workspace.select('type').config.styles?.defaults).toStrictEqual({ text: 'xs' });
});

it.each([
  { body: '{ nonsense', field: undefined, cause: SyntaxError },
  { body: 'null', field: undefined },
  { body: '[]', field: undefined },
  { body: '{ landingPage: 42 }', field: undefined },
  { body: '{ implicitViews: "yes" }', field: 'implicitViews' },
  { body: '{ styles: { defaults: {"  → at misleading": true} } }', field: 'styles.defaults' },
  { body: '{ name: "default" }', field: 'name' },
  { body: '{ name: "a.b" }', field: 'name' },
  { body: '{ name: "a@b" }', field: 'name' },
  { body: '{ name: "a#b" }', field: 'name' },
  { body: '{ name: "" }', field: 'name' },
  { body: '{ name: 42 }', field: 'name' },
])('W08 reports located JSON5 and schema failures for $body', async ({ body, field, cause }) => {
  const file = 'app/.likec4rc';
  const load = LikeC4Workspace.fromDirectory(fixture({ [file]: body }));
  await expect(load).rejects.toBeInstanceOf(WorkspaceConfigError);
  await expect(load).rejects.toMatchObject({ file, field });
  if (cause) await expect(load).rejects.toHaveProperty('cause', expect.any(cause));
});

it('W08 reports competing roots, missing ancestors and inheritance cycles', async () => {
  const load = (files: Record<string, string>) => LikeC4Workspace.fromDirectory(fixture(files));
  await expect(load({ 'app/.likec4rc': '{}', 'app/likec4.config.json': '{}' })).rejects.toMatchObject({
    name: 'WorkspaceConfigError', file: 'app/likec4.config.json', field: undefined,
  });
  const missing = '../missing.json';
  const configs = {
    'app/.likec4rc': JSON.stringify({ extends: ['../first.json', missing] }),
    'first.json': '{}',
  };
  const expected = { name: 'WorkspaceConfigError', file: 'app/.likec4rc', field: 'extends' };
  await expect(load(configs)).rejects.toMatchObject({ ...expected, message: expect.stringContaining(missing) });
  await expect(LikeC4Workspace.fromFiles({ rootName: 'app', files: {}, configs })).rejects.toMatchObject(expected);
  await expect(load({
    'app/.likec4rc': '{extends:"../first.json"}',
    'first.json': '{extends:"second.json"}',
    'second.json': '{extends:"first.json"}',
  })).rejects.toMatchObject({ name: 'WorkspaceConfigError', file: 'second.json', field: 'extends' });
});

it('W08 rejects an explicit exclusion that LikeC4 cannot install before reading DSL', async () => {
  const root = fixture({
    '.likec4rc': JSON.stringify({ name: 'app', exclude: ['a'.repeat(65_537)] }),
    'app.c4': source,
  });
  const observed = observeContentReads();
  try {
    await expect(LikeC4Workspace.fromDirectory(root)).rejects.toMatchObject({
      name: 'WorkspaceConfigError', file: '.likec4rc', field: 'exclude',
    });
    expect(observed.paths()).toContain(join(root, '.likec4rc'));
    expect(observed.paths()).not.toContain(join(root, 'app.c4'));
  } finally {
    observed.restore();
  }
});

it('W08 locates include paths that name files and allows absent directories', async () => {
  const file = 'app/.likec4rc';
  const configs = { [file]: '{include:{paths:["../absent","../shared.c4"]}}' };
  const files = { 'app/model.c4': source, 'shared.c4': 'model { shared = service }' };
  const disk = fixture({ ...configs, ...files });
  for (const load of [
    LikeC4Workspace.fromDirectory(disk),
    LikeC4Workspace.fromFiles({ rootName: 'root', files, configs }),
  ]) {
    await expect(load).rejects.toMatchObject({
      name: 'WorkspaceConfigError', file, field: 'include.paths[1]',
    });
  }
  const missingOnly = '{include:{paths:["../absent"]}}';
  fs.writeFileSync(join(disk, file), missingOnly);
  const fromDisk = await LikeC4Workspace.fromDirectory(disk);
  const fromMemory = await LikeC4Workspace.fromFiles({ rootName: 'root', files, configs: { [file]: missingOnly } });
  expect(fromDisk.select('app').files).toEqual(['app/model.c4']);
  expect(fromMemory.projects).toEqual(fromDisk.projects);
  expect(fromDisk.select('default').files).toEqual(['shared.c4']);
  for (const path of ['../shared.c4/child', '../node_modules/fragment.json']) {
    const root = fixture({
      ...files,
      [file]: JSON.stringify({ include: { paths: ['../absent', path] } }),
      'node_modules/fragment.json': '{}',
    });
    await expect(LikeC4Workspace.fromDirectory(root)).rejects.toMatchObject({
      name: 'WorkspaceConfigError', file, field: 'include.paths[1]',
    });
  }
});

it.each(['js', 'cjs', 'mjs', 'ts', 'cts', 'mts'])('W09 rejects executable .%s configs without opening them', async (extension) => {
  const root = fixture({ 'app.c4': source });
  const marker = join(root, 'marker.txt');
  const file = `likec4.config.${extension}`;
  const path = join(root, file);
  fs.writeFileSync(path, `process.getBuiltinModule("fs").writeFileSync(${JSON.stringify(marker)}, "executed");`);
  const observed = observeContentReads();
  try {
    await expect(LikeC4Workspace.fromDirectory(root)).rejects.toMatchObject({ name: 'WorkspaceConfigError', file });
    expect(observed.paths()).not.toContain(path);
  } finally {
    observed.restore();
  }
  expect(fs.existsSync(marker)).toBe(false);
});

it('W09 refuses non-data extends targets without reading their contents', async () => {
  const direct = fixture({
    '.likec4rc': '{extends:"node_modules/likec4.config.js"}',
    'node_modules/fragment.json': '{styles:{defaults:{color:"red"}}}',
  });
  fs.symlinkSync('fragment.json', join(direct, 'node_modules/likec4.config.js'));
  const indirect = fixture({
    '.likec4rc': '{extends:"fragment.json"}',
    'node_modules/likec4.config.ts': '{}',
  });
  fs.symlinkSync('node_modules/likec4.config.ts', join(indirect, 'fragment.json'));
  const directory = fixture({ '.likec4rc': '{extends:"data"}', 'data/fragment.json': '{}' });
  const observed = observeContentReads();
  try {
    for (const root of [direct, indirect, directory]) {
      await expect(LikeC4Workspace.fromDirectory(root)).rejects.toMatchObject({
        name: 'WorkspaceConfigError', file: '.likec4rc', field: 'extends',
      });
    }
    await expect(LikeC4Workspace.fromFiles({
      rootName: 'app',
      files: { 'likec4.config.js': '{}' },
      configs: { '.likec4rc': '{extends:"likec4.config.js"}' },
    })).rejects.toMatchObject({ name: 'WorkspaceConfigError', file: '.likec4rc', field: 'extends' });
    for (const path of [join(direct, 'node_modules/likec4.config.js'), join(direct, 'node_modules/fragment.json'),
      join(indirect, 'fragment.json'), join(indirect, 'node_modules/likec4.config.ts'), join(directory, 'data')]) {
      expect(observed.paths()).not.toContain(path);
    }
  } finally {
    observed.restore();
  }
});

it('W09 bounds lexical and symlink input, include and inheritance paths', async () => {
  const outside = fixture({ 'outside.c4': source, 'outside.json': '{styles:{defaults:{color:"red"}}}' });
  const escapedSource = join(outside, 'outside.c4');
  const escapedConfig = join(outside, 'outside.json');
  const allowed = fixture({ '.likec4rc': '{name:"good"}', 'app.c4': source });
  const sourceLink = fixture({});
  fs.symlinkSync(escapedSource, join(sourceLink, 'escaped.c4'));
  const includeLink = fixture({ 'app/.likec4rc': '{include:{paths:["../escaped"]}}' });
  fs.symlinkSync(outside, join(includeLink, 'escaped'), 'dir');
  const ancestorLink = fixture({ 'app/.likec4rc': '{extends:"../escaped.json"}' });
  fs.symlinkSync(escapedConfig, join(ancestorLink, 'escaped.json'));
  const lexicalConfig = fixture({
    '.likec4rc': JSON.stringify({ extends: `../${basename(outside)}/outside.json` }),
  });
  const lexicalInclude = fixture({
    '.likec4rc': JSON.stringify({ include: { paths: [`../${basename(outside)}`] } }),
  });
  const parentInclude = fixture({ '.likec4rc': '{include:{paths:[".."]}}' });
  const roundTrip = fixture({
    '.likec4rc': '{extends:"linked.json"}',
    'styles/base.json': '{styles:{defaults:{color:"blue"}}}',
  });
  fs.symlinkSync(`../${basename(outside)}/../${basename(roundTrip)}/styles/base.json`, join(roundTrip, 'linked.json'));
  const observed = observeContentReads();
  try {
    const bounded = await LikeC4Workspace.fromDirectory(allowed);
    expect(bounded.select().id).toBe('good');
    expect(bounded.sources).toHaveProperty(['app.c4'], source);
    expect(observed.paths()).toEqual(expect.arrayContaining([join(allowed, '.likec4rc'), join(allowed, 'app.c4')]));
    for (const path of ['../outside.c4', join(sep, 'absolute.c4'), '..', '.', `model.c4${sep}`]) {
      await expect(LikeC4Workspace.fromFiles({
        rootName: 'app', files: { [path]: source },
      })).rejects.toMatchObject({ name: 'WorkspacePathError', path });
    }
    const alias = './app.c4';
    await expect(LikeC4Workspace.fromFiles({
      rootName: 'app', files: { 'app.c4': source, [alias]: source },
    })).rejects.toMatchObject({ name: 'WorkspacePathError', path: alias });
    for (const path of ['../base.json', join(sep, 'workspace', 'base.json')]) {
      await expect(LikeC4Workspace.fromFiles({
        rootName: 'app', files: { 'app.c4': source },
        configs: { '.likec4rc': JSON.stringify({ extends: path }), 'base.json': '{}' },
      })).rejects.toMatchObject({ name: 'WorkspaceConfigError', file: '.likec4rc', field: 'extends' });
    }
    await expect(LikeC4Workspace.fromDirectory(sourceLink)).rejects.toMatchObject({
      name: 'WorkspacePathError', path: 'escaped.c4',
      message: expect.stringContaining('resolves outside the workspace'),
    });
    await expect(LikeC4Workspace.fromDirectory(includeLink)).rejects.toMatchObject({
      name: 'WorkspaceConfigError', file: 'app/.likec4rc', field: 'include.paths[0]',
    });
    for (const root of [ancestorLink, lexicalConfig]) {
      await expect(LikeC4Workspace.fromDirectory(root)).rejects.toMatchObject({
        name: 'WorkspaceConfigError', field: 'extends',
        cause: expect.any(WorkspacePathError),
      });
    }
    await expect(LikeC4Workspace.fromDirectory(roundTrip)).rejects.toMatchObject({
      name: 'WorkspaceConfigError', file: '.likec4rc', field: 'extends',
    });
    for (const root of [lexicalInclude, parentInclude]) {
      await expect(LikeC4Workspace.fromDirectory(root)).rejects.toMatchObject({
        name: 'WorkspaceConfigError', file: '.likec4rc', field: 'include.paths[0]',
      });
    }
    for (const path of [escapedSource, escapedConfig, join(sourceLink, 'escaped.c4'),
      join(ancestorLink, 'escaped.json'), join(includeLink, 'escaped/outside.c4'),
      join(roundTrip, 'styles/base.json'), join(roundTrip, 'linked.json')]) {
      expect(observed.paths()).not.toContain(path);
    }
  } finally {
    observed.restore();
  }
  expect(fs.readFileSync(escapedSource, 'utf8')).toBe(source);
  expect(fs.readFileSync(escapedConfig, 'utf8')).toBe('{styles:{defaults:{color:"red"}}}');
});

it('W09 resolves local inheritance through absolute and repeated directory aliases', async () => {
  const root = fixture({
    'app.c4': source,
    'styles/base.json': '{styles:{defaults:{color:"red"}}}',
    'styles/padding.json': '{styles:{defaults:{padding:"xl"}}}',
    'styles/size.json': '{styles:{defaults:{size:"lg"}}}',
  });
  const mount = join(fixture({}), 'mounted');
  fs.symlinkSync(root, mount, 'dir');
  fs.symlinkSync('styles', join(root, 'style-alias'), 'dir');
  const absolute = `${dirname(root)}${sep}.${sep}${sep}${basename(root)}${sep}styles${sep}base.json`;
  fs.symlinkSync(absolute, join(root, 'palette.json'));
  fs.symlinkSync('style-alias/../style-alias/padding.json', join(root, 'padding.json'));
  fs.writeFileSync(join(root, '.likec4rc'), JSON.stringify({
    name: 'app',
    extends: ['palette.json', 'padding.json', relative(mount, join(root, 'styles/size.json'))],
  }));
  const workspace = await LikeC4Workspace.fromDirectory(mount);
  expect(workspace.select('app')).toMatchObject({
    files: ['app.c4'], config: { styles: { defaults: { color: 'red', padding: 'xl', size: 'lg' } } },
  });
});

it('W09 rejects physical aliases and directory cycles before opening DSL', async () => {
  const aliased = fixture({ 'a.c4': source });
  fs.symlinkSync('a.c4', join(aliased, 'z.c4'));
  const cycle = fixture({ 'a.c4': source });
  fs.symlinkSync('.', join(cycle, 'cycle'), 'dir');
  const symlinkCycles = [fixture({}), fixture({})];
  for (const [root, targets] of [
    [symlinkCycles[0], ['z.c4', 'a.c4']],
    [symlinkCycles[1], [join(symlinkCycles[1], 'z.c4'), join(symlinkCycles[1], 'a.c4')]],
  ] as const) {
    fs.symlinkSync(targets[0], join(root, 'a.c4'));
    fs.symlinkSync(targets[1], join(root, 'z.c4'));
  }
  const observed = observeContentReads();
  try {
    await expect(LikeC4Workspace.fromDirectory(aliased)).rejects.toMatchObject({
      name: 'WorkspacePathError', path: 'z.c4',
    });
    await expect(LikeC4Workspace.fromDirectory(cycle)).rejects.toMatchObject({
      name: 'WorkspacePathError', path: 'cycle',
      message: expect.stringContaining('directory symlink cycle'),
    });
    for (const root of symlinkCycles) {
      const load = LikeC4Workspace.fromDirectory(root);
      await expect(load).rejects.toBeInstanceOf(WorkspacePathError);
      await expect(load).rejects.toMatchObject({ path: 'a.c4' });
    }
    for (const path of [join(aliased, 'a.c4'), join(aliased, 'z.c4'), join(cycle, 'a.c4')]) {
      expect(observed.paths()).not.toContain(path);
    }
  } finally {
    observed.restore();
  }
});

it('W09 rejects two discovered names of one disk file before opening DSL', async () => {
  const root = fixture({
    'alpha/.likec4rc': '{name:"alpha"}',
    'alpha/api.c4': source,
    'beta/.likec4rc': '{name:"beta", include:{paths:["../alpha"]}}',
  });
  fs.linkSync(join(root, 'alpha/api.c4'), join(root, 'beta/api.c4'));
  const observed = observeContentReads();
  try {
    const load = LikeC4Workspace.fromDirectory(root);
    await expect(load).rejects.toBeInstanceOf(WorkspacePathError);
    await expect(load).rejects.toMatchObject({ path: 'beta/api.c4', message: expect.stringContaining('alpha/api.c4') });
    for (const file of ['alpha/api.c4', 'beta/api.c4']) {
      expect(observed.paths()).not.toContain(join(root, file));
    }
  } finally {
    observed.restore();
  }
});

it('W09 reads configuration and declared views without opening resources', async () => {
  const resources = ['images/logo.svg', 'styles.css', '.likec4/index.likec4.snap'];
  const root = fixture({
    '.likec4rc': '{name:"app", implicitViews:true, styles:{customCss:"styles.css"}}',
    'app.c4': "specification { element service }\nmodel { app = service { icon @/logo.svg } }\nviews { view index { include * } }",
    ...Object.fromEntries(resources.map(path => [path, 'resource sentinel'])),
  });
  const observed = observeContentReads();
  try {
    const bound = (await LikeC4Workspace.fromDirectory(root)).bind();
    expect(bound.project?.config).toMatchObject({ implicitViews: true, imageAliases: { '@': './images' } });
    expect(bound.validate()).toEqual([]);
    expect(bound.listViews().map(view => view.id)).toEqual(['index']);
    expect(observed.paths()).toEqual(expect.arrayContaining([join(root, '.likec4rc'), join(root, 'app.c4')]));
    for (const resource of resources) expect(observed.paths()).not.toContain(join(root, resource));
  } finally {
    observed.restore();
  }
});
