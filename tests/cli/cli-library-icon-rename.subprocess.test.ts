import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';

it('I38 exposes rename, capture refusal and apply through the CLI entry point', () => {
  const dir = mkdtempSync(join(tmpdir(), 'likec4-icon-process-'));
  const model = join(dir, 'model.c4');
  const icons = join(dir, 'icons.c4');
  const batch = join(dir, 'batch.json');
  const run = (command: string, ...args: string[]) => spawnSync('npx', [
    'tsx', 'src/cli.ts', command, '--dir', dir, '--project', 'app', ...args,
  ], { cwd: resolve(import.meta.dirname, '../..'), encoding: 'utf8', timeout: 15000 });
  const files = () => [readFileSync(icons, 'utf8'), readFileSync(model, 'utf8')];
  const source = (name: string) => `model { a = service { icon tech:unmet } b = service { icon ${name} } }\n`;
  try {
    writeFileSync(join(dir, 'likec4.config.json'), '{name:"app"}');
    writeFileSync(icons, 'likec4lib { icons { tech:live } }\n');
    writeFileSync(model, source('tech:live'));
    const result = run('rename-library-icon', '--name', 'tech:live', '--new-name', 'tech:renamed');
    expect([result.status, result.stdout, result.stderr]).toEqual([0, "  renameLibraryIcon: renamed 'tech:live' to 'tech:renamed'\n", '']);
    const written = ['likec4lib { icons { tech:renamed } }\n', source('tech:renamed')];
    expect(files()).toEqual(written);
    const capture = run('rename-library-icon', '--name', 'tech:renamed', '--new-name', 'tech:unmet');
    expect([capture.status, capture.stdout]).toEqual([1, '']);
    expect(capture.stderr).toContain('--new-name:');
    expect(capture.stderr).toContain('  [app] model.c4:1:28');
    expect(files()).toEqual(written);
    writeFileSync(batch, JSON.stringify({ mutations: [{ op: 'renameLibraryIcon', name: 'tech:renamed', newName: 'tech:live' }] }));
    const applied = run('apply', '--mutations', batch, '--in-place');
    expect([applied.status, applied.stdout, applied.stderr]).toEqual([
      0, "  renameLibraryIcon: renamed 'tech:renamed' to 'tech:live'\nApplied 1 mutation(s) successfully\n", '',
    ]);
    expect(files()).toEqual(['likec4lib { icons { tech:live } }\n', source('tech:live')]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 60000);
