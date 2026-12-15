import { expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Workspace, type ImportPatch, type LikeC4Mutator } from '../../src/index.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

const file = 'app/main.c4';
const config = Object.fromEntries(['app', 'p', 'q', 'r'].map(name => [name + '/likec4.config.json', JSON.stringify({ name })]));
const provider = 'specification { element service }\nmodel { a = service b = service c = service renamed = service spare = service }\n';
const providers = { 'p/model.c4': provider, 'q/model.c4': provider, 'r/model.c4': provider };
const projects = ['app', 'p', 'q', 'r'].map(name => ({ root: name, config: { name }, members: [name === 'app' ? file : name + '/model.c4'] }));

async function open(text: string) {
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: { ...providers, [file]: text }, configs: config })).bind('app');
}

function occurrence(app: LikeC4Mutator, name: string) {
  const item = app.listImports().flatMap(entry => entry.items).find(item => item.name === name);
  expect(item).toBeDefined();
  return item!.address;
}

async function exact(source: string, expected: string, name: string, patch: ImportPatch) {
  const app = await open(source);
  expect(app.updateImport({ address: occurrence(app, name) }, patch)).toEqual({ changedFiles: [file] });
  expect(app.serialize()).toEqual({ ...providers, [file]: expected });
  return app;
}

it.each([
  ["import b /* item */; from 'p';\n", "import renamed /* item */; from 'p';\n"],
  ["import { b /* item */; } from 'p';\n", "import { renamed /* item */; } from 'p';\n"],
  ["import {b}from'p'\n", "import {renamed}from'p'\n"],
  ["import a, b /* item */; from 'p';\n", "import a, renamed /* item */; from 'p';\n"],
  ["import { a, b /* item */; } from 'p';\n", "import { a, renamed /* item */; } from 'p';\n"],
])('row 12 changes only the name token, case %#', async (source, expected) => {
  for (const patch of [{ name: 'renamed' }, { project: 'p', name: 'renamed' }]) {
    const app = await exact(source, expected, 'b', patch);
    expect(app.listImports()[0]?.items.at(-1)).toMatchObject({ name: 'renamed', target: { fqn: '@p.renamed' } });
    await expectValidLikeC4(app.serialize(), { configuredProjects: projects });
  }
});

it.each([
  ['import b /* item */; from /* provider */ "p"; // tail\n', "import b /* item */; from /* provider */ 'q'; // tail\n",
    "import renamed /* item */; from /* provider */ 'q'; // tail\n"],
  ['import { b /* item */; } from /* provider */ "p"; // tail\n', "import { b /* item */; } from /* provider */ 'q'; // tail\n",
    "import { renamed /* item */; } from /* provider */ 'q'; // tail\n"],
])('row 13 replaces the singleton provider in place, case %#', async (source, providerOnly, both) => {
  await exact(source, providerOnly, 'b', { project: 'q' });
  await exact(source, providerOnly, 'b', { project: 'q', name: 'b' });
  await exact(source, both, 'b', { project: 'q', name: 'renamed' });
});

it.each([
  ['a', ' /* a */ /* next */ b /* b */, /* last */ c /* c */;'],
  ['b', 'a /* a */, /* next */  /* b */ /* last */ c /* c */;'],
  ['c', 'a /* a */, /* next */ b /* b */ /* last */  /* c */;'],
])('row 14 splits %s from a bare or braced list and leaves its comments', async (name, remaining) => {
  const list = 'a /* a */, /* next */ b /* b */, /* last */ c /* c */;';
  for (const brace of [false, true]) {
    const form = (value: string) => brace ? '{ ' + value + ' }' : value;
    const tail = " from 'p'; // keep original\n";
    const neighbor = "import spare from 'q'\n";
    await exact('import ' + form(list) + tail + neighbor,
      'import ' + form(remaining) + tail + 'import ' + form(name) + " from 'q'\n" + neighbor, name, { project: 'q' });
  }
});

it.each([
  ["import a, b from 'p'; // keep", "import a from 'p'; // keep\nimport b from 'q'"],
  ["import a, b from 'p'; import c from 'r'; // c\n", "import a from 'p';\nimport b from 'q'\nimport c from 'r'; // c\n"],
  ["import a, b from 'p'; import c from 'r'; // c", "import a from 'p';\nimport b from 'q'\nimport c from 'r'; // c"],
  ["import a, b from 'p'; /* c */ import c from 'r';\n", "import a from 'p';\nimport b from 'q'\n/* c */ import c from 'r';\n"],
  ["import a, b from 'p' /* long\ncomment */", "import a from 'p'\nimport b from 'q' /* long\ncomment */"],
  ["import a, b from 'p';", "import a from 'p';\nimport b from 'q'"],
  ["import a, b from 'p'\nimport c from 'r'\n", "import a from 'p'\nimport b from 'q'\nimport c from 'r'\n"],
  ["import a, b from 'p' /* keep */\nimport c from 'r'\n", "import a from 'p' /* keep */\nimport b from 'q'\nimport c from 'r'\n"],
])('row 15 splits before a construct or beside a tail comment, case %#', async (source, expected) => {
  for (const eol of ['\n', '\r\n']) {
    const ending = source.includes('\n') ? eol : '\n';
    await exact(source.replaceAll('\n', eol), expected.replaceAll('\n', ending), 'b', { project: 'q' });
  }
});

it.each([
  ['\n', '/* keep */', ' '], ['\r\n', '/* keep */', ' '],
  ['\n', '/* keep */  /* also keep */', '\t  '], ['\r\n', '/* keep */  /* also keep */', '\t  '],
])('row 16 leaves short comments ahead of a continuing tail, case %#', async (eol, short, gap) => {
  await exact("import a, b from 'p' " + short + gap + '/* long' + eol + 'comment */',
    "import a from 'p' " + short + eol + "import b from 'q'" + gap + '/* long' + eol + 'comment */', 'b', { project: 'q' });
});

const incompleteDeclarations = ["import { b from 'p'\n", "import b 'p'\n", 'import b from\n'];

it.each(incompleteDeclarations)('row 51 refuses incomplete declaration boundaries, case %#', async source => {
  const app = await open(source);
  const missingProvider = source === 'import b from\n';
  if (missingProvider) expect(app.listImports()).toEqual([]);
  const address = occurrence(missingProvider ? await open("import b from 'p'\n") : app, 'b');
  for (const patch of [{ project: 'q' }, { name: 'renamed' }]) {
    for (const [selector, field] of [
      [{ address }, 'address'], [{ project: 'p', name: 'b', file }, 'name'],
    ] as const) {
      expect(() => app.updateImport(selector, patch)).toThrow(expect.objectContaining({ name: InvalidWriteError.name, field }));
      expect(app.serialize()).toEqual({ ...providers, [file]: source });
    }
  }
});

it.each([
  ["import b, , c from 'p'\n", undefined],
  ["model { broken = }\nimport b from 'p'\n", 'INVALID_EDIT_SYNTAX'],
  ["import b from 'p']\n", 'INVALID_EDIT_SYNTAX'],
] as const)('row 51 distinguishes import recovery from diagnostics outside the declaration, case %#', async (source, code) => {
  const app = await open(source);
  const address = occurrence(app, 'b');
  for (const patch of [{ name: 'renamed' }, { project: 'q' }]) {
    let error: unknown;
    try { app.updateImport({ address }, patch); } catch (cause) { error = cause; }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect(error).toMatchObject({ field: 'address' });
    expect((error as InvalidWriteError).cause).toEqual(code === undefined ? undefined : expect.objectContaining({ code }));
    expect(app.serialize()).toEqual({ ...providers, [file]: source });
  }
});
