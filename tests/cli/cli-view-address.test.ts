/**
 * The view selector through the CLI and `apply` (lc4m-59 US-2, P6, INV-1,
 * INV-6; rows R007–R011 of the lc4m-59 test matrix): `--id` as a literal id
 * or `--view-address` as an unnamed view address, the flag paths of every
 * refusal, the order of the selector check in a batch, addresses resolved
 * against the numbering left by earlier batch steps, the read commands, and
 * the address file normalization of a bound project.
 *
 * Expected sides: the files the SDK writes for the same call, LikeC4
 * 1.60.0's parse of the written files, and the contract's flag paths.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvalidWriteError, LikeC4Workspace, ViewIdentityError } from '../../src/index.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { runDeploymentCli, runDeploymentWrite } from '../helpers/deployment-cli.js';
import { expectValidLikeC4, parsedViews } from '../helpers/likec4-model.js';

const SLOW = { timeout: 300_000 };

const host = vi.hoisted(() => ({ separator: undefined as string | undefined }));
vi.mock('../../src/cli/encoding.js', async (importOriginal) => {
  const encoding = await importOriginal<typeof import('../../src/cli/encoding.js')>();
  return {
    ...encoding,
    normalizeWriteFileSelectors: (mutation: Parameters<typeof encoding.normalizeWriteFileSelectors>[0]) =>
      encoding.normalizeWriteFileSelectors(mutation, host.separator),
  };
});
afterEach(() => {
  host.separator = undefined;
});

const SPEC = `specification {
  element system
  element container
}
model {
  app = system {
    web = container
    api = container
  }
}
`;

/** The R004 fixture: two unnamed element views, a named one between them; the second has three rules. */
const FILES = {
  'a.c4': `${SPEC}views {
  view of app.web {
    include *
  }
  view named {
    include *
  }
  view of app.api {
    include *
    exclude app.web
    style app.api {
      color red
    }
  }
}
`,
};
const SECOND = { file: 'a.c4', occurrence: 2 };
const ADDRESS = ['--view-address', JSON.stringify(SECOND)];

/** One write as a command with its flags (besides the selector), as a mutation (besides `op` and `id`) and as the SDK call. */
interface Write {
  op: string;
  command: string;
  flags: string[];
  fields: Record<string, unknown>;
  sdk?: (m: LikeC4Mutator) => unknown;
}

const json = (value: unknown) => JSON.stringify(value);

const VIEW_WRITES: Write[] = [
  { op: 'updateView', command: 'update-view', flags: ['--title', 'Second'], fields: { title: 'Second' },
    sdk: (m) => m.updateView(SECOND, { title: 'Second' }) },
  { op: 'removeView', command: 'remove-view', flags: [], fields: {}, sdk: (m) => m.removeView(SECOND) },
  { op: 'addViewRule', command: 'add-view-rule', flags: ['--rule', json({ kind: 'exclude', expression: 'app' })],
    fields: { rule: { kind: 'exclude', expression: 'app' } }, sdk: (m) => m.addViewRule(SECOND, { kind: 'exclude', expression: 'app' }) },
  { op: 'replaceViewRule', command: 'replace-view-rule',
    flags: ['--address', json({ index: 1 }), '--rule', json({ kind: 'include', expression: 'app.web' })],
    fields: { address: { index: 1 }, rule: { kind: 'include', expression: 'app.web' } },
    sdk: (m) => m.replaceViewRule(SECOND, { index: 1 }, { kind: 'include', expression: 'app.web' }) },
  { op: 'updateViewRule', command: 'update-view-rule',
    flags: ['--address', json({ index: 2 }), '--patch', json({ kind: 'style', style: { color: 'green' } })],
    fields: { address: { index: 2 }, patch: { kind: 'style', style: { color: 'green' } } },
    sdk: (m) => m.updateViewRule(SECOND, { index: 2 }, { kind: 'style', style: { color: 'green' } }) },
  { op: 'moveViewRule', command: 'move-view-rule', flags: ['--from', json({ index: 1 }), '--to', json([0])],
    fields: { from: { index: 1 }, to: [0] }, sdk: (m) => m.moveViewRule(SECOND, { index: 1 }, [0]) },
  { op: 'removeViewRule', command: 'remove-view-rule', flags: ['--address', json({ index: 1 })],
    fields: { address: { index: 1 } }, sdk: (m) => m.removeViewRule(SECOND, { index: 1 }) },
];

const STEP = { source: 'app.web', target: 'app.api' };
const STEP_WRITES: Write[] = [
  { op: 'addViewFlow', command: 'add-view-flow', flags: ['--path', json([0]), '--flow', json({ keyword: 'alt', parts: [{ keyword: 'when', statements: [{ source: 'app.web', target: 'app.api' }] }] })],
    fields: { path: [0], flow: { keyword: 'alt', parts: [{ keyword: 'when', statements: [{ source: 'app.web', target: 'app.api' }] }] } } },
  { op: 'addViewFlowPart', command: 'add-view-flow-part', flags: ['--path', json([0, 0]), '--part', json({ keyword: 'else', statements: [{ source: 'app.web', target: 'app.api' }] })],
    fields: { path: [0, 0], part: { keyword: 'else', statements: [{ source: 'app.web', target: 'app.api' }] } } },
  { op: 'updateViewFlow', command: 'update-view-flow', flags: ['--address', json({ path: [0] }), '--patch', json({ title: 'T' })],
    fields: { address: { path: [0] }, patch: { title: 'T' } } },
  { op: 'updateViewFlowPart', command: 'update-view-flow-part', flags: ['--address', json({ path: [0, 0] }), '--patch', json({ title: 'T' })],
    fields: { address: { path: [0, 0] }, patch: { title: 'T' } } },
  { op: 'removeViewFlowPart', command: 'remove-view-flow-part', flags: ['--address', json({ path: [0, 0] })],
    fields: { address: { path: [0, 0] } } },
  { op: 'addViewStep', command: 'add-view-step', flags: ['--step', json(STEP)], fields: { step: STEP } },
  { op: 'addViewChain', command: 'add-view-chain',
    flags: ['--chain', json({ segments: [STEP, { target: 'app.web' }] })],
    fields: { chain: { segments: [STEP, { target: 'app.web' }] } } },
  { op: 'addViewChainSegment', command: 'add-view-chain-segment',
    flags: ['--address', json({ path: [0] }), '--at', '1', '--segment', json({ target: 'app.api' })],
    fields: { address: { path: [0] }, at: 1, segment: { target: 'app.api' } } },
  { op: 'removeViewChainSegment', command: 'remove-view-chain-segment',
    flags: ['--address', json({ path: [0], segment: 0 })],
    fields: { address: { path: [0], segment: 0 } } },
  { op: 'moveViewFlowPart', command: 'move-view-flow-part',
    flags: ['--from', json({ path: [0, 0] }), '--to', json([0, 1])],
    fields: { from: { path: [0, 0] }, to: [0, 1] } },
  { op: 'updateViewStep', command: 'update-view-step', flags: ['--address', json({ path: [0] }), '--patch', json({ title: 'T' })],
    fields: { address: { path: [0] }, patch: { title: 'T' } } },
  { op: 'moveViewStep', command: 'move-view-step', flags: ['--from', json({ path: [0] }), '--to', json([1])],
    fields: { from: { path: [0] }, to: [1] } },
  { op: 'removeViewStep', command: 'remove-view-step', flags: ['--address', json({ path: [0] })], fields: { address: { path: [0] } } },
  { op: 'addViewParallel', command: 'add-view-parallel', flags: ['--steps', json([STEP])], fields: { steps: [STEP] } },
];

/** Both routes of one write, with the selector given as CLI flags and as the mutation's `id`. */
async function both(write: Write, flags: string[], id: unknown, files: Record<string, string> = FILES, options: string[] = []) {
  const [standalone, batch] = await Promise.all([
    runDeploymentWrite(files, { command: write.command, flags: [...flags, ...write.flags] }, options),
    runDeploymentWrite(files, { mutations: [{ op: write.op, ...(id !== undefined && { id }), ...write.fields }] }, options),
  ]);
  return { standalone, batch };
}

/** A refusal: exit 1, nothing on stdout, files unchanged, the message on `prefix`. */
function expectRefused(result: Awaited<ReturnType<typeof runDeploymentWrite>>, prefix: string, files: Record<string, string> = FILES) {
  expect([result.code, result.stdout]).toEqual([1, '']);
  expect(result.stderr).toContain(prefix);
  expect(result.files).toEqual(files);
}

describe('R008: the view selector through the commands and apply', SLOW, () => {
  it.each(VIEW_WRITES.map((write) => [write.command, write] as const))('%s: an address edits what the SDK edits', async (_, write) => {
    const sdk = LikeC4Mutator.fromFiles(FILES);
    write.sdk!(sdk);
    const expected = sdk.serialize();
    expect(expected).not.toEqual(FILES);
    const { standalone, batch } = await both(write, ADDRESS, SECOND);
    for (const result of [standalone, batch]) {
      expect(result.code, result.stderr).toBe(0);
      expect(result.files).toEqual(expected);
    }
  });

  it('remove-view: an address is printed in the released result line as <file> #<occurrence>', async () => {
    const remove = VIEW_WRITES.find((write) => write.op === 'removeView')!;
    const { standalone, batch } = await both(remove, ADDRESS, SECOND);
    expect(standalone.stdout.split('\n')).toEqual(['  removeView: removed a.c4 #2', '']);
    expect(batch.stdout.split('\n')).toEqual(['  removeView: removed a.c4 #2', 'Applied 1 mutation(s) successfully', '']);
  });

  it.each(STEP_WRITES.map((write) => [write.command, write] as const))('%s: an address is refused as not a dynamic view', async (_, write) => {
    const { standalone, batch } = await both(write, ADDRESS, SECOND);
    // Refused on the selector with nothing written; the message text is not part of the contract.
    expectRefused(standalone, '--view-address: ');
    expectRefused(batch, 'mutations[0].id: ');
  });

  const update = VIEW_WRITES[0]!;
  it.each([
    ['invalid JSON', ['--view-address', '{bad'], undefined, '--view-address: ', undefined],
    // A JSON string is not an address, though it spells the id of a view.
    ['a JSON string', ['--view-address', json('named')], undefined, '--view-address: ', undefined],
    ['a wrong shape', ['--view-address', json({ file: 'a.c4' })], { file: 'a.c4' }, '--view-address: ', 'mutations[0].id: '],
    ['a file that is not a string', ['--view-address', json({ file: 1, occurrence: 1 })], { file: 1, occurrence: 1 },
      '--view-address.file: ', 'mutations[0].id.file: '],
    ['occurrence 0', ['--view-address', json({ file: 'a.c4', occurrence: 0 })], { file: 'a.c4', occurrence: 0 },
      '--view-address.occurrence: ', 'mutations[0].id.occurrence: '],
    ['a file that is not loaded', ['--view-address', json({ file: 'b.c4', occurrence: 1 })], { file: 'b.c4', occurrence: 1 },
      '--view-address.file: ', 'mutations[0].id.file: '],
    ['an occurrence past the end', ['--view-address', json({ file: 'a.c4', occurrence: 3 })], { file: 'a.c4', occurrence: 3 },
      '--view-address.occurrence: ', 'mutations[0].id.occurrence: '],
  ] as const)('update-view: %s', async (_, flags, id, flagPrefix, batchPrefix) => {
    const { standalone, batch } = await both(update, [...flags], id);
    expectRefused(standalone, flagPrefix);
    if (batchPrefix !== undefined) expectRefused(batch, batchPrefix);
  });

  it.each(VIEW_WRITES.map((write) => [write.command, write] as const))('%s: both selector flags, or neither, are refused on --id', async (_, write) => {
    const together = await runDeploymentWrite(FILES, { command: write.command, flags: ['--id', 'named', ...ADDRESS, ...write.flags] });
    expectRefused(together, '--id: ');
    const neither = await runDeploymentWrite(FILES, { command: write.command, flags: write.flags });
    expectRefused(neither, '--id: ');
  });

  it('update-view: a malformed address is refused before a malformed --order, as apply checks the selector first', async () => {
    const result = await runDeploymentWrite(FILES, {
      command: 'update-view', flags: ['--view-address', json({ file: 'a.c4', occurrence: 0 }), '--order', 'junk'],
    });
    expectRefused(result, '--view-address.occurrence: ');
    expect(result.stderr).not.toContain('--order');
  });

  it('update-view: a missing selector is refused on --id before a malformed --order', async () => {
    const result = await runDeploymentWrite(FILES, { command: 'update-view', flags: ['--order', 'junk'] });
    expectRefused(result, '--id: ');
    expect(result.stderr).not.toContain('--order');
  });

  it('--id is a literal id: JSON text names no view', async () => {
    const id = json({ file: 'a.c4', occurrence: 1 });
    // The SDK refuses the same string as an id that names no view: not a selector error, no reason.
    const sdk = LikeC4Mutator.fromFiles(FILES);
    let refusal: unknown;
    try {
      sdk.updateView(id, { title: 'X' });
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(InvalidWriteError);
    expect(refusal).not.toBeInstanceOf(ViewIdentityError);
    expect(refusal).toMatchObject({ field: 'id' });
    expect(refusal).not.toHaveProperty('reason');
    expect(sdk.serialize()).toEqual(FILES);

    const result = await runDeploymentWrite(FILES, { command: 'update-view', flags: ['--id', id, '--title', 'X'] });
    expectRefused(result, '--id: ');
    expect(result.stderr).toBe(`Error: --id: ${(refusal as InvalidWriteError).detail}\n`);
  });
});

describe('R009: in a batch, the selector is checked before unknown fields', SLOW, () => {
  it('a malformed id with an unknown field is refused on mutations[0].id', async () => {
    const result = await runDeploymentWrite(FILES, { mutations: [{ op: 'updateView', id: 5, bogus: true }] });
    expectRefused(result, 'mutations[0].id: ');
    expect(result.stderr).not.toContain('bogus');
  });

  it('an empty id with an unknown field is refused on mutations[0].id', async () => {
    const result = await runDeploymentWrite(FILES, { mutations: [{ op: 'updateView', id: '', bogus: true }] });
    expectRefused(result, 'mutations[0].id: ');
    expect(result.stderr).not.toContain('bogus');
  });
});

describe('R007: a later batch step resolves addresses against the new numbering', SLOW, () => {
  it('after removing unnamed #1, #1 is the former #2', async () => {
    const result = await runDeploymentWrite(FILES, { mutations: [
      { op: 'removeView', id: { file: 'a.c4', occurrence: 1 } },
      { op: 'updateView', id: { file: 'a.c4', occurrence: 1 }, title: 'Former second' },
    ] });
    expect(result.code, result.stderr).toBe(0);
    await expectValidLikeC4(result.files);
    const unnamed = (await parsedViews(result.files)).filter((entry) => !entry.named).map((entry) => [entry.view.viewOf, entry.view.title]);
    expect(unnamed).toEqual([['app.api', 'Former second']]);
  });

  it('after a folder change moves unnamed #1 to a later block, #1 is the former #2', async () => {
    const result = await runDeploymentWrite(FILES, { mutations: [
      { op: 'updateView', id: { file: 'a.c4', occurrence: 1 }, folder: 'Later' },
      { op: 'updateView', id: { file: 'a.c4', occurrence: 1 }, title: 'Now first' },
    ] });
    expect(result.code, result.stderr).toBe(0);
    await expectValidLikeC4(result.files);
    const unnamed = (await parsedViews(result.files)).filter((entry) => !entry.named);
    expect(unnamed.map((entry) => [entry.view.viewOf, entry.folder])).toEqual([['app.api', undefined], ['app.web', 'Later']]);
    expect(unnamed[0]!.view.title).toBe('Now first');
  });
});

describe('R010: the read commands', SLOW, () => {
  it('get-view --view-address prints getView of the address', async () => {
    // The CLI reads a directory as a workspace bound to its default project, as `get-view` does.
    const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: FILES });
    const expected = workspace.bind('default').getView(SECOND);
    expect(expected).not.toBeNull();
    const asJson = await runDeploymentWrite(FILES, { command: 'get-view', flags: [...ADDRESS, '--json'] });
    expect([asJson.code, asJson.stderr]).toEqual([0, '']);
    expect(JSON.parse(asJson.stdout)).toEqual(JSON.parse(JSON.stringify(expected)));
    const text = await runDeploymentWrite(FILES, { command: 'get-view', flags: ADDRESS });
    expect([text.code, text.stderr]).toEqual([0, '']);
    const lines = text.stdout.split('\n');
    expect(lines).toContain('Address: a.c4 #2');
    expect(lines.some((line) => line.startsWith('ID:'))).toBe(false);
  });

  it('an address past the end is not found', async () => {
    const result = await runDeploymentWrite(FILES, { command: 'get-view', flags: ['--view-address', json({ file: 'a.c4', occurrence: 3 })] });
    expect([result.code, result.stdout]).toEqual([1, '']);
  });

  it('a malformed address fails before the workspace is loaded', async () => {
    const result = await runDeploymentCli(['get-view', '--dir', '/nonexistent/lc4m-view-address', '--view-address', json({ file: 'a.c4', occurrence: 0 })]);
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toContain('--view-address.occurrence: ');
  });

  it.each([['no selector', []], ['an empty --id', ['--id', '']]])('get-view with %s fails on --id before the workspace is loaded', async (_, flags) => {
    const result = await runDeploymentCli(['get-view', '--dir', '/nonexistent/lc4m-view-address', ...flags]);
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toContain('--id: ');
  });

  it('list-views prints the address, list-views-blocks keeps <unnamed>', async () => {
    const views = await runDeploymentWrite(FILES, { command: 'list-views', flags: [] });
    expect(views.code, views.stderr).toBe(0);
    expect(views.stdout.split('\n').map((line) => line.split('  ')[0])).toEqual(['a.c4 #1', 'named', 'a.c4 #2', '']);
    const blocks = await runDeploymentWrite(FILES, { command: 'list-views-blocks', flags: [] });
    expect(blocks.code, blocks.stderr).toBe(0);
    expect(blocks.stdout).toContain('views: <unnamed>, named, <unnamed>');
  });
});

describe('R011 (bound): address files use the bound key normalization', SLOW, () => {
  const files = {
    'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}',
    'app/model.c4': `${SPEC}views {\n  view of app.web {\n    include *\n  }\n}\n`,
    'shared/views.c4': 'views {\n  view of app.api {\n    include *\n  }\n}\n',
  };
  const project = ['--project', 'app'];
  const update = (file: string) =>
    runDeploymentWrite(files, { command: 'update-view', flags: ['--view-address', json({ file, occurrence: 1 }), '--title', 'Picked'] }, project);
  const picked = files['app/model.c4'].replace('view of app.web {\n', "view of app.web {\n    title 'Picked'\n");

  it('a backslash path selects with a backslash host separator and misses with the default one', async () => {
    host.separator = '\\';
    const windows = await update('app\\model.c4');
    expect(windows.code, windows.stderr).toBe(0);
    expect(windows.files).toEqual({ ...files, 'app/model.c4': picked });
    host.separator = undefined;
    expectRefused(await update('app\\model.c4'), '--view-address.file: ', files);
  });

  it.each([['\\'], [undefined]])('./app/tmp/../model.c4 selects with separator %s', async (separator) => {
    host.separator = separator;
    const result = await update('./app/tmp/../model.c4');
    expect(result.code, result.stderr).toBe(0);
    expect(result.files).toEqual({ ...files, 'app/model.c4': picked });
  });

  it('with a backslash host separator, unnamed creation through add-view and apply writes what the SDK writes', async () => {
    host.separator = '\\';
    const sdk = LikeC4Mutator.fromFiles(FILES);
    sdk.addView({ id: null, type: 'element' });
    const expected = sdk.serialize();
    expect(expected).not.toEqual(FILES);
    const [standalone, batch] = await Promise.all([
      runDeploymentWrite(FILES, { command: 'add-view', flags: ['--unnamed', '--type', 'element'] }),
      runDeploymentWrite(FILES, { mutations: [{ op: 'addView', id: null, type: 'element' }] }),
    ]);
    for (const result of [standalone, batch]) {
      expect(result.code, result.stderr).toBe(0);
      expect(result.files).toEqual(expected);
    }
  });

  it('an address into a read-only file is refused by a write on id and read by get-view', async () => {
    expectRefused(await update('shared/views.c4'), '--view-address: ', files);
    const read = await runDeploymentWrite(files, { command: 'get-view', flags: ['--view-address', json({ file: 'shared/views.c4', occurrence: 1 }), '--json'] }, project);
    expect([read.code, read.stderr]).toEqual([0, '']);
    expect(JSON.parse(read.stdout)).toMatchObject({ id: null, file: 'shared/views.c4', address: { file: 'shared/views.c4', occurrence: 1 } });
  });
});
