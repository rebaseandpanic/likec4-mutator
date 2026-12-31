/**
 * Reads of views: a view declaration with its own values (US-1), its rule
 * list with structured predicates (US-2, US-3) and the step statements of a
 * dynamic view (US-4), built from the `ViewIndex` and resolved with the
 * `ViewReferenceResolver`.
 *
 * Structure and values follow LikeC4 1.60.0's parse of the same text
 * (language-server `ViewsParser`, `parseFqnExprWith`,
 * `parseCustomRelationProperties`, `parseWhereClause`), except where the
 * library reports what is written: the relationship kind of a relation
 * expression stays on the expression (LikeC4 turns it into a `where`
 * condition), items LikeC4 drops (D34) are reported, style values keep
 * their written form (D18), and block-level styles are not rules of the
 * view.
 */
import type { LexerResult } from 'langium';
import type { LikeC4StyleDefaults } from '@likec4/core/styles';
import { getServices } from '../parser/services.js';
import type { LinkedTarget } from './deployment-resolver.js';
import { resolveFqnRef } from './fqn.js';
import { markdownAsString, readTitleText, removeIndent, toSingleLine } from './likec4-text.js';
import { toSourceRange } from './source-range.js';
import { readElementStyleProps, readKindRelationshipStyle } from './style-read.js';
import type {
  ViewElementExpression,
  ViewFlowPartInfo,
  ViewGlobalReference,
  ViewInfo,
  ViewOrder,
  ViewPredicateItem,
  ViewReference,
  ViewRelationExpression,
  ViewRankValue,
  ViewRelationKind,
  ViewRouting,
  ViewRuleInfo,
  ViewRuleTarget,
  ViewStepBody,
  ViewStepInfo,
  ViewStepStatementInfo,
  ViewText,
  ViewVariant,
  ViewWhereCondition,
  ViewWhereLeaf,
  ViewWithProperties,
  ViewsBlockInfo,
} from './types.js';
import {
  listValues,
  type ViewAstNode,
  type ViewDeclaration,
  type ViewRuleEntry,
  type ViewsBlockEntry,
  type ViewStepSegment,
  type ViewStepBlockPart,
  type ViewStepStatementEntry,
} from './view-index.js';
import type { ViewReferenceResolver, ViewTargetRole } from './view-resolver.js';

/**
 * A view declaration with its own values as LikeC4 parses them (D21, LS
 * `parseElementView` / `parseDynamicElementView` / `parseDeploymentView`):
 * the last `title` (single line, an escaped slash kept, without the folder
 * prefix LikeC4 adds), the last `description`, the tags in LikeC4's order
 * (D39: the last comma-separated group first, duplicates dropped), the
 * links, the folder of the enclosing `views` block; the `of` and `extends`
 * targets as written and resolved; its rules and, for a dynamic view, its
 * steps.  Values inherited through `extends` are not applied.
 */
export function buildViewInfo(view: ViewDeclaration, resolver: ViewReferenceResolver, presentation?: LikeC4StyleDefaults): ViewInfo {
  const props = ((view.body?.props ?? []) as ViewAstNode[]);
  const strings = new Map<string, ViewAstNode>();
  for (const prop of props) if (prop.$type === 'ViewStringProperty') strings.set(String(prop.key), prop);
  const title = viewTitle(strings.get('title')?.value);
  const description = strings.has('description') ? viewText(strings.get('description')!.value) : undefined;
  const tags = [...new Set([...view.tagGroups].reverse().flat())];
  const links = props
    .filter((p) => p.$type === 'LinkProperty' && typeof p.value === 'string' && p.value.trim() !== '')
    .map((p) => {
      const label = typeof p.title === 'string' && p.title !== '' ? toSingleLine(p.title) : undefined;
      return label === undefined ? { url: p.value as string } : { url: p.value as string, label };
    });
  const folder = blockFolder(view.block.folder);
  const ofRef = view.node.viewOf as ViewAstNode | undefined;
  const extendsText = resolver.extendsText(view);
  // LikeC4 reads the first occurrence of each property (`find`).
  const orderNode = view.properties.order[0];
  const order = orderNode && readViewOrder(orderNode).order;
  const routing = view.properties.routing[0]?.value;
  const lastLayout = presentation ? view.rules.filter(rule => rule.kind === 'autoLayout').at(-1) : undefined;
  const effectiveRouting = presentation && view.body !== undefined
    ? (routing ?? lastLayout?.node.routing ?? presentation.view.routing) as ViewRouting
    : undefined;
  const variant = view.properties.variant[0]?.value;
  return {
    id: view.id ?? null,
    ...(view.occurrence !== undefined && view.file !== undefined && { address: { file: view.file, occurrence: view.occurrence } }),
    type: view.type,
    ...(ofRef && { of: { text: ofRef.$cstNode?.text ?? '', target: resolver.viewOf(view) ?? null } }),
    ...(extendsText !== undefined && { extends: { text: extendsText, target: resolver.resolveViewText(extendsText, 'element') ?? null } }),
    ...(title !== undefined && { title }),
    ...(description && { description }),
    ...(tags.length > 0 && { tags }),
    ...(links.length > 0 && { links }),
    ...(folder !== undefined && { folder }),
    file: view.file ?? '',
    sourceRange: toSourceRange(view.node.$cstNode),
    inModel: view.body !== undefined,
    ...(order && { order }),
    ...(typeof routing === 'string' && { routing: routing as ViewRouting }),
    ...(effectiveRouting !== undefined && { effectiveRouting }),
    ...(typeof variant === 'string' && { variant: variant as ViewVariant }),
    rules: buildViewRules(view, resolver, presentation),
    ...(view.type === 'dynamic' && { steps: buildViewSteps(view, resolver) }),
  };
}

/** A block folder as LikeC4 reads it (LS `parseViews`): none when absent or blank, else on one line. */
function blockFolder(folder: string | undefined): string | undefined {
  return folder && folder.trim() !== '' ? toSingleLine(folder) : undefined;
}

/**
 * A `views` block (D179): its file and position among the blocks of that
 * file, its folder as LikeC4 reads it, its shared styles as rules (paths
 * `[i]`; references resolved in the global scope, P5) and the ids of the
 * views it declares.
 */
export function buildViewsBlockInfo(block: ViewsBlockEntry, resolver: ViewReferenceResolver): ViewsBlockInfo {
  const reader = globalScopeReader(resolver);
  const globalReference = (kind: 'globalPredicate' | 'globalStyle', name: string): ViewGlobalReference => {
    const definition = resolver.resolveGlobalReference(block, kind, name);
    return { text: name, target: definition ? { type: definition.type, name: definition.name } : null };
  };
  const folder = blockFolder(block.folder);
  return {
    file: block.file ?? '',
    index: block.ordinal,
    ...(folder !== undefined && { folder }),
    styles: block.styles.map((style) => buildRuleInfo(style, reader, globalReference)),
    views: block.declarations.map((d) => d.id ?? null),
    sourceRange: toSourceRange(block.node.$cstNode),
  };
}

/** A reader of predicate items and element expressions in the global scope (`views`-block styles, `global { }`). */
export function globalScopeReader(resolver: ViewReferenceResolver): Pick<PredicateReader, 'item' | 'elementExpression'> {
  return new PredicateReader('global', resolver);
}

/**
 * A view title as LikeC4 parses it (LS `parseTitleKeepingEscapedSlash`,
 * `parseBaseProps`): a plain string from its source text with `\/` kept, a
 * Markdown string as its content; dedented, trimmed, on one line.
 */
function viewTitle(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const title = readTitleText(value as ViewAstNode & MarkdownOrStringNode);
  return title === undefined ? undefined : toSingleLine(removeIndent(title));
}

/**
 * The rules of `view` in source order: for a dynamic view only its rules
 * (its steps are read separately), each with its path and the fields of its
 * kind, a group's rules nested in it.  Rules of the enclosing
 * `views { style … }` block are not rules of the view and are not listed.
 */
export function buildViewRules(view: ViewDeclaration, resolver: ViewReferenceResolver, presentation?: LikeC4StyleDefaults): ViewRuleInfo[] {
  const reader = new PredicateReader(view, resolver);
  const globalReference = (kind: 'globalPredicate' | 'globalStyle', name: string): ViewGlobalReference => {
    const definition = resolver.resolveGlobalReference(view, kind, name);
    return { text: name, target: definition ? { type: definition.type, name: definition.name } : null };
  };
  return view.rules.map((rule) => buildRuleInfo(rule, reader, globalReference, presentation));
}

/**
 * One rule entry with its path and the fields of its kind, as LikeC4 parses
 * the rule (LS `parseElementViewRule`, `parseViewRuleGroup`,
 * `parseViewRuleRank`, `parseViewRuleStyle`, `parseDeploymentViewRule`),
 * except that style values keep their written form (D18) and a rank's
 * value is reported only when written.
 *
 * @param reader          - Reads the predicate items and element expressions at the rule's place
 * @param globalReference - Resolves a `global predicate` / `global style` name at the rule's place (GR)
 */
export function buildRuleInfo(
  rule: ViewRuleEntry,
  reader: Pick<PredicateReader, 'item' | 'elementExpression'>,
  globalReference: (kind: 'globalPredicate' | 'globalStyle', name: string) => ViewGlobalReference,
  presentation?: LikeC4StyleDefaults,
): ViewRuleInfo {
  const node = rule.node;
  const cst = node.$cstNode;
  const info: ViewRuleInfo = {
    index: rule.index,
    // A copy: the index keeps its own path, which writes address rules by.
    path: [...rule.path],
    kind: rule.kind,
    text: cst?.text ?? '',
    sourceRange: toSourceRange(cst),
  };
  const targets = (): ViewRuleTarget[] =>
    node.targets
      ? listValues(node.targets as ViewAstNode, 'value').map((target) => ({
          text: target.$cstNode?.text ?? '',
          sourceRange: toSourceRange(target.$cstNode),
          expression: reader.elementExpression(target),
        }))
      : [];
  switch (rule.kind) {
    case 'include':
    case 'exclude':
      info.items = rule.items.map((item) => reader.item(item));
      break;
    case 'autoLayout': {
      info.autoLayout = {
        direction: node.direction as NonNullable<ViewRuleInfo['autoLayout']>['direction'],
        ...(typeof node.rankSep === 'number' && { rankSep: node.rankSep }),
        ...(typeof node.nodeSep === 'number' && { nodeSep: node.nodeSep }),
        ...(typeof node.routing === 'string' && { routing: node.routing as ViewRouting }),
      };
      break;
    }
    case 'style': {
      const props = (node.props ?? []) as ViewAstNode[];
      info.targets = targets();
      const style = readElementStyleProps(props.filter((p) => p.$type !== 'NotationProperty'));
      info.style = style ?? {};
      // LikeC4 reads the first notation, dedented and trimmed, and drops an empty one (LS `parseViewRuleStyle`).
      const notation = markdownAsString(props.find((p) => p.$type === 'NotationProperty')?.value as MarkdownOrStringNode | undefined);
      if (notation) info.notation = notation;
      break;
    }
    case 'group': {
      if (typeof node.title === 'string') info.title = toSingleLine(node.title);
      const props = readElementStyleProps((node.props ?? []) as ViewAstNode[]);
      if (props?.color !== undefined) info.color = props.color;
      if (props?.border !== undefined) info.border = props.border;
      if (props?.opacity !== undefined) info.opacity = props.opacity;
      if (presentation) {
        const group = presentation.group;
        info.effectiveStyle = {
          color: info.color ?? group.color ?? presentation.color,
          border: info.border ?? group.border,
          opacity: effectiveGroupOpacity(info.opacity, group.opacity),
        };
      }
      info.rules = rule.members.map((member) => buildRuleInfo(member, reader, globalReference, presentation));
      break;
    }
    case 'rank':
      if (typeof node.value === 'string') info.value = node.value as ViewRankValue;
      info.targets = targets();
      break;
    case 'includeAncestors':
      info.value = node.value === true;
      break;
    case 'globalPredicate':
    case 'globalStyle': {
      const ref = (rule.kind === 'globalPredicate' ? node.predicate : node.style) as { $refText?: string } | undefined;
      info.global = globalReference(rule.kind, ref?.$refText ?? '');
      break;
    }
  }
  return info;
}

/** Match LikeC4's computed percent while preserving the rule's authored opacity. */
function effectiveGroupOpacity(authored: string | undefined, fallback: number): string {
  if (authored === undefined) return `${fallback}%`;
  const percent = Number.parseFloat(authored);
  return `${Number.isNaN(percent) ? 100 : Math.min(100, Math.max(0, percent))}%`;
}

/** A view `order` property as read, with the span of its written literal. */
export interface ViewOrderRead {
  order: ViewOrder;
  /** The span of the written numeric literal, an optional `-` included; undefined when none is written after the keyword */
  literal?: { offset: number; end: number };
}

/**
 * Read an `order` property (P13): the literal as written, recovered from
 * the lexer tokens after the keyword ({@link recoverOrderLiteral}) — the AST
 * holds `1` for `order -1` and nothing for `order 1.5` — and whether LikeC4
 * applies the property ({@link orderInModel}), decided separately.
 */
export function readViewOrder(prop: ViewAstNode): ViewOrderRead {
  const cst = prop.$cstNode as (ViewAstNode['$cstNode'] & { root?: { fullText?: string } }) | undefined;
  const keywordEnd = (cst?.offset ?? 0) + 'order'.length;
  const literal = cst?.root?.fullText !== undefined ? recoverOrderLiteral(cst.root as { fullText: string }, keywordEnd) : undefined;
  const value = literal?.value ?? (typeof prop.value === 'number' ? prop.value : undefined);
  return {
    order: { ...(value !== undefined && { value }), inModel: orderInModel(prop) },
    ...(literal && { literal: { offset: literal.offset, end: literal.end } }),
  };
}

/** The lexer's tokens and errors of a whole document text. */
interface DocumentTokens extends Pick<LexerResult, 'tokens' | 'errors'> {
  text: string;
}

/** Tokens by CST root: one lexing per document per parse, however many `order` properties it holds. */
const documentTokens = new WeakMap<object, DocumentTokens>();

function tokensOf(root: { fullText: string }): DocumentTokens {
  const cached = documentTokens.get(root);
  if (cached?.text === root.fullText) return cached;
  const { tokens, errors } = getServices().likec4.parser.Lexer.tokenize(root.fullText);
  const entry = { text: root.fullText, tokens, errors };
  documentTokens.set(root, entry);
  return entry;
}

/** The index of the first item whose offset is at least `from`, or `items.length`. */
function firstAtOrAfter<T>(items: readonly T[], from: number, offset: (item: T) => number): number {
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (offset(items[mid]!) < from) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * The numeric literal written after `from` in the document of `root` (the
 * end of an `order` keyword): hidden tokens (whitespace, line breaks,
 * comments) are skipped, then exactly the literal is taken — an optional
 * `-` (which the lexer reports as an error), the digits, an optional `.`
 * and digits — and nothing after it, whatever follows (`;`, `}`, another
 * construct on the same line).  Undefined when the first token after the
 * keyword is not a number.  The document is lexed once and the tokens are
 * looked up, so reading every `order` of a document stays linear in its size.
 */
export function recoverOrderLiteral(root: { fullText: string }, from: number): { value: number; offset: number; end: number } | undefined {
  const { text, tokens, errors } = tokensOf(root);
  const number = tokens[firstAtOrAfter(tokens, from, (t) => t.startOffset)];
  if (!number || (number.tokenType.name !== 'Number' && number.tokenType.name !== 'Float')) return undefined;
  const before: LexerResult['errors'] = [];
  for (let i = firstAtOrAfter(errors, from, (e) => e.offset); i < errors.length && errors[i]!.offset < number.startOffset; i++) before.push(errors[i]!);
  const minus = before.length === 1 && before[0]!.length === 1 && text[before[0]!.offset] === '-' ? before[0]! : undefined;
  if (before.length > 0 && !minus) return undefined;
  const magnitude = Number(number.image);
  return {
    value: minus ? -magnitude : magnitude,
    offset: minus ? minus.offset : number.startOffset,
    end: number.startOffset + number.image.length,
  };
}

/**
 * Whether LikeC4 applies an `order` property (LS `parseViewOrder`): not
 * when its CST text has `order` followed by `-` (a recovered negative
 * literal), and only for a non-negative safe integer value.  Decided from
 * the AST value and the CST text, not from the recovered literal: with a
 * comment between `order` and `-1`, LikeC4 applies `1`.
 */
export function orderInModel(prop: ViewAstNode): boolean {
  if (/^\s*order\b\s*-/.test(prop.$cstNode?.text ?? '')) return false;
  return typeof prop.value === 'number' && Number.isSafeInteger(prop.value) && prop.value >= 0;
}

/** A `MarkdownOrString` AST value. */
interface MarkdownOrStringNode {
  markdown?: string;
  text?: string;
}

/** A LikeC4 `removeIndent` of a `MarkdownOrString`: `{ md }` or `{ txt }`. */
export function viewText(value: unknown): ViewText | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const v = value as MarkdownOrStringNode;
  if (typeof v.markdown === 'string') return { md: removeIndent(v.markdown) };
  return { txt: typeof v.text === 'string' ? removeIndent(v.text) : '' };
}

/**
 * Reads the predicate items and element expressions written at one place:
 * the body of a view (references resolved in the view's scope), or the
 * global scope of `views`-block styles and `global { }` (P5).
 */
class PredicateReader {
  constructor(
    private readonly view: ViewDeclaration | 'global',
    private readonly resolver: ViewReferenceResolver,
  ) {}

  /** One item of an include / exclude rule. */
  item(node: ViewAstNode): ViewPredicateItem {
    const cst = node.$cstNode;
    let subject = node;
    let withProps: ViewWithProperties | undefined;
    let where: ViewWhereCondition | undefined;
    if (subject.$type === 'FqnExprWith' || subject.$type === 'RelationExprWith') {
      const relation = subject.$type === 'RelationExprWith';
      withProps = this.withProperties((subject.custom as ViewAstNode | undefined)?.props as ViewAstNode[] | undefined, relation);
      subject = subject.subject as ViewAstNode;
    }
    if (subject.$type === 'FqnExprWhere' || subject.$type === 'RelationExprWhere') {
      if (subject.where) where = this.condition(subject.where as ViewAstNode);
      subject = subject.subject as ViewAstNode;
    }
    return {
      text: cst?.text ?? '',
      sourceRange: toSourceRange(cst),
      expression: this.expression(subject),
      ...(where && { where }),
      ...(withProps && { with: withProps }),
    };
  }

  /** An element or relation expression. */
  private expression(node: ViewAstNode): ViewElementExpression | ViewRelationExpression {
    switch (node.$type) {
      case 'DirectedRelationExpr': {
        const outgoing = node.source as ViewAstNode;
        return {
          type: 'direct',
          source: this.elementExpression(outgoing.from as ViewAstNode),
          target: this.elementExpression(node.target as ViewAstNode),
          ...this.relationKind(outgoing),
          bidirectional: outgoing.isBidirectional === true,
        };
      }
      case 'OutgoingRelationExpr':
        return {
          type: 'outgoing',
          source: this.elementExpression(node.from as ViewAstNode),
          ...this.relationKind(node),
          bidirectional: node.isBidirectional === true,
        };
      case 'IncomingRelationExpr':
        return { type: 'incoming', target: this.relationElementExpression(node) };
      case 'InOutRelationExpr':
        return { type: 'inOut', element: this.relationElementExpression(node) };
      default:
        return this.elementExpression(node);
    }
  }

  /**
   * The element of an incoming or in-out relation.  One the parser did not
   * recover (`include ->`) reads as an empty reference that does not
   * resolve: the resolvers do not accept an absent one.
   */
  private relationElementExpression(relation: ViewAstNode): ViewElementExpression {
    const element = relationElement(relation);
    return element ? this.elementExpression(element) : { type: 'element', ref: { text: '', target: null } };
  }

  /** An element expression: wildcard, reference with selector, `element.kind` / `element.tag`. */
  elementExpression(node: ViewAstNode): ViewElementExpression {
    switch (node.$type) {
      case 'WildcardExpression':
        return { type: 'wildcard' };
      case 'ElementKindExpression':
        return { type: 'elementKind', operator: node.isEqual ? '=' : '!=', kind: refText(node.kind) };
      case 'ElementTagExpression':
        return { type: 'elementTag', operator: node.isEqual ? '=' : '!=', tag: tagName(node.tag) };
      default: {
        const selector = SELECTORS[String(node.selector)];
        return { type: 'element', ref: this.elementRef(node.ref), ...(selector && { selector }) };
      }
    }
  }

  /** An element reference, resolved as LikeC4 scopes it in this view. */
  private elementRef(ref: unknown): ViewReference | ViewReference<LinkedTarget> {
    const text = (ref as ViewAstNode | undefined)?.$cstNode?.text ?? resolveFqnRef(ref);
    if (this.view === 'global') return { text, target: this.resolver.resolveGlobalScopeRef(ref) ?? null };
    if (this.view.type === 'deployment') return { text, target: this.resolver.resolveDeploymentRef(ref) ?? null };
    return { text, target: this.resolver.resolveElementRef(this.view, ref) ?? null };
  }

  /** The relationship kind written on an outgoing connector (`-[k]->` or `.k`). */
  private relationKind(node: ViewAstNode): { kind?: ViewRelationKind } {
    if (node.kind) return { kind: { name: refText(node.kind), form: 'bracket' } };
    const dot = node.dotKind as ViewAstNode | undefined;
    if (dot) return { kind: { name: refText(dot.kind), form: 'dot' } };
    return {};
  }

  /**
   * The properties of a `with { ... }` block, as LikeC4 parses them: the
   * last occurrence of a property wins; strings dedented and trimmed;
   * an element block's `summary` is its `description`.
   */
  private withProperties(props: ViewAstNode[] | undefined, relation: boolean): ViewWithProperties {
    const result: ViewWithProperties = {};
    for (const prop of props ?? []) {
      switch (prop.$type) {
        case 'NavigateToProperty':
        case 'RelationNavigateToProperty': {
          const text = refText((prop.value as ViewAstNode | undefined)?.view);
          if (text) result.navigateTo = this.viewRef(text, relation ? 'dynamic' : 'any');
          break;
        }
        case 'NotesProperty': {
          const value = viewText(prop.value);
          if (value) result.notes = value;
          break;
        }
        case 'ElementStringProperty':
        case 'RelationStringProperty':
        case 'NotationProperty': {
          const key = String(prop.key);
          if (key === 'description' || key === 'summary') {
            const value = viewText(prop.value);
            if (value) result.description = value;
          } else {
            const value = markdownAsString(prop.value as MarkdownOrStringNode | undefined);
            // LikeC4 drops an empty element notation, and keeps other empty strings.
            if (value !== undefined && !(key === 'notation' && !relation && value === '')) {
              if (key === 'title' || key === 'technology' || key === 'notation') result[key] = value;
            }
          }
          break;
        }
        case 'MultipleProperty':
          if (relation && typeof prop.value === 'boolean') result.multiple = prop.value;
          break;
      }
    }
    const style = relation ? readKindRelationshipStyle(props) : readElementStyleProps(props);
    if (style) result.style = style;
    return result;
  }

  /** A view reference written as `text`, resolved for the view types `role` accepts. */
  private viewRef(text: string, role: ViewTargetRole): ViewReference {
    return { text, target: this.resolver.resolveViewText(text, role) ?? null };
  }

  /**
   * A `where` condition; same-operator `and` / `or` chains are flattened, as
   * LikeC4 does.  A `not` the parser recovered without an operand is left
   * out, and so is a `not`, `and` or `or` that keeps no operand: undefined
   * when nothing remains.
   */
  private condition(node: ViewAstNode): ViewWhereCondition | undefined {
    switch (node.$type) {
      case 'WhereBinaryExpression': {
        const operator = String(node.operator).toLowerCase() === 'or' ? 'or' : 'and';
        const operands = [node.left, node.right].flatMap((side) => {
          if (!side) return [];
          const child = this.condition(side as ViewAstNode);
          if (!child) return [];
          return operator in child ? (child as Record<string, ViewWhereCondition[]>)[operator]! : [child];
        });
        if (operands.length === 0) return undefined;
        return operator === 'or' ? { or: operands } : { and: operands };
      }
      case 'WhereElementNegation':
      case 'WhereRelationNegation': {
        const operand = node.value ? this.condition(node.value as ViewAstNode) : undefined;
        return operand && { not: operand };
      }
      default:
        return this.leaf(node);
    }
  }

  /** A leaf of a `where` condition. */
  private leaf(node: ViewAstNode): ViewWhereLeaf {
    const type = node.$type ?? '';
    const field = /Tag$/.test(type) ? 'tag' : /Kind$/.test(type) ? 'kind' : 'metadata';
    const leaf: ViewWhereLeaf = { field };
    if (node.participant === 'source' || node.participant === 'target') leaf.participant = node.participant;
    if (field === 'metadata') leaf.key = String(node.key ?? '');
    const operator = whereOperator(node);
    if (operator) leaf.operator = operator;
    if (field === 'tag') leaf.value = tagName(node.value);
    else if (field === 'kind') leaf.value = refText(node.value);
    else if (node.value !== undefined && node.value !== null) leaf.value = node.value as string | boolean;
    return leaf;
  }
}

/** The element of an incoming or in-out relation expression; undefined when the parser recovered none. */
function relationElement(relation: ViewAstNode): ViewAstNode | undefined {
  const incoming = relation.$type === 'InOutRelationExpr' ? (relation.inout as ViewAstNode) : relation;
  return incoming.to as ViewAstNode | undefined;
}

/** Whether the condition `node` holds a `not` without an operand, at any depth. */
function hasEmptyNegation(node: ViewAstNode): boolean {
  switch (node.$type) {
    case 'WhereBinaryExpression':
      return [node.left, node.right].some((side) => Boolean(side) && hasEmptyNegation(side as ViewAstNode));
    case 'WhereElementNegation':
    case 'WhereRelationNegation':
      return !node.value || hasEmptyNegation(node.value as ViewAstNode);
    default:
      return false;
  }
}

/**
 * Whether the parser recovered the item `item` of an include / exclude rule
 * without an operand that the read replaces or leaves out: an incoming or
 * in-out relation without its element, or a `not` without its operand
 * anywhere in the condition.  Decided from the syntax tree, since the read
 * does not show a left-out `not`.  An absent side of `and` / `or`, an absent
 * condition and a written reference that does not resolve are not such
 * operands.
 */
export function isIncompleteItem(item: ViewAstNode): boolean {
  let subject = item;
  if (subject.$type === 'FqnExprWith' || subject.$type === 'RelationExprWith') subject = subject.subject as ViewAstNode;
  if (subject.$type === 'FqnExprWhere' || subject.$type === 'RelationExprWhere') {
    if (subject.where && hasEmptyNegation(subject.where as ViewAstNode)) return true;
    subject = subject.subject as ViewAstNode;
  }
  return (subject.$type === 'IncomingRelationExpr' || subject.$type === 'InOutRelationExpr') && !relationElement(subject);
}

const SELECTORS: Readonly<Record<string, 'children' | 'descendants' | 'expanded'>> = {
  '.*': 'children',
  '.**': 'descendants',
  '._': 'expanded',
};

/** The operator of a where leaf (`EqOperator`): `=`, `!=`, `is` or `is not`; undefined when none is written. */
function whereOperator(node: ViewAstNode): ViewWhereLeaf['operator'] {
  switch (node.operator) {
    case '=':
    case '!=':
      return node.operator;
    case 'is':
      return node.not ? 'is not' : 'is';
    default:
      return undefined;
  }
}

/** The text of a cross-reference as written. */
function refText(ref: unknown): string {
  return (ref as { $refText?: string } | undefined)?.$refText ?? '';
}

/** The name of a `TagRef` (`#t` → `t`). */
function tagName(tagRef: unknown): string {
  return refText((tagRef as { tag?: unknown } | undefined)?.tag).replace(/^#/, '');
}

/**
 * The step statements of the dynamic view `view` in source order (empty for
 * other views), with the position of each step in LikeC4's step sequence:
 * every step and chain segment LikeC4 parses takes the next number at the
 * top level (`step-NN`); a `par` block takes one number and numbers its own
 * steps (`step-NN:par.MM`); a stage-6 block takes one number.  Statements
 * LikeC4's parse drops take none.
 */
export function buildViewSteps(view: ViewDeclaration, resolver: ViewReferenceResolver): ViewStepStatementInfo[] {
  if (view.type !== 'dynamic') return [];
  const reader = new StepReader(view, resolver);
  let next = 1;
  return view.steps.map((statement) =>
    reader.statement(statement, (count) => {
      const step = next;
      next += count;
      return step;
    }),
  );
}

/** Takes `count` positions of a numbering level and returns the first. */
type Numbering = (count: number) => number;

/** Reads the step statements of one dynamic view. */
class StepReader {
  constructor(
    private readonly view: ViewDeclaration,
    private readonly resolver: ViewReferenceResolver,
  ) {}

  /**
   * One addressable statement.  `number` hands out positions at the level
   * of the statement; `parallel` is set inside a `par` block, whose number
   * its steps share.
   */
  statement(entry: ViewStepStatementEntry, number?: Numbering, parallel?: number): ViewStepStatementInfo {
    const cst = entry.node.$cstNode;
    const base = { path: entry.path ? [...entry.path] : [], text: cst?.text ?? '', sourceRange: toSourceRange(cst) };
    const inModel = this.resolver.stepContribution(this.view).effective(entry);
    switch (entry.form) {
      case 'step':
      case 'chain': {
        const sequence = (): ViewStepInfo['sequence'] => {
          if (!inModel || !number) return undefined;
          const position = number(1);
          return parallel === undefined ? { step: position } : { step: parallel, parallel: position };
        };
        const presence = number === undefined ? { inModel } : {};
        const segments = this.segments(entry.segments, sequence, presence);
        return entry.form === 'step'
          ? { ...base, ...presence, type: 'step', step: segments[0]! }
          : { ...base, ...presence, type: 'chain', segments };
      }
      case 'parallel': {
        const step = inModel ? number?.(1) : undefined;
        let inner = 1;
        const innerNumber: Numbering = (count) => {
          const first = inner;
          inner += count;
          return first;
        };
        const title = entry.node.title;
        return {
          ...base,
          type: 'parallel',
          keyword: entry.keyword === 'parallel' ? 'parallel' : 'par',
          ...(typeof title === 'string' && { title }),
          inModel,
          // A dropped block numbers nothing: its statements get no positions.
          statements: entry.statements.map((s) => this.statement(s, number && innerNumber, step)),
        };
      }
      case 'opaque': {
        if (inModel) number?.(1);
        const keyword = entry.keyword ?? '';
        const title = (keyword === 'try' ? entry.parts[0]?.node : entry.node)?.title;
        return {
          ...base, type: 'opaque', keyword, inModel,
          flow: {
            ...base,
            path: [...base.path],
            sourceRange: { ...base.sourceRange },
            keyword,
            ...(typeof title === 'string' && { title }),
            inModel,
            statements: entry.statements.map((child) => this.statement(child)),
            parts: entry.parts.map((part) => this.part(part)),
          },
        };
      }
    }
  }

  private part(entry: ViewStepBlockPart): ViewFlowPartInfo {
    const title = entry.node.title;
    return {
      path: [...entry.path],
      keyword: entry.keyword,
      ...(typeof title === 'string' && { title }),
      inModel: this.resolver.stepContribution(this.view).effective(entry),
      ...(entry.text !== undefined && { text: entry.text }),
      ...(entry.span && { sourceRange: { ...entry.span } }),
      statements: entry.statements.map((child) => this.statement(child)),
    };
  }

  /** The segments of a step or chain, with source and target in LikeC4's sense (LS `parseStep`, `recursiveParseStepSeries`). */
  private segments(
    segments: ViewStepSegment[],
    sequence: () => ViewStepInfo['sequence'],
    presence: Pick<ViewStepInfo, 'inModel'>,
  ): ViewStepInfo[] {
    const result: ViewStepInfo[] = [];
    /** Pairs of endpoints a later segment may return along (LikeC4's call stack of a chain) */
    const callstack: Array<[string, string]> = [];
    segments.forEach((segment, i) => {
      const node = segment.node;
      const target = this.endpoint(node.target);
      const kind = this.kind(node);
      let source: ViewStepInfo['source'];
      let direction: ViewStepInfo['direction'] = 'forward';
      let to = target;
      if (i === 0) {
        source = this.endpoint(node.source);
        if (node.isBackward) {
          [source, to] = [to, source];
          direction = 'backward';
        }
      } else {
        const previous = result[i - 1]!;
        source = previous.target;
        const key = (ref: ViewStepInfo['source']) => ref.target ?? ref.text;
        if (i === 1) {
          if (key(to) === key(previous.source)) direction = 'backward';
          else if (segments.length > 2) callstack.push([key(previous.source), key(previous.target)], [key(source), key(to)]);
        } else {
          const index = callstack.findIndex(([s, t]) => s === key(to) && t === key(source));
          if (index !== -1) {
            direction = 'backward';
            callstack.splice(index);
          } else callstack.push([key(source), key(to)]);
        }
      }
      const body = this.body((node.custom as ViewAstNode | undefined)?.props as ViewAstNode[] | undefined);
      const title = typeof node.title === 'string' ? removeIndent(node.title) : '';
      const position = sequence();
      const cst = node.$cstNode;
      const text = stepSegmentText(segment);
      result.push({
        source,
        target: to,
        direction,
        arrow: node.isBackward ? '<-' : kind?.form === 'dot' ? `.${kind.name}` : kind ? `-[${kind.name}]->` : '->',
        ...(kind && { kind }),
        ...(title !== '' && { title }),
        ...(body && { body }),
        ...(position && { sequence: position }),
        ...presence,
        ...(segments.length > 1 && { segment: segment.segment }),
        text,
        sourceRange: { ...toSourceRange(cst), offset: segment.offset, end: segment.end, ...this.position(segment) },
      });
    });
    return result;
  }

  /** Line and column of a segment's start offset. */
  private position(segment: ViewStepSegment): { line: number; column: number } {
    const root = this.root(segment.node);
    const text = (root.$cstNode as { text?: string } | undefined)?.text ?? '';
    const before = text.slice(0, segment.offset - (root.$cstNode?.offset ?? 0));
    const line = before.split('\n').length - 1;
    return { line, column: before.length - (before.lastIndexOf('\n') + 1) };
  }

  /** The document root of an AST node. */
  private root(node: ViewAstNode): ViewAstNode {
    let current = node;
    while (current.$container) current = current.$container;
    return current;
  }

  /** A step endpoint: an element reference resolved in the document scope. */
  private endpoint(ref: unknown): ViewStepInfo['source'] {
    const fqnRef = (ref as ViewAstNode | undefined)?.modelElement;
    const text = (ref as ViewAstNode | undefined)?.$cstNode?.text ?? resolveFqnRef(fqnRef);
    return { text, target: this.resolver.resolveElementRef(this.view, fqnRef) ?? null };
  }

  /** The relationship kind of a step or segment (`-[k]->` or `.k`). */
  private kind(node: ViewAstNode): ViewRelationKind | undefined {
    if (node.kind) return { name: refText(node.kind), form: 'bracket' };
    const dot = node.dotKind as ViewAstNode | undefined;
    return dot ? { name: refText(dot.kind), form: 'dot' } : undefined;
  }

  /** A step body, as LikeC4 parses it (LS `parseAbstractDynamicStep`); undefined when none or empty. */
  private body(props: ViewAstNode[] | undefined): ViewStepBody | undefined {
    if (!props) return undefined;
    const body: ViewStepBody = {};
    for (const prop of props) {
      switch (prop.$type) {
        case 'RelationNavigateToProperty': {
          const text = refText((prop.value as ViewAstNode | undefined)?.view);
          if (text) body.navigateTo = { text, target: this.resolver.resolveViewText(text, 'dynamic') ?? null };
          break;
        }
        case 'NotesProperty': {
          const value = viewText(prop.value);
          if (value) body.notes = value;
          break;
        }
        case 'RelationStringProperty':
        case 'NotationProperty': {
          const key = String(prop.key);
          if (prop.value === undefined) break;
          if (key === 'description') {
            const value = viewText(prop.value);
            if (value) body.description = value;
          } else if (key === 'title' || key === 'technology' || key === 'notation') {
            body[key] = markdownAsString(prop.value as MarkdownOrStringNode) ?? '';
          }
          break;
        }
      }
    }
    const style = readKindRelationshipStyle(props);
    if (style) body.style = style;
    return Object.keys(body).length > 0 ? body : undefined;
  }
}

/**
 * The source text of a step segment as reads report it (and as an address
 * `text` guard must give it): a single step's or a chain's first segment's
 * node text; for a later chain segment, the text from the end of the
 * previous segment to its own end (from its connector on).
 */
export function stepSegmentText(segment: ViewStepSegment): string {
  if (segment.segment === 0) return segment.node.$cstNode?.text ?? '';
  let root = segment.node;
  while (root.$container) root = root.$container;
  const text = root.$cstNode?.text;
  const rootOffset = root.$cstNode?.offset ?? 0;
  return text === undefined ? '' : text.slice(segment.offset - rootOffset, segment.end - rootOffset);
}
