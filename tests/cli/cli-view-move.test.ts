/**
 * Moving a view between files through the SDK, `apply` and the `move-view`
 * command (lc4m-59 US-6, US-2, SC-006, SC-002, INV-1; rows R037, R038 and
 * R077 of the lc4m-59 test matrix): the new address of a moved unnamed view
 * in every transport and the numbering a later batch step sees, the
 * contract's fields and refusal flags, and P6 write-mode selection by
 * address.
 *
 * Expected sides: the files the SDK writes for the same call, the address
 * `listViews` rereads for the moved declaration (by its title), the
 * refusal fields and flag paths the contract names, LikeC4 1.60.0's parse
 * (`parsedViews`), and the literal lines the contract states.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { runDeploymentWrite } from '../helpers/deployment-cli.js';
import { parsedViews } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

/** A: unnamed `A1` (#1), named `named`, unnamed `A2` (#2).  B: unnamed `B1`, `B2` in a block before the empty `Chosen`. */
const FILES: Files = {
  'a.c4': `specification {
  element system
}
model {
  s = system
}
views {
  view {
    title 'A1'
    include *
  }
  view named {
    include *
  }
  view {
    title 'A2'
    include *
  }
}
`,
  'b.c4': `views {
  view {
    title 'B1'
    include *
  }
  view {
    title 'B2'
    include *
  }
}
views 'Chosen' {
}
`,
};

/** The files the SDK writes for `write` on `files`. */
function sdkFiles(write: (m: LikeC4Mutator) => unknown, files: Files = FILES): Files {
  const m = LikeC4Mutator.fromFiles(files);
  write(m);
  return m.serialize();
}

/** The SDK refusal of `write` on {@link FILES}: its field, with nothing changed. */
function sdkRefusalField(write: (m: LikeC4Mutator) => unknown): string {
  const m = LikeC4Mutator.fromFiles(FILES);
  let error: unknown;
  try {
    write(m);
  } catch (err) {
    error = err;
  }
  expect(error, 'the SDK refuses the write').toBeInstanceOf(InvalidWriteError);
  expect(m.serialize()).toEqual(FILES);
  return (error as InvalidWriteError).field;
}

/** `write` fails with exit 1, the error line starting with `prefix`, nothing on stdout and nothing written. */
function expectRejected(result: Awaited<ReturnType<typeof runDeploymentWrite>>, prefix: string, files: Files = FILES): void {
  expect(result.code).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr.startsWith(`Error: ${prefix}: `), result.stderr).toBe(true);
  expect(result.files).toEqual(files);
}

describe('a moved unnamed view reports its new address in every transport (R037)', SLOW, () => {
  const FIRST = { file: 'a.c4', occurrence: 1 };
  const ADDRESS = { file: 'b.c4', occurrence: 3 };
  const LINE = 'address: b.c4 #3\n';

  it('the SDK, move-view --json, the move-view text and the apply text give b.c4 #3, as listViews rereads it', async () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const sdk = m.moveView(FIRST, { file: 'b.c4', folder: 'Chosen' });
    expect(sdk).toEqual({ changedFiles: ['a.c4', 'b.c4'], address: ADDRESS });
    expect(m.listViews().find((view) => view.title === 'A1')?.address).toEqual(ADDRESS);

    const flags = ['--view-address', JSON.stringify(FIRST), '--file', 'b.c4', '--folder', 'Chosen'];
    const json = await runDeploymentWrite(FILES, { command: 'move-view', flags: [...flags, '--json'] });
    expect(json.stderr).toBe('');
    expect(json.code).toBe(0);
    expect(JSON.parse(json.stdout)).toEqual({ operation: 'moveView', result: sdk });
    expect(json.files).toEqual(m.serialize());

    const text = await runDeploymentWrite(FILES, { command: 'move-view', flags });
    expect(text.code).toBe(0);
    expect(text.stdout).toBe(`moveView: done\n${LINE}`);

    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'moveView', id: FIRST, file: 'b.c4', folder: 'Chosen' }] });
    expect(apply.code).toBe(0);
    expect(apply.stdout).toBe(`${LINE}Applied 1 mutation(s) successfully\n`);
    expect(apply.files).toEqual(m.serialize());
  });

  it('a later step edits the moved view at its returned address, and a.c4 #1 is then the former #2', async () => {
    const apply = await runDeploymentWrite(FILES, {
      mutations: [
        { op: 'moveView', id: FIRST, file: 'b.c4', folder: 'Chosen' },
        { op: 'updateView', id: ADDRESS, description: 'moved' },
        { op: 'updateView', id: FIRST, description: 'former second' },
      ],
    });
    expect(apply.stderr).toBe('');
    expect(apply.code).toBe(0);
    expect(apply.files).toEqual(sdkFiles((m) => {
      m.moveView(FIRST, { file: 'b.c4', folder: 'Chosen' });
      m.updateView(ADDRESS, { description: 'moved' });
      m.updateView(FIRST, { description: 'former second' });
    }));
    const views = LikeC4Mutator.fromFiles(apply.files).listViews();
    expect(views.find((view) => view.title === 'A1')).toMatchObject({ address: ADDRESS, description: { txt: 'moved' } });
    expect(views.find((view) => view.title === 'A2')).toMatchObject({ address: FIRST, description: { txt: 'former second' } });
  });
});

describe('the Move contract in apply and move-view (R038)', SLOW, () => {
  it('--id with --unset-folder and apply folder null write the SDK files; the text prints the released line', async () => {
    const expected = sdkFiles((m) => m.moveView('named', { file: 'b.c4', folder: null }));
    expect(expected['b.c4']).toContain("    include *\n  }\n  view named {\n    include *\n  }\n}\nviews 'Chosen'");

    const command = await runDeploymentWrite(FILES, { command: 'move-view', flags: ['--id', 'named', '--file', 'b.c4', '--unset-folder'] });
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    expect(command.stdout).toBe('moveView: done\n');
    expect(command.files).toEqual(expected);

    const json = await runDeploymentWrite(FILES, { command: 'move-view', flags: ['--id', 'named', '--file', 'b.c4', '--unset-folder', '--json'] });
    expect(JSON.parse(json.stdout)).toEqual({ operation: 'moveView', result: { changedFiles: ['a.c4', 'b.c4'] } });

    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'moveView', id: 'named', file: 'b.c4', folder: null }] });
    expect(apply.code).toBe(0);
    expect(apply.stdout).toBe('Applied 1 mutation(s) successfully\n');
    expect(apply.files).toEqual(expected);
  });

  it('--folder chooses the block like the SDK', async () => {
    const command = await runDeploymentWrite(FILES, { command: 'move-view', flags: ['--id', 'named', '--file', 'b.c4', '--folder', 'Chosen'] });
    expect(command.code).toBe(0);
    expect(command.files).toEqual(sdkFiles((m) => m.moveView('named', { file: 'b.c4', folder: 'Chosen' })));
  });

  it.each([
    { name: 'the current file', fields: { file: 'a.c4' }, flags: ['--file', 'a.c4'], field: 'file' },
    { name: 'an unloaded file', fields: { file: 'c.c4' }, flags: ['--file', 'c.c4'], field: 'file' },
    { name: 'a folder with a line break', fields: { file: 'b.c4', folder: 'A\nB' }, flags: ['--file', 'b.c4', '--folder', 'A\nB'], field: 'folder' },
  ])('$name is refused on the same field in every transport, with nothing written', async ({ fields, flags, field }) => {
    expect(sdkRefusalField((m) => m.moveView('named', fields))).toBe(field);
    expectRejected(await runDeploymentWrite(FILES, { mutations: [{ op: 'moveView', id: 'named', ...fields }] }), `mutations[0].${field}`);
    expectRejected(await runDeploymentWrite(FILES, { command: 'move-view', flags: ['--id', 'named', ...flags] }), `--${field}`);
  });

  const config = (name: string, shared: boolean) => JSON.stringify(shared ? { name, include: { paths: ['../shared'] } } : { name });
  const GHOST = 'specification { element system }\nmodel {\n  ghost = system\n}\n';

  it("R079(b) through the transports: --file and mutations[0].file carry apply's detail", async () => {
    const files = {
      'p/likec4.config.json': config('p', false),
      'q/likec4.config.json': config('q', false),
      'r/likec4.config.json': config('r', false),
      'q/q.c4': GHOST,
      'r/r.c4': GHOST,
      'p/a.c4': "import ghost from 'q'\nspecification { element system }\nviews {\n  view x {\n    include ghost\n  }\n}\n",
      'p/b.c4': "import ghost from 'r'\nviews {\n}\n",
    };
    // `ghost` of `include ghost`: line 5, column 13 of p/a.c4.
    const detail = "the view rule reference 'ghost' in project 'p' at 'p/a.c4:5:13' would lose its binding";
    const apply = await runDeploymentWrite(files, { mutations: [{ op: 'moveView', id: 'x', file: 'p/b.c4' }] }, ['--project', 'p']);
    expectRejected(apply, 'mutations[0].file', files);
    expect(apply.stderr).toBe(`Error: mutations[0].file: ${detail}\n`);
    const command = await runDeploymentWrite(files, { command: 'move-view', flags: ['--id', 'x', '--file', 'p/b.c4'] }, ['--project', 'p']);
    expectRejected(command, '--file', files);
    expect(command.stderr).toBe(`Error: --file: ${detail}\n`);
  });

  it('R032(a) through the transports: a view of the read-only shared file is refused on --id and mutations[0].id', async () => {
    const files = {
      'p1/likec4.config.json': config('p1', true),
      'p2/likec4.config.json': config('p2', true),
      'p1/a.c4': 'specification { element system }\nmodel { app = system }\n',
      'p1/b.c4': 'views {\n}\n',
      'p2/a.c4': 'specification { element system }\n',
      'shared/s.c4': 'views {\n  view sv {\n    include *\n  }\n}\n',
    };
    expectRejected(await runDeploymentWrite(files, { mutations: [{ op: 'moveView', id: 'sv', file: 'p1/b.c4' }] }, ['--project', 'p1']), 'mutations[0].id', files);
    expectRejected(await runDeploymentWrite(files, { command: 'move-view', flags: ['--id', 'sv', '--file', 'p1/b.c4'] }, ['--project', 'p1']), '--id', files);
  });
});

describe('moveView selects by address in write mode (R077)', SLOW, () => {
  const SECOND = { file: 'a.c4', occurrence: 2 };

  it('(a) occurrence 2 moves only the second unnamed view, in the SDK, apply and move-view --view-address', async () => {
    const expected = sdkFiles((m) => m.moveView(SECOND, { file: 'b.c4' }));
    const views = await parsedViews(expected);
    const titled = (file: string) => views.filter((entry) => entry.file === file).map((entry) => entry.view.title ?? entry.view.id);
    expect(titled('a.c4')).toEqual(['A1', 'named']);
    expect(titled('b.c4')).toEqual(['B1', 'B2', 'A2']);

    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'moveView', id: SECOND, file: 'b.c4' }] });
    expect(apply.code).toBe(0);
    expect(apply.files).toEqual(expected);
    const command = await runDeploymentWrite(FILES, { command: 'move-view', flags: ['--view-address', JSON.stringify(SECOND), '--file', 'b.c4'] });
    expect(command.code).toBe(0);
    expect(command.files).toEqual(expected);
  });

  it.each([
    { name: 'the current file', fields: { file: 'a.c4' }, flags: ['--file', 'a.c4'] },
    { name: 'a CR folder', fields: { file: 'b.c4', folder: 'A\rB' }, flags: ['--file', 'b.c4', '--folder', 'A\rB'] },
  ])('(b) a malformed selector with $name is refused on the selector first', async ({ fields, flags }) => {
    expect(sdkRefusalField((m) => m.moveView([1] as never, fields))).toBe('id');
    expectRejected(await runDeploymentWrite(FILES, { mutations: [{ op: 'moveView', id: [1], ...fields }] }), 'mutations[0].id');
    expectRejected(await runDeploymentWrite(FILES, { command: 'move-view', flags: ['--view-address', '[1]', ...flags] }), '--view-address');
  });

  it.each([
    { name: 'an unloaded file', address: { file: 'zz.c4', occurrence: 1 }, part: 'file' },
    { name: 'a past-the-end occurrence', address: { file: 'a.c4', occurrence: 3 }, part: 'occurrence' },
  ])('(c) $name is refused on its part of the selector', async ({ address, part }) => {
    expect(sdkRefusalField((m) => m.moveView(address, { file: 'b.c4' }))).toBe(`id.${part}`);
    expectRejected(await runDeploymentWrite(FILES, { mutations: [{ op: 'moveView', id: address, file: 'b.c4' }] }), `mutations[0].id.${part}`);
    expectRejected(await runDeploymentWrite(FILES, { command: 'move-view', flags: ['--view-address', JSON.stringify(address), '--file', 'b.c4'] }), `--view-address.${part}`);
  });
});
