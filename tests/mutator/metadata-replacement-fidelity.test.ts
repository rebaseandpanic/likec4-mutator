import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import type { MetadataPatch } from '../../src/mutator/metadata-values.js';
import { buildLikeC4Model, expectValidLikeC4 } from '../helpers/likec4-model.js';
import { FILE, METADATA_PATHS, type MetadataPath } from '../helpers/metadata-paths.js';

/**
 * lc4m-15.81 US-1: an update that sets a new value for an existing metadata
 * attribute rewrites only its value.  The key, the written `:` and `;`, the
 * spacing and the comments the attribute owns stay byte for byte (SC-001);
 * array positions are matched by index and keep their comments (ИНВ-9);
 * one space is added only where the new value would join a neighbour token
 * (SC-011).  The reads stay those of 0.26.0 (ИНВ-4).
 */

const UPDATE = METADATA_PATHS[0]!;

/** Write `patch` into `block` through `path`; the edited file. */
function written(path: MetadataPath, block: string, patch: MetadataPatch): { m: LikeC4Mutator; text: string } {
  const m = LikeC4Mutator.fromFiles({ [FILE]: path.text(block) });
  path.write(m, patch);
  expect(m.validate()).toEqual([]);
  return { m, text: m.serialize()[FILE]! };
}

describe('every metadata update path rewrites only the value (US-1, SC-001)', () => {
  const block = [
    'metadata {',
    "  owner: 'a';",
    "  spaced :  'x' ;",
    "  inner: /* note */ 'x'",
    "  noted 'x' // tail",
    "  boxed 'x' /* tail */",
    '  flag true;',
    "  keep 'k'",
    '}',
  ].join('\n');
  const expected = [
    'metadata {',
    "  owner: 'b';",
    "  spaced :  'y' ;",
    "  inner: /* note */ 'y'",
    "  noted 'y' // tail",
    "  boxed 'y' /* tail */",
    '  flag false;',
    "  keep 'k'",
    '}',
  ].join('\n');
  const patch = { owner: 'b', spaced: 'y', inner: 'y', noted: 'y', boxed: 'y', flag: false };

  it.each(METADATA_PATHS.map((path) => [path.name, path] as const))('%s', async (_name, path) => {
    const { m, text } = written(path, block, patch);
    expect(text).toBe(path.text(expected));
    expect(path.read(m)).toEqual({ owner: 'b', spaced: 'y', inner: 'y', noted: 'y', boxed: 'y', flag: false, keep: 'k' });
    const native = await buildLikeC4Model({ [FILE]: text });
    expect(native.errors).toEqual([]);
    expect(path.native(native)).toEqual({ owner: 'b', spaced: 'y', inner: 'y', noted: 'y', boxed: 'y', flag: 'false', keep: 'k' });
  });

  it('keeps the quoted and the Markdown text forms of a replaced value', () => {
    const { m, text } = written(UPDATE, "metadata {\n  quoted: 'old';\n  md: '''old''';\n}", { quoted: 'new', md: 'new' });
    expect(text).toBe(UPDATE.text("metadata {\n  quoted: 'new';\n  md: '''\n    new\n  ''';\n}"));
    expect(UPDATE.read(m)).toEqual({ quoted: 'new', md: 'new' });
  });
});

describe('an array replaced by an array keeps its positions (US-1, SC-010, ИНВ-9 (1))', () => {
  it.each([
    {
      name: 'a matched position keeps its comment, a new one follows a one-line layout',
      block: "metadata {\n  k ['a', /* note */ 'b']\n}",
      value: ['c', 'd', 'e'],
      expected: "metadata {\n  k ['c', /* note */ 'd', 'e']\n}",
    },
    {
      name: 'a surplus position goes with its comment',
      block: "metadata {\n  k ['a', 'b', /* gone */ 'c']\n}",
      value: ['x', 'y'],
      expected: "metadata {\n  k ['x', 'y']\n}",
    },
    {
      name: 'new positions of a multi-line array get lines at the item indentation',
      block: "metadata {\n  k [\n    'a', // first\n    'b'\n  ]\n}",
      value: ['p', 'q', 'r'],
      expected: "metadata {\n  k [\n    'p', // first\n    'q',\n    'r'\n  ]\n}",
    },
    {
      name: 'a multi-line array shortened to one item keeps its item and bracket lines with their indentation',
      block: "metadata {\n  k [\n     'a',\n     'b'\n   ]\n}",
      value: ['c'],
      expected: "metadata {\n  k [\n     'c'\n   ]\n}",
    },
    {
      name: 'a new position goes before a `]` on the last item\'s line',
      block: "metadata {\n  k [\n    'a',\n    'b']\n}",
      value: ['a', 'b', 'c'],
      expected: "metadata {\n  k [\n    'a',\n    'b',\n    'c']\n}",
    },
    {
      name: 'a new position follows the last one, before a comment line before the `]`',
      block: "metadata {\n  k [\n    'a',\n    'b'\n    // c\n  ]\n}",
      value: ['a', 'b', 'c'],
      expected: "metadata {\n  k [\n    'a',\n    'b',\n    'c'\n    // c\n  ]\n}",
    },
    {
      name: 'two new positions of a one-line array',
      block: "metadata {\n  k ['a']\n}",
      value: ['a', 'b', 'c'],
      expected: "metadata {\n  k ['a', 'b', 'c']\n}",
    },
    {
      name: 'two new positions of a multi-line array, each on its own line',
      block: "metadata {\n  k [\n    'a',\n    'b'\n  ]\n}",
      value: ['a', 'b', 'c', 'd'],
      expected: "metadata {\n  k [\n    'a',\n    'b',\n    'c',\n    'd'\n  ]\n}",
    },
    {
      name: 'a new position takes the indentation of the items, not of the attribute plus one level',
      block: "metadata {\n  k [\n      'a',\n      'b'\n  ]\n}",
      value: ['a', 'b', 'c'],
      expected: "metadata {\n  k [\n      'a',\n      'b',\n      'c'\n  ]\n}",
    },
    {
      name: 'a new position takes the indentation of the last item',
      block: "metadata {\n  k [\n    'a',\n      'b'\n  ]\n}",
      value: ['a', 'b', 'c'],
      expected: "metadata {\n  k [\n    'a',\n      'b',\n      'c'\n  ]\n}",
    },
    {
      name: 'a new position takes the indentation of the only item on its own line',
      block: "metadata {\n  k ['a',\n      'b', 'c'\n  ]\n}",
      value: ['a', 'b', 'c', 'd'],
      expected: "metadata {\n  k ['a',\n      'b', 'c',\n      'd'\n  ]\n}",
    },
    {
      name: 'a new position of an array without an item on its own line is indented one level past the attribute',
      block: "metadata {\n  k ['a', 'b'\n  ]\n}",
      value: ['a', 'b', 'c'],
      expected: "metadata {\n  k ['a', 'b',\n    'c'\n  ]\n}",
    },
  ])('$name', ({ block, value, expected }) => {
    const { m, text } = written(UPDATE, block, { k: value });
    expect(text).toBe(UPDATE.text(expected));
    expect(UPDATE.read(m)).toEqual({ k: value.length === 1 ? value[0] : value });
  });

  it.each([
    {
      name: 'of a one-line array: the closing quotes at the attribute\'s indentation',
      block: "metadata {\n  k ['a', 'b']\n}",
      expected: "metadata {\n  k ['c', '''\n    m\n  ''']\n}",
    },
    {
      name: 'of a multi-line array: the closing quotes at the item\'s indentation',
      block: "metadata {\n  k [\n    'a',\n    'b'\n  ]\n}",
      expected: "metadata {\n  k [\n    'c',\n    '''\n      m\n    '''\n  ]\n}",
    },
  ])('a Markdown value replacing a position $name', async ({ block, expected }) => {
    const { m, text } = written(UPDATE, block, { k: ['c', { md: 'm' }] });
    expect(text).toBe(UPDATE.text(expected));
    expect(UPDATE.read(m)).toEqual({ k: ['c', 'm'] });
    expect(UPDATE.native(await buildLikeC4Model({ [FILE]: text }))).toEqual({ k: ['c', 'm'] });
  });
});

describe('comments inside an array belong to one position or to the array (ИНВ-9 (1), SC-010)', () => {
  it.each([
    {
      name: 'a comment followed on its line by a position goes with that position',
      block: "metadata {\n  k ['a', /* n */ 'b']\n}",
      expected: "metadata {\n  k ['x']\n}",
    },
    {
      name: 'a comment alone on its line goes with the next position',
      block: "metadata {\n  k [\n    'a',\n    // n\n    'b'\n  ]\n}",
      expected: "metadata {\n  k [\n    'x'\n  ]\n}",
    },
    {
      name: 'a comment after a position with nothing after it on its line stays with that position',
      block: "metadata {\n  k [\n    'a', // n\n    'b'\n  ]\n}",
      expected: "metadata {\n  k [\n    'x' // n\n  ]\n}",
    },
    {
      name: 'a comment after the last position belongs to the array',
      block: "metadata {\n  k ['a', 'b' /* n */]\n}",
      expected: "metadata {\n  k ['x' /* n */]\n}",
    },
    {
      name: 'of two comments with one text, the surviving position keeps its own',
      block: "metadata {\n  k [\n    'a', // same\n    'b', // same\n    'c'\n  ]\n}",
      expected: "metadata {\n  k [\n    'x' // same\n  ]\n}",
    },
    {
      name: 'a comment touching the next position goes with it',
      block: "metadata {\n  k ['a', /* c */'b']\n}",
      expected: "metadata {\n  k ['x']\n}",
    },
    {
      name: 'a comment after the `[` with nothing after it on its line belongs to the array',
      block: "metadata {\n  k [ /* c */\n    'a',\n    'b'\n  ]\n}",
      expected: "metadata {\n  k [ /* c */\n    'x'\n  ]\n}",
    },
    {
      name: 'a comment after a comma at the start of a line goes with the next position, not the previous line\'s',
      block: "metadata {\n  k [\n    'a'\n    , /* c */\n    'b'\n  ]\n}",
      expected: "metadata {\n  k [\n    'x'\n  ]\n}",
    },
    {
      name: 'a comment after another one after a position stays with that position',
      block: "metadata {\n  k [\n    'a', /* x */ /* c */\n    'b'\n  ]\n}",
      expected: "metadata {\n  k [\n    'x' /* x */ /* c */\n  ]\n}",
    },
    {
      name: 'a comment touching the position before it stays with that position',
      block: "metadata {\n  k [\n    'a'/* c */,\n    'b'\n  ]\n}",
      expected: "metadata {\n  k [\n    'x'/* c */\n  ]\n}",
    },
    {
      name: 'two comments after a position, the first touching it, stay with that position',
      block: "metadata {\n  k [\n    'a'/* x */ /* c */,\n    'b'\n  ]\n}",
      expected: "metadata {\n  k [\n    'x'/* x */ /* c */\n  ]\n}",
    },
    {
      name: 'a comment touching a position at the start of its line stays with that position',
      block: "metadata {\n  k [\n'a'/* c */,\n'b'\n  ]\n}",
      expected: "metadata {\n  k [\n'x'/* c */\n  ]\n}",
    },
    {
      name: 'a comment of another attribute\'s position at the same index stays',
      block: "metadata {\n  k ['a', 'b']\n  j ['x', /* keep */ 'y']\n}",
      value: ['a'],
      expected: "metadata {\n  k ['a']\n  j ['x', /* keep */ 'y']\n}",
    },
    {
      // The space before the comment touches the rewrite of the kept position, so it stays (propertyRemovalEdits).
      name: 'a comment holding a comma goes with the position after it, with the comma after it',
      block: "metadata {\n  k ['a', 'b' /* x, y */, 'c']\n}",
      value: ['a', 'b'],
      expected: "metadata {\n  k ['a', 'b' ]\n}",
    },
  ])('$name', ({ block, expected, value }) => {
    const { text } = written(UPDATE, block, { k: value ?? ['x'] });
    expect(text).toBe(UPDATE.text(expected));
  });

  it('keeps a repeated value of one array with both positions and their comments', () => {
    const { m, text } = written(UPDATE, "metadata {\n  k [\n    'x', // one\n    'y' // two\n  ]\n}", { k: ['a', 'a'] });
    expect(text).toBe(UPDATE.text("metadata {\n  k [\n    'a', // one\n    'a' // two\n  ]\n}"));
    expect(UPDATE.read(m)).toEqual({ k: ['a', 'a'] });
  });
});

describe('a change of shape keeps the separators and the attribute comments (US-1, ИНВ-6, SC-010)', () => {
  it.each([
    {
      name: 'scalar to array',
      block: "metadata {\n  k: 'a'; // t\n}",
      value: ['p', 'q'],
      expected: "metadata {\n  k: [\n    'p',\n    'q'\n  ]; // t\n}",
      sdk: ['p', 'q'],
      native: ['p', 'q'],
    },
    {
      name: 'array to scalar, the comments of the old positions go',
      block: "metadata {\n  k: ['a', /* c */ 'b']; // t\n}",
      value: 'z',
      expected: "metadata {\n  k: 'z'; // t\n}",
      sdk: 'z',
      native: 'z',
    },
    {
      name: 'text to Boolean',
      block: "metadata {\n  k: 'true' // t\n}",
      value: true,
      expected: "metadata {\n  k: true // t\n}",
      sdk: true,
      native: 'true',
    },
    {
      name: 'Boolean to array',
      block: "metadata {\n  k false; // t\n}",
      value: ['p', 'q'],
      expected: "metadata {\n  k [\n    'p',\n    'q'\n  ]; // t\n}",
      sdk: ['p', 'q'],
      native: ['p', 'q'],
    },
    {
      name: 'array to scalar with a comment inside the attribute',
      block: "metadata {\n  k: /* in */ ['a', 'b'] // t\n}",
      value: 'z',
      expected: "metadata {\n  k: /* in */ 'z' // t\n}",
      sdk: 'z',
      native: 'z',
    },
  ])('$name', async ({ block, value, expected, sdk, native }) => {
    const { m, text } = written(UPDATE, block, { k: value });
    expect(text).toBe(UPDATE.text(expected));
    expect(UPDATE.read(m)).toEqual({ k: sdk });
    expect(UPDATE.native(await buildLikeC4Model({ [FILE]: text }))).toEqual({ k: native });
  });
});

describe('a new value never joins a neighbour token (US-1, SC-011)', () => {
  it.each<{ block: string; patch: MetadataPatch; expected: string; sdk: object; native: object }>([
    { block: "metadata { k'x' }", patch: { k: true }, expected: "metadata { k true }", sdk: { k: true }, native: { k: 'true' } },
    { block: "metadata { a'x'b'y' }", patch: { a: true }, expected: "metadata { a true b'y' }", sdk: { a: true, b: 'y' }, native: { a: 'true', b: 'y' } },
    { block: "metadata { a'x'b'y' }", patch: { b: true }, expected: "metadata { a'x'b true }", sdk: { a: 'x', b: true }, native: { a: 'x', b: 'true' } },
    { block: "metadata { a'x' b'y' }", patch: { a: true }, expected: "metadata { a true b'y' }", sdk: { a: true, b: 'y' }, native: { a: 'true', b: 'y' } },
    { block: "metadata { a'x';b'y' }", patch: { a: true }, expected: "metadata { a true;b'y' }", sdk: { a: true, b: 'y' }, native: { a: 'true', b: 'y' } },
    { block: "metadata { a'x'b'y' }", patch: { a: 'z' }, expected: "metadata { a'z'b'y' }", sdk: { a: 'z', b: 'y' }, native: { a: 'z', b: 'y' } },
    { block: "metadata { a'x'b'y' }", patch: { a: { md: 'm' } }, expected: "metadata { a'''\n  m\n'''b'y' }", sdk: { a: 'm', b: 'y' }, native: { a: 'm', b: 'y' } },
    { block: "metadata { a'x'b'y' }", patch: { a: ['p'] }, expected: "metadata { a['p']b'y' }", sdk: { a: 'p', b: 'y' }, native: { a: 'p', b: 'y' } },
    {
      block: "metadata { a'x'b'y' }", patch: { a: ['p', 'q'] }, expected: "metadata { a[\n  'p',\n  'q'\n]b'y' }",
      sdk: { a: ['p', 'q'], b: 'y' }, native: { a: ['p', 'q'], b: 'y' },
    },
  ])('$block with $patch', async ({ block, patch, expected, sdk, native }) => {
    const { m, text } = written(UPDATE, block, patch);
    expect(text).toBe(UPDATE.text(expected));
    await expectValidLikeC4({ [FILE]: text });
    expect(UPDATE.read(m)).toEqual(sdk);
    expect(UPDATE.native(await buildLikeC4Model({ [FILE]: text }))).toEqual(native);
  });
});

describe('a CRLF file (edge «A CRLF file», ИНВ-1)', () => {
  it('writes new array lines with CRLF and keeps the written separators and comments', () => {
    const crlf = (text: string) => text.replace(/\n/g, '\r\n');
    const m = LikeC4Mutator.fromFiles({ [FILE]: crlf(UPDATE.text("metadata {\n  k: [\n    'a', // c\n    'b'\n  ]; // t\n}")) });
    UPDATE.write(m, { k: ['p', 'q', 'r'] });
    const text = m.serialize()[FILE]!;
    expect(text).toBe(crlf(UPDATE.text("metadata {\n  k: [\n    'p', // c\n    'q',\n    'r'\n  ]; // t\n}")));
    expect(text).not.toMatch(/(?<!\r)\n/);
  });
});

describe('reads after the write equal those of 0.26.0 (ИНВ-4, SC-004 metadata part)', () => {
  const block = "metadata {\n  owner: 'a';\n  tier ['one', /* c */ 'two']\n  flag true\n}";
  const patch = { owner: 'b', tier: ['three', 'four'], extra: 'e' };

  it.each(METADATA_PATHS.map((path) => [path.name, path] as const))('%s', async (_name, path) => {
    const { m, text } = written(path, block, patch);
    expect(path.read(m)).toEqual({ owner: 'b', tier: ['three', 'four'], flag: true, extra: 'e' });
    expect(Object.keys(path.read(m)!)).toEqual(['owner', 'tier', 'flag', 'extra']);
    expect(path.native(await buildLikeC4Model({ [FILE]: text }))).toEqual({ owner: 'b', tier: ['three', 'four'], flag: 'true', extra: 'e' });
  });

  /** The written block at the indentation `at` of its `metadata` keyword. */
  const writtenBlock = (at: string) =>
    `metadata {\n${at}  owner: 'b';\n${at}  tier ['three', /* c */ 'four']\n${at}  flag true\n${at}  extra 'e'\n${at}}`;
  const map = { owner: 'b', tier: ['three', 'four'], flag: true, extra: 'e' };
  type Read = { sourceRange: { offset: number; end: number }; declared: { metadata?: unknown }; extendedBy?: Array<{ sourceRange: { offset: number; end: number }; metadata?: unknown }> };
  /**
   * Each path's owner as the read gives it, its whole declaration in the
   * written text and, for an extension path, the whole `extend` block.
   */
  const declarations: Record<string, { read: (m: LikeC4Mutator) => Read; declaration: string; extension?: string }> = {
    updateElement: { read: (m) => m.getElement('x')!, declaration: `x = service {\n    ${writtenBlock('    ')}\n  }` },
    updateElementExtend: { read: (m) => m.getElement('x')!, declaration: 'x = service', extension: `extend x {\n    ${writtenBlock('    ')}\n  }` },
    updateRelationship: { read: (m) => m.getRelationships()[0]!, declaration: `x -> y {\n    ${writtenBlock('    ')}\n  }` },
    updateRelationshipExtend: { read: (m) => m.getRelationships()[0]!, declaration: 'x -> y', extension: `extend x -> y {\n    ${writtenBlock('    ')}\n  }` },
    updateDeploymentNode: { read: (m) => m.getDeploymentNode('prod')!, declaration: `vm prod {\n    ${writtenBlock('    ')}\n  }` },
    updateDeploymentExtend: { read: (m) => m.getDeploymentNode('prod')!, declaration: 'vm prod', extension: `extend prod {\n    ${writtenBlock('    ')}\n  }` },
    updateDeploymentInstance: { read: (m) => m.getDeploymentInstance('prod.x')!, declaration: `instanceOf x {\n      ${writtenBlock('      ')}\n    }` },
    updateDeploymentRelationship: { read: (m) => m.listDeploymentRelationships()[0]!, declaration: `prod.x -> prod.y {\n    ${writtenBlock('    ')}\n  }` },
  };

  it('the declarations of every path keep their projections and whole ranges on the new text (review w2 finding 12)', () => {
    expect(Object.keys(declarations)).toEqual(METADATA_PATHS.map((path) => path.name));
    for (const path of METADATA_PATHS) {
      const { m, text } = written(path, block, patch);
      const expected = declarations[path.name]!;
      const info = expected.read(m);
      expect(text.slice(info.sourceRange.offset, info.sourceRange.end), path.name).toBe(expected.declaration);
      if (expected.extension === undefined) {
        expect(info.declared.metadata, path.name).toEqual(map);
        if (info.extendedBy) expect(info.extendedBy, path.name).toEqual([]);
      } else {
        expect(info.declared.metadata, path.name).toBeUndefined();
        expect(info.extendedBy, path.name).toHaveLength(1);
        const [extension] = info.extendedBy!;
        expect(extension!.metadata, path.name).toEqual(map);
        expect(text.slice(extension!.sourceRange.offset, extension!.sourceRange.end), path.name).toBe(expected.extension);
      }
    }
  });
});
