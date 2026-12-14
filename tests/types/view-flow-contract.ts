/** Compile-time contract of released and chain-aware authored flows (SC-008). */
import type {
  ViewAuthoredFlowBodySpec, ViewAuthoredFlowPartSpec, ViewAuthoredFlowSpec, ViewAuthoredStatement,
  ViewChainFirstSegmentSpec, ViewChainSegmentSpec, ViewChainSpec,
  ViewFlowBodySpec, ViewFlowBranchSpec, ViewFlowPartSpec, ViewFlowSpec,
} from '../../src/index.js';

type Assignable<A extends B, B> = A;

export type ViewFlowContract = [
  Assignable<ViewFlowSpec, ViewAuthoredFlowSpec>,
  Assignable<ViewFlowBodySpec, ViewAuthoredFlowBodySpec>,
  Assignable<ViewFlowBranchSpec, ViewAuthoredFlowPartSpec>,
  Assignable<ViewFlowPartSpec, ViewAuthoredFlowPartSpec>,
];

export function releasedStatementValue(statement: ViewFlowBodySpec['statements'][number]): string {
  if ('keyword' in statement) {
    const flow: ViewFlowSpec = statement;
    return flow.keyword;
  }
  return statement.source;
}

const chain: ViewChainSpec = { segments: [{ source: 'a', target: 'b' }, { target: 'c' }] };
export const authoredFlow: ViewAuthoredFlowSpec = {
  keyword: 'try',
  statements: [chain],
  catch: { statements: [{ keyword: 'opt', statements: [chain] }] },
};
export const authoredStatement: ViewAuthoredStatement = chain;

// @ts-expect-error A chain requires at least two segments.
export const shortChain: ViewChainSpec = { segments: [{ source: 'a', target: 'b' }] };
// @ts-expect-error A chain's first segment has no written direction option.
export const directedFirst: ViewChainFirstSegmentSpec = { source: 'a', target: 'b', direction: 'forward' };
// @ts-expect-error A chain's later segments have no written direction option.
export const directedLater: ViewChainSegmentSpec = { target: 'c', direction: 'backward' };
