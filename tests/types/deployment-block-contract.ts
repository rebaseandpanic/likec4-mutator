import type { MoveDeploymentInstanceTarget, MoveDeploymentNodeTarget } from '../../src/index.js';

const block = { file: 'ops.c4', index: 0 };
const root: MoveDeploymentNodeTarget = { parent: null, block };
// @ts-expect-error A deployed instance always has a node parent.
const instance: MoveDeploymentInstanceTarget = { parent: 'prod', block };
void [root, instance];
