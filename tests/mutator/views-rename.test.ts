/**
 * Renaming a view in a flat mutator (lc4m-59 US-1, SC-001, INV-3; rows
 * R019, R020 and R025 of the lc4m-59 test matrix): the declaration and
 * every reference role that links to it are rewritten; unrelated text with
 * the same spelling stays; the no-op, selection and `newId` refusals; and
 * the bytes around the rewritten tokens.
 *
 * Expected sides: the files written by hand from the inputs (each replaced
 * spelling counted), and LikeC4 1.60.0's linker (`linkedViewReferences`):
 * after the rename, each reference that linked to the old view links to
 * the new id and every other reference is unchanged.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { expectValidLikeC4, linkedViewReferences, type LinkedViewReference } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

/**
 * Every reference role of US-1: `navigateTo` in an element predicate's
 * `with` (`child`, and `links` to the deployment view), in a relation
 * predicate's `with` (`other`), in a dynamic step (`flow`), in a model and
 * in a deployment relationship body, and in a global predicate's `with`;
 * `extends` (`child`).  Unrelated text spelled like a view: the element
 * `v` (and `include v` in `other`), the title `'v'`, a comment.
 */
const FILES: Files = {
  'model.c4': `specification {
  element system
  deploymentNode node
}
model {
  // v and flow are view names
  v = system 'v'
  app = system {
    web = system
    api = system
    web -> api {
      navigateTo flow
    }
  }
}
deployment {
  prod = node {
    w1 = instanceOf app.web
    a1 = instanceOf app.api
    w1 -> a1 {
      navigateTo flow
    }
  }
}
global {
  predicateGroup g {
    include app.api with { navigateTo v }
  }
}
`,
  'views.c4': `views {
  view v of app {
    title 'v'
    include *
  }
  view child extends v {
    include app.web with { navigateTo v }
  }
  view other {
    include app.web -> app.api with { navigateTo flow }
    include v
  }
  dynamic view flow {
    app.web -> app.api {
      navigateTo flow
    }
  }
  deployment view dep {
    include prod.**
  }
  view links {
    include app.api with { navigateTo dep }
  }
}
`,
};

/** `text` with every `[from, to]` replaced; each `from` must occur `count` times. */
function replaced(text: string, replacements: ReadonlyArray<readonly [from: string, to: string, count: number]>): string {
  return replacements.reduce((current, [from, to, count]) => {
    expect(current.split(from).length - 1, `'${from}'`).toBe(count);
    return current.split(from).join(to);
  }, text);
}

/** `write` throws an `InvalidWriteError` on `field`, and no file changes. */
function expectRefused(mutator: LikeC4Mutator, field: string, write: () => unknown): void {
  const before = mutator.serialize();
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, field).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(mutator.serialize()).toEqual(before);
}

const RENAMES = [
  {
    type: 'element',
    id: 'v',
    newId: 'renamedV',
    files: {
      'model.c4': [['navigateTo v }', 'navigateTo renamedV }', 1]],
      'views.c4': [['view v of app {', 'view renamedV of app {', 1], ['extends v {', 'extends renamedV {', 1], ['navigateTo v }', 'navigateTo renamedV }', 1]],
    },
    roles: ['elementWithNavigateTo', 'elementWithNavigateTo', 'extends'],
  },
  {
    type: 'dynamic',
    id: 'flow',
    newId: 'renamedFlow',
    files: {
      'model.c4': [['navigateTo flow\n', 'navigateTo renamedFlow\n', 2]],
      'views.c4': [['navigateTo flow }', 'navigateTo renamedFlow }', 1], ['dynamic view flow {', 'dynamic view renamedFlow {', 1], ['navigateTo flow\n', 'navigateTo renamedFlow\n', 1]],
    },
    roles: ['deploymentRelationshipNavigateTo', 'relationWithNavigateTo', 'relationshipNavigateTo', 'stepNavigateTo'],
  },
  {
    type: 'deployment',
    id: 'dep',
    newId: 'renamedDep',
    files: {
      'views.c4': [['deployment view dep {', 'deployment view renamedDep {', 1], ['navigateTo dep }', 'navigateTo renamedDep }', 1]],
    },
    roles: ['elementWithNavigateTo'],
  },
] as const;

/** The references of `before` as they read after renaming the view `id` to `newId`. */
function renamedReferences(before: readonly LinkedViewReference[], id: string, newId: string): LinkedViewReference[] {
  return before.map((reference) => ({
    ...reference,
    view: reference.view === id ? newId : reference.view,
    ...(reference.target && 'view' in reference.target && reference.target.view === id && { text: newId, target: { view: newId } }),
  }));
}

describe('renameView rewrites every reference role (R019)', SLOW, () => {
  it.each(RENAMES)('a $type view: the declaration and every reference to it, and nothing else', async ({ id, newId, files }) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const result = m.renameView(id, newId);

    const expected: Files = { ...FILES };
    for (const [file, replacements] of Object.entries(files)) expected[file] = replaced(FILES[file]!, replacements);
    expect(m.serialize()).toEqual(expected);
    expect(result).toEqual({ changedFiles: Object.keys(files) });
    // Unrelated text with the same spelling stays.
    expect(m.serialize()['model.c4']).toContain("  // v and flow are view names\n  v = system 'v'\n");
    expect(m.serialize()['views.c4']).toContain("    title 'v'\n");
    expect(m.serialize()['views.c4']).toContain('    include v\n');
    expect(m.getView(newId)?.id).toBe(newId);
    expect(m.getView(id)).toBeNull();
    await expectValidLikeC4(m.serialize());
  });

  it.each(RENAMES)("a $type view: LikeC4 links each reference to the old view to the new id, every other unchanged", async ({ id, newId, roles }) => {
    const before = await linkedViewReferences(FILES);
    const linked = before.filter((reference) => reference.target && 'view' in reference.target && reference.target.view === id);
    expect(linked.map(({ role }) => role).sort()).toEqual([...roles].sort());

    const m = LikeC4Mutator.fromFiles(FILES);
    m.renameView(id, newId);
    expect(await linkedViewReferences(m.serialize())).toEqual(renamedReferences(before, id, newId));
  });
});

describe('renameView no-op, selection and newId refusals (R020)', SLOW, () => {
  it('renaming to the current id changes nothing', () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expect(m.renameView('v', 'v')).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual(FILES);
  });

  it('an unknown id and a duplicated id are refused on id', () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expectRefused(m, 'id', () => m.renameView('nope', 'fresh'));
    const twice = LikeC4Mutator.fromFiles({ ...FILES, 'more.c4': 'views {\n  view v {\n    include *\n  }\n}\n' });
    expectRefused(twice, 'id', () => twice.renameView('v', 'fresh'));
  });

  it("an unnamed view's address is refused on id: an unnamed view has no id to rename", () => {
    const m = LikeC4Mutator.fromFiles({ ...FILES, 'u.c4': 'views {\n  view {\n    include *\n  }\n}\n' });
    expectRefused(m, 'id', () => m.renameView({ file: 'u.c4', occurrence: 1 } as never, 'fresh'));
  });

  it('unprovable references the rename does not affect do not refuse it: only the declaration and its navigateTo change', () => {
    // `include v` in `view x of root` has two candidates (root.a.v, root.b.v); `navigateTo dup` has two (dup in a.c4 and b.c4).
    const model = 'specification { element system }\nmodel {\n  root = system {\n    a = system {\n      v = system\n    }\n    b = system {\n      v = system\n    }\n  }\n}\n';
    const views = (id: string) => `views {\n  view ${id} {\n    include *\n  }\n  view x of root {\n    include v\n  }\n  view n {\n`
      + `    include root with { navigateTo dup }\n    include root with { navigateTo ${id} }\n  }\n  view dup {\n    include *\n  }\n}\n`;
    const files = { 'a.c4': model + views('v'), 'b.c4': 'views {\n  view dup {\n    include *\n  }\n}\n' };
    const m = LikeC4Mutator.fromFiles(files);

    expect(m.renameView('v', 'renamedV')).toEqual({ changedFiles: ['a.c4'] });
    expect(m.serialize()).toEqual({ ...files, 'a.c4': model + views('renamedV') });
  });

  it('renaming to the id a dangling navigateTo spells is written, and LikeC4 then links it to the renamed view', async () => {
    const model = 'specification { element system }\nmodel {\n  app = system\n}\n';
    const views = (id: string) => `views {\n  view ${id} {\n    include *\n  }\n  view w {\n    include app with { navigateTo x }\n  }\n}\n`;
    const files = { 'a.c4': model + views('v') };
    const navigateTo = async (source: Files) =>
      (await linkedViewReferences(source)).find((reference) => reference.role === 'elementWithNavigateTo')!.target;
    expect(await navigateTo(files)).toBeNull();
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.renameView('v', 'x')).toEqual({ changedFiles: ['a.c4'] });
    expect(m.serialize()).toEqual({ 'a.c4': model + views('x') });
    expect(await navigateTo(m.serialize())).toEqual({ view: 'x' });
  });

  it.each(['a.b', '', '1 x'])('newId %j, not one identifier, is refused on newId', (newId) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expectRefused(m, 'newId', () => m.renameView('v', newId));
  });

  it.each([
    { name: 'with a body', newId: 'child' },
    { name: 'without a body', newId: 'stub' },
  ])('a newId declared by another authored view $name is refused on newId', ({ newId }) => {
    const m = LikeC4Mutator.fromFiles({ ...FILES, 'stub.c4': 'views {\n  view stub\n}\n' });
    expectRefused(m, 'newId', () => m.renameView('v', newId));
  });
});

describe('renameView keeps the bytes around the rewritten tokens (R025)', SLOW, () => {
  it('on a BOM + CRLF file with comments next to the references, only the name tokens change', () => {
    const source = '﻿' + [
      'specification { element system }',
      'model { s = system }',
      'views {',
      '  // the view v',
      '  view v { // declared here',
      '    include *',
      '  }',
      '  view x extends v { /* extends v */',
      '    include s with { navigateTo v } // navigates to v',
      '  }',
      '}',
      '',
    ].join('\r\n');
    const m = LikeC4Mutator.fromFiles({ 'a.c4': source });
    expect(m.renameView('v', 'renamed')).toEqual({ changedFiles: ['a.c4'] });

    const expected = replaced(source, [
      ['  view v { //', '  view renamed { //', 1],
      ['extends v { /*', 'extends renamed { /*', 1],
      ['navigateTo v } //', 'navigateTo renamed } //', 1],
    ]);
    expect(m.serialize()['a.c4']).toBe(expected);
    expect(expected.startsWith('﻿')).toBe(true);
    expect(expected.split('\r\n')).toHaveLength(source.split('\r\n').length);
    expect(expected).not.toMatch(/[^\r]\n/);
  });
});
