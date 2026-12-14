/** Structured authoring inputs for dynamic flow blocks and parts. */
import { GrammarUtils, type CstNode } from 'langium';
import type { ParsedDocument } from '../parser/types.js';
import type { ViewFlowAddress } from '../query/types.js';
import type { ViewDeclaration, ViewStepBlockPart, ViewStepStatementEntry } from '../query/view-index.js';
import type { ViewReferenceResolver } from '../query/view-resolver.js';
import type { WorkspaceIndex } from '../query/workspace-index.js';
import { BodyInsertions } from './body-layout.js';
import { checkViewChain, checkViewChainSpec, renderViewChain, type ViewChainSpec } from './chain-ops.js';
import { generateFlowBlock } from './codegen.js';
import { getNodeIndent } from './indent.js';
import { attachedStepStart, checkViewStep, stepText, type ViewStepSpec } from './step-ops.js';
import { lineEndingOf, type LineEnding, type TextEdit } from './text-edit.js';
import { formatFlowTitle, readTextInput } from './text-values.js';
import { InvalidWriteError } from './write-checks.js';

const ORDINARY = ['opt', 'loop', 'break', 'par', 'parallel'] as const;
const BRANCHES = ['if', 'when', 'else'] as const;
const HANDLERS = ['catch', 'finally'] as const;
type BranchKeyword = (typeof BRANCHES)[number];
type HandlerKeyword = (typeof HANDLERS)[number];

export interface ViewFlowBodySpec {
  title?: string;
  statements: Array<ViewStepSpec | ViewFlowSpec>;
}

export type ViewFlowBranchSpec = ViewFlowBodySpec & { keyword: BranchKeyword };
export type ViewFlowPartSpec = ViewFlowBodySpec & { keyword: BranchKeyword | HandlerKeyword };

export type ViewFlowSpec =
  | (ViewFlowBodySpec & { keyword: (typeof ORDINARY)[number] })
  | { keyword: 'alt'; title?: string; parts: ViewFlowBranchSpec[] }
  | (ViewFlowBodySpec & { keyword: 'try'; catch?: ViewFlowBodySpec; finally?: ViewFlowBodySpec });

export type ViewAuthoredStatement = ViewStepSpec | ViewChainSpec | ViewAuthoredFlowSpec;

export interface ViewAuthoredFlowBodySpec {
  title?: string;
  statements: ViewAuthoredStatement[];
}

export type ViewAuthoredFlowPartSpec = ViewAuthoredFlowBodySpec & { keyword: BranchKeyword | HandlerKeyword };

export type ViewAuthoredFlowSpec =
  | (ViewAuthoredFlowBodySpec & { keyword: (typeof ORDINARY)[number] })
  | { keyword: 'alt'; title?: string; parts: Array<ViewAuthoredFlowBodySpec & { keyword: BranchKeyword }> }
  | (ViewAuthoredFlowBodySpec & { keyword: 'try'; catch?: ViewAuthoredFlowBodySpec; finally?: ViewAuthoredFlowBodySpec });

export interface ViewFlowTitlePatch {
  title?: string | null;
}

export function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new InvalidWriteError(field, 'expected an object');
  }
  return value as Record<string, unknown>;
}

export function fields(value: object, keys: readonly string[], field: string): void {
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || !keys.includes(key)) {
      throw new InvalidWriteError(`${field}.${String(key)}`, 'unsupported field');
    }
  }
}

function list(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) throw new InvalidWriteError(field, 'expected an array');
  return value;
}

export function checkFlowPath(value: unknown, field: string): asserts value is number[] {
  const path = list(value, field);
  if (path.length === 0) throw new InvalidWriteError(field, 'expected a nonempty path');
  for (const [index, part] of path.entries()) {
    if (typeof part !== 'number' || !Number.isInteger(part) || part < 0) {
      throw new InvalidWriteError(`${field}[${index}]`, 'expected a non-negative integer');
    }
  }
}

export function checkFlowAddress(value: unknown, field = 'address'): asserts value is ViewFlowAddress {
  const address = record(value, field);
  fields(address, ['path', 'text'], field);
  checkFlowPath(address.path, `${field}.path`);
  if (address.text !== undefined && typeof address.text !== 'string') {
    throw new InvalidWriteError(`${field}.text`, 'expected a string');
  }
}

export function checkStepOptions(value: unknown): void {
  fields(record(value, 'opts'), ['path'], 'opts');
}

export function checkParallelOptions(value: unknown): void {
  fields(record(value, 'opts'), ['path', 'statements', 'steps'], 'opts');
}

function checkTitle(value: unknown, field: string): void {
  if (value === undefined) return;
  if (typeof value !== 'string') throw new InvalidWriteError(field, 'expected a plain string');
  readTextInput(value, field);
}

export function checkFlowTitlePatch(value: unknown): asserts value is ViewFlowTitlePatch {
  const patch = record(value, 'patch');
  fields(patch, ['title'], 'patch');
  if (patch.title !== null) checkTitle(patch.title, 'patch.title');
}

const STEP_TEXT = ['title', 'description', 'technology', 'notes', 'notation'] as const;
const STEP_STRINGS = ['kind', 'navigateTo', 'color', 'line', 'head', 'tail'] as const;
const STEP_ENDPOINTS = ['source', 'target'] as const;
const STEP_KEYS = ['source', 'target', 'direction', 'kindForm', ...STEP_TEXT, ...STEP_STRINGS] as const;
export const FIRST_CHAIN_SEGMENT_KEYS = STEP_KEYS.filter((key) => key !== 'direction');
export const LATER_CHAIN_SEGMENT_KEYS = FIRST_CHAIN_SEGMENT_KEYS.filter((key) => key !== 'source');

/** Validate an authored step or patch before the scope-dependent write checks. */
export function checkStructuredStep(value: unknown, field: string, patch = false): void {
  checkStructuredStepInput(value, field, STEP_KEYS, STEP_ENDPOINTS, patch);
}

export function checkStructuredStepInput(
  value: unknown, field: string, allowedKeys: readonly string[], endpoints: readonly ('source' | 'target')[], patch = false,
): void {
  const step = record(value, field);
  fields(step, allowedKeys, field);
  for (const key of endpoints) {
    if ((!patch || step[key] !== undefined) && (typeof step[key] !== 'string' || (!patch && step[key] === ''))) {
      throw new InvalidWriteError(`${field}.${key}`, 'expected a string');
    }
  }
  const direction = step.direction;
  if (direction !== undefined && direction !== 'forward' && direction !== 'backward') {
    throw new InvalidWriteError(`${field}.direction`, 'expected forward or backward');
  }
  const kindForm = step.kindForm;
  if (kindForm !== undefined && kindForm !== 'bracket' && kindForm !== 'dot') {
    throw new InvalidWriteError(`${field}.kindForm`, 'expected bracket or dot');
  }
  for (const key of STEP_STRINGS) {
    const value = step[key];
    if (value !== undefined && !(patch && value === null) && typeof value !== 'string') {
      throw new InvalidWriteError(`${field}.${key}`, 'expected a string');
    }
  }
  for (const key of STEP_TEXT) {
    const value = step[key];
    if (value !== undefined && !(patch && value === null)) readTextInput(value, `${field}.${key}`);
  }
}

export function checkAuthoredStatement(value: unknown, field: string, ancestors: ReadonlySet<object>): void {
  const statement = record(value, field);
  if ('keyword' in statement) checkFlow(statement, field, ancestors);
  else if ('segments' in statement) checkViewChainSpec(statement, field);
  else checkStructuredStep(statement, field);
}

/** An optional initial flow on a dynamic view, checked before creation. */
export function checkInitialViewSteps(value: unknown, type: unknown): asserts value is ViewAuthoredStatement[] | undefined {
  if (value === undefined) return;
  if (type !== 'dynamic') throw new InvalidWriteError('steps', 'only a dynamic view can have initial steps');
  for (const [index, statement] of list(value, 'steps').entries()) {
    checkAuthoredStatement(statement, `steps[${index}]`, new Set());
  }
}

export function checkViewFlowSpec(value: unknown): asserts value is ViewAuthoredFlowSpec {
  checkFlow(value, 'flow', new Set());
}

export function checkViewFlowPartSpec(value: unknown): asserts value is ViewAuthoredFlowPartSpec {
  checkPart(value, 'part', [...BRANCHES, ...HANDLERS], new Set());
}

function checkFlow(value: unknown, field: string, parents: ReadonlySet<object>): void {
  const flow = record(value, field);
  if (parents.has(flow)) throw new InvalidWriteError(field, 'a flow cannot contain itself');
  const ancestors = new Set([...parents, flow]);
  const keyword = flow.keyword;
  if (keyword === 'alt') {
    fields(flow, ['keyword', 'title', 'parts'], field);
    checkTitle(flow.title, `${field}.title`);
    for (const [index, part] of list(flow.parts, `${field}.parts`).entries()) {
      checkPart(part, `${field}.parts[${index}]`, BRANCHES, ancestors);
    }
  } else if (keyword === 'try') {
    fields(flow, ['keyword', 'title', 'statements', 'catch', 'finally'], field);
    checkBody(flow, field, ancestors);
    for (const handler of HANDLERS) {
      if (flow[handler] === undefined) continue;
      const at = `${field}.${handler}`;
      const part = record(flow[handler], at);
      fields(part, ['title', 'statements'], at);
      checkBody(part, at, ancestors);
    }
  } else {
    checkKeyword(keyword, ORDINARY, field);
    fields(flow, ['keyword', 'title', 'statements'], field);
    checkBody(flow, field, ancestors);
  }
}

function checkPart(value: unknown, field: string, allowed: readonly string[], ancestors: ReadonlySet<object>): void {
  const part = record(value, field);
  checkKeyword(part.keyword, allowed, field);
  fields(part, ['keyword', 'title', 'statements'], field);
  checkBody(part, field, ancestors);
}

function checkKeyword(keyword: unknown, allowed: readonly string[], field: string): void {
  if (typeof keyword !== 'string' || !allowed.includes(keyword)) {
    throw new InvalidWriteError(`${field}.keyword`, `expected one of ${allowed.join(', ')}`);
  }
}

function checkBody(value: Record<string, unknown>, field: string, ancestors: ReadonlySet<object>): void {
  checkTitle(value.title, `${field}.title`);
  for (const [index, child] of list(value.statements, `${field}.statements`).entries()) {
    checkAuthoredStatement(child, `${field}.statements[${index}]`, ancestors);
  }
}

export interface AuthoredChainLocation {
  path: number[];
  field: string;
}

interface AuthorContext {
  view: ViewDeclaration;
  resolver: ViewReferenceResolver;
  workspace: WorkspaceIndex;
  eol: LineEnding;
  chains: AuthoredChainLocation[];
}

type Renderer = (indent: string) => string;

function renderBody(ctx: AuthorContext, keyword: string, body: ViewAuthoredFlowBodySpec, field: string, path: number[]): Renderer {
  if (body.statements.length === 0) throw new InvalidWriteError(`${field}.statements`, 'a new body must contribute a step');
  const title = body.title === undefined ? undefined : formatFlowTitle(body.title, keyword, `${field}.title`);
  const children = body.statements.map((child, index) => {
    const at = `${field}.statements[${index}]`;
    const childPath = [...path, index];
    if ('keyword' in child) return renderViewFlow(ctx, child, at, keyword, childPath);
    if ('segments' in child) {
      const hops = checkViewChain(ctx.view, child, ctx.resolver, ctx.workspace, at);
      ctx.chains.push({ path: childPath, field: at });
      return renderViewChain(hops, ctx.eol);
    }
    return stepText(checkViewStep(ctx.view, child, ctx.resolver, ctx.workspace, at), ctx.eol);
  });
  return (indent) => generateFlowBlock(keyword, title, children, indent, ctx.eol);
}

export function renderViewFlow(ctx: AuthorContext, flow: ViewAuthoredFlowSpec, field: string, parent?: string, path: number[] = []): Renderer {
  if (isParallel(flow.keyword) && isParallel(parent)) {
    throw new InvalidWriteError(`${field}.keyword`, 'Nested parallel blocks are not allowed');
  }
  if (flow.keyword === 'alt') {
    if (flow.parts.length === 0) throw new InvalidWriteError(`${field}.parts`, 'an alternative needs a contributing branch');
    const title = flow.title === undefined ? undefined : formatFlowTitle(flow.title, 'alt', `${field}.title`);
    const children = flow.parts.map((branch, i) => renderBody(ctx, branch.keyword, branch, `${field}.parts[${i}]`, [...path, i]));
    return (indent) => generateFlowBlock('alt', title, children, indent, ctx.eol);
  }
  if (flow.keyword !== 'try') return renderBody(ctx, flow.keyword, flow, field, path);
  const body = renderBody(ctx, flow.keyword, flow, field, [...path, 0]);
  const handlers: Renderer[] = [];
  for (const keyword of HANDLERS) {
    const part = flow[keyword];
    if (part) handlers.push(renderBody(ctx, keyword, part, `${field}.${keyword}`, [...path, handlers.length + 1]));
  }
  return (indent) => [body(indent), ...handlers.map((render) => render(indent).slice(indent.length))].join(' ');
}

export function renderViewFlowPart(ctx: AuthorContext, part: ViewAuthoredFlowPartSpec): Renderer {
  return renderBody(ctx, part.keyword, part, 'part', []);
}

function isParallel(keyword: string | undefined): boolean {
  return keyword === 'par' || keyword === 'parallel';
}

export function flowPartInsertionEdits(
  doc: ParsedDocument, parent: ViewStepStatementEntry, index: number, render: Renderer,
  otherEdits: readonly TextEdit[] = [],
): TextEdit[] {
  const { fullText } = doc;
  const eol = lineEndingOf(fullText);
  const indent = getNodeIndent(parent.node, fullText);
  const next: ViewStepBlockPart | undefined = parent.parts[index];
  if (parent.keyword === 'alt') {
    const cst = parent.node.$cstNode;
    if (!cst || (next && !next.span)) throw new InvalidWriteError('path', 'the alternative has no recovered insertion boundary');
    const inserts = BodyInsertions.forBlock(cst as Parameters<typeof BodyInsertions.forBlock>[0], fullText, indent, eol);
    const snippet = render(inserts.innerIndent) + eol;
    if (next?.span) inserts.before(attachedStepStart(fullText, next.span.offset), snippet);
    else inserts.append(snippet);
    return inserts.apply(otherEdits);
  }

  const previous = parent.parts[index - 1]?.span;
  if (!previous) throw new InvalidWriteError('path', 'the try has no recovered insertion boundary');
  const end = previous.end;
  const newline = fullText.indexOf('\n', end);
  const textAfterPart = fullText.slice(end, newline === -1 ? fullText.length : newline);
  if (newline !== -1 && /^[ \t]*(\/\/[^\r\n]*)?\r?$/.test(textAfterPart)) {
    return [{ offset: newline + 1, end: newline + 1, newText: render(indent) + eol, preserveLineEndings: true }];
  }
  return [{ offset: end, end, newText: ' ' + render(indent).slice(indent.length), preserveLineEndings: true }];
}

/** Insert a carried part on its own line at a boundary in the original tree. */
export function movedPartInsertionEdits(
  doc: ParsedDocument, parent: ViewStepStatementEntry, anchor: ViewStepBlockPart | undefined,
  render: Renderer, otherEdits: readonly TextEdit[],
): TextEdit[] {
  const { fullText } = doc;
  const indent = getNodeIndent(parent.node, fullText);
  const eol = lineEndingOf(fullText);
  const cst = parent.node.$cstNode as CstNode | undefined;
  const fail = () => new InvalidWriteError('to', 'the destination has no recovered insertion boundary');
  if (!cst || parent.parts.some((part) => !part.span)) throw fail();
  if (parent.keyword === 'alt') {
    if (!GrammarUtils.findNodeForKeyword(cst, '{') || !GrammarUtils.findNodeForKeyword(cst, '}')) throw fail();
    const index = anchor ? parent.parts.indexOf(anchor) : parent.parts.length;
    return flowPartInsertionEdits(doc, parent, index, render, otherEdits);
  }
  const rendered = render(indent);
  const placement = (offset: number, end: number, newText: string): TextEdit[] =>
    [...otherEdits, { offset, end, newText, preserveLineEndings: true }];
  if (anchor?.span) {
    const start = attachedStepStart(fullText, anchor.span.offset);
    const lineStart = fullText.lastIndexOf('\n', start - 1) + 1;
    const leading = fullText.slice(lineStart, start);
    if (/^[ \t]*$/.test(leading)) return placement(lineStart, lineStart, rendered + eol);
    const separator = /[ \t]*$/.exec(leading)![0];
    return placement(start - separator.length, start, eol + rendered + eol + indent);
  }
  const end = parent.parts.at(-1)?.span?.end;
  if (end === undefined) throw fail();
  const newline = fullText.indexOf('\n', end);
  const tail = fullText.slice(end, newline === -1 ? undefined : newline);
  if (/^[ \t]*(\/\/[^\r\n]*)?\r?$/.test(tail)) {
    if (newline !== -1) return placement(newline + 1, newline + 1, rendered + eol);
    return placement(fullText.length, fullText.length, eol + rendered);
  }
  const separator = /^[ \t]*/.exec(tail)![0];
  return placement(end, end + separator.length, eol + rendered + eol + indent);
}
