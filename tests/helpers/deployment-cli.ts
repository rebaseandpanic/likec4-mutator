import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildProgram } from '../../src/cli/program.js';
import { expect } from 'vitest';

export function expectDeploymentCommandFlags(help: string, fields: readonly string[]): void {
  const flags = [...help.matchAll(/^[ \t]+(?:-[a-z],\s+)?(--[a-z][a-z-]*)\b/gm)].map(match => match[1]);
  const shared = ['--dir', '--help', '--json', '--output', '--project'];
  expect(flags.filter(flag => shared.includes(flag!)).sort()).toEqual(shared);
  expect(flags.filter(flag => !shared.includes(flag!)).sort()).toEqual([...fields].sort());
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
