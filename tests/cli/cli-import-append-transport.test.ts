import { afterEach, expect, it, vi } from 'vitest';
import { InvalidWriteError, LikeC4Workspace, type AddImportOptions, type ImportDeclaration, type SourceAddress } from '../../src/index.js';
import { MutationsFileError, parseMutationsFile } from '../../src/mutations-file.js';
import { runDeploymentWrite as runProjectCli } from '../helpers/deployment-cli.js';

const host = vi.hoisted(() => ({ separator: undefined as string | undefined }));
vi.mock('../../src/mutator/import-ops.js', async importOriginal => {
  const ops = await importOriginal<typeof import('../../src/mutator/import-ops.js')>();
  return { ...ops, checkAddImportIntoShape: (options: unknown) => ops.checkAddImportIntoShape(options, host.separator) };
});
vi.mock('../../src/cli/encoding.js', async importOriginal => {
  const encoding = await importOriginal<typeof import('../../src/cli/encoding.js')>();
  return { ...encoding, normalizeWriteFileSelectors: (mutation: Parameters<typeof encoding.normalizeWriteFileSelectors>[0]) =>
    encoding.normalizeWriteFileSelectors(mutation, host.separator) };
});
afterEach(() => { host.separator = undefined; });

const file = 'app/nested/model.c4';
const shared = 'shared/source.c4';
const config = {
  'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}',
  'p/likec4.config.json': '{name:"p"}',
};
const source = "import keep from 'p'\nspecification { element service }\nmodel { client = service 'Original' }\nlikec4lib { icons { tech:sample } }\n";
const inputs = {
  ...config, [file]: source, [shared]: "import keep from 'p'\n",
  'p/model.c4': 'specification { element service }\nmodel { keep = service b = service { api = service } }\n',
};
const workspace = ['--project', 'app'];
const expected = "import keep, b from 'p'\nspecification { element service }\nmodel { client = service 'Original' }\nlikec4lib { icons { tech:sample } }\n";

async function sdk(files: Record<string, string>) {
  const sources = Object.fromEntries(Object.entries(files).filter(([key]) => key.endsWith('.c4')));
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs: config })).bind('app');
}

async function readInto(files: Record<string, string>, target = file): Promise<SourceAddress> {
  const listing = await runProjectCli(files, { command: 'list-imports', flags: ['--json'] }, workspace);
  expect([listing.code, listing.stderr]).toEqual([0, '']);
  const declarations: ImportDeclaration[] = JSON.parse(listing.stdout);
  const address = declarations.find(entry => entry.file === target)?.items[0]?.address;
  expect(address).toMatchObject({ kind: 'import', project: 'app', file: target });
  return address!;
}

function flags(input: AddImportOptions): string[] {
  return [
    ...(input.project === undefined ? [] : ['--provider', input.project]),
    '--name', input.name, '--into', JSON.stringify(input.into),
    ...(input.file === undefined ? [] : ['--file', input.file]), ...(input.form === undefined ? [] : ['--form', input.form]),
  ];
}

it.each([false, true])('row 10 applies a list-imports address through all transports (host separator: %s)', async useHostSeparator => {
  const into = await readInto(inputs);
  const model = await sdk(inputs);
  expect(model.addImport({ project: 'p', name: 'b', into })).toEqual({ changedFiles: [file] });
  expect(model.serialize()[file]).toBe(expected);
  const transportedInto = useHostSeparator ? { ...into, file: into.file.replaceAll('/', '\\') } : into;
  if (useHostSeparator) host.separator = '\\';
  const input: AddImportOptions = { project: 'p', name: 'b', file, into: transportedInto };
  const [batch, command] = await Promise.all([
    runProjectCli(inputs, { mutations: [{ op: 'addImport', ...input }] }, workspace),
    runProjectCli(inputs, { command: 'add-import', flags: flags(input) }, workspace),
  ]);
  for (const result of [batch, command]) {
    expect([result.code, result.stderr]).toEqual([0, '']);
    expect(result.files).toEqual({ ...inputs, [file]: expected });
    expect(result.stdout).toContain("addImport: imported 'b' from 'p'");
  }
});

it('row 10 preserves the legacy append when normalizing a host file selector without into', async () => {
  host.separator = '\\';
  const hostFile = file.replaceAll('/', '\\');
  const results = await Promise.all([
    runProjectCli(inputs, { mutations: [{ op: 'addImport', project: 'p', name: 'b', file: hostFile }] }, workspace),
    runProjectCli(inputs, { command: 'add-import', flags: ['--provider', 'p', '--name', 'b', '--file', hostFile] }, workspace),
  ]);
  for (const result of results) {
    expect([result.code, result.stderr]).toEqual([0, '']);
    expect(result.files).toEqual({ ...inputs, [file]: source + "import b from 'p'\n" });
  }
});

async function refuseThroughSurfaces(
  files: Record<string, string>, input: AddImportOptions, field: string, syntax = false, args = flags(input),
) {
  const model = await sdk(files);
  const original = model.serialize();
  let problem: unknown;
  try { model.addImport(input); } catch (cause) { problem = cause; }
  expect(problem).toBeInstanceOf(InvalidWriteError);
  expect(problem).toMatchObject({ field });
  expect(model.serialize()).toEqual(original);
  const [batch, command] = await Promise.all([
    runProjectCli(files, { mutations: [{ op: 'addImport', ...input }], output: 'existing' }, workspace),
    runProjectCli(files, { command: 'add-import', flags: args, output: 'existing' }, workspace),
  ]);
  expect(batch.stderr).toContain('mutations[0].' + field + ':');
  expect(command.stderr).toContain('--' + (field === 'project' ? 'provider' : field) + ':');
  for (const result of [batch, command]) {
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.files).toEqual(files);
    expect(result.output).toEqual({ 'sentinel.txt': 'keep' });
    if (syntax) {
      expect(result.stderr).toMatch(/^  app\/nested\/model\.c4:\d+:\d+: \S/m);
      expect(result.stderr).not.toContain('[app]');
    }
  }
  if (syntax) {
    expect((problem as InvalidWriteError).cause).toMatchObject({ code: 'INVALID_EDIT_SYNTAX' });
    expect((problem as InvalidWriteError).related).toBeUndefined();
  }
}

it('row 10 reports the same refusal fields through the SDK, apply and standalone command', async () => {
  const into = await readInto(inputs);
  const sharedAddress = await readInto(inputs, shared);
  const model = await sdk(inputs);
  const iconAddress = model.listLibraryIcons().find(icon => icon.name === 'tech:sample')!.address;
  expect(iconAddress).toBeDefined();
  for (const [patch, field] of [
    [{ into: { ...into, project: 'p' } }, 'into'],
    [{ into: iconAddress }, 'into.kind'],
    [{ file: shared, form: 'list' }, 'file'],
    [{ form: 'list' }, 'form'],
    [{ project: 'app' }, 'project'],
    [{ into: sharedAddress }, 'into'],
  ] as const) {
    await refuseThroughSurfaces(inputs, { project: 'p', name: 'b', into, ...patch }, field);
  }
});

it('row 11 refuses a stale batch address atomically and accepts restored bytes', async () => {
  const into = await readInto(inputs);
  const first = { op: 'updateElement', fqn: 'client', title: 'Changed' };
  const append = { op: 'addImport', project: 'p', name: 'b', into };
  for (const output of [undefined, 'existing'] as const) {
    const denied = await runProjectCli(inputs, { mutations: [first, append], output }, workspace);
    expect([denied.code, denied.stdout]).toEqual([1, '']);
    expect(denied.stderr).toContain('mutations[1].into:');
    expect(denied.files).toEqual(inputs);
    expect(denied.output).toEqual(output ? { 'sentinel.txt': 'keep' } : undefined);
  }
  const restored = await runProjectCli(inputs, {
    mutations: [first, { ...first, title: 'Original' }, append],
  }, workspace);
  expect([restored.code, restored.stderr]).toEqual([0, '']);
  expect(restored.files).toEqual({ ...inputs, [file]: expected });
});

it('row 11 decodes malformed JSON on --into before field validation', async () => {
  const result = await runProjectCli(inputs, {
    command: 'add-import', flags: ['--provider', 'missing', '--name', 'b', '--into', '{'], output: 'existing',
  }, workspace);
  expect([result.code, result.stdout]).toEqual([1, '']);
  expect(result.stderr).toContain('--into:');
  expect(result.files).toEqual(inputs);
  expect(result.output).toEqual({ 'sentinel.txt': 'keep' });
});

it.each([
  ['keep', 'model { broken = }\n', 'name', false],
  ['b', 'model { api = service }\nviews { view page of b { include api } }\nmodel { broken = }\n', 'into', true],
  ['b', 'model { broken = }\n', 'into', true],
] as const)('row 49 preserves membership, syntax and reference check order, case %#', async (name, tail, field, syntax) => {
  const files = { ...inputs, [file]: source + tail };
  await refuseThroughSurfaces(files, { project: 'p', name, into: await readInto(files) }, field, syntax);
});

it('row 49 reports a missing provider before checking the into object', async () => {
  const input = { name: 'b', into: [] } as unknown as AddImportOptions;
  await refuseThroughSurfaces(inputs, input, 'project');
  const invalid = { ...input, project: 42 } as unknown as AddImportOptions;
  for (const [options, field] of [[invalid, 'project'], [{ ...input, project: 'p' }, 'into']] as const) {
    expect(() => parseMutationsFile({ mutations: [{ op: 'addImport', ...options }] })).toThrow(expect.objectContaining({
      name: MutationsFileError.name, path: `mutations[0].${field}`,
    }));
  }
  const model = await sdk(inputs);
  const original = model.serialize();
  expect(() => model.addImport(invalid)).toThrow(expect.objectContaining({ name: InvalidWriteError.name, field: 'project' }));
  expect(model.serialize()).toEqual(original);
  const batch = await runProjectCli(inputs, { mutations: [{ op: 'addImport', ...invalid }], output: 'existing' }, workspace);
  expect([batch.code, batch.stdout]).toEqual([1, '']);
  expect(batch.stderr).toContain('mutations[0].project:');
  expect(batch.files).toEqual(inputs);
  expect(batch.output).toEqual({ 'sentinel.txt': 'keep' });
});
