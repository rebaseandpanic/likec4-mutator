import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { buildProgram } from '../../src/cli/program.js';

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
  write: { command: string; flags: readonly string[] } | { mutations: readonly object[] },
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
    const scope = ['--dir', dir, ...options];
    let result: Awaited<ReturnType<typeof runDeploymentCli>>;
    if ('command' in write) {
      result = await runDeploymentCli([write.command, ...scope, ...write.flags]);
    } else {
      const path = join(root, 'mutations.json');
      writeFileSync(path, JSON.stringify({ mutations: write.mutations }));
      result = await runDeploymentCli(['apply', ...scope, '--mutations', path, '--in-place']);
    }
    return { ...result, files: Object.fromEntries(Object.keys(files).map(file => [file, readFileSync(join(dir, file), 'utf-8')])) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
