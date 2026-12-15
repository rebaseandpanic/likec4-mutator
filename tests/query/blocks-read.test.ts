import { expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { expectViewsBlocksAgreeWithLikeC4 } from '../helpers/likec4-model.js';

const files = {
  'm10.c4': 'global { } views { } model { }',
  'm2.c4': "specification { } model { } views 'team' { } deployment { } model { /* two */ } views { }",
};

it('lists every block in document then source order with its typed address and range (row 9)', async () => {
  const mutator = LikeC4Mutator.fromFiles(files);
  const blocks = mutator.listBlocks();
  expect(blocks.map(({ type, file, index, sourceRange: r }) =>
    [type, file, index, files[file as keyof typeof files].slice(r.offset, r.end)])).toEqual([
    ['specification', 'm2.c4', 0, 'specification { }'],
    ['model', 'm2.c4', 0, 'model { }'],
    ['views', 'm2.c4', 0, "views 'team' { }"],
    ['deployment', 'm2.c4', 0, 'deployment { }'],
    ['model', 'm2.c4', 1, 'model { /* two */ }'],
    ['views', 'm2.c4', 1, 'views { }'],
    ['global', 'm10.c4', 0, 'global { }'],
    ['views', 'm10.c4', 0, 'views { }'],
    ['model', 'm10.c4', 0, 'model { }'],
  ]);
  const views = mutator.listViewsBlocks();
  await expectViewsBlocksAgreeWithLikeC4(views, files);
  expect(blocks.filter(b => b.type === 'views')).toEqual(views.map(({ file, index, folder, sourceRange }) =>
    ({ type: 'views', file, index, folder, sourceRange })));
});

it('combines filters and rejects an invalid type before filtering by file without changing state (row 10)', () => {
  const mutator = LikeC4Mutator.fromFiles(files);
  const all = mutator.listBlocks();
  expect(all).toHaveLength(9);
  expect(mutator.listBlocks({ type: 'model' })).toEqual([all[1], all[4], all[8]]);
  expect(mutator.listBlocks({ file: 'm10.c4' })).toEqual(all.slice(6));
  expect(mutator.listBlocks({ type: 'model', file: 'm2.c4' })).toEqual([all[1], all[4]]);
  expect(mutator.listBlocks({ file: 'none' })).toEqual([]);
  expect(LikeC4Mutator.fromFiles({ 'm.c4': '// empty' }).listBlocks()).toEqual([]);
  const invalid = () => mutator.listBlocks({ type: 'imports' as never, file: 'none' });
  expect(invalid).toThrow(InvalidWriteError);
  expect(invalid).toThrow(expect.objectContaining({ field: 'type' }));
  expect(mutator.serialize()).toEqual(files);
  expect(mutator.listBlocks()).toEqual(all);
});

it('includes shared blocks, omits neighbour files and blank folders (row 11)', async () => {
  const workspace = await LikeC4Workspace.fromFiles({
    rootName: 'workspace',
    files: { 'app/a.c4': "views '' {}", 'shared/s.c4': "views '  ' {}", 'other/o.c4': 'model {}' },
    configs: { 'app/.likec4rc': '{name:"app",include:{paths:["../shared"]}}', 'other/.likec4rc': '{name:"other"}' },
  });
  const blocks = workspace.bind('app').listBlocks();
  expect(blocks.map(b => b.file)).toEqual(['app/a.c4', 'shared/s.c4']);
  for (const block of blocks) expect(block).not.toHaveProperty('folder');
});
