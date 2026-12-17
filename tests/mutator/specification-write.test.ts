/**
 * Writes of the specification (lc4m-15.30 US-6; FR-021, D33, D62, D67,
 * D94, D100, D107, D114; rows 109–115 of the test matrix): `addKind` for
 * the three kind types, `updateKind` and `addTag`, their file choice and
 * their rejections.
 *
 * Expected values come from LikeC4: the effective defaults of elements,
 * relationships and deployment nodes of a written kind are what its model
 * builder computes for the written files (with the elements, relationships
 * and nodes that use the kind added by the test to the library's output),
 * and the expected texts are the inputs with literal edits.
 *
 * Abbreviations of the matrix: AWB (the accepted-write bundle), BI (an
 * `InvalidWriteError` on the named field, sources and reads unchanged), REL
 * (`error.related` equals a literal list), P (a precondition asserted first).
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { C4Parser } from '../../src/parser/parser.js';
import {
  buildLikeC4Model,
  expectAcceptedWrite,
  expectAgreesWithLikeC4,
  expectDeploymentNodesAgreeWithLikeC4,
  expectRelationshipsAgreeWithLikeC4,
  expectValidLikeC4,
  validateLikeC4,
} from '../helpers/likec4-model.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const oldKindLink = "link: https://kind.example 'Old';";

it.each([
  { layout: 'compact', before: ' ' + oldKindLink + ' ', after: '\r\n  ', tags: [] },
  { layout: 'compact with a tag reference', before: ' #watched ' + oldKindLink + ' ', after: '\r\n    #watched\r\n  ', tags: ['watched'] },
  { layout: 'multiline', before: '\r\n    #watched\r\n    ' + oldKindLink + ' ', after: '\r\n    #watched\r\n    ', tags: ['watched'] },
  { layout: 'compact with a standalone comment', before: ' ' + oldKindLink + '\r\n \t   ', after: '\r\n \t   ', tags: [] },
])('preserves the physical line comment when appending kind links ($layout)', SLOW, async ({ before, after, tags }) => {
  const file = 'app/model.c4';
  const head = 'specification {\r\n  tag watched\r\n  element ordinary\r\n  element edited {';
  const comment = '// preserve exactly \t \n';
  const tail = '  }\r\n}\r\nmodel { consumer = edited control = ordinary }\r\n';
  const input = head + before + comment + tail;
  const mutator = (await LikeC4Workspace.fromFiles({
    rootName: 'workspace',
    configs: { 'app/likec4.config.json': '{"name":"app"}' },
    files: { [file]: input },
  })).bind('app');
  expect(mutator.getElement('consumer')?.tags ?? []).toEqual(tags);
  expect(mutator.updateKind('element', 'edited', { links: [{ url: 'https://kind.example', label: 'New' }] }))
    .toEqual({ changedFiles: [file] });

  const edited = mutator.serialize();
  expect(edited[file]).toBe(head + after + comment + "    link: https://kind.example 'New';\r\n" + tail);
  expect(mutator.getElement('consumer')?.tags ?? []).toEqual(tags);
  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  expect(native.elements.consumer?.links?.map(({ url, title }) => ({ url, title })))
    .toEqual([{ url: 'https://kind.example', title: 'New' }]);
  expect(native.elements.control?.links ?? []).toEqual([]);
});

it.each([
  { type: 'element', use: 'model { a = edited b = control }\r\n' },
  { type: 'deploymentNode', use: 'model { a = control }\r\ndeployment { prod = edited }\r\n' },
  { type: 'relationship', use: 'model { a = control b = control a -[edited]-> b }\r\n' },
] as const)('appends $type kind links while keeping the old comment before the next property', SLOW, async ({ type, use }) => {
  const head = "specification {\r\n  element control { link: https://foreign.example 'Foreign'; }\r\n"
    + '  ' + type + ' edited {\r\n';
  const tail = '  }\r\n}\r\n' + use;
  const old = "    technology 'Old' link: https://first.example 'A' // keep LF\n"
    + "    description 'Following'\r\n    link https://second.example 'B';\r\n";
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': head + old + tail });
  expect(mutator.updateKind(type, 'edited', {
    technology: 'New',
    links: [
      { url: 'https://second.example', label: 'B' },
      { url: 'https://first.example', label: 'A' },
      { url: 'https://foreign.example', label: 'Foreign' },
    ],
  })).toEqual({ changedFiles: ['model.c4'] });
  const middle = "    technology 'New'\r\n    // keep LF\n    description 'Following'\r\n";
  const edited = mutator.serialize();
  expect(edited['model.c4']).toBe(head + middle + "    link https://second.example 'B';\r\n"
    + "    link: https://first.example 'A'\r\n    link https://foreign.example 'Foreign'\r\n" + tail);
  const actual = await buildLikeC4Model(edited);
  expect(actual.errors).toEqual([]);
  const affected = type === 'element' ? actual.elements.a
    : type === 'relationship' ? actual.relations[0] : actual.deployments.elements.prod;
  expect(affected?.technology).toBe('New');
  expect(affected?.links?.map(({ url, title }) => [url, title])).toEqual([
    ['https://second.example', 'B'], ['https://first.example', 'A'], ['https://foreign.example', 'Foreign'],
  ]);
  expect(mutator.updateKind(type, 'edited', { links: [] })).toEqual({ changedFiles: ['model.c4'] });
  expect(mutator.serialize()['model.c4']).toBe(head + middle + tail);
});

it.each([
  {
    layout: 'on the field’s own line',
    before: "    technology 'Old' // keep LF\n",
    patch: { technology: null },
    appended: '',
    links: [],
  },
  {
    layout: 'shared with the old link',
    before: `    technology 'Old' ${oldKindLink} // keep LF\n`,
    patch: { technology: null, links: [{ url: 'https://kind.example', label: 'New' }] },
    appended: "    link: https://kind.example 'New';\r\n",
    links: [{ url: 'https://kind.example', title: 'New' }],
  },
])('keeps the original LF comment when removing a kind field $layout', SLOW, async ({ before, patch, appended, links }) => {
  const head = 'specification {\r\n  element edited {\r\n';
  const following = "    description 'Following'\r\n";
  const tail = '  }\r\n}\r\nmodel { consumer = edited }';
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': head + before + following + tail });
  expect(mutator.updateKind('element', 'edited', patch)).toEqual({ changedFiles: ['model.c4'] });

  const edited = mutator.serialize();
  expect(edited['model.c4']).toBe(head + '    // keep LF\n' + following + appended + tail);
  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  expect(native.elements.consumer).toMatchObject({ description: { txt: 'Following' } });
  expect(native.elements.consumer?.technology ?? undefined).toBeUndefined();
  expect(native.elements.consumer?.links?.map(({ url, title }) => ({ url, title })) ?? []).toEqual(links);
});

it.each([
  { order: 'description before link', body: "description 'Old'   link https://kind.example 'Old'" },
  { order: 'link before description', body: "link https://kind.example 'Old'   description 'Old'" },
])('clears both defaults in a compact kind with $order', SLOW, async ({ body }) => {
  const head = 'specification { element edited {';
  const tail = '} }\nmodel { consumer = edited }\n';
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': head + ' ' + body + tail });
  expect(mutator.updateKind('element', 'edited', { description: null, links: [] }))
    .toEqual({ changedFiles: ['model.c4'] });
  const edited = mutator.serialize();
  expect(edited['model.c4']).toBe(head + '  ' + tail);
  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  expect(native.elements.consumer).toBeDefined();
  expect(native.elements.consumer?.description ?? undefined).toBeUndefined();
  expect(native.elements.consumer?.links ?? []).toEqual([]);
});

it('keeps a multiline kind style when removing technology beside a link with an LF comment', SLOW, async () => {
  const head = 'specification {\r\n  element edited {\r\n    style {\r\n      color red\r\n';
  const tail = '  }\r\n}\r\nmodel { consumer = edited }';
  const before = { 'model.c4': head + `}technology 'Old'   ${oldKindLink} // keep LF\n` + tail };
  await expectValidLikeC4(before);
  const mutator = LikeC4Mutator.fromFiles(before);
  expect(mutator.updateKind('element', 'edited', {
    technology: null, links: [{ url: 'https://kind.example', label: 'New' }],
  })).toEqual({ changedFiles: ['model.c4'] });
  const edited = mutator.serialize();
  expect(edited['model.c4']).toBe(head + "}\r\n// keep LF\n    link: https://kind.example 'New';\r\n" + tail);
  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  expect(native.elements.consumer?.style?.color).toBe('red');
  expect(native.elements.consumer?.technology ?? undefined).toBeUndefined();
  expect(native.elements.consumer?.links?.map(({ url, title }) => ({ url, title })))
    .toEqual([{ url: 'https://kind.example', title: 'New' }]);
});

it.each([
  {
    layout: 'an unmodified property and no comment',
    before: ` description 'Following'   ${oldKindLink} }\r\n`,
    kept: "    description 'Following'\r\n",
    technology: undefined,
    description: { txt: 'Following' },
  },
  {
    layout: 'a trailing LF comment followed by another property',
    before: ` technology 'Old' ${oldKindLink} // keep LF\n    description 'Following'\r\n  }\r\n`,
    kept: "    technology 'New'\r\n  // keep LF\n    description 'Following'\r\n",
    technology: 'New',
    description: { txt: 'Following' },
  },
  {
    layout: 'a final standalone LF comment without trailing spaces',
    before: ` technology 'Old' ${oldKindLink}\r\n    // keep LF\n  }\r\n`,
    kept: "    technology 'New'\r\n    // keep LF\n",
    technology: 'New',
    description: undefined,
  },
  {
    layout: 'a final comment on the opening line',
    before: ` technology 'Old' ${oldKindLink} // keep LF\n  }\r\n`,
    kept: "    technology 'New'\r\n  // keep LF\n",
    technology: 'New',
    description: undefined,
  },
])('replaces links in a compact kind with $layout', SLOW, async ({ before, kept, technology, description }) => {
  const head = 'specification {\r\n  element edited {';
  const tail = '}\r\nmodel { consumer = edited }\r\n';
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': head + before + tail });
  expect(mutator.updateKind('element', 'edited', { technology, links: [{ url: 'https://kind.example', label: 'New' }] }))
    .toEqual({ changedFiles: ['model.c4'] });
  const edited = mutator.serialize();
  expect(edited['model.c4']).toBe(head + '\r\n' + kept + "    link: https://kind.example 'New';\r\n  }\r\n" + tail);

  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  expect(native.elements.consumer?.links?.map(({ url, title }) => ({ url, title })))
    .toEqual([{ url: 'https://kind.example', title: 'New' }]);
  expect(native.elements.consumer?.technology ?? undefined).toBe(technology);
  expect(native.elements.consumer?.description ?? undefined).toEqual(description);
});

it('Custom palette declaration lifecycle', SLOW, async () => {
  const files = {
    'a.c4': 'specification {\n  element service\n  color neighbour #112233\n}\n',
    'z.c4': "// pilotPaint remains in this comment\nmodel { a = service 'pilotPaint' }\n",
  };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.addColor('pilotPaint', '#a1b2c3', { file: 'z.c4' })).toEqual({ changedFiles: ['z.c4'] });
  expect(m.addColor('accentInk', '#987', {})).toEqual({ changedFiles: ['a.c4'] });
  const added = m.serialize();
  const color = () => m.getSpecification()!.colors.find(({ name }) => name === 'pilotPaint');
  for (const [name, value, file] of [['pilotPaint', '#a1b2c3', 'z.c4'], ['accentInk', '#987', 'a.c4']] as const) {
    const detail = m.getSpecification()!.colors.find((entry) => entry.name === name)!;
    expect(detail).toMatchObject({ name, value, file });
    expect(added[file].slice(detail.sourceRange.offset, detail.sourceRange.end)).toBe(`color ${name} ${value}`);
  }
  const modelAt = async (source: Files, referenceLiteral: string) => {
    const model = await buildLikeC4Model(source);
    const reference = await buildLikeC4Model({ 's.c4': `specification { color pilotPaint ${referenceLiteral} }` });
    expect(model.errors).toEqual([]);
    expect(reference.errors).toEqual([]);
    const known = reference.specification.customColors.pilotPaint;
    expect(known).toBeDefined();
    const current = model.specification.customColors.pilotPaint;
    expect(current).toEqual(known);
    return current;
  };
  const before = await modelAt(added, '#a1b2c3');
  const changed = 'rgba(24, 96, 160, 50%)';
  const offset = color()!.sourceRange.offset;
  expect(m.updateColor('pilotPaint', changed)).toEqual({ changedFiles: ['z.c4'] });
  const updated = m.serialize();
  expect(updated['z.c4']).toBe(added['z.c4'].replace('#a1b2c3', changed));
  expect(color()).toMatchObject({ value: changed, sourceRange: { offset } });
  expect(updated['z.c4'].slice(offset, color()!.sourceRange.end)).toBe(`color pilotPaint ${changed}`);
  const after = await modelAt(updated, 'rgba(24,96,160,0.5)');
  expect(after).not.toEqual(before);
  const declaration = `  color pilotPaint ${changed}`;
  const comment = '// Keep the palette note.';
  expect(updated['z.c4']).toContain(declaration + '\n');
  const removal = LikeC4Mutator.fromFiles({
    ...updated,
    'z.c4': updated['z.c4'].replace(declaration + '\n', `${declaration}  ${comment}\n`),
  });
  expect(removal.removeColor('pilotPaint')).toEqual({ changedFiles: ['z.c4'] });
  expect(removal.getSpecification()!.colors.find(({ name }) => name === 'pilotPaint')).toBeUndefined();
  const removed = removal.serialize();
  expect(removed).toEqual({ ...updated, 'z.c4': updated['z.c4'].replace(declaration + '\n', `  ${comment}\n`) });
  const result = await buildLikeC4Model(removed);
  expect(result.errors).toEqual([]);
  expect(Object.keys(result.specification.customColors).sort()).toEqual(['accentInk', 'neighbour']);
});

it('Tag color alternatives and computed fallback', SLOW, async () => {
  const prefix = 'specification { color brand rgb(18, 52, 86) tag neighbour';
  const added = LikeC4Mutator.fromFiles({ 's.c4': `${prefix} }` });
  added.addTag('core', { color: 'amber' });
  const comment = '// Keep the tag note.';
  const m = LikeC4Mutator.fromFiles({
    's.c4': added.serialize()['s.c4']!.replace('tag core { color amber }', `tag core {\n    color amber  ${comment}\n  }`),
  });
  const stages = [
    ['amber', 'themeColor', 'amber'],
    ['rgba(18, 52, 86, 50%)', 'color', 'rgba(18,52,86,0.5)'],
    ['blue', 'themeColor', 'blue'],
    ['brand', 'customColor', 'brand'],
  ] as const;
  const astTag = () => new C4Parser().parse(m.serialize()['s.c4']!).ast.specifications[0].tags[1];
  const publicTag = () => m.getSpecification()!.tagDetails.find(({ name }) => name === 'core');
  for (const [index, [written, branch, expected]] of stages.entries()) {
    if (index !== 0) expect(m.updateTag('core', { color: written })).toEqual({ changedFiles: ['s.c4'] });
    const node = astTag();
    expect(['color', 'themeColor', 'customColor'].filter((key) => node[key] !== undefined)).toEqual([branch]);
    const astValue = branch === 'color' ? node.color.$cstNode.text : branch === 'customColor' ? node.customColor.$refText : node.themeColor;
    expect(astValue).toBe(written);
    expect(publicTag()).toMatchObject({ name: 'core', file: 's.c4', color: written });
    const computed = await buildLikeC4Model(m.serialize());
    expect(computed.errors).toEqual([]);
    expect(computed.specification.tags.core).toEqual({ color: expected });
  }
  const beforeClear = m.serialize()['s.c4']!;
  const colorLine = `    color brand  ${comment}\n`;
  expect(beforeClear).toContain(colorLine);
  expect(m.updateTag('core', { color: null })).toEqual({ changedFiles: ['s.c4'] });
  const cleared = { 's.c4': beforeClear.replace(colorLine, `    ${comment}\n`) };
  expect(m.serialize()).toEqual(cleared);
  expect(m.updateTag('core', { color: null })).toEqual({ changedFiles: [] });
  expect(m.serialize()).toEqual(cleared);
  expect(['color', 'themeColor', 'customColor'].filter((key) => astTag()[key] !== undefined)).toEqual([]);
  expect(publicTag()).toMatchObject({ name: 'core', file: 's.c4' });
  expect(publicTag()?.color).toBeUndefined();
  const computed = await buildLikeC4Model(m.serialize());
  const equivalent = await buildLikeC4Model({ 's.c4': `${prefix} tag core }` });
  expect(computed.errors).toEqual([]);
  expect(equivalent.errors).toEqual([]);
  expect(computed.specification.tags.core).toBeDefined();
  expect(computed.specification.tags).toEqual(equivalent.specification.tags);
  expect(computed.specification.tags.core?.color).not.toBe('brand');
});

it('Complete palette literal validation', SLOW, async () => {
  const m = LikeC4Mutator.fromFiles({ 's.c4': 'specification { tag core }\n' });
  const valid = [
    ['agent', '#abc'], ['fixed', '#a1b2c3'], ['eightDigit', '#a1b2c3dd'], ['converted', '#00123'],
    ['channels', 'rgb(0,255,1)'], ['transparentInk', 'rgba(1,2,3,0)'], ['opaqueInk', 'rgba(1,2,3,1)'],
    ['noAlpha', 'rgba(1,2,3,0%)'], ['allAlpha', 'rgba(1,2,3,100%)'],
  ] as const;
  for (const [name, value] of valid) m.addColor(name, value);
  expect(m.getSpecification()!.colors.map(({ name, value }) => [name, value])).toEqual(valid);
  const built = await buildLikeC4Model(m.serialize());
  expect(built.errors).toEqual([]);
  expect(Object.keys(built.specification.customColors).sort()).toEqual(valid.map(([name]) => name).sort());
  const converted = new C4Parser().parse(m.serialize()['s.c4']!).ast.specifications[0].colors[3].color;
  expect(converted).toMatchObject({ $type: 'HexColor', hex: 123 });
  const canonical = await buildLikeC4Model({ 's.c4': 'specification { color converted #123 }' });
  expect(canonical.errors).toEqual([]);
  expect(built.specification.customColors.converted).toEqual(canonical.specification.customColors.converted);
  for (const invalid of ['two names', 'color', '#name', 'candidate // comment', 'candidate\ncolor next']) {
    expectRejected(m, () => m.addColor(invalid, '#abc'), 'name');
  }
  for (const invalid of [
    '#abcd', '#0012', '#ggg', '#gabcde', '#abcdeg', 'rgb(-1,2,3)', 'rgb(1,256,3)', 'rgb(1,2,256)',
    'rgba(1,2,3,-0.1)', 'rgba(1,2,3,1.01)', 'rgba(1,2,3,-1%)', 'rgba(1,2,3,101%)',
    'rgb(1,2)', 'rgba(1,2,3,1,0)', 'rgb(1,/* hidden */2,3)', '#abc // comment',
    '#abc extra', '#abc\n  color injected #def',
  ]) {
    expectRejected(m, () => m.addColor('newInk', invalid), 'value');
    expectRejected(m, () => m.updateColor('agent', invalid), 'value');
  }
  const numeric = 123456 as unknown as string;
  expectRejected(m, () => m.addColor('newInk', numeric), 'value');
  expectRejected(m, () => m.updateTag('core', { color: numeric }), 'color');
});

it('Duplicate, inherited-key and unknown palette names', SLOW, async () => {
  const spec = 'specification {\n  tag core\n  color brand #abc\n}\n';
  const patch = '  tag core\n  color brand #def\n';
  for (const crossFile of [false, true]) {
    const m = LikeC4Mutator.fromFiles(crossFile
      ? { 'a.c4': spec, 'b.c4': `specification {\n${patch}}\n` }
      : { 'a.c4': spec.replace('}', `${patch}}`) });
    const tagLocations = [
      { file: 'a.c4', line: 2, column: 7, construct: 'tag-declaration' },
      { file: crossFile ? 'b.c4' : 'a.c4', line: crossFile ? 2 : 4, column: 7, construct: 'tag-declaration' },
    ];
    const colorLocations = [
      { file: 'a.c4', line: 3, column: 9, construct: 'color-declaration' },
      { file: crossFile ? 'b.c4' : 'a.c4', line: crossFile ? 3 : 5, column: 9, construct: 'color-declaration' },
    ];
    for (const write of [() => m.addTag('core'), () => m.updateTag('core', { color: 'blue' }), () => m.removeTag('core')]) {
      expect(expectRejected(m, write, 'name').related).toEqual(tagLocations);
    }
    for (const write of [() => m.addColor('brand', '#fed'), () => m.updateColor('brand', '#fed'), () => m.removeColor('brand')]) {
      expect(expectRejected(m, write, 'name').related).toEqual(colorLocations);
    }
  }
  const m = LikeC4Mutator.fromFiles({ 's.c4': 'specification { tag core color constructor #abc color brand #456 element service }\n' });
  expectRejected(m, () => m.addColor('constructor', '#abc'), 'name');
  expectRejected(m, () => m.updateColor('constructor', '#def'), 'name');
  expectRejected(m, () => m.updateTag('core', { color: 'constructor' }), 'color');
  expectRejected(m, () => m.updateKind('element', 'service', { style: { color: 'constructor' } }), 'style.color');
  expectRejected(m, () => m.updateTag('core', { color: 'missingInk' }), 'color');
  expect(m.removeColor('constructor')).toEqual({ changedFiles: ['s.c4'] });
  expect(m.updateTag('core', { color: 'brand' })).toEqual({ changedFiles: ['s.c4'] });
  const computed = await buildLikeC4Model(m.serialize());
  expect(computed.errors).toEqual([]);
  expect(computed.specification.tags.core).toEqual({ color: 'brand' });
});

it('Color removal reports typed references', SLOW, async () => {
  const files = {
    's.c4': `specification {
  color guardPaint #a1b2c3
  tag core { color guardPaint }
  element service { style { color guardPaint iconColor guardPaint } }
  relationship calls { color guardPaint }
  deploymentNode host { style { color guardPaint iconColor guardPaint } }
}\n`,
    'm.c4': `model {
  a = service { style { color guardPaint iconColor guardPaint } }
  b = service
  a -[calls]-> b { style { color guardPaint } }
}
deployment {
  host prod { style { color guardPaint iconColor guardPaint } }
}\n`,
    'v.c4': `views {
  style a { color guardPaint iconColor guardPaint }
  view landscape {
    include a with { color guardPaint iconColor guardPaint }
    group 'Services' {
      color guardPaint
      include b
    }
    style b { color guardPaint iconColor guardPaint }
  }
  dynamic view flowView {
    a -> b 'Step' { color guardPaint }
    style a { color guardPaint iconColor guardPaint }
    loop {
      a -> b 'Loop' { color guardPaint }
    }
  }
  deployment view placement {
    include prod
    style prod { color guardPaint iconColor guardPaint }
  }
}\n`,
    'g.c4': `global {
  predicateGroup hostFilter {
    include a with { color guardPaint iconColor guardPaint }
  }
  style highlighted a { color guardPaint iconColor guardPaint }
  styleGroup contained {
    style b { color guardPaint iconColor guardPaint }
  }
}\n`,
  };
  await expectValidLikeC4(files);
  const m = LikeC4Mutator.fromFiles(files);
  const expected = Object.entries(files).flatMap(([file, body]) => body.split('\n').flatMap((line, index) =>
    /^\s*color guardPaint #/.test(line) ? [] : [...line.matchAll(/\b(color|iconColor) guardPaint\b/g)].map((match) => ({
      file,
      line: index + 1,
      column: match.index + match[1]!.length + 2,
      construct: match[1] === 'iconColor' ? 'icon-color-reference' : 'color-reference',
    })),
  ));
  expect(expected).toHaveLength(30);
  expect(expectRejected(m, () => m.removeColor('guardPaint'), 'name').related).toEqual(expected);
});

it('Unreliable palette reference scan', SLOW, async () => {
  const files = {
    's.c4': 'specification { element service color brand #abc }\n',
    'm.c4': 'model {\n  §\n  a = service\n}\n',
  };
  const m = LikeC4Mutator.fromFiles(files);
  const error = expectRejected(m, () => m.removeColor('brand'), 'name');
  expect(error.related).toContainEqual({ ...at(files, 'm.c4', '§'), construct: 'syntax-diagnostic' });
  const control = LikeC4Mutator.fromFiles({ ...files, 'm.c4': files['m.c4'].replace('  §\n', '') });
  expect(control.removeColor('brand')).toEqual({ changedFiles: ['s.c4'] });
  expect(control.getSpecification()?.colors).toEqual([]);
  await expectValidLikeC4(control.serialize());
});

/** `text` with each `[from, to]` replaced; every `from` must occur in it exactly once. */
function replaced(text: string, replacements: ReadonlyArray<readonly [string, string]>): string {
  return replacements.reduce((current, [from, to]) => {
    if (current.split(from).length !== 2) throw new Error(`test input: '${from}' not found once`);
    return current.replace(from, to);
  }, text);
}

/** Every read the mutator offers, for BI. */
function reads(mutator: LikeC4Mutator): string {
  return JSON.stringify([mutator.getSpecification(), mutator.listElements(), mutator.getRelationships(), mutator.listDeploymentNodes()]);
}

/** BI: `write` throws an `InvalidWriteError` on `field`; the sources and the reads are unchanged. */
function expectRejected(mutator: LikeC4Mutator, write: () => unknown, field: string): InvalidWriteError {
  const sources = mutator.serialize();
  const before = reads(mutator);
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(mutator.serialize()).toEqual(sources);
  expect(reads(mutator)).toBe(before);
  return error as InvalidWriteError;
}

/** `{ file, line, column }` of the first `needle` in `files[file]` (1-based), from the test's own input. */
function at(files: Files, file: string, needle: string): { file: string; line: number; column: number } {
  const text = files[file]!;
  const offset = text.indexOf(needle);
  if (offset < 0) throw new Error(`test input: '${needle}' not found in ${file}`);
  const before = text.slice(0, offset);
  return { file, line: before.split('\n').length, column: offset - (before.lastIndexOf('\n') + 1) + 1 };
}

const SPEC = `specification {
  element system
  relationship uses
  deploymentNode vm
  tag core
  tag edge
}
`;

const MODEL = `model {
  a = system 'A'
  b = system 'B'
}
`;

/** The library's effective values of every element, relationship and deployment node of `files`, compared with LikeC4. */
async function expectReadsAgree(files: Files): Promise<void> {
  const mutator = LikeC4Mutator.fromFiles(files);
  const elements = mutator.listElements();
  expect(elements.length).toBeGreaterThan(0);
  for (const element of elements) await expectAgreesWithLikeC4(files, element.fqn, element);
  await expectRelationshipsAgreeWithLikeC4(files, mutator.getRelationships());
  await expectDeploymentNodesAgreeWithLikeC4(files, mutator.listDeploymentNodes());
}

describe('addKind and addTag (row 109)', () => {
  it('adds the three kind types with every default and a tag; elements, relationships and nodes of them read as LikeC4 computes', SLOW, async () => {
    const before: Files = { 'm.c4': SPEC + MODEL };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.addTag('fresh');
    const all = { description: 'The kind', technology: 'Go', tags: ['core', 'fresh'], links: [{ url: 'https://example.com/kind', label: 'Kind' }] };
    mutator.addKind('element', 'service', { title: 'Service', summary: 'Serves', ...all });
    mutator.addKind('relationship', 'calls', { title: 'Calls', ...all });
    mutator.addKind('deploymentNode', 'pod', { title: 'Pod', summary: 'Runs', ...all });
    const after = mutator.serialize();
    await expectAcceptedWrite(before, after);

    // The test uses the new kinds: an element, a relationship and a node of each.
    const used: Files = {
      'm.c4': replaced(after['m.c4']!, [
        ["  b = system 'B'\n", "  b = system 'B'\n  api = service\n  a -[calls]-> b\n"],
      ]) + 'deployment {\n  pod p\n}\n',
    };
    await expectValidLikeC4(used);
    await expectReadsAgree(used);
    const model = await buildLikeC4Model(used);
    expect(model.elements['api']?.title).toBe('Service');
    // The defaults reach the elements, relationships and nodes of each kind (reads agree with LikeC4 above).
    const reread = LikeC4Mutator.fromFiles(used);
    const link = [{ url: 'https://example.com/kind', label: 'Kind' }];
    expect(reread.getElement('api')).toMatchObject({ title: 'Service', summary: 'Serves', description: 'The kind', technology: 'Go', tags: ['core', 'fresh'], links: link });
    expect(reread.getRelationships()[0]).toMatchObject({ title: 'Calls', description: 'The kind', technology: 'Go', tags: ['core', 'fresh'], links: link });
    expect(reread.getDeploymentNode('p')).toMatchObject({ title: 'Pod', summary: 'Runs', description: 'The kind', technology: 'Go', tags: ['core', 'fresh'], links: link });
  });
});

describe('updateKind (row 110)', () => {
  const STYLED = `specification {
  element service {
    #core
    title 'Old title'
    summary 'Old summary'
    technology 'Node'
    link https://example.com/old 'Old'
    notation 'A service'
    style {
      shape rectangle
      color red
    }
  }
  relationship calls {
    title 'Calls'
    description 'Old description'
    color amber
    line dotted
  }
  deploymentNode pod {
    style {
      color green
    }
  }
  tag core
  tag edge
}
model {
  a = service
  b = service
  a -[calls]-> b
}
deployment {
  pod p
}
`;
  it.each([
    [
      'replaces strings, removes one with null, and replaces tags and links of an element kind',
      'element',
      'service',
      { title: 'New title', summary: null, description: 'New description', tags: ['edge'], links: [{ url: 'https://example.com/new' }] },
    ],
    ['replaces and removes the strings of a relationship kind', 'relationship', 'calls', { description: null, technology: 'HTTP' }],
    ['gives a body to a deployment node kind without strings', 'deploymentNode', 'pod', { title: 'Pod', tags: ['core'] }],
  ] as const)('%s', SLOW, async (_, type, name, patch) => {
    const before: Files = { 'm.c4': STYLED };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    expect(mutator.updateKind(type, name, patch)).toEqual({ changedFiles: ['m.c4'] });
    const after = mutator.serialize();
    // Style, notation, colors and the line style are kept byte for byte.
    for (const kept of ["    notation 'A service'\n", '    style {\n      shape rectangle\n      color red\n    }\n', '    color amber\n    line dotted\n', '    style {\n      color green\n    }\n']) {
      expect(after['m.c4']).toContain(kept);
    }
    await expectAcceptedWrite(before, after);
    await expectReadsAgree(after);
  });

  it('writes the tags and title of a deployment node kind into its body, read by its nodes', SLOW, async () => {
    const mutator = LikeC4Mutator.fromFiles({ 'm.c4': STYLED });
    mutator.updateKind('deploymentNode', 'pod', { title: 'Pod', tags: ['core'] });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(STYLED.replace('  deploymentNode pod {\n    style {\n      color green\n    }\n  }\n',
      "  deploymentNode pod {\n    #core\n    style {\n      color green\n    }\n    title 'Pod'\n  }\n"));
    expect(LikeC4Mutator.fromFiles(after).getDeploymentNode('p')?.tags).toEqual(['core']);
    await expectReadsAgree(after);
  });
});

describe('file choice (row 111)', () => {
  const FILES: Files = {
    'a.c4': `${SPEC}${MODEL}`,
    'b.c4': `model {\n  c = system 'C'\n}\n`,
    'c.c4': `specification {\n  element extra\n}\n`,
  };
  it('P: two specification blocks in one file give the INV-2 warning (spike 04)', async () => {
    const twoBlocks = { 'a.c4': `${SPEC}specification {\n  tag other\n}\n${MODEL}` };
    expect((await buildLikeC4Model(twoBlocks)).diagnostics.some((d) => d.includes('Prefer one specification per document'))).toBe(true);
  });
  it.each([
    ['a chosen file with a block: its block', { file: 'c.c4' }, { 'c.c4': "specification {\n  element extra\n  tag fresh\n}\n" }],
    ['a chosen file without one: a new block', { file: 'b.c4' }, { 'b.c4': "model {\n  c = system 'C'\n}\n\nspecification {\n  tag fresh\n}\n" }],
    ['no file: the first file in document order with a block', {}, { 'a.c4': replaced(FILES['a.c4']!, [['  tag edge\n', '  tag edge\n  tag fresh\n']]) }],
  ] as const)('writes into %s', SLOW, async (_, opts, changed) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.addTag('fresh', opts);
    const after = mutator.serialize();
    expect(after).toEqual({ ...FILES, ...changed });
    await expectAcceptedWrite(FILES, after);
  });
  it('writes a new kind into a new block of a chosen file without one', SLOW, async () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expect(mutator.addKind('element', 'fresh', { file: 'b.c4' })).toEqual({ changedFiles: ['b.c4'] });
    const after = mutator.serialize();
    expect(after).toEqual({ ...FILES, 'b.c4': "model {\n  c = system 'C'\n}\n\nspecification {\n  element fresh\n}\n" });
    await expectAcceptedWrite(FILES, after);
  });
  it('uses LikeC4 document order, not the load order, for the default file', SLOW, async () => {
    // Loaded as views10, views2: LikeC4 orders views2 first.
    const files: Files = {
      'views10.c4': `specification {\n  element late\n}\n`,
      'views2.c4': `specification {\n  element early\n}\nmodel {\n  x = early\n}\n`,
    };
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.addKind('element', 'fresh');
    const after = mutator.serialize();
    expect(after).toEqual({ ...files, 'views2.c4': replaced(files['views2.c4']!, [['  element early\n', '  element early\n  element fresh\n']]) });
    await expectAcceptedWrite(files, after);
  });
});

describe('reserved names (row 112)', () => {
  it.each([
    ['an element kind', 'element'],
    ['a relationship kind', 'relationship'],
    ['a deployment node kind', 'deploymentNode'],
  ] as const)('rejects self as %s, which LikeC4 rejects as a reserved word', async (_, type) => {
    // P: LikeC4 reports the declaration when written by hand.
    expect(await validateLikeC4({ 'm.c4': replaced(SPEC + MODEL, [['  tag core\n', `  ${type} self\n  tag core\n`]]) })).not.toEqual([]);
    const mutator = LikeC4Mutator.fromFiles({ 'm.c4': SPEC + MODEL });
    expectRejected(mutator, () => mutator.addKind(type, 'self'), 'name');
  });
  it('accepts self as a tag, which LikeC4 accepts', SLOW, async () => {
    const before: Files = { 'm.c4': SPEC + MODEL };
    // P: LikeC4 accepts the tag when written by hand.
    await expectValidLikeC4({ 'm.c4': replaced(SPEC + MODEL, [['  tag core\n', '  tag self\n  tag core\n']]) });
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.addTag('self');
    await expectAcceptedWrite(before, mutator.serialize());
  });
});

describe('names (row 112)', () => {
  it('accepts the element kind `model` and rejects `view` (D67)', SLOW, async () => {
    const before: Files = { 'm.c4': SPEC + MODEL };
    const mutator = LikeC4Mutator.fromFiles(before);
    expectRejected(mutator, () => mutator.addKind('element', 'view'), 'name');
    mutator.addKind('element', 'model');
    await expectAcceptedWrite(before, mutator.serialize());
  });
  it.each([
    ['an element kind named like a deployment node kind', 'element', 'vm'],
    ['a deployment node kind named like an element kind', 'deploymentNode', 'system'],
    ['a relationship kind named like an element kind', 'relationship', 'system'],
    ['an element kind named like a tag', 'element', 'core'],
  ] as const)('accepts %s', SLOW, async (_, type, name) => {
    const before: Files = { 'm.c4': SPEC + MODEL };
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.addKind(type, name);
    await expectAcceptedWrite(before, mutator.serialize());
  });
  it('accepts a tag named like a kind', SLOW, async () => {
    const before: Files = { 'm.c4': SPEC + MODEL };
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.addTag('system');
    await expectAcceptedWrite(before, mutator.serialize());
  });
});

describe('rejections (row 113)', () => {
  const FILES: Files = {
    'a.c4': SPEC + MODEL,
    'b.c4': `specification {\n  element twice\n  element twice\n}\n`,
  };
  it.each([
    ['a same-type duplicate in another file', (m: LikeC4Mutator) => m.addKind('element', 'twice'), 'name'],
    ['a tag declared already', (m: LikeC4Mutator) => m.addTag('core'), 'name'],
    ['summary on a relationship kind', (m: LikeC4Mutator) => m.addKind('relationship', 'calls', { summary: 'x' }), 'summary'],
    ['summary in an update of a relationship kind', (m: LikeC4Mutator) => m.updateKind('relationship', 'uses', { summary: 'x' }), 'summary'],
    ['an undeclared tag', (m: LikeC4Mutator) => m.addKind('element', 'service', { tags: ['nope'] }), 'tags[0]'],
    ['an update of an undeclared kind', (m: LikeC4Mutator) => m.updateKind('element', 'nope', { title: 'x' }), 'name'],
    ['an update of a kind declared twice (D94)', (m: LikeC4Mutator) => m.updateKind('element', 'twice', { title: 'x' }), 'name'],
    ['an empty update', (m: LikeC4Mutator) => m.updateKind('element', 'system', {}), 'patch'],
    ['a file that is not loaded', (m: LikeC4Mutator) => m.addKind('element', 'service', { file: 'z.c4' }), 'file'],
    ['an unknown kind type', (m: LikeC4Mutator) => m.addKind('node' as 'element', 'service'), 'type'],
    ['an unknown kind type in an update', (m: LikeC4Mutator) => m.updateKind('node' as 'element', 'system', { title: 'x' }), 'type'],
    ['an invalid link', (m: LikeC4Mutator) => m.addKind('element', 'service', { links: [{ url: 'not a url' }] }), 'links[0].url'],
    ['an undeclared tag in an update', (m: LikeC4Mutator) => m.updateKind('element', 'system', { tags: ['nope'] }), 'tags[0]'],
    ['an invalid link in an update', (m: LikeC4Mutator) => m.updateKind('element', 'system', { links: [{ url: 'not a url' }] }), 'links[0].url'],
  ] as const)('rejects %s', (_, write, field) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, () => write(mutator), field);
  });
});

describe('a relationship kind title and extend blocks (row 114)', () => {
  const FILES = (kindTitle: string, extendTitle: string): Files => ({
    'm.c4': `specification {
  element system
  relationship calls${kindTitle}
  tag core
}
model {
  a = system 'A'
  b = system 'B'
  a -[calls]-> b
}
`,
    'e.c4': `model {
  extend a -[calls]-> b${extendTitle} {
    #core
  }
}
`,
  });
  it.each([
    ['setting a title detaches a block matched by the empty title', FILES('', ''), 'Calls'],
    ['changing the title detaches the block matched by it', FILES(" {\n    title 'Calls'\n  }", " 'Calls'"), 'Invokes'],
    ['removing the title detaches the block matched by it', FILES(" {\n    title 'Calls'\n  }", " 'Calls'"), null],
    ['setting a title attaches a block written with it', FILES('', " 'Calls'"), 'Calls'],
    ['removing the title attaches a block written without one', FILES(" {\n    title 'Calls'\n  }", ''), null],
  ] as const)('rejects %s, listing the block', async (_, files, title) => {
    const mutator = LikeC4Mutator.fromFiles(files);
    const error = expectRejected(mutator, () => mutator.updateKind('relationship', 'calls', { title }), 'title');
    expect(error.related).toEqual([{ ...at(files, 'e.c4', 'extend a'), construct: 'extend-block' }]);
  });
  it('accepts a title change when no extend block is affected', SLOW, async () => {
    const files: Files = { 'm.c4': FILES('', '')['m.c4']! };
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.updateKind('relationship', 'calls', { title: 'Calls' });
    const after = mutator.serialize();
    await expectAcceptedWrite(files, after);
    expect(after['m.c4']).toContain("  relationship calls {\n    title 'Calls'\n  }\n");
    const reread = LikeC4Mutator.fromFiles(after);
    await expectRelationshipsAgreeWithLikeC4(after, reread.getRelationships());
    expect(reread.getRelationships()[0]?.title).toBe('Calls');
  });
  it('accepts a title change when the blocks belong to titled relationships or another kind', SLOW, async () => {
    const files: Files = {
      'm.c4': `specification {
  element system
  relationship calls
  relationship uses
  tag core
}
model {
  a = system 'A'
  b = system 'B'
  c = system 'C'
  a -[calls]-> b
  a -[calls]-> c 'Own'
  b -[uses]-> c
}
`,
      'e.c4': "model {\n  extend a -[calls]-> c 'Own' {\n    #core\n  }\n  extend b -[uses]-> c {\n    #core\n  }\n}\n",
    };
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.updateKind('relationship', 'calls', { title: 'Calls' });
    const after = mutator.serialize();
    await expectAcceptedWrite(files, after);
    await expectRelationshipsAgreeWithLikeC4(after, LikeC4Mutator.fromFiles(after).getRelationships());
  });
  it('accepts an element kind title change next to a block of a relationship kind of the same name', SLOW, async () => {
    const files: Files = {
      'm.c4': "specification {\n  element system\n  element calls\n  relationship calls\n  tag core\n}\nmodel {\n  a = system 'A'\n  b = system 'B'\n  a -[calls]-> b\n}\n",
      'e.c4': 'model {\n  extend a -[calls]-> b {\n    #core\n  }\n}\n',
    };
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.updateKind('element', 'calls', { title: 'X' });
    await expectAcceptedWrite(files, mutator.serialize());
  });
  it('accepts a title change next to an unresolved relationship of the kind and a block with its written endpoints', () => {
    const files: Files = {
      'm.c4': "specification {\n  element system\n  relationship calls\n  tag core\n}\nmodel {\n  a = system 'A'\n  a -[calls]-> ghost\n  extend a -[calls]-> ghost {\n    #core\n  }\n}\n",
    };
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.updateKind('relationship', 'calls', { title: 'Calls' })).toEqual({ changedFiles: ['m.c4'] });
  });
});

describe('kind and tag names at unmodelled places (row 115)', () => {
  const FILES: Files = {
    'm.c4': `specification {
  element system
}
model {
  fresh = system 'Fresh'
  other = system 'Other'
}
global {
  predicateGroup g {
    include fresh
  }
}
views {
  dynamic view d {
    fresh -> other
    opt {
      fresh -> other
    }
  }
}
`,
  };
  it.each([
    ['an element kind', (m: LikeC4Mutator) => m.addKind('element', 'fresh')],
    ['a tag', (m: LikeC4Mutator) => m.addTag('fresh')],
  ] as const)('accepts %s named like a bare identifier in an opaque block and a global predicate (D107)', SLOW, async (_, write) => {
    await expectValidLikeC4(FILES);
    const mutator = LikeC4Mutator.fromFiles(FILES);
    write(mutator);
    await expectAcceptedWrite(FILES, mutator.serialize());
  });
});

describe('names the grammar would read as another name (row 112)', () => {
  it.each([
    ['an element kind with a comment', (m: LikeC4Mutator) => m.addKind('element', 'svc // note')],
    ['an element kind with a trailing space', (m: LikeC4Mutator) => m.addKind('element', 'svc ')],
    ['an element kind with a body', (m: LikeC4Mutator) => m.addKind('element', 'svc {}')],
    ['a tag with a comment', (m: LikeC4Mutator) => m.addTag('hot // x')],
    ['a tag with a line comment and more', (m: LikeC4Mutator) => m.addTag('x // c')],
  ] as const)('rejects %s on name', (_, write) => {
    const mutator = LikeC4Mutator.fromFiles({ 'm.c4': SPEC + MODEL });
    expectRejected(mutator, () => write(mutator), 'name');
  });
});

describe('an edit the file would not parse after (row 113)', () => {
  // The only specification is in a file with a stray closing brace.
  const BROKEN: Files = { 'm.c4': `${SPEC}${MODEL}}\n` };
  it.each([
    ['addKind', (m: LikeC4Mutator) => m.addKind('element', 'fresh')],
    ['updateKind', (m: LikeC4Mutator) => m.updateKind('element', 'system', { title: 'X' })],
    ['addTag', (m: LikeC4Mutator) => m.addTag('fresh')],
  ] as const)('refuses %s on name', (_, write) => {
    const mutator = LikeC4Mutator.fromFiles(BROKEN);
    // P: the loaded file does not parse.
    expect(mutator.validate().length).toBeGreaterThan(0);
    expectRejected(mutator, () => write(mutator), 'name');
  });
});

describe('what updateKind writes (row 110)', () => {
  const KIND = `specification {
  element service {
    #core
    title 'Old title'
    summary 'Old summary'
    technology 'Node'
    link https://example.com/old 'Old'
    notation 'A service'
    style {
      shape rectangle
    }
  }
  relationship uses
  deploymentNode pod {
    title 'Old pod'
  }
  tag core
  tag edge
}
model {
  a = service
}
deployment {
  pod p
}
`;
  /** The declaration of the element kind in `text`. */
  const serviceKind = (text: string): string => text.slice(text.indexOf('  element service {'), text.indexOf('  relationship uses'));

  it('replaces each element kind string once, removes summary and replaces tags and links', SLOW, async () => {
    const before: Files = { 'm.c4': KIND };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.updateKind('element', 'service', {
      title: 'New title',
      summary: null,
      description: 'New description',
      tags: ['edge'],
      links: [{ url: 'https://example.com/new' }],
    });
    const after = mutator.serialize();
    const block = serviceKind(after['m.c4']!);
    expect(block.split("title 'New title'").length - 1).toBe(1);
    expect(block).not.toContain('Old title');
    expect(block).not.toContain('summary');
    expect(block.split("description 'New description'").length - 1).toBe(1);
    expect(block).toContain('#edge');
    expect(block).not.toContain('#core');
    expect(block).toContain('link https://example.com/new\n');
    expect(block).not.toContain('https://example.com/old');
    expect(block).toContain("    technology 'Node'\n    ");
    expect(block).toContain("    notation 'A service'\n    style {\n      shape rectangle\n    }\n");
    await expectAcceptedWrite(before, after);
    await expectReadsAgree(after);
  });

  it('replaces a deployment node kind title in place', SLOW, async () => {
    const before: Files = { 'm.c4': KIND };
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.updateKind('deploymentNode', 'pod', { title: 'Pod' });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(replaced(KIND, [["    title 'Old pod'\n", "    title 'Pod'\n"]]));
    await expectAcceptedWrite(before, after);
  });

  it('writes several tags on one line', SLOW, async () => {
    const before: Files = { 'm.c4': KIND };
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.updateKind('element', 'service', { tags: ['core', 'edge'] });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(replaced(KIND, [['    #core\n', '    #core #edge\n']]));
    await expectAcceptedWrite(before, after);
  });

  it('removes the tags line with tags: [] and leaves no blank line', SLOW, async () => {
    const before: Files = { 'm.c4': KIND };
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.updateKind('element', 'service', { tags: [] });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(replaced(KIND, [['    #core\n', '']]));
    await expectAcceptedWrite(before, after);
  });

  it('gives a kind without a body one with tags and links', SLOW, async () => {
    const before: Files = { 'm.c4': KIND };
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.updateKind('relationship', 'uses', { tags: ['core'], links: [{ url: 'https://example.com/uses', label: 'Uses' }] });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(replaced(KIND, [['  relationship uses\n', "  relationship uses {\n    #core\n    link https://example.com/uses 'Uses'\n  }\n"]]));
    await expectAcceptedWrite(before, after);

    const inline = { 'm.c4': KIND.replace('  relationship uses\n', "  relationship uses { title 'Existing' }\n") };
    const inlineMutator = LikeC4Mutator.fromFiles(inline);
    inlineMutator.updateKind('relationship', 'uses', {
      description: 'New description',
      links: [{ url: 'https://example.com/uses', label: 'Uses' }],
    });
    const expanded = {
      'm.c4': KIND.replace('  relationship uses\n', [
        '  relationship uses {',
        "    title 'Existing'",
        "    description 'New description'",
        "    link https://example.com/uses 'Uses'",
        '  }',
        '',
      ].join('\n')),
    };
    expect(inlineMutator.serialize()).toEqual(expanded);
    await expectAcceptedWrite(inline, expanded);
  });
});
