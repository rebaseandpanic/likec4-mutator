/**
 * Text-edit operations that target model relationships.
 */
import type { ParsedDocument } from '../parser/types.js';
import { GrammarUtils, type AstNode } from 'langium';
import { getServices } from '../parser/services.js';
import type { resolveFqnRef } from '../query/fqn.js';
import { WorkspaceIndex, resolveRelations, type ResolvedRelation } from '../query/workspace-index.js';
import { declaredRelationTitle, type ExtendRelationNode } from '../query/relation-extends.js';
import { removeIndent, toSingleLine } from '../query/likec4-text.js';
import { relationKind } from '../query/relation-node.js';
import { lineEndingOf, type TextEdit } from './text-edit.js';
import type { TextInput } from './text-values.js';
import { checkKind, checkReferenceForm, checkReferenceInput, InvalidWriteError } from './write-checks.js';
import { getNodeIndent } from './indent.js';
import {
  generateRelationship,
  relationshipStyleEntries,
  styleBlock,
  generateMetadataBlock,
  escapeString,
  formatRelationText,
  formatLinkUrl,
  formatTag,
  quoteOrdinaryText,
  relationshipConnector,
  RELATION_STRING_KEYS,
  usesMarkdown,
  type RelationStringKey,
  type RelationshipStyle,
  type RelationshipPlacements,
} from './codegen.js';
import { BodyInsertions } from './body-layout.js';
import { blockInsertEdit, firstModelBlock, type BlockPlacement } from './block-placement.js';
import { buildMergeStyleEdits, clearedStyleEntries, type RelationshipStylePatch } from './style-ops.js';
import {
  buildRemovalEdit,
  buildInsertBodySnippet,
  planBodyLinkReplacement,
  buildReplaceTagsInPlaceEdit,
  collectLeaves,
  mergeAdjacentRemovals,
  removalEditsForRanges,
  removePropertiesKeepingComments,
  type BodyOwnerNode,
  type CstNodeLike,
} from './cst-helpers.js';
import {
  buildReplaceMetadataEditOnNode,
  collectMetadataUpserts,
} from './metadata-ops.js';
import type { MetadataInput, MetadataPatch } from './metadata-values.js';
import type { ExtendAddress } from '../query/types.js';
import { checkExtendAddress } from './extend-ops.js';

/** The decoder and SDK accept the same implicit-source extension placement. */
export function checkRelationshipExtendPlacement(
  extend: unknown, source: unknown, target: unknown, placement: unknown, file: unknown,
): asserts extend is ExtendAddress {
  checkExtendAddress(extend);
  for (const key of Object.keys(extend)) {
    if (key !== 'file' && key !== 'occurrence') {
      throw new InvalidWriteError('extend.' + key, 'unknown extension selector field');
    }
  }
  checkReferenceForm(source as string, 'source');
  checkReferenceInput(target as string, 'target');
  if (placement !== undefined && placement !== 'nested') {
    throw new InvalidWriteError('placement', 'an extension placement requires a nested relationship');
  }
  if (file !== undefined) throw new InvalidWriteError('file', 'file conflicts with the extension placement');
}

/**
 * Build a TextEdit that inserts a new relationship at model level, on its
 * own line at the end of `placement`'s `model` block, or in a new `model`
 * block appended at the end of `doc` when it names none.
 *
 * @param doc       - Parsed document
 * @param source    - Source element identifier (local name or FQN)
 * @param target    - Target element identifier (local name or FQN)
 * @param label     - Optional relationship label
 * @param placement - Where in `doc` the relationship goes (default: the first
 *                    `model` block of `doc`)
 * @returns TextEdit to insert the relationship
 */
export function addRelationshipEdit(
  doc: ParsedDocument,
  source: string,
  target: string,
  label?: TextInput,
  opts?: RelationshipPlacements & {
    description?: TextInput;
    technology?: TextInput;
    tags?: string[];
    links?: Array<{ url: string; label?: string }>;
    metadata?: MetadataInput;
    style?: RelationshipStyle;
    kind?: string;
    kindForm?: 'bracket' | 'dot';
    bidirectional?: boolean;
  },
  placement?: Pick<BlockPlacement, 'block'>,
): TextEdit {
  return blockInsertEdit('model', doc, placement ?? firstModelBlock(doc), (indent) =>
    generateRelationship({
      indent,
      source,
      target,
      kind: opts?.kind,
      kindForm: opts?.kindForm,
      bidirectional: opts?.bidirectional,
      label,
      textPlacement: opts?.textPlacement,
      tagsPlacement: opts?.tagsPlacement,
      description: opts?.description,
      technology: opts?.technology,
      tags: opts?.tags,
      links: opts?.links,
      metadata: opts?.metadata,
      style: opts?.style,
    }, lineEndingOf(doc.fullText)),
  );
}

/**
 * Build a TextEdit that removes a relationship matching the given source and
 * target.  Endpoints are matched as described for {@link matchRelations}.
 * Only the first matching relationship is removed.
 *
 * @param doc       - Parsed document
 * @param source    - Source FQN (or reference text as written) to match
 * @param target    - Target FQN (or reference text as written) to match
 * @param workspace - Index of all documents of the project, used to resolve
 *                    references to elements declared in other files
 *                    (defaults to an index of `doc` alone)
 * @returns TextEdit that deletes the relationship line
 */
export function removeRelationshipEdit(
  doc: ParsedDocument,
  source: string,
  target: string,
  workspace?: WorkspaceIndex,
): TextEdit {
  const { ast, fullText } = doc;

  const [rel] = matchRelations(ast, { source, target }, workspace);
  if (!rel) {
    throw new Error(`Relationship '${source} -> ${target}' not found`);
  }
  if (!rel.$cstNode) throw new Error(`Relationship '${source} -> ${target}' has no CST node`);

  return removeRelationNodeEdit(fullText, rel);
}

/**
 * Build a TextEdit that deletes one `Relation` node, together with its
 * leading indentation / newline and trailing newline.
 *
 * @param fullText - Text of the document the node belongs to
 * @param node     - The `Relation` AST node to delete
 */
export function removeRelationNodeEdit(fullText: string, node: unknown): TextEdit {
  const cst = (node as RelationAstNode).$cstNode;
  if (!cst) throw new Error('Relationship has no CST node');

  const { offset, end, newText } = buildRemovalEdit(fullText, cst.offset, cst.end);
  return { offset, end, newText };
}

// ---------------------------------------------------------------------------
// updateRelationship
// ---------------------------------------------------------------------------

/** Match clause used to locate a relationship to update. */
export interface UpdateRelationshipMatcher {
  /** Source FQN (local or project-qualified) or reference text as written — required */
  source: string;
  /** Target FQN (local or project-qualified) or reference text as written — required */
  target: string;
  /** Optional: only match relations whose `kind` reference text equals this */
  matchKind?: string;
  /** Optional: match an exact inline title or a normalized declared body-only title. */
  matchTitle?: string;
}

/** Patch payload for {@link selectedRelationshipPatchEdits}. */
export interface UpdateRelationshipPatch {
  /** Set one authored dynamic-view navigation, or clear all assignments. */
  navigateTo?: string | null;
  /** Edit the authored roles and connector in the selected declaration. */
  identity?: RelationshipIdentityPatch;
  /** New relationship label, or null to remove all authored title assignments. */
  label?: TextInput | null;
  /** New description, or null to remove all authored descriptions. */
  description?: TextInput | null;
  /** New technology, or null to remove all authored technology assignments. */
  technology?: TextInput | null;
  /** New tag set.  REPLACE.  Empty array clears all existing tags. */
  tags?: string[];
  /** New link set.  REPLACE.  Empty array clears all existing links. */
  links?: Array<{ url: string; label?: string }>;
  /**
   * Metadata patch — MERGE semantics with `null` deletion.  Keys absent from
   * the patch are preserved; keys mapped to `null` are deleted; everything
   * else is upserted.
   */
  metadata?: MetadataPatch;
  /** Style patch. Null clears a field, and omitted fields are preserved. */
  style?: RelationshipStylePatch;
}

export interface RelationshipIdentityPatch<Endpoint = string> {
  source?: Endpoint;
  target?: Endpoint;
  kind?: string | null;
  kindForm?: 'dot' | 'bracket';
  bidirectional?: boolean;
}

export function checkRelationshipIdentity(value: unknown, checkEndpoint: (value: unknown, field: string) => void): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value) || Object.keys(value).length === 0) {
    throw new InvalidWriteError('identity', 'expected a non-empty relationship identity patch');
  }
  for (const [key, option] of Object.entries(value)) {
    const field = 'identity.' + key;
    switch (key) {
      case 'source': case 'target': checkEndpoint(option, field); break;
      case 'kind': if (option !== null) checkKind(option as string, 'relationship', undefined, field); break;
      case 'kindForm':
        if (option !== 'dot' && option !== 'bracket') throw new InvalidWriteError(field, "expected 'dot' or 'bracket'");
        break;
      case 'bidirectional':
        if (typeof option !== 'boolean') throw new InvalidWriteError(field, 'expected a boolean');
        break;
      default: throw new InvalidWriteError(field, 'unknown identity field');
    }
  }
}

export function checkLogicalRelationshipEndpoint(value: unknown, field: string): void {
  checkReferenceInput(value as string, field);
}

/** The final connector after applying the shared identity rules. */
export function patchedRelationshipConnector(
  node: RelationAstNode, patch: RelationshipIdentityPatch<unknown>, workspace: WorkspaceIndex,
) {
  const writtenKind = relationKind(node);
  const kind = patch.kind === undefined ? writtenKind : patch.kind ?? undefined;
  if (kind !== undefined) checkKind(kind, 'relationship', workspace, 'identity.kind');
  const bidirectional = patch.bidirectional ?? node.isBidirectional === true;
  if (patch.kindForm === 'dot' && (kind === undefined || bidirectional)) {
    throw new InvalidWriteError('identity.kindForm', 'the dot form needs a directed relationship of a declared kind');
  }
  return { kind, bidirectional, connector: relationshipConnector(kind, patch.kindForm ??
    (!bidirectional && node.dotKind ? 'dot' : 'bracket'), bidirectional) };
}

/** Edit the written identity without rebuilding the declaration body. */
export function relationshipHeaderEdits(
  node: RelationAstNode, written: { source?: string; target?: string; connector: string },
  preserveComments: (edit: TextEdit) => TextEdit, field: string,
): TextEdit[] {
  const source = node.source?.$cstNode;
  const target = node.target?.$cstNode;
  if (!node.$cstNode || !target) throw new InvalidWriteError(field, 'cannot locate the relationship header');
  const tokens = collectLeaves(node.$cstNode).filter(token => token.offset >= (source?.end ?? node.$cstNode!.offset) &&
    token.end <= target.offset && !token.text.startsWith('//') && !token.text.startsWith('/*'));
  const first = tokens[0];
  if (!first) throw new InvalidWriteError(field, 'cannot locate the relationship connector');
  const previous = relationshipConnector(relationKind(node), node.dotKind ? 'dot' : 'bracket', node.isBidirectional);
  const prefix = source === undefined && written.source !== undefined ? written.source + ' ' : '';
  const edits: TextEdit[] = [];
  if (previous !== written.connector) {
    edits.push({ offset: first.offset, end: first.end, newText: prefix + written.connector });
    for (const token of tokens.slice(1)) edits.push({ offset: token.offset, end: token.end, newText: '' });
  } else if (prefix !== '') edits.push({ offset: first.offset, end: first.offset, newText: prefix });
  if (source && written.source !== undefined) edits.push(preserveComments({ offset: source.offset, end: source.end, newText: written.source }));
  if (written.target !== undefined) edits.push(preserveComments({ offset: target.offset, end: target.end, newText: written.target }));
  return edits;
}

/**
 * Build the TextEdits that apply `patch` to the selected relation `node` of
 * `doc` (see {@link relationPatchEdits}), after checking the patch: a patch
 * without any field is `nothing to update`, an empty metadata array is
 * rejected.
 */
export function selectedRelationshipPatchEdits(doc: ParsedDocument, node: unknown, patch: UpdateRelationshipPatch): TextEdit[] {
  checkRelationshipPatch(patch);
  return relationPatchEdits(node as RelationAstNode, doc.fullText, patch, { inlineStrings: 'rewrite' });
}

/** Whether clearing the title removes a positional literal or a named assignment. */
export function hasAuthoredRelationshipTitle(node: unknown): boolean {
  const relation = node as RelationAstNode;
  return relation.title !== undefined || relation.body?.props?.some(prop =>
    prop.$type === 'RelationStringProperty' && prop.key === 'title') === true;
}

/** Throw `nothing to update` for a patch without any field, and for an empty metadata array. */
function checkRelationshipPatch(patch: UpdateRelationshipPatch): void {
  const hasAny =
    patch.navigateTo !== undefined ||
    patch.identity !== undefined ||
    patch.label !== undefined ||
    patch.description !== undefined ||
    patch.technology !== undefined ||
    patch.tags !== undefined ||
    patch.links !== undefined ||
    patch.metadata !== undefined ||
    patch.style !== undefined;
  if (!hasAny) {
    throw new Error('nothing to update');
  }
  if (patch.metadata) {
    for (const [k, v] of Object.entries(patch.metadata)) {
      if (Array.isArray(v) && v.length === 0) {
        throw new Error(
          `Invalid metadata patch for key '${k}': empty array not allowed by LikeC4 grammar`,
        );
      }
    }
  }
}

/** Options of {@link relationPatchEdits}. */
export interface RelationPatchOptions {
  /**
   * Where a patched description or technology goes when the relation line
   * already has one: `'rewrite'` replaces the line's string (model
   * relationships: LikeC4 reads it over the body); `'body-only'` leaves the
   * line as written and writes the body (deployment relationships: LikeC4
   * parses the line's strings but ignores them).
   */
  inlineStrings: 'rewrite' | 'body-only';
}

/**
 * Build the TextEdits that apply `patch` to the relation `rel` (a model or
 * deployment relationship) of a document whose text is `fullText`: the
 * title is written in the header or body according to its text form, tags
 * and links REPLACE, metadata MERGE with `null`
 * deleting a key, style MERGE per field.
 *
 * @returns A list of TextEdits — empty when no patch field actually produces a
 *          change (e.g. tags === [] for a relation that has no tags).
 */
export function relationPatchEdits(
  rel: RelationAstNode,
  fullText: string,
  patch: UpdateRelationshipPatch,
  options: RelationPatchOptions,
): TextEdit[] {
  const indent = getNodeIndent(rel, fullText);
  const inserts = BodyInsertions.forDeclaration(rel as BodyOwnerNode, fullText, indent);
  const headerTags = patch.tags !== undefined && rel.tags?.$cstNode
    ? buildReplaceHeaderTagsEdit(rel.tags.$cstNode, fullText, patch.tags)
    : undefined;
  const edits = buildRelationTextEdits(rel, fullText, patch, options, inserts, headerTags?.offset);
  if (patch.navigateTo !== undefined) edits.push(...relationshipNavigationEdits(rel, fullText, patch.navigateTo, inserts));
  const clearBodyTags = headerTags !== undefined && rel.body?.tags?.$cstNode !== undefined;
  if (headerTags) {
    edits.push(headerTags);
    patch = { ...patch, tags: undefined };
  }
  if (!rel.body?.$cstNode) {
    addNewRelationDecorations(patch, inserts);
    return inserts.apply(edits);
  }
  if (patch.tags !== undefined || clearBodyTags) {
    const e = buildRelationReplaceTagsEdit(rel, fullText, patch.tags ?? [], inserts);
    if (e) edits.push(e);
  }
  const links = patch.links === undefined ? undefined
    : planBodyLinkReplacement(rel as BodyOwnerNode, fullText, indent, patch.links, inserts);
  if (patch.metadata !== undefined && Object.keys(patch.metadata).length > 0) {
    edits.push(
      ...buildReplaceMetadataEditOnNode(rel as BodyOwnerNode, fullText, indent, patch.metadata, inserts, edits),
    );
  }
  if (patch.style !== undefined && Object.keys(patch.style).length > 0) {
    edits.push(...buildReplaceRelationStyleEdits(rel, fullText, indent, patch.style, inserts));
  }

  return inserts.apply(mergeAdjacentRemovals(fullText, links?.(edits) ?? edits));
}

function relationshipNavigationEdits(rel: RelationAstNode, source: string, target: string | null, inserts: BodyInsertions): TextEdit[] {
  const properties = (rel.body?.props ?? []).filter(prop => prop.$type === 'RelationNavigateToProperty');
  const value = properties[0]?.value as { view?: { $refNode?: CstNodeLike; $refText?: string } } | undefined;
  const first = target === null ? undefined : value?.view?.$refNode;
  const edits = removePropertiesKeepingComments(source, properties.slice(first === undefined ? 0 : 1)
    .flatMap(prop => prop.$cstNode ? [prop.$cstNode] : []));
  if (target === null) return edits;
  if (first === undefined) inserts.addProperty(`${inserts.innerIndent}navigateTo ${target}\n`);
  else if (value?.view?.$refText !== target) edits.push({ offset: first.offset, end: first.end, newText: target });
  return edits;
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

/**
 * Shape of an FqnRef-like AST node used as `source` / `target` on a Relation.
 * Carries the CST node for direct anchoring and is
 * compatible with {@link resolveFqnRef}'s `any` parameter.
 */
type FqnRefLike = Parameters<typeof resolveFqnRef>[0] & {
  $cstNode?: { offset: number; end: number };
};

/** A model or deployment relationship AST node, as the patch edits read it. */
export interface RelationAstNode {
  $cstNode?: { offset: number; end: number; content?: unknown[] };
  source?: FqnRefLike;
  target?: FqnRefLike;
  title?: string;
  /** Description written after the title */
  description?: string;
  /** Technology written after the description */
  technology?: string;
  kind?: { $refText?: string };
  dotKind?: { kind?: { $refText?: string } };
  isBidirectional?: boolean;
  /** Tags written on the relation line, after the title */
  tags?: { $cstNode?: { offset: number; end: number } };
  body?: {
    $cstNode?: { offset: number; end: number };
    props?: Array<{
      $type?: string;
      $cstNode?: { offset: number; end: number };
      key?: string;
      name?: string;
      value?: unknown;
      props?: Array<unknown>;
    }>;
    tags?: { $cstNode?: { offset: number; end: number } };
  };
}

/**
 * Relations of `ast` that match `matcher`, split by how the endpoints matched.
 *
 * `byFqn` holds relations whose resolved absolute source/target FQNs equal
 * `matcher.source` / `matcher.target` (so `app.api -> app.db` finds
 * `api -> db` written inside `app { ... }`).  `byText` holds relations whose
 * endpoints, as written in the source, equal the matcher — the pre-resolution
 * behaviour, kept so that callers addressing a relation by its local
 * reference text (`api -> db`) still find it.  A bidirectional relationship
 * matches its endpoints in either order.  `matchKind` / `matchTitle` /
 * `matchBidirectional` filter both lists.
 *
 * @param workspace - Index of all documents of the project (defaults to an
 *                    index of `ast` alone)
 */
export function findMatchingRelations(
  ast: unknown,
  matcher: UpdateRelationshipMatcher & { matchBidirectional?: boolean },
  workspace?: WorkspaceIndex,
): { byFqn: ResolvedRelation[]; byText: ResolvedRelation[] } {
  const docAst = ast as { models?: Array<{ elements?: unknown[] }> };
  const resolved = resolveRelations(docAst, workspace ?? new WorkspaceIndex([docAst]));
  const byFqn: ResolvedRelation[] = [];
  const byText: ResolvedRelation[] = [];
  const endpoints = (source: string, target: string, bidirectional: boolean): boolean =>
    (source === matcher.source && target === matcher.target) ||
    (bidirectional && source === matcher.target && target === matcher.source);
  const acceptsText = (input: string, fqn: string, text: string): boolean => input.startsWith('@') ? fqn === input : text === input;
  for (const rel of resolved) {
    const r = rel.node as RelationAstNode & { isBidirectional?: boolean };
    const bidirectional = r.isBidirectional === true;
    if (matcher.matchKind !== undefined && relationKind(r) !== matcher.matchKind) continue;
    if (matcher.matchTitle !== undefined && declaredRelationTitle(r) !== matcher.matchTitle) continue;
    if (matcher.matchBidirectional !== undefined && bidirectional !== matcher.matchBidirectional) continue;
    if (endpoints(rel.sourceFqn, rel.targetFqn, bidirectional)) {
      byFqn.push(rel);
    } else if ((acceptsText(matcher.source, rel.sourceFqn, rel.sourceText) && acceptsText(matcher.target, rel.targetFqn, rel.targetText)) ||
      (bidirectional && acceptsText(matcher.target, rel.sourceFqn, rel.sourceText) && acceptsText(matcher.source, rel.targetFqn, rel.targetText))) {
      byText.push(rel);
    }
  }
  return { byFqn, byText };
}

/**
 * Relations of `ast` matching `matcher`, with their resolved endpoints: the
 * absolute-FQN matches when there are any, otherwise the matches by
 * reference text as written (see {@link findMatchingRelations}).
 */
export function matchResolvedRelations(
  ast: unknown,
  matcher: UpdateRelationshipMatcher,
  workspace?: WorkspaceIndex,
): ResolvedRelation[] {
  const { byFqn, byText } = findMatchingRelations(ast, matcher, workspace);
  return byFqn.length > 0 ? byFqn : byText;
}

/**
 * Relations of `ast` matching `matcher`: the absolute-FQN matches when there
 * are any, otherwise the matches by reference text as written (see
 * {@link findMatchingRelations}).
 */
export function matchRelations(
  ast: unknown,
  matcher: UpdateRelationshipMatcher,
  workspace?: WorkspaceIndex,
): RelationAstNode[] {
  return matchResolvedRelations(ast, matcher, workspace).map((r) => r.node as RelationAstNode);
}

/** Encode and independently decode the ordinary title grammar of an extension. */
export function extensionTitleLiteral(title: string): { literal: string; decoded: string } {
  const literal = quoteOrdinaryText(title);
  const parsed = getServices().likec4.parser.LangiumParser.parse<AstNode & { title?: string }>(
    'extend a -> b ' + literal + ' { }', { rule: 'ExtendElementOrRelation' },
  );
  const decoded = parsed.value?.title;
  const token = GrammarUtils.findNodeForProperty(parsed.value?.$cstNode, 'title');
  if (parsed.lexerErrors.length || parsed.parserErrors.length || parsed.value?.$type !== 'ExtendRelation' ||
      token?.text !== literal || typeof decoded !== 'string') {
    throw new InvalidWriteError('label', 'the title cannot be represented in an ordinary relationship extension title');
  }
  return { literal, decoded: removeIndent(decoded) };
}

/** Replace the literal of an extension title, or insert it after the target. */
export function buildExtendRelationTitleEdit(node: ExtendRelationNode, literal: string): TextEdit {
  const rel = node as unknown as RelationAstNode;
  const [previous] = relationInlineText(rel);
  if (previous) return { offset: previous.offset, end: previous.end, newText: literal };
  const offset = rel.target?.$cstNode?.end;
  if (offset === undefined) throw new Error('extend block has no target position');
  return { offset, end: offset, newText: ' ' + literal };
}

export function removeExtendRelationTitle(node: ExtendRelationNode, source: string): TextEdit[] {
  return removalEditsForRanges(source, relationInlineText(node as unknown as RelationAstNode), { keepLineComments: true });
}

function relationInlineText(rel: RelationAstNode): CstNodeLike[] {
  if (!rel.$cstNode || !rel.target?.$cstNode) return [];
  const result: CstNodeLike[] = [];
  for (const leaf of collectLeaves(rel.$cstNode)) {
    if (leaf.offset < rel.target.$cstNode.end) continue;
    if (leaf.text === '{' || leaf.text.startsWith('#')) break;
    if (leaf.text.startsWith("'") || leaf.text.startsWith('"')) result.push(leaf);
  }
  return result;
}

function buildRelationTextEdits(
  rel: RelationAstNode,
  source: string,
  patch: UpdateRelationshipPatch,
  options: RelationPatchOptions,
  inserts: BodyInsertions,
  headerTagStart?: number,
): TextEdit[] {
  const logical = options.inlineStrings === 'rewrite';
  const requested = { title: patch.label, description: patch.description, technology: patch.technology };
  const inline = relationInlineText(rel);
  const cut = RELATION_STRING_KEYS.findIndex((key, index) => {
    const input = requested[key];
    return inline[index] !== undefined && (input === null ||
      ((logical || key === 'title') && input !== undefined && usesMarkdown(input)));
  });
  const removed = cut < 0 ? [] : inline.slice(cut);
  const edits = removalEditsForRanges(source, removed, { keepLineComments: true });
  const limit = headerTagStart ?? (rel.body ? undefined : rel.$cstNode?.end);
  if (limit !== undefined) for (const edit of edits) edit.end = Math.min(edit.end, limit);
  const lineEnding = lineEndingOf(source);

  for (const [index, key] of RELATION_STRING_KEYS.entries()) {
    const input = requested[key];
    const previous = inline[index];
    const moved = cut >= 0 && index >= cut && previous !== undefined;
    const properties = (rel.body?.props ?? []).filter(prop => prop.$type === 'RelationStringProperty' && prop.key === key);
    const emit = (literal: string) => inserts.addProperty(inserts.innerIndent + key + ' ' + literal + '\n');
    if (input === null) {
      edits.push(...removePropertiesKeepingComments(source, properties.flatMap(prop => prop.$cstNode ? [prop.$cstNode] : [])));
      continue;
    }
    if (input === undefined) {
      const raw = rel[key];
      if (logical && moved && raw !== undefined && (key !== 'description' || raw !== '')) {
        const normalized = key === 'technology' ? toSingleLine(raw) : raw;
        const literal = key === 'technology' && normalized !== removeIndent(raw)
          ? quoteOrdinaryText(normalized)
          : source.slice(previous.offset, previous.end);
        emit(literal);
      }
      continue;
    }

    const body = properties.flatMap(({ value }) => {
      const token = (value as { $cstNode?: CstNodeLike } | undefined)?.$cstNode;
      return token ? [token] : [];
    });

    const format = (indent: string, existingLiteral?: string) =>
      formatRelationText(key, input, { indent, lineEnding, existingLiteral }, logical ? 'label' : 'title');
    const keepInline = !moved && previous !== undefined && (key === 'title' || (logical && (key !== 'description' || rel.description !== '')));
    if (keepInline) {
      const literal = format(inserts.innerIndent);
      edits.push({ offset: previous.offset, end: previous.end, newText: literal });
      // The inline value controls this field. An empty description exposes the body value.
      if (key !== 'description' || literal !== "''") continue;
      if (body.length === 0) emit(literal);
    }
    for (const token of body) {
      edits.push({
        offset: token.offset,
        end: token.end,
        newText: format(getNodeIndent({ $cstNode: token }, source), token.text),
      });
    }
    if (!keepInline && body.length === 0) {
      const literal = format(inserts.innerIndent);
      const afterTarget = rel.target?.$cstNode?.end;
      if (key === 'title' && afterTarget !== undefined && !usesMarkdown(input)) {
        edits.push({ offset: afterTarget, end: afterTarget, newText: ' ' + literal });
      } else {
        emit(literal);
      }
    }
  }
  return edits;
}

/**
 * Replace the tags written on the relation line (`a -> b 'x' #t1 #t2`) with
 * `tags`, in place; an empty array removes them together with the blanks
 * before them.
 */
function buildReplaceHeaderTagsEdit(
  tagsCst: { offset: number; end: number },
  fullText: string,
  tags: string[],
): TextEdit {
  if (tags.length > 0) {
    return { offset: tagsCst.offset, end: tagsCst.end, newText: tags.map((t) => formatTag(t)).join(' ') };
  }
  let start = tagsCst.offset;
  while (start > 0 && (fullText[start - 1] === ' ' || fullText[start - 1] === '\t')) start--;
  return { offset: start, end: tagsCst.end, newText: '' };
}

/**
 * Replace (or insert / clear) the tags block in the body of a Relation.
 * Tags live on `body.tags` as a single `Tags` node.  Empty array clears all
 * tags; new tags are handed to `inserts` to open the body.
 */
function buildRelationReplaceTagsEdit(
  rel: RelationAstNode,
  fullText: string,
  tags: string[],
  inserts: BodyInsertions,
): TextEdit | null {
  const existingTagsCst = rel.body?.tags?.$cstNode;

  if (!existingTagsCst) {
    if (tags.length === 0) return null;
    inserts.prepend(tags.map((t) => `${inserts.innerIndent}${formatTag(t)}\n`).join(''));
    return null;
  }

  if (tags.length === 0) {
    const { offset, end, newText } = buildRemovalEdit(
      fullText,
      existingTagsCst.offset,
      existingTagsCst.end,
    );
    return { offset, end, newText };
  }
  return buildReplaceTagsInPlaceEdit(fullText, existingTagsCst, tags);
}

/**
 * Build the edits that merge per-field updates into the relation's
 * `style { ... }` block (the first one, which LikeC4 reads) in place, or
 * insert a fresh one.  Keys not in the patch, comments, separators and
 * indentation in the block are preserved (see {@link buildMergeStyleEdits}).
 */
function buildReplaceRelationStyleEdits(
  rel: RelationAstNode,
  fullText: string,
  indent: string,
  patch: RelationshipStylePatch,
  inserts: BodyInsertions,
): TextEdit[] {
  const [existingStyle, laterStyle] = (rel.body?.props ?? []).filter(p => p.$type === 'RelationStyleProperty');
  const entries = relationshipStyleEntries(patch);
  if (!existingStyle?.$cstNode) {
    if (entries.length === 0) return [];
    const edit = buildInsertBodySnippet(
      rel as BodyOwnerNode,
      indent,
      ii => styleBlock(entries, ii),
      inserts,
    );
    return edit ? [edit] : [];
  }
  return buildMergeStyleEdits(fullText, existingStyle, [...entries, ...clearedStyleEntries(patch)], indent + '    ', laterStyle !== undefined);
}

/** Collect decorations for a relationship receiving its first body. */
function addNewRelationDecorations(patch: UpdateRelationshipPatch, inserts: BodyInsertions): void {
  const { innerIndent } = inserts;
  if (patch.tags?.length) inserts.prepend(patch.tags.map((tag) => innerIndent + formatTag(tag) + '\n').join(''));
  for (const link of patch.links ?? []) {
    const label = link.label ? " '" + escapeString(link.label) + "'" : '';
    inserts.addProperty(innerIndent + 'link ' + formatLinkUrl(link.url) + label + '\n');
  }
  const entries = patch.style ? relationshipStyleEntries(patch.style) : [];
  if (entries.length > 0) inserts.addProperty(styleBlock(entries, innerIndent));
  if (patch.metadata) {
    const upserts = collectMetadataUpserts(patch.metadata);
    if (Object.keys(upserts).length > 0) inserts.addProperty(generateMetadataBlock(upserts, innerIndent));
  }
}

