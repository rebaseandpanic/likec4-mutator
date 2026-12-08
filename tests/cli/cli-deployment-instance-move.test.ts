import { expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Workspace } from '../../src/index.js';
import { parseMutationsFile } from '../../src/mutations-file.js';
import { expectDeploymentCommandFlags, expectDeploymentDecodeError, runDeploymentCli, runDeploymentWrite } from '../helpers/deployment-cli.js';

const command = 'move-deployment-instance';
const op = 'moveDeploymentInstance';
const files = {
  'model.c4': 'specification { element service deploymentNode zone }\nmodel { api = service }\ndeployment { zone origin { instanceOf api } zone dest }\n',
  'ext.c4': 'deployment { extend dest { zone first } extend dest { zone second } }\n',
};
const extend = { file: 'ext.c4', occurrence: 2 };

it('TC-039 registers instance move, selects the extension and exports an exact-body no-op', async () => {
  const opts = ['--parent', 'dest', '--extend', JSON.stringify(extend)];
  const [root, help, standalone, batch] = await Promise.all([
    runDeploymentCli(['--help']), runDeploymentCli([command, '--help']),
    runDeploymentWrite(files, { command, flags: ['--id', 'origin.api', ...opts, '--json'] }),
    runDeploymentWrite(files, { mutations: [{ op, id: 'origin.api', parent: 'dest', extend }] }),
  ]);
  expect([root.code, help.code, standalone.code, batch.code]).toEqual([0, 0, 0, 0]);
  expect(root.stdout).toMatch(/^  move-deployment-instance\b/m);
  expectDeploymentCommandFlags(help.stdout, ['--id', '--parent', '--extend']);
  expect(JSON.parse(standalone.stdout)).toEqual({ operation: op, result: { id: 'dest.api', changedFiles: ['ext.c4', 'model.c4'] } });
  expect(batch.files).toEqual(standalone.files);
  expect(standalone.files['ext.c4']).toMatch(/zone second[\s\S]*instanceOf api/);
  const same = await runDeploymentWrite(standalone.files, { command, flags: ['--id', 'dest.api', ...opts, '--json'], output: 'new' });
  expect(same.code).toBe(0);
  expect(JSON.parse(same.stdout)).toEqual({ operation: op, result: { id: 'dest.api', changedFiles: [] } });
  expect(same.output).toEqual(standalone.files);
  expect(same.files).toEqual(standalone.files);
});

it.each([
  [null, { file: 'ext.c4', occurrence: 0 }, [], 'parent', true],
  ['dest..bad', { file: 'ext.c4' }, ['--parent', 'dest..bad'], 'parent', true],
  ['dest', { file: 'ext.c4', occurrence: 0 }, ['--parent', 'dest'], 'extend.occurrence', true],
  ['dest', { file: 'missing.c4' }, ['--parent', 'dest'], 'extend.file', false],
  ['dest', { file: 'ext.c4' }, ['--parent', 'dest'], 'extend.occurrence', false],
  ['dest', extend, ['--parent', 'dest'], 'id', true, 'origin..api'],
] as const)('TC-039 checks parent %j and extension selector %j in both CLI paths', async (parent, address, flags, field, rejectsAtDecode, id = 'origin.api') => {
  const mutation = { op, id, parent, extend: address };
  if (rejectsAtDecode) expectDeploymentDecodeError(mutation, field);
  else expect(parseMutationsFile({ mutations: [mutation] }).mutations).toEqual([mutation]);
  const [standalone, batch] = await Promise.all([
    runDeploymentWrite(files, { command, flags: ['--id', id, ...flags, '--extend', JSON.stringify(address)] }),
    runDeploymentWrite(files, { mutations: [mutation] }),
  ]);
  expect([standalone.code, batch.code]).toEqual([1, 1]);
  expect(standalone.stderr).toContain(`--${field}`);
  expect(batch.stderr).toContain(`mutations[0].${field}:`);
  expect(standalone.files).toEqual(files);
  expect(batch.files).toEqual(files);
});

it('TC-039 renders the related location of an ordinary relationship refusal in SDK and both CLI paths', async () => {
  const file = 'app/owner.c4';
  const label = '-> missing';
  const source = files['model.c4'].replace('instanceOf api', `instanceOf api { ${label} }`);
  const config = 'app/likec4.config.json';
  const configText = '{"name":"app"}';
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: { [file]: source }, configs: { [config]: configText } })).bind('app');
  const offset = source.indexOf(label);
  const line = 3;
  const column = offset - source.lastIndexOf('\n', offset);
  let error: unknown;
  try { m.moveDeploymentInstance('origin.api', { parent: 'dest' }); } catch (caught) { error = caught; }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({ field: 'parent', related: [{ project: 'app', file, line, column, construct: 'relationship',
    range: { offset, end: offset + label.length, line: line - 1, column: column - 1 } }] });
  expect(m.serialize()).toEqual({ [file]: source });
  const inputs = { [file]: source, [config]: configText };
  const [standalone, batch] = await Promise.all([
    runDeploymentWrite(inputs, { command, flags: ['--id', 'origin.api', '--parent', 'dest'] }, ['--project', 'app']),
    runDeploymentWrite(inputs, { mutations: [{ op, id: 'origin.api', parent: 'dest' }] }, ['--project', 'app']),
  ]);
  expect([standalone.code, batch.code]).toEqual([1, 1]);
  expect(standalone.stderr).toContain('--parent:');
  expect(batch.stderr).toContain('mutations[0].parent:');
  for (const result of [standalone, batch]) {
    expect(result.stderr).toContain(`[app] ${file}:${line}:${column}`);
    expect(result.files).toEqual(inputs);
  }
});

it('TC-039 publishes a sequential update by the new id and rolls back a later stale id', async () => {
  const move = { op, id: 'origin.api', parent: 'dest', extend };
  const renamed = { op: 'updateDeploymentInstance', id: 'dest.api', title: 'New title' };
  const success = await runDeploymentWrite(files, { mutations: [move, renamed] });
  expect(success.code).toBe(0);
  expect(success.files['ext.c4']).toContain("instanceOf api 'New title'");
  for (const output of [undefined, 'existing', 'new'] as const) {
    const refusal = await runDeploymentWrite(files, { output, mutations: [move, { ...renamed, id: 'origin.api' }] });
    expect(refusal.code).toBe(1);
    expect(refusal.stderr).toContain('mutations[1].id:');
    expect(refusal.files).toEqual(files);
    expect(refusal.output).toEqual(output === 'existing' ? { 'sentinel.txt': 'keep' } : undefined);
  }
});
