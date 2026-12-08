import type { LikeC4ProjectConfigInput } from '@likec4/config';
import type { LikeC4StyleDefaults } from '@likec4/core/styles';
import { createLanguageServices, NoFileSystem, NoLikeC4ManualLayouts } from '@likec4/language-server/module';
import { URI } from 'langium';
import { expect, it } from 'vitest';
import { C4Parser, C4Query, InvalidWriteError, LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { plainText } from '../helpers/likec4-model.js';

type Sources = Record<string, string>;
type Projects = Record<string, LikeC4ProjectConfigInput & {
  styles?: { defaults?: Pick<LikeC4StyleDefaults, 'padding' | 'text'> };
}>;

it('TC-046 clears the deployment override to the selected project default', async () => {
  const files = { 'app/model.c4': 'specification { deploymentNode host }\ndeployment { host server { style { color blue } } }\n' };
  const configured: Projects = { app: { name: 'app', styles: { defaults: { color: 'green' } } } };
  const unconfigured: Projects = { app: { name: 'app' } };
  const app = (await workspace(files, configured)).bind('app');
  const nativeBefore = (await nativeModels(files, configured))('app');
  expect(app.getDeploymentNode('server')?.style?.color).toBe('blue');
  expect(nativeBefore.deployment.element('server').style.color).toBe('blue');
  expect(app.updateDeploymentNode('server', { style: { color: null } })).toEqual({ changedFiles: ['app/model.c4'] });
  const after = app.serialize();
  expect(after['app/model.c4']).not.toContain('style');
  expect(app.getDeploymentNode('server')?.fromSpecification?.style?.color).toBeUndefined();
  expect(app.getDeploymentNode('server')?.style?.color).toBe('green');
  expect((await nativeModels(after, configured))('app').deployment.element('server').style.color).toBe('green');
  const control = (await workspace(after, unconfigured)).bind('app');
  expect(control.getDeploymentNode('server')?.style?.color).toBe('primary');
  expect((await nativeModels(after, unconfigured))('app').deployment.element('server').style.color).toBe('primary');
});

function workspace(files: Sources, projects: Projects = {}) {
  const configs = Object.fromEntries(Object.entries(projects).map(([folder, config]) => [
    `${folder}/likec4.config.json`, JSON.stringify(config),
  ]));
  return LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
}

async function nativeModels(files: Sources, projects: Projects) {
  const services = createLanguageServices({ ...NoFileSystem, ...NoLikeC4ManualLayouts }).likec4;
  const { WorkspaceManager, ProjectsManager, LangiumDocumentFactory, LangiumDocuments, DocumentBuilder } = services.shared.workspace;
  const root = 'file:///test/effective-values';
  const folder = { name: 'workspace', uri: root };
  WorkspaceManager.initialize({ capabilities: {}, processId: null, rootUri: root, workspaceFolders: [folder] });
  await WorkspaceManager.initializeWorkspace([folder]);

  for (const [path, config] of Object.entries(projects)) {
    const { styles, ...settings } = config;
    const { padding, text, ...defaults } = styles?.defaults ?? {};
    const { id } = await ProjectsManager.registerProject({
      config: { ...settings, ...(styles && { styles: { ...styles, defaults } }) },
      folderUri: URI.parse(`${root}/${path}`),
    });
    if (padding !== undefined || text !== undefined) {
      // These keys are accepted by the native model styles, outside its JSON schema.
      const native = ProjectsManager.getProject(id).config;
      const modelDefaults = { ...native.styles?.defaults, padding, text };
      native.styles = { ...native.styles, defaults: modelDefaults };
    }
  }
  const documents = Object.entries(files).map(([path, source]) => {
    const doc = LangiumDocumentFactory.fromString(source, URI.parse(`${root}/${path}`));
    LangiumDocuments.addDocument(doc);
    return doc;
  });
  await DocumentBuilder.build(documents, { validation: true });
  const builder = services.likec4.ModelBuilder;
  return (project: string) => builder.unsafeSyncComputeModel(project as Parameters<typeof builder.unsafeSyncComputeModel>[0]);
}

it('E01 layers logical, relationship and declared view presentation', async () => {
  const files = {
    'app/model.c4': `specification {
  element service { style { color red; shape browser } }
  element plain
  relationship rpc { line dotted; head diamond }
}
model {
  a = service { style { shape rectangle; size sm } }
  b = service
  c = plain
  a <-> b 'written tail' { style { tail odot } }
  a -[rpc]<-> b 'kind head'
  a -[rpc]<-> b 'written head' { style { head crow; line dashed } }
  a <-> b 'default tail'
  a -> b 'one way'
}
views {
  view overview {
    group 'Default' { include a }
    group 'Own' { color amber; border solid; opacity 150%; include b }
    autoLayout LeftRight spline
  }
  view override {
    routing spline
    include c
    autoLayout LeftRight ortho
  }
  view layoutRouting {
    autoLayout TopBottom ortho
    autoLayout LeftRight spline
    include a
  }
  view draft
}`,
  };
  const projects: Projects = {
    app: { name: 'app', implicitViews: true, styles: { defaults: {
      color: 'green', shape: 'cylinder', size: 'lg', opacity: 37,
      relationship: { color: 'blue', line: 'solid', arrow: 'vee' },
      group: { color: 'secondary', border: 'dashed', opacity: 21 },
      view: { routing: 'ortho' },
    } } },
  };
  const app = (await workspace(files, projects)).bind('app');
  const model = (await nativeModels(files, projects))('app');
  for (const id of ['a', 'b', 'c']) {
    const { shape, color, size, opacity } = model.element(id).style;
    expect(opacity, id).toBe(37);
    expect(app.getElement(id)?.style, id).toMatchObject({ shape, color, size, opacity: `${opacity}%` });
  }
  expect(app.getElement('a')?.ownStyle).toMatchObject({ shape: 'rectangle', size: 'sm' });
  expect(app.getElement('a')?.fromSpecification?.style).toMatchObject({ color: 'red', shape: 'browser' });
  expect(app.getElement('b')?.ownStyle).toBeUndefined();
  expect(app.project?.config.styles?.defaults).toMatchObject({ color: 'green', shape: 'cylinder', size: 'lg' });

  const minimalQuery = new C4Query(new C4Parser().parse(files['app/model.c4']).ast, undefined, {
    color: 'green',
    shape: 'cylinder',
    size: 'lg',
    relationship: { color: 'blue', line: 'solid', arrow: 'vee' },
    group: { opacity: 21, border: 'dashed' },
    view: { routing: 'ortho' },
  });
  const minimalStyle = minimalQuery.getElement('c')?.style;
  expect(minimalStyle).toMatchObject({ color: 'green', shape: 'cylinder', size: 'lg' });
  expect(minimalStyle?.opacity).toBeUndefined();
  // Consumers using exactOptionalPropertyTypes can treat a present style property as a string.
  for (const property of ['border', 'padding', 'textSize', 'iconPosition']) {
    expect(minimalStyle).not.toHaveProperty(property);
  }

  const relations = app.getRelationships();
  for (const [title, expectedTail] of [
    ['written tail', 'odot'], ['kind head', 'diamond'], ['written head', 'crow'], ['default tail', 'normal'], ['one way', undefined],
  ] as const) {
    const native = [...model.relationships()].find(relation => relation.title === title)!;
    const actual = relations.find(relation => relation.title === title);
    expect(actual?.style, title).toMatchObject({ color: native.color, line: native.line, head: native.head });
    expect(native.tail, title).toBe(expectedTail);
    expect(actual?.style?.tail, title).toBe(expectedTail);
  }
  expect(relations.find(relation => relation.title === 'written head')?.ownStyle).toMatchObject({ head: 'crow', line: 'dashed' });
  expect(relations.find(relation => relation.title === 'written head')?.fromSpecification?.style).toMatchObject({ head: 'diamond', line: 'dotted' });

  const overview = app.getView('overview')!;
  const rendered = model.findView('overview')!;
  for (const title of ['Default', 'Own']) {
    const native = [...rendered.nodes()].find(node => node.kind === '@group' && node.title === title)!;
    const rule = overview.rules.find(rule => rule.kind === 'group' && rule.title === title);
    expect(rule?.effectiveStyle, title).toMatchObject({ color: native.color, border: native.style.border, opacity: `${native.style.opacity}%` });
  }
  expect(overview.rules.find(rule => rule.title === 'Default')?.color).toBeUndefined();
  expect(overview.rules.find(rule => rule.title === 'Own')).toMatchObject({
    color: 'amber', border: 'solid', opacity: '150%', effectiveStyle: { opacity: '100%' },
  });
  expect(overview.effectiveRouting).toBe('spline');
  expect(overview.routing).toBeUndefined();
  expect(app.getView('override')?.effectiveRouting).toBe(model.findView('override')!.$view.routing ?? 'spline');
  expect(app.getView('override')?.routing).toBe('spline');
  const layout = app.getView('layoutRouting')!;
  expect(layout.routing).toBeUndefined();
  expect(layout.rules.filter(rule => rule.kind === 'autoLayout').map(rule => rule.autoLayout?.routing)).toEqual(['ortho', 'spline']);
  expect(layout.effectiveRouting).toBe('spline');
  expect(layout.effectiveRouting).toBe(model.findView('layoutRouting')!.$view.routing ?? 'spline');

  expect(model.findView('__a')?.id).toBe('__a');
  expect(app.listViews().map(view => view.id)).toEqual(['overview', 'override', 'layoutRouting', 'draft']);
  expect(app.getView('draft')).toMatchObject({ inModel: false });
  expect(app.getView('draft')?.effectiveRouting).toBeUndefined();
  expect(app.getView('__a')).toBeNull();
  expect(() => app.updateView('__a', { title: 'Generated' })).toThrow(InvalidWriteError);
  expect(app.serialize()['app/model.c4']).toBe(files['app/model.c4']);
});

it('E02 resolves technology and keeps authored icons in each source context', async () => {
  const shared = `likec4lib { icons { tech:fixture-icon-worker } }
specification {
  element service { style { icon tech:postgresql } }
  element declared { technology 'Kind runtime'; style { icon tech:postgresql } }
}
model {
  aliased = service { icon @media/logo.svg }
  hidden = service { icon none }
  styleHidden = service { style { icon none } }
  bodyFallsBack = service {
    icon @unknown/logo.svg
    style { icon tech:postgresql; icon tech:codeclimate-icon; shape browser }
  }
  unknownIcon = service { icon tech:fixture-not-declared }
  fileIcon = service { icon file:///tmp/fixture.svg }
  bootstrapIcon = service { style { icon bootstrap:house } }
  customIcon = service { style { icon tech:fixture-icon-worker } }
  awsService = service { icon aws:simple-storage-service }
  azureService = service { icon azure:virtual-machine }
  gcpService = service { icon gcp:cloud-run }
  techService = service { icon tech:codeclimate-icon }
  explicit = declared { technology 'Written runtime' }
  inherited = declared
  empty = declared { technology '' }
}`;
  const files = { 'shared/services.c4': shared };
  const projects: Projects = {
    alpha: { name: 'alpha', include: { paths: ['../shared'] } },
    beta: { name: 'beta', include: { paths: ['../shared'] }, imageAliases: { '@media': './assets' } },
    disabled: { name: 'disabled', include: { paths: ['../shared'] }, inferTechnologyFromIcon: false },
  };
  const ws = await workspace(files, projects);
  const oracle = await nativeModels({ 'alpha/services.c4': shared, 'beta/services.c4': shared, 'disabled/services.c4': shared }, {
    alpha: { name: 'alpha' },
    beta: { name: 'beta', imageAliases: { '@media': './assets' } },
    disabled: { name: 'disabled', inferTechnologyFromIcon: false },
  });

  for (const [project, aliasTechnology] of [['alpha', 'Postgresql'], ['beta', undefined], ['disabled', undefined]] as const) {
    const app = ws.bind(project);
    const model = oracle(project);
    expect(app.project?.files).toEqual(['shared/services.c4']);
    expect(app.getElementSource('aliased')).toBe('aliased = service { icon @media/logo.svg }');
    expect(app.getElement('aliased')).toMatchObject({ bodyIcon: '@media/logo.svg', ownStyle: { icon: '@media/logo.svg' } });
    expect(app.getElement('aliased')?.style?.icon).toBe('@media/logo.svg');
    expect(model.element('aliased').technology ?? undefined).toBe(aliasTechnology);
    expect(app.getElement('aliased')?.technology).toBe(aliasTechnology);
    expect(app.getElement('hidden')).toMatchObject({ bodyIcon: 'none', ownStyle: { icon: 'none' } });
    expect(app.getElement('hidden')?.technology).toBe(model.element('hidden').technology ?? undefined);
    expect(app.getElement('hidden')?.technology).toBeUndefined();
  }

  const alpha = ws.bind('alpha');
  const model = oracle('alpha');
  for (const [id, technology] of [
    ['bodyFallsBack', 'Codeclimate'], ['awsService', 'Simple Storage Service'], ['azureService', 'Virtual Machine'],
    ['gcpService', 'Cloud Run'], ['techService', 'Codeclimate'], ['explicit', 'Written runtime'],
    ['inherited', 'Kind runtime'], ['empty', 'Postgresql'],
  ] as const) {
    expect(model.element(id).technology, id).toBe(technology);
    expect(alpha.getElement(id)?.technology, id).toBe(technology);
  }
  const bodyFallsBack = alpha.getElement('bodyFallsBack');
  expect(bodyFallsBack).toMatchObject({
    bodyIcon: '@unknown/logo.svg', styleBlockIcon: 'tech:codeclimate-icon', ownStyle: { icon: '@unknown/logo.svg', shape: 'browser' },
  });
  expect(alpha.getElement('bodyFallsBack')).toEqual(bodyFallsBack);
  expect(alpha.getElement('unknownIcon')).toMatchObject({ bodyIcon: 'tech:fixture-not-declared', technology: 'Postgresql' });
  expect(alpha.getElement('fileIcon')).toMatchObject({ bodyIcon: 'file:///tmp/fixture.svg', technology: 'Postgresql' });
  expect(alpha.getElement('styleHidden')).toMatchObject({ styleBlockIcon: 'none', technology: undefined });
  expect(alpha.getElement('bootstrapIcon')).toMatchObject({ styleBlockIcon: 'bootstrap:house', technology: undefined });
  expect(alpha.getElement('customIcon')).toMatchObject({ styleBlockIcon: 'tech:fixture-icon-worker', technology: 'Fixture Icon Worker' });
  expect(alpha.getElement('empty')?.fromSpecification?.technology).toBe('Kind runtime');
  expect(ws.bind('disabled').getElement('techService')?.technology).toBeUndefined();
  expect(ws.bind('disabled').getElement('empty')?.technology).toBe('');

  const standalone = new C4Query(new C4Parser().parse(shared).ast, undefined, undefined, {
    inferTechnologyFromIcon: true,
    imageAliases: { '@media': '' },
  });
  expect(standalone.getElement('unknownIcon')).toMatchObject({ bodyIcon: 'tech:fixture-not-declared', technology: 'Postgresql' });
  expect(standalone.getElement('aliased')).toMatchObject({ bodyIcon: '@media/logo.svg', technology: 'Postgresql' });
});

it('E03 uses source inference and selected presentation for named and implicit imports', async () => {
  const loose = `specification { element service }
model { looseRoot = service 'Loose service' { icon tech:postgresql; style { shape browser } } }`;
  const files = {
    'app/model.c4': `import remote from 'provider'
import looseRoot from 'default'
specification { element service }
model { client = service; client -> remote; client -> looseRoot }`,
    'provider/model.c4': `specification { element service { style { shape cylinder; size lg } } }
model { remote = service 'Remote service' { icon tech:postgresql; style { border dashed } } }`,
    'loose.c4': loose,
  };
  const projects: Projects = {
    app: { name: 'app', inferTechnologyFromIcon: false, styles: { defaults: { color: 'green' } } },
    provider: { name: 'provider', styles: { defaults: { color: 'red' } } },
  };
  const ws = await workspace(files, projects);
  const oracle = await nativeModels(files, projects);
  const app = ws.bind('app');
  const ownProvider = oracle('provider').element('remote');
  const importedProvider = oracle('app').element('@provider.remote');
  expect(ownProvider.color).toBe('red');
  expect(importedProvider.color).toBe('green');
  expect(ownProvider.technology).toBe('Postgresql');
  for (const [actual, native] of [
    [ws.bind('provider').getElement('remote'), ownProvider],
    [app.getElement('@provider.remote'), importedProvider],
  ] as const) {
    expect(actual).toMatchObject({
      title: 'Remote service', technology: ownProvider.technology,
      ownStyle: { border: 'dashed', icon: 'tech:postgresql' }, fromSpecification: { style: { shape: 'cylinder', size: 'lg' } },
      style: { color: native.color, shape: native.style.shape, size: native.style.size, border: native.style.border },
    });
  }
  const importedOrigin = app.getElement('@provider.remote')?.importedFrom;
  expect(importedOrigin).toMatchObject({
    project: 'provider', localFqn: 'remote', file: 'provider/model.c4',
    imports: [{ file: 'app/model.c4' }],
  });
  const importRange = importedOrigin!.imports[0]!.range;
  expect(files['app/model.c4'].slice(importRange.offset, importRange.end)).toBe('remote');
  const declarationRange = importedOrigin!.range;
  expect(files['provider/model.c4'].slice(declarationRange.offset, declarationRange.end))
    .toBe("remote = service 'Remote service' { icon tech:postgresql; style { border dashed } }");

  const implicit = oracle('default').element('looseRoot');
  const importedLoose = oracle('app').element('@default.looseRoot');
  expect(implicit.technology).toBe('Postgresql');
  expect(ws.bind('default').getElement('looseRoot')).toMatchObject({ fqn: 'looseRoot', technology: implicit.technology, style: { color: implicit.color } });
  expect(app.getElement('@default.looseRoot')).toMatchObject({
    technology: implicit.technology, style: { color: importedLoose.color }, importedFrom: { project: 'default', localFqn: 'looseRoot' },
  });

  const single = await workspace({ 'loose.c4': loose });
  for (const bound of [single.bind(), single.bind('default')]) {
    const { shape, color, size } = implicit.style;
    expect(bound.getElement('looseRoot')).toMatchObject({ technology: implicit.technology, style: { shape, color, size } });
  }
  const flat = LikeC4Mutator.fromFiles({ 'loose.c4': loose }).getElement('looseRoot');
  expect(flat).toMatchObject({ fqn: 'looseRoot', title: 'Loose service' });
  expect(flat?.style).toEqual({ shape: 'browser', icon: 'tech:postgresql' });
  expect(flat?.technology).toBeUndefined();
  expect(flat?.importedFrom).toBeUndefined();
});

it('E04 applies deployment defaults and inherits local and imported element values', async () => {
  const files = {
    'app/model.c4': `import remote from 'provider'
specification {
  element service
  deploymentNode host {
    summary 'Host summary'
    style { shape browser; padding sm; iconPosition right }
  }
  deploymentNode environment
}
model { local = service { description 'Local description'; icon tech:postgresql } }
deployment {
  environment prod {
    host server {
      description 'Server description'
      style { size sm; textSize xl; opacity 040%; icon ./server.svg }
      instanceOf local
      instanceOf remote
      replica = instanceOf local {
        summary 'Replica summary'
        technology 'Written runtime'
        style { color amber; border solid; icon none; opacity 055%; padding md; textSize sm }
      }
    }
  }
}`,
    'provider/model.c4': `specification { element service { style { shape cylinder; border solid } } }
model { remote = service { summary 'Remote summary'; icon tech:cloudflare } }`,
  };
  const presentation = { color: 'green', size: 'lg', border: 'dashed', shape: 'rectangle', iconPosition: 'left', opacity: 37 } as const;
  const nativeProjects: Projects = {
    app: { name: 'app', styles: { defaults: { ...presentation, padding: 'xl', text: 'xs' } } },
    provider: { name: 'provider', styles: { defaults: { color: 'red' } } },
  };
  const appConfigFile = 'app/likec4.config.json';
  const fragmentFile = 'styles/deployment.json';
  const appConfig = {
    name: 'app', extends: '../styles/deployment.json', styles: { defaults: { ...presentation, text: 'xs' } },
  };
  const configs = {
    [appConfigFile]: JSON.stringify(appConfig),
    [fragmentFile]: '{styles:{defaults:{padding:"xl",text:"md"}}}',
    'provider/likec4.config.json': JSON.stringify(nativeProjects.provider),
  };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const oracle = await nativeModels(files, nativeProjects);
  const model = oracle('app');

  expect(app.project?.config.styles?.defaults).toMatchObject({ padding: 'xl', text: 'xs' });
  for (const [id, expectedPadding, expectedTextSize] of [['prod', 'xl', 'xs'], ['prod.server', 'sm', 'xl']] as const) {
    const actual = app.getDeploymentNode(id);
    const { shape, color, border, size, padding, textSize, iconPosition } = model.deployment.element(id).style;
    expect({ padding, textSize }, id).toEqual({ padding: expectedPadding, textSize: expectedTextSize });
    expect(actual?.style, id).toMatchObject({ shape, color, border, size, iconPosition, padding: expectedPadding, textSize: expectedTextSize });
  }
  const server = app.getDeploymentNode('prod.server');
  expect(server).toMatchObject({
    summary: 'Host summary', description: 'Server description',
    style: { color: 'green', opacity: '040%', icon: './server.svg' },
    fromSpecification: { style: { shape: 'browser', padding: 'sm', iconPosition: 'right' } },
  });
  expect(app.listDeploymentNodes({ parentId: 'prod' })[0]?.style).toMatchObject({ color: 'green', opacity: '040%' });
  expect(app.getDeploymentNode('prod')?.style?.opacity).toBe('37%');
  expect(model.deployment.element('prod.server').style.opacity).toBe(40);
  expect(model.deployment.element('prod.server').style.icon).toMatch(/\/app\/server\.svg$/);

  for (const [id, expectedPadding, expectedTextSize] of [
    ['prod.server.local', 'xl', 'xs'], ['prod.server.remote', 'xl', 'xs'], ['prod.server.replica', 'md', 'sm'],
  ] as const) {
    const actual = app.getDeploymentInstance(id);
    const native = model.deployment.element(id);
    const { shape, color, size, border, iconPosition, padding, textSize } = native.style;
    expect({ padding, textSize }, id).toEqual({ padding: expectedPadding, textSize: expectedTextSize });
    expect(actual?.style, id).toMatchObject({ shape, color, size, border, iconPosition, padding: expectedPadding, textSize: expectedTextSize });
    expect(actual?.technology, id).toBe(native.technology);
  }
  const local = app.getDeploymentInstance('prod.server.local');
  expect(local).toMatchObject({
    element: 'local', description: 'Local description', technology: 'Postgresql', style: { icon: 'tech:postgresql', opacity: '37%' },
  });
  expect(local?.summary).toBeUndefined();
  const remote = app.listDeploymentInstances({ element: '@provider.remote' })[0];
  expect(remote).toMatchObject({
    id: 'prod.server.remote', summary: 'Remote summary', technology: oracle('provider').element('remote').technology,
    style: { color: 'green', opacity: '37%' },
  });
  expect(remote?.description).toBeUndefined();
  const replica = app.getDeploymentInstance('prod.server.replica');
  expect(replica).toMatchObject({ summary: 'Replica summary', description: 'Local description', technology: 'Written runtime', style: { icon: 'none', opacity: '055%' } });
  expect(plainText(model.deployment.element('prod.server.replica').summary.$source ?? undefined)).toBe('Replica summary');

  const disabled = (await workspace(files, { ...nativeProjects, app: { ...nativeProjects.app, inferTechnologyFromIcon: false } })).bind('app');
  expect(disabled.getDeploymentInstance('prod.server.remote')?.technology).toBe(oracle('provider').element('remote').technology);
  expect(disabled.getDeploymentInstance('prod.server.local')?.technology).toBeUndefined();
  await expect(LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    [appConfigFile]: '{name:"app",styles:{defaults:{padding:"large"}}}',
  } })).rejects.toMatchObject({ name: 'WorkspaceConfigError', file: appConfigFile, field: 'styles.defaults.padding' });
  await expect(LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    ...configs,
    [fragmentFile]: '{styles:{defaults:{padding:"xl",text:"large"}}}',
  } })).rejects.toMatchObject({ name: 'WorkspaceConfigError', file: fragmentFile, field: 'styles.defaults.text' });
  await expect(LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    ...configs,
    [appConfigFile]: JSON.stringify({
      ...appConfig, styles: { defaults: { ...appConfig.styles.defaults, padding: 'xl', gutter: 'sm' } },
    }),
  } })).rejects.toMatchObject({ name: 'WorkspaceConfigError', file: appConfigFile, field: 'styles.defaults' });
});
