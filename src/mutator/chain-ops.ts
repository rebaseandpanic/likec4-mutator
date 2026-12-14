import type { ParsedDocument } from '../parser/types.js';
import type { ViewStepInfo } from '../query/types.js';
import type { ViewAstNode, ViewDeclaration, ViewStepStatementEntry } from '../query/view-index.js';
import { buildViewSteps } from '../query/view-query.js';
import type { ViewReferenceResolver } from '../query/view-resolver.js';
import type { WorkspaceIndex } from '../query/workspace-index.js';
import { generateChainHop, generateStep, type GenerateStepOpts } from './codegen.js';
import { FIRST_CHAIN_SEGMENT_KEYS, LATER_CHAIN_SEGMENT_KEYS, checkStructuredStepInput, fields, record } from './flow-ops.js';
import { getNodeIndent } from './indent.js';
import { checkForwardViewHop, writtenStep, type StepUpdate, type ViewStepSpec } from './step-ops.js';
import { lineEndingOf, type LineEnding } from './text-edit.js';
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

type CheckedHop = Omit<GenerateStepOpts, 'indent'>;

export function checkViewChain(
  view: ViewDeclaration, chain: ViewChainSpec, resolver: ViewReferenceResolver, workspace: WorkspaceIndex, field: string,
): [CheckedHop, ...CheckedHop[]] {
  const [first, ...later] = chain.segments;
  const checked = checkForwardViewHop(view, first, first.source, resolver, workspace, `${field}.segments[0]`);
  const hops: [CheckedHop, ...CheckedHop[]] = [checked];
  let source = checked.target;
  for (const [index, hop] of later.entries()) {
    const next = checkForwardViewHop(view, hop, source, resolver, workspace, `${field}.segments[${index + 1}]`);
    hops.push(next);
    source = next.target;
  }
  return hops;
}

export function renderViewChain([first, ...later]: readonly [CheckedHop, ...CheckedHop[]], eol: LineEnding): (indent: string) => string {
  return (indent) => generateStep({ ...first, indent }, eol)
    + later.map((hop) => generateChainHop({ ...hop, indent }, eol)).join('');
}

/** Write the new hop at its boundary and leave the following connector and body intact. */
export function insertHopEdits(doc: ParsedDocument, statement: ViewStepStatementEntry, at: number, hop: CheckedHop): StepUpdate {
  const indent = getNodeIndent(statement.node, doc.fullText);
  const eol = lineEndingOf(doc.fullText);
  if (at > 0) {
    const offset = statement.segments[at - 1]!.end;
    return { edits: [{ offset, end: offset, newText: generateChainHop({ ...hop, indent }, eol) }], removed: new Set() };
  }
  const source = writtenStep(statement.segments[0]!.node).left?.modelElement as ViewAstNode | undefined;
  if (!source?.$cstNode) throw new InvalidWriteError('address', 'the chain has no written source range');
  const { offset, end } = source.$cstNode;
  return { edits: [{ offset, end, newText: generateStep({ ...hop, indent }, eol).slice(indent.length) }], removed: new Set([source]) };
}

/** Cut the hop without regenerating the following connector or the new first source. */
export function removeHopEdits(statement: ViewStepStatementEntry, index: number): StepUpdate {
  const { node, offset, end } = statement.segments[index]!;
  const { left, right } = writtenStep(node);
  const source = left?.modelElement as ViewAstNode | undefined;
  const target = right.modelElement as ViewAstNode | undefined;
  const removed = new Set<object>();
  for (const property of (node.custom as { props?: ViewAstNode[] } | undefined)?.props ?? []) {
    if (property.$type === 'RelationNavigateToProperty' && property.value) removed.add(property.value);
  }
  if (index > 0 && target) {
    removed.add(target);
    return { edits: [{ offset, end, newText: '' }], removed };
  }
  if (!source?.$cstNode || !target?.$cstNode) {
    throw new InvalidWriteError('address', 'the first hop has no written endpoint ranges');
  }
  removed.add(source);
  const edits = [{ offset: source.$cstNode.offset, end: target.$cstNode.offset, newText: '' }];
  if (target.$cstNode.end < end) edits.push({ offset: target.$cstNode.end, end, newText: '' });
  return { edits, removed };
}

/** Written kind and selected declaration of every surviving hop, in order. */
export function survivingHopKinds(statement: ViewStepStatementEntry, workspace: WorkspaceIndex) {
  return statement.segments.map(({ node }) => {
    const { kind, kindForm } = writtenStep(node);
    const defaults = kind === undefined ? undefined : workspace.relationshipKind(kind)?.defaults;
    const declaration = defaults?.file === undefined ? undefined : { file: defaults.file, range: defaults.sourceRange };
    return { kind, kindForm, declaration };
  });
}

/** Read the written directions at a leaf, including in an inactive flow body. */
export function chainHopsAt(view: ViewDeclaration, resolver: ViewReferenceResolver, path: readonly number[]): ViewStepInfo['direction'][] {
  let statements = buildViewSteps(view, resolver);
  for (let depth = 0; depth < path.length; depth++) {
    const statement = statements[path[depth]!];
    if (!statement) break;
    if (depth === path.length - 1) {
      if (statement.type === 'chain') return statement.segments.map((hop) => hop.direction);
      if (statement.type === 'step') return [statement.step.direction];
      break;
    }
    if (statement.type === 'parallel') {
      statements = statement.statements;
    } else if (statement.type === 'opaque' && statement.flow) {
      const { parts, statements: body } = statement.flow;
      if (parts.length === 0) {
        statements = body;
      } else {
        const part = parts[path[++depth]!];
        if (!part) break;
        statements = part.statements;
      }
    } else {
      break;
    }
  }
  throw new InvalidWriteError('path', `${JSON.stringify(path)} does not address a step or chain`);
}

interface ChainHopState {
  directions: readonly ViewStepInfo['direction'][];
  effective: boolean;
}

export function chainHopState(view: ViewDeclaration, resolver: ViewReferenceResolver, statement: ViewStepStatementEntry): ChainHopState {
  return {
    directions: chainHopsAt(view, resolver, statement.path),
    effective: resolver.stepContribution(view).effective(statement),
  };
}

/** Compare each surviving old hop to its position after the edit. */
export function checkSurvivingHops(
  before: ChainHopState, after: ChainHopState, map: (oldIndex: number) => number | undefined, field: string,
): void {
  for (const [index, direction] of before.directions.entries()) {
    const next = map(index);
    if (next === undefined) continue;
    if (direction !== after.directions[next]) throw new InvalidWriteError(field, `hop ${index} would change direction`);
    if (before.effective !== after.effective) throw new InvalidWriteError(field, `hop ${index} would change contribution`);
  }
}
