/**
 * A body may declare `summary`, `description` or `technology` more than once.
 * LikeC4 uses the LAST declaration (the body properties are folded into an
 * object, so a later key overwrites an earlier one).  An update must therefore
 * change what LikeC4 reads, whichever declaration that is.
 */
import { describe, it, expect } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { C4Parser } from '../../src/parser/parser.js';
import { buildLikeC4Model, plainText } from '../helpers/likec4-model.js';

type Txt = { txt?: string } | string | undefined;
const text = (v: Txt): string | undefined => (typeof v === 'object' ? v?.txt : v);

const SOURCE = `specification { element service }
model {
  x = service
  y = service
  x -> y 'T' {
    description 'first'
    description 'second'
    technology 'tA'
    technology 'tB'
  }
  a = service {
    summary 's1'
    summary 's2'
    description 'e1'
    description 'e2'
    technology 'k1'
    technology 'k2'
  }
}
`;

describe('updates change the repeated string property LikeC4 reads', () => {
  it.each(['summary', 'description', 'technology'] as const)('updateElement %s', async (key) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': SOURCE });
    m.updateElement('a', { [key]: 'NEW' });

    expect(m.getElement('a')?.[key]).toBe('NEW');
    const model = await buildLikeC4Model(m.serialize());
    expect(model.errors).toEqual([]);
    const a = model.elements['a'] as unknown as Record<string, Txt>;
    expect(text(a[key])).toBe('NEW');
  });

  it.each(['description', 'technology'] as const)('updateRelationship %s', async (key) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': SOURCE });
    m.updateRelationship({ source: 'x', target: 'y' }, { [key]: 'NEW' });

    expect(m.getRelationships({ sourceFqn: 'x' })[0]?.[key]).toBe('NEW');
    const model = await buildLikeC4Model(m.serialize());
    expect(model.errors).toEqual([]);
    const rel = model.relations[0] as unknown as Record<string, Txt>;
    expect(text(rel[key])).toBe('NEW');
  });
});

/**
 * An element may carry its summary and technology as positional strings after
 * the title (`a = service 'title' 'summary' 'technology'`).  LikeC4
 * (`parseBaseProps`) prefers them over the body: a summary when non-empty, a
 * technology whenever written (an empty one leaves the element without
 * technology).  The library reports the empty inline technology as written.
 */
const INLINE = `specification { element service }
model {
  a = service 'T' 'S' 'K' {
    summary 'bs'
    technology 'bt'
  }
  b = service 'T' '' 'K' {
    summary 'bs1'
    summary 'bs2'
  }
  c = service 'T' 'S'
  d = service 'T' 'S' '' {
    technology 'bt'
  }
  e = service 'T' 'S' 'K'
}
`;

describe('inline element summary and technology', () => {
  it.each([
    ['a', 'summary', 'S'],
    ['a', 'technology', 'K'],
    ['b', 'summary', 'bs2'],
    ['b', 'technology', 'K'],
    ['c', 'summary', 'S'],
    ['d', 'technology', ''],
    ['e', 'summary', 'S'],
    ['e', 'technology', 'K'],
  ] as const)('getElement(%s).%s reads what LikeC4 uses', async (fqn, key, expected) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': INLINE });
    expect(m.getElement(fqn)?.[key]).toBe(expected);
    const model = await buildLikeC4Model(m.serialize());
    expect(model.errors).toEqual([]);
    const el = model.elements[fqn] as unknown as Record<string, Txt>;
    // LikeC4 drops an empty value from the computed model.
    expect(text(el[key]) ?? '').toBe(expected);
  });

  it.each([
    ['a', { summary: 'NEW' }],
    ['a', { technology: 'NEW' }],
    ['a', { summary: 'NS', technology: 'NT', description: 'ND' }],
    ['b', { summary: 'NEW' }],
    ['c', { summary: 'NEW' }],
    ['c', { technology: 'NEW' }],
    ['d', { technology: 'NEW' }],
    ['e', { summary: 'NS', technology: 'NT' }],
    ['a', { summary: '' }],
    ['a', { technology: '' }],
    ['e', { summary: '' }],
  ] as const)('updateElement(%s, %o) changes what LikeC4 reads', async (fqn, patch) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': INLINE });
    m.updateElement(fqn, patch);

    const info = m.getElement(fqn) as unknown as Record<string, string | undefined>;
    const model = await buildLikeC4Model(m.serialize());
    expect(model.errors).toEqual([]);
    const el = model.elements[fqn] as unknown as Record<string, Txt>;
    for (const [key, value] of Object.entries(patch)) {
      expect(info[key]).toBe(value);
      expect(text(el[key]) ?? '').toBe(value);
    }
    expect(text(el['title'])).toBe('T');
  });
});

/**
 * Body strings may be written as triple-quoted Markdown.  LikeC4 reads them
 * (`{ md }`); the library reports their text instead of dropping them.
 */
const MARKDOWN = `specification { element service }
model {
  a = service {
    summary '''
      **S** md
    '''
    description '''
      # D
    '''
  }
  b = service 'T' '' {
    summary 'plain'
    summary '''
      last md
    '''
  }
  x = service
  y = service
  x -> y 'T' {
    description '''
      rel md
    '''
  }
}
`;

type Md = { md?: string; txt?: string } | undefined;
const content = (v: Md): string | undefined => v?.md ?? v?.txt;

describe('Markdown body strings', () => {
  it.each([
    ['a', 'summary'],
    ['a', 'description'],
    ['b', 'summary'],
  ] as const)('getElement(%s).%s reads the Markdown LikeC4 uses', async (fqn, key) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': MARKDOWN });
    const model = await buildLikeC4Model(m.serialize());
    expect(model.errors).toEqual([]);
    const expected = content((model.elements[fqn] as unknown as Record<string, Md>)[key]);
    expect(expected).toBeDefined();
    expect(m.getElement(fqn)?.[key]).toBe(expected);
  });

  it('getRelationships reads a Markdown description', async () => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': MARKDOWN });
    const model = await buildLikeC4Model(m.serialize());
    const expected = content((model.relations[0] as unknown as Record<string, Md>)['description']);
    expect(expected).toBeDefined();
    expect(m.getRelationships({ sourceFqn: 'x' })[0]?.description).toBe(expected);
  });
});

it('Element Markdown text and positional precedence', { timeout: 120_000 }, async () => {
  const source = `specification { element service }
model {
  a = service 'Old title' /* keep the header comment */ 'Inline summary' 'Node\\nRuntime' {
    title 'Masked body title'
    summary """Masked body summary""" // preserve summary
    technology 'Masked runtime' // preserve runtime
    description 'Ordinary'
    description """Markdown""" // keep the body comment
    child = service 'Existing child'
  }
  b = service 'Other element'
}`;
  const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
  const title = 'Platform / Cost \\/ Benefit';
  m.updateElement('a', { title: { md: title }, description: 'New detail' });
  const files = m.serialize();
  const { ast, errors } = new C4Parser().parse(files['m.c4']!);
  expect(errors).toEqual([]);
  const [a] = ast.models[0].elements;
  expect(a.props ?? []).toEqual([]);
  const values = Object.fromEntries(a.body.props.map((prop: { key: string; value: unknown }) => [prop.key, prop.value]));
  expect(values.title).toMatchObject({ markdown: expect.stringContaining(title) });
  expect(values.summary).toMatchObject({ text: 'Inline summary' });
  expect(values.technology).toMatchObject({ text: 'Node Runtime' });
  const peers = (key: string) => a.body.props.filter((prop: { key: string }) => prop.key === key)
    .map((prop: { value: unknown }) => prop.value);
  expect(peers('summary')).toMatchObject([
    { markdown: 'Masked body summary' }, { text: 'Inline summary' },
  ]);
  expect(peers('technology')).toMatchObject([{ text: 'Masked runtime' }, { text: 'Node Runtime' }]);
  expect(files['m.c4']).toContain('    summary """Masked body summary""" // preserve summary\n');
  expect(files['m.c4']).toContain("    technology 'Masked runtime' // preserve runtime\n");
  expect(files['m.c4']).toContain("    technology 'Node Runtime'\n    child = service 'Existing child'\n");
  const descriptions = a.body.props.filter((prop: { key: string }) => prop.key === 'description');
  expect(descriptions.map((prop: { value: unknown }) => prop.value)).toMatchObject([
    { text: 'New detail' }, { markdown: expect.stringContaining('New detail') },
  ]);
  expect(descriptions[1].value.$cstNode.text).toMatch(/^"""/);
  expect(files['m.c4']).toContain('/* keep the header comment */');
  expect(files['m.c4']).toContain('""" // keep the body comment');
  expect(files['m.c4'].endsWith("  b = service 'Other element'\n}")).toBe(true);

  const model = await buildLikeC4Model(files, { implicitViews: true });
  expect(model.errors).toEqual([]);
  expect(model.views.__a).toEqual({ title: 'Cost / Benefit', folder: 'Auto/Platform' });
  expect(plainText(model.elements.a?.summary)).toBe('Inline summary');
  expect(plainText(model.elements.a?.description)).toBe('New detail');
  expect(model.elements.a).toMatchObject({ title: 'Platform / Cost / Benefit', technology: 'Node Runtime' });
  expect(m.getElement('a')).toMatchObject({ title: 'Platform / Cost / Benefit', summary: 'Inline summary', technology: 'Node Runtime', description: 'New detail' });
  expect(m.getElement('b')?.title).toBe('Other element');

  m.updateElement('a', { title: 'Still Markdown', summary: { md: 'Markdown summary' }, technology: { md: 'Tech\nUpdated' } });
  m.updateElement('a', { description: { txt: 'Explicit ordinary' } });
  expect(m.serialize()['m.c4']).toMatch(/title '''\n\s+Still Markdown/);
  expect(m.serialize()['m.c4'].match(/description 'Explicit ordinary'/g)).toHaveLength(2);
  expect(m.getElement('a')).toMatchObject({ title: 'Still Markdown', summary: 'Markdown summary', technology: 'Tech\nUpdated', description: 'Explicit ordinary' });
  m.addElement(null, {
    name: 'newSvc', kind: 'service', title: 'Service\nName', summary: { md: '# Short' },
    description: { txt: 'Ordinary details' }, technology: { md: 'First\nSecond' },
  });
  const created = m.serialize();
  const createdAst = new C4Parser().parse(created['m.c4']!);
  expect(createdAst.errors).toEqual([]);
  const fresh = createdAst.ast.models[0].elements[2];
  expect(fresh.props ?? []).toEqual([]);
  expect(fresh.body.props.map(({ key, value }: { key: string; value: unknown }) => ({ key, value }))).toMatchObject([
    { key: 'title', value: { markdown: expect.stringContaining('Name') } },
    { key: 'summary', value: { markdown: expect.stringContaining('# Short') } },
    { key: 'description', value: { text: 'Ordinary details' } },
    { key: 'technology', value: { markdown: expect.stringContaining('Second') } },
  ]);
  const computed = await buildLikeC4Model(created);
  expect(computed.errors).toEqual([]);
  expect(computed.elements.newSvc).toMatchObject({
    title: 'Service\nName', summary: { md: '# Short' }, description: { txt: 'Ordinary details' }, technology: 'First\nSecond',
  });
  expect(computed.elements.a).toMatchObject({ title: 'Still Markdown', summary: { md: 'Markdown summary' }, technology: 'Tech\nUpdated', description: { txt: 'Explicit ordinary' } });
  expect(() => m.updateElement('a', { title: { txt: 'Invalid\nordinary' } }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'title' }));
  expect(m.serialize()).toEqual(created);
});
