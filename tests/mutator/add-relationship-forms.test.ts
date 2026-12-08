/**
 * The forms of a new relationship (lc4m-15.30 US-5, US-8; FR-011, FR-021,
 * D62, D68, D83, D114; rows 146–150 of the test matrix): `addRelationship`
 * with a kind (bracket and dot form), a direction, nested placement in the
 * source's body, a chosen file, and the `extend` identity guard.
 *
 * Expected values come from the inputs and from LikeC4: the connector line
 * is the requested spelling, and the relationships LikeC4 computes for the
 * result — endpoints, kind, direction, title, values — are those the
 * library reports (`expectRelationshipsAgreeWithLikeC4`).
 *
 * Abbreviations of the matrix: AWB (the accepted-write bundle), BI (an
 * `InvalidWriteError` on the named field, sources and reads unchanged), REL
 * (`error.related` equals a literal list).
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { AuthoredExtendError, InvalidWriteError } from '../../src/mutator/write-checks.js';
import { buildLikeC4Model, expectAcceptedWrite, expectRelationshipsAgreeWithLikeC4, plainText } from '../helpers/likec4-model.js';
import { expectDeploymentDecodeError, runDeploymentWrite } from '../helpers/deployment-cli.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;
type Opts = NonNullable<Parameters<LikeC4Mutator['addRelationship']>[3]>;

const SPEC = "specification {\n  element sys\n  relationship calls\n  tag t\n  tag u\n}\n";
const MODEL = `model {
  app = sys 'App' {
    api = sys 'API'
    db = sys 'DB'
  }
  ext = sys 'Ext'
  other = sys 'Other' {
    api = sys 'Other API'
  }
}
views {
  view index {
    include *
  }
}
`;
const FILES: Files = { 'spec.c4': SPEC, 'model.c4': MODEL };

const relationPlacementFiles = {
  'model.c4': SPEC + 'model {\n  a = sys\n  b = sys\n}\n',
  'ext.c4': 'model {\n  extend a { }\n}\n',
};

it.each([
  { name: 'root', options: { file: 'model.c4' }, title: '', description: { txt: '' }, line: "a -> b '' '' 'SQL' #t" },
  { name: 'declaration', options: { placement: 'nested' }, title: { txt: '' }, description: '', line: "-> b '' '' 'SQL' #t" },
  { name: 'extension', options: { extend: { file: 'ext.c4' } }, title: 'Reads', description: 'Rows', line: "-> b 'Reads' 'Rows' 'SQL' #t" },
] as const)('L01 writes the complete positional prefix and header tags in the $name', async row => {
  const mutator = LikeC4Mutator.fromFiles(relationPlacementFiles);
  mutator.addRelationship('a', 'b', row.title, {
    ...row.options, description: row.description, technology: 'SQL', tags: ['t'],
    textPlacement: { description: 'inline', technology: 'inline' }, tagsPlacement: 'header',
  });
  const edited = mutator.serialize();
  const file = row.name === 'extension' ? 'ext.c4' : 'model.c4';
  const unaffected = file === 'ext.c4' ? 'model.c4' : 'ext.c4';
  expect(edited[unaffected]).toBe(relationPlacementFiles[unaffected]);
  expect(edited[file]).toContain(row.line);
  expect(edited[file]).not.toMatch(/(?:description|technology)\s+'/);
  const native = await buildLikeC4Model(edited);
  expect(native.relations).toHaveLength(1);
  const [relation] = native.relations;
  expect(relation).toMatchObject({ source: { model: 'a' }, target: { model: 'b' }, technology: 'SQL', tags: ['t'] });
  expect(plainText(relation?.description)).toBe(row.name === 'extension' ? 'Rows' : undefined);
});

it('L01 preserves explicit empty body values and permits a tags-only header', async () => {
  const mutator = LikeC4Mutator.fromFiles(relationPlacementFiles);
  mutator.addRelationship('a', 'b', undefined, { file: 'model.c4', tags: ['t', 'u'], tagsPlacement: 'header' });
  mutator.addRelationship('b', 'a', 'Title', {
    file: 'model.c4', description: 'Inline', technology: '', tags: ['u'],
    textPlacement: { description: 'inline', technology: 'body' }, tagsPlacement: 'body',
  });
  mutator.addRelationship('b', 'a', undefined, {
    file: 'model.c4', description: { md: '**Markdown body**' }, textPlacement: { description: 'body' },
  });
  const files = mutator.serialize();
  expect(files['model.c4']).toMatch(/a -> b #t #u\n/);
  expect(files['model.c4']).toMatch(/b -> a 'Title' 'Inline' \{\s*#u\s*technology ''\s*\}/);
  expect(files['model.c4']).toMatch(/b -> a \{\s*description '''\s*\*\*Markdown body\*\*\s*'''\s*\}/);
  const native = await buildLikeC4Model(files);
  expect(native.relations).toHaveLength(3);
  expect(native.relations.slice(0, 2).map(r => [r.tags, plainText(r.description), r.technology])).toEqual([
    [['t', 'u'], undefined, undefined], [['u'], 'Inline', ''],
  ]);
  expect(native.relations[2]).toMatchObject({ description: { md: '**Markdown body**' } });
});

it.each([
  { title: 'title', opts: { textPlacement: null }, field: 'textPlacement' },
  { title: 'title', opts: { textPlacement: true }, field: 'textPlacement' },
  { title: 'title', opts: { textPlacement: [] }, field: 'textPlacement' },
  { title: 'title', opts: { textPlacement: { target: 'body' } }, field: 'textPlacement.target' },
  { title: undefined, opts: { description: 'x', textPlacement: { description: 'inline' } }, field: 'textPlacement.description' },
  { title: 'title', opts: { technology: 'x', textPlacement: { technology: 'inline' } }, field: 'textPlacement.technology' },
  { title: 'title', opts: { description: 'body', technology: 'x', textPlacement: { description: 'body', technology: 'inline' } }, field: 'textPlacement.technology' },
  { title: { md: '**title**' }, opts: { description: 'x', textPlacement: { description: 'inline' } }, field: 'textPlacement.description' },
  { title: 'title', opts: { description: { md: '**body**' }, textPlacement: { description: 'inline' } }, field: 'textPlacement.description' },
  { title: 'title', opts: { textPlacement: { description: 'body' } }, field: 'textPlacement.description' },
  { title: 'title', opts: { description: 'x', textPlacement: { description: 'elsewhere' } }, field: 'textPlacement.description' },
  { title: 'title', opts: { tags: ['t'], tagsPlacement: 'elsewhere' }, field: 'tagsPlacement' },
  { title: 'title', opts: { tagsPlacement: 'header' }, field: 'tagsPlacement' },
])('L02 rejects invalid placement on $field through SDK, standalone and apply ($title, $opts)', async ({ title, opts, field }) => {
  const mutator = LikeC4Mutator.fromFiles(relationPlacementFiles);
  expectRejected(mutator, () => mutator.addRelationship('a', 'b', title, opts as Opts), field);
  const mutation = { op: 'addRelationship', source: 'a', target: 'b', label: title, ...opts };
  expectDeploymentDecodeError(mutation, field);
  const flags = ['--source', 'a', '--target', 'b'];
  if (typeof title === 'string') flags.push('--label', title);
  else if (title) flags.push('--label-text', JSON.stringify(title));
  if ('description' in opts && typeof opts.description === 'string') flags.push('--description', opts.description);
  else if ('description' in opts && opts.description) flags.push('--description-text', JSON.stringify(opts.description));
  if ('technology' in opts && opts.technology) flags.push('--technology', opts.technology);
  if ('textPlacement' in opts) flags.push('--text-placement', JSON.stringify(opts.textPlacement));
  if ('tagsPlacement' in opts && opts.tagsPlacement) flags.push('--tags-placement', opts.tagsPlacement);
  if ('tags' in opts && opts.tags) flags.push('--tags', opts.tags.join(','));
  const standalone = await runDeploymentWrite(relationPlacementFiles, { command: 'add-relationship', flags, output: 'existing' });
  const applied = await runDeploymentWrite(relationPlacementFiles, { mutations: [mutation], output: 'existing' });
  expect(standalone.stderr).toContain('--' + field.replace('Placement', '-placement') + ':');
  expect(applied.stderr).toContain('mutations[0].' + field + ':');
  for (const result of [standalone, applied]) {
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.files).toEqual(relationPlacementFiles);
    expect(result.output).toEqual({ 'sentinel.txt': 'keep' });
  }
});

it('L02 rejects a null creation label without publishing a relationship', () => {
  const m = LikeC4Mutator.fromFiles(relationPlacementFiles);
  const before = m.getRelationships();
  expectRejected(m, () => Reflect.apply(m.addRelationship, m, ['a', 'b', null]), 'label');
  expectDeploymentDecodeError({ op: 'addRelationship', source: 'a', target: 'b', label: null }, 'label');
  expect(m.serialize()).toEqual(relationPlacementFiles);
  expect(m.getRelationships()).toEqual(before);
});

it('L02 forwards both placement fields through standalone and apply while requiring extension consent', async () => {
  const files = { ...relationPlacementFiles, 'ext.c4': "model { extend a -> b 'Reads' { metadata { owner 'ops' } } }\n" };
  const options = { file: 'model.c4', description: 'Rows', tags: ['t'], textPlacement: { description: 'inline' }, tagsPlacement: 'header' } as const;
  const sdk = LikeC4Mutator.fromFiles(files);
  expect(() => sdk.addRelationship('a', 'b', 'Reads', { ...options, tags: ['t'] })).toThrow(expect.objectContaining({ field: 'shared' }));
  expect(sdk.serialize()).toEqual(files);
  const flags = ['--source', 'a', '--target', 'b', '--file', 'model.c4', '--label', 'Reads', '--description', 'Rows',
    '--tags', 't', '--text-placement', '{"description":"inline"}', '--tags-placement', 'header'];
  const m = { op: 'addRelationship', source: 'a', target: 'b', label: 'Reads', ...options };
  const denied = await runDeploymentWrite(files, { mutations: [m], output: 'existing' });
  expect(denied.stderr).toContain('mutations[0].shared:');
  expect(denied.files).toEqual(files);
  expect(denied.output).toEqual({ 'sentinel.txt': 'keep' });
  for (const result of [
    await runDeploymentWrite(files, { command: 'add-relationship', flags: [...flags, '--shared'] }),
    await runDeploymentWrite(files, { mutations: [{ ...m, shared: true }] }),
  ]) {
    expect(result.code, result.stderr).toBe(0);
    expect(result.files['model.c4']).toContain("a -> b 'Reads' 'Rows' #t");
    expect(result.files['ext.c4']).toBe(files['ext.c4']);
    expect((await buildLikeC4Model(result.files)).relations[0]?.metadata?.owner).toBe('ops');
  }
  const legacy = LikeC4Mutator.fromFiles(relationPlacementFiles);
  legacy.addRelationship('a', 'b', '', { file: 'model.c4', description: '', technology: '', tags: ['t'] });
  expect(legacy.serialize()['model.c4']).toContain('a -> b {\n    #t\n  }');
});

const SELECTED_RELATION_BODY = "model {\n  extend app {\n    #t\n  }\n}\nmodel {\n  west = sys { worker = sys }\n"
  + "  shadow = sys\n  extend app {\n    shadow = sys\n  }\n}\n";
const EXTEND = { file: 'selected.c4', occurrence: 2 };

/** Every read the mutator offers, for BI. */
function reads(mutator: LikeC4Mutator): string {
  return JSON.stringify([mutator.listElements(), mutator.getRelationships(), mutator.listViews()]);
}

/** BI: `write` throws an `InvalidWriteError` on `field`; the sources and the reads are unchanged. */
function expectRejected(mutator: LikeC4Mutator, write: () => unknown, field: string): InvalidWriteError {
  const sources = mutator.serialize();
  const before = reads(mutator);
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(mutator.serialize()).toEqual(sources);
  expect(reads(mutator)).toBe(before);
  return error as InvalidWriteError;
}

describe('implicit relationships authored in an extension', SLOW, () => {
  it.each(['worker', 'west.worker'])('uses the selected model scope for %s', async target => {
    const files = { ...FILES, 'selected.c4': SELECTED_RELATION_BODY };
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.addRelationship('app', target, 'coordinates', { extend: EXTEND, kind: 'calls', bidirectional: true });
    const after = mutator.serialize();
    expect(after['model.c4']).toBe(MODEL);
    expect(after['selected.c4']).toBe(SELECTED_RELATION_BODY.replace(
      '  extend app {\n    shadow = sys\n  }',
      "  extend app {\n    shadow = sys\n    -[calls]<-> " + target + " 'coordinates'\n  }",
    ));
    expect(mutator.getRelationships()).toMatchObject([
      { sourceFqn: 'app', targetFqn: 'west.worker', kind: 'calls', bidirectional: true, title: 'coordinates' },
    ]);
    await expectRelationshipsAgreeWithLikeC4(after, mutator.getRelationships());
  });

  it.each([
    { title: 'body-local shadow', target: 'shadow', opts: {}, field: 'target' },
    { title: 'self target', target: 'this', opts: {}, field: 'target' },
    { title: 'undeclared kind', target: 'ext', opts: { kind: 'unknown' }, field: 'kind' },
    { title: 'dot connector with two directions', target: 'ext', opts: { kind: 'calls', kindForm: 'dot', bidirectional: true }, field: 'kindForm' },
  ] as const)('refuses $title before publishing', ({ target, opts, field }) => {
    const mutator = LikeC4Mutator.fromFiles({ ...FILES, 'selected.c4': SELECTED_RELATION_BODY });
    expectRejected(mutator, () => mutator.addRelationship('app', target, 'coordinates', { extend: EXTEND, ...opts }), field);
  });

  it.each([
    { title: 'empty contribution set', matching: false, consent: false },
    { title: 'known contributions without consent', matching: true, consent: false },
    { title: 'known contributions with consent', matching: true, consent: true },
  ])('uses the effective kind title for $title', ({ matching, consent }) => {
    const spec = "specification {\n  element sys\n  relationship calls { title 'From kind' }\n"
      + "  relationship alternate\n  tag t\n  tag u\n}\n";
    const nearMisses = "  extend app -[alternate]-> ext 'From kind' { #u }\n"
      + "  extend app -[calls]<-> ext 'From kind' { #u }\n"
      + "  extend app -[calls]-> other 'From kind' { #u }\n"
      + "  extend app -[calls]-> ext 'Other title' { #u }\n";
    const matchingBlock = matching ? "  extend app -[calls]-> ext 'From kind' { #t }\n" : '';
    const files = {
      ...FILES,
      'spec.c4': spec,
      'selected.c4': SELECTED_RELATION_BODY,
      'contrib.c4': 'model {\n' + matchingBlock + nearMisses + '}\n',
    };
    const mutator = LikeC4Mutator.fromFiles(files);
    const insert = () => mutator.addRelationship('app', 'ext', undefined, { extend: EXTEND, kind: 'calls', shared: consent });
    if (matching && !consent) {
      const error = expectRejected(mutator, insert, 'shared');
      expect(error.related).toEqual([{ file: 'contrib.c4', line: 2, column: 3, construct: 'extend-block' }]);
      return;
    }
    insert();
    expect(mutator.serialize()['selected.c4']).toContain('    -[calls]-> ext\n');
    expect(mutator.serialize()['contrib.c4']).toBe(files['contrib.c4']);
    const relationships = mutator.getRelationships();
    expect(relationships).toHaveLength(1);
    expect(relationships[0]!.extendedBy.map(({ file, tags }) => [file, tags])).toEqual(matching ? [['contrib.c4', ['t']]] : []);
  });

  it.each([
    { title: 'lexical endpoint', source: 'model { known = sys { api = sys } }\nmodel { elsewhere = sys { api = sys } }\n'
        + "model {\n  extend app -> api 'uses' { #u }\n}\n", file: 'uncertain.c4',
      related: { file: 'uncertain.c4', line: 4, column: 3 }, label: 'uses', kind: undefined, target: 'known.api' },
    { title: 'winning kind title', source: 'specification {\n  relationship calls {\n    title\n  }\n}\n', file: 'z-spec.c4',
      related: { file: 'z-spec.c4', line: 3, column: 5 }, label: undefined, kind: 'calls', target: 'ext' },
    { title: 'implicit owner', source: 'model {\n  app = sys\n}\n', file: 'uncertain.c4',
      related: { file: 'selected.c4', line: 2, column: 3 }, label: 'uses', kind: undefined, target: 'ext' },
  ])('requires a proven contribution set despite consent when $title is uncertain', ({ source, file, related, label, kind, target }) => {
    const matching = kind ? 'extend app -[calls]-> ext { #t }' : 'extend app -> ' + target + " 'uses' { #t }";
    const mutator = LikeC4Mutator.fromFiles({
      ...FILES, 'selected.c4': SELECTED_RELATION_BODY, 'contrib.c4': 'model {\n  ' + matching + '\n}\n', [file]: source,
    });
    const error = expectRejected(mutator, () => mutator.addRelationship('app', target, label, { extend: EXTEND, shared: true, kind }), 'source');
    expect(error).toBeInstanceOf(AuthoredExtendError);
    expect(error).toMatchObject({ reason: 'indeterminate-extend-set', related: expect.arrayContaining([expect.objectContaining(related)]) });
  });

  it.each([false, true])('accepts a proven contribution set with an unrelated diagnostic (same file: %s)', sameFile => {
    const damaged = 'model {\n  unrelated =\n}\n';
    const matching = "model {\n  extend app -> ext 'uses' { #t }\n}\n";
    const files = {
      ...FILES, 'selected.c4': SELECTED_RELATION_BODY, 'contrib.c4': (sameFile ? damaged : '') + matching,
      'damaged.c4': sameFile ? 'model {}\n' : damaged,
    };
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.validate()).not.toEqual([]);
    mutator.addRelationship('app', 'ext', 'uses', { extend: EXTEND, shared: true });
    expect(mutator.getRelationships()).toMatchObject([{ title: 'uses', extendedBy: [{ file: 'contrib.c4', tags: ['t'] }] }]);
    expect(mutator.serialize()['damaged.c4']).toBe(files['damaged.c4']);
    expect(mutator.serialize()['contrib.c4']).toBe(files['contrib.c4']);
  });
});

/** The values every spelling of row 146 carries. */
const VALUES: Opts = {
  description: 'Reads the data',
  technology: 'HTTP',
  tags: ['t', 'u'],
  links: [{ url: 'https://example.com/api', label: 'Docs' }],
  metadata: { owner: 'team', zones: ['a', 'b'] },
  style: { line: 'dashed', color: 'red' },
};

describe('every US-8 spelling (row 146)', SLOW, () => {
  it.each([
    ['-[k]->', { kind: 'calls' }, 'top', 'app.api -[calls]-> ext'],
    ['-[k]-> with an explicit bracket form', { kind: 'calls', kindForm: 'bracket' }, 'top', 'app.api -[calls]-> ext'],
    ['.k', { kind: 'calls', kindForm: 'dot' }, 'top', 'app.api .calls ext'],
    ['<->', { bidirectional: true }, 'top', 'app.api <-> ext'],
    ['-[k]<->', { kind: 'calls', bidirectional: true }, 'top', 'app.api -[calls]<-> ext'],
    ['nested ->', {}, 'nested', '-> ext'],
    ['nested <->', { bidirectional: true }, 'nested', '<-> ext'],
    ['nested -[k]->', { kind: 'calls' }, 'nested', '-[calls]-> ext'],
    ['nested -[k]<->', { kind: 'calls', bidirectional: true }, 'nested', '-[calls]<-> ext'],
    ['nested .k', { kind: 'calls', kindForm: 'dot' }, 'nested', '.calls ext'],
  ] as const)('%s', async (_label, form, placement, connector) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    m.addRelationship('app.api', 'ext', 'reads', { ...VALUES, ...form, placement });
    const after = m.serialize();
    expect(after['spec.c4']).toBe(SPEC);
    expect(after['model.c4']).toContain(
      placement === 'top' ? `\n  ${connector} 'reads' {\n` : `\n    api = sys 'API' {\n      ${connector} 'reads' {\n`,
    );
    const added = m.getRelationships().find((r) => r.title === 'reads');
    expect(added).toMatchObject({
      sourceFqn: 'app.api',
      targetFqn: 'ext',
      bidirectional: 'bidirectional' in form,
      ...('kind' in form && { kind: 'calls' }),
    });
    await expectRelationshipsAgreeWithLikeC4(after, m.getRelationships());
    await expectAcceptedWrite(FILES, after);
  });
});

describe('the nested target (row 147)', SLOW, () => {
  it.each([
    ['a sibling, bare', 'app.db', '-> db'],
    ['a distant element, qualified', 'other.api', '-> other.api'],
  ] as const)('writes %s and gives the bodiless source a body', async (_label, target, line) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    m.addRelationship('app.api', target, 'uses', { placement: 'nested' });
    const after = m.serialize();
    expect(after['model.c4']).toBe(MODEL.replace("    api = sys 'API'\n", `    api = sys 'API' {\n      ${line} 'uses'\n    }\n`));
    const model = await buildLikeC4Model(after);
    expect(model.relations.map((r) => [r.source.model, r.target.model, r.title])).toEqual([['app.api', target, 'uses']]);
    await expectAcceptedWrite(FILES, after);
  });
});

describe('the file of a top-level relationship (row 148)', SLOW, () => {
  it('writes into a chosen file with a model block', async () => {
    const files = { ...FILES, 'other.c4': "model {\n  extra = sys 'Extra'\n}\n" };
    const m = LikeC4Mutator.fromFiles(files);
    m.addRelationship('app', 'ext', 'uses', { file: 'other.c4' });
    const after = m.serialize();
    expect(after).toEqual({ ...files, 'other.c4': "model {\n  extra = sys 'Extra'\n  app -> ext 'uses'\n}\n" });
    await expectAcceptedWrite(files, after);
  });

  it.each(['LF', 'CRLF'] as const)('preserves the model prefix before an inline closing brace (%s)', async (ending) => {
    const eol = ending === 'CRLF' ? '\r\n' : '\n';
    const prefix = ['model {', '', '\t// Keep this comment and the preceding blank line', '  a = sys', '  b = sys', "  b -> a 'Existing'"].join(eol);
    const suffix = eol + '// Keep the following line' + eol;
    const files = { 'spec.c4': SPEC, 'model.c4': prefix + '}' + suffix };
    const mutator = LikeC4Mutator.fromFiles(files);

    mutator.addRelationship('a', 'b', 'Added');

    const after = mutator.serialize();
    expect(after).toEqual({ ...files, 'model.c4': prefix + eol + "  a -> b 'Added'" + eol + '}' + suffix });
    await expectRelationshipsAgreeWithLikeC4(after, mutator.getRelationships());
    await expectAcceptedWrite(files, after);
  });

  it('creates a model block in a chosen file without one', async () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    m.addRelationship('app', 'ext', 'uses', { file: 'spec.c4' });
    const after = m.serialize();
    expect(after).toEqual({ ...FILES, 'spec.c4': `${SPEC}\nmodel {\n  app -> ext 'uses'\n}\n` });
    await expectAcceptedWrite(FILES, after);
  });

  it('takes the first file in LikeC4’s document order by default, not the first loaded', async () => {
    // P: `z.c4` is loaded first; LikeC4 orders `a/m.c4` before it.
    const files = { 'z.c4': `${SPEC}model {\n  app = sys 'App'\n}\n`, 'a/m.c4': "model {\n  ext = sys 'Ext'\n}\n" };
    expect(Object.keys(files)[0]).toBe('z.c4');
    const m = LikeC4Mutator.fromFiles(files);
    m.addRelationship('app', 'ext', 'uses');
    const after = m.serialize();
    expect(after).toEqual({ ...files, 'a/m.c4': "model {\n  ext = sys 'Ext'\n  app -> ext 'uses'\n}\n" });
    await expectAcceptedWrite(files, after);
  });
});

describe('an extend block with the new identity (row 149)', SLOW, () => {
  const EXT = "model {\n  extend app.api -[calls]-> ext 'reads' {\n    #t\n  }\n}\n";
  const files: Files = { ...FILES, 'ext.c4': EXT };

  it('rejects the relationship on shared, listing the block', () => {
    const m = LikeC4Mutator.fromFiles(files);
    const error = expectRejected(m, () => m.addRelationship('app.api', 'ext', 'reads', { kind: 'calls' }), 'shared');
    expect(error.related).toEqual([{ file: 'ext.c4', line: 2, column: 3, construct: 'extend-block' }]);
  });

  it('accepts it with shared, and the block applies', async () => {
    const m = LikeC4Mutator.fromFiles(files);
    m.addRelationship('app.api', 'ext', 'reads', { kind: 'calls', shared: true });
    const after = m.serialize();
    const [added] = m.getRelationships();
    expect(added).toMatchObject({ sourceFqn: 'app.api', targetFqn: 'ext', kind: 'calls', tags: ['t'] });
    await expectRelationshipsAgreeWithLikeC4(after, m.getRelationships());
    await expectAcceptedWrite(files, after);
  });

  it('accepts a relationship of another direction without shared', async () => {
    const m = LikeC4Mutator.fromFiles(files);
    m.addRelationship('app.api', 'ext', 'reads', { kind: 'calls', bidirectional: true });
    const after = m.serialize();
    const [added] = m.getRelationships();
    expect(added).toMatchObject({ bidirectional: true, extendedBy: [] });
    await expectRelationshipsAgreeWithLikeC4(after, m.getRelationships());
  });
});

describe('a refused edit (row 150)', () => {
  // The file the relationship goes into has a syntax error, so the edited file would not parse.
  const BROKEN: Files = { 'spec.c4': SPEC, 'model.c4': `${MODEL}deployment {\n  = =\n}\n` };

  it.each([
    ['top level', {}, 'file'],
    ['nested', { placement: 'nested' }, 'source'],
  ] as const)('is an InvalidWriteError on the input that addresses the text: %s', (_label, opts, field) => {
    const m = LikeC4Mutator.fromFiles(BROKEN);
    // P: the loaded file does not parse.
    expect(m.validate().length).toBeGreaterThan(0);
    expectRejected(m, () => m.addRelationship('app.api', 'ext', 'x', opts as Opts), field);
  });
});

describe('rejections (row 150)', () => {
  it.each([
    ['an undeclared kind', 'app.api', 'ext', { kind: 'nope' }, 'kind'],
    ['an unknown placement', 'app.api', 'ext', { placement: 'side' }, 'placement'],
    ['an unknown kind form', 'app.api', 'ext', { kind: 'calls', kindForm: 'arrow' }, 'kindForm'],
    ['the dot form without a kind', 'app.api', 'ext', { kindForm: 'dot' }, 'kindForm'],
    ['the dot form with bidirectional', 'app.api', 'ext', { kind: 'calls', kindForm: 'dot', bidirectional: true }, 'kindForm'],
    ['file with nested placement', 'app.api', 'ext', { placement: 'nested', file: 'model.c4' }, 'file'],
    ['an unresolved target', 'app.api', 'nowhere', {}, 'target'],
    ['an unresolved source', 'nowhere', 'ext', {}, 'source'],
    ['a self-relationship', 'app.api', 'app.api', {}, 'target'],
    ['parent and child', 'app', 'app.api', {}, 'target'],
    ['parent and child, nested', 'app', 'app.db', { placement: 'nested' }, 'target'],
  ] as const)('rejects %s', (_label, source, target, opts, field) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    expectRejected(m, () => m.addRelationship(source, target, 'x', opts as Opts), field);
  });
});

describe('a nested target no written form reaches (row 147)', () => {
  it('rejects it on target when a child of the source takes every form', () => {
    // A top-level `db` next to the child `app.db`: inside app's body `db` links to the child, and the FQN `db` is that same text.
    const files: Files = { 'spec.c4': SPEC, 'model.c4': MODEL.replace("  ext = sys 'Ext'\n", "  ext = sys 'Ext'\n  db = sys 'Top DB'\n") };
    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, () => m.addRelationship('app', 'db', 'x', { placement: 'nested' }), 'target');
  });
});

describe('an extend block with the untitled identity (row 149)', () => {
  it('rejects an untitled relationship on shared', () => {
    const files: Files = { ...FILES, 'ext.c4': 'model {\n  extend app.api -> ext {\n    #t\n  }\n}\n' };
    const m = LikeC4Mutator.fromFiles(files);
    const error = expectRejected(m, () => m.addRelationship('app.api', 'ext'), 'shared');
    expect(error.related).toEqual([{ file: 'ext.c4', line: 2, column: 3, construct: 'extend-block' }]);
  });
});
