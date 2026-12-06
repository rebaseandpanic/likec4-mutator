/**
 * The reference policy of `removeElement` (lc4m-15.30 US-1; FR-001, FR-003,
 * FR-004; rows 32–56 of the test matrix): owned constructs go in both
 * modes, other references reject the removal by default and are cascaded
 * with `cascade: true`, and what a cascade cannot edit rejects it in both
 * modes.
 *
 * Expected values come from the spec (FR-001 roles and policy, D55, D56,
 * D61, D77, D92, D104, D108, D111–D113) and from the inputs: positions are
 * found in the test's own literals, expected texts are the inputs with the
 * removed constructs taken out, and the references before and after a write
 * are what LikeC4's linker reports (`linkedCatalogueReferences`).
 *
 * Abbreviations of the matrix: RRE (a `ReferencedRemovalError` on `fqn`,
 * nothing changed), REFS (`error.references`), CASC (`result.cascaded`),
 * GONE (the linker's references after = before minus a literal list), STAB
 * (every other reference keeps its target; part of GONE, which compares
 * targets), AWB (the accepted-write bundle).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, type RemoveElementResult } from '../../src/mutator/mutator.js';
import { InvalidWriteError, ReferencedRemovalError, type RemovalReference } from '../../src/mutator/write-checks.js';
import { ReferencedRemovalError as ExportedError } from '../../src/index.js';
import { C4Parser } from '../../src/parser/parser.js';
import {
  computedViews,
  expectAcceptedWrite,
  expectValidLikeC4,
  linkedCatalogueReferences,
  type LinkedCatalogueReference,
} from '../helpers/likec4-model.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

const SPEC = `specification {
  element system
  element service
  deploymentNode vm
  tag t
}
`;

const MODEL = `model {
  app = system {
    api = service
    db = service
  }
  other = system
}
`;

type Files = Record<string, string>;

/** `{ file, line, column }` of the `occurrence`-th `needle` in `files[file]` (1-based), from the test's own input. */
function at(files: Files, file: string, needle: string, occurrence = 0): { file: string; line: number; column: number } {
  const text = files[file]!;
  let offset = -1;
  for (let i = 0; i <= occurrence; i++) {
    offset = text.indexOf(needle, offset + 1);
    if (offset < 0) throw new Error(`test input: '${needle}' #${occurrence} not found in ${file}`);
  }
  const before = text.slice(0, offset);
  const line = before.split('\n').length;
  return { file, line, column: offset - (before.lastIndexOf('\n') + 1) + 1 };
}

/** A REFS entry at the `occurrence`-th `needle`. */
function ref(
  files: Files,
  file: string,
  needle: string,
  role: RemovalReference['role'],
  cascadable: boolean,
  view?: string,
  occurrence = 0,
): RemovalReference {
  return { ...at(files, file, needle, occurrence), role, cascadable, ...(view !== undefined && { view }) };
}

/** A REFS entry of a reference inside the global definition `global` (lc4m-15.32.1 D184): cascadable, no view. */
function gref(files: Files, file: string, needle: string, role: RemovalReference['role'], global: NonNullable<RemovalReference['global']>): RemovalReference {
  return { ...ref(files, file, needle, role, true), global };
}

/** A CASC entry at the `occurrence`-th `needle`. */
function casc(files: Files, file: string, needle: string, role: RemovalReference['role'], occurrence = 0): NonNullable<RemoveElementResult['cascaded']>[number] {
  return { ...at(files, file, needle, occurrence), role: role as NonNullable<RemoveElementResult['cascaded']>[number]['role'] };
}

/** RRE: the removal throws a `ReferencedRemovalError` on `fqn` and changes nothing. */
function expectRRE(files: Files, fqn: string, cascade: boolean, m = LikeC4Mutator.fromFiles(files)): ReferencedRemovalError {
  const elements = m.listElements();
  const views = m.listViews();
  let error: unknown;
  try {
    m.removeElement(fqn, { cascade });
  } catch (err) {
    error = err;
  }
  expect(error, 'the removal is rejected').toBeInstanceOf(ReferencedRemovalError);
  expect((error as ReferencedRemovalError).field).toBe('fqn');
  expect(m.serialize()).toEqual(files);
  expect(m.listElements()).toEqual(elements);
  expect(m.listViews()).toEqual(views);
  return error as ReferencedRemovalError;
}

/** The removal on a fresh mutator: its result and the files after it. */
function remove(files: Files, fqn: string, cascade: boolean): { m: LikeC4Mutator; result: RemoveElementResult; after: Files } {
  const m = LikeC4Mutator.fromFiles(files);
  const result = m.removeElement(fqn, { cascade });
  return { m, result, after: m.serialize() };
}

/** The comparable form of a linked reference: what it is and where it links. */
function key(reference: LinkedCatalogueReference): string {
  return JSON.stringify([reference.file, reference.role, reference.text, reference.target]);
}

/**
 * GONE (and STAB): the linker's references after the write are those
 * before it minus `gone` — one reference per `[file, role, text]` — with
 * the same targets.
 */
async function expectGone(before: Files, after: Files, gone: ReadonlyArray<[string, string, string]>): Promise<void> {
  const was = (await linkedCatalogueReferences(before)).map(key);
  for (const [file, role, text] of gone) {
    const i = was.findIndex((k) => {
      const [f, r, t] = JSON.parse(k) as [string, string, string];
      return f === file && r === role && t === text;
    });
    expect(i, `the reference ${role} '${text}' in ${file} exists before the write`).toBeGreaterThanOrEqual(0);
    was.splice(i, 1);
  }
  expect((await linkedCatalogueReferences(after)).map(key).sort()).toEqual(was.sort());
}

/** The fixture `name` under `tests/fixtures`, by relative path. */
function readFixture(name: string): Files {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  const files: Files = {};
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir).sort()) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else files[relative(root, path).split(sep).join('/')] = readFileSync(path, 'utf-8');
    }
  };
  walk(root);
  return files;
}

describe('ReferencedRemovalError', () => {
  it('is an InvalidWriteError exported from the package entry', () => {
    expect(ExportedError).toBe(ReferencedRemovalError);
    expect(new ReferencedRemovalError('fqn', 'x', [])).toBeInstanceOf(InvalidWriteError);
  });
});

// ---------------------------------------------------------------------------
// Row 32: owned constructs, both modes
// ---------------------------------------------------------------------------

describe('owned constructs go in both modes (row 32)', SLOW, () => {
  const files: Files = {
    'm.c4': `${SPEC}model {
  app = system {
    api = service
    db = service
  }
  other = system {
    -> app.api 'nested'
  }
  app.api -> other 'top'
  app.db -> other 'stays'
  extend other {
    app.db -> app.api 'in extend'
  }
  extend app.api {
    #t
  }
  extend app.api -> other 'top' {
    #t
  }
}
`,
  };
  const expected = `${SPEC}model {
  app = system {
    db = service
  }
  other = system {
  }
  app.db -> other 'stays'
  extend other {
  }
}
`;

  it.each([false, true])('cascade %s: removed with the element; cascaded only with cascade', async (cascade) => {
    await expectValidLikeC4(files);
    const { result, after } = remove(files, 'app.api', cascade);
    const sorted = (list: RemoveElementResult['removedRelationships']) => [...list].map((r) => JSON.stringify(r)).sort();
    expect(sorted(result.removedRelationships)).toEqual(
      sorted([
        { source: 'other', target: 'app.api', title: 'nested' },
        { source: 'app.api', target: 'other', title: 'top' },
        { source: 'app.db', target: 'app.api', title: 'in extend' },
      ]),
    );
    if (cascade) expect(result.cascaded).toEqual([]);
    else expect('cascaded' in result).toBe(false);
    expect(after['m.c4']).toBe(expected);
    await expectGone(files, after, [
      ['m.c4', 'relationship-endpoint', 'app.api'],
      ['m.c4', 'relationship-endpoint', 'app.api'],
      ['m.c4', 'relationship-endpoint', 'other'],
      ['m.c4', 'relationship-endpoint', 'app.db'],
      ['m.c4', 'relationship-endpoint', 'app.api'],
      ['m.c4', 'extend-element-target', 'app.api'],
      ['m.c4', 'extend-relationship-endpoint', 'app.api'],
      ['m.c4', 'extend-relationship-endpoint', 'other'],
    ]);
    await expectAcceptedWrite(files, after);
  });
});

// ---------------------------------------------------------------------------
// Rows 33, 34: the deployment model
// ---------------------------------------------------------------------------

describe('instanceOf into the subtree (row 33)', SLOW, () => {
  const files: Files = {
    'm.c4': `${SPEC}${MODEL}deployment {
  vm prod {
    instanceOf app.api
    o = instanceOf other
  }
  prod.api -> prod.o 'calls'
}
`,
  };

  it('is RRE by default, listing the instanceOf as cascadable', async () => {
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', false).references).toEqual([ref(files, 'm.c4', 'app.api\n    o', 'instance-of', true)]);
  });

  it('with cascade removes the instance and its deployment relationships', async () => {
    const { result, after } = remove(files, 'app.api', true);
    // The instance's relationship is listed with the closure (D124).
    expect(result).toEqual({
      removedRelationships: [],
      removedDeploymentRelationships: [{ source: { id: 'prod.api' }, target: { id: 'prod.o' }, title: 'calls' }],
      cascaded: [casc(files, 'm.c4', 'app.api\n    o', 'instance-of')],
    });
    expect(after['m.c4']).toBe(`${SPEC}${MODEL.replace('    api = service\n', '')}deployment {
  vm prod {
    o = instanceOf other
  }
}
`);
    await expectGone(files, after, [
      ['m.c4', 'instance-of', 'app.api'],
      ['m.c4', 'deployment-relationship-endpoint', 'prod.api'],
      ['m.c4', 'deployment-relationship-endpoint', 'prod.o'],
    ]);
    await expectAcceptedWrite(files, after);
  });
});

describe('a deployment relationship through an instance into the subtree (row 34)', SLOW, () => {
  const files: Files = {
    'm.c4': `${SPEC}model {
  app = system {
    gw = service {
      sub = service
    }
  }
  other = system
}
deployment {
  vm prod {
    gw = instanceOf app.gw
    o = instanceOf other
  }
  prod.gw.sub -> prod.o 'R'
}
`,
  };

  it('is RRE by default, listing the endpoint as cascadable', async () => {
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.gw.sub', false).references).toEqual([
      ref(files, 'm.c4', 'prod.gw.sub', 'deployment-relationship-endpoint', true),
    ]);
  });

  it('with cascade removes the relationship', async () => {
    const { result, after } = remove(files, 'app.gw.sub', true);
    expect(result).toEqual({
      removedRelationships: [],
      removedDeploymentRelationships: [{ source: { id: 'prod.gw', element: 'app.gw.sub' }, target: { id: 'prod.o' }, title: 'R' }],
      cascaded: [casc(files, 'm.c4', 'prod.gw.sub', 'deployment-relationship-endpoint')],
    });
    expect(after['m.c4']).toBe(files['m.c4']!.replace("    gw = service {\n      sub = service\n    }\n", '    gw = service {\n    }\n').replace("  prod.gw.sub -> prod.o 'R'\n", ''));
    await expectGone(files, after, [
      ['m.c4', 'deployment-relationship-endpoint', 'prod.gw.sub'],
      ['m.c4', 'deployment-relationship-endpoint', 'prod.o'],
    ]);
    await expectAcceptedWrite(files, after);
  });
});

// ---------------------------------------------------------------------------
// Row 35: a view `of` blocks in both modes
// ---------------------------------------------------------------------------

describe('a view of the removed element (row 35)', () => {
  const files: Files = { 'm.c4': `${SPEC}${MODEL}views {\n  view v of app.api {\n    include *\n  }\n}\n` };

  it.each([false, true])('is RRE with cascade %s, the of not cascadable', async (cascade) => {
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', cascade).references).toEqual([ref(files, 'm.c4', 'app.api {', 'view-of', false, 'v')]);
  });
});

// ---------------------------------------------------------------------------
// Rows 36–42: view statements are cascaded
// ---------------------------------------------------------------------------

const DEPLOYED_MODEL = `model {
  app = system {
    api = service
    db = service
    gw = service {
      sub = service
    }
  }
  other = system
}
deployment {
  vm prod {
    gw = instanceOf app.gw
    o = instanceOf other
  }
}
`;

/** The files of `views` (the inside of a `views` block) over the deployed model. */
function withViews(views: string): Files {
  return { 'm.c4': `${SPEC}${DEPLOYED_MODEL}views {\n${views}}\n` };
}

interface StatementCase {
  name: string;
  fqn?: string;
  views: string;
  /** The text of `views` after the cascade */
  after: string;
  /** The needle of each reference into the subtree, with its role and view (REFS / CASC, in order) */
  refs: Array<[needle: string, role: RemovalReference['role'], view: string | undefined]>;
  /** GONE: the references removed with the statements */
  gone: Array<[role: string, text: string]>;
}

/** Rows 36–42: RRE by default with the cascadable references; with cascade the literal text, CASC, GONE and AWB. */
function statementCases(cases: StatementCase[]): void {
  describe.each(cases)('$name', ({ fqn = 'app.api', views, after, refs, gone }) => {
    const files = withViews(views);
    it('is RRE by default, every reference cascadable', async () => {
      await expectValidLikeC4(files);
      expect(expectRRE(files, fqn, false).references).toEqual(refs.map(([needle, role, view]) => ref(files, 'm.c4', needle, role, true, view)));
    });
    it('with cascade removes the statements', async () => {
      const removal = remove(files, fqn, true);
      expect(removal.result.cascaded).toEqual(refs.map(([needle, role]) => casc(files, 'm.c4', needle, role)));
      // No deployment relationship goes with these statements, so the result has no key for them.
      expect(removal.result).not.toHaveProperty('removedDeploymentRelationships');
      const removedElement = fqn === 'app.api' ? '    api = service\n' : '      sub = service\n';
      expect(removal.after['m.c4']).toBe(`${SPEC}${DEPLOYED_MODEL.replace(removedElement, '')}views {\n${after}}\n`);
      await expectGone(files, removal.after, gone.map(([role, text]) => ['m.c4', role, text] as [string, string, string]));
      await expectAcceptedWrite(files, removal.after);
    });
  });
}

describe('predicate items (row 36)', SLOW, () => {
  statementCases([
    {
      name: 'an include item',
      views: '  view v {\n    include app.api, other\n  }\n',
      after: '  view v {\n    include other\n  }\n',
      refs: [['app.api, other', 'predicate-item', 'v']],
      gone: [['predicate-item', 'app.api']],
    },
    {
      name: 'an exclude item',
      views: '  view v {\n    include *\n    exclude app.api\n  }\n',
      after: '  view v {\n    include *\n  }\n',
      refs: [['app.api\n', 'predicate-item', 'v']],
      gone: [['predicate-item', 'app.api']],
    },
    {
      name: 'x.*',
      views: '  view v {\n    include other, app.api.*\n  }\n',
      after: '  view v {\n    include other\n  }\n',
      refs: [['app.api.*', 'predicate-item', 'v']],
      gone: [['predicate-item', 'app.api']],
    },
    {
      name: 'x.**',
      views: '  view v {\n    include other, app.api.**\n  }\n',
      after: '  view v {\n    include other\n  }\n',
      refs: [['app.api.**', 'predicate-item', 'v']],
      gone: [['predicate-item', 'app.api']],
    },
    {
      name: 'x._',
      views: '  view v {\n    include other, app.api._\n  }\n',
      after: '  view v {\n    include other\n  }\n',
      refs: [['app.api._', 'predicate-item', 'v']],
      gone: [['predicate-item', 'app.api']],
    },
    {
      name: 'a relation predicate with the subtree as source',
      views: '  view v {\n    include other\n    include app.api -> other\n  }\n',
      after: '  view v {\n    include other\n  }\n',
      refs: [['app.api -> other', 'predicate-item', 'v']],
      gone: [
        ['predicate-item', 'app.api'],
        ['predicate-item', 'other'],
      ],
    },
    {
      name: 'a relation predicate with the subtree as target',
      views: '  view v {\n    include other\n    include other -> app.api\n  }\n',
      after: '  view v {\n    include other\n  }\n',
      refs: [['app.api\n', 'predicate-item', 'v']],
      gone: [
        ['predicate-item', 'other'],
        ['predicate-item', 'app.api'],
      ],
    },
    {
      name: '* -> x',
      views: '  view v {\n    include other\n    include * -> app.api\n  }\n',
      after: '  view v {\n    include other\n  }\n',
      refs: [['app.api\n', 'predicate-item', 'v']],
      gone: [['predicate-item', 'app.api']],
    },
    {
      name: 'a dynamic include',
      views: '  dynamic view d {\n    other -> app.db\n    include app.api\n  }\n',
      after: '  dynamic view d {\n    other -> app.db\n  }\n',
      refs: [['app.api\n', 'predicate-item', 'd']],
      gone: [['predicate-item', 'app.api']],
    },
    {
      name: 'an item inside nested groups',
      views: '  view v {\n    include other\n    group {\n      group {\n        include app.api, app.db\n      }\n    }\n  }\n',
      after: '  view v {\n    include other\n    group {\n      group {\n        include app.db\n      }\n    }\n  }\n',
      refs: [['app.api, app.db', 'predicate-item', 'v']],
      gone: [['predicate-item', 'app.api']],
    },
  ]);
});

describe('predicate items: a deployment-view path to an instance of the subtree (row 36)', SLOW, () => {
  // LikeC4 accepts no path below an instance in a deployment-view predicate
  // ("Must reference deployment nodes or instances, but not internals"), so
  // the path names the instance the removal closure takes away.
  const files = withViews('  deployment view dv {\n    include prod.o\n    include prod.gw\n  }\n');

  it('is RRE by default: the instanceOf and the item, both cascadable', async () => {
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.gw', false).references).toEqual([
      ref(files, 'm.c4', 'app.gw\n', 'instance-of', true),
      ref(files, 'm.c4', 'prod.gw\n', 'predicate-item', true, 'dv'),
    ]);
  });

  it('with cascade removes the instance and the item', async () => {
    const { result, after } = remove(files, 'app.gw', true);
    expect(result.cascaded).toEqual([casc(files, 'm.c4', 'app.gw\n', 'instance-of'), casc(files, 'm.c4', 'prod.gw\n', 'predicate-item')]);
    expect(after['m.c4']).toBe(
      files['m.c4']!
        .replace('    gw = service {\n      sub = service\n    }\n', '')
        .replace('    gw = instanceOf app.gw\n', '')
        .replace('    include prod.gw\n', ''),
    );
    await expectGone(files, after, [
      ['m.c4', 'instance-of', 'app.gw'],
      ['m.c4', 'predicate-item', 'prod.gw'],
    ]);
    await expectAcceptedWrite(files, after);
  });
});

describe('with and where travel with their item (row 37)', SLOW, () => {
  it.each([
    {
      name: 'the cascaded item is the first',
      rule: '    include app.api with {\n      color red\n    }, other where tag is #t\n',
      expected: 'include other where tag is #t',
    },
    {
      name: 'the cascaded item is the last',
      rule: '    include other with {\n      color red\n    }, app.api where tag is #t\n',
      expected: 'include other with {\n      color red\n    }',
    },
  ])('$name', async ({ rule, expected }) => {
    const files = withViews(`  view v {\n${rule}  }\n`);
    await expectValidLikeC4(files);
    const { m, after } = remove(files, 'app.api', true);
    expect(m.getView('v')!.rules.map((r) => r.text)).toEqual([expected]);
    expect(after['m.c4']).toBe(files['m.c4']!.replace('    api = service\n', '').replace(rule, `    ${expected}\n`));
    await expectAcceptedWrite(files, after);
  });
});

describe('emptied containers (row 38)', SLOW, () => {
  statementCases([
    {
      name: 'the last include item removes the rule',
      views: '  view v {\n    include other\n    include app.api\n  }\n',
      after: '  view v {\n    include other\n  }\n',
      refs: [['app.api\n', 'predicate-item', 'v']],
      gone: [['predicate-item', 'app.api']],
    },
    {
      name: 'an emptied nested group removes each emptied group',
      views: '  view v {\n    include other\n    group {\n      group {\n        include app.api\n      }\n    }\n  }\n',
      after: '  view v {\n    include other\n  }\n',
      refs: [['app.api\n', 'predicate-item', 'v']],
      gone: [['predicate-item', 'app.api']],
    },
    {
      name: 'the last style target',
      views: '  view v {\n    include *\n    style app.api {\n      color red\n    }\n  }\n',
      after: '  view v {\n    include *\n  }\n',
      refs: [['app.api {', 'style-target', 'v']],
      gone: [['style-target', 'app.api']],
    },
    {
      name: 'the last rank target',
      views: '  view v {\n    include *\n    rank same {\n      app.api\n    }\n  }\n',
      after: '  view v {\n    include *\n  }\n',
      refs: [['app.api\n    }', 'rank-target', 'v']],
      gone: [['rank-target', 'app.api']],
    },
    {
      name: 'an emptied par',
      views: '  dynamic view d {\n    other -> app.db\n    par {\n      app.api -> other\n    }\n  }\n',
      after: '  dynamic view d {\n    other -> app.db\n  }\n',
      refs: [['app.api -> other', 'step-endpoint', 'd']],
      gone: [
        ['step-endpoint', 'app.api'],
        ['step-endpoint', 'other'],
      ],
    },
    {
      name: 'an emptied parallel',
      views: '  dynamic view d {\n    other -> app.db\n    parallel {\n      app.api -> other\n    }\n  }\n',
      after: '  dynamic view d {\n    other -> app.db\n  }\n',
      refs: [['app.api -> other', 'step-endpoint', 'd']],
      gone: [
        ['step-endpoint', 'app.api'],
        ['step-endpoint', 'other'],
      ],
    },
  ]);

  it('computes no group node after the nested groups are removed', async () => {
    const files = withViews('  view v {\n    include other\n    group {\n      group {\n        include app.api\n      }\n    }\n  }\n');
    const { after } = remove(files, 'app.api', true);
    expect((await computedViews(after))['v']!.nodes.filter((id) => id.startsWith('@'))).toEqual([]);
  });
});

describe('one element several times in one rule (row 39)', SLOW, () => {
  statementCases([
    {
      name: 'include api, api.*, other',
      views: '  view v {\n    include app.api, app.api.*, other\n  }\n',
      after: '  view v {\n    include other\n  }\n',
      refs: [
        ['app.api, app.api.*', 'predicate-item', 'v'],
        ['app.api.*', 'predicate-item', 'v'],
      ],
      gone: [
        ['predicate-item', 'app.api'],
        ['predicate-item', 'app.api'],
      ],
    },
  ]);
});

describe('dynamic step endpoints (row 40)', SLOW, () => {
  const cases: Array<StatementCase & { steps: Array<[string, string]> }> = [
    {
      name: 'a single step',
      views: '  dynamic view d {\n    other -> app.db\n    app.api -> other\n  }\n',
      after: '  dynamic view d {\n    other -> app.db\n  }\n',
      refs: [['app.api -> other', 'step-endpoint', 'd']],
      gone: [
        ['step-endpoint', 'app.api'],
        ['step-endpoint', 'other'],
      ],
      steps: [['app.api', 'other']],
    },
    {
      name: 'a chain segment (the whole chain goes)',
      views: '  dynamic view d {\n    other -> app.db\n    other -> app.api -> app.db\n  }\n',
      after: '  dynamic view d {\n    other -> app.db\n  }\n',
      refs: [['app.api -> app.db', 'step-endpoint', 'd']],
      gone: [
        ['step-endpoint', 'other'],
        ['step-endpoint', 'app.api'],
        ['step-endpoint', 'app.db'],
      ],
      steps: [
        ['other', 'app.api'],
        ['app.api', 'app.db'],
      ],
    },
    {
      name: 'a step in par',
      views: '  dynamic view d {\n    par {\n      other -> app.db\n      app.api -> other\n    }\n  }\n',
      after: '  dynamic view d {\n    par {\n      other -> app.db\n    }\n  }\n',
      refs: [['app.api -> other', 'step-endpoint', 'd']],
      gone: [
        ['step-endpoint', 'app.api'],
        ['step-endpoint', 'other'],
      ],
      steps: [['app.api', 'other']],
    },
    {
      name: 'a step in parallel',
      views: '  dynamic view d {\n    parallel {\n      other -> app.db\n      app.api -> other\n    }\n  }\n',
      after: '  dynamic view d {\n    parallel {\n      other -> app.db\n    }\n  }\n',
      refs: [['app.api -> other', 'step-endpoint', 'd']],
      gone: [
        ['step-endpoint', 'app.api'],
        ['step-endpoint', 'other'],
      ],
      steps: [['app.api', 'other']],
    },
  ];
  statementCases(cases);

  it.each(cases)('$name: the computed steps lose exactly the removed ones', async ({ views, steps }) => {
    const files = withViews(views);
    const { after } = remove(files, 'app.api', true);
    const pairs = async (f: Files) => (await computedViews(f))['d']!.steps.map((s) => [s.source, s.target]);
    const expected = await pairs(files);
    for (const step of steps) {
      const i = expected.findIndex(([s, t]) => s === step[0] && t === step[1]);
      expect(i, `the step ${step.join(' -> ')} is computed before the write`).toBeGreaterThanOrEqual(0);
      expected.splice(i, 1);
    }
    expect(await pairs(after)).toEqual(expected);
  });
});

describe('style targets (row 41)', SLOW, () => {
  statementCases([
    {
      name: 'in a view: the target goes, the rule stays',
      views: '  view v {\n    include *\n    style app.api, other {\n      color red\n    }\n  }\n',
      after: '  view v {\n    include *\n    style other {\n      color red\n    }\n  }\n',
      refs: [['app.api, other {', 'style-target', 'v']],
      gone: [['style-target', 'app.api']],
    },
    {
      name: 'in the views block: the last target removes the rule',
      views: '  style app.api {\n    color red\n  }\n  view v {\n    include *\n  }\n',
      after: '  view v {\n    include *\n  }\n',
      refs: [['app.api {', 'style-target', undefined]],
      gone: [['style-target', 'app.api']],
    },
  ]);
});

describe('rank targets (row 42)', SLOW, () => {
  statementCases([
    {
      name: 'the target goes, the rule keeps the others',
      views: '  view v {\n    include *\n    rank same {\n      app.api, app.db\n    }\n  }\n',
      after: '  view v {\n    include *\n    rank same {\n      app.db\n    }\n  }\n',
      refs: [['app.api, app.db\n', 'rank-target', 'v']],
      gone: [['rank-target', 'app.api']],
    },
  ]);
});

// ---------------------------------------------------------------------------
// Rows 43, 44: recovered flow, global definitions and import protection
// ---------------------------------------------------------------------------

/** A model with a second element named `api` that removing `app.api` does not touch. */
const TWO = `${SPEC}model {
  app = system {
    api = service
    db = service
  }
  other = system {
    api = service
  }
}
`;

describe('removeElement typed default protection and chain cascade (rows 43 and 010)', SLOW, () => {
  const BLOCKS: Array<[string, string]> = [
    ['opt', "    opt {\n      app.api -> other\n    }\n"],
    ['loop', "    loop {\n      app.api -> other\n    }\n"],
    ['alt / if', "    alt {\n      if 'a' {\n        app.api -> other\n      }\n    }\n"],
    ['alt / when', "    alt {\n      when 'w' {\n        app.api -> other\n      }\n    }\n"],
    ['alt / else', "    alt {\n      if 'a' {\n        other -> app.db\n      }\n      else {\n        app.api -> other\n      }\n    }\n"],
    ['try', "    try {\n      app.api -> other\n    }\n"],
    ['catch', "    try {\n      other -> app.db\n    } catch 'e' {\n      app.api -> other\n    }\n"],
    ['finally', "    try {\n      other -> app.db\n    } finally {\n      app.api -> other\n    }\n"],
    ['break', "    break 'stop' {\n      app.api -> other\n    }\n"],
  ];

  it.each(BLOCKS)('lists the endpoint inside %s at its written location', async (_, block) => {
    const files: Files = { 'm.c4': `${SPEC}${MODEL}views {\n  dynamic view d {\n    other -> app.db\n${block}  }\n}\n` };
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', false).references).toEqual([ref(files, 'm.c4', 'app.api -> other', 'step-endpoint', true, 'd')]);
  });

  it('reports both endpoints of a dropped chain and cascades the entire chain', async () => {
    const files = { 'm.c4': `${TWO}views {
  dynamic view d {
    try { }
    catch {
      app.api -> app.db -> app.api
    }
    other.api -> app.db
  }
}
` };
    await expectValidLikeC4(files);
    const first = 'app.api -> app.db';
    const last = 'app.api\n';
    expect(expectRRE(files, 'app.api', false).references).toEqual([
      ref(files, 'm.c4', first, 'step-endpoint', true, 'd'),
      ref(files, 'm.c4', last, 'step-endpoint', true, 'd'),
    ]);
    const { result, after } = remove(files, 'app.api', true);
    expect(result.cascaded).toEqual([
      casc(files, 'm.c4', first, 'step-endpoint'),
      casc(files, 'm.c4', last, 'step-endpoint'),
    ]);
    expect(after['m.c4']).toBe(`${TWO.replace('    api = service\n', '')}views {
  dynamic view d {
    try { }
    other.api -> app.db
  }
}
`);
    await expectGone(files, after, [
      ['m.c4', 'step-endpoint', 'app.api'],
      ['m.c4', 'step-endpoint', 'app.db'],
      ['m.c4', 'step-endpoint', 'app.api'],
    ]);
    expect((await computedViews(after)).d!.steps.map(({ source, target }) => [source, target])).toEqual([
      ['other.api', 'app.db'],
    ]);
  });
});

describe('global constructs and imports (row 44)', () => {
  // Inside `global { }` the references are modelled (lc4m-15.32.1 D184, US-10): listed with their
  // definition, cascadable; a cascade that would leave the definition empty is rejected (NE, INV-10).
  const GLOBALS: Array<[string, string, string, RemovalReference['role'], NonNullable<RemovalReference['global']>]> = [
    ['a global predicate', '  predicateGroup g {\n    include app.api\n  }\n', 'app.api\n', 'predicate-item', { type: 'predicateGroup', name: 'g' }],
    ['a global style', '  style gs app.api {\n    color red\n  }\n', 'app.api {', 'style-target', { type: 'style', name: 'gs' }],
  ];

  describe.each(GLOBALS)('%s', (_, global, needle, role, definition) => {
    const files: Files = { 'm.c4': `${SPEC}${MODEL}global {\n${global}}\n` };
    it.each([false, true])('is RRE with cascade %s: the only item of the definition, cascadable but not emptied', async (cascade) => {
      await expectValidLikeC4(files);
      expect(expectRRE(files, 'app.api', cascade).references).toEqual([gref(files, 'm.c4', needle, role, definition)]);
    });
  });

  describe('positive controls: a cascade that leaves the definition an item', SLOW, () => {
    it('removes the item of a predicate with another item', async () => {
      const files: Files = { 'm.c4': `${SPEC}${MODEL}global {\n  predicateGroup g {\n    include app.api, other\n  }\n}\n` };
      await expectValidLikeC4(files);
      const { result, after } = remove(files, 'app.api', true);
      expect(result.cascaded).toEqual([casc(files, 'm.c4', 'app.api, other', 'predicate-item')]);
      expect(after['m.c4']).toBe(files['m.c4']!.replace('    api = service\n', '').replace('include app.api, other', 'include other'));
      await expectAcceptedWrite(files, after);
    });

    it('removes the target of a global style with another target; the style stays', async () => {
      const files: Files = { 'm.c4': `${SPEC}${MODEL}global {\n  style gs app.api, other {\n    color red\n  }\n}\n` };
      await expectValidLikeC4(files);
      const { result, after } = remove(files, 'app.api', true);
      expect(result.cascaded).toEqual([casc(files, 'm.c4', 'app.api, other', 'style-target')]);
      expect(after['m.c4']).toBe(files['m.c4']!.replace('    api = service\n', '').replace('style gs app.api, other {', 'style gs other {'));
      await expectAcceptedWrite(files, after);
    });
  });

  describe('an import', () => {
    const files = readFixture('refs-import');
    it.each([false, true])('is RRE with cascade %s, the import not cascadable', async (cascade) => {
      await expectValidLikeC4(files, { projects: ['main', 'other'] });
      expect(expectRRE(files, 'solo', cascade).references).toEqual([
        ref(files, 'main/model10.c4', 'solo from', 'global-or-import', false),
        ref(files, 'main/model10.c4', 'solo\r\n  }', 'predicate-item', true, 'index'),
      ]);
    });
  });
});

// ---------------------------------------------------------------------------
// Row 45: where conditions are no element references
// ---------------------------------------------------------------------------

describe('where conditions name kinds and tags, not elements (row 45)', SLOW, () => {
  const files: Files = {
    'm.c4': `${SPEC}model {
  service = system
  t = system
  other = system
}
views {
  view v {
    include * where kind is service
    include * where tag is #t
  }
}
`,
  };

  it.each(['service', 't'])('removes the element %s', async (fqn) => {
    await expectValidLikeC4(files);
    const { after } = remove(files, fqn, false);
    expect(after['m.c4']).toBe(files['m.c4']!.replace(`  ${fqn} = system\n`, ''));
    await expectAcceptedWrite(files, after);
  });
});

// ---------------------------------------------------------------------------
// Rows 46–48: the a1 model, D77 and extends chains
// ---------------------------------------------------------------------------

describe('the a1 model (row 46)', () => {
  const files: Files = {
    'm.c4': `${SPEC}${MODEL}views {
  view a of app.api {
    include *
  }
  view b {
    include app.api
  }
  dynamic view c {
    app.api -> app.db
  }
}
`,
  };

  it.each([false, true])('is RRE with cascade %s: the of blocks, the include and the step are cascadable', async (cascade) => {
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', cascade).references).toEqual([
      ref(files, 'm.c4', 'app.api {\n    include *', 'view-of', false, 'a'),
      ref(files, 'm.c4', 'app.api\n  }\n  dynamic', 'predicate-item', true, 'b'),
      ref(files, 'm.c4', 'app.api -> app.db', 'step-endpoint', true, 'c'),
    ]);
  });
});

describe('a cascade that empties a view is RRE (row 47, D77, D108)', () => {
  const CASES: Array<[string, string, string, RemovalReference['role'], string]> = [
    ['a scoped view with a remaining exclude', '  view s of app {\n    include api\n    exclude other\n  }\n', 'api\n    exclude', 'predicate-item', 's'],
    ['an unscoped view with a remaining exclude', '  view u {\n    include app.api\n    exclude other\n  }\n', 'app.api\n    exclude', 'predicate-item', 'u'],
    ['a dynamic view whose only step names the element', '  dynamic view d {\n    app.api -> other\n  }\n', 'app.api -> other', 'step-endpoint', 'd'],
    [
      'a view whose only own include names the element, its content otherwise inherited',
      '  view base {\n    include other\n  }\n  view child extends base {\n    include app.api\n  }\n',
      'app.api\n  }',
      'predicate-item',
      'child',
    ],
    ['a dynamic view whose only step names the element, beside a style rule', '  dynamic view d {\n    app.api -> other\n    style other {\n      color red\n    }\n  }\n', 'app.api -> other', 'step-endpoint', 'd'],
    ['a view whose include in a group names the element, beside an exclude', '  view v {\n    exclude other\n    group {\n      include app.api\n    }\n  }\n', 'app.api\n    }', 'predicate-item', 'v'],
  ];

  it.each(CASES)('%s', async (_, views, needle, role, view) => {
    const files: Files = { 'm.c4': `${SPEC}${MODEL}views {\n${views}}\n` };
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', true).references).toEqual([ref(files, 'm.c4', needle, role, true, view)]);
  });

  it('is RRE when the dynamic view’s step and include both name the element', async () => {
    const files: Files = { 'm.c4': `${SPEC}${MODEL}views {\n  dynamic view d {\n    app.api -> other\n    include app.api\n  }\n}\n` };
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', true).references).toEqual([
      ref(files, 'm.c4', 'app.api -> other', 'step-endpoint', true, 'd'),
      ref(files, 'm.c4', 'app.api\n  }', 'predicate-item', true, 'd'),
    ]);
  });
});

describe('removeElement cascade content floor', SLOW, () => {
  const view = (lead: string, flow: string) => ({ 'm.c4': `${SPEC}${MODEL}views {
  dynamic view d {
${lead}${flow}  }
}
` });
  const lead = '    app.api -> other\n';

  it('keeps the contributing leaf of a retained opt', async () => {
    const opt = '    opt {\n      other -> app.db\n    }\n';
    const files = view(lead, opt);
    await expectValidLikeC4(files);
    const { m, after } = remove(files, 'app.api', true);
    expect(after['m.c4']).toBe(view('', opt)['m.c4'].replace('    api = service\n', ''));
    expect(m.getView('d')!.steps).toMatchObject([{ path: [0], keyword: 'opt' }]);
    expect((await computedViews(after)).d!.steps.map(({ source, target }) => [source, target])).toEqual([
      ['other', 'app.db'],
    ]);

    const stable = '    other -> app.db\n';
    const handlers = '    try { app.api -> other } catch { app.api -> app.db }\n';
    const beforeTry = view(stable, handlers);
    const expected = view(stable, '')['m.c4'].replace('    api = service\n', '');
    await expectValidLikeC4(beforeTry);
    const fullyEmptied = remove(beforeTry, 'app.api', true);
    expect(fullyEmptied.result.implicitFlowRemovals).toEqual([
      { kind: 'catch', view: 'd', path: [1, 1] },
      { kind: 'try', view: 'd', path: [1] },
    ]);
    expect(fullyEmptied.after).toEqual({ 'm.c4': expected });
    expect((await computedViews(fullyEmptied.after)).d!.steps.map(({ source, target }) => [source, target])).toEqual([
      ['other', 'app.db'],
    ]);
  });

  it('rejects when the only written survivor is in a suppressed handler', async () => {
    const files = view(lead, '    try { } finally {\n      other -> app.db\n    }\n');
    await expectValidLikeC4(files);
    const m = LikeC4Mutator.fromFiles(files);
    expect(expectRRE(files, 'app.api', true, m).references).toEqual([
      ref(files, 'm.c4', 'app.api -> other', 'step-endpoint', true, 'd'),
    ]);
    expect(m.getView('d')!.steps).toMatchObject([{ path: [0], type: 'step' }, { path: [1], keyword: 'try' }]);
    expect((await computedViews(m.serialize())).d!.steps.map(({ source, target }) => [source, target])).toEqual([
      ['app.api', 'other'],
    ]);
  });
});

it('removeElement staged catch cleanup and surviving bindings', SLOW, async () => {
  const local = `model {
  keep = system {
    first = service
    peer = service
    last = service
  }
}
`;
  const primary = `${local}views {
  dynamic view d {
    try {
      first -> peer
    }
    // before catch
`;
  const tail = `    // before finally
    finally {
      peer -> last
    }
  }
}
`;
  const files = {
    'defs.c4': SPEC + MODEL,
    'flow.c4': primary + '    catch {\n      app.api -> keep.peer\n    } // after catch\n' + tail,
  };
  await expectValidLikeC4(files);
  const { m, result, after } = remove(files, 'app.api', true);
  expect(result.cascaded).toEqual([casc(files, 'flow.c4', 'app.api -> keep.peer', 'step-endpoint')]);
  expect(result.implicitFlowRemovals).toEqual([{ kind: 'catch', view: 'd', path: [0, 1] }]);
  expect(after).toEqual({
    'defs.c4': (SPEC + MODEL).replace('    api = service\n', ''),
    'flow.c4': primary + '    // after catch\n' + tail,
  });
  expect(m.getView('d')!.steps).toMatchObject([{ keyword: 'try', path: [0] }]);
  const refs = (await linkedCatalogueReferences(after)).filter(({ role }) => role === 'step-endpoint');
  expect(refs.map(({ file, text, target }) => [file, text, target])).toEqual([
    ['flow.c4', 'first', { model: 'keep.first' }], ['flow.c4', 'peer', { model: 'keep.peer' }],
    ['flow.c4', 'peer', { model: 'keep.peer' }], ['flow.c4', 'last', { model: 'keep.last' }],
  ]);
  await expectValidLikeC4(after);
});

it('removeElement nested cascade rollback across files', SLOW, async () => {
  const defs = SPEC + MODEL;
  const files = {
    'a.c4': defs + `views {
  dynamic view permitted {
    app.api -> other
    other -> app.db
  }
}
`,
    'b.c4': `views {
  dynamic view blocked {
    other -> app.db
    opt {
      alt {
        when {
          app.api -> other
        }
        else { }
      }
    }
  }
}
`,
  };
  await expectValidLikeC4(files);
  const control = remove({ 'a.c4': files['a.c4'] }, 'app.api', true);
  expect(control.after['a.c4']).toBe(files['a.c4'].replace('    api = service\n', '').replace('    app.api -> other\n', ''));
  const m = LikeC4Mutator.fromFiles(files);
  expect(expectRRE(files, 'app.api', true, m).references).toEqual([
    ref(files, 'a.c4', 'app.api -> other', 'step-endpoint', true, 'permitted'),
    ref(files, 'b.c4', 'app.api -> other', 'step-endpoint', true, 'blocked'),
  ]);
  const refs = (await linkedCatalogueReferences(m.serialize())).filter(({ role, text }) => role === 'step-endpoint' && text === 'app.api');
  expect(refs.map(({ file, target }) => [file, target])).toEqual([
    ['a.c4', { model: 'app.api' }], ['b.c4', { model: 'app.api' }],
  ]);
});

describe('the of of a view another view extends (row 48, D113)', () => {
  const files: Files = {
    'm.c4': `${SPEC}${MODEL}views {
  view s of app.api {
    include *
  }
  view e extends s {
    include other
  }
}
`,
  };

  it.each([false, true])('is RRE with cascade %s, naming the of and the extends', async (cascade) => {
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', cascade).references).toEqual([
      ref(files, 'm.c4', 'app.api {', 'view-of', false, 's'),
      ref(files, 'm.c4', 's {\n    include other', 'view-extends', false, 'e'),
    ]);
  });
});

// ---------------------------------------------------------------------------
// Rows 49, 50: the deployment closure
// ---------------------------------------------------------------------------

describe('the removal closure into deployment views (rows 49, 50)', SLOW, () => {
  it('cascades the instance, its relationships and its view items when the view keeps content (row 49)', async () => {
    const files = withViews('  deployment view dv {\n    include prod.o\n    include prod.gw\n    style prod.gw {\n      color red\n    }\n  }\n');
    files['m.c4'] = files['m.c4']!.replace('    o = instanceOf other\n  }\n', "    o = instanceOf other\n  }\n  prod.gw -> prod.o 'R'\n");
    await expectValidLikeC4(files);
    const { result, after } = remove(files, 'app.gw', true);
    expect(result).toEqual({
      removedRelationships: [],
      removedDeploymentRelationships: [{ source: { id: 'prod.gw' }, target: { id: 'prod.o' }, title: 'R' }],
      cascaded: [
        casc(files, 'm.c4', 'app.gw\n', 'instance-of'),
        casc(files, 'm.c4', 'prod.gw\n', 'predicate-item'),
        casc(files, 'm.c4', 'prod.gw {', 'style-target'),
      ],
    });
    expect(after['m.c4']).toBe(
      files['m.c4']!
        .replace('    gw = service {\n      sub = service\n    }\n', '')
        .replace('    gw = instanceOf app.gw\n', '')
        .replace("  prod.gw -> prod.o 'R'\n", '')
        .replace('    include prod.gw\n    style prod.gw {\n      color red\n    }\n', ''),
    );
    await expectGone(files, after, [
      ['m.c4', 'instance-of', 'app.gw'],
      ['m.c4', 'deployment-relationship-endpoint', 'prod.gw'],
      ['m.c4', 'deployment-relationship-endpoint', 'prod.o'],
      ['m.c4', 'predicate-item', 'prod.gw'],
      ['m.c4', 'style-target', 'prod.gw'],
    ]);
    await expectAcceptedWrite(files, after);
  });

  it('is RRE under D77 when the instance was the deployment view\'s only content (row 50)', async () => {
    const files = withViews('  deployment view dv {\n    include prod.gw\n  }\n');
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.gw', true).references).toEqual([
      ref(files, 'm.c4', 'app.gw\n', 'instance-of', true),
      ref(files, 'm.c4', 'prod.gw\n', 'predicate-item', true, 'dv'),
    ]);
  });
});

// ---------------------------------------------------------------------------
// Rows 51, 52: affected mode (D92)
// ---------------------------------------------------------------------------

describe('affected mode: the names of the subtree at unmodelled places (row 51)', () => {
  it('lists a short endpoint only when it links into the subtree', async () => {
    const files = { 'm.c4': `${SPEC}${MODEL}views {\n  dynamic view d {\n    other -> app.db\n    opt {\n      api -> other\n    }\n  }\n}\n` };
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', false).references).toEqual([ref(files, 'm.c4', 'api -> other', 'step-endpoint', true, 'd')]);
  });

  it('unrecovered tokens still protect the affected name', () => {
    const files = { 'm.c4': TWO, 'b.c4': "model {\n  a -> -> other.api 'q'\n}\n" };
    for (const cascade of [false, true]) {
      expect(expectRRE(files, 'app.api', cascade).references).toEqual([ref(files, 'b.c4', 'other.api', 'unrecovered', false)]);
    }

    const writtenTarget = 'app.api -> other';
    const incomplete = `views {
  dynamic view d {
    try { other -> app.db }
    catch /* retained comment */${writtenTarget}
    }
  }
}
`;
    const tokenOffset = incomplete.indexOf(writtenTarget);
    const { errors } = new C4Parser().parse(incomplete);
    expect(errors.some(({ offset, length }) => offset <= tokenOffset && tokenOffset < offset + length)).toBe(true);
    const recovered = { 'm.c4': SPEC + MODEL, 'b.c4': incomplete };
    expect(expectRRE(recovered, 'app.api', false).references).toEqual([
      ref(recovered, 'b.c4', writtenTarget, 'step-endpoint', true, 'd'),
    ]);
  });

  it('an imported name', async () => {
    const files = readFixture('refs-import');
    await expectValidLikeC4(files, { projects: ['main', 'other'] });
    for (const cascade of [false, true]) {
      expect(expectRRE(files, 'peer', cascade).references).toEqual([ref(files, 'main/model9.c4', 'peer }', 'global-or-import', false)]);
    }
  });

  // Inside `global { }` the references are modelled (lc4m-15.32.1 D184): resolved, not matched by name.
  it.each([
    ['an element FqnRef in a global predicate', { 'm.c4': `${SPEC}${MODEL}global {\n  predicateGroup g {\n    include api\n  }\n}\n` }, 'api\n  }', 'predicate-item', { type: 'predicateGroup', name: 'g' }],
    ['an element FqnRef in a global style', { 'm.c4': `${SPEC}${MODEL}global {\n  style gs api {\n    color red\n  }\n}\n` }, 'api {', 'style-target', { type: 'style', name: 'gs' }],
  ] as const)('%s that links into the subtree is listed with its definition', async (_, files, needle, role, definition) => {
    await expectValidLikeC4(files);
    for (const cascade of [false, true]) {
      expect(expectRRE(files, 'app.api', cascade).references).toEqual([gref(files, 'm.c4', needle, role, definition)]);
    }
  });

  it.each([
    ['a later dotted segment in a global predicate', `${TWO}global {\n  predicateGroup g {\n    include other.api\n  }\n}\n`],
    ['a later dotted segment in a global style', `${TWO}global {\n  style gs other.api {\n    color red\n  }\n}\n`],
  ])('%s that links to another element does not block', SLOW, async (_, source) => {
    const files: Files = { 'm.c4': source };
    await expectValidLikeC4(files);
    const { after } = remove(files, 'app.api', false);
    expect(after['m.c4']).toBe(source.replace('  app = system {\n    api = service\n', '  app = system {\n'));
    await expectAcceptedWrite(files, after);
  });
});

describe('affected mode negatives (row 52)', SLOW, () => {
  it.each([
    ['a longer identifier', "    opt {\n      apis -> other\n    }\n"],
    ['a comment', "    opt {\n      // api\n      other -> app.db\n    }\n"],
    ['a string', "    opt {\n      other -> app.db 'api'\n    }\n"],
  ])('%s does not block', async (_, block) => {
    const files: Files = {
      'm.c4': `${SPEC}${MODEL.replace('  other = system\n', '  other = system\n  apis = system\n')}views {\n  dynamic view d {\n    other -> app.db\n${block}  }\n}\n`,
    };
    await expectValidLikeC4(files);
    const { after } = remove(files, 'app.api', false);
    expect(after['m.c4']).toBe(files['m.c4']!.replace('    api = service\n', ''));
    await expectAcceptedWrite(files, after);
  });
});

// ---------------------------------------------------------------------------
// Row 53: D104
// ---------------------------------------------------------------------------

describe('an unknown element and a refused edit are plain InvalidWriteError (row 53, D104, D113)', () => {
  it.each([
    ['an unknown FQN', { 'm.c4': `${SPEC}${MODEL}` }, 'app.nope'],
    ['a file with a stray }', { 'm.c4': `${SPEC}${MODEL}}\n` }, 'app.api'],
  ])('%s', (_, files: Files, fqn) => {
    const m = LikeC4Mutator.fromFiles(files);
    const elements = m.listElements();
    let error: unknown;
    try {
      m.removeElement(fqn);
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect(error).not.toBeInstanceOf(ReferencedRemovalError);
    expect((error as InvalidWriteError).field).toBe('fqn');
    expect(m.serialize()).toEqual(files);
    expect(m.listElements()).toEqual(elements);
  });
});

// ---------------------------------------------------------------------------
// Rows 54–56: the fixtures
// ---------------------------------------------------------------------------

describe('the default mode removes only owned references (row 54)', SLOW, () => {
  it('removing box from refs-catalog removes only its relationship', async () => {
    const files = readFixture('refs-catalog');
    const { result, after } = remove(files, 'box', false);
    expect(result).toEqual({ removedRelationships: [{ source: 'customer', target: 'box', title: 'owns' }] });
    expect(after['model9.c4']).toBe(files['model9.c4']!.replace("  box = host 'Box'\n", '').replace("  customer -> box 'owns'\n", ''));
    for (const file of Object.keys(files).filter((f) => f !== 'model9.c4')) expect(after[file]).toBe(files[file]);
    await expectGone(files, after, [
      ['model9.c4', 'relationship-endpoint', 'customer'],
      ['model9.c4', 'relationship-endpoint', 'box'],
    ]);
    await expectAcceptedWrite(files, after);
  });
});

describe('a cascade in a CRLF file (row 55)', SLOW, () => {
  it('keeps CRLF and every byte outside the removed ranges', async () => {
    const files = readFixture('refs-flows');
    // P: the views file is CRLF.
    expect(files['views10.c4']!.includes('\r\n')).toBe(true);
    const { result, after } = remove(files, 'rack', true);
    // LikeC4's document order sorts names naturally: views2.c4 before views10.c4.
    expect(result.cascaded).toEqual([
      casc(files, 'views2.c4', 'rack, platform.worker', 'predicate-item'),
      casc(files, 'views10.c4', 'rack, platform.worker', 'predicate-item'),
    ]);
    expect(after['views10.c4']).toBe(files['views10.c4']!.replace('client -[calls]-> rack, ', ''));
    expect(/(?<!\r)\n/.test(after['views10.c4']!)).toBe(false);
    expect(after['views2.c4']).toBe(files['views2.c4']!.replace('client -[calls]-> rack, ', ''));
    expect(after['model.c4']).toBe(files['model.c4']!.replace("  rack = cluster 'Rack'\n", '').replace("  client -[calls]-> rack 'monitors'\n", ''));
    await expectGone(files, after, [
      ['model.c4', 'relationship-endpoint', 'client'],
      ['model.c4', 'relationship-endpoint', 'rack'],
      ['views10.c4', 'predicate-item', 'client'],
      ['views10.c4', 'predicate-item', 'rack'],
      ['views2.c4', 'predicate-item', 'client'],
      ['views2.c4', 'predicate-item', 'rack'],
    ]);
    await expectAcceptedWrite(files, after);
  });
});

it('uses original UTF-16 coordinates for signed view rules and cascades', SLOW, async () => {
  const viewFile = 'views.c4';
  const views = '\uFEFF/* 🧭 */ views { view first { include doomed, keep } }\r\n'
    + 'views { view second {\r\n  include doomed, keep\r\n} }';
  const model = 'specification { element service }\nmodel {\n  doomed = service\n  keep = service\n}\n';
  const files = { [viewFile]: views, 'model.c4': model };
  const mutator = LikeC4Mutator.fromFiles(files);
  const firstRule = mutator.getView('first')!.rules[0]!;
  const secondRule = mutator.getView('second')!.rules[0]!;
  expect(firstRule.sourceRange).toEqual({ offset: 31, end: 51, line: 0, column: 31 });
  expect(secondRule.sourceRange).toEqual({ offset: 82, end: 102, line: 2, column: 2 });
  expect(firstRule.text).toBe('include doomed, keep');
  expect(secondRule.text).toBe('include doomed, keep');

  const error = expectRRE(files, 'doomed', false, mutator);
  const positions = [
    { file: viewFile, line: 1, column: 40, role: 'predicate-item' },
    { file: viewFile, line: 3, column: 11, role: 'predicate-item' },
  ];
  expect(error.references).toEqual([
    { ...positions[0], view: 'first', cascadable: true },
    { ...positions[1], view: 'second', cascadable: true },
  ]);
  expect(mutator.removeElement('doomed', { cascade: true }).cascaded).toEqual(positions);
  const edited = mutator.serialize();
  expect(edited).toEqual({
    [viewFile]: '\uFEFF/* 🧭 */ views { view first { include keep } }\r\n'
      + 'views { view second {\r\n  include keep\r\n} }',
    'model.c4': 'specification { element service }\nmodel {\n  keep = service\n}\n',
  });
  const retained = await linkedCatalogueReferences({ ...edited, [viewFile]: edited[viewFile]!.slice(1) });
  expect(retained.filter(({ role }) => role === 'predicate-item').map(({ target }) => target))
    .toEqual([{ model: 'keep' }, { model: 'keep' }]);
});

describe('a removal after a write that shifts positions (row 56)', SLOW, () => {
  it('reports the cascade at the positions of the state before the removal', async () => {
    const fx = readFixture('refs-flows');
    // One file holds the model and the views below it, so an element added to the model shifts the views.
    const files: Files = { ...fx, 'model.c4': `${fx['model.c4']}\n${fx['views10.c4']!.replace(/\r\n/g, '\n')}` };
    delete files['views10.c4'];
    await expectValidLikeC4(files);
    const m = LikeC4Mutator.fromFiles(files);
    m.addElement('platform', { name: 'cache', kind: 'component' });
    const shifted = m.serialize();
    // P: the addition moved the referencing statement down.
    expect(at(shifted, 'model.c4', 'rack, platform.worker').line).toBeGreaterThan(at(files, 'model.c4', 'rack, platform.worker').line);
    const result = m.removeElement('rack', { cascade: true });
    expect(result.cascaded).toEqual([
      casc(shifted, 'model.c4', 'rack, platform.worker', 'predicate-item'),
      casc(shifted, 'views2.c4', 'rack, platform.worker', 'predicate-item'),
    ]);
    const after = m.serialize();
    await expectGone(shifted, after, [
      ['model.c4', 'relationship-endpoint', 'client'],
      ['model.c4', 'relationship-endpoint', 'rack'],
      ['model.c4', 'predicate-item', 'client'],
      ['model.c4', 'predicate-item', 'rack'],
      ['views2.c4', 'predicate-item', 'client'],
      ['views2.c4', 'predicate-item', 'rack'],
    ]);
    await expectAcceptedWrite(shifted, after);
  });
});

// ---------------------------------------------------------------------------
// Review fix (codex C1): neighbouring removed constructs on one line
// ---------------------------------------------------------------------------

describe('two removed rules on one line (review fix of row 38)', SLOW, () => {
  const VIEWS = '  view v {\n    include other\n    exclude app.api exclude app.api\n  }\n';

  it.each([
    ['LF', (text: string) => text],
    ['CRLF', (text: string) => text.replace(/\n/g, '\r\n')],
  ])('%s: the line goes, every other byte stays', async (_, eol) => {
    const files: Files = { 'm.c4': eol(`${SPEC}${MODEL}views {\n${VIEWS}}\n`) };
    await expectValidLikeC4(files);
    const { result, after } = remove(files, 'app.api', true);
    expect(result.cascaded).toEqual([
      casc(files, 'm.c4', 'app.api exclude', 'predicate-item'),
      casc(files, 'm.c4', 'app.api', 'predicate-item', 1),
    ]);
    expect(after['m.c4']).toBe(eol(`${SPEC}${MODEL.replace('    api = service\n', '')}views {\n  view v {\n    include other\n  }\n}\n`));
    await expectAcceptedWrite(files, after);
  });
});

// ---------------------------------------------------------------------------
// Review fix (fable F1): a par block left with discarded statements only (D40)
// ---------------------------------------------------------------------------

describe('a cascade that leaves a par block of discarded statements is RRE (review fix of row 38, D40)', () => {
  it('lists the references like any other rejection', async () => {
    // An empty opt block contributes no step; LikeC4 would drop the par block.
    const files: Files = {
      'm.c4': `${SPEC}${MODEL}views {\n  dynamic view d {\n    other -> app.db\n    par {\n      app.api -> other\n      opt {\n      }\n    }\n  }\n}\n`,
    };
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', true).references).toEqual([ref(files, 'm.c4', 'app.api -> other', 'step-endpoint', true, 'd')]);
  });
});

// ---------------------------------------------------------------------------
// Strengthened after the mutation run of lc4m-15.30
// ---------------------------------------------------------------------------

describe('cascades a view keeps content through (rows 38, 39, 47, D40)', SLOW, () => {
  statementCases([
    {
      name: 'a dynamic view keeps an include of another element',
      views: '  dynamic view d {\n    app.api -> other\n    include other\n  }\n',
      after: '  dynamic view d {\n    include other\n  }\n',
      refs: [['app.api -> other', 'step-endpoint', 'd']],
      gone: [
        ['step-endpoint', 'app.api'],
        ['step-endpoint', 'other'],
      ],
    },
    {
      name: 'a view without content of its own loses a style rule',
      views: '  view base {\n    include other\n  }\n  view child extends base {\n    style app.api {\n      color red\n    }\n  }\n',
      after: '  view base {\n    include other\n  }\n  view child extends base {\n  }\n',
      refs: [['app.api {', 'style-target', 'child']],
      gone: [['style-target', 'app.api']],
    },
    {
      name: 'a group keeps its other include',
      views: '  view v {\n    include other\n    group {\n      include app.api\n      include app.db\n    }\n  }\n',
      after: '  view v {\n    include other\n    group {\n      include app.db\n    }\n  }\n',
      refs: [['app.api\n      include', 'predicate-item', 'v']],
      gone: [['predicate-item', 'app.api']],
    },
    {
      name: 'include other, api, api.*',
      views: '  view v {\n    include other, app.api, app.api.*\n  }\n',
      after: '  view v {\n    include other\n  }\n',
      refs: [
        ['app.api, app.api.*', 'predicate-item', 'v'],
        ['app.api.*', 'predicate-item', 'v'],
      ],
      gone: [
        ['predicate-item', 'app.api'],
        ['predicate-item', 'app.api'],
      ],
    },
    {
      name: 'two removed rules separated by two spaces',
      views: '  view v {\n    include *\n    exclude app.api  exclude app.api\n  }\n',
      after: '  view v {\n    include *\n  }\n',
      refs: [
        ['app.api  exclude', 'predicate-item', 'v'],
        ['app.api\n', 'predicate-item', 'v'],
      ],
      gone: [
        ['predicate-item', 'app.api'],
        ['predicate-item', 'app.api'],
      ],
    },
    {
      name: 'two removed style rules that touch',
      views: '  view v {\n    include *\n    style app.api {\n      color red\n    }style app.api {\n      color blue\n    }\n  }\n',
      after: '  view v {\n    include *\n  }\n',
      refs: [
        ['app.api {\n      color red', 'style-target', 'v'],
        ['app.api {\n      color blue', 'style-target', 'v'],
      ],
      gone: [
        ['style-target', 'app.api'],
        ['style-target', 'app.api'],
      ],
    },
  ]);
});

describe('references written before the model block (rows 35, 51)', () => {
  it('lists a view written before the model in the same file', async () => {
    const files: Files = { 'm.c4': `${SPEC}views {\n  view v {\n    include app.api, other\n  }\n}\n${MODEL}` };
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', false).references).toEqual([ref(files, 'm.c4', 'app.api, other', 'predicate-item', true, 'v')]);
  });

  it('lists an instanceOf written before the model in the same file', async () => {
    const files: Files = { 'm.c4': `${SPEC}deployment {\n  vm p {\n    i = instanceOf app.api\n  }\n}\n${MODEL}` };
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', false).references).toEqual([ref(files, 'm.c4', 'app.api\n', 'instance-of', true)]);
  });

  it.each([false, true])('lists a global predicate written before the model, cascade %s', async (cascade) => {
    const files: Files = { 'm.c4': `${SPEC}global {\n  predicateGroup g {\n    include api\n  }\n}\n${MODEL}` };
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', cascade).references).toEqual([gref(files, 'm.c4', 'api\n  }', 'predicate-item', { type: 'predicateGroup', name: 'g' })]);
  });
});

describe('a view extending a view that names the element (row 48)', SLOW, () => {
  const files: Files = { 'm.c4': `${SPEC}${MODEL}views {\n  view s {\n    include app.api, other\n  }\n  view e extends s {\n    include other\n  }\n}\n` };

  it('lists only the include by default', async () => {
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'app.api', false).references).toEqual([ref(files, 'm.c4', 'app.api, other', 'predicate-item', true, 's')]);
  });

  it('cascades only the include', async () => {
    const { result, after } = remove(files, 'app.api', true);
    expect(result.cascaded).toEqual([casc(files, 'm.c4', 'app.api, other', 'predicate-item')]);
    expect(after['m.c4']).toBe(files['m.c4']!.replace('    api = service\n', '').replace('include app.api, other', 'include other'));
    await expectAcceptedWrite(files, after);
  });
});

describe('the deployment relationships of a cascaded instance (row 49)', SLOW, () => {
  it('lists exactly the removed ones, a title-less one without a title', async () => {
    const files = withViews('  deployment view dv {\n    include prod.o\n    include prod.gw\n  }\n');
    files['m.c4'] = files['m.c4']!
      .replace('    gw = instanceOf app.gw\n', '    gw = instanceOf app.gw {\n      -> prod.o\n    }\n')
      .replace('    o = instanceOf other\n  }\n', "    o = instanceOf other\n  }\n  vm r\n  prod.gw -> prod.o 'R'\n  prod.o -> r 'keep'\n");
    await expectValidLikeC4(files);
    const { result, after } = remove(files, 'app.gw', true);
    expect(result.removedDeploymentRelationships).toStrictEqual([
      { source: { id: 'prod.gw' }, target: { id: 'prod.o' } },
      { source: { id: 'prod.gw' }, target: { id: 'prod.o' }, title: 'R' },
    ]);
    expect(after['m.c4']).toContain("  prod.o -> r 'keep'\n");
    await expectAcceptedWrite(files, after);
  });
});

describe('unrecovered text and the removed element’s range (row 51)', () => {
  it.each([false, true])('lists a subtree name written right after the element’s closing brace, cascade %s', (cascade) => {
    const files: Files = { 'm.c4': `${SPEC}model {\n  app = system {\n    db = service\n    api = service {\n    } api\n  }\n}\n` };
    expect(expectRRE(files, 'app.api', cascade).references).toEqual([ref(files, 'm.c4', 'api\n  }\n}', 'unrecovered', false)]);
  });
});

describe('the order of the listed references (row 51)', () => {
  it('lists the references by file, then by position, unmodelled ones included', () => {
    const files: Files = {
      'a.c4': `${SPEC}${MODEL}global {\n  predicateGroup g {\n    include api\n  }\n}\nviews {\n  view v {\n    include app.api, other\n  }\n}\n`,
      'b.c4': 'views {\n  view w {\n    include app.api, other\n  }\n}\n',
    };
    expect(expectRRE(files, 'app.api', false).references).toEqual([
      gref(files, 'a.c4', 'api\n  }', 'predicate-item', { type: 'predicateGroup', name: 'g' }),
      ref(files, 'a.c4', 'app.api, other', 'predicate-item', true, 'v'),
      ref(files, 'b.c4', 'app.api, other', 'predicate-item', true, 'w'),
    ]);
  });

  it('gives a global reference between views no view, also when another file has a view at its offset', () => {
    const a = `${SPEC}${MODEL}views {\n  view v1 {\n    include other\n  }\n}\nglobal {\n  predicateGroup g {\n    include api\n  }\n}\nviews {\n  view v2 {\n    include other\n  }\n}\n`;
    const offset = a.indexOf('api\n  }\n}\nviews {\n  view v2');
    // A view in b.c4 whose declaration spans the offset of the global reference in a.c4.
    const head = 'views {\n  view w {\n    include other\n';
    const b = `${head}${'    // padding\n'.repeat(Math.ceil(offset / 15) + 1)}  }\n}\n`;
    expect(b.length).toBeGreaterThan(offset);
    const files: Files = { 'a.c4': a, 'b.c4': b };
    expect(expectRRE(files, 'app.api', false).references).toEqual([
      gref(files, 'a.c4', 'api\n  }\n}\nviews {\n  view v2', 'predicate-item', { type: 'predicateGroup', name: 'g' }),
    ]);
  });
});

describe('removals next to unresolved and broken constructs (row 54)', () => {
  it('removes an element with cascade while a deployment relationship does not resolve', () => {
    const files: Files = { 'm.c4': `${SPEC}${MODEL}deployment {\n  vm p {\n    o = instanceOf other\n  }\n  p.o -> p.ghost\n}\n` };
    const { result, after } = remove(files, 'app.db', true);
    expect(result).toEqual({ removedRelationships: [], cascaded: [] });
    expect(after['m.c4']).toBe(files['m.c4']!.replace('    db = service\n', ''));
  });

  it('removes an element while another file has an extend without a target', () => {
    const files: Files = { 'm.c4': `${SPEC}${MODEL}`, 'b.c4': 'model {\n  extend {\n  }\n}\n' };
    const { after } = remove(files, 'app.db', false);
    expect(after).toEqual({ ...files, 'm.c4': files['m.c4']!.replace('    db = service\n', '') });
  });

  it('rejects a removal that makes a surviving reference link to another element', async () => {
    // `api` is ambiguous below the model block, so LikeC4 links it to the root api of b.c4; without app.api it would link to other.api.
    const files: Files = {
      'a.c4': `${SPEC}model {\n  app = system {\n    api = service\n  }\n  other = system {\n    api = service\n  }\n  client = system\n  client -> api 'calls'\n}\n`,
      'b.c4': 'model {\n  api = system\n}\n',
    };
    expect((await linkedCatalogueReferences(files)).filter((r) => r.text === 'api').map((r) => r.target)).toEqual([{ model: 'api' }]);
    const m = LikeC4Mutator.fromFiles(files);
    let error: unknown;
    try {
      m.removeElement('app.api');
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('fqn');
    expect(m.serialize()).toEqual(files);
  });
});

describe('a view of an element a descendant name shadows (row 35)', () => {
  it.each([false, true])('is RRE with cascade %s, the of not cascadable', async (cascade) => {
    const files: Files = { 'm.c4': "specification {\n  element s\n}\nmodel {\n  a = s {\n    b = s {\n      a = s\n    }\n  }\n}\nviews {\n  view v of a.b {\n    include *\n  }\n}\n" };
    await expectValidLikeC4(files);
    expect(expectRRE(files, 'a.b', cascade).references).toEqual([ref(files, 'm.c4', 'a.b {', 'view-of', false, 'v')]);
  });
});

describe('affected mode: names by segment and class (rows 51, 52)', () => {
  it('accepts a removal whose name is a non-last segment of a global reference that links elsewhere (lc4m-15.32.1 D184)', SLOW, async () => {
    const files: Files = {
      'm.c4': `${SPEC}model {\n  app = system {\n    other = service\n  }\n  other = system {\n    api = service\n  }\n}\nglobal {\n  predicateGroup g {\n    include other.api\n  }\n}\n`,
    };
    await expectValidLikeC4(files);
    const { after } = remove(files, 'app.other', false);
    expect(after['m.c4']).toBe(files['m.c4']!.replace('  app = system {\n    other = service\n  }\n', '  app = system {\n  }\n'));
    await expectAcceptedWrite(files, after);
  });

  it('does not block on a relationship kind of the removed name in an opaque step', async () => {
    const files: Files = {
      'm.c4': `${SPEC.replace('  tag t\n', '  tag t\n  relationship api\n')}${MODEL}views {\n  dynamic view d {\n    other -> app.db\n    opt {\n      other -[api]-> app.db\n    }\n  }\n}\n`,
    };
    await expectValidLikeC4(files);
    const { after } = remove(files, 'app.api', false);
    expect(after['m.c4']).toBe(files['m.c4']!.replace('    api = service\n', ''));
    await expectAcceptedWrite(files, after);
  });

  it('reports an imported name as global-or-import', () => {
    const fixture = readFixture('refs-import');
    const files: Files = {
      ...fixture,
      'main/model9.c4': fixture['main/model9.c4']!.replace("  local = module 'Local'\n", "  local = module 'Local' {\n    peer = module 'Local peer'\n  }\n"),
    };
    for (const cascade of [false, true]) {
      expect(expectRRE(files, 'local.peer', cascade).references).toContainEqual(ref(files, 'main/model9.c4', 'peer }', 'global-or-import', false));
    }
  });
});

describe('an untouched par block of discarded statements (D40)', SLOW, () => {
  it('does not block a cascade of a top-level step elsewhere in the view', async () => {
    const files: Files = {
      'm.c4': `${SPEC}${MODEL}views {\n  dynamic view d {\n    other -> app.db\n    par {\n      opt {\n      }\n    }\n    app.api -> other\n  }\n}\n`,
    };
    // P: LikeC4 accepts the par block of discarded statements on its own.
    await expectValidLikeC4(files);
    const { result, after } = remove(files, 'app.api', true);
    expect(result.cascaded).toEqual([casc(files, 'm.c4', 'app.api -> other', 'step-endpoint')]);
    expect(after['m.c4']).toBe(files['m.c4']!.replace('    api = service\n', '').replace('    app.api -> other\n', ''));
    await expectAcceptedWrite(files, after);
  });
});
