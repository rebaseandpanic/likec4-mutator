import { describe, expect, it } from 'vitest';
import { runDeploymentWrite as run } from '../helpers/deployment-cli.js';
import {
  expectPalettePlaceDetails, paletteDeclaration, paletteNameCases, paletteViewCascade, paletteViews, paletteViewsAfter,
} from '../helpers/likec4-model.js';

const command = 'remove-color';
const name = ['--name', 'brand'];
const remove = { op: 'removeColor', name: 'brand' };
const line = "  removeColor: removed the color 'brand'\n";
const summary = 'Applied 1 mutation(s) successfully\n';
const source = { 'a.c4': paletteDeclaration + 'views { view v { style * { color brand iconColor brand } } }\n' };
const replaced = { 'a.c4': 'specification { }\nviews { view v { style * { color red iconColor red } } }\n' };
const cleared = { 'a.c4': 'specification { }\nviews { view v { style * { } } }\n' };

async function refused(files: Record<string, string>, flags: string[], options: object, field: string,
  coordinates: string[], scope: string[] = [], places?: readonly object[]) {
  const cli = await run(files, { command, flags: [...name, ...flags], output: 'existing' }, scope);
  const batch = await run(files, { mutations: [{ ...remove, ...options }], output: 'existing' }, scope);
  expect(cli.stderr).toContain(`--${field}:`);
  expect(batch.stderr).toContain(`mutations[0].${field}:`);
  for (const r of [cli, batch]) {
    if (places) expectPalettePlaceDetails(r.stderr, places);
    expect([r.code, r.stdout, r.files, r.output]).toEqual([1, '', files, { 'sentinel.txt': 'keep' }]);
    for (const at of coordinates) expect(r.stderr).toContain(at);
  }
}

describe('remove-color and apply (row 72)', () => {
  it.each([
    [{ replacement: 42 }, 'replacement'],
    [{ cascade: 'true' }, 'cascade'],
  ] as const)('checks the second strategy before looking up the first color (%#)', async (options, field) => {
    const result = await run(source, { mutations: [{ ...remove, name: 'missing' }, { ...remove, ...options }] });
    expect(result.stderr).toContain('mutations[1].' + field);
    expect([result.code, result.stdout, result.files]).toEqual([1, '', source]);
  });

  it('reports only shared styles as viewsBlock when unnamed and named views coexist', async () => {
    const files = { 'a.c4': paletteDeclaration, 'v.c4': paletteViews };
    const cli = await run(files, { command, flags: [...name, '--cascade', '--json'] });
    const batch = await run(files, { mutations: [{ ...remove, cascade: true }] });
    for (const r of [cli, batch]) expect([r.code, r.files]).toEqual([0, { 'a.c4': 'specification { }\n', 'v.c4': paletteViewsAfter }]);
    expect(JSON.parse(cli.stdout).result.cascaded).toEqual(paletteViewCascade);
    expect(batch.stdout).toContain('v.c4:3:19 (color-reference), v.c4:4:46 (icon-color-reference), v.c4:5:36 (color-reference)');
  });

  it.each(['#12', 'rgb(1,256,3)'])('rejects an invalid declared literal %s with or without uses', async literal => {
    for (const files of [{ 'a.c4': paletteDeclaration }, source]) {
      await refused({ ...files, 'b.c4': `specification { color broken ${literal} }\n` },
        ['--replacement', 'broken'], { replacement: 'broken' }, 'replacement', []);
    }
  });

  it('accepts the converted leading-zero replacement without rewriting its literal', async () => {
    const extra = { 'b.c4': 'specification { color converted #00123 }\n' };
    const files = { ...source, ...extra };
    const after = { ...extra, 'a.c4': 'specification { }\nviews { view v { style * { color converted iconColor converted } } }\n' };
    const cli = await run(files, { command, flags: [...name, '--replacement', 'converted'] });
    const batch = await run(files, { mutations: [{ ...remove, replacement: 'converted' }] });
    for (const r of [cli, batch]) expect([r.code, r.files]).toEqual([0, after]);
  });

  it.each([
    { flags: ['--replacement', 'red'], options: { replacement: 'red' }, expected: replaced, output: line,
      result: { changedFiles: ['a.c4'] } },
    { flags: ['--cascade'], options: { cascade: true }, expected: cleared,
      output: line + '  removeColor: cascade removed a.c4:2:34 (color-reference), a.c4:2:50 (icon-color-reference)\n',
      result: { changedFiles: ['a.c4'], cascaded: [
        { file: 'a.c4', line: 2, column: 34, role: 'color-reference', view: 'v' },
        { file: 'a.c4', line: 2, column: 50, role: 'icon-color-reference', view: 'v' },
      ] } },
  ])('reports each strategy in text and JSON for $flags', async ({ flags, options, expected, output, result }) => {
    const cli = await run(source, { command, flags: [...name, ...flags] });
    const batch = await run(source, { mutations: [{ ...remove, ...options }] });
    expect([cli.code, cli.stdout, cli.files]).toEqual([0, output, expected]);
    expect([batch.code, batch.stdout, batch.files]).toEqual([0, output + summary, expected]);
    const json = await run(source, { command, flags: [...name, ...flags, '--json'] });
    expect([json.code, json.files]).toEqual([0, expected]);
    expect(JSON.parse(json.stdout)).toEqual({ operation: 'removeColor', result });
  });

  it('retains the old result, treats false as disabled and rejects both strategies together', async () => {
    const cli = await run({ 'a.c4': paletteDeclaration }, { command, flags: name });
    expect([cli.code, cli.stdout, cli.files]).toEqual([0, line, { 'a.c4': 'specification { }\n' }]);
    await refused(source, [], { cascade: false }, 'name', ['a.c4:2:34', 'a.c4:2:50']);
    const batch = await run(source, { mutations: [{ ...remove, replacement: 'red', cascade: false }] });
    expect([batch.code, batch.stdout, batch.files]).toEqual([0, line + summary, replaced]);
    await refused(source, ['--replacement', 'red', '--cascade'], { replacement: 'red', cascade: true }, 'replacement', []);
  });

  it.each([
    ['unknown', '', []], ['brand', '', []], ['constructor', 'specification { color constructor #abc }', []],
    ['twice', 'specification { color twice #123 }\nspecification { color twice #def }', ['c.c4:1:23', 'c.c4:2:23']],
  ] as const)('rejects replacement %s', async (replacement, extra, coordinates) => {
    await refused({ 'a.c4': paletteDeclaration, 'c.c4': extra }, ['--replacement', replacement], { replacement },
      'replacement', [...coordinates]);
  });

  it.each([...paletteNameCases, { label: 'syntax', files: { 'a.c4': paletteDeclaration, 'b.c4': 'model { § }' },
    places: [{ file: 'b.c4', line: 1, column: 9, construct: 'syntax-diagnostic' }] }])('reports $label on name', async entry => {
    const bound = 'configs' in entry;
    const input = { ...entry.files, ...(bound && entry.configs) };
    const places = entry.label === 'unrecovered'
      ? [...entry.places, { file: 'b.c4', line: 2, column: 8, construct: 'syntax-diagnostic' }] : entry.places;
    const scope = bound ? ['--project', 'app'] : [];
    await refused(input, ['--cascade'], { cascade: true }, 'name', [], scope, places);
    await refused(input, ['--replacement', 'red'], { replacement: 'red' }, 'name', [], scope, places);
  });
});
