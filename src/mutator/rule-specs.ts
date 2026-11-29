/**
 * The rule input of the view rule writes (D177), the per-kind patch of a
 * rule update (D187), and the container kind table (FR-002, P4) that every
 * write of a rule — add, replace, move, `views`-block styles, global groups,
 * and the `apply` validator — checks a rule kind against.
 */
import type { ViewRankValue, ViewRuleKind } from '../query/types.js';
import type { ElementStyle } from './codegen.js';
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
