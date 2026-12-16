/**
 * The joint removal of constructs with their own comments (lc4m-15.86
 * T002; rows 5–7 of the test matrix): `ownedRemovalEdits` on source texts,
 * the constructs given by their source ranges.
 *
 * Every expected text is written out from the comment rule П3 of the spec
 * (Термины «Собственные комментарии конструкции»), FR-020 and FR-030: a
 * comment inside a construct always goes; a trailing comment and the
 * whole-line comments directly above go only with a construct on lines of
 * its own; every other comment stays byte for byte.  Each result is also
 * checked to apply without overlapping edits, to parse without errors and
 * to keep the line ending of its source.
 */
import { describe, expect, it } from 'vitest';
import { C4Parser } from '../../src/parser/parser.js';
import { ownedRemovalEdits } from '../../src/mutator/rename-ops.js';
import { applyEdits } from '../../src/mutator/text-edit.js';
import type { TextRange } from '../../src/query/reference-snapshot.js';

/** The range of the `occurrence`-th (0-based) `fragment` in `source`. */
function range(source: string, fragment: string, occurrence = 0): TextRange {
  let offset = -1;
  for (let i = 0; i <= occurrence; i++) {
    offset = source.indexOf(fragment, offset + 1);
    expect(offset, `occurrence ${i} of ${JSON.stringify(fragment)}`).toBeGreaterThanOrEqual(0);
  }
  return { offset, end: offset + fragment.length };
}

type Construct = string | readonly [string, number];

/**
 * Remove `constructs` from `source`; the result applies, parses cleanly and
 * keeps the line ending of a CRLF source.
 */
function remove(source: string, constructs: readonly Construct[], fixed: readonly TextRange[] = []) {
  const ranges = constructs.map((c) => (typeof c === 'string' ? range(source, c) : range(source, c[0], c[1])));
  const { edits, owned } = ownedRemovalEdits(source, ranges, fixed);
  for (const edit of edits) {
    expect(edit.offset).toBeGreaterThanOrEqual(0);
    expect(edit.end).toBeLessThanOrEqual(source.length);
  }
  const result = applyEdits(source, edits);
  expect(new C4Parser().parse(result).errors).toEqual([]);
  if (source.includes('\r\n')) expect(/(^|[^\r])\n/.test(result), 'no lone LF in a CRLF file').toBe(false);
  return { result, edits, owned };
}

/** A specification whose element kind has a style block written with `lines` (6-space indent). */
const styled = (...lines: string[]) => `specification {
  color brand #3b82f6
  element service {
    style {
${lines.map((line) => `      ${line}`).join('\n')}
    }
  }
}
`;

/** The `color brand` property of the style block: the first occurrence is the color declaration. */
const STYLED_COLOR = ['color brand', 1] as const;

// ---------------------------------------------------------------------------
// Row 5: which comments a construct owns (П3)
// ---------------------------------------------------------------------------

describe('own comments of a construct (row 5)', () => {
  it.each([
    { name: 'the first of two blocks on a line', construct: 'model { }', expected: 'views { } // заметка\n' },
    { name: 'the second of two blocks on a line', construct: 'views { }', expected: 'model { } // заметка\n' },
  ])('the comment after two blocks on one line stays: $name', ({ construct, expected }) => {
    expect(remove('model { } views { } // заметка\n', [construct]).result).toBe(expected);
  });

  it('a comment between a property and the code on its right stays', () => {
    const source = styled('color brand /* пояснение */ shape queue');
    expect(remove(source, [STYLED_COLOR]).result).toBe(styled('/* пояснение */ shape queue'));
  });

  it('the comment above a style block that ends before its owner\'s brace is not its own', () => {
    const source = 'specification {\n  // над\n  element service { style { color red } }\n}\n';
    expect(remove(source, ['style { color red }']).result).toBe('specification {\n  // над\n  element service { }\n}\n');
  });

  it('the closing brace alone on the right keeps the comment above an indented style', () => {
    const source = 'specification {\n  element service {\n    // над\n    style { color red } }\n}\n';
    const { result, owned } = remove(source, ['style { color red }']);
    expect(result).toBe('specification {\n  element service {\n    // над\n    }\n}\n');
    expect(owned).toEqual([range(source, 'style { color red }')]);
  });

  it('comments directly above go; a comment behind a blank line stays', () => {
    const source = 'model {\n}\n// separated\n\n// own 1\n/* own 2 */\nviews {\n}\n';
    expect(remove(source, ['views {\n}']).result).toBe('model {\n}\n// separated\n');
  });

  it.each([
    { name: 'LF', eol: '\n' },
    { name: 'CRLF', eol: '\r\n' },
  ])('a trailing comment must end on the last line of the construct ($name)', ({ eol }) => {
    const source = ['global {}', '// above', 'model {} /* keep', '   this */', 'views {}', ''].join(eol);
    const { result, owned } = remove(source, ['model {}']);
    expect(result).toBe(['global {}', '// above', '/* keep', '   this */', 'views {}', ''].join(eol));
    expect(owned).toEqual([range(source, 'model {}')]);

    const single = ['global {}', '// above', 'model {} /* own */', 'views {}', ''].join(eol);
    expect(remove(single, ['model {}']).result).toBe(['global {}', 'views {}', ''].join(eol));
  });

  it('a comment above with code between is not its own', () => {
    const source = 'model {\n  // about a\n  a = system\n  b = system\n}\n';
    expect(remove(source, ['b = system']).result).toBe('model {\n  // about a\n  a = system\n}\n');
  });

  it.each([
    { name: 'a touching line comment', tail: '// a note' },
    { name: 'a separated block comment with trailing whitespace', tail: '   \t/* a note */  \t' },
    { name: 'a line comment', tail: ' // a note' },
    { name: 'a one-line block comment', tail: ' /* a note */' },
  ])('$name after a construct on its own line goes with it', ({ tail }) => {
    const source = `model {\n  a = system${tail}\n  b = system\n}\n`;
    expect(remove(source, ['a = system']).result).toBe('model {\n  b = system\n}\n');
  });

  it.each([
    { name: 'a line comment', tail: ' // a note' },
    { name: 'a one-line block comment', tail: ' /* a note */' },
  ])('$name after a construct with code on its left stays', ({ tail }) => {
    const source = `model { a = system }${tail}\n`;
    expect(remove(source, ['a = system']).result).toBe(`model { }${tail}\n`);
  });

  it('comment, code and comment on the right are code on the right', () => {
    const source = styled('color brand /* a */ shape queue /* b */');
    expect(remove(source, [STYLED_COLOR]).result).toBe(styled('/* a */ shape queue /* b */'));
  });

  it('two comments on the right are code on the right', () => {
    const source = styled('color brand /* a */ /* b */', 'shape queue');
    expect(remove(source, [STYLED_COLOR]).result).toBe(styled('/* a */ /* b */', 'shape queue'));
  });

  it('a comment inside the construct always goes', () => {
    const source = 'model { a = system { /* inside */ } } // tail\n';
    expect(remove(source, ['a = system { /* inside */ }']).result).toBe('model { } // tail\n');
  });
});

// ---------------------------------------------------------------------------
// Row 6: color properties, the signature, line endings
// ---------------------------------------------------------------------------

describe('color properties, the signature and line endings (row 6)', () => {
  it('a property after code keeps the comment after its ";"', () => {
    const source = styled('shape queue color brand; // заметка');
    expect(remove(source, ['color brand;']).result).toBe(styled('shape queue // заметка'));
  });

  it('a property on its own line takes the comment after its ";" with the line', () => {
    const source = styled('color brand; // note', 'shape queue');
    expect(remove(source, ['color brand;']).result).toBe(styled('shape queue'));
  });

  it.each([
    { name: 'on its own line', lines: ['color /* c */ brand', 'shape queue'], expected: ['shape queue'] },
    { name: 'after code', lines: ['shape queue color /* c */ brand'], expected: ['shape queue'] },
  ])('a comment between the key and the value goes: $name', ({ lines, expected }) => {
    expect(remove(styled(...lines), ['color /* c */ brand']).result).toBe(styled(...expected));
  });

  it.each([
    { name: 'the first construct', source: '﻿views {\n}\nmodel {\n}\n', expected: '﻿model {\n}\n' },
    { name: 'a comment above the first construct', source: '﻿// own\nviews {\n}\nmodel {\n}\n', expected: '﻿model {\n}\n' },
  ])('the signature is not code on the left: $name', ({ source, expected }) => {
    const { result, owned } = remove(source, ['views {\n}']);
    expect(result).toBe(expected);
    // The same text without the signature is decided the same way.
    const plain = remove(source.slice(1), ['views {\n}']);
    expect(plain.result).toBe(expected.slice(1));
    expect(owned).toEqual(plain.owned.map(({ offset, end }) => ({ offset: offset + 1, end: end + 1 })));
  });

  it('CRLF: whole lines and inline cuts keep CRLF', () => {
    const source = 'model {\r\n  a = system // x\r\n  b = system\r\n}\r\nmodel { c = system }\r\n';
    expect(remove(source, ['a = system', 'c = system']).result).toBe('model {\r\n  b = system\r\n}\r\nmodel { }\r\n');
  });

  it('CRLF: a property at the end of a line leaves the line break alone', () => {
    const source = styled('shape queue color brand').replaceAll('\n', '\r\n');
    expect(remove(source, [STYLED_COLOR]).result).toBe(styled('shape queue').replaceAll('\n', '\r\n'));
  });

  it.each([
    { name: 'a file of one block', source: 'model { }' },
    { name: 'a file of two blocks on a line with spaces around', source: '  model { } views { }  \n' },
  ])('a file left with nothing parses: $name', ({ source }) => {
    const constructs = source.includes('views') ? ['model { }', 'views { }'] : ['model { }'];
    expect(remove(source, constructs).result).toBe('');
  });
});

// ---------------------------------------------------------------------------
// Row 7: several constructs of one file at once
// ---------------------------------------------------------------------------

describe('several constructs of one file (row 7)', () => {
  it('coalesces a property and its enclosing style in either order', () => {
    const style = 'style { color brand }';
    const source = 'specification { element service { style { color brand } } }';
    for (const constructs of [[style, 'color brand'], ['color brand', style]]) {
      expect(remove(source, constructs).result).toBe('specification { element service { } }');
    }
  });

  it.each([
    { name: 'two properties on their own line', lines: ['color brand; color brand;', 'shape queue'], expected: ['shape queue'] },
    { name: 'with a foreign trailing comment', lines: ['color brand; color brand; // note', 'shape queue'], expected: ['// note', 'shape queue'] },
    { name: 'two properties between code', lines: ['shape queue color brand; color brand; opacity 50%'], expected: ['shape queue opacity 50%'] },
  ])('adjacent "color brand;" twice: $name', ({ lines, expected }) => {
    const source = styled(...lines);
    expect(remove(source, [['color brand;', 0], ['color brand;', 1]]).result).toBe(styled(...expected));
  });

  it.each([
    { name: 'touching', line: '      style { }style { }\n', expected: '' },
    { name: 'several spaces', line: '      style { }    style { }\n', expected: '' },
    { name: 'without a comment', line: '      style { } style { }\n', expected: '' },
    { name: 'with a foreign trailing comment', line: '      style { } style { } // note\n', expected: '      // note\n' },
  ])('adjacent "style { }" twice: $name', ({ line, expected }) => {
    const source = `specification {\n  element service {\n${line}  }\n}\n`;
    const { result, edits } = remove(source, [['style { }', 0], ['style { }', 1]]);
    expect(result).toBe(`specification {\n  element service {\n${expected}  }\n}\n`);
    expect(edits).toHaveLength(1);
  });

  it('the spaces next to a fixed range stay; the gap on the other side goes', () => {
    const source = styled('shape queue color brand opacity 50%');
    const fixed = [range(source, 'opacity 50%')];
    const { result, edits } = remove(source, [STYLED_COLOR], fixed);
    expect(result).toBe(styled('shape queue opacity 50%'));
    for (const edit of edits) expect(edit.end).toBeLessThan(fixed[0]!.offset);
  });

  it('with fixed ranges on both sides no space is taken', () => {
    const source = styled('shape queue color brand opacity 50%');
    const fixed = [range(source, 'queue'), range(source, 'opacity 50%')];
    const { result, edits } = remove(source, [STYLED_COLOR], fixed);
    expect(result).toBe(styled('shape queue  opacity 50%'));
    for (const edit of edits) for (const f of fixed) expect(edit.offset > f.end || edit.end < f.offset).toBe(true);
  });

  it('neighbours that would join are kept apart by one space', () => {
    const source = styled('shape queue;color brand;opacity 50%');
    expect(remove(source, ['color brand;']).result).toBe(styled('shape queue; opacity 50%'));
  });

  it.each([
    ['shape queue\tcolor brand;\t\t', '', 'shape queue'],
    ['shape queue  \tcolor brand;   ', 'queue', 'shape queue  \t'],
    ['shape queue   color brand;\topacity 50%', '', 'shape queue   opacity 50%'],
    ['shape queue\tcolor brand;   opacity 50%', 'opacity', 'shape queue   opacity 50%'],
    ['shape queue   color brand;opacity 50%', '', 'shape queue opacity 50%'],
    ['color brand;opacity 50%', '', 'opacity 50%'],
  ])('preserves indentation and the gap next to fixed text in %j', (line, fixed, expected) => {
    const source = styled(line);
    const kept = fixed ? [range(source, fixed)] : [];
    expect(remove(source, ['color brand;'], kept).result).toBe(styled(expected));
  });

  it('keeps a fixed trailing gap and takes the free gap on the left', () => {
    const source = styled('shape queue  color brand;\t');
    expect(remove(source, ['color brand;'], [range(source, '\t')]).result).toBe(styled('shape queue\t'));
  });

  it('removes a final touching block without inserting a separator at EOF', () => {
    expect(remove('model {}views {}', ['views {}']).result).toBe('model {}');
  });

  it('applies the edits touching either boundary of a whole-line cut', () => {
    const source = 'model {}\nviews {}// own\nglobal {}';
    const left = range(source, 'model {}\n');
    const right = range(source, 'global {}');
    const { edits, result } = remove(source, ['views {}'], [left, right]);
    expect(result).toBe('model {}\nglobal {}');
    expect(applyEdits(source, [...edits, { ...left, newText: 'model { a = service }\n' },
      { ...right, newText: 'deployment {}' }])).toBe('model { a = service }\ndeployment {}');
  });

  it.each([
    ['model {}\n\t\nviews {}\n', 'model {}\n\t\n'],
    ['views {}\n\t\nmodel {}\n', '\t\nmodel {}\n'],
  ])('does not widen a deletion across a fixed blank line in %j', (source, expected) => {
    const fixed = range(source, '\t');
    const { edits, result } = remove(source, ['views {}'], [fixed]);
    expect(result).toBe(expected);
    expect(applyEdits(source, [...edits, { ...fixed, newText: '// kept' }])).toBe(expected.replace('\t', '// kept'));
  });

  it.each([
    ['model {}\nviews {}', 'model {}'],
    ['model {}\r\nviews {}', 'model {}'],
    ['\nmodel {}\nviews {}', '\nmodel {}'],
    ['\uFEFFviews {}', '\uFEFF'],
    ['views {}\n \t', ''],
    ['model {}\nviews {}\n\nspecification {}', 'model {}\n\nspecification {}'],
    ['// above\n  views {}model {}', '// above\n  model {}'],
  ])('keeps the neighbouring bytes and the signature in %j', (source, expected) => {
    expect(remove(source, ['views {}']).result).toBe(expected);
  });

  it.each([
    { name: 'between blocks', source: 'model {\n}\n\nviews {\n}\n\nglobal {\n}\n', expected: 'model {\n}\n\nglobal {\n}\n' },
    { name: 'several internal blanks', source: 'model {}\nviews {\n}\n\n \t\n\nglobal {\n}\ndeployment {}', expected: 'model {}\ndeployment {}' },
    { name: 'at the end of the file', source: 'model {\n}\n\nviews {\n}\n', expected: 'model {\n}\n' },
    { name: 'at the start of the file', source: 'views {\n}\n\nmodel {\n}\n', expected: 'model {\n}\n' },
    { name: 'two removed blocks with a blank line between', source: 'model {\n}\n\nviews {\n}\n\nglobal {\n}\n\ndeployment {\n}\n', expected: 'model {\n}\n\ndeployment {\n}\n' },
  ])('whole-line removal does not double a blank line: $name', ({ source, expected }) => {
    const constructs = ['views {\n}', ...(source.includes('deployment') ? ['global {\n}'] : [])];
    expect(remove(source, constructs).result).toBe(expected);
  });

  it('owned ranges are the ranges of each construct on the original text, in the given order', () => {
    const source = 'model {\n  // above\n  a = system // tail\n  b = system { c = system }\n}\n';
    const { owned, result } = remove(source, ['c = system', 'a = system']);
    expect(result).toBe('model {\n  b = system { }\n}\n');
    expect(owned).toEqual([
      range(source, 'c = system'),
      { offset: source.indexOf('// above'), end: source.indexOf('// tail') + '// tail'.length },
    ]);
  });
});
