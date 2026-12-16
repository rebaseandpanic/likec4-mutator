import { describe, expect, it } from 'vitest';
import { asFlagError, fieldFlags } from '../../src/cli/encoding.js';
import { InvalidWriteError } from '../../src/index.js';
import { MUTATION_FIELDS } from '../../src/mutations-file.js';
import { runDeploymentWrite as run } from '../helpers/deployment-cli.js';

const file = 'm.c4';
const block = { file, index: 1 };
const spec = 'specification { element service }\n';
const a = 'model {\n  a = service\n}\n';
const b = 'model {\n  b = service\n}\n';
const files = { [file]: spec + a + b };
const move = { op: 'moveElement', fqn: 'a', parent: null };
const moveFlags = ['--fqn', 'a', '--unset-parent'];

it.each([false, true])('formats related locations for an explicit extension placement only (%s)', selected => {
  const rejection = new InvalidWriteError('parent', 'unavailable', [
    { file, line: 4, column: 3, construct: 'extend-block' },
  ]);
  const options = selected ? { extend: JSON.stringify({ file, occurrence: 1 }) } : {};
  const error = asFlagError(rejection, 'moveElement', fieldFlags(MUTATION_FIELDS.moveElement), options);
  expect(error).toBeInstanceOf(Error);
  const message = (error as Error).message;
  expect(message).toMatch(/^--parent:/);
  expect(message.match(/m\.c4:\d+:\d+/g) ?? []).toEqual(selected ? ['m.c4:4:3'] : []);
});

const cases = [
  ['add-element', ['--id', 'fresh', '--kind', 'service'], { op: 'addElement', id: 'fresh', kind: 'service' },
    a + 'model {\n  b = service\n  fresh = service\n}\n', "Created element 'fresh'"],
  ['add-relationship', ['--source', 'a', '--target', 'b'], { op: 'addRelationship', source: 'a', target: 'b' },
    a + 'model {\n  b = service\n  a -> b\n}\n', "Relationship 'a' -> 'b' added successfully"],
  ['move-element', moveFlags, move, 'model {\n}\nmodel {\n  b = service\n  a = service\n}\n', "  moveElement: moved 'a' to 'a'"],
] as const;

describe.each(cases)('%s (row 40)', (command, args, mutation, expected, line) => {
  it('preserves the success line and writes the addressed block', async () => {
    const cli = await run(files, { command, flags: [...args, '--block', JSON.stringify(block)] });
    const batch = await run(files, { mutations: [{ ...mutation, block }] });
    expect(cli.stdout).toContain(line);
    for (const r of [cli, batch]) expect([r.code, r.files[file]]).toEqual([0, spec + expected]);
  });

  it.each([
    [{ file, index: 2 }, undefined, 'block.index', 'block'],
    [block, 'other.c4', 'block', 'block'],
    [block, undefined, 'block', 'block'],
    [block, file, 'file', 'file'],
  ] as const)('attributes the error without publishing (%#)', async (address, explicit, path, flag) => {
    const input = { [file]: files[file] + 'views {', 'other.c4': 'model {}' };
    const flags = [...args, '--block', JSON.stringify(address), ...(explicit ? ['--file', explicit] : [])];
    const cli = await run(input, { command, flags });
    const batch = await run(input, { mutations: [{ ...mutation, block: address, file: explicit }] });
    expect(cli.stderr).toContain('--' + flag + ':');
    expect(batch.stderr).toContain('mutations[0].' + path + ':');
    for (const r of [cli, batch]) expect([r.code, r.stdout, r.files]).toEqual([1, '', input]);
  });
});

it('keeps the FQN for an empty move (row 40)', async () => {
  const first = { file, index: 0 };
  const flags = [...moveFlags, '--block', JSON.stringify(first)];
  const cli = await run(files, { command: 'move-element', flags });
  const batch = await run(files, { mutations: [{ ...move, block: first }] });
  for (const r of [cli, batch]) {
    expect([r.code, r.files]).toEqual([0, files]);
    expect(r.stdout).toContain("  moveElement: moved 'a' to 'a'");
  }
  const json = await run(files, { command: 'move-element', flags: [...flags, '--json'] });
  expect(JSON.parse(json.stdout)).toEqual({ operation: 'moveElement', result: { fqn: 'a', changedFiles: [] } });
});

it.each([
  ['add-relationship', ['--source', 'a', '--target', 'a'], { op: 'addRelationship', source: 'a', target: 'a', block }, 'target'],
  ['move-element', ['--fqn', 'a', '--parent', 'unknown'], { ...move, parent: 'unknown' }, 'parent'],
] as const)('keeps the ordinary %s reference field (row 40)', async (command, args, mutation, field) => {
  const flags = [...args, ...('block' in mutation ? ['--block', JSON.stringify(block)] : [])];
  const cli = await run(files, { command, flags });
  const batch = await run(files, { mutations: [mutation] });
  expect(cli.stderr).toContain('--' + field + ':');
  expect(batch.stderr).toContain('mutations[0].' + field + ':');
  for (const r of [cli, batch]) expect([r.code, r.files]).toEqual([1, files]);
});
