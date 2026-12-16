/**
 * Text-edit operations and checks that target views.
 */
import type { BlockAddress } from '../query/types.js';
import type { ParsedDocument } from '../parser/types.js';
import type { ViewAstNode, ViewDeclaration, ViewIndex, ViewRuleEntry, ViewsBlockEntry, ViewsBlockNode } from '../query/view-index.js';
import type { TextEdit } from './text-edit.js';
import type { GenerateViewOpts, ViewDeclarationOpts } from './codegen.js';
import { elementStyleEntries, escapeGroupTitle, escapeString, formatLinkUrl, formatTag, generateViewInFile, type ElementStyle } from './codegen.js';
import { GrammarUtils, type CstNode as LangiumCstNode } from 'langium';
import type { AutoLayoutRulePatch, ViewRuleUpdatePatch } from './rule-specs.js';
import { buildMergeStyleEdits } from './style-ops.js';
import { blockInsertEdit, type BlockPlacement } from './block-placement.js';
import { BodyInsertions } from './body-layout.js';
import { buildRemovalEdit, planBodyLinkReplacement, removalEditsForRanges, type BodyOwnerNode, type CstNodeLike } from './cst-helpers.js';
import type { TagListNode } from './comment-ownership.js';
import { bodyBraces, tagListUpdateEdits } from './tag-list.js';
import { getNodeIndent } from './indent.js';
import { carriedLines, declarationText, indented, renderMovedDeclaration } from './rename-ops.js';
import { readViewOrder } from '../query/view-query.js';
import { InvalidWriteError } from './write-checks.js';
import { lineEndingOf, type LineEnding } from './text-edit.js';
import { formatNotation, formatViewText, type TextInput } from './text-values.js';

export type { GenerateViewOpts };

/**
 * Build the TextEdit that writes a new view at `placement` (see
 * `chooseBlockPlacement`): on its own lines at the end of the chosen `views`
 * block, or in a new `views { ... }` block at the end of the file.
 *
 * @param doc       - Parsed document of `placement.file`
 * @param placement - Where the view goes
 * @param opts      - Options for the new view
 * @param header    - For a new `views` block: its folder (see `blockInsertEdit`)
 * @returns TextEdit to insert the view
 */
export function addViewEdit(
  doc: ParsedDocument,
  placement: BlockPlacement<ViewsBlockNode>,
  opts: Omit<ViewDeclarationOpts, 'indent'>,
  header?: { folder?: string },
): TextEdit {
  const lineEnding = lineEndingOf(doc.fullText);
  const folder = placement.block?.folder ?? header?.folder;
  return blockInsertEdit('views', doc, placement, (indent) => generateViewInFile({ indent, ...opts }, lineEnding, folder), header);
}

/** The view id written after `extends` in `view`; undefined when none. */
function extendsText(view: ViewDeclaration): string | undefined {
  return (view.node.extends as { view?: { $refText?: string } } | undefined)?.view?.$refText;
}

/**
 * The parent a new element view `id` may extend (D34, INV-9): `parentId`
 * must be declared once, as a named element view with a body (LikeC4 does
 * not turn a bodyless declaration into a view, and drops a child whose
 * parent is not an element view), and the parent's own `extends` chain must
 * neither lead back to `id` nor run into a cycle of other views — LikeC4
 * drops every view of an `extends` cycle and every view that extends into
 * one, and `validate()` does not report it.
 *
 * @param id    - The new view's id; undefined for an unnamed view, which no
 *                `extends` chain can name
 * @param field - The option that holds `parentId`
 * @throws {InvalidWriteError} on `field`
 */
export function extendsParent(views: ViewIndex, id: string | undefined, parentId: string, field = 'extends'): ViewDeclaration {
  const parent = extendsParentDeclaration(views, parentId, field);
  const seen = new Set<ViewDeclaration>();
  for (let current: ViewDeclaration | undefined = parent; current; ) {
    if (seen.has(current)) {
      // The chain runs into a cycle of other views: LikeC4 drops it, and with it every view that extends into it.
      throw new InvalidWriteError(
        field,
        `view '${parentId}' leads into the extends cycle through '${current.id}', and LikeC4 drops every view of a cycle and every view that extends it`,
      );
    }
    seen.add(current);
    const next = extendsText(current);
    if (next === undefined) break;
    if (next === id) {
      throw new InvalidWriteError(
        field,
        `view '${parentId}' extends '${id}'${current === parent ? '' : ` through '${current.id}'`}, so the new view would close an extends cycle, and LikeC4 drops every view of a cycle`,
      );
    }
    current = views.declarationsOf(next).find((d) => d.type === 'element');
  }
  return parent;
}

/**
 * The declaration an `extends parentId` may name (lc4m-59 US-5): declared
 * once, as a named element view with a body.  The checks of
 * {@link extendsParent} without its cycle walk, which a view update replaces
 * with the per-interpretation cycle check of its final `extends` (P5).
 *
 * @throws {InvalidWriteError} on `field`
 */
export function extendsParentDeclaration(views: ViewIndex, parentId: string, field: string): ViewDeclaration {
  const declarations = views.declarationsOf(parentId);
  if (declarations.length === 0) {
    throw new InvalidWriteError(field, `no view '${parentId}' is declared in the loaded files`);
  }
  if (declarations.length > 1) {
    throw new InvalidWriteError(field, `view '${parentId}' is declared ${declarations.length} times; LikeC4 reports a duplicate view`);
  }
  const parent = declarations[0]!;
  if (parent.type !== 'element') {
    throw new InvalidWriteError(field, `'${parentId}' is a ${parent.type} view; a view can extend an element view only`);
  }
  if (!parent.body) {
    throw new InvalidWriteError(
      field,
      `view '${parentId}' is declared without a body, so LikeC4 does not make it a view and would drop the view that extends it`,
    );
  }
  return parent;
}

/**
 * Patch of `LikeC4Mutator.updateView` (D33): `title` and `description`
 * replace the view's own value (`null` removes it, `''` is written as an
 * empty string); `tags` and `links` replace the whole list; `autoLayout`
 * replaces the effective (last) `autoLayout` rule, or is appended as the
 * last rule, and `null` removes every `autoLayout` rule.
 */
export interface UpdateViewPatch {
  /** Move to this existing block in the view's file. A supplied folder must match. */
  block?: BlockAddress;
  title?: TextInput | null;
  description?: TextInput | null;
  tags?: string[];
  links?: Array<{ url: string; label?: string }>;
  autoLayout?: string | null;
  /** The view's navigation order: a non-negative safe integer; `null` removes it */
  order?: number | null;
  /** The view's edge routing; `null` removes the property (an `autoLayout` routing is written with `autoLayout`) */
  routing?: 'spline' | 'ortho' | null;
  /** A dynamic view's display variant; `null` removes it */
  variant?: 'diagram' | 'sequence' | null;
  /**
   * The view type after the update (lc4m-59 US-4): only the header keyword
   * changes, and the conversion is refused as a whole, listing every
   * incompatible item, when the final declaration does not fit it
   */
  type?: 'element' | 'dynamic' | 'deployment';
  /**
   * The view's folder (D180): the declaration moves into the first `views`
   * block of its file with that folder, or a new one at the end of the
   * file; `null`, `''` or a blank folder mean a block without folder
   */
  folder?: string | null;
  /**
   * An element view's `of` element (lc4m-59 US-5), in the notation of view
   * creation; `null` clears it.  The final declaration has at most one of
   * `of` and `extends`
   */
  target?: string | null;
  /** An element view's `extends` parent (lc4m-59 US-5), a view id; `null` clears it */
  extends?: string | null;
}

/** The own view properties written by keyword and value (D181). */
const OWN_PROPERTIES = ['order', 'routing', 'variant'] as const;

/**
 * The span of a view property `node` (P13): its CST, joined for `order`
 * with the literal recovered after the keyword — the AST and CST may miss
 * an invalid literal (`order -1`, `order 1.5`).  For a replacement the span
 * ends with the literal, so a `;` after it is kept (D197).
 */
function propertySpan(node: ViewAstNode, key: (typeof OWN_PROPERTIES)[number], purpose: 'replace' | 'remove'): { offset: number; end: number } {
  const cst = node.$cstNode!;
  const literal = key === 'order' ? readViewOrder(node).literal : undefined;
  if (!literal) {
    if (purpose === 'replace' && key === 'order' && /;\s*$/.test(cst.text ?? '')) {
      return { offset: cst.offset, end: cst.offset + (cst.text ?? '').replace(/\s*;\s*$/, '').length };
    }
    return { offset: cst.offset, end: cst.end };
  }
  return { offset: cst.offset, end: purpose === 'replace' ? literal.end : Math.max(cst.end, literal.end) };
}

/**
 * The edit that removes a property span: with its line(s) when nothing else
 * stands on them, else exactly its bytes (a rule or `}` after it on the same
 * line is kept).
 */
function removeSpan(fullText: string, span: { offset: number; end: number }): TextEdit {
  const lineStart = fullText.lastIndexOf('\n', span.offset - 1) + 1;
  const newline = fullText.indexOf('\n', span.end);
  const lineEnd = newline === -1 ? fullText.length : newline;
  if (/^[ \t]*$/.test(fullText.slice(lineStart, span.offset)) && /^[ \t]*\r?$/.test(fullText.slice(span.end, lineEnd))) {
    const { offset, end, newText } = buildRemovalEdit(fullText, span.offset, span.end);
    return { offset, end, newText };
  }
  return { offset: span.offset, end: span.end, newText: '' };
}

/**
 * The edit that changes the header keyword of `view` to that of a `type`
 * view (lc4m-59 US-4): `view`, `dynamic view` or `deployment view`.  Only
 * the type keyword before `view` changes — it is replaced, removed with
 * the blanks after it, or written before `view` — so the name, the clauses,
 * comments and the body stay as written.
 */
export function viewTypeKeywordEdits(fullText: string, view: ViewDeclaration, type: 'element' | 'dynamic' | 'deployment'): TextEdit[] {
  if (type === view.type) return [];
  const cst = view.node.$cstNode as LangiumCstNode | undefined;
  const viewKeyword = cst && GrammarUtils.findNodeForKeyword(cst, 'view');
  if (!cst || !viewKeyword) return [];
  const prefix = view.type === 'element' ? undefined : GrammarUtils.findNodeForKeyword(cst, view.type);
  if (type === 'element') {
    if (!prefix) return [];
    let end = prefix.end;
    while (end < viewKeyword.offset && (fullText[end] === ' ' || fullText[end] === '\t')) end++;
    return [{ offset: prefix.offset, end, newText: '' }];
  }
  if (prefix) return [{ offset: prefix.offset, end: prefix.end, newText: type }];
  return [{ offset: viewKeyword.offset, end: viewKeyword.offset, newText: `${type} ` }];
}

/**
 * The edits that give the header of the element view `view` the clause
 * `clause` (`of <ref>` or `extends <ref>`, as it is to be written), or no
 * clause (lc4m-59 US-5).  Only the clause changes: a replaced reference of
 * the same keyword is replaced in place; another keyword replaces the
 * written keyword and reference; a removed clause goes with the blanks
 * before it; a new clause is written after the name — after `view` for an
 * unnamed view.  Comments around the header are kept.
 */
export function viewClauseEdits(fullText: string, view: ViewDeclaration, clause: { keyword: 'of' | 'extends'; text: string } | undefined): TextEdit[] {
  const cst = view.node.$cstNode as LangiumCstNode | undefined;
  if (!cst) return [];
  const node = view.node as { viewOf?: { $cstNode?: LangiumCstNode }; extends?: { $cstNode?: LangiumCstNode } };
  const writtenKeyword = node.viewOf?.$cstNode ? 'of' : node.extends?.$cstNode ? 'extends' : undefined;
  const reference = writtenKeyword === 'of' ? node.viewOf!.$cstNode! : writtenKeyword === 'extends' ? node.extends!.$cstNode! : undefined;
  if (!writtenKeyword || !reference) {
    if (!clause) return [];
    const anchor = view.id !== undefined ? GrammarUtils.findNodeForProperty(cst, 'name') : GrammarUtils.findNodeForKeyword(cst, 'view');
    if (!anchor) return [];
    return [{ offset: anchor.end, end: anchor.end, newText: ` ${clause.keyword} ${clause.text}` }];
  }
  const keyword = GrammarUtils.findNodeForKeyword(cst, writtenKeyword)!;
  // The clause's two tokens are edited apart: a comment or line break between them stays (INV-3).
  if (!clause) {
    const blanksBefore = (offset: number, floor: number): number => {
      while (offset > floor && (fullText[offset - 1] === ' ' || fullText[offset - 1] === '\t')) offset--;
      return offset;
    };
    return [
      { offset: blanksBefore(keyword.offset, 0), end: keyword.end, newText: '' },
      { offset: blanksBefore(reference.offset, keyword.end), end: reference.end, newText: '' },
    ];
  }
  if (clause.keyword === writtenKeyword) {
    return clause.text === reference.text ? [] : [{ offset: reference.offset, end: reference.end, newText: clause.text }];
  }
  // Another keyword makes another reference (an element after `of`, a view after `extends`): the written one is
  // removed with its keyword even when the new text spells it alike — the new text copies no source span — so
  // it needs no site after the write.
  return [
    { offset: keyword.offset, end: keyword.end, newText: clause.keyword },
    { offset: reference.offset, end: reference.end, newText: clause.text, copies: [] },
  ];
}

/**
 * The edits that apply `patch` (checked by the caller) to the declaration
 * `view` in `doc`.  Properties go where the grammar puts them: tags open the
 * body, other properties follow the tags and precede the first rule or step
 * (FOR-PLAN 2); a declaration without a body gets one.  Text outside the
 * replaced values is kept.
 */
export function updateViewEdits(doc: ParsedDocument, view: ViewDeclaration, patch: UpdateViewPatch): TextEdit[] {
  const { fullText } = doc;
  const indent = getNodeIndent(view.node, fullText);
  const body = view.body as (ViewAstNode & { props?: ViewAstNode[]; tags?: ViewAstNode }) | undefined;
  const lineEnding = lineEndingOf(fullText);
  const viewContext = { id: view.id ?? '', folder: patch.folder === undefined ? view.block.folder : patch.folder ?? undefined };
  const literal = (key: 'title' | 'description', value: TextInput, indent: string, existingLiteral?: string): string =>
    formatViewText(key, value, { indent, lineEnding, existingLiteral }, viewContext);

  if (!body) {
    const inner = indent + '  ';
    const lines = [
      ...(patch.tags ?? []).map((tag) => `${inner}${formatTag(tag)}\n`),
      ...(['title', 'description'] as const).flatMap((key) => {
        const value = patch[key];
        return value != null ? [`${inner}${key} ${literal(key, value, inner)}\n`] : [];
      }),
      ...(patch.links ?? []).map(
        (link) => `${inner}link ${formatLinkUrl(link.url)}${link.label ? ` '${escapeString(link.label)}'` : ''}\n`,
      ),
      ...OWN_PROPERTIES.flatMap((key) => (typeof patch[key] === 'string' || typeof patch[key] === 'number' ? [`${inner}${key} ${patch[key]}\n`] : [])),
      ...(typeof patch.autoLayout === 'string' ? [`${inner}autoLayout ${patch.autoLayout}\n`] : []),
    ];
    const end = view.node.$cstNode?.end;
    if (lines.length === 0 || end === undefined) return [];
    return [{ offset: end, end, newText: ` {\n${lines.join('')}${indent}}` }];
  }

  const inserts = BodyInsertions.forViewBody(body as Parameters<typeof BodyInsertions.forViewBody>[0], fullText, indent);
  const edits: TextEdit[] = [];
  const removal = (node: ViewAstNode): TextEdit => {
    const cst = node.$cstNode!;
    const { offset, end, newText } = buildRemovalEdit(fullText, cst.offset, cst.end);
    return { offset, end, newText };
  };

  if (patch.tags !== undefined) {
    const list = body.tags as TagListNode | undefined;
    if (list?.$cstNode && body.$cstNode) {
      edits.push(...tagListUpdateEdits(fullText, list, patch.tags, bodyBraces(body.$cstNode as LangiumCstNode)));
    } else if (patch.tags.length > 0) {
      inserts.prepend(patch.tags.map((tag) => `${inserts.innerIndent}${formatTag(tag)}\n`).join(''));
    }
  }

  for (const key of ['title', 'description'] as const) {
    const value = patch[key];
    if (value === undefined) continue;
    const existing = (body.props ?? []).filter((p) => p.$type === 'ViewStringProperty' && p.key === key);
    if (value === null) {
      edits.push(...existing.map((prop) => removeSpan(fullText, prop.$cstNode!)));
    } else if (existing.length > 0) {
      for (const prop of existing) {
        const current = (prop.value as ViewAstNode | undefined)?.$cstNode;
        const formatted = literal(key, value, getNodeIndent(prop, fullText), current?.text);
        const { offset, end } = current ?? prop.$cstNode!;
        edits.push({ offset, end, newText: current ? formatted : `${key} ${formatted}` });
      }
    } else {
      inserts.addProperty(`${inserts.innerIndent}${key} ${literal(key, value, inserts.innerIndent)}\n`);
    }
  }

  const links = patch.links === undefined ? undefined
    : planBodyLinkReplacement(view.node as unknown as BodyOwnerNode, fullText, indent, patch.links, inserts);

  // `order`, `routing`, `variant` (D181): LikeC4 reads the first occurrence; it is replaced, later ones removed (D198).
  for (const key of OWN_PROPERTIES) {
    const value = patch[key];
    if (value === undefined) continue;
    const [first, ...later] = view.properties[key];
    for (const node of value === null ? view.properties[key] : later) edits.push(removeSpan(fullText, propertySpan(node, key, 'remove')));
    if (value === null) continue;
    if (first) {
      const span = propertySpan(first, key, 'replace');
      edits.push({ offset: span.offset, end: span.end, newText: `${key} ${value}` });
    } else {
      inserts.addProperty(`${inserts.innerIndent}${key} ${value}\n`);
    }
  }

  if (patch.autoLayout !== undefined) {
    const layouts = view.rules.filter((rule) => rule.kind === 'autoLayout');
    if (patch.autoLayout === null) {
      edits.push(...layouts.map((rule) => removal(rule.node)));
    } else if (layouts.length > 0) {
      const cst = layouts.at(-1)!.node.$cstNode!;
      edits.push({ offset: cst.offset, end: cst.end, newText: `autoLayout ${patch.autoLayout}` });
    } else {
      inserts.append(`${inserts.innerIndent}autoLayout ${patch.autoLayout}\n`);
    }
  }

  return inserts.apply(links?.(edits) ?? edits);
}

/**
 * The edit that writes a rule into the view `view`: before the body item
 * starting at `before` when given; otherwise after the last body item, or
 * before it when that item is an `autoLayout` rule (LikeC4 reads every rule
 * wherever it stands; the layout stays last).  A declaration without a body
 * gets one.  Every structural line is written with the file's line ending
 * and the edits keep their line endings, so the line breaks of a
 * multi-line literal of the rule stay as given (US-6).
 *
 * @param rule - The rule's lines for an indentation, without the final
 *   line break, with the file's line ending
 */
export function addViewRuleEdits(doc: ParsedDocument, view: ViewDeclaration, rule: (indent: string) => string, before?: number): TextEdit[] {
  const { fullText } = doc;
  const eol = lineEndingOf(fullText);
  const indent = getNodeIndent(view.node, fullText);
  if (!view.body) {
    const end = view.node.$cstNode?.end;
    if (end === undefined) throw new Error(`internal: view '${view.id}' has no CST node`);
    return [{ offset: end, end, newText: ` {${eol}${rule(`${indent}  `)}${eol}${indent}}`, preserveLineEndings: true }];
  }
  const inserts = BodyInsertions.forViewBody(view.body as Parameters<typeof BodyInsertions.forViewBody>[0], fullText, indent, eol);
  const line = `${rule(inserts.innerIndent)}${eol}`;
  let anchor = before;
  if (anchor === undefined) {
    const items = [...view.rules.map((r) => ({ node: r.node, layout: r.kind === 'autoLayout' })), ...view.steps.map((s) => ({ node: s.node, layout: false }))];
    const last = items.sort((a, b) => (a.node.$cstNode?.offset ?? 0) - (b.node.$cstNode?.offset ?? 0)).at(-1);
    if (last?.layout) anchor = last.node.$cstNode?.offset;
  }
  if (anchor === undefined) inserts.append(line);
  else inserts.before(anchor, line);
  return inserts.apply([]);
}

/**
 * The edits that write a rule into the group `group` (after its props):
 * before its rule starting at `before` when given, else at its end.  The
 * lines are written with the file's line ending, as {@link addViewRuleEdits}
 * writes them.
 *
 * @param rule - The rule's lines for an indentation, without the final
 *   line break, with the file's line ending
 */
export function addGroupRuleEdits(doc: ParsedDocument, group: ViewRuleEntry, rule: (indent: string) => string, before?: number): TextEdit[] {
  const { fullText } = doc;
  const eol = lineEndingOf(fullText);
  const inserts = BodyInsertions.forRuleContainer(
    group.node as Parameters<typeof BodyInsertions.forRuleContainer>[0],
    group.members.map((m) => m.node) as Parameters<typeof BodyInsertions.forRuleContainer>[1],
    fullText,
    getNodeIndent(group.node, fullText),
    eol,
  );
  const line = `${rule(inserts.innerIndent)}${eol}`;
  if (before === undefined) inserts.append(line);
  else inserts.before(before, line);
  return inserts.apply([]);
}

/**
 * The edit that replaces the rule `node` with a rule written at its place:
 * its first line where the old rule starts, the next ones at the
 * indentation of the old rule's line.  The edit keeps its line endings.
 *
 * @param rule - The rule's lines for an indentation, without the final
 *   line break, with the file's line ending
 */
export function replaceViewRuleEdit(doc: ParsedDocument, node: ViewAstNode, rule: (indent: string) => string): TextEdit {
  const cst = node.$cstNode;
  if (!cst) throw new Error('internal: rule without a CST node');
  const indent = getNodeIndent(node, doc.fullText);
  return { offset: cst.offset, end: cst.end, newText: rule(indent).slice(indent.length), preserveLineEndings: true };
}

/** The edit that removes the rule `node` with the lines it fills (a trailing comma is part of the rule). */
export function removeViewRuleEdit(doc: ParsedDocument, node: ViewAstNode): TextEdit {
  const cst = node.$cstNode;
  if (!cst) throw new Error('internal: rule without a CST node');
  const { offset, end, newText } = buildRemovalEdit(doc.fullText, cst.offset, cst.end);
  return { offset, end, newText };
}

/** The first non-hidden leaf of `node` whose text is `text`. */
function leafToken(node: CstNodeLike | undefined, text: string): CstNodeLike | undefined {
  if (!node) return undefined;
  if (!node.content) return !node.hidden && node.text === text ? node : undefined;
  for (const child of node.content) {
    const found = leafToken(child, text);
    if (found) return found;
  }
  return undefined;
}

/** The CST node of the property `property` of `node`; undefined when none is written. */
function propertyNode(node: ViewAstNode, property: string): CstNodeLike | undefined {
  const cst = node.$cstNode as unknown as LangiumCstNode | undefined;
  return cst ? (GrammarUtils.findNodeForProperty(cst, property) as unknown as CstNodeLike | undefined) : undefined;
}

/** The CST of the targets list of a `style` / `rank` rule (a `prev`-linked list: its outermost node spans every item). */
function targetsNode(node: ViewAstNode): CstNodeLike | undefined {
  return (node.targets as ViewAstNode | undefined)?.$cstNode as CstNodeLike | undefined;
}

/** The edit that removes `token` with the blanks before it on its line (`group 'T' {` → `group {`). */
function removeToken(fullText: string, token: CstNodeLike): TextEdit {
  let start = token.offset;
  while (start > 0 && (fullText[start - 1] === ' ' || fullText[start - 1] === '\t')) start--;
  return { offset: start, end: token.end, newText: '' };
}

/** The edits that remove every property of `props` named `key` with the lines they fill. */
function removeFields(fullText: string, props: readonly ViewAstNode[], key: string): TextEdit[] {
  return props
    .filter((p) => p.key === key && p.$cstNode)
    .map((p) => {
      const { offset, end, newText } = buildRemovalEdit(fullText, p.$cstNode!.offset, p.$cstNode!.end);
      return { offset, end, newText };
    });
}

/**
 * The edits of a patch of the rule `rule` (D187), checked before: a
 * `style` rule's targets replaced, its fields merged per field (`null`
 * removes every occurrence of a field; a field written more than once is
 * rewritten everywhere), its notation replaced (`null` removes it); a
 * `group`'s title and props replaced (`null` removes; new props go before
 * its rules); a `rank`'s value replaced, added after `rank` or removed, its
 * targets replaced; the `includeAncestors` value replaced; a global
 * reference's name replaced; an `autoLayout` rule's tokens replaced,
 * inserted or removed in grammar order (lc4m-64 US-7).  Every other byte of
 * the rule — comments, separators, field order, `sizing` — is kept.
 */
export function updateViewRuleEdits(doc: ParsedDocument, rule: ViewRuleEntry, patch: ViewRuleUpdatePatch): TextEdit[] {
  const { fullText } = doc;
  const node = rule.node;
  const cst = node.$cstNode as unknown as CstNodeLike;
  const indent = getNodeIndent(node, fullText);
  const props = (node.props ?? []) as ViewAstNode[];
  const replace = (target: CstNodeLike | undefined, text: string): TextEdit[] => (target ? [{ offset: target.offset, end: target.end, newText: text }] : []);
  switch (patch.kind) {
    case 'style': {
      const edits: TextEdit[] = [];
      if (patch.targets !== undefined) edits.push(...replace(targetsNode(node), patch.targets));
      const set: ElementStyle = {};
      for (const [key, value] of Object.entries(patch.style ?? {})) {
        if (value === null) edits.push(...removeFields(fullText, props, key));
        else (set as Record<string, unknown>)[key] = value;
      }
      const entries = elementStyleEntries(set);
      const notation = patch.notation;
      if (notation !== undefined) {
        const properties = props.filter((prop) => prop.$type === 'NotationProperty');
        if (notation === null) {
          const ranges = properties.flatMap(({ $cstNode }) => $cstNode ? [$cstNode] : []);
          edits.push(...removalEditsForRanges(fullText, ranges, { keepLineComments: true }));
        } else {
          const lineEnding = lineEndingOf(fullText);
          const values = properties.flatMap((prop) => propertyNode(prop, 'value') ?? []);
          if (values.length === 0) entries.push(['notation', formatNotation(notation, { indent: indent + '  ', lineEnding })]);
          for (const literal of values) {
            const newText = formatNotation(notation, {
              indent: getNodeIndent({ $cstNode: literal }, fullText), lineEnding, existingLiteral: literal.text,
            });
            edits.push(...replace(literal, newText));
          }
        }
      }
      if (entries.length > 0) edits.push(...buildMergeStyleEdits(fullText, { $cstNode: cst, props }, entries, `${indent}  `));
      return edits;
    }
    case 'group': {
      const edits: TextEdit[] = [];
      if (patch.title !== undefined) {
        const title = propertyNode(node, 'title');
        if (patch.title === null) {
          if (title) edits.push(removeToken(fullText, title));
        } else {
          // The literal's line breaks are written as given (US-6).
          const literal = `'${escapeGroupTitle(patch.title)}'`;
          const keyword = leafToken(cst, 'group')!;
          const at = title ?? { offset: keyword.end, end: keyword.end };
          edits.push({ offset: at.offset, end: at.end, newText: title ? literal : ` ${literal}`, preserveLineEndings: true });
        }
      }
      const inserts = BodyInsertions.forRuleContainer(
        node as Parameters<typeof BodyInsertions.forRuleContainer>[0],
        rule.members.map((m) => m.node) as Parameters<typeof BodyInsertions.forRuleContainer>[1],
        fullText,
        indent,
      );
      for (const key of ['color', 'border', 'opacity'] as const) {
        const value = patch[key];
        if (value === undefined) continue;
        const existing = props.filter((p) => p.key === key);
        if (value === null) edits.push(...removeFields(fullText, props, key));
        else if (existing.length > 0) edits.push(...buildMergeStyleEdits(fullText, { $cstNode: cst, props: existing }, [[key, value]], `${indent}  `));
        else inserts.addProperty(`${inserts.innerIndent}${key} ${value}\n`);
      }
      return inserts.apply(edits);
    }
    case 'rank': {
      const edits: TextEdit[] = [];
      if (patch.value !== undefined) {
        const value = propertyNode(node, 'value');
        if (patch.value === null) {
          if (value) edits.push(removeToken(fullText, value));
        } else if (value) {
          edits.push(...replace(value, patch.value));
        } else {
          const keyword = leafToken(cst, 'rank')!;
          edits.push({ offset: keyword.end, end: keyword.end, newText: ` ${patch.value}` });
        }
      }
      if (patch.targets !== undefined) edits.push(...replace(targetsNode(node), patch.targets));
      return edits;
    }
    case 'includeAncestors':
      return replace(propertyNode(node, 'value'), String(patch.value));
    case 'globalPredicate':
    case 'globalStyle': {
      const ref = (patch.kind === 'globalPredicate' ? node.predicate : node.style) as { $refNode?: CstNodeLike } | undefined;
      return replace(ref?.$refNode, patch.name);
    }
    case 'autoLayout':
      return autoLayoutEdits(fullText, node, patch);
  }
}

/**
 * The token edits of an `autoLayout` patch (lc4m-64 US-7), checked before:
 * the grammar writes `autoLayout <direction> (<rankSep> <nodeSep>?)?
 * <routing>?`.  A patched field replaces its token; a new spacing goes
 * after the direction (`rankSep`) or after the `rankSep` (`nodeSep`), a new
 * routing after the last spacing kept, each as one space and the value —
 * spacings in plain decimal digits; a removed field goes with the blanks
 * before it.  Comments between and after the tokens stay.
 */
function autoLayoutEdits(fullText: string, node: ViewAstNode, patch: AutoLayoutRulePatch): TextEdit[] {
  const direction = propertyNode(node, 'direction')!;
  const rankSep = propertyNode(node, 'rankSep');
  const nodeSep = propertyNode(node, 'nodeSep');
  const routing = propertyNode(node, 'routing');
  const edits: TextEdit[] = [];
  const at = (token: CstNodeLike, text: string): TextEdit => ({ offset: token.end, end: token.end, newText: ` ${text}` });
  /** The edit of one token: replaced, inserted after `after`, or removed. */
  const field = (token: CstNodeLike | undefined, value: string | null | undefined, after: CstNodeLike): void => {
    if (value === undefined) return;
    if (value === null) {
      if (token) edits.push(removeToken(fullText, token));
    } else if (token) {
      edits.push({ offset: token.offset, end: token.end, newText: value });
    } else {
      edits.push(at(after, value));
    }
  };
  const number = (value: number | null | undefined): string | null | undefined => (typeof value === 'number' ? String(value) : value);
  field(direction, patch.direction, direction);
  field(rankSep, number(patch.rankSep), direction);
  // A new nodeSep follows the rankSep that stays, or the new one inserted after the direction.
  field(nodeSep, number(patch.nodeSep), rankSep && patch.rankSep !== null ? rankSep : direction);
  // A new routing follows the last spacing kept: inserted spacings at the same place come first.
  const kept = (token: CstNodeLike | undefined, value: number | null | undefined): CstNodeLike | undefined => (value === null ? undefined : token);
  field(routing, patch.routing, kept(nodeSep, patch.nodeSep) ?? kept(rankSep, patch.rankSep) ?? direction);
  return edits;
}

/**
 * The edits that move the rule `rule` of `view` to a boundary (P19,
 * resolved against the pre-move rules): its text — the range of its CST
 * node, comments outside it left in place — goes before the rule `before`,
 * or at the end of the destination container (a group, else the view's top
 * level) when there is none, and its old lines go (`buildRemovalEdit`).
 * The structural lines are re-indented to the destination and written with
 * the file's line ending; a line that starts inside a multi-line literal
 * (a group title, `notes`, `notation`) is carried byte for byte with its
 * own line break (US-6).
 */
export function moveViewRuleEdits(
  doc: ParsedDocument,
  view: ViewDeclaration,
  rule: ViewRuleEntry,
  destination: { group?: ViewRuleEntry; before?: ViewRuleEntry },
): TextEdit[] {
  const { fullText } = doc;
  const cst = rule.node.$cstNode;
  if (!cst || !view.body) throw new Error('internal: a rule to move without a CST node');
  const eol: LineEnding = lineEndingOf(fullText);
  const declaration = { ...carriedLines(fullText, cst.offset, cst.end, getNodeIndent(rule.node, fullText)), offset: cst.offset, end: cst.end };
  const inserts = destination.group
    ? BodyInsertions.forRuleContainer(
        destination.group.node as Parameters<typeof BodyInsertions.forRuleContainer>[0],
        destination.group.members.map((m) => m.node) as Parameters<typeof BodyInsertions.forRuleContainer>[1],
        fullText,
        getNodeIndent(destination.group.node, fullText),
        eol,
      )
    : BodyInsertions.forViewBody(view.body as Parameters<typeof BodyInsertions.forViewBody>[0], fullText, getNodeIndent(view.node, fullText), eol);
  const lines = `${renderMovedDeclaration(declaration, inserts.innerIndent, eol, fullText).text}${eol}`;
  const anchor = destination.before?.node.$cstNode?.offset;
  if (anchor === undefined) inserts.append(lines);
  else inserts.before(anchor, lines);
  const { offset, end, newText } = buildRemovalEdit(fullText, cst.offset, cst.end);
  return inserts.apply([{ offset, end, newText }]);
}

/** The edits of a view moved to another `views` block of its file (D180, P12). */
export interface ViewFolderMove {
  edits: TextEdit[];
  /** The range of the pre-move text the declaration leaves: its leading comments and the declaration */
  moved: { offset: number; end: number };
}

/**
 * The edits that move the declaration of `view` into the `views` block
 * `destination` of the same file (D180, P12) — a block of `doc`, or none for
 * a new `views` block appended at the end of the file, with `folder` in its
 * header when one is given.  The declaration's text, with the comments
 * directly above it, leaves its place and is appended at the end of the
 * destination block, re-indented; the block it leaves stays.
 */
export function moveViewToBlockEdits(
  doc: ParsedDocument,
  view: ViewDeclaration,
  destination: ViewsBlockNode | undefined,
  folder: string | undefined,
): ViewFolderMove {
  const { fullText } = doc;
  const cst = view.node.$cstNode;
  if (!cst) throw new Error(`internal: the view '${view.id}' to move has no CST node`);
  const carried = declarationText(fullText, cst.offset, cst.end);
  const cut = buildRemovalEdit(fullText, carried.offset, carried.end);
  const cutEdit: TextEdit = { offset: cut.offset, end: cut.end, newText: cut.newText };
  const moved = { offset: carried.offset, end: carried.end };
  const blockCst = destination?.$cstNode as CstNodeLike | undefined;
  if (!blockCst) {
    const insert = blockInsertEdit('views', doc, {}, (indent) => indented(carried.text, indent, carried.verbatim), folder !== undefined ? { folder } : undefined);
    return { edits: [cutEdit, insert], moved };
  }
  const inserts = BodyInsertions.forBlock(blockCst, fullText, getNodeIndent(destination, fullText));
  inserts.append(indented(carried.text, inserts.innerIndent, carried.verbatim) + '\n');
  return { edits: inserts.apply([cutEdit]), moved };
}

/**
 * The edit that sets the folder of the `views` block `block` (D179):
 * `folder` replaces the written folder string — the string token only — or
 * is written right after the `views` keyword; undefined removes the written
 * string with the blanks on one side of it on its line (`views {`).  Text
 * between the keyword and the string, comments and line breaks included,
 * is kept (INV-5).
 */
export function viewsBlockFolderEdit(doc: ParsedDocument, block: ViewsBlockEntry, folder: string | undefined): TextEdit {
  const { fullText } = doc;
  const cst = block.node.$cstNode as unknown as LangiumCstNode | undefined;
  const keyword = cst ? GrammarUtils.findNodeForKeyword(cst, 'views') : undefined;
  if (!keyword) throw new Error(`internal: the views block ${block.ordinal} of '${block.file}' has no keyword`);
  const written = block.folderNode;
  if (!written) return folder === undefined ? { offset: keyword.end, end: keyword.end, newText: '' } : { offset: keyword.end, end: keyword.end, newText: ` '${escapeString(folder)}'` };
  if (folder !== undefined) return { offset: written.offset, end: written.end, newText: `'${escapeString(folder)}'` };
  const lineStart = fullText.lastIndexOf('\n', written.offset - 1) + 1;
  if (/^[ \t]*$/.test(fullText.slice(lineStart, written.offset))) {
    // The string opens its line: the blanks after it go, the indentation stays.
    let end = written.end;
    while (fullText[end] === ' ' || fullText[end] === '\t') end++;
    return { offset: written.offset, end, newText: '' };
  }
  let offset = written.offset;
  while (fullText[offset - 1] === ' ' || fullText[offset - 1] === '\t') offset--;
  return { offset, end: written.end, newText: '' };
}

/**
 * The edits that write a shared style into the `views` block `block`
 * (D179): before the shared style starting at `before` when given; else
 * right after the block's last shared style — on the next line, at its
 * indentation, when it ends its line — or, when the block has none, before
 * its first view, or at its end.
 *
 * @param rule - The rule's lines for an indentation, without the final line break
 */
export function addViewsBlockStyleEdits(doc: ParsedDocument, block: ViewsBlockEntry, rule: (indent: string) => string, before?: number): TextEdit[] {
  const { fullText } = doc;
  const cst = block.node.$cstNode as CstNodeLike | undefined;
  if (!cst) throw new Error(`internal: the views block ${block.ordinal} of '${block.file}' has no CST node`);
  const offset = (node: ViewAstNode): number => node.$cstNode?.offset ?? 0;
  const last = before === undefined ? block.styles.at(-1) : undefined;
  const lastEnd = last?.node.$cstNode?.end;
  if (last && lastEnd !== undefined) {
    const lineStart = fullText.lastIndexOf('\n', offset(last.node) - 1) + 1;
    const newline = fullText.indexOf('\n', lastEnd);
    if (newline !== -1 && /^[ \t]*$/.test(fullText.slice(lineStart, offset(last.node))) && /^[ \t]*\r?$/.test(fullText.slice(lastEnd, newline))) {
      return [{ offset: newline + 1, end: newline + 1, newText: `${rule(getNodeIndent(last.node, fullText))}\n` }];
    }
  }
  const inserts = BodyInsertions.forBlock(cst, fullText, getNodeIndent(block.node, fullText));
  const line = `${rule(inserts.innerIndent)}\n`;
  let anchor = before;
  if (anchor === undefined) {
    const members = [...block.styles.map((s) => ({ node: s.node, style: true })), ...block.declarations.map((d) => ({ node: d.node, style: false }))].sort(
      (a, b) => offset(a.node) - offset(b.node),
    );
    const next = members[members.map((m) => m.style).lastIndexOf(true) + 1];
    if (next) anchor = offset(next.node);
  }
  if (anchor === undefined) inserts.append(line);
  else inserts.before(anchor, line);
  return inserts.apply([]);
}
