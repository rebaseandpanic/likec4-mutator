/**
 * `renameView` through `apply` and the `rename-view` command (lc4m-59
 * contract "Rename", US-1; rows R026 and R027 of the lc4m-59 test matrix):
 * both transports write the SDK's files and print its result; the
 * `interpretation-conflict` refusal with its reason, item and bindings on
 * stderr; manual layout snapshots keyed by the old id stay as they are.
 *
 * Expected sides: the SDK's files and result for the same call, the
 * released result line of a rename, and the refusal lines written by hand
 * from the fixture (positions counted in its literal sources).
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { runDeploymentWrite, sdkRefusalDetail } from '../helpers/deployment-cli.js';

const SLOW = { timeout: 120_000 };

const FILES = {
  'views.c4': `specification {
  element system
}
model {
  s = system
}
views {
  view v {
    include *
  }
  view x extends v {
    include s with { navigateTo v }
  }
}
`,
};

describe('rename-view and apply write the SDK files (R026)', SLOW, () => {
  it('the command and apply write what renameView writes, with the result in --json and the rename line in text', async () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const sdk = m.renameView('v', 'w');
    const expected = m.serialize();
    expect(expected['views.c4']).toContain('  view x extends w {\n    include s with { navigateTo w }\n');

    const text = await runDeploymentWrite(FILES, { command: 'rename-view', flags: ['--id', 'v', '--new-id', 'w'] });
    expect([text.code, text.stderr, text.stdout]).toEqual([0, '', "  renameView: renamed 'v' to 'w'\n"]);
    expect(text.files).toEqual(expected);

    const json = await runDeploymentWrite(FILES, { command: 'rename-view', flags: ['--id', 'v', '--new-id', 'w', '--json'] });
    expect([json.code, json.stderr]).toEqual([0, '']);
    expect(JSON.parse(json.stdout)).toEqual({ operation: 'renameView', result: sdk });
    expect(json.files).toEqual(expected);

    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'renameView', id: 'v', newId: 'w' }] });
    expect([apply.code, apply.stderr]).toEqual([0, '']);
    expect(apply.stdout).toBe("  renameView: renamed 'v' to 'w'\nApplied 1 mutation(s) successfully\n");
    expect(apply.files).toEqual(expected);
  });

  it('a rename to the view\'s own id changes nothing and prints no rename line', async () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expect(m.renameView('v', 'v')).toEqual({ changedFiles: [] });

    // With no line from apply, the command prints its generic `<operation>: done` (cli.md "Text output").
    const text = await runDeploymentWrite(FILES, { command: 'rename-view', flags: ['--id', 'v', '--new-id', 'v'] });
    expect([text.code, text.stderr, text.stdout]).toEqual([0, '', 'renameView: done\n']);
    expect(text.files).toEqual(FILES);

    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'renameView', id: 'v', newId: 'v' }] });
    expect([apply.code, apply.stderr, apply.stdout]).toEqual([0, '', 'Applied 1 mutation(s) successfully\n']);
    expect(apply.files).toEqual(FILES);
  });

  /** The R023 fixture: `shared/s.c4` (read-only, read by p1 and p2) holds `navigateTo v`, linking to p1's v and to p2's own v. */
  const HEAD = 'specification { element system }\nmodel { s = system }\n';
  const VIEW = 'views {\n  view v {\n    include *\n  }\n}\n';
  const config = (name: string) => JSON.stringify({ name, include: { paths: ['../shared'] } });
  const CONFLICT = {
    'p1/likec4.config.json': config('p1'),
    'p2/likec4.config.json': config('p2'),
    'p1/a.c4': HEAD + VIEW,
    'p2/a.c4': HEAD + VIEW,
    'shared/s.c4': 'views {\n  view x {\n    include s with { navigateTo v }\n  }\n}\n',
  };
  // `navigateTo v` in shared/s.c4: line 3, column 33; `  view v {` in p2/a.c4: line 4, column 8.
  const rename = (m: LikeC4Mutator) => m.renameView('v', 'w');
  const conflict = async (files: Record<string, string>, bindings: string[]) => [
    `[interpretation-conflict] ${await sdkRefusalDetail(files, 'p1', rename)}`,
    '  shared/s.c4:3:33 v',
    ...bindings,
    '',
  ].join('\n');

  it('the interpretation-conflict refusal prints its reason, the reference and each binding, and writes nothing', async () => {
    const { 'p1/likec4.config.json': c1, 'p2/likec4.config.json': c2, ...files } = CONFLICT;
    const p1 = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: { 'p1/likec4.config.json': c1, 'p2/likec4.config.json': c2 } })).bind('p1');
    expect(() => p1.renameView('v', 'w')).toThrow(expect.objectContaining({ reason: 'interpretation-conflict', field: 'newId' }));
    const DETAIL = await conflict(CONFLICT, ['    [p1] edited', '    [p2] other p2/a.c4:4:8']);

    const command = await runDeploymentWrite(CONFLICT, { command: 'rename-view', flags: ['--id', 'v', '--new-id', 'w'] }, ['--project', 'p1']);
    expect([command.code, command.stdout, command.stderr]).toEqual([1, '', `Error: --new-id: ${DETAIL}`]);
    expect(command.files).toEqual(CONFLICT);

    const apply = await runDeploymentWrite(CONFLICT, { mutations: [{ op: 'renameView', id: 'v', newId: 'w' }] }, ['--project', 'p1']);
    expect([apply.code, apply.stdout, apply.stderr]).toEqual([1, '', `Error: mutations[0].newId: ${DETAIL}`]);
    expect(apply.files).toEqual(CONFLICT);
  });

  it('a shared reference to rewrite that links to nothing in p2 prints the conflict with edited and none, and writes nothing', async () => {
    const files = { ...CONFLICT, 'p2/a.c4': HEAD };
    const detail = await conflict(files, ['    [p1] edited', '    [p2] none']);
    const command = await runDeploymentWrite(files, { command: 'rename-view', flags: ['--id', 'v', '--new-id', 'w'] }, ['--project', 'p1']);
    expect([command.code, command.stdout, command.stderr]).toEqual([1, '', `Error: --new-id: ${detail}`]);
    expect(command.files).toEqual(files);
    const apply = await runDeploymentWrite(files, { mutations: [{ op: 'renameView', id: 'v', newId: 'w' }] }, ['--project', 'p1']);
    expect([apply.code, apply.stdout, apply.stderr]).toEqual([1, '', `Error: mutations[0].newId: ${detail}`]);
    expect(apply.files).toEqual(files);
  });
});

describe('manual layout snapshots stay untouched (R027)', SLOW, () => {
  it('rename-view leaves a snapshot keyed by the old id byte-identical and does not list it', async () => {
    const files = {
      'likec4.config.json': JSON.stringify({ name: 'p', manualLayouts: { outDir: 'manual' } }),
      ...FILES,
      'manual/v.likec4.snap': '{\n  "id": "v"\n}\n',
    };
    const command = await runDeploymentWrite(files, { command: 'rename-view', flags: ['--id', 'v', '--new-id', 'w', '--json'] });
    expect([command.code, command.stderr]).toEqual([0, '']);
    expect(JSON.parse(command.stdout)).toEqual({ operation: 'renameView', result: { changedFiles: ['views.c4'] } });
    expect(command.files['manual/v.likec4.snap']).toBe(files['manual/v.likec4.snap']);
    expect(command.files['likec4.config.json']).toBe(files['likec4.config.json']);
    expect(command.files['views.c4']).toContain('  view w {\n');
  });
});
