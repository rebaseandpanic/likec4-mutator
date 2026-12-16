/**
 * Comment ownership (ИНВ-9) and the property removal edits (ИНВ-2, US-2).
 *
 * Every comment of a metadata block or a tag list has exactly one owner,
 * decided level by level, in this order:
 *
 * 1. **Value** — inside an array's brackets or a tag list the positions are
 *    the items or tags, in source order.  A comment followed on its line by
 *    a position, or alone on its line, belongs to the next position; a
 *    comment after a position with no position after it on its line belongs
 *    to that previous position; a comment with no position after it in the
 *    list (so also one after the last position) belongs to the array or the
 *    list.  A list also owns the comments right after it on its line.
 * 2. **Attribute** — a comment inside an attribute but outside its value is
 *    the attribute's `inner` comment; a comment after an attribute on its
 *    line, inside the block before its closing brace, with no attribute after
 *    it on that line, is the `trailing` comment of the last attribute on that
 *    line.
 * 3. **Block** — every other comment inside a metadata block (alone on its
 *    line, between two attributes of one line, before an attribute on its
 *    line) and the comments right after the block's closing brace on its line
 *    (several blocks closing on one line: the last one).
 *
 * Comments are identified by their position, never by their text.  A removed
 * property keeps the comments it owns at the attribute level (or, for a tag
 * list, the list's comments) and loses the comments inside its value; block
 * comments are never part of a removal (ИНВ-2).  {@link propertyRemovalEdits}
 * places the kept comments by the three cases of US-2.  Explicit removals of
 * whole constructs keep their own rule (`ownedRemovalEdits`).
 */
import { commentRanges, multiLineTokenRanges } from '../parser/grammar.js';
import { lineEndOffset, lineIndentOf, lineStartOffset } from './cst-helpers.js';
import { lineEndingOf, type LineEnding, type SourceCopy, type TextEdit } from './text-edit.js';
import type { TextRange } from './write-checks.js';

/** Source ranges of one metadata attribute (`key ':'? value ';'?`). */
export interface MetadataAttributeRanges {
  /** Start of the attribute's CST (its key). */
  readonly offset: number;
  /** End of the attribute's CST, past its `;` when written. */
  readonly end: number;
  /** The written value: the string, the array with its brackets, or the Boolean; absent when the parser recovered none. */
  readonly value?: TextRange;
  /** The positions of an array value in source order; absent for a scalar or Boolean value. */
  readonly items?: readonly TextRange[];
}

/** Source ranges of one `metadata { … }` block. */
export interface MetadataBlockRanges {
  /** Start of the block's CST (the `metadata` keyword). */
  readonly offset: number;
  /** Offset of the block's `{`. */
  readonly open: number;
  /** Offset of the block's `}`. */
  readonly close: number;
  /** The block's attributes in source order. */
  readonly attributes: readonly MetadataAttributeRanges[];
}

/**
 * The owner of a comment of a metadata block (ИНВ-9): a position of an array
 * value (`item` is its index) or the array itself, an attribute (its
 * `trailing` or `inner` comment), or the block.
 */
export type MetadataCommentOwner =
  | {
    readonly level: 'value';
    readonly block: MetadataBlockRanges;
    readonly attribute: MetadataAttributeRanges;
    readonly item: number | 'array';
  }
  | {
    readonly level: 'attribute';
    readonly role: 'trailing' | 'inner';
    readonly block: MetadataBlockRanges;
    readonly attribute: MetadataAttributeRanges;
  }
  | { readonly level: 'block'; readonly block: MetadataBlockRanges };

/** A comment's range with its owner. */
export interface OwnedComment<Owner> {
  readonly offset: number;
  readonly end: number;
  readonly owner: Owner;
}

/** One group of a tag list as the AST holds it: the last group, linked to earlier ones through `prev`. */
export interface TagListNode {
  readonly $cstNode?: { readonly offset: number; readonly end: number };
  readonly prev?: TagListNode;
  readonly values?: ReadonlyArray<{ readonly $cstNode?: { readonly offset: number; readonly end: number } }>;
}

/** The comments of a tag list with their owners (ИНВ-9, level 1). */
export interface TagListComments {
  /** The list's CST: every group, the commas and the optional `;`. */
  readonly range: TextRange;
  /** The tag positions of every group, in source order. */
  readonly positions: readonly TextRange[];
  /** Comments inside the list and right after it on its line: a position's index, or `'list'`. */
  readonly comments: readonly OwnedComment<number | 'list'>[];
}

/** A property to remove, see {@link propertyRemovalEdits}. */
export interface PropertyRemoval {
  /** Start of the property's source range (attribute CST, tag list CST, duplicate occurrence). */
  readonly offset: number;
  /** End of the property's source range. */
  readonly end: number;
  /**
   * The comments the property owns that stay (ИНВ-2): an attribute's
   * `trailing` and `inner` comments, a tag list's list comments.  Comments
   * inside the range that are not listed go with the property.
   */
  readonly kept: readonly TextRange[];
  /** Offsets of the `{` and `}` of the body or block that encloses the property. */
  readonly enclosing: { readonly open: number; readonly close: number };
}

/**
 * The owner of every comment inside the metadata blocks of one body, or
 * right after a block's closing brace on its line (ИНВ-9), in source order.
 */
export function metadataCommentOwners(
  fullText: string, blocks: readonly MetadataBlockRanges[],
): OwnedComment<MetadataCommentOwner>[] {
  if (blocks.length === 0) return [];
  const comments = commentRanges(fullText);
  const owned: OwnedComment<MetadataCommentOwner>[] = [];
  for (const block of blocks) {
    for (const comment of comments) {
      if (comment.offset > block.offset && comment.end <= block.close) {
        owned.push({ ...comment, owner: ownerInsideBlock(fullText, comments, block, comment) });
      }
    }
    for (const comment of commentsRightAfter(fullText, comments, block.close + 1)) {
      owned.push({ ...comment, owner: { level: 'block', block } });
    }
  }
  return owned.sort((a, b) => a.offset - b.offset);
}

/**
 * The owner of every comment of a tag list (ИНВ-9, level 1): the comments
 * inside its CST, and the comments right after it on its line, which are the
 * list's (its trailing comment for US-2).
 *
 * @throws {Error} (internal) when the list has no CST: writes and reads parse
 *   their files, so a list always has one.
 */
export function tagListCommentOwners(fullText: string, tags: TagListNode): TagListComments {
  const cst = tags.$cstNode;
  if (!cst) throw new Error('Internal error: a tag list without its source range');
  const positions: TextRange[] = [];
  for (let group: TagListNode | undefined = tags; group; group = group.prev) {
    for (const value of group.values ?? []) {
      if (value.$cstNode) positions.push({ offset: value.$cstNode.offset, end: value.$cstNode.end });
    }
  }
  positions.sort((a, b) => a.offset - b.offset);
  const all = commentRanges(fullText);
  const comments: OwnedComment<number | 'list'>[] = [];
  for (const comment of all) {
    if (comment.offset >= cst.offset && comment.end <= cst.end) {
      const owner = positionOwner(fullText, all, positions, comment);
      comments.push({ ...comment, owner: owner === 'container' ? 'list' : owner });
    }
  }
  for (const comment of commentsRightAfter(fullText, all, cst.end)) comments.push({ ...comment, owner: 'list' });
  return { range: { offset: cst.offset, end: cst.end }, positions, comments };
}

/** The comments an attribute keeps when it is removed (ИНВ-2): its `trailing` and `inner` comments, in source order. */
export function attributeKeptComments(
  owners: readonly OwnedComment<MetadataCommentOwner>[], attribute: MetadataAttributeRanges,
): TextRange[] {
  return owners
    .filter(({ owner }) => owner.level === 'attribute' && owner.attribute === attribute)
    .map(({ offset, end }) => ({ offset, end }));
}

/** The comments a tag list keeps when it is removed (ИНВ-2): the list's own comments, in source order. */
export function tagListKeptComments(list: TagListComments): TextRange[] {
  return list.comments.filter(({ owner }) => owner === 'list').map(({ offset, end }) => ({ offset, end }));
}

/**
 * Whether `block` keeps a comment after `removals` (the ИНВ-3 predicate): a
 * block comment, a comment of an attribute that stays, or a comment a
 * removal keeps (kept comments are placed inside the enclosing block).
 */
export function blockHoldsComment(
  block: MetadataBlockRanges,
  owners: readonly OwnedComment<MetadataCommentOwner>[],
  removals: readonly PropertyRemoval[],
): boolean {
  return owners.some(({ offset, end, owner }) => {
    if (owner.block !== block) return false;
    if (owner.level === 'block') return true;
    const removal = removals.find((r) => r.offset <= owner.attribute.offset && owner.attribute.end <= r.end);
    return !removal || removal.kept.some((kept) => kept.offset === offset && kept.end === end);
  });
}

/**
 * The edits that remove `removals` (properties of one file) and place the
 * comments each of them keeps (ИНВ-2, US-2).  Each property is deleted with
 * the comments inside it that it does not keep.  Its kept comments keep their
 * bytes and source order, each one a separate comment, and always end up on
 * their own line inside the enclosing body:
 *
 * 1. **Nothing else left on the line** — they form a standalone line at the
 *    removed construct's original indentation.
 * 2. **The enclosing closing brace follows on the line** (a one-line body, or
 *    the brace closing the last line of several) — they move to their own
 *    line just before that brace, at the indentation of the body's entries,
 *    and the brace starts its own line at the indentation of the body's
 *    opening line.
 * 3. **Other text left** (a brace on a later line included) — they move to
 *    their own line right after that line, at that line's indentation.
 *
 * Text after a `//` comment always starts on a new line; a multi-line `/* *\/`
 * keeps its line breaks.  New line breaks use the file's line ending.  A
 * property without kept comments is removed as `buildRemovalEdit` removes it:
 * its whole lines when it is alone on them, else with the whitespace on one
 * side, one space being left when two neighbours would join.  Properties on
 * one line separated by whitespace only are removed as one span.  The edits do
 * not overlap, and no whitespace that touches a `fixed` range (the edits of
 * other fields of the same write) is taken.
 */
export function propertyRemovalEdits(
  fullText: string, removals: readonly PropertyRemoval[], fixed: readonly TextRange[] = [],
): TextEdit[] {
  const eol = lineEndingOf(fullText);
  const groups = lineGroups(fullText, removalSpans(fullText, removals));
  const opaque = groups.some((group) => group.some((span) => span.kept.length > 0))
    ? [...multiLineTokenRanges(fullText), ...commentRanges(fullText), ...fixed]
    : [];
  return groups.flatMap((group) => groupEdits(fullText, group, fixed, opaque, eol));
}

// ---------------------------------------------------------------------------
// Ownership

/** The owner of a comment inside `block` (levels 1–3 of ИНВ-9). */
function ownerInsideBlock(
  text: string, comments: readonly TextRange[], block: MetadataBlockRanges, comment: TextRange,
): MetadataCommentOwner {
  let before: MetadataAttributeRanges | undefined;
  let after: MetadataAttributeRanges | undefined;
  for (const attribute of block.attributes) {
    if (comment.offset >= attribute.offset && comment.end <= attribute.end) {
      const value = attribute.value;
      if (value && comment.offset >= value.offset && comment.end <= value.end) {
        const item = positionOwner(text, comments, attribute.items ?? [], comment);
        return { level: 'value', block, attribute, item: item === 'container' ? 'array' : item };
      }
      return { level: 'attribute', role: 'inner', block, attribute };
    }
    if (attribute.end <= comment.offset && (!before || attribute.end > before.end)) before = attribute;
    if (attribute.offset >= comment.end && (!after || attribute.offset < after.offset)) after = attribute;
  }
  if (before && onOneLine(text, before.end, comment.offset) && !(after && onOneLine(text, comment.end, after.offset))) {
    return { level: 'attribute', role: 'trailing', block, attribute: before };
  }
  return { level: 'block', block };
}

/** The position owning a comment inside a list of `positions` (level 1 of ИНВ-9), or the list itself. */
function positionOwner(
  text: string, comments: readonly TextRange[], positions: readonly TextRange[], comment: TextRange,
): number | 'container' {
  // A comment inside a position (`# /* note */ name`) goes with it.
  const inside = positions.findIndex((position) => position.offset <= comment.offset && comment.end <= position.end);
  if (inside !== -1) return inside;
  const next = positions.findIndex((position) => position.offset >= comment.end);
  if (next === -1) return 'container';
  if (onOneLine(text, comment.end, positions[next]!.offset)) return next;
  if (aloneOnLine(text, comments, comment)) return next;
  let previous = -1;
  positions.forEach((position, index) => { if (position.end <= comment.offset) previous = index; });
  if (previous !== -1 && onOneLine(text, positions[previous]!.end, comment.offset)) return previous;
  // After the opening bracket or a comma, before a later line's position: it leads that position.
  return next;
}

/** The comments that follow `from` on its line with only horizontal whitespace and comments before them. */
function commentsRightAfter(text: string, comments: readonly TextRange[], from: number): TextRange[] {
  const found: TextRange[] = [];
  let at = from;
  for (const comment of comments) {
    if (comment.offset < at) continue;
    if (!/^[ \t]*$/.test(text.slice(at, comment.offset)) || !onOneLine(text, from, comment.offset)) break;
    found.push(comment);
    at = comment.end;
  }
  return found;
}

/** True when only whitespace and other comments share the comment's lines. */
function aloneOnLine(text: string, comments: readonly TextRange[], comment: TextRange): boolean {
  return onlyComments(text, comments, lineStartOffset(text, comment.offset), comment.offset) &&
    onlyComments(text, comments, comment.end, lineEndOffset(text, comment.end));
}

function onlyComments(text: string, comments: readonly TextRange[], from: number, to: number): boolean {
  let at = from;
  for (const comment of comments) {
    if (comment.end <= from) continue;
    if (comment.offset >= to) break;
    if (!/^\s*$/.test(text.slice(at, comment.offset))) return false;
    at = comment.end;
  }
  return /^\s*$/.test(text.slice(at, to));
}

function onOneLine(text: string, from: number, to: number): boolean {
  return !text.slice(from, to).includes('\n');
}

// ---------------------------------------------------------------------------
// Removal

/** A removed range: properties joined when only horizontal whitespace separates them, up to their last kept comment. */
interface RemovalSpan {
  offset: number;
  end: number;
  kept: TextRange[];
  enclosing: PropertyRemoval['enclosing'];
}

function removalSpans(text: string, removals: readonly PropertyRemoval[]): RemovalSpan[] {
  const sorted = removals
    .map((removal): RemovalSpan => ({
      offset: removal.offset,
      end: Math.max(removal.end, ...removal.kept.map((kept) => kept.end)),
      kept: [...removal.kept],
      enclosing: removal.enclosing,
    }))
    .sort((a, b) => a.offset - b.offset || b.end - a.end);
  const spans: RemovalSpan[] = [];
  for (const span of sorted) {
    const last = spans.at(-1);
    if (last && sameBody(last, span) && (span.offset < last.end || /^[ \t]*$/.test(text.slice(last.end, span.offset)))) {
      last.end = Math.max(last.end, span.end);
      last.kept.push(...span.kept);
      continue;
    }
    spans.push(span);
  }
  for (const span of spans) {
    span.kept = span.kept
      .sort((a, b) => a.offset - b.offset)
      .filter((kept, index, all) => index === 0 || kept.offset !== all[index - 1]!.offset);
  }
  return spans;
}

/** Whether two spans remove properties of the same body: their kept comments stay in it. */
function sameBody(a: RemovalSpan, b: RemovalSpan): boolean {
  return a.enclosing.open === b.enclosing.open && a.enclosing.close === b.enclosing.close;
}

/** Spans of one body sharing a line, in source order; spans of different bodies never share a group. */
function lineGroups(text: string, spans: readonly RemovalSpan[]): RemovalSpan[][] {
  const groups: RemovalSpan[][] = [];
  for (const span of spans) {
    let group: RemovalSpan[] | undefined;
    for (let index = groups.length - 1; index >= 0 && !group; index--) {
      if (sameBody(groups[index]!.at(-1)!, span)) group = groups[index];
    }
    if (group && lineStartOffset(text, span.offset) <= lineEndOffset(text, group.at(-1)!.end)) group.push(span);
    else groups.push([span]);
  }
  return groups;
}

/**
 * The end of the line holding `offset`, past every multi-line token, block
 * comment or fixed range that holds its line break: text inserted there
 * lands outside them.
 */
export function lineEndOutside(text: string, offset: number, opaque: readonly TextRange[]): number {
  let at = lineEndOffset(text, offset);
  for (;;) {
    const inside = opaque.find((range) => range.offset < at && range.end > at);
    if (!inside) return at;
    at = lineEndOffset(text, inside.end);
  }
}

function groupEdits(
  text: string, group: readonly RemovalSpan[], fixed: readonly TextRange[], opaque: readonly TextRange[], eol: LineEnding,
): TextEdit[] {
  const kept = group.flatMap((span) => span.kept);
  if (kept.length === 0) {
    return group.map((span) => group.length === 1 ? cutConstruct(text, span.offset, span.end, fixed) : cutPart(text, span.offset, span.end, fixed));
  }
  const first = group[0]!;
  const last = group.at(-1)!;
  const lineStart = lineStartOffset(text, first.offset);
  const lineEnd = lineEndOutside(text, last.end, opaque);
  const indent = lineIndentOf(text, lineStart);
  const { open, close } = last.enclosing;
  const edits = group.slice(0, -1).map((span) => cutPart(text, span.offset, span.end, fixed));

  if (close >= last.end && close <= lineEnd) {
    // Case 2: the enclosing brace follows on the line.
    const opener = lineIndentOf(text, open);
    const braceOnly = /^[ \t]*$/.test(text.slice(last.end, close));
    const tail = braceOnly ? cutBefore(text, last.offset, close, fixed) : cutPart(text, last.offset, last.end, fixed);
    const at = braceOnly ? close : wsStartBefore(text, close, fixed);
    const blank = blankOutside(text, lineStart, at, [...edits, tail]);
    const entryIndent = blank ? indent : onOneLine(text, open, close) ? lineIndentOf(text, close) + '  ' : indent;
    const placed = joinComments(text, kept, blank ? entryIndent : eol + entryIndent, entryIndent, eol, eol + opener);
    if (braceOnly) {
      edits.push(withText(tail, placed));
    } else {
      edits.push(tail, withText({ offset: at, end: close, newText: '' }, placed));
    }
    return edits;
  }

  const tailBlank = /^[ \t]*$/.test(text.slice(last.end, lineEnd));
  const tail = tailBlank ? cutBefore(text, last.offset, lineEnd, fixed) : cutPart(text, last.offset, last.end, fixed);
  if (blankOutside(text, lineStart, lineEnd, [...edits, tail])) {
    // Case 1: nothing else left on the line.
    return [withText({ offset: lineStart, end: lineEnd, newText: '' }, joinComments(text, kept, indent, indent, eol, ''))];
  }
  // Case 3: other text left on the line.
  const placed = joinComments(text, kept, eol + indent, indent, eol, '');
  if (tailBlank) return [...edits, withText(tail, placed)];
  return [...edits, tail, withText({ offset: lineEnd, end: lineEnd, newText: '' }, placed)];
}

/** Text of the kept comments, verbatim, with their copies: `prefix`, the comments, `suffix`. */
function joinComments(
  text: string, kept: readonly TextRange[], prefix: string, indent: string, eol: LineEnding, suffix: string,
): Pick<TextEdit, 'newText' | 'copies'> {
  let newText = prefix;
  const copies: SourceCopy[] = [];
  kept.forEach((comment, index) => {
    if (index > 0) newText += text.startsWith('//', kept[index - 1]!.offset) ? eol + indent : ' ';
    copies.push({ offset: comment.offset, end: comment.end, at: newText.length });
    newText += text.slice(comment.offset, comment.end);
  });
  return { newText: newText + suffix, copies };
}

function withText(edit: TextEdit, placed: Pick<TextEdit, 'newText' | 'copies'>): TextEdit {
  const shift = edit.newText.length;
  return {
    offset: edit.offset,
    end: edit.end,
    newText: edit.newText + placed.newText,
    copies: (placed.copies ?? []).map((copy) => ({ ...copy, at: copy.at + shift })),
    preserveLineEndings: true,
  };
}

/** Delete `[offset, end)` with the whitespace before it on its line, unless that whitespace touches a fixed range. */
function cutBefore(text: string, offset: number, end: number, fixed: readonly TextRange[]): TextEdit {
  const before = wsStartBefore(text, offset, fixed);
  return { offset: before, end, newText: '' };
}

/** Start of the horizontal whitespace ending at `offset` on its line, or `offset` when it touches a fixed range. */
function wsStartBefore(text: string, offset: number, fixed: readonly TextRange[]): number {
  const lineStart = lineStartOffset(text, offset);
  let before = offset;
  while (before > lineStart && isHorizontalSpace(text[before - 1])) before--;
  return touchesFixed(fixed, before, offset) ? offset : before;
}

/**
 * Remove one construct as `buildRemovalEdit` does without keeping comments:
 * its whole lines when it is alone on them, else {@link cutPart}.
 */
function cutConstruct(text: string, offset: number, end: number, fixed: readonly TextRange[]): TextEdit {
  const lineStart = lineStartOffset(text, offset);
  const newlineAfter = text.indexOf('\n', end);
  const lineEnd = newlineAfter === -1 ? text.length : newlineAfter;
  if (!/^[ \t]*$/.test(text.slice(lineStart, offset)) || !/^[ \t]*\r?$/.test(text.slice(end, lineEnd))) {
    return cutPart(text, offset, end, fixed);
  }
  if (newlineAfter !== -1) return { offset: lineStart, end: newlineAfter + 1, newText: '' };
  // Last line without a line break: drop the line break ending the previous line.
  let start = lineStart;
  const payloadStart = lineStartOffset(text, 0);
  if (start > payloadStart) {
    start--;
    if (start > payloadStart && text[start - 1] === '\r') start--;
  }
  return { offset: start, end: text.length, newText: '' };
}

/**
 * Cut `[offset, end)` out of its line with the horizontal whitespace on one
 * side: after it when code follows on the line, else before it — but never
 * the line's indentation while code stays on the line (ИНВ-1), and never the
 * whitespace between earlier text and a comment that follows.  Whitespace touching a fixed
 * range is left; one space is written when two neighbours would join.
 */
export function cutPart(text: string, offset: number, end: number, fixed: readonly TextRange[]): TextEdit {
  const newlineAfter = text.indexOf('\n', end);
  const lineEnd = newlineAfter === -1 ? text.length : newlineAfter;
  let start = offset;
  let stop = end;
  while (isHorizontalSpace(text[stop])) stop++;
  // A comment after text keeps the space that separates it from that text; an opening bracket is not such text.
  const commentFollows = (text.startsWith('//', stop) || text.startsWith('/*', stop)) &&
    /\S/.test(text.slice(lineStartOffset(text, offset), offset)) && !/\[[ \t]*$/.test(text.slice(0, offset));
  if (stop === end || stop === lineEnd || commentFollows || touchesFixed(fixed, end, stop)) {
    stop = end;
    const before = wsStartBefore(text, offset, fixed);
    const codeFollows = /\S/.test(text.slice(end, lineEnd));
    start = codeFollows && before === lineStartOffset(text, offset) ? offset : before;
  }
  const before = start > 0 ? text[start - 1] : undefined;
  const after = stop < text.length ? text[stop] : undefined;
  const join = before !== undefined && after !== undefined && !/\s/.test(before) && !/\s/.test(after);
  return { offset: start, end: stop, newText: join ? ' ' : '' };
}

/** True when `[from, to)` holds only whitespace outside the ranges `cuts` delete. */
function blankOutside(text: string, from: number, to: number, cuts: readonly TextEdit[]): boolean {
  let at = from;
  for (const cut of [...cuts].sort((a, b) => a.offset - b.offset)) {
    if (cut.end <= at) continue;
    if (cut.offset >= to) break;
    if (!/^\s*$/.test(text.slice(at, cut.offset)) || /\S/.test(cut.newText)) return false;
    at = cut.end;
  }
  return /^\s*$/.test(text.slice(at, to));
}

function touchesFixed(fixed: readonly TextRange[], from: number, to: number): boolean {
  return from < to && fixed.some((range) => range.offset <= to && range.end >= from);
}

function isHorizontalSpace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t';
}
