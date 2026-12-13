/**
 * The input shape checks of rule part writes (lc4m-64 INV-1, INV-5, INV-7;
 * the form rows 13 and 40 of the lc4m-64 test matrix run them through the
 * transports).  Each check rejects a malformed input on its exact field
 * before any file is selected:
 * - a rule path is a dense non-empty list of integers from 0, and a
 *   condition path a dense list (`[]` is the whole condition): a hole is not
 *   an index (C3);
 * - an unknown key of a global style composite address is rejected on its
 *   own field, a key of an outer address a global style does not take on
 *   the address (W2).
 */
import { describe, expect, it } from 'vitest';
import { compositeAddressShape, ruleAddressShape, wherePatchShape } from '../../src/mutator/part-inputs.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';

/** The field `check` rejects on; undefined when it accepts. */
function rejectedOn(check: () => void): string | undefined {
  try {
    check();
  } catch (err) {
    if (err instanceof InvalidWriteError) return err.field;
    throw err;
  }
  return undefined;
}

describe('a path with a hole is not an address (C3)', () => {
  const sparse = [, 0];

  it('a rule address', () => {
    expect(rejectedOn(() => ruleAddressShape({ path: sparse }, 'address'))).toBe('address.path');
  });

  it('a rule address with an item', () => {
    expect(rejectedOn(() => compositeAddressShape({ path: sparse, item: { index: 0 } }, 'address', 'viewRule', 'item'))).toBe('address.path');
  });

  it('a condition path', () => {
    expect(rejectedOn(() => wherePatchShape({ at: sparse, remove: true }, 'patch.where'))).toBe('patch.where.at');
  });

  it('dense paths pass; [] only as a condition path (control)', () => {
    expect(rejectedOn(() => ruleAddressShape({ path: [1, 0] }, 'address'))).toBeUndefined();
    expect(rejectedOn(() => ruleAddressShape({ path: [] }, 'address'))).toBe('address.path');
    expect(rejectedOn(() => wherePatchShape({ at: [], remove: true }, 'patch.where'))).toBeUndefined();
  });
});

describe('the composite address of a global style (W2)', () => {
  it('rejects an unknown key on its own field', () => {
    expect(rejectedOn(() => compositeAddressShape({ target: { index: 0 }, typo: true }, 'address', 'style', 'target'))).toBe('address.typo');
  });

  it('rejects a known key a global style does not take on the address', () => {
    expect(rejectedOn(() => compositeAddressShape({ target: { index: 0 }, index: 0 }, 'address', 'style', 'target'))).toBe('address');
  });
});
