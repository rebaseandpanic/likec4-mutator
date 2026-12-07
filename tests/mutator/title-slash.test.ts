/**
 * A `/` in a view or element title separates view folders; `\/` is a
 * literal slash (LikeC4 docs, "Organize views").  Title values use that
 * notation and are written in the docs' form (lc4m-15.27, part C item 5):
 * `\/` stays `\/`, any other backslash is escaped.  Titles must read back as
 * intended — in LikeC4's computed views (title and folder) and as element
 * titles in the library and in LikeC4.
 */
import { describe, expect, it } from 'vitest';
import { C4Parser, LikeC4Mutator } from '../../src/index.js';
import { buildLikeC4Model, expectAgreesWithLikeC4, expectValidLikeC4, parsedViews } from '../helpers/likec4-model.js';

const SPEC = `specification {
  element service
}
`;

const LITERAL = 'Cost \\/ Benefit'; // Cost \/ Benefit
const FOLDER = 'Deployment / Prod';
const BACKSLASH = 'C:\\temp'; // C:\temp

it('P06 moves an authored slash-escaped title both ways and keeps the implicit view path', async () => {
  const files = { 'm.c4': SPEC + String.raw`model {
  app = service 'Billing / Cost \/ Benefit' {
    title 'Masked / Title'
  }
}
` };
  const mutator = LikeC4Mutator.fromFiles(files);
  const expected = { title: 'Cost / Benefit', folder: 'Auto/Billing' };
  const before = await buildLikeC4Model(files, { implicitViews: true });
  expect(before.views['__app']).toEqual(expected);
  expect(mutator.getElement('app')?.title).toBe('Billing / Cost / Benefit');
  expect(mutator.updateElement('app', { textPlacement: { title: 'body' } }).changedFiles).toEqual(['m.c4']);
  const offered = mutator.serialize();
  expect(offered['m.c4']).toContain(String.raw`title 'Billing / Cost \/ Benefit'`);
  expect(offered['m.c4']).toContain("title 'Masked / Title'");
  expect(offered['m.c4']).not.toContain("app = service 'Billing");
  expect(mutator.getElement('app')?.title).toBe('Billing / Cost / Benefit');
  expect((await buildLikeC4Model(offered, { implicitViews: true })).views['__app']).toEqual(expected);
  expect(mutator.updateElement('app', { textPlacement: { title: 'inline' } }).changedFiles).toEqual(['m.c4']);
  expect(mutator.serialize()['m.c4']).toContain(String.raw`app = service 'Billing / Cost \/ Benefit'`);
  expect((await buildLikeC4Model(mutator.serialize(), { implicitViews: true })).views['__app']).toEqual(expected);
});

it('P06 formats explicit inline title and summary using their respective slash semantics', async () => {
  const mutator = LikeC4Mutator.fromFiles({ 'm.c4': SPEC + 'model {\n}\n' });
  const title = String.raw`Billing / Cost \/ Benefit`;
  const summary = String.raw`Run \/ usage`;
  expect(mutator.addElement(null, {
    name: 'app', kind: 'service', title, summary, textPlacement: { title: 'inline', summary: 'inline' },
  })).toBe('app');
  expect(mutator.serialize()['m.c4']).toContain(String.raw`app = service 'Billing / Cost \/ Benefit' 'Run \\/ usage'`);
  expect(mutator.getElement('app')).toMatchObject({ title: 'Billing / Cost / Benefit', summary });
  const native = await buildLikeC4Model(mutator.serialize(), { implicitViews: true });
  expect(native.errors).toEqual([]);
  expect(native.views['__app']).toEqual({ title: 'Cost / Benefit', folder: 'Auto/Billing' });
});

it('P06 reuses the matching named title and keeps slash handling when replacing it', async () => {
  const title = String.raw`Billing / Cost \/ Benefit`;
  const files = { 'm.c4': SPEC + `model { app = service '${title}' { title '${title}' } }` };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateElement('app', { textPlacement: { title: 'body' } }).changedFiles).toEqual(['m.c4']);
  const moved = mutator.serialize()['m.c4']!;
  expect(moved.split(`title '${title}'`)).toHaveLength(2);
  expect((await buildLikeC4Model(mutator.serialize(), { implicitViews: true })).views['__app']).toEqual({
    title: 'Cost / Benefit', folder: 'Auto/Billing',
  });

  const replacement = String.raw`Billing / Spend \/ Revenue`;
  mutator.updateElement('app', { title: replacement, textPlacement: { title: 'body' } });
  expect(mutator.serialize()['m.c4']).toContain(`title '${replacement}'`);
  expect(mutator.getElement('app')?.title).toBe('Billing / Spend / Revenue');
  expect((await buildLikeC4Model(mutator.serialize(), { implicitViews: true })).views['__app']).toEqual({
    title: 'Spend / Revenue', folder: 'Auto/Billing',
  });
});

describe('view titles', () => {
  it.each(['\n', '\r\n'] as const)('View title AST, display and folder (%j)', async (eol) => {
    const source = `${SPEC}model {
  a = service
}
views 'Team / Platform' {
}
`.replaceAll('\n', eol);
    const file = 'm.c4';
    const mutator = LikeC4Mutator.fromFiles({ [file]: source });
    const multiline = 'Services / Billing\nCost \\/ Benefit';
    mutator.addView({ id: 'plain', type: 'element', target: 'a', title: { txt: 'Services / Billing Cost \\/ Benefit' } });
    mutator.addView({ id: 'rich', type: 'element', target: 'a', title: { md: multiline } });
    const files = mutator.serialize();
    const { ast, errors } = new C4Parser().parse(files[file]!);
    expect(errors).toEqual([]);
    const [plain, rich] = ast.views[0].views.map((view: { body: { props: Array<{ value: unknown }> } }) => view.body.props[0]!.value);
    expect(plain).toMatchObject({ text: 'Services / Billing Cost / Benefit' });
    expect(rich.markdown.split(eol).slice(1, -1).map((line: string) => line.trimStart())).toEqual([
      'Services / Billing', 'Cost \\/ Benefit',
    ]);
    const titleBreak = eol === '\r\n' ? '\r ' : ' ';
    expect(mutator.getView('plain')).toMatchObject({ title: 'Services / Billing Cost \\/ Benefit', folder: 'Team / Platform' });
    expect(mutator.getView('rich')).toMatchObject({ title: `Services / Billing${titleBreak}Cost \\/ Benefit`, folder: 'Team / Platform' });
    const parsed = (await parsedViews(files)).find(({ view }) => view.id === 'rich');
    expect(parsed?.view.title).toBe(`Team / Platform / Services / Billing${titleBreak}Cost \\/ Benefit`);
    const model = await buildLikeC4Model(files);
    expect(model.errors).toEqual([]);
    expect(model.views.plain).toEqual({ title: 'Billing Cost / Benefit', folder: 'Team/Platform/Services' });
    expect(model.views.rich).toEqual({ title: `Billing${titleBreak}Cost / Benefit`, folder: 'Team/Platform/Services' });

    expect(() => mutator.updateView('rich', { title: { txt: multiline } }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'title' }));
    expect(mutator.serialize()).toEqual(files);
  });

  it('a literal slash, a folder separator and another backslash read back as intended', async () => {
    const m = LikeC4Mutator.fromFiles({ 'spec.c4': SPEC, 'model.c4': `model {\n  a = service\n}\nviews {\n}\n` });
    m.addView({ id: 'literal', type: 'element', target: 'a', title: LITERAL });
    m.addView({ id: 'folder', type: 'element', target: 'a', title: FOLDER });
    m.addView({ id: 'backslash', type: 'element', target: 'a', title: BACKSLASH });
    const files = m.serialize();
    await expectValidLikeC4(files);
    const lines = files['model.c4']!.split('\n');
    expect(lines).toContain("    title 'Cost \\/ Benefit'");
    expect(lines).toContain("    title 'Deployment / Prod'");
    expect(lines).toContain("    title 'C:\\\\temp'");
    const { views } = await buildLikeC4Model(files);
    expect(views['literal']).toEqual({ title: 'Cost / Benefit', folder: '' });
    expect(views['folder']).toEqual({ title: 'Prod', folder: 'Deployment' });
    expect(views['backslash']).toEqual({ title: 'C:\\temp', folder: '' });
  });
});

describe('element titles', () => {
  const MODEL = `model {
  a = service 'Old'
  b = service {
    title 'Old'
  }
}
`;

  it.each([
    ['an inline title', 'a', `  a = service 'Cost \\/ Benefit'`],
    ['a body title', 'b', `    title 'Cost \\/ Benefit'`],
  ])('updateElement writes the escape of %s as the docs do, and LikeC4 and the library agree on it', async (_, fqn, line) => {
    const m = LikeC4Mutator.fromFiles({ 'spec.c4': SPEC, 'model.c4': MODEL });
    m.updateElement(fqn, { title: LITERAL });
    const files = m.serialize();
    await expectValidLikeC4(files);
    expect(files['model.c4']!.split('\n')).toContain(line);
    const element = m.getElement(fqn)!;
    expect(element.title).toBe('Cost / Benefit');
    await expectAgreesWithLikeC4(files, fqn, element);
  });

  it('the implicit views of elements land in folders as the titles say', async () => {
    const m = LikeC4Mutator.fromFiles({ 'spec.c4': SPEC, 'model.c4': `model {\n}\n` });
    m.addElement(null, { name: 'x', kind: 'service', title: LITERAL });
    m.addElement(null, { name: 'y', kind: 'service', title: 'Ops / Db' });
    const files = m.serialize();
    await expectValidLikeC4(files);
    const { views, elements } = await buildLikeC4Model(files, { implicitViews: true });
    expect(views['__x']).toEqual({ title: 'Cost / Benefit', folder: 'Auto' });
    expect(views['__y']).toEqual({ title: 'Db', folder: 'Auto/Ops' });
    expect(elements['x']?.title).toBe('Cost / Benefit');
    expect(m.getElement('x')?.title).toBe('Cost / Benefit');
  });
});
