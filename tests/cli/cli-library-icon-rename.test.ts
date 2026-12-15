import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { InvalidWriteError, LikeC4Workspace, type RenameLibraryIconSelector, type SourceAddress } from '../../src/index.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function sandbox(files: Record<string, string>, project = 'app') {
  const root = mkdtempSync(join(tmpdir(), 'likec4-icons-'));
  roots.push(root);
  const input = join(root, 'input');
  const output = join(root, 'output');
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(input, file)), { recursive: true });
    writeFileSync(join(input, file), content);
  }
  async function run(command: string, ...args: string[]) {
    let stdout = '';
    let stderr = '';
    const program = buildProgram({ stdout: { write: text => stdout += text }, stderr: { write: text => stderr += text } });
    const code = await program.run([command, '--dir', input, '--project', project, ...args]);
    return { code, stdout, stderr };
  }
  function apply(mutations: object[], separate = false) {
    const batch = join(root, 'batch.json');
    writeFileSync(batch, JSON.stringify({ mutations }));
    return run('apply', '--mutations', batch, ...(separate ? ['--output', output] : ['--in-place']));
  }
  return { input, output, run, apply };
}

function tree(dir: string) {
  const files: Record<string, string> = {};
  for (const path of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!path.isFile()) continue;
    const full = join(path.parentPath, path.name);
    files[full.slice(dir.length + 1).split(sep).join('/')] = readFileSync(full, 'utf8');
  }
  return files;
}

const icons = 'app/icons.c4';
const model = 'app/model.c4';
const reader = 'reader/model.c4';
const config = { 'app/likec4.config.json': '{name:"app"}' };
const old = 'tech:live';
const next = 'tech:renamed';
const command = 'rename-library-icon';
const library = (name: string) => `likec4lib { icons { ${name} } }\n`;
const use = (name: string) => `model { a = service { icon ${name} } }\n`;
const spec = 'specification { element service }\n';
const sources = (name: string) => ({
  [icons]: library(name) + use(name),
  [model]: spec + `model { b = service { icon ${name} } spare = service }\n`,
});
const files = { ...config, ...sources(old) };
const rename = { op: 'renameLibraryIcon', name: old, newName: next };
const flags = ['--name', old, '--new-name', next];
const update = { op: 'updateElement', fqn: 'b', title: 'Edited' };
type Box = ReturnType<typeof sandbox>;
type Result = Awaited<ReturnType<Box['run']>>;

function rejected(result: Result, field: string) {
  expect([result.code, result.stdout]).toEqual([1, '']);
  expect(result.stderr).toContain(field + ':');
}

async function addresses(box: Box): Promise<SourceAddress[]> {
  const result = await box.run('list-library-icons', '--kind', 'custom', '--json');
  expect(result.code).toBe(0);
  return JSON.parse(result.stdout).map((icon: { address: SourceAddress }) => icon.address);
}

it.each(['address', 'name'])('I23 matches SDK, batch and CLI text, JSON and bytes by %s', async kind => {
  const earlier = { 'app/a.c4': library('tech:earlier') };
  const input = { ...files, ...earlier };
  const box = sandbox(input);
  const [first, address] = await addresses(box);
  expect([first.file, address.file]).toEqual(['app/a.c4', icons]);
  const selector = kind === 'address' ? { address } : { name: old, file: icons };
  const args = kind === 'address' ? ['--address', JSON.stringify(address)] : ['--name', old, '--file', icons];
  for (const newName of [next, old]) {
    const app = (await LikeC4Workspace.fromDirectory(box.input)).bind('app');
    const result = app.renameLibraryIcon(selector, newName);
    expect(app.serialize()).toEqual({ ...sources(newName), ...earlier });
    const line = `  renameLibraryIcon: renamed '${old}' to '${newName}'\n`;
    const batch = sandbox(input);
    expect(await batch.apply([{ op: 'renameLibraryIcon', ...selector, newName }])).toEqual({
      code: 0, stderr: '', stdout: line + 'Applied 1 mutation(s) successfully\n',
    });
    const single = sandbox(input);
    expect(await single.run(command, ...args, '--new-name', newName)).toEqual({ code: 0, stderr: '', stdout: line });
    const json = sandbox(input);
    const output = await json.run(command, ...args, '--new-name', newName, '--json');
    expect([output.code, output.stderr]).toEqual([0, '']);
    expect(JSON.parse(output.stdout)).toEqual({ operation: 'renameLibraryIcon', result });
    for (const written of [batch, single, json]) expect(tree(written.input)).toEqual({ ...input, ...sources(newName) });
  }
});

it('I24 rejects malformed selectors before newName on every applicable surface', async () => {
  const input = {
    ...files,
    [model]: "import remote from 'provider'\n" + files[model],
    'provider/likec4.config.json': '{name:"provider"}',
    'provider/model.c4': spec + 'model { remote = service }\n',
  };
  const box = sandbox(input);
  const app = (await LikeC4Workspace.fromDirectory(box.input)).bind('app');
  const [address] = await addresses(box);
  const imported = app.listImports()[0].items[0].address;
  const bogus = { ...address, bogus: true };
  const addr = ['--address', JSON.stringify(address)];
  const name = ['--name', old];
  const to = ['--new-name', next];
  const cases: [object, string, string[]?][] = [
    [{ newName: next }, 'name', to],
    [{ name: '', newName: next }, 'name', ['--name', '', ...to]],
    [{ address, name: old, newName: next }, 'address', [...addr, ...name, ...to]],
    [{ address, file: icons, newName: next }, 'address', [...addr, '--file', icons, ...to]],
    [{ address: [], newName: next }, 'address', ['--address', '[]', ...to]],
    [{ address: bogus, newName: next }, 'address.bogus', ['--address', JSON.stringify(bogus), ...to]],
    [{ address: imported, newName: next }, 'address.kind', ['--address', JSON.stringify(imported), ...to]],
    [{ name: old }, 'newName', name],
    [{ name: old, newName: '' }, 'newName', [...name, '--new-name', '']],
    [{ name: 'tech:absent', newName: '' }, 'newName', ['--name', 'tech:absent', '--new-name', '']],
    [{ name: '' }, 'name', ['--name', '']],
    [{ address, name: old }, 'address', [...addr, ...name]],
    [{ address: bogus }, 'address.bogus', ['--address', JSON.stringify(bogus)]],
    [{ name: 42, newName: next }, 'name'],
    [{ name: old, file: 42, newName: next }, 'file'],
    [{ name: old, newName: 42 }, 'newName'],
  ];
  const before = app.serialize();
  for (const [values, field, args] of cases) {
    const { newName, ...selector } = values as RenameLibraryIconSelector & { newName: string };
    expect(() => app.renameLibraryIcon(selector, newName)).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
    expect(app.serialize()).toEqual(before);
    rejected(await box.apply([{ op: 'renameLibraryIcon', ...values }]), 'mutations[0].' + field);
    if (args) rejected(await box.run(command, ...args), field === 'newName' ? '--new-name' : '--' + field);
    expect(tree(box.input)).toEqual(input);
  }
}, 30000);

it.each(['name', 'newName'])('I25 checks an empty %s in the second operation before running the first', async field => {
  const box = sandbox(files);
  for (const op of [{ ...rename, name: 'tech:absent' }, update]) {
    for (const separate of [false, true]) {
      rejected(await box.apply([op, { ...rename, [field]: '' }], separate), 'mutations[1].' + field);
      expect(tree(box.input)).toEqual(files);
      expect(existsSync(box.output)).toBe(false);
    }
  }
});

const blocked = {
  'owner/likec4.config.json': '{name:"owner",include:{paths:["../shared"]}}',
  'beta/likec4.config.json': '{name:"beta",include:{paths:["../shared"]}}',
  'reader/likec4.config.json': '{name:"reader"}',
  'owner/icons.c4': library(old),
  [reader]: 'model { a = service { icon tech:live } b = service { icon tech:live } }\n',
  'shared/common.c4': use(old),
};
const capture = {
  ...config,
  'reader/likec4.config.json': '{name:"reader"}',
  [icons]: library(old),
  [model]: 'model { a = service { icon tech:live } b = service { icon tech:unmet } }\n',
  [reader]: 'model { a = service { icon tech:unmet } b = service { icon tech:unmet } }\n',
};

it.each([
  { input: blocked, project: 'owner', newName: next, field: 'name', flag: '--name',
    lines: ['  [reader] reader/model.c4:1:28', '  [reader] reader/model.c4:1:59', '  [beta] shared/common.c4:1:28'] },
  { input: capture, project: 'app', newName: 'tech:unmet', field: 'newName', flag: '--new-name',
    lines: ['  [app] app/model.c4:1:59', '  [reader] reader/model.c4:1:28', '  [reader] reader/model.c4:1:60'] },
])('I26 reports all SDK reference locations on $field', async ({ input, project, newName, field, flag, lines }) => {
  const box = sandbox(input, project);
  const app = (await LikeC4Workspace.fromDirectory(box.input)).bind(project);
  let error: unknown;
  try {
    app.renameLibraryIcon({ name: old }, newName);
  } catch (cause) {
    error = cause;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({ field });
  expect((error as InvalidWriteError).related?.map(at => `  [${at.project}] ${at.file}:${at.line}:${at.column}`)).toEqual(lines);
  const batch = await box.apply([{ ...rename, newName }]);
  const single = await box.run(command, '--name', old, '--new-name', newName);
  rejected(batch, 'mutations[0].' + field);
  rejected(single, flag);
  for (const result of [batch, single]) expect(result.stderr.trimEnd().split('\n').slice(1)).toEqual(lines);
  expect(tree(box.input)).toEqual(input);
});

it('I27 publishes neither a partial batch nor a failed standalone rename', async () => {
  const input = { ...capture, [model]: spec + capture[model] };
  const box = sandbox(input);
  mkdirSync(box.output);
  writeFileSync(join(box.output, 'sentinel'), 'keep');
  const check = () => {
    expect(tree(box.input)).toEqual(input);
    expect(readdirSync(box.output)).toEqual(['sentinel']);
    expect(tree(box.output)).toEqual({ sentinel: 'keep' });
  };
  for (const separate of [false, true]) {
    rejected(await box.apply([update, { ...rename, newName: 'tech:unmet' }], separate), 'mutations[1].newName');
    check();
  }
  rejected(await box.run(command, '--name', old, '--new-name', 'tech:unmet', '--output', box.output), '--new-name');
  check();
});

it('I28 exports editable files on no-op and leaves in-place mtimes alone', async () => {
  const box = sandbox({ ...files, 'reader/likec4.config.json': '{name:"reader"}', [reader]: use(old) });
  const args = ['--name', old, '--new-name', old, '--json'];
  const exported = await box.run(command, ...args, '--output', box.output);
  expect(exported.code).toBe(0);
  expect(JSON.parse(exported.stdout)).toEqual({ operation: 'renameLibraryIcon', result: { changedFiles: [] } });
  expect(tree(box.output)).toEqual(sources(old));
  const paths = [icons, model, reader].map(file => join(box.input, file));
  for (const path of paths) utimesSync(path, 946684800, 946684800);
  const times = () => paths.map(path => statSync(path).mtimeMs);
  const before = tree(box.input);
  const original = times();
  expect((await box.run(command, ...args)).code).toBe(0);
  expect(tree(box.input)).toEqual(before);
  expect(times()).toEqual(original);
  const batch = sandbox(files);
  expect((await batch.apply([rename, { ...rename, name: next }], true)).code).toBe(0);
  expect(tree(batch.output)).toEqual(sources(next));
  expect(tree(batch.input)).toEqual(files);
});

it('I29 resolves later operations against the renamed state', async () => {
  const setIcon = (bodyIcon: string) => ({ op: 'updateElement', fqn: 'spare', bodyIcon });
  async function lastTarget(box: Box, name: string) {
    const result = await box.run('list-library-icon-uses', '--file', model, '--name', name, '--json');
    expect(result.code).toBe(0);
    return JSON.parse(result.stdout).at(-1).target;
  }
  const current = sandbox(files);
  expect((await current.apply([rename, setIcon(next)])).code).toBe(0);
  expect(await lastTarget(current, next)).toMatchObject({ kind: 'custom', name: next, file: icons });
  const app = (await LikeC4Workspace.fromDirectory(current.input)).bind('app');
  expect(app.getElement('spare')?.bodyIcon).toBe(next);
  const absent = sandbox(files);
  rejected(await absent.apply([rename, setIcon(old)]), 'mutations[1].bodyIcon');
  rejected(await absent.apply([rename, { op: 'addLibraryIcon', name: next }]), 'mutations[1].name');
  expect(tree(absent.input)).toEqual(files);
  const later = 'app/secondary.c4';
  const duplicate = sandbox({ ...files, [later]: library(old) });
  expect((await duplicate.apply([{ ...rename, file: icons }, setIcon(old)])).code).toBe(0);
  expect(await lastTarget(duplicate, old)).toMatchObject({ kind: 'custom', name: old, file: later });
  const builtin = 'tech:postgresql';
  const shadow = sandbox({ ...config, ...sources(builtin) });
  expect((await shadow.apply([{ ...rename, name: builtin }, setIcon(builtin)])).code).toBe(0);
  expect(await lastTarget(shadow, builtin)).toEqual({ kind: 'builtin', name: builtin });
  expect((await absent.apply([rename, { ...rename, name: next, newName: old }])).code).toBe(0);
  expect(tree(absent.input)).toEqual(files);
});

it('I30 accepts an earlier CLI address again only after restoring the bytes', async () => {
  const input = { ...files, 'app/other.c4': library('tech:other') };
  const box = sandbox(input);
  const [address, other] = await addresses(box);
  const byAddress = (at: SourceAddress, name: string) => box.run(command, '--address', JSON.stringify(at), '--new-name', name);
  expect((await box.run(command, ...flags)).code).toBe(0);
  rejected(await byAddress(address, 'tech:refused'), '--address');
  expect((await byAddress(other, 'tech:other')).code).toBe(0);
  expect((await box.run(command, '--name', next, '--new-name', old)).code).toBe(0);
  expect(tree(box.input)).toEqual(input);
  expect((await byAddress(other, 'tech:other')).code).toBe(0);
  expect((await byAddress(address, next)).code).toBe(0);
  expect(tree(box.input)).toEqual({ ...input, ...sources(next) });
  const batch = sandbox(input);
  expect((await batch.apply([rename, { ...rename, name: next, newName: old },
    { op: 'renameLibraryIcon', address, newName: next }])).code).toBe(0);
  expect(tree(batch.input)).toEqual({ ...input, ...sources(next) });
});
