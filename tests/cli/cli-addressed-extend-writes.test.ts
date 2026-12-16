import { describe, expect, it } from 'vitest';
import { runDeploymentWrite as run } from '../helpers/deployment-cli.js';

const file = 'm.c4';
const block = { file, index: 1 };
const head = 'specification { element service deploymentNode zone tag old tag next }\n';
const model = 'model {\n  a = service\n  b = service\n  a -> b\n  extend a { #old }\n  extend a -> b { #old }\n}\n';
const deployment = 'deployment {\n  zone prod\n}\n';
const cases = [
  ['add-element-extend', 'addElementExtend', ['--fqn', 'a'], { fqn: 'a' }, '  extend a { #old }\n',
    '  extend a { #old #next }\n', "  addElementExtend: merged into the extend block of 'a' in 'm.c4'"],
  ['add-relationship-extend', 'addRelationshipExtend', ['--source', 'a', '--target', 'b'], { source: 'a', target: 'b' }, '',
    '  extend a -> b {\n    #next\n  }\n', "  addRelationshipExtend: added an extend block of 'a' -> 'b' in 'm.c4'"],
  ['add-relationship-extend', 'addRelationshipExtend', ['--source', 'a', '--target', 'b'], { source: 'a', target: 'b' },
    '  extend a -> b { #old }\n', '  extend a -> b { #old #next }\n',
    "  addRelationshipExtend: merged into the extend block of 'a' -> 'b' in 'm.c4'"],
  ['add-deployment-extend', 'addDeploymentExtend', ['--node', 'prod'], { node: 'prod' }, '  extend prod { #old }\n',
    '  extend prod { #old }\n  extend prod {\n    #next\n  }\n', 'addDeploymentExtend: done'],
] as const;

describe.each(cases)('%s (row 44)', (command, op, args, selectors, before, after, success) => {
  const prefix = head + model + deployment + (op === 'addDeploymentExtend' ? 'deployment' : 'model') + ' {\n';
  const files = { [file]: prefix + before + '}\n' };
  const flags = [...args, '--tags', 'next'];
  const mutation = { op, ...selectors, tags: ['next'] };
  it('uses the effective file and retains the released result', async () => {
    const addressed = [...flags, '--block', JSON.stringify(block)];
    const cli = await run(files, { command, flags: addressed });
    const batch = await run(files, { mutations: [{ ...mutation, block }] });
    for (const r of [cli, batch]) expect([r.code, r.files[file]]).toEqual([0, prefix + after + '}\n']);
    expect(cli.stdout).toContain(success);
    if (op === 'addDeploymentExtend') expect(batch.stdout).not.toContain('addDeploymentExtend:');
    else expect(batch.stdout).toContain(success);
    const json = await run(files, { command, flags: [...addressed, '--json'] });
    expect(JSON.parse(json.stdout)).toEqual({ operation: op,
      result: op === 'addDeploymentExtend' ? null : { changedFiles: [file], merged: before !== '' } });
  });

  it.each([
    [undefined, undefined, 'file', 'file'],
    [{ file, index: 2 }, undefined, 'block.index', 'block'],
    [block, 'other.c4', 'block', 'block'],
    [block, undefined, 'block', 'block'],
    [block, file, 'file', 'file'],
  ] as const)('attributes selector and syntax errors (%#)', async (address, explicit, path, flag) => {
    const input = { [file]: files[file] + 'views {' };
    const options = [...flags, ...(address ? ['--block', JSON.stringify(address)] : []), ...(explicit ? ['--file', explicit] : [])];
    const cli = await run(input, { command, flags: options });
    const batch = await run(input, { mutations: [{ ...mutation, block: address, file: explicit }] });
    expect(cli.stderr).toContain('--' + flag + ':');
    expect(batch.stderr).toContain('mutations[0].' + path + ':');
    for (const r of [cli, batch]) expect([r.code, r.stdout, r.files]).toEqual([1, '', input]);
  });
});

it.each([
  { op: 'addElementExtend', fqn: 'a' },
  { op: 'addRelationshipExtend', source: 'a', target: 'b' },
  { op: 'addDeploymentExtend', node: 'prod' },
])('checks the file shape of $op before resolving earlier selectors', async selector => {
  const files = { [file]: head + model + deployment };
  const missing = { op: 'addElementExtend', fqn: 'absent', file, tags: ['next'] };
  for (const destination of [{}, { block: { file, index: 0 }, file: 3 }]) {
    const result = await run(files, { mutations: [missing, { ...selector, ...destination, tags: ['next'] }] });
    expect(result.stderr).toContain('mutations[1].file');
    expect([result.code, result.stdout, result.files]).toEqual([1, '', files]);
  }
});

it('keeps a missing relationship on source (row 44)', async () => {
  const files = { [file]: head + model + 'model {}\n' };
  const cli = await run(files, { command: 'add-relationship-extend',
    flags: ['--source', 'missing', '--target', 'b', '--tags', 'next', '--block', JSON.stringify(block)] });
  const batch = await run(files, { mutations: [{ op: 'addRelationshipExtend', source: 'missing', target: 'b', tags: ['next'], block }] });
  expect(cli.stderr).toContain('--source:');
  expect(batch.stderr).toContain('mutations[0].source:');
  for (const r of [cli, batch]) expect([r.code, r.files]).toEqual([1, files]);
});
