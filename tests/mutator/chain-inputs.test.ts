import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/index.js';
import {
  checkChainAddress, checkChainSegmentInput, checkHopAddress, checkViewChainSpec,
} from '../../src/mutator/chain-ops.js';
import { checkAuthoredStatement } from '../../src/mutator/flow-ops.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';

const first = { source: 'a', target: 'b' };
const later = { target: 'c' };
const chain = { segments: [first, later] };

function expectField(check: () => void, field: string, detail?: string): void {
  expect(check).toThrow(expect.objectContaining({ name: InvalidWriteError.name, field, ...(detail !== undefined && { detail }) }));
}

describe('chain input shape (row 1)', () => {
  it.each([
    ['non-object chain', null, 'chain'],
    ['extra chain field', { ...chain, extra: true }, 'chain.extra'],
    ['non-array segments', { segments: {} }, 'chain.segments', 'expected an array'],
    ['only one segment', { segments: [first] }, 'chain.segments', 'expected at least two segments'],
    ['non-object segment', { segments: [first, []] }, 'chain.segments[1]'],
    ['missing later target', { segments: [first, {}] }, 'chain.segments[1].target'],
    ['empty target', { segments: [first, { target: '' }] }, 'chain.segments[1].target'],
    ['missing first source', { segments: [{ target: 'b' }, later] }, 'chain.segments[0].source'],
    ['empty first source', { segments: [{ ...first, source: '' }, later] }, 'chain.segments[0].source'],
    ['explicit later source', { segments: [first, { ...later, source: 'b' }] }, 'chain.segments[1].source'],
    ['explicit first direction', { segments: [{ ...first, direction: 'forward' }, later] }, 'chain.segments[0].direction'],
    ['explicit later direction', { segments: [first, { ...later, direction: 'backward' }] }, 'chain.segments[1].direction'],
    ['unknown segment field', { segments: [first, { ...later, extra: true }] }, 'chain.segments[1].extra'],
    ['invalid nested step field', { segments: [first, { ...later, notes: false }] }, 'chain.segments[1].notes'],
  ] as const)('rejects %s', (_name, value, field, detail?: string) => {
    expectField(() => checkViewChainSpec(value, 'chain'), field, detail);
  });

  it.each([
    ['explicit source on a later segment', { ...later, source: undefined }, false, 'segment.source'],
    ['missing first target', { source: 'a' }, true, 'segment.target'],
    ['invalid kind spelling form', { ...later, kindForm: 'arrow' }, false, 'segment.kindForm'],
    ['invalid style field type', { ...first, color: 10 }, true, 'segment.color'],
  ] as const)('rejects a standalone segment with %s', (_name, value, isFirst, field) => {
    expectField(() => checkChainSegmentInput(value, 'segment', isFirst), field);
  });

  it('accepts all optional step fields and a kind form without a kind', () => {
    const firstSegment = { ...first, kindForm: 'dot' };
    const laterSegment = {
      ...later, kind: 'http', kindForm: 'bracket', title: { md: '**Read**' }, description: 'Loads data',
      technology: 'HTTP', notes: 'Note', notation: 'N', navigateTo: 'request', color: 'red', line: 'dashed',
      head: 'normal', tail: 'none',
    };
    expect(() => checkChainSegmentInput(firstSegment, 'segment', true)).not.toThrow();
    expect(() => checkChainSegmentInput(laterSegment, 'segment', false)).not.toThrow();
    expect(() => checkViewChainSpec({ segments: [firstSegment, laterSegment] }, 'chain')).not.toThrow();
  });
});

describe('authored statement dispatch (row 2)', () => {
  const field = 'flow.statements[0]';
  const flow = { keyword: 'opt' as const, statements: [first] };

  it.each([['flow', flow], ['chain', chain], ['step', first]] as const)('accepts a %s statement', (_kind, value) => {
    expect(() => checkAuthoredStatement(value, field, new Set())).not.toThrow();
  });

  it.each([
    ['keyword and segments', { ...flow, ...chain }, `${field}.segments`],
    ['segments and source', { ...chain, source: 'a' }, `${field}.source`],
    ['keyword and source', { ...flow, source: 'a' }, `${field}.source`],
    ['a non-object', 'a -> b', field],
  ] as const)('reports the field for %s', (_name, value, expected) => {
    expectField(() => checkAuthoredStatement(value, field, new Set()), expected);
  });

  it('keeps the released recursive flow error on the step field', () => {
    const app = LikeC4Mutator.fromFiles({
      'main.c4': `specification { element actor }
model {
  a = actor
  b = actor
}
views { dynamic view d { } }
`,
    });
    const outer = { keyword: 'opt' as const, statements: [{ ...flow, source: 'a' }] };
    expectField(() => app.addViewFlow('d', [0], outer), `${field}.source`);
  });
});

describe('chain and hop address shape (row 3)', () => {
  it.each([
    ['non-object address', [], 'address'],
    ['missing path', {}, 'path', 'expected a nonempty path'],
    ['non-array path', { path: 0 }, 'path', 'expected a nonempty path'],
    ['empty path', { path: [] }, 'path', 'expected a nonempty path'],
    ['negative index', { path: [0, -1] }, 'path', 'expected non-negative integers'],
    ['fractional index', { path: [1.5] }, 'path', 'expected non-negative integers'],
    ['non-string text guard', { path: [0], text: 1 }, 'text', 'expected a string'],
    ['unknown key', { path: [0], extra: true }, 'address.extra'],
  ] as const)('reports the field for %s', (_name, address, field, detail?: string) => {
    expectField(() => checkChainAddress(address), field, detail);
    const hopAddress = Array.isArray(address) ? address : { segment: 0, ...address };
    expectField(() => checkHopAddress(hopAddress), field, detail);
  });

  it('rejects a segment key in an insertion address', () => {
    expectField(() => checkChainAddress({ path: [0], segment: undefined }), 'address.segment');
  });

  it.each([
    ['missing', { path: [0] }],
    ['negative', { path: [0], segment: -1 }],
    ['fractional', { path: [0], segment: 1.5 }],
    ['non-numeric', { path: [0], segment: '1' }],
  ] as const)('rejects a %s removal segment', (_name, address) => {
    expectField(() => checkHopAddress(address), 'segment', 'expected a non-negative integer');
  });

  it('accepts a nested path and a string text guard for either address', () => {
    expect(() => checkChainAddress({ path: [0, 1, 0], text: 'a -> b -> c' })).not.toThrow();
    expect(() => checkHopAddress({ path: [0, 1, 0], segment: 0, text: 'a -> b' })).not.toThrow();
  });
});
