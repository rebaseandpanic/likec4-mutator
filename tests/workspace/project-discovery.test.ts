import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { WithFileSystem } from '@likec4/language-server/filesystem';
import { createLanguageServices, NoLikeC4ManualLayouts } from '@likec4/language-server/module';
import { URI } from 'langium';
import { afterEach, expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, WorkspaceProjectError } from '../../src/index.js';
import { loadDirectory } from '../../src/cli/files.js';
import { buildProgram } from '../../src/cli/program.js';

const directories: string[] = [];
const source = (name: string) => `model { ${name} = service }`;
const pruned = ['node_modules', '.git', '.svn', '.yarn', '.pnpm'];

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function disk(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'likec4-discovery-'));
  directories.push(root);
  for (const [file, text] of Object.entries(files)) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return root;
}

async function pinnedWorkspace(root: string) {
  const { workspace } = createLanguageServices({ ...WithFileSystem(false), ...NoLikeC4ManualLayouts }).shared;
  for (const { uri } of await workspace.FileSystemProvider.scanProjectFiles(URI.file(root))) {
    await workspace.ProjectsManager.registerConfigFile(uri);
  }
  return workspace;
}

it('W01 discovers supported extensions in LikeC4 order and prunes scanner directories', async () => {
  const files = {
    'project/likec4.config.json': '{ name: "store", include: { paths: ["../shared"] } }',
    'project/a10.likec4': source('ten'),
    'project/a2.like-c4': source('two'),
    'shared/nested/a.c4': source('shared'),
    'outside/loose.c4': source('loose'),
    ...Object.fromEntries(pruned.flatMap((dir, i) => [
      [`outside/${dir}/workspace-sentinel.c4`, source(`workspaceSentinel${i}`)],
      [`shared/${dir}/include-sentinel.c4`, source(`includeSentinel${i}`)],
    ])),
  };
  const root = disk(files);
  const upstream = await pinnedWorkspace(root);
  const [projectId] = upstream.ProjectsManager.all;
  const oracle = (await upstream.FileSystemProvider.readDirectory(URI.file(root), { recursive: true }))
    .filter(({ uri }) => upstream.ProjectsManager.isIncluded(projectId, uri))
    .map(({ uri }) => relative(root, uri.fsPath).split(sep).join('/'));
  const workspace = await LikeC4Workspace.fromDirectory(root);
  expect(workspace.select('store').files).toEqual(['project/a2.like-c4', 'project/a10.likec4', 'shared/nested/a.c4']);
  expect(workspace.select('store').files).toEqual(oracle);
  expect(workspace.select('default').files).toEqual(['outside/loose.c4']);
  for (const dir of pruned) {
    expect(workspace.sources).not.toHaveProperty([`outside/${dir}/workspace-sentinel.c4`]);
    expect(workspace.sources).not.toHaveProperty([`shared/${dir}/include-sentinel.c4`]);
  }

  const aliases = disk({
    'project/.likec4rc': '{ name:"store", include:{paths:["../shared","../vendor"]}, exclude:[] }',
    'project/app.c4': source('app'),
    'shared/legal.c4': source('legal'),
    'node_modules/hidden.c4': source('hidden'),
  });
  symlinkSync('node_modules', join(aliases, 'vendor'), 'dir');
  symlinkSync('missing', join(aliases, '.git'), 'dir');
  symlinkSync('project/app.c4', join(aliases, 'notes.txt'));
  const admitted = await LikeC4Workspace.fromDirectory(aliases);
  expect(admitted.select('store')).toMatchObject({
    files: ['project/app.c4', 'shared/legal.c4'], editableFiles: ['project/app.c4'],
  });
  expect(admitted.select('default').files).toEqual([]);
  expect(Object.keys(admitted.sources)).toEqual(['project/app.c4', 'shared/legal.c4']);
});

it('W02 admits deep shared input in both disk and supplied inventories', async () => {
  const configs = { 'project/.likec4rc': '{name:"store", include:{paths:["../common"], maxDepth:1}}' };
  const files = {
    'project/z.c4': source('zed'),
    'project/a1.c4': source('unpadded'),
    'common/deep/deeper/deepest.c4': source('deep'),
    'project/a01.c4': source('padded'),
    'project/a.c4': source('alpha'),
    'loose.c4': source('loose'),
  };
  const fromDisk = await LikeC4Workspace.fromDirectory(disk({ ...files, ...configs }));
  const supplied = await LikeC4Workspace.fromFiles({ rootName: 'workspace', configs, files });
  const { root, files: members, editableFiles } = supplied.select('store');
  expect(root).toBe('project');
  expect(members).toEqual(['common/deep/deeper/deepest.c4', 'project/a.c4', 'project/a01.c4', 'project/a1.c4', 'project/z.c4']);
  expect(editableFiles).toEqual(['project/a.c4', 'project/a01.c4', 'project/a1.c4', 'project/z.c4']);
  expect(fromDisk.projects).toEqual(supplied.projects);
  expect(fromDisk.sources).toEqual(supplied.sources);
});

it('W01 preserves native relative file names for the legacy CLI selector', async () => {
  const relativeFile = join('nested', 'model.c4');
  const model = 'specification { element service }\nmodel { existing = service }';
  const root = disk({ [relativeFile]: model });
  expect(loadDirectory(root)).toEqual({ [relativeFile]: model });
  let errors = '';
  const program = buildProgram({
    stdout: { write() {} },
    stderr: { write: text => { errors += text; } },
  });
  const code = await program.run([
    'add-element', '--dir', root, '--file', relativeFile, '--id', 'added', '--kind', 'service',
  ]);
  expect(code, errors).toBe(0);
  expect(readFileSync(join(root, relativeFile), 'utf8')).toContain('added = service');
  expect((await LikeC4Workspace.fromDirectory(root)).select().files).toEqual(['nested/model.c4']);
});

it('W03 scopes overlapping parent and child models to their physical owners', async () => {
  const declaration = (label: string) => `
specification {
  element service
  deploymentNode environment
}
model { api = service '${label} API' }
deployment { environment prod '${label} deployment' }
`;
  const workspace = await LikeC4Workspace.fromDirectory(disk({
    'parent/.likec4rc': '{name:"parent", include:{paths:["child"]}}',
    'parent/root.c4': declaration('Parent'),
    'parent/child/.likec4rc': '{name:"child", exclude:["**/excluded.c4"]}',
    'parent/child/root.c4': declaration('Child'),
    'parent/child/extra.c4': source('childOnly'),
    'parent/child/excluded.c4': source('excludedChild'),
    'parentish/root.c4': declaration('Loose'),
  }));
  const parent = workspace.bind('parent');
  const child = workspace.bind('child');
  expect(parent.project).toMatchObject({
    files: ['parent/root.c4'], editableFiles: ['parent/root.c4'],
  });
  expect(child.project).toMatchObject({
    files: ['parent/child/extra.c4', 'parent/child/root.c4'],
    editableFiles: ['parent/child/extra.c4', 'parent/child/root.c4'],
  });
  expect(parent.getElement('api')?.title).toBe('Parent API');
  expect(child.getElement('api')?.title).toBe('Child API');
  expect(parent.getDeploymentNode('prod')?.title).toBe('Parent deployment');
  expect(child.getDeploymentNode('prod')?.title).toBe('Child deployment');
  expect(parent.getElement('childOnly')).toBeNull();
  expect(child.getElement('childOnly')?.fqn).toBe('childOnly');
  expect(workspace.select('default')).toMatchObject({
    files: ['parentish/root.c4'], editableFiles: ['parentish/root.c4'],
  });
  expect(workspace.bind('default').getElement('api')?.title).toBe('Loose API');
  expect(workspace.sources).not.toHaveProperty(['parent/child/excluded.c4']);
});

it('W04 assigns LikeC4 suffixes and selects exact project IDs', async () => {
  const workspaceRoot = disk({
    'app10/.likec4rc': '{name:"store"}',
    'app10/ten.c4': source('ten'),
    'app1/.likec4rc': '{name:"store"}',
    'app1/one.c4': source('one'),
    'app2/.likec4rc': '{name:"store-1"}',
    'app2/two.c4': source('two'),
    'loose.c4': source('loose'),
  });
  const upstream = await pinnedWorkspace(workspaceRoot);
  const workspace = await LikeC4Workspace.fromDirectory(workspaceRoot);
  const identities = workspace.projects.map(({ name, id }) => [name, id]);
  expect(identities).toEqual([['store', 'store'], ['store-1', 'store-1'], ['store', 'store-2'], ['default', 'default']]);
  expect(identities).toEqual(upstream.ProjectsManager.all.map(id => [upstream.ProjectsManager.getProject(id).config.name, id]));
  expect(workspace.bind('store-2').getElement('ten')?.fqn).toBe('ten');
  expect(workspace.bind('default').getElement('loose')?.fqn).toBe('loose');
  expect(workspace.select('store-2').configFile).toBe('app10/.likec4rc');
  expect(workspace.select('default')).not.toHaveProperty('configFile');
  expect(() => workspace.bind()).toThrow(WorkspaceProjectError);
  expect(() => workspace.bind('absent')).toThrow(expect.objectContaining({
    name: 'WorkspaceProjectError',
    project: 'absent',
    available: ['store', 'store-1', 'store-2', 'default'],
  }));
  const one = await LikeC4Workspace.fromFiles({
    rootName: 'root', files: { 'app/one.c4': source('one'), 'loose.c4': source('loose') },
    configs: { 'app/.likec4rc': '{name:"only"}' },
  });
  expect(one.bind().getElement('one')?.fqn).toBe('one');
  expect(one.bind('default').getElement('loose')?.fqn).toBe('loose');
  const zero = await LikeC4Workspace.fromFiles({ rootName: 'root', files: { 'loose.c4': source('loose') } });
  expect(zero.bind().project?.id).toBe('default');
  expect(zero.bind().getElement('loose')?.fqn).toBe('loose');
});

it('W05 distinguishes shared exclusions from unclaimed sources and supplied scanner paths', async () => {
  const scoped = await LikeC4Workspace.fromFiles({
    rootName: 'root',
    files: {
      'shared/admitted.c4': source('admitted'),
      'shared/banned.c4': source('banned'),
      'alpha/own.c4': source('own'),
      'loose.c4': source('loose'),
    },
    configs: {
      'alpha/.likec4rc': '{name:"alpha", include:{paths:["../shared"]}, exclude:["**/banned.c4"]}',
      'beta/.likec4rc': '{name:"beta", include:{paths:["../shared"]}, exclude:["**/ban*.c4"]}',
    },
  });
  expect(scoped.select('alpha')).toMatchObject({
    files: ['alpha/own.c4', 'shared/admitted.c4'], editableFiles: ['alpha/own.c4'],
  });
  expect(scoped.select('beta')).toMatchObject({ files: ['shared/admitted.c4'], editableFiles: [] });
  expect(scoped.select('default').files).toEqual(['loose.c4']);
  expect(scoped.bind('alpha').serialize()).not.toHaveProperty(['shared/banned.c4']);

  const sentinel = 'shared/node_modules/sentinel.c4';
  const legal = 'shared/normal.c4';
  const unclaimed = 'node_modules/unclaimed.c4';
  const files = { [sentinel]: source('sentinel'), [legal]: source('normal'), [unclaimed]: source('unclaimed') };
  const configs = {
    'empty/.likec4rc': '{name:"empty", include:{paths:["../shared"]}, exclude:[]}',
    'implicit/.likec4rc': '{name:"implicit", include:{paths:["../shared"]}}',
    'explicit/.likec4rc': '{name:"explicit", include:{paths:["../shared"]}, exclude:["**/node_modules/**"]}',
  };
  const supplied = await LikeC4Workspace.fromFiles({ rootName: 'root', files, configs });
  const onDisk = await LikeC4Workspace.fromDirectory(disk({ ...files, ...configs }));
  expect(onDisk.select('empty').files).toEqual([legal]);
  expect(supplied.select('empty').files).toEqual([sentinel, legal]);
  expect(supplied.select('implicit').files).toEqual([legal]);
  expect(supplied.select('explicit').files).toEqual([legal]);
  expect(supplied.select('default').files).toEqual([]);
  expect(supplied.sources).not.toHaveProperty([unclaimed]);
});

it('W11 retains provider paths in bound and legacy syntax validation', async () => {
  const files = {
    'app/ok.c4': source('ok'),
    'provider/broken.c4': 'model {\n  broken =\n}\n',
  };
  const workspace = await LikeC4Workspace.fromFiles({
    rootName: 'root', files, configs: { 'app/.likec4rc': '{name:"app"}', 'provider/.likec4rc': '{name:"provider"}' },
  });
  const errors = workspace.bind('app').validate();
  expect(errors).toEqual(expect.arrayContaining([expect.stringMatching(/^provider\/broken\.c4:3:1: /)]));
  expect(LikeC4Mutator.fromFiles(files).validate()).toEqual(errors);
});
