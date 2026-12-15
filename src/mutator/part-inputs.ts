/**
 * The input shape checks of the rule part writes (items, targets, their
 * patches): one definition of the form of every new input and of the field
 * it is rejected on, shared by the SDK methods and, through `formChecks`,
 * by the `apply` validator and the CLI, so that all three report the same
 * field path (INV-5).  They run before any container is selected and
 * before the editable check (INV-7), touch no address and no file, and
 * throw {@link InvalidWriteError} on the exact field.
 *
 * Composite addresses (a rule or list address plus `item` / `target`) are
 * checked as one input: the outer projection by the rules of its kind and
 * the nested part separately, because the released address checks reject
 * a foreign key.
 */
import type { BlockAddress, BlockType } from '../query/types.js';
import type { ElementStyle, RelationshipStyle } from './codegen.js';
import { readTextInput } from './text-values.js';
import { InvalidWriteError } from './write-checks.js';

/** A value for a message: its JSON text, or a description of a value JSON cannot write. */
function quote(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'symbol' || typeof value === 'function') return `a ${typeof value}`;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return Array.isArray(value) ? 'an array that cannot be written as JSON' : 'an object that cannot be written as JSON';
  }
}

type Fields = Record<string, unknown>;

/** Whether `value` is an object input (not `null`, not an array). */
function isObject(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether `value` is a 0-based position: an integer from 0. */
function isIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Whether `value` is a list of positions: an array whose every slot, a hole
 * of a sparse array included (which `every` would skip), is an index.
 */
function isIndexPath(value: unknown): value is number[] {
  if (!Array.isArray(value)) return false;
  for (let i = 0; i < value.length; i++) if (!isIndex(value[i])) return false;
  return true;
}

/** Reject the first key of `value` outside `allowed` on `<field>.<key>`. */
function rejectUnknownKeys(value: Fields, allowed: readonly string[], field: string, what: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      throw new InvalidWriteError(`${field}.${key}`, `unknown field of ${what}; expected ${allowed.join(', ')}`);
    }
  }
}

/** `value[key]`, when given, must be a string (`<field>.<key>`). */
function optionalString(value: Fields, key: string, field: string): void {
  if (value[key] !== undefined && typeof value[key] !== 'string') {
    throw new InvalidWriteError(`${field}.${key}`, `expected a string, got ${quote(value[key])}`);
  }
}

/** `value.index` must be a 0-based position (`<field>.index`), missing included. */
function requireIndex(value: Fields, field: string): void {
  if (!isIndex(value.index)) {
    throw new InvalidWriteError(
      `${field}.index`,
      value.index === undefined ? 'required index is missing' : `expected an integer from 0, got ${quote(value.index)}`,
    );
  }
}

const PART_ADDRESS_KEYS = ['index', 'text'] as const;

/**
 * An address `{ index, text? }` of a list position: a part of a rule (`item`,
 * `target`, `before`), a shared style of a `views` block (`style`), a rule of
 * a global group, a style of a style group (`at`).
 *
 * @throws {InvalidWriteError} on `field` (not an object), `<field>.<key>` (an
 *   unknown key), `<field>.index` (missing, not an integer from 0) or
 *   `<field>.text` (not a string)
 */
export function partAddressShape(value: unknown, field: string): void {
  if (!isObject(value)) throw new InvalidWriteError(field, `expected an address { index, text? }, got ${quote(value)}`);
  rejectUnknownKeys(value, PART_ADDRESS_KEYS, field, 'an address { index, text? }');
  requireIndex(value, field);
  optionalString(value, 'text', field);
}

const RULE_ADDRESS_KEYS = ['index', 'path', 'text'] as const;

/**
 * A view rule address `{ index?, path?, text? }` (D178): an index or a path
 * (or both), `index` an integer from 0, `path` a non-empty list of integers
 * from 0, `text` a string.
 *
 * @throws {InvalidWriteError} on `field`, `<field>.<key>` (an unknown key),
 *   `<field>.index` (neither index nor path, a bad index), `<field>.path` or
 *   `<field>.text`
 */
export function ruleAddressShape(value: unknown, field: string): void {
  if (!isObject(value)) throw new InvalidWriteError(field, `expected a rule address { index?, path?, text? }, got ${quote(value)}`);
  rejectUnknownKeys(value, RULE_ADDRESS_KEYS, field, 'a rule address { index?, path?, text? }');
  checkRuleAddressFields(value, field);
}

function checkRuleAddressFields(value: Fields, field: string): void {
  const { index, path } = value;
  if (index === undefined && path === undefined) throw new InvalidWriteError(`${field}.index`, 'required rule index or path is missing');
  if (index !== undefined && !isIndex(index)) throw new InvalidWriteError(`${field}.index`, `expected an integer from 0, got ${quote(index)}`);
  if (path !== undefined && !(isIndexPath(path) && path.length > 0)) {
    throw new InvalidWriteError(`${field}.path`, `${quote(path)} is not a rule path: expected [i], [i, j], … with integers from 0`);
  }
  optionalString(value, 'text', field);
}

/** The global definition types whose target list an address selects. */
export type GlobalTargetType = 'style' | 'styleGroup';

/**
 * The target list `at` of a global definition of `type`: `{}` for a global
 * style, which is one list (any key is rejected on `field`); `{ index,
 * text? }`, the style within the group, for a style group.
 *
 * @throws {InvalidWriteError} on `field`, `<field>.<key>`, `<field>.index` or `<field>.text`
 */
export function globalTargetListShape(type: GlobalTargetType, value: unknown, field: string): void {
  if (type === 'styleGroup') {
    if (!isObject(value)) throw new InvalidWriteError(field, `expected the style of the style group { index, text? }, got ${quote(value)}`);
    rejectUnknownKeys(value, PART_ADDRESS_KEYS, field, 'the style of a style group { index, text? }');
    requireIndex(value, field);
    optionalString(value, 'text', field);
    return;
  }
  if (!isObject(value) || Object.keys(value).length > 0) {
    throw new InvalidWriteError(field, `a global style is one target list, addressed by {}; got ${quote(value)}`);
  }
}

/** The kind of the outer address of a composite address. */
export type OuterAddressKind =
  /** A view rule `{ index?, path?, text? }` */
  | 'viewRule'
  /** A shared style of a `views` block or a rule of a global group `{ index, text? }` */
  | 'indexed'
  /** The target list of a global definition, by its type (see {@link globalTargetListShape}) */
  | GlobalTargetType;

/**
 * A composite address: the outer address of `outer` plus the nested part
 * `{ index, text? }` under `partKey` — `address` with `item` (view and
 * global item writes) or with `target` (view rule, `views`-block style and
 * global target writes).  The outer projection (the object without
 * `partKey`) is checked by the rules of its kind; the part on
 * `<field>.<partKey>`.
 *
 * @throws {InvalidWriteError} on `field` (not an object; for a global style,
 *   a key of an outer address — `index`, `path`, `text`), `<field>.<key>`
 *   (an unknown key, checked first), the outer
 *   fields (`<field>.index`, `<field>.path`, `<field>.text`), or
 *   `<field>.<partKey>`, `<field>.<partKey>.index`, `<field>.<partKey>.text`
 */
export function compositeAddressShape(value: unknown, field: string, outer: OuterAddressKind, partKey: 'item' | 'target'): void {
  if (!isObject(value)) throw new InvalidWriteError(field, `expected an address with ${partKey} { index, text? }, got ${quote(value)}`);
  const { [partKey]: part, ...projection } = value;
  switch (outer) {
    case 'viewRule':
      rejectUnknownKeys(value, [...RULE_ADDRESS_KEYS, partKey], field, `a rule address with ${partKey}`);
      checkRuleAddressFields(projection, field);
      break;
    case 'indexed':
    case 'styleGroup':
      rejectUnknownKeys(value, [...PART_ADDRESS_KEYS, partKey], field, `an address { index, text?, ${partKey} }`);
      requireIndex(projection, field);
      optionalString(projection, 'text', field);
      break;
    case 'style':
      // A key no outer address has is unknown; a key of an outer address is one a global style does not take.
      for (const key of Object.keys(projection)) {
        if (!(RULE_ADDRESS_KEYS as readonly string[]).includes(key)) {
          throw new InvalidWriteError(`${field}.${key}`, `unknown field of the address of a global style; expected ${partKey}`);
        }
      }
      if (Object.keys(projection).length > 0) {
        throw new InvalidWriteError(field, `a global style is one target list: its address holds only ${partKey}; got ${quote(value)}`);
      }
      break;
  }
  if (part === undefined) throw new InvalidWriteError(`${field}.${partKey}`, `required ${partKey} address { index, text? } is missing`);
  partAddressShape(part, `${field}.${partKey}`);
}

const BLOCK_ADDRESS_KEYS = ['file', 'index'] as const;

/** The five top-level block types, in the order messages list them. */
export const BLOCK_TYPES: readonly BlockType[] = ['specification', 'model', 'deployment', 'views', 'global'];

/**
 * A block address `{ file, index }` (D1): `file` a string, `index` an
 * integer from 0 — checked before any file is looked at.
 *
 * @param what - The address as messages name it
 * @throws {InvalidWriteError} on `field`, `<field>.<key>`, `<field>.file` or `<field>.index`
 */
export function blockAddressShape(value: unknown, field = 'block', what = 'a block address { file, index }'): asserts value is BlockAddress {
  if (!isObject(value)) throw new InvalidWriteError(field, `expected ${what}, got ${quote(value)}`);
  rejectUnknownKeys(value, BLOCK_ADDRESS_KEYS, field, what);
  if (typeof value.file !== 'string') {
    throw new InvalidWriteError(`${field}.file`, value.file === undefined ? 'required file is missing' : `expected a file name, got ${quote(value.file)}`);
  }
  requireIndex(value, field);
}

/**
 * A `views` block address `{ file, index }` (P11): `file` a string, `index`
 * an integer from 0 — checked before `viewsBlockAt` looks at any file.
 *
 * @throws {InvalidWriteError} on `field`, `<field>.<key>`, `<field>.file` or `<field>.index`
 */
export function viewsBlockAddressShape(value: unknown, field = 'block'): void {
  blockAddressShape(value, field, 'a views block address { file, index }');
}

/**
 * A block type: one of `specification`, `model`, `deployment`, `views`, `global`.
 *
 * @throws {InvalidWriteError} on `field` for another value
 */
export function blockTypeShape(value: unknown, field = 'type'): asserts value is BlockType {
  if (typeof value !== 'string' || !(BLOCK_TYPES as readonly string[]).includes(value)) {
    throw new InvalidWriteError(field, `expected one of ${BLOCK_TYPES.join(', ')}, got ${quote(value)}`);
  }
}

/** The global definition types of each family of rule part writes. */
const GLOBAL_TYPES = {
  item: ['predicateGroup', 'dynamicPredicateGroup'],
  target: ['style', 'styleGroup'],
} as const;

/**
 * The global `type` of an item write (`predicateGroup`,
 * `dynamicPredicateGroup`) or of a target write (`style`, `styleGroup`).
 *
 * @throws {InvalidWriteError} on `field` for another value
 */
export function globalTypeShape(value: unknown, family: 'item', field?: string): asserts value is 'predicateGroup' | 'dynamicPredicateGroup';
export function globalTypeShape(value: unknown, family: 'target', field?: string): asserts value is GlobalTargetType;
export function globalTypeShape(value: unknown, family: 'item' | 'target', field = 'type'): void {
  const types: readonly string[] = GLOBAL_TYPES[family];
  if (typeof value !== 'string' || !types.includes(value)) {
    throw new InvalidWriteError(field, `${quote(value)} is not a definition type with ${family}s: expected one of ${types.join(', ')}`);
  }
}

/**
 * The name of a global definition: a non-empty string.
 *
 * @throws {InvalidWriteError} on `field` for another value
 */
export function globalNameShape(value: unknown, field = 'name'): asserts value is string {
  if (typeof value !== 'string' || value === '') throw new InvalidWriteError(field, `expected the name of a definition, a non-empty string, got ${quote(value)}`);
}

/**
 * The text of a new predicate item: a string.
 *
 * @throws {InvalidWriteError} on `field` for another value
 */
export function itemTextShape(value: unknown, field = 'item'): asserts value is string {
  if (typeof value !== 'string') throw new InvalidWriteError(field, `expected the text of one predicate item, got ${quote(value)}`);
}

/**
 * The text of a written target of a target list: a string.
 *
 * @throws {InvalidWriteError} on `field` for another value
 */
export function targetTextShape(value: unknown, field = 'target'): asserts value is string {
  if (typeof value !== 'string') throw new InvalidWriteError(field, `expected the text of one target, got ${quote(value)}`);
}

const ITEM_PATCH_KEYS = ['expression', 'where', 'with'] as const;

/**
 * An item patch `{ expression?, where?, with? }`: at least one part,
 * `expression` a string, `where` a {@link wherePatchShape}, `with` a
 * {@link withPatchShape}.
 *
 * @throws {InvalidWriteError} on `field` (not an object, no part),
 *   `<field>.<key>`, `<field>.expression`, or the fields of `where` and `with`
 */
export function itemPatchShape(value: unknown, field = 'patch'): void {
  if (!isObject(value)) throw new InvalidWriteError(field, `expected an item patch { expression?, where?, with? }, got ${quote(value)}`);
  rejectUnknownKeys(value, ITEM_PATCH_KEYS, field, 'an item patch');
  if (ITEM_PATCH_KEYS.every((key) => value[key] === undefined)) {
    throw new InvalidWriteError(field, 'an item patch needs expression, where or with');
  }
  if (value.expression !== undefined && typeof value.expression !== 'string') {
    throw new InvalidWriteError(`${field}.expression`, `expected an expression text, got ${quote(value.expression)}`);
  }
  if (value.where !== undefined) wherePatchShape(value.where, `${field}.where`);
  if (value.with !== undefined) withPatchShape(value.with, `${field}.with`);
}

/** The node edit forms of a `where` patch, each recognised by the key named first after `at`. */
const WHERE_FORMS = [
  { key: 'replace', keys: ['at', 'replace'] },
  { key: 'remove', keys: ['at', 'remove'] },
  { key: 'add', keys: ['at', 'add', 'operator', 'position'] },
  { key: 'at', keys: ['at', 'operator', 'value'] },
] as const;

const WHERE_SHAPES =
  'a condition text, null, { at, replace }, { at, remove: true }, { at, add, operator, position } or { at, operator?, value? }';

const LEAF_OPERATORS: readonly unknown[] = ['=', '!=', 'is', 'is not'];

/**
 * A `where` patch: a condition text or `null`, or exactly one node edit —
 * `{ at, replace }`, `{ at, remove: true }`, `{ at, add, operator, position }`
 * or `{ at, operator?, value? }` (a leaf, with at least one of the two).  A
 * form is recognised by its keys; a value of a recognised form is rejected
 * on its own field, a shape that is none of the forms on `field`.
 *
 * @throws {InvalidWriteError} on `field`, `<field>.at`, `<field>.replace`,
 *   `<field>.add`, `<field>.operator`, `<field>.position` or `<field>.value`
 */
export function wherePatchShape(value: unknown, field: string): void {
  if (value === null || typeof value === 'string') return;
  const form = isObject(value) ? WHERE_FORMS.find(({ key }) => key in value) : undefined;
  if (!isObject(value) || !form || !Object.keys(value).every((key) => (form.keys as readonly string[]).includes(key)) ||
      (form.key === 'remove' && value.remove !== true)) {
    throw new InvalidWriteError(field, `expected ${WHERE_SHAPES}, got ${quote(value)}`);
  }
  if (!isIndexPath(value.at)) {
    throw new InvalidWriteError(`${field}.at`, `${quote(value.at)} is not a condition path: expected [], [i], [i, j], … with integers from 0`);
  }
  switch (form.key) {
    case 'replace':
      if (typeof value.replace !== 'string') throw new InvalidWriteError(`${field}.replace`, `expected a condition text, got ${quote(value.replace)}`);
      return;
    case 'remove':
      return;
    case 'add':
      if (typeof value.add !== 'string') throw new InvalidWriteError(`${field}.add`, `expected a condition text, got ${quote(value.add)}`);
      if (value.operator !== 'and' && value.operator !== 'or') {
        throw new InvalidWriteError(`${field}.operator`, `expected 'and' or 'or', got ${quote(value.operator)}`);
      }
      if (value.position !== 'before' && value.position !== 'after') {
        throw new InvalidWriteError(`${field}.position`, `expected 'before' or 'after', got ${quote(value.position)}`);
      }
      return;
    case 'at': {
      const { operator, value: leaf } = value;
      if (operator === undefined && leaf === undefined) throw new InvalidWriteError(field, 'a leaf patch needs operator or value');
      if (operator !== undefined && operator !== null && !LEAF_OPERATORS.includes(operator)) {
        throw new InvalidWriteError(`${field}.operator`, `expected '=', '!=', 'is', 'is not' or null, got ${quote(operator)}`);
      }
      if (leaf !== undefined && leaf !== null && typeof leaf !== 'string' && typeof leaf !== 'boolean') {
        throw new InvalidWriteError(`${field}.value`, `expected a name, a string, a boolean or null, got ${quote(leaf)}`);
      }
      return;
    }
  }
}

const WITH_TEXT_KEYS = ['title', 'description', 'technology', 'notes', 'notation'] as const;
const WITH_KEYS = [...WITH_TEXT_KEYS, 'navigateTo', 'multiple', 'style'] as const;

/** Every style field an item's `with` may write: the element and the relationship style fields. */
const WITH_STYLE_FIELDS = Object.keys({
  shape: true,
  color: true,
  icon: true,
  opacity: true,
  border: true,
  multiple: true,
  size: true,
  sizing: true,
  padding: true,
  textSize: true,
  iconPosition: true,
  iconColor: true,
  iconSize: true,
  line: true,
  head: true,
  tail: true,
} satisfies Record<keyof ElementStyle | keyof RelationshipStyle, true>);

/**
 * A `with` patch: a non-empty object of the item's properties, each a value
 * or `null` — `title`, `description`, `technology`, `notes`, `notation` a
 * text input, `navigateTo` a string, `multiple` a boolean, `style` a
 * non-empty object of style fields, each a string (`multiple` a boolean) or
 * `null`.  Whether a field applies to the item and whether its value is
 * valid at the place is checked when the write is planned.
 *
 * @throws {InvalidWriteError} on `field` (not an object, empty),
 *   `<field>.<key>`, `<field>.style` (not an object, empty) or
 *   `<field>.style.<key>`
 */
export function withPatchShape(value: unknown, field: string): void {
  if (!isObject(value)) throw new InvalidWriteError(field, `expected an object of with properties, got ${quote(value)}`);
  rejectUnknownKeys(value, WITH_KEYS, field, 'a with patch');
  if (WITH_KEYS.every((key) => value[key] === undefined)) throw new InvalidWriteError(field, 'a with patch needs a property');
  for (const key of WITH_TEXT_KEYS) {
    if (value[key] !== undefined && value[key] !== null) readTextInput(value[key], `${field}.${key}`);
  }
  if (value.navigateTo !== undefined && value.navigateTo !== null && typeof value.navigateTo !== 'string') {
    throw new InvalidWriteError(`${field}.navigateTo`, `expected a view id or null, got ${quote(value.navigateTo)}`);
  }
  if (value.multiple !== undefined && value.multiple !== null && typeof value.multiple !== 'boolean') {
    throw new InvalidWriteError(`${field}.multiple`, `expected a boolean or null, got ${quote(value.multiple)}`);
  }
  if (value.style !== undefined) styleShape(value.style, `${field}.style`);
}

function styleShape(style: unknown, field: string): void {
  if (!isObject(style)) throw new InvalidWriteError(field, `expected an object of style fields, got ${quote(style)}`);
  rejectUnknownKeys(style, WITH_STYLE_FIELDS, field, 'a style patch');
  const entries = Object.entries(style).filter(([, v]) => v !== undefined);
  if (entries.length === 0) throw new InvalidWriteError(field, 'a style patch needs a field');
  for (const [key, v] of entries) {
    if (v === null) continue;
    if (key === 'multiple' ? typeof v !== 'boolean' : typeof v !== 'string') {
      throw new InvalidWriteError(`${field}.${key}`, `expected ${key === 'multiple' ? 'a boolean' : 'a string'} or null, got ${quote(v)}`);
    }
  }
}
