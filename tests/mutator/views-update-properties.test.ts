/**
 * `updateView` with the view properties `order`, `routing` and `variant`
 * (lc4m-15.32.1 US-7, D181, P13, D197, D198; rows 28–30 and 66): replaced in
 * place, added after the tags and before the first rule or step, removed
 * with `null`; an invalid `order` literal replaced or removed over exactly
 * its span; the rejections.
 *
 * Expected values come from LikeC4 1.60.0 (`parsedViews`, `computedViews`,
 * `validateLikeC4`), the literal outputs of tests-rationale §4b and
 * hand-written texts.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { C4Parser, type TextInput } from '../../src/index.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { buildLikeC4Model, computedViews, expectAcceptedWrite, expectValidLikeC4, parsedViews, validateLikeC4 } from '../helpers/likec4-model.js';
import { expectValidViewWrite, expectViewWriteOnInvalidInput } from '../helpers/view-writes.js';

const HEAD = `specification {
  element e
  tag t
}
model {
  a = e
  b = e
  a -> b
}
`;

/** One file: the head and `views` written as given. */
const withViews = (views: string): Record<string, string> => ({ 'm.c4': `${HEAD}views {\n${views}}\n` });

/** LikeC4's parsed view `id`. */
async function lc4View(files: Record<string, string>, id: string) {
  const entry = (await parsedViews(files)).find((p) => p.view.id === id);
  expect(entry, `LikeC4 parses view ${id}`).toBeDefined();
  return entry!.view as typeof entry extends undefined ? never : NonNullable<typeof entry>['view'] & { order?: number; routing?: string; variant?: string };
}

const VIEWS = `  view v {
    #t
    title 'V'
    include *
  }
  dynamic view d {
    title 'D'
    a -> b
    include a
  }
  view w {
    order 1
    routing spline
    include *
  }
  dynamic view x {
    variant diagram
    a -> b
  }
`;
const FILES = withViews(VIEWS);

interface ViewTextToken {
  text?: string;
  markdown?: string;
  $cstNode?: { text: string };
}

interface ViewTextProperty {
  $type: 'ViewStringProperty';
  key: 'title' | 'description';
  value: ViewTextToken;
}

function viewTextTokens(source: string, id: string): ViewTextProperty[] {
  const { ast, errors } = new C4Parser().parse(source);
  expect(errors).toEqual([]);
  const view = ast.views.flatMap((block: { views: unknown[] }) => block.views)
    .find((node: { name?: string }) => node.name === id);
  return view.body.props.filter((prop: { $type: string }) => prop.$type === 'ViewStringProperty');
}

async function expectViewText(
  mutator: LikeC4Mutator,
  id: string,
  title: string,
  titleForm: 'text' | 'markdown',
  description: { md: string } | { txt: string },
): Promise<void> {
  const files = mutator.serialize();
  const tokens = viewTextTokens(files['m.c4']!, id);
  const descriptionForm = 'md' in description ? 'markdown' : 'text';
  expect(tokens.filter((prop) => prop.key === 'title').at(-1)?.value[titleForm]).toEqual(expect.any(String));
  expect(tokens.filter((prop) => prop.key === 'description').at(-1)?.value[descriptionForm]).toEqual(expect.any(String));
  expect(mutator.getView(id)).toMatchObject({ title, description });
  const model = await buildLikeC4Model(files);
  expect(model.errors).toEqual([]);
  expect(model.views[id]).toEqual({ title, folder: '' });
  expect(model.viewDescriptions[id]).toEqual((('md' in description ? description.md : description.txt) === '') ? null : description);
}

describe('view text forms', { timeout: 60_000 }, () => {
  it.each([
    { type: 'element', includes: ['a'] },
    { type: 'dynamic', includes: ['a'] },
    { type: 'deployment', includes: ['prod'] },
  ] as const)('View text creation and update forms ($type)', async ({ type, includes }) => {
    const files = {
      'm.c4': `${HEAD.replace('  element e\n', '  element e\n  deploymentNode zone\n')}deployment {
  prod = zone {
    deployed = instanceOf a
  }
}
views {
}
`,
    };
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.addView({ id: 'ordinary', type, includes: [...includes], title: 'Heading', description: 'Details' });
    await expectViewText(mutator, 'ordinary', 'Heading', 'text', { txt: 'Details' });

    mutator.addView({ id: 'rich', type, includes: [...includes], title: 'Next\nHeading', description: 'First\nSecond' });
    await expectViewText(mutator, 'rich', 'Next Heading', 'markdown', { md: 'First\nSecond' });

    mutator.updateView('rich', { title: 'Retained heading', description: 'Retained **format**' });
    await expectViewText(mutator, 'rich', 'Retained heading', 'markdown', { md: 'Retained **format**' });

    mutator.updateView('rich', { title: { txt: 'Ordinary heading' }, description: { txt: 'Ordinary details' } });
    await expectViewText(mutator, 'rich', 'Ordinary heading', 'text', { txt: 'Ordinary details' });

    mutator.updateView('rich', { title: { md: 'Markdown heading' }, description: { md: 'Markdown **details**' } });
    await expectViewText(mutator, 'rich', 'Markdown heading', 'markdown', { md: 'Markdown **details**' });
  });

  it.each([
    { delimiter: "'''", eol: '\n', lastLine: '\n' },
    { delimiter: '"""', eol: '\r\n', lastLine: '' },
  ])('Markdown delimiter, whitespace and line endings ($delimiter)', async ({ delimiter, eol, lastLine }) => {
    const oldLiteral = `${delimiter}Earlier${delimiter}`;
    const files = {
      'm.c4': withViews(
        `  view v {\n    title 'Heading'\n    description: /* keep before */ ${oldLiteral}; // keep after\n    include *\n  }\n`,
      )['m.c4']!.trimEnd().replaceAll('\n', eol) + lastLine,
    };
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.getView('v')?.description).toEqual({ md: 'Earlier' });
    const value = "C:\\temp ''' and \"\"\"\r\n  quoted line\r\n\r\nLast " + delimiter;
    const expected = ["C:\\temp ''' and \"\"\"", '  quoted line', '', 'Last ' + delimiter].join(eol);
    mutator.updateView('v', { description: value });
    const after = mutator.serialize()['m.c4']!;
    const description = viewTextTokens(after, 'v').find((prop) => prop.key === 'description')?.value;
    const written = description!.$cstNode!.text;
    expect(written.startsWith(delimiter)).toBe(true);
    expect(written.endsWith(delimiter)).toBe(true);
    expect(after).toBe(files['m.c4'].replace(oldLiteral, () => written));
    expect(after.replaceAll(eol, '')).not.toMatch(/[\r\n]/);
    expect(description!.markdown!.split(eol).slice(1, -1).filter((line) => line !== '').map((line) => line.trimStart()))
      .toEqual(["C:\\temp ''' and \"\"\"", 'quoted line', 'Last ' + delimiter]);
    await expectViewText(mutator, 'v', 'Heading', 'text', { md: expected });

    mutator.updateView('v', { description: '  \t  ' });
    await expectViewText(mutator, 'v', 'Heading', 'text', { md: '' });
    expect((await lc4View(mutator.serialize(), 'v')).description).toEqual({ md: '' });
  });

  it.each([
    { fileEnding: 'LF', eol: '\n', form: 'tagged' },
    { fileEnding: 'LF', eol: '\n', form: 'inferred' },
    { fileEnding: 'CRLF', eol: '\r\n', form: 'tagged' },
    { fileEnding: 'CRLF', eol: '\r\n', form: 'inferred' },
  ])('Markdown preserves a short interior whitespace-only line ($fileEnding, $form)', async ({ eol, form }) => {
    const files = { 'm.c4': FILES['m.c4']!.replaceAll('\n', eol) };
    const mutator = LikeC4Mutator.fromFiles(files);
    const input = ['  A', ' ', '  x ', ' '.repeat(5), ' '.repeat(8), '    B'].join('\n');

    mutator.updateView('v', { description: form === 'tagged' ? { md: input } : input });

    const source = mutator.serialize()['m.c4']!;
    expect(source.replaceAll(eol, '')).not.toMatch(/[\r\n]/);
    const description = viewTextTokens(source, 'v').find((prop) => prop.key === 'description')!.value;
    expect(description.markdown?.split(eol).slice(1, -1))
      .toEqual(['      A', ' ', '      x ', ' '.repeat(3), ' '.repeat(12), '        B']);
    await expectViewText(mutator, 'v', 'V', 'text', { md: ['A', ' ', 'x ', ' '.repeat(3), ' '.repeat(6), '  B'].join(eol) });
  });

  it.each([
    { first: 'md', last: 'txt' },
    { first: 'txt', last: 'md' },
  ] as const)('Unqualified patches retain each repeated view text form ($first then $last)', async ({ first, last }) => {
    const literal = (form: 'md' | 'txt', text: string) => form === 'md' ? `"""${text}"""` : `'${text}'`;
    const files = withViews(`  view v {
    title ${literal(first, 'First heading')}
    description ${literal(first, 'First details')}
    title ${literal(last, 'Last heading')}
    description ${literal(last, 'Last details')}
    include *
  }
`);
    const mutator = LikeC4Mutator.fromFiles(files);
    const winningTitleForm = last === 'md' ? 'markdown' : 'text';
    const winningDescription = (text: string) => last === 'md' ? { md: text } : { txt: text };
    await expectViewText(mutator, 'v', 'Last heading', winningTitleForm, winningDescription('Last details'));

    mutator.updateView('v', { title: 'Updated heading', description: 'Updated details' });

    const properties = viewTextTokens(mutator.serialize()['m.c4']!, 'v');
    expect(properties.map(({ key, value }) => ({
      key,
      text: value.text,
      markdown: value.markdown?.trim(),
    }))).toEqual([
      { key: 'title', [first === 'md' ? 'markdown' : 'text']: 'Updated heading' },
      { key: 'description', [first === 'md' ? 'markdown' : 'text']: 'Updated details' },
      { key: 'title', [winningTitleForm]: 'Updated heading' },
      { key: 'description', [winningTitleForm]: 'Updated details' },
    ]);
    await expectViewText(mutator, 'v', 'Updated heading', winningTitleForm, winningDescription('Updated details'));
  });

  it.each([
    { value: {}, kind: 'missing key' },
    { value: { md: 'a', txt: 'b' }, kind: 'ambiguous' },
    { value: { md: 'a', extra: true }, kind: 'extra key' },
    { value: { text: 'value' }, kind: 'unknown tag' },
    { value: { txt: 12 }, kind: 'wrong type' },
    { value: ['text'], kind: 'array' },
    { value: { txt: 'first\r\nsecond' }, kind: 'ordinary multiline' },
    { value: { md: 'unpaired \uD800 surrogate' }, kind: 'unrepresentable UTF-8' },
  ])('Invalid text forms leave the view intact ($kind)', async ({ value }) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    const before = mutator.getView('v');
    expect(() => mutator.updateView('v', { title: 'Sibling edit', description: value as TextInput }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'description' }));
    expect(mutator.serialize()).toEqual(FILES);
    expect(mutator.getView('v')).toEqual(before);
    mutator.updateView('v', { description: { md: 'Valid **description**' } });
    await expectViewText(mutator, 'v', 'V', 'text', { md: 'Valid **description**' });
  });
});

describe('order, routing and variant (row 28)', () => {
  it('the input is valid', async () => {
    await expectValidLikeC4(FILES);
  });

  it('adds them after the tags and title, before the first rule or step', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.updateView('v', { order: 3, routing: 'ortho' });
    mutator.updateView('d', { order: 0, variant: 'sequence' });
    expect(mutator.serialize()['m.c4']).toBe(
      FILES['m.c4']!.replace("    title 'V'\n    include *\n", "    title 'V'\n    order 3\n    routing ortho\n    include *\n").replace(
        "    title 'D'\n    a -> b\n",
        "    title 'D'\n    order 0\n    variant sequence\n    a -> b\n",
      ),
    );
    const after = mutator.serialize();
    expect([mutator.getView('v')!.order, mutator.getView('v')!.routing, mutator.getView('d')!.variant]).toEqual([{ value: 3, inModel: true }, 'ortho', 'sequence']);
    const [v, d] = [await lc4View(after, 'v'), await lc4View(after, 'd')];
    expect([v.order, v.routing, d.order, d.variant]).toEqual([3, 'ortho', 0, 'sequence']);
    const computed = await computedViews(after);
    expect([computed.v!.order, computed.v!.routing, computed.d!.order, computed.d!.variant]).toEqual([3, 'ortho', 0, 'sequence']);
    await expectValidViewWrite(mutator, FILES);
  });

  it('inserts a property before a compact view rule adjacent to the opening brace', async () => {
    const before = withViews('  view v {include *}\n');
    const mutator = LikeC4Mutator.fromFiles(before);
    expect(mutator.updateView('v', { order: 2 })).toEqual({ changedFiles: ['m.c4'] });
    const edited = mutator.serialize();
    expect(edited).toEqual(withViews('  view v {\n    order 2\n    include *\n  }\n'));
    expect((await lc4View(edited, 'v')).order).toBe(2);
    await expectValidViewWrite(mutator, before);
  });

  it('keeps an LF comment at the first rule anchor when replacing the rule with a view property', async () => {
    const body = "  view v { link https://same.example 'Old' autoLayout TopBottom // anchor note\n    include *\r\n  }\r\n";
    const before = { 'm.c4': HEAD.replaceAll('\n', '\r\n') + 'views {\r\n' + body + '}\r\n' };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    expect(mutator.updateView('v', {
      description: 'New', autoLayout: null, links: [{ url: 'https://same.example', label: 'New' }],
    })).toEqual({ changedFiles: ['m.c4'] });
    const edited = mutator.serialize();
    expect(edited['m.c4']).toMatch(/    description 'New'\r\n[ \t]*\/\/ anchor note\n    include \*\r\n/);
    expect(mutator.getView('v')?.rules.map(({ kind }) => kind)).toEqual(['include']);
    expect(await lc4View(edited, 'v')).toMatchObject({
      description: { txt: 'New' }, links: [{ url: 'https://same.example', title: 'New' }],
    });
    await expectValidViewWrite(mutator, before);
  });

  it('replaces them in place', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.updateView('w', { order: 7, routing: 'ortho' });
    mutator.updateView('x', { variant: 'sequence' });
    expect(mutator.serialize()['m.c4']).toBe(
      FILES['m.c4']!.replace('    order 1\n    routing spline\n', '    order 7\n    routing ortho\n').replace('    variant diagram\n', '    variant sequence\n'),
    );
    const computed = await computedViews(mutator.serialize());
    expect([computed.w!.order, computed.w!.routing, computed.x!.variant]).toEqual([7, 'ortho', 'sequence']);
    await expectValidViewWrite(mutator, FILES);
  });

  it('removes them with null', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.updateView('w', { order: null, routing: null });
    mutator.updateView('x', { variant: null });
    expect(mutator.serialize()['m.c4']).toBe(FILES['m.c4']!.replace('    order 1\n    routing spline\n', '').replace('    variant diagram\n', ''));
    const [w, x] = [await lc4View(mutator.serialize(), 'w'), await lc4View(mutator.serialize(), 'x')];
    expect([w.order, w.routing, x.variant]).toEqual([undefined, undefined, undefined]);
    await expectValidViewWrite(mutator, FILES);
  });

  it('computes routing ortho, and no routing for spline', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.updateView('v', { routing: 'spline' });
    expect((await computedViews(mutator.serialize())).v!.routing).toBeUndefined();
    mutator.updateView('v', { routing: 'ortho' });
    expect((await computedViews(mutator.serialize())).v!.routing).toBe('ortho');
  });

  it('accepts a view routing next to an autoLayout routing (LikeC4 warns only)', async () => {
    const files = withViews('  view v {\n    include *\n    autoLayout TopBottom spline\n  }\n');
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.updateView('v', { routing: 'ortho' });
    expect(mutator.serialize()['m.c4']).toBe(files['m.c4']!.replace('    include *\n', '    routing ortho\n    include *\n'));
    expect((await lc4View(mutator.serialize(), 'v')).routing).toBe('ortho');
    await expectAcceptedWrite(files, mutator.serialize());
  });

  it('removes a routing by its bytes when it shares its line, with its line when only blanks follow it', async () => {
    const shared = withViews('  view v {\n    #t routing ortho\n    include *\n  }\n');
    const trailing = withViews('  view v {\n    routing ortho  \n    include *\n  }\n');
    for (const files of [shared, trailing]) await expectValidLikeC4(files);
    const one = LikeC4Mutator.fromFiles(shared);
    one.updateView('v', { routing: null });
    expect(one.serialize()['m.c4']).toBe(withViews('  view v {\n    #t \n    include *\n  }\n')['m.c4']);
    expect((await lc4View(one.serialize(), 'v')).routing).toBeUndefined();
    const two = LikeC4Mutator.fromFiles(trailing);
    two.updateView('v', { routing: null });
    expect(two.serialize()['m.c4']).toBe(withViews('  view v {\n    include *\n  }\n')['m.c4']);
    expect((await lc4View(two.serialize(), 'v')).routing).toBeUndefined();
  });

  it('gives a bodyless view a body with an order, and another with a routing', async () => {
    const files = withViews('  view v\n  view w\n  view u {\n    include *\n  }\n');
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.updateView('v', { order: 3 });
    mutator.updateView('w', { routing: 'ortho' });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(withViews('  view v {\n    order 3\n  }\n  view w {\n    routing ortho\n  }\n  view u {\n    include *\n  }\n')['m.c4']);
    const [v, w] = [await lc4View(after, 'v'), await lc4View(after, 'w')];
    expect([v.order, w.routing]).toEqual([3, 'ortho']);
    await expectValidViewWrite(mutator, files);
  });

  it('replaces the first of a repeated order and removes the later ones (D198)', async () => {
    const files = withViews('  view v {\n    order 1\n    order 2\n    include *\n  }\n');
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.updateView('v', { order: 3 });
    expect(mutator.serialize()['m.c4']).toBe(files['m.c4']!.replace('    order 1\n    order 2\n', '    order 3\n'));
    expect(mutator.getView('v')!.order).toEqual({ value: 3, inModel: true });
    expect((await lc4View(mutator.serialize(), 'v')).order).toBe(3);
    await expectValidViewWrite(mutator, files);
  });
});

describe('an invalid order replaced or removed over its span (row 29, rationale §4b)', () => {
  /** [layout, view lines, after replacement with 3, after removal]: four-space indentation. */
  const LAYOUTS: Array<[string, string, string, string]> = [
    ['order -1; alone', '    order -1;\n    include *\n  }\n', '    order 3;\n    include *\n  }\n', '    include *\n  }\n'],
    ['order -1 include * } on one line', '    order -1 include * }\n', '    order 3 include * }\n', '     include * }\n'],
    ['order 1.5 include * } on one line', '    order 1.5 include * }\n', '    order 3 include * }\n', '     include * }\n'],
    ['order 1.5 }', '    order 1.5 }\n', '    order 3 }\n', '     }\n'],
    ['order and -1 on two lines', '    order\n    -1\n    include *\n  }\n', '    order 3\n    include *\n  }\n', '    include *\n  }\n'],
    ['order and 1.5 on two lines', '    order\n    1.5\n    include *\n  }\n', '    order 3\n    include *\n  }\n', '    include *\n  }\n'],
    ['a block comment before -1', '    order /* c */ -1\n    include *\n  }\n', '    order 3\n    include *\n  }\n', '    include *\n  }\n'],
    ['a line comment before -1', '    order // c\n    -1\n    include *\n  }\n', '    order 3\n    include *\n  }\n', '    include *\n  }\n'],
    ['order; with no literal', '    order;\n    include *\n  }\n', '    order 3;\n    include *\n  }\n', '    include *\n  }\n'],
  ];
  const text = (body: string, eol: string) => withViews(`  view v {\n${body}`)['m.c4']!.replace(/\n/g, eol);

  it.each(LAYOUTS.flatMap(([name, body, replaced]) => ['\n', '\r\n'].map((eol) => [`${name} (${JSON.stringify(eol)})`, body, replaced, eol] as const)))(
    'replacement: %s',
    async (_, body, replaced, eol) => {
      const mutator = LikeC4Mutator.fromFiles({ 'm.c4': text(body, eol) });
      mutator.updateView('v', { order: 3 });
      expect(mutator.serialize()['m.c4']).toBe(text(replaced, eol));
      expect((await lc4View(mutator.serialize(), 'v')).order).toBe(3);
    },
  );

  it.each(LAYOUTS.flatMap(([name, body, , removed]) => ['\n', '\r\n'].map((eol) => [`${name} (${JSON.stringify(eol)})`, body, removed, eol] as const)))(
    'removal: %s',
    async (_, body, removed, eol) => {
      const mutator = LikeC4Mutator.fromFiles({ 'm.c4': text(body, eol) });
      mutator.updateView('v', { order: null });
      expect(mutator.serialize()['m.c4']).toBe(text(removed, eol));
      const files = mutator.serialize();
      expect((await validateLikeC4(files)).filter((m) => m.includes('order'))).toEqual([]);
      expect((await lc4View(files, 'v')).order).toBeUndefined();
    },
  );

  it('order with no literal: a value is written and the rule kept; null removes the keyword', async () => {
    const files = withViews('  view v {\n    order include *\n  }\n');
    const set = LikeC4Mutator.fromFiles(files);
    set.updateView('v', { order: 3 });
    const after = set.serialize()['m.c4']!;
    expect(after.match(/\border\b/g)).toHaveLength(1);
    expect((await lc4View(set.serialize(), 'v')).order).toBe(3);
    expect(set.getView('v')!.order).toEqual({ value: 3, inModel: true });
    expect(set.getView('v')!.rules.map((r) => r.text)).toEqual(['include *']);
    const unset = LikeC4Mutator.fromFiles(files);
    unset.updateView('v', { order: null });
    expect(unset.serialize()['m.c4']).not.toMatch(/\border\b/);
    expect(unset.getView('v')!.rules.map((r) => r.text)).toEqual(['include *']);
  });
});

describe('rejections (row 30)', () => {
  function expectRejected(mutator: LikeC4Mutator, field: string, write: () => unknown): void {
    const before = [mutator.serialize(), mutator.listViews()];
    let error: unknown;
    try {
      write();
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe(field);
    expect([mutator.serialize(), mutator.listViews()]).toEqual(before);
  }

  it.each([
    ['order -1', 'v', { order: -1 }, 'order'],
    ['order 1.5', 'v', { order: 1.5 }, 'order'],
    ['order 2^53', 'v', { order: 2 ** 53 }, 'order'],
    ['routing curved', 'v', { routing: 'curved' }, 'routing'],
    ['variant grid', 'd', { variant: 'grid' }, 'variant'],
    ['variant on an element view', 'v', { variant: 'sequence' }, 'variant'],
  ])('%s → %s', (_, id, patch, field) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, field, () => mutator.updateView(id, patch as never));
  });

  it('variant on a deployment view → variant', () => {
    const files = { 'm.c4': `${HEAD}deployment {\n}\nviews {\n  deployment view p {\n    include *\n  }\n}\n`.replace('  tag t\n', '  tag t\n  deploymentNode zone\n') };
    const mutator = LikeC4Mutator.fromFiles(files);
    expectRejected(mutator, 'variant', () => mutator.updateView('p', { variant: 'sequence' }));
  });

  it('accepts order 0 and a dynamic view variant (controls)', async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.updateView('v', { order: 0 });
    mutator.updateView('d', { variant: 'sequence' });
    await expectValidViewWrite(mutator, FILES);
  });
});

describe('view properties on an input with an unrelated LikeC4 error (row 66)', () => {
  it('writes order and routing, introducing no error', async () => {
    const root = join(import.meta.dirname, '..', 'fixtures', 'views-catalog');
    const files = {
      ...Object.fromEntries(readdirSync(root).sort().map((f) => [f, readFileSync(join(root, f), 'utf8')])),
      'broken.c4': 'model {\n  x -> ghost\n}\n',
    };
    expect((await validateLikeC4(files)).some((m) => m.startsWith('broken.c4'))).toBe(true);
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.updateView('landscape', { order: 2, routing: 'ortho' });
    const from = '    link https://example.com/runbook\n    include *\n';
    expect(files['views.c4']!.split(from)).toHaveLength(2);
    expect(mutator.serialize()['views.c4']).toBe(files['views.c4']!.replace(from, '    link https://example.com/runbook\n    order 2\n    routing ortho\n    include *\n'));
    await expectViewWriteOnInvalidInput(mutator, files);
  });
});
