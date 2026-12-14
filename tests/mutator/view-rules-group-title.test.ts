/**
 * Multi-line group titles (lc4m-64 US-6, SC-006; rows 46 and 47 of the
 * test matrix): `addViewRule`, `replaceViewRule`, the `group` patch of
 * `updateViewRule` and a nested `group` in `rules` write a title with a
 * line break as one literal with exactly the given content — its `\n` /
 * `\r\n` and tabs as given, in an LF and a CRLF file, continuation lines not
 * re-indented — and the read reports the title as LikeC4 shows it.
 *
 * Expected values come from the spec: the literal and the structural lines
 * written by hand from the input, the shown title of US-6 (common
 * indentation removed only when every non-blank line has it, then trimmed,
 * the lines joined at `\n` with a space), the output contract of the
 * released commands and their field paths.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { InvalidWriteError, LikeC4Mutator } from '../../src/index.js';
import type { ViewRuleSpec } from '../../src/index.js';
import { computedViews, expectValidLikeC4 } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;
type Eol = '\n' | '\r\n';

const MODEL = `specification {
  element service
}
model {
  a = service
  b = service
}
`;

/** The file with the view body `body` (written with LF), every structural line break as `eol`; `TITLE` is replaced by `title` as given. */
function file(body: string, eol: Eol, title = ''): Files {
  return { 'm.c4': `${MODEL}views {\n  view v {\n${body}  }\n}\n`.replaceAll('\n', eol).replace('TITLE', title) };
}

const BEFORE = "    include *\n    group 'old' {\n      include a\n    }\n";
const GROUPED = "    include *\n    group 'TITLE' {\n      include a\n    }\n";
const NESTED = "    include *\n    group 'outer' {\n      group 'TITLE' {\n        include a\n      }\n    }\n";
const PLAIN = '    include *\n';

const group = (title: string): ViewRuleSpec => ({ kind: 'group', title, rules: [{ kind: 'include', expression: 'a' }] });

/** The title LikeC4 shows for the group at `path` of the view `v` of `files`. */
async function shownTitle(files: Files, path: number[]): Promise<string> {
  let groups = (await computedViews(files)).v!.groups;
  let title = '';
  for (const i of path) {
    title = groups[i]!.title;
    groups = groups[i]!.groups;
  }
  return title;
}

// ----- row 46 ---------------------------------------------------------------

describe('row 46: a group title with a line break is written as one literal and read as LikeC4 shows it', SLOW, () => {
  // The title as given, the content of its literal as written (US-6: `\` and `'` escaped, everything else as given),
  // and the title LikeC4 shows.
  const TITLES: Array<[string, string, string]> = [
    ['a\nb', 'a\nb', 'a b'],
    ['a\n  b', 'a\n  b', 'a   b'],
    ['  a\n  b', '  a\n  b', 'a b'],
    ['a\r\n  b', 'a\r\n  b', 'a\r   b'],
    ["it's\\\nhere", "it\\'s\\\\\nhere", "it's\\ here"],
  ];

  describe.each(['\n', '\r\n'] as const)('in a file with %j line breaks', (eol) => {
    it.each(TITLES)('addViewRule writes %j', async (title, written, shown) => {
      const m = LikeC4Mutator.fromFiles(file(PLAIN, eol));
      expect(m.addViewRule('v', group(title))).toEqual({ changedFiles: ['m.c4'] });
      const expected = file(GROUPED, eol, written);
      expect(m.serialize()).toEqual(expected);
      const rule = m.getView('v')!.rules[1]!;
      expect(rule.title).toBe(shown);
      expect(rule.text).toBe(`group '${written}' {${eol}      include a${eol}    }`);
      expect(await shownTitle(expected, [0])).toBe(shown);
      await expectValidLikeC4(expected);

      // A view without a body gets one, its structural line breaks as the file's and the literal as given.
      const bare = (body: string): Files => ({ 'm.c4': `${MODEL}views {\n  view v${body}\n}\n`.replaceAll('\n', eol).replace('TITLE', written) });
      const n = LikeC4Mutator.fromFiles(bare(''));
      expect(n.addViewRule('v', group(title))).toEqual({ changedFiles: ['m.c4'] });
      expect(n.serialize()).toEqual(bare(" {\n    group 'TITLE' {\n      include a\n    }\n  }"));
    });

    const PATHS: Array<[string, (m: LikeC4Mutator, title: string) => unknown, string, number[]]> = [
      ['replaceViewRule', (m, title) => m.replaceViewRule('v', { index: 1 }, group(title)), GROUPED, [0]],
      ['the group patch of updateViewRule', (m, title) => m.updateViewRule('v', { index: 1 }, { kind: 'group', title }), GROUPED, [0]],
      ['a nested group in the rules of replaceViewRule', (m, title) => m.replaceViewRule('v', { index: 1 }, { kind: 'group', title: 'outer', rules: [group(title)] }), NESTED, [0, 0]],
    ];

    it.each(PATHS)('%s writes the literal as given', async (_, write, body, path) => {
      for (const [title, written, shown] of [TITLES[1]!, TITLES[3]!]) {
        const m = LikeC4Mutator.fromFiles(file(BEFORE, eol));
        expect(write(m, title)).toEqual({ changedFiles: ['m.c4'] });
        const expected = file(body, eol, written);
        expect(m.serialize()).toEqual(expected);
        expect(await shownTitle(expected, path)).toBe(shown);
        await expectValidLikeC4(expected);
      }
    });
  });
});

// ----- row 47 ---------------------------------------------------------------

describe('row 47: tabs, a neighbouring patch and the removal of a title', SLOW, () => {
  it('a title with a line break keeps its tabs on every line', () => {
    const m = LikeC4Mutator.fromFiles(file(PLAIN, '\n'));
    m.addViewRule('v', group('a\tb\n\tc'));
    expect(m.serialize()).toEqual(file(GROUPED, '\n', 'a\tb\n\tc'));
  });

  it('a title without a line break writes a tab as a space, as released', () => {
    const m = LikeC4Mutator.fromFiles(file(PLAIN, '\n'));
    m.addViewRule('v', group('a\tb'));
    expect(m.serialize()).toEqual(file(GROUPED, '\n', 'a b'));
  });

  it.each(['\n', '\r\n'] as const)('a color patch keeps the literal byte for byte (%j)', (eol) => {
    const titled = "    include *\n    group 'TITLE' {\n      include a\n    }\n";
    const m = LikeC4Mutator.fromFiles(file(titled, eol, 'a\r\n  b\n c'));
    expect(m.updateViewRule('v', { index: 1 }, { kind: 'group', color: 'red' })).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual(file("    include *\n    group 'TITLE' {\n      color red\n      include a\n    }\n", eol, 'a\r\n  b\n c'));
  });

  it('title null removes the title, as released', () => {
    const m = LikeC4Mutator.fromFiles(file(GROUPED, '\n', 'a\nb'));
    m.updateViewRule('v', { index: 1 }, { kind: 'group', title: null });
    expect(m.serialize()).toEqual(file('    include *\n    group {\n      include a\n    }\n', '\n'));
  });
});

// ----- row 46: the released commands -------------------------------------------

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

/** A command or an `apply` batch on a fresh copy of `files`, in place or into a new `--output` directory. */
async function runWrite(files: Files, write: { command: readonly string[] } | { mutations: readonly object[] }, toOutput: boolean): Promise<Outcome> {
  const root = mkdtempSync(join(tmpdir(), 'lc4m-group-title-'));
  try {
    const dir = join(root, 'sources');
    writeTree(dir, files);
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

describe('row 46: add-view-rule and apply write the literal the SDK writes', SLOW, () => {
  it.each(['\n', '\r\n'] as const)('in a file with %j line breaks', async (eol) => {
    const input = file(PLAIN, eol);
    const rule = group('a\r\n  b');
    const m = LikeC4Mutator.fromFiles(input);
    m.addViewRule('v', rule);
    const expected = m.serialize();
    expect(expected).toEqual(file(GROUPED, eol, 'a\r\n  b'));

    const command = { command: ['add-view-rule', '--id', 'v', '--rule', JSON.stringify(rule)] };
    for (const toOutput of [false, true]) {
      const outcome = await runWrite(input, command, toOutput);
      expect([outcome.code, outcome.stderr, outcome.stdout]).toEqual([0, '', 'addViewRule: done\n']);
      expect(toOutput ? outcome.output : outcome.files).toEqual(expected);
      if (toOutput) expect(outcome.files).toEqual(input);
    }
    const batch = { mutations: [{ op: 'addViewRule', id: 'v', rule }] };
    for (const toOutput of [false, true]) {
      const outcome = await runWrite(input, batch, toOutput);
      expect([outcome.code, outcome.stderr, outcome.stdout]).toEqual([0, '', 'Applied 1 mutation(s) successfully\n']);
      expect(toOutput ? outcome.output : outcome.files).toEqual(expected);
      if (toOutput) expect(outcome.files).toEqual(input);
    }
  });

  it('a title that is not a string is rejected on rule.title in each transport', async () => {
    const input = file(PLAIN, '\n');
    const rule = { kind: 'group', title: 1, rules: [{ kind: 'include', expression: 'a' }] };
    const m = LikeC4Mutator.fromFiles(input);
    let error: unknown;
    try {
      m.addViewRule('v', rule as never);
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('rule.title');
    expect(m.serialize()).toEqual(input);

    const command = await runWrite(input, { command: ['add-view-rule', '--id', 'v', '--rule', JSON.stringify(rule)] }, false);
    expect([command.code, command.stdout]).toEqual([1, '']);
    expect(command.stderr.startsWith('Error: --rule.title: '), command.stderr).toBe(true);
    expect(command.files).toEqual(input);
    const batch = await runWrite(input, { mutations: [{ op: 'addViewRule', id: 'v', rule }] }, false);
    expect([batch.code, batch.stdout]).toEqual([1, '']);
    expect(batch.stderr.startsWith('Error: mutations[0].rule.title: '), batch.stderr).toBe(true);
    expect(batch.files).toEqual(input);
  });
});
