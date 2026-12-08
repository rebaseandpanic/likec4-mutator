import { expect, it } from 'vitest';
import { C4Parser, C4Query, LikeC4Mutator, WorkspaceIndex } from '../../src/index.js';
import { expectDeploymentDecodeError, runDeploymentWrite } from '../helpers/deployment-cli.js';
import { linkedCatalogueReferences } from '../helpers/likec4-model.js';

const file = 'model.c4';
const selector = { source: 'a', target: 'b' };
const flags = ['--source', 'a', '--target', 'b'];
const views = `views {
  view mixed { include * }
  dynamic view mixed { a -> b }
  dynamic view duplicate { a -> b }
  dynamic view duplicate { b -> a }
  dynamic view later { a -> b }
  view ordinary { include * }
}\n`;
const relation = (props?: string, definitions = views) => ({
  [file]: `specification { element sys }\nmodel {\n  a = sys\n  b = sys\n  a -> b 'reads'${props === undefined ? '' : ` {\n${props}\n  }`}\n}\n`,
  'views.c4': definitions,
  'extension.c4': "model { extend a -> b 'reads' { metadata { owner 'ext' } } }\n",
});

it('N01 resolves navigation across the documents of the public C4Query workspace', () => {
  const parser = new C4Parser();
  const model = parser.parse(`
    specification { element sys }
    model {
      a = sys
      b = sys
      a -> b 'Only external' { navigateTo external }
      a -> b 'Duplicate only' { navigateTo duplicate }
      a -> b 'Fallback' { navigateTo duplicate navigateTo later }
      a -> b 'Local' { navigateTo local }
    }
    views { dynamic view local { a -> b } }
  `).ast;
  const first = parser.parse('views { dynamic view external { a -> b } dynamic view duplicate { a -> b } }').ast;
  const second = parser.parse('views { dynamic view duplicate { b -> a } dynamic view later { a -> b } }').ast;
  const workspace = new WorkspaceIndex([
    { file: 'model.c4', ast: model },
    { file: 'views/one.c4', ast: first },
    { file: 'views\\one.c4', ast: second },
  ], undefined, file => file);
  expect(new C4Query(model, workspace).getRelationships().map(r => [r.title, r.navigateTo])).toEqual([
    ['Only external', { text: 'external', target: 'external' }],
    ['Duplicate only', { text: 'duplicate', target: null }],
    ['Fallback', { text: 'later', target: 'later' }],
    ['Local', { text: 'local', target: 'local' }],
  ]);
  expect(new C4Query(model).getRelationships().map(r => r.navigateTo)).toEqual([
    { text: 'external', target: null }, { text: 'duplicate', target: null },
    { text: 'duplicate', target: null }, { text: 'local', target: 'local' },
  ]);
});

it.each([
  { props: '    navigateTo missing\n    navigateTo duplicate\n    navigateTo mixed\n    navigateTo later', expected: { text: 'mixed', target: 'mixed' } },
  { props: '    navigateTo missing\n    navigateTo duplicate', expected: { text: 'missing', target: null } },
  { props: undefined, expected: undefined },
])('N01 reads the first uniquely resolved dynamic navigation ($expected)', async ({ props, expected }) => {
  const files = relation(props);
  const read = LikeC4Mutator.fromFiles(files).getRelationships();
  expect(read).toHaveLength(1);
  expect(read[0]?.navigateTo).toEqual(expected);
  expect(Object.hasOwn(read[0]!, 'navigateTo')).toBe(expected !== undefined);
  const query = await runDeploymentWrite(files, { command: 'get-relationships', flags: ['--json'] });
  expect(query.code, query.stderr).toBe(0);
  const json = JSON.parse(query.stdout);
  expect(json[0].navigateTo).toEqual(expected);
  expect(Object.hasOwn(json[0], 'navigateTo')).toBe(expected !== undefined);
  if (expected?.target === 'mixed') {
    const refs = await linkedCatalogueReferences(files, { declarationLocations: true });
    expect(refs.find(ref => ref.file === file && ref.text === 'later')?.target).toEqual({ view: 'later' });
  }
});

const validViews = 'views { dynamic view old { a -> b } dynamic view older { b -> a } dynamic view later { a -> b } }\n';
const repeated = relation("    navigateTo old // first\n    technology 'SQL'\n    navigateTo /* second */ older", validViews);

it('N01 reads the later view after an incomplete navigation property', () => {
  const files = relation("    navigateTo\n    technology 'SQL'\n    navigateTo later", validViews);
  const parsed = new C4Parser().parse(files[file]);
  expect(parsed.errors.length).toBeGreaterThan(0);
  const view = new C4Parser().parse(validViews);
  const index = new WorkspaceIndex([{ file, ast: parsed.ast }, { file: 'views.c4', ast: view.ast }]);
  expect(new C4Query(parsed.ast, index).getRelationships()).toMatchObject([
    { sourceFqn: 'a', targetFqn: 'b', technology: 'SQL', navigateTo: { text: 'later', target: 'later' } },
  ]);
});

it('N02 leaves identical navigation bytes and rejects a numeric view before applying', () => {
  const original = relation("    navigateTo /* keep */ later\n    technology 'SQL'", validViews);
  const files = { ...original, [file]: original[file] + 'views {\n' };
  expect(new C4Parser().parse(files[file]).errors.length).toBeGreaterThan(0);
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.updateRelationship(selector, { navigateTo: 'later' })).toEqual({ changedFiles: [] });
  expect(m.serialize()).toEqual(files);
  expectDeploymentDecodeError({ op: 'updateRelationship', ...selector, navigateTo: 1 }, 'navigateTo');
  expect(m.getRelationships()).toMatchObject([{ technology: 'SQL', navigateTo: { text: 'later', target: 'later' } }]);
});

it.each(['later', null])('N02 writes navigation %s through SDK, standalone and apply', async value => {
  const sdk = LikeC4Mutator.fromFiles(repeated);
  expect(sdk.updateRelationship(selector, { navigateTo: value })).toEqual({ changedFiles: [file] });
  const cli = await runDeploymentWrite(repeated, { command: 'update-relationship', flags: [
    ...flags, ...(value === null ? ['--unset-navigate-to'] : ['--navigate-to', value]),
  ] });
  const batch = await runDeploymentWrite(repeated, { mutations: [{ op: 'updateRelationship', ...selector, navigateTo: value }] });
  for (const result of [cli, batch]) {
    expect(result.code, result.stderr).toBe(0);
    expect(result.files).toEqual(sdk.serialize());
  }
  const files = sdk.serialize();
  expect(files[file]).toContain('// first');
  expect(files[file]).toContain('/* second */');
  expect(files[file]).toContain("technology 'SQL'");
  expect(files['extension.c4']).toBe(repeated['extension.c4']);
  expect(sdk.getRelationships()[0]?.metadata?.owner).toBe('ext');
  expect([...files[file]!.matchAll(/\bnavigateTo\s+(\w+)/g)].map(match => match[1])).toEqual(value === null ? [] : [value]);
  expect(sdk.getRelationships()[0]?.navigateTo).toEqual(value === null ? undefined : { text: value, target: value });
  expect(sdk.updateRelationship(selector, { navigateTo: value })).toEqual({ changedFiles: [] });
});

it('N02 protects and cascades a target without reviving an earlier navigation', () => {
  const authored = LikeC4Mutator.fromFiles(repeated);
  expect(() => authored.removeView('old')).toThrow();
  authored.removeView('old', { cascade: true });
  expect(authored.getRelationships()[0]?.navigateTo).toEqual({ text: 'older', target: 'older' });

  const replaced = LikeC4Mutator.fromFiles(repeated);
  replaced.updateRelationship(selector, { navigateTo: 'later' });
  const updated = replaced.serialize();
  expect(() => replaced.removeView('later')).toThrow();
  expect(replaced.serialize()).toEqual(updated);
  replaced.removeView('later', { cascade: true });
  expect(replaced.getRelationships()).toHaveLength(1);
  expect(replaced.getRelationships()[0]?.navigateTo).toBeUndefined();
  expect(replaced.serialize()[file]).not.toContain('navigateTo');
});

it.each(['missing', 'ordinary', 'duplicate', 'mixed'])('N03 refuses setting %s on navigateTo in every write route', async value => {
  const files = relation('    navigateTo mixed');
  const sdk = LikeC4Mutator.fromFiles(files);
  expect(sdk.getRelationships()[0]?.navigateTo).toEqual({ text: 'mixed', target: 'mixed' });
  expect(() => sdk.updateRelationship(selector, { navigateTo: value })).toThrow(expect.objectContaining({ field: 'navigateTo' }));
  expect(sdk.serialize()).toEqual(files);
  const cli = await runDeploymentWrite(files, { command: 'update-relationship', flags: [...flags, '--navigate-to', value], output: 'existing' });
  const batch = await runDeploymentWrite(files, { mutations: [{ op: 'updateRelationship', ...selector, navigateTo: value }], output: 'existing' });
  expect(cli.stderr).toContain('--navigate-to:');
  expect(batch.stderr).toContain('mutations[0].navigateTo:');
  for (const output of [cli, batch]) {
    expect([output.code, output.stdout]).toEqual([1, '']);
    expect(output.files).toEqual(files);
    expect(output.output).toEqual({ 'sentinel.txt': 'keep' });
  }
});
