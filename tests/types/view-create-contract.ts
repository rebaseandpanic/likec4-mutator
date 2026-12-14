/**
 * Compile-time contract of view creation (lc4m-59 US-2; checked by
 * `npm run lint`, never run): `addView` returns nothing for a named view and
 * `{ address }` for `id: null`, an unnamed view is an element view, and the
 * apply mutation carries `null` as its `id`.
 */
import type { AddUnnamedViewResult, LikeC4Mutator, ViewAddress } from '../../src/index.js';
import type { Mutation } from '../../src/mutations-file.js';

/** Compiles only when `A` is assignable to `B`. */
type Assignable<A extends B, B> = A;

export type ViewCreateContract = [
  Assignable<AddUnnamedViewResult, { address: ViewAddress }>,
  Assignable<null, Extract<Mutation, { op: 'addView' }>['id']>,
  Assignable<string, Extract<Mutation, { op: 'addView' }>['id']>,
];

export function viewCreateContract(mutator: LikeC4Mutator) {
  const named: void = mutator.addView({ id: 'fresh', type: 'element' });
  const { address } = mutator.addView({ id: null, type: 'element', target: 'app' });
  const occurrence: number = address.occurrence;
  // @ts-expect-error A named creation has no address.
  const none: ViewAddress = mutator.addView({ id: 'other', type: 'element' }).address;
  // @ts-expect-error Only an element view can be unnamed.
  mutator.addView({ id: null, type: 'dynamic' });
  mutator.addView({ id: 'flow', type: 'dynamic', steps: [
    { source: 'a', target: 'b' },
    { segments: [{ source: 'a', target: 'b' }, { target: 'c' }] },
    { keyword: 'opt', statements: [{ source: 'a', target: 'b' }] },
  ] });
  // @ts-expect-error Unnamed views have no initial steps.
  mutator.addView({ id: null, type: 'element', steps: [] });
  // @ts-expect-error The id is required: an unnamed view is asked for by null.
  mutator.addView({ type: 'element' });
  return [named, occurrence, none];
}
