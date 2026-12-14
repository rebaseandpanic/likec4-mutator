/**
 * The `with` part of an item update (lc4m-64 US-4, SC-004; rows 23–26 of
 * the test matrix): every field of an element and of a relation item set,
 * replaced and removed; repeated assignments, `summary` and `icon`; the
 * ` with { … }` wrapper and the text forms; fields that do not apply.
 *
 * Expected values are literal texts written by hand and the released read
 * projection (`getView(...).rules[0].items[1].with`).
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import type { WithPatch } from '../../src/mutator/rule-specs.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import type { ViewWithProperties } from '../../src/query/types.js';
import { expectValidLikeC4, type LinkedViewReference } from '../helpers/likec4-model.js';
import { expectValidViewWrite } from '../helpers/view-writes.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const SOURCE = `specification {
  element service
  deploymentNode zone
  relationship calls
  color brand #ff0000
}
model {
  s = service
  q = service
  s -[calls]-> q
}
deployment {
  zone prod
}
global {
  dynamicPredicateGroup dg {
    include *
  }
}
views {
  view v {
    include q, ITEM
    exclude q
  }
  view other {
    include s
  }
  dynamic view flow {
    s -> q
    include s
  }
  dynamic view flow2 {
    s -> q
  }
  deployment view dep {
    include prod
  }
}
`;

/** The file with the second item of `v` reading `item`. */
function at(item: string): Files {
  return { 'm.c4': SOURCE.replace('ITEM', item) };
}

function patchWith(m: LikeC4Mutator, patch: WithPatch): unknown {
  return m.updateViewRuleItem('v', { index: 0, item: { index: 1 } }, { with: patch });
}

/** The `with` of the second item of `v` as the read reports it. */
function readWith(m: LikeC4Mutator): ViewWithProperties | undefined {
  return m.getView('v')?.rules?.[0]?.items?.[1]?.with;
}

/** `patch` on `item` writes `after`; the read reports `read`. */
function expectWritten(item: string, patch: WithPatch, after: string, read: ViewWithProperties | undefined): LikeC4Mutator {
  const m = LikeC4Mutator.fromFiles(at(item));
  expect(patchWith(m, patch)).toEqual({ changedFiles: ['m.c4'] });
  expect(m.serialize()).toEqual(at(after));
  expect(readWith(m)).toEqual(read);
  return m;
}

/** `write` is rejected on `field` and changes nothing. */
function expectRejectedOn(m: LikeC4Mutator, field: string, write: () => unknown): void {
  const before = m.serialize();
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field, (error as InvalidWriteError).detail).toBe(field);
  expect(m.serialize()).toEqual(before);
}

// ---------------------------------------------------------------------------
// Row 23: every field
// ---------------------------------------------------------------------------

interface FieldCase {
  /** The patch key: a top-level field or `style.<name>` */
  name: string;
  /** The key as written */
  key: string;
  set: { value: string | boolean; token: string; read: unknown };
  old: { token: string };
}

const text = (name: string, read: (v: string) => unknown): FieldCase => ({
  name, key: name, set: { value: 'New', token: "'New'", read: read('New') }, old: { token: "'Old'" },
});
const style = (name: string, value: string | boolean, old: string, read: unknown = value): FieldCase => ({
  name: `style.${name}`, key: name, set: { value, token: String(value), read }, old: { token: old },
});

const ELEMENT_FIELDS: FieldCase[] = [
  text('title', (v) => v),
  text('description', (v) => ({ txt: v })),
  text('technology', (v) => v),
  text('notes', (v) => ({ txt: v })),
  text('notation', (v) => v),
  { name: 'navigateTo', key: 'navigateTo', set: { value: 'other', token: 'other', read: { text: 'other', target: 'other' } }, old: { token: 'flow' } },
  style('color', 'red', 'green'),
  style('shape', 'cylinder', 'queue'),
  style('border', 'dashed', 'dotted'),
  style('opacity', '40%', '70%'),
  style('icon', 'tech:react', 'tech:postgresql'),
  style('iconColor', 'red', 'green'),
  style('iconSize', 'sm', 'lg'),
  style('iconPosition', 'left', 'top'),
  style('multiple', true, 'false'),
  style('size', 'small', 'large', 'sm'),
  style('padding', 'md', 'xs'),
  style('textSize', 'lg', 'xs'),
  style('sizing', 'fixed', 'auto'),
];

const RELATION_FIELDS: FieldCase[] = [
  text('title', (v) => v),
  text('description', (v) => ({ txt: v })),
  text('technology', (v) => v),
  text('notes', (v) => ({ txt: v })),
  text('notation', (v) => v),
  { name: 'navigateTo', key: 'navigateTo', set: { value: 'flow', token: 'flow', read: { text: 'flow', target: 'flow' } }, old: { token: 'flow2' } },
  { name: 'multiple', key: 'multiple', set: { value: true, token: 'true', read: true }, old: { token: 'false' } },
  style('color', 'red', 'green'),
  style('line', 'dotted', 'solid'),
  style('head', 'diamond', 'vee'),
  style('tail', 'crow', 'none'),
];

/** The patch that sets `c` to `value`. */
function patchOf(c: FieldCase, value: string | boolean | null): WithPatch {
  if (c.name.startsWith('style.')) return { style: { [c.key]: value } } as WithPatch;
  return { [c.name]: value } as WithPatch;
}

/** The read of `c` holding its set value, with the anchor property. */
function readOf(c: FieldCase, anchor: ViewWithProperties): ViewWithProperties {
  if (c.name.startsWith('style.')) return { ...anchor, style: { [c.key]: c.set.read } } as ViewWithProperties;
  return { ...anchor, [c.name]: c.set.read } as ViewWithProperties;
}

const isNavigateTo = (r: LinkedViewReference): boolean => r.view === 'v' && (r.role === 'elementWithNavigateTo' || r.role === 'relationWithNavigateTo');

describe.each([
  { what: 'an element item', subject: 's where kind is service', cases: ELEMENT_FIELDS },
  { what: 'a relation item', subject: 's -> q where kind is calls', cases: RELATION_FIELDS },
])('every with field of $what (row 23)', SLOW, ({ subject, cases }) => {
  describe.each(cases.map((c) => [c.name, c] as const))('%s', (_, c) => {
    // The anchor property is never the patched one; it keeps its place and bytes.
    const anchorKey = c.name === 'title' ? 'technology' : 'title';
    const anchor = `${anchorKey} 'keep'`;
    const anchorRead: ViewWithProperties = { [anchorKey]: 'keep' };
    const links = c.name === 'navigateTo' ? { editedBefore: isNavigateTo, insertedAfter: isNavigateTo } : {};

    it('set', async () => {
      const before = at(`${subject} with { ${anchor} }`);
      const m = expectWritten(`${subject} with { ${anchor} }`, patchOf(c, c.set.value), `${subject} with { ${anchor} ${c.key} ${c.set.token} }`, readOf(c, anchorRead));
      await expectValidViewWrite(m, before, links);
    });

    it('replace', async () => {
      const item = `${subject} with { ${c.key} ${c.old.token} ${anchor} }`;
      const m = expectWritten(item, patchOf(c, c.set.value), `${subject} with { ${c.key} ${c.set.token} ${anchor} }`, readOf(c, anchorRead));
      await expectValidViewWrite(m, at(item), links);
    });

    it('remove', async () => {
      const item = `${subject} with { ${c.key} ${c.old.token} ${anchor} }`;
      const m = expectWritten(item, patchOf(c, null), `${subject} with { ${anchor} }`, anchorRead);
      await expectValidViewWrite(m, at(item), links);
    });
  });
});

describe('a patch merges the style by field and keeps order, separators and comments (row 23)', () => {
  it('a multi-line body', () => {
    const item = "s with {\n      // the colour\n      color green\n      title 'keep'\n      shape queue\n    }";
    expectWritten(item, { style: { color: 'red', border: 'dashed' } }, "s with {\n      // the colour\n      color red\n      title 'keep'\n      shape queue\n      border dashed\n    }", {
      title: 'keep',
      style: { color: 'red', shape: 'queue', border: 'dashed' },
    });
    // A rewritten value keeps the authored colon and semicolon around it.
    expectWritten("s with { color: green; title 'keep' }", { style: { color: 'red' } }, "s with { color: red; title 'keep' }", { title: 'keep', style: { color: 'red' } });
    // A body whose every property is replaced keeps its multi-line form and indent.
    expectWritten("s with {\n      title 'a'\n    }", { title: null, technology: 'T' }, "s with {\n      technology 'T'\n    }", { technology: 'T' });
  });
});

// ---------------------------------------------------------------------------
// Row 24: repeated assignments, summary and icon
// ---------------------------------------------------------------------------

describe('repeated assignments, summary and icon (row 24)', () => {
  it('a value rewrites the last of two assignments', () => {
    expectWritten("s with { title 'a' title 'b' }", { title: 'c' }, "s with { title 'a' title 'c' }", { title: 'c' });
  });

  it('null removes both, and no earlier one takes effect', () => {
    expectWritten("s with { title 'a' title 'b' technology 'T' }", { title: null }, "s with { technology 'T' }", { technology: 'T' });
    // A property added by the same patch goes after the last one that stays.
    expectWritten("s with { title 'a' technology 'T' }", { title: null, style: { color: 'red' } }, "s with { technology 'T' color red }", { technology: 'T', style: { color: 'red' } });
    // The removed property's line comment stays.
    expectWritten("s with {\n      title 'a' // keep\n      technology 'T'\n    }", { title: null }, "s with {\n      // keep\n      technology 'T'\n    }", { technology: 'T' });
  });

  it.each([
    ["s with { summary 'a' description 'b' }", "s with { summary 'a' description 'c' }"],
    ["s with { description 'b' summary 'a' }", "s with { description 'b' summary 'c' }"],
  ])('description rewrites the last of summary and description under its own key: %s', (item, after) => {
    expectWritten(item, { description: 'c' }, after, { description: { txt: 'c' } });
  });

  it('null of description removes summary and description', () => {
    expectWritten("s with { summary 'a' description 'b' technology 'T' }", { description: null }, "s with { technology 'T' }", { technology: 'T' });
  });

  it('the last of them decides, an empty one too', () => {
    const m = LikeC4Mutator.fromFiles(at("s with { description 'x' summary '' }"));
    expect(readWith(m)).toEqual({ description: { txt: '' } });
    expectWritten("s with { description 'x' summary '' }", { description: 'c' }, "s with { description 'x' summary 'c' }", { description: { txt: 'c' } });
  });

  const TWICE = 's with { icon tech:react icon https://example.com/b.svg }';

  it('style.icon leaves exactly one icon', () => {
    expectWritten(TWICE, { style: { icon: 'https://example.com/c.svg' } }, 's with { icon https://example.com/c.svg }', { style: { icon: 'https://example.com/c.svg' } });
  });

  it('a patch of another field keeps the authored duplicate icon', () => {
    const m = LikeC4Mutator.fromFiles(at(TWICE));
    patchWith(m, { title: 'T' });
    expect(m.serialize()).toEqual(at("s with { icon tech:react icon https://example.com/b.svg title 'T' }"));
  });

  it('an add of an item with two icons is rejected on item', () => {
    const m = LikeC4Mutator.fromFiles(at('s'));
    expectRejectedOn(m, 'item', () => m.addViewRuleItem('v', { index: 0 }, TWICE));
  });
});

// ---------------------------------------------------------------------------
// Row 25: the wrapper and the text forms
// ---------------------------------------------------------------------------

describe('the with wrapper (row 25)', () => {
  it('a value on an item without with creates the wrapper after the where', () => {
    expectWritten('s where kind is service', { title: 'A' }, "s where kind is service with { title 'A' }", { title: 'A' });
    // A new wrapper with a multi-line value takes the multi-line form at the item's indent.
    expectWritten(
      's',
      { title: 'T', description: 'l1\nl2' },
      "s with {\n      title 'T'\n      description '''\n        l1\n        l2\n      '''\n    }",
      { title: 'T', description: { md: 'l1\nl2' } },
    );
  });

  it('a null of an absent field changes nothing and creates no wrapper', () => {
    const m = LikeC4Mutator.fromFiles(at('s'));
    expect(patchWith(m, { title: null, style: { color: null } })).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual(at('s'));
    // An explicit undefined is an absent field, as in the input form: nothing is written, removed or judged for it.
    expectWritten('s -> q', { title: 'T', multiple: undefined }, "s -> q with { title 'T' }", { title: 'T' });
    expectWritten('s', { title: 'T', description: undefined, navigateTo: undefined, multiple: undefined }, "s with { title 'T' }", { title: 'T' });
    expectWritten("s with { title 'a' }", { title: undefined, technology: 'T' }, "s with { title 'a' technology 'T' }", { title: 'a', technology: 'T' });
    expectWritten('s', { style: { color: 'red', shape: undefined } }, 's with { color red }', { style: { color: 'red' } });
    // An empty authored body is not removed either.
    const empty = LikeC4Mutator.fromFiles(at('s with { }'));
    expect(patchWith(empty, { title: null })).toEqual({ changedFiles: [] });
    expect(empty.serialize()).toEqual(at('s with { }'));
  });

  it('removing the last property removes the whole wrapper', () => {
    expectWritten("s where kind is service with { title 'A' }", { title: null }, 's where kind is service', undefined);
    expectWritten("s with { title 'A' color red }", { title: null, style: { color: null } }, 's', undefined);
  });
});

describe('the text forms (row 25)', () => {
  it('a one-line value keeps the one-line form', () => {
    expectWritten("s with { description 'a' }", { description: 'b' }, "s with { description 'b' }", { description: { txt: 'b' } });
    // An authored Markdown literal keeps its form.
    expectWritten("s with { description '''\n      a\n    ''' }", { description: 'b' }, "s with { description '''\n      b\n    ''' }", { description: { md: 'b' } });
  });

  it('a value with a line break moves to the released multi-line form', async () => {
    const m = expectWritten("s with { description 'a' }", { description: 'l1\nl2' }, "s with { description '''\n      l1\n      l2\n    ''' }", { description: { md: 'l1\nl2' } });
    await expectValidLikeC4(m.serialize());
  });

  it('{ md } is Markdown', () => {
    expectWritten("s with { description 'a' }", { description: { md: '**b**' } }, "s with { description '''\n      **b**\n    ''' }", { description: { md: '**b**' } });
    // A non-empty Markdown title is written.
    expectWritten("s with { title 'a' }", { title: { md: '**T**' } }, "s with { title '''\n      **T**\n    ''' }", { title: '**T**' });
  });

  it('{ txt } with a line break is rejected on its field', () => {
    const m = LikeC4Mutator.fromFiles(at("s with { description 'a' }"));
    expectRejectedOn(m, 'patch.with.description', () => patchWith(m, { description: { txt: 'l1\nl2' } }));
  });

  it.each([
    ['description', { description: { txt: '' } }],
    ['notes', { notes: { txt: '' } }],
    ['title', { title: '' }],
  ] as const)('an empty plain %s is written and read', (name, read) => {
    expectWritten('s', { [name]: '' } as WithPatch, `s with { ${name} '' }`, read as ViewWithProperties);
  });

  it.each(['description', 'notes'] as const)('an empty and a blank { md } %s is written and reads as { md: "" }', async (name) => {
    for (const md of ['', '   ']) {
      const m = LikeC4Mutator.fromFiles(at('s'));
      patchWith(m, { [name]: { md } } as WithPatch);
      expect(readWith(m)).toEqual({ [name]: { md: '' } });
      await expectValidLikeC4(m.serialize());
    }
  });

  it.each(['title', 'technology', 'notation'] as const)('an empty { md } %s over an authored value is rejected and the value stays', (name) => {
    // A blank one too, and on a relation item, where no empty-notation check of an element stands in.
    for (const subject of ['s', 's -> q']) {
      for (const md of ['', '   ']) {
        const m = LikeC4Mutator.fromFiles(at(`${subject} with { ${name} 'Old' }`));
        expectRejectedOn(m, `patch.with.${name}`, () => patchWith(m, { [name]: { md } } as WithPatch));
        expect(readWith(m)).toEqual({ [name]: 'Old' });
      }
    }
  });

  it('an empty element notation is rejected', () => {
    const m = LikeC4Mutator.fromFiles(at('s'));
    expectRejectedOn(m, 'patch.with.notation', () => patchWith(m, { notation: '' }));
  });
});

// ---------------------------------------------------------------------------
// Row 26: fields that do not apply
// ---------------------------------------------------------------------------

describe('fields that do not apply, and values checked as in a new rule (row 26)', () => {
  it.each([
    ['multiple on an element', 's', { multiple: true }, 'patch.with.multiple'],
    ['style.line on an element', 's', { style: { line: 'dotted' } }, 'patch.with.style.line'],
    ['style.shape on a relation', 's -> q', { style: { shape: 'cylinder' } }, 'patch.with.style.shape'],
    ['a navigateTo of an element view on a relation', 's -> q', { navigateTo: 'other' }, 'patch.with.navigateTo'],
    ['an undeclared color', 's', { style: { color: 'nocolor' } }, 'patch.with.style.color'],
    ['an unknown icon', 's', { style: { icon: 'tech:no-such-icon' } }, 'patch.with.style.icon'],
    // A value written into an authored body is rejected on its field.
    ['an undeclared color over an authored one', 's with { color green }', { style: { color: 'nocolor' } }, 'patch.with.style.color'],
    ['an undeclared color beside an authored property', "s with { title 'x' }", { style: { color: 'nocolor' } }, 'patch.with.style.color'],
    // A value LikeC4 would read otherwise is rejected before it is written.
    ['a navigateTo that is not a view id', 's', { navigateTo: 'other color red' }, 'patch.with.navigateTo'],
    ['an empty style value', 's', { style: { color: '' } }, 'patch.with.style.color'],
  ] as const)('%s', (_, item, patch, field) => {
    const m = LikeC4Mutator.fromFiles(at(item));
    expectRejectedOn(m, field, () => patchWith(m, patch as WithPatch));
  });

  it.each([
    ['alone', { style: { shape: 'cylinder color red' } }],
    ['beside another field', { style: { color: 'blue', shape: 'cylinder color red' } }],
  ] as const)('a style value that holds a further property is rejected on its own field, %s (review W2-C1)', (_, patch) => {
    const m = LikeC4Mutator.fromFiles(at('s with { color green }'));
    expectRejectedOn(m, 'patch.with.style.shape', () => patchWith(m, patch as WithPatch));
    expect(readWith(m)).toEqual({ style: { color: 'green' } });
  });

  it('a declared color is accepted', () => {
    expectWritten('s', { style: { color: 'brand' } }, 's with { color brand }', { style: { color: 'brand' } });
  });

  it.each([
    ['an exclude', (m: LikeC4Mutator) => m.updateViewRuleItem('v', { index: 1, item: { index: 0 } }, { with: { title: 'T' } })],
    ['a deployment view', (m: LikeC4Mutator) => m.updateViewRuleItem('dep', { index: 0, item: { index: 0 } }, { with: { title: 'T' } })],
    ['a wildcard in a dynamic predicate group', (m: LikeC4Mutator) => m.updateGlobalRuleItem('dynamicPredicateGroup', 'dg', { index: 0, item: { index: 0 } }, { with: { title: 'T' } })],
  ])('a with patch in %s is rejected on patch.with', (_, write) => {
    const m = LikeC4Mutator.fromFiles(at('s'));
    expectRejectedOn(m, 'patch.with', () => write(m));
  });
});
