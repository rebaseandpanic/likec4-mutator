/**
 * Questions about the LikeC4 grammar answered by the installed
 * `@likec4/language-server` itself (its lexer and grammar), so they cannot
 * drift from the parser that later reads the generated text.
 */
import { Content as LibIcons } from '@likec4/language-server/likec4lib';
import { GrammarUtils, type AstNode } from 'langium';
import { getServices } from './services.js';

/** Minimal structural view of the Langium grammar AST nodes walked below. */
interface GrammarNode {
  readonly $type: string;
  readonly value?: string;
  readonly name?: string;
  readonly rule?: { readonly ref?: GrammarNode };
  readonly definition?: GrammarNode;
  readonly terminal?: GrammarNode;
  readonly elements?: ReadonlyArray<GrammarNode>;
}

let idTokenTypes: ReadonlySet<string> | null = null;

/**
 * Token types the `Id` parser rule accepts: the `IdTerminal` terminal plus
 * every keyword reachable through its alternatives (e.g. `element`, `model`,
 * theme colors).  Any other keyword — `title`, `link`, `metadata`, ... — is
 * lexed as a keyword token and is not an `Id`.
 */
function getIdTokenTypes(): ReadonlySet<string> {
  if (idTokenTypes) return idTokenTypes;
  const grammar = getServices().likec4.Grammar as unknown as {
    rules: ReadonlyArray<GrammarNode>;
  };
  const idRule = grammar.rules.find((r) => r.$type === 'ParserRule' && r.name === 'Id');
  if (!idRule?.definition) {
    throw new Error('LikeC4 grammar has no Id parser rule');
  }
  const types = new Set<string>();
  const visitedRules = new Set<GrammarNode>([idRule]);
  const walk = (node: GrammarNode | undefined): void => {
    if (!node) return;
    if (node.$type === 'Keyword' && node.value !== undefined) {
      types.add(node.value);
      return;
    }
    if (node.$type === 'RuleCall') {
      const target = node.rule?.ref;
      if (!target || visitedRules.has(target)) return;
      visitedRules.add(target);
      if (target.$type === 'TerminalRule') {
        if (target.name !== undefined) types.add(target.name);
        return;
      }
      walk(target.definition);
      return;
    }
    walk(node.terminal);
    for (const child of node.elements ?? []) walk(child);
  };
  walk(idRule.definition);
  idTokenTypes = types;
  return types;
}

/**
 * Whether `name` is lexed as exactly one token that the grammar's `Id` rule
 * accepts — the form of a metadata attribute key (`MetadataAttribute:
 * key=Id ...`).
 *
 * Rejected, for example: `1abc` (lexed as a hex number), `-x`, `_`, `a b`,
 * `true` / `true-x` (the BOOLEAN terminal wins over identifiers) and keywords
 * outside the `Id` rule such as `title` or `metadata`.
 */
export function isLikeC4Id(name: string): boolean {
  const { tokens, errors, hidden } = getServices().likec4.parser.Lexer.tokenize(name);
  if (errors.length > 0 || (hidden?.length ?? 0) > 0 || tokens.length !== 1) return false;
  const [token] = tokens;
  return token!.image === name && getIdTokenTypes().has(token!.tokenType.name);
}

/** The declarations of a `specification` block a name can be given to. */
export type SpecificationDeclarationType = 'element' | 'relationship' | 'deploymentNode' | 'tag' | 'color';

/** The AST property of a `specification` block holding each declaration type. */
const SPECIFICATION_DECLARATIONS: Readonly<Record<SpecificationDeclarationType, string>> = {
  element: 'elements',
  relationship: 'relationships',
  deploymentNode: 'deploymentNodes',
  tag: 'tags',
  color: 'colors',
};

/**
 * Whether LikeC4's grammar accepts `name` as the name of a declaration of
 * `type` in a `specification` block (D67): `specification { <type> <name> }`
 * parses without errors into exactly that one declaration, named `name`.
 * So `element model` is accepted and `element view` is not (spikes 02, 06),
 * and a name holding a comment, a space or a brace is not.  A kind name is
 * also none of LikeC4's reserved words (`this`, `it`, `self`, `super`,
 * `likec4lib`, `global`), which its validator rejects for the three kind
 * types (`checkElementKind`, `checkDeploymentNodeKind`,
 * `checkRelationshipKind`); its tag check has no such rule.
 */
export function isSpecificationName(type: SpecificationDeclarationType, name: string): boolean {
  if (typeof name !== 'string' || name === '') return false;
  if (type === 'color') return parseSpecificationNode<CustomColorName>(name, 'CustomColor')?.name === name;
  if (type !== 'tag' && RESERVED_WORDS.has(name)) return false;
  const result = getServices().likec4.parser.LangiumParser.parse(`specification {\n  ${type} ${name}\n}\n`);
  if (result.parserErrors.length > 0 || result.lexerErrors.length > 0) return false;
  const blocks = (result.value as unknown as { specifications?: Array<Record<string, unknown>> }).specifications ?? [];
  if (blocks.length !== 1) return false;
  const declared = Object.values(SPECIFICATION_DECLARATIONS).flatMap((property) => (blocks[0]![property] as unknown[] | undefined) ?? []);
  const own = (blocks[0]![SPECIFICATION_DECLARATIONS[type]] as Array<{ kind?: { name?: string }; tag?: { name?: string } }> | undefined) ?? [];
  if (declared.length !== 1 || own.length !== 1) return false;
  return (type === 'tag' ? own[0]!.tag?.name : own[0]!.kind?.name) === name;
}

interface CustomColorName extends AstNode {
  name?: string;
}

interface HexColor extends AstNode {
  $type: 'HexColor';
  hex: number | string;
}

interface RGBAColor extends AstNode {
  $type: 'RGBAColor';
  red: number;
  green: number;
  blue: number;
  alpha?: number | string;
}

export type ParsedColorLiteral = HexColor | RGBAColor;

interface PaletteDeclaration extends AstNode {
  color?: ParsedColorLiteral;
  themeColor?: string;
  customColor?: { $refText?: string };
}

function parseSpecificationNode<T extends AstNode>(source: string, rule: string): T | undefined {
  if (containsComment(source)) return undefined;
  const parsed = getServices().likec4.parser.LangiumParser.parse<T>(source, { rule });
  if (parsed.lexerErrors.length > 0 || parsed.parserErrors.length > 0 || parsed.value?.$cstNode?.text !== source) return undefined;
  return parsed.value;
}

/** Parse the entire value in a color declaration, including its literal branch and converted values. */
export function parseColorLiteral(value: string): ParsedColorLiteral | undefined {
  const node = parseSpecificationNode<PaletteDeclaration>(`color probeColor ${value}`, 'SpecificationColor');
  return node?.color?.$cstNode?.text === value ? node.color : undefined;
}

/** Parse the entire tag color, including the selected reference or literal grammar branch. */
export function parseTagColor(value: string): PaletteDeclaration | undefined {
  const node = parseSpecificationNode<PaletteDeclaration>(`tag probeTag { color ${value} }`, 'SpecificationTag');
  if (!node) return undefined;
  const written = node.color?.$cstNode
    ?? GrammarUtils.findNodeForProperty(node.$cstNode, 'themeColor')
    ?? GrammarUtils.findNodeForProperty(node.$cstNode, 'customColor');
  return written?.text === value ? node : undefined;
}

/** LikeC4's computed palette uses an object whose inherited keys cannot hold colors. */
export function isInheritedColorName(name: string): boolean {
  return Object.hasOwn(Object.prototype, name);
}

/**
 * The ranges of the comments of `text` (`// …` and `/* … *\/`), as LikeC4's
 * lexer reads them: a `*\/` or `//` inside a string is not a comment, and
 * a block comment spans its lines whatever they start with.
 */
export function commentRanges(text: string): Array<{ offset: number; end: number }> {
  const { hidden } = getServices().likec4.parser.Lexer.tokenize(text);
  return (hidden ?? [])
    .filter((token) => token.image.startsWith('//') || token.image.startsWith('/*'))
    .map((token) => ({ offset: token.startOffset, end: token.startOffset + token.image.length }));
}

/**
 * The ranges of the tokens of `text` that span several lines and are not
 * comments: the multi-line strings LikeC4's lexer reads, whose line breaks
 * and indentation are part of their value.
 */
export function multiLineTokenRanges(text: string): Array<{ offset: number; end: number }> {
  const { tokens } = getServices().likec4.parser.Lexer.tokenize(text);
  return tokens
    .filter((token) => token.image.includes('\n'))
    .map((token) => ({ offset: token.startOffset, end: token.startOffset + token.image.length }));
}

/** View kinds an `include` rule can be written for. */
export type IncludeViewType = 'element' | 'dynamic' | 'deployment';

const VIEW_KEYWORD: Record<IncludeViewType, string> = {
  element: 'view',
  dynamic: 'dynamic view',
  deployment: 'deployment view',
};

/** AST type of the `include` / `exclude` rule in the body of each view kind. */
const PREDICATE_RULE_TYPE: Record<IncludeViewType, string> = {
  element: 'ViewRulePredicate',
  dynamic: 'DynamicViewIncludePredicate',
  deployment: 'DeploymentViewRulePredicate',
};

/** Kinds of a predicate rule of a view body. */
export type ViewRuleKeyword = 'include' | 'exclude';

/**
 * An `include` / `exclude` rule as the LikeC4 parser builds it, before
 * linking: its expressions are a `prev`-linked `Expressions` list (`exprs`,
 * or `expr` in a deployment view), and every cross-reference carries only
 * its `$refText`.
 */
export interface ParsedViewRule {
  readonly $type: string;
  readonly isInclude?: boolean;
  /** The expressions of an element or dynamic view rule */
  readonly exprs?: ParsedAstNode;
  /** The expressions of a deployment view rule */
  readonly expr?: ParsedAstNode;
  readonly [k: string]: unknown;
}

/** A node of a parsed (unlinked) LikeC4 AST. */
export interface ParsedAstNode {
  readonly $type: string;
  readonly $cstNode?: { readonly text: string };
  readonly [k: string]: unknown;
}

/**
 * The single `kind` rule (`include` or `exclude`) that `expression` — the
 * text written after the keyword — forms in the body of a view of `type`:
 * the text parses without errors and adds no further rule, property, step,
 * view or top-level block.  Comma-separated predicates (`a, b`) form one
 * rule.  Undefined otherwise, and for a kind the view type does not have
 * (`exclude` in a dynamic view).  This guards against an expression such as
 * `* exclude x` or `*\n autoLayout LeftRight`, which is valid LikeC4 but
 * would write more than the one rule asked for.  A comment after the
 * predicates (`* // every element`) is accepted: the rule is written on a
 * line of its own, so the comment ends with it.  Every token of the text
 * must belong to the one rule: text that closes the probe view and opens a
 * block-level `style` or a `global` block is rejected even where the wrapper
 * still parses.
 */
export function parseViewRule(
  kind: ViewRuleKeyword,
  expression: string,
  type: IncludeViewType,
): ParsedViewRule | undefined {
  const prefix = `views {\n${VIEW_KEYWORD[type]} probe {\n${kind} `;
  const source = `${prefix}${expression}\n}\n}\n`;
  const result = getServices().likec4.parser.LangiumParser.parse(source);
  if (result.parserErrors.length > 0 || result.lexerErrors.length > 0) return undefined;

  const document = result.value as unknown as Record<string, unknown>;
  if (!onlyBlock(document, 'views') || !emptyBlockStyles(document)) return undefined;
  const blocks = document.views as ReadonlyArray<{ views?: ReadonlyArray<unknown> }>;
  if (blocks[0]!.views?.length !== 1) return undefined;

  const view = blocks[0]!.views[0] as {
    body?: { rules?: ReadonlyArray<ParsedViewRule>; props?: unknown[]; steps?: unknown[] };
  };
  const body = view.body;
  if (!body || (body.props?.length ?? 0) > 0 || (body.steps?.length ?? 0) > 0) return undefined;
  const rules = body.rules ?? [];
  if (rules.length !== 1) return undefined;
  const [rule] = rules;
  if (rule!.$type !== PREDICATE_RULE_TYPE[type]) return undefined;
  if (!tokensWithin(document, prefix.length, prefix.length + expression.length, rule as unknown as { $cstNode?: CstNodeView })) {
    return undefined;
  }
  // A dynamic view has no `exclude` rule; its include rule has no `isInclude`.
  const include = type === 'dynamic' || rule!.isInclude !== false;
  return include === (kind === 'include') ? rule : undefined;
}

/** Whether the one `views` block of a probe `document` declares no block-level `style`. */
function emptyBlockStyles(document: Record<string, unknown>): boolean {
  const blocks = document.views as ReadonlyArray<{ styles?: ReadonlyArray<unknown> }> | undefined;
  return (blocks ?? []).every((block) => (block.styles?.length ?? 0) === 0);
}

/**
 * Whether every token of the probe `document` that lies in `[start, end)` —
 * the text supplied by the caller — lies within `node`, comments aside:
 * supplied text that the parser attaches elsewhere (a block-level style, a
 * global block, another view) escaped the place it is written to.
 */
function tokensWithin(document: Record<string, unknown>, start: number, end: number, node: { $cstNode?: CstNodeView }): boolean {
  const root = (document as { $cstNode?: CstNodeView }).$cstNode;
  const own = node.$cstNode;
  if (!root || !own) return false;
  return cstLeaves(root)
    .filter((leaf) => !leaf.hidden && leaf.offset >= start && leaf.end <= end)
    .every((leaf) => leaf.offset >= own.offset && leaf.end <= own.end);
}

/**
 * A place a rule is probed in: the top level of a view of a type, the
 * shared styles of a `views` block, or a style group.
 */
type RuleProbePlace = { container: 'view'; type: IncludeViewType } | { container: 'viewsBlock' } | { container: 'styleGroup' };

/** The probe source around a rule written at `place`, and how to reach the rule list of the place in the parsed document. */
function ruleProbe(place: RuleProbePlace): { prefix: string; suffix: string; rules: (document: Record<string, unknown>) => unknown[] | undefined } {
  type Node = Record<string, unknown>;
  const list = (value: unknown): unknown[] | undefined => (Array.isArray(value) ? value : undefined);
  const onlyView = (document: Node): Node | undefined => {
    if (!onlyBlock(document, 'views') || !emptyBlockStyles(document)) return undefined;
    const views = list((list(document.views)![0] as Node).views);
    return views?.length === 1 ? (views[0] as Node) : undefined;
  };
  const onlyGlobal = (document: Node, property: string): unknown[] | undefined => {
    if (!onlyBlock(document, 'globals')) return undefined;
    const block = list(document.globals)![0] as Node;
    const definitions = [...(list(block.predicates) ?? []), ...(list(block.styles) ?? [])] as Node[];
    return definitions.length === 1 ? list(definitions[0]![property]) : undefined;
  };
  switch (place.container) {
    case 'view':
      return {
        prefix: `views {\n${VIEW_KEYWORD[place.type]} probe {\n`,
        suffix: '\n}\n}\n',
        rules: (document) => {
          const body = onlyView(document)?.body as Node | undefined;
          if (!body || (list(body.props)?.length ?? 0) > 0 || (list(body.steps)?.length ?? 0) > 0) return undefined;
          return list(body.rules) ?? [];
        },
      };
    case 'viewsBlock':
      return {
        prefix: 'views {\n',
        suffix: '\n}\n',
        rules: (document) => {
          if (!onlyBlock(document, 'views')) return undefined;
          const block = list(document.views)![0] as Node;
          return (list(block.views)?.length ?? 0) > 0 ? undefined : (list(block.styles) ?? []);
        },
      };
    case 'styleGroup':
      return { prefix: 'global {\nstyleGroup probe {\n', suffix: '\n}\n}\n', rules: (document) => onlyGlobal(document, 'styles') };
  }
}

/** Where the targets of a `style` or `rank` rule are written: a view of a type (`rank`: element views only), a `views` block, or a global style or style group. */
export type RuleTargetsPlace = IncludeViewType | 'viewsBlock' | 'global';

/**
 * The target expressions that `text` forms as the targets of a `kind` rule
 * written at `place`: exactly one `FqnExpressions` list — comma-separated
 * element expressions (`*`, a reference with or without `.*`, `.**`, `._`,
 * `element.kind`, `element.tag`) — with no trailing comma, every token of
 * the text inside it.  A `where`, a `with`, a relation, another rule or any
 * text outside the list makes it undefined.  The values are returned in
 * source order.
 */
export function parseRuleTargets(text: string, place: RuleTargetsPlace, kind: 'style' | 'rank' = 'style'): ParsedAstNode[] | undefined {
  if (kind === 'rank' && place !== 'element') return undefined;
  const probePlace: RuleProbePlace =
    place === 'viewsBlock' ? { container: 'viewsBlock' } : place === 'global' ? { container: 'styleGroup' } : { container: 'view', type: place };
  const head = kind === 'rank' ? 'rank {\n' : 'style ';
  const tail = kind === 'rank' ? '\n}' : ' {\n}';
  const probe = ruleProbe(probePlace);
  const source = `${probe.prefix}${head}${text}${tail}${probe.suffix}`;
  const document = parseClean(source);
  if (!document) return undefined;
  const rules = probe.rules(document);
  if (rules?.length !== 1) return undefined;
  const targets = (rules[0] as Record<string, unknown>).targets as (ParsedAstNode & { $cstNode?: CstNodeView; value?: ParsedAstNode; prev?: unknown }) | undefined;
  // A trailing comma leaves the outermost link of the list without a value.
  if (!targets?.value) return undefined;
  const start = probe.prefix.length + head.length;
  if (!tokensWithin(document, start, start + text.length, targets)) return undefined;
  const values: ParsedAstNode[] = [];
  for (let link: typeof targets | undefined = targets; link; link = link.prev as typeof targets | undefined) {
    if (link.value) values.push(link.value);
  }
  return values.reverse();
}

/**
 * Whether `expression` — the text written after the `include` keyword — forms
 * exactly one `include` rule in the body of a view of `type` (see
 * {@link parseViewRule}).
 */
export function isSingleIncludeRule(expression: string, type: IncludeViewType): boolean {
  return parseViewRule('include', expression, type) !== undefined;
}

// ---------------------------------------------------------------------------
// Checks of write parameters (identifiers, references, style values, layout)
// ---------------------------------------------------------------------------

/**
 * Names LikeC4 rejects for an element, an element kind or a view although the
 * `Id` rule accepts them: `Reserved word: <name>` (language-server 1.60.0,
 * `src/validation/index.ts` `RESERVED_WORDS`, used by `checkElement`,
 * `checkElementKind` and `viewChecks`).  The list is not exported by the
 * package, so it is repeated here.
 */
const RESERVED_WORDS: ReadonlySet<string> = new Set(['this', 'it', 'self', 'super', 'likec4lib', 'global']);

/**
 * Whether `name` can be written as the name of an element or a view: one
 * `Id` token (see {@link isLikeC4Id}) that is not a reserved word.
 */
export function isDeclarableName(name: string): boolean {
  return isLikeC4Id(name) && !RESERVED_WORDS.has(name);
}

/**
 * Whether `reference` has the form of an element reference (`FqnRef`,
 * `ElementRef`): one or more `Id` tokens joined by dots without whitespace,
 * e.g. `app`, `app.api`, `this`.
 */
export function isReferenceForm(reference: string): boolean {
  return reference.split('.').every((segment) => isLikeC4Id(segment));
}

/**
 * Keywords of a datatype rule of the installed grammar, in grammar order —
 * e.g. `ElementShape` gives `rectangle`, `component`, `person`, ...  Rules it
 * calls are followed (`BorderStyleValue` includes `LineOptions`).
 */
export function grammarKeywords(ruleName: string): readonly string[] {
  const cached = keywordCache.get(ruleName);
  if (cached) return cached;
  const grammar = getServices().likec4.Grammar as unknown as { rules: ReadonlyArray<GrammarNode> };
  const rule = grammar.rules.find((r) => r.$type === 'ParserRule' && r.name === ruleName);
  if (!rule?.definition) throw new Error(`LikeC4 grammar has no parser rule ${ruleName}`);
  const keywords: string[] = [];
  const visited = new Set<GrammarNode>([rule]);
  const walk = (node: GrammarNode | undefined): void => {
    if (!node) return;
    if (node.$type === 'Keyword' && node.value !== undefined) {
      if (!keywords.includes(node.value)) keywords.push(node.value);
      return;
    }
    if (node.$type === 'RuleCall') {
      const target = node.rule?.ref;
      if (!target || visited.has(target) || target.$type !== 'ParserRule') return;
      visited.add(target);
      walk(target.definition);
      return;
    }
    walk(node.terminal);
    for (const child of node.elements ?? []) walk(child);
  };
  walk(rule.definition);
  keywordCache.set(ruleName, keywords);
  return keywords;
}
const keywordCache = new Map<string, readonly string[]>();

/** Parse `source` with the LikeC4 parser; undefined when it has errors. */
function parseClean(source: string): Record<string, unknown> | undefined {
  const result = getServices().likec4.parser.LangiumParser.parse(source);
  if (result.parserErrors.length > 0 || result.lexerErrors.length > 0) return undefined;
  return result.value as unknown as Record<string, unknown>;
}

/** Check that an authored import is exactly one declaration with the intended project spelling. */
export function isSingleImport(source: string, project: string, name: string): boolean {
  const document = parseClean(source);
  if (!document || !onlyBlock(document, 'imports')) return false;
  const [declaration] = document.imports as Array<{ project?: string; imports?: { prev?: unknown; imported?: { $refText?: string } } }>;
  return declaration?.project === project && declaration.imports?.prev === undefined && declaration.imports?.imported?.$refText === name;
}

/** Whether the input is exactly one of the grammar's `IconId` tokens. */
export function isLibraryIconName(name: string): boolean {
  const document = parseClean(`likec4lib { icons { ${name} } }`);
  if (!document || !onlyBlock(document, 'likec4lib')) return false;
  const [block] = document.likec4lib as Array<{ icons: Array<{ name: string }> }>;
  return block?.icons.length === 1 && block.icons[0]?.name === name;
}

/** True when `document` holds nothing but one non-empty array under `key`. */
function onlyBlock(document: Record<string, unknown>, key: string): boolean {
  for (const [k, value] of Object.entries(document)) {
    if (k.startsWith('$') || k === key) continue;
    if (Array.isArray(value) && value.length > 0) return false;
  }
  const blocks = document[key];
  return Array.isArray(blocks) && blocks.length === 1;
}

/** Arguments of an `autoLayout` rule, as parsed from a probe view. */
export interface AutoLayoutValue {
  direction: string;
  rankSep?: number;
  nodeSep?: number;
}

/**
 * The value of an `autoLayout` rule written as `value` (the text after the
 * keyword, e.g. `LeftRight` or `LeftRight 120 40`), or undefined when it is
 * not exactly one `autoLayout` rule of the grammar (`ViewRuleAutoLayout:
 * 'autoLayout' direction=ViewLayoutDirection (rankSep=Number
 * nodeSep=Number?)?`) — e.g. an unknown direction or anything after it.
 * A trailing comment is accepted: the directive is written on a line of its
 * own, so the comment ends with it.
 */
export function parseAutoLayout(value: string): AutoLayoutValue | undefined {
  const prefix = 'views {\nview probe {\nautoLayout ';
  const document = parseClean(`${prefix}${value}\n}\n}\n`);
  if (!document || !onlyBlock(document, 'views') || !emptyBlockStyles(document)) return undefined;
  const views = (document.views as ReadonlyArray<{ views?: ReadonlyArray<unknown> }>)[0]!.views ?? [];
  if (views.length !== 1) return undefined;
  const body = (views[0] as { body?: { rules?: unknown[]; props?: unknown[] } }).body;
  if (!body || (body.props?.length ?? 0) > 0 || body.rules?.length !== 1) return undefined;
  const rule = body.rules[0] as { $type: string; direction?: string; rankSep?: number; nodeSep?: number; $cstNode?: CstNodeView };
  if (rule.$type !== 'ViewRuleAutoLayout' || rule.direction === undefined) return undefined;
  if (!tokensWithin(document, prefix.length, prefix.length + value.length, rule)) return undefined;
  return {
    direction: rule.direction,
    ...(rule.rankSep !== undefined && { rankSep: rule.rankSep }),
    ...(rule.nodeSep !== undefined && { nodeSep: rule.nodeSep }),
  };
}

/** A style property as the grammar parses it (`StyleProperty`, `RelationshipStyleProperty`). */
export interface ParsedStyleProperty {
  /** AST type, e.g. `ColorProperty`, `ShapeProperty` */
  $type: string;
  /** Property keyword, e.g. `color`, `head` */
  key: string;
  /** Keyword / literal value (`ShapeProperty`, `OpacityProperty`, `IconProperty` URI or `none`, ...) */
  value?: unknown;
  /** Theme color of a `ColorRef` */
  themeColor?: string;
  /** Custom color reference of a `ColorRef` */
  customColor?: { $refText?: string };
  /** Library icon reference of an `IconProperty` */
  libicon?: { $refText?: string };
}

/**
 * Parse `key value` as the single property of a `style { ... }` block of an
 * element or a relationship.  Returns the property node, or undefined when the
 * text is not exactly one property with this key — e.g. a value the grammar
 * does not accept for the key, or a value followed by another property — or
 * when `value` is more than the value's tokens: a comment (`red // x`) or a
 * separator (`red;`).  Whitespace around the value is allowed.
 */
export function parseStyleProperty(
  target: 'element' | 'relationship',
  key: string,
  value: string,
): ParsedStyleProperty | undefined {
  const body = `{\nstyle {\n${key} ${value}\n}\n}`;
  const source = target === 'element' ? `model {\nprobe = probe ${body}\n}\n` : `model {\na -> b ${body}\n}\n`;
  const document = parseClean(source);
  if (!document || !onlyBlock(document, 'models')) return undefined;
  const items = (document.models as ReadonlyArray<{ elements?: ReadonlyArray<unknown> }>)[0]!.elements ?? [];
  if (items.length !== 1) return undefined;
  const owner = items[0] as {
    $type: string;
    body?: { props?: unknown[]; elements?: unknown[]; tags?: unknown };
  };
  if (owner.$type !== (target === 'element' ? 'Element' : 'Relation')) return undefined;
  const ownerBody = owner.body;
  if (!ownerBody || ownerBody.props?.length !== 1 || (ownerBody.elements?.length ?? 0) > 0 || ownerBody.tags) {
    return undefined;
  }
  const style = ownerBody.props[0] as { $type: string; props?: unknown[] };
  const styleType = target === 'element' ? 'ElementStyleProperty' : 'RelationStyleProperty';
  if (style.$type !== styleType || style.props?.length !== 1) return undefined;
  const property = style.props[0] as ParsedStyleProperty & { $cstNode?: CstNodeView };
  if (property.key !== key || !property.$cstNode) return undefined;
  // The value must be exactly the value's tokens: no comment (`red // x` would
  // comment out whatever follows the value on its line once written into an
  // existing style block) and no separator such as a trailing `;`.
  const valueStart = source.indexOf(`\n${key} ${value}\n`) + key.length + 2;
  const leaves = cstLeaves(property.$cstNode).filter((leaf) => leaf.offset >= valueStart);
  if (leaves.length === 0 || leaves.some((leaf) => leaf.hidden || leaf.text === ';')) return undefined;
  const span = source.slice(leaves[0]!.offset, leaves[leaves.length - 1]!.end);
  return span === value.trim() && !containsComment(value) ? property : undefined;
}

/** Minimal structural view of a Langium CST node. */
interface CstNodeView {
  readonly offset: number;
  readonly end: number;
  readonly text: string;
  readonly hidden?: boolean;
  readonly content?: ReadonlyArray<CstNodeView>;
}

/** The leaf nodes of `node` in source order, hidden ones (comments) included. */
function cstLeaves(node: CstNodeView): CstNodeView[] {
  if (!node.content) return [node];
  return node.content.flatMap((child) => cstLeaves(child));
}

/**
 * Whether the LikeC4 lexer reads a comment (`// ...` or `/* ... *\/`) in
 * `text`.  A `//` inside a token — a URI such as `https://host/path` or a
 * string — is not a comment.
 */
export function containsComment(text: string): boolean {
  const { hidden } = getServices().likec4.parser.Lexer.tokenize(text);
  return (hidden ?? []).length > 0;
}

/**
 * Whether an `include` expression of a deployment view uses `with { ... }`
 * (`FqnExprWith` / `RelationExprWith`).  LikeC4 documents that `with` does not
 * work in deployment views; it ignores such customizations there.
 */
export function deploymentIncludeUsesWith(expression: string): boolean {
  const document = parseClean(`views {\ndeployment view probe {\ninclude ${expression}\n}\n}\n`);
  if (!document) return false;
  let found = false;
  const walk = (node: unknown): void => {
    if (found || typeof node !== 'object' || node === null) return;
    const record = node as Record<string, unknown>;
    // Only AST nodes are walked: a reference object would trigger linking.
    if (typeof record.$type !== 'string') return;
    if (record.$type === 'FqnExprWith' || record.$type === 'RelationExprWith') {
      found = true;
      return;
    }
    for (const [key, value] of Object.entries(record)) {
      if (key.startsWith('$')) continue;
      if (Array.isArray(value)) value.forEach(walk);
      else walk(value);
    }
  };
  walk(document);
  return found;
}

let libraryIcons: ReadonlySet<string> | null = null;

/**
 * Names of the icons of LikeC4's built-in library (`tech:postgresql`,
 * `aws:lambda`, ...), read from the `likec4lib { icons { ... } }` document the
 * installed language server links library icon references against.
 */
export function libraryIconNames(): ReadonlySet<string> {
  if (libraryIcons) return libraryIcons;
  const document = getServices().likec4.parser.LangiumParser.parse(LibIcons).value as unknown as {
    likec4lib?: ReadonlyArray<{ icons?: ReadonlyArray<{ name?: string }> }>;
  };
  const names = new Set<string>();
  for (const lib of document.likec4lib ?? []) {
    for (const icon of lib.icons ?? []) if (icon.name) names.add(icon.name);
  }
  if (names.size === 0) throw new Error('LikeC4 built-in icon library is empty');
  libraryIcons = names;
  return names;
}
