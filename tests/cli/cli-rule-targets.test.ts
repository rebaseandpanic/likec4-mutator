/**
 * The target operations in the three transports (lc4m-64 INV-5, INV-1,
 * INV-7, SC-005, SC-008; rows 39–42 of the test matrix): the SDK methods,
 * their CLI commands (`add-view-rule-target`, …) and their `apply`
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
  const root = mkdtempSync(join(tmpdir(), 'lc4m-cli-rule-targets-'));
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

/** The SDK's rejection of `write`: its field and detail; nothing changes. */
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

const json = (value: unknown): string => JSON.stringify(value);

/** A target operation: its name and its fields under their SDK names. */
interface Input {
  op: string;
  args: Record<string, unknown>;
}

/** The SDK call, the command flags and the `apply` operation of `input`; `id` may be given as `--view-address` for an unnamed view. */
function transports(input: Input): { sdk: (m: LikeC4Mutator) => unknown; flags: string[]; mutation: object } {
  const { op, args } = input;
  const v = (key: string): never => args[key] as never;
  const opts = args.before === undefined ? undefined : ({ before: args.before } as never);
  const sdk = (m: LikeC4Mutator): unknown => {
    switch (op) {
      case 'addViewRuleTarget':
        return m.addViewRuleTarget(v('id'), v('rule'), v('target'), opts);
      case 'updateViewRuleTarget':
        return m.updateViewRuleTarget(v('id'), v('address'), v('target'));
      case 'removeViewRuleTarget':
        return m.removeViewRuleTarget(v('id'), v('address'));
      case 'addViewsBlockStyleTarget':
        return m.addViewsBlockStyleTarget(v('block'), v('style'), v('target'), opts);
      case 'updateViewsBlockStyleTarget':
        return m.updateViewsBlockStyleTarget(v('block'), v('address'), v('target'));
      case 'removeViewsBlockStyleTarget':
        return m.removeViewsBlockStyleTarget(v('block'), v('address'));
      case 'addGlobalTarget':
        return m.addGlobalTarget(v('type'), v('name'), v('at'), v('target'), opts);
      case 'updateGlobalTarget':
        return m.updateGlobalTarget(v('type'), v('name'), v('address'), v('target'));
      case 'removeGlobalTarget':
        return m.removeGlobalTarget(v('type'), v('name'), v('address'));
      default:
        throw new Error(`test: no target operation ${op}`);
    }
  };
  const flags = Object.entries(args).flatMap(([key, value]) =>
    key === 'id' && typeof value === 'object' ? ['--view-address', json(value)] : [`--${key}`, typeof value === 'string' ? value : json(value)],
  );
  return { sdk, flags: [kebab(op), ...flags], mutation: { op, ...args } };
}

// ---------------------------------------------------------------------------
// Row 39: one input, three transports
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
  style gs cloud.api, cloud.db {
    color red
  }
  styleGroup sg {
    style cloud {
      color red
    }
    style cloud.api, cloud.db {
      color green
    }
  }
}
views {
  style cloud.api, cloud.db {
    color amber
  }
  view v of cloud {
    include *
    style cloud.api, cloud.db {
      color blue
    }
  }
  view {
    include *
    style cloud.api, cloud.db {
      color indigo
    }
  }
}
`;
const FILES: Files = { 'model.c4': MODEL };

/** The lists of `MODEL`, each by a text that occurs once. */
const LISTS = {
  view: '    style cloud.api, cloud.db {\n      color blue',
  unnamed: '    style cloud.api, cloud.db {\n      color indigo',
  block: '  style cloud.api, cloud.db {\n    color amber',
  globalStyle: '  style gs cloud.api, cloud.db {',
  styleGroup: '    style cloud.api, cloud.db {\n      color green',
} as const;

/** `MODEL` with the targets `cloud.api, cloud.db` of the list `list` reading `targets`. */
function edited(list: keyof typeof LISTS, targets: string): Files {
  const old = LISTS[list];
  if (MODEL.split(old).length !== 2) throw new Error(`test: '${old}' does not occur once`);
  return { 'model.c4': MODEL.replace(old, old.replace('cloud.api, cloud.db', targets)) };
}

const UNNAMED = { file: 'model.c4', occurrence: 1 };
const BLOCK = { file: 'model.c4', index: 0 };

const CASES: Array<[string, Input, Files]> = [
  [
    'addViewRuleTarget before an addressed target',
    { op: 'addViewRuleTarget', args: { id: 'v', rule: { index: 1 }, target: 'cloud', before: { index: 1, text: 'cloud.db' } } },
    edited('view', 'cloud.api, cloud, cloud.db'),
  ],
  [
    'updateViewRuleTarget of an unnamed view',
    { op: 'updateViewRuleTarget', args: { id: UNNAMED, address: { index: 1, target: { index: 1, text: 'cloud.db' } }, target: 'cloud.*' } },
    edited('unnamed', 'cloud.api, cloud.*'),
  ],
  [
    'removeViewRuleTarget',
    { op: 'removeViewRuleTarget', args: { id: 'v', address: { index: 1, target: { index: 0, text: 'cloud.api' } } } },
    edited('view', 'cloud.db'),
  ],
  [
    'addViewsBlockStyleTarget before the first target',
    { op: 'addViewsBlockStyleTarget', args: { block: BLOCK, style: { index: 0 }, target: 'cloud', before: { index: 0, text: 'cloud.api' } } },
    edited('block', 'cloud, cloud.api, cloud.db'),
  ],
  [
    'updateViewsBlockStyleTarget',
    { op: 'updateViewsBlockStyleTarget', args: { block: BLOCK, address: { index: 0, target: { index: 1 } }, target: 'cloud' } },
    edited('block', 'cloud.api, cloud'),
  ],
  [
    'removeViewsBlockStyleTarget',
    { op: 'removeViewsBlockStyleTarget', args: { block: BLOCK, address: { index: 0, target: { index: 1, text: 'cloud.db' } } } },
    edited('block', 'cloud.api'),
  ],
  [
    'addGlobalTarget to the second style of a style group, without before',
    { op: 'addGlobalTarget', args: { type: 'styleGroup', name: 'sg', at: { index: 1 }, target: 'cloud' } },
    edited('styleGroup', 'cloud.api, cloud.db, cloud'),
  ],
  [
    'addGlobalTarget to a global style at {} before an addressed target',
    { op: 'addGlobalTarget', args: { type: 'style', name: 'gs', at: {}, target: 'cloud', before: { index: 1, text: 'cloud.db' } } },
    edited('globalStyle', 'cloud.api, cloud, cloud.db'),
  ],
  [
    'updateGlobalTarget of a global style',
    { op: 'updateGlobalTarget', args: { type: 'style', name: 'gs', address: { target: { index: 0, text: 'cloud.api' } }, target: 'cloud' } },
    edited('globalStyle', 'cloud, cloud.db'),
  ],
  [
    'removeGlobalTarget of the second style of a style group',
    { op: 'removeGlobalTarget', args: { type: 'styleGroup', name: 'sg', address: { index: 1, target: { index: 0 } } } },
    edited('styleGroup', 'cloud.db'),
  ],
];

describe('row 39: one input, the same write in the SDK, the CLI and apply', SLOW, () => {
  it.each(CASES)('%s', async (_, input, expected) => {
    const { sdk, flags, mutation } = transports(input);
    const m = LikeC4Mutator.fromFiles(FILES);
    expect(sdk(m)).toEqual({ changedFiles: ['model.c4'] });
    expect(m.serialize()).toEqual(expected);

    const command = { command: flags };
    const inPlace = await runWrite(FILES, command, 'in-place');
    expect([inPlace.code, inPlace.stderr, inPlace.stdout]).toEqual([0, '', `${input.op}: done\n`]);
    expect(inPlace.files).toEqual(expected);
    expect(inPlace.output).toBeUndefined();

    const toOutput = await runWrite(FILES, command, 'output');
    expect([toOutput.code, toOutput.stderr, toOutput.stdout]).toEqual([0, '', `${input.op}: done\n`]);
    expect(toOutput.files).toEqual(FILES);
    expect(toOutput.output).toEqual(expected);

    const asJson = await runWrite(FILES, command, 'in-place', ['--json']);
    expect([asJson.code, asJson.stderr]).toEqual([0, '']);
    expect(JSON.parse(asJson.stdout)).toStrictEqual({ operation: input.op, result: { changedFiles: ['model.c4'] } });
    expect(asJson.files).toEqual(expected);

    const batch = { mutations: [mutation] };
    const applied = await runWrite(FILES, batch, 'in-place');
    expect([applied.code, applied.stderr, applied.stdout]).toEqual([0, '', 'Applied 1 mutation(s) successfully\n']);
    expect(applied.files).toEqual(expected);

    const appliedToOutput = await runWrite(FILES, batch, 'output');
    expect([appliedToOutput.code, appliedToOutput.stderr, appliedToOutput.stdout]).toEqual([0, '', 'Applied 1 mutation(s) successfully\n']);
    expect(appliedToOutput.files).toEqual(FILES);
    expect(appliedToOutput.output).toEqual(expected);
  });

  it('prints an empty changedFiles for a no-op with --json', async () => {
    const input: Input = { op: 'updateViewRuleTarget', args: { id: 'v', address: { index: 1, target: { index: 0 } }, target: 'cloud.api' } };
    const { sdk, flags } = transports(input);
    expect(sdk(LikeC4Mutator.fromFiles(FILES))).toEqual({ changedFiles: [] });
    const outcome = await runWrite(FILES, { command: flags }, 'in-place', ['--json']);
    expect([outcome.code, outcome.stderr]).toEqual([0, '']);
    expect(JSON.parse(outcome.stdout)).toStrictEqual({ operation: 'updateViewRuleTarget', result: { changedFiles: [] } });
    expect(outcome.files).toEqual(FILES);
  });

  const REJECTED: Array<[string, Input, string]> = [
    ['addViewRuleTarget with a stale before', { op: 'addViewRuleTarget', args: { id: 'v', rule: { index: 1 }, target: 'cloud', before: { index: 1, text: 'cloud.api' } } }, 'before.text'],
    ['updateViewRuleTarget with a stale target', { op: 'updateViewRuleTarget', args: { id: 'v', address: { index: 1, target: { index: 0, text: 'cloud.db' } }, target: 'cloud' } }, 'address.target.text'],
    ['removeViewRuleTarget of a target index out of range', { op: 'removeViewRuleTarget', args: { id: 'v', address: { index: 1, target: { index: 2 } } } }, 'address.target.index'],
    ['addViewsBlockStyleTarget with a stale before', { op: 'addViewsBlockStyleTarget', args: { block: BLOCK, style: { index: 0 }, target: 'cloud', before: { index: 0, text: 'cloud.db' } } }, 'before.text'],
    ['updateViewsBlockStyleTarget with a stale target', { op: 'updateViewsBlockStyleTarget', args: { block: BLOCK, address: { index: 0, target: { index: 1, text: 'cloud.api' } }, target: 'cloud' } }, 'address.target.text'],
    ['removeViewsBlockStyleTarget of a target index out of range', { op: 'removeViewsBlockStyleTarget', args: { block: BLOCK, address: { index: 0, target: { index: 2 } } } }, 'address.target.index'],
    ['addGlobalTarget with a stale before', { op: 'addGlobalTarget', args: { type: 'styleGroup', name: 'sg', at: { index: 1 }, target: 'cloud', before: { index: 0, text: 'cloud.db' } } }, 'before.text'],
    ['updateGlobalTarget with a stale target', { op: 'updateGlobalTarget', args: { type: 'style', name: 'gs', address: { target: { index: 1, text: 'cloud.api' } }, target: 'cloud' } }, 'address.target.text'],
    ['removeGlobalTarget of a target index out of range', { op: 'removeGlobalTarget', args: { type: 'styleGroup', name: 'sg', address: { index: 1, target: { index: 2 } } } }, 'address.target.index'],
    ['updateGlobalTarget with a stale style of a style group', { op: 'updateGlobalTarget', args: { type: 'styleGroup', name: 'sg', address: { index: 1, text: 'style nope', target: { index: 0 } }, target: 'cloud' } }, 'address.text'],
    ['removeGlobalTarget with a stale style of a style group', { op: 'removeGlobalTarget', args: { type: 'styleGroup', name: 'sg', address: { index: 1, text: 'style nope', target: { index: 0 } } } }, 'address.text'],
  ];

  it.each(REJECTED)('%s: rejected on the same nested field in each transport', async (_, input, field) => {
    const { sdk, flags, mutation } = transports(input);
    const error = sdkRejection(LikeC4Mutator.fromFiles(FILES), sdk);
    expect(error.field).toBe(field);
    for (const mode of ['in-place', 'existing-output'] as const) {
      expect(expectTransportRejection(await runWrite(FILES, { command: flags }, mode), FILES, `--${field}`, mode)).toBe(`${error.detail}\n`);
      expect(expectTransportRejection(await runWrite(FILES, { mutations: [mutation] }, mode), FILES, `mutations[0].${field}`, mode)).toBe(`${error.detail}\n`);
    }
  });
});

// ---------------------------------------------------------------------------
// Row 40: one form check in the three transports
// ---------------------------------------------------------------------------

describe('row 40: a target input form is rejected on the same field in the SDK, the CLI and apply', SLOW, () => {
  const FORMS: Array<[string, Input, string]> = [
    ['a style group at without an index', { op: 'addGlobalTarget', args: { type: 'styleGroup', name: 'sg', at: { text: 'x' }, target: 'cloud' } }, 'at.index'],
    ['a global style at with an index', { op: 'addGlobalTarget', args: { type: 'style', name: 'gs', at: { index: 0 }, target: 'cloud' } }, 'at'],
    ['a style group at index that is a string', { op: 'addGlobalTarget', args: { type: 'styleGroup', name: 'sg', at: { index: 'x' }, target: 'cloud' } }, 'at.index'],
    ['a type without targets', { op: 'addGlobalTarget', args: { type: 'predicateGroup', name: 'sg', at: {}, target: 'cloud' } }, 'type'],
    ['a target index from -1', { op: 'updateViewRuleTarget', args: { id: 'v', address: { index: 1, target: { index: -1 } }, target: 'cloud' } }, 'address.target.index'],
    ['a target text that is a number', { op: 'removeViewsBlockStyleTarget', args: { block: BLOCK, address: { index: 0, target: { index: 0, text: 1 } } } }, 'address.target.text'],
    ['an empty name of an add', { op: 'addGlobalTarget', args: { type: 'style', name: '', at: {}, target: 'cloud' } }, 'name'],
    ['an empty name of an update', { op: 'updateGlobalTarget', args: { type: 'style', name: '', address: { target: { index: 0 } }, target: 'cloud' } }, 'name'],
    ['an empty name of a remove', { op: 'removeGlobalTarget', args: { type: 'styleGroup', name: '', address: { index: 1, target: { index: 0 } } } }, 'name'],
    ['an unknown key of the before of a view rule add', { op: 'addViewRuleTarget', args: { id: 'v', rule: { index: 1 }, target: 'cloud', before: { index: 0, foo: 1 } } }, 'before.foo'],
    ['an unknown key of the before of a views block add', { op: 'addViewsBlockStyleTarget', args: { block: BLOCK, style: { index: 0 }, target: 'cloud', before: { index: 0, foo: 1 } } }, 'before.foo'],
    ['an unknown key of the before of a global add', { op: 'addGlobalTarget', args: { type: 'style', name: 'gs', at: {}, target: 'cloud', before: { index: 0, foo: 1 } } }, 'before.foo'],
    ['an unknown key of the outer address of a view rule remove', { op: 'removeViewRuleTarget', args: { id: 'v', address: { index: 1, foo: 1, target: { index: 0 } } } }, 'address.foo'],
    ['an unknown key of the outer address of a views block update', { op: 'updateViewsBlockStyleTarget', args: { block: BLOCK, address: { index: 0, foo: 1, target: { index: 0 } }, target: 'cloud' } }, 'address.foo'],
    ['an unknown key of the outer address of a views block remove', { op: 'removeViewsBlockStyleTarget', args: { block: BLOCK, address: { index: 0, foo: 1, target: { index: 0 } } } }, 'address.foo'],
    ['a style index from -1 of a style group update', { op: 'updateGlobalTarget', args: { type: 'styleGroup', name: 'sg', address: { index: -1, target: { index: 0 } }, target: 'cloud' } }, 'address.index'],
  ];

  it.each(FORMS)('%s', async (_, input, field) => {
    const { sdk, flags, mutation } = transports(input);
    const error = sdkRejection(LikeC4Mutator.fromFiles(FILES), sdk);
    expect(error.field).toBe(field);
    expect(expectTransportRejection(await runWrite(FILES, { command: flags }, 'in-place'), FILES, `--${field}`, 'in-place')).toBe(`${error.detail}\n`);
    expect(expectTransportRejection(await runWrite(FILES, { mutations: [mutation] }, 'in-place'), FILES, `mutations[0].${field}`, 'in-place')).toBe(`${error.detail}\n`);
  });

  // A later operation with a form error, one per form check of each target operation.
  const BAD_BLOCK = { file: 'model.c4', index: -1 };
  const BAD_ADDRESS = { index: -1, target: { index: 0 } };
  const LATER: Array<[string, object, string]> = [
    ['addGlobalTarget, a style group at without an index', { op: 'addGlobalTarget', type: 'styleGroup', name: 'sg', at: { text: 'x' }, target: 'cloud' }, 'at.index'],
    ['addViewRuleTarget, a rule index from -1', { op: 'addViewRuleTarget', id: 'v', rule: { index: -1 }, target: 'cloud' }, 'rule.index'],
    ['addViewRuleTarget, a target that is a number', { op: 'addViewRuleTarget', id: 'v', rule: { index: 1 }, target: 1 }, 'target'],
    ['addViewRuleTarget, a before index from -1', { op: 'addViewRuleTarget', id: 'v', rule: { index: 1 }, target: 'cloud', before: { index: -1 } }, 'before.index'],
    ['updateViewRuleTarget, a rule index from -1', { op: 'updateViewRuleTarget', id: 'v', address: BAD_ADDRESS, target: 'cloud' }, 'address.index'],
    ['updateViewRuleTarget, a target that is a number', { op: 'updateViewRuleTarget', id: 'v', address: { index: 1, target: { index: 0 } }, target: 1 }, 'target'],
    ['removeViewRuleTarget, a rule index from -1', { op: 'removeViewRuleTarget', id: 'v', address: BAD_ADDRESS }, 'address.index'],
    ['addViewsBlockStyleTarget, a block index from -1', { op: 'addViewsBlockStyleTarget', block: BAD_BLOCK, style: { index: 0 }, target: 'cloud' }, 'block.index'],
    ['addViewsBlockStyleTarget, a target that is a number', { op: 'addViewsBlockStyleTarget', block: BLOCK, style: { index: 0 }, target: 1 }, 'target'],
    ['addViewsBlockStyleTarget, a before index from -1', { op: 'addViewsBlockStyleTarget', block: BLOCK, style: { index: 0 }, target: 'cloud', before: { index: -1 } }, 'before.index'],
    ['updateViewsBlockStyleTarget, a block index from -1', { op: 'updateViewsBlockStyleTarget', block: BAD_BLOCK, address: { index: 0, target: { index: 0 } }, target: 'cloud' }, 'block.index'],
    ['updateViewsBlockStyleTarget, a style index from -1', { op: 'updateViewsBlockStyleTarget', block: BLOCK, address: BAD_ADDRESS, target: 'cloud' }, 'address.index'],
    ['updateViewsBlockStyleTarget, a target that is a number', { op: 'updateViewsBlockStyleTarget', block: BLOCK, address: { index: 0, target: { index: 0 } }, target: 1 }, 'target'],
    ['removeViewsBlockStyleTarget, a block index from -1', { op: 'removeViewsBlockStyleTarget', block: BAD_BLOCK, address: { index: 0, target: { index: 0 } } }, 'block.index'],
    ['removeViewsBlockStyleTarget, a style index from -1', { op: 'removeViewsBlockStyleTarget', block: BLOCK, address: BAD_ADDRESS }, 'address.index'],
    ['addGlobalTarget, an empty name', { op: 'addGlobalTarget', type: 'style', name: '', at: {}, target: 'cloud' }, 'name'],
    ['addGlobalTarget, a target that is a number', { op: 'addGlobalTarget', type: 'style', name: 'gs', at: {}, target: 1 }, 'target'],
    ['addGlobalTarget, a before index from -1', { op: 'addGlobalTarget', type: 'style', name: 'gs', at: {}, target: 'cloud', before: { index: -1 } }, 'before.index'],
    ['updateGlobalTarget, an empty name', { op: 'updateGlobalTarget', type: 'style', name: '', address: { target: { index: 0 } }, target: 'cloud' }, 'name'],
    ['updateGlobalTarget, a target that is a number', { op: 'updateGlobalTarget', type: 'style', name: 'gs', address: { target: { index: 0 } }, target: 1 }, 'target'],
    ['removeGlobalTarget, an empty name', { op: 'removeGlobalTarget', type: 'styleGroup', name: '', address: { index: 1, target: { index: 0 } } }, 'name'],
  ];

  it.each((['in-place', 'existing-output'] as const).flatMap((mode) => LATER.map(([label, bad, field]) => [mode, label, bad, field] as const)))(
    'the batch preflight rejects a later form error before an earlier failing operation runs (%s, %s)',
    async (mode, _, bad, field) => {
      const stale = { op: 'updateGlobalTarget', type: 'styleGroup', name: 'sg', address: { index: 1, target: { index: 0, text: 'cloud.db' } }, target: 'cloud' };
      expectTransportRejection(await runWrite(FILES, { mutations: [stale, bad] }, mode), FILES, `mutations[1].${field}`, mode);
    },
  );
});

// ---------------------------------------------------------------------------
// Row 41: form, container, editable file, then the rest
// ---------------------------------------------------------------------------

describe('row 41: a target list in a read-only file is rejected on its field, after the input form', SLOW, () => {
  const SHARED = `global {
  style gs cloud.api, cloud.db {
    color red
  }
  styleGroup sg {
    style cloud.api, cloud.db {
      color green
    }
  }
}
views {
  style cloud.api, cloud.db {
    color amber
  }
  view sv {
    include *
    style cloud.api, cloud.db {
      color blue
    }
  }
}
`;
  const SOURCES: Files = {
    'app/model.c4': 'specification {\n  element e\n  tag hot\n}\nmodel {\n  cloud = e {\n    api = e\n    db = e\n  }\n}\n',
    'shared/rules.c4': SHARED,
  };
  const CONFIGS: Files = { 'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}' };
  const INPUTS: Files = { ...SOURCES, ...CONFIGS };
  const SHARED_BLOCK = { file: 'shared/rules.c4', index: 0 };

  async function bound(): Promise<LikeC4Mutator> {
    const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: SOURCES, configs: CONFIGS })).bind('app');
    expect(app.project?.editableFiles).toEqual(['app/model.c4']);
    return app;
  }

  const TARGET = { index: 1, target: { index: 0 } };
  const STALE = { index: 1, target: { index: 0, text: 'cloud.db' } };
  const block = (op: string, args: Record<string, unknown>): Input => ({ op, args: { block: SHARED_BLOCK, ...args } });
  const view = (op: string, args: Record<string, unknown>): Input => ({ op, args: { id: 'sv', ...args } });
  const global = (op: string, type: 'style' | 'styleGroup', args: Record<string, unknown>): Input => ({ op, args: { type, name: type === 'style' ? 'gs' : 'sg', ...args } });
  /** The list address of a global definition, with `rest` */
  const at = (type: 'style' | 'styleGroup', rest: Record<string, unknown> = {}): Record<string, unknown> => (type === 'style' ? rest : { index: 0, ...rest });

  const CONTAINER: Array<[string, Input, string]> = [
    ['add, views block, a block index out of range', { op: 'addViewsBlockStyleTarget', args: { block: { file: 'shared/rules.c4', index: 5 }, style: { index: 0 }, target: 'cloud' } }, 'block.file'],
    ['add, views block, a stale style', block('addViewsBlockStyleTarget', { style: { index: 0, text: 'style cloud' }, target: 'cloud' }), 'block.file'],
    ['add, views block, an unresolved target', block('addViewsBlockStyleTarget', { style: { index: 0 }, target: 'nope.x' }), 'block.file'],
    ['update, views block, a stale target', block('updateViewsBlockStyleTarget', { address: { index: 0, target: { index: 0, text: 'cloud.db' } }, target: 'cloud' }), 'block.file'],
    ['update, views block, an undeclared tag', block('updateViewsBlockStyleTarget', { address: { index: 0, target: { index: 0 } }, target: 'element.tag = #nope' }), 'block.file'],
    ['remove, views block, valid addresses', block('removeViewsBlockStyleTarget', { address: { index: 0, target: { index: 0 } } }), 'block.file'],
    ['add, view, valid addresses', view('addViewRuleTarget', { rule: { index: 1 }, target: 'cloud' }), 'rule'],
    ['add, view, a stale before', view('addViewRuleTarget', { rule: { index: 1 }, target: 'cloud', before: { index: 0, text: 'cloud.db' } }), 'rule'],
    ['add, view, an unresolved target', view('addViewRuleTarget', { rule: { index: 1 }, target: 'nope.x' }), 'rule'],
    ['update, view, valid addresses', view('updateViewRuleTarget', { address: TARGET, target: 'cloud' }), 'address'],
    ['update, view, a stale target', view('updateViewRuleTarget', { address: STALE, target: 'cloud' }), 'address'],
    ['update, view, an undeclared tag', view('updateViewRuleTarget', { address: TARGET, target: 'element.tag = #nope' }), 'address'],
    ['remove, view, a stale target', view('removeViewRuleTarget', { address: STALE }), 'address'],
    ...(['style', 'styleGroup'] as const).flatMap((type): Array<[string, Input, string]> => [
      [`add, ${type}, valid addresses`, global('addGlobalTarget', type, { at: at(type), target: 'cloud' }), 'name'],
      [`add, ${type}, a stale before`, global('addGlobalTarget', type, { at: at(type), target: 'cloud', before: { index: 0, text: 'cloud.db' } }), 'name'],
      [`add, ${type}, an unresolved target`, global('addGlobalTarget', type, { at: at(type), target: 'nope.x' }), 'name'],
      [`update, ${type}, a stale target`, global('updateGlobalTarget', type, { address: at(type, { target: { index: 0, text: 'cloud.db' } }), target: 'cloud' }), 'address'],
      [`update, ${type}, an undeclared tag`, global('updateGlobalTarget', type, { address: at(type, { target: { index: 0 } }), target: 'element.tag = #nope' }), 'address'],
      [`remove, ${type}, valid addresses`, global('removeGlobalTarget', type, { address: at(type, { target: { index: 0 } }) }), 'address'],
    ]),
    ['add, styleGroup, a stale at', global('addGlobalTarget', 'styleGroup', { at: { index: 0, text: 'style cloud' }, target: 'cloud' }), 'name'],
  ];

  const FORM_FIRST: Array<[string, Input, string]> = [
    ['a block index from -1', { op: 'addViewsBlockStyleTarget', args: { block: { file: 'shared/rules.c4', index: -1 }, style: { index: 0 }, target: 'cloud' } }, 'block.index'],
    ['a block without an index', { op: 'removeViewsBlockStyleTarget', args: { block: { file: 'shared/rules.c4' }, address: { index: 0, target: { index: 0 } } } }, 'block.index'],
    ['an unknown key of the block', { op: 'updateViewsBlockStyleTarget', args: { block: { file: 'shared/rules.c4', index: 0, foo: 1 }, address: { index: 0, target: { index: 0 } }, target: 'cloud' } }, 'block.foo'],
    ['a rule index from -1', view('addViewRuleTarget', { rule: { index: -1 }, target: 'cloud' }), 'rule.index'],
    ['a style index that is a string', block('addViewsBlockStyleTarget', { style: { index: 'x' }, target: 'cloud' }), 'style.index'],
    ['an unknown key of the outer address', view('updateViewRuleTarget', { address: { ...TARGET, foo: 1 }, target: 'cloud' }), 'address.foo'],
    ['a style group at without an index', global('addGlobalTarget', 'styleGroup', { at: { text: 'x' }, target: 'cloud' }), 'at.index'],
    ['a target index from -1', global('removeGlobalTarget', 'style', { address: { target: { index: -1 } } }), 'address.target.index'],
  ];

  it.each([...CONTAINER, ...FORM_FIRST])('%s → %s', async (_, input, field) => {
    const { sdk, flags, mutation } = transports(input);
    const error = sdkRejection(await bound(), sdk);
    expect(error.field).toBe(field);
    for (const mode of ['in-place', 'existing-output'] as const) {
      const cli = expectTransportRejection(await runWrite(INPUTS, { command: flags }, mode, ['--project', 'app']), INPUTS, `--${field}`, mode);
      const batch = expectTransportRejection(await runWrite(INPUTS, { mutations: [mutation] }, mode, ['--project', 'app']), INPUTS, `mutations[0].${field}`, mode);
      expect(cli).toBe(`${error.detail}\n`);
      expect(batch).toBe(`${error.detail}\n`);
    }
  });

  // A flag carries text: the command gets the string '1', whose container comes next;
  // the SDK and apply get the number, rejected on target before the container.
  const NOT_TEXT: Array<[string, Input, string]> = [
    ['add, view', view('addViewRuleTarget', { rule: { index: 1 }, target: 1 }), 'rule'],
    ['update, view', view('updateViewRuleTarget', { address: TARGET, target: 1 }), 'address'],
    ['add, views block', block('addViewsBlockStyleTarget', { style: { index: 0 }, target: 1 }), 'block.file'],
    ['update, views block', block('updateViewsBlockStyleTarget', { address: { index: 0, target: { index: 0 } }, target: 1 }), 'block.file'],
    ['add, styleGroup', global('addGlobalTarget', 'styleGroup', { at: at('styleGroup'), target: 1 }), 'name'],
    ['update, styleGroup', global('updateGlobalTarget', 'styleGroup', { address: at('styleGroup', { target: { index: 0 } }), target: 1 }), 'address'],
  ];

  it.each(NOT_TEXT)('%s: a target that is no string is rejected on target in the SDK and apply', async (_, input, commandField) => {
    const { sdk, flags, mutation } = transports(input);
    expect(sdkRejection(await bound(), sdk).field).toBe('target');
    for (const mode of ['in-place', 'existing-output'] as const) {
      expectTransportRejection(await runWrite(INPUTS, { command: flags }, mode, ['--project', 'app']), INPUTS, `--${commandField}`, mode);
      expectTransportRejection(await runWrite(INPUTS, { mutations: [mutation] }, mode, ['--project', 'app']), INPUTS, 'mutations[0].target', mode);
    }
  });
});

// ---------------------------------------------------------------------------
// Row 42: batch
// ---------------------------------------------------------------------------

describe('row 42: a batch of target writes', SLOW, () => {
  const A = 'specification {\n  element e\n}\nmodel {\n  cloud = e {\n    api = e\n    db = e\n  }\n}\nviews {\n  view a {\n    include *\n    style cloud.api, cloud.db {\n      color red\n    }\n  }\n}\n';
  const B = 'views {\n  view b {\n    include *\n    style cloud.api, cloud.db {\n      color green\n    }\n  }\n}\n';
  const TWO: Files = { 'a.c4': A, 'b.c4': B };

  it.each(['in-place', 'output'] as const)('a late rejection after target writes on two files writes nothing (%s)', async (mode) => {
    const mutations = [
      { op: 'addViewRuleTarget', id: 'a', rule: { index: 1 }, target: 'cloud' },
      { op: 'removeViewRuleTarget', id: 'b', address: { index: 1, target: { index: 0 } } },
      { op: 'updateViewRuleTarget', id: 'b', address: { index: 1, target: { index: 0, text: 'cloud.api' } }, target: 'cloud' },
    ];
    const outcome = await runWrite(TWO, { mutations }, mode);
    expectTransportRejection(outcome, TWO, 'mutations[2].address.target.text', mode);
    expect(outcome.output).toBeUndefined();
  });

  it.each(['in-place', 'output'] as const)('an address resolves against the state the earlier operations left (%s)', async (mode) => {
    const mutations = [
      { op: 'removeViewRuleTarget', id: 'b', address: { index: 1, target: { index: 0 } } },
      { op: 'updateViewRuleTarget', id: 'b', address: { index: 1, target: { index: 0 } }, target: 'cloud' },
    ];
    const outcome = await runWrite(TWO, { mutations }, mode);
    expect([outcome.code, outcome.stderr, outcome.stdout]).toEqual([0, '', 'Applied 2 mutation(s) successfully\n']);
    const expected = { ...TWO, 'b.c4': B.replace('style cloud.api, cloud.db {', 'style cloud {') };
    if (mode === 'in-place') expect(outcome.files).toEqual(expected);
    else {
      expect(outcome.files).toEqual(TWO);
      expect(outcome.output).toEqual(expected);
    }
  });

  it.each(['in-place', 'output'] as const)('the text of the removed target no longer guards index 0 (%s)', async (mode) => {
    const mutations = [
      { op: 'removeViewRuleTarget', id: 'b', address: { index: 1, target: { index: 0 } } },
      { op: 'updateViewRuleTarget', id: 'b', address: { index: 1, target: { index: 0, text: 'cloud.api' } }, target: 'cloud' },
    ];
    const outcome = await runWrite(TWO, { mutations }, mode);
    expectTransportRejection(outcome, TWO, 'mutations[1].address.target.text', mode);
  });
});
