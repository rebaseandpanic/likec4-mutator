import { FIRST_CHAIN_SEGMENT_KEYS, LATER_CHAIN_SEGMENT_KEYS, checkStructuredStepInput, fields, record } from './flow-ops.js';
import type { ViewStepSpec } from './step-ops.js';
import { InvalidWriteError } from './write-checks.js';

export type ViewChainFirstSegmentSpec = Omit<ViewStepSpec, 'direction'>;
export type ViewChainSegmentSpec = Omit<ViewStepSpec, 'source' | 'direction'>;

export interface ViewChainSpec {
  segments: [ViewChainFirstSegmentSpec, ViewChainSegmentSpec, ...ViewChainSegmentSpec[]];
}

export interface ViewChainAddress {
  path: number[];
  text?: string;
}

export interface ViewChainSegmentAddress {
  path: number[];
  segment: number;
  text?: string;
}

export function checkViewChainSpec(value: unknown, field: string): asserts value is ViewChainSpec {
  const chain = record(value, field);
  fields(chain, ['segments'], field);
  const segmentField = `${field}.segments`;
  if (!Array.isArray(chain.segments)) throw new InvalidWriteError(segmentField, 'expected an array');
  if (chain.segments.length < 2) throw new InvalidWriteError(segmentField, 'expected at least two segments');
  for (const [index, segment] of chain.segments.entries()) {
    checkChainSegmentInput(segment, `${segmentField}[${index}]`, index === 0);
  }
}

export function checkChainSegmentInput(value: unknown, field: string, first: true): asserts value is ViewChainFirstSegmentSpec;
export function checkChainSegmentInput(value: unknown, field: string, first: false): asserts value is ViewChainSegmentSpec;
export function checkChainSegmentInput(value: unknown, field: string, first: boolean): asserts value is ViewChainFirstSegmentSpec | ViewChainSegmentSpec;
export function checkChainSegmentInput(value: unknown, field: string, first: boolean): void {
  if (first) checkStructuredStepInput(value, field, FIRST_CHAIN_SEGMENT_KEYS, ['source', 'target']);
  else checkStructuredStepInput(value, field, LATER_CHAIN_SEGMENT_KEYS, ['target']);
}

function checkAddress(value: unknown, hop: boolean): void {
  const address = record(value, 'address');
  fields(address, hop ? ['path', 'segment', 'text'] : ['path', 'text'], 'address');
  const { path, segment, text } = address;
  if (!Array.isArray(path) || path.length === 0) throw new InvalidWriteError('path', 'expected a nonempty path');
  for (const index of path) {
    if (!Number.isInteger(index) || index < 0) throw new InvalidWriteError('path', 'expected non-negative integers');
  }
  if (hop && (typeof segment !== 'number' || !Number.isInteger(segment) || segment < 0)) {
    throw new InvalidWriteError('segment', 'expected a non-negative integer');
  }
  if (text !== undefined && typeof text !== 'string') throw new InvalidWriteError('text', 'expected a string');
}

export function checkChainAddress(value: unknown): asserts value is ViewChainAddress {
  checkAddress(value, false);
}

export function checkHopAddress(value: unknown): asserts value is ViewChainSegmentAddress {
  checkAddress(value, true);
}
