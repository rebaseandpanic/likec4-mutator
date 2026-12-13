/**
 * The rule input of the view rule writes (D177), the per-kind patch of a
 * rule update (D187), and the container kind table (FR-002, P4) that every
 * write of a rule — add, replace, move, `views`-block styles, global groups,
 * and the `apply` validator — checks a rule kind against.
 */
import type {
  ViewLayoutDirection,
  ViewRankValue,
  ViewRouting,
  ViewRuleAddress,
  ViewRuleKind,
  ViewsBlockStyleAddress,
} from '../query/types.js';
import type { ElementStyle } from './codegen.js';
import type { GlobalRuleAddress } from './global-ops.js';
import type { ElementStylePatch, RelationshipStylePatch } from './style-ops.js';
import type { TextInput } from './text-values.js';
import type { ViewRuleText } from './write-checks.js';

/**
 * A `style` rule: its targets as text — exactly one comma-separated list of
 * element expressions (`*`, `app`, `app.*`, `app.**`, `app._`,
 * `element.kind = k`, `element.tag != #t`) — its style fields and its
 * notation.
 */
export interface StyleRuleSpec {
  kind: 'style';
  targets: string;
  style?: ElementStyle;
  notation?: TextInput;
}

/** A `group`: its title (single line), its `color`, `border` and `opacity` (`'20%'`), and its rules in order. */
export interface GroupRuleSpec {
  kind: 'group';
  title?: string;
  color?: string;
  border?: string;
  opacity?: string;
  rules?: ViewRuleSpec[];
}

/** A `rank` rule: its value (none written: LikeC4 uses `same`) and its targets as text, as for `style`. */
export interface RankRuleSpec {
  kind: 'rank';
  value?: ViewRankValue;
  targets: string;
}

/** An `includeAncestors` rule (deployment views). */
export interface IncludeAncestorsRuleSpec {
  kind: 'includeAncestors';
  value: boolean;
}

/** A `global predicate` / `global style` reference by the definition's name. */
export interface GlobalReferenceRuleSpec {
  kind: 'globalPredicate' | 'globalStyle';
  name: string;
}

/**
 * A view rule to write (D177): `include` / `exclude` by expression text,
 * the other kinds by their fields, targets as text.  `autoLayout` is
 * written through `updateView({ autoLayout })` only.
 */
export type ViewRuleSpec = ViewRuleText | StyleRuleSpec | GroupRuleSpec | RankRuleSpec | IncludeAncestorsRuleSpec | GlobalReferenceRuleSpec;

/** A style field patch: a value replaces the field, `null` removes it. */
export type StylePatch = { [K in keyof ElementStyle]?: ElementStyle[K] | null };

/**
 * A patch of one rule (D187), by the kind it addresses:
 * - `style`: `targets` replaces the targets, `style` merges per field
 *   (`null` removes a field), `notation` replaces it (`null` removes);
 * - `group`: `title`, `color`, `border`, `opacity` replace (`null` removes);
 * - `rank`: `value` replaces (`null` removes: LikeC4 then uses `same`),
 *   `targets` replaces;
 * - `includeAncestors`: `value` replaces;
 * - `globalPredicate` / `globalStyle`: `name` replaces.
 * Text of the rule the patch does not touch is kept.  An `include` /
 * `exclude` rule is replaced whole, not patched.
 */
export type ViewRulePatch =
  | { kind: 'style'; targets?: string; style?: StylePatch; notation?: TextInput | null }
  | { kind: 'group'; title?: string | null; color?: string | null; border?: string | null; opacity?: string | null }
  | { kind: 'rank'; value?: ViewRankValue | null; targets?: string }
  | { kind: 'includeAncestors'; value: boolean }
  | { kind: 'globalPredicate' | 'globalStyle'; name: string };

/**
 * A patch of an `autoLayout` rule, taken by `updateViewRule` only: a value
 * replaces the field, `null` removes `rankSep`, `nodeSep` or `routing`
 * (`direction` cannot be removed).  The final rule keeps the grammar's
 * order — direction, spacing, routing — and `nodeSep` requires `rankSep`.
 * Spacing values are whole numbers from 0 to `Number.MAX_SAFE_INTEGER`.
 */
export interface AutoLayoutRulePatch {
  kind: 'autoLayout';
  direction?: ViewLayoutDirection;
  rankSep?: number | null;
  nodeSep?: number | null;
  routing?: ViewRouting | null;
}

/**
 * The patch `updateViewRule` takes: a {@link ViewRulePatch}, or an
 * {@link AutoLayoutRulePatch} of an `autoLayout` rule.  The other rule
 * updates (`updateViewsBlockStyle`, `updateGlobalRule`) take
 * {@link ViewRulePatch}, which has no `autoLayout` kind.
 */
export type ViewRuleUpdatePatch = ViewRulePatch | AutoLayoutRulePatch;

/**
 * Address of one part of a rule — an item of an `include` / `exclude`
 * rule, a target of a `style` / `rank` rule, or a style of a style group:
 * `index`, its 0-based position in the list the read reports (an authored
 * empty position or a trailing comma is not a part); `text`, when given,
 * must equal the part's text as the read reports it.  The `text` guard
 * detects a changed text, not the identity of a part whose text is the same.
 */
export interface RulePartAddress {
  index: number;
  text?: string;
}

/** Address of an item of an `include` / `exclude` rule of a view: the rule's address plus the item. */
export type ViewRuleItemAddress = ViewRuleAddress & { item: RulePartAddress };

/** Address of an item of a rule of a predicate group or dynamic predicate group: the rule's address in the group plus the item. */
export type GlobalRuleItemAddress = GlobalRuleAddress & { item: RulePartAddress };

/** Address of a target of a `style` / `rank` rule of a view: the rule's address plus the target. */
export type ViewRuleTargetAddress = ViewRuleAddress & { target: RulePartAddress };

/**
 * Address of a target of a shared style of a `views` block: the shared
 * style's address — its index among the block's shared styles, `global
 * style` references included, which hold no targets — plus the target.
 */
export type ViewsBlockStyleTargetAddress = ViewsBlockStyleAddress & { target: RulePartAddress };

/**
 * The target list of a global definition: `{}` for a global style, which is
 * one list; `{ index, text? }` for a style group, the style within the group
 * (`index` among its styles, `text` its text as read).
 */
export interface GlobalTargetListAddress {
  index?: number;
  text?: string;
}

/** Address of a target of a global style or of a style of a style group: the list plus the target. */
export type GlobalTargetAddress = GlobalTargetListAddress & { target: RulePartAddress };

/**
 * A node edit of the `where` condition of an item, by its path in the read's
 * condition tree (`[]` the root; same-operator `and` / `or` chains are
 * flattened as the read flattens them):
 * - `string` sets or replaces the whole condition, `null` removes it;
 * - `{ at, replace }` replaces the node at `at` by a condition text;
 * - `{ at, remove: true }` removes the operand at `at` with one connector
 *   (the root and the only operand of a `not` cannot be removed);
 * - `{ at, add, operator, position }` adds an operand joined by `operator`
 *   `before` or `after` the node at `at`;
 * - `{ at, operator?, value? }` patches the leaf at `at`: its operator
 *   (`=`, `!=`, `is`, `is not`) and its value (a tag or kind name, or a
 *   metadata string or boolean); `value: null` removes a metadata
 *   comparison and keeps the key test.
 */
export type WherePatch =
  | string
  | null
  | { at: number[]; replace: string }
  | { at: number[]; remove: true }
  | { at: number[]; add: string; operator: 'and' | 'or'; position: 'before' | 'after' }
  | { at: number[]; operator?: '=' | '!=' | 'is' | 'is not' | null; value?: string | boolean | null };

/**
 * A patch of the `with { … }` properties of an item: a value replaces the
 * field (its effective, last assignment), `null` removes every assignment
 * of it.  `style` merges per field (`null` removes one); a non-empty object
 * is required.  For an element item `description` also rewrites or removes
 * its `summary` spelling.  A field that does not apply to the item's
 * expression (a relation-only field on an element item and the reverse) is
 * rejected on its field.  The wrapper is created with the first property
 * and removed with the last.
 */
export interface WithPatch {
  title?: TextInput | null;
  description?: TextInput | null;
  technology?: TextInput | null;
  notes?: TextInput | null;
  notation?: TextInput | null;
  navigateTo?: string | null;
  multiple?: boolean | null;
  style?: ElementStylePatch & RelationshipStylePatch;
}

/**
 * A patch of one item of an `include` / `exclude` rule: `expression`
 * replaces the expression and keeps the item's `where` and `with`;
 * `where` edits the condition ({@link WherePatch}); `with` patches the
 * properties ({@link WithPatch}).  At least one part is required.
 */
export interface RuleItemPatch {
  expression?: string;
  where?: WherePatch;
  with?: WithPatch;
}

/** A container of rules: a view by type, a group inside a view, a `views` block, a global group. */
export type RuleContainer =
  | 'elementView'
  | 'dynamicView'
  | 'deploymentView'
  | 'group'
  | 'viewsBlock'
  | 'predicateGroup'
  | 'dynamicPredicateGroup'
  | 'styleGroup';

/**
 * KT, the container kind table (FR-002): the rule kinds each container may
 * hold.  `autoLayout` is listed where it may stand; it is never an input of
 * add, replace or update.
 */
export const CONTAINER_KINDS: Readonly<Record<RuleContainer, readonly ViewRuleKind[]>> = {
  elementView: ['include', 'exclude', 'globalPredicate', 'group', 'style', 'globalStyle', 'autoLayout', 'rank'],
  dynamicView: ['include', 'globalPredicate', 'style', 'globalStyle', 'autoLayout'],
  deploymentView: ['include', 'exclude', 'style', 'autoLayout', 'includeAncestors'],
  group: ['include', 'exclude', 'globalPredicate', 'group'],
  viewsBlock: ['style', 'globalStyle'],
  predicateGroup: ['include', 'exclude'],
  dynamicPredicateGroup: ['include'],
  styleGroup: ['style'],
};

/** Whether `container` may hold a rule of `kind` (KT). */
export function containerAllows(container: RuleContainer, kind: ViewRuleKind): boolean {
  return CONTAINER_KINDS[container].includes(kind);
}

/** The container of the top level of a view of `type`. */
export function viewContainer(type: 'element' | 'dynamic' | 'deployment'): RuleContainer {
  return type === 'element' ? 'elementView' : type === 'dynamic' ? 'dynamicView' : 'deploymentView';
}

/**
 * RS (P6): whether the element-reference targets of a `rank same` share one
 * written parent, as LikeC4 checks it (LS `viewRuleRankChecks`, `areSame`):
 * the written parent chain of each target — what each prefix of the
 * written reference links to, the nearest first (`a.b.c` → `a.b`, `a`) — is
 * equal, link by link, to the first target's.  A link that does not
 * resolve is `undefined`, and equal to another that does not.  The FQN
 * parents of the targets are not compared: `rank same { api, cloud.db }`
 * fails even when `api` is `cloud.api`.  Applies only when `same` is
 * written (a rank without a value is not checked).
 *
 * @param parentChains - Per element-reference target, its written parent chain
 */
export function sameWrittenParents(parentChains: ReadonlyArray<ReadonlyArray<string | undefined>>): boolean {
  const [first, ...rest] = parentChains;
  if (!first) return true;
  return rest.every((chain) => chain.length === first.length && chain.every((link, i) => link === first[i]));
}
