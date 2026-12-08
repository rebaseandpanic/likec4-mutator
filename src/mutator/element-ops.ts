/**
 * Text-edit operations that target model elements.
 *
 * Each function accepts a pre-parsed document plus contextual arguments and
 * returns one or more TextEdits that, when applied to the source string, produce
 * the desired structural change.
 */
import type { ParsedDocument } from '../parser/types.js';
import { buildFqnIndex, readStrictFqnRef } from '../query/fqn.js';
import type { ExtendElementNode } from '../query/workspace-index.js';
import type { ExtendRelationNode } from '../query/relation-extends.js';
import type { ExtendAddress } from '../query/types.js';
import {
  markdownAsString, markdownOrString, readMarkdownOrString, readTitleText, removeIndent, toSingleLine,
  unescapeKeepingSlash, type MarkdownOrString,
} from '../query/likec4-text.js';
import { commentRanges } from '../parser/grammar.js';
import { lineEndingOf, sourceCopies, type SourceCopy, type TextEdit } from './text-edit.js';
import {
  ELEMENT_INLINE_TEXT_KEYS, checkNonemptyInlineSummary, elementPlacementField, inlineElementValue, readTextInput,
  type ElementInlineTextKey, type ElementTextPlacement, type TextInput, type UpdateElementTextPlacement,
} from './text-values.js';
import { getNodeIndent } from './indent.js';
import {
  generateElement,
  generateStyleBlock,
  elementStyleEntries,
  ELEMENT_STRING_KEYS,
  formatElementText,
  formatInlineElementText,
  escapeString,
  formatLinkUrl,
  formatTag,
  quoteOrdinaryText,
  usesMarkdown,
  type DeclarationForm,
  type ElementStringKey,
  type ElementStyle,
} from './codegen.js';
import { BodyInsertions } from './body-layout.js';
import { blockInsertEdit, firstModelBlock, type BlockPlacement } from './block-placement.js';
import { buildMergeStyleEdits } from './style-ops.js';
import {
  buildInsertBodySnippet,
  buildRemovalEdit,
  firstVisibleLeaf,
  planBodyLinkReplacement,
  buildReplaceTagsInPlaceEdit,
  collectLeaves,
  removalEditsForRanges,
  type BodyOwnerNode,
  type CstNodeLike,
} from './cst-helpers.js';
import {
  buildMaterializedMetadataEdits,
  buildReplaceMetadataEditOnNode,
  buildStripMetadataKeysEdits,
  type MetadataSourceMap,
} from './metadata-ops.js';
import type { MetadataInput, MetadataPatch } from './metadata-values.js';
import { checkExtendAddress } from './extend-ops.js';
import { checkReferenceForm, InvalidWriteError } from './write-checks.js';

/**
 * Minimal structural interface of a declaration whose properties
 * {@link updateDeclarationEdits} patches: an element, a deployment node or a
 * deployed instance.  Extends {@link BodyOwnerNode} with the optional CST
 * `content` array used by {@link collectLeaves}.
 */
export interface DeclarationNode extends BodyOwnerNode {
  $type?: string;
  $cstNode?: BodyOwnerNode['$cstNode'] & { content?: unknown[] };
}

/** Langium reference as far as the anchors read it. */
interface KindRef {
  $refText?: string;
  /** Langium reference CST node — present when the reference resolved or carried any token. */
  $refNode?: { offset: number; end: number };
}

/** An element AST node (`Element`). */
interface AstElementNode extends DeclarationNode {
  /** Strings written after the kind: title, summary, technology */
  props?: unknown[];
  kind?: KindRef;
}

/** A deployment node AST node (`DeploymentNode`). */
interface AstDeploymentNode extends DeclarationNode {
  kind?: KindRef;
  /** Inline title */
  title?: string;
  /** Inline summary */
  summary?: string;
}

/** A deployed instance AST node (`DeployedInstance`). */
interface AstDeployedInstance extends DeclarationNode {
  /** The `instanceOf` element reference */
  target?: { $cstNode?: { offset: number; end: number } };
  /** Inline title */
  title?: string;
  /** Inline summary */
  summary?: string;
}

/** An `extend <node> { ... }` block (`ExtendDeployment`). */
export interface ExtendDeploymentNode extends BodyOwnerNode {
  $type: 'ExtendDeployment';
  /** The extended node's path (`StrictFqnRef`) */
  deploymentNode?: unknown;
}

/**
 * Where the strings written on a declaration's line start, and how they are
 * read and written.  The strings are the quoted tokens after `offset` and
 * before the body's `{`, in the order title, summary, technology.
 */
export interface InlineAnchor {
  /** Offset after which the inline strings start (a new inline title is inserted here) */
  offset: number;
  /**
   * The inline strings as parsed, by position: title, summary, technology.
   * A position the declaration does not write (or its form does not have,
   * like technology on deployment nodes and instances) is not a string.
   */
  strings: readonly unknown[];
}

/** Options of {@link updateDeclarationEdits}. */
export interface DeclarationEditOptions {
  textPlacement?: UpdateElementTextPlacement;
  /**
   * Write `style.icon` into the body-level `icon` properties when the body
   * has any (they override the style block's icon), instead of into the
   * style block. Used by deployment nodes and instances.
   */
  styleIconInBodyIcon?: boolean;
  /** The model element whose title feeds the implicit view path. */
  modelName?: string;
  /** Source representatives for an inherited-only instance's first own map. */
  inheritedMetadata?: MetadataSourceMap;
}

/**
 * Properties shared by the logical and deployment declaration writers.
 */
export interface DeclarationPropertyPatch {
  title?: TextInput | null;
  summary?: TextInput | null;
  description?: TextInput | null;
  technology?: TextInput | null;
  tags?: string[];
  links?: Array<{ url: string; label?: string }>;
  style?: ElementStyle;
  bodyIcon?: string | null;
  metadata?: MetadataPatch;
}

export function declarationUnsetField(patch: DeclarationPropertyPatch): ElementStringKey | undefined {
  return ELEMENT_STRING_KEYS.find(key => patch[key] === null);
}

export function checkDeclarationTextInputs(patch: DeclarationPropertyPatch, placements?: UpdateElementTextPlacement): void {
  for (const key of ELEMENT_STRING_KEYS) {
    const value = patch[key];
    const placement = key === 'description' ? undefined : placements?.[key];
    const field = `textPlacement.${key}`;
    if (placement && (value === null || (placement === 'remove-inline' && value !== undefined))) {
      throw new InvalidWriteError(field, 'conflicting text value and placement');
    }
    if (value !== undefined && value !== null) {
      const supplied = readTextInput(value, placement === 'inline' ? field : key);
      if (placement === 'inline' && usesMarkdown(value)) throw new InvalidWriteError(field, 'inline placement requires ordinary text');
      if (placement === 'inline' && key === 'summary') checkNonemptyInlineSummary(supplied.value);
    }
  }
}

/** Logical element update. Omitted properties keep their authored values. */
export interface UpdateElementPatch extends DeclarationPropertyPatch {
  kind?: string;
  declarationForm?: DeclarationForm;
  textPlacement?: UpdateElementTextPlacement;
}

export interface AddElementOpts {
  /** Local identifier for the new element */
  name: string;
  /** Element kind reference, e.g. 'service' */
  kind: string;
  /** Declaration spelling. Defaults to `name = kind`. */
  declarationForm?: DeclarationForm;
  /** Explicit placement of title, summary and technology. */
  textPlacement?: ElementTextPlacement;
  /** Optional title, written inline when ordinary text */
  title?: TextInput;
  /** Optional short summary shown on diagrams */
  summary?: TextInput;
  /** Optional description */
  description?: TextInput;
  /** Optional technology label */
  technology?: TextInput;
  /** Optional tags — each tag name will be prefixed with `#` in the DSL */
  tags?: string[];
  /** Optional hyperlinks */
  links?: Array<{ url: string; label?: string }>;
  /** Optional visual style properties */
  style?: ElementStyle;
  bodyIcon?: string;
  /** Optional metadata with text, Boolean scalars and nonempty text arrays. */
  metadata?: MetadataInput;
  /**
   * Model-level elements only: the loaded file to write into (its first
   * `model` block, else a new one at its end).  Without it the default file
   * is used (see {@link LikeC4Mutator.addElement}).  Not written as text.
   */
  file?: string;
  /** Put the child inside this authored extension of its parent. */
  extend?: ExtendAddress;
}

/** The opt-in placement has the same shape in the SDK and mutation decoder. */
export function checkLogicalExtendPlacement(extend: unknown, parent: unknown, file: unknown): asserts extend is ExtendAddress {
  checkExtendAddress(extend);
  for (const key of Object.keys(extend)) {
    if (key !== 'file' && key !== 'occurrence') {
      throw new InvalidWriteError('extend.' + key, 'unknown extension selector field');
    }
  }
  if (typeof parent !== 'string' || parent === '') {
    throw new InvalidWriteError('parent', 'an extension placement requires its parent element');
  }
  checkReferenceForm(parent, 'parent');
  if (file !== undefined) throw new InvalidWriteError('file', 'file conflicts with the extension placement');
}

/**
 * Build a TextEdit that inserts a new element inside a parent element's body,
 * or at model level when `parentFqn` is null/empty.
 *
 * The new element goes on its own line at the end of the target block (a
 * block written on one line is spread over several, see {@link BodyInsertions}).
 * A parent without a body is given one, after its declaration as written
 * (D64).  At model level the target is `placement`: its `model` block, or a new
 * `model` block appended at the end of `doc` when it names none.
 *
 * @param doc       - Parsed document
 * @param parentFqn - FQN of the container element, or empty/null for model-level
 * @param opts      - Properties for the new element
 * @param placement - Model level only: where in `doc` the element goes
 *                    (default: the first `model` block of `doc`)
 * @returns TextEdit to insert the element text
 */
export function addElementEdit(
  doc: ParsedDocument,
  parentFqn: string | null,
  opts: AddElementOpts,
  placement?: Pick<BlockPlacement, 'block'>,
): TextEdit {
  const { ast, fullText } = doc;
  const { file: _file, ...element } = opts;
  const lineEnding = lineEndingOf(fullText);

  if (!parentFqn) {
    return blockInsertEdit('model', doc, placement ?? firstModelBlock(doc), (indent) =>
      generateElement({ indent, ...element }, lineEnding),
    );
  }
  const entry = buildFqnIndex(ast).get(parentFqn);
  if (!entry) {
    throw new Error(`Parent element '${parentFqn}' not found`);
  }
  const parentNode = entry.node;
  const inserts = BodyInsertions.forDeclaration(parentNode, fullText, getNodeIndent(parentNode, fullText));
  return addElementInBodyEdit(doc, inserts, opts);
}

export function addElementInBodyEdit(doc: ParsedDocument, inserts: BodyInsertions, opts: AddElementOpts): TextEdit {
  const { file: _file, extend: _extend, ...element } = opts;
  inserts.append(generateElement({ indent: inserts.innerIndent, ...element }, lineEndingOf(doc.fullText)) + '\n');
  const [edit] = inserts.apply([]);
  if (!edit) throw new Error('internal: no edit for the new element');
  return edit;
}

/**
 * Build TextEdits that update one or more string properties on an existing
 * element.  If a property already exists its value is replaced in-place;
 * otherwise it is appended inside the body block.
 *
 * @param doc   - Parsed document
 * @param fqn   - FQN of the element to update
 * @param props - Properties to set (undefined values are skipped)
 * @returns List of TextEdits (may be empty if nothing changed)
 */
export function updateElementEdit(
  doc: ParsedDocument,
  fqn: string,
  props: UpdateElementPatch,
  textPlacement?: UpdateElementTextPlacement,
): TextEdit[] {
  const entry = buildFqnIndex(doc.ast).get(fqn);
  if (!entry) throw new Error(`Element '${fqn}' not found`);
  return updateDeclarationEdits(entry.node, doc, props, elementInlineAnchor(entry.node), { modelName: entry.name, textPlacement });
}

/** Replace only the kind token, preserving either header spelling. */
export function elementKindEdit(node: AstElementNode | AstDeploymentNode, kind: string): TextEdit | undefined {
  const token = node.kind?.$refNode;
  if (!token) throw new InvalidWriteError('kind', 'the current kind has no identifiable token');
  if (kind === node.kind?.$refText) return undefined;
  return { offset: token.offset, end: token.end, newText: kind };
}

export function checkDeclarationUpdateForm(form: unknown): void {
  if (form !== undefined && form !== 'name-first' && form !== 'kind-first') {
    throw new InvalidWriteError('declarationForm', "expected 'name-first' or 'kind-first'");
  }
}

/** Compose spelling and kind edits against the same original header. */
export function declarationHeaderEdit(
  node: AstElementNode | AstDeploymentNode,
  source: string,
  form: DeclarationForm | undefined,
  kindEdit?: TextEdit,
): TextEdit | undefined {
  if (form === undefined) return kindEdit;
  const cst = node.$cstNode as CstNodeLike | undefined;
  const kind = node.kind?.$refNode;
  const first = cst && firstVisibleLeaf(cst, cst.offset);
  if (!cst || !kind || !first) {
    throw new InvalidWriteError('declarationForm', 'the current declaration header has no identifiable tokens');
  }
  const kindFirst = first.offset === kind.offset;
  const name = kindFirst ? firstVisibleLeaf(cst, kind.end) : first;
  const equals = kindFirst ? undefined : firstVisibleLeaf(cst, first.end);
  const hasEquals = equals?.text === '=' || equals?.text === '==';
  if (!name || (!kindFirst && (!hasEquals || equals.end > kind.offset))) {
    throw new InvalidWriteError('declarationForm', 'the current declaration header cannot be located');
  }
  if (form === (kindFirst ? 'kind-first' : 'name-first')) return kindEdit;

  const copies: SourceCopy[] = [];
  let newText = '';
  const appendSource = (offset: number, end: number): void => {
    if (offset === end) return;
    copies.push({ offset, end, at: newText.length });
    newText += source.slice(offset, end);
  };
  const appendKind = (): void => {
    if (kindEdit) newText += kindEdit.newText;
    else appendSource(kind.offset, kind.end);
  };
  if (kindFirst) {
    appendSource(name.offset, name.end);
    appendSource(kind.end, name.offset);
    newText += '= ';
    appendKind();
  } else {
    appendKind();
    const trivia = source.slice(name.end, equals!.offset) + source.slice(equals!.end, kind.offset);
    if (/^[ \t]*$/.test(trivia)) {
      newText += ' ';
    } else {
      appendSource(name.end, equals!.offset);
      appendSource(equals!.end, kind.offset);
    }
    appendSource(name.offset, name.end);
  }
  return { offset: first.offset, end: kindFirst ? name.end : kind.end, newText, copies, preserveLineEndings: true };
}

/** Inline text starts after the final token of either declaration spelling. */
export function elementInlineAnchor(node: AstElementNode): InlineAnchor | undefined {
  const offset = declarationInlineOffset(node.$cstNode as CstNodeLike | undefined, node.kind?.$refNode);
  return offset === undefined ? undefined : { offset, strings: node.props ?? [] };
}

/**
 * The inline anchor of a deployment node: the name token in the
 * `kind name` form, the kind reference in the `name = kind` form.
 */
export function deploymentNodeInlineAnchor(node: AstDeploymentNode): InlineAnchor | undefined {
  const offset = declarationInlineOffset(node.$cstNode as CstNodeLike | undefined, node.kind?.$refNode);
  return offset === undefined ? undefined : { offset, strings: [node.title, node.summary] };
}

function declarationInlineOffset(
  cst: CstNodeLike | undefined, kindCst: Pick<CstNodeLike, 'offset' | 'end'> | undefined,
): number | undefined {
  if (!cst || !kindCst) return undefined;
  const kindFirst = firstVisibleLeaf(cst, cst.offset)?.offset === kindCst.offset;
  return kindFirst ? firstVisibleLeaf(cst, kindCst.end)?.end : kindCst.end;
}

/**
 * The inline anchor of a deployed instance: the end of its `instanceOf`
 * target.  Titles are written with the plain string escape.  Undefined when
 * the target carries no token.
 */
export function deployedInstanceInlineAnchor(node: AstDeployedInstance): InlineAnchor | undefined {
  const targetCst = node.target?.$cstNode;
  if (!node.$cstNode || !targetCst) return undefined;
  return { offset: targetCst.end, strings: [node.title, node.summary] };
}

/**
 * Build TextEdits that patch the properties of a declaration (element,
 * deployment node or instance).  Strings replace every declaration LikeC4
 * reads (inline and body); tags and links replace; style merges per field;
 * metadata merges with `null` deleting a key.
 *
 * @param node    - The declaration's AST node
 * @param doc     - Parsed document holding it
 * @param patch   - Fields to write (undefined fields are kept)
 * @param anchor  - Where its inline strings are; undefined when it has none
 *                  to read (strings then go into the body only)
 * @param options - See {@link DeclarationEditOptions}
 * @returns List of TextEdits (may be empty if nothing changed)
 */
export function updateDeclarationEdits(
  node: DeclarationNode,
  doc: ParsedDocument,
  patch: DeclarationPropertyPatch,
  anchor: InlineAnchor | undefined,
  options: DeclarationEditOptions = {},
): TextEdit[] {
  const { fullText } = doc;
  const indent = getNodeIndent(node, fullText);
  const cst = node.$cstNode;
  const terminal = node.$type === 'DeployedInstance' && cst && !node.body
    ? collectLeaves(cst).find(leaf => leaf.end === cst.end && leaf.text === ';')?.offset
    : undefined;
  const inserts = BodyInsertions.forDeclaration(node, fullText, indent, terminal);
  const edits = buildDeclarationTextEdits(node, fullText, patch, anchor, inserts, options);
  const addMetadata = () => {
    if (!patch.metadata || Object.keys(patch.metadata).length === 0) return;
    const metadata = options.inheritedMetadata === undefined
      ? buildReplaceMetadataEditOnNode(node, fullText, indent, patch.metadata, inserts)
      : buildMaterializedMetadataEdits(node, fullText, indent, options.inheritedMetadata, patch.metadata, inserts);
    edits.push(...metadata);
  };
  if (options.modelName !== undefined && patch.bodyIcon !== undefined) {
    if (patch.bodyIcon === null) {
      const icons = (node.body?.props ?? []).flatMap((prop) =>
        prop.$type === 'IconProperty' && prop.$cstNode ? [prop.$cstNode] : [],
      );
      edits.push(...removalEditsForRanges(fullText, icons, { keepLineComments: true }));
    } else {
      const existing = buildBodyIconEdits(node, fullText, patch.bodyIcon);
      if (existing.length > 0) edits.push(...existing);
      else inserts.addProperty(`${inserts.innerIndent}icon ${patch.bodyIcon}\n`);
    }
  }

  if (!node.body?.$cstNode) {
    addNewBodyDecorations(patch, inserts);
    addMetadata();
    return inserts.apply(edits);
  }

  // Handle tags — REPLACE semantics (v0.4.0 BREAKING change): every existing
  // tag in the body is removed, and the supplied set is inserted right after
  // the opening `{`.  An empty array clears all tags.
  if (patch.tags !== undefined) {
    const tagEdit = buildReplaceTagsEdit(node, fullText, patch.tags, inserts);
    if (tagEdit) edits.push(tagEdit);
  }

  const links = patch.links === undefined ? undefined
    : planBodyLinkReplacement(node, fullText, indent, patch.links, inserts);

  // Handle style — MERGE per-field (v0.4.0 BREAKING change): each provided
  // field overwrites the corresponding existing value; absent fields are
  // preserved.  An empty patch object is a no-op.
  if (patch.style !== undefined && Object.keys(patch.style).length > 0) {
    let style = patch.style;
    if (options.styleIconInBodyIcon && typeof style.icon === 'string' && style.icon !== '') {
      const iconEdits = buildBodyIconEdits(node, fullText, style.icon);
      if (iconEdits.length > 0) {
        edits.push(...iconEdits);
        const { icon: _icon, ...rest } = style;
        style = rest;
      }
    }
    if (Object.keys(style).length > 0) edits.push(...buildReplaceStyleEdits(node, fullText, style, inserts));
  }

  addMetadata();

  return inserts.apply(links?.(edits) ?? edits);
}

/** Collect decorations for a declaration receiving its first body. */
function addNewBodyDecorations(patch: DeclarationPropertyPatch, inserts: BodyInsertions): void {
  const { innerIndent } = inserts;
  if (patch.tags?.length) {
    inserts.prepend(patch.tags.map((tag) => `${innerIndent}${formatTag(tag)}\n`).join(''));
  }
  for (const link of patch.links ?? []) {
    const label = link.label ? ` '${escapeString(link.label)}'` : '';
    inserts.addProperty(`${innerIndent}link ${formatLinkUrl(link.url)}${label}\n`);
  }
  if (patch.style && Object.keys(patch.style).length > 0) {
    inserts.addProperty(generateStyleBlock(patch.style, innerIndent));
  }
}

/**
 * Build a TextEdit that removes an element.  When the element occupies its
 * lines alone those lines are deleted; otherwise only the element text is cut
 * out.  Neighbouring lines are never joined (see {@link buildRemovalEdit}).
 *
 * @param doc - Parsed document
 * @param fqn - FQN of the element to remove
 * @returns TextEdit that deletes the element
 */
export function removeElementEdit(doc: ParsedDocument, fqn: string): TextEdit {
  const { ast, fullText } = doc;
  const index = buildFqnIndex(ast);
  const entry = index.get(fqn);
  if (!entry) throw new Error(`Element '${fqn}' not found`);

  const cst = entry.node.$cstNode;
  if (!cst) throw new Error(`Element '${fqn}' has no CST node`);

  const { offset, end, newText } = buildRemovalEdit(fullText, cst.offset, cst.end);
  return { offset, end, newText };
}

/** An `extend X { ... }` block of a document, with the FQN it extends. */
export interface ExtendBlock {
  /** FQN written after `extend` */
  target: string;
  /** Source range of the whole block */
  range: { offset: number; end: number };
}

/**
 * List the `extend X { ... }` blocks of a document whose target is `fqn` or
 * one of its descendants, in source order.
 *
 * @param doc - Parsed document
 * @param fqn - FQN of the element whose subtree is matched
 */
export function findExtendBlocks(doc: ParsedDocument, fqn: string): ExtendBlock[] {
  const blocks: ExtendBlock[] = [];
  for (const model of doc.ast.models ?? []) {
    for (const item of model.elements ?? []) {
      if (item.$type !== 'ExtendElement' || !item.$cstNode) continue;
      const target = readStrictFqnRef(item.element);
      if (target === undefined || (target !== fqn && !target.startsWith(fqn + '.'))) continue;
      blocks.push({ target, range: { offset: item.$cstNode.offset, end: item.$cstNode.end } });
    }
  }
  return blocks;
}

/** What {@link clearExtendContributionsEdits} removes from an `extend` block. */
export interface ExtendClearing {
  /** Remove the block's tags */
  tags: boolean;
  /** Remove every `link` of the block */
  links: boolean;
  /**
   * Remove these metadata keys from every `metadata` block (see
   * `buildStripMetadataKeysEdits` for when an emptied block goes)
   */
  metadataKeys: string[];
}

/**
 * Build the TextEdits that remove tags, links and/or metadata keys from an
 * `extend X { ... }` block (or an `extend a -> b { ... }` or
 * `extend <node> { ... }` block), so that
 * the block no longer contributes them to X.  Nested elements and relations, other properties and comments outside
 * the removed constructs are left as they are; a block that ends up empty
 * stays in place.
 *
 * @param doc        - Parsed document holding the block
 * @param node       - The `ExtendElement` / `ExtendRelation` AST node
 * @param clear      - What to remove
 * Every construct is removed with {@link buildRemovalEdit} (whole lines when
 * it stands alone on its lines), so the edits never overlap and everything
 * else in the block keeps its exact text.
 *
 * @returns Edits for the block (empty when it has nothing to remove)
 */
export function clearExtendContributionsEdits(
  doc: ParsedDocument,
  node: ExtendElementNode | ExtendRelationNode | ExtendDeploymentNode,
  clear: ExtendClearing,
): TextEdit[] {
  const { fullText } = doc;
  const edits: TextEdit[] = [];
  if (!node.body?.$cstNode) return edits;
  // Clearing never inserts; the collector only satisfies the helpers.
  const indent = getNodeIndent(node, fullText);
  const inserts = BodyInsertions.forBody(node, fullText, indent);
  if (clear.tags) {
    const tagEdit = buildReplaceTagsEdit(node, fullText, [], inserts);
    if (tagEdit) edits.push(tagEdit);
  }
  if (clear.metadataKeys.length > 0) {
    edits.push(...buildStripMetadataKeysEdits(node, fullText, new Set(clear.metadataKeys)));
  }
  const links = clear.links ? planBodyLinkReplacement(node, fullText, indent, [], inserts) : undefined;
  return inserts.apply(links?.(edits) ?? edits);
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

const INLINE_TEXT_KEYS = ELEMENT_INLINE_TEXT_KEYS;

/** Positionally written strings before the body, in semantic order. */
function inlineTextTokens(node: DeclarationNode, anchor: InlineAnchor | undefined): CstNodeLike[] {
  const tokens: CstNodeLike[] = [];
  if (!node.$cstNode || !anchor) return tokens;
  for (const leaf of collectLeaves(node.$cstNode)) {
    if (leaf.offset < anchor.offset) continue;
    if (leaf.text === '{') break;
    if (leaf.text.startsWith("'") || leaf.text.startsWith('"')) tokens.push(leaf);
  }
  return tokens;
}

/** Remove syntax in each assignment and keep its internal comment trivia as source copies. */
function unsetBodyTextEdits(source: string, assignments: readonly CstNodeLike[]): TextEdit[] {
  const plain: CstNodeLike[] = [];
  const edits: TextEdit[] = [];
  for (const assignment of assignments) {
    const { offset, end } = assignment;
    const comments = commentRanges(source.slice(offset, end));
    if (comments.length === 0) {
      plain.push(assignment);
      continue;
    }
    const removed = collectLeaves(assignment).filter(leaf => leaf.text.trim() !== '' &&
      !comments.some(comment => offset + comment.offset <= leaf.offset && leaf.end <= offset + comment.end));
    const copies = sourceCopies(source, offset, end, removed.map(leaf => ({ ...leaf, newText: '' })));
    edits.push({
      offset, end, copies, preserveStandaloneLineComments: true,
      newText: copies.map(copy => source.slice(copy.offset, copy.end)).join(''),
    });
  }
  return [...removalEditsForRanges(source, plain, { keepLineComments: true }), ...edits];
}

type BodyTextProperty = NonNullable<NonNullable<DeclarationNode['body']>['props']>[number];

function propertyLiteral(property: BodyTextProperty | undefined): CstNodeLike | undefined {
  return (property?.value as { $cstNode?: CstNodeLike } | undefined)?.$cstNode;
}

function effectiveBodyText(key: ElementStringKey, prop: BodyTextProperty | undefined): string | undefined {
  if (!prop) return undefined;
  if (key === 'title') {
    const title = readTitleText(prop.value as MarkdownOrString | undefined);
    return title === undefined ? undefined : removeIndent(title);
  }
  const decoded = readMarkdownOrString(prop);
  return key === 'summary' || key === 'description' ? markdownOrString(decoded) : markdownAsString(decoded);
}

function moveInlineTextToBody(
  key: ElementInlineTextKey,
  token: CstNodeLike,
  decoded: string,
  source: string,
  inserts: BodyInsertions,
  body: BodyTextProperty | undefined,
  keepMatchingBody: boolean,
): void {
  const raw = source.slice(token.offset, token.end);
  const expected = key === 'technology' ? toSingleLine(decoded)
    : key === 'title' ? removeIndent(unescapeKeepingSlash(raw)) : removeIndent(decoded);
  const plainSummary = key !== 'summary' || (body !== undefined && typeof readMarkdownOrString(body)?.text === 'string');
  if (keepMatchingBody && plainSummary && effectiveBodyText(key, body) === expected) return;
  const prefix = inserts.innerIndent + key + ' ';
  if (key === 'technology' && expected !== removeIndent(decoded)) {
    inserts.addProperty(prefix + quoteOrdinaryText(expected) + '\n');
  } else {
    inserts.addProperty(prefix + raw + '\n', [{ offset: token.offset, end: token.end, at: prefix.length }]);
  }
}

function checkPlacedPrefix(
  tokens: readonly CstNodeLike[], cut: number, patch: DeclarationPropertyPatch,
  placements: UpdateElementTextPlacement,
  properties: (key: ElementStringKey) => readonly BodyTextProperty[],
): void {
  let gap = false;
  for (const [index, key] of INLINE_TEXT_KEYS.entries()) {
    const placement = placements[key];
    const existing = tokens[index] !== undefined && (cut < 0 || index < cut);
    const value = patch[key];
    const defaultTitle = key === 'title' && tokens[index] === undefined && properties(key).length === 0 &&
      value !== null && value !== undefined && !usesMarkdown(value);
    const filled = placement === 'inline' || (placement === undefined && (existing || defaultTitle));
    if (gap && placement === 'inline') throw new InvalidWriteError(`textPlacement.${key}`, 'earlier inline positions must be filled');
    if (!filled) gap = true;
  }
}

/** The first vacated inline slot sets the cutoff for every following positional value. */
function buildDeclarationTextEdits(
  node: DeclarationNode,
  source: string,
  patch: DeclarationPropertyPatch,
  anchor: InlineAnchor | undefined,
  inserts: BodyInsertions,
  { modelName, textPlacement = {} }: DeclarationEditOptions,
): TextEdit[] {
  const inlineTokens = inlineTextTokens(node, anchor);
  const cut = INLINE_TEXT_KEYS.findIndex((key, index) => {
    const value = patch[key];
    const place = textPlacement[key];
    return inlineTokens[index] !== undefined &&
      (value === null || place === 'body' || place === 'remove-inline' || (value !== undefined && usesMarkdown(value)));
  });
  const unsetField = declarationUnsetField(patch);
  const locationField = elementPlacementField(textPlacement);
  const properties = (key: ElementStringKey) =>
    (node.body?.props ?? []).filter(prop => prop.$type === 'ElementStringProperty' && prop.key === key);
  if (locationField) checkPlacedPrefix(inlineTokens, cut, patch, textPlacement, properties);
  if (cut >= 0 && inlineTokens.length > INLINE_TEXT_KEYS.length) {
    const key = INLINE_TEXT_KEYS[cut]!;
    const field = textPlacement[key] ? `textPlacement.${key}` : key;
    throw new InvalidWriteError(field, 'removing this position would shift the fourth authored literal');
  }
  const edits = cut < 0 ? [] : removalEditsForRanges(source, inlineTokens.slice(cut), { keepLineComments: true });
  if (!node.body && node.$cstNode) {
    // A new body is inserted at the declaration's end, including when the last inline token occupied its own line.
    const end = node.$cstNode.end;
    for (const edit of edits) edit.end = Math.min(edit.end, end);
  }
  if (unsetField) {
    const assignments = (node.body?.props ?? []).flatMap(prop =>
      prop.$type === 'ElementStringProperty' && prop.$cstNode && patch[prop.key as ElementStringKey] === null ? [prop.$cstNode] : [],
    );
    edits.push(...unsetBodyTextEdits(source, assignments));
  }
  const lineEnding = lineEndingOf(source);
  for (const key of ELEMENT_STRING_KEYS) {
    const index = INLINE_TEXT_KEYS.findIndex((field) => field === key);
    const previous = inlineTokens[index];
    const inlineValue = anchor?.strings[index];
    const moved = cut >= 0 && index >= cut && previous !== undefined;
    const requested = patch[key];
    if (requested === null) continue;
    const assignments = properties(key);
    const last = assignments.at(-1);
    const placement = key === 'description' ? undefined : textPlacement[key];
    if (placement === 'remove-inline') continue;
    if (key !== 'description' && placement !== undefined) {
      const winner = previous && typeof inlineValue === 'string' && (key !== 'summary' || inlineValue !== '');
      const field = `textPlacement.${key}`;
      if (placement === 'inline') {
        if (!anchor) throw new InvalidWriteError(field, 'the inline position cannot be located');
        const from = requested === undefined ? winner ? previous : propertyLiteral(last) : undefined;
        if (requested === undefined && !from) throw new InvalidWriteError(field, 'placement requires an authored or supplied value');
        const literal = from ? source.slice(from.offset, from.end)
          : formatInlineElementText(key, requested!, { indent: inserts.innerIndent, lineEnding, modelName: modelName! });
        if (from) {
          const inline = inlineElementValue(key, literal);
          if (key === 'technology' && from !== previous && toSingleLine(inline) !== effectiveBodyText(key, last)) {
            throw new InvalidWriteError(field, 'inline placement would change the value');
          }
        }
        if (previous && source.slice(previous.offset, previous.end) === literal) continue;
        const at = previous?.offset ?? inlineTokens[Math.min(index, inlineTokens.length) - 1]?.end ?? anchor.offset;
        const prefix = previous ? '' : ' ';
        edits.push({
          offset: at, end: previous?.end ?? at, newText: prefix + literal,
          ...(from && { copies: [{ offset: from.offset, end: from.end, at: prefix.length }] }),
        });
      } else if (requested !== undefined) {
        const literal = formatElementText(key, requested, { indent: inserts.innerIndent, lineEnding, modelName });
        const token = propertyLiteral(last);
        if (!token || source.slice(token.offset, token.end) !== literal) {
          inserts.addProperty(inserts.innerIndent + key + ' ' + literal + '\n');
        }
      } else if (winner) {
        moveInlineTextToBody(key, previous, inlineValue, source, inserts, last, true);
      } else if (effectiveBodyText(key, last) === undefined) {
        throw new InvalidWriteError(field, 'placement requires an authored or supplied value');
      }
      continue;
    }
    if (requested === undefined) {
      if (moved && typeof inlineValue === 'string' && (key !== 'summary' || inlineValue !== '')) {
        moveInlineTextToBody(INLINE_TEXT_KEYS[index]!, previous, inlineValue, source, inserts, last, Boolean(unsetField || locationField));
      }
      continue;
    }
    const body = assignments.flatMap(prop => {
      const literal = propertyLiteral(prop);
      return literal ? [literal] : [];
    });
    const format = (indent: string, existingLiteral?: string) =>
      formatElementText(key, requested, { indent, lineEnding, modelName, existingLiteral });
    const keepInline = !moved && previous !== undefined && (key !== 'summary' || inlineValue !== '');
    if (keepInline) {
      const literal = format(inserts.innerIndent);
      edits.push({ offset: previous.offset, end: previous.end, newText: literal });
      if (body.length === 0 && key === 'summary' && literal === "''") {
        inserts.addProperty(inserts.innerIndent + "summary ''\n");
      }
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
      if (anchor && key === 'title' && !usesMarkdown(requested)) {
        edits.push({ offset: anchor.offset, end: anchor.offset, newText: ' ' + literal });
      } else {
        inserts.addProperty(inserts.innerIndent + key + ' ' + literal + '\n');
      }
    }
  }
  return edits;
}

/**
 * Build the edits that set the value of every body-level `icon` property of
 * a declaration (LikeC4 reads it over the style block's icon).  Empty when
 * the body has none.
 */
function buildBodyIconEdits(node: DeclarationNode, fullText: string, icon: string): TextEdit[] {
  const body = node.body;
  const icons = (body?.props ?? []).filter((p) => p.$type === 'IconProperty' && p.$cstNode);
  if (!body?.$cstNode || icons.length === 0) return [];
  // The icon properties are merged like the fields of a style block: each
  // one's value is rewritten, nothing is added (the field is present).
  return buildMergeStyleEdits(fullText, { $cstNode: body.$cstNode, props: icons }, [['icon', icon]], '');
}


/**
 * Build the edits that merge per-field updates into the element's
 * `style { ... }` block (the first one, which LikeC4 reads), or insert a
 * fresh block if none exists.
 *
 * Merge semantics: each style key in `patch` overwrites the corresponding
 * existing value in place; keys absent from `patch` are preserved, and so
 * are comments, separators and indentation in the block (see
 * {@link buildMergeStyleEdits}).
 */
function buildReplaceStyleEdits(
  node: DeclarationNode,
  fullText: string,
  patch: ElementStyle,
  inserts: BodyInsertions,
): TextEdit[] {
  const indent = getNodeIndent(node, fullText);
  const existingStyle = node.body?.props?.find((p) => p.$type === 'ElementStyleProperty');
  if (!existingStyle?.$cstNode) {
    const edit = buildInsertBodySnippet(node, indent, (ii) => generateStyleBlock(patch, ii), inserts);
    return edit ? [edit] : [];
  }
  return buildMergeStyleEdits(fullText, existingStyle, elementStyleEntries(patch), indent + '    ');
}

/**
 * Build a TextEdit implementing REPLACE semantics for the body's tag block:
 *
 * - `tags === []` and an existing tag block is present → delete the block.
 * - `tags === []` and no existing block → no-op.
 * - `tags.length > 0` and no existing block → `#tag` lines handed to
 *   `inserts` to open the body (tags must precede property declarations per
 *   the grammar).
 * - `tags.length > 0` and an existing block → replace the existing block in
 *   place (see {@link buildReplaceTagsInPlaceEdit}).
 *
 * If the element has no body at all, one is created with the tags inside.
 */
export function buildReplaceTagsEdit(
  node: DeclarationNode,
  fullText: string,
  tags: string[],
  inserts: BodyInsertions,
): TextEdit | null {
  const indent = getNodeIndent(node, fullText);
  const innerIndent = indent + '  ';

  // Read AST.  body.tags is a single Tags node (when present) covering all
  // tag references.  body is exposed via the structural shape used by other
  // helpers — we widen via a narrow cast for the tags field which is not part
  // of AstElementNode.
  const body = node.body as
    | (NonNullable<DeclarationNode['body']> & {
        tags?: { $cstNode?: { offset: number; end: number } };
      })
    | undefined;
  const existingTagsCst = body?.tags?.$cstNode;

  // Case 1: no existing tag block.
  if (!existingTagsCst) {
    if (tags.length === 0) return null;
    const tagLines = tags.map((t) => `${innerIndent}${formatTag(t)}\n`).join('');
    // No body — wrap the tag lines into a fresh body block.
    if (!node.body?.$cstNode) {
      const cst = node.$cstNode;
      if (!cst) return null;
      return { offset: cst.end, end: cst.end, newText: ' {\n' + tagLines + `${indent}}` };
    }
    // Body exists — the tags open it, before any property declaration
    // (grammar requirement).
    inserts.prepend(tagLines);
    return null;
  }

  // Case 2: existing tag block.  Clearing deletes it without joining the
  // neighbouring lines; replacing swaps it for the new tags.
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
