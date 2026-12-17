/**
 * Shared CST/string-level helpers used by element-ops, relationship-ops, and
 * metadata-ops.  These are intentionally low-level and AST-agnostic — they
 * operate on offsets, raw text, and minimal AST shapes.
 */
import { ValueConverter } from 'langium';
import { commentRanges } from '../parser/grammar.js';
import { toSingleLine } from '../query/likec4-text.js';
import { applyEdits, lineEndingOf, orderedTextEdits, sourceCopies, sourcePayloadStart, withLineEnding, type TextEdit } from './text-edit.js';
import type { BodyInsertions } from './body-layout.js';
import { escapeString, formatLinkUrl } from './codegen.js';

/**
 * Minimal shape of a Langium CST node: composite nodes carry `content`,
 * leaf nodes carry `text` and `hidden` (true for comments and whitespace).
 */
export interface CstNodeLike {
  offset: number;
  end: number;
  text?: string;
  hidden?: boolean;
  content?: CstNodeLike[];
}

/**
 * Return the offset of the closing `}` of a braced block (`model { }`,
 * `views { }`, an element or relation body) from the block's CST node.
 *
 * The brace is the last non-hidden leaf token of the node, as produced by
 * the LikeC4 lexer and parser — so braces inside comments, string literals
 * (including markdown strings) and unquoted URIs are never mistaken for it.
 * Throws when the node does not end with a `}` token.
 */
export function findClosingBraceOffset(node: CstNodeLike): number {
  const leaf = lastNonHiddenLeaf(node);
  if (!leaf || leaf.text !== '}') {
    throw new Error('Could not find closing brace of the block');
  }
  return leaf.offset;
}

/** Offset of a block's opening `{` token: the first `{` that is not inside a comment. */
export function findOpeningBraceOffset(node: CstNodeLike): number {
  const leaf = firstNonHiddenLeafWithText(node, '{');
  if (!leaf) throw new Error('Could not find opening brace of the block');
  return leaf.offset;
}

function firstNonHiddenLeafWithText(node: CstNodeLike, text: string): CstNodeLike | null {
  if (!node.content) return !node.hidden && node.text === text ? node : null;
  for (const child of node.content) {
    const found = firstNonHiddenLeafWithText(child, text);
    if (found) return found;
  }
  return null;
}

function lastNonHiddenLeaf(node: CstNodeLike): CstNodeLike | null {
  if (!node.content) return node.hidden ? null : node;
  for (let i = node.content.length - 1; i >= 0; i--) {
    const found = lastNonHiddenLeaf(node.content[i]);
    if (found) return found;
  }
  return null;
}

/**
 * Expand a `[offset, end)` range to consume the leading line break + indent
 * preceding `offset` and (optionally) the trailing line break at `end`
 * (`\n` or `\r\n`).
 *
 * Intended for REPLACEMENTS whose new text brings its own leading and
 * trailing newlines (default: both surrounding newlines are consumed).  Do
 * not use it for pure deletions — consuming both newlines joins the previous
 * and the next line, and a `//` comment ending the previous line would then
 * swallow the next line.  Use {@link buildRemovalEdit} for deletions.
 */
export function expandRangeToConsumeSurroundingNewlines(
  fullText: string,
  offset: number,
  end: number,
  options?: { consumeTrailingNewline?: boolean },
): { offset: number; end: number } {
  const consumeTrailing = options?.consumeTrailingNewline ?? true;
  let newOffset = offset;
  let newEnd = end;
  let j = newOffset - 1;
  while (j >= 0 && (fullText[j] === ' ' || fullText[j] === '\t')) j--;
  if (j >= 0 && fullText[j] === '\n') {
    newOffset = j > 0 && fullText[j - 1] === '\r' ? j - 1 : j;
  }
  if (consumeTrailing) {
    if (fullText.startsWith('\r\n', newEnd)) newEnd += 2;
    else if (fullText[newEnd] === '\n') newEnd += 1;
  }
  return { offset: newOffset, end: newEnd };
}

/** Result of {@link buildRemovalEdit}. */
export interface RemovalEdit extends TextEdit {
  /**
   * True when the removed construct occupied its lines alone and the edit
   * deletes those whole lines (`offset` is a line start, `end` is just past
   * the terminating newline).  False when the construct shared a line with
   * other code and only the construct itself was cut out.
   */
  wholeLines: boolean;
}

/**
 * Build an edit that deletes the source range `[offset, end)` of a single
 * construct (element, relation, property, tag block) without disturbing the
 * surrounding lines.
 *
 * - When the construct is alone on its lines (only indentation before it,
 *   only whitespace and optionally a `//` comment after it on its last line),
 *   those whole lines are deleted, including the terminating newline.  The
 *   newline ending the PREVIOUS line is never consumed, so a `//` comment at
 *   the end of the previous line cannot swallow the next line.  A trailing
 *   `//` comment on the construct's own last line is deleted with it, unless
 *   `keepLineComments` is set.
 * - Otherwise only the construct is cut out, together with the horizontal
 *   whitespace on one side of it; newlines are left untouched.  When code
 *   remains on both sides, a single space separates it.
 */
export function buildRemovalEdit(
  fullText: string, offset: number, end: number, options?: { keepLineComments?: boolean },
): RemovalEdit {
  const payloadStart = sourcePayloadStart(fullText);
  const lineStart = Math.max(payloadStart, fullText.lastIndexOf('\n', offset - 1) + 1);
  const newlineAfter = fullText.indexOf('\n', end);
  const lineEnd = newlineAfter === -1 ? fullText.length : newlineAfter;
  const leading = fullText.substring(lineStart, offset);
  const trailing = fullText.substring(end, lineEnd);

  if (options?.keepLineComments && /^[ \t]*$/.test(leading) && /^[ \t]*\/\//.test(trailing)) {
    const commentStart = end + trailing.indexOf('//');
    return { offset, end: commentStart, newText: '', wholeLines: false };
  }
  const removableTrailing = options?.keepLineComments ? /^[ \t]*\r?$/.test(trailing) : /^[ \t]*(\/\/.*)?\r?$/.test(trailing);
  if (/^[ \t]*$/.test(leading) && removableTrailing) {
    if (newlineAfter !== -1) {
      return { offset: lineStart, end: newlineAfter + 1, newText: '', wholeLines: true };
    }
    // Last line of the file without a terminating newline: drop the newline
    // that ends the previous line instead (nothing follows, so nothing can
    // be joined to it).
    let start = lineStart;
    if (start > payloadStart) {
      start--;
      if (start > payloadStart && fullText[start - 1] === '\r') start--;
    }
    return { offset: start, end: fullText.length, newText: '', wholeLines: true };
  }

  const isHorizontalWs = (ch: string | undefined) => ch === ' ' || ch === '\t';
  let start = offset;
  let stop = end;
  while (isHorizontalWs(fullText[stop])) stop++;
  if (stop === end || stop === lineEnd) {
    // Nothing (or only whitespace up to the newline) follows: take the
    // whitespace before the construct instead.
    stop = end;
    while (start > lineStart && isHorizontalWs(fullText[start - 1])) start--;
  }
  const before = start > 0 ? fullText[start - 1] : undefined;
  const after = stop < fullText.length ? fullText[stop] : undefined;
  const needsSeparator =
    before !== undefined && after !== undefined && !/\s/.test(before) && !/\s/.test(after);
  return { offset: start, end: stop, newText: needsSeparator ? ' ' : '', wholeLines: false };
}

/** Delete a wrapper while retaining its comments and the original source after it. */
export function removeBlockKeepingComments(fullText: string, offset: number, end: number): TextEdit {
  const original = fullText.slice(offset, end);
  const comments = commentRanges(original).map(range => original.slice(range.offset, range.end));
  if (comments.length === 0) return buildRemovalEdit(fullText, offset, end, { keepLineComments: true });

  const eol = lineEndingOf(fullText);
  const needsNewline = comments.at(-1)!.startsWith('//') && !/^[\t ]*(?:\r?\n|$)/.test(fullText.slice(end));
  return { offset, end, newText: comments.join(eol) + (needsNewline ? eol : ''), preserveLineEndings: true };
}

/**
 * The edits that delete the constructs at `ranges` of `fullText` together,
 * one {@link buildRemovalEdit} per span: ranges inside another are dropped,
 * and ranges separated only by horizontal whitespace (constructs on one
 * line) are joined into one span first, so that two neighbours never claim
 * the same separator.  The edits are sorted and do not overlap.
 */
export function removalEditsForRanges(
  fullText: string, ranges: ReadonlyArray<{ offset: number; end: number; keepLineComments?: boolean }>, options?: { keepLineComments?: boolean },
): TextEdit[] {
  const sorted = [...ranges].sort((a, b) => a.offset - b.offset || b.end - a.end);
  const spans: Array<{ offset: number; end: number; keepLineComments?: boolean }> = [];
  for (const range of sorted) {
    const last = spans[spans.length - 1];
    if (last && range.end <= last.end) continue; // inside the previous span
    if (last && range.offset >= last.end && /^[ \t]*$/.test(fullText.substring(last.end, range.offset))) {
      last.end = range.end;
      last.keepLineComments = range.keepLineComments;
      continue;
    }
    if (last && range.offset < last.end) {
      last.end = Math.max(last.end, range.end);
      last.keepLineComments = range.keepLineComments;
      continue;
    }
    spans.push({ offset: range.offset, end: range.end, keepLineComments: range.keepLineComments });
  }
  return spans.map((span) => {
    const { offset, end, newText } = buildRemovalEdit(fullText, span.offset, span.end, {
      keepLineComments: span.keepLineComments ?? options?.keepLineComments,
    });
    return { offset, end, newText };
  });
}

/** Remove properties while keeping standalone, trailing and inter-token comments. */
export function removePropertiesKeepingComments(source: string, properties: readonly CstNodeLike[]): TextEdit[] {
  const plain: CstNodeLike[] = [];
  const edits: TextEdit[] = [];
  for (const property of properties) {
    const { offset, end } = property;
    const comments = commentRanges(source.slice(offset, end));
    if (comments.length === 0) {
      plain.push(property);
      continue;
    }
    const removed = collectLeaves(property).filter(leaf => leaf.text.trim() !== '' &&
      !comments.some(comment => offset + comment.offset <= leaf.offset && leaf.end <= offset + comment.end));
    const copies = sourceCopies(source, offset, end, removed.map(leaf => ({ ...leaf, newText: '' })));
    edits.push({
      offset, end, copies, preserveLineEndings: true, preserveStandaloneLineComments: true,
      newText: copies.map(copy => source.slice(copy.offset, copy.end)).join(''),
    });
  }
  return [...removalEditsForRanges(source, plain, { keepLineComments: true }), ...edits];
}

/**
 * The removals of one write in one body, with their boundaries agreed:
 * property removals that overlap only in whitespace (each took the
 * whitespace or the line break between them) or that touch become one
 * removal, and a merged removal that leaves its line holding only
 * whitespace takes that whole line with its line break, as a removal of
 * one construct alone on its lines does.  So `#a metadata { k 'x' }`, or
 * `#a` and `metadata { k 'x' }` on lines of their own, both removed, leave
 * no line behind.  A merged removal after other text of its line takes the
 * horizontal whitespace before it when nothing but whitespace follows it on
 * the line, or nothing separates it from the next token, as the removal of
 * one construct does ({@link buildRemovalEdit}): `x = service { #a
 * metadata { k 'x' }` leaves `x = service {`.  Other edits pass unchanged.
 */
export function mergeAdjacentRemovals(source: string, edits: readonly TextEdit[]): TextEdit[] {
  const result: TextEdit[] = [];
  const merged = new Set<TextEdit>();
  const removal = (edit: TextEdit) => !edit.copies && /^[ \t]*$/.test(edit.newText);
  for (const edit of orderedTextEdits(edits)) {
    const previous = result.at(-1);
    if (previous && previous.offset < edit.offset && edit.offset <= previous.end && previous.end < edit.end &&
      removal(previous) && removal(edit) && /^\s*$/.test(source.slice(edit.offset, previous.end))) {
      const joined: TextEdit = {
        offset: previous.offset,
        end: edit.end,
        newText: previous.newText || edit.newText,
        preserveStandaloneLineComments: previous.preserveStandaloneLineComments || edit.preserveStandaloneLineComments,
      };
      merged.delete(previous);
      merged.add(joined);
      result[result.length - 1] = joined;
    } else {
      result.push(edit);
    }
  }
  for (const edit of merged) {
    wholeLineWhenBlank(source, edit, result);
    spaceBeforeWhenLast(source, edit, result);
  }
  return result;
}

/**
 * Replace `edit` in `all` by an edit that also takes the horizontal
 * whitespace before it, when other text stays before it on its line and
 * only whitespace up to the line's end, or no whitespace, follows it (the
 * side {@link buildRemovalEdit} takes).  Whitespace touched by another edit
 * of `all` stays, as with one removal; a space separates two tokens the
 * removal would join.
 */
function spaceBeforeWhenLast(source: string, edit: TextEdit, all: TextEdit[]): void {
  const index = all.indexOf(edit);
  if (index === -1 || edit.newText !== '') return;
  const lineStart = lineStartOffset(source, edit.offset);
  if (/^[ \t]*$/.test(source.slice(lineStart, edit.offset))) return;
  const newline = source.indexOf('\n', edit.end);
  const lineEnd = newline === -1 ? source.length : source[newline - 1] === '\r' ? newline - 1 : newline;
  let stop = edit.end;
  while (source[stop] === ' ' || source[stop] === '\t') stop++;
  if (stop !== edit.end && stop !== lineEnd) return;
  let start = edit.offset;
  while (start > lineStart && (source[start - 1] === ' ' || source[start - 1] === '\t')) start--;
  if (start === edit.offset) return;
  if (all.some((other) => other !== edit && other.offset <= edit.offset && start <= other.end)) return;
  const joins = stop === edit.end && edit.end < lineEnd && !/\s/.test(source[edit.end]!);
  all[index] = { ...edit, offset: start, newText: joins ? ' ' : '' };
}

/**
 * Replace `edit` in `all` by its whole lines with the line break after them
 * when only whitespace stays on its line.  When a comment the removal keeps
 * is written on a new line after that line (US-2, other text was to stay),
 * the line's text goes up to that insertion and the insertion starts the
 * line itself instead of a new one.  A removal of the same write that
 * starts at the line's line break (the next construct, removed with the
 * line break before it) leaves that insertion the line's last text, so it
 * does not keep the line.
 */
function wholeLineWhenBlank(source: string, edit: TextEdit, all: TextEdit[]): void {
  if (edit.newText !== '') return;
  const lineStart = lineStartOffset(source, edit.offset);
  const newline = source.indexOf('\n', edit.end);
  if (newline === -1 || source[edit.end - 1] === '\n') return;
  if (!/^[ \t]*$/.test(source.slice(lineStart, edit.offset)) || !/^[ \t]*\r?$/.test(source.slice(edit.end, newline))) return;
  const lineEnd = source[newline - 1] === '\r' ? newline - 1 : newline;
  const others = all.filter((other) => other !== edit && (other.offset === other.end
    ? lineStart < other.offset && other.offset <= newline
    : other.offset <= newline && lineStart < other.end));
  const index = all.indexOf(edit);
  if (others.length === 0) {
    all[index] = { ...edit, offset: lineStart, end: newline + 1 };
    return;
  }
  const rest = others.filter((other) => !(other.offset === lineEnd && other.offset < other.end &&
    !other.copies && /^[ \t]*$/.test(other.newText)));
  const kept = rest.length === 1 ? rest[0]! : undefined;
  const lineBreak = kept && kept.offset === kept.end && kept.offset === lineEnd ? /^\r?\n/.exec(kept.newText)?.[0] : undefined;
  if (!kept || lineBreak === undefined) return;
  all[index] = { ...edit, offset: lineStart, end: lineEnd };
  all[all.indexOf(kept)] = {
    ...kept,
    newText: kept.newText.slice(lineBreak.length),
    ...(kept.copies && { copies: kept.copies.map((copy) => ({ ...copy, at: copy.at - lineBreak.length })) }),
  };
}

/**
 * The edits of `original` that produce what `base`, then `later`, produce:
 * `base` are non-overlapping edits of `original`, `later` non-overlapping
 * edits of the text `base` produced.  A later edit outside the text a base
 * edit inserted is moved back by the size changes of the base edits before
 * it; one inside such inserted text is written into that edit's new text.
 * So a write that plans in steps — each step on the text of the steps
 * before — still edits a file once, with one group of edits of its original
 * text (D123, D126).  Line endings are taken as given: write the edits with
 * the file's line ending first.  Insertions at one offset keep the order
 * {@link applyEdits} gives them: in the order of `later`.
 *
 * @throws {Error} (internal) when a later edit crosses the boundary of a base
 *   edit's new text.  A planning step edits only text the steps before left
 *   whole — reference tokens they did not rewrite, or ranges inside the text
 *   they inserted — so a crossing edit is a defect of the planner, not a
 *   refused edit of the input.
 */
export function composeEdits(base: readonly TextEdit[], later: readonly TextEdit[]): TextEdit[] {
  const composed = base.map((edit) => ({ ...edit })).sort((a, b) => a.offset - b.offset);
  const added: TextEdit[] = [];
  // Descending: splicing into a base edit's text never moves a later edit still to come.  At one
  // offset the edit later in the list goes first, so that the earlier one is spliced in front of it.
  const order = later.map((edit, index) => ({ edit, index }));
  order.sort((a, b) => b.edit.offset - a.edit.offset || b.edit.end - a.edit.end || b.index - a.index);
  for (const { edit } of order) {
    let shift = 0;
    let spliced = false;
    for (const b of composed) {
      const start = b.offset + shift;
      const stop = start + b.newText.length;
      const insertion = edit.offset === edit.end;
      // An insertion touching a base edit's new text, or an edit inside it, is written into it.
      if ((insertion && edit.offset >= start && edit.offset <= stop) || (!insertion && edit.offset >= start && edit.end <= stop)) {
        if (b.copies) {
          const surviving = sourceCopies(b.newText, 0, b.newText.length, [translateSource(edit, start)]);
          b.copies = b.copies.flatMap((copy) => surviving.flatMap((next) => {
            const from = Math.max(copy.at, next.offset);
            const to = Math.min(copy.at + copy.end - copy.offset, next.end);
            return from < to ? [{ offset: copy.offset + from - copy.at, end: copy.offset + to - copy.at, at: next.at + from - next.offset }] : [];
          }));
        }
        b.newText = b.newText.slice(0, edit.offset - start) + edit.newText + b.newText.slice(edit.end - start);
        spliced = true;
        break;
      }
      if (edit.end <= start) break;
      if (edit.offset >= stop) {
        shift += b.newText.length - (b.end - b.offset);
        continue;
      }
      throw new Error(`Internal error: a planned edit [${edit.offset}, ${edit.end}) crosses an earlier edit`);
    }
    if (!spliced) added.push(translateSource(edit, shift));
  }
  // `added` was filled backwards; applyEdits keeps insertions at one offset in list order.
  return [...composed, ...added.reverse()];
}

/** Express an edit and its original source spans in the containing input's coordinates. */
function translateSource(edit: TextEdit, origin: number): TextEdit {
  return {
    ...edit,
    offset: edit.offset - origin,
    end: edit.end - origin,
    ...(edit.copies && { copies: edit.copies.map(copy => ({ ...copy, offset: copy.offset - origin, end: copy.end - origin })) }),
  };
}

/**
 * The first leaf token of `node` that is not hidden (comment or whitespace)
 * and starts at or after `from`; undefined when there is none.
 */
export function firstVisibleLeaf(node: CstNodeLike, from: number): CstNodeLike | undefined {
  if (!node.content) return !node.hidden && node.offset >= from ? node : undefined;
  for (const child of node.content) {
    const leaf = firstVisibleLeaf(child, from);
    if (leaf) return leaf;
  }
  return undefined;
}

/**
 * Single leaf CST token: contiguous range plus the matched text.
 */
export interface CstLeaf {
  offset: number;
  end: number;
  text: string;
}

/**
 * Collect every leaf CST token reachable from `node` in document order.
 * A composite node is recognised by the presence of a `content` array; any
 * other node is treated as a leaf carrying `offset`, `end`, and `text`.
 */
export function collectLeaves(node: {
  content?: unknown[];
  offset?: number;
  end?: number;
  text?: string;
}): CstLeaf[] {
  const result: CstLeaf[] = [];
  function walk(n: {
    content?: unknown[];
    offset?: number;
    end?: number;
    text?: string;
  }): void {
    if (n.content) {
      for (const child of n.content) walk(child as typeof n);
    } else {
      result.push({
        offset: n.offset as number,
        end: n.end as number,
        text: n.text as string,
      });
    }
  }
  walk(node);
  return result;
}

// ---------------------------------------------------------------------------
// AST shape used by these helpers
// ---------------------------------------------------------------------------

export interface BodyOwnerNode {
  $cstNode?: { offset: number; end: number };
  body?: {
    $cstNode?: CstNodeLike;
    props?: Array<{
      $type?: string;
      $cstNode?: { offset: number; end: number };
      key?: string;
      name?: string;
      title?: unknown;
      value?: unknown;
      props?: Array<unknown>;
    }>;
    /** Child elements (Element/Relation nodes) declared inside the body. */
    elements?: Array<{ $cstNode?: { offset: number; end: number } }>;
  };
}

/**
 * Build a TextEdit that creates a body holding `snippet` for a node without
 * one, or — when the node has a body — hand the snippet to `inserts` as a
 * property (placed before nested declarations, see {@link BodyInsertions})
 * and return null.
 *
 * The `snippetFn` receives the inner indent string (parent indent + one level)
 * and must return the text to insert (complete lines, each ending with `\n`).
 */
export function buildInsertBodySnippet(
  node: BodyOwnerNode,
  indent: string,
  snippetFn: (innerIndent: string) => string,
  inserts: BodyInsertions,
): TextEdit | null {
  const innerIndent = indent + '  ';

  if (!node.body?.$cstNode) {
    const cst = node.$cstNode;
    if (!cst) return null;
    const snippet = snippetFn(innerIndent);
    const insertion = ' {\n' + snippet + `${indent}}`;
    return { offset: cst.end, end: cst.end, newText: insertion };
  }

  inserts.addProperty(snippetFn(innerIndent));
  return null;
}

/**
 * Build the TextEdits that replace all existing `link <url> [label]`
 * properties with a new set of links.  When `links` is an empty array all
 * existing links are removed.  When there are no existing links and `links`
 * is non-empty the new links are handed to `inserts` (placed before any
 * child elements), or a body block holding them is created when absent.
 *
 * Each existing link is edited individually: the first one is replaced by
 * the new links and every other one is deleted.  Anything declared between
 * two links (other properties, comments) is left untouched.
 *
 * Used by both element-ops and relationship-ops (the LinkProperty AST shape is
 * the same for both element and relation bodies).
 */
export function planBodyLinkReplacement(
  node: BodyOwnerNode,
  fullText: string,
  indent: string,
  links: Array<{ url: string; label?: string }>,
  inserts: BodyInsertions,
  preserveLinkLineEnding = false,
): (neighbors: readonly TextEdit[]) => TextEdit[] {
  const { existing, written } = planLinkReplacement(node.body?.props ?? [], links);
  if (existing.length === 0) {
    if (written.length === 0) return neighbors => [...neighbors];
    const insert = buildInsertBodySnippet(
      node,
      indent,
      (ii) => written.map(({ text }) => ii + text + '\n').join(''),
      inserts,
    );
    return neighbors => insert ? [...neighbors, insert] : [...neighbors];
  }
  return neighbors => editLinkSpans(fullText, existing, neighbors, inserts.contentStart, written, inserts.innerIndent, preserveLinkLineEnding);
}

interface LinkProperty {
  $type?: string;
  $cstNode?: CstNodeLike;
  title?: unknown;
  value?: unknown;
}

interface LinkOccurrence {
  offset: number;
  end: number;
  url: string;
  label: string;
  colon: boolean;
  terminator: boolean;
}

interface WrittenLink {
  text: string;
  endsWithUrl: boolean;
}

/** Match authored links before formatting the replacement in the caller's order. */
export function planLinkReplacement(props: readonly LinkProperty[], links: readonly { url: string; label?: string }[]) {
  const existing: LinkOccurrence[] = [];
  for (const { $type, $cstNode, value, title } of props) {
    if ($type !== 'LinkProperty' || !$cstNode || typeof value !== 'string') continue;
    const tokens = collectLeaves($cstNode);
    existing.push({
      offset: $cstNode.offset,
      end: $cstNode.end,
      url: value,
      label: typeof title === 'string' ? toSingleLine(title) : '',
      colon: tokens.some(token => token.text === ':'),
      terminator: tokens.some(token => token.text === ';'),
    });
  }
  existing.sort((a, b) => a.offset - b.offset);
  const input = links.map(({ url, label }) => {
    const literal = label ? "'" + escapeString(label) + "'" : '';
    return { url: formatLinkUrl(url), literal, label: literal ? toSingleLine(ValueConverter.convertString(literal)) : '' };
  });
  const remaining = new Set(existing);
  const matches = input.map(({ url, label }) => {
    const exact = [...remaining].find(link => link.url === url && link.label === label);
    if (exact) remaining.delete(exact);
    return exact;
  });
  const unmatched = new Map<string, number[]>();
  for (const [index, link] of input.entries()) {
    if (matches[index]) continue;
    const group = unmatched.get(link.url) ?? [];
    group.push(index);
    unmatched.set(link.url, group);
  }
  for (const [url, indices] of unmatched) {
    if (indices.length !== 1) continue;
    const candidates = [...remaining].filter(link => link.url === url);
    if (candidates.length === 1) matches[indices[0]!] = candidates[0];
  }
  const written = input.map(({ url, literal }, index): WrittenLink => {
    const match = matches[index];
    const separator = match?.colon ? 'link: ' : 'link ';
    const label = literal ? ' ' + literal : '';
    const terminator = match?.terminator ? (literal ? ';' : ' ;') : '';
    return { text: separator + url + label + terminator, endsWithUrl: label === '' && terminator === '' };
  });
  return { existing, written };
}

/** Remove contiguous links together so they cannot both consume a shared separator. */
export function editLinkSpans(
  fullText: string,
  existing: readonly Pick<LinkOccurrence, 'offset' | 'end'>[],
  neighbors: readonly TextEdit[],
  contentStart: number,
  replacement: readonly WrittenLink[] = [],
  innerIndent = '',
  preserveLinkLineEnding = false,
): TextEdit[] {
  const spans: Array<{ offset: number; end: number }> = [];
  for (const link of existing) {
    const previous = spans.at(-1);
    if (previous && /^[ \t]*$/.test(fullText.slice(previous.end, link.offset))) previous.end = link.end;
    else spans.push({ offset: link.offset, end: link.end });
  }
  const edits = [...neighbors];
  for (const [index, { offset, end }] of spans.entries()) {
    const written = index === 0 ? replacement : [];
    const lineStart = Math.max(sourcePayloadStart(fullText), fullText.lastIndexOf('\n', offset - 1) + 1);
    const indentation = /^[ \t]*/.exec(fullText.slice(lineStart, offset))![0];
    const nextLine = fullText.indexOf('\n', end);
    const eol = preserveLinkLineEnding && nextLine !== -1
      ? fullText[nextLine - 1] === '\r' ? '\r\n' : '\n'
      : lineEndingOf(fullText);
    const commentLead = /^[ \t]*(?=\/\/)/.exec(fullText.slice(end));
    if (commentLead) {
      const comment = end + commentLead[0].length;
      const trimmedPrefix = fullText.slice(lineStart, offset).replace(/[ \t]+$/, '');
      const before = lineStart + trimmedPrefix.length;
      // Leave the original comment and its line terminator in the source.
      // Retain source copies when folding a neighboring body edit. An inline
      // edit to the declaration header stays outside the body replacement.
      const prior = edits.filter(edit =>
        edit.offset >= contentStart && edit.offset < offset && edit.end > lineStart && edit.end <= offset,
      );
      const ownLine = trimmedPrefix === '';
      if (prior.length > 0 && !ownLine) {
        let start = Math.min(before, ...prior.map(edit => edit.offset));
        if (/^[ \t]*$/.test(fullText.slice(lineStart, start))) start = Math.max(contentStart, Math.min(lineStart, start));
        const local = withLineEnding(prior, eol);
        const prefix = applyEdits(fullText.slice(start, offset), local.map(edit => ({
          ...edit, offset: edit.offset - start, end: edit.end - start,
        }))).replace(/[ \t]+$/, '');
        const linePrefix = fullText.slice(lineStart, Math.max(start, lineStart)) + prefix;
        const hasCode = /\S/.test(linePrefix.slice(linePrefix.lastIndexOf('\n') + 1));
        const copies = sourceCopies(fullText, start, offset, local)
          .flatMap(copy => {
            const length = Math.min(copy.end - copy.offset, prefix.length - copy.at);
            return length > 0 ? [{ ...copy, end: copy.offset + length }] : [];
          });
        for (const edit of prior) edits.splice(edits.indexOf(edit), 1);
        edits.push({
          offset: start, end: comment, copies, preserveLineEndings: true, preserveStandaloneLineComments: true,
          newText: prefix + (hasCode ? eol : '') + written.map(({ text }) => (hasCode ? innerIndent : indentation) + text + eol).join('') + indentation,
        });
      } else {
        const lines = written.map(({ text }) => (ownLine ? indentation : innerIndent) + text + eol).join('');
        edits.push({
          offset: before, end: comment, newText: (ownLine ? '' : eol) + lines + indentation,
          preserveLineEndings: preserveLinkLineEnding, preserveStandaloneLineComments: true,
        });
      }
      continue;
    }
    const removal = buildRemovalEdit(fullText, offset, end);
    if (written.length === 0) {
      // Other property removals on this line may already own the spacing.
      let start = removal.offset;
      let stop = removal.end;
      for (const edit of edits) {
        if (edit.offset < offset && edit.end <= offset) start = Math.max(start, edit.end);
        if (edit.offset >= end && edit.end > end) stop = Math.min(stop, edit.offset);
      }
      edits.push({ ...removal, offset: start, end: stop, preserveStandaloneLineComments: true });
    }
    else if (removal.wholeLines) {
      edits.push({
        ...removal, newText: written.map(({ text }) => indentation + text + eol).join(''),
        preserveLineEndings: preserveLinkLineEnding, preserveStandaloneLineComments: true,
      });
    } else {
      // The URI lexer would absorb a neighboring token after a bare URL.
      const separator = written.at(-1)?.endsWithUrl && /\S/.test(fullText.charAt(end)) ? ' ' : '';
      edits.push({
        offset, end, newText: written.map(({ text }) => text).join(' ') + separator, preserveStandaloneLineComments: true,
      });
    }
  }
  return edits;
}

/** Offset of the start of the line holding `offset` (after an optional UTF-8 signature). */
export function lineStartOffset(fullText: string, offset: number): number {
  return Math.max(sourcePayloadStart(fullText), fullText.lastIndexOf('\n', offset - 1) + 1);
}

/** Offset of the line break ending the line holding `offset` (`\r` of a `\r\n`), or the text's end. */
export function lineEndOffset(fullText: string, offset: number): number {
  const newline = fullText.indexOf('\n', offset);
  if (newline === -1) return fullText.length;
  return newline > offset && fullText[newline - 1] === '\r' ? newline - 1 : newline;
}

/** The leading whitespace of the line holding `offset`, whatever follows it on that line. */
export function lineIndentOf(fullText: string, offset: number): string {
  const start = lineStartOffset(fullText, offset);
  return /^[ \t]*/.exec(fullText.slice(start, lineEndOffset(fullText, start)))![0];
}

/**
 * The leading whitespace of the line holding `offset` when only whitespace
 * precedes `offset` on that line, else undefined.
 */
export function ownLineIndent(fullText: string, offset: number): string | undefined {
  const lineStart = Math.max(sourcePayloadStart(fullText), fullText.lastIndexOf('\n', offset - 1) + 1);
  const leading = fullText.substring(lineStart, offset);
  return /^[ \t]*$/.test(leading) ? leading : undefined;
}

/** Where new entries of a `key value` block (`metadata { }`, `style { }`) go, see {@link blockEntryLayout}. */
export interface BlockEntryLayout {
  /** Indentation of an entry written on a line of its own. */
  indent: string;
  /**
   * Edit that adds `entries` (complete `key value` texts) at the end of the
   * block.  `lineComments[i]` marks an entry that ends with a `//` comment:
   * in a one-line block what follows it, the next entry or the closing
   * brace, starts on a new line.
   */
  append(entries: string[], lineComments?: readonly boolean[]): TextEdit;
}

/**
 * How new entries are added to a `key value` block such as `metadata { }`
 * or `style { }`.  A block laid out over several lines (its `{` and `}` on
 * different lines) gets them on lines of their own (lc4m-15.79 US-8): just
 * above the closing `}` when it starts its line, else after what the `}`
 * line holds before it (an entry with its trailing comment stays with it,
 * ИНВ-9), the `}` following the last new entry.  They take the indentation
 * of the last entry kept on a line of its own, else the `}` line's
 * indentation plus one level.  A one-line block gets them after the last
 * entry kept on its line, or after its opening `{` token (never a `{`
 * inside a comment).
 *
 * @param block          - CST node of the block, ending with its `}`
 * @param kept           - Source ranges of the entries that stay, in source order
 * @param fallbackIndent - Entry indentation when nothing else determines it
 */
export function blockEntryLayout(
  fullText: string,
  block: CstNodeLike,
  kept: ReadonlyArray<{ offset: number; end: number }>,
  fallbackIndent: string,
): BlockEntryLayout {
  const lastOnOwnLine = [...kept].reverse().find((e) => ownLineIndent(fullText, e.offset) !== undefined);
  const openingBrace = findOpeningBraceOffset(block);
  const closingBrace = findClosingBraceOffset(block);
  const closingIndent = ownLineIndent(fullText, closingBrace);
  const multiLine = fullText.slice(openingBrace, closingBrace).includes('\n');
  const indent =
    (lastOnOwnLine && ownLineIndent(fullText, lastOnOwnLine.offset)) ??
    (closingIndent !== undefined ? closingIndent + '  ' : multiLine ? lineIndentOf(fullText, openingBrace) + '  ' : fallbackIndent);
  return {
    indent,
    append(entries: string[], lineComments: readonly boolean[] = []): TextEdit {
      if (closingIndent !== undefined) {
        // Multi-line block: new lines just above the closing brace.
        const lineStart = closingBrace - closingIndent.length;
        return { offset: lineStart, end: lineStart, newText: entries.map((e) => `${indent}${e}\n`).join('') };
      }
      if (multiLine) {
        // Multi-line block whose `}` shares its line: new lines after what that line holds, the `}` after them.
        let at = closingBrace;
        while (at > 0 && (fullText[at - 1] === ' ' || fullText[at - 1] === '\t')) at--;
        const lines = entries.map((e) => `\n${indent}${e}`).join('');
        if (lineComments[entries.length - 1]) {
          // A last `//` comment would take the `}`: it starts a line of its own at the indentation of the block's line.
          return { offset: at, end: closingBrace, newText: `${lines}\n${lineIndentOf(fullText, openingBrace)}` };
        }
        return { offset: at, end: at, newText: lines };
      }
      // One-line block: on the same line, after the last entry kept.
      const lastKept = kept[kept.length - 1];
      const at = lastKept ? lastKept.end : openingBrace + 1;
      const newText = entries.map((entry, index) => `${index > 0 && lineComments[index - 1] ? `\n${indent}` : ' '}${entry}`).join('');
      if (lineComments[entries.length - 1]) {
        // What follows on the block's line, the closing brace or a comment before it, leaves the comment's
        // line and starts at the indentation of the block's line.
        let end = at;
        while (fullText[end] === ' ' || fullText[end] === '\t') end++;
        return { offset: at, end, newText: `${newText}\n${lineIndentOf(fullText, block.offset)}` };
      }
      const trailing = fullText[at] === '}' ? ' ' : '';
      return { offset: at, end: at, newText: `${newText}${trailing}` };
    },
  };
}
