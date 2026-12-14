/**
 * Patching view rules in place with `updateViewRule` (lc4m-15.32.1 US-6
 * update, D187; rows 23, 24, 64): style targets replaced, fields merged,
 * notation replaced or removed; group title and props; rank value and
 * targets; `includeAncestors`; global reference names — every other byte of
 * the rule kept, and the rejections of the patch seam (RS, GR, values,
 * kinds, addresses).
 *
 * Expected values come from LikeC4 1.60.0 (`validateLikeC4`, `computedViews`,
 * its diagnostics), hand-written literal texts and the spec's rejection list.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { C4Parser } from '../../src/parser/parser.js';
import { AstUtils, type AstNode } from 'langium';
import type { ViewRulePatch } from '../../src/mutator/rule-specs.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { computedViews, expectValidLikeC4, parsedViews, validateLikeC4, type LikeC4ComputedView } from '../helpers/likec4-model.js';
import { editedLines, expectValidViewWrite, expectViewWriteOnInvalidInput } from '../helpers/view-writes.js';

/** `text` with LF line breaks written as CRLF. */
const crlf = (text: string): string => text.replace(/\n/g, '\r\n');

it('Rule notation patch and sizing interaction', { timeout: 120_000 }, async () => {
  const files = {
    'm.c4': crlf(`specification { element service }
model { a = service b = service }
views {
  view landscape {
    include a, b
    style a {
      sizing fixed
      opacity: 40%;
      notation 'Initial ordinary'
      notation """Initial Markdown""" // keep this comment
    }
    style b { notation 'Neighbour' }
  }
}\n`),
  };
  const m = LikeC4Mutator.fromFiles(files);
  const address = { index: 1 };
  const entries = () => {
    const doc = new C4Parser().parse(m.serialize()['m.c4']!);
    expect(doc.errors).toEqual([]);
    const offset = m.getView('landscape')!.rules[1]!.sourceRange.offset;
    const rule = AstUtils.streamAst(doc.ast).find((node) => node.$type === 'ViewRuleStyle' && node.$cstNode?.offset === offset) as
      (AstNode & { props: Array<{ key: string; value: unknown }> }) | undefined;
    expect(rule).toBeDefined();
    return rule!.props;
  };
  const check = async (sizing: 'auto' | 'fixed', notation: string | null) => {
    const files = m.serialize();
    await expectValidLikeC4(files);
    const view = (await computedViews(files)).landscape!;
    expect(view.nodeDetails.a?.style.sizing).toBe(sizing);
    expect(view.nodeDetails.a?.notation ?? null).toBe(notation);
    expect(view.nodeDetails.b?.notation).toBe('Neighbour');
    expect(files['m.c4'].replaceAll('\r\n', '')).not.toContain('\n');
  };

  m.updateViewRule('landscape', address, { kind: 'style', notation: 'Plain edit' });
  expect(entries().filter((prop) => prop.key === 'notation').map((prop) => prop.value)).toMatchObject([
    { text: 'Plain edit' }, { markdown: expect.stringContaining('Plain edit') },
  ]);
  expect(m.serialize()['m.c4']).toContain('""" // keep this comment');
  await check('fixed', 'Plain edit');

  m.updateViewRule('landscape', address, { kind: 'style', notation: { md: 'One\nTwo' }, style: { sizing: 'auto' } });
  expect(entries().filter((prop) => prop.key === 'notation').map((prop) => prop.value)).toMatchObject([
    { markdown: expect.stringContaining('Two') }, { markdown: expect.stringContaining('Two') },
  ]);
  expect(m.serialize()['m.c4']).toContain('opacity: 40%;');
  await check('auto', 'One\r\nTwo');

  m.updateViewRule('landscape', address, { kind: 'style', notation: { txt: 'Explicit ordinary' } });
  expect(entries().filter((prop) => prop.key === 'notation').map((prop) => prop.value)).toMatchObject([
    { text: 'Explicit ordinary' }, { text: 'Explicit ordinary' },
  ]);
  await check('auto', 'Explicit ordinary');
  m.updateViewRule('landscape', address, { kind: 'style', notation: { md: 'Prior Markdown' } });
  m.replaceViewRule('landscape', address, { kind: 'style', targets: 'a', notation: 'New rule ordinary', style: { sizing: 'fixed' } });
  expect(entries().find((prop) => prop.key === 'notation')?.value).toMatchObject({ text: 'New rule ordinary' });
  await check('fixed', 'New rule ordinary');
  m.updateViewRule('landscape', address, { kind: 'style', notation: null });
  expect(entries().some((prop) => prop.key === 'notation')).toBe(false);
  await check('fixed', null);
});

const SOURCE = crlf(`specification {
  element e
  deploymentNode zone
  deploymentNode host
}
model {
  cloud = e {
    api = e
    db = e
  }
  b = e
  c = e
}
deployment {
  zone z {
    host h {
      i = instanceOf b
    }
  }
}
global {
  predicateGroup g1 {
    include b
  }
  predicateGroup g2 {
    include c
  }
  style s1 b {
    color amber
  }
  style s2 b {
    color green
  }
}
views {
  view v {
    include cloud, cloud.*
    style cloud.api {
      // the API
      sizing fixed
      opacity: 40%;
      color red
      notation 'API'
    }
    group 'Outer' {
      color red
      group 'Inner' {
        color green
        include b
      }
    }
    rank same { cloud.api, cloud.db }
    global predicate g1
    global style s1
    style cloud.db {
      color red
    }
  }
  deployment view d {
    include z.h.i
    includeAncestors false
  }
}
`);
const FILES = { 'm.c4': SOURCE };

/** `FILES` with `from` replaced by `to` (both written with LF, compared as CRLF); `from` must occur once. */
function expected(from: string, to: string): string {
  expect(SOURCE.split(crlf(from)), from).toHaveLength(2);
  return SOURCE.replace(crlf(from), crlf(to));
}

async function view(files: Record<string, string>, id: string): Promise<LikeC4ComputedView> {
  const computed = (await computedViews(files))[id];
  expect(computed, `LikeC4 computes view '${id}'`).toBeDefined();
  return computed!;
}

/** Patch the rule at `address` of `id` on a fresh mutator; the mutator and its output. */
function patched(id: string, address: { index?: number; path?: number[] }, patch: ViewRulePatch) {
  const mutator = LikeC4Mutator.fromFiles(FILES);
  expect(mutator.updateViewRule(id, address, patch)).toEqual({ changedFiles: ['m.c4'] });
  return { mutator, after: mutator.serialize() };
}

describe('patching rules in place (row 23)', () => {
  it('the input is valid', async () => {
    await expectValidLikeC4(FILES);
  });

  it('style targets: replaced; the old target loses the style, the new one gains it', async () => {
    const { mutator, after } = patched('v', { index: 1 }, { kind: 'style', targets: 'cloud.db' });
    expect(after['m.c4']).toBe(expected('    style cloud.api {\n      // the API', '    style cloud.db {\n      // the API'));
    expect(mutator.getView('v')!.rules[1]!.targets!.map((t) => t.text)).toEqual(['cloud.db']);
    const [before, now] = [await view(FILES, 'v'), await view(after, 'v')];
    expect([before.nodeDetails['cloud.api']!.notation, now.nodeDetails['cloud.api']!.notation ?? null]).toEqual(['API', null]);
    expect(now.nodeDetails['cloud.db']!.notation).toBe('API');
    await expectValidViewWrite(mutator, FILES, editedLines(FILES, after, 'm.c4'));
  });

  it('Sizing set, clear and unrelated-patch retention', async () => {
    const { mutator, after } = patched('v', { index: 1 }, { kind: 'style', style: { color: 'amber', shape: 'cylinder', opacity: null } });
    expect(after['m.c4']).toBe(
      expected(
        "      sizing fixed\n      opacity: 40%;\n      color red\n      notation 'API'\n    }\n",
        "      sizing fixed\n      color amber\n      notation 'API'\n      shape cylinder\n    }\n",
      ),
    );
    expect(mutator.getView('v')!.rules[1]!.style).toEqual({ color: 'amber', shape: 'cylinder', sizing: 'fixed' });
    const [before, now] = [(await view(FILES, 'v')).nodeDetails['cloud.api']!, (await view(after, 'v')).nodeDetails['cloud.api']!];
    expect([before.color, before.style.opacity]).toEqual(['red', 40]);
    expect([now.color, now.shape, now.style.opacity === 40, now.style.sizing]).toEqual(['amber', 'cylinder', false, 'fixed']);
    await expectValidViewWrite(mutator, FILES);

    const address = { index: 1 };
    mutator.updateViewRule('v', address, { kind: 'style', style: { sizing: 'auto' } });
    const set = mutator.serialize();
    expect(set['m.c4']).toBe(after['m.c4']!.replace('sizing fixed', 'sizing auto'));
    expect(mutator.getView('v')!.rules[1]!.style).toEqual({ color: 'amber', shape: 'cylinder', sizing: 'auto' });
    expect((await view(set, 'v')).nodeDetails['cloud.api']?.style.sizing).toBe('auto');
    await expectValidLikeC4(set);

    mutator.updateViewRule('v', address, { kind: 'style', style: { sizing: null } });
    const cleared = mutator.serialize();
    expect(cleared['m.c4']).toBe(set['m.c4']!.replace('      sizing auto\r\n', ''));
    expect(mutator.getView('v')!.rules[1]!.style).toEqual({ color: 'amber', shape: 'cylinder' });
    expect((await view(cleared, 'v')).nodeDetails['cloud.api']).toMatchObject({ color: 'amber', shape: 'cylinder' });
    await expectValidLikeC4(cleared);
  });

  it('notation: replaced, and removed with null', async () => {
    const replaced = patched('v', { index: 1 }, { kind: 'style', notation: 'Service' });
    expect(replaced.after['m.c4']).toBe(expected("      notation 'API'\n", "      notation 'Service'\n"));
    expect((await view(replaced.after, 'v')).nodeDetails['cloud.api']!.notation).toBe('Service');
    await expectValidViewWrite(replaced.mutator, FILES);
    const removed = patched('v', { index: 1 }, { kind: 'style', notation: null });
    expect(removed.after['m.c4']).toBe(expected("      color red\n      notation 'API'\n", '      color red\n'));
    expect((await view(removed.after, 'v')).nodeDetails['cloud.api']!.notation ?? null).toBeNull();
    await expectValidViewWrite(removed.mutator, FILES);
  });

  it('removing the last style field leaves the braces, which LikeC4 accepts', async () => {
    const { mutator, after } = patched('v', { index: 6 }, { kind: 'style', style: { color: null } });
    expect(after['m.c4']).toBe(expected('    style cloud.db {\n      color red\n    }\n', '    style cloud.db {\n    }\n'));
    expect(mutator.getView('v')!.rules[6]!.style).toEqual({});
    await expectValidViewWrite(mutator, FILES);
  });

  it('a nested group: title and props replaced, a prop removed with null', async () => {
    const { mutator, after } = patched('v', { path: [2, 0] }, { kind: 'group', title: 'Renamed', color: null, border: 'dotted' });
    expect(after['m.c4']).toBe(
      expected("      group 'Inner' {\n        color green\n        include b\n", "      group 'Renamed' {\n        border dotted\n        include b\n"),
    );
    const [before, now] = [(await view(FILES, 'v')).groups[0]!.groups[0]!, (await view(after, 'v')).groups[0]!.groups[0]!];
    expect([before.title, before.color]).toEqual(['Inner', 'green']);
    expect([now.title, now.color === 'green', now.style.border, now.members]).toEqual(['Renamed', false, 'dotted', ['b']]);
    await expectValidViewWrite(mutator, FILES);
  });

  it('a group without a title gets one; title null on it changes nothing', async () => {
    const files = {
      'm.c4':
        'specification {\n  element e\n}\nmodel {\n  a = e\n  b = e\n}\n' +
        'views {\n  view v {\n    include *\n    group {\n      color red\n      include a\n    }\n  }\n}\n',
    };
    await expectValidLikeC4(files);
    const titled = LikeC4Mutator.fromFiles(files);
    expect(titled.updateViewRule('v', { index: 1 }, { kind: 'group', title: 'New' })).toEqual({ changedFiles: ['m.c4'] });
    expect(titled.serialize()['m.c4']).toBe(files['m.c4'].replace('    group {\n', "    group 'New' {\n"));
    expect((await view(titled.serialize(), 'v')).groups[0]!.title).toBe('New');
    await expectValidViewWrite(titled, files);
    const untitled = LikeC4Mutator.fromFiles(files);
    untitled.updateViewRule('v', { index: 1 }, { kind: 'group', title: null });
    expect(untitled.serialize()).toEqual(files);
  });

  it('a prop added to a group with several rules goes before its first rule', async () => {
    const files = {
      'm.c4':
        'specification {\n  element e\n}\nmodel {\n  a = e\n  b = e\n}\n' +
        "views {\n  view v {\n    group 'G' {\n      include a\n      include b\n    }\n  }\n}\n",
    };
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.updateViewRule('v', { path: [0] }, { kind: 'group', border: 'dotted' })).toEqual({ changedFiles: ['m.c4'] });
    expect(mutator.serialize()['m.c4']).toBe(files['m.c4'].replace("    group 'G' {\n", "    group 'G' {\n      border dotted\n"));
    const group = (await view(mutator.serialize(), 'v')).groups[0]!;
    expect([group.style.border, [...group.members].sort()]).toEqual(['dotted', ['a', 'b']]);
    await expectValidViewWrite(mutator, files);
  });

  it('a group prop replaced alone keeps the title', async () => {
    const { mutator, after } = patched('v', { index: 2 }, { kind: 'group', color: 'amber' });
    expect(after['m.c4']).toBe(expected("    group 'Outer' {\n      color red\n", "    group 'Outer' {\n      color amber\n"));
    const outer = (await view(after, 'v')).groups[0]!;
    expect([outer.title, outer.color]).toEqual(['Outer', 'amber']);
    await expectValidViewWrite(mutator, FILES);
  });

  it('a group title removed with null', async () => {
    const { mutator, after } = patched('v', { index: 2 }, { kind: 'group', title: null });
    expect(after['m.c4']).toBe(expected("    group 'Outer' {\n", '    group {\n'));
    expect(mutator.getView('v')!.rules[2]!.title).toBeUndefined();
    await expectValidViewWrite(mutator, FILES);
  });

  it('rank: value set, removed with null (LikeC4 then ranks same), targets replaced', async () => {
    const ranks = async (files: Record<string, string>) => (await view(files, 'v')).ranks.map((r) => [r.type, [...r.nodes].sort()]);
    expect(await ranks(FILES)).toEqual([['same', ['cloud.api', 'cloud.db']]]);
    const min = patched('v', { index: 3 }, { kind: 'rank', value: 'min' });
    expect(min.after['m.c4']).toBe(expected('    rank same {', '    rank min {'));
    expect(await ranks(min.after)).toEqual([['min', ['cloud.api', 'cloud.db']]]);
    await expectValidViewWrite(min.mutator, FILES);
    const none = patched('v', { index: 3 }, { kind: 'rank', value: null });
    expect(none.after['m.c4']).toBe(expected('    rank same {', '    rank {'));
    expect(none.mutator.getView('v')!.rules[3]!.value).toBeUndefined();
    expect(await ranks(none.after)).toEqual([['same', ['cloud.api', 'cloud.db']]]);
    await expectValidViewWrite(none.mutator, FILES);
    const targets = patched('v', { index: 3 }, { kind: 'rank', targets: 'cloud.db' });
    expect(targets.after['m.c4']).toBe(expected('    rank same { cloud.api, cloud.db }', '    rank same { cloud.db }'));
    expect(await ranks(targets.after)).toEqual([['same', ['cloud.db']]]);
    await expectValidViewWrite(targets.mutator, FILES, editedLines(FILES, targets.after, 'm.c4'));
  });

  it('includeAncestors: false → true brings the ancestors, true → false takes them away', async () => {
    expect((await view(FILES, 'd')).nodes).toEqual(['z.h.i']);
    const on = patched('d', { index: 1 }, { kind: 'includeAncestors', value: true });
    expect(on.after['m.c4']).toBe(expected('    includeAncestors false\n', '    includeAncestors true\n'));
    expect([...(await view(on.after, 'd')).nodes].sort()).toEqual(['z', 'z.h', 'z.h.i']);
    await expectValidViewWrite(on.mutator, FILES);
    on.mutator.updateViewRule('d', { index: 1 }, { kind: 'includeAncestors', value: false });
    expect(on.mutator.serialize()).toEqual(FILES);
    expect((await view(on.mutator.serialize(), 'd')).nodes).toEqual(['z.h.i']);
  });

  it('a global predicate name: the view computes with the new group, as if it were written inline', async () => {
    const { mutator, after } = patched('v', { index: 4 }, { kind: 'globalPredicate', name: 'g2' });
    expect(after['m.c4']).toBe(expected('    global predicate g1\n', '    global predicate g2\n'));
    const inline = { 'm.c4': expected('    global predicate g1\n', '    include c\n') };
    expect([...(await view(after, 'v')).nodes].sort()).toEqual([...(await view(inline, 'v')).nodes].sort());
    expect((await view(after, 'v')).nodes).toContain('c');
    await expectValidViewWrite(mutator, FILES, editedLines(FILES, after, 'm.c4'));
  });

  it('a global style name: the nodes take the new style', async () => {
    const { mutator, after } = patched('v', { index: 5 }, { kind: 'globalStyle', name: 's2' });
    expect(after['m.c4']).toBe(expected('    global style s1\n', '    global style s2\n'));
    expect([(await view(FILES, 'v')).nodeDetails['b']!.color, (await view(after, 'v')).nodeDetails['b']!.color]).toEqual(['amber', 'green']);
    await expectValidViewWrite(mutator, FILES, editedLines(FILES, after, 'm.c4'));
  });

  it('an explicit targets: undefined changes no targets, next to another style rule on the same target', async () => {
    const files = {
      'm.c4':
        'specification {\n  element e\n}\nmodel {\n  app = e {\n    api = e\n  }\n}\n' +
        'views {\n  view v {\n    include app.*\n    style app.api {\n      color green\n    }\n    style app.api {\n      shape cylinder\n    }\n  }\n}\n',
    };
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.updateViewRule('v', { index: 1 }, { kind: 'style', targets: undefined, style: { color: 'red' } })).toEqual({ changedFiles: ['m.c4'] });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(files['m.c4'].replace('      color green\n', '      color red\n'));
    expect((await view(after, 'v')).nodeDetails['app.api']!.color).toBe('red');
    await expectValidViewWrite(mutator, files, editedLines(files, after, 'm.c4'));
  });
});

/** BI: rejected on `field`, sources and reads unchanged. */
function expectRejected(mutator: LikeC4Mutator, field: string, write: () => unknown): void {
  const before = [mutator.serialize(), mutator.listViews(), mutator.listViewsBlocks(), mutator.getGlobals()];
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect([mutator.serialize(), mutator.listViews(), mutator.listViewsBlocks(), mutator.getGlobals()]).toEqual(before);
}

describe('rejected patches (row 24)', () => {
  const RS = {
    'm.c4': `specification {
  element e
}
model {
  cloud = e {
    api = e
    db = e
  }
}
global {
  predicateGroup pg {
    include cloud
  }
  predicateGroup pg2 {
    include cloud.api
  }
  dynamicPredicateGroup dg {
    include cloud
  }
  style s * {
    color red
  }
}
views {
  view v of cloud {
    include *, cloud.*
    rank same { cloud.api, cloud.db }
    rank { api, cloud.db }
    global predicate pg
    global style s
  }
}
`,
  };

  it('RS: a rank same patched to targets of two written parents, or a value-less rank patched to same', async () => {
    // P: LikeC4 reports both texts.
    for (const text of [RS['m.c4'].replace('rank same { cloud.api, cloud.db }', 'rank same { api, cloud.db }'), RS['m.c4'].replace('rank { api, cloud.db }', 'rank same { api, cloud.db }')]) {
      expect((await validateLikeC4({ 'm.c4': text })).some((m) => m.endsWith('All targets must have the same parent rank same'))).toBe(true);
    }
    const mutator = LikeC4Mutator.fromFiles(RS);
    expectRejected(mutator, 'patch.targets', () => mutator.updateViewRule('v', { index: 1 }, { kind: 'rank', targets: 'api, cloud.db' }));
    expectRejected(mutator, 'patch.value', () => mutator.updateViewRule('v', { index: 2 }, { kind: 'rank', value: 'same' }));
  });

  it('RS controls: targets with one written parent, and min on the value-less rank, are accepted', async () => {
    const mutator = LikeC4Mutator.fromFiles(RS);
    mutator.updateViewRule('v', { index: 1 }, { kind: 'rank', targets: 'cloud.db, cloud.api' });
    mutator.updateViewRule('v', { index: 2 }, { kind: 'rank', value: 'min' });
    expect(mutator.serialize()['m.c4']).toBe(
      RS['m.c4']!.replace('    rank same { cloud.api, cloud.db }\n', '    rank same { cloud.db, cloud.api }\n').replace('    rank { api, cloud.db }\n', '    rank min { api, cloud.db }\n'),
    );
    await expectValidViewWrite(mutator, RS, editedLines(RS, mutator.serialize(), 'm.c4'));
    // Removing the value of a rank that has none changes nothing.
    const none = LikeC4Mutator.fromFiles(RS);
    none.updateViewRule('v', { index: 2 }, { kind: 'rank', value: null });
    expect(none.serialize()).toEqual(RS);
  });

  it('GR: a global predicate patched to a dynamic group or an absent name, a global style to a predicate group', () => {
    const mutator = LikeC4Mutator.fromFiles(RS);
    expectRejected(mutator, 'patch.name', () => mutator.updateViewRule('v', { index: 3 }, { kind: 'globalPredicate', name: 'dg' }));
    expectRejected(mutator, 'patch.name', () => mutator.updateViewRule('v', { index: 3 }, { kind: 'globalPredicate', name: 'nope' }));
    expectRejected(mutator, 'patch.name', () => mutator.updateViewRule('v', { index: 4 }, { kind: 'globalStyle', name: 'pg' }));
  });

  it('GR control: another predicate group is accepted', async () => {
    const mutator = LikeC4Mutator.fromFiles(RS);
    mutator.updateViewRule('v', { index: 3 }, { kind: 'globalPredicate', name: 'pg2' });
    await expectValidViewWrite(mutator, RS, editedLines(RS, mutator.serialize(), 'm.c4'));
  });

  it.each([
    ['an include rule', { index: 0 }, { kind: 'style', notation: 'x' }, 'patch.kind'],
    ['a patch of another kind', { index: 1 }, { kind: 'style', notation: 'x' }, 'patch.kind'],
    ['a field of another kind', { index: 4 }, { kind: 'globalStyle', name: 's', rank: 'x' }, 'patch.rank'],
    ['an include patch of an include rule', { index: 0 }, { kind: 'include', expression: 'cloud' }, 'patch.kind'],
    ['a patch that is null', { index: 1 }, null, 'patch'],
    ['a patch that is a string', { index: 1 }, 'x', 'patch'],
    ['a patch that is undefined', { index: 1 }, undefined, 'patch'],
  ])('rejects %s on %s', (_, address, patch, field) => {
    const mutator = LikeC4Mutator.fromFiles(RS);
    expectRejected(mutator, field, () => mutator.updateViewRule('v', address, patch as unknown as ViewRulePatch));
  });

  it.each([
    ['a bad color', { kind: 'style', style: { color: 'nocolor' } }, 'patch.style.color'],
    ['explicit ordinary notation with a line break', { kind: 'style', notation: { txt: 'a\nb' } }, 'patch.notation'],
    ['a target that does not resolve', { kind: 'style', targets: 'nothing' }, 'patch.targets'],
    ['an invalid sizing keyword', { kind: 'style', style: { sizing: 'elastic' } }, 'patch.style.sizing'],
    ['null targets', { kind: 'style', targets: null }, 'patch.targets'],
    ['a style that is not an object', { kind: 'style', style: 'red' }, 'patch.style'],
    ['a null style', { kind: 'style', style: null }, 'patch.style'],
  ])('style patches: %s → %s', (_, patch, field) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, field, () => mutator.updateViewRule('v', { index: 1 }, patch as unknown as ViewRulePatch));
  });

  it('group and rank patches with invalid values', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    // A group title may hold a line break (lc4m-64 US-6): the patch is accepted and the literal is written as given.
    const titled = LikeC4Mutator.fromFiles(FILES);
    expect(titled.updateViewRule('v', { index: 2 }, { kind: 'group', title: 'a\nb' })).toEqual({ changedFiles: ['m.c4'] });
    expect(titled.serialize()['m.c4']).toContain("'a\nb'");
    expectRejected(mutator, 'patch.opacity', () => mutator.updateViewRule('v', { index: 2 }, { kind: 'group', opacity: '200%' }));
    expectRejected(mutator, 'patch.value', () => mutator.updateViewRule('v', { index: 3 }, { kind: 'rank', value: 'top' as never }));
    expectRejected(mutator, 'patch.title', () => mutator.updateViewRule('v', { index: 2 }, { kind: 'group', title: 42 as never }));
    expectRejected(mutator, 'patch.color', () => mutator.updateViewRule('v', { index: 2 }, { kind: 'group', color: 42 as never }));
    expectRejected(mutator, 'patch.border', () => mutator.updateViewRule('v', { index: 2 }, { kind: 'group', border: 42 as never }));
    expectRejected(mutator, 'patch.opacity', () => mutator.updateViewRule('v', { index: 2 }, { kind: 'group', opacity: 42 as never }));
    expectRejected(mutator, 'patch.targets', () => mutator.updateViewRule('v', { index: 3 }, { kind: 'rank', targets: null as never }));
    expectRejected(mutator, 'patch.targets', () => mutator.updateViewRule('v', { index: 3 }, { kind: 'rank', targets: 'nothing' }));
    expectRejected(mutator, 'patch.value', () => mutator.updateViewRule('d', { index: 1 }, { kind: 'includeAncestors', value: 'yes' as never }));
  });

  it('an unknown id, the generated id of an unnamed view, an address out of range', async () => {
    const mutator = LikeC4Mutator.fromFiles(RS);
    const patch: ViewRulePatch = { kind: 'rank', value: 'min' };
    expectRejected(mutator, 'id', () => mutator.updateViewRule('nope', { index: 1 }, patch));
    const unnamed = { 'm.c4': `${RS['m.c4']}views {\n  view of cloud {\n    rank min { cloud.api, cloud.db }\n  }\n}\n` };
    const id = (await parsedViews(unnamed)).find((p) => !p.named)!.view.id;
    const withUnnamed = LikeC4Mutator.fromFiles(unnamed);
    expectRejected(withUnnamed, 'id', () => withUnnamed.updateViewRule(id, { index: 0 }, patch));
    expectRejected(mutator, 'address.path', () => mutator.updateViewRule('v', { path: [1, 0] }, patch));
    expectRejected(mutator, 'address.path', () => mutator.updateViewRule('v', { path: [9] }, patch));
  });

  describe('a write into a file with a syntax error is refused naming a field', () => {
    const BROKEN = {
      'm.c4':
        'specification {\n  element e\n}\nmodel {\n  app = e\n}\n' +
        'global {\n  style s app {\n    color red\n  }\n  style t app {\n    color green\n  }\n}\n' +
        "views 'F' {\n  style app {\n    color blue\n  }\n  global style s\n" +
        '  view v {\n    include app\n    style app {\n      color red\n    }\n    global style s\n    autoLayout TopBottom\n  }\n}\n' +
        "model {\n  x = e 'unclosed\n}\n",
    };
    const BLOCK = { file: 'm.c4', index: 0 };

    // The field the refusal names, matched by the prefix each method documents.
    it.each([
      ['updateViewRule of style targets', (m: LikeC4Mutator) => m.updateViewRule('v', { index: 1 }, { kind: 'style', targets: 'app' }), /^patch/],
      ['updateViewRule of a style notation', (m: LikeC4Mutator) => m.updateViewRule('v', { index: 1 }, { kind: 'style', notation: 'n' }), /^patch/],
      ['updateViewRule of a global style name', (m: LikeC4Mutator) => m.updateViewRule('v', { index: 2 }, { kind: 'globalStyle', name: 't' }), /^patch/],
      ['moveViewRule', (m: LikeC4Mutator) => m.moveViewRule('v', { index: 0 }, [2]), /^to$/],
      ['updateViewsBlock of the folder', (m: LikeC4Mutator) => m.updateViewsBlock(BLOCK, { folder: 'G' }), /^folder$/],
      ['updateViewsBlockStyle of style targets', (m: LikeC4Mutator) => m.updateViewsBlockStyle(BLOCK, { index: 0 }, { kind: 'style', targets: 'app' }), /^patch/],
      ['updateViewsBlockStyle of a style field', (m: LikeC4Mutator) => m.updateViewsBlockStyle(BLOCK, { index: 0 }, { kind: 'style', style: { color: 'green' } }), /^patch/],
      ['updateViewsBlockStyle of a global style name', (m: LikeC4Mutator) => m.updateViewsBlockStyle(BLOCK, { index: 1 }, { kind: 'globalStyle', name: 't' }), /^patch/],
      ['removeViewsBlockStyle', (m: LikeC4Mutator) => m.removeViewsBlockStyle(BLOCK, { index: 0 }), /^address$/],
      ['updateGlobalStyle of targets', (m: LikeC4Mutator) => m.updateGlobalStyle('s', { targets: 'app' }), /^patch/],
      ['updateGlobalStyle of a notation', (m: LikeC4Mutator) => m.updateGlobalStyle('s', { notation: 'n' }), /^patch/],
    ] as const)('%s', (_, write, field) => {
      const mutator = LikeC4Mutator.fromFiles(BROKEN);
      expect(mutator.getView('v')).not.toBeNull();
      const before = [mutator.serialize(), mutator.listViews(), mutator.listViewsBlocks(), mutator.getGlobals()];
      let error: unknown;
      try {
        write(mutator);
      } catch (err) {
        error = err;
      }
      expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
      expect((error as InvalidWriteError).field).toMatch(field);
      expect([mutator.serialize(), mutator.listViews(), mutator.listViewsBlocks(), mutator.getGlobals()]).toEqual(before);
    });
  });
});

describe('a patch on an input with an unrelated LikeC4 error (row 64)', () => {
  it('merges a style field, introducing no error', async () => {
    const root = join(import.meta.dirname, '..', 'fixtures', 'views-catalog');
    const files = {
      ...Object.fromEntries(readdirSync(root).sort().map((f) => [f, readFileSync(join(root, f), 'utf8')])),
      'broken.c4': 'model {\n  x -> ghost\n}\n',
    };
    expect((await validateLikeC4(files)).some((m) => m.startsWith('broken.c4'))).toBe(true);
    const mutator = LikeC4Mutator.fromFiles(files);
    const index = mutator.getView('shopView')!.rules.findIndex((r) => r.kind === 'style');
    mutator.updateViewRule('shopView', { index }, { kind: 'style', style: { shape: 'cylinder' } });
    const from = '    style shop.orders {\n      color brand\n    }\n';
    expect(files['views.c4']!.split(from)).toHaveLength(2);
    expect(mutator.serialize()['views.c4']).toBe(files['views.c4']!.replace(from, '    style shop.orders {\n      color brand\n      shape cylinder\n    }\n'));
    await expectViewWriteOnInvalidInput(mutator, files);
  });
});
