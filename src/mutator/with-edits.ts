/**
 * The `with` property edits of one predicate item (lc4m-64 US-4, SC-004):
 * a patch field by field, as minimal token edits.
 *
 * - A value rewrites the value of the effective (last) assignment of its
 *   field, keeping its key, colon and semicolon; an absent field is
 *   appended before the closing brace; an item without `with` gets
 *   ` with { … }` with the first value.
 * - `null` removes every assignment of the field (for an element item
 *   `summary` and `description` are one field), keeping line comments;
 *   removing the last property removes the whole ` with { … }`.
 * - A value for `style.icon` leaves one `icon` assignment, the written one.
 * - Two contexts: a `null` is addressed in the old layout and accepted when
 *   the field applied to the item's old class; a value is rendered and
 *   checked for applicability against the final class (US-2 «Context of an
 *   item's parts»).
 *
 * Names and values are checked by the caller on the final item
 * (`checkRuleItemAt`), with the written ranges this plan returns.
 */
import { lineEndingOf, type LineEnding, type TextEdit } from './text-edit.js';
import { elementStyleEntries, relationshipStyleEntries } from './codegen.js';
import { removalEditsForRanges } from './cst-helpers.js';
import { formatTextValue, readTextInput, type TextInput } from './text-values.js';
import { isLikeC4Id } from '../parser/grammar.js';
import { getServices } from '../parser/services.js';
import type { ViewAstNode } from '../query/view-index.js';
import type { WithPatch } from './rule-specs.js';
import { checkStyle, InvalidWriteError, type TextRange } from './write-checks.js';

/** The class of an item's expression: an element or a relation predicate. */
export type ItemClass = 'element' | 'relation';

/** The text fields of a `with` patch. */
const TEXT_FIELDS = ['title', 'technology', 'description', 'notation', 'notes'] as const;
type TextField = (typeof TEXT_FIELDS)[number];

/** The top-level fields, in the order new properties are written. */
const TOP_FIELDS = [...TEXT_FIELDS, 'navigateTo', 'multiple'] as const;
type TopField = (typeof TOP_FIELDS)[number];

/** The style fields of each class, in the order new properties are written (`codegen.ts`). */
const STYLE_FIELDS: Readonly<Record<ItemClass, readonly string[]>> = {
  element: ['shape', 'color', 'icon', 'opacity', 'border', 'multiple', 'size', 'sizing', 'padding', 'textSize', 'iconPosition', 'iconColor', 'iconSize'],
  relation: ['line', 'color', 'head', 'tail'],
};

/** The top-level fields of each class. */
const TOP_FIELDS_OF: Readonly<Record<ItemClass, readonly TopField[]>> = {
  element: ['title', 'technology', 'description', 'notation', 'notes', 'navigateTo'],
  relation: ['title', 'technology', 'description', 'notation', 'notes', 'navigateTo', 'multiple'],
};

/** The style field a style property assigns. */
const STYLE_PROPERTY_FIELDS: Readonly<Record<string, string>> = {
  ColorProperty: 'color',
  IconColorProperty: 'iconColor',
  OpacityProperty: 'opacity',
  IconProperty: 'icon',
  IconSizeProperty: 'iconSize',
  IconPositionProperty: 'iconPosition',
  ShapeProperty: 'shape',
  BorderProperty: 'border',
  ShapeSizeProperty: 'size',
  PaddingSizeProperty: 'padding',
  TextSizeProperty: 'textSize',
  SizingProperty: 'sizing',
  LineProperty: 'line',
};

/** One assignment of a field: the property, its key text and the range of its value. */
export interface WithAssignment {
  node: ViewAstNode;
  /** The property, without trailing comments */
  range: TextRange;
  /** The key as written (`summary` for an element `description` written so) */
  key: string;
  /** The value, without the key, `:` and `;` */
  value: TextRange;
}

/** The `with { … }` of an item. */
export interface WithLayout {
  /** The properties body (`CustomElementProperties` / `CustomRelationProperties`); undefined when the item has no `with` */
  body?: ViewAstNode;
  /** From the end of the subject (the expression or `where`) to the closing brace */
  wrapper?: TextRange;
  /** The end of the subject: where a new ` with { … }` is written */
  subjectEnd: number;
  /** The assignments of each field in source order, by `<field>` or `style.<field>` */
  fields: Map<string, WithAssignment[]>;
  /** Every property in source order */
  properties: ViewAstNode[];
}

interface Token {
  image: string;
  offset: number;
  end: number;
}

function visibleTokens(text: string, from: number, to: number): Token[] {
  const { tokens } = getServices().likec4.parser.Lexer.tokenize(text.slice(from, to));
  return tokens.map((t) => ({ image: t.image, offset: from + t.startOffset, end: from + t.startOffset + t.image.length }));
}

function cstRange(node: ViewAstNode | undefined): TextRange {
  const cst = node?.$cstNode;
  if (!cst) throw new Error('internal: a with node has no CST node');
  return { offset: cst.offset, end: cst.end };
}

/** The field a property assigns, by the class of the body. */
function propertyField(prop: ViewAstNode, relation: boolean): string | undefined {
  switch (prop.$type) {
    case 'NavigateToProperty':
    case 'RelationNavigateToProperty':
      return 'navigateTo';
    case 'NotesProperty':
      return 'notes';
    case 'NotationProperty':
      return 'notation';
    case 'ElementStringProperty':
    case 'RelationStringProperty': {
      const key = String(prop.key);
      return key === 'summary' ? 'description' : key;
    }
    case 'MultipleProperty':
      return relation ? 'multiple' : 'style.multiple';
    case 'ArrowProperty':
      return `style.${String(prop.key)}`;
    default: {
      const field = STYLE_PROPERTY_FIELDS[prop.$type ?? ''];
      return field && `style.${field}`;
    }
  }
}

/**
 * The `with` layout of the item `item` (an `Expressions` value) of the
 * document `fullText`: per field every assignment in source order.
 */
export function withLayout(item: ViewAstNode, fullText: string): WithLayout {
  const fields = new Map<string, WithAssignment[]>();
  if (item.$type !== 'FqnExprWith' && item.$type !== 'RelationExprWith') {
    return { subjectEnd: cstRange(item).end, fields, properties: [] };
  }
  const body = item.custom as ViewAstNode | undefined;
  const subjectEnd = cstRange(item.subject as ViewAstNode).end;
  const properties = ((body?.props as ViewAstNode[] | undefined) ?? []);
  for (const node of properties) {
    const field = propertyField(node, item.$type === 'RelationExprWith');
    if (!field) continue;
    const range = cstRange(node);
    const tokens = visibleTokens(fullText, range.offset, range.end);
    let first = 1;
    let last = tokens.length - 1;
    if (tokens[first]?.image === ':') first++;
    if (last >= first && tokens[last]!.image === ';') last--;
    if (last < first) throw new Error('internal: a with property without a value');
    const assignment: WithAssignment = {
      node,
      range,
      key: tokens[0]!.image,
      value: { offset: tokens[first]!.offset, end: tokens[last]!.end },
    };
    fields.set(field, [...(fields.get(field) ?? []), assignment]);
  }
  return { body, wrapper: { offset: subjectEnd, end: cstRange(item).end }, subjectEnd, fields, properties };
}

/** What a `with` plan needs besides the item and the patch. */
export interface WithPlanContext {
  /** The text of the document that holds the item */
  fullText: string;
  /** The class of the item's expression before the write */
  oldClass: ItemClass;
  /** The class of the item's expression after the write */
  finalClass: ItemClass;
  /** The field of the `with` patch; default `patch.with` */
  field?: string;
}

/** A written range of a planned edit: offsets in the new text of `edits[edit]`. */
export interface WithWrittenRange extends TextRange {
  edit: number;
  field: string;
}

/** The plan of a `with` patch. */
export interface WithPlan {
  /** The edits, in document offsets; empty when the patch changes nothing */
  edits: TextEdit[];
  /** The ranges the plan wrote, in the new texts of its edits, each with its field */
  writtenRanges: WithWrittenRange[];
}

/** The leading whitespace of the line that holds `offset`. */
function lineIndent(text: string, offset: number): string {
  const start = Math.max(text.lastIndexOf('\n', offset - 1) + 1, 0);
  return /^[ \t]*/.exec(text.slice(start, offset))?.[0] ?? '';
}

/** The grammar rule and key prefix a text value is checked in. */
function textRule(field: TextField, key: string, relation: boolean): { rule: string; prefix: string } {
  if (field === 'notes') return { rule: 'NotesProperty', prefix: 'notes ' };
  if (field === 'notation') return { rule: 'NotationProperty', prefix: 'notation ' };
  return { rule: relation ? 'RelationStringProperty' : 'ElementStringProperty', prefix: `${key} ` };
}

/**
 * The plan of the `with` patch `patch` of the item `item`.  The patch has
 * passed `withPatchShape` (T001).
 *
 * @throws {InvalidWriteError} on `<field>.<name>` / `<field>.style.<name>`:
 *   a value of a field that does not apply to the final class, a `null` of
 *   a field that applied to neither class, a value LikeC4 drops on read
 *   (an empty element `notation`, an empty or blank `{ md }` for `title`,
 *   `technology` or `notation`, an empty style value, a `navigateTo` that
 *   is not a view id), a style value that is not exactly one property of
 *   its field, a text the released `TextInput` rules reject
 */
export function planWithPatch(item: ViewAstNode, patch: WithPatch, context: WithPlanContext): WithPlan {
  const { fullText, oldClass, finalClass } = context;
  const base = context.field ?? 'patch.with';
  const layout = withLayout(item, fullText);
  const eol: LineEnding = lineEndingOf(fullText);
  const finalRelation = finalClass === 'relation';

  const removed: TextRange[] = [];
  const rewrites: Array<{ range: TextRange; newText: string; field: string }> = [];
  const added: Array<{ text: string; field: string }> = [];
  let remaining = layout.properties.length;

  const applies = (cls: ItemClass, name: string): boolean =>
    name.startsWith('style.') ? STYLE_FIELDS[cls].includes(name.slice(6)) : (TOP_FIELDS_OF[cls] as readonly string[]).includes(name);

  const remove = (assignments: readonly WithAssignment[]): void => {
    for (const assignment of assignments) removed.push(assignment.range);
    remaining -= assignments.length;
  };

  /** One field: its `null` or its rendered value. */
  const patchField = (name: string, value: unknown, render: (assignment: WithAssignment | undefined, fieldPath: string) => string): void => {
    const fieldPath = `${base}.${name}`;
    const assignments = layout.fields.get(name) ?? [];
    if (value === null) {
      if (!applies(oldClass, name) && !applies(finalClass, name)) {
        throw new InvalidWriteError(fieldPath, `does not apply to ${oldClass === finalClass ? `an ${oldClass}` : 'an element or a relation'} item`);
      }
      remove(assignments);
      return;
    }
    if (!applies(finalClass, name)) throw new InvalidWriteError(fieldPath, `does not apply to ${finalRelation ? 'a relation' : 'an element'} item`);
    const last = assignments.at(-1);
    const text = render(last, fieldPath);
    if (last) {
      // The key, its `:` and the text up to the value stay as written.
      rewrites.push({ range: { offset: last.range.offset, end: last.value.end }, newText: fullText.slice(last.range.offset, last.value.offset) + text, field: fieldPath });
      if (name === 'style.icon') remove(assignments.slice(0, -1));
    } else {
      added.push({ text: `${name.startsWith('style.') ? name.slice(6) : name} ${text}`, field: fieldPath });
    }
  };

  const valueIndent = (assignment: WithAssignment | undefined): string =>
    assignment ? lineIndent(fullText, assignment.range.offset) : `${lineIndent(fullText, layout.subjectEnd)}  `;

  // An explicit `undefined` is an absent field, as in the input form (withPatchShape).
  for (const name of TOP_FIELDS) {
    const value = patch[name];
    if (value === undefined) continue;
    if ((TEXT_FIELDS as readonly string[]).includes(name)) {
      const field = name as TextField;
      patchField(field, value, (assignment, fieldPath) => {
        const input = value as TextInput;
        const { value: text, form } = readTextInput(input, fieldPath);
        if (form === 'md' && text.trim() === '' && (field === 'title' || field === 'technology' || field === 'notation')) {
          throw new InvalidWriteError(fieldPath, `an empty Markdown ${field} reads as the plain text: LikeC4 would show an earlier value`);
        }
        if (field === 'notation' && !finalRelation && text === '') {
          throw new InvalidWriteError(fieldPath, 'LikeC4 drops an empty element notation on read');
        }
        const key = assignment?.key ?? field;
        return formatTextValue(input, {
          field: fieldPath,
          ...textRule(field, key, finalRelation),
          indent: valueIndent(assignment),
          lineEnding: eol,
          existingLiteral: assignment && fullText.slice(assignment.value.offset, assignment.value.end),
        });
      });
    } else if (name === 'navigateTo') {
      patchField(name, value, (_, fieldPath) => {
        if (typeof value !== 'string' || !isLikeC4Id(value)) throw new InvalidWriteError(fieldPath, `${JSON.stringify(value)} is not a view id`);
        return value;
      });
    } else {
      patchField(name, value, () => String(value));
    }
  }
  const style = (patch.style ?? {}) as Record<string, string | boolean | null | undefined>;
  const styleOrder = [...new Set([...STYLE_FIELDS.element, ...STYLE_FIELDS.relation])];
  for (const key of styleOrder) {
    const value = style[key];
    if (value === undefined) continue;
    patchField(`style.${key}`, value, (_, fieldPath) => {
      // The value is exactly one property of its field (the released style check, its names left to the final item's check).
      checkStyle({ [key]: value }, finalRelation ? 'relationship' : 'element', undefined, `${base}.style`);
      const entries = finalRelation
        ? relationshipStyleEntries({ [key]: value } as Parameters<typeof relationshipStyleEntries>[0])
        : elementStyleEntries({ [key]: value } as Parameters<typeof elementStyleEntries>[0]);
      const entry = entries[0];
      if (!entry) throw new InvalidWriteError(fieldPath, 'a style value cannot be empty');
      return entry[1];
    });
  }

  const edits: TextEdit[] = [];
  const writtenRanges: WithWrittenRange[] = [];
  const written = (edit: TextEdit, ranges: Array<{ offset: number; end: number; field: string }>): void => {
    for (const range of ranges) writtenRanges.push({ ...range, edit: edits.length });
    edits.push(edit);
  };

  if (layout.body && remaining === 0 && added.length === 0 && rewrites.length === 0) {
    // ` with { … }` goes with its last property, as `planNavigateToCascade` removes it.
    if (layout.properties.length > 0) edits.push({ offset: layout.wrapper!.offset, end: layout.wrapper!.end, newText: '' });
    return { edits, writtenRanges };
  }
  if (removed.length > 0) edits.push(...removalEditsForRanges(fullText, removed, { keepLineComments: true }));
  for (const rewrite of rewrites) {
    written({ offset: rewrite.range.offset, end: rewrite.range.end, newText: rewrite.newText }, [{ offset: 0, end: rewrite.newText.length, field: rewrite.field }]);
  }
  if (added.length > 0) {
    const multiline = added.some((a) => /[\r\n]/.test(a.text));
    if (!layout.body) {
      const indent = lineIndent(fullText, layout.subjectEnd);
      const separator = multiline ? `${eol}${indent}  ` : ' ';
      let text = ' with {';
      const ranges: Array<{ offset: number; end: number; field: string }> = [];
      for (const a of added) {
        text += separator;
        ranges.push({ offset: text.length, end: text.length + a.text.length, field: a.field });
        text += a.text;
      }
      text += multiline ? `${eol}${indent}}` : ' }';
      written({ offset: layout.subjectEnd, end: layout.subjectEnd, newText: text }, ranges);
    } else {
      const bodyRange = cstRange(layout.body);
      const open = bodyRange.offset + 1;
      // After the last property that stays, so that the insertion never falls inside a removal.
      const lastProperty = layout.properties.filter((p) => !removed.some((r) => r.offset === cstRange(p).offset)).at(-1);
      const at = lastProperty ? cstRange(lastProperty).end : open;
      const bodyMultiline = /[\r\n]/.test(fullText.slice(bodyRange.offset, bodyRange.end));
      const indent = lastProperty ? lineIndent(fullText, cstRange(lastProperty).offset) : `${lineIndent(fullText, bodyRange.offset)}  `;
      const separator = bodyMultiline ? `${eol}${indent}` : ' ';
      let text = '';
      const ranges: Array<{ offset: number; end: number; field: string }> = [];
      for (const a of added) {
        text += separator;
        ranges.push({ offset: text.length, end: text.length + a.text.length, field: a.field });
        text += a.text;
      }
      written({ offset: at, end: at, newText: text }, ranges);
    }
  }
  return { edits, writtenRanges };
}
