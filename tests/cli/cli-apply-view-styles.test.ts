/**
 * `apply` with view rules of every kind (lc4m-15.32.1 US-11, INV-2; row 20):
 * a mutations file adding `style`, `group` (with nested rules), `rank`,
 * `includeAncestors` and both global references writes what the same
 * library calls write, and the strict validation of a rule rejects, exit 1
 * and nothing written, naming `mutations[i].<path>`.
 *
 * The program runs in process through `buildProgram`.  Expected sides are
 * the library's calls on `fromFiles`, a hand-written literal text and
 * LikeC4 1.60.0's validation of the output.
 */
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

const FILES: Record<string, string> = {
  'm.c4': `specification {
  element e
  deploymentNode zone
  deploymentNode host
}
model {
  a = e {
    a1 = e
    a2 = e
  }
  b = e
}
deployment {
  zone z {
    host h {
      ai = instanceOf a
    }
  }
}
global {
  predicateGroup pg {
    include b
  }
  style gs a {
    color red
  }
}
views {
  view ev {
    include a, a.*
  }
  deployment view dv {
    include z.h.ai
  }
}
`,
};

/** Run `apply --in-place` in process on a copy of `files`: exit code, stderr and the files after it. */
async function apply(mutations: unknown[], files: Record<string, string> = FILES) {
  const dir = mkdtempSync(join(tmpdir(), 'likec4-mutator-apply-styles-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text, 'utf-8');
  const mutationsPath = join(dir, 'mutations.json');
  writeFileSync(mutationsPath, JSON.stringify({ mutations }), 'utf-8');
  let stderr = '';
  const program = buildProgram({ stdout: { write: () => undefined }, stderr: { write: (s: string) => (stderr += s) } });
  const code = await program.run(['apply', '--dir', dir, '--mutations', mutationsPath, '--in-place']);
  const after = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.c4')).map((f) => [f, readFileSync(join(dir, f), 'utf-8')]));
  return { code, stderr, after };
}

describe('apply with rules of every kind (row 20)', () => {
  it('writes what the library writes, the literal text, and a valid model', async () => {
    const MUTATIONS = [
      { op: 'addViewRule', id: 'ev', rule: { kind: 'style', targets: 'a', style: { color: 'amber' }, notation: 'A' } },
      {
        op: 'addViewRule',
        id: 'ev',
        rule: { kind: 'group', title: 'G', color: 'green', rules: [{ kind: 'include', expression: 'b' }, { kind: 'group', rules: [{ kind: 'globalPredicate', name: 'pg' }] }] },
      },
      { op: 'addViewRule', id: 'ev', rule: { kind: 'rank', value: 'sink', targets: 'a.a1, a.a2' } },
      { op: 'addViewRule', id: 'ev', rule: { kind: 'globalStyle', name: 'gs' } },
      { op: 'addViewRule', id: 'dv', rule: { kind: 'includeAncestors', value: true } },
    ];
    const run = await apply(MUTATIONS);
    expect(run.code, run.stderr).toBe(0);
    const library = LikeC4Mutator.fromFiles(FILES);
    for (const m of MUTATIONS) library.addViewRule(m.id, m.rule as never);
    expect(run.after).toEqual(library.serialize());
    expect(run.after['m.c4']).toBe(
      FILES['m.c4']!.replace(
        '    include a, a.*\n',
        `    include a, a.*
    style a {
      color amber
      notation 'A'
    }
    group 'G' {
      color green
      include b
      group {
        global predicate pg
      }
    }
    rank sink { a.a1, a.a2 }
    global style gs
`,
      ).replace('    include z.h.ai\n', '    include z.h.ai\n    includeAncestors true\n'),
    );
    await expectValidLikeC4(run.after);
  });

  it.each([
    ['a field of another kind', [{ op: 'addViewRule', id: 'ev', rule: { kind: 'style', targets: 'a', expression: 'a' } }], 'mutations[0].rule.expression'],
    ['a missing targets', [{ op: 'addViewRule', id: 'ev', rule: { kind: 'style', style: { color: 'red' } } }], 'mutations[0].rule.targets'],
    ['a style that is not an object', [{ op: 'addViewRule', id: 'ev', rule: { kind: 'style', targets: 'a', style: 'red' } }], 'mutations[0].rule.style'],
    ['a nested rule of an unknown kind', [{ op: 'addViewRule', id: 'ev', rule: { kind: 'group', rules: [{ kind: 'bogus' }] } }], 'mutations[0].rule.rules[0].kind'],
    [
      'a kind the view does not take, as the second mutation',
      [
        { op: 'addViewRule', id: 'ev', rule: { kind: 'include', expression: 'b' } },
        { op: 'addViewRule', id: 'ev', rule: { kind: 'includeAncestors', value: true } },
      ],
      'mutations[1].rule.kind',
    ],
  ])('rejects %s on %s, exit 1, nothing written', async (_, mutations, path) => {
    const run = await apply(mutations);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain(`${path}:`);
    expect(run.after).toEqual(FILES);
  });
});
