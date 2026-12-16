import { describe, expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace, type RemoveColorOptions } from '../../src/index.js';
import {
  buildLikeC4Model, linkedColorReferences, paletteDeclaration, paletteNameCases, paletteSources,
  expectPalettePlaceDetails, paletteViewCascade, paletteViews, paletteViewsAfter,
} from '../helpers/likec4-model.js';

const source = paletteSources('dashed', '  color dashed #a1b2c3\n');
const used = { 'a.c4': paletteDeclaration, 'b.c4': 'specification { tag hot { color brand } }\n' };
const unused = { 'a.c4': paletteDeclaration };
const use = { file: 'b.c4', line: 1, column: 33, construct: 'color-reference' };

function refused(m: LikeC4Mutator, options: RemoveColorOptions | undefined, field: string,
  places: readonly { file: string; line: number; column: number }[]) {
  const before = m.serialize();
  let error: unknown;
  try { m.removeColor('brand', options); } catch (caught) { error = caught; }
  expect(error).toBeInstanceOf(InvalidWriteError);
  const failure = error as InvalidWriteError;
  expect(failure.field).toBe(field);
  expect(failure.related).toEqual(places.length ? places : undefined);
  if (options?.cascade === true || options?.replacement !== undefined) expectPalettePlaceDetails(failure.detail, places);
  else for (const { file, line, column } of places) expect(failure.detail).toContain(`${file}:${line}:${column}`);
  expect(m.serialize()).toEqual(before);
}

describe('color replacement (row 67)', () => {
  it.each(['accent', 'indigo'])('rewrites all typed positions to %s', async replacement => {
    const before = await linkedColorReferences(source);
    expect(before.filter(ref => ref.text === 'dashed')).toHaveLength(35);
    const m = LikeC4Mutator.fromFiles(source);
    const result = m.removeColor('dashed', { replacement });
    expect(result).toEqual({ changedFiles: Object.keys(source) });
    expect(m.serialize()).toEqual(paletteSources(replacement, ''));
    const offset = source['s.c4'].indexOf('accent');
    const binding = replacement === 'accent' ? { customColor: { file: 's.c4', offset, end: offset + 6 } } : { themeColor: 'indigo' };
    expect(await linkedColorReferences(m.serialize())).toEqual(before.map(ref => ref.text === 'dashed'
      ? { file: ref.file, offset: ref.offset, text: replacement, ...binding } : ref));
  });

  it('removes the unused declaration exactly as the default does', () => {
    const files = { 's.c4': 'specification {\n  color brand #aaa // keep\n  color accent #abc\n}\n' };
    for (const options of [undefined, { replacement: 'accent' }, { replacement: 'blue' }]) {
      const m = LikeC4Mutator.fromFiles(files);
      expect(m.removeColor('brand', options)).toEqual({ changedFiles: ['s.c4'] });
      expect(m.serialize()['s.c4']).toBe('specification {\n  // keep\n  color accent #abc\n}\n');
    }
  });
});

// LikeC4 1.60.0 accepts both branches at every CustomColor site (property,
// icon property, tag). Only editable project files reach a rewrite, so a
// valid project-wide replacement cannot be invalid at an individual use.
describe('invalid replacement (row 68)', () => {
  it('rejects a non-string value without invoking its conversion methods', () => {
    const replacement = { toString: 0 } as unknown as string;
    refused(LikeC4Mutator.fromFiles(used), { replacement }, 'replacement', []);
  });

  it.each(['#12', 'rgb(1,256,3)'])('rejects a declared color omitted from the palette for %s', literal => {
    for (const files of [unused, used]) {
      const m = LikeC4Mutator.fromFiles({ ...files, 'c.c4': `specification { color broken ${literal} }\n` });
      refused(m, { replacement: 'broken' }, 'replacement', []);
    }
  });

  it('accepts the converted value of a leading-zero HEX color', async () => {
    const extra = { 'c.c4': 'specification { color converted #00123 }\n' };
    const m = LikeC4Mutator.fromFiles({ ...used, ...extra });
    expect(m.removeColor('brand', { replacement: 'converted' }).changedFiles).toEqual(['a.c4', 'b.c4']);
    expect(m.serialize()).toEqual({ ...extra, 'a.c4': 'specification { }\n', 'b.c4': 'specification { tag hot { color converted } }\n' });
    const model = await buildLikeC4Model(m.serialize());
    expect(model.errors).toEqual([]);
    expect(model.specification.customColors.converted).toBeDefined();
    expect(model.specification.tags.hot?.color).toBe('converted');
  });

  it.each([
    ['unknown', '', []], ['bad name', '', []], ['brand', '', []], ['constructor', 'specification { color constructor #abc }', []],
    ['twice', 'specification { color twice #123 }\nspecification { color twice #def }', [
      { file: 'c.c4', line: 1, column: 23, construct: 'color-declaration' },
      { file: 'c.c4', line: 2, column: 23, construct: 'color-declaration' },
    ]],
  ] as const)('rejects %s even without uses', (replacement, extra, places) => {
    for (const files of [unused, used]) {
      refused(LikeC4Mutator.fromFiles({ ...files, 'c.c4': extra }), { replacement }, 'replacement', places);
    }
  });
});

describe('cascade (row 69)', () => {
  it('distinguishes a shared style from named and unnamed view styles', () => {
    const m = LikeC4Mutator.fromFiles({ ...unused, 'v.c4': paletteViews });
    const { cascaded } = m.removeColor('brand', { cascade: true });
    expect(cascaded).toEqual(paletteViewCascade);
    expect(Object.hasOwn(cascaded![0]!, 'view')).toBe(false);
    expect(Object.hasOwn(cascaded![2]!, 'view')).toBe(false);
    expect(m.serialize()).toEqual({ 'a.c4': 'specification { }\n', 'v.c4': paletteViewsAfter });
  });

  it('does not borrow shared style context at matching offsets in another file', () => {
    const m = LikeC4Mutator.fromFiles({ ...unused,
      'b.c4': 'views { style * { color brand iconColor red } }\n',
      'c.c4': 'views { view v { style * { color brand } } }\n',
    });
    expect(m.removeColor('brand', { cascade: true }).cascaded).toEqual([
      { file: 'b.c4', line: 1, column: 25, role: 'color-reference', viewsBlock: { file: 'b.c4', index: 0 } },
      { file: 'c.c4', line: 1, column: 34, role: 'color-reference', view: 'v' },
    ]);
  });

  it('keeps every owner and reports each token in its original context', async () => {
    const uses = (await linkedColorReferences(source)).filter(r => r.text === 'dashed');
    expect(uses).toHaveLength(35);
    const m = LikeC4Mutator.fromFiles(source);
    const { changedFiles, cascaded } = m.removeColor('dashed', { cascade: true });
    expect(changedFiles).toEqual(Object.keys(source));
    expect(cascaded).toHaveLength(uses.length);
    const contexts: Record<string, object[]> = {
      'v.c4': [
        ...Array(2).fill({ viewsBlock: { file: 'v.c4', index: 0 } }),
        ...Array(6).fill({ view: 'landscape' }), ...Array(2).fill({ view: 'flowView' }), ...Array(2).fill({ view: 'placement' }),
      ],
      'g.c4': [
        ...Array(2).fill({ global: { type: 'predicateGroup', name: 'hostFilter' } }),
        ...Array(2).fill({ global: { type: 'style', name: 'highlighted' } }),
        ...Array(2).fill({ global: { type: 'styleGroup', name: 'contained' } }),
      ],
    };
    for (const { file, offset } of uses) {
      const prefix = source[file as keyof typeof source].slice(0, offset);
      const role = prefix.endsWith('iconColor ') ? 'icon-color-reference' : 'color-reference';
      expect(cascaded).toContainEqual({ file, line: prefix.split('\n').length, column: offset - prefix.lastIndexOf('\n'),
        role, ...contexts[file]?.shift() });
    }
    const after = m.serialize();
    expect(after['s.c4']).toBe(`specification {
  color accent #456
  tag core { }
  element service { style { } }
  relationship calls { line dashed }
  deploymentNode host { style { } }
}
`);
    expect(after['m.c4']).toBe(`model {
  a = service 'dashed' {
    description '''
      **dashed**
    '''
    style { }
  }
  b = service { style { color blue } } // dashed
  a -[calls]-> b { style { } }
  extend a { -> b 'nested' { style { } } }
}
deployment {
  host prod {
    style { }
    one = instanceOf a { style { } }
    host two
    one -> two { style { } }
  }
  extend prod { two -> one { style { } } }
}
`);
    expect(after['v.c4']).toBe(`views {
  style a { }
  view landscape {
    include a with { }
    include a -> b with { }
    group 'Services' {
      include b
    }
    style b { }
  }
  dynamic view flowView {
    a -> b 'Step' { }
    loop {
      a -> b 'Loop' { }
    }
  }
  deployment view placement {
    include prod
    style prod { }
  }
}
`);
    expect(after['g.c4']).toBe(`global {
  predicateGroup hostFilter {
    include a with { }
  }
  style highlighted a { }
  styleGroup contained {
    style b { }
  }
}
`);
    expect(await linkedColorReferences(after)).toEqual([expect.objectContaining({ text: 'blue', themeColor: 'blue' })]);
  });

  it('removes owned comments and adjacent repeats, retaining other comments and effective colors', async () => {
    const files = { 's.c4': `specification {
  color brand #abc
  tag hot {
    // owned
    color /* inner */ brand // tag tail
  }
  element service { style { color blue } }
  element plain
}
model {
  a = service { style {
    // owned
    color /* inner */ brand; // own tail
    shape queue color brand; // keep
  } }
  b = service { style { color red; color brand; color brand; // other
  } }
  c = plain { style { color brand; color brand; } }
}
` };
    const control = LikeC4Mutator.fromFiles(files);
    control.updateTag('hot', { color: null });
    expect(control.serialize()['s.c4']).toContain('// tag tail');
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.removeColor('brand', { cascade: true }).cascaded).toHaveLength(7);
    expect(m.serialize()['s.c4']).toBe(`specification {
  tag hot {
  }
  element service { style { color blue } }
  element plain
}
model {
  a = service { style {
    shape queue // keep
  } }
  b = service { style { color red; // other
  } }
  c = plain { style { } }
}
`);
    const native = await buildLikeC4Model(m.serialize());
    expect(native.errors).toEqual([]);
    expect(native.elements.a?.style?.color).toBe('blue');
    expect(native.elements.b?.style?.color).toBe('red');
    expect(native.elements.c).toBeDefined();
    expect(native.elements.c?.style?.color).toBeUndefined();
  });
});

describe('option semantics (row 70)', () => {
  it.each([undefined, {}, { cascade: false }, { cascade: undefined }])('retains the old refusal for %j', options => {
    refused(LikeC4Mutator.fromFiles(used), options, 'name', [use]);
  });
  it('selects only an enabled strategy and reports an empty cascade', () => {
    const m = LikeC4Mutator.fromFiles(used);
    refused(m, { replacement: 'blue', cascade: true }, 'replacement', []);
    expect(m.removeColor('brand', { replacement: 'blue', cascade: false })).toEqual({ changedFiles: ['a.c4', 'b.c4'] });
    expect(m.serialize()['b.c4']).toBe('specification { tag hot { color blue } }\n');
    expect(LikeC4Mutator.fromFiles(unused).removeColor('brand', { cascade: true })).toEqual({ changedFiles: ['a.c4'], cascaded: [] });
  });
});

describe.each([{ replacement: 'blue' }, { cascade: true }])('protects sites with %j (row 71)', options => {
  it.each(paletteNameCases)('refuses $label on name', async entry => {
    const m = 'configs' in entry
      ? (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: entry.files, configs: entry.configs })).bind('app')
      : LikeC4Mutator.fromFiles(entry.files);
    const places = entry.label === 'unrecovered'
      ? [...entry.places, { file: 'b.c4', line: 2, column: 8, construct: 'syntax-diagnostic' }] : entry.places;
    refused(m, options, 'name', places);
  });
  it.each([
    ['model { § }', [[1, 9]]],
    ['model { § }\nviews { § }', [[1, 9], [2, 9]]],
    ['views {', [[1, 8]]],
    ['}   ', [[1, 1]]],
  ] as const)('reports each original syntax position exactly once in %j', (source, positions) => {
    refused(LikeC4Mutator.fromFiles({ ...unused, 'b.c4': source }), options, 'name',
      positions.map(([line, column]) => ({ file: 'b.c4', line, column, construct: 'syntax-diagnostic' })));
  });

  it('ignores a longer import', () => {
    const m = LikeC4Mutator.fromFiles({ ...unused, 'b.c4': "import branded from 'p'\n" });
    expect(m.removeColor('brand', options).changedFiles).toEqual(['a.c4']);
  });
});
