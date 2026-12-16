/**
 * Command-line flags of operation fields: from a field's value kind (see
 * {@link FieldKind}), the commander option(s) that carry it and the decoder
 * that turns the option values back into the field's value, and the
 * translation of a rejection's mutation path into the flag.
 *
 * Encoding, by kind (each lossless for every value the operation accepts):
 * - `string`: `--f <text>`, the text taken literally (`--f null` is the
 *   four-letter text, `--f ''` the empty string);
 * - `nullableString`: the same, plus `--unset-f`, which passes `null`; both
 *   together are a rejection;
 * - `text` and `nullableText`: a literal `--f` or a tagged `--f-text` JSON object.
 *   `nullableText` also accepts `--unset-f` to pass `null`;
 * - `presenceBoolean`: `--f`, which passes `true`; absent, the field is not given;
 * - `valueBoolean`: `--f <true|false>`; any other spelling is a rejection;
 * - `nullableBoolean`: also accepts `--unset-f` to pass `null`;
 * - `number`: `--f <number>`, a JSON number;
 * - `nullableNumber`: the same, plus `--unset-f`, which passes `null`; both
 *   together are a rejection;
 * - `tags`: a value that is, as a whole, a JSON array of strings is that
 *   array (`'[]'` the empty list); any other value is a comma-separated list,
 *   segments trimmed and empty segments dropped; the empty value means the
 *   field is not given;
 * - `viewSelector`: `--f <text>`, a view id taken literally, or
 *   `--view-address <json>`, an unnamed view address `{ file, occurrence }`;
 *   both together, or neither for a required selector, are a rejection on
 *   `--f`; a rejection of the address or of its parts names `--view-address`
 *   (`--view-address.file`, `--view-address.occurrence`);
 * - `unnamedViewId`: `--f <text>`, a view id taken literally, or
 *   `--unnamed`, which passes `null` (an unnamed element view); both
 *   together are a rejection on `--f`, and so is neither (the operation's
 *   rule for a missing id);
 * - `json`: a JSON value given as the flag's string;
 * - `nullableJson`: also accepts a reset flag, which owns any conflict.
 *
 * A flag given twice takes its last value, for every kind (commander's
 * handling of a repeated option).  Decoding checks only the encoding: the
 * shape and the value of a field are the operation's rules, checked by
 * `validateMutation` as for `apply`.
 */
import { sep } from 'node:path';
import type { Command } from 'commander';
import { type FieldKind, type FieldSpec, type Mutation, MutationsFileError, mutationFieldPath } from '../mutations-file.js';
import { AuthoredExtendError, InvalidWriteError, MetadataOccurrenceError, ReferencedRemovalError, ViewIdentityError } from '../mutator/write-checks.js';
import type { RelationshipPosition } from '../mutator/relationship-selector.js';
import type { MetadataOwner } from '../query/types.js';

/** The flags every operation command has besides its fields. */
export const SHARED_FLAGS = ['dir', 'project', 'output', 'json'] as const;

/** The flag of one field. */
export interface FieldFlag {
  /** The field of the mutation object */
  readonly field: string;
  readonly kind: FieldKind;
  readonly required: boolean;
  /** The flag's name without `--`: the field in kebab-case, unless renamed */
  readonly flag: string;
}

/** `viewId` → `view-id`. */
export function kebabCase(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/** The key commander stores a flag's value under: `view-id` → `viewId`. */
function optionKey(flag: string): string {
  return flag.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function unsetFlag(flag: string): string {
  return `unset-${flag}`;
}

function textFlag(flag: string): string {
  return `${flag}-text`;
}

/** The flag of an unnamed view address, beside the view id flag of a `viewSelector` field. */
const VIEW_ADDRESS_FLAG = 'view-address';

/** The second flag of a field of `kind`, if any: the address flag of a view selector. */
function addressFlag(kind: FieldKind): string | undefined {
  return kind === 'viewSelector' ? VIEW_ADDRESS_FLAG : undefined;
}

/** The presence flag of a view creation's `id` that asks for an unnamed element view (lc4m-59 US-2). */
const UNNAMED_FLAG = 'unnamed';

/** The second flag of a field of `kind`, if any: `--unnamed` beside the id flag of a view creation. */
function unnamedFlag(kind: FieldKind): string | undefined {
  return kind === 'unnamedViewId' ? UNNAMED_FLAG : undefined;
}

function hasTextFlag(kind: FieldKind): boolean {
  return kind === 'text' || kind === 'nullableText';
}

/** Whether a field of `kind` has an `--unset-<flag>` flag passing `null`. */
function hasUnsetFlag(kind: FieldKind): boolean {
  return kind === 'nullableString' || kind === 'nullableText' || kind === 'nullableNumber' || kind === 'nullableBoolean' || kind === 'nullableJson';
}

/**
 * The flags of an operation's fields, in the order of `fields`.  A field's
 * flag is its name in kebab-case, or `renames[field]` when given (a kept
 * flag name such as `--label`).  Fails when two flags collide, a flag
 * collides with a shared flag ({@link SHARED_FLAGS}) or would read as
 * commander's negation (`--no-…`), or a name does not survive the
 * round trip through commander's option key.
 */
export function fieldFlags(
  fields: Readonly<Record<string, FieldSpec>>,
  renames: Readonly<Record<string, string>> = {},
): FieldFlag[] {
  const flags = Object.entries(fields).map(([field, spec]): FieldFlag => ({
    field,
    kind: spec.kind,
    required: spec.required === true,
    flag: renames[field] ?? kebabCase(field),
  }));
  const taken = new Set<string>(SHARED_FLAGS);
  for (const { field, kind, flag } of flags) {
    const names = [flag];
    if (hasTextFlag(kind)) names.push(textFlag(flag));
    if (hasUnsetFlag(kind)) names.push(unsetFlag(flag));
    const address = addressFlag(kind);
    if (address !== undefined) names.push(address);
    const unnamed = unnamedFlag(kind);
    if (unnamed !== undefined) names.push(unnamed);
    for (const name of names) {
      if (taken.has(name)) throw new Error(`The flag --${name} of field '${field}' collides with another flag`);
      if (name.startsWith('no-')) throw new Error(`The flag --${name} of field '${field}' would read as a negation`);
      if (!/^[a-z][a-z0-9]*(-[a-z][a-z0-9]*)*$/.test(name)) throw new Error(`The flag --${name} of field '${field}' is not kebab-case`);
      taken.add(name);
    }
    if (renames[field] === undefined && optionKey(flag) !== field) {
      throw new Error(`The field '${field}' does not map back from its flag --${flag}`);
    }
  }
  return flags;
}

/** The value placeholder of a flag of `kind` (none for a presence flag). */
const PLACEHOLDERS: Readonly<Record<Exclude<FieldKind, 'presenceBoolean'>, string>> = {
  string: '<text>',
  nullableString: '<text>',
  text: '<text>',
  nullableText: '<text>',
  valueBoolean: '<true|false>',
  nullableBoolean: '<true|false>',
  number: '<number>',
  nullableNumber: '<number>',
  tags: '<tags>',
  viewSelector: '<id>',
  unnamedViewId: '<id>',
  json: '<json>',
  nullableJson: '<json>',
};

/** How a flag of `kind` reads its value, for option descriptions. */
const KIND_NOTES: Readonly<Record<FieldKind, string>> = {
  string: 'text, taken literally',
  nullableString: 'text, taken literally',
  text: 'text, taken literally',
  nullableText: 'text, taken literally',
  presenceBoolean: 'flag',
  valueBoolean: 'true or false',
  nullableBoolean: 'true or false',
  number: 'a number',
  nullableNumber: 'a number',
  tags: "a JSON array of strings, or a comma-separated list; '' means not given",
  viewSelector: `a view id, taken literally; an unnamed view is selected with --${VIEW_ADDRESS_FLAG} instead`,
  unnamedViewId: `a view id, taken literally; an unnamed element view is created with --${UNNAMED_FLAG} instead`,
  json: 'a JSON value',
  nullableJson: 'a JSON object, or use the unset flag to reset the whole value',
};

/**
 * Add the options of `flags` to `command`.  `describe` gives the
 * description of a field's flag; the encoding of its kind is appended.  A
 * flag named in `requiredOptions` becomes a required option of commander;
 * other required fields are checked with the operation's rules.
 */
export function addFieldOptions(
  command: Command,
  flags: readonly FieldFlag[],
  describe: (flag: FieldFlag) => string,
  requiredOptions: ReadonlySet<string> = new Set(),
): void {
  for (const flag of flags) {
    const description = `${describe(flag)} (${KIND_NOTES[flag.kind]}${flag.required ? '; required' : ''})`;
    const syntax = flag.kind === 'presenceBoolean' ? `--${flag.flag}` : `--${flag.flag} ${PLACEHOLDERS[flag.kind]}`;
    const address = addressFlag(flag.kind);
    const unnamed = unnamedFlag(flag.kind);
    if (requiredOptions.has(flag.flag) && !hasTextFlag(flag.kind) && !hasUnsetFlag(flag.kind) && address === undefined && unnamed === undefined) {
      command.requiredOption(syntax, description);
    } else command.option(syntax, description);
    if (address !== undefined) {
      command.option(
        `--${address} <json>`,
        `The unnamed element view to select, as {"file":"…","occurrence":n}: its file and its 1-based position among the unnamed element views of that file (not together with --${flag.flag})`,
      );
    }
    if (unnamed !== undefined) {
      command.option(
        `--${unnamed}`,
        `Create an unnamed element view: pass null for ${flag.field}; the result reports its address (not together with --${flag.flag})`,
      );
    }
    if (hasTextFlag(flag.kind)) {
      command.option(`--${textFlag(flag.flag)} <json>`, `Tagged text for ${flag.field}, as {"md":"…"} or {"txt":"…"}`);
    }
    if (hasUnsetFlag(flag.kind)) {
      const tagged = hasTextFlag(flag.kind) ? ` or --${textFlag(flag.flag)}` : '';
      const reset = flag.kind === 'nullableJson' ? 'Remove every style block of an element or deployment node kind'
        : `Remove: pass null for ${flag.field}`;
      command.option(`--${unsetFlag(flag.flag)}`, `${reset} (not together with --${flag.flag}${tagged})`);
    }
  }
}

/** A rejection of a flag's value. */
function flagError(flag: string, detail: string): Error {
  return new Error(`--${flag}: ${detail}`);
}

const JSON_NUMBER = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/;

function decodeJson(flag: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw flagError(flag, `expected a JSON value, got ${JSON.stringify(text)} (${err instanceof Error ? err.message : String(err)})`);
  }
}

function decodeTags(text: string): string[] | undefined {
  if (text === '') return undefined;
  let whole: unknown;
  try {
    whole = JSON.parse(text);
  } catch {
    whole = undefined;
  }
  if (Array.isArray(whole) && whole.every((item) => typeof item === 'string')) return whole as string[];
  return text.split(',').map((segment) => segment.trim()).filter(Boolean);
}

/**
 * A view selector from its flags: the literal id of `--<flag>`, or the
 * address decoded from `--view-address` JSON.  Giving both is refused on
 * `--<flag>`; invalid JSON, or JSON that is not an object, on
 * `--view-address`.  The shape of the address is checked by the operation's
 * rules (P6).
 */
function decodeViewSelector(flag: string, id: string | undefined, address: string | undefined): unknown {
  if (address === undefined) return id;
  if (id !== undefined) throw flagError(flag, `cannot be given together with --${VIEW_ADDRESS_FLAG}`);
  const decoded = decodeJson(VIEW_ADDRESS_FLAG, address);
  if (typeof decoded !== 'object' || decoded === null || Array.isArray(decoded)) {
    throw flagError(VIEW_ADDRESS_FLAG, `expected an unnamed view address {"file":…,"occurrence":…}, got ${address}`);
  }
  return decoded;
}

/** The value of one flag from commander's option values, `undefined` when not given. */
function decodeFlag(flag: FieldFlag, options: Readonly<Record<string, unknown>>): unknown {
  const value = options[optionKey(flag.flag)];
  if (flag.kind === 'presenceBoolean') return value === true ? true : undefined;
  if (flag.kind === 'viewSelector') return decodeViewSelector(flag.flag, value as string | undefined, options[optionKey(VIEW_ADDRESS_FLAG)] as string | undefined);
  if (flag.kind === 'unnamedViewId') {
    if (options[optionKey(UNNAMED_FLAG)] !== true) return value;
    if (value !== undefined) throw flagError(flag.flag, `cannot be given together with --${UNNAMED_FLAG}`);
    return null;
  }
  const unset = hasUnsetFlag(flag.kind) && options[optionKey(unsetFlag(flag.flag))] === true;
  const taggedFlag = textFlag(flag.flag);
  const tagged = hasTextFlag(flag.kind) ? options[optionKey(taggedFlag)] as string | undefined : undefined;
  if (tagged !== undefined) {
    if (value !== undefined) throw flagError(flag.flag, `cannot be given together with --${taggedFlag}`);
    if (unset) throw flagError(taggedFlag, `cannot be given together with --${unsetFlag(flag.flag)}`);
    const decoded = decodeJson(taggedFlag, tagged);
    if (typeof decoded !== 'object' || decoded === null || Array.isArray(decoded)) {
      throw flagError(taggedFlag, 'expected a tagged text object');
    }
    return decoded;
  }
  if (unset) {
    if (value !== undefined && flag.kind === 'nullableJson') {
      throw flagError(unsetFlag(flag.flag), `cannot be given together with --${flag.flag}`);
    }
    if (value !== undefined) throw flagError(flag.flag, `cannot be given together with --${unsetFlag(flag.flag)}`);
    return null;
  }
  if (value === undefined) return undefined;
  const text = value as string;
  switch (flag.kind) {
    case 'string':
    case 'nullableString':
    case 'text':
    case 'nullableText':
      return text;
    case 'valueBoolean':
    case 'nullableBoolean':
      if (text === 'true') return true;
      if (text === 'false') return false;
      throw flagError(flag.flag, `expected true or false, got ${JSON.stringify(text)}`);
    case 'number':
    case 'nullableNumber':
      if (!JSON_NUMBER.test(text)) throw flagError(flag.flag, `expected a number, got ${JSON.stringify(text)}`);
      return Number(text);
    case 'tags':
      return decodeTags(text);
    case 'json':
      return decodeJson(flag.flag, text);
    case 'nullableJson': {
      const decoded = decodeJson(flag.flag, text);
      if (decoded === null) throw flagError(flag.flag, 'expected an object, got null');
      return decoded;
    }
  }
}

/**
 * The fields given by `options` (commander's option values of a command
 * with `flags`), decoded by kind; a field not given is absent.  Throws an
 * error naming the flag (`--<flag>: <detail>`) when a value does not fit its
 * encoding.
 */
export function decodeFieldOptions(
  flags: readonly FieldFlag[],
  options: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const flag of flags) {
    const value = decodeFlag(flag, options);
    if (value !== undefined) fields[flag.field] = value;
  }
  return fields;
}

/** Translate the host separator in the source selectors of a validated CLI mutation. */
export function normalizeWriteFileSelectors(mutation: Mutation, separator: string = sep): Mutation {
  if (separator === '/') return mutation;
  const canonical = (file: string) => file.split(separator).join('/');
  const normalized = { ...mutation };
  if ('file' in normalized && normalized.file !== undefined) normalized.file = canonical(normalized.file);
  if ('extend' in normalized && normalized.extend) {
    normalized.extend = { ...normalized.extend, file: canonical(normalized.extend.file) };
  }
  if ('block' in normalized && normalized.block) normalized.block = { ...normalized.block, file: canonical(normalized.block.file) };
  if ('position' in normalized && normalized.position) {
    normalized.position = { ...normalized.position, file: canonical(normalized.position.file) };
  }
  if ('id' in normalized && typeof normalized.id === 'object' && normalized.id !== null && 'occurrence' in normalized.id) {
    normalized.id = { ...normalized.id, file: canonical(normalized.id.file) };
  }
  if ((normalized.op === 'removeImport' || normalized.op === 'updateImport' || normalized.op === 'removeLibraryIcon' ||
       normalized.op === 'renameLibraryIcon' || normalized.op === 'updateDeploymentRelationship' || normalized.op === 'removeDeploymentRelationship') && normalized.address) {
    normalized.address = { ...normalized.address, file: canonical(normalized.address.file) };
  }
  if (normalized.op === 'editMetadataOccurrence') normalized.owner = normalizeMetadataOwnerFiles(normalized.owner, separator);
  if (normalized.op === 'addImport' && normalized.into) {
    normalized.into = { ...normalized.into, file: canonical(normalized.into.file) };
  }
  return normalized;
}

/**
 * `owner` with the host separator translated to `/` in every file field of
 * its selector (lc4m-15.79 D14): `elementExtend.file`,
 * `relationship.position.file`, `relationshipExtend.file` and
 * `relationshipExtend.position.file`, `deploymentExtend.file` and
 * `deploymentRelationship.address.file`.  The owner must have passed
 * `checkMetadataOwnerShape`; it is not changed.
 */
export function normalizeMetadataOwnerFiles(owner: MetadataOwner, separator: string = sep): MetadataOwner {
  if (separator === '/') return owner;
  const canonical = (file: string) => file.split(separator).join('/');
  const withPosition = <T extends { position?: RelationshipPosition }>(selector: T): T =>
    selector.position === undefined ? selector : { ...selector, position: { ...selector.position, file: canonical(selector.position.file) } };
  if (owner.elementExtend) return { elementExtend: { ...owner.elementExtend, file: canonical(owner.elementExtend.file) } };
  if (owner.relationship) return { relationship: withPosition(owner.relationship) };
  if (owner.relationshipExtend) {
    return { relationshipExtend: withPosition({ ...owner.relationshipExtend, file: canonical(owner.relationshipExtend.file) }) };
  }
  if (owner.deploymentExtend) return { deploymentExtend: { ...owner.deploymentExtend, file: canonical(owner.deploymentExtend.file) } };
  if (owner.deploymentRelationship?.address) {
    const selector = owner.deploymentRelationship;
    return { deploymentRelationship: { ...selector, address: { ...selector.address!, file: canonical(selector.address!.file) } } };
  }
  return owner;
}

/**
 * The detail of a refusal of a metadata owner or occurrence: `[<reason>]`
 * before the detail for a {@link MetadataOccurrenceError} or an
 * {@link AuthoredExtendError}, then one indented `<file>:<line>:<column>`
 * line per related construct the detail does not already name.
 */
export function occurrenceErrorDetail(error: InvalidWriteError): string {
  const reason = error instanceof MetadataOccurrenceError || error instanceof AuthoredExtendError ? error.reason : undefined;
  const lines = [reason === undefined ? error.detail : `[${reason}] ${error.detail}`];
  const seen = new Set<string>();
  for (const at of error.related ?? []) {
    const location = `${at.file}:${at.line}:${at.column}`;
    if (seen.has(location) || includesLocation(error.detail, location)) continue;
    seen.add(location);
    lines.push(`  ${location}`);
  }
  return lines.join('\n');
}

/**
 * A command's refusal of a metadata owner or occurrence, naming the flag of
 * the field (`owner.relationship.source` → `--owner.relationship.source`) and
 * the detail of {@link occurrenceErrorDetail}.
 */
export function occurrenceFlagError(flags: readonly FieldFlag[], options: Readonly<Record<string, unknown>>, error: InvalidWriteError): Error {
  return new Error(rejectionText(flags, options, `${COMMAND_ROOT}.${error.field}`, occurrenceErrorDetail(error)));
}

/** The root path the commands validate a mutation under; never printed. */
export const COMMAND_ROOT = '$';

/**
 * The text of a rejection at mutation path `path` (under
 * {@link COMMAND_ROOT}): the flag of the field in place of the mutation path
 * (`$.tags[1]` → `--tags[1]`), then the detail; a rejection of the whole
 * operation (the path is the root) is the detail alone.
 */
function rejectionText(flags: readonly FieldFlag[], options: Readonly<Record<string, unknown>>, path: string, detail: string): string {
  if (path === COMMAND_ROOT) return detail;
  const rest = path.startsWith(`${COMMAND_ROOT}.`) ? path.slice(COMMAND_ROOT.length + 1) : path;
  const field = /^[A-Za-z0-9]+/.exec(rest)?.[0] ?? '';
  const spec = flags.find((f) => f.field === field);
  let flag = spec?.flag ?? kebabCase(field);
  const address = spec ? addressFlag(spec.kind) : undefined;
  if (address !== undefined && options[optionKey(address)] !== undefined) flag = address;
  else if (spec && hasTextFlag(spec.kind) && options[optionKey(textFlag(flag))] !== undefined) flag = textFlag(flag);
  else if (spec && hasUnsetFlag(spec.kind) && options[optionKey(unsetFlag(flag))] === true) flag = unsetFlag(flag);
  return `--${flag}${rest.slice(field.length)}: ${detail}`;
}

/**
 * A read command's refusal of its view selector (`error.field` is `id`,
 * `id.file` or `id.occurrence`), naming the flag as an operation command's
 * refusal does.
 */
export function selectorFlagError(flags: readonly FieldFlag[], options: Readonly<Record<string, unknown>>, error: InvalidWriteError): Error {
  return new Error(rejectionText(flags, options, `${COMMAND_ROOT}.${error.field}`, error.detail));
}

const AUTHORED_EXTEND_OPERATIONS = new Set<string>([
  'updateElementExtend', 'removeElementExtend', 'updateRelationshipExtend', 'removeRelationshipExtend', 'updateDeploymentExtend',
]);

function includesLocation(detail: string, location: string): boolean {
  for (let at = detail.indexOf(location); at !== -1; at = detail.indexOf(location, at + location.length)) {
    const before = detail[at - 1];
    const after = detail[at + location.length];
    if ((!before || /[\s'"[(=]/.test(before)) && (!after || /[\s'"\]),:]/.test(after))) return true;
  }
  return false;
}

/**
 * The detail of a {@link ViewIdentityError}, for every operation: the detail
 * prefixed with `[<reason>]`; then one indented line per `incompatible` item,
 * `<file>:<line>:<column> <kind> <text>`; then one indented line per
 * `conflicts` item, `<file>:<line>:<column> <text>`, each followed by one
 * line per binding, `[<project>] <binding>` (`other` with the position of
 * the other declaration).
 */
function viewIdentityDetail(error: ViewIdentityError): string {
  const lines = [`[${error.reason}] ${error.detail}`];
  for (const item of error.incompatible ?? []) lines.push(`  ${item.file}:${item.line}:${item.column} ${item.kind} ${item.text}`);
  for (const item of error.conflicts ?? []) {
    lines.push(`  ${item.file}:${item.line}:${item.column} ${item.text}`);
    for (const binding of item.bindings) {
      const at = binding.binding === 'other' ? ` ${binding.file}:${binding.line}:${binding.column}` : '';
      lines.push(`    [${binding.project}] ${binding.binding}${at}`);
    }
  }
  return lines.join('\n');
}

/** Include the authored locations carried by selected writes and icon removal. */
export function writeErrorDetail(op: Mutation['op'], error: InvalidWriteError, extendPlacement = false): string {
  if (error instanceof ViewIdentityError) return viewIdentityDetail(error);
  if (op === 'editMetadataOccurrence') return occurrenceErrorDetail(error);
  const selected = error instanceof AuthoredExtendError || extendPlacement || AUTHORED_EXTEND_OPERATIONS.has(op);
  if (!selected && op !== 'removeLibraryIcon' && op !== 'renameLibraryIcon' && op !== 'updateImport' && op !== 'updateDeploymentNode' && op !== 'renameDeploymentNode' &&
      op !== 'moveDeploymentNode' && op !== 'renameDeploymentInstance' && op !== 'moveDeploymentInstance') return error.detail;
  const detail = error instanceof AuthoredExtendError ? '[' + error.reason + '] ' + error.detail : error.detail;
  const locations = [...(error.related ?? []), ...(selected && error instanceof ReferencedRemovalError ? error.references : [])];
  const seen = new Set<string>();
  const uses: string[] = [];
  for (const at of locations) {
    const coordinate = at.file + ':' + at.line + ':' + at.column;
    const project = 'project' in at ? at.project : undefined;
    const location = project === undefined ? coordinate : '[' + project + '] ' + coordinate;
    if (selected && (seen.has(location) || includesLocation(error.detail, coordinate))) continue;
    seen.add(location);
    uses.push('  ' + location);
  }
  return [detail, ...uses].join('\n');
}

/**
 * Translate a rejection of an operation command into an error naming the
 * flag: a {@link MutationsFileError} of `validateMutation` under
 * {@link COMMAND_ROOT}, or an {@link InvalidWriteError} the library raised
 * while applying `op` (its field mapped as `apply` maps it, through
 * `mutationFieldPath`).  Other errors are returned unchanged.
 */
export function asFlagError(err: unknown, op: Mutation['op'], flags: readonly FieldFlag[], options: Readonly<Record<string, unknown>>): unknown {
  const flagPath = (path: string) => (op === 'removeBlock' || flags.some(f => f.field === 'block' && !f.required)) && path.startsWith('$.block.') ? '$.block' : path;
  if (err instanceof MutationsFileError) return new Error(rejectionText(flags, options, flagPath(err.path), err.detail));
  if (err instanceof InvalidWriteError) {
    return new Error(rejectionText(flags, options, flagPath(mutationFieldPath(op, COMMAND_ROOT, err.field)), writeErrorDetail(op, err, options.extend !== undefined)));
  }
  return err;
}
