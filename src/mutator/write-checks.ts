/**
 * Checks of the values a write call introduces, run before anything is
 * written.
 *
 * Two kinds of checks live here:
 *  - form checks: an identifier, a reference, a layout or a style value must
 *    be written the way the LikeC4 grammar accepts it as exactly one token or
 *    property, so that a string parameter cannot add any other DSL;
 *  - declaration checks: a tag, a kind or a custom color must be declared by a
 *    specification of the loaded files (LikeC4 reports `Could not resolve
 *    reference to ...` otherwise).  They run only when a workspace index is
 *    given.
 *
 * Every check throws {@link InvalidWriteError} naming the offending field.
 */
import {
  deploymentIncludeUsesWith,
  grammarKeywords,
  isDeclarableName,
  isInheritedColorName,
  isLikeC4Id,
  containsComment,
  isReferenceForm,
  libraryIconNames,
  parseAutoLayout,
  parseColorLiteral,
  parseRuleTargets,
  parseStyleProperty,
  parseTagColor,
  parseViewRule,
  type IncludeViewType,
  type ParsedAstNode,
  type ParsedColorLiteral,
  type ParsedStyleProperty,
  type ViewRuleKeyword,
} from '../parser/grammar.js';
import { resolveFqnRef, splitImportedFqn } from '../query/fqn.js';
import type { GlobalType, SourceRange } from '../query/types.js';
import type { CatalogueRole } from '../query/reference-catalogue.js';
import type { LinkedTarget } from '../query/deployment-resolver.js';
import type { KindPlaceRole } from '../query/kind-places.js';
import type { ViewAstNode } from '../query/view-index.js';
import type { ViewBodyPlace, ViewReferenceResolver } from '../query/view-resolver.js';
import type { WorkspaceIndex } from '../query/workspace-index.js';
import { formatNotation } from './text-values.js';
import { validateMetadataInput } from './metadata-values.js';
import { isLinkUrl, viewIncludeExpression, type ElementStyle, type RelationshipStyle } from './codegen.js';
import { containerAllows, sameWrittenParents, viewContainer, type RuleContainer, type ViewRuleSpec, type ViewRuleUpdatePatch } from './rule-specs.js';

/**
 * A write was rejected before anything changed because a value it would
 * introduce is not valid LikeC4.  `field` names the value in the terms of the
 * call's options — `name`, `kind`, `tags[1]`, `style.color`, `includes[0]`,
 * `source`, ... — and `detail` says what is wrong with it.
 */
export class InvalidWriteError extends Error {
  readonly field: string;
  readonly detail: string;
  /**
   * The constructs the rejection is about, when it names some besides the
   * offending value (D114): a deployment path, an `extend` block, a `where`
   * condition or a relationship.  Absent otherwise: declared, not a class
   * field, so that an error without related constructs has no own key.
   */
  declare readonly related?: readonly RelatedConstruct[];

  constructor(field: string, detail: string, related?: readonly RelatedConstruct[], options?: ErrorOptions) {
    super(`Invalid ${field}: ${detail}`, options);
    this.name = 'InvalidWriteError';
    this.field = field;
    this.detail = detail;
    if (related !== undefined) this.related = related;
  }
}

/** A refusal to establish or select one authored extension occurrence. */
export class AuthoredExtendError extends InvalidWriteError {
  constructor(
    field: string,
    readonly reason: 'no-applicable-extend' | 'indeterminate-extend-set' | 'ambiguous-occurrence' | 'occurrence-out-of-range' | 'unusable-extend-file',
    detail: string,
    related?: readonly RelatedConstruct[],
  ) {
    super(field, detail, related);
    this.name = 'AuthoredExtendError';
  }
}

/** A construct named by a rejection (see {@link InvalidWriteError.related}); positions are 1-based. */
export interface RelatedConstruct {
  file: string;
  line: number;
  column: number;
  /** Contribution and zero-based source range for a project reference. */
  project?: string;
  range?: import('../query/types.js').SourceRange;
  /** Enclosing named view, shared styles block or global definition for a palette use. */
  view?: string;
  viewsBlock?: { file: string; index: number };
  global?: { type: GlobalType; name: string };
  construct:
    | 'import-item' | 'unrecovered'
    | 'deployment-path' | 'extend-block' | 'where-condition' | 'relationship'
    | 'kind-declaration' | 'tag-declaration' | 'color-declaration'
    | 'color-reference' | 'icon-color-reference' | 'syntax-diagnostic' | 'project-reference'
    | 'metadata-block' | 'metadata-attribute';
}

/**
 * Stable reasons of a {@link MetadataOccurrenceError} (lc4m-15.79 ИНВ-8,
 * Errors).
 */
export type MetadataOccurrenceReason =
  | 'invalid-owner' | 'owner-not-found' | 'unusable-file' | 'invalid-edit'
  | 'block-out-of-range' | 'key-not-found' | 'occurrence-out-of-range' | 'position-not-found'
  | 'grouping-required' | 'not-representable';

/**
 * A refusal of a metadata occurrence read or write with a stable machine
 * `reason` (lc4m-15.79 ИНВ-8).  `field` is relative to the operation input
 * (`owner`, `owner.<key>`, `edit.block`, `edit.value[1]`, ...); refusals
 * that name candidate blocks or attributes list them as related constructs.
 */
export class MetadataOccurrenceError extends InvalidWriteError {
  constructor(
    field: string,
    readonly reason: MetadataOccurrenceReason,
    detail: string,
    related?: readonly RelatedConstruct[],
  ) {
    super(field, detail, related);
    this.name = 'MetadataOccurrenceError';
  }
}

/**
 * The same refusal under `prefix`: every field becomes `prefix.<field>`,
 * or `prefix` itself with `scalar` (a selector that is one string).  The
 * copy keeps the class, `reason`, `detail`, `related`, `candidates`,
 * `cause` and every other own property of `error` (lc4m-15.79 D6).
 */
export function withFieldPrefix<E extends InvalidWriteError>(error: E, prefix: string, scalar = false): E {
  const field = scalar || error.field === '' ? prefix : prefix + '.' + error.field;
  const copy = Object.create(Object.getPrototypeOf(error) as object, Object.getOwnPropertyDescriptors(error)) as E;
  Object.defineProperty(copy, 'field', { value: field, enumerable: true, writable: true, configurable: true });
  const message = `Invalid ${field}: ${error.detail}`;
  Object.defineProperty(copy, 'message', { value: message, enumerable: false, writable: true, configurable: true });
  const head = `${error.name}: ${error.message}`;
  if (typeof error.stack === 'string' && error.stack.startsWith(head)) {
    Object.defineProperty(copy, 'stack', {
      value: `${error.name}: ${message}${error.stack.slice(head.length)}`, enumerable: false, writable: true, configurable: true,
    });
  }
  return copy;
}

/**
 * Where a reference that a removal is about is written: the place's FR-001
 * role (see {@link CatalogueRole}); for a kind or tag removal, the FR-002
 * place name `<construct>:<context>` (see {@link KindPlaceRole}, D128); or
 * `unrecovered` for a name in text the parser could not recover.
 */
export type RemovalReferenceRole = CatalogueRole | KindPlaceRole | 'unrecovered'
  /** A typed color use, including a tag color, or an icon color. */
  | 'color-reference' | 'icon-color-reference'
  /** A relationship extension losing its last receiver, or one whose matches cannot be established. */
  | 'extend-receiver' | 'unprovable-extend-match'
  /** Damaged syntax prevents establishing the dependencies of a block. */
  | 'syntax-diagnostic';

/** One reference listed by a {@link ReferencedRemovalError}; positions are 1-based. */
export interface RemovalReference {
  /** The consuming project when a block removal affects another project. */
  project?: string;
  file: string;
  line: number;
  column: number;
  role: RemovalReferenceRole;
  /**
   * True when the removal with `cascade` removes the referencing construct;
   * false when the reference blocks the removal in both modes
   */
  cascadable: boolean;
  /** The id of the view the reference is written in, when it lies in a named view */
  view?: string;
  /** The `views` block whose shared styles hold a reference to a global definition (D183) */
  viewsBlock?: { file: string; index: number };
  /** The global definition the reference is written in (D184) */
  global?: { type: GlobalType; name: string };
}

/**
 * A removal was rejected because of references to what it removes
 * (lc4m-15.30 US-1, US-2; D54, D111, D113).  `references` lists every such
 * reference: without `cascade` all of them, each marked whether a cascade
 * would remove it; with `cascade` the references that block the removal
 * (`cascadable: false`) together with those the cascade would have removed.
 * `field` is the removal's target field (`fqn`, `id`).  An unknown target or
 * an edit that would not parse is a plain {@link InvalidWriteError}.
 */
export class ReferencedRemovalError extends InvalidWriteError {
  readonly references: readonly RemovalReference[];

  constructor(field: string, detail: string, references: readonly RemovalReference[]) {
    super(field, detail);
    this.name = 'ReferencedRemovalError';
    this.references = references;
  }
}

/** The stable machine reasons of a {@link ViewIdentityError}. */
export type ViewIdentityReason = 'generated-view' | 'generated-views-unavailable' | 'incompatible-conversion' | 'interpretation-conflict';

/** What an item a type conversion cannot carry over is; see {@link IncompatibleItem}. */
export type IncompatibleItemKind =
  | 'property' | 'rule' | 'step' | 'clause' | 'reference' | 'shared-style' | 'incoming-reference' | 'unnamed';

/**
 * One item of the converted view, or one reference to it, that the final
 * view type cannot hold: at its 1-based position before the write, with its
 * source text.
 */
export interface IncompatibleItem {
  file: string;
  line: number;
  column: number;
  kind: IncompatibleItemKind;
  text: string;
}

/**
 * What one reference links to in one interpretation (project): the
 * declaration the operation edits or selects, nothing, or another
 * declaration at its 1-based position.
 */
export type ReferenceBinding =
  | { project: string; binding: 'edited' | 'none' }
  | { project: string; binding: 'other'; file: string; line: number; column: number };

/**
 * One physical reference whose interpretations need different outcomes:
 * the existing reference's 1-based position and text, or, for a clause the
 * operation adds, the view header's position and the proposed clause text
 * (`of <target>`, `extends <parent>`); one binding per interpretation.
 */
export interface ConflictingReference {
  file: string;
  line: number;
  column: number;
  text: string;
  bindings: ReferenceBinding[];
}

/**
 * A refusal of a view identity write with a stable machine `reason`:
 *  - `generated-view`: the selector names a view LikeC4 generates, which no
 *    write can edit (on the selector field);
 *  - `generated-views-unavailable`: whether the selector names a generated
 *    view cannot be determined (on the selector field);
 *  - `incompatible-conversion`: a type conversion that the view's content or
 *    references do not allow; `incompatible` lists every item;
 *  - `interpretation-conflict`: a reference whose interpretations need
 *    different outcomes; `conflicts` lists each with its bindings.
 */
export class ViewIdentityError extends InvalidWriteError {
  declare readonly incompatible?: readonly IncompatibleItem[];
  declare readonly conflicts?: readonly ConflictingReference[];

  constructor(
    field: string,
    readonly reason: ViewIdentityReason,
    detail: string,
    items: { incompatible?: readonly IncompatibleItem[]; conflicts?: readonly ConflictingReference[] } = {},
  ) {
    super(field, detail);
    this.name = 'ViewIdentityError';
    if (items.incompatible !== undefined) this.incompatible = items.incompatible;
    if (items.conflicts !== undefined) this.conflicts = items.conflicts;
  }
}

/**
 * A generated-view read failed: LikeC4's model of the project could not be
 * built, so its generated views cannot be listed.  Not a write refusal: it
 * has no field.
 */
export class GeneratedViewsUnavailableError extends Error {
  readonly reason = 'generated-views-unavailable' as const;
  readonly detail: string;

  constructor(detail: string) {
    super(`[generated-views-unavailable] ${detail}`);
    this.name = 'GeneratedViewsUnavailableError';
    this.detail = detail;
  }
}

/**
 * The refusal of a write that would change, or cannot prove, what a
 * reference links to in `project`: the reference with its role and 1-based
 * position, then `detail`, and the reference as a related construct.
 */
export function projectReferenceError(
  project: string, field: string, reference: { file: string; range: SourceRange; description: string; text: string },
  detail = 'would lose its binding',
): InvalidWriteError {
  const { file, range, description, text } = reference;
  const line = range.line + 1;
  const column = range.column + 1;
  return new InvalidWriteError(
    field,
    `the ${description} '${text}' in project '${project}' at '${file}:${line}:${column}' ${detail}`,
    [{ project, file, line, column, range: { ...range }, construct: 'project-reference' }],
  );
}

const quote = (value: unknown): string => JSON.stringify(value);

const ID_RULE =
  "a single LikeC4 identifier (letters, digits, '_' or '-', not starting with a digit or '-', no '.', not a reserved keyword such as true, false or title)";

/** Name of a new element: one `Id` token, not a reserved word. */
export function checkElementName(name: string, field = 'name'): void {
  if (typeof name !== 'string' || !isDeclarableName(name)) {
    throw new InvalidWriteError(field, `${quote(name)} is not ${ID_RULE}, and not this, it, self, super, likec4lib or global`);
  }
}

/** Id of a new view: one `Id` token, not a reserved word. */
export function checkViewId(id: string, field = 'id'): void {
  if (typeof id !== 'string' || !isDeclarableName(id)) {
    throw new InvalidWriteError(field, `${quote(id)} is not ${ID_RULE}, and not this, it, self, super, likec4lib or global`);
  }
}

/**
 * A dynamic view's `variant` value (D181): `'diagram'` or `'sequence'`; with
 * `removable`, also `null`, which removes the property.
 *
 * @throws {InvalidWriteError} on `variant`
 */
export function checkViewVariant(variant: unknown, removable = false): void {
  if (variant === null && removable) return;
  if (variant !== 'diagram' && variant !== 'sequence') {
    throw new InvalidWriteError(
      'variant',
      `${JSON.stringify(variant)} is not a variant: expected 'diagram' or 'sequence'${removable ? ' (null removes the property)' : ''}`,
    );
  }
}

/**
 * The `variant` of a view creation (lc4m-59 US-3): only a dynamic view has
 * one, and its value is checked as {@link checkViewVariant} checks it.
 *
 * @throws {InvalidWriteError} on `variant`
 */
export function checkNewViewVariant(variant: unknown, type: unknown): void {
  if (variant === undefined) return;
  if (type !== 'dynamic') {
    throw new InvalidWriteError('variant', `a view of type '${String(type)}' has no variant; only dynamic views have a variant`);
  }
  checkViewVariant(variant);
}

/**
 * The `id` of a view creation (lc4m-59 US-2): a view id (see
 * {@link checkViewId}), or `null` for an unnamed element view.  An unnamed
 * view is requested explicitly, so an omitted id is refused, and so is
 * `null` for a dynamic or deployment view, whose grammar requires a name.
 *
 * @throws {InvalidWriteError} on `id`
 */
export function checkNewViewId(id: unknown, type: unknown): asserts id is string | null {
  if (id === undefined) {
    throw new InvalidWriteError('id', 'a view id is required; pass null to create an unnamed element view');
  }
  if (id === null) {
    if (type !== 'element') {
      throw new InvalidWriteError('id', `a ${String(type)} view needs a name; only an element view can be unnamed`);
    }
    return;
  }
  checkViewId(id as string);
}

/** An element reference (relationship endpoint, view target): dot-separated `Id` tokens. */
export function checkReferenceForm(reference: string, field: string): void {
  if (typeof reference !== 'string' || !isReferenceForm(reference)) {
    throw new InvalidWriteError(
      field,
      `${quote(reference)} is not an element reference: expected LikeC4 identifiers joined by '.' (e.g. app.api)`,
    );
  }
}

/** A written reference or a project-qualified identity in a reference input. */
export function checkReferenceInput(reference: string, field: string): void {
  const imported = typeof reference === 'string' ? splitImportedFqn(reference) : undefined;
  checkReferenceForm(imported?.localFqn ?? reference, field);
}

/**
 * A kind reference: one `Id` token and — when `workspace` is given — declared
 * by a specification of the loaded files.  Relationship and deployment node
 * kinds are checked the same way against `relationship` and
 * `deploymentNode` declarations.
 */
export function checkKind(
  kind: string,
  of: 'element' | 'relationship' | 'deploymentNode',
  workspace: WorkspaceIndex | undefined,
  field = 'kind',
): void {
  if (typeof kind !== 'string' || !isLikeC4Id(kind)) {
    throw new InvalidWriteError(field, `${quote(kind)} is not ${ID_RULE}`);
  }
  if (!workspace) return;
  const declared =
    of === 'element'
      ? workspace.elementKind(kind)
      : of === 'relationship'
        ? workspace.relationshipKind(kind)
        : workspace.deploymentNodeKind(kind);
  if (declared === undefined) {
    throw new InvalidWriteError(
      field,
      `${of} kind '${kind}' is not declared by a specification of the loaded files (\`specification { ${of} ${kind} }\`)`,
    );
  }
}

/**
 * The file a write is placed in: one of the loaded files.  No file is
 * created.
 *
 * @param loadedFiles - Names of the loaded files
 */
export function checkFile(file: string, loadedFiles: Iterable<string>, field = 'file'): void {
  const loaded = [...loadedFiles];
  if (typeof file !== 'string' || !loaded.includes(file)) {
    const known = loaded.length > 0 ? loaded.map((f) => `'${f}'`).join(', ') : 'none';
    throw new InvalidWriteError(field, `${quote(file)} is not a loaded file (loaded: ${known}); no file is created`);
  }
}

export function checkMetadata(metadata: unknown, allowUnset = false): void {
  validateMetadataInput(metadata, allowUnset);
}

/**
 * Tags: each one `Id` token after an optional leading `#` and — when
 * `workspace` is given — declared by a specification (`tag name`).
 */
export function checkTags(tags: readonly string[] | undefined, workspace: WorkspaceIndex | undefined, field = 'tags'): void {
  tags?.forEach((tag, i) => {
    const name = typeof tag === 'string' && tag.startsWith('#') ? tag.slice(1) : tag;
    if (typeof name !== 'string' || !isLikeC4Id(name)) {
      throw new InvalidWriteError(`${field}[${i}]`, `${quote(tag)} is not a tag name: expected ${ID_RULE}`);
    }
    if (workspace && !workspace.hasTag(name)) {
      throw new InvalidWriteError(
        `${field}[${i}]`,
        `tag '${name}' is not declared by a specification of the loaded files (\`specification { tag ${name} }\`)`,
      );
    }
  });
}

/**
 * The `autoLayout` value of a new view: a direction keyword optionally
 * followed by numeric rankSep and nodeSep (`LeftRight`, `TopBottom 120 40`).
 * An empty value means "no directive" and is accepted.
 */
export function checkAutoLayout(value: string | null | undefined, field = 'autoLayout'): void {
  if (value === undefined || value === null || value === '') return;
  if (typeof value !== 'string' || parseAutoLayout(value) === undefined) {
    throw new InvalidWriteError(
      field,
      `${quote(value)} is not an autoLayout value: expected one of ${grammarKeywords('ViewLayoutDirection').join(', ')}, optionally followed by a numeric rankSep and nodeSep (e.g. LeftRight 120 40)`,
    );
  }
}

/**
 * The folder of a `views` block (D180, FR-002): a string or `null` (none),
 * on one line — LikeC4 would join the lines of a multi-line folder.
 */
export function checkViewsFolder(value: unknown, field = 'folder'): void {
  if (value === undefined || value === null) return;
  if (typeof value !== 'string') {
    throw new InvalidWriteError(field, `${quote(value)} is not a folder: expected a string (null or '' for none)`);
  }
  if (/[\r\n]/.test(value)) {
    throw new InvalidWriteError(field, `${quote(value)} is not a folder: a folder is written on one line`);
  }
}

/**
 * `includes` items of a new view: each must form exactly one `include` rule of
 * the view's type (see {@link viewIncludeExpression}); a deployment view's
 * item must not customize with `with { ... }` — LikeC4 documents that `with`
 * does not work in deployment views and ignores it there.
 */
export function checkViewIncludes(
  includes: readonly string[] | undefined,
  type: IncludeViewType,
  field = 'includes',
): void {
  includes?.forEach((item, i) => {
    const expression = typeof item === 'string' ? viewIncludeExpression(item, type) : undefined;
    if (expression === undefined) {
      throw new InvalidWriteError(
        `${field}[${i}]`,
        `${quote(item)} is not exactly one include rule of a ${type} view: expected its predicates, such as '*' or 'app.api, app.db'`,
      );
    }
    if (type === 'deployment' && deploymentIncludeUsesWith(expression)) {
      throw new InvalidWriteError(
        `${field}[${i}]`,
        `${quote(item)} uses 'with', which LikeC4 does not apply in deployment views`,
      );
    }
  });
}

/** Grammar datatype rule whose keywords are the values of a style field. */
const KEYWORD_RULE: Readonly<Record<string, string>> = {
  shape: 'ElementShape',
  border: 'BorderStyleValue',
  size: 'SizeValue',
  sizing: 'SizingValue',
  padding: 'SizeValue',
  textSize: 'SizeValue',
  iconSize: 'SizeValue',
  iconPosition: 'IconPositionValue',
  line: 'LineOptions',
  head: 'ArrowType',
  tail: 'ArrowType',
};

const COLOR_FIELDS: ReadonlySet<string> = new Set(['color', 'iconColor']);

/** Style fields of each target (`ElementStyle`, `RelationshipStyle`). */
const STYLE_FIELDS: Readonly<Record<'element' | 'relationship', ReadonlySet<string>>> = {
  element: new Set([
    'shape',
    'color',
    'icon',
    'opacity',
    'border',
    'multiple',
    'size',
    'sizing',
    'padding',
    'textSize',
    'iconPosition',
    'iconColor',
    'iconSize',
  ] satisfies ReadonlyArray<keyof ElementStyle>),
  relationship: new Set(['line', 'color', 'head', 'tail'] satisfies ReadonlyArray<keyof RelationshipStyle>),
};

/** What a style field accepts, for an error message. */
function expectedStyleValue(key: string): string {
  if (COLOR_FIELDS.has(key)) {
    return `a theme color (${grammarKeywords('ThemeColor').join(', ')}) or a custom color declared by a specification`;
  }
  if (key === 'opacity') return 'a percentage between 0% and 100% (e.g. 40%)';
  if (key === 'icon') return "a library icon (e.g. tech:postgresql), a URI ('https://…', '/…', './…', '../…', '@alias/…') or none";
  const rule = KEYWORD_RULE[key];
  return rule ? `one of ${grammarKeywords(rule).join(', ')}` : 'a value LikeC4 accepts';
}

/**
 * The checks LikeC4 applies to a parsed style property beyond its form:
 * a custom color must be declared, a library icon must exist, an icon URI
 * must not use `file://` (error), an opacity must lie in 0%..100% (otherwise
 * LikeC4 ignores it with a warning).  See language-server 1.60.0
 * `src/validation/property-checks.ts`.
 */
function checkParsedStyleValue(
  property: ParsedStyleProperty,
  key: string,
  value: string,
  workspace: WorkspaceIndex | undefined,
  field: string,
): void {
  const fail = (): never => {
    throw new InvalidWriteError(field, `${quote(value)} is not ${expectedStyleValue(key)}`);
  };
  const custom = property.customColor?.$refText;
  if (custom !== undefined && (isInheritedColorName(custom) || (workspace && !workspace.hasCustomColor(custom)))) {
    throw new InvalidWriteError(
      field,
      `${quote(value)} is neither a theme color (${grammarKeywords('ThemeColor').join(', ')}) nor a custom color declared by a specification of the loaded files`,
    );
  }
  const icon = property.libicon?.$refText;
  if (icon !== undefined && workspace && !libraryIconNames().has(icon) && !workspace.hasCustomLibraryIcon?.(icon)) {
    throw new InvalidWriteError(field, `${quote(value)} is not an icon of the LikeC4 icon library`);
  }
  if (property.$type === 'IconProperty' && typeof property.value === 'string' && property.value.startsWith('file://')) {
    throw new InvalidWriteError(field, `${quote(value)}: LikeC4 does not accept icon URIs starting with file://`);
  }
  if (property.$type === 'OpacityProperty') {
    const opacity = Number.parseFloat(String(property.value));
    if (Number.isNaN(opacity) || opacity < 0 || opacity > 100) fail();
  }
}

/** Validate the icon property written directly in a model element body. */
export function checkBodyIcon(icon: string | undefined, workspace?: WorkspaceIndex): void {
  if (icon === undefined) return;
  const parsed = typeof icon === 'string' && icon !== '' && !containsComment(icon)
    ? parseStyleProperty('element', 'icon', icon)
    : undefined;
  if (!parsed) throw new InvalidWriteError('bodyIcon', `${quote(icon)} is not ${expectedStyleValue('icon')}`);
  checkParsedStyleValue(parsed, 'icon', icon, workspace, 'bodyIcon');
}

export function validColorLiteral(literal: ParsedColorLiteral): boolean {
  if (literal.$type === 'HexColor') {
    const hex = String(literal.hex);
    return [3, 6, 8].includes(hex.length) && /^[a-fA-F0-9]+$/.test(hex);
  }
  if (![literal.red, literal.green, literal.blue].every((channel) => channel >= 0 && channel <= 255)) return false;
  const { alpha } = literal;
  if (alpha === undefined) return true;
  if (typeof alpha === 'number') return alpha >= 0 && alpha <= 1;
  const percent = Number.parseFloat(alpha);
  return percent >= 0 && percent <= 100;
}

/** Validate a custom palette literal at its declaration and return its written token span. */
export function checkColorLiteral(value: string): string {
  const written = typeof value === 'string' ? value.trim() : '';
  const literal = written && parseColorLiteral(written);
  if (!literal || !validColorLiteral(literal)) {
    throw new InvalidWriteError('value', `${quote(value)} is not a valid hex, rgb or rgba color literal`);
  }
  return written;
}

/** Validate exactly one of a tag color's three grammar branches. */
export function checkTagColor(value: string, workspace: WorkspaceIndex): string {
  const written = typeof value === 'string' ? value.trim() : '';
  const parsed = written ? parseTagColor(written) : undefined;
  const custom = parsed?.customColor?.$refText;
  if (!parsed || (parsed.color && !validColorLiteral(parsed.color)) ||
    (custom !== undefined && !workspace.hasCustomColor(custom))) {
    throw new InvalidWriteError('color', `${quote(value)} is not a valid color literal, theme color or declared custom color`);
  }
  return written;
}

/**
 * Style values of an element or a relationship: each field must be exactly one
 * property value the grammar accepts for it (keyword sets, colors, a
 * percentage, an icon, a boolean), plus the checks of
 * {@link checkParsedStyleValue}.  Empty strings are treated as unset, as the
 * code generator does.
 */
export function checkStyle(
  style: object | undefined,
  target: 'element' | 'relationship',
  workspace: WorkspaceIndex | undefined,
  field = 'style',
  allowNull = false,
): void {
  if (!style) return;
  for (const [key, value] of Object.entries(style) as Array<[string, unknown]>) {
    if (value === undefined) continue;
    const path = `${field}.${key}`;
    if (!STYLE_FIELDS[target].has(key)) {
      throw new InvalidWriteError(path, `unknown ${target} style field; expected one of ${[...STYLE_FIELDS[target]].join(', ')}`);
    }
    if (allowNull && value === null) continue;
    if (key === 'multiple') {
      if (typeof value !== 'boolean') throw new InvalidWriteError(path, `${quote(value)} is not a boolean`);
      continue;
    }
    if (typeof value !== 'string') throw new InvalidWriteError(path, `${quote(value)} is not a string`);
    if (value === '') continue;
    if (containsComment(value)) {
      throw new InvalidWriteError(path, `${quote(value)} contains a comment; expected the style value alone`);
    }
    const property = parseStyleProperty(target, key, value);
    if (!property) throw new InvalidWriteError(path, `${quote(value)} is not ${expectedStyleValue(key)}`);
    checkParsedStyleValue(property, key, value, workspace, path);
  }
}

/** Check the shape and nullable leaves of a declaration update's style patch. */
export function checkDeclarationStylePatch(style: unknown, target: 'element' | 'relationship', workspace?: WorkspaceIndex): void {
  if (style === undefined) return;
  if (style === null || typeof style !== 'object' || Array.isArray(style) ||
    (Object.getPrototypeOf(style) !== Object.prototype && Object.getPrototypeOf(style) !== null)) {
    throw new InvalidWriteError('style', 'expected a style patch object');
  }
  checkStyle(style, target, workspace, 'style', true);
}

/**
 * Text naming a value in the detail of a link rejection; it never throws.
 * The JSON text when `JSON.stringify` renders the value (`undefined` when it
 * renders nothing), else `String(value)` (a BigInt, a cyclic object), else —
 * when converting the value throws too — its type alone, read with `typeof`
 * and without calling anything on the value.
 */
function nameLinkValue(value: unknown): string {
  try {
    return `${JSON.stringify(value)}`;
  } catch {
    try {
      return String(value);
    } catch {
      return `a value of type ${typeof value}`;
    }
  }
}

/**
 * Links of a write: `links` omitted (`undefined`) or an array; each position,
 * from 0 to `length - 1` (an empty position of a sparse array included), an
 * object whose URL is one of the LikeC4 URI forms (`scheme://…`, `/…`, `./…`,
 * `../…`, `@alias/…`) without whitespace, and whose label — when given and
 * not `undefined` — is a string.  Positions are checked in index order, the
 * URL of a link before its label.  Every write operation that accepts links
 * calls it with the other value checks of the call, before anything changes.
 *
 * @throws {InvalidWriteError} on `<field>` when `links` is not an array
 *   (`null` included), on `<field>[i].url` when the position holds no object
 *   or its URL is missing, not a string or not a link URL, on
 *   `<field>[i].label` when the label is not a string
 */
export function checkLinks(links: unknown, field = 'links'): void {
  if (links === undefined) return;
  if (!Array.isArray(links)) {
    throw new InvalidWriteError(field, `expected an array of links, got ${nameLinkValue(links)}`);
  }
  for (let i = 0; i < links.length; i++) {
    // A position without an own item is empty, whatever the prototype holds there.
    const link: unknown = Object.hasOwn(links, i) ? links[i] : undefined;
    const url: unknown = typeof link === 'object' && link !== null ? (link as { url?: unknown }).url : undefined;
    if (typeof url !== 'string' || !isLinkUrl(url)) {
      throw new InvalidWriteError(
        `${field}[${i}].url`,
        `${nameLinkValue(url)} is not a link URL: expected 'scheme://…', a relative path ('/…', './…', '../…') or '@alias/…' without whitespace`,
      );
    }
    const label: unknown = (link as { label?: unknown }).label;
    if (label !== undefined && typeof label !== 'string') {
      throw new InvalidWriteError(`${field}[${i}].label`, `${nameLinkValue(label)} is not a string`);
    }
  }
}

// ---------------------------------------------------------------------------
// View rules
// ---------------------------------------------------------------------------

/** An `include` / `exclude` rule of a view as a write gives it: kind and expression text (D23). */
export interface ViewRuleText {
  kind: ViewRuleKeyword;
  /** The predicates written after the keyword, e.g. `app.api, app.db` or `* where tag is #next` */
  expression: string;
}

/**
 * The predicates of a global group, written in the global scope of a
 * document: those of a predicate group parse as an element view's, those
 * of a dynamic predicate group as a dynamic view's; references resolve as
 * LikeC4 scopes `global { }` — an element, then a deployment node, then an
 * instance — from `scope`, the block (or document root) they are written in.
 */
export interface GlobalScopePlace {
  type: 'element' | 'dynamic';
  scope: ViewAstNode;
}

/** Where the predicates of an `include` / `exclude` rule are written: a view body, or a global group. */
export type RuleBodyPlace = ViewBodyPlace | GlobalScopePlace;

/** Rule kinds each view type has (a dynamic view has no `exclude`). */
const RULE_KINDS: Readonly<Record<IncludeViewType, readonly ViewRuleKeyword[]>> = {
  element: ['include', 'exclude'],
  dynamic: ['include'],
  deployment: ['include', 'exclude'],
};

/** The AST types of a relation expression (the subject of a relation predicate). */
export const RELATION_EXPRESSIONS: ReadonlySet<string> = new Set([
  'DirectedRelationExpr',
  'OutgoingRelationExpr',
  'IncomingRelationExpr',
  'InOutRelationExpr',
]);

/**
 * Whether LikeC4 1.60.0 stops computing every view that uses a global
 * predicate group of `groupType` when a predicate of the group holds a
 * reference linking to `target` (D208, verified against 1.60.0): every
 * target in the deployment model — a deployment node, an instance, or an
 * element reached through an instance — except at an end of a relation
 * predicate of a dynamic predicate group, which LikeC4 computes.
 */
export function dropsConsumingViews(groupType: 'element' | 'dynamic', target: LinkedTarget, inRelation: boolean): boolean {
  return 'deployment' in target && !(groupType === 'dynamic' && inRelation);
}

/** Whether `node` is written inside a relation predicate (`a -> b` and its forms) below `top`. */
export function isInRelationExpression(node: { $container?: unknown }, top: object): boolean {
  for (let up = node.$container as { $type?: string; $container?: unknown } | undefined; up && up !== top; up = up.$container as typeof up) {
    if (RELATION_EXPRESSIONS.has(up.$type ?? '')) return true;
  }
  return false;
}

/** What a cross-reference of a predicate links to, by `<container type>:<property>` (LikeC4 `getReferenceType`). */
type ReferenceRole =
  | 'relationshipKind'
  | 'elementKind'
  /** `where kind is …`: an element kind or a deployment node kind */
  | 'kind'
  | 'tag'
  | 'anyView'
  | 'dynamicView'
  | 'elementView'
  /** custom colors and library icons: checked with the `with` properties */
  | 'style';

const REFERENCE_ROLES: Readonly<Record<string, ReferenceRole>> = {
  'OutgoingRelationExpr:kind': 'relationshipKind',
  'RelationKindDotRef:kind': 'relationshipKind',
  'WhereRelationKind:value': 'relationshipKind',
  'ElementKindExpression:kind': 'elementKind',
  'WhereElementKind:value': 'kind',
  'WhereRelationParticipantKind:value': 'kind',
  'TagRef:tag': 'tag',
  'ViewRef:view': 'anyView',
  'DynamicViewRef:view': 'dynamicView',
  'ElementViewRef:view': 'elementView',
  'ColorProperty:customColor': 'style',
  'IconColorProperty:customColor': 'style',
  'IconProperty:libicon': 'style',
};

/** A range `[offset, end)` of a written text. */
export interface TextRange {
  offset: number;
  end: number;
}

/** The references and `with` properties of a parsed rule, in source order, each with its range in the parsed source. */
interface RuleContents {
  /** Element (or deployment) references: the outermost `FqnRef` of each */
  refs: Array<{ text: string; inRelation: boolean; range: TextRange }>;
  /** Kind, tag and view references */
  named: Array<{ role: Exclude<ReferenceRole, 'style'>; text: string; range: TextRange }>;
  /** Style properties of `with { … }` bodies, with the style class of their subject */
  styles: Array<{ property: ParsedAstNode; target: 'element' | 'relationship' }>;
  /** The `with { … }` bodies themselves */
  bodies: ParsedAstNode[];
}

/** The range of a parsed node in its parsed source. */
function nodeRange(node: unknown): TextRange {
  const cst = (node as { $cstNode?: { offset?: number; end?: number } } | undefined)?.$cstNode;
  return { offset: cst?.offset ?? 0, end: cst?.end ?? 0 };
}

/**
 * When a failure of a rule's predicates fires for a write of one part of
 * the rule (lc4m-64 US-2):
 * - `rule` — the rule as a whole: its kind, or a text that is not exactly
 *   one rule of the kind;
 * - `local` — a value, a reference or a declared name inside one range:
 *   it fires for the write whose written range holds it;
 * - `wrapper` — `with` is not allowed at the place or on the item's
 *   expression form (`exclude`, deployment view, a wildcard / `element.kind`
 *   / `element.tag` in a dynamic view or dynamic predicate group,
 *   `element.kind` / `element.tag` anywhere): it fires for a write that
 *   puts a value into `with`, or that changes an expression keeping a `with`;
 * - `icon` — one `with` body gives an `icon` more than once: it fires for a
 *   write that puts the icons there;
 * - `itemForm` — a relation predicate where none is allowed.
 */
export type RuleFailureScope = 'rule' | 'local' | 'wrapper' | 'icon' | 'itemForm';

/** One failure of the checks of an `include` / `exclude` rule ({@link collectRuleFailures}). */
export interface RuleFailure {
  /** What the failure is about, in the coordinates of the expression text */
  range: TextRange;
  scope: RuleFailureScope;
  /** The released message of the failure */
  detail: string;
  /** The field the released check names: the rule kind, or the expression */
  on: 'kind' | 'expression';
}

/**
 * The admissibility check of an `include` / `exclude` rule written into the
 * body of a view (D23, D34, D35): an existing view's body, or that of a view
 * about to be added (`addView` includes).  In order:
 *
 *  1. form — `rule.expression` parses to exactly one rule of `rule.kind`,
 *     a kind the view type has (element and deployment views: include /
 *     exclude; dynamic views: include), and does not end with a trailing
 *     comma (the next line of the body would join the rule);
 *  2. structure — rejected are what LikeC4 reports or silently drops:
 *     `with` in an `exclude` rule, `with` on `element.kind` /
 *     `element.tag`, a relation predicate in a dynamic view, `with` on a
 *     wildcard, kind or tag in a dynamic view, and `with` in a deployment
 *     view;
 *  3. references — every element reference resolves at the place as LikeC4
 *     scopes it (see {@link ViewReferenceResolver}); in a deployment view
 *     a model reference only inside a relation predicate of an `exclude`
 *     rule, and a reference into an instance's internals only inside a
 *     relation predicate (LikeC4 1.60.0 `checkFqnRefExpr`,
 *     `checkRelationExpr`); every
 *     `navigateTo` names a view of a type its place accepts (any view from
 *     an element `with`, a dynamic view from a relation `with`);
 *  4. declarations — element kinds, tags and relationship kinds are
 *     declared by a specification (`where kind is …` accepts an element or
 *     a deployment node kind);
 *  5. `with` properties — each style property passes the checks of
 *     {@link checkStyle} for the subject's class (declared custom colors,
 *     library icons, no `file://` icon URI, opacity within 0%..100%), and a
 *     body gives an icon at most once.
 *
 * The expression is written as given; nothing is regenerated.
 *
 * @param place     - The view body the rule is written into
 * @param fields    - Error fields: `kind` for the rule kind, `expression` for every other failure
 * @param options   - `unresolved: 'binding'` (a written rule re-checked under another view type, lc4m-59 US-4):
 *                    a reference that does not resolve at the place is not refused here — what it links
 *                    to before and after the write is the Binding rule's to judge
 * @throws {InvalidWriteError} on `fields.kind` or `fields.expression`
 */
export function checkViewRule(
  rule: ViewRuleText,
  place: RuleBodyPlace,
  resolver: ViewReferenceResolver,
  workspace: WorkspaceIndex,
  fields: { kind: string; expression: string },
  options: { unresolved?: 'refuse' | 'binding' } = {},
): void {
  const [first] = collectRuleFailures(rule, place, resolver, workspace, options);
  if (first) throw new InvalidWriteError(first.on === 'kind' ? fields.kind : fields.expression, first.detail);
}

/**
 * Every failure of the checks {@link checkViewRule} makes of `rule` at
 * `place`, in the order it makes them — the first is the one
 * {@link checkViewRule} throws, with the same message — each with its
 * range in the expression text and its {@link RuleFailureScope}.  A rule
 * kind the place does not have, or a text that is not exactly one rule of
 * the kind, is the only failure.  Empty when the rule passes.
 *
 * @param options - As for {@link checkViewRule}
 */
export function collectRuleFailures(
  rule: ViewRuleText,
  place: RuleBodyPlace,
  resolver: ViewReferenceResolver,
  workspace: WorkspaceIndex,
  options: { unresolved?: 'refuse' | 'binding' } = {},
): RuleFailure[] {
  const refuseUnresolved = options.unresolved !== 'binding';
  const { kind, expression } = rule;
  const whole: TextRange = { offset: 0, end: typeof expression === 'string' ? expression.length : 0 };
  const allowed = RULE_KINDS[place.type];
  if (!allowed.includes(kind)) {
    return [{ range: whole, scope: 'rule', on: 'kind', detail: `${quote(kind)} is not a rule kind of a ${place.type} view: expected ${allowed.join(' or ')}` }];
  }

  // (1) Form
  const parsed = typeof expression === 'string' ? parseViewRule(kind, expression, place.type) : undefined;
  const list = parsed?.exprs ?? parsed?.expr;
  if (!list) {
    return [{
      range: whole,
      scope: 'rule',
      on: 'expression',
      detail: `${quote(expression)} is not exactly one ${kind} rule of a ${place.type} view: expected its predicates, such as '*' or 'app.api, app.db'`,
    }];
  }
  // The rule's CST starts at its keyword, written right before one space and the expression.
  const base = nodeRange(parsed).offset + kind.length + 1;
  const failures: RuleFailure[] = [];
  // The expression is serialised once, by the first failure, not once per failure.
  let quoted: string | undefined;
  const prefixed = (detail: string): string => `${(quoted ??= quote(expression))}: ${detail}`;
  const failAt = (scope: RuleFailureScope, at: TextRange) => (detail: string): void => {
    failures.push({ range: { offset: at.offset - base, end: at.end - base }, scope, on: 'expression', detail: prefixed(detail) });
  };
  const items: ParsedAstNode[] = [];
  for (let node: ParsedAstNode | undefined = list; node; node = node.prev as ParsedAstNode | undefined) {
    const value = node.value as ParsedAstNode | undefined;
    if (!value) {
      failures.push({
        range: whole,
        scope: 'rule',
        on: 'expression',
        detail: prefixed('ends with a trailing comma, which would join the next line of the view body to the rule'),
      });
      continue;
    }
    items.unshift(value);
  }

  // (2) Structure
  for (const item of items) checkRuleItemStructure(item, kind, place.type, (scope) => failAt(scope, nodeRange(item)));

  const contents: RuleContents = { refs: [], named: [], styles: [], bodies: [] };
  for (const item of items) collectRuleContents(item, false, contents, (at) => failAt('local', at));

  // (3) References
  for (const { text, inRelation, range } of contents.refs) {
    const fail = failAt('local', range);
    if ('scope' in place) {
      const target = resolver.resolveGlobalScopeText(text, place.scope);
      if (target === undefined) {
        if (refuseUnresolved) fail(`'${text}' does not resolve to an element, deployment node or instance (unknown, or not unique where it is written)`);
      } else if (dropsConsumingViews(place.type, target, inRelation)) {
        fail(
          `'${text}' links into the deployment model (a deployment node, an instance, or an element through an instance): LikeC4 stops computing every view that uses a global predicate group with it`,
        );
      }
    } else if (place.type === 'deployment') {
      const target = resolver.resolveDeploymentText(place, text);
      if (!target) {
        if (refuseUnresolved) fail(`'${text}' does not resolve to a deployment node, instance or element in this view`);
      }
      else if ('model' in target) {
        if (kind === 'include' || !inRelation) {
          fail(`'${text}' is a model reference, which LikeC4 allows in a deployment view only inside a relation predicate of an exclude rule`);
        }
      } else if (target.element !== undefined && !inRelation) {
        fail(`'${text}' refers into the internals of instance '${target.deployment}': expected a deployment node or instance`);
      }
    } else if (refuseUnresolved && resolver.resolveElementText(place, text) === undefined) {
      fail(`'${text}' does not resolve to an element in this view (unknown, or not unique where it is written)`);
    }
  }
  for (const { role, text, range } of contents.named) {
    if (role !== 'anyView' && role !== 'dynamicView' && role !== 'elementView') continue;
    const viewRole = role === 'anyView' ? 'any' : role === 'dynamicView' ? 'dynamic' : 'element';
    if (refuseUnresolved && resolver.resolveViewText(text, viewRole) === undefined) {
      failAt('local', range)(
        viewRole === 'any'
          ? `navigateTo '${text}' is not a declared view`
          : `navigateTo '${text}' is not a declared ${viewRole} view, which is what LikeC4 accepts here`,
      );
    }
  }

  // (4) Declarations
  for (const { role, text, range } of contents.named) {
    const fail = failAt('local', range);
    switch (role) {
      case 'relationshipKind':
        if (!resolver.isRelationshipKind(text)) fail(`relationship kind '${text}' is not declared by a specification of the loaded files`);
        break;
      case 'elementKind':
        if (!resolver.isElementKind(text)) fail(`element kind '${text}' is not declared by a specification of the loaded files`);
        break;
      case 'kind':
        if (!resolver.isElementOrDeploymentNodeKind(text)) {
          fail(`'${text}' is neither an element kind nor a deployment node kind declared by a specification of the loaded files`);
        }
        break;
      case 'tag': {
        const name = text.replace(/^#/, '');
        if (!resolver.isTag(name)) fail(`tag '${name}' is not declared by a specification of the loaded files`);
        break;
      }
    }
  }

  // (5) `with` properties: the property checks of LikeC4 1.60.0
  // (`property-checks.ts`), the one on the body included: an icon is given
  // once (`Icon must be defined once`).
  for (const body of contents.bodies) {
    const icons = ((body.props ?? []) as ParsedAstNode[]).filter((p) => p.$type === 'IconProperty');
    if (icons.length > 1) failAt('icon', nodeRange(body))("gives an icon more than once in one 'with' body; LikeC4 reports: Icon must be defined once");
  }
  for (const { property, target } of contents.styles) {
    const key = String(property.key);
    if (!STYLE_FIELDS[target].has(key)) continue;
    const value = (property.$cstNode?.text ?? '').slice(key.length).trim();
    try {
      checkParsedStyleValue(property as unknown as ParsedStyleProperty, key, value, workspace, '');
    } catch (error) {
      if (!(error instanceof InvalidWriteError)) throw error;
      const at = nodeRange(property);
      failures.push({ range: { offset: at.offset - base, end: at.end - base }, scope: 'local', on: 'expression', detail: error.detail });
    }
  }
  return failures;
}

/** Step (2) of {@link collectRuleFailures} for one predicate item: each failure through `fail` with its scope, in order. */
function checkRuleItemStructure(
  item: ParsedAstNode,
  kind: ViewRuleKeyword,
  type: IncludeViewType,
  fail: (scope: 'wrapper' | 'itemForm') => (detail: string) => void,
): void {
  const custom = item.$type === 'FqnExprWith' || item.$type === 'RelationExprWith' ? item : undefined;
  let subject = custom ? (custom.subject as ParsedAstNode) : item;
  if (subject.$type === 'FqnExprWhere' || subject.$type === 'RelationExprWhere') subject = subject.subject as ParsedAstNode;
  if (type === 'dynamic' && RELATION_EXPRESSIONS.has(subject.$type)) {
    fail('itemForm')('a relation predicate, which LikeC4 drops from the include rules of a dynamic view');
  }
  if (!custom) return;
  const wrapper = fail('wrapper');
  if (type === 'deployment') wrapper("uses 'with', which LikeC4 does not apply in deployment views");
  if (kind === 'exclude') wrapper("uses 'with' in an exclude rule, which LikeC4 reports as invalid");
  const untargeted = subject.$type === 'ElementKindExpression' || subject.$type === 'ElementTagExpression';
  if (type === 'dynamic' && (untargeted || subject.$type === 'WildcardExpression')) {
    wrapper("uses 'with' on a wildcard, element.kind or element.tag, which LikeC4 ignores in dynamic views");
  }
  if (untargeted) wrapper("uses 'with' on element.kind or element.tag; LikeC4 expects a reference to a specific element");
}

/** Collect the references and `with` properties below `node` (steps 3 to 5 of {@link collectRuleFailures}); a reference that cannot be checked fails through `fail`. */
function collectRuleContents(
  node: ParsedAstNode,
  inRelation: boolean,
  contents: RuleContents,
  fail: (at: TextRange) => (detail: string) => void,
): void {
  if (node.$type === 'FqnRef') {
    contents.refs.push({ text: resolveFqnRef(node), inRelation, range: nodeRange(node) });
    return;
  }
  if (node.$type === 'CustomElementProperties' || node.$type === 'CustomRelationProperties') {
    contents.bodies.push(node);
    const target = node.$type === 'CustomElementProperties' ? 'element' : 'relationship';
    for (const property of (node.props ?? []) as ParsedAstNode[]) contents.styles.push({ property, target });
  }
  const relation = inRelation || RELATION_EXPRESSIONS.has(node.$type);
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('$')) continue;
    for (const child of Array.isArray(value) ? value : [value]) {
      if (typeof child !== 'object' || child === null) continue;
      if ('$refText' in child) {
        const id = `${node.$type}:${key}`;
        const role = REFERENCE_ROLES[id];
        const refNode = (child as { $refNode?: unknown }).$refNode;
        const range = refNode ? nodeRange({ $cstNode: refNode }) : nodeRange(node);
        if (role === undefined) fail(range)(`holds a reference (${id}) that cannot be checked`);
        else if (role !== 'style') contents.named.push({ role, text: String((child as { $refText: unknown }).$refText), range });
      } else if (typeof (child as { $type?: unknown }).$type === 'string') {
        collectRuleContents(child as ParsedAstNode, relation, contents, fail);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// One part of a rule (lc4m-64): exactly-one probes and item checks
// ---------------------------------------------------------------------------

/**
 * A parsed probe of a written text: the probe text, where it starts in the
 * parsed source, and the parsed nodes of the construct a written text must
 * be exactly one of (the items of a rule, the operands of a condition, …).
 */
export interface ExactlyOneProbe {
  text: string;
  /** The offset of the probe text in the parsed source (the CST offsets of `nodes`) */
  base: number;
  nodes: readonly ParsedAstNode[];
}

/**
 * The parsed node that a written text forms in its probe, when it forms
 * exactly one: a node of `probe.nodes` whose CST range is the text's range
 * in the probe, surrounding whitespace aside.  This rejects trailing text, a
 * second item or a second condition, and a text the probe does not parse.
 *
 * @param probe - The probe built from the final neighbours; undefined when it does not parse
 * @param text  - The range of the written text in `probe.text`
 * @param what  - What the text must be, for the message (`item`, `condition`)
 * @throws {InvalidWriteError} on `field`
 */
export function isExactlyOne(probe: ExactlyOneProbe | undefined, text: TextRange, field: string, what: string): ParsedAstNode {
  const source = probe?.text ?? '';
  let { offset, end } = text;
  while (offset < end && /\s/.test(source[offset]!)) offset++;
  while (end > offset && /\s/.test(source[end - 1]!)) end--;
  const node = probe?.nodes.find((candidate) => {
    const range = nodeRange(candidate);
    return range.offset - probe.base === offset && range.end - probe.base === end;
  });
  if (!node) throw new InvalidWriteError(field, `${quote(source.slice(text.offset, text.end))} is not exactly one ${what}`);
  return node;
}

/** The items of the one `kind` rule `expression` forms in a body of `type`, with the offset of the expression in the parsed source. */
function parseRuleItems(kind: ViewRuleKeyword, expression: string, type: IncludeViewType): { items: ParsedAstNode[]; base: number } | undefined {
  const parsed = parseViewRule(kind, expression, type);
  const list = parsed?.exprs ?? parsed?.expr;
  if (!list) return undefined;
  const items: ParsedAstNode[] = [];
  for (let node: ParsedAstNode | undefined = list; node; node = node.prev as ParsedAstNode | undefined) {
    const value = node.value as ParsedAstNode | undefined;
    if (value) items.unshift(value);
  }
  // The rule's CST starts at its keyword, written right before one space and the expression.
  return { items, base: nodeRange(parsed).offset + kind.length + 1 };
}

/**
 * The probe of a rule's item list: `expression`, the predicates of a `kind`
 * rule after a write (the final neighbours with the written item), parsed in
 * a body of `type`; its nodes are the items.  Undefined when it is not one
 * rule.  For {@link isExactlyOne}.
 */
export function ruleItemProbe(kind: ViewRuleKeyword, expression: string, type: IncludeViewType): ExactlyOneProbe | undefined {
  const parsed = parseRuleItems(kind, expression, type);
  return parsed && { text: expression, base: parsed.base, nodes: parsed.items };
}

/** A range of a candidate item that a write wrote, with the field a failure inside it is reported on. */
export interface WrittenRange extends TextRange {
  field: string;
}

/** The final item of a write, checked at its place by {@link checkRuleItemAt}. */
export interface ItemCandidate {
  /** The kind of the item's rule */
  kind: ViewRuleKeyword;
  /** The item's text after the write */
  text: string;
  place: RuleBodyPlace;
  resolver: ViewReferenceResolver;
  workspace: WorkspaceIndex;
}

/** The contexts of an item write (lc4m-64 US-2, «Context of an item's parts»). */
export interface ItemWriteContexts {
  /** The item's text before the write; undefined for an add or a full replacement, which writes the whole item */
  before?: string;
  /** Whether the write puts a non-null value into the item's `with` */
  writesWith: boolean;
  /** Whether the write writes `style.icon` */
  writesIcon: boolean;
}

/** Whether `inner` lies inside `outer`. */
function within(inner: TextRange, outer: TextRange): boolean {
  return inner.offset >= outer.offset && inner.end <= outer.end;
}

/** The class of the expression of a parsed item: a relation or an element expression. */
function itemClass(item: ParsedAstNode): 'element' | 'relation' {
  let subject = item;
  if (subject.$type === 'FqnExprWith' || subject.$type === 'RelationExprWith') subject = subject.subject as ParsedAstNode;
  if (subject.$type === 'FqnExprWhere' || subject.$type === 'RelationExprWhere') subject = subject.subject as ParsedAstNode;
  return RELATION_EXPRESSIONS.has(subject.$type) ? 'relation' : 'element';
}

/** The `kind` leaves below `node` whose namespace depends on the item's class (`kind is …` of an element or a relation predicate). */
function classKindLeaves(node: ParsedAstNode, leaves: ParsedAstNode[] = []): ParsedAstNode[] {
  if (node.$type === 'WhereElementKind' || node.$type === 'WhereRelationKind') leaves.push(node);
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('$')) continue;
    for (const child of Array.isArray(value) ? value : [value]) {
      if (typeof child === 'object' && child !== null && !('$refText' in child) && typeof (child as { $type?: unknown }).$type === 'string') {
        classKindLeaves(child as ParsedAstNode, leaves);
      }
    }
  }
  return leaves;
}

/**
 * The check of one item of an `include` / `exclude` rule after a write
 * (US-2, INV-3): the checks {@link collectRuleFailures} makes of the final
 * item at its place, each failure by its scope:
 * - an add or a full replacement (`fields.item`): every failure, on the item;
 * - a patch (`fields.patch`): `local` — on the field of the written range
 *   that holds it, ignored in an untouched range unless the expression
 *   changes; `wrapper` — on `<patch>.with` when the write puts a value into
 *   `with`, else on `<patch>.expression` when the expression changes and a
 *   `with` is kept, else ignored; `icon` — on `<patch>.with.style.icon` when
 *   the patch writes the icon, else ignored; `itemForm` — on
 *   `<patch>.expression` when the expression changes; a text that is not
 *   one rule — on `<patch>.expression` when the expression changes, else on
 *   the first written range.  After an expression change that turns an
 *   element expression into a relation expression or the reverse, a
 *   `kind is …` leaf whose value the write does not cover (its operator
 *   alone may be rewritten) would name another namespace (element or deployment
 *   node kinds, relationship kinds), so another declaration: rejected on
 *   `<patch>.expression`.
 *
 * Parts a patch keeps are re-judged only when the expression changes (Q10).
 *
 * @param written - For a patch, the ranges of `candidate.text` it wrote, each with its field
 * @throws {InvalidWriteError} on the field of the failure
 */
export function checkRuleItemAt(
  candidate: ItemCandidate,
  written: readonly WrittenRange[],
  contexts: ItemWriteContexts,
  fields: { item: string } | { patch: string },
): void {
  const { kind, text, place, resolver, workspace } = candidate;
  const failures = collectRuleFailures({ kind, expression: text }, place, resolver, workspace);
  if ('item' in fields) {
    const [first] = failures;
    if (first) throw new InvalidWriteError(fields.item, first.detail);
    return;
  }
  const expressionField = `${fields.patch}.expression`;
  const expressionChanged = written.some((range) => range.field === expressionField);
  for (const failure of failures) {
    switch (failure.scope) {
      case 'rule':
        throw new InvalidWriteError(expressionChanged || written.length === 0 ? expressionField : written[0]!.field, failure.detail);
      case 'itemForm':
        if (expressionChanged) throw new InvalidWriteError(expressionField, failure.detail);
        break;
      case 'wrapper':
        if (contexts.writesWith) throw new InvalidWriteError(`${fields.patch}.with`, failure.detail);
        if (expressionChanged) throw new InvalidWriteError(expressionField, failure.detail);
        break;
      case 'icon':
        if (contexts.writesIcon) throw new InvalidWriteError(`${fields.patch}.with.style.icon`, failure.detail);
        break;
      case 'local': {
        const range = written.find((r) => within(failure.range, r));
        if (range) throw new InvalidWriteError(range.field, failure.detail);
        if (expressionChanged) throw new InvalidWriteError(expressionField, failure.detail);
        break;
      }
    }
  }
  if (!expressionChanged || contexts.before === undefined) return;
  const before = parseRuleItems(kind, contexts.before, place.type);
  const after = parseRuleItems(kind, text, place.type);
  const [old] = before?.items ?? [];
  const [final] = after?.items ?? [];
  if (!old || !final || itemClass(old) === itemClass(final)) return;
  for (const leaf of classKindLeaves(final)) {
    // The leaf names what its reference says: rewritten when the write covers the reference.
    const reference = leaf.value as { $refText?: unknown; $refNode?: unknown } | undefined;
    const at = reference?.$refNode ? nodeRange({ $cstNode: reference.$refNode }) : nodeRange(leaf);
    const range = { offset: at.offset - after!.base, end: at.end - after!.base };
    if (written.some((r) => within(range, r))) continue;
    const name = String(reference?.$refText ?? '');
    throw new InvalidWriteError(
      expressionField,
      `${quote(text)}: the kept condition 'kind is ${name}' would name ${
        itemClass(final) === 'relation' ? 'a relationship kind' : 'an element or deployment node kind'
      } after the expression change, not the ${itemClass(old) === 'relation' ? 'relationship kind' : 'element or deployment node kind'} it names now`,
    );
  }
}

// ---------------------------------------------------------------------------
// Rules of every kind (D177, FR-002)
// ---------------------------------------------------------------------------

/**
 * Where a rule is written:
 * - `view` — the top level of a view body, or a group inside it (`group`
 *   true); references resolve in the view's scope;
 * - `global` — the shared styles of a `views` block or a global group;
 *   references resolve in the global scope from `scope`, the block (or the
 *   document root) the rule is written in.
 */
export type RuleSpecPlace =
  | { scope: 'view'; view: ViewBodyPlace; group?: boolean }
  | { scope: 'global'; container: 'viewsBlock' | 'predicateGroup' | 'dynamicPredicateGroup' | 'styleGroup'; node: ViewAstNode };

/** The rule kinds of a {@link ViewRuleSpec}. */
const SPEC_KINDS: readonly string[] = ['include', 'exclude', 'style', 'group', 'rank', 'includeAncestors', 'globalPredicate', 'globalStyle'];

/** The values of `rank`. */
const RANK_VALUES: readonly string[] = ['same', 'min', 'max', 'source', 'sink'];

/**
 * The admissibility check of a rule of any kind written at `place`
 * (FR-002, D186): what LikeC4 1.60.0 would report as an error or drop
 * silently is rejected before writing.  In order:
 *
 *  1. kind — one of the kinds a write takes (`autoLayout` is written with
 *     `updateView`), and one the container holds (KT, see
 *     {@link CONTAINER_KINDS}): no `group` or `rank` outside element views,
 *     no `includeAncestors` outside deployment views, no global reference
 *     in deployment views, no `exclude` in dynamic views and dynamic
 *     predicate groups, only predicates, global predicates and groups in a
 *     group;
 *  2. `include` / `exclude` — {@link checkViewRule} at the place (a global
 *     group's predicates as an element or dynamic view's, resolved in the
 *     global scope);
 *  3. `style` / `rank` targets — exactly one comma-separated list of element
 *     expressions (no `where`, `with`, relation, trailing comma or further
 *     text); each reference resolves at the place (view scope; in a
 *     deployment view a node, an instance, an element through an instance
 *     or a model element, which LikeC4 applies to their instances (D213);
 *     the global scope elsewhere, where a target linking to a deployment
 *     node or instance is rejected: LikeC4 drops it from the style);
 *     `element.kind` / `element.tag` name declared kinds and tags, and are
 *     rejected in a deployment view's style (LikeC4 drops the view);
 *  4. style fields, group `color` / `border` / `opacity` — the element
 *     style checks ({@link checkStyle});
 *  5. a `rank same` — its element-reference targets share one written
 *     parent (RS, {@link sameWrittenParents}; LikeC4 error `All targets must
 *     have the same parent rank same`); a rank value is one of `same`, `min`,
 *     `max`, `source`, `sink`;
 *  6. a global reference — a name (one `Id` token) that resolves to a
 *     definition of the type the place accepts (GR);
 *  7. a style `notation` is a `TextInput` (MarkdownOrString); a group
 *     `title` is a string, line breaks allowed: it is written as one
 *     literal with exactly the given content (lc4m-64 US-6);
 *  8. a group's rules — each checked as a rule of a group, recursively.
 *
 * @param field - The error field of the rule (`rule`, `mutations[i].rule`, `rules[2]`); failures name `<field>.<property>`,
 *                or `<property>` when `field` is `''` (a global style, whose fields are the operation's)
 * @throws {InvalidWriteError} naming the offending field
 */
export function checkRuleSpec(
  spec: ViewRuleSpec,
  place: RuleSpecPlace,
  resolver: ViewReferenceResolver,
  workspace: WorkspaceIndex,
  field: string,
): void {
  // A failure names `<field>.<property>`, or the property alone when `field` is ''.
  const at = (property: string): string => (field === '' ? property : `${field}.${property}`);
  if (typeof spec !== 'object' || spec === null) throw new InvalidWriteError(field, `${quote(spec)} is not a rule`);
  const kind: unknown = spec.kind;
  if (kind === 'autoLayout') {
    throw new InvalidWriteError(at('kind'), "'autoLayout' is written with updateView({ autoLayout }), not as a rule");
  }
  if (typeof kind !== 'string' || !SPEC_KINDS.includes(kind)) {
    throw new InvalidWriteError(at('kind'), `${quote(kind)} is not a rule kind: expected one of ${SPEC_KINDS.join(', ')}`);
  }
  const container: RuleContainer =
    place.scope === 'global' ? place.container : place.group ? 'group' : viewContainer(place.view.type);
  if (!containerAllows(container, spec.kind)) {
    throw new InvalidWriteError(at('kind'), `${quote(kind)} is not a rule kind of ${CONTAINER_NAMES[container]}`);
  }
  const string = (key: string, value: unknown): string => {
    if (typeof value !== 'string') throw new InvalidWriteError(at(key), `${quote(value)} is not a string`);
    return value;
  };

  switch (spec.kind) {
    case 'include':
    case 'exclude': {
      const body: RuleBodyPlace =
        place.scope === 'view'
          ? place.view
          : { type: place.container === 'dynamicPredicateGroup' ? 'dynamic' : 'element', scope: place.node };
      checkViewRule(spec, body, resolver, workspace, { kind: at('kind'), expression: at('expression') });
      return;
    }
    case 'style':
      checkRuleTargets(string('targets', spec.targets), 'style', place, resolver, at('targets'));
      if (spec.style !== undefined && (typeof spec.style !== 'object' || spec.style === null)) {
        throw new InvalidWriteError(at('style'), `${quote(spec.style)} is not a style`);
      }
      checkStyle(spec.style, 'element', workspace, at('style'));
      if (spec.notation !== undefined) formatNotation(spec.notation, { indent: '' }, at('notation'));
      return;
    case 'group': {
      // A group title may hold line breaks (US-6): it is written as one literal with exactly the given content.
      if (spec.title !== undefined) string('title', spec.title);
      checkGroupProps(spec, workspace, field);
      if (spec.rules !== undefined && !Array.isArray(spec.rules)) {
        throw new InvalidWriteError(at('rules'), `${quote(spec.rules)} is not a list of rules`);
      }
      if (place.scope !== 'view') return;
      (spec.rules ?? []).forEach((rule, i) =>
        checkRuleSpec(rule, { scope: 'view', view: place.view, group: true }, resolver, workspace, at(`rules[${i}]`)),
      );
      return;
    }
    case 'rank': {
      if (spec.value !== undefined && !RANK_VALUES.includes(spec.value as string)) {
        throw new InvalidWriteError(at('value'), `${quote(spec.value)} is not a rank value: expected one of ${RANK_VALUES.join(', ')}`);
      }
      const chains = checkRuleTargets(string('targets', spec.targets), 'rank', place, resolver, at('targets'));
      if (spec.value === 'same' && !sameWrittenParents(chains)) {
        throw new InvalidWriteError(
          at('targets'),
          `${quote(spec.targets)}: the element targets of 'rank same' must share one written parent (LikeC4 reports: All targets must have the same parent rank same)`,
        );
      }
      return;
    }
    case 'includeAncestors': {
      const value: unknown = spec.value;
      if (typeof value !== 'boolean') throw new InvalidWriteError(at('value'), `${quote(value)} is not a boolean`);
      return;
    }
    case 'globalPredicate':
    case 'globalStyle': {
      const name = string('name', spec.name);
      if (!isLikeC4Id(name)) throw new InvalidWriteError(at('name'), `${quote(name)} is not a name of a global definition (one identifier)`);
      const where = place.scope === 'global' ? 'viewsBlock' : place.view.type;
      if (!resolver.resolveGlobalName(spec.kind, where, name)) {
        const expected =
          spec.kind === 'globalStyle' ? 'a global style or style group' : where === 'dynamic' ? 'a dynamic predicate group' : 'a predicate group';
        throw new InvalidWriteError(at('name'), `${quote(name)} is not ${expected}: LikeC4 could not resolve the reference`);
      }
      return;
    }
  }
}

/** A container named for messages. */
const CONTAINER_NAMES: Readonly<Record<RuleContainer, string>> = {
  elementView: 'an element view',
  dynamicView: 'a dynamic view',
  deploymentView: 'a deployment view',
  group: 'a group',
  viewsBlock: 'the shared styles of a views block',
  predicateGroup: 'a predicate group',
  dynamicPredicateGroup: 'a dynamic predicate group',
  styleGroup: 'a style group',
};

/** The `color`, `border` and `opacity` of a group: the element style checks of each. */
function checkGroupProps(spec: { color?: unknown; border?: unknown; opacity?: unknown }, workspace: WorkspaceIndex, field: string): void {
  const props: Record<string, unknown> = {};
  for (const key of ['color', 'border', 'opacity'] as const) if (spec[key] !== undefined) props[key] = spec[key];
  checkStyle(props as ElementStyle, 'element', workspace, field);
}

/**
 * Step 3 of {@link checkRuleSpec}: the targets of a `style` or `rank` rule
 * at `place`.  Returns the written parent chain of each element-reference
 * target (for RS).
 */
function checkRuleTargets(
  targets: string,
  kind: 'style' | 'rank',
  place: RuleSpecPlace,
  resolver: ViewReferenceResolver,
  field: string,
): Array<Array<string | undefined>> {
  const fail = (detail: string): never => {
    throw new InvalidWriteError(field, `${quote(targets)}: ${detail}`);
  };
  const values = parseRuleTargets(targets, targetsPlace(place), kind);
  if (!values) {
    fail(`is not exactly one list of ${kind} targets: expected element expressions such as '*', 'app.api', 'app.*' or 'element.kind = service', comma-separated`);
  }
  const resolve = targetResolver(place, resolver);
  for (const value of values!) checkTargetValue(value, place, resolver, resolve, fail);
  return valueParentChains(values!, resolve);
}

/** The place key of {@link parseRuleTargets} for `place`. */
function targetsPlace(place: RuleSpecPlace): 'element' | 'dynamic' | 'deployment' | 'viewsBlock' | 'global' {
  return place.scope === 'view' ? place.view.type : place.container === 'viewsBlock' ? 'viewsBlock' : 'global';
}

/**
 * How a target reference resolves at `place`: the view scope (in a
 * deployment view a node, an instance, an element through an instance or a
 * model element), or the global scope from the block it is written in.
 * Deployment results are prefixed `deployment:`.
 */
function targetResolver(place: RuleSpecPlace, resolver: ViewReferenceResolver): (text: string) => string | undefined {
  const deployment = place.scope === 'view' && place.view.type === 'deployment';
  return (text) => {
    if (place.scope === 'global') {
      const target = resolver.resolveGlobalScopeText(text, place.node);
      return target === undefined ? undefined : 'model' in target ? target.model : `deployment:${target.deployment}`;
    }
    if (deployment) {
      const target = resolver.resolveDeploymentText(place.view, text);
      if (target === undefined) return undefined;
      if ('model' in target) return target.model;
      return target.element === undefined ? `deployment:${target.deployment}` : `deployment:${target.deployment}/element:${target.element}`;
    }
    return resolver.resolveElementText(place.view, text);
  };
}

/** The checks of one parsed target value at `place` (step 3 of {@link checkRuleSpec}), failing through `fail`. */
function checkTargetValue(
  value: ParsedAstNode,
  place: RuleSpecPlace,
  resolver: ViewReferenceResolver,
  resolve: (text: string) => string | undefined,
  fail: (detail: string) => never,
): void {
  const deployment = place.scope === 'view' && place.view.type === 'deployment';
  switch (value.$type) {
    case 'WildcardExpression':
      return;
    case 'ElementKindExpression':
    case 'ElementTagExpression': {
      if (deployment) fail("'element.kind' / 'element.tag' in a deployment view's style: LikeC4 drops the whole view");
      // `element.kind` holds the kind reference; `element.tag` a `TagRef` holding the tag reference.
      const ref = (value.$type === 'ElementKindExpression' ? value.kind : (value.tag as { tag?: unknown } | undefined)?.tag) as
        | { $refText?: unknown }
        | undefined;
      const name = String(ref?.$refText ?? '');
      if (value.$type === 'ElementKindExpression' && !resolver.isElementKind(name)) fail(`element kind '${name}' is not declared by a specification of the loaded files`);
      if (value.$type === 'ElementTagExpression' && !resolver.isTag(name.replace(/^#/, ''))) {
        fail(`tag '${name.replace(/^#/, '')}' is not declared by a specification of the loaded files`);
      }
      return;
    }
    default: {
      const text = resolveFqnRef(value.ref as ParsedAstNode);
      const target = resolve(text);
      if (target === undefined) fail(`'${text}' does not resolve where the rule is written (unknown, or not unique)`);
      if (place.scope === 'global' && target!.startsWith('deployment:')) {
        fail(`'${text}' is a deployment node or instance, which LikeC4 drops from a style outside deployment views`);
      }
    }
  }
}

/**
 * The written parent chain of each element-reference value of `values`
 * (for RS, {@link sameWrittenParents}): what each prefix of the written
 * reference links to, the nearest first; `undefined` for a prefix that does
 * not resolve.  Wildcards, `element.kind` and `element.tag` have none.
 */
function valueParentChains(values: readonly ParsedAstNode[], resolve: (text: string) => string | undefined): Array<Array<string | undefined>> {
  return values.flatMap((value) => {
    if (value.$type === 'WildcardExpression' || value.$type === 'ElementKindExpression' || value.$type === 'ElementTagExpression') return [];
    const segments = resolveFqnRef(value.ref as ParsedAstNode).split('.');
    return [segments.slice(0, -1).map((_, i) => resolve(segments.slice(0, segments.length - 1 - i).join('.')))];
  });
}

/**
 * The check of exactly one written target of a `style` / `rank` rule (or a
 * shared style, a global style, a style of a style group) at `place`: `text`
 * is one target value — a list of two or more, an empty text or a text that
 * is not a target is rejected — that passes the per-value checks of the
 * targets of {@link checkRuleSpec} (wildcard, declared kind and tag,
 * reference resolution at the place), with the same messages.
 *
 * @returns The value's written parent chain (for `rank same`): empty for a
 *          wildcard, `element.kind` or `element.tag`, which have no parents,
 *          as for a top-level reference
 * @throws {InvalidWriteError} on `field`
 */
export function checkRuleTarget(
  text: string,
  kind: 'style' | 'rank',
  place: RuleSpecPlace,
  resolver: ViewReferenceResolver,
  field: string,
): Array<string | undefined> {
  const fail = (detail: string): never => {
    throw new InvalidWriteError(field, `${quote(text)}: ${detail}`);
  };
  const values = typeof text === 'string' ? parseRuleTargets(text, targetsPlace(place), kind) : undefined;
  if (values?.length !== 1) {
    fail(`is not exactly one ${kind} target: expected one element expression such as '*', 'app.api', 'app.*' or 'element.kind = service'`);
  }
  const resolve = targetResolver(place, resolver);
  checkTargetValue(values![0]!, place, resolver, resolve, fail);
  return valueParentChains(values!, resolve)[0] ?? [];
}

/**
 * The written parent chains of the element-reference values of a target
 * list, given as the texts of its values (the read's targets of the final
 * list): each non-empty value is parsed and resolved alone, so an authored
 * trailing comma or empty position of the list does not matter.  Never
 * fails: a link that does not resolve, and a value that is not one target,
 * add `undefined` links or no chain.
 */
export function targetParentChains(
  valueTexts: readonly string[],
  kind: 'style' | 'rank',
  place: RuleSpecPlace,
  resolver: ViewReferenceResolver,
): Array<Array<string | undefined>> {
  const resolve = targetResolver(place, resolver);
  return valueTexts.flatMap((text) => {
    if (text.trim() === '') return [];
    const values = parseRuleTargets(text, targetsPlace(place), kind);
    return values?.length === 1 ? valueParentChains(values, resolve) : [];
  });
}

/** The fields of an `autoLayout` rule patch (lc4m-64 US-7). */
const AUTO_LAYOUT_PATCH_FIELDS = ['kind', 'direction', 'rankSep', 'nodeSep', 'routing'];

/** The patch fields of each rule kind a patch takes (D187). */
const PATCH_FIELDS: Readonly<Record<string, readonly string[]>> = {
  style: ['kind', 'targets', 'style', 'notation'],
  group: ['kind', 'title', 'color', 'border', 'opacity'],
  rank: ['kind', 'value', 'targets'],
  includeAncestors: ['kind', 'value'],
  globalPredicate: ['kind', 'name'],
  globalStyle: ['kind', 'name'],
  autoLayout: AUTO_LAYOUT_PATCH_FIELDS,
};

/**
 * The admissibility check of a patch of the rule `rule` (of kind `kind`,
 * its targets as written `targets`, its rank value as written) at `place`
 * (D187): the patch addresses a rule of its own kind — an `include` /
 * `exclude` rule is not patched — names only the fields of that kind, and
 * each patched value passes the check `checkRuleSpec` makes of it: targets
 * (with RS on the patched rank value and targets), style values (`null`
 * removes a field), notation and group title, group props, rank values,
 * the `includeAncestors` boolean, global names by GR.  An `autoLayout`
 * patch (lc4m-64 US-7) sets at least one field: a direction keyword (not
 * `null`), a routing keyword or `null`, spacings that are whole numbers
 * from 0 to `Number.MAX_SAFE_INTEGER` or `null`; the final rule — the
 * patch over the rule's written `rankSep` and `nodeSep` — has no `nodeSep`
 * without a `rankSep`.
 *
 * @param field - The error field of the patch (`patch`); failures name `<field>.<property>`
 * @throws {InvalidWriteError} naming the offending field
 */
export function checkRulePatch(
  patch: ViewRuleUpdatePatch,
  rule: { kind: string; targets?: string; value?: string; rankSep?: number; nodeSep?: number },
  place: RuleSpecPlace,
  resolver: ViewReferenceResolver,
  workspace: WorkspaceIndex,
  field: string,
): void {
  if (typeof patch !== 'object' || patch === null) throw new InvalidWriteError(field, `${quote(patch)} is not a rule patch`);
  const fields = PATCH_FIELDS[rule.kind];
  if (!fields) {
    throw new InvalidWriteError(
      `${field}.kind`,
      `the rule is ${rule.kind === 'include' || rule.kind === 'exclude' ? 'an' : 'a'} ${rule.kind} rule, which is not patched: replace it with replaceViewRule`,
    );
  }
  if (patch.kind !== rule.kind) {
    throw new InvalidWriteError(`${field}.kind`, `${quote(patch.kind)} does not match the rule at the address, a ${rule.kind} rule`);
  }
  for (const key of Object.keys(patch)) {
    if (!fields.includes(key)) {
      throw new InvalidWriteError(`${field}.${key}`, `unknown field for a patch of a ${rule.kind} rule; expected one of ${fields.join(', ')}`);
    }
  }
  const p = patch as Record<string, unknown>;
  const string = (key: string, nullable: boolean): string | null | undefined => {
    const value = p[key];
    if (value === undefined || (nullable && value === null)) return value as null | undefined;
    if (typeof value !== 'string') throw new InvalidWriteError(`${field}.${key}`, `${quote(value)} is not a string${nullable ? ' or null' : ''}`);
    return value;
  };
  switch (rule.kind) {
    case 'style': {
      const targets = string('targets', false);
      if (typeof targets === 'string') checkRuleTargets(targets, 'style', place, resolver, `${field}.targets`);
      const style = p.style;
      if (style !== undefined) {
        if (typeof style !== 'object' || style === null || Array.isArray(style)) {
          throw new InvalidWriteError(`${field}.style`, `${quote(style)} is not a style patch`);
        }
        const set = Object.fromEntries(Object.entries(style).filter(([, value]) => value !== null));
        for (const key of Object.keys(style)) {
          if (!STYLE_FIELDS.element.has(key)) {
            throw new InvalidWriteError(`${field}.style.${key}`, `unknown element style field; expected one of ${[...STYLE_FIELDS.element].join(', ')}`);
          }
        }
        checkStyle(set as ElementStyle, 'element', workspace, `${field}.style`);
      }
      if (patch.kind === 'style' && patch.notation != null) formatNotation(patch.notation, { indent: '' }, `${field}.notation`);
      return;
    }
    case 'group': {
      // A group title may hold line breaks (US-6).
      for (const key of ['title', 'color', 'border', 'opacity']) string(key, true);
      const set: Record<string, unknown> = {};
      for (const key of ['color', 'border', 'opacity'] as const) if (typeof p[key] === 'string') set[key] = p[key];
      checkGroupProps(set, workspace, field);
      return;
    }
    case 'rank': {
      const value = p.value;
      if (value !== undefined && value !== null && !RANK_VALUES.includes(value as string)) {
        throw new InvalidWriteError(`${field}.value`, `${quote(value)} is not a rank value: expected one of ${RANK_VALUES.join(', ')} or null`);
      }
      const targets = string('targets', false) ?? rule.targets ?? '';
      const chains = checkRuleTargets(targets, 'rank', place, resolver, `${field}.targets`);
      const newValue = value === undefined ? rule.value : value;
      if (newValue === 'same' && !sameWrittenParents(chains)) {
        throw new InvalidWriteError(
          p.targets !== undefined ? `${field}.targets` : `${field}.value`,
          `the element targets of 'rank same' must share one written parent (LikeC4 reports: All targets must have the same parent rank same)`,
        );
      }
      return;
    }
    case 'includeAncestors':
      if (typeof p.value !== 'boolean') throw new InvalidWriteError(`${field}.value`, `${quote(p.value)} is not a boolean`);
      return;
    case 'globalPredicate':
    case 'globalStyle':
      checkRuleSpec({ kind: rule.kind, name: p.name as string }, place, resolver, workspace, field);
      return;
    case 'autoLayout':
      checkAutoLayoutPatch(p, rule, field);
      return;
  }
}

/**
 * The input form of an `autoLayout` rule patch (lc4m-64 US-7), checked in
 * the SDK, the CLI and `apply` before the rule is looked up: an object of
 * the fields of the kind only, then {@link checkAutoLayoutPatchForm}.
 *
 * @throws {InvalidWriteError} on `field`, `<field>.<key>` (an unknown key)
 *   or a field {@link checkAutoLayoutPatchForm} names
 */
export function autoLayoutPatchShape(value: unknown, field: string): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new InvalidWriteError(field, `${quote(value)} is not a rule patch`);
  for (const key of Object.keys(value)) {
    if (!AUTO_LAYOUT_PATCH_FIELDS.includes(key)) {
      throw new InvalidWriteError(`${field}.${key}`, `unknown field for a patch of a autoLayout rule; expected one of ${AUTO_LAYOUT_PATCH_FIELDS.join(', ')}`);
    }
  }
  checkAutoLayoutPatchForm(value as Record<string, unknown>, field);
}

/**
 * The form of an `autoLayout` rule patch `p` (lc4m-64 US-7), the same in
 * the SDK, the CLI and `apply`: at least one field besides `kind`; a
 * `direction` keyword of the grammar (not `null`); a `routing` keyword or
 * `null`; `rankSep` and `nodeSep` whole numbers from 0 to
 * `Number.MAX_SAFE_INTEGER`, or `null`.
 *
 * @param field - The error field of the patch (`patch`); failures name `<field>` or `<field>.<property>`
 * @throws {InvalidWriteError} naming the offending field
 */
export function checkAutoLayoutPatchForm(p: Record<string, unknown>, field: string): void {
  if (Object.keys(p).every((key) => key === 'kind' || p[key] === undefined)) {
    throw new InvalidWriteError(field, 'an autoLayout patch sets at least one of direction, rankSep, nodeSep, routing');
  }
  const keyword = (key: string, rule: string, nullable: boolean): void => {
    const value = p[key];
    if (value === undefined || (nullable && value === null)) return;
    const keywords = grammarKeywords(rule);
    if (typeof value !== 'string' || !keywords.includes(value)) {
      throw new InvalidWriteError(
        `${field}.${key}`,
        `${quote(value)} is not a ${key}: expected one of ${keywords.join(', ')}${nullable ? ' or null' : ' (the direction cannot be removed)'}`,
      );
    }
  };
  keyword('direction', 'ViewLayoutDirection', false);
  keyword('routing', 'EdgeRoutingValue', true);
  for (const key of ['rankSep', 'nodeSep'] as const) {
    const value = p[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
      throw new InvalidWriteError(`${field}.${key}`, `${typeof value === 'number' ? String(value) : quote(value)} is not a ${key}: expected a whole number from 0 to ${Number.MAX_SAFE_INTEGER} or null`);
    }
  }
}

/**
 * The `autoLayout` branch of {@link checkRulePatch} (lc4m-64 US-7): the
 * form of the patch `p`, then the final rule — the patch over the rule's
 * written `rule.rankSep` and `rule.nodeSep` — has no `nodeSep` without a
 * `rankSep`.
 */
function checkAutoLayoutPatch(p: Record<string, unknown>, rule: { rankSep?: number; nodeSep?: number }, field: string): void {
  checkAutoLayoutPatchForm(p, field);
  const rankSep = p.rankSep === undefined ? rule.rankSep : p.rankSep;
  const nodeSep = p.nodeSep === undefined ? rule.nodeSep : p.nodeSep;
  if (nodeSep !== undefined && nodeSep !== null && (rankSep === undefined || rankSep === null)) {
    throw new InvalidWriteError(
      p.rankSep === null ? `${field}.rankSep` : `${field}.nodeSep`,
      'an autoLayout rule takes a nodeSep only after a rankSep (autoLayout <direction> <rankSep> <nodeSep>)',
    );
  }
}
