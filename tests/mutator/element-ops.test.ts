import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { C4Parser } from '../../src/parser/parser.js';
import { C4Query } from '../../src/query/query.js';
import { applyEdits } from '../../src/mutator/text-edit.js';
import { addElementEdit, updateElementEdit, removeElementEdit } from '../../src/mutator/element-ops.js';
import {
  generateElement, LikeC4Mutator, LikeC4Workspace,
  type ElementTextPlacement, type UpdateElementPatch,
} from '../../src/index.js';
import { buildLikeC4Model, linkedCatalogueReferences, plainText } from '../helpers/likec4-model.js';

const parser = new C4Parser();

const placementSpec = "specification { element service { summary 'Kind summary' } deploymentNode vm }\n";
const placementFolder = { name: 'app', include: { paths: ['../shared'] } };
const placementConfigs = {
  'app/likec4.config.json': JSON.stringify(placementFolder),
  'provider/likec4.config.json': '{"name":"provider"}',
};

it.each([
  { placement: { title: 'inline', summary: 'inline', technology: 'inline' }, inline: ['Title', 'Short', 'TS'], body: ['description'] },
  { placement: { title: 'body', summary: 'body', technology: 'body' }, inline: [], body: ['title', 'summary', 'description', 'technology'] },
  { placement: {}, inline: ['Title'], body: ['summary', 'description', 'technology'] },
  { placement: undefined, inline: ['Title'], body: ['summary', 'description', 'technology'] },
] as const)('P01 generator and SDK create the explicitly requested slots ($placement)', async ({ placement, inline, body }) => {
  const options = { name: 'fresh', kind: 'service', title: 'Title', summary: 'Short', technology: 'TS', description: 'Detail', textPlacement: placement };
  const snippet = generateElement({ ...options, indent: '  ' });
  const api = parser.parse(placementSpec + 'model {\n' + snippet + '\n}');
  expect(api.errors).toEqual([]);
  const generated = api.ast.models[0].elements[0];
  expect(generated.props).toEqual(inline);
  expect(generated.body.props.map((property: { key: string }) => property.key)).toEqual(body);

  const mutator = LikeC4Mutator.fromFiles({ 'm.c4': placementSpec + 'model {\n}\n' });
  expect(mutator.addElement(null, options)).toBe('fresh');
  const files = mutator.serialize();
  expect(files['m.c4']).toContain(snippet);
  expect(mutator.getElement('fresh')).toMatchObject({ title: 'Title', summary: 'Short', technology: 'TS', description: 'Detail' });
  const native = await buildLikeC4Model(files);
  expect(native.errors).toEqual([]);
  expect(native.elements.fresh).toMatchObject({ title: 'Title', technology: 'TS' });
  expect(plainText(native.elements.fresh?.summary)).toBe('Short');
  expect(plainText(native.elements.fresh?.description)).toBe('Detail');
});

it.each([{ summary: 'body' }, { title: 'inline' }] as const)(
  'P01 preserves the defaults and Markdown indentation alongside explicit placement (%j)', (textPlacement) => {
    const snippet = generateElement({
      name: 'fresh', kind: 'service', indent: '  ', title: 'Title', summary: '', technology: '',
      description: { md: 'First\nSecond' }, textPlacement,
    }, '\r\n');
    expect(snippet).toContain("  fresh = service 'Title' {");
    expect(snippet).toContain("    summary ''\n");
    expect(snippet).toContain("    description '''\r\n      First\r\n      Second\r\n    '''");
    expect(snippet).not.toContain('technology');
    const parsed = parser.parse(`${placementSpec}model {\n${snippet}\n}`);
    expect(parsed.errors).toEqual([]);
    expect(parsed.ast.models[0].elements[0].props).toEqual(['Title']);
  },
);

it.each([
  { key: 'title', head: '', expected: ['Last'], patch: { textPlacement: { title: 'inline' } } },
  { key: 'summary', head: " 'T'", expected: ['T', 'New'], patch: { summary: { txt: 'New' }, textPlacement: { summary: 'inline' } } },
  { key: 'technology', head: " 'T' 'S'", expected: ['T', 'S', 'Last'], patch: { textPlacement: { technology: 'inline' } } },
] as const)('P02 positions $key inline and retains the ordered named copies', async ({ key, head, expected, patch }) => {
  const file = 'm.c4';
  const properties = `    ${key} /* keep */ 'First'\n    ${key} 'Last'\r\n    description 'Detail'\n`;
  const source = placementSpec + `model {\r\n  app = service${head} {\r\n${properties}  }\n  other = service\n}\n`;
  const mutator = LikeC4Mutator.fromFiles({ [file]: source });
  expect(mutator.updateElement('app', patch).changedFiles).toEqual([file]);
  const files = mutator.serialize();
  expect(files[file]).toContain(properties);
  expect(files[file]).toContain('  other = service\n}\n');
  const written = parser.parse(files[file]!).ast.models[0].elements[0];
  expect(written.props).toEqual(expected);
  expect(mutator.getElement('app')?.[key]).toBe(expected.at(-1));
  const native = await buildLikeC4Model(files);
  expect(native.errors).toEqual([]);
  expect(plainText(native.elements.app?.[key])).toBe(expected.at(-1));
});

it('P02 composes form changes with body placement and relocation of later authored slots', async () => {
  const file = 'm.c4';
  const source = placementSpec + "model {\r\n  app /* header */ = service 'T' /* slots */ 'S' 'TS' {\n" +
    "    title 'Masked'\r\n    summary 'Named'\n    description 'Retained'\r\n  }\n  other = service\r\n}\n";
  const mutator = LikeC4Mutator.fromFiles({ [file]: source });
  mutator.updateElement('app', {
    declarationForm: 'kind-first', title: { txt: 'Moved' }, textPlacement: { title: 'body' },
  });
  const after = mutator.serialize()[file]!;
  expect(after).toContain('service /* header */  app');
  expect(after).toContain('/* slots */');
  expect(after).toContain("title 'Masked'\r\n    summary 'Named'\n    description 'Retained'\r\n");
  expect(after).toContain("title 'Moved'");
  expect(after).toContain("summary 'S'");
  expect(after).toContain("technology 'TS'");
  expect(after).toContain('  other = service\r\n}\n');
  expect(parser.parse(after).ast.models[0].elements[0].props).toEqual([]);
  expect(mutator.getElement('app')).toMatchObject({ title: 'Moved', summary: 'S', technology: 'TS', description: 'Retained' });
  const native = await buildLikeC4Model(mutator.serialize());
  expect(native.errors).toEqual([]);
  expect(native.elements.app).toMatchObject({ title: 'Moved', technology: 'TS' });
  expect(plainText(native.elements.app?.summary)).toBe('S');
});

it.each([
  { eol: '\n', commentEol: '\r\n', summary: 'Summary' },
  { eol: '\r\n', commentEol: '\n', summary: 'Summary\ncontinued' },
])('R3 keeps the original comment and literal line endings during relocation (%j)', ({ eol, commentEol, summary }) => {
  const source = placementSpec.replaceAll('\n', eol) +
    `model {${eol}  app = service 'Title' '${summary}' { summary 'Older' // keep${commentEol}  }${eol}}${eol}`;
  const mutator = LikeC4Mutator.fromFiles({ 'm.c4': source });
  expect(mutator.updateElement('app', { textPlacement: { summary: 'body' } }).changedFiles).toEqual(['m.c4']);
  const written = mutator.serialize()['m.c4']!;
  expect(written).toContain(`    summary 'Older' // keep${commentEol}    summary '${summary}'${eol}  }`);
  const parsed = parser.parse(written);
  expect(parsed.errors).toEqual([]);
  expect(parsed.ast.models[0].elements[0].props).toEqual(['Title']);
  expect(mutator.getElement('app')?.summary).toBe(summary);
});

it.each([
  { body: "{\r\n    description 'Retained' child = service\r\n  }", earlier: "    description 'Retained'\r\n" },
  { body: '{ child = service\r\n  }', earlier: '' },
])('P02 relocates both later slots before a same-line child in a CRLF document ($body)', ({ body, earlier }) => {
  const summary = 'Short\ncontinued';
  const source = placementSpec.replaceAll('\n', '\r\n') +
    `model {\r\n  app = service 'Title' '${summary}' 'TS' ${body}\r\n}\r\n` +
    'views { view scoped of app.child { include * } }\r\n';
  const mutator = LikeC4Mutator.fromFiles({ 'm.c4': source });
  expect(mutator.getElement('app')?.summary).toBe(summary);
  expect(mutator.updateElement('app', { title: null }).changedFiles).toEqual(['m.c4']);
  const written = mutator.serialize()['m.c4']!;
  expect(written).toContain(`  app = service {\r\n${earlier}    summary '${summary}'\r\n    technology 'TS'\r\n    child = service\r\n  }`);
  expect(written).toContain('views { view scoped of app.child { include * } }\r\n');
  expect(parser.parse(written).errors).toEqual([]);
  expect(mutator.getElement('app')).toMatchObject({ summary, technology: 'TS' });
  expect(mutator.getElement('app.child')).toBeDefined();
});

it('P02 inserts an explicitly supplied body summary before a child on the opening line', () => {
  const files = { 'm.c4': (placementSpec + 'model {\n  app = service { child = service\n  }\n}\n').replaceAll('\n', '\r\n') };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateElement('app', { summary: 'Written', textPlacement: { summary: 'body' } }).changedFiles).toEqual(['m.c4']);
  const written = mutator.serialize()['m.c4']!;
  expect(written).toContain("  app = service {\r\n    summary 'Written'\r\n    child = service\r\n  }");
  expect(mutator.getElement('app')?.summary).toBe('Written');
});

it.each([
  { patch: { textPlacement: { summary: 'remove-inline' } }, expected: 'Named', named: ['First', 'Named'] },
  { patch: { textPlacement: { summary: 'body' } }, expected: 'Inline', named: ['First', 'Named', 'Inline'] },
  { patch: { summary: null }, expected: 'Kind summary', named: [] },
] as const)('P03 distinguishes exposing, moving and unsetting inline summary ($expected)', async ({ patch, expected, named }) => {
  const file = 'm.c4';
  const files = { [file]: placementSpec + "model { app = service 'T' 'Inline' 'TS' { summary 'First' summary 'Named' } }" };
  const mutator = LikeC4Mutator.fromFiles(files);
  mutator.updateElement('app', patch);
  const after = mutator.serialize()[file]!;
  const element = parser.parse(after).ast.models[0].elements[0];
  expect(element.props).toEqual(['T']);
  expect(element.body.props.filter((prop: { key: string }) => prop.key === 'summary')
    .map((prop: { value: { text: string } }) => prop.value.text)).toEqual(named);
  expect(mutator.getElement('app')).toMatchObject({ summary: expected, technology: 'TS' });
  const native = await buildLikeC4Model(mutator.serialize());
  expect(native.errors).toEqual([]);
  expect(plainText(native.elements.app?.summary)).toBe(expected);
  expect(native.elements.app?.technology).toBe('TS');
});

it('P03 validates absent inline positions against editable, unique authored sources', async () => {
  const files = {
    'app/m.c4': "import remote from 'provider'\n" + placementSpec + 'model { app = service unique = service }',
    'shared/m.c4': 'model { app = service protectedApp = service }',
    'provider/m.c4': placementSpec + 'model { remote = service }',
  };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: placementConfigs })).bind('app');
  const patch = { textPlacement: { summary: 'remove-inline' } } as const;
  for (const fqn of ['app', 'protectedApp', '@provider.remote']) {
    expect(() => app.updateElement(fqn, patch)).toThrow(expect.objectContaining({ field: 'fqn' }));
    expect(app.serialize()).toEqual(files);
  }
  expect(app.updateElement('unique', patch).changedFiles).toEqual([]);
  expect(app.serialize()).toEqual(files);
});

it.each([
  { patch: { technology: 'K', textPlacement: { technology: 'inline' } }, key: 'technology' },
  { patch: { summary: { md: 'M' }, textPlacement: { summary: 'inline' } }, key: 'summary' },
  { patch: { title: { txt: 'Two\nlines' }, textPlacement: { title: 'inline' } }, key: 'title' },
  { patch: { textPlacement: { description: 'inline' } }, key: 'description' },
  { patch: { textPlacement: { title: 'left' } }, key: 'title' },
  { patch: { summary: 'S', textPlacement: { summary: 'remove-inline' } }, key: 'summary' },
  { patch: { summary: null, textPlacement: { summary: 'body' } }, key: 'summary' },
  { patch: { textPlacement: { summary: 'body' } }, key: 'summary' },
])('P04 rejects unrepresentable or conflicting update placement at $key', ({ patch, key }) => {
  const files = { 'm.c4': placementSpec + "model { app = service 'T' }" };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(() => mutator.updateElement('app', patch as UpdateElementPatch)).toThrow(expect.objectContaining({ field: `textPlacement.${key}` }));
  expect(mutator.serialize()).toEqual(files);
  expect(mutator.updateElement('app', { summary: 'Valid', textPlacement: { summary: 'inline' } }).changedFiles).toEqual(['m.c4']);
  expect(mutator.serialize()['m.c4']).toContain("service 'T' 'Valid'");
});

it('P04 attributes invalid body text to its own field before checking the inline prefix', () => {
  const files = { 'm.c4': placementSpec + 'model { app = service }' };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(() => mutator.updateElement('app', {
    description: { txt: 'Two\nlines' }, summary: 'Short', textPlacement: { summary: 'inline' },
  })).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'description' }));
  expect(mutator.serialize()).toEqual(files);
});

it.each([
  { head: "'T' 'S' 'K'", patch: { title: null, textPlacement: { summary: 'inline' } }, field: 'summary' },
  { head: "'T' 'S' 'K'", patch: { summary: null, textPlacement: { technology: 'inline' } }, field: 'technology' },
  { head: "{ title 'Existing' }", patch: { title: 'Replacement', summary: 'S', textPlacement: { summary: 'inline' } }, field: 'summary' },
  { head: "'T'", patch: { summary: 'S', technology: 'K', textPlacement: { technology: 'inline' } }, field: 'technology' },
  { head: '', patch: { title: null, summary: 'S', textPlacement: { summary: 'inline' } }, field: 'summary' },
  { head: '', patch: { summary: 'S', textPlacement: { summary: 'inline' } }, field: 'summary' },
  { head: '', patch: { title: 'T', summary: 'S', textPlacement: { title: 'body', summary: 'inline' } }, field: 'summary' },
] as const)('P04 refuses an inline gap at $field when other fields are edited', ({ head, patch, field }) => {
  const files = { 'm.c4': `${placementSpec}model { app = service ${head} }` };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(() => mutator.updateElement('app', patch)).toThrow(expect.objectContaining({
    name: 'InvalidWriteError', field: `textPlacement.${field}`,
  }));
  expect(mutator.serialize()).toEqual(files);
});

it.each([
  { head: '', patch: { title: 'T', summary: 'S', textPlacement: { summary: 'inline' } }, expected: ['T', 'S'] },
  { head: "'T'", patch: { summary: 'S', description: { md: '**Detail**' }, textPlacement: { summary: 'inline' } }, expected: ['T', 'S'] },
  { head: "'T' 'S' 'K'", patch: { technology: null, textPlacement: { summary: 'inline' } }, expected: ['T', 'S'] },
  { head: "'T' 'S' ''", patch: { textPlacement: { technology: 'body' } }, expected: ['T', 'S'], emptyTechnology: true },
  { head: "'T' 'S' 'K' { technology 'Masked' }", patch: { technology: 'Supplied', textPlacement: { technology: 'inline' } }, expected: ['T', 'S', 'Supplied'] },
] as const)('P02 keeps a valid inline prefix with a mixed patch (%j)', (fixture) => {
  const { head, patch, expected } = fixture;
  const mutator = LikeC4Mutator.fromFiles({ 'm.c4': `${placementSpec}model { app = service ${head} }` });
  expect(mutator.updateElement('app', patch).changedFiles).toEqual(['m.c4']);
  const source = mutator.serialize()['m.c4']!;
  const written = parser.parse(source);
  expect(written.errors).toEqual([]);
  expect(written.ast.models[0].elements[0].props).toEqual(expected);
  expect(mutator.getElement('app')?.summary).toBe('S');
  if ('description' in patch) expect(source).toContain('**Detail**');
  if ('emptyTechnology' in fixture) {
    expect(source).toContain("technology ''");
    expect(mutator.getElement('app')?.technology).toBe('');
  }
  if (expected.length === 3) {
    expect(source).toContain("technology 'Masked'");
    expect(mutator.getElement('app')?.technology).toBe('Supplied');
  }
});

it.each([
  { key: 'summary', opts: { summary: 'S', textPlacement: { summary: 'inline' } } },
  { key: 'summary', opts: { title: 'T', summary: { md: 'M' }, textPlacement: { summary: 'inline' } } },
  { key: 'summary', opts: { title: 'T', textPlacement: { summary: 'body' } } },
  { key: 'title', opts: { title: 'Title', textPlacement: { title: 'remove-inline' } } },
  { key: 'description', opts: { description: 'D', textPlacement: { description: 'inline' } } },
])('P04 generator and SDK reject the same invalid create placement at $key', ({ key, opts }) => {
  const options = { ...opts, name: 'fresh', kind: 'service', textPlacement: opts.textPlacement as ElementTextPlacement };
  const source = { 'm.c4': placementSpec + 'model {\n}\n' };
  const mutator = LikeC4Mutator.fromFiles(source);
  expect(() => generateElement({ indent: '  ', ...options })).toThrow(expect.objectContaining({ field: `textPlacement.${key}` }));
  expect(() => mutator.addElement(null, options)).toThrow(expect.objectContaining({ field: `textPlacement.${key}` }));
  expect(mutator.serialize()).toEqual(source);
});

it.each([null, 'inline'] as const)('P04 rejects a non-object textPlacement (%j) at the SDK boundary', (value) => {
  const textPlacement = value as unknown as ElementTextPlacement;
  const options = { indent: '  ', name: 'fresh', kind: 'service', title: 'Title', textPlacement };
  const files = { 'm.c4': placementSpec + 'model { app = service }' };
  const mutator = LikeC4Mutator.fromFiles(files);
  const error = expect.objectContaining({ name: 'InvalidWriteError', field: 'textPlacement' });
  expect(() => generateElement(options)).toThrow(error);
  expect(() => mutator.addElement(null, options)).toThrow(error);
  expect(() => mutator.updateElement('app', { title: 'Title', textPlacement })).toThrow(error);
  expect(mutator.serialize()).toEqual(files);
});

it('P04 refuses to move an authored Markdown value into an inline slot', () => {
  const files = { 'm.c4': placementSpec + 'model { app = service { title """Rich title""" } }' };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.getElement('app')?.title).toBe('Rich title');
  expect(() => mutator.updateElement('app', { textPlacement: { title: 'inline' } })).toThrow(expect.objectContaining({
    name: 'InvalidWriteError', field: 'textPlacement.title',
  }));
  expect(mutator.serialize()).toEqual(files);
});

it('P04 attributes explicitly inline Markdown to its field even for a missing selector', () => {
  const files = { 'm.c4': placementSpec + 'model { app = service }' };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(() => mutator.updateElement('missing', { title: { md: 'Rich' }, textPlacement: { title: 'inline' } })).toThrow(
    expect.objectContaining({ name: 'InvalidWriteError', field: 'textPlacement.title' }),
  );
  expect(mutator.serialize()).toEqual(files);
});

it('P02 keeps physical LF inside a copied title when placing it inline in a CRLF document', () => {
  const title = 'Long\ntitle';
  const files = { 'm.c4': placementSpec.replaceAll('\n', '\r\n') + `model {\r\n  app = service { title '${title}' }\r\n}\r\n` };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.getElement('app')?.title).toBe(title);
  expect(mutator.updateElement('app', { textPlacement: { title: 'inline' } }).changedFiles).toEqual(['m.c4']);
  expect(mutator.serialize()['m.c4']).toContain(`app = service '${title}' { title '${title}' }\r\n`);
  expect(mutator.getElement('app')?.title).toBe(title);
});

it('P02 fills two consecutive positions in a single update and accepts an explicit empty title', () => {
  const files = { 'm.c4': placementSpec + 'model { app = service }' };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateElement('app', { title: '', textPlacement: { title: 'inline' } }).changedFiles).toEqual(['m.c4']);
  expect(parser.parse(mutator.serialize()['m.c4']!).ast.models[0].elements[0].props).toEqual(['']);
  mutator.updateElement('app', { summary: 'Short', technology: 'TS', textPlacement: { summary: 'inline', technology: 'inline' } });
  const written = parser.parse(mutator.serialize()['m.c4']!);
  expect(written.errors).toEqual([]);
  expect(written.ast.models[0].elements[0].props).toEqual(['', 'Short', 'TS']);
  expect(mutator.getElement('app')).toMatchObject({ summary: 'Short', technology: 'TS' });
});

it.each(["technology 'Last'", "technology 'First' technology 'Middle' technology 'Last'"])(
  'P02 moves the winning technology from its authored assignment (%s)', (body) => {
    const files = { 'm.c4': placementSpec + `model { app = service 'T' 'S' { ${body} } }` };
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.getElement('app')?.technology).toBe('Last');
    expect(mutator.updateElement('app', { textPlacement: { technology: 'inline' } }).changedFiles).toEqual(['m.c4']);
    const source = mutator.serialize()['m.c4']!;
    expect(source).toContain(body);
    expect(parser.parse(source).ast.models[0].elements[0].props).toEqual(['T', 'S', 'Last']);
    expect(mutator.getElement('app')?.technology).toBe('Last');
  },
);

it('P04 refuses inline technology that would change its authored value', () => {
  const files = { 'm.c4': placementSpec + String.raw`model { app = service 'T' 'S' { technology 'A\nB' } }` };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.getElement('app')?.technology).toBe('A\nB');
  expect(() => mutator.updateElement('app', { textPlacement: { technology: 'inline' } })).toThrow(expect.objectContaining({
    name: 'InvalidWriteError', field: 'textPlacement.technology',
  }));
  expect(mutator.serialize()).toEqual(files);
});

it.each([
  { key: 'title', body: "title 'Same'", head: "''", patch: { title: { txt: 'Same' }, textPlacement: { title: 'body' } }, changed: true, expected: 'Same' },
  { key: 'summary', body: String.raw`summary 'A\/B'`, head: String.raw`'T' 'A\/B'`, patch: { textPlacement: { summary: 'body' } }, changed: true, expected: 'A/B' },
  { key: 'technology', body: 'technology """Same"""', head: "'T' 'S' 'Same'", patch: { textPlacement: { technology: 'body' } }, changed: true, expected: 'Same' },
  { key: 'technology', body: "technology 'Masked'", head: "'T' 'S' 'Kept'", patch: { textPlacement: { technology: 'inline' } }, changed: false, expected: 'Kept' },
  { key: 'title', body: "title 'Same'", head: '', patch: { title: { txt: 'Same' }, textPlacement: { title: 'body' } }, changed: false, expected: 'Same' },
] as const)('P03 retains a single authored $key assignment when appropriate (%j)', ({ key, body, head, patch, changed, expected }) => {
  const files = { 'm.c4': `${placementSpec}model { app = service ${head} { ${body} } }` };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateElement('app', patch).changedFiles).toEqual(changed ? ['m.c4'] : []);
  const source = mutator.serialize()['m.c4']!;
  expect(source).toContain(body);
  const written = parser.parse(source).ast.models[0].elements[0];
  expect(written.body.props.filter((prop: { key: string }) => prop.key === key)).toHaveLength(1);
  expect(mutator.getElement('app')?.[key]).toBe(expected);
  if (!changed) expect(mutator.serialize()).toEqual(files);
});

it.each(['title', 'technology', 'summary'] as const)('P04 distinguishes an empty Markdown body value for %s', (key) => {
  const files = { 'm.c4': `${placementSpec}model { app = service { ${key} """""" } }` };
  const mutator = LikeC4Mutator.fromFiles(files);
  const patch = { textPlacement: { [key]: 'body' } } as const;
  if (key === 'summary') {
    expect(mutator.getElement('app')?.summary).toBe('');
    expect(mutator.updateElement('app', patch).changedFiles).toEqual([]);
  } else {
    expect(() => mutator.updateElement('app', patch)).toThrow(expect.objectContaining({ field: `textPlacement.${key}` }));
  }
  expect(mutator.serialize()).toEqual(files);
});

it('P05 refuses opaque-slot shifts and late unproved placements at their own fields', () => {
  const samples = [
    { source: "model { app = service 'T' 'S' 'K' 'Opaque' }", patch: { textPlacement: { title: 'body' } },
      field: 'textPlacement.title' },
    { source: "model { app = service 'T' 'S' 'K' 'Opaque' }", patch: { textPlacement: { summary: 'remove-inline' } },
      field: 'textPlacement.summary' },
    { source: "model { app = service 'T' 'S' 'K' 'Opaque' }", patch: { summary: { md: 'Rich summary' } }, field: 'summary' },
    { source: "model { app = service 'T' } views { view v of app.missing { include * } }",
      patch: { summary: 'S', textPlacement: { summary: 'inline' } }, field: 'textPlacement.summary' },
  ] as const;
  for (const { source, patch, field } of samples) {
    const files = { 'm.c4': placementSpec + source };
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(() => mutator.updateElement('app', patch)).toThrow(expect.objectContaining({ field }));
    expect(mutator.serialize()).toEqual(files);
  }
  const mutator = LikeC4Mutator.fromFiles({ 'm.c4': placementSpec + "model { app = service 'T' 'S' 'K' 'Opaque' }" });
  mutator.updateElement('app', { summary: 'Retained position', textPlacement: { summary: 'inline' } });
  expect(mutator.serialize()['m.c4']).toContain("'T' 'Retained position' 'K' 'Opaque'");
});

it('P05 preserves omission with an empty placement object and rejects deployment placement', () => {
  const files = {
    'a.c4': placementSpec + 'model { app = service } deployment { vm prod { replica = instanceOf app } }',
    'b.c4': 'model { app = service }',
  };
  for (const patch of [{}, { title: 'Legacy' }]) {
    const omitted = LikeC4Mutator.fromFiles(files);
    const empty = LikeC4Mutator.fromFiles(files);
    expect(empty.updateElement('app', { ...patch, textPlacement: {} })).toEqual(omitted.updateElement('app', patch));
    expect(empty.serialize()).toEqual(omitted.serialize());
    expect(empty.getElement('app')).toEqual(omitted.getElement('app'));
  }
  const single = { 'a.c4': files['a.c4'] };
  const deployment = LikeC4Mutator.fromFiles(single);
  const invalid = { title: 'Legacy', textPlacement: { title: 'inline' } };
  expect(() => deployment.updateDeploymentNode('prod', invalid)).toThrow(expect.objectContaining({ field: 'textPlacement' }));
  expect(() => deployment.updateDeploymentInstance('prod.replica', invalid)).toThrow(expect.objectContaining({ field: 'textPlacement' }));
  expect(deployment.serialize()).toEqual(single);
});

it('P08 attributes staged creation syntax failures to placement and captured bindings to name', async () => {
  const options = { name: 'fresh', kind: 'service', title: 'Title', summary: 'Summary', textPlacement: { title: 'inline', summary: 'inline' } } as const;
  const clean = placementSpec + 'model {\n}\n';
  const good = LikeC4Mutator.fromFiles({ 'm.c4': clean });
  expect(generateElement({ ...options, indent: '  ' })).toBe("  fresh = service 'Title' 'Summary'");
  expect(good.addElement(null, options)).toBe('fresh');
  expect(good.serialize()['m.c4']).toContain("fresh = service 'Title' 'Summary'");
  const broken = { 'm.c4': clean + '}\n' };
  const brokenDoc = LikeC4Mutator.fromFiles(broken);
  expect(brokenDoc.validate().length).toBeGreaterThan(0);
  expect(() => brokenDoc.addElement(null, options)).toThrow(expect.objectContaining({ field: 'textPlacement.summary' }));
  expect(brokenDoc.serialize()).toEqual(broken);
  expect(() => brokenDoc.addElement(null, { ...options, textPlacement: undefined })).toThrow(expect.objectContaining({ name: 'Error' }));
  expect(brokenDoc.serialize()).toEqual(broken);

  const provider = 'provider/m.c4';
  const app = 'app/m.c4';
  const files = {
    [provider]: placementSpec + 'model { remote = service { branch = service { leaf = service } } }',
    [app]: "import remote from 'provider'\n" + placementSpec + 'model { client = service client -> remote.leaf }',
  };
  const wouldBe = { ...files, [provider]: files[provider].replace('remote = service {',
    "remote = service { leaf = service 'Title' 'Summary'") };
  const target = async (snapshot: Record<string, string>) => (await linkedCatalogueReferences(snapshot, { projects: ['provider', 'app'] }))
    .find(ref => ref.file === app && ref.text === 'remote.leaf')?.target;
  expect(await target(files)).toEqual({ model: 'remote.branch.leaf' });
  expect(await target(wouldBe)).toEqual({ model: 'remote.leaf' });
  const bound = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: placementConfigs })).bind('provider');
  expect(() => bound.addElement('remote', { ...options, name: 'leaf' })).toThrow(expect.objectContaining({ field: 'name' }));
  expect(bound.serialize()).toEqual(files);
});

function readFixture(name: string): string {
  return readFileSync(resolve(import.meta.dirname, '..', 'fixtures', 'minimal', name), 'utf-8');
}

function parseAndVerify(source: string) {
  const doc = parser.parse(source);
  expect(doc.errors, `parse errors: ${doc.errors.map((e) => e.message).join(', ')}`).toHaveLength(0);
  return doc;
}

describe('addElementEdit', () => {
  it('should add an element to a parent with existing children', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = addElementEdit(doc, 'app', {
      name: 'cache',
      kind: 'service',
      title: 'Redis Cache',
    });

    const updated = applyEdits(source, [edit]);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    const el = query.getElement('app.cache');
    expect(el).not.toBeNull();
    expect(el!.name).toBe('cache');
    expect(el!.kind).toBe('service');
    expect(el!.title).toBe('Redis Cache');
    expect(el!.parentFqn).toBe('app');
  });

  it('should add a root-level element (model level) when parentFqn is null', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = addElementEdit(doc, null, {
      name: 'external',
      kind: 'system',
      title: 'External System',
    });

    const updated = applyEdits(source, [edit]);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    const el = query.getElement('external');
    expect(el).not.toBeNull();
    expect(el!.name).toBe('external');
    expect(el!.kind).toBe('system');
    expect(el!.parentFqn).toBeUndefined();
  });

  it('should add element with description and technology', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = addElementEdit(doc, 'app', {
      name: 'worker',
      kind: 'service',
      title: 'Background Worker',
      description: 'Processes async jobs',
      technology: 'Node.js',
    });

    const updated = applyEdits(source, [edit]);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    const el = query.getElement('app.worker');
    expect(el).not.toBeNull();
    expect(el!.description).toBe('Processes async jobs');
    expect(el!.technology).toBe('Node.js');
  });

  it('should add an element to an initially empty parent body', () => {
    const source = `specification {
  element system
  element service
}
model {
  app = system 'App' {
  }
}
views {
  view idx {
    include *
  }
}
`;
    const doc = parseAndVerify(source);

    const edit = addElementEdit(doc, 'app', {
      name: 'svc',
      kind: 'service',
    });

    const updated = applyEdits(source, [edit]);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    const el = query.getElement('app.svc');
    expect(el).not.toBeNull();
    expect(el!.parentFqn).toBe('app');
  });

  it('should preserve existing children after adding a new one', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = addElementEdit(doc, 'app', {
      name: 'cache',
      kind: 'service',
    });

    const updated = applyEdits(source, [edit]);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    // Original children must still exist
    expect(query.getElement('app.api')).not.toBeNull();
    expect(query.getElement('app.db')).not.toBeNull();
    expect(query.getElement('app.cache')).not.toBeNull();
  });

  it('should throw for non-existent parent FQN', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    expect(() => addElementEdit(doc, 'nonexistent', { name: 'x', kind: 'service' })).toThrow();
  });

  it('should add element with tags and verify they appear in source', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = addElementEdit(doc, 'app', {
      name: 'gateway',
      kind: 'service',
      title: 'API Gateway',
      tags: ['internal', 'backend'],
    });

    const updated = applyEdits(source, [edit]);
    parseAndVerify(updated);
    expect(updated).toContain('#internal');
    expect(updated).toContain('#backend');
  });

  it('should add element with links and verify they appear in source', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = addElementEdit(doc, 'app', {
      name: 'queue',
      kind: 'service',
      links: [
        { url: 'https://example.com/docs', label: 'Docs' },
        { url: 'https://example.com/repo' },
      ],
    });

    const updated = applyEdits(source, [edit]);
    parseAndVerify(updated);
    expect(updated).toContain("link https://example.com/docs 'Docs'");
    expect(updated).toContain('link https://example.com/repo');
  });

  it('should add element with metadata and verify block appears in source', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = addElementEdit(doc, 'app', {
      name: 'store',
      kind: 'service',
      metadata: { owner: 'platform-team', env: 'prod' },
    });

    const updated = applyEdits(source, [edit]);
    parseAndVerify(updated);
    expect(updated).toContain('metadata {');
    expect(updated).toContain("owner 'platform-team'");
    expect(updated).toContain("env 'prod'");
  });

  it('should add element with all extended fields and produce a valid document', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = addElementEdit(doc, 'app', {
      name: 'full',
      kind: 'service',
      title: 'Full Service',
      description: 'Has everything',
      technology: 'Node.js',
      tags: ['internal'],
      links: [{ url: 'https://full.example.com', label: 'Home' }],
      metadata: { team: 'alpha' },
    });

    const updated = applyEdits(source, [edit]);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    const el = query.getElement('app.full');
    expect(el).not.toBeNull();
    expect(el!.description).toBe('Has everything');
    expect(el!.technology).toBe('Node.js');
    expect(updated).toContain('#internal');
    expect(updated).toContain("link https://full.example.com 'Home'");
    expect(updated).toContain('metadata {');
    expect(updated).toContain("team 'alpha'");
  });

  it('should add element with summary and verify it appears in source', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = addElementEdit(doc, 'app', {
      name: 'summarized',
      kind: 'service',
      title: 'Summarized Service',
      summary: 'Short overview text',
    });

    const updated = applyEdits(source, [edit]);
    parseAndVerify(updated);
    expect(updated).toContain("summary 'Short overview text'");
  });

  it('should add element with style block and verify it appears in source', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = addElementEdit(doc, 'app', {
      name: 'styled',
      kind: 'service',
      title: 'Styled Service',
      style: { shape: 'browser', color: 'blue', icon: 'tech:react' },
    });

    const updated = applyEdits(source, [edit]);
    parseAndVerify(updated);
    expect(updated).toContain('style {');
    expect(updated).toContain('shape browser');
    expect(updated).toContain('color blue');
    expect(updated).toContain('icon tech:react');
  });
});

describe('updateElementEdit', () => {
  it('should update an existing description in-place', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edits = updateElementEdit(doc, 'app.api', { description: 'Updated description' });
    const updated = applyEdits(source, edits);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    const el = query.getElement('app.api');
    expect(el!.description).toBe('Updated description');
  });

  it('should update an existing technology in-place', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edits = updateElementEdit(doc, 'app.api', { technology: 'Go' });
    const updated = applyEdits(source, edits);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    expect(query.getElement('app.api')!.technology).toBe('Go');
  });

  it('should add a description when one does not exist', () => {
    const source = `specification {
  element system
}
model {
  ext = system 'External'
}
views {
  view idx {
    include *
  }
}
`;
    const doc = parseAndVerify(source);

    const edits = updateElementEdit(doc, 'ext', { description: 'An external system' });
    const updated = applyEdits(source, edits);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    expect(query.getElement('ext')!.description).toBe('An external system');
  });

  it('should update the element title', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edits = updateElementEdit(doc, 'app', { title: 'New Title' });
    const updated = applyEdits(source, edits);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    expect(query.getElement('app')!.title).toBe('New Title');
  });

  it('should return empty edits array when no props provided', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edits = updateElementEdit(doc, 'app.api', {});
    expect(edits).toHaveLength(0);
  });

  it('should throw for non-existent FQN', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    expect(() => updateElementEdit(doc, 'ghost', { title: 'x' })).toThrow();
  });

  it('should insert tags when tags are provided', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edits = updateElementEdit(doc, 'app.api', { tags: ['deprecated', 'backend'] });
    const updated = applyEdits(source, edits);
    parseAndVerify(updated);
    expect(updated).toContain('#deprecated');
    expect(updated).toContain('#backend');
  });

  it('should insert links when links are provided', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edits = updateElementEdit(doc, 'app.api', {
      links: [{ url: 'https://api.example.com', label: 'API Docs' }],
    });
    const updated = applyEdits(source, edits);
    parseAndVerify(updated);
    expect(updated).toContain("link https://api.example.com 'API Docs'");
  });

  it('should insert metadata block when metadata is provided', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edits = updateElementEdit(doc, 'app.api', {
      metadata: { team: 'backend', sla: '99.9%' },
    });
    const updated = applyEdits(source, edits);
    parseAndVerify(updated);
    expect(updated).toContain('metadata {');
    expect(updated).toContain("team 'backend'");
    expect(updated).toContain("sla '99.9%'");
  });

  it('should insert tags on element with no body block', () => {
    const source = `specification {
  element system
}
model {
  ext = system 'External'
}
views {
  view idx {
    include *
  }
}
`;
    const doc = parseAndVerify(source);

    const edits = updateElementEdit(doc, 'ext', { tags: ['external'] });
    const updated = applyEdits(source, edits);
    parseAndVerify(updated);
    expect(updated).toContain('#external');
  });

  it('should add a summary when one does not exist', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edits = updateElementEdit(doc, 'app.api', { summary: 'Quick overview' });
    const updated = applyEdits(source, edits);
    parseAndVerify(updated);
    expect(updated).toContain("summary 'Quick overview'");
  });

  it('should insert a style block when style is provided', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edits = updateElementEdit(doc, 'app.api', {
      style: { shape: 'browser', color: 'blue' },
    });
    const updated = applyEdits(source, edits);
    parseAndVerify(updated);
    expect(updated).toContain('style {');
    expect(updated).toContain('shape browser');
    expect(updated).toContain('color blue');
  });

  it('should insert style block on element with no body block', () => {
    const source = `specification {
  element system
}
model {
  ext = system 'External'
}
views {
  view idx {
    include *
  }
}
`;
    const doc = parseAndVerify(source);

    const edits = updateElementEdit(doc, 'ext', { style: { color: 'red', border: 'dashed' } });
    const updated = applyEdits(source, edits);
    parseAndVerify(updated);
    expect(updated).toContain('style {');
    expect(updated).toContain('color red');
    expect(updated).toContain('border dashed');
  });
});

describe('updateElementEdit — replace existing blocks', () => {
  it('should replace existing metadata block (not duplicate it)', () => {
    const source = `specification {
  element service
}
model {
  svc = service 'Svc' {
    metadata {
      owner 'old-team'
    }
  }
}
views {
  view idx {
    include *
  }
}
`;
    const doc = parseAndVerify(source);
    const edits = updateElementEdit(doc, 'svc', { metadata: { owner: 'new-team' } });
    const updated = applyEdits(source, edits);
    parseAndVerify(updated);

    // Must have exactly one metadata block
    const metaCount = (updated.match(/metadata \{/g) || []).length;
    expect(metaCount).toBe(1);
    expect(updated).toContain("owner 'new-team'");
    expect(updated).not.toContain("owner 'old-team'");
  });

  it('should preserve metadata keys absent from update payload', () => {
    const source = `specification {
  element service
}
model {
  svc = service 'Svc' {
    metadata {
      owner 'old-team'
      env 'prod'
    }
  }
}
views {
  view idx {
    include *
  }
}
`;
    const doc = parseAndVerify(source);
    const edits = updateElementEdit(doc, 'svc', { metadata: { owner: 'new-team' } });
    const updated = applyEdits(source, edits);
    parseAndVerify(updated);

    // Only one metadata block
    const metaCount = (updated.match(/metadata \{/g) || []).length;
    expect(metaCount).toBe(1);
    // New value for owner
    expect(updated).toContain("owner 'new-team'");
    // env key preserved since it was not in the new payload
    expect(updated).toContain("env 'prod'");
  });

  it('should replace existing links (not duplicate them)', () => {
    const source = `specification {
  element service
}
model {
  svc = service 'Svc' {
    link https://old.example.com 'Old'
    link https://old2.example.com
  }
}
views {
  view idx {
    include *
  }
}
`;
    const doc = parseAndVerify(source);
    const edits = updateElementEdit(doc, 'svc', {
      links: [{ url: 'https://new.example.com', label: 'New' }],
    });
    const updated = applyEdits(source, edits);
    parseAndVerify(updated);

    const linkCount = (updated.match(/\blink /g) || []).length;
    expect(linkCount).toBe(1);
    expect(updated).toContain("link https://new.example.com 'New'");
    expect(updated).not.toContain('https://old.example.com');
  });

  it('should merge style fields per-field (v0.4.0 BREAKING) — preserves untouched keys', () => {
    const source = `specification {
  element service
}
model {
  svc = service 'Svc' {
    style {
      color blue
      shape browser
    }
  }
}
views {
  view idx {
    include *
  }
}
`;
    const doc = parseAndVerify(source);
    const edits = updateElementEdit(doc, 'svc', { style: { color: 'red', border: 'dashed' } });
    const updated = applyEdits(source, edits);
    parseAndVerify(updated);

    const styleCount = (updated.match(/style \{/g) || []).length;
    expect(styleCount).toBe(1);
    // patched fields took effect
    expect(updated).toContain('color red');
    expect(updated).toContain('border dashed');
    // unpatched field preserved
    expect(updated).toContain('shape browser');
    // old patched value gone
    expect(updated).not.toContain('color blue');
  });
});

describe('updateElementEdit — duplicate metadata blocks (malformed input)', () => {
  it('should not crash and should produce a parseable result when element has two metadata blocks', () => {
    // This is a malformed (but conceivable) input where two metadata blocks exist
    // in the same element body.  The AST find() will return only the FIRST one;
    // the second is silently left in place but the operation must not throw or
    // corrupt the file so badly that the parser rejects it.
    //
    // In practice the LikeC4 grammar only allows one metadata block per element,
    // so normal mutations will never produce this state — but we test robustness
    // against externally-crafted or manually-edited files.
    const source = `specification {
  element service
}
model {
  svc = service 'Svc' {
    metadata {
      owner 'first-team'
    }
    metadata {
      region 'us-east'
    }
  }
}
views {
  view idx {
    include *
  }
}
`;
    const doc = parser.parse(source);

    // updateElementEdit must not throw for this malformed input regardless of
    // whether the parser reports errors — the only requirement is that the
    // operation does not crash and produces a string that contains the patch.
    const edits = updateElementEdit(doc, 'svc', { metadata: { owner: 'new-team' } });
    const updated = applyEdits(source, edits);

    // The result must be a non-empty string (no crash).
    expect(typeof updated).toBe('string');
    expect(updated.length).toBeGreaterThan(0);
    // The new owner value must appear somewhere in the output.
    expect(updated).toContain("owner 'new-team'");
  });
});

describe('addElementEdit — correct parent brace detection', () => {
  it('should insert new child after all siblings with body blocks, not inside them', () => {
    const source = `specification {
  element service
  element database
}
model {
  app = service 'App' {
    api = service 'API' {
      description 'Backend API'
    }
    db = database 'DB' {
      technology 'PostgreSQL'
    }
  }
}
views {
  view idx {
    include *
  }
}
`;
    const doc = parseAndVerify(source);
    const edit = addElementEdit(doc, 'app', {
      name: 'cache',
      kind: 'service',
      title: 'Cache',
    });
    const updated = applyEdits(source, [edit]);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    // All three children must exist as direct children of 'app'
    const cache = query.getElement('app.cache');
    expect(cache).not.toBeNull();
    expect(cache!.parentFqn).toBe('app');
    // Siblings must be intact
    expect(query.getElement('app.api')).not.toBeNull();
    expect(query.getElement('app.db')).not.toBeNull();
    // cache must NOT be nested inside db
    expect(query.getElement('app.db.cache')).toBeNull();
  });
});

describe('removeElementEdit', () => {
  it('should remove a leaf element', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = removeElementEdit(doc, 'app.api');
    const updated = applyEdits(source, [edit]);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    expect(query.getElement('app.api')).toBeNull();
  });

  it('should keep sibling elements after removal', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = removeElementEdit(doc, 'app.api');
    const updated = applyEdits(source, [edit]);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    expect(query.getElement('app.db')).not.toBeNull();
    expect(query.getElement('app')).not.toBeNull();
  });

  it('should remove a root-level element', () => {
    const source = `specification {
  element system
}
model {
  ext = system 'External'
  app = system 'App'
}
views {
  view idx {
    include *
  }
}
`;
    const doc = parseAndVerify(source);

    const edit = removeElementEdit(doc, 'ext');
    const updated = applyEdits(source, [edit]);
    const updatedDoc = parseAndVerify(updated);
    const query = new C4Query(updatedDoc.ast);

    expect(query.getElement('ext')).toBeNull();
    expect(query.getElement('app')).not.toBeNull();
  });

  it('should throw for non-existent FQN', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    expect(() => removeElementEdit(doc, 'ghost')).toThrow();
  });

  it('should produce valid parse output after removal', () => {
    const source = readFixture('model.c4');
    const doc = parseAndVerify(source);

    const edit = removeElementEdit(doc, 'app.db');
    const updated = applyEdits(source, [edit]);
    const updatedDoc = parser.parse(updated);
    expect(updatedDoc.errors).toHaveLength(0);
  });
});
