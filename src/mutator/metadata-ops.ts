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
import { GrammarUtils, type CstNode } from 'langium';
import { lineEndingOf, type LineEnding, type TextEdit } from './text-edit.js';
import type { BodyInsertions } from './body-layout.js';
import { removeIndent } from '../query/likec4-text.js';
import { formatMetadataArray, formatMetadataBlock, formatMetadataValue, validateMetadataInput, type MetadataInput, type MetadataInputValue, type MetadataPatch, type MetadataTextSlots } from './metadata-values.js';
import { formatPreservedTextValue, readTextInput } from './text-values.js';
import {
  expandRangeToConsumeSurroundingNewlines,
  buildRemovalEdit,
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
    return decoded === undefined ? [] : [{ value: decoded }];
  }
  const sourceArray = value.$type === 'MetadataArray' ? value.values ?? [] : undefined;
  const slots = sourceArray ?? [value];
  const decoded = slots.map(readMarkdownOrString);
  if (decoded.some((item) => item === undefined)) return [];
  return slots.flatMap((slot, index) => {
    const text = removeIndent(decoded[index]!);
    return text === '' ? [] : [{ value: text, literal: slot.$cstNode?.text, sourceArray }];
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

/** Copy inherited effective values to an instance, with patch entries taking precedence. */
export function buildMaterializedMetadataEdits(
  bodyOwner: BodyOwnerNode,
  fullText: string,
  indent: string,
  inherited: MetadataSourceMap,
  patch: MetadataPatch,
  inserts: BodyInsertions,
): TextEdit[] {
  const entries = new Map<string, RenderMetadataEntry | null>();
  const lineEnding = lineEndingOf(fullText);
  for (const [key, values] of Object.entries(inherited)) {
    entries.set(key, (at) => materializedEntries(key, values, at, lineEnding));
  }
  for (const [key, render] of patchEntries(patch)) entries.set(key, render);
  return buildMaterializedBlockEdits(bodyOwner, fullText, indent, entries, inserts);
}

type RenderMetadataEntry = (indent: string, previous?: MetadataTextSlots) => string[];
type MetadataEdits = ReadonlyMap<string, RenderMetadataEntry | null>;

function patchEntries(patch: MetadataPatch): MetadataEdits {
  return new Map(Object.entries(patch).map(([key, value]) => [key,
    value === null ? null : (at, previous) => [`${key} ${formatMetadataValue(value, at, `metadata.${key}`, previous)}`],
  ]));
}

function materializedEntries(key: string, values: MetadataSourceItem | MetadataSourceItem[], indent: string, lineEnding: LineEnding): string[] {
  const field = `metadata.${key}`;
  const matchesLineEnding = (text: string) => text.replace(/\r\n|[\r\n]/g, lineEnding) === text;
  const render = (item: MetadataSourceItem, at: string) => {
    const { literal, value } = item;
    if (typeof value === 'boolean' || literal === undefined) return formatMetadataValue(value, at, field);
    const markdown = literal.startsWith("'''") || literal.startsWith('"""');
    if (!markdown && matchesLineEnding(literal)) return literal;
    if (!markdown || !matchesLineEnding(value)) {
      return formatPreservedTextValue(value, literal, { field, rule: 'MetadataAttribute', prefix: 'entry ' });
    }
    return formatMetadataValue(value, at, field, { scalar: literal });
  };
  const items = Array.isArray(values) ? values : [values];
  const entries: string[] = [];
  for (let start = 0; start < items.length;) {
    const item = items[start]!;
    let end = start + 1;
    if (item.sourceArray) {
      while (items[end]?.sourceArray === item.sourceArray) end++;
      const literal = formatMetadataArray(end - start, indent, (index, at) => render(items[start + index]!, at));
      entries.push(`${key} ${literal}`);
    } else {
      entries.push(`${key} ${render(item, indent)}`);
    }
    start = end;
  }
  return entries;
}

/**
 * The released materialization edit (lc4m-15.81 brings it to the written
 * form in its own step): every inherited or patched key of the first block is
 * removed and written again from its source items.
 */
function buildMaterializedBlockEdits(
  bodyOwner: BodyOwnerNode,
  fullText: string,
  indent: string,
  patch: MetadataEdits,
  inserts: BodyInsertions,
): TextEdit[] {
  const entryIndent = indent + '    ';
  const upserts = [...patch].filter((entry): entry is [string, RenderMetadataEntry] => entry[1] !== null);
  const hasUpserts = upserts.length > 0;
  const isPatched = (key: string | undefined): boolean =>
    key !== undefined && patch.has(key);

  const [first, ...later] = metadataBlocks(bodyOwner);

  // Case 1: no existing metadata block.  Pure deletes are no-ops.
  if (!first) {
    if (hasUpserts) {
      inserts.addProperty(formatMetadataBlock(inserts.innerIndent, upserts.flatMap(([, render]) => render(entryIndent))));
    }
    return [];
  }

  const { edits, laterKeepAttributes } = stripLaterBlocks(later, fullText, isPatched);

  // The first block is untouched by the patch.
  const firstAttrs = first.props ?? [];
  if (!hasUpserts && !firstAttrs.some((attr) => isPatched(attr.key))) return edits;

  // Every patched key of the first block goes and is written again after the
  // last attribute kept.
  const cst = first.$cstNode;
  const previousSlots = new Map<string, MetadataTextSlots>();
  const removed: MetadataAttributeShape[] = [];
  for (const attr of firstAttrs) {
    const key = attr.key;
    if (key === undefined || !patch.has(key)) continue;
    if (!previousSlots.has(key)) previousSlots.set(key, metadataTextSlots(attr));
    removed.push(attr);
  }
  const added = upserts;

  if (removed.length === firstAttrs.length && added.length === 0) {
    if (laterKeepAttributes) {
      // Keep the first block, emptied: LikeC4 then still ignores the later
      // blocks instead of reading the next one.
      edits.push(...removeAttributes(firstAttrs, fullText));
      return edits;
    }
    // Nothing left → delete the entire block.  Pass `consumeTrailingNewline:
    // false` so the trailing `\n` after the block stays intact — otherwise
    // both surrounding newlines collapse and adjacent body content (e.g.
    // `description 'd'` on the previous line, the body's closing `}` on the
    // following line) ends up squashed onto a single line.
    const { offset, end } = expandRangeToConsumeSurroundingNewlines(
      fullText,
      cst.offset,
      cst.end,
      { consumeTrailingNewline: false },
    );
    edits.push({ offset, end, newText: '' });
    return edits;
  }

  const survivors = firstAttrs.filter((attr) => !removed.includes(attr));
  const layout = blockEntryLayout(
    fullText,
    cst,
    survivors.flatMap((attr) => (attr.$cstNode ? [attr.$cstNode] : [])),
    entryIndent,
  );

  edits.push(...removeAttributes(removed, fullText));
  if (added.length > 0) {
    edits.push(layout.append(added.flatMap(([key, render]) => render(layout.indent, previousSlots.get(key)))));
  }
  return edits;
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

/**
 * Remove the attributes `isRemoved` selects from blocks after the first: a
 * block left without attributes is removed as a whole.
 *
 * @returns The edits, and whether any later block still has attributes.
 */
function stripLaterBlocks(
  later: PositionedMetadataBody[],
  fullText: string,
  isRemoved: (key: string | undefined) => boolean,
): { edits: TextEdit[]; laterKeepAttributes: boolean } {
  const edits: TextEdit[] = [];
  let laterKeepAttributes = false;
  for (const block of later) {
    const attrs = block.props ?? [];
    const removed = attrs.filter((attr) => isRemoved(attr.key));
    if (removed.length < attrs.length) laterKeepAttributes = true;
    if (removed.length === 0) continue;
    if (removed.length === attrs.length) {
      const { offset, end, newText } = buildRemovalEdit(fullText, block.$cstNode.offset, block.$cstNode.end);
      edits.push({ offset, end, newText });
    } else {
      edits.push(...removeAttributes(removed, fullText));
    }
  }
  return { edits, laterKeepAttributes };
}

/** Removal edits for the given metadata attributes (whole lines when they stand alone). */
function removeAttributes(attrs: MetadataAttributeShape[], fullText: string): TextEdit[] {
  return attrs.flatMap((attr) => {
    if (!attr.$cstNode) return [];
    const { offset, end, newText } = buildRemovalEdit(fullText, attr.$cstNode.offset, attr.$cstNode.end);
    return [{ offset, end, newText }];
  });
}
