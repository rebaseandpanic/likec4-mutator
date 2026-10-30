/**
 * References inside `global { }` (lc4m-15.32.1 US-10, D184, D194, INV-7 to
 * INV-10; rows 55–61): every row of the US-10 table in its default outcome
 * and, where the operation has one, its cascade outcome; the non-empty
 * definition guard; additions with a name written inside a global.
 *
 * Expected values come from the spec and LikeC4 1.60.0: literal output
 * texts and reference lists written by hand from the inputs, LikeC4's
 * linker (`linkedCatalogueReferences`, `expectSigmaImage`), its computed
 * views and `validateLikeC4` (the accepted-write bundle).
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError, ReferencedRemovalError, type RemovalReference } from '../../src/mutator/write-checks.js';
import {
  computedViews,
  expectAcceptedWrite,
  expectSigmaImage,
  expectValidLikeC4,
  linkedCatalogueReferences,
  validateLikeC4,
} from '../helpers/likec4-model.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;
type Definition = NonNullable<RemovalReference['global']>;

/** `{ file, line, column }` of the `occurrence`-th `needle` in `files[file]` (1-based), from the test's own input. */
function at(files: Files, file: string, needle: string, occurrence = 0): { file: string; line: number; column: number } {
  const text = files[file]!;
  let offset = -1;
  for (let i = 0; i <= occurrence; i++) {
    offset = text.indexOf(needle, offset + 1);
    if (offset < 0) throw new Error(`test input: '${needle}' #${occurrence} not found in ${file}`);
  }
  const before = text.slice(0, offset);
  return { file, line: before.split('\n').length, column: offset - (before.lastIndexOf('\n') + 1) + 1 };
}

/** A listed reference inside the global definition `global`. */
function gref(files: Files, file: string, needle: string, occurrence: number, role: RemovalReference['role'], global: Definition, cascadable = true): RemovalReference {
  return { ...at(files, file, needle, occurrence), role, cascadable, global };
}

/** Every read the writes are checked against (BI). */
function reads(m: LikeC4Mutator): string {
  return JSON.stringify([m.listElements(), m.listDeploymentNodes(), m.listDeploymentInstances(), m.listViews(), m.listViewsBlocks(), m.getGlobals()]);
}

/** BI / RRE: `write` throws an error of `type` on `field`; the sources and the reads are unchanged. */
function expectRejected<E extends InvalidWriteError>(m: LikeC4Mutator, type: new (...args: never[]) => E, field: string, write: () => unknown): E {
  const sources = m.serialize();
  const before = reads(m);
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, field).toBeInstanceOf(type);
  expect((error as E).field).toBe(field);
  expect(m.serialize()).toEqual(sources);
  expect(reads(m)).toBe(before);
  return error as E;
}

// ---------------------------------------------------------------------------
// Row 55: the element row, all forms
// ---------------------------------------------------------------------------

const ELEMENT_MODEL = `specification {
  element e
  tag t
}
model {
  app = e {
    api = e {
      handler = e
    }
    db = e
  }
  other = e
  core = e
  other -> app.db
}
`;
/** Predicate items (plain, `with` subject, `where` subject), a dynamic group's item, a global style's target, a style group's target. */
const ELEMENT_GLOBAL = `global {
  predicateGroup pg {
    include app.api, other
    include app.api with {
      color red
    }
    include app.api.* where tag is #t
  }
  dynamicPredicateGroup dg {
    include app.api, other
  }
  style gs app.api, other {
    color red
  }
  styleGroup sgp {
    style app.api, other {
      color amber
    }
  }
}
`;
const ELEMENT_VIEWS = `views {
  view v {
    include app.db
    global predicate pg
    global style gs
    global style sgp
  }
  dynamic view d {
    other -> app.db
    global predicate dg
  }
}
`;
const ELEMENTS: Files = { 'm.c4': `${ELEMENT_MODEL}${ELEMENT_GLOBAL}${ELEMENT_VIEWS}` };
const PG: Definition = { type: 'predicateGroup', name: 'pg' };

describe('the element row (row 55)', SLOW, () => {
  it('the input is valid, and every reference inside the global block resolves', async () => {
    await expectValidLikeC4(ELEMENTS);
    const inGlobal = (await linkedCatalogueReferences(ELEMENTS)).filter((r) => r.text.startsWith('app.api'));
    expect(inGlobal.map((r) => [r.role, r.target])).toEqual([
      ['predicate-item', { model: 'app.api' }],
      ['predicate-item', { model: 'app.api' }],
      ['predicate-item', { model: 'app.api' }],
      ['predicate-item', { model: 'app.api' }],
      ['style-target', { model: 'app.api' }],
      ['style-target', { model: 'app.api' }],
    ]);
  });

  it('renameElement rewrites every form', async () => {
    const m = LikeC4Mutator.fromFiles(ELEMENTS);
    m.renameElement('app.api', 'gateway');
    const after = m.serialize();
    expect(after['m.c4']).toBe(
      `${ELEMENT_MODEL.replace('    api = e {', '    gateway = e {')}${ELEMENT_GLOBAL.split('app.api').join('app.gateway')}${ELEMENT_VIEWS}`,
    );
    await expectSigmaImage(ELEMENTS, after, { 'app.api': 'app.gateway', 'app.api.handler': 'app.gateway.handler' });
    await expectAcceptedWrite(ELEMENTS, after);
  });

  it('moveElement rewrites every form', async () => {
    const m = LikeC4Mutator.fromFiles(ELEMENTS);
    expect(m.moveElement('app.api', { parent: 'core' }).fqn).toBe('core.api');
    const after = m.serialize();
    expect(after['m.c4']).toContain(ELEMENT_GLOBAL.split('app.api').join('core.api'));
    await expectSigmaImage(ELEMENTS, after, { 'app.api': 'core.api', 'app.api.handler': 'core.api.handler' });
    await expectAcceptedWrite(ELEMENTS, after);
  });

  it('removeElement rejects by default, listing each with its definition', () => {
    const m = LikeC4Mutator.fromFiles(ELEMENTS);
    const error = expectRejected(m, ReferencedRemovalError, 'fqn', () => m.removeElement('app.api'));
    expect(error.references).toEqual([
      gref(ELEMENTS, 'm.c4', 'app.api', 0, 'predicate-item', PG),
      gref(ELEMENTS, 'm.c4', 'app.api', 1, 'predicate-item', PG),
      gref(ELEMENTS, 'm.c4', 'app.api', 2, 'predicate-item', PG),
      gref(ELEMENTS, 'm.c4', 'app.api', 3, 'predicate-item', { type: 'dynamicPredicateGroup', name: 'dg' }),
      gref(ELEMENTS, 'm.c4', 'app.api', 4, 'style-target', { type: 'style', name: 'gs' }),
      gref(ELEMENTS, 'm.c4', 'app.api', 5, 'style-target', { type: 'styleGroup', name: 'sgp' }),
    ]);
  });

  it('removeElement with cascade removes the items and targets, and the rules they empty', async () => {
    const m = LikeC4Mutator.fromFiles(ELEMENTS);
    const result = m.removeElement('app.api', { cascade: true });
    expect(result.cascaded!.map((r) => [r.line, r.role])).toEqual(
      [0, 1, 2, 3, 4, 5].map((i) => [at(ELEMENTS, 'm.c4', 'app.api', i).line, i < 4 ? 'predicate-item' : 'style-target']),
    );
    const after = m.serialize();
    expect(after['m.c4']).toBe(
      `${ELEMENT_MODEL.replace('    api = e {\n      handler = e\n    }\n', '')}global {
  predicateGroup pg {
    include other
  }
  dynamicPredicateGroup dg {
    include other
  }
  style gs other {
    color red
  }
  styleGroup sgp {
    style other {
      color amber
    }
  }
}
${ELEMENT_VIEWS}`,
    );
    await expectAcceptedWrite(ELEMENTS, after);
  });

  it('a global predicate to an absent group is no content: the cascade is rejected (CP, D77)', () => {
    const files = {
      'm.c4': 'specification {\n  element e\n}\nmodel {\n  a = e\n  b = e\n}\nglobal {\n  predicateGroup pg {\n    include b\n  }\n}\n',
      'w.c4': 'views {\n  view w {\n    include a\n    global predicate missing\n  }\n}\n',
    };
    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, ReferencedRemovalError, 'fqn', () => m.removeElement('a', { cascade: true }));
    // Control: with another include the cascade removes `include a` only.
    const kept = { ...files, 'w.c4': 'views {\n  view w {\n    include a\n    include b\n    global predicate missing\n  }\n}\n' };
    const control = LikeC4Mutator.fromFiles(kept);
    control.removeElement('a', { cascade: true });
    expect(control.serialize()['w.c4']).toBe('views {\n  view w {\n    include b\n    global predicate missing\n  }\n}\n');
  });

  it('a cascade into a view with a nameless global predicate in its file is refused with InvalidWriteError', () => {
    const files = {
      'm.c4': 'specification {\n  element e\n}\nmodel {\n  a = e\n  b = e\n}\n',
      'w.c4': 'views {\n  view w {\n    include a\n    include b\n    global predicate\n  }\n}\n',
    };
    const m = LikeC4Mutator.fromFiles(files);
    expect(() => m.removeElement('a', { cascade: true })).toThrow(InvalidWriteError);
    expect(m.serialize()).toEqual(files);
  });
});

// ---------------------------------------------------------------------------
// Row 56: the deployment row
// ---------------------------------------------------------------------------

const DEPLOYMENT_BASE = `specification {
  element e
  deploymentNode vm
}
model {
  app = e {
    api = e {
      handler = e
    }
  }
  edge = e
  other = e
}
deployment {
  vm keep {
    vm inner
    bI = instanceOf app.api
  }
  vm edge
}
`;
/** The base with one predicate group `g` including `items`, and a view on it. */
const withGroup = (items: string): Files => ({
  'm.c4': `${DEPLOYMENT_BASE}global {\n  predicateGroup g {\n    include ${items}\n  }\n}\nviews {\n  view v {\n    include other\n  }\n}\n`,
});
/** The deployment text each removal takes away. */
const GONE: Record<string, string> = {
  keep: '  vm keep {\n    vm inner\n    bI = instanceOf app.api\n  }\n',
  'keep.inner': '    vm inner\n',
  'keep.bI': '    bI = instanceOf app.api\n',
};

describe('the deployment row (row 56)', SLOW, () => {
  const CASES: Array<[string, 'node' | 'instance', string, string]> = [
    ['a node by its whole name', 'node', 'keep', 'keep'],
    ['a node as a later segment', 'node', 'keep.inner', 'keep.inner'],
    ['an instance as a path through it', 'instance', 'keep.bI', 'keep.bI.handler'],
  ];
  const removal = (m: LikeC4Mutator, api: 'node' | 'instance', id: string, cascade: boolean): unknown =>
    api === 'node' ? m.removeDeploymentNode(id, { cascade }) : m.removeDeploymentInstance(id, { cascade });

  it.each(CASES)('%s: rejected by default, listed with its definition', async (_, api, id, text) => {
    const files = withGroup(`${text}, other`);
    await expectValidLikeC4(files);
    const m = LikeC4Mutator.fromFiles(files);
    const error = expectRejected(m, ReferencedRemovalError, 'id', () => removal(m, api, id, false));
    expect(error.references).toEqual([gref(files, 'm.c4', `${text}, other`, 0, 'predicate-item', { type: 'predicateGroup', name: 'g' })]);
  });

  it.each(CASES)('%s: the cascade removes the item, the group keeps the other', async (_, api, id, text) => {
    const files = withGroup(`${text}, other`);
    const m = LikeC4Mutator.fromFiles(files);
    removal(m, api, id, true);
    const after = m.serialize();
    expect(after['m.c4']).toBe(withGroup('other')['m.c4']!.replace(GONE[id]!, ''));
    await expectAcceptedWrite(files, after);
  });

  it('a name of both an element and a root node links to the element, and does not block the node removal', async () => {
    const files = withGroup('edge, other');
    // P: LikeC4 links a parentless global name to an element before a deployment node.
    expect((await linkedCatalogueReferences(files)).filter((r) => r.text === 'edge').map((r) => r.target)).toEqual([{ model: 'edge' }]);
    const m = LikeC4Mutator.fromFiles(files);
    m.removeDeploymentNode('edge');
    const after = m.serialize();
    expect(after['m.c4']).toBe(files['m.c4']!.replace('  vm edge\n', ''));
    await expectAcceptedWrite(files, after);
  });
});

// ---------------------------------------------------------------------------
// Row 57: the extend row (RES-spec-1)
// ---------------------------------------------------------------------------

describe('the extend row (row 57, RES-spec-1, D194)', SLOW, () => {
  const BASE: Files = {
    'a.c4': 'specification {\n  element e\n  deploymentNode vm\n}\nmodel {\n  app = e\n}\ndeployment {\n  vm prod\n}\n',
    'b.c4': 'deployment {\n  extend prod {\n    vm n {\n      i = instanceOf app\n    }\n  }\n}\n',
  };
  const withGlobal = (item: string): Files => ({ ...BASE, 'c.c4': `global {\n  predicateGroup g {\n    include ${item}\n  }\n}\n` });

  it.each([
    ['a node it declares', 'prod.n'],
    ['an instance it declares', 'prod.n.i'],
  ])('a global predicate naming %s rejects the removal on node, no file changed', async (_, item) => {
    const files = withGlobal(item);
    await expectValidLikeC4(files);
    // P: LikeC4 links the name to what the block declares.
    expect((await linkedCatalogueReferences(files)).filter((r) => r.text === item).map((r) => r.target)).toEqual([{ deployment: item }]);
    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, InvalidWriteError, 'node', () => m.removeDeploymentExtend({ node: 'prod', file: 'b.c4' }));
  });

  it('control: without the global reference the removal is accepted', async () => {
    await expectValidLikeC4(BASE);
    const m = LikeC4Mutator.fromFiles(BASE);
    m.removeDeploymentExtend({ node: 'prod', file: 'b.c4' });
    const after = m.serialize();
    expect(after).toEqual({ ...BASE, 'b.c4': 'deployment {\n}\n' });
    await expectAcceptedWrite(BASE, after);
  });

  it('control: global references to a model element and to the node outside the block do not reject the removal', async () => {
    const files = withGlobal('app, prod');
    await expectValidLikeC4(files);
    expect((await linkedCatalogueReferences(files)).filter((r) => r.file === 'c.c4' && r.text === 'prod').map((r) => r.target)).toEqual([{ deployment: 'prod' }]);
    const m = LikeC4Mutator.fromFiles(files);
    m.removeDeploymentExtend({ node: 'prod', file: 'b.c4' });
    const after = m.serialize();
    expect(after).toEqual({ ...files, 'b.c4': 'deployment {\n}\n' });
    await expectAcceptedWrite(files, after);
  });

  it('control: an unresolved global reference does not reject the removal, and no error is introduced', async () => {
    const files = withGlobal('ghost');
    expect((await linkedCatalogueReferences(files)).filter((r) => r.text === 'ghost').map((r) => r.target)).toEqual([null]);
    const m = LikeC4Mutator.fromFiles(files);
    m.removeDeploymentExtend({ node: 'prod', file: 'b.c4' });
    const after = m.serialize();
    expect(after).toEqual({ ...files, 'b.c4': 'deployment {\n}\n' });
    expect(await validateLikeC4(after)).toEqual(await validateLikeC4(files));
  });
});

// ---------------------------------------------------------------------------
// Row 58: the removeView row (RES-spec-2, INV-9)
// ---------------------------------------------------------------------------

describe('the removeView row (row 58, RES-spec-2, INV-9)', SLOW, () => {
  const VIEWS = `specification {
  element e
}
model {
  app = e
  other = e
  other -> app
}
global {
  dynamicPredicateGroup dg {
    include app with {
      navigateTo v
    }
  }
}
views {
  view v {
    include *
  }
  view a {
    include app
  }
  dynamic view d {
    other -> app
    global predicate dg
  }
  view e2 {
    include other
  }
}
`;
  const FILES: Files = { 'm.c4': VIEWS };

  it('rejects by default, listing the navigateTo with its definition', async () => {
    await expectValidLikeC4(FILES);
    const m = LikeC4Mutator.fromFiles(FILES);
    const error = expectRejected(m, ReferencedRemovalError, 'id', () => m.removeView('v'));
    expect(error.references).toEqual([gref(FILES, 'm.c4', 'v\n    }', 0, 'navigate-to', { type: 'dynamicPredicateGroup', name: 'dg' })]);
  });

  it('cascade removes the navigateTo and the with { } it empties; v is gone, every other named view still computed', async () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    m.removeView('v', { cascade: true });
    const after = m.serialize();
    expect(after['m.c4']).toBe(
      VIEWS.replace('    include app with {\n      navigateTo v\n    }\n', '    include app\n').replace('  view v {\n    include *\n  }\n', ''),
    );
    const computed = Object.keys(await computedViews(after));
    expect(computed).not.toContain('v');
    expect(computed).toEqual(expect.arrayContaining(['a', 'd', 'e2']));
    await expectAcceptedWrite(FILES, after, { removedViewId: 'v' });
  });
});

// ---------------------------------------------------------------------------
// Row 59: the kind and tag rows
// ---------------------------------------------------------------------------

describe('the kind and tag rows (row 59)', SLOW, () => {
  const SPEC = 'specification {\n  element svc\n  element store\n  tag hot\n}\n';
  const REST = `model {
  a = svc {
    #hot
  }
  b = store
  a -> b
}
global {
  predicateGroup kinds {
    include element.kind = svc
    include element.kind != store
    include element.tag = #hot
    include * where kind is svc
    include * where kind is not store
    include * where tag is #hot
    include * -> * where source.kind is svc
  }
}
views {
  view v {
    global predicate kinds
  }
}
`;
  const FILES: Files = { 'm.c4': `${SPEC}${REST}` };
  const KINDS: Definition = { type: 'predicateGroup', name: 'kinds' };

  it('renameKind rewrites every form; the view computes as before', async () => {
    await expectValidLikeC4(FILES);
    const m = LikeC4Mutator.fromFiles(FILES);
    m.renameKind('element', 'svc', 'service');
    const after = m.serialize();
    expect(after['m.c4']).toBe(`${SPEC.replace('element svc', 'element service')}${REST.split('svc').join('service')}`);
    expect((await computedViews(after)).v!.nodes).toEqual((await computedViews(FILES)).v!.nodes);
    await expectAcceptedWrite(FILES, after);
  });

  it('renameTag rewrites every form; the view computes as before', async () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    m.renameTag('hot', 'warm');
    const after = m.serialize();
    expect(after['m.c4']).toBe(`${SPEC.replace('tag hot', 'tag warm')}${REST.split('#hot').join('#warm')}`);
    expect((await computedViews(after)).v!.nodes).toEqual((await computedViews(FILES)).v!.nodes);
    await expectAcceptedWrite(FILES, after);
  });

  it('removeKind and removeTag list the modelled places with their definition', () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const kind = expectRejected(m, ReferencedRemovalError, 'name', () => m.removeKind('element', 'svc'));
    expect(kind.references.filter((r) => r.global !== undefined)).toEqual([
      { ...at(FILES, 'm.c4', 'svc', 2), role: 'element.kind:predicate', cascadable: false, global: KINDS },
      { ...at(FILES, 'm.c4', 'svc', 3), role: 'where-kind:predicate', cascadable: false, global: KINDS },
      { ...at(FILES, 'm.c4', 'svc', 4), role: 'participant-kind:predicate', cascadable: false, global: KINDS },
    ]);
    const tag = expectRejected(m, ReferencedRemovalError, 'name', () => m.removeTag('hot'));
    expect(tag.references.filter((r) => r.global !== undefined)).toEqual([
      { ...at(FILES, 'm.c4', '#hot', 1), role: 'element.tag:predicate', cascadable: false, global: KINDS },
      { ...at(FILES, 'm.c4', '#hot', 2), role: 'where-tag:predicate', cascadable: false, global: KINDS },
    ]);
  });

  it('a shared name (D78): the rename is rejected, relating the global where-condition', () => {
    const files: Files = {
      'm.c4':
        "specification {\n  element sys\n  element vm\n  deploymentNode vm\n}\nmodel {\n  a = sys 'A'\n}\nglobal {\n  predicateGroup g {\n    include * where kind is vm\n  }\n}\n",
    };
    const m = LikeC4Mutator.fromFiles(files);
    const error = expectRejected(m, InvalidWriteError, 'name', () => m.renameKind('element', 'vm', 'other'));
    expect(error.related).toEqual([{ ...at(files, 'm.c4', 'kind is vm'), construct: 'where-condition' }]);
  });
});

// ---------------------------------------------------------------------------
// Row 60: INV-10, with nonempty controls
// ---------------------------------------------------------------------------

describe('a cascade never empties a global definition (row 60, INV-10)', SLOW, () => {
  const MODEL = 'specification {\n  element e\n}\nmodel {\n  app = e {\n    x = e\n  }\n  other = e\n}\n';
  const CASES: Array<[string, string, string, string]> = [
    ['the last predicate of a group', '  predicateGroup g {\n    include app.x\n  }\n', '  predicateGroup g {\n    include app.x\n    include other\n  }\n', '  predicateGroup g {\n    include other\n  }\n'],
    ['the last target of a global style', '  style s app.x {\n    color red\n  }\n', '  style s app.x, other {\n    color red\n  }\n', '  style s other {\n    color red\n  }\n'],
    [
      'the last style rule of a style group',
      '  styleGroup sg {\n    style app.x {\n      color red\n    }\n  }\n',
      '  styleGroup sg {\n    style app.x {\n      color red\n    }\n    style other {\n      color amber\n    }\n  }\n',
      '  styleGroup sg {\n    style other {\n      color amber\n    }\n  }\n',
    ],
  ];
  const files = (global: string): Files => ({ 'm.c4': `${MODEL}global {\n${global}}\n` });

  it.each(CASES)('%s is rejected in both modes', async (_, last) => {
    await expectValidLikeC4(files(last));
    for (const cascade of [false, true]) {
      const m = LikeC4Mutator.fromFiles(files(last));
      const error = expectRejected(m, ReferencedRemovalError, 'fqn', () => m.removeElement('app.x', { cascade }));
      expect(error.references.map((r) => [r.line, r.role === 'predicate-item' || r.role === 'style-target'])).toEqual([[at(files(last), 'm.c4', 'app.x').line, true]]);
    }
  });

  it.each(CASES)('control for %s: with a second item the cascade removes it, the definition stays', async (_, _last, two, kept) => {
    const before = files(two);
    await expectValidLikeC4(before);
    const m = LikeC4Mutator.fromFiles(before);
    m.removeElement('app.x', { cascade: true });
    const after = m.serialize();
    expect(after).toEqual({ 'm.c4': `${MODEL.replace('  app = e {\n    x = e\n  }\n', '  app = e {\n  }\n')}global {\n${kept}}\n` });
    const globals = m.getGlobals();
    const definition = [...globals.predicateGroups, ...globals.styles, ...globals.styleGroups][0]!;
    expect('predicates' in definition ? definition.predicates.length : 'styles' in definition ? definition.styles.length : definition.targets.length).toBe(1);
    await expectAcceptedWrite(before, after);
  });
});

// ---------------------------------------------------------------------------
// Row 61: INV-7 addition families
// ---------------------------------------------------------------------------

describe('additions with a name written inside a global (row 61, INV-7)', SLOW, () => {
  const SPEC = 'specification {\n  element e\n  deploymentNode vm\n}\n';

  it('addDeploymentNode that would capture a global reference to an instance is rejected on name', async () => {
    const files: Files = { 'm.c4': `${SPEC}model {\n  app = e\n}\ndeployment {\n  vm prod {\n    i1 = instanceOf app\n  }\n}\nglobal {\n  predicateGroup g {\n    include i1\n  }\n}\n` };
    const written: Files = { 'm.c4': files['m.c4']!.replace('deployment {\n', 'deployment {\n  vm i1\n') };
    // P: LikeC4 links `i1` to the instance, and to the new root node in the hand-written text.
    await expectValidLikeC4(files);
    expect((await linkedCatalogueReferences(files)).filter((r) => r.text === 'i1').map((r) => r.target)).toEqual([{ deployment: 'prod.i1' }]);
    expect((await linkedCatalogueReferences(written)).filter((r) => r.text === 'i1').map((r) => r.target)).toEqual([{ deployment: 'i1' }]);
    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, InvalidWriteError, 'name', () => m.addDeploymentNode(null, { name: 'i1', kind: 'vm' }));
  });

  it('addDeploymentNode named like a global reference to an element is accepted: the element keeps it', async () => {
    const files: Files = { 'm.c4': `${SPEC}model {\n  web = e\n}\ndeployment {\n  vm prod\n}\nglobal {\n  predicateGroup g {\n    include web\n  }\n}\n` };
    await expectValidLikeC4(files);
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.addDeploymentNode(null, { name: 'web', kind: 'vm' })).toBe('web');
    const after = m.serialize();
    expect((await linkedCatalogueReferences(after)).filter((r) => r.text === 'web' && r.role === 'predicate-item').map((r) => r.target)).toEqual([{ model: 'web' }]);
    await expectAcceptedWrite(files, after);
  });

  it('addDeploymentInstance named like an unresolved global name is accepted, and the result validates', async () => {
    const files: Files = { 'm.c4': `${SPEC}model {\n  app = e\n}\ndeployment {\n  vm prod\n}\nglobal {\n  predicateGroup g {\n    include prod.ghost\n  }\n}\n` };
    // P: the reference does not resolve before the write.
    expect((await linkedCatalogueReferences(files)).filter((r) => r.text === 'prod.ghost').map((r) => r.target)).toEqual([null]);
    expect(await validateLikeC4(files)).not.toEqual([]);
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.addDeploymentInstance('prod', { name: 'ghost', element: 'app' })).toBe('prod.ghost');
    const after = m.serialize();
    expect((await linkedCatalogueReferences(after)).filter((r) => r.text === 'prod.ghost').map((r) => r.target)).toEqual([{ deployment: 'prod.ghost' }]);
    await expectValidLikeC4(after);
  });

  it('addView with the id of a global navigateTo is accepted, and the reference links', async () => {
    const files: Files = { 'm.c4': `${SPEC}model {\n  app = e\n}\nglobal {\n  predicateGroup g {\n    include app with {\n      navigateTo later\n    }\n  }\n}\n` };
    expect((await linkedCatalogueReferences(files)).filter((r) => r.text === 'later').map((r) => [r.role, r.target])).toEqual([['navigate-to', null]]);
    const m = LikeC4Mutator.fromFiles(files);
    m.addView({ id: 'later', type: 'element' });
    const after = m.serialize();
    expect((await linkedCatalogueReferences(after)).filter((r) => r.text === 'later').map((r) => r.target)).toEqual([{ view: 'later' }]);
    await expectValidLikeC4(after);
  });
});
