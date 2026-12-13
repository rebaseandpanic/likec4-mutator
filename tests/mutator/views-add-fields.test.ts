/**
 * `tags`, `links` and `variant` at view creation through the SDK (lc4m-59
 * US-3, SC-003; row R017 of the lc4m-59 test matrix): each field is written
 * into the new declaration, reread through `getView`, and read by LikeC4
 * 1.60.0 with the same values.
 *
 * Expected sides: the input values (SC-003: "writes and rereads"), LikeC4's
 * native parse of the written file, and the text `updateView` writes for the
 * same fields on a view created without them (US-3: the fields are placed
 * as the released view update places them — tags first, then properties).
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, type AddViewOpts } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { expectValidLikeC4, parsedViews } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

const FILES = {
  'v.c4': `specification {
  element system
  tag t
  tag u
}
model {
  app = system {
    api = system
  }
}
views {
  view index {
    include *
  }
}
`,
};

const TAGS = ['t', 'u'];
/** One link with a label and one without */
const LINKS = [{ url: 'https://docs.example.com/api', label: 'API docs' }, { url: './notes.md' }];

const CREATIONS: Array<{ name: string; opts: AddViewOpts; variant?: 'diagram' | 'sequence' }> = [
  { name: 'an element view', opts: { id: 'fresh', type: 'element', target: 'app.api', title: 'Fresh', description: 'About' } },
  { name: "a dynamic view with variant 'diagram'", opts: { id: 'fresh', type: 'dynamic', title: 'Fresh' }, variant: 'diagram' },
  { name: "a dynamic view with variant 'sequence'", opts: { id: 'fresh', type: 'dynamic', title: 'Fresh' }, variant: 'sequence' },
];

describe('addView with tags, links and variant (R017)', SLOW, () => {
  it.each(CREATIONS)('$name: the fields are written, reread and read by LikeC4', async ({ opts, variant }) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    m.addView({ ...opts, tags: TAGS, links: LINKS, ...(variant && { variant }) });

    const view = m.getView('fresh');
    expect(view?.tags).toEqual(TAGS);
    expect(view?.links).toEqual(LINKS);
    expect(view?.variant).toBe(variant);

    const after = m.serialize();
    await expectValidLikeC4(after);
    const native = (await parsedViews(after)).find((entry) => entry.view.id === 'fresh');
    expect(native, 'LikeC4 builds the new view').toBeDefined();
    expect(native!.view.tags).toEqual(TAGS);
    // LikeC4 adds `relative` (the link resolved against its document) to a relative link; the written url and no title are what is compared.
    expect(native!.view.links).toEqual([{ url: LINKS[0]!.url, title: LINKS[0]!.label }, expect.objectContaining({ url: LINKS[1]!.url })]);
    expect(native!.view.links![1]).not.toHaveProperty('title');
    expect(native!.view.variant).toBe(variant);
  });

  it.each(CREATIONS)('$name: the fields are placed where updateView places them', ({ opts, variant }) => {
    const fields = { tags: TAGS, links: LINKS, ...(variant && { variant }) };
    const created = LikeC4Mutator.fromFiles(FILES);
    created.addView({ ...opts, ...fields });

    const updated = LikeC4Mutator.fromFiles(FILES);
    updated.addView(opts);
    updated.updateView('fresh', fields);

    expect(created.serialize()).toEqual(updated.serialize());
    // Tags open the body, before the title.
    const text = created.serialize()['v.c4']!;
    expect(text.indexOf('#t')).toBeLessThan(text.indexOf("title 'Fresh'"));
  });

  it('a creation without the fields writes the text it wrote before them', () => {
    const plain = LikeC4Mutator.fromFiles(FILES);
    plain.addView({ id: 'fresh', type: 'element', title: 'Fresh' });
    const empty = LikeC4Mutator.fromFiles(FILES);
    empty.addView({ id: 'fresh', type: 'element', title: 'Fresh', tags: [], links: [] });

    expect(empty.serialize()).toEqual(plain.serialize());
    expect(plain.serialize()['v.c4']).toContain("  view fresh {\n    title 'Fresh'\n    include *\n");
  });

  it.each([
    { field: 'tags', fields: { tags: 't' } },
    { field: 'links', fields: { links: 'https://x.io' } },
  ])('$field that is not an array is refused on $field, with no file changed', ({ field, fields }) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    let error: unknown;
    try {
      m.addView({ id: 'fresh', type: 'element', ...(fields as never) });
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe(field);
    expect(m.serialize()).toEqual(FILES);
  });
});
