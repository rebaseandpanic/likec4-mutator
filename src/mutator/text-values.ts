import type { AstNode } from 'langium';
import { getServices } from '../parser/services.js';
import { readTitleText, removeIndent, toSingleLine, type MarkdownOrString } from '../query/likec4-text.js';
import type { LineEnding } from './text-edit.js';
import { InvalidWriteError } from './write-checks.js';

/** A string that selects its source form automatically, or an explicit text form. */
export type TextInput = string | { md: string; txt?: never } | { txt: string; md?: never };

export const ELEMENT_INLINE_TEXT_KEYS = ['title', 'summary', 'technology'] as const;
export type ElementInlineTextKey = (typeof ELEMENT_INLINE_TEXT_KEYS)[number];
export type ElementTextPlacement = Partial<Record<ElementInlineTextKey, 'inline' | 'body'>>;
export type UpdateElementTextPlacement = Partial<Record<ElementInlineTextKey, 'inline' | 'body' | 'remove-inline'>>;

export function readElementTextPlacement(value: unknown, update: boolean): UpdateElementTextPlacement {
  if (value === undefined) return {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new InvalidWriteError('textPlacement', 'expected an object of element text placements');
  }
  const placements: UpdateElementTextPlacement = {};
  for (const key of Reflect.ownKeys(value)) {
    const field = `textPlacement.${String(key)}`;
    if (!ELEMENT_INLINE_TEXT_KEYS.includes(key as ElementInlineTextKey)) {
      throw new InvalidWriteError(field, 'only title, summary and technology support placement');
    }
    const placement = (value as Record<PropertyKey, unknown>)[key];
    if (placement !== 'inline' && placement !== 'body' && !(update && placement === 'remove-inline')) {
      const choices = update ? "'inline', 'body' or 'remove-inline'" : "'inline' or 'body'";
      throw new InvalidWriteError(field, `expected ${choices}`);
    }
    placements[key as ElementInlineTextKey] = placement;
  }
  return placements;
}

/** The last requested position is the most specific field for a late parser refusal. */
export function elementPlacementField(placements: UpdateElementTextPlacement): string | undefined {
  const last = ELEMENT_INLINE_TEXT_KEYS.filter(key => placements[key] !== undefined).at(-1);
  return last && `textPlacement.${last}`;
}

export function checkNonemptyInlineSummary(value: string): void {
  if (value === '') {
    throw new InvalidWriteError('textPlacement.summary', 'an empty inline summary cannot suppress the fallback');
  }
}

/** Verify that an authored literal occupies the requested positional slot. */
export function inlineElementValue(key: ElementInlineTextKey, literal: string): string {
  const field = `textPlacement.${key}`;
  if (MARKDOWN_DELIMITERS.some(delimiter => literal.startsWith(delimiter))) {
    throw new InvalidWriteError(field, 'inline placement requires ordinary text');
  }
  const position = ELEMENT_INLINE_TEXT_KEYS.indexOf(key);
  const prefix = 'fixture = sample' + " 'prior'".repeat(position) + ' ';
  const parser = getServices().likec4.parser.LangiumParser;
  const result = parser.parse<AstNode & { props?: string[] }>(prefix + literal, { rule: 'Element' });
  const decoded = result.value.props?.[position];
  if (result.lexerErrors.length || result.parserErrors.length || result.value.props?.length !== position + 1 || decoded === undefined) {
    throw new InvalidWriteError(field, 'the literal cannot be represented in this inline position');
  }
  if (key === 'summary') checkNonemptyInlineSummary(decoded);
  return decoded;
}

interface TextPlacement {
  indent: string;
  lineEnding?: LineEnding;
  existingLiteral?: string;
}

interface ViewTitleContext {
  id: string;
  folder?: string;
}

interface TextValueOptions extends TextPlacement {
  field: string;
  /** A grammar rule with a MarkdownOrString value assigned to `value`. */
  rule: string;
  /** The source preceding the value in that rule, including its separating space. */
  prefix: string;
  viewTitle?: ViewTitleContext;
}

interface ParsedTextProperty extends AstNode {
  value?: AstNode & MarkdownOrString;
}

const LINE_BREAK = /\r\n|[\r\n]/;
const MARKDOWN_DELIMITERS = ["'''", '"""'] as const;
type TextLiteralGrammar = Pick<TextValueOptions, 'field' | 'rule' | 'prefix'>;

function unpack(input: unknown, field: string): { value: string; form?: 'md' | 'txt' } {
  if (typeof input === 'string') return { value: input };
  if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
    const keys = Reflect.ownKeys(input);
    const [form] = keys;
    if (keys.length === 1 && (form === 'md' || form === 'txt')) {
      const value = (input as Record<string, unknown>)[form];
      if (typeof value === 'string') return { value, form };
    }
  }
  throw new InvalidWriteError(field, 'expected a string or an object with exactly one string field, md or txt');
}

export function readTextInput(input: unknown, field: string): { value: string; form?: 'md' | 'txt' } {
  const decoded = unpack(input, field);
  if (/[\uD800-\uDFFF]/u.test(decoded.value)) {
    throw new InvalidWriteError(field, 'the text cannot be written as UTF-8');
  }
  if (decoded.form === 'txt' && LINE_BREAK.test(decoded.value)) {
    throw new InvalidWriteError(field, 'ordinary text must be written on one line');
  }
  return decoded;
}

function escapeBackslashes(value: string, preserveSlash = false): string {
  return value.replace(preserveSlash ? /\\(?!\/)/g : /\\/g, '\\\\').replace(/\0/g, '\\0');
}

function viewTitlePath(title: string, { id, folder }: ViewTitleContext): string {
  const projected = toSingleLine(removeIndent(title));
  const prefix = folder && toSingleLine(folder);
  return prefix ? `${prefix} / ${projected || id}` : projected;
}

function parseTextLiteral(candidate: string, { rule, prefix }: TextLiteralGrammar): ParsedTextProperty['value'] {
  const parser = getServices().likec4.parser.LangiumParser;
  const parsed = parser.parse<ParsedTextProperty>(prefix + candidate, { rule });
  const node = parsed.value?.value;
  if (node?.$cstNode?.text !== candidate || parsed.lexerErrors.length || parsed.parserErrors.length) return undefined;
  return node;
}

/** Encode inherited text whose decoded line endings must survive a file-wide EOL rewrite. */
export function formatPreservedTextValue(value: string, previous: string, grammar: TextLiteralGrammar): string {
  const markdown = MARKDOWN_DELIMITERS.find((delimiter) => previous.startsWith(delimiter));
  const ordinary = previous.startsWith('"') ? '"' : "'";
  const delimiters = markdown
    ? [markdown, ...MARKDOWN_DELIMITERS.filter((delimiter) => delimiter !== markdown)]
    : [ordinary];
  const escaped = escapeBackslashes(value).replaceAll('\r', '\\r').replaceAll('\n', '\\n');
  for (const delimiter of delimiters) {
    const quote = delimiter[0]!;
    const literal = delimiter + escaped.replaceAll(quote, `\\${quote}`) + delimiter;
    const node = parseTextLiteral(literal, grammar);
    const decoded = markdown ? node?.markdown : node?.text;
    if (decoded !== undefined && removeIndent(decoded) === value) return literal;
  }
  throw new InvalidWriteError(grammar.field, 'the inherited value cannot be preserved in LikeC4');
}

/**
 * Format and reparse one text token in its destination rule. Markdown uses
 * block indentation that the language server strips from the effective value.
 */
export function formatTextValue(input: TextInput, options: TextValueOptions): string {
  const { field, existingLiteral, rule, prefix, indent, lineEnding = '\n', viewTitle } = options;
  const { value, form } = readTextInput(input, field);
  const multiline = LINE_BREAK.test(value);
  const preferred = MARKDOWN_DELIMITERS.find((delimiter) => existingLiteral?.startsWith(delimiter));
  const markdown = form === 'md' || (form === undefined && (multiline || preferred !== undefined));
  const text = value.replace(/\r\n|[\r\n]/g, lineEnding);
  const expected = removeIndent(text);
  // LikeC4 strips only spaces and tabs. A line starting inside a block
  // comment can have other whitespace that must stay outside the literal.
  const markdownIndent = /^[ \t]*/.exec(indent)?.[0] ?? '';
  const contentIndent = `${markdownIndent}  `;
  const candidates = markdown
    ? [preferred, ...MARKDOWN_DELIMITERS.filter((delimiter) => delimiter !== preferred)]
        .filter((delimiter) => delimiter !== undefined)
        .map((delimiter) => {
          const quote = delimiter[0]!;
          const quotes = new RegExp(`${quote}(?=${quote})`, 'g');
          const content = escapeBackslashes(expected)
            .replace(quotes, `\\${quote}`)
            .replace(/^.+/gm, (line) => {
              // LikeC4 leaves whitespace-only lines shorter than the common indent intact.
              if (line.length < contentIndent.length && /^[ \t]+$/.test(line)) return line;
              return contentIndent + line;
            });
          return `${delimiter}${lineEnding}${content}${lineEnding}${markdownIndent}${delimiter}`;
        })
    : [`'${escapeBackslashes(text, viewTitle !== undefined).replaceAll("'", "\\'")}'`];

  for (const candidate of candidates) {
    const node = parseTextLiteral(candidate, { field, rule, prefix });
    if (!node) continue;
    if (typeof (markdown ? node.markdown : node.text) !== 'string') continue;
    const decoded = viewTitle ? readTitleText(node) : node.markdown ?? node.text;
    if (decoded === undefined || removeIndent(decoded) !== expected) continue;
    if (viewTitle && viewTitlePath(decoded, viewTitle) !== viewTitlePath(text, viewTitle)) continue;
    return candidate;
  }
  throw new InvalidWriteError(field, 'the selected text form does not preserve the value in LikeC4');
}

export function formatViewText(
  key: 'title' | 'description',
  input: TextInput,
  placement: TextPlacement,
  view: ViewTitleContext,
): string {
  return formatTextValue(input, {
    ...placement,
    field: key,
    rule: 'ViewStringProperty',
    prefix: `${key} `,
    ...(key === 'title' && { viewTitle: view }),
  });
}

/** Encode notation in a style or step, using its current literal form when supplied. */
export function formatNotation(input: TextInput, placement: TextPlacement, field = 'notation'): string {
  return formatTextValue(input, { ...placement, field, rule: 'NotationProperty', prefix: 'notation ' });
}

/** Encode a plain flow title and check the exact decoded value in its destination grammar. */
export function formatFlowTitle(value: string, keyword: string, field: string, existingLiteral?: string): string {
  if (typeof value !== 'string') throw new InvalidWriteError(field, 'expected a plain string');
  readTextInput(value, field);
  const parser = getServices().likec4.parser.LangiumParser;
  const handler = keyword === 'catch' || keyword === 'finally';
  const rule = handler || keyword === 'try' ? 'TryStep' : keyword === 'alt' ? 'AltSteps' : 'SubflowStep';
  const prefix = handler ? 'try {} ' : '';
  const quote = existingLiteral?.startsWith('"') ? '"' : "'";
  const escaped = escapeBackslashes(value).replaceAll('\r', '\\r').replaceAll('\n', '\\n');
  const literal = quote + escaped.replaceAll(quote, `\\${quote}`) + quote;
  const parsed = parser.parse<AstNode & { title?: string }>(`${prefix}${keyword} ${literal} {}`, { rule });
  if (parsed.lexerErrors.length || parsed.parserErrors.length || parsed.value?.title !== value) {
    throw new InvalidWriteError(field, 'the title cannot be represented in LikeC4');
  }
  return literal;
}
