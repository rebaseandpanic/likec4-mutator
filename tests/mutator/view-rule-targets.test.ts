/**
 * Target writes of `style` / `rank` rules, shared and global styles
 * (lc4m-64 US-5, SC-005; rows 32–37 of the lc4m-64 test matrix).
 *
 * `checkRuleTarget` returns the written parent chain of the one target it
 * checks, for `rank same` (T002 contract: `Array<string | undefined>`): a
 * target without an element reference — a wildcard, `element.kind`,
 * `element.tag` — and a top-level reference have no parents, so an empty
 * chain.
 */
import { describe, expect, it } from 'vitest';
import { checkRuleTarget } from '../../src/mutator/write-checks.js';
import { C4Parser } from '../../src/parser/parser.js';
import { DeploymentIndex } from '../../src/query/deployment-index.js';
import { ViewIndex } from '../../src/query/view-index.js';
import { ViewReferenceResolver } from '../../src/query/view-resolver.js';
import { WorkspaceIndex } from '../../src/query/workspace-index.js';

const SOURCE = `specification {
  element service
  tag next
}
model {
  a = service
}
`;

function chainOf(text: string, kind: 'style' | 'rank'): Array<string | undefined> {
  const documents = [{ file: 'a.c4', ast: new C4Parser().parse(SOURCE).ast }];
  const resolver = new ViewReferenceResolver(new WorkspaceIndex(documents), new DeploymentIndex(documents), new ViewIndex(documents));
  return checkRuleTarget(text, kind, { scope: 'view', view: { type: 'element', document: 0 } }, resolver, 'target');
}

describe('the parent chain of a checked target (W1)', () => {
  it.each([
    ['*', 'rank'],
    ['element.kind = service', 'style'],
    ['element.tag = #next', 'style'],
    ['a', 'rank'],
  ] as const)('%s (%s) has an empty chain', (text, kind) => {
    expect(chainOf(text, kind)).toEqual([]);
  });
});
