import { sep } from 'node:path';
import { isLikeC4Builtin } from '@likec4/language-server/likec4lib';
import { AstUtils } from 'langium';
import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { loadFlatSources } from '../../src/validation/likec4-check.js';
import { initializeValidationServices } from '../../src/validation/project-workspace.js';

const literal = 'app/a\\a.c4';
const configs = { 'app/likec4.config.json': '{name:"app"}' };
const declaration = (name: string) => `likec4lib { icons { ${name} } }\n`;

function pair(first: string, name: string, second = literal) {
  return {
    [second]: declaration(name) + `model { second = service { icon ${name} } }\n`,
    [first]: declaration(name) + `specification { element service }\nmodel { first = service { icon ${name} } }\n`,
  };
}

function expectPair(app: LikeC4Mutator, first: string, name: string, second = literal) {
  expect(app.getLibraryIcon(name)).toMatchObject({ kind: 'custom', file: first, name });
  expect(app.listLibraryIcons({ kind: 'custom' })).toMatchObject([
    { file: first, name, address: { file: first } },
    { file: second, name, address: { file: second } },
  ]);
  const target = { kind: 'custom', file: first, name };
  expect(app.listLibraryIconUses()).toMatchObject([
    { file: first, name, target }, { file: second, name, target },
  ]);
}

it.skipIf(sep === '\\').each([
  { row: 'I01', first: 'app/a/z.c4', name: 'tech:order-dup' },
  { row: 'I02', first: 'app/a/a.c4', name: 'tech:order-pair' },
])('$row orders physical declarations and uses starting with $first', async ({ first, name }) => {
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: pair(first, name), configs });
  expectPair(workspace.bind('app'), first, name);
});

it.each([
  { first: 'app/a/z.c4', second: literal },
  // Both digit runs round to the same Number. Code units break the natural-order tie.
  { first: 'a9007199254740992.c4', second: 'a9007199254740993.c4' },
])('I03 orders flat icon bindings independently of insertion order for $first', ({ first, second }) => {
  const name = 'tech:order-dup';
  const files = pair(first, name, second);
  expectPair(LikeC4Mutator.fromFiles(files), first, name, second);
  expectPair(LikeC4Mutator.fromFiles(Object.fromEntries(Object.entries(files).reverse())), first, name, second);
});

it.each([
  { name: 'tech:flat-order', order: 'natural', entries: ['m2.c4', 'm10.c4'] },
  { name: 'tech:flat-order', order: 'reverse', entries: ['m10.c4', 'm2.c4'] },
  { name: 'tech:postgresql', order: 'natural', entries: ['m2.c4', 'm10.c4'] },
  { name: 'tech:postgresql', order: 'reverse', entries: ['m10.c4', 'm2.c4'] },
])('flat validation links $name to the read winner with $order input order', async ({ name, entries }) => {
  const sources: Record<string, string> = {
    'm2.c4': declaration(name) + `specification { element service }\nmodel { less = service { icon ${name} } }`,
    'm10.c4': declaration(name) + `model { greater = service { icon ${name} } }`,
  };
  const files = Object.fromEntries(entries.map(file => [file, sources[file]]));
  expectPair(LikeC4Mutator.fromFiles(files), 'm2.c4', name, 'm10.c4');

  const services = await initializeValidationServices();
  const names = await loadFlatSources(services, files);
  const links = services.shared.workspace.LangiumDocuments.userDocuments.flatMap(document =>
    document.references.filter(reference => reference.$refText === name).map(reference => {
      const target = reference.ref && AstUtils.getDocument(reference.ref);
      return {
        file: names.get(document.uri.toString()),
        target: target && (isLikeC4Builtin(target) ? 'builtin' : names.get(target.uri.toString())),
      };
    }),
  ).toArray();
  expect(links).toEqual([
    { file: 'm2.c4', target: 'm2.c4' },
    { file: 'm10.c4', target: 'm2.c4' },
  ]);
});

it('I04 preserves the walk order of interleaved model and deployment blocks', () => {
  const app = LikeC4Mutator.fromFiles({
    'm.c4': `model { a = service { icon tech:one } }
deployment { zone b { style { icon tech:two } } }
model { c = service { icon tech:three } }`,
    'd.c4': `deployment { zone x { style { icon tech:four } } }
model { y = service { icon tech:five } }
deployment { zone z { style { icon tech:six } } }`,
  });
  expect(app.listLibraryIconUses({ file: 'm.c4' }).map(use => use.name)).toEqual(['tech:one', 'tech:three', 'tech:two']);
  expect(app.listLibraryIconUses({ file: 'd.c4' }).map(use => use.name)).toEqual(['tech:four', 'tech:six', 'tech:five']);
});

it.skipIf(sep === '\\')('I05 protects only the first physical declaration from removal', async () => {
  const name = 'tech:order-dup';
  const first = 'app/a/z.c4';
  const files = {
    [literal]: declaration(name), [first]: declaration(name),
    'app/model.c4': 'model { a = service { icon tech:order-dup } }\n',
  };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const icon = app.getLibraryIcon(name);
  if (icon?.kind !== 'custom') throw new Error('Expected a custom declaration');
  const related = [{
    project: 'app', file: 'app/model.c4', construct: 'project-reference', line: 1, column: 28,
    range: { line: 0, column: 27, offset: 27, end: 41 },
  }];
  for (const [field, selector] of [['address', { address: icon.address }], ['name', { name, file: first }]] as const) {
    expect(() => app.removeLibraryIcon(selector)).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field, related }));
    expect(app.serialize()).toEqual(files);
  }
  expect(app.removeLibraryIcon({ name, file: literal })).toEqual({ changedFiles: [literal] });
  expect(app.listLibraryIconUses()).toMatchObject([{ name, target: { kind: 'custom', file: first } }]);
});
