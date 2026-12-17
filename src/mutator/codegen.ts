/**
 * DSL code generation helpers.
 *
 * Each function produces a snippet of LikeC4 source text that can be spliced
 * into a document via a TextEdit.  The caller is responsible for supplying the
 * correct indentation strings.
 */
import { isLikeC4Id, isSingleIncludeRule, type IncludeViewType } from '../parser/grammar.js';
import type { ViewRuleSpec } from './rule-specs.js';
import type { LineEnding } from './text-edit.js';
import {
  ELEMENT_INLINE_TEXT_KEYS,
  formatNotation,
  formatTextValue,
  formatViewText,
  inlineElementValue,
  readElementTextPlacement,
  readTextInput,
  type ElementInlineTextKey,
  type ElementTextPlacement,
  type TextInput,
} from './text-values.js';
import { formatMetadataBlock, formatMetadataValue, validateMetadataInput, type MetadataInput } from './metadata-values.js';
import { InvalidWriteError } from './write-checks.js';

// ---------------------------------------------------------------------------
// Element generation
// ---------------------------------------------------------------------------

/**
 * Visual style properties for an element, emitted as a `style { ... }` block.
 */
export interface ElementStyle {
  /** Element shape, e.g. rectangle, person, browser, mobile, cylinder, storage, queue, bucket, document */
  shape?: string;
  /** Theme color or custom color name, e.g. primary, secondary, blue, amber */
  color?: string;
  /** Icon reference, e.g. tech:postgresql, aws:lambda, or a URL */
  icon?: string;
  /** Opacity percentage string, e.g. '40%', '100%' */
  opacity?: string;
  /** Border style: solid, dashed, dotted, none */
  border?: string;
  /** Whether to show multiple instances */
  multiple?: boolean;
  /** Size token: xs, sm, md, lg, xl */
  size?: string;
  /** Whether the node may grow beyond its configured size */
  sizing?: 'auto' | 'fixed';
  /** Padding token: xs, sm, md, lg, xl */
  padding?: string;
  /** Text size token: xs, sm, md, lg, xl */
  textSize?: string;
  /** Icon position: left, right, top, bottom */
  iconPosition?: string;
  /** Icon color (theme color name) */
  iconColor?: string;
  /** Icon size token: xs, sm, md, lg, xl */
  iconSize?: string;
}

export const DECLARATION_FORMS = ['name-first', 'kind-first'] as const;
export type DeclarationForm = (typeof DECLARATION_FORMS)[number];

function declarationHeader(name: string, kind: string, form: DeclarationForm = 'name-first'): string {
  switch (form) {
    case 'name-first': return `${name} = ${kind}`;
    case 'kind-first': return `${kind} ${name}`;
    default: throw new InvalidWriteError('declarationForm', "expected 'name-first' or 'kind-first'");
  }
}

export interface GenerateElementOpts {
  /** Leading whitespace for the element declaration line */
  indent: string;
  /** Local identifier (not the FQN) */
  name: string;
  /** Element kind reference, e.g. 'service' */
  kind: string;
  /** Declaration spelling. Defaults to `name = kind`. */
  declarationForm?: DeclarationForm;
  /** Explicit locations of ordinary title, summary and technology text. */
  textPlacement?: ElementTextPlacement;
  /** Title, written inline when ordinary text */
  title?: TextInput;
  /** Optional short summary shown on diagrams */
  summary?: TextInput;
  /** Optional body description */
  description?: TextInput;
  /** Optional technology label */
  technology?: TextInput;
  /** Optional tags — each tag name is prefixed with `#` in the output */
  tags?: string[];
  /** Optional hyperlinks — each becomes a `link <url> ['label']` statement */
  links?: Array<{ url: string; label?: string }>;
  /** Optional visual style properties — emitted as a `style { ... }` block */
  style?: ElementStyle;
  /** An icon declared directly in the body. */
  bodyIcon?: string;
  /**
   * Optional metadata key/value pairs — emitted as a `metadata { ... }` block.
   *
   * Values may be plain or tagged text, Boolean scalars or nonempty text arrays.
   */
  metadata?: MetadataInput;
}

/**
 * Generate a LikeC4 element declaration snippet.
 *
 * If no body properties are required the element is emitted on a single line.
 * Otherwise a `{ ... }` block is produced with the appropriate inner indent.
 */
export function generateElement(opts: GenerateElementOpts, lineEnding: LineEnding = '\n'): string {
  const { indent, name, kind, declarationForm, tags, links, style, bodyIcon, metadata } = opts;
  const header = declarationHeader(name, kind, declarationForm);
  const placements = readElementTextPlacement(opts.textPlacement, false);
  const text = Object.keys(placements).length === 0
    ? declarationTexts(opts, lineEnding, name)
    : placedDeclarationTexts(opts, lineEnding, placements);
  const { inline, textLiterals } = text;
  return indent + header + inline + generateBody(indent, {
    tags,
    textLiterals,
    bodyIcon,
    links,
    style: style && Object.keys(style).length > 0 ? generateStyleBlock(style, indent + '  ') : '',
    metadata,
  });
}

export const ELEMENT_STRING_KEYS = ['title', 'summary', 'description', 'technology'] as const;
export type ElementStringKey = (typeof ELEMENT_STRING_KEYS)[number];

export function usesMarkdown(input: TextInput): boolean {
  return typeof input === 'string' ? /[\r\n]/.test(input) : input != null && Object.hasOwn(input, 'md');
}

/** Format a text value in the rule shared by model and deployment bodies. */
export function formatElementText(
  key: ElementStringKey,
  value: TextInput,
  options: { indent: string; lineEnding: LineEnding; existingLiteral?: string; modelName?: string },
): string {
  const { modelName, ...placement } = options;
  return formatTextValue(value, {
    ...placement, field: key, rule: 'ElementStringProperty', prefix: `${key} `,
    ...(key === 'title' && modelName !== undefined && { viewTitle: { id: modelName } }),
  });
}

export function formatInlineElementText(
  key: ElementInlineTextKey, value: TextInput, options: { indent: string; lineEnding: LineEnding; modelName: string },
): string {
  const field = `textPlacement.${key}`;
  readTextInput(value, field);
  if (usesMarkdown(value)) throw new InvalidWriteError(field, 'inline placement requires ordinary text');
  const { modelName, ...placement } = options;
  const literal = formatTextValue(value, {
    ...placement, field, rule: 'ElementStringProperty', prefix: `${key} `,
    ...(key === 'title' && { viewTitle: { id: modelName } }),
  });
  inlineElementValue(key, literal);
  return literal;
}

function placedDeclarationTexts(
  opts: GenerateElementOpts, lineEnding: LineEnding, placements: ReturnType<typeof readElementTextPlacement>,
): { inline: string; textLiterals: Array<[string, string]> } {
  const inline: string[] = [];
  const textLiterals: Array<[string, string]> = [];
  const options = { indent: opts.indent + '  ', lineEnding, modelName: opts.name };
  for (const key of ELEMENT_STRING_KEYS) {
    const value = opts[key];
    const placement = key === 'description' ? undefined : placements[key];
    if (placement && value === undefined) {
      throw new InvalidWriteError(`textPlacement.${key}`, 'placement requires a supplied text value');
    }
    if (value === undefined || (!placement && value === '' && key !== 'summary')) continue;
    if (key !== 'description' && (placement === 'inline' || (!placement && key === 'title' && !usesMarkdown(value)))) {
      if (ELEMENT_INLINE_TEXT_KEYS.indexOf(key) !== inline.length) {
        throw new InvalidWriteError(`textPlacement.${key}`, 'earlier inline positions must be filled');
      }
      inline.push(placement ? formatInlineElementText(key, value, options) : formatElementText(key, value, options));
    } else {
      textLiterals.push([key, formatElementText(key, value, options)]);
    }
  }
  return { inline: inline.map(literal => ' ' + literal).join(''), textLiterals };
}

function declarationTexts(
  opts: { indent: string } & Partial<Record<ElementStringKey, TextInput>>,
  lineEnding: LineEnding,
  modelName?: string,
): { inline: string; textLiterals: Array<[string, string]> } {
  let inline = '';
  const textLiterals: Array<[string, string]> = [];
  for (const key of ELEMENT_STRING_KEYS) {
    const value = opts[key];
    const keepEmpty = key === 'summary' || (key === 'title' && modelName === undefined);
    if (value === undefined || (value === '' && !keepEmpty)) continue;
    const literal = formatElementText(key, value, { indent: opts.indent + '  ', lineEnding, modelName });
    if (key === 'title' && !usesMarkdown(value)) inline = ` ${literal}`;
    else textLiterals.push([key, literal]);
  }
  return { inline, textLiterals };
}

/** The parts of a declaration body, in the order they are written. */
export interface BodyParts {
  /** Tags, each written on its own line with a `#` prefix (first, as the grammar requires) */
  tags?: string[];
  /** String properties `[key, value]`, each written when the value is non-empty */
  strings?: Array<[key: string, value: string | undefined]>;
  /** Property names and already encoded text literals. */
  textLiterals?: Array<[key: string, literal: string]>;
  bodyIcon?: string;
  /** Hyperlinks, each a `link <url> ['label']` statement */
  links?: Array<{ url: string; label?: string }>;
  /** A complete `style { ... }` block (see {@link generateStyleBlock}), or '' for none */
  style?: string;
  /** Metadata, written as a `metadata { ... }` block (see {@link generateMetadataBlock}) */
  metadata?: MetadataInput;
}

/**
 * The `{ ... }` body of a declaration whose line is indented by `indent`:
 * ` {`, the parts one level deeper (tags, string properties, links, style,
 * metadata) and `}` at `indent`.  Returns '' when no part has content, so the
 * declaration stays a single line.
 */
export function generateBody(indent: string, parts: BodyParts): string {
  const { tags, strings = [], textLiterals = [], bodyIcon, links, style = '', metadata } = parts;
  const innerIndent = indent + '  ';
  const writtenStrings = strings.filter((entry): entry is [string, string] => !!entry[1]);
  const metadataBlock = metadata === undefined ? '' : generateMetadataBlock(metadata, innerIndent);
  const hasBody =
    (tags !== undefined && tags.length > 0) ||
    writtenStrings.length > 0 ||
    textLiterals.length > 0 ||
    bodyIcon !== undefined ||
    (links !== undefined && links.length > 0) ||
    style !== '' ||
    metadataBlock !== '';
  if (!hasBody) return '';

  let result = ' {\n';
  for (const tag of tags ?? []) {
    result += `${innerIndent}${formatTag(tag)}\n`;
  }
  for (const [key, value] of writtenStrings) {
    result += `${innerIndent}${key} '${escapeString(value)}'\n`;
  }
  for (const [key, literal] of textLiterals) result += `${innerIndent}${key} ${literal}\n`;
  if (bodyIcon !== undefined) result += `${innerIndent}icon ${bodyIcon}\n`;
  for (const lnk of links ?? []) {
    if (lnk.label) {
      result += `${innerIndent}link ${formatLinkUrl(lnk.url)} '${escapeString(lnk.label)}'\n`;
    } else {
      result += `${innerIndent}link ${formatLinkUrl(lnk.url)}\n`;
    }
  }
  result += style;
  result += metadataBlock;
  result += `${indent}}`;
  return result;
}

// ---------------------------------------------------------------------------
// Relationship generation
// ---------------------------------------------------------------------------

/** Visual style overrides for a LikeC4 relationship. */
export interface RelationshipStyle {
  /** Line style: solid, dashed, dotted */
  line?: string;
  /** Theme color name */
  color?: string;
  /** Arrow head style: normal, onormal, diamond, odiamond, crow, open, vee, dot, odot, none */
  head?: string;
  /** Arrow tail style — same values as head */
  tail?: string;
}

export interface RelationshipPlacements {
  textPlacement?: { description?: 'inline' | 'body'; technology?: 'inline' | 'body' };
  tagsPlacement?: 'header' | 'body';
}

export interface GenerateRelationshipOpts extends RelationshipPlacements {
  /** Leading whitespace for the relationship line */
  indent: string;
  /** Source element identifier (local name or FQN); `''` for a relationship written without a source inside its source's body */
  source: string;
  /** Target element identifier (local name or FQN) */
  target: string;
  /** Relationship kind: `-[kind]->` (bracket form, the default) or `.kind` (dot form) */
  kind?: string;
  /** How a `kind` is written: `bracket` (default) or `dot` */
  kindForm?: 'bracket' | 'dot';
  /** Written `<->` (`-[kind]<->` with a kind); never with the dot form */
  bidirectional?: boolean;
  /** Optional relationship label */
  label?: TextInput;
  /** Optional technology label */
  technology?: TextInput;
  /** Optional description — when present a body block is emitted */
  description?: TextInput;
  /** Optional tags — each tag name is prefixed with `#` in the output */
  tags?: string[];
  /** Optional hyperlinks — each becomes a `link <url> ['label']` statement */
  links?: Array<{ url: string; label?: string }>;
  /**
   * Optional metadata key/value pairs — emitted as a `metadata { ... }` block.
   *
   * Each value may be a single string (emitted as `key 'value'`) or an array of
   * strings (emitted as `key ['v1', 'v2']`).  Empty arrays are not allowed by
   * the LikeC4 grammar — supplying one will throw at codegen time.
   */
  metadata?: MetadataInput;
  /** Optional visual style overrides — emitted as a `style { ... }` block */
  style?: RelationshipStyle;
}

/**
 * Generate a LikeC4 relationship declaration snippet.
 *
 * When any body property is supplied the output becomes a block form:
 * ```
 * source -> target 'label' {
 *   #tag
 *   description 'text'
 *   technology 'REST'
 *   link https://docs.example.com 'Docs'
 *   style {
 *     line dashed
 *     color red
 *   }
 *   metadata {
 *     sla '99.9%'
 *   }
 * }
 * ```
 */
export function generateRelationship(opts: GenerateRelationshipOpts, lineEnding: LineEnding = '\n'): string {
  const { indent, source, target, label, technology, description, tags, links, metadata, style } =
    opts;

  const connector = relationshipConnector(opts.kind, opts.kindForm, opts.bidirectional);
  let result = `${indent}${source === '' ? '' : `${source} `}${connector} ${target}`;
  checkRelationshipPlacements(label, opts);
  const placements = opts.textPlacement;
  const values = { title: label === '' && placements?.description !== 'inline' ? undefined : label, description, technology };
  const { inline, textLiterals } = relationshipTexts(indent, lineEnding, values, 'label', placements);
  result += inline;
  const headerTags = opts.tagsPlacement === 'header';
  if (headerTags && tags?.length) result += ' ' + tags.map(formatTag).join(' ');
  result += generateBody(indent, {
    tags: headerTags ? undefined : tags,
    textLiterals,
    links,
    style: style && Object.keys(style).length > 0 ? generateRelationshipStyleBlock(style, indent + '  ') : '',
    metadata,
  });
  return result;
}

export function checkRelationshipPlacements(
  label: TextInput | undefined,
  options: RelationshipPlacements & { description?: TextInput; technology?: TextInput; tags?: string[] },
): void {
  const { textPlacement, tagsPlacement, tags } = options;
  if (textPlacement !== undefined) {
    if (typeof textPlacement !== 'object' || textPlacement === null || Array.isArray(textPlacement)) {
      throw new InvalidWriteError('textPlacement', "expected an object with 'description' or 'technology' placement");
    }
    for (const [key, placement] of Object.entries(textPlacement)) {
      const field = `textPlacement.${key}`;
      if (key !== 'description' && key !== 'technology') throw new InvalidWriteError(field, 'unknown relationship text placement');
      if (placement !== 'inline' && placement !== 'body') throw new InvalidWriteError(field, "expected 'inline' or 'body'");
      const value = options[key];
      if (value === undefined) throw new InvalidWriteError(field, 'placement requires a supplied text value');
      if (placement === 'body') continue;
      if (usesMarkdown(value)) throw new InvalidWriteError(field, 'an inline value must be an ordinary string');
      if (label === undefined || usesMarkdown(label)) throw new InvalidWriteError(field, 'an inline value requires an ordinary label');
      if (key === 'technology' && textPlacement.description !== 'inline') {
        throw new InvalidWriteError(field, 'inline technology requires inline description');
      }
    }
  }
  if (tagsPlacement !== undefined) {
    if (tagsPlacement !== 'header' && tagsPlacement !== 'body') throw new InvalidWriteError('tagsPlacement', "expected 'header' or 'body'");
    if (tags === undefined) throw new InvalidWriteError('tagsPlacement', 'placement requires supplied tags');
  }
}

export const RELATION_STRING_KEYS = ['title', 'description', 'technology'] as const;
export type RelationStringKey = (typeof RELATION_STRING_KEYS)[number];

export function formatRelationText(
  key: RelationStringKey,
  value: TextInput,
  placement: { indent: string; lineEnding: LineEnding; existingLiteral?: string },
  titleField: 'title' | 'label',
): string {
  return formatTextValue(value, {
    ...placement, field: key === 'title' ? titleField : key, rule: 'RelationStringProperty', prefix: `${key} `,
  });
}

function relationshipTexts(
  indent: string,
  lineEnding: LineEnding,
  values: Partial<Record<RelationStringKey, TextInput | undefined>>,
  titleField: 'title' | 'label',
  placements?: RelationshipPlacements['textPlacement'],
): { inline: string; textLiterals: Array<[string, string]> } {
  const textLiterals: Array<[string, string]> = [];
  let inline = '';
  for (const key of RELATION_STRING_KEYS) {
    const value = values[key];
    const placement = key === 'title' ? undefined : placements?.[key];
    if (value === undefined || (value === '' && key !== 'title' && placement === undefined)) continue;
    const literal = formatRelationText(key, value, { indent: indent + '  ', lineEnding }, titleField);
    if (placement === 'inline' || (key === 'title' && !usesMarkdown(value))) inline += ` ${literal}`;
    else textLiterals.push([key, literal]);
  }
  return { inline, textLiterals };
}

/**
 * The connector of a relationship: `->`, `<->`, `-[kind]->`,
 * `-[kind]<->` or `.kind` (the dot form has no bidirectional spelling).
 */
export function relationshipConnector(kind: string | undefined, kindForm: 'bracket' | 'dot' | undefined, bidirectional: boolean | undefined): string {
  const arrow = bidirectional ? '<->' : '->';
  if (kind === undefined) return arrow;
  if (kindForm === 'dot') {
    if (bidirectional) throw new Error('internal: the dot form has no bidirectional connector');
    return `.${kind}`;
  }
  return `-[${kind}]${arrow}`;
}

// ---------------------------------------------------------------------------
// Deployment generation
// ---------------------------------------------------------------------------

/** Options shared by deployment nodes and deployed instances. */
interface DeploymentElementOpts {
  /** Leading whitespace for the declaration line */
  indent: string;
  /** Title, written inline when ordinary text, including `''`. */
  title?: TextInput;
  /** Body summary */
  summary?: TextInput;
  /** Body description */
  description?: TextInput;
  /** Body technology (the grammar has no inline technology for nodes and instances) */
  technology?: TextInput;
  /** Tags — each tag name is prefixed with `#` in the output */
  tags?: string[];
  /** Hyperlinks — each becomes a `link <url> ['label']` statement */
  links?: Array<{ url: string; label?: string }>;
  /** Visual style — emitted as a `style { ... }` block */
  style?: ElementStyle;
  /** Metadata key/value pairs — emitted as a `metadata { ... }` block (see {@link GenerateElementOpts.metadata}) */
  metadata?: MetadataInput;
}

export interface GenerateDeploymentNodeOpts extends DeploymentElementOpts {
  /** Node name (one identifier, not the id) */
  name: string;
  /** Deployment node kind, e.g. 'vm' */
  kind: string;
  /** Declaration spelling. Defaults to `name = kind`. */
  declarationForm?: DeclarationForm;
}

export interface GenerateDeployedInstanceOpts extends DeploymentElementOpts {
  /** Element reference as written after `instanceOf`, e.g. 'app.api' */
  element: string;
  /** Instance name; omitted for an unnamed instance (its name is the last segment of `element`) */
  name?: string;
}

/** The inline title and body of a deployment node or instance declaration. */
function deploymentElementTail(opts: DeploymentElementOpts, lineEnding: LineEnding): string {
  const { indent, tags, links, style, metadata } = opts;
  const { inline, textLiterals } = declarationTexts(opts, lineEnding);
  return inline + generateBody(indent, {
    tags,
    textLiterals,
    links,
    style: style && Object.keys(style).length > 0 ? generateStyleBlock(style, indent + '  ') : '',
    metadata,
  });
}

/**
 * Generate a deployment node declaration, by default in the `name = kind` form:
 * `prod = vm 'Production' { ... }`.  The title is written inline whenever it
 * is defined (an empty title is kept as `''`); summary, description and
 * technology go into the body.
 */
export function generateDeploymentNode(opts: GenerateDeploymentNodeOpts, lineEnding: LineEnding = '\n'): string {
  return opts.indent + declarationHeader(opts.name, opts.kind, opts.declarationForm) + deploymentElementTail(opts, lineEnding);
}

/**
 * Generate a deployed instance declaration: `api = instanceOf app.api 'API'
 * { ... }`, or `instanceOf app.api ...` without a name.  Title, body and
 * strings as for {@link generateDeploymentNode}.
 */
export function generateDeployedInstance(opts: GenerateDeployedInstanceOpts, lineEnding: LineEnding = '\n'): string {
  const name = opts.name === undefined ? '' : `${opts.name} = `;
  return `${opts.indent}${name}instanceOf ${opts.element}${deploymentElementTail(opts, lineEnding)}`;
}

export interface GenerateDeploymentRelationshipOpts {
  /** Leading whitespace for the relationship line */
  indent: string;
  /** Source endpoint as written, e.g. 'prod.api' */
  source: string;
  /** Use `dot` for a directed relationship with a kind. */
  kindForm?: 'bracket' | 'dot';
  /** Target endpoint as written */
  target: string;
  /** Relationship kind, written as `-[kind]->` */
  kind?: string;
  /** Written as `<->` (or `-[kind]<->`) */
  bidirectional?: boolean;
  /** Inline title; written whenever defined, `''` included */
  title?: TextInput;
  /** Body description (never inline: LikeC4 ignores an inline one) */
  description?: TextInput;
  /** Body technology (never inline: LikeC4 ignores an inline one) */
  technology?: TextInput;
  /** Tags — written first in the body */
  tags?: string[];
  /** Hyperlinks — each becomes a `link <url> ['label']` statement */
  links?: Array<{ url: string; label?: string }>;
  /** Metadata key/value pairs — emitted as a `metadata { ... }` block */
  metadata?: MetadataInput;
  /** Visual style — emitted as a `style { ... }` block */
  style?: RelationshipStyle;
}

/**
 * Generate a deployment relationship: `source -> target 'title' { ... }` with
 * the connector `->`, `<->`, `-[kind]->` or `-[kind]<->`.  Description and
 * technology are written in the body only: LikeC4 parses the inline forms on
 * a deployment relation but ignores them.
 */
export function generateDeploymentRelationship(opts: GenerateDeploymentRelationshipOpts, lineEnding: LineEnding = '\n'): string {
  const { indent, source, target, kind, bidirectional, title, description, technology, tags, links, metadata, style } =
    opts;
  const connector = relationshipConnector(kind, opts.kindForm, bidirectional);
  let result = `${indent}${source === '' ? '' : `${source} `}${connector} ${target}`;
  const { inline, textLiterals } = relationshipTexts(indent, lineEnding, { title, description, technology }, 'title');
  result += inline;
  result += generateBody(indent, {
    tags,
    textLiterals,
    links,
    style: style && Object.keys(style).length > 0 ? generateRelationshipStyleBlock(style, indent + '  ') : '',
    metadata,
  });
  return result;
}

export interface GenerateDeploymentExtendOpts {
  /** Leading whitespace for the `extend` line */
  indent: string;
  /** Id of the extended node, written as its path, e.g. 'prod.eu' */
  node: string;
  /** Tags contributed to the node */
  tags?: string[];
  /** Links contributed to the node */
  links?: Array<{ url: string; label?: string }>;
  /** Metadata contributed to the node */
  metadata?: MetadataInput;
}

/**
 * Generate an `extend <node> { ... }` block.  Only tags, links and metadata
 * are written: the grammar allows no string or style properties in an
 * `extend` body.
 */
export function generateDeploymentExtend(opts: GenerateDeploymentExtendOpts): string {
  const { indent, node, tags, links, metadata } = opts;
  const body = generateBody(indent, { tags, links, metadata });
  return `${indent}extend ${node}${body === '' ? ' {\n' + indent + '}' : body}`;
}

// ---------------------------------------------------------------------------
// View generation
// ---------------------------------------------------------------------------

export interface GenerateViewOpts {
  /** Leading whitespace for the view declaration line */
  indent: string;
  /** View identifier */
  id: string;
  /** View type */
  type: 'element' | 'dynamic' | 'deployment';
  /** For element views: the FQN of the scoped element */
  target?: string;
  /** For element views: the id of the element view this one extends (written `extends <id>`) */
  extends?: string;
  /** Optional view title */
  title?: TextInput;
  /** Optional view description, written after the title */
  description?: TextInput;
  /**
   * Optional include rules, one `include` statement per item.  An item is the
   * part after the keyword: one or more comma-separated predicates (`'*'`,
   * `'app.api'`, `'app.*, app -> db'`).  One leading `include` keyword is
   * accepted and stripped (`'include *'` writes `include *`), see
   * {@link viewIncludeExpression}.
   */
  includes?: string[];
  /**
   * Layout algorithm directive.  Defaults to `'TopBottom'`.
   * Pass an empty string or `null`/`undefined` to suppress the directive entirely.
   */
  autoLayout?: string | null;
}

/**
 * The predicates of one view `include` rule given as `item`: trimmed, with one
 * leading `include` keyword (followed by whitespace or nothing) removed, so
 * that both `'*'` and `'include *'` give `'*'`.  Returns `undefined` when
 * nothing remains (an empty item or a bare `include`), and — when `type` is
 * given — when the predicates do not form exactly one `include` rule of a view
 * of that type (a parse error, or a further rule, property or view such as
 * `'* exclude x'`; see {@link isSingleIncludeRule}).
 */
export function viewIncludeExpression(item: string, type?: IncludeViewType): string | undefined {
  const expression = item
    .trim()
    .replace(/^include(?=\s|$)/, '')
    .trim();
  if (expression === '') return undefined;
  if (type !== undefined && !isSingleIncludeRule(expression, type)) return undefined;
  return expression;
}

/**
 * Generate a LikeC4 view declaration snippet.  By default an
 * `autoLayout TopBottom` directive is included; pass `autoLayout: ''`
 * to suppress it.
 *
 * @throws {Error} when an `includes` item is empty, a bare `include` keyword,
 *   or not exactly one include rule of the view (see {@link viewIncludeExpression}),
 *   and when both `target` and `extends` are given
 */
export function generateView(opts: GenerateViewOpts): string {
  // Only the fields of the released options: a value of a wider type keeps the released output (lc4m-59 Out).
  const { indent, id, type, target, extends: parent, title, description, includes, autoLayout } = opts;
  return generateViewInFile({
    indent, id, type,
    ...(target !== undefined && { target }),
    ...(parent !== undefined && { extends: parent }),
    ...(title !== undefined && { title }),
    ...(description !== undefined && { description }),
    ...(includes !== undefined && { includes }),
    ...(autoLayout !== undefined && { autoLayout }),
  }, '\n');
}

/**
 * The view fields the mutator writes: those of {@link GenerateViewOpts},
 * with `id` `undefined` for an unnamed element view, whose header carries no
 * name (`view`, `view of <target>`, `view extends <parent>`; lc4m-59 US-2),
 * and the creation fields `tags`, `links` and `variant` (lc4m-59 US-3),
 * written where `updateView` places them: the tags open the body, then the
 * title, description, links and variant, then the rules.
 */
export type ViewDeclarationOpts = Omit<GenerateViewOpts, 'id'> & {
  id: string | undefined;
  tags?: readonly string[];
  links?: ReadonlyArray<{ url: string; label?: string }>;
  variant?: 'diagram' | 'sequence';
};

export function generateViewInFile(opts: ViewDeclarationOpts, lineEnding: LineEnding, folder?: string): string {
  const { indent, id, type, target, title, description, includes, autoLayout = 'TopBottom' } = opts;
  const innerIndent = indent + '  ';
  const subject = id === undefined ? 'An unnamed view' : `View '${id}'`;
  const name = id === undefined ? '' : ` ${id}`;

  const expressions = includes?.map((item, i) => {
    const expression = viewIncludeExpression(item, type);
    if (expression === undefined) {
      throw new Error(
        `${subject}: includes[${i}] is not exactly one include rule (got ${JSON.stringify(item)})`,
      );
    }
    return expression;
  });

  // Element views without explicit includes default to `include *` so that the
  // generated view is never empty — all real LikeC4 element views use this.
  const effectiveIncludes =
    expressions && expressions.length > 0 ? expressions : type === 'element' ? ['*'] : undefined;

  if (target && opts.extends) {
    throw new Error(`${subject}: a view cannot have both 'of' and 'extends'`);
  }
  if (id === undefined && type !== 'element') {
    throw new Error(`An unnamed view: a ${type} view needs a name; only element views can be unnamed`);
  }
  let header: string;
  if (type === 'element' && target) {
    header = `${indent}view${name} of ${target}`;
  } else if (type === 'element' && opts.extends) {
    header = `${indent}view${name} extends ${opts.extends}`;
  } else if (type === 'dynamic') {
    header = `${indent}dynamic view${name}`;
  } else if (type === 'deployment') {
    header = `${indent}deployment view${name}`;
  } else {
    header = `${indent}view${name}`;
  }

  let result = header + ' {\n';
  for (const tag of opts.tags ?? []) result += `${innerIndent}${formatTag(tag)}\n`;
  for (const [key, value] of [['title', title], ['description', description]] as const) {
    if (value !== undefined && value !== '') {
      const literal = formatViewText(key, value, { indent: innerIndent, lineEnding }, { id: id ?? '', folder });
      result += `${innerIndent}${key} ${literal}\n`;
    }
  }
  for (const link of opts.links ?? []) {
    result += `${innerIndent}link ${formatLinkUrl(link.url)}${link.label ? ` '${escapeString(link.label)}'` : ''}\n`;
  }
  if (opts.variant !== undefined) result += `${innerIndent}variant ${opts.variant}\n`;
  if (effectiveIncludes) {
    for (const inc of effectiveIncludes) {
      result += `${innerIndent}include ${inc}\n`;
    }
  }
  if (autoLayout) result += `${innerIndent}autoLayout ${autoLayout}\n`;
  result += `${indent}}`;

  return result;
}

/**
 * A view rule line: `<kind> <expression>` at `indent`, the expression written
 * as given (checked by `checkViewRule` before it is written).
 */
export function generateViewRule(indent: string, rule: { kind: 'include' | 'exclude'; expression: string }): string {
  return `${indent}${rule.kind} ${rule.expression}`;
}

/**
 * The text of a view rule of any kind (P18), at `indent`, without a
 * trailing newline; nested lines one `step` deeper.  One construct per
 * line:
 * - `include` / `exclude` and the expression as given;
 * - `style <targets> {`, one style field per line, then `notation '…'`, `}`;
 * - `group ['title'] {`, its `color` / `border` / `opacity` first, then its
 *   rules, `}`;
 * - `rank [value] { <targets> }`;
 * - `includeAncestors true|false`;
 * - `global predicate|style <name>`.
 * Targets and expressions are written as given (checked before writing).
 * A group title is one literal written by {@link escapeGroupTitle}: with a
 * line break, its line breaks and tabs are written as given and are not
 * converted to `eol`.
 *
 * @param eol - The line ending of every structural line break; the text
 *   needs no line-ending conversion afterwards
 */
export function generateRule(indent: string, spec: ViewRuleSpec, step = '  ', eol: LineEnding = '\n'): string {
  const inner = indent + step;
  const ending = (text: string): string => (eol === '\n' ? text : text.replace(/(?<!\r)\n/g, eol));
  switch (spec.kind) {
    case 'include':
    case 'exclude':
      return ending(generateViewRule(indent, spec));
    case 'style': {
      const lines = [
        ...elementStyleEntries(spec.style ?? {}).map(([key, value]) => `${inner}${key} ${value}`),
        ...(spec.notation !== undefined ? [`${inner}notation ${formatNotation(spec.notation, { indent: inner })}`] : []),
      ];
      return ending([`${indent}style ${spec.targets} {`, ...lines, `${indent}}`].join('\n'));
    }
    case 'group': {
      const props = elementStyleEntries({ color: spec.color, border: spec.border, opacity: spec.opacity } as ElementStyle);
      const lines = [
        ...props.map(([key, value]) => `${inner}${key} ${value}`),
        ...(spec.rules ?? []).map((rule) => generateRule(inner, rule, step, eol)),
      ];
      const head = spec.title === undefined ? 'group {' : `group '${escapeGroupTitle(spec.title)}' {`;
      return [`${indent}${head}`, ...lines, `${indent}}`].join(eol);
    }
    case 'rank':
      return ending(`${indent}rank ${spec.value === undefined ? '' : `${spec.value} `}{ ${spec.targets} }`);
    case 'includeAncestors':
      return `${indent}includeAncestors ${spec.value}`;
    case 'globalPredicate':
      return `${indent}global predicate ${spec.name}`;
    case 'globalStyle':
      return `${indent}global style ${spec.name}`;
  }
}

export interface GenerateStepOpts {
  /** Leading whitespace for the step line */
  indent: string;
  /** The element the interaction goes from, as written (LikeC4's sense, D36) */
  source: string;
  /** The element the interaction goes to, as written */
  target: string;
  /** `backward` is written `target <- source` (D36); default `forward` */
  direction?: 'forward' | 'backward';
  /** Relationship kind; a forward step only (D38) */
  kind?: string;
  /** How the kind is written: `-[kind]->` (`bracket`, default) or `.kind` (`dot`) */
  kindForm?: 'bracket' | 'dot';
  /** Ordinary title after the target, Markdown title in the body. */
  title?: TextInput;
  /** Body strings, written when non-empty */
  description?: TextInput;
  technology?: TextInput;
  notes?: TextInput;
  notation?: TextInput;
  /** Id of a dynamic view */
  navigateTo?: string;
  /** `color`, `line`, `head`, `tail`, written directly in the step body */
  style?: RelationshipStyle;
}

export const STEP_TEXT_FIELDS = ['title', 'description', 'technology', 'notes', 'notation'] as const;
type StepTextKey = (typeof STEP_TEXT_FIELDS)[number];

export function formatStepText(
  key: StepTextKey,
  input: TextInput,
  placement: { indent: string; lineEnding?: LineEnding; existingLiteral?: string },
  field: string = key,
): string {
  if (key === 'notation') return formatNotation(input, placement, field);
  return formatTextValue(input, {
    ...placement, field, rule: key === 'notes' ? 'NotesProperty' : 'RelationStringProperty', prefix: `${key} `,
  });
}

/**
 * Generate a single dynamic view step:
 * ```
 * source -> target 'title' {
 *   description '…'
 *   technology '…'
 *   notes '…'
 *   notation '…'
 *   navigateTo other
 *   color red
 * }
 * ```
 * A forward step is `source -> target`, `source -[kind]-> target` or
 * `source .kind target`; a backward step is `target <- source`.  The body
 * is written only when a body field has a value.
 *
 * @throws {Error} for a backward step with a kind (D38): the grammar has no
 *   connector for both
 */

export function generateStep(opts: GenerateStepOpts, lineEnding: LineEnding = '\n'): string {
  const { indent, source, target, direction = 'forward', kind } = opts;
  if (direction === 'backward' && kind) {
    throw new Error(`A backward step cannot have a relationship kind (got '${kind}'): LikeC4 has no connector for both`);
  }
  const endpoints = direction === 'backward' ? `${target} <- ${source}` : `${source}${chainHopTarget(opts)}`;
  return indent + endpoints + stepTitleAndBody(opts, lineEnding);
}

type GenerateChainHopOpts = Omit<GenerateStepOpts, 'source' | 'direction'>;

/** Append a written forward connector and its hop at the chain's statement indent. */
export function generateChainHop(opts: GenerateChainHopOpts, lineEnding: LineEnding): string {
  return chainHopTarget(opts) + stepTitleAndBody(opts, lineEnding);
}

function chainHopTarget({ target, kind, kindForm }: GenerateChainHopOpts): string {
  const connector = kind ? (kindForm === 'dot' ? `.${kind}` : `-[${kind}]->`) : '->';
  return ` ${connector} ${target}`;
}

function stepTitleAndBody(opts: GenerateChainHopOpts, lineEnding: LineEnding): string {
  const { indent, style } = opts;
  const innerIndent = indent + '  ';
  const lines: string[] = [];
  let result = '';
  for (const key of STEP_TEXT_FIELDS) {
    const value = opts[key];
    if (value === undefined || (value === '' && key !== 'title')) continue;
    const literal = formatStepText(key, value, { indent: innerIndent, lineEnding });
    if (key === 'title' && !usesMarkdown(value)) result += ` ${literal}`;
    else lines.push(`${innerIndent}${key} ${literal}`);
  }
  if (opts.navigateTo) lines.push(`${innerIndent}navigateTo ${opts.navigateTo}`);
  for (const [key, value] of style ? relationshipStyleEntries(style) : []) lines.push(`${innerIndent}${key} ${value}`);
  if (lines.length > 0) result += ` {${lineEnding}${lines.join(lineEnding)}${lineEnding}${indent}}`;
  return result;
}

/**
 * Generate a `par` block holding at least one statement. The renderers
 * receive the indent of the body and preserve their own literal bytes.
 *
 * @throws {Error} when `statements` is empty: LikeC4 drops an empty block
 */
export function generateParallel(indent: string, statements: ReadonlyArray<(indent: string) => string>, eol: LineEnding): string {
  if (statements.length === 0) throw new Error('A par block needs at least one statement: LikeC4 drops an empty block');
  const body = statements.map((statement) => statement(indent + '  ')).join(eol);
  return `${indent}par {${eol}${body}${eol}${indent}}`;
}

/** Render an authored flow or part with its already encoded plain title. */
export function generateFlowBlock(
  keyword: string, title: string | undefined, children: ReadonlyArray<(indent: string) => string>, indent: string, eol: LineEnding,
): string {
  const body = children.map((render) => render(indent + '  ')).join(eol);
  return `${indent}${keyword}${title === undefined ? '' : ` ${title}`} {${eol}${body}${eol}${indent}}`;
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** A line break in a value given by the caller: `\r\n`, `\n` or `\r`. */
const LINE_BREAK = /\r\n|\r|\n/;

/**
 * Escape backslashes and single quotes for use inside LikeC4 single-quoted
 * string literals.  Line breaks (`\r\n`, `\n`, `\r`) and tab characters are
 * replaced with a space: these values are written as single-line strings.
 */
export function escapeString(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r\n|[\r\n\t]/g, ' ');
}

/**
 * Escape a group title for a LikeC4 single-quoted string (US-6): `\` and
 * `'` are escaped as {@link escapeString} escapes them.  A title with a line
 * break keeps its line breaks (`\n`, `\r\n`, `\r`) and tabs exactly as
 * given, on every line; a title without one is written by
 * {@link escapeString}, a tab as a space.
 */
export function escapeGroupTitle(s: string): string {
  if (!LINE_BREAK.test(s)) return escapeString(s);
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/** Encode an existing decoded string as one ordinary LikeC4 literal. */
export function quoteOrdinaryText(text: string): string {
  return "'" + text.replaceAll('\\', '\\\\').replaceAll("'", "\\'")
    .replaceAll('\n', '\\n').replaceAll('\r', '\\r').replaceAll('\t', '\\t').replaceAll('\0', '\\0') + "'";
}

/**
 * Escape a view or element title for a LikeC4 single-quoted string, like
 * {@link escapeString} except that `\/` is written as is.
 *
 * In a title, `/` separates view folders and `\/` is a literal slash
 * (LikeC4 docs, "Organize views"); LikeC4 reads a title's `\/` from the
 * source text unchanged (`unescapeKeepingSlash`), so a title value takes
 * that notation: `'Cost \/ Benefit'` is one title, `'Deployment / Prod'` the
 * view `Prod` in the folder `Deployment`.  Every other backslash is escaped,
 * so the title LikeC4 reads is exactly the value given.
 */
export function escapeTitle(s: string): string {
  return s.replace(/\\(?!\/)/g, '\\\\').replace(/'/g, "\\'").replace(/\r\n|[\r\n\t]/g, ' ');
}

/**
 * Format a tag reference as `#name`.  One leading `#` supplied by the caller is
 * stripped (so both `'ok'` and `'#ok'` produce `#ok`).
 *
 * @throws {Error} when the name is not lexed as one token the `Id` rule
 *   accepts — it would otherwise not form a tag and could leak into the model
 */
export function formatTag(tag: string): string {
  const name = tag.startsWith('#') ? tag.slice(1) : tag;
  // `TagRef` is `#` followed by the grammar's `Id` rule — the same rule a tag
  // is declared with in `specification`.
  if (!isLikeC4Id(name)) {
    throw new Error(
      `Invalid tag ${JSON.stringify(tag)}: a tag name must be a single LikeC4 identifier (letters, digits, '_' or '-', not starting with a digit or '-', and not a reserved keyword such as true, false or title)`,
    );
  }
  return `#${name}`;
}

/**
 * The LikeC4 `Uri` rule: a link URL is emitted unquoted and must form exactly
 * one of these terminal tokens.
 */
const LINK_URI_TERMINALS = [
  /^\w+:\/{2}\S+$/, // URI_WITH_SCHEMA  e.g. https://host/path, ssh://host
  /^\.{0,2}\/[^/]\S+$/, // URI_RELATIVE  e.g. ../src/index.ts, /docs/readme.md
  /^@[a-zA-Z0-9_-]*\/\S+$/, // URI_ALIAS   e.g. @alias/path
];

/**
 * Whether `url` can be written as an unquoted `link` token: one of the LikeC4
 * URI forms (`scheme://…`, `/…`, `./…`, `../…`, `@alias/…`) without
 * whitespace.
 */
export function isLinkUrl(url: string): boolean {
  return !/\s/.test(url) && LINK_URI_TERMINALS.some((re) => re.test(url));
}

/**
 * Validate a link URL for emission as an unquoted `link` token and return it
 * unchanged.  This plain `Error` is the rejection of `generateElement` and
 * `generateRelationship`; the write operations reject a faulty link earlier,
 * before any edit, with an `InvalidWriteError` from `checkLinks`.
 *
 * @throws {Error} when the URL contains whitespace or does not match one of
 *   the LikeC4 URI forms (`scheme://…`, `/…`, `./…`, `../…`, `@alias/…`) —
 *   it would otherwise not be a single token and its tail would become part
 *   of the model
 */
export function formatLinkUrl(url: string): string {
  if (!isLinkUrl(url)) {
    throw new Error(
      `Invalid link URL ${JSON.stringify(url)}: expected 'scheme://…', a relative path ('/…', './…', '../…') or '@alias/…' without whitespace`,
    );
  }
  return url;
}

/**
 * Generate a complete `metadata { ... }` block for an element or relation,
 * including the leading indent and trailing newline.  Empty objects produce
 * an empty string (no block emitted).
 *
 * @param metadata    - Metadata input keyed by LikeC4 identifier
 * @param innerIndent - Leading whitespace for the `metadata {` line
 * @returns Block text (with trailing newline) or '' when metadata is empty
 */
export function generateMetadataBlock(
  metadata: MetadataInput,
  innerIndent: string,
): string {
  validateMetadataInput(metadata, false);
  if (Object.keys(metadata).length === 0) return '';
  const entryIndent = innerIndent + '  ';
  return formatMetadataBlock(innerIndent, Object.entries(metadata).map(([key, value]) =>
    `${key} ${formatMetadataValue(value, entryIndent, `metadata.${key}`)}`));
}

/** Element style fields in the order they are written. */
const ELEMENT_STYLE_KEYS = [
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
] as const satisfies ReadonlyArray<keyof ElementStyle>;

/** Relationship style fields in the order they are written. */
const RELATIONSHIP_STYLE_KEYS = ['line', 'color', 'head', 'tail'] as const satisfies ReadonlyArray<
  keyof RelationshipStyle
>;

/**
 * The `[key, value text]` pairs of a style, in the order they are written.
 * A string field is written when non-empty (an empty string makes no sense
 * as a style value and is treated as unset); a boolean field whenever it is
 * defined.
 */
function styleEntries<S extends object>(style: S, keys: ReadonlyArray<keyof S & string>): Array<[string, string]> {
  const entries: Array<[string, string]> = [];
  for (const key of keys) {
    const value: unknown = style[key];
    if (typeof value === 'boolean' || (typeof value === 'string' && value !== '')) entries.push([key, String(value)]);
  }
  return entries;
}

/** The `[key, value text]` pairs of an element style, in the order they are written. */
export function elementStyleEntries(style: { [K in keyof ElementStyle]: ElementStyle[K] | null }): Array<[string, string]> {
  return styleEntries(style, ELEMENT_STYLE_KEYS);
}

/** The `[key, value text]` pairs of a relationship style, in the order they are written. */
export function relationshipStyleEntries(style: { [K in keyof RelationshipStyle]: RelationshipStyle[K] | null }): Array<[string, string]> {
  return styleEntries(style, RELATIONSHIP_STYLE_KEYS);
}

/** A `style { ... }` block holding `entries`, with trailing newline. */
export function styleBlock(entries: Array<[string, string]>, innerIndent: string): string {
  const styleIndent = innerIndent + '  ';
  return (
    `${innerIndent}style {\n` +
    entries.map(([key, value]) => `${styleIndent}${key} ${value}\n`).join('') +
    `${innerIndent}}\n`
  );
}

/**
 * Generate a `style { ... }` block for an element.
 *
 * @param style       - Style properties to emit
 * @param innerIndent - Leading whitespace for the `style {` line
 * @returns Complete style block string (including trailing newline)
 */
export function generateStyleBlock(style: ElementStyle, innerIndent: string): string {
  return styleBlock(elementStyleEntries(style), innerIndent);
}

/**
 * Generate a `style { ... }` block for a relationship.
 *
 * @param style       - Style properties to emit
 * @param innerIndent - Leading whitespace for the `style {` line
 * @returns Complete style block string (including trailing newline)
 */
export function generateRelationshipStyleBlock(
  style: RelationshipStyle,
  innerIndent: string,
): string {
  return styleBlock(relationshipStyleEntries(style), innerIndent);
}
