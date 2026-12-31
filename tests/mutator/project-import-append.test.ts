import { expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace, type AddImportOptions } from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

const a = 'app/a.c4';
const other = 'app/other.c4';
const p = 'p/model.c4';
const keep = "import keep from 'p'";
const appended = "import keep, b from 'p'";
const model = "specification { element service }\nmodel { client = service 'Original' }\n";
const configs = { 'app/likec4.config.json': '{name:"app"}', 'p/likec4.config.json': '{name:"p",exclude:["**/excluded.c4"]}' };
const files = {
  [a]: keep + '\n' + model,
  [other]: '',
  [p]: 'specification { element service }\nmodel { keep = service { api = service } spare = service b = service { api = service } }\nviews { view overview { include * } }\n',
};

async function bind(sources: Record<string, string>, project = 'app', configuration = configs) {
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs: configuration })).bind(project);
}

function address(app: LikeC4Mutator, file = a, name = 'keep') {
  const item = app.listImports().find(declaration => declaration.file === file && declaration.items.some(item => item.name === name))
    ?.items.find(item => item.name === name);
  expect(item).toBeDefined();
  return item!.address;
}

async function native(sources: Record<string, string>) {
  return linkedCatalogueReferences(sources, {
    configuredProjects: [
      { root: 'app', config: { name: 'app' }, members: Object.keys(sources).filter(file => file.startsWith('app/')) },
      { root: 'p', config: { name: 'p' }, members: [p] },
    ],
    declarationLocations: true, viewDeclarationLocations: true, importLocations: true,
  });
}

function reject(app: LikeC4Mutator, input: AddImportOptions, field: string) {
  const source = app.serialize();
  expect(() => app.addImport(input)).toThrow(expect.objectContaining({ name: InvalidWriteError.name, field }));
  expect(app.serialize()).toEqual(source);
}

it.each([
  ['one bare name', keep, appended, ['keep', 'b'], 'keep', '\n'],
  ['several bare names by the first item', "import keep, spare from 'p'", "import keep, spare, b from 'p'", ['keep', 'spare', 'b'], 'keep', '\n'],
  ['several bare names by the last item', "import keep, spare from 'p'", "import keep, spare, b from 'p'", ['keep', 'spare', 'b'], 'spare', '\n'],
  ['a name list terminator after a comment', "import keep /* keep */; from 'p'", "import keep /* keep */, b; from 'p'", ['keep', 'b'], 'keep', '\n'],
  ['a provider terminator', "import keep from 'p';", "import keep, b from 'p';", ['keep', 'b'], 'keep', '\n'],
  ['both terminators in CRLF', "import keep /* list */; from 'p'; // provider", "import keep /* list */, b; from 'p'; // provider", ['keep', 'b'], 'keep', '\r\n'],
] as const)('row 1 appends to %s', async (_label, before, after, names, selected, newline) => {
  const source = { ...files, [a]: (before + '\n' + model).replaceAll('\n', newline) };
  const app = await bind(source);
  expect(app.addImport({ project: 'p', name: 'b', into: address(app, a, selected) })).toEqual({ changedFiles: [a] });
  const expected = { ...source, [a]: (after + '\n' + model).replaceAll('\n', newline) };
  expect(app.serialize()).toEqual(expected);
  expect(app.listImports()).toMatchObject([{ form: 'single', items: names.map(name => ({ name, target: { fqn: '@p.' + name } })) }]);
  await expectValidLikeC4(expected, { configuredProjects: [
    { root: 'app', config: { name: 'app' }, members: [a, other] }, { root: 'p', config: { name: 'p' }, members: [p] },
  ] });
  const linked = await native(expected);
  expect(linked.find(ref => ref.file === a && ref.role === 'global-or-import' && ref.text === 'b'))
    .toMatchObject({ target: { model: 'b' } });
});

it.each([
  ["import {\n  keep /* neighbor */; // list\n} from 'p'; // provider\n", "import {\n  keep /* neighbor */, b; // list\n} from 'p'; // provider\n"],
  ["import {\n  keep; // list\n} from 'p'\n", "import {\n  keep, b; // list\n} from 'p'\n"],
  ["import { keep, spare } from 'p';\n", "import { keep, spare, b } from 'p';\n"],
  ["import {\n  keep, spare\n}\nfrom 'p'\n", "import {\n  keep, spare,\n  b\n}\nfrom 'p'\n"],
  ["import {\n  keep\n  /* keep */ } from 'p'\n", "import {\n  keep,\n  /* keep */ b } from 'p'\n"],
  ["import spare from 'p'\nimport { keep } from 'p'\n", "import spare from 'p'\nimport { keep, b } from 'p'\n"],
  ["import { keep } from 'p'\nimport spare from 'p'\n", "import { keep, b } from 'p'\nimport spare from 'p'\n"],
])('row 2 preserves the braced layout and other declarations, case %#', async (before, after) => {
  const app = await bind({ ...files, [a]: before + model });
  expect(app.addImport({ project: 'p', name: 'b', into: address(app) })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual({ ...files, [a]: after + model });
});

it.each([
  { name: 'activates b.api despite the other imported root having api', body: 'model { client -> b.api }\n', text: 'b.api', before: null, target: 'b.api', destination: p },
  { name: 'keeps a local name shadowing the new root', body: 'model { b = service client -> b }\n', text: 'b', before: { model: 'b' }, target: 'b', destination: a },
])('row 3 $name', async ({ body, text, before, target, destination }) => {
  const source = { ...files, [a]: files[a] + body };
  const reference = async (sources: Record<string, string>) =>
    (await native(sources)).find(ref => ref.file === a && ref.role === 'relationship-endpoint' && ref.text === text);
  expect(await reference(source)).toMatchObject({ target: before });
  const app = await bind(source);
  app.addImport({ project: 'p', name: 'b', into: address(app) });
  const expected = { ...source, [a]: appended + '\n' + model + body };
  expect(app.serialize()).toEqual(expected);
  expect(await reference(expected)).toMatchObject({
    target: { model: target }, declaration: { file: destination },
    ...(destination === p ? { importSite: { file: a, offset: 'import keep, '.length } } : {}),
  });
});

it('row 3 leaves an unrelated dangling relationship unchanged', async () => {
  const body = model + 'model { client -> missing }\n';
  const original = { ...files, [a]: keep + '\n' + body };
  const expected = { ...files, [a]: appended + '\n' + body };
  for (const source of [original, expected]) {
    const refs = (await native(source)).filter(ref => ref.file === a && ref.role === 'relationship-endpoint' && ref.text === 'missing');
    expect(refs).toHaveLength(1);
    expect(refs[0]?.target).toBeNull();
  }
  const app = await bind(original);
  expect(app.addImport({ project: 'p', name: 'b', into: address(app) })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual(expected);
});

function checkReferenceRefusal(
  app: LikeC4Mutator, file: string, text: string,
  input: AddImportOptions = { project: 'p', name: 'b', into: address(app) }, field = 'into',
) {
  const source = app.serialize();
  const body = source[file]!;
  const offset = body.lastIndexOf(text);
  const line = body.slice(0, offset).split('\n').length;
  const column = offset - body.lastIndexOf('\n', offset - 1);
  expect(() => app.addImport(input)).toThrow(expect.objectContaining({
    name: InvalidWriteError.name, field,
    related: [expect.objectContaining({ project: 'app', file, line, column })],
  }));
  expect(app.serialize()).toEqual(source);
}

it('row 4a refuses to capture a local view reference', async () => {
  const body = 'model { api = service }\nviews { view page of b { include api } }\n';
  const source = { ...files, [a]: files[a] + body };
  const before = await native(source);
  const after = await native({ ...source, [a]: appended + '\n' + model + body });
  const predicate = (ref: typeof before[number]) => ref.file === a && ref.text === 'api' && ref.role === 'predicate-item';
  expect(before.find(predicate)).toMatchObject({ target: { model: 'api' }, declaration: { file: a } });
  expect(after.find(predicate)).toMatchObject({ target: { model: 'b.api' }, declaration: { file: p } });
  checkReferenceRefusal(await bind(source), a, 'api');
});

it.each([
  { placement: 'separate declaration', before: keep + '\n', after: keep + '\n', suffix: "import b from 'p'\n", line: 5 },
  { placement: 'braced list', before: "import {\n  keep\n} from 'p'\n", after: "import {\n  keep,\n  b\n} from 'p'\n", suffix: '', line: 7 },
])('refuses to capture a local view reference when adding to a $placement without into', async ({ before, after, suffix, line }) => {
  const body = model + 'model { api = service }\nviews { view page of b { include api } }\n';
  const source = { ...files, [a]: before + body };
  const staged = { ...source, [a]: after + body + suffix };
  const predicate = async (sources: Record<string, string>) =>
    (await native(sources)).find(ref => ref.file === a && ref.role === 'predicate-item' && ref.text === 'api');
  expect(await predicate(source)).toMatchObject({ target: { model: 'api' }, declaration: { file: a } });
  expect(await predicate(staged)).toMatchObject({ target: { model: 'b.api' }, declaration: { file: p } });

  const app = await bind(source);
  const originalAddress = address(app);
  expect(() => app.addImport({ project: 'p', name: 'b' })).toThrow(expect.objectContaining({
    name: InvalidWriteError.name, field: 'name',
    related: [expect.objectContaining({ project: 'app', file: a, line, column: 34 })],
  }));
  expect(app.serialize()).toEqual(source);
  expect(address(app)).toEqual(originalAddress);
});

it('activates a view scope without into when its predicate was unresolved', async () => {
  const source = { ...files, [a]: files[a] + 'views { view page of b { include api } }\n' };
  const predicate = async (sources: Record<string, string>) =>
    (await native(sources)).find(ref => ref.file === a && ref.role === 'predicate-item' && ref.text === 'api');
  expect(await predicate(source)).toMatchObject({ target: null });

  const app = await bind(source);
  expect(app.addImport({ project: 'p', name: 'b' })).toEqual({ changedFiles: [a] });
  const written = app.serialize();
  expect(written).toEqual({ ...source, [a]: source[a] + "import b from 'p'\n" });
  expect(await predicate(written)).toMatchObject({ target: { model: 'b.api' }, declaration: { file: p } });
});

it('resolves a qualified relationship endpoint through the new import without into', async () => {
  const source = { ...files, [a]: files[a] + 'model { client -> b.api }\n' };
  const endpoint = async (sources: Record<string, string>) =>
    (await native(sources)).find(ref => ref.file === a && ref.role === 'relationship-endpoint' && ref.text === 'b.api');
  expect(await endpoint(source)).toMatchObject({ target: null });

  const app = await bind(source);
  expect(app.addImport({ project: 'p', name: 'b' })).toEqual({ changedFiles: [a] });
  const written = app.serialize();
  expect(written).toEqual({ ...source, [a]: source[a] + "import b from 'p'\n" });
  expect(await endpoint(written)).toMatchObject({
    target: { model: 'b.api' }, declaration: { file: p },
    importSite: { file: a, offset: source[a].length + 'import '.length },
  });
});

it('keeps a relationship extension bound to the nested element in its own model block after adding an import', async () => {
  const source = { ...files, [a]: files[a] + [
    "model { first = service { b = service } client -> b 'Request' extend client -> b 'Local receiver' {} }",
    'model { second = service { b = service } }',
    '',
  ].join('\n') };
  const written = { ...source, [a]: source[a] + "import b from 'p'\n" };
  const endpoint = async (sources: Record<string, string>) =>
    (await native(sources)).find(ref => ref.file === a && ref.role === 'extend-relationship-endpoint' && ref.text === 'b');
  const local = { target: { model: 'first.b' }, declaration: { file: a, offset: source[a].indexOf('b = service') } };
  expect(await endpoint(source)).toMatchObject(local);

  const app = await bind(source);
  expect(app.addImport({ project: 'p', name: 'b' })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual(written);
  expect(await endpoint(written)).toMatchObject(local);
  expect(app.removeImport({ project: 'p', name: 'b', file: a })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual(source);
});

it('refuses to redirect a predicate inherited from the last duplicate view without into', async () => {
  const source = { ...files, [a]: files[a] + [
    'model { api = service }',
    'views {',
    '  view base { include * }',
    '  view base of client { include * }',
    '  view base of b { include * }',
    '  dynamic view base { client -> api }',
    '  view page extends base { include api }',
    '  view page { include * }',
    '}',
    '',
  ].join('\n') };
  const staged = { ...source, [a]: source[a] + "import b from 'p'\n" };
  const before = await native(source);
  const after = await native(staged);
  const base = (ref: typeof before[number]) => ref.file === a && ref.role === 'view-extends' && ref.text === 'base';
  const predicate = (ref: typeof before[number]) => ref.file === a && ref.role === 'predicate-item' && ref.text === 'api';
  const originalBase = { declaration: { file: a, offset: source[a].indexOf('view base of b') } };
  expect(before.find(base)).toMatchObject(originalBase);
  expect(after.find(base)).toMatchObject(originalBase);
  expect(before.find(predicate)).toMatchObject({ target: { model: 'api' }, declaration: { file: a } });
  expect(after.find(predicate)).toMatchObject({ target: { model: 'b.api' }, declaration: { file: p } });
  checkReferenceRefusal(await bind(source), a, 'api', { project: 'p', name: 'b' }, 'name');
});

it('activates a predicate outside the scope of duplicate children without into', async () => {
  const source = { ...files, [a]: files[a] + 'model { local = service { api = service api = service } }\n' +
    'views { view page of b { include api } }\n' };
  const predicate = async (sources: Record<string, string>) =>
    (await native(sources)).find(ref => ref.file === a && ref.role === 'predicate-item' && ref.text === 'api');
  const staged = { ...source, [a]: source[a] + "import b from 'p'\n" };
  expect(await predicate(source)).toMatchObject({ target: null });
  expect(await predicate(staged)).toMatchObject({ target: { model: 'b.api' }, declaration: { file: p } });

  const app = await bind(source);
  expect(app.addImport({ project: 'p', name: 'b' })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual(staged);
});

it.each([
  { mode: 'with into', prefix: appended + '\n', suffix: '', field: 'into' },
  { mode: 'without into', prefix: keep + '\n', suffix: "import b from 'p'\n", field: 'name' },
])('row 4b keeps the import occurrence through an inherited view scope $mode', async ({ prefix, suffix, field }) => {
  const body = 'views { view base of b { include * } }\n';
  const source = {
    ...files, [a]: files[a] + body, [other]: "import b from 'p'\nviews { view page extends base { include b.api } }\n",
  };
  const before = await native(source);
  const staged = { ...source, [a]: prefix + model + body + suffix };
  const after = await native(staged);
  const predicate = (ref: typeof before[number]) => ref.file === other && ref.text === 'b.api' && ref.role === 'predicate-item';
  expect(before.find(predicate)).toMatchObject({ target: { model: 'b.api' }, importSite: { file: other, offset: 'import '.length } });
  expect(after.find(predicate)).toMatchObject({ target: { model: 'b.api' }, declaration: before.find(predicate)!.declaration });
  expect(after.find(ref => ref.file === other && ref.text === 'base' && ref.role === 'view-extends')).toMatchObject({
    declaration: { file: a, offset: staged[a].indexOf('view base') },
  });
  expect(after.find(ref => ref.file === a && ref.role === 'view-of')).toMatchObject({
    text: 'b', importSite: { file: a, offset: staged[a].lastIndexOf("b from 'p'") },
  });
  const app = await bind(source);
  const input = { project: 'p', name: 'b', ...(field === 'into' && { into: address(app) }) };
  checkReferenceRefusal(app, other, 'b.api', input, field);
});

it('keeps the predicate on its own import when a later duplicate view supplies its scope without into', async () => {
  const source = {
    ...files,
    [a]: files[a] + 'views { view base of b { include * } view base { include * } }\n',
    [other]: "import b from 'p'\nviews { view page extends base { include b.api } }\n",
  };
  const staged = { ...source, [a]: source[a] + "import b from 'p'\n" };
  const before = await native(source);
  const after = await native(staged);
  const base = (ref: typeof before[number]) => ref.file === other && ref.role === 'view-extends' && ref.text === 'base';
  const predicate = (ref: typeof before[number]) => ref.file === other && ref.role === 'predicate-item' && ref.text === 'b.api';
  const of = (ref: typeof before[number]) => ref.file === a && ref.role === 'view-of' && ref.text === 'b';
  for (const refs of [before, after]) {
    expect(refs.find(base)).toMatchObject({ declaration: { file: a, offset: source[a].indexOf('view base {') } });
    expect(refs.find(predicate)).toMatchObject({
      target: { model: 'b.api' }, declaration: { file: p }, importSite: { file: other, offset: 'import '.length },
    });
  }
  expect(before.find(of)).toMatchObject({ target: null });
  expect(after.find(of)).toMatchObject({
    target: { model: 'b' }, importSite: { file: a, offset: source[a].length + 'import '.length },
  });

  const app = await bind(source);
  expect(app.addImport({ project: 'p', name: 'b' })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual(staged);
});

it.each([
  ['5a capture', 'api', { model: 'b.api' }],
  ['5b loss', 'api.leaf', null],
] as const)('row %s of a reference to a duplicated local root is refused', async (_case, text, expected) => {
  const body = 'views { view page of b { include ' + text + ' } }\n';
  const source = {
    ...files, [a]: files[a] + body, [other]: 'model { api = service }\n',
    'app/z.c4': 'model { api = service { leaf = service } }\n',
  };
  const before = await native(source);
  const after = await native({ ...source, [a]: appended + '\n' + model + body });
  const predicate = (ref: typeof before[number]) => ref.file === a && ref.role === 'predicate-item';
  expect(before.find(predicate)).toMatchObject({ text, target: { model: text }, declaration: { file: 'app/z.c4' } });
  expect(after.find(predicate)).toMatchObject({ text, target: expected });
  checkReferenceRefusal(await bind(source), a, text);
});

it.each([
  { change: 'loss', text: 'api.leaf', root: 'api = service { leaf = service }', target: null },
  { change: 'capture', text: 'api', root: 'api = service', target: { model: 'b.api' } },
])('refuses $change of a native binding to a duplicated local root without into', async ({ text, root, target }) => {
  const selected = 'app/z.c4';
  const source = {
    ...files, [a]: `${keep}\nspecification { element service }\nviews { view page of b { include ${text} } }\n`,
    [other]: 'model { api = service }\n', [selected]: `model { ${root} }\n`,
  };
  const predicate = async (sources: Record<string, string>) =>
    (await native(sources)).find(ref => ref.file === a && ref.role === 'predicate-item' && ref.text === text);
  expect(await predicate(source)).toMatchObject({ target: { model: text }, declaration: { file: selected } });
  expect(await predicate({ ...source, [a]: source[a] + "import b from 'p'\n" })).toMatchObject({ target });
  checkReferenceRefusal(await bind(source), a, text, { project: 'p', name: 'b', file: a }, 'name');
});

it('row 6 refuses selector conflicts on their first field without writing', async () => {
  const source = { ...files, [other]: keep + '\n', [a]: files[a] + 'likec4lib { icons { tech:sample } }\n' };
  const app = await bind(source);
  const into = address(app);
  const input = { into, project: 'p', name: 'b' };
  const icon = app.listLibraryIcons().find(candidate => candidate.name === 'tech:sample')!;
  expect(icon.address).toBeDefined();
  const invalid: ReadonlyArray<readonly [object, string]> = [
    [{ file: other }, 'file'], [{ form: 'single' }, 'form'], [{ file: other, form: 'list' }, 'file'],
    [{ file: 1 }, 'file'],
    [{ project: 'app' }, 'project'], [{ into: { ...into, project: 'p' } }, 'into'],
    [{ into: icon.address }, 'into.kind'], [{ into: { ...into, extra: true } }, 'into.extra'],
    [{ project: 1, into: [] }, 'project'], [{ name: 1, into: [] }, 'name'], [{ into: null }, 'into'],
    [{ name: 'keep' }, 'name'],
  ];
  for (const [patch, field] of invalid) reject(app, { ...input, ...patch }, field);
  reject(app, Object.assign([], input), 'into');
  app.updateElement('client', { title: 'Changed' });
  reject(app, input, 'into');
  const flat = LikeC4Mutator.fromFiles({ [a]: files[a] });
  reject(flat, { ...input, into: address(flat) }, 'into');

  const multiple = await bind({ ...files, [a]: "import keep, spare from 'p'\n" + model, 'q/model.c4': files[p] }, 'app', {
    ...configs, 'q/likec4.config.json': '{name:"q"}',
  });
  const multipleInto = address(multiple);
  reject(multiple, { project: 'q', name: 'b', into: multipleInto }, 'project');
  for (const name of ['keep', 'spare']) reject(multiple, { project: 'p', name, into: multipleInto }, 'name');

  const shared = 'shared/read.c4';
  const sharedApp = await bind({ ...files, [shared]: keep }, 'app', {
    ...configs, 'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}',
  });
  reject(sharedApp, { ...input, into: address(sharedApp, shared) }, 'into');
});

it.each(["import { keep from 'p'\n", "import keep 'p'\n", keep + '\nmodel { broken = }\n'])(
  'row 7 refuses a recovered declaration or invalid edited file, case %#', async source => {
    const app = await bind({ ...files, [a]: source });
    reject(app, { project: 'p', name: 'b', into: address(app) }, 'into');
  },
);

it.each([
  ["import keep, , spare from 'p'\n", undefined],
  ["model { broken = }\nimport keep from 'p'\n", 'INVALID_EDIT_SYNTAX'],
  ["import keep from 'p']\n", 'INVALID_EDIT_SYNTAX'],
] as const)('row 7 distinguishes a recovered import from diagnostics outside its declaration, case %#', async (source, code) => {
  const app = await bind({ ...files, [a]: source });
  const into = address(app);
  let error: unknown;
  try { app.addImport({ project: 'p', name: 'b', into }); } catch (cause) { error = cause; }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({ field: 'into' });
  expect((error as InvalidWriteError).cause).toEqual(code === undefined ? undefined : expect.objectContaining({ code }));
  expect(app.serialize()).toEqual({ ...files, [a]: source });
});

it('row 8 checks membership, then syntax, then reference bindings', async () => {
  const source = { ...files, [a]: files[a] + 'model { api = service }\nviews { view page of b { include api } }\nmodel { broken = }\n' };
  const app = await bind(source);
  const into = address(app);
  reject(app, { project: 'p', name: 'keep', into }, 'name');
  let error: unknown;
  try { app.addImport({ project: 'p', name: 'b', into }); } catch (cause) { error = cause; }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({ field: 'into', cause: { code: 'INVALID_EDIT_SYNTAX' } });
  expect((error as InvalidWriteError).related).toBeUndefined();
  expect(app.serialize()).toEqual(source);
});

it('row 9 checks issuer revisions and accepts a restored content address', async () => {
  const app = await bind({ ...files, [other]: 'model { other = service }\n' });
  const into = address(app);
  app.updateElement('other', { title: 'Changed' });
  expect(app.addImport({ project: 'p', name: 'b', into })).toEqual({ changedFiles: [a] });

  const restored = await bind(files);
  const old = address(restored);
  restored.updateElement('client', { title: 'Changed' });
  restored.updateElement('client', { title: 'Original' });
  expect(restored.serialize()).toEqual(files);
  reject(restored, { project: 'p', name: 'b', into: old }, 'into');
  const { revision: _revision, ...contentAddress } = old;
  expect(restored.addImport({ project: 'p', name: 'b', into: contentAddress })).toEqual({ changedFiles: [a] });
});

it.each([
  ['missing', 'b', 'project'], ['app', 'b', 'project'], ['p', 'two words', 'name'],
  ['p', 'missing', 'name'], ['p', 'api', 'name'], ['p', 'duplicate', 'name'],
  ['p', 'overview', 'name'], ['p', 'hidden', 'name'],
] as const)('row 48 checks membership of %s.%s', async (project, name, field) => {
  const source = {
    ...files, [a]: "import keep from '" + project + "'\n" + model,
    'p/one.c4': 'model { duplicate = service }\n', 'p/two.c4': 'model { duplicate = service }\n',
    'p/excluded.c4': 'model { hidden = service }\n',
  };
  const app = await bind(source);
  reject(app, { project, name, into: address(app) }, field);
});

it('row 48 refuses a reserved name even when it is a recovered provider root', async () => {
  const app = await bind({
    ...files, [other]: "import this from 'p'\n", [p]: files[p] + 'model { this = service }\n',
  });
  expect(app.listImports().find(entry => entry.file === other)?.items[0]?.target?.fqn).toBe('@p.this');
  reject(app, { project: 'p', name: 'this', into: address(app) }, 'name');
});
