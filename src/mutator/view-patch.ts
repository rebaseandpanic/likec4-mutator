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
import type { ViewType } from '../query/types.js';
import type { ViewDeclaration } from '../query/view-index.js';
import { viewName } from './view-address.js';
import { InvalidWriteError } from './write-checks.js';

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
  const type = finalType === view.type ? `a ${view.type} view` : `a ${view.type} view converted to a ${finalType} view`;
  if (field === 'variant') return `${viewName(view)} is ${type}; only dynamic views have a variant`;
  return `${viewName(view)} is ${type}; only element views have ${field === 'target' ? "'of'" : "'extends'"}`;
}
