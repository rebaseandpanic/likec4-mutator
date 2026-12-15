/**
 * Placement of a construct written at the top level of a `specification`,
 * `model`, `deployment`, `views` or `global` block (D4, D11, D27, D41, D62;
 * lc4m-15.32.1 US-9): the file it goes to, and the block it is appended to
 * or the new block that is created for it.  A `views` block can also be
 * chosen by its folder (D180).
 */
import type { ParsedDocument } from '../parser/types.js';
import type { BlockAddress, BlockType } from '../query/types.js';
import { blockAddressShape } from './part-inputs.js';
import { toSingleLine } from '../query/likec4-text.js';
import { escapeString } from './codegen.js';
import { mergeOrder } from '../query/workspace-index.js';
import { getNodeIndent } from './indent.js';
import { BodyInsertions } from './body-layout.js';
import type { CstNodeLike } from './cst-helpers.js';
import type { TextEdit } from './text-edit.js';
import { lineEndingOf, sourcePayloadStart, withLineEnding } from './text-edit.js';
import { checkFile, InvalidWriteError } from './write-checks.js';

/** Keyword of a top-level block a construct can be placed in. */
export type BlockKeyword = 'specification' | 'model' | 'deployment' | 'views' | 'global' | 'likec4lib';

/** A top-level `model` / `deployment` / `views` block node with its CST. */
export interface TopLevelBlockNode {
  $type?: string;
  $cstNode?: CstNodeLike;
}

/** Where a construct is written. */
export interface BlockPlacement<B extends TopLevelBlockNode = TopLevelBlockNode> {
  /** File the construct is written to */
  file: string;
  /**
   * The block it is appended to; undefined when a new block is appended at
   * the end of `file`
   */
  block?: B;
}

/** Property of the document AST holding the blocks of each keyword. */
const BLOCKS_PROPERTY: Readonly<Record<BlockKeyword, string>> = {
  specification: 'specifications',
  model: 'models',
  deployment: 'deployments',
  views: 'views',
  global: 'globals',
  likec4lib: 'likec4lib',
};

/** What a write of each keyword places, for the error without any loaded file. */
const PLACED: Readonly<Record<BlockKeyword, string>> = {
  specification: 'the kind or tag',
  model: 'the model element or relationship',
  deployment: 'the deployment model',
  views: 'the view',
  global: 'the global definition',
  likec4lib: 'the library icon',
};

/**
 * Choose where a construct of a `keyword` block is written.  The choice
 * branches on `file` first:
 *
 * - **Explicit `file`** (must be a loaded file): that file's first `keyword`
 *   block, else a new block at the end of that file.  No other file is
 *   consulted.
 * - **No `file`:** the first `keyword` block of the first file, in LikeC4's
 *   document order, that has one; else a new block at the end of the first
 *   file with a `model` block; else of the first file.
 *
 * @param documents - Every loaded document by file name
 * @param file      - The caller's `file` option
 * @throws {InvalidWriteError} on `file` when `file` is not a loaded file, or
 *   when no file is loaded
 */
export function chooseBlockPlacement<B extends TopLevelBlockNode>(
  keyword: BlockKeyword,
  documents: ReadonlyMap<string, ParsedDocument>,
  file: string | undefined,
): BlockPlacement<B> {
  if (file !== undefined) {
    checkFile(file, documents.keys());
    return placementIn<B>(keyword, file, documents.get(file)!);
  }
  const ordered = mergeOrder([...documents].map(([name, doc]) => ({ file: name, ast: doc.ast })));
  const withBlock = ordered.find((doc) => firstBlock(keyword, documents.get(doc.file!)!) !== undefined);
  if (withBlock) return placementIn<B>(keyword, withBlock.file!, documents.get(withBlock.file!)!);
  const withModel = ordered.find((doc) => ((doc.ast as { models?: unknown[] }).models ?? []).length > 0);
  const chosen = withModel ?? ordered[0];
  if (!chosen) {
    throw new InvalidWriteError('file', `no file is loaded, so there is no file to write ${PLACED[keyword]} to`);
  }
  return { file: chosen.file! };
}

/**
 * The folder of a `views` block as LikeC4 reads it (LS `parseViews`): none
 * (`undefined`) when absent or blank, else on one line.  A folder value of a
 * write is normalized the same way (`null` and `''` mean none).
 */
export function viewsFolder(folder: string | null | undefined): string | undefined {
  return folder && folder.trim() !== '' ? toSingleLine(folder) : undefined;
}

/**
 * The first `views` block of `doc` whose folder is `folder` as LikeC4 reads
 * both (see {@link viewsFolder}: `null`, `''` or a blank folder mean none);
 * undefined when there is none, in which case a new block with that folder
 * goes at the end of the file (D180).
 */
export function viewsBlockByFolder<B extends TopLevelBlockNode & { folder?: string }>(
  doc: ParsedDocument,
  folder: string | null | undefined,
): B | undefined {
  const wanted = viewsFolder(folder);
  const blocks = ((doc.ast as unknown as Record<string, B[] | undefined>).views ?? []);
  return blocks.find((block) => block.$cstNode !== undefined && viewsFolder(block.folder) === wanted);
}

/**
 * The TextEdit that writes `snippet` at `placement` in `doc` (the document
 * the placement was chosen in): appended to the end of the chosen block, or wrapped
 * in a new `keyword { ... }` block appended at the end of the file, after a
 * blank line.  Line breaks are written with the file's line ending.
 *
 * @param snippet - Produces the construct's text (one or more lines, without
 *                  the final line break) for the given indentation
 * @param header  - For a new `views` block: its folder (`views '<folder>' {`),
 *                  written as a single-line string; none when undefined
 */
export function blockInsertEdit(
  keyword: BlockKeyword,
  doc: ParsedDocument,
  placement: Pick<BlockPlacement, 'block'>,
  snippet: (indent: string) => string,
  header?: { folder?: string; preserveSnippetLineEndings?: boolean },
): TextEdit {
  const { fullText } = doc;
  const eol = lineEndingOf(fullText);
  const keep = header?.preserveSnippetLineEndings === true;
  const blockCst = placement.block?.$cstNode;
  if (blockCst) {
    const inserts = BodyInsertions.forBlock(blockCst, fullText, getNodeIndent(placement.block, fullText), keep ? eol : undefined);
    inserts.append(snippet(inserts.innerIndent) + (keep ? eol : '\n'));
    const [edit] = inserts.apply([]);
    if (!edit) throw new Error(`internal: no edit for the ${keyword} block insertion`);
    return withLineEnding([edit], eol)[0]!;
  }
  const lineBreak = keep ? eol : '\n';
  return appendBlock(keyword, fullText, header?.folder, snippet('  ') + lineBreak, lineBreak, keep);
}

/** Append an empty top-level block, using the same separator and quoting as a populated block. */
export function emptyBlockEdit(type: BlockType, doc: ParsedDocument, folder?: string): TextEdit {
  return appendBlock(type, doc.fullText, folder, '', lineEndingOf(doc.fullText), true);
}

function appendBlock(keyword: BlockKeyword, fullText: string, name: string | undefined, body: string, lineBreak: string, keep: boolean): TextEdit {
  const separator = fullText.length === sourcePayloadStart(fullText) ? '' : /\r?\n$/.test(fullText) ? lineBreak : lineBreak.repeat(2);
  const folder = name !== undefined ? ` '${escapeString(name)}'` : '';
  const newText = `${separator}${keyword}${folder} {${lineBreak}${body}}${lineBreak}`;
  return withLineEnding([{ offset: fullText.length, end: fullText.length, newText, preserveLineEndings: keep }], lineEndingOf(fullText))[0]!;
}

/**
 * The placement into the first `model` block of `doc`.
 *
 * @throws {Error} when `doc` has no `model` block
 */
export function firstModelBlock(doc: ParsedDocument): Pick<BlockPlacement, 'block'> {
  const block = firstBlock('model', doc);
  if (!block) throw new Error('No model block found in document');
  return { block };
}

/** The placement in `file`: its first `keyword` block, else a new block. */
function placementIn<B extends TopLevelBlockNode>(keyword: BlockKeyword, file: string, doc: ParsedDocument): BlockPlacement<B> {
  const block = firstBlock<B>(keyword, doc);
  return block ? { file, block } : { file };
}

/** The first `keyword` block of `doc` that has a CST node; undefined when it has none. */
function firstBlock<B extends TopLevelBlockNode>(keyword: BlockKeyword, doc: ParsedDocument): B | undefined {
  const blocks = ((doc.ast as unknown as Record<string, B[] | undefined>)[BLOCKS_PROPERTY[keyword]] ?? []);
  return blocks.find((block) => block.$cstNode !== undefined);
}

/** The editable files of the selected project and its id, for the refusal of a file outside them. */
export interface EditableScope {
  files: ReadonlySet<string>;
  project: string | undefined;
}

/** A block an address names, resolved in the document it is written in. */
export interface ResolvedBlock<B extends TopLevelBlockNode = TopLevelBlockNode> {
  document: ParsedDocument;
  file: string;
  node: B;
  /** 0-based position among the blocks of its type in `file` */
  index: number;
}

/**
 * The top-level blocks of `type` in `doc`, in source order; the position of
 * a block in this list is its block address index (D1).  Blocks without a
 * body text and blocks holding only comments are included.  This is the
 * same list `ViewIndex.blocks()` numbers for `views` (the AST array of the
 * document), so both give a views block the same index.
 */
export function topLevelBlocks<B extends TopLevelBlockNode>(doc: ParsedDocument, type: BlockType): readonly B[] {
  return [...((doc.ast as unknown as Record<string, B[] | undefined>)[BLOCKS_PROPERTY[type]] ?? [])];
}

/**
 * The block of `type` at `address` (D1): `file` a loaded file of the selected
 * project inside its editable sources (INV-3), `index` the 0-based position
 * among the blocks of `type` of that file.  Checked in this order: the
 * address shape, the file loaded, the file editable, the index in range.
 *
 * @param documents - Every loaded document of the selected project by file name
 * @param editable  - The editable files of the selected project; undefined when every loaded file is editable
 * @throws {InvalidWriteError} on `<field>`, `<field>.<key>`, `<field>.file` or `<field>.index`
 */
export function blockAt<B extends TopLevelBlockNode>(
  type: BlockType,
  address: BlockAddress,
  documents: ReadonlyMap<string, ParsedDocument>,
  editable: EditableScope | undefined,
  field = 'block',
): ResolvedBlock<B> {
  blockAddressShape(address, field);
  const { file, index } = address;
  checkFile(file, documents.keys(), `${field}.file`);
  if (editable && !editable.files.has(file)) {
    throw new InvalidWriteError(`${field}.file`, `'${file}' is outside the editable sources of project '${editable.project}'`);
  }
  const document = documents.get(file)!;
  const blocks = topLevelBlocks<B>(document, type);
  if (index >= blocks.length) {
    throw new InvalidWriteError(`${field}.index`, `${index} is not the index of a ${type} block of '${file}', which has ${blocks.length}`);
  }
  return { document, file, node: blocks[index]!, index };
}

/**
 * Resolve an explicit destination after the operation's ordinary input checks.
 * Batch shape validation comes first. Check the address shape, loaded file,
 * editability and index before comparing selectors. Then the caller checks
 * scope, hierarchy, identity and capture in this block and writes there.
 * An address never creates a block.
 */
export function checkPlacementAddress<B extends TopLevelBlockNode = TopLevelBlockNode>(
  type: BlockType, block: BlockAddress, selectors: { file?: string; folder?: string | null; nested?: boolean },
  documents: ReadonlyMap<string, ParsedDocument>, editable: EditableScope | undefined,
): ResolvedBlock<B> {
  const resolved = blockAt<B & { folder?: string }>(type, block, documents, editable);
  if (selectors.file !== undefined && selectors.file !== resolved.file) {
    throw new InvalidWriteError('block', 'the block and file must name the same file');
  }
  if (type === 'views' && selectors.folder !== undefined && viewsFolder(selectors.folder) !== viewsFolder(resolved.node.folder)) {
    throw new InvalidWriteError('block', 'the folder must match the addressed views block');
  }
  if (selectors.nested) throw new InvalidWriteError('block', 'a top-level block cannot select a nested destination');
  return resolved;
}

/** Attribute destination failures to the explicit file, then the address, preserving the original field otherwise. */
export function destinationField(addressed: boolean, fileGiven: boolean, released: string): string {
  return addressed ? fileGiven ? 'file' : 'block' : released;
}

/**
 * The placement that appends a construct at the end of the addressed block
 * `resolved` — the shape {@link chooseBlockPlacement} returns for an existing
 * block, so {@link blockInsertEdit} writes it the same way.  An address
 * never creates a block (D2).
 */
export function addressedPlacement<B extends TopLevelBlockNode>(type: BlockType, resolved: ResolvedBlock<B>): BlockPlacement<B> & { block: B } {
  if (resolved.node.$cstNode === undefined) throw new Error(`internal: the addressed ${type} block ${resolved.index} of '${resolved.file}' has no source text`);
  return { file: resolved.file, block: resolved.node };
}
