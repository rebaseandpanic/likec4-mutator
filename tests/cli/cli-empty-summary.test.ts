import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { LikeC4Mutator, type TextInput } from '../../src/index.js';
import { buildProgram } from '../../src/cli/program.js';

const fixture = 'specification { element service { summary \'Element default\' } deploymentNode vm { summary \'Node default\' } }\n'
  + "model { target = service { summary 'Target summary' } }\n"
  + 'deployment { prod = vm }\n';

const routes = [
  {
    flags: ['add-element', '--id', 'fresh', '--kind', 'service'],
    mutation: { op: 'addElement', id: 'fresh', kind: 'service' },
    read: (model: LikeC4Mutator) => model.getElement('fresh'), inherited: 'Element default',
  },
  {
    flags: ['add-deployment-node', '--name', 'fresh', '--kind', 'vm'],
    mutation: { op: 'addDeploymentNode', name: 'fresh', kind: 'vm' },
    read: (model: LikeC4Mutator) => model.getDeploymentNode('fresh'), inherited: 'Node default',
  },
  {
    flags: ['add-deployment-instance', '--node', 'prod', '--element', 'target', '--name', 'fresh'],
    mutation: { op: 'addDeploymentInstance', node: 'prod', element: 'target', name: 'fresh' },
    read: (model: LikeC4Mutator) => model.getDeploymentInstance('prod.fresh'), inherited: 'Target summary',
  },
  {
    flags: ['add-deployment-instance', '--node', 'prod', '--element', 'target'],
    mutation: { op: 'addDeploymentInstance', node: 'prod', element: 'target' },
    read: (model: LikeC4Mutator) => model.getDeploymentInstance('prod.target'), inherited: 'Target summary',
  },
];

const values: Array<{ name: string; flags: string[]; summary: TextInput | undefined; authored: string | undefined }> = [
  { name: 'omitted', flags: [], summary: undefined, authored: undefined },
  { name: 'empty plain', flags: ['--summary', ''], summary: '', authored: '' },
  { name: 'empty tagged', flags: ['--summary-text', '{"txt":""}'], summary: { txt: '' }, authored: '' },
  { name: 'nonempty', flags: ['--summary', 'New summary'], summary: 'New summary', authored: 'New summary' },
];

it.each(values)('creates all declaration types through both CLI transports with a $name summary', { timeout: 60_000 }, async value => {
  const root = mkdtempSync(join(tmpdir(), 'likec4-create-summary-'));
  const source = join(root, 'model.c4');
  const batch = join(root, 'batch.json');
  const run = async (args: string[]) => {
    let stderr = '';
    const program = buildProgram({ stdout: { write: () => {} }, stderr: { write: s => { stderr += s; } } });
    const code = await program.run(args);
    expect([code, stderr]).toEqual([0, '']);
  };
  try {
    for (const route of routes) {
      for (const transport of ['standalone', 'batch']) {
        writeFileSync(source, fixture);
        if (transport === 'standalone') {
          await run([...route.flags, '--dir', root, ...value.flags]);
        } else {
          writeFileSync(batch, JSON.stringify({ mutations: [{ ...route.mutation, summary: value.summary }] }));
          await run(['apply', '--dir', root, '--mutations', batch, '--in-place']);
        }
        const written = readFileSync(source, 'utf8');
        if (value.authored === undefined) {
          expect(written.match(/summary '/g)).toHaveLength(3);
        } else {
          expect(written).toContain("summary '" + value.authored + "'");
        }
        const mutator = LikeC4Mutator.fromFiles({ 'model.c4': written });
        expect(route.read(mutator)?.summary).toBe(value.authored ?? route.inherited);
      }
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
