/**
 * The metadata source of one body (every `metadata { … }` block with its
 * attribute occurrences), the value rewrite that keeps an attribute's written
 * form (US-1, ИНВ-1, ИНВ-6) and the block cleanup rule after property
 * removals (ИНВ-3).
 *
 * LikeC4 reads only the first metadata block of a body, also when it is
 * empty.  Comment ownership and the removal of properties follow
 * `comment-ownership.ts` (ИНВ-9, ИНВ-2).
 */
import { GrammarUtils, type CstNode } from 'langium';
import { commentRanges, isLikeC4Id } from '../parser/grammar.js';
import {
  blockHoldsComment,
  cutPart,
  lineEndOutside,
  propertyRemovalEdits,
  type MetadataAttributeRanges,
  type MetadataBlockRanges,
  type MetadataCommentOwner,
  type OwnedComment,
  type PropertyRemoval,
} from './comment-ownership.js';
import {
  buildRemovalEdit,
  expandRangeToConsumeSurroundingNewlines,
  lineEndOffset,
  lineStartOffset,
  ownLineIndent,
  type BodyOwnerNode,
} from './cst-helpers.js';
import {
  metadataBlocks,
  metadataTextSlots,
  readMarkdownOrString,
  readWrittenBoolean,
  type MarkdownOrStringShape,
  type MetadataAttributeShape,
} from './metadata-ops.js';
import { formatMetadataValue, type MetadataInputValue, type MetadataTextSlots } from './metadata-values.js';
import type { TextInput } from './text-values.js';
import type { TextEdit } from './text-edit.js';
import type { TextRange } from './write-checks.js';

/** A written metadata value with its form: quoted or Markdown text, a bare Boolean, or an array of texts. */
export type MetadataWrittenValue =
  | { readonly form: 'text'; readonly value: string }
  | { readonly form: 'boolean'; readonly value: boolean }
  | { readonly form: 'array'; readonly value: readonly string[] };

/** One attribute occurrence of a metadata block. */
export interface MetadataSourceAttribute extends MetadataAttributeRanges {
  readonly key: string;
  /** 1-based number among the attributes with this key in this block; a recovered attribute without a value counts. */
  readonly occurrence: number;
  /** The written `:` after the key. */
  readonly colon?: TextRange;
  /** The written `;` ending the attribute. */
  readonly semicolon?: TextRange;
  /**
   * The written value, decoded as the declared read decodes it (escapes
   * decoded, whitespace not normalized); absent for a recovered attribute.
   */
  readonly written?: MetadataWrittenValue;
  /** The previous spelling of the value (text form rule of a rewrite). */
  readonly slots: MetadataTextSlots;
}

/** One `metadata { … }` block of a body. */
export interface MetadataSourceBlock extends MetadataBlockRanges {
  /** 1-based number among the metadata blocks of the body, in source order. */
  readonly block: number;
  /** End of the block's CST, past its `}`. */
  readonly end: number;
  /** True for the first block: the only one LikeC4 reads. */
  readonly read: boolean;
  readonly attributes: readonly MetadataSourceAttribute[];
}

/** Options of {@link rewriteAttributeValueEdits}. */
export interface RewriteValueOptions {
  /** Indentation of the attribute's line: new text is rendered at it (two-space unit below it). */
  readonly indent: string;
  /** Field path of the value in the operation input, for refusals of the text. */
  readonly field: string;
  /** Owners of the comments of the attribute's body, from `metadataCommentOwners` over the same blocks. */
  readonly owners: readonly OwnedComment<MetadataCommentOwner>[];
  /**
   * The text another edit of the same write puts right after the attribute;
   * the new value is parted from it, not from the current neighbour.
   */
  readonly followedBy?: string;
}

/** Options of {@link metadataBlockCleanup}. */
export interface BlockCleanupOptions {
  /** False for the occurrence write, which never removes a block. */
  readonly removeBlocks: boolean;
  /** True when the same write adds attributes to the first block. */
  readonly firstGainsAttributes?: boolean;
  /**
   * The edits of other properties of the same write in the same file: a
   * block alone on its line goes with the line break that no such edit
   * already takes.
   */
  readonly fixed?: readonly TextRange[];
}

/** Result of {@link metadataBlockCleanup}. */
export interface BlockCleanup {
  /** The blocks that go: the removals inside them are replaced by `edits`. */
  readonly removed: readonly MetadataSourceBlock[];
  /** The edits that remove those blocks. */
  readonly edits: readonly TextEdit[];
}

/**
 * The metadata blocks of `body` in source order, with their attribute
 * occurrences (attributes without a key are not addressable and are left out).
 */
export function readMetadataSource(body: BodyOwnerNode['body']): MetadataSourceBlock[] {
  return metadataBlocks({ body }).map((node, index) => {
    const cst = node.$cstNode as CstNode;
    const open = GrammarUtils.findNodeForKeyword(cst, '{')?.offset ?? cst.offset;
    const close = GrammarUtils.findNodeForKeyword(cst, '}')?.offset ?? cst.end;
    const counts = new Map<string, number>();
    const attributes = (node.props ?? []).flatMap((attr): MetadataSourceAttribute[] => {
      if (attr.key === undefined || !attr.$cstNode) return [];
      const occurrence = (counts.get(attr.key) ?? 0) + 1;
      counts.set(attr.key, occurrence);
      return [sourceAttribute(attr, attr.key, attr.$cstNode, occurrence)];
    });
    return { block: index + 1, offset: cst.offset, end: cst.end, open, close, read: index === 0, attributes };
  });
}

function sourceAttribute(attr: MetadataAttributeShape, key: string, cst: CstNode, occurrence: number): MetadataSourceAttribute {
  // The parser's value nodes are CST nodes; the shapes of metadata-ops type only their text.
  const valueCst = (attr.value?.$cstNode as CstNode | undefined) ?? GrammarUtils.findNodeForProperty(cst, 'boolValue');
  const array = attr.value?.$type === 'MetadataArray' ? attr.value.values ?? [] : undefined;
  const colon = GrammarUtils.findNodeForKeyword(cst, ':');
  const semicolon = GrammarUtils.findNodeForKeyword(cst, ';');
  return {
    key,
    occurrence,
    offset: cst.offset,
    end: cst.end,
    ...(valueCst && { value: rangeOf(valueCst) }),
    ...(array && { items: array.flatMap((item) => item.$cstNode ? [rangeOf(item.$cstNode as CstNode)] : []) }),
    ...(colon && { colon: rangeOf(colon) }),
    ...(semicolon && { semicolon: rangeOf(semicolon) }),
    ...writtenValue(attr, array),
    slots: metadataTextSlots(attr),
  };
}

function writtenValue(attr: MetadataAttributeShape, array: readonly MarkdownOrStringShape[] | undefined): { written?: MetadataWrittenValue } {
  if (array) {
    const items = array.map(readMarkdownOrString);
    return items.length > 0 && items.every((item) => item !== undefined) ? { written: { form: 'array', value: items } } : {};
  }
  if (attr.value) {
    const text = readMarkdownOrString(attr.value);
    return text === undefined ? {} : { written: { form: 'text', value: text } };
  }
  const flag = readWrittenBoolean(attr);
  return flag === undefined ? {} : { written: { form: 'boolean', value: flag } };
}

function rangeOf(node: { offset: number; end: number }): TextRange {
  return { offset: node.offset, end: node.end };
}

/**
 * The edits that set `value` on `attribute`, rewriting only its value (US-1).
 *
 * - The key, the written `:` and `;`, the spacing and the comments the
 *   attribute owns (ИНВ-9) stay byte for byte.
 * - Array to array: positions are matched by index.  A matched position
 *   receives the new item in its text form (Markdown or quoted, as today) and
 *   keeps its comments; surplus positions go with their comments; new
 *   positions follow the array's layout — appended on the line of a one-line
 *   array, else on their own lines at the item indentation, the closing
 *   bracket keeping its line.
 * - Any other pair (scalar, Boolean, array, change of shape): the value is
 *   rendered again by the existing text form rule; comments inside an old
 *   array go with it.  Booleans stay bare and text stays text (ИНВ-6).
 * - One space is added only where the new value would join an identifier
 *   neighbour (`k'x'` set to `true` gives `k true`).
 *
 * New line breaks are `\n`; the caller writes them with the file's line
 * ending, as for the other metadata edits.
 *
 * @throws {Error} (internal) for an attribute without a written value: writes
 *   refuse files with syntax errors, the only place such an attribute exists.
 */
export function rewriteAttributeValueEdits(
  fullText: string,
  attribute: MetadataSourceAttribute,
  value: MetadataInputValue,
  options: RewriteValueOptions,
): TextEdit[] {
  const range = attribute.value;
  if (!range) throw new Error('Internal error: a metadata attribute without a written value');
  const items = attribute.items;
  if (Array.isArray(value) && value.length > 0 && items && items.length > 0) {
    return arrayRewriteEdits(fullText, attribute, range, items, value, options);
  }
  const next = options.followedBy !== undefined && range.end === attribute.end ? options.followedBy[0] : fullText[range.end];
  return [separatedReplacement(fullText, range, formatMetadataValue(value, options.indent, options.field, attribute.slots), next)];
}

function arrayRewriteEdits(
  fullText: string,
  attribute: MetadataSourceAttribute,
  range: TextRange,
  items: readonly TextRange[],
  texts: readonly TextInput[],
  { indent, field, owners }: RewriteValueOptions,
): TextEdit[] {
  const edits: TextEdit[] = [];
  const matched = Math.min(items.length, texts.length);
  for (let index = 0; index < matched; index++) {
    const item = items[index]!;
    const at = ownLineIndent(fullText, item.offset) ?? indent;
    edits.push({
      offset: item.offset,
      end: item.end,
      newText: formatMetadataValue(texts[index]!, at, `${field}[${index}]`, { scalar: attribute.slots.items?.[index] }),
    });
  }

  if (texts.length < items.length) {
    const comments = owners.filter(({ owner }) => owner.level === 'value' && owner.attribute === attribute);
    const removals: PropertyRemoval[] = [];
    const enclosing = { open: range.offset, close: range.end - 1 };
    for (let index = matched; index < items.length; index++) {
      const item = items[index]!;
      const comma = commaBetween(fullText, items[index - 1]!.end, item.offset, comments);
      if (comma !== undefined) removals.push({ offset: comma, end: comma + 1, kept: [], enclosing });
      removals.push({ offset: item.offset, end: item.end, kept: [], enclosing });
      for (const comment of comments) {
        if (comment.owner.level === 'value' && comment.owner.item === index) {
          removals.push({ offset: comment.offset, end: comment.end, kept: [], enclosing });
        }
      }
    }
    // Inside brackets a cut needs a space only where two identifier characters would meet.
    edits.push(...propertyRemovalEdits(fullText, removals, edits).map((edit) =>
      edit.newText === ' ' && !joinsIdentifier(fullText[edit.offset - 1], fullText[edit.end]) ? { ...edit, newText: '' } : edit));
    return edits;
  }

  if (texts.length > items.length) {
    const last = items.at(-1)!;
    const close = range.end - 1;
    if (!fullText.slice(range.offset, range.end).includes('\n')) {
      const added = texts.slice(matched).map((text, index) => formatMetadataValue(text, indent, `${field}[${matched + index}]`));
      edits.push({ offset: last.end, end: last.end, newText: added.map((text) => `, ${text}`).join('') });
      return edits;
    }
    const itemIndent = ownLineIndent(fullText, last.offset) ??
      items.map((item) => ownLineIndent(fullText, item.offset)).find((at) => at !== undefined) ??
      indent + '  ';
    const lines = texts.slice(matched)
      .map((text, index) => itemIndent + formatMetadataValue(text, itemIndent, `${field}[${matched + index}]`))
      .join(',\n');
    // The line ending the last item's line may lie inside a block comment: the items go after the whole comment.
    const comments = commentRanges(fullText.slice(last.end, close))
      .map((comment) => ({ offset: comment.offset + last.end, end: comment.end + last.end }));
    const lineEnd = lineEndOutside(fullText, last.end, comments);
    if (close < lineEnd || lineEnd === last.end) {
      // The closing bracket follows on the last item's line, or nothing does: the items go right after it.
      edits.push({ offset: last.end, end: last.end, newText: `,\n${lines}` });
    } else {
      edits.push({ offset: last.end, end: last.end, newText: ',' }, { offset: lineEnd, end: lineEnd, newText: `\n${lines}` });
    }
  }
  return edits;
}

/** Offset of the `,` between two array positions, outside the comments between them. */
export function commaBetween(text: string, from: number, to: number, comments: readonly TextRange[]): number | undefined {
  for (let at = from; at < to; at++) {
    const comment = comments.find((range) => range.offset <= at && at < range.end);
    if (comment) {
      at = comment.end - 1;
      continue;
    }
    if (text[at] === ',') return at;
  }
  return undefined;
}

/** Replace `range` with `newText`, one space added where it would join an identifier neighbour. */
function separatedReplacement(fullText: string, range: TextRange, newText: string, next = fullText[range.end]): TextEdit {
  const before = joinsIdentifier(fullText[range.offset - 1], newText[0]) ? ' ' : '';
  const after = joinsIdentifier(newText.at(-1), next) ? ' ' : '';
  return { offset: range.offset, end: range.end, newText: before + newText + after };
}

const identifierChars = new Map<string, boolean>();

/** True when two adjacent characters both belong to the identifier alphabet, so they would lex as one token. */
export function joinsIdentifier(left: string | undefined, right: string | undefined): boolean {
  return left !== undefined && right !== undefined && isIdentifierChar(left) && isIdentifierChar(right);
}

function isIdentifierChar(ch: string): boolean {
  let known = identifierChars.get(ch);
  if (known === undefined) {
    known = isLikeC4Id(`a${ch}a`);
    identifierChars.set(ch, known);
  }
  return known;
}

/**
 * The block cleanup after property removals (ИНВ-3).
 *
 * - A later block emptied of its attributes by `removals` goes only when it
 *   keeps no comment (`blockHoldsComment`).  A later block that was already
 *   empty is left as it is.
 * - The first block goes only when it is emptied the same way, the write adds
 *   no attribute to it and no later block survives this cleanup, empty or not:
 *   otherwise LikeC4 would start reading the next block.
 * - `removeBlocks: false` (the occurrence write) removes no block.
 *
 * Blocks go with the released block removal edits: the first block with its
 * preceding line break, a later block as a construct.  A block alone on its
 * line whose released edit would overlap an edit of `options.fixed` (a tag
 * list removed from the line before, with its line break) goes with the
 * other line break of its line instead: the text is the same.  The caller
 * leaves out the removals inside the blocks that go.
 */
export function metadataBlockCleanup(
  fullText: string,
  blocks: readonly MetadataSourceBlock[],
  owners: readonly OwnedComment<MetadataCommentOwner>[],
  removals: readonly PropertyRemoval[],
  options: BlockCleanupOptions,
): BlockCleanup {
  if (!options.removeBlocks || blocks.length === 0) return { removed: [], edits: [] };
  const isRemoved = (attribute: MetadataAttributeRanges) =>
    removals.some((removal) => removal.offset <= attribute.offset && attribute.end <= removal.end);
  const emptied = (block: MetadataSourceBlock) =>
    block.attributes.length > 0 && block.attributes.every(isRemoved) && !blockHoldsComment(block, owners, removals);

  const [first, ...later] = blocks;
  const removedLater = later.filter(emptied);
  const removed: MetadataSourceBlock[] = [];
  const edits: TextEdit[] = [];
  const fixed = options.fixed ?? [];
  if (!options.firstGainsAttributes && removedLater.length === later.length && emptied(first!)) {
    removed.push(first!);
    edits.push(clearOfFixed(fullText, firstBlockRemovalEdit(fullText, first!.offset, first!.end), fixed));
  }
  for (const block of removedLater) {
    const { offset, end, newText } = buildRemovalEdit(fullText, block.offset, block.end);
    removed.push(block);
    edits.push(clearOfFixed(fullText, { offset, end, newText }, fixed));
  }
  return { removed, edits };
}

/**
 * A whole-line removal that overlaps a `fixed` edit only by a line break of
 * its line, moved to the line's other line break: deleting a line with the
 * break before it or with the break after it leaves the same text.
 */
function clearOfFixed(fullText: string, edit: TextEdit, fixed: readonly TextRange[]): TextEdit {
  const overlaps = (offset: number, end: number) => fixed.some((range) => range.offset < end && offset < range.end);
  if (edit.newText !== '' || !overlaps(edit.offset, edit.end)) return edit;
  const breakBefore = fullText[edit.offset] === '\n' || fullText.startsWith('\r\n', edit.offset);
  const breakAfter = edit.end > 0 && fullText[edit.end - 1] === '\n';
  let alternative: TextEdit | undefined;
  if (breakBefore && !breakAfter && fullText.indexOf('\n', edit.end) === edit.end + (fullText[edit.end] === '\r' ? 1 : 0)) {
    // `\n<line>` → `<line>\n`.
    const lineStart = fullText.indexOf('\n', edit.offset) + 1;
    alternative = { offset: lineStart, end: fullText.indexOf('\n', edit.end) + 1, newText: '' };
  } else if (breakAfter && !breakBefore) {
    // `<line>\n` → `\n<line>`, the break ending the line before.
    let start = edit.offset;
    if (start > 0 && fullText[start - 1] === '\n') start--;
    if (start > 0 && fullText[start - 1] === '\r') start--;
    alternative = start < edit.offset ? { offset: start, end: fullText[edit.end - 2] === '\r' ? edit.end - 2 : edit.end - 1, newText: '' } : undefined;
  }
  return alternative && !overlaps(alternative.offset, alternative.end) ? alternative : edit;
}

/**
 * Remove the first block: alone on its line, with the line break before it
 * (the released block removal); sharing its line with other code, only the
 * block and the horizontal whitespace on one side, so the code stays on its
 * line (ИНВ-4).
 */
function firstBlockRemovalEdit(fullText: string, offset: number, end: number): TextEdit {
  const alone = /^[ \t]*$/.test(fullText.slice(lineStartOffset(fullText, offset), offset)) &&
    /^[ \t]*$/.test(fullText.slice(end, lineEndOffset(fullText, end)));
  if (!alone) return cutPart(fullText, offset, end, []);
  const range = expandRangeToConsumeSurroundingNewlines(fullText, offset, end, { consumeTrailingNewline: false });
  return { ...range, newText: '' };
}
