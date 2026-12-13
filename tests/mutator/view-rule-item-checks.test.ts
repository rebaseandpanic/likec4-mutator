/**
 * Checks of an item write of an `include` / `exclude` rule (lc4m-64 US-2,
 * US-3, SC-002; rows 7–11 of the lc4m-64 test matrix).
 *
 * `checkRuleItemAt` on a patch that turns an element expression into a
 * relation expression: a `kind is …` leaf would then name a relationship
 * kind.  A leaf whose value the same patch rewrites names the new kind and
 * is accepted (US-2 «Context of an item's parts», US-3 leaf `value`); a
 * leaf the patch keeps — its operator rewritten or not — names the old
 * element kind and is rejected on `patch.expression`.
 */
import { describe, expect, it } from 'vitest';
import { checkRuleItemAt, InvalidWriteError, type WrittenRange } from '../../src/mutator/write-checks.js';
import { C4Parser } from '../../src/parser/parser.js';
import { DeploymentIndex } from '../../src/query/deployment-index.js';
import { ViewIndex } from '../../src/query/view-index.js';
import { ViewReferenceResolver } from '../../src/query/view-resolver.js';
import { WorkspaceIndex } from '../../src/query/workspace-index.js';

const SOURCE = `specification {
  element service
  relationship calls
}
model {
  a = service
  b = service
  a -[calls]-> b
}
`;

function checkPatch(before: string, text: string, written: WrittenRange[]): void {
  const documents = [{ file: 'a.c4', ast: new C4Parser().parse(SOURCE).ast }];
  const workspace = new WorkspaceIndex(documents);
  const resolver = new ViewReferenceResolver(workspace, new DeploymentIndex(documents), new ViewIndex(documents));
  checkRuleItemAt(
    { kind: 'include', text, place: { type: 'element', document: 0 }, resolver, workspace },
    written,
    { before, writesWith: false, writesIcon: false },
    { patch: 'patch' },
  );
}

/** The range of `part` in `text`, written to `field`. */
function range(text: string, part: string, field: string): WrittenRange {
  const offset = text.indexOf(part);
  return { offset, end: offset + part.length, field };
}

describe('a kind leaf across an expression class change (C2)', () => {
  it('accepts the leaf value the same patch rewrites', () => {
    const text = 'a -> b where kind is calls';
    expect(() =>
      checkPatch('a where kind is service', text, [range(text, 'a -> b', 'patch.expression'), range(text, 'calls', 'patch.where.value')]),
    ).not.toThrow();
  });

  it('rejects a kept leaf whose operator alone is rewritten, on patch.expression', () => {
    const text = 'a -> b where kind is not service';
    let error: unknown;
    try {
      checkPatch('a where kind is service', text, [range(text, 'a -> b', 'patch.expression'), range(text, 'is not', 'patch.where.operator')]);
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('patch.expression');
  });
});
