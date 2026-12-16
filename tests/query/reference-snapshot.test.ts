/**
 * Reference snapshots (`takeReferenceSnapshot` / `compareReferenceSnapshots`)
 * on hand-written pre- and post-write texts: extend scopes, strict-path
 * targets, survivors under an explicit removal set, change detection and
 * the internal errors; the view references, always covered since the
 * snapshot is built on the reference catalogue (lc4m-15.30, US-4); the
 * frames of global definitions and the keys of references to them
 * (lc4m-15.32.1 row 13).
 *
 * Expected targets are LikeC4 1.60.0's own observations of the same
 * sources: the targets its linker bound (`linkedReferences`), the endpoints
 * of `$data.relations` / `$data.deployments.relations`, and its
 * diagnostics.
 */
import { describe, expect, it } from 'vitest';
import { C4Parser } from '../../src/parser/parser.js';
import { DeploymentIndex } from '../../src/query/deployment-index.js';
import { buildReferenceCatalogue } from '../../src/query/reference-catalogue.js';
import {
  changedContributionReference,
  changedContributionReferences,
  changedRequiredReference,
  compareReferenceSnapshots,
  pairReferenceSnapshots,
  sameReferenceLocation,
  takeReferenceSnapshot,
  type CarryReferenceLocation,
  type ReferenceRecord,
  type ReferenceSnapshot,
} from '../../src/query/reference-snapshot.js';
import { ViewIndex } from '../../src/query/view-index.js';
import { WorkspaceIndex } from '../../src/query/workspace-index.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import {
  buildLikeC4Model,
  expectValidLikeC4,
  linkedCatalogueReferences,
  linkedReferences,
  linkedViewReferences,
  type LinkedTarget,
  type LinkedViewReference,
  type LinkedViewTarget,
} from '../helpers/likec4-model.js';

const SPEC = `specification {
  element service
  deploymentNode vm
}
`;

type Documents = Array<{ file: string; ast: ReturnType<C4Parser['parse']>['ast'] }>;

/** Every file parsed standalone; the parse must be clean. */
function parse(files: Record<string, string>): Documents {
  return Object.entries(files).map(([file, source]) => {
    const doc = new C4Parser().parse(source);
    expect(doc.errors, file).toEqual([]);
    return { file, ast: doc.ast };
  });
}

function generation(documents: Documents, removed?: ReadonlySet<object>) {
  const deployments = new DeploymentIndex(documents);
  const catalogue = buildReferenceCatalogue(new WorkspaceIndex(documents), deployments, new ViewIndex(documents));
  return { catalogue, snapshot: takeReferenceSnapshot(catalogue, deployments, removed) };
}

function snapshot(documents: Documents, removed?: ReadonlySet<object>): ReferenceSnapshot {
  return generation(documents, removed).snapshot;
}

/** The records of one role and text, in source order; at least one must exist. */
function recordsOf(snap: ReferenceSnapshot, role: string, text?: string): ReferenceRecord[] {
  const found = snap.records.filter((r) => r.role === role && (text === undefined || r.text === text));
  expect(found.length, `${role} ${text ?? ''}`).toBeGreaterThan(0);
  return found;
}

/** The target key of a LikeC4 linked target, in the snapshot's form. */
function keyOf(target: LinkedTarget | null): string | undefined {
  if (target === null) return undefined;
  if ('model' in target) return `element:${target.model}`;
  return 'element' in target ? `deployment:${target.deployment}/element:${target.element}` : `deployment:${target.deployment}`;
}

/** The nth top-level item of `$type` in the first block of `blocks` of the first document. */
function topLevel(documents: Documents, blocks: 'models' | 'deployments', type: string, nth: number): object {
  const items = ((documents[0]!.ast[blocks] as Array<{ elements: Array<{ $type: string }> }>)[0]!.elements).filter(
    (e) => e.$type === type,
  );
  expect(items.length).toBeGreaterThan(nth);
  return items[nth]!;
}

/**
 * `run` throws a plain `Error` — the internal error, which has no code or
 * subtype of its own (not an `InvalidWriteError`, not a change report).
 */
function expectInternalError(run: () => unknown): void {
  let error: unknown;
  try {
    run();
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).constructor).toBe(Error);
}

describe('distinct extend scopes (row 28)', () => {
  const blocks = (first: 'a' | 'b', second: 'a' | 'b', firstNode: 'p' | 'q', secondNode: 'p' | 'q'): string => `${SPEC}model {
  a = service {
    x = service
  }
  b = service {
    x = service
  }
  c = service
  extend ${first} {
    c -> x 'L${first}'
  }
  extend ${second} {
    c -> x 'L${second}'
  }
}
deployment {
  vm p {
    vm x
  }
  vm q {
    vm x
  }
  vm r
  extend ${firstNode} {
    r -> x 'D${firstNode}'
  }
  extend ${secondNode} {
    r -> x 'D${secondNode}'
  }
}
`;
  const PRE = { 'm.c4': blocks('a', 'b', 'p', 'q') };

  it('gives equal texts in distinct extend scopes distinct keys and their own targets', async () => {
    await expectValidLikeC4(PRE);
    const { relations, deployments } = await buildLikeC4Model(PRE);
    const logical = (title: string) => relations.find((r) => r.title === title)!.target.model;
    const deployed = (title: string) => deployments.relations.find((r) => r.title === title)!.target.deployment;
    // OP: LikeC4 links the same text `x` to a different target in each scope.
    expect([logical('La'), logical('Lb')]).toEqual(['a.x', 'b.x']);
    expect([deployed('Dp'), deployed('Dq')]).toEqual(['p.x', 'q.x']);

    const snap = snapshot(parse(PRE));
    const logicalTargets = recordsOf(snap, 'relationship target', 'x');
    const deploymentTargets = recordsOf(snap, 'deployment relationship target', 'x');
    expect(logicalTargets.map((r) => r.target?.key)).toEqual([`element:${logical('La')}`, `element:${logical('Lb')}`]);
    expect(deploymentTargets.map((r) => r.target?.key)).toEqual([`deployment:${deployed('Dp')}`, `deployment:${deployed('Dq')}`]);
    expect(new Set(logicalTargets.map((r) => r.key)).size).toBe(2);
    expect(new Set(deploymentTargets.map((r) => r.key)).size).toBe(2);
  });

  it('pairs each reference with the one of its own scope when the blocks change places', () => {
    const post = { 'm.c4': blocks('b', 'a', 'q', 'p') };
    // Keys built without the extend frames would pair `x` of `extend a`
    // with `x` of `extend b` and report a change.
    expect(compareReferenceSnapshots(snapshot(parse(PRE)), snapshot(parse(post)), new Map())).toEqual([]);
  });
});

describe('strict-path targets (row 29)', () => {
  const FILES = {
    'm.c4': `${SPEC}model {
  a = service {
    x = service
  }
}
deployment {
  vm p {
    vm x
    instanceOf a
  }
}
`,
    'n.c4': `model {
  extend a {
    #t
  }
  extend a.x {
    #t
  }
  extend x {
    #t
  }
}
deployment {
  extend p {
  }
  extend p.x {
  }
  extend x {
  }
  extend p.a {
  }
}
`,
  };
  const WITH_TAG = { ...FILES, 'm.c4': FILES['m.c4'].replace('  deploymentNode vm\n', '  deploymentNode vm\n  tag t\n') };

  it('observes `extend <node>` targets with the targets LikeC4 links', async () => {
    const linked = (await linkedReferences(WITH_TAG)).filter((r) => r.role === 'extend');
    // OP: root and nested paths resolve; a non-root name and an instance do not.
    expect(linked.map((r) => r.target)).toEqual([{ deployment: 'p' }, { deployment: 'p.x' }, null, null]);

    const records = recordsOf(snapshot(parse(WITH_TAG)), 'deployment extend target');
    expect(records.map((r) => r.text)).toEqual(linked.map((r) => r.text));
    expect(records.map((r) => r.target?.key)).toEqual(linked.map((r) => keyOf(r.target)));
  });

  it('observes logical `extend X` targets as LikeC4 links them', async () => {
    const { diagnostics, elements } = await buildLikeC4Model(WITH_TAG);
    // OP: in n.c4 LikeC4 leaves unresolved the logical `extend x` (line 8, not
    // a root element) and the deployment `extend x` / `extend p.a` (lines 17,
    // 19); the strict paths `a` and `a.x` resolve.
    const unresolved = diagnostics.filter((d) => d.startsWith('n.c4:') && d.includes('Could not resolve reference'));
    expect(unresolved.map((d) => d.split(':')[1])).toEqual(['8', '17', '19']);
    expect(Object.keys(elements)).toEqual(expect.arrayContaining(['a', 'a.x']));

    const records = recordsOf(snapshot(parse(WITH_TAG)), 'extend target');
    expect(records.map((r) => [r.text, r.target?.key])).toEqual([
      ['a', 'element:a'],
      ['a.x', 'element:a.x'],
      ['x', undefined],
    ]);
  });

  it.each([
    { duplicate: 'root', after: 'vm p { vm zone { vm leaf } } vm p' },
    { duplicate: 'intermediate node', after: 'vm p { vm zone { vm leaf } vm zone }' },
  ])('refuses a physical deployment binding with a duplicate $duplicate', ({ after }) => {
    const site = 'deployment { extend p.zone.leaf {} }';
    const documents = (nodes: string) => parse({ 'nodes.c4': `${SPEC}deployment { ${nodes} }`, 'site.c4': site });
    const original = generation(documents('vm p { vm zone { vm leaf } }'));
    const changed = generation(documents(after));
    const [oldSite] = recordsOf(original.snapshot, 'deployment extend target', 'p.zone.leaf');
    const [newSite] = recordsOf(changed.snapshot, 'deployment extend target', 'p.zone.leaf');
    expect(oldSite!.target?.key).toBe('deployment:p.zone.leaf');
    expect(newSite!.target?.key).toBe(oldSite!.target?.key);
    expect(original.catalogue.physicalBinding(oldSite!.entry)).toHaveLength(3);
    expect(changed.catalogue.physicalBinding(newSite!.entry)).toBeUndefined();
    const required = (entry: ReferenceRecord['entry']) => entry === oldSite!.entry;
    expect(changedRequiredReference(original, original, location => location, required)).toBeUndefined();
    expect(changedRequiredReference(original, changed, location => location, required)).toBe(oldSite);
  });
});

describe('multiplicity under removal (row 30)', () => {
  const PRE = `${SPEC}model {
  a = service {
    x = service
  }
  c = service
  extend a {
    c -> x 'first'
  }
  extend a {
    c -> x 'second'
  }
}
deployment {
  vm p {
    vm x
  }
  vm r
  extend p {
    r -> x 'first'
  }
  extend p {
    r -> x 'second'
  }
}
`;
  const POST = PRE.replace("  extend a {\n    c -> x 'first'\n  }\n", '').replace("  extend p {\n    r -> x 'first'\n  }\n", '');

  it('matches the survivors of the second blocks once the first ones are marked removed', async () => {
    await expectValidLikeC4({ 'm.c4': PRE });
    await expectValidLikeC4({ 'm.c4': POST });
    const pre = parse({ 'm.c4': PRE });
    const removed = new Set([topLevel(pre, 'models', 'ExtendElement', 0), topLevel(pre, 'deployments', 'ExtendDeployment', 0)]);
    const before = snapshot(pre, removed);
    const after = snapshot(parse({ 'm.c4': POST }));

    // The survivors: each second block's target and body references.
    expect(recordsOf(before, 'extend target', 'a')).toHaveLength(1);
    expect(recordsOf(before, 'deployment extend target', 'p')).toHaveLength(1);
    expect(recordsOf(before, 'relationship target', 'x')).toHaveLength(1);
    expect(recordsOf(before, 'deployment relationship target', 'x')).toHaveLength(1);
    expect(before.records.map((r) => r.key).sort()).toEqual(after.records.map((r) => r.key).sort());
    expect(compareReferenceSnapshots(before, after, new Map())).toEqual([]);
  });
});

describe('change detection and internal errors (row 31)', () => {
  const MODEL = `${SPEC}model {
  app = service {
    inner = service {
      x = service
    }
    y = service
  }
}
`;
  const PRE = `${MODEL}deployment {
  vm p {
    instanceOf app.x
  }
}
`;

  it('reports a survivor that a new element re-targets', async () => {
    const inserted = '    x = service\n';
    const post = PRE.replace('    y = service\n', `    y = service\n${inserted}`);
    const target = async (files: Record<string, string>) =>
      (await linkedReferences(files)).find((r) => r.role === 'instanceOf')!.target;
    // OP: LikeC4 links `app.x` to the unique descendant, then to the new direct child.
    expect(await target({ 'm.c4': PRE })).toEqual({ model: 'app.inner.x' });
    expect(await target({ 'm.c4': post })).toEqual({ model: 'app.x' });

    const offset = post.indexOf(inserted);
    const changes = compareReferenceSnapshots(
      snapshot(parse({ 'm.c4': PRE })),
      snapshot(parse({ 'm.c4': post })),
      new Map([['m.c4', [{ offset, end: offset + inserted.length }]]]),
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ file: 'm.c4', role: 'instanceOf target', text: 'app.x' });
    expect(changes[0]!.before?.key).toBe(keyOf({ model: 'app.inner.x' }));
    expect(changes[0]!.after?.key).toBe(keyOf({ model: 'app.x' }));
  });

  it('refuses a required site whose logical key changes even when the same name token was carried', async () => {
    const site = 'deployment { vm p { instanceOf app.x } }';
    const moved = MODEL.replace('      x = service\n', '').replace('    y = service\n', '    x = service\n    y = service\n');
    const beforeFiles = { 'nodes.c4': MODEL, 'site.c4': site };
    const afterFiles = { 'nodes.c4': moved, 'site.c4': site };
    const target = async (files: Record<string, string>) =>
      (await linkedReferences(files)).find((record) => record.role === 'instanceOf')?.target;
    expect(await target(beforeFiles)).toEqual({ model: 'app.inner.x' });
    expect(await target(afterFiles)).toEqual({ model: 'app.x' });

    const before = generation(parse(beforeFiles));
    const after = generation(parse(afterFiles));
    const [oldSite] = recordsOf(before.snapshot, 'instanceOf target', 'app.x');
    const [newSite] = recordsOf(after.snapshot, 'instanceOf target', 'app.x');
    const oldOffset = MODEL.indexOf('x = service');
    const newOffset = moved.indexOf('x = service');
    expect(before.catalogue.physicalBinding(oldSite!.entry)).toEqual([
      expect.objectContaining({ file: 'nodes.c4', range: expect.objectContaining({ offset: oldOffset, end: oldOffset + 1 }) }),
    ]);
    expect(after.catalogue.physicalBinding(newSite!.entry)).toEqual([
      expect.objectContaining({ file: 'nodes.c4', range: expect.objectContaining({ offset: newOffset, end: newOffset + 1 }) }),
    ]);
    const carry: CarryReferenceLocation = (location) => location.file === 'nodes.c4' && location.range.offset === oldOffset
      ? { ...location, range: { ...location.range, offset: newOffset, end: newOffset + 1 } }
      : location;
    const required = (entry: ReferenceRecord['entry']) => entry === oldSite!.entry;
    expect(changedRequiredReference(before, after, carry, required)).toBe(oldSite);

    const compareWith = (carryDeclaration: CarryReferenceLocation) => changedRequiredReference(before, after, carry, required, undefined, {
      expectedTarget: () => newSite!.target!.key,
      sameAuthoredBinding: (_old, _new, initial, next) =>
        initial.length === next.length && initial.every((location, index) => sameReferenceLocation(location, next[index], carryDeclaration)),
    });
    expect(compareWith(carry)).toBeUndefined();
    expect(compareWith(location => location)).toBe(oldSite);
  });

  it('reports a path through an instance whose element a new element re-targets', async () => {
    const pre = `${MODEL}deployment {\n  vm p {\n    i = instanceOf app\n  }\n  vm q\n  q -> p.i.x 'reads'\n}\n`;
    const inserted = '    x = service\n';
    const post = pre.replace('    y = service\n', `    y = service\n${inserted}`);
    const target = async (files: Record<string, string>) =>
      (await linkedCatalogueReferences(files)).find((r) => r.text === 'p.i.x')!.target;
    // OP: LikeC4 links `p.i.x` through the instance to the unique descendant, then to the new direct child.
    await expectValidLikeC4({ 'm.c4': pre });
    expect(await target({ 'm.c4': pre })).toEqual({ deployment: 'p.i', element: 'app.inner.x' });
    expect(await target({ 'm.c4': post })).toEqual({ deployment: 'p.i', element: 'app.x' });

    const offset = post.indexOf(inserted);
    const changes = compareReferenceSnapshots(
      snapshot(parse({ 'm.c4': pre })),
      snapshot(parse({ 'm.c4': post })),
      new Map([['m.c4', [{ offset, end: offset + inserted.length }]]]),
    );
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ file: 'm.c4', text: 'p.i.x' });
    expect(changes[0]!.before?.key).toBe(keyOf({ deployment: 'p.i', element: 'app.inner.x' }));
    expect(changes[0]!.after?.key).toBe(keyOf({ deployment: 'p.i', element: 'app.x' }));

    // Through the public API the addition is rejected and nothing changes.
    const m = LikeC4Mutator.fromFiles({ 'm.c4': pre });
    expect(() => m.addElement('app', { name: 'x', kind: 'service' })).toThrow(InvalidWriteError);
    expect(m.serialize()).toEqual({ 'm.c4': pre });
  });

  const ADDED = '    instanceOf app.y\n';
  const WITH_ADDED = PRE.replace('    instanceOf app.x\n', `    instanceOf app.x\n${ADDED}`);

  it('accepts a reference found only after the write inside the inserted text', () => {
    const offset = WITH_ADDED.indexOf(ADDED);
    const changes = compareReferenceSnapshots(
      snapshot(parse({ 'm.c4': PRE })),
      snapshot(parse({ 'm.c4': WITH_ADDED })),
      new Map([['m.c4', [{ offset, end: offset + ADDED.length }]]]),
    );
    expect(changes).toEqual([]);
  });

  it('raises the internal error for a reference found only after the write outside the inserted text', () => {
    expectInternalError(() =>
      compareReferenceSnapshots(snapshot(parse({ 'm.c4': PRE })), snapshot(parse({ 'm.c4': WITH_ADDED })), new Map()),
    );
  });

  it('raises the internal error for a survivor that is gone after the write without being marked removed', () => {
    expectInternalError(() =>
      compareReferenceSnapshots(snapshot(parse({ 'm.c4': WITH_ADDED })), snapshot(parse({ 'm.c4': PRE })), new Map()),
    );
  });
});

// ---------------------------------------------------------------------------
// View references (rows 42–47 of lc4m-15.29; formerly the opt-in `views`
// option, now always covered: rows 6 and 7 of lc4m-15.30)
// ---------------------------------------------------------------------------

/** The snapshot's key of a LikeC4 linked view-reference target. */
function viewKeyOf(target: LinkedViewTarget | null): string | undefined {
  if (target !== null && 'view' in target) return `view:${target.view}`;
  return keyOf(target);
}

/** The target LikeC4 links the one reference of `role` and `text` in view `view` to. */
async function linkedTarget(
  files: Record<string, string>,
  view: string,
  role: LinkedViewReference['role'],
  text: string,
): Promise<LinkedViewTarget | null> {
  const found = (await linkedViewReferences(files)).filter((r) => r.view === view && r.role === role && r.text === text);
  expect(found, `${view} ${role} ${text}`).toHaveLength(1);
  return found[0]!.target;
}

describe('view references: equal rule texts in two views (row 43)', () => {
  const FILES = {
    'm.c4': `${SPEC}model {
  app = service {
    api = service
  }
  other = service {
    api = service
  }
}
views {
  view a of app {
    include api
  }
  view b of other {
    include api
  }
}
`,
  };

  it('keeps distinct keys, each with the target LikeC4 links', async () => {
    await expectValidLikeC4(FILES);
    const expected = [await linkedTarget(FILES, 'a', 'rule', 'api'), await linkedTarget(FILES, 'b', 'rule', 'api')];
    // OP: LikeC4 links the same text to a different element in each view's `of` scope.
    expect(expected).toEqual([{ model: 'app.api' }, { model: 'other.api' }]);

    const records = recordsOf(snapshot(parse(FILES)), 'view rule reference', 'api');
    expect(records.map((r) => r.target?.key)).toEqual(expected.map(viewKeyOf));
    expect(new Set(records.map((r) => r.key)).size).toBe(2);
  });
});

describe('view references: a removed rule (row 44)', () => {
  const PRE = `${SPEC}model {
  app = service {
    api = service
    db = service
  }
}
views {
  view v of app {
    include api
    exclude db
  }
}
`;
  const POST = PRE.replace('    exclude db\n', '');

  it('leaves the removed rule out: no change and no internal error', async () => {
    await expectValidLikeC4({ 'm.c4': PRE });
    const documents = parse({ 'm.c4': PRE });
    const view = (documents[0]!.ast.views as Array<{ views: Array<{ body: { rules: object[] } }> }>)[0]!.views[0]!;
    const rule = view.body.rules[1]!;
    const before = snapshot(documents, new Set([rule]));
    expect(recordsOf(snapshot(documents), 'view rule reference', 'db')).toHaveLength(1);
    expect(before.records.some((r) => r.role === 'view rule reference' && r.text === 'db')).toBe(false);
    expect(compareReferenceSnapshots(before, snapshot(parse({ 'm.c4': POST })), new Map())).toEqual([]);
  });
});

describe('view references: a step moved into a par block (row 45)', () => {
  const MODEL = `${SPEC}model {
  a = service
  b = service
  c = service
}
`;
  const PRE = `${MODEL}views {
  dynamic view d {
    a -> b
    b -> c 'moved'
    par {
      c -> a
    }
  }
}
`;
  const POST = `${MODEL}views {
  dynamic view d {
    a -> b
    par {
      b -> c 'moved'
      c -> a
    }
  }
}
`;

  it("matches the moved step's endpoints: no change and no internal error", async () => {
    await expectValidLikeC4({ 'm.c4': PRE });
    await expectValidLikeC4({ 'm.c4': POST });
    const steps = async (files: Record<string, string>) =>
      (await linkedViewReferences(files)).filter((r) => r.role === 'step').map((r) => [r.text, r.target]);
    // OP: LikeC4 links every endpoint to the same element before and after the move.
    expect(await steps({ 'm.c4': POST })).toEqual(await steps({ 'm.c4': PRE }));

    const before = snapshot(parse({ 'm.c4': PRE }));
    expect(recordsOf(before, 'view step endpoint')).toHaveLength(6);
    expect(compareReferenceSnapshots(before, snapshot(parse({ 'm.c4': POST })), new Map())).toEqual([]);
  });
});

describe('view references: re-targeted and lost survivors (row 46)', () => {
  const PRE = `${SPEC}model {
  app = service {
    api = service
  }
  other = service
}
views {
  view base {
    include *
  }
  view child extends base {
    include *
  }
  view plain {
    include api
    include app -> other with {
      navigateTo flow2
    }
  }
  dynamic view flow {
    api -> other
  }
  dynamic view flow2 {
    include app
  }
}
`;
  const POST = PRE.replace('  other = service\n', '  other = service\n  api = service\n')
    .replace('  view base {', '  dynamic view base {')
    .replace('  dynamic view flow2 {', '  view flow2 {');
  const FILES_PRE = { 'm.c4': PRE };
  const FILES_POST = { 'm.c4': POST };

  it('reports each class of view reference whose target changes or is lost', async () => {
    await expectValidLikeC4(FILES_PRE);
    const cases = [
      // In source order, the order of the snapshot's records.
      { view: 'child', role: 'extends', text: 'base', snapshotRole: 'view extends' },
      { view: 'plain', role: 'rule', text: 'api', snapshotRole: 'view rule reference' },
      { view: 'plain', role: 'relationWithNavigateTo', text: 'flow2', snapshotRole: 'relation with navigateTo' },
      { view: 'flow', role: 'step', text: 'api', snapshotRole: 'view step endpoint' },
    ] as const;
    const linked = await Promise.all(
      cases.map(async (c) => [await linkedTarget(FILES_PRE, c.view, c.role, c.text), await linkedTarget(FILES_POST, c.view, c.role, c.text)]),
    );
    // OP: the element references move to the new root `api`; the view references are left unresolved.
    expect(linked).toEqual([
      [{ view: 'base' }, null],
      [{ model: 'app.api' }, { model: 'api' }],
      [{ view: 'flow2' }, null],
      [{ model: 'app.api' }, { model: 'api' }],
    ]);

    const changes = compareReferenceSnapshots(snapshot(parse(FILES_PRE)), snapshot(parse(FILES_POST)), new Map());
    expect(
      changes.map((c) => ({ role: c.role, text: c.text, before: c.before?.key, after: c.after?.key })),
    ).toEqual(
      cases.map((c, i) => ({ role: c.snapshotRole, text: c.text, before: viewKeyOf(linked[i]![0]!), after: viewKeyOf(linked[i]![1]!) })),
    );
  });
});

describe('addElement checks view rule references (row 7; lc4m-15.29 row 47 flipped, INV-8)', () => {
  const FILES = {
    'm.c4': `${SPEC}model {
  app = service {
    api = service
  }
  other = service {
  }
}
views {
  view v {
    include api
  }
}
`,
  };
  // What `addElement('other', { name: 'api', kind: 'service' })` would write.
  const WRITTEN = { 'm.c4': FILES['m.c4'].replace('  other = service {\n', '  other = service {\n    api = service\n') };

  it('rejects addElement that would leave a view rule reference unresolved, changing nothing', async () => {
    await expectValidLikeC4(FILES);
    // P: LikeC4 links the rule's `api` to `app.api`, and leaves it unresolved in the text the call would write.
    expect(await linkedTarget(FILES, 'v', 'rule', 'api')).toEqual({ model: 'app.api' });
    expect(await linkedTarget(WRITTEN, 'v', 'rule', 'api')).toBeNull();

    const m = LikeC4Mutator.fromFiles(FILES);
    const before = { files: m.serialize(), elements: m.listElements() };
    let error: unknown;
    try {
      m.addElement('other', { name: 'api', kind: 'service' });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('name');
    expect(m.serialize()).toEqual(before.files);
    expect(m.listElements()).toEqual(before.elements);
  });
});

/** The target LikeC4 links the one catalogue reference of `role` and `text` to. */
async function catalogueTarget(files: Record<string, string>, role: string, text: string): Promise<LinkedViewTarget | null> {
  const found = (await linkedCatalogueReferences(files)).filter((r) => r.role === role && r.text === text);
  expect(found, `${role} ${text}`).toHaveLength(1);
  return found[0]!.target;
}

describe('newly covered reference kinds (row 5)', () => {
  const STYLED = `${SPEC}model {
  app = service {
    api = service
  }
}
views {
  style api {
    color red
  }
  view v {
    include *
  }
}
`;
  const ROOT = '  api = service\n';
  const STYLED_WRITTEN = STYLED.replace('  app = service {\n', `${ROOT}  app = service {\n`);

  it('reports a views-block style target an addition re-targets, and addElement rejects that addition', async () => {
    await expectValidLikeC4({ 'm.c4': STYLED });
    const linked = [await catalogueTarget({ 'm.c4': STYLED }, 'style-target', 'api'), await catalogueTarget({ 'm.c4': STYLED_WRITTEN }, 'style-target', 'api')];
    // OP: LikeC4 links the views-block style target to `app.api`, then to the new root `api`.
    expect(linked).toEqual([{ model: 'app.api' }, { model: 'api' }]);

    const offset = STYLED_WRITTEN.indexOf(ROOT);
    const changes = compareReferenceSnapshots(
      snapshot(parse({ 'm.c4': STYLED })),
      snapshot(parse({ 'm.c4': STYLED_WRITTEN })),
      new Map([['m.c4', [{ offset, end: offset + ROOT.length }]]]),
    );
    expect(changes.map((c) => ({ role: c.role, text: c.text, before: c.before?.key, after: c.after?.key }))).toEqual([
      { role: 'views style target', text: 'api', before: viewKeyOf(linked[0]!), after: viewKeyOf(linked[1]!) },
    ]);

    const m = LikeC4Mutator.fromFiles({ 'm.c4': STYLED });
    const before = { files: m.serialize(), elements: m.listElements() };
    let error: unknown;
    try {
      m.addElement(null, { name: 'api', kind: 'service' });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('name');
    expect(m.serialize()).toEqual(before.files);
    expect(m.listElements()).toEqual(before.elements);
  });

  // D119: no element addition can change what a `navigateTo` links to (view
  // ids are their own name space), so the coverage of a relationship-body
  // `navigateTo` is observed on hand-written texts where its view changes type.
  const NAVIGATING = `${SPEC}model {
  a = service
  b = service
  a -> b {
    navigateTo flow
  }
}
views {
  dynamic view flow {
    include a
  }
}
`;
  const RETYPED = NAVIGATING.replace('  dynamic view flow {', '  view flow {');

  it('reports a relationship-body navigateTo whose target is lost', async () => {
    await expectValidLikeC4({ 'm.c4': NAVIGATING });
    const linked = [await catalogueTarget({ 'm.c4': NAVIGATING }, 'navigate-to', 'flow'), await catalogueTarget({ 'm.c4': RETYPED }, 'navigate-to', 'flow')];
    // OP: a relationship's `navigateTo` links only to a dynamic view: LikeC4 leaves it unresolved once `flow` is an element view.
    expect(linked).toEqual([{ view: 'flow' }, null]);

    const changes = compareReferenceSnapshots(snapshot(parse({ 'm.c4': NAVIGATING })), snapshot(parse({ 'm.c4': RETYPED })), new Map());
    expect(changes.map((c) => ({ role: c.role, text: c.text, before: c.before?.key, after: c.after?.key }))).toEqual([
      { role: 'relationship navigateTo', text: 'flow', before: viewKeyOf(linked[0]!), after: viewKeyOf(linked[1]!) },
    ]);
  });
});

describe('global definitions and references to them (row 13, lc4m-15.32.1)', () => {
  const MODEL = `${SPEC}model {
  x = service
  y = service
}
`;

  it('frames the body of each global definition: two groups trading places keep their own references', async () => {
    const definitions = (first: string, second: string): string =>
      `${MODEL}global {
  predicateGroup ${first} {
    include x
  }
  predicateGroup ${second} {
    include x
  }
}
`;
    const pre = { 'm.c4': definitions('a', 'b') };
    const post = { 'm.c4': definitions('b', 'a') };
    await expectValidLikeC4(pre);
    await expectValidLikeC4(post);
    /** Offset of the `x` written in group `group` of `source`. */
    const xIn = (source: string, group: string): number => source.indexOf('include x', source.indexOf(`predicateGroup ${group} {`)) + 'include '.length;
    const before = snapshot(parse(pre));
    const after = snapshot(parse(post));
    const xs = before.records.filter((r) => r.text === 'x');
    expect(xs.map((r) => r.frames)).toEqual([['global:predicateGroup:a#0'], ['global:predicateGroup:b#0']]);
    expect(new Set(xs.map((r) => r.key)).size).toBe(2);
    const pairs = pairReferenceSnapshots(before, after, new Map())
      .filter(([old]) => old.text === 'x')
      .map(([old, now]) => [old.offset, now.offset]);
    expect(pairs).toEqual([
      [xIn(pre['m.c4'], 'a'), xIn(post['m.c4'], 'a')],
      [xIn(pre['m.c4'], 'b'), xIn(post['m.c4'], 'b')],
    ]);
    expect(compareReferenceSnapshots(before, after, new Map())).toEqual([]);
  });

  /**
   * A view with two global predicate references in the order `order`, and
   * the definition of `g1` as `g1Type`; `g1` holds no reference, so its
   * body keeps no record whose frame names its type.
   */
  const viewWith = (order: [string, string], g1Type = 'predicateGroup'): Record<string, string> => ({
    'm.c4': `${MODEL}global {
  ${g1Type} g1 {
    include *
  }
  predicateGroup g2 {
    include y
  }
}
views {
  view v {
    include *
    global predicate ${order[0]}
    global predicate ${order[1]}
  }
}
`,
  });
  /** Offset of the name written after the `global predicate` that names `name`. */
  const named = (source: string, name: string): number => source.indexOf(`global predicate ${name}\n`) + 'global predicate '.length;

  it('keys a reference to a global definition by the name written: swapped references pair with their own names', async () => {
    const pre = viewWith(['g1', 'g2']);
    const post = viewWith(['g2', 'g1']);
    await expectValidLikeC4(pre);
    await expectValidLikeC4(post);
    // P: LikeC4 links both references in both texts.
    for (const files of [pre, post]) {
      const linked = (await linkedCatalogueReferences(files, { globalReferences: true })).filter((r) => r.role === 'global-reference');
      expect(linked.map((r) => [r.text, r.target])).toEqual(
        (files === pre ? ['g1', 'g2'] : ['g2', 'g1']).map((name) => [name, { global: { namespace: 'predicate', name } }]),
      );
    }
    const before = snapshot(parse(pre));
    const after = snapshot(parse(post));
    expect(recordsOf(before, 'global predicate reference').map((r) => [r.text, r.target?.key])).toEqual([
      ['g1', 'global:predicate:g1'],
      ['g2', 'global:predicate:g2'],
    ]);
    const pairs = pairReferenceSnapshots(before, after, new Map())
      .filter(([old]) => old.role === 'global predicate reference')
      .map(([old, now]) => [old.text, old.offset, now.text, now.offset]);
    expect(pairs).toEqual([
      ['g1', named(pre['m.c4']!, 'g1'), 'g1', named(post['m.c4']!, 'g1')],
      ['g2', named(pre['m.c4']!, 'g2'), 'g2', named(post['m.c4']!, 'g2')],
    ]);
    expect(compareReferenceSnapshots(before, after, new Map())).toEqual([]);
  });

  it('reports a reference whose definition stops being of the type the view accepts (control)', async () => {
    const pre = viewWith(['g1', 'g2']);
    const post = viewWith(['g2', 'g1'], 'dynamicPredicateGroup');
    // P: in the after text LikeC4 leaves the element view's `global predicate g1` unresolved.
    const linked = (await linkedCatalogueReferences(post, { globalReferences: true })).filter((r) => r.role === 'global-reference');
    expect(linked.map((r) => [r.text, r.target])).toEqual([
      ['g2', { global: { namespace: 'predicate', name: 'g2' } }],
      ['g1', null],
    ]);
    const changes = compareReferenceSnapshots(snapshot(parse(pre)), snapshot(parse(post)), new Map());
    expect(changes.map((c) => [c.role, c.text, c.before?.key, c.after?.key])).toEqual([
      ['global predicate reference', 'g1', 'global:predicate:g1', undefined],
    ]);
  });
});

// ---------------------------------------------------------------------------
// Row 8 of lc4m-15.86: references that start resolving (`newlyResolved`)
// ---------------------------------------------------------------------------

describe('references that start resolving (lc4m-15.86 row 8)', () => {
  // `a -> ghost 'kept'` does not resolve until `ghost` is declared; the
  // equal text in n.c4 resolves to b.ghost before and after.  The write
  // inserts the declaration above the survivors (shifting them) with a
  // reference of its own, and deletes `a -> ghost 'gone'`.
  const REMOVED_LINE = "  a -> ghost 'gone'\n";
  const INSERTED = "  ghost = service\n  ghost -> a 'new'\n";
  const PRE = `${SPEC}model {\n  a = service\n${REMOVED_LINE}  a -> ghost 'kept'\n}\n`;
  const POST = `${SPEC}model {\n${INSERTED}  a = service\n  a -> ghost 'kept'\n}\n`;
  const SCOPED = "model {\n  b = service {\n    ghost = service\n    c = service\n    c -> ghost 'scoped'\n  }\n}\n";
  const BEFORE = { 'm.c4': PRE, 'n.c4': SCOPED };
  const AFTER = { 'm.c4': POST, 'n.c4': SCOPED };
  const insertedAt = POST.indexOf(INSERTED);
  const INSERTED_RANGES = new Map([['m.c4', [{ offset: insertedAt, end: insertedAt + INSERTED.length }]]]);
  const removedAt = PRE.indexOf(REMOVED_LINE);

  /** PRE offsets of m.c4 carried to POST: shifted by the insertion and the removal; none inside the removed line. */
  const carry: CarryReferenceLocation = (location) => {
    if (location.file !== 'm.c4') return location;
    const at = (offset: number) =>
      offset < insertedAt ? offset : offset < removedAt ? offset + INSERTED.length : offset + INSERTED.length - REMOVED_LINE.length;
    const { offset, end } = location.range;
    if (offset < removedAt + REMOVED_LINE.length && end > removedAt) return undefined;
    return { ...location, range: { ...location.range, offset: at(offset), end: at(end) } };
  };

  /** The PRE snapshot without the deleted relationship, and the POST one. */
  function snapshots() {
    const pre = parse(BEFORE);
    const gone = topLevel(pre, 'models', 'Relation', 0);
    return { before: snapshot(pre, new Set([gone])), plain: snapshot(pre), after: snapshot(parse(AFTER)) };
  }

  it('the sources: LikeC4 links "ghost" in m.c4 only after the write, and in n.c4 to b.ghost on both sides', async () => {
    await expectValidLikeC4(AFTER);
    const ghostTargets = async (files: Record<string, string>) =>
      (await linkedCatalogueReferences(files)).filter((r) => r.text === 'ghost' && r.role === 'relationship-endpoint').map((r) => [r.file, r.target]);
    expect(await ghostTargets(BEFORE)).toEqual([
      ['m.c4', null],
      ['m.c4', null],
      ['n.c4', { model: 'b.ghost' }],
    ]);
    // The source of the inserted `ghost -> a`, then the survivor.
    expect(await ghostTargets(AFTER)).toEqual([
      ['m.c4', { model: 'ghost' }],
      ['m.c4', { model: 'ghost' }],
      ['n.c4', { model: 'b.ghost' }],
    ]);
  });

  it('compareReferenceSnapshots reports the newly resolved survivor only with the option', () => {
    const { before, after } = snapshots();
    expect(compareReferenceSnapshots(before, after, INSERTED_RANGES)).toEqual([]);
    const changes = compareReferenceSnapshots(before, after, INSERTED_RANGES, { newlyResolved: true });
    expect(changes).toHaveLength(1);
    const [change] = changes;
    expect(change).toMatchObject({ file: 'm.c4', role: 'relationship target', text: 'ghost' });
    expect(change!.before).toBeUndefined();
    expect(change!.after?.key).toBe(keyOf({ model: 'ghost' }));
    const kept = PRE.indexOf("ghost 'kept'");
    expect(change!.original.range).toMatchObject({ offset: kept, end: kept + 'ghost'.length });
  });

  it('the references of removed nodes and of the inserted text are not reported in either mode', () => {
    const { before, after } = snapshots();
    // Only the survivor `ghost` of m.c4 is in the snapshot before; the inserted references pair with nothing.
    expect(before.records.filter((r) => r.file === 'm.c4' && r.text === 'ghost').map((r) => r.offset)).toEqual([PRE.indexOf("ghost 'kept'")]);
    for (const options of [{}, { newlyResolved: true }]) {
      const reported = compareReferenceSnapshots(before, after, INSERTED_RANGES, options).map((c) => c.original.range.offset);
      expect(reported.every((offset) => offset === PRE.indexOf("ghost 'kept'"))).toBe(true);
    }
  });

  it('changedContributionReference returns the newly resolved record only with the option', () => {
    const { plain, after } = snapshots();
    const protects = () => true;
    expect(changedContributionReference(plain, after, carry, protects)).toBeUndefined();
    const found = changedContributionReference(plain, after, carry, protects, carry, { newlyResolved: true });
    const kept = PRE.indexOf("ghost 'kept'");
    expect(found).toBeDefined();
    expect(found!.target).toBeUndefined();
    expect(found).toMatchObject({ file: 'm.c4', role: 'relationship target', text: 'ghost', offset: kept });
  });

  it('does not pair an unresolved extends target with an of target at the same offset', () => {
    const source = SPEC + 'model { ghost = service } views { view child extends ghost { include * } }';
    const before = snapshot(parse({ 'm.c4': source }));
    const after = snapshot(parse({ 'm.c4': source.replace('extends', 'of     ') }));
    const [old] = recordsOf(before, 'view extends', 'ghost');
    expect(old!.target).toBeUndefined();
    expect(after.records.filter(r => r.offset === old!.offset)).toMatchObject([
      { text: 'ghost', target: { key: 'element:ghost' } },
    ]);
    const unchanged: CarryReferenceLocation = location => location;
    expect(changedContributionReference(before, after, unchanged, () => true, unchanged, { newlyResolved: true }))
      .toBeUndefined();
  });

  it('pairs equal targets at shifted sites in one file, respecting the protected site', async () => {
    // Two other children keep the short name ambiguous outside the second scope.
    const header = '// shifted\n';
    const declaration = '    ghost = service\n';
    const pre = SPEC + `model {
  left = service { ghost = service }
  right = service { ghost = service }
  first = service {
    a = service
    a -> ghost
  }
  second = service {
    b = service
    b -> ghost
  }
}
`;
    const at = pre.indexOf('    b = service');
    const post = header + pre.slice(0, at) + declaration + pre.slice(at);
    const targets = async (source: string) => (await linkedCatalogueReferences({ 'm.c4': source }))
      .filter(r => r.role === 'relationship-endpoint' && r.text === 'ghost')
      .map(r => [r.offset, r.target]);
    const first = pre.indexOf('ghost', pre.indexOf('a ->'));
    const second = pre.lastIndexOf('ghost');
    expect(await targets(pre)).toEqual([[first, null], [second, null]]);
    expect(await targets(post)).toEqual([
      [first + header.length, null],
      [second + header.length + declaration.length, { model: 'second.ghost' }],
    ]);

    const before = snapshot(parse({ 'm.c4': pre }));
    const after = snapshot(parse({ 'm.c4': post }));
    const strict = { newlyResolved: true };
    expect(compareReferenceSnapshots(before, after, new Map())).toEqual([]);
    expect(compareReferenceSnapshots(before, after, new Map(), strict)).toMatchObject([
      { role: 'relationship target', original: { range: { offset: second, end: second + 5 } }, before: undefined, after: { key: 'element:second.ghost' } },
    ]);

    const shift: CarryReferenceLocation = ({ file, range }) => {
      const delta = header.length + (range.offset >= at ? declaration.length : 0);
      return { file, range: { offset: range.offset + delta, end: range.end + delta } };
    };
    expect(changedContributionReference(before, after, shift, () => true)).toBeUndefined();
    expect(changedContributionReference(before, after, shift, () => true, shift, strict))
      .toMatchObject({ role: 'relationship target', offset: second, target: undefined });
    expect(changedContributionReference(before, after, shift, entry => entry.range.offset !== second, shift, strict)).toBeUndefined();
  });

  it('retains both original sites that gain a binding when a competing block disappears', () => {
    const removed = 'model { left = service { worker = service } }\n';
    const kept = 'model { right = service { worker = service } }\nmodel {\n  a = service\n  a -> worker\n  a -> worker\n}\n';
    const source = SPEC + removed + kept;
    const docs = parse({ 'm.c4': source });
    const before = snapshot(docs, new Set([docs[0]!.ast.models[0]!]));
    const after = snapshot(parse({ 'm.c4': SPEC + kept }));
    const strict = { newlyResolved: true };
    const offsets = [source.indexOf('worker', source.indexOf('a ->')), source.lastIndexOf('worker')];
    expect(compareReferenceSnapshots(before, after, new Map())).toEqual([]);
    expect(compareReferenceSnapshots(before, after, new Map(), strict)).toMatchObject(offsets.map(offset => ({
      file: 'm.c4', role: 'relationship target', text: 'worker', original: { range: { offset, end: offset + 6 } },
      before: undefined, after: { key: 'element:right.worker' },
    })));
    const carried: CarryReferenceLocation = ({ file, range }) => ({
      file, range: { offset: range.offset - removed.length, end: range.end - removed.length },
    });
    const changes = [...changedContributionReferences(before, after, carried, () => true, carried, strict)];
    expect(changes.map(({ old, current }) => [old.offset, old.target, current?.target?.key]))
      .toEqual(offsets.map(offset => [offset, undefined, 'element:right.worker']));
  });

  it('without a newly resolved reference neither mode reports anything (control)', () => {
    const { plain } = snapshots();
    expect(compareReferenceSnapshots(plain, plain, new Map(), { newlyResolved: true })).toEqual([]);
    expect(changedContributionReference(plain, plain, (location) => location, () => true, undefined, { newlyResolved: true })).toBeUndefined();
  });
});
