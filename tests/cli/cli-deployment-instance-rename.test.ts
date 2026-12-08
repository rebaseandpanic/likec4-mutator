import { expect, it } from 'vitest';
import { expectDeploymentCommandFlags, expectDeploymentDecodeError, expectDeploymentRelatedRefusal, runDeploymentCli, runDeploymentWrite } from '../helpers/deployment-cli.js';

const command = 'rename-deployment-instance';
const op = 'renameDeploymentInstance';
const model = 'specification { element service deploymentNode zone }\nmodel { service api }\n';
const files = (header: string) => ({ 'model.c4': model + `deployment { zone prod { ${header} } }\n` });

it.each(['instanceOf api', 'api = instanceOf api'])('TC-033 exposes instance rename and keeps the target of %s through both CLI paths', async header => {
  const source = files(header);
  const [root, help, standalone, batch, same] = await Promise.all([
    runDeploymentCli(['--help']), runDeploymentCli([command, '--help']),
    runDeploymentWrite(source, { command, flags: ['--id', 'prod.api', '--new-name', 'gateway', '--json'] }),
    runDeploymentWrite(source, { mutations: [{ op, id: 'prod.api', newName: 'gateway' },
      { op: 'updateDeploymentInstance', id: 'prod.gateway', title: 'Gateway' }] }),
    runDeploymentWrite(source, { command, flags: ['--id', 'prod.api', '--new-name', 'api', '--json'] }),
  ]);
  expect([root.code, help.code, standalone.code, batch.code, same.code]).toEqual([0, 0, 0, 0, 0]);
  expect(root.stdout).toMatch(/^  rename-deployment-instance\b/m);
  expectDeploymentCommandFlags(help.stdout, ['--id', '--new-name']);
  expect(JSON.parse(standalone.stdout)).toEqual({ operation: op, result: { id: 'prod.gateway', changedFiles: ['model.c4'] } });
  expect(standalone.files).toEqual(files('gateway = instanceOf api'));
  expect(batch.files).toEqual(files("gateway = instanceOf api 'Gateway'"));
  expect(JSON.parse(same.stdout)).toEqual({ operation: op, result: { id: 'prod.api', changedFiles: [] } });
  expect(same.files).toEqual(source);
});

it.each([['prod..api', 'gateway', 'id', 'id'], ['prod.api', 'x.y', 'newName', 'new-name']])(
  'TC-033 refuses malformed instance rename input %s to %s', async (id, newName, field, flag) => {
    const source = files('instanceOf api');
    const mutation = { op, id, newName };
    expectDeploymentDecodeError(mutation, field);
    const [standalone, batch] = await Promise.all([
      runDeploymentWrite(source, { command, flags: ['--id', id, '--new-name', newName] }),
      runDeploymentWrite(source, { mutations: [mutation] }),
    ]);
    expect([standalone.code, batch.code]).toEqual([1, 1]);
    expect(standalone.stderr).toContain(`--${flag}:`);
    expect(batch.stderr).toContain(`mutations[0].${field}:`);
    expect(standalone.files).toEqual(source);
    expect(batch.files).toEqual(source);
  },
);

it('TC-033 renders the unproved instance receiver location through both CLI paths', async () => {
  const id = 'missing.api';
  const text = 'extend missing { instanceOf api }';
  const file = 'app/extension.c4';
  await expectDeploymentRelatedRefusal({ 'app/model.c4': model, [file]: `deployment {\n  ${text}\n}\n` },
    { command, flags: ['--id', id, '--new-name', 'gateway'] }, { op, id, newName: 'gateway' },
    mutator => mutator.renameDeploymentInstance(id, 'gateway'), { field: 'id', file, text, construct: 'extend-block' });
});
