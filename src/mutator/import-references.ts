import { referencePath, type ReferenceCatalogue } from '../query/reference-catalogue.js';
import {
  referenceLocationKey,
  sameReferenceLocation,
  type CarryReferenceLocation,
  type ReferenceLocation,
  type ReferenceRecord,
  type ReferenceSnapshot,
} from '../query/reference-snapshot.js';
import { relationshipSite, type AuthoredRelationshipIndex, type AuthoredRelationshipMember } from '../query/relation-extends.js';
import type { WorkspaceIndex } from '../query/workspace-index.js';

export type ReferenceGeneration = { snapshot: ReferenceSnapshot; catalogue: ReferenceCatalogue };
export type ProjectReferenceGeneration = ReferenceGeneration & { workspace: WorkspaceIndex };

const unchangedLocation: CarryReferenceLocation = location => location;

function carriedReferences(after: ReferenceSnapshot, carry: CarryReferenceLocation) {
  const key = (location: ReferenceLocation, role: string) => `${referenceLocationKey(location)}:${role}`;
  const bySite = new Map(after.records.map(record => [key(record.entry, record.role), record]));
  return (old: ReferenceRecord): ReferenceRecord | undefined => {
    const location = carry(old.entry);
    return location && bySite.get(key(location, old.role));
  };
}

function keepsBinding(old: ReferenceRecord, current: ReferenceRecord, carry: CarryReferenceLocation): boolean {
  return old.target?.key === current.target?.key &&
    sameReferenceLocation(old.entry.declaration, current.entry.declaration, carry) &&
    sameReferenceLocation(old.entry.importBinding, current.entry.importBinding, carry);
}

/** Include references the native linker binds even when the catalogue has no unique target. */
export function nativelyLinked(generation: ProjectReferenceGeneration, record: ReferenceRecord): boolean {
  if (record.target || generation.catalogue.physicalTarget(record.entry).kind === 'ambiguous') return true;
  const root = referencePath(record.entry).split('.', 1)[0]!;
  return generation.workspace.hasDuplicateRoot(root);
}

/** An append may activate an unresolved reference through the new occurrence. */
export function appendReferenceViolation(
  before: ProjectReferenceGeneration,
  after: ReferenceGeneration,
  carry: CarryReferenceLocation,
  added: ReferenceLocation,
): ReferenceRecord | undefined {
  const nextReference = carriedReferences(after.snapshot, carry);
  return before.snapshot.records.find(old => {
    const next = nextReference(old);
    if (!next) return true;
    if (old.target) return !keepsBinding(old, next, carry);
    if (nativelyLinked(before, old)) return next.target !== undefined || next.entry.importBinding !== undefined;
    return next.target !== undefined && !sameReferenceLocation(added, next.entry.importBinding, unchangedLocation);
  });
}

type ImportReplacement = {
  selected: ReferenceLocation;
  replaced: ReferenceLocation;
  from: string;
  to: string;
  nameChanged: boolean;
};

/** A provider change can retarget only references bound to the selected occurrence. */
export function replacementReferenceViolation(
  before: ReferenceGeneration,
  after: ReferenceGeneration,
  carry: CarryReferenceLocation,
  { selected, replaced, from, to, nameChanged }: ImportReplacement,
): ReferenceRecord | undefined {
  const nextReference = carriedReferences(after.snapshot, carry);
  return before.snapshot.records.find(old => {
    if (old.entry.role === 'import-item' && sameReferenceLocation(selected, old.entry, unchangedLocation)) return false;
    const next = nextReference(old);
    if (!next) return true;
    if (sameReferenceLocation(selected, old.entry.importBinding, unchangedLocation)) {
      return nameChanged || !old.target || next.target?.key !== retargetedKey(old.target.key, from, to) ||
        !sameReferenceLocation(replaced, next.entry.importBinding, unchangedLocation);
    }
    if (old.target) return !keepsBinding(old, next, carry);
    return next.target !== undefined || next.entry.importBinding !== undefined;
  });
}

/** Retarget the logical FQN, keeping the relative path and any deployment instance. */
export function retargetedKey(key: string, from: string, to: string): string {
  let start: number;
  if (key.startsWith('element:')) {
    start = 'element:'.length;
  } else if (key.startsWith('deployment:')) {
    const marker = key.indexOf('/element:');
    if (marker === -1) return key;
    start = marker + '/element:'.length;
  } else {
    return key;
  }
  const fqn = key.slice(start);
  return fqn === from || fqn.startsWith(`${from}.`)
    ? key.slice(0, start) + to + fqn.slice(from.length)
    : key;
}

function memberSite(member: AuthoredRelationshipMember): ReferenceLocation | undefined {
  return relationshipSite(member.file, member.node);
}

function sameReceivers(
  before: readonly AuthoredRelationshipMember[],
  after: readonly AuthoredRelationshipMember[],
  carry: CarryReferenceLocation,
): boolean {
  if (before.length !== after.length) return false;
  const sites = new Set<string>();
  for (const member of after) {
    const location = memberSite(member);
    if (!location) return false;
    sites.add(referenceLocationKey(location));
  }
  for (const member of before) {
    const site = memberSite(member);
    const carried = site && carry(site);
    if (!carried || !sites.delete(referenceLocationKey(carried))) return false;
  }
  return true;
}

/** Unchanged extension endpoints must keep the same authored receivers. */
export function extendApplicabilityViolation(
  before: AuthoredRelationshipIndex,
  after: AuthoredRelationshipIndex,
  files: Iterable<string>,
  carry: CarryReferenceLocation,
): AuthoredRelationshipMember | undefined {
  for (const file of files) {
    const staged = after.extensionsInFile(file);
    for (const old of before.extensionsInFile(file)) {
      const site = memberSite(old);
      const next = site && staged.find(member => sameReferenceLocation(site, memberSite(member), carry));
      if (!next) return old;
      if (!old.source || !old.target || old.source.fqn !== next.source?.fqn || old.target.fqn !== next.target?.fqn) continue;
      if (!sameReceivers(before.effectiveReceivers(old), after.effectiveReceivers(next), carry)) return old;
    }
  }
  return undefined;
}
