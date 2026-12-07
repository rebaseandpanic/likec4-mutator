/**
 * Creation of `extend` blocks (lc4m-15.30 US-10): `extend <element> { … }`
 * and `extend <source> -[kind]-> <target> 'title' { … }` contributing tags,
 * links and metadata, written into a chosen file — or merged into the
 * file's first block of the same target (FR-050): new tags after the
 * block's tags, new links and metadata keys at its end, nothing the block
 * already has repeated.
 */
import type { ParsedDocument } from '../parser/types.js';
import type { Decorations } from '../query/extend-merge.js';
import type { RelationIdentity } from '../query/relation-extends.js';
import { toSourceRange } from '../query/source-range.js';
import type { AuthoredExtendAddress, ExtendAddress } from '../query/types.js';
import { extendOccurrences, type ExtendBlockRef, type WorkspaceIndex } from '../query/workspace-index.js';
import { BodyInsertions } from './body-layout.js';
import { checkBraceBalance } from './brace-balance.js';
import type { BodyOwnerNode } from './cst-helpers.js';
import { escapeString, formatLinkUrl, formatTag, generateBody } from './codegen.js';
import { getNodeIndent } from './indent.js';
import { buildReplaceMetadataEditOnNode } from './metadata-ops.js';
import type { MetadataInput } from './metadata-values.js';
import type { TextEdit } from './text-edit.js';
import { AuthoredExtendError, checkFile, checkReferenceForm, InvalidWriteError, type RelatedConstruct } from './write-checks.js';

export function extendField(prefix: string, name: 'file' | 'occurrence'): string {
  return prefix === '' ? name : prefix + '.' + name;
}

/** Check the request's shape before any lookup of sources or occurrences. */
export function checkExtendAddress(value: unknown, prefix = 'extend'): asserts value is ExtendAddress {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new InvalidWriteError(prefix || 'file', 'expected an authored extension selector');
  }
  const { file, occurrence } = value as Partial<ExtendAddress>;
  if (typeof file !== 'string' || file === '') {
    throw new InvalidWriteError(extendField(prefix, 'file'), 'expected a non-empty source file');
  }
  if (occurrence !== undefined && (!Number.isSafeInteger(occurrence) || occurrence < 1)) {
    throw new InvalidWriteError(extendField(prefix, 'occurrence'), 'expected a positive safe integer');
  }
}

/** Shape checks for the ordinary relationship selector's optional position. */
export function checkAuthoredRelationshipPosition(value: unknown): void {
  if (value === undefined) return;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new InvalidWriteError('position', 'expected a position with a file, line and column');
  }
  const position = value as Record<string, unknown>;
  for (const key of Object.keys(position)) {
    if (key !== 'file' && key !== 'line' && key !== 'column') {
      throw new InvalidWriteError('position.' + key, 'unknown position field');
    }
  }
  if (typeof position.file !== 'string' || position.file === '') {
    throw new InvalidWriteError('position.file', 'expected a non-empty source file');
  }
  for (const key of ['line', 'column'] as const) {
    const coordinate = position[key];
    if (typeof coordinate !== 'number' || !Number.isInteger(coordinate) || coordinate < 1) {
      throw new InvalidWriteError('position.' + key, 'expected a 1-based integer');
    }
  }
}

/** Check the extension's file independently of the permissions on its owner. */
export function authoredExtendDocument(
  address: ExtendAddress,
  documents: ReadonlyMap<string, ParsedDocument>,
  editable: ReadonlySet<string> | undefined,
  prefix: string,
): ParsedDocument {
  const { file } = address;
  const field = extendField(prefix, 'file');
  if (!documents.has(file)) checkFile(file, documents.keys(), field);
  const doc = documents.get(file)!;
  if (doc.errors.length > 0) {
    const lines = doc.fullText.split(/\r\n|\r|\n/);
    const related = doc.errors.map(({ line, column }): RelatedConstruct => ({
      file,
      line: line > 0 ? line : lines.length,
      column: column > 0 ? column : lines.at(-1)!.length + 1,
      construct: 'syntax-diagnostic',
    }));
    throw new AuthoredExtendError(field, 'unusable-extend-file', 'the selected extension file has syntax errors', related);
  }
  const imbalance = checkBraceBalance(doc.fullText);
  if (imbalance !== null) {
    throw new AuthoredExtendError(field, 'unusable-extend-file', 'the selected extension file has syntax errors: ' + imbalance);
  }
  if (editable && !editable.has(file)) {
    throw new InvalidWriteError(field, "'" + file + "' is outside the selected project's editable sources");
  }
  return doc;
}

interface ExtendCandidate {
  file?: string;
  node: { $cstNode?: Parameters<typeof toSourceRange>[0] };
}

export interface SelectedAuthoredExtend<Block> {
  block: Block;
  address: AuthoredExtendAddress;
  doc: ParsedDocument;
  inserts: BodyInsertions;
}

/** Source locations of extension blocks for a selection or shared-contribution refusal. */
export function authoredExtendLocations(blocks: readonly ExtendCandidate[]): RelatedConstruct[] {
  return blocks.flatMap(({ file, node }): RelatedConstruct[] => {
    if (file === undefined || !node.$cstNode) return [];
    const range = toSourceRange(node.$cstNode);
    return [{ file, line: range.line + 1, column: range.column + 1, range, construct: 'extend-block' }];
  });
}

/** Resolve an ordinal only after the caller proved the candidates of its chosen identity. */
export function selectAuthoredExtend<Block extends ExtendCandidate>(
  blocks: readonly Block[],
  address: ExtendAddress,
  doc: ParsedDocument,
  identityField: string,
  prefix: string,
): SelectedAuthoredExtend<Block> {
  const { file, occurrence } = address;
  const candidates = blocks.filter(block => block.file === file);
  if (candidates.length === 0) {
    throw new AuthoredExtendError(identityField, 'no-applicable-extend', 'no authored extension of the selected identity in ' + JSON.stringify(file));
  }
  const field = extendField(prefix, 'occurrence');
  if (occurrence === undefined && candidates.length > 1) {
    throw new AuthoredExtendError(field, 'ambiguous-occurrence', 'choose an occurrence from 1 to ' + candidates.length, authoredExtendLocations(candidates));
  }
  const selected = extendOccurrences(candidates)[(occurrence ?? 1) - 1];
  if (!selected?.address) {
    throw new AuthoredExtendError(field, 'occurrence-out-of-range', 'occurrence ' + occurrence + ' is outside the range 1 to ' + candidates.length,
      authoredExtendLocations(candidates));
  }
  const node = selected.block.node as BodyOwnerNode;
  const body = node.body?.$cstNode;
  if (!node.$cstNode || !body || doc.fullText[body.offset] !== '{') {
    throw new AuthoredExtendError(identityField, 'indeterminate-extend-set', 'the selected extension has no identifiable authored body',
      authoredExtendLocations([selected.block]));
  }
  return {
    block: selected.block,
    address: selected.address,
    doc,
    inserts: BodyInsertions.forBody(node, doc.fullText, getNodeIndent(node, doc.fullText)),
  };
}

/** Select the block of one uniquely declared local element. */
export function selectAuthoredElementExtend(
  workspace: WorkspaceIndex,
  documents: ReadonlyMap<string, ParsedDocument>,
  editable: ReadonlySet<string> | undefined,
  fqn: string,
  address: ExtendAddress,
  ownerField: string,
  prefix: string,
): SelectedAuthoredExtend<ExtendBlockRef> {
  checkReferenceForm(fqn, ownerField);
  checkExtendAddress(address, prefix);
  const doc = authoredExtendDocument(address, documents, editable, prefix);
  const blocks = workspace.extendBlocks(fqn);
  if (!workspace.declarationName(fqn)) {
    throw new AuthoredExtendError(ownerField, 'indeterminate-extend-set', 'expected one local declaration for ' + JSON.stringify(fqn),
      authoredExtendLocations(blocks.filter(block => block.file === address.file)));
  }
  return selectAuthoredExtend(blocks, address, doc, ownerField, prefix);
}

/** What an `extend` block contributes. */
export interface ExtendContributions {
  /** Declared tags, without `#` */
  tags?: string[];
  links?: Array<{ url: string; label?: string }>;
  /** Metadata keys the element or relationship has nowhere yet (D86) */
  metadata?: MetadataInput;
}

/** Options of `addElementExtend` (lc4m-15.30 US-10, D71). */
export interface AddElementExtendOpts extends ExtendContributions {
  /** The loaded file the block is written to (required) */
  file: string;
}

/** Options of `addRelationshipExtend` (lc4m-15.30 US-10, D72, D103). */
export interface AddRelationshipExtendOpts extends ExtendContributions {
  /** The loaded file the block is written to (required) */
  file: string;
  /**
   * Accept an identity that other relationships share: the block then
   * applies to all of them, as LikeC4 matches blocks by identity (D72)
   */
  shared?: boolean;
}

/** Whether `contributions` contribute anything. */
export function contributesAnything(contributions: ExtendContributions): boolean {
  return (contributions.tags?.length ?? 0) > 0 || (contributions.links?.length ?? 0) > 0 || Object.keys(contributions.metadata ?? {}).length > 0;
}

/**
 * The part of `contributions` a block that already holds `existing` does
 * not have (FR-050): its tags and links are not repeated, and a tag or link
 * given twice is written once.  Metadata keys are all new (D86).
 */
export function newContributions(existing: Decorations | undefined, contributions: ExtendContributions): ExtendContributions {
  const tags = [...new Set(contributions.tags ?? [])].filter((tag) => !(existing?.tags ?? []).includes(tag));
  const sameLink = (a: { url: string; label?: string }, b: { url: string; label?: string }): boolean =>
    a.url === b.url && (a.label ?? '') === (b.label ?? '');
  const links: Array<{ url: string; label?: string }> = [];
  for (const link of contributions.links ?? []) {
    if ((existing?.links ?? []).some((other) => sameLink(other, link)) || links.some((other) => sameLink(other, link))) continue;
    links.push(link);
  }
  return {
    ...(tags.length > 0 && { tags }),
    ...(links.length > 0 && { links }),
    ...(contributions.metadata && Object.keys(contributions.metadata).length > 0 && { metadata: contributions.metadata }),
  };
}

/** The text of a new `extend <fqn> { … }` block on a line indented by `indent`. */
export function generateElementExtend(indent: string, fqn: string, contributions: ExtendContributions): string {
  return `${indent}extend ${fqn}${generateBody(indent, contributions)}`;
}

/**
 * The header of an `extend` block of the relationships of `identity`:
 * the endpoints in their destination spelling, the bracket connector of LikeC4's
 * `RelationConnector` carrying the kind and the direction — `-[kind]->`,
 * `-[kind]<->`, or `->` / `<->` without a kind — and the title when there
 * is one.  LikeC4 matches the block by all of them.
 */
function relationExtendHeader(identity: RelationIdentity, written?: { source: string; target: string; titleLiteral?: string }): string {
  const kind = identity.kind;
  const arrow = kind ? `-[${kind}]${identity.isBidirectional ? '<->' : '->'}` : identity.isBidirectional ? '<->' : '->';
  const source = written?.source ?? identity.sourceFqn;
  const target = written?.target ?? identity.targetFqn;
  const title = written?.titleLiteral ?? (identity.title === '' ? undefined : `'${escapeString(identity.title)}'`);
  return `${source} ${arrow} ${target}${title === undefined ? '' : ` ${title}`}`;
}

/** The text of a new `extend a -> b { … }` block on a line indented by `indent`. */
export function generateRelationExtend(
  indent: string, identity: RelationIdentity, contributions: ExtendContributions,
  written?: { source: string; target: string; titleLiteral?: string },
): string {
  return `${indent}extend ${relationExtendHeader(identity, written)}${generateBody(indent, contributions)}`;
}

/** An `extend` block node with its body. */
type ExtendBlockNode = BodyOwnerNode & { body?: { tags?: { $cstNode?: { end: number } } } };

/**
 * The edits that merge `contributions` (already reduced by
 * {@link newContributions}) into the existing block `block` of `doc`
 * (FR-050): tags after the block's last tag (else opening the body), links
 * at its end, metadata keys into its first `metadata { }` block (created
 * at the end when it has none).
 */
export function mergeIntoExtendEdits(block: ExtendBlockNode, doc: ParsedDocument, contributions: ExtendContributions): TextEdit[] {
  const { fullText } = doc;
  const indent = getNodeIndent(block, fullText);
  const inserts = BodyInsertions.forBody(block, fullText, indent);
  const edits: TextEdit[] = [];
  const tags = contributions.tags ?? [];
  if (tags.length > 0) {
    const tagsEnd = block.body?.tags?.$cstNode?.end;
    if (tagsEnd !== undefined) edits.push({ offset: tagsEnd, end: tagsEnd, newText: ` ${tags.map(formatTag).join(' ')}` });
    else inserts.prepend(`${inserts.innerIndent}${tags.map(formatTag).join(' ')}\n`);
  }
  for (const link of contributions.links ?? []) {
    inserts.append(`${inserts.innerIndent}link ${formatLinkUrl(link.url)}${link.label ? ` '${escapeString(link.label)}'` : ''}\n`);
  }
  if (contributions.metadata && Object.keys(contributions.metadata).length > 0) {
    edits.push(...buildReplaceMetadataEditOnNode(block, fullText, indent, contributions.metadata, inserts));
  }
  return inserts.apply(edits);
}
