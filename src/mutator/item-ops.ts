/**
 * The edits of the item writes (lc4m-64 US-1, US-2): add, update and remove
 * one item of an `include` / `exclude` rule of a view or of a global
 * predicate group.  An add and a remove are minimal list edits
 * (`list-edits.ts`); an update composes the expression, the `where`
 * (`where-edits.ts`) and the `with` (`with-edits.ts`) parts of the item into
 * one set of edits.  The final item is checked at its place
 * (`checkRuleItemAt`) before anything is written.
 */
import type { IncludeViewType, ParsedAstNode, ViewRuleKeyword } from '../parser/grammar.js';
import type { ViewAstNode, ViewRuleEntry } from '../query/view-index.js';
import { isIncompleteItem } from '../query/view-query.js';
import type { ViewReferenceResolver } from '../query/view-resolver.js';
import type { WorkspaceIndex } from '../query/workspace-index.js';
import { addListItemEdit, listLayout, removeListItemEdit, separatedEdit } from './list-edits.js';
import type { RuleItemPatch, RulePartAddress } from './rule-specs.js';
import { applyEdits, type TextEdit } from './text-edit.js';
import { itemAt } from './view-address.js';
import { landing, planWherePatch } from './where-edits.js';
import { planWithPatch, withLayout, type ItemClass } from './with-edits.js';
import {
  checkRuleItemAt,
  InvalidWriteError,
  isExactlyOne,
  RELATION_EXPRESSIONS,
  ruleItemProbe,
  type RuleBodyPlace,
  type WrittenRange,
} from './write-checks.js';

/** The place of the items of one rule: what the item checks and probes need. */
export interface ItemPlace {
  /** The text of the document that holds the rule */
  fullText: string;
  /** The rule types its items are parsed as: the view type, `element` for a predicate group, `dynamic` for a dynamic one */
  type: IncludeViewType;
  /** The body the items are checked in */
  body: RuleBodyPlace;
  resolver: ViewReferenceResolver;
  workspace: WorkspaceIndex;
}

/** The edits of one item write, with the nodes it replaces or removes on purpose and the field of a refused edit. */
export interface ItemWrite {
  edits: TextEdit[];
  removed: Set<object>;
  field: string;
}

const WITH_TYPES: ReadonlySet<string> = new Set(['FqnExprWith', 'RelationExprWith']);
const WHERE_TYPES: ReadonlySet<string> = new Set(['FqnExprWhere', 'RelationExprWhere']);

function an(kind: string): string {
  return kind === 'include' || kind === 'exclude' || kind === 'autoLayout' || kind === 'includeAncestors' ? 'an' : 'a';
}

/**
 * The rule `rule` as one with items: an `include` / `exclude`.
 *
 * @param what - How the rule is named in the error
 * @throws {InvalidWriteError} on `field` for a rule of another kind
 */
export function itemRule(rule: ViewRuleEntry, field: string, what: string): ViewRuleEntry & { kind: ViewRuleKeyword } {
  if (rule.kind !== 'include' && rule.kind !== 'exclude') {
    throw new InvalidWriteError(field, `${what} is ${an(rule.kind)} ${rule.kind} rule, which has no items; items belong to include and exclude rules`);
  }
  return rule as ViewRuleEntry & { kind: ViewRuleKeyword };
}

/** The item list node of the predicate rule `rule`. */
function listNode(rule: ViewRuleEntry): ViewAstNode {
  const list = (rule.node.exprs ?? rule.node.expr) as ViewAstNode | undefined;
  if (!list) throw new Error('internal: a predicate rule without an item list');
  return list;
}

function cstRange(node: ViewAstNode): { offset: number; end: number } {
  const cst = node.$cstNode;
  if (!cst) throw new Error('internal: an item node without a CST node');
  return { offset: cst.offset, end: cst.end };
}

/** The expression of the item `item`: below its `with` and `where`. */
function itemSubject(item: ViewAstNode): ViewAstNode {
  let subject = item;
  if (WITH_TYPES.has(subject.$type ?? '')) subject = subject.subject as ViewAstNode;
  if (WHERE_TYPES.has(subject.$type ?? '')) subject = subject.subject as ViewAstNode;
  return subject;
}

function classOf(node: { $type?: string }): ItemClass {
  return RELATION_EXPRESSIONS.has(node.$type ?? '') ? 'relation' : 'element';
}

/**
 * The edit that adds the item `text` to the rule `rule`: before the item at
 * `before`, else at the end of the rule.  The item is checked as an item of
 * a new rule of that kind at that place.
 *
 * @throws {InvalidWriteError} on `before.index` / `before.text` or `item`
 */
export function addItemEdits(rule: ViewRuleEntry & { kind: ViewRuleKeyword }, text: string, before: RulePartAddress | undefined, place: ItemPlace): ItemWrite {
  const at = before === undefined ? undefined : rule.items.indexOf(itemAt(rule, before, 'before'));
  const probe = ruleItemProbe(rule.kind, text, place.type);
  isExactlyOne(probe, { offset: 0, end: text.length }, 'item', 'item');
  const item = text.trim();
  checkRuleItemAt(
    { kind: rule.kind, text: item, place: place.body, resolver: place.resolver, workspace: place.workspace },
    [],
    { writesWith: false, writesIcon: false },
    { item: 'item' },
  );
  const edit = addListItemEdit(listLayout(listNode(rule), place.fullText), item, at);
  return { edits: [edit], removed: new Set(), field: 'item' };
}

/**
 * The edit that removes the item at `address` of the rule `rule`.
 *
 * @throws {InvalidWriteError} on `<field>.index` / `<field>.text`, or on
 *   `<field>` when it is the rule's only item
 */
export function removeItemEdits(rule: ViewRuleEntry & { kind: ViewRuleKeyword }, address: RulePartAddress, field: string, remedy: string, place: ItemPlace): ItemWrite {
  const item = itemAt(rule, address, field);
  if (rule.items.length < 2) {
    throw new InvalidWriteError(field, `the item is the only one of the ${rule.kind} rule, which would be left empty; ${remedy}`);
  }
  const edit = removeListItemEdit(listLayout(listNode(rule), place.fullText), rule.items.indexOf(item));
  return { edits: [edit], removed: new Set([item]), field: 'address' };
}

/**
 * The edits that patch the item at `address` of the rule `rule` with
 * `patch` (shape-checked by `itemPatchShape`): the expression replaced on
 * its own range, the `where` and the `with` planned against the item's
 * current layout, in the contexts of the old and the final expression
 * class.  The final item is checked at its place by `checkRuleItemAt`.
 * A `where` patch of an item the parser recovered without an operand
 * (`isIncompleteItem`) is refused, whatever the patch would make of it.
 *
 * @returns the edits; none when the item reads the same after the patch
 * @throws {InvalidWriteError} on `<field>.index` / `<field>.text`,
 *   `patch.expression`, `patch.where`, `patch.where.*`, `patch.with.*`
 */
export function updateItemEdits(rule: ViewRuleEntry & { kind: ViewRuleKeyword }, address: RulePartAddress, field: string, patch: RuleItemPatch, place: ItemPlace): ItemWrite {
  const item = itemAt(rule, address, field);
  const { fullText } = place;
  const subject = itemSubject(item);
  const subjectRange = cstRange(subject);
  const oldClass = classOf(subject);

  let expressionEdit: TextEdit | undefined;
  /** Where the written expression starts in the edit's text, after a separating space, and its length */
  let expressionLead = 0;
  let expressionLength = 0;
  let finalClass = oldClass;
  if (patch.expression !== undefined) {
    const probe = ruleItemProbe(rule.kind, patch.expression, place.type);
    const node: ParsedAstNode = isExactlyOne(probe, { offset: 0, end: patch.expression.length }, 'patch.expression', 'expression');
    if (WITH_TYPES.has(node.$type) || WHERE_TYPES.has(node.$type)) {
      throw new InvalidWriteError(
        'patch.expression',
        `${JSON.stringify(patch.expression)} holds a ${WITH_TYPES.has(node.$type) ? 'with' : 'where'}: the expression is written without them; patch them through where and with`,
      );
    }
    finalClass = classOf(node);
    // The same expression is no change: the kept parts are not re-judged and its references stay guarded.
    const text = patch.expression.trim();
    if (text !== fullText.slice(subjectRange.offset, subjectRange.end)) {
      // A space where the expression would join a neighbouring token (`include*` → `include a`).
      expressionEdit = separatedEdit(fullText, { offset: subjectRange.offset, end: subjectRange.end, newText: text });
      expressionLead = expressionEdit.newText.indexOf(text);
      expressionLength = text.length;
    }
  }

  const withPlan = patch.with === undefined ? undefined : planWithPatch(item, patch.with, { fullText, oldClass, finalClass });
  const otherEdits = [...(expressionEdit ? [expressionEdit] : []), ...(withPlan?.edits ?? [])];
  if (patch.where !== undefined && isIncompleteItem(item)) {
    throw new InvalidWriteError(
      'patch.where',
      `the item ${JSON.stringify(item.$cstNode?.text ?? '')} is incomplete: a relation without its element or a not without its operand; replace the rule or correct the source text`,
    );
  }
  const wherePlan = patch.where === undefined
    ? undefined
    : planWherePatch(item, patch.where, { fullText, kind: rule.kind, type: place.type, resolver: place.resolver, itemEdits: otherEdits });

  // The order where-edits applies them in: the condition edits, then the expression, then the `with`.
  const edits = [...(wherePlan?.edits ?? []), ...otherEdits];
  const itemRange = cstRange(item);
  const local = edits.map((e) => ({ ...e, offset: e.offset - itemRange.offset, end: e.end - itemRange.offset }));
  const before = fullText.slice(itemRange.offset, itemRange.end);
  const candidate = wherePlan?.candidate ?? applyEdits(before, local);

  const whereCount = wherePlan?.edits.length ?? 0;
  const written: WrittenRange[] = [...(wherePlan?.writtenRanges ?? [])];
  if (expressionEdit) {
    const at = landing(local, whereCount);
    written.push({ offset: at + expressionLead, end: at + expressionLead + expressionLength, field: 'patch.expression' });
  }
  const withBase = whereCount + (expressionEdit ? 1 : 0);
  for (const range of withPlan?.writtenRanges ?? []) {
    const at = landing(local, withBase + range.edit);
    written.push({ offset: at + range.offset, end: at + range.end, field: range.field });
  }

  const style = (patch.with?.style ?? {}) as Record<string, unknown>;
  const writesWith = patch.with !== undefined
    && (Object.entries(patch.with).some(([key, value]) => key !== 'style' && value !== null && value !== undefined)
      || Object.values(style).some((value) => value !== null && value !== undefined));
  const writesIcon = style.icon !== null && style.icon !== undefined;
  checkRuleItemAt(
    { kind: rule.kind, text: candidate, place: place.body, resolver: place.resolver, workspace: place.workspace },
    written,
    { before, writesWith, writesIcon },
    { patch: 'patch' },
  );
  wherePlan?.verify();
  if (candidate === before) return { edits: [], removed: new Set(), field: 'patch' };

  // The references the patch replaces on purpose: the old expression and the `with` properties it rewrites or removes.
  const removed = new Set<object>();
  if (expressionEdit) removed.add(subject);
  if (patch.with !== undefined) {
    const layout = withLayout(item, fullText);
    const touched = [
      ...Object.keys(patch.with).filter((key) => key !== 'style'),
      ...Object.keys(style).map((key) => `style.${key}`),
    ];
    for (const name of touched) for (const assignment of layout.fields.get(name) ?? []) removed.add(assignment.node);
  }
  return { edits, removed, field: expressionEdit ? 'patch.expression' : wherePlan ? 'patch.where' : 'patch.with' };
}
