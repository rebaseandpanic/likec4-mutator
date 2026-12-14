/**
 * Compile-time contract between the public view read types and the test
 * oracle (checked by `npm run lint`, never run): every type the library
 * reports must be assignable to the shape the comparisons of
 * `tests/helpers/likec4-model.ts` read (`Reported*`), so that the oracle
 * compares exactly what the library publishes.
 */
import type {
  AutoLayoutRulePatch,
  GlobalRuleItemAddress,
  GlobalTargetAddress,
  GlobalTargetListAddress,
  GlobalsInfo,
  RuleItemPatch,
  RulePartAddress,
  ViewRuleItemAddress,
  ViewRulePatch,
  ViewRuleTargetAddress,
  ViewRuleUpdatePatch,
  ViewsBlockStyleTargetAddress,
  WherePatch,
  WithPatch,
  ViewInfo,
  ViewOrder,
  ViewPredicateItem,
  ViewRuleInfo,
  ViewRuleTarget,
  ViewStepInfo,
  ViewStepStatementInfo,
  ViewWhereCondition,
  ViewsBlockInfo,
} from '../../src/index.js';
import type {
  ReportedPredicateItem,
  ReportedGlobals,
  ReportedRuleTarget,
  ReportedViewsBlock,
  ReportedStepStatement,
  ReportedView,
  ReportedViewRule,
  ReportedViewRules,
  ReportedViewStep,
  ReportedViewSteps,
  ReportedWhereCondition,
} from '../helpers/likec4-model.js';

/** Compiles only when `A` is assignable to `B`. */
type Assignable<A extends B, B> = A;

export type ViewContract = [
  Assignable<ViewInfo, ReportedView>,
  Assignable<ViewInfo, ReportedViewRules>,
  Assignable<ViewInfo, ReportedViewSteps>,
  Assignable<ViewRuleInfo, ReportedViewRule>,
  Assignable<ViewRuleTarget, ReportedRuleTarget>,
  Assignable<ViewOrder, NonNullable<ReportedView['order']>>,
  Assignable<ViewsBlockInfo, ReportedViewsBlock>,
  Assignable<GlobalsInfo, ReportedGlobals>,
  Assignable<ViewPredicateItem, ReportedPredicateItem>,
  Assignable<ViewWhereCondition, ReportedWhereCondition>,
  Assignable<ViewStepStatementInfo, ReportedStepStatement>,
  Assignable<ViewStepInfo, ReportedViewStep>,
];

/** Compiles only when `A` and `B` are the same type. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
/** Compiles only for `true`. */
type IsTrue<T extends true> = T;

/**
 * The public part write types (lc4m-64): importable from the package entry,
 * and the `autoLayout` patch kind carried only by `ViewRuleUpdatePatch`, the
 * patch of `updateViewRule` — the released `ViewRulePatch`, which
 * `updateViewsBlockStyle` and `updateGlobalRule` take, has no such member.
 */
export type RulePartContract = [
  RulePartAddress,
  ViewRuleItemAddress,
  GlobalRuleItemAddress,
  ViewRuleTargetAddress,
  ViewsBlockStyleTargetAddress,
  GlobalTargetListAddress,
  GlobalTargetAddress,
  RuleItemPatch,
  WherePatch,
  WithPatch,
  IsTrue<Same<Extract<ViewRulePatch, { kind: 'autoLayout' }>, never>>,
  IsTrue<Same<Extract<ViewRuleUpdatePatch, { kind: 'autoLayout' }>, AutoLayoutRulePatch>>,
  Assignable<AutoLayoutRulePatch, ViewRuleUpdatePatch>,
  Assignable<ViewRulePatch, ViewRuleUpdatePatch>,
];

/**
 * The `autoLayout` patch kind by operation (lc4m-64 US-7): `updateViewRule`
 * takes it, `updateViewsBlockStyle` and `updateGlobalRule` do not.
 */
export function autoLayoutPatchContract(mutator: import('../../src/index.js').LikeC4Mutator, patch: AutoLayoutRulePatch): void {
  mutator.updateViewRule('v', { index: 0 }, patch);
  mutator.updateViewRule('v', { index: 0 }, { kind: 'autoLayout', direction: 'LeftRight', rankSep: null, nodeSep: null, routing: null });
  // @ts-expect-error a views-block style takes no autoLayout patch
  mutator.updateViewsBlockStyle({ file: 'm.c4', index: 0 }, { index: 0 }, patch);
  // @ts-expect-error a global rule takes no autoLayout patch
  mutator.updateGlobalRule('styleGroup', 'sg', { index: 0 }, patch);
  // @ts-expect-error direction cannot be removed
  mutator.updateViewRule('v', { index: 0 }, { kind: 'autoLayout', direction: null });
}
