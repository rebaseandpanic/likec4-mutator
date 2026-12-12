/**
 * `of` and `extends` through `apply` and `update-view` (lc4m-59 US-5,
 * contract "View update"; row R047 of the lc4m-59 test matrix): batch
 * `target` and `extends`, `null` included, and the flags `--target`,
 * `--extends`, `--unset-target`, `--unset-extends` with `--id` or
 * `--view-address` write the SDK's files; refusals land on the clause
 * flags; the shared-child refusal of R044(a) prints apply's detail.
 *
 * Expected sides: the files the SDK writes for the same call, the flag
 * paths the contract names, and the literal lines of the R044(a) refusal.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { runDeploymentCli, runDeploymentWrite, sdkRefusalDetail } from '../helpers/deployment-cli.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

/** `p` plain, the edited `v`, an unnamed `view of a` (v.c4 #1). */
const FILES: Files = {
  'v.c4': `specification {
  element system
}
model {
  app = system
  a = system
}
views {
  view p {
    include *
  }
  view v of app {
    include *
  }
  view of a {
    include *
  }
}
`,
};

/** The files the SDK writes for `write` on {@link FILES}. */
function sdkFiles(write: (m: LikeC4Mutator) => unknown): Files {
  const m = LikeC4Mutator.fromFiles(FILES);
  write(m);
  return m.serialize();
}

describe('clauses in apply and update-view (R047)', SLOW, () => {
  const ADDRESS = { file: 'v.c4', occurrence: 1 };

  it.each([
    { name: '--target', flags: ['--id', 'v', '--target', 'a'], mutation: { id: 'v', target: 'a' } },
    { name: '--unset-target', flags: ['--id', 'v', '--unset-target'], mutation: { id: 'v', target: null } },
    { name: '--extends with --unset-target', flags: ['--id', 'v', '--extends', 'p', '--unset-target'], mutation: { id: 'v', extends: 'p', target: null } },
    { name: '--view-address --target', flags: ['--view-address', JSON.stringify(ADDRESS), '--target', 'app'], mutation: { id: ADDRESS, target: 'app' } },
    { name: '--view-address --extends --unset-target', flags: ['--view-address', JSON.stringify(ADDRESS), '--extends', 'p', '--unset-target'], mutation: { id: ADDRESS, extends: 'p', target: null } },
  ])('$name writes the SDK files in both transports', async ({ flags, mutation }) => {
    const { id, ...patch } = mutation;
    const expected = sdkFiles((m) => m.updateView(id, patch));
    expect(expected).not.toEqual(FILES);

    const command = await runDeploymentWrite(FILES, { command: 'update-view', flags });
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    expect(command.files).toEqual(expected);

    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'updateView', ...mutation }] });
    expect(apply.stderr).toBe('');
    expect(apply.code).toBe(0);
    expect(apply.files).toEqual(expected);
  });

  it('--unset-extends and extends: null clear a written extends', async () => {
    const files = { 'v.c4': FILES['v.c4']!.replace('  view v of app {', '  view v extends p {') };
    const command = await runDeploymentWrite(files, { command: 'update-view', flags: ['--id', 'v', '--unset-extends'] });
    expect(command.code).toBe(0);
    expect(command.files['v.c4']).toContain('  view v {\n');
    const apply = await runDeploymentWrite(files, { mutations: [{ op: 'updateView', id: 'v', extends: null }] });
    expect(apply.code).toBe(0);
    expect(apply.files).toEqual(command.files);
  });

  it.each([
    { name: 'an unresolved target', flags: ['--target', 'nope'], fields: { target: 'nope' }, field: 'target' },
    { name: 'extends while of stays', flags: ['--extends', 'p'], fields: { extends: 'p' }, field: 'extends' },
    { name: 'a self-extend', flags: ['--extends', 'v', '--unset-target'], fields: { extends: 'v', target: null }, field: 'extends' },
  ])('$name is refused on the clause flag, with nothing written', async ({ flags, fields, field }) => {
    const command = await runDeploymentWrite(FILES, { command: 'update-view', flags: ['--id', 'v', ...flags] });
    expect(command.code).toBe(1);
    expect(command.stdout).toBe('');
    expect(command.stderr.startsWith(`Error: --${field}: `), command.stderr).toBe(true);
    expect(command.files).toEqual(FILES);

    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'updateView', id: 'v', ...fields }] });
    expect(apply.code).toBe(1);
    expect(apply.stderr.startsWith(`Error: mutations[0].${field}: `), apply.stderr).toBe(true);
    expect(apply.files).toEqual(FILES);
  });

  it("R044(a) through the transports: --target and mutations[0].target print apply's detail", async () => {
    const config = (name: string) => JSON.stringify({ name, include: { paths: ['../shared'] } });
    const files = {
      'p1/likec4.config.json': config('p1'),
      'p2/likec4.config.json': config('p2'),
      'p1/a.c4': 'specification { element system }\nmodel {\n  app = system {\n    api = system\n  }\n  other = system\n}\nviews {\n  view B of app {\n    include *\n  }\n}\n',
      'p2/a.c4': 'specification { element system }\nmodel {\n  app2 = system\n}\nviews {\n  view B of app2 {\n    include *\n  }\n}\n',
      'shared/s.c4': 'views {\n  view C extends B {\n    include api\n  }\n}\n',
    };
    const detail = [
      `[interpretation-conflict] ${await sdkRefusalDetail(files, 'p1', (m) => m.updateView('B', { target: 'other' }))}`,
      '  shared/s.c4:3:13 api',
      '    [p1] other p1/a.c4:4:5',
      '    [p2] none',
      '',
    ].join('\n');
    const command = await runDeploymentWrite(files, { command: 'update-view', flags: ['--id', 'B', '--target', 'other'] }, ['--project', 'p1']);
    expect(command.code).toBe(1);
    expect(command.stderr).toBe(`Error: --target: ${detail}`);
    expect(command.files).toEqual(files);
    const apply = await runDeploymentWrite(files, { mutations: [{ op: 'updateView', id: 'B', target: 'other' }] }, ['--project', 'p1']);
    expect(apply.code).toBe(1);
    expect(apply.stderr).toBe(`Error: mutations[0].target: ${detail}`);
    expect(apply.files).toEqual(files);
  });

  it('update-view --help lists --unset-target and --unset-extends', async () => {
    const help = await runDeploymentCli(['update-view', '--help']);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain('--unset-target');
    expect(help.stdout).toContain('--unset-extends');
  });
});
