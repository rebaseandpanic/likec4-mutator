import { expect, it } from 'vitest';
import { runDeploymentCli, runDeploymentWrite } from '../helpers/deployment-cli.js';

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
  expect(help.stdout).toMatch(/--id <[^>]+>/);
  expect(help.stdout).toMatch(/--new-name <[^>]+>/);
  expect(help.stdout).not.toContain('--fqn');
  expect(JSON.parse(standalone.stdout)).toEqual({ operation: 'renameDeploymentNode', result: { id: 'west', changedFiles: ['owner.c4', 'receiver.c4'] } });
  expect(standalone.files).toEqual({
    'owner.c4': 'specification { deploymentNode zone }\ndeployment { zone west }\n',
    'receiver.c4': 'deployment { extend west { zone leaf } }\n',
  });
  expect(batch.files).toEqual({ ...standalone.files, 'receiver.c4': "deployment { extend west { zone leaf 'Leaf' } }\n" });
});

it('TC-015 rejects a malformed deployment node name at the standalone flag and apply field', async () => {
  const [standalone, batch] = await Promise.all([
    runDeploymentWrite(files, { command, flags: ['--id', 'east', '--new-name', 'a.b'] }),
    runDeploymentWrite(files, { mutations: [{ op: 'renameDeploymentNode', id: 'east', newName: 'a.b' }] }),
  ]);
  expect([standalone.code, batch.code]).toEqual([1, 1]);
  expect(standalone.stderr).toContain('--new-name:');
  expect(batch.stderr).toContain('mutations[0].newName:');
  expect(standalone.files).toEqual(files);
  expect(batch.files).toEqual(files);
});
