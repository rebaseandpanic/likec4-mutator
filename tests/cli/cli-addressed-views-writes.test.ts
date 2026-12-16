import { describe, expect, it } from 'vitest';
import { runDeploymentWrite as run } from '../helpers/deployment-cli.js';

const file = 'a.c4';
const block = { file, index: 1 };
const remote = { file: 'b.c4', index: 1 };
const files = {
  [file]: "views {\n  view v { include * }\n}\nviews 'Ops' {\n}\n",
  [remote.file]: "views {\n}\nviews 'Team' {\n}\n",
};
const address = (value: typeof block) => ['--block', JSON.stringify(value)];
const id = ['--id', 'v'];
const unnamed = { file, occurrence: 1 };
const slow = { timeout: 60_000 };

describe('row 58 addressed views through commands and apply', slow, () => {
  it.each([{}, { file: 3, block: remote }])('validates the second move file before looking up the first view (%#)', async opts => {
    const result = await run(files, { mutations: [
      { op: 'moveView', id: 'absent', file: remote.file },
      { op: 'moveView', id: 'v', ...opts },
    ] });
    expect(result.stderr).toContain('mutations[1].file');
    expect([result.code, result.stdout, result.files]).toEqual([1, '', files]);
  });

  it.each([
    {
      command: 'add-view', flags: ['--unnamed', '--type', 'element', ...address(block)],
      mutation: { op: 'addView', id: null, type: 'element', block },
      result: { address: unnamed },
      expected: { ...files, [file]: "views {\n  view v { include * }\n}\nviews 'Ops' {\n  view {\n    include *\n    autoLayout TopBottom\n  }\n}\n" },
    },
    {
      command: 'update-view', flags: [...id, ...address(block)],
      mutation: { op: 'updateView', id: 'v', block }, result: { changedFiles: [file] },
      expected: { ...files, [file]: "views {\n}\nviews 'Ops' {\n  view v { include * }\n}\n" },
    },
    {
      command: 'move-view', flags: [...id, ...address(remote)],
      mutation: { op: 'moveView', id: 'v', block: remote }, result: { changedFiles: [file, remote.file] },
      expected: { [file]: "views {\n}\nviews 'Ops' {\n}\n", [remote.file]: "views {\n}\nviews 'Team' {\n  view v { include * }\n}\n" },
    },
  ])('$command writes the selected block and retains its result', async ({ command, flags, mutation, result, expected }) => {
    const cli = await run(files, { command, flags: [...flags, '--json'] });
    const batch = await run(files, { mutations: [mutation] });
    expect(cli.code, cli.stderr).toBe(0);
    expect(batch.code, batch.stderr).toBe(0);
    expect(JSON.parse(cli.stdout)).toEqual({ operation: mutation.op, result });
    expect(cli.files).toEqual(expected);
    expect(batch.files).toEqual(expected);
  });

  async function reject(
    sources: Record<string, string>, command: string, flags: string[], mutation: object,
    field: string, flag = field, options: string[] = [],
  ) {
    const cli = await run(sources, { command, flags, output: 'existing' }, options);
    const batch = await run(sources, { mutations: [mutation], output: 'existing' }, options);
    expect(cli.stderr).toContain('--' + flag + ':');
    expect(batch.stderr).toContain('mutations[0].' + field + ':');
    for (const result of [cli, batch]) {
      expect(result.code).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.files).toEqual(sources);
      expect(result.output).toEqual({ 'sentinel.txt': 'keep' });
    }
  }

  it.each([
    [[], {}], [['--target', 'app'], { target: 'app' }], [['--folder', 'Ops'], { folder: 'Ops' }],
    [['--target', 'app', '--folder', 'Ops'], { target: 'app', folder: 'Ops' }],
  ] as const)('rejects first-stage update syntax on block with %j', async (flags, patch) => {
    const input = {
      [file]: "views { view v { autoLayout TopBottom } }\nviews 'Ops' {}\n",
      'model.c4': 'specification { element service }\nmodel { app = service }\n',
    };
    const autoLayout = 'LeftRight // x';
    await reject(input, 'update-view', [...id, ...address(block), '--auto-layout', autoLayout, ...flags],
      { op: 'updateView', id: 'v', block, autoLayout, ...patch }, 'block');
  });

  const styled = { [file]: "views {\n  view v { }\n  view { }\n}\nviews 'Ops' {\n  style * { color red }\n}\n" };
  // Relocating within a file preserves document and view scopes. The SDK
  // test observes both bindings since a broken one cannot be induced here.
  it.each([
    { name: 'folder syntax', input: styled, flags: [...id, '--folder', 'a\nb'], patch: { id: 'v', folder: 'a\nb' }, field: 'folder' },
    { name: 'folder disagreement', input: styled, flags: [...id, '--folder', 'A'], patch: { id: 'v', folder: 'A' }, field: 'block' },
    { name: 'named conversion', input: styled, flags: [...id, '--type', 'deployment'], patch: { id: 'v', type: 'deployment' }, field: 'type' },
    { name: 'unnamed conversion', input: styled, flags: ['--view-address', JSON.stringify(unnamed), '--type', 'deployment'],
      patch: { id: unnamed, type: 'deployment' }, field: 'id', flag: 'view-address' },
    { name: 'file syntax', input: { [file]: styled[file] + 'model { ]] }\n' }, flags: [...id, '--title', 'New'], patch: { id: 'v', title: 'New' }, field: 'block' },
  ])('rejects $name on its flag and flat path', async ({ input, flags, patch, field, flag }) => {
    await reject(input, 'update-view', [...flags, ...address(block)], { op: 'updateView', block, ...patch }, field, flag);
  });

  // Editable files have a single reader. A conflicting id in the same project
  // prevents selection before a destination-project conflict could arise.
  it.each([
    { flags: [], extra: {}, field: 'block' },
    { flags: ['--file', file], extra: { file }, field: 'file' },
  ])('maps own-file refusal to $field and a duplicate selection to id', async ({ flags, extra, field }) => {
    const args = [...id, ...address(block), ...flags];
    const mutation = { op: 'moveView', id: 'v', block, ...extra };
    await reject(files, 'move-view', args, mutation, field);
    const duplicate = { ...files, [remote.file]: 'views { view v { } }\n' };
    await reject(duplicate, 'move-view', args, mutation, 'id');
  });

  it.each([
    { flags: [], extra: {}, field: 'block' },
    { flags: ['--file', remote.file], extra: { file: remote.file }, field: 'file' },
  ])('maps relative values and damaged destination to $field', async ({ flags, extra, field }) => {
    const args = [...id, ...address(remote), ...flags];
    const mutation = { op: 'moveView', id: 'v', block: remote, ...extra };
    for (const input of [
      { ...files, [file]: 'views { view v { link ../docs/x.md\n include * } }\n' },
      { ...files, [file]: 'views { view v { include *\n style * { icon ./x.png } } }\n' },
      { ...files, [remote.file]: files[remote.file] + 'model { ]] }\n' },
      { ...files, [remote.file]: "views {}\nviews 'Team' {\n" },
    ]) await reject(input, 'move-view', args, mutation, field);
    const unclosed = { ...files, [remote.file]: "views {}\nviews 'Team' {\n" };
    const missing = { ...remote, index: 2 };
    await reject(unclosed, 'move-view', [...id, ...address(missing), ...flags],
      { ...mutation, block: missing }, 'block.index', 'block');
    await reject(unclosed, 'move-view', [...args, '--folder', 'Other'], { ...mutation, folder: 'Other' }, 'block');
  });

  it.each([
    { imports: '', flags: [], extra: {}, field: 'block' },
    { imports: '', flags: ['--file', 'p/b.c4'], extra: { file: 'p/b.c4' }, field: 'file' },
    { imports: "import ghost from 'r'\n", flags: [], extra: {}, field: 'file' },
  ])('distinguishes missing import and changed binding on $field with $imports', async ({ imports, flags, extra, field }) => {
    const selected = { file: 'p/b.c4', index: 0 };
    const provider = 'specification { element system }\nmodel { ghost = system }\n';
    await reject({
      'p/likec4.config.json': '{"name":"p"}', 'q/likec4.config.json': '{"name":"q"}', 'r/likec4.config.json': '{"name":"r"}',
      'q/q.c4': provider, 'r/r.c4': provider,
      'p/a.c4': "import ghost from 'q'\nspecification { element system }\nviews { view v { include ghost } }\n",
      'p/b.c4': imports + 'views {\n}\n',
    }, 'move-view', [...id, ...address(selected), ...flags], { op: 'moveView', id: 'v', block: selected, ...extra }, field, field, ['--project', 'p']);
  });
});
