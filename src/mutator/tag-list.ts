/**
 * Tag lists in LikeC4 reading order and the edits that replace their tags or
 * append to them while keeping commas, lines and comments (US-4, ИНВ-1).
 *
 * Grammar: `Tags: (values+=TagRef)+ ({infer Tags.prev=current} ','
 * (values+=TagRef)*)* ';'?`.  A comma starts a group; the AST node holds the
 * last group and links the earlier ones through `prev`.  LikeC4 reads the
 * groups from the last one to the first, and the tags of a group in source
 * order: that is the reading order of the list's positions.  Comments belong
 * to positions or to the list (ИНВ-9, `tagListCommentOwners`); groups own none.
 */
import { CstUtils, GrammarUtils, type CstNode } from 'langium';
import { propertyRemovalEdits, tagListCommentOwners, type PropertyRemoval, type TagListComments, type TagListNode } from './comment-ownership.js';
import { findClosingBraceOffset, lineIndentOf, ownLineIndent } from './cst-helpers.js';
import { formatTag } from './codegen.js';
import type { TextEdit } from './text-edit.js';
import type { TextRange } from './write-checks.js';

/** One written tag: `#` and the name, which whitespace or a comment may separate, and its name. */
export interface TagPosition {
  /** The `TagRef`, from `#` to the end of the name. */
  readonly range: TextRange;
  /** Start of the name token, after `#` and any whitespace or comment. */
  readonly nameOffset: number;
  /** The name as written, without `#`. */
  readonly name: string;
  /** Index of the position in source order. */
  readonly index: number;
  /** Index of its group in source order. */
  readonly group: number;
}

/** One comma group of a tag list, in source order. */
export interface TagGroup {
  readonly positions: readonly TagPosition[];
  /** The comma that starts the group; absent for the first group. */
  readonly comma?: TextRange;
}

/** The positions of a tag list, see {@link tagListPositions}. */
export interface TagListLayout {
  /** The list's CST: every group, the commas and the optional `;`. */
  readonly range: TextRange;
  /** Groups in source order; a group after a comma may be empty in the source. */
  readonly groups: readonly TagGroup[];
  /** The `;` closing the list. */
  readonly semicolon?: TextRange;
  /** Every position in LikeC4 reading order: groups last to first, tags of a group in source order. */
  readonly reading: readonly TagPosition[];
}

/**
 * The groups and positions of a tag list.
 *
 * @throws {Error} (internal) when the list or one of its groups has no CST:
 *   writes parse their files, so a list always has one.
 */
export function tagListPositions(fullText: string, tags: TagListNode): TagListLayout {
  const chain: TagListNode[] = [];
  for (let group: TagListNode | undefined = tags; group; group = group.prev) chain.unshift(group);
  let index = 0;
  const groups = chain.map((node, group): TagGroup => {
    const cst = requireCst(node);
    const comma = group === 0 ? undefined : GrammarUtils.findNodeForKeyword(cst, ',');
    const positions = (node.values ?? []).flatMap((value): TagPosition[] => {
      if (!value.$cstNode) return [];
      const { offset, end } = value.$cstNode;
      const name = tagNameToken(value.$cstNode as CstNode);
      if (!name) throw new Error('Internal error: a tag without its name token');
      return [{ range: { offset, end }, nameOffset: name.offset, name: name.text, index: index++, group }];
    });
    return { positions, ...(comma && { comma: { offset: comma.offset, end: comma.end } }) };
  });
  const cst = requireCst(tags);
  const semicolon = GrammarUtils.findNodeForKeyword(cst, ';');
  return {
    range: { offset: cst.offset, end: cst.end },
    groups,
    ...(semicolon && { semicolon: { offset: semicolon.offset, end: semicolon.end } }),
    reading: [...groups].reverse().flatMap((group) => group.positions),
  };
}

/**
 * The token of a tag reference that LikeC4 reads as the tag's name.  `#` and
 * the name are separate tokens and a comment or a line break may stand
 * between them: the name is the last visible token.
 * Undefined when the reference has no name token (a recovered `#`).
 */
export function tagNameToken(tagRef: CstNode): CstNode | undefined {
  const name = [...CstUtils.flattenCst(tagRef)].filter((leaf) => !leaf.hidden).at(-1);
  return name && !name.text.startsWith('#') ? name : undefined;
}

function requireCst(node: TagListNode): CstNode {
  if (!node.$cstNode) throw new Error('Internal error: a tag list without its source range');
  return node.$cstNode as CstNode;
}

/** The request as LikeC4 reads tags: a leading `#` dropped, a repeated tag kept at its first occurrence only. */
export function normalizeRequestedTags(tags: readonly string[]): string[] {
  return [...new Set(tags.map((tag) => tag.startsWith('#') ? tag.slice(1) : tag))];
}

/** Options of {@link replaceTagListEdits} and {@link appendTagsEdit}. */
export interface NewTagOptions {
  /**
   * Separator before a new tag when the group it joins holds one tag (the
   * owner's 0.26.0 rule): a space for a kind and a relationship header; by
   * default a line break with the list's line indentation when the list
   * starts its line, otherwise a space.
   */
  readonly newTagSeparator?: string;
}

/**
 * The edits that make a tag list read `requested` (US-4).
 *
 * - No edit when the list's own reading order, after LikeC4 drops repeated
 *   tags, already equals the normalized request.
 * - Positions in reading order receive the requested tag of their index;
 *   each keeps its comma, its line and its comments, only its name changes.
 * - Surplus positions go with the comments they own (ИНВ-9).  Groups before
 *   the first group that keeps positions, empty or emptied, go with the comma
 *   that follows them, so that the list starts with a position; groups
 *   already empty in the source after it stay with their commas.
 * - New tags follow the last position in reading order (the end of the first
 *   group in source order), with the separator of that group, before `;`.
 * - The `;` and the list's own comments stay.
 *
 * @param requested - The tags to read, at least one (clearing removes the list instead)
 * @param owners    - The list's comments with their owners (`tagListCommentOwners`)
 * @throws {Error} (internal) for an empty request
 */
export function replaceTagListEdits(
  fullText: string,
  tags: TagListNode,
  requested: readonly string[],
  owners: TagListComments,
  options: NewTagOptions = {},
): TextEdit[] {
  const request = normalizeRequestedTags(requested);
  // Clearing removes the whole list (US-2, `propertyRemovalEdits`); a replacement keeps at least one tag.
  if (request.length === 0) throw new Error('Internal error: a tag list replacement without tags');
  const layout = tagListPositions(fullText, tags);
  const reading = layout.reading;
  const current = [...new Set(reading.map((position) => position.name))];
  if (current.length === request.length && current.every((name, index) => name === request[index])) return [];

  const edits: TextEdit[] = [];
  const matched = Math.min(reading.length, request.length);
  for (let index = 0; index < matched; index++) {
    const position = reading[index]!;
    if (position.name !== request[index]) {
      edits.push({ offset: position.nameOffset, end: position.range.end, newText: formatTag(request[index]!).slice(1) });
    }
  }

  if (request.length < reading.length) {
    const surplus = new Set(reading.slice(matched).map((position) => position.index));
    const enclosing = { open: layout.range.offset, close: layout.range.end };
    const removals: PropertyRemoval[] = [];
    const cut = (range: TextRange) => removals.push({ offset: range.offset, end: range.end, kept: [], enclosing });
    for (const position of reading.slice(matched)) cut(position.range);
    for (const comment of owners.comments) {
      if (comment.owner !== 'list' && surplus.has(comment.owner)) cut(comment);
    }
    // The leading groups that keep no position go with the comma after each.
    const keeps = layout.groups.findIndex((group) => group.positions.some((position) => !surplus.has(position.index)));
    for (let group = 1; group <= keeps; group++) cut(layout.groups[group]!.comma!);
    // A rename edits only a name token, which no cut reaches: the whitespace next to it goes with a cut position.
    edits.push(...propertyRemovalEdits(fullText, removals));
    return edits;
  }

  if (request.length > reading.length) {
    edits.push(appendTagsEdit(fullText, tags, request.slice(matched), options, layout));
  }
  return edits;
}

/**
 * The edit that adds `added` (validated tag names) to the end of a tag list's
 * reading order: after the last tag of its first group in source order, so
 * before the list's `;`, with the separator of that group (D5).
 */
export function appendTagsEdit(
  fullText: string,
  tags: TagListNode,
  added: readonly string[],
  options: NewTagOptions = {},
  layout: TagListLayout = tagListPositions(fullText, tags),
): TextEdit {
  const first = layout.groups[0]!.positions;
  const last = first.at(-1)!;
  const separator = groupSeparator(fullText, first) ?? options.newTagSeparator ?? defaultSeparator(fullText, layout.range);
  return { offset: last.range.end, end: last.range.end, newText: added.map((tag) => separator + formatTag(tag)).join('') };
}

/** The whitespace between the last two tags of a group, when only whitespace separates them. */
function groupSeparator(fullText: string, positions: readonly TagPosition[]): string | undefined {
  if (positions.length < 2) return undefined;
  const between = fullText.slice(positions.at(-2)!.range.end, positions.at(-1)!.range.offset);
  return /^\s+$/.test(between) ? between : ' ';
}

/** A line break with the list's indentation when the list starts its line, else a space (0.26.0 body rule). */
function defaultSeparator(fullText: string, range: TextRange): string {
  return ownLineIndent(fullText, range.offset) !== undefined ? '\n' + lineIndentOf(fullText, range.offset) : ' ';
}

/** The `{` and `}` of a braced body, from the CST of the body or of the declaration that opens it. */
export function bodyBraces(cst: CstNode): PropertyRemoval['enclosing'] {
  const open = [...CstUtils.flattenCst(cst)].find((leaf) => !leaf.hidden && leaf.text === '{');
  if (!open) throw new Error('Internal error: a body without its opening brace');
  return { open: open.offset, close: findClosingBraceOffset(cst) };
}

/** The enclosing braces of a list that no brace closes on its line (a relationship header). */
export const NO_ENCLOSING_BRACE: PropertyRemoval['enclosing'] = { open: -1, close: -1 };

/**
 * The edits that remove a whole tag list (US-2, ИНВ-2): the list goes with its
 * positions and their comments, and the comments the list owns (ИНВ-9 (1)),
 * its trailing comment among them, stay on their own line inside `enclosing`.
 *
 * @param fixed - The edits of other fields of the same write, whose whitespace stays
 */
export function tagListRemovalEdits(
  fullText: string,
  tags: TagListNode,
  enclosing: PropertyRemoval['enclosing'],
  fixed: readonly TextRange[] = [],
): TextEdit[] {
  const range = requireCst(tags);
  const kept = tagListCommentOwners(fullText, tags).comments
    .filter((comment) => comment.owner === 'list')
    .map(({ offset, end }) => ({ offset, end }));
  return propertyRemovalEdits(fullText, [{ offset: range.offset, end: range.end, kept, enclosing }], fixed);
}

/**
 * The edits that make an existing tag list read `requested` (US-4), or remove
 * it for an empty request (US-2).
 */
export function tagListUpdateEdits(
  fullText: string,
  tags: TagListNode,
  requested: readonly string[],
  enclosing: PropertyRemoval['enclosing'],
  options: NewTagOptions & { readonly fixed?: readonly TextRange[] } = {},
): TextEdit[] {
  if (requested.length === 0) return tagListRemovalEdits(fullText, tags, enclosing, options.fixed);
  return replaceTagListEdits(fullText, tags, requested, tagListCommentOwners(fullText, tags), options);
}
