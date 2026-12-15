import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LikeC4Model } from '@likec4/core/model';
import { isLikeC4Builtin } from '@likec4/language-server/likec4lib';
import { AstUtils, type AstNode, type LangiumDocument, type Reference } from 'langium';
import { afterEach, expect, it, vi } from 'vitest';
import { LikeC4Workspace, WorkspaceProjectError, type ValidationRecord } from '../../src/index.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

type Services = ReturnType<typeof import('@likec4/language-server/module').createLanguageServices>;
const probe = vi.hoisted(() => ({
  built: undefined as ((services: Services) => void) | undefined,
  layout: undefined as ((project: string | undefined, model: LikeC4Model.Computed) => void) | undefined,
  layoutResult: undefined as ((project: string | undefined, viewIds: string[]) => void) | undefined,
  layoutFailure: undefined as ((project: string | undefined, error: unknown) => void) | undefined,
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
        let result: Awaited<ReturnType<typeof diagrams>>;
        try {
          result = await diagrams(project, token);
        } catch (error) {
          probe.layoutFailure?.(project, error);
          throw error;
        }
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
  probe.layoutFailure = undefined;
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

// lc4m-15.76 (US-1, SC-001, SC-002, ИНВ-1, ИНВ-3, D2): a kept deployment relationship that steps through a local
// instance into a descendant of an imported element; `provider`, the consumer `app` and the independent `other`.

const FAMILY_SPEC = (kinds = '') => `specification {\n  element system\n  deploymentNode zone\n${kinds}}\n`;
const FAMILY_PROVIDER = FAMILY_SPEC() + 'model {\n  remote = system {\n    leaf = system\n    mid = system {\n      leaf = system\n    }\n  }\n}\n'
  + 'views {\n  view providerOverview {\n    include *\n  }\n}\n';
const FAMILY_AFFECTED = '  origin -> prod.replica.leaf\n';

interface FamilySource {
  /** Lines at the top level of the `deployment` block */
  top?: string;
  /** Lines in the body of the node `prod` */
  prod?: string;
  /** One line in the body of the instance `prod.replica` */
  replica?: string;
  /** Text after the `deployment` block */
  after?: string;
  /** Lines added to the consumer's `model` block */
  model?: string;
  /** Lines added to the consumer's specification */
  kinds?: string;
  /** Declare `prod.deep = instanceOf remote.mid` (default true) */
  deep?: boolean;
}

/** A consumer: imports `remote`, `prod` hosts instances of `remote` and `remote.mid`, `origin` is a plain zone; its authored view is `<project>Overview`. */
function familyConsumer(project: string, { top = '', prod = '', replica, after = '', model = '', kinds = '', deep = true }: FamilySource): string {
  return "import remote from 'provider'\n" + FAMILY_SPEC(kinds) + `model {\n  local = system\n${model}}\n`
    + 'deployment {\n  prod = zone {\n    replica = instanceOf remote' + (replica === undefined ? '' : ` {\n      ${replica}\n    }`) + '\n'
    + (deep ? '    deep = instanceOf remote.mid\n' : '') + prod + '  }\n  origin = zone\n' + top + '}\n' + after
    + `views {\n  view ${project}Overview {\n    include *\n  }\n}\n`;
}

/** The family workspace: `provider`, the consumers (`app` unless named), and `other` with `otherModel` lines. */
function family(source: FamilySource, options: { consumers?: string[]; otherModel?: string } = {}) {
  const { consumers = ['app'], otherModel = '' } = options;
  const files: Files = {
    'provider/model.c4': FAMILY_PROVIDER,
    'other/model.c4': `specification {\n  element system\n}\nmodel {\n  isolated = system\n${otherModel}}\nviews {\n  view otherOverview {\n    include *\n  }\n}\n`,
  };
  const configs: Files = { 'provider/likec4.config.json': '{name:"provider"}', 'other/likec4.config.json': '{name:"other"}' };
  for (const consumer of consumers) {
    files[`${consumer}/model.c4`] = familyConsumer(consumer, source);
    configs[`${consumer}/likec4.config.json`] = `{name:"${consumer}"}`;
  }
  return input(files, configs);
}

/** The records of `run`, the message of each project's failed `diagrams`, and the result of each completed one. */
async function observe(run: () => Promise<ValidationRecord[]>) {
  const failures = new Map<string | undefined, string>();
  const results: Array<[string | undefined, string[]]> = [];
  probe.layoutFailure = (project, error) => failures.set(project, error instanceof Error ? error.message : String(error));
  probe.layoutResult = (project, viewIds) => results.push([project, viewIds]);
  try {
    return { records: await run(), failures, results };
  } finally {
    probe.layoutFailure = undefined;
    probe.layoutResult = undefined;
  }
}

/** The one unlocated `views` record of `project`, with the message of its failed `diagrams`. */
function viewsRecord(project: string, failures: Map<string | undefined, string>): ValidationRecord {
  expect(failures.get(project), project).toEqual(expect.any(String));
  return { origin: 'views', project, message: failures.get(project)! };
}

/** A language record of `project` in `file`, with a position. */
const languageRecord = (project: string, file: string) =>
  ({ origin: 'language-services', project, file, line: expect.any(Number), column: expect.any(Number), message: expect.any(String) });

/** The 1-based position of the one occurrence of `word` in `text`. */
function positionOf(text: string, word: string): { line: number; column: number } {
  const at = text.indexOf(word);
  expect(at, word).toBeGreaterThanOrEqual(0);
  expect(text.indexOf(word, at + 1), word).toBe(-1);
  const lines = text.slice(0, at).split('\n');
  return { line: lines.length, column: lines.at(-1)!.length + 1 };
}

const AFFECTED_CASES: Array<[string, FamilySource]> = [
  ['as target at the top level, instance of the imported root', { top: FAMILY_AFFECTED }],
  ['as source at the top level, instance of the imported root', { top: '  prod.replica.leaf -> origin\n' }],
  ['as target, instance of an imported descendant', { top: '  origin -> prod.deep.leaf\n' }],
  ['as source, instance of an imported descendant', { top: '  prod.deep.leaf -> origin\n' }],
  ['in the body of a node', { prod: '    origin -> replica.leaf\n' }],
  ['in the body of the instance', { replica: 'origin -> replica.leaf' }],
  ['in the body of an extend', { after: 'deployment {\n  extend prod {\n    origin -> prod.replica.leaf\n  }\n}\n' }],
  ['twice in one project', { top: '  origin -> prod.replica.leaf\n  prod.deep.leaf -> origin\n' }],
];

it.each(AFFECTED_CASES)('lc4m-15.76 V04 records: an affected relationship %s', async (_name, source) => {
  const workspace = await family(source);
  const app = workspace.bind('app');
  expect(await app.validateModel({ layout: false })).toEqual([]);
  expect(await workspace.validateModel({ project: 'app', layout: false })).toEqual([]);
  expect(await workspace.validateModel({ layout: false })).toEqual([]);
  for (const run of [() => app.validateModel(), () => workspace.validateModel({ project: 'app' }), () => workspace.validateModel()]) {
    const { records, failures } = await observe(run);
    expect(records).toEqual([viewsRecord('app', failures)]);
  }
  expect(await workspace.validateModel({ project: 'provider' })).toEqual([]);
  expect(await workspace.validateModel({ project: 'other' })).toEqual([]);
});

/** The layout results of the healthy projects when the whole family workspace is checked. */
function expectHealthyLayout(results: Array<[string | undefined, string[]]>): void {
  expect(results.map(([project]) => project).sort()).toEqual(['default', 'other', 'provider']);
  expect(results).toEqual(expect.arrayContaining([
    ['provider', expect.arrayContaining(['providerOverview'])],
    ['other', expect.arrayContaining(['otherOverview'])],
    ['default', []],
  ]));
}

it.each(AFFECTED_CASES)('lc4m-15.76 V04 layout result: an affected relationship %s', async (_name, source) => {
  const workspace = await family(source);
  const whole = await observe(() => workspace.validateModel());
  expectHealthyLayout(whole.results);
  expect([...whole.failures.keys()]).toEqual(['app']);
  for (const run of [() => workspace.bind('app').validateModel(), () => workspace.validateModel({ project: 'app' })]) {
    const exact = await observe(run);
    expect(exact.results).toEqual([]);
    expect([...exact.failures.keys()]).toEqual(['app']);
  }
  const none = await observe(() => workspace.validateModel({ layout: false }));
  expect(none.results).toEqual([]);
  expect(none.failures.size).toBe(0);
});

it('lc4m-15.76 V04 layout: an exact healthy project is the only one laid out', async () => {
  const workspace = await family({ top: FAMILY_AFFECTED });
  const other = await observe(() => workspace.validateModel({ project: 'other' }));
  expect(other.results).toEqual([['other', expect.arrayContaining(['otherOverview'])]]);
  expect(other.failures.size).toBe(0);
});

it('lc4m-15.76 V04 layout: two affected projects give one views record each, the healthy projects are laid out', async () => {
  const workspace = await family({ top: FAMILY_AFFECTED }, { consumers: ['app', 'second'] });
  const { records, failures, results } = await observe(() => workspace.validateModel());
  expect(records).toHaveLength(2);
  expect(records).toEqual(expect.arrayContaining([viewsRecord('app', failures), viewsRecord('second', failures)]));
  expectHealthyLayout(results);
});

it.each<[string, FamilySource]>([
  ['to the instance of the imported root', { top: '  origin -> prod.replica\n' }],
  ['to the instance of an imported descendant', { top: '  origin -> prod.deep\n' }],
  ['to a descendant of a local element through an instance', { model: '  svc = system {\n    part = system\n  }\n', prod: '    box = instanceOf svc\n', top: '  origin -> prod.box.part\n' }],
  ['through an instance of a local root that shadows the import', { model: '  remote = system {\n    leaf = system\n  }\n', deep: false, top: FAMILY_AFFECTED }],
])('lc4m-15.76 V04 control: a relationship %s gives no record and lays out app', async (_name, source) => {
  const workspace = await family(source);
  expect(await workspace.validateModel({ project: 'app', layout: false })).toEqual([]);
  const { records, failures, results } = await observe(() => workspace.validateModel({ project: 'app' }));
  expect(records).toEqual([]);
  expect(failures.size).toBe(0);
  expect(results).toEqual([['app', expect.arrayContaining(['appOverview'])]]);
});

it.each([
  ['source', '  ghost = cache\n  ghost -> prod.replica.leaf\n'],
  ['target', '  ghost = cache\n  prod.replica.leaf -> ghost\n'],
])('lc4m-15.76 V04: an end in a node of an undeclared kind as %s gives the kind record alone until addKind declares it', async (_role, top) => {
  const workspace = await family({ top });
  const app = workspace.bind('app');
  const kind = { ...languageRecord('app', 'app/model.c4'), ...positionOf(familyConsumer('app', { top }), 'cache') };
  expect(await app.validateModel({ layout: false })).toEqual([kind]);
  const before = await observe(() => app.validateModel());
  expect(before.records).toEqual([kind]);
  expect(before.failures.size).toBe(0);

  app.addKind('deploymentNode', 'cache', { file: 'app/model.c4' });
  expect(await app.validateModel({ layout: false })).toEqual([]);
  const after = await observe(() => app.validateModel());
  expect(after.records).toEqual([viewsRecord('app', after.failures)]);
});

it('lc4m-15.76 V04 mixed: a language error of the third project is filtered per selection, language records first', async () => {
  const workspace = await family({ top: FAMILY_AFFECTED }, { otherModel: '  bad = missingKind\n' });
  const language = languageRecord('other', 'other/model.c4');
  expect(await workspace.validateModel({ project: 'app', layout: false })).toEqual([]);
  expect(await workspace.validateModel({ project: 'other', layout: false })).toEqual([language]);
  expect(await workspace.validateModel({ layout: false })).toEqual([language]);
  const app = await observe(() => workspace.validateModel({ project: 'app' }));
  expect(app.records).toEqual([viewsRecord('app', app.failures)]);
  expect(await workspace.validateModel({ project: 'other' })).toEqual([language]);
  const whole = await observe(() => workspace.validateModel());
  expect(whole.records).toEqual([language, viewsRecord('app', whole.failures)]);
});

it('lc4m-15.76 V04 mixed: a language error of the consumer is reported with and without layout', async () => {
  const workspace = await family({ top: FAMILY_AFFECTED, model: '  bad = missingKind\n' });
  const language = languageRecord('app', 'app/model.c4');
  expect(await workspace.validateModel({ project: 'app', layout: false })).toEqual([language]);
  const app = await observe(() => workspace.validateModel({ project: 'app' }));
  expect(app.records).toEqual([language, viewsRecord('app', app.failures)]);
});
