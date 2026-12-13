/**
 * Item writes of `include` / `exclude` rules (lc4m-64 US-1, SC-001; rows
 * 1–6 of the lc4m-64 test matrix).
 *
 * The minimal list edit planner (`list-edits.ts`) on a compact list: the
 * rule keyword is written right before the first item's comment or the
 * first item itself.  Expected texts are written by hand from the list edit
 * rule of the plan: the changed part is the item, its own comments and one
 * comma, and the result is the same rule with the item gone or added — so
 * the keyword stays a keyword.
 */
import { AstUtils, type AstNode } from 'langium';
import { describe, expect, it } from 'vitest';
import { addListItemEdit, listLayout, removeListItemEdit, type ListLayout } from '../../src/mutator/list-edits.js';
import { applyEdits, type TextEdit } from '../../src/mutator/text-edit.js';
import { C4Parser } from '../../src/parser/parser.js';
import type { ViewAstNode } from '../../src/query/view-index.js';

/** A document with one element view holding the rule `rule`. */
const documentWith = (rule: string): string => `views {\n  view v {\n    ${rule}\n  }\n}\n`;

/** The layout of the item list of the only rule of `source`. */
function layoutOf(source: string): ListLayout {
  const parsed = new C4Parser().parse(source);
  const list = AstUtils.streamAst(parsed.ast as AstNode).find(
    (node) => node.$type === 'Expressions' && node.$container?.$type !== 'Expressions',
  );
  if (!list) throw new Error('the document has no item list');
  return listLayout(list as unknown as ViewAstNode, parsed.fullText);
}

const applied = (source: string, edit: TextEdit): string => applyEdits(source, [edit]);

describe('list edits of a compact item list keep the rule keyword apart (C1)', () => {
  it('removing the first item after a comment that touches the keyword', () => {
    const source = documentWith('include/* own */a,b');
    expect(applied(source, removeListItemEdit(layoutOf(source), 0))).toBe(documentWith('include b'));
  });

  it('adding before the first item after a comment that touches the keyword', () => {
    const source = documentWith('include/* own */a,b');
    expect(applied(source, addListItemEdit(layoutOf(source), 'x', 0))).toBe(documentWith('include x, /* own */a,b'));
  });

  it('adding a named item before a wildcard that touches the keyword', () => {
    const source = documentWith('include*');
    expect(applied(source, addListItemEdit(layoutOf(source), 'x', 0))).toBe(documentWith('include x, *'));
  });

  it('a list written with a space keeps its spacing (control)', () => {
    const source = documentWith('include /* own */ a, b');
    expect(applied(source, removeListItemEdit(layoutOf(source), 0))).toBe(documentWith('include b'));
    expect(applied(source, addListItemEdit(layoutOf(source), 'x', 0))).toBe(documentWith('include x, /* own */ a, b'));
  });
});
