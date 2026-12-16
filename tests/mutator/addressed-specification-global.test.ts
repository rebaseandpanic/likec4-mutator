import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, type BlockAddress } from '../../src/index.js';
import { linkedCatalogueReferences, linkedKindReferences } from '../helpers/likec4-model.js';

type Options = { file?: string; block?: BlockAddress };
type Addition = {
  op: string;
  body: string;
  add(m: LikeC4Mutator, name: string, opts: Options, invalid?: boolean): unknown;
  field: string;
};
const file = 'app/add.c4';
const block = { file, index: 1 };
const style = { color: 'red' } as const;
const additions: Addition[] = [
  ...(['element', 'relationship', 'deploymentNode'] as const).map((type): Addition => ({
    op: 'addKind ' + type, body: '  ' + type + ' fresh\n', field: 'tags[0]',
    add: (m, name, opts, invalid) => m.addKind(type, name, invalid ? { ...opts, tags: ['absent'] } : opts),
  })),
  { op: 'addTag', body: '  tag fresh\n', field: 'color',
    add: (m, name, opts, invalid) => m.addTag(name, invalid ? { ...opts, color: 'noSuchColor' } : opts) },
  { op: 'addColor', body: '  color fresh #3366ff\n', field: 'value',
    add: (m, name, opts, invalid) => m.addColor(name, invalid ? 'invalid' : '#3366ff', opts) },
  { op: 'addGlobalPredicateGroup', body: '  predicateGroup fresh {\n    include *\n  }\n', field: 'predicates',
    add: (m, name, opts, invalid) => m.addGlobalPredicateGroup(name, invalid ? [] : [{ kind: 'include', expression: '*' }], opts) },
  { op: 'addGlobalDynamicPredicateGroup', body: '  dynamicPredicateGroup fresh {\n    include *\n  }\n', field: 'predicates',
    add: (m, name, opts, invalid) => m.addGlobalDynamicPredicateGroup(name, invalid ? [] : [{ kind: 'include', expression: '*' }], opts) },
  { op: 'addGlobalStyle', body: '  style fresh * {\n    color red\n  }\n', field: 'targets',
    add: (m, name, opts, invalid) => m.addGlobalStyle(name, { targets: invalid ? 'absent' : '*', style }, opts) },
  { op: 'addGlobalStyleGroup', body: '  styleGroup fresh {\n    style * {\n      color red\n    }\n  }\n', field: 'styles',
    add: (m, name, opts, invalid) => m.addGlobalStyleGroup(name, invalid ? [] : [{ kind: 'style', targets: '*', style }], opts) },
];

describe.each(additions)('$op', ({ op, body, field, add }) => {
  const type = op.startsWith('addGlobal') ? 'global' : 'specification';
  const start = type + ' {\n';
  const empty = start + '}\n';
  const files = { [file]: empty + empty };
  it('writes the chosen occurrence or defaults to the first (row 28)', () => {
    const explicit = LikeC4Mutator.fromFiles(files);
    const implicit = LikeC4Mutator.fromFiles(files);
    expect(add(explicit, 'fresh', { block })).toEqual({ changedFiles: [file] });
    expect(add(implicit, 'fresh', {})).toEqual({ changedFiles: [file] });
    expect(explicit.serialize()[file]).toBe(empty + start + body + '}\n');
    expect(implicit.serialize()[file]).toBe(start + body + '}\n' + empty);
  });

  it('checks the name before the address and the address before file agreement (row 29)', async () => {
    const shared = 'shared/s.c4';
    const input = { ...files, [shared]: empty, 'app/b.c4': empty };
    const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: input,
      configs: { 'app/.likec4rc': '{name:"app",include:{paths:["../shared"]}}' } })).bind('app');
    const before = m.listBlocks();
    for (const [name, opts, field] of [
      ['bad name', { block: { file, index: 2 } }, 'name'],
      ['fresh', { block: { file: 'missing.c4', index: 0 } }, 'block.file'],
      ['fresh', { block: { file: shared, index: 0 } }, 'block.file'],
      ['fresh', { block: { file, index: 2 }, file: 'app/b.c4' }, 'block.index'],
      ['fresh', { block, file: 'app/b.c4' }, 'block'],
    ] as const) {
      expect(() => add(m, name, opts)).toThrow(expect.objectContaining({ field }));
      expect(m.serialize()).toEqual(input);
      expect(m.listBlocks()).toEqual(before);
    }
  });

  const unclosed = start + (type === 'specification' ? '  tag old\n' : '  style old * { color red }\n');
  it.each([empty + empty + 'model {', empty + start + '  @@@\n}\n', empty + unclosed, empty + start])('keeps content and destination fields distinct (row 30) %#', source => {
    const m = LikeC4Mutator.fromFiles({ [file]: source });
    expect(m.listBlocks({ type })).toHaveLength(2);
    for (const [opts, invalid, expected] of [
      [{ block }, false, 'block'], [{ block, file }, false, 'file'],
      [{ block: { file, index: 2 } }, false, 'block.index'], [{ block, file: 'other.c4' }, false, 'block'],
      [{ block }, true, field],
    ] as const) {
      expect(() => add(m, 'fresh', opts, invalid)).toThrow(expect.objectContaining({ field: expected }));
      expect(m.serialize()[file]).toBe(source);
    }
  });
});

it.each(additions.filter(a => a.op === 'addColor' || a.op.startsWith('addGlobal')))(
  'retains the implicit destination field of $op on a damaged file (row 30)', ({ op, add }) => {
    const files = { [file]: 'specification {}\nglobal {}\nmodel {' };
    const m = LikeC4Mutator.fromFiles(files);
    const field = op === 'addColor' ? 'value' : 'name';
    for (const opts of [{}, { file }]) {
      expect(() => add(m, 'fresh', opts)).toThrow(expect.objectContaining({ field }));
      expect(m.serialize()).toEqual(files);
    }
  },
);

it.each([[{ block }, 'block'], [{ block, file }, 'file']] as const)(
  'attributes a kind link lexed as a comment to the destination (%#)', (opts, field) => {
    const files = { [file]: 'specification {}\nspecification {}\n' };
    const m = LikeC4Mutator.fromFiles(files);
    expect(() => m.addKind('element', 'fresh', { ...opts, links: [{ url: '/*x*/' }] }))
      .toThrow(expect.objectContaining({ field }));
    expect(m.serialize()).toEqual(files);
  },
);

// Declared names are rejected up front. Neither namespace shadows an existing
// declaration, so changing an already resolved target has no negative pair here.
it.each(['kind', 'style'])('preserves the ordinary capture rule for a missing %s (row 31)', async kind => {
  const isKind = kind === 'kind';
  const files = { [file]: 'specification {\n}\nglobal {\n}\nviews { view v { '
    + (isKind ? 'include element.kind == fresh' : 'include * global style fresh') + ' } }\n' };
  const target = async (sources: Record<string, string>) => isKind
    ? (await linkedKindReferences(sources)).find(r => r.text === 'fresh')?.target
    : (await linkedCatalogueReferences(sources, { globalReferences: true })).find(r => r.text === 'fresh')?.target;
  expect(await target(files)).toBeNull();
  const outputs = [];
  for (const opts of [{}, { block: { file, index: 0 } }]) {
    const m = LikeC4Mutator.fromFiles(files);
    if (isKind) m.addKind('element', 'fresh', opts);
    else m.addGlobalStyle('fresh', { targets: '*', style }, opts);
    outputs.push(m.serialize());
    expect(await target(m.serialize())).toEqual(isKind ? 'fresh' : { global: { name: 'fresh', namespace: 'style' } });
  }
  expect(outputs[0]).toEqual(outputs[1]);
});

it('uses the importing document for both global blocks (row 32)', async () => {
  const other = 'app/other.c4';
  const empty = 'global {\n}\n';
  const prefix = "import remote from 'provider'\n";
  const files = { [file]: prefix + empty + empty, [other]: empty, 'provider/m.c4': 'specification { element e } model { remote = e }' };
  const ws = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files,
    configs: { 'app/.likec4rc': '{name:"app"}', 'provider/.likec4rc': '{name:"provider"}' } });
  const spec = { targets: 'remote', style };
  const written = 'global {\n  style fresh remote {\n    color red\n  }\n}\n';
  for (const [index, expected] of [[0, written + empty], [1, empty + written]] as const) {
    const m = ws.bind('app');
    m.addGlobalStyle('fresh', spec, { block: { file, index } });
    expect(m.serialize()).toEqual({ ...files, [file]: prefix + expected });
  }
  const m = ws.bind('app');
  expect(() => m.addGlobalStyle('fresh', spec, { block: { file: other, index: 0 } })).toThrow(expect.objectContaining({ field: 'targets' }));
  expect(m.serialize()).toEqual(files);
});
