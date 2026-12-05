import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GHOST, NESTED_ACTOR, validationDirectory } from '../helpers/validation-models.js';

const SLOW = { timeout: 300_000 };
const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');

describe('row 43: the bin entry keeps LikeC4 console output off the process streams', SLOW, () => {
  const cli = (...args: string[]) =>
    spawnSync('npx', ['tsx', 'src/cli.ts', ...args], { cwd: PROJECT_ROOT, encoding: 'utf-8', timeout: 120_000 });

  it('(a) the nested-actor sample, text', () => {
    const result = cli('validate', '--dir', validationDirectory({ 'model.c4': NESTED_ACTOR }));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('All files are valid (1 file(s) checked)\n');
  });

  it('(a) the nested-actor sample, --json', () => {
    const result = cli('validate', '--dir', validationDirectory({ 'model.c4': NESTED_ACTOR }), '--json');
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual([]);
  });

  it('(b) tests/fixtures/minimal, --json', () => {
    const result = cli('validate', '--dir', join(PROJECT_ROOT, 'tests', 'fixtures', 'minimal'), '--json');
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual([]);
  });

  it('(c) the row-39 model, --json', () => {
    const result = cli('validate', '--dir', validationDirectory({ 'model.c4': GHOST }), '--json');
    expect(result.stderr).toBe('');
    expect(result.status).toBe(1);
    const records = JSON.parse(result.stdout) as Array<Record<string, unknown>>;
    expect(records.map((r) => [r.project, r.file, r.line, r.column, r.origin])).toEqual([
      ['default', 'model.c4', 4, 8, 'language-services'],
      ['default', 'model.c4', 4, 8, 'language-services'],
    ]);
  });
});
