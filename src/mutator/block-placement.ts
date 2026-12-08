/**
 * Placement of a construct written at the top level of a `specification`,
 * `model`, `deployment`, `views` or `global` block (D4, D11, D27, D41, D62;
 * lc4m-15.32.1 US-9): the file it goes to, and the block it is appended to
 * or the new block that is created for it.  A `views` block can also be
 * chosen by its folder (D180).
 */
import type { ParsedDocument } from '../parser/types.js';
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
  const separator = fullText.length === sourcePayloadStart(fullText) ? '' : /\r?\n$/.test(fullText) ? lineBreak : lineBreak.repeat(2);
  const folder = header?.folder !== undefined ? ` '${escapeString(header.folder)}'` : '';
  const newText = `${separator}${keyword}${folder} {${lineBreak}${snippet('  ')}${lineBreak}}${lineBreak}`;
  return withLineEnding([{ offset: fullText.length, end: fullText.length, newText, preserveLineEndings: keep }], eol)[0]!;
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
