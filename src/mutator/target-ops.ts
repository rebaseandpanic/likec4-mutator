/**
 * The edits of the target writes (lc4m-64 US-5): add, replace and remove
 * one target of a target list — a `style` / `rank` rule of a view, a shared
 * style of a `views` block, a global style or a style of a style group.
 * The written target is checked as one target of the released writes at
 * its place (`checkRuleTarget`), a `rank same` on the final list
 * (`targetParentChains`, `sameWrittenParents`), and the list is edited with
 * the minimal list edits (`list-edits.ts`).
 */
import type { ViewAstNode } from '../query/view-index.js';
import type { ViewReferenceResolver } from '../query/view-resolver.js';
import type { ItemWrite } from './item-ops.js';
import { addListItemEdit, endsInLineComment, listLayout, removeListItemEdit, replaceListItemEdit } from './list-edits.js';
import { sameWrittenParents, type RulePartAddress } from './rule-specs.js';
import { lineEndingOf, withLineEnding } from './text-edit.js';
import { targetAt, type RuleTargetList } from './view-address.js';
import { checkRuleTarget, InvalidWriteError, targetParentChains, type RuleSpecPlace } from './write-checks.js';

/** The place of a target list: what the target checks need. */
export interface TargetPlace {
  /** The text of the document that holds the list */
  fullText: string;
  /** The kind of the list's rule: a global style, a shared style and a style of a style group are `style` */
  kind: 'style' | 'rank';
  /** Whether the rule is a `rank` written with the value `same`, whose final list is checked for one written parent */
  same: boolean;
  /** Where the targets are checked and resolved */
  spec: RuleSpecPlace;
  resolver: ViewReferenceResolver;
}

/** The list node of the target list `list`. */
function listNode(list: RuleTargetList): ViewAstNode {
  const node = list.node.targets as ViewAstNode | undefined;
  if (!node) throw new Error(`internal: ${list.name} has no target list`);
  return node;
}

/** The text of the target `target` as written. */
function written(target: ViewAstNode): string {
  const text = target.$cstNode?.text;
  if (text === undefined) throw new Error('internal: a target without a CST node');
  return text;
}

/**
 * The target `text` as written: trimmed, with the line break that ends a
 * trailing `//` comment, so that the separator and the next target after
 * it stay tokens.
 */
function writtenTarget(text: string): string {
  const target = text.trim();
  return endsInLineComment(target) ? `${target}\n` : target;
}

/** `text` with the line endings the write gives it in the document `fullText`. */
function inDocument(text: string, fullText: string): string {
  return withLineEnding([{ offset: 0, end: 0, newText: text }], lineEndingOf(fullText))[0]!.newText;
}

/**
 * The `rank same` check of the final list `texts` (the values as written):
 * its element targets share one written parent, as the released `rank`
 * writes check it.  Nothing for another rule.
 *
 * @throws {InvalidWriteError} on `field`
 */
function checkSame(texts: readonly string[], place: TargetPlace, field: string): void {
  if (!place.same) return;
  if (!sameWrittenParents(targetParentChains(texts, place.kind, place.spec, place.resolver))) {
    throw new InvalidWriteError(
      field,
      `the element targets of 'rank same' must share one written parent (LikeC4 reports: All targets must have the same parent rank same); the list would be ${texts.join(', ')}`,
    );
  }
}

/**
 * The edit that adds the target `text` to `list`: before the target at
 * `before`, else at the end of the list.  The target is checked as one
 * target at its place, then a `rank same` on the final list.
 *
 * @throws {InvalidWriteError} on `before.index` / `before.text` or `target`
 */
export function addTargetEdits(list: RuleTargetList, text: string, before: RulePartAddress | undefined, place: TargetPlace): ItemWrite {
  const at = before === undefined ? undefined : list.targets.indexOf(targetAt(list, before, 'before'));
  checkRuleTarget(text, place.kind, place.spec, place.resolver, 'target');
  const target = writtenTarget(text);
  checkSame([...list.targets.map(written), target], place, 'target');
  const edit = addListItemEdit(listLayout(listNode(list), place.fullText), target, at);
  return { edits: [edit], removed: new Set(), field: 'target' };
}

/**
 * The edit that replaces the target at `address` of `list` by `text`; none
 * when the target is already written so, with the document's line endings
 * (the kept list is not re-judged).
 *
 * @throws {InvalidWriteError} on `<field>.index` / `<field>.text`, `target`,
 *   or `<field>` for a `rank same` the final list breaks
 */
export function updateTargetEdits(list: RuleTargetList, address: RulePartAddress, field: string, text: string, place: TargetPlace): ItemWrite {
  const old = targetAt(list, address, field);
  const target = writtenTarget(text);
  if (inDocument(target, place.fullText) === written(old)) return { edits: [], removed: new Set(), field: 'target' };
  checkRuleTarget(text, place.kind, place.spec, place.resolver, 'target');
  const i = list.targets.indexOf(old);
  checkSame(list.targets.map((t, k) => (k === i ? target : written(t))), place, field);
  const edit = replaceListItemEdit(listLayout(listNode(list), place.fullText), i, target);
  return { edits: [edit], removed: new Set([old]), field: 'target' };
}

/**
 * The edit that removes the target at `address` of `list`.
 *
 * @param remedy - What to do instead of removing the list's only target
 * @throws {InvalidWriteError} on `<field>.index` / `<field>.text`, or on
 *   `<field>` for the list's only target and a `rank same` the final list breaks
 */
export function removeTargetEdits(list: RuleTargetList, address: RulePartAddress, field: string, remedy: string, place: TargetPlace): ItemWrite {
  const old = targetAt(list, address, field);
  if (list.targets.length < 2) {
    throw new InvalidWriteError(field, `the target is the only one of ${list.name}, which would be left without targets; ${remedy}`);
  }
  const i = list.targets.indexOf(old);
  checkSame(list.targets.filter((_, k) => k !== i).map(written), place, field);
  const edit = removeListItemEdit(listLayout(listNode(list), place.fullText), i);
  return { edits: [edit], removed: new Set([old]), field: 'address' };
}
