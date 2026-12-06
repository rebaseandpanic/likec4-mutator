/**
 * Core primitive for text-level mutations.
 *
 * A TextEdit describes a replacement of a UTF-16 range in the source string.
 * Edits must not overlap; applyEdits will sort them in reverse offset order
 * so that applying each edit does not shift the positions of earlier ones.
 */
export interface TextEdit {
  /** Inclusive start offset (0-based) */
  offset: number;
  /** Exclusive end offset */
  end: number;
  /** Replacement text (empty string = deletion) */
  newText: string;
  /** Source spans copied into this replacement, with offsets relative to newText. */
  copies?: readonly SourceCopy[];
  /** Replacement already has its layout EOL and may contain verbatim literal bytes. */
  preserveLineEndings?: boolean;
  /** Original range of a trailing link comment left in place, including its line ending. */
  retainedLineComment?: { offset: number; end: number };
}

export interface SourceCopy {
  offset: number;
  end: number;
  at: number;
}

/** Offset of the source payload after an optional UTF-8 signature. */
export function sourcePayloadStart(source: string): number {
  return source.startsWith('\uFEFF') ? 1 : 0;
}

/** Map original text into a rendered range using the copies declared by each edit. */
export function sourceCopies(source: string, from: number, to: number, edits: readonly TextEdit[]): SourceCopy[] {
  const copies: SourceCopy[] = [];
  let offset = from;
  let at = 0;
  const append = (copy: SourceCopy): void => {
    const previous = copies.at(-1);
    if (previous?.end === copy.offset && previous.at + previous.end - previous.offset === copy.at) previous.end = copy.end;
    else copies.push(copy);
  };
  const copyUntil = (end: number): void => {
    if (end > offset) append({ offset, end, at });
    at += end - offset;
    offset = end;
  };
  for (const edit of orderedTextEdits(edits)) {
    copyUntil(edit.offset);
    if (!edit.copies && edit.newText === source.slice(edit.offset, edit.end)) copyUntil(edit.end);
    else {
      for (const copy of edit.copies ?? []) append({ ...copy, at: at + copy.at });
      offset = edit.end;
      at += edit.newText.length;
    }
  }
  copyUntil(to);
  return copies;
}

export function orderedTextEdits<T extends Pick<TextEdit, 'offset' | 'end'>>(edits: readonly T[]): T[] {
  return [...edits].sort((a, b) => a.offset - b.offset || a.end - b.end);
}

/**
 * Apply a list of non-overlapping TextEdits to a source string.
 * Edits are applied in descending offset order so that later offsets are
 * patched first and prior offsets remain stable.
 *
 * Several edits may start at the same offset when at most one of them
 * replaces text: the inserted texts (zero-width edits) come first, in the
 * order of the list, then the replacement.  A zero-width edit at the end of
 * a replaced range lands after the replacement.
 *
 * @param source  - Original source text
 * @param edits   - List of edits to apply (must not overlap)
 * @returns Updated source string
 * @throws {Error} when two edits replace overlapping ranges, or an insertion
 *   falls strictly inside a replaced range — the result would depend on the
 *   order of application
 */
export function applyEdits(source: string, edits: TextEdit[]): string {
  const indexed = edits.map((e, i) => ({ ...e, _idx: i }));
  const ascending = [...indexed].sort((a, b) => a.offset - b.offset || a.end - b.end);
  for (let i = 0; i < ascending.length; i++) {
    const a = ascending[i];
    for (let j = i + 1; j < ascending.length && ascending[j].offset < a.end; j++) {
      const b = ascending[j];
      if (b.offset > a.offset || b.end > b.offset) {
        throw new Error(
          `internal: overlapping text edits [${a.offset}, ${a.end}) and [${b.offset}, ${b.end})`,
        );
      }
    }
  }
  // Descending offset; at the same offset the replacement is applied first
  // and the insertions after it in reverse list order, so that each
  // insertion lands before the text of the ones applied earlier.
  const sorted = indexed.sort(
    (a, b) => b.offset - a.offset || b.end - a.end || b._idx - a._idx,
  );
  let result = source;
  for (const { offset, end, newText } of sorted) {
    result = result.substring(0, offset) + newText + result.substring(end);
  }
  return result;
}

/** A line ending a document uses. */
export type LineEnding = '\n' | '\r\n';

/**
 * The line ending of `text`: the one its first line break uses (`\r\n` or
 * `\n`); `\n` for a text without line breaks.
 */
export function lineEndingOf(text: string): LineEnding {
  const lf = text.indexOf('\n');
  return lf > 0 && text[lf - 1] === '\r' ? '\r\n' : '\n';
}

/**
 * `edits` with every line break of their new text that is a lone `\n`
 * written as `eol`.  Text copied from a document keeps its line breaks:
 * `\r\n` is never doubled.
 */
export function withLineEnding(edits: readonly TextEdit[], eol: LineEnding): TextEdit[] {
  if (eol === '\n') return [...edits];
  const write = (text: string) => text.replace(/(?<!\r)\n/g, eol);
  return edits.map((edit) => {
    if (edit.preserveLineEndings) return edit;
    if (!edit.copies) return { ...edit, newText: write(edit.newText) };
    let start = 0;
    let newText = '';
    const copies = [...edit.copies].sort((a, b) => a.at - b.at).map((copy) => {
      newText += write(edit.newText.slice(start, copy.at));
      const at = newText.length;
      start = copy.at + copy.end - copy.offset;
      newText += edit.newText.slice(copy.at, start);
      return { ...copy, at };
    });
    return { ...edit, newText: newText + write(edit.newText.slice(start)), copies, preserveLineEndings: true };
  });
}
