import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import type { SourceAddress } from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

type Files = Record<string, string>;
const roots: string[] = [];
const paths = ['standalone', 'apply'] as const;
type Transport = typeof paths[number];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function writeTree(root: string, files: Files) {
  mkdirSync(root, { recursive: true });
  for (const [file, bytes] of Object.entries(files)) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
}

function readTree(root: string): Files {
  const files: Files = {};
  function visit(prefix: string) {
    for (const entry of readdirSync(join(root, prefix), { withFileTypes: true })) {
      const key = prefix + entry.name;
      if (entry.isDirectory()) visit(key + '/');
      else files[key] = readFileSync(join(root, key), 'utf-8');
    }
  }
  visit('');
  return files;
}

function sources(files: Files): Files {
  return Object.fromEntries(Object.entries(files).filter(([file]) => file.endsWith('.c4')));
}

function sandbox(files: Files) {
  const root = mkdtempSync(join(tmpdir(), 'likec4-project-transport-'));
  roots.push(root);
  const input = join(root, 'input');
  writeTree(input, files);
  return { root, input, out: join(root, 'out'), batch: join(root, 'batch.json') };
}

type Sandbox = ReturnType<typeof sandbox>;

async function run(input: string, command: string, ...args: string[]) {
  let stdout = '';
  let stderr = '';
  const program = buildProgram({ stdout: { write: text => stdout += text }, stderr: { write: text => stderr += text } });
  const code = await program.run([command, '--dir', input, ...args]);
  return { code, stdout, stderr };
}

function apply(box: Sandbox, project: string, mutations: readonly object[], output?: string) {
  writeFileSync(box.batch, JSON.stringify({ mutations }));
  return run(box.input, 'apply', '--project', project, '--mutations', box.batch,
    ...(output === undefined ? ['--in-place'] : ['--output', output]));
}

function attempt(box: Sandbox, kind: Transport, project: string, mutation: object, flags: string[], output?: string) {
  if (kind === 'apply') return apply(box, project, [mutation], output);
  const [command, ...args] = flags;
  return run(box.input, command!, '--project', project, ...args,
    ...(output === undefined ? [] : ['--output', output]), '--json');
}

function expectField(result: Awaited<ReturnType<typeof run>>, field: string) {
  expect([result.code, result.stdout]).toEqual([1, '']);
  expect(result.stderr).toContain(`${field}:`);
}

const appFile = 'app/model.c4';
const otherFile = 'app/other.c4';
const providerFile = 'provider/model.c4';
const sharedFile = 'shared/common.c4';
const excluded = 'shared/excluded.c4';
const orphan = 'loose/orphan.c4';
const appConfig = '{name:"app",include:{paths:["../shared"]},exclude:["**/excluded.c4"]}';
const providerConfig = '{name:"provider"}';
const sharedBytes = "specification { element sharedKind }\nmodel { common = sharedKind }\n";
const providerBytes = "specification { element service }\nmodel { keep = service\n  remote = service\n  drop = service\n}\n";
const appBytes = `import { keep, drop } from 'provider'
specification { element service }
likec4lib {
  icons {
    tech:survives
    tech:obsolete
  }
}
model {
  app = service 'Original' { icon tech:survives }
  app -> keep
}
views {
  view index { include * }
}
`;
const inputFiles: Files = {
  'app/likec4.config.json': appConfig,
  'provider/likec4.config.json': providerConfig,
  [appFile]: appBytes,
  [otherFile]: '// An independent file\n',
  [providerFile]: providerBytes,
  [sharedFile]: sharedBytes,
  [excluded]: '// Excluded in each contributor\n',
};
const configuredProjects = [
  { root: 'app', config: { name: 'app', include: { paths: ['../shared'] }, exclude: ['**/excluded.c4'] }, members: [appFile, otherFile, sharedFile] },
  { root: 'provider', config: { name: 'provider' }, members: [providerFile] },
];

it('preserves signed inputs in standalone in-place and batch overlay writes', async () => {
  const files = {
    ...inputFiles,
    [appFile]: "\uFEFFimport keep from 'provider'\r\nspecification { element service }\r\nmodel { app = service 'Original' app -> keep }",
    [otherFile]: '\uFEFF// Keep this editable file verbatim\r\n',
    [sharedFile]: '\uFEFF' + sharedBytes,
    [providerFile]: '\uFEFF' + providerBytes,
  };
  const changed = "\uFEFFimport keep from 'provider'\r\nspecification { element service }\r\nmodel { app = service 'Edited' app -> keep }";
  const inPlace = sandbox(files);
  const unchanged = join(inPlace.input, otherFile);
  const oldTimestamp = new Date('2000-01-01T00:00:00Z');
  utimesSync(unchanged, oldTimestamp, oldTimestamp);
  const oldMtime = statSync(unchanged).mtimeMs;
  const standalone = await run(inPlace.input, 'update-element', '--project', 'app', '--fqn', 'app', '--title', 'Edited');
  expect([standalone.code, standalone.stderr]).toEqual([0, '']);
  expect(readTree(inPlace.input)).toEqual({ ...files, [appFile]: changed });
  expect(statSync(unchanged).mtimeMs).toBe(oldMtime);

  const overlay = sandbox(files);
  const batch = await apply(overlay, 'app', [{ op: 'updateElement', fqn: 'app', title: 'Edited' }], overlay.out);
  expect([batch.code, batch.stderr]).toEqual([0, '']);
  expect(readTree(overlay.input)).toEqual(files);
  const published = readTree(overlay.out);
  expect(published).toEqual({ [appFile]: changed, [otherFile]: files[otherFile] });
  const recomposed = Object.fromEntries(Object.entries(sources({ ...files, ...published }))
    .map(([file, source]) => [file, source.replace(/^\uFEFF/, '')]));
  await expectValidLikeC4(recomposed, { configuredProjects });
});

const orphanBytes = "specification { element looseKind }\nmodel { looseElement = looseKind }\n";
const eligible: Files = {
  ...inputFiles,
  [orphan]: orphanBytes,
  'peer/likec4.config.json': '{name:"peer",include:{paths:["../shared"]},exclude:["**/excluded.c4"]}',
  'empty/likec4.config.json': '{name:"empty"}',
};
const sharedSelections = [
  { project: 'app', file: sharedFile },
  { project: 'peer', file: sharedFile },
  { project: 'default', file: sharedFile },
  { project: 'default', file: excluded },
  { project: 'peer', file: undefined },
  { project: 'empty', file: undefined },
];
const creations = [
  { op: 'addImport', fields: { project: 'provider', name: 'remote' }, flags: ['add-import', '--provider', 'provider', '--name', 'remote'] },
  { op: 'addLibraryIcon', fields: { name: 'tech:fixture' }, flags: ['add-library-icon', '--name', 'tech:fixture'] },
];

it.each(paths.flatMap(kind => sharedSelections.flatMap(({ project, file }) => creations.map(creation => ({
  kind, project, file, creation, operation: creation.op, target: file ?? 'omitted file',
})))))('C08 $kind $operation in $project with $target rejects a noneditable destination', async ({ kind, project, file, creation }) => {
  const box = sandbox(eligible);
  const mutation = { op: creation.op, ...creation.fields, ...(file === undefined ? {} : { file }) };
  const flags = [...creation.flags, ...(file === undefined ? [] : ['--file', file])];
  expectField(await attempt(box, kind, project, mutation, flags, box.out), kind === 'apply' ? 'mutations[0].file' : '--file');
  expect(readTree(box.input)).toEqual(eligible);
  expect(existsSync(box.out)).toBe(false);
});

it.each(paths)('C08 %s exports the real orphan without either shared source', async kind => {
  const box = sandbox(eligible);
  const result = await attempt(box, kind, 'default', { op: 'addLibraryIcon', name: 'tech:fixture' },
    ['add-library-icon', '--name', 'tech:fixture'], box.out);
  expect([result.code, result.stderr]).toEqual([0, '']);
  const written = readTree(box.out);
  expect(written).toEqual({
    [orphan]: orphanBytes + '\nlikec4lib {\n  icons {\n    tech:fixture\n  }\n}\n',
  });
  expect(readTree(box.input)).toEqual(eligible);
  const matching = join(box.root, 'matching');
  writeTree(matching, eligible);
  writeTree(matching, written);
  await expectValidLikeC4(sources(readTree(matching)), { configuredProjects: [
    ...configuredProjects,
    { root: 'peer', config: { name: 'peer', include: { paths: ['../shared'] }, exclude: ['**/excluded.c4'] }, members: [sharedFile] },
    { root: 'empty', config: { name: 'empty' }, members: [] },
  ] });
});

it.each(['single', 'list'] as const)('C09 consumes, releases and removes %s imports and icons in one overlay batch', async form => {
  const introduction = [
    { op: 'addImport', project: 'provider', name: 'remote', file: appFile, form },
    { op: 'addLibraryIcon', name: 'tech:fixture', file: appFile },
    { op: 'addView', id: 'composed', type: 'element', includes: ['remote with { icon tech:fixture }'], file: appFile },
  ];
  const prefix = sandbox(inputFiles);
  const prefixResult = await apply(prefix, 'app', introduction, prefix.out);
  expect([prefixResult.code, prefixResult.stderr]).toEqual([0, '']);
  const prefixOverlay = readTree(prefix.out);
  expect(Object.keys(prefixOverlay).sort()).toEqual([appFile, otherFile]);
  expect(prefixOverlay[otherFile]).toBe(inputFiles[otherFile]);
  expect(readTree(prefix.input)).toEqual(inputFiles);
  const prefixMatching = join(prefix.root, 'matching');
  writeTree(prefixMatching, inputFiles);
  writeTree(prefixMatching, prefixOverlay);
  const prefixSources = sources(readTree(prefixMatching));
  const prefixApp = prefixSources[appFile]!;
  const addedImport = form === 'list' ? "import { keep, drop, remote } from 'provider'" : "import remote from 'provider'";
  expect(prefixApp.split('\n')).toContain(addedImport);
  expect(prefixApp).toContain('\n    include remote with { icon tech:fixture }\n');
  expect(prefixApp).toContain('\n    tech:fixture\n');
  await expectValidLikeC4(prefixSources, {
    configuredProjects,
    expectedViews: { app: ['index', 'composed'], provider: ['index'], default: [] },
  });
  const prefixLinks = await linkedCatalogueReferences(prefixSources, {
    configuredProjects, declarationLocations: true, libraryIconReferences: true,
  });
  expect(prefixLinks).toEqual(expect.arrayContaining([
    expect.objectContaining({
      file: appFile, role: 'predicate-item', text: 'remote',
      declaration: { file: providerFile, offset: providerBytes.indexOf('remote = service') },
    }),
    expect.objectContaining({
      file: appFile, role: 'library-icon', text: 'tech:fixture', target: { icon: 'tech:fixture' },
      declaration: { file: appFile, offset: prefixApp.indexOf('\n    tech:fixture\n') + '\n    '.length },
    }),
  ]));

  const box = sandbox(inputFiles);
  const result = await apply(box, 'app', [
    ...introduction,
    { op: 'replaceViewRule', id: 'composed', address: { index: 0 }, rule: {
      kind: 'include', expression: 'app with { icon tech:postgresql }',
    } },
    { op: 'removeImport', project: 'provider', name: 'remote', file: appFile },
    { op: 'removeLibraryIcon', name: 'tech:fixture', file: appFile },
  ], box.out);
  expect([result.code, result.stderr]).toEqual([0, '']);
  expect(result.stdout.trimEnd().split('\n').map(line => line.trim())).toEqual([
    "addImport: imported 'remote' from 'provider'",
    "addLibraryIcon: declared 'tech:fixture'",
    "removeImport: removed an import from 'app/model.c4'",
    "removeLibraryIcon: removed an icon from 'app/model.c4'",
    'Applied 6 mutation(s) successfully',
  ]);
  const written = readTree(box.out);
  expect(Object.keys(written).sort()).toEqual([appFile, otherFile]);
  expect(written[otherFile]).toBe(inputFiles[otherFile]);
  const addedView = "  view composed {\n    include app with { icon tech:postgresql }\n    autoLayout TopBottom\n  }\n";
  expect(written[appFile]).toContain(addedView);
  expect(written[appFile]!.replace(addedView, '').trimEnd()).toBe(appBytes.trimEnd());
  expect(readTree(box.input)).toEqual(inputFiles);

  const matching = join(box.root, 'matching');
  writeTree(matching, inputFiles);
  writeTree(matching, written);
  const recomposed = sources(readTree(matching));
  await expectValidLikeC4(recomposed, {
    configuredProjects,
    expectedViews: { app: ['index', 'composed'], provider: ['index'], default: [] },
  });
  const linked = await linkedCatalogueReferences(recomposed, { configuredProjects, declarationLocations: true });
  expect(linked).toEqual(expect.arrayContaining([
    expect.objectContaining({ file: appFile, role: 'relationship-endpoint', text: 'keep', declaration: expect.objectContaining({ file: providerFile }) }),
    expect.objectContaining({ file: appFile, role: 'predicate-item', text: 'app', target: { model: 'app' } }),
  ]));
  const icons = await run(matching, 'list-library-icon-uses', '--project', 'app', '--file', appFile, '--json');
  expect([icons.code, icons.stderr]).toEqual([0, '']);
  expect(JSON.parse(icons.stdout)).toMatchObject([
    { name: 'tech:survives', target: { kind: 'custom', file: appFile } },
    { name: 'tech:postgresql', target: { kind: 'builtin', name: 'tech:postgresql' } },
  ]);
});

const invalid = [
  {
    name: 'an unknown property',
    mutation: { op: 'addImport', project: 'provider', name: 'remote', typo: true }, batchField: 'typo',
    flags: ['add-import', '--provider', 'provider', '--name', 'remote', '--typo'], cliField: undefined,
  },
  {
    name: 'an invalid import form',
    mutation: { op: 'addImport', project: 'provider', name: 'remote', form: 'tuple' }, batchField: 'form',
    flags: ['add-import', '--provider', 'provider', '--name', 'remote', '--form', 'tuple'], cliField: '--form',
  },
  {
    name: 'a non-string icon name',
    mutation: { op: 'addLibraryIcon', name: 42 }, batchField: 'name',
    flags: ['add-library-icon'], cliField: '--name',
  },
  {
    name: 'an import missing its selector',
    mutation: { op: 'removeImport', project: 'provider' }, batchField: 'name',
    flags: ['remove-import', '--provider', 'provider'], cliField: '--name',
  },
  {
    name: 'an icon missing its selector',
    mutation: { op: 'removeLibraryIcon' }, batchField: 'name',
    flags: ['remove-library-icon'], cliField: '--name',
  },
  {
    name: 'a contradictory import address and file',
    mutation: { op: 'removeImport', address: {}, file: appFile }, batchField: 'address',
    flags: ['remove-import', '--address', '{}', '--file', appFile], cliField: '--address',
  },
  {
    name: 'a contradictory icon address and name',
    mutation: { op: 'removeLibraryIcon', address: {}, name: 'tech:obsolete' }, batchField: 'address',
    flags: ['remove-library-icon', '--address', '{}', '--name', 'tech:obsolete'], cliField: '--address',
  },
  {
    name: 'a malformed address object',
    mutation: { op: 'removeLibraryIcon', address: [] }, batchField: 'address',
    flags: ['remove-library-icon', '--address', '[]'], cliField: '--address',
  },
  {
    name: 'an unknown nested address field',
    mutation: { op: 'removeImport', address: { bogus: true } }, batchField: 'address.bogus',
    flags: ['remove-import', '--address', '{"bogus":true}'], cliField: '--address.bogus',
  },
];

it.each(invalid)('C10 rejects $name through both command paths', async ({ mutation, batchField, flags, cliField }) => {
  const box = sandbox(inputFiles);
  expectField(await apply(box, 'app', [mutation], box.out), `mutations[0].${batchField}`);
  const command = await attempt(box, 'standalone', 'app', mutation, flags, box.out);
  if (cliField === undefined) {
    expect([command.code, command.stdout]).toEqual([1, '']);
    expect(command.stderr).toContain('--typo');
  } else expectField(command, cliField);
  expect(readTree(box.input)).toEqual(inputFiles);
  expect(existsSync(box.out)).toBe(false);
});

it.each(['existing', 'new'])('C10 rejects a late semantic error with a %s destination', async mode => {
  const box = sandbox(inputFiles);
  if (mode === 'existing') writeTree(box.out, { [appFile]: 'preexisting output' });
  const first = { op: 'addLibraryIcon', name: 'tech:fixture', file: appFile };
  const later = { op: 'addImport', project: 'missing', name: 'remote', file: appFile };
  expectField(await apply(box, 'app', [first, later], box.out), 'mutations[1].project');
  expectField(await attempt(box, 'standalone', 'app', later,
    ['add-import', '--provider', 'missing', '--name', 'remote', '--file', appFile], box.out), '--provider');
  expect(readTree(box.input)).toEqual(inputFiles);
  if (mode === 'existing') expect(readTree(box.out)).toEqual({ [appFile]: 'preexisting output' });
  else expect(existsSync(box.out)).toBe(false);
});

it('C10 validates a later payload before applying a semantically invalid first operation', async () => {
  const box = sandbox(inputFiles);
  const first = { op: 'addImport', project: 'missing', name: 'remote', file: appFile };
  expectField(await apply(box, 'app', [first], box.out), 'mutations[0].project');
  const address = await readAddress(box, 'import');
  expect(address.revision).toBeDefined();
  const malformedMutations = [
    [{ op: 'removeLibraryIcon', address: [] }, 'address', 'source address object'],
    [{ op: 'removeLibraryIcon', address }, 'address.kind'],
    [{ op: 'removeImport', name: 'drop' }, 'project'],
    [{ op: 'removeImport', name: 'drop', project: 'provider', file: 42 }, 'file'],
    [{ op: 'removeImport', address, project: 'provider' }, 'address', 'supply an address or a name selector'],
    [{ op: 'addImport', name: 'remote', project: 'provider', form: 'tuple' }, 'form'],
    [{ op: 'addImport', name: 'remote', project: 'provider', file: 42 }, 'file'],
    [{ op: 'addLibraryIcon', name: 'tech:fixture', file: 42 }, 'file'],
  ] as const;
  const malformedAddresses = [
    [{ offset: -1 }, 'offset'],
    [{ offset: 0.5 }, 'offset'],
    [{ offset: Number.MAX_SAFE_INTEGER + 1 }, 'offset'],
    [{ end: address.offset }, 'end'],
    [{ end: address.offset - 1 }, 'end'],
    [{ fingerprint: 'short' }, 'fingerprint'],
    [{ fingerprint: [address.fingerprint] }, 'fingerprint'],
    [{ fingerprint: `!${address.fingerprint}` }, 'fingerprint'],
    [{ fingerprint: `${address.fingerprint}!` }, 'fingerprint'],
    [{ revision: [] }, 'revision', 'revision object'],
    [{ revision: { ...address.revision, unknown: true } }, 'revision.unknown'],
    [{ revision: { ...address.revision, version: -1 } }, 'revision.version'],
  ] as const;
  for (const [mutation, field, reason] of malformedMutations) {
    const result = await apply(box, 'app', [first, mutation], box.out);
    expectField(result, `mutations[1].${field}`);
    if (reason) expect(result.stderr).toContain(reason);
  }
  for (const [patch, field, reason] of malformedAddresses) {
    const mutation = { op: 'removeImport', address: { ...address, ...patch } };
    const result = await apply(box, 'app', [first, mutation], box.out);
    expectField(result, `mutations[1].address.${field}`);
    if (reason) expect(result.stderr).toContain(reason);
  }
  expect(readTree(box.input)).toEqual(inputFiles);
  expect(existsSync(box.out)).toBe(false);
});

it('C10 reports the project and location of a foreign use that blocks icon removal', async () => {
  const files = {
    ...inputFiles,
    [providerFile]: providerBytes + 'model {\n  observer = service {\n    icon tech:obsolete\n  }\n}\n',
  };
  const box = sandbox(files);
  const sentinel = { 'sentinel.txt': 'keep output\n' };
  writeTree(box.out, sentinel);
  const remove = { op: 'removeLibraryIcon', name: 'tech:obsolete', file: appFile };
  const standalone = await run(box.input, 'remove-library-icon', '--project', 'app', '--name', remove.name,
    '--file', appFile, '--output', box.out, '--json');
  const batch = await apply(box, 'app', [
    { op: 'updateElement', fqn: 'app', title: 'Staged title' },
    remove,
  ], box.out);
  expectField(standalone, '--name');
  expectField(batch, 'mutations[1].name');
  for (const result of [standalone, batch]) {
    expect(result.stderr.split('\n').map(line => line.trim())).toContain('[provider] provider/model.c4:8:10');
  }
  expect(readTree(box.input)).toEqual(files);
  expect(readTree(box.out)).toEqual(sentinel);
  expect(existsSync(join(box.out, 'app'))).toBe(false);
});

async function readAddress(box: Sandbox, kind: SourceAddress['kind']): Promise<SourceAddress> {
  const result = kind === 'import'
    ? await run(box.input, 'list-imports', '--project', 'app', '--json')
    : await run(box.input, 'list-library-icons', '--project', 'app', '--kind', 'custom', '--json');
  expect([result.code, result.stderr]).toEqual([0, '']);
  const items = JSON.parse(result.stdout);
  const address = kind === 'import'
    ? items.flatMap((item: { items: unknown[] }) => item.items).find((item: { name: string }) => item.name === 'drop')?.address
    : items.find((item: { name: string }) => item.name === 'tech:obsolete')?.address;
  expect(address).toMatchObject({ kind, project: 'app', file: appFile });
  return address;
}

const addressStates = [
  { changedOther: false, omitRevision: false, state: 'without source changes' },
  { changedOther: true, omitRevision: false, state: 'after another file changes' },
  { changedOther: false, omitRevision: true, state: 'without a revision' },
];

it.each(paths.flatMap(transport => (['import', 'icon'] as const).flatMap(kind => addressStates.map(state => ({
  transport, kind, ...state,
})))))('C11 $transport removes the exact $kind address $state', async ({ transport, kind, changedOther, omitRevision }) => {
  const box = sandbox(inputFiles);
  const originalAddress = await readAddress(box, kind);
  const { revision, ...portableAddress } = originalAddress;
  expect(revision).toBeDefined();
  const address = omitRevision ? portableAddress : originalAddress;
  const updated = '// An independent change\n';
  if (changedOther) writeFileSync(join(box.input, otherFile), updated);
  const remove = kind === 'import' ? { op: 'removeImport', command: 'remove-import' } : { op: 'removeLibraryIcon', command: 'remove-library-icon' };
  const result = await attempt(box, transport, 'app', { op: remove.op, address }, [remove.command, '--address', JSON.stringify(address)]);
  expect([result.code, result.stderr]).toEqual([0, '']);
  const written = readTree(box.input);
  const edited = kind === 'import' ? appBytes.replace(', drop', '') : appBytes.replace('    tech:obsolete\n', '');
  expect(written).toEqual({ ...inputFiles, [appFile]: edited, ...(changedOther ? { [otherFile]: updated } : {}) });
  await expectValidLikeC4(sources(written), { configuredProjects });
  const links = await linkedCatalogueReferences(sources(written), { configuredProjects, declarationLocations: true });
  expect(links).toEqual(expect.arrayContaining([
    expect.objectContaining({ file: appFile, role: 'relationship-endpoint', text: 'keep', declaration: expect.objectContaining({ file: providerFile }) }),
  ]));
});

const staleEdit = { op: 'updateElement', fqn: 'app', title: 'Modified' };
const editedAddressFile = appBytes.replace("'Original'", "'Modified'");
const removal = {
  import: { op: 'removeImport', command: 'remove-import' },
  icon: { op: 'removeLibraryIcon', command: 'remove-library-icon' },
};

function expectUnshiftedAddress(address: SourceAddress, refreshed: SourceAddress) {
  expect(address.end).toBeLessThan(appBytes.indexOf("'Original'"));
  expect(editedAddressFile).not.toBe(appBytes);
  expect(refreshed).toMatchObject({ offset: address.offset, end: address.end });
  expect(refreshed.fingerprint).not.toBe(address.fingerprint);
}

it.each(['import', 'icon'] as const)('C11 rejects a stale %s address after a same-width disk edit', async kind => {
  const box = sandbox(inputFiles);
  const address = await readAddress(box, kind);
  writeFileSync(join(box.input, appFile), editedAddressFile);
  expectUnshiftedAddress(address, await readAddress(box, kind));
  expectField(await run(box.input, removal[kind].command, '--project', 'app', '--address', JSON.stringify(address),
    '--output', box.out, '--json'), '--address');
  expect(readTree(box.input)).toEqual({ ...inputFiles, [appFile]: editedAddressFile });
  expect(existsSync(box.out)).toBe(false);
});

it.each(['import', 'icon'] as const)('C11 rejects a %s address made stale by the preceding batch edit', async kind => {
  const box = sandbox(inputFiles);
  const address = await readAddress(box, kind);
  const control = sandbox(inputFiles);
  const result = await apply(control, 'app', [staleEdit]);
  expect([result.code, result.stderr]).toEqual([0, '']);
  const changed = readTree(control.input);
  expect(changed).toEqual({ ...inputFiles, [appFile]: editedAddressFile });
  expectUnshiftedAddress(address, await readAddress(control, kind));
  await expectValidLikeC4(sources(changed), { configuredProjects });

  const sentinel = { 'sentinel.txt': 'keep output' };
  writeTree(box.out, sentinel);
  expectField(await apply(box, 'app', [
    staleEdit,
    { op: removal[kind].op, address },
  ], box.out), 'mutations[1].address');
  expect(readTree(box.input)).toEqual(inputFiles);
  expect(readTree(box.out)).toEqual(sentinel);
  expect(existsSync(join(box.out, 'app'))).toBe(false);
});
