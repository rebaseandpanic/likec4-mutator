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
import { describe, expect, it } from 'vitest';
import type { LikeC4Mutator } from '../../src/index.js';
import { runDeploymentWrite, sdkRefusalDetail } from '../helpers/deployment-cli.js';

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
