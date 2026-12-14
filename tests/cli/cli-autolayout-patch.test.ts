/**
 * The transport of the `autoLayout` patch of `updateViewRule` (lc4m-64
 * US-7, INV-5; row 56 of the test matrix): `update-view-rule` and `apply`
 * write the files the SDK writes, with the released output of the command;
 * a rejection names one field in the SDK, the CLI and `apply`; the other
 * rule updates reject the kind on their released field.
 *
 * Expected values: the files the SDK writes for the same input, the
 * released output lines of the commands, and the field paths of US-7.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { InvalidWriteError, LikeC4Mutator } from '../../src/index.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const FILES: Files = {
  'm.c4': `specification {
  element service
}
model {
  a = service
  b = service
}
global {
  styleGroup sg {
    style a {
      color red
    }
  }
}
views {
  style a {
    color green
  }
  view v {
    include *
    autoLayout TopBottom // spacing
    group 'a
b' {
      include b
    }
  }
}
`,
};
const BLOCK = { file: 'm.c4', index: 0 };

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
  for (const [name, text] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, 'utf-8');
  }
}

interface Outcome {
  code: number;
  stdout: string;
  stderr: string;
  files: Files;
  output: Files | undefined;
}

type Write = { command: readonly string[] } | { mutations: readonly object[] };

/** A command or an `apply` batch on a fresh copy of `FILES`, in place or into a new `--output` directory. */
async function runWrite(write: Write, toOutput: boolean): Promise<Outcome> {
  const root = mkdtempSync(join(tmpdir(), 'lc4m-autolayout-patch-'));
  try {
    const dir = join(root, 'sources');
    writeTree(dir, FILES);
    const output = join(root, 'output');
    const scope = ['--dir', dir, ...(toOutput ? ['--output', output] : [])];
    let stdout = '';
    let stderr = '';
    const program = buildProgram({ stdout: { write: (s: string) => (stdout += s) }, stderr: { write: (s: string) => (stderr += s) } });
    let code: number;
    if ('command' in write) {
      const [command, ...flags] = write.command;
      code = await program.run([command!, ...scope, ...flags]);
    } else {
      const path = join(root, 'mutations.json');
      writeFileSync(path, JSON.stringify({ mutations: write.mutations }), 'utf-8');
      code = await program.run(['apply', ...scope, '--mutations', path, ...(toOutput ? [] : ['--in-place'])]);
    }
    return { code, stdout, stderr, files: readTree(dir), output: existsSync(output) ? readTree(output) : undefined };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** The field of the `InvalidWriteError` `write` throws, with nothing changed. */
function sdkField(write: (m: LikeC4Mutator) => unknown): string {
  const m = LikeC4Mutator.fromFiles(FILES);
  let error: unknown;
  try {
    write(m);
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(m.serialize()).toEqual(FILES);
  return (error as InvalidWriteError).field;
}

/** A rejection in the CLI or `apply`: code 1, empty stdout, the error naming `prefix`, no file written. */
async function expectRefused(write: Write, prefix: string, detail?: string): Promise<void> {
  for (const toOutput of [false, true]) {
    const outcome = await runWrite(write, toOutput);
    expect([outcome.code, outcome.stdout]).toEqual([1, '']);
    expect(outcome.stderr.startsWith(`Error: ${prefix}: `), outcome.stderr).toBe(true);
    if (detail !== undefined) expect(outcome.stderr).toBe(`Error: ${prefix}: ${detail}\n`);
    expect(outcome.files).toEqual(FILES);
    expect(outcome.output).toBeUndefined();
  }
}

describe('row 56: the autoLayout patch in the three transports', SLOW, () => {
  const ADDRESS = { index: 1 };
  const PATCH = { kind: 'autoLayout', direction: 'LeftRight', rankSep: 100, nodeSep: 40, routing: 'ortho' } as const;

  it('update-view-rule and apply write the files the SDK writes, with the released output', async () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expect(m.updateViewRule('v', ADDRESS, PATCH)).toEqual({ changedFiles: ['m.c4'] });
    const expected = m.serialize();
    expect(expected['m.c4']).toBe(FILES['m.c4']!.replace('autoLayout TopBottom // spacing', 'autoLayout LeftRight 100 40 ortho // spacing'));

    const args = ['update-view-rule', '--id', 'v', '--address', JSON.stringify(ADDRESS), '--patch', JSON.stringify(PATCH)];
    for (const toOutput of [false, true]) {
      const outcome = await runWrite({ command: args }, toOutput);
      expect([outcome.code, outcome.stderr, outcome.stdout]).toEqual([0, '', 'updateViewRule: done\n']);
      expect(toOutput ? outcome.output : outcome.files).toEqual(expected);
      if (toOutput) expect(outcome.files).toEqual(FILES);
    }
    const json = await runWrite({ command: [...args, '--json'] }, false);
    expect(json.code).toBe(0);
    expect(JSON.parse(json.stdout)).toEqual({ operation: 'updateViewRule', result: { changedFiles: ['m.c4'] } });
    expect(json.files).toEqual(expected);

    const batch = { mutations: [{ op: 'updateViewRule', id: 'v', address: ADDRESS, patch: PATCH }] };
    for (const toOutput of [false, true]) {
      const outcome = await runWrite(batch, toOutput);
      expect([outcome.code, outcome.stderr, outcome.stdout]).toEqual([0, '', 'Applied 1 mutation(s) successfully\n']);
      expect(toOutput ? outcome.output : outcome.files).toEqual(expected);
      if (toOutput) expect(outcome.files).toEqual(FILES);
    }
  });

  // The last column: the field of a batch whose earlier operation fails when it runs. A form
  // error is found before any operation runs; a final rule with a nodeSep and no rankSep
  // depends on the rule, so the earlier failure comes first.
  it.each([
    ['rankSep -1', { kind: 'autoLayout', rankSep: -1 }, 'patch.rankSep', 'mutations[1].patch.rankSep'],
    ['direction null', { kind: 'autoLayout', direction: null }, 'patch.direction', 'mutations[1].patch.direction'],
    ['nodeSep without a rankSep', { kind: 'autoLayout', nodeSep: 5 }, 'patch.nodeSep', 'mutations[0].id'],
    ['rankSep removed while a nodeSep is set', { kind: 'autoLayout', rankSep: null, nodeSep: 5 }, 'patch.rankSep', 'mutations[0].id'],
    ['a patch without a field', { kind: 'autoLayout' }, 'patch', 'mutations[1].patch'],
  ] as const)('%s is rejected on one field in each transport', async (_, patch, field, afterFailing) => {
    expect(sdkField((m) => m.updateViewRule('v', ADDRESS, patch as never))).toBe(field);
    await expectRefused({ command: ['update-view-rule', '--id', 'v', '--address', JSON.stringify(ADDRESS), '--patch', JSON.stringify(patch)] }, `--${field}`);
    await expectRefused({ mutations: [{ op: 'updateViewRule', id: 'v', address: ADDRESS, patch }] }, `mutations[0].${field}`);
    const failing = { op: 'updateViewRule', id: 'zzz', address: ADDRESS, patch: { kind: 'autoLayout', direction: 'LeftRight' } };
    await expectRefused({ mutations: [failing, { op: 'updateViewRule', id: 'v', address: ADDRESS, patch }] }, afterFailing);
  });

  it('update-views-block-style rejects the kind on patch.kind, as its apply', async () => {
    expect(sdkField((m) => m.updateViewsBlockStyle(BLOCK, { index: 0 }, PATCH as never))).toBe('patch.kind');
    await expectRefused(
      { command: ['update-views-block-style', '--block', JSON.stringify(BLOCK), '--address', '{"index":0}', '--patch', JSON.stringify(PATCH)] },
      '--patch.kind',
    );
    await expectRefused({ mutations: [{ op: 'updateViewsBlockStyle', block: BLOCK, address: { index: 0 }, patch: PATCH }] }, 'mutations[0].patch.kind');
  });

  it('update-global-rule rejects the kind on rule.kind, as its apply', async () => {
    expect(sdkField((m) => m.updateGlobalRule('styleGroup', 'sg', { index: 0 }, PATCH as never))).toBe('rule.kind');
    await expectRefused(
      { command: ['update-global-rule', '--type', 'styleGroup', '--name', 'sg', '--address', '{"index":0}', '--rule', JSON.stringify(PATCH)] },
      '--rule.kind',
    );
    await expectRefused({ mutations: [{ op: 'updateGlobalRule', type: 'styleGroup', name: 'sg', address: { index: 0 }, rule: PATCH }] }, 'mutations[0].rule.kind');
  });

  it.each([
    ['the same direction', { id: 'v', address: { index: 1 }, patch: { kind: 'autoLayout', direction: 'TopBottom' } }],
    ['the removal of an absent routing', { id: 'v', address: { index: 1 }, patch: { kind: 'autoLayout', routing: null } }],
    ['the same multi-line group title', { id: 'v', address: { index: 2 }, patch: { kind: 'group', title: 'a\nb' } }],
  ] as const)('%s changes no file in each transport (review W4-C2)', async (_, input) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expect(m.updateViewRule(input.id, input.address, input.patch)).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual(FILES);
    const args = ['update-view-rule', '--id', input.id, '--address', JSON.stringify(input.address), '--patch', JSON.stringify(input.patch)];
    const json = await runWrite({ command: [...args, '--json'] }, false);
    expect([json.code, json.stderr]).toEqual([0, '']);
    expect(JSON.parse(json.stdout)).toEqual({ operation: 'updateViewRule', result: { changedFiles: [] } });
    expect(json.files).toEqual(FILES);
    const batch = await runWrite({ mutations: [{ op: 'updateViewRule', ...input }] }, false);
    expect([batch.code, batch.stderr]).toEqual([0, '']);
    expect(batch.files).toEqual(FILES);
  });

  // One input with several faults names the same first field in the SDK, the CLI and apply:
  // the forms of the selector, the address and the patch, then the rule and the final values.
  it.each([
    ['an address past the rules and direction null', 'v', { index: 99 }, { kind: 'autoLayout', direction: null }, 'patch.direction'],
    ['an address of an include rule and direction null', 'v', { index: 0 }, { kind: 'autoLayout', direction: null }, 'patch.direction'],
    ['an address of a group and rankSep -1', 'v', { index: 2 }, { kind: 'autoLayout', rankSep: -1 }, 'patch.rankSep'],
    ['an unknown view and routing curvy', 'zzz', { index: 1 }, { kind: 'autoLayout', routing: 'curvy' }, 'patch.routing'],
    ['an address past the rules and a patch without a field', 'v', { index: 99 }, { kind: 'autoLayout' }, 'patch'],
    ['an unknown field and direction null', 'v', { index: 1 }, { kind: 'autoLayout', bogus: 1, direction: null }, 'patch.bogus'],
    ['a malformed address and direction null', 'v', { index: -1 }, { kind: 'autoLayout', direction: null }, 'address.index'],
    ['an address without index or path and rankSep -1', 'v', { text: 'x' }, { kind: 'autoLayout', rankSep: -1 }, 'address.index'],
    ['an address past the rules and a valid patch', 'v', { index: 99 }, { kind: 'autoLayout', nodeSep: 5 }, 'address.index'],
    ['an address of an include rule and a valid patch', 'v', { index: 0 }, { kind: 'autoLayout', nodeSep: 5 }, 'patch.kind'],
  ] as const)('%s: the same field in each transport (review W4-C3)', async (_, id, address, patch, field) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    let error: unknown;
    try {
      m.updateViewRule(id, address as never, patch as never);
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe(field);
    expect(m.serialize()).toEqual(FILES);
    const detail = (error as InvalidWriteError).detail;
    await expectRefused({ command: ['update-view-rule', '--id', id, '--address', JSON.stringify(address), '--patch', JSON.stringify(patch)] }, `--${field}`, detail);
    await expectRefused({ mutations: [{ op: 'updateViewRule', id, address, patch }] }, `mutations[0].${field}`, detail);
  });
});
