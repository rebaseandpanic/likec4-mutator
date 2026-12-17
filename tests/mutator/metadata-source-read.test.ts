/**
 * The metadata source read `getMetadataSource` (lc4m-15.79 US-5, ИНВ-5,
 * ИНВ-7, ИНВ-8, ИНВ-10): rows 35–39 of the test plan and the review
 * regressions №7 (an extension recovered without its closing brace) and №8
 * (subject order independent of the order files are given).
 *
 * Expected ranges are written as the literal slice of the fixture they
 * cover; `at` turns a slice into the range it must have.
 */
import { describe, expect, it } from 'vitest';
import {
  AuthoredExtendError,
  DeploymentRelationshipAmbiguityError,
  InvalidWriteError,
  LikeC4Mutator,
  LikeC4Workspace,
  MetadataOccurrenceError,
  RelationshipAmbiguityError,
  type MetadataOwner,
  type MetadataSourceInfo,
  type MetadataValueForm,
  type SourceRange,
} from '../../src/index.js';

/** The range of the first occurrence of `slice` in `text` at or after `from`. */
function at(text: string, slice: string, from = 0): SourceRange {
  const offset = text.indexOf(slice, from);
  if (offset < 0) throw new Error(`fixture: ${JSON.stringify(slice)} not found`);
  const before = text.slice(0, offset);
  return { offset, end: offset + slice.length, line: before.split('\n').length - 1, column: offset - (before.lastIndexOf('\n') + 1) };
}

type Attribute = readonly [key: string, occurrence: number, slice: string, value?: string | boolean | string[], form?: MetadataValueForm];

/**
 * A block expected in `file`: its literal text, read flag and attributes,
 * each attribute's text looked up after the previous one.
 */
function block(files: Record<string, string>, file: string, number: number, slice: string, attributes: readonly Attribute[]) {
  const text = files[file]!;
  const range = at(text, slice);
  let cursor = range.offset;
  return {
    block: number,
    file,
    sourceRange: range,
    read: number === 1,
    attributes: attributes.map(([key, occurrence, attribute, value, form]) => {
      const sourceRange = at(text, attribute, cursor);
      cursor = sourceRange.end;
      return { key, occurrence, sourceRange, ...(form !== undefined && { value, form }) };
    }),
  };
}

function refusal(read: () => unknown): InvalidWriteError {
  try {
    read();
  } catch (error) {
    if (error instanceof InvalidWriteError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

const spec = 'specification {\n  element service\n  deploymentNode zone\n}\n';

describe('row 35: blocks and attributes of every owner kind', () => {
  const files: Record<string, string> = {
    'spec.c4': spec,
    'model.c4': `model {
  service api {
    metadata {
      owner 'it\\'s'
      tags ['x', 'it\\'s', ' y  z ']
      owner: "two";
      on true
    }
    metadata { late 'l' }
  }
  service db
  api -> db {
    metadata { r 'a'; r 'b' }
    metadata { r2 false }
  }
}
`,
    'ext.c4': `model {
  extend api {
    metadata { e 'x' }
    metadata { e2 'y' }
  }
  extend api -> db {
    metadata { re 'x' }
    metadata { re2 'y' }
  }
}
deployment {
  extend prod {
    metadata { de 'x' }
    metadata { de2 'y' }
  }
}
`,
    'deploy.c4': `deployment {
  zone prod {
    metadata { n 'x' }
    metadata { n2 'y' }
    inst = instanceOf api {
      metadata { i 'x' }
      metadata { i2 'y' }
    }
  }
  zone east
  east -> prod {
    metadata { dr 'x' }
    metadata { dr2 'y' }
  }
}
`,
  };
  const m = LikeC4Mutator.fromFiles(files);

  it('reads the declaration: numbers from 1, only the first block read, occurrences per key, decoded values not normalized', () => {
    expect(m.validate()).toEqual([]);
    expect(m.getMetadataSource({ element: 'api' }).blocks).toEqual([
      block(files, 'model.c4', 1, `metadata {
      owner 'it\\'s'
      tags ['x', 'it\\'s', ' y  z ']
      owner: "two";
      on true
    }`, [
        ['owner', 1, "owner 'it\\'s'", "it's", 'text'],
        ['tags', 1, "tags ['x', 'it\\'s', ' y  z ']", ['x', "it's", ' y  z '], 'array'],
        ['owner', 2, 'owner: "two";', 'two', 'text'],
        ['on', 1, 'on true', true, 'boolean'],
      ]),
      block(files, 'model.c4', 2, "metadata { late 'l' }", [['late', 1, "late 'l'", 'l', 'text']]),
    ]);
  });

  it.each<[string, MetadataOwner, string, readonly [string, readonly Attribute[]][], number?]>([
    ['an element extension', { elementExtend: { fqn: 'api', file: 'ext.c4' } }, 'ext.c4',
      [["metadata { e 'x' }", [['e', 1, "e 'x'", 'x', 'text']]], ["metadata { e2 'y' }", [['e2', 1, "e2 'y'", 'y', 'text']]]]],
    ['a relationship', { relationship: { source: 'api', target: 'db' } }, 'model.c4',
      [["metadata { r 'a'; r 'b' }", [['r', 1, "r 'a';", 'a', 'text'], ['r', 2, "r 'b'", 'b', 'text']]],
        ['metadata { r2 false }', [['r2', 1, 'r2 false', false, 'boolean']]]]],
    ['a relationship extension', { relationshipExtend: { source: 'api', target: 'db', file: 'ext.c4' } }, 'ext.c4',
      [["metadata { re 'x' }", [['re', 1, "re 'x'", 'x', 'text']]], ["metadata { re2 'y' }", [['re2', 1, "re2 'y'", 'y', 'text']]]]],
    ['a deployment node', { deploymentNode: 'prod' }, 'deploy.c4',
      [["metadata { n 'x' }", [['n', 1, "n 'x'", 'x', 'text']]], ["metadata { n2 'y' }", [['n2', 1, "n2 'y'", 'y', 'text']]]]],
    ['a deployment extension', { deploymentExtend: { node: 'prod', file: 'ext.c4' } }, 'ext.c4',
      [["metadata { de 'x' }", [['de', 1, "de 'x'", 'x', 'text']]], ["metadata { de2 'y' }", [['de2', 1, "de2 'y'", 'y', 'text']]]]],
    ['an instance', { deploymentInstance: 'prod.inst' }, 'deploy.c4',
      [["metadata { i 'x' }", [['i', 1, "i 'x'", 'x', 'text']]], ["metadata { i2 'y' }", [['i2', 1, "i2 'y'", 'y', 'text']]]]],
    ['a deployment relationship', { deploymentRelationship: { source: { id: 'east' }, target: { id: 'prod' } } }, 'deploy.c4',
      [["metadata { dr 'x' }", [['dr', 1, "dr 'x'", 'x', 'text']]], ["metadata { dr2 'y' }", [['dr2', 1, "dr2 'y'", 'y', 'text']]]]],
  ])('reads only the own body of %s', (_, owner, file, expected) => {
    expect(m.getMetadataSource(owner).blocks).toEqual(expected.map(([slice, attributes], index) => block(files, file, index + 1, slice, attributes)));
  });
});

describe('row 36: owners without blocks, erroneous and read-only files', () => {
  it('an owner without a block and an instance without its own have no blocks; the instance reports the inherited map', () => {
    const files = { 'a.c4': spec + `model {
  service api {
    metadata { owner 'team' }
  }
  service db
}
deployment {
  zone prod {
    inst = instanceOf api
  }
}
` };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.getMetadataSource({ element: 'db' })).toEqual({
      subjects: [{ type: 'element', fqn: 'db', file: 'a.c4', sourceRange: at(files['a.c4'], 'service db'), present: true, metadata: {} }],
      blocks: [],
    });
    expect(m.getMetadataSource({ deploymentInstance: 'prod.inst' })).toEqual({
      subjects: [{
        type: 'deploymentInstance', id: 'prod.inst', file: 'a.c4', sourceRange: at(files['a.c4'], 'inst = instanceOf api'),
        present: true, metadata: { owner: 'team' },
      }],
      blocks: [],
    });
  });

  it('reads a file with syntax errors and reports the recovered attribute without a value, counted', () => {
    const files = { 'a.c4': spec + `model {
  service api {
    metadata {
      k 'v'
      k
    }
  }
}
` };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.validate()).not.toEqual([]);
    expect(m.getMetadataSource({ element: 'api' }).blocks).toEqual([
      block(files, 'a.c4', 1, "metadata {\n      k 'v'\n      k\n    }", [['k', 1, "k 'v'", 'v', 'text'], ['k', 2, 'k']]),
    ]);
    const [attribute] = m.getMetadataSource({ element: 'api' }).blocks[0]!.attributes.slice(1);
    expect(attribute).not.toHaveProperty('value');
    expect(attribute).not.toHaveProperty('form');
  });

  it('reads a block recovered without its opening brace', () => {
    const files = { 'a.c4': spec + "model {\n  service api {\n    metadata\n      k 'v'\n    }\n  }\n}\n" };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.validate()).not.toEqual([]);
    expect(m.getMetadataSource({ element: 'api' }).blocks).toEqual([
      block(files, 'a.c4', 1, "metadata\n      k 'v'\n    }", [['k', 1, "k 'v'", 'v', 'text']]),
    ]);
  });

  it.each<[string, string, Attribute]>([
    ['an empty array: recovered without a value', 'k []', ['k', 1, 'k []']],
    ['a trailing comma: the written item is the value', "j ['a', ]", ['j', 1, "j ['a', ]", ['a'], 'array']],
  ])('reads an array in a file with syntax errors, %s', (_, attribute, expected) => {
    const files = { 'a.c4': spec + `model {\n  service api {\n    metadata {\n      ${attribute}\n    }\n  }\n}\n` };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.validate()).not.toEqual([]);
    expect(m.getMetadataSource({ element: 'api' }).blocks).toEqual([
      block(files, 'a.c4', 1, `metadata {\n      ${attribute}\n    }`, [expected]),
    ]);
  });

  it('reads a block on the first line of a file: line 0, its columns from the line start', () => {
    const files = { 'spec.c4': spec, 'one.c4': "model { service api { metadata { k 'v' } } }" };
    expect(LikeC4Mutator.fromFiles(files).getMetadataSource({ element: 'api' }).blocks).toEqual([{
      block: 1, file: 'one.c4', sourceRange: { offset: 22, end: 40, line: 0, column: 22 }, read: true,
      attributes: [{ key: 'k', occurrence: 1, sourceRange: { offset: 33, end: 38, line: 0, column: 33 }, value: 'v', form: 'text' }],
    }]);
  });

  it('reads an extension in a file with syntax errors, where the write refuses the file', () => {
    const files = { 'base.c4': spec + 'model {\n  service a\n}\n', 'ext.c4': "model {\n  extend a {\n    metadata { k 'x' }\n    title\n  }\n}\n" };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.getMetadataSource({ elementExtend: { fqn: 'a', file: 'ext.c4' } }).blocks).toEqual([
      block(files, 'ext.c4', 1, "metadata { k 'x' }", [['k', 1, "k 'x'", 'x', 'text']]),
    ]);
    expect(refusal(() => m.updateElementExtend({ fqn: 'a', file: 'ext.c4' }, { metadata: { k: 'y' } }))).toMatchObject({ reason: 'unusable-extend-file' });
  });

  it('reads a read-only file of a bound project, where the update is refused', async () => {
    const files = { 'shared/s.c4': spec + "model {\n  service api {\n    metadata { k 'ro' }\n  }\n}\n", 'app/a.c4': 'model { }\n' };
    const m = (await LikeC4Workspace.fromFiles({
      rootName: 'workspace', files, configs: { 'app/likec4.config.json': JSON.stringify({ name: 'app', include: { paths: ['../shared'] } }) },
    })).bind('app');
    expect(m.getMetadataSource({ element: 'api' }).blocks).toEqual([
      block(files, 'shared/s.c4', 1, "metadata { k 'ro' }", [['k', 1, "k 'ro'", 'ro', 'text']]),
    ]);
    expect(refusal(() => m.updateElement('api', { metadata: { k: 'x' } })).field).toBe('fqn');
  });
});

describe('row 37 and regression №8: subjects', () => {
  const z = spec + "model {\n  service s\n  service t\n  s -> t {\n    metadata { z 'z' }\n  }\n}\n";
  const a = "model {\n  s -> t\n  s -> t\n  t -> s\n  extend s -> t { metadata { k 'v'; flag true } }\n}\n";
  const second = a.indexOf('  s -> t', a.indexOf('s -> t') + 1);
  const expected = [
    { type: 'relationship', sourceFqn: 's', targetFqn: 't', bidirectional: false, file: 'a.c4', sourceRange: at(a, 's -> t'),
      present: true, metadata: { k: 'v', flag: true } },
    { type: 'relationship', sourceFqn: 's', targetFqn: 't', bidirectional: false, file: 'a.c4', sourceRange: at(a, 's -> t', second),
      present: true, metadata: { k: 'v', flag: true } },
    { type: 'relationship', sourceFqn: 's', targetFqn: 't', bidirectional: false, file: 'z.c4',
      sourceRange: at(z, "s -> t {\n    metadata { z 'z' }\n  }"), present: true, metadata: { z: 'z', k: 'v', flag: true } },
  ];
  const owner: MetadataOwner = { relationshipExtend: { source: 's', target: 't', file: 'a.c4', position: { file: 'a.c4', line: 2, column: 3 } } };

  it.each([['z.c4', 'a.c4'], ['a.c4', 'z.c4']])('a shared extension reports each recipient once, by file then position, files given as %s, %s', (...order) => {
    const files = Object.fromEntries(order.map(file => [file, file === 'z.c4' ? z : a]));
    const info = LikeC4Mutator.fromFiles(files).getMetadataSource(owner);
    expect(info.subjects).toEqual(expected);
    expect(info.subjects.map(subject => files[subject.file]!.slice(subject.sourceRange.offset, subject.sourceRange.end)))
      .toEqual(['s -> t', 's -> t', "s -> t {\n    metadata { z 'z' }\n  }"]);
  });

  it.each([['z.c4', 'a.c4'], ['a.c4', 'z.c4']])('the file order holds where the later file\'s recipient has the smaller offset, files given as %s, %s', (...order) => {
    // A comment line moves the recipients of a.c4 past the one of z.c4.
    const prefix = `// ${'x'.repeat(200)}\n`;
    const files = Object.fromEntries(order.map(file => [file, file === 'z.c4' ? z : prefix + a]));
    const shifted = { relationshipExtend: { source: 's', target: 't', file: 'a.c4', position: { file: 'a.c4', line: 3, column: 3 } } };
    const info = LikeC4Mutator.fromFiles(files).getMetadataSource(shifted);
    expect(info.subjects.map(subject => [subject.file, subject.sourceRange.offset])).toEqual([
      ['a.c4', prefix.length + at(a, 's -> t').offset], ['a.c4', prefix.length + second + 2], ['z.c4', at(z, 's -> t {').offset],
    ]);
  });

  it('a relationship with the coordinates of one in another file reports its own file and map', () => {
    const m = LikeC4Mutator.fromFiles({ 'z.c4': z, 'a.c4': a });
    expect(m.getMetadataSource({ relationship: { source: 's', target: 't', position: { file: 'z.c4', line: 8, column: 3 } } }).subjects)
      .toEqual([expected[2]]);
    expect(m.getMetadataSource({ relationship: { source: 't', target: 's' } }).subjects).toEqual([{
      type: 'relationship', sourceFqn: 't', targetFqn: 's', bidirectional: false, file: 'a.c4', sourceRange: at(a, 't -> s'), present: true, metadata: {},
    }]);
  });

  it('two relationships at the same range in two files: each selector reports its own file, blocks and map (review w2 finding 10)', () => {
    // Equal prefixes and lengths: only the file tells the two relationships apart.
    const files = {
      'spec.c4': spec,
      'p.c4': "model {\n  service s\n  service t\n  s -> t {\n    metadata { k 'p' }\n  }\n}\n",
      'q.c4': "model {\n  service u\n  service v\n  s -> t {\n    metadata { k 'q' }\n  }\n}\n",
    };
    const range = { offset: 34, end: 69, line: 3, column: 2 };
    const blockRange = { offset: 47, end: 65, line: 4, column: 4 };
    const attributeRange = { offset: 58, end: 63, line: 4, column: 15 };
    const m = LikeC4Mutator.fromFiles(files);
    for (const [file, value] of [['p.c4', 'p'], ['q.c4', 'q']] as const) {
      const info = m.getMetadataSource({ relationship: { source: 's', target: 't', position: { file, line: 4, column: 3 } } });
      expect(info.subjects).toEqual([{
        type: 'relationship', sourceFqn: 's', targetFqn: 't', bidirectional: false, file, sourceRange: range, present: true, metadata: { k: value },
      }]);
      expect(info.blocks).toEqual([{
        block: 1, file, sourceRange: blockRange, read: true,
        attributes: [{ key: 'k', occurrence: 1, sourceRange: attributeRange, value, form: 'text' }],
      }]);
    }
    // The two relationships share the range exactly: only the file tells them apart.
    const ranges = (['p.c4', 'q.c4'] as const).map((file) =>
      m.getMetadataSource({ relationship: { source: 's', target: 't', position: { file, line: 4, column: 3 } } }).subjects[0]!.sourceRange);
    expect(ranges[0]).toEqual(ranges[1]);
  });

  it('identifies a relationship and a deployment relationship by kind and title, which are absent when not written or empty', () => {
    const files = { 'a.c4': spec.replace('}\n', '  relationship calls\n}\n') + "model {\n  service api\n  service db\n  api -[calls]-> db 'reads'\n" +
      "  db -> api ''\n  api -> api\n}\ndeployment {\n  zone east\n  zone prod\n  east -[calls]-> prod 'reads'\n  east -> prod\n}\n" };
    const text = files['a.c4'];
    const m = LikeC4Mutator.fromFiles(files);
    const subjects = (owner: MetadataOwner) => m.getMetadataSource(owner).subjects;
    const relationship = (source: string, target: string, written: string) => ({
      type: 'relationship', sourceFqn: source, targetFqn: target, bidirectional: false, file: 'a.c4', sourceRange: at(text, written), present: true, metadata: {},
    });
    expect(subjects({ relationship: { source: 'api', target: 'db' } })).toStrictEqual([{ ...relationship('api', 'db', "api -[calls]-> db 'reads'"), kind: 'calls', title: 'reads' }]);
    expect(subjects({ relationship: { source: 'db', target: 'api' } })).toStrictEqual([relationship('db', 'api', "db -> api ''")]);
    expect(subjects({ relationship: { source: 'api', target: 'api' } })).toStrictEqual([relationship('api', 'api', 'api -> api')]);
    const deployment = (written: string) => ({
      type: 'deploymentRelationship', source: { id: 'east' }, target: { id: 'prod' }, bidirectional: false, file: 'a.c4',
      sourceRange: at(text, written), present: true, metadata: {},
    });
    const address = (occurrence: number) => ({ deploymentRelationship: { source: { id: 'east' }, target: { id: 'prod' }, address: { file: 'a.c4', occurrence } } });
    expect(subjects(address(1))).toStrictEqual([{ ...deployment("east -[calls]-> prod 'reads'"), kind: 'calls', title: 'reads' }]);
    expect(subjects(address(2))).toStrictEqual([deployment('east -> prod')]);
  });

  it('identifies a bidirectional relationship, the subjects of every owner kind and an instance absent from the model', () => {
    const files = { 'a.c4': spec + `model {
  service api {
    metadata { owner 'team'; on true; list ['b', 'a'] }
  }
  service db
  api <-> db { metadata { k 'v' } }
  extend api { metadata { e 'x' } }
}
deployment {
  zone prod {
    metadata { n 'x' }
    inst = instanceOf api { metadata { i 'x' } }
    ghost = instanceOf missing
  }
  zone east
  extend prod { metadata { de 'y' } }
  east -> prod { metadata { dr 'x' } }
}
` };
    const text = files['a.c4'];
    const m = LikeC4Mutator.fromFiles(files);
    const element = { type: 'element', fqn: 'api', file: 'a.c4', sourceRange: at(text, "service api {\n    metadata { owner 'team'; on true; list ['b', 'a'] }\n  }"),
      present: true, metadata: { owner: 'team', on: true, list: ['b', 'a'], e: 'x' } };
    const node = {
      type: 'deploymentNode', id: 'prod', file: 'a.c4',
      sourceRange: at(text, "zone prod {\n    metadata { n 'x' }\n    inst = instanceOf api { metadata { i 'x' } }\n    ghost = instanceOf missing\n  }"),
      present: true, metadata: { n: 'x', de: 'y' },
    };
    const subjects = (owner: MetadataOwner) => m.getMetadataSource(owner).subjects;
    expect(subjects({ element: 'api' })).toEqual([element]);
    expect(subjects({ elementExtend: { fqn: 'api', file: 'a.c4' } })).toEqual([element]);
    expect(subjects({ relationship: { source: 'api', target: 'db' } })).toEqual([{
      type: 'relationship', sourceFqn: 'api', targetFqn: 'db', bidirectional: true, file: 'a.c4',
      sourceRange: at(text, "api <-> db { metadata { k 'v' } }"), present: true, metadata: { k: 'v' },
    }]);
    expect(subjects({ deploymentNode: 'prod' })).toEqual([node]);
    expect(subjects({ deploymentExtend: { node: 'prod', file: 'a.c4' } })).toEqual([node]);
    expect(subjects({ deploymentInstance: 'prod.inst' })).toEqual([{
      type: 'deploymentInstance', id: 'prod.inst', file: 'a.c4', sourceRange: at(text, "inst = instanceOf api { metadata { i 'x' } }"),
      present: true, metadata: { i: 'x' },
    }]);
    expect(subjects({ deploymentInstance: 'prod.ghost' })).toEqual([{
      type: 'deploymentInstance', id: 'prod.ghost', file: 'a.c4', sourceRange: at(text, 'ghost = instanceOf missing'), present: false, metadata: {},
    }]);
    expect(subjects({ deploymentRelationship: { source: { id: 'east' }, target: { id: 'prod' } } })).toEqual([{
      type: 'deploymentRelationship', source: { id: 'east' }, target: { id: 'prod' }, bidirectional: false, file: 'a.c4',
      sourceRange: at(text, "east -> prod { metadata { dr 'x' } }"), present: true, metadata: { dr: 'x' },
    }]);
  });
});

describe('row 38: owner selection for the read', () => {
  it('an FQN declared in several files selects the first file in load order, the one updateElement edits', () => {
    const files = { 'b.c4': spec + "model { service x { metadata { f 'b' } } }\n", 'a.c4': "model { service x { metadata { f 'a' } } }\n" };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.getMetadataSource({ element: 'x' }).blocks.map(b => b.file)).toEqual(['b.c4']);
    expect(m.updateElement('x', { metadata: { f: 'n' } })).toEqual({ changedFiles: ['b.c4'] });
  });

  it('an element absent in flat mode and one known only through an import are not found', async () => {
    const flat = refusal(() => LikeC4Mutator.fromFiles({ 'a.c4': spec + 'model { service a }\n' }).getMetadataSource({ element: '@lib.a' }));
    expect(flat).toBeInstanceOf(MetadataOccurrenceError);
    expect(flat).toMatchObject({ field: 'owner.element', reason: 'owner-not-found' });
    const m = (await LikeC4Workspace.fromFiles({
      rootName: 'workspace',
      files: { 'lib/l.c4': spec + 'model { service shared }\n', 'app/m.c4': "import { shared } from 'lib'\nmodel { service own }\n" },
      configs: { 'lib/likec4.config.json': JSON.stringify({ name: 'lib' }), 'app/likec4.config.json': JSON.stringify({ name: 'app' }) },
    })).bind('app');
    for (const element of ['shared', '@lib.shared']) {
      const error = refusal(() => m.getMetadataSource({ element }));
      expect(error).toBeInstanceOf(MetadataOccurrenceError);
      expect(error).toMatchObject({ field: 'owner.element', reason: 'owner-not-found' });
    }
  });

  it('duplicates follow the update selectors; a shared extension needs no consent to be read', () => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': spec + "model {\n  service s\n  service t\n  s -> t\n  s -> t\n  extend s -> t { metadata { k 'v' } }\n}\n" });
    const ambiguous = refusal(() => m.getMetadataSource({ relationship: { source: 's', target: 't' } }));
    expect(ambiguous).toBeInstanceOf(RelationshipAmbiguityError);
    expect(ambiguous.field).toBe('owner.relationship.source');
    const extension = { source: 's', target: 't', file: 'a.c4', position: { file: 'a.c4', line: 8, column: 3 } };
    expect(m.getMetadataSource({ relationshipExtend: extension }).subjects).toHaveLength(2);
    expect(refusal(() => m.updateRelationshipExtend(extension, { metadata: { k: 'w' } })).field).toBe('shared');
  });

  it('reads a deployment relationship addressed in a read-only file; an ambiguous one names its candidates with their real editability', async () => {
    const files = {
      'shared/s.c4': spec + 'deployment {\n  zone east\n  zone west\n  east -> west { metadata { k \'ro\' } }\n}\n',
      'app/d.c4': 'deployment {\n  east -> west\n}\n',
    };
    const m = (await LikeC4Workspace.fromFiles({
      rootName: 'workspace', files, configs: { 'app/likec4.config.json': JSON.stringify({ name: 'app', include: { paths: ['../shared'] } }) },
    })).bind('app');
    const selector = { source: { id: 'east' }, target: { id: 'west' } };
    expect(m.getMetadataSource({ deploymentRelationship: { ...selector, address: { file: 'shared/s.c4', occurrence: 1 } } }).blocks).toEqual([
      block(files, 'shared/s.c4', 1, "metadata { k 'ro' }", [['k', 1, "k 'ro'", 'ro', 'text']]),
    ]);
    const ambiguous = refusal(() => m.getMetadataSource({ deploymentRelationship: selector }));
    expect(ambiguous).toBeInstanceOf(DeploymentRelationshipAmbiguityError);
    expect(ambiguous.field).toBe('owner.deploymentRelationship.source');
    expect((ambiguous as DeploymentRelationshipAmbiguityError).candidates).toEqual([
      { ...selector, bidirectional: false, address: { file: 'app/d.c4', occurrence: 1 }, editable: true },
      { ...selector, bidirectional: false, address: { file: 'shared/s.c4', occurrence: 1 }, editable: false },
    ]);
  });
});

describe('row 39: refusals of the read', () => {
  const files = { 'a.c4': spec + "model {\n  service api { metadata { k 'v' } }\n}\ndeployment {\n  zone east\n  zone west\n}\n" };
  const m = LikeC4Mutator.fromFiles(files);

  it.each<[string, unknown, string]>([
    ['not an object', 'api', 'owner'],
    ['an array', [{ element: 'api' }], 'owner'],
    ['no key', {}, 'owner'],
    ['two keys', { element: 'api', deploymentNode: 'east' }, 'owner'],
    ['an unknown key', { view: 'index' }, 'owner'],
    ['an empty scalar selector', { element: '' }, 'owner.element'],
    ['a scalar selector that is not a string', { deploymentInstance: 3 }, 'owner.deploymentInstance'],
    ['a relationship selector without its target', { relationship: { source: 'nope' } }, 'owner.relationship.target'],
    ['a relationship selector with an unknown field', { relationship: { source: 'api', target: 'api', bogus: 1 } }, 'owner.relationship.bogus'],
  ])('refuses %s as invalid-owner on its field', (_, owner, field) => {
    const error = refusal(() => m.getMetadataSource(owner as MetadataOwner));
    expect(error).toBeInstanceOf(MetadataOccurrenceError);
    expect(error).toMatchObject({ field, reason: 'invalid-owner' });
  });

  it('keeps the class of a reused selector check under the prefixed field, before any later step', () => {
    const shape = refusal(() => m.getMetadataSource({ elementExtend: { fqn: 'nope' } as never }));
    expect(shape.constructor).toBe(InvalidWriteError);
    expect(shape.field).toBe('owner.elementExtend.file');
    const endpoint = refusal(() => m.getMetadataSource({ deploymentRelationship: { source: 'east' } as never }));
    expect(endpoint.constructor).toBe(InvalidWriteError);
    expect(endpoint.field).toBe('owner.deploymentRelationship.source');
    const extension = refusal(() => m.getMetadataSource({ deploymentExtend: { node: 'east', file: 'a.c4' } }));
    expect(extension).toBeInstanceOf(AuthoredExtendError);
    expect(extension).toMatchObject({ field: 'owner.deploymentExtend.node', reason: 'no-applicable-extend' });
    const node = refusal(() => m.getMetadataSource({ deploymentNode: 'nope' }));
    expect(node.constructor).toBe(InvalidWriteError);
    expect(node.field).toBe('owner.deploymentNode');
  });

  it.each<[string, MetadataOwner, Function, string, string?]>([
    ['an unknown instance', { deploymentInstance: 'nope' }, InvalidWriteError, 'owner.deploymentInstance'],
    ['an element extension absent from its file', { elementExtend: { fqn: 'api', file: 'a.c4' } }, AuthoredExtendError, 'owner.elementExtend.fqn', 'no-applicable-extend'],
    ['an element extension in a file not loaded', { elementExtend: { fqn: 'api', file: 'missing.c4' } }, InvalidWriteError, 'owner.elementExtend.file'],
    ['a deployment extension in a file not loaded', { deploymentExtend: { node: 'east', file: 'missing.c4' } }, InvalidWriteError, 'owner.deploymentExtend.file'],
  ])('refuses %s with the class and field of the update selector', (_, owner, kind, field, reason) => {
    const error = refusal(() => m.getMetadataSource(owner));
    expect(error.constructor).toBe(kind);
    expect(error.field).toBe(field);
    if (reason) expect(error).toMatchObject({ reason });
  });

  it('refuses an occurrence past the extensions of a relationship in its file on the occurrence', () => {
    const extended = LikeC4Mutator.fromFiles({
      'z.c4': spec + "model {\n  service s\n  service t\n  s -> t\n}\n", 'e.c4': "model {\n  extend s -> t { metadata { k 'v' } }\n}\n",
    });
    const error = refusal(() => extended.getMetadataSource({ relationshipExtend: { source: 's', target: 't', file: 'e.c4', occurrence: 2 } }));
    expect(error).toBeInstanceOf(AuthoredExtendError);
    expect(error).toMatchObject({ field: 'owner.relationshipExtend.occurrence', reason: 'occurrence-out-of-range' });
  });

  it('changes no file, address or read when refused', async () => {
    const workspaceFiles = {
      'lib/l.c4': spec + 'model { service remote }\n',
      'app/a.c4': "import { remote } from 'lib'\nmodel {\n  service api { metadata { k 'v' } }\n}\n",
    };
    const bound = (await LikeC4Workspace.fromFiles({
      rootName: 'workspace', files: workspaceFiles,
      configs: { 'lib/likec4.config.json': JSON.stringify({ name: 'lib' }), 'app/likec4.config.json': JSON.stringify({ name: 'app' }) },
    })).bind('app');
    const address = () => bound.listImports().flatMap(entry => entry.items).find(item => item.name === 'remote')!.address;
    const before = { files: bound.serialize(), address: address(), read: bound.getMetadataSource({ element: 'api' }) };
    for (const owner of [{ element: 'nope' }, { relationship: { source: 'api' } }, {}, { deploymentNode: 'nope' }]) {
      refusal(() => bound.getMetadataSource(owner as MetadataOwner));
    }
    expect(bound.serialize()).toEqual(before.files);
    expect(address()).toEqual(before.address);
    expect(bound.updateImport({ address: before.address }, {})).toEqual({ changedFiles: [] });
    expect(bound.getMetadataSource({ element: 'api' })).toEqual(before.read);
  });
});

describe('regression №7: an extension recovered without its closing brace', () => {
  const base = spec + 'model {\n  service a\n  service b\n  a -> b\n}\ndeployment {\n  zone prod\n}\n';
  it.each<[string, string, MetadataOwner, (m: LikeC4Mutator) => unknown]>([
    ['element', "model {\n  extend a {\n    metadata {\n      k 'x'", { elementExtend: { fqn: 'a', file: 'ext.c4' } },
      m => m.updateElementExtend({ fqn: 'a', file: 'ext.c4' }, { metadata: { k: 'y' } })],
    ['relationship', "model {\n  extend a -> b {\n    metadata {\n      k 'x'", { relationshipExtend: { source: 'a', target: 'b', file: 'ext.c4' } },
      m => m.updateRelationshipExtend({ source: 'a', target: 'b', file: 'ext.c4' }, { metadata: { k: 'y' } })],
    ['deployment', "deployment {\n  extend prod {\n    metadata {\n      k 'x'", { deploymentExtend: { node: 'prod', file: 'ext.c4' } },
      m => m.updateDeploymentExtend({ node: 'prod', file: 'ext.c4' }, { metadata: { k: 'y' } })],
  ])('reads the recovered %s extension; its update refuses the file by contract', (_, extension, owner, update) => {
    const files = { 'base.c4': base, 'ext.c4': extension };
    const m = LikeC4Mutator.fromFiles(files);
    const info: MetadataSourceInfo = m.getMetadataSource(owner);
    expect(info.blocks).toEqual([block(files, 'ext.c4', 1, "metadata {\n      k 'x'", [['k', 1, "k 'x'", 'x', 'text']])]);
    const error = refusal(() => update(m));
    expect(error).toBeInstanceOf(AuthoredExtendError);
    expect(error).toMatchObject({ field: 'file', reason: 'unusable-extend-file' });
    expect(m.serialize()).toEqual(files);
  });
});
