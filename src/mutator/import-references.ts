import type { ParsedDocument } from '../parser/types.js';
import { DeploymentIndex } from '../query/deployment-index.js';
import { buildReferenceCatalogue, type ReferenceCatalogue } from '../query/reference-catalogue.js';
import {
  changedContributionReference,
  referenceLocationKey,
  sameReferenceLocation,
  takeReferenceSnapshot,
  type CarryReferenceLocation,
  type ReferenceLocation,
  type ReferenceRecord,
  type ReferenceSnapshot,
} from '../query/reference-snapshot.js';
import { AuthoredRelationshipIndex, relationshipSite, type AuthoredRelationshipMember } from '../query/relation-extends.js';
import { ViewIndex } from '../query/view-index.js';
import { DocumentReferenceResolver, type WorkspaceIndex } from '../query/workspace-index.js';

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

/** Resolve complete paths through the usual scopes, with native project-root precedence. */
function nativeReferenceSnapshot({ workspace, catalogue }: ProjectReferenceGeneration, operation?: 'addition'): ReferenceSnapshot {
  const native = workspace.forImportVerification(operation);
  const documents = native.documents.map(({ file, ast }) => file === undefined ? ast : { file, ast });
  const deployments = new DeploymentIndex(documents, native.fileKey);
  const views = new ViewIndex(documents, native.fileKey);
  const linked = buildReferenceCatalogue(native, deployments, views, catalogue.project);
  return takeReferenceSnapshot(linked, deployments);
}

function nativeReferenceLookup(generation: ProjectReferenceGeneration) {
  let byNode: ReadonlyMap<object, ReferenceRecord> | undefined;
  return (reference: ReferenceRecord): ReferenceRecord => {
    byNode ??= new Map(nativeReferenceSnapshot(generation).records.map(record => [record.entry.node, record]));
    return byNode.get(reference.entry.node) ?? reference;
  };
}

/** An unaddressed addition preserves bindings, using native scope rules for duplicate declarations. */
export function additionReferenceViolation(
  before: ProjectReferenceGeneration & { views: ViewIndex },
  after: ProjectReferenceGeneration,
  carry: CarryReferenceLocation,
): ReferenceRecord | undefined {
  const useNativeScope = before.workspace.hasDuplicateElementDeclarations() ||
    before.views.declarations().some(view => view.type === 'element' && view.declarationCount > 1);
  const previous = useNativeScope ? nativeReferenceSnapshot(before, 'addition') : before.snapshot;
  const written = useNativeScope ? nativeReferenceSnapshot(after, 'addition') : after.snapshot;
  return changedContributionReference(previous, written, carry, () => true);
}

/** An append may activate an unresolved reference through the new occurrence. */
export function appendReferenceViolation(
  before: ProjectReferenceGeneration,
  after: ProjectReferenceGeneration,
  carry: CarryReferenceLocation,
  added: ReferenceLocation,
): ReferenceRecord | undefined {
  const nextReference = carriedReferences(after.snapshot, carry);
  const nativeBefore = nativeReferenceLookup(before);
  const nativeAfter = nativeReferenceLookup(after);
  return before.snapshot.records.find(old => {
    const next = nextReference(old);
    if (!next) return true;
    if (old.target && next.target) return !keepsBinding(old, next, carry);
    const previous = nativeBefore(old);
    const written = nativeAfter(next);
    if (previous.target) return !keepsBinding(previous, written, carry);
    return written.target !== undefined && !sameReferenceLocation(added, written.entry.importBinding, unchangedLocation);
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
  before: ProjectReferenceGeneration,
  after: ProjectReferenceGeneration,
  carry: CarryReferenceLocation,
  { selected, replaced, from, to, nameChanged }: ImportReplacement,
): ReferenceRecord | undefined {
  const nextReference = carriedReferences(after.snapshot, carry);
  const nativeBefore = nativeReferenceLookup(before);
  const nativeAfter = nativeReferenceLookup(after);
  // A duplicated root can change an enclosing scope even when the reference resolves in both catalogues.
  const hasDuplicateRoots = before.workspace.hasDuplicateRoots() || after.workspace.hasDuplicateRoots();
  return before.snapshot.records.find(old => {
    if (old.entry.role === 'import-item' && sameReferenceLocation(selected, old.entry, unchangedLocation)) return false;
    const next = nextReference(old);
    if (!next) return true;
    const useNativeScope = hasDuplicateRoots || !old.target || !next.target;
    const previous = useNativeScope ? nativeBefore(old) : old;
    const written = useNativeScope ? nativeAfter(next) : next;
    if (sameReferenceLocation(selected, previous.entry.importBinding, unchangedLocation)) {
      return nameChanged || !previous.target || written.target?.key !== retargetedKey(previous.target.key, from, to) ||
        !sameReferenceLocation(replaced, written.entry.importBinding, unchangedLocation);
    }
    if (previous.target) return !keepsBinding(previous, written, carry);
    return written.target !== undefined || written.entry.importBinding !== undefined;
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
  before: ProjectReferenceGeneration,
  after: ProjectReferenceGeneration,
  documents: { current: ReadonlyMap<string, ParsedDocument>; prospective: ReadonlyMap<string, ParsedDocument> },
  carry: CarryReferenceLocation,
): AuthoredRelationshipMember | undefined {
  const nativeIndex = (generation: ProjectReferenceGeneration, sources: ReadonlyMap<string, ParsedDocument>) => {
    const scope = generation.workspace.forImportVerification();
    return new AuthoredRelationshipIndex(scope, sources, doc => new DocumentReferenceResolver(doc.ast, scope));
  };
  const original = nativeIndex(before, documents.current);
  const prospective = nativeIndex(after, documents.prospective);
  for (const file of documents.current.keys()) {
    const staged = prospective.extensionsInFile(file);
    for (const old of original.extensionsInFile(file)) {
      const site = memberSite(old);
      const next = site && staged.find(member => sameReferenceLocation(site, memberSite(member), carry));
      if (!next) return old;
      if (!old.source || !old.target || old.source.fqn !== next.source?.fqn || old.target.fqn !== next.target?.fqn) continue;
      if (!sameReceivers(original.effectiveReceivers(old), prospective.effectiveReceivers(next), carry)) return old;
    }
  }
  return undefined;
}
