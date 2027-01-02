import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, ReferencedRemovalError, type BlockType, type RemovalReference } from '../../src/index.js';
import { linkedCatalogueReferences } from '../helpers/likec4-model.js';

const file = 'app/m.c4';
const first = { file, index: 0 };
const spec = 'specification { element service deploymentNode zone tag active }\n';
const config = { 'app/.likec4rc': '{name:"app"}' };

async function open(source: string, bound: boolean, other: Record<string, string> = {}) {
  const files = { [file]: source, ...other };
  return bound ? (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: config })).bind('app')
    : LikeC4Mutator.fromFiles(files);
}

function refused(m: LikeC4Mutator, type: BlockType, index = 0, source = file) {
  const before = m.serialize();
  const blocks = m.listBlocks();
  try {
    m.removeBlock(type, { file: source, index });
    throw new Error('expected dependency refusal');
  } catch (error) {
    expect(error).toBeInstanceOf(ReferencedRemovalError);
    const failure = error as ReferencedRemovalError;
    expect(failure.field).toBe('block');
    expect(m.serialize()).toEqual(before);
    expect(m.listBlocks()).toEqual(blocks);
    expect(failure.references.length).toBeGreaterThan(0);
    for (const ref of failure.references) {
      const at = ref.role + ' at ' + ref.file + ':' + ref.line + ':' + ref.column;
      expect(failure.detail).toContain(at);
      if (ref.view) expect(failure.detail).toContain(at + ' (view ' + ref.view + ')');
      if (ref.global) expect(failure.detail).toContain(at + ' (' + ref.global.type + ' ' + ref.global.name + ')');
      if (ref.viewsBlock) expect(failure.detail).toContain(at + ' (views ' + ref.viewsBlock.file + '#' + ref.viewsBlock.index + ')');
    }
    return failure.references;
  }
}

function site(role: RemovalReference['role'], line: number, column: number, context: Partial<RemovalReference> = {}) {
  return { file, line, column, role, cascadable: false, ...context };
}

describe.each([false, true])('removeBlock dependencies, bound = %s', bound => {
  it('collects all physical model uses in source order (row 19)', async () => {
    const source = spec + [
      'model { extend app { api = service } }',
      'model { app = service b = service b -> app.api }',
      'deployment { zone prod { x = instanceOf app y = instanceOf app.api }',
      '  prod.x.api -> prod.y',
      '}',
      'views {',
      '  view v of app.api {',
      '    include app.api',
      '    style app.api { color red }',
      '    rank same { app.api }',
      '  }',
      '  dynamic view d { b -> app.api }',
      '}',
      'global { style s app.api { color red } }',
    ].join('\n');
    expect(refused(await open(source, bound), 'model')).toEqual([
      site('relationship-endpoint', 3, 40),
      site('instance-of', 4, 60),
      site('deployment-relationship-endpoint', 5, 3),
      site('view-of', 8, 13, { view: 'v' }),
      site('predicate-item', 9, 13, { view: 'v' }),
      site('style-target', 10, 11, { view: 'v' }),
      site('rank-target', 11, 17, { view: 'v' }),
      site('step-endpoint', 13, 25, { view: 'd' }),
      site('style-target', 15, 18, { global: { type: 'style', name: 's' } }),
    ]);
  });

  it('reports extension targets and the last relationship receiver (row 20)', async () => {
    const source = spec + 'model { a = service b = service }\nmodel { a -> b }\nmodel {\n  extend a { #active }\n  extend a -> b { #active }\n}\n';
    expect(refused(await open(source, bound), 'model', 1)).toEqual([site('extend-receiver', 6, 3)]);
    const both = await open(source + 'model { a -> b }\n', bound);
    both.removeBlock('model', { file, index: 1 });
    expect(both.serialize()[file]).toBe(source.replace('model { a -> b }\n', '') + 'model { a -> b }\n');
    const element = await open(spec + 'model { a = service }\nmodel { extend a { #active } }\n', bound);
    expect(refused(element, 'model')).toEqual([site('extend-element-target', 3, 16)]);
    const uncertain = await open(spec + 'model { a = service }\nmodel { a -> missing }\nmodel { extend a -> missing { #active } }\n', bound);
    expect(refused(uncertain, 'model', 1)).toEqual([site('unprovable-extend-match', 4, 9)]);
  });

  it('protects nodes, instances and paths through an instance (row 21)', async () => {
    const source = spec + 'model { app = service { api = service } }\n'
      + 'deployment { zone prod { x = instanceOf app } }\n'
      + 'deployment {\n  zone dev\n  prod.x.api -> dev\n  extend prod { #active }\n}\n'
      + 'views { deployment view d {\n  include prod, prod.x\n} }\n';
    expect(refused(await open(source, bound), 'deployment')).toEqual([
      site('deployment-relationship-endpoint', 6, 3), site('extend-node-target', 7, 10),
      site('predicate-item', 10, 11, { view: 'd' }), site('predicate-item', 10, 17, { view: 'd' }),
    ]);
  });

  it('checks an implicit parent of a short instance reference in a deployment view (row 21)', async () => {
    const source = spec + 'model { app = service }\ndeployment { zone prod }\n'
      + 'deployment { extend prod { inst = instanceOf app } }\nviews { deployment view d { include inst } }';
    expect(refused(await open(source, bound), 'deployment')).toEqual([
      site('extend-node-target', 4, 21), site('predicate-item', 5, 37, { view: 'd' }),
    ]);
  });

  it('distinguishes ambiguous child paths from declarations outside the cut (rows 21 and 23)', async () => {
    const model = 'model { app = service { api = service } }\nmodel { extend app { api = service } }\n'
      + 'model { client = service client -> app.api }\n';
    const deployment = 'deployment { zone prod { zone vm } }\ndeployment { extend prod { zone vm } }\n'
      + 'deployment { zone dev }\ndeployment { prod.vm -> dev }\n';
    const m = await open(spec + model + deployment, bound);
    for (const index of [0, 1]) {
      expect(refused(m, 'model', index)).toContainEqual(site('relationship-endpoint', 4, 36));
      expect(refused(m, 'deployment', index)).toContainEqual(site('deployment-relationship-endpoint', 8, 14));
    }
    const unrelated = await open(spec + model + deployment + 'deployment { zone spare }\n', bound);
    unrelated.removeBlock('deployment', { file, index: 4 });
    expect(unrelated.serialize()[file]).toBe(spec + model + deployment);
  });

  it('protects a unique child of a duplicated deployment parent only for relevant cuts (row 21)', async () => {
    const source = spec + 'deployment { zone prod { zone vm } }\ndeployment { zone prod }\n'
      + 'deployment { zone dev }\ndeployment { vm -> dev }\n';
    const m = await open(source + 'deployment { zone spare }\n', bound);
    expect(refused(m, 'deployment', 1)).toContainEqual(site('deployment-relationship-endpoint', 5, 14));
    m.removeBlock('deployment', { file, index: 4 });
    expect(m.serialize()[file]).toBe(source);
  });

  it('skips a strict extension of duplicated elements outside the selected block (row 23)', async () => {
    const source = spec + 'model { a = service }\nmodel { a = service }\nmodel { extend a { #active } }\n';
    const m = await open(source + 'model { spare = service }\ndeployment { zone unused }\n', bound);
    m.removeBlock('model', { file, index: 3 });
    m.removeBlock('deployment', first);
    expect(m.serialize()[file]).toBe(source);
  });

  it('keeps logical dependencies without unique global or view declarations (row 21)', async () => {
    const style = 'global { style s * { color red } }\n';
    const view = 'views { view base { include * } }\n';
    const source = spec + style + style + view + view + 'model { a = service }\n'
      + 'views {\n  global style s\n  view v {\n    global style s\n    include a with { navigateTo base }\n  }\n}';
    const m = await open(source, bound);
    for (const index of [0, 1]) {
      expect(refused(m, 'global', index)).toEqual([
        site('global-reference', 8, 16, { viewsBlock: { file, index: 2 } }),
        site('global-reference', 10, 18, { view: 'v' }),
      ]);
      expect(refused(m, 'views', index)).toEqual([site('navigate-to', 11, 33, { view: 'v' })]);
    }
  });

  it('does not promote an incompatible view type to an ambiguous extends target (row 21)', async () => {
    const kept = 'views { view child extends base { include * } }\n';
    const m = await open(spec + 'views { dynamic view base { include * } }\n' + kept, bound);
    m.removeBlock('views', first);
    expect(m.serialize()[file]).toBe(spec + kept);
  });

  it('protects extended views and navigation targets (row 21)', async () => {
    const source = spec + 'model { a = service }\nviews { view base { include * } }\n'
      + 'views {\n  view v extends base {\n    include a with { navigateTo base }\n  }\n}';
    expect(refused(await open(source, bound), 'views')).toEqual([
      site('view-extends', 5, 18, { view: 'v' }), site('navigate-to', 6, 33, { view: 'v' }),
    ]);
  });

  it('retains view and block context for global references (row 21)', async () => {
    const source = spec + 'model { a = service }\nglobal { predicateGroup g { include a } style s * { color red } }\n'
      + 'views {\n  global style s\n  view v {\n    global predicate g\n    global style s\n  }\n}\n';
    expect(refused(await open(source, bound), 'global')).toEqual([
      site('global-reference', 5, 16, { viewsBlock: first }), site('global-reference', 7, 22, { view: 'v' }),
      site('global-reference', 8, 18, { view: 'v' }),
    ]);
  });

  it('uses the physical declaration even with identical logical names (row 23)', async () => {
    const other = 'app/n.c4';
    const uses = 'model { b = service b -> a }\n';
    const a = 'model { a = service }\n';
    for (const where of [file, other] as const) {
      const files = { [file]: spec + a, [other]: a };
      files[where] += uses;
      const links = await linkedCatalogueReferences(files, { declarationLocations: true });
      expect(links.find(r => r.text === 'a')?.declaration).toEqual({ file: where, offset: files[where].indexOf('a = service') });
      const m = await open(files[file], bound, { [other]: files[other] });
      if (where === file) expect(refused(m, 'model')).toEqual([site('relationship-endpoint', 3, 26)]);
      else {
        m.removeBlock('model', first);
        expect(m.serialize()).toEqual({ ...files, [file]: spec });
      }
    }
    const unknown = await open(spec + a + 'model { extend a { #active } }\n', bound, { [other]: a });
    expect(refused(unknown, 'model')).toEqual([site('extend-element-target', 3, 16)]);
  });
});

it('keeps the second receiver of an extension with an imported endpoint (row 20)', async () => {
  const head = "import remote from 'provider'\n" + spec + 'model { a = service }\n';
  const edge = 'model { a -> remote }\n';
  const ext = 'model { extend a -> remote { #active } }\n';
  const files = { [file]: head + edge + edge + ext, 'provider/p.c4': spec + 'model { remote = service }' };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files,
    configs: { ...config, 'provider/.likec4rc': '{name:"provider"}' } });
  const m = workspace.bind('app');
  m.removeBlock('model', { file, index: 1 });
  expect(m.serialize()).toEqual({ ...files, [file]: head + edge + ext });
});

it('reports an extension that loses its provable endpoint only after removal (row 20)', async () => {
  const source = spec + 'model { a = service a -> b }\nmodel { b = service }\nmodel { extend a -> b { #active } }\n';
  const refs = refused(await open(source, false), 'model');
  expect(refs).toContainEqual(site('unprovable-extend-match', 4, 9));
  expect(refs).toContainEqual(site('extend-relationship-endpoint', 4, 16));
});

it('lists named uses, typed colors and exact import tokens despite duplicate declarations (row 22)', async () => {
  const source = "import brand, branded from 'p'\nspecification { element service tag hot color brand #3366ff }\n"
    + 'specification { element service }\nmodel {\n  a = service {\n    #hot\n    style { color brand iconColor brand }\n  }\n}\n';
  expect(refused(await open(source, false), 'specification')).toEqual([
    site('import-item', 1, 8), site('declaration:element', 5, 7), site('tags:element', 6, 5),
    site('color-reference', 7, 19), site('icon-color-reference', 7, 35),
  ]);
  const unused = await open('specification { element service }\nspecification { element service }\n', false);
  unused.removeBlock('specification', first);
  expect(unused.serialize()[file]).toBe('specification { element service }\n');
});

it('isolates local specification uses and keeps every local site despite duplicates (row 22)', async () => {
  const declarations = 'specification { element service tag hot color brand #3366ff }\n';
  const uses = 'model {\n  a = service {\n    #hot\n    style { color brand iconColor brand }\n  }\n}\n';
  const other = 'other/q.c4';
  const projects = { ...config, 'other/.likec4rc': '{name:"other"}' };
  const files = { [file]: declarations, [other]: declarations + uses };
  const bind = async (source: string) => (await LikeC4Workspace.fromFiles({
    rootName: 'workspace', files: { ...files, [file]: source }, configs: projects,
  })).bind('app');
  const unused = await bind(declarations);
  expect(unused.removeBlock('specification', first)).toEqual({ changedFiles: [file] });
  expect(unused.serialize()).toEqual({ ...files, [file]: '' });
  const duplicate = await bind(declarations + declarations + uses);
  expect(refused(duplicate, 'specification')).toEqual([
    site('declaration:element', 4, 7), site('tags:element', 5, 5),
    site('color-reference', 6, 19), site('icon-color-reference', 6, 35),
  ]);
});

it.each([
  ['specification', 'specification { deploymentNode vm }', 'vm'],
  ['specification', 'specification { tag hot }', '#hot'],
  ['views', 'views { view gone { include * } }', 'gone'],
  ['deployment', 'deployment { zone prod }', 'prod'],
  ['global', 'global { style tint * { color red } }', 'tint'],
] as const)('includes names in unrecovered text outside %s (row 22)', async (type, declaration, name) => {
  const broken = 'app/broken.c4';
  const m = await open(declaration, false, { [broken]: 'model {\n  a -> -> ' + name + '\n}\n' });
  const refs = refused(m, type);
  expect(refs).toContainEqual(site('unrecovered', 2, 11, { file: broken }));
  expect(refs).toContainEqual(expect.objectContaining({ role: 'syntax-diagnostic', file: broken }));
});

it.each([
  ['views', 'views { view gone { include * } }', 'views { view safe { include * } }'],
  ['deployment', 'deployment { zone gone }', 'deployment { zone safe }'],
  ['global', 'global { style gone * { color red } }', 'global { style safe * { color red } }'],
] as const)('ignores unrecovered names from neighbouring %s blocks and equal offsets in other files', async (type, gone, safe) => {
  for (const sameFile of [true, false]) {
    const m = await open(sameFile ? gone + '\n' + safe : gone, false, {
      ...(!sameFile && { 'app/other.c4': safe }),
      'app/broken.c4': 'model {\n  a -> -> safe\n}\n',
    });
    const refs = refused(m, type);
    expect(refs).toContainEqual(expect.objectContaining({ role: 'syntax-diagnostic' }));
    expect(refs.filter(r => r.role === 'unrecovered')).toEqual([]);
  }
});

it('keeps unrecovered uses of a duplicated node and a token touching the exclusive end', async () => {
  const duplicate = 'deployment { zone prod }\n';
  const m = await open(duplicate + duplicate + 'model {\n  a -> -> prod\n}', false);
  expect(refused(m, 'deployment')).toContainEqual(site('unrecovered', 4, 11));
  const adjacent = await open('views { view gone { include * } }gone', false);
  expect(refused(adjacent, 'views')).toContainEqual(site('unrecovered', 1, 34));
});

it('orders cross-file kind and color uses by file, line and column independently of the cut offsets', async () => {
  const a = 'app/a.c4';
  const z = 'app/z.c4';
  const source = 'specification { element service color brand #3366ff tag hot }\n';
  const m = await open(source, false, {
    [z]: 'model { c = service { style { color brand } } }',
    [a]: '\n\nmodel { a = service { style { color brand } } b = service { #hot } }',
  });
  expect(refused(m, 'specification')).toEqual([
    site('declaration:element', 3, 13, { file: a }), site('color-reference', 3, 37, { file: a }),
    site('declaration:element', 3, 51, { file: a }), site('tags:element', 3, 61, { file: a }),
    site('declaration:element', 1, 13, { file: z }), site('color-reference', 1, 37, { file: z }),
  ]);
  const earlier = await open('model { a = service }\n' + source, false);
  expect(refused(earlier, 'specification')).toEqual([site('declaration:element', 1, 13)]);
});

it('keeps tag, kind, connector and color namespaces separate (row 22)', async () => {
  const common = 'specification { element x }\n';
  const filter = 'views { view v { include * where kind is x } }\n';
  const tag = await open('specification { tag x }\n' + common + 'model { a = x { #x } }\n' + filter, false);
  expect(refused(tag, 'specification')).toEqual([site('tags:element', 3, 17)]);
  const rel = await open('specification { relationship x }\n' + common + 'model { a = x b = x a -[x]-> b }\n', false);
  expect(refused(rel, 'specification')).toEqual([site('connector:model-relationship', 3, 25)]);
  const color = await open('specification { color x #3366ff }\n' + common + filter, false);
  expect(color.removeBlock('specification', first)).toEqual({ changedFiles: [file] });
  expect(color.serialize()[file]).toBe(common + filter);
  const styled = 'specification { color x #3366ff element job { style { color x } } }\n';
  const unusedTag = await open('specification { tag x }\n' + styled, false);
  expect(unusedTag.removeBlock('specification', first)).toEqual({ changedFiles: [file] });
  expect(unusedTag.serialize()[file]).toBe(styled);
});

it('reports the physical shared source in the selected project (row 23)', async () => {
  const files = { [file]: spec + 'model { app = service }\n', 'shared/s.c4': 'views { view v of app { include * } }' };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files,
    configs: { 'app/.likec4rc': '{name:"app",include:{paths:["../shared"]}}' } });
  expect(refused(workspace.bind('app'), 'model')).toEqual([site('view-of', 1, 19, { file: 'shared/s.c4', view: 'v' })]);
});

// ----- tag uses with text between `#` and the name (lc4m-71) -----------------

describe.each([false, true])('removal of a block whose tag is used with a gap, bound = %s (lc4m-71 row 13)', bound => {
  const second = 'app/n.c4';
  const removed = 'specification {\n  tag old\n  element idle {\n    # /* in */ old\n  }\n}\n';

  it.each([['declared once', ''], ['declared again in the second block', 'tag old ']])('lists the uses outside the block in document order: %s', async (_label, again) => {
    const source = removed
      + `specification {\n  ${again}element service {\n    # /* kind */ old\n  }\n}\n`
      + 'model {\n  a = service {\n    # /* element */ old\n  }\n}\n'
      + 'views {\n  view v {\n    # /* view */ old\n    include element.tag = # /* rule */ old\n  }\n}\n'
      + 'global {\n  style tint element.tag = # /* style */ old {\n    color red\n  }\n}\n';
    const m = await open(source, bound, { [second]: 'model {\n  b = service {\n    #\n      old\n  }\n}\n' });
    expect(refused(m, 'specification')).toEqual([
      site('tags:kind-default', 9, 5), site('tags:element', 14, 5), site('tags:view', 19, 5, { view: 'v' }),
      site('element.tag:predicate', 20, 27, { view: 'v' }),
      site('element.tag:style-target', 24, 28, { global: { type: 'style', name: 'tint' } }),
      site('tags:element', 3, 5, { file: second }),
    ]);
  });

  it('removes the block when only its own kind default uses the tag', async () => {
    const rest = 'specification {\n  element service\n}\nmodel {\n  a = service\n}\n';
    const m = await open(removed + rest, bound);
    expect(m.removeBlock('specification', first)).toEqual({ changedFiles: [file] });
    expect(m.serialize()[file]).toBe(rest);
  });
});

describe('gapped tag uses across projects (lc4m-71 row 14)', () => {
  const other = 'other/q.c4';
  const declarations = 'specification {\n  tag old\n}\nspecification {\n  element service\n}\n';

  it('lists the use of the selected project and only the syntax error of another one', async () => {
    const bind = async (body: string) => (await LikeC4Workspace.fromFiles({
      rootName: 'workspace',
      files: {
        [file]: declarations + `model {\n  a = service${body}\n}\n`,
        [other]: 'specification {\n  element service\n  tag old\n}\nmodel {\n  b = service {\n    # /* keep */ old\n  }\n}\n}\n',
      },
      configs: { ...config, 'other/.likec4rc': '{name:"other"}' },
    })).bind('app');
    const diagnostic = site('syntax-diagnostic', 10, 1, { file: other, project: 'other' });
    const both = refused(await bind(' {\n    # /* keep */ old\n  }'), 'specification');
    expect(both).toHaveLength(2);
    expect(both).toEqual(expect.arrayContaining([site('tags:element', 9, 5), diagnostic]));
    expect(refused(await bind(''), 'specification')).toEqual([diagnostic]);
  });

  it('lists a use in a file both projects read once, for the selected project', async () => {
    const shared = 'shared/s.c4';
    const workspace = await LikeC4Workspace.fromFiles({
      rootName: 'workspace',
      files: {
        [file]: declarations + 'model {\n  a = service\n}\n',
        [other]: 'specification {\n  element service\n  tag old\n}\nmodel {\n  b = service\n}\n',
        [shared]: 'views {\n  view v {\n    # /* keep */ old\n    include *\n  }\n}\n',
      },
      configs: {
        'app/.likec4rc': '{name:"app",include:{paths:["../shared"]}}',
        'other/.likec4rc': '{name:"other",include:{paths:["../shared"]}}',
      },
    });
    expect(refused(workspace.bind('app'), 'specification')).toEqual([site('tags:view', 3, 5, { file: shared, view: 'v' })]);
  });
});

describe('a gapped tag use beside entries of other sources (lc4m-71 row 18)', () => {
  it('keeps its place among imports, kinds and colors', async () => {
    const source = "import brand, branded from 'p'\nspecification { element service tag hot color brand #3366ff }\n"
      + 'specification { element service }\nmodel {\n  a = service {\n    # /* keep */ hot\n    style { color brand iconColor brand }\n  }\n}\n';
    expect(refused(await open(source, false), 'specification')).toEqual([
      site('import-item', 1, 8), site('declaration:element', 5, 7), site('tags:element', 6, 5),
      site('color-reference', 7, 19), site('icon-color-reference', 7, 35),
    ]);
  });

  it('follows the unrecovered name and the diagnostics of an earlier file', () => {
    const m = LikeC4Mutator.fromFiles({
      's.c4': 'specification {\n  element s\n}\nspecification {\n  tag old\n}\n',
      'm.c4': 'model {\n  a = s {\n    #1 old\n  }\n}\n',
      'n.c4': 'model {\n  b = s {\n    # /* keep */ old\n  }\n}\n',
    });
    const broken = { file: 'm.c4' };
    expect(refused(m, 'specification', 1, 's.c4')).toEqual([
      site('syntax-diagnostic', 3, 6, broken), site('syntax-diagnostic', 3, 8, broken), site('unrecovered', 3, 8, broken),
      site('syntax-diagnostic', 5, 1, broken), site('tags:element', 3, 5, { file: 'n.c4' }),
    ]);
  });
});
