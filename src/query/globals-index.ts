/**
 * Workspace-wide index of the `global { … }` blocks of every document, in
 * LikeC4's document order: each predicate group, dynamic predicate group,
 * global style and style group with its rules, by namespace and name; the
 * global resolution predicate GR ({@link acceptedGlobalTypes},
 * {@link GlobalsIndex.resolve}) and the non-empty definition predicate NE
 * ({@link isNonEmptyGlobal}), each defined here only.
 *
 * Names are case-sensitive and project-wide.  Predicate groups and dynamic
 * predicate groups share one namespace, global styles and style groups
 * another (LikeC4 1.60.0 reports `Duplicate …` within a namespace only).
 * The index reads the unlinked AST of the standalone parser and does not
 * resolve the references written inside definitions.
 */
import type { ViewType } from './types.js';
import { listValues, offsetOf, readRule, type ViewAstNode, type ViewRuleEntry } from './view-index.js';
import { mergeOrder, toWorkspaceDocument, type IndexedDocument, type WorkspaceDocument, type WorkspaceDocumentAst } from './workspace-index.js';

/** The type of a global definition. */
export type GlobalType = 'predicateGroup' | 'dynamicPredicateGroup' | 'style' | 'styleGroup';

/** The namespace of a global name: predicate groups of both kinds, or global styles and style groups. */
export type GlobalNamespace = 'predicate' | 'style';

/** The namespace of each definition type. */
export const GLOBAL_NAMESPACE: Readonly<Record<GlobalType, GlobalNamespace>> = {
  predicateGroup: 'predicate',
  dynamicPredicateGroup: 'predicate',
  style: 'style',
  styleGroup: 'style',
};

/** Definition type of each AST type inside `global { }`. */
export const GLOBAL_AST_TYPES: Readonly<Record<string, GlobalType>> = {
  GlobalPredicateGroup: 'predicateGroup',
  GlobalDynamicPredicateGroup: 'dynamicPredicateGroup',
  GlobalStyle: 'style',
  GlobalStyleGroup: 'styleGroup',
};

/** One `global { … }` block. */
export interface GlobalsBlockEntry {
  /** The `Globals` node */
  node: ViewAstNode;
  /** File of the document; undefined when the document was indexed without a name */
  file?: string;
  /** Position of the document in LikeC4's document order */
  document: number;
  /** 0-based position among the `global` blocks of its document */
  ordinal: number;
  /** The definitions of the block, in source order */
  definitions: GlobalDefinition[];
}

/** One global definition. */
export interface GlobalDefinition {
  type: GlobalType;
  /** The name as written (`Id` token); empty when the parser recovered none */
  name: string;
  /** The `GlobalPredicateGroup` / `GlobalDynamicPredicateGroup` / `GlobalStyle` / `GlobalStyleGroup` node */
  node: ViewAstNode;
  /** The index entry of the enclosing `global` block */
  block: GlobalsBlockEntry;
  /** File of the document; undefined when the document was indexed without a name */
  file?: string;
  /** Position of the document in LikeC4's document order */
  document: number;
  /** How many definitions of the workspace carry this name in this namespace (more than one is a LikeC4 `Duplicate …` error) */
  declarationCount: number;
  /**
   * Predicate groups: their `include` / `exclude` rules; dynamic predicate
   * groups: their `include` rules; style groups: their `style` rules — in
   * source order, paths `[i]`.  Empty for a global style.
   */
  rules: ViewRuleEntry[];
  /** A global style: its target expressions in source order (a trailing comma adds none); empty for the other types */
  targets: ViewAstNode[];
}

/** The kind of a reference to a global definition written in a view or a `views` block. */
export type GlobalReferenceKind = 'globalPredicate' | 'globalStyle';

/** Where a reference to a global definition is written: a view body of a type (at any depth of its groups), or a `views` block's shared styles. */
export type GlobalReferencePlace = ViewType | 'viewsBlock';

/**
 * GR (P7, D185): the definition types a reference of `kind` written at
 * `place` names.  A `global predicate` names a predicate group in an
 * element view (top level or a group), a dynamic predicate group in a
 * dynamic view; a `global style` names a global style or a style group in
 * an element or dynamic view and in a `views` block's shared styles.  A
 * place the grammar gives no such reference accepts none.
 */
export function acceptedGlobalTypes(kind: GlobalReferenceKind, place: GlobalReferencePlace): readonly GlobalType[] {
  if (kind === 'globalPredicate') {
    if (place === 'element') return ['predicateGroup'];
    if (place === 'dynamic') return ['dynamicPredicateGroup'];
    return [];
  }
  return place === 'deployment' ? [] : ['style', 'styleGroup'];
}

/**
 * NE (P8, INV-10): whether a definition of `type` with `rules` rules and
 * `targets` targets is non-empty — a predicate group or dynamic predicate
 * group has a predicate, a style group a `style` rule, a global style a
 * target.  LikeC4 drops an empty definition silently and ignores the
 * references to it.
 */
export function isNonEmptyGlobal(type: GlobalType, counts: { rules: number; targets: number }): boolean {
  return type === 'style' ? counts.targets > 0 : counts.rules > 0;
}

/** Index of the global definitions of a workspace. */
export class GlobalsIndex {
  /** Documents in LikeC4's document order */
  readonly documents: readonly IndexedDocument[];

  private readonly blockList: GlobalsBlockEntry[] = [];
  private readonly list: GlobalDefinition[] = [];
  private readonly byName = new Map<string, GlobalDefinition[]>();

  /**
   * @param documents - Every document of the project, as for `WorkspaceIndex`:
   *                    root ASTs, or documents carrying file names (then
   *                    walked in LikeC4's document order).
   */
  constructor(documents: ReadonlyArray<WorkspaceDocumentAst | WorkspaceDocument>) {
    this.documents = mergeOrder(documents.map(toWorkspaceDocument));
    this.documents.forEach(({ file, ast }, document) => {
      (((ast as { globals?: ViewAstNode[] }).globals ?? []) as ViewAstNode[]).forEach((node, ordinal) => {
        const block: GlobalsBlockEntry = { node, ...(file !== undefined && { file }), document, ordinal, definitions: [] };
        const members = [...((node.predicates ?? []) as ViewAstNode[]), ...((node.styles ?? []) as ViewAstNode[])].sort(
          (a, b) => offsetOf(a) - offsetOf(b),
        );
        for (const member of members) {
          const type = GLOBAL_AST_TYPES[member.$type ?? ''];
          if (!type) continue;
          const definition = readDefinition(member, type, block);
          block.definitions.push(definition);
          this.list.push(definition);
          push(this.byName, key(GLOBAL_NAMESPACE[type], definition.name), definition);
        }
        this.blockList.push(block);
      });
    });
    for (const definition of this.list) {
      definition.declarationCount = this.byName.get(key(GLOBAL_NAMESPACE[definition.type], definition.name))!.length;
    }
  }

  /** Every `global` block, in LikeC4's document order, then source order. */
  blocks(): readonly GlobalsBlockEntry[] {
    return this.blockList;
  }

  /** Every definition, in LikeC4's document order, then source order. */
  definitions(): readonly GlobalDefinition[] {
    return this.list;
  }

  /** The definitions of `name` in `namespace` (more than one is a LikeC4 error), in document order. */
  definitionsOf(namespace: GlobalNamespace, name: string): readonly GlobalDefinition[] {
    return this.byName.get(key(namespace, name)) ?? [];
  }

  /**
   * GR: the definition a reference of `kind` to `name` written at `place`
   * resolves to — the first definition (document order) of `name` whose
   * type the reference accepts ({@link acceptedGlobalTypes}); undefined when
   * there is none.
   */
  resolve(kind: GlobalReferenceKind, place: GlobalReferencePlace, name: string): GlobalDefinition | undefined {
    const types = acceptedGlobalTypes(kind, place);
    if (types.length === 0) return undefined;
    return this.definitionsOf(GLOBAL_NAMESPACE[types[0]!], name).find((d) => types.includes(d.type));
  }
}

/** NE of an indexed definition: {@link isNonEmptyGlobal} of its rules and targets. */
export function isNonEmptyDefinition(definition: GlobalDefinition): boolean {
  return isNonEmptyGlobal(definition.type, { rules: definition.rules.length, targets: definition.targets.length });
}

/** Read one definition of `block`. */
function readDefinition(node: ViewAstNode, type: GlobalType, block: GlobalsBlockEntry): GlobalDefinition {
  const id = type === 'style' || type === 'styleGroup' ? (node.id as ViewAstNode | undefined)?.name : node.name;
  const ruleNodes = (type === 'styleGroup' ? node.styles : type === 'style' ? [] : node.predicates) as ViewAstNode[] | undefined;
  const rules = [...(ruleNodes ?? [])].sort((a, b) => offsetOf(a) - offsetOf(b)).map((rule, i) => readRule(rule, [i], undefined));
  const targets = type === 'style' && node.targets ? listValues(node.targets as ViewAstNode, 'value') : [];
  return {
    type,
    name: typeof id === 'string' ? id : '',
    node,
    block,
    ...(block.file !== undefined && { file: block.file }),
    document: block.document,
    declarationCount: 1,
    rules,
    targets,
  };
}

function key(namespace: GlobalNamespace, name: string): string {
  return `${namespace}\u0000${name}`;
}

function push<K, V>(map: Map<K, V[]>, k: K, value: V): void {
  const list = map.get(k);
  if (list) list.push(value);
  else map.set(k, [value]);
}
