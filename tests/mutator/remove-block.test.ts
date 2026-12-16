import { describe, expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace, ReferencedRemovalError, type BlockType } from '../../src/index.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

const file = 'app/m.c4';
const first = { file, index: 0 };
const base = 'specification { element service deploymentNode zone }\nmodel { app = service }\n';
const configs = { 'app/.likec4rc': '{name:"app",include:{paths:["../shared"]}}' };

describe('removeBlock text (row 17)', () => {
  it.each([
    ['model', 'model { } views { }\n', 'views { }\n'],
    ['views', 'model { } views { }\n', 'model { }\n'],
    ['model', 'model { } views { } // заметка\n', 'views { } // заметка\n'],
    ['views', 'model { } views { } // заметка\n', 'model { } // заметка\n'],
    ['model', 'global {}\n\n// own\nmodel {\n} // tail\n\nviews {}\n', 'global {}\n\nviews {}\n'],
    ['model', 'model {}\n', ''],
    ['model', '// keep\n\nmodel {}\n', '// keep\n'],
    ...['\n', '\r\n'].flatMap(eol => [
      ['model', ['global {}', '// above', 'model {} /* keep', '   this */', 'views {}', ''].join(eol),
        ['global {}', '// above', '/* keep', '   this */', 'views {}', ''].join(eol)],
      ['model', ['global {}', '// above', 'model {} /* own */', 'views {}', ''].join(eol),
        ['global {}', 'views {}', ''].join(eol)],
    ]),
  ])('removes %s with only its own comments (%#)', async (type, source, expected) => {
    const files = { [file]: source!, 'app/base.c4': base };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.removeBlock(type as BlockType, first)).toEqual({ changedFiles: [file] });
    expect(m.serialize()).toEqual({ ...files, [file]: expected });
    await expectValidLikeC4(m.serialize());
  });
});

it('renumbers only the selected type and skips dependency checks on empty blocks (row 18)', () => {
  const files = { [file]: 'model {}\nviews {}\nmodel { /* note */ }\nmodel {}\n',
    'app/base.c4': base, 'bad.c4': 'model {' };
  const m = LikeC4Mutator.fromFiles(files);
  const views = m.listViewsBlocks().map(({ file, index }) => ({ file, index }));
  m.removeBlock('model', { file, index: 1 });
  expect(m.serialize()).toEqual({ ...files, [file]: 'model {}\nviews {}\nmodel {}\n' });
  m.removeBlock('model', { file, index: 1 });
  expect(m.serialize()).toEqual({ ...files, [file]: 'model {}\nviews {}\n' });
  expect(m.listViewsBlocks().map(({ file, index }) => ({ file, index }))).toEqual(views);
  expect(m.listBlocks({ file: 'app/base.c4', type: 'model' })).toMatchObject([{ index: 0 }]);
});

it('still checks the edited file after removing an empty block (row 18)', () => {
  const files = { [file]: 'model {}\nviews {' };
  const m = LikeC4Mutator.fromFiles(files);
  expect(() => m.removeBlock('model', first)).toThrow(expect.objectContaining({ field: 'block' }));
  expect(m.serialize()).toEqual(files);
});

describe('internal uses disappear together (row 73)', () => {
  it.each([
    ['specification', 'specification { color brand #3366ff element job { style { color brand } } }'],
    ['specification', 'specification { tag paid element job { #paid } }'],
    ['model', 'model { a = service b = service a -> b extend b { child = service } }'],
    ['deployment', 'deployment { zone prod { x = instanceOf app } zone dev prod.x -> dev }'],
    ['views', 'views { view a { include * } view b extends a { include app } }'],
    ['global', 'global { style s * { color red } styleGroup g { style app { color blue } } }'],
  ] as const)('removes %s in flat and selected projects', async (type, source) => {
    const files = { [file]: source + '\n', 'app/base.c4': base, 'app/other.c4': type + ' {}\n' };
    const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: { 'app/.likec4rc': '{name:"app"}' } });
    for (const m of [LikeC4Mutator.fromFiles(files), workspace.bind('app')]) {
      expect(m.removeBlock(type, first)).toEqual({ changedFiles: [file] });
      expect(m.serialize()).toEqual({ ...files, [file]: '' });
      await expectValidLikeC4(m.serialize());
    }
  });
});

it.each([
  ['model', 'model { a = service @@@ }\n'],
  ['model', 'model { § }\n'],
  ['specification', 'specification { element }\n'],
] as const)('refuses damaged content inside the %s cut (row 74)', (type, source) => {
  const files = { [file]: source };
  const m = LikeC4Mutator.fromFiles(files);
  expect(() => m.removeBlock(type, first)).toThrow(expect.objectContaining({
    field: 'block', references: expect.arrayContaining([expect.objectContaining({ role: 'syntax-diagnostic', file, line: 1, cascadable: false })]),
  }));
  expect(m.serialize()).toEqual(files);
  const valid = LikeC4Mutator.fromFiles({ [file]: 'model { a = service }\n' });
  expect(valid.removeBlock('model', first).changedFiles).toEqual([file]);
});

it('distinguishes read-only files, invalid selectors and dependencies (row 75)', async () => {
  const shared = 'shared/s.c4';
  const files = { [file]: base + 'views { view v of app { include * } }\n', [shared]: 'model {}\n' };
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const before = m.listBlocks();
  expect(before).toContainEqual(expect.objectContaining({ file: shared, index: 0, type: 'model' }));
  for (const [type, block, field, error] of [
    ['model', { file: shared, index: 0 }, 'block.file', InvalidWriteError],
    ['model', { file, index: 1 }, 'block.index', InvalidWriteError],
    ['library', first, 'type', InvalidWriteError],
    ['model', first, 'block', ReferencedRemovalError],
  ] as const) {
    const remove = () => m.removeBlock(type as BlockType, block);
    expect(remove).toThrow(error);
    expect(remove).toThrow(expect.objectContaining({ field }));
    expect(m.serialize()).toEqual(files);
    expect(m.listBlocks()).toEqual(before);
  }
  expect(LikeC4Mutator.fromFiles(files).removeBlock('model', { file: shared, index: 0 }).changedFiles).toEqual([shared]);
});
