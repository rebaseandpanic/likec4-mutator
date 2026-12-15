import { afterEach, expect, it, vi } from 'vitest';
import { InvalidWriteError, LikeC4Workspace, type ImportDeclaration, type ImportPatch, type SourceAddress, type UpdateImportSelector } from '../../src/index.js';
import { MutationsFileError, parseMutationsFile } from '../../src/mutations-file.js';
import { runDeploymentWrite as runProjectCli } from '../helpers/deployment-cli.js';

const host = vi.hoisted(() => ({ separator: undefined as string | undefined }));
vi.mock('../../src/cli/encoding.js', async importOriginal => {
  const encoding = await importOriginal<typeof import('../../src/cli/encoding.js')>();
  return { ...encoding, normalizeWriteFileSelectors: (mutation: Parameters<typeof encoding.normalizeWriteFileSelectors>[0]) =>
    encoding.normalizeWriteFileSelectors(mutation, host.separator) };
});
afterEach(() => { host.separator = undefined; });

const a = 'app/nested/a.c4';
const b = 'app/b.c4';
const shared = 'shared/read.c4';
const multiline = 'remote\nteam';
const config = {
  'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}',
  'p/likec4.config.json': '{name:"p"}', 'q/likec4.config.json': '{name:"q"}',
  'line/likec4.config.json': JSON.stringify({ name: multiline }),
};
const importP = "import remote from 'p'";
const importQ = "import remote from 'q'";
const body = "specification { element service tag active }\nmodel { client = service 'Original' }\nlikec4lib { icons { tech:sample } }\n";
const provider = 'specification { element service }\nmodel { remote = service { leaf = service } spare = service }\n';
const original = {
  ...config, [a]: importP + '\n' + body, [shared]: importP + '\n',
  'p/model.c4': provider, 'q/model.c4': provider, 'line/model.c4': provider,
};
const workspace = ['--project', 'app'];

function sdk(files: Record<string, string>) {
  const sources = Object.fromEntries(Object.entries(files).filter(([file]) => file.endsWith('.c4')));
  return LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs: config }).then(ws => ws.bind('app'));
}

async function readAddress(files: Record<string, string>, file = a): Promise<SourceAddress> {
  const result = await runProjectCli(files, { command: 'list-imports', flags: ['--json'] }, workspace);
  expect([result.code, result.stderr]).toEqual([0, '']);
  const declarations: ImportDeclaration[] = JSON.parse(result.stdout);
  const address = declarations.find(declaration => declaration.file === file)?.items[0]?.address;
  expect(address).toMatchObject({ project: 'app', kind: 'import', file });
  return address!;
}

function flags(selector: Partial<UpdateImportSelector>, patch: unknown) {
  const result: string[] = [];
  if (selector.address !== undefined) result.push('--address', JSON.stringify(selector.address));
  if (selector.project !== undefined) result.push('--provider', selector.project);
  if (selector.name !== undefined) result.push('--name', selector.name);
  if (selector.file !== undefined) result.push('--file', selector.file);
  if (patch !== undefined) result.push('--patch', JSON.stringify(patch));
  return result;
}

async function reject(
  files: Record<string, string>, selector: Partial<UpdateImportSelector>, patch: unknown, field: string,
  expected?: { related: { project: string; file: string; line: number; column: number } } | { syntax: true },
) {
  const app = await sdk(files);
  const before = app.serialize();
  let error: unknown;
  try { app.updateImport(selector as UpdateImportSelector, patch as ImportPatch); } catch (reason) { error = reason; }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({ field });
  expect(app.serialize()).toEqual(before);
  if (expected && 'related' in expected) expect((error as InvalidWriteError).related).toMatchObject([expected.related]);
  if (expected && 'syntax' in expected) {
    expect((error as InvalidWriteError).cause).toMatchObject({ code: 'INVALID_EDIT_SYNTAX' });
    expect((error as InvalidWriteError).related).toBeUndefined();
  }
  const [batch, cli] = await Promise.all([
    runProjectCli(files, { mutations: [{ op: 'updateImport', ...selector, patch }], output: 'existing' }, workspace),
    runProjectCli(files, { command: 'update-import', flags: flags(selector, patch), output: 'existing' }, workspace),
  ]);
  expect(batch.stderr).toContain('mutations[0].' + field + ':');
  expect(cli.stderr).toContain('--' + (field === 'project' ? 'provider' : field) + ':');
  for (const result of [batch, cli]) {
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.files).toEqual(files);
    expect(result.output).toEqual({ 'sentinel.txt': 'keep' });
    if (expected && 'related' in expected) {
      const { project, file, line, column } = expected.related;
      expect(result.stderr.split('\n')).toContain('  [' + project + '] ' + file + ':' + line + ':' + column);
    }
    if (expected && 'syntax' in expected) {
      expect(result.stderr).toMatch(/^  app\/nested\/a\.c4:\d+:\d+: \S/m);
      expect(result.stderr).not.toContain('[app]');
    }
  }
}

it.each([false, true])('row 32 replaces the same bytes through all surfaces (split: %s)', async split => {
  const files = { ...original, [a]: (split ? "import remote, spare from 'p'" : importP) + '\n' + body };
  const address = await readAddress(files);
  const patch = { project: 'q' };
  const expected = (split ? "import spare from 'p'\n" : '') + importQ + '\n' + body;
  const app = await sdk(files);
  expect(app.updateImport({ address }, patch)).toEqual({ changedFiles: [a] });
  expect(app.serialize()[a]).toBe(expected);
  for (const separator of [undefined, '\\'] as const) {
    host.separator = separator;
    const transported = separator ? { ...address, file: address.file.replaceAll('/', separator) } : address;
    const [batch, cli] = await Promise.all([
      runProjectCli(files, { mutations: [{ op: 'updateImport', address: transported, patch }] }, workspace),
      runProjectCli(files, { command: 'update-import', flags: flags({ address: transported }, patch) }, workspace),
    ]);
    for (const result of [batch, cli]) {
      expect([result.code, result.stderr]).toEqual([0, '']);
      expect(result.files).toEqual({ ...files, [a]: expected });
    }
  }
});

it('row 32 reports the same selector, patch and membership fields', async () => {
  const address = await readAddress(original);
  const model = await sdk(original);
  const icon = model.listLibraryIcons().find(item => item.name === 'tech:sample')?.address;
  expect(icon).toBeDefined();
  const cases: ReadonlyArray<readonly [Partial<UpdateImportSelector>, unknown, string]> = [
    [{ address }, { project: 'absent' }, 'patch.project'], [{ address }, { name: 'absent' }, 'patch.name'],
    [{ address }, null, 'patch'], [{ address: icon }, {}, 'address.kind'],
    [{ project: 'p', name: 'absent' }, {}, 'name'], [{ project: 'p', name: 'remote', file: shared }, {}, 'file'],
    [{ name: 'remote' }, {}, 'project'], [{ address }, { project: 'q', name: 'two words' }, 'patch.name'],
    [{ address }, { project: multiline, name: 'two words' }, 'patch.project'],
  ];
  for (const [selector, patch, field] of cases) await reject(original, selector, patch, field);
});

it('row 33 reports the losing extend block and patch field through all surfaces', async () => {
  const files = { ...original, [a]: original[a] + 'model { client -> remote }\n',
    [b]: importP + '\nmodel {\n  extend client -> remote { #active }\n}\n' };
  await reject(files, { address: await readAddress(files) }, { project: 'q' }, 'patch.project',
    { related: { project: 'app', file: b, line: 3, column: 3 } });
});

it('row 34 decodes each JSON flag before reading the selector or model', async () => {
  for (const [flag, args] of [['address', ['--address', '{', '--patch', '{}']], ['patch', ['--name', 'remote', '--patch', '{']]] as const) {
    const result = await runProjectCli(original, { command: 'update-import', flags: args, output: 'existing' }, workspace);
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toContain('--' + flag + ':');
    expect(result.files).toEqual(original);
    expect(result.output).toEqual({ 'sentinel.txt': 'keep' });
  }
  const address = await readAddress(original);
  for (const [patch, field] of [[null, 'patch'], [[], 'patch'], [{ bogus: true }, 'patch.bogus']] as const) {
    await reject(original, { address }, patch, field);
  }
  const missing = await runProjectCli(original, { mutations: [{ op: 'updateImport', address }], output: 'existing' }, workspace);
  expect([missing.code, missing.stdout]).toEqual([1, '']);
  expect(missing.stderr).toContain('mutations[0].patch:');
  expect(missing.files).toEqual(original);
  expect(missing.output).toEqual({ 'sentinel.txt': 'keep' });
});

it('row 35 rolls back a stale address and accepts a restored source fingerprint', async () => {
  const address = await readAddress(original);
  const edit = { op: 'updateElement', fqn: 'client', title: 'Changed' };
  const update = { op: 'updateImport', address, patch: { project: 'q' } };
  for (const output of [undefined, 'existing'] as const) {
    const rejected = await runProjectCli(original, { mutations: [edit, update], output }, workspace);
    expect([rejected.code, rejected.stdout]).toEqual([1, '']);
    expect(rejected.stderr).toContain('mutations[1].address:');
    expect(rejected.files).toEqual(original);
    expect(rejected.output).toEqual(output ? { 'sentinel.txt': 'keep' } : undefined);
  }
  const restored = await runProjectCli(original, { mutations: [edit, { ...edit, title: 'Original' }, update] }, workspace);
  expect([restored.code, restored.stderr]).toEqual([0, '']);
  expect(restored.files).toEqual({ ...original, [a]: importQ + '\n' + body });
});

it.each([false, true])('row 36 reports changed files and preserves the no-op output (%s)', async noOp => {
  const address = await readAddress(original);
  const patch = noOp ? {} : { project: 'q' };
  const args = flags({ address }, patch);
  const [batch, text, json] = await Promise.all([
    runProjectCli(original, { mutations: [{ op: 'updateImport', address, patch }] }, workspace),
    runProjectCli(original, { command: 'update-import', flags: args }, workspace),
    runProjectCli(original, { command: 'update-import', flags: [...args, '--json'] }, workspace),
  ]);
  const line = "  updateImport: updated an import in '" + a + "'";
  expect(batch.stdout.split('\n').filter(value => value.includes('updateImport:'))).toEqual(noOp ? [] : [line]);
  expect(text.stdout.trim()).toBe(noOp ? 'updateImport: done' : line.trim());
  expect(JSON.parse(json.stdout)).toEqual({ operation: 'updateImport', result: { changedFiles: noOp ? [] : [a] } });
  for (const result of [batch, text, json]) {
    expect([result.code, result.stderr]).toEqual([0, '']);
    expect(result.files).toEqual(noOp ? original : { ...original, [a]: importQ + '\n' + body });
  }
});

it('row 50 checks selector and membership before syntax and syntax before references on all surfaces', async () => {
  const files = { ...original, [a]: "import remote, spare from 'p'\n" + body + 'model { client -> remote.leaf }\nmodel { broken = }\n',
    'q/model.c4': provider.replace(' { leaf = service }', '') };
  const address = await readAddress(files);
  await reject(files, { address }, { name: 'spare' }, 'patch.name');
  await reject(files, { address }, { project: 'q' }, 'address', { syntax: true });
  await reject(files, { project: 'p', name: 'remote', file: a }, { project: 'q' }, 'name', { syntax: true });
  const model = await sdk(files);
  const icon = model.listLibraryIcons().find(item => item.name === 'tech:sample')?.address;
  expect(icon).toBeDefined();
  await reject(files, { address: icon }, null, 'address.kind');
  await reject(files, { name: 'remote' }, null, 'project');
  for (const [selector, patch, field] of [
    [{ address: icon }, null, 'address.kind'],
    [{ name: 'remote' }, null, 'project'],
    [{ address }, null, 'patch'],
    [{ address }, { name: 7 }, 'patch.name'],
  ] as const) {
    expect(() => parseMutationsFile({ mutations: [{ op: 'updateImport', ...selector, patch }] })).toThrow(expect.objectContaining({
      name: MutationsFileError.name, path: `mutations[0].${field}`,
    }));
  }
});
