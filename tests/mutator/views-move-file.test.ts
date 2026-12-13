/**
 * Moving a view declaration to another file (lc4m-59 US-6, SC-006, INV-3;
 * rows R029, R030, R031, R036 and R039 of the lc4m-59 test matrix): the
 * text the move carries, the folder rules of the destination block and the
 * styles it applies, the refusals on the inputs, the automatic drill-down
 * order, and the bytes outside the cut and the insert.
 *
 * Expected sides: the files written by hand from the inputs, LikeC4
 * 1.60.0's parse (`parsedViews`) and computed views (`computedViews`), and
 * the drill-down rule as the spec states it, applied to the fixture.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { computedViews, expectValidLikeC4, parsedViews } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const SPEC = `specification {
  element system
}
model {
  app = system {
    api = system
  }
  other = system
}
`;

/** `write` throws an `InvalidWriteError` on `field`, and no file changes. */
function expectRefused(mutator: LikeC4Mutator, field: string, write: () => unknown): void {
  const before = mutator.serialize();
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, field).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(mutator.serialize()).toEqual(before);
}

describe('the text a move carries (R029)', SLOW, () => {
  const A = `${SPEC}views 'Team' {
  // about v
  // its second line
  view v of app {
    include *
  } // after v
  view keep {
    include *
  }
}
views { view a { include * } view b { include app } }
`;
  const B = 'views {\n  view w {\n    include *\n  }\n}\n';

  it('a view on its own lines carries its attached comments and trailing comment, re-indented; the source block stays', async () => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': B });
    const result = m.moveView('v', { file: 'b.c4', folder: null });

    expect(result).toEqual({ changedFiles: ['a.c4', 'b.c4'] });
    expect(m.serialize()).toEqual({
      'a.c4': A.replace('  // about v\n  // its second line\n  view v of app {\n    include *\n  } // after v\n', ''),
      'b.c4': 'views {\n  view w {\n    include *\n  }\n  // about v\n  // its second line\n  view v of app {\n    include *\n  } // after v\n}\n',
    });
    const native = (await parsedViews(m.serialize())).find((entry) => entry.view.id === 'v');
    expect(native).toMatchObject({ file: 'b.c4', view: { _type: 'element', viewOf: 'app' } });
    expect(native!.view.rules).toHaveLength(1);
  });

  it('a view sharing a line moves alone, without the code around it; the source block stays', async () => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': B });
    expect(m.moveView('a', { file: 'b.c4', folder: null })).toEqual({ changedFiles: ['a.c4', 'b.c4'] });

    expect(m.serialize()).toEqual({
      'a.c4': A.replace('views { view a { include * } view b { include app } }', 'views { view b { include app } }'),
      'b.c4': 'views {\n  view w {\n    include *\n  }\n  view a { include * }\n}\n',
    });
    await expectValidLikeC4(m.serialize());
  });

  it('the source block stays when the move empties it', () => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': `${SPEC}views 'Solo' {\n  view only {\n    include *\n  }\n}\n`, 'b.c4': B });
    m.moveView('only', { file: 'b.c4' });
    expect(m.serialize()['a.c4']).toBe(`${SPEC}views 'Solo' {\n}\n`);
  });
});

describe('the destination block: folder rules and applied styles (R030)', SLOW, () => {
  const VIEWS = `${SPEC}views 'Team' {
  view element of app {
    include *
  }
  dynamic view flow {
    app -> other
  }
  deployment view prod {
    include *
  }
}
`;
  const DESTINATION = `views {
  view w {
    include *
  }
}
views '  Team  ' {
  style * {
    color red
  }
}
views 'Team' {
}
views {
}
`;
  const files = (): Files => ({ 'a.c4': VIEWS, 'b.c4': DESTINATION });
  /** The 0-based index of the `views` block of `b.c4` the view `id` ends up in. */
  const blockOf = (m: LikeC4Mutator, id: string): number | undefined =>
    m.listViewsBlocks().filter((block) => block.file === 'b.c4').find((block) => block.views.includes(id))?.index;

  it('an omitted folder keeps the effective folder: the first block equal after normalization, at its end', () => {
    const m = LikeC4Mutator.fromFiles(files());
    m.moveView('element', { file: 'b.c4' });
    expect(m.serialize()['b.c4']).toBe(DESTINATION.replace(
      "    color red\n  }\n}\n",
      "    color red\n  }\n  view element of app {\n    include *\n  }\n}\n",
    ));
    expect(m.getView('element')?.folder).toBe('Team');
  });

  it.each([null, '', '   '])('folder %j chooses the first block without a folder', (folder) => {
    const m = LikeC4Mutator.fromFiles(files());
    m.moveView('element', { file: 'b.c4', folder });
    expect(m.serialize()['b.c4']).toBe(DESTINATION.replace(
      'views {\n  view w {\n    include *\n  }\n}\n',
      'views {\n  view w {\n    include *\n  }\n  view element of app {\n    include *\n  }\n}\n',
    ));
    expect(m.getView('element')?.folder).toBeUndefined();
  });

  it("folder '  Team  ' reuses the first matching block, even with its different shared style", () => {
    const m = LikeC4Mutator.fromFiles(files());
    m.moveView('element', { file: 'b.c4', folder: '  Team  ' });
    expect(blockOf(m, 'element')).toBe(1);
  });

  it('a folder no block has creates a new block at the end of the file', () => {
    const m = LikeC4Mutator.fromFiles(files());
    m.moveView('element', { file: 'b.c4', folder: 'Other' });
    expect(m.serialize()['b.c4']).toBe(`${DESTINATION}\nviews 'Other' {\n  view element of app {\n    include *\n  }\n}\n`);
  });

  it('a blank folder into a file without a views block creates a block without a folder', () => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': VIEWS, 'b.c4': 'model {\n}\n' });
    expect(m.moveView('element', { file: 'b.c4', folder: '   ' })).toEqual({ changedFiles: ['a.c4', 'b.c4'] });
    expect(m.serialize()['b.c4']).toBe('model {\n}\n\nviews {\n  view element of app {\n    include *\n  }\n}\n');
    expect(m.getView('element')?.folder).toBeUndefined();
  });

  it('a one-line destination block is laid out on lines, the moved view last, at its address', () => {
    const A = `${SPEC}views {\n  view v of app {\n    include *\n  }\n  view of app {\n    include *\n  }\n}\n`;
    const named = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': 'views { view w { include * } }\n' });
    expect(named.moveView('v', { file: 'b.c4' })).toEqual({ changedFiles: ['a.c4', 'b.c4'] });
    expect(named.serialize()['b.c4']).toBe('views {\n  view w { include * }\n  view v of app {\n    include *\n  }\n}\n');

    const unnamed = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': "views { view of app { title 'U' } }\n" });
    expect(unnamed.moveView({ file: 'a.c4', occurrence: 1 }, { file: 'b.c4' }))
      .toEqual({ changedFiles: ['a.c4', 'b.c4'], address: { file: 'b.c4', occurrence: 2 } });
    expect(unnamed.serialize()['b.c4']).toBe("views {\n  view of app { title 'U' }\n  view of app {\n    include *\n  }\n}\n");
  });

  describe('an indented destination block: the moved text takes its inner indentation, its closing line stays', () => {
    const A = `${SPEC}views {\n  view v of app {\n    include *\n  }\n  view of app {\n    include *\n  }\n}\n`;
    it.each([
      { name: 'empty', block: '  views {\n  }\n', inner: '' },
      { name: 'holding a view', block: '  views {\n    view w {\n    }\n  }\n', inner: '    view w {\n    }\n' },
    ])('$name, a named and an unnamed view', ({ block, inner }) => {
      const named = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': `model {\n}\n${block}` });
      expect(named.moveView('v', { file: 'b.c4' })).toEqual({ changedFiles: ['a.c4', 'b.c4'] });
      expect(named.serialize()['b.c4']).toBe(`model {\n}\n  views {\n${inner}    view v of app {\n      include *\n    }\n  }\n`);

      const unnamed = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': `model {\n}\n${block}` });
      expect(unnamed.moveView({ file: 'a.c4', occurrence: 1 }, { file: 'b.c4' }))
        .toEqual({ changedFiles: ['a.c4', 'b.c4'], address: { file: 'b.c4', occurrence: 1 } });
      expect(unnamed.serialize()['b.c4']).toBe(`model {\n}\n  views {\n${inner}    view of app {\n      include *\n    }\n  }\n`);
    });
  });

  it('element and dynamic views moved into the styled block get its style first; a deployment view does not', async () => {
    const m = LikeC4Mutator.fromFiles({ ...files(), 'a.c4': VIEWS.replace("views 'Team' {", 'views {') });
    for (const id of ['element', 'flow', 'prod']) m.moveView(id, { file: 'b.c4', folder: 'Team' });
    const views = await parsedViews(m.serialize());
    const rules = (id: string) => views.find((entry) => entry.view.id === id)!.view.rules;
    for (const id of ['element', 'flow']) {
      expect(views.find((entry) => entry.view.id === id)?.file).toBe('b.c4');
      expect(JSON.stringify(rules(id)[0])).toContain('red');
    }
    expect(JSON.stringify(rules('prod'))).not.toContain('red');
  });
});

describe('refusals on the inputs (R031)', SLOW, () => {
  const A = `${SPEC}views {\n  view v of app {\n    include *\n  }\n}\n`;
  const B = 'views {\n}\n';

  it.each([
    { name: 'the current file', file: 'a.c4' },
    { name: 'an unloaded file', file: 'c.c4' },
  ])('$name is refused on file', ({ file }) => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': B });
    expectRefused(m, 'file', () => m.moveView('v', { file }));
  });

  it.each(['Team\nB', 'Team\rB', ' \n ', '\r'])('folder %j, with a line break, is refused on folder', (folder) => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': B });
    expectRefused(m, 'folder', () => m.moveView('v', { file: 'b.c4', folder }));
  });

  it('a source with text the parser could not recover, and a duplicated id, are refused on id', () => {
    const broken = LikeC4Mutator.fromFiles({ 'a.c4': A.replace('    include *\n', '    include * ]]\n'), 'b.c4': B });
    expectRefused(broken, 'id', () => broken.moveView('v', { file: 'b.c4' }));
    // One unrecovered token, longer than its distance from the view start.
    const near = LikeC4Mutator.fromFiles({ 'a.c4': A.replace('  view v of app {', '  view v of app { 12345678901234567890'), 'b.c4': B });
    expectRefused(near, 'id', () => near.moveView('v', { file: 'b.c4' }));
    const twice = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': B, 'c.c4': 'views {\n  view v {\n    include *\n  }\n}\n' });
    expectRefused(twice, 'id', () => twice.moveView('v', { file: 'b.c4' }));
  });

  it.each([
    { name: 'on a line before the view', source: A.replace('  view v of app {', '  ]]\n  view v of app {') },
    { name: 'right after its closing brace', source: A.replace('    include *\n  }\n', '    include *\n  }]]\n') },
    { name: "ending at the view's first character", source: A.replace('  view v of app {', '  ]view v of app {') },
  ])('unrecoverable text outside the moved view ($name) stays in the source, which then fails to parse: refused on file', ({ source }) => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': source, 'b.c4': B });
    expectRefused(m, 'file', () => m.moveView('v', { file: 'b.c4' }));
  });

  it.each([null, undefined])('options %j are refused on file', (options) => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': B });
    expectRefused(m, 'file', () => m.moveView('v', options as never));
  });

  // A view's properties precede its rules (ElementViewBody): a link goes before `include *`, a style rule after it.
  const body = (rule: string, property: string) => (rule ? `    include *\n${rule}` : `${property}    include *\n`);

  it.each([
    { name: 'icon ./x.png', rule: '    style app {\n      icon ./x.png\n    }\n', property: '' },
    { name: 'link ../docs/x.md', rule: '', property: '    link ../docs/x.md\n' },
  ])('moved text holding $name is refused on file', ({ rule, property }) => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': A.replace('    include *\n', body(rule, property)), 'b.c4': B });
    expectRefused(m, 'file', () => m.moveView('v', { file: 'b.c4' }));
  });

  it.each([
    { name: 'link /x.md', rule: '', property: '    link /x.md\n', kept: 'link /x.md' },
    { name: 'icon @alias/x.png', rule: '    style app {\n      icon @alias/x.png\n    }\n', property: '', kept: 'icon @alias/x.png' },
  ])('moved text holding $name resolves from the project and moves', ({ rule, property, kept }) => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': A.replace('    include *\n', body(rule, property)), 'b.c4': B });
    expect(m.moveView('v', { file: 'b.c4' })).toEqual({ changedFiles: ['a.c4', 'b.c4'] });
    expect(m.serialize()['b.c4']).toBe(`views {\n  view v of app {\n${body(rule, property)}  }\n}\n`);
    expect(m.serialize()['b.c4']).toContain(kept);
  });
});

describe('the automatic drill-down follows the parsed order (R036)', SLOW, () => {
  // `first` (a.c4) precedes `second` (b.c4); `third` shows x and y, y with a written navigateTo.
  const FILES: Files = {
    'a.c4': 'specification {\n  element system\n}\nmodel {\n  x = system {\n    inner = system\n  }\n  y = system\n}\nviews {\n  view first of x {\n    include *\n  }\n}\n',
    'b.c4': 'views {\n  view second of x {\n    include *\n  }\n}\n',
    'c.c4': 'views {\n  view third {\n    include x\n    include y with { navigateTo first }\n  }\n}\n',
    'd.c4': 'views {\n}\n',
  };

  it('after first moves after second, the node outside both and the node inside first get second; written navigateTo keeps first', async () => {
    const before = await computedViews(FILES);
    expect(before['third']?.navigateTo).toMatchObject({ x: 'first', y: 'first' });
    expect(before['first']?.navigateTo['x']).toBe('second');

    const m = LikeC4Mutator.fromFiles(FILES);
    expect(m.moveView('first', { file: 'd.c4' })).toEqual({ changedFiles: ['a.c4', 'd.c4'] });

    const after = await computedViews(m.serialize());
    expect(after['third']?.navigateTo).toMatchObject({ x: 'second', y: 'first' });
    expect(after['first']?.navigateTo['x']).toBe('second');
    expect(Object.keys(after)).toEqual(expect.arrayContaining(['first', 'second', 'third']));
  });
});

describe('BOM and CRLF survive a move (R039)', SLOW, () => {
  it('both files keep their BOM and CRLF; everything outside the cut and the insert is byte-identical', () => {
    const crlf = (text: string) => '﻿' + text.replace(/\n/g, '\r\n');
    const A = crlf(`${SPEC}views {\n  // moved\n  view v of app {\n    include *\n  }\n  view keep {\n    include *\n  }\n}\n`);
    const B = crlf('views {\n  view w {\n    include *\n  }\n}\n');
    const m = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': B });
    m.moveView('v', { file: 'b.c4' });

    const moved = crlf('  // moved\n  view v of app {\n    include *\n  }\n').slice(1);
    expect(m.serialize()).toEqual({
      'a.c4': A.replace(moved, ''),
      'b.c4': B.replace(crlf('  }\n}\n').slice(1), crlf('  }\n').slice(1) + moved + '}\r\n'),
    });
    for (const text of Object.values(m.serialize())) {
      expect(text.startsWith('﻿')).toBe(true);
      expect(text).not.toMatch(/[^\r]\n/);
    }
  });

  it('a new block in a BOM + CRLF destination is written with CRLF', () => {
    const crlf = (text: string) => '﻿' + text.replace(/\n/g, '\r\n');
    const A = crlf(`${SPEC}views {\n  view v of app {\n    include *\n  }\n}\n`);
    const m = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': crlf('model {\n}\n') });
    m.moveView('v', { file: 'b.c4' });

    expect(m.serialize()['b.c4']).toBe(crlf('model {\n}\n\nviews {\n  view v of app {\n    include *\n  }\n}\n'));
    expect(m.serialize()['b.c4']).not.toMatch(/[^\r]\n|\r\r\n/);
  });

  it('a literal moved from an LF file into a new block of a CRLF destination keeps its lone LF; every other line ends in CRLF', async () => {
    const literal = 'first\n  second';
    const A = `${SPEC}views {\n  view v of app {\n    description '${literal}'\n    include *\n  }\n}\n`;
    const files = { 'a.c4': A, 'b.c4': 'model {\r\n}\r\n' };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.moveView('v', { file: 'b.c4' })).toEqual({ changedFiles: ['a.c4', 'b.c4'] });
    expect(m.serialize()).toEqual({
      'a.c4': `${SPEC}views {\n}\n`,
      'b.c4': ['model {', '}', '', 'views {', '  view v of app {', `    description '${literal}'`, '    include *', '  }', '}', ''].join('\r\n'),
    });
    expect((await parsedViews(m.serialize())).find((entry) => entry.view.id === 'v')!.view.description).toEqual({ txt: literal });
  });
});

describe('where the moved text lands and the address it gets (review G1)', SLOW, () => {
  /** An unnamed view without a body (`a.c4 #1`, written `  view`) and a named one. */
  const A = `${SPEC}views {\n  view\n  view v {\n    include *\n  }\n}\n`;

  it('a new block whose folder holds the moved text: the move lands after the header, at its returned address', () => {
    const m = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': 'views {\n  view x {\n    include *\n  }\n}\n' });
    expect(m.moveView({ file: 'a.c4', occurrence: 1 }, { file: 'b.c4', folder: 'prefix  view suffix' }))
      .toEqual({ changedFiles: ['a.c4', 'b.c4'], address: { file: 'b.c4', occurrence: 1 } });
    expect(m.serialize()['b.c4']).toBe("views {\n  view x {\n    include *\n  }\n}\n\nviews 'prefix  view suffix' {\n  view\n}\n");
    expect(m.getView({ file: 'b.c4', occurrence: 1 })).toMatchObject({ id: null, folder: 'prefix  view suffix' });
  });

  it('into an earlier block of the destination: the address counts the unnamed views before it, and a later one shifts', () => {
    const B = "views 'Early' {\n  view of app {\n    include *\n  }\n}\nviews {\n  view of app {\n    title 'later'\n    include *\n  }\n}\n";
    const m = LikeC4Mutator.fromFiles({ 'a.c4': A, 'b.c4': B });
    expect(m.moveView({ file: 'a.c4', occurrence: 1 }, { file: 'b.c4', folder: 'Early' }))
      .toEqual({ changedFiles: ['a.c4', 'b.c4'], address: { file: 'b.c4', occurrence: 2 } });
    expect(m.serialize()['b.c4']).toBe(B.replace('    include *\n  }\n}\nviews {', '    include *\n  }\n  view\n}\nviews {'));
    expect(m.getView({ file: 'b.c4', occurrence: 3 })).toMatchObject({ title: 'later' });
  });
});
