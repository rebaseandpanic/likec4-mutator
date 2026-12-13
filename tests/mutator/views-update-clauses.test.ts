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
import { linkedCatalogueReferences, parsedViews } from '../helpers/likec4-model.js';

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
    expect(refused(m, 'target', () => m.updateView('v', { target: 'dup' }))).not.toBeInstanceOf(ViewIdentityError);
  });

  it('a direct self-extend is refused on extends', () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': VIEWS });
    expect(refused(m, 'extends', () => m.updateView('v', { extends: 'v' }))).not.toBeInstanceOf(ViewIdentityError);
  });

  it('a two-step cycle is refused on extends', () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': VIEWS.replace('  view p {', '  view p extends v {') });
    expect(refused(m, 'extends', () => m.updateView('v', { extends: 'p' }))).not.toBeInstanceOf(ViewIdentityError);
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

  it('a clause and a body are written together into a bodyless declaration', () => {
    const m = LikeC4Mutator.fromFiles({ 'v.c4': `${SPEC}views {\n  view v\n}\n` });
    expect(m.updateView('v', { target: 'app', title: 'T' })).toEqual({ changedFiles: ['v.c4'] });
    expect(m.serialize()['v.c4']).toBe(`${SPEC}views {\n  view v of app {\n    title 'T'\n  }\n}\n`);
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
