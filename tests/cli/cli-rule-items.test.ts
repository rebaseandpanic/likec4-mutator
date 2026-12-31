/**
 * The item operations in the three transports (lc4m-64 INV-5, INV-1,
 * INV-7, SC-004, SC-005, SC-008; rows 12–15 of the test matrix): the SDK
 * methods, their CLI commands (`add-view-rule-item`, …) and their `apply`
 * operations take the same inputs, write the same text and report the same
 * field paths; the input form is checked first, then the container, its
 * editable file, and only then the addresses, guards and values; a batch
 * resolves each address against the state the earlier operations left and
 * writes nothing when a later operation is rejected.
 *
 * Expected values come from the spec: literal texts written by hand from
 * the inputs, the output contract (`<op>: done`, `{ operation, result }`,
 * `Applied <n> mutation(s) successfully`) and the field paths of the
 * contract tables.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

// ---------------------------------------------------------------------------
// Running
// ---------------------------------------------------------------------------

/** Every file under `dir`, by path relative to `dir`. */
function readTree(dir: string): Files {
  const files: Files = {};
  const walk = (current: string): void => {
    for (const entry of readdirSync(current).sort()) {
      const path = join(current, entry);
      if (statSync(path).isDirectory()) walk(path);
      else files[relative(dir, path).split('\\').join('/')] = readFileSync(path, 'utf-8');
    }
  };
  walk(dir);
  return files;
}

function writeTree(dir: string, files: Files): void {
  for (const [file, text] of Object.entries(files)) {
    const path = join(dir, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, 'utf-8');
  }
}

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

async function run(args: readonly string[]): Promise<Run> {
  let stdout = '';
  let stderr = '';
  const program = buildProgram({
    stdout: { write: (s: string) => (stdout += s) },
    stderr: { write: (s: string) => (stderr += s) },
  });
  const code = await program.run(args);
  return { code, stdout, stderr };
}

/** A command (its name and field flags) or an `apply` batch. */
type Write = { command: readonly string[] } | { mutations: readonly object[] };

/**
 * Where a write puts its result: in place (the command's default, `apply
 * --in-place`), into a new `--output` directory, or into an existing one
 * that holds a sentinel file.
 */
type Mode = 'in-place' | 'output' | 'existing-output';

interface Outcome extends Run {
  /** The source directory after the write */
  files: Files;
  /** The output directory after the write; undefined when it does not exist */
  output: Files | undefined;
}

const SENTINEL = { 'sentinel.txt': 'keep' };

/** `write` on a fresh copy of `files` in `mode`, with the extra `options` (`--project`, `--json`). */
async function runWrite(files: Files, write: Write, mode: Mode, options: readonly string[] = []): Promise<Outcome> {
  const root = mkdtempSync(join(tmpdir(), 'lc4m-cli-rule-items-'));
  try {
    const dir = join(root, 'sources');
    writeTree(dir, files);
    const output = join(root, 'output');
    if (mode === 'existing-output') writeTree(output, SENTINEL);
    const scope = ['--dir', dir, ...options, ...(mode === 'in-place' ? [] : ['--output', output])];
    let result: Run;
    if ('command' in write) {
      const [command, ...flags] = write.command;
      result = await run([command!, ...scope, ...flags]);
    } else {
      const path = join(root, 'mutations.json');
      writeFileSync(path, JSON.stringify({ mutations: write.mutations }), 'utf-8');
      result = await run(['apply', ...scope, '--mutations', path, ...(mode === 'in-place' ? ['--in-place'] : [])]);
    }
    return { ...result, files: readTree(dir), output: existsSync(output) ? readTree(output) : undefined };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** The kebab-case command of `op`. */
function kebab(op: string): string {
  return op.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/** The SDK's rejection of `write`: its field and detail. */
function sdkRejection(m: LikeC4Mutator, write: (m: LikeC4Mutator) => unknown): InvalidWriteError {
  const before = m.serialize();
  let error: unknown;
  try {
    write(m);
  } catch (err) {
    error = err;
  }
  expect(error, 'the SDK rejects the write').toBeInstanceOf(InvalidWriteError);
  expect(m.serialize()).toEqual(before);
  return error as InvalidWriteError;
}

/**
 * The CLI and batch rejection of one input: code 1, an empty stdout, the
 * field as `--<field>:` / `mutations[<index>].<field>:`, the files and the
 * output directory untouched.  Returns the detail each printed.
 */
function expectTransportRejection(outcome: Outcome, inputs: Files, prefix: string, mode: Mode): string {
  expect([outcome.code, outcome.stdout], outcome.stderr).toEqual([1, '']);
  expect(outcome.stderr.startsWith(`Error: ${prefix}: `), outcome.stderr).toBe(true);
  expect(outcome.files).toEqual(inputs);
  expect(outcome.output).toEqual(mode === 'existing-output' ? SENTINEL : undefined);
  return outcome.stderr.slice(`Error: ${prefix}: `.length);
}

// ---------------------------------------------------------------------------
// Row 12: one input, three transports
// ---------------------------------------------------------------------------

const MODEL = `specification {
  element e
  tag hot
}
model {
  cloud = e {
    api = e
    db = e
  }
}
global {
  predicateGroup pg {
    include cloud.api, cloud.db
  }
  dynamicPredicateGroup dg {
    include cloud.api, cloud.db
  }
}
views {
  view v of cloud {
    include cloud.api, cloud.db
  }
  view {
    include cloud.api, cloud.db
  }
}
`;
const FILES: Files = { 'model.c4': MODEL };

/** `MODEL` with the rule `head {\n    include cloud.api, cloud.db` reading `items` instead. */
function edited(head: string, items: string): Files {
  const old = `${head}\n    include cloud.api, cloud.db\n`;
  if (MODEL.indexOf(old) < 0) throw new Error(`test: '${head}' not in the model`);
  return { 'model.c4': MODEL.replace(old, `${head}\n    include ${items}\n`) };
}

const UNNAMED = { file: 'model.c4', occurrence: 1 };

interface ItemCase {
  name: string;
  /** The `apply` operation: `op` and the SDK arguments under their names */
  mutation: { op: string } & Record<string, unknown>;
  /** The command's field flags */
  flags: string[];
  sdk: (m: LikeC4Mutator) => unknown;
  /** The files after the write, written by hand */
  expected: Files;
}

const json = (value: unknown): string => JSON.stringify(value);

const CASES: ItemCase[] = [
  {
    name: 'addViewRuleItem before an addressed item',
    mutation: { op: 'addViewRuleItem', id: 'v', rule: { index: 0 }, item: 'cloud', before: { index: 1, text: 'cloud.db' } },
    flags: ['--id', 'v', '--rule', json({ index: 0 }), '--item', 'cloud', '--before', json({ index: 1, text: 'cloud.db' })],
    sdk: (m) => m.addViewRuleItem('v', { index: 0 }, 'cloud', { before: { index: 1, text: 'cloud.db' } }),
    expected: edited('  view v of cloud {', 'cloud.api, cloud, cloud.db'),
  },
  {
    name: 'updateViewRuleItem of an unnamed view with expression, where and with',
    mutation: {
      op: 'updateViewRuleItem', id: UNNAMED, address: { index: 0, item: { index: 1, text: 'cloud.db' } },
      patch: { expression: 'cloud', where: 'tag is #hot', with: { title: 'Parts' } },
    },
    flags: [
      '--view-address', json(UNNAMED), '--address', json({ index: 0, item: { index: 1, text: 'cloud.db' } }),
      '--patch', json({ expression: 'cloud', where: 'tag is #hot', with: { title: 'Parts' } }),
    ],
    sdk: (m) => m.updateViewRuleItem(UNNAMED, { index: 0, item: { index: 1, text: 'cloud.db' } }, { expression: 'cloud', where: 'tag is #hot', with: { title: 'Parts' } }),
    expected: edited('  view {', "cloud.api, cloud where tag is #hot with { title 'Parts' }"),
  },
  {
    name: 'removeViewRuleItem',
    mutation: { op: 'removeViewRuleItem', id: 'v', address: { index: 0, item: { index: 0, text: 'cloud.api' } } },
    flags: ['--id', 'v', '--address', json({ index: 0, item: { index: 0, text: 'cloud.api' } })],
    sdk: (m) => m.removeViewRuleItem('v', { index: 0, item: { index: 0, text: 'cloud.api' } }),
    expected: edited('  view v of cloud {', 'cloud.db'),
  },
  {
    name: 'addGlobalRuleItem before an addressed item',
    mutation: { op: 'addGlobalRuleItem', type: 'predicateGroup', name: 'pg', rule: { index: 0 }, item: 'cloud', before: { index: 0, text: 'cloud.api' } },
    flags: ['--type', 'predicateGroup', '--name', 'pg', '--rule', json({ index: 0 }), '--item', 'cloud', '--before', json({ index: 0, text: 'cloud.api' })],
    sdk: (m) => m.addGlobalRuleItem('predicateGroup', 'pg', { index: 0 }, 'cloud', { before: { index: 0, text: 'cloud.api' } }),
    expected: edited('  predicateGroup pg {', 'cloud, cloud.api, cloud.db'),
  },
  {
    name: 'updateGlobalRuleItem with where and with',
    mutation: {
      op: 'updateGlobalRuleItem', type: 'dynamicPredicateGroup', name: 'dg', address: { index: 0, item: { index: 0 } },
      patch: { where: 'tag is #hot', with: { title: 'API' } },
    },
    flags: [
      '--type', 'dynamicPredicateGroup', '--name', 'dg', '--address', json({ index: 0, item: { index: 0 } }),
      '--patch', json({ where: 'tag is #hot', with: { title: 'API' } }),
    ],
    sdk: (m) => m.updateGlobalRuleItem('dynamicPredicateGroup', 'dg', { index: 0, item: { index: 0 } }, { where: 'tag is #hot', with: { title: 'API' } }),
    expected: edited('  dynamicPredicateGroup dg {', "cloud.api where tag is #hot with { title 'API' }, cloud.db"),
  },
  {
    name: 'removeGlobalRuleItem',
    mutation: { op: 'removeGlobalRuleItem', type: 'predicateGroup', name: 'pg', address: { index: 0, item: { index: 1 } } },
    flags: ['--type', 'predicateGroup', '--name', 'pg', '--address', json({ index: 0, item: { index: 1 } })],
    sdk: (m) => m.removeGlobalRuleItem('predicateGroup', 'pg', { index: 0, item: { index: 1 } }),
    expected: edited('  predicateGroup pg {', 'cloud.api'),
  },
];

describe('row 12: one input, the same write in the SDK, the CLI and apply', SLOW, () => {
  it.each(CASES.map((c) => [c.name, c] as const))('%s', async (_, c) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expect(c.sdk(m)).toEqual({ changedFiles: ['model.c4'] });
    expect(m.serialize()).toEqual(c.expected);

    const command = { command: [kebab(c.mutation.op), ...c.flags] };
    const inPlace = await runWrite(FILES, command, 'in-place');
    expect([inPlace.code, inPlace.stderr, inPlace.stdout]).toEqual([0, '', `${c.mutation.op}: done\n`]);
    expect(inPlace.files).toEqual(c.expected);
    expect(inPlace.output).toBeUndefined();

    const toOutput = await runWrite(FILES, command, 'output');
    expect([toOutput.code, toOutput.stderr, toOutput.stdout]).toEqual([0, '', `${c.mutation.op}: done\n`]);
    expect(toOutput.files).toEqual(FILES);
    expect(toOutput.output).toEqual(c.expected);

    const asJson = await runWrite(FILES, command, 'in-place', ['--json']);
    expect([asJson.code, asJson.stderr]).toEqual([0, '']);
    expect(JSON.parse(asJson.stdout)).toStrictEqual({ operation: c.mutation.op, result: { changedFiles: ['model.c4'] } });
    expect(asJson.files).toEqual(c.expected);

    const batch = { mutations: [c.mutation] };
    const applied = await runWrite(FILES, batch, 'in-place');
    expect([applied.code, applied.stderr, applied.stdout]).toEqual([0, '', 'Applied 1 mutation(s) successfully\n']);
    expect(applied.files).toEqual(c.expected);

    const appliedToOutput = await runWrite(FILES, batch, 'output');
    expect([appliedToOutput.code, appliedToOutput.stderr, appliedToOutput.stdout]).toEqual([0, '', 'Applied 1 mutation(s) successfully\n']);
    expect(appliedToOutput.files).toEqual(FILES);
    expect(appliedToOutput.output).toEqual(c.expected);
  });

  it('prints an empty changedFiles for a no-op with --json', async () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expect(m.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, { expression: 'cloud.api' })).toEqual({ changedFiles: [] });
    const flags = ['update-view-rule-item', '--id', 'v', '--address', json({ index: 0, item: { index: 0 } }), '--patch', json({ expression: 'cloud.api' })];
    const outcome = await runWrite(FILES, { command: flags }, 'in-place', ['--json']);
    expect([outcome.code, outcome.stderr]).toEqual([0, '']);
    expect(JSON.parse(outcome.stdout)).toStrictEqual({ operation: 'updateViewRuleItem', result: { changedFiles: [] } });
    expect(outcome.files).toEqual(FILES);
  });

  it('prints an empty changedFiles with --json when the where is the same after the CRLF line endings (review W2-W2)', async () => {
    const files = { 'model.c4': edited('  view v of cloud {', 'cloud.api where metadata.a\n      and metadata.b, cloud.db')['model.c4']!.replaceAll('\n', '\r\n') };
    const patch = { where: 'metadata.a\n      and metadata.b' };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, patch)).toEqual({ changedFiles: [] });
    const flags = ['update-view-rule-item', '--id', 'v', '--address', json({ index: 0, item: { index: 0 } }), '--patch', json(patch)];
    const outcome = await runWrite(files, { command: flags }, 'in-place', ['--json']);
    expect([outcome.code, outcome.stderr]).toEqual([0, '']);
    expect(JSON.parse(outcome.stdout)).toStrictEqual({ operation: 'updateViewRuleItem', result: { changedFiles: [] } });
    expect(outcome.files).toEqual(files);
  });

  const REJECTED: Array<[string, ItemCase['mutation'], string[], (m: LikeC4Mutator) => unknown, string]> = [
    [
      'addViewRuleItem with a stale before',
      { op: 'addViewRuleItem', id: 'v', rule: { index: 0 }, item: 'cloud', before: { index: 1, text: 'cloud.api' } },
      ['--id', 'v', '--rule', json({ index: 0 }), '--item', 'cloud', '--before', json({ index: 1, text: 'cloud.api' })],
      (m) => m.addViewRuleItem('v', { index: 0 }, 'cloud', { before: { index: 1, text: 'cloud.api' } }),
      'before.text',
    ],
    [
      'updateViewRuleItem with a stale item',
      { op: 'updateViewRuleItem', id: 'v', address: { index: 0, item: { index: 0, text: 'cloud.db' } }, patch: { expression: 'cloud' } },
      ['--id', 'v', '--address', json({ index: 0, item: { index: 0, text: 'cloud.db' } }), '--patch', json({ expression: 'cloud' })],
      (m) => m.updateViewRuleItem('v', { index: 0, item: { index: 0, text: 'cloud.db' } }, { expression: 'cloud' }),
      'address.item.text',
    ],
    [
      'removeViewRuleItem of an item index out of range',
      { op: 'removeViewRuleItem', id: 'v', address: { index: 0, item: { index: 2 } } },
      ['--id', 'v', '--address', json({ index: 0, item: { index: 2 } })],
      (m) => m.removeViewRuleItem('v', { index: 0, item: { index: 2 } }),
      'address.item.index',
    ],
    [
      'addGlobalRuleItem with a stale before',
      { op: 'addGlobalRuleItem', type: 'predicateGroup', name: 'pg', rule: { index: 0 }, item: 'cloud', before: { index: 0, text: 'cloud.db' } },
      ['--type', 'predicateGroup', '--name', 'pg', '--rule', json({ index: 0 }), '--item', 'cloud', '--before', json({ index: 0, text: 'cloud.db' })],
      (m) => m.addGlobalRuleItem('predicateGroup', 'pg', { index: 0 }, 'cloud', { before: { index: 0, text: 'cloud.db' } }),
      'before.text',
    ],
    [
      'updateGlobalRuleItem with a stale item',
      { op: 'updateGlobalRuleItem', type: 'dynamicPredicateGroup', name: 'dg', address: { index: 0, item: { index: 1, text: 'cloud.api' } }, patch: { expression: 'cloud' } },
      ['--type', 'dynamicPredicateGroup', '--name', 'dg', '--address', json({ index: 0, item: { index: 1, text: 'cloud.api' } }), '--patch', json({ expression: 'cloud' })],
      (m) => m.updateGlobalRuleItem('dynamicPredicateGroup', 'dg', { index: 0, item: { index: 1, text: 'cloud.api' } }, { expression: 'cloud' }),
      'address.item.text',
    ],
    [
      'removeGlobalRuleItem of an item index out of range',
      { op: 'removeGlobalRuleItem', type: 'predicateGroup', name: 'pg', address: { index: 0, item: { index: 2 } } },
      ['--type', 'predicateGroup', '--name', 'pg', '--address', json({ index: 0, item: { index: 2 } })],
      (m) => m.removeGlobalRuleItem('predicateGroup', 'pg', { index: 0, item: { index: 2 } }),
      'address.item.index',
    ],
  ];

  it.each(REJECTED)('%s: rejected on the same nested field in each transport', async (_, mutation, flags, sdk, field) => {
    const error = sdkRejection(LikeC4Mutator.fromFiles(FILES), sdk);
    expect(error.field).toBe(field);
    const command = { command: [kebab(mutation.op), ...flags] };
    for (const mode of ['in-place', 'existing-output'] as const) {
      expect(expectTransportRejection(await runWrite(FILES, command, mode), FILES, `--${field}`, mode)).toBe(`${error.detail}\n`);
      expect(expectTransportRejection(await runWrite(FILES, { mutations: [mutation] }, mode), FILES, `mutations[0].${field}`, mode)).toBe(`${error.detail}\n`);
    }
  });
});

// ---------------------------------------------------------------------------
// Row 13: one form check in the three transports
// ---------------------------------------------------------------------------

describe('row 13: an input form is rejected on the same field in the SDK, the CLI and apply', SLOW, () => {
  const ADDRESS = { index: 0, item: { index: 0 } };
  const update = (patch: unknown, address: unknown = ADDRESS): [ItemCase['mutation'], string[], (m: LikeC4Mutator) => unknown] => [
    { op: 'updateViewRuleItem', id: 'v', address, patch },
    ['--id', 'v', '--address', json(address), '--patch', json(patch)],
    (m) => m.updateViewRuleItem('v', address as never, patch as never),
  ];

  const FORMS: Array<[string, [ItemCase['mutation'], string[], (m: LikeC4Mutator) => unknown], string]> = [
    ['a where add at a position that is no side', update({ where: { at: [0], add: 'tag is #hot', operator: 'and', position: 'sideways' } }), 'patch.where.position'],
    ['a where add with an operator that is none', update({ where: { at: [0], add: 'tag is #hot', operator: 'xor', position: 'after' } }), 'patch.where.operator'],
    ['a leaf value that is a number', update({ where: { at: [0], value: 1 } }), 'patch.where.value'],
    ['a where path that is a string', update({ where: { at: 'x', remove: true } }), 'patch.where.at'],
    ['a replace that is a number', update({ where: { at: [0], replace: 1 } }), 'patch.where.replace'],
    ['an add that is a number', update({ where: { at: [0], add: 1, operator: 'and', position: 'after' } }), 'patch.where.add'],
    ['an unrecognised where shape', update({ where: { foo: 1 } }), 'patch.where'],
    ['an empty with', update({ with: {} }), 'patch.with'],
    ['an unknown with field', update({ with: { bogus: 1 } }), 'patch.with.bogus'],
    ['a with style that is a string', update({ with: { style: 'red' } }), 'patch.with.style'],
    ['an empty with style', update({ with: { style: {} } }), 'patch.with.style'],
    ['an unknown with style field', update({ with: { style: { bogus: 'x' } } }), 'patch.with.style.bogus'],
    ['an empty patch', update({}), 'patch'],
    ['an item index from -1', update({ expression: 'cloud' }, { index: 0, item: { index: -1 } }), 'address.item.index'],
    ['an item text that is a number', update({ expression: 'cloud' }, { index: 0, item: { index: 0, text: 1 } }), 'address.item.text'],
    [
      'a view rule path with a negative step (review W2-W1)',
      [
        { op: 'addViewRuleItem', id: 'v', rule: { path: [-1] }, item: 'cloud' },
        ['--id', 'v', '--rule', json({ path: [-1] }), '--item', 'cloud'],
        (m) => m.addViewRuleItem('v', { path: [-1] }, 'cloud'),
      ],
      'rule.path',
    ],
    [
      'a view rule text that is a number (review W2-W1)',
      [
        { op: 'addViewRuleItem', id: 'v', rule: { index: 0, text: 1 }, item: 'cloud' },
        ['--id', 'v', '--rule', json({ index: 0, text: 1 }), '--item', 'cloud'],
        (m) => m.addViewRuleItem('v', { index: 0, text: 1 } as never, 'cloud'),
      ],
      'rule.text',
    ],
    [
      'a type without items',
      [
        { op: 'addGlobalRuleItem', type: 'style', name: 'pg', rule: { index: 0 }, item: 'cloud' },
        ['--type', 'style', '--name', 'pg', '--rule', json({ index: 0 }), '--item', 'cloud'],
        (m) => m.addGlobalRuleItem('style' as never, 'pg', { index: 0 }, 'cloud'),
      ],
      'type',
    ],
    [
      'an empty name of an add (review W2-R1a)',
      [
        { op: 'addGlobalRuleItem', type: 'predicateGroup', name: '', rule: { index: 0 }, item: 'cloud' },
        ['--type', 'predicateGroup', '--name', '', '--rule', json({ index: 0 }), '--item', 'cloud'],
        (m) => m.addGlobalRuleItem('predicateGroup', '', { index: 0 }, 'cloud'),
      ],
      'name',
    ],
    [
      'an empty name of an update (review W2-R1a)',
      [
        { op: 'updateGlobalRuleItem', type: 'predicateGroup', name: '', address: ADDRESS, patch: { expression: 'cloud' } },
        ['--type', 'predicateGroup', '--name', '', '--address', json(ADDRESS), '--patch', json({ expression: 'cloud' })],
        (m) => m.updateGlobalRuleItem('predicateGroup', '', ADDRESS, { expression: 'cloud' }),
      ],
      'name',
    ],
    [
      'an empty name of a remove (review W2-R1a)',
      [
        { op: 'removeGlobalRuleItem', type: 'dynamicPredicateGroup', name: '', address: ADDRESS },
        ['--type', 'dynamicPredicateGroup', '--name', '', '--address', json(ADDRESS)],
        (m) => m.removeGlobalRuleItem('dynamicPredicateGroup', '', ADDRESS),
      ],
      'name',
    ],
    [
      'an empty name before a malformed rule address (review W2-R1a)',
      [
        { op: 'addGlobalRuleItem', type: 'predicateGroup', name: '', rule: { index: -1 }, item: 'cloud' },
        ['--type', 'predicateGroup', '--name', '', '--rule', json({ index: -1 }), '--item', 'cloud'],
        (m) => m.addGlobalRuleItem('predicateGroup', '', { index: -1 }, 'cloud'),
      ],
      'name',
    ],
    [
      'an empty name before a malformed item address (review W2-R1a)',
      [
        { op: 'removeGlobalRuleItem', type: 'predicateGroup', name: '', address: { index: 0, item: { index: -1 } } },
        ['--type', 'predicateGroup', '--name', '', '--address', json({ index: 0, item: { index: -1 } })],
        (m) => m.removeGlobalRuleItem('predicateGroup', '', { index: 0, item: { index: -1 } }),
      ],
      'name',
    ],
    [
      'an unknown key of the before of a view add',
      [
        { op: 'addViewRuleItem', id: 'v', rule: { index: 0 }, item: 'cloud', before: { index: 0, foo: 1 } },
        ['--id', 'v', '--rule', json({ index: 0 }), '--item', 'cloud', '--before', json({ index: 0, foo: 1 })],
        (m) => m.addViewRuleItem('v', { index: 0 }, 'cloud', { before: { index: 0, foo: 1 } as never }),
      ],
      'before.foo',
    ],
    [
      'an unknown key of the before of a global add',
      [
        { op: 'addGlobalRuleItem', type: 'predicateGroup', name: 'pg', rule: { index: 0 }, item: 'cloud', before: { index: 0, foo: 1 } },
        ['--type', 'predicateGroup', '--name', 'pg', '--rule', json({ index: 0 }), '--item', 'cloud', '--before', json({ index: 0, foo: 1 })],
        (m) => m.addGlobalRuleItem('predicateGroup', 'pg', { index: 0 }, 'cloud', { before: { index: 0, foo: 1 } as never }),
      ],
      'before.foo',
    ],
    [
      'a rule index from -1 of a global add',
      [
        { op: 'addGlobalRuleItem', type: 'predicateGroup', name: 'pg', rule: { index: -1 }, item: 'cloud' },
        ['--type', 'predicateGroup', '--name', 'pg', '--rule', json({ index: -1 }), '--item', 'cloud'],
        (m) => m.addGlobalRuleItem('predicateGroup', 'pg', { index: -1 }, 'cloud'),
      ],
      'rule.index',
    ],
    [
      'an unknown key of the outer address of a view remove',
      [
        { op: 'removeViewRuleItem', id: 'v', address: { index: 0, foo: 1, item: { index: 0 } } },
        ['--id', 'v', '--address', json({ index: 0, foo: 1, item: { index: 0 } })],
        (m) => m.removeViewRuleItem('v', { index: 0, foo: 1, item: { index: 0 } } as never),
      ],
      'address.foo',
    ],
    [
      'an unknown key of the outer address of a global update',
      [
        { op: 'updateGlobalRuleItem', type: 'predicateGroup', name: 'pg', address: { index: 0, foo: 1, item: { index: 0 } }, patch: { expression: 'cloud' } },
        ['--type', 'predicateGroup', '--name', 'pg', '--address', json({ index: 0, foo: 1, item: { index: 0 } }), '--patch', json({ expression: 'cloud' })],
        (m) => m.updateGlobalRuleItem('predicateGroup', 'pg', { index: 0, foo: 1, item: { index: 0 } } as never, { expression: 'cloud' }),
      ],
      'address.foo',
    ],
  ];

  it.each(FORMS)('%s', async (_, [mutation, flags, sdk], field) => {
    const error = sdkRejection(LikeC4Mutator.fromFiles(FILES), sdk);
    expect(error.field).toBe(field);
    const command = { command: [kebab(mutation.op), ...flags] };
    expect(expectTransportRejection(await runWrite(FILES, command, 'in-place'), FILES, `--${field}`, 'in-place')).toBe(`${error.detail}\n`);
    expect(expectTransportRejection(await runWrite(FILES, { mutations: [mutation] }, 'in-place'), FILES, `mutations[0].${field}`, 'in-place')).toBe(`${error.detail}\n`);
  });

  it.each([
    ['addViewRuleItem', { rule: { index: -1 }, item: 'cloud' }, ['--rule', json({ index: -1 }), '--item', 'cloud'], (m: LikeC4Mutator, id: never) => m.addViewRuleItem(id, { index: -1 }, 'cloud')],
    ['updateViewRuleItem', { address: { index: -1, item: { index: 0 } }, patch: { expression: 'cloud' } }, ['--address', json({ index: -1, item: { index: 0 } }), '--patch', json({ expression: 'cloud' })], (m: LikeC4Mutator, id: never) => m.updateViewRuleItem(id, { index: -1, item: { index: 0 } }, { expression: 'cloud' })],
    ['removeViewRuleItem', { address: { index: -1, item: { index: 0 } } }, ['--address', json({ index: -1, item: { index: 0 } })], (m: LikeC4Mutator, id: never) => m.removeViewRuleItem(id, { index: -1, item: { index: 0 } })],
  ] as const)('%s: a malformed view selector is rejected before a malformed rule address in each transport (review W2-W1)', async (op, fields, flags, sdk) => {
    const id = { file: 1, occurrence: 1 };
    const error = sdkRejection(LikeC4Mutator.fromFiles(FILES), (m) => sdk(m, id as never));
    expect(error.field).toBe('id.file');
    expectTransportRejection(await runWrite(FILES, { command: [kebab(op), '--view-address', json(id), ...flags] }, 'in-place'), FILES, '--view-address.file', 'in-place');
    expectTransportRejection(await runWrite(FILES, { mutations: [{ op, id, ...fields }] }, 'in-place'), FILES, 'mutations[0].id.file', 'in-place');
  });

  // A later operation with a form error, one per form check of each item operation.
  const BAD_ADDRESS = { index: -1, item: { index: 0 } };
  const pg = (op: string, fields: object): object => ({ op, type: 'predicateGroup', name: 'pg', ...fields });
  const LATER: Array<[string, object, string]> = [
    ['a where position that is no side', update({ where: { at: [0], add: 'tag is #hot', operator: 'and', position: 'sideways' } })[0], 'patch.where.position'],
    ['addViewRuleItem, a rule index from -1', { op: 'addViewRuleItem', id: 'v', rule: { index: -1 }, item: 'cloud' }, 'rule.index'],
    ['addViewRuleItem, an item that is a number', { op: 'addViewRuleItem', id: 'v', rule: { index: 0 }, item: 1 }, 'item'],
    ['addViewRuleItem, a before index from -1', { op: 'addViewRuleItem', id: 'v', rule: { index: 0 }, item: 'cloud', before: { index: -1 } }, 'before.index'],
    ['updateViewRuleItem, a rule index from -1', { op: 'updateViewRuleItem', id: 'v', address: BAD_ADDRESS, patch: { expression: 'cloud' } }, 'address.index'],
    ['removeViewRuleItem, a rule index from -1', { op: 'removeViewRuleItem', id: 'v', address: BAD_ADDRESS }, 'address.index'],
    ['addGlobalRuleItem, an empty name', { ...pg('addGlobalRuleItem', { rule: { index: 0 }, item: 'cloud' }), name: '' }, 'name'],
    ['addGlobalRuleItem, a rule index from -1', pg('addGlobalRuleItem', { rule: { index: -1 }, item: 'cloud' }), 'rule.index'],
    ['addGlobalRuleItem, an item that is a number', pg('addGlobalRuleItem', { rule: { index: 0 }, item: 1 }), 'item'],
    ['addGlobalRuleItem, a before index from -1', pg('addGlobalRuleItem', { rule: { index: 0 }, item: 'cloud', before: { index: -1 } }), 'before.index'],
    ['updateGlobalRuleItem, an empty patch', pg('updateGlobalRuleItem', { address: ADDRESS, patch: {} }), 'patch'],
    ['updateGlobalRuleItem, an empty name', { ...pg('updateGlobalRuleItem', { address: ADDRESS, patch: { expression: 'cloud' } }), name: '' }, 'name'],
    ['updateGlobalRuleItem, a rule index from -1', pg('updateGlobalRuleItem', { address: BAD_ADDRESS, patch: { expression: 'cloud' } }), 'address.index'],
    ['removeGlobalRuleItem, a rule index from -1', pg('removeGlobalRuleItem', { address: BAD_ADDRESS }), 'address.index'],
  ];

  it.each((['in-place', 'existing-output'] as const).flatMap((mode) => LATER.map(([label, bad, field]) => [mode, label, bad, field] as const)))(
    'the batch preflight rejects a later form error before an earlier failing operation runs (%s, %s)',
    async (mode, _, bad, field) => {
      const stale = { op: 'updateViewRuleItem', id: 'v', address: { index: 0, item: { index: 0, text: 'cloud.db' } }, patch: { expression: 'cloud' } };
      expectTransportRejection(await runWrite(FILES, { mutations: [stale, bad] }, mode), FILES, `mutations[1].${field}`, mode);
    },
  );
});

// ---------------------------------------------------------------------------
// Row 14: form, container, editable file, then the rest
// ---------------------------------------------------------------------------

describe('row 14: a container in a read-only file is rejected on its field, after the input form', SLOW, () => {
  const SHARED = `global {
  predicateGroup pg {
    include cloud.api, cloud.db
  }
  dynamicPredicateGroup dg {
    include cloud.api, cloud.db
  }
}
views {
  view sv {
    include cloud.api, cloud.db
  }
}
`;
  const SOURCES: Files = {
    'app/model.c4': 'specification {\n  element e\n  tag hot\n}\nmodel {\n  cloud = e {\n    api = e\n    db = e\n  }\n}\n',
    'shared/rules.c4': SHARED,
  };
  const CONFIGS: Files = { 'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}' };
  const INPUTS: Files = { ...SOURCES, ...CONFIGS };

  async function bound(): Promise<LikeC4Mutator> {
    const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: SOURCES, configs: CONFIGS })).bind('app');
    expect(app.project?.editableFiles).toEqual(['app/model.c4']);
    return app;
  }

  type Input = { op: string; args: Record<string, unknown> };
  const ITEM = { index: 0, item: { index: 0 } };
  const STALE_ITEM = { index: 0, item: { index: 0, text: 'cloud.db' } };

  /** The SDK call, the command flags and the `apply` operation of `input`. */
  function transports(input: Input): { sdk: (m: LikeC4Mutator) => unknown; flags: string[]; mutation: object } {
    const { op, args } = input;
    const value = (key: string): unknown => args[key];
    const sdk = (m: LikeC4Mutator): unknown => {
      const opts = value('before') === undefined ? undefined : { before: value('before') };
      switch (op) {
        case 'addViewRuleItem':
          return m.addViewRuleItem(value('id') as string, value('rule') as never, value('item') as string, opts as never);
        case 'updateViewRuleItem':
          return m.updateViewRuleItem(value('id') as string, value('address') as never, value('patch') as never);
        case 'removeViewRuleItem':
          return m.removeViewRuleItem(value('id') as string, value('address') as never);
        case 'addGlobalRuleItem':
          return m.addGlobalRuleItem(value('type') as never, value('name') as string, value('rule') as never, value('item') as string, opts as never);
        case 'updateGlobalRuleItem':
          return m.updateGlobalRuleItem(value('type') as never, value('name') as string, value('address') as never, value('patch') as never);
        default:
          return m.removeGlobalRuleItem(value('type') as never, value('name') as string, value('address') as never);
      }
    };
    const flags = Object.entries(args).flatMap(([key, v]) => [`--${key}`, typeof v === 'string' || typeof v === 'number' ? String(v) : json(v)]);
    return { sdk, flags, mutation: { op, ...args } };
  }

  const view = (op: string, args: Record<string, unknown>): Input => ({ op, args: { id: 'sv', ...args } });
  const global = (op: string, type: string, args: Record<string, unknown>): Input => ({ op, args: { type, name: type === 'predicateGroup' ? 'pg' : 'dg', ...args } });

  const CONTAINER: Array<[string, Input, string]> = [
    ['add, view, valid addresses', view('addViewRuleItem', { rule: { index: 0 }, item: 'cloud' }), 'rule'],
    ['add, view, a stale rule text', view('addViewRuleItem', { rule: { index: 0, text: 'include cloud' }, item: 'cloud' }), 'rule'],
    ['add, view, a stale before', view('addViewRuleItem', { rule: { index: 0 }, item: 'cloud', before: { index: 0, text: 'cloud.db' } }), 'rule'],
    ['add, view, an undeclared tag in the item', view('addViewRuleItem', { rule: { index: 0 }, item: 'element.tag = #nope' }), 'rule'],
    ['update, view, valid addresses', view('updateViewRuleItem', { address: ITEM, patch: { expression: 'cloud' } }), 'address'],
    ['update, view, a stale item', view('updateViewRuleItem', { address: STALE_ITEM, patch: { expression: 'cloud' } }), 'address'],
    ['update, view, an unresolved reference', view('updateViewRuleItem', { address: ITEM, patch: { expression: 'nope.x' } }), 'address'],
    ['remove, view, valid addresses', view('removeViewRuleItem', { address: ITEM }), 'address'],
    ['remove, view, a stale item', view('removeViewRuleItem', { address: STALE_ITEM }), 'address'],
    ...(['predicateGroup', 'dynamicPredicateGroup'] as const).flatMap((type): Array<[string, Input, string]> => [
      [`add, ${type}, valid addresses`, global('addGlobalRuleItem', type, { rule: { index: 0 }, item: 'cloud' }), 'name'],
      [`add, ${type}, a stale rule text`, global('addGlobalRuleItem', type, { rule: { index: 0, text: 'include cloud' }, item: 'cloud' }), 'name'],
      [`add, ${type}, a stale before`, global('addGlobalRuleItem', type, { rule: { index: 0 }, item: 'cloud', before: { index: 0, text: 'cloud.db' } }), 'name'],
      [`add, ${type}, an undeclared tag in the item`, global('addGlobalRuleItem', type, { rule: { index: 0 }, item: 'element.tag = #nope' }), 'name'],
      [`update, ${type}, valid addresses`, global('updateGlobalRuleItem', type, { address: ITEM, patch: { expression: 'cloud' } }), 'address'],
      [`update, ${type}, a stale item`, global('updateGlobalRuleItem', type, { address: STALE_ITEM, patch: { expression: 'cloud' } }), 'address'],
      [`update, ${type}, an undeclared tag in the expression`, global('updateGlobalRuleItem', type, { address: ITEM, patch: { expression: 'element.tag = #nope' } }), 'address'],
      [`remove, ${type}, valid addresses`, global('removeGlobalRuleItem', type, { address: ITEM }), 'address'],
      [`remove, ${type}, a stale item`, global('removeGlobalRuleItem', type, { address: STALE_ITEM }), 'address'],
    ]),
  ];

  const FORM_FIRST: Array<[string, Input, string]> = [
    ['a where position that is no side', view('updateViewRuleItem', { address: ITEM, patch: { where: { at: [0], add: 'tag is #hot', operator: 'and', position: 'sideways' } } }), 'patch.where.position'],
    ['an empty with style in a dynamic predicate group', global('updateGlobalRuleItem', 'dynamicPredicateGroup', { address: ITEM, patch: { with: { style: {} } } }), 'patch.with.style'],
    ['a rule index from -1', view('addViewRuleItem', { rule: { index: -1 }, item: 'cloud' }), 'rule.index'],
    ['an address index that is a string', view('updateViewRuleItem', { address: { index: 'x', item: { index: 0 } }, patch: { expression: 'cloud' } }), 'address.index'],
    ['an unknown key of the outer address', global('removeGlobalRuleItem', 'predicateGroup', { address: { index: 0, item: { index: 0 }, foo: 1 } }), 'address.foo'],
  ];

  it.each([...CONTAINER, ...FORM_FIRST])('%s → %s', async (_, input, field) => {
    const { sdk, flags, mutation } = transports(input);
    const error = sdkRejection(await bound(), sdk);
    expect(error.field).toBe(field);
    const command = { command: [kebab(input.op), ...flags] };
    for (const mode of ['in-place', 'existing-output'] as const) {
      // The field is the contract; the batch checks the rule address with the released `ruleAddressAt`, whose wording differs.
      const cli = expectTransportRejection(await runWrite(INPUTS, command, mode, ['--project', 'app']), INPUTS, `--${field}`, mode);
      const batch = expectTransportRejection(await runWrite(INPUTS, { mutations: [mutation] }, mode, ['--project', 'app']), INPUTS, `mutations[0].${field}`, mode);
      expect(cli).toBe(batch);
    }
  });

  // A flag carries text: the command gets the string '1', a name no group has or an item text
  // whose container comes next; the SDK and apply get the number, rejected before the container.
  const NOT_TEXT: Array<[string, Input, string, string]> = [
    ['a global add with a name that is no string', global('addGlobalRuleItem', 'predicateGroup', { name: 1, rule: { index: 0 }, item: 'cloud' }), 'name', 'name'],
    ['a view add with an item that is no string', view('addViewRuleItem', { rule: { index: 0 }, item: 1 }), 'item', 'rule'],
    ['a global add with an item that is no string', global('addGlobalRuleItem', 'predicateGroup', { rule: { index: 0 }, item: 1 }), 'item', 'name'],
  ];

  it.each(NOT_TEXT)('%s is rejected on %s in the SDK and apply', async (_, input, field, commandField) => {
    const { sdk, flags, mutation } = transports(input);
    const error = sdkRejection(await bound(), sdk);
    expect(error.field).toBe(field);
    for (const mode of ['in-place', 'existing-output'] as const) {
      expectTransportRejection(await runWrite(INPUTS, { command: [kebab(input.op), ...flags] }, mode, ['--project', 'app']), INPUTS, `--${commandField}`, mode);
      expectTransportRejection(await runWrite(INPUTS, { mutations: [mutation] }, mode, ['--project', 'app']), INPUTS, `mutations[0].${field}`, mode);
    }
  });
});

// ---------------------------------------------------------------------------
// Row 15: batch
// ---------------------------------------------------------------------------

describe('row 15: a batch of item writes', SLOW, () => {
  const A = 'specification {\n  element e\n}\nmodel {\n  cloud = e {\n    api = e\n    db = e\n  }\n}\nviews {\n  view a {\n    include cloud.api, cloud.db\n  }\n}\n';
  const B = 'views {\n  view b {\n    include cloud.api, cloud.db\n  }\n}\n';
  const TWO: Files = { 'a.c4': A, 'b.c4': B };

  it.each(['in-place', 'output'] as const)('a late rejection after item writes on two files writes nothing (%s)', async (mode) => {
    const mutations = [
      { op: 'addViewRuleItem', id: 'a', rule: { index: 0 }, item: 'cloud' },
      { op: 'removeViewRuleItem', id: 'b', address: { index: 0, item: { index: 0 } } },
      { op: 'updateViewRuleItem', id: 'b', address: { index: 0, item: { index: 0, text: 'cloud.api' } }, patch: { expression: 'cloud' } },
    ];
    const outcome = await runWrite(TWO, { mutations }, mode);
    expectTransportRejection(outcome, TWO, 'mutations[2].address.item.text', mode);
    expect(outcome.output).toBeUndefined();
  });

  it.each(['in-place', 'output'] as const)('an address resolves against the state the earlier operations left (%s)', async (mode) => {
    const mutations = [
      { op: 'removeViewRuleItem', id: 'b', address: { index: 0, item: { index: 0 } } },
      { op: 'updateViewRuleItem', id: 'b', address: { index: 0, item: { index: 0 } }, patch: { expression: 'cloud' } },
    ];
    const outcome = await runWrite(TWO, { mutations }, mode);
    expect([outcome.code, outcome.stderr, outcome.stdout]).toEqual([0, '', 'Applied 2 mutation(s) successfully\n']);
    const expected = { ...TWO, 'b.c4': B.replace('include cloud.api, cloud.db', 'include cloud') };
    if (mode === 'in-place') expect(outcome.files).toEqual(expected);
    else {
      expect(outcome.files).toEqual(TWO);
      expect(outcome.output).toEqual(expected);
    }
  });

  it.each(['in-place', 'output'] as const)('the text of the removed item no longer guards index 0 (%s)', async (mode) => {
    const mutations = [
      { op: 'removeViewRuleItem', id: 'b', address: { index: 0, item: { index: 0 } } },
      { op: 'updateViewRuleItem', id: 'b', address: { index: 0, item: { index: 0, text: 'cloud.api' } }, patch: { expression: 'cloud' } },
    ];
    const outcome = await runWrite(TWO, { mutations }, mode);
    expectTransportRejection(outcome, TWO, 'mutations[1].address.item.text', mode);
  });
});

// ---------------------------------------------------------------------------
// Items the parser recovers without an operand (lc4m-61, row 14)
// ---------------------------------------------------------------------------

describe('a where patch of an item recovered without an operand (lc4m-61 row 14)', SLOW, () => {
  const A = 'specification {\n  element e\n}\nmodel {\n  cloud = e\n}\n';
  const ADD = { op: 'addElement', id: 'added', kind: 'e' };
  const ADDED = A.replace('  cloud = e\n', '  cloud = e\n  added = e\n');
  const address = { index: 0, item: { index: 0 } };

  // Each patch would complete its item, the only damage of its file.
  const CASES: Array<{ op: string; damaged: string; input: Record<string, unknown>; flags: string[]; patch: object }> = [
    {
      op: 'updateViewRuleItem',
      damaged: 'views {\n  view v {\n    include * where not\n  }\n}\n',
      input: { id: 'v' },
      flags: ['--id', 'v'],
      patch: { where: null },
    },
    {
      op: 'updateGlobalRuleItem',
      damaged: 'global {\n  predicateGroup pg {\n    include ->\n  }\n}\n',
      input: { type: 'predicateGroup', name: 'pg' },
      flags: ['--type', 'predicateGroup', '--name', 'pg'],
      patch: { expression: '*', where: null },
    },
  ];

  it.each(CASES.flatMap((c) => (['in-place', 'existing-output'] as const).map((mode) => ({ ...c, mode }))))(
    '$op is refused by the command and in a batch, which writes nothing ($mode)',
    async ({ op, damaged, input, flags, patch, mode }) => {
      const files: Files = { 'a.c4': A, 'b.c4': damaged };
      const command = { command: [kebab(op), ...flags, '--address', json(address), '--patch', json(patch)] };
      expectTransportRejection(await runWrite(files, command, mode), files, '--patch.where', mode);

      // The first operation alone is written, so the batch below had something to write.
      const alone = await runWrite(files, { mutations: [ADD] }, mode);
      expect([alone.code, alone.stderr]).toEqual([0, '']);
      if (mode === 'in-place') expect(alone.files).toEqual({ ...files, 'a.c4': ADDED });
      else {
        expect(alone.files).toEqual(files);
        expect(alone.output).toMatchObject({ 'a.c4': ADDED });
      }

      const batch = await runWrite(files, { mutations: [ADD, { op, ...input, address, patch }] }, mode);
      expectTransportRejection(batch, files, 'mutations[1].patch.where', mode);
    },
  );
});
