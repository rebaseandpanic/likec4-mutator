import { GrammarUtils, type CstNode } from 'langium';
import type { ParsedDocument } from '../parser/types.js';
import { sourceFingerprint, type SourceAddress } from '../workspace/source-address.js';
import type { SourceRange } from './types.js';

interface ImportedNode {
  readonly imported?: { readonly $refNode?: CstNode; readonly $refText: string };
  readonly prev?: ImportedNode;
}

interface ImportNode {
  readonly project: string;
  readonly imports?: ImportedNode;
  readonly $cstNode?: CstNode;
}

export interface ImportItem {
  readonly name: string;
  readonly range: SourceRange;
  readonly address: SourceAddress;
}

export interface ImportDeclaration {
  readonly file: string;
  readonly project: string;
  readonly form: 'single' | 'list';
  readonly range: SourceRange;
  readonly items: readonly ImportItem[];
}

function rangeOf(node: CstNode): SourceRange {
  return { offset: node.offset, end: node.end, line: node.range.start.line, column: node.range.start.character };
}

export function readImportDeclarations(
  doc: ParsedDocument,
  file: string,
  selection: string,
  revision?: SourceAddress['revision'],
): ImportDeclaration[] {
  const nodes: readonly ImportNode[] = doc.ast.imports ?? [];
  if (nodes.length === 0) return [];
  const fingerprint = sourceFingerprint(doc.fullText);
  const declarations: ImportDeclaration[] = [];
  for (const node of nodes) {
    const cst = node.$cstNode;
    if (!cst || typeof node.project !== 'string') continue;
    const items: ImportItem[] = [];
    for (let current = node.imports; current; current = current.prev) {
      const reference = current.imported;
      if (!reference?.$refNode) continue;
      const range = rangeOf(reference.$refNode);
      items.push({
        name: reference.$refText,
        range,
        address: {
          kind: 'import', project: selection, file, offset: range.offset, end: range.end, fingerprint,
          ...(revision && { revision }),
        },
      });
    }
    declarations.push({
      file,
      project: node.project,
      form: GrammarUtils.findNodeForKeyword(cst, '{') ? 'list' : 'single',
      range: rangeOf(cst),
      items: items.reverse(),
    });
  }
  return declarations;
}
