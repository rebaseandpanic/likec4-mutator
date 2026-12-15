/**
 * The generated-view read commands `list-computed-views` and
 * `get-computed-view --id` (lc4m-59 US-7, contract "Generated views";
 * row R065 of the lc4m-59 test matrix): with `--json` they print the SDK's
 * values; the text output names each id and its provenance; `--project`
 * selects the project as for the other reads; a single read that finds
 * nothing exits 1 with empty stdout; a failed native build prints
 * `Error: [generated-views-unavailable] <detail>` and exits 1; `apply`
 * refuses the read as an operation at `mutations[0].op`.
 *
 * Expected sides: the SDK's value for the same sources, and the SDK
 * rejection's `detail` (the contract names the line's form, not the detail).
 */
import { describe, expect, it } from 'vitest';
import { GeneratedViewsUnavailableError, LikeC4Workspace, type LikeC4Mutator } from '../../src/index.js';
import { runDeploymentWrite } from '../helpers/deployment-cli.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const SP = 'specification { element system }\n';
const BAD_COLOUR = 'specification {\n  color broken #1' + '0'.repeat(100) + '\n}\n';

/** Two projects: `app` with implicit views, `other` with an authored index. */
const PROJECTS: Files = {
  'app/likec4.config.json': '{"name":"app","implicitViews":true}',
  'app/m.c4': SP + 'model {\n  a = system\n  b = system { c = system }\n}\n',
  'other/likec4.config.json': '{"name":"other"}',
  'other/o.c4': SP + 'model {\n  o = system\n}\nviews {\n  view index { include * }\n}\n',
};

/** The SDK mutator of `files` bound to `project` (the workspace's selection when omitted), as the commands load it. */
async function sdk(files: Files, project?: string): Promise<LikeC4Mutator> {
  const configs = Object.fromEntries(Object.entries(files).filter(([file]) => file.endsWith('likec4.config.json')));
  const sources = Object.fromEntries(Object.entries(files).filter(([file]) => !file.endsWith('likec4.config.json')));
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs })).bind(project);
}

function read(files: Files, command: string, flags: readonly string[], project?: string) {
  return runDeploymentWrite(files, { command, flags }, project === undefined ? [] : ['--project', project]);
}

describe('generated-view read commands (R065)', SLOW, () => {
  it('--json prints the SDK values of the selected project', async () => {
    const app = await sdk(PROJECTS, 'app');
    const views = await app.listComputedViews();
    expect(views.map(view => view.id)).toEqual(['index', '__a', '__b', '__b_c']);

    const list = await read(PROJECTS, 'list-computed-views', ['--json'], 'app');
    expect([list.code, list.stderr]).toEqual([0, '']);
    expect(JSON.parse(list.stdout)).toEqual(views);
    const single = await read(PROJECTS, 'get-computed-view', ['--id', '__b_c', '--json'], 'app');
    expect([single.code, single.stderr]).toEqual([0, '']);
    expect(JSON.parse(single.stdout)).toEqual(await app.getComputedView('__b_c'));

    const other = await read(PROJECTS, 'list-computed-views', ['--json'], 'other');
    expect([other.code, other.stderr]).toEqual([0, '']);
    expect(JSON.parse(other.stdout)).toEqual(await (await sdk(PROJECTS, 'other')).listComputedViews());
    expect(JSON.parse(other.stdout)).toEqual([]);
  });

  it('the text output names each id and its provenance', async () => {
    const list = await read(PROJECTS, 'list-computed-views', [], 'app');
    expect([list.code, list.stderr]).toEqual([0, '']);
    const lines = list.stdout.trimEnd().split('\n');
    expect(lines).toHaveLength(4);
    for (const [line, id, provenance] of [
      [lines[0], 'index', 'generated-index'], [lines[1], '__a', 'implicit a'], [lines[2], '__b', 'implicit b'], [lines[3], '__b_c', 'implicit b.c'],
    ] as const) {
      expect(line!.startsWith(`${id}  `), line).toBe(true);
      expect(line).toContain(`(${provenance})`);
    }
    const single = await read(PROJECTS, 'get-computed-view', ['--id', '__b_c'], 'app');
    expect([single.code, single.stderr]).toEqual([0, '']);
    expect(single.stdout).toMatch(/^ID:\s+__b_c$/m);
    expect(single.stdout).toMatch(/^Provenance:\s+implicit b\.c$/m);
  });

  it('a single read that finds nothing exits 1 with empty stdout', async () => {
    for (const id of ['nope', 'index']) {
      const result = await read(PROJECTS, 'get-computed-view', ['--id', id], 'other');
      expect([result.code, result.stdout]).toEqual([1, '']);
      expect(result.stderr).not.toBe('');
    }
  });

  const COLOUR: Files = { 'a.c4': SP + 'model {\n  app = system\n}\n' + BAD_COLOUR };
  const PROVIDER = SP + "model {\n  app = system\n  lib = system\n}\nmodel {\n  extend app {\n    metadata {\n      toString 'x'\n    }\n  }\n}\n";
  const JOIN: Files = {
    'provider/likec4.config.json': '{"name":"provider"}',
    'provider/a.c4': PROVIDER,
    'consumer/likec4.config.json': '{"name":"consumer"}',
    'consumer/b.c4': "import app from 'provider'\n" + SP + 'model {\n  svc = system\n  svc -> app\n}\n',
  };

  const MATERIALIZE: Files = {
    'provider/likec4.config.json': '{"name":"provider"}',
    'provider/a.c4': SP + 'model {\n  remote = unknownKind\n}\n',
    'consumer/likec4.config.json': '{"name":"consumer","implicitViews":true}',
    'consumer/b.c4': "import remote from 'provider'\n" + SP + 'model {\n  local = system\n  local -> remote\n}\n',
  };

  it.each([
    { name: 'the invalid custom colour', files: COLOUR, project: undefined },
    { name: 'the import join', files: JOIN, project: 'consumer' },
    { name: 'the model parseModel materializes from the joined data', files: MATERIALIZE, project: 'consumer' },
  ])('$name: both commands print the generated-views-unavailable line and exit 1', async ({ files, project }) => {
    const mutator = await sdk(files, project);
    const error = await mutator.listComputedViews().then(() => undefined, (rejection: unknown) => rejection);
    expect(error).toBeInstanceOf(GeneratedViewsUnavailableError);
    const { detail } = error as GeneratedViewsUnavailableError;
    for (const [command, flags] of [['list-computed-views', []], ['get-computed-view', ['--id', 'index']]] as const) {
      const result = await read(files, command, flags, project);
      expect([result.code, result.stdout, result.stderr]).toEqual([1, '', `Error: [generated-views-unavailable] ${detail}\n`]);
      expect(result.files).toEqual(files);
    }
  });

  it('apply refuses the read at mutations[0].op', async () => {
    const files = { 'a.c4': SP + 'model {\n  app = system\n}\n' };
    const result = await runDeploymentWrite(files, { mutations: [{ op: 'listComputedViews' }] });
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr.startsWith('Error: mutations[0].op'), result.stderr).toBe(true);
    expect(result.files).toEqual(files);
  });
});

// lc4m-15.76 (US-3, SC-004): the reads of the consumer `app` with an affected deployment relationship through an
// instance refuse; the provider in the same directory reads; the same missing id is absent there.
describe('lc4m-15.76: read commands beside an affected relationship through an instance (SC-004)', SLOW, () => {
  const DZ = 'specification {\n  element system\n  deploymentNode zone\n}\n';
  const FILES: Files = {
    'provider/likec4.config.json': '{"name":"provider"}',
    'provider/p.c4': DZ + 'model {\n  remote = system {\n    leaf = system\n    mid = system {\n      leaf = system\n    }\n  }\n}\n',
    'app/likec4.config.json': '{"name":"app"}',
    'app/m.c4': "import remote from 'provider'\n" + DZ + 'model {\n  local = system\n}\n'
      + 'deployment {\n  prod = zone {\n    replica = instanceOf remote\n    deep = instanceOf remote.mid\n  }\n  origin = zone\n  origin -> prod.replica.leaf\n}\n',
  };

  it('app: list, index and nope print the unavailable line with the SDK detail', async () => {
    const error = await (await sdk(FILES, 'app')).listComputedViews().then(() => undefined, (rejection: unknown) => rejection);
    expect(error).toBeInstanceOf(GeneratedViewsUnavailableError);
    const { detail } = error as GeneratedViewsUnavailableError;
    for (const [command, flags] of [['list-computed-views', []], ['get-computed-view', ['--id', 'index']], ['get-computed-view', ['--id', 'nope']]] as const) {
      const result = await read(FILES, command, flags, 'app');
      expect([result.code, result.stdout, result.stderr]).toEqual([1, '', `Error: [generated-views-unavailable] ${detail}\n`]);
      expect(result.files).toEqual(FILES);
    }
  });

  it('provider: list and index print the SDK values, nope is absent without the unavailable reason', async () => {
    const provider = await sdk(FILES, 'provider');
    const list = await read(FILES, 'list-computed-views', ['--json'], 'provider');
    expect([list.code, list.stderr]).toEqual([0, '']);
    expect(JSON.parse(list.stdout)).toEqual(await provider.listComputedViews());
    const index = await read(FILES, 'get-computed-view', ['--id', 'index', '--json'], 'provider');
    expect([index.code, index.stderr]).toEqual([0, '']);
    const value = await provider.getComputedView('index');
    expect(value).not.toBeNull();
    expect(JSON.parse(index.stdout)).toEqual(value);
    const nope = await read(FILES, 'get-computed-view', ['--id', 'nope'], 'provider');
    expect([nope.code, nope.stdout]).toEqual([1, '']);
    expect(nope.stderr).not.toContain('[generated-views-unavailable]');
    for (const result of [list, index, nope]) expect(result.files).toEqual(FILES);
  });
});
