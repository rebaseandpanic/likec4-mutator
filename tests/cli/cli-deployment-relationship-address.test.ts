import { afterEach, expect, it, vi } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { runDeploymentWrite } from '../helpers/deployment-cli.js';

const host = vi.hoisted(() => ({ separator: undefined as string | undefined }));
vi.mock('../../src/cli/encoding.js', async importOriginal => {
  const encoding = await importOriginal<typeof import('../../src/cli/encoding.js')>();
  return { ...encoding, normalizeWriteFileSelectors: (mutation: Parameters<typeof encoding.normalizeWriteFileSelectors>[0]) =>
    encoding.normalizeWriteFileSelectors(mutation, host.separator) };
});
afterEach(() => { host.separator = undefined; });

const file = 'app/dir with spaces/model.c4';
const shared = 'shared/extra.c4';
const cfg = { 'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}' };
const prefix = 'specification { deploymentNode vm relationship one }\ndeployment {\n  vm a\n  vm b\n  vm c\n';
const files = {
  ...cfg,
  [file]: prefix + `  a -[one]-> b 'Old' { description 'first' }
  a -> c 'neighbor'
  a -[one]-> b 'Old' { description 'second' }
  a -[one]-> b 'Old' { description 'third' }
}\n`,
  [shared]: "deployment { a -[one]-> b 'Old' { description 'read-only' } }\n",
};
const query = { source: { id: 'a' }, target: { id: 'b' }, matchKind: 'one', matchTitle: 'Old' };
const flags = ['--source', '{"id":"a"}', '--target', '{"id":"b"}', '--match-kind', 'one', '--match-title', 'Old'];
const project = ['--project', 'app'];
const update = { op: 'updateDeploymentRelationship', ...query, description: 'changed' };
const remove = { op: 'removeDeploymentRelationship', ...query };

it.each(['standalone', 'apply'])('A03 exposes reusable addresses and marks read-only matches in %s', async route => {
  const write = (op: 'update' | 'remove', address?: { file: string; occurrence: number }, blocked = false) => {
    const m = op === 'update' ? update : remove;
    const output = blocked ? 'existing' : undefined;
    return runDeploymentWrite(files, route === 'standalone' ? {
      command: `${op}-deployment-relationship`, flags: [
        ...flags, ...(address ? ['--address', JSON.stringify(address)] : []), ...(op === 'update' ? ['--description', 'changed'] : []),
      ], output,
    } : { mutations: [{ ...m, ...(address && { address }) }], output }, project);
  };
  const ambiguous = await write('update', undefined, true);
  expect([ambiguous.code, ambiguous.stdout]).toEqual([1, '']);
  const candidates = [...ambiguous.stderr.matchAll(/address (\{"file":.+?\})/g)].map(match => JSON.parse(match[1]!));
  expect(candidates).toEqual([1, 2, 3].map(occurrence => ({ file, occurrence })).concat({ file: shared, occurrence: 1 }));
  expect(ambiguous.stderr).toContain(`${JSON.stringify(candidates[3])} (read-only)`);
  const fieldPath = route === 'standalone' ? '--' : 'mutations[0].';
  for (const [address, field] of [
    [candidates[3], 'file'], [{ file: '/' + file, occurrence: 1 }, 'file'],
    [{ file: '../' + file, occurrence: 1 }, 'file'], [{ file, occurrence: 0 }, 'occurrence'],
  ] as const) {
    const denied = await write('remove', address, true);
    expect(denied.stderr).toContain(`${fieldPath}address.${field}:`);
    expect([denied.code, denied.stdout]).toEqual([1, '']);
    expect(denied.files).toEqual(files);
    expect(denied.output).toEqual({ 'sentinel.txt': 'keep' });
  }
  const edited = await write('update', { file: './app/temporary/../dir with spaces/model.c4', occurrence: 2 });
  expect(edited.code, edited.stderr).toBe(0);
  expect(edited.files[file]).toBe(files[file].replace("description 'second'", "description 'changed'"));
  host.separator = '\\';
  const windowsAddress = { ...candidates[1], file: candidates[1].file.replaceAll('/', '\\') };
  const windowsUpdate = await write('update', windowsAddress);
  expect(windowsUpdate.code, windowsUpdate.stderr).toBe(0);
  expect(windowsUpdate.files).toEqual({ ...files, [file]: files[file].replace("description 'second'", "description 'changed'") });
  const windows = await write('remove', windowsAddress);
  expect(windows.code, windows.stderr).toBe(0);
  expect(windows.files[file]).not.toContain("description 'second'");
  expect(windows.files[file]).toContain("description 'first'");
  expect(windows.files[file]).toContain("description 'third'");
  expect(windows.files[shared]).toBe(files[shared]);
});

it.each(['standalone', 'apply'])('A03 updates only deployment metadata through %s', async route => {
  const address = { file, occurrence: 2 };
  const metadata = { owner: 'ops' };
  const mutation = { op: 'updateDeploymentRelationship', ...query, address, metadata };
  const model = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: { [file]: files[file], [shared]: files[shared] }, configs: cfg })).bind('app');
  expect(model.updateDeploymentRelationship({ ...query, address }, { metadata })).toEqual({ changedFiles: [file] });
  const result = await runDeploymentWrite(files, route === 'standalone' ? {
    command: 'update-deployment-relationship', flags: [...flags, '--address', JSON.stringify(address), '--metadata', JSON.stringify(metadata)],
  } : { mutations: [mutation] }, project);
  expect(result.code, result.stderr).toBe(0);
  expect(result.files).toEqual({ ...files, ...model.serialize() });
  const relationships = model.listDeploymentRelationships().filter(r => r.title === 'Old');
  expect(relationships.map(({ description, metadata }) => [description, metadata])).toEqual([
    ['first', undefined], ['second', { owner: 'ops' }], ['third', undefined], ['read-only', undefined],
  ]);
});

it('A04 recalculates staged occurrences and rolls back a stale late ordinal', async () => {
  const operations = [
    { ...remove, address: { file, occurrence: 1 } },
    { ...update, address: { file, occurrence: 2 } },
  ];
  const late = { ...update, description: 'late', address: { file, occurrence: 3 } };
  const original = await runDeploymentWrite(files, { mutations: [late] }, project);
  expect(original.code, original.stderr).toBe(0);
  expect(original.files[file]).toBe(files[file].replace("description 'third'", "description 'late'"));
  const staged = await runDeploymentWrite(files, { mutations: operations }, project);
  expect(staged.code, staged.stderr).toBe(0);
  expect(staged.files[file]).toBe(files[file].replace("  a -[one]-> b 'Old' { description 'first' }\n", '')
    .replace("description 'third'", "description 'changed'"));
  for (const output of [undefined, 'existing', 'new'] as const) {
    const result = await runDeploymentWrite(files, { mutations: [...operations, late], output }, project);
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toContain('mutations[2].address.occurrence:');
    expect(result.files).toEqual(files);
    expect(result.output).toEqual(output === 'existing' ? { 'sentinel.txt': 'keep' } : undefined);
  }
});
