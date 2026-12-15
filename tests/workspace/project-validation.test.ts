import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LikeC4Model } from '@likec4/core/model';
import { isLikeC4Builtin } from '@likec4/language-server/likec4lib';
import { AstUtils, type AstNode, type LangiumDocument, type Reference } from 'langium';
import { afterEach, expect, it, vi } from 'vitest';
import { LikeC4Workspace, WorkspaceProjectError } from '../../src/index.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

type Services = ReturnType<typeof import('@likec4/language-server/module').createLanguageServices>;
const probe = vi.hoisted(() => ({
  built: undefined as ((services: Services) => void) | undefined,
  layout: undefined as ((project: string | undefined, model: LikeC4Model.Computed) => void) | undefined,
  layoutResult: undefined as ((project: string | undefined, viewIds: string[]) => void) | undefined,
}));

vi.mock('@likec4/language-server/module', async importOriginal => {
  const actual = await importOriginal<typeof import('@likec4/language-server/module')>();
  return {
    ...actual,
    createLanguageServices: (...args: Parameters<typeof actual.createLanguageServices>) => {
      const services = actual.createLanguageServices(...args);
      const { DocumentBuilder: builder, WorkspaceManager: workspace } = services.shared.workspace;
      const initialize = workspace.initializeWorkspace.bind(workspace);
      let initialized = false;
      workspace.initializeWorkspace = async (...args) => {
        await initialize(...args);
        initialized = true;
      };
      const build = builder.build.bind(builder);
      builder.build = async (...args) => {
        await build(...args);
        if (initialized && args[1]?.validation === true) probe.built?.(services);
      };
      const language = services.likec4.likec4.LanguageServices;
      const diagrams = language.diagrams.bind(language);
      language.diagrams = async (project, token) => {
        if (probe.layout) probe.layout(project, await language.computedModel(project, token));
        const result = await diagrams(project, token);
        probe.layoutResult?.(project, result.map(diagram => diagram.id));
        return result;
      };
      return services;
    },
  };
});

afterEach(() => {
  probe.built = undefined;
  probe.layout = undefined;
  probe.layoutResult = undefined;
});

type Files = Record<string, string>;
type RefNode = AstNode & { value?: Reference<AstNode> };

function input(files: Files, configs: Files) {
  return LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
}

function targetReference(document: LangiumDocument, relationType: string, text: string) {
  for (const node of AstUtils.streamAst(document.parseResult.value)) {
    if (node.$type !== relationType) continue;
    const target = (node as AstNode & { target?: AstNode }).target;
    if (!target) continue;
    const reference = AstUtils.streamAst(target).map(n => (n as RefNode).value).find(ref => ref?.$refText === text);
    if (reference) return reference;
  }
  throw new Error(`Test reference '${text}' not found`);
}

function nativeFiles(services: Services, witnesses: Files) {
  const { LangiumDocuments, ProjectsManager } = services.shared.workspace;
  return LangiumDocuments.all.filter(document => !isLikeC4Builtin(document)).map(document => {
    const matches = Object.entries(witnesses).filter(([, witness]) => document.textDocument.getText().includes(witness));
    expect(matches, document.uri.toString()).toHaveLength(1);
    return { document, file: matches[0][0], project: ProjectsManager.ownerProjectId(document) };
  }).toArray();
}

it.skipIf(sep === '\\').each([
  { first: 'app/a/z.c4', name: 'tech:order-dup' },
  { first: 'app/a/a.c4', name: 'tech:order-pair' },
])('I06 native links and the icon read select $first before a literal backslash', async ({ first, name }) => {
  const other = 'app/a\\a.c4';
  const library = `likec4lib { icons { ${name} } }\n`;
  const workspace = await input({
    [other]: library + `model { second = service { icon ${name} } }`,
    [first]: library + `specification { element service }\nmodel { first = service { icon ${name} } }`,
  }, { 'app/likec4.config.json': '{name:"app"}' });
  expect(workspace.bind('app').getLibraryIcon(name)).toMatchObject({ kind: 'custom', file: first });
  const linked: (string | undefined)[] = [];
  probe.built = services => {
    const native = nativeFiles(services, { [first]: 'first = service', [other]: 'second = service' });
    for (const { document } of native) {
      for (const node of AstUtils.streamAst(document.parseResult.value)) {
        if (node.$type !== 'IconProperty') continue;
        const { libicon } = node as AstNode & { libicon: Reference<AstNode> };
        const target = libicon.ref && AstUtils.getDocument(libicon.ref);
        linked.push(native.find(entry => entry.document === target)?.file);
      }
    }
  };
  await workspace.validateModel({ layout: false });
  expect(linked).toEqual([first, first]);
});

it.each([
  { shared: 'shared/node_modules/common.c4', filter: false, repetitions: 1 },
  { shared: 'shared/common.c4', filter: true, repetitions: 2 },
])('V01 projects the exact native documents, links and icon scope for $shared', async ({ shared, filter, repetitions }) => {
  const alpha = 'alpha/model.c4';
  const beta = 'beta/model.c4';
  const orphan = 'loose/orphan.c4';
  const earlier = '0-icons/first.c4';
  const firstPriority = 'alpha/a2.c4';
  const laterPriority = 'alpha/a10.c4';
  const omitted = 'shared/omitted.c4';
  const files = {
    [alpha]: `specification { element service deploymentNode zone }
likec4lib { icons { tech:alpha-mark tech:overlap-mark tech:postgresql } }
model { available = service 'Alpha witness' }
deployment { zone onlyAlpha }`,
    [beta]: `specification { element service deploymentNode zone }
likec4lib { icons { tech:beta-mark } }
model { other = service 'Beta witness' }`,
    [orphan]: `specification { element service }
model { orphan = service 'Orphan witness' }`,
    [earlier]: `likec4lib { icons { tech:overlap-mark } }
// First declaration witness`,
    [laterPriority]: 'likec4lib { icons { tech:priority-mark } }\n// Later priority witness',
    [firstPriority]: 'likec4lib { icons { tech:priority-mark } }\n// Early priority witness',
    [shared]: `likec4lib { icons { tech:shared-mark } }
model {
  common = service 'Shared witness' { icon tech:shared-mark }
${'  common -> available\n'.repeat(repetitions)}  available -> common
  other -> common
  common -> common
  overlap = service { icon tech:overlap-mark }
  builtinOverlap = service { icon tech:postgresql }
  priority = service { icon tech:priority-mark }
  engine = service { icon tech:go }
  cloud = service { icon azure:virtual-machine }
}
deployment {
  zone commonZone
  onlyAlpha -> commonZone
  commonZone -> onlyAlpha
  commonZone ->
}`,
    ...(filter && { [omitted]: `likec4lib { icons { tech:omitted-mark } }
model { missing = unknownKind 'Omitted witness' }` }),
  };
  const configs = Object.fromEntries(['alpha', 'beta'].map(name => [
    `${name}/likec4.config.json`, JSON.stringify({ name, include: { paths: ['../shared'] }, exclude: filter ? ['**/omitted.c4'] : [] }),
  ]));
  const workspace = await input(files, configs);
  // The physical winner precedes alpha by path but belongs to the last virtual project.
  expect(workspace.projects.map(({ id }) => id)).toEqual(['alpha', 'beta', 'default']);
  const expected = [
    `alpha:${alpha}`, `alpha:${firstPriority}`, `alpha:${laterPriority}`, `alpha:${shared}`,
    `beta:${beta}`, `beta:${shared}`, `default:${orphan}`, `default:${earlier}`,
  ].sort();
  const inventory = workspace.projects.flatMap(project => project.files.map(file => `${project.id}:${file}`)).sort();
  expect(inventory).toEqual(expected);
  const iconTargets = [
    { name: 'tech:shared-mark', kind: 'custom', file: shared },
    { name: 'tech:overlap-mark', kind: 'custom', file: earlier },
    { name: 'tech:postgresql', kind: 'custom', file: alpha },
    { name: 'tech:priority-mark', kind: 'custom', file: firstPriority },
    { name: 'tech:go', kind: 'builtin', file: undefined },
    { name: 'azure:virtual-machine', kind: 'builtin', file: undefined },
  ];
  for (const project of ['alpha', 'beta']) {
    const bound = workspace.bind(project);
    expect(bound.listLibraryIconUses({ file: shared })).toMatchObject(iconTargets.map(({ name, kind, file }) => ({
      name, target: { name, kind, ...(file && { file }) },
    })));
  }
  let inspected = 0;
  probe.built = services => {
    const native = nativeFiles(services, {
      [alpha]: 'Alpha witness', [beta]: 'Beta witness', [orphan]: 'Orphan witness', [shared]: 'Shared witness',
      [earlier]: 'First declaration witness', [omitted]: 'Omitted witness',
      [firstPriority]: 'Early priority witness', [laterPriority]: 'Later priority witness',
    });
    const contributions = native.map(({ project, file }) => `${project}:${file}`).sort();
    expect(contributions).toEqual(expected);
    expect(contributions).toEqual(inventory);

    const alphaShared = native.find(entry => entry.project === 'alpha' && entry.file === shared)!.document;
    const betaShared = native.find(entry => entry.project === 'beta' && entry.file === shared)!.document;
    const alphaDeclaration = native.find(entry => entry.file === alpha)!.document;
    const resolved = targetReference(alphaShared, 'Relation', 'available').ref;
    expect(resolved).toBeDefined();
    expect(AstUtils.getDocument(resolved!)).toBe(alphaDeclaration);
    expect((resolved as AstNode & { name?: string }).name).toBe('available');
    const unresolved = targetReference(betaShared, 'Relation', 'available');
    expect(unresolved.ref).toBeUndefined();
    expect(unresolved.error).toBeDefined();

    for (const document of [alphaShared, betaShared]) {
      type IconProperty = AstNode & { libicon: Reference<AstNode> };
      const icons = AstUtils.streamAst(document.parseResult.value).filter(node => node.$type === 'IconProperty').toArray() as IconProperty[];
      expect(icons.map(({ libicon }) => {
        const target = libicon.ref && AstUtils.getDocument(libicon.ref);
        return {
          name: libicon.ref?.$cstNode?.text,
          kind: target && (isLikeC4Builtin(target) ? 'builtin' : 'custom'),
          file: native.find(entry => entry.document === target)?.file,
        };
      })).toEqual(iconTargets);
      const icon = icons[0]!;
      const scope = services.likec4.references.ScopeProvider.getScope({ container: icon, property: 'libicon', reference: icon.libicon });
      const fixtureIcons = [
        'tech:alpha-mark', 'tech:beta-mark', 'tech:shared-mark', 'tech:omitted-mark', 'tech:overlap-mark',
        'tech:postgresql', 'tech:priority-mark', 'tech:go', 'azure:virtual-machine',
      ];
      expect(scope.getAllElements().map(candidate => candidate.name).filter(name => fixtureIcons.includes(name)).toArray().sort())
        .toEqual([
          'azure:virtual-machine', 'tech:alpha-mark', 'tech:beta-mark', 'tech:go', 'tech:overlap-mark',
          'tech:overlap-mark', 'tech:postgresql', 'tech:postgresql', 'tech:priority-mark', 'tech:priority-mark', 'tech:shared-mark',
        ]);
    }
    inspected++;
  };

  const located = (project: string, line: number, column: number) =>
    ({ file: shared, project, line, column, origin: 'language-services', message: expect.any(String) });
  const alphaDiagnostics = [
    located('alpha', 5 + repetitions, 3),
    located('alpha', 6 + repetitions, 3),
    located('alpha', 17 + repetitions, 3),
    located('alpha', 18 + repetitions, 1),
  ];
  const betaDiagnostics = [
    ...Array.from({ length: repetitions }, (_, i) => located('beta', 4 + i, 13)),
    located('beta', 4 + repetitions, 3),
    located('beta', 6 + repetitions, 3),
    located('beta', 15 + repetitions, 3),
    located('beta', 16 + repetitions, 17),
    located('beta', 17 + repetitions, 3),
    located('beta', 18 + repetitions, 1),
  ];
  const byLocation = (a: { line?: number }, b: { line?: number }) => (a.line ?? 0) - (b.line ?? 0);
  const selectedAlpha = await workspace.bind('alpha').validateModel({ layout: false });
  const selectedBeta = await workspace.validateModel({ project: 'beta', layout: false });
  const whole = await workspace.validateModel({ layout: false });
  expect(selectedAlpha.sort(byLocation)).toEqual(alphaDiagnostics);
  expect(selectedBeta.sort(byLocation)).toEqual(betaDiagnostics);
  expect(whole).toHaveLength(alphaDiagnostics.length + betaDiagnostics.length);
  expect(whole).toEqual(expect.arrayContaining([...alphaDiagnostics, ...betaDiagnostics]));
  expect(inspected).toBe(3);
});

it('V01 reports D822 only when layout builds the consumer model', async () => {
  const main = 'app/model.c4';
  const provider = 'provider/model.c4';
  const files = {
    [main]: `import remote from 'provider'
specification { deploymentNode zone }
deployment {
  zone prod { replica = instanceOf remote }
  zone origin
  origin -> prod.replica.leaf 'Descendant witness'
}`,
    [provider]: `specification { element service }
model { remote = service 'Provider witness' { leaf = service } }
views { view providerOverview { include * } }`,
  };
  const workspace = await input(files, {
    'app/likec4.config.json': '{name:"app"}',
    'provider/likec4.config.json': '{name:"provider"}',
  });
  const app = workspace.bind('app');
  expect(app.listDeploymentRelationships()[0]?.target).toEqual({ id: 'prod.replica', element: '@provider.remote.leaf' });
  probe.built = services => {
    const docs = nativeFiles(services, { [main]: 'Descendant witness', [provider]: 'Provider witness' });
    const doc = docs.find(entry => entry.file === main)!.document;
    const leaf = targetReference(doc, 'DeploymentRelation', 'leaf').ref;
    expect(leaf?.$cstNode?.text).toBe('leaf = service');
    expect(AstUtils.getDocument(leaf!)).toBe(docs.find(entry => entry.file === provider)!.document);
  };
  expect(await app.validateModel({ layout: false })).toEqual([]);
  const failure = { origin: 'views', project: 'app', message: expect.stringContaining('Element remote.leaf not found') };
  expect(await app.validateModel()).toEqual([failure]);
  const healthy: string[] = [];
  probe.layout = (project, model) => {
    if (model.findView('providerOverview')) healthy.push(project!);
  };
  expect(await workspace.validateModel()).toEqual([failure]);
  expect(healthy).toEqual(['provider']);
});

it.each(['memory', 'directory'] as const)('validates signed provider and shared contributions from %s', async (mode) => {
  const main = 'app/model.c4';
  const provider = 'provider/model.c4';
  const shared = 'shared/model.c4';
  const configs = {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
    'provider/likec4.config.json': '{"name":"provider"}',
    'other/likec4.config.json': '{"name":"other"}',
  };
  const files = {
    [main]: "\uFEFFimport remote from 'provider'\n"
      + 'specification { element service deploymentNode zone }\n'
      + 'model { api = service api -> remote api -> common }\n'
      + 'views { view signedOverview { include api, common } }\n',
    [provider]: '\uFEFFspecification { element service }\nmodel { remote = service { leaf = service } }\n',
    [shared]: '\uFEFFmodel { common = service }\n',
    'other/model.c4': '\uFEFFspecification { element service }\nmodel { separate = service }\n',
  };
  const root = mode === 'directory' ? fs.mkdtempSync(join(tmpdir(), 'likec4-signed-project-')) : undefined;
  const load = async (sources: Files) => {
    if (root === undefined) return input(sources, configs);
    for (const [file, source] of Object.entries({ ...sources, ...configs })) {
      const destination = join(root, file);
      fs.mkdirSync(dirname(destination), { recursive: true });
      fs.writeFileSync(destination, source);
    }
    return LikeC4Workspace.fromDirectory(root);
  };
  try {
    const workspace = await load(files);
    const app = workspace.bind('app');
    expect(app.getElement('@provider.remote')?.fqn).toBe('@provider.remote');
    expect(app.getElement('common')?.fqn).toBe('common');
    expect(app.getElement('separate')).toBeNull();
    for (const file of [shared, provider]) {
      expect(() => app.addElement(null, { file, name: 'rejected', kind: 'service' }))
        .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'file' }));
    }
    expect(app.serialize()).toEqual(files);
    expect(await app.validateModel({ layout: false })).toEqual([]);
    const rendered: string[] = [];
    probe.layoutResult = (project, views) => {
      if (project === 'app') rendered.push(...views);
    };
    expect(await workspace.validateModel({ project: 'app' })).toEqual([]);
    expect(rendered).toContain('signedOverview');
    expect(await workspace.validateModel()).toEqual([]);

    const descendant = await load({
      ...files,
      [main]: files[main] + 'deployment { zone prod { replica = instanceOf remote } zone origin origin -> prod.replica.leaf }\n',
    });
    expect(await descendant.validateModel({ project: 'app', layout: false })).toEqual([]);
    expect(await descendant.validateModel({ project: 'other' })).toEqual([]);
    const failure = { origin: 'views', project: 'app', message: expect.stringContaining('remote.leaf') };
    expect(await descendant.validateModel({ project: 'app' })).toEqual([failure]);
    expect(await descendant.validateModel()).toEqual([failure]);
  } finally {
    if (root !== undefined) fs.rmSync(root, { recursive: true, force: true });
  }
});

it('V02 validates the exact default and continues layout after project failures', async () => {
  const namedFile = 'app/model.c4';
  const looseFile = 'loose/orphan.c4';
  const workspace = await input({
    [namedFile]: `import orphan from 'default'
specification { element service }
model {
  appRoot = service
  appRoot -> orphan
  bad = missingAppKind
}
views { view appOverview { include * } }`,
    [looseFile]: `import appRoot from 'app'
specification { element service }
model {
  orphan = service
  orphan -> appRoot
  bad = missingDefaultKind
}
views { view orphanOverview { include * } }`,
  }, { 'app/likec4.config.json': '{name:"app"}' });
  const observed: Array<string | undefined> = [];
  probe.layout = (project, model) => {
    observed.push(project);
    if (model.findView('appOverview')) {
      expect(model.findElement('@default.orphan')?.title).toBe('orphan');
      throw new Error('Named layout fixture');
    }
    expect(model.findView('orphanOverview')?.id).toBe('orphanOverview');
    expect(model.findElement('@app.appRoot')?.title).toBe('appRoot');
    throw new Error('Default layout fixture');
  };
  const named = { origin: 'language-services', project: 'app', file: namedFile, line: 6, column: 9, message: expect.any(String) };
  const loose = { ...named, project: 'default', file: looseFile };
  const namedLayout = { origin: 'views', project: 'app', message: 'Named layout fixture' };
  const looseLayout = { origin: 'views', project: 'default', message: 'Default layout fixture' };
  const invalid = workspace.validateModel({ project: 'absent', layout: false });
  await expect(invalid).rejects.toBeInstanceOf(WorkspaceProjectError);
  await expect(invalid).rejects.toMatchObject({ project: 'absent', available: ['app', 'default'] });
  expect(await workspace.validateModel({ project: 'default' })).toEqual([loose, looseLayout]);
  expect(await workspace.bind('app').validateModel()).toEqual([named, namedLayout]);
  expect(await workspace.validateModel()).toEqual([named, loose, namedLayout, looseLayout]);
  expect(await workspace.validateModel({ layout: false })).toEqual([named, loose]);
  expect(observed).toEqual(['default', 'app', 'app', 'default']);
});

it('V03 keeps overlapping sources, project diagnostics and layout flags independent', async () => {
  const file = 'workspace/source %#?.c4';
  const unchanged = {
    'workspace/support.c4': 'specification { element service }',
    'provider/model.c4': `specification { element service }
model { providerRoot = service }
views { view providerLayout { include * } }`,
  };
  const first = (await input({
    ...unchanged,
    [file]: `import providerRoot from 'provider'
model { appRoot = service { #missingTag }
  appRoot -> providerRoot
}
views { view firstLayout { include * } }`,
  }, {
    'workspace/likec4.config.json': '{name:"first"}',
    'provider/likec4.config.json': '{name:"provider"}',
  })).bind('first');
  const second = (await input({
    [file]: `specification { element service }
model {
  broken = missingKind
}`,
  }, { 'workspace/likec4.config.json': '{name:"second"}' })).bind('second');
  const layouts: Array<string | undefined> = [];
  probe.layout = (project, model) => {
    layouts.push(project);
    expect(model.findView('firstLayout')?.id).toBe('firstLayout');
    console.error('upstream validation fixture');
    throw new Error('First snapshot layout fixture');
  };

  const output = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const before = first.validateModel();
    expect(first.updateElement('appRoot', { tags: [] }).changedFiles).toEqual([file]);
    const after = first.validateModel({ layout: false });
    const other = second.validateModel({ layout: false });
    console.error('caller output fixture');
    const [old, fresh, unrelated] = await Promise.all([before, after, other]);
    expect(old).toEqual([
      { origin: 'language-services', project: 'first', file, line: 2, column: 29, message: expect.any(String) },
      { origin: 'views', project: 'first', message: 'First snapshot layout fixture' },
    ]);
    expect(fresh).toEqual([]);
    expect(unrelated).toEqual([{ origin: 'language-services', project: 'second', file, line: 3, column: 12, message: expect.any(String) }]);
    expect(layouts).toEqual(['first']);
    expect(output.mock.calls).toEqual([['caller output fixture']]);
  } finally {
    output.mockRestore();
  }

  const written = first.serialize();
  expect(written).toMatchObject(unchanged);
  await expectValidLikeC4({ ...unchanged, [file]: written[file]! }, {
    configuredProjects: [
      { root: 'workspace', config: { name: 'first' }, members: ['workspace/source %#?.c4', 'workspace/support.c4'] },
      { root: 'provider', config: { name: 'provider' }, members: ['provider/model.c4'] },
    ],
    expectedViews: { first: ['index', 'firstLayout'], provider: ['index', 'providerLayout'], default: [] },
  });
});

it.each([
  { padding: 'xl', text: 'xs', css: true },
  { padding: 'xl', text: undefined, css: false },
  { padding: undefined, text: 'xs', css: false },
] as const)('V03 lays out deployment with padding $padding and text $text while resources stay inert', async ({
  padding, text, css: withCss,
}) => {
  const root = fs.mkdtempSync(join(tmpdir(), 'likec4-project-validate-'));
  const configFile = 'app/likec4.config.json';
  const fragment = 'app/style-defaults.json5';
  const sourceFile = 'app/model.c4';
  const asset = 'app/assets/logo.svg';
  const css = 'app/theme.css';
  const manual = 'app/manual/deployOverview.likec4.snap';
  const fixture = {
    [configFile]: JSON.stringify({
      name: 'app',
      extends: padding && './style-defaults.json5',
      imageAliases: { '@assets': './assets' },
      manualLayouts: { outDir: 'manual' },
      styles: { customCss: withCss ? './theme.css' : undefined, defaults: { text, color: 'red' } },
    }),
    [fragment]: JSON.stringify({ styles: { defaults: { padding } } }),
    [sourceFile]: `specification {
  element service
  deploymentNode zone
}
model { appRoot = service { icon @assets/logo.svg } }
deployment { zone prod { instanceOf appRoot } }
views { deployment view deployOverview { include * } }`,
    [asset]: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    [css]: '.fixture { color: red }',
    [manual]: '{}',
  };
  for (const [path, content] of Object.entries(fixture)) {
    const absolute = join(root, path);
    fs.mkdirSync(dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content);
  }

  const sync = vi.spyOn(fs, 'readFileSync');
  const async = vi.spyOn(fs.promises, 'readFile');
  syncBuiltinESMExports();
  try {
    const workspace = await LikeC4Workspace.fromDirectory(root);
    const layouts: Array<string | undefined> = [];
    const results: Array<[string | undefined, string[]]> = [];
    probe.layout = (project, model) => {
      layouts.push(project);
      expect(model.findView('deployOverview')?.$view.nodes.length).toBeGreaterThan(0);
      expect(model.$styles.defaults).toMatchObject({ color: 'red', ...(padding && { padding }), ...(text && { text }) });
      expect(model.element('appRoot').style.icon).toMatch(/\/assets\/logo\.svg$/);
    };
    probe.layoutResult = (project, viewIds) => results.push([project, viewIds]);
    expect(await workspace.validateModel({ project: 'app' })).toEqual([]);
    expect(await workspace.validateModel({ project: 'app', layout: false })).toEqual([]);
    expect(layouts).toEqual(['app']);
    expect(results).toEqual([['app', expect.arrayContaining(['deployOverview'])]]);
    const readPaths = [...sync.mock.calls, ...async.mock.calls].map(([path]) => path instanceof URL ? fileURLToPath(path) : String(path));
    expect(readPaths).toEqual(expect.arrayContaining([join(root, configFile), join(root, sourceFile)]));
    if (padding) expect(readPaths).toContain(join(root, fragment));
    for (const file of [asset, css, manual]) expect(readPaths).not.toContain(join(root, file));
  } finally {
    sync.mockRestore();
    async.mockRestore();
    syncBuiltinESMExports();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
