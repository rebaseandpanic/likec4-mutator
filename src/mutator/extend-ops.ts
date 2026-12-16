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
import type { AuthoredExtendAddress, BlockAddress, ExtendAddress } from '../query/types.js';
import { extendOccurrences, type ExtendBlockRef, type WorkspaceIndex } from '../query/workspace-index.js';
import { BodyInsertions } from './body-layout.js';
import { checkBraceBalance } from './brace-balance.js';
import { planBodyLinkReplacement, type BodyOwnerNode } from './cst-helpers.js';
import type { CstNode } from 'langium';
import type { TagListNode } from './comment-ownership.js';
import { appendTagsEdit, bodyBraces, tagListUpdateEdits } from './tag-list.js';
import { escapeString, formatLinkUrl, formatTag, generateBody, relationshipConnector } from './codegen.js';
import { getNodeIndent } from './indent.js';
import { buildReplaceMetadataEditOnNode } from './metadata-ops.js';
import type { MetadataInput, MetadataPatch } from './metadata-values.js';
import { orderedTextEdits, type TextEdit } from './text-edit.js';
import { AuthoredExtendError, checkFile, checkLinks, checkMetadata, checkReferenceForm, checkTags, InvalidWriteError, type RelatedConstruct } from './write-checks.js';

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

/**
 * How an authored extension is selected.  `usable: false` (a read, never a
 * write) takes the block from a file with syntax errors as the parser
 * recovered it (lc4m-15.79 ИНВ-10, D6).
 */
export interface AuthoredExtendSelection {
  usable?: boolean;
}

/** The syntax errors of `doc` as related constructs, 1-based; an error past the text is placed after its last character. */
export function syntaxDiagnostics(file: string, doc: ParsedDocument): RelatedConstruct[] {
  const lines = doc.fullText.split(/\r\n|\r|\n/);
  return doc.errors.map(({ line, column }): RelatedConstruct => ({
    file,
    line: line > 0 ? line : lines.length,
    column: column > 0 ? column : lines.at(-1)!.length + 1,
    construct: 'syntax-diagnostic',
  }));
}

/** Check the extension's file independently of the permissions on its owner. */
export function authoredExtendDocument(
  address: ExtendAddress,
  documents: ReadonlyMap<string, ParsedDocument>,
  editable: ReadonlySet<string> | undefined,
  prefix: string,
  selection: AuthoredExtendSelection = {},
): ParsedDocument {
  const { file } = address;
  const field = extendField(prefix, 'file');
  if (!documents.has(file)) checkFile(file, documents.keys(), field);
  const doc = documents.get(file)!;
  if (selection.usable === false) {
    if (editable && !editable.has(file)) {
      throw new InvalidWriteError(field, "'" + file + "' is outside the selected project's editable sources");
    }
    return doc;
  }
  if (doc.errors.length > 0) {
    throw new AuthoredExtendError(field, 'unusable-extend-file', 'the selected extension file has syntax errors', syntaxDiagnostics(file, doc));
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

/** One authored extension block, as a read selects it (lc4m-15.79 D6). */
export interface AuthoredExtendBlock<Block> {
  block: Block;
  address: AuthoredExtendAddress;
  doc: ParsedDocument;
}

/** One authored extension block with the insertion points of its body, as a write selects it. */
export interface SelectedAuthoredExtend<Block> extends AuthoredExtendBlock<Block> {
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

/** Resolve an ordinal only after the caller proved the candidates of its chosen identity; with the body's insertion points. */
export function selectAuthoredExtend<Block extends ExtendCandidate>(
  blocks: readonly Block[],
  address: ExtendAddress,
  doc: ParsedDocument,
  identityField: string,
  prefix: string,
): SelectedAuthoredExtend<Block> {
  return withInsertions(selectAuthoredExtendBlock(blocks, address, doc, identityField, prefix));
}

/** The insertion points of a selected block's body; a write only, the body must have its closing brace. */
export function withInsertions<Block extends ExtendCandidate>(selected: AuthoredExtendBlock<Block>): SelectedAuthoredExtend<Block> {
  const node = selected.block.node as BodyOwnerNode;
  const { fullText } = selected.doc;
  return { ...selected, inserts: BodyInsertions.forBody(node, fullText, getNodeIndent(node, fullText)) };
}

/**
 * {@link selectAuthoredExtend} without the insertion points: a read takes a
 * body the parser recovered without its closing brace (lc4m-15.79 D6).
 */
export function selectAuthoredExtendBlock<Block extends ExtendCandidate>(
  blocks: readonly Block[],
  address: ExtendAddress,
  doc: ParsedDocument,
  identityField: string,
  prefix: string,
): AuthoredExtendBlock<Block> {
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
  return { block: selected.block, address: selected.address, doc };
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
  return withInsertions(authoredElementExtendBlock(workspace, documents, editable, fqn, address, ownerField, prefix));
}

/**
 * {@link selectAuthoredElementExtend} without the insertion points; with
 * `usable: false` (a read) also in a file with syntax errors (D6).
 */
export function authoredElementExtendBlock(
  workspace: WorkspaceIndex,
  documents: ReadonlyMap<string, ParsedDocument>,
  editable: ReadonlySet<string> | undefined,
  fqn: string,
  address: ExtendAddress,
  ownerField: string,
  prefix: string,
  selection: AuthoredExtendSelection = {},
): AuthoredExtendBlock<ExtendBlockRef> {
  checkReferenceForm(fqn, ownerField);
  checkExtendAddress(address, prefix);
  const doc = authoredExtendDocument(address, documents, editable, prefix, selection);
  const blocks = workspace.extendBlocks(fqn);
  if (!workspace.declarationName(fqn)) {
    throw new AuthoredExtendError(ownerField, 'indeterminate-extend-set', 'expected one local declaration for ' + JSON.stringify(fqn),
      authoredExtendLocations(blocks.filter(block => block.file === address.file)));
  }
  return selectAuthoredExtendBlock(blocks, address, doc, ownerField, prefix);
}

/** What an `extend` block contributes. */
export interface ExtendContributions {
  /** Declared tags, without `#` */
  tags?: string[];
  links?: Array<{ url: string; label?: string }>;
  /** Metadata keys the element or relationship has nowhere yet (D86) */
  metadata?: MetadataInput;
}

/** Patch the selected block's own decorations. Null deletes a metadata key. */
export type ExtendContributionPatch = Omit<ExtendContributions, 'metadata'> & { metadata?: MetadataPatch };

export interface ElementExtendSelector extends ExtendAddress {
  fqn: string;
}

export function checkExtendContributionPatch(patch: unknown, workspace?: WorkspaceIndex): asserts patch is ExtendContributionPatch {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new InvalidWriteError('tags', 'expected a patch with tags, links or metadata');
  }
  for (const key of Reflect.ownKeys(patch)) {
    if (key !== 'tags' && key !== 'links' && key !== 'metadata') {
      throw new InvalidWriteError(String(key), 'unknown extension contribution field');
    }
  }
  const { tags, links, metadata } = patch as ExtendContributionPatch;
  if (tags === undefined && links === undefined && metadata === undefined) {
    throw new InvalidWriteError('tags', 'supply tags, links or metadata');
  }
  if (tags !== undefined && !Array.isArray(tags)) throw new InvalidWriteError('tags', 'expected an array of tags');
  if (links !== undefined && !Array.isArray(links)) throw new InvalidWriteError('links', 'expected an array of links');
  checkTags(tags, workspace);
  checkLinks(links);
  links?.forEach((link, index) => {
    for (const key of Reflect.ownKeys(link)) {
      if (key !== 'url' && key !== 'label') throw new InvalidWriteError('links[' + index + '].' + String(key), 'unknown link field');
    }
  });
  checkMetadata(metadata, true);
}

/** Replace decorations within one selected body, keeping its other content. */
export function patchAuthoredExtend<Block extends ExtendCandidate>(
  selected: SelectedAuthoredExtend<Block>, patch: ExtendContributionPatch,
): TextEdit[] {
  const { block, doc, inserts } = selected;
  const node = block.node as ExtendBlockNode;
  const { fullText } = doc;
  const indent = getNodeIndent(node, fullText);
  const edits: TextEdit[] = [];
  if (patch.tags !== undefined) {
    const body = node.body;
    const list = body?.tags as TagListNode | undefined;
    if (body?.$cstNode && list?.$cstNode) {
      edits.push(...tagListUpdateEdits(fullText, list, patch.tags, bodyBraces(body.$cstNode as CstNode)));
    } else if (patch.tags.length > 0) {
      inserts.prepend(patch.tags.map(tag => inserts.innerIndent + formatTag(tag) + '\n').join(''));
    }
  }
  if (patch.metadata !== undefined) {
    edits.push(...buildReplaceMetadataEditOnNode(node, fullText, indent, patch.metadata, inserts, edits));
  }
  // Two adjacent removals can both claim the horizontal separator on a shared line.
  const kept: TextEdit[] = [];
  for (const edit of orderedTextEdits(edits)) {
    const previous = kept.at(-1);
    if (previous && edit.offset < previous.end && /^[ \t]*$/.test(previous.newText) && /^[ \t]*$/.test(edit.newText)) {
      kept[kept.length - 1] = { offset: previous.offset, end: Math.max(previous.end, edit.end), newText: previous.newText || edit.newText };
    } else kept.push(edit);
  }
  const links = patch.links === undefined ? undefined : planBodyLinkReplacement(node, fullText, indent, patch.links, inserts, true);
  return inserts.apply(links?.(kept) ?? kept);
}

/** Options of `addElementExtend` (lc4m-15.30 US-10, D71). */
export interface AddElementExtendOpts extends ExtendContributions {
  /** Provide a file or an existing model block. When both are given the files must agree. */
  file?: string;
  block?: BlockAddress;
}

/** Options of `addRelationshipExtend` (lc4m-15.30 US-10, D72, D103). */
export interface AddRelationshipExtendOpts extends ExtendContributions {
  /** Provide a file or an existing model block. When both are given the files must agree. */
  file?: string;
  block?: BlockAddress;
  /** Connector spelling for a new block. A merge keeps the existing spelling. */
  kindForm?: 'bracket' | 'dot';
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
function relationExtendHeader(identity: RelationIdentity, written?: { source: string; target: string; titleLiteral?: string }, kindForm?: AddRelationshipExtendOpts['kindForm']): string {
  const connector = relationshipConnector(identity.kind, kindForm, identity.isBidirectional);
  const source = written?.source ?? identity.sourceFqn;
  const target = written?.target ?? identity.targetFqn;
  const title = written?.titleLiteral ?? (identity.title === '' ? undefined : `'${escapeString(identity.title)}'`);
  return `${source} ${connector} ${target}${title === undefined ? '' : ` ${title}`}`;
}

/** The text of a new `extend a -> b { … }` block on a line indented by `indent`. */
export function generateRelationExtend(
  indent: string, identity: RelationIdentity, contributions: ExtendContributions,
  written?: { source: string; target: string; titleLiteral?: string },
  kindForm?: AddRelationshipExtendOpts['kindForm'],
): string {
  return `${indent}extend ${relationExtendHeader(identity, written, kindForm)}${generateBody(indent, contributions)}`;
}

/** An `extend` block node with its body. */
type ExtendBlockNode = BodyOwnerNode & { body?: { tags?: { $cstNode?: { offset: number; end: number } } } };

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
    const list = block.body?.tags as TagListNode | undefined;
    // New tags read last: at the end of the first group, before `;`, after a space as in 0.26.0 (D5).
    if (list?.$cstNode) edits.push(appendTagsEdit(fullText, list, tags, { newTagSeparator: ' ' }));
    else inserts.prepend(`${inserts.innerIndent}${tags.map(formatTag).join(' ')}\n`);
  }
  for (const link of contributions.links ?? []) {
    inserts.append(`${inserts.innerIndent}link ${formatLinkUrl(link.url)}${link.label ? ` '${escapeString(link.label)}'` : ''}\n`);
  }
  if (contributions.metadata && Object.keys(contributions.metadata).length > 0) {
    edits.push(...buildReplaceMetadataEditOnNode(block, fullText, indent, contributions.metadata, inserts, edits));
  }
  return inserts.apply(edits);
}
