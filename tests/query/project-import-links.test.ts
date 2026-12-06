import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

const configs = {
  'app/likec4.config.json': '{name:"app"}',
  'alpha/likec4.config.json': '{name:"alpha",exclude:["**/excluded.c4"]}',
  'beta/likec4.config.json': '{name:"beta"}',
};

it('R01 reads exact import occurrences and links only eligible roots', async () => {
  const source = `import { remote, /* kept */ peer, leaf, duplicate, excluded } from 'alpha'
import remote from 'beta'
import unknown from 'missing'
import local from 'app'
specification { element service }
model {
  local = service
  local -> remote 'Ambiguous import'
  local -> peer 'Unique import'
}
`;
  const files = {
    'app/model.c4': source,
    'alpha/main.c4': `specification { element service }
model { remote = service { leaf = service }; peer = service; duplicate = service }`,
    'alpha/duplicate.c4': 'model { duplicate = service }',
    'alpha/excluded.c4': 'model { excluded = service }',
    'beta/model.c4': 'specification { element service }\nmodel { remote = service }',
  };
  const selected = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const records = selected.listImports();
  expect(records.map(({ project, form, items }) => [project, form, items.map(item => item.name)])).toEqual([
    ['alpha', 'list', ['remote', 'peer', 'leaf', 'duplicate', 'excluded']],
    ['beta', 'single', ['remote']],
    ['missing', 'single', ['unknown']],
    ['app', 'single', ['local']],
  ]);
  const items = records.flatMap(record => record.items);
  expect(new Set(items.map(item => item.address.offset)).size).toBe(8);
  for (const item of items) {
    expect(item.address).toMatchObject({ kind: 'import', project: 'app', file: 'app/model.c4', offset: item.range.offset, end: item.range.end });
    expect(source.slice(item.range.offset, item.range.end)).toBe(item.name);
    expect(JSON.parse(JSON.stringify(item.address))).toEqual(item.address);
  }
  expect(items.map(item => item.target?.fqn ?? null)).toEqual([
    '@alpha.remote', '@alpha.peer', null, null, null, '@beta.remote', null, null,
  ]);
  const providerSource = files['alpha/main.c4'];
  const declaration = 'remote = service { leaf = service }';
  const offset = providerSource.indexOf(declaration);
  expect(items[0]?.target).toEqual({
    project: 'alpha', file: 'alpha/main.c4', localFqn: 'remote', fqn: '@alpha.remote',
    range: { offset, end: offset + declaration.length, line: 1, column: 8 },
  });
  expect(selected.getRelationships({ sourceFqn: 'local' }).map(({ title, targetFqn }) => [title, targetFqn])).toEqual([
    ['Ambiguous import', 'remote'],
    ['Unique import', '@alpha.peer'],
  ]);
  items[0]!.target!.range.offset = 0;
  expect(selected.listImports()[0]?.items[0]?.target?.range.offset).toBe(offset);

  const oracle = await linkedCatalogueReferences({
    'app/model.c4': "import { remote, peer, leaf } from 'alpha'\nimport unknown from 'missing'",
    'alpha/main.c4': files['alpha/main.c4'].replace('; duplicate = service', ''),
  }, { projects: ['app', 'alpha'] });
  expect(oracle.filter(entry => entry.file === 'app/model.c4').map(({ text, target }) => [text, target])).toEqual([
    ['remote', { model: 'remote' }], ['peer', { model: 'peer' }], ['leaf', null], ['unknown', null],
  ]);
});

it('R01 preserves the full address across another file edit and revises it after a same-file edit', async () => {
  const files = {
    'app/a.c4': "import remote from 'beta'\nspecification { element service }\nmodel { first = service }\n",
    'app/b.c4': "import remote from 'beta'\nmodel { second = service }\n",
    'beta/model.c4': 'specification { element service }\nmodel { remote = service }\n',
  };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'app/likec4.config.json': configs['app/likec4.config.json'],
    'beta/likec4.config.json': configs['beta/likec4.config.json'],
  } })).bind('app');
  const configuredProjects = [
    { root: 'app', config: { name: 'app' }, members: ['app/a.c4', 'app/b.c4'] },
    { root: 'beta', config: { name: 'beta' }, members: ['beta/model.c4'] },
  ];
  const item = (file: string) => app.listImports().find(declaration => declaration.file === file)!.items[0]!;
  const first = item('app/a.c4');
  const second = item('app/b.c4');
  expect(first.address.revision).toMatchObject({ version: 0 });

  app.updateElement('second', { title: 'Second' });
  expect(item('app/a.c4').address).toEqual(first.address);
  const secondEdited = item('app/b.c4');
  expect(secondEdited.address.revision).toEqual({ issuer: second.address.revision!.issuer, version: 1 });
  await expectValidLikeC4(app.serialize(), { configuredProjects });

  app.updateElement('first', { title: 'First' });
  expect(item('app/b.c4').address).toEqual(secondEdited.address);
  const revised = item('app/a.c4');
  expect(revised.target).toEqual(first.target);
  expect(revised.address).toEqual({
    ...first.address,
    fingerprint: expect.any(String),
    revision: { issuer: first.address.revision!.issuer, version: 1 },
  });
  expect(revised.address.fingerprint).not.toBe(first.address.fingerprint);
  await expectValidLikeC4(app.serialize(), { configuredProjects });
});

it('R01 retains recovered import names and permits edits in a healthy neighboring file', async () => {
  const missingProvider = 'app/incomplete.c4';
  const partialList = 'app/partial-list.c4';
  const healthy = 'app/model.c4';
  const files = {
    [missingProvider]: 'import remote from\n',
    [partialList]: "import { remote, } from 'alpha'\n",
    [healthy]: "specification { element service }\nmodel { local = service 'Original' }\n",
    'alpha/model.c4': 'specification { element service }\nmodel { remote = service }\n',
  };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(app.validate()).toEqual(expect.arrayContaining([
    expect.stringContaining(`${missingProvider}:`), expect.stringContaining(`${partialList}:`),
  ]));
  const imports = app.listImports();
  expect(imports.map(({ file, project, form, items }) => [file, project, form, items.map(({ name, target }) => [name, target?.fqn])]))
    .toEqual([[partialList, 'alpha', 'list', [['remote', '@alpha.remote']]]]);
  const recovered = imports[0]!.items[0]!;
  expect(files[partialList].slice(recovered.range.offset, recovered.range.end)).toBe('remote');

  app.updateElement('local', { title: 'Edited' });
  expect(app.getElement('local')?.title).toBe('Edited');
  expect(app.serialize()).toEqual({ ...files, [healthy]: files[healthy].replace("'Original'", "'Edited'") });
  expect(app.listImports()).toEqual(imports);

  const flat = LikeC4Mutator.fromFiles({ [partialList]: files[partialList] });
  expect(flat.listImports()[0]?.items).toMatchObject([{ name: 'remote', range: recovered.range, target: null }]);
});

it('R02 resolves by source file with local precedence, cycles and explicit default', async () => {
  const files = {
    'alpha/main.c4': `import betaRoot from 'beta'
specification { element service }
model { remote = service { alphaLeaf = service }; alphaRoot = service; alphaRoot -> betaRoot }`,
    'beta/main.c4': `import alphaRoot from 'alpha'
specification { element service }
model { remote = service { betaLeaf = service }; betaRoot = service; betaRoot -> alphaRoot }`,
    'app/a.c4': `import remote from 'alpha'
import orphan from 'default'
specification { element service }
model { client = service; client -> remote.alphaLeaf; client -> orphan; client -> betaRoot }`,
    'app/b.c4': "import remote from 'beta'\nmodel { client -> remote.betaLeaf }",
    'app/c.c4': "import remote from 'alpha'\nmodel { shell = service { remote = service }; client -> remote }",
    'app/d.c4': 'model { client -> remote.alphaLeaf }',
    'loose.c4': 'specification { element service }\nmodel { orphan = service }',
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const app = workspace.bind('app');
  expect(app.getRelationships({ sourceFqn: 'client' }).map(relation => relation.targetFqn)).toEqual([
    '@alpha.remote.alphaLeaf', '@default.orphan', 'betaRoot', '@beta.remote.betaLeaf', 'shell.remote', 'remote.alphaLeaf',
  ]);
  expect(app.getRelationships({ targetFqn: '@beta.remote.betaLeaf' })).toHaveLength(1);
  expect(workspace.bind('alpha').getRelationships({ sourceFqn: 'alphaRoot' })[0]?.targetFqn).toBe('@beta.betaRoot');
  expect(workspace.bind('beta').getRelationships({ sourceFqn: 'betaRoot' })[0]?.targetFqn).toBe('@alpha.alphaRoot');

  const oracle = await linkedCatalogueReferences(files, { projects: ['app', 'alpha', 'beta'] });
  expect(oracle.find(entry => entry.file === 'app/a.c4' && entry.text === 'remote.alphaLeaf')?.target).toEqual({ model: 'remote.alphaLeaf' });
  expect(oracle.find(entry => entry.file === 'app/b.c4' && entry.text === 'remote.betaLeaf')?.target).toEqual({ model: 'remote.betaLeaf' });
  expect(oracle.find(entry => entry.file === 'app/a.c4' && entry.text === 'betaRoot')?.target).toBeNull();
  expect(oracle.find(entry => entry.file === 'app/d.c4' && entry.text === 'remote.alphaLeaf')?.target).toBeNull();
});

it('R02 requires an explicit import from the nested owner even under an include path', async () => {
  const parentConfig = { name: 'parent', include: { paths: ['./child'] } };
  const childConfig = { name: 'child' };
  const nestedFile = 'parent/child/model.c4';
  const entryFile = 'parent/imported.c4';
  const sources = {
    [nestedFile]: 'specification { element service }\nmodel { nestedRoot = service { leaf = service } }',
    [entryFile]: `import nestedRoot from 'child'
specification { element service }
model { origin = service; origin -> nestedRoot; origin -> nestedRoot.leaf }`,
    'parent/plain.c4': 'model { origin -> nestedRoot; origin -> nestedRoot.leaf }',
  };
  const files = { ...sources,
    'parent/likec4.config.json': JSON.stringify(parentConfig),
    'parent/child/likec4.config.json': JSON.stringify(childConfig),
  };
  const directory = mkdtempSync(join(tmpdir(), 'likec4-nested-import-'));
  try {
    for (const [file, source] of Object.entries(files)) {
      const path = join(directory, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, source);
    }
    const workspace = await LikeC4Workspace.fromDirectory(directory);
    const parent = workspace.bind('parent');
    expect(parent.project?.files).toEqual(['parent/imported.c4', 'parent/plain.c4']);
    expect(parent.listImports()[0]?.items[0]?.target).toMatchObject({ project: 'child', fqn: '@child.nestedRoot', file: nestedFile });
    expect(parent.getRelationships({ sourceFqn: 'origin' }).map(relation => relation.targetFqn))
      .toEqual(['@child.nestedRoot', '@child.nestedRoot.leaf', 'nestedRoot', 'nestedRoot.leaf']);
    expect(parent.getRelationships({ targetFqn: '@child.nestedRoot.leaf' })).toHaveLength(1);
    const child = workspace.bind('child');
    expect(child.project?.files).toEqual([nestedFile]);
    const leaf = child.getElement('nestedRoot.leaf')!;
    expect(sources[nestedFile].slice(leaf.sourceRange.offset, leaf.sourceRange.end)).toBe('leaf = service');

    // LikeC4's projectDocuments also admits the nested file through the parent's directory.
    // The strict ownership rule above supplies the control for the file with no import.
    const linked = await linkedCatalogueReferences(sources, { configuredProjects: [
      { root: 'parent', config: parentConfig },
      { root: 'parent/child', config: childConfig },
    ] });
    expect(linked.find(ref => ref.file === entryFile && ref.role === 'global-or-import' && ref.text === 'nestedRoot')?.target)
      .toEqual({ model: 'nestedRoot' });
    expect(linked.filter(ref => ref.file === entryFile && ref.role === 'relationship-endpoint' && ref.text.startsWith('nestedRoot'))
      .map(ref => ref.target)).toEqual([{ model: 'nestedRoot' }, { model: 'nestedRoot.leaf' }]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
