import { GrammarUtils, type CstNode } from 'langium';
import type { ParsedDocument } from '../parser/types.js';
import { sourceFingerprint, type SourceAddress } from '../workspace/source-address.js';
import type { SourceRange } from './types.js';
import type { WorkspaceIndex } from './workspace-index.js';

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
  readonly target: ImportTarget | null;
}

/** The root element reached through this import occurrence. */
export interface ImportTarget {
  readonly project: string;
  readonly fqn: string;
  readonly localFqn: string;
  readonly file: string;
  readonly range: SourceRange;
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
  projects?: ReadonlyMap<string, WorkspaceIndex>,
): ImportDeclaration[] {
  const nodes: readonly ImportNode[] = doc.ast.imports ?? [];
  if (nodes.length === 0) return [];
  const fingerprint = sourceFingerprint(doc.fullText);
  const declarations: ImportDeclaration[] = [];
  for (const node of nodes) {
    const cst = node.$cstNode;
    if (!cst || typeof node.project !== 'string') continue;
    const provider = node.project === selection ? undefined : projects?.get(node.project);
    const items: ImportItem[] = [];
    for (let current = node.imports; current; current = current.prev) {
      const reference = current.imported;
      if (!reference?.$refNode) continue;
      const range = rangeOf(reference.$refNode);
      const name = reference.$refText;
      const declaration = provider?.rootDeclaration(name);
      items.push({
        name,
        range,
        address: {
          kind: 'import', project: selection, file, offset: range.offset, end: range.end, fingerprint,
          ...(revision && { revision }),
        },
        target: declaration ? {
          ...declaration, project: node.project, localFqn: name, fqn: `@${node.project}.${name}`,
        } : null,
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

/** A name identifies an occurrence only when its file declares it once. */
export function importBindings(declarations: readonly ImportDeclaration[]): ReadonlyMap<string, ImportItem> {
  const byName = new Map<string, ImportItem[]>();
  for (const { items } of declarations) {
    for (const item of items) {
      const previous = byName.get(item.name);
      if (previous) previous.push(item);
      else byName.set(item.name, [item]);
    }
  }
  const unique = new Map<string, ImportItem>();
  for (const [name, items] of byName) {
    if (items.length === 1 && items[0]?.target) unique.set(name, items[0]);
  }
  return unique;
}
