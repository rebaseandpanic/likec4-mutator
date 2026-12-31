/**
 * Resolution of the references written in views, mirroring LikeC4 1.60.0's
 * view scoping (language-server `LikeC4ScopeProvider`,
 * `genScopeForParentlessFqnRef` / `genScopeElementView`), and the
 * step-contribution predicate {@link contributesSteps}.
 *
 *  - Element references in element and dynamic views see elements only: a
 *    parentless name is looked up in the view's frame (element views: X of
 *    `view … of X`, else the `of` element of the `extends` parent chain;
 *    dynamic views: none), then among the names unique across the
 *    document's model blocks, then among the root elements of the project
 *    and finally that document's imported roots (see `DocumentReferenceResolver`).
 *    The scopes of each document are
 *    prepared once per resolver: a resolver is bound to one generation of
 *    the indices and is replaced when they are rebuilt.
 *  - References in deployment views resolve to deployment nodes and
 *    instances first, then to elements (`DeploymentResolver`).
 *  - View references are typed by role: `navigateTo` of an element `with`
 *    accepts any view, of a relation `with` or a step only a dynamic view,
 *    `extends` only an element view.
 *  - Tags, element kinds, deployment node kinds and relationship kinds
 *    resolve against the specifications of the workspace.
 *  - `global predicate` / `global style` names resolve project-wide to a
 *    definition of the type the place accepts (GR of `GlobalsIndex`).
 */
import { DeploymentResolver, type LinkedTarget } from './deployment-resolver.js';
import type { DeploymentIndex } from './deployment-index.js';
import { resolveFqnRef } from './fqn.js';
import { GlobalsIndex, type GlobalDefinition, type GlobalReferenceKind, type GlobalReferencePlace } from './globals-index.js';
import type { ViewAstNode, ViewDeclaration, ViewIndex, ViewStepParent, ViewStepStatementEntry, ViewsBlockEntry } from './view-index.js';
import type { ViewType } from './types.js';
import { DocumentReferenceResolver, type WorkspaceIndex } from './workspace-index.js';

/** The view types a view reference accepts, by where it is written. */
export type ViewTargetRole =
  /** `navigateTo` of an element predicate's `with`: any view */
  | 'any'
  /** `navigateTo` of a relation predicate's `with` or of a step: a dynamic view */
  | 'dynamic'
  /** `extends`: an element view */
  | 'element';

const TARGET_TYPES: Readonly<Record<ViewTargetRole, ReadonlySet<string>>> = {
  any: new Set(['element', 'dynamic', 'deployment']),
  dynamic: new Set(['dynamic']),
  element: new Set(['element']),
};

/**
 * The body of a view that is about to be added: the references of its
 * rules resolve as in the body of a declared view of `type` in the
 * document at position `document` of LikeC4's document order, with the
 * element `frame` (the `of` element, or that of the `extends` parent).
 */
export interface NewViewBody {
  readonly type: ViewType;
  readonly document: number;
  readonly frame?: string;
}

/** Where the references of a view rule are written: a declared view's body, or a new view's. */
export type ViewBodyPlace = ViewDeclaration | NewViewBody;

/** Whether `place` is a declared view (not a new one). */
function isDeclaration(place: ViewBodyPlace): place is ViewDeclaration {
  return 'node' in place;
}

/** Resolves the references written in the views of a workspace. */
export class ViewReferenceResolver {
  private readonly deploymentResolver: DeploymentResolver;
  private readonly frames = new Map<ViewDeclaration, string | undefined>();
  /** Prepared scopes of each document, by position in document order */
  private readonly documentResolvers = new Map<number, DocumentReferenceResolver>();
  private readonly elementCache = new Map<string, { fqn: string; spelling: string } | undefined>();
  private readonly globals: GlobalsIndex;
  private readonly stepContributions = new WeakMap<ViewDeclaration, StepContribution>();

  stepContribution(view: ViewDeclaration): StepContribution {
    let projection = this.stepContributions.get(view);
    if (!projection) {
      projection = new StepContribution(view, this);
      this.stepContributions.set(view, projection);
    }
    return projection;
  }

  /**
   * @param workspace   - Element index of the workspace
   * @param deployments - Deployment index of the same documents
   * @param views       - View index of the same documents
   * @param globals     - Globals index of the same documents (built from the view index's documents when omitted)
   */
  constructor(
    private readonly workspace: WorkspaceIndex,
    deployments: DeploymentIndex,
    private readonly views: ViewIndex,
    globals?: GlobalsIndex,
  ) {
    this.deploymentResolver = new DeploymentResolver(deployments, workspace);
    this.globals = globals ?? new GlobalsIndex(
      views.documents.map(({ file, ast }) => file === undefined ? ast : { file, ast }),
      workspace.fileKey,
    );
  }

  /**
   * The element of `view … of X`, resolved in the view's document as
   * LikeC4 links it (outside the body: no frame); undefined when the view
   * has no `of` or it does not resolve.
   */
  viewOf(view: ViewDeclaration): string | undefined {
    const ref = (view.node.viewOf as { modelElement?: unknown } | undefined)?.modelElement;
    if (!ref) return undefined;
    return this.documentResolver(view.document).resolve(resolveFqnRef(ref), 'views');
  }

  /**
   * The element of `view … of X` as LikeC4's parser sets the view's
   * `viewOf` ({@link DocumentReferenceResolver.linkViewOf}): undefined when
   * the view has no `of`, a segment of it has no text, or it does not link.
   */
  linkedViewOf(view: ViewDeclaration): string | undefined {
    const ref = (view.node.viewOf as { modelElement?: Parameters<DocumentReferenceResolver['linkViewOf']>[0] } | undefined)?.modelElement;
    return this.documentResolver(view.document).linkViewOf(ref);
  }

  /**
   * The element a reference written as `text` in the `of` of `view` links
   * to, as {@link viewOf} links the written one; undefined when it does not
   * resolve.
   */
  resolveOfText(view: ViewDeclaration, text: string): string | undefined {
    return this.documentResolver(view.document).resolveInput(text, 'views')?.fqn;
  }

  /** The view id written after `extends`; undefined when none. */
  extendsText(view: ViewDeclaration): string | undefined {
    return (view.node.extends as { view?: { $refText?: string } } | undefined)?.view?.$refText;
  }

  /**
   * The element view declaration for the written `extends` id. Import
   * addition verification takes the last match, as LikeC4's MapScope does.
   */
  extendsParent(view: ViewDeclaration): ViewDeclaration | undefined {
    const text = this.extendsText(view);
    if (text === undefined) return undefined;
    const candidates = this.views.declarationsOf(text);
    const isElementView = (d: ViewDeclaration) => d.type === 'element';
    return this.workspace.nativeImportAdditionScopes ? candidates.filter(isElementView).at(-1) : candidates.find(isElementView);
  }

  /**
   * The element whose scope the body of an element view adds: its `of`
   * element, else that of its `extends` parent, recursively; undefined for
   * dynamic and deployment views, for views without either, and for an
   * `extends` cycle.
   */
  frame(view: ViewDeclaration): string | undefined {
    if (this.frames.has(view)) return this.frames.get(view);
    this.frames.set(view, undefined); // an `extends` cycle ends with no frame
    let frame: string | undefined;
    if (view.type === 'element') {
      if (view.node.viewOf) frame = this.viewOf(view);
      else {
        const parent = this.extendsParent(view);
        frame = parent ? this.frame(parent) : undefined;
      }
    }
    this.frames.set(view, frame);
    return frame;
  }

  /**
   * The element FQN an element reference written as `text` in the body of
   * the element or dynamic view `view` links to; undefined when it does not
   * resolve (unknown or ambiguous name).
   */
  resolveElementText(view: ViewBodyPlace, text: string): string | undefined {
    return this.resolveElementInput(view, text)?.fqn;
  }

  /** Resolve a typed element reference and return the spelling to write at this site. */
  resolveElementInput(view: ViewBodyPlace, text: string): { fqn: string; spelling: string } | undefined {
    const frame = isDeclaration(view) ? this.frame(view) : view.frame;
    const key = `${view.document}\u0000${frame ?? ''}\u0000${text}`;
    if (this.elementCache.has(key)) return this.elementCache.get(key);
    const resolved = this.documentResolver(view.document).resolveInput(text, { view: frame === undefined ? {} : { frame } });
    this.elementCache.set(key, resolved);
    return resolved;
  }

  /** The element FQN a parsed `FqnRef` in the body of the element or dynamic view `view` links to. */
  resolveElementRef(view: ViewDeclaration, ref: unknown): string | undefined {
    const text = resolveFqnRef(ref);
    return text === '' ? undefined : this.resolveElementText(view, text);
  }

  /**
   * What a reference written as `text` in the body of the deployment view
   * `view` links to: a node or instance, or an element (a model
   * reference); undefined when it does not resolve.
   */
  resolveDeploymentText(view: ViewBodyPlace, text: string): LinkedTarget | undefined {
    return this.deploymentResolver.resolveText(text, this.deploymentBody(view));
  }

  /**
   * What a parsed `FqnRef` written in a `views`-block style rule or inside
   * `global { }` links to: a local element, then a deployment node, then
   * an instance, then an import (P5, as LikeC4 scopes them there).
   */
  resolveGlobalScopeRef(ref: unknown): LinkedTarget | undefined {
    return this.deploymentResolver.resolveGlobalReference(ref as Parameters<DeploymentResolver['resolveGlobalReference']>[0]);
  }

  /**
   * What a reference written as `text` in a `views`-block style rule or
   * inside `global { }` links to: `container` is the block (or the
   * document root) it is written in, in the document whose scope applies.
   */
  resolveGlobalScopeText(text: string, container: ViewAstNode): LinkedTarget | undefined {
    return this.deploymentResolver.resolveGlobalText(text, container as Parameters<DeploymentResolver['resolveGlobalText']>[1]);
  }

  /** GR by the kind of place: the definition a reference of `kind` to `name` written at a place of `place` resolves to. */
  resolveGlobalName(kind: GlobalReferenceKind, place: GlobalReferencePlace, name: string): GlobalDefinition | undefined {
    return this.globals.resolve(kind, place, name);
  }

  /** What a parsed `FqnRef` in the body of a deployment view links to. */
  resolveDeploymentRef(ref: unknown): LinkedTarget | undefined {
    return this.deploymentResolver.resolveReference(ref as Parameters<DeploymentResolver['resolveReference']>[0]);
  }

  /**
   * The view id a view reference written as `text` links to when the
   * reference accepts the view types of `role`: some declaration of that
   * id has one of them; undefined otherwise.
   */
  resolveViewText(text: string, role: ViewTargetRole): string | undefined {
    return this.views.declarationsOf(text).some((d) => TARGET_TYPES[role].has(d.type)) ? text : undefined;
  }

  /** Physical declaration when only one of the named views can be the target. */
  uniqueViewDeclaration(text: string, role: ViewTargetRole): ViewDeclaration | undefined {
    const candidates = this.viewCandidates(text, role);
    return candidates.length === 1 ? candidates[0] : undefined;
  }

  /** The authored declarations of the view id `text` whose type a reference of `role` accepts (lc4m-59 P1). */
  viewCandidates(text: string, role: ViewTargetRole): readonly ViewDeclaration[] {
    return this.views.declarationsOf(text).filter((d) => TARGET_TYPES[role].has(d.type));
  }

  /**
   * GR: the global definition a `global predicate` / `global style`
   * reference to `name` written in `place` resolves to — the body of a view
   * (at any depth of its groups) or the shared styles of a `views` block;
   * undefined when no definition of the type the place accepts has the
   * name.
   */
  resolveGlobalReference(place: ViewBodyPlace | ViewsBlockEntry, kind: GlobalReferenceKind, name: string): GlobalDefinition | undefined {
    return this.globals.resolve(kind, 'ordinal' in place ? 'viewsBlock' : place.type, name);
  }

  /** Whether `name` (without `#`) is a tag declared by a specification. */
  isTag(name: string): boolean {
    return this.workspace.hasTag(name);
  }

  /** Whether `name` is a declared element kind (`element.kind = name`). */
  isElementKind(name: string): boolean {
    return this.workspace.elementKind(name) !== undefined;
  }

  /** Whether `name` is a declared element kind or deployment node kind (`where kind is name`). */
  isElementOrDeploymentNodeKind(name: string): boolean {
    return this.isElementKind(name) || this.workspace.deploymentNodeKind(name) !== undefined;
  }

  /** Whether `name` is a declared relationship kind. */
  isRelationshipKind(name: string): boolean {
    return this.workspace.relationshipKind(name) !== undefined;
  }

  /**
   * The body node references of the deployment view `view` are resolved
   * from: the body as parsed, else — for a declaration without a body, or a
   * new view — a body node standing where the written body will be (under
   * the declaration, or under the document root), so that the lookup walks
   * the same containers as LikeC4's.
   */
  private deploymentBody(view: ViewBodyPlace): ViewAstNode {
    if (isDeclaration(view)) return view.body ?? { $type: 'DeploymentViewBody', $container: view.node };
    return { $type: 'DeploymentViewBody', $container: this.views.documents[view.document]!.ast as ViewAstNode };
  }

  /** The prepared scopes of the document at position `document`, built on first use. */
  private documentResolver(document: number): DocumentReferenceResolver {
    let resolver = this.documentResolvers.get(document);
    if (!resolver) {
      resolver = new DocumentReferenceResolver(this.views.documents[document]!.ast, this.workspace);
      this.documentResolvers.set(document, resolver);
    }
    return resolver;
  }
}

/**
 * Whether the step statement `statement` of the dynamic view `view`
 * contributes at least one step to LikeC4's parse of the view (LS:6596-6790):
 *  - a single step: both endpoints resolve (an endpoint that does not
 *    resolve to an element makes the parser throw);
 *  - a chain: every endpoint resolves and the first segment is not
 *    backward (LikeC4 parses a chain after `a <- b` to nothing);
 *  - a `par` / `parallel`, `opt`, `loop` or `break` block: at least one
 *    contributing statement (an empty block fails an invariant);
 *  - `try`: its `try` part contributes;
 *  - `alt`: at least one `if` / `when` / `else` branch contributes;
 *  - a stray `if` / `when` / `else` never contributes.
 * As observed on 1.60.0, a parent-child step and a `par` nested in a `par`
 * are still parsed (and computed) despite their validation errors, and
 * unresolved relationship kinds or `navigateTo` targets do not stop a step
 * from contributing.
 */
export function contributesSteps(
  statement: ViewStepStatementEntry,
  view: ViewDeclaration,
  resolver: ViewReferenceResolver,
): boolean {
  return resolver.stepContribution(view).effective(statement);
}

/** LikeC4's contribution decisions for one written tree and resolution scope. */
export class StepContribution {
  private readonly intrinsicResults = new Map<ViewStepParent, boolean>();
  private readonly effectiveResults = new Map<ViewStepParent, boolean>();

  constructor(private readonly view: ViewDeclaration, private readonly resolver: ViewReferenceResolver) {}

  /** Whether the selected statement or part contributes before considering its enclosing bodies. */
  intrinsic(node: ViewStepParent): boolean {
    const previous = this.intrinsicResults.get(node);
    if (previous !== undefined) return previous;
    const result = this.contributes(node);
    this.intrinsicResults.set(node, result);
    return result;
  }

  /** Whether it survives with all of its ancestors. A whole chain shares the result with its segments. */
  effective(node: ViewStepParent): boolean {
    const previous = this.effectiveResults.get(node);
    if (previous !== undefined) return previous;
    const result = this.intrinsic(node) && (node.parent === undefined || this.effective(node.parent));
    this.effectiveResults.set(node, result);
    return result;
  }

  /** Whether the containing bodies would compute a valid step written here. */
  activeContext(node: ViewStepParent): boolean {
    const parent = node.parent;
    if (!parent) return true;
    const keyword = parent.keyword;
    if ('form' in parent && (keyword === 'if' || keyword === 'when' || keyword === 'else')) return false;
    if (!('form' in parent)) {
      if (parent.parent.keyword === 'alt' && keyword !== 'if' && keyword !== 'when' && keyword !== 'else') return false;
      if ((keyword === 'catch' || keyword === 'finally') && !this.intrinsic(parent.parent)) return false;
    }
    return this.activeContext(parent);
  }

  private contributes(node: ViewStepParent): boolean {
    const any = (statements: readonly ViewStepParent[]) => statements.some((entry) => this.intrinsic(entry));
    if (!('form' in node)) {
      return (node.parent.keyword !== 'alt' || ['if', 'when', 'else'].includes(node.keyword)) && any(node.statements);
    }
    if (node.form === 'step' || node.form === 'chain') return chainContributes(node, this.view, this.resolver);
    if (node.form === 'parallel') return any(node.statements);
    switch (node.keyword) {
      case 'opt':
      case 'loop':
      case 'break':
        return any(node.statements);
      case 'try':
        return node.parts.some((part) => part.keyword === 'try' && this.intrinsic(part));
      case 'alt':
        return any(node.parts);
      default:
        return false;
    }
  }
}

/** Whether a step or chain contributes its steps (see {@link contributesSteps}). */
function chainContributes(statement: ViewStepStatementEntry, view: ViewDeclaration, resolver: ViewReferenceResolver): boolean {
  const [first, ...rest] = statement.segments;
  if (!first) return false;
  const source = resolver.resolveElementRef(view, (first.node.source as ViewAstNode | undefined)?.modelElement);
  const target = resolver.resolveElementRef(view, (first.node.target as ViewAstNode | undefined)?.modelElement);
  if (source === undefined || target === undefined) return false;
  if (rest.length > 0 && first.node.isBackward) return false;
  return rest.every(
    (segment) => resolver.resolveElementRef(view, (segment.node.target as ViewAstNode | undefined)?.modelElement) !== undefined,
  );
}
