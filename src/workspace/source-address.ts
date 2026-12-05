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
