/**
 * View type conversion through `apply` and `update-view` (lc4m-59 US-4,
 * contracts "View update" and "Machine reasons"; row R055 of the lc4m-59
 * test matrix): batch `type` and `--type` write the SDK's files; the
 * `incompatible-conversion` refusals print the field path, the detail
 * prefixed `[incompatible-conversion]` and one indented
 * `<file>:<line>:<column> <kind> <text>` line per item, on `--type`,
 * `--target` or `--view-address` (`mutations[0].type`, `.target`, `.id`);
 * a clause value the final type lacks is the plain refusal on `--variant`.
 *
 * Expected sides: the files the SDK writes for the same call, the flag
 * paths the contract names, and the item lines with the literal positions
 * of the fixture (1-based lines and columns counted in {@link SOURCE}).
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { runDeploymentWrite, sdkRefusalDetail } from '../helpers/deployment-cli.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

/**
 * Line 15: `view v of app` with a relation predicate (16) and a global
 * predicate (17); line 19: `view w of app`; line 22: an unnamed view
 * (v.c4 #1); line 25: `view ok`.
 */
const SOURCE = `specification {
  element system
}
model {
  app = system
  other = system
  app -> other
}
global {
  predicateGroup g {
    include *
  }
}
views {
  view v of app {
    include app -> other
    global predicate g
  }
  view w of app {
    include *
  }
  view {
    include *
  }
  view ok {
    include *
  }
}
`;
const FILES: Files = { 'v.c4': SOURCE };

describe('type conversion in apply and update-view (R055)', SLOW, () => {
  it('--type and batch type write the SDK files', async () => {
    const sdk = LikeC4Mutator.fromFiles(FILES);
    sdk.updateView('ok', { type: 'dynamic' });
    const expected = sdk.serialize();
    expect(expected['v.c4']).toBe(SOURCE.replace('  view ok {', '  dynamic view ok {'));

    const command = await runDeploymentWrite(FILES, { command: 'update-view', flags: ['--id', 'ok', '--type', 'dynamic'] });
    expect(command.stderr).toBe('');
    expect(command.code).toBe(0);
    expect(command.files).toEqual(expected);
    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'updateView', id: 'ok', type: 'dynamic' }] });
    expect(apply.stderr).toBe('');
    expect(apply.code).toBe(0);
    expect(apply.files).toEqual(expected);
  });

  it('--type deployment with --unset-target, and batch type deployment with target null, write the SDK files', async () => {
    const sdk = LikeC4Mutator.fromFiles(FILES);
    sdk.updateView('w', { type: 'deployment', target: null });
    const expected = sdk.serialize();
    expect(expected['v.c4']).toBe(SOURCE.replace('  view w of app {', '  deployment view w {'));

    const command = await runDeploymentWrite(FILES, { command: 'update-view', flags: ['--id', 'w', '--type', 'deployment', '--unset-target'] });
    expect([command.code, command.stderr]).toEqual([0, '']);
    expect(command.files).toEqual(expected);
    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'updateView', id: 'w', type: 'deployment', target: null }] });
    expect([apply.code, apply.stderr]).toEqual([0, '']);
    expect(apply.files).toEqual(expected);
  });

  const ADDRESS = { file: 'v.c4', occurrence: 1 };
  it.each([
    {
      name: '(a) the three-item set on --type',
      flags: ['--id', 'v', '--type', 'dynamic'],
      mutation: { id: 'v', type: 'dynamic' },
      field: ['--type', 'mutations[0].type'],
      lines: ['  v.c4:15:10 clause of app', '  v.c4:16:13 rule app -> other', '  v.c4:17:5 rule global predicate g'],
    },
    {
      name: '(b) a leftover-of-only set on --target',
      flags: ['--id', 'w', '--type', 'dynamic'],
      mutation: { id: 'w', type: 'dynamic' },
      field: ['--target', 'mutations[0].target'],
      lines: ['  v.c4:19:10 clause of app'],
    },
    {
      name: '(c) an unnamed source on --view-address',
      flags: ['--view-address', JSON.stringify(ADDRESS), '--type', 'dynamic'],
      mutation: { id: ADDRESS, type: 'dynamic' },
      field: ['--view-address', 'mutations[0].id'],
      lines: ['  v.c4:22:3 unnamed view'],
    },
  ])('$name: exit 1, empty stdout, the item lines, files unchanged', async ({ flags, mutation, field, lines }) => {
    const { id, ...patch } = mutation;
    const detail = await sdkRefusalDetail(FILES, undefined, (m) => m.updateView(id, patch as never));
    const text = [`[incompatible-conversion] ${detail}`, ...lines, ''].join('\n');
    const command = await runDeploymentWrite(FILES, { command: 'update-view', flags });
    expect(command.code).toBe(1);
    expect(command.stdout).toBe('');
    expect(command.stderr).toBe(`Error: ${field[0]}: ${text}`);
    expect(command.files).toEqual(FILES);
    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'updateView', ...mutation }] });
    expect(apply.code).toBe(1);
    expect(apply.stdout).toBe('');
    expect(apply.stderr).toBe(`Error: ${field[1]}: ${text}`);
    expect(apply.files).toEqual(FILES);
  });

  it('(d) --type element --variant sequence is the plain refusal on --variant', async () => {
    const detail = `${await sdkRefusalDetail(FILES, undefined, (m) => m.updateView('ok', { type: 'element', variant: 'sequence' }))}\n`;
    const command = await runDeploymentWrite(FILES, { command: 'update-view', flags: ['--id', 'ok', '--type', 'element', '--variant', 'sequence'] });
    expect(command.code).toBe(1);
    expect(command.stdout).toBe('');
    expect(command.stderr).toBe(`Error: --variant: ${detail}`);
    expect(command.files).toEqual(FILES);
    const apply = await runDeploymentWrite(FILES, { mutations: [{ op: 'updateView', id: 'ok', type: 'element', variant: 'sequence' }] });
    expect(apply.code).toBe(1);
    expect(apply.stdout).toBe('');
    expect(apply.stderr).toBe(`Error: mutations[0].variant: ${detail}`);
    expect(apply.files).toEqual(FILES);
  });
});
