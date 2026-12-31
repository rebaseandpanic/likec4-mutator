import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, it, vi } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { LikeC4Workspace } from '../../src/index.js';

type Files = Record<string, string>;
const roots: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  syncBuiltinESMExports();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function disk(files: Files = {}): string {
  const root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'likec4-cli-threshold-')));
  roots.push(root);
  for (const [file, text] of Object.entries(files)) {
    const path = join(root, file);
    fs.mkdirSync(dirname(path), { recursive: true });
    fs.writeFileSync(path, text);
  }
  return root;
}

function contents(root: string): Files {
  return Object.fromEntries(fs.readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter(file => fs.statSync(join(root, file)).isFile())
    .map(file => [file, fs.readFileSync(join(root, file), 'utf8')]));
}

async function invoke(root: string | undefined, [command, ...args]: readonly string[]) {
  const events: { channel: string; text: string }[] = [];
  const writer = (channel: string) => ({ write(text: string) { events.push({ channel, text }); } });
  const program = buildProgram({ stdout: writer('stdout'), stderr: writer('stderr') });
  const code = await program.run([command, ...(root ? ['--dir', root] : []), ...args]);
  const output = (channel: string) => events.filter(event => event.channel === channel).map(event => event.text).join('');
  return { code, events, stdout: output('stdout'), stderr: output('stderr') };
}

type Result = Awaited<ReturnType<typeof invoke>>;
type Expected = readonly [project: string, directory: string, count: number, threshold: number];
const prefix = 'Warning: [include-file-threshold] ';
const both: Expected[] = [['store-1', 'zz', 3, 2], ['store', 'shared', 3, 2]];
const solo: Expected[] = [['solo', 'shared', 3, 2]];

function checkWarnings(result: Result, expected: readonly Expected[], remainder = '') {
  const lines = result.stderr.split('\n');
  expect(lines.slice(expected.length).join('\n')).toBe(remainder);
  expect(result.stderr.endsWith('\n')).toBe(true);
  for (const [i, [project, directory, count, threshold]] of expected.entries()) {
    expect(lines[i]).toBe(prefix + 'Loaded ' + count + ' files from include path ' + directory
      + ' (project: ' + project + ') (threshold: ' + threshold + '). '
      + 'Large include directories may slow workspace loading. '
      + 'Consider adjusting "include.fileThreshold" or "include.maxDepth" in the project configuration.');
  }
  const firstStdout = result.events.findIndex(event => event.channel === 'stdout');
  if (firstStdout >= 0) {
    const before = result.events.slice(0, firstStdout).map(event => event.text).join('');
    expect(before).toBe(lines.slice(0, expected.length).join('\n') + '\n');
  }
}

const empty = 'model { }\n';
const source = 'specification { element component }\nmodel {\n  app = component\n}\n';
const edited = 'specification { element component }\nmodel {\n  app = component\n  added = component\n}\n';
const views = 'views {\n  view overview { include * }\n  view of app { include * }\n}\n';
const shared = { 'shared/a.c4': empty, 'shared/b.c4': empty };
const a = {
  'a/likec4.config.json': '{name:"store",include:{paths:["../shared"],fileThreshold:2},exclude:["**/skip/**"]}',
  'a/z/likec4.config.json': '{name:"store",include:{paths:["../../zz"],fileThreshold:2},exclude:["**/skip/**"]}',
  'a/m.c4': source + views, 'a/z/m.c4': source, 'loose.c4': source,
  ...shared, 'zz/a.c4': empty, 'zz/b.c4': empty,
};
const b = { ...a, 'shared/skip/x.c4': empty, 'zz/skip/x.c4': empty };
const c = {
  'solo/likec4.config.json': '{name:"solo",include:{paths:["../shared"],fileThreshold:2},exclude:["**/skip/**"]}',
  'solo/m.c4': source + views, 'loose.c4': source, ...shared, 'shared/skip/x.c4': empty,
};
const store = ['--project', 'store'];
const add = ['add-element', '--id', 'added', '--kind', 'component'];
const get = ['get-element', '--fqn', 'app'];
const view = ['get-view', '--id', 'overview'];

function batch() {
  const mutations = [{ op: 'addElement', id: 'added', kind: 'component' }];
  return ['apply', '--mutations', join(disk({ 'batch.json': JSON.stringify({ mutations }) }), 'batch.json')];
}

async function twins(args: string[]) {
  const first = await invoke(disk(a), args);
  const root = disk(b);
  const { warnings } = await LikeC4Workspace.fromDirectory(root);
  expect(warnings.map(w => [w.project, w.includeDirectory, w.fileCount, w.fileThreshold])).toEqual(both);
  const second = await invoke(root, args);
  expect(first.stderr).toBe('');
  expect(second.code).toBe(0);
  expect(second.code).toBe(first.code);
  expect(second.stdout).toBe(first.stdout);
  checkWarnings(second, both, first.stderr);
  return second.stdout;
}

it.each([false, true])('W15 preserves inventory, config and element reads with JSON %s', async json => {
  const flags = json ? ['--json'] : [];
  const inventory = await twins(['list-projects', ...flags]);
  const config = await twins(['get-project-config', '--project', 'store-1', ...flags]);
  const list = await twins(['list-elements', ...store, ...flags]);
  const element = await twins([...get, ...store, ...flags]);
  const raw = await twins([...get, '--source', ...store, ...flags]);
  if (json) {
    expect(JSON.parse(inventory)).toMatchObject([
      { id: 'store', root: 'a', files: ['a/m.c4', 'shared/a.c4', 'shared/b.c4'] },
      { id: 'store-1', root: 'a/z', files: ['a/z/m.c4', 'zz/a.c4', 'zz/b.c4'] },
      { id: 'default', root: '', files: ['loose.c4'] },
    ]);
    expect(JSON.parse(config).include.fileThreshold).toBe(2);
    expect(JSON.parse(list)).toMatchObject([{ fqn: 'app' }]);
    expect(JSON.parse(element).fqn).toBe('app');
    expect(JSON.parse(raw)).toBe('app = component');
  } else {
    expect(inventory).toContain('store  (a)\n  a/m.c4\n  shared/a.c4\n  shared/b.c4\n');
    expect(inventory).toContain('store-1  (a/z)\n  a/z/m.c4\n  zz/a.c4\n  zz/b.c4\n');
    expect(inventory).toContain('default  (.)\n  loose.c4\n');
    expect(config).toMatch(/^Project: +store-1$/m);
    expect(list).toContain('app  [component]');
    expect(element).toMatch(/^FQN: +app$/m);
    expect(raw).toBe('app = component\n');
  }
});

it('W15 preserves named and addressed view reads', async () => {
  expect(await twins([...view, ...store])).toMatch(/^ID: +overview$/m);
  const address = JSON.stringify({ file: 'a/m.c4', occurrence: 1 });
  expect(await twins(['get-view', '--view-address', address, ...store])).toMatch(/^Address: +a\/m\.c4 #1$/m);
});

it.each([
  { args: [], count: 7 }, { args: ['--json'], count: 7 }, { args: ['--no-layout'], count: 7 },
  { args: store, count: 3 }, { args: [...store, '--json'], count: 3 }, { args: [...store, '--no-layout'], count: 3 },
])('W15 preserves validate $args', async ({ args, count }) => {
  const stdout = await twins(['validate', ...args]);
  if (args.includes('--json')) expect(JSON.parse(stdout)).toEqual([]);
  else expect(stdout).toBe('All files are valid (' + count + ' file(s) checked)\n');
});

it.each([
  { command: 'add-element', json: false }, { command: 'add-element', json: true }, { command: 'apply', json: false },
])('W15 preserves $command writes with JSON $json', async ({ command, json }) => {
  const args = command === 'apply' ? batch() : [...add, ...(json ? ['--json'] : [])];
  for (const separate of [false, true]) {
    const results: Result[] = [];
    for (const files of [a, b]) {
      const root = disk(files);
      const output = disk();
      const destination = separate ? ['--output', output] : command === 'apply' ? ['--in-place'] : [];
      const result = await invoke(root, [...args, ...store, ...destination]);
      expect(result.code).toBe(0);
      expect(contents(root)).toEqual(separate ? files : { ...files, 'a/m.c4': edited + views });
      expect(contents(output)).toEqual(separate ? { 'a/m.c4': edited + views } : {});
      results.push(result);
    }
    const [first, second] = results;
    expect(first.stderr).toBe('');
    expect(second.stdout).toBe(first.stdout);
    checkWarnings(second, both);
    if (command === 'apply') expect(second.stdout).toContain('Applied 1 mutation(s) successfully\n');
    else if (json) expect(JSON.parse(second.stdout)).toEqual({ operation: 'addElement', result: 'added' });
    else expect(second.stdout).toBe("Created element 'added'\n");
  }
});

it('W15 loads a sole configured project without a selector', async () => {
  for (const [args, success] of [
    [['get-project-config'], /^Project: +solo$/m],
    [['list-elements'], /^app  \[component\]/m],
    [get, /^FQN: +app$/m],
    [view, /^ID: +overview$/m],
    [add, /^Created element 'added'$/m],
    [[...batch(), '--in-place'], /^Applied 1 mutation\(s\) successfully$/m],
    [['validate'], /^All files are valid \(4 file\(s\) checked\)$/m],
  ] as const) {
    const root = disk(c);
    const result = await invoke(root, args);
    expect(result.code).toBe(0);
    checkWarnings(result, solo);
    expect(result.stdout).toMatch(success);
    const write = args[0] === 'add-element' || args[0] === 'apply';
    expect(contents(root)).toEqual(write ? { ...c, 'solo/m.c4': edited + views } : c);
  }
});

async function afterLoad(args: string[], error: string, nested = false) {
  const results: Result[] = [];
  for (const files of [a, b]) {
    const root = disk(files);
    const output = join(root, 'out');
    const result = await invoke(root, [...args, ...(nested ? ['--output', output] : [])]);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(contents(root)).toEqual(files);
    expect(fs.existsSync(output)).toBe(false);
    results.push(result);
  }
  const [first, second] = results;
  expect(first.stderr).toBe(error + '\n');
  checkWarnings(second, both, first.stderr);
}

it('W16 keeps warnings before selector and lookup errors', async () => {
  await afterLoad(['get-project-config'], 'Error: Select a project. Available projects: store, store-1, default');
  for (const args of [['get-project-config'], ['list-elements'], get, view, add, [...batch(), '--in-place'], ['validate']]) {
    await afterLoad([...args, '--project', 'absent'], "Error: Unknown project 'absent'. Available projects: store, store-1, default");
  }
  await afterLoad(['get-element', '--fqn', 'absent', ...store], "Element 'absent' not found");
});

it('W16 keeps warnings before write refusals without changing files', async () => {
  await afterLoad([...batch(), ...store], 'Error: specify --output <path> or --in-place');
  await afterLoad(['add-element', '--id', 'app', '--kind', 'component', ...store],
    "Error: --id: an element 'app' is already declared at the model root (in a loaded file)");
  await afterLoad([...add, ...store], 'Error: A configured output directory must be physically disjoint from the input workspace', true);
});

it.each([false, true])('W16 separates validation errors from warnings with JSON %s', async json => {
  const args = ['validate', '--no-layout', ...(json ? ['--json'] : [])];
  const invalid = { 'a/m.c4': 'model {\n  app = missingKind\n}\n' };
  const first = await invoke(disk({ ...a, ...invalid }), args);
  const second = await invoke(disk({ ...b, ...invalid }), args);
  expect(second.code).toBe(1);
  expect(first.code).toBe(second.code);
  expect(second.stdout).toBe(first.stdout);
  checkWarnings(second, both, first.stderr);
  if (json) {
    expect(first.stderr).toBe('');
    expect(JSON.parse(second.stdout)).toContainEqual(expect.objectContaining({ project: 'store', file: 'a/m.c4', line: 2 }));
  } else {
    expect(second.stdout).toBe('');
    expect(first.stderr).toMatch(/^\[store\] a\/m\.c4:2:/);
  }
});

it('W16 reports the empty inventory after a counted include', async () => {
  const root = disk({
    'p/.likec4rc': '{name:"p",include:{paths:["../shared"],fileThreshold:1},exclude:["**/*.c4"]}',
    ...shared,
  });
  const result = await invoke(root, ['validate']);
  expect(result.code).toBe(1);
  expect(result.stdout).toBe('');
  checkWarnings(result, [['p', 'shared', 2, 1]], 'No LikeC4 files (.c4, .likec4, .like-c4) found in ' + root + '\n');
});

function expectLoadFailure(result: Result) {
  expect(result.code).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr).not.toBe('');
  expect(result.stderr).not.toContain(prefix);
}

it('W16 prints no warnings for refusals before loading', async () => {
  const invalid = join(disk({ 'bad.json': '{' }), 'bad.json');
  const output = disk();
  const destination = ['--output', output];
  for (const args of [
    ['apply', '--mutations', invalid, ...store, ...destination],
    ['get-view', '--view-address', '{"file":"a/m.c4","occurrence":0}', ...store],
    [...add, '--style', '{', ...store, ...destination],
    [...batch(), ...store, ...destination, '--json'],
    ['list-projects', ...store],
  ]) {
    const errors: string[] = [];
    for (const files of [a, b]) {
      const root = disk(files);
      const result = await invoke(root, args);
      expectLoadFailure(result);
      expect(contents(root)).toEqual(files);
      expect(contents(output)).toEqual({});
      errors.push(result.stderr);
    }
    expect(errors[1]).toBe(errors[0]);
  }
  expectLoadFailure(await invoke(undefined, [...add, ...destination]));
  expect(contents(output)).toEqual({});
});

it('W16 prints no warnings for a missing directory or an invalid config', async () => {
  const missing = join(disk(), 'absent');
  const output = disk();
  const args = [...add, ...store, '--output', output];
  const failure = await invoke(missing, args);
  expectLoadFailure(failure);
  expect(failure.stderr).toBe('Error: Directory not found: ' + resolve(missing) + '\n');
  expect(fs.existsSync(missing)).toBe(false);
  const errors: string[] = [];
  for (const files of [a, b]) {
    const tree = { ...files, 'q/.likec4rc': '{name:"q",include:{paths:["."],fileThreshold:0}}' };
    const root = disk(tree);
    const result = await invoke(root, args);
    expectLoadFailure(result);
    expect(result.stderr).toMatch(/^Error: q\/\.likec4rc \(include\.fileThreshold\):/);
    expect(contents(root)).toEqual(tree);
    errors.push(result.stderr);
  }
  expect(errors[1]).toBe(errors[0]);
  expect(contents(output)).toEqual({});
});

it('W16 discards warnings if a source read fails after counting', async () => {
  const root = disk(b);
  const output = disk();
  const read = fs.readFileSync;
  vi.spyOn(fs, 'readFileSync').mockImplementation((file, options) => {
    if (file === join(root, 'a/m.c4')) throw new Error('source unavailable');
    return read(file, options);
  });
  syncBuiltinESMExports();
  const result = await invoke(root, [...add, ...store, '--output', output]);
  vi.restoreAllMocks();
  syncBuiltinESMExports();
  expectLoadFailure(result);
  expect(result.stderr).toBe('Error: source unavailable\n');
  expect(contents(root)).toEqual(b);
  expect(contents(output)).toEqual({});
});

it.each([
  { tree: 'B', files: b, project: 'store', file: 'a/m.c4', text: edited + views, expected: both },
  { tree: 'B', files: b, project: 'store-1', file: 'a/z/m.c4', text: edited, expected: both },
  { tree: 'B', files: b, project: 'default', file: 'loose.c4', text: edited, expected: both },
  { tree: 'C', files: c, project: '', file: 'solo/m.c4', text: edited + views, expected: solo },
  { tree: 'C', files: c, project: 'solo', file: 'solo/m.c4', text: edited + views, expected: solo },
  { tree: 'C', files: c, project: 'default', file: 'loose.c4', text: edited, expected: solo },
])('W17 reports all projects on $tree with selector "$project"', async ({ files, project, file, text, expected }) => {
  const root = disk(files);
  const selector = project ? ['--project', project] : [];
  for (const command of ['get-project-config', 'list-elements', 'validate']) {
    const result = await invoke(root, [command, ...selector]);
    expect(result.code).toBe(0);
    checkWarnings(result, expected);
  }
  for (const args of [add, batch()]) {
    const output = disk();
    const result = await invoke(root, [...args, ...selector, '--output', output]);
    expect(result.code).toBe(0);
    checkWarnings(result, expected);
    expect(contents(output)).toEqual({ [file]: text });
    expect(contents(root)).toEqual(files);
  }
});

it('W17 reports both projects when validating the entire workspace', async () => {
  const result = await invoke(disk(b), ['validate']);
  expect(result.code).toBe(0);
  checkWarnings(result, both);
});

it('W18 escapes controls in both fields on one physical line per raw SDK record', async () => {
  const p = 'p\n\r\t\u001b\u007f\u0085\u2028\u2029\\é\u00a0z';
  const dir = 't\tb\\é\u00a0';
  const root = disk({
    [p + '/.likec4rc']: '{include:{paths:["."],fileThreshold:1}}',
    [p + '/a.c4']: empty, [p + '/b.c4']: empty,
    'q/.likec4rc': JSON.stringify({ name: 'q', include: { paths: ['../' + dir], fileThreshold: 1 } }),
    [dir + '/a.c4']: empty, [dir + '/b.c4']: empty,
  });
  const { warnings } = await LikeC4Workspace.fromDirectory(root);
  expect(warnings).toMatchObject([
    { project: p, includeDirectory: p, includePath: '.', fileCount: 2, fileThreshold: 1 },
    { project: 'q', includeDirectory: dir, includePath: '../' + dir, fileCount: 2, fileThreshold: 1 },
  ]);
  const result = await invoke(root, ['list-projects']);
  expect(result.code).toBe(0);
  const escaped = 'p\\u000a\\u000d\\u0009\\u001b\\u007f\\u0085\\u2028\\u2029\\é\u00a0z';
  checkWarnings(result, [[escaped, escaped, 2, 1], ['q', 't\\u0009b\\é\u00a0', 2, 1]]);
  expect(result.stderr.match(/\n/g)).toHaveLength(warnings.length);
  expect(result.stderr).not.toMatch(/[\r\t\u001b\u007f\u0085\u2028\u2029]/);
});

it.each(['validate', 'list-projects'])('W19 prints relative paths and the root as a dot for %s', async command => {
  const root = disk({
    '.likec4rc': '{name:"top",include:{paths:["."],fileThreshold:1,maxDepth:2},exclude:["**/skip/**"]}',
    'z/.likec4rc': '{name:"zed",include:{paths:["."],fileThreshold:1}}',
    'one.c4': empty, 'two.likec4': empty, 'a/b/three.like-c4': empty,
    'skip/x.c4': empty, 'z/a.c4': empty, 'z/b.c4': empty,
    'a/b/c/deep.c4': empty, 'n.txt': empty, 'n.json': '{}',
    'node_modules/x.c4': empty, '.git/x.c4': empty, '.svn/x.c4': empty, '.yarn/x.c4': empty, '.pnpm/x.c4': empty,
  });
  const result = await invoke(root, [command]);
  expect(result.code).toBe(0);
  checkWarnings(result, [['zed', 'z', 2, 1], ['top', '.', 6, 1]]);
  expect(result.stderr).not.toContain(resolve(root));
  expect(result.stderr).not.toContain(fs.realpathSync(root));
});

it('W20 prints all five native warnings including the repeated path', async () => {
  const root = disk({
    'alpha/likec4.config.json': '{name:"alpha",include:{paths:["../shared","../missing"],fileThreshold:2,maxDepth:3}}',
    'beta/likec4.config.json': '{name:"beta",include:{paths:["../shared"],fileThreshold:3,maxDepth:3},exclude:["**/skip/**"]}',
    'gamma/likec4.config.json': '{name:"gamma",include:{paths:["../shared","../shared/","../edge"],fileThreshold:1,maxDepth:1}}',
    'alpha/spec.c4': 'specification { element el }\n',
    'beta/m.c4': empty, 'gamma/m.c4': empty,
    'shared/one.c4': empty, 'shared/a/two.c4': empty, 'shared/skip/three.c4': empty,
    'shared/a/b/c/deep.c4': empty, 'edge/e1.c4': empty, 'edge/e2.likec4': empty,
  });
  const result = await invoke(root, ['list-projects']);
  expect(result.code).toBe(0);
  checkWarnings(result, [
    ['alpha', 'shared', 4, 2], ['beta', 'shared', 4, 3],
    ['gamma', 'shared', 3, 1], ['gamma', 'shared', 3, 1], ['gamma', 'edge', 2, 1],
  ]);
});

it.each(['list-projects', 'get-project-config', 'list-elements', 'add-element', 'apply', 'validate'])(
  'W22 loads a known source exactly once for %s', async command => {
    const root = disk(b);
    const args = {
      'list-projects': ['list-projects'],
      'get-project-config': ['get-project-config', ...store],
      'list-elements': ['list-elements', ...store],
      'add-element': [...add, ...store, '--output', disk()],
      apply: [...batch(), ...store, '--output', disk()],
      validate: ['validate', '--no-layout'],
    };
    const sync = vi.spyOn(fs, 'readFileSync');
    const asyncRead = vi.spyOn(fs.promises, 'readFile');
    syncBuiltinESMExports();
    const result = await invoke(root, args[command as keyof typeof args]);
    expect(result.code).toBe(0);
    checkWarnings(result, both);
    const paths = [...sync.mock.calls, ...asyncRead.mock.calls].map(([path]) =>
      path instanceof URL ? fileURLToPath(path) : String(path));
    expect(paths.filter(path => path === join(root, 'a/m.c4'))).toHaveLength(1);
  },
);

it('get-view of a rule recovered without an operand keeps the loader warning (lc4m-61 row 13)', async () => {
  const damaged = 'views {\n  view overview {\n    include *\n    include ->\n  }\n}\n';
  const result = await invoke(disk({ ...c, 'solo/m.c4': source + damaged }), view);
  expect(result.code, result.stderr).toBe(0);
  expect(result.stdout).toBe('ID:    overview\nType:  element\nFile:  solo/m.c4:6\nRules: 2\n');
  checkWarnings(result, solo);
});
