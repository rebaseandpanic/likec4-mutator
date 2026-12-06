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
}

export type RemoveImportSelector =
  | { address: SourceAddress; project?: never; name?: never; file?: never }
  | { project: string; name: string; file?: string; address?: never };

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

  const last = list.items.at(-1)!;
  const tokens = separators(fullText, list);
  const close = tokens.find(token => token.text === '}');
  if (!close) throw new InvalidWriteError('file', 'the import list has no recovered closing brace');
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
