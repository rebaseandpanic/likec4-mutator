/**
 * `cutPart` (lc4m-15.87 US-2): whitespace touching a fixed range — the edit
 * of another field of the same write — stays, on either side of the
 * whitespace.
 */
import { describe, expect, it } from 'vitest';
import { cutPart } from '../../src/mutator/comment-ownership.js';

describe('cutPart leaves the whitespace that touches a fixed range', () => {
  it.each<[string, { offset: number; end: number }[], { offset: number; end: number; newText: string }]>([
    ['no fixed range: the spaces after the cut go with it', [], { offset: 0, end: 3, newText: '' }],
    ['a fixed range that starts right after the spaces: they stay', [{ offset: 3, end: 4 }], { offset: 0, end: 1, newText: '' }],
    ['a fixed range that starts inside the next token: the spaces go', [{ offset: 4, end: 5 }], { offset: 0, end: 3, newText: '' }],
  ])('%s', (_, fixed, expected) => {
    // Cut `a` out of `a  bc`: code follows on the line.
    expect(cutPart('a  bc', 0, 1, fixed)).toEqual(expected);
  });
});
