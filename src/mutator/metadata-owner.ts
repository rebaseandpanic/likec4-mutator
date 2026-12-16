/**
 * Step 1 of the metadata occurrence read and write for the owner
 * (lc4m-15.79 ИНВ-8, Errors; D7): the shape of the `owner` object and the
 * form of the selector it holds, checked without a model so that the SDK,
 * `apply` and the CLI refuse a malformed owner with the same field and class
 * before any value check.
 */
import type { MetadataOwner, MetadataOwnerKey } from '../query/types.js';
import { checkSelectorForm, type DeploymentExtendSelector } from './deployment-ops.js';
import { checkAuthoredRelationshipPosition, checkExtendAddress, type ElementExtendSelector } from './extend-ops.js';
import { checkRelationshipExtendSelector } from './relationship-selector.js';
import { checkReferenceForm, InvalidWriteError, MetadataOccurrenceError, withFieldPrefix } from './write-checks.js';

/** The keys of an owner, in the order the error messages list them. */
export const METADATA_OWNER_KEYS: readonly MetadataOwnerKey[] = [
  'element', 'elementExtend', 'relationship', 'relationshipExtend',
  'deploymentNode', 'deploymentExtend', 'deploymentInstance', 'deploymentRelationship',
];

/** The owner keys whose selector is one string: an FQN or a deployment ID. */
const SCALAR_KEYS: ReadonlySet<MetadataOwnerKey> = new Set(['element', 'deploymentNode', 'deploymentInstance']);

/** Fields of the plain relationship selector, as the batch `updateRelationship` accepts them. */
const RELATIONSHIP_SELECTOR_FIELDS: ReadonlySet<string> = new Set(['source', 'target', 'matchKind', 'matchTitle', 'matchBidirectional', 'position']);

function describeValue(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return `a ${typeof value}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Check the shape of `owner` and the form of its selector.
 *
 * @param field - The input's field of the owner (`owner`, or the batch path)
 * @throws {MetadataOccurrenceError} `invalid-owner` on `field` when the owner
 *   is not an object with exactly one known key, on `field.<key>` when a
 *   scalar selector is not a non-empty string, and on `field.relationship.<f>`
 *   for a malformed plain relationship selector
 * @throws {InvalidWriteError} the released form check's refusal of any other
 *   selector, its field under `field.<key>`
 */
export function checkMetadataOwnerShape(owner: unknown, field = 'owner'): asserts owner is MetadataOwner {
  if (!isObject(owner)) {
    throw new MetadataOccurrenceError(field, 'invalid-owner', `expected an object with one of ${METADATA_OWNER_KEYS.join(', ')}, got ${describeValue(owner)}`);
  }
  const keys = Object.keys(owner);
  const unknown = keys.find(key => !(METADATA_OWNER_KEYS as readonly string[]).includes(key));
  if (unknown !== undefined) {
    throw new MetadataOccurrenceError(field, 'invalid-owner', `unknown owner key ${JSON.stringify(unknown)}; expected one of ${METADATA_OWNER_KEYS.join(', ')}`);
  }
  if (keys.length !== 1) {
    throw new MetadataOccurrenceError(field, 'invalid-owner',
      keys.length === 0 ? `expected one of ${METADATA_OWNER_KEYS.join(', ')}` : `expected exactly one owner key, got ${keys.join(', ')}`);
  }
  const key = keys[0] as MetadataOwnerKey;
  const selector = owner[key];
  const at = field + '.' + key;
  if (SCALAR_KEYS.has(key)) {
    if (typeof selector !== 'string' || selector === '') {
      throw new MetadataOccurrenceError(at, 'invalid-owner', selector === '' ? 'expected a non-empty string' : `expected a non-empty string, got ${describeValue(selector)}`);
    }
    return;
  }
  if (key === 'relationship') {
    checkRelationshipSelectorShape(selector, at);
    return;
  }
  try {
    switch (key) {
      case 'elementExtend':
        checkExtendAddress(selector, '');
        checkReferenceForm((selector as Partial<ElementExtendSelector>).fqn as string, 'fqn');
        return;
      case 'relationshipExtend':
        checkRelationshipExtendSelector(selector);
        return;
      case 'deploymentExtend':
        checkExtendAddress(selector, '');
        checkReferenceForm((selector as Partial<DeploymentExtendSelector>).node as string, 'node');
        return;
      case 'deploymentRelationship':
        checkSelectorForm(selector as Parameters<typeof checkSelectorForm>[0]);
        return;
    }
  } catch (error) {
    if (error instanceof InvalidWriteError) throw withFieldPrefix(error, at);
    throw error;
  }
}

/**
 * The plain relationship selector has no released form check: its shape is
 * the one the batch `updateRelationship` gives its selector fields (D7).
 */
function checkRelationshipSelectorShape(selector: unknown, at: string): void {
  if (!isObject(selector)) {
    throw new MetadataOccurrenceError(at, 'invalid-owner', `expected a relationship selector { source, target, ... }, got ${describeValue(selector)}`);
  }
  for (const key of Object.keys(selector)) {
    if (!RELATIONSHIP_SELECTOR_FIELDS.has(key)) {
      throw new MetadataOccurrenceError(`${at}.${key}`, 'invalid-owner', 'unknown relationship selector field');
    }
  }
  for (const key of ['source', 'target'] as const) {
    const value = selector[key];
    if (typeof value !== 'string' || value === '') {
      throw new MetadataOccurrenceError(`${at}.${key}`, 'invalid-owner',
        value === undefined || value === '' ? 'required non-empty string is missing' : `expected a non-empty string, got ${describeValue(value)}`);
    }
  }
  for (const key of ['matchKind', 'matchTitle'] as const) {
    const value = selector[key];
    if (value !== undefined && typeof value !== 'string') {
      throw new MetadataOccurrenceError(`${at}.${key}`, 'invalid-owner', `expected a string, got ${describeValue(value)}`);
    }
  }
  const bidirectional = selector['matchBidirectional'];
  if (bidirectional !== undefined && typeof bidirectional !== 'boolean') {
    throw new MetadataOccurrenceError(`${at}.matchBidirectional`, 'invalid-owner', `expected a boolean, got ${describeValue(bidirectional)}`);
  }
  try {
    checkAuthoredRelationshipPosition(selector['position']);
  } catch (error) {
    if (error instanceof InvalidWriteError) throw new MetadataOccurrenceError(`${at}.${error.field}`, 'invalid-owner', error.detail);
    throw error;
  }
}
