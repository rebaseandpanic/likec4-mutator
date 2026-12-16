import { describe, expect, it } from 'vitest';
import { runDeploymentWrite as run } from '../helpers/deployment-cli.js';

const file = 'm.c4';
const files = { [file]: 'views {}\n' };
const add = { op: 'addBlock', type: 'views', file, folder: 'Ops' };
const flags = ['--type', 'views', '--file', file, '--folder', 'Ops'];
const command = 'add-block';
const block = { file, index: 1 };
const rule = { kind: 'style', targets: '*', style: { color: 'red' } };
const appended = "views {}\n\nviews 'Ops' {\n}\n";
const styled = "views {}\n\nviews 'Ops' {\n  style * {\n    color red\n  }\n}\n";

describe('add-block and apply (row 15)', () => {
  it('prints a reusable address and returns the same address in JSON', async () => {
    const text = await run(files, { command, flags });
    expect(text.code).toBe(0);
    expect(text.files[file]).toBe(appended);
    expect(text.stdout).toContain('  addBlock: added a views block {"file":"m.c4","index":1}');
    const address = text.stdout.match(/\{.*\}/)![0];
    const next = await run(text.files, { command: 'add-views-block-style', flags: ['--block', address, '--rule', JSON.stringify(rule)] });
    expect(next.code).toBe(0);
    expect(next.files[file]).toBe(styled);
    const json = await run(files, { command, flags: [...flags, '--json'] });
    expect(JSON.parse(json.stdout)).toEqual({ operation: 'addBlock', result: { changedFiles: [file], block } });
  });

  it('rejects a null creation folder before publishing any batch edits', async () => {
    const result = await run(files, { mutations: [add, { ...add, folder: null }], output: 'existing' });
    expect(result.stderr).toContain('mutations[1].folder');
    expect([result.code, result.stdout, result.files, result.output]).toEqual([1, '', files, { 'sentinel.txt': 'keep' }]);
  });

  it('uses the new index in the same application', async () => {
    const one = await run(files, { mutations: [add] });
    expect(one.files[file]).toBe(appended);
    const both = await run(files, { mutations: [add, { op: 'addViewsBlockStyle', block, rule }] });
    expect(both.code).toBe(0);
    expect(both.files[file]).toBe(styled);
  });

  it.each([
    { type: 'views', name: undefined, field: 'file' },
    { type: 'imports', name: file, field: 'type' },
    { type: 'model', name: 'missing.c4', field: 'file' },
    { type: 'model', name: file, folder: 'Ops', field: 'folder' },
    { type: 'views', name: file, folder: 'x\ny', field: 'folder' },
    { type: 'views', name: 'broken.c4', field: 'file' },
    { type: 'views', name: 'shared/s.c4', field: 'file' },
  ])('rejects $type in $name on $field with no publication', async ({ type, name, field, folder }) => {
    const shared = name === 'shared/s.c4';
    const input: Record<string, string> = shared ? { 'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
      'app/m.c4': 'model {}', 'shared/s.c4': 'views {}' } : { ...files, 'broken.c4': 'model {' };
    const options = shared ? ['--project', 'app'] : [];
    const args = ['--type', type, ...(name ? ['--file', name] : []), ...(folder ? ['--folder', folder] : [])];
    const cli = await run(input, { command, flags: args, output: 'existing' }, options);
    const batch = await run(input, { mutations: [{ op: 'addBlock', type, file: name, folder }], output: 'existing' }, options);
    expect(cli.stderr).toContain('--' + field);
    expect(batch.stderr).toContain('mutations[0].' + field);
    for (const result of [cli, batch]) {
      expect([result.code, result.stdout]).toEqual([1, '']);
      expect(result.files).toEqual(input);
      expect(result.output).toEqual({ 'sentinel.txt': 'keep' });
    }
  });

  it.each([
    [add, { ...add, file: 'missing.c4' }, 'file'],
    [{ ...add, file: 'missing.c4' }, { ...add, file: 7 }, 'file'],
    [{ ...add, file: 'missing.c4' }, { ...add, type: 'imports' }, 'type'],
    [{ ...add, file: 'missing.c4' }, { ...add, folder: 7 }, 'folder'],
  ] as const)('rejects the second operation atomically and validates shape first (%#)', async (first, second, field) => {
    const result = await run(files, { mutations: [first, second] });
    expect([result.code, result.stdout, result.files]).toEqual([1, '', files]);
    expect(result.stderr).toContain('mutations[1].' + field);
  });
});
