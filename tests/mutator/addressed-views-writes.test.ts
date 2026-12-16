import { describe, expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace, ViewIdentityError } from '../../src/index.js';
import { computedViews, linkedViewReferences } from '../helpers/likec4-model.js';

const file = 'v.c4';
const first = { file, index: 0 };
const block = { file, index: 1 };
const other = { file: 'other.c4', index: 1 };
const slow = { timeout: 60_000 };
const view = "  view v {\n    include *\n  }\n";
const same = "views 'Ops' {\n" + view + "}\nviews 'Ops' {\n  view keep { include * }\n}\n";
const dest = "views 'Team' {\n}\nviews 'Team' {\n  view last { include * }\n}\n";
const files = { [file]: same, [other.file]: dest };
const bad = '\nmodel { ]]\n}\n';

function refused(m: LikeC4Mutator, field: string, write: () => unknown) {
  const before = m.serialize();
  const views = m.listViews();
  let error: unknown;
  try { write(); } catch (cause) { error = cause; }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({ field });
  expect(m.serialize()).toEqual(before);
  expect(m.listViews()).toEqual(views);
  return error;
}

describe('row 52 addressed creation', () => {
  it('keeps the implicit file field when the generated document cannot parse', () => {
    const m = LikeC4Mutator.fromFiles({ [file]: 'views {}\n' + bad });
    refused(m, 'file', () => m.addView({ type: 'element', id: 'fresh' }));
  });

  it.each([[{ block }, 'block'], [{ block, file }, 'file']] as const)(
    'checks syntax both before placement and after generating a link (%#)', (opts, field) => {
      const open = LikeC4Mutator.fromFiles({ [file]: 'views {}\nviews {' });
      refused(open, field, () => open.addView({ type: 'element', id: 'fresh', ...opts }));
      const clean = LikeC4Mutator.fromFiles(files);
      refused(clean, field, () => clean.addView({ type: 'element', id: 'fresh', ...opts, links: [{ url: '/*x*/' }] }));
    },
  );

  it('appends an unnamed view to the second block and returns its own address', () => {
    const m = LikeC4Mutator.fromFiles(files);
    const { address } = m.addView({ id: null, type: 'element', block: other });
    expect(address).toEqual({ file: other.file, occurrence: 1 });
    expect(m.getView(address)?.folder).toBe('Team');
    expect(m.serialize()).toEqual({ ...files, [other.file]: "views 'Team' {\n}\nviews 'Team' {\n  view last { include * }\n  view {\n    include *\n    autoLayout TopBottom\n  }\n}\n" });
  });

  it('compares blank folders as LikeC4 reads them and preserves implicit first-block placement', () => {
    const m = LikeC4Mutator.fromFiles({ [file]: "views 'Ops' {\n}\nviews '  ' {\n}\n" });
    m.addView({ type: 'element', id: 'fresh', block, folder: '' });
    m.addView({ type: 'element', id: 'legacy' });
    expect(m.listViewsBlocks().map(b => b.views)).toEqual([['legacy'], ['fresh']]);
    refused(m, 'block', () => m.addView({ type: 'element', id: 'fail', block, folder: 'x' }));
  });

  it.each([
    [{ block, folder: 'Elsewhere' }, 'block'],
    [{ block: { file, index: 2 } }, 'block.index'],
    [{ block }, 'block'],
    [{ block, file }, 'file'],
    [{ block, id: 'v' }, 'id'],
  ] as const)('rejects %j on %s without writing', (options, field) => {
    const m = LikeC4Mutator.fromFiles({ [file]: same + bad });
    refused(m, field, () => m.addView({ type: 'element', id: 'fresh', ...options }));
  });
});

describe('row 53 physical block changes', () => {
  it('keeps a non-final sibling in place and checks damage even without a relocation', () => {
    const source = 'views {\n' + view + '  view after { include * }\n}\n';
    const m = LikeC4Mutator.fromFiles({ [file]: source });
    expect(m.updateView('v', { block: first })).toEqual({ changedFiles: [] });
    expect(m.serialize()[file]).toBe(source);
    const broken = LikeC4Mutator.fromFiles({ [file]: source + bad });
    refused(broken, 'block', () => broken.updateView('v', { block: first }));
  });

  it('moves within a folder, preserves addresses and applies remaining edits on the current block', () => {
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.updateView('v', { block: first })).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual(files);
    expect(m.updateView('v', { block })).toEqual({ changedFiles: [file] });
    expect(m.serialize()).toEqual({ ...files, [file]: "views 'Ops' {\n}\nviews 'Ops' {\n  view keep { include * }\n" + view + "}\n" });
    expect(m.listViewsBlocks().map(b => [b.file, b.index, b.views])).toEqual([
      [other.file, 0, []], [other.file, 1, ['last']], [file, 0, []], [file, 1, ['keep', 'v']],
    ]);
    expect(m.updateView('v', { block, title: 'Renamed' })).toEqual({ changedFiles: [file] });
    expect(m.getView('v')?.title).toBe('Renamed');
    expect(m.listViewsBlocks({ file })[1]?.views).toEqual(['keep', 'v']);
    refused(m, 'block', () => m.updateView('v', { block: other, title: 'Lost' }));
  });
});

const styled = "views 'Ops' {\n  view v {\n  }\n  view {\n  }\n}\nviews 'Ops' {\n  style * { color red }\n  style * { color amber }\n}\n";
const styles = [
  { file, line: 8, column: 3, kind: 'shared-style', text: 'style * { color red }' },
  { file, line: 9, column: 3, kind: 'shared-style', text: 'style * { color amber }' },
];

describe('row 54 atomic update refusals', slow, () => {
  it.each([{}, { target: 'app' }, { folder: 'Ops' }, { target: 'app', folder: 'Ops' }])(
    'attributes syntax damage before relocation to block with %j', patch => {
      const m = LikeC4Mutator.fromFiles({
        [file]: "views { view v { autoLayout TopBottom } }\nviews 'Ops' {}\n",
        'model.c4': 'specification { element service }\nmodel { app = service }\n',
      });
      const autoLayout = 'LeftRight // x';
      refused(m, 'block', () => m.updateView('v', { block, autoLayout, ...patch }));
      refused(m, 'target', () => m.updateView('v', { block, autoLayout, ...patch, target: 'missing' }));
    },
  );

  it.each([{}, { title: 'New' }, { type: 'dynamic' }, { title: 'New', type: 'dynamic' }] as const)(
    'distinguishes invalid and incompatible folders and damaged input with %j', patch => {
      const m = LikeC4Mutator.fromFiles({ [file]: same + bad });
      refused(m, 'folder', () => m.updateView('v', { block, ...patch, folder: 'a\nb' }));
      refused(m, 'block', () => m.updateView('v', { block, ...patch, folder: 'Other' }));
      refused(m, 'block', () => m.updateView('v', { block, ...patch, folder: 'Ops' }));
      refused(m, 'block', () => m.updateView('v', { block, ...patch }));
    },
  );

  it.each([{}, { folder: 'Ops' }, { title: 'New' }, { title: 'New', folder: 'Ops' }])(
    'reports every incompatibility at the destination with %j', patch => {
      const m = LikeC4Mutator.fromFiles({ [file]: styled });
      const update = { block, ...patch, type: 'deployment' as const };
      const named = refused(m, 'type', () => m.updateView('v', update));
      expect(named).toBeInstanceOf(ViewIdentityError);
      expect(named).toMatchObject({ reason: 'incompatible-conversion', incompatible: styles });
      const unnamed = refused(m, 'id', () => m.updateView({ file, occurrence: 1 }, update));
      expect(unnamed).toBeInstanceOf(ViewIdentityError);
      expect(unnamed).toMatchObject({ reason: 'incompatible-conversion', incompatible: [
        { file, line: 4, column: 3, kind: 'unnamed', text: 'view' }, ...styles,
      ] });
    },
  );

  // Relocation within a file changes neither document scope nor the view's frame.
  // No distinct broken binding is selectable. The declaration travels as parsed
  // text into another views body, with no new syntax on clean input.
  it.each([{}, { folder: 'Ops', title: 'New' }])('keeps the incoming and carried bindings with %j', async patch => {
    const input = { [file]: "views 'Ops' {\n  view base { include * }\n  view v extends base { }\n}\nviews 'Ops' {\n  view child extends v { }\n}\n" };
    const m = LikeC4Mutator.fromFiles(input);
    const links = async () => (await linkedViewReferences(m.serialize())).filter(r => r.role === 'extends')
      .map(r => [r.text, r.target]).sort(([a], [b]) => String(a).localeCompare(String(b)));
    const expected = [['base', { view: 'base' }], ['v', { view: 'v' }]];
    expect(await links()).toEqual(expected);
    expect(m.updateView('v', { block, ...patch })).toEqual({ changedFiles: [file] });
    expect(m.listViewsBlocks()[1]?.views).toEqual(['child', 'v']);
    expect(await links()).toEqual(expected);
  });
});

describe('row 55 destination shared styles', slow, () => {
  it('applies and removes styles on element and dynamic views only', async () => {
    const m = LikeC4Mutator.fromFiles({ [file]: [
      'specification { element e deploymentNode zone }', 'model { a = e b = e }',
      'deployment { zone z { ai = instanceOf a } }',
      'views {', '  view ev { include a }', '  dynamic view dv { a -> b }',
      '  deployment view dep { include z.ai }', '}', 'views {', '  style * { color red }', '}', '',
    ].join('\n') });
    const colors = async () => {
      const views = await computedViews(m.serialize());
      return [views.ev!.nodeDetails.a!.color, views.dv!.nodeDetails.a!.color, views.dep!.nodeDetails['z.ai']!.color];
    };
    expect(await colors()).toEqual(['primary', 'primary', 'primary']);
    for (const id of ['ev', 'dv', 'dep']) m.updateView(id, { block });
    expect(m.listViewsBlocks()[1]?.views).toEqual(['ev', 'dv', 'dep']);
    expect(await colors()).toEqual(['red', 'red', 'primary']);
    for (const id of ['ev', 'dv', 'dep']) m.updateView(id, { block: first });
    expect(m.listViewsBlocks()[0]?.views).toEqual(['ev', 'dv', 'dep']);
    expect(await colors()).toEqual(['primary', 'primary', 'primary']);
  });

  it('converts out of a styled block and rejects conversion back into it', () => {
    const earlier = 'views { style * { color blue } }\nviews {}\n';
    const m = LikeC4Mutator.fromFiles({ 'a.c4': earlier, [file]: styled });
    m.updateView('v', { block });
    expect(m.updateView('v', { block: first, type: 'deployment' })).toEqual({ changedFiles: [file] });
    expect(m.getView('v')?.type).toBe('deployment');
    expect(m.serialize()['a.c4']).toBe(earlier);
    const error = refused(m, 'type', () => m.updateView('v', { block, type: 'element' }));
    expect(error).toBeInstanceOf(ViewIdentityError);
    expect(error).toMatchObject({ reason: 'incompatible-conversion', incompatible: styles });
  });
});

describe('row 56 cross-file destinations', slow, () => {
  it('cuts the leading comment at its own indentation, independently of the file header', () => {
    const prefix = '      model {}\nviews {\n';
    const tail = '  view sibling { include * }\n}\n';
    const carried = '  // own\n  view v { include * }\n';
    const m = LikeC4Mutator.fromFiles({ [file]: prefix + carried + tail, [other.file]: 'views {}\nviews {\n}\n' });
    m.moveView('v', { block: other });
    expect(m.serialize()).toEqual({ [file]: prefix + tail, [other.file]: 'views {}\nviews {\n' + carried + '}\n' });
  });

  it('uses the exact destination and its folder when only block is given', () => {
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.moveView('v', { block: other })).toEqual({ changedFiles: [file, other.file] });
    expect(m.getView('v')?.folder).toBe('Team');
    expect(m.serialize()).toEqual({
      [file]: "views 'Ops' {\n}\nviews 'Ops' {\n  view keep { include * }\n}\n",
      [other.file]: "views 'Team' {\n}\nviews 'Team' {\n  view last { include * }\n" + view + "}\n",
    });
  });

  it.each([
    [{}, 'file'], [{ file, block: other }, 'block'], [{ folder: 'Ops', block: other }, 'block'],
    [{ file: 'absent.c4', folder: 'a\nb' }, 'file'], [{ block: other, folder: 'a\nb' }, 'folder'],
    [{ block: { file: other.file, index: 2 } }, 'block.index'],
  ] as const)('rejects %j on %s', (options, field) => {
    const m = LikeC4Mutator.fromFiles(files);
    refused(m, field, () => m.moveView('v', options));
  });

  // The public workspace loader gives each editable file to one owner only.
  // Another reader losing the source or acquiring a duplicate at the destination
  // therefore cannot be constructed. A local duplicate fails selection on id.
  it.each([
    { field: 'file', here: { file }, there: { file: other.file } },
    { field: 'block', here: {}, there: {} },
  ])('uses $field for destination failures, id for ambiguous selection', ({ field, here, there }) => {
    const sameFile = LikeC4Mutator.fromFiles(files);
    refused(sameFile, field, () => sameFile.moveView('v', { ...here, block: first }));
    refused(sameFile, field, () => sameFile.moveView('v', { ...here, block }));
    const move = (m: LikeC4Mutator) => m.moveView('v', { ...there, block: other });
    const broken = LikeC4Mutator.fromFiles({ ...files, [other.file]: dest + bad });
    refused(broken, field, () => move(broken));
    const unclosed = LikeC4Mutator.fromFiles({ ...files, [other.file]: "views {}\nviews 'Team' {\n" });
    refused(unclosed, field, () => move(unclosed));
    refused(unclosed, 'block.index', () => unclosed.moveView('v', { ...there, block: { ...other, index: 2 } }));
    refused(unclosed, 'block', () => unclosed.moveView('v', { ...there, block: other, folder: 'Other' }));
    const duplicate = LikeC4Mutator.fromFiles({ ...files, [other.file]: dest + 'views { view v { } }\n' });
    refused(duplicate, 'id', () => move(duplicate));
    for (const body of ['link ../docs/x.md\n    include *', 'include *\n    style app { icon ./x.png }']) {
      const m = LikeC4Mutator.fromFiles({ ...files, [file]: same.replace('include *', body) });
      refused(m, field, () => move(m));
    }
  });

  it.each([
    ['', {}, 'block'], ['', { file: 'p/b.c4' }, 'file'],
    ["import ghost from 'r'\n", {}, 'file'], ["import ghost from 'r'\n", { file: 'p/b.c4' }, 'file'],
  ] as const)('distinguishes lost import from changed target with %j and %j', async (imports, options, field) => {
    const provider = 'specification { element system }\nmodel { ghost = system }\n';
    const workspace = await LikeC4Workspace.fromFiles({
      rootName: 'workspace',
      configs: { 'p/.likec4rc': '{name:"p"}', 'q/.likec4rc': '{name:"q"}', 'r/.likec4rc': '{name:"r"}' },
      files: {
        'q/q.c4': provider, 'r/r.c4': provider,
        'p/a.c4': "import ghost from 'q'\nspecification { element system }\nviews {\n  view v {\n    include ghost\n  }\n}\n",
        'p/b.c4': imports + 'views {\n}\n',
      },
    });
    const m = workspace.bind('p');
    expect(refused(m, field, () => m.moveView('v', { ...options, block: { file: 'p/b.c4', index: 0 } })))
      .toMatchObject({ related: [{ project: 'p', file: 'p/a.c4', line: 5, column: 13 }] });
  });
});

const SPEC = `specification {
  element system
  element service
  tag next
  relationship async
  color brand #3366ff
  deploymentNode env
}
`;

const MODEL = `${SPEC}model {
  app = system {
    api = service
    db = service
  }
  other = system {
    api = service
  }
  app.api -[async]-> app.db
}
deployment {
  prod = env {
    vm1 = env {
      instanceOf app.db
    }
  }
}
`;
const VIEWS = `views {
  view index {
    include *
  }
  view base of app {
    include app.api
  }
  dynamic view flow {
    app.api -> app.db
  }
  deployment view dep {
    include prod.**
  }
}
`;

// View ids cannot shadow one another. An existing id is refused before
// placement, so there is no negative capture pair for addView.
it('row 57 resolves both previously dangling references with or without the address', slow, async () => {
  const input = { 'm.c4': MODEL + VIEWS.slice(0, -2) + '  view c extends newV {\n  }\n  view w {\n    include app.api with { navigateTo newV }\n  }\n}\n' };
  const links = async (sources: Record<string, string>) => (await linkedViewReferences(sources))
    .filter(r => r.text === 'newV').map(r => [r.role, r.target]);
  expect(await links(input)).toEqual([['extends', null], ['elementWithNavigateTo', null]]);
  const add = (options: { block?: typeof block }) => {
    const m = LikeC4Mutator.fromFiles(input);
    m.addView({ id: 'newV', type: 'element', includes: ['app.api'], ...options });
    return m.serialize();
  };
  const implicit = add({});
  const explicit = add({ block: { file: 'm.c4', index: 0 } });
  expect(explicit).toEqual(implicit);
  const expected = [['extends', { view: 'newV' }], ['elementWithNavigateTo', { view: 'newV' }]];
  expect(await links(implicit)).toEqual(expected);
  expect(await links(explicit)).toEqual(expected);
});
