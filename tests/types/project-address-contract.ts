import type { ImportDeclaration, LikeC4Mutator, SourceAddress, SourceRange } from '../../src/index.js';

type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue | undefined };

export function importAddressContract(mutator: LikeC4Mutator) {
  const declarations: readonly ImportDeclaration[] = mutator.listImports();
  const declaration = declarations[0];
  if (!declaration) return;
  const form: 'single' | 'list' = declaration.form;
  const item = declaration.items[0];
  if (!item) return;
  const range: SourceRange = item.range;
  const address: SourceAddress = item.address;
  const addressJson: JsonValue = { ...address };
  const decoded: SourceAddress = JSON.parse(JSON.stringify(addressJson));
  // @ts-expect-error An address must name its source snapshot.
  const missingFingerprint: SourceAddress = { kind: 'import', project: 'default', file: 'main.c4', offset: 0, end: 1 };
  return { range, decoded, form, missingFingerprint };
}
