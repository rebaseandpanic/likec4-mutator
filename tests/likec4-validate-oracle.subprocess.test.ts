import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NESTED_ACTOR } from './helpers/validation-models.js';

describe('overlapping validateModel calls keep LikeC4 console output off the process streams (row 37)', () => {
  it('three overlapping calls on the nested-actor sample, then the caller writes to stderr', () => {
    const root = resolve(import.meta.dirname, '..');
    const dir = mkdtempSync(join(tmpdir(), 'likec4-mutator-overlap-'));
    const script = join(dir, 'overlap.mts');
    writeFileSync(
      script,
      [
        `import { LikeC4Mutator } from ${JSON.stringify(join(root, 'src', 'index.ts'))};`,
        `const files = { 'model.c4': ${JSON.stringify(NESTED_ACTOR)} };`,
        'const first = LikeC4Mutator.fromFiles(files);',
        'const second = LikeC4Mutator.fromFiles(files);',
        'const calls = [first.validateModel(), first.validateModel(), second.validateModel()];',
        'const results = await Promise.all(calls);',
        "console.error('AFTER');",
        'process.stdout.write(JSON.stringify(results));',
        '',
      ].join('\n'),
      'utf-8',
    );
    const result = spawnSync('npx', ['tsx', script], { cwd: root, encoding: 'utf-8', timeout: 120_000 });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual([[], [], []]);
    expect(result.stderr).toBe('AFTER\n');
  }, 150_000);
});
