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
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { checkRuleTarget, InvalidWriteError } from '../../src/mutator/write-checks.js';
import { C4Parser } from '../../src/parser/parser.js';
import { DeploymentIndex } from '../../src/query/deployment-index.js';
import { ViewIndex } from '../../src/query/view-index.js';
import { ViewReferenceResolver } from '../../src/query/view-resolver.js';
import { WorkspaceIndex } from '../../src/query/workspace-index.js';
import { computedViews, expectValidLikeC4, type LikeC4ComputedView } from '../helpers/likec4-model.js';
import { expectValidViewWrite } from '../helpers/view-writes.js';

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

// ===========================================================================
// Rows 32–37: the target writes (T008)
// ===========================================================================
// Expected values come from the spec and the inputs: literal texts written by
// hand, the read of the targets, LikeC4's computed views of the hand-written
// files, and the field paths of the contract tables.

type Files = Record<string, string>;

// Each accepted write is checked against LikeC4 builds.
const SLOW = { timeout: 120_000 };

/** `write` is rejected with an `InvalidWriteError` on `field`; nothing changes. */
function expectRejected(m: LikeC4Mutator, field: string, write: () => unknown): InvalidWriteError {
  const sources = m.serialize();
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(m.serialize()).toEqual(sources);
  return error as InvalidWriteError;
}

/** The 1-based line of the first line of `text` holding `marker`. */
function lineOf(text: string, marker: string): number {
  const at = text.indexOf(marker);
  if (at < 0) throw new Error(`test: '${marker}' not in the text`);
  return text.slice(0, at).split('\n').length;
}

const TSPEC = `specification {
  element system
  element service
  deploymentNode vm
  tag hot
}
model {
  cloud = system {
    api = service
    db = service
    web = service
  }
  cloud.api -> cloud.db
  cloud.db -> cloud.web
}
deployment {
  vm host {
    i1 = instanceOf cloud
  }
  vm spare
}
`;

// ----- row 32 ---------------------------------------------------------------

/** A target list of one container: the file's tail around its targets, its read and the consumer view. */
interface Container {
  name: string;
  /** The text after the specification and the model, with the targets in it */
  tail: (targets: string) => string;
  /** The two authored targets and the target a write writes */
  targets: [string, string];
  written: string;
  add: (m: LikeC4Mutator, target: string, before?: { index: number; text?: string }) => unknown;
  update: (m: LikeC4Mutator, index: number, target: string) => unknown;
  remove: (m: LikeC4Mutator, index: number) => unknown;
  /** The targets as the read reports them */
  read: (m: LikeC4Mutator) => string[] | undefined;
  /** The text the list's line holds, to find the written references */
  line: string;
  /** The view LikeC4 applies the list to, by id or picked from the computed views; a write changes it */
  consumer: string | ((views: Record<string, LikeC4ComputedView>) => string);
  /** False where the added target is not a node of the consumer, so an add need not change its computed view */
  addShows?: false;
}

const UNNAMED = { file: 'm.c4', occurrence: 1 };
const viewTargets = (m: LikeC4Mutator, id: string | typeof UNNAMED, rule: number): string[] | undefined =>
  m.getView(id)?.rules[rule]?.targets?.map((t) => t.text);

const CONTAINERS: Container[] = [
  {
    name: 'a top-level style of an element view',
    tail: (t) => `views {\n  view v of cloud {\n    include *\n    style ${t} {\n      color red\n    }\n  }\n}\n`,
    targets: ['cloud.api', 'cloud.db'], written: 'cloud.web', line: '    style ',
    add: (m, t, before) => m.addViewRuleTarget('v', { index: 1 }, t, before ? { before } : {}),
    update: (m, i, t) => m.updateViewRuleTarget('v', { index: 1, target: { index: i } }, t),
    remove: (m, i) => m.removeViewRuleTarget('v', { index: 1, target: { index: i } }),
    read: (m) => viewTargets(m, 'v', 1),
    consumer: 'v',
  },
  {
    name: 'a top-level rank of an element view',
    tail: (t) => `views {\n  view v of cloud {\n    include *\n    rank source { ${t} }\n  }\n}\n`,
    targets: ['cloud.api', 'cloud.db'], written: 'cloud.web', line: '    rank ',
    add: (m, t, before) => m.addViewRuleTarget('v', { index: 1 }, t, before ? { before } : {}),
    update: (m, i, t) => m.updateViewRuleTarget('v', { index: 1, target: { index: i } }, t),
    remove: (m, i) => m.removeViewRuleTarget('v', { index: 1, target: { index: i } }),
    read: (m) => viewTargets(m, 'v', 1),
    consumer: 'v',
  },
  {
    name: 'a style of an unnamed element view',
    tail: (t) => `views {\n  view {\n    include cloud.*\n    style ${t} {\n      color red\n    }\n  }\n}\n`,
    targets: ['cloud.api', 'cloud.db'], written: 'cloud.web', line: '    style ',
    add: (m, t, before) => m.addViewRuleTarget(UNNAMED, { index: 1 }, t, before ? { before } : {}),
    update: (m, i, t) => m.updateViewRuleTarget(UNNAMED, { index: 1, target: { index: i } }, t),
    remove: (m, i) => m.removeViewRuleTarget(UNNAMED, { index: 1, target: { index: i } }),
    read: (m) => viewTargets(m, UNNAMED, 1),
    // The unnamed view is the one element view besides the generated index.
    consumer: (views) => {
      const ids = Object.values(views).filter((v) => v.type === 'element' && v.id !== 'index').map((v) => v.id);
      expect(ids, 'one unnamed element view').toHaveLength(1);
      return ids[0]!;
    },
  },
  {
    name: 'a style of a dynamic view',
    tail: (t) => `views {\n  dynamic view dv {\n    cloud.api -> cloud.db\n    cloud.db -> cloud.web\n    style ${t} {\n      color red\n    }\n  }\n}\n`,
    targets: ['cloud.api', 'cloud.db'], written: 'cloud.web', line: '    style ',
    // The steps are no rules: the style is rule 0.
    add: (m, t, before) => m.addViewRuleTarget('dv', { index: 0 }, t, before ? { before } : {}),
    update: (m, i, t) => m.updateViewRuleTarget('dv', { index: 0, target: { index: i } }, t),
    remove: (m, i) => m.removeViewRuleTarget('dv', { index: 0, target: { index: i } }),
    read: (m) => viewTargets(m, 'dv', 0),
    consumer: 'dv',
  },
  {
    name: 'a style of a deployment view',
    tail: (t) => `views {\n  deployment view dep {\n    include *\n    style ${t} {\n      color red\n    }\n  }\n}\n`,
    targets: ['host', 'spare'], written: 'host.i1', line: '    style ',
    add: (m, t, before) => m.addViewRuleTarget('dep', { index: 1 }, t, before ? { before } : {}),
    update: (m, i, t) => m.updateViewRuleTarget('dep', { index: 1, target: { index: i } }, t),
    remove: (m, i) => m.removeViewRuleTarget('dep', { index: 1, target: { index: i } }),
    read: (m) => viewTargets(m, 'dep', 1),
    consumer: 'dep',
    // `include *` shows the top-level nodes; the instance host.i1 need not be one.
    addShows: false,
  },
  {
    name: 'a shared style of a views block',
    tail: (t) => `views {\n  style ${t} {\n    color red\n  }\n  view consumer of cloud {\n    include *\n  }\n}\n`,
    targets: ['cloud.api', 'cloud.db'], written: 'cloud.web', line: '  style ',
    add: (m, t, before) => m.addViewsBlockStyleTarget({ file: 'm.c4', index: 0 }, { index: 0 }, t, before ? { before } : {}),
    update: (m, i, t) => m.updateViewsBlockStyleTarget({ file: 'm.c4', index: 0 }, { index: 0, target: { index: i } }, t),
    remove: (m, i) => m.removeViewsBlockStyleTarget({ file: 'm.c4', index: 0 }, { index: 0, target: { index: i } }),
    read: (m) => m.listViewsBlocks({ file: 'm.c4' })[0]?.styles[0]?.targets?.map((t) => t.text),
    consumer: 'consumer',
  },
  {
    name: 'a global style',
    tail: (t) => `global {\n  style gs ${t} {\n    color red\n  }\n}\nviews {\n  view consumer of cloud {\n    include *\n    global style gs\n  }\n}\n`,
    targets: ['cloud.api', 'cloud.db'], written: 'cloud.web', line: '  style gs ',
    add: (m, t, before) => m.addGlobalTarget('style', 'gs', {}, t, before ? { before } : {}),
    update: (m, i, t) => m.updateGlobalTarget('style', 'gs', { target: { index: i } }, t),
    remove: (m, i) => m.removeGlobalTarget('style', 'gs', { target: { index: i } }),
    read: (m) => m.getGlobals().styles[0]?.targets.map((t) => t.text),
    consumer: 'consumer',
  },
  {
    name: 'a style of a style group',
    tail: (t) => `global {\n  styleGroup sg {\n    style cloud {\n      color amber\n    }\n    style ${t} {\n      color red\n    }\n  }\n}\nviews {\n  view consumer of cloud {\n    include *\n    global style sg\n  }\n}\n`,
    targets: ['cloud.api', 'cloud.db'], written: 'cloud.web', line: '    style cloud.',
    add: (m, t, before) => m.addGlobalTarget('styleGroup', 'sg', { index: 1 }, t, before ? { before } : {}),
    update: (m, i, t) => m.updateGlobalTarget('styleGroup', 'sg', { index: 1, target: { index: i } }, t),
    remove: (m, i) => m.removeGlobalTarget('styleGroup', 'sg', { index: 1, target: { index: i } }),
    read: (m) => m.getGlobals().styleGroups[0]?.styles[1]?.targets?.map((t) => t.text),
    consumer: 'consumer',
  },
];

describe('row 32: a target is added, replaced and removed in every container of a target list', SLOW, () => {
  const files = (c: Container, targets: string): Files => ({ 'm.c4': `${TSPEC}${c.tail(targets)}` });

  describe.each(CONTAINERS)('$name', (c) => {
    const [first, second] = c.targets;
    const w = c.written;
    const WRITES: Array<[string, (m: LikeC4Mutator) => unknown, string[], { edited?: string; inserted?: string; add?: true }]> = [
      ['add at the end', (m) => c.add(m, w), [first, second, w], { inserted: w, add: true }],
      ['add before the first target', (m) => c.add(m, w, { index: 0, text: first }), [w, first, second], { inserted: w, add: true }],
      ['replace the second target', (m) => c.update(m, 1, w), [first, w], { edited: second, inserted: w }],
      ['remove the first target', (m) => c.remove(m, 0), [second], { edited: first }],
    ];

    it.each(WRITES)('%s', async (_, write, targets, changed) => {
      const before = files(c, `${first}, ${second}`);
      const expected = files(c, targets.join(', '));
      const m = LikeC4Mutator.fromFiles(before);
      expect(write(m)).toEqual({ changedFiles: ['m.c4'] });
      expect(m.serialize()).toEqual(expected);
      expect(c.read(m)).toEqual(targets);
      const listLine = (text: string): string => `m.c4:${lineOf(text, c.line)}`;
      await expectValidViewWrite(m, before, {
        editedBefore: (r) => r.text === changed.edited && r.at === listLine(before['m.c4']!),
        insertedAfter: (r) => r.text === changed.inserted && r.at === listLine(expected['m.c4']!),
      });
      const [written, handWritten, original] = await Promise.all([computedViews(m.serialize()), computedViews(expected), computedViews(before)]);
      const id = typeof c.consumer === 'string' ? c.consumer : c.consumer(handWritten);
      expect(written[id], `the computed view ${id}`).toBeDefined();
      expect(written[id]).toEqual(handWritten[id]);
      if (!changed.add || c.addShows !== false) expect(written[id]).not.toEqual(original[id]);
    });
  });

  it('an add before the first target writes no doubled comma', () => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': `${TSPEC}views {\n  view v {\n    include *\n    style cloud.api, cloud.db { }\n  }\n}\n` });
    m.addViewRuleTarget('v', { index: 1 }, 'cloud.web', { before: { index: 0 } });
    expect(m.serialize()['m.c4']).toBe(`${TSPEC}views {\n  view v {\n    include *\n    style cloud.web, cloud.api, cloud.db { }\n  }\n}\n`);
  });
});

// ----- row 33 ---------------------------------------------------------------

describe('row 33: the list and the target an address selects, and its rejections', () => {
  const SOURCE = `${TSPEC}global {
  style gs cloud.api {
    color red
  }
  style twice cloud {
    color red
  }
  style twice cloud.db {
    color red
  }
  styleGroup sg {
    style cloud {
      color amber
    }
    style cloud.api, cloud.db {
      color red
    }
  }
}
views {
  global style gs
  style cloud.api, cloud.db {
    color green
  }
  view v {
    include *
    style cloud.api,, cloud.db {
      color blue
    }
    style cloud.web {
      color red
    }
  }
}
`;
  const FILES: Files = { 'm.c4': SOURCE };
  const BLOCK = { file: 'm.c4', index: 0 };
  const mutator = (): LikeC4Mutator => LikeC4Mutator.fromFiles(FILES);
  const edited = (old: string, now: string): string => {
    expect(SOURCE.split(old).length, `'${old}' occurs once`).toBe(2);
    return SOURCE.replace(old, now);
  };

  it('two styles of one style group are told apart by at.index; a non-first style takes no before', () => {
    const m = mutator();
    m.addGlobalTarget('styleGroup', 'sg', { index: 1 }, 'cloud.web');
    expect(m.serialize()['m.c4']).toBe(edited('    style cloud.api, cloud.db {\n      color red', '    style cloud.api, cloud.db, cloud.web {\n      color red'));
    const n = mutator();
    n.addGlobalTarget('styleGroup', 'sg', { index: 0, text: 'style cloud {\n      color amber\n    }' }, 'cloud.web');
    expect(n.serialize()['m.c4']).toBe(edited('    style cloud {\n      color amber', '    style cloud, cloud.web {\n      color amber'));
  });

  it('a views block counts its global style reference in style.index', () => {
    const m = mutator();
    m.addViewsBlockStyleTarget(BLOCK, { index: 1 }, 'cloud.web');
    expect(m.serialize()['m.c4']).toBe(edited('  style cloud.api, cloud.db {\n    color green', '  style cloud.api, cloud.db, cloud.web {\n    color green'));
    const n = mutator();
    expectRejected(n, 'style', () => n.addViewsBlockStyleTarget(BLOCK, { index: 0 }, 'cloud.web'));
    expectRejected(n, 'address', () => n.updateViewsBlockStyleTarget(BLOCK, { index: 0, target: { index: 0 } }, 'cloud.web'));
    expectRejected(n, 'address', () => n.removeViewsBlockStyleTarget(BLOCK, { index: 0, target: { index: 0 } }));
  });

  it('a global style takes at {}', () => {
    const m = mutator();
    m.addGlobalTarget('style', 'gs', {}, 'cloud.web');
    expect(m.serialize()['m.c4']).toBe(edited('  style gs cloud.api {', '  style gs cloud.api, cloud.web {'));
  });

  const REJECTIONS: Array<[string, (m: LikeC4Mutator) => unknown, string]> = [
    ['at with an index for a global style', (m) => m.addGlobalTarget('style', 'gs', { index: 0 }, 'cloud.web'), 'at'],
    ['at {} for a style group', (m) => m.addGlobalTarget('styleGroup', 'sg', {}, 'cloud.web'), 'at.index'],
    ['at.index out of the range of the group', (m) => m.addGlobalTarget('styleGroup', 'sg', { index: 2 }, 'cloud.web'), 'at.index'],
    ['a name defined twice', (m) => m.addGlobalTarget('style', 'twice', {}, 'cloud.web'), 'name'],
    ['a rule other than style or rank, add', (m) => m.addViewRuleTarget('v', { index: 0 }, 'cloud.web'), 'rule'],
    ['a rule other than style or rank, update', (m) => m.updateViewRuleTarget('v', { index: 0, target: { index: 0 } }, 'cloud.web'), 'address'],
    ['a block index out of range of an editable file', (m) => m.addViewsBlockStyleTarget({ file: 'm.c4', index: 1 }, { index: 1 }, 'cloud.web'), 'block.index'],
    ['an unknown block file', (m) => m.addViewsBlockStyleTarget({ file: 'nope.c4', index: 0 }, { index: 1 }, 'cloud.web'), 'block.file'],
    ['a target index equal to the count of written targets (empty positions take none)', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 2 } }), 'address.target.index'],
    ['a before index out of range', (m) => m.addViewRuleTarget('v', { index: 1 }, 'cloud.web', { before: { index: 2 } }), 'before.index'],
    ['a stale rule text', (m) => m.addViewRuleTarget('v', { index: 1, text: 'style cloud.web' }, 'cloud.web'), 'rule.text'],
    ['a stale address text', (m) => m.updateViewRuleTarget('v', { index: 1, text: 'style cloud.web', target: { index: 0 } }, 'cloud.web'), 'address.text'],
    ['a stale style text', (m) => m.addViewsBlockStyleTarget(BLOCK, { index: 1, text: 'style cloud' }, 'cloud.web'), 'style.text'],
    ['a stale at text', (m) => m.addGlobalTarget('styleGroup', 'sg', { index: 1, text: 'style cloud' }, 'cloud.web'), 'at.text'],
    ['a stale target text', (m) => m.updateGlobalTarget('styleGroup', 'sg', { index: 1, target: { index: 0, text: 'cloud.db' } }, 'cloud.web'), 'address.target.text'],
    ['a stale before text', (m) => m.addViewsBlockStyleTarget(BLOCK, { index: 1 }, 'cloud.web', { before: { index: 1, text: 'cloud.api' } }), 'before.text'],
    ['removing the only target of a view rule', (m) => m.removeViewRuleTarget('v', { index: 2, target: { index: 0 } }), 'address.target'],
    ['removing the only target of a global style', (m) => m.removeGlobalTarget('style', 'gs', { target: { index: 0 } }), 'address.target'],
    ['removing the only target of a style of a group', (m) => m.removeGlobalTarget('styleGroup', 'sg', { index: 0, target: { index: 0 } }), 'address.target'],
    // The input form is checked on its own field before any container is selected.
    ['a block address that is no object', (m) => m.addViewsBlockStyleTarget(5 as never, { index: 1 }, 'cloud.web'), 'block'],
    ['a block file that is no string, with a bad index', (m) => m.addViewsBlockStyleTarget({ file: 1, index: -1 } as never, { index: 1 }, 'cloud.web'), 'block.file'],
    ['an at of a style group that is no object', (m) => m.addGlobalTarget('styleGroup', 'sg', 5 as never, 'cloud.web'), 'at'],
    ['an at text that is no string, for an unknown name', (m) => m.addGlobalTarget('styleGroup', 'nope', { index: 0, text: 1 } as never, 'cloud.web'), 'at.text'],
    ['an unknown key of a style group address', (m) => m.removeGlobalTarget('styleGroup', 'sg', { index: 1, target: { index: 0 }, foo: 1 } as never), 'address.foo'],
    ['a name that is no string, with a bad at', (m) => m.addGlobalTarget('style', 1 as never, { index: 0 } as never, 'cloud.web'), 'name'],
    ['a target that is no string, in an unknown view', (m) => m.addViewRuleTarget('nope', { index: 1 }, 1 as never), 'target'],
  ];

  it.each(REJECTIONS)('%s → %s', (_, write, field) => {
    const m = mutator();
    expectRejected(m, field, () => write(m));
  });
});

// ----- row 34 ---------------------------------------------------------------

describe('row 34: the list edit rules on targets', SLOW, () => {
  const LETTERS = `specification {
  element service
}
model {
  a = service
  b = service
  c = service
  x = service
}
`;
  /** A view whose style rule holds `targets` (written as given, with the rule head) */
  const view = (style: string): Files => ({ 'm.c4': `${LETTERS}views {\n  view v {\n    include *\n${style} {\n      color red\n    }\n  }\n}\n` });

  const CASES: Array<[string, string, (m: LikeC4Mutator) => unknown, string]> = [
    ['without c an empty position stays', '    style a,, b, c', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 2, text: 'c' } }), '    style a,, b'],
    ['c replaced by x keeps every comma', '    style a,, b, c', (m) => m.updateViewRuleTarget('v', { index: 1, target: { index: 2 } }, 'x'), '    style a,, b, x'],
    ['without b the empty position stays', '    style a,, b, c', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 1, text: 'b' } }), '    style a,, c'],
    ['a block comment of the next target stays with it', '    style a, b, /* to c */ c', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 1 } }), '    style a, /* to c */ c'],
    ['a line comment of the next target stays with it', '    style a,\n      b,\n      // to c\n      c', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 1 } }), '    style a,\n      // to c\n      c'],
    ['the comment of the removed target goes with it', '    style a, /* to b */ b, c', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 1 } }), '    style a, c'],
    ['without the first target the boundary empty position goes', '    style a,, b', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 0 } }), '    style b'],
    ['without the last target the boundary empty position goes', '    style a,, b', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 1 } }), '    style a'],
    ['without the last target an authored trailing comma stays', '    style a, b,', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 1 } }), '    style a,'],
    ['a trailing comma after a line comment stays a token', '    style a // to a\n      ,, b,', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 1 } }), '    style a // to a\n      ,'],
    ['an add after a line comment stays a token', '    style a // to a\n      ,', (m) => m.addViewRuleTarget('v', { index: 1 }, 'c'), '    style a // to a\n      , c,'],
    // A comment after the first comma that follows a target belongs to the next target, past an empty position too.
    ['without the first target the comment of the next one past an empty position stays', '    style a, /* to b */ , b', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 0 } }), '    style /* to b */ b'],
    ['without the first target the line comment of the next one past an empty position stays', '    style a,\n      // to b\n      ,\n      b', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 0 } }), '    style // to b\n      b'],
    ['without a middle target its comment past an empty position goes and the empty position stays', '    style a, /* to b */ , b, c', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 1, text: 'b' } }), '    style a, , c'],
    ['an add before a target goes before its comment past an empty position', '    style a, /* to b */ , b', (m) => m.addViewRuleTarget('v', { index: 1 }, 'x', { before: { index: 1, text: 'b' } }), '    style a, x, /* to b */ , b'],
    ['without the first target every comment of the next one stays, and only those', '    style a, /* b1 */ /* b2 */b, /* to c */ c', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 0 } }), '    style /* b1 */ /* b2 */b, /* to c */ c'],
    // A comment between an item and the comma after it belongs to that item.
    ['without the last target the comment of the previous one before its comma stays', '    style a/* x */, /* to b */ b', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 1 } }), '    style a/* x */'],
    ['without the last target a block comment of the previous one keeps no space after it', '    style a /* x */ , b', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 1 } }), '    style a /* x */'],
  ];

  it.each(CASES)('%s', async (_, style, write, written) => {
    const m = LikeC4Mutator.fromFiles(view(style));
    expect(write(m)).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual(view(written));
    const rule = m.getView('v')!.rules[1]!;
    expect(rule.style).toEqual({ color: 'red' });
    await expectValidLikeC4(m.serialize());
  });

  /** A view whose rank rule is `rank` */
  const ranked = (rank: string): Files => ({ 'm.c4': `${LETTERS}views {\n  view v {\n    include *\n    ${rank}\n  }\n}\n` });

  // A written target that ends in a line comment keeps the line break that ends it: the separator and the next target stay tokens.
  it.each([
    ['an add before the first target by a text that ends in a line comment', 'rank source { a }', (m: LikeC4Mutator) => m.addViewRuleTarget('v', { index: 1 }, 'b // note\n', { before: { index: 0 } }), 'rank source { b // note\n, a }', ['b', 'a']],
    ['a replace of the first target by a text that ends in a line comment', 'rank source { a, c }', (m: LikeC4Mutator) => m.updateViewRuleTarget('v', { index: 1, target: { index: 0 } }, 'b // note'), 'rank source { b // note\n, c }', ['b', 'c']],
    // Only a trailing line comment takes a line break: a leading one already ends before the target.
    ['a replace of the first target by a text whose line comment is not at its end', 'rank source { a, c }', (m: LikeC4Mutator) => m.updateViewRuleTarget('v', { index: 1, target: { index: 0 } }, '// note\nb'), 'rank source { // note\nb, c }', ['b', 'c']],
  ] as const)('%s', async (_, rank, write, written, targets) => {
    const m = LikeC4Mutator.fromFiles(ranked(rank));
    expect(write(m)).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual(ranked(written));
    expect(m.getView('v')!.rules[1]!.targets!.map((t) => t.text)).toEqual(targets);
    await expectValidLikeC4(m.serialize());
  });
});

// ----- row 35 ---------------------------------------------------------------

describe('row 35: the written target is checked as one target at its place', () => {
  const SOURCE = `${TSPEC}global {
  style gs cloud.api {
    color red
  }
}
views {
  style cloud.api {
    color green
  }
  view v of cloud {
    include *
    style cloud.api {
      color red
    }
  }
  deployment view dep {
    include *
    style spare {
      color red
    }
  }
}
`;
  const FILES: Files = { 'm.c4': SOURCE };
  const inView = (m: LikeC4Mutator, target: string): unknown => m.addViewRuleTarget('v', { index: 1 }, target);
  const inDeployment = (m: LikeC4Mutator, target: string): unknown => m.addViewRuleTarget('dep', { index: 1 }, target);
  const inBlock = (m: LikeC4Mutator, target: string): unknown => m.addViewsBlockStyleTarget({ file: 'm.c4', index: 0 }, { index: 0 }, target);
  const inGlobal = (m: LikeC4Mutator, target: string): unknown => m.addGlobalTarget('style', 'gs', {}, target);

  it.each([
    ['a list of two', inView, 'cloud.db, cloud.web'],
    ['an empty text', inView, ''],
    ['a text that is no target', inView, '{'],
    ['a where', inView, 'cloud.db where tag is #hot'],
    ['a with', inView, 'cloud.db with { color red }'],
    ['a relation', inView, 'cloud.api -> cloud.db'],
    ['an unresolved reference', inView, 'nope'],
    ['an undeclared kind', inView, 'element.kind = nope'],
    ['an undeclared tag', inView, 'element.tag = #nope'],
    ['a new element.kind in a deployment view', inDeployment, 'element.kind = service'],
    ['a new element.tag in a deployment view', inDeployment, 'element.tag = #hot'],
    ['a deployment node in the global scope', inGlobal, 'host'],
    ['an unresolved reference in a views block', inBlock, 'nope'],
    ['a deployment node in a views block, whose styles LikeC4 does not apply to deployment views', inBlock, 'host'],
    ['an update to a list of two', (m: LikeC4Mutator, t: string) => m.updateViewRuleTarget('v', { index: 1, target: { index: 0 } }, t), 'cloud.db, cloud.web'],
  ] as const)('%s is rejected on target', (_, write, target) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expectRejected(m, 'target', () => write(m, target));
  });

  it.each([
    ['a node', 'host'],
    ['an instance', 'host.i1'],
    ['an element through an instance', 'host.i1.api'],
    ['a model element', 'cloud.api'],
  ])('a deployment view takes %s', async (_, target) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expect(inDeployment(m, target)).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()['m.c4']).toBe(SOURCE.replace('    style spare {', `    style spare, ${target} {`));
    await expectValidLikeC4(m.serialize());
  });

  it('a views block and a global style take an element of the model', async () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    inBlock(m, 'cloud.web');
    inGlobal(m, 'cloud.db');
    expect(m.serialize()['m.c4']).toBe(SOURCE.replace('  style cloud.api {\n    color green', '  style cloud.api, cloud.web {\n    color green').replace('  style gs cloud.api {', '  style gs cloud.api, cloud.db {'));
    await expectValidLikeC4(m.serialize());
  });
});

// ----- row 36 ---------------------------------------------------------------

describe('row 36: rank same on the final list', () => {
  const RANKS = `specification {
  element system
  element service
  tag t
}
model {
  a = system {
    x = service
    y = service
    w = service
  }
  b = system {
    z = service
  }
  cloud = system {
    api = service
    db = service
  }
}
`;
  const view = (rank: string, of = ''): Files => ({ 'm.c4': `${RANKS}views {\n  view v${of} {\n    include *\n    ${rank}\n  }\n}\n` });
  const at = (index: number, text?: string) => ({ index: 1, target: { index, ...(text !== undefined && { text }) } });

  it.each([
    ['an add of another parent', 'rank same { a.x, a.y }', (m: LikeC4Mutator) => m.addViewRuleTarget('v', { index: 1 }, 'b.z'), 'target'],
    ['an update to another parent', 'rank same { a.x, a.y }', (m: LikeC4Mutator) => m.updateViewRuleTarget('v', at(1), 'b.z'), 'address.target'],
    ['a remove that leaves an authored violation', 'rank same { a.x, a.y, b.z }', (m: LikeC4Mutator) => m.removeViewRuleTarget('v', at(0, 'a.x')), 'address.target'],
    ['an incompatible add with empty positions', 'rank same { a.x,, a.y, }', (m: LikeC4Mutator) => m.addViewRuleTarget('v', { index: 1 }, 'b.z'), 'target'],
  ] as const)('%s is rejected', (_, rank, write, field) => {
    const m = LikeC4Mutator.fromFiles(view(rank));
    expectRejected(m, field, () => write(m));
  });

  it.each([
    ['an add of the same parent', 'rank same { a.x, a.y }', (m: LikeC4Mutator) => m.addViewRuleTarget('v', { index: 1 }, 'a.w'), 'rank same { a.x, a.y, a.w }'],
    ['an update to the same parent', 'rank same { a.x, a.y }', (m: LikeC4Mutator) => m.updateViewRuleTarget('v', at(1), 'a.w'), 'rank same { a.x, a.w }'],
    ['a remove that ends an authored violation', 'rank same { a.x, a.y, b.z }', (m: LikeC4Mutator) => m.removeViewRuleTarget('v', at(2, 'b.z')), 'rank same { a.x, a.y }'],
    ['a compatible add with empty positions', 'rank same { a.x,, a.y, }', (m: LikeC4Mutator) => m.addViewRuleTarget('v', { index: 1 }, 'a.w'), 'rank same { a.x,, a.y, a.w, }'],
    ['a rank without a value', 'rank { a.x }', (m: LikeC4Mutator) => m.addViewRuleTarget('v', { index: 1 }, 'b.z'), 'rank { a.x, b.z }'],
    ['a rank min', 'rank min { a.x }', (m: LikeC4Mutator) => m.addViewRuleTarget('v', { index: 1 }, 'b.z'), 'rank min { a.x, b.z }'],
    // Only element-reference targets have a parent: LikeC4 compares the FqnRef targets alone.
    ['an add of the same parent beside a wildcard, element.kind and element.tag', 'rank same { *, element.kind = service, element.tag = #t, a.x }', (m: LikeC4Mutator) => m.addViewRuleTarget('v', { index: 1 }, 'a.y'), 'rank same { *, element.kind = service, element.tag = #t, a.x, a.y }'],
    // The final list holds the new target at the replaced one's place.
    ['an update that ends an authored violation', 'rank same { a.x, a.y, b.z }', (m: LikeC4Mutator) => m.updateViewRuleTarget('v', at(2, 'b.z'), 'a.w'), 'rank same { a.x, a.y, a.w }'],
  ] as const)('%s is accepted', async (_, rank, write, written) => {
    const m = LikeC4Mutator.fromFiles(view(rank));
    expect(write(m)).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual(view(written));
    const read = m.getView('v')!.rules[1]!.targets!.map((t) => t.text);
    expect(read).toEqual(written.slice(written.indexOf('{') + 1, written.lastIndexOf('}')).split(',').map((t) => t.trim()).filter((t) => t !== ''));
    expect((await computedViews(m.serialize())).v).toEqual((await computedViews(view(written))).v);
  });

  it('compares written parent chains, not FQNs', () => {
    const rejected = LikeC4Mutator.fromFiles(view('rank same { cloud.db }', ' of cloud'));
    expectRejected(rejected, 'target', () => rejected.addViewRuleTarget('v', { index: 1 }, 'api'));
    const accepted = LikeC4Mutator.fromFiles(view('rank same { cloud.db }', ' of cloud'));
    accepted.addViewRuleTarget('v', { index: 1 }, 'cloud.api');
    expect(accepted.serialize()).toEqual(view('rank same { cloud.db, cloud.api }', ' of cloud'));
  });
});

// ----- row 37 ---------------------------------------------------------------

describe('row 37: target writes keep the bytes outside the changed part', SLOW, () => {
  const BODY = `${TSPEC}views {\n  view v of cloud {\n    include *\n    style cloud.api, cloud.db {\n      color red\n      notation 'Line one\n        line two'\n    }\n    group 'Group\n      title' {\n      include cloud.web\n    }\n  }\n}\n`;

  it.each([
    ['the same text', 'cloud.db'],
    ['the same text with spaces around', '  cloud.db '],
  ])('a target replaced by %s changes nothing', (_, target) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': BODY });
    expect(m.updateViewRuleTarget('v', { index: 1, target: { index: 1 } }, target)).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual({ 'm.c4': BODY });
  });

  it('a target replaced by its text with LF line breaks in a CRLF file changes nothing and is not re-checked', () => {
    // The authored target names an undeclared kind, which a new target may not: only an unchanged write leaves it.
    const source = `${TSPEC}views {\n  view v of cloud {\n    include *\n    style cloud.api, element.kind =\n      missing {\n      color red\n    }\n  }\n}\n`.replaceAll('\n', '\r\n');
    const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
    expect(m.updateViewRuleTarget('v', { index: 1, target: { index: 1 } }, 'element.kind =\n      missing')).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual({ 'm.c4': source });
  });

  const WRITES: Array<[string, (m: LikeC4Mutator) => unknown, string]> = [
    ['an add', (m) => m.addViewRuleTarget('v', { index: 1 }, 'cloud.web'), 'cloud.api, cloud.db, cloud.web'],
    ['a replace', (m) => m.updateViewRuleTarget('v', { index: 1, target: { index: 0 } }, 'cloud.web'), 'cloud.web, cloud.db'],
    ['a remove', (m) => m.removeViewRuleTarget('v', { index: 1, target: { index: 0 } }), 'cloud.db'],
  ];

  it.each(WRITES)('%s keeps the multiline notation and the group title', async (_, write, targets) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': BODY });
    write(m);
    expect(m.serialize()).toEqual({ 'm.c4': BODY.replace('style cloud.api, cloud.db {', `style ${targets} {`) });
    await expectValidLikeC4(m.serialize());
  });

  it.each(WRITES)('%s in a CRLF file with a BOM keeps every other byte', (_, write, targets) => {
    const source = `﻿${BODY.replaceAll('\n', '\r\n')}`;
    const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
    expect(write(m)).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual({ 'm.c4': source.replace('style cloud.api, cloud.db {', `style ${targets} {`) });
  });
});
