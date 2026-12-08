import { expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/index.js';
import { runDeploymentWrite } from '../helpers/deployment-cli.js';

const files = { 'm.c4': `specification {
  element service { style { color green } }
  deploymentNode zone { style { color green } }
  relationship calls { line solid; head diamond }
}
model {
  service a { style { color blue; } }
  service b
  a -[calls]-> b { style { line solid; head vee; color: red; } }
}
deployment {
  zone west {
    style { color blue; }
    instanceOf b { style { color blue; } }
  }
  zone east
  west -[calls]-> east { style { line solid; head vee; color: red; } }
}
` };

const elementStyle = { color: null, multiple: false, opacity: '0%', icon: 'none' };
const relationStyle = { line: 'dashed', head: null };
const deploymentEndpoints = { source: { id: 'west' }, target: { id: 'east' } };
const cases = [
  { op: 'updateElement', command: 'update-element', selector: { fqn: 'a' }, flags: ['--fqn', 'a'], style: elementStyle,
    read: (m: LikeC4Mutator) => m.getElement('a')?.style, authored: 'service a', removed: 'color blue;' },
  { op: 'updateDeploymentNode', command: 'update-deployment-node', selector: { id: 'west' }, flags: ['--id', 'west'], style: elementStyle,
    read: (m: LikeC4Mutator) => m.getDeploymentNode('west')?.style, authored: 'zone west', removed: 'color blue;' },
  { op: 'updateDeploymentInstance', command: 'update-deployment-instance', selector: { id: 'west.b' }, flags: ['--id', 'west.b'], style: elementStyle,
    read: (m: LikeC4Mutator) => m.getDeploymentInstance('west.b')?.style, authored: 'instanceOf b', removed: 'color blue;' },
  { op: 'updateRelationship', command: 'update-relationship', selector: { source: 'a', target: 'b' }, flags: ['--source', 'a', '--target', 'b'], style: relationStyle,
    read: (m: LikeC4Mutator) => m.getRelationships()[0]?.style, authored: 'a -[calls]-> b', removed: 'head vee;' },
  { op: 'updateDeploymentRelationship', command: 'update-deployment-relationship', selector: deploymentEndpoints,
    flags: ['--source', JSON.stringify(deploymentEndpoints.source), '--target', JSON.stringify(deploymentEndpoints.target)], style: relationStyle,
    read: (m: LikeC4Mutator) => m.listDeploymentRelationships()[0]?.style, authored: 'west -[calls]-> east', removed: 'head vee;' },
];

it.each(cases)('TC-050 clears authored style through apply and $command', async test => {
  const standalone = await runDeploymentWrite(files, { command: test.command, flags: [...test.flags, '--style', JSON.stringify(test.style)] });
  const batch = await runDeploymentWrite(files, { mutations: [{ op: test.op, ...test.selector, style: test.style }], output: 'new' });
  expect([standalone.code, batch.code], standalone.stderr + batch.stderr).toEqual([0, 0]);
  expect(batch.files).toEqual(files);
  for (const written of [standalone.files, batch.output!]) {
    const region = written['m.c4']!.split(test.authored)[1]!.split('}')[0]!;
    expect(region).not.toContain(test.removed);
    const mutator = LikeC4Mutator.fromFiles(written);
    if (test.style === relationStyle) {
      expect(region).toContain('line dashed;');
      expect(region).toContain('color: red;');
      expect(test.read(mutator)).toMatchObject({ line: 'dashed', color: 'red', head: 'diamond' });
    } else {
      for (const field of ['multiple false', 'opacity 0%', 'icon none']) expect(region).toContain(field);
      expect(test.read(mutator)).toMatchObject({ color: 'green', multiple: false, opacity: '0%', icon: 'none' });
    }
  }
  expect(batch.output).toEqual(standalone.files);
});

it.each([
  [null, 'style', cases[0]!],
  [{ shape: null }, 'style.shape', cases[4]!],
  [{ opacity: 0 }, 'style.opacity', cases[2]!],
] as const)('TC-050 rejects %j on %s without changing input or explicit output', async (style, field, test) => {
  const standalone = await runDeploymentWrite(files, { command: test.command, flags: [...test.flags, '--style', JSON.stringify(style)] });
  const batch = await runDeploymentWrite(files, { mutations: [{ op: test.op, ...test.selector, style }], output: 'existing' });
  expect([standalone.code, batch.code]).toEqual([1, 1]);
  expect(standalone.stderr).toContain(`--${field}`);
  expect(batch.stderr).toContain(`mutations[0].${field}:`);
  expect(standalone.files).toEqual(files);
  expect(batch.files).toEqual(files);
  expect(batch.output).toEqual({ 'sentinel.txt': 'keep' });
});
