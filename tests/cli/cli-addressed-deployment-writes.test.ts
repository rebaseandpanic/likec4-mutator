import { describe, expect, it } from 'vitest';
import { runDeploymentWrite as run } from '../helpers/deployment-cli.js';

const file = 'm.c4';
const block = { file, index: 1 };
const spec = 'specification { deploymentNode zone }\n';
const left = 'deployment {\n  zone west\n}\n';
const right = 'deployment {\n  zone east\n';
const files = { [file]: spec + left + right + '}\n' };
const move = { op: 'moveDeploymentNode', id: 'west', parent: null };
const moveFlags = ['--id', 'west', '--unset-parent'];
const cases = [
  ['add-deployment-node', ['--name', 'fresh', '--kind', 'zone'], { op: 'addDeploymentNode', name: 'fresh', kind: 'zone' },
    left + right + '  fresh = zone\n}\n', "  addDeploymentNode: created 'fresh'"],
  ['add-deployment-relationship', ['--source', '{"id":"west"}', '--target', '{"id":"east"}'],
    { op: 'addDeploymentRelationship', source: { id: 'west' }, target: { id: 'east' } },
    left + right + '  west -> east\n}\n', 'addDeploymentRelationship: done'],
  ['move-deployment-node', moveFlags, move, 'deployment {\n}\n' + right + '  zone west\n}\n', 'moveDeploymentNode: done'],
] as const;

describe.each(cases)('%s (row 50)', (command, args, mutation, expected, success) => {
  it('writes the second block and leaves the success message intact', async () => {
    const cli = await run(files, { command, flags: [...args, '--block', JSON.stringify(block)] });
    const batch = await run(files, { mutations: [{ ...mutation, block }] });
    expect(cli.stdout).toContain(success);
    for (const r of [cli, batch]) expect([r.code, r.files[file]]).toEqual([0, spec + expected]);
  });
  it.each([
    [{ file, index: 2 }, undefined, 'block.index', 'block'],
    [block, 'other.c4', 'block', 'block'],
    [block, undefined, 'block', 'block'],
    [block, file, 'file', 'file'],
  ] as const)('preserves selector and syntax fields (%#)', async (address, explicit, path, flag) => {
    const input = { [file]: files[file] + 'views {', 'other.c4': 'deployment {}' };
    const flags = [...args, '--block', JSON.stringify(address), ...(explicit ? ['--file', explicit] : [])];
    const cli = await run(input, { command, flags });
    const batch = await run(input, { mutations: [{ ...mutation, block: address, file: explicit }] });
    expect(cli.stderr).toContain('--' + flag + ':');
    expect(batch.stderr).toContain('mutations[0].' + path + ':');
    for (const r of [cli, batch]) expect([r.code, r.stdout, r.files]).toEqual([1, '', input]);
  });
});

it('keeps the id and silent batch output for an empty move (row 50)', async () => {
  const first = { file, index: 0 };
  const command = 'move-deployment-node';
  const flags = [...moveFlags, '--block', JSON.stringify(first)];
  const cli = await run(files, { command, flags });
  const batch = await run(files, { mutations: [{ ...move, block: first }] });
  expect(cli.stdout).toContain('moveDeploymentNode: done');
  expect(batch.stdout).not.toContain('moveDeploymentNode:');
  for (const r of [cli, batch]) expect([r.code, r.files]).toEqual([0, files]);
  const json = await run(files, { command, flags: [...flags, '--json'] });
  expect(JSON.parse(json.stdout)).toEqual({ operation: move.op, result: { changedFiles: [], id: 'west' } });
});

it.each([
  [undefined, 'block'], ['app/to.c4', 'file'],
] as const)('reports a lost instance import on the destination with file %s (row 50)', async (explicit, field) => {
  const destination = { file: 'app/to.c4', index: 0 };
  const input = {
    'provider/likec4.config.json': '{"name":"provider"}', 'app/likec4.config.json': '{"name":"app"}',
    'provider/m.c4': 'specification { element service }\nmodel { remote = service }\n',
    'app/source.c4': "import remote from 'provider'\n" + spec + 'deployment { zone origin { instanceOf remote } }\n',
    [destination.file]: 'deployment {}\n',
  };
  const flags = ['--id', 'origin', '--unset-parent', '--block', JSON.stringify(destination), ...(explicit ? ['--file', explicit] : [])];
  const mutation = { op: 'moveDeploymentNode', id: 'origin', parent: null, block: destination, file: explicit };
  const options = ['--project', 'app'];
  const cli = await run(input, { command: 'move-deployment-node', flags, output: 'existing' }, options);
  const batch = await run(input, { mutations: [mutation], output: 'existing' }, options);
  expect(cli.stderr).toContain('--' + field + ':');
  expect(batch.stderr).toContain('mutations[0].' + field + ':');
  for (const r of [cli, batch]) {
    expect([r.code, r.stdout, r.files, r.output]).toEqual([1, '', input, { 'sentinel.txt': 'keep' }]);
  }
});

it('keeps a missing parent error on parent (row 50)', async () => {
  const cli = await run(files, { command: 'move-deployment-node', flags: ['--id', 'west', '--parent', 'absent'] });
  const batch = await run(files, { mutations: [{ ...move, parent: 'absent' }] });
  expect(cli.stderr).toContain('--parent:');
  expect(batch.stderr).toContain('mutations[0].parent:');
  for (const r of [cli, batch]) expect([r.code, r.files]).toEqual([1, files]);
});
