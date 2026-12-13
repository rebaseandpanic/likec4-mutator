/**
 * Setting, replacing, switching and clearing an element view's `of` and
 * `extends` through `updateView` (lc4m-59 US-5, SC-005, SC-004, INV-3;
 * rows R041, R042, R045, R046 and R048 of the lc4m-59 test matrix): the
 * clause transitions on a named and an addressed unnamed view, the clause
 * refusals and the final-`extends` cycle check (P5), the references of the
 * whole `extends` chain in both directions, the patch evaluation without
 * conversion, and the bytes around a clause edit.
 *
 * Expected sides: the header text written by hand, LikeC4 1.60.0's parse
 * (`parsedViews`: `viewOf`, `extends`) and linking
 * (`linkedCatalogueReferences`), and the refusal fields the spec names.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError, ViewIdentityError } from '../../src/mutator/write-checks.js';
import type { ViewSelector } from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences, parsedViews } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

/** `app` and `other` each have a child `api`; `a` and `third` have none. */
const SPEC = `specification {
  element system
}
model {
  app = system {
    api = system
  }
  other = system {
    api = system
  }
  a = system
  third = system
}
`;

/** `p` (plain), `q of app`, the edited `v`, an unnamed `view of a` titled `U` (v.c4 #1), and a dynamic `d`. */
const VIEWS = `${SPEC}views {
  view p {
    include *
  }
  view q of app {
    include *
  }
  view v {
    include *
  }
  view of a {
    title 'U'
    include *
  }
  dynamic view d {
    a -> app
  }
}
`;

const UNNAMED: ViewSelector = { file: 'v.c4', occurrence: 1 };

/** `write` throws an `InvalidWriteError` on `field`, and no file changes.  Returns the error. */
function refused(mutator: LikeC4Mutator, field: string, write: () => unknown): InvalidWriteError {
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
  return error as InvalidWriteError;
}

/** The header line of the declaration that `marker` (its title or name line) identifies in `text`. */
function headerOf(text: string, marker: RegExp): string {
  const match = marker.exec(text);
  expect(match, String(marker)).not.toBeNull();
  return match![1]!;
}

/** The native `viewOf` and `extends` of the parsed view `pick` selects. */
async function nativeClauses(files: Files, pick: (view: { id: string; title: string | null }) => boolean) {
  const entry = (await parsedViews(files)).find((candidate) => pick(candidate.view));
  expect(entry, 'the view is parsed').toBeDefined();
  return { viewOf: entry!.view.viewOf, extends: entry!.view.extends };
}

describe('clause transitions (R041)', SLOW, () => {
  const STEPS: Array<{ patch: { target?: string | null; extends?: string | null }; header: string; of?: string; extends?: string }> = [
    { patch: { target: 'app' }, header: 'view v of app {', of: 'app' },
    { patch: { target: 'other' }, header: 'view v of other {', of: 'other' },
    { patch: { target: null }, header: 'view v {' },
    { patch: { extends: 'p', target: null }, header: 'view v extends p {', extends: 'p' },
    { patch: { extends: 'q' }, header: 'view v extends q {', extends: 'q' },
    { patch: { target: 'app', extends: null }, header: 'view v of app {', of: 'app' },
  ];

  it('on the named view v, each write rereads as requested through getView and native parsedViews', async () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': VIEWS });
    for (const { patch, header, of, extends: parent } of STEPS) {
      expect(m.updateView('v', patch), JSON.stringify(patch)).toEqual({ changedFiles: ['v.c4'] });
      const text = m.serialize()['v.c4']!;
      expect(headerOf(text, /^ {2}(view v\b[^\n]*)$/m)).toBe(header);
      expect(m.getView('v')?.of?.text).toBe(of);
      expect(m.getView('v')?.extends?.text).toBe(parent);
      expect(await nativeClauses(m.serialize(), (view) => view.id === 'v')).toEqual({ viewOf: of, extends: parent });
      expect(text.replace(/^ {2}view v\b[^\n]*$/m, '')).toBe(VIEWS.replace(/^ {2}view v\b[^\n]*$/m, ''));
    }
  });

  it('{ extends: null } clears a written extends', async () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': VIEWS.replace('  view v {', '  view v extends p {') });
    expect(m.updateView('v', { extends: null })).toEqual({ changedFiles: ['v.c4'] });
    expect(m.serialize()['v.c4']).toBe(VIEWS);
    expect(await nativeClauses(m.serialize(), (view) => view.id === 'v')).toEqual({ viewOf: undefined, extends: undefined });
  });

  it('on the addressed unnamed view, of is replaced, cleared, switched to extends and cleared again', async () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': VIEWS });
    const STEPS_UNNAMED: Array<{ patch: { target?: string | null; extends?: string | null }; header: string; of?: string; extends?: string }> = [
      { patch: { target: 'other' }, header: 'view of other {', of: 'other' },
      { patch: { target: null }, header: 'view {' },
      { patch: { extends: 'p' }, header: 'view extends p {', extends: 'p' },
      { patch: { target: 'a', extends: null }, header: 'view of a {', of: 'a' },
    ];
    for (const { patch, header, of, extends: parent } of STEPS_UNNAMED) {
      expect(m.updateView(UNNAMED, patch), JSON.stringify(patch)).toEqual({ changedFiles: ['v.c4'] });
      expect(headerOf(m.serialize()['v.c4']!, /^ {2}(view[^\n]*)\n {4}title 'U'$/m)).toBe(header);
      const view = m.listViews().find((candidate) => candidate.title === 'U');
      expect(view?.address).toEqual(UNNAMED);
      expect(view?.of?.text).toBe(of);
      expect(view?.extends?.text).toBe(parent);
      expect(await nativeClauses(m.serialize(), (candidate) => candidate.title === 'U')).toEqual({ viewOf: of, extends: parent });
    }
  });

  it('extends p, where p extends q and q has no of, is accepted: an acyclic chain without a frame', async () => {
    const files = { 'v.c4': VIEWS.replace('  view p {', '  view p extends r {').replace('  view v {', '  view r {\n    include *\n  }\n  view v {') };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.updateView('v', { extends: 'p' })).toEqual({ changedFiles: ['v.c4'] });
    expect(await nativeClauses(m.serialize(), (view) => view.id === 'v')).toEqual({ viewOf: undefined, extends: 'p' });
  });

  it('omitted clause fields keep the written clause', () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': VIEWS });
    expect(m.updateView('q', { title: 'Q' })).toEqual({ changedFiles: ['v.c4'] });
    expect(headerOf(m.serialize()['v.c4']!, /^ {2}(view q\b[^\n]*)$/m)).toBe('view q of app {');
  });
});

describe('a keyword swap that keeps the reference text (lc4m-59.2.7.4)', SLOW, () => {
  /** `app` is both an element and a named element view with a body; the edited view `header` comes after it. */
  const swap = (header: string, rule = 'include *') => `${SPEC}views {\n  view app {\n    include *\n  }\n  ${header} {\n    ${rule}\n  }\n}\n`;
  type Clauses = { target?: string | null; extends?: string | null };
  const SWAPS: ReadonlyArray<{ name: string; selector: ViewSelector; written: string; patch: Clauses; steps: [Clauses, Clauses]; expected: string; of?: string; extends?: string }> = [
    {
      name: 'of app to extends app', selector: 'v', written: 'view v of app',
      patch: { target: null, extends: 'app' }, steps: [{ target: null }, { extends: 'app' }], expected: 'view v extends app', extends: 'app',
    },
    {
      name: 'extends app to of app', selector: 'v', written: 'view v extends app',
      patch: { extends: null, target: 'app' }, steps: [{ extends: null }, { target: 'app' }], expected: 'view v of app', of: 'app',
    },
    {
      name: 'of app to extends app on an unnamed view', selector: UNNAMED, written: 'view of app',
      patch: { target: null, extends: 'app' }, steps: [{ target: null }, { extends: 'app' }], expected: 'view extends app', extends: 'app',
    },
  ];

  it.each(SWAPS)('$name is written by one patch as by two writes, and LikeC4 reads the new clause', async ({ selector, written, patch, steps, expected, of, extends: parent }) => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': swap(written) });
    expect(m.updateView(selector, patch)).toEqual({ changedFiles: ['v.c4'] });
    expect(m.serialize()).toEqual({ 'v.c4': swap(expected) });
    const two = LikeC4Mutator.fromFiles({ 'v.c4': swap(written) });
    for (const step of steps) two.updateView(selector, step);
    expect(two.serialize()).toEqual(m.serialize());
    const edited = (view: { id: string }) => view.id !== 'app';
    expect(await nativeClauses(m.serialize(), edited)).toEqual({ viewOf: of, extends: parent });
  });

  it('a comment between the clause tokens stays', () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': swap('view v of /* keep */ app') });
    m.updateView('v', { target: null, extends: 'app' });
    expect(m.serialize()).toEqual({ 'v.c4': swap('view v extends /* keep */ app') });
  });

  it('a body reference the swap unbinds still refuses it, on the clause field it writes', () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': swap('view v of app', 'include api') });
    expect(refused(m, 'extends', () => m.updateView('v', { target: null, extends: 'app' })).related)
      .toMatchObject([{ project: 'default', file: 'v.c4', line: 19, column: 13 }]);
  });
});

describe('clause refusals and the final extends cycle (R042)', SLOW, () => {
  it.each([
    { name: 'extends on a view with of', id: 'q', patch: { extends: 'p' }, field: 'extends' },
    { name: 'target on a view with extends', id: 'x', patch: { target: 'a' }, field: 'target' },
    { name: 'the set-both patch', id: 'v', patch: { target: 'a', extends: 'p' }, field: 'target' },
    { name: 'an unresolved target', id: 'v', patch: { target: 'nope' }, field: 'target' },
    { name: 'extends naming an unknown view', id: 'v', patch: { extends: 'nope' }, field: 'extends' },
    { name: 'extends naming a dynamic view', id: 'v', patch: { extends: 'd' }, field: 'extends' },
    { name: 'extends naming a bodyless view', id: 'v', patch: { extends: 'bare' }, field: 'extends' },
    { name: 'extends naming a duplicated view', id: 'v', patch: { extends: 'twice' }, field: 'extends' },
    { name: 'extends that is not a view id', id: 'v', patch: { extends: '1x' }, field: 'extends' },
  ])('$name is refused on $field, nothing written', ({ id, patch, field }) => {
    const files = {
      'v.c4': VIEWS.replace('  view v {', '  view x extends p {\n    include *\n  }\n  view bare\n  view twice {\n    include *\n  }\n  view v {'),
      'w.c4': 'views {\n  view twice {\n    include *\n  }\n}\n',
    };
    const m = LikeC4Mutator.fromFiles(files);
    refused(m, field, () => m.updateView(id, patch));
  });

  it('a new of naming an element declared twice cannot be proved to link to one declaration: refused on target', () => {
    const files = {
      'v.c4': VIEWS.replace('  third = system\n', '  third = system\n  dup = system\n'),
      'w.c4': 'model {\n  dup = system\n}\n',
    };
    const m = LikeC4Mutator.fromFiles(files);
    const error = refused(m, 'target', () => m.updateView('v', { target: 'dup' }));
    expect(error).not.toBeInstanceOf(ViewIdentityError);
    expect(error).not.toHaveProperty('reason');
  });

  it("the same new of, with an earlier file's of reference at the offset of the new clause: still refused on target", () => {
    const source = VIEWS.replace('  third = system\n', '  third = system\n  dup = system\n');
    const clauseAt = source.indexOf('  view v {') + '  view v of '.length;
    // a.c4, loaded first, is padded so that `other` of its `view w of other` starts where `dup` of `view v of dup` will.
    const head = 'views {\n  view w of ';
    const files = {
      'a.c4': `//${' '.repeat(clauseAt - head.length - 3)}\n${head}other {\n    include *\n  }\n}\n`,
      'v.c4': source,
      'w.c4': 'model {\n  dup = system\n}\n',
    };
    expect(files['a.c4'].indexOf('of other') + 'of '.length).toBe(clauseAt);
    const m = LikeC4Mutator.fromFiles(files);
    const error = refused(m, 'target', () => m.updateView('v', { target: 'dup' }));
    expect(error).not.toBeInstanceOf(ViewIdentityError);
    expect(error).not.toHaveProperty('reason');
  });

  it('a clause-only update of a view without a body writes the clause on the bare declaration', async () => {
    const files = { 'v.c4': VIEWS.replace('  view v {', '  view stub\n  view v {') };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.updateView('stub', { target: 'app' })).toEqual({ changedFiles: ['v.c4'] });
    expect(m.serialize()).toEqual({ 'v.c4': files['v.c4'].replace('  view stub\n', '  view stub of app\n') });
    expect(m.getView('stub')?.of?.text).toBe('app');
    // LikeC4 accepts the bare declaration with its clause; like a bare `view stub`, it parses no view from it.
    await expectValidLikeC4(m.serialize());
  });

  it('a direct self-extend is refused on extends', () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': VIEWS });
    expect(refused(m, 'extends', () => m.updateView('v', { extends: 'v' }))).not.toBeInstanceOf(ViewIdentityError);
  });

  it.each([
    { name: 'in one file', files: { 'v.c4': VIEWS.replace('  view p {', '  view p extends v {') } },
    {
      name: "after another view's extends in the same file",
      files: { 'v.c4': VIEWS.replace('  view p {', '  view x extends q {\n    include *\n  }\n  view p extends v {') },
    },
    {
      // b.c4's `extends v` starts at the offset of a.c4's `extends q`, which links to q.
      name: "in a later file, at the offset of an earlier file's extends",
      files: {
        'a.c4': 'views {\n  view x extends q {\n    include *\n  }\n}\n',
        'b.c4': 'views {\n  view p extends v {\n    include *\n  }\n}\n',
        'v.c4': VIEWS.replace('  view p {\n    include *\n  }\n', ''),
      },
    },
  ])('a two-step cycle is refused on extends ($name)', ({ files }) => {
    const m = LikeC4Mutator.fromFiles(files);
    expect(refused(m, 'extends', () => m.updateView('v', { extends: 'p' }))).not.toBeInstanceOf(ViewIdentityError);
  });

  it('extends into a cycle of other views is refused on extends', () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': VIEWS.replace('  view p {', '  view p extends q {').replace('  view q of app {', '  view q extends p {') });
    expect(refused(m, 'extends', () => m.updateView('v', { extends: 'p' }))).not.toBeInstanceOf(ViewIdentityError);
  });

  it('an update that breaks an existing cycle is written', () => {
    const files = { 'v.c4': VIEWS.replace('  view p {', '  view p extends v {').replace('  view v {', '  view v extends p {').replace('  view q of app {', '  view q {') };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.updateView('v', { extends: 'q' })).toEqual({ changedFiles: ['v.c4'] });
    expect(m.serialize()).toEqual({ 'v.c4': files['v.c4'].replace('  view v extends p {', '  view v extends q {') });
  });
});

describe('references of the extends chain in both directions (R045)', SLOW, () => {
  /** `B of app` with child `C extends B` and grandchild `G extends C`; rules on lines 16, 19 and 22. */
  const chain = (b: string, c: string, g: string) =>
    `${SPEC}views {\n  view B of app {\n    ${b}\n  }\n  view C extends B {\n    ${c}\n  }\n  view G extends C {\n    ${g}\n  }\n}\n`;
  const LINE = { B: 16, C: 19, G: 22 } as const;

  it.each([
    { where: 'B', files: { 'v.c4': chain('include api', 'include *', 'include *') } },
    { where: 'C', files: { 'v.c4': chain('include *', 'include api', 'include *') } },
    { where: 'G', files: { 'v.c4': chain('include *', 'include *', 'include api') } },
  ] as const)('an explicit include api in $where that would change target refuses { target: other } on B', ({ where, files }) => {
    const m = LikeC4Mutator.fromFiles(files);
    expect(refused(m, 'target', () => m.updateView('B', { target: 'other' })).related)
      .toMatchObject([{ project: 'default', file: 'v.c4', line: LINE[where], column: 13 }]);
  });

  const HEADER_CHANGES: ReadonlyArray<{ name: string; files: Files; id: string; patch: { target?: string | null; extends?: string | null }; field: string; line: number }> = [
    { name: 'target: null on B', files: { 'v.c4': chain('include api', 'include *', 'include *') }, id: 'B', patch: { target: null }, field: 'target', line: LINE.B },
    { name: 'extends: null on C', files: { 'v.c4': chain('include *', 'include api', 'include *') }, id: 'C', patch: { extends: null }, field: 'extends', line: LINE.C },
    {
      name: 'target: null with extends B2 on B',
      files: { 'v.c4': chain('include api', 'include *', 'include *'), 'w.c4': 'views {\n  view B2 of other {\n    include *\n  }\n}\n' },
      id: 'B', patch: { target: null, extends: 'B2' }, field: 'extends', line: LINE.B,
    },
  ];
  it.each(HEADER_CHANGES)('a header change that unbinds include api is refused on the clause field it writes: $name', ({ files, id, patch, field, line }) => {
    const m = LikeC4Mutator.fromFiles(files);
    expect(refused(m, field, () => m.updateView(id, patch)).related)
      .toMatchObject([{ project: 'default', file: 'v.c4', line, column: 13 }]);
  });

  it('the wildcard anchor api of api.* in G refuses the same way', () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': chain('include *', 'include *', 'include api.*') });
    expect(refused(m, 'target', () => m.updateView('B', { target: 'other' })).related)
      .toMatchObject([{ project: 'default', file: 'v.c4', line: 22, column: 13 }]);
  });

  it('with only bare * in the chain, the same patch is accepted', async () => {
    const files = { 'v.c4': chain('include *', 'include *', 'include *') };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.updateView('B', { target: 'other' })).toEqual({ changedFiles: ['v.c4'] });
    expect(await nativeClauses(m.serialize(), (view) => view.id === 'B')).toEqual({ viewOf: 'other', extends: undefined });
  });

  describe('B of root, where api is declared as root.a.api and root.b.api', () => {
    const ROOT = 'specification {\n  element system\n}\nmodel {\n  root = system {\n    a = system {\n      api = system\n    }\n    b = system {\n      api = system\n    }\n  }\n}\n';
    const view = (header: string, rule: string) => `  view ${header} {\n    ${rule}\n  }\n`;
    /** The `api` of the `nth` (0-based) `include api.*` of `source`: its 1-based line and column. */
    const anchor = (source: string, nth: number) => {
      let offset = -1;
      for (let i = 0; i <= nth; i++) offset = source.indexOf('include api.*', offset + 1);
      const before = source.slice(0, offset + 'include '.length);
      return { line: before.split('\n').length, column: before.length - before.lastIndexOf('\n') };
    };

    it.each([
      {
        // The unrelated `y extends missing` dangles.
        name: 'C and G extend B in its file',
        files: {
          'v.c4': `${ROOT}views {\n${view('B of root', 'include *')}${view('C extends B', 'include api.*')}${view('G extends C', 'include api.*')}${view('y extends missing', 'include *')}}\n`,
        },
        file: 'v.c4',
      },
      {
        name: 'an unrelated x extends p is declared before C',
        files: {
          'v.c4': `${ROOT}views {\n${view('B of root', 'include *')}${view('p', 'include *')}${view('x extends p', 'include *')}${view('C extends B', 'include api.*')}}\n`,
        },
        file: 'v.c4',
      },
      {
        // c.c4's `extends B` starts at the offset of a.c4's `extends p`, which links to p.
        name: "C is in a later file, its extends at the offset of an earlier file's extends",
        files: {
          'a.c4': `views {\n${view('x extends p', 'include *')}${view('p', 'include *')}}\n`,
          'c.c4': `views {\n${view('C extends B', 'include api.*')}}\n`,
          'v.c4': `${ROOT}views {\n${view('B of root', 'include *')}}\n`,
        },
        file: 'c.c4',
      },
    ])('an ambiguous anchor in a view that extends B refuses { target: root.a } on B, at that anchor ($name)', ({ files, file }) => {
      const m = LikeC4Mutator.fromFiles(files);
      expect(refused(m, 'target', () => m.updateView('B', { target: 'root.a' })).related)
        .toMatchObject([{ project: 'default', file, ...anchor((files as Files)[file]!, 0) }]);
    });

    it('ambiguous anchors outside the chain of B do not refuse { target: root.a }', () => {
      const source = `${ROOT}views {\n${view('before of root', 'include api.*')}${view('B of root', 'include *')}${view('C extends B', 'include *')}`
        + `${view('G extends C', 'include *')}${view('after of root', 'include api.*')}}\n`;
      const body = { start: source.indexOf('  view B of root {'), end: source.indexOf('  view C extends B') };
      // o.c4 is padded so that the `api` of its `include api.*` starts inside the range of B's declaration in v.c4.
      const head = 'views {\n  view o of root {\n    include ';
      const at = body.start + '  view B of root {\n    '.length;
      const files = { 'o.c4': `//${' '.repeat(at - head.length - 3)}\n${head}api.*\n  }\n}\n`, 'v.c4': source };
      expect(files['o.c4'].indexOf('api.*')).toBe(at);
      expect(at).toBeGreaterThan(body.start);
      expect(at).toBeLessThan(body.end);
      const m = LikeC4Mutator.fromFiles(files);

      expect(m.updateView('B', { target: 'root.a' })).toEqual({ changedFiles: ['v.c4'] });
      expect(m.serialize()).toEqual({ ...files, 'v.c4': source.replace('  view B of root {', '  view B of root.a {') });
    });
  });

  it('C extends B2 of app in another file keeps the targets of include api in C and G', async () => {
    const files = { 'v.c4': chain('include *', 'include api', 'include api'), 'w.c4': 'views {\n  view B2 of app {\n    include *\n  }\n}\n' };
    const linked = async (sources: Files) =>
      (await linkedCatalogueReferences(sources)).filter((ref) => ref.file === 'v.c4' && ref.text === 'api').map(({ line, target }) => ({ line, target }));
    const before = await linked(files);
    expect(before).toEqual([{ line: LINE.C, target: { model: 'app.api' } }, { line: LINE.G, target: { model: 'app.api' } }]);
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.updateView('C', { extends: 'B2' })).toEqual({ changedFiles: ['v.c4'] });
    expect(await linked(m.serialize())).toEqual(before);
  });

  it('C extends B2 of other is refused for the include api of G', () => {
    const files = { 'v.c4': chain('include *', 'include *', 'include api'), 'w.c4': 'views {\n  view B2 of other {\n    include *\n  }\n}\n' };
    const m = LikeC4Mutator.fromFiles(files);
    expect(refused(m, 'extends', () => m.updateView('C', { extends: 'B2' })).related)
      .toMatchObject([{ project: 'default', file: 'v.c4', line: 22, column: 13 }]);
  });
});

describe('patch evaluation without conversion (R046)', SLOW, () => {
  it.each([
    { name: 'variant: null on an element view', id: 'v', patch: { variant: null }, field: 'variant' },
    { name: "variant: 'sequence' on an element view", id: 'v', patch: { variant: 'sequence' as const }, field: 'variant' },
    { name: 'target on a dynamic view', id: 'd', patch: { target: 'a' }, field: 'target' },
    { name: 'target: null on a dynamic view', id: 'd', patch: { target: null }, field: 'target' },
    { name: 'extends on a dynamic view', id: 'd', patch: { extends: 'p' }, field: 'extends' },
  ])('$name is refused on $field', ({ id, patch, field }) => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': VIEWS });
    refused(m, field, () => m.updateView(id, patch));
  });

  it('extends: null on an element view without extends is a no-op', () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': VIEWS });
    expect(m.updateView('v', { extends: null })).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual({ 'v.c4': VIEWS });
  });

  it('a same-type patch with another field applies that field', () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': VIEWS });
    expect(m.updateView('d', { variant: 'sequence', title: 'Flow' })).toEqual({ changedFiles: ['v.c4'] });
    expect(m.getView('d')).toMatchObject({ title: 'Flow', variant: 'sequence' });
  });
});

describe('clause edits keep the bytes around them (R048)', SLOW, () => {
  it('a BOM + CRLF file keeps its BOM, its CRLF and the header comments after a target change', () => {
    const crlf = (text: string) => '﻿' + text.replace(/\n/g, '\r\n');
    const source = crlf(`${SPEC}views {\n  view v of app /* note */ { // note\n    include *\n  }\n}\n`);
    const m = LikeC4Mutator.fromFiles({ 'v.c4': source });
    expect(m.updateView('v', { target: 'a' })).toEqual({ changedFiles: ['v.c4'] });
    expect(m.serialize()['v.c4']).toBe(source.replace('view v of app /* note */', 'view v of a /* note */'));
  });

  it('a CRLF file keeps its CRLF and one copy of the reference after a keyword swap (of app to extends app)', () => {
    const source = `${SPEC}views {\n  view app {\n    include *\n  }\n  view v of app {\n    include *\n  }\n}\n`.replace(/\n/g, '\r\n');
    const m = LikeC4Mutator.fromFiles({ 'v.c4': source });
    expect(m.updateView('v', { target: null, extends: 'app' })).toEqual({ changedFiles: ['v.c4'] });
    expect(m.serialize()['v.c4']).toBe(source.replace('view v of app', 'view v extends app'));
  });

  it('a clause and a body are written together into a bodyless declaration', () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': `${SPEC}views {\n  view v\n}\n` });
    expect(m.updateView('v', { target: 'app', title: 'T' })).toEqual({ changedFiles: ['v.c4'] });
    expect(m.serialize()['v.c4']).toBe(`${SPEC}views {\n  view v of app {\n    title 'T'\n  }\n}\n`);
  });

  it.each([
    { written: 'view v\tof app', patch: { target: null } },
    { written: 'view v \t of \t app', patch: { target: null } },
    { written: 'view v\textends\tp', patch: { extends: null } },
  ])('the blanks before a removed clause and before its reference go with it, tabs included: $written', ({ written, patch }) => {
    const source = (header: string) => `${SPEC}views {\n  view p {\n    include *\n  }\n  ${header} {\n    include *\n  }\n}\n`;
    const m = LikeC4Mutator.fromFiles({ 'v.c4': source(written) });
    expect(m.updateView('v', patch)).toEqual({ changedFiles: ['v.c4'] });
    expect(m.serialize()).toEqual({ 'v.c4': source('view v') });
  });

  describe('a comment or line break between the clause tokens stays (review G7)', () => {
    const header = (written: string) => `${SPEC}views {\n  view p {\n    include *\n  }\n  ${written} {\n    include *\n  }\n}\n`;
    it.each([
      { name: 'clearing of', written: 'view v of /* keep */ app', patch: { target: null }, expected: 'view v /* keep */' },
      { name: 'switching of to extends', written: 'view v of /* keep */ app', patch: { extends: 'p', target: null }, expected: 'view v extends /* keep */ p' },
      { name: 'replacing of', written: 'view v of /* keep */ app', patch: { target: 'a' }, expected: 'view v of /* keep */ a' },
      { name: 'clearing extends over a line comment', written: 'view v extends // keep\n    p', patch: { extends: null }, expected: 'view v // keep\n' },
    ])('$name', ({ written, patch, expected }) => {
      const m = LikeC4Mutator.fromFiles({ 'v.c4': header(written) });
      m.updateView('v', patch);
      expect(m.serialize()['v.c4']).toBe(header(expected));
    });
  });
});
