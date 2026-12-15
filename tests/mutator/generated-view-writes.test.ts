/**
 * Writes by the id of a view LikeC4 generates (lc4m-59 US-7, SC-007, INV-1,
 * INV-5, contract "Machine reasons"; rows R066–R071 and R080 of the
 * lc4m-59 test matrix): an id no authored declaration holds is refused
 * with reason `generated-view` when LikeC4 generates it, with reason
 * `generated-views-unavailable` when that cannot be decided at the state
 * the write sees, and as the released "no such view" otherwise; an
 * authored declaration with that id is selected.
 *
 * Expected sides: the classes, fields and reasons the spec names, the
 * unchanged files of a refused write, and the generated set LikeC4 reads
 * (`listComputedViews`) for the states before and after a write.
 */
import { describe, expect, it } from 'vitest';
import { GeneratedViewsUnavailableError, InvalidWriteError, LikeC4Mutator, LikeC4Workspace, ViewIdentityError } from '../../src/index.js';
import { runDeploymentWrite } from '../helpers/deployment-cli.js';
import { parsedViews } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const SP = 'specification { element system }\n';
const S = SP + 'model { app = system }\n';
const MODEL = SP + 'model {\n  app = system {\n    web = system\n    api = system\n  }\n}\n';
const VIEWS = 'views {\n  view main {\n    include *\n  }\n  dynamic view d {\n    app.web -> app.api\n  }\n}\n';
const BAD_COLOUR = 'specification {\n  color broken #1' + '0'.repeat(100) + '\n}\n';
const GOOD_COLOUR = 'specification {\n  color broken #ff0000\n}\n';

/** Flat: no authored `index`; `main` and the dynamic view `d` are authored. */
const FLAT: Files = { 'a.c4': MODEL + VIEWS, 'b.c4': 'model {\n}\n' };

/** A workspace of projects, each a folder with `likec4.config.json` and its sources, bound to `select`. */
async function bound(projects: ReadonlyArray<{ name: string; implicitViews?: boolean; files: Files }>, select: string): Promise<LikeC4Mutator> {
  const files: Files = {};
  const configs: Files = {};
  for (const project of projects) {
    configs[`${project.name}/likec4.config.json`] = JSON.stringify({ name: project.name, ...(project.implicitViews !== undefined && { implicitViews: project.implicitViews }) });
    for (const [file, source] of Object.entries(project.files)) files[`${project.name}/${file}`] = source;
  }
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind(select);
}

/** The error `write` throws; fails when it throws none. */
function refusal(write: () => unknown): unknown {
  try {
    write();
  } catch (error) {
    return error;
  }
  throw new Error('expected the write to be refused');
}

/** `write` is refused on `id` with `reason`, and nothing is written. */
function expectIdentityRefusal(mutator: LikeC4Mutator, write: () => unknown, reason: 'generated-view' | 'generated-views-unavailable'): void {
  const before = mutator.serialize();
  const error = refusal(write);
  expect(error).toBeInstanceOf(ViewIdentityError);
  expect(error).toMatchObject({ field: 'id', reason });
  expect(mutator.serialize()).toEqual(before);
}

/** `write` is refused on `id` as the released "no such view": no reason, not a view identity refusal. */
function expectNoSuchView(mutator: LikeC4Mutator, write: () => unknown): void {
  const before = mutator.serialize();
  const error = refusal(write);
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).not.toBeInstanceOf(ViewIdentityError);
  expect(error).toMatchObject({ field: 'id' });
  expect(error).not.toHaveProperty('reason');
  expect(mutator.serialize()).toEqual(before);
}

/** Every write-mode operation, by the selector `id`; `file` is another loaded file of the project. */
function writes(id: string, file: string): Array<[string, (m: LikeC4Mutator) => unknown]> {
  const step = { source: 'app.web', target: 'app.api' };
  return [
    ['updateView', (m) => m.updateView(id, { title: 'x' })],
    ['removeView', (m) => m.removeView(id)],
    ['renameView', (m) => m.renameView(id, 'renamed')],
    ['moveView', (m) => m.moveView(id, { file })],
    ['addViewRule', (m) => m.addViewRule(id, { kind: 'exclude', expression: 'app' })],
    ['replaceViewRule', (m) => m.replaceViewRule(id, { index: 0 }, { kind: 'include', expression: 'app.web' })],
    ['updateViewRule', (m) => m.updateViewRule(id, { index: 0 }, { kind: 'style', style: { color: 'green' } })],
    ['moveViewRule', (m) => m.moveViewRule(id, { index: 0 }, [0])],
    ['removeViewRule', (m) => m.removeViewRule(id, { index: 0 })],
    ['addViewStep', (m) => m.addViewStep(id, step)],
    ['addViewChain', (m) => m.addViewChain(id, { segments: [step, { target: 'app.web' }] })],
    ['addViewChainSegment', (m) => m.addViewChainSegment(id, { path: [0] }, 1, { target: 'app.web' })],
    ['removeViewChainSegment', (m) => m.removeViewChainSegment(id, { path: [0], segment: 0 })],
    ['moveViewFlowPart', (m) => m.moveViewFlowPart(id, { path: [0, 0] }, [0, 1])],
    ['updateViewStep', (m) => m.updateViewStep(id, { path: [0] }, { title: 'T' })],
    ['moveViewStep', (m) => m.moveViewStep(id, { path: [0] }, [1])],
    ['removeViewStep', (m) => m.removeViewStep(id, { path: [0] })],
    ['addViewFlow', (m) => m.addViewFlow(id, [0], { keyword: 'alt', parts: [{ keyword: 'when', statements: [step] }] })],
    ['addViewFlowPart', (m) => m.addViewFlowPart(id, [0, 0], { keyword: 'else', statements: [step] })],
    ['updateViewFlow', (m) => m.updateViewFlow(id, { path: [0] }, { title: 'T' })],
    ['updateViewFlowPart', (m) => m.updateViewFlowPart(id, { path: [0, 0] }, { title: 'T' })],
    ['removeViewFlowPart', (m) => m.removeViewFlowPart(id, { path: [0, 0] })],
    ['addViewParallel', (m) => m.addViewParallel(id, { steps: [step] })],
  ];
}

describe('a write by a generated-only id is refused with generated-view (R066)', SLOW, () => {
  it.each(writes('index', 'b.c4'))('flat, index: %s', async (_op, write) => {
    const mutator = LikeC4Mutator.fromFiles(FLAT);
    expect((await mutator.listComputedViews()).map((view) => view.id)).toEqual(['index']);
    expectIdentityRefusal(mutator, () => write(mutator), 'generated-view');
    expect(mutator.getView('index')).toBeNull();
  });

  it.each(writes('__app', 'n.c4'))('bound implicitViews, __app: %s', async (_op, write) => {
    const mutator = await bound([{ name: 'app', implicitViews: true, files: { 'm.c4': MODEL + VIEWS, 'n.c4': 'model {\n}\n' } }], 'app');
    expect((await mutator.listComputedViews()).map((view) => view.id)).toContain('__app');
    expectIdentityRefusal(mutator, () => write(mutator), 'generated-view');
    expect(mutator.getView('__app')).toBeNull();
  });

  it('flat, with views of an undeclared ghost and ghost.c: index is still refused as generated-view', async () => {
    const ghosts = '  view v1 of ghost {\n    include *\n  }\n  view v2 of ghost.c {\n    include *\n  }\n';
    const mutator = LikeC4Mutator.fromFiles({ ...FLAT, 'a.c4': MODEL + VIEWS.replace(/}\n$/, `${ghosts}}\n`) });
    expect((await mutator.listComputedViews()).map((view) => view.id)).toEqual(['index']);
    expectIdentityRefusal(mutator, () => mutator.updateView('index', { title: 'x' }), 'generated-view');
  });

  it('bound, with a view of an import the provider does not declare: index is still refused as generated-view', async () => {
    const mutator = await bound([
      { name: 'provider', files: { 'p.c4': SP + 'model {\n  other = system\n}\n' } },
      { name: 'p1', files: { 'a.c4': "import { nope } from 'provider'\n" + S + 'views {\n  view v of nope {\n    include *\n  }\n}\n' } },
    ], 'p1');
    expect((await mutator.listComputedViews()).map((view) => view.id)).toEqual(['index']);
    expectIdentityRefusal(mutator, () => mutator.updateView('index', { title: 'x' }), 'generated-view');
  });
});

describe('"no such view" stays for ids LikeC4 does not generate (R067)', SLOW, () => {
  it('the native id of an unnamed view and an id neither authored nor generated', async () => {
    const files = { 'a.c4': MODEL + 'views {\n  view {\n    include *\n  }\n}\n' };
    const unnamed = (await parsedViews(files)).find((entry) => !entry.named)!.view.id;
    expect(unnamed).toMatch(/^view_/);
    const mutator = LikeC4Mutator.fromFiles(files);
    for (const id of [unnamed, 'nope']) {
      expectNoSuchView(mutator, () => mutator.updateView(id, { title: 'x' }));
      expectNoSuchView(mutator, () => mutator.removeView(id));
    }
  });

  it('bound implicitViews: an element with an authored view of it in a file without a model block has no implicit view', async () => {
    const mutator = await bound([{
      name: 'app', implicitViews: true,
      files: { 'm.c4': SP + 'model {\n  a = system {\n    c = system\n  }\n}\n', 'v.c4': 'views {\n  view y of a.c {\n    include *\n  }\n}\n' },
    }], 'app');
    const generated = (await mutator.listComputedViews()).map((view) => view.id);
    expect(generated).toContain('__a');
    expect(generated).not.toContain('__a_c');
    expectNoSuchView(mutator, () => mutator.updateView('__a_c', { title: 'x' }));
  });
});

describe('an authored declaration with the id is selected (R068)', SLOW, () => {
  const AUTHORED: Array<[string, string]> = [
    ['bodyless element view', 'views {\n  view index\n}\n'],
    ['bodyless dynamic view', 'views {\n  dynamic view index\n}\n'],
    ['bodyless deployment view', 'views {\n  deployment view index\n}\n'],
    ['extends a missing parent', 'views {\n  view index extends missing {\n    include *\n  }\n}\n'],
    ['extends a bodyless parent', 'views {\n  view parent\n  view index extends parent {\n    include *\n  }\n}\n'],
  ];

  it.each(AUTHORED)('%s', (_name, views) => {
    const mutator = LikeC4Mutator.fromFiles({ 'a.c4': S + views });
    mutator.updateView('index', { title: 'Edited' });
    expect(mutator.getView('index')).toMatchObject({ id: 'index', title: 'Edited' });
  });
});

describe('the refusal is decided at the state the write sees (R069)', SLOW, () => {
  it('the generated index leaves after an authored index is added and returns after it is removed', async () => {
    const mutator = LikeC4Mutator.fromFiles(FLAT);
    mutator.addView({ id: 'index', type: 'element' });
    expect((await mutator.listComputedViews()).map((view) => view.id)).not.toContain('index');
    mutator.updateView('index', { title: 'Authored' });

    mutator.removeView('index');
    expect((await mutator.listComputedViews()).map((view) => view.id)).toEqual(['index']);
    expectIdentityRefusal(mutator, () => mutator.updateView('index', { title: 'x' }), 'generated-view');
  });

  it('a batch step sees the removal of the authored index by an earlier step', async () => {
    const files = { 'a.c4': MODEL + 'views {\n  view index {\n    include *\n  }\n}\n' };
    const result = await runDeploymentWrite(files, {
      mutations: [{ op: 'removeView', id: 'index' }, { op: 'updateView', id: 'index', title: 'x' }],
    });
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr).toMatch(/^Error: mutations\[1\]\.id: \[generated-view\] /);
    expect(result.files).toEqual(files);
  });
});

describe('unrecovered text makes the id unprovable (R070)', SLOW, () => {
  it('flat: unrecovered text naming index', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'a.c4': MODEL + VIEWS, 'b.c4': 'views {\n  % index\n}\n' });
    expectIdentityRefusal(mutator, () => mutator.updateView('index', { title: 'x' }), 'generated-views-unavailable');
    expectIdentityRefusal(mutator, () => mutator.removeView('index'), 'generated-views-unavailable');
    expectNoSuchView(mutator, () => mutator.removeView('nope'));
  });

  it('bound implicitViews: unrecovered text naming the element of __app', async () => {
    const mutator = await bound([{ name: 'app', implicitViews: true, files: { 'm.c4': MODEL + VIEWS, 'n.c4': 'model {\n  = app\n}\n' } }], 'app');
    expectIdentityRefusal(mutator, () => mutator.updateView('__app', { title: 'x' }), 'generated-views-unavailable');
    expectIdentityRefusal(mutator, () => mutator.updateView('__app_web', { title: 'x' }), 'generated-views-unavailable');
    expectIdentityRefusal(mutator, () => mutator.removeView('index'), 'generated-view');
  });

  it.each([
    ['flat', () => Promise.resolve(LikeC4Mutator.fromFiles({ 'm.c4': MODEL + VIEWS, 'n.c4': 'model {\n  = app\n}\n' }))],
    ['bound, implicitViews false', () => bound([{ name: 'app', implicitViews: false, files: { 'm.c4': MODEL + VIEWS, 'n.c4': 'model {\n  = app\n}\n' } }], 'app')],
    ['bound, implicitViews unset', () => bound([{ name: 'app', files: { 'm.c4': MODEL + VIEWS, 'n.c4': 'model {\n  = app\n}\n' } }], 'app')],
  ] as const)('%s: without implicit views an element name in unrecovered text leaves __ ids "no such view"', async (_name, load) => {
    const mutator = await load();
    expect((await mutator.listComputedViews()).map((view) => view.id)).toEqual(['index']);
    for (const id of ['__app', '__app_web']) {
      expectNoSuchView(mutator, () => mutator.removeView(id));
      expectNoSuchView(mutator, () => mutator.updateView(id, { title: 'x' }));
    }
    expectIdentityRefusal(mutator, () => mutator.removeView('index'), 'generated-view');
  });

  it('bound: unrecovered text in the file of the imported provider makes every id unavailable, an authored write succeeds', async () => {
    const mutator = await bound([
      { name: 'provider', files: { 'a.c4': SP + 'model {\n  a = system\n  b = system\n}\nmodel {\n  = b\n}\n' } },
      { name: 'consumer', files: { 'b.c4': "import { a, b } from 'provider'\n" + SP + 'model {\n  svc = system\n  svc -> a\n}\n' + 'views {\n  view main {\n    include *\n  }\n}\n' } },
    ], 'consumer');
    expectIdentityRefusal(mutator, () => mutator.updateView('index', { title: 'x' }), 'generated-views-unavailable');
    expectIdentityRefusal(mutator, () => mutator.updateView('nope', { title: 'x' }), 'generated-views-unavailable');
    mutator.updateView('main', { title: 'Main' });
    expect(mutator.getView('main')).toMatchObject({ title: 'Main' });
  });

  it.each(['color', 'import'])('flat: an unrecovered %s keyword makes every id unavailable', (keyword) => {
    const mutator = LikeC4Mutator.fromFiles({ 'a.c4': MODEL + VIEWS, 'b.c4': `views {\n  % ${keyword}\n}\n` });
    expectIdentityRefusal(mutator, () => mutator.removeView('index'), 'generated-views-unavailable');
    expectIdentityRefusal(mutator, () => mutator.removeView('nope'), 'generated-views-unavailable');
  });

  it('bound: unrecovered text in a file of an imported provider makes every id unavailable', async () => {
    const mutator = await bound([
      { name: 'provider', files: { 'a.c4': S, 'z.c4': 'views {\n  % zzz\n}\n' } },
      { name: 'consumer', files: { 'b.c4': "import app from 'provider'\n" + SP + 'model {\n  svc = system\n}\n' } },
    ], 'consumer');
    expectIdentityRefusal(mutator, () => mutator.removeView('index'), 'generated-views-unavailable');
  });

  it('bound implicitViews: an unrecovered element keyword makes __ ids unavailable, not index', async () => {
    const mutator = await bound([{ name: 'app', implicitViews: true, files: { 'm.c4': MODEL + VIEWS, 'n.c4': 'views {\n  % element\n}\n' } }], 'app');
    expectIdentityRefusal(mutator, () => mutator.removeView('__app'), 'generated-views-unavailable');
    expectIdentityRefusal(mutator, () => mutator.removeView('index'), 'generated-view');
  });

  it('bound implicitViews: an unrecovered _app does not name an element of __app_web', async () => {
    const mutator = await bound([{ name: 'app', implicitViews: true, files: { 'm.c4': MODEL + VIEWS, 'n.c4': 'views {\n  % _app\n}\n' } }], 'app');
    expectIdentityRefusal(mutator, () => mutator.removeView('__app_web'), 'generated-view');
  });

  it('bound implicitViews: an unrecovered a_b names the element of __a_b', async () => {
    const mutator = await bound([{ name: 'app', implicitViews: true, files: { 'm.c4': SP + 'model {\n  a_b = system\n}\n', 'n.c4': 'views {\n  % a_b\n}\n' } }], 'app');
    expectIdentityRefusal(mutator, () => mutator.removeView('__a_b'), 'generated-views-unavailable');
  });

  it('bound implicitViews: a parent lookup after a root __proto__ that may diverge makes the __ id unavailable', async () => {
    // `tags` names a property of the builder's element object, which a root `__proto__` makes the prototype of its reducer.
    const mutator = await bound([{ name: 'app', implicitViews: true, files: { 'm.c4': SP + 'model {\n  __proto__ = system\n  tags = undeclared {\n    x = system\n  }\n}\n' } }], 'app');
    expectIdentityRefusal(mutator, () => mutator.removeView('__tags_x'), 'generated-views-unavailable');
  });
});

describe('every imported element joins the model P3 reads (R066)', SLOW, () => {
  it('with relationships to both elements of one import, index is generated, not unavailable', async () => {
    const mutator = await bound([
      { name: 'provider', files: { 'a.c4': SP + 'model {\n  a = system\n  b = system\n}\n' } },
      { name: 'consumer', files: { 'b.c4': "import { a, b } from 'provider'\n" + SP + 'model {\n  svc = system\n  svc -> a\n  svc -> b\n}\n' + 'views {\n  view main {\n    include *\n  }\n}\n' } },
    ], 'consumer');
    expect((await mutator.listComputedViews()).map((view) => view.id)).toEqual(['index']);
    expectIdentityRefusal(mutator, () => mutator.updateView('index', { title: 'x' }), 'generated-view');
    expectNoSuchView(mutator, () => mutator.updateView('nope', { title: 'x' }));
  });
});

describe('writes in the native failure states (R071)', SLOW, () => {
  const MAIN = 'views {\n  view main {\n    include *\n  }\n}\n';
  const PROVIDER = SP + "model {\n  app = system\n  lib = system\n}\nmodel {\n  extend app {\n    metadata {\n      toString 'x'\n    }\n  }\n}\n";
  const consumer = (imported: string) => `import ${imported} from 'provider'\n` + SP + `model {\n  svc = system\n  svc -> ${imported}\n}\n` + MAIN;

  const failing: Array<[string, () => Promise<LikeC4Mutator>]> = [
    ['an invalid custom colour', async () => LikeC4Mutator.fromFiles({ 'a.c4': S + BAD_COLOUR + MAIN })],
    ['an invalid effective colour after the merge', async () => LikeC4Mutator.fromFiles({ 'a.c4': S + GOOD_COLOUR + MAIN, 'b.c4': BAD_COLOUR })],
    ['the join in consumer', () => bound([
      { name: 'provider', files: { 'a.c4': PROVIDER } },
      { name: 'consumer', files: { 'b.c4': consumer('app') } },
    ], 'consumer')],
  ];

  it.each(failing)('%s: index and nope are unavailable, an authored write succeeds', async (_name, load) => {
    const mutator = await load();
    expectIdentityRefusal(mutator, () => mutator.updateView('index', { title: 'x' }), 'generated-views-unavailable');
    expectIdentityRefusal(mutator, () => mutator.updateView('nope', { title: 'x' }), 'generated-views-unavailable');
    // '' is not a view id: the plain "no such view", whatever LikeC4 can be shown to generate.
    expectNoSuchView(mutator, () => mutator.updateView('', { title: 'x' }));
    mutator.updateView('main', { title: 'Main' });
    expect(mutator.getView('main')).toMatchObject({ title: 'Main' });
  });

  const controls: Array<[string, () => Promise<LikeC4Mutator>]> = [
    ['a valid effective colour overriding an invalid earlier one', async () => LikeC4Mutator.fromFiles({ 'a.c4': S + BAD_COLOUR + MAIN, 'b.c4': GOOD_COLOUR })],
    ['consumer importing lib', () => bound([
      { name: 'provider', files: { 'a.c4': PROVIDER } },
      { name: 'consumer', files: { 'b.c4': consumer('lib') } },
    ], 'consumer')],
  ];

  it.each(controls)('control, %s: index is generated, nope is no such view', async (_name, load) => {
    const mutator = await load();
    expectIdentityRefusal(mutator, () => mutator.updateView('index', { title: 'x' }), 'generated-view');
    expectNoSuchView(mutator, () => mutator.updateView('nope', { title: 'x' }));
  });
});

describe('renaming into a generated id is accepted (R080)', SLOW, () => {
  it('flat: main renamed to index replaces the generated index', async () => {
    const mutator = LikeC4Mutator.fromFiles(FLAT);
    expectIdentityRefusal(mutator, () => mutator.updateView('index', { title: 'x' }), 'generated-view');
    mutator.renameView('main', 'index');
    expect(mutator.getView('index')).toMatchObject({ id: 'index' });
    expect(mutator.getView('main')).toBeNull();
    expect((await mutator.listComputedViews()).map((view) => view.id)).not.toContain('index');
  });

  it('bound implicitViews: main renamed to __app replaces the implicit view', async () => {
    const mutator = await bound([{ name: 'app', implicitViews: true, files: { 'm.c4': MODEL + VIEWS } }], 'app');
    expectIdentityRefusal(mutator, () => mutator.updateView('__app', { title: 'x' }), 'generated-view');
    mutator.renameView('main', '__app');
    expect(mutator.getView('__app')).toMatchObject({ id: '__app' });
    expect((await mutator.listComputedViews()).map((view) => view.id)).not.toContain('__app');
  });
});

// lc4m-15.76 (US-4, SC-005, SC-006, ИНВ-2): a kept deployment relationship that steps through a local instance
// into a descendant of an imported element leaves LikeC4 without the project's model.

const DZ = (kinds = '') => `specification {\n  element system\n  deploymentNode zone\n${kinds}}\n`;
/** The provider: `remote` with a child `leaf` and a child `mid` that has its own `leaf`. */
const REMOTE = DZ() + 'model {\n  remote = system {\n    leaf = system\n    mid = system {\n      leaf = system\n    }\n  }\n}\n';
const PROD = '    replica = instanceOf remote\n    deep = instanceOf remote.mid\n';
const AFFECTED = '  origin -> prod.replica.leaf\n';
const CONSUMER = 'app/m.c4';
const REPLICA_LEAF = { id: 'prod.replica', element: '@provider.remote.leaf' };
const DEEP_LEAF = { id: 'prod.deep', element: '@provider.remote.mid.leaf' };

interface ConsumerSource {
  /** Lines at the top level of the `deployment` block */
  deployment?: string;
  /** The body of the node `prod` */
  prod?: string;
  /** Lines added to the `model` block */
  model?: string;
  /** Lines added to the specification */
  kinds?: string;
  /** Text after the `deployment` block */
  views?: string;
}

/**
 * The consumer `app` with implicit views: imports `remote`, has `local`
 * (no view of it) and `app.web`, `app.api`; `prod` hosts instances of
 * `remote` and `remote.mid`, `origin` is a plain zone.
 */
const consumerSource = ({ deployment = AFFECTED, prod = PROD, model = '', kinds = '', views = VIEWS }: ConsumerSource = {}): string =>
  "import remote from 'provider'\n" + DZ(kinds) + `model {\n  local = system\n  app = system {\n    web = system\n    api = system\n  }\n${model}}\n` +
  `deployment {\n  prod = zone {\n${prod}  }\n  origin = zone\n${deployment}}\n` + views;

/** The workspace of `provider`, the consumer `app` and the healthy third project `other`. */
function affectedWorkspace(source: ConsumerSource = {}): Promise<LikeC4Workspace> {
  const files: Files = {
    'provider/p.c4': REMOTE,
    [CONSUMER]: consumerSource(source),
    'app/n.c4': 'model {\n}\n',
    'other/o.c4': S + 'views {\n  view otherView {\n    include *\n  }\n}\n',
  };
  const configs: Files = {
    'provider/likec4.config.json': JSON.stringify({ name: 'provider' }),
    'app/likec4.config.json': JSON.stringify({ name: 'app', implicitViews: true }),
    'other/likec4.config.json': JSON.stringify({ name: 'other' }),
  };
  return LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
}

const consumer = async (source: ConsumerSource = {}): Promise<LikeC4Mutator> => (await affectedWorkspace(source)).bind('app');

/** LikeC4 cannot compute the project's views, and a write by `index` or `nope` is refused as unavailable. */
async function expectUnavailable(mutator: LikeC4Mutator): Promise<void> {
  await expect(mutator.listComputedViews()).rejects.toBeInstanceOf(GeneratedViewsUnavailableError);
  expectIdentityRefusal(mutator, () => mutator.updateView('index', { title: 'x' }), 'generated-views-unavailable');
  expectIdentityRefusal(mutator, () => mutator.updateView('nope', { title: 'x' }), 'generated-views-unavailable');
}

/** LikeC4 generates `index`; a write by it is `generated-view`, by `nope` the released "no such view". */
async function expectBase(mutator: LikeC4Mutator): Promise<void> {
  expect((await mutator.listComputedViews()).map((view) => view.id)).toContain('index');
  expectIdentityRefusal(mutator, () => mutator.updateView('index', { title: 'x' }), 'generated-view');
  expectNoSuchView(mutator, () => mutator.updateView('nope', { title: 'x' }));
}

/** Every write that selects a view by `id`: {@link writes}, the conversion, and the items and targets of rules. */
function selectingWrites(id: string, file: string): Array<[string, (m: LikeC4Mutator) => unknown]> {
  return [
    ...writes(id, file),
    ['updateView type', (m) => m.updateView(id, { type: 'dynamic' })],
    ['addViewRuleItem', (m) => m.addViewRuleItem(id, { index: 0 }, 'app.web')],
    ['updateViewRuleItem', (m) => m.updateViewRuleItem(id, { index: 0, item: { index: 0 } }, { expression: 'app.web' })],
    ['removeViewRuleItem', (m) => m.removeViewRuleItem(id, { index: 0, item: { index: 0 } })],
    ['addViewRuleTarget', (m) => m.addViewRuleTarget(id, { index: 0 }, 'app.web')],
    ['updateViewRuleTarget', (m) => m.updateViewRuleTarget(id, { index: 0, target: { index: 0 } }, 'app.web')],
    ['removeViewRuleTarget', (m) => m.removeViewRuleTarget(id, { index: 0, target: { index: 0 } })],
  ];
}

describe('lc4m-15.76: every selecting write by an id without an authored declaration is unavailable (SC-005)', SLOW, () => {
  it('healthy side: the implicit __local is generated and refused as generated-view', async () => {
    const mutator = await consumer({ deployment: '' });
    expect((await mutator.listComputedViews()).map((view) => view.id)).toContain('__local');
    expectIdentityRefusal(mutator, () => mutator.updateView('__local', { title: 'x' }), 'generated-view');
  });

  it.each(['index', 'nope', '__local'])('affected, %s: every selecting write is refused on id as generated-views-unavailable', async (id) => {
    const mutator = await consumer();
    const before = mutator.serialize();
    for (const [op, write] of selectingWrites(id, 'n.c4')) {
      const error = refusal(() => write(mutator));
      expect(error, op).toBeInstanceOf(ViewIdentityError);
      expect(error, op).toMatchObject({ field: 'id', reason: 'generated-views-unavailable' });
    }
    expect(mutator.serialize()).toEqual(before);
  });
});

describe('lc4m-15.76: the released refusals come before the unavailability (US-4)', SLOW, () => {
  const VIEWS_WITH_DUPLICATES = VIEWS + 'views {\n  view dup {\n    include *\n  }\n  view dup {\n    include *\n  }\n  view index\n}\n';

  it('the empty selector, a duplicated id, the address and argument shape keep their refusals', async () => {
    const mutator = await consumer({ views: VIEWS_WITH_DUPLICATES });
    const before = mutator.serialize();
    expectNoSuchView(mutator, () => mutator.updateView('', { title: 'x' }));
    const checks: Array<[string, () => unknown, string]> = [
      ['duplicated id', () => mutator.updateView('dup', { title: 'x' }), 'id'],
      ['address without occurrence', () => mutator.updateView({ file: CONSUMER } as never, { title: 'x' }), 'id'],
      ['address occurrence 0', () => mutator.updateView({ file: CONSUMER, occurrence: 0 }, { title: 'x' }), 'id.occurrence'],
      ['rule address without index', () => mutator.addViewRuleItem('nope', {}, 'app.web'), 'rule.index'],
      ['item that is no text', () => mutator.addViewRuleItem('nope', { index: 0 }, 42 as never), 'item'],
      ['item patch of a missing id', () => mutator.updateViewRuleItem('nope', { index: 0, item: { index: 0 } }, { expression: 1 } as never), 'patch.expression'],
      ['patch of the one authored view', () => mutator.updateView('main', { order: -1 }), 'order'],
    ];
    for (const [name, write, field] of checks) {
      const error = refusal(write);
      expect(error, name).toBeInstanceOf(InvalidWriteError);
      expect(error, name).not.toBeInstanceOf(ViewIdentityError);
      expect(error, name).toMatchObject({ field });
    }
    expect(mutator.serialize()).toEqual(before);
  });

  it('the one authored declaration with a body (main) and without one (view index) is selected and written', async () => {
    const mutator = await consumer({ views: VIEWS_WITH_DUPLICATES });
    mutator.updateView('main', { title: 'Main' });
    mutator.updateView('index', { title: 'Edited' });
    expect(mutator.getView('main')).toMatchObject({ title: 'Main' });
    expect(mutator.getView('index')).toMatchObject({ id: 'index', title: 'Edited' });
  });
});

describe('lc4m-15.76: writes that select no view by a missing id are not refused (US-4 Unchanged)', SLOW, () => {
  const UNNAMED = VIEWS + 'views {\n  view {\n    include *\n  }\n  view {\n    include app\n  }\n}\n';

  it('creation, the new name of a rename, extends, navigateTo, block styles, globals and an unnamed view address', async () => {
    const mutator = await consumer({ views: UNNAMED, model: '  app.web -> app.api\n' });
    mutator.addView({ id: 'fresh', type: 'element' });
    expect(mutator.getView('fresh')).toMatchObject({ id: 'fresh' });
    mutator.addView({ id: 'child', type: 'element', extends: 'main' });
    expect(mutator.getView('child')).toMatchObject({ id: 'child' });
    expect(mutator.getView('child')?.extends?.text).toBe('main');
    mutator.updateRelationship({ source: 'app.web', target: 'app.api' }, { navigateTo: 'd' });
    expect(mutator.getRelationships().find((relation) => relation.sourceFqn === 'app.web')).toMatchObject({ targetFqn: 'app.api', navigateTo: { text: 'd', target: 'd' } });
    const blockStyles = () => mutator.listViewsBlocks({ file: CONSUMER }).find((block) => block.index === 0)!.styles;
    const stylesBefore = blockStyles().length;
    mutator.addViewsBlockStyle({ file: CONSUMER, index: 0 }, { kind: 'style', targets: 'app', style: { color: 'green' } });
    expect(blockStyles()).toHaveLength(stylesBefore + 1);
    expect(blockStyles().at(-1)).toMatchObject({ kind: 'style', style: { color: 'green' } });
    mutator.addGlobalStyle('accent', { targets: 'app', style: { color: 'green' } }, { file: CONSUMER });
    expect(mutator.getGlobals().styles.find((style) => style.name === 'accent')).toMatchObject({ style: { color: 'green' } });

    const unnamed = mutator.listViews().filter((view) => view.id === null).map((view) => view.address!);
    expect(unnamed).toHaveLength(2);
    const firstTitle = mutator.getView(unnamed[0]!)!.title;
    mutator.updateView(unnamed[1]!, { title: 'Second' });
    expect(mutator.getView(unnamed[1]!)).toMatchObject({ title: 'Second' });
    expect(mutator.getView(unnamed[0]!)!.title).toBe(firstTitle);

    mutator.renameView('main', 'index');
    expect(mutator.getView('index')).toMatchObject({ id: 'index' });
    expect(mutator.getView('main')).toBeNull();
  });
});

describe('lc4m-15.76: each state after a deployment write is decided as the reads see it (SC-006)', SLOW, () => {
  it('two affected ends: a title patch and replacing the source keep it unavailable, replacing the target too restores the base', async () => {
    const mutator = await consumer({ deployment: '  prod.replica.leaf -> prod.deep.leaf\n' });
    await expectUnavailable(mutator);
    mutator.updateDeploymentRelationship({ source: REPLICA_LEAF, target: DEEP_LEAF }, { title: 'Patched' });
    await expectUnavailable(mutator);
    mutator.updateDeploymentRelationship({ source: REPLICA_LEAF, target: DEEP_LEAF }, { identity: { source: { id: 'origin' } } });
    await expectUnavailable(mutator);
    mutator.updateDeploymentRelationship({ source: { id: 'origin' }, target: DEEP_LEAF }, { identity: { target: { id: 'prod.replica' } } });
    await expectBase(mutator);
  });

  it('two affected relationships: removing one keeps it unavailable, removing the other restores the base', async () => {
    const mutator = await consumer({ deployment: '  origin -> prod.replica.leaf\n  origin -> prod.deep.leaf\n' });
    await expectUnavailable(mutator);
    mutator.removeDeploymentRelationship({ source: { id: 'origin' }, target: REPLICA_LEAF });
    await expectUnavailable(mutator);
    mutator.removeDeploymentRelationship({ source: { id: 'origin' }, target: DEEP_LEAF });
    await expectBase(mutator);
  });

  it('a kept relationship to the instance declared before an affected one: removing the affected one restores the base', async () => {
    const mutator = await consumer({ deployment: '  origin -> prod.replica\n  origin -> prod.replica.leaf\n' });
    await expectUnavailable(mutator);
    mutator.removeDeploymentRelationship({ source: { id: 'origin' }, target: REPLICA_LEAF });
    await expectBase(mutator);
    expect(mutator.listDeploymentRelationships().map(({ source, target }) => [source, target])).toEqual([[{ id: 'origin' }, { id: 'prod.replica' }]]);
  });

  it('removing the instance with the affected relationship in its body restores the base', async () => {
    const mutator = await consumer({ deployment: '', prod: '    replica = instanceOf remote {\n      origin -> replica.leaf\n    }\n    deep = instanceOf remote.mid\n' });
    await expectUnavailable(mutator);
    mutator.removeDeploymentInstance('prod.replica', { cascade: true });
    await expectBase(mutator);
  });

  it('removing the node an affected relationship starts at restores the base', async () => {
    const mutator = await consumer();
    await expectUnavailable(mutator);
    mutator.removeDeploymentNode('origin', { cascade: true });
    await expectBase(mutator);
  });

  it.each([
    ['source', '  ghost = cache\n  ghost -> prod.replica.leaf\n'],
    ['target', '  ghost = cache\n  prod.replica.leaf -> ghost\n'],
  ])('an end in a node of an undeclared kind as %s drops the relationship until addKind declares the kind', async (_role, deployment) => {
    const mutator = await consumer({ deployment });
    await expectBase(mutator);
    mutator.addKind('deploymentNode', 'cache', { file: CONSUMER });
    await expectUnavailable(mutator);
  });

  it('adding an affected relationship to a healthy consumer is written, and makes every id unavailable (D1)', async () => {
    const mutator = await consumer({ deployment: '' });
    await expectBase(mutator);
    mutator.addDeploymentRelationship({ id: 'origin' }, REPLICA_LEAF, { file: CONSUMER });
    expect(mutator.listDeploymentRelationships().map(({ target }) => target)).toEqual([REPLICA_LEAF]);
    await expectUnavailable(mutator);
  });

  it('an invalid custom colour keeps every id unavailable after the affected relationship is removed', async () => {
    const mutator = await consumer({ views: VIEWS + BAD_COLOUR });
    await expectUnavailable(mutator);
    mutator.removeDeploymentRelationship({ source: { id: 'origin' }, target: REPLICA_LEAF });
    await expectUnavailable(mutator);
  });
});

describe('lc4m-15.76: each bound project decides on its own sources', SLOW, () => {
  it('app is unavailable, provider and other keep the base classification and their reads', async () => {
    const workspace = await affectedWorkspace();
    await expectUnavailable(workspace.bind('app'));
    await expectBase(workspace.bind('provider'));
    await expectBase(workspace.bind('other'));
  });
});
