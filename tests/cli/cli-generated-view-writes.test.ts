/**
 * The `generated-view` and `generated-views-unavailable` refusals through
 * the transports (lc4m-59 US-7, contract "Machine reasons"; row R073 of the
 * lc4m-59 test matrix): a command and an `apply` mutation whose `id` names
 * a generated-only view print `<field>: [generated-view] <detail>`, exit 1
 * with empty stdout and write nothing; in a state where the id cannot be
 * classified they print `[generated-views-unavailable]` the same way.
 *
 * Expected sides: the line's form the contract names, with the SDK
 * refusal's `detail` for the same sources (the contract names no wording).
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { LikeC4Mutator } from '../../src/index.js';
import { runDeploymentCli, runDeploymentWrite, sdkRefusalDetail } from '../helpers/deployment-cli.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const SP = 'specification { element system }\n';
const MODEL = SP + 'model {\n  app = system {\n    web = system\n    api = system\n  }\n}\n';
const VIEWS = 'views {\n  view main {\n    include *\n  }\n}\n';
const BAD_COLOUR = 'specification {\n  color broken #1' + '0'.repeat(100) + '\n}\n';

/** No authored `index`; `c.c4` is the destination of a move. */
const FILES: Files = { 'a.c4': MODEL + VIEWS, 'c.c4': 'model {\n}\n' };

/** One write by `--id index`: the command's other flags, the mutation's other fields and the SDK call. */
interface Write {
  op: string;
  command: string;
  flags: string[];
  fields: Record<string, unknown>;
  sdk: (m: LikeC4Mutator) => unknown;
}

const json = (value: unknown) => JSON.stringify(value);
const STEP = { source: 'app.web', target: 'app.api' };

const WRITES: Write[] = [
  { op: 'updateView', command: 'update-view', flags: ['--title', 'x'], fields: { title: 'x' }, sdk: (m) => m.updateView('index', { title: 'x' }) },
  { op: 'removeView', command: 'remove-view', flags: [], fields: {}, sdk: (m) => m.removeView('index') },
  { op: 'renameView', command: 'rename-view', flags: ['--new-id', 'renamed'], fields: { newId: 'renamed' }, sdk: (m) => m.renameView('index', 'renamed') },
  { op: 'moveView', command: 'move-view', flags: ['--file', 'c.c4'], fields: { file: 'c.c4' }, sdk: (m) => m.moveView('index', { file: 'c.c4' }) },
  { op: 'addViewRule', command: 'add-view-rule', flags: ['--rule', json({ kind: 'exclude', expression: 'app' })],
    fields: { rule: { kind: 'exclude', expression: 'app' } }, sdk: (m) => m.addViewRule('index', { kind: 'exclude', expression: 'app' }) },
  { op: 'addViewStep', command: 'add-view-step', flags: ['--step', json(STEP)], fields: { step: STEP }, sdk: (m) => m.addViewStep('index', STEP) },
];

/** The command and the `apply` mutation of `write` on `files` print `[reason] <SDK detail>` on the selector and write nothing. */
async function expectRefused(files: Files, write: Write, reason: string): Promise<void> {
  const detail = `[${reason}] ${await sdkRefusalDetail(files, undefined, write.sdk)}`;
  const command = await runDeploymentWrite(files, { command: write.command, flags: ['--id', 'index', ...write.flags] });
  expect([command.code, command.stdout, command.stderr]).toEqual([1, '', `Error: --id: ${detail}\n`]);
  expect(command.files).toEqual(files);
  const apply = await runDeploymentWrite(files, { mutations: [{ op: write.op, id: 'index', ...write.fields }] });
  expect([apply.code, apply.stdout, apply.stderr]).toEqual([1, '', `Error: mutations[0].id: ${detail}\n`]);
  expect(apply.files).toEqual(files);
}

describe('generated-view refusals through the CLI and apply (R073)', SLOW, () => {
  it.each(WRITES.map((write) => [write.command, write] as const))('%s --id index prints [generated-view]', async (_command, write) => {
    await expectRefused(FILES, write, 'generated-view');
  });

  const UNAVAILABLE: Array<[string, Files]> = [
    ['unrecovered text naming index', { ...FILES, 'b.c4': 'views {\n  % index\n}\n' }],
    ['an invalid custom colour', { ...FILES, 'b.c4': BAD_COLOUR }],
  ];
  const UNAVAILABLE_WRITES = WRITES.filter((write) => write.op === 'updateView' || write.op === 'moveView');

  for (const [state, files] of UNAVAILABLE) {
    it.each(UNAVAILABLE_WRITES.map((write) => [write.command, write] as const))(`${state}: %s --id index prints [generated-views-unavailable]`, async (_command, write) => {
      await expectRefused(files, write, 'generated-views-unavailable');
    });
  }
});

// lc4m-15.76 (US-4, SC-005, SC-006): a kept deployment relationship that steps through a local instance into a
// descendant of an imported element makes every selection by an id without an authored declaration unavailable.

const DZ = (kinds = '') => `specification {\n  element system\n  deploymentNode zone\n${kinds}}\n`;
const REMOTE = DZ() + 'model {\n  remote = system {\n    leaf = system\n    mid = system {\n      leaf = system\n    }\n  }\n}\n';
const AFFECTED = '  origin -> prod.replica.leaf\n';
const REPLICA_LEAF = { id: 'prod.replica', element: '@provider.remote.leaf' };
const DYNAMIC_VIEWS = 'views {\n  view main {\n    include *\n  }\n  dynamic view d {\n    app.web -> app.api\n  }\n}\n';

/** The workspace directory: `provider`, the consumer `app` (implicit views) with `deployment` lines at the top level, and `other`. */
const workspaceFiles = (deployment = AFFECTED, kinds = ''): Files => ({
  'provider/likec4.config.json': json({ name: 'provider' }),
  'provider/p.c4': REMOTE,
  'app/likec4.config.json': json({ name: 'app', implicitViews: true }),
  'app/m.c4': "import remote from 'provider'\n" + DZ(kinds) + 'model {\n  local = system\n  app = system {\n    web = system\n    api = system\n  }\n}\n' +
    `deployment {\n  prod = zone {\n    replica = instanceOf remote\n    deep = instanceOf remote.mid\n  }\n  origin = zone\n${deployment}}\n` + DYNAMIC_VIEWS,
  'app/n.c4': 'model {\n}\n',
  'other/likec4.config.json': json({ name: 'other' }),
  'other/o.c4': MODEL,
});

/** A view-selecting operation: its fields besides `id`. */
const SELECTING: Array<[string, Record<string, unknown>]> = [
  ['updateView', { title: 'x' }],
  ['updateView', { type: 'dynamic' }],
  ['removeView', {}],
  ['renameView', { newId: 'renamed' }],
  ['moveView', { file: 'app/n.c4' }],
  ['addViewRule', { rule: { kind: 'exclude', expression: 'app' } }],
  ['replaceViewRule', { address: { index: 0 }, rule: { kind: 'include', expression: 'app.web' } }],
  ['updateViewRule', { address: { index: 0 }, patch: { kind: 'style', style: { color: 'green' } } }],
  ['moveViewRule', { from: { index: 0 }, to: [0] }],
  ['removeViewRule', { address: { index: 0 } }],
  ['addViewRuleItem', { rule: { index: 0 }, item: 'app.web' }],
  ['updateViewRuleItem', { address: { index: 0, item: { index: 0 } }, patch: { expression: 'app.web' } }],
  ['removeViewRuleItem', { address: { index: 0, item: { index: 0 } } }],
  ['addViewRuleTarget', { rule: { index: 0 }, target: 'app.web' }],
  ['updateViewRuleTarget', { address: { index: 0, target: { index: 0 } }, target: 'app.web' }],
  ['removeViewRuleTarget', { address: { index: 0, target: { index: 0 } } }],
  ['addViewStep', { step: STEP }],
  ['updateViewStep', { address: { path: [0] }, patch: { title: 'T' } }],
  ['moveViewStep', { from: { path: [0] }, to: [1] }],
  ['removeViewStep', { address: { path: [0] } }],
  ['addViewChain', { chain: { segments: [STEP, { target: 'app.web' }] } }],
  ['addViewChainSegment', { address: { path: [0] }, at: 1, segment: { target: 'app.web' } }],
  ['removeViewChainSegment', { address: { path: [0], segment: 0 } }],
  ['addViewFlow', { path: [0], flow: { keyword: 'alt', parts: [{ keyword: 'when', statements: [STEP] }] } }],
  ['addViewFlowPart', { path: [0, 0], part: { keyword: 'else', statements: [STEP] } }],
  ['updateViewFlow', { address: { path: [0] }, patch: { title: 'T' } }],
  ['updateViewFlowPart', { address: { path: [0, 0] }, patch: { title: 'T' } }],
  ['moveViewFlowPart', { from: { path: [0, 0] }, to: [0, 1] }],
  ['removeViewFlowPart', { address: { path: [0, 0] } }],
  ['addViewParallel', { steps: [STEP] }],
];

/** The command flags of `fields`: one `--<field>` each, text literally, anything else as JSON. */
const flagsOf = (fields: Record<string, unknown>): string[] =>
  Object.entries(fields).flatMap(([field, value]) => [`--${field.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`, typeof value === 'string' ? value : json(value)]);
const commandOf = (op: string): string => op.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/** The command and the `apply` mutation of `op` by `id` in `project` print `<selector>: [reason] <SDK detail>` and write nothing. */
async function expectSelectingRefusal(files: Files, project: string, op: string, fields: Record<string, unknown>, id: string, reason: string): Promise<void> {
  const detail = `[${reason}] ${await sdkRefusalDetail(files, project, (m) => m.removeView(id))}`;
  const command = await runDeploymentWrite(files, { command: commandOf(op), flags: ['--id', id, ...flagsOf(fields)] }, ['--project', project]);
  expect([command.code, command.stdout, command.stderr]).toEqual([1, '', `Error: --id: ${detail}\n`]);
  expect(command.files).toEqual(files);
  const apply = await runDeploymentWrite(files, { mutations: [{ op, id, ...fields }] }, ['--project', project]);
  expect([apply.code, apply.stdout, apply.stderr]).toEqual([1, '', `Error: mutations[0].id: ${detail}\n`]);
  expect(apply.files).toEqual(files);
}

describe('lc4m-15.76: every selecting route refuses in the affected project through the CLI and apply (SC-005)', SLOW, () => {
  it.each(SELECTING.map(([op, fields]) => [`${op} ${Object.keys(fields).join(',')}`, op, fields] as const))('%s', async (_name, op, fields) => {
    const files = workspaceFiles();
    for (const id of ['index', 'nope']) await expectSelectingRefusal(files, 'app', op, fields, id, 'generated-views-unavailable');
  });

  it('--project provider in the same directory keeps the base classification', async () => {
    const files = workspaceFiles();
    const detail = `[generated-view] ${await sdkRefusalDetail(files, 'provider', (m) => m.updateView('index', { title: 'x' }))}`;
    const index = await runDeploymentWrite(files, { command: 'update-view', flags: ['--id', 'index', '--title', 'x'] }, ['--project', 'provider']);
    expect([index.code, index.stdout, index.stderr]).toEqual([1, '', `Error: --id: ${detail}\n`]);
    const nope = await runDeploymentWrite(files, { command: 'update-view', flags: ['--id', 'nope', '--title', 'x'] }, ['--project', 'provider']);
    expect([nope.code, nope.stdout]).toEqual([1, '']);
    expect(nope.stderr).toMatch(/^Error: --id: /);
    expect(nope.stderr).not.toContain('[generated-view');
    for (const result of [index, nope]) expect(result.files).toEqual(files);
  });
});

describe('lc4m-15.76: each batch step decides on the sources the earlier steps leave (SC-006)', SLOW, () => {
  const REMOVE = { op: 'removeDeploymentRelationship', source: { id: 'origin' }, target: REPLICA_LEAF };
  const UPDATE = (id: string) => ({ op: 'updateView', id, title: 'x' });

  /** `apply --project app` of `mutations` on `files` is refused with a first line matching `line`, nothing written. */
  async function expectBatchRefused(files: Files, mutations: object[], line: RegExp): Promise<string> {
    const result = await runDeploymentWrite(files, { mutations }, ['--project', 'app']);
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toMatch(line);
    expect(result.files).toEqual(files);
    return result.stderr;
  }

  it('a selection before the removal of the last affected relationship is unavailable', async () => {
    await expectBatchRefused(workspaceFiles(), [UPDATE('index'), REMOVE], /^Error: mutations\[0\]\.id: \[generated-views-unavailable\] /);
  });

  it('after the removal index is generated-view and nope is no such view', async () => {
    await expectBatchRefused(workspaceFiles(), [REMOVE, UPDATE('index')], /^Error: mutations\[1\]\.id: \[generated-view\] /);
    const stderr = await expectBatchRefused(workspaceFiles(), [REMOVE, UPDATE('nope')], /^Error: mutations\[1\]\.id: /);
    expect(stderr).not.toContain('[generated-view');
  });

  it('adding an affected relationship to a healthy directory makes a later selection unavailable', async () => {
    const add = { op: 'addDeploymentRelationship', source: { id: 'origin' }, target: REPLICA_LEAF, file: 'app/m.c4' };
    await expectBatchRefused(workspaceFiles(''), [add, UPDATE('index')], /^Error: mutations\[1\]\.id: \[generated-views-unavailable\] /);
  });

  it.each([
    ['source', '  ghost = cache\n  ghost -> prod.replica.leaf\n'],
    ['target', '  ghost = cache\n  prod.replica.leaf -> ghost\n'],
  ])('an end in a node of an undeclared kind as %s: generated-view, unavailable after addKind of an earlier step', async (_role, deployment) => {
    const files = workspaceFiles(deployment);
    await expectBatchRefused(files, [UPDATE('index')], /^Error: mutations\[0\]\.id: \[generated-view\] /);
    const addKind = { op: 'addKind', type: 'deploymentNode', name: 'cache', file: 'app/m.c4' };
    await expectBatchRefused(files, [addKind, UPDATE('index')], /^Error: mutations\[1\]\.id: \[generated-views-unavailable\] /);
  });

  it('the first refusal after a successful step is reported, nothing is published in place or to --output', async () => {
    const files = workspaceFiles();
    const mutations = [
      { op: 'updateDeploymentRelationship', source: { id: 'origin' }, target: REPLICA_LEAF, title: 'Patched' },
      UPDATE('index'),
      UPDATE('nope'),
    ];
    const first = /^Error: mutations\[1\]\.id: \[generated-views-unavailable\] /;
    const inPlace = await expectBatchRefused(files, mutations, first);
    expect(inPlace).not.toContain('mutations[2]');

    const root = mkdtempSync(join(tmpdir(), 'lc4m-15-76-'));
    try {
      const dir = join(root, 'sources');
      for (const [file, source] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, file)), { recursive: true });
        writeFileSync(join(dir, file), source);
      }
      const output = join(root, 'output');
      mkdirSync(output);
      writeFileSync(join(output, 'sentinel.txt'), 'keep');
      const path = join(root, 'mutations.json');
      writeFileSync(path, json({ mutations }));
      const result = await runDeploymentCli(['apply', '--dir', dir, '--project', 'app', '--output', output, '--mutations', path]);
      expect([result.code, result.stdout]).toEqual([1, '']);
      expect(result.stderr).toMatch(first);
      expect(result.stderr).not.toContain('mutations[2]');
      expect(readdirSync(output)).toEqual(['sentinel.txt']);
      expect(readFileSync(join(output, 'sentinel.txt'), 'utf-8')).toBe('keep');
      for (const [file, source] of Object.entries(files)) expect(readFileSync(join(dir, file), 'utf-8'), file).toBe(source);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
