import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { LikeC4Model } from '@likec4/core/model';
import { isLikeC4Builtin } from '@likec4/language-server/likec4lib';
import { AstUtils, type AstNode, type LangiumDocument, type Reference } from 'langium';
import { afterEach, expect, it, vi } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { LikeC4Workspace, type ValidationRecord } from '../../src/index.js';

type Services = ReturnType<typeof import('@likec4/language-server/module').createLanguageServices>;
const probe = vi.hoisted(() => ({
  built: undefined as ((services: Services) => void) | undefined,
  layout: undefined as ((project: string | undefined, model: LikeC4Model.Computed) => void) | undefined,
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
      workspace.initializeWorkspace = async (...params) => {
        await initialize(...params);
        initialized = true;
      };
      const build = builder.build.bind(builder);
      builder.build = async (...params) => {
        await build(...params);
        if (initialized && params[1]?.validation === true) probe.built?.(services);
      };
      const language = services.likec4.likec4.LanguageServices;
      const diagrams = language.diagrams.bind(language);
      language.diagrams = async (project, token) => {
        if (probe.layout) probe.layout(project, await language.computedModel(project, token));
        return diagrams(project, token);
      };
      return services;
    },
  };
});

const directories: string[] = [];
afterEach(() => {
  probe.built = undefined;
  probe.layout = undefined;
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function directory(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'likec4-cli-projects-'));
  directories.push(root);
  for (const [file, source] of Object.entries(files)) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source);
  }
  return root;
}

async function invoke(root: string, command: string, ...args: string[]) {
  let stdout = '';
  let stderr = '';
  const cli = buildProgram({ stdout: { write: value => stdout += value }, stderr: { write: value => stderr += value } });
  const code = await cli.run([command, '--dir', root, ...args]);
  return { code, stdout, stderr };
}

async function json(root: string, command: string, ...args: string[]) {
  const result = await invoke(root, command, ...args, '--json');
  expect({ code: result.code, stderr: result.stderr }).toEqual({ code: 0, stderr: '' });
  return JSON.parse(result.stdout);
}

it('C01 reads inventory, configuration, imports and icons with exact project selection', async () => {
  const root = directory({
    'alpha/likec4.config.json': '{name:"app",inferTechnologyFromIcon:false,imageAliases:{"@brand":"./assets"},styles:{defaults:{color:"green"}}}',
    'alpha/nested/likec4.config.json': '{name:"app",implicitViews:true}',
    'alpha/model.c4': `import remote from 'app-1'
specification { element service; deploymentNode zone }
likec4lib { icons { tech:portal-mark } }
model { api = service 'Parent API' { icon tech:portal-mark } }
deployment { zone parentZone }`,
    'alpha/nested/model.c4': `specification { element service; deploymentNode zone }
model { api = service 'Nested API'; remote = service }
deployment { zone nestedZone }`,
    'loose/orphan.c4': `specification { element service }
model { orphan = service 'Orphan service' }`,
  });
  const projects = await json(root, 'list-projects') as Array<{ id: string; root: string; files: string[] }>;
  expect(projects.map(({ id, root, files }) => [id, root, files])).toEqual([
    ['app', 'alpha', ['alpha/model.c4']], ['app-1', 'alpha/nested', ['alpha/nested/model.c4']], ['default', '', ['loose/orphan.c4']],
  ]);
  const inventory = await invoke(root, 'list-projects');
  expect([inventory.code, inventory.stderr]).toEqual([0, '']);
  expect(inventory.stdout).toContain('app-1  (alpha/nested)');
  expect(inventory.stdout).toContain('default  (.)');
  expect(inventory.stdout).toContain('loose/orphan.c4');

  expect(await json(root, 'get-project-config', '--project', 'app')).toMatchObject({
    name: 'app', inferTechnologyFromIcon: false, imageAliases: { '@brand': './assets' }, styles: { defaults: { color: 'green' } },
  });
  expect(await json(root, 'get-project-config', '--project', 'app-1')).toMatchObject({ name: 'app', implicitViews: true });
  const config = await invoke(root, 'get-project-config', '--project', 'app-1');
  expect([config.code, config.stderr]).toEqual([0, '']);
  expect(config.stdout).toMatch(/Project:\s+app-1\n/);
  expect(config.stdout).toContain('alpha/nested/likec4.config.json');

  expect(await json(root, 'get-element', '--project', 'app', '--fqn', 'api')).toMatchObject({ title: 'Parent API', style: { color: 'green' } });
  expect(await json(root, 'get-element', '--project', 'app-1', '--fqn', 'api')).toMatchObject({ title: 'Nested API' });
  expect(await json(root, 'get-element', '--project', 'default', '--fqn', 'orphan')).toMatchObject({ fqn: 'orphan', title: 'Orphan service' });
  expect(await json(root, 'list-deployment-nodes', '--project', 'app')).toMatchObject([{ id: 'parentZone' }]);
  expect(await json(root, 'list-deployment-nodes', '--project', 'app-1')).toMatchObject([{ id: 'nestedZone' }]);
  expect(await json(join(root, 'alpha/nested'), 'get-element', '--fqn', 'api')).toMatchObject({ title: 'Nested API' });

  for (const selector of [[], ['--project', 'unknown']]) {
    const failure = await invoke(root, 'get-element', '--fqn', 'api', ...selector);
    expect([failure.code, failure.stdout]).toEqual([1, '']);
    expect(failure.stderr).toContain('app, app-1, default');
  }

  expect(await json(root, 'list-imports', '--project', 'app')).toMatchObject([{
    project: 'app-1', file: 'alpha/model.c4', range: { line: 0, column: 0 }, items: [
      { name: 'remote', range: { line: 0, column: 7 }, target: { fqn: '@app-1.remote', file: 'alpha/nested/model.c4' } },
    ],
  }]);
  const imports = await invoke(root, 'list-imports', '--project', 'app');
  expect([imports.code, imports.stderr]).toEqual([0, '']);
  expect(imports.stdout).toContain('alpha/model.c4:1:1');
  expect(imports.stdout).toContain('@app-1.remote');
  const icon = { name: 'tech:portal-mark', kind: 'custom', file: 'alpha/model.c4', range: { line: 2, column: 20 } };
  expect(await json(root, 'list-library-icons', '--project', 'app-1', '--kind', 'custom')).toMatchObject([icon]);
  expect(await json(root, 'get-library-icon', '--project', 'app', '--name', 'tech:portal-mark')).toMatchObject(icon);
  expect(await json(root, 'list-library-icon-uses', '--project', 'app', '--name', 'tech:portal-mark', '--file', 'alpha/model.c4'))
    .toMatchObject([{ file: 'alpha/model.c4', name: 'tech:portal-mark', target: icon }]);
  const renderedIcon = await invoke(root, 'get-library-icon', '--project', 'app', '--name', 'tech:portal-mark');
  expect([renderedIcon.code, renderedIcon.stderr]).toEqual([0, '']);
  expect(renderedIcon.stdout).toContain('tech:portal-mark');
  expect(renderedIcon.stdout).toContain('alpha/model.c4:3:21');
});

function availableReference(document: LangiumDocument): Reference<AstNode> {
  const ref = AstUtils.streamAst(document.parseResult.value)
    .map(node => (node as AstNode & { value?: Reference<AstNode> }).value)
    .find(candidate => candidate?.$refText === 'available');
  if (!ref) throw new Error('Test target not found');
  return ref;
}

it('C02 validates the same on-disk shared contributions in selected and whole CLI scopes', async () => {
  const alpha = 'alpha/model.c4';
  const beta = 'beta/model.c4';
  const shared = 'shared/common.c4';
  const orphan = 'loose/orphan.c4';
  const omitted = 'shared/omitted.c4';
  const root = directory({
    ...Object.fromEntries(['alpha', 'beta'].map(name => [
      `${name}/likec4.config.json`, JSON.stringify({ name, include: { paths: ['../shared'] }, exclude: ['**/omitted.c4'] }),
    ])),
    [alpha]: `specification { element service }
model {
  available = service 'Alpha witness'
  available -> common
}`,
    [beta]: `specification { element service }
model { other = service 'Beta witness' }`,
    [shared]: `model {
  common = service 'Shared witness'
  common -> available
}`,
    [orphan]: `specification { element service }
model { bad = absentKind 'Orphan witness' }`,
    [omitted]: `model { bad = excludedKind 'Omitted witness' }`,
  });
  const workspace = await LikeC4Workspace.fromDirectory(root);
  const expected = [`alpha:${alpha}`, `alpha:${shared}`, `beta:${beta}`, `beta:${shared}`, `default:${orphan}`].sort();
  const inventory = workspace.projects.flatMap(p => p.files.map(file => `${p.id}:${file}`)).sort();
  expect(inventory).toEqual(expected);
  const witnesses = {
    [alpha]: 'Alpha witness', [beta]: 'Beta witness', [shared]: 'Shared witness', [orphan]: 'Orphan witness', [omitted]: 'Omitted witness',
  };
  let inspected = 0;
  probe.built = services => {
    const { LangiumDocuments, ProjectsManager } = services.shared.workspace;
    const native = LangiumDocuments.all.filter(doc => !isLikeC4Builtin(doc)).map(document => {
      const observed = Object.entries(witnesses).filter(([, witness]) => document.textDocument.getText().includes(witness));
      expect(observed, document.uri.toString()).toHaveLength(1);
      return { document, file: observed[0][0], project: ProjectsManager.ownerProjectId(document) };
    }).toArray();
    const contributions = native.map(({ project, file }) => `${project}:${file}`).sort();
    expect(contributions).toEqual(expected);
    expect(contributions).toEqual(inventory);
    const use = availableReference(native.find(entry => entry.project === 'alpha' && entry.file === shared)!.document);
    expect(use.ref?.$cstNode?.text).toBe("available = service 'Alpha witness'");
    expect(AstUtils.getDocument(use.ref!)).toBe(native.find(entry => entry.file === alpha)!.document);
    const absent = availableReference(native.find(entry => entry.project === 'beta' && entry.file === shared)!.document);
    expect(absent.ref).toBeUndefined();
    expect(absent.error).toBeDefined();
    inspected++;
  };

  const alphaText = await invoke(root, 'validate', '--project', 'alpha', '--no-layout');
  expect(alphaText).toEqual({ code: 0, stderr: '', stdout: 'All files are valid (2 file(s) checked)\n' });
  expect(await json(root, 'validate', '--project', 'alpha', '--no-layout')).toEqual([]);

  for (const [selection, expectedLocations] of [
    [['--project', 'beta'], [['beta', shared, 3, 13]]],
    [[], [['beta', shared, 3, 13], ['default', orphan, 2, 15]]],
  ] as const) {
    const text = await invoke(root, 'validate', ...selection, '--no-layout');
    expect([text.code, text.stdout]).toEqual([1, '']);
    expect(text.stderr.split('\n').filter(Boolean).map(line => line.match(/^\[\w+\] [^:]+:\d+:\d+: /)?.[0]))
      .toEqual(expectedLocations.map(([project, file, line, column]) => `[${project}] ${file}:${line}:${column}: `));
    const output = await invoke(root, 'validate', ...selection, '--no-layout', '--json');
    expect([output.code, output.stderr]).toEqual([1, '']);
    const records = JSON.parse(output.stdout) as ValidationRecord[];
    expect(records.map(r => [r.project, r.file, r.line, r.column])).toEqual(expectedLocations);
    expect(records.every(r => r.origin === 'language-services')).toBe(true);
  }
  expect(inspected).toBe(6);

  probe.built = undefined;
  rmSync(join(root, shared));
  const missing = await invoke(root, 'validate', '--project', 'alpha', '--no-layout', '--json');
  expect([missing.code, missing.stderr]).toEqual([1, '']);
  const diagnostics = JSON.parse(missing.stdout) as ValidationRecord[];
  expect(diagnostics).toContainEqual(expect.objectContaining({ file: alpha, project: 'alpha', origin: 'language-services', line: 4, column: 16 }));
});

it('C02 selects the orphan declaration and layout with an explicit default', async () => {
  const root = directory({
    'app/likec4.config.json': '{name:"app"}',
    'app/model.c4': `specification { element service }
model { appRoot = service }
views { view appOverview { include * } }`,
    'loose/orphan.c4': `specification { element service }
model {
  orphan = service
  broken = absentKind
}
views { view orphanOverview { include * } }`,
  });
  const observed: Array<string | undefined> = [];
  probe.layout = (project, model) => {
    observed.push(project);
    expect(model.findView('orphanOverview')?.id).toBe('orphanOverview');
    expect(model.findView('appOverview')).toBeNull();
    throw new Error('Orphan CLI layout fixture');
  };
  const withLayout = await invoke(root, 'validate', '--project', 'default', '--json');
  expect([withLayout.code, withLayout.stderr]).toEqual([1, '']);
  const diagnostic = expect.objectContaining({ project: 'default', file: 'loose/orphan.c4', origin: 'language-services' });
  expect(JSON.parse(withLayout.stdout)).toEqual([diagnostic, { project: 'default', origin: 'views', message: 'Orphan CLI layout fixture' }]);
  const textLayout = await invoke(root, 'validate', '--project', 'default');
  expect([textLayout.code, textLayout.stdout]).toEqual([1, '']);
  expect(textLayout.stderr).toMatch(/^\[default\] loose\/orphan\.c4:\d+:\d+: /m);
  expect(textLayout.stderr.split('\n')).toContain('[default] Orphan CLI layout fixture');
  const language = await invoke(root, 'validate', '--project', 'default', '--no-layout', '--json');
  expect([language.code, language.stderr]).toEqual([1, '']);
  expect(JSON.parse(language.stdout)).toEqual([diagnostic]);
  expect(observed).toEqual(['default', 'default']);
});
