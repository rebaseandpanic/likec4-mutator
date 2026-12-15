/**
 * The block address foundation (lc4m-15.86 T001; rows 1–4 of the test
 * matrix): the enumeration of the top-level blocks of a type in a file,
 * the resolver of a block address `{ file, index }` with its refusals, the
 * shape checks of a block type and of a views block address, and the
 * placement at the end of an addressed block.
 *
 * Expected values come from the spec (Термины «Адрес блока», D1, D2,
 * ИНВ-3, ИНВ-7, FR-040) and from the source texts themselves: positions
 * are the offsets of the written blocks, numbering is per type and per
 * file in source order.  Refusals are asserted by type and field, not by
 * message text.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import type { BlockType } from '../../src/index.js';
import { C4Parser } from '../../src/parser/parser.js';
import type { ParsedDocument } from '../../src/parser/types.js';
import { ViewIndex } from '../../src/query/view-index.js';
import {
  addressedPlacement,
  blockAt,
  blockInsertEdit,
  chooseBlockPlacement,
  topLevelBlocks,
  type EditableScope,
  type TopLevelBlockNode,
} from '../../src/mutator/block-placement.js';
import { blockAddressShape, blockTypeShape, viewsBlockAddressShape } from '../../src/mutator/part-inputs.js';
import { applyEdits } from '../../src/mutator/text-edit.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';

const TYPES: readonly BlockType[] = ['specification', 'model', 'deployment', 'views', 'global'];

/** Parse one file; the parse must be clean. */
function parse(source: string): ParsedDocument {
  const doc = new C4Parser().parse(source);
  expect(doc.errors).toEqual([]);
  return doc;
}

/** The field `check` rejects on with InvalidWriteError; undefined when it accepts. */
function rejectedOn(check: () => unknown): string | undefined {
  try {
    check();
  } catch (err) {
    if (err instanceof InvalidWriteError) return err.field;
    throw err;
  }
  return undefined;
}

/** Source offset of a block node. */
function offsetOf(node: TopLevelBlockNode): number {
  return (node.$cstNode as { offset: number }).offset;
}

// ---------------------------------------------------------------------------
// Row 1: enumeration per type and file, in source order
// ---------------------------------------------------------------------------

describe('topLevelBlocks numbers the blocks of a type in a file in source order (row 1)', () => {
  // Blocks on one line, empty blocks, a block holding only comments, views
  // with and without a folder interleaved with the other types.
  const SOURCE = [
    'model { } views { }',
    'specification {',
    '  // only a comment',
    '}',
    "views 'Folder' {",
    '}',
    'model {',
    '  a = system',
    '}',
    'views {',
    '  view v1 {',
    '  }',
    '}',
    'deployment {}',
    'global {}',
    'specification {}',
    'global {',
    '  // notes',
    '}',
    'deployment {',
    '}',
    "views 'Other' { }",
    '',
  ].join('\n');

  /** Offsets of the blocks of each type, taken from the text above. */
  const at = (fragment: string, from = 0) => SOURCE.indexOf(fragment, from);
  const EXPECTED: Record<BlockType, number[]> = {
    specification: [at('specification {\n'), at('specification {}')],
    model: [at('model { }'), at('model {\n')],
    deployment: [at('deployment {}'), at('deployment {\n')],
    views: [at('views { }'), at("views 'Folder'"), at('views {\n'), at("views 'Other'")],
    global: [at('global {}'), at('global {\n')],
  };

  it.each(TYPES)('%s: every block, in source order', (type) => {
    const doc = parse(SOURCE);
    expect(topLevelBlocks(doc, type).map(offsetOf)).toEqual(EXPECTED[type]);
  });

  it('views: the index equals the ordinal of ViewIndex.blocks() on the same file', () => {
    const doc = parse(SOURCE);
    const blocks = topLevelBlocks(doc, 'views');
    const indexed = new ViewIndex([{ file: 'f.c4', ast: doc.ast }]).blocks().filter((block) => block.file === 'f.c4');
    expect(blocks).toHaveLength(4);
    expect(indexed.map((block) => block.ordinal)).toEqual([0, 1, 2, 3]);
    indexed.forEach((block, i) => expect(block.node, `views block ${i}`).toBe(blocks[i]));
  });

  it('numbering restarts in every file', () => {
    const documents = new Map([
      ['a.c4', parse('model {\n  a = system\n}\nmodel {\n  b = system\n}\n')],
      ['b.c4', parse('model {\n  c = system\n}\n')],
    ]);
    const resolved = blockAt('model', { file: 'b.c4', index: 0 }, documents, undefined);
    expect(resolved).toMatchObject({ file: 'b.c4', index: 0 });
    expect(resolved.node).toBe(topLevelBlocks(documents.get('b.c4')!, 'model')[0]);
    expect(rejectedOn(() => blockAt('model', { file: 'b.c4', index: 1 }, documents, undefined))).toBe('block.index');
    expect(blockAt('model', { file: 'a.c4', index: 1 }, documents, undefined).node).toBe(topLevelBlocks(documents.get('a.c4')!, 'model')[1]);
  });
});

// ---------------------------------------------------------------------------
// Row 2: blockAt refusals and their order
// ---------------------------------------------------------------------------

describe('blockAt refuses an address that names no editable block (row 2)', () => {
  const files = {
    'shared/shared.c4': 'model {\n  shared = system\n}\n',
    'app/a.c4': 'model {\n  a = system\n}\nmodel {\n  b = system\n}\n',
    'app/b.c4': 'specification {\n  element system\n}\n',
    'other/other.c4': 'model {\n  other = system\n}\n',
  };
  const app = { name: 'app', include: { paths: ['../shared'] } };
  const configs = { 'app/.likec4rc': JSON.stringify(app), 'other/.likec4rc': '{name:"other"}' };
  let documents: Map<string, ParsedDocument>;
  let editable: EditableScope;

  beforeAll(async () => {
    const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
    const project = workspace.select('app');
    documents = new Map(project.files.map((file) => [file, parse(workspace.sources[file]!)]));
    editable = { files: new Set(project.editableFiles), project: project.id };
  });

  it('the binding: the shared file is loaded and read-only, the other project is not loaded (control)', () => {
    expect([...documents.keys()].sort()).toEqual(['app/a.c4', 'app/b.c4', 'shared/shared.c4']);
    expect([...editable.files].sort()).toEqual(['app/a.c4', 'app/b.c4']);
  });

  it.each([
    { name: 'not an object', address: null, field: 'block' },
    { name: 'a string', address: 'app/a.c4', field: 'block' },
    { name: 'no file', address: { index: 0 }, field: 'block.file' },
    { name: 'a file that is not a string', address: { file: 1, index: 0 }, field: 'block.file' },
    { name: 'no index', address: { file: 'app/a.c4' }, field: 'block.index' },
    { name: 'a negative index', address: { file: 'app/a.c4', index: -1 }, field: 'block.index' },
    { name: 'a fractional index', address: { file: 'app/a.c4', index: 0.5 }, field: 'block.index' },
    { name: 'an index that is a string', address: { file: 'app/a.c4', index: '0' }, field: 'block.index' },
    { name: 'an unknown key', address: { file: 'app/a.c4', index: 0, folder: 'x' }, field: 'block.folder' },
    { name: 'a file that is not loaded', address: { file: 'other/other.c4', index: 0 }, field: 'block.file' },
    { name: 'a file that does not exist', address: { file: 'app/missing.c4', index: 0 }, field: 'block.file' },
    { name: 'a read-only file of the project', address: { file: 'shared/shared.c4', index: 0 }, field: 'block.file' },
    { name: 'the index one past the last block', address: { file: 'app/a.c4', index: 2 }, field: 'block.index' },
    { name: 'a file without a block of the type', address: { file: 'app/b.c4', index: 0 }, field: 'block.index' },
    // Two faults at once: the earlier check decides the field.
    { name: 'unknown key and a bad file', address: { file: 7, index: 0, extra: true }, field: 'block.extra' },
    { name: 'bad file shape and a bad index', address: { file: 7, index: -1 }, field: 'block.file' },
    { name: 'unloaded file and a negative index', address: { file: 'other/other.c4', index: -1 }, field: 'block.index' },
    { name: 'unloaded file and an index out of range', address: { file: 'other/other.c4', index: 9 }, field: 'block.file' },
    { name: 'read-only file and an index out of range', address: { file: 'shared/shared.c4', index: 9 }, field: 'block.file' },
  ])('$name → $field', ({ address, field }) => {
    const before = [...documents].map(([file, doc]) => [file, doc.fullText, topLevelBlocks(doc, 'model').length]);
    expect(rejectedOn(() => blockAt('model', address as never, documents, editable))).toBe(field);
    expect([...documents].map(([file, doc]) => [file, doc.fullText, topLevelBlocks(doc, 'model').length])).toEqual(before);
  });

  it('a given field prefixes every refusal', () => {
    expect(rejectedOn(() => blockAt('model', null as never, documents, editable, 'into'))).toBe('into');
    expect(rejectedOn(() => blockAt('model', { file: 'other/other.c4', index: 0 }, documents, editable, 'into'))).toBe('into.file');
    expect(rejectedOn(() => blockAt('model', { file: 'shared/shared.c4', index: 0 }, documents, editable, 'into'))).toBe('into.file');
    expect(rejectedOn(() => blockAt('model', { file: 'app/a.c4', index: 2 }, documents, editable, 'into'))).toBe('into.index');
  });

  it('without an editable scope a loaded read-only file is accepted (control)', () => {
    expect(blockAt('model', { file: 'shared/shared.c4', index: 0 }, documents, undefined).file).toBe('shared/shared.c4');
  });

  it('an address in range resolves to that block of that file (control)', () => {
    const resolved = blockAt('model', { file: 'app/a.c4', index: 1 }, documents, editable);
    expect(resolved.file).toBe('app/a.c4');
    expect(resolved.index).toBe(1);
    expect(resolved.document).toBe(documents.get('app/a.c4'));
    expect(resolved.node).toBe(topLevelBlocks(documents.get('app/a.c4')!, 'model')[1]);
    expect(offsetOf(resolved.node)).toBe(files['app/a.c4'].indexOf('model {\n  b'));
  });
});

// ---------------------------------------------------------------------------
// Row 3: the block type and the views block address shape
// ---------------------------------------------------------------------------

describe('block type and address shapes (row 3)', () => {
  it.each(TYPES)('%s is a block type', (type) => {
    expect(rejectedOn(() => blockTypeShape(type))).toBeUndefined();
  });

  it.each([['likec4lib'], ['imports'], [''], ['Model'], [1], [null], [undefined], [{}]])('%j is not a block type → type', (value) => {
    expect(rejectedOn(() => blockTypeShape(value))).toBe('type');
  });

  it('a given field names the refusal', () => {
    expect(rejectedOn(() => blockTypeShape('likec4lib', 'mutations[0].type'))).toBe('mutations[0].type');
  });

  // The views block address keeps the fields of 0.25.0 (ИНВ-1); the general address uses the same ones.
  it.each([
    { address: undefined, field: 'block' },
    { address: [], field: 'block' },
    { address: { index: 0 }, field: 'block.file' },
    { address: { file: null, index: 0 }, field: 'block.file' },
    { address: { file: 'f.c4' }, field: 'block.index' },
    { address: { file: 'f.c4', index: -1 }, field: 'block.index' },
    { address: { file: 'f.c4', index: 1.5 }, field: 'block.index' },
    { address: { file: 'f.c4', index: 0, path: [0] }, field: 'block.path' },
    { address: { file: 'f.c4', index: 0 }, field: undefined },
  ])('views block address $address → $field', ({ address, field }) => {
    expect(rejectedOn(() => viewsBlockAddressShape(address))).toBe(field);
    expect(rejectedOn(() => blockAddressShape(address))).toBe(field);
    expect(rejectedOn(() => viewsBlockAddressShape(address, 'into'))).toBe(field?.replace(/^block/, 'into'));
  });
});

// ---------------------------------------------------------------------------
// Row 4: placement at the end of the addressed block
// ---------------------------------------------------------------------------

describe('addressedPlacement appends to the end of the addressed block (row 4)', () => {
  const CASES: ReadonlyArray<{ type: BlockType; header: string; first: string; second: string; added: string }> = [
    { type: 'specification', header: 'specification', first: 'element one', second: 'element two', added: 'element three' },
    { type: 'model', header: 'model', first: 'one = system', second: 'two = system', added: 'three = system' },
    { type: 'deployment', header: 'deployment', first: 'environment one', second: 'environment two', added: 'environment three' },
    { type: 'views', header: "views 'f'", first: 'view one {\n  }', second: 'view two {\n  }', added: 'view three {}' },
    { type: 'global', header: 'global', first: 'predicateGroup one {\n    include *\n  }', second: 'predicateGroup two {\n    include *\n  }', added: 'predicateGroup three { include * }' },
  ];

  /** Two blocks of the type with a block of another type between them and a comment after them. */
  function source({ type, header, first, second }: (typeof CASES)[number], firstText = first, secondText = second): string {
    const plain = type === 'views' ? 'views' : header;
    const other = type === 'model' ? 'views {\n}\n' : 'model {\n}\n';
    return `${plain} {\n  ${firstText}\n}\n${other}${header} {\n  ${secondText}\n}\n// tail\n`;
  }

  it.each(CASES)('$type: the second block gets the construct; the rest is kept byte for byte', (c) => {
    const text = source(c);
    const doc = parse(text);
    const resolved = blockAt(c.type, { file: 'f.c4', index: 1 }, new Map([['f.c4', doc]]), undefined);
    const placement = addressedPlacement(c.type, resolved);
    expect(placement.file).toBe('f.c4');
    const after = applyEdits(text, [blockInsertEdit(c.type, doc, placement, (indent) => `${indent}${c.added}`)]);
    expect(after).toBe(source(c, c.first, `${c.second}\n  ${c.added}`));
  });

  it.each(CASES)('$type: without an address the first block is still chosen (control)', (c) => {
    const text = source(c);
    const doc = parse(text);
    const placement = chooseBlockPlacement(c.type, new Map([['f.c4', doc]]), undefined);
    const after = applyEdits(text, [blockInsertEdit(c.type, doc, placement, (indent) => `${indent}${c.added}`)]);
    expect(after).toBe(source(c, `${c.first}\n  ${c.added}`));
  });
});
