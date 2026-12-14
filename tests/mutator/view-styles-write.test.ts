/**
 * Writing view rules of every kind (lc4m-15.32.1 US-6, D177, D178; rows
 * 14–19 and 63): `addViewRule`, `replaceViewRule` and `removeViewRule` for
 * `style`, `group`, `rank`, `includeAncestors` and global references, at the
 * top level and inside groups, the container kind table and the rule checks.
 *
 * Expected values come from LikeC4 1.60.0 (`validateLikeC4`,
 * `computedViews`, the oracle comparisons of `view-writes.ts`), the
 * container kind table of the plan (P4, tests-rationale §3), the spec's
 * rejection list (FR-002) and hand-written literal texts.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { C4Parser } from '../../src/parser/parser.js';
import type { ViewRuleSpec } from '../../src/mutator/rule-specs.js';
import type { ViewRuleInfo } from '../../src/query/types.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { computedViews, expectValidLikeC4, parsedViews, validateLikeC4, type LikeC4ComputedView } from '../helpers/likec4-model.js';
import { editedLines, expectValidViewWrite, expectViewWriteOnInvalidInput } from '../helpers/view-writes.js';

/** Every `.c4` file of a fixture workspace. */
function readWorkspace(name: string): Record<string, string> {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  return Object.fromEntries(readdirSync(root).sort().map((file) => [file, readFileSync(join(root, file), 'utf8')]));
}

/** `files` with `from` replaced by `to` in `file`; `from` must occur there exactly once. */
function edited(files: Record<string, string>, file: string, from: string, to: string): Record<string, string> {
  const source = files[file]!;
  expect(source.split(from).length, `'${from}' once in ${file}`).toBe(2);
  return { ...files, [file]: source.replace(from, to) };
}

/** The computed view `id` of `files`; it must be computed. */
async function computed(files: Record<string, string>, id: string): Promise<LikeC4ComputedView> {
  const view = (await computedViews(files))[id];
  expect(view, `LikeC4 computes view '${id}'`).toBeDefined();
  return view!;
}

/**
 * BI: the write throws an `InvalidWriteError` on `field`, and the sources
 * and every read of views, blocks and globals are unchanged (INV-2).
 */
function expectRejected(mutator: LikeC4Mutator, field: string, write: () => unknown): void {
  const before = [mutator.serialize(), mutator.listViews(), mutator.listViewsBlocks(), mutator.getGlobals()];
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect([mutator.serialize(), mutator.listViews(), mutator.listViewsBlocks(), mutator.getGlobals()]).toEqual(before);
}

// ---------------------------------------------------------------------------
// Row 14: add every legal kind to each view type of a fixture
// ---------------------------------------------------------------------------

const CATALOG = readWorkspace('styles-catalog');

/** One add case: the view, the rule, the literal text written, where it lands, and the computed effect. */
interface AddCase {
  name: string;
  view: string;
  rule: ViewRuleSpec;
  /** The text of the view body before the write that the rule lines are inserted after (unique in views.c4) */
  anchor: string;
  /** The rule's lines as written, each indented */
  lines: string;
  /** The rule's expected path after the write */
  path: number[];
  /** The computed effect: before and after the write */
  effect: (before: Record<string, string>, after: Record<string, string>) => Promise<void>;
}

/** The rule at `path` of `rules`. */
function ruleAtPath(rules: ViewRuleInfo[], path: number[]): ViewRuleInfo {
  const rule = rules[path[0]!]!;
  return path.length === 1 ? rule : ruleAtPath(rule.rules!, path.slice(1));
}

/** The node ids LikeC4 computes for view `id`. */
const nodesOf = async (files: Record<string, string>, id: string) => (await computed(files, id)).nodes;

const ADDS: AddCase[] = [
  {
    name: 'element view: include',
    view: 'coreView',
    rule: { kind: 'include', expression: 'customer' },
    anchor: '    include app.**\n',
    lines: '    include customer\n',
    path: [1],
    effect: async (before, after) => {
      expect(await nodesOf(before, 'coreView')).not.toContain('customer');
      expect(await nodesOf(after, 'coreView')).toContain('customer');
    },
  },
  {
    name: 'element view: exclude',
    view: 'coreView',
    rule: { kind: 'exclude', expression: 'app.db' },
    anchor: '    include app.**\n',
    lines: '    exclude app.db\n',
    path: [1],
    effect: async (before, after) => {
      expect(await nodesOf(before, 'coreView')).toContain('app.db');
      expect(await nodesOf(after, 'coreView')).not.toContain('app.db');
    },
  },
  {
    name: 'element view: global predicate',
    view: 'coreView',
    rule: { kind: 'globalPredicate', name: 'coreOnly' },
    anchor: '    include app.**\n',
    lines: '    global predicate coreOnly\n',
    path: [1],
    effect: async (_, after) => {
      // The computed nodes equal those of the group's predicates written inline.
      const inline = edited(
        after,
        'views.c4',
        '    include app.**\n    global predicate coreOnly\n',
        '    include app.**\n    include app.*\n    exclude app.db\n    include * where tag is #core\n',
      );
      expect([...(await nodesOf(after, 'coreView'))].sort()).toEqual([...(await nodesOf(inline, 'coreView'))].sort());
    },
  },
  {
    name: 'element view: group',
    view: 'coreView',
    rule: { kind: 'group', title: 'Team', color: 'amber', rules: [{ kind: 'group', title: 'Inner', rules: [{ kind: 'include', expression: 'customer' }] }] },
    anchor: '    include app.**\n',
    lines: "    group 'Team' {\n      color amber\n      group 'Inner' {\n        include customer\n      }\n    }\n",
    path: [1],
    effect: async (_, after) => {
      const view = await computed(after, 'coreView');
      expect(view.groups.map((g) => [g.title, g.color, g.members, g.groups.map((n) => [n.title, n.members, n.groups])])).toEqual([
        ['Team', 'amber', [], [['Inner', ['customer'], []]]],
      ]);
    },
  },
  {
    name: 'element view: group without rules',
    view: 'coreView',
    rule: { kind: 'group', title: 'Empty' },
    anchor: '    include app.**\n',
    lines: "    group 'Empty' {\n    }\n",
    path: [1],
    effect: async (_, after) => {
      const view = await computed(after, 'coreView');
      expect(view.groups.map((g) => [g.title, g.members, g.groups])).toEqual([['Empty', [], []]]);
    },
  },
  {
    name: 'element view: style',
    view: 'coreView',
    rule: { kind: 'style', targets: 'app.web', style: { color: 'red', shape: 'mobile', icon: 'tech:react', opacity: '50%' }, notation: 'Web' },
    anchor: '    include app.**\n',
    lines: "    style app.web {\n      shape mobile\n      color red\n      icon tech:react\n      opacity 50%\n      notation 'Web'\n    }\n",
    path: [1],
    effect: async (_, after) => {
      const node = (await computed(after, 'coreView')).nodeDetails['app.web']!;
      expect([node.color, node.shape, node.icon, node.notation, node.style.opacity]).toEqual(['red', 'mobile', 'tech:react', 'Web', 50]);
    },
  },
  {
    name: 'element view: global style',
    view: 'coreView',
    rule: { kind: 'globalStyle', name: 'emphasis' },
    anchor: '    include app.**\n',
    lines: '    global style emphasis\n',
    path: [1],
    effect: async (_, after) => {
      const inline = edited(
        after,
        'views.c4',
        '    include app.**\n    global style emphasis\n',
        "    include app.**\n    style app.api {\n      color ink\n      shape rectangle\n      notation 'Core'\n    }\n",
      );
      expect((await computed(after, 'coreView')).nodeDetails).toEqual((await computed(inline, 'coreView')).nodeDetails);
      expect((await computed(after, 'coreView')).nodeDetails['app.api']!.notation).toBe('Core');
    },
  },
  {
    name: 'element view: rank',
    view: 'coreView',
    rule: { kind: 'rank', value: 'min', targets: 'app.web, app.db' },
    anchor: '    include app.**\n',
    lines: '    rank min { app.web, app.db }\n',
    path: [1],
    effect: async (before, after) => {
      expect((await computed(before, 'coreView')).ranks).toEqual([]);
      expect((await computed(after, 'coreView')).ranks.map((r) => [r.type, [...r.nodes].sort()])).toEqual([['min', ['app.db', 'app.web']]]);
    },
  },
  {
    name: 'dynamic view: include',
    view: 'checkout',
    rule: { kind: 'include', expression: 'partner.gateway' },
    anchor: '    global style emphasis\n',
    lines: '    include partner.gateway\n',
    path: [9],
    effect: async (before, after) => {
      expect(await nodesOf(before, 'checkout')).not.toContain('partner.gateway');
      expect(await nodesOf(after, 'checkout')).toContain('partner.gateway');
    },
  },
  {
    name: 'dynamic view: global predicate',
    view: 'checkout',
    rule: { kind: 'globalPredicate', name: 'backends' },
    anchor: '    global style emphasis\n',
    lines: '    global predicate backends\n',
    path: [9],
    effect: async (_, after) => {
      const inline = edited(after, 'views.c4', '    global predicate backends\n', '    include app.api.* where kind is service\n');
      expect([...(await nodesOf(after, 'checkout'))].sort()).toEqual([...(await nodesOf(inline, 'checkout'))].sort());
      expect(await nodesOf(after, 'checkout')).toContain('app.api.handler');
    },
  },
  {
    name: 'dynamic view: style',
    view: 'checkout',
    rule: { kind: 'style', targets: 'customer', style: { color: 'red', shape: 'person' } },
    anchor: '    global style emphasis\n',
    lines: '    style customer {\n      shape person\n      color red\n    }\n',
    path: [9],
    effect: async (_, after) => {
      const node = (await computed(after, 'checkout')).nodeDetails['customer']!;
      expect([node.color, node.shape]).toEqual(['red', 'person']);
    },
  },
  {
    name: 'dynamic view: global style',
    view: 'checkout',
    rule: { kind: 'globalStyle', name: 'faded' },
    anchor: '    global style emphasis\n',
    lines: '    global style faded\n',
    path: [9],
    effect: async (_, after) => {
      const inline = edited(
        after,
        'views.c4',
        '    global style emphasis\n    global style faded\n',
        "    global style emphasis\n    style app.* {\n      opacity 40%\n      notation 'Faded'\n    }\n",
      );
      expect((await computed(after, 'checkout')).nodeDetails).toEqual((await computed(inline, 'checkout')).nodeDetails);
      expect((await computed(after, 'checkout')).nodeDetails['app.web']!.notation).toBe('Faded');
    },
  },
  {
    name: 'deployment view: include',
    view: 'stageDeploy',
    rule: { kind: 'include', expression: 'prod.vm2.dbI' },
    anchor: '    includeAncestors true\n  }\n}\n',
    lines: '    include prod.vm2.dbI\n',
    path: [5],
    effect: async (before, after) => {
      expect(await nodesOf(before, 'stageDeploy')).not.toContain('prod.vm2.dbI');
      expect(await nodesOf(after, 'stageDeploy')).toContain('prod.vm2.dbI');
    },
  },
  {
    name: 'deployment view: exclude',
    view: 'stageDeploy',
    rule: { kind: 'exclude', expression: 'prod.vm1' },
    anchor: '    includeAncestors true\n  }\n}\n',
    lines: '    exclude prod.vm1\n',
    path: [5],
    effect: async (before, after) => {
      expect(await nodesOf(before, 'stageDeploy')).toContain('prod.vm1');
      expect(await nodesOf(after, 'stageDeploy')).not.toContain('prod.vm1');
    },
  },
  {
    name: 'deployment view: style',
    view: 'stageDeploy',
    rule: { kind: 'style', targets: 'stage.vm3.apiS', style: { color: 'red', shape: 'cylinder' }, notation: 'API' },
    anchor: '    includeAncestors true\n  }\n}\n',
    lines: "    style stage.vm3.apiS {\n      shape cylinder\n      color red\n      notation 'API'\n    }\n",
    path: [5],
    effect: async (before, after) => {
      expect((await computed(before, 'stageDeploy')).nodeDetails['stage.vm3.apiS']!.color).toBe('green');
      const node = (await computed(after, 'stageDeploy')).nodeDetails['stage.vm3.apiS']!;
      expect([node.color, node.shape, node.notation]).toEqual(['red', 'cylinder', 'API']);
    },
  },
];

describe('adding every legal kind to each view type (row 14)', () => {
  it('fixture preconditions (FX-P)', async () => {
    await expectValidLikeC4(CATALOG);
    const views = await computedViews(CATALOG);
    for (const id of ['prodDeploy', 'stageDeploy']) expect(views[id]!.nodes.length).toBeGreaterThan(0);
    expect(views.stageDeploy!.nodes).toEqual(expect.arrayContaining(['stage.vm3', 'stage.vm3.apiS']));
  });

  it.each(ADDS.map((c) => [c.name, c] as const))('%s', async (_, c) => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expect(mutator.addViewRule(c.view, c.rule)).toEqual({ changedFiles: ['views.c4'] });
    const after = mutator.serialize();
    // The hand-written text: the rule's lines after the anchor, every other byte kept.
    expect(after).toEqual(edited(CATALOG, 'views.c4', c.anchor, c.anchor === '    includeAncestors true\n  }\n}\n' ? `    includeAncestors true\n${c.lines}  }\n}\n` : `${c.anchor}${c.lines}`));
    const rule = ruleAtPath(mutator.getView(c.view)!.rules, c.path);
    expect([rule.kind, rule.path]).toEqual([c.rule.kind, c.path]);
    await c.effect(CATALOG, after);
    await expectValidViewWrite(mutator, CATALOG);
  });

  it('includeAncestors true: the ancestors are computed after, not before', async () => {
    const files = {
      'm.c4': `specification {
  element e
  deploymentNode zone
  deploymentNode host
}
model {
  a = e
}
deployment {
  zone z {
    host h {
      i = instanceOf a
    }
  }
}
views {
  deployment view d {
    include z.h.i
  }
}
`,
    };
    await expectValidLikeC4(files);
    expect(await nodesOf(files, 'd')).toEqual(['z.h.i']);
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.addViewRule('d', { kind: 'includeAncestors', value: true });
    expect(mutator.serialize()['m.c4']).toBe(files['m.c4'].replace('    include z.h.i\n', '    include z.h.i\n    includeAncestors true\n'));
    expect([...(await nodesOf(mutator.serialize(), 'd'))].sort()).toEqual(['z', 'z.h', 'z.h.i']);
    await expectValidViewWrite(mutator, files);
  });
});

// ---------------------------------------------------------------------------
// Row 15: nested writes
// ---------------------------------------------------------------------------

const NESTED_SPEC = `specification {
  element e
}
model {
  a = e
  b = e
  c = e
  d = e
  f = e
  g = e
  h = e
  k = e
}
`;

/**
 * A view with a props-only group, an empty group, a one-line group and a
 * nested group, in `eol` line endings; each element is included by one
 * group only, so the computed groups show where a rule was written.
 */
function nestedFiles(eol: '\n' | '\r\n'): Record<string, string> {
  const text = `${NESTED_SPEC}views {
  view v {
    include k
    group 'Props' {
      color red
    }
    group { }
    group 'One' { include a }
    group 'Outer' {
      include b
      group 'Inner' {
        include c
      }
    }
  }
}
`;
  return { 'm.c4': text.replace(/\n/g, eol) };
}

/** The computed groups of view `v` as [title, sorted members, nested] trees. */
async function groupTree(files: Record<string, string>): Promise<unknown[]> {
  const tree = (groups: LikeC4ComputedView['groups']): unknown[] => groups.map((g) => [g.title, [...g.members].sort(), tree(g.groups)]);
  return tree((await computed(files, 'v')).groups);
}

describe('nested writes (row 15)', () => {
  it.each(['\n', '\r\n'] as const)('addViewRule into groups and before nested rules (line ending %j)', async (eol) => {
    const files = nestedFiles(eol);
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.addViewRule('v', { kind: 'include', expression: 'd' }, { into: { path: [1] } });
    mutator.addViewRule('v', { kind: 'include', expression: 'f' }, { into: { path: [2] } });
    mutator.addViewRule('v', { kind: 'include', expression: 'g' }, { into: { path: [3] } });
    mutator.addViewRule('v', { kind: 'include', expression: 'h' }, { into: { path: [4, 1] } });
    mutator.addViewRule('v', { kind: 'exclude', expression: 'k' }, { before: { path: [4, 0] } });
    const expected = `${NESTED_SPEC}views {
  view v {
    include k
    group 'Props' {
      color red
      include d
    }
    group {
      include f
    }
    group 'One' {
      include a
      include g
    }
    group 'Outer' {
      exclude k
      include b
      group 'Inner' {
        include c
        include h
      }
    }
  }
}
`.replace(/\n/g, eol);
    expect(mutator.serialize()).toEqual({ 'm.c4': expected });
    expect(mutator.getView('v')!.rules[4]!.rules!.map((r) => [r.path, r.text])).toEqual([
      [[4, 0], 'exclude k'],
      [[4, 1], 'include b'],
      [[4, 2], expect.stringMatching(/^group 'Inner' \{/)],
    ]);
    // P: before the write the groups hold their own elements.
    expect(await groupTree(files)).toEqual([['Props', [], []], ['', [], []], ['One', ['a'], []], ['Outer', ['b'], [['Inner', ['c'], []]]]]);
    expect(await groupTree(mutator.serialize())).toEqual([
      ['Props', ['d'], []],
      ['', ['f'], []],
      ['One', ['a', 'g'], []],
      ['Outer', ['b'], [['Inner', ['c', 'h'], []]]],
    ]);
    expect((await computed(mutator.serialize(), 'v')).nodes).not.toContain('k');
    await expectValidViewWrite(mutator, files);
  });

  it('replaceViewRule at a nested path with another kind', async () => {
    const files = nestedFiles('\n');
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(
      mutator.replaceViewRule('v', { path: [4, 1, 0], text: 'include c' }, { kind: 'group', title: 'Deep', rules: [{ kind: 'include', expression: 'c' }] }),
    ).toEqual({ changedFiles: ['m.c4'] });
    expect(mutator.serialize()['m.c4']).toBe(
      files['m.c4']!.replace("      group 'Inner' {\n        include c\n", "      group 'Inner' {\n        group 'Deep' {\n          include c\n        }\n"),
    );
    expect((await groupTree(mutator.serialize()))[3]).toEqual(['Outer', ['b'], [['Inner', [], [['Deep', ['c'], []]]]]]);
    await expectValidViewWrite(mutator, files, editedLines(files, mutator.serialize(), 'm.c4'));
  });

  it('removeViewRule of a nested rule, and of a group with its rules', async () => {
    const files = nestedFiles('\n');
    const nested = LikeC4Mutator.fromFiles(files);
    nested.removeViewRule('v', { path: [4, 0] });
    expect(nested.serialize()['m.c4']).toBe(files['m.c4']!.replace("    group 'Outer' {\n      include b\n", "    group 'Outer' {\n"));
    expect((await groupTree(nested.serialize()))[3]).toEqual(['Outer', [], [['Inner', ['c'], []]]]);
    await expectValidViewWrite(nested, files, editedLines(files, nested.serialize(), 'm.c4'));
    const group = LikeC4Mutator.fromFiles(files);
    group.removeViewRule('v', { path: [4] });
    expect(group.serialize()['m.c4']).toBe(files['m.c4']!.replace("    group 'Outer' {\n      include b\n      group 'Inner' {\n        include c\n      }\n    }\n", ''));
    expect(await groupTree(group.serialize())).toEqual([['Props', [], []], ['', [], []], ['One', ['a'], []]]);
    expect((await computed(group.serialize(), 'v')).nodes).not.toEqual(expect.arrayContaining(['b']));
    await expectValidViewWrite(group, files, editedLines(files, group.serialize(), 'm.c4'));
  });
});

// ---------------------------------------------------------------------------
// Row 16: the container kind table, through add and replace
// ---------------------------------------------------------------------------

const KT_FILES: Record<string, string> = {
  'm.c4': `specification {
  element e
  deploymentNode zone
}
model {
  a = e {
    a1 = e
    a2 = e
  }
  b = e
  c = e
  d = e
}
deployment {
  zone z {
    ai = instanceOf a
    bi = instanceOf b
    ci = instanceOf c
    di = instanceOf d
  }
}
global {
  predicateGroup pg {
    include b
  }
  dynamicPredicateGroup dg {
    include b
  }
  style gs a {
    color red
  }
}
views {
  view ev {
    include a
    include d
    group 'G' {
      include c
    }
    include a.*
  }
  dynamic view dv {
    include a
    include d
  }
  deployment view pv {
    include z.ai
    include z.bi
    include z.ci
  }
}
`,
};

const KINDS = ['include', 'exclude', 'globalPredicate', 'group', 'style', 'globalStyle', 'rank', 'includeAncestors'] as const;
type Kind = (typeof KINDS)[number];

/** The container kind table (P4, tests-rationale §3) for the containers of views. */
const KT: Record<'element' | 'dynamic' | 'deployment' | 'group', readonly Kind[]> = {
  element: ['include', 'exclude', 'globalPredicate', 'group', 'style', 'globalStyle', 'rank'],
  dynamic: ['include', 'globalPredicate', 'style', 'globalStyle'],
  deployment: ['include', 'exclude', 'style', 'includeAncestors'],
  group: ['include', 'exclude', 'globalPredicate', 'group'],
};

/** A valid rule of `kind` for a container whose view type is `type`, with its computed effect on view `id`. */
function specFor(kind: Kind, type: 'element' | 'dynamic' | 'deployment'): { rule: ViewRuleSpec; effect: (view: LikeC4ComputedView) => void } {
  const deployment = type === 'deployment';
  switch (kind) {
    case 'include':
      return { rule: { kind, expression: deployment ? 'z.di' : 'b' }, effect: (v) => expect(v.nodes).toContain(deployment ? 'z.di' : 'b') };
    case 'exclude':
      return { rule: { kind, expression: deployment ? 'z.bi' : 'a' }, effect: (v) => expect(v.nodes).not.toContain(deployment ? 'z.bi' : 'a') };
    case 'globalPredicate':
      return { rule: { kind, name: type === 'dynamic' ? 'dg' : 'pg' }, effect: (v) => expect(v.nodes).toContain('b') };
    case 'group':
      return {
        rule: { kind, title: 'New', color: 'amber', rules: [{ kind: 'include', expression: 'b' }] },
        effect: (v) => expect(v.groups.flatMap(function all(g): Array<[string, string, string[]]> { return [[g.title, g.color, g.members], ...g.groups.flatMap(all)]; })).toContainEqual(['New', 'amber', ['b']]),
      };
    case 'style':
      return {
        rule: { kind, targets: deployment ? 'z.ai' : 'a', style: { color: 'amber' } },
        effect: (v) => expect(v.nodeDetails[deployment ? 'z.ai' : 'a']!.color).toBe('amber'),
      };
    case 'globalStyle':
      return { rule: { kind, name: 'gs' }, effect: (v) => expect(v.nodeDetails['a']!.color).toBe('red') };
    case 'rank':
      return {
        rule: { kind, value: 'max', targets: 'a.a1, a.a2' },
        effect: (v) => expect(v.ranks.map((r) => [r.type, [...r.nodes].sort()])).toContainEqual(['max', ['a.a1', 'a.a2']]),
      };
    case 'includeAncestors':
      return { rule: { kind, value: true }, effect: (v) => expect(v.nodes).toContain('z') };
  }
}

const VIEW_OF = { element: 'ev', dynamic: 'dv', deployment: 'pv' } as const;

describe('the container kind table through add and replace (row 16)', () => {
  const grid = (['element', 'dynamic', 'deployment', 'group'] as const).flatMap((container) =>
    KINDS.map((kind) => [`${container} × ${kind}`, container, kind, KT[container].includes(kind)] as const),
  );

  it.each(grid)('add: %s', async (_, container, kind, legal) => {
    const type = container === 'group' ? 'element' : container;
    const { rule } = specFor(kind, type);
    const mutator = LikeC4Mutator.fromFiles(KT_FILES);
    const opts = container === 'group' ? { into: { path: [2] } } : {};
    if (!legal) {
      expectRejected(mutator, 'rule.kind', () => mutator.addViewRule(VIEW_OF[type], rule, opts));
      return;
    }
    mutator.addViewRule(VIEW_OF[type], rule, opts);
    await expectValidViewWrite(mutator, KT_FILES);
  });

  it.each(grid)('replace: %s', async (_, container, kind, legal) => {
    const type = container === 'group' ? 'element' : container;
    const { rule, effect } = specFor(kind, type);
    const mutator = LikeC4Mutator.fromFiles(KT_FILES);
    // The replaced rule includes a node no other rule of the view includes: `d`, `c` in the group, `z.ci` in the deployment view.
    const address = container === 'group' ? { path: [2, 0], text: 'include c' } : type === 'deployment' ? { index: 2, text: 'include z.ci' } : { index: 1, text: 'include d' };
    if (!legal) {
      expectRejected(mutator, 'rule.kind', () => mutator.replaceViewRule(VIEW_OF[type], address, rule));
      return;
    }
    mutator.replaceViewRule(VIEW_OF[type], address, rule);
    const after = mutator.serialize();
    const view = await computed(after, VIEW_OF[type]);
    effect(view);
    expect(view.nodes).not.toContain(container === 'group' ? 'c' : type === 'deployment' ? 'z.ci' : 'd');
    await expectValidViewWrite(mutator, KT_FILES, editedLines(KT_FILES, after, 'm.c4'));
  });

  it('rejects autoLayout as an input of add and replace in every container', () => {
    for (const [type, at] of [['element', {}], ['dynamic', {}], ['deployment', {}], ['element', { into: { path: [2] } }]] as const) {
      const mutator = LikeC4Mutator.fromFiles(KT_FILES);
      const rule = { kind: 'autoLayout', expression: 'TopBottom' } as unknown as ViewRuleSpec;
      expectRejected(mutator, 'rule.kind', () => mutator.addViewRule(VIEW_OF[type], rule, at));
      expectRejected(mutator, 'rule.kind', () => mutator.replaceViewRule(VIEW_OF[type], { index: 0 }, rule));
    }
  });

  it('names the nested rule of a group spec that its container does not take', () => {
    const mutator = LikeC4Mutator.fromFiles(KT_FILES);
    expectRejected(mutator, 'rule.rules[1].kind', () =>
      mutator.addViewRule('ev', { kind: 'group', rules: [{ kind: 'include', expression: 'b' }, { kind: 'style', targets: 'b' }] }),
    );
  });

  it('rejects a rule that is not an object on rule, and an unknown kind on rule.kind', () => {
    const mutator = LikeC4Mutator.fromFiles(KT_FILES);
    expectRejected(mutator, 'rule', () => mutator.addViewRule('ev', null as never));
    expectRejected(mutator, 'rule', () => mutator.addViewRule('ev', 'style' as never));
    expectRejected(mutator, 'rule.kind', () => mutator.addViewRule('ev', { kind: 'bogus', expression: '*' } as never));
  });
});

// ---------------------------------------------------------------------------
// Row 17: the rule checks
// ---------------------------------------------------------------------------

const CHECK_FILES: Record<string, string> = {
  'm.c4': KT_FILES['m.c4']!.replace('  element e\n', '  element e\n  tag t\n  color ink #112233\n'),
};

describe('rule checks (row 17)', () => {
  const style = (targets: string, more: Partial<Extract<ViewRuleSpec, { kind: 'style' }>> = {}): ViewRuleSpec => ({ kind: 'style', targets, ...more });

  it.each([
    ['a where condition', 'a where tag is #t'],
    ['a with block', 'a with { color red }'],
    ['a trailing comma', 'a,'],
    ['a second rule', 'a { color red }\n    style b'],
    ['an escape from the view', 'a {\n    }\n  }\n  view x {\n    include *'],
    ['an escape from the view that still parses', 'a {\n    }\n  }\n  view x {\n    style b'],
    ['an empty text', ''],
    ['an unresolved reference', 'nothing'],
    ['an undeclared element kind', 'element.kind = nokind'],
    ['an undeclared tag', 'element.tag = #nope'],
  ])('targets: %s → rule.targets', (_, targets) => {
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    expectRejected(mutator, 'rule.targets', () => mutator.addViewRule('ev', style(targets)));
  });

  it('accepts resolvable targets, a declared kind and a declared tag (control)', async () => {
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    mutator.addViewRule('ev', style('a, element.kind = e, element.tag = #t', { style: { color: 'ink' } }));
    await expectValidViewWrite(mutator, CHECK_FILES);
  });

  it('rejects values of the wrong JS type on their field', () => {
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    expectRejected(mutator, 'rule.targets', () => mutator.addViewRule('ev', { kind: 'style', targets: 5 } as never));
    expectRejected(mutator, 'rule.style', () => mutator.addViewRule('ev', style('a', { style: null as never })));
    expectRejected(mutator, 'rule.style', () => mutator.addViewRule('ev', style('a', { style: 'red' as never })));
    expectRejected(mutator, 'rule.rules', () => mutator.addViewRule('ev', { kind: 'group', rules: 'x' } as never));
    expectRejected(mutator, 'rule.value', () => mutator.addViewRule('pv', { kind: 'includeAncestors', value: 'yes' } as never));
    expectRejected(mutator, 'rule.notation', () => mutator.addViewRule('ev', style('a', { notation: 5 as never })));
    expectRejected(mutator, 'rule.title', () => mutator.addViewRule('ev', { kind: 'group', title: 5 as never }));
    expectRejected(mutator, 'rule.name', () => mutator.addViewRule('ev', { kind: 'globalPredicate', name: 5 } as never));
  });

  it('accepts a group without rules (control)', async () => {
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    mutator.addViewRule('ev', { kind: 'group', title: 'G', color: 'amber' });
    expect(mutator.serialize()).toEqual(edited(CHECK_FILES, 'm.c4', '    include a.*\n', "    include a.*\n    group 'G' {\n      color amber\n    }\n"));
    await expectValidViewWrite(mutator, CHECK_FILES);
  });

  it.each([
    ['an undeclared custom color', { color: 'nocolor' }, 'rule.style.color'],
    ['an unknown library icon', { icon: 'tech:no-such-icon' }, 'rule.style.icon'],
    ['a file:// icon', { icon: 'file:///tmp/i.svg' }, 'rule.style.icon'],
    ['an opacity of 150%', { opacity: '150%' }, 'rule.style.opacity'],
    ['a bad keyword', { shape: 'blob' }, 'rule.style.shape'],
  ])('style values: %s → %s', (_, value, field) => {
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    expectRejected(mutator, field, () => mutator.addViewRule('ev', style('a', { style: value as never })));
  });

  it.each([
    ['color', { color: 'nocolor' }, 'rule.color'],
    ['border', { border: 'wavy' }, 'rule.border'],
    ['opacity', { opacity: '-5%' }, 'rule.opacity'],
  ])('group %s → %s', (_, props, field) => {
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    expectRejected(mutator, field, () => mutator.addViewRule('ev', { kind: 'group', ...props, rules: [] }));
  });

  it('rejects element.kind / element.tag targets in a deployment view style; LikeC4 drops that view', async () => {
    // P: written by hand, LikeC4 computes no such view.
    const handWritten = edited(CHECK_FILES, 'm.c4', '    include z.bi\n', '    include z.bi\n    style element.kind = e {\n      color red\n    }\n');
    expect(Object.keys(await computedViews(handWritten))).not.toContain('pv');
    for (const targets of ['element.kind = e', 'element.tag = #t']) {
      const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
      expectRejected(mutator, 'rule.targets', () => mutator.addViewRule('pv', style(targets, { style: { color: 'red' } })));
    }
    // Control: a node target is accepted.
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    mutator.addViewRule('pv', style('z', { style: { color: 'red' } }));
    await expectValidViewWrite(mutator, CHECK_FILES);
  });

  it('rejects an unresolved target in a deployment view style', () => {
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    expectRejected(mutator, 'rule.targets', () => mutator.addViewRule('pv', style('nothing', { style: { color: 'red' } })));
  });

  it.each([
    ['a model element', 'a'],
    ['a model element and its children', 'a._'],
    ['an element through an instance', 'z.ai.a1'],
  ])('accepts %s as a deployment view style target; LikeC4 applies the style to the instance (D213)', async (_, targets) => {
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    expect(mutator.addViewRule('pv', style(targets, { style: { color: 'red' } }))).toEqual({ changedFiles: ['m.c4'] });
    expect(mutator.serialize()).toEqual(edited(CHECK_FILES, 'm.c4', '    include z.ci\n', `    include z.ci\n    style ${targets} {\n      color red\n    }\n`));
    const pv = (await computedViews(mutator.serialize())).pv!;
    expect(['z.ai', 'z.bi', 'z.ci'].map((id) => pv.nodeDetails[id]!.color)).toEqual(['red', 'primary', 'primary']);
    await expectValidViewWrite(mutator, CHECK_FILES);
  });

  it('accepts a style of every element in a deployment view (control)', async () => {
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    mutator.addViewRule('pv', style('*', { style: { color: 'red' } }));
    expect(mutator.serialize()).toEqual(edited(CHECK_FILES, 'm.c4', '    include z.ci\n', '    include z.ci\n    style * {\n      color red\n    }\n'));
    const pv = (await computedViews(mutator.serialize())).pv!;
    expect(['z.ai', 'z.bi', 'z.ci'].map((id) => pv.nodeDetails[id]!.color)).toEqual(['red', 'red', 'red']);
    await expectValidViewWrite(mutator, CHECK_FILES);
  });

  it('rejects multiline ordinary notation and accepts a multiline group title', () => {
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    expectRejected(mutator, 'rule.notation', () => mutator.addViewRule('ev', style('a', { notation: { txt: 'one\ntwo' } })));
    // A group title may hold a line break (lc4m-64 US-6): the write is accepted and the literal is written as given.
    expect(mutator.addViewRule('ev', { kind: 'group', title: 'one\ntwo' })).toEqual({ changedFiles: ['m.c4'] });
    expect(mutator.serialize()['m.c4']).toContain("group 'one\ntwo' {");
    expectRejected(mutator, 'rule.title', () => mutator.addViewRule('ev', { kind: 'group', title: { md: 'Group' } as never }));
  });

  it('Style notation multiline and plain-only group title', { timeout: 120_000 }, async () => {
    const files = {
      'm.c4': `specification { element service deploymentNode vm }
model {
  a = service
  b = service
  a -> b
}
deployment {
  vm host {
    first = instanceOf a
    second = instanceOf b
  }
}
views {
  view landscape { include a, b }
  dynamic view sequenceView { a -> b }
  deployment view placement { include * }
}\n`,
    };
    const m = LikeC4Mutator.fromFiles(files);
    const matrix = [
      ['landscape', 'a', 'First\nSecond', 'First\nSecond', 'markdown'],
      ['sequenceView', 'a', { md: '**Single line**' }, '**Single line**', 'markdown'],
      ['placement', 'host.first', { txt: 'Plain text' }, 'Plain text', 'text'],
    ] as const;
    for (const [id, target, notation, expected] of matrix) {
      const oldRules = m.getView(id)!.rules.map((rule) => rule.text);
      m.addViewRule(id, style(target, { notation, style: { color: 'green' } }));
      expect(m.getView(id)!.rules.slice(0, -1).map((rule) => rule.text)).toEqual(oldRules);
      expect(m.getView(id)!.rules.at(-1)).toMatchObject({ kind: 'style', notation: expected });
    }
    const output = m.serialize();
    const parsed = new C4Parser().parse(output['m.c4']!);
    expect(parsed.errors).toEqual([]);
    const computed = await computedViews(output);
    for (const [index, [id, target, , expected, branch]] of matrix.entries()) {
      const rule = parsed.ast.views[0].views[index].body.rules.at(-1);
      const node = rule.props.find((prop: { $type: string }) => prop.$type === 'NotationProperty');
      expect(node.value[branch]).toContain(expected.split('\n').at(-1));
      expect(node.value[branch === 'markdown' ? 'text' : 'markdown']).toBeUndefined();
      expect(computed[id]!.nodeDetails[target]).toMatchObject({ notation: expected, color: 'green' });
    }
    await expectValidViewWrite(m, files);
  });

  it('rejects a style rule inside a group', () => {
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    expectRejected(mutator, 'rule.rules[0].kind', () => mutator.addViewRule('ev', { kind: 'group', rules: [style('a')] }));
  });

  it('rejects a global reference to an absent definition or one of the wrong type; accepts the right type (control)', async () => {
    const mutator = LikeC4Mutator.fromFiles(CHECK_FILES);
    expectRejected(mutator, 'rule.name', () => mutator.addViewRule('ev', { kind: 'globalPredicate', name: 'missing' }));
    expectRejected(mutator, 'rule.name', () => mutator.addViewRule('ev', { kind: 'globalPredicate', name: 'dg' }));
    expectRejected(mutator, 'rule.name', () => mutator.addViewRule('dv', { kind: 'globalPredicate', name: 'pg' }));
    expectRejected(mutator, 'rule.name', () => mutator.addViewRule('ev', { kind: 'globalStyle', name: 'pg' }));
    expectRejected(mutator, 'rule.name', () => mutator.addViewRule('ev', { kind: 'globalPredicate', name: 'p.g' }));
    mutator.addViewRule('ev', { kind: 'globalPredicate', name: 'pg' });
    mutator.addViewRule('dv', { kind: 'globalPredicate', name: 'dg' });
    mutator.addViewRule('ev', { kind: 'globalStyle', name: 'gs' });
    await expectValidViewWrite(mutator, CHECK_FILES);
  });
});

// ---------------------------------------------------------------------------
// Row 18: rank same with one written parent (rationale §4c)
// ---------------------------------------------------------------------------

describe('rank same and its written parents (row 18)', () => {
  const RS: Record<string, string> = {
    'm.c4': `specification {
  element system
  element service
}
model {
  cloud = system {
    api = service
    db = service
  }
  other = system {
    x = service
  }
}
views {
  view v of cloud {
    include *, cloud.*
  }
}
`,
  };

  it('rejects rank same { api, cloud.db }, which LikeC4 reports', async () => {
    // P: LikeC4's diagnostic on the hand-written text.
    const handWritten = edited(RS, 'm.c4', '    include *, cloud.*\n', '    include *, cloud.*\n    rank same { api, cloud.db }\n');
    expect((await validateLikeC4(handWritten)).some((m) => m.endsWith('All targets must have the same parent rank same'))).toBe(true);
    const mutator = LikeC4Mutator.fromFiles(RS);
    expectRejected(mutator, 'rule.targets', () => mutator.addViewRule('v', { kind: 'rank', value: 'same', targets: 'api, cloud.db' }));
  });

  it.each([
    ['rank same with one written parent', { kind: 'rank', value: 'same', targets: 'cloud.api, cloud.db' }],
    ['a rank without a value across parents', { kind: 'rank', targets: 'cloud.api, other.x' }],
    ['rank same with one target (a warning only)', { kind: 'rank', value: 'same', targets: 'cloud.api' }],
    ['rank same over a wildcard and a kind only', { kind: 'rank', value: 'same', targets: '*, element.kind = service' }],
  ] as const)('accepts %s', async (_, rule) => {
    const mutator = LikeC4Mutator.fromFiles(RS);
    mutator.addViewRule('v', rule as ViewRuleSpec);
    await expectValidViewWrite(mutator, RS);
  });

  it('rejects rank targets that are not a string or do not resolve, and a value that is not a rank', () => {
    const mutator = LikeC4Mutator.fromFiles(RS);
    expectRejected(mutator, 'rule.targets', () => mutator.addViewRule('v', { kind: 'rank', targets: 5 } as never));
    expectRejected(mutator, 'rule.targets', () => mutator.addViewRule('v', { kind: 'rank', targets: 'nothing' }));
    expectRejected(mutator, 'rule.value', () => mutator.addViewRule('v', { kind: 'rank', value: 'top' as never, targets: 'cloud.api, cloud.db' }));
  });

  describe('targets two levels down', () => {
    const DEEP = edited(RS, 'm.c4', '    api = service\n    db = service\n', '    api = service {\n      h = service\n      k = service\n    }\n    db = service {\n      z = service\n    }\n');
    const reports = async (targets: string): Promise<boolean> => {
      const handWritten = edited(DEEP, 'm.c4', '    include *, cloud.*\n', `    include *, cloud.*\n    rank same { ${targets} }\n`);
      return (await validateLikeC4(handWritten)).some((m) => m.endsWith('All targets must have the same parent rank same'));
    };

    it.each(['cloud.api.h, cloud.db.z', 'cloud.api.h, api.k', 'cloud.db, api', 'cloud.api, other.x'])('rejects rank same { %s }, which LikeC4 reports', async (targets) => {
      expect(await reports(targets)).toBe(true);
      const mutator = LikeC4Mutator.fromFiles(DEEP);
      expectRejected(mutator, 'rule.targets', () => mutator.addViewRule('v', { kind: 'rank', value: 'same', targets }));
    });

    it('accepts rank same { cloud.api.h, cloud.api.k }, which LikeC4 does not report (control)', async () => {
      expect(await reports('cloud.api.h, cloud.api.k')).toBe(false);
      const mutator = LikeC4Mutator.fromFiles(DEEP);
      mutator.addViewRule('v', { kind: 'rank', value: 'same', targets: 'cloud.api.h, cloud.api.k' });
      await expectValidViewWrite(mutator, DEEP);
    });
  });
});

// ---------------------------------------------------------------------------
// Row 19: addresses and view addressing
// ---------------------------------------------------------------------------

describe('addresses (row 19)', () => {
  const files = nestedFiles('\n');
  const include: ViewRuleSpec = { kind: 'include', expression: 'a' };

  it.each([
    ['a nested path out of range', { path: [4, 9] }, 'address.path'],
    ['a path through a non-group', { path: [0, 0] }, 'address.path'],
    ['a text guard that does not match at depth 2', { path: [4, 0], text: 'include c' }, 'address.text'],
    ['index and path naming different rules (D199)', { index: 1, path: [4] }, 'address.path'],
    ['a negative index', { index: -1 }, 'address.index'],
    ['a path through a rule that does not exist', { path: [9, 0] }, 'address.path'],
    ['an address with neither index nor path', {}, 'address'],
    ['a path that is not a list of integers', { path: ['4'] } as never, 'address.path'],
  ])('replace and remove: %s → %s', (_, address, field) => {
    const mutator = LikeC4Mutator.fromFiles(files);
    expectRejected(mutator, field, () => mutator.replaceViewRule('v', address, include));
    expectRejected(mutator, field, () => mutator.removeViewRule('v', address));
  });

  it('rejects before.path out of range', () => {
    const mutator = LikeC4Mutator.fromFiles(files);
    expectRejected(mutator, 'before.path', () => mutator.addViewRule('v', include, { before: { path: [4, 7] } }));
  });

  it('rejects into a rule that is not a group, and into a path out of range', () => {
    const mutator = LikeC4Mutator.fromFiles(files);
    expectRejected(mutator, 'into', () => mutator.addViewRule('v', include, { into: { path: [0] } }));
    expectRejected(mutator, 'into.path', () => mutator.addViewRule('v', include, { into: { path: [9] } }));
  });

  it('rejects before and into given together on one of them', () => {
    const mutator = LikeC4Mutator.fromFiles(files);
    const sources = mutator.serialize();
    let error: unknown;
    try {
      mutator.addViewRule('v', include, { before: { index: 0 }, into: { path: [4] } });
    } catch (err) {
      error = err;
    }
    expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toMatch(/^(before|into)$/);
    expect(mutator.serialize()).toEqual(sources);
  });

  it('accepts a matching index, path and text (control)', async () => {
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.replaceViewRule('v', { index: 4, path: [4], text: mutator.getView('v')!.rules[4]!.text }, include);
    await expectValidViewWrite(mutator, files, editedLines(files, mutator.serialize(), 'm.c4'));
  });

  it.each([
    ['an unknown id', files, 'nope'],
    ['an id declared in two files', { ...files, 'z.c4': 'views {\n  view v {\n    include *\n  }\n}\n' }, 'v'],
    ['the generated id of an unnamed view', { 'm.c4': `${NESTED_SPEC}views {\n  view of a {\n    include *\n  }\n}\n` }, undefined],
  ] as const)('add, replace and remove reject %s on id', async (_, input, given) => {
    // The id LikeC4 generates for the unnamed view.
    const id = given ?? (await parsedViews(input)).find((p) => !p.named)!.view.id;
    const mutator = LikeC4Mutator.fromFiles(input);
    expectRejected(mutator, 'id', () => mutator.addViewRule(id, include));
    expectRejected(mutator, 'id', () => mutator.replaceViewRule(id, { index: 0 }, include));
    expectRejected(mutator, 'id', () => mutator.removeViewRule(id, { index: 0 }));
  });
});

// ---------------------------------------------------------------------------
// Row 63: introduced-only on an input with a LikeC4 error
// ---------------------------------------------------------------------------

describe('rule adds on an input with an unrelated LikeC4 error (row 63)', () => {
  const INVALID = { ...readWorkspace('views-catalog'), 'broken.c4': 'model {\n  x -> ghost\n}\n' };

  it('adds a style and a nested group, introducing no error', async () => {
    // P: the input has a LikeC4 error and parses.
    expect((await validateLikeC4(INVALID)).some((m) => m.startsWith('broken.c4'))).toBe(true);
    const mutator = LikeC4Mutator.fromFiles(INVALID);
    const before = mutator.getView('landscape')!.rules.length;
    mutator.addViewRule('landscape', { kind: 'style', targets: 'shop', style: { color: 'red' } });
    mutator.addViewRule('landscape', { kind: 'group', title: 'G', rules: [{ kind: 'group', rules: [{ kind: 'include', expression: 'partner' }] }] });
    const views = mutator.serialize()['views.c4']!;
    expect(views).toContain('    style shop {\n      color red\n    }\n');
    expect(views).toContain("    group 'G' {\n      group {\n        include partner\n      }\n    }\n");
    // Both go before the last autoLayout rule.
    const rules = mutator.getView('landscape')!.rules;
    expect(rules.map((r) => r.kind).slice(before - 1)).toEqual(['style', 'group', 'autoLayout']);
    expect(rules[before]!.rules![0]!.rules![0]!.path).toEqual([before, 0, 0]);
    await expectViewWriteOnInvalidInput(mutator, INVALID);
  });
});
