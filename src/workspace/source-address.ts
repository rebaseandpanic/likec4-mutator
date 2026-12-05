import { createHash } from 'node:crypto';

/** An exact source occurrence in a selected project's file snapshot. */
export interface SourceAddress {
  readonly kind: 'import' | 'icon';
  readonly project: string;
  readonly file: string;
  readonly offset: number;
  readonly end: number;
  readonly fingerprint: string;
  readonly revision?: {
    readonly issuer: string;
    readonly version: number;
  };
}

export function sourceFingerprint(source: string): string {
  return createHash('sha256').update(source, 'utf16le').digest('hex');
}

/** A serialized address can match by content in another instance. Its issuer also checks the live revision. */
export function matchesSourceAddress(address: SourceAddress, current: SourceAddress): boolean {
  const revision = address.revision;
  if (revision !== undefined && (typeof revision?.issuer !== 'string' || !Number.isSafeInteger(revision.version) || revision.version < 0)) return false;
  return address.kind === current.kind && address.project === current.project && address.file === current.file &&
    address.offset === current.offset && address.end === current.end && address.fingerprint === current.fingerprint &&
    (revision === undefined || revision.issuer !== current.revision?.issuer || revision.version === current.revision.version);
}
