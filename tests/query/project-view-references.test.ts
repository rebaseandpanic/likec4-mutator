import { expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { linkedCatalogueReferences } from '../helpers/likec4-model.js';

it('R03 resolves view frames, globals and nested chain endpoints where they are written', async () => {
  const files = {
    'provider/model.c4': `specification { element service }
model {
  remote = service { api = service; db = service; scope = service { leaf = service } }
  near = service
}`,
    'app/main.c4': `specification {
  element service
  deploymentNode zone
}
model { client = service }
deployment { zone near }`,
    'app/framed.c4': `import remote from 'provider'
views {
  view context of remote {
    include api
    style remote.db { color amber }
    rank same { api, db }
  }
  view nestedContext of remote.scope { include leaf }
  dynamic view flow {
    opt 'call' {
      client -> remote.api -> remote.db
    }
  }
  style remote.api { color secondary }
}
`,
    'app/globals.c4': `import { remote, near } from 'provider'
global {
  predicateGroup shared { include remote.api }
  style emphasis remote.db { color amber }
  style nodePriority near { color amber }
}
`,
    'app/consumer.c4': `views {
  view fromParent extends context { include api }
  view consumer {
    global predicate shared
    global style emphasis
    include remote.api
  }
}
`,
    'app/inherited.c4': `import remote from 'provider'
views { view inherited extends context { include api, remote.db } }
`,
  };
  const configs = {
    'app/likec4.config.json': '{name:"app"}',
    'provider/likec4.config.json': '{name:"provider"}',
  };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const element = (text: string, target: string | { model: string } | null) => ({ type: 'element', ref: { text, target } });
  expect(app.getView('context')).toMatchObject({
    of: { text: 'remote', target: '@provider.remote' },
    rules: [
      { kind: 'include', items: [{ expression: element('api', '@provider.remote.api') }] },
      { kind: 'style', targets: [{ expression: element('remote.db', '@provider.remote.db') }] },
      { kind: 'rank', targets: [{ expression: element('api', '@provider.remote.api') }, { expression: element('db', '@provider.remote.db') }] },
    ],
  });
  expect(app.getView('fromParent')).toMatchObject({
    extends: { text: 'context', target: 'context' },
    rules: [{ items: [{ expression: element('api', '@provider.remote.api') }] }],
  });
  expect(app.getView('consumer')?.rules).toMatchObject([
    { global: { text: 'shared', target: { type: 'predicateGroup', name: 'shared' } } },
    { global: { text: 'emphasis', target: { type: 'style', name: 'emphasis' } } },
    { items: [{ expression: element('remote.api', null) }] },
  ]);
  const globals = app.getGlobals();
  expect(globals.predicateGroups[0]).toMatchObject({ file: 'app/globals.c4', predicates: [{ items: [{
    expression: element('remote.api', { model: '@provider.remote.api' }),
  }] }] });
  expect(globals.styles[0]).toMatchObject({ targets: [{ expression: element('remote.db', { model: '@provider.remote.db' }) }] });
  expect(globals.styles[1]).toMatchObject({ targets: [{ expression: { ref: { text: 'near', target: { deployment: 'near' } } } }] });
  expect(app.listViewsBlocks({ file: 'app/framed.c4' })[0]?.styles).toMatchObject([
    { targets: [{ expression: element('remote.api', { model: '@provider.remote.api' }) }] },
  ]);
  expect(app.listViews({ type: 'dynamic', file: 'app/framed.c4' }).map(view => view.id)).toEqual(['flow']);
  expect(app.getView('flow')?.steps).toMatchObject([{
    keyword: 'opt', inModel: true, flow: { statements: [{ segments: [
      { source: { text: 'client', target: 'client' }, target: { text: 'remote.api', target: '@provider.remote.api' } },
      { source: { text: 'remote.api', target: '@provider.remote.api' }, target: { text: 'remote.db', target: '@provider.remote.db' } },
    ] }] },
  }]);

  const links = await linkedCatalogueReferences(files, { projects: ['app', 'provider'], globalReferences: true });
  const target = (file: string, text: string) => links.find(link => link.file === file && link.text === text)?.target;
  expect(target('app/framed.c4', 'remote.db')).toEqual({ model: 'remote.db' });
  expect(target('app/globals.c4', 'remote.api')).toEqual({ model: 'remote.api' });
  expect(links.find(link => link.file === 'app/globals.c4' && link.text === 'near' && !link.unmodelled)?.target).toEqual({ deployment: 'near' });
  expect(target('app/consumer.c4', 'api')).toEqual({ model: 'remote.api' });
  expect(target('app/consumer.c4', 'remote.api')).toBeNull();

  const inheritedFile = 'app/inherited.c4';
  const inheritedRules = [{ items: [
    { expression: element('api', '@provider.remote.api') },
    { expression: element('remote.db', '@provider.remote.db') },
  ] }];
  expect(app.getView('inherited')?.rules).toMatchObject(inheritedRules);
  const redundantImport = app.listImports().find(entry => entry.file === inheritedFile)!.items[0]!;
  expect(app.removeImport({ address: redundantImport.address })).toEqual({ changedFiles: [inheritedFile] });
  expect(app.listImports().filter(entry => entry.file === inheritedFile)).toEqual([]);
  expect(app.getView('inherited')?.rules).toMatchObject(inheritedRules);
  expect(app.serialize()['app/framed.c4']).toBe(files['app/framed.c4']);

  const ambiguousFile = 'app/ambiguous.c4';
  const ambiguousSources = {
    ...files,
    [ambiguousFile]: `import remote from 'provider'
import remote from 'provider'
views { view nestedChild extends nestedContext { include remote.scope.leaf } }
`,
  };
  const ambiguous = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: ambiguousSources, configs })).bind('app');
  expect(ambiguous.getView('nestedChild')?.rules).toMatchObject([{ items: [
    { expression: element('remote.scope.leaf', null) },
  ] }]);
  const duplicateImport = ambiguous.listImports().find(entry => entry.file === ambiguousFile)!.items[0]!;
  expect(() => ambiguous.removeImport({ address: duplicateImport.address })).toThrow(expect.objectContaining({
    name: 'InvalidWriteError', field: 'address',
    related: [expect.objectContaining({ file: ambiguousFile, line: 3, project: 'app' })],
  }));
  expect(ambiguous.serialize()).toEqual(ambiguousSources);
});
