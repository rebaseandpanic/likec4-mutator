/**
 * Workspace-wide element index and relationship-endpoint resolution.
 *
 * The standalone parser does not run Langium's linking phase, so a relation
 * endpoint is only available as the reference text written in the source
 * (`api`, `this`, `app.db`, ...).  This module reproduces LikeC4's own scoping
 * rules (language-server `LikeC4ScopeComputation` / `LikeC4ScopeProvider` /
 * `FqnIndex`) to turn that text into the absolute FQN LikeC4 would link it to:
 *
 *  - A parentless reference `x` is looked up from the innermost container
 *    outwards (element body → enclosing bodies → `model` block → document),
 *    first match wins.  A container's local scope holds its direct child
 *    elements plus descendants whose name is unique within that subtree and
 *    not shadowed by a direct child.  An element body also binds `this` and
 *    `it` to the element.
 *  - Inside `extend X { ... }` the scope additionally holds X itself (by its
 *    name), `this` / `it` bound to X, and the unique descendants of X across
 *    the whole workspace.
 *  - After the containers, root elements of every document whose name is
 *    unique across the workspace are visible.
 *  - A qualified reference `a.b.c` resolves `a` as above; every next segment
 *    is looked up among the unique descendants of the previous one across the
 *    whole workspace (direct children first, then deeper unique names).
 *  - A sourceless relation (`-> x`) takes the owner of the enclosing body as
 *    its source: the element itself, or the extended element for `extend`.
 *
 * A reference that cannot be resolved (unknown or ambiguous name) keeps its
 * reference text, joined with dots, so callers still see what was written.
 */
import { compareNaturalHierarchically } from '@likec4/core/utils';
import { GrammarUtils } from 'langium';
import { forEachElementDeclaration, readStrictFqnRef, resolveFqnRef, splitImportedFqn } from './fqn.js';
import { removeIndent } from './likec4-text.js';
import { relationKind } from './relation-node.js';
import { relationFingerprint, type ExtendRelationNode, type RelationIdentity } from './relation-extends.js';
import { readSpecificationSource, type KindSpec, type SpecificationSource } from './kind-specs.js';
import type { AuthoredExtendAddress, SourceRange, SpecificationInfo } from './types.js';
import type { ElementStyle, RelationshipStyle } from '../mutator/codegen.js';
import { isInheritedColorName } from '../parser/grammar.js';
import type { ImportDeclaration, ImportItem } from './import-index.js';

/** Minimal structural view of an AST node used by this module. */
interface AstNodeLike {
  $type?: string;
  name?: string;
  elements?: unknown[];
  body?: AstNodeLike;
  element?: unknown;
  source?: unknown;
  target?: unknown;
  [k: string]: unknown;
}

/** True for an `extend X { ... }` node of a model block. */
function isExtendElement(node: AstNodeLike): node is AstNodeLike & ExtendElementNode {
  return node.$type === 'ExtendElement';
}

/** Shape of a `FqnRef` / `StrictFqnElementRef` node (linked list via `parent`). */
interface RefLike {
  parent?: RefLike;
  value?: { $refText?: string };
  el?: { $refText?: string };
}

/** Root AST of one parsed document, as far as this module reads it. */
export interface WorkspaceDocumentAst {
  models?: Array<{ elements?: unknown[] }>;
  specifications?: unknown[];
  views?: unknown[];
  /** `deployment { ... }` blocks */
  deployments?: Array<{ elements?: unknown[] }>;
}

/** A document of the workspace together with the name of its file. */
export interface WorkspaceDocument {
  /**
   * File name, e.g. `model.c4` or `sub/ext.c4` — a path relative to the
   * project root (`/` or `\` separated).  It decides the order in which
   * `extend` blocks are merged and is reported as provenance.
   */
  file: string;
  /** Root AST of the document */
  ast: WorkspaceDocumentAst;
}

/** Source range of an AST node, as Langium's CST node exposes it. */
interface CstRange {
  offset: number;
  end: number;
  text?: string;
  range?: { start?: { line?: number; character?: number } };
}

/**
 * Structural view of an `extend X { ... }` AST node
 * (`ExtendElement: 'extend' element=StrictFqnElementRef body=ExtendElementBody`),
 * as far as the library reads it.
 */
export interface ExtendElementNode {
  $type: 'ExtendElement';
  $cstNode?: CstRange;
  /** Reference to the extended element */
  element?: unknown;
  /** The block body: tags, properties (links, metadata) and nested elements / relations */
  body?: {
    $cstNode?: CstRange;
    tags?: unknown;
    props?: Array<{
      $type?: string;
      $cstNode?: CstRange;
      key?: string;
      value?: unknown;
      props?: unknown[];
    }>;
    elements?: Array<{ $type?: string; $cstNode?: CstRange }>;
  };
}

/** An `extend X { ... }` block found by {@link WorkspaceIndex.extendBlocks}. */
export interface ExtendBlockRef {
  /** File of the block; undefined when the document was indexed without a name */
  file?: string;
  /** The `ExtendElement` AST node */
  node: ExtendElementNode;
}

/** An `extend a -> b { ... }` block found by {@link WorkspaceIndex.extendRelationBlocks}. */
export interface ExtendRelationBlockRef {
  /** File of the block; undefined when the document was indexed without a name */
  file?: string;
  /** The `ExtendRelation` AST node */
  node: ExtendRelationNode;
  /** Absolute FQN of the source */
  sourceFqn: string;
  /** Absolute FQN of the target */
  targetFqn: string;
}

/** One authored relationship header, including unresolved parts dropped by effective reads. */
export interface AuthoredRelationshipHeader {
  node: ExtendRelationNode | AstNodeLike;
  extension: boolean;
  sourceText: string;
  targetText: string;
  source?: ScopedElement;
  target?: ScopedElement;
  implicit: boolean;
}

/** Number one identity's extensions in their existing source order within each file. */
export function extendOccurrences<Block extends { file?: string }>(
  blocks: readonly Block[],
): Array<{ block: Block; address?: AuthoredExtendAddress }> {
  const counts = new Map<string, number>();
  return blocks.map(block => {
    const { file } = block;
    if (file === undefined) return { block };
    const occurrence = (counts.get(file) ?? 0) + 1;
    counts.set(file, occurrence);
    return { block, address: { file, occurrence } };
  });
}

/** A relation found in a document together with its resolved endpoints. */
export interface ResolvedRelation {
  /** The raw `Relation` AST node. */
  node: unknown;
  /** Absolute FQN of the source (reference text when unresolvable). */
  sourceFqn: string;
  /** Absolute FQN of the target (reference text when unresolvable). */
  targetFqn: string;
  /**
   * Source as written in the document: the reference text, or the FQN of the
   * enclosing element for a sourceless relation (`-> x`).
   */
  sourceText: string;
  /** Target reference text as written in the document. */
  targetText: string;
  /** True when both endpoints resolved to declared elements. */
  resolved: boolean;
  /**
   * FQN the written source reference links to; undefined when it does not
   * resolve or the relation is sourceless (`-> x`, no reference written).
   */
  linkedSource: string | undefined;
  /** FQN the target reference links to; undefined when it does not resolve. */
  linkedTarget: string | undefined;
  /** Physical declarations selected by the lexical scopes, when those scopes select a specific node. */
  linkedSourceNode?: object;
  linkedTargetNode?: object;
}

interface ScopedElement {
  fqn: string;
  node?: object;
}

/** Name → declaration binding in one scope container. */
type LocalScope = Map<string, ScopedElement>;

interface ContainerScope {
  scope: LocalScope;
  /** Direct siblings still count separately when a parent scope collects names. */
  duplicateNames?: ReadonlySet<string>;
}

const SELF_ALIASES = ['this', 'it'] as const;

interface SpecificationWinners {
  elements: Map<string, KindSpec>;
  relationships: Map<string, KindSpec>;
  deploymentNodes: Map<string, KindSpec>;
  tags: Map<string, SpecificationSource['tags'][number]>;
  colors: Map<string, SpecificationSource['colors'][number]>;
}

const kindName = (spec: KindSpec): string => spec.defaults.kind;

function selectedDeclarations<T>(values: readonly T[], nameOf: (value: T) => string, lastWins = false): Map<string, T> {
  const result = new Map<string, T>();
  for (const value of values) {
    const name = nameOf(value);
    if (lastWins || !result.has(name)) result.set(name, value);
  }
  return result;
}

function specificationWinners(source?: SpecificationSource): SpecificationWinners {
  return {
    elements: selectedDeclarations(source?.elements ?? [], kindName, true),
    relationships: selectedDeclarations(source?.relationships ?? [], kindName),
    deploymentNodes: selectedDeclarations(source?.deploymentNodes ?? [], kindName, true),
    tags: selectedDeclarations(source?.tags ?? [], (tag) => tag.name),
    colors: selectedDeclarations(source?.colors ?? [], (color) => color.name),
  };
}

function reportKind<S extends ElementStyle | RelationshipStyle>(spec: KindSpec) {
  return {
    ...spec.defaults,
    ...(spec.style && { style: spec.style as S }),
    ...(spec.multiple !== undefined && { multiple: spec.multiple }),
  };
}

function specificationInfo(sources: readonly SpecificationSource[], winners: SpecificationWinners, workspace: boolean): SpecificationInfo {
  const elementKinds = sources.flatMap((source) => source.elements.map(kindName));
  const relationshipKinds = sources.flatMap((source) => source.relationships.map(kindName));
  const deploymentNodeKinds = sources.flatMap((source) => source.deploymentNodes.map(kindName));
  const tags = sources.flatMap((source) => source.tags.map((tag) => tag.name));
  const colors = sources.flatMap((source) => source.colors.map((color) => color.name));
  const names = (list: string[]): string[] => workspace ? [...new Set(list)] : list;
  return structuredClone({
    elementKinds: names(elementKinds),
    relationshipKinds: names(relationshipKinds),
    ...(deploymentNodeKinds.length && { deploymentNodeKinds: names(deploymentNodeKinds) }),
    tags: names(tags),
    elementKindDetails: Array.from(new Set(elementKinds), (name) => reportKind<ElementStyle>(winners.elements.get(name)!)),
    relationshipKindDetails: Array.from(new Set(relationshipKinds), (name) => reportKind<RelationshipStyle>(winners.relationships.get(name)!)),
    deploymentNodeKindDetails: Array.from(new Set(deploymentNodeKinds), (name) => reportKind<ElementStyle>(winners.deploymentNodes.get(name)!)),
    tagDetails: Array.from(new Set(tags), (name) => winners.tags.get(name)!),
    colors: Array.from(new Set(colors), (name) => winners.colors.get(name)!),
  });
}

/**
 * Index of every element declared across a set of documents (one LikeC4
 * project).  Elements declared inside `extend X { ... }` bodies are indexed
 * under X.
 */
export class WorkspaceIndex {
  /** Number of declarations per FQN (duplicates make a name ambiguous). */
  private readonly declarations = new Map<string, number>();
  /** parent FQN → child FQNs (one entry per declaration) */
  private readonly childrenOf = new Map<string, string[]>();
  /** root element name → FQNs (one entry per declaration) */
  private readonly roots = new Map<string, string[]>();
  private readonly rootLocations = new Map<string, { file: string; range: SourceRange }>();
  private readonly declarationNames = new Map<string, { file: string; range: SourceRange }>();
  private readonly declarationByNode = new WeakMap<object, { file: string; range: SourceRange }>();
  private readonly importOccurrences = new WeakMap<WorkspaceDocumentAst, ReadonlyMap<number, ImportItem>>();
  private readonly uniqueDescendantsCache = new Map<string, Map<string, string>>();
  private readonly ambiguous = new Map<WorkspaceDocumentAst | undefined, ReadonlySet<string>>();
  /** The projects each document imports from, by its `import` declarations (resolved or not) */
  private readonly importedProjects = new Map<WorkspaceDocumentAst, ReadonlySet<string>>();
  private readonly importsByDocument = new Map<WorkspaceDocumentAst, ReadonlyMap<string, ImportItem>>();
  private providerIndexes?: ReadonlyMap<string, WorkspaceIndex>;

  /** extended FQN → `extend` blocks targeting exactly it, in merge order */
  private readonly extendsOf = new Map<string, ExtendBlockRef[]>();
  /** Documents in merge order */
  /** All project documents in specification merge order. */
  readonly documents: readonly IndexedDocument[];
  /** Source occurrences and selected definitions, in the caller's load order. */
  private readonly specificationDocuments: Array<{ doc: IndexedDocument; source: SpecificationSource; winners: SpecificationWinners }>;
  private readonly specifications = specificationWinners();
  /** relation fingerprint → `extend a -> b` blocks, in merge order (built on first use) */
  private relationExtends: Map<string, ExtendRelationBlockRef[]> | undefined;
  private relationExtendList: Array<{ key: string; block: ExtendRelationBlockRef }> | undefined;
  private nativeElements?: ReadonlySet<string>;
  private importAdditionScopes = false;

  /**
   * @param documents - Every document of the project: root ASTs, or
   *                    {@link WorkspaceDocument}s carrying file names.  When
   *                    every document is named, `extend` blocks are merged in
   *                    LikeC4's document order (file paths sorted naturally,
   *                    segment by segment); otherwise in the order given.
   * @throws When two file names denote the same path (e.g. `a.c4` and
   *         `./a.c4`).
   */
  constructor(
    documents: ReadonlyArray<WorkspaceDocumentAst | WorkspaceDocument>,
    readonly hasCustomLibraryIcon?: (name: string) => boolean,
    readonly fileKey: (file: string) => string = virtualDocumentKey,
  ) {
    const docs = documents.map(toWorkspaceDocument);
    for (const { ast, file } of docs) {
      forEachElementDeclaration(ast, (node, fqn, parentFqn) => {
        this.declarations.set(fqn, (this.declarations.get(fqn) ?? 0) + 1);
        const name = node.$cstNode && GrammarUtils.findNodeForProperty(node.$cstNode, 'name');
        if (file !== undefined && name) {
          const location = {
            file,
            range: { offset: name.offset, end: name.end, line: name.range.start.line, column: name.range.start.character },
          };
          this.declarationNames.set(fqn, location);
          this.declarationByNode.set(node, location);
        }
        if (parentFqn) push(this.childrenOf, parentFqn, fqn);
        else {
          push(this.roots, fqn, fqn);
          const cst = node.$cstNode;
          if (file !== undefined && cst) {
            this.rootLocations.set(fqn, {
              file,
              range: { offset: cst.offset, end: cst.end, line: cst.range.start.line, column: cst.range.start.character },
            });
          }
        }
      });
    }
    this.documents = mergeOrder(docs, fileKey);
    this.specificationDocuments = docs.map((doc) => {
      const source = readSpecificationSource(doc.ast, doc.file);
      return { doc, source, winners: specificationWinners(source) };
    });
    const byDocument = new Map(this.specificationDocuments.map(({ doc, winners }) => [doc, winners]));
    for (const doc of this.documents) {
      // Later contributing documents replace earlier winners.
      const source = byDocument.get(doc)!;
      for (const [name, spec] of source.elements) this.specifications.elements.set(name, spec);
      for (const [name, spec] of source.relationships) this.specifications.relationships.set(name, spec);
      for (const [name, spec] of source.deploymentNodes) this.specifications.deploymentNodes.set(name, spec);
      for (const [name, tag] of source.tags) this.specifications.tags.set(name, tag);
      for (const [name, color] of source.colors) this.specifications.colors.set(name, color);
    }
    for (const { file, ast } of this.documents) {
      for (const model of ast.models ?? []) {
        for (const item of (model.elements ?? []) as AstNodeLike[]) {
          if (!isExtendElement(item)) continue;
          const target = readStrictFqnRef(item.element);
          if (!target) continue;
          push(this.extendsOf, target, file === undefined ? { node: item } : { file, node: item });
        }
      }
    }
  }

  /** The project summary or, when an AST is supplied, only that document's definitions. */
  getSpecification(ast?: WorkspaceDocumentAst): SpecificationInfo {
    if (!ast) return specificationInfo(this.specificationDocuments.map((document) => document.source), this.specifications, true);
    const document = this.specificationDocuments.find(({ doc }) => doc.ast === ast);
    if (document) return specificationInfo([document.source], document.winners, false);
    const source = readSpecificationSource(ast, undefined);
    return specificationInfo([source], specificationWinners(source), false);
  }

  /** Position of a named file in the specification merge order. */
  documentOrder(file: string): number {
    return this.documents.findIndex(document => document.file === file);
  }

  /** Local model elements that survive native kind and parent filtering. */
  hasNativeRelationEndpoint(fqn: string): boolean {
    // LikeC4's builder accepts global references without a local element.
    // The relationship header still has to prove the imported declaration.
    if (splitImportedFqn(fqn)) return true;
    if (this.nativeElements === undefined) {
      const candidates = new Set<string>();
      for (const { ast } of this.documents) {
        forEachElementDeclaration(ast, (node, id) => {
          if (this.elementKind(node.kind?.$refText)) candidates.add(id);
        });
      }
      const included = new Set<string>();
      for (const id of [...candidates].sort((a, b) => a.length - b.length)) {
        const separator = id.lastIndexOf('.');
        if (separator === -1 || included.has(id.slice(0, separator))) included.add(id);
      }
      this.nativeElements = included;
    }
    return this.nativeElements.has(fqn);
  }

  /**
   * The `extend X { ... }` blocks whose X is exactly `fqn`, in the order
   * LikeC4 merges their tags, links and metadata: by document (see the
   * constructor), then in source order.
   */
  extendBlocks(fqn: string): readonly ExtendBlockRef[] {
    return this.extendsOf.get(fqn) ?? [];
  }

  /**
   * The `extend a -> b { ... }` blocks that apply to a relationship, in the
   * order LikeC4 merges their tags, links and metadata: by document (see the
   * constructor), then in source order.  A block applies when its resolved
   * endpoints, kind, title and direction equal the relationship's (LikeC4
   * `relationFingerprint`); several relationships may share it.
   *
   * @param relation - The relationship.  `title` is its own title as LikeC4
   *                   compares it (see `relationTitle`); when it is '' and
   *                   the kind's specification declares a title, that title
   *                   is compared instead, as LikeC4 does.
   */
  extendRelationBlocks(relation: RelationIdentity): readonly ExtendRelationBlockRef[] {
    return this.relationExtendIndex().get(relationFingerprint(this.effectiveIdentity(relation))) ?? [];
  }

  /**
   * The specification declaration LikeC4 uses for an element kind (see
   * `KindDefaults`); undefined when no specification declares it.
   */
  elementKind(kind: string): KindSpec | undefined {
    return this.specifications.elements.get(kind);
  }

  /**
   * The specification declaration LikeC4 uses for a relationship kind (see
   * `KindDefaults`); undefined when no specification declares it.
   */
  relationshipKind(kind: string): KindSpec | undefined {
    return this.specifications.relationships.get(kind);
  }

  /**
   * The specification declaration LikeC4 uses for a deployment node kind
   * (`deploymentNode <kind>`): the last one of the last document in merge
   * order, as for an element kind; undefined when no specification
   * declares it.
   */
  deploymentNodeKind(kind: string): KindSpec | undefined {
    return this.specifications.deploymentNodes.get(kind);
  }

  /**
   * True when a specification declares the tag `name` (without `#`).  A tag
   * reference links to such a declaration in any document of the project
   * (language-server `LikeC4ScopeComputation.exportSpecification`).
   */
  hasTag(name: string): boolean {
    return this.specifications.tags.has(name);
  }

  /** True when a specification declares a custom color usable by the computed model. */
  hasCustomColor(name: string): boolean {
    return !isInheritedColorName(name) && this.specifications.colors.has(name);
  }

  /**
   * The relationship identity LikeC4 compares: a kind no specification
   * declares is no kind (the reference does not resolve); an empty title is
   * replaced by the title of the kind's specification, when it declares a
   * non-empty one (`MergedSpecification.toModelRelation`).
   */
  effectiveIdentity(relation: RelationIdentity): RelationIdentity {
    const resolved = this.resolvedKindIdentity(relation);
    if (resolved.title !== '' || resolved.kind === undefined) return resolved;
    const specTitle = this.relationshipKind(resolved.kind)?.defaults.title;
    return specTitle ? { ...resolved, title: specTitle } : resolved;
  }

  /**
   * `identity` with its kind as LikeC4 resolves the reference
   * (`kind.ref?.name`): undefined when no specification declares it.
   */
  resolvedKindIdentity(identity: RelationIdentity): RelationIdentity {
    if (identity.kind === undefined || this.relationshipKind(identity.kind)) return identity;
    const { kind: _unresolved, ...rest } = identity;
    return rest;
  }

  /**
   * Every `extend a -> b { ... }` block of the workspace whose endpoints
   * resolve, in merge order, with its fingerprint (`relationFingerprint` of
   * a relationship it applies to).
   *
   * @internal
   */
  extendRelationBlockList(): ReadonlyArray<{ key: string; block: ExtendRelationBlockRef }> {
    if (this.relationExtendList) return this.relationExtendList;
    const list: Array<{ key: string; block: ExtendRelationBlockRef }> = [];
    for (const { file, ast } of this.documents) {
      for (const block of resolveExtendRelations(ast, this)) {
        // The title of a block is compared as written (no specification title).
        const key = relationFingerprint(
          this.resolvedKindIdentity({
            sourceFqn: block.sourceFqn,
            targetFqn: block.targetFqn,
            kind: relationKind(block.node),
            title: removeIndent(block.node.title ?? ''),
            isBidirectional: block.node.isBidirectional === true,
          }),
        );
        list.push({ key, block: file === undefined ? block : { file, ...block } });
      }
    }
    this.relationExtendList = list;
    return list;
  }

  /** Fingerprint → `extend a -> b` blocks of every document. */
  private relationExtendIndex(): Map<string, ExtendRelationBlockRef[]> {
    if (this.relationExtends) return this.relationExtends;
    const index = new Map<string, ExtendRelationBlockRef[]>();
    for (const { key, block } of this.extendRelationBlockList()) push(index, key, block);
    this.relationExtends = index;
    return index;
  }

  /** True when at least one element with this FQN is declared. */
  has(fqn: string): boolean {
    return this.declarations.has(fqn);
  }

  /**
   * FQNs of the direct children of `fqn` across the workspace — declared in
   * its body or in any `extend` of it — in declaration order, without
   * duplicates.
   */
  children(fqn: string): string[] {
    return [...new Set(this.childrenOf.get(fqn) ?? [])];
  }

  /**
   * Root element with this name, when it is declared exactly once across the
   * workspace.
   */
  rootElement(name: string): string | undefined {
    const fqns = this.roots.get(name);
    return fqns?.length === 1 ? fqns[0] : undefined;
  }

  hasDuplicateRoot(name: string): boolean {
    return (this.roots.get(name)?.length ?? 0) > 1;
  }

  hasDuplicateRoots(): boolean {
    for (const roots of this.roots.values()) {
      if (roots.length > 1) return true;
    }
    return false;
  }

  hasDuplicateElementDeclarations(): boolean {
    for (const count of this.declarations.values()) {
      if (count > 1) return true;
    }
    return false;
  }

  hasRoot(name: string): boolean {
    return this.roots.has(name);
  }

  get nativeImportAdditionScopes(): boolean {
    return this.importAdditionScopes;
  }

  /** Import verification scope with MapScope root selection and, for additions, native view and sibling lookup. */
  forImportVerification(operation?: 'addition'): WorkspaceIndex {
    const documents = this.specificationDocuments.map(({ doc: { file, ast } }) => file === undefined ? ast : { file, ast });
    const index = new ImportVerificationIndex(documents, this.hasCustomLibraryIcon, this.fileKey);
    index.importAdditionScopes = operation === 'addition';
    index.providerIndexes = this.providerIndexes;
    for (const { ast } of this.documents) {
      const occurrences = this.importOccurrences.get(ast);
      if (occurrences) index.importOccurrences.set(ast, occurrences);
      const imports = this.importsByDocument.get(ast);
      if (imports) index.importsByDocument.set(ast, imports);
      const providers = this.importedProjects.get(ast);
      if (providers) index.importedProjects.set(ast, providers);
    }
    return index;
  }

  protected projectScopeDeclaration(name: string): { file: string; range: SourceRange } | undefined {
    return this.declarationNames.get(name);
  }

  /** The provider source of a uniquely declared model root. */
  rootDeclaration(name: string): { file: string; range: SourceRange } | undefined {
    if (this.rootElement(name) === undefined) return undefined;
    const location = this.rootLocations.get(name);
    return location && { file: location.file, range: { ...location.range } };
  }

  bindDocumentImports(
    ast: WorkspaceDocumentAst,
    imports: ReadonlyMap<string, ImportItem>,
    providers: ReadonlyMap<string, WorkspaceIndex>,
    declarations: readonly ImportDeclaration[],
  ): void {
    this.importsByDocument.set(ast, imports);
    this.importOccurrences.set(ast, new Map(declarations.flatMap(({ items }) => items.map(item => [item.range.offset, item] as const))));
    this.importedProjects.set(ast, new Set(declarations.map(({ project }) => project)));
    this.providerIndexes = providers;
    this.ambiguous.clear();
  }

  importOccurrence(ast: WorkspaceDocumentAst, offset: number): ImportItem | undefined {
    return this.importOccurrences.get(ast)?.get(offset);
  }

  /** Source token of an exact, unambiguous logical declaration. */
  declarationName(fqn: string, node?: object): { file: string; range: SourceRange } | undefined {
    if (node) return this.declarationByNode.get(node);
    const imported = splitImportedFqn(fqn);
    if (imported) return this.providerIndexes?.get(imported.project)?.declarationName(imported.localFqn);
    return this.declarations.get(fqn) === 1 ? this.declarationNames.get(fqn) : undefined;
  }

  rootReference(ast: WorkspaceDocumentAst, name: string): string | undefined {
    if (this.roots.has(name)) return this.rootElement(name);
    return this.importsByDocument.get(ast)?.get(name)?.target?.fqn;
  }

  /**
   * The FQN LikeC4's project scope links a parentless `name` to in the
   * document `ast`: a root element with that name — LikeC4's `MapScope`
   * keeps one of several declarations, and all of them have the FQN `name`
   * — then an import of the document.
   */
  projectScopeReference(ast: WorkspaceDocumentAst, name: string): string | undefined {
    if (this.roots.has(name)) return name;
    return this.importsByDocument.get(ast)?.get(name)?.target?.fqn;
  }

  importForIdentity(ast: WorkspaceDocumentAst, fqn: string): ImportItem | undefined {
    const imported = splitImportedFqn(fqn);
    if (!imported) return undefined;
    const binding = this.importsByDocument.get(ast)?.get(imported.localFqn.split('.')[0]!);
    return binding?.target?.project === imported.project ? binding : undefined;
  }

  /**
   * The element names a scope lookup may find ambiguous (lc4m-59 P1): the
   * last segments borne by more than one element declaration here or in a
   * project the document `ast` imports from — of any document of this
   * index when `ast` is omitted.  A project nothing imports is outside
   * every scope here, so its names are not among them.  Every name
   * {@link uniqueDescendants} drops, in a scope of the document, is one of
   * them, so a reference that did not resolve and names none of them had no
   * candidate to choose from.  Each imported project contributes its own
   * names, not those of its own imports, as a scope here reaches only the
   * elements an import names and their descendants.
   */
  ambiguousNames(ast?: WorkspaceDocumentAst): ReadonlySet<string> {
    const cached = this.ambiguous.get(ast);
    if (cached) return cached;
    const names = new Set(this.ownAmbiguousNames());
    const imported = ast ? [...(this.importedProjects.get(ast) ?? [])] : [...this.importedProjects.values()].flatMap((projects) => [...projects]);
    for (const project of new Set(imported)) {
      const provider = this.providerIndexes?.get(project);
      if (provider && provider !== this) for (const name of provider.ownAmbiguousNames()) names.add(name);
    }
    this.ambiguous.set(ast, names);
    return names;
  }

  /** The last segments borne by more than one element declaration of this index alone. */
  private ownAmbiguousNames(): string[] {
    const count = new Map<string, number>();
    for (const [fqn, declarations] of this.declarations) {
      const name = lastSegment(fqn);
      count.set(name, (count.get(name) ?? 0) + declarations);
    }
    return [...count].filter(([, n]) => n > 1).map(([name]) => name);
  }

  /**
   * Name → FQN of the elements reachable by a single name below `parent`:
   * direct children with a unique name, then deeper descendants whose name is
   * unique among all descendants and not used by a direct child.
   */
  uniqueDescendants(parent: string): Map<string, string> {
    const cached = this.uniqueDescendantsCache.get(parent);
    if (cached) return cached;
    const imported = splitImportedFqn(parent);
    if (imported) {
      const provider = this.providerIndexes?.get(imported.project);
      const result = new Map([...(provider?.uniqueDescendants(imported.localFqn) ?? [])]
        .map(([name, fqn]) => [name, `@${imported.project}.${fqn}`]));
      this.uniqueDescendantsCache.set(parent, result);
      return result;
    }

    const children = new Map<string, string[]>();
    for (const fqn of this.childrenOf.get(parent) ?? []) {
      push(children, lastSegment(fqn), fqn);
    }
    const deeper = new Map<string, string[]>();
    const walk = (fqn: string): void => {
      for (const child of this.childrenOf.get(fqn) ?? []) {
        push(deeper, lastSegment(child), child);
        walk(child);
      }
    };
    for (const child of new Set(this.childrenOf.get(parent) ?? [])) walk(child);

    const result = new Map<string, string>();
    for (const [name, fqns] of children) {
      if (fqns.length === 1) result.set(name, fqns[0]);
    }
    for (const [name, fqns] of deeper) {
      if (fqns.length === 1 && !children.has(name)) result.set(name, fqns[0]);
    }
    this.uniqueDescendantsCache.set(parent, result);
    return result;
  }
}

class ImportVerificationIndex extends WorkspaceIndex {
  override rootReference(ast: WorkspaceDocumentAst, name: string): string | undefined {
    return this.projectScopeReference(ast, name);
  }

  override declarationName(fqn: string, node?: object): { file: string; range: SourceRange } | undefined {
    if (!node && this.hasDuplicateRoot(fqn)) return this.projectScopeDeclaration(fqn);
    return super.declarationName(fqn, node);
  }
}

/**
 * Collect every relation of `ast` (model level, nested in element bodies and
 * inside `extend` bodies) with endpoints resolved against `workspace`.
 *
 * @param ast       - Root AST of one document
 * @param workspace - Index of all documents of the project (must include `ast`)
 */
export function resolveRelations(
  ast: WorkspaceDocumentAst,
  workspace: WorkspaceIndex,
): ResolvedRelation[] {
  const results: ResolvedRelation[] = [];
  const models = ast.models ?? [];

  // Document scope: names visible in each model block, kept only when unique
  // across all model blocks of the document.
  const modelScopes = models.map((m) => computeLocalScope(m.elements ?? [], null, workspace.nativeImportAdditionScopes));
  const documentScope = uniqueAcross(modelScopes);

  const resolver = new EndpointResolver(workspace, ast, documentScope);
  models.forEach((model, i) => {
    resolver.walkContainer(model.elements ?? [], [{ scope: modelScopes[i].scope }], '', results);
  });
  return results;
}

/** Where a reference is written, for {@link resolveReferenceText}. */
export type ReferencePosition =
  /** Directly in the `model` block with this index (a model-level relation) */
  | { model: number }
  /**
   * In a `views` block outside a view body (the element of `view ... of X`,
   * a `views`-block style target) or in a `global` block
   */
  | 'views'
  /**
   * In the body of an element or dynamic view.  `frame` is the element whose
   * scope the body adds (LS `genScopeElementView`): X of `view ... of X`, or
   * the `of` element of the `extends` parent chain; dynamic views and views
   * without one have none.
   */
  | { view: { frame?: string } };

/**
 * The absolute FQN LikeC4 links an element reference written as `reference`
 * (`api`, `app.api`, ...) to, when it is written at `position` in the
 * document `ast`; undefined when it does not resolve.
 *
 * Follows LikeC4 1.60.0 (language-server `LikeC4ScopeProvider.computeScope`
 * and `streamForFqnRef`): a parentless name is looked up in the local scope
 * of each container from the reference outwards — for a model-level relation
 * the `model` block (its children and unique descendants), for a reference in
 * a `views` block none, for one in a view body the view's frame element
 * (itself, then its unique descendants) — then in the document scope (names unique across the
 * document's model blocks), then among the root elements of the project.
 * Every further segment is looked up among the unique descendants of the
 * previous one (`FqnIndex.uniqueDescedants`).  `this` / `it` resolve only
 * inside an element or `extend` body, so at these positions they do not.
 */
export function resolveReferenceText(
  ast: WorkspaceDocumentAst,
  workspace: WorkspaceIndex,
  reference: string,
  position: ReferencePosition,
): string | undefined {
  return new DocumentReferenceResolver(ast, workspace).resolve(reference, position);
}

/**
 * {@link resolveReferenceText} for many references of one document: the
 * document's model scopes and the frame scopes of view bodies are prepared
 * once and reused, so each reference costs a lookup.  Resolves exactly as
 * {@link resolveReferenceText}.  Valid as long as `ast` and `workspace` do
 * not change.
 */
export class DocumentReferenceResolver {
  private readonly models: unknown[];
  private readonly modelScopes: LocalScope[];
  private readonly resolver: EndpointResolver;
  private readonly frameScopes = new Map<string, LocalScope>();

  constructor(
    ast: WorkspaceDocumentAst,
    private readonly workspace: WorkspaceIndex,
  ) {
    const models = ast.models ?? [];
    this.models = models;
    const modelScopes = models.map((m) => computeLocalScope(m.elements ?? [], null, workspace.nativeImportAdditionScopes));
    this.modelScopes = modelScopes.map(({ scope }) => scope);
    this.resolver = new EndpointResolver(workspace, ast, uniqueAcross(modelScopes));
  }

  /** A visible local name from the file or project scope. */
  localName(name: string): boolean {
    return this.resolver.hasDocumentName(name) || this.workspace.hasRoot(name);
  }

  /**
   * The absolute FQN `reference` links to when written directly in
   * `container`, a node of a `model` block of the document: the block
   * itself, a relation, an `extend a -> b` block, or anything inside an
   * element or `extend X` body.  The scopes are those of a relationship
   * endpoint written there (see {@link resolveRelations}): the bodies
   * around `container`, innermost first — an element body binds `this` /
   * `it` to the element, an `extend X` body adds X and its unique
   * descendants — then the `model` block, the document scope and the root
   * elements of the project.  Undefined when it does not resolve.
   */
  resolveInModel(reference: string, container: object): string | undefined {
    return this.resolveInModelBinding(reference, container)?.fqn;
  }

  /** The lexical declaration binding at a model source site. */
  resolveInModelBinding(reference: string, container: object): ScopedElement | undefined {
    const chain: ScopeFrame[] = [];
    for (let up = container as AstNodeLike | undefined; up; up = up['$container'] as AstNodeLike | undefined) {
      if (up.$type === 'Element') {
        const fqn = declaredFqn(up);
        if (fqn === undefined) return undefined;
        const { scope } = computeLocalScope(up.body?.elements ?? [], fqn, this.workspace.nativeImportAdditionScopes);
        chain.push({ scope, self: { fqn, node: up } });
      } else if (up.$type === 'ExtendElement') {
        const extended = readStrictFqnRef(up.element);
        if (extended === undefined) return undefined;
        const { scope } = computeLocalScope(up.body?.elements ?? [], extended, this.workspace.nativeImportAdditionScopes);
        chain.push({ scope, self: { fqn: extended }, extended });
      } else if (up.$type === 'Model') {
        const scope = this.modelScopes[this.models.indexOf(up)];
        if (scope) chain.push({ scope });
      }
    }
    let ref: RefLike | undefined;
    for (const segment of reference.split('.')) {
      ref = ref === undefined ? { value: { $refText: segment } } : { parent: ref, value: { $refText: segment } };
    }
    return this.resolver.resolveBinding(ref, chain);
  }

  /** The absolute FQN `reference` written at `position` links to; undefined when it does not resolve. */
  resolve(reference: string, position: ReferencePosition): string | undefined {
    return this.bindingAt(reference, position)?.fqn;
  }

  /** The physical declaration binding when the position can identify it directly. */
  bindingAt(reference: string, position: ReferencePosition): ScopedElement | undefined {
    let ref: RefLike | undefined;
    for (const segment of reference.split('.')) {
      ref = ref === undefined ? { value: { $refText: segment } } : { parent: ref, value: { $refText: segment } };
    }
    const chain: ScopeFrame[] = [];
    if (position === 'views') {
      // No container scope: the document scope and the root elements only.
    } else if ('view' in position) {
      const frame = position.view.frame;
      if (frame !== undefined) chain.push({ scope: this.frameScope(frame) });
    } else {
      const scope = this.modelScopes[position.model];
      if (scope) chain.push({ scope });
    }
    return this.resolver.resolveBinding(ref, chain);
  }

  /**
   * The FQN LikeC4 links a parsed reference `ref` to when written in the
   * `of` of an element view of the document, as `ViewsParser` reads it:
   * every segment must be linked (`FqnRefParser.parseFqnRef` requires the
   * final segment's link, and a segment without text links nothing), a
   * parentless name is looked up in the document scope, then the project
   * scope ({@link WorkspaceIndex.projectScopeReference}), and a segment
   * after a parent among the parent's unique descendants.  Undefined when
   * it does not link.
   */
  linkViewOf(ref: RefLike | undefined): string | undefined {
    const name = ref?.value?.$refText;
    if (!name) return undefined;
    if (!ref.parent) return this.resolver.resolveProjectName(name);
    const parent = this.linkViewOf(ref.parent);
    return parent === undefined ? undefined : this.workspace.uniqueDescendants(parent).get(name);
  }

  /** Resolve authored syntax or find authored syntax for an exact imported identity. */
  resolveInput(reference: string, position: ReferencePosition): { fqn: string; spelling: string } | undefined {
    return resolveReferenceInput(reference, spelling => this.resolve(spelling, position));
  }

  /** Resolve authored syntax or find an imported identity's spelling inside a model container. */
  resolveInputInModel(reference: string, container: object): { fqn: string; spelling: string } | undefined {
    return resolveReferenceInput(reference, spelling => this.resolveInModel(spelling, container));
  }

  /** Every recovered relationship and extension header, with each endpoint resolved independently. */
  authoredRelationships(): AuthoredRelationshipHeader[] {
    const result: AuthoredRelationshipHeader[] = [];
    const visit = (items: readonly unknown[], owner?: ScopedElement, ownerText = ''): void => {
      for (const raw of items) {
        const node = raw as AstNodeLike;
        if (node.$type === 'Relation' || node.$type === 'ExtendRelation') {
          const extension = node.$type === 'ExtendRelation';
          const implicit = !extension && node.source === undefined;
          const sourceText = implicit ? ownerText : resolveFqnRef(node.source);
          const targetText = resolveFqnRef(node.target);
          result.push({
            node,
            extension,
            implicit,
            sourceText,
            targetText,
            source: implicit ? owner : sourceText ? this.resolveInModelBinding(sourceText, node) : undefined,
            target: targetText ? this.resolveInModelBinding(targetText, node) : undefined,
          });
        } else if (node.body?.elements && node.$type === 'Element') {
          const fqn = declaredFqn(node);
          visit(node.body.elements, fqn ? { fqn, node } : undefined, fqn ?? node.name);
        } else if (node.body?.elements && node.$type === 'ExtendElement') {
          const fqn = readStrictFqnRef(node.element);
          visit(node.body.elements, fqn ? { fqn } : undefined, fqn ?? '');
        }
      }
    };
    for (const model of this.models as AstNodeLike[]) visit(model.elements ?? []);
    return result;
  }

  /**
   * The scope a view body adds for its frame element: the element itself by
   * its name, then its unique descendants; LikeC4 offers the element first,
   * so it wins over a descendant of the same name.
   */
  private frameScope(frame: string): LocalScope {
    let scope = this.frameScopes.get(frame);
    if (!scope) {
      scope = new Map([...this.workspace.uniqueDescendants(frame)].map(([name, fqn]) => [name, { fqn }]));
      scope.set(lastSegment(frame), { fqn: frame });
      this.frameScopes.set(frame, scope);
    }
    return scope;
  }
}

function resolveReferenceInput(reference: string, resolve: (spelling: string) => string | undefined): { fqn: string; spelling: string } | undefined {
  const imported = splitImportedFqn(reference);
  if (!imported) {
    const fqn = resolve(reference);
    return fqn === undefined ? undefined : { fqn, spelling: reference };
  }
  const segments = imported.localFqn.split('.');
  for (let start = 0; start < segments.length; start++) {
    const spelling = segments.slice(start).join('.');
    if (resolve(spelling) === reference) return { fqn: reference, spelling };
  }
  return undefined;
}

/** One element reference written in a document, with the FQN LikeC4 links it to. */
export interface ReferenceResolution {
  /** What the reference is, e.g. `relationship source`, `view target` */
  role: string;
  /** The reference as written (`api`, `app.api`) */
  text: string;
  /** Linked FQN; undefined when the reference does not resolve */
  fqn: string | undefined;
  /** A lexical result can identify a physical element even when the FQN is duplicated. */
  declaration?: object;
  /**
   * The AST node the reference is written in: the relation, the
   * `extend a -> b` or `extend X` block, or the view
   */
  node: object;
  /**
   * The reference node as written: the topmost `FqnRef`, or the
   * `StrictFqnElementRef` of `extend X`; undefined when the parser
   * recovered the construct without it
   */
  ref: object | undefined;
}

/**
 * Every element reference of `ast` that this module resolves, in source order
 * per kind, with the FQN it links to in `workspace`:
 *  - the written source and the target of every relationship (model level,
 *    in element bodies and in `extend X` bodies; see {@link resolveRelations});
 *  - the source and target of every `extend a -> b { ... }` block;
 *  - the X of every `extend X { ... }` block (a strict FQN: it resolves when
 *    an element with exactly that FQN is declared);
 *  - the element of every `view ... of X` (see {@link resolveReferenceText}).
 *
 * References of view rules, dynamic view steps and the deployment model are
 * not included: their scopes are not reproduced by this module.
 */
export function resolveDocumentReferences(
  ast: WorkspaceDocumentAst,
  workspace: WorkspaceIndex,
): ReferenceResolution[] {
  const results: ReferenceResolution[] = [];
  for (const rel of resolveRelations(ast, workspace)) {
    const node = rel.node as AstNodeLike;
    if (node.source) {
      results.push({ role: 'relationship source', text: rel.sourceText, fqn: rel.linkedSource, declaration: rel.linkedSourceNode, node, ref: node.source as object | undefined });
    }
    results.push({ role: 'relationship target', text: rel.targetText, fqn: rel.linkedTarget, declaration: rel.linkedTargetNode, node, ref: node.target as object | undefined });
  }

  const models = ast.models ?? [];
  const modelScopes = models.map((m) => computeLocalScope(m.elements ?? [], null, workspace.nativeImportAdditionScopes));
  const resolver = new EndpointResolver(workspace, ast, uniqueAcross(modelScopes));
  models.forEach((model, i) => {
    const chain: ScopeFrame[] = [{ scope: modelScopes[i].scope }];
    for (const raw of model.elements ?? []) {
      const item = raw as AstNodeLike;
      if (item.$type === 'ExtendRelation') {
        for (const role of ['source', 'target'] as const) {
          const ref = item[role] as RefLike | undefined;
          const binding = resolver.resolveBinding(ref, chain);
          results.push({
            role: `extend relationship ${role}`,
            text: resolveFqnRef(ref),
            fqn: binding?.fqn,
            declaration: binding?.node,
            node: item,
            ref,
          });
        }
      } else if (isExtendElement(item)) {
        const text = readStrictFqnRef(item.element);
        if (text !== undefined) {
          results.push({ role: 'extend target', text, fqn: workspace.has(text) ? text : undefined, node: item, ref: item.element as object | undefined });
        }
      }
    }
  });

  for (const block of (ast.views ?? []) as Array<{ views?: Array<{ viewOf?: { modelElement?: unknown } }> }>) {
    for (const view of block.views ?? []) {
      const ref = view.viewOf?.modelElement as RefLike | undefined;
      if (!ref) continue;
      results.push({ role: 'view target', text: resolveFqnRef(ref), fqn: resolver.resolveEndpoint(ref, []), node: view, ref });
    }
  }
  return results;
}

/**
 * Every `extend a -> b { ... }` block of `ast` whose endpoints both resolve
 * (in the scope of its `model` block, like a model-level relation), in
 * source order.
 */
function resolveExtendRelations(
  ast: WorkspaceDocumentAst,
  workspace: WorkspaceIndex,
): ExtendRelationBlockRef[] {
  const results: ExtendRelationBlockRef[] = [];
  const models = ast.models ?? [];
  const modelScopes = models.map((m) => computeLocalScope(m.elements ?? [], null, workspace.nativeImportAdditionScopes));
  const resolver = new EndpointResolver(workspace, ast, uniqueAcross(modelScopes));
  models.forEach((model, i) => {
    const chain: ScopeFrame[] = [{ scope: modelScopes[i].scope }];
    for (const raw of model.elements ?? []) {
      const item = raw as AstNodeLike;
      if (item.$type !== 'ExtendRelation') continue;
      const sourceFqn = resolver.resolveEndpoint(item.source as RefLike | undefined, chain);
      const targetFqn = resolver.resolveEndpoint(item.target as RefLike | undefined, chain);
      if (sourceFqn === undefined || targetFqn === undefined) continue;
      results.push({ node: item as unknown as ExtendRelationNode, sourceFqn, targetFqn });
    }
  });
  return results;
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

/** One level of the lexical scope chain, innermost first. */
interface ScopeFrame {
  scope: LocalScope;
  /** Element bound to `this` / `it` (and the implicit source) in this frame. */
  self?: ScopedElement;
  /** Set for `extend X { ... }` bodies: the extended element X. */
  extended?: string;
}

class EndpointResolver {
  constructor(
    private readonly workspace: WorkspaceIndex,
    private readonly document: WorkspaceDocumentAst,
    private readonly documentScope: LocalScope,
  ) {}

  walkContainer(
    elements: unknown[],
    chain: ScopeFrame[],
    ownerFqn: string,
    results: ResolvedRelation[],
  ): void {
    for (const raw of elements) {
      const item = raw as AstNodeLike;
      if (item.$type === 'Relation') {
        results.push(this.resolveRelation(item, chain, ownerFqn));
      } else if (item.$type === 'Element' && item.name) {
        const fqn = ownerFqn ? `${ownerFqn}.${item.name}` : item.name;
        const body = item.body;
        if (!body?.elements) continue;
        const frame: ScopeFrame = {
          scope: computeLocalScope(body.elements, fqn, this.workspace.nativeImportAdditionScopes).scope,
          self: { fqn, node: item },
        };
        this.walkContainer(body.elements, [frame, ...chain], fqn, results);
      } else if (item.$type === 'ExtendElement') {
        const extended = readStrictFqnRef(item.element);
        const body = item.body;
        if (!extended || !body?.elements) continue;
        const frame: ScopeFrame = {
          scope: computeLocalScope(body.elements, extended, this.workspace.nativeImportAdditionScopes).scope,
          self: { fqn: extended },
          extended,
        };
        this.walkContainer(body.elements, [frame, ...chain], extended, results);
      }
    }
  }

  private resolveRelation(rel: AstNodeLike, chain: ScopeFrame[], ownerFqn: string): ResolvedRelation {
    const targetText = resolveFqnRef(rel.target);
    const resolvedTarget = this.resolveBinding(rel.target as RefLike | undefined, chain);
    const targetFqn = resolvedTarget?.fqn ?? targetText;
    if (rel.source) {
      const sourceText = resolveFqnRef(rel.source);
      const resolvedSource = this.resolveBinding(rel.source as RefLike, chain);
      const sourceFqn = resolvedSource?.fqn ?? sourceText;
      const resolved = resolvedSource !== undefined && resolvedTarget !== undefined;
      return {
        node: rel,
        sourceFqn,
        targetFqn,
        sourceText,
        targetText,
        resolved,
        linkedSource: resolvedSource?.fqn,
        linkedTarget: resolvedTarget?.fqn,
        linkedSourceNode: resolvedSource?.node,
        linkedTargetNode: resolvedTarget?.node,
      };
    }
    // Sourceless relation: the owner of the enclosing body is the source.
    const resolved = ownerFqn !== '' && resolvedTarget !== undefined;
    return {
      node: rel,
      sourceFqn: ownerFqn,
      targetFqn,
      sourceText: ownerFqn,
      targetText,
      resolved,
      linkedSource: undefined,
      linkedTarget: resolvedTarget?.fqn,
      linkedTargetNode: resolvedTarget?.node,
    };
  }

  /** Resolve a relation endpoint reference; undefined when unresolvable. */
  resolveEndpoint(ref: RefLike | undefined, chain: ScopeFrame[]): string | undefined {
    return this.resolveBinding(ref, chain)?.fqn;
  }

  /** Resolve a (possibly qualified) reference; undefined when unresolvable. */
  resolveBinding(ref: RefLike | undefined, chain: ScopeFrame[]): ScopedElement | undefined {
    if (!ref) return undefined;
    const name = ref.value?.$refText;
    if (!name) return undefined;
    if (!ref.parent) return this.resolveName(name, chain);
    const parent = this.resolveBinding(ref.parent, chain);
    const fqn = parent && this.workspace.uniqueDescendants(parent.fqn).get(name);
    return fqn === undefined ? undefined : { fqn };
  }

  /** A parentless name in the document scope, then LikeC4's project scope. */
  resolveProjectName(name: string): string | undefined {
    return this.documentScope.get(name)?.fqn ?? this.workspace.projectScopeReference(this.document, name);
  }

  hasDocumentName(name: string): boolean {
    return this.documentScope.has(name);
  }

  private resolveName(name: string, chain: ScopeFrame[]): ScopedElement | undefined {
    for (const frame of chain) {
      // LikeC4 registers `this` / `it` in a body scope before the body's
      // children, so the alias shadows a child that shares its name.
      if (frame.self !== undefined && (SELF_ALIASES as readonly string[]).includes(name)) {
        return frame.self;
      }
      const local = frame.scope.get(name);
      if (local !== undefined) return local;
      if (frame.extended !== undefined) {
        if (lastSegment(frame.extended) === name) return { fqn: frame.extended };
        const desc = this.workspace.uniqueDescendants(frame.extended).get(name);
        if (desc !== undefined) return { fqn: desc };
      }
    }
    const fromDocument = this.documentScope.get(name);
    if (fromDocument !== undefined) return fromDocument;
    const fqn = this.workspace.rootReference(this.document, name);
    return fqn === undefined ? undefined : { fqn };
  }
}

/**
 * Local scope of one container (model block, element body or extend body):
 * direct child elements plus descendants whose name is unique across the
 * container's subtree and not shadowed by a direct child.  Mirrors
 * `LikeC4ScopeComputation.processContainer`.
 *
 * @param elements - The container's `elements` array
 * @param ownerFqn - FQN that children of this container are nested under
 *                   (null for a model block)
 */
function computeLocalScope(
  elements: unknown[],
  ownerFqn: string | null,
  preserveDuplicates: boolean,
): ContainerScope {
  const direct = new Map<string, ScopedElement[]>();
  const nested: ContainerScope[] = [];
  for (const raw of elements) {
    const item = raw as AstNodeLike;
    if (item.$type === 'Element' && item.name) {
      const fqn = ownerFqn ? `${ownerFqn}.${item.name}` : item.name;
      push(direct, item.name, { fqn, node: item });
      if (item.body?.elements?.length) nested.push(computeLocalScope(item.body.elements, fqn, preserveDuplicates));
    } else if (item.$type === 'ExtendElement') {
      const extended = readStrictFqnRef(item.element);
      if (extended && item.body?.elements?.length) {
        nested.push(computeLocalScope(item.body.elements, extended, preserveDuplicates));
      }
    }
  }

  const scope: LocalScope = new Map();
  const duplicateNames = preserveDuplicates ? new Set<string>() : undefined;
  for (const [name, fqns] of direct) {
    // LikeC4 keeps the first declaration; a duplicate is reported by its validator.
    scope.set(name, fqns[0]);
    if (fqns.length > 1) duplicateNames?.add(name);
  }
  for (const [name, fqn] of uniqueAcross(nested)) {
    if (!direct.has(name)) scope.set(name, fqn);
  }
  return { scope, duplicateNames };
}

/**
 * The FQN LikeC4 gives the element declaration `element`: the names of the
 * enclosing element declarations, below the X of an enclosing `extend X`;
 * undefined when a name or the `extend` target is missing.
 */
function declaredFqn(element: AstNodeLike): string | undefined {
  const names: string[] = [];
  for (let up: AstNodeLike | undefined = element; up; up = up['$container'] as AstNodeLike | undefined) {
    if (up.$type === 'Element') {
      if (!up.name) return undefined;
      names.unshift(up.name);
    } else if (up.$type === 'ExtendElement') {
      const extended = readStrictFqnRef(up.element);
      if (extended === undefined) return undefined;
      names.unshift(extended);
      break;
    } else if (up.$type === 'Model') {
      break;
    }
  }
  return names.join('.');
}

/** Names that occur in exactly one of the given scopes. */
function uniqueAcross(scopes: ContainerScope[]): LocalScope {
  const unique: LocalScope = new Map();
  const ambiguous = new Set<string>();
  for (const { scope, duplicateNames } of scopes) {
    for (const [name, binding] of scope) {
      if (unique.has(name) || duplicateNames?.has(name)) ambiguous.add(name);
      else unique.set(name, binding);
    }
  }
  for (const name of ambiguous) unique.delete(name);
  return unique;
}

/** A document with its optional file name. */
export interface IndexedDocument {
  file?: string;
  ast: WorkspaceDocumentAst;
}

/** A document as given to an index constructor, with its file name when it has one. */
export function toWorkspaceDocument(doc: WorkspaceDocumentAst | WorkspaceDocument): IndexedDocument {
  if ('file' in doc && typeof doc.file === 'string' && 'ast' in doc) {
    return { file: doc.file, ast: doc.ast };
  }
  return { ast: doc as WorkspaceDocumentAst };
}

/** LikeC4 orders the documents of a project by URI path (`compareByUri`). */
const compareByPath = compareNaturalHierarchically('/');

/**
 * Documents in the order LikeC4 merges their `extend` blocks: sorted by
 * normalized path when every document is named, otherwise as given.
 *
 * @throws When two file names denote the same path.
 */
export function mergeOrder(docs: IndexedDocument[], fileKey = virtualDocumentKey): IndexedDocument[] {
  if (docs.some((d) => d.file === undefined)) return docs;
  const byPath = new Map<string, string>();
  const keyed = docs.map((doc) => {
    const path = fileKey(doc.file!);
    const other = byPath.get(path);
    if (other !== undefined) {
      throw new Error(`Files '${other}' and '${doc.file}' denote the same path '${path}'`);
    }
    byPath.set(path, doc.file!);
    return { doc, path };
  });
  keyed.sort((a, b) => compareByPath(a.path, b.path));
  return keyed.map((k) => k.doc);
}

/**
 * Path of a file below the virtual project root, as it appears in a
 * document URI: `\` and `/` separate segments, `.` segments are dropped and
 * `..` removes the preceding segment (never above the root).
 */
export function virtualDocumentKey(file: string): string {
  const segments: string[] = [];
  for (const segment of file.split(/[\\/]/)) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  return segments.join('/');
}

function lastSegment(fqn: string): string {
  const dot = fqn.lastIndexOf('.');
  return dot === -1 ? fqn : fqn.slice(dot + 1);
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
