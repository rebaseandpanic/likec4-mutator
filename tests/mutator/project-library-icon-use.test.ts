import { createLanguageServices, NoFileSystem, NoLikeC4ManualLayouts } from '@likec4/language-server/module';
import { AstUtils, URI, type AstNode } from 'langium';
import { expect, it } from 'vitest';
import { LikeC4Workspace, type LikeC4Mutator } from '../../src/index.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

const appFile = 'app/model.c4';
const libraryFile = 'provider/icons.c4';
const iconName = 'tech:storefront-oracle';
const missing = 'tech:storefront-missing';
const files = {
  [appFile]: `specification {
  element service
  deploymentNode zone
}
model { local = service }
deployment { zone prod { copy = instanceOf local } }
views { view graph { include local } }
`,
  [libraryFile]: `likec4lib { icons { ${iconName} } }\n`,
};
const configs = {
  'app/likec4.config.json': '{name:"app"}',
  'provider/likec4.config.json': '{name:"provider"}',
};
const configuredProjects = [
  { root: 'app', config: { name: 'app' }, members: [appFile] },
  { root: 'provider', config: { name: 'provider' }, members: [libraryFile] },
];

async function linkedIcons(sources: Record<string, string>): Promise<Array<{ text: string; name?: string; file?: string }>> {
  const { shared } = createLanguageServices({ ...NoFileSystem, ...NoLikeC4ManualLayouts }).likec4;
  const uriRoot = 'file:///workspace';
  const root = { name: 'workspace', uri: uriRoot };
  shared.workspace.WorkspaceManager.initialize({ capabilities: {}, processId: null, rootUri: uriRoot, workspaceFolders: [root] });
  await shared.workspace.WorkspaceManager.initializeWorkspace([root]);
  for (const { root: folder, config } of configuredProjects) {
    await shared.workspace.ProjectsManager.registerProject({ config, folderUri: URI.parse(`${uriRoot}/${folder}`) });
  }
  const docs = Object.entries(sources).map(([file, content]) => {
    const doc = shared.workspace.LangiumDocumentFactory.fromString(content, URI.parse(`${uriRoot}/${file}`));
    shared.workspace.LangiumDocuments.addDocument(doc);
    return doc;
  });
  await shared.workspace.DocumentBuilder.build(docs, { validation: true });
  return docs.flatMap(doc => [...AstUtils.streamAst(doc.parseResult.value)].flatMap(node => {
    if (node.$type !== 'IconProperty') return [];
    const ref = (node as AstNode & { libicon?: { $refText: string; ref?: AstNode & { name: string } } }).libicon;
    if (!ref) return [];
    return [{ text: ref.$refText, name: ref.ref?.name, file: ref.ref && AstUtils.getDocument(ref.ref).uri.toString().slice(uriRoot.length + 1) }];
  }));
}

const surfaces: Array<{ surface: string; field: string; write: (app: LikeC4Mutator, icon: string) => unknown }> = [
  { surface: 'element body', field: 'bodyIcon', write: (app, icon) => app.updateElement('local', { bodyIcon: icon }) },
  { surface: 'element style', field: 'style.icon', write: (app, icon) => app.addElement(null, { name: 'added', kind: 'service', style: { icon } }) },
  { surface: 'deployment node', field: 'style.icon', write: (app, icon) => app.updateDeploymentNode('prod', { style: { icon } }) },
  { surface: 'deployment instance', field: 'style.icon', write: (app, icon) => app.updateDeploymentInstance('prod.copy', { style: { icon } }) },
  { surface: 'element kind', field: 'style.icon', write: (app, icon) => app.updateKind('element', 'service', { style: { icon } }) },
  { surface: 'deployment kind', field: 'style.icon', write: (app, icon) => app.updateKind('deploymentNode', 'zone', { style: { icon } }) },
  { surface: 'view style', field: 'rule.style.icon', write: (app, icon) => app.addViewRule('graph', { kind: 'style', targets: 'local', style: { icon } }) },
  { surface: 'block style', field: 'rule.style.icon', write: (app, icon) => app.addViewsBlockStyle({ file: appFile, index: 0 }, { kind: 'style', targets: 'local', style: { icon } }) },
  { surface: 'view predicate', field: 'rule.expression', write: (app, icon) => app.replaceViewRule('graph', { index: 0 }, { kind: 'include', expression: `local with { icon ${icon} }` }) },
  { surface: 'global predicate', field: 'predicates[0].expression', write: (app, icon) => app.addGlobalPredicateGroup('focus', [{ kind: 'include', expression: `local with { icon ${icon} }` }]) },
  { surface: 'global style', field: 'style.icon', write: (app, icon) => app.addGlobalStyle('focus', { targets: 'local', style: { icon } }) },
  { surface: 'global style group', field: 'styles[0].style.icon', write: (app, icon) => app.addGlobalStyleGroup('focus', [{ kind: 'style', targets: 'local', style: { icon } }]) },
];

it.each(surfaces)('K02 resolves library icons in $surface', async ({ field, write }) => {
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(() => write(app, missing)).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
  expect(app.serialize()).toEqual(files);
  write(app, iconName);
  const after = app.serialize();
  await expectValidLikeC4(after, { configuredProjects });
  expect(after[appFile]).toContain(`icon ${iconName}`);
  expect(app.listLibraryIconUses({ name: iconName, file: appFile })).toMatchObject([
    { target: { kind: 'custom', name: iconName, file: libraryFile } },
  ]);
  expect(await linkedIcons(after)).toEqual([{ text: iconName, name: iconName, file: libraryFile }]);
});

it('K02 preserves authored URI icons and the none override', async () => {
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  app.updateElement('local', { style: { icon: iconName } });
  await expectValidLikeC4(app.serialize(), { configuredProjects });
  for (const bodyIcon of ['https://example.com/icons/local.svg', '@/local.svg', './icons/local.svg', 'none']) {
    app.updateElement('local', { bodyIcon });
    await expectValidLikeC4(app.serialize(), { configuredProjects });
    expect(app.getElement('local')).toMatchObject({ bodyIcon, styleBlockIcon: iconName, style: { icon: bodyIcon } });
    expect(app.serialize()[appFile]).toContain(`icon ${bodyIcon}`);
    expect(app.listLibraryIconUses({ file: appFile }).map(use => use.name)).toEqual([iconName]);
  }
});
