import { describe, expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import {
  expectPaletteViewContexts, linkedColorReferences, paletteDeclaration, paletteNameCases, paletteNewNameCases, paletteSources,
} from '../helpers/likec4-model.js';

function refused(m: LikeC4Mutator, newName: string, field: string, places: readonly { file: string; line: number; column: number }[]) {
  const before = m.serialize();
  let error: unknown;
  try { m.renameColor('brand', newName); } catch (caught) { error = caught; }
  expect(error).toBeInstanceOf(InvalidWriteError);
  const failure = error as InvalidWriteError;
  expect(failure.field).toBe(field);
  expect(failure.related).toEqual(places.length ? places : undefined);
  for (const { file, line, column } of places) expect(failure.detail).toContain(`${file}:${line}:${column}`);
  expect(m.serialize()).toEqual(before);
  return failure.detail;
}

describe('renameColor (row 62)', () => {
  it('keeps each typed site bound and the theme token unchanged', async () => {
    const files = paletteSources('dashed', '  color dashed #a1b2c3\n');
    const expected = paletteSources('signal', '  color signal #a1b2c3\n');
    const prior = await linkedColorReferences(files);
    const offset = files['s.c4'].indexOf('dashed #');
    const target = { file: 's.c4', offset, end: offset + 6 };
    const custom = prior.filter(r => r.text === 'dashed');
    expect(custom).toHaveLength(35);
    expect(prior).toHaveLength(36);
    for (const ref of custom) expect(ref.customColor).toEqual(target);
    expect(prior).toContainEqual({ file: 'm.c4', offset: files['m.c4'].indexOf('blue'), text: 'blue', themeColor: 'blue' });
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.renameColor('dashed', 'signal').changedFiles).toEqual(Object.keys(files));
    expect(m.serialize()).toEqual(expected);
    expect(await linkedColorReferences(m.serialize())).toEqual(prior.map(ref =>
      ref.text === 'dashed' ? { ...ref, text: 'signal', customColor: target } : ref));
  });

  it.each(['model', 'element'])('preserves %s as a keyword and ignores longer imports', async name => {
    const example = (token: string) => ({
      'a.c4': `specification { element service color ${token} #abc tag hot { color ${token} } }\nmodel { a = service }\n`,
      'b.c4': `import ${name}Long, freshLong from 'p'\n`,
    });
    const m = LikeC4Mutator.fromFiles(example(name));
    expect(m.renameColor(name, 'fresh').changedFiles).toEqual(['a.c4']);
    expect(m.serialize()).toEqual(example('fresh'));
    expect(await linkedColorReferences(m.serialize())).toEqual([expect.objectContaining({
      text: 'fresh', customColor: expect.objectContaining({ file: 'a.c4' }),
    })]);
  });
});

it.each(paletteNameCases)('refuses $label on name (row 63)', async entry => {
  const m = 'configs' in entry
    ? (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: entry.files, configs: entry.configs })).bind('app')
    : LikeC4Mutator.fromFiles(entry.files);
  const detail = refused(m, 'fresh', 'name', entry.places);
  if (entry.label === 'mixed views') expectPaletteViewContexts(detail);
});

it.each(paletteNewNameCases)('refuses $newName on newName (row 64)', ({ newName, extra, places }) => {
  const files = { 'a.c4': paletteDeclaration, 'b.c4': extra };
  refused(LikeC4Mutator.fromFiles(files), newName, 'newName', places);
});

it('rejects a staged parse failure on newName while tolerating unrelated syntax (row 64)', () => {
  const bad = 'model { § }\n';
  refused(LikeC4Mutator.fromFiles({ 'a.c4': paletteDeclaration + bad }), 'fresh', 'newName', []);
  const m = LikeC4Mutator.fromFiles({ 'a.c4': paletteDeclaration, 'b.c4': bad });
  expect(m.renameColor('brand', 'fresh').changedFiles).toEqual(['a.c4']);
  expect(m.serialize()).toEqual({ 'a.c4': 'specification { color fresh #abc }\n', 'b.c4': bad });
});
