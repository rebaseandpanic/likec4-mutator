import { describe, expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace, type BlockType } from '../../src/index.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

const file = 'z.c4';
const types: BlockType[] = ['model', 'specification', 'deployment', 'views', 'global'];

describe('addBlock appends without renumbering (row 13)', () => {
  it.each(types.flatMap(type => [0, 2].map(count => ({ type, count }))))('$type after $count', async ({ type, count }) => {
    const eol = count ? '\r\n' : '\n';
    const other = type === 'views' ? 'model {}' : 'views {}';
    const source = other + (eol + type + ' {}').repeat(count);
    const files = { 'a.c4': 'specification { element service } model { a = service }', [file]: source };
    const m = LikeC4Mutator.fromFiles(files);
    const before = m.listBlocks();
    const result = m.addBlock(type, file);
    expect(result).toEqual({ changedFiles: [file], block: { file, index: count } });
    const blocks = m.listBlocks();
    expect(blocks.slice(0, -1)).toEqual(before);
    expect(blocks.at(-1)).toMatchObject({ type, file, index: count });
    expect(m.serialize()).toEqual({ ...files, [file]: source + eol + eol + type + ' {' + eol + '}' + eol });
    await expectValidLikeC4(m.serialize());
  });
});

describe('addBlock folder and refusals (row 14)', () => {
  it('writes a views folder in an empty file', () => {
    const m = LikeC4Mutator.fromFiles({ [file]: '' });
    m.addBlock('views', file, { folder: 'Operations' });
    expect(m.serialize()[file]).toBe("views 'Operations' {\n}\n");
    expect(m.listBlocks()).toMatchObject([{ type: 'views', file, index: 0, folder: 'Operations' }]);
  });

  it.each([
    ['imports', 'missing.c4', undefined, 'type'], ['likec4lib', file, undefined, 'type'],
    ['model', 'missing.c4', undefined, 'file'], ['model', 'broken.c4', undefined, 'file'],
    ['model', file, 'Ops', 'folder'], ['views', file, 'a\nb', 'folder'],
    ['views', file, null, 'folder'],
  ] as const)('rejects %s in %s with %s on %s', (type, name, folder, field) => {
    const files = { [file]: 'model {}', 'broken.c4': 'model {' };
    const m = LikeC4Mutator.fromFiles(files);
    const before = m.listBlocks();
    const add = () => m.addBlock(type as BlockType, name, { folder: folder as string | undefined });
    expect(add).toThrow(InvalidWriteError);
    expect(add).toThrow(expect.objectContaining({ field }));
    expect(m.serialize()).toEqual(files);
    expect(m.listBlocks()).toEqual(before);
  });

  it('rejects a loaded shared file', async () => {
    const files = { 'app/a.c4': 'model {}', 'shared/s.c4': 'views {}' };
    const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files,
      configs: { 'app/.likec4rc': '{name:"app",include:{paths:["../shared"]}}' } });
    const m = workspace.bind('app');
    expect(m.listBlocks({ file: 'shared/s.c4' })).toHaveLength(1);
    const before = m.serialize();
    expect(() => m.addBlock('views', 'shared/s.c4')).toThrow(expect.objectContaining({ field: 'file' }));
    expect(() => m.addBlock('model', 'shared/s.c4', { folder: 'Ops' })).toThrow(expect.objectContaining({ field: 'file' }));
    expect(m.serialize()).toEqual(before);
    expect(workspace.sources).toMatchObject(files);
  });
});
