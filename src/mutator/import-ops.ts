import { sep } from 'node:path';
import { GrammarUtils, type CstNode } from 'langium';
import { isSingleImport } from '../parser/grammar.js';
import { getServices } from '../parser/services.js';
import type { ParsedDocument } from '../parser/types.js';
import type { ImportDeclaration, ImportItem } from '../query/import-index.js';
import type { SourceAddress } from '../workspace/source-address.js';
import { escapeString } from './codegen.js';
import { buildRemovalEdit, removeBlockKeepingComments } from './cst-helpers.js';
import { sourcePayloadStart, type TextEdit } from './text-edit.js';
import { InvalidWriteError } from './write-checks.js';

export interface AddImportOptions {
  project: string;
  name: string;
  file?: string;
  form?: 'single' | 'list';
  into?: SourceAddress;
}

export type RemoveImportSelector =
  | { address: SourceAddress; project?: never; name?: never; file?: never }
  | { project: string; name: string; file?: string; address?: never };

export type UpdateImportSelector = RemoveImportSelector;

export interface ImportPatch {
  project?: string;
  name?: string;
}

const SOURCE_ADDRESS_FIELDS = [
  'kind', 'project', 'file', 'offset', 'end', 'fingerprint', 'revision',
] as const satisfies readonly (keyof SourceAddress)[];
const REVISION_FIELDS = [
  'issuer', 'version',
] as const satisfies readonly (keyof NonNullable<SourceAddress['revision']>)[];

function describeValue(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return `a ${typeof value}`;
}

function requireObject(value: unknown, field: string, shape: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new InvalidWriteError(field,
      value === undefined ? `required ${shape} is missing` : `expected ${shape}, got ${describeValue(value)}`);
  }
  return value as Record<string, unknown>;
}

function rejectUnknownFields(value: Record<string, unknown>, fields: readonly string[], field: string, owner: string): void {
  for (const key of Object.keys(value)) {
    if (!fields.includes(key)) {
      throw new InvalidWriteError(`${field}.${key}`, `unknown field '${key}' for ${owner}; expected one of ${fields.join(', ')}`);
    }
  }
}

function requireAddressString(value: unknown, field: string): void {
  if (typeof value !== 'string' || value === '') {
    throw new InvalidWriteError(field, value === undefined || value === ''
      ? 'required non-empty string is missing'
      : `expected a non-empty string, got ${describeValue(value)}`);
  }
}

function addressIndex(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new InvalidWriteError(field, 'expected a non-negative safe integer');
  }
  return value;
}

/** Check the occurrence address without reading a project or source file. */
export function checkSourceAddressShape(value: unknown, field: string, kind: SourceAddress['kind']): asserts value is SourceAddress {
  const address = requireObject(value, field, 'source address object');
  rejectUnknownFields(address, SOURCE_ADDRESS_FIELDS, field, 'a source address');
  if (address.kind !== kind) throw new InvalidWriteError(`${field}.kind`, `expected '${kind}'`);
  requireAddressString(address.project, `${field}.project`);
  requireAddressString(address.file, `${field}.file`);
  const offset = addressIndex(address.offset, `${field}.offset`);
  if (addressIndex(address.end, `${field}.end`) <= offset) {
    throw new InvalidWriteError(`${field}.end`, 'expected an offset after the start');
  }
  if (typeof address.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(address.fingerprint)) {
    throw new InvalidWriteError(`${field}.fingerprint`, 'expected a SHA-256 source fingerprint');
  }
  if (address.revision !== undefined) {
    const revisionField = `${field}.revision`;
    const revision = requireObject(address.revision, revisionField, 'revision object');
    rejectUnknownFields(revision, REVISION_FIELDS, revisionField, 'a source revision');
    requireAddressString(revision.issuer, `${revisionField}.issuer`);
    addressIndex(revision.version, `${revisionField}.version`);
  }
}

function requireString(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string') {
    throw new InvalidWriteError(field,
      value === undefined ? 'required string is missing' : `expected a string, got ${describeValue(value)}`);
  }
}

/** Validate an addImport input that supplies an addressed destination. */
export function checkAddImportIntoShape(options: unknown): void {
  const { project, name, into, file, form } = requireObject(options, 'into', 'import options object');
  requireString(project, 'project');
  requireString(name, 'name');
  checkSourceAddressShape(into, 'into', 'import');
  if (file !== undefined) {
    requireString(file, 'file');
    if (file.split(sep).join('/') !== into.file.split(sep).join('/')) {
      throw new InvalidWriteError('file', 'must name the file addressed by into');
    }
  }
  if (form !== undefined) throw new InvalidWriteError('form', 'cannot be supplied with into');
}

export function checkImportSelectorShape(selector: unknown): asserts selector is UpdateImportSelector {
  const { address, project, name, file } = requireObject(selector, 'address', 'import selector object');
  if (address === undefined) {
    requireString(project, 'project');
    requireString(name, 'name');
    if (file !== undefined) requireString(file, 'file');
    return;
  }
  if (project !== undefined || name !== undefined || file !== undefined) {
    throw new InvalidWriteError('address', 'supply an address or a name selector');
  }
  checkSourceAddressShape(address, 'address', 'import');
}

/** Capture just the patch's own fields so the write uses the values checked here. */
export function checkImportPatchShape(patch: unknown): ImportPatch {
  const value = requireObject(patch, 'patch', 'import patch object');
  const fields: Array<keyof ImportPatch> = [];
  for (const key of Reflect.ownKeys(value)) {
    if (key !== 'project' && key !== 'name') {
      throw new InvalidWriteError(`patch.${String(key)}`, 'unknown import patch field; expected project or name');
    }
    fields.push(key);
  }
  const checked: ImportPatch = Object.create(null);
  for (const field of fields) {
    const entry = value[field];
    requireString(entry, `patch.${field}`);
    checked[field] = entry;
  }
  return checked;
}

function separators(text: string, declaration: ImportDeclaration) {
  const offset = declaration.range.offset;
  return getServices().likec4.parser.Lexer.tokenize(text.slice(offset, declaration.range.end)).tokens
    .filter(token => token.image === ',' || token.image === '}' || token.image === ';')
    .map(token => ({ text: token.image, offset: offset + token.startOffset, end: offset + token.startOffset + token.image.length }));
}

export function addImportEdits(doc: ParsedDocument, declarations: readonly ImportDeclaration[], input: AddImportOptions): TextEdit[] {
  const { fullText } = doc;
  const { name, project, form } = input;
  const imported = form === 'list' ? `{ ${name} }` : name;
  const snippet = `import ${imported} from '${escapeString(project)}'`;
  if (!isSingleImport(snippet, project, name)) throw new InvalidWriteError('project', 'the provider ID cannot be written as an import');
  const list = form === 'single' ? undefined : declarations.find(entry => entry.project === project && entry.form === 'list' && entry.items.length > 0);
  if (!list) {
    const end = fullText.length;
    const separator = end > sourcePayloadStart(fullText) && !fullText.endsWith('\n') ? '\n' : '';
    return [{ offset: end, end, newText: `${separator}${snippet}\n` }];
  }

  return appendToBracedList(doc, list, name, 'file');
}

function appendToBracedList(doc: ParsedDocument, list: ImportDeclaration, name: string, field: string): TextEdit[] {
  const { fullText } = doc;
  const last = list.items.at(-1)!;
  const tokens = separators(fullText, list);
  const close = tokens.find(token => token.text === '}');
  if (!close) throw new InvalidWriteError(field, 'the import list has no recovered closing brace');
  const afterLast = tokens.filter(token => token.offset >= last.range.end && token.offset < close.offset);
  const terminator = afterLast.find(token => token.text === ';');
  if (terminator) return [{ offset: terminator.offset, end: terminator.offset, newText: `, ${name}` }];
  const trailingComma = afterLast.some(token => token.text === ',');
  const edits: TextEdit[] = trailingComma ? [] : [{ offset: last.range.end, end: last.range.end, newText: ',' }];
  const line = fullText.lastIndexOf('\n', close.offset - 1) + 1;
  const indent = fullText.slice(line, close.offset);
  if (line > last.range.end && /^[\t ]*$/.test(indent)) {
    edits.push({ offset: line, end: line, newText: `${indent}  ${name}${trailingComma ? ',' : ''}\n` });
  } else {
    const space = /[\t ]/.test(fullText[close.offset - 1] ?? '') ? '' : ' ';
    edits.push({ offset: close.offset, end: close.offset, newText: `${space}${name}${trailingComma ? ',' : ''} ` });
  }
  return edits;
}

function importCst(doc: ParsedDocument, declaration: ImportDeclaration): CstNode | undefined {
  const imports: readonly { $cstNode?: CstNode }[] = doc.ast.imports ?? [];
  return imports.map(node => node.$cstNode).find(cst => cst?.offset === declaration.range.offset && cst.end === declaration.range.end);
}

export function appendImportEdits(doc: ParsedDocument, declaration: ImportDeclaration, name: string, field: string): TextEdit[] {
  const from = GrammarUtils.findNodeForKeyword(importCst(doc, declaration), 'from');
  const last = declaration.items.at(-1);
  if (!from || !last || last.range.end > from.offset ||
      doc.errors.some(error => error.offset >= declaration.range.offset && error.offset < declaration.range.end)) {
    throw new InvalidWriteError(field, 'the import list was not completely recovered');
  }
  if (declaration.form === 'list') return appendToBracedList(doc, declaration, name, field);
  const terminator = separators(doc.fullText, declaration).find(token =>
    token.text === ';' && token.offset >= last.range.end && token.offset < from.offset);
  const offset = terminator?.offset ?? last.range.end;
  return [{ offset, end: offset, newText: `, ${name}` }];
}

export function removeImportEdits(doc: ParsedDocument, declaration: ImportDeclaration, item: ImportItem): TextEdit[] {
  const { fullText } = doc;
  const { offset, end } = declaration.range;
  if (declaration.items.length === 1) {
    return [removeBlockKeepingComments(fullText, offset, end)];
  }
  const commas = separators(fullText, declaration).filter(token => token.text === ',');
  const following = commas.find(token => token.offset >= item.range.end);
  const preceding = commas.filter(token => token.end <= item.range.offset).at(-1);
  const comma = following ?? preceding;
  if (!comma) throw new InvalidWriteError('name', 'the import has no recovered list separator');
  const gap = following ? fullText.slice(item.range.end, comma.offset) : fullText.slice(comma.end, item.range.offset);
  if (/^\s*$/.test(gap)) {
    const from = Math.min(item.range.offset, comma.offset);
    const to = Math.max(item.range.end, comma.end);
    return [buildRemovalEdit(fullText, from, to, { keepLineComments: true })];
  }
  return [{ offset: item.range.offset, end: item.range.end, newText: '' }, { offset: comma.offset, end: comma.end, newText: '' }];
}
