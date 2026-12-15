/**
 * Reference snapshots: every reference of a workspace with what it links to,
 * keyed so that the same surviving reference can be paired across a write.
 *
 * A write must not change what a surviving reference links to (a new name
 * can make a reference ambiguous, unresolved or re-targeted).  The snapshot
 * taken before a write is compared with the one taken after it:
 *
 *  - **Records.**  One record per entry of the reference catalogue (see
 *    `buildReferenceCatalogue`): every reference kind of FR-001, view bodies,
 *    `navigateTo` in every container, `extends`, `views`-block style
 *    targets, `global` references and imports included.
 *  - **Key.**  A reference is keyed by its file, its frame path, its kind
 *    (the catalogue entry's description), its text and its occurrence among
 *    the references with the same key prefix.  The frame path lists every
 *    enclosing block that bears on resolution, from the top-level block
 *    inwards, each as a descriptor (`model`, `deployment`, `views`,
 *    `el:<fqn>`, `extend:<target>`, `node:<id>`, `inst:<id>`,
 *    `dextend:<path>`, `view:<name>`, `global:<type>:<name>` for the body of
 *    a global definition) with its ordinal among the siblings with the same
 *    descriptor in the parent frame.  So equal reference texts in two
 *    `extend` scopes or two global definitions, and repeated same-target
 *    `extend` blocks, keep distinct keys.  A reference to a global
 *    definition is keyed by the name written.  A step's key has no path, so a step moved into or out
 *    of a `par` block keeps its key.
 *  - **Removal.**  A removing write passes the AST nodes it deletes; the
 *    references inside them are left out, and ordinals count the surviving
 *    items only, so a survivor keeps its key.
 *  - **Comparison.**  Every surviving reference must find its key after the
 *    write, and every reference found only after the write must lie in text
 *    the write inserted; anything else is an internal error.  A survivor
 *    that resolved before and now resolves differently is a change.
 */
import { readStrictFqnRef } from './fqn.js';
import { GLOBAL_AST_TYPES } from './globals-index.js';
import type { DeploymentIndex } from './deployment-index.js';
import { referencePath, type CatalogueEntry, type ReferenceCatalogue } from './reference-catalogue.js';

/** What a reference links to. */
export interface ReferenceTarget {
  /** Identity of the target; equal keys mean the same target */
  key: string;
  /** The target for messages, quoted, e.g. `'app.api'` */
  display: string;
}

/** One reference occurrence of a snapshot. */
export interface ReferenceRecord {
  /** Key that pairs the same reference across two snapshots */
  key: string;
  /** File the reference is written in */
  file: string;
  /** Its frame path: the enclosing frame descriptors, outermost first, each with its ordinal (`el:app#0`) */
  frames: readonly string[];
  /** What the reference is, e.g. `relationship source`, `instanceOf target` */
  role: string;
  /** The reference as written */
  text: string;
  /** What it links to; undefined when it does not resolve */
  target: ReferenceTarget | undefined;
  /** Offset of the written reference */
  offset: number | undefined;
  /** Its entry in the reference catalogue the snapshot was taken from */
  entry: CatalogueEntry;
}

/** Every surviving reference of a workspace at one point in time. */
export interface ReferenceSnapshot {
  records: readonly ReferenceRecord[];
  byKey: ReadonlyMap<string, ReferenceRecord>;
}

/** A range of a file's text, `[offset, end)`. */
export interface TextRange {
  offset: number;
  end: number;
}

/**
 * A surviving reference that a write re-targeted or left unresolved, or —
 * with {@link PairingOptions.newlyResolved} — that did not resolve before
 * the write and resolves after it.
 */
export type ReferenceChange = {
  file: string;
  role: string;
  text: string;
  /** The source of the reference before the write. */
  original: CatalogueEntry;
} & (
  | {
      /** What it linked to before the write */
      before: ReferenceTarget;
      /** What it links to after the write; undefined when it no longer resolves */
      after: ReferenceTarget | undefined;
    }
  | {
      /** It did not resolve before the write */
      before: undefined;
      /** What it links to after the write */
      after: ReferenceTarget;
    }
);

export type ReferenceLocation = { file: string; range: TextRange };
export type CarryReferenceLocation = (old: ReferenceLocation) => ReferenceLocation | undefined;

type ReferenceGeneration = { catalogue: ReferenceCatalogue; snapshot: ReferenceSnapshot };

interface RequiredReferenceOptions {
  carryDeclaration?: CarryReferenceLocation;
  expectedTarget?: (record: ReferenceRecord) => string;
  expectedElement?: (fqn: string) => string;
  fullDeploymentPath?: boolean;
  retainsUnprovenBinding?: (old: ReferenceRecord, current: ReferenceRecord) => boolean;
  sameAuthoredBinding?: (old: ReferenceRecord, current: ReferenceRecord, before: readonly ReferenceLocation[], after: readonly ReferenceLocation[]) => boolean | undefined;
}

/** Find the first required site whose exact surviving binding cannot be established. */
export function changedRequiredReference(
  before: ReferenceGeneration,
  after: ReferenceGeneration,
  carry: CarryReferenceLocation,
  required: (entry: CatalogueEntry) => boolean,
  replaced: (entry: CatalogueEntry) => boolean = () => false,
  options: RequiredReferenceOptions = {},
): ReferenceRecord | undefined {
  const address = ({ file, range }: ReferenceLocation, role: CatalogueEntry['role']) =>
    JSON.stringify([file, range.offset, range.end, role]);
  const sites = new Map<string, ReferenceRecord[]>();
  for (const record of after.snapshot.records) {
    const key = address(record.entry, record.entry.role);
    const records = sites.get(key);
    if (records) records.push(record);
    else sites.set(key, [record]);
  }
  const paired = new Set<ReferenceRecord>();
  const carryDeclaration = options.carryDeclaration ?? carry;
  for (const old of before.snapshot.records) {
    if (!required(old.entry) || replaced(old.entry)) continue;
    const location = carry(old.entry);
    if (!old.target || !location) return old;
    const matches = sites.get(address(location, old.entry.role));
    const current = matches?.[0];
    const expected = options.expectedTarget?.(old) ?? old.target.key;
    if (matches?.length !== 1 || !current || paired.has(current) || current.target?.key !== expected) return old;
    paired.add(current);
    const initial = before.catalogue.physicalBinding(old.entry, options.fullDeploymentPath);
    const next = after.catalogue.physicalBinding(current.entry, options.fullDeploymentPath);
    if (!initial || !next) {
      if (!initial && !next && options.retainsUnprovenBinding?.(old, current)) continue;
      return old;
    }
    const proven = options.sameAuthoredBinding?.(old, current, initial, next);
    if (proven !== undefined) {
      if (!proven) return old;
      continue;
    }
    if (options.expectedElement && old.target.key !== expected && old.entry.node.$type === 'StrictFqnElementRef') {
      // Ancestors outside the moved subtree can change which path spells its target.
      // Compare each old path component that the intended new path still names.
      const prefixes = (entry: CatalogueEntry) => {
        const segments = referencePath(entry).split('.');
        return segments.map((_, index) => segments.slice(0, index + 1).join('.'));
      };
      const newPath = prefixes(current.entry);
      const oldPath = prefixes(old.entry);
      const mapped = oldPath.map(options.expectedElement);
      if (mapped.at(-1) !== newPath.at(-1) || newPath.length !== next.length || oldPath.length !== initial.length ||
        !initial.every((part, index) => {
          const nextIndex = newPath.indexOf(mapped[index]!);
          return nextIndex === -1 || sameReferenceLocation(part, next[nextIndex], carryDeclaration);
        })) return old;
    } else if (initial.length !== next.length ||
      !initial.every((part, index) => sameReferenceLocation(part, next[index], carryDeclaration))) return old;
  }
  return undefined;
}

export function sameReferenceLocation(
  old: ReferenceLocation | undefined,
  current: ReferenceLocation | undefined,
  carry: CarryReferenceLocation,
): boolean {
  if (!old) return current === undefined;
  const next = carry(old);
  return next !== undefined && current?.file === next.file &&
    next.range.offset === current.range.offset && next.range.end === current.range.end;
}

/**
 * Compare contributed references by source site and exact bound source
 * tokens.  With `options.newlyResolved`, a protected reference that did not
 * resolve before and resolves at its carried site after is returned too.
 */
export function changedContributionReference(
  before: ReferenceSnapshot,
  after: ReferenceSnapshot,
  carry: CarryReferenceLocation,
  protects: (entry: CatalogueEntry) => boolean,
  carryDeclaration: CarryReferenceLocation = carry,
  options: { newlyResolved?: boolean } = {},
): ReferenceRecord | undefined {
  return changedContributionReferences(before, after, carry, protects, carryDeclaration, options).next().value?.old;
}

/** All changed sites, with their prospective bindings, in the original source order. */
export function* changedContributionReferences(
  before: ReferenceSnapshot,
  after: ReferenceSnapshot,
  carry: CarryReferenceLocation,
  protects: (entry: CatalogueEntry) => boolean,
  carryDeclaration: CarryReferenceLocation = carry,
  options: { newlyResolved?: boolean } = {},
): Generator<{ old: ReferenceRecord; current: ReferenceRecord | undefined }, void> {
  const key = (file: string, range: TextRange, role: string) => JSON.stringify([file, range.offset, range.end, role]);
  const afterAt = new Map(after.records.map(record => [key(record.file, record.entry.range, record.role), record]));
  for (const old of before.records) {
    if ((!old.target && !options.newlyResolved) || !protects(old.entry)) continue;
    const location = carry({ file: old.file, range: old.entry.range });
    if (!location) continue; // the edit explicitly replaced or deleted this span
    const current = afterAt.get(key(location.file, location.range, old.role));
    if (!old.target) {
      if (current?.target) yield { old, current };
      continue;
    }
    if (current?.target?.key !== old.target.key ||
      !sameReferenceLocation(old.entry.declaration, current.entry.declaration, carryDeclaration) ||
      !sameReferenceLocation(old.entry.importBinding, current.entry.importBinding, carry)) yield { old, current };
  }
}

/** The text of a location, for maps keyed by it: equal for equal files and ranges. */
export function referenceLocationKey({ file, range }: ReferenceLocation): string {
  return JSON.stringify([file, range.offset, range.end]);
}

/** How {@link pairReferencesByLocation} carries a reference of `before` to its location after the write. */
export interface LocationPairingOptions {
  /** Text moved to another file: its carry (`renderMovedDeclaration(...).carry`), tried when the staged carry has none */
  movedCarry?: CarryReferenceLocation;
  /**
   * The references the write rewrites on purpose, keyed by
   * {@link referenceLocationKey} of their location before the write: their
   * location after it
   */
  rewritten?: ReadonlyMap<string, ReferenceLocation>;
}

/**
 * Pair each reference of `before` with the reference of `after` written at
 * its location after the write (lc4m-59 P2): through `rewritten` for a
 * reference the write rewrites on purpose, else through the staged
 * `carry`, else through the moved-text carry; the reference of `after`
 * must start there and have the same structural role (`entry.role`: the
 * description changes with the view type, e.g. on a conversion), and,
 * when several do, the same text.  A reference none of the carries
 * carries lies in text the write deleted and is left out.  The second
 * member of a pair is undefined when the carried location holds no such
 * reference, or several: the reference has no identifiable site after the
 * write.  What it links to is for the caller to check on the pair.
 */
export function pairReferencesByLocation(
  before: ReferenceSnapshot,
  after: ReferenceSnapshot,
  carry: CarryReferenceLocation,
  options: LocationPairingOptions = {},
): Array<readonly [ReferenceRecord, ReferenceRecord | undefined]> {
  const site = (file: string, offset: number, role: string) => JSON.stringify([file, offset, role]);
  const at = new Map<string, ReferenceRecord[]>();
  for (const record of after.records) {
    const key = site(record.file, record.entry.range.offset, record.entry.role);
    at.set(key, [...(at.get(key) ?? []), record]);
  }
  const pairs: Array<readonly [ReferenceRecord, ReferenceRecord | undefined]> = [];
  for (const record of before.records) {
    const old = { file: record.file, range: record.entry.range };
    const location = options.rewritten?.get(referenceLocationKey(old)) ?? carry(old) ?? options.movedCarry?.(old);
    if (!location) continue;
    const found = at.get(site(location.file, location.range.offset, record.entry.role)) ?? [];
    const candidates = found.length > 1 ? found.filter(({ text }) => text === record.text) : found;
    pairs.push([record, candidates.length === 1 ? candidates[0] : undefined]);
  }
  return pairs;
}

/** Translate an unchanged reference through the source spans the edit plan carried. */
export function carryReferenceRange(
  range: TextRange,
  copies: readonly (TextRange & { at: number })[],
): TextRange | undefined {
  for (const copy of copies) {
    if (copy.offset <= range.offset && range.end <= copy.end) {
      const offset = copy.at + range.offset - copy.offset;
      return { offset, end: offset + range.end - range.offset };
    }
  }
  return undefined;
}

/** Structural view of an AST node. */
interface AstLike {
  $type?: string;
  $cstNode?: { offset: number };
  name?: string;
  [k: string]: unknown;
}

/**
 * Take the reference snapshot of the references of `catalogue`.
 *
 * @param catalogue   - Reference catalogue of the workspace
 * @param deployments - Deployment index of the same generation (frame descriptors of nodes and instances)
 * @param removed     - AST nodes the write deletes (taken before the write);
 *                      the references inside them are not surviving
 */
export function takeReferenceSnapshot(
  catalogue: ReferenceCatalogue,
  deployments: DeploymentIndex,
  removed: ReadonlySet<object> = new Set(),
): ReferenceSnapshot {
  const ids = new Map<object, string>();
  for (const id of deployments.ids()) {
    for (const declaration of deployments.declarations(id)) ids.set(declaration.node, id);
  }
  const byDocument = new Map<number, CatalogueEntry[]>();
  for (const entry of catalogue.entries()) {
    const list = byDocument.get(entry.document);
    if (list) list.push(entry);
    else byDocument.set(entry.document, [entry]);
  }

  const records: ReferenceRecord[] = [];
  const byKey = new Map<string, ReferenceRecord>();
  catalogue.documents.forEach(({ file, ast }, document) => {
    const framesOf = new Map<object, readonly string[]>();
    walk(ast as AstLike, [], new Map(), '', (node, frames) => framesOf.set(node, frames));
    const occurrences = new Map<string, number>();
    for (const entry of byDocument.get(document) ?? []) {
      const frames = framesOf.get(anchor(entry.node as AstLike));
      if (frames === undefined) continue; // inside a removed node
      const prefix = referencePrefix(file, frames, entry.description, entry.text);
      const occurrence = occurrences.get(prefix) ?? 0;
      occurrences.set(prefix, occurrence + 1);
      const record: ReferenceRecord = {
        key: `${prefix}#${occurrence}`,
        file,
        frames,
        role: entry.description,
        text: entry.text,
        target: referenceTarget(entry),
        offset: entry.offset,
        entry,
      };
      records.push(record);
      byKey.set(record.key, record);
    }
  });
  return { records, byKey };

  /**
   * Visit the AST nodes below `node` that are not removed, with the frame
   * path that encloses each.  `counters` counts the frame descriptors already
   * seen in the enclosing frame; `owner` is the FQN that prefixes the names
   * of elements declared directly in it.
   */
  function walk(
    node: AstLike,
    frames: readonly string[],
    counters: Map<string, number>,
    owner: string,
    visit: (node: AstLike, frames: readonly string[]) => void,
  ): void {
    for (const [key, value] of Object.entries(node)) {
      if (key.startsWith('$')) continue;
      for (const child of Array.isArray(value) ? value : [value]) {
        if (!child || typeof child !== 'object' || '$refText' in child || !('$type' in child)) continue;
        if (removed.has(child)) continue;
        const item = child as AstLike;
        visit(item, frames);
        const frame = describeFrame(item, owner);
        if (frame === undefined) {
          walk(item, frames, counters, owner, visit);
          continue;
        }
        const ordinal = counters.get(frame.descriptor) ?? 0;
        counters.set(frame.descriptor, ordinal + 1);
        walk(item, [...frames, `${frame.descriptor}#${ordinal}`], new Map(), frame.owner ?? owner, visit);
      }
    }
  }

  /** The frame `node` opens, with the FQN owning the elements declared in it; undefined when it opens none. */
  function describeFrame(node: AstLike, owner: string): { descriptor: string; owner?: string } | undefined {
    switch (node.$type) {
      case 'Model':
        return { descriptor: 'model', owner: '' };
      case 'ModelDeployments':
        return { descriptor: 'deployment' };
      case 'ModelViews':
        return { descriptor: 'views' };
      case 'Element': {
        const fqn = owner ? `${owner}.${node.name ?? ''}` : (node.name ?? '');
        return { descriptor: `el:${fqn}`, owner: fqn };
      }
      case 'ExtendElement': {
        const target = readStrictFqnRef(node['element']) ?? '';
        return { descriptor: `extend:${target}`, owner: target };
      }
      case 'DeploymentNode':
        return { descriptor: `node:${ids.get(node) ?? node.name ?? ''}` };
      case 'DeployedInstance':
        return { descriptor: `inst:${ids.get(node) ?? node.name ?? ''}` };
      case 'ExtendDeployment':
        return { descriptor: `dextend:${readStrictFqnRef(node['deploymentNode']) ?? ''}` };
      case 'ElementView':
      case 'DynamicView':
      case 'DeploymentView':
        return { descriptor: `view:${node.name ?? ''}` };
      case 'GlobalPredicateGroup':
      case 'GlobalDynamicPredicateGroup':
      case 'GlobalStyle':
      case 'GlobalStyleGroup': {
        const type = GLOBAL_AST_TYPES[node.$type]!;
        const name = type === 'style' || type === 'styleGroup' ? (node['id'] as AstLike | undefined)?.name : node.name;
        return { descriptor: `global:${type}:${name ?? ''}` };
      }
      default:
        return undefined;
    }
  }
}

/** The key prefix of a reference: its file, frame path, role and text (the key without the occurrence). */
export function referencePrefix(file: string, frames: readonly string[], role: string, text: string): string {
  return JSON.stringify([file, frames, role, text]);
}

/**
 * How the references of the snapshot before a write are expected to look
 * after it.  A write that renames or moves (the pairing rule of lc4m-15.30)
 * translates them: frames and texts change with σ, and so do targets.
 */
export interface PairingOptions {
  /** The key prefix a reference of `before` is expected to have after the write; its own by default */
  expectedPrefix?: (record: ReferenceRecord) => string;
  /** The target key a reference of `before` that resolved is expected to have after the write; its own by default */
  expectedTarget?: (record: ReferenceRecord) => string;
  /** Exact post-edit offset of a carried reference in the file specified by its expected prefix. */
  carriedOffset?: (record: ReferenceRecord) => number | undefined;
  /** Compare binding data that is independent of the resolved target's semantic key. */
  sameBinding?: (old: ReferenceRecord, current: ReferenceRecord) => boolean;
  /**
   * Also report a surviving reference that did not resolve before the write
   * and resolves after it (ИНВ-4 of block removal and of the palette writes;
   * no other write asks for it)
   */
  newlyResolved?: boolean;
}

/**
 * Pair every surviving reference of `before` with the same reference of
 * `after`.
 *
 * References are grouped by key prefix — the expected prefix on the
 * `before` side, the actual one on the `after` side — and the references of
 * one group are paired in source order.  A reference of `after` outside the
 * inserted text is a survivor and takes the next reference of `before`.
 * One inside it is the write's own, unless the references of `before` still
 * to be paired outnumber the survivors still to come — text a write
 * rewrites around its insertion (a one-line body laid out again) holds
 * survivors too.  So a reference inserted before an equal one does not take
 * its place.
 *
 * @param insertedRanges - Per file, the ranges of the post-write text that
 *                         the write inserted or rewrote
 * @throws {Error} (internal) when a surviving reference has no counterpart
 *   after the write, or a reference found only after the write lies outside
 *   the inserted text
 */
export function pairReferenceSnapshots(
  before: ReferenceSnapshot,
  after: ReferenceSnapshot,
  insertedRanges: ReadonlyMap<string, readonly TextRange[]>,
  options: PairingOptions = {},
): Array<[ReferenceRecord, ReferenceRecord]> {
  const inserted = (record: ReferenceRecord): boolean =>
    (insertedRanges.get(record.file) ?? []).some(
      (range) => record.offset !== undefined && record.offset >= range.offset && record.offset < range.end,
    );
  const ownPrefix = (record: ReferenceRecord): string => record.key.slice(0, record.key.lastIndexOf('#'));
  const group = (records: readonly ReferenceRecord[], prefixOf: (record: ReferenceRecord) => string): Map<string, ReferenceRecord[]> => {
    const groups = new Map<string, ReferenceRecord[]>();
    for (const record of records) {
      const prefix = prefixOf(record);
      const list = groups.get(prefix);
      if (list) list.push(record);
      else groups.set(prefix, [record]);
    }
    return groups;
  };
  const pairs: Array<[ReferenceRecord, ReferenceRecord]> = [];
  const pairedOld = new Set<ReferenceRecord>();
  const pairedNew = new Set<ReferenceRecord>();
  const expectedPrefix = options.expectedPrefix ?? ownPrefix;
  if (options.carriedOffset) {
    const key = (prefix: string, offset: number | undefined) => JSON.stringify([prefix, offset]);
    const byLocation = new Map(after.records.map((record) => [key(ownPrefix(record), record.offset), record]));
    for (const record of before.records) {
      const offset = options.carriedOffset(record);
      if (offset === undefined) continue;
      const next = byLocation.get(key(expectedPrefix(record), offset));
      if (!next || pairedNew.has(next)) throw new Error(`Internal error: a carried ${record.role} '${record.text}' could not be identified in '${record.file}'`);
      pairs.push([record, next]);
      pairedOld.add(record);
      pairedNew.add(next);
    }
  }
  const was = group(before.records.filter((record) => !pairedOld.has(record)), expectedPrefix);
  const now = group(after.records.filter((record) => !pairedNew.has(record)), ownPrefix);

  for (const [prefix, olds] of was) {
    const news = now.get(prefix) ?? [];
    // Once per group: which references lie in inserted text, and how many
    // outside it follow each position (one backward pass).
    const isInserted = news.map(inserted);
    const outsideAfter = new Array<number>(news.length + 1).fill(0);
    for (let i = news.length - 1; i >= 0; i--) outsideAfter[i] = outsideAfter[i + 1]! + (isInserted[i] ? 0 : 1);
    let next = 0;
    news.forEach((record, i) => {
      if (isInserted[i]) {
        if (olds.length - next <= outsideAfter[i + 1]!) return;
      } else if (next >= olds.length) {
        throw new Error(`Internal error: the ${record.role} '${record.text}' in '${record.file}' appeared outside the written text`);
      }
      pairs.push([olds[next++]!, record]);
    });
    if (next < olds.length) {
      const old = olds[next]!;
      throw new Error(`Internal error: the ${old.role} '${old.text}' in '${old.file}' is not found after the write`);
    }
  }
  for (const [prefix, news] of now) {
    if (was.has(prefix)) continue;
    const outside = news.find((record) => !inserted(record));
    if (outside) {
      throw new Error(`Internal error: the ${outside.role} '${outside.text}' in '${outside.file}' appeared outside the written text`);
    }
  }
  return pairs;
}

/**
 * The surviving references of `before` whose target in `after` is not the
 * expected one (see {@link pairReferenceSnapshots} for the pairing):
 * re-targeted or left unresolved.  References that did not resolve before
 * are not considered: a write does not change them — except with
 * `options.newlyResolved`, where one that resolves after the write is
 * reported with `before` undefined.
 *
 * @param insertedRanges - Per file, the ranges of the post-write text that
 *                         the write inserted or rewrote
 * @throws {Error} (internal) as {@link pairReferenceSnapshots}
 */
export function compareReferenceSnapshots(
  before: ReferenceSnapshot,
  after: ReferenceSnapshot,
  insertedRanges: ReadonlyMap<string, readonly TextRange[]>,
  options: PairingOptions = {},
): ReferenceChange[] {
  const changes: ReferenceChange[] = [];
  for (const [old, record] of pairReferenceSnapshots(before, after, insertedRanges, options)) {
    if (old.target === undefined) {
      if (options.newlyResolved && record.target !== undefined) {
        changes.push({ file: old.file, role: old.role, text: old.text, original: old.entry, before: undefined, after: record.target });
      }
      continue;
    }
    const expected = options.expectedTarget ? options.expectedTarget(old) : old.target.key;
    if (record.target?.key !== expected || options.sameBinding?.(old, record) === false) {
      changes.push({ file: old.file, role: old.role, text: old.text, original: old.entry, before: old.target, after: record.target });
    }
  }
  return changes;
}

/** The properties of a frame-opening node that hold its header references, outside its own frame. */
const HEADER_PROPERTIES: Readonly<Record<string, readonly string[]>> = {
  DeployedInstance: ['target'],
  ExtendElement: ['element'],
  ExtendDeployment: ['deploymentNode'],
  ElementView: ['viewOf', 'extends'],
};

/**
 * The node whose enclosing frames key the reference `node`: the construct
 * when the reference is in its header (`instanceOf`, `extend` targets, view
 * `of` and `extends`), so that an unnamed instance's id, which follows its
 * `instanceOf`, does not key its own target; the reference itself otherwise.
 */
function anchor(node: AstLike): AstLike {
  for (let child = node, up = node['$container'] as AstLike | undefined; up; child = up, up = up['$container'] as AstLike | undefined) {
    const header = HEADER_PROPERTIES[up.$type ?? ''];
    if (header?.some((property) => up![property] === child)) return up;
  }
  return node;
}

/**
 * The snapshot target of a catalogue entry.  A logical element reached from
 * the deployment model or a deployment view is shown as `element '…'`, as
 * the deployment messages name it.
 */
function referenceTarget(entry: CatalogueEntry): ReferenceTarget | undefined {
  const target = entry.target;
  if (target === undefined) return undefined;
  if ('view' in target) return { key: `view:${target.view}`, display: `view '${target.view}'` };
  if ('global' in target) {
    const { namespace, name } = target.global;
    return { key: `global:${namespace}:${name}`, display: `global ${namespace === 'predicate' ? 'predicate group' : 'style'} '${name}'` };
  }
  if ('model' in target) {
    const deploymentPlace = entry.role === 'deployment-relationship-endpoint' || entry.view?.type === 'deployment';
    return { key: `element:${target.model}`, display: deploymentPlace ? `element '${target.model}'` : `'${target.model}'` };
  }
  if (target.element === undefined) return { key: `deployment:${target.deployment}`, display: `'${target.deployment}'` };
  return {
    key: `deployment:${target.deployment}/element:${target.element}`,
    display: `'${target.deployment}' (element '${target.element}')`,
  };
}
