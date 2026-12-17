/**
 * The occurrence write on its three surfaces (lc4m-15.79 US-10, SC-008,
 * D14): rows 54, 56 and 57 of the test plan.  The SDK, `apply` with
 * `{"op": "editMetadataOccurrence"}` and the command
 * `edit-metadata-occurrence --owner <json> --edit <json>` write the same
 * bytes and report the same result.
 *
 * The host separator is replaced through a mock of the CLI encoding, so an
 * owner written with `\` is translated as on Windows.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import {
  LikeC4Mutator,
  type MetadataOccurrenceEdit,
  type MetadataOccurrenceResult,
  type MetadataOwner,
  type MetadataSubjectChange,
} from '../../src/index.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

const host = vi.hoisted(() => ({ separator: undefined as string | undefined }));
vi.mock('../../src/cli/encoding.js', async (importOriginal) => {
  const encoding = await importOriginal<typeof import('../../src/cli/encoding.js')>();
  return {
    ...encoding,
    normalizeWriteFileSelectors: (mutation: Parameters<typeof encoding.normalizeWriteFileSelectors>[0]) =>
      encoding.normalizeWriteFileSelectors(mutation, host.separator),
  };
});
afterEach(() => { host.separator = undefined; });

const SLOW = { timeout: 120_000 };
const SUMMARY = 'Applied 1 mutation(s) successfully';

const files: Record<string, string> = {
  'spec.c4': 'specification {\n  element service\n  deploymentNode zone\n}\n',
  'model/main.c4': "model {\n  service api {\n    metadata { k 'e1'; k 'e2' }\n  }\n  service db\n  api -> db {\n    metadata { k 'r1'; k 'r2' }\n  }\n}\n" +
    "deployment {\n  zone prod {\n    metadata { k 'n1'; k 'n2' }\n    inst = instanceOf api {\n      metadata { k 'i1'; k 'i2' }\n    }\n  }\n" +
    "  zone east\n  east -> prod {\n    metadata { k 'd1'; k 'd2' }\n  }\n}\n",
  'ext/blocks.c4': "model {\n  extend api {\n    metadata { k 'x1'; k 'x2' }\n  }\n  extend api -> db {\n    metadata { k 'y1'; k 'y2' }\n  }\n}\n" +
    "deployment {\n  extend prod {\n    metadata { k 'z1'; k 'z2' }\n  }\n}\n",
};

/** Every owner kind: its selector, the file of its body and the values of its two occurrences of `k`. */
const OWNERS: [string, MetadataOwner, string, string, string][] = [
  ['element', { element: 'api' }, 'model/main.c4', 'e1', 'e2'],
  ['elementExtend', { elementExtend: { fqn: 'api', file: 'ext/blocks.c4' } }, 'ext/blocks.c4', 'x1', 'x2'],
  ['relationship', { relationship: { source: 'api', target: 'db', position: { file: 'model/main.c4', line: 6, column: 3 } } }, 'model/main.c4', 'r1', 'r2'],
  ['relationshipExtend', { relationshipExtend: { source: 'api', target: 'db', file: 'ext/blocks.c4', position: { file: 'model/main.c4', line: 6, column: 3 } } },
    'ext/blocks.c4', 'y1', 'y2'],
  ['deploymentNode', { deploymentNode: 'prod' }, 'model/main.c4', 'n1', 'n2'],
  ['deploymentExtend', { deploymentExtend: { node: 'prod', file: 'ext/blocks.c4' } }, 'ext/blocks.c4', 'z1', 'z2'],
  ['deploymentInstance', { deploymentInstance: 'prod.inst' }, 'model/main.c4', 'i1', 'i2'],
  ['deploymentRelationship', { deploymentRelationship: { source: { id: 'east' }, target: { id: 'prod' }, address: { file: 'model/main.c4', occurrence: 1 } } },
    'model/main.c4', 'd1', 'd2'],
];

/**
 * The subject each owner kind reports, spelled from the fixture: its
 * identity as the result line prints it, the 1-based line of its
 * declaration in model/main.c4 and the values of `k` in its effective map
 * (the declaration's, then its extension's; an instance has its own map).
 */
const SUBJECTS: Record<string, { identity: string; line: number; values: string[] }> = {
  element: { identity: 'element api', line: 2, values: ['e1', 'e2', 'x1', 'x2'] },
  elementExtend: { identity: 'element api', line: 2, values: ['e1', 'e2', 'x1', 'x2'] },
  relationship: { identity: 'relationship api -> db', line: 6, values: ['r1', 'r2', 'y1', 'y2'] },
  relationshipExtend: { identity: 'relationship api -> db', line: 6, values: ['r1', 'r2', 'y1', 'y2'] },
  deploymentNode: { identity: 'deploymentNode prod', line: 11, values: ['n1', 'n2', 'z1', 'z2'] },
  deploymentExtend: { identity: 'deploymentNode prod', line: 11, values: ['n1', 'n2', 'z1', 'z2'] },
  deploymentInstance: { identity: 'deploymentInstance prod.inst', line: 13, values: ['i1', 'i2'] },
  deploymentRelationship: { identity: 'deploymentRelationship east -> prod', line: 18, values: ['d1', 'd2'] },
};

/** The three actions on an owner, the text each writes and the values of `k` it leaves, spelled from the spec. */
function actions(first: string, second: string): [string, MetadataOccurrenceEdit, (text: string) => string, (values: string[]) => string[]][] {
  return [
    ['set the second occurrence', { action: 'set', block: 1, key: 'k', occurrence: 2, value: 'NEW' },
      (text) => text.replace(`k '${second}'`, "k 'NEW'"), (values) => values.map((value) => value === second ? 'NEW' : value)],
    ['remove the first occurrence', { action: 'remove', block: 1, key: 'k', occurrence: 1 },
      (text) => text.replace(`k '${first}'; `, ''), (values) => values.filter((value) => value !== first)],
    ['insert after the second occurrence', { action: 'insert', block: 1, key: 'k', value: 'n', position: { after: { key: 'k', occurrence: 2 } } },
      (text) => text.replace(`k '${second}'`, `k '${second}' k 'n'`), (values) => values.flatMap((value) => value === second ? [value, 'n'] : [value])],
  ];
}

interface Run { code: number; stdout: string; stderr: string; files: Record<string, string> }

/** The temporary directories of the runs, removed after each test. */
const temporary: string[] = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temporaryDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temporary.push(dir);
  return dir;
}

function workspaceDir(source: Record<string, string>): string {
  const dir = temporaryDir('likec4-mutator-occurrence-cli-');
  for (const [name, text] of Object.entries(source)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), text, 'utf-8');
  }
  return dir;
}

async function run(source: Record<string, string>, args: (dir: string) => string[]): Promise<Run> {
  const dir = workspaceDir(source);
  let stdout = '';
  let stderr = '';
  const program = buildProgram({ stdout: { write: (s: string) => (stdout += s) }, stderr: { write: (s: string) => (stderr += s) } });
  const code = await program.run(args(dir));
  return { code, stdout, stderr, files: Object.fromEntries(Object.keys(source).map((name) => [name, readFileSync(join(dir, name), 'utf-8')])) };
}

const command = (owner: unknown, edit: unknown, extra: string[] = [], source = files) =>
  run(source, (dir) => ['edit-metadata-occurrence', '--dir', dir, '--owner', JSON.stringify(owner), '--edit', JSON.stringify(edit), ...extra]);

function apply(mutations: unknown[], source = files): Promise<Run> {
  const batch = join(temporaryDir('likec4-mutator-occurrence-batch-'), 'mutations.json');
  writeFileSync(batch, JSON.stringify({ mutations }), 'utf-8');
  return run(source, (dir) => ['apply', '--dir', dir, '--mutations', batch, '--in-place']);
}

const occurrence = (owner: unknown, edit: unknown) => ({ op: 'editMetadataOccurrence', owner, edit });

/** A subject's identity as the result lines print it (`docs/guides/cli.md`). */
function identity(subject: MetadataSubjectChange): string {
  switch (subject.type) {
    case 'element': return `element ${subject.fqn}`;
    case 'deploymentNode': return `deploymentNode ${subject.id}`;
    case 'deploymentInstance': return `deploymentInstance ${subject.id}`;
    case 'relationship':
      return `relationship ${subject.sourceFqn} ${subject.bidirectional ? '<->' : '->'} ${subject.targetFqn}`;
    case 'deploymentRelationship':
      return `deploymentRelationship ${subject.source.id} ${subject.bidirectional ? '<->' : '->'} ${subject.target.id}`;
  }
}

/** The lines `apply` and the command print for an occurrence write, from its result. */
function resultLines(result: MetadataOccurrenceResult): string[] {
  return [
    `  editMetadataOccurrence: ${result.changedFiles.length ? `changed ${result.changedFiles.join(', ')}` : 'no file changed'}; ` +
      `block ${result.block} ${result.blockRead ? 'read' : 'not read'}`,
    ...result.subjects.map((s) => `    subject ${identity(s)}  ${s.file}:${s.sourceRange.line + 1}:${s.sourceRange.column + 1} ` +
      `(${s.sourceRange.offset}-${s.sourceRange.end})  ${s.present ? 'present' : 'absent'}  ${s.changed ? 'changed' : 'unchanged'}  ` +
      `before ${JSON.stringify(s.before)}  after ${JSON.stringify(s.after)}`),
  ];
}

/** A key's values as the map reads them: one value alone, several as a list. */
const read = (values: string[]) => (values.length === 1 ? values[0] : values);

/**
 * The result lines of a write that changed `file`, for the subject of
 * `kind` with `before` and `after` values of `k`, spelled from the
 * fixture; the declaration's column and range come from a fresh read of
 * the written files.
 */
function expectedLines(kind: string, owner: MetadataOwner, file: string, written: Record<string, string>, before: string[], after: string[]): string[] {
  const { identity, line } = SUBJECTS[kind]!;
  const [subject] = LikeC4Mutator.fromFiles(written).getMetadataSource(owner).subjects;
  expect(subject).toMatchObject({ file: 'model/main.c4', sourceRange: { line: line - 1 } });
  const { offset, end, column } = subject!.sourceRange;
  return [
    `  editMetadataOccurrence: changed ${file}; block 1 read`,
    `    subject ${identity}  model/main.c4:${line}:${column + 1} (${offset}-${end})  present  changed  ` +
      `before ${JSON.stringify({ k: read(before) })}  after ${JSON.stringify({ k: read(after) })}`,
  ];
}

describe('row 54: the SDK, apply and the command write the same bytes and report the same result', SLOW, () => {
  const cases = OWNERS.flatMap(([kind, owner, file, first, second]) =>
    actions(first, second).map(([action, edit, write, values]) => [`${kind}: ${action}`, kind, owner, file, edit, write, values] as const));

  it.each(cases)('%s', async (_, kind, owner, file, edit, write, values) => {
    const expected = { ...files, [file]: write(files[file]!) };
    const sdk = LikeC4Mutator.fromFiles(files);
    const result = sdk.editMetadataOccurrence(owner, edit);
    expect({ ...files, ...sdk.serialize() }).toEqual(expected);
    expect(result.changedFiles).toEqual([file]);
    const before = SUBJECTS[kind]!.values;
    const lines = expectedLines(kind, owner, file, expected, before, values(before));

    const viaApply = await apply([occurrence(owner, edit)]);
    expect(viaApply).toEqual({ code: 0, stderr: '', files: expected, stdout: [...lines, SUMMARY, ''].join('\n') });
    const viaCommand = await command(owner, edit);
    expect(viaCommand).toEqual({ code: 0, stderr: '', files: expected, stdout: [...lines, ''].join('\n') });
    // The same lines the SDK result gives.
    expect(viaCommand.stdout).toBe([...resultLines(result), ''].join('\n'));
    const json = await command(owner, edit, ['--json']);
    expect(json.files).toEqual(expected);
    expect(JSON.parse(json.stdout)).toStrictEqual({ operation: 'editMetadataOccurrence', result: JSON.parse(JSON.stringify(result)) });
  });

  it('two relationships a shared extension applies to in one file are told apart by their ranges', async () => {
    const source = {
      'm.c4': "specification {\n  element service\n}\nmodel {\n  service a\n  service b\n  a -> b\n  a -> b 'kept'\n  a -> b\n" +
        "  extend a -> b {\n    metadata { k 'v' }\n  }\n}\n",
    };
    const owner = { relationshipExtend: { source: 'a', target: 'b', file: 'm.c4', position: { file: 'm.c4', line: 7, column: 3 }, shared: true } };
    const edit = { action: 'set', block: 1, key: 'k', value: 'w' };
    const written = source['m.c4'].replace("k 'v'", "k 'w'");
    const first = written.indexOf('a -> b\n');
    const second = written.indexOf('a -> b\n', first + 1);
    const lines = [
      '  editMetadataOccurrence: changed m.c4; block 1 read',
      `    subject relationship a -> b  m.c4:7:3 (${first}-${first + 6})  present  changed  before {"k":"v"}  after {"k":"w"}`,
      `    subject relationship a -> b  m.c4:9:3 (${second}-${second + 6})  present  changed  before {"k":"v"}  after {"k":"w"}`,
    ];
    const viaCommand = await command(owner, edit, [], source);
    expect(viaCommand).toEqual({ code: 0, stderr: '', files: { 'm.c4': written }, stdout: [...lines, ''].join('\n') });
    const viaApply = await apply([occurrence(owner, edit)], source);
    expect(viaApply).toEqual({ code: 0, stderr: '', files: { 'm.c4': written }, stdout: [...lines, SUMMARY, ''].join('\n') });
    await expectValidLikeC4(viaCommand.files);
  });

  it('a no-op writes nothing and prints the unchanged report', async () => {
    const edit = { action: 'set', block: 1, key: 'k', occurrence: 1, value: 'e1' };
    const result = LikeC4Mutator.fromFiles(files).editMetadataOccurrence({ element: 'api' }, edit as MetadataOccurrenceEdit);
    expect(resultLines(result)[0]).toBe('  editMetadataOccurrence: no file changed; block 1 read');
    const viaCommand = await command({ element: 'api' }, edit);
    expect(viaCommand).toEqual({ code: 0, stderr: '', files, stdout: [...resultLines(result), ''].join('\n') });
  });
});

describe('row 54: the result line of a block LikeC4 does not read and of a subject absent from the model', SLOW, () => {
  const source = {
    'm.c4': "specification {\n  element service\n  deploymentNode zone\n}\nmodel {\n  service api {\n    metadata { a 'x' }\n    metadata { b 'y' }\n  }\n}\n" +
      "deployment {\n  zone prod {\n    ghost = instanceOf missing { metadata { k 'a' } }\n  }\n}\n",
  };
  it.each<[string, MetadataOwner, MetadataOccurrenceEdit, string, string[]]>([
    ['a later block: not read', { element: 'api' }, { action: 'set', block: 2, key: 'b', value: 'z' }, source['m.c4'].replace("b 'y'", "b 'z'"), [
      '  editMetadataOccurrence: changed m.c4; block 2 not read',
      '    subject element api  m.c4:6:3 (68-131)  present  unchanged  before {"a":"x"}  after {"a":"x"}',
    ]],
    ['an instance of an element not in the model: absent', { deploymentInstance: 'prod.ghost' }, { action: 'set', block: 1, key: 'k', value: 'b' },
      source['m.c4'].replace("k 'a'", "k 'b'"), [
        '  editMetadataOccurrence: changed m.c4; block 1 read',
        '    subject deploymentInstance prod.ghost  m.c4:13:5 (165-214)  absent  unchanged  before {}  after {}',
      ]],
  ])('%s', async (_, owner, edit, written, lines) => {
    const result = LikeC4Mutator.fromFiles(source).editMetadataOccurrence(owner, edit);
    expect(resultLines(result)).toEqual(lines);
    const viaCommand = await command(owner, edit, [], source);
    expect(viaCommand).toEqual({ code: 0, stderr: '', files: { 'm.c4': written }, stdout: [...lines, ''].join('\n') });
    const viaApply = await apply([occurrence(owner, edit)], source);
    expect(viaApply).toEqual({ code: 0, stderr: '', files: { 'm.c4': written }, stdout: [...lines, SUMMARY, ''].join('\n') });
  });
});

describe('row 56: a batch resolves each operation against the result of the earlier ones', SLOW, () => {
  it('an insert, then a set by the number the insert shifted; each reports its own before and after', async () => {
    const owner = { element: 'api' };
    const insert = { action: 'insert', block: 1, key: 'k', value: 'first', position: { before: { key: 'k', occurrence: 1 } } };
    const set = { action: 'set', block: 1, key: 'k', occurrence: 3, value: 'NEW' };
    const viaApply = await apply([occurrence(owner, insert), occurrence(owner, set)]);
    const written = files['model/main.c4']!.replace("metadata { k 'e1'; k 'e2' }", "metadata { k 'first' k 'e1'; k 'NEW' }");
    expect(viaApply.stderr).toBe('');
    expect(viaApply.files).toEqual({ ...files, 'model/main.c4': written });
    // Each operation's lines describe the text after it; the element's map also holds the values of its extension in ext/blocks.c4.
    const afterInsert = { ...files, 'model/main.c4': files['model/main.c4']!.replace("metadata { k 'e1'; k 'e2' }", "metadata { k 'first' k 'e1'; k 'e2' }") };
    expect(viaApply.stdout).toBe([
      ...expectedLines('element', owner, 'model/main.c4', afterInsert, ['e1', 'e2', 'x1', 'x2'], ['first', 'e1', 'e2', 'x1', 'x2']),
      ...expectedLines('element', owner, 'model/main.c4', viaApply.files, ['first', 'e1', 'e2', 'x1', 'x2'], ['first', 'e1', 'NEW', 'x1', 'x2']),
      'Applied 2 mutation(s) successfully', '',
    ].join('\n'));
  });

  it('a refused later operation: no file written, no success line', async () => {
    const viaApply = await apply([
      occurrence({ element: 'api' }, { action: 'remove', block: 1, key: 'k', occurrence: 1 }),
      occurrence({ element: 'api' }, { action: 'set', block: 1, key: 'k', occurrence: 2, value: 'x' }),
    ]);
    expect(viaApply).toEqual({ code: 1, stdout: '', files,
      stderr: "Error: mutations[1].edit.occurrence: [occurrence-out-of-range] block 1 has 1 occurrence of 'k'\n  model/main.c4:3:16\n" });
  });
});

describe('row 57: every file field of the owner takes the host separator in the command and apply', SLOW, () => {
  const backslashed = (owner: MetadataOwner): MetadataOwner => JSON.parse(JSON.stringify(owner).replace(/(model|ext)\//g, '$1\\\\'));
  const withFiles = OWNERS.filter(([, owner]) => JSON.stringify(owner).includes('.c4'));

  it('the fixture covers each file field of an owner', () => {
    expect(withFiles.map(([kind]) => kind)).toEqual(['elementExtend', 'relationship', 'relationshipExtend', 'deploymentExtend', 'deploymentRelationship']);
    expect(JSON.stringify(backslashed(withFiles[2]![1]))).toBe('{"relationshipExtend":{"source":"api","target":"db","file":"ext\\\\blocks.c4","position":{"file":"model\\\\main.c4","line":6,"column":3}}}');
  });

  it.each(OWNERS.filter(([, owner]) => !JSON.stringify(owner).includes('.c4')))('%s, with no file field, is written under the host separator', async (_, owner, file, first, second) => {
    const [, edit, write] = actions(first, second)[0]!;
    const expected = { ...files, [file]: write(files[file]!) };
    host.separator = '\\';
    const viaCommand = await command(owner, edit);
    const viaApply = await apply([occurrence(owner, edit)]);
    for (const result of [viaCommand, viaApply]) expect([result.code, result.stderr, result.files]).toEqual([0, '', expected]);
    expect(viaApply.stdout).toBe(viaCommand.stdout + `${SUMMARY}\n`);
  });

  it.each(withFiles)('%s', async (_, owner, file, first, second) => {
    const [, edit, write] = actions(first, second)[0]!;
    const expected = { ...files, [file]: write(files[file]!) };
    host.separator = '\\';
    const results = [
      await command(backslashed(owner), edit), await command(owner, edit),
      await apply([occurrence(backslashed(owner), edit)]), await apply([occurrence(owner, edit)]),
    ];
    for (const result of results) {
      expect(result.stderr).toBe('');
      expect(result.files).toEqual(expected);
    }
    expect(results[0]!.stdout).toBe(results[1]!.stdout);
    expect(results[2]!.stdout).toBe(results[3]!.stdout);
    expect(results[2]!.stdout).toBe(results[0]!.stdout + `${SUMMARY}\n`);
  });
});
