import { AstUtils, type AstNode, type CstNode } from 'langium';
import { libraryIconNames } from '../parser/grammar.js';
import type { ParsedDocument } from '../parser/types.js';
import { sourceFingerprint, type SourceAddress } from '../workspace/source-address.js';
import { toSourceRange } from './source-range.js';
import type { SourceRange } from './types.js';
import { mergeOrder } from './workspace-index.js';

export interface CustomLibraryIcon {
  readonly kind: 'custom';
  readonly name: string;
  readonly file: string;
  readonly range: SourceRange;
  readonly address: SourceAddress;
}

export type LibraryIcon = CustomLibraryIcon | { readonly kind: 'builtin'; readonly name: string };

export interface LibraryIconUse {
  readonly name: string;
  readonly file: string;
  readonly range: SourceRange;
  readonly target: LibraryIcon | null;
}

interface IconDeclaration extends AstNode {
  readonly name: string;
}

interface IconProperty extends AstNode {
  readonly libicon?: { readonly $refText: string; readonly $refNode?: CstNode };
}

/** One index for the physical source files, independent of their project memberships. */
export class LibraryIconIndex {
  readonly declarations: CustomLibraryIcon[] = [];
  readonly uses: LibraryIconUse[] = [];
  private readonly firstByName = new Map<string, CustomLibraryIcon>();

  constructor(
    documents: ReadonlyMap<string, ParsedDocument>,
    project: string,
    revision: (file: string) => SourceAddress['revision'],
  ) {
    const ordered = mergeOrder([...documents].map(([file, { ast }]) => ({ file, ast })));
    const uses: Array<Omit<LibraryIconUse, 'target'>> = [];
    for (const indexed of ordered) {
      const file = indexed.file!;
      const doc = documents.get(file)!;
      const icons = (doc.ast as { likec4lib?: Array<{ icons: IconDeclaration[] }> }).likec4lib ?? [];
      const declarations = icons.flatMap(block => block.icons);
      if (declarations.length > 0) {
        const fingerprint = sourceFingerprint(doc.fullText);
        for (const node of declarations) {
          if (!node.$cstNode || !node.name) continue;
          const range = toSourceRange(node.$cstNode);
          const icon: CustomLibraryIcon = {
            kind: 'custom', name: node.name, file, range,
            address: { kind: 'icon', project, file, offset: range.offset, end: range.end, fingerprint, revision: revision(file) },
          };
          this.declarations.push(icon);
          if (!this.firstByName.has(node.name)) this.firstByName.set(node.name, icon);
        }
      }
      for (const node of AstUtils.streamAst(doc.ast as AstNode)) {
        if (node.$type !== 'IconProperty') continue;
        const ref = (node as IconProperty).libicon;
        if (ref?.$refNode) uses.push({ name: ref.$refText, file, range: toSourceRange(ref.$refNode) });
      }
    }
    for (const use of uses) this.uses.push({ ...use, target: this.get(use.name) });
  }

  get(name: string): LibraryIcon | null {
    // LikeC4 loads physical documents in URI order, then the built-in library.
    // Its global MultiMapScope selects the first matching description.
    return this.firstByName.get(name) ?? (libraryIconNames().has(name) ? { kind: 'builtin', name } : null);
  }

  hasCustom(name: string): boolean {
    return this.firstByName.has(name);
  }

  list(kind: LibraryIcon['kind'] | undefined): LibraryIcon[] {
    const icons: LibraryIcon[] = kind === 'builtin' ? [] : [...this.declarations];
    if (kind !== 'custom') {
      for (const name of libraryIconNames()) icons.push({ kind: 'builtin', name });
    }
    return icons;
  }
}
