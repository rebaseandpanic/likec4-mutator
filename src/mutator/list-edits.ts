/**
 * Minimal edits of one part of a comma-separated list (lc4m-64 US-1,
 * US-5): the predicate items of an `include` / `exclude` rule
 * (`Expressions`) and the targets of a `style` / `rank` rule, a shared or
 * global style (`FqnExpressions`).  One rule for both:
 *
 * - the changed part is the item and the one comma that separates it from
 *   its neighbour: the comma after it, or, for the last item, the comma
 *   before it;
 * - a comment belongs to the item it precedes: every comment after the
 *   first comma that follows an item, past empty positions too, belongs to
 *   the next item; a comment between an item and the comma after it
 *   belongs to that item; a comment after the last item that no comma
 *   follows belongs to no item and is kept;
 * - an authored trailing comma stays one; an authored empty position (two
 *   commas with nothing between) is kept, except at the list boundary,
 *   where removing the first or the last item takes the empty positions up
 *   to the next remaining item;
 * - no edit creates a leading, doubled or empty-position comma, or a
 *   trailing comma where none was written;
 * - a cut or an insertion point at the end of a kept `//` comment moves to
 *   the next token ({@link boundaryAfter}).
 *
 * After planning, the candidate document is re-tokenized: the kept tokens
 * and the written ones must appear in their order, or a plain internal
 * `Error` is thrown and nothing is written.  This module plans `TextEdit`s
 * only: no address, no check, no file.
 */
import type { Lexer } from 'langium';
import { getServices } from '../parser/services.js';
import type { ViewAstNode } from '../query/view-index.js';
import { applyEdits, type TextEdit } from './text-edit.js';

/** A comment of a list: its range and whether it is a line (`//`) comment. */
export interface ListComment {
  offset: number;
  end: number;
  line: boolean;
}

/** The written layout of a list, in source order, offsets in the document text. */
export interface ListLayout {
  /** The document text */
  fullText: string;
  /** The end of the last token before the list: the rule keyword or the target head (`style`, `style name`, `rank … {`) */
  headEnd: number;
  /** The end of the list: its last item, or the last comma of an authored trailing comma or empty position */
  end: number;
  /** The items (their expression ranges) */
  items: Array<{ offset: number; end: number }>;
  /** The commas of the list — separators, empty positions and an authored trailing comma — by offset */
  commas: number[];
  /** The comments from the head to the end of the list */
  comments: ListComment[];
}

/** A token of the LikeC4 lexer. */
type IToken = ReturnType<Lexer['tokenize']>['tokens'][number];

/** The tokens of `text`: visible ones and comments. */
function lex(text: string): { tokens: IToken[]; comments: ListComment[] } {
  const { tokens, hidden } = getServices().likec4.parser.Lexer.tokenize(text);
  const comments = (hidden ?? [])
    .filter((token) => token.image.startsWith('//') || token.image.startsWith('/*'))
    .map((token) => ({ offset: token.startOffset, end: token.startOffset + token.image.length, line: token.image.startsWith('//') }));
  return { tokens, comments };
}

function cstRange(node: unknown): { offset: number; end: number } {
  const cst = (node as ViewAstNode | undefined)?.$cstNode;
  if (!cst) throw new Error('internal: a list node has no CST node');
  return { offset: cst.offset, end: cst.end };
}

/**
 * The layout of the list `listNode` — a prev-linked `Expressions` or
 * `FqnExpressions` of the document `fullText` (an empty position is a link
 * without `value`, as `listValues` reads it).
 */
export function listLayout(listNode: ViewAstNode, fullText: string): ListLayout {
  const items: Array<{ offset: number; end: number }> = [];
  let start = cstRange(listNode).offset;
  for (let node: ViewAstNode | undefined = listNode; node; node = node.prev as ViewAstNode | undefined) {
    if (node.value) items.unshift(cstRange(node.value));
    start = Math.min(start, cstRange(node).offset);
  }
  if (items.length === 0) throw new Error('internal: a list without items');
  const end = cstRange(listNode).end;
  const { tokens, comments } = lex(fullText);
  const headEnd = tokens.reduce((last, token) => {
    const tokenEnd = token.startOffset + token.image.length;
    return tokenEnd <= start && tokenEnd > last ? tokenEnd : last;
  }, 0);
  const inItem = (offset: number): boolean => items.some((item) => offset >= item.offset && offset < item.end);
  const commas = tokens
    .filter((token) => token.image === ',' && token.startOffset >= start && token.startOffset < end && !inItem(token.startOffset))
    .map((token) => token.startOffset);
  return {
    fullText,
    headEnd,
    end,
    items,
    commas,
    comments: comments.filter((comment) => comment.offset >= headEnd && comment.end <= end),
  };
}

/** The comma right after item `i`, before the next item; undefined for the last item without a trailing comma. */
function commaAfter(layout: ListLayout, i: number): number | undefined {
  const limit = layout.items[i + 1]?.offset ?? layout.end;
  return layout.commas.find((comma) => comma >= layout.items[i]!.end && comma < limit);
}

/** The comma right before item `i`; undefined for the first item. */
function commaBefore(layout: ListLayout, i: number): number | undefined {
  if (i === 0) return undefined;
  const from = layout.items[i - 1]!.end;
  return layout.commas.filter((comma) => comma >= from && comma < layout.items[i]!.offset).at(-1);
}

/**
 * Where item `i` starts with its comments: the first comment after the
 * first comma that follows the previous item, past empty positions too
 * (after the head for the first item), else the item.
 */
export function ownStart(layout: ListLayout, i: number): number {
  const item = layout.items[i]!;
  const from = i === 0 ? layout.headEnd : commaAfter(layout, i - 1)! + 1;
  return layout.comments.find((comment) => comment.offset >= from && comment.end <= item.offset)?.offset ?? item.offset;
}

/** The text of the parts of `[from, to)` that the edit keeps — the given comments or commas, each with the whitespace up to the next token. */
function keptParts(text: string, offsets: ReadonlyArray<{ offset: number; end: number }>): string {
  return offsets.map((part) => text.slice(part.offset, nextToken(text, part.end))).join('');
}

/** Where item `i` ends with its comments: the last comment before the comma after it, else the item. */
export function ownEnd(layout: ListLayout, i: number): number {
  const item = layout.items[i]!;
  const after = commaAfter(layout, i);
  if (after === undefined) return item.end;
  return layout.comments.filter((comment) => comment.offset >= item.end && comment.end <= after).at(-1)?.end ?? item.end;
}

/**
 * The line-comment boundary: an offset at the end of a `//` comment of
 * `text` moves past the comment's line break and indentation to the start
 * of the next token, so that a cut never removes the line break that ends a
 * kept `//` comment and nothing is written between a `//` and its line
 * break.  Any other offset is returned as it is (block comments need no
 * shift).
 *
 * @param comments - The comments of `text`, when known
 */
export function boundaryAfter(text: string, offset: number, comments: readonly ListComment[] = lex(text).comments): number {
  if (!comments.some((comment) => comment.line && comment.end === offset)) return offset;
  let next = offset;
  while (next < text.length && /\s/.test(text[next]!)) next++;
  return next;
}

/** The offset of the first character at or after `offset` that is not whitespace. */
function nextToken(text: string, offset: number): number {
  let next = offset;
  while (next < text.length && /\s/.test(text[next]!)) next++;
  return next;
}

/**
 * The edit that removes item `i` with its own comments and one comma: the
 * first item up to the next one, with the commas between and keeping the
 * next item's own comments; the last item from the end of the previous one
 * (with the empty positions between; an authored trailing comma stays); a
 * middle item from its own start with the comma after it and the
 * whitespace up to the next token, keeping the empty positions between its
 * own comments and it.  The caller rejects the removal of the only item.
 */
export function removeListItemEdit(layout: ListLayout, i: number): TextEdit {
  const count = layout.items.length;
  if (count < 2) throw new Error('internal: the only item of a list cannot be removed');
  if (i < 0 || i >= count) throw new Error(`internal: no item ${i} in a list of ${count}`);
  const { fullText, comments } = layout;
  let edit: TextEdit;
  if (i === 0) {
    const next = layout.items[1]!.offset;
    const start = ownStart(layout, 1);
    edit = { offset: ownStart(layout, 0), end: next, newText: keptParts(fullText, comments.filter((c) => c.offset >= start && c.end <= next)) };
  } else if (i === count - 1) {
    edit = { offset: boundaryAfter(fullText, ownEnd(layout, i - 1), comments), end: ownEnd(layout, i), newText: '' };
  } else {
    const start = ownStart(layout, i);
    const item = layout.items[i]!.offset;
    const empty = layout.commas.filter((comma) => comma >= start && comma < item).map((comma) => ({ offset: comma, end: comma + 1 }));
    edit = { offset: start, end: nextToken(fullText, commaAfter(layout, i)! + 1), newText: keptParts(fullText, empty) };
  }
  return verified(layout, edit);
}

/**
 * The edit that adds the item `text`: at the end of the list (`, text`
 * after the last item and its comments, before an authored trailing comma),
 * or before item `before` (`text,` and the separator at the start of that
 * item with its comments).  The separator copies the whitespace after the
 * comma before the anchor item; it is one space for the first item or when
 * that whitespace is empty.
 */
export function addListItemEdit(layout: ListLayout, text: string, before?: number): TextEdit {
  const { fullText, comments, items } = layout;
  if (before === undefined) {
    const at = boundaryAfter(fullText, ownEnd(layout, items.length - 1), comments);
    return verified(layout, { offset: at, end: at, newText: `, ${text}` });
  }
  if (before < 0 || before >= items.length) throw new Error(`internal: no item ${before} in a list of ${items.length}`);
  const comma = commaBefore(layout, before);
  const copied = comma === undefined ? '' : fullText.slice(comma + 1, nextToken(fullText, comma + 1));
  const at = ownStart(layout, before);
  return verified(layout, { offset: at, end: at, newText: `${text},${copied === '' ? ' ' : copied}` });
}

/** Whether `text` ends inside a `//` comment, whose line break a written text must keep. */
export function endsInLineComment(text: string): boolean {
  return lex(text).comments.some((comment) => comment.line && comment.end === text.length);
}

/** The edit that replaces the expression of item `i` by `text`; no comma or comment is touched. */
export function replaceListItemEdit(layout: ListLayout, i: number, text: string): TextEdit {
  const item = layout.items[i];
  if (!item) throw new Error(`internal: no item ${i} in a list of ${layout.items.length}`);
  return verified(layout, { offset: item.offset, end: item.end, newText: text });
}

/** Whether the tokens `a` and `b` written with nothing between them lex as other tokens (`include` + `b` → `includeb`). */
function merges(a: string, b: string): boolean {
  const tokens = lex(a + b).tokens;
  return tokens.length !== 2 || tokens[0]!.image !== a || tokens[1]!.image !== b;
}

/**
 * `edit` with one space where it would join two tokens at a junction with
 * nothing between them: a compact list (`include/* own *\/a,b`,
 * `include*`) loses the comment or item that separated the rule keyword
 * from the next item, or gets a written text right after the keyword.
 */
function separated(tokens: readonly IToken[], edit: TextEdit): TextEdit {
  const left = tokens.find((token) => token.startOffset + token.image.length === edit.offset);
  const right = tokens.find((token) => token.startOffset === edit.end);
  let text = edit.newText;
  if (text === '') {
    if (left && right && merges(left.image, right.image)) text = ' ';
  } else {
    const written = lex(text).tokens;
    const first = written[0];
    const last = written.at(-1);
    if (left && first?.startOffset === 0 && merges(left.image, first.image)) text = ` ${text}`;
    if (right && last && last.startOffset + last.image.length === edit.newText.length && merges(last.image, right.image)) text = `${text} `;
  }
  return text === edit.newText ? edit : { ...edit, newText: text };
}

/**
 * `edit` of the document `fullText` with one space where its text would
 * join a neighbouring token (`include*` with `*` replaced by `a`), as the
 * list edits separate theirs.
 */
export function separatedEdit(fullText: string, edit: TextEdit): TextEdit {
  return separated(lex(fullText).tokens, edit);
}

/**
 * The re-tokenize post-condition: the candidate document holds, in order,
 * every visible token of the document outside the edited range and the
 * tokens of the written text at its place — so no kept item, comma, rule
 * body or written token was swallowed by a comment or split.
 *
 * @throws {Error} an internal error on a mismatch
 */
function verified(layout: ListLayout, planned: TextEdit): TextEdit {
  const { fullText } = layout;
  const original = lex(fullText).tokens;
  const edit = separated(original, planned);
  const written = lex(edit.newText).tokens.map((token) => token.image);
  const kept = (token: IToken): boolean => token.startOffset + token.image.length <= edit.offset || token.startOffset >= edit.end;
  const before = original.filter((token) => kept(token) && token.startOffset < edit.offset).map((token) => token.image);
  const after = original.filter((token) => kept(token) && token.startOffset >= edit.end).map((token) => token.image);
  const expected = [...before, ...written, ...after];
  const actual = lex(applyEdits(fullText, [edit])).tokens.map((token) => token.image);
  if (expected.length !== actual.length || expected.some((image, k) => image !== actual[k])) {
    throw new Error(`internal: the list edit [${edit.offset}, ${edit.end}) ${JSON.stringify(edit.newText)} does not keep the tokens of the list in order`);
  }
  return edit;
}
