/**
 * The address resolvers shared by the view writers (INV-3): the view a
 * selector names — a view id or an unnamed view's address — in read and
 * write mode (P6), a rule by index and text guard (D22), and a
 * step statement by path, chain segment and text guard (D24).  Every
 * failure is an {@link InvalidWriteError} naming the field.
 */
import type { ViewAddress, ViewRuleAddress, ViewSelector, ViewsBlockAddress, ViewsBlockStyleAddress, ViewStepAddress } from '../query/types.js';
import { listValues } from '../query/view-index.js';
import type {
  ViewAstNode,
  ViewDeclaration,
  ViewIndex,
  ViewRuleEntry,
  ViewsBlockEntry,
  ViewStepBlockPart,
  ViewStepParent,
  ViewStepSegment,
  ViewStepStatementEntry,
} from '../query/view-index.js';
import { stepSegmentText } from '../query/view-query.js';
import type { RulePartAddress } from './rule-specs.js';
import { checkFile, InvalidWriteError, ViewIdentityError } from './write-checks.js';

/**
 * A value for a message: its JSON text, or — for a value JSON cannot write
 * (a `BigInt`, a symbol, a function, a circular object, `undefined`) — a
 * description of it, so that a malformed selector is reported as such.
 */
function quote(value: unknown): string {
  switch (typeof value) {
    case 'bigint':
      return `${value}n`;
    case 'symbol':
      return value.toString();
    case 'function':
      return 'a function';
    case 'undefined':
      return 'undefined';
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return Array.isArray(value) ? 'an array that cannot be written as JSON' : 'an object that cannot be written as JSON';
  }
}

/** Where a file names the declaration: `file:line`, or the document position when it has no name. */
function location(view: ViewDeclaration): string {
  const line = (view.node.$cstNode?.range?.start?.line ?? 0) + 1;
  return `${view.file ?? `document ${view.document}`}:${line}`;
}

/** How a view selector is resolved against the loaded files. */
export interface ViewSelectionContext {
  /**
   * The key of a file name, equal for a loaded name and an address naming
   * that file (`virtualDocumentKey` in a flat mutator, `workspaceKey` in a
   * bound one); throws for a name outside the workspace.
   */
  readonly fileKey: (file: string) => string;
  /**
   * Write mode, a string id with no authored declaration (P6, P3): whether
   * LikeC4 generates a view with that id.
   */
  readonly generatedView: (id: string) => 'generated' | 'unprovable' | 'not-generated';
}

/** Whether `value` is a positive integer. */
function isOccurrence(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

/**
 * Check the shape of a view selector (P6): a string, or an object with
 * exactly a string `file` and a positive integer `occurrence`.  Run before
 * any other check of a call that selects a view, for reads and writes alike.
 *
 * @throws {InvalidWriteError} without a reason on `field` (not a string or
 *   an object, a wrong set of keys), `<field>.file` (not a string) or
 *   `<field>.occurrence` (not a positive integer)
 */
export function checkViewSelector(selector: unknown, field: string): asserts selector is ViewSelector {
  if (typeof selector === 'string') return;
  if (typeof selector !== 'object' || selector === null || Array.isArray(selector)) {
    throw new InvalidWriteError(field, `expected a view id or an unnamed view address { file, occurrence }, got ${quote(selector)}`);
  }
  const keys = Object.keys(selector);
  if (keys.length !== 2 || !keys.includes('file') || !keys.includes('occurrence')) {
    throw new InvalidWriteError(field, `expected an unnamed view address with exactly { file, occurrence }, got ${quote(selector)}`);
  }
  const { file, occurrence } = selector as Record<string, unknown>;
  if (typeof file !== 'string') throw new InvalidWriteError(`${field}.file`, `expected a file name, got ${quote(file)}`);
  if (!isOccurrence(occurrence)) {
    throw new InvalidWriteError(`${field}.occurrence`, `expected a whole number from 1, got ${quote(occurrence)}`);
  }
}

/** A selector for messages: `'id'`, or `<file> #<occurrence>`. */
export function selectorText(selector: ViewSelector): string {
  return typeof selector === 'string' ? `'${selector}'` : `${selector.file} #${selector.occurrence}`;
}

/** A view declaration for messages: `view 'id'`, or `view <file> #<occurrence>` for an unnamed one. */
export function viewName(view: ViewDeclaration): string {
  return view.id !== undefined
    ? `view '${view.id}'`
    : `view ${view.occurrence !== undefined && view.file !== undefined ? `${view.file} #${view.occurrence}` : `at ${location(view)}`}`;
}

/** The unnamed element view at `address`, or why there is none: `file` (not one loaded file) or `occurrence` (past the end). */
function addressedView(views: ViewIndex, address: ViewAddress, ctx: ViewSelectionContext): ViewDeclaration | 'file' | 'occurrence' {
  let key: string;
  try {
    key = ctx.fileKey(address.file);
  } catch {
    return 'file';
  }
  const files = views.documents.flatMap(({ file }) => (file !== undefined && ctx.fileKey(file) === key ? [file] : []));
  if (files.length !== 1) return 'file';
  return views.declarations().find((view) => view.file === files[0] && view.occurrence === address.occurrence) ?? 'occurrence';
}

/**
 * The view a selector names (P6), in read mode: the first authored
 * declaration of a string id, or the addressed unnamed element view;
 * undefined when there is none.  Only the shape is refused, as
 * {@link checkViewSelector} refuses it.
 */
export function selectView(views: ViewIndex, selector: unknown, ctx: ViewSelectionContext, mode: 'read'): ViewDeclaration | undefined;
/**
 * The view a selector names (P6), in write mode: the one authored
 * declaration of a string id, or the addressed unnamed element view.
 *
 * @throws {InvalidWriteError} on `field` (or its parts) for a malformed
 *   selector (see {@link checkViewSelector}); on `field` for an id declared
 *   more than once (naming the declarations), an id LikeC4 generates
 *   (`generated-view`), an id whose generation cannot be determined
 *   (`generated-views-unavailable`) and an id no view has; on
 *   `<field>.file` for an address whose file is not one loaded file and on
 *   `<field>.occurrence` for one past the unnamed views of the file
 */
export function selectView(views: ViewIndex, selector: unknown, ctx: ViewSelectionContext, mode: 'write', field?: string): ViewDeclaration;
export function selectView(
  views: ViewIndex, selector: unknown, ctx: ViewSelectionContext, mode: 'read' | 'write', field = 'id',
): ViewDeclaration | undefined {
  checkViewSelector(selector, field);
  if (typeof selector !== 'string') {
    const found = addressedView(views, selector, ctx);
    if (typeof found !== 'string') return found;
    if (mode === 'read') return undefined;
    if (found === 'file') throw new InvalidWriteError(`${field}.file`, `${quote(selector.file)} is not one loaded file`);
    const count = views.declarations().filter((view) => view.occurrence !== undefined && view.file !== undefined &&
      ctx.fileKey(view.file) === ctx.fileKey(selector.file)).length;
    throw new InvalidWriteError(
      `${field}.occurrence`,
      `${selector.occurrence} is past the ${count} unnamed element view(s) of ${quote(selector.file)}`,
    );
  }
  const declarations = views.declarationsOf(selector);
  if (mode === 'read') return declarations[0];
  if (declarations.length > 1) {
    throw new InvalidWriteError(
      field,
      `view '${selector}' is declared ${declarations.length} times (${declarations.map(location).join(', ')}); a write cannot tell which one is meant`,
    );
  }
  if (declarations.length === 1) return declarations[0]!;
  const generated = selector === '' ? 'not-generated' : ctx.generatedView(selector);
  if (generated === 'generated') {
    throw new ViewIdentityError(field, 'generated-view', `view '${selector}' is generated by LikeC4 and has no authored declaration to write`);
  }
  if (generated === 'unprovable') {
    throw new ViewIdentityError(
      field, 'generated-views-unavailable', `whether LikeC4 generates a view '${selector}' cannot be determined from the loaded files`,
    );
  }
  throw new InvalidWriteError(
    field,
    selector === ''
      ? `${quote(selector)} is not a view id`
      : `no view '${selector}' is declared in the loaded files (an unnamed view is selected by its address { file, occurrence })`,
  );
}

/**
 * Require the selected `view` to be a dynamic view: only dynamic views have
 * steps (D52).
 *
 * @throws {InvalidWriteError} on `field` when it is an element or deployment view
 */
export function requireDynamicView(view: ViewDeclaration, field = 'id'): ViewDeclaration {
  if (view.type !== 'dynamic') {
    throw new InvalidWriteError(field, `${viewName(view)} is a ${view.type} view; only dynamic views have steps`);
  }
  return view;
}

/**
 * The rule at `address` in `view` (D178): `index` within the view's
 * top-level rules in source order, or `path` at any depth (`[i]`, `[i, j]`
 * for rule `j` of the group at `i`, …); when both are given they must name
 * the same rule (rejected on `<field>.path`, D199).  `text`, when given,
 * must equal the rule's source text as `getView` reports it.
 *
 * @param field - The address option (`address`, `before`, `from`): failures
 *                name `<field>`, `<field>.index`, `<field>.path` or `<field>.text`
 */
export function ruleAt(view: ViewDeclaration, address: ViewRuleAddress, field: string): ViewRuleEntry {
  if (typeof address !== 'object' || address === null) {
    throw new InvalidWriteError(field, `expected a rule address { index?, path?, text? }, got ${quote(address)}`);
  }
  const { index, path, text } = address;
  if (index === undefined && path === undefined) {
    throw new InvalidWriteError(field, `expected a rule address with an index or a path, got ${quote(address)}`);
  }
  let rule: ViewRuleEntry | undefined;
  if (index !== undefined) {
    if (!Number.isInteger(index) || index < 0 || index >= view.rules.length) {
      throw new InvalidWriteError(
        `${field}.index`,
        `${quote(index)} is not the index of a rule of ${viewName(view)}, which has ${view.rules.length} rule(s)`,
      );
    }
    rule = view.rules[index]!;
  }
  if (path !== undefined) {
    const found = ruleAtPath(view, path, `${field}.path`);
    if (rule && found !== rule) {
      throw new InvalidWriteError(`${field}.path`, `${quote(path)} and index ${index} name different rules of ${viewName(view)}`);
    }
    rule = found;
  }
  if (text !== undefined) {
    const actual = rule!.node.$cstNode?.text ?? '';
    if (text !== actual) {
      throw new InvalidWriteError(
        `${field}.text`,
        `${quote(text)} does not match rule ${quote(rule!.path)} of ${viewName(view)}, which reads ${quote(actual)}`,
      );
    }
  }
  return rule!;
}

/** Whether `path` is a rule path: a non-empty list of non-negative integers. */
function isRulePath(path: unknown): path is number[] {
  return Array.isArray(path) && path.length > 0 && path.every((i) => Number.isInteger(i) && i >= 0);
}

/** The rules of the container at `parentPath`: the view's top level (`[]`), or the group at that path. */
function containerRules(view: ViewDeclaration, parentPath: readonly number[], field: string, path: unknown): { group?: ViewRuleEntry; rules: ViewRuleEntry[] } {
  let rules = view.rules;
  let group: ViewRuleEntry | undefined;
  parentPath.forEach((i, depth) => {
    const rule = rules[i];
    if (!rule) {
      throw new InvalidWriteError(field, `${quote(path)}: ${quote(parentPath.slice(0, depth + 1))} is not a rule of ${viewName(view)}`);
    }
    if (rule.kind !== 'group') {
      throw new InvalidWriteError(field, `${quote(path)}: the rule at ${quote(rule.path)} is ${rule.kind === 'include' || rule.kind === 'exclude' ? 'an' : 'a'} ${rule.kind} rule, not a group; only groups hold rules`);
    }
    group = rule;
    rules = rule.members;
  });
  return { ...(group && { group }), rules };
}

/** The rule at `path` in `view`. */
function ruleAtPath(view: ViewDeclaration, path: unknown, field: string): ViewRuleEntry {
  if (!isRulePath(path)) throw new InvalidWriteError(field, `${quote(path)} is not a rule path: expected [i], [i, j], … with non-negative integers`);
  const { rules } = containerRules(view, path.slice(0, -1), field, path);
  const rule = rules[path[path.length - 1]!];
  if (!rule) throw new InvalidWriteError(field, `${quote(path)} is not a rule of ${viewName(view)}`);
  return rule;
}

/** Where a new rule goes (D178): its container — the view's top level or a group — and the rule it goes before. */
export interface RuleInsertion {
  /** The group the rule goes into; undefined for the view's top level */
  group?: ViewRuleEntry;
  /** The rule it goes before; undefined at the end of the container */
  before?: ViewRuleEntry;
  /** The new rule's path after the write */
  path: number[];
}

/**
 * Where a rule added to `view` goes: before the rule at `at.before` (an
 * address at any depth: the rule joins that rule's container), at the end
 * of the group at `at.into` (a group address), or at the end of the view's
 * top level when neither is given.
 *
 * @param fields - Error fields of the two options (`before`, `into`)
 */
export function ruleInsertion(
  view: ViewDeclaration,
  at: { before?: ViewRuleAddress; into?: ViewRuleAddress },
  fields: { before: string; into: string } = { before: 'before', into: 'into' },
): RuleInsertion {
  if (at.before !== undefined && at.into !== undefined) {
    throw new InvalidWriteError(fields.into, `give either ${fields.before} or ${fields.into}, not both`);
  }
  if (at.before !== undefined) {
    const before = ruleAt(view, at.before, fields.before);
    return { ...(before.parent && { group: before.parent }), before, path: before.path };
  }
  if (at.into !== undefined) {
    const group = ruleAt(view, at.into, fields.into);
    if (group.kind !== 'group') {
      throw new InvalidWriteError(fields.into, `the rule at ${quote(group.path)} is ${group.kind === 'include' || group.kind === 'exclude' ? 'an' : 'a'} ${group.kind} rule, not a group`);
    }
    return { group, path: [...group.path, group.members.length] };
  }
  return { path: [view.rules.length] };
}

/** A move destination (P19): a boundary in a container, resolved against the pre-move rules. */
export interface RuleBoundary {
  /** The container's path: `[]` for the view's top level, else a group's path */
  parentPath: number[];
  /** The group of the container; undefined for the view's top level */
  group?: ViewRuleEntry;
  /** Position in the container: before the rule at that index, or its end when it equals the container's length */
  terminal: number;
  /** The rule the moved one goes before; undefined at the container's end */
  before?: ViewRuleEntry;
}

/**
 * The boundary `to` in `view` (P19, D178): parent path plus terminal index,
 * in the pre-move state — before the rule at the terminal index of the
 * container at the parent path (`[]` the view, else a group at any depth),
 * or at its end when the index equals the container's length.
 *
 * @throws {InvalidWriteError} on `field` when `to` is not such a boundary
 */
export function ruleBoundary(view: ViewDeclaration, to: unknown, field: string): RuleBoundary {
  if (!isRulePath(to)) throw new InvalidWriteError(field, `${quote(to)} is not a boundary: expected [i], [i, j], … with non-negative integers`);
  const parentPath = to.slice(0, -1);
  const terminal = to[to.length - 1]!;
  const { group, rules } = containerRules(view, parentPath, field, to);
  if (terminal > rules.length) {
    throw new InvalidWriteError(field, `${quote(to)}: the container holds ${rules.length} rule(s); the last boundary is ${quote([...parentPath, rules.length])}`);
  }
  const before = rules[terminal];
  return { parentPath, ...(group && { group }), terminal, ...(before && { before }) };
}

/**
 * Whether moving the rule at `from` to the boundary `to` leaves it where it
 * is (P19): the same container, right before or right after itself.
 */
export function isOwnRuleBoundary(from: readonly number[], to: readonly number[]): boolean {
  const t = from[from.length - 1]!;
  const terminal = to[to.length - 1]!;
  return samePath(from.slice(0, -1), to.slice(0, -1)) && (terminal === t || terminal === t + 1);
}

/** Whether the boundary `to` lies inside the rule at `from` itself or one of its descendants (`from` is a prefix of `to`'s container path). */
export function isInsideRule(from: readonly number[], to: readonly number[]): boolean {
  const parent = to.slice(0, -1);
  return from.length <= parent.length && from.every((i, depth) => parent[depth] === i);
}

function samePath(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((i, depth) => b[depth] === i);
}

type WrittenStepList =
  | { kind: 'statements'; parent?: ViewStepParent; entries: readonly ViewStepStatementEntry[] }
  | { kind: 'branches'; parent: ViewStepStatementEntry; entries: readonly ViewStepBlockPart[] }
  | { kind: 'try-parts'; parent: ViewStepStatementEntry; entries: readonly ViewStepBlockPart[] };

function writtenStepList(view: ViewDeclaration, path: readonly number[], field: string): WrittenStepList {
  let list: WrittenStepList = { kind: 'statements', entries: view.steps };
  for (const index of path) {
    const parent: ViewStepParent | undefined = list.entries[index];
    if (!parent) throw new InvalidWriteError(field, `${quote(path)} does not name a container in ${viewName(view)}`);
    if ('form' in parent) {
      if (parent.form === 'step' || parent.form === 'chain') {
        throw new InvalidWriteError(field, `the statement at ${quote(parent.path)} has no child statements`);
      }
      if (parent.keyword === 'alt' || parent.keyword === 'try') {
        list = parent.keyword === 'alt'
          ? { kind: 'branches', parent, entries: parent.parts }
          : { kind: 'try-parts', parent, entries: parent.parts };
        continue;
      }
    }
    list = { kind: 'statements', parent, entries: parent.statements };
  }
  return list;
}

export type StepPathScope = 'legacy' | 'written';

function stepAddressList(
  view: ViewDeclaration, path: readonly number[], field: string, scope: StepPathScope, indexField?: string,
): WrittenStepList {
  if (!Array.isArray(path) || path.length === 0) {
    throw new InvalidWriteError(field, `${quote(path)} is not a step path with non-negative integers`);
  }
  for (const [index, item] of path.entries()) {
    if (!Number.isInteger(item) || item < 0) {
      if (indexField !== undefined) throw new InvalidWriteError(`${indexField}[${index}]`, 'expected a non-negative integer');
      throw new InvalidWriteError(field, `${quote(path)} is not a step path with non-negative integers`);
    }
  }
  if (scope === 'legacy' && (path.length > 2 || (path.length === 2 && view.steps[path[0]!]?.form !== 'parallel'))) {
    throw new InvalidWriteError(field, `${quote(path)} is not a top-level or parallel step path in ${viewName(view)}`);
  }
  return writtenStepList(view, path.slice(0, -1), field);
}

/** A boundary before an entry or at the end of its written list. */
export type StepBoundary = WrittenStepList & { index: number };

export function stepBoundary(
  view: ViewDeclaration, path: readonly number[], field: string, scope: StepPathScope = 'written', indexField?: string,
): StepBoundary {
  const list = stepAddressList(view, path, field, scope, indexField);
  const index = path.at(-1)!;
  if (index > list.entries.length) {
    throw new InvalidWriteError(field, `${quote(path)} is past the ${list.entries.length} entries of its container`);
  }
  return { ...list, index };
}

/** Select a branch or try part and optionally check its exact keyword-to-brace text. */
export function stepPartAt(view: ViewDeclaration, address: Pick<ViewStepAddress, 'path' | 'text'>, field: string): ViewStepBlockPart {
  if (typeof address !== 'object' || address === null || Array.isArray(address)) {
    throw new InvalidWriteError(field, `expected a part address { path, text? }, got ${quote(address)}`);
  }
  const { path, text } = address;
  const list = stepAddressList(view, path, `${field}.path`, 'written');
  const part = list.kind === 'statements' ? undefined : list.entries[path.at(-1)!];
  if (!part) throw new InvalidWriteError(`${field}.path`, `${quote(path)} does not address a branch or try part`);
  if (text !== undefined && part.text !== text) {
    throw new InvalidWriteError('text', `${quote(text)} does not match the part at ${quote(path)}, which reads ${quote(part.text)}`);
  }
  return part;
}

/** A step statement found by {@link stepAt}. */
export interface AddressedStep {
  statement: ViewStepStatementEntry;
  /** The enclosing parallel block used by the legacy writer. */
  parent?: ViewStepStatementEntry;
  /** The addressed chain segment; undefined when the whole statement is addressed */
  segment?: ViewStepSegment;
}

/**
 * Resolve a written statement at `address` in the dynamic view `view`.
 * The `legacy` scope addresses top-level statements and direct children of
 * top-level parallel blocks. The `written` scope also addresses statements
 * in nested flow bodies and inside alternative branches and try parts.
 * Use {@link stepPartAt} to select a part itself. A chain hop uses `segment`
 * at the chain's statement path. The optional `text` guard matches the exact
 * statement or segment text that `getView` reports.
 *
 * @param field - The address option (`address`, `from`): failures name
 *                `<field>`, `<field>.path`, `<field>.segment` or `<field>.text`;
 *                `''` names `path`, `segment` and `text` alone
 * @param indexField - Optional path-field prefix for errors on individual indices
 */
export function stepAt(
  view: ViewDeclaration, address: ViewStepAddress, field: string, scope: StepPathScope = 'legacy', indexField?: string,
): AddressedStep {
  if (typeof address !== 'object' || address === null || Array.isArray(address)) {
    throw new InvalidWriteError(field || 'address', `expected a step address { path, segment?, text? }, got ${quote(address)}`);
  }
  const { path, segment, text } = address;
  const sub = (key: string): string => (field === '' ? key : `${field}.${key}`);
  for (const key of Reflect.ownKeys(address)) {
    if (key !== 'path' && key !== 'segment' && key !== 'text') {
      throw new InvalidWriteError(sub(String(key)), 'unsupported field');
    }
  }
  const pathField = sub('path');
  const list = stepAddressList(view, path, pathField, scope, indexField);
  const statement = list.kind === 'statements' ? list.entries[path.at(-1)!] : undefined;
  if (!statement) throw new InvalidWriteError(pathField, `${quote(path)} does not address a step statement in ${viewName(view)}`);
  const parent = list.parent && 'form' in list.parent && list.parent.form === 'parallel' ? list.parent : undefined;

  let addressed: ViewStepSegment | undefined;
  if (segment !== undefined) {
    if (statement.form !== 'chain') {
      throw new InvalidWriteError(sub('segment'), `${quote(segment)}: the statement at ${quote(path)} is not a chain; only chain segments are addressed by number`);
    }
    if (!Number.isInteger(segment) || segment < 0 || segment >= statement.segments.length) {
      throw new InvalidWriteError(sub('segment'), `${quote(segment)} is not a segment of the chain at ${quote(path)}, which has ${statement.segments.length}`);
    }
    addressed = statement.segments[segment]!;
  }
  if (text !== undefined) {
    const actual = addressed ? stepSegmentText(addressed) : (statement.node.$cstNode?.text ?? '');
    if (text !== actual) {
      throw new InvalidWriteError(
        sub('text'),
        `${quote(text)} does not match the ${addressed ? `segment ${segment} of the chain` : 'step statement'} at ${quote(path)}, which reads ${quote(actual)}`,
      );
    }
  }
  return { statement, ...(parent && { parent }), ...(addressed && { segment: addressed }) };
}

/**
 * The `views` block at `address` (D179, P11): `file`, a loaded file, and
 * `index`, the 0-based position among the `views` blocks of that file.
 *
 * @param files - The loaded file names
 * @throws {InvalidWriteError} on `<field>`, `<field>.file` or `<field>.index`
 */
export function viewsBlockAt(views: ViewIndex, files: Iterable<string>, address: ViewsBlockAddress, field = 'block'): ViewsBlockEntry {
  if (typeof address !== 'object' || address === null) {
    throw new InvalidWriteError(field, `expected a views block address { file, index }, got ${quote(address)}`);
  }
  const { file, index } = address;
  checkFile(file, files, `${field}.file`);
  const blocks = views.blocks().filter((block) => block.file === file);
  if (!Number.isInteger(index) || index < 0 || index >= blocks.length) {
    throw new InvalidWriteError(`${field}.index`, `${quote(index)} is not the index of a views block of '${file}', which has ${blocks.length}`);
  }
  return blocks[index]!;
}

/**
 * The shared style at `address` of the `views` block `block` (P11):
 * `index` among its shared styles in source order; `text`, when given,
 * must equal the style's source text.
 *
 * @throws {InvalidWriteError} on `<field>`, `<field>.index` or `<field>.text`
 */
export function viewsBlockStyleAt(block: ViewsBlockEntry, address: ViewsBlockStyleAddress, field: string): ViewRuleEntry {
  if (typeof address !== 'object' || address === null) {
    throw new InvalidWriteError(field, `expected a shared style address { index, text? }, got ${quote(address)}`);
  }
  const { index, text } = address;
  const where = `the views block ${block.ordinal} of '${block.file}'`;
  if (!Number.isInteger(index) || index < 0 || index >= block.styles.length) {
    throw new InvalidWriteError(`${field}.index`, `${quote(index)} is not the index of a shared style of ${where}, which has ${block.styles.length}`);
  }
  const style = block.styles[index]!;
  if (text !== undefined) {
    const actual = style.node.$cstNode?.text ?? '';
    if (text !== actual) throw new InvalidWriteError(`${field}.text`, `${quote(text)} does not match shared style ${index} of ${where}, which reads ${quote(actual)}`);
  }
  return style;
}

/** A rule for messages: `the include rule at [0, 1]`. */
function ruleName(rule: ViewRuleEntry): string {
  return `the ${rule.kind} rule at ${quote(rule.path)}`;
}

/**
 * The part at `address` of `parts`, a list as the read reports it: `index`
 * its 0-based position, `text`, when given, its text as read.
 *
 * @throws {InvalidWriteError} on `<field>.index` (out of range) or `<field>.text` (stale)
 */
function partAt(parts: readonly ViewAstNode[], address: RulePartAddress, field: string, what: string, owner: string): ViewAstNode {
  const { index, text } = address;
  if (!Number.isInteger(index) || index < 0 || index >= parts.length) {
    throw new InvalidWriteError(`${field}.index`, `${quote(index)} is not the index of ${what} of ${owner}, which has ${parts.length}`);
  }
  const part = parts[index]!;
  if (text !== undefined) {
    const actual = part.$cstNode?.text ?? '';
    if (text !== actual) throw new InvalidWriteError(`${field}.text`, `${quote(text)} does not match ${what} ${index} of ${owner}, which reads ${quote(actual)}`);
  }
  return part;
}

/**
 * The item at `address` of the `include` / `exclude` rule `rule`, against its
 * current items ({@link ViewRuleEntry.items}: a trailing comma or an empty
 * position adds none).
 *
 * @param field - The item address (`address.item`, `before`): failures name `<field>.index` or `<field>.text`
 */
export function itemAt(rule: ViewRuleEntry, address: RulePartAddress, field: string): ViewAstNode {
  return partAt(rule.items, address, field, 'an item', ruleName(rule));
}

/**
 * A target list: the targets of a `style` / `rank` rule of a view, of a
 * shared style of a `views` block, of a global style or of a style of a
 * style group, in source order as the read reports them.
 */
export interface RuleTargetList {
  /** The node that holds the targets (its `targets` list) */
  node: ViewAstNode;
  /** The targets: a trailing comma or an empty position adds none */
  targets: ViewAstNode[];
  /** The rule entry of the list; undefined for a global style */
  rule?: ViewRuleEntry;
  /** The list for messages */
  name: string;
}

/** The target list of the `style` / `rank` rule (or shared style, or style of a style group) `rule`. */
export function ruleTargetList(rule: ViewRuleEntry, name = ruleName(rule)): RuleTargetList {
  const list = rule.node.targets as ViewAstNode | undefined;
  return { node: rule.node, targets: list ? listValues(list, 'value') : [], rule, name };
}

/**
 * The target at `address` of the list `list`, against its current targets.
 *
 * @param field - The target address (`address.target`, `before`): failures name `<field>.index` or `<field>.text`
 */
export function targetAt(list: RuleTargetList, address: RulePartAddress, field: string): ViewAstNode {
  return partAt(list.targets, address, field, 'a target', list.name);
}

/**
 * The target list of the shared style at `address` of the `views` block
 * `block` ({@link viewsBlockStyleAt}): a `global style` reference holds no
 * list and is rejected on `field`.
 *
 * @throws {InvalidWriteError} on `<field>`, `<field>.index` or `<field>.text`
 */
export function blockStyleListAt(block: ViewsBlockEntry, address: ViewsBlockStyleAddress, field: string): RuleTargetList {
  const style = viewsBlockStyleAt(block, address, field);
  const name = `shared style ${style.index} of the views block ${block.ordinal} of '${block.file}'`;
  if (style.kind !== 'style') {
    throw new InvalidWriteError(field, `${name} is a global style reference, which holds no targets`);
  }
  return ruleTargetList(style, name);
}
