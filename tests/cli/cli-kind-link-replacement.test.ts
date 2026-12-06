import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { buildLikeC4Model } from '../helpers/likec4-model.js';

it.each([
  { type: 'element', consumer: 'model { a = selected }\n' },
  { type: 'deploymentNode', consumer: 'deployment { prod = selected }\n' },
  { type: 'relationship', consumer: 'model { a = ordinary b = ordinary a -[selected]-> b }\n' },
] as const)('standalone and batch preserve separators of the selected $type kind', async ({ type, consumer }) => {
  const root = mkdtempSync(join(tmpdir(), 'likec4-cli-kind-links-'));
  const file = join(root, 'model.c4');
  const mutations = join(root, 'mutations.json');
  const url = 'https://kind.example';
  const links = [{ url, label: 'New' }];
  const head = 'specification {\n  element ordinary\n  ' + type + ' selected {\n';
  const tail = '  }\n}\n' + consumer;
  const source = head + "    link: https://kind.example 'Old'; // keep\n    technology 'Retained'\n" + tail;
  const expected = head + "    // keep\n    technology 'Retained'\n    link: https://kind.example 'New';\n" + tail;
  try {
    writeFileSync(mutations, JSON.stringify({ mutations: [{ op: 'updateKind', type, name: 'selected', links }] }));
    for (const args of [
      ['update-kind', '--type', type, '--name', 'selected', '--links', JSON.stringify(links)],
      ['apply', '--mutations', mutations, '--in-place'],
    ]) {
      writeFileSync(file, source);
      let stderr = '';
      const cli = buildProgram({ stdout: { write: () => {} }, stderr: { write: text => { stderr += text; } } });
      const code = await cli.run([...args, '--dir', root]);
      expect([code, stderr]).toEqual([0, '']);
      const actual = readFileSync(file, 'utf8');
      expect(actual).toBe(expected);
      const native = await buildLikeC4Model({ 'model.c4': actual });
      expect(native.errors).toEqual([]);
      const affected = type === 'element' ? native.elements.a
        : type === 'relationship' ? native.relations[0] : native.deployments.elements.prod;
      expect(affected?.technology).toBe('Retained');
      expect(affected?.links?.map(({ url, title }) => [url, title])).toEqual([[url, 'New']]);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
