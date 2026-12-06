import { expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';

it('K01 inventories active physical icons once and resolves foreign uses for every selection', async () => {
  const shared = 'shared/icons.c4';
  const hidden = 'shared/excluded.c4';
  const provider = 'alpha/icons.c4';
  const consumer = 'reader/model.c4';
  const text = (name: string) => `likec4lib {\n  icons {\n    ${name}\n  }\n}\n`;
  const files = {
    [shared]: text('tech:storefront-shared') + 'specification { element sharedService { style { icon tech:storefront-shared } } }\n',
    [hidden]: text('tech:storefront-absent'),
    [provider]: `likec4lib { icons { tech:storefront-server tech:storefront-cache } }\n`,
    [consumer]: `specification { element service }
model {
  checkout = service { icon tech:storefront-server }
  db = service { icon tech:postgresql }
  image = service { icon https://example.com/image.svg }
}
`,
  };
  const configs = {
    'alpha/likec4.config.json': '{name:"alpha",include:{paths:["../shared"]},exclude:["**/excluded.c4"]}',
    'beta/likec4.config.json': '{name:"beta",include:{paths:["../shared"]},exclude:["**/excluded.c4"]}',
    'reader/likec4.config.json': '{name:"reader"}',
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  expect(workspace.select('alpha').files).toContain(shared);
  expect(workspace.select('alpha').editableFiles).not.toContain(shared);
  expect(workspace.select('beta').files).toEqual([shared]);
  expect(workspace.select('beta').editableFiles).toEqual([]);
  expect(workspace.select('reader').files).toEqual([consumer]);
  for (const project of ['alpha', 'beta', 'reader']) {
    const read = workspace.bind(project);
    const custom = read.listLibraryIcons({ kind: 'custom' });
    expect(custom.map(({ name }) => name)).toEqual(['tech:storefront-server', 'tech:storefront-cache', 'tech:storefront-shared']);
    expect(custom[2]).toMatchObject({
      kind: 'custom', file: shared,
      range: { offset: 26, end: 48, line: 2, column: 4 },
      address: { kind: 'icon', project, file: shared, offset: 26, end: 48 },
    });
    for (const icon of custom) {
      if (icon.kind !== 'custom') throw new Error(`Expected a physical declaration for ${icon.name}`);
      expect(files[icon.file as keyof typeof files].slice(icon.range.offset, icon.range.end)).toBe(icon.name);
    }
    expect(read.getLibraryIcon('tech:storefront-absent')).toBeNull();
    expect(read.getLibraryIcon('tech:postgresql')).toEqual({ kind: 'builtin', name: 'tech:postgresql' });
    const builtin = read.listLibraryIcons({ kind: 'builtin' });
    expect(builtin).toContainEqual({ kind: 'builtin', name: 'tech:postgresql' });
    expect(builtin.filter(icon => icon.kind !== 'builtin')).toEqual([]);
    expect(read.listLibraryIcons()).toHaveLength(builtin.length + custom.length);
    expect(read.getLibraryIcon('tech:storefront-server')).toEqual(custom[0]);
    const uses = read.listLibraryIconUses();
    expect(uses).toHaveLength(3);
    expect(uses).toEqual(expect.arrayContaining([
      expect.objectContaining({ file: consumer, name: 'tech:storefront-server', target: custom[0] }),
      expect.objectContaining({ file: consumer, name: 'tech:postgresql', target: { kind: 'builtin', name: 'tech:postgresql' } }),
      expect.objectContaining({ file: shared, name: 'tech:storefront-shared', target: custom[2] }),
    ]));
    for (const { file, name, range } of uses) {
      expect(files[file as keyof typeof files].slice(range.offset, range.end)).toBe(name);
    }
    expect(read.listLibraryIconUses({ file: consumer })).toMatchObject([
      { name: 'tech:storefront-server', target: { file: provider, kind: 'custom' } },
      { name: 'tech:postgresql', target: { kind: 'builtin' } },
    ]);
    expect(read.listLibraryIconUses({ name: 'tech:storefront-shared' })).toMatchObject([
      { file: shared, target: { file: shared, kind: 'custom' } },
    ]);
  }
});
