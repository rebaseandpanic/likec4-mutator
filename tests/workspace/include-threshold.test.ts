import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { LikeC4Workspace, WorkspaceConfigError, type WorkspaceWarning } from '../../src/index.js';
import { compareProjectFolders } from '../../src/workspace/registry.js';

const roots: string[] = [];
const model = 'model { }\n';

afterEach(() => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function disk(files: Record<string, string>): string {
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'likec4-threshold-')));
  roots.push(root);
  for (const [file, text] of Object.entries(files)) {
    const path = join(root, file);
    fs.mkdirSync(dirname(path), { recursive: true });
    fs.writeFileSync(path, text);
  }
  return root;
}

function sources(directory: string, count: number) {
  return Object.fromEntries(Array.from({ length: count }, (_, i) => [join(directory, 'f' + (i + 1) + '.c4'), model]));
}

function warning(
  project: string, configFile: string, includeIndex: number, includePath: string, includeDirectory: string,
  fileCount: number, fileThreshold: number,
): WorkspaceWarning {
  return { code: 'include-file-threshold', project, configFile, includeIndex, includePath, includeDirectory, fileCount, fileThreshold };
}

it('W1 counts repeated and shared paths before exclusions at each depth', async () => {
  const workspace = await LikeC4Workspace.fromDirectory(disk({
    'alpha/likec4.config.json': '{name:"alpha",include:{paths:["../shared","../missing"],fileThreshold:2,maxDepth:3}}',
    'beta/likec4.config.json': '{name:"beta",include:{paths:["../shared"],fileThreshold:3,maxDepth:3},exclude:["**/skip/**"]}',
    'gamma/likec4.config.json': '{name:"gamma",include:{paths:["../shared","../shared/","../edge"],fileThreshold:1,maxDepth:1}}',
    'alpha/spec.c4': 'specification { element el }\n',
    'beta/m.c4': model,
    'gamma/m.c4': model,
    'shared/one.c4': model,
    'shared/a/two.c4': model,
    'shared/skip/three.c4': model,
    'shared/a/b/c/deep.c4': model,
    'edge/e1.c4': model,
    'edge/e2.likec4': model,
  }));
  expect(workspace.warnings).toStrictEqual([
    warning('alpha', 'alpha/likec4.config.json', 0, '../shared', 'shared', 4, 2),
    warning('beta', 'beta/likec4.config.json', 0, '../shared', 'shared', 4, 3),
    warning('gamma', 'gamma/likec4.config.json', 0, '../shared', 'shared', 3, 1),
    warning('gamma', 'gamma/likec4.config.json', 1, '../shared/', 'shared', 3, 1),
    warning('gamma', 'gamma/likec4.config.json', 2, '../edge', 'edge', 2, 1),
  ]);
});

it('W2 counts nested projects in a self include', async () => {
  const workspace = await LikeC4Workspace.fromDirectory(disk({
    'z/likec4.config.json': '{name:"zed",include:{paths:["../lib"],fileThreshold:1}}',
    'a/likec4.config.json': '{name:"outer",include:{paths:["../lib","."],fileThreshold:1}}',
    'a/b/likec4.config.json': '{name:"inner",include:{paths:["../../lib"],fileThreshold:1}}',
    'z/m.c4': model, 'a/m1.c4': model, 'a/m2.c4': model, 'a/b/m.c4': model,
    'lib/real/one.c4': model, 'lib/two.c4': model,
  }));
  expect(workspace.warnings).toStrictEqual([
    warning('inner', 'a/b/likec4.config.json', 0, '../../lib', 'lib', 2, 1),
    warning('outer', 'a/likec4.config.json', 0, '../lib', 'lib', 2, 1),
    warning('outer', 'a/likec4.config.json', 1, '.', 'a', 3, 1),
    warning('zed', 'z/likec4.config.json', 0, '../lib', 'lib', 2, 1),
  ]);
});

it('W3 applies the default threshold and omits equality', async () => {
  const workspace = await LikeC4Workspace.fromDirectory(disk({
    'eq/likec4.config.json': '{name:"equal",include:{paths:["../two"],fileThreshold:2}}',
    'dflt/likec4.config.json': '{name:"fallback",include:{paths:["../many"]}}',
    'eq/m.c4': model, 'dflt/m.c4': model, 'two/a.c4': model, 'two/b.c4': model,
    ...sources('many', 31),
  }));
  expect(workspace.warnings).toStrictEqual([
    warning('fallback', 'dflt/likec4.config.json', 0, '../many', 'many', 31, 30),
  ]);
});

it('W4 orders folders then declarations without changing registration IDs', async () => {
  const workspace = await LikeC4Workspace.fromDirectory(disk({
    'a/likec4.config.json': '{name:"store",include:{paths:["../shared"],fileThreshold:1}}',
    'a/z/likec4.config.json': '{name:"store",include:{paths:["../../zz","../../aa"],fileThreshold:1}}',
    ...sources('shared', 2), ...sources('zz', 2), ...sources('aa', 2),
  }));
  expect(workspace.projects.map(p => [p.id, p.root])).toEqual([['store', 'a'], ['store-1', 'a/z'], ['default', '']]);
  expect(workspace.select('store').root).toBe('a');
  expect(workspace.warnings).toStrictEqual([
    warning('store-1', 'a/z/likec4.config.json', 0, '../../zz', 'zz', 2, 1),
    warning('store-1', 'a/z/likec4.config.json', 1, '../../aa', 'aa', 2, 1),
    warning('store', 'a/likec4.config.json', 0, '../shared', 'shared', 2, 1),
  ]);
});

it.each([
  ['/c:/', '/c:/z', 'a', 'z', 1],
  ['/w/a', '/w/a/z', 'a', 'z', 1],
  ['/', '/z', 'z', 'a', -1],
  ['/w/app2', '/w/app10', 'z', 'a', -1],
] as const)('W5 compares physical folder %s with %s', (left, right, keyA, keyB, sign) => {
  expect(Math.sign(compareProjectFolders(
    { physicalPath: left, key: keyA }, { physicalPath: right, key: keyB },
  ))).toBe(sign);
});

it('W6 counts only walked LikeC4 files under the workspace root', async () => {
  const workspace = await LikeC4Workspace.fromDirectory(disk({
    '.likec4rc': '{name:"top",include:{paths:["."],fileThreshold:1,maxDepth:2},exclude:["**/skip/**"]}',
    'z/.likec4rc': '{name:"zed",include:{paths:["."],fileThreshold:1}}',
    'one.c4': model, 'two.likec4': model, 'a/b/three.like-c4': model,
    'skip/x.c4': model, 'z/a.c4': model, 'z/b.c4': model,
    'a/b/c/deep.c4': model, 'n.txt': model, 'n.json': '{}',
    'node_modules/x.c4': model, '.git/x.c4': model, '.svn/x.c4': model, '.yarn/x.c4': model, '.pnpm/x.c4': model,
  }));
  expect(workspace.warnings).toStrictEqual([
    warning('zed', 'z/.likec4rc', 0, '.', 'z', 2, 1),
    warning('top', '.likec4rc', 0, '.', '', 6, 1),
  ]);
});

it.each(['../node_modules/lib', '../vendor'])('W7 skips an excluded start directory via %s', async path => {
  const root = disk({
    'p/.likec4rc': JSON.stringify({ name: 'p', include: { paths: [path], fileThreshold: 1 } }),
    'p/m.c4': model, ...sources('node_modules/lib', 3),
  });
  fs.symlinkSync('node_modules/lib', join(root, 'vendor'), 'dir');
  const workspace = await LikeC4Workspace.fromDirectory(root);
  expect(workspace.warnings).toEqual([]);
  expect(workspace.sources).toEqual({ 'p/m.c4': model });
  expect(workspace.select('p').files).toEqual(['p/m.c4']);
});

it('W7 skips child links into excluded and external directories', async () => {
  const root = disk({
    'p/.likec4rc': '{name:"p",include:{paths:["../shared"],fileThreshold:1}}',
    ...sources('shared', 2), ...sources('node_modules/pkg', 3),
  });
  fs.symlinkSync('../node_modules/pkg', join(root, 'shared/dep'), 'dir');
  fs.symlinkSync(disk({ 'external.c4': model }), join(root, 'shared/ext'), 'dir');
  const workspace = await LikeC4Workspace.fromDirectory(root);
  expect(workspace.warnings).toStrictEqual([warning('p', 'p/.likec4rc', 0, '../shared', 'shared', 2, 1)]);
});

it.each([
  { scenario: 'no include', files: { 'p/.likec4rc': '{name:"p"}', ...sources('p', 40) } },
  { scenario: 'default equality', files: { 'p/.likec4rc': '{name:"p",include:{paths:["."]}}', ...sources('p', 30) } },
  { scenario: 'no config', files: sources('', 40) },
  { scenario: 'missing directory', files: { 'p/.likec4rc': '{name:"p",include:{paths:["../absent"],fileThreshold:1}}' } },
])('W8 returns no warnings for $scenario', async ({ files }) => {
  expect((await LikeC4Workspace.fromDirectory(disk(files))).warnings).toEqual([]);
});

it('W9 supplied files contribute without a directory walk', async () => {
  const workspace = await LikeC4Workspace.fromFiles({
    rootName: 'workspace', files: sources('shared', 3),
    configs: { 'p/.likec4rc': '{name:"p",include:{paths:["../shared"],fileThreshold:1}}' },
  });
  expect(workspace.warnings).toEqual([]);
  expect(workspace.select('p').files).toEqual(['shared/f1.c4', 'shared/f2.c4', 'shared/f3.c4']);
});

function observeIO(root: string) {
  const entries = vi.spyOn(fs, 'readdirSync');
  const stats = vi.spyOn(fs, 'lstatSync');
  const sync = vi.spyOn(fs, 'readFileSync');
  const asyncRead = vi.spyOn(fs.promises, 'readFile');
  syncBuiltinESMExports();
  const paths = (calls: readonly (readonly [unknown, ...unknown[]])[]) => calls
    .map(([file]) => relative(root, file instanceof URL ? fileURLToPath(file) : String(file)))
    .filter(file => file !== '..' && !file.startsWith('..' + sep))
    .map(file => file.split(sep).join('/')).sort();
  return {
    directories: () => paths(entries.mock.calls),
    stats: () => paths(stats.mock.calls),
    reads: () => paths([...sync.mock.calls, ...asyncRead.mock.calls]),
  };
}

function observeOutput() {
  const writes = [
    vi.spyOn(process.stdout, 'write'), vi.spyOn(process.stderr, 'write'),
    vi.spyOn(console, 'log'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error'),
  ];
  return () => {
    for (const write of writes) expect(write).not.toHaveBeenCalled();
  };
}

const own = 'specification { element service }\nmodel {\n  app = service\n}\n';
const changed = 'specification { element service }\nmodel {\n  app = service\n  added = service\n}\n';
const small = {
  'app/.likec4rc': '{name:"app",include:{paths:["../shared"],fileThreshold:1}}',
  'app/a.c4': own, 'shared/s1.c4': model, 'shared/s2.c4': model, 'shared/n.txt': 'text',
};
const appWarning = warning('app', 'app/.likec4rc', 0, '../shared', 'shared', 2, 1);

it('W10 freezes a silent load until the next directory snapshot', async () => {
  const root = disk(small);
  const expectSilence = observeOutput();
  const workspace = await LikeC4Workspace.fromDirectory(root);
  const warnings = workspace.warnings;
  expect(warnings).toStrictEqual([appWarning]);
  expect(Object.isFrozen(warnings)).toBe(true);
  for (const record of warnings) expect(Object.isFrozen(record)).toBe(true);
  expect(() => { (warnings[0] as { fileCount: number }).fileCount = 9; }).toThrow(TypeError);
  fs.writeFileSync(join(root, 'shared/s3.c4'), model);
  const io = observeIO(root);
  expect(workspace.projects.map(project => project.id)).toEqual(['app', 'default']);
  for (const { id } of workspace.projects) {
    expect(workspace.select(id).id).toBe(id);
    const bound = workspace.bind(id);
    if (id === 'app') {
      expect(bound.addElement(null, { name: 'added', kind: 'service' })).toBe('added');
      expect(bound.serialize()['app/a.c4']).toBe(changed);
    }
    await workspace.validateModel({ project: id });
    expect(workspace.warnings).toBe(warnings);
    expect(workspace.warnings).toStrictEqual([appWarning]);
  }
  await workspace.validateModel();
  expect(workspace.warnings).toBe(warnings);
  expect(workspace.warnings).toStrictEqual([appWarning]);
  expect([io.directories(), io.stats(), io.reads()]).toEqual([[], [], []]);
  expectSilence();
  expect((await LikeC4Workspace.fromDirectory(root)).warnings).toStrictEqual([{ ...appWarning, fileCount: 3 }]);
});

it('W11 leaves membership, reads, writes and validation unchanged', async () => {
  const files = {
    'app/.likec4rc': '{name:"app",include:{paths:["../shared"],fileThreshold:1},exclude:["**/skip/**"]}',
    'app/a.c4': own, 'shared/s.c4': "model { common = service 'Shared' }\n",
  };
  const a = await LikeC4Workspace.fromDirectory(disk(files));
  const b = await LikeC4Workspace.fromDirectory(disk({ ...files, 'shared/skip/x.c4': model }));
  expect(a.warnings).toEqual([]);
  expect(b.warnings).toStrictEqual([appWarning]);
  expect(b.projects).toStrictEqual(a.projects);
  expect(b.projects.map(p => [p.id, p.files, p.editableFiles])).toEqual([
    ['app', ['app/a.c4', 'shared/s.c4'], ['app/a.c4']], ['default', [], []],
  ]);
  expect(b.sources).toEqual(a.sources);
  expect(Object.keys(b.sources)).toEqual(['app/a.c4', 'shared/s.c4']);
  const first = a.bind('app');
  const second = b.bind('app');
  expect(second.serialize()).toEqual(first.serialize());
  expect(second.getElement('common')).toEqual(first.getElement('common'));
  expect(second.getElement('common')).toMatchObject({ fqn: 'common', kind: 'service', title: 'Shared' });
  expect(second.listElements().map(el => el.fqn)).toEqual(['app', 'common']);
  const edit = { name: 'added', kind: 'service' };
  expect([first.addElement(null, edit), second.addElement(null, edit)]).toEqual(['added', 'added']);
  expect(second.serialize()).toEqual(first.serialize());
  expect(second.serialize()['app/a.c4']).toBe(changed);
  const records = await b.validateModel();
  expect(records).toEqual(await a.validateModel());
  expect(records).toEqual([]);
});

it.each([0, 10001, 2.5])('W12 rejects invalid fileThreshold %s even with another warning', async fileThreshold => {
  const root = disk({ ...small, 'q/.likec4rc': JSON.stringify({ name: 'q', include: { paths: ['.'], fileThreshold } }) });
  await expect(LikeC4Workspace.fromDirectory(root)).rejects.toMatchObject({
    name: 'WorkspaceConfigError', file: 'q/.likec4rc', field: 'include.fileThreshold',
  });
});

it('W12 preserves the include refusal when another project exceeds its threshold', async () => {
  const invalid = { 'q/.likec4rc': '{name:"q",include:{paths:["./file"]}}', 'q/file': 'text' };
  const error = await LikeC4Workspace.fromDirectory(disk(invalid)).catch((cause: unknown) => cause);
  expect(error).toBeInstanceOf(WorkspaceConfigError);
  const { name, file, field, message } = error as WorkspaceConfigError;
  await expect(LikeC4Workspace.fromDirectory(disk({ ...small, ...invalid }))).rejects.toMatchObject({
    name, file, field, message,
  });
});

it('W12 accepts both threshold endpoints', async () => {
  const workspace = await LikeC4Workspace.fromDirectory(disk({
    ...small, 'q/.likec4rc': '{name:"q",include:{paths:["."],fileThreshold:10000}}', 'q/m.c4': model,
  }));
  expect(workspace.warnings).toStrictEqual([appWarning]);
});

it('W13 keeps raw project, directory and authored path characters', async () => {
  const p = 'p\n\r\t\u001b\u007f\u0085\u2028\u2029\\é\u00a0z';
  const dir = 't\tb\\é\u00a0';
  const workspace = await LikeC4Workspace.fromDirectory(disk({
    [p + '/.likec4rc']: '{include:{paths:["."],fileThreshold:1}}',
    'q/.likec4rc': JSON.stringify({ name: 'q', include: { paths: ['../' + dir], fileThreshold: 1 } }),
    ...sources(p, 2), ...sources(dir, 2),
  }));
  expect(workspace.select(p).id).toBe(p);
  expect(workspace.warnings).toStrictEqual([
    warning(p, p + '/.likec4rc', 0, '.', p, 2, 1),
    warning('q', 'q/.likec4rc', 0, '../' + dir, dir, 2, 1),
  ]);
});

it('W14 uses the existing include walk at both thresholds', async () => {
  const root = disk(small);
  for (const [threshold, expected] of [[1000, []], [1, [appWarning]]] as const) {
    fs.writeFileSync(join(root, 'app/.likec4rc'), JSON.stringify({
      name: 'app', include: { paths: ['../shared'], fileThreshold: threshold },
    }));
    const io = observeIO(root);
    const workspace = await LikeC4Workspace.fromDirectory(root);
    expect(workspace.warnings).toStrictEqual(expected);
    expect(io.directories()).toEqual(['', 'app', 'shared']);
    expect(io.reads()).toEqual(['app/.likec4rc', 'app/a.c4', 'shared/s1.c4', 'shared/s2.c4']);
    expect(io.stats().filter(path => path.endsWith('.c4'))).toEqual([
      'app/a.c4', 'shared/s1.c4', 'shared/s1.c4', 'shared/s2.c4', 'shared/s2.c4',
    ]);
    vi.restoreAllMocks();
    syncBuiltinESMExports();
  }
});

it('W21 retains the declared index after missing and equal paths', async () => {
  const workspace = await LikeC4Workspace.fromDirectory(disk({
    'p/.likec4rc': '{name:"p",include:{paths:["../absent","../eq","../big"],fileThreshold:2}}',
    'r/.likec4rc': '{name:"r",include:{paths:["../huge"],fileThreshold:10}}',
    ...sources('eq', 2), ...sources('big', 3), ...sources('huge', 5),
  }));
  expect(workspace.warnings).toStrictEqual([warning('p', 'p/.likec4rc', 2, '../big', 'big', 3, 2)]);
});

it('W23 propagates a late source read failure silently', async () => {
  const root = disk(small);
  const expectSilence = observeOutput();
  const read = fs.readFileSync;
  const failure = new Error('source read failed');
  vi.spyOn(fs, 'readFileSync').mockImplementation((path, options) => {
    if (path === join(root, 'shared/s1.c4')) throw failure;
    return read(path, options);
  });
  syncBuiltinESMExports();
  await expect(LikeC4Workspace.fromDirectory(root)).rejects.toBe(failure);
  expectSilence();
});
