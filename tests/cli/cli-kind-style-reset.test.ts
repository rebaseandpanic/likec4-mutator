import { describe, expect, it } from 'vitest';
import { runDeploymentWrite as run } from '../helpers/deployment-cli.js';

const file = 'kinds.c4';
const command = 'update-kind';
const flags = (type: string) => ['--type', type, '--name', 'service', '--unset-style'];
const reset = (type: string) => ({ op: 'updateKind', type, name: 'service', style: null });

describe('kind style reset (row 61)', () => {
  it.each(['element', 'deploymentNode'])('removes every block on %s and preserves the released output', async type => {
    const head = 'specification {\n  ' + type + ' service {\n';
    const tail = "    title 'Service' // keep\n  }\n}\n";
    const before = { [file]: head + '    // owned\n    style { color red } // owned\n    style { } style { shape queue }\n' + tail };
    const after = { [file]: head + tail };
    const line = "  updateKind: changed the " + type + " kind 'service'\n";
    for (const files of [before, after]) {
      const cli = await run(files, { command, flags: flags(type) });
      const batch = await run(files, { mutations: [reset(type)] });
      expect([cli.code, cli.stdout, cli.files]).toEqual([0, line, after]);
      expect([batch.code, batch.stdout, batch.files]).toEqual([0, line + 'Applied 1 mutation(s) successfully\n', after]);
    }
    const result = await run(after, { command, flags: [...flags(type), '--json'] });
    expect(JSON.parse(result.stdout)).toEqual({ operation: 'updateKind', result: { changedFiles: [] } });
  });

  it('rejects conflicts on the reset flag and invalid operations on the supplied field', async () => {
    const files = { [file]: 'specification { element service { style { color red } } relationship service }\n' };
    for (const args of [flags('relationship'), [...flags('element'), '--style', '{"color":"blue"}']]) {
      const r = await run(files, { command, flags: args, output: 'existing' });
      expect(r.stderr).toContain('--unset-style:');
      expect([r.code, r.stdout, r.files, r.output]).toEqual([1, '', files, { 'sentinel.txt': 'keep' }]);
    }
    for (const mutation of [reset('relationship'), { op: 'addKind', type: 'element', name: 'fresh', style: null }]) {
      const r = await run(files, { mutations: [mutation], output: 'existing' });
      expect(r.stderr).toContain('mutations[0].style');
      expect([r.code, r.stdout, r.files, r.output]).toEqual([1, '', files, { 'sentinel.txt': 'keep' }]);
    }
  });

  it.each(['element', 'deploymentNode'])('checks a %s style object before earlier semantic failures', async type => {
    const files = { [file]: 'specification { ' + type + ' service }\n' };
    const r = await run(files, { mutations: [
      { op: 'removeColor', name: 'missing' },
      { ...reset(type), style: { color: 42 } },
    ] });
    expect(r.stderr).toContain('mutations[1].style.color');
    expect([r.code, r.stdout, r.files]).toEqual([1, '', files]);
  });

  it('checks the relationship reset before lookup and before earlier semantic errors', async () => {
    const files = { [file]: 'specification { element service { style { color red } } }\n' };
    const cli = await run(files, { command, flags: flags('relationship') });
    expect(cli.stderr).toContain('--unset-style:');
    expect([cli.code, cli.stdout, cli.files]).toEqual([1, '', files]);
    for (const prior of [[], [{ op: 'removeColor', name: 'missing' }]]) {
      const r = await run(files, { mutations: [...prior, reset('relationship')] });
      expect(r.stderr).toContain(`mutations[${prior.length}].style:`);
      expect([r.code, r.stdout, r.files]).toEqual([1, '', files]);
    }
  });

  it.each(['element', 'deploymentNode'])('requires the dedicated flag to reset %s', async type => {
    const files = { [file]: 'specification { ' + type + ' service { style { color red } } }\n' };
    const args = ['--type', type, '--name', 'service', '--style', 'null'];
    for (const [cmd, extra, field] of [
      [command, [], '--style:'], [command, ['--unset-style'], '--unset-style:'], ['add-kind', [], '--style:'],
    ] as const) {
      const r = await run(files, { command: cmd, flags: [...args, ...extra] });
      expect(r.stderr).toContain(field);
      expect([r.code, r.stdout, r.files]).toEqual([1, '', files]);
    }
  });
});
