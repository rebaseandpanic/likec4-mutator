import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import type { MetadataPatch } from '../../src/mutator/metadata-values.js';
import { buildLikeC4Model } from '../helpers/likec4-model.js';
import { FILE, METADATA_PATHS, SPEC, type MetadataPath } from '../helpers/metadata-paths.js';

/**
 * lc4m-15.81 US-2: a metadata attribute removed by an update keeps its
 * trailing and inner comments (ИНВ-2).  They stay exactly once, on their own
 * line inside the enclosing block (SC-002): standalone at the attribute's
 * indentation; after a line with other text; or, for a `/* *\/` followed by
 * the closing brace, just before that brace at the entry indentation.  Block
 * comments never move, and a block goes only when it keeps no attribute and
 * no comment, the first block only while no later block remains (ИНВ-3).
 */

const [UPDATE, EXTEND] = METADATA_PATHS as [MetadataPath, MetadataPath];
const crlf = (text: string) => text.replace(/\n/g, '\r\n');

function written(path: MetadataPath, block: string, patch: MetadataPatch): { m: LikeC4Mutator; text: string } {
  const m = LikeC4Mutator.fromFiles({ [FILE]: path.text(block) });
  path.write(m, patch);
  expect(m.validate()).toEqual([]);
  return { m, text: m.serialize()[FILE]! };
}

describe('a removed key keeps its comment on its own line (US-2 case 1, SC-002, ИНВ-2)', () => {
  const rows = METADATA_PATHS.flatMap((path) => ['// note', '/* note */'].map((comment) => [path.name, comment, path] as const));
  it.each(rows)('%s with `%s`', (_name, comment, path) => {
    const { m, text } = written(path, `metadata {\n  k 'v' ${comment}\n  j 'w'\n}`, { k: null });
    expect(text).toBe(path.text(`metadata {\n  ${comment}\n  j 'w'\n}`));
    expect(path.read(m)).toEqual({ j: 'w' });
  });

  it('gives the same text for a declaration and an extension update of one block', () => {
    const block = "metadata {\n  k 'v' // note\n  j 'w'\n}";
    const expected = "metadata {\n  // note\n  j 'w'\n}";
    expect(written(UPDATE, block, { k: null }).text).toBe(UPDATE.text(expected));
    expect(written(EXTEND, block, { k: null }).text).toBe(EXTEND.text(expected));
  });
});

describe('placement of the kept comments (US-2 cases 2 and 3, SC-002)', () => {
  it.each<{ name: string; block: string; patch: MetadataPatch; expected: string; read: object | undefined }>([
    {
      name: 'after a line that keeps other text, at its indentation',
      block: "metadata {\n  a 'x'; b 'y' // note\n}",
      patch: { b: null },
      expected: "metadata {\n  a 'x';\n  // note\n}",
      read: { a: 'x' },
    },
    {
      name: 'before the brace of a one-line block, which then starts its own line',
      block: "metadata { a 'x' b 'y' /* c */ }",
      patch: { b: null },
      expected: "metadata { a 'x'\n  /* c */\n}",
      read: { a: 'x' },
    },
    {
      name: 'before the brace closing the last line of a multi-line block',
      block: "metadata {\n  a 'x'\n  b 'y' /* c */ }",
      patch: { b: null },
      expected: "metadata {\n  a 'x'\n  /* c */\n}",
      read: { a: 'x' },
    },
    {
      name: 'before the brace of a block left without attributes, which stays for its comment',
      block: "metadata { a 'x' /* c */ }",
      patch: { a: null },
      expected: 'metadata {\n  /* c */\n}',
      read: undefined,
    },
    {
      name: 'before a brace the comment touches',
      block: "metadata { a 'x' b 'y' /* c */}",
      patch: { b: null },
      expected: "metadata { a 'x'\n  /* c */\n}",
      read: { a: 'x' },
    },
    {
      name: 'after a line that keeps other text, a // comment touching the removed attribute',
      block: "metadata {\n  a 'x'; b 'y'// note\n}",
      patch: { b: null },
      expected: "metadata {\n  a 'x';\n  // note\n}",
      read: { a: 'x' },
    },
    {
      name: 'after a line that keeps other text, spaces after the comment going with the line\'s end',
      block: "metadata {\n  a 'x'; b 'y' /* note */   \n}",
      patch: { b: null },
      expected: "metadata {\n  a 'x';\n  /* note */\n}",
      read: { a: 'x' },
    },
    {
      name: 'after a line whose kept text starts at column 0',
      block: "metadata {\na'x'; b 'y' /* note */\n}",
      patch: { b: null },
      expected: "metadata {\na'x';\n/* note */\n}",
      read: { a: 'x' },
    },
    {
      name: 'after a line whose kept text follows the removed attribute without a space',
      block: "metadata {\n  k: /* ik */ 'x' j'j'\n}",
      patch: { k: null },
      expected: "metadata {\n  j'j'\n  /* ik */\n}",
      read: { j: 'j' },
    },
    {
      name: 'after a line where two removals are separated by a kept attribute, both comments in order',
      block: "metadata {\n  a: /* ia */ 'x' j 'j' b: /* ib */ 'y'\n}",
      patch: { a: null, b: null },
      expected: "metadata {\n  j 'j'\n  /* ia */ /* ib */\n}",
      read: { j: 'j' },
    },
    {
      name: 'before the brace of a one-line block, a kept attribute after the removed one',
      block: "metadata { k: /* ik */ 'x' a 'a' }",
      patch: { k: null },
      expected: "metadata { a 'a'\n  /* ik */\n}",
      read: { a: 'a' },
    },
  ])('$name', ({ block, patch, expected, read }) => {
    const { m, text } = written(UPDATE, block, patch);
    expect(text).toBe(UPDATE.text(expected));
    expect(UPDATE.read(m)).toEqual(read);
  });

  it.each<{ name: string; block: string; expected: string; patch?: MetadataPatch }>([
    {
      name: 'an inner and a trailing comment keep their order as two comments',
      block: "metadata {\n  k: /* a */ 'x' // b\n  j 'j'\n}",
      expected: "metadata {\n  /* a */ // b\n  j 'j'\n}",
    },
    {
      name: 'a comment between the value and the `;` is kept as an inner comment',
      block: "metadata {\n  k 'v' /* c */;\n  j 'j'\n}",
      expected: "metadata {\n  /* c */\n  j 'j'\n}",
    },
    {
      name: 'a comment after a // comment starts a new line',
      block: "metadata {\n  k: // ik\n    'x' // tk\n  j 'j'\n}",
      expected: "metadata {\n  // ik\n  // tk\n  j 'j'\n}",
    },
    {
      name: 'two neighbours on one line removed as one span keep the comments of both',
      block: "metadata {\n  a: /* ia */ 'x' b 'y' // tb\n  j 'j'\n}",
      patch: { a: null, b: null },
      expected: "metadata {\n  /* ia */ // tb\n  j 'j'\n}",
    },
    {
      name: 'a multi-line block comment keeps its line breaks',
      block: "metadata {\n  k 'x' /* one\n     two */\n  j 'j'\n}",
      expected: "metadata {\n  /* one\n     two */\n  j 'j'\n}",
    },
    {
      name: 'comments inside the removed array go with it',
      block: "metadata {\n  k ['a' /* gone */, 'b'] // keep\n  j 'j'\n}",
      expected: "metadata {\n  // keep\n  j 'j'\n}",
    },
  ])('several comments of one removed attribute: $name (ИНВ-9 (2), D11)', ({ block, expected, patch }) => {
    expect(written(UPDATE, block, patch ?? { k: null }).text).toBe(UPDATE.text(expected));
  });
});

describe('occurrences removed by a patch and keys stripped from extensions (US-2, US-1 duplicates)', () => {
  it('writes the first occurrence and keeps the comments of the removed ones', () => {
    const { m, text } = written(UPDATE,
      "metadata {\n  k 'one' // c1\n  k 'two' // c2\n}\nmetadata {\n  k 'three' // c3\n}", { k: 'new' });
    expect(text).toBe(UPDATE.text("metadata {\n  k 'new' // c1\n  // c2\n}\nmetadata {\n  // c3\n}"));
    expect(UPDATE.read(m)).toEqual({ k: 'new' });
  });

  it.each([
    {
      name: 'updateElement',
      text: `${SPEC}model {\n  x = service\n  y = service\n  extend x {\n    metadata {\n      k 'old' // c\n      j 'j'\n    }\n  }\n}\n`,
      write: (m: LikeC4Mutator) => m.updateElement('x', { metadata: { k: 'new' } }),
      extension: "  extend x {\n    metadata {\n      // c\n      j 'j'\n    }\n  }\n",
      read: (m: LikeC4Mutator) => m.getElement('x')?.metadata,
    },
    {
      name: 'updateRelationship',
      text: `${SPEC}model {\n  x = service\n  y = service\n  x -> y\n  extend x -> y {\n    metadata {\n      k 'old' // c\n      j 'j'\n    }\n  }\n}\n`,
      write: (m: LikeC4Mutator) => m.updateRelationship({ source: 'x', target: 'y' }, { metadata: { k: 'new' } }),
      extension: "  extend x -> y {\n    metadata {\n      // c\n      j 'j'\n    }\n  }\n",
      read: (m: LikeC4Mutator) => m.getRelationships()[0]?.metadata,
    },
    {
      name: 'updateDeploymentNode',
      text: `${SPEC}model {\n  x = service\n}\ndeployment {\n  vm prod\n  extend prod {\n    metadata {\n      k 'old' // c\n      j 'j'\n    }\n  }\n}\n`,
      write: (m: LikeC4Mutator) => m.updateDeploymentNode('prod', { metadata: { k: 'new' } }),
      extension: "  extend prod {\n    metadata {\n      // c\n      j 'j'\n    }\n  }\n",
      read: (m: LikeC4Mutator) => m.getDeploymentNode('prod')?.metadata,
    },
  ])('$name strips the key from an extension and keeps its comment there', ({ text, write, extension, read }) => {
    const m = LikeC4Mutator.fromFiles({ [FILE]: text });
    write(m);
    expect(m.validate()).toEqual([]);
    expect(m.serialize()[FILE]).toContain(extension);
    expect(read(m)).toEqual({ k: 'new', j: 'j' });
  });
});

describe('block cleanup keeps the block LikeC4 reads (ИНВ-3, SC-003)', () => {
  describe.each([UPDATE, EXTEND].map((path) => [path.name, path] as const))('%s', (_name, path) => {
    it.each([
      { later: 'metadata {\n}', name: 'empty' },
      { later: 'metadata {\n  // c\n}', name: 'comment-only' },
      { later: "metadata {\n  j 'hidden'\n}", name: 'populated' },
    ])('keeps the emptied first block before a $name later block, and a later insert goes into it', async ({ later }) => {
      const m = LikeC4Mutator.fromFiles({ [FILE]: path.text(`metadata {\n  k 'x'\n}\n${later}`) });
      path.write(m, { k: null });
      const removed = m.serialize()[FILE]!;
      expect(removed).toBe(path.text(`metadata {\n}\n${later}`));
      expect(path.read(m)).toBeUndefined();
      expect(path.native(await buildLikeC4Model({ [FILE]: removed }))?.['j']).toBeUndefined();

      path.write(m, { n: 'v' });
      const inserted = m.serialize()[FILE]!;
      expect(inserted).toBe(path.text(`metadata {\n  n 'v'\n}\n${later}`));
      expect(path.read(m)).toEqual({ n: 'v' });
      expect(path.native(await buildLikeC4Model({ [FILE]: inserted }))).toEqual({ n: 'v' });
    });

    it.each<{ name: string; block: string; expected: string | undefined; read: object | undefined; patch?: MetadataPatch }>([
      {
        name: 'a later block emptied of attributes goes when it keeps no comment',
        block: "metadata {\n  j 'j'\n}\nmetadata {\n  k 'x'\n}",
        expected: "metadata {\n  j 'j'\n}",
        read: { j: 'j' },
      },
      {
        name: 'a later block emptied of attributes goes though an earlier block has a comment',
        block: "metadata {\n  j 'j' // c\n}\nmetadata {\n  k 'x'\n}",
        expected: "metadata {\n  j 'j' // c\n}",
        read: { j: 'j' },
      },
      {
        name: 'a later block emptied of attributes goes though the removed value had a comment',
        block: "metadata {\n  j 'j'\n}\nmetadata {\n  k ['a' /* gone */]\n}",
        expected: "metadata {\n  j 'j'\n}",
        read: { j: 'j' },
      },
      {
        name: 'a later block that only held the key goes and the others lose it',
        block: "metadata {\n  k 'a'\n  j 'b'\n}\nmetadata {\n  k 'c'\n}\nmetadata {\n  k 'd'\n  m 'e'\n}",
        expected: "metadata {\n  j 'b'\n}\nmetadata {\n  m 'e'\n}",
        read: { j: 'b' },
      },
      {
        name: 'a block stays for the comment a removed attribute keeps, whatever the order of the removals',
        block: "metadata {\n  a 'x' // c\n  b 'y'\n}",
        patch: { b: null, a: null },
        expected: 'metadata {\n  // c\n}',
        read: undefined,
      },
      {
        name: 'a block stays for a comment line before its only attribute',
        block: "metadata {\n  // c\n  k 'x'\n}",
        expected: 'metadata {\n  // c\n}',
        read: undefined,
      },
      {
        name: 'a block with a comment after its brace stays, emptied',
        block: "metadata { k 'x' } // note",
        expected: 'metadata { } // note',
        read: undefined,
      },
      {
        name: 'a block with a comment two spaces after its brace stays, emptied',
        block: "metadata { k 'x' }  // note",
        expected: 'metadata { }  // note',
        read: undefined,
      },
      {
        name: 'a block with a comment touching its brace stays, emptied',
        block: "metadata { k 'x' }// note",
        expected: 'metadata { }// note',
        read: undefined,
      },
      {
        name: 'a first block goes with every later block it would hide (ASSUMPTION of the matrix)',
        block: "metadata { k 'first' }\nmetadata { k 'second' }",
        expected: undefined,
        read: undefined,
      },
    ])('$name', ({ block, expected, read, patch }) => {
      const m = LikeC4Mutator.fromFiles({ [FILE]: path.text(block) });
      path.write(m, patch ?? { k: null });
      const text = m.serialize()[FILE]!;
      if (expected === undefined) expect(text).not.toContain('metadata');
      else expect(text).toBe(path.text(expected));
      expect(path.read(m)).toEqual(read);
    });
  });

  it('keeps the emptied first block of an extension when a strip of contributions leaves a later block', () => {
    const m = LikeC4Mutator.fromFiles({ [FILE]:
      `${SPEC}model {\n  x = service\n  y = service\n  extend x {\n    metadata {\n      k 'old'\n    }\n    metadata {\n      // c\n    }\n  }\n}\n` });
    m.updateElement('x', { metadata: { k: 'new' } });
    expect(m.serialize()[FILE]).toContain('  extend x {\n    metadata {\n    }\n    metadata {\n      // c\n    }\n  }\n');
    expect(m.getElement('x')?.metadata).toEqual({ k: 'new' });
  });
});

describe('block comments stay where they are (ИНВ-9 (2), (3), SC-010)', () => {
  it.each<{ name: string; block: string; patch: MetadataPatch; expected: string }>([
    { name: 'between two attributes, the first removed', block: "metadata {\n  a 'x' /* c */ b 'y'\n}", patch: { a: null }, expected: "metadata {\n  /* c */ b 'y'\n}" },
    { name: 'between two attributes, the second removed', block: "metadata {\n  a 'x' /* c */ b 'y'\n}", patch: { b: null }, expected: "metadata {\n  a 'x' /* c */\n}" },
    { name: 'touching the next attribute, the first removed', block: "metadata {\n  a 'x' /* c */b 'y'\n}", patch: { a: null }, expected: "metadata {\n  /* c */b 'y'\n}" },
    {
      name: 'before an attribute of its line, another attribute on the next line, the first removed',
      block: "metadata {\n  a 'x' /* c */ b 'y'\n  d 'z'\n}",
      patch: { a: null },
      expected: "metadata {\n  /* c */ b 'y'\n  d 'z'\n}",
    },
    { name: 'before an attribute on its line', block: "metadata { /* note */ k 'x' }", patch: { k: null }, expected: 'metadata { /* note */ }' },
    { name: 'after the closing brace', block: "metadata {\n  k 'x'\n  j 'j'\n} /* after */", patch: { j: null }, expected: "metadata {\n  k 'x'\n} /* after */" },
    {
      name: 'after the last of several blocks closing on one line',
      block: "metadata {\n  k 'x'\n} metadata { j 'j' } // last",
      patch: { j: null },
      expected: "metadata {\n  k 'x'\n} metadata { } // last",
    },
    {
      name: 'with the text of a removed attribute\'s comment: one copy stays, the other moves',
      block: "metadata {\n  a 'x' /* same */ b 'y' /* same */\n}",
      patch: { b: null },
      expected: "metadata {\n  a 'x' /* same */\n  /* same */\n}",
    },
  ])('$name', ({ block, patch, expected }) => {
    expect(written(UPDATE, block, patch).text).toBe(UPDATE.text(expected));
  });
});

describe('removals without comments and explicit removals keep the released rule (US-2 Unchanged, ИНВ-2)', () => {
  it.each<{ name: string; block: string; patch: MetadataPatch; expected: string }>([
    { name: 'alone on its line', block: "metadata {\n  k 'v'\n  j 'w'\n}", patch: { k: null }, expected: "metadata {\n  j 'w'\n}" },
    {
      name: 'last on its line before spaces: cut with the space on its left',
      block: "metadata {\n  j 'j' b 'y'  \n}",
      patch: { b: null },
      expected: "metadata {\n  j 'j'  \n}",
    },
    { name: 'separated by a tab', block: "metadata {\n  a 'x'\tb 'y'\n}", patch: { b: null }, expected: "metadata {\n  a 'x'\n}" },
    {
      name: 'touching the closing brace: one space keeps the neighbours apart',
      block: "metadata { j 'j' b 'y'}",
      patch: { b: null },
      expected: "metadata { j 'j' }",
    },
    {
      name: 'after a replaced value: the space touching the replacement stays',
      block: "metadata {\n  a 'x' b 'y'\n}",
      patch: { a: 'new', b: null },
      expected: "metadata {\n  a 'new' \n}",
    },
    {
      name: 'before a replaced value on the next line: the space before it goes',
      block: "metadata {\n  a 'x' b 'y'\n  c 'z'\n}",
      patch: { b: null, c: 'new' },
      expected: "metadata {\n  a 'x'\n  c 'new'\n}",
    },
    {
      name: 'a new key takes the indentation of the attribute that stays, not of the removed one',
      block: "metadata {\n  a 'x'\n    b 'y'\n}",
      patch: { b: null, c: 'z' },
      expected: "metadata {\n  a 'x'\n  c 'z'\n}",
    },
    {
      name: 'touching the closing brace, a new key added: the space before the new key stays',
      block: "metadata { a 'x' b 'y'}",
      patch: { b: null, c: 'z' },
      expected: "metadata { a 'x' c 'z' }",
    },
  ])('removes a comment-free key as 0.26.0 did: $name', ({ block, patch, expected }) => {
    expect(written(UPDATE, block, patch).text).toBe(UPDATE.text(expected));
  });

  it('removes the comments of a removed declaration or extension, where a null patch keeps them', () => {
    const source = `${SPEC}model {\n  x = service {\n    metadata {\n      k 'v' // owned\n    } // block tail\n  }\n  y = service\n`
      + "  extend y {\n    metadata {\n      k 'v' // owned\n    } // block tail\n  }\n}\n";
    const removed = LikeC4Mutator.fromFiles({ [FILE]: source });
    removed.removeElement('x');
    removed.removeElementExtend({ fqn: 'y', file: FILE });
    expect(removed.serialize()[FILE]).toBe(`${SPEC}model {\n  y = service\n}\n`);

    const patched = LikeC4Mutator.fromFiles({ [FILE]: source });
    patched.updateElement('x', { metadata: { k: null } });
    patched.updateElementExtend({ fqn: 'y', file: FILE }, { metadata: { k: null } });
    expect(patched.serialize()[FILE]).toBe(source.replaceAll("      k 'v' // owned\n", '      // owned\n'));
  });
});

describe('a CRLF file keeps CRLF in every placement (edge «A CRLF file», SC-002)', () => {
  it.each([
    { name: 'standalone', block: "metadata {\n  k 'v' // note\n  j 'w'\n}", expected: "metadata {\n  // note\n  j 'w'\n}" },
    { name: 'after a line with other text', block: "metadata {\n  j 'w'; k 'v' // note\n}", expected: "metadata {\n  j 'w';\n  // note\n}" },
    { name: 'before the closing brace', block: "metadata { j 'w' k 'v' /* note */ }", expected: "metadata { j 'w'\n  /* note */\n}" },
  ])('$name', ({ block, expected }) => {
    const m = LikeC4Mutator.fromFiles({ [FILE]: crlf(UPDATE.text(block)) });
    UPDATE.write(m, { k: null });
    const text = m.serialize()[FILE]!;
    expect(text).toBe(crlf(UPDATE.text(expected)));
    expect(text).not.toMatch(/(?<!\r)\n/);
  });
});

describe('extension merges go through the same removal rule (Scope, US-1 duplicates, US-2, ИНВ-3)', () => {
  const files = (block: string) => `${SPEC}model {\n  x = service\n  y = service\n  x -> y\n`
    + `  extend x {\n    ${block}\n  }\n  extend x -> y {\n    ${block}\n  }\n}\n`;
  const merge = (m: LikeC4Mutator) => [
    () => m.addElementExtend('x', { file: FILE, metadata: { k: 'new' } }),
    () => m.addRelationshipExtend({ source: 'x', target: 'y' }, { file: FILE, metadata: { k: 'new' } }),
  ];

  it.each([
    {
      name: 'a later block keeping the comment of the removed occurrence stays',
      later: "metadata {\n      k 'late' // late note\n    }",
      kept: "\n    metadata {\n      // late note\n    }",
    },
    { name: 'a later block left empty goes', later: "metadata {\n      k 'late'\n    }", kept: '' },
  ])('$name', async ({ later, kept }) => {
    const m = LikeC4Mutator.fromFiles({ [FILE]: files(`metadata {\n      a 'a'\n    }\n    ${later}`) });
    for (const add of merge(m)) expect(add()).toEqual({ changedFiles: [FILE], merged: true });
    const text = m.serialize()[FILE]!;
    expect(text).toBe(files(`metadata {\n      a 'a'\n      k 'new'\n    }${kept}`));
    expect(m.getElement('x')?.metadata).toEqual({ a: 'a', k: 'new' });
    expect(m.getRelationships()[0]?.metadata).toEqual({ a: 'a', k: 'new' });
    const native = await buildLikeC4Model({ [FILE]: text });
    expect(native.elements['x']?.metadata).toEqual({ a: 'a', k: 'new' });
    expect(native.relations[0]?.metadata).toEqual({ a: 'a', k: 'new' });
  });

  it('refuses a key the first block already holds and changes no file', () => {
    const source = files("metadata {\n      k 'first'\n    }");
    const m = LikeC4Mutator.fromFiles({ [FILE]: source });
    for (const add of merge(m)) {
      expect(add).toThrow(InvalidWriteError);
      try { add(); } catch (error) { expect((error as InvalidWriteError).field).toBe('metadata.k'); }
    }
    expect(m.serialize()[FILE]).toBe(source);
  });
});

describe('review findings of wave 1 (regressions)', () => {
  it.each([['LF', '\n'], ['CRLF', '\r\n']])('removing a first block keeps the code after its brace on its line (%s)', (_name, eol) => {
    const source = (line: string) => `${SPEC}model {\n  x = service {\n    // a comment line\n    ${line}\n  }\n}\n`.replace(/\n/g, eol);
    const m = LikeC4Mutator.fromFiles({ [FILE]: source("metadata { k 'v' } link https://a.example") });
    m.updateElement('x', { metadata: { k: null } });
    expect(m.serialize()[FILE]).toBe(source('link https://a.example'));
    expect(m.getElement('x')?.links).toEqual([{ url: 'https://a.example' }]);
  });

  it.each<{ name: string; block: string; patch: MetadataPatch; expected: string; read: object }>([
    {
      name: 'the only removal of its line',
      block: "metadata {\n  k: /* keep */ 'x' other '''\n    multi\n  '''\n}",
      patch: { k: null },
      expected: "metadata {\n  other '''\n    multi\n  '''\n  /* keep */\n}",
      read: { other: 'multi' },
    },
    {
      name: 'another removal without comments on an earlier line',
      block: "metadata {\n  z 'z'\n  k: /* keep */ 'x' other '''\n    multi\n  '''\n}",
      patch: { z: null, k: null },
      expected: "metadata {\n  other '''\n    multi\n  '''\n  /* keep */\n}",
      read: { other: 'multi' },
    },
    {
      name: 'a second removal on the line, without comments',
      block: "metadata {\n  k: /* keep */ 'x' a 'a' j 'y' other '''\n    multi\n  '''\n}",
      patch: { k: null, j: null },
      expected: "metadata {\n  a 'a' other '''\n    multi\n  '''\n  /* keep */\n}",
      read: { a: 'a', other: 'multi' },
    },
  ])('places a kept comment after a neighbour\'s multi-line literal: $name', ({ block, patch, expected, read }) => {
    const { m, text } = written(UPDATE, block, patch);
    expect(text).toBe(UPDATE.text(expected));
    expect(UPDATE.read(m)).toEqual(read);
  });

  it.each([['LF', '\n'], ['CRLF', '\r\n']])('removing a first block after code on its line takes the space before it (%s)', (_name, eol) => {
    const source = (line: string) => `${SPEC}model {\n  ${line}\n  }\n}\n`.replace(/\n/g, eol);
    const m = LikeC4Mutator.fromFiles({ [FILE]: source("x = service { metadata { k 'v' }") });
    m.updateElement('x', { metadata: { k: null } });
    expect(m.serialize()[FILE]).toBe(source('x = service {'));
    expect(m.getElement('x')?.metadata).toBeUndefined();
  });

  it('keeps the comment of each of two blocks on one line in its own block', () => {
    const { text } = written(UPDATE, "metadata { k 'a' /* c1 */ } metadata { k 'b' /* c2 */ }", { k: null });
    expect(text).toBe(UPDATE.text('metadata {\n  /* c1 */\n} metadata {\n  /* c2 */\n}'));
  });

  it('adds array items after a block comment that spans the last item\'s line', () => {
    const { m, text } = written(UPDATE, "metadata {\n  k [\n    'a' /* x\n    y */\n  ]\n}", { k: ['a', 'b'] });
    expect(text).toBe(UPDATE.text("metadata {\n  k [\n    'a', /* x\n    y */\n    'b'\n  ]\n}"));
    expect(UPDATE.read(m)).toEqual({ k: ['a', 'b'] });
  });
});
