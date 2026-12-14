/**
 * Compile-time contract of the view selector (lc4m-59 US-2, P6; checked by
 * `npm run lint`, never run): every operation that selects one existing
 * view takes a `ViewSelector`, the apply mutations carry it as `id`, and an
 * unnamed view's `address` is a selector.
 */
import type { LikeC4Mutator, ViewAddress, ViewInfo, ViewSelector } from '../../src/index.js';
import type { Mutation } from '../../src/mutations-file.js';

/** Compiles only when `A` is assignable to `B`. */
type Assignable<A extends B, B> = A;

type SelectingOp =
  | 'updateView' | 'removeView' | 'addViewRule' | 'replaceViewRule' | 'updateViewRule' | 'moveViewRule' | 'removeViewRule'
  | 'addViewFlow' | 'addViewFlowPart' | 'updateViewFlow' | 'updateViewFlowPart' | 'removeViewFlowPart'
  | 'addViewStep' | 'updateViewStep' | 'moveViewStep' | 'removeViewStep' | 'addViewParallel'
  | 'addViewChain' | 'addViewChainSegment' | 'removeViewChainSegment' | 'moveViewFlowPart';

/** The selector parameter of each selecting method and the `id` of its mutation. */
type SelectorOf<Op extends SelectingOp> = Parameters<LikeC4Mutator[Op]>[0];
type MutationId<Op extends SelectingOp> = Extract<Mutation, { op: Op }>['id'];

export type ViewSelectorContract = [
  Assignable<ViewSelector, string | ViewAddress>,
  Assignable<string | ViewAddress, ViewSelector>,
  Assignable<ViewSelector, SelectorOf<SelectingOp>>,
  Assignable<ViewSelector, Parameters<LikeC4Mutator['getView']>[0]>,
  Assignable<ViewSelector, MutationId<SelectingOp>>,
  Assignable<MutationId<SelectingOp>, ViewSelector>,
  Assignable<NonNullable<ViewInfo['address']>, ViewSelector>,
];

export function viewSelectorContract(mutator: LikeC4Mutator) {
  const [view] = mutator.listViews();
  if (view?.address) mutator.updateView(view.address, { title: 'T' });
  const address: ViewAddress = { file: 'views.c4', occurrence: 1 };
  // @ts-expect-error An address names its occurrence.
  const partial: ViewAddress = { file: 'views.c4' };
  // @ts-expect-error A `views` block address is not a view selector.
  mutator.removeView({ file: 'views.c4', index: 0 });
  return [mutator.getView(address), partial];
}
