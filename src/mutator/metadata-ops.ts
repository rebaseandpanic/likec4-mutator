/**
 * Metadata read/merge/write helpers shared by element-ops and relationship-ops.
 *
 * LikeC4 grammar:
 *
 *   MetadataAttribute: key=Id ':'? (value=MetadataValue | boolValue=BOOLEAN) ';'?
 *   MetadataValue:     MarkdownOrString | MetadataArray
 *   MetadataArray:     '[' values+=MarkdownOrString (',' values+=MarkdownOrString)* ']'
 *   MarkdownOrString:  markdown=MarkdownString | text=String
 *
 * Declared reads keep the source cardinality, while effective reads group
 * values by key. Both distinguish bare Booleans from quoted text.
 */
import { GrammarUtils, type AstNode, type CstNode } from 'langium';
import { applyEdits, lineEndingOf, type LineEnding, type TextEdit } from './text-edit.js';
import { commentRanges, multiLineTokenRanges } from '../parser/grammar.js';
import type { BodyInsertions } from './body-layout.js';
import { removeIndent } from '../query/likec4-text.js';
import { formatMetadataArray, formatMetadataBlock, formatMetadataValue, validateMetadataInput, type MetadataInput, type MetadataInputValue, type MetadataPatch, type MetadataTextSlots } from './metadata-values.js';
import { formatPreservedTextValue, readTextInput } from './text-values.js';
import {
  blockEntryLayout,
  lineIndentOf,
  lineStartOffset,
  ownLineIndent,
  type BodyOwnerNode,
} from './cst-helpers.js';
import {
  attributeKeptComments,
  metadataCommentOwners,
  propertyRemovalEdits,
  type MetadataCommentOwner,
  type OwnedComment,
  type PropertyRemoval,
} from './comment-ownership.js';
import {
  commaBetween,
  joinsIdentifier,
  metadataBlockCleanup,
  readMetadataSource,
  rewriteAttributeValueEdits,
  type MetadataSourceAttribute,
  type MetadataSourceBlock,
} from './metadata-source.js';
import type { TextRange } from './write-checks.js';

export type { MetadataPatch } from './metadata-values.js';

export type MetadataScalar = string | boolean;
export type MetadataValues<T> = Record<string, T | T[]>;

/** Effective metadata, including mixed arrays produced by grouping or merging. */
export type MetadataMap = MetadataValues<MetadataScalar>;
/** Metadata as declared, where arrays contain only strings. */
export type DeclaredMetadataMap = Record<string, MetadataScalar | string[]>;

interface MetadataSourceItem {
  value: MetadataScalar;
  literal?: string;
  /** Identity of the original array, kept by the merge along with the representative item. */
  sourceArray?: readonly MarkdownOrStringShape[];
  /** The attribute that wrote the item, kept by the merge with the representative (its form is copied, US-3). */
  attribute?: MetadataAttributeShape;
  /** The item's index in the array value of `attribute`. */
  index?: number;
}

/** The effective items plus the source of each representative retained by a merge. */
export type MetadataSourceMap = MetadataValues<MetadataSourceItem>;

export interface MarkdownOrStringShape {
  $type?: string;
  $cstNode?: { text?: string };
  text?: string;
  markdown?: string;
}

export interface MetadataAttributeShape {
  $type?: string;
  $cstNode?: CstNode;
  key?: string;
  value?: MarkdownOrStringShape & {
    values?: MarkdownOrStringShape[];
  };
}

interface MetadataBodyShape {
  $type?: string;
  $cstNode?: { offset: number; end: number };
  props?: MetadataAttributeShape[];
}

export function metadataTextSlots(attr: MetadataAttributeShape): MetadataTextSlots {
  const value = attr.value;
  return value?.$type === 'MetadataArray'
    ? { items: value.values?.map((item) => item.$cstNode?.text) }
    : { scalar: value?.$cstNode?.text };
}

/** Content of a `MarkdownOrString` node, or undefined when the parser recovered without one. */
export function readMarkdownOrString(node: MarkdownOrStringShape | undefined): string | undefined {
  if (typeof node?.text === 'string') return node.text;
  if (typeof node?.markdown === 'string') return node.markdown;
  return undefined;
}

export function readWrittenBoolean(attr: MetadataAttributeShape): boolean | undefined {
  const literal = GrammarUtils.findNodeForProperty(attr.$cstNode, 'boolValue')?.text;
  if (literal === 'true') return true;
  if (literal === 'false') return false;
  return undefined;
}

/** Extract the source cardinality and last occurrence of each complete attribute. */
export function readMetadataBlock(metaBody: MetadataBodyShape): DeclaredMetadataMap {
  const out: DeclaredMetadataMap = Object.create(null);
  for (const attr of metaBody.props ?? []) {
    if (!attr.key) continue;
    const value = attr.value;
    if (value?.$type === 'MetadataArray') {
      const items = (value.values ?? []).map(readMarkdownOrString);
      if (items.length > 0 && items.every((item) => item !== undefined)) out[attr.key] = items;
    } else {
      const decoded = value ? readMarkdownOrString(value) : readWrittenBoolean(attr);
      if (decoded !== undefined) out[attr.key] = decoded;
    }
  }
  return out;
}

/** Group normalized source items, keeping repeated values and their literal forms. */
export function readMetadataOccurrences(metaBody: MetadataBodyShape): MetadataSourceMap {
  const grouped = new Map<string, MetadataSourceItem[]>();
  for (const attr of metaBody.props ?? []) {
    if (!attr.key) continue;
    const items = readMetadataItems(attr);
    if (items.length === 0) continue;
    const values = grouped.get(attr.key) ?? [];
    values.push(...items);
    grouped.set(attr.key, values);
  }
  const out: MetadataSourceMap = Object.create(null);
  for (const [key, values] of grouped) out[key] = values.length === 1 ? values[0]! : values;
  return out;
}

function readMetadataItems(attr: MetadataAttributeShape): MetadataSourceItem[] {
  const value = attr.value;
  if (value === undefined) {
    const decoded = readWrittenBoolean(attr);
    return decoded === undefined ? [] : [{ value: decoded, attribute: attr }];
  }
  const sourceArray = value.$type === 'MetadataArray' ? value.values ?? [] : undefined;
  const slots = sourceArray ?? [value];
  const decoded = slots.map(readMarkdownOrString);
  if (decoded.some((item) => item === undefined)) return [];
  return slots.flatMap((slot, index) => {
    const text = removeIndent(decoded[index]!);
    return text === '' ? [] : [{ value: text, literal: slot.$cstNode?.text, sourceArray, attribute: attr, ...(sourceArray && { index }) }];
  });
}

/** Group source values by key, exposing the typed scalars in source order. */
export function readMetadataGrouped(metaBody: MetadataBodyShape): MetadataMap {
  const out: MetadataMap = Object.create(null);
  for (const [key, values] of Object.entries(readMetadataOccurrences(metaBody))) {
    out[key] = Array.isArray(values) ? values.map((item) => item.value) : values.value;
  }
  return out;
}

/**
 * How LikeC4 reads a written metadata value (see {@link readMetadataGrouped}):
 * each string dedented and trimmed, empty strings dropped; one value left
 * reads as a string, several as an array, none as absent (undefined).
 */
export function normalizedMetadataValue(value: MetadataInputValue, lineEnding: LineEnding): MetadataMap[string] | undefined {
  if (typeof value === 'boolean') return value;
  const text = (Array.isArray(value) ? value : [value]).map((input) =>
    readTextInput(input, 'metadata').value.replace(/\r\n|[\r\n]/g, lineEnding));
  const values = normalizedValues(text);
  return values.length === 0 ? undefined : values.length === 1 ? values[0] : values;
}

/** The values of a written metadata value, dedented and trimmed, empty ones dropped. */
function normalizedValues(value: string | string[]): string[] {
  return (Array.isArray(value) ? value : [value]).map(removeIndent).filter((v) => v !== '');
}

/**
 * The upserts of a patch (entries whose value is not `null`), as a
 * prototype-less map that keeps keys such as `__proto__` as data.
 */
export function collectMetadataUpserts(patch: MetadataPatch): MetadataInput {
  const upserts: MetadataInput = Object.create(null);
  for (const [key, value] of Object.entries(patch)) {
    if (value !== null) upserts[key] = value;
  }
  return upserts;
}

// ---------------------------------------------------------------------------
// Write: build a TextEdit that applies a metadata patch
// ---------------------------------------------------------------------------

/**
 * Build the TextEdits that apply a metadata patch to a body-owning node
 * (element or relation).
 *
 * LikeC4 reads only the first `metadata { ... }` block of a body — even an
 * empty one (`getMetadata(body.props.find(isMetadataProperty))`); later
 * blocks are ignored.  The patch is therefore applied to that first block,
 * and every patched key is also removed from the later blocks, so that no
 * copy of it is left to resurface.
 *
 * Behaviour:
 *  - When the node has no `metadata { ... }` block and the patch only
 *    deletes keys, returns no edit.
 *  - When the node has no metadata block but the patch has at least one
 *    upsert, a fresh block is handed to `inserts` (or a body holding it is
 *    created when the node has none).
 *  - A patched key with an attribute in the first block has the value of its
 *    first occurrence rewritten in its written form (US-1,
 *    `rewriteAttributeValueEdits`): the key, `:`, `;`, spacing and the
 *    comments the attribute owns stay byte for byte.
 *  - Later occurrences of a patched key in the first block, its occurrences
 *    in later blocks and every occurrence of a key the patch maps to `null`
 *    are removed by the property removal rule (US-2, ИНВ-2,
 *    `propertyRemovalEdits`): each keeps its trailing and inner comments.
 *  - New keys are added to the first block in patch order — on their own
 *    lines above the closing brace of a multi-line block, after the last
 *    attribute of a one-line block.
 *  - Emptied blocks go by the block cleanup rule (ИНВ-3,
 *    `metadataBlockCleanup`): a block keeping a comment stays, and the first
 *    block stays while any later block remains, so the block LikeC4 reads
 *    never changes.
 *
 * Everything else — attributes the patch does not mention, comments, spacing
 * — keeps its exact text.
 *
 * @param bodyOwner - Element or Relation AST node
 * @param fullText  - Full source text
 * @param indent    - Indent of the bodyOwner declaration line
 * @param patch     - Per-key upsert / null-delete map
 * @param inserts   - Insertions into the body of `bodyOwner` (a new block goes there)
 * @param fixed     - Ranges the other edits of the same write change: removals take no whitespace touching them
 * @returns Non-overlapping edits (empty when nothing changes)
 */
export function buildReplaceMetadataEditOnNode(
  bodyOwner: BodyOwnerNode,
  fullText: string,
  indent: string,
  patch: MetadataPatch,
  inserts: BodyInsertions,
  fixed: readonly TextRange[] = [],
): TextEdit[] {
  validateMetadataInput(patch, true);
  const blocks = readMetadataSource(bodyOwner.body);
  const [first] = blocks;
  if (!first) {
    // No metadata block: upserts create one; pure deletes are no-ops.
    const upserts = Object.entries(patch).filter((entry): entry is [string, MetadataInputValue] => entry[1] !== null);
    if (upserts.length > 0) {
      const entryIndent = indent + '    ';
      inserts.addProperty(formatMetadataBlock(inserts.innerIndent,
        upserts.map(([key, value]) => `${key} ${formatMetadataValue(value, entryIndent, `metadata.${key}`)}`)));
    }
    return [];
  }

  const owners = metadataCommentOwners(fullText, blocks);
  const removals: PropertyRemoval[] = [];
  const rewrites: TextEdit[] = [];
  const added: Array<[string, MetadataInputValue]> = [];
  const firstCst = metadataBlocks(bodyOwner)[0]!.$cstNode;
  const survivors = new Set(first.attributes);
  for (const [key, value] of Object.entries(patch)) {
    const occurrences = first.attributes.filter((attribute) => attribute.key === key);
    const written = value === null ? undefined : occurrences[0];
    for (const attribute of value === null ? occurrences : occurrences.slice(1)) {
      survivors.delete(attribute);
      removals.push(attributeRemoval(owners, first, attribute));
    }
    for (const block of blocks.slice(1)) {
      for (const attribute of block.attributes) if (attribute.key === key) removals.push(attributeRemoval(owners, block, attribute));
    }
    if (value === null) continue;
    if (written) {
      const at = ownLineIndent(fullText, written.offset) ?? lineIndentOf(fullText, lineStartOffset(fullText, written.offset));
      rewrites.push(...rewriteAttributeValueEdits(fullText, written, value, { indent: at, field: `metadata.${key}`, owners }));
    } else {
      added.push([key, value]);
    }
  }

  const edits = [...rewrites];
  if (added.length > 0) {
    const layout = blockEntryLayout(fullText, firstCst, [...survivors], indent + '    ');
    edits.push(layout.append(added.map(([key, value]) => `${key} ${formatMetadataValue(value, layout.indent, `metadata.${key}`)}`)));
  }
  edits.push(...removalWithCleanup(fullText, blocks, owners, removals, added.length > 0, [...fixed, ...edits]));
  return edits;
}

/** The removal of one attribute occurrence: its trailing and inner comments stay (ИНВ-2). */
function attributeRemoval(
  owners: readonly OwnedComment<MetadataCommentOwner>[], block: MetadataSourceBlock, attribute: MetadataSourceAttribute,
): PropertyRemoval {
  return {
    offset: attribute.offset,
    end: attribute.end,
    kept: attributeKeptComments(owners, attribute),
    enclosing: { open: block.open, close: block.close },
  };
}

/** The removal edits plus the ИНВ-3 cleanup: the removals inside a block that goes give way to its removal. */
function removalWithCleanup(
  fullText: string,
  blocks: readonly MetadataSourceBlock[],
  owners: readonly OwnedComment<MetadataCommentOwner>[],
  removals: readonly PropertyRemoval[],
  firstGainsAttributes: boolean,
  fixed: readonly TextRange[],
): TextEdit[] {
  if (removals.length === 0) return [];
  const cleanup = metadataBlockCleanup(fullText, blocks, owners, removals, { removeBlocks: true, firstGainsAttributes });
  const remaining = removals.filter((removal) =>
    !cleanup.removed.some((block) => block.offset <= removal.offset && removal.end <= block.end));
  return [...propertyRemovalEdits(fullText, remaining, fixed), ...cleanup.edits];
}

/**
 * Copy inherited effective values to an instance, with patch entries taking
 * precedence (US-3).
 *
 * The copied keys are written in the inherited order after the attributes of
 * other keys, as in 0.26.0; a patched key keeps its place in that order and a
 * new patched key follows.  Each copied attribute carries the written form of
 * the source attribute whose item the merge retained: its separators, the
 * comments it owns (ИНВ-9) and the comments of its copied array items — a
 * comment of the array itself only when every item of the array is copied.
 * Nothing of a source attribute that is not copied is written, nor a
 * comment of a source block.  Values keep their released rendering, the
 * instance's indentation and the file's line ending.
 *
 * The instance's own first block may hold attributes without an effective
 * value.  Those of a copied key are paired with its copies in source order:
 * the pair is the local attribute with the copied value rewritten (US-1),
 * moved with its own comments to the key's place; unpaired copies follow the
 * pairs, unpaired local attributes are removed (US-2).  A patched key's
 * value replaces the value of its first local attribute the same way (US-1:
 * separators, comments and matched array positions stay), moved to the
 * key's place; its other local attributes, and every one of a deleted key,
 * are removed (US-2).  Attributes of other keys stay.
 * Text after a kept or copied `//` comment starts on a new line.
 */
export function buildMaterializedMetadataEdits(
  bodyOwner: BodyOwnerNode,
  fullText: string,
  indent: string,
  inherited: MetadataSourceMap,
  patch: MetadataPatch,
  inserts: BodyInsertions,
): TextEdit[] {
  const keys = [...new Set([...Object.keys(inherited), ...Object.keys(patch)])];
  const blocks = readMetadataSource(bodyOwner.body);
  const owners = metadataCommentOwners(fullText, blocks);
  const [first, ...later] = blocks;
  const locals = (key: string) => first?.attributes.filter((attribute) => attribute.key === key) ?? [];
  const layout = first
    ? blockEntryLayout(fullText, metadataBlocks(bodyOwner)[0]!.$cstNode,
      first.attributes.filter((attribute) => !keys.includes(attribute.key)), indent + '    ')
    : undefined;
  const at = layout?.indent ?? indent + '    ';

  const removals: PropertyRemoval[] = [];
  const entries: RenderedEntry[] = [];
  for (const key of keys) {
    for (const block of later) {
      for (const attribute of block.attributes) if (attribute.key === key) removals.push(attributeRemoval(owners, block, attribute));
    }
    const own = locals(key);
    if (Object.hasOwn(patch, key)) {
      const value = patch[key];
      if (value === null || value === undefined) {
        for (const attribute of own) removals.push(attributeRemoval(owners, first!, attribute));
        continue;
      }
      // The patched value replaces the key's first local attribute in its written form (US-1), the others go (US-2).
      const [replaced, ...others] = own;
      entries.push(replaced
        ? pairedEntry(fullText, first!, replaced, value, owners, key, removals)
        : { text: `${key} ${formatMetadataValue(value, at, `metadata.${key}`)}`, lineComment: false });
      for (const attribute of others) removals.push(attributeRemoval(owners, first!, attribute));
      continue;
    }
    const copies = copyGroups(inherited[key]!);
    copies.forEach((items, index) => {
      const local = own[index];
      entries.push(local
        ? pairedEntry(fullText, first!, local, groupValue(items), owners, key, removals)
        : copiedEntry(key, items, at, lineEndingOf(fullText)));
    });
    for (const attribute of own.slice(copies.length)) removals.push(attributeRemoval(owners, first!, attribute));
  }

  if (!first) {
    if (entries.length > 0) inserts.addProperty(formatMetadataBlock(inserts.innerIndent, entries.map((entry) => entry.text)));
    return [];
  }
  const edits: TextEdit[] = [];
  if (entries.length > 0) edits.push(layout!.append(entries.map((entry) => entry.text), entries.map((entry) => entry.lineComment)));
  edits.push(...removalWithCleanup(fullText, blocks, owners, removals, entries.length > 0, edits));
  return edits;
}

/** One written attribute of a materialization; `lineComment` when its text ends with a `//` comment. */
interface RenderedEntry {
  readonly text: string;
  readonly lineComment: boolean;
}

/** The inherited items of one key, grouped by the attribute that wrote them (consecutive items of one source array). */
function copyGroups(values: MetadataSourceItem | MetadataSourceItem[]): MetadataSourceItem[][] {
  const items = Array.isArray(values) ? values : [values];
  const groups: MetadataSourceItem[][] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && item.sourceArray && last[0]!.sourceArray === item.sourceArray) last.push(item);
    else groups.push([item]);
  }
  return groups;
}

/** The value a group of copied items writes: one scalar, or an array of the items. */
function groupValue(items: readonly MetadataSourceItem[]): MetadataInputValue {
  const input = ({ value, literal }: MetadataSourceItem) =>
    typeof value === 'boolean' ? value : literal?.startsWith("'''") || literal?.startsWith('"""') ? { md: value } : value;
  const [item] = items;
  if (!item!.sourceArray) return input(item!);
  return items.map((entry) => input(entry) as Exclude<MetadataInputValue, boolean | readonly unknown[]>);
}

/**
 * A local attribute without an effective value paired with a copy, or the
 * first local attribute of a patched key: its text, with `value` (the copied
 * items' value, or the patch's) written under US-1 and its own comments,
 * moved to the key's place.  Its old place goes with all its text.
 */
function pairedEntry(
  fullText: string,
  block: MetadataSourceBlock,
  local: MetadataSourceAttribute,
  value: MetadataInputValue,
  owners: readonly OwnedComment<MetadataCommentOwner>[],
  key: string,
  removals: PropertyRemoval[],
): RenderedEntry {
  const kept = attributeKeptComments(owners, local);
  const end = Math.max(local.end, ...kept.map((comment) => comment.end));
  const lineIndent = lineIndentOf(fullText, local.offset);
  const rewrite = rewriteAttributeValueEdits(fullText, local, value, { indent: lineIndent, field: `metadata.${key}`, owners });
  removals.push({ offset: local.offset, end, kept: [], enclosing: { open: block.open, close: block.close } });
  const text = applyEdits(fullText.slice(local.offset, end),
    rewrite.map((edit) => ({ ...edit, offset: edit.offset - local.offset, end: edit.end - local.offset })));
  return { text: normalizedBreaks(text), lineComment: endsWithLineComment(fullText, kept) };
}

/**
 * A copied attribute in the written form of its source (US-3): the source
 * attribute's text with the values of the copied items rendered as in
 * 0.26.0, the positions not copied removed with their comments, the array's
 * own comments removed unless every position is copied, its trailing
 * comments, and its lines indented from the instance attribute's indentation.
 */
function copiedEntry(key: string, items: readonly MetadataSourceItem[], at: string, lineEnding: LineEnding): RenderedEntry {
  const node = items[0]!.attribute;
  const cst = node?.$cstNode;
  if (!node || !cst) return { text: `${key} ${renderedItems(key, items, at, lineEnding)}`, lineComment: false };
  const source = cst.root.fullText;
  const body = (node as unknown as AstNode).$container?.$container as BodyOwnerNode['body'];
  const blocks = readMetadataSource(body);
  const owners = metadataCommentOwners(source, blocks);
  const block = blocks.find((candidate) => candidate.attributes.some((attribute) => attribute.offset === cst.offset))!;
  const attribute = block.attributes.find((candidate) => candidate.offset === cst.offset)!;
  const trailing = owners.filter(({ owner }) => owner.level === 'attribute' && owner.role === 'trailing' && owner.attribute === attribute);
  const end = Math.max(attribute.end, ...trailing.map((comment) => comment.end));
  const sourceIndent = lineIndentOf(source, attribute.offset);
  const shifted = (line: string) => line.startsWith(sourceIndent) ? at + line.slice(sourceIndent.length) : line;

  const edits: TextEdit[] = [];
  const cuts: TextEdit[] = [];
  const field = `metadata.${key}`;
  if (!items[0]!.sourceArray || !attribute.items) {
    if (attribute.value) edits.push({ offset: attribute.value.offset, end: attribute.value.end, newText: renderedItem(items[0]!, at, field, lineEnding) });
  } else {
    const positions = attribute.items;
    const copied = new Map(items.map((item) => [item.index!, item]));
    const comments = owners.filter(({ owner }) => owner.level === 'value' && owner.attribute === attribute);
    const enclosing = { open: attribute.value!.offset, close: attribute.value!.end - 1 };
    const removals: PropertyRemoval[] = [];
    const lastCopied = Math.max(...copied.keys());
    positions.forEach((position, index) => {
      const item = copied.get(index);
      if (item) {
        const itemAt = ownLineIndent(source, position.offset);
        edits.push({ offset: position.offset, end: position.end, newText: renderedItem(item, itemAt === undefined ? at : shifted(itemAt), `${field}[${index}]`, lineEnding) });
        return;
      }
      // The position's own comma goes with it: the one after it while a copied position
      // follows, else the one before it, after the last copied position.
      const comma = index < lastCopied
        ? commaBetween(source, position.end, positions[index + 1]!.offset, comments)
        : commaBetween(source, positions[index - 1]!.end, position.offset, comments);
      if (comma !== undefined) removals.push({ offset: comma, end: comma + 1, kept: [], enclosing });
      removals.push({ offset: position.offset, end: position.end, kept: [], enclosing });
      for (const comment of comments) {
        if (comment.owner.level === 'value' && comment.owner.item === index) removals.push({ offset: comment.offset, end: comment.end, kept: [], enclosing });
      }
    });
    if (copied.size < positions.length) {
      for (const comment of comments) {
        if (comment.owner.level !== 'value' || comment.owner.item !== 'array') continue;
        // The comment follows the last position: it takes the spaces that separate it from it.
        removals.push({ offset: spacesBefore(source, comment.offset), end: comment.end, kept: [], enclosing });
      }
    }
    // Inside brackets a cut needs a space only where two identifier characters would meet,
    // or after a kept comment.  The copied positions are re-rendered in place, not fixed:
    // the whitespace that separated a dropped position from them goes with it.
    cuts.push(...propertyRemovalEdits(source, removals, []).map((edit) =>
      edit.newText === ' ' && !joinsIdentifier(source[edit.offset - 1], source[edit.end]) && !source.startsWith('*/', edit.offset - 2)
        ? { ...edit, newText: '' } : edit));
    edits.push(...cuts);
  }
  // The attribute's later lines move to the instance's indentation, outside comments and multi-line literals.
  // A line a cut starts at keeps its indentation for the cut; a position re-rendered from its line's start
  // gets the new indentation before it.
  const opaque = [...commentRanges(source), ...multiLineTokenRanges(source), ...edits];
  for (let lineStart = source.indexOf('\n', attribute.offset) + 1; lineStart > 0 && lineStart < end; lineStart = source.indexOf('\n', lineStart) + 1) {
    if (opaque.some((range) => range.offset < lineStart && lineStart < range.end)) continue;
    if (cuts.some((cut) => cut.offset === lineStart && cut.end > lineStart)) continue;
    const lineIndent = /^[ \t]*/.exec(source.slice(lineStart))![0];
    edits.push({ offset: lineStart, end: lineStart + lineIndent.length, newText: shifted(lineIndent) });
  }
  const text = applyEdits(source.slice(attribute.offset, end),
    edits.map((edit) => ({ ...edit, offset: edit.offset - attribute.offset, end: edit.end - attribute.offset })));
  return { text: normalizedBreaks(text), lineComment: endsWithLineComment(source, trailing) };
}

/** The start of the spaces and tabs that end at `offset`. */
function spacesBefore(text: string, offset: number): number {
  return offset - /[ \t]*$/.exec(text.slice(0, offset))![0].length;
}

/** The released rendering of a copied item (text form, Boolean, Markdown at `at`). */
function renderedItem(item: MetadataSourceItem, at: string, field: string, lineEnding: LineEnding): string {
  const matchesLineEnding = (text: string) => text.replace(/\r\n|[\r\n]/g, lineEnding) === text;
  const { literal, value } = item;
  if (typeof value === 'boolean' || literal === undefined) return formatMetadataValue(value, at, field);
  const markdown = literal.startsWith("'''") || literal.startsWith('"""');
  if (!markdown && matchesLineEnding(literal)) return literal;
  if (!markdown || !matchesLineEnding(value)) {
    return formatPreservedTextValue(value, literal, { field, rule: 'MetadataAttribute', prefix: 'entry ' });
  }
  return formatMetadataValue(value, at, field, { scalar: literal });
}

/** The released rendering of a group without a source attribute. */
function renderedItems(key: string, items: readonly MetadataSourceItem[], at: string, lineEnding: LineEnding): string {
  const field = `metadata.${key}`;
  if (!items[0]!.sourceArray) return renderedItem(items[0]!, at, field, lineEnding);
  return formatMetadataArray(items.length, at, (index, itemAt) => renderedItem(items[index]!, itemAt, field, lineEnding));
}

function endsWithLineComment(text: string, comments: readonly TextRange[]): boolean {
  const last = comments.at(-1);
  return last !== undefined && text.startsWith('//', last.offset);
}

/** Line breaks as `\n`: the write converts them to the instance file's line ending. */
function normalizedBreaks(text: string): string {
  return text.replace(/\r\n/g, '\n');
}


/**
 * Build the TextEdits that remove every attribute whose key is in `keys`
 * from every `metadata { ... }` block of a body, so that the body no longer
 * contributes those keys.  Everything else keeps its exact text.
 *
 * Each attribute goes by the property removal rule (US-2, ИНВ-2): its
 * trailing and inner comments stay.  Emptied blocks go by the block cleanup
 * rule (ИНВ-3): a block keeping a comment stays, and the first block stays
 * while any later block remains.
 *
 * @param fixed - Ranges the other edits of the same write change: removals take no whitespace touching them
 * @returns Non-overlapping edits (empty when no block holds such a key)
 */
export function buildStripMetadataKeysEdits(
  bodyOwner: BodyOwnerNode,
  fullText: string,
  keys: ReadonlySet<string>,
  fixed: readonly TextRange[] = [],
): TextEdit[] {
  const blocks = readMetadataSource(bodyOwner.body);
  const owners = metadataCommentOwners(fullText, blocks);
  const removals = blocks.flatMap((block) => block.attributes
    .filter((attribute) => keys.has(attribute.key))
    .map((attribute) => attributeRemoval(owners, block, attribute)));
  return removalWithCleanup(fullText, blocks, owners, removals, false, fixed);
}

/** A `metadata { ... }` block with a source position. */
export type PositionedMetadataBody = MetadataBodyShape & { $cstNode: { offset: number; end: number } };

/** Every `metadata { ... }` block of the body that has a source position, in source order. */
export function metadataBlocks(bodyOwner: BodyOwnerNode): PositionedMetadataBody[] {
  return (bodyOwner.body?.props ?? []).filter(
    (p): p is typeof p & PositionedMetadataBody => p.$type === 'MetadataBody' && p.$cstNode !== undefined,
  ) as PositionedMetadataBody[];
}
