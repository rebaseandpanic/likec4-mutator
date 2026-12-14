/**
 * The reference catalogue: every element, deployment, view and import
 * reference written in a workspace, with what it links to and where it sits
 * — the one inventory that removal, rename, move and the reference stability
 * check read (lc4m-15.30, D60).
 *
 *  - **Entries.**  One entry per written reference: every topmost `FqnRef`
 *    chain, every `StrictFqnRef` chain (`extend <node>`), every
 *    `StrictFqnElementRef` chain (`extend <element>`), every view reference
 *    (`extends`, `navigateTo`), every `global predicate` / `global style`
 *    reference (in a view at any depth of its groups, and in the shared
 *    styles of a `views` block) and every imported name, resolved or not, per
 *    document in source order, documents in LikeC4's document order.  Text
 *    the parser could not recover has no AST node and no entry.
 *  - **Role.**  The FR-001 role of the place the reference is written at
 *    (see {@link CatalogueRole}), decided from the AST containers.  A
 *    recovered reference in a dynamic step keeps its typed role throughout
 *    the written flow. Remaining unmodelled places use `opaque-flow` or
 *    `global-or-import` (an `import`). References inside
 *    `global { }` are modelled (D184): items of predicate groups take
 *    `predicate-item`, targets of global styles and style-group rules
 *    `style-target`, a `navigateTo` `navigate-to`, and their containers end
 *    with the global definition.
 *  - **Target.**  What LikeC4 links the reference to, as this library's
 *    resolvers reproduce it: model relationships, `extend` targets and
 *    endpoints and view `of` through `resolveDocumentReferences`; the
 *    deployment model and deployment views through `DeploymentResolver`;
 *    element and dynamic view bodies, `extends` and `navigateTo` through
 *    `ViewReferenceResolver`; `views`-block style targets and `global`
 *    references through `DeploymentResolver` as LikeC4 scopes them there —
 *    an element in the document scope (no container scope, as a view `of`),
 *    then a deployment node, then an instance; an imported name as the root
 *    element of that name; a reference to a global definition through GR
 *    (`ViewReferenceResolver.resolveGlobalReference`): a definition of the
 *    type the place accepts, project-wide.  A reference is resolved from its AST segments,
 *    never from its written text, which may hold whitespace and comments
 *    after a dot.
 *  - **Statement class and containers.**  The FR-003 class of the view
 *    statement the reference is written in, and the chain of constructs a
 *    cascade edits around it (item, rule, groups; step statement, `par`).
 *  - **Place.**  Where the reference is written, so that another text can be
 *    resolved there as LikeC4 would link it written in its stead
 *    ({@link ReferenceCatalogue.resolveAt}; the place resolver of FR-011).
 *
 * The catalogue reads the unlinked AST of the standalone parser and is
 * bound to one generation of the indices it is built from.
 */
import { GrammarUtils, type CstNode } from 'langium';
import { DeploymentResolver, type LinkedTarget } from './deployment-resolver.js';
import type { DeploymentAstNode, DeploymentDeclaration, DeploymentIndex } from './deployment-index.js';
import { readStrictFqnRef, resolveFqnRef, splitImportedFqn } from './fqn.js';
import { GLOBAL_NAMESPACE, type GlobalNamespace, type GlobalReferenceKind } from './globals-index.js';
import type { SourceRange } from './types.js';
import type { StepReferenceOccurrence, ViewAstNode, ViewDeclaration, ViewIndex, ViewsBlockEntry } from './view-index.js';
import { ViewReferenceResolver, type ViewTargetRole } from './view-resolver.js';
import { DocumentReferenceResolver, resolveDocumentReferences, type ReferenceResolution, type WorkspaceDocumentAst, type WorkspaceIndex } from './workspace-index.js';

/**
 * Where a reference is written, by the rows of FR-001 (lc4m-15.30):
 * - `relationship-endpoint`: a model relationship endpoint, at any nesting
 *   level and in `extend` bodies;
 * - `extend-element-target`: the target of `extend <element>`;
 * - `extend-relationship-endpoint`: an endpoint of `extend a -> b`;
 * - `deployment-relationship-endpoint`: a deployment relationship endpoint,
 *   a path through an instance into its element included;
 * - `extend-node-target`: the target of `extend <node>`;
 * - `instance-of`, `view-of`, `view-extends`;
 * - `predicate-item`: an include / exclude item of an element, dynamic or
 *   deployment view, at top level or in a `group`, a dynamic `include`, or
 *   a predicate of a global predicate group;
 * - `navigate-to`: `navigateTo` in an element `with`, a relation `with`, a
 *   step, a model or a deployment relationship body;
 * - `step-endpoint`: an endpoint of a dynamic step or chain segment;
 * - `style-target`: a target of a view or `views`-block style rule, of a
 *   global style or of a style group's rule;
 * - `rank-target`: a target of a `rank` rule;
 * - `opaque-flow`: any reference at an unmodelled flow place;
 * - `global-or-import`: any reference in an `import`;
 * - `global-reference`: a `global predicate` / `global style` reference to
 *   a global definition (a view rule at any depth, a `views`-block style).
 */
export type CatalogueRole =
  | 'relationship-endpoint'
  | 'extend-element-target'
  | 'extend-relationship-endpoint'
  | 'deployment-relationship-endpoint'
  | 'extend-node-target'
  | 'instance-of'
  | 'view-of'
  | 'view-extends'
  | 'predicate-item'
  | 'navigate-to'
  | 'step-endpoint'
  | 'style-target'
  | 'rank-target'
  | 'opaque-flow'
  | 'global-or-import'
  | 'import-item'
  | 'global-reference';

/**
 * What a reference links to: a logical element, a deployment node or
 * instance (with the element when the path steps into the instance's
 * element), a view, or a global definition by namespace and name.
 */
export type CatalogueTarget = LinkedTarget | { view: string } | { global: { namespace: GlobalNamespace; name: string } };

/**
 * The FR-003 class of the view statement a reference is written in: a rule
 * (include / exclude, style, `rank`, dynamic `include`; `views`-block style
 * rules), a step statement (a step, a chain, a `par` / `parallel` block and
 * what it holds), an opaque statement (any other flow block and what it
 * holds; `global` predicates and styles), or a view property.
 */
export type StatementClass = 'rule' | 'step' | 'opaque' | 'property';

/**
 * Where a reference is written: the document and the reference node, whose
 * containers decide the scopes a text written there is resolved in.
 */
export interface ReferencePlace {
  /** Position of the document in LikeC4's document order */
  document: number;
  /** The reference node as written */
  node: ViewAstNode;
}

/** One reference of the catalogue. */
export interface CatalogueEntry {
  /** File the reference is written in */
  file: string;
  /** Position of the document in LikeC4's document order */
  document: number;
  /** The reference node as written (the topmost chain node, the view reference, the `Imported`) */
  node: ViewAstNode;
  /** Offset of the written reference in its file */
  offset: number;
  /** End offset of the written reference */
  end: number;
  /** 1-based line of the written reference */
  line: number;
  range: SourceRange;
  role: CatalogueRole;
  /** What the reference is, for messages, e.g. `relationship source`, `view rule reference` */
  description: string;
  /** The reference as written (a whole dotted chain) */
  text: string;
  /** What it links to; undefined when it does not resolve (an unknown or ambiguous name) */
  target: CatalogueTarget | undefined;
  /** Exact source occurrence used to import a logical target. */
  importBinding?: { file: string; range: SourceRange };
  /** Source name token of the resolved logical declaration. */
  declaration?: { file: string; range: SourceRange };
  /** The view declaration it is written in; undefined outside views and in `views`-block style rules */
  view?: ViewDeclaration;
  /** The FR-003 class of its view statement; undefined outside view statements (`of`, `extends`, the model, imports) */
  statementClass?: StatementClass;
  /**
   * The constructs a cascade edits around the reference, innermost first:
   * the rule item, the rule, the enclosing groups; or the step statement
   * and the enclosing `par` / `parallel` block.  Empty outside view
   * statements.
   */
  containers: ViewAstNode[];
  /** Source identity for an indexed endpoint or navigation occurrence. */
  stepReference?: StepReferenceOccurrence;
  /** It lies at an unmodelled place: never cascaded, rewritten or counted as content */
  unmodelled: boolean;
  /** Where it is written, for {@link ReferenceCatalogue.resolveAt} */
  place: ReferencePlace;
}

type DeclarationLocation = NonNullable<CatalogueEntry['declaration']>;

/**
 * What one reference links to by physical declaration (lc4m-59 P1, P2):
 * the one candidate declaration, with the location of its key token (its
 * file and the offset of its name token); none; or several candidates.
 */
export type PhysicalBinding =
  | { readonly kind: 'target'; readonly location: DeclarationLocation }
  | { readonly kind: 'none' }
  | { readonly kind: 'ambiguous' };

/**
 * The key token of a view declaration (lc4m-59 P2): its name token, or for
 * an unnamed element view, which has none, the `view` keyword of its
 * header.  Undefined for a declaration without a file or CST.
 */
export function viewDeclarationLocation(view: ViewDeclaration): DeclarationLocation | undefined {
  const cst = view.node.$cstNode as CstNode | undefined;
  return nameLocation(view.file, view.id !== undefined ? GrammarUtils.findNodeForProperty(cst, 'name') : GrammarUtils.findNodeForKeyword(cst, 'view'));
}
type DeploymentEvidence = ReadonlyArray<readonly [key: string, location: DeclarationLocation]>;

/** The reference path without the trivia preserved in its authored range. */
export function referencePath(entry: CatalogueEntry): string {
  if (entry.node.$type === 'FqnRef') return resolveFqnRef(entry.node);
  return readStrictFqnRef(entry.node) ?? entry.text;
}

/** Flow blocks of a dynamic view that are modelled: their statements are step statements. */
const MODELLED_FLOWS: ReadonlySet<string> = new Set(['par', 'parallel']);

/** The containers that make what they hold unmodelled, besides a non-`par` `SubflowStep`. */
const UNMODELLED_TYPES: ReadonlySet<string> = new Set([
  'AltSteps',
  'TryBlock',
  'CatchBlock',
  'FinallyBlock',
  'ImportsFromPoject',
]);

/** Rule nodes a cascade edits, and the role of a reference item they hold. */
const RULE_ROLES: Readonly<Record<string, CatalogueRole>> = {
  ViewRulePredicate: 'predicate-item',
  DeploymentViewRulePredicate: 'predicate-item',
  DynamicViewIncludePredicate: 'predicate-item',
  ViewRuleStyle: 'style-target',
  DeploymentViewRuleStyle: 'style-target',
  ViewRuleRank: 'rank-target',
  GlobalStyle: 'style-target',
};

/** The global definitions: the last containers of a reference written inside one (NE, D184). */
const GLOBAL_DEFINITIONS: ReadonlySet<string> = new Set(['GlobalPredicateGroup', 'GlobalDynamicPredicateGroup', 'GlobalStyle', 'GlobalStyleGroup']);

/** The `prev`-linked item lists of rules: their `value` is a rule item. */
const ITEM_LISTS: ReadonlySet<string> = new Set(['Expressions', 'FqnExpressions']);

const VIEW_REFERENCE_TYPES: ReadonlySet<string> = new Set(['ViewRef', 'DynamicViewRef', 'ElementViewRef']);

/** The view types each view reference type accepts (LikeC4's scopes; see `ViewReferenceResolver`). */
const VIEW_REFERENCE_ROLES: Readonly<Record<string, ViewTargetRole>> = { ViewRef: 'any', DynamicViewRef: 'dynamic', ElementViewRef: 'element' };

/** The rule nodes that reference a global definition, with the reference kind and the property holding the name. */
const GLOBAL_REFERENCE_TYPES: Readonly<Record<string, { kind: GlobalReferenceKind; property: string }>> = {
  ViewRuleGlobalPredicateRef: { kind: 'globalPredicate', property: 'predicate' },
  DynamicViewGlobalPredicateRef: { kind: 'globalPredicate', property: 'predicate' },
  ViewRuleGlobalStyle: { kind: 'globalStyle', property: 'style' },
};

/** The catalogue of one generation of the indices. */
export class ReferenceCatalogue {
  private entriesBySite?: Map<string, Map<CatalogueEntry['role'], CatalogueEntry[]>>;
  /**
   * @param documents - The documents the entries are written in, in LikeC4's document order
   * @param list      - Every entry, per document in source order
   * @param places    - Resolves texts at the places of the entries
   */
  constructor(
    readonly documents: ReadonlyArray<{ file: string; ast: object }>,
    private readonly list: readonly CatalogueEntry[],
    private readonly places: PlaceResolver,
    readonly project?: string,
  ) {}

  /**
   * What a reference written as `text` (`api`, `app.api`, `prod.vm.api`)
   * at `place` would link to in the state the catalogue was built from —
   * the same scopes, and the same resolvers, as the entries' targets — or
   * undefined when it would not resolve.  `text` is a dotted name without
   * spaces or comments; for a view reference it is the view id.
   */
  resolveAt(place: ReferencePlace, text: string): CatalogueTarget | undefined {
    return this.places.resolveAt(place, text);
  }

  /** The physical declaration of a reference candidate, when its scope identifies one. */
  declarationAt(place: ReferencePlace, text: string, target: CatalogueTarget): CatalogueEntry['declaration'] {
    return this.places.declarationAt(place, text, target);
  }

  /** Exact source tokens for a resolved reference, including deployment hops and import occurrences. */
  physicalBinding(entry: CatalogueEntry, fullDeploymentPath = false): readonly DeclarationLocation[] | undefined {
    return this.places.physicalBinding(entry, fullDeploymentPath);
  }

  /** Scope and dependency evidence for leaving an already ambiguous authored endpoint alone. */
  deploymentEndpointEvidence(entry: CatalogueEntry): DeploymentEvidence | undefined {
    return this.places.deploymentEndpointEvidence(entry);
  }

  /**
   * What `entry` links to by physical declaration (lc4m-59 P1, P2).  The
   * candidates are those its grammatical reference type admits: for a view
   * reference, the authored views of its written id of the types the
   * reference accepts; for an element, deployment or global reference, the
   * declarations of what it resolves to (none when it does not resolve).
   * A resolved reference whose declaration, or a declaration along its
   * path, is not unique is `ambiguous`.
   */
  physicalTarget(entry: CatalogueEntry): PhysicalBinding {
    return this.places.physicalTarget(entry);
  }

  /** Prove a deployment target and all physical declarations along its path. */
  deploymentTargetBinding(target: { deployment: string; element?: string }): readonly DeclarationLocation[] | undefined {
    return this.places.deploymentTargetBinding(target);
  }

  /** The element the instance `id` deploys; undefined when `id` is not an instance or its `instanceOf` does not resolve. */
  instanceElement(id: string): string | undefined {
    return this.places.instanceElement(id);
  }

  /** Every entry, per document in source order, documents in LikeC4's document order. */
  entries(): readonly CatalogueEntry[] {
    return this.list;
  }

  /** Find the sole authored reference inside the given file range and role. */
  uniqueWithin(file: string, role: CatalogueEntry['role'], range: { offset: number; end: number }): CatalogueEntry | undefined {
    if (!this.entriesBySite) {
      this.entriesBySite = new Map();
      for (const entry of this.list) {
        let roles = this.entriesBySite.get(entry.file);
        if (!roles) this.entriesBySite.set(entry.file, roles = new Map());
        let entries = roles.get(entry.role);
        if (!entries) roles.set(entry.role, entries = []);
        entries.push(entry);
      }
    }
    const entries = this.entriesBySite.get(file)?.get(role);
    if (!entries) return undefined;
    let low = 0;
    let high = entries.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (entries[middle]!.offset < range.offset) low = middle + 1;
      else high = middle;
    }
    let match: CatalogueEntry | undefined;
    for (let i = low; i < entries.length && entries[i]!.offset <= range.end; i++) {
      const entry = entries[i]!;
      if (entry.end > range.end) continue;
      if (match) return undefined;
      match = entry;
    }
    return match;
  }

  /** The entries whose target is the element `fqn` or lies below it, a path through an instance included. */
  intoElement(fqn: string): CatalogueEntry[] {
    return this.list.filter((entry) => {
      const target = entry.target;
      if (target === undefined || 'view' in target || 'global' in target) return false;
      const element = 'model' in target ? target.model : target.element;
      return element !== undefined && inSubtree(element, fqn);
    });
  }

  /** The entries whose target is the deployment node or instance `id` or lies below it. */
  intoDeployment(id: string): CatalogueEntry[] {
    return this.list.filter((entry) => entry.target !== undefined && 'deployment' in entry.target && inSubtree(entry.target.deployment, id));
  }

  /** The entries whose target is the view `id`. */
  toView(id: string): CatalogueEntry[] {
    return this.list.filter((entry) => entry.target !== undefined && 'view' in entry.target && entry.target.view === id);
  }

  /** The entries whose target is the global definition `name` of `namespace`. */
  toGlobal(namespace: GlobalNamespace, name: string): CatalogueEntry[] {
    return this.list.filter(
      (entry) =>
        entry.target !== undefined && 'global' in entry.target && entry.target.global.namespace === namespace && entry.target.global.name === name,
    );
  }
}

/**
 * Build the catalogue of the documents of `views` (the same documents as
 * `workspace` and `deployments`).
 *
 * @throws {Error} (internal) for a reference at a modelled place whose role
 *   or target source is not known, so a grammar change cannot pass silently
 */
export function buildReferenceCatalogue(
  workspace: WorkspaceIndex,
  deployments: DeploymentIndex,
  views: ViewIndex,
  project?: string,
): ReferenceCatalogue {
  const deploymentResolver = new DeploymentResolver(deployments, workspace);
  const viewResolver = new ViewReferenceResolver(workspace, deployments, views);
  const declarations = new Map<object, ViewDeclaration>(views.declarations().map((d) => [d.node, d]));
  const blocks = new Map<object, ViewsBlockEntry>(views.blocks().map((b) => [b.node, b]));

  const extendTargets = new Map<object, string | undefined>();
  for (const extend of deployments.allExtendBlocks()) {
    const ref = extend.node['deploymentNode'];
    if (ref && typeof ref === 'object') extendTargets.set(ref, deploymentResolver.extendTarget(extend));
  }

  const places = new PlaceResolver(workspace, deployments, views, deploymentResolver, viewResolver, declarations, blocks);

  const documents = views.documents.map(({ file, ast }) => ({ file: file ?? '', ast: ast as object }));
  const list: CatalogueEntry[] = [];
  documents.forEach(({ file, ast }, document) => {
    const sourceAst = views.documents[document]!.ast;
    const modelTargets = new Map<object, ReferenceResolution>();
    for (const reference of resolveDocumentReferences(views.documents[document]!.ast, workspace)) {
      if (reference.ref) modelTargets.set(reference.ref, reference);
    }
    const found: CatalogueEntry[] = [];
    walk(ast as ViewAstNode, (node) => {
      const written = readReference(node);
      if (!written) return true;
      const context = contextOf(node, declarations);
      const importItem = project !== undefined && node.$type === 'Imported';
      if (importItem) context.unmodelled = false;
      const stepReference = context.global ? undefined : views.stepReference(node);
      if (stepReference) {
        context.unmodelled = false;
        context.statementClass = 'step';
      }
      const role = importItem ? 'import-item' : context.unmodelled
        ? context.global
          ? 'global-or-import'
          : 'opaque-flow'
        : stepReference && stepReference.role !== 'connector:step' ? stepReference.role : modelledRole(node);
      const cst = written.cst;
      const target = importItem
        ? model(workspace.importOccurrence(sourceAst, cst.offset)?.target?.fqn)
        : targetOf(node, written.text, context);
      const logical = target && ('model' in target ? target.model : 'deployment' in target ? target.element : undefined);
      const declaration = project !== undefined && logical !== undefined
        ? workspace.declarationName(logical, context.block === 'Model' ? modelTargets.get(node)?.declaration : undefined)
        : undefined;
      const binding = project !== undefined && !importItem && logical !== undefined ? bindingOf(target!, logical, context, node) : undefined;
      found.push({
        file,
        document,
        node,
        offset: cst.offset,
        end: cst.end,
        line: (cst.range?.start?.line ?? 0) + 1,
        range: { offset: cst.offset, end: cst.end, line: cst.range?.start?.line ?? 0, column: cst.range?.start?.character ?? 0 },
        role,
        description: describe(node, context),
        text: written.text,
        target,
        ...(declaration && { declaration }),
        ...(binding && { importBinding: { file: binding.address.file, range: binding.range } }),
        ...(context.view && { view: context.view }),
        ...(context.statementClass && { statementClass: context.statementClass }),
        containers: stepReference ? stepContainers(stepReference) : context.containers,
        ...(stepReference && { stepReference }),
        unmodelled: context.unmodelled,
        place: { document, node },
      });
      // An import list nests the earlier names; a reference chain holds no other reference.
      return node.$type === 'Imported';
    });
    list.push(...found.sort((a, b) => a.offset - b.offset));

    function bindingOf(target: CatalogueTarget, logical: string, context: ReferenceContext, node: ViewAstNode) {
      if ('deployment' in target) {
        const instance = deployments.declarations(target.deployment)[0];
        const ast = instance && deployments.documents[instance.document]?.ast;
        return ast && workspace.importForIdentity(ast, logical);
      }
      const view = context.view;
      const viewTarget = node.$container?.$type === 'ElementRef' && node.$container.$container === view?.node;
      if (view && !viewTarget) {
        const frame = viewResolver.frame(view);
        const first = resolveFqnRef(node).split('.')[0];
        if (frame && first && inSubtree(logical, frame) &&
          (first === frame.slice(frame.lastIndexOf('.') + 1) || workspace.uniqueDescendants(frame).has(first))) {
          let parent = view;
          // A resolved frame has a finite extends chain ending at its defining view.
          while (!parent.node.viewOf) parent = viewResolver.extendsParent(parent)!;
          return workspace.importForIdentity(views.documents[parent.document]!.ast, logical);
        }
      }
      return workspace.importForIdentity(sourceAst, logical);
    }

    /** The target of the reference `node`, written as `text`, from the resolver of its place. */
    function targetOf(node: ViewAstNode, text: string, context: ReferenceContext): CatalogueTarget | undefined {
      const model = (fqn: string | undefined): CatalogueTarget | undefined => (fqn === undefined ? undefined : { model: fqn });
      switch (node.$type) {
        case 'Imported':
          return model(workspace.rootElement(text));
        case 'ElementViewRef':
          return view(viewResolver.resolveViewText(text, 'element'));
        case 'ViewRef':
        case 'DynamicViewRef': {
          const accepts: ViewTargetRole = node.$type === 'ViewRef' ? 'any' : 'dynamic';
          return view(viewResolver.resolveViewText(text, accepts));
        }
        case 'StrictFqnRef':
          return deployment(extendTargets.get(node));
        case 'StrictFqnElementRef':
          return model(known(modelTargets, node));
      }
      const globalReference = GLOBAL_REFERENCE_TYPES[node.$type ?? ''];
      if (globalReference) return globalTarget(viewResolver, globalReference.kind, globalPlace(node, context, blocks), text);
      // A topmost `FqnRef`.
      if (context.view) {
        const declaration = context.view;
        if (declaration.type === 'deployment') return viewResolver.resolveDeploymentRef(node);
        if (node.$container?.$type === 'ElementRef' && node.$container.$container === declaration.node) {
          return model(viewResolver.viewOf(declaration));
        }
        return model(viewResolver.resolveElementRef(declaration, node));
      }
      switch (context.block) {
        case 'Globals':
        case 'ModelViews':
          return viewResolver.resolveGlobalScopeRef(node);
        case 'ModelDeployments': {
          const instance = node.$container?.$type === 'ElementRef' ? node.$container.$container : undefined;
          if (instance?.$type === 'DeployedInstance') return model(deploymentResolver.instanceElement(instance as DeploymentAstNode));
          return deploymentResolver.resolveReference(node);
        }
        case 'Model':
          return model(known(modelTargets, node));
      }
      throw new Error(`Internal error: no resolver for the reference '${text}' in '${file}'`);
    }

    /** The target `targets` holds for `node`; every model reference has one. */
    function known(targets: Map<object, ReferenceResolution>, node: ViewAstNode): string | undefined {
      const target = targets.get(node);
      if (!target) {
        throw new Error(`Internal error: the reference '${resolveFqnRef(node)}' in '${file}' was not resolved with the model`);
      }
      return target.fqn;
    }
  });
  return new ReferenceCatalogue(documents, list, places, project);
}

function stepContainers(reference: StepReferenceOccurrence): ViewAstNode[] {
  const { statement, owner } = reference;
  const containers = owner === statement.node ? [owner] : [owner, statement.node];
  for (let parent = statement.parent; parent; parent = parent.parent) {
    const node = 'form' in parent ? parent.node : parent.owner;
    if (node) containers.push(node);
  }
  return containers;
}

/** Resolves texts at the places of catalogue references (see {@link ReferenceCatalogue.resolveAt}). */
class PlaceResolver {
  private readonly documentResolvers = new Map<number, DocumentReferenceResolver>();

  constructor(
    private readonly workspace: WorkspaceIndex,
    private readonly deployments: DeploymentIndex,
    private readonly views: ViewIndex,
    private readonly deploymentResolver: DeploymentResolver,
    private readonly viewResolver: ViewReferenceResolver,
    private readonly declarations: ReadonlyMap<object, ViewDeclaration>,
    private readonly blocks: ReadonlyMap<object, ViewsBlockEntry>,
  ) {}

  physicalBinding(entry: CatalogueEntry, fullDeploymentPath: boolean): readonly DeclarationLocation[] | undefined {
    const { node, place, target } = entry;
    if (!target) return undefined;
    const path = referencePath(entry);
    const locations: DeclarationLocation[] = [];
    if (node.$type === 'StrictFqnElementRef' && 'model' in target) {
      const segments = path.split('.');
      for (let length = 1; length <= segments.length; length++) {
        const name = this.workspace.declarationName(segments.slice(0, length).join('.'));
        if (!name) return undefined;
        locations.push(name);
      }
      return locations;
    }
    if ('deployment' in target) {
      if (fullDeploymentPath) return this.deploymentTargetBinding(target);
      const segments = path.split('.');
      for (let length = 1; length < segments.length; length++) {
        const hop = this.resolveAt(place, segments.slice(0, length).join('.'));
        if (!hop || !('deployment' in hop)) return undefined;
        if (hop.element === undefined) {
          const location = this.deploymentName(hop.deployment);
          if (!location) return undefined;
          locations.push(location);
        }
      }
    }
    const logical = 'model' in target ? target.model : 'deployment' in target ? target.element : undefined;
    if (logical !== undefined && splitImportedFqn(logical) && entry.role !== 'import-item') {
      if (!entry.importBinding) return undefined;
      locations.push(entry.importBinding);
    }
    let terminal: DeclarationLocation | undefined;
    if ('global' in target) {
      const reference = GLOBAL_REFERENCE_TYPES[node.$type ?? ''];
      const scope = globalPlace(node, contextOf(node, this.declarations), this.blocks);
      const definition = reference && scope && this.viewResolver.resolveGlobalReference(scope, reference.kind, target.global.name);
      if (definition?.declarationCount !== 1) return undefined;
      const owner = (definition.node['id'] as ViewAstNode | undefined) ?? definition.node;
      terminal = nameLocation(definition.file, GrammarUtils.findNodeForProperty(owner.$cstNode as CstNode | undefined, 'name'));
    } else if ('deployment' in target && target.element === undefined) {
      terminal = this.deploymentName(target.deployment);
    } else {
      terminal = entry.declaration ?? this.declarationAt(place, path, target);
    }
    return terminal && [...locations, terminal];
  }

  physicalTarget(entry: CatalogueEntry): PhysicalBinding {
    const role = VIEW_REFERENCE_ROLES[entry.node.$type ?? ''];
    if (role !== undefined) {
      const candidates = this.viewResolver.viewCandidates(entry.text, role);
      if (candidates.length === 0) return { kind: 'none' };
      const location = candidates.length === 1 ? viewDeclarationLocation(candidates[0]!) : undefined;
      return location ? { kind: 'target', location } : { kind: 'ambiguous' };
    }
    if (!entry.target) {
      // An element or deployment resolver reports a name with several candidates as unresolved: tell it from none.
      if (GLOBAL_REFERENCE_TYPES[entry.node.$type ?? '']) return { kind: 'none' };
      let root = entry.node;
      while (root.$container) root = root.$container;
      const ambiguous = [this.workspace.ambiguousNames(root as WorkspaceDocumentAst), this.deployments.ambiguousNames()];
      return referencePath(entry).split('.').some((name) => ambiguous.some((names) => names.has(name)))
        ? { kind: 'ambiguous' }
        : { kind: 'none' };
    }
    const location = this.physicalBinding(entry, false)?.at(-1);
    return location ? { kind: 'target', location } : { kind: 'ambiguous' };
  }

  deploymentTargetBinding({ deployment, element }: { deployment: string; element?: string }): readonly DeclarationLocation[] | undefined {
    const locations: DeclarationLocation[] = [];
    const segments = deployment.split('.');
    for (let length = 1; length <= segments.length; length++) {
      const location = this.deploymentName(segments.slice(0, length).join('.'));
      if (!location) return undefined;
      locations.push(location);
    }
    if (element === undefined) return locations;
    const logical = this.workspace.declarationName(element);
    if (!logical) return undefined;
    if (splitImportedFqn(element)) {
      const [instance] = this.deployments.declarations(deployment);
      const ast = instance && this.deployments.documents[instance.document]?.ast;
      const imported = ast && this.workspace.importForIdentity(ast, element);
      if (!imported) return undefined;
      locations.push({ file: imported.address.file, range: imported.range });
    }
    return [...locations, logical];
  }

  deploymentEndpointEvidence(entry: CatalogueEntry): DeploymentEvidence | undefined {
    if (entry.role !== 'deployment-relationship-endpoint' || !entry.target || !('deployment' in entry.target)) return undefined;
    const evidence: Array<readonly [string, DeclarationLocation]> = [];
    const written = referencePath(entry).split('.');
    for (let length = 1; length <= written.length; length++) {
      const prefix = written.slice(0, length).join('.');
      const target = this.resolveAt(entry.place, prefix);
      if (!target || !('deployment' in target)) return undefined;
      if (target.element !== undefined) {
        const location = this.workspace.declarationName(target.element);
        if (!location) return undefined;
        evidence.push(['logical:' + target.element, location]);
      } else {
        const selected = this.deploymentResolver.declarationAtEndpoint(writtenAt(entry.node, prefix));
        const location = selected && deploymentDeclarationName(selected);
        if (!selected || selected.id !== target.deployment || !location) return undefined;
        evidence.push(['lexical:' + selected.id, location]);
      }
    }
    const path = entry.target.deployment.split('.');
    for (let length = 1; length <= path.length; length++) {
      const id = path.slice(0, length).join('.');
      const candidates = this.deployments.declarations(id);
      if (candidates.length === 0) return undefined;
      for (const candidate of candidates) {
        const name = deploymentDeclarationName(candidate);
        if (!name) return undefined;
        evidence.push([candidate.type + ':' + id, name]);
        if (candidate.type !== 'instance') continue;
        const reference = candidate.node['target'] as { $cstNode?: CstNode } | undefined;
        const authored = nameLocation(candidate.file, reference?.$cstNode);
        const element = this.deploymentResolver.instanceElement(candidate.node);
        const declaration = element && this.workspace.declarationName(element);
        if (!authored || !element || !declaration) return undefined;
        evidence.push(['instance-of:' + element, authored], ['logical:' + element, declaration]);
        if (splitImportedFqn(element)) {
          const ast = this.deployments.documents[candidate.document]?.ast;
          const imported = ast && this.workspace.importForIdentity(ast, element);
          if (!imported) return undefined;
          evidence.push(['import:' + element, { file: imported.address.file, range: imported.range }]);
        }
      }
    }
    return evidence;
  }

  private deploymentName(id: string): DeclarationLocation | undefined {
    const [declaration, ...others] = this.deployments.declarations(id);
    if (!declaration || others.length > 0) return undefined;
    return deploymentDeclarationName(declaration);
  }

  declarationAt(place: ReferencePlace, text: string, target: CatalogueTarget): CatalogueEntry['declaration'] {
    const { node } = place;
    if ('view' in target) {
      const role = node.$type === 'ViewRef' ? 'any' : node.$type === 'DynamicViewRef' ? 'dynamic' : 'element';
      const view = this.viewResolver.uniqueViewDeclaration(target.view, role);
      const name = GrammarUtils.findNodeForProperty(view?.node.$cstNode as CstNode | undefined, 'name');
      return view?.file !== undefined && name ? {
        file: view.file,
        range: { offset: name.offset, end: name.end, line: name.range.start.line, column: name.range.start.character },
      } : undefined;
    }
    const logical = 'model' in target ? target.model : 'deployment' in target ? target.element : undefined;
    if (logical === undefined) return undefined;
    if (node.$type === 'FqnRef' && contextOf(node, this.declarations).block === 'Model') {
      const binding = this.documentResolver(place.document).resolveInModelBinding(text, node.$container ?? {});
      return binding?.fqn === logical ? this.workspace.declarationName(logical, binding.node) : undefined;
    }
    return this.workspace.declarationName(logical);
  }

  resolveAt(place: ReferencePlace, text: string): CatalogueTarget | undefined {
    const node = place.node;
    switch (node.$type) {
      case 'Imported':
        return model(this.workspace.rootElement(text));
      case 'ElementViewRef':
        return view(this.viewResolver.resolveViewText(text, 'element'));
      case 'ViewRef':
        return view(this.viewResolver.resolveViewText(text, 'any'));
      case 'DynamicViewRef':
        return view(this.viewResolver.resolveViewText(text, 'dynamic'));
      case 'StrictFqnRef':
        return deployment(this.deploymentResolver.resolveStrictText(text));
      case 'StrictFqnElementRef':
        return model(this.workspace.has(text) ? text : undefined);
    }
    const globalReference = GLOBAL_REFERENCE_TYPES[node.$type ?? ''];
    if (globalReference) {
      const place = globalPlace(node, contextOf(node, this.declarations), this.blocks);
      return globalTarget(this.viewResolver, globalReference.kind, place, text);
    }
    // A topmost `FqnRef`: the text is written in its stead, in the same containers.
    const written = writtenAt(node, text);
    const context = contextOf(node, this.declarations);
    if (context.view) {
      const declaration = context.view;
      if (declaration.type === 'deployment') return this.viewResolver.resolveDeploymentRef(written);
      if (node.$container?.$type === 'ElementRef' && node.$container.$container === declaration.node) {
        return model(this.viewResolver.resolveOfText(declaration, text));
      }
      return model(this.viewResolver.resolveElementText(declaration, text));
    }
    switch (context.block) {
      case 'Globals':
      case 'ModelViews':
        return node.$container && this.viewResolver.resolveGlobalScopeText(text, node.$container);
      case 'ModelDeployments': {
        const instance = node.$container?.$type === 'ElementRef' ? node.$container.$container : undefined;
        if (instance?.$type === 'DeployedInstance') {
          return model(this.deploymentResolver.resolveElementText(text, instance as DeploymentAstNode));
        }
        return this.deploymentResolver.resolveReference(written);
      }
      case 'Model':
        return model(this.documentResolver(place.document).resolveInModel(text, node.$container ?? {}));
    }
    return undefined;
  }

  instanceElement(id: string): string | undefined {
    const declaration = this.deployments.declarations(id)[0];
    return declaration?.type === 'instance' ? this.deploymentResolver.instanceElement(declaration.node) : undefined;
  }

  private documentResolver(document: number): DocumentReferenceResolver {
    let resolver = this.documentResolvers.get(document);
    if (!resolver) {
      resolver = new DocumentReferenceResolver(this.views.documents[document]!.ast, this.workspace);
      this.documentResolvers.set(document, resolver);
    }
    return resolver;
  }
}

function deploymentDeclarationName(declaration: DeploymentDeclaration): DeclarationLocation | undefined {
  const name = GrammarUtils.findNodeForProperty(declaration.node.$cstNode as CstNode | undefined, 'name');
  const target = declaration.node['target'] as { modelElement?: { value?: { $refNode?: CstNode } } } | undefined;
  return nameLocation(declaration.file, name ?? target?.modelElement?.value?.$refNode);
}

function nameLocation(file: string | undefined, name: CstNode | undefined): DeclarationLocation | undefined {
  return file !== undefined && name ? {
    file,
    range: { offset: name.offset, end: name.end, line: name.range.start.line, column: name.range.start.character },
  } : undefined;
}

/**
 * The `FqnRef` chain of `text` (`a.b.c`) standing where `node` is written:
 * its topmost link has `node`'s container, each link contains its parent,
 * as in a parsed chain.
 */
function writtenAt(node: ViewAstNode, text: string): ViewAstNode {
  let chain: ViewAstNode | undefined;
  for (const segment of text.split('.')) {
    const link: ViewAstNode = { $type: 'FqnRef', value: { $refText: segment }, ...(chain && { parent: chain }) };
    if (chain) chain.$container = link;
    chain = link;
  }
  chain!.$container = node.$container;
  return chain!;
}

function model(fqn: string | undefined): CatalogueTarget | undefined {
  return fqn === undefined ? undefined : { model: fqn };
}

/** The place a reference to a global definition is written at: its view, else the `views` block whose shared styles hold it. */
function globalPlace(
  node: ViewAstNode,
  context: ReferenceContext,
  blocks: ReadonlyMap<object, ViewsBlockEntry>,
): ViewDeclaration | ViewsBlockEntry | undefined {
  return context.view ?? (node.$container ? blocks.get(node.$container) : undefined);
}

/** GR of a reference of `kind` to `name` written at `place`, as a catalogue target. */
function globalTarget(
  resolver: ViewReferenceResolver,
  kind: GlobalReferenceKind,
  place: ViewDeclaration | ViewsBlockEntry | undefined,
  name: string,
): CatalogueTarget | undefined {
  const definition = place && resolver.resolveGlobalReference(place, kind, name);
  return definition && { global: { namespace: GLOBAL_NAMESPACE[definition.type], name: definition.name } };
}

/** Where a reference sits, from its AST containers. */
interface ReferenceContext {
  /** The top-level block it is written in (`Model`, `ModelDeployments`, `ModelViews`, `Globals`, `ImportsFromPoject`, …) */
  block: string | undefined;
  view: ViewDeclaration | undefined;
  /** It lies at an unmodelled place */
  unmodelled: boolean;
  /** The unmodelled place is a `global` block or an import */
  global: boolean;
  statementClass: StatementClass | undefined;
  containers: ViewAstNode[];
}

/**
 * Whether `node` opens an unmodelled place — the unmodelled boundary of
 * lc4m-15.30: a `SubflowStep` whose kind is not `par` or `parallel`, an
 * `AltSteps`, a `TryBlock`, `CatchBlock` or `FinallyBlock`, a `Globals`
 * block or an `ImportsFromPoject`. Typed recovered occurrences inside
 * a flow are handled by the written-step index.
 */
export function isUnmodelledPlace(node: { $type?: string; [k: string]: unknown }): boolean {
  const type = node.$type ?? '';
  return (type === 'SubflowStep' && !MODELLED_FLOWS.has(String(node['kind']))) || UNMODELLED_TYPES.has(type);
}

/** The context of the reference `node`: one walk up its containers. */
function contextOf(node: ViewAstNode, declarations: ReadonlyMap<object, ViewDeclaration>): ReferenceContext {
  const context: ReferenceContext = {
    block: undefined,
    view: undefined,
    unmodelled: false,
    global: false,
    statementClass: undefined,
    containers: [],
  };
  let inStep = false;
  let inRule = false;
  let inBody = false;
  if (Object.hasOwn(GLOBAL_REFERENCE_TYPES, node.$type ?? '')) {
    // A reference to a global definition is a rule of its own.
    context.containers.push(node);
    inRule = true;
  }
  for (let child = node, up = node.$container; up; child = up, up = up.$container) {
    const type = up.$type ?? '';
    if (isUnmodelledPlace(up)) {
      context.unmodelled = true;
      if (type === 'ImportsFromPoject') context.global = true;
    }
    if (ITEM_LISTS.has(type) && up['value'] === child) context.containers.push(child);
    if (Object.hasOwn(RULE_ROLES, type) || type === 'ViewRuleGroup') {
      context.containers.push(up);
      inRule = true;
    }
    if (GLOBAL_DEFINITIONS.has(type) && type !== 'GlobalStyle') context.containers.push(up);
    if (
      ((type === 'Step' || type === 'StepSeries') && up.$container?.$type !== 'StepSeries') ||
      (type === 'SubflowStep' && MODELLED_FLOWS.has(String(up['kind'])))
    ) {
      context.containers.push(up);
      inStep = true;
    }
    if (type.endsWith('ViewBody')) inBody = true;
    const declaration = declarations.get(up);
    if (declaration) context.view ??= declaration;
    if (up.$container !== undefined && up.$container.$container === undefined) context.block = type;
  }
  if (context.unmodelled) context.statementClass = context.block === 'ImportsFromPoject' ? undefined : 'opaque';
  else if (inStep) context.statementClass = 'step';
  else if (inRule) context.statementClass = 'rule';
  else if (inBody) context.statementClass = 'property';
  if (context.statementClass === undefined || context.unmodelled) context.containers = [];
  return context;
}

/** The FR-001 role of a reference at a modelled place, from its containers. */
function modelledRole(node: ViewAstNode): CatalogueRole {
  switch (node.$type) {
    case 'StrictFqnRef':
      return 'extend-node-target';
    case 'StrictFqnElementRef':
      return 'extend-element-target';
    case 'ElementViewRef':
      return 'view-extends';
    case 'ViewRef':
    case 'DynamicViewRef':
      return 'navigate-to';
    case 'Imported':
      return 'global-or-import';
  }
  if (Object.hasOwn(GLOBAL_REFERENCE_TYPES, node.$type ?? '')) return 'global-reference';
  const container = node.$container;
  switch (container?.$type) {
    case 'Relation':
      return 'relationship-endpoint';
    case 'ExtendRelation':
      return 'extend-relationship-endpoint';
    case 'DeploymentRelation':
      return 'deployment-relationship-endpoint';
    case 'ElementRef': {
      const owner = container.$container?.$type ?? '';
      if (owner === 'DeployedInstance') return 'instance-of';
      if (owner === 'ElementView') return 'view-of';
      if (owner === 'Step' || owner === 'StepSeries') return 'step-endpoint';
      break;
    }
    default:
      for (let up = container; up; up = up.$container) {
        if (Object.hasOwn(RULE_ROLES, up.$type ?? '')) return RULE_ROLES[up.$type!]!;
      }
  }
  throw new Error(`Internal error: no reference role for '${resolveFqnRef(node)}' in a ${container?.$type ?? 'document'}`);
}

/** What the reference `node` is, for messages. */
function describe(node: ViewAstNode, context: ReferenceContext): string {
  const container = node.$container;
  const side = container?.['source'] === node ? 'source' : 'target';
  switch (node.$type) {
    case 'Imported':
      return 'import';
    case 'StrictFqnRef':
      return 'deployment extend target';
    case 'StrictFqnElementRef':
      return 'extend target';
    case 'ElementViewRef':
      return 'view extends';
    case 'ViewRuleGlobalPredicateRef':
    case 'DynamicViewGlobalPredicateRef':
      return 'global predicate reference';
    case 'ViewRuleGlobalStyle':
      return 'global style reference';
    case 'ViewRef':
      return 'element with navigateTo';
    case 'DynamicViewRef':
      for (let up = container; up; up = up.$container) {
        switch (up.$type) {
          case 'Step':
          case 'StepSeries':
            return 'step navigateTo';
          case 'RelationExprWith':
            return 'relation with navigateTo';
          case 'DeploymentRelation':
            return 'deployment relationship navigateTo';
          case 'Relation':
            return 'relationship navigateTo';
        }
      }
      return 'navigateTo';
  }
  switch (container?.$type) {
    case 'Relation':
      return `relationship ${side}`;
    case 'ExtendRelation':
      return `extend relationship ${side}`;
    case 'DeploymentRelation':
      return `deployment relationship ${side}`;
  }
  if (context.block === 'Globals') return 'global reference';
  if (context.view?.type === 'deployment') return 'deployment view reference';
  if (context.view) {
    if (container?.$type === 'ElementRef' && container.$container === context.view.node) return 'view target';
    return isInStep(node) ? 'view step endpoint' : 'view rule reference';
  }
  if (container?.$type === 'ElementRef') return 'instanceOf target';
  if (context.block === 'ModelViews') return 'views style target';
  return 'reference';
}

/** Whether `node` is written in a dynamic step (a step endpoint, in an opaque block too). */
function isInStep(node: ViewAstNode): boolean {
  for (let up = node.$container; up; up = up.$container) {
    if (up.$type === 'Step' || up.$type === 'StepSeries') return true;
  }
  return false;
}

/** The written form of a reference node, or undefined when `node` is not one (or not topmost). */
function readReference(node: ViewAstNode): { text: string; cst: NonNullable<ViewAstNode['$cstNode']> } | undefined {
  const type = node.$type ?? '';
  if (type === 'FqnRef' || type === 'StrictFqnRef' || type === 'StrictFqnElementRef') {
    if (node.$container?.$type === type || !node.$cstNode) return undefined;
    return { text: node.$cstNode.text ?? resolveFqnRef(node), cst: node.$cstNode };
  }
  if (VIEW_REFERENCE_TYPES.has(type)) {
    const text = (node['view'] as { $refText?: string } | undefined)?.$refText;
    return text === undefined || !node.$cstNode ? undefined : { text, cst: node.$cstNode };
  }
  if (type === 'Imported') {
    const imported = node['imported'] as { $refText?: string; $refNode?: ViewAstNode['$cstNode'] } | undefined;
    return imported?.$refText === undefined || !imported.$refNode ? undefined : { text: imported.$refText, cst: imported.$refNode };
  }
  const globalReference = GLOBAL_REFERENCE_TYPES[type];
  if (globalReference) {
    const ref = node[globalReference.property] as { $refText?: string; $refNode?: ViewAstNode['$cstNode'] } | undefined;
    return ref?.$refText === undefined || !ref.$refNode ? undefined : { text: ref.$refText, cst: ref.$refNode };
  }
  return undefined;
}

/**
 * Visit `node` and the AST nodes below it in property order; `visit`
 * returning false skips the children of the visited node.
 */
function walk(node: ViewAstNode, visit: (node: ViewAstNode) => boolean): void {
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('$')) continue;
    for (const child of Array.isArray(value) ? value : [value]) {
      if (!child || typeof child !== 'object' || '$refText' in child || typeof (child as ViewAstNode).$type !== 'string') continue;
      if (visit(child as ViewAstNode)) walk(child as ViewAstNode, visit);
    }
  }
}

function view(id: string | undefined): CatalogueTarget | undefined {
  return id === undefined ? undefined : { view: id };
}

function deployment(id: string | undefined): CatalogueTarget | undefined {
  return id === undefined ? undefined : { deployment: id };
}

function inSubtree(fqn: string, root: string): boolean {
  return fqn === root || fqn.startsWith(`${root}.`);
}

