import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { buildLikeC4Model, parsedViews } from '../helpers/likec4-model.js';

const source = `specification { element service deploymentNode vm }
model {
  a = service {
    link: https://element.example 'Old'; // element
  }
  b = service
  a -> b {
    link: https://relationship.example 'Old'; // relationship
  }
}
deployment {
  prod = vm {
    link: https://node.example 'Old'; // node
    replica = instanceOf a {
      link: https://instance.example 'Old'; // instance
    }
  }
  standby = vm
  prod -> standby {
    link: https://deployment.example 'Old'; // deployment
  }
}
views {
  view selected {
    link: https://view.example 'Old'; // view
    include a, b
  }
}
`;

type Native = Awaited<ReturnType<typeof buildLikeC4Model>>;
type ReadLinks = (model: Native, files: Record<string, string>) =>
  ReadonlyArray<{ url: string; title?: string }> | null | undefined | Promise<ReadonlyArray<{ url: string; title?: string }> | null | undefined>;

const routes: Array<{
  host: string;
  indent: string;
  flags: string[];
  mutation: object;
  links: ReadLinks;
}> = [
  {
    host: 'element', indent: '    ', flags: ['update-element', '--fqn', 'a'], mutation: { op: 'updateElement', fqn: 'a' },
    links: native => native.elements.a?.links,
  },
  {
    host: 'relationship', indent: '    ', flags: ['update-relationship', '--source', 'a', '--target', 'b'],
    mutation: { op: 'updateRelationship', source: 'a', target: 'b' }, links: native => native.relations[0]?.links,
  },
  {
    host: 'node', indent: '    ', flags: ['update-deployment-node', '--id', 'prod'],
    mutation: { op: 'updateDeploymentNode', id: 'prod' }, links: native => native.deployments.getters.prod?.links,
  },
  {
    host: 'instance', indent: '      ', flags: ['update-deployment-instance', '--id', 'prod.replica'],
    mutation: { op: 'updateDeploymentInstance', id: 'prod.replica' }, links: native => native.deployments.getters['prod.replica']?.links,
  },
  {
    host: 'deployment', indent: '    ', flags: ['update-deployment-relationship', '--source', '{"id":"prod"}', '--target', '{"id":"standby"}'],
    mutation: { op: 'updateDeploymentRelationship', source: { id: 'prod' }, target: { id: 'standby' } },
    links: native => native.deployments.relations[0]?.links,
  },
  {
    host: 'view', indent: '    ', flags: ['update-view', '--id', 'selected'], mutation: { op: 'updateView', id: 'selected' },
    links: async (_, files) => (await parsedViews(files)).find(({ view }) => view.id === 'selected')?.view.links,
  },
];

async function run(args: string[]) {
  let stdout = '', stderr = '';
  const program = buildProgram({ stdout: { write: text => stdout += text }, stderr: { write: text => stderr += text } });
  return { code: await program.run(args), stdout, stderr };
}

it.each(routes)('preserves authored separators on standalone and batch $host updates', async route => {
  const root = mkdtempSync(join(tmpdir(), 'likec4-cli-links-'));
  const file = join(root, 'model.c4');
  const mutations = join(root, 'mutations.json');
  const url = 'https://' + route.host + '.example';
  const links = [{ url, label: 'New' }];
  const expected = source.replace(
    "link: " + url + " 'Old'; // " + route.host,
    "link: " + url + " 'New';\n" + route.indent + '// ' + route.host,
  );
  try {
    writeFileSync(mutations, JSON.stringify({ mutations: [{ ...route.mutation, links }] }));
    for (const args of [
      [...route.flags, '--links', JSON.stringify(links)],
      ['apply', '--mutations', mutations, '--in-place'],
    ]) {
      writeFileSync(file, source);
      const result = await run([...args, '--dir', root]);
      expect([result.code, result.stderr]).toEqual([0, '']);
      const after = readFileSync(file, 'utf8');
      expect(after).toBe(expected);
      const files = { 'model.c4': after };
      const native = await buildLikeC4Model(files);
      expect(native.errors).toEqual([]);
      expect((await route.links(native, files))?.map(({ url, title }) => [url, title]))
        .toEqual([[url, 'New']]);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it.each([routes[0]!, routes[5]!])('rejects invalid $host URLs without publishing either transport', async route => {
  const root = mkdtempSync(join(tmpdir(), 'likec4-cli-links-reject-'));
  const input = join(root, 'input');
  const output = join(root, 'output');
  const file = join(input, 'model.c4');
  const mutations = join(root, 'mutations.json');
  const links = [{ url: 'https://' + route.host + '.example' }, { url: 'invalid URL' }];
  try {
    mkdirSync(input);
    mkdirSync(output);
    writeFileSync(file, source);
    writeFileSync(join(output, 'sentinel.txt'), 'unchanged');
    writeFileSync(mutations, JSON.stringify({ mutations: [{ ...route.mutation, links }] }));
    for (const [args, field] of [
      [[...route.flags, '--links', JSON.stringify(links)], '--links[1].url'],
      [['apply', '--mutations', mutations], 'mutations[0].links[1].url'],
    ] as const) {
      const result = await run([...args, '--dir', input, '--output', output]);
      expect([result.code, result.stdout]).toEqual([1, '']);
      if (route.host === 'view') expect(result.stderr).toContain(field);
      else expect(result.stderr).not.toContain('links[1].url');
      expect(readFileSync(file, 'utf8')).toBe(source);
      expect(readdirSync(output)).toEqual(['sentinel.txt']);
      expect(readFileSync(join(output, 'sentinel.txt'), 'utf8')).toBe('unchanged');
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
