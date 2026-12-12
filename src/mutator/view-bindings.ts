/**
 * The binding proof of view identity writes (lc4m-59: the Binding rule,
 * P1, P2): for a rename, move, type conversion or `of` / `extends` change,
 * every reference of every interpretation that reads an edited file is
 * classified before the write and checked after it, per interpretation.
 *
 *  - **Interpretations.**  A flat mutator has one, `'default'`; a workspace
 *    mutator checks each project that reads an edited file, and each other
 *    project that reads a file one of them reads: a reference in a
 *    read-only shared file is checked in every project that reads it
 *    ({@link ViewBindingCheck.checkedInterpretations}).
 *  - **Physical keys (P2).**  A declaration is identified by its file and
 *    the offset of its name token — for an unnamed element view, the `view`
 *    keyword of its header — never by its id or FQN: two physical `app`
 *    declarations with one FQN have different keys.  A key before the write
 *    maps to a key after it through the staged carry of the edited files
 *    and, for text moved to another file, the carry of the move
 *    ({@link carryKey}).
 *  - **Proof (P1).**  A recovered reference with exactly one candidate
 *    declaration is a proven target; one with none, and no name in text the
 *    parser could not recover that equals one of its segments, is proven
 *    none; anything else is unprovable ({@link proveBinding}).
 *  - **Rule.**  A proven target must link to the same declaration after
 *    the write; a proven none must stay unresolved or link to the edited
 *    view only; an unprovable reference the operation affects refuses it
 *    ({@link ViewBindingCheck.requireBindingRule},
 *    {@link ViewBindingCheck.rejectUnprovable}).  A physical reference
 *    whose interpretations need different outcomes is refused as an
 *    `interpretation-conflict` ({@link ViewBindingCheck.rejectDivergentBindings}).
 */
import type { ParsedDocument } from '../parser/types.js';
import { referencePath, viewDeclarationLocation, type CatalogueEntry, type ReferenceCatalogue } from '../query/reference-catalogue.js';
import {
  pairReferencesByLocation,
  referenceLocationKey,
  type CarryReferenceLocation,
  type ReferenceLocation,
  type ReferenceSnapshot,
} from '../query/reference-snapshot.js';
import type { SourceRange } from '../query/types.js';
import { affectedNameHits, unmodelledInventory, type UnmodelledName, type UnmodelledNameClass } from '../query/unmodelled.js';
import type { ViewIndex } from '../query/view-index.js';
import {
  InvalidWriteError,
  projectReferenceError,
  ViewIdentityError,
  type ConflictingReference,
  type ReferenceBinding,
} from './write-checks.js';

/** The interpretation of a flat mutator. */
export const FLAT_INTERPRETATION = 'default';

/** One interpretation of the loaded files at one generation: the flat project, or one project of a workspace. */
export interface Interpretation {
  /** {@link FLAT_INTERPRETATION} in a flat mutator, else the project id */
  readonly project: string;
  /** The documents it reads, by loaded file name */
  readonly documents: ReadonlyMap<string, ParsedDocument>;
  readonly catalogue: ReferenceCatalogue;
  readonly snapshot: ReferenceSnapshot;
  readonly views: ViewIndex;
  /** A project of a workspace: an import names another project */
  readonly projectAware: boolean;
}

/** The files a project of a workspace reads. */
export interface ProjectFiles {
  readonly id: string;
  readonly files: readonly string[];
}

/**
 * What a reference links to, proven (P1): the one candidate declaration
 * (`key`, its key token, and `at`, the token's position), none, or not
 * provable.
 */
export type BindingProof =
  | { readonly kind: 'target'; readonly key: ReferenceLocation; readonly at: SourceRange }
  | { readonly kind: 'none' }
  | { readonly kind: 'unprovable' };

/**
 * The declaration the operation edits or selects, by its key token (P2)
 * before and after the write: absent before for a declaration the
 * operation creates, absent after for one it removes.
 */
export interface EditedDeclaration {
  readonly before?: ReferenceLocation;
  readonly after?: ReferenceLocation;
}

/** How the write carries locations, and what it rewrites on purpose (P2). */
export interface RewrittenText {
  /** The staged carry of the edited files */
  readonly carry: CarryReferenceLocation;
  /** The carry of text moved to another file (`renderMovedDeclaration(...).carry`), if any */
  readonly movedCarry?: CarryReferenceLocation;
  /**
   * The references the write rewrites on purpose, keyed by
   * `referenceLocationKey` of their location before the write: their
   * location after it
   */
  readonly sites?: ReadonlyMap<string, ReferenceLocation>;
  /**
   * The references whose scope the write changes (an `of` / `extends`
   * change: the bodies of the edited view and of the views extending it)
   */
  readonly rescoped?: (entry: CatalogueEntry) => boolean;
}

/** Whether two key tokens are the same: same file, same start. */
export function sameKey(a: ReferenceLocation, b: ReferenceLocation): boolean {
  return a.file === b.file && a.range.offset === b.range.offset;
}

/**
 * P2: the key a declaration's key token `key` has after the write — through
 * the staged `carry` of the edited files, else through `movedCarry` for
 * text moved to another file; undefined when the write deletes or rewrites
 * the token.
 */
export function carryKey(
  key: ReferenceLocation, carry: CarryReferenceLocation, movedCarry?: CarryReferenceLocation,
): ReferenceLocation | undefined {
  return carry(key) ?? movedCarry?.(key);
}

/** The unmodelled-name inventory of each interpretation, built once. */
const inventories = new WeakMap<Interpretation, readonly UnmodelledName[]>();

function inventoryOf(interpretation: Interpretation): readonly UnmodelledName[] {
  let inventory = inventories.get(interpretation);
  if (!inventory) {
    const documents = [...interpretation.documents].map(([file, parsed]) => ({ file, parsed }));
    inventory = unmodelledInventory(documents, interpretation.views, interpretation.projectAware);
    inventories.set(interpretation, inventory);
  }
  return inventory;
}

/** The names of text the parser could not recover in `interpretation` that equal one of `names`. */
function unrecoveredHits(interpretation: Interpretation, names: ReadonlySet<string>, nameClass: UnmodelledNameClass): UnmodelledName[] {
  // Unrecovered text matches every class: the class only narrows recovered places, which are not asked for here.
  return affectedNameHits(inventoryOf(interpretation), names, nameClass).filter((hit) => hit.place === 'unrecovered');
}

const VIEW_REFERENCES: ReadonlySet<string> = new Set(['ViewRef', 'ElementViewRef', 'DynamicViewRef']);

/**
 * P1: what the recovered reference `entry` of `interpretation` links to.
 * The candidates are the declarations its grammatical reference type
 * admits (`ReferenceCatalogue.physicalTarget`): one is a proven target;
 * several are unprovable; none is proven none only when no name of text
 * the parser could not recover equals a segment of the reference.
 */
export function proveBinding(entry: CatalogueEntry, interpretation: Interpretation): BindingProof {
  const physical = interpretation.catalogue.physicalTarget(entry);
  if (physical.kind === 'target') {
    const { file, range } = physical.location;
    return { kind: 'target', key: { file, range: { offset: range.offset, end: range.end } }, at: range };
  }
  if (physical.kind === 'ambiguous') return { kind: 'unprovable' };
  const view = VIEW_REFERENCES.has(entry.node.$type ?? '');
  const names = new Set(view ? [entry.text] : referencePath(entry).split('.'));
  return unrecoveredHits(interpretation, names, view ? 'view' : 'element').length === 0 ? { kind: 'none' } : { kind: 'unprovable' };
}

/** The binding of a proven reference, for a conflict (see {@link ReferenceBinding}). */
function bindingOf(project: string, proof: Exclude<BindingProof, { kind: 'unprovable' }>, edited: ReferenceLocation | undefined): ReferenceBinding {
  if (proof.kind === 'none') return { project, binding: 'none' };
  if (edited && sameKey(proof.key, edited)) return { project, binding: 'edited' };
  return { project, binding: 'other', file: proof.key.file, line: proof.at.line + 1, column: proof.at.column + 1 };
}

/** A reference the Binding rule refuses in one interpretation. */
interface Violation {
  readonly project: string;
  readonly entry: CatalogueEntry;
  readonly detail: string;
}

/** One physical reference across the interpretations that read it. */
interface PhysicalReference {
  readonly item: Omit<ConflictingReference, 'bindings'>;
  readonly bindings: ReferenceBinding[];
  readonly refused: Set<string>;
}

/**
 * The Binding rule of one view identity write, across every interpretation
 * of the files it edits.  The write's verification calls
 * {@link requireBindingRule} once per interpretation, then
 * {@link rejectDivergentBindings} before anything is published.
 */
export class ViewBindingCheck {
  private readonly references = new Map<string, PhysicalReference>();
  private readonly violations: Violation[] = [];
  private readonly unprovable: Violation[] = [];

  /**
   * @param projects       - The projects of a workspace mutator; undefined for a flat one
   * @param interpretation - The interpretation of a project (or of {@link FLAT_INTERPRETATION}) before the write
   */
  constructor(
    private readonly projects: readonly ProjectFiles[] | undefined,
    private readonly interpretation: (project: string) => Interpretation,
  ) {}

  /** The interpretations a write of `files` affects: the flat one, or each project that reads any of them. */
  affectedInterpretations(files: Iterable<string>): string[] {
    if (!this.projects) return [FLAT_INTERPRETATION];
    const edited = [...files];
    return this.projects.filter(({ files: read }) => edited.some((file) => read.includes(file))).map(({ id }) => id);
  }

  /**
   * The interpretations whose references a write of `files` is checked in
   * (spec "Write permissions"): those of {@link affectedInterpretations},
   * and every other project that reads a file one of them reads — a
   * reference in a read-only shared file is one physical reference in
   * every project that reads it, whose bindings must all be proven.
   */
  checkedInterpretations(files: Iterable<string>): string[] {
    const affected = this.affectedInterpretations(files);
    if (!this.projects) return affected;
    const read = new Set(this.projects.filter(({ id }) => affected.includes(id)).flatMap(({ files: projectFiles }) => projectFiles));
    return this.projects.filter(({ files: projectFiles }) => projectFiles.some((file) => read.has(file))).map(({ id }) => id);
  }

  /**
   * Apply the Binding rule to every reference of `before` that survives the
   * write (paired through `rewritten`; references in deleted text are left
   * out), and record each one's binding for
   * {@link rejectDivergentBindings}, which refuses what this records:
   *  - proven to link to one declaration: must link to the same one after
   *    the write (the edited declaration's key after the write when it
   *    linked to the edited one), else it would lose its binding, or become
   *    ambiguous;
   *  - proven to link to nothing: must stay unresolved, or link to the
   *    edited declaration only;
   *  - not provable: refused when the write affects it (P1) — it lies in
   *    text rewritten on purpose or moved, or its scope changes
   *    (`rewritten.rescoped`); one affected by the old or new view id is
   *    refused by {@link rejectUnprovable}.
   *
   * @param before - The interpretation before the write
   * @param after  - The same interpretation after it
   */
  requireBindingRule(before: Interpretation, after: Interpretation, rewritten: RewrittenText, edited: EditedDeclaration): void {
    const pairs = pairReferencesByLocation(before.snapshot, after.snapshot, rewritten.carry, {
      ...(rewritten.movedCarry && { movedCarry: rewritten.movedCarry }),
      ...(rewritten.sites && { rewritten: rewritten.sites }),
    });
    const affected = (entry: CatalogueEntry): boolean => {
      const location = { file: entry.file, range: entry.range };
      return rewritten.sites?.has(referenceLocationKey(location)) === true
        || (rewritten.carry(location) === undefined && rewritten.movedCarry?.(location) !== undefined)
        || rewritten.rescoped?.(entry) === true;
    };
    for (const [old, current] of pairs) {
      const was = proveBinding(old.entry, before);
      if (was.kind === 'unprovable') {
        if (affected(old.entry)) {
          this.unprovable.push({ project: before.project, entry: old.entry, detail: 'cannot be proved to retain its original binding' });
        }
        continue;
      }
      const reference = this.record(old.entry, bindingOf(before.project, was, edited.before));
      const refuse = (detail: string) => {
        reference.refused.add(before.project);
        this.violations.push({ project: before.project, entry: old.entry, detail });
      };
      if (!current) {
        refuse('has no identifiable authored site after this edit');
        continue;
      }
      const now = proveBinding(current.entry, after);
      if (was.kind === 'target') {
        const expected = edited.before && sameKey(was.key, edited.before)
          ? edited.after
          : carryKey(was.key, rewritten.carry, rewritten.movedCarry);
        if (now.kind === 'unprovable') refuse('would become ambiguous');
        else if (now.kind !== 'target' || !expected || !sameKey(now.key, expected)) refuse('would lose its binding');
      } else if (now.kind === 'unprovable') {
        refuse('would become ambiguous');
      } else if (now.kind === 'target' && !(edited.after && sameKey(now.key, edited.after))) {
        refuse('would link to another declaration');
      }
    }
  }

  /**
   * Refuse on `field` when, in `interpretation`, a reference the operation
   * affects by the view ids `names` (its old and new ids) cannot be proved
   * (P1): a name in text the parser could not recover, or a recovered view
   * reference written as one of them with several candidates.  The refusal
   * names the first in source order, in the released form ("cannot be
   * proved to retain its original binding").
   */
  rejectUnprovable(interpretation: Interpretation, names: ReadonlySet<string>, field: string): void {
    const detail = 'cannot be proved to retain its original binding';
    const ambiguous = interpretation.catalogue.entries().find((entry) =>
      VIEW_REFERENCES.has(entry.node.$type ?? '') && names.has(entry.text) && proveBinding(entry, interpretation).kind === 'unprovable');
    if (ambiguous) throw projectReferenceError(interpretation.project, field, ambiguous, detail);
    const [hit] = unrecoveredHits(interpretation, names, 'view');
    if (!hit) return;
    const text = interpretation.documents.get(hit.file)?.fullText ?? '';
    const first = hit.segments[0]!;
    const last = hit.segments.at(-1)!;
    const range = { offset: first.offset, end: last.offset + last.name.length, line: hit.line - 1, column: first.offset - (text.lastIndexOf('\n', first.offset - 1) + 1) };
    throw projectReferenceError(interpretation.project, field, {
      file: hit.file, range, description: 'name in text the parser could not recover', text: hit.segments.map(({ name }) => name).join('.'),
    }, detail);
  }

  /**
   * Refuse what {@link requireBindingRule} recorded, on `field`: first an
   * affected reference that cannot be proved, in the released form; then, as a
   * {@link ViewIdentityError} `interpretation-conflict`, every physical
   * reference the rule refuses in some interpretation while its bindings
   * differ across the interpretations that read it (spec "Edge cases":
   * `edited` in one, `other` or `none` in another, or two other
   * declarations), with its binding in each; then the first reference it
   * refuses, in the released form.
   */
  rejectDivergentBindings(field: string): void {
    // P1: an affected reference that cannot be proved refuses the write before any bindings are formed.
    const [unprovable] = this.unprovable;
    if (unprovable) throw projectReferenceError(unprovable.project, field, unprovable.entry, unprovable.detail);
    const differ = (bindings: readonly ReferenceBinding[]): boolean =>
      new Set(bindings.map(({ project: _, ...binding }) => JSON.stringify(binding))).size > 1;
    const conflicts = [...this.references.values()]
      .filter(({ bindings, refused }) => refused.size > 0 && differ(bindings))
      .map(({ item, bindings }): ConflictingReference => ({ ...item, bindings: [...bindings] }));
    if (conflicts.length > 0) {
      throw new ViewIdentityError(
        field, 'interpretation-conflict',
        `${conflicts.length === 1 ? 'a reference' : `${conflicts.length} references`} would need different outcomes in the projects that read ${conflicts.length === 1 ? 'it' : 'them'}`,
        { conflicts },
      );
    }
    const [first] = this.violations;
    if (first) throw projectReferenceError(first.project, field, first.entry, first.detail);
  }

  /**
   * The view references a rename of the declaration keyed `edited`, whose
   * id is `id`, rewrites (US-1): each physical `ViewRef` / `ElementViewRef`
   * / `DynamicViewRef` occurrence written as `id` in an interpretation that
   * a write of `files` checks ({@link checkedInterpretations}) whose proofs
   * (P1) link it to the edited declaration in at least one interpretation
   * that reads its file, and to it or to nothing in every other.  Any other
   * occurrence stays as written: one that links to another declaration in
   * some interpretation and to the edited one in another is refused by the
   * write's verification ({@link requireBindingRule}, then
   * {@link rejectDivergentBindings}, `interpretation-conflict`), one that
   * cannot be proved by {@link rejectUnprovable}.  Whether a `none` stays
   * `none` or links to the edited declaration after the new text is checked
   * after the write, by {@link requireBindingRule}.
   *
   * @returns The occurrences to rewrite, each once, in the order the
   *   interpretations list them
   */
  referencesToRename(id: string, edited: ReferenceLocation, files: Iterable<string>): CatalogueEntry[] {
    const occurrences = new Map<string, { entry: CatalogueEntry; proofs: BindingProof[] }>();
    for (const project of this.checkedInterpretations(files)) {
      const interpretation = this.interpretation(project);
      for (const entry of interpretation.catalogue.entries()) {
        if (!VIEW_REFERENCES.has(entry.node.$type ?? '') || entry.text !== id) continue;
        const key = JSON.stringify([entry.file, entry.range.offset, entry.role]);
        let occurrence = occurrences.get(key);
        if (!occurrence) {
          occurrence = { entry, proofs: [] };
          occurrences.set(key, occurrence);
        }
        occurrence.proofs.push(proveBinding(entry, interpretation));
      }
    }
    const linksEdited = (proof: BindingProof): boolean => proof.kind === 'target' && sameKey(proof.key, edited);
    return [...occurrences.values()]
      .filter(({ proofs }) => proofs.some(linksEdited) && proofs.every((proof) => proof.kind === 'none' || linksEdited(proof)))
      .map(({ entry }) => entry);
  }

  /**
   * Refuse on `field` when a view `id` is declared in an interpretation
   * that reads any of `files`: an authored declaration only — an id LikeC4
   * generates (an implicit view, an undeclared `index`) is not a collision,
   * nor is the declaration keyed `except` (P2): the view a move carries.
   */
  rejectDeclaredViewId(id: string, files: Iterable<string>, field: string, except?: ReferenceLocation): void {
    for (const project of this.affectedInterpretations(files)) {
      const [declared] = this.interpretation(project).views.declarationsOf(id).filter((declaration) => {
        const location = except && viewDeclarationLocation(declaration);
        return !location || !sameKey(location, except!);
      });
      if (!declared) continue;
      const where = this.projects ? ` of project '${project}'` : '';
      throw new InvalidWriteError(field, `a view '${id}' is already declared (in a loaded file${where}: '${declared.file}')`);
    }
  }

  /**
   * Refuse on `field` unless every interpretation that reads `sourceFile`
   * also reads `destinationFile`: text moved there stays in each of them.
   */
  requireVisibleIn(sourceFile: string, destinationFile: string, field = 'file'): void {
    for (const { id, files } of this.projects ?? []) {
      if (files.includes(sourceFile) && !files.includes(destinationFile)) {
        throw new InvalidWriteError(field, `project '${id}' reads '${sourceFile}' but not '${destinationFile}'`);
      }
    }
  }

  /** The physical reference of `entry`, with the binding of one more interpretation. */
  private record(entry: CatalogueEntry, binding: ReferenceBinding): PhysicalReference {
    const key = JSON.stringify([entry.file, entry.offset, entry.role]);
    let reference = this.references.get(key);
    if (!reference) {
      const item = { file: entry.file, line: entry.range.line + 1, column: entry.range.column + 1, text: entry.text };
      reference = { item, bindings: [], refused: new Set() };
      this.references.set(key, reference);
    }
    reference.bindings.push(binding);
    return reference;
  }
}
