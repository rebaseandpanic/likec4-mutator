/**
 * Compile-time contract of the view identity errors (checked by
 * `npm run lint`, never run): their machine reasons, the items they list and
 * the published class hierarchy.
 */
import {
  GeneratedViewsUnavailableError,
  InvalidWriteError,
  ViewIdentityError,
  type ConflictingReference,
  type IncompatibleItem,
  type IncompatibleItemKind,
  type ReferenceBinding,
  type ViewIdentityReason,
} from '../../src/index.js';

/** Compiles only when `A` is assignable to `B`. */
type Assignable<A extends B, B> = A;

export type ViewIdentityContract = [
  Assignable<ViewIdentityError, InvalidWriteError>,
  Assignable<ViewIdentityReason, 'generated-view' | 'generated-views-unavailable' | 'incompatible-conversion' | 'interpretation-conflict'>,
  Assignable<'generated-view' | 'generated-views-unavailable' | 'incompatible-conversion' | 'interpretation-conflict', ViewIdentityReason>,
  Assignable<IncompatibleItemKind, 'property' | 'rule' | 'step' | 'clause' | 'reference' | 'shared-style' | 'incoming-reference' | 'unnamed'>,
  Assignable<'property' | 'rule' | 'step' | 'clause' | 'reference' | 'shared-style' | 'incoming-reference' | 'unnamed', IncompatibleItemKind>,
  Assignable<GeneratedViewsUnavailableError['reason'], 'generated-views-unavailable'>,
];

export function viewIdentityErrorContract(error: unknown) {
  if (error instanceof ViewIdentityError) {
    const field: string = error.field;
    const reason: ViewIdentityReason = error.reason;
    const items: readonly IncompatibleItem[] | undefined = error.incompatible;
    const conflicts: readonly ConflictingReference[] | undefined = error.conflicts;
    const first = conflicts?.[0]?.bindings[0];
    // An `other` binding always carries the other declaration's position.
    const other = first?.binding === 'other' ? `${first.file}:${first.line}:${first.column}` : undefined;
    return { field, reason, items, other };
  }
  if (error instanceof GeneratedViewsUnavailableError) {
    // @ts-expect-error A failed generated-view read has no field.
    const field: string = error.field;
    const detail: string = error.detail;
    return { field, detail, reason: error.reason };
  }
  return undefined;
}

export function referenceBindingContract(): ReferenceBinding[] {
  const edited: ReferenceBinding = { project: 'app', binding: 'edited' };
  const other: ReferenceBinding = { project: 'lib', binding: 'other', file: 'lib/model.c4', line: 3, column: 5 };
  // @ts-expect-error `other` names the other declaration's position.
  const otherWithoutPosition: ReferenceBinding = { project: 'lib', binding: 'other' };
  const error = new ViewIdentityError('newId', 'interpretation-conflict', 'conflicting bindings', {
    conflicts: [{ file: 'shared/views.c4', line: 2, column: 3, text: 'navigateTo v', bindings: [edited, other] }],
  });
  return [edited, other, otherWithoutPosition, ...(error.conflicts?.[0]?.bindings ?? [])];
}
