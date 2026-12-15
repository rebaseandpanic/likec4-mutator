/**
 * The CLI `validate` command (C13, formerly rows 39–43) reports LikeC4's records for
 * the loaded files, `[project] file:line:column: message` with 1-based positions on
 * stderr and exit 1, the success line and exit 0 for a valid model, only
 * the records with `--json`, and keeps LikeC4's console output off the
 * process streams (US-6, D146, INV-6 exceptions 1 and 2, US-8, D165).
 *
 * These cases run through `buildProgram`. The expected record positions and
 * the records returned by `validateModel` define the CLI output.
 */
import { rmSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { LikeC4Workspace, type ValidationRecord } from '../../src/index.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';

import { GHOST, validationDirectory } from '../helpers/validation-models.js';

const SLOW = { timeout: 300_000 };

// Four samples of tests/likec4-validate-oracle.test.ts, copied.
const spec = `specification {
  element actor
  element service
  element database
  deploymentNode node
  deploymentNode zone
  relationship async
  tag internal
}
`;
const model = `model {
  user = actor 'User'
  app = service 'App' {
    api = service 'API'
    db = database 'DB'
  }
  user -> app.api 'uses'
  app.api -> app.db 'reads'
}
`;
const base = (extra: string): Record<string, string> => ({ 'model.c4': spec + model + extra });
const ORACLE_SAMPLES: Record<string, Record<string, string>> = {
  'syntax-error': base('model {\n  x =\n}\n'),
  'duplicate-element-name-two-files': { 'a.c4': spec + model, 'b.c4': "model {\n  user = actor 'Dup'\n}\n" },
  'unknown-tag': base("model {\n  y = service 'Y' {\n    #undeclared\n  }\n}\n"),
  'valid': base('views {\n  view index {\n    include *\n  }\n}\n'),
};

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

async function run(...args: string[]): Promise<Run> {
  let stdout = '';
  let stderr = '';
  const program = buildProgram({
    stdout: { write: (s: string) => (stdout += s) },
    stderr: { write: (s: string) => (stderr += s) },
  });
  const code = await program.run(args);
  return { code, stdout, stderr };
}

it('validates signed configured workspaces with selected, whole-workspace and layout modes', SLOW, async () => {
  const main = 'app/model.c4';
  const files = {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
    'provider/likec4.config.json': '{"name":"provider"}',
    'other/likec4.config.json': '{"name":"other"}',
    [main]: "\uFEFFimport remote from 'provider'\nspecification { element service deploymentNode zone }\n"
      + 'model { api = service api -> remote api -> common }\nviews { view signedOverview { include api, common } }\n',
    'provider/model.c4': '\uFEFFspecification { element service }\nmodel { remote = service { leaf = service } }\n',
    'shared/common.c4': '\uFEFFmodel { common = service }\n',
    'other/model.c4': '\uFEFFspecification { element service }\nmodel { isolated = service }\n',
  };
  const healthy = validationDirectory(files);
  const descendant = validationDirectory({
    ...files,
    [main]: files[main] + 'deployment { zone prod { replica = instanceOf remote } zone origin origin -> prod.replica.leaf }\n',
  });
  const invalid = validationDirectory({
    ...files,
    'other/first.c4': '\uFEFF\x60model {}',
    'other/later.c4': '\uFEFFmodel {\n  \x60}\n',
    'other/signature.c4': '\uFEFF\uFEFFmodel {}',
  });
  const selected = ['--project', 'app'];
  const valid = { code: 0, stdout: '[]\n', stderr: '' };
  const check = (dir: string, ...flags: string[]) => run('validate', '--dir', dir, ...flags);
  try {
    for (const scope of [selected, []]) {
      expect(await check(healthy, ...scope, '--json')).toEqual(valid);
      expect(await check(healthy, ...scope, '--json', '--no-layout')).toEqual(valid);
      expect(await check(descendant, ...scope, '--json', '--no-layout')).toEqual(valid);
      const result = await check(descendant, ...scope, '--json');
      expect([result.code, result.stderr]).toEqual([1, '']);
      expect(JSON.parse(result.stdout)).toEqual([
        { project: 'app', origin: 'views', message: expect.stringContaining('remote.leaf') },
      ]);
    }
    const text = await check(descendant, ...selected);
    expect([text.code, text.stdout]).toEqual([1, '']);
    expect(text.stderr).toMatch(/^\[app\] .*remote\.leaf/);

    expect(await check(invalid, ...selected, '--json')).toEqual(valid);
    const locations = [
      { file: 'other/first.c4', line: 1, column: 2 },
      { file: 'other/later.c4', line: 2, column: 3 },
      { file: 'other/signature.c4', line: 1, column: 2 },
    ];
    const json = await check(invalid, '--no-layout', '--json');
    expect([json.code, json.stderr]).toEqual([1, '']);
    expect(JSON.parse(json.stdout)).toEqual(locations.map(location => ({
      ...location, project: 'other', origin: 'language-services', message: expect.any(String),
    })));
    const invalidText = await check(invalid, '--no-layout');
    expect([invalidText.code, invalidText.stdout]).toEqual([1, '']);
    expect(lines(invalidText.stderr).map(line => line.split(': ').shift()))
      .toEqual(locations.map(({ file, line, column }) => '[other] ' + file + ':' + line + ':' + column));
  } finally {
    for (const dir of [healthy, descendant, invalid]) rmSync(dir, { recursive: true, force: true });
  }
});

/** The lines of a stream, without the final line end. */
function lines(text: string): string[] {
  expect(text.endsWith('\n'), JSON.stringify(text)).toBe(true);
  return text.slice(0, -1).split('\n');
}

describe('C13 CLI validation reports project and 1-based semantic locations', SLOW, () => {
  it('the old syntax-only validate() accepts the model', () => {
    expect(LikeC4Mutator.fromFiles({ 'model.c4': GHOST }).validate()).toEqual([]);
  });

  it('flat SDK semantic records preserve their original shape', async () => {
    const records = await LikeC4Mutator.fromFiles({ 'model.c4': GHOST }).validateModel({ layout: false });
    expect(records).toHaveLength(2);
    for (const record of records) {
      expect(record).toEqual({ origin: 'language-services', file: 'model.c4', line: 4, column: 8, message: expect.any(String) });
    }
  });

  it.each([[], ['--no-layout']])('text output %j', async (...flags) => {
    const result = await run('validate', '--dir', validationDirectory({ 'model.c4': GHOST }), ...flags);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    const errors = lines(result.stderr);
    expect(errors).toHaveLength(2);
    for (const line of errors) expect(line.startsWith('[default] model.c4:4:8: '), line).toBe(true);
  });

  it.each([[], ['--no-layout']])('--json %j', async (...flags) => {
    const result = await run('validate', '--dir', validationDirectory({ 'model.c4': GHOST }), '--json', ...flags);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe('');
    const records = JSON.parse(result.stdout) as Array<Record<string, unknown>>;
    expect(records).toHaveLength(2);
    for (const record of records) {
      expect(record).toMatchObject({ project: 'default', file: 'model.c4', line: 4, column: 8, origin: 'language-services' });
      expect(typeof record.message).toBe('string');
    }
  });
});

describe('row 40: validate of a valid model across .c4 and .likec4', SLOW, () => {
  const VALID = {
    'model.c4': 'specification {\n  element system\n}\nmodel {\n  app = system\n  db = system\n  app -> db\n}\n',
    'views.likec4': 'views {\n  view index {\n    include *\n  }\n}\n',
  };

  it('prints the success line counting both files', async () => {
    const result = await run('validate', '--dir', validationDirectory(VALID));
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe('All files are valid (2 file(s) checked)\n');
  });

  it('--json prints []', async () => {
    const result = await run('validate', '--dir', validationDirectory(VALID), '--json');
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual([]);
  });
});

describe("row 41: validate prints exactly LikeC4's records", SLOW, () => {
  it.each(Object.entries(ORACLE_SAMPLES))('%s', async (_, files) => {
    const mutator = LikeC4Mutator.fromFiles(files);
    const records = await mutator.validateModel();
    const result = await run('validate', '--dir', validationDirectory(files));
    expect(result.code).toBe(records.length > 0 ? 1 : 0);
    if (records.length === 0) {
      expect(result.stderr).toBe('');
      return;
    }
    expect(result.stdout).toBe('');
    // Whole text: a message of LikeC4's parser spans several lines.  Any line
    // of `validate()` or the brace-balance check would break the equality.
    expect(result.stderr).toBe(records.map((r) => `[default] ${r.file}:${r.line}:${r.column}: ${r.message}\n`).join(''));
    expect(result.stderr).not.toContain('Brace imbalance');
  });

  it('the samples include an invalid one with syntax-only validate() lines', () => {
    expect(LikeC4Mutator.fromFiles(ORACLE_SAMPLES['syntax-error']!).validate().length).toBeGreaterThan(0);
  });
});

describe('row 42: validate locates a syntax error at the end of a file', SLOW, () => {
  it('b.c4 ending inside an open block', async () => {
    const result = await run('validate', '--dir', validationDirectory({ 'b.c4': 'model {\n  x = service {\n' }));
    expect(result.code).toBe(1);
    const errors = lines(result.stderr);
    expect(errors.length).toBeGreaterThan(0);
    for (const line of errors) {
      expect(line).toMatch(/^\[default\] b\.c4:[1-9]\d*:[1-9]\d*: /);
      expect(line).not.toContain('NaN');
    }
  });

  it('C13 JSON locates the syntax error in the default project', async () => {
    const result = await run('validate', '--dir', validationDirectory(ORACLE_SAMPLES['syntax-error']!), '--json', '--no-layout');
    expect([result.code, result.stderr]).toEqual([1, '']);
    expect(JSON.parse(result.stdout)).toEqual([
      expect.objectContaining({ project: 'default', file: 'model.c4', line: 21, column: 1, origin: 'language-services', message: expect.any(String) }),
    ]);
  });
});

// lc4m-15.76 (US-2, SC-003, ИНВ-3): the US-1 family through the CLI — `provider`, the consumer `app`, `other`.
const FAMILY_SPEC = 'specification {\n  element system\n  deploymentNode zone\n}\n';
const familyFiles = (deployment: string, prod: string, appModel = '', otherModel = ''): Record<string, string> => ({
  'provider/likec4.config.json': '{"name":"provider"}',
  'provider/model.c4': FAMILY_SPEC + 'model {\n  remote = system {\n    leaf = system\n    mid = system {\n      leaf = system\n    }\n  }\n}\n',
  'app/likec4.config.json': '{"name":"app"}',
  'app/model.c4': "import remote from 'provider'\n" + FAMILY_SPEC + `model {\n  local = system\n${appModel}}\n`
    + `deployment {\n  prod = zone {\n${prod}    deep = instanceOf remote.mid\n  }\n  origin = zone\n${deployment}}\n`,
  'other/likec4.config.json': '{"name":"other"}',
  'other/model.c4': `specification {\n  element system\n}\nmodel {\n  isolated = system\n${otherModel}}\n`,
});
const REPLICA = '    replica = instanceOf remote\n';

/** The SDK records of `files` for `project` (the whole workspace when omitted). */
async function sdkRecords(files: Record<string, string>, project: string | undefined, layout: boolean) {
  const configs = Object.fromEntries(Object.entries(files).filter(([file]) => file.endsWith('likec4.config.json')));
  const sources = Object.fromEntries(Object.entries(files).filter(([file]) => !file.endsWith('likec4.config.json')));
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs });
  return workspace.validateModel({ ...(project !== undefined && { project }), layout });
}

/** The text line of a record: language records with their position, `views` records without one. */
const recordLine = (record: ValidationRecord): string =>
  record.file === undefined ? `[${record.project}] ${record.message}` : `[${record.project}] ${record.file}:${record.line}:${record.column}: ${record.message}`;

/** `validate` of `dir` in `scope` with and without `--json` prints exactly `records`, exit code by their presence. */
async function expectValidateOutput(dir: string, scope: string[], layoutFlags: string[], records: ValidationRecord[]): Promise<void> {
  const json = await run('validate', '--dir', dir, ...scope, ...layoutFlags, '--json');
  expect([json.code, json.stderr]).toEqual([records.length > 0 ? 1 : 0, '']);
  expect(JSON.parse(json.stdout)).toEqual(records);
  const text = await run('validate', '--dir', dir, ...scope, ...layoutFlags);
  if (records.length === 0) {
    expect([text.code, text.stderr]).toEqual([0, '']);
    expect(text.stdout).toMatch(/^All files are valid \(\d+ file\(s\) checked\)\n$/);
  } else {
    expect([text.code, text.stdout]).toEqual([1, '']);
    expect(text.stderr).toBe(records.map((record) => `${recordLine(record)}\n`).join(''));
  }
}

describe('lc4m-15.76: validate on an affected relationship through an instance (SC-003)', SLOW, () => {
  it.each([
    ['target at the top level', familyFiles('  origin -> prod.replica.leaf\n', REPLICA)],
    ['source in the body of the instance', familyFiles('', '    replica = instanceOf remote {\n      replica.leaf -> origin\n    }\n')],
  ])('%s: one unlocated views line of app with layout, nothing without', async (_name, files) => {
    const dir = validationDirectory(files);
    try {
      for (const project of ['app', undefined]) {
        const scope = project === undefined ? [] : ['--project', project];
        const records = await sdkRecords(files, project, true);
        expect(records).toEqual([{ origin: 'views', project: 'app', message: expect.any(String) }]);
        await expectValidateOutput(dir, scope, [], records);
        const text = await run('validate', '--dir', dir, ...scope);
        expect(text.stderr).not.toMatch(/^\[app\] [^:]+\.c4:\d+:\d+:/);
        await expectValidateOutput(dir, scope, ['--no-layout'], []);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    ['a language error of the third project', familyFiles('  origin -> prod.replica.leaf\n', REPLICA, '', '  bad = missingKind\n')],
    ['a language error of the consumer', familyFiles('  origin -> prod.replica.leaf\n', REPLICA, '  bad = missingKind\n')],
  ])('%s: each scope prints its filtered, ordered records', async (_name, files) => {
    const dir = validationDirectory(files);
    try {
      for (const project of ['app', 'other', undefined]) {
        const scope = project === undefined ? [] : ['--project', project];
        for (const layout of [true, false]) {
          const records = await sdkRecords(files, project, layout);
          await expectValidateOutput(dir, scope, layout ? [] : ['--no-layout'], records);
        }
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('an empty scope exits 0: --project app --no-layout with the language error in the third project', async () => {
    const files = familyFiles('  origin -> prod.replica.leaf\n', REPLICA, '', '  bad = missingKind\n');
    const dir = validationDirectory(files);
    try {
      expect(await run('validate', '--dir', dir, '--project', 'app', '--no-layout', '--json')).toEqual({ code: 0, stdout: '[]\n', stderr: '' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
