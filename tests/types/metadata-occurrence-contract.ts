/**
 * Compile-time contract of the metadata occurrence read and write
 * (lc4m-15.79; checked by `npm run lint`, never run): the owner holds exactly
 * one selector, the edit fields are typed per action, related constructs
 * name metadata blocks and attributes, and the refusal class is an
 * `InvalidWriteError` with a stable reason.
 */
import {
  InvalidWriteError,
  MetadataOccurrenceError,
  type MetadataOccurrenceEdit,
  type MetadataOccurrenceReason,
  type MetadataOccurrenceResult,
  type MetadataOwner,
  type MetadataOwnerKey,
  type MetadataSourceInfo,
  type MetadataSubjectChange,
  type MetadataSubjectEntry,
  type MetadataValueForm,
  type RelatedConstruct,
} from '../../src/index.js';

/** Compiles only when `A` is assignable to `B`. */
type Assignable<A extends B, B> = A;

type Reasons =
  | 'invalid-owner' | 'owner-not-found' | 'unusable-file' | 'invalid-edit'
  | 'block-out-of-range' | 'key-not-found' | 'occurrence-out-of-range' | 'position-not-found'
  | 'grouping-required' | 'not-representable';

type OwnerKeys =
  | 'element' | 'elementExtend' | 'relationship' | 'relationshipExtend'
  | 'deploymentNode' | 'deploymentExtend' | 'deploymentInstance' | 'deploymentRelationship';

export type MetadataOccurrenceContract = [
  Assignable<MetadataOccurrenceError, InvalidWriteError>,
  Assignable<MetadataOccurrenceReason, Reasons>,
  Assignable<Reasons, MetadataOccurrenceReason>,
  Assignable<MetadataOwnerKey, OwnerKeys>,
  Assignable<OwnerKeys, MetadataOwnerKey>,
  Assignable<'metadata-block' | 'metadata-attribute', RelatedConstruct['construct']>,
  Assignable<MetadataValueForm, 'text' | 'boolean' | 'array'>,
  Assignable<MetadataOccurrenceResult['subjects'], MetadataSubjectChange[]>,
  Assignable<MetadataSourceInfo['subjects'], MetadataSubjectEntry[]>,
];

export function ownerContract(): MetadataOwner[] {
  const element: MetadataOwner = { element: 'cloud.api' };
  const extension: MetadataOwner = { elementExtend: { fqn: 'cloud.api', file: 'extra.c4', occurrence: 1 } };
  const shared: MetadataOwner = { relationshipExtend: { source: 'a', target: 'b', file: 'extra.c4', shared: true } };
  const relation: MetadataOwner = { deploymentRelationship: { source: { id: 'prod.vm' }, target: { id: 'prod.db' }, address: { file: 'ops.c4', occurrence: 2 } } };
  // @ts-expect-error An owner holds exactly one selector.
  const two: MetadataOwner = { element: 'a', deploymentNode: 'prod' };
  // @ts-expect-error An owner holds one selector.
  const none: MetadataOwner = {};
  // @ts-expect-error A deployment ID is a string.
  const scalar: MetadataOwner = { deploymentInstance: { id: 'prod.vm.api' } };
  return [element, extension, shared, relation, two, none, scalar];
}

export function editContract(): MetadataOccurrenceEdit[] {
  const set: MetadataOccurrenceEdit = { action: 'set', block: 1, key: 'owner', occurrence: 2, value: ['a', { md: '**b**' }, true], grouping: 'repeat' };
  const remove: MetadataOccurrenceEdit = { action: 'remove', block: 2, key: 'owner' };
  const insert: MetadataOccurrenceEdit = { action: 'insert', block: 1, key: 'tier', value: false, position: { after: { key: 'owner', occurrence: 1 } } };
  // @ts-expect-error `remove` takes no value.
  const removeValue: MetadataOccurrenceEdit = { action: 'remove', block: 1, key: 'k', value: 'x' };
  // @ts-expect-error `insert` takes no occurrence.
  const insertOccurrence: MetadataOccurrenceEdit = { action: 'insert', block: 1, key: 'k', occurrence: 1, value: 'x' };
  // @ts-expect-error `set` needs a value.
  const setWithoutValue: MetadataOccurrenceEdit = { action: 'set', block: 1, key: 'k' };
  // @ts-expect-error A position names exactly one of `before` and `after`.
  const bothAnchors: MetadataOccurrenceEdit = { action: 'insert', block: 1, key: 'k', value: 'x', position: { before: { key: 'a', occurrence: 1 }, after: { key: 'b', occurrence: 1 } } };
  // @ts-expect-error Only `insert` takes a position.
  const setPosition: MetadataOccurrenceEdit = { action: 'set', block: 1, key: 'k', value: 'x', position: { before: { key: 'a', occurrence: 1 } } };
  // @ts-expect-error The grouping is one of preserve, array and repeat.
  const grouping: MetadataOccurrenceEdit = { action: 'set', block: 1, key: 'k', value: 'x', grouping: 'merge' };
  return [set, remove, insert, removeValue, insertOccurrence, setWithoutValue, bothAnchors, setPosition, grouping];
}

export function errorContract(error: unknown) {
  if (error instanceof MetadataOccurrenceError) {
    const field: string = error.field;
    const reason: MetadataOccurrenceReason = error.reason;
    const related: readonly RelatedConstruct[] | undefined = error.related;
    return { field, reason, related };
  }
  return undefined;
}

export function subjectContract(entry: MetadataSubjectEntry): string {
  const at = `${entry.file}:${entry.sourceRange.line}`;
  switch (entry.type) {
    case 'element': return entry.fqn + at;
    case 'relationship': return `${entry.sourceFqn} ${entry.bidirectional ? '<->' : '->'} ${entry.targetFqn}${at}`;
    case 'deploymentNode':
    case 'deploymentInstance': return entry.id + at;
    case 'deploymentRelationship': return `${entry.source.id} -> ${entry.target.id}${at}`;
  }
}
