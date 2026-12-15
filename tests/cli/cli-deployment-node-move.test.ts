import { expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace, type MoveDeploymentNodeTarget } from '../../src/index.js';
import { parseMutationsFile } from '../../src/mutations-file.js';
import { expectDeploymentCommandFlags, expectDeploymentDecodeError, runDeploymentCli, runDeploymentWrite } from '../helpers/deployment-cli.js';

const command = 'move-deployment-node';
const op = 'moveDeploymentNode';
const spec = 'specification { deploymentNode zone }\n';
const files = {
  'owner.c4': spec + 'deployment { zone root { zone worker } zone dest }\n',
  'ext.c4': 'deployment { extend dest { zone one } extend dest { zone two } }\n',
  'bare.c4': '// available root\n',
  'broken.c4': 'deployment { extend dest☃ { zone unreadable } }\n',
};

it.each([
  [{ parent: 'dest', file: 'bare.c4', extend: { file: 'ext.c4', occurrence: 0 } }, ['--parent', 'dest', '--file', 'bare.c4', '--extend', '{"file":"ext.c4","occurrence":0}'], 'file', true],
  [{ parent: null, extend: { file: 'ext.c4' } }, ['--unset-parent', '--extend', '{"file":"ext.c4"}'], 'extend', true],
  [{}, [], 'parent', true],
  [{ parent: 'dest..bad' }, ['--parent', 'dest..bad'], 'parent', true],
  [{ parent: 'dest', extend: { file: 'ext.c4', unknown: true } }, ['--parent', 'dest', '--extend', '{"file":"ext.c4","unknown":true}'], 'extend.unknown', true],
  [{ parent: 'dest', extend: { file: 'absent.c4' } }, ['--parent', 'dest', '--extend', '{"file":"absent.c4"}'], 'extend.file', false],
  [{ parent: 'dest', extend: { file: 'broken.c4' } }, ['--parent', 'dest', '--extend', '{"file":"broken.c4"}'], 'extend.file', false],
  [{ parent: 'dest', extend: { file: 'bare.c4' } }, ['--parent', 'dest', '--extend', '{"file":"bare.c4"}'], 'parent', false],
  [{ parent: 'dest', extend: { file: 'ext.c4' } }, ['--parent', 'dest', '--extend', '{"file":"ext.c4"}'], 'extend.occurrence', false],
  [{ parent: 'dest', extend: { file: 'ext.c4', occurrence: 0 } }, ['--parent', 'dest', '--extend', '{"file":"ext.c4","occurrence":0}'], 'extend.occurrence', true],
  [{ parent: 'dest' }, ['--parent', 'dest'], 'id', true, 'root..worker'],
] as const)('TC-027 validates %j with flags %j at %s', async (target, flags, field, rejectsAtDecode, id = 'root.worker') => {
  const mutation = { op, id, ...target };
  if (rejectsAtDecode) expectDeploymentDecodeError(mutation, field);
  else expect(parseMutationsFile({ mutations: [mutation] }).mutations).toEqual([mutation]);
  const sdk = LikeC4Mutator.fromFiles(files);
  expect(() => sdk.moveDeploymentNode(id, target as MoveDeploymentNodeTarget)).toThrow(expect.objectContaining({ field }));
  expect(sdk.serialize()).toEqual(files);
  const [standalone, batch] = await Promise.all([
    runDeploymentWrite(files, { command, flags: ['--id', id, ...flags] }),
    runDeploymentWrite(files, { mutations: [mutation] }),
  ]);
  expect([standalone.code, batch.code]).toEqual([1, 1]);
  expect(standalone.stderr).toContain(`--${field}`);
  expect(batch.stderr).toContain(`mutations[0].${field}:`);
  expect(standalone.files).toEqual(files);
  expect(batch.files).toEqual(files);
});

it('TC-027 rejects a non-string root destination file during decode', () => {
  expectDeploymentDecodeError({ op, id: 'root.worker', parent: null, file: 42 }, 'file');
});

it.each([
  [{ parent: 'dest' }, ['--parent', 'dest'], 'parent'],
  [{ parent: null, file: 'app/other.c4' }, ['--unset-parent', '--file', 'app/other.c4'], 'file'],
] as const)('TC-028 renders the related authored relationship for ordinary %s refusals', async (target, flags, field) => {
  const label = '-> missing';
  const source = spec + `deployment {\n  zone origin { zone worker { ${label} } }\n  zone dest\n}\n`;
  const config = 'app/likec4.config.json';
  const file = 'app/nodes.c4';
  const projectFiles = { [file]: source, 'app/other.c4': '// destination\n' };
  const cliFiles = { ...projectFiles, [config]: '{"name":"app"}' };
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: projectFiles, configs: { [config]: cliFiles[config] } })).bind('app');
  const offset = source.indexOf(label);
  const [line, column] = [3, offset - source.lastIndexOf('\n', offset)];
  let error: unknown;
  try { m.moveDeploymentNode('origin.worker', target); } catch (caught) { error = caught; }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({ field, related: [{ project: 'app', file, line, column,
    range: { offset, end: offset + label.length, line: line - 1, column: column - 1 }, construct: 'relationship' }] });
  expect(m.serialize()).toEqual(projectFiles);
  const [standalone, batch] = await Promise.all([
    runDeploymentWrite(cliFiles, { command, flags: ['--id', 'origin.worker', ...flags] }, ['--project', 'app']),
    runDeploymentWrite(cliFiles, { mutations: [{ op, id: 'origin.worker', ...target }] }, ['--project', 'app']),
  ]);
  expect([standalone.code, batch.code]).toEqual([1, 1]);
  expect(standalone.stderr).toContain(`--${field}:`);
  expect(batch.stderr).toContain(`mutations[0].${field}:`);
  for (const result of [standalone, batch]) {
    expect(result.stderr).toContain(`[app] ${file}:${line}:${column}`);
    expect(result.files).toEqual(cliFiles);
  }
});

it('TC-029 registers root and extension moves and addresses the result in sequential apply', async () => {
  const { 'broken.c4': _broken, ...valid } = files;
  const [root, help, standalone, batch, toExtension, separate] = await Promise.all([
    runDeploymentCli(['--help']), runDeploymentCli([command, '--help']),
    runDeploymentWrite(valid, { command, flags: ['--id', 'root.worker', '--unset-parent', '--file', 'bare.c4', '--json'] }),
    runDeploymentWrite(valid, { mutations: [{ op, id: 'root.worker', parent: null, file: 'bare.c4' },
      { op: 'updateDeploymentNode', id: 'worker', title: 'New root' }] }),
    runDeploymentWrite(valid, { mutations: [{ op, id: 'root.worker', parent: 'dest', extend: { file: 'ext.c4', occurrence: 2 } }] }),
    runDeploymentWrite(valid, { command, flags: ['--id', 'root.worker', '--parent', 'root'], output: 'new' }),
  ]);
  expect([root.code, help.code, standalone.code, batch.code, toExtension.code, separate.code]).toEqual([0, 0, 0, 0, 0, 0]);
  expect(root.stdout).toMatch(/^  move-deployment-node\b/m);
  expectDeploymentCommandFlags(help.stdout, ['--id', '--parent', '--unset-parent', '--file', '--extend', '--block']);
  expect(JSON.parse(standalone.stdout)).toEqual({ operation: op, result: { id: 'worker', changedFiles: ['bare.c4', 'owner.c4'] } });
  expect(batch.files['bare.c4']).toContain("zone worker 'New root'");
  expect(toExtension.files['ext.c4']).toMatch(/zone two[\s\S]+zone worker/);
  expect(separate.files).toEqual(valid);
  expect(separate.output).toEqual(valid);
});

it.each([undefined, 'existing', 'new'] as const)('TC-029 rolls back a move when a later batch mutation uses the stale id with output %s', async output => {
  const { 'broken.c4': _broken, ...valid } = files;
  const result = await runDeploymentWrite(valid, { output, mutations: [
    { op, id: 'root.worker', parent: 'dest' },
    { op: 'updateDeploymentNode', id: 'root.worker', kind: 'zone' },
  ] });
  expect(result.code).toBe(1);
  expect(result.stderr).toContain('mutations[1].id:');
  expect(result.files).toEqual(valid);
  expect(result.output).toEqual(output === 'existing' ? { 'sentinel.txt': 'keep' } : undefined);
});
