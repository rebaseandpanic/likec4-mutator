import { existsSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep, win32 } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { LikeC4Workspace } from '../../src/index.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

const selectorSeparator = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock('../../src/cli/encoding.js', async importOriginal => {
  const encoding = await importOriginal<typeof import('../../src/cli/encoding.js')>();
  return {
    ...encoding,
    normalizeWriteFileSelectors: (mutation: Parameters<typeof encoding.normalizeWriteFileSelectors>[0]) =>
      encoding.normalizeWriteFileSelectors(mutation, selectorSeparator.value),
  };
});

type Files = Record<string, string>;
const paths = ['standalone', 'apply'] as const;
type WritePath = typeof paths[number];
const roots: string[] = [];
const edit = { op: 'updateElement', fqn: 'app', title: 'Selected' };
const model = (title: string) => `specification { element service }\nmodel { app = service '${title}' }\n`;
const selected = "specification { element service }\nmodel { app = service 'Selected' }\n";

afterEach(() => {
  selectorSeparator.value = undefined;
  for (const path of roots.splice(0)) rmSync(path, { recursive: true, force: true });
});

function writeTree(root: string, files: Files) {
  mkdirSync(root, { recursive: true });
  for (const [file, bytes] of Object.entries(files)) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
}

/** Record directory entries as well as bytes and symbolic links. */
function snapshot(root: string): Files {
  const entries: Files = {};
  function visit(prefix: string) {
    for (const name of readdirSync(join(root, prefix))) {
      const key = prefix + name;
      const path = join(root, key);
      const stat = lstatSync(path);
      if (stat.isDirectory()) {
        entries[key + '/'] = '';
        visit(key + '/');
      } else {
        entries[key] = stat.isSymbolicLink() ? `link to ${readlinkSync(path)}` : readFileSync(path, 'utf-8');
      }
    }
  }
  visit('');
  return entries;
}

function filesAt(root: string): Files {
  return Object.fromEntries(Object.entries(snapshot(root)).filter(([file]) => !file.endsWith('/')));
}

function sources(files: Files): Files {
  return Object.fromEntries(Object.entries(files).filter(([file]) => file.endsWith('.c4')));
}

function sandbox(files: Files) {
  const root = mkdtempSync(join(tmpdir(), 'likec4-project-write-'));
  roots.push(root);
  const input = join(root, 'input');
  const out = join(root, 'out');
  const batch = join(root, 'mutations.json');
  writeTree(input, files);
  writeFileSync(batch, JSON.stringify({ mutations: [edit] }));
  return { root, input, out, batch };
}

type Sandbox = ReturnType<typeof sandbox>;

async function update(kind: WritePath, box: Sandbox, project?: string, output?: string) {
  const args = kind === 'standalone'
    ? ['update-element', '--fqn', edit.fqn, '--title', edit.title]
    : ['apply', '--mutations', box.batch, '--in-place'];
  args.push('--dir', box.input);
  if (project !== undefined) args.push('--project', project);
  if (output !== undefined) args.push('--output', output);
  return invoke(args);
}

async function invoke(args: string[]) {
  let stdout = '';
  let stderr = '';
  const program = buildProgram({ stdout: { write: text => stdout += text }, stderr: { write: text => stderr += text } });
  const code = await program.run(args);
  return { code, stdout, stderr };
}

it('rejects link replacement into a read-only extension and rolls back a successful batch prefix', async () => {
  const main = 'app/model.c4';
  const extension = 'shared/links.c4';
  const content = {
    [main]: "specification { element service }\nmodel {\n  api = service 'Original'\n}\n",
    [extension]: "model {\r\n  extend api { link: https://moved.example 'Old'; // keep LF\n"
      + "    metadata { owner 'ops' }\r\n  }\r\n}\r\n",
  };
  const editable = { ...content, 'likec4.config.json': '{"name":"app"}' };
  const readonly = { ...content, 'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}' };
  const links = [{ url: 'https://moved.example', label: 'New' }];
  const first = { op: 'updateElement', fqn: 'api', title: 'First change' };
  const second = { op: 'updateElement', fqn: 'api', links };
  const args = ['update-element', '--project', 'app', '--fqn', 'api', '--links', JSON.stringify(links)];

  const control = sandbox(editable);
  const accepted = await invoke([...args, '--dir', control.input]);
  expect([accepted.code, accepted.stderr]).toEqual([0, '']);
  const published = filesAt(control.input);
  expect(published).toEqual({
    ...editable,
    [main]: "specification { element service }\nmodel {\n  api = service 'Original' {\n    link https://moved.example 'New'\n  }\n}\n",
    [extension]: "model {\r\n  extend api {\r\n  // keep LF\n    metadata { owner 'ops' }\r\n  }\r\n}\r\n",
  });
  await expectValidLikeC4(sources(published));

  const rejected = sandbox(readonly);
  const sdk = (await LikeC4Workspace.fromDirectory(rejected.input)).bind('app');
  expect(() => sdk.updateElement('api', { links })).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'file' }));
  expect(sdk.serialize()).toEqual(content);
  const before = snapshot(rejected.input);
  const standalone = await invoke([...args, '--dir', rejected.input, '--output', rejected.out]);
  expect([standalone.code, standalone.stdout]).toEqual([1, '']);
  expect(snapshot(rejected.input)).toEqual(before);
  expect(existsSync(rejected.out)).toBe(false);

  const prefix = sandbox(readonly);
  const apply = (box: Sandbox, output: string[]) => invoke([
    'apply', '--project', 'app', '--dir', box.input, '--mutations', box.batch, ...output,
  ]);
  writeFileSync(prefix.batch, JSON.stringify({ mutations: [first] }));
  const partial = await apply(prefix, ['--in-place']);
  expect([partial.code, partial.stderr]).toEqual([0, '']);
  expect(filesAt(prefix.input)).toEqual({
    ...readonly, [main]: "specification { element service }\nmodel {\n  api = service 'First change'\n}\n",
  });

  const oldOutput = join(rejected.root, 'old-output');
  writeTree(oldOutput, { [main]: 'Existing overlay\n' });
  const initialOutput = snapshot(oldOutput);
  writeFileSync(rejected.batch, JSON.stringify({ mutations: [first, second] }));
  for (const output of [['--in-place'], ['--output', rejected.out], ['--output', oldOutput]]) {
    const batch = await apply(rejected, output);
    expect([batch.code, batch.stdout]).toEqual([1, '']);
    expect(batch.stderr).toContain('mutations[1].file:');
    expect(snapshot(rejected.input)).toEqual(before);
    expect(snapshot(oldOutput)).toEqual(initialOutput);
    expect(existsSync(rejected.out)).toBe(false);
  }
});

async function mutate(kind: WritePath, box: Sandbox, mutation: object, args: string[]) {
  const directory = ['--dir', box.input, '--project', 'app'];
  if (kind === 'standalone') return invoke([...args, ...directory]);
  writeFileSync(box.batch, JSON.stringify({ mutations: [mutation] }));
  return invoke(['apply', '--mutations', box.batch, '--in-place', ...directory]);
}

const alpha = {
  'alpha/likec4.config.json': '{name:"alpha"}',
  'alpha/model.c4': model('Alpha'),
};
const beta = {
  'beta/likec4.config.json': '{name:"beta"}',
  'beta/model.c4': model('Beta'),
};
const loose = { 'orphan.c4': model('Orphan') };
const alphaProject = { root: 'alpha', config: { name: 'alpha' }, members: ['alpha/model.c4'] };
const betaProject = { root: 'beta', config: { name: 'beta' }, members: ['beta/model.c4'] };

it.each([
  { name: 'explicit sibling with the same FQN', files: { ...alpha, ...beta, ...loose }, project: 'beta', file: 'beta/model.c4', configured: [alphaProject, betaProject] },
  { name: 'exact default beside one named project', files: { ...alpha, ...loose }, project: 'default', file: 'orphan.c4', configured: [alphaProject] },
  { name: 'omitted selection with one named project', files: { ...alpha, ...loose }, project: undefined, file: 'alpha/model.c4', configured: [alphaProject] },
])('C05 selects $name in both write paths', async ({ files, project, file, configured }) => {
  const expected = { ...files, [file]: selected };
  const outputs: Files[] = [];
  for (const kind of paths) {
    const box = sandbox(files);
    const result = await update(kind, box, project);
    expect([result.code, result.stderr]).toEqual([0, '']);
    const written = filesAt(box.input);
    expect(written).toEqual(expected);
    await expectValidLikeC4(sources(written), { configuredProjects: configured });
    outputs.push(written);
  }
  expect(outputs[0]).toEqual(outputs[1]);
});

it.each(paths.flatMap(kind => [undefined, 'absent'].map(project => ({ kind, project }))))(
  'C05 $kind rejects selector $project with available IDs before publication', async ({ kind, project }) => {
    const box = sandbox({ ...alpha, ...beta });
    writeTree(box.out, { 'keep.txt': 'preexisting output' });
    const before = snapshot(box.root);
    const result = await update(kind, box, project, box.out);
    expect([result.code, result.stdout]).toEqual([1, '']);
    if (project === undefined) expect(result.stderr).not.toContain('undefined');
    else expect(result.stderr).toContain(project);
    for (const id of ['alpha', 'beta', 'default']) expect(result.stderr).toContain(id);
    expect(snapshot(box.root)).toEqual(before);
  },
);

const first = 'app/a-safe/first.c4';
const middle = 'app/y-pair/middle.c4';
const last = 'app/z-late/last.c4';
const overlayFiles: Files = {
  'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]},exclude:["**/excluded.c4"],manualLayouts:{outDir:"manual"}}',
  [first]: model('Original'),
  [middle]: '// Unchanged editable source\r\nmodel { copy = service }\r\n',
  [last]: 'model { last = service }\n',
  'app/manual/index.likec4.snap': '{}\n',
  'app/images/logo.svg': '<svg/>',
  'provider/likec4.config.json': '{name:"provider"}',
  'provider/remote.c4': 'specification { element remoteKind }\nmodel { remote = remoteKind }\n',
  'shared/common.c4': '// Shared contribution\nmodel { shared = service }\n',
  'shared/excluded.c4': '// Excluded from every matching project\n',
};
const configured = [
  {
    root: 'app',
    config: { name: 'app', include: { paths: ['../shared'] }, exclude: ['**/excluded.c4'], manualLayouts: { outDir: 'manual' } },
    members: ['app/a-safe/first.c4', 'app/y-pair/middle.c4', 'app/z-late/last.c4', 'shared/common.c4'],
  },
  { root: 'provider', config: { name: 'provider' }, members: ['provider/remote.c4'] },
];

it.each(paths)('C06 %s exports only the complete editable overlay and keeps input untouched', async kind => {
  const box = sandbox(overlayFiles);
  const before = snapshot(box.input);
  const result = await update(kind, box, 'app', box.out);
  expect([result.code, result.stderr]).toEqual([0, '']);
  const written = filesAt(box.out);
  expect(written).toEqual({ [first]: selected, [middle]: overlayFiles[middle], [last]: overlayFiles[last] });
  expect(snapshot(box.input)).toEqual(before);

  const matching = join(box.root, 'matching');
  writeTree(matching, overlayFiles);
  writeTree(matching, written);
  await expectValidLikeC4(sources(filesAt(matching)), { configuredProjects: configured });
});

it.skipIf(process.platform === 'win32')(
  'C06 preserves case-distinct overlay destinations on a case-sensitive filesystem', async ({ skip }) => {
    const main = 'app/model.c4';
    const control = 'app/Model.c4';
    const controlSource = 'model { control = service }\n';
    for (const kind of paths) {
      const box = sandbox({ 'app/likec4.config.json': '{name:"app"}', [main]: model('Original') });
      if (existsSync(join(box.input, control))) skip();
      writeTree(box.input, { [control]: controlSource });
      const before = snapshot(box.input);

      const result = await update(kind, box, 'app', box.out);
      expect([result.code, result.stderr], kind).toEqual([0, '']);
      const written = filesAt(box.out);
      expect(written).toEqual({ [main]: selected, [control]: controlSource });
      expect(snapshot(box.input)).toEqual(before);
      await expectValidLikeC4(written, {
        configuredProjects: [{ root: 'app', config: { name: 'app' }, members: [main, control] }],
      });
    }
  },
);

it.each(paths.flatMap(kind => ['same root', 'root alias', 'no output', 'nested copy'].map(mode => ({ kind, mode }))))(
  'C06 $kind classifies flat $mode by physical destination', async ({ kind, mode }) => {
    const files = { 'a/model.c4': model('Original'), 'z/control.c4': '// Unchanged source\nmodel { control = service }\n' };
    const box = sandbox(files);
    const untouched = join(box.input, 'z/control.c4');
    utimesSync(untouched, 1_600_000_000, 1_600_000_000);
    const time = statSync(untouched, { bigint: true }).mtimeNs;
    const nested = join(box.input, 'copied');
    if (mode === 'root alias') symlinkSync(box.input, box.out, 'junction');
    const output = mode === 'same root' ? box.input : mode === 'root alias' ? box.out : mode === 'nested copy' ? nested : undefined;
    const result = await update(kind, box, undefined, output);
    expect([result.code, result.stderr]).toEqual([0, '']);
    const expected = { ...files, 'a/model.c4': selected };
    const written = filesAt(mode === 'nested copy' ? nested : box.input);
    expect(written).toEqual(expected);
    expect(statSync(untouched, { bigint: true }).mtimeNs).toBe(time);
    if (mode === 'nested copy') expect(readFileSync(join(box.input, 'a/model.c4'), 'utf-8')).toBe(files['a/model.c4']);
    await expectValidLikeC4(written);
  },
);

const disjointOutput = 'A configured output directory must be physically disjoint from the input workspace';
const inputCollision = `Output target for '${last}' collides with an input file`;
const duplicateDestination = `Multiple output files identify the target for '${last}'`;
const conflicts: Array<{ name: string; reason: string; prepare: (box: Sandbox) => string; files?: Files; applyOnly?: true }> = [
  { name: 'configured descendant', reason: disjointOutput, prepare: box => join(box.input, 'new-copy') },
  { name: 'configured ancestor', reason: disjointOutput, prepare: box => box.root },
  { name: 'configured same root', reason: disjointOutput, prepare: box => box.input },
  {
    name: 'configured aliased descendant', reason: disjointOutput,
    prepare: box => {
      symlinkSync(join(box.input, 'app'), box.out, 'junction');
      return join(box.out, 'new-copy');
    },
  },
  ...['provider/remote.c4', 'shared/common.c4'].map(file => ({
    name: `target hardlinked to ${file}`, reason: inputCollision,
    prepare: (box: Sandbox) => {
      linkSync(join(box.input, file), join(box.out, last));
      return box.out;
    },
  })),
  {
    name: 'target hardlinked to the batch file', reason: inputCollision, applyOnly: true,
    prepare: box => {
      linkSync(box.batch, join(box.out, last));
      return box.out;
    },
  },
  {
    name: 'target is the batch file', reason: inputCollision, applyOnly: true,
    prepare: box => {
      box.batch = join(box.out, last);
      writeFileSync(box.batch, JSON.stringify({ mutations: [edit] }));
      return box.out;
    },
  },
  {
    name: 'two new targets behind aliased directories', reason: duplicateDestination,
    files: { ...overlayFiles, 'app/y-pair/last.c4': 'model { duplicateTarget = service }\n' },
    prepare: box => {
      const firstDirectory = dirname(join(box.out, middle));
      const secondDirectory = dirname(join(box.out, last));
      mkdirSync(firstDirectory, { recursive: true });
      rmdirSync(secondDirectory);
      symlinkSync(firstDirectory, secondDirectory, 'junction');
      return box.out;
    },
  },
  {
    name: 'two targets hardlinked to the same file', reason: duplicateDestination,
    prepare: box => {
      writeFileSync(join(box.out, last), 'destination sentinel');
      mkdirSync(dirname(join(box.out, middle)), { recursive: true });
      linkSync(join(box.out, last), join(box.out, middle));
      return box.out;
    },
  },
  {
    name: 'parent is a regular file', reason: 'Output parent is not a directory',
    prepare: box => {
      rmdirSync(dirname(join(box.out, last)));
      writeFileSync(dirname(join(box.out, last)), 'parent sentinel');
      return box.out;
    },
  },
  {
    name: 'target is a directory', reason: 'Output target is not a regular file',
    prepare: box => {
      mkdirSync(join(box.out, last));
      return box.out;
    },
  },
];

it.each(conflicts.flatMap(({ name, reason, prepare, files, applyOnly }) =>
  (applyOnly ? ['apply'] as const : paths).map(kind => ({ name, reason, kind, prepare, files }))))(
  'C07 $kind rejects $name before any publication', async ({ kind, prepare, name, reason, files }) => {
    const box = sandbox(files ?? overlayFiles);
    if (name !== 'configured aliased descendant') {
      writeTree(box.out, { 'keep.txt': 'keep output' });
      mkdirSync(dirname(join(box.out, last)), { recursive: true });
    }
    const output = prepare(box);
    const before = snapshot(box.root);
    const result = await update(kind, box, 'app', output);
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toContain(reason);
    expect(snapshot(box.root)).toEqual(before);
    expect(existsSync(join(output, first))).toBe(output === box.input);
  },
);

it('C07 validates the output root for an empty project and batch', async () => {
  const box = sandbox({ 'empty/likec4.config.json': '{name:"empty"}', ...beta });
  writeFileSync(box.batch, JSON.stringify({ mutations: [] }));
  writeFileSync(box.out, 'preexisting file');
  const validOutput = join(box.root, 'valid-output');
  writeTree(validOutput, { 'keep.txt': 'preexisting directory member' });
  const before = snapshot(box.root);

  const accepted = await update('apply', box, 'empty', validOutput);
  expect([accepted.code, accepted.stderr]).toEqual([0, '']);
  expect(snapshot(box.root)).toEqual(before);

  const denied = await update('apply', box, 'empty', box.out);
  expect([denied.code, denied.stdout]).toEqual([1, '']);
  expect(denied.stderr).toContain('Output root is not a directory');
  expect(snapshot(box.root)).toEqual(before);
});

it.each(paths)('C07 %s reports a late output path outside the overlay before publication', async kind => {
  const box = sandbox(overlayFiles);
  const sibling = join(box.root, 'sibling');
  writeTree(sibling, { 'last.c4': 'existing sibling file' });
  const escapedParent = dirname(join(box.out, last));
  mkdirSync(dirname(escapedParent), { recursive: true });
  symlinkSync(sibling, escapedParent, 'junction');
  const before = snapshot(box.root);

  const denied = await update(kind, box, 'app', box.out);
  expect([denied.code, denied.stdout]).toEqual([1, '']);
  expect(denied.stderr).toContain(last);
  expect(denied.stderr).toContain('resolves outside the output directory');
  expect(snapshot(box.root)).toEqual(before);
});

it.each(paths.flatMap(kind => ['in-place', 'overlay'].map(mode => ({ kind, mode }))))(
  'C07 $kind rejects a multiply linked $mode target before publication', async ({ kind, mode }) => {
    const protectedFile = 'app/manual/index.likec4.snap';
    const dependent = 'model { last = service\n  last -> app\n}\n';
    const box = sandbox({ ...overlayFiles, [last]: dependent });
    const protectedPath = join(box.input, protectedFile);
    const earlier = join(box.input, first);
    const output = mode === 'overlay' ? ['--output', box.out] : [];
    if (mode === 'in-place') {
      rmSync(protectedPath);
      linkSync(join(box.input, last), protectedPath);
      utimesSync(earlier, 1_600_000_000, 1_600_000_000);
    } else {
      writeTree(box.out, { 'keep.txt': 'existing output' });
      mkdirSync(dirname(join(box.out, last)), { recursive: true });
      linkSync(protectedPath, join(box.out, last));
    }
    const args = kind === 'standalone'
      ? ['rename-element', '--fqn', 'app', '--new-name', 'renamed']
      : ['apply', '--mutations', box.batch, '--in-place'];
    if (kind === 'apply') {
      writeFileSync(box.batch, JSON.stringify({ mutations: [{ op: 'renameElement', fqn: 'app', newName: 'renamed' }] }));
    }
    const before = snapshot(box.root);
    const earlierTime = statSync(earlier, { bigint: true }).mtimeNs;
    const result = await invoke([...args, '--dir', box.input, '--project', 'app', ...output]);
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toContain('Output target has multiple hard links');
    expect(snapshot(box.root)).toEqual(before);
    expect(statSync(earlier, { bigint: true }).mtimeNs).toBe(earlierTime);
    expect(existsSync(join(box.out, first))).toBe(false);
  },
);

it.each(paths)('C07 %s preserves a source that is also an inherited configuration file', async kind => {
  const inherited = 'app/inherited.json';
  const files = {
    ...overlayFiles,
    'app/likec4.config.json': '{name:"app",extends:"inherited.json",include:{paths:["../shared"]},exclude:["**/excluded.c4"]}',
    [last]: '',
  };
  const add = { op: 'addElement', kind: 'service', id: 'extra', file: last };
  const args = ['add-element', '--kind', 'service', '--id', 'extra', '--file', last];

  const independent = sandbox({ ...files, [inherited]: '' });
  const accepted = await mutate(kind, independent, add, args);
  expect([accepted.code, accepted.stderr]).toEqual([0, '']);
  expect(filesAt(independent.input)[last]).toContain('extra = service');

  const shared = sandbox(files);
  const target = join(shared.input, last);
  symlinkSync(target, join(shared.input, inherited), 'file');
  expect(statSync(target).nlink).toBe(1);
  const before = snapshot(shared.input);
  const denied = await mutate(kind, shared, add, args);
  expect([denied.code, denied.stdout]).toEqual([1, '']);
  expect(snapshot(shared.input)).toEqual(before);
});

const nestedPath = 'app/nested/model.c4';
const nestedProject = { root: 'app', config: { name: 'app' }, members: [nestedPath] };
const selectorProvider = {
  root: 'provider', config: { name: 'provider' }, members: ['provider/model.c4'],
};
const nestedModel = `specification { element service }
model {
  app = service
  target = service
  app -> target 'Original relation'
}
views {
  view overview { include * }
}
likec4lib { icons { tech:nested-fixture tech:by-name-fixture tech:rename-address tech:rename-name } }
import { addressed, named } from 'provider'
`;

it.each(paths.flatMap(kind => [
  { kind, mode: 'host separator', separator: undefined },
  { kind, mode: 'simulated Windows separator', separator: win32.sep },
]))('C05 $kind uses the $mode in nested file selectors', async ({ kind, separator }) => {
  selectorSeparator.value = separator;
  const providerSource = 'specification { element service }\nmodel { addressed = service named = service }\n';
  const box = sandbox({
    'app/likec4.config.json': '{name:"app"}',
    [nestedPath]: nestedModel,
    'provider/likec4.config.json': '{name:"provider"}',
    'provider/model.c4': providerSource,
  });
  const file = nestedPath.split('/').join(separator ?? sep);
  const metadata = { file: 'literal\\path' };
  const block = { file, index: 0 };
  const position = { file, line: 5, column: 3 };
  const icons = await invoke(['list-library-icons', '--dir', box.input, '--project', 'app', '--kind', 'custom', '--json']);
  expect([icons.code, icons.stderr]).toEqual([0, '']);
  const toRename = JSON.parse(icons.stdout).find((entry: { name: string }) => entry.name === 'tech:rename-address');
  const renameAddress = { ...toRename.address, file };
  const renamed = await mutate(kind, box, { op: 'renameLibraryIcon', address: renameAddress, newName: 'tech:via-address' },
    ['rename-library-icon', '--address', JSON.stringify(renameAddress), '--new-name', 'tech:via-address']);
  expect([renamed.code, renamed.stderr]).toEqual([0, '']);
  const fresh = await invoke(['list-library-icons', '--dir', box.input, '--project', 'app', '--kind', 'custom', '--json']);
  const icon = JSON.parse(fresh.stdout).find((entry: { name: string }) => entry.name === 'tech:nested-fixture');
  expect(icon).toMatchObject({ name: 'tech:nested-fixture', address: { file: nestedPath } });
  const address = { ...icon.address, file };

  const cases = [
    {
      mutation: { op: 'addElement', kind: 'service', id: 'extra', file, metadata },
      args: ['add-element', '--kind', 'service', '--id', 'extra', '--file', file, '--metadata', JSON.stringify(metadata)],
    },
    {
      mutation: { op: 'updateViewsBlock', block, folder: 'Nested folder' },
      args: ['update-views-block', '--block', JSON.stringify(block), '--folder', 'Nested folder'],
    },
    {
      mutation: { op: 'updateRelationship', source: 'app', target: 'target', position, label: 'Edited relation' },
      args: ['update-relationship', '--source', 'app', '--target', 'target', '--position', JSON.stringify(position), '--label', 'Edited relation'],
    },
    {
      mutation: { op: 'replaceViewRule', id: 'overview', address: { index: 0 }, rule: { kind: 'include', expression: 'target' } },
      args: ['replace-view-rule', '--id', 'overview', '--address', '{"index":0}', '--rule', '{"kind":"include","expression":"target"}'],
    },
    {
      mutation: { op: 'removeImport', project: 'provider', name: 'named', file },
      args: ['remove-import', '--provider', 'provider', '--name', 'named', '--file', file],
    },
    {
      mutation: { op: 'removeLibraryIcon', name: 'tech:by-name-fixture', file },
      args: ['remove-library-icon', '--name', 'tech:by-name-fixture', '--file', file],
    },
    {
      mutation: { op: 'renameLibraryIcon', name: 'tech:rename-name', file, newName: 'tech:via-name' },
      args: ['rename-library-icon', '--name', 'tech:rename-name', '--file', file, '--new-name', 'tech:via-name'],
    },
  ];
  // Consume the address before editing its file, so it still denotes the same bytes.
  const removed = await mutate(kind, box, { op: 'removeLibraryIcon', address },
    ['remove-library-icon', '--address', JSON.stringify(address)]);
  expect([removed.code, removed.stderr]).toEqual([0, '']);
  const list = await invoke(['list-imports', '--dir', box.input, '--project', 'app', '--json']);
  expect([list.code, list.stderr]).toEqual([0, '']);
  const [declaration] = JSON.parse(list.stdout);
  expect(declaration).toMatchObject({ project: 'provider', items: [{ name: 'addressed', address: { file: nestedPath } }, { name: 'named' }] });
  const importAddress = { ...declaration.items[0].address, file };
  const addressed = await mutate(kind, box, { op: 'removeImport', address: importAddress },
    ['remove-import', '--address', JSON.stringify(importAddress)]);
  expect([addressed.code, addressed.stderr]).toEqual([0, '']);
  const retained = await invoke(['list-imports', '--dir', box.input, '--project', 'app', '--json']);
  expect([retained.code, retained.stderr]).toEqual([0, '']);
  expect(JSON.parse(retained.stdout)).toMatchObject([{ items: [{ name: 'named' }] }]);
  for (const { mutation, args } of cases) {
    const result = await mutate(kind, box, mutation, args);
    expect([result.code, result.stderr]).toEqual([0, '']);
  }
  const written = filesAt(box.input);
  expect(written[nestedPath]).toContain("views 'Nested folder'");
  expect(written[nestedPath]).toContain("app -> target 'Edited relation'");
  expect(written[nestedPath]).toContain('include target');
  expect(written[nestedPath]).not.toContain('tech:nested-fixture');
  expect(written[nestedPath]).not.toContain('tech:by-name-fixture');
  expect(written[nestedPath]).toContain('tech:via-address tech:via-name');
  expect(written[nestedPath]).not.toContain("from 'provider'");
  expect(written['provider/model.c4']).toBe(providerSource);
  const result = await invoke(['get-element', '--dir', box.input, '--project', 'app', '--fqn', 'extra', '--json']);
  expect([result.code, result.stderr]).toEqual([0, '']);
  expect(JSON.parse(result.stdout)).toMatchObject({ fqn: 'extra', metadata });
  const alias = ['.', file].join(separator ?? sep);
  expect((await mutate(kind, box, { op: 'addElement', kind: 'service', id: 'nope', file: alias },
    ['add-element', '--kind', 'service', '--id', 'nope', '--file', alias])).code).toBe(1);
  expect(filesAt(box.input)).toEqual(written);
  await expectValidLikeC4(sources(written), { configuredProjects: [nestedProject, selectorProvider] });
});

it.skipIf(sep !== '/').each(paths)('C05 %s preserves a literal backslash in a POSIX file selector', async kind => {
  const file = 'app/nested/literal\\piece.c4';
  const box = sandbox({ 'app/likec4.config.json': '{name:"app"}', [file]: model('Original') });
  const result = await mutate(kind, box, { op: 'addElement', kind: 'service', id: 'extra', file },
    ['add-element', '--kind', 'service', '--id', 'extra', '--file', file]);
  expect([result.code, result.stderr]).toEqual([0, '']);
  const written = filesAt(box.input);
  expect(Object.keys(sources(written))).toEqual([file]);
  expect(written[file]).toContain('extra = service');
  await expectValidLikeC4(sources(written), { configuredProjects: [{ ...nestedProject, members: [file] }] });
});
