/**
 * View creation through the SDK, `apply` and the `add-view` command
 * (lc4m-59 US-2, SC-002, INV-1, INV-6; rows R013–R016 of the lc4m-59 test
 * matrix): explicit unnamed creation (`id: null`, `--unnamed`), its
 * refusals, the address in each transport's result, and a later batch step
 * that resolves an address in the numbering the creation left; and the
 * creation fields `tags`, `links`, `variant` and their refusals (US-3,
 * SC-003, INV-2; rows R017–R018).
 *
 * Expected sides: the files the SDK writes for the same call, the refusal
 * fields and flag paths the contract names, and the released result of a
 * named creation (`result: null`, the released text lines).
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { runDeploymentWrite } from '../helpers/deployment-cli.js';

const SLOW = { timeout: 120_000 };

/** `Team` is the first block of `v.c4`; the later block `Later` holds an unnamed element view (address `v.c4 #1` before any write). */
const FILES = {
  'v.c4': `specification {
  element system
  element container
}
model {
  app = system {
    web = container
    api = container
  }
}
views 'Team' {
  view parent {
    include *
  }
  dynamic view dyn {
    include app.web
  }
}
views 'Later' {
  view of app.api {
    include *
  }
}
`,
};

/** The files the SDK writes for `write` on {@link FILES}. */
function sdkFiles(write: (m: LikeC4Mutator) => unknown): Record<string, string> {
  const m = LikeC4Mutator.fromFiles(FILES);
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

const CLAUSES = [
  { name: 'target', flags: ['--target', 'app.web'], fields: { target: 'app.web' } },
  { name: 'extends', flags: ['--extends', 'parent'], fields: { extends: 'parent' } },
];

describe('unnamed creation through apply and add-view --unnamed (R013)', SLOW, () => {
  it.each(CLAUSES)('with $name writes the SDK files in every transport', async ({ flags, fields }) => {
    const expected = sdkFiles((m) => m.addView({ id: null, type: 'element', folder: 'Team', ...fields }));
    expect(expected).not.toEqual(FILES);

    const command = await runDeploymentWrite(FILES, {
      command: 'add-view',
      flags: ['--unnamed', '--type', 'element', '--folder', 'Team', ...flags],
    });
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    expect(command.files).toEqual(expected);

    const apply = await runDeploymentWrite(FILES, {
      mutations: [{ op: 'addView', id: null, type: 'element', folder: 'Team', ...fields }],
    });
    expect(apply.stderr).toBe('');
    expect(apply.code).toBe(0);
    expect(apply.files).toEqual(expected);
  });

  it.each([
    { name: 'an unresolved target', flags: ['--target', 'nope'], fields: { target: 'nope' }, field: 'target' },
    { name: 'extends naming a dynamic view', flags: ['--extends', 'dyn'], fields: { extends: 'dyn' }, field: 'extends' },
    {
      name: 'both clauses',
      flags: ['--target', 'app.web', '--extends', 'parent'],
      fields: { target: 'app.web', extends: 'parent' },
      field: 'extends',
    },
  ])('$name is refused on the same field in every transport, with nothing written', async ({ flags, fields, field }) => {
    expect(sdkRefusalField((m) => m.addView({ id: null, type: 'element', ...fields }))).toBe(field);

    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'addView', id: null, type: 'element', ...fields }] });
    expect(apply.code).toBe(1);
    expect(apply.stderr).toMatch(new RegExp(`^Error: mutations\\[0\\]\\.${field}: `));
    expect(apply.files).toEqual(FILES);

    const command = await runDeploymentWrite(FILES, { command: 'add-view', flags: ['--unnamed', '--type', 'element', ...flags] });
    expect(command.code).toBe(1);
    expect(command.stderr).toMatch(new RegExp(`^Error: --${field}: `));
    expect(command.files).toEqual(FILES);
  });
});

describe('unnamed creation refusals (R014)', SLOW, () => {
  it.each([
    { name: 'an omitted id', fields: { type: 'element' } },
    { name: 'null for a dynamic view', fields: { id: null, type: 'dynamic' } },
    { name: 'null for a deployment view', fields: { id: null, type: 'deployment' } },
    // The id is checked before the other fields, in apply as in the SDK.
    { name: 'an omitted id with a malformed target', fields: { type: 'element', target: 5 } },
    { name: 'a non-string id with a malformed target', fields: { id: 5, type: 'element', target: 5 } },
  ])('$name is refused on id by the SDK and apply, with nothing written', async ({ fields }) => {
    expect(sdkRefusalField((m) => m.addView(fields as never))).toBe('id');

    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'addView', ...fields }] });
    expect(apply.code).toBe(1);
    expect(apply.stderr).toMatch(/^Error: mutations\[0\]\.id: /);
    expect(apply.files).toEqual(FILES);
  });

  it.each([
    { name: 'neither --id nor --unnamed', flags: ['--type', 'element'] },
    { name: '--unnamed together with --id', flags: ['--unnamed', '--id', 'fresh', '--type', 'element'] },
    { name: '--unnamed --type dynamic', flags: ['--unnamed', '--type', 'dynamic'] },
    { name: '--unnamed --type deployment', flags: ['--unnamed', '--type', 'deployment'] },
  ])('$name is refused on --id, with nothing written', async ({ flags }) => {
    const command = await runDeploymentWrite(FILES, { command: 'add-view', flags });
    expect(command.code).toBe(1);
    expect(command.stderr).toMatch(/^Error: --id: /);
    expect(command.files).toEqual(FILES);
  });
});

describe('the result of a creation in the CLI and apply (R015)', SLOW, () => {
  const ADDRESS = { file: 'v.c4', occurrence: 1 };
  const UNNAMED = ['--unnamed', '--type', 'element', '--folder', 'Team'];
  const NAMED = ['--id', 'fresh', '--type', 'element', '--folder', 'Team'];

  it('add-view --unnamed --json carries the SDK result; a named --json keeps result null', async () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const sdk = m.addView({ id: null, type: 'element', folder: 'Team' });
    expect(sdk).toEqual({ address: ADDRESS });

    const unnamed = await runDeploymentWrite(FILES, { command: 'add-view', flags: [...UNNAMED, '--json'] });
    expect(unnamed.code).toBe(0);
    expect(JSON.parse(unnamed.stdout)).toEqual({ operation: 'addView', result: sdk });
    expect(unnamed.files).toEqual(m.serialize());

    const named = await runDeploymentWrite(FILES, { command: 'add-view', flags: [...NAMED, '--json'] });
    expect(named.code).toBe(0);
    expect(JSON.parse(named.stdout)).toEqual({ operation: 'addView', result: null });
  });

  it('the text of add-view and apply adds one address line to the released lines for an unnamed creation only', async () => {
    const line = `address: ${ADDRESS.file} #${ADDRESS.occurrence}\n`;

    const namedCommand = await runDeploymentWrite(FILES, { command: 'add-view', flags: NAMED });
    expect(namedCommand.code).toBe(0);
    expect(namedCommand.stdout).toBe('addView: done\n');
    const unnamedCommand = await runDeploymentWrite(FILES, { command: 'add-view', flags: UNNAMED });
    expect(unnamedCommand.code).toBe(0);
    expect(unnamedCommand.stdout).toBe(`addView: done\n${line}`);

    const namedApply = await runDeploymentWrite(FILES, { mutations: [{ op: 'addView', id: 'fresh', type: 'element', folder: 'Team' }] });
    expect(namedApply.code).toBe(0);
    expect(namedApply.stdout).toBe('Applied 1 mutation(s) successfully\n');
    const unnamedApply = await runDeploymentWrite(FILES, { mutations: [{ op: 'addView', id: null, type: 'element', folder: 'Team' }] });
    expect(unnamedApply.code).toBe(0);
    expect(unnamedApply.stdout).toBe(`${line}Applied 1 mutation(s) successfully\n`);
    expect(unnamedApply.files).toEqual(sdkFiles((m) => m.addView({ id: null, type: 'element', folder: 'Team' })));
  });
});

describe('a later batch step resolves an address after a creation (R016)', SLOW, () => {
  it('step 2 at occurrence 2 updates the unnamed view that existed before step 1', async () => {
    const apply = await runDeploymentWrite(FILES, {
      mutations: [
        { op: 'addView', id: null, type: 'element', folder: 'Team', title: 'Created' },
        { op: 'updateView', id: { file: 'v.c4', occurrence: 2 }, title: 'Existing' },
      ],
    });
    expect(apply.stderr).toBe('');
    expect(apply.code).toBe(0);

    const views = LikeC4Mutator.fromFiles(apply.files).listViews();
    const existing = views.find((view) => view.of?.text === 'app.api');
    expect(existing?.address).toEqual({ file: 'v.c4', occurrence: 2 });
    expect(existing?.title).toBe('Existing');
    const created = views.find((view) => view.id === null && view.of === undefined);
    expect(created?.address).toEqual({ file: 'v.c4', occurrence: 1 });
    expect(created?.title).toBe('Created');
  });
});

/** {@link FILES} with the tags `t` and `u` declared, for the creation fields of US-3. */
const FIELD_FILES = { 'v.c4': FILES['v.c4'].replace('  element container\n', '  element container\n  tag t\n  tag u\n') };
const LINKS = [{ url: 'https://docs.example.com/api', label: 'API docs' }, { url: './notes.md' }];

/** The SDK refusal of `write` on {@link FIELD_FILES}: its field, with nothing changed. */
function sdkFieldRefusal(write: (m: LikeC4Mutator) => unknown): string {
  const m = LikeC4Mutator.fromFiles(FIELD_FILES);
  let error: unknown;
  try {
    write(m);
  } catch (err) {
    error = err;
  }
  expect(error, 'the SDK refuses the write').toBeInstanceOf(InvalidWriteError);
  expect(m.serialize()).toEqual(FIELD_FILES);
  return (error as InvalidWriteError).field;
}

describe('tags, links and variant at creation through add-view and apply (R017)', SLOW, () => {
  it.each([
    { name: 'an element view', type: 'element' as const, variant: undefined },
    { name: "a dynamic view with --variant diagram", type: 'dynamic' as const, variant: 'diagram' as const },
    { name: "a dynamic view with --variant sequence", type: 'dynamic' as const, variant: 'sequence' as const },
  ])('$name writes the SDK files in every transport', async ({ type, variant }) => {
    const m = LikeC4Mutator.fromFiles(FIELD_FILES);
    m.addView({ id: 'fresh', type, folder: 'Team', tags: ['t', 'u'], links: LINKS, ...(variant && { variant }) });
    const expected = m.serialize();
    expect(m.getView('fresh')?.tags).toEqual(['t', 'u']);

    const command = await runDeploymentWrite(FIELD_FILES, {
      command: 'add-view',
      flags: [
        '--id', 'fresh', '--type', type, '--folder', 'Team', '--tags', 't,u', '--links', JSON.stringify(LINKS),
        ...(variant ? ['--variant', variant] : []),
      ],
    });
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    expect(command.files).toEqual(expected);

    const apply = await runDeploymentWrite(FIELD_FILES, {
      mutations: [{ op: 'addView', id: 'fresh', type, folder: 'Team', tags: ['t', 'u'], links: LINKS, ...(variant && { variant }) }],
    });
    expect(apply.stderr).toBe('');
    expect(apply.code).toBe(0);
    expect(apply.files).toEqual(expected);
  });
});

describe('creation field refusals (R018)', SLOW, () => {
  const CASES = [
    {
      name: 'an undeclared tag, with valid links',
      fields: { type: 'element', tags: ['t', 'nope'], links: LINKS },
      flags: ['--type', 'element', '--tags', 't,nope', '--links', JSON.stringify(LINKS)],
      field: 'tags[1]',
    },
    {
      name: 'an invalid link URL, with valid tags',
      fields: { type: 'element', tags: ['t'], links: [{ url: 'not a url' }] },
      flags: ['--type', 'element', '--tags', 't', '--links', '[{"url":"not a url"}]'],
      field: 'links[0].url',
    },
    {
      name: 'a variant on an element view, with valid tags',
      fields: { type: 'element', tags: ['t'], variant: 'diagram' },
      flags: ['--type', 'element', '--tags', 't', '--variant', 'diagram'],
      field: 'variant',
    },
    {
      name: 'a variant on a deployment view, with valid links',
      fields: { type: 'deployment', links: LINKS, variant: 'sequence' },
      flags: ['--type', 'deployment', '--links', JSON.stringify(LINKS), '--variant', 'sequence'],
      field: 'variant',
    },
    {
      name: 'a variant outside diagram and sequence, with valid tags and links',
      fields: { type: 'dynamic', tags: ['t'], links: LINKS, variant: 'flow' },
      flags: ['--type', 'dynamic', '--tags', 't', '--links', JSON.stringify(LINKS), '--variant', 'flow'],
      field: 'variant',
    },
  ];

  it.each(CASES)('$name is refused on the same path in every transport, with nothing written', async ({ fields, flags, field }) => {
    expect(sdkFieldRefusal((m) => m.addView({ id: 'fresh', ...fields } as never))).toBe(field);

    const pattern = field.replace(/[[\].]/g, '\\$&');
    const apply = await runDeploymentWrite(FIELD_FILES, { mutations: [{ op: 'addView', id: 'fresh', ...fields }] });
    expect(apply.code).toBe(1);
    expect(apply.stderr).toMatch(new RegExp(`^Error: mutations\\[0\\]\\.${pattern}: `));
    expect(apply.files).toEqual(FIELD_FILES);

    const command = await runDeploymentWrite(FIELD_FILES, { command: 'add-view', flags: ['--id', 'fresh', ...flags] });
    expect(command.code).toBe(1);
    expect(command.stderr).toMatch(new RegExp(`^Error: --${pattern}: `));
    expect(command.files).toEqual(FIELD_FILES);
  });

  it('a null variant of a new dynamic view is refused by the SDK on variant: creation has no variant to remove', () => {
    expect(sdkFieldRefusal((m) => m.addView({ id: 'fresh', type: 'dynamic', variant: null } as never))).toBe('variant');
  });
});
