import { GrammarUtils, type CstNode } from 'langium';
import type { ParsedDocument } from '../parser/types.js';
import type { CustomLibraryIcon, LibraryIconIndex, LibraryIconUse } from '../query/icon-index.js';
import type { SourceAddress } from '../workspace/source-address.js';
import { blockInsertEdit, type BlockPlacement, type TopLevelBlockNode } from './block-placement.js';
import { buildRemovalEdit, removeBlockKeepingComments } from './cst-helpers.js';
import { checkSourceAddressShape, requireObject } from './import-ops.js';
import { orderedTextEdits, type TextEdit } from './text-edit.js';
import { InvalidWriteError } from './write-checks.js';

export interface AddLibraryIconOptions {
  name: string;
  file?: string;
}

export type RemoveLibraryIconSelector =
  | { address: SourceAddress; name?: never; file?: never }
  | { name: string; file?: string; address?: never };

export type RenameLibraryIconSelector = RemoveLibraryIconSelector;

function describeValue(value: unknown): string {
  if (value === null) return 'null';
  return Array.isArray(value) ? 'an array' : `a ${typeof value}`;
}

function requireNonEmptyString(value: unknown, field: string): void {
  if (typeof value !== 'string' || value === '') {
    throw new InvalidWriteError(field, value === undefined || value === ''
      ? 'required non-empty string is missing'
      : `expected a non-empty string, got ${describeValue(value)}`);
  }
}

export function checkRenameLibraryIconInput(selector: unknown, newName: unknown): asserts selector is RenameLibraryIconSelector {
  const { address, name, file } = requireObject(selector, 'address', 'library icon selector object');
  if (address === undefined) {
    requireNonEmptyString(name, 'name');
    if (file !== undefined && typeof file !== 'string') {
      throw new InvalidWriteError('file', `expected a string, got ${describeValue(file)}`);
    }
  } else {
    if (name !== undefined || file !== undefined) throw new InvalidWriteError('address', 'supply an address or a name selector');
    checkSourceAddressShape(address, 'address', 'icon');
  }
  requireNonEmptyString(newName, 'newName');
}

export interface LibraryIconBlock extends TopLevelBlockNode {
  $cstNode?: CstNode;
  icons: ReadonlyArray<{ $cstNode?: CstNode }>;
}

export function addLibraryIconEdit(doc: ParsedDocument, placement: BlockPlacement<LibraryIconBlock>, name: string): TextEdit {
  const { fullText } = doc;
  const block = placement.block;
  if (!block?.$cstNode) {
    return blockInsertEdit('likec4lib', doc, {}, indent => `${indent}icons {\n${indent}  ${name}\n${indent}}`);
  }
  const close = GrammarUtils.findNodesForKeyword(block.$cstNode, '}')[0];
  if (!close) throw new InvalidWriteError('file', 'the icon list has no recovered closing brace');
  const lineStart = fullText.lastIndexOf('\n', close.offset - 1) + 1;
  const indent = fullText.slice(lineStart, close.offset);
  if (/^[\t ]*$/.test(indent) && lineStart > block.$cstNode.offset) {
    const last = block.icons.at(-1)?.$cstNode;
    const lastLine = last ? fullText.lastIndexOf('\n', last.offset - 1) + 1 : lineStart;
    const lastIndent = last ? fullText.slice(lastLine, last.offset) : '';
    const iconIndent = last && /^[\t ]+$/.test(lastIndent) ? lastIndent : indent + '  ';
    return { offset: lineStart, end: lineStart, newText: `${iconIndent}${name}\n` };
  }
  const space = /[\t ]/.test(fullText[close.offset - 1] ?? '') ? '' : ' ';
  return { offset: close.offset, end: close.offset, newText: `${space}${name} ` };
}

export function removeLibraryIconEdit(doc: ParsedDocument, icon: CustomLibraryIcon): TextEdit {
  const { fullText } = doc;
  const { offset, end } = icon.range;
  const blocks: readonly LibraryIconBlock[] = doc.ast.likec4lib ?? [];
  const block = blocks.find(entry => entry.icons.some(node => node.$cstNode?.offset === offset));
  if (!block?.$cstNode) throw new InvalidWriteError('name', 'the icon has no recovered declaration');
  if (block.icons.length > 1) return buildRemovalEdit(fullText, offset, end, { keepLineComments: true });

  const cst = block.$cstNode;
  return removeBlockKeepingComments(fullText, cst.offset, cst.end);
}

type TokenRange = { offset: number; end: number };

function targets(use: LibraryIconUse, file: string, range: TokenRange): boolean {
  const { target } = use;
  return target?.kind === 'custom' && target.file === file &&
    target.range.offset === range.offset && target.range.end === range.end;
}

export function isBoundTo(use: LibraryIconUse, icon: CustomLibraryIcon): boolean {
  return targets(use, icon.file, icon.range);
}

export function renameLibraryIconEdits(icon: CustomLibraryIcon, bound: readonly LibraryIconUse[], newName: string): Map<string, TextEdit[]> {
  const edits = new Map<string, TextEdit[]>();
  for (const { file, range } of [icon, ...bound]) {
    const group = edits.get(file) ?? [];
    group.push({ offset: range.offset, end: range.end, newText: newName });
    edits.set(file, group);
  }
  return edits;
}

// A reference can precede its declaration. Index cumulative shifts in text order,
// independently of the order in which the AST supplies the references.
function indexShifts(edits: ReadonlyMap<string, readonly TextEdit[]>) {
  const shifts = new Map<string, { end: number; delta: number }[]>();
  for (const [file, group] of edits) {
    let delta = 0;
    shifts.set(file, orderedTextEdits(group).map(({ offset, end, newText }) => {
      delta += newText.length - (end - offset);
      return { end, delta };
    }));
  }
  return shifts;
}

function renamedRange(file: string, range: TokenRange, shifts: ReturnType<typeof indexShifts>, newLength?: number): TokenRange {
  const changes = shifts.get(file) ?? [];
  let low = 0;
  let high = changes.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (changes[mid]!.end <= range.offset) low = mid + 1;
    else high = mid;
  }
  const offset = range.offset + (changes[low - 1]?.delta ?? 0);
  return { offset, end: offset + (newLength ?? range.end - range.offset) };
}

export function renameBindingViolations(
  before: LibraryIconIndex, after: LibraryIconIndex, icon: CustomLibraryIcon, newName: string,
  edits: ReadonlyMap<string, readonly TextEdit[]>,
): { captured: LibraryIconUse[]; changed: LibraryIconUse[] } {
  const shifts = indexShifts(edits);
  const renamed = renamedRange(icon.file, icon.range, shifts, newName.length);
  const key = (file: string, range: TokenRange) => JSON.stringify([file, range.offset, range.end]);
  const uses = new Map(after.uses.map(use => [key(use.file, use.range), use]));
  const captured: LibraryIconUse[] = [];
  const changed: LibraryIconUse[] = [];
  for (const use of before.uses) {
    const bound = isBoundTo(use, icon);
    const range = renamedRange(use.file, use.range, shifts, bound ? newName.length : undefined);
    const next = uses.get(key(use.file, range));
    if (!next) {
      changed.push(use);
      continue;
    }
    const onRenamed = targets(next, icon.file, renamed);
    if (!bound && onRenamed) {
      captured.push(use);
      continue;
    }
    const { target } = use;
    const preserved = bound ? onRenamed
      : target === null ? next.target === null
      : target.kind === 'builtin' ? next.target?.kind === 'builtin' && next.target.name === target.name
      : targets(next, target.file, renamedRange(target.file, target.range, shifts));
    if (!preserved || next.name !== (bound ? newName : use.name)) changed.push(use);
  }
  return { captured, changed };
}
