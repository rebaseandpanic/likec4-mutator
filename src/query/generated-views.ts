/**
 * P3 (lc4m-59): the views LikeC4 1.60.0 generates for one project, decided
 * synchronously from the parsed sources, so that a write naming a
 * generated id is refused (`generated-view`) and one whose id cannot be
 * classified is refused as `generated-views-unavailable`.  Reads never
 * consult it: they ask LikeC4 (`readGeneratedViews`).
 *
 * It replays what `buildModelData` (`model/builder/buildModel.mjs`) and the
 * import join (`DefaultLikeC4ModelBuilder.unsafeSyncJoinedModelData`,
 * `model/model-builder.mjs`) do with the documents of the project, on the
 * premise that LikeC4's validity filter keeps every node (`isValid` true):
 *
 *  - **Document order.**  The builder sorts the documents of a project by
 *    `compareNaturalHierarchically('/')` over their URI paths; the caller
 *    passes them in that order ({@link flatDocumentOrder} for the flat
 *    loader, `project.files` order for a workspace project).
 *  - **Parsed views V.**  The authored declarations with a body, of every
 *    type; an element view with `extends` also needs a parent name declared
 *    by an element view (`ElementViewRef` resolves element views only:
 *    otherwise the `extends` invariant of `ViewsParser.parseElementView`
 *    drops it).  Duplicates, reserved words and an unresolved `of` stay.
 *  - **Surviving elements E.**  Per document, the elements in the order
 *    `streamModel` visits them, kept when their kind is declared
 *    (`toModelElement`), then `sortParentsFirst`, dropping an element whose
 *    parent was not kept, as the builder's reducer over a plain object.
 *  - **Generated set G.**  `index` when no view of V has that id; with
 *    `implicitViews: true`, `__` + the FQN with `.` as `_` for each element
 *    of E that is not global nor the `of` of an element view of V, unless
 *    the id is already taken (by V, `index` or an earlier element).
 *
 * **Throw points (audit of 1.60.0).**  A throw in `buildModelData` makes
 * `unsafeSyncParseModelData` return `null`, and a throw in the join escapes
 * `unsafeSyncJoinedModelData`: either way LikeC4 generates no view for the
 * project.  The mirrored ones:
 *
 *  1. **Colour** — `buildModelData` calls `computeColorValues` on each
 *     effective custom colour: per document, the first declaration of each
 *     name whose literal `parseColorLiteral` renders (a name `in` a plain
 *     object counts as declared), later documents overwriting earlier ones.
 *  2. **Join** — `structuredClone` of the requested imported elements throws
 *     `DataCloneError` when one of them carries a function: an applied
 *     `extend` of a requested element (the imported FQN or a descendant)
 *     whose metadata has a key naming a function of `Object.prototype`
 *     (`toString`, `constructor`, …): `MergedExtends.mergeMetadata` reads
 *     the inherited function as an existing value and merges it into the
 *     element.  `__proto__` names no function and does not throw.  A
 *     provider whose own build throws (colour) contributes nothing.
 *
 * Audited and not reachable: `toModelElement`, `toDeploymentElement` (their
 * own `try`), `FqnRef.flatten` and `relationFingerprint` of relations
 * (parsed references are always `FqnRef`s), `MergedExtends` (merges, never
 * throws), `assignTagColors` and kind style colours (not computed while
 * building), `resolveRulesExtendedViews` (warns on a missing parent or a
 * cycle and drops the view), the join of relations and of deployment
 * elements (not cloned), and the metadata of an element's own declaration
 * (an own property, cloneable).
 *
 * **Unprovable.**  The id is not classified when an input of G or of a
 * throw point lies in text the parser could not recover: a name there that
 * equals the id, or for an `__` id one that equals a run of its
 * `_`-separated parts (an element name); a `color` or `import` keyword
 * there (the colour and join inputs), or for an `__` id an `element`
 * keyword (element kinds); any unrecovered text in a provider of the
 * join; and, for an `__` id, a parent lookup that may diverge from the
 * builder's (see {@link survivingElements}).  A throw while parsing one view other than the body and `extends`
 * invariants is not detected (plan limit, ОСТ-3-2).
 */
import { computeColorValues } from '@likec4/core/styles';
import { compareNaturalHierarchically, sortParentsFirst } from '@likec4/core/utils';
import { readContribution } from './extend-merge.js';
import { forEachElementDeclaration, readStrictFqnRef } from './fqn.js';
import type { UnmodelledName } from './unmodelled.js';
import type { ViewDeclaration, ViewIndex } from './view-index.js';
import type { WorkspaceIndex } from './workspace-index.js';

/** How LikeC4 treats one view id that no authored declaration holds. */
export type GeneratedViewClass = 'generated' | 'unprovable' | 'not-generated';

/** Structural view of an AST node of the standalone parse. */
interface AstNode {
  $type?: string;
  [property: string]: unknown;
}

/** One project as the builder reads it. */
export interface GeneratedViewsSource {
  /** Root ASTs of its documents, in LikeC4's document order */
  readonly documents: readonly unknown[];
  /** Element index of the same documents (element kinds) */
  readonly workspace: WorkspaceIndex;
}

/** The selected project, whose generated set is decided. */
export interface GeneratedViewsSelected extends GeneratedViewsSource {
  readonly views: ViewIndex;
  /** The element of `view … of X` as LikeC4 links it; undefined when unresolved */
  readonly viewOf: (view: ViewDeclaration) => string | undefined;
  /** The project's `implicitViews` setting is `true` */
  readonly implicitViews: boolean;
  /** Unmodelled-name inventory of its documents (only unrecovered names are used) */
  readonly inventory: readonly UnmodelledName[];
}

/** A provider project the selected one imports from. */
export interface GeneratedViewsProvider extends GeneratedViewsSource {
  /** The provider FQNs the selected project's imports resolve to */
  readonly requested: readonly string[];
  /** Some text of its documents could not be recovered by the parser */
  readonly unrecovered: boolean;
}

/** The document order of the flat loader: each `/`-separated segment prefixed with `_`, compared naturally. */
export function flatDocumentOrder<T>(files: Iterable<readonly [string, T]>): Array<[string, T]> {
  const compare = compareNaturalHierarchically('/');
  const path = (name: string): string => name.split('/').map((segment) => `_${segment}`).join('/');
  return [...files].map(([file, value]): [string, T] => [file, value]).sort(([a], [b]) => compare(path(a), path(b)));
}

/** P3 over one state of a project: built once, asked per id. */
export class GeneratedViewProjection {
  private readonly unrecovered: ReadonlySet<string>;
  private readonly unprovableAll: boolean;
  private readonly generated: ReadonlySet<string>;
  private readonly elementsUncertain: boolean;

  constructor(selected: GeneratedViewsSelected, providers: readonly GeneratedViewsProvider[]) {
    this.unrecovered = new Set(selected.inventory
      .filter((name) => name.place === 'unrecovered')
      .flatMap((name) => name.segments.map((segment) => segment.name)));
    const elements = survivingElements(selected);
    this.elementsUncertain = elements.uncertain;
    this.unprovableAll = this.unrecovered.has('color') || this.unrecovered.has('import') ||
      providers.some((provider) => provider.requested.length > 0 && provider.unrecovered) ||
      colourThrows(selected.documents) || joinThrows(providers);
    this.generated = generatedSet(selected, elements.fqns);
  }

  /** How LikeC4 treats `id`, which no authored declaration of the project holds. */
  classify(id: string): GeneratedViewClass {
    if (this.unprovableAll || this.unrecovered.has(id)) return 'unprovable';
    if (id.startsWith('__')) {
      if (this.elementsUncertain || this.unrecovered.has('element')) return 'unprovable';
      if (elementNameRuns(id.slice(2)).some((name) => this.unrecovered.has(name))) return 'unprovable';
    }
    return this.generated.has(id) ? 'generated' : 'not-generated';
  }
}

/** Every run of consecutive `_`-separated parts of `text`, joined by `_`: the names an element segment can have. */
function elementNameRuns(text: string): string[] {
  const parts = text.split('_');
  const runs: string[] = [];
  for (let start = 0; start < parts.length; start++) {
    for (let end = start + 1; end <= parts.length; end++) {
      const run = parts.slice(start, end).join('_');
      if (run !== '') runs.push(run);
    }
  }
  return runs;
}

/** G: the ids LikeC4 generates, given the surviving elements in builder order. */
function generatedSet(selected: GeneratedViewsSelected, elements: readonly string[]): Set<string> {
  const taken = new Set<string>();
  const explicit = new Set<string>();
  for (const view of parsedViews(selected.views)) {
    if (view.id !== undefined) taken.add(view.id);
    if (view.type === 'element' && view.node.viewOf) {
      const target = selected.viewOf(view);
      if (target) explicit.add(target);
    }
  }
  const generated = new Set<string>();
  if (selected.documents.length > 0 && !taken.has('index')) {
    generated.add('index');
    taken.add('index');
  }
  if (!selected.implicitViews) return generated;
  for (const fqn of elements) {
    // `isGlobalFqn`: an FQN of another project starts with `@`.
    if (explicit.has(fqn) || fqn.startsWith('@')) continue;
    const id = `__${fqn.replaceAll('.', '_')}`;
    if (taken.has(id)) continue;
    taken.add(id);
    generated.add(id);
  }
  return generated;
}

/** V: the authored declarations that survive LikeC4's view parsing. */
function parsedViews(views: ViewIndex): ViewDeclaration[] {
  return views.declarations().filter((view) => {
    if (view.body === undefined) return false;
    if (view.type !== 'element' || !('extends' in view.node) || view.node.extends === undefined) return true;
    const parent = (view.node.extends as { view?: { $refText?: string } }).view?.$refText;
    return parent !== undefined && views.declarationsOf(parent).some((declaration) => declaration.type === 'element');
  });
}

/** The properties a model element of the builder can have (`toModelElement`, `applyExtended`). */
const ELEMENT_PROPERTIES: ReadonlySet<string> = new Set([
  'kind', 'title', 'description', 'technology', 'summary', 'tags', 'links', 'metadata', 'notation', 'style',
]);

/** The nodes of a document's models in the order `streamModel` visits them (relations left out). */
function modelNodes(document: unknown): AstNode[] {
  const queue = ((document as { models?: Array<{ elements?: AstNode[] }> }).models ?? []).flatMap((model) => model.elements ?? []);
  const visited: AstNode[] = [];
  for (let node = queue.shift(); node; node = queue.shift()) {
    if (node.$type === 'Relation' || node.$type === 'ExtendRelation') continue;
    const children = (node['body'] as { elements?: AstNode[] } | undefined)?.elements ?? [];
    queue.push(...children);
    visited.push(node);
  }
  return visited;
}

/**
 * E: the FQNs of the elements the builder keeps, in the order of
 * `keys(elements)`.  The builder reduces them into a plain object, and so
 * does this: a root element named `__proto__` becomes the object's
 * prototype and leaves the keys, and a parent is looked up through the
 * prototype chain.  The builder's prototype is then its element object,
 * whose properties this one has not: `uncertain` when a parent lookup
 * after that names one of those properties.
 */
function survivingElements(source: GeneratedViewsSource): { fqns: string[]; uncertain: boolean } {
  const parsed: Array<{ id: string }> = [];
  for (const document of source.documents) {
    const fqns = new Map<unknown, string>();
    forEachElementDeclaration(document, (node, fqn) => fqns.set(node, fqn));
    for (const node of modelNodes(document)) {
      if (node.$type !== 'Element') continue;
      const fqn = fqns.get(node);
      const kind = (node['kind'] as { $refText?: string } | undefined)?.$refText;
      if (fqn !== undefined && kind !== undefined && source.workspace.elementKind(kind) !== undefined) parsed.push({ id: fqn });
    }
  }
  // The builder's reducer: a plain object, so a parent is found with the same lookups.
  const kept: Record<string, { id: string }> = {};
  let prototype = false;
  let uncertain = false;
  for (const element of sortParentsFirst(parsed)) {
    const dot = element.id.lastIndexOf('.');
    const parent = dot === -1 ? undefined : element.id.slice(0, dot);
    if (parent && prototype && !Object.hasOwn(kept, parent) && ELEMENT_PROPERTIES.has(parent)) uncertain = true;
    if (parent && (kept[parent] === undefined || kept[parent] === null)) continue;
    if (element.id === '__proto__') prototype = true;
    kept[element.id] = element;
  }
  return { fqns: Object.keys(kept), uncertain };
}

/** `parseColorLiteral` of LikeC4 1.60.0; throws for a node that is no colour literal. */
function colourLiteral(node: AstNode | undefined): string {
  if (node?.$type === 'HexColor') return `#${node['hex'] as string | number}`;
  if (node?.$type === 'RGBAColor') {
    const raw = node['alpha'];
    let alpha = typeof raw === 'number' ? raw : undefined;
    if (typeof raw === 'string') alpha = percent(raw) / 100;
    const rgb = `${node['red'] as number},${node['green'] as number},${node['blue'] as number}`;
    return alpha !== undefined ? `rgba(${rgb},${alpha})` : `rgb(${rgb})`;
  }
  throw new Error('not a colour literal');
}

/** `parseAstPercent`: the number, clamped to 0–100; 100 when it is not one. */
function percent(value: string): number {
  const parsed = parseFloat(value);
  return Number.isNaN(parsed) ? 100 : Math.min(Math.max(parsed, 0), 100);
}

/** Throw point 1: `computeColorValues` throws on an effective custom colour. */
function colourThrows(documents: readonly unknown[]): boolean {
  const merged: Record<string, string> = {};
  for (const document of documents) {
    // A plain object, as the document's specification: a name `in` it counts as declared.
    const colours: Record<string, string> = {};
    for (const specification of (document as { specifications?: Array<{ colors?: AstNode[] }> }).specifications ?? []) {
      for (const declaration of specification.colors ?? []) {
        const name = (declaration['name'] as { name?: string } | undefined)?.name as string;
        if (name in colours) continue;
        try {
          colours[name] = colourLiteral(declaration['color'] as AstNode | undefined);
        } catch {
          // LikeC4 logs the declaration and leaves the name undeclared.
        }
      }
    }
    Object.assign(merged, colours);
  }
  try {
    for (const value of Object.values(merged)) computeColorValues(value as Parameters<typeof computeColorValues>[0]);
    return false;
  } catch {
    return true;
  }
}

/** Throw point 2: the join clones a requested element carrying a function (see the module notes). */
function joinThrows(providers: readonly GeneratedViewsProvider[]): boolean {
  return providers.some((provider) => {
    if (provider.requested.length === 0 || provider.documents.length === 0 || colourThrows(provider.documents)) return false;
    const requested = new Set(survivingElements(provider).fqns.filter((fqn) =>
      provider.requested.some((root) => fqn === root || fqn.startsWith(`${root}.`))));
    if (requested.size === 0) return false;
    return provider.documents.some((document) => modelNodes(document).some((node) => {
      if (node.$type !== 'ExtendElement') return false;
      const target = readStrictFqnRef(node['element']);
      if (target === undefined || !requested.has(target)) return false;
      const metadata = readContribution(node['body']).metadata ?? {};
      return Object.keys(metadata).some((key) => typeof (Object.prototype as unknown as Record<string, unknown>)[key] === 'function');
    }));
  });
}
