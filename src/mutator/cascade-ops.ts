/**
 * Cascade planning (lc4m-15.30, FR-001, FR-003, D55, D77): the edits that
 * remove the view statements referring to something a removal takes away.
 *
 *  - **What is removed.**  For a reference in a rule (include / exclude,
 *    style, `rank`, dynamic `include`; `views`-block styles) the rule item —
 *    with its `with { … }` and `where`, which are part of the item; for a
 *    reference in a step statement the whole statement (a step, a chain).
 *    References at unmodelled places are never cascaded.
 *  - **Normalization** (D55).  A construct the cascade empties goes with it,
 *    repeatedly: a rule whose last item goes, a `group` whose last rule goes,
 *    a `par` / `parallel` block whose last statement goes.  An emptied view
 *    is never removed, nor is an emptied global definition: a cascade that
 *    would leave a definition empty — its last predicate, the last target
 *    of a global style, the last `style` rule of a style group — is
 *    reported (NE, INV-10) and rejected.
 *  - **Edits.**  Items of a list that keeps other items are cut out with
 *    one separating comma; every other removed construct is given as its
 *    range, for the removal to delete together with its own constructs.
 *  - **Content check** (D77, D108).  A view that had a content-producing
 *    statement — an `include` rule of an element or deployment view (top
 *    level or in a `group`), a step statement or a dynamic `include` of a
 *    dynamic view, or a `global predicate` to a non-empty group (CP, P9,
 *    D183) — and would have none left is reported.  Content from `extends`
 *    does not count.
 */
import type { CatalogueEntry, ReferenceCatalogue } from '../query/reference-catalogue.js';
import type { ReferenceLocation } from '../query/reference-snapshot.js';
import type { ViewAstNode, ViewDeclaration, ViewStepParent } from '../query/view-index.js';
import type { ViewReferenceResolver } from '../query/view-resolver.js';
import { isNonEmptyDefinition } from '../query/globals-index.js';
import { flowRemoval, outerFlowRemovals, planFlowRemoval, type ImplicitFlowRemoval } from './step-ops.js';
import { InvalidWriteError } from './write-checks.js';
import type { TextEdit } from './text-edit.js';

/** A text range of a file. */
export interface Range {
  offset: number;
  end: number;
  keepLineComments?: boolean;
}

/** Surviving references whose physical declarations are inside an authored cut. */
export function authoredCutDependents(
  catalogue: ReferenceCatalogue, cut: ReferenceLocation, owned: ReadonlySet<string>,
): CatalogueEntry[] {
  const inside = (location: ReferenceLocation): boolean =>
    location.file === cut.file && location.range.offset >= cut.range.offset && location.range.end <= cut.range.end;
  return catalogue.entries().filter(entry => {
    if (inside(entry) || !entry.target) return false;
    const physical = catalogue.physicalBinding(entry, true);
    if (physical) return physical.some(inside);
    const logical = 'model' in entry.target ? entry.target.model : 'deployment' in entry.target ? entry.target.element : undefined;
    return logical !== undefined && owned.has(logical);
  });
}

/**
 * What a cascade removes and how.  The removal applies it together with the
 * rest of its edits, one group per file (see `removalEditsForRanges` in
 * `cst-helpers.ts`).
 */
export interface CascadePlan {
  /** Per file, the ranges of the constructs removed whole (statements, rules, groups, properties) */
  ranges: Map<string, Range[]>;
  /**
   * Per file, the edits inside a construct that stays: list items cut out of
   * a rule, a `with { … }` cut off its item; they do not overlap
   */
  partial: Map<string, TextEdit[]>;
  /** Every AST node the cascade removes: the items, statements and emptied containers */
  removed: Set<object>;
  /** The views that would lose their last content-producing statement (D77), in entry order */
  emptied: ViewDeclaration[];
  /**
   * The views with a `par` / `parallel` block the cascade would leave with
   * only statements LikeC4 discards (D40), in entry order
   */
  stranded: ViewDeclaration[];
  implicitFlowRemovals?: ImplicitFlowRemoval[];
  /** The global definitions the cascade would leave empty (NE, INV-10), in entry order */
  emptiedDefinitions: ViewAstNode[];
}

/** The `prev`-linked item list of each rule type that holds rule items. */
const RULE_LISTS: Readonly<Record<string, string>> = {
  ViewRulePredicate: 'exprs',
  DeploymentViewRulePredicate: 'expr',
  DynamicViewIncludePredicate: 'exprs',
  ViewRuleStyle: 'targets',
  DeploymentViewRuleStyle: 'targets',
  ViewRuleRank: 'targets',
  GlobalStyle: 'targets',
};

/** The global definitions, which a cascade never removes; and the property of each holding its rules. */
const GLOBAL_DEFINITION_RULES: Readonly<Record<string, string>> = {
  GlobalPredicateGroup: 'predicates',
  GlobalDynamicPredicateGroup: 'predicates',
  GlobalStyleGroup: 'styles',
};

/** Rules that produce content in element and deployment views (when they include). */
const INCLUDE_RULES: ReadonlySet<string> = new Set(['ViewRulePredicate', 'DeploymentViewRulePredicate']);

/**
 * Plan the removal of the view statements of `entries` — references at
 * modelled places whose statement class is `rule` or `step`.  The views the
 * plan would empty (D77) or leave with a `par` block of discarded
 * statements only (D40) are reported, for the caller to reject.
 *
 * @param resolver   - Resolves view references, for the `par` check of D40
 * @param field      - The field of the D40 check
 * @throws {Error} (internal) for an entry that is not cascadable
 */
export function planCascade(
  entries: readonly CatalogueEntry[],
  resolver: ViewReferenceResolver,
  field: string,
): CascadePlan {
  const removed = new Set<object>();
  const fileOf = new Map<object, string>();
  const chains: ViewAstNode[][] = [];
  const flows = new Map<ViewDeclaration, Set<ViewStepParent>>();
  for (const entry of entries) {
    if (entry.unmodelled || (entry.statementClass !== 'rule' && entry.statementClass !== 'step') || entry.containers.length === 0) {
      throw new Error(`Internal error: the ${entry.role} '${entry.text}' in '${entry.file}' is not cascadable`);
    }
    if (entry.view && entry.stepReference?.role === 'step-endpoint') {
      const selected = flows.get(entry.view) ?? new Set<ViewStepParent>();
      selected.add(entry.stepReference.statement);
      flows.set(entry.view, selected);
      continue;
    }
    removed.add(entry.containers[0]!);
    for (const node of entry.containers) fileOf.set(node, entry.file);
    chains.push(entry.containers);
  }

  // Normalize: a container whose every member goes, goes too (to a fixpoint,
  // as members of one container may come from different entries) — but a
  // global definition stays, and is reported when it would be emptied.
  const emptiedDefinitions: ViewAstNode[] = [];
  for (let changed = true; changed; ) {
    changed = false;
    for (const chain of chains) {
      for (let i = 1; i < chain.length; i++) {
        const container = chain[i]!;
        if (removed.has(container) || emptiedDefinitions.includes(container)) continue;
        if (!membersOf(container).every((member) => removed.has(member))) break;
        if (isGlobalDefinition(container)) {
          emptiedDefinitions.push(container);
          break;
        }
        removed.add(container);
        changed = true;
      }
    }
  }

  const views = distinct(entries.map((entry) => entry.view).filter((view): view is ViewDeclaration => view !== undefined));
  const flowRanges = new Map<object, Range>();
  const implicitFlowRemovals: ImplicitFlowRemoval[] = [];
  const stranded: ViewDeclaration[] = [];
  const emptied: ViewDeclaration[] = [];
  for (const view of views) {
    const before = view.steps.some((step) => resolver.stepContribution(view).effective(step));
    let after = before;
    const selected = flows.get(view);
    if (selected) {
      try {
        const flow = planFlowRemoval(view, selected, resolver, field);
        after = flow.hasSteps;
        for (const node of outerFlowRemovals(flow.removed)) {
          const { owner, ...range } = flowRemoval(node, field);
          removed.add(owner);
          fileOf.set(owner, view.file!);
          flowRanges.set(owner, range);
        }
        implicitFlowRemovals.push(...flow.ledger);
      } catch (err) {
        if (!(err instanceof InvalidWriteError)) throw err;
        stranded.push(view);
        continue;
      }
    }
    if ((before || contentRuleCount(view, new Set(), resolver) > 0) && !after && contentRuleCount(view, removed, resolver) === 0) {
      emptied.push(view);
    }
  }
  // A plan that would empty a global definition is rejected (NE): it has no edits — a definition's last item has no list to be cut from.
  const edits = emptiedDefinitions.length > 0 ? { ranges: new Map<string, Range[]>(), partial: new Map<string, TextEdit[]>() } : removalEdits(removed, fileOf, flowRanges);
  return { ...edits, removed, emptied, stranded, emptiedDefinitions, implicitFlowRemovals };
}

/** Whether `node` is a global definition (a predicate group of either kind, a global style or a style group). */
function isGlobalDefinition(node: ViewAstNode): boolean {
  return node.$type === 'GlobalStyle' || Object.hasOwn(GLOBAL_DEFINITION_RULES, node.$type ?? '');
}

/**
 * The members whose removal empties `container`: the items of a rule, the
 * rules of a `group`, the statements of a `par` / `parallel` block.
 */
function membersOf(container: ViewAstNode): ViewAstNode[] {
  const type = container.$type ?? '';
  const list = RULE_LISTS[type];
  if (list) return listItems(container[list] as ViewAstNode | undefined);
  if (type === 'ViewRuleGroup') return (container['groupRules'] as ViewAstNode[] | undefined) ?? [];
  if (type === 'SubflowStep') return (container['steps'] as ViewAstNode[] | undefined) ?? [];
  const rules = GLOBAL_DEFINITION_RULES[type];
  if (rules) return (container[rules] as ViewAstNode[] | undefined) ?? [];
  throw new Error(`Internal error: no members of a ${type}`);
}

/** The items of a `prev`-linked list (`Expressions`, `FqnExpressions`), in source order. */
function listItems(list: ViewAstNode | undefined): ViewAstNode[] {
  const items: ViewAstNode[] = [];
  for (let node = list; node; node = node['prev'] as ViewAstNode | undefined) {
    const value = node['value'] as ViewAstNode | undefined;
    if (value) items.push(value);
  }
  return items.reverse();
}

/**
 * The ranges of the topmost removed constructs and the list-item edits of
 * the rules that keep other items, per file.
 */
function removalEdits(
  removed: ReadonlySet<object>,
  fileOf: ReadonlyMap<object, string>,
  flowRanges: ReadonlyMap<object, Range>,
): { ranges: Map<string, Range[]>; partial: Map<string, TextEdit[]> } {
  const isTopmost = (node: ViewAstNode): boolean => {
    for (let up = node.$container; up; up = up.$container) if (removed.has(up)) return false;
    return true;
  };
  const ranges = new Map<string, Range[]>();
  const partial = new Map<string, TextEdit[]>();
  // Items of lists that keep other items, grouped by their list's rule.
  const items = new Map<ViewAstNode, ViewAstNode[]>();
  for (const node of removed as ReadonlySet<ViewAstNode>) {
    if (!isTopmost(node)) continue;
    const file = fileOf.get(node)!;
    const flowRange = flowRanges.get(node);
    if (flowRange) {
      push(ranges, file, flowRange);
      continue;
    }
    const listNode = node.$container;
    if (listNode && (listNode.$type === 'Expressions' || listNode.$type === 'FqnExpressions') && listNode['value'] === node) {
      const rule = ruleOf(listNode);
      items.set(rule, [...(items.get(rule) ?? []), node]);
      continue;
    }
    const cst = node.$cstNode;
    if (!cst) throw new Error(`Internal error: a removed ${node.$type} has no position`);
    push(ranges, file, { offset: cst.offset, end: cst.end });
  }
  for (const [rule, gone] of items) {
    const file = fileOf.get(rule)!;
    for (const edit of listItemEdits(listItems(rule[RULE_LISTS[rule.$type ?? '']!] as ViewAstNode), new Set(gone))) push(partial, file, edit);
  }
  return { ranges, partial };
}

/** Append `value` to the list of `key` in `map`. */
function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** The rule that holds the list node `list` (the outermost list node's container). */
function ruleOf(list: ViewAstNode): ViewAstNode {
  let node = list;
  while (node.$container && node.$container.$type === list.$type) node = node.$container;
  if (!node.$container) throw new Error('Internal error: a rule list without a rule');
  return node.$container;
}

/**
 * The edits that cut the items `gone` out of the list `items`, which keeps
 * at least one item: each run of removed items goes up to the next kept
 * item, or — for a run at the end — from the end of the kept item before it,
 * so exactly one separating comma goes with each run.
 */
function listItemEdits(items: readonly ViewAstNode[], gone: ReadonlySet<ViewAstNode>): TextEdit[] {
  const edits: TextEdit[] = [];
  const range = (node: ViewAstNode): { offset: number; end: number } => {
    const cst = node.$cstNode;
    if (!cst) throw new Error(`Internal error: a rule item ${node.$type} has no position`);
    return cst;
  };
  for (let start = 0; start < items.length; ) {
    if (!gone.has(items[start]!)) {
      start++;
      continue;
    }
    let stop = start;
    while (stop + 1 < items.length && gone.has(items[stop + 1]!)) stop++;
    if (stop + 1 < items.length) edits.push({ offset: range(items[start]!).offset, end: range(items[stop + 1]!).offset, newText: '' });
    else if (start > 0) edits.push({ offset: range(items[start - 1]!).end, end: range(items[stop]!).end, newText: '' });
    else throw new Error('Internal error: a list item edit for a list that loses every item');
    start = stop + 1;
  }
  return edits;
}

/** The rule types of a `global predicate` reference: in an element view (top level or a group), in a dynamic view. */
const GLOBAL_PREDICATE_RULES: ReadonlySet<string> = new Set(['ViewRuleGlobalPredicateRef', 'DynamicViewGlobalPredicateRef']);

/**
 * CP (P9, D183), the content predicate of every cascade: whether the rule
 * `rule` of `view` produces content — an `include` rule of an element or
 * deployment view, a dynamic `include` of a dynamic view (D77), or a
 * `global predicate` that resolves (GR) to a non-empty group (NE): LikeC4
 * ignores a reference to an empty or absent group.
 */
export function producesContent(rule: ViewAstNode, view: ViewDeclaration, resolver: ViewReferenceResolver): boolean {
  const type = rule.$type ?? '';
  if (GLOBAL_PREDICATE_RULES.has(type)) {
    const name = (rule['predicate'] as { $refText?: unknown } | undefined)?.$refText;
    const group = typeof name === 'string' ? resolver.resolveGlobalName('globalPredicate', view.type, name) : undefined;
    return group !== undefined && isNonEmptyDefinition(group);
  }
  if (view.type === 'dynamic') return type === 'DynamicViewIncludePredicate';
  return INCLUDE_RULES.has(type) && rule['isInclude'] === true;
}

/**
 * How many content-producing statements of `view` (FR-003) stay when the
 * nodes `removed` go: the rules CP counts ({@link producesContent}), top
 * level or in a `group`, and the step statements of dynamic views.
 */
function contentRuleCount(view: ViewDeclaration, removed: ReadonlySet<object>, resolver: ViewReferenceResolver): number {
  const body = view.body;
  if (!body) return 0;
  const rules = (body['rules'] as ViewAstNode[] | undefined) ?? [];
  const count = (list: readonly ViewAstNode[]): number =>
    list.reduce((n, rule) => {
      if (removed.has(rule)) return n;
      if (rule.$type === 'ViewRuleGroup') return n + count((rule['groupRules'] as ViewAstNode[] | undefined) ?? []);
      return n + (producesContent(rule, view, resolver) ? 1 : 0);
    }, 0);
  return count(rules);
}

function distinct<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

/** Wrappers whose `with { … }` holds custom properties: removed when the properties are all gone. */
const WITH_WRAPPERS: ReadonlySet<string> = new Set(['FqnExprWith', 'RelationExprWith']);

/**
 * Plan the removal of the `navigateTo` properties of `entries` — view
 * references at modelled places (FR-001, `removeView`): each property goes
 * with the lines it fills; a `with { … }` of a predicate item whose every
 * property goes is removed with them (the item stays).  A step or
 * relationship body keeps its braces.
 *
 * @throws {Error} (internal) for an entry that is not a `navigateTo` value
 */
export function planNavigateToCascade(entries: readonly CatalogueEntry[]): CascadePlan {
  const removed = new Set<object>();
  const ranges = new Map<string, Range[]>();
  const partial = new Map<string, TextEdit[]>();
  const byContainer = new Map<ViewAstNode, { file: string; properties: Set<ViewAstNode> }>();
  for (const entry of entries) {
    const property = entry.node.$container;
    const container = property?.$container;
    if (entry.unmodelled || entry.role !== 'navigate-to' || !property || !container) {
      throw new Error(`Internal error: the ${entry.role} '${entry.text}' in '${entry.file}' is not a removable navigateTo`);
    }
    const group = byContainer.get(container) ?? { file: entry.file, properties: new Set<ViewAstNode>() };
    group.properties.add(property);
    byContainer.set(container, group);
  }
  for (const [container, { file, properties }] of byContainer) {
    const wrapper = container.$container;
    const all = ((container['props'] as ViewAstNode[] | undefined) ?? []).every((prop) => properties.has(prop));
    if (all && wrapper && WITH_WRAPPERS.has(wrapper.$type ?? '') && wrapper['custom'] === container) {
      // `subject with { … }` becomes `subject`.
      const subject = (wrapper['subject'] as ViewAstNode | undefined)?.$cstNode;
      const end = wrapper.$cstNode?.end;
      if (!subject || end === undefined) throw new Error('Internal error: a with block without a position');
      push(partial, file, { offset: subject.end, end, newText: '' });
      removed.add(container);
      continue;
    }
    for (const property of properties) {
      const cst = property.$cstNode;
      if (!cst) throw new Error('Internal error: a navigateTo without a position');
      push(ranges, file, { offset: cst.offset, end: cst.end });
      removed.add(property);
    }
  }
  return { ranges, partial, removed, emptied: [], stranded: [], emptiedDefinitions: [] };
}
