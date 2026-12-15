import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';

it('list-blocks filters JSON, renders addresses and names a rejected flag (row 12)', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'list-blocks-'));
  const read = async (...args: string[]) => {
    let stdout = '', stderr = '';
    const code = await buildProgram({
      stdout: { write: s => stdout += s }, stderr: { write: s => stderr += s },
    }).run(['list-blocks', '--dir', dir, ...args]);
    return { code, stdout, stderr };
  };
  try {
    writeFileSync(join(dir, 'a.c4'), "model {} views 'ops' {}");
    writeFileSync(join(dir, 'b.c4'), 'model {}');
    const model = { type: 'model', file: 'a.c4', index: 0, sourceRange: { offset: 0, end: 8, line: 0, column: 0 } };
    const views = { type: 'views', file: 'a.c4', index: 0, folder: 'ops', sourceRange: { offset: 9, end: 23, line: 0, column: 9 } };
    const other = { ...model, file: 'b.c4' };
    for (const [args, expected] of [
      [[], [model, views, other]], [['--type', 'model'], [model, other]],
      [['--file', 'a.c4'], [model, views]], [['--type', 'global'], []],
    ] as const) {
      const result = await read('--json', ...args);
      expect([result.code, result.stderr]).toEqual([0, '']);
      expect(JSON.parse(result.stdout)).toEqual(expected);
    }
    expect(await read()).toEqual({ code: 0, stdout: 'a.c4#0  model\na.c4#0  views  "ops"\nb.c4#0  model\n', stderr: '' });
    expect(await read('--type', 'global')).toEqual({ code: 0, stdout: 'No blocks found\n', stderr: '' });
    expect(await read('--type', 'nope')).toEqual({ code: 1, stdout: '', stderr: expect.stringContaining('--type:') });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
