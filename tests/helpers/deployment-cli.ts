import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildProgram } from '../../src/cli/program.js';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { MutationsFileError, parseMutationsFile } from '../../src/mutations-file.js';
import { expect } from 'vitest';

export function expectDeploymentCommandFlags(help: string, fields: readonly string[]): void {
  const flags = [...help.matchAll(/^[ \t]+(?:-[a-z],\s+)?(--[a-z][a-z-]*)\b/gm)].map(match => match[1]);
  const shared = ['--dir', '--help', '--json', '--output', '--project'];
  expect(flags.filter(flag => shared.includes(flag!)).sort()).toEqual(shared);
  expect(flags.filter(flag => !shared.includes(flag!)).sort()).toEqual([...fields].sort());
}

export function expectDeploymentDecodeError(mutation: object, field: string): void {
  expect(() => parseMutationsFile({ mutations: [mutation] }))
    .toThrow(expect.objectContaining({ name: MutationsFileError.name, path: `mutations[0].${field}` }));
}

export async function expectDeploymentRelatedRefusal(
  files: Record<string, string>, command: { command: string; flags: readonly string[] }, mutation: object,
  write: (mutator: LikeC4Mutator) => unknown, expected: { field: string; file: string; text: string; construct: string },
): Promise<void> {
  const config = { 'app/likec4.config.json': '{"name":"app"}' };
  const sdk = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: config })).bind('app');
  const { file, text, field, construct } = expected;
  const source = files[file]!;
  const offset = source.indexOf(text);
  expect(offset).toBeGreaterThanOrEqual(0);
  const line = source.slice(0, offset).split('\n').length;
  const column = offset - source.lastIndexOf('\n', offset - 1);
  let error: unknown;
  try { write(sdk); } catch (caught) { error = caught; }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({ field, related: expect.arrayContaining([{
    project: 'app', file, line, column, construct,
    range: { offset, end: offset + text.length, line: line - 1, column: column - 1 },
  }]) });
  const locator = `${file}:${line}:${column}`;
  expect((error as InvalidWriteError).detail).not.toContain(locator);
  expect(sdk.serialize()).toEqual(files);

  const inputs = { ...files, ...config };
  const [standalone, batch] = await Promise.all([
    runDeploymentWrite(inputs, { ...command, output: 'existing' }, ['--project', 'app']),
    runDeploymentWrite(inputs, { mutations: [mutation], output: 'existing' }, ['--project', 'app']),
  ]);
  expect(standalone.stderr).toContain(`--${field}:`);
  expect(batch.stderr).toContain(`mutations[0].${field}:`);
  for (const result of [standalone, batch]) {
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr.split('\n')).toContain(`  [app] ${locator}`);
    expect(result.files).toEqual(inputs);
    expect(result.output).toEqual({ 'sentinel.txt': 'keep' });
  }
}

export async function runDeploymentCli(args: readonly string[]) {
  let stdout = '';
  let stderr = '';
  const code = await buildProgram({
    stdout: { write: text => { stdout += text; } },
    stderr: { write: text => { stderr += text; } },
  }).run(args);
  return { code, stdout, stderr };
}

export async function runDeploymentWrite(
  files: Record<string, string>,
  write: ({ command: string; flags: readonly string[] } | { mutations: readonly object[] }) & { output?: 'existing' | 'new' },
  options: readonly string[] = [],
) {
  const root = mkdtempSync(join(tmpdir(), 'lc4m-deployment-cli-'));
  const dir = join(root, 'sources');
  try {
    for (const [file, source] of Object.entries(files)) {
      const path = join(dir, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, source);
    }
    const output = join(root, 'output');
    if (write.output === 'existing') {
      mkdirSync(output);
      writeFileSync(join(output, 'sentinel.txt'), 'keep');
    }
    const scope = ['--dir', dir, ...options, ...(write.output ? ['--output', output] : [])];
    let result: Awaited<ReturnType<typeof runDeploymentCli>>;
    if ('command' in write) {
      result = await runDeploymentCli([write.command, ...scope, ...write.flags]);
    } else {
      const path = join(root, 'mutations.json');
      writeFileSync(path, JSON.stringify({ mutations: write.mutations }));
      result = await runDeploymentCli(['apply', ...scope, '--mutations', path, ...(write.output ? [] : ['--in-place'])]);
    }
    const read = (directory: string, names: string[]) => Object.fromEntries(names.flatMap(file => {
      const path = join(directory, file);
      return existsSync(path) ? [[file, readFileSync(path, 'utf-8')]] : [];
    }));
    return { ...result, files: read(dir, Object.keys(files)),
      output: existsSync(output) ? read(output, [...Object.keys(files), 'sentinel.txt']) : undefined };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * The detail of the SDK's refusal of `write` on `files`: in project
 * `project` of a workspace whose `likec4.config.json` files are among
 * `files`, or on a flat mutator when `project` is omitted.  The transports
 * print it after the field path; the tests compare that, not a wording the
 * spec does not name.
 */
export async function sdkRefusalDetail(
  files: Record<string, string>,
  project: string | undefined,
  write: (mutator: LikeC4Mutator) => unknown,
): Promise<string> {
  const configs = Object.fromEntries(Object.entries(files).filter(([file]) => file.endsWith('likec4.config.json')));
  const sources = Object.fromEntries(Object.entries(files).filter(([file]) => !file.endsWith('likec4.config.json')));
  const mutator = project === undefined
    ? LikeC4Mutator.fromFiles(sources)
    : (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs })).bind(project);
  try {
    write(mutator);
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidWriteError);
    return (error as InvalidWriteError).detail;
  }
  throw new Error('the SDK accepted the write');
}
