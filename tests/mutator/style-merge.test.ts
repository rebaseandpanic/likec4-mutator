/**
 * `updateElement({ style })` and `updateRelationship({ style })` merge the
 * patch into the existing `style { }` block in place (lc4m-15.27, part C
 * item 2): a patched field gets its new value where it is written, a field
 * the block lacks is added to it, and everything else — other fields,
 * comments, separators, indentation — keeps its text.  The merged style is
 * the one LikeC4's model builder computes from the result.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, type ElementStylePatch, type RelationshipStylePatch } from '../../src/index.js';
import { buildLikeC4Model, computedViews, expectValidLikeC4 } from '../helpers/likec4-model.js';

const SPEC = `specification {
  element service
}
`;

it('Element and deployment body sizing', { timeout: 60_000 }, async () => {
  const m = LikeC4Mutator.fromFiles({
    'm.c4': 'specification { element service deploymentNode env }\nmodel { }\n',
  });
  m.addElement(null, { name: 'app', kind: 'service', style: { sizing: 'fixed' } });
  m.addDeploymentNode(null, { name: 'prod', kind: 'env', style: { sizing: 'fixed' } });
  m.addDeploymentInstance('prod', { name: 'appInstance', element: 'app', style: { sizing: 'fixed' } });
  m.addView({ id: 'v', type: 'element', includes: ['app'] });
  m.addViewRule('v', { kind: 'style', targets: 'app', style: { sizing: 'auto' } });

  async function assertSizing(sizing: 'fixed' | 'auto') {
    const files = m.serialize();
    expect(files['m.c4']!.match(new RegExp(`\\bsizing ${sizing}\\b`, 'g'))).toHaveLength(sizing === 'auto' ? 4 : 3);
    const model = await buildLikeC4Model(files);
    expect(model.errors).toEqual([]);
    expect(m.getElement('app')?.ownStyle?.sizing).toBe(sizing);
    expect(m.getDeploymentNode('prod')?.style?.sizing).toBe(sizing);
    expect(m.getDeploymentInstance('prod.appInstance')?.style?.sizing).toBe(sizing);
    expect(model.elements.app?.style?.sizing).toBe(sizing);
    expect(model.deployments.elements.prod?.style?.sizing).toBe(sizing);
    expect(model.deployments.elements['prod.appInstance']?.style?.sizing).toBe(sizing);
    expect((await computedViews(files)).v?.nodeDetails.app?.style.sizing).toBe('auto');
  }

  await assertSizing('fixed');
  m.updateElement('app', { style: { sizing: 'auto' } });
  m.updateDeploymentNode('prod', { style: { sizing: 'auto' } });
  m.updateDeploymentInstance('prod.appInstance', { style: { sizing: 'auto' } });
  await assertSizing('auto');
  m.updateElement('app', { style: { shape: 'cylinder' } });
  m.updateDeploymentNode('prod', { style: { border: 'dashed' } });
  m.updateDeploymentInstance('prod.appInstance', { style: { color: 'amber' } });
  await assertSizing('auto');

  const invalid = { sizing: 'elastic' as never };
  const before = m.serialize();
  for (const write of [
    () => m.addElement(null, { kind: 'service', name: 'bad', style: invalid }),
    () => m.addDeploymentNode(null, { kind: 'env', name: 'bad', style: invalid }),
    () => m.addDeploymentInstance('prod', { name: 'bad', element: 'app', style: invalid }),
    () => m.updateElement('app', { style: invalid }),
    () => m.updateDeploymentNode('prod', { style: invalid }),
    () => m.updateDeploymentInstance('prod.appInstance', { style: invalid }),
  ]) {
    expect(write).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'style.sizing' }));
    expect(m.serialize()).toEqual(before);
  }
});

function lines(text: string): string[] {
  return text.split('\n');
}

/** The lines from the one starting with `first` through the next line that is exactly `last`. */
function block(text: string, first: string, last: string): string[] {
  const all = lines(text);
  const from = all.findIndex((l) => l.startsWith(first));
  expect(from).toBeGreaterThanOrEqual(0);
  const to = all.findIndex((l, i) => i > from && l === last);
  expect(to).toBeGreaterThan(from);
  return all.slice(from, to + 1);
}

async function computedStyle(files: Record<string, string>): Promise<{
  element: unknown;
  relation: Record<string, unknown> | undefined;
}> {
  const model = await buildLikeC4Model(files);
  expect(model.errors).toEqual([]);
  const element = (model.elements['a'] as { style?: unknown } | undefined)?.style;
  const [rel] = model.relations as unknown as Array<Record<string, unknown>>;
  return {
    element,
    relation: rel && { line: rel['line'], color: rel['color'], head: rel['head'], tail: rel['tail'] },
  };
}

describe('updateElement({ style }) merges into the block in place', () => {
  it('keeps comments, untouched fields and separators; rewrites patched values; adds missing fields', async () => {
    const model = `model {
  a = service {
    metadata { k 'v' }
    style {
      // brand colour, see the design guide
      color: red;
      shape cylinder // storage
      opacity 40%
    }
  }
}
`;
    const m = LikeC4Mutator.fromFiles({ 'spec.c4': SPEC, 'model.c4': model });
    m.updateElement('a', { style: { color: 'blue', border: 'dashed' } });
    const files = m.serialize();
    await expectValidLikeC4(files);
    expect(block(files['model.c4']!, '  a = service {', '  }')).toEqual([
      '  a = service {',
      "    metadata { k 'v' }",
      '    style {',
      '      // brand colour, see the design guide',
      '      color: blue;',
      '      shape cylinder // storage',
      '      opacity 40%',
      '      border dashed',
      '    }',
      '  }',
    ]);
    expect((await computedStyle(files)).element).toEqual({
      color: 'blue',
      shape: 'cylinder',
      opacity: 40,
      border: 'dashed',
    });
  });

  it('rewrites every declaration of a patched field (the last one is what LikeC4 reads)', async () => {
    const model = `model {
  a = service {
    style {
      color red
      color green
    }
  }
}
`;
    const m = LikeC4Mutator.fromFiles({ 'spec.c4': SPEC, 'model.c4': model });
    m.updateElement('a', { style: { color: 'amber' } });
    const files = m.serialize();
    await expectValidLikeC4(files);
    expect(block(files['model.c4']!, '    style {', '    }')).toEqual([
      '    style {',
      '      color amber',
      '      color amber',
      '    }',
    ]);
    expect((await computedStyle(files)).element).toEqual({ color: 'amber' });
  });

  it('adds a field to a one-line block on its line', async () => {
    const model = `model {\n  a = service {\n    style { color red }\n  }\n}\n`;
    const m = LikeC4Mutator.fromFiles({ 'spec.c4': SPEC, 'model.c4': model });
    m.updateElement('a', { style: { shape: 'cylinder', multiple: true } });
    const files = m.serialize();
    await expectValidLikeC4(files);
    expect(lines(files['model.c4']!)).toContain('    style { color red shape cylinder multiple true }');
    expect((await computedStyle(files)).element).toEqual({ color: 'red', shape: 'cylinder', multiple: true });
  });
});

describe('updateRelationship({ style }) merges into the block in place', () => {
  it('keeps comments and untouched fields; rewrites patched values; adds missing fields', async () => {
    const model = `model {
  a = service
  b = service
  a -> b {
    style {
      // dashed: asynchronous
      line dashed
      head diamond
    }
  }
}
`;
    const m = LikeC4Mutator.fromFiles({ 'spec.c4': SPEC, 'model.c4': model });
    m.updateRelationship({ source: 'a', target: 'b' }, { style: { head: 'vee', color: 'red' } });
    const files = m.serialize();
    await expectValidLikeC4(files);
    expect(block(files['model.c4']!, '  a -> b {', '  }')).toEqual([
      '  a -> b {',
      '    style {',
      '      // dashed: asynchronous',
      '      line dashed',
      '      head vee',
      '      color red',
      '    }',
      '  }',
    ]);
    expect((await computedStyle(files)).relation).toEqual({
      line: 'dashed',
      color: 'red',
      head: 'vee',
      tail: undefined,
    });
  });
});

const clearSpec = `specification {
  element service { style { color green; opacity 72%; multiple true; icon tech:go } }
  deploymentNode zone { style { color green; opacity 72%; multiple true; icon tech:go } }
  relationship calls { color green; line solid; head diamond }
}
`;
const logicalEndpoints = { source: 'a', target: 'b' };
const source = { id: 'west' };
const target = { id: 'east' };

const elementTargets = [
  {
    name: 'element',
    declaration: (body: string) => `model { service parent extend parent { service child ${body} } }`,
    update: (m: LikeC4Mutator, style: ElementStylePatch) => m.updateElement('parent.child', { style }),
    report: (m: LikeC4Mutator) => m.getElement('parent.child')?.style,
    native: (m: Awaited<ReturnType<typeof buildLikeC4Model>>) => m.elements['parent.child']?.style,
  },
  {
    name: 'deployment node',
    declaration: (body: string) => `deployment { zone west zone east ${body} }`,
    update: (m: LikeC4Mutator, style: ElementStylePatch) => m.updateDeploymentNode('east', { style }),
    report: (m: LikeC4Mutator) => m.getDeploymentNode('east')?.style,
    native: (m: Awaited<ReturnType<typeof buildLikeC4Model>>) => m.deployments.effectiveStyles.east,
  },
  {
    name: 'deployment instance',
    declaration: (body: string) => `model { service a } deployment { zone west extend west { a = instanceOf a ${body} } }`,
    update: (m: LikeC4Mutator, style: ElementStylePatch) => m.updateDeploymentInstance('west.a', { style }),
    report: (m: LikeC4Mutator) => m.getDeploymentInstance('west.a')?.style,
    native: (m: Awaited<ReturnType<typeof buildLikeC4Model>>) => m.deployments.effectiveStyles['west.a'],
  },
];

const relationTargets = [
  {
    name: 'logical relationship',
    declaration: (body: string, arrow = '-[calls]->') => `model { service a service b a ${arrow} b ${body} }`,
    update: (m: LikeC4Mutator, style: RelationshipStylePatch) => m.updateRelationship(logicalEndpoints, { style }),
    report: (m: LikeC4Mutator) => m.getRelationships()[0],
    native: (m: Awaited<ReturnType<typeof buildLikeC4Model>>) => m.relations[0],
  },
  {
    name: 'deployment relationship',
    declaration: (body: string, arrow = '-[calls]->') => `deployment { zone west zone east west ${arrow} east ${body} }`,
    update: (m: LikeC4Mutator, style: RelationshipStylePatch) => m.updateDeploymentRelationship({ source, target }, { style }),
    report: (m: LikeC4Mutator) => m.listDeploymentRelationships()[0],
    native: (m: Awaited<ReturnType<typeof buildLikeC4Model>>) => m.deployments.relations[0],
  },
];

it.each(elementTargets)('TC-040 mixes set, clear and omitted style fields for $name', async surface => {
  const later = 'style { color red; opacity 99%; }';
  const before = clearSpec + surface.declaration(`{ style { color amber; color blue; multiple true; opacity 67%; icon tech:go; shape cylinder; } ${later} }`);
  const mutator = LikeC4Mutator.fromFiles({ 'm.c4': before });
  expect(surface.update(mutator, { color: null, multiple: false, opacity: '0%', icon: 'none' })).toEqual({ changedFiles: ['m.c4'] });
  expect(mutator.serialize()['m.c4']).toBe(before.replace('color amber; color blue; ', '')
    .replace('multiple true; opacity 67%; icon tech:go;', 'multiple false; opacity 0%; icon none;'));
  expect(surface.report(mutator)).toMatchObject({ color: 'green', shape: 'cylinder', multiple: false, opacity: '0%', icon: 'none' });
  const native = await buildLikeC4Model(mutator.serialize());
  expect(native.errors).toEqual([]);
  expect(surface.native(native)).toMatchObject({ color: 'green', shape: 'cylinder', multiple: false, opacity: 0, icon: 'none' });
});

const colorSurfaces = [
  ...elementTargets,
  ...relationTargets.map(surface => ({ ...surface, report: (m: LikeC4Mutator) => surface.report(m)?.style })),
];

function styleRevision(mutator: LikeC4Mutator) {
  const icon = mutator.getLibraryIcon('tech:style-marker');
  if (icon?.kind !== 'custom') throw new Error('Expected the source revision witness');
  return icon.address.revision;
}

it.each(colorSurfaces)('TC-041 keeps an empty style only when needed for $name', async surface => {
  const marker = '\nlikec4lib { icons { tech:style-marker } }\n';
  for (const [body, expected] of [
    ['{ style { color blue } style { color red; } }', /\{ style \{\s*\} style \{ color red; \} \}/],
    ['{ style { /* shade */ color blue } }', /\{ style \{ \/\* shade \*\/\s*\} \}/],
    ['{\n  style { color blue } // outside style\n}', /\{\s*\/\/ outside style\n\}/],
  ] as const) {
    const mutator = LikeC4Mutator.fromFiles({ 'm.c4': clearSpec + surface.declaration(body) + marker });
    expect(surface.update(mutator, { color: null })).toEqual({ changedFiles: ['m.c4'] });
    const files = mutator.serialize();
    expect(files['m.c4']?.slice(clearSpec.length)).toMatch(expected);
    expect(files['m.c4']?.slice(clearSpec.length)).not.toContain('color blue');
    if (body.includes('// outside style')) {
      expect(files['m.c4']).toBe(clearSpec + surface.declaration('{\n  // outside style\n}') + marker);
    }
    expect(surface.report(mutator)?.color).toBe('green');
    if (body.includes('color red')) {
      const native = await buildLikeC4Model(files);
      expect(native.errors).toEqual([]);
      expect(surface.native(native)?.color).toBe('green');
    }
    const revision = styleRevision(mutator);
    expect(surface.update(mutator, { color: null })).toEqual({ changedFiles: [] });
    expect(mutator.serialize()).toEqual(files);
    expect(styleRevision(mutator)).toEqual(revision);
  }
  const ordinaryBody = "{\n  description 'Unchanged'\n}";
  for (const [body, withColor] of [
    ['', undefined],
    ['{ style {} }', '{ style { color blue } }'],
    [ordinaryBody, "{\n  description 'Unchanged'\n  style {\n    color blue\n  }\n}"],
  ] as const) {
    const before = { 'm.c4': clearSpec + surface.declaration(body) + marker };
    const absent = LikeC4Mutator.fromFiles(before);
    const revision = styleRevision(absent);
    expect(surface.update(absent, { color: null })).toEqual({ changedFiles: [] });
    expect(absent.serialize()).toEqual(before);
    expect(styleRevision(absent)).toEqual(revision);
    if (withColor !== undefined) {
      expect(surface.update(absent, { color: 'blue' })).toEqual({ changedFiles: ['m.c4'] });
      expect(absent.serialize()).toEqual({ 'm.c4': clearSpec + surface.declaration(withColor) + marker });
      expect(surface.report(absent)?.color).toBe('blue');
    }
  }
});

it('TC-042 retains field comments in the original block in CRLF and inline source', () => {
  const source = `model { service a {\r\n  style {\r\n    // standalone\r\n    color: /* between */ blue; // trailing\r\n    shape: cylinder; // neighbor\r\n  }\r\n  style { color red; }\r\n} }\r\n`;
  const mutator = LikeC4Mutator.fromFiles({ 'spec.c4': clearSpec, 'm.c4': source });
  mutator.updateElement('a', { style: { color: null } });
  expect(mutator.serialize()['m.c4']).toBe(source.replace('color: /* between */ blue;', ' /* between */ '));
  const inline = 'model { service a { style { shape cylinder; color /* keep */ blue; border: dashed; } } }';
  const inlineMutator = LikeC4Mutator.fromFiles({ 'spec.c4': clearSpec, 'm.c4': inline });
  inlineMutator.updateElement('a', { style: { color: null } });
  expect(inlineMutator.serialize()['m.c4']).toBe(inline.replace('color /* keep */ blue;', ' /* keep */ '));

  const tail = [
    "    description 'Loads the saved inventory snapshot before reconciling incoming records'",
    "    technology 'PostgreSQL and scheduled jobs' // unchanged tail",
    '  }', '}', '',
  ].join('\r\n');
  const original = [
    'model {', '  service a { style { color blue }', '      // standalone', '    icon: /* icon note */ tech:go;',
  ].join('\r\n') + '\n' + tail;
  const mixed = LikeC4Mutator.fromFiles({ 'spec.c4': clearSpec, 'm.c4': original });
  expect(mixed.updateElement('a', { style: { color: null }, bodyIcon: null, metadata: { owner: 'ops' } }))
    .toEqual({ changedFiles: ['m.c4'] });
  const prefix = ['model {', '  service a {', '      // standalone', '     /* icon note */ '].join('\r\n');
  const metadata = ['    metadata {', "      owner 'ops'", '    }', '  }'].join('\r\n');
  expect(mixed.serialize()['m.c4']).toBe(prefix + '\n' + tail.replace('\r\n  }', '\r\n' + metadata));
});

it.each(relationTargets)('TC-045 clears overrides and preserves directional defaults for $name', async surface => {
  const mixed = clearSpec + surface.declaration('{ style { line solid; head vee; color: red; } }');
  const mutator = LikeC4Mutator.fromFiles({ 'm.c4': mixed });
  expect(surface.update(mutator, { line: 'dashed', head: null })).toEqual({ changedFiles: ['m.c4'] });
  expect(mutator.serialize()['m.c4']).toBe(mixed.replace('line solid; head vee; color:', 'line dashed; color:'));
  expect(surface.report(mutator)?.style).toEqual({ line: 'dashed', head: 'diamond', color: 'red' });
  const native = await buildLikeC4Model(mutator.serialize());
  expect(native.errors).toEqual([]);
  expect(surface.native(native)).toMatchObject({ line: 'dashed', head: 'diamond', color: 'red' });

  const arrows = clearSpec + surface.declaration('{ style { head none; tail vee; } style { head vee; tail vee; } }', '-[calls]<->');
  const both = LikeC4Mutator.fromFiles({ 'm.c4': arrows });
  expect(surface.report(both)?.style).toMatchObject({ head: 'none', tail: 'vee' });
  surface.update(both, { head: null, tail: null });
  expect(both.serialize()['m.c4']).toMatch(/-\[calls\]<->.*style \{\s*\} style \{ head vee; tail vee; \}/);
  expect(surface.report(both)).toMatchObject({ bidirectional: true, kind: 'calls', style: { head: 'diamond', tail: 'diamond' } });
  const bothNative = await buildLikeC4Model(both.serialize());
  expect(bothNative.errors).toEqual([]);
  expect(surface.native(bothNative)).toMatchObject({ head: 'diamond', tail: 'diamond' });
});

it('TC-047 rejects malformed style patches atomically through all five update methods', async () => {
  const files = { 'm.c4': clearSpec + `model { service a service b a -> b a -> b }
deployment { zone west { instanceOf a } zone east west -> east }` };
  const mutator = LikeC4Mutator.fromFiles(files);
  const callable = Object.setPrototypeOf(Object.assign(() => {}, { color: null }), null);
  expect(typeof callable).toBe('function');
  const writes = [
    { family: 'element', update: (style: never) => mutator.updateElement('a', { style, title: 'Changed' }) },
    { family: 'element', update: (style: never) => mutator.updateDeploymentNode('west', { style, title: 'Changed' }) },
    { family: 'element', update: (style: never) => mutator.updateDeploymentInstance('west.a', { style, title: 'Changed' }) },
    { family: 'relationship', update: (style: never) => mutator.updateRelationship(logicalEndpoints, { style, label: 'Changed' }) },
    { family: 'relationship', update: (style: never) => mutator.updateDeploymentRelationship({ source, target }, { style, title: 'Changed' }) },
  ];
  for (const { family, update } of writes) {
    for (const [style, field] of [
      [null, 'style'], [[], 'style'], [false, 'style'], [new Map(), 'style'], [callable, 'style'], [{ extra: null }, 'style.extra'],
      ...(family === 'element' ? [[{ head: null }, 'style.head'], [{ opacity: 0 }, 'style.opacity']]
        : [[{ shape: null }, 'style.shape'], [{ head: false }, 'style.head']]),
    ]) {
      expect(() => update(style as never)).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
      expect(mutator.serialize()).toEqual(files);
    }
  }
  expect(() => mutator.updateRelationship(logicalEndpoints, { style: { head: null } }))
    .toThrow(expect.objectContaining({ name: 'RelationshipAmbiguityError' }));
  const bound = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: {
    'app/m.c4': clearSpec, 'shared/m.c4': 'deployment { zone west { style { color blue } } }',
  }, configs: { 'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}' } })).bind('app');
  const before = bound.serialize();
  expect(() => bound.updateDeploymentNode('west', { style: { color: null } }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'id' }));
  expect(bound.serialize()).toEqual(before);

  const ownColor = { 'm.c4': files['m.c4'].replace('instanceOf a', 'style { color blue } instanceOf a') };
  const plain = LikeC4Mutator.fromFiles(ownColor);
  expect(plain.getDeploymentNode('west')?.style?.color).toBe('blue');
  const style = Object.assign(Object.create(null) as ElementStylePatch, { color: null });
  expect(plain.updateDeploymentNode('west', { style })).toEqual({ changedFiles: ['m.c4'] });
  expect(plain.serialize()).toEqual(files);
  expect(plain.getDeploymentNode('west')?.style?.color).toBe('green');
});

it('TC-048 keeps add style values non-null and preserves other nullable updates', () => {
  const files = { 'm.c4': clearSpec + `model { service a service b } deployment { zone west zone east }` };
  const mutator = LikeC4Mutator.fromFiles(files);
  const style = { color: null } as never;
  const additions = [
    () => mutator.addElement(null, { kind: 'service', name: 'newElement', style }),
    () => mutator.addDeploymentNode(null, { kind: 'zone', name: 'newZone', style }),
    () => mutator.addDeploymentInstance('west', { element: 'a', style }),
    () => mutator.addRelationship('a', 'b', undefined, { style }),
    () => mutator.addDeploymentRelationship(source, target, { style }),
  ];
  for (const add of additions) {
    expect(add).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'style.color' }));
    expect(mutator.serialize()).toEqual(files);
  }
  mutator.updateElement('a', { title: 'Own title', metadata: { owner: 'ops' }, bodyIcon: 'none', style: { color: 'blue' } });
  expect(mutator.getElement('a')?.ownStyle).toEqual({ color: 'blue', icon: 'none' });
  mutator.updateElement('a', { title: null, metadata: { owner: null }, bodyIcon: null, style: { color: null } });
  expect(mutator.getElement('a')).toMatchObject({ title: 'a', style: { color: 'green', icon: 'tech:go' } });
  expect(mutator.getElement('a')?.metadata?.owner).toBeUndefined();
  expect(mutator.getElement('a')?.ownStyle).toBeUndefined();

  const extras = { kind: 'calls', style: { color: 'blue' }, metadata: { owner: 'ops' } };
  mutator.addRelationship('a', 'b', undefined, extras);
  mutator.addDeploymentRelationship(source, target, extras);
  const clear = { style: { color: null }, metadata: { owner: null } };
  mutator.updateRelationship(logicalEndpoints, clear);
  mutator.updateDeploymentRelationship({ source, target }, clear);
  for (const relation of [mutator.getRelationships()[0], mutator.listDeploymentRelationships()[0]]) {
    expect(relation?.style?.color).toBe('green');
    expect(relation?.metadata?.owner).toBeUndefined();
  }
});

it('TC-049 publishes a compound kind and style edit in one revision or refuses both', () => {
  const before = `specification { deploymentNode oldKind { style { color green } } deploymentNode newKind { style { color red } } }
deployment { oldKind node { style { color: blue; border dashed; } } }
likec4lib { icons { tech:style-marker } }
`;
  const files = { 'm.c4': before, 'other.c4': 'likec4lib { icons { tech:style-neighbor } }\n' };
  const mutator = LikeC4Mutator.fromFiles(files);
  const revisions = () => mutator.listLibraryIcons({ kind: 'custom' }).flatMap(icon => icon.kind === 'custom' ? [icon.address.revision] : []);
  const initial = revisions();
  const initialRead = mutator.getDeploymentNode('node');
  expect(initialRead).toMatchObject({ kind: 'oldKind', style: { color: 'blue', border: 'dashed' } });
  expect(() => mutator.updateDeploymentNode('node', { kind: 'newKind', style: { opacity: 0 as never } }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'style.opacity' }));
  expect(mutator.serialize()).toEqual(files);
  expect(revisions()).toEqual(initial);
  expect(mutator.getDeploymentNode('node')).toEqual(initialRead);
  expect(mutator.updateDeploymentNode('node', { kind: 'newKind', style: { color: null } })).toEqual({ changedFiles: ['m.c4'] });
  expect(mutator.serialize()).toEqual({ ...files, 'm.c4': before.replace('oldKind node', 'newKind node').replace('color: blue; ', '') });
  expect(mutator.getDeploymentNode('node')).toMatchObject({ kind: 'newKind', style: { color: 'red', border: 'dashed' } });
  expect(revisions()).toEqual([{ ...initial[0]!, version: 1 }, initial[1]]);
});
