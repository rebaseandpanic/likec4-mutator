import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AMBIGUOUS_INPUT } from '../helpers/add-element-reference-model.js';

const PROJECT_ROOT = resolve(import.meta.dirname, '..', '..');

describe('CLI apply rejects an addElement that changes existing references', () => {
  it('exits with code 1 naming the id and writes nothing', () => {
    const dir = mkdtempSync(join(tmpdir(), 'likec4-mutator-apply-references-'));
    writeFileSync(join(dir, 'model.c4'), AMBIGUOUS_INPUT, 'utf-8');
    const mutationsPath = join(dir, 'mutations.json');
    writeFileSync(
      mutationsPath,
      JSON.stringify({ mutations: [{ op: 'addElement', parent: 'other', kind: 'service', id: 'api', title: 'API' }] }),
      'utf-8',
    );
    const result = spawnSync(
      'npx',
      ['tsx', 'src/cli.ts', 'apply', '--dir', dir, '--mutations', mutationsPath, '--in-place'],
      { cwd: PROJECT_ROOT, encoding: 'utf-8', timeout: 30000 },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('mutations[0].id:');
    expect(readFileSync(join(dir, 'model.c4'), 'utf-8')).toBe(AMBIGUOUS_INPUT);
  });
});
