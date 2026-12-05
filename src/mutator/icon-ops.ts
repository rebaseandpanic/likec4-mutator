import { GrammarUtils, type CstNode } from 'langium';
import { commentRanges } from '../parser/grammar.js';
import type { ParsedDocument } from '../parser/types.js';
import type { CustomLibraryIcon } from '../query/icon-index.js';
import type { SourceAddress } from '../workspace/source-address.js';
import { blockInsertEdit, type BlockPlacement, type TopLevelBlockNode } from './block-placement.js';
import { buildRemovalEdit } from './cst-helpers.js';
import type { TextEdit } from './text-edit.js';
import { InvalidWriteError } from './write-checks.js';

export interface AddLibraryIconOptions {
  name: string;
  file?: string;
}

export type RemoveLibraryIconSelector =
  | { address: SourceAddress; name?: never; file?: never }
  | { name: string; file?: string; address?: never };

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
  const comments = commentRanges(cst.text).map(range => cst.text.slice(range.offset, range.end));
  if (comments.length > 0) return { offset: cst.offset, end: cst.end, newText: comments.join('\n') };
  return buildRemovalEdit(fullText, cst.offset, cst.end, { keepLineComments: true });
}
