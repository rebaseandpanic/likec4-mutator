import { expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/index.js';
import { runDeploymentWrite } from '../helpers/deployment-cli.js';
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
