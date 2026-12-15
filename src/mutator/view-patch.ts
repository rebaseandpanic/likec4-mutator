/**
 * Patch evaluation of a view update (lc4m-59 US-5, "Patch evaluation"): a
 * view update is checked as the final declaration after every field of
 * the patch is applied.  This module decides, before any edit, what the
 * final declaration's header clauses are — `of` (`target`) and `extends` —
 * and whether each clause-bearing field applies to the final type:
 *
 *  - a field set to a value applies only to a final type that has the
 *    clause (`variant`: dynamic; `target`, `extends`: element) and is
 *    refused on that field otherwise, never dropped;
 *  - a field set to `null` removes the clause when the declaration has it
 *    written, even when the final type lacks it; a `null` for a clause the
 *    declaration does not have is a no-op when the source or the final type
 *    allows the clause, and is refused on the field when neither does;
 *  - the final declaration has at most one of `of` and `extends`: a patch
 *    that would leave both is refused on the clause field it sets, on
 *    `target` when it sets both.
 */
import { GrammarUtils, type CstNode as LangiumCstNode } from 'langium';
import type { ViewType } from '../query/types.js';
import type { UpdateViewPatch } from './view-ops.js';
import type { ViewDeclaration, ViewsBlockEntry } from '../query/view-index.js';
import { viewsFolder } from './block-placement.js';
import { containerAllows, viewContainer } from './rule-specs.js';
import { viewName } from './view-address.js';
import { InvalidWriteError, type IncompatibleItem, type IncompatibleItemKind } from './write-checks.js';

/** The clause fields of a view update that this evaluation decides. */
export interface ViewClausePatch {
  target?: string | null;
  extends?: string | null;
  variant?: string | null;
}

/** A header clause of an element view: the keyword and the reference as written. */
export interface WrittenClause {
  readonly keyword: 'of' | 'extends';
  /** The reference as written */
  readonly text: string;
}

/**
 * What the final declaration does with one clause-bearing field:
 * `keep` it as written (or absent), `remove` the written clause, or `set`
 * it to the value the caller gave (checked by the caller: resolution,
 * parent rules, cycles).
 */
export type ClauseChange = { readonly kind: 'keep' } | { readonly kind: 'remove' } | { readonly kind: 'set'; readonly value: string };

/** The evaluated clauses of a view update. */
export interface ViewClausePlan {
  readonly target: ClauseChange;
  readonly extends: ClauseChange;
  readonly variant: ClauseChange;
  /**
   * The header clause of the final declaration: the one the patch sets, the
   * written one it keeps, or none
   */
  readonly finalClause: WrittenClause | undefined;
  /** Whether the header clause changes */
  readonly headerChanges: boolean;
  /**
   * The field a refusal of the header change is reported on: the clause
   * field the patch sets to a value (`target` when both), else the one it
   * clears; undefined when the header does not change
   */
  readonly field: 'target' | 'extends' | undefined;
}

const CLAUSE_TYPE = { target: 'element', extends: 'element', variant: 'dynamic' } as const satisfies Record<keyof ViewClausePatch, ViewType>;

/** The header clause written in `view`; undefined when none. */
export function writtenClause(view: ViewDeclaration): WrittenClause | undefined {
  const node = view.node as { viewOf?: { $cstNode?: { text: string } }; extends?: { $cstNode?: { text: string } } };
  if (node.viewOf?.$cstNode) return { keyword: 'of', text: node.viewOf.$cstNode.text };
  if (node.extends?.$cstNode) return { keyword: 'extends', text: node.extends.$cstNode.text };
  return undefined;
}

/**
 * Evaluate the clause-bearing fields of `patch` on `view` as the final
 * declaration of type `finalType` (the view's own type unless the patch
 * converts it), before any edit.
 *
 * @throws {InvalidWriteError} on `target`, `extends` or `variant`: a value
 *   for a clause the final type lacks; a `null` for a clause neither the
 *   source nor the final type allows and the declaration does not have; a
 *   final declaration with both `of` and `extends`
 */
export function evaluateViewClauses(view: ViewDeclaration, patch: ViewClausePatch, finalType: ViewType = view.type): ViewClausePlan {
  const written = writtenClause(view);
  const hasWritten = (field: keyof ViewClausePatch): boolean =>
    field === 'variant' ? view.properties.variant.length > 0 : written?.keyword === (field === 'target' ? 'of' : 'extends');

  const change = (field: keyof ViewClausePatch): ClauseChange => {
    const value = patch[field];
    if (value === undefined) return { kind: 'keep' };
    const type = CLAUSE_TYPE[field];
    if (value === null) {
      if (hasWritten(field)) return { kind: 'remove' };
      if (view.type === type || finalType === type) return { kind: 'keep' };
      throw new InvalidWriteError(field, lacks(field, view, finalType));
    }
    if (finalType !== type) throw new InvalidWriteError(field, lacks(field, view, finalType));
    return { kind: 'set', value };
  };

  const target = change('target');
  const extendsChange = change('extends');
  const variant = change('variant');

  const final = (field: 'target' | 'extends', clause: ClauseChange): string | undefined => {
    if (clause.kind === 'set') return clause.value;
    if (clause.kind === 'remove') return undefined;
    return hasWritten(field) ? written!.text : undefined;
  };
  const finalTarget = final('target', target);
  const finalExtends = final('extends', extendsChange);
  if (finalTarget !== undefined && finalExtends !== undefined) {
    const field = target.kind === 'set' ? 'target' : 'extends';
    const other = field === 'target' ? `'extends ${finalExtends}'` : `'of ${finalTarget}'`;
    throw new InvalidWriteError(
      field,
      `${viewName(view)} would have both 'of' and 'extends' (${other} ${field === 'target' && extendsChange.kind === 'set' ? 'is set too' : 'stays written'}): ` +
        "LikeC4's grammar allows one of them; clear the other clause in the same patch",
    );
  }
  const finalClause: WrittenClause | undefined = finalTarget !== undefined
    ? { keyword: 'of', text: finalTarget }
    : finalExtends !== undefined ? { keyword: 'extends', text: finalExtends } : undefined;
  const headerChanges = finalClause?.keyword !== written?.keyword || finalClause?.text !== written?.text;
  const field = !headerChanges ? undefined
    : target.kind === 'set' ? 'target'
      : extendsChange.kind === 'set' ? 'extends'
        : target.kind === 'remove' ? 'target' : 'extends';
  return { target, extends: extendsChange, variant, finalClause, headerChanges, field };
}

function lacks(field: keyof ViewClausePatch, view: ViewDeclaration, finalType: ViewType): string {
  const type = finalType === view.type ? `${article(view.type)} view` : `${article(view.type)} view converted to ${article(finalType)} view`;
  if (field === 'variant') return `${viewName(view)} is ${type}; only dynamic views have a variant`;
  return `${viewName(view)} is ${type}; only element views have ${field === 'target' ? "'of'" : "'extends'"}`;
}

/** The final `views` block of a view update (P4): the block the declaration is in after the whole patch. */
export function finalViewsBlock(view: ViewDeclaration, blocks: readonly ViewsBlockEntry[], { folder, block }: UpdateViewPatch): ViewsBlockEntry | undefined {
  if (block) return blocks.find((entry) => entry.file === block.file && entry.ordinal === block.index);
  if (folder === undefined || viewsFolder(folder) === viewsFolder(view.blockEntry.folder)) return view.blockEntry;
  const wanted = viewsFolder(folder);
  return blocks.find((block) => block.file === view.file && block.node.$cstNode !== undefined && viewsFolder(block.folder) === wanted);
}

/** One incompatible item of a conversion at `offset` of `fullText` (1-based line and column), its text on one line. */
export function incompatibleItemAt(fullText: string, file: string, offset: number, kind: IncompatibleItemKind, text: string): IncompatibleItem {
  const lineStart = fullText.lastIndexOf('\n', offset - 1) + 1;
  const line = fullText.slice(0, offset).split('\n').length;
  return { file, line, column: offset - lineStart + 1, kind, text: text.replace(/\s+/g, ' ').trim() };
}

/**
 * Whether a written rule fits the final type: a predicate item the caller
 * re-checks under the final view type (`checkViewRule` with the Binding rule
 * judging references), given its rule kind and text.
 */
export type PredicateItemCheck = (kind: 'include' | 'exclude', text: string) => boolean;

/** A range of the view's file. */
export interface TextRange {
  offset: number;
  end: number;
}

/** What the final declaration of a conversion shows by itself: see {@link staticConversionItems}. */
export interface StaticConversion {
  /** The items, at their positions before the write, in source order */
  items: IncompatibleItem[];
  /** The ranges of the items in the view's file: a reference inside one is not listed again */
  ranges: TextRange[];
  /**
   * The ranges the target type's grammar lacks — a rule kind, a step, a
   * clause, a variant: removed from a trial write only, so that the
   * references of the rest are judged under the target type
   */
  removals: TextRange[];
}

/**
 * The incompatible items of a conversion of `view` to `finalType` that the
 * final declaration itself shows (lc4m-59 US-4), at their positions before
 * the write, in source order: an unnamed source of another final type
 * (`unnamed`); a written `of`, `extends` or `variant` the patch keeps on a
 * final type without it (`clause`); a rule of a kind the final container
 * lacks, every `global predicate`, and each predicate item the final type
 * rejects (`rule`); a step outside a final dynamic view (`step`); and, when
 * the conversion crosses the deployment boundary, each shared style of the
 * final block (`shared-style`).  The view properties of LikeC4 1.60.0 other
 * than `variant` are common to the three types, and so is the `style` rule,
 * so no `property` item arises and a style rule is judged by its
 * references.  References — inside the view and incoming — are judged by
 * the caller.
 */
export function staticConversionItems(
  view: ViewDeclaration,
  fullText: string,
  finalType: ViewType,
  clauses: ViewClausePlan,
  finalBlock: ViewsBlockEntry | undefined,
  predicateFits: PredicateItemCheck,
): StaticConversion {
  const file = view.file ?? '';
  const result: StaticConversion = { items: [], ranges: [], removals: [] };
  const add = (range: TextRange, kind: IncompatibleItemKind, removed: boolean): void => {
    result.items.push(incompatibleItemAt(fullText, file, range.offset, kind, fullText.slice(range.offset, range.end)));
    result.ranges.push(range);
    if (removed) result.removals.push(range);
  };
  const nodeRange = (node: { $cstNode?: { offset: number; end: number } } | undefined): TextRange | undefined => {
    const cst = node?.$cstNode;
    return cst && { offset: cst.offset, end: cst.end };
  };
  const cst = view.node.$cstNode as LangiumCstNode | undefined;
  if (view.id === undefined && finalType !== 'element' && cst) {
    add({ offset: cst.offset, end: view.body?.$cstNode?.offset ?? cst.end }, 'unnamed', false);
  }
  const node = view.node as { viewOf?: { $cstNode?: TextRange }; extends?: { $cstNode?: TextRange } };
  const clauseItem = (keyword: 'of' | 'extends', reference: TextRange): void => {
    const keywordNode = cst && GrammarUtils.findNodeForKeyword(cst, keyword);
    let offset = keywordNode?.offset ?? reference.offset;
    add({ offset, end: reference.end }, 'clause', false);
    while (offset > 0 && (fullText[offset - 1] === ' ' || fullText[offset - 1] === '\t')) offset--;
    result.removals.push({ offset, end: reference.end });
  };
  if (finalType !== 'element') {
    if (node.viewOf?.$cstNode && clauses.target.kind === 'keep') clauseItem('of', node.viewOf.$cstNode);
    if (node.extends?.$cstNode && clauses.extends.kind === 'keep') clauseItem('extends', node.extends.$cstNode);
  }
  if (finalType !== 'dynamic' && clauses.variant.kind === 'keep') {
    for (const variant of view.properties.variant) {
      const range = nodeRange(variant);
      if (range) add(range, 'clause', true);
    }
  }
  const container = viewContainer(finalType);
  for (const rule of view.rules) {
    if (rule.kind === 'globalPredicate' || !containerAllows(container, rule.kind)) {
      const range = nodeRange(rule.node);
      if (range) add(range, 'rule', true);
      continue;
    }
    if (rule.kind !== 'include' && rule.kind !== 'exclude') continue;
    for (const predicate of rule.items) {
      const range = nodeRange(predicate);
      if (range && !predicateFits(rule.kind, fullText.slice(range.offset, range.end))) add(range, 'rule', false);
    }
  }
  if (finalType !== 'dynamic') {
    for (const step of view.steps) {
      if (step.parent) continue;
      const range = nodeRange(step.node);
      if (range) add(range, 'step', true);
    }
  }
  // The final block is in the view's file (P4); its styles are not edited, and no reference of the view is inside them.
  if ((view.type === 'deployment') !== (finalType === 'deployment')) {
    for (const style of finalBlock?.styles ?? []) {
      const range = nodeRange(style.node);
      if (range) result.items.push(incompatibleItemAt(fullText, file, range.offset, 'shared-style', fullText.slice(range.offset, range.end)));
    }
  }
  result.items.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.column - b.column);
  return result;
}

/**
 * The field of an `incompatible-conversion` refusal (contract "Machine
 * reasons"): `id` for an unnamed source; the clause field when every item
 * is that one written clause; else `type`.
 */
export function conversionField(items: readonly IncompatibleItem[]): string {
  if (items.some((entry) => entry.kind === 'unnamed')) return 'id';
  const [first] = items;
  if (items.length === 1 && first!.kind === 'clause') {
    return first!.text.startsWith('of ') ? 'target' : first!.text.startsWith('extends ') ? 'extends' : 'variant';
  }
  return 'type';
}

/** The type keywords a view update accepts. */
export const VIEW_TYPES: readonly ViewType[] = ['element', 'dynamic', 'deployment'];

/** `type` with its indefinite article: `an element`, `a dynamic`, `a deployment`. */
export function article(type: ViewType): string {
  return `${type === 'element' ? 'an' : 'a'} ${type}`;
}
