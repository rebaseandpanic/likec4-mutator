import { describe, expect, it } from 'vitest';
import { runDeploymentWrite as run } from '../helpers/deployment-cli.js';

const file = 'a.c4';
const block = { file, index: 1 };
const predicates = [{ kind: 'include', expression: '*' }];
const style = { color: 'red' };
const styles = [{ kind: 'style', targets: '*', style }];
const cases = [
  ['addKind', 'add-kind', { type: 'element' }, '  element fresh\n', "  addKind: declared the element kind 'fresh'"],
  ['addTag', 'add-tag', {}, '  tag fresh\n', "  addTag: declared the tag 'fresh'"],
  ['addColor', 'add-color', { value: '#3366ff' }, '  color fresh #3366ff\n', "  addColor: declared the color 'fresh'"],
  ['addGlobalPredicateGroup', 'add-global-predicate-group', { predicates }, '  predicateGroup fresh {\n    include *\n  }\n', null],
  ['addGlobalDynamicPredicateGroup', 'add-global-dynamic-predicate-group', { predicates }, '  dynamicPredicateGroup fresh {\n    include *\n  }\n', null],
  ['addGlobalStyle', 'add-global-style', { targets: '*', style }, '  style fresh * {\n    color red\n  }\n', null],
  ['addGlobalStyleGroup', 'add-global-style-group', { styles }, '  styleGroup fresh {\n    style * {\n      color red\n    }\n  }\n', null],
] as const;

describe.each(cases)('%s and %s (row 33)', (op, command, fields, body, line) => {
  const type = op.startsWith('addGlobal') ? 'global' : 'specification';
  const empty = type + ' {\n}\n';
  const files = { [file]: empty + empty };
  const args = ['--name', 'fresh', ...Object.entries(fields).flatMap(([key, value]) =>
    ['--' + key, typeof value === 'string' ? value : JSON.stringify(value)])];
  const mutation = { op, name: 'fresh', ...fields };

  it('appends in the second block and keeps the success line', async () => {
    const cli = await run(files, { command, flags: [...args, '--block', JSON.stringify(block)] });
    const batch = await run(files, { mutations: [{ ...mutation, block }] });
    expect(cli.stdout).toBe((line ?? op + ': done') + '\n');
    expect(batch.stdout).toBe((line === null ? '' : line + '\n') + 'Applied 1 mutation(s) successfully\n');
    for (const result of [cli, batch]) {
      expect(result.code).toBe(0);
      expect(result.files[file]).toBe(empty + type + ' {\n' + body + '}\n');
    }
  });

  it.each([
    [{ ...block, extra: 1 }, undefined, 'block.extra', 'block'],
    [{ file, index: 2 }, undefined, 'block.index', 'block'],
    [block, 'b.c4', 'block', 'block'],
    [block, undefined, 'block', 'block'],
    [block, file, 'file', 'file'],
  ] as const)('rejects on the original path and flag (%#)', async (address, explicit, path, flag) => {
    const source = { [file]: files[file] + 'model {', 'b.c4': empty };
    const cli = await run(source, { command, flags: [...args, '--block', JSON.stringify(address), ...(explicit ? ['--file', explicit] : [])] });
    const batch = await run(source, { mutations: [{ ...mutation, block: address, file: explicit }] });
    expect(cli.stderr).toContain('--' + flag + ':');
    expect(batch.stderr).toContain('mutations[0].' + path + ':');
    for (const result of [cli, batch]) expect([result.code, result.stdout, result.files]).toEqual([1, '', source]);
  });
});

it.each([
  [block, undefined, 'block', 'block'], [block, file, 'file', 'file'],
  [{ file, index: 2 }, file, 'block.index', 'block'], [block, 'b.c4', 'block', 'block'],
] as const)('rejects an unclosed specification on %j with file %s (row 33)', async (address, explicit, path, flag) => {
  const source = { [file]: 'specification {}\nspecification {\n  tag old\n', 'b.c4': 'specification {}\n' };
  const flags = ['--name', 'fresh', '--block', JSON.stringify(address), ...(explicit ? ['--file', explicit] : [])];
  const cli = await run(source, { command: 'add-tag', flags, output: 'existing' });
  const batch = await run(source, { mutations: [{ op: 'addTag', name: 'fresh', block: address, file: explicit }], output: 'existing' });
  expect(cli.stderr).toContain('--' + flag + ':');
  expect(batch.stderr).toContain('mutations[0].' + path + ':');
  for (const result of [cli, batch]) {
    expect([result.code, result.stdout, result.files, result.output]).toEqual([1, '', source, { 'sentinel.txt': 'keep' }]);
  }
});

it('uses the address created by addBlock and checks late shapes before early semantics (row 33)', async () => {
  const files = { [file]: 'specification {}\n' };
  const add = { op: 'addBlock', type: 'specification', file };
  const tag = { op: 'addTag', name: 'fresh', block };
  const result = await run(files, { mutations: [add, tag] });
  expect(result.code).toBe(0);
  expect(result.files[file]).toBe('specification {}\n\nspecification {\n  tag fresh\n}\n');
  const failed = await run(files, { mutations: [{ ...add, file: 'missing.c4' }, { ...tag, block: { file } }] });
  expect(failed.stderr).toContain('mutations[1].block.index');
  expect([failed.code, failed.stdout, failed.files]).toEqual([1, '', files]);
});
