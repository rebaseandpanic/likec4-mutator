import { expect, it } from 'vitest';
import { expectDeploymentCommandFlags, expectDeploymentDecodeError, expectDeploymentRelatedRefusal, runDeploymentCli, runDeploymentWrite } from '../helpers/deployment-cli.js';

const command = 'rename-deployment-node';
const files = {
  'owner.c4': 'specification { deploymentNode zone }\ndeployment { zone east }\n',
  'receiver.c4': 'deployment { extend east { zone leaf } }\n',
};

it('TC-015 registers node rename, rewrites the strict receiver and addresses the new id in apply', async () => {
  const [root, help, standalone, batch] = await Promise.all([
    runDeploymentCli(['--help']), runDeploymentCli([command, '--help']),
    runDeploymentWrite(files, { command, flags: ['--json', '--id', 'east', '--new-name', 'west'] }),
    runDeploymentWrite(files, { mutations: [
      { op: 'renameDeploymentNode', id: 'east', newName: 'west' },
      { op: 'updateDeploymentNode', id: 'west.leaf', title: 'Leaf' },
    ] }),
  ]);
  expect([root.code, help.code, standalone.code, batch.code]).toEqual([0, 0, 0, 0]);
  expect(root.stdout).toMatch(/^  rename-deployment-node\b/m);
  expectDeploymentCommandFlags(help.stdout, ['--id', '--new-name']);
  expect(JSON.parse(standalone.stdout)).toEqual({ operation: 'renameDeploymentNode', result: { id: 'west', changedFiles: ['owner.c4', 'receiver.c4'] } });
  expect(standalone.files).toEqual({
    'owner.c4': 'specification { deploymentNode zone }\ndeployment { zone west }\n',
    'receiver.c4': 'deployment { extend west { zone leaf } }\n',
  });
  expect(batch.files).toEqual({ ...standalone.files, 'receiver.c4': "deployment { extend west { zone leaf 'Leaf' } }\n" });
});

it.each([
  ['east', 'a.b', 'newName', 'new-name'],
  ['east..leaf', 'west', 'id', 'id'],
])('TC-015 rejects malformed node rename %s to %s during decode and through both CLI paths', async (id, newName, field, flag) => {
  const mutation = { op: 'renameDeploymentNode', id, newName };
  expectDeploymentDecodeError(mutation, field);
  const [standalone, batch] = await Promise.all([
    runDeploymentWrite(files, { command, flags: ['--id', id, '--new-name', newName] }),
    runDeploymentWrite(files, { mutations: [mutation] }),
  ]);
  expect([standalone.code, batch.code]).toEqual([1, 1]);
  expect(standalone.stderr).toContain(`--${flag}:`);
  expect(batch.stderr).toContain(`mutations[0].${field}:`);
  expect(standalone.files).toEqual(files);
  expect(batch.files).toEqual(files);
});

it('TC-015 renders the unproved node receiver location through both CLI paths', async () => {
  const id = 'missing.east';
  const text = 'extend missing { zone east }';
  const file = 'app/extension.c4';
  await expectDeploymentRelatedRefusal({ 'app/owner.c4': files['owner.c4'], [file]: `deployment {\n  ${text}\n}\n` },
    { command, flags: ['--id', id, '--new-name', 'west'] }, { op: 'renameDeploymentNode', id, newName: 'west' },
    mutator => mutator.renameDeploymentNode(id, 'west'), { field: 'id', file, text, construct: 'extend-block' });
});
