import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { parseMutationsFile } from '../../src/mutations-file.js';
import { LikeC4Mutator } from '../../src/index.js';
import { runDeploymentCli, runDeploymentWrite } from '../helpers/deployment-cli.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

it('P01 stages identity, navigation and remapped occurrences before any publication', { timeout: 120_000 }, async () => {
  const file = 'model with spaces.c4';
  const text = `specification {
  element service
  deploymentNode zone
  relationship calls { title 'Inherited title' }
}
model { service a service b a -> b 'Logical' }
views { }
deployment {
  zone east
  zone west
  zone spare
  east -[calls]-> west { description 'First' }
  east -> spare 'Interleaved'
  east -[calls]-> west { description 'Second' }
  east -[calls]-> west { description 'Third' }
}
`;
  const files = { [file]: text };
  const selector = {
    op: 'updateDeploymentRelationship', source: { id: 'east' }, target: { id: 'west' },
    matchKind: 'calls', matchTitle: 'Inherited title',
  };
  const prefix = [
    { op: 'addKind', type: 'relationship', name: 'streams', title: 'New kind', file },
    { ...selector, address: { file, occurrence: 1 }, identity: { kind: 'streams', kindForm: 'dot' } },
    { op: 'addView', id: 'flow', type: 'dynamic', file, autoLayout: null },
    { op: 'addViewStep', id: 'flow', step: { source: 'a', target: 'b', title: 'One step' } },
    { op: 'updateRelationship', source: 'a', target: 'b', matchTitle: 'Logical', navigateTo: 'flow' },
    { ...selector, address: { file, occurrence: 2 }, description: 'Remapped third' },
  ];
  const late = { ...selector, address: { file, occurrence: 3 }, description: 'Old ordinal alone' };
  const original = await runDeploymentWrite(files, { mutations: [late] });
  expect([original.code, original.stderr]).toEqual([0, '']);
  expect(original.files).toEqual({ [file]: text.replace("description 'Third'", "description 'Old ordinal alone'") });

  const accepted = await runDeploymentWrite(files, { mutations: prefix, output: 'new' });
  expect([accepted.code, accepted.stderr]).toEqual([0, '']);
  expect(accepted.stdout).toContain('Applied 6 mutation(s) successfully\n');
  expect(accepted.files).toEqual(files);
  const updated = accepted.output?.[file];
  expect(updated).toBeDefined();
  for (const literal of [
    'relationship streams', "title 'New kind'", 'dynamic view flow', "a -> b 'One step'", 'navigateTo flow',
    "east .streams west { description 'First' }", "east -> spare 'Interleaved'",
    "east -[calls]-> west { description 'Second' }", "east -[calls]-> west { description 'Remapped third' }",
  ]) expect(updated).toContain(literal);
  const model = LikeC4Mutator.fromFiles({ [file]: updated! });
  expect(model.getRelationships()).toMatchObject([{ navigateTo: { text: 'flow', target: 'flow' } }]);
  expect(model.listDeploymentRelationships().map(r => [r.kind, r.title, r.description])).toEqual([
    ['streams', 'New kind', 'First'], [undefined, 'Interleaved', undefined],
    ['calls', 'Inherited title', 'Second'], ['calls', 'Inherited title', 'Remapped third'],
  ]);

  for (const output of [undefined, 'existing', 'new'] as const) {
    const denied = await runDeploymentWrite(files, { mutations: [...prefix, late], output });
    expect([denied.code, denied.stdout]).toEqual([1, '']);
    expect(denied.stderr).toContain('mutations[6].address.occurrence:');
    expect(denied.files).toEqual(files);
    expect(denied.output).toEqual(output === 'existing' ? { 'sentinel.txt': 'keep' } : undefined);
  }
});

it('P02 checks every output path before publishing an earlier safe relationship file', async () => {
  const root = mkdtempSync(join(tmpdir(), 'likec4-relationship-output-'));
  const input = join(root, 'input');
  const preview = join(root, 'preview');
  const blocked = join(root, 'blocked');
  const outside = join(root, 'outside');
  const mutationFile = join(root, 'mutations.json');
  const earlyFile = 'a-safe/model.c4';
  const lateFile = 'z-late/deployment.c4';
  const first = 'specification { deploymentNode zone relationship calls }\ndeployment { zone east }\n';
  const last = 'deployment {\n  zone west\n}\n';
  const mutate = { op: 'addDeploymentRelationship', source: { id: 'east' }, target: { id: 'west' },
    placement: 'top', file: lateFile, kind: 'calls', kindForm: 'dot' };
  const apply = (output: string) => runDeploymentCli(['apply', '--dir', input, '--mutations', mutationFile, '--output', output]);
  const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8');
  try {
    mkdirSync(join(input, 'a-safe'), { recursive: true });
    mkdirSync(join(input, 'z-late'));
    mkdirSync(blocked);
    mkdirSync(outside);
    writeFileSync(join(input, earlyFile), first);
    writeFileSync(join(input, lateFile), last);
    writeFileSync(join(blocked, 'sentinel.txt'), 'keep previous output');
    writeFileSync(join(outside, 'deployment.c4'), 'keep outside target');
    symlinkSync(outside, join(blocked, 'z-late'), 'junction');
    writeFileSync(mutationFile, JSON.stringify({ mutations: [mutate] }));

    const accepted = await apply(preview);
    expect([accepted.code, accepted.stderr]).toEqual([0, '']);
    expect(read(preview, earlyFile)).toBe(first);
    expect(read(preview, lateFile)).toBe('deployment {\n  zone west\n  east .calls west\n}\n');
    const denied = await apply(blocked);
    expect([denied.code, denied.stdout]).toEqual([1, '']);
    expect(read(input, earlyFile)).toBe(first);
    expect(read(input, lateFile)).toBe(last);
    expect(read(blocked, 'sentinel.txt')).toBe('keep previous output');
    expect(read(outside, 'deployment.c4')).toBe('keep outside target');
    expect(readdirSync(blocked).sort()).toEqual(['sentinel.txt', 'z-late']);
    expect(existsSync(join(blocked, 'a-safe'))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('resolves ordinals after an earlier removal and publishes no prefix when a formerly valid ordinal fails', async () => {
  const first = '  extend app { #one }\r\n';
  const foreign = '  extend other { #three }\r\n';
  const second = '  extend app { #two }\r\n';
  const third = '  extend app { #three }\r\n';
  const extensions = 'model {\r\n' + first + foreign + second + third + '}\r\n';
  const files = {
    'base.c4': 'specification { element service tag one tag two tag three tag fresh }\nmodel { app = service other = service }\n',
    'ext.c4': extensions,
    'other.c4': 'model { isolated = service }\n',
  };
  const selector = { fqn: 'app', file: 'ext.c4' };
  const prefix = [
    { op: 'removeElementExtend', ...selector, occurrence: 1 },
    { op: 'updateElementExtend', ...selector, occurrence: 2, tags: ['fresh'] },
  ];
  const late = { op: 'updateElementExtend', ...selector, occurrence: 3, tags: ['one'] };
  expect(parseMutationsFile({ mutations: [...prefix, late] }).mutations).toEqual([...prefix, late]);

  const root = mkdtempSync(join(tmpdir(), 'likec4-extension-batch-'));
  const input = join(root, 'input');
  const changes = join(root, 'changes.json');
  const successful = join(root, 'successful');
  const oldOrdinal = join(root, 'old-ordinal');
  const existing = join(root, 'existing');
  const absent = join(root, 'absent');
  const read = (folder: string) => Object.fromEntries(readdirSync(folder).map(file => [file, readFileSync(join(folder, file), 'utf8')]));
  async function apply(mutations: object[], destination: readonly string[]) {
    writeFileSync(changes, JSON.stringify({ mutations }), 'utf8');
    let stdout = '';
    let stderr = '';
    const program = buildProgram({ stdout: { write: text => stdout += text }, stderr: { write: text => stderr += text } });
    const code = await program.run(['apply', '--dir', input, '--mutations', changes, ...destination]);
    return { code, stdout, stderr };
  }
  try {
    mkdirSync(input);
    for (const [file, text] of Object.entries(files)) writeFileSync(join(input, file), text, 'utf8');
    mkdirSync(existing);
    writeFileSync(join(existing, 'sentinel.txt'), 'keep output\n', 'utf8');

    const original = await apply([late], ['--output', oldOrdinal]);
    expect([original.code, original.stderr]).toEqual([0, '']);
    expect(read(oldOrdinal)).toEqual({ ...files, 'ext.c4': extensions.replace(third, third.replace('#three', '#one')) });
    const accepted = await apply(prefix, ['--output', successful]);
    expect([accepted.code, accepted.stderr]).toEqual([0, '']);
    expect(accepted.stdout).toContain('Applied 2 mutation(s) successfully\n');
    const expected = { ...files, 'ext.c4': 'model {\r\n' + foreign + second + third.replace('#three', '#fresh') + '}\r\n' };
    expect(read(successful)).toEqual(expected);
    expect(read(input)).toEqual(files);

    for (const destination of [['--in-place'], ['--output', existing], ['--output', absent]]) {
      const failed = await apply([...prefix, late], destination);
      expect([failed.code, failed.stdout]).toEqual([1, '']);
      expect(failed.stderr).toContain('mutations[2].occurrence: [occurrence-out-of-range]');
      expect(read(input)).toEqual(files);
      expect(read(successful)).toEqual(expected);
      expect(read(existing)).toEqual({ 'sentinel.txt': 'keep output\n' });
      expect(existsSync(absent)).toBe(false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('C04 refuses a late declaration-placement failure before publishing any batch file', async () => {
  const files = {
    'a.c4': 'specification { element service }\r\nmodel { first = service }\r\n',
    'b.c4': "model { second = service 'Title' }\nviews { view broken of second.missing { include * } }\n",
  };
  const first = { op: 'updateElement', fqn: 'first', declarationForm: 'kind-first' };
  const later = { op: 'updateElement', fqn: 'second', summary: 'Valid summary', textPlacement: { summary: 'inline' } };
  expect(parseMutationsFile({ mutations: [first, later] }).mutations).toEqual([first, later]);
  expect(await linkedCatalogueReferences(files)).toContainEqual(expect.objectContaining({ text: 'second.missing', target: null }));

  const root = mkdtempSync(join(tmpdir(), 'likec4-declaration-batch-'));
  const input = join(root, 'input');
  const existing = join(root, 'existing');
  const missing = join(root, 'missing');
  const preview = join(root, 'preview');
  const changes = join(root, 'changes.json');
  const read = (dir: string) => Object.fromEntries(readdirSync(dir).map(file => [file, readFileSync(join(dir, file), 'utf8')]));
  async function apply(mutations: object[], args: string[]) {
    writeFileSync(changes, JSON.stringify({ mutations }), 'utf8');
    let stdout = '';
    let stderr = '';
    const program = buildProgram({ stdout: { write: s => { stdout += s; } }, stderr: { write: s => { stderr += s; } } });
    const status = await program.run(['apply', '--dir', input, '--mutations', changes, ...args]);
    return { status, stdout, stderr };
  }
  try {
    mkdirSync(input);
    mkdirSync(existing);
    for (const [file, contents] of Object.entries(files)) writeFileSync(join(input, file), contents, 'utf8');
    writeFileSync(join(existing, 'sentinel.txt'), 'keep', 'utf8');
    const control = await apply([first], ['--output', preview]);
    expect([control.status, control.stderr]).toEqual([0, '']);
    expect(read(preview)).toEqual({ ...files, 'a.c4': files['a.c4'].replace('first = service', 'service first') });
    expect(read(input)).toEqual(files);
    for (const flags of [['--in-place'], ['--output', existing], ['--output', missing]]) {
      const result = await apply([first, later], flags);
      expect([result.status, result.stdout]).toEqual([1, '']);
      expect(result.stderr).toContain('mutations[1].textPlacement.summary:');
      expect(read(input)).toEqual(files);
      expect(read(existing)).toEqual({ 'sentinel.txt': 'keep' });
      expect(existsSync(missing)).toBe(false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('whole-batch publication for nested flow writes', () => {
  const files = {
    'model.c4': 'specification { element system }\nmodel { a = system b = system c = system }\n',
    'first.c4': [
      'views {', '  dynamic view first {', "    alt 'Dispatch' {",
      "      when 'Primary' { a -> b 'Before' }", '    }', '  }', '}', '',
    ].join('\n'),
    'second.c4': 'views {\n  dynamic view second\n}\n',
  };
  const prefix = [
    { op: 'updateViewStep', id: 'first', address: { path: [0, 0, 0], text: "a -> b 'Before'" }, patch: { title: 'First write' } },
    { op: 'addViewFlow', id: 'second', path: [0], flow: { keyword: 'opt', statements: [{ source: 'b', target: 'c' }] } },
  ];
  const updated = {
    'model.c4': files['model.c4'],
    'first.c4': files['first.c4'].replace("a -> b 'Before'", "a -> b 'First write'"),
    'second.c4': 'views {\n  dynamic view second {\n    opt {\n      b -> c\n    }\n  }\n}\n',
  };

  it.each([
    {
      name: 'recursively malformed authored step',
      later: { op: 'addViewFlow', id: 'second', path: [1], flow: { keyword: 'alt', parts: [
        { keyword: 'when', statements: [{ source: 'b', target: 'c', unsupported: true }] },
      ] } },
      field: 'flow.parts[0].statements[0].unsupported',
    },
    {
      name: 'well-formed guard that is stale after the prefix',
      later: { op: 'updateViewStep', id: 'first', address: { path: [0, 0, 0], text: "a -> b 'Before'" }, patch: { title: 'Later write' } },
      field: 'address.text',
    },
  ])('keeps both source files and all output destinations with a $name', async ({ later, field }) => {
    const root = mkdtempSync(join(tmpdir(), 'likec4-flow-batch-'));
    const read = (path: string) => Object.fromEntries(readdirSync(path).map((file) => [file, readFileSync(join(path, file), 'utf8')]));
    const input = join(root, 'input');
    const mutationsFile = join(root, 'mutations.json');
    const preview = join(root, 'preview');
    const absent = join(root, 'absent');
    const existing = join(root, 'existing');
    async function apply(mutations: object[], destination: string[]) {
      writeFileSync(mutationsFile, JSON.stringify({ mutations }), 'utf8');
      let stdout = '';
      let stderr = '';
      const program = buildProgram({ stdout: { write: (s) => { stdout += s; } }, stderr: { write: (s) => { stderr += s; } } });
      const status = await program.run(['apply', '--dir', input, '--mutations', mutationsFile, ...destination]);
      return { status, stdout, stderr };
    }
    try {
      mkdirSync(input);
      for (const [name, text] of Object.entries(files)) writeFileSync(join(input, name), text, 'utf8');
      mkdirSync(existing);
      writeFileSync(join(existing, 'sentinel.txt'), 'keep existing output\n', 'utf8');

      const control = await apply(prefix, ['--output', preview]);
      expect(control.status, control.stderr).toBe(0);
      expect(control.stderr).toBe('');
      expect(control.stdout).toBe('Applied 2 mutation(s) successfully\n');
      expect(read(preview)).toEqual(updated);
      expect(read(input)).toEqual(files);

      for (const destination of [['--in-place'], ['--output', absent], ['--output', existing]]) {
        const rejected = await apply([...prefix, later], destination);
        expect(rejected.status).toBe(1);
        expect(rejected.stdout).toBe('');
        expect(rejected.stderr.startsWith('Error: mutations[2].' + field + ': '), rejected.stderr).toBe(true);
        expect(read(input)).toEqual(files);
        expect(read(preview)).toEqual(updated);
        expect(existsSync(absent)).toBe(false);
        expect(read(existing)).toEqual({ 'sentinel.txt': 'keep existing output\n' });
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('lc4m-59 R074: view identity steps resolve at their own state and a late refusal publishes nothing', () => {
  // Bound p1 and p2 both read the read-only shared/tour.c4 through `include.paths`;
  // its `extends landing` links to p1's and to p2's own `landing`.
  const config = (name: string) => JSON.stringify({ name, include: { paths: ['../shared'] } });
  const files = {
    'p1/likec4.config.json': config('p1'),
    'p2/likec4.config.json': config('p2'),
    'p1/model.c4': 'specification { element system }\nmodel {\n  app = system\n  db = system\n}\n',
    'p1/views.c4': 'views {\n  view landing of app {\n    include *\n  }\n  view {\n    include app\n  }\n' +
      '  view board {\n    include *\n  }\n  view chart {\n    include app\n  }\n}\n',
    'p1/other.c4': 'views {\n}\n',
    'p2/model.c4': 'specification { element system }\nmodel {\n  app = system\n}\nviews {\n  view landing {\n    include *\n  }\n}\n',
    'shared/tour.c4': 'views {\n  view tour extends landing {\n    include *\n  }\n}\n',
  };
  const steps = [
    // The new unnamed view is p1/views.c4 #2, after the existing unnamed one.
    { op: 'addView', id: null, type: 'element', file: 'p1/views.c4', target: 'db' },
    // #2 exists only after the creation.
    { op: 'updateView', id: { file: 'p1/views.c4', occurrence: 2 }, title: 'Created' },
    { op: 'renameView', id: 'board', newId: 'overview' },
    { op: 'moveView', id: { file: 'p1/views.c4', occurrence: 2 }, file: 'p1/other.c4' },
    { op: 'updateView', id: 'chart', type: 'dynamic' },
  ];
  // Renaming `landing` would rewrite the shared reference, which is `edited` in p1 and `other` in p2.
  const late = { op: 'renameView', id: 'landing', newId: 'home' };
  const changed = {
    ...files,
    'p1/views.c4': 'views {\n  view landing of app {\n    include *\n  }\n  view {\n    include app\n  }\n' +
      '  view overview {\n    include *\n  }\n  dynamic view chart {\n    include app\n  }\n}\n',
    'p1/other.c4': "views {\n  view of db {\n    title 'Created'\n    include *\n    autoLayout TopBottom\n  }\n}\n",
  };
  const read = (dir: string): Record<string, string> => {
    const tree: Record<string, string> = {};
    const walk = (current: string, prefix: string): void => {
      for (const entry of readdirSync(current, { withFileTypes: true })) {
        if (entry.isDirectory()) walk(join(current, entry.name), `${prefix}${entry.name}/`);
        else tree[`${prefix}${entry.name}`] = readFileSync(join(current, entry.name), 'utf8');
      }
    };
    walk(dir, '');
    return tree;
  };
  /** Every entry under `dir`, directories (with a trailing `/`) included, sorted. */
  const entries = (dir: string): string[] =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .map(entry => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/') + (entry.isDirectory() ? '/' : ''))
      .sort();

  it.each(['in-place', 'missing output', 'existing output'] as const)('%s', { timeout: 120_000 }, async (mode) => {
    const root = mkdtempSync(join(tmpdir(), 'likec4-view-identity-batch-'));
    const changes = join(root, 'changes.json');
    const output = join(root, 'output');
    const setup = (name: string): string => {
      const dir = join(root, name);
      for (const [file, text] of Object.entries(files)) {
        mkdirSync(join(dir, file, '..'), { recursive: true });
        writeFileSync(join(dir, file), text, 'utf8');
      }
      return dir;
    };
    async function apply(dir: string, mutations: object[], destination: string[]) {
      writeFileSync(changes, JSON.stringify({ mutations }), 'utf8');
      let stdout = '';
      let stderr = '';
      const program = buildProgram({ stdout: { write: s => stdout += s }, stderr: { write: s => stderr += s } });
      const code = await program.run(['apply', '--dir', dir, '--mutations', changes, '--project', 'p1', ...destination]);
      return { code, stdout, stderr };
    }
    try {
      const control = setup('control');
      const accepted = await apply(control, steps, ['--in-place']);
      expect([accepted.code, accepted.stderr]).toEqual([0, '']);
      // The step lines (two addresses around the rename line), then one summary line.
      const lines = accepted.stdout.split('\n');
      expect(lines).toHaveLength(5);
      expect(lines[4]).toBe('');
      expect(lines.filter(line => line.startsWith('address: '))).toEqual(['address: p1/views.c4 #2', 'address: p1/other.c4 #1']);
      expect([lines[0], lines[2]]).toEqual(['address: p1/views.c4 #2', 'address: p1/other.c4 #1']);
      expect(lines[1]).not.toBe('');
      expect(lines[3]).not.toBe('');
      expect(lines[3]!.startsWith('address: ')).toBe(false);
      expect(read(control)).toEqual(changed);

      const input = setup('input');
      if (mode === 'existing output') {
        mkdirSync(output);
        writeFileSync(join(output, 'sentinel.txt'), 'keep this output\n', 'utf8');
      }
      const inputEntries = entries(input);
      const rejected = await apply(input, [...steps, late], mode === 'in-place' ? ['--in-place'] : ['--output', output]);
      expect([rejected.code, rejected.stdout]).toEqual([1, '']);
      const [first, ...items] = rejected.stderr.split('\n');
      expect(first!.startsWith('Error: mutations[5].newId: [interpretation-conflict] '), rejected.stderr).toBe(true);
      expect(items).toEqual(['  shared/tour.c4:2:21 landing', '    [p1] edited', '    [p2] other p2/model.c4:6:8', '']);
      expect(read(input)).toEqual(files);
      expect(entries(input)).toEqual(inputEntries);
      if (mode === 'existing output') {
        // No file or directory, empty ones included, appears in the existing output.
        expect(entries(output)).toEqual(['sentinel.txt']);
        expect(read(output)).toEqual({ 'sentinel.txt': 'keep this output\n' });
      } else expect(existsSync(output)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('Later rejected batch is filesystem-atomic', () => {
  const files = {
    'model.c4': "\uFEFFspecification { element service }\r\nmodel { a = service b = service a -> b 'before' }",
    'extend.c4': "\uFEFFmodel { extend a -> b 'before' { metadata { team 'ops' } } }\n",
  };
  const first = { op: 'renameElement', fqn: 'a', newName: 'renamed' };
  const later = { op: 'updateElement', fqn: 'b', style: { color: 'undeclaredPaint' } };
  const modes = ['in-place', 'missing output', 'existing output'] as const;

  it.each(modes)('keeps signed source bytes, files and stdout for %s', { timeout: 60_000 }, async (mode) => {
    const root = mkdtempSync(join(tmpdir(), 'likec4-mutator-batch-atomic-'));
    const output = join(root, 'output');
    function setup(name: string): string {
      const dir = join(root, name);
      mkdirSync(dir);
      for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text, 'utf8');
      return dir;
    }
    const read = (dir: string) => Object.fromEntries(readdirSync(dir).map((file) => [file, readFileSync(join(dir, file), 'utf8')]));
    async function apply(dir: string, mutations: object[], flags: string[]) {
      const input = join(root, 'mutations.json');
      writeFileSync(input, JSON.stringify({ mutations }), 'utf8');
      let stdout = '', stderr = '';
      const program = buildProgram({ stdout: { write: (s) => { stdout += s; } }, stderr: { write: (s) => { stderr += s; } } });
      const status = await program.run(['apply', '--dir', dir, '--mutations', input, ...flags]);
      return { status, stdout, stderr };
    }
    try {
      const control = setup('control');
      const accepted = await apply(control, [first], ['--in-place']);
      expect([accepted.status, accepted.stderr]).toEqual([0, '']);
      expect(accepted.stdout).toContain('renameElement');
      const changed = read(control);
      expect(changed).toEqual({
        'model.c4': "\uFEFFspecification { element service }\r\nmodel { renamed = service b = service renamed -> b 'before' }",
        'extend.c4': "\uFEFFmodel { extend renamed -> b 'before' { metadata { team 'ops' } } }\n",
      });
      await expectValidLikeC4(Object.fromEntries(Object.entries(changed).map(([file, source]) => [file, source.slice(1)])));

      const input = setup('source');
      if (mode === 'existing output') {
        mkdirSync(output);
        writeFileSync(join(output, 'sentinel.txt'), 'keep this output\n');
      }
      const rejected = await apply(input, [first, later], mode === 'in-place' ? ['--in-place'] : ['--output', output]);
      expect(rejected.status).toBe(1);
      expect(rejected.stderr).toContain('Error: mutations[1].style.color:');
      expect(rejected.stdout).toBe('');
      expect(read(input)).toEqual(files);
      if (mode === 'existing output') expect(read(output)).toEqual({ 'sentinel.txt': 'keep this output\n' });
      else expect(existsSync(output)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
