import { describe, expect, it } from 'vitest';
import {
  InvalidWriteError, LikeC4Mutator, LikeC4Workspace, type AddViewOpts, type ViewAuthoredFlowSpec, type ViewChainSpec, type ViewStepSpec,
} from '../../src/index.js';
import { linkedCatalogueReferences, linkedKindReferences, parsedViews } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };
const FILE = 'flow.c4';
const MODEL = 'specification { element service relationship http }\nmodel { a = service b = service c = service d = service }\n';
const BEFORE = 'views {\n  // existing\n  dynamic view existing {\n    d -> c\n  }\n';
const FILES = { [FILE]: BEFORE + '}\n', 'model.c4': MODEL };
const STEP: ViewStepSpec = { source: 'd', target: 'a', title: 'Start' };
const CHAIN: ViewChainSpec = { segments: [{ source: 'a', target: 'b' }, { target: 'c', kind: 'http' }] };
const FLOW: ViewAuthoredFlowSpec = { keyword: 'opt', statements: [{ source: 'c', target: 'd' }] };
const ROWS = [
  { statement: STEP, text: "    d -> a 'Start'\n", read: { type: 'step', step: { source: { target: 'd' }, target: { target: 'a' }, title: 'Start' } } },
  { statement: CHAIN, text: '    a -> b -[http]-> c\n', read: { type: 'chain', segments: [
    { source: { target: 'a' }, target: { target: 'b' } },
    { source: { target: 'b' }, target: { target: 'c' }, kind: { name: 'http', form: 'bracket' } },
  ] } },
  { statement: FLOW, text: '    opt {\n      c -> d\n    }\n', read: { type: 'opaque', keyword: 'opt', flow: { statements: [
    { type: 'step', step: { source: { target: 'c' }, target: { target: 'd' } } },
  ] } } },
];
const basic = { id: 'created', type: 'dynamic', file: FILE } as const;

function rejects(m: LikeC4Mutator, opts: AddViewOpts, field: string): void {
  const files = m.serialize();
  const views = m.listViews();
  expect(() => m.addView(opts)).toThrow(expect.objectContaining({ name: InvalidWriteError.name, field }));
  expect(m.serialize()).toEqual(files);
  expect(m.listViews()).toEqual(views);
  expect(m.getView('created')).toBeNull();
}

describe('initial dynamic view flow (row 35)', () => {
  it.each([
    { name: 'a step', entries: [ROWS[0]!], title: false, layout: false },
    { name: 'a chain', entries: [ROWS[1]!], title: true, layout: true },
    { name: 'a flow', entries: [ROWS[2]!], title: true, layout: false },
    { name: 'mixed statements with autoLayout', entries: ROWS, title: true, layout: true },
    { name: 'mixed statements without autoLayout', entries: [ROWS[2]!, ROWS[0]!, ROWS[1]!], title: false, layout: false },
  ])('creates $name with ordinary placement and an undefined result', ({ entries, title, layout }) => {
    const opts: AddViewOpts = { ...basic, autoLayout: layout ? 'LeftRight' : null,
      ...(title && { title: 'Title', variant: 'sequence' }) };
    const m = LikeC4Mutator.fromFiles(FILES);
    expect(m.addView({ ...opts, steps: entries.map(({ statement }) => statement) })).toBeUndefined();
    const sequential = LikeC4Mutator.fromFiles(FILES);
    sequential.addView(opts);
    for (const [index, { statement }] of entries.entries()) {
      if ('segments' in statement) sequential.addViewChain('created', statement);
      else if ('keyword' in statement) sequential.addViewFlow('created', [index], statement);
      else sequential.addViewStep('created', statement);
    }
    const expected = BEFORE + '  dynamic view created {\n'
      + (title ? "    title 'Title'\n    variant sequence\n" : '')
      + entries.map(({ text }) => text).join('')
      + (layout ? '    autoLayout LeftRight\n' : '') + '  }\n}\n';
    expect(m.serialize()).toEqual({ ...FILES, [FILE]: expected });
    expect(m.serialize()).toEqual(sequential.serialize());
    expect(m.getView('created')!.steps).toMatchObject(entries.map(({ read }, index) => ({ path: [index], ...read })));
  });
});

describe('input compatibility and shape (row 36)', () => {
  it('explains why an element view cannot contain an initial flow', () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expect(() => m.addView({ ...basic, type: 'element', steps: [STEP] } as AddViewOpts))
      .toThrow(expect.objectContaining({ name: InvalidWriteError.name, field: 'steps', detail: 'only a dynamic view can have initial steps' }));
    expect(m.serialize()).toEqual(FILES);
  });

  it('treats an empty initial flow like omitted steps', () => {
    const withEmpty = LikeC4Mutator.fromFiles(FILES);
    expect(withEmpty.addView({ ...basic, steps: [] })).toBeUndefined();
    const omitted = LikeC4Mutator.fromFiles(FILES);
    expect(omitted.addView(basic)).toBeUndefined();
    expect(withEmpty.serialize()).toEqual(omitted.serialize());
    expect(withEmpty.getView('created')).toEqual(omitted.getView('created'));
    expect(withEmpty.getView('created')).toMatchObject({ type: 'dynamic', steps: [] });
  });

  it.each([
    { config: { type: 'element', steps: [] }, field: 'steps' },
    { config: { type: 'deployment', steps: [] }, field: 'steps' },
    { config: { type: 'element', steps: [STEP] }, field: 'steps' },
    { config: { type: 'deployment', steps: [FLOW] }, field: 'steps' },
    { config: { steps: {} }, field: 'steps' },
    { config: { steps: [STEP, { segments: [] }] }, field: 'steps[1].segments' },
    { config: { steps: [STEP, { keyword: 'opt', statements: [null] }] }, field: 'steps[1].statements[0]' },
    { config: { includes: ['missing'], steps: {} }, field: 'includes[0]' },
    { config: { folder: 'line\nbreak', steps: {} }, field: 'folder' },
    { config: { file: 'unloaded.c4', steps: {} }, field: 'file' },
  ])('checks the released fields before steps for $config ($field)', ({ config, field }) => {
    rejects(LikeC4Mutator.fromFiles(FILES), { ...basic, ...config } as AddViewOpts, field);
  });
});

describe('atomic creation and initial reference bindings (row 37)', SLOW, () => {
  const bad: ViewChainSpec = { segments: [CHAIN.segments[0], { target: 'c', kind: 'unknown' }] };
  it('rolls back the view and earlier statements on a late hop failure', () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    rejects(m, { ...basic, steps: [STEP, FLOW, bad] }, 'steps[2].segments[1].kind');
    rejects(m, { ...basic, steps: [STEP, { keyword: 'alt', parts: [
      { keyword: 'when', statements: [STEP, FLOW, bad] },
    ] }] }, 'steps[1].parts[0].statements[2].segments[1].kind');
  });

  it('resolves navigation to the new view and preserves physical targets of existing references', async () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const chain: ViewChainSpec = { segments: [CHAIN.segments[0], { ...CHAIN.segments[1], navigateTo: 'created' }] };
    m.addView({ ...basic, steps: [STEP, chain] });
    const expected = {
      ...FILES, [FILE]: BEFORE + "  dynamic view created {\n    d -> a 'Start'\n    a -> b -[http]-> c {\n"
        + '      navigateTo created\n    }\n    autoLayout TopBottom\n  }\n}\n',
    };
    expect(m.serialize()).toEqual(expected);
    expect(m.getView('created')!.steps).toMatchObject([
      { type: 'step', path: [0], step: { source: { target: 'd' }, target: { target: 'a' } } },
      { type: 'chain', path: [1], segments: [
        { source: { target: 'a' }, target: { target: 'b' } },
        { source: { target: 'b' }, target: { target: 'c' }, body: { navigateTo: { target: 'created' } } },
      ] },
    ]);
    const old = await linkedCatalogueReferences(FILES, { declarationLocations: true });
    const next = await linkedCatalogueReferences(m.serialize(), { declarationLocations: true });
    expect(old.map(({ text }) => text)).toEqual(['d', 'c']);
    expect(next.slice(0, old.length)).toEqual(old);
    const written = expected[FILE];
    expect(next.slice(old.length)).toMatchObject([
      { text: 'd', offset: written.indexOf('d -> a'), declaration: { file: 'model.c4', offset: MODEL.indexOf('d = service') } },
      { text: 'a', offset: written.indexOf("a 'Start'"), declaration: { file: 'model.c4', offset: MODEL.indexOf('a = service') } },
      { text: 'a', offset: written.indexOf('a -> b'), declaration: { file: 'model.c4', offset: MODEL.indexOf('a = service') } },
      { text: 'b', offset: written.indexOf('b -['), declaration: { file: 'model.c4', offset: MODEL.indexOf('b = service') } },
      { text: 'c', offset: written.indexOf('c {'), declaration: { file: 'model.c4', offset: MODEL.indexOf('c = service') } },
      { text: 'created', offset: written.indexOf('created\n'), role: 'navigate-to', target: { view: 'created' } },
    ]);
    expect((await parsedViews(m.serialize())).filter(({ view }) => view.id === 'created')).toMatchObject([{ file: FILE }]);
    expect(MODEL.match(/\brelationship http\b/g)).toHaveLength(1);
    expect((await linkedKindReferences(m.serialize())).filter(({ target }) => target === 'http')).toMatchObject([
      { file: FILE, offset: written.indexOf('http'), place: { construct: 'connector', context: 'step' } },
    ]);
  });

  it('refuses creation in read-only shared input and preserves the reader binding on owned creation', async () => {
    const file = 'shared/flow.c4';
    const owned = 'app/flow.c4';
    const appModel = 'app/model.c4';
    const readerModel = 'reader/model.c4';
    const files = {
      [file]: FILES[FILE],
      [owned]: 'views {\n}\n',
      [appModel]: MODEL,
      [readerModel]: MODEL + 'views {\n  dynamic view created { b -> c }\n'
        + '  dynamic view linked { d -> a { navigateTo created } }\n}\n',
    };
    const appConfig = { name: 'app', include: { paths: ['../shared'] } };
    const readerConfig = { name: 'reader', include: { paths: ['../shared'] } };
    const configs = {
      'app/likec4.config.json': JSON.stringify(appConfig), 'reader/likec4.config.json': JSON.stringify(readerConfig),
    };
    const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
    const m = workspace.bind('app');
    const asReader = workspace.bind('reader');
    expect(m.getView('existing')).toMatchObject({ file });
    expect(asReader.getView('existing')).toMatchObject({ file });
    expect(asReader.getView('created')).toMatchObject({ file: readerModel });
    for (const config of [appConfig, readerConfig]) expect(workspace.select(config.name).editableFiles).not.toContain(file);
    const original = m.serialize();
    const views = m.listViews();
    expect(() => m.addView({ ...basic, file, steps: [STEP] })).toThrow(expect.objectContaining({
      name: InvalidWriteError.name, field: 'file',
    }));
    expect(m.serialize()).toEqual(original);
    expect(m.listViews()).toEqual(views);
    expect(m.getView('created')).toBeNull();

    m.addView({ ...basic, file: owned, steps: [{ source: 'b', target: 'c', navigateTo: basic.id }] });
    const expected = { ...original, [owned]: 'views {\n  dynamic view created {\n    b -> c {\n'
      + '      navigateTo created\n    }\n    autoLayout TopBottom\n  }\n}\n' };
    expect(m.serialize()).toEqual(expected);
    expect(m.getView(basic.id)?.steps).toMatchObject([{ type: 'step', path: [0], step: {
      source: { target: 'b' }, target: { target: 'c' }, body: { navigateTo: { target: basic.id } },
    } }]);
    const reloaded = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: m.serialize(), configs });
    expect(reloaded.bind('reader').getView('created')).toEqual(asReader.getView('created'));
    for (const [config, model] of [[appConfig, appModel], [readerConfig, readerModel]] as const) {
      const members = workspace.select(config.name).files;
      const configuredProjects = [{ root: config.name, config, members }];
      const refs = (source: Record<string, string>) => linkedCatalogueReferences(
        Object.fromEntries(members.map((name) => [name, source[name]!])),
        { configuredProjects, declarationLocations: true, viewDeclarationLocations: true },
      );
      const before = await refs(original);
      const after = await refs(m.serialize());
      expect(after.filter((ref) => ref.file !== owned)).toEqual(before);
      if (config.name === 'reader') {
        expect(before.filter((ref) => ref.role === 'navigate-to')).toMatchObject([
          { file: model, target: { view: 'created' }, declaration: { file: model, offset: files[model].indexOf('dynamic view created') } },
        ]);
      } else {
        expect(after.filter((ref) => ref.file === owned)).toMatchObject([
          { text: 'b', declaration: { file: model, offset: MODEL.indexOf('b = service') } },
          { text: 'c', declaration: { file: model, offset: MODEL.indexOf('c = service') } },
          { text: 'created', role: 'navigate-to', target: { view: 'created' },
            declaration: { file: owned, offset: expected[owned].indexOf('dynamic view created') } },
        ]);
      }
    }
  });
});
