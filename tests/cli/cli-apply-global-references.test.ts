/**
 * `apply` with references inside `global { }` (lc4m-15.32.1 US-10, row 62):
 * one test per operation family — element (`removeElement` with cascade),
 * deployment (`removeDeploymentNode`), view (`removeView` with cascade),
 * kind / tag (`renameTag`).  An accepted mutation writes what the library
 * call writes, a literal text; after it, a write of the same family that a
 * reference inside the global rejects, as the second mutation, exits 1 on
 * `mutations[1].<field>` and nothing is written.
 *
 * Runs the CLI in process (`buildProgram`).  Expected values come from the
 * spec and the input: hand-written texts and the library's policy.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { expectAcceptedWrite } from '../helpers/likec4-model.js';

// Each accepted output is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

const MODEL = `specification {
  element e
  deploymentNode vm
  tag hot
}
model {
  app = e {
    api = e
  }
  other = e
}
deployment {
  vm prod {
    vm inner
  }
}
global {
  predicateGroup g {
    include app.api, other
    include prod.inner, other
    include prod, app
    include app with {
      navigateTo target
    }
    include other with {
      navigateTo second
    }
    include * where tag is #hot
  }
}
views {
  view target {
    include *
  }
  view second {
    include app
  }
}
`;

/** `apply --in-place` of `mutations` on a copy of `MODEL`, in process: exit code, output and the text after. */
async function runApply(mutations: unknown[]): Promise<{ code: number; stdout: string; stderr: string; model: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'likec4-mutator-apply-global-references-'));
  writeFileSync(join(dir, 'model.c4'), MODEL, 'utf-8');
  const path = join(dir, 'mutations.json');
  writeFileSync(path, JSON.stringify({ mutations }), 'utf-8');
  let stdout = '';
  let stderr = '';
  const program = buildProgram({ stdout: { write: (s: string) => (stdout += s) }, stderr: { write: (s: string) => (stderr += s) } });
  const code = await program.run(['apply', '--dir', dir, '--mutations', path, '--in-place']);
  return { code, stdout, stderr, model: readFileSync(join(dir, 'model.c4'), 'utf-8') };
}

/** The text the library writes for `write` on `MODEL`. */
function library(write: (m: LikeC4Mutator) => unknown): string {
  const m = LikeC4Mutator.fromFiles({ 'model.c4': MODEL });
  write(m);
  return m.serialize()['model.c4']!;
}

const FAMILIES: Array<{
  family: string;
  accepted: Record<string, unknown>;
  call: (m: LikeC4Mutator) => unknown;
  text: string;
  rejected: Record<string, unknown>;
  field: string;
  /** The view the accepted write removes on purpose (INV-9) */
  removedViewId?: string;
}> = [
  {
    family: 'element: removeElement with cascade',
    accepted: { op: 'removeElement', fqn: 'app.api', cascade: true },
    call: (m) => m.removeElement('app.api', { cascade: true }),
    text: MODEL.replace('  app = e {\n    api = e\n  }\n', '  app = e {\n  }\n').replace('    include app.api, other\n', '    include other\n'),
    rejected: { op: 'removeElement', fqn: 'other' },
    field: 'fqn',
  },
  {
    family: 'deployment: removeDeploymentNode',
    accepted: { op: 'removeDeploymentNode', id: 'prod.inner', cascade: true },
    call: (m) => m.removeDeploymentNode('prod.inner', { cascade: true }),
    text: MODEL.replace('  vm prod {\n    vm inner\n  }\n', '  vm prod {\n  }\n').replace('    include prod.inner, other\n', '    include other\n'),
    rejected: { op: 'removeDeploymentNode', id: 'prod' },
    field: 'id',
  },
  {
    family: 'view: removeView with cascade',
    accepted: { op: 'removeView', id: 'target', cascade: true },
    call: (m) => m.removeView('target', { cascade: true }),
    text: MODEL.replace('    include app with {\n      navigateTo target\n    }\n', '    include app\n').replace('  view target {\n    include *\n  }\n', ''),
    rejected: { op: 'removeView', id: 'second' },
    field: 'id',
    removedViewId: 'target',
  },
  {
    family: 'kind / tag: renameTag',
    accepted: { op: 'renameTag', name: 'hot', newName: 'warm' },
    call: (m) => m.renameTag('hot', 'warm'),
    text: MODEL.replace('  tag hot\n', '  tag warm\n').replace('where tag is #hot', 'where tag is #warm'),
    rejected: { op: 'removeTag', name: 'warm' },
    field: 'name',
  },
];

describe('apply families with references inside global { } (row 62)', SLOW, () => {
  it.each(FAMILIES.map((f) => [f.family, f] as const))('%s: accepted, as the library writes it', async (_, f) => {
    const result = await runApply([f.accepted]);
    expect(result.stderr).toBe('');
    expect(result.code).toBe(0);
    expect(result.model).toBe(f.text);
    expect(result.model).toBe(library(f.call));
    await expectAcceptedWrite({ 'model.c4': MODEL }, { 'model.c4': result.model }, f.removedViewId ? { removedViewId: f.removedViewId } : {});
  });

  it.each(FAMILIES.map((f) => [f.family, f] as const))('%s: rejected as the second mutation, nothing written', async (_, f) => {
    const result = await runApply([f.accepted, f.rejected]);
    expect(result.code).toBe(1);
    expect(result.stderr.startsWith(`Error: mutations[1].${f.field}: `), result.stderr).toBe(true);
    expect(result.model).toBe(MODEL);
  });
});
