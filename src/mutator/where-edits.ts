/**
 * The condition edits of one predicate item (lc4m-64 US-3, SC-003): the
 * whole `where` set, replaced or removed, and one node of the condition
 * tree — as the read reports it — replaced, removed, joined by a new
 * operand, or patched as a leaf.  Planned as minimal token edits:
 *
 * - paths follow the read's flattened tree (`PredicateReader.condition` in
 *   `src/query/view-query.ts`): same-operator `and` / `or` operands join
 *   their parent list across written parentheses, `not` has the operand `0`;
 * - each operand of a list also belongs to its **written chain**: the
 *   maximal run of same-operator binaries holding it as a direct operand
 *   that crosses no written parentheses.  Removing an operand takes one
 *   connector of that chain: the one after it, or, for the chain's last
 *   operand, the one before it;
 * - parentheses are added only where the grammar needs them: around an `or`
 *   that becomes an operand of an `and`, and around a `not` that gets a
 *   following sibling (`not` negates everything after it);
 * - the line-comment boundary of `list-edits.ts` applies to every cut.
 *
 * After planning, the candidate item is re-tokenized (the kept and written
 * tokens appear in their order), re-parsed as exactly one item and read
 * back; its `where` must equal the expected flattened tree.  A mismatch is a
 * plain internal `Error`: nothing is written.
 */
import { GrammarUtils, type CstNode } from 'langium';
import type { Lexer } from 'langium';
import { isLikeC4Id, type IncludeViewType, type ParsedAstNode, type ViewRuleKeyword } from '../parser/grammar.js';
import { getServices } from '../parser/services.js';
import type { ViewWhereCondition, ViewWhereLeaf } from '../query/types.js';
import type { ViewAstNode } from '../query/view-index.js';
import { globalScopeReader } from '../query/view-query.js';
import type { ViewReferenceResolver } from '../query/view-resolver.js';
import { formatTag, quoteOrdinaryText } from './codegen.js';
import { boundaryAfter, type ListComment } from './list-edits.js';
import type { WherePatch } from './rule-specs.js';
import { applyEdits, type TextEdit } from './text-edit.js';
import { InvalidWriteError, isExactlyOne, ruleItemProbe, type TextRange, type WrittenRange } from './write-checks.js';

/** What a condition plan needs besides the item and the patch. */
export interface WherePlanContext {
  /** The text of the document that holds the item */
  fullText: string;
  /** The kind of the item's rule */
  kind: ViewRuleKeyword;
  /** The view type the item's rule is read and parsed in */
  type: IncludeViewType;
  resolver: ViewReferenceResolver;
  /**
   * The other edits of the same patch inside the item (its expression, its
   * `with`), in document offsets: the probes use the final expression and
   * the post-condition reads the item with them applied
   */
  itemEdits?: readonly TextEdit[];
  /** The field of the `where` patch; default `patch.where` */
  field?: string;
}

/** The plan of a `where` patch. */
export interface WherePlan {
  /** The edits, in document offsets */
  edits: TextEdit[];
  /** The `where` the item reads back with after the edits (and `itemEdits`); undefined when it has none */
  expectedTree: ViewWhereCondition | undefined;
  /** The ranges the plan wrote, in the candidate item text (all edits applied), each with its field */
  writtenRanges: WrittenRange[];
  /** The candidate item text: the item with all edits applied */
  candidate: string;
  /**
   * The post-condition: the candidate is one item and reads back with
   * `expectedTree`.  Run after the candidate passed the item's checks
   * (`checkRuleItemAt`), so that a patch whose other parts the final item
   * does not accept is rejected on their field first.
   *
   * @throws {Error} an internal error when the candidate is not one item or
   *   reads back with another condition
   */
  verify(): void;
}

type Connective = 'and' | 'or';
/** The top-level form of a condition, as it binds at a place: a list operator, `not`, or an atom (a leaf or a parenthesised condition). */
type Top = Connective | 'not' | 'atom';
/** The operator of the place of a condition: the binary it is an operand of, a `not`, or the root of `where`. */
type PlaceOperator = Connective | 'not' | 'root';

interface Token {
  image: string;
  offset: number;
  end: number;
}

/** The visible tokens and the comments of a text. */
function lex(text: string): { tokens: Token[]; comments: ListComment[] } {
  const { tokens, hidden } = getServices().likec4.parser.Lexer.tokenize(text) as ReturnType<Lexer['tokenize']>;
  return {
    tokens: tokens.map((t) => ({ image: t.image, offset: t.startOffset, end: t.startOffset + t.image.length })),
    comments: (hidden ?? [])
      .filter((t) => t.image.startsWith('//') || t.image.startsWith('/*'))
      .map((t) => ({ offset: t.startOffset, end: t.startOffset + t.image.length, line: t.image.startsWith('//') })),
  };
}

const isBinary = (node: ViewAstNode | undefined): boolean => node?.$type === 'WhereBinaryExpression';
const isNegation = (node: ViewAstNode | undefined): boolean =>
  node?.$type === 'WhereElementNegation' || node?.$type === 'WhereRelationNegation';
const connective = (node: ViewAstNode): Connective => (String(node.operator).toLowerCase() === 'or' ? 'or' : 'and');
const isConnective = (image: string | undefined): boolean => image !== undefined && /^(and|or)$/i.test(image);

/** The tokens of a document with the pairs of written parentheses. */
class TokenIndex {
  readonly tokens: Token[];
  readonly comments: ListComment[];
  private readonly pair = new Map<number, number>();

  constructor(readonly text: string) {
    ({ tokens: this.tokens, comments: this.comments } = lex(text));
    const open: number[] = [];
    this.tokens.forEach((token, i) => {
      if (token.image === '(') open.push(i);
      else if (token.image === ')' && open.length > 0) {
        const j = open.pop()!;
        this.pair.set(j, i);
        this.pair.set(i, j);
      }
    });
  }

  /** The index of the first token at or after `offset`. */
  at(offset: number): number {
    let lo = 0;
    let hi = this.tokens.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.tokens[mid]!.offset < offset) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** The token right before `offset`, if any. */
  before(offset: number): Token | undefined {
    return this.tokens[this.at(offset) - 1];
  }

  /** The first token at or after `offset`, if any. */
  after(offset: number): Token | undefined {
    return this.tokens[this.at(offset)];
  }

  /** The range of the tokens of `range` without the written parentheses around all of them, and the number of those pairs. */
  core(range: TextRange): { range: TextRange; pairs: number } {
    let first = this.at(range.offset);
    let last = this.at(range.end) - 1;
    let pairs = 0;
    while (first < last && this.tokens[first]!.image === '(' && this.pair.get(first) === last) {
      first++;
      last--;
      pairs++;
    }
    return { range: { offset: this.tokens[first]!.offset, end: this.tokens[last]!.end }, pairs };
  }

  /** `core` with the written parentheses around it. */
  outer(core: TextRange): TextRange {
    let { offset, end } = core;
    for (;;) {
      const i = this.at(offset) - 1;
      const j = this.at(end);
      if (i < 0 || this.tokens[i]!.image !== '(' || this.pair.get(i) !== j) return { offset, end };
      offset = this.tokens[i]!.offset;
      end = this.tokens[j]!.end;
    }
  }
}

/** A node of the condition tree as the read reports it. */
interface ConditionNode {
  ast: ViewAstNode;
  read: ViewWhereCondition;
  path: number[];
  children: ConditionNode[];
  parent?: ConditionNode;
  /** The node without the written parentheses around it */
  core: TextRange;
  /** The node with them */
  outer: TextRange;
}

/** A written chain: same-operator binaries that cross no written parentheses. */
interface Chain {
  operator: Connective;
  /** The direct operands, in source order */
  operands: ViewAstNode[];
  /** The connector between operand `i` and `i + 1` */
  connectors: Token[];
}

function cstRange(node: ViewAstNode): TextRange {
  const cst = node.$cstNode;
  if (!cst) throw new Error('internal: a condition node has no CST node');
  return { offset: cst.offset, end: cst.end };
}

/**
 * The condition of an item: its tree as the read reports it, with the
 * written ranges and chains of its nodes.
 */
class ConditionIndex {
  readonly root: ConditionNode | undefined;
  private readonly ranges = new Map<ViewAstNode, { core: TextRange; outer: TextRange }>();
  private readonly chains = new Map<ViewAstNode, Chain>();

  constructor(readonly tokens: TokenIndex, where: ViewAstNode | undefined, read: ViewWhereCondition | undefined) {
    this.root = where && read ? this.node(where, read, [], undefined) : undefined;
  }

  /** The written ranges of an AST node of the condition. */
  range(ast: ViewAstNode): { core: TextRange; outer: TextRange } {
    let range = this.ranges.get(ast);
    if (!range) {
      const core = this.tokens.core(cstRange(ast)).range;
      range = { core, outer: this.tokens.outer(core) };
      this.ranges.set(ast, range);
    }
    return range;
  }

  /** Whether the AST node is written in parentheses. */
  parenthesised(ast: ViewAstNode): boolean {
    const { core, outer } = this.range(ast);
    return core.offset !== outer.offset;
  }

  /** The written chain `ast` is a direct operand of; undefined for the root and the operand of a `not`. */
  chainOf(ast: ViewAstNode): Chain | undefined {
    let binary = ast.$container;
    if (!isBinary(binary) || ast === binary) return undefined;
    const operator = connective(binary!);
    while (isBinary(binary!.$container) && connective(binary!.$container!) === operator && !this.parenthesised(binary!)) {
      binary = binary!.$container;
    }
    let chain = this.chains.get(binary!);
    if (!chain) {
      const operands: ViewAstNode[] = [];
      const collect = (node: ViewAstNode): void => {
        for (const side of [node.left, node.right] as ViewAstNode[]) {
          if (isBinary(side) && connective(side) === operator && !this.parenthesised(side)) collect(side);
          else operands.push(side);
        }
      };
      collect(binary!);
      const connectors = operands.slice(1).map((operand, i) => {
        const between = this.tokens.tokens.slice(
          this.tokens.at(this.range(operands[i]!).outer.end),
          this.tokens.at(this.range(operand).outer.offset),
        );
        if (between.length !== 1 || !isConnective(between[0]!.image)) {
          throw new Error('internal: a written chain without one connector between two operands');
        }
        return between[0]!;
      });
      chain = { operator, operands, connectors };
      this.chains.set(binary!, chain);
    }
    return chain;
  }

  /** The operator of the place of `ast`, seen from outside its written parentheses. */
  placeOperator(ast: ViewAstNode): PlaceOperator {
    const container = ast.$container;
    if (isBinary(container)) return connective(container!);
    if (isNegation(container)) return 'not';
    return 'root';
  }

  /** Whether a connector follows `ast` (outside its parentheses): a `not` written there would take it in. */
  followed(ast: ViewAstNode): boolean {
    return isConnective(this.tokens.after(this.range(ast).outer.end)?.image);
  }

  /** How `ast` binds where it is written. */
  top(ast: ViewAstNode): Top {
    if (this.parenthesised(ast)) return 'atom';
    if (isBinary(ast)) return connective(ast);
    return isNegation(ast) ? 'not' : 'atom';
  }

  /** The node at `path`; undefined when the path names none. */
  find(path: readonly number[]): ConditionNode | undefined {
    let node = this.root;
    for (const index of path) node = node?.children[index];
    return node;
  }

  private node(ast: ViewAstNode, read: ViewWhereCondition, path: number[], parent: ConditionNode | undefined): ConditionNode {
    const node: ConditionNode = { ast, read, path, parent, children: [], ...this.range(ast) };
    if (isBinary(ast)) {
      const operator = connective(ast);
      const operands: ViewAstNode[] = [];
      const flatten = (side: ViewAstNode): void => {
        if (isBinary(side) && connective(side) === operator) {
          flatten(side.left as ViewAstNode);
          flatten(side.right as ViewAstNode);
        } else operands.push(side);
      };
      flatten(ast.left as ViewAstNode);
      flatten(ast.right as ViewAstNode);
      const list = (read as Record<string, ViewWhereCondition[]>)[operator];
      if (!list || list.length !== operands.length) throw new Error('internal: the condition read does not match its syntax tree');
      node.children = operands.map((operand, i) => this.node(operand, list[i]!, [...path, i], node));
    } else if (isNegation(ast)) {
      const negated = (read as { not?: ViewWhereCondition }).not;
      if (!negated) throw new Error('internal: the condition read does not match its syntax tree');
      node.children = [this.node(ast.value as ViewAstNode, negated, [...path, 0], node)];
    }
    return node;
  }
}

/** Whether `top` needs parentheses at a place with `operator`, followed by a connector or not. */
function needsParentheses(top: Top, operator: PlaceOperator, followed: boolean): boolean {
  return (top === 'or' && operator === 'and') || (top === 'not' && followed);
}

const wrapped = (text: string, parentheses: boolean): string => (parentheses ? `(${text})` : text);

/** The read tree with same-operator lists flattened and one-operand lists replaced by their operand, as the read reports a written tree. */
function normalized(condition: ViewWhereCondition): ViewWhereCondition {
  for (const operator of ['and', 'or'] as const) {
    if (operator in condition) {
      const operands = (condition as Record<Connective, ViewWhereCondition[]>)[operator].flatMap((operand) => {
        const child = normalized(operand);
        return operator in child ? (child as Record<Connective, ViewWhereCondition[]>)[operator] : [child];
      });
      return operands.length === 1 ? operands[0]! : ({ [operator]: operands } as ViewWhereCondition);
    }
  }
  if ('not' in condition) return { not: normalized(condition.not) };
  return condition;
}

/** `tree` with the node at `path` replaced by what `change` returns for it (no node to remove it from its list). */
function changedAt(
  tree: ViewWhereCondition,
  path: readonly number[],
  change: (node: ViewWhereCondition) => ViewWhereCondition | ViewWhereCondition[],
): ViewWhereCondition {
  const at = (node: ViewWhereCondition, depth: number): ViewWhereCondition | ViewWhereCondition[] => {
    if (depth === path.length) return change(node);
    const index = path[depth]!;
    if ('not' in node) return { not: at(node.not, depth + 1) as ViewWhereCondition };
    const operator: Connective = 'and' in node ? 'and' : 'or';
    const operands = (node as Record<Connective, ViewWhereCondition[]>)[operator];
    return {
      [operator]: operands.flatMap((operand, i) => (i === index ? at(operand, depth + 1) : [operand])),
    } as ViewWhereCondition;
  };
  return at(tree, 0) as ViewWhereCondition;
}

/** A stable text of a condition for comparing two trees. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** A planned edit with the ranges of its new text that the plan wrote. */
interface PlannedEdit extends TextEdit {
  written?: Array<{ offset: number; end: number; field: string }>;
}

/** An insertion of `parts` at `offset`: each part a text, or a written text with its field. */
function insertion(offset: number, parts: Array<string | { text: string; field: string }>): PlannedEdit {
  let newText = '';
  const written: Array<{ offset: number; end: number; field: string }> = [];
  for (const part of parts) {
    if (typeof part === 'string') newText += part;
    else {
      written.push({ offset: newText.length, end: newText.length + part.text.length, field: part.field });
      newText += part.text;
    }
  }
  return { offset, end: offset, newText, written };
}

/** The subject and the `where` of an item: the item node unwrapped from `with`. */
function whereParts(item: ViewAstNode): { subject: ViewAstNode; whereNode?: ViewAstNode; condition?: ViewAstNode } {
  let subject = item;
  if (subject.$type === 'FqnExprWith' || subject.$type === 'RelationExprWith') subject = subject.subject as ViewAstNode;
  if (subject.$type === 'FqnExprWhere' || subject.$type === 'RelationExprWhere') {
    return { subject: subject.subject as ViewAstNode, whereNode: subject, condition: subject.where as ViewAstNode | undefined };
  }
  return { subject };
}

/** Whether `f` is applied before `e` (its new text lands before `e`'s), as `applyEdits` orders them. */
function lands(f: TextEdit, fi: number, e: TextEdit, ei: number): boolean {
  if (f === e || f.end > e.offset) return false;
  const bothInsertAt = f.offset === e.offset && f.end === f.offset && e.end === e.offset;
  return !bothInsertAt || fi < ei;
}

const delta = (edit: TextEdit): number => edit.newText.length - (edit.end - edit.offset);

/** Where the new text of `edits[i]` lands in the result of `applyEdits(text, edits)`. */
export function landing(edits: readonly TextEdit[], i: number): number {
  const e = edits[i]!;
  return edits.reduce((offset, f, fi) => (lands(f, fi, e, i) ? offset + delta(f) : offset), e.offset);
}

/** Where a kept offset `p` of the text lands after `edits`. */
function mapped(edits: readonly TextEdit[], p: number): number {
  return edits.reduce((offset, f) => (f.end <= p ? offset + delta(f) : offset), p);
}

/**
 * The plan of a `where` patch of the item `item` (an `Expressions` value
 * of the document `context.fullText`).  The patch has passed
 * `wherePatchShape` (T001).  The caller has refused an incomplete item
 * (`isIncompleteItem`), so the condition as read and its syntax tree have
 * the same shape.
 *
 * @throws {InvalidWriteError} on `<field>.at` (a path that names no node,
 *   the root or the only operand of a `not` to remove, a non-leaf for a leaf
 *   patch), `<field>` / `<field>.replace` / `<field>.add` (a text that is
 *   not exactly one condition), `<field>.operator` / `<field>.value` (a leaf
 *   combination US-3 does not allow, a value that is not a name)
 * @throws {Error} an internal error when the candidate does not keep the
 *   tokens; the read-back post-condition is {@link WherePlan.verify}
 */
export function planWherePatch(item: ViewAstNode, patch: WherePatch, context: WherePlanContext): WherePlan {
  const field = context.field ?? 'patch.where';
  const { fullText, resolver } = context;
  const reader = globalScopeReader(resolver);
  const tokens = new TokenIndex(fullText);
  const { subject, whereNode, condition } = whereParts(item);
  const current = reader.item(item).where;
  const index = new ConditionIndex(tokens, condition, current);
  const itemRange = cstRange(item);
  const otherEdits = context.itemEdits ?? [];

  // The final expression, for the probes of written conditions.  An insertion
  // at the expression's end (a new `with`) follows the condition: not part of it.
  const subjectRange = cstRange(subject);
  const insertsAfter = (e: TextEdit): boolean => e.offset === e.end && e.offset === subjectRange.end;
  const expression = applyEdits(
    fullText.slice(subjectRange.offset, subjectRange.end),
    otherEdits
      .filter((e) => e.offset >= subjectRange.offset && e.end <= subjectRange.end && !insertsAfter(e))
      .map((e) => ({ ...e, offset: e.offset - subjectRange.offset, end: e.end - subjectRange.offset })),
  );

  /** The written condition `text`, checked to be exactly one condition after the final expression. */
  const writtenCondition = (text: string, at: string): { read: ViewWhereCondition; top: Top } => {
    const prefix = `${expression} where `;
    const probeText = prefix + text;
    const probe = ruleItemProbe(context.kind, probeText, context.type);
    const node = isExactlyOne(
      probe && { ...probe, nodes: probe.nodes.filter((n) => n.$type === 'FqnExprWhere' || n.$type === 'RelationExprWhere') },
      { offset: 0, end: probeText.length },
      at,
      'condition',
    );
    const conditionNode = (node as ParsedAstNode).where as ViewAstNode | undefined;
    const read = reader.item(node as unknown as ViewAstNode).where;
    if (!conditionNode || !read) throw new InvalidWriteError(at, `${JSON.stringify(text)} is not exactly one condition`);
    const own = new TokenIndex(text);
    const whole = own.tokens.length > 0 ? { offset: own.tokens[0]!.offset, end: own.tokens.at(-1)!.end } : { offset: 0, end: 0 };
    const top: Top = own.core(whole).pairs > 0
      ? 'atom'
      : isBinary(conditionNode) ? connective(conditionNode) : isNegation(conditionNode) ? 'not' : 'atom';
    return { read, top };
  };

  let edits: PlannedEdit[];
  let expectedTree: ViewWhereCondition | undefined;

  if (patch === null || typeof patch === 'string') {
    if (patch === null) {
      if (!whereNode) return finish([], current);
      const keyword = GrammarUtils.findNodeForKeyword(whereNode.$cstNode as CstNode | undefined, 'where');
      if (!keyword) throw new Error('internal: a where without its keyword');
      const end = condition ? index.range(condition).outer.end : keyword.end;
      const previous = tokens.before(keyword.offset);
      const lastComment = tokens.comments.filter((c) => c.end <= keyword.offset && c.offset >= (previous?.end ?? 0)).at(-1);
      const start = boundaryAfter(fullText, lastComment?.end ?? previous?.end ?? keyword.offset, tokens.comments);
      edits = [{ offset: start, end, newText: '' }];
      expectedTree = undefined;
    } else {
      const written = writtenCondition(patch, field);
      if (condition) {
        const { outer } = index.range(condition);
        edits = [{ offset: outer.offset, end: outer.end, newText: patch, written: [{ offset: 0, end: patch.length, field }] }];
      } else if (whereNode) {
        const keyword = GrammarUtils.findNodeForKeyword(whereNode.$cstNode as CstNode | undefined, 'where');
        if (!keyword) throw new Error('internal: a where without its keyword');
        edits = [insertion(keyword.end, [' ', { text: patch, field }])];
      } else {
        edits = [insertion(subjectRange.end, [' where ', { text: patch, field }])];
      }
      expectedTree = written.read;
    }
    return finish(edits, expectedTree);
  }

  const at = patch.at;
  const target = index.find(at);
  if (!target || !current) {
    throw new InvalidWriteError(`${field}.at`, `${JSON.stringify(at)} names no node of the item's condition`);
  }
  const x = target.ast;
  const xRange = index.range(x);

  if ('replace' in patch) {
    const written = writtenCondition(patch.replace, `${field}.replace`);
    const inside = index.parenthesised(x);
    const parentheses = !inside && needsParentheses(written.top, index.placeOperator(x), index.followed(x));
    edits = [insertionReplacing(xRange.core, wrapped(patch.replace, parentheses), parentheses ? 1 : 0, patch.replace.length, `${field}.replace`)];
    expectedTree = normalized(changedAt(current, at, () => written.read));
  } else if ('remove' in patch) {
    const parent = target.parent;
    if (!parent) throw new InvalidWriteError(`${field}.at`, 'the root of the condition cannot be removed: remove the whole condition with where: null');
    if (isNegation(parent.ast)) {
      throw new InvalidWriteError(`${field}.at`, "the only operand of a 'not' cannot be removed: remove or replace the 'not' through its own path");
    }
    const chain = index.chainOf(x);
    if (!chain) throw new Error('internal: a list operand outside a written chain');
    const k = chain.operands.indexOf(x);
    if (k < chain.operands.length - 1) {
      const connector = chain.connectors[k]!;
      let end = connector.end;
      while (end < fullText.length && /\s/.test(fullText[end]!)) end++;
      // A comment the operand is written after belongs to it (US-1), up to the token before it inside its written group.
      edits = [{ offset: ownStart(tokens, xRange.outer.offset), end, newText: '' }];
    } else {
      const previous = index.range(chain.operands[k - 1]!).outer.end;
      edits = [{ offset: boundaryAfter(fullText, previous, tokens.comments), end: xRange.outer.end, newText: '' }];
    }
    expectedTree = normalized(changedAt(current, at, () => []));
  } else if ('add' in patch) {
    const written = writtenCondition(patch.add, `${field}.add`);
    const operator = patch.operator;
    const after = patch.position === 'after';
    const chain = index.chainOf(x);
    const addField = `${field}.add`;
    // US-3: an operand in its own written parentheses that gains a neighbour gets it inside them, unless its
    // form would then need a pair of its own (a `not` or a looser list); the written pair is the group's.
    const coreTop: Top = isBinary(x) ? connective(x) : isNegation(x) ? 'not' : 'atom';
    if (index.parenthesised(x) && !needsParentheses(coreTop, operator, after)) {
      const t = wrapped(patch.add, needsParentheses(written.top, operator, !after));
      edits = [after
        ? insertion(xRange.core.end, [` ${operator} `, { text: t, field: addField }])
        : insertion(xRange.core.offset, [{ text: t, field: addField }, ` ${operator} `])];
      expectedTree = normalized(changedAt(current, at, (node) => ({ [operator]: after ? [node, written.read] : [written.read, node] }) as ViewWhereCondition));
    } else if (chain && chain.operator === operator) {
      // Joins the written chain next to `x`.
      const k = chain.operands.indexOf(x);
      const followed = after ? index.followed(x) : true;
      const t = wrapped(patch.add, needsParentheses(written.top, operator, followed));
      const wrapX = after && !index.parenthesised(x) && index.top(x) === 'not';
      edits = [];
      if (wrapX) edits.push({ offset: xRange.core.offset, end: xRange.core.offset, newText: '(' });
      if (after) {
        const connector = chain.connectors[k];
        if (connector) edits.push(insertion(connector.offset, [`${operator} `, { text: t, field: addField }, ' ']));
        else edits.push(insertion(xRange.outer.end, [wrapX ? ')' : '', ` ${operator} `, { text: t, field: addField }]));
        if (wrapX && connector) edits.push({ offset: xRange.outer.end, end: xRange.outer.end, newText: ')' });
      } else {
        edits.push(insertion(ownStart(tokens, xRange.outer.offset), [{ text: t, field: addField }, ` ${operator} `]));
      }
      expectedTree = normalized(changedAt(current, at, (node) => (after ? [node, written.read] : [written.read, node])));
    } else {
      // A new two-operand group in place of `x`.
      const place = index.placeOperator(x);
      const xFollowed = index.followed(x);
      // The group's own parentheses: its place is the place of `x`, outside the parentheses written around `x`.
      const group = needsParentheses(operator, place, xFollowed);
      const secondFollowed = group ? false : xFollowed;
      const xTop = index.top(x);
      const tFirst = !after;
      const xParentheses = needsParentheses(xTop, operator, tFirst ? secondFollowed : true);
      const t = wrapped(patch.add, needsParentheses(written.top, operator, tFirst ? true : secondFollowed));
      const startParts: Array<string | { text: string; field: string }> = [];
      const endParts: Array<string | { text: string; field: string }> = [];
      if (group) startParts.push('(');
      if (tFirst) startParts.push({ text: t, field: addField }, ` ${operator} `);
      if (after) endParts.push(` ${operator} `, { text: t, field: addField });
      if (group) endParts.push(')');
      edits = [];
      const start = ownStart(tokens, xRange.outer.offset);
      if (startParts.length > 0) edits.push(insertion(start, startParts));
      if (xParentheses) edits.push({ offset: xRange.outer.offset, end: xRange.outer.offset, newText: '(' });
      const close = insertion(xRange.outer.end, [xParentheses ? ')' : '', ...endParts]);
      if (close.newText !== '') edits.push(close);
      expectedTree = normalized(changedAt(current, at, (node) => ({ [operator]: after ? [node, written.read] : [written.read, node] }) as ViewWhereCondition));
    }
  } else {
    ({ edits, expectedTree } = leafEdits(x, target.read, patch, field, current, at));
  }
  return finish(edits, expectedTree);

  /** A replacement of `range` by `text`, whose written part starts after `lead` characters and spans `length`. */
  function insertionReplacing(range: TextRange, text: string, lead: number, length: number, writtenField: string): PlannedEdit {
    return { offset: range.offset, end: range.end, newText: text, written: [{ offset: lead, end: lead + length, field: writtenField }] };
  }

  /** The candidate, its post-conditions and the written ranges. */
  function finish(planned: PlannedEdit[], expected: ViewWhereCondition | undefined): WherePlan {
    const all: TextEdit[] = [...planned, ...otherEdits].map((e) => ({ ...e, offset: e.offset - itemRange.offset, end: e.end - itemRange.offset }));
    const itemText = fullText.slice(itemRange.offset, itemRange.end);
    const candidate = applyEdits(itemText, all);
    keepsTokens(itemText, all, candidate);
    const verify = (): void => {
      const probe = ruleItemProbe(context.kind, candidate, context.type);
      // The item spans its tokens: a comment kept at the end of the candidate, such as one before a removed
      // `where`, lies outside the item node.
      const { tokens: visible } = lex(candidate);
      const span = { offset: visible[0]?.offset ?? 0, end: visible.at(-1)?.end ?? candidate.length };
      let node: ParsedAstNode;
      try {
        node = isExactlyOne(probe, span, 'item', 'item');
      } catch {
        throw new Error(`internal: the condition edit of ${JSON.stringify(itemText)} gives ${JSON.stringify(candidate)}, which is not one item`);
      }
      const read = reader.item(node as unknown as ViewAstNode).where;
      if (canonical(read) !== canonical(expected)) {
        throw new Error(
          `internal: the condition edit of ${JSON.stringify(itemText)} gives ${JSON.stringify(candidate)}, which reads as ${canonical(read)}, not ${canonical(expected)}`,
        );
      }
    };
    const writtenRanges = planned.flatMap((edit, i) => {
      const at = landing(all, i);
      return (edit.written ?? []).map((w) => ({ offset: at + w.offset, end: at + w.end, field: w.field }));
    });
    return { edits: planned.map(({ written: _written, ...edit }) => edit), expectedTree: expected, writtenRanges, candidate, verify };
  }

  /** The edits of a leaf patch. */
  function leafEdits(
    leaf: ViewAstNode,
    read: ViewWhereCondition,
    patch: { at: number[]; operator?: ViewWhereLeaf['operator'] | null; value?: string | boolean | null },
    field: string,
    tree: ViewWhereCondition,
    path: number[],
  ): { edits: PlannedEdit[]; expectedTree: ViewWhereCondition } {
    if (isBinary(leaf) || isNegation(leaf)) {
      throw new InvalidWriteError(`${field}.at`, `${JSON.stringify(path)} names ${isBinary(leaf) ? `an '${connective(leaf)}' list` : "a 'not'"}, not a leaf`);
    }
    const old = read as ViewWhereLeaf;
    const cst = leaf.$cstNode as CstNode | undefined;
    const operatorNode = GrammarUtils.findNodeForProperty(cst, 'operator');
    const notNode = GrammarUtils.findNodeForProperty(cst, 'not');
    const valueNode = GrammarUtils.findNodeForProperty(cst, 'value');
    const hasOperator = 'operator' in patch;
    const hasValue = 'value' in patch;
    if (!hasOperator && !hasValue) throw new InvalidWriteError(field, 'a leaf patch needs an operator or a value');
    const operatorField = `${field}.operator`;
    const valueField = `${field}.value`;
    const next: ViewWhereLeaf = { ...old };
    const result: PlannedEdit[] = [];

    if (old.field !== 'metadata') {
      if (patch.operator === null) throw new InvalidWriteError(operatorField, `a ${old.field} leaf has no form without a comparison`);
      if (patch.value === null) throw new InvalidWriteError(valueField, `a ${old.field} leaf has no form without a comparison`);
    }
    const valueText = (value: string | boolean): string => {
      if (old.field === 'metadata') return typeof value === 'boolean' ? String(value) : quoteOrdinaryText(value);
      if (typeof value !== 'string') throw new InvalidWriteError(valueField, `expected a ${old.field} name, got ${JSON.stringify(value)}`);
      if (old.field === 'tag') {
        try {
          return formatTag(value);
        } catch {
          throw new InvalidWriteError(valueField, `${JSON.stringify(value)} is not a tag name`);
        }
      }
      if (!isLikeC4Id(value)) throw new InvalidWriteError(valueField, `${JSON.stringify(value)} is not a kind name`);
      return value;
    };
    // The read reports a tag without `#`, and a metadata `true` / `false` token as the string the quoted form gives (US-3).
    const readValue = (value: string | boolean): string => (old.field === 'tag' ? String(value).replace(/^#/, '') : String(value));

    if (old.field === 'metadata' && !operatorNode) {
      // A key test: it takes a comparison only with both parts.
      const operator = patch.operator ?? undefined;
      const value = patch.value ?? undefined;
      if (operator === undefined && value === undefined) return { edits: [], expectedTree: tree };
      if (operator === undefined) throw new InvalidWriteError(operatorField, 'a metadata key test takes a comparison only with both operator and value');
      if (value === undefined) throw new InvalidWriteError(valueField, 'a metadata key test takes a comparison only with both operator and value');
      const key = GrammarUtils.findNodeForProperty(cst, 'key');
      if (!key) throw new Error('internal: a metadata leaf without its key');
      result.push(insertion(key.end, [' ', { text: operator, field: operatorField }, ' ', { text: valueText(value), field: valueField }]));
      next.operator = operator;
      next.value = readValue(value);
    } else {
      if (!operatorNode || !valueNode) throw new Error('internal: a comparison without its operator or value');
      if (old.field === 'metadata' && patch.value === null) {
        if (hasOperator) throw new InvalidWriteError(operatorField, 'an operator cannot be written with value: null, which removes the comparison');
        const key = GrammarUtils.findNodeForProperty(cst, 'key');
        if (!key) throw new Error('internal: a metadata leaf without its key');
        result.push({ offset: key.end, end: valueNode.end, newText: '' });
        delete next.operator;
        delete next.value;
      } else {
        if (patch.operator === null) throw new InvalidWriteError(operatorField, 'the operator of a comparison is removed only with value: null');
        if (patch.operator !== undefined) {
          const end = (notNode ?? operatorNode).end;
          result.push({ offset: operatorNode.offset, end, newText: patch.operator, written: [{ offset: 0, end: patch.operator.length, field: operatorField }] });
          next.operator = patch.operator;
        }
        if (patch.value !== undefined && patch.value !== null) {
          const text = valueText(patch.value);
          result.push({ offset: valueNode.offset, end: valueNode.end, newText: text, written: [{ offset: 0, end: text.length, field: valueField }] });
          next.value = readValue(patch.value);
        }
      }
    }
    return { edits: result, expectedTree: normalized(changedAt(tree, path, () => next)) };
  }
}

/** Where a node starts with its own leading comments: the first comment after the token before it, else the node. */
function ownStart(tokens: TokenIndex, offset: number): number {
  const previous = tokens.before(offset);
  return tokens.comments.find((c) => c.offset >= (previous?.end ?? 0) && c.end <= offset)?.offset ?? offset;
}

/**
 * The re-tokenize post-condition: the candidate's tokens are the tokens of
 * `text` that no edit touches and the tokens of every new text, in the
 * order the edits place them — so nothing kept or written was swallowed by
 * a comment or joined to a neighbour.
 *
 * @throws {Error} an internal error on a mismatch
 */
function keepsTokens(text: string, edits: readonly TextEdit[], candidate: string): void {
  const touched = (token: Token): boolean =>
    edits.some((e) => (e.end > e.offset ? token.offset < e.end && token.end > e.offset : token.offset < e.offset && token.end > e.offset));
  const expected = [
    ...lex(text).tokens.filter((t) => !touched(t)).map((t) => ({ at: mapped(edits, t.offset), image: t.image })),
    ...edits.flatMap((e, i) => {
      const at = landing(edits, i);
      return lex(e.newText).tokens.map((t) => ({ at: at + t.offset, image: t.image }));
    }),
  ].sort((a, b) => a.at - b.at);
  const actual = lex(candidate).tokens;
  if (expected.length !== actual.length || expected.some((t, i) => t.image !== actual[i]!.image || t.at !== actual[i]!.offset)) {
    throw new Error(`internal: the condition edit gives ${JSON.stringify(candidate)}, which does not keep the tokens of the item in order`);
  }
}
