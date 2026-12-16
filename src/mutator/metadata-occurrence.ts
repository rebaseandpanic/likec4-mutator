/**
 * The edits of a metadata occurrence write (lc4m-15.79 US-6, US-7, US-8):
 * validation of the edit (steps 1 and 2 of the validation order), its
 * address in the owner's metadata source (step 5), representability
 * (step 6) and the `set`, `remove` and `insert` edits.
 *
 * The edits never create or remove a metadata block (ИНВ-3): an emptied
 * block stays, the first one included.  Removed attributes keep the comments
 * they own (ИНВ-2, ИНВ-9).  Booleans stay bare and text stays text (ИНВ-6).
 * New line breaks are `\n`; the caller writes them with the file's line
 * ending.  Every refusal is a {@link MetadataOccurrenceError}.
 */
import { removeIndent } from '../query/likec4-text.js';
import type { SourceRange } from '../query/types.js';
import { isLikeC4Id } from '../parser/grammar.js';
import {
  attributeKeptComments,
  lineEndOutside,
  metadataCommentOwners,
  propertyRemovalEdits,
  type MetadataCommentOwner,
  type OwnedComment,
  type PropertyRemoval,
} from './comment-ownership.js';
import { lineIndentOf, lineStartOffset, ownLineIndent, type BlockEntryLayout } from './cst-helpers.js';
import { joinsIdentifier, rewriteAttributeValueEdits, type MetadataSourceAttribute, type MetadataSourceBlock } from './metadata-source.js';
import { formatMetadataValue, type MetadataInputValue } from './metadata-values.js';
import { applyEdits, type TextEdit } from './text-edit.js';
import { readTextInput, type TextInput } from './text-values.js';
import { InvalidWriteError, MetadataOccurrenceError, type RelatedConstruct } from './write-checks.js';
import type { MetadataGrouping, MetadataOccurrenceEdit, MetadataOccurrenceValue } from '../query/types.js';

const ACTIONS = ['set', 'remove', 'insert'] as const;
const GROUPINGS: readonly MetadataGrouping[] = ['preserve', 'array', 'repeat'];
const EDIT_FIELDS = ['action', 'block', 'key', 'occurrence', 'value', 'grouping', 'position'] as const;
const ACCEPTED: Readonly<Record<MetadataOccurrenceEdit['action'], readonly string[]>> = {
  set: ['action', 'block', 'key', 'occurrence', 'value', 'grouping'],
  remove: ['action', 'block', 'key', 'occurrence'],
  insert: ['action', 'block', 'key', 'value', 'grouping', 'position'],
};

function invalidEdit(field: string, detail: string): MetadataOccurrenceError {
  return new MetadataOccurrenceError(field, 'invalid-edit', detail);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** A text input by shape: a string, or an object with exactly one string field, `md` or `txt`. */
function isTextInputShape(value: unknown): value is TextInput {
  if (typeof value === 'string') return true;
  if (!isPlainObject(value)) return false;
  const keys = Object.keys(value);
  return keys.length === 1 && (keys[0] === 'md' || keys[0] === 'txt') && typeof value[keys[0]] === 'string';
}

function checkValueShape(value: unknown, field: string): void {
  const item = (input: unknown, path: string) => {
    if (typeof input !== 'boolean' && !isTextInputShape(input)) {
      throw invalidEdit(path, 'expected a string, an object with exactly one string field md or txt, or a Boolean');
    }
  };
  if (!Array.isArray(value)) return item(value, field);
  if (value.length === 0) throw invalidEdit(field, 'expected a value or a non-empty list of values');
  // Every index up to the length: a hole of a sparse list is a missing value, not a skipped one.
  for (let index = 0; index < value.length; index++) item(value[index], `${field}[${index}]`);
}

function checkAnchor(anchor: unknown, field: string): void {
  if (!isPlainObject(anchor)) throw invalidEdit(field, 'expected an attribute { key, occurrence }');
  for (const name of Object.keys(anchor)) {
    if (name !== 'key' && name !== 'occurrence') throw invalidEdit(`${field}.${name}`, 'unknown anchor field');
  }
  if (anchor.key === undefined) throw invalidEdit(`${field}.key`, 'required field is missing');
  if (typeof anchor.key !== 'string' || !isLikeC4Id(anchor.key)) {
    throw invalidEdit(`${field}.key`, 'expected a metadata key accepted by the LikeC4 Id rule');
  }
  if (anchor.occurrence === undefined) throw invalidEdit(`${field}.occurrence`, 'required field is missing');
  if (!isPositiveInteger(anchor.occurrence)) throw invalidEdit(`${field}.occurrence`, 'expected a positive integer');
}

/**
 * Step 1 of the validation order for the edit (lc4m-15.79 Errors): an
 * object, its `action` one of `set`, `remove` and `insert`, no unknown field
 * and no field the action does not accept, the required fields present,
 * `block` and `occurrence` positive integers, `key` a string, `value` a text
 * input, a Boolean or a non-empty list of them, `grouping` one of its values
 * and `position` exactly one of `before` and `after` with a valid anchor.
 *
 * @throws {MetadataOccurrenceError} `invalid-edit` on the field (`edit`, `edit.<field>`, `edit.value[i]`, `edit.position.before.key`, ...)
 */
export function checkOccurrenceEdit(edit: unknown, field = 'edit'): asserts edit is MetadataOccurrenceEdit {
  if (!isPlainObject(edit)) throw invalidEdit(field, 'expected an object with action, block and key');
  if (edit.action === undefined) throw invalidEdit(`${field}.action`, 'required field is missing');
  if (!(ACTIONS as readonly unknown[]).includes(edit.action)) {
    throw invalidEdit(`${field}.action`, `expected one of ${ACTIONS.join(', ')}, got ${JSON.stringify(edit.action)}`);
  }
  const action = edit.action as MetadataOccurrenceEdit['action'];
  for (const name of Object.keys(edit)) {
    if (!(EDIT_FIELDS as readonly string[]).includes(name)) throw invalidEdit(`${field}.${name}`, 'unknown edit field');
    if (!ACCEPTED[action].includes(name)) throw invalidEdit(`${field}.${name}`, `not accepted for ${action}`);
  }
  for (const name of action === 'remove' ? ['block', 'key'] : ['block', 'key', 'value']) {
    if (edit[name] === undefined) throw invalidEdit(`${field}.${name}`, 'required field is missing');
  }
  if (!isPositiveInteger(edit.block)) throw invalidEdit(`${field}.block`, 'expected a positive integer');
  if (typeof edit.key !== 'string') throw invalidEdit(`${field}.key`, 'expected a metadata key');
  if (edit.occurrence !== undefined && !isPositiveInteger(edit.occurrence)) {
    throw invalidEdit(`${field}.occurrence`, 'expected a positive integer');
  }
  if (edit.value !== undefined) checkValueShape(edit.value, `${field}.value`);
  if (edit.grouping !== undefined && !(GROUPINGS as readonly unknown[]).includes(edit.grouping)) {
    throw invalidEdit(`${field}.grouping`, `expected one of ${GROUPINGS.join(', ')}, got ${JSON.stringify(edit.grouping)}`);
  }
  if (edit.position !== undefined) {
    const position = edit.position;
    if (!isPlainObject(position)) throw invalidEdit(`${field}.position`, 'expected { before } or { after }');
    for (const name of Object.keys(position)) {
      if (name !== 'before' && name !== 'after') throw invalidEdit(`${field}.position.${name}`, 'unknown position field');
    }
    const given = (['before', 'after'] as const).filter((name) => position[name] !== undefined);
    if (given.length !== 1) throw invalidEdit(`${field}.position`, 'expected exactly one of before and after');
    checkAnchor(position[given[0]!], `${field}.position.${given[0]}`);
  }
}

/** The items of a value: the list, or the single value as one item. */
function valueItems(value: MetadataOccurrenceValue): Array<TextInput | boolean> {
  return Array.isArray(value) ? value : [value];
}

/** The decoded text of a text input, or undefined for a Boolean. */
function textOf(item: TextInput | boolean): string | undefined {
  return typeof item === 'boolean' ? undefined : readTextInput(item, '').value;
}

function isBlank(item: TextInput | boolean): boolean {
  const text = textOf(item);
  return text !== undefined && removeIndent(text) === '';
}

/**
 * Step 2 of the validation order (D15): the key by the LikeC4 Id rule, each
 * text item by the text-input validation of the released metadata writes,
 * Booleans passing as typed values, and a value whose items are all text and
 * all blank refused.  The fit of a Boolean or a blank item in the written
 * form is step 6 ({@link checkRepresentable}).
 *
 * @throws {MetadataOccurrenceError} `invalid-edit` on `edit.key`, `edit.value` or `edit.value[i]`
 */
export function checkOccurrenceValue(edit: MetadataOccurrenceEdit, field = 'edit'): void {
  if (!isLikeC4Id(edit.key)) throw invalidEdit(`${field}.key`, 'expected a metadata key accepted by the LikeC4 Id rule');
  if (edit.action === 'remove') return;
  const list = Array.isArray(edit.value);
  const items = valueItems(edit.value);
  items.forEach((item, index) => {
    if (typeof item === 'boolean') return;
    try {
      readTextInput(item, list ? `${field}.value[${index}]` : `${field}.value`);
    } catch (error) {
      if (error instanceof InvalidWriteError) throw invalidEdit(error.field, error.detail);
      throw error;
    }
  });
  if (items.every(isBlank)) {
    throw invalidEdit(`${field}.value`, 'at least one text value must remain after trimming for LikeC4 to read the metadata key');
  }
}

/** The source range of `offset`..`end` of `text`, line and column 0-based. */
function rangeIn(text: string, offset: number, end: number): SourceRange {
  const before = text.slice(0, offset);
  const lineStart = before.search(/[^\r\n]*$/);
  return { offset, end, line: (before.match(/\r\n|\r|\n/g) ?? []).length, column: offset - lineStart };
}

function related(file: string, text: string, ranges: ReadonlyArray<{ offset: number; end: number }>, construct: 'metadata-block' | 'metadata-attribute'): RelatedConstruct[] {
  return ranges.map(({ offset, end }) => {
    const range = rangeIn(text, offset, end);
    return { file, line: range.line + 1, column: range.column + 1, range, construct };
  });
}

/** What an occurrence edit addresses in the owner's metadata source (step 5). */
export interface OccurrenceAddress {
  /** The addressed block. */
  readonly block: MetadataSourceBlock;
  /** Every attribute of the key in the block, in source order. */
  readonly occurrences: readonly MetadataSourceAttribute[];
  /** The attributes `set` or `remove` replace: the addressed occurrence, or every occurrence. */
  readonly targets: readonly MetadataSourceAttribute[];
  /** For an `insert` with a position: the anchor and the side the new attributes go. */
  readonly anchor?: { readonly attribute: MetadataSourceAttribute; readonly side: 'before' | 'after' };
}

/**
 * Step 5 of the validation order: the 1-based block among the blocks of the
 * owner's own body, the key in it and the 1-based occurrence among the
 * attributes with that key (ИНВ-5), or the anchor of an `insert`.
 *
 * @param blocks - The metadata source of the owner's body (an instance without its own block has none)
 * @throws {MetadataOccurrenceError} `block-out-of-range` on `edit.block` (the blocks as related),
 *   `key-not-found` on `edit.key`, `occurrence-out-of-range` on `edit.occurrence` (the key's
 *   occurrences as related), `position-not-found` on `edit.position` (the block's attributes as related)
 */
export function resolveOccurrenceAddress(
  fullText: string, file: string, blocks: readonly MetadataSourceBlock[], edit: MetadataOccurrenceEdit, field = 'edit',
): OccurrenceAddress {
  const block = blocks[edit.block - 1];
  if (!block) {
    throw new MetadataOccurrenceError(`${field}.block`, 'block-out-of-range',
      blocks.length === 0 ? 'the owner has no metadata block' : `the owner has ${blocks.length} metadata block${blocks.length === 1 ? '' : 's'}`,
      related(file, fullText, blocks, 'metadata-block'));
  }
  const occurrences = block.attributes.filter((attribute) => attribute.key === edit.key);
  if (edit.action === 'insert') {
    const position = edit.position;
    if (!position) return { block, occurrences, targets: [] };
    const side = position.before ? 'before' : 'after';
    const { key, occurrence } = (position.before ?? position.after)!;
    const attribute = block.attributes.filter((candidate) => candidate.key === key)[occurrence - 1];
    if (!attribute) {
      throw new MetadataOccurrenceError(`${field}.position`, 'position-not-found',
        `block ${edit.block} has no occurrence ${occurrence} of '${key}'`, related(file, fullText, block.attributes, 'metadata-attribute'));
    }
    return { block, occurrences, targets: [], anchor: { attribute, side } };
  }
  if (occurrences.length === 0) {
    throw new MetadataOccurrenceError(`${field}.key`, 'key-not-found', `block ${edit.block} has no attribute '${edit.key}'`);
  }
  if (edit.occurrence === undefined) return { block, occurrences, targets: occurrences };
  const target = occurrences[edit.occurrence - 1];
  if (!target) {
    throw new MetadataOccurrenceError(`${field}.occurrence`, 'occurrence-out-of-range',
      `block ${edit.block} has ${occurrences.length} occurrence${occurrences.length === 1 ? '' : 's'} of '${edit.key}'`,
      related(file, fullText, occurrences, 'metadata-attribute'));
  }
  return { block, occurrences, targets: [target] };
}

/** How the edit writes its value: the form of one attribute, or one attribute per value. */
type WrittenForm = { readonly kind: 'text' | 'boolean' | 'array' } | { readonly kind: 'repeat' };

function notRepresentable(field: string, detail: string): MetadataOccurrenceError {
  return new MetadataOccurrenceError(field, 'not-representable', detail);
}

/** A list written as one array literal holds no Boolean: refused at the first one. */
function checkArrayItems(items: ReadonlyArray<TextInput | boolean>, field: string): void {
  const index = items.findIndex((item) => typeof item === 'boolean');
  if (index >= 0) throw notRepresentable(`${field}.value[${index}]`, 'an array literal holds text only: a Boolean is never written as text');
}

/**
 * Step 6 of the validation order: the written form of `set` and `insert`
 * (the grouping table of US-6 and US-8) and whether the value fits it.
 *
 * @throws {MetadataOccurrenceError} `grouping-required` on `edit.grouping`, `not-representable`
 *   on `edit.value` or on `edit.value[i]` (the first such index)
 */
export function checkRepresentable(address: OccurrenceAddress, edit: MetadataOccurrenceEdit, field = 'edit'): WrittenForm {
  if (edit.action === 'remove') throw new Error('Internal error: a remove has no written form');
  const grouping = edit.grouping ?? 'preserve';
  const value = edit.value;
  const list = Array.isArray(value);
  const items = valueItems(value);
  if (grouping === 'array') {
    if (!list && typeof value === 'boolean') throw notRepresentable(`${field}.value`, 'an array literal holds text only: a Boolean is never written as text');
    checkArrayItems(items, field);
    return { kind: 'array' };
  }
  if (grouping === 'repeat') {
    if (list) {
      const index = items.findIndex(isBlank);
      if (index >= 0) throw notRepresentable(`${field}.value[${index}]`, 'LikeC4 would drop an attribute with blank text');
    }
    return { kind: 'repeat' };
  }
  if (edit.action === 'insert') {
    if (list) {
      checkArrayItems(items, field);
      return { kind: 'array' };
    }
    return { kind: typeof value === 'boolean' ? 'boolean' : 'text' };
  }
  if (edit.occurrence === undefined && address.occurrences.length > 1) {
    throw new MetadataOccurrenceError(`${field}.grouping`, 'grouping-required',
      `'${edit.key}' has ${address.occurrences.length} occurrences in block ${edit.block}: give an occurrence, or grouping array or repeat`);
  }
  const slot = address.targets[0]!.written?.form;
  if (slot === undefined) throw new Error('Internal error: a metadata attribute without a written value');
  if (slot === 'array') {
    if (!list && typeof value === 'boolean') throw notRepresentable(`${field}.value`, 'the attribute holds an array of text: a Boolean is never written as text');
    checkArrayItems(items, field);
    return { kind: 'array' };
  }
  if (list) throw notRepresentable(`${field}.value`, `the attribute holds one ${slot === 'boolean' ? 'Boolean' : 'text'}: a list is written as an array`);
  if (slot === 'boolean' && typeof value !== 'boolean') throw notRepresentable(`${field}.value`, 'the attribute holds a Boolean: text is never written as a Boolean');
  if (slot === 'text' && typeof value === 'boolean') throw notRepresentable(`${field}.value`, 'the attribute holds text: a Boolean is never written as text');
  return { kind: slot };
}

/** The value one attribute of `form` is written with: an array form takes the value as a list. */
function attributeValue(value: MetadataOccurrenceValue, form: WrittenForm): MetadataInputValue {
  if (form.kind === 'array') return valueItems(value) as TextInput[];
  return value as TextInput | boolean;
}

/** The indentation an attribute's value is rendered at: its own line's, else its line's. */
function attributeIndent(fullText: string, attribute: { offset: number }): string {
  return ownLineIndent(fullText, attribute.offset) ?? lineIndentOf(fullText, lineStartOffset(fullText, attribute.offset));
}

/**
 * The text of a new attribute: the key, the value rendered at `indent`, and
 * the separators of `separators` (an attribute in `fullText` whose place the
 * new one takes) as written: its `:` and `;` with the spaces and tabs around
 * them.  A gap holding a comment or a line break gets the default spacing:
 * its comment stays with the attribute it belongs to (US-2).  Without
 * `separators` the defaults: one space after the key.
 */
function attributeText(
  key: string, value: MetadataInputValue, indent: string, field: string,
  separators?: { readonly fullText: string; readonly attribute: MetadataSourceAttribute },
): string {
  const rendered = formatMetadataValue(value, indent, field);
  if (!separators) return `${key} ${rendered}`;
  const { fullText, attribute } = separators;
  const gap = (offset: number, end: number | undefined, fallback: string) => {
    const text = end === undefined ? undefined : fullText.slice(offset, end);
    return text !== undefined && /^[ \t]*$/.test(text) ? text : fallback;
  };
  const keyEnd = attribute.offset + attribute.key.length;
  const lead = attribute.colon
    ? `${gap(keyEnd, attribute.colon.offset, '')}:${gap(attribute.colon.end, attribute.value?.offset, ' ')}`
    : gap(keyEnd, attribute.value?.offset, ' ');
  const tail = attribute.semicolon && attribute.value ? `${gap(attribute.value.end, attribute.semicolon.offset, '')};`
    : attribute.semicolon ? ';' : '';
  return `${key}${lead}${rendered}${tail}`;
}

/** Field of item `index` of the value: `edit.value[i]` for a list, else `edit.value`. */
function itemField(edit: MetadataOccurrenceEdit, index: number, field: string): string {
  return Array.isArray(edit.value) ? `${field}.value[${index}]` : `${field}.value`;
}

/** Text refusals of a rendering, as `invalid-edit` (the existing metadata validation). */
function rendered<T>(render: () => T): T {
  try {
    return render();
  } catch (error) {
    if (error instanceof InvalidWriteError && !(error instanceof MetadataOccurrenceError)) throw invalidEdit(error.field, error.detail);
    throw error;
  }
}

function removal(owners: readonly OwnedComment<MetadataCommentOwner>[], block: MetadataSourceBlock, attribute: MetadataSourceAttribute): PropertyRemoval {
  return { offset: attribute.offset, end: attribute.end, kept: attributeKeptComments(owners, attribute), enclosing: { open: block.open, close: block.close } };
}

/** The end of `attribute` with its trailing comments: where text placed after it goes. */
function endWithTrailing(owners: readonly OwnedComment<MetadataCommentOwner>[], attribute: MetadataSourceAttribute): number {
  return owners.reduce((end, { owner, end: commentEnd }) =>
    owner.level === 'attribute' && owner.role === 'trailing' && owner.attribute === attribute ? Math.max(end, commentEnd) : end, attribute.end);
}

/**
 * The edit that places `entries` (complete attribute texts) right after or
 * before `anchor` in `block`.
 *
 * In a block laid out over several lines (its `{` and `}` on different
 * lines) the entries go on lines of their own (US-8) wherever that leaves
 * every attribute next to the same neighbours on its line: above an anchor
 * that starts its line, below one that ends it (after its trailing
 * comments, which stay with it, ИНВ-9), and also when the anchor shares its
 * line only with the block's `{` (before it: the anchor then starts the next
 * line) or with the block's `}` (after it: the `}` follows the last new
 * entry).  Next to an anchor that shares its line with another attribute,
 * and in a one-line block, the entries go on the anchor's line next to it,
 * so that no two attributes are parted and the new ones keep their place
 * among the occurrences.
 *
 * @param entryIndent - Indentation of an entry on a line of its own when the anchor has none
 */
function placedEdit(
  fullText: string,
  owners: readonly OwnedComment<MetadataCommentOwner>[],
  block: MetadataSourceBlock,
  anchor: MetadataSourceAttribute,
  side: 'before' | 'after',
  entries: readonly string[],
  entryIndent: string,
): TextEdit {
  const indent = ownLineIndent(fullText, anchor.offset);
  const multiLine = fullText.slice(block.open, block.close).includes('\n');
  const ownLines = (at: string) => entries.map((entry) => `\n${at}${entry}`).join('');
  if (side === 'before') {
    const lineStart = lineStartOffset(fullText, anchor.offset);
    if (indent !== undefined && block.open < lineStart) {
      return { offset: lineStart, end: lineStart, newText: entries.map((entry) => `${indent}${entry}\n`).join('') };
    }
    if (multiLine && /^[ \t]*$/.test(fullText.slice(block.open + 1, anchor.offset))) {
      return { offset: block.open + 1, end: anchor.offset, newText: `${ownLines(entryIndent)}\n${entryIndent}` };
    }
    // One space parts the new text from a preceding token only where the two would lex as one.
    const left = joinsIdentifier(fullText[anchor.offset - 1], entries[0]![0]) ? ' ' : '';
    return { offset: anchor.offset, end: anchor.offset, newText: left + entries.map((entry) => `${entry} `).join('') };
  }
  const after = endWithTrailing(owners, anchor);
  const lineEnd = lineEndOutside(fullText, after, owners.map(({ offset, end }) => ({ offset, end })));
  const rest = fullText.slice(after, lineEnd);
  if (/^[ \t]*$/.test(rest) && lineEnd < block.close) {
    return { offset: lineEnd, end: lineEnd, newText: ownLines(indent ?? entryIndent) };
  }
  if (multiLine && /^[ \t]*$/.test(fullText.slice(after, block.close))) {
    return { offset: after, end: after, newText: ownLines(indent ?? entryIndent) };
  }
  // A following token touching the anchor (`a'x'b'y'`) is parted from the new text only where they would lex as one.
  const right = joinsIdentifier(entries.at(-1)!.at(-1), fullText[after]) ? ' ' : '';
  return { offset: after, end: after, newText: entries.map((entry) => ` ${entry}`).join('') + right };
}

/** `edits`, or none when they leave the text as it is (a no-op). */
function unlessNoOp(fullText: string, edits: TextEdit[]): TextEdit[] {
  return applyEdits(fullText, edits) === fullText ? [] : edits;
}

/**
 * The edits of `set` (US-6): the addressed occurrence, or every occurrence
 * of the key in the block as one group written at the first occurrence's
 * position, the others removed with their comments kept (ИНВ-2).
 *
 * - One attribute (`preserve`, `array`): the first target's value is
 *   rewritten in place (matched array positions keep their written form,
 *   US-1); its separators and trailing comment stay.
 * - `repeat`: one attribute per value.  Targets that are already consecutive
 *   are rewritten in place by index; values past them follow the last one,
 *   surplus targets are removed.  Scattered targets are gathered: the first
 *   is rewritten, the others removed, and the further values follow the
 *   first with the written separators of the replaced attribute at their index, else
 *   the defaults.
 *
 * Text equal to the current text gives no edit.
 */
export function setOccurrenceEdits(
  fullText: string, blocks: readonly MetadataSourceBlock[], address: OccurrenceAddress, edit: MetadataOccurrenceEdit, form: WrittenForm, field = 'edit',
): TextEdit[] {
  if (edit.action !== 'set') throw new Error('Internal error: not a set');
  const owners = metadataCommentOwners(fullText, blocks);
  const { block, targets } = address;
  const rewrite = (attribute: MetadataSourceAttribute, value: MetadataInputValue, valueField: string, followedBy?: string) =>
    rendered(() => rewriteAttributeValueEdits(fullText, attribute, value, { indent: attributeIndent(fullText, attribute), field: valueField, owners, followedBy }));

  const edits: TextEdit[] = [];
  const removed: MetadataSourceAttribute[] = [];
  if (form.kind !== 'repeat') {
    edits.push(...rewrite(targets[0]!, attributeValue(edit.value, form), `${field}.value`));
    removed.push(...targets.slice(1));
  } else {
    const items = valueItems(edit.value);
    const positions = targets.map((target) => block.attributes.indexOf(target));
    const consecutive = positions.every((position, index) => index === 0 || position === positions[index - 1]! + 1);
    const kept = consecutive ? Math.min(items.length, targets.length) : 1;
    // The last rewritten attribute is followed by the placed values, which start with their separator.
    for (let index = 0; index < kept; index++) {
      const followedBy = index === kept - 1 && items.length > kept ? ' ' : undefined;
      edits.push(...rewrite(targets[index]!, items[index]!, itemField(edit, index, field), followedBy));
    }
    removed.push(...targets.slice(kept));
    if (items.length > kept) {
      const last = targets[kept - 1]!;
      const indent = attributeIndent(fullText, last);
      const entries = items.slice(kept).map((item, offset) =>
        rendered(() => attributeText(edit.key, item, indent, itemField(edit, kept + offset, field),
          targets[kept + offset] && { fullText, attribute: targets[kept + offset]! })));
      edits.push(placedEdit(fullText, owners, block, last, 'after', entries, indent));
    }
  }
  edits.push(...propertyRemovalEdits(fullText, removed.map((attribute) => removal(owners, block, attribute)), edits));
  return unlessNoOp(fullText, edits);
}

/**
 * The edits of `remove` (US-7): the addressed occurrence, or every
 * occurrence of the key in the block, each with the comments it owns kept
 * (ИНВ-2).  The block stays even when emptied, the first one included.
 */
export function removeOccurrenceEdits(fullText: string, blocks: readonly MetadataSourceBlock[], address: OccurrenceAddress): TextEdit[] {
  const owners = metadataCommentOwners(fullText, blocks);
  return propertyRemovalEdits(fullText, address.targets.map((attribute) => removal(owners, address.block, attribute)));
}

/**
 * The edits of `insert` (US-8): the attributes of the key, one for `text`,
 * `boolean` and `array`, one per value for `repeat`, with the default
 * separators.  Without a position they go at the end of the block as the
 * existing addition of a key places them (`layout`, from `blockEntryLayout`
 * over the block's attributes): on their own lines in a block laid out over
 * several lines, on the line of a one-line block.  With a position they go
 * right before or after the anchor (see {@link placedEdit}).
 */
export function insertOccurrenceEdits(
  fullText: string, blocks: readonly MetadataSourceBlock[], address: OccurrenceAddress, edit: MetadataOccurrenceEdit,
  form: WrittenForm, layout: BlockEntryLayout, field = 'edit',
): TextEdit[] {
  if (edit.action !== 'insert') throw new Error('Internal error: not an insert');
  const owners = metadataCommentOwners(fullText, blocks);
  // The indentation the entries are rendered at: where they go on lines of their own, else the anchor's line.
  const anchor = address.anchor?.attribute;
  const multiLine = fullText.slice(address.block.open, address.block.close).includes('\n');
  const indent = !anchor ? layout.indent
    : ownLineIndent(fullText, anchor.offset) ?? (multiLine ? layout.indent : attributeIndent(fullText, anchor));
  const entries = form.kind === 'repeat'
    ? valueItems(edit.value).map((item, index) => rendered(() => attributeText(edit.key, item, indent, itemField(edit, index, field))))
    : [rendered(() => attributeText(edit.key, attributeValue(edit.value, form), indent, `${field}.value`))];
  if (!address.anchor) return [layout.append(entries)];
  return [placedEdit(fullText, owners, address.block, address.anchor.attribute, address.anchor.side, entries, layout.indent)];
}
