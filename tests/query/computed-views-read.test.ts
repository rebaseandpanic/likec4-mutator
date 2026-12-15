/**
 * The generated-view reads `listComputedViews` and `getComputedView`
 * (lc4m-59 US-7, contract "Generated views", SC-007 for the reads; rows
 * R057–R064 of the lc4m-59 test matrix).
 *
 * Expected sides: the literal sets the spec and the verified native facts of
 * the test plan give, each also compared with the native oracle
 * {@link nativeGeneratedViews} (the views without `docUri` of LikeC4's
 * joined model data of the same project) and, on successful builds of the
 * bound path, with the public `parseModel` views without `docUri`.
 */
import { describe, expect, it } from 'vitest';
import { GeneratedViewsUnavailableError, InvalidWriteError, LikeC4Mutator, LikeC4Workspace, ViewIdentityError, type ComputedViewInfo } from '../../src/index.js';
import { nativeGeneratedViews, parsedViews, publicParsedGeneratedViews, type NativeGeneratedViewsOptions } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const SP = 'specification { element system }\n';
const S = SP + 'model { app = system }\n';
const BAD_COLOUR = 'specification {\n  color broken #1' + '0'.repeat(100) + '\n}\n';
const GOOD_COLOUR = 'specification {\n  color broken #ff0000\n}\n';

const INDEX: ComputedViewInfo = { id: 'index', type: 'element', title: 'Landscape view', provenance: { kind: 'generated-index' } };

function implicit(id: string, element: string, title: string): ComputedViewInfo {
  return { id, type: 'element', title, provenance: { kind: 'implicit', element } };
}

/** A read result in the oracle's form. */
function asNative(views: readonly ComputedViewInfo[]) {
  return views.map(({ id, title, provenance }) => ({ id, title, ...(provenance.kind === 'implicit' && { viewOf: provenance.element }) }));
}

/** A workspace of projects, each a folder with `likec4.config.json` and its sources. */
interface ProjectFixture {
  name: string;
  implicitViews?: boolean;
  files: Files;
}

async function workspace(projects: readonly ProjectFixture[]) {
  const files: Files = {};
  const configs: Files = {};
  for (const project of projects) {
    configs[`${project.name}/likec4.config.json`] = JSON.stringify({ name: project.name, ...(project.implicitViews !== undefined && { implicitViews: project.implicitViews }) });
    for (const [file, source] of Object.entries(project.files)) files[`${project.name}/${file}`] = source;
  }
  const loaded = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const oracle = (select: string): NativeGeneratedViewsOptions => ({
    select,
    configuredProjects: projects.map(project => ({
      root: project.name,
      config: { name: project.name, ...(project.implicitViews !== undefined && { implicitViews: project.implicitViews }) },
    })),
  });
  return { loaded, files, oracle };
}

/** Assert that `views` is the oracle's `views` outcome for the same project. */
async function expectNative(views: readonly ComputedViewInfo[], files: Files, options: NativeGeneratedViewsOptions = {}) {
  expect(await nativeGeneratedViews(files, options)).toEqual({ kind: 'views', views: asNative(views) });
}

describe('flat read (R057)', SLOW, () => {
  it('lists only the generated index, with no source keys and no implicit views', async () => {
    const files = { 'a.c4': SP + 'model {\n  app = system\n  other = system\n}\nviews {\n  view v of app { include * }\n}\n' };
    const views = await LikeC4Mutator.fromFiles(files).listComputedViews();
    expect(views).toEqual([INDEX]);
    expect(Object.keys(views[0]!).sort()).toEqual(['id', 'provenance', 'title', 'type']);
    await expectNative(views, files);
  });

  it('lists nothing when a full authored index is declared', async () => {
    const files = { 'a.c4': S + 'views {\n  view index { include * }\n}\n' };
    const views = await LikeC4Mutator.fromFiles(files).listComputedViews();
    expect(views).toEqual([]);
    await expectNative(views, files);
  });
});

describe('bound read with implicitViews (R058)', SLOW, () => {
  const APP = SP + "import p from 'provider'\nmodel {\n  app = system\n  a = system 'Alpha' {\n    b = system\n    c = system {\n      d = system\n    }\n  }\n  a_b = system\n  x = system\n}\nviews {\n  view __app { include * }\n  view detail of x { include * }\n}\n";
  const PROVIDER = SP + 'model {\n  p = system\n}\n';

  it('lists index and the implicit views in joined order, skipping a viewOf, an imported element and a taken id', async () => {
    const { loaded, files, oracle } = await workspace([
      { name: 'app', implicitViews: true, files: { 'm.c4': APP } },
      { name: 'provider', files: { 'p.c4': PROVIDER } },
    ]);
    const views = await loaded.bind('app').listComputedViews();
    expect(views).toEqual([
      INDEX,
      implicit('__a', 'a', 'Auto / Alpha'),
      implicit('__a_b', 'a_b', 'Auto / a_b'),
      implicit('__a_c', 'a.c', 'Auto / c'),
      implicit('__a_c_d', 'a.c.d', 'Auto / d'),
    ]);
    await expectNative(views, files, oracle('app'));
    expect(await publicParsedGeneratedViews(files, oracle('app'))).toEqual(asNative(views));
  });

  it('gives __a_b to a.b when a_b is the of of an authored view', async () => {
    const source = SP + 'model {\n  a = system { b = system }\n  a_b = system\n}\nviews {\n  view x of a_b { include * }\n}\n';
    const { loaded, files, oracle } = await workspace([{ name: 'app', implicitViews: true, files: { 'm.c4': source } }]);
    const views = await loaded.bind('app').listComputedViews();
    expect(views).toEqual([INDEX, implicit('__a', 'a', 'Auto / a'), implicit('__a_b', 'a.b', 'Auto / b')]);
    await expectNative(views, files, oracle('app'));
    expect(await publicParsedGeneratedViews(files, oracle('app'))).toEqual(asNative(views));
  });
});

describe('project selection and empty projects (R059)', SLOW, () => {
  it('reads the bound project only, and lists nothing for a project or a flat mutator without files', async () => {
    const { loaded, files, oracle } = await workspace([
      { name: 'app', implicitViews: true, files: { 'm.c4': SP + 'model {\n  a = system\n  b = system\n}\n' } },
      { name: 'provider', files: { 'p.c4': SP + 'model {\n  p = system\n}\nviews {\n  view index { include * }\n}\n' } },
      { name: 'empty', files: {} },
    ]);
    const app = await loaded.bind('app').listComputedViews();
    expect(app).toEqual([INDEX, implicit('__a', 'a', 'Auto / a'), implicit('__b', 'b', 'Auto / b')]);
    await expectNative(app, files, oracle('app'));
    const provider = await loaded.bind('provider').listComputedViews();
    expect(provider).toEqual([]);
    await expectNative(provider, files, oracle('provider'));

    expect(await loaded.bind('empty').listComputedViews()).toEqual([]);
    expect(await nativeGeneratedViews(files, oracle('empty'))).toEqual({ kind: 'no-documents' });
    expect(await LikeC4Mutator.fromFiles({}).listComputedViews()).toEqual([]);

    // Without documents LikeC4 generates no index: a write by it is the released "no such view".
    for (const empty of [loaded.bind('empty'), LikeC4Mutator.fromFiles({})]) {
      let error: unknown;
      try {
        empty.removeView('index');
      } catch (thrown) {
        error = thrown;
      }
      expect(error).toBeInstanceOf(InvalidWriteError);
      expect(error).not.toBeInstanceOf(ViewIdentityError);
      expect(error).toMatchObject({ field: 'id' });
      expect(error).not.toHaveProperty('reason');
    }
  });
});

describe('suppression and drop cases (R060)', SLOW, () => {
  it.each([
    { name: '(a) a bodyless view index', views: 'views {\n  view index\n}\n' },
    { name: '(b) index extends a missing parent', views: 'views {\n  view index extends missing { include * }\n}\n' },
    { name: '(d) a bodyless dynamic view index', views: 'views {\n  dynamic view index\n}\n' },
    { name: '(e) a bodyless deployment view index', views: 'views {\n  deployment view index\n}\n' },
  ])('$name leaves the generated index listed', async ({ views: declared }) => {
    const files = { 'a.c4': S + declared };
    const mutator = LikeC4Mutator.fromFiles(files);
    const views = await mutator.listComputedViews();
    expect(views).toEqual([INDEX]);
    await expectNative(views, files);
    expect(mutator.listViews().map(view => view.id)).toEqual(['index']);
    expect(mutator.getView('index')).toMatchObject({ id: 'index', file: 'a.c4' });
  });

  it('(c) index extends a bodyless parent leaves no index, and the single read is null', async () => {
    const files = { 'a.c4': S + 'views {\n  view parent\n  view index extends parent { include * }\n}\n' };
    const mutator = LikeC4Mutator.fromFiles(files);
    const views = await mutator.listComputedViews();
    expect(views).toEqual([]);
    await expectNative(views, files);
    expect(await mutator.getComputedView('index')).toBeNull();
    expect(mutator.listViews().map(view => view.id)).toEqual(['parent', 'index']);
    expect(mutator.getView('index')).toMatchObject({ id: 'index', extends: { text: 'parent' } });
  });

  it.each([
    { name: '(f) a bodyless dynamic view __app', views: 'views {\n  dynamic view __app\n}\n', authored: '__app' },
    { name: '(g) a bodyless view of app', views: 'views {\n  view detail of app\n}\n', authored: 'detail' },
  ])('$name leaves __app listed', async ({ views: declared, authored }) => {
    const { loaded, files, oracle } = await workspace([{ name: 'app', implicitViews: true, files: { 'm.c4': S + declared } }]);
    const mutator = loaded.bind('app');
    const views = await mutator.listComputedViews();
    expect(views).toEqual([INDEX, implicit('__app', 'app', 'Auto / app')]);
    await expectNative(views, files, oracle('app'));
    expect(mutator.listViews().map(view => view.id)).toEqual([authored]);
    expect(mutator.getView(authored)).toMatchObject({ id: authored });
  });
});

describe('single read (R061)', SLOW, () => {
  it('returns the list entry of a generated id, and null for an authored, an unknown and an unnamed view id', async () => {
    const source = S + 'views {\n  view v { include * }\n  view { include * }\n}\n';
    const { loaded, files } = await workspace([{ name: 'app', implicitViews: true, files: { 'm.c4': source } }]);
    const mutator = loaded.bind('app');
    const views = await mutator.listComputedViews();
    expect(views.map(view => view.id)).toEqual(['index', '__app']);
    expect(await mutator.getComputedView('index')).toEqual(views[0]);
    expect(await mutator.getComputedView('__app')).toEqual(views[1]);

    // The id LikeC4 generates for the unnamed view of the same file.
    const unnamed = (await parsedViews(files)).find(entry => !entry.named);
    expect(unnamed?.view.id).toMatch(/^view_/);
    for (const id of ['v', 'nope', unnamed!.view.id]) expect(await mutator.getComputedView(id)).toBeNull();
  });
});

describe('snapshot at call start (R062)', SLOW, () => {
  it('reads the sources of the call although a write follows before it resolves', async () => {
    const mutator = LikeC4Mutator.fromFiles({ 'a.c4': S });
    const list = mutator.listComputedViews();
    const single = mutator.getComputedView('index');
    mutator.addView({ id: 'index', type: 'element', includes: ['*'] });
    expect(await list).toEqual([INDEX]);
    expect(await single).toEqual(INDEX);
    expect(await mutator.listComputedViews()).toEqual([]);
    expect(await mutator.getComputedView('index')).toBeNull();
  });
});

describe('errors in sources (R063)', SLOW, () => {
  it('reads a file with a recovered syntax error and an unknown kind', async () => {
    const files = { 'a.c4': SP + 'model {\n  app = system\n  ghost = unknownkind\n}\nviews {\n  view v {\n    include *\n    include ->\n  }\n}\n' };
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.validate()).not.toEqual([]);
    const views = await mutator.listComputedViews();
    expect(views).toEqual([INDEX]);
    await expectNative(views, files);
  });
});

describe('native failure, one error path (R064)', SLOW, () => {
  async function expectUnavailable(read: () => Promise<unknown>) {
    const error = await read().then(() => undefined, (rejection: unknown) => rejection);
    expect(error).toBeInstanceOf(GeneratedViewsUnavailableError);
    expect(error).not.toBeInstanceOf(InvalidWriteError);
    expect(error).toMatchObject({ name: 'GeneratedViewsUnavailableError', reason: 'generated-views-unavailable' });
    expect(error).not.toHaveProperty('field');
  }

  async function expectReadsUnavailable(mutator: LikeC4Mutator) {
    await expectUnavailable(() => mutator.listComputedViews());
    await expectUnavailable(() => mutator.getComputedView('index'));
  }

  it('(a) the invalid custom colour fails the build, flat and bound', async () => {
    const source = S + BAD_COLOUR;
    const flat = { 'a.c4': source };
    expect(await nativeGeneratedViews(flat)).toMatchObject({ kind: 'failed', cause: 'null' });
    await expectReadsUnavailable(LikeC4Mutator.fromFiles(flat));

    const { loaded, files, oracle } = await workspace([{ name: 'app', files: { 'm.c4': source } }]);
    expect(await nativeGeneratedViews(files, oracle('app'))).toMatchObject({ kind: 'failed', cause: 'null' });
    await expectReadsUnavailable(loaded.bind('app'));
  });

  it('(b) the effective colour after the merge decides, flat', async () => {
    const failing = { 'a.c4': S + GOOD_COLOUR, 'b.c4': BAD_COLOUR };
    expect(await nativeGeneratedViews(failing)).toMatchObject({ kind: 'failed', cause: 'null' });
    await expectReadsUnavailable(LikeC4Mutator.fromFiles(failing));

    const control = { 'a.c4': S + BAD_COLOUR, 'b.c4': GOOD_COLOUR };
    const views = await LikeC4Mutator.fromFiles(control).listComputedViews();
    expect(views).toEqual([INDEX]);
    await expectNative(views, control);
  });

  const PROVIDER = SP + "model {\n  app = system\n  lib = system\n}\nmodel {\n  extend app {\n    metadata {\n      toString 'x'\n    }\n  }\n}\n";
  const consumer = (imported: string) => `import ${imported} from 'provider'\n` + SP + `model {\n  svc = system\n  svc -> ${imported}\n}\n`;

  it('(c) the join of an imported element with an Object.prototype metadata key fails, and the controls read', async () => {
    const { loaded, files, oracle } = await workspace([
      { name: 'provider', files: { 'a.c4': PROVIDER } },
      { name: 'consumer', files: { 'b.c4': consumer('app') } },
    ]);
    expect(await nativeGeneratedViews(files, oracle('consumer'))).toMatchObject({ kind: 'failed', cause: 'throw' });
    await expectReadsUnavailable(loaded.bind('consumer'));

    const provider = await loaded.bind('provider').listComputedViews();
    expect(provider).toEqual([INDEX]);
    await expectNative(provider, files, oracle('provider'));

    const control = await workspace([
      { name: 'provider', files: { 'a.c4': PROVIDER } },
      { name: 'consumer', files: { 'b.c4': consumer('lib') } },
    ]);
    const views = await control.loaded.bind('consumer').listComputedViews();
    expect(views).toEqual([INDEX]);
    await expectNative(views, control.files, control.oracle('consumer'));
  });

  it('(d) a joined model parseModel cannot materialize fails, flat and bound, and the control reads', async () => {
    // The join keeps `local -> remote` although it brings no `remote` (an undeclared kind in the provider).
    const { loaded, files, oracle } = await workspace([
      { name: 'provider', files: { 'a.c4': SP + 'model {\n  remote = unknownKind\n}\n' } },
      { name: 'consumer', implicitViews: true, files: { 'b.c4': "import remote from 'provider'\n" + SP + 'model {\n  local = system\n  local -> remote\n}\n' } },
    ]);
    expect(await nativeGeneratedViews(files, oracle('consumer'))).toMatchObject({ kind: 'failed', cause: 'model' });
    await expectReadsUnavailable(loaded.bind('consumer'));

    // The build keeps an instance of an element it dropped (an undeclared kind).
    const deployed = SP + 'specification { deploymentNode node }\nmodel {\n  ghost = unknownKind\n}\ndeployment {\n  n = node {\n    i = instanceOf ghost\n  }\n}\n';
    expect(await nativeGeneratedViews({ 'a.c4': deployed })).toMatchObject({ kind: 'failed', cause: 'model' });
    await expectReadsUnavailable(LikeC4Mutator.fromFiles({ 'a.c4': deployed }));

    const control = { 'a.c4': deployed.replace('unknownKind', 'system') };
    const views = await LikeC4Mutator.fromFiles(control).listComputedViews();
    expect(views).toEqual([INDEX]);
    await expectNative(views, control);
  });
});

// lc4m-15.76 (US-3, SC-004): a kept deployment relationship of the consumer `app` steps through a local instance
// into a descendant of an imported element; `provider` and the healthy `other` read as before.
describe('lc4m-15.76: reads beside an affected relationship through an instance (SC-004)', SLOW, () => {
  const DZ = 'specification {\n  element system\n  deploymentNode zone\n}\n';
  const REMOTE = DZ + 'model {\n  remote = system {\n    leaf = system\n    mid = system {\n      leaf = system\n    }\n  }\n}\n';
  const consumer = (top: string, replica = '') => "import remote from 'provider'\n" + DZ + 'model {\n  local = system\n}\n'
    + `deployment {\n  prod = zone {\n    replica = instanceOf remote${replica === '' ? '' : ` {\n      ${replica}\n    }`}\n    deep = instanceOf remote.mid\n  }\n  origin = zone\n${top}}\n`;

  it.each([
    ['target at the top level, instance of the imported root', consumer('  origin -> prod.replica.leaf\n')],
    ['source at the top level, instance of the imported root', consumer('  prod.replica.leaf -> origin\n')],
    ['in the body of the instance', consumer('', 'origin -> replica.leaf')],
    ['target at the top level, instance of an imported descendant', consumer('  origin -> prod.deep.leaf\n')],
    ['source at the top level, instance of an imported descendant', consumer('  prod.deep.leaf -> origin\n')],
  ])('%s: app is unavailable with the native message, provider and other read', async (_name, source) => {
    const { loaded, files, oracle } = await workspace([
      { name: 'provider', files: { 'p.c4': REMOTE } },
      { name: 'app', files: { 'm.c4': source } },
      { name: 'other', files: { 'o.c4': S } },
    ]);
    const native = await nativeGeneratedViews(files, oracle('app'));
    expect(native.kind).toBe('failed');
    const app = loaded.bind('app');
    for (const read of [() => app.listComputedViews(), () => app.getComputedView('index'), () => app.getComputedView('nope')]) {
      const error = await read().then(() => undefined, (rejection: unknown) => rejection);
      expect(error).toBeInstanceOf(GeneratedViewsUnavailableError);
      expect(error).toMatchObject({ reason: 'generated-views-unavailable', detail: native.kind === 'failed' ? native.message : undefined });
      expect(error).not.toHaveProperty('field');
    }

    const provider = loaded.bind('provider');
    const views = await provider.listComputedViews();
    expect(views).toEqual([INDEX]);
    await expectNative(views, files, oracle('provider'));
    expect(await provider.getComputedView('index')).toEqual(INDEX);
    expect(await loaded.bind('other').getComputedView('nope')).toBeNull();
  });
});
