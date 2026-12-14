import type { AddImportOptions, ImportDeclaration, ImportPatch, LikeC4Mutator, SourceAddress, SourceRange, UpdateImportSelector } from '../../src/index.js';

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
  const append: AddImportOptions = { project: declaration.project, name: 'other', into: address };
  const appendDecoded: AddImportOptions = { ...append, into: decoded };
  const selector: UpdateImportSelector = { address: decoded };
  const patches: ImportPatch[] = [{}, { project: 'p' }, { name: 'newRoot' }, { project: 'p', name: 'newRoot' }];
  // @ts-expect-error An address must name its source snapshot.
  const missingFingerprint: SourceAddress = { kind: 'import', project: 'default', file: 'main.c4', offset: 0, end: 1 };
  return { range, decoded, form, missingFingerprint, append, appendDecoded, selector, patches };
}
