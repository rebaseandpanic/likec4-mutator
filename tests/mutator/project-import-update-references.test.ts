import { expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Workspace, type ImportPatch, type LikeC4Mutator } from '../../src/index.js';
import { linkedCatalogueReferences, nativeLogicalProjects } from '../helpers/likec4-model.js';

const a = 'app/a.c4';
const b = 'app/b.c4';
const c = 'app/c.c4';
const shared = 'shared/references.c4';
const p = 'p/model.c4';
const q = 'q/model.c4';
const r = 'r/model.c4';
const importP = "import remote from 'p'";
const importQ = "import remote from 'q'";
const specification = 'specification { element service deploymentNode zone tag active tag gained }\n';
const appModel = specification + 'model { client = service }\n';
const roots = specification + 'model { remote = service { backend = service { api = service } leaf = service } spare = service renamed = service ghost = service { x = service } api = service }\n';
const sources = { [a]: importP + '\n' + appModel, [p]: roots, [q]: roots, [r]: roots };
const names = ['app', 'p', 'q', 'r', 'guest'];

function projects(files: Record<string, string>) {
  return names.filter(name => Object.keys(files).some(file => file.startsWith(name + '/'))).map(name => {
    const members = Object.keys(files).filter(file => file.startsWith(name + '/'));
    const config = name === 'app' || name === 'guest' ? { name, include: { paths: ['../shared'] } } : { name };
    if (config.include && shared in files) members.push(shared);
    return { root: name, config, members };
  });
}

async function bind(files: Record<string, string>) {
  const configs = Object.fromEntries(projects(files).map(({ root, config }) => [root + '/likec4.config.json', JSON.stringify(config)]));
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
}

function address(app: LikeC4Mutator, file = a, name = 'remote') {
  const entry = app.listImports().filter(declaration => declaration.file === file).flatMap(declaration => declaration.items)
    .find(item => item.name === name);
  expect(entry).toBeDefined();
  return { address: entry!.address };
}

function location(files: Record<string, string>, file: string, text: string) {
  const source = files[file]!;
  const i = source.indexOf(text);
  expect(i).toBeGreaterThanOrEqual(0);
  return { project: 'app', file, line: source.slice(0, i).split('\n').length, column: i - source.lastIndexOf('\n', i - 1) };
}

function denied(app: LikeC4Mutator, patch: ImportPatch, field: string, related?: ReturnType<typeof location>) {
  const original = app.serialize();
  expect(() => app.updateImport(address(app), patch)).toThrow(expect.objectContaining({
    name: InvalidWriteError.name, field, ...(related && { related: [expect.objectContaining(related)] }),
  }));
  expect(app.serialize()).toEqual(original);
}

const native = (files: Record<string, string>, configuredProjects = projects(files)) => linkedCatalogueReferences(files, {
  configuredProjects, declarationLocations: true, viewDeclarationLocations: true,
  importLocations: true, deploymentPathLocations: true, globalReferences: true,
});

it.each([false, true])('row 17 keeps spelling, physical targets and import occurrence through every route (split: %s)', async split => {
  const originalImport = split ? "import remote, spare from 'p'" : importP;
  const newImport = split ? "import spare from 'p'\n" + importQ : importQ;
  const body = appModel + 'model { client -> remote.api }\n' +
    'deployment { zone prod { deployed = instanceOf remote } }\n' +
    'global { predicateGroup example { include remote.api } style accent remote.api { color amber } }\n' +
    "views { view base of remote { include api } style remote.api { color amber }\n" +
    "  dynamic view flow { opt 'call' { client -> remote.api } } }\n";
  const second = 'views { view child extends base { include api } }\ndeployment { zone origin origin -> prod.deployed.api }\n';
  const before = { ...sources, [a]: originalImport + '\n' + body, [b]: second };
  const expected = { ...before, [a]: newImport + '\n' + body };
  const app = await bind(before);
  const previous = await native(before);
  expect(app.updateImport(address(app), { project: 'q' })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual(expected);
  const current = await native(app.serialize());
  const routes = [
    [a, 'relationship-endpoint', 'remote.api'], [a, 'view-of', 'remote'], [a, 'instance-of', 'remote'],
    [a, 'predicate-item', 'remote.api'], [a, 'style-target', 'remote.api'], [a, 'step-endpoint', 'remote.api'],
    [a, 'predicate-item', 'api'], [b, 'predicate-item', 'api'], [b, 'deployment-relationship-endpoint', 'prod.deployed.api'],
  ] as const;
  for (const [file, role, text] of routes) {
    const matches = (entry: typeof current[number]) => entry.file === file && entry.role === role && entry.text === text;
    const linked = current.filter(matches);
    expect(linked).toHaveLength(file === a && role === 'style-target' ? 2 : 1);
    const fqn = text === 'remote' ? 'remote' : 'remote.backend.api';
    const astOffset = (code: string) => code.indexOf(fqn === 'remote' ? 'remote = service' : 'api = service');
    const original = previous.filter(matches);
    expect(original).toHaveLength(linked.length);
    for (const ref of original) expect(ref.declaration).toEqual({ file: p, offset: astOffset(roots) });
    for (const ref of linked) {
      expect(ref.declaration).toEqual({ file: q, offset: astOffset(roots) });
      if (text.startsWith('remote')) {
        expect(ref.importSite).toEqual({ file: a, offset: newImport.lastIndexOf('remote') });
      }
    }
  }
  const extendsRef = current.find(ref => ref.file === b && ref.role === 'view-extends' && ref.text === 'base');
  expect(extendsRef?.declaration).toEqual({ file: a, offset: expected[a].indexOf('view base') });
  const deployment = current.find(ref => ref.file === b && ref.text === 'prod.deployed.api');
  expect(deployment).toMatchObject({ target: { deployment: 'prod.deployed', element: 'remote.backend.api' } });
  expect(deployment?.deploymentPath?.[1]).toEqual({ file: a, offset: expected[a].indexOf('deployed = instanceOf') });
});

it.each([
  ['direct', 'model { client -> remote.leaf }\n', '', a, 'remote.leaf'],
  ['inherited', 'views { view base of remote { include * } }\n', 'views { view child extends base { include leaf } }\n', b, 'leaf'],
  ['deployed', 'deployment { zone prod { deployed = instanceOf remote } }\n', 'deployment { zone origin origin -> prod.deployed.leaf }\n', b, 'prod.deployed.leaf'],
  ['relative branch', 'model { client -> remote.api }\n', '', a, 'remote.api'],
] as const)('row 18 refuses a missing descendant or changed relative branch through %s', async (_route, first, second, file, text) => {
  const candidate = specification + 'model { remote = service { api = service backend = service { api = service } } }\n';
  const files = { ...sources, [a]: sources[a] + first, [b]: second, [q]: candidate };
  denied(await bind(files), { project: 'q' }, 'patch.project', location(files, file, text));
});

it('row 19 refuses capture of a dangling or ambiguous reference', async () => {
  const dangling = { ...sources, [a]: sources[a] + 'model { client -> ghost.x }\n' };
  denied(await bind(dangling), { name: 'ghost' }, 'patch.name', location(dangling, a, 'ghost.x'));
  const prefix = importP + '\n' + importQ + '\n' + appModel;
  const ambiguous = { ...sources, [a]: prefix + 'model { client -> remote.leaf }\n' };
  denied(await bind(ambiguous), { name: 'renamed' }, 'patch.name', location(ambiguous, a, 'remote.leaf'));
  const noConsumers = await bind({ ...sources, [a]: prefix });
  denied(noConsumers, { project: 'r' }, 'patch.project');
  expect(noConsumers.updateImport(address(noConsumers), { name: 'renamed' })).toEqual({ changedFiles: [a] });
  expect(noConsumers.listImports().map(declaration => declaration.items[0]?.target?.fqn)).toEqual(['@p.renamed', '@q.remote']);
});

it.each([false, true])('row 19 refuses a view binding shifting to a different occurrence or local name (%s)', async useImport => {
  const first = sources[a] + 'views { view base of remote { include * } }\n';
  const second = (useImport ? "import api from 'r'\n" : 'model { api = service }\n') + 'views { view child extends base { include api } }\n';
  const files = { ...sources, [a]: first, [b]: second, [q]: specification + 'model { remote = service }\n' };
  const ref = (entry: Awaited<ReturnType<typeof native>>[number]) => entry.file === b && entry.role === 'predicate-item';
  expect((await native(files)).find(ref)).toMatchObject({ target: { model: 'remote.backend.api' }, declaration: { file: p } });
  expect((await native({ ...files, [a]: first.replace(importP, importQ) })).find(ref))
    .toMatchObject({ target: { model: 'api' }, declaration: { file: useImport ? r : b } });
  const site = location(files, b, 'include api');
  denied(await bind(files), { project: 'q' }, 'patch.project', { ...site, column: site.column + 'include '.length });
});

it('row 19 refuses activation of a dangling view reference through a local root', async () => {
  const files = {
    ...sources,
    [a]: sources[a] + 'model { api = service { leaf = service } }\nviews { view page of remote { include api.leaf } }\n',
    [p]: specification + 'model { remote = service { api = service } }\n',
    [q]: specification + 'model { remote = service }\n',
  };
  const proposed = { ...files, [a]: files[a].replace(importP, importQ) };
  const reference = (entries: Awaited<ReturnType<typeof native>>) =>
    entries.filter(ref => ref.file === a && ref.role === 'predicate-item' && ref.text === 'api.leaf');
  const before = reference(await native(files));
  const after = reference(await native(proposed));
  expect(before).toHaveLength(1);
  expect(before[0]?.target).toBeNull();
  expect(after).toHaveLength(1);
  expect(after[0]).toMatchObject({
    target: { model: 'api.leaf' }, declaration: { file: a, offset: proposed[a].indexOf('leaf = service') },
  });
  expect(after[0]?.importSite).toBeUndefined();
  denied(await bind(files), { project: 'q' }, 'patch.project', location(files, a, 'api.leaf'));
});

it.each(["import remote from 'missing'", "import unknown from 'p'"])('row 19 replaces an unresolved occurrence, case %#', async declaration => {
  const app = await bind({ ...sources, [a]: declaration + '\n' + appModel });
  const item = app.listImports()[0]!.items[0]!;
  expect(item.target).toBeNull();
  expect(app.updateImport({ address: item.address }, { project: 'q', name: 'remote' })).toEqual({ changedFiles: [a] });
  expect(app.listImports()[0]?.items[0]?.target?.fqn).toBe('@q.remote');
});

it('row 19 keeps local references when replacing a shadowed occurrence', async () => {
  const files = { ...sources, [a]: sources[a] + 'model { remote = service client -> remote }\n' };
  const app = await bind(files);
  const linked = async (source: Record<string, string>) =>
    (await native(source)).find(ref => ref.role === 'relationship-endpoint' && ref.text === 'remote');
  expect(await linked(files)).toMatchObject({ target: { model: 'remote' }, declaration: { file: a } });
  expect(app.updateImport(address(app), { project: 'q' })).toEqual({ changedFiles: [a] });
  expect(await linked(app.serialize())).toEqual(await linked(files));
});

it('row 19 keeps a view predicate bound to a child of a duplicated local scope', async () => {
  const body = specification + 'views { view page of box { include remote.api } }\n';
  const files = {
    [a]: importP + '\n' + body,
    [b]: 'model { box = service }\n',
    [c]: 'model { box = service { remote = service { api = service } } }\n',
    [p]: specification + 'model { remote = service { backend = service { api = service } } }\n',
    [q]: specification + 'model { remote = service { api = service } }\n',
  };
  const expected = { ...files, [a]: importQ + '\n' + body };
  for (const source of [files, expected]) {
    const refs = (await native(source)).filter(ref => ref.file === a && ref.role === 'predicate-item' && ref.text === 'remote.api');
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({
      target: { model: 'box.remote.api' }, declaration: { file: c, offset: files[c].indexOf('api = service') },
    });
    expect(refs[0]?.importSite).toBeUndefined();
  }
  const app = await bind(files);
  expect(app.updateImport({ project: 'p', name: 'remote' }, { project: 'q' })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual(expected);
});

it.each([{ name: 'renamed' }, { project: 'q', name: 'renamed' }])('row 20 refuses changing a name with live references, case %#', async patch => {
  const files = { ...sources, [a]: sources[a] + 'model { client -> remote.leaf }\n' };
  denied(await bind(files), patch, 'patch.name', location(files, a, 'remote.leaf'));
  const unused = await bind(sources);
  expect(unused.updateImport(address(unused), patch)).toEqual({ changedFiles: [a] });
});

it('row 22 changes only the selected file binding and refuses writes to a shared contribution', async () => {
  const files = {
    ...sources, [a]: sources[a] + 'model { client -> remote.leaf }\n',
    [b]: "import remote from 'r'\nmodel { client -> remote.leaf }\n",
    [shared]: "import remote from 'r'\nmodel { peer = service peer -> remote.leaf }\n",
    'guest/main.c4': specification,
  };
  const app = await bind(files);
  const current = await native(files);
  expect(app.updateImport(address(app), { project: 'q' })).toEqual({ changedFiles: [a] });
  const after = await native(app.serialize());
  const endpoint = (entries: typeof after, file: string) => entries.find(ref => ref.file === file && ref.text === 'remote.leaf');
  expect(endpoint(current, a)).toMatchObject({ declaration: { file: p } });
  expect(endpoint(after, a)).toMatchObject({ declaration: { file: q } });
  expect(endpoint(after, b)).toEqual(endpoint(current, b));
  expect(endpoint(after, b)).toMatchObject({ declaration: { file: r }, importSite: { file: b } });
  const checkSharedBindings = async (source: Record<string, string>) => {
    for (const consumer of ['app', 'guest']) {
      const projection = projects(source).filter(({ root }) => root === consumer || root === 'p' || root === 'q' || root === 'r');
      const members = new Set(projection.flatMap(({ members }) => members));
      const sourcesInProjection = Object.fromEntries(Object.entries(source).filter(([file]) => members.has(file)));
      const refs = (await native(sourcesInProjection, projection)).filter(ref =>
        ref.file === shared && ref.role === 'relationship-endpoint' && ref.text === 'remote.leaf');
      expect(refs, consumer).toHaveLength(1);
      expect(refs[0], consumer).toMatchObject({
        target: { model: 'remote.leaf' },
        declaration: { file: r, offset: roots.indexOf('leaf = service') },
        importSite: { file: shared, offset: 'import '.length },
      });
    }
  };
  for (const [selector, field] of [
    [address(app, shared), 'address'], [{ project: 'r', name: 'remote', file: shared }, 'file'],
  ] as const) {
    const original = app.serialize();
    await checkSharedBindings(original);
    expect(() => app.updateImport(selector, { project: 'q' })).toThrow(expect.objectContaining({ name: InvalidWriteError.name, field }));
    expect(app.serialize()).toEqual(original);
    await checkSharedBindings(app.serialize());
  }
});

const extend = (project: string, tags: string) =>
  "import remote from '" + project + "'\nmodel { extend client -> remote { " + tags + ' } }\n';

async function relationTags(files: Record<string, string>) {
  const native = await nativeLogicalProjects(files, projects(files));
  expect(native.app?.relations).toHaveLength(1);
  const relation = native.app!.relations[0]!;
  expect(relation).toMatchObject({ file: a, offset: files[a]!.indexOf('client -> remote') });
  return relation.tags ?? [];
}

it.each([
  ['loss', ['p'], ['active'], []], ['gain', ['q'], [], ['gained']],
  ['one loss and one gain', ['p', 'q'], ['active'], ['gained']],
  ['loss with a duplicated client root', ['p'], ['active'], []],
] as const)('row 23 refuses %s of an unchanged extension', async (kind, providers, oldTags, newTags) => {
  const files: Record<string, string> = {
    ...sources, [a]: sources[a] + 'model { client -> remote }\n',
    [b]: extend(providers[0]!, providers[0] === 'p' ? '#active' : '#gained'),
  };
  if (providers.length > 1) files[c] = extend(providers[1]!, '#gained');
  if (kind === 'loss with a duplicated client root') files['app/z.c4'] = 'model { client = service }\n';
  const expected = { ...files, [a]: files[a]!.replace(importP, importQ) };
  expect(await relationTags(files)).toEqual(oldTags);
  expect(await relationTags(expected)).toEqual(newTags);
  denied(await bind(files), { project: 'q' }, 'patch.project', location(files, b, 'extend client'));
});

it.each([false, true])('row 24 counts only effective contributions (declared tag: %s)', async active => {
  const files = { ...sources, [a]: sources[a] + 'model { client -> remote }\n', [b]: extend('p', active ? '#missing #active' : '#missing') };
  const expected = { ...files, [a]: files[a].replace(importP, importQ) };
  expect(await relationTags(files)).toEqual(active ? ['active'] : []);
  expect(await relationTags(expected)).toEqual([]);
  const app = await bind(files);
  if (active) denied(app, { project: 'q' }, 'patch.project', location(files, b, 'extend client'));
  else {
    expect(app.updateImport(address(app), { project: 'q' })).toEqual({ changedFiles: [a] });
    expect(app.serialize()).toEqual(expected);
  }
});

it.each([
  ['', {}], ["metadata { owner 'ops' }", { owner: 'ops' }],
] as const)('row 24 distinguishes empty and metadata-only extensions, case %#', async (body, metadata) => {
  const files = { ...sources, [a]: sources[a] + 'model { client -> remote }\n', [b]: extend('p', body) };
  const expected = { ...files, [a]: files[a].replace(importP, importQ) };
  for (const [text, expectedMetadata] of [[files, metadata], [expected, {}]] as const) {
    const { app } = await nativeLogicalProjects(text, projects(text));
    expect(app?.relations).toHaveLength(1);
    expect(app?.relations[0]?.metadata ?? {}).toEqual(expectedMetadata);
  }
  const app = await bind(files);
  if (body) denied(app, { project: 'q' }, 'patch.project', location(files, b, 'extend client'));
  else {
    expect(app.updateImport(address(app), { project: 'q' })).toEqual({ changedFiles: [a] });
    expect(app.serialize()).toEqual(expected);
  }
});

it('row 24 retains a nonempty unchanged contribution when its receiver moves within the edited file', async () => {
  const body = appModel + 'model { client -> spare }\n';
  const files = {
    ...sources, [a]: "import remote, spare from 'p'\n" + body,
    [b]: "import spare from 'p'\nmodel { extend client -> spare { #active } }\n",
  };
  const expected = { ...files, [a]: "import spare from 'p'\nimport remote from 'q'\n" + body };
  for (const source of [files, expected]) {
    const { app } = await nativeLogicalProjects(source, projects(source));
    expect(app?.relations).toHaveLength(1);
    expect(app?.relations[0]).toMatchObject({ file: a, offset: source[a].indexOf('client -> spare'), tags: ['active'] });
  }
  const app = await bind(files);
  expect(app.updateImport(address(app), { project: 'q' })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual(expected);
});

it.each(['client -> remote', 'remote -> client'])('row 24 permits a contribution whose %s endpoints follow the replaced occurrence', async endpoints => {
  const relation = '\nmodel { ' + endpoints + ' }\n';
  const files = {
    ...sources, [a]: sources[a] + 'model { extend ' + endpoints + ' { #active } }\n',
    [b]: importP + relation, [c]: importQ + relation,
  };
  const expected = { ...files, [a]: files[a].replace(importP, importQ) };
  const receivers = async (source: Record<string, string>) => {
    const { app } = await nativeLogicalProjects(source, projects(source));
    expect(app?.relations).toHaveLength(2);
    return app!.relations.filter(relation => relation.tags?.includes('active')).map(({ file, offset }) => ({ file, offset }));
  };
  expect(await receivers(files)).toEqual([{ file: b, offset: files[b].indexOf(endpoints) }]);
  expect(await receivers(expected)).toEqual([{ file: c, offset: files[c].indexOf(endpoints) }]);
  const block = (entry: Awaited<ReturnType<typeof native>>[number]) => entry.role === 'extend-relationship-endpoint' && entry.text === 'remote';
  expect((await native(files)).find(block)).toMatchObject({ declaration: { file: p } });
  expect((await native(expected)).find(block)).toMatchObject({ declaration: { file: q } });
  const app = await bind(files);
  expect(app.updateImport(address(app), { project: 'q' })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual(expected);
});

it.each(['missing -> client', 'client -> missing'])('row 24 preserves an independent unresolved extension %s', async endpoints => {
  const files = { ...sources, [b]: 'model { extend ' + endpoints + ' { #active } }\n' };
  const expected = { ...files, [a]: sources[a].replace(importP, importQ) };
  for (const source of [files, expected]) {
    const refs = (await native(source)).filter(ref =>
      ref.file === b && ref.role === 'extend-relationship-endpoint' && ref.text === 'missing');
    expect(refs).toHaveLength(1);
    expect(refs[0]?.target).toBeNull();
  }
  const app = await bind(files);
  expect(app.updateImport(address(app), { project: 'q' })).toEqual({ changedFiles: [a] });
  expect(app.serialize()).toEqual(expected);
});

it.each([false, true])('row 25 refreshes reads and retains remaining contributions (%s)', async remaining => {
  const files = { ...sources, [a]: sources[a] + "import spare from 'p'\n", [b]: remaining ? importP + '\n' : '' };
  const app = await bind(files);
  const original = address(app);
  const spare = address(app, a, 'spare');
  const other = remaining ? address(app, b) : undefined;
  expect(app.updateImport(original, { project: 'q', name: 'renamed' })).toEqual({ changedFiles: [a] });
  const replaced = address(app, a, 'renamed').address;
  expect(replaced.fingerprint).not.toBe(original.address.fingerprint);
  expect(replaced.offset).toBe('import '.length);
  expect(address(app, a, 'spare').address).toMatchObject({ offset: spare.address.offset + 1, fingerprint: replaced.fingerprint });
  expect(app.getElement('@q.renamed')?.importedFrom).toMatchObject({
    project: 'q', file: q, localFqn: 'renamed', imports: [expect.objectContaining({ address: replaced })],
  });
  if (remaining) {
    expect(address(app, b)).toEqual(other);
    expect(app.getElement('@p.remote')?.importedFrom?.imports).toMatchObject([other]);
  } else expect(app.getElement('@p.remote')).toBeNull();
});

it('row 52 refuses loss of a linked path under a duplicated local root', async () => {
  const files = {
    ...sources, [a]: sources[a] + 'views { view page of remote { include api.leaf } }\n',
    [b]: 'model { api = service }\n', [c]: 'model { api = service { leaf = service } }\n',
    [p]: specification + 'model { remote = service }\n', [q]: specification + 'model { remote = service { api = service } }\n',
  };
  const predicate = (ref: Awaited<ReturnType<typeof native>>[number]) => ref.file === a && ref.text === 'api.leaf';
  expect((await native(files)).find(predicate)).toMatchObject({ target: { model: 'api.leaf' }, declaration: { file: c } });
  expect((await native({ ...files, [a]: files[a].replace(importP, importQ) })).find(predicate)).toMatchObject({ target: null });
  denied(await bind(files), { project: 'q' }, 'patch.project', location(files, a, 'api.leaf'));
});

it.each([
  'global { predicateGroup example { include remote.leaf } }\n',
  'global { style accent remote.leaf { color amber } }\n',
  'views { style remote.leaf { color amber } }\n',
  "views { dynamic view flow { opt 'call' { client -> remote.leaf } } }\n",
])('row 53 reports a lost descendant at its written reference, case %#', async tail => {
  const files = { ...sources, [a]: sources[a] + tail, [q]: specification + 'model { remote = service }\n' };
  const reference = (ref: Awaited<ReturnType<typeof native>>[number]) => ref.file === a && ref.text === 'remote.leaf';
  expect((await native(files)).find(reference)).toMatchObject({ target: { model: 'remote.leaf' }, declaration: { file: p } });
  expect((await native({ ...files, [a]: files[a].replace(importP, importQ) })).find(reference)).toMatchObject({ target: null });
  denied(await bind(files), { project: 'q' }, 'patch.project', location(files, a, 'remote.leaf'));
});
