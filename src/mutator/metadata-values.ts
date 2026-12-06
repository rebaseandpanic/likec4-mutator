import { isLikeC4Id } from '../parser/grammar.js';
import { removeIndent } from '../query/likec4-text.js';
import { formatTextValue, readTextInput, type TextInput } from './text-values.js';
import { InvalidWriteError } from './write-checks.js';

export type MetadataInputValue = TextInput | boolean | TextInput[];
export type MetadataInput = Record<string, MetadataInputValue>;
export type MetadataPatch = Record<string, MetadataInputValue | null>;

/** Validate the shared metadata input contract before generating or patching source. */
export function validateMetadataInput(metadata: unknown, allowUnset: boolean, field = 'metadata'): void {
  if (metadata === undefined) return;
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) {
    throw new InvalidWriteError(field, 'expected an object of metadata entries');
  }
  for (const [key, value] of Object.entries(metadata)) {
    const path = `${field}.${key}`;
    if (!isLikeC4Id(key)) {
      throw new InvalidWriteError(path, 'expected a metadata key accepted by the LikeC4 Id rule');
    }
    if ((allowUnset && value === null) || typeof value === 'boolean') continue;
    if (Array.isArray(value) && value.length === 0) {
      throw new InvalidWriteError(path, 'empty array not allowed by LikeC4 grammar');
    }
    const values = Array.isArray(value)
      ? Array.from(value, (item, index) => readTextInput(item, `${path}[${index}]`).value)
      : [readTextInput(value, path).value];
    if (values.every((text) => removeIndent(text) === '')) {
      throw new InvalidWriteError(path, 'at least one text value must remain after trimming for LikeC4 to read the metadata key');
    }
  }
}

/** Source spelling of a previous value, with scalar and array slots kept separate. */
export interface MetadataTextSlots {
  scalar?: string;
  items?: readonly (string | undefined)[];
}

export function formatMetadataValue(
  value: MetadataInputValue,
  indent: string,
  field: string,
  previous?: MetadataTextSlots,
): string {
  if (typeof value === 'boolean') return String(value);
  const format = (input: TextInput, field: string, indent: string, existingLiteral?: string): string =>
    formatTextValue(input, { field, indent, existingLiteral, rule: 'MetadataAttribute', prefix: 'entry ' });

  if (!Array.isArray(value)) return format(value, field, indent, previous?.scalar);
  return formatMetadataArray(value.length, indent, (index, itemIndent) =>
    format(value[index]!, `${field}[${index}]`, itemIndent, previous?.items?.[index]));
}

export function formatMetadataArray(
  length: number,
  indent: string,
  formatItem: (index: number, itemIndent: string) => string,
): string {
  if (length === 1) return `[${formatItem(0, indent)}]`;
  const itemIndent = indent + '  ';
  const items = Array.from({ length }, (_, index) => itemIndent + formatItem(index, itemIndent));
  return `[\n${items.join(',\n')}\n${indent}]`;
}

/** Render lines already formatted for an attribute inside the block. */
export function formatMetadataBlock(indent: string, entries: readonly string[]): string {
  const entryIndent = indent + '  ';
  return `${indent}metadata {\n${entries.map((entry) => `${entryIndent}${entry}\n`).join('')}${indent}}\n`;
}
