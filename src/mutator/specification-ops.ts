import { AstUtils, GrammarUtils, type AstNode, type CstNode } from 'langium';
import type { ParsedColorLiteral, SpecificationDeclarationType } from '../parser/grammar.js';
import { getServices } from '../parser/services.js';
import type { ParsedDocument } from '../parser/types.js';
import type { BlockAddress } from '../query/types.js';
import { BodyInsertions } from './body-layout.js';
import type { TagListNode } from './comment-ownership.js';
import { bodyBraces, tagListUpdateEdits } from './tag-list.js';
import {
  elementStyleEntries, escapeString, formatLinkUrl, formatTag, generateStyleBlock,
  relationshipStyleEntries, type ElementStyle, type RelationshipStyle,
} from './codegen.js';
import { editLinkSpans, mergeAdjacentRemovals, planLinkReplacement, removalEditsForRanges, type CstNodeLike } from './cst-helpers.js';
import { getNodeIndent } from './indent.js';
import { ownedRemovalEdits } from './rename-ops.js';
import { patchStyleFields } from './style-ops.js';
import { lineEndingOf, type LineEnding, type TextEdit } from './text-edit.js';
import { formatTextValue, type TextInput } from './text-values.js';

/** The type of a kind: its specification keyword and its name space (D67). */
export type KindType = 'element' | 'relationship' | 'deploymentNode';

/** A hyperlink default of a kind. */
export interface KindLink {
  url: string;
  label?: string;
}

export interface AddTagOpts {
  file?: string;
  /** Select an existing specification block by file and zero-based index. */
  block?: BlockAddress;
  color?: string;
}

export interface UpdateTagPatch {
  color: string | null;
}

/** Defaults of a new kind (lc4m-15.30 US-6). */
export interface AddKindOpts {
  /** The loaded file whose first `specification` block takes the kind; FR-021 default when absent */
  file?: string;
  /** Select an existing specification block by file and zero-based index. */
  block?: BlockAddress;
  title?: TextInput;
  /** Element and deployment node kinds only (LikeC4's grammar has no relationship kind summary) */
  summary?: TextInput;
  description?: TextInput;
  technology?: TextInput;
  notation?: TextInput;
  /** Declared tags, without `#` */
  tags?: string[];
  links?: KindLink[];
  style?: ElementStyle | RelationshipStyle;
  /** Relationship kinds only; element and deployment kinds use `style.multiple`. */
  multiple?: boolean;
}

/**
 * A change of a kind's defaults (D33): a string replaces the kind's value,
 * `null` removes it; `tags` and `links` replace the written ones (`[]`
 * removes them).  Absent fields are kept.
 */
type ClearableStyle<S> = { [K in keyof S]: S[K] | null };

export interface UpdateKindPatch {
  title?: TextInput | null;
  summary?: TextInput | null;
  description?: TextInput | null;
  technology?: TextInput | null;
  notation?: TextInput | null;
  tags?: string[];
  links?: KindLink[];
  /** Patch individual fields, or pass null to remove every style block and
   * its own comments from an element or deployment node kind. */
  style?: ClearableStyle<ElementStyle> | ClearableStyle<RelationshipStyle> | null;
  /** Relationship kinds only. `null` removes every direct declaration. */
  multiple?: boolean | null;
}

/** The string defaults a kind can have, in the order they are written. */
const KIND_STRING_KEYS = ['title', 'summary', 'description', 'technology', 'notation'] as const;
type KindStringKey = (typeof KIND_STRING_KEYS)[number];
export const KIND_PATCH_KEYS = [...KIND_STRING_KEYS, 'tags', 'links', 'style', 'multiple'] as const;

/** Structural view of a named declaration in a specification. */
export interface KindNode {
  $type?: string;
  $cstNode?: CstNodeLike & CstNode;
  kind?: { name?: string; $cstNode?: CstNodeLike };
  tag?: { name?: string; $cstNode?: CstNodeLike };
  name?: { name?: string; $cstNode?: CstNodeLike };
  color?: ParsedColorLiteral;
  tags?: TagsNode;
  props?: KindProperty[];
}

interface KindProperty {
  $type?: string;
  key?: string;
  title?: unknown;
  value?: unknown;
  $cstNode?: CstNodeLike & CstNode;
  props?: KindProperty[];
}

/** A `prev`-linked `Tags` node of a body. */
interface TagsNode {
  $cstNode?: CstNodeLike;
  prev?: TagsNode;
}

/** The AST property of a `specification` block holding the declarations of each type. */
const SPECIFICATION_PROPERTY: Readonly<Record<SpecificationDeclarationType, string>> = {
  element: 'elements',
  relationship: 'relationships',
  deploymentNode: 'deploymentNodes',
  tag: 'tags',
  color: 'colors',
};

/** The string property node type of a kind's body. */
const STRING_PROPERTY: Readonly<Record<KindType, string>> = {
  element: 'SpecificationElementStringProperty',
  deploymentNode: 'SpecificationElementStringProperty',
  relationship: 'SpecificationRelationshipStringProperty',
};

/** Named declarations in the specification blocks of `ast`, in source order. */
export function specificationDeclarations(
  ast: { specifications?: unknown[] },
  type: SpecificationDeclarationType,
  name: string,
): KindNode[] {
  const found: KindNode[] = [];
  for (const raw of ast.specifications ?? []) {
    for (const node of ((raw as Record<string, unknown>)[SPECIFICATION_PROPERTY[type]] ?? []) as KindNode[]) {
      const declared = type === 'tag' ? node.tag?.name : type === 'color' ? node.name?.name : node.kind?.name;
      if (declared === name) found.push(node);
    }
  }
  return found;
}

/** The text of a new kind declaration on a line indented by `indent`: the keyword, the name and a body with the defaults. */
export function generateKind(type: KindType, name: string, opts: AddKindOpts, indent: string, lineEnding: LineEnding): string {
  return `${type} ${name}${generateKindBody(type, opts, indent, lineEnding)}`;
}

function generateKindBody(type: KindType, opts: UpdateKindPatch, indent: string, lineEnding: LineEnding): string {
  const inner = indent + '  ';
  const lines: string[] = [];
  if (opts.tags?.length) lines.push(`${inner}${opts.tags.map(formatTag).join(' ')}\n`);
  for (const key of KIND_STRING_KEYS) {
    const value = opts[key];
    if (value) lines.push(`${inner}${key} ${kindText(type, key, value, inner, lineEnding)}\n`);
  }
  for (const link of opts.links ?? []) lines.push(kindLinkLine(link, inner));

  const style = setStyleFields(opts.style);
  if (type === 'relationship') {
    for (const [key, value] of relationshipStyleEntries(style)) lines.push(`${inner}${key} ${value}\n`);
    if (typeof opts.multiple === 'boolean') lines.push(`${inner}multiple ${opts.multiple}\n`);
  } else if (elementStyleEntries(style).length > 0) {
    lines.push(generateStyleBlock(style, inner));
  }
  return lines.length === 0 ? '' : ` {\n${lines.join('')}${indent}}`;
}

function setStyleFields(style: UpdateKindPatch['style']): ElementStyle & RelationshipStyle {
  return Object.fromEntries(Object.entries(style ?? {}).filter(([, value]) => value != null && value !== ''));
}

function kindText(type: KindType, key: KindStringKey, value: TextInput, indent: string, lineEnding: LineEnding, literal?: string): string {
  return formatTextValue(value, {
    field: key, rule: STRING_PROPERTY[type], prefix: `${key} `, indent, lineEnding,
    ...(literal !== undefined && { existingLiteral: literal }),
  });
}

function kindLinkLine(link: KindLink, indent: string): string {
  return `${indent}link ${formatLinkUrl(link.url)}${link.label ? ` '${escapeString(link.label)}'` : ''}\n`;
}

/** The text of a new tag declaration. */
export function generateTag(name: string, color?: string): string {
  return color === undefined ? `tag ${name}` : `tag ${name} { color ${color} }`;
}

/** Update only the literal of a custom color declaration. */
export function updateColorEdit(node: KindNode, value: string): TextEdit | undefined {
  const cst = GrammarUtils.findNodeForProperty(node.$cstNode, 'color');
  return cst ? { offset: cst.offset, end: cst.end, newText: value } : undefined;
}

/** Set or clear only a tag's optional color clause. */
export function updateTagColorEdits(node: KindNode, doc: ParsedDocument, value: string | null): TextEdit[] {
  const cst = node.$cstNode;
  if (!cst) throw new Error('internal: tag declaration without a position');
  const old = GrammarUtils.findNodeForProperty(cst, 'color')
    ?? GrammarUtils.findNodeForProperty(cst, 'themeColor')
    ?? GrammarUtils.findNodeForProperty(cst, 'customColor');
  if (old) {
    if (value !== null) return [{ offset: old.offset, end: old.end, newText: value }];
    const keyword = GrammarUtils.findNodeForKeyword(cst, 'color');
    if (!keyword) throw new Error('internal: tag color lacks its keyword position');
    return removalEditsForRanges(doc.fullText, [keyword, old], { keepLineComments: true });
  }
  if (value === null) return [];
  const indent = getNodeIndent(node, doc.fullText);
  const layout = GrammarUtils.findNodeForKeyword(cst, '{')
    ? BodyInsertions.forBlock(cst, doc.fullText, indent)
    : BodyInsertions.forDeclaration(node, doc.fullText, indent);
  layout.append(`${layout.innerIndent}color ${value}\n`);
  return layout.apply([]);
}

/** The name, excluding both the declaration keyword and the color literal. */
export function colorNameRange(node: KindNode): { offset: number; end: number } {
  const name = GrammarUtils.findNodeForProperty(node.name?.$cstNode as CstNode | undefined, 'name');
  if (!name) throw new Error('Internal error: a color declaration without a name position');
  return { offset: name.offset, end: name.end };
}

interface CustomColorReference {
  offset: number;
  end: number;
  icon: boolean;
  node: AstNode & { $type: 'ColorProperty' | 'IconColorProperty' | 'SpecificationTag' };
}

/** A property includes its separator. A tag keeps its name and its braces. */
export function colorConstructRange(node: CustomColorReference['node']): { offset: number; end: number } {
  const cst = node.$cstNode!;
  if (node.$type !== 'SpecificationTag') return { offset: cst.offset, end: cst.end };
  const keyword = GrammarUtils.findNodeForKeyword(cst, 'color')!;
  const value = GrammarUtils.findNodeForProperty(cst, 'customColor')!;
  return { offset: keyword.offset, end: value.end };
}

/** Typed uses of a custom color, including those in ASTs of opaque constructs. */
export function customColorReferences(ast: AstNode, name: string): CustomColorReference[] {
  const reflection = getServices().shared.AstReflection;
  const references: CustomColorReference[] = [];
  for (const node of AstUtils.streamAst(ast)) {
    for (const info of AstUtils.streamReferences(node)) {
      if (info.reference.$refText !== name || reflection.getReferenceType(info) !== 'CustomColor') continue;
      const cst = GrammarUtils.findNodeForProperty(node.$cstNode, info.property) ?? node.$cstNode;
      if (cst) references.push({ offset: cst.offset, end: cst.end, icon: node.$type === 'IconColorProperty',
        node: node as CustomColorReference['node'] });
    }
  }
  return references.sort((a, b) => a.offset - b.offset);
}

/**
 * The edits that write `patch` into the kind declaration `node` of `doc`
 * (D33). A kind without a body is given one after its name.
 */
export function updateKindEdits(node: KindNode, type: KindType, doc: ParsedDocument, patch: UpdateKindPatch): TextEdit[] {
  const { fullText } = doc;
  const cst = node.$cstNode;
  if (!cst) throw new Error('internal: a kind declaration without a position');
  const indent = getNodeIndent(node, fullText);
  const lineEnding = lineEndingOf(fullText);

  if (!GrammarUtils.findNodeForKeyword(cst, '{')) {
    const body = generateKindBody(type, patch, indent, lineEnding);
    return body === '' ? [] : [{ offset: cst.end, end: cst.end, newText: body }];
  }

  const inserts = BodyInsertions.forBlock(cst, fullText, indent);
  const inner = inserts.innerIndent;
  const edits: TextEdit[] = [];
  const removed: Array<{ offset: number; end: number }> = [];
  const props = node.props ?? [];

  for (const key of KIND_STRING_KEYS) {
    const value = patch[key];
    if (value === undefined) continue;
    const existing = props.filter((prop) => prop.$type === STRING_PROPERTY[type] && prop.key === key);
    if (value === null) {
      for (const prop of existing) if (prop.$cstNode) removed.push(prop.$cstNode);
    } else if (existing.length > 0) {
      for (const prop of existing) {
        const valueCst = GrammarUtils.findNodeForProperty(prop.$cstNode, 'value');
        if (!valueCst) throw new Error(`internal: the ${key} of a kind has no value`);
        const newText = kindText(type, key, value, getNodeIndent(prop, fullText), lineEnding, valueCst.text);
        edits.push({ offset: valueCst.offset, end: valueCst.end, newText });
      }
    } else {
      inserts.append(`${inner}${key} ${kindText(type, key, value, inner, lineEnding)}\n`);
    }
  }
  const tagList = patch.tags !== undefined ? node.tags as TagListNode | undefined : undefined;
  if (patch.tags !== undefined && !tagList?.$cstNode && patch.tags.length > 0) {
    inserts.prepend(`${inner}${patch.tags.map(formatTag).join(' ')}\n`);
  }
  const links = patch.links === undefined ? undefined : planLinkReplacement(props, patch.links);
  for (const { text } of links?.written ?? []) inserts.append(inner + text + '\n');

  const styleEntries: Array<[string, string | null]> = [];
  for (const [key, value] of Object.entries(patch.style ?? {})) {
    if (value !== undefined && value !== '') styleEntries.push([key, value === null ? null : String(value)]);
  }
  if (type === 'relationship') {
    if (patch.multiple !== undefined) styleEntries.push(['multiple', patch.multiple === null ? null : String(patch.multiple)]);
    const fields = patchStyleFields(props, styleEntries);
    edits.push(...fields.edits);
    removed.push(...fields.removed);
    for (const line of fields.added) inserts.append(`${inner}${line}\n`);
  } else if (styleEntries.length > 0) {
    const block = props.find((prop) => prop.$type === 'ElementStyleProperty');
    if (block?.$cstNode) {
      const fields = patchStyleFields(block.props ?? [], styleEntries);
      const styleInserts = BodyInsertions.forBlock(block.$cstNode, fullText, getNodeIndent(block, fullText));
      for (const line of fields.added) styleInserts.append(`${styleInserts.innerIndent}${line}\n`);
      edits.push(...styleInserts.apply([...fields.edits, ...removalEditsForRanges(fullText, fields.removed, { keepLineComments: true })]));
    } else {
      const style = setStyleFields(patch.style);
      if (elementStyleEntries(style).length > 0) inserts.append(generateStyleBlock(style, inner));
    }
  }
  if (tagList?.$cstNode) {
    // The kind's list keeps its commas and comments (US-4) or goes with its own comments kept (US-2);
    // a one-tag group grows with a space, as the kind's 0.26.0 tag line did.
    edits.push(...tagListUpdateEdits(fullText, tagList, patch.tags!, bodyBraces(cst as CstNode),
      { newTagSeparator: ' ', fixed: [...removed, ...edits] }));
  }
  edits.push(...removalEditsForRanges(fullText, removed, { keepLineComments: true }));
  if (patch.style === null) {
    const blocks = props.flatMap(prop => prop.$type === 'ElementStyleProperty' && prop.$cstNode ? [prop.$cstNode] : []);
    if (blocks.length) edits.push(...ownedRemovalEdits(fullText, blocks, edits).edits);
  }
  // Link edits can fold all preceding edits on the same line into a single span.
  return inserts.apply(mergeAdjacentRemovals(fullText, links ? editLinkSpans(fullText, links.existing, edits, inserts.contentStart) : edits));
}
