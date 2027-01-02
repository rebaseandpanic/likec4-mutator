import { describe, expect, it } from 'vitest';
import { runDeploymentWrite as run } from '../helpers/deployment-cli.js';

const file = 'm.c4';
const block = { file, index: 0 };
const command = 'remove-block';
const remove = { op: 'removeBlock', type: 'views', block };
const files = { [file]: 'views {}\nmodel {}\n' };

describe('remove-block and apply (row 26)', () => {
  it.each([
    [{ ...remove, type: 'imports' }, 'type'],
    [{ ...remove, block: { file, index: -1 } }, 'block.index'],
  ] as const)('validates the second removal before resolving the first address (%#)', async (second, field) => {
    const first = { ...remove, block: { file, index: 9 } };
    const result = await run(files, { mutations: [first, second] });
    expect(result.stderr).toContain('mutations[1].' + field);
    expect([result.code, result.stdout, result.files]).toEqual([1, '', files]);
  });

  it('removes only the addressed block and reports it', async () => {
    const cli = await run(files, { command, flags: ['--type', 'views', '--block', JSON.stringify(block)] });
    const batch = await run(files, { mutations: [remove] });
    for (const result of [cli, batch]) {
      expect(result.code).toBe(0);
      expect(result.stdout).toContain('  removeBlock: removed the views block m.c4#0');
      expect(result.files[file]).toBe('model {}\n');
    }
  });

  it.each([
    ['model', block, 'block'], ['views', { file, index: 1 }, 'block.index'],
    ['views', { file: 'shared/s.c4', index: 0 }, 'block.file'], ['imports', block, 'type'],
  ] as const)('rejects %s on %s (%s)', async (type, address, field) => {
    const shared = field === 'block.file';
    const input: Record<string, string> = shared ? { 'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
      'app/m.c4': 'model {}', 'shared/s.c4': 'views {}' } : {
      [file]: 'model { a = service }\nviews { view v of a { include * } }\n',
    };
    const options = shared ? ['--project', 'app'] : [];
    const cli = await run(input, { command, flags: ['--type', type, '--block', JSON.stringify(address)], output: 'existing' }, options);
    const batch = await run(input, { mutations: [{ ...remove, type, block: address }], output: 'existing' }, options);
    expect(cli.stderr).toContain(field === 'type' ? '--type:' : '--block:');
    expect(batch.stderr).toContain('mutations[0].' + field + ':');
    for (const result of [cli, batch]) {
      expect([result.code, result.stdout, result.files]).toEqual([1, '', input]);
      expect(result.output).toEqual({ 'sentinel.txt': 'keep' });
      if (field === 'block') expect(result.stderr).toContain('m.c4:2:19');
    }
  });

  it('addresses the new block after renumbering and publishes nothing on a late failure', async () => {
    const edits = [{ op: 'addBlock', type: 'views', file, folder: 'Ops' }, remove];
    const style = { op: 'addViewsBlockStyle', rule: { kind: 'style', targets: '*', style: { color: 'red' } } };
    const ok = await run(files, { mutations: [...edits, { ...style, block }] });
    expect(ok.code).toBe(0);
    expect(ok.files[file]).toBe("model {}\n\nviews 'Ops' {\n  style * {\n    color red\n  }\n}\n");
    const bad = await run(files, { mutations: [...edits, { ...style, block: { file, index: 1 } }] });
    expect([bad.code, bad.stdout, bad.files]).toEqual([1, '', files]);
    expect(bad.stderr).toContain('mutations[2].block');
  });
});

describe('remove-block and apply on a tag use with text between # and the name (lc4m-71 row 17)', () => {
  it.each([
    [
      'a kind use and a gapped tag use',
      { [file]: 'specification {\n  element box\n  tag old\n}\nmodel {\n  a = box {\n    # /* keep */ old\n  }\n}\n' },
      { file, index: 0 },
      ['m.c4:6:7', 'm.c4:7:5'],
    ],
    [
      'a recovered use and its diagnostic',
      { 's.c4': 'specification {\n  element s\n}\nspecification {\n  tag old\n}\n', [file]: 'model {\n  a = s {\n    # 1old\n  }\n}\n' },
      { file: 's.c4', index: 1 },
      ['m.c4:3:5', 'm.c4:3:7'],
    ],
  ] as Array<[string, Record<string, string>, { file: string; index: number }, string[]]>)('names both places: %s', async (_label, input, address, places) => {
    const flags = ['--type', 'specification', '--block', JSON.stringify(address)];
    const cli = await run(input, { command, flags, output: 'existing' });
    const batch = await run(input, { mutations: [{ ...remove, type: 'specification', block: address }], output: 'existing' });
    expect(cli.stderr).toContain('--block:');
    expect(batch.stderr).toContain('mutations[0].block:');
    for (const result of [cli, batch]) {
      expect([result.code, result.stdout, result.files, result.output]).toEqual([1, '', input, { 'sentinel.txt': 'keep' }]);
      expect(result.stderr.match(/[\w./-]+\.c4:\d+:\d+/g)).toEqual(places);
    }
  });
});
