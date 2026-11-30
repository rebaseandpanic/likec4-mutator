/**
 * `updateElement` and `updateRelationship` edit the
 * declaration and its `extend` blocks, never the specification.  After an
 * update the effective value follows LikeC4's rule applied to the patch and
 * the kind defaults (`tags: T` → kind tags then T; `links: []` → the kind
 * links; an empty title → the kind title, else the element name; an empty
 * summary / description written in the body → '').  Each case is checked
 * against the model LikeC4 builds from the serialized files.
 */
import type { AstNode } from 'langium';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import type { ElementStyle, RelationshipStyle } from '../../src/mutator/codegen.js';
import type { KindType } from '../../src/mutator/specification-ops.js';
import { C4Parser } from '../../src/parser/parser.js';
import {
  buildLikeC4Model,
  expectAgreesWithLikeC4,
  expectDeploymentNodesAgreeWithLikeC4,
  expectElementStylesAgreeWithLikeC4,
  expectRelationshipsAgreeWithLikeC4,
  plainText,
} from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

const SPEC = `specification {
  element service {
    #kindtag #shared
    title 'Default Service Title'
    technology 'Node'
    description 'Kind description'
    summary 'Kind summary'
    link https://kind.example.com 'Kind docs'
  }
  element database
  relationship async {
    #tcp #shared
    title 'Asynchronous'
    description 'Kind desc'
    technology 'Kafka'
    link https://kind.example.com/async 'Kind link'
  }
  tag kindtag
  tag shared
  tag own
  tag ext
  tag tcp
}
`;

const MODEL = `model {
  a = service 'A' 'own summary' {
    #own
    description 'own desc'
    link https://own.example.com
  }
  b = service 'B'
  d = database 'D'
  a -[async]-> b 'reads' {
    #own
    description 'own'
    technology 'HTTP'
    link https://own.example.com
  }
}
`;

const EXT = `model {
  extend a {
    #ext
    link https://ext.example.com
  }
  extend a -[async]-> b 'reads' {
    #ext
    link https://ext.example.com
  }
}
`;

const FILES = { 'spec.c4': SPEC, 'model.c4': MODEL, 'ext.c4': EXT };
const KIND_LINK = { url: 'https://kind.example.com', label: 'Kind docs' };
const REL_KIND_LINK = { url: 'https://kind.example.com/async', label: 'Kind link' };

describe('updateElement with kind defaults', () => {
  it.each([
    ['tags: [] leaves the kind tags', 'a', { tags: [] }, { tags: ['kindtag', 'shared'] }],
    ['tags: T is kind tags then T, without duplicates', 'a', { tags: ['kindtag', 'own'] }, { tags: ['kindtag', 'shared', 'own'] }],
    ['links: [] brings back the kind links', 'a', { links: [] }, { links: [KIND_LINK] }],
    ['non-empty links replace the kind links', 'b', { links: [{ url: 'https://n.example.com' }] }, { links: [{ url: 'https://n.example.com' }] }],
    ["title '' is the kind title", 'a', { title: '' }, { title: 'Default Service Title' }],
    ["title '' without a kind title is the element name", 'd', { title: '' }, { title: 'd' }],
    ["summary '' and description '' read as ''", 'b', { summary: '', description: '' }, { summary: '', description: '' }],
    ['technology replaces the kind technology', 'b', { technology: 'Deno' }, { technology: 'Deno' }],
  ] as const)('%s', async (_name, fqn, patch, expected) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const { changedFiles } = m.updateElement(fqn, patch as Parameters<LikeC4Mutator['updateElement']>[1]);
    expect(changedFiles).not.toContain('spec.c4');
    const out = m.serialize();
    expect(out['spec.c4']).toBe(SPEC);
    const el = m.getElement(fqn)!;
    expect(el).toMatchObject(expected);
    await expectAgreesWithLikeC4(out, fqn, el);
  });

  it('tags: [] and links: [] remove own and extend values only; the kind keeps its defaults', () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    m.updateElement('a', { tags: [], links: [] });
    const a = m.getElement('a')!;
    expect(a.declared).toEqual({});
    expect(a.extendedBy.map((e) => [e.tags, e.links])).toEqual([[undefined, undefined]]);
    expect(a.fromSpecification).toMatchObject({ tags: ['kindtag', 'shared'], links: [KIND_LINK] });
  });
});

describe('updateRelationship with kind defaults', () => {
  const matcher = { source: 'a', target: 'b', matchTitle: 'reads' };

  it.each([
    ['tags: [] leaves the kind tags', { tags: [] }, { tags: ['tcp', 'shared'] }],
    ['links: [] brings back the kind links', { links: [] }, { links: [REL_KIND_LINK] }],
    ["label '' is the kind title", { label: '' }, { title: 'Asynchronous' }],
    ["description '' and technology '' read as ''", { description: '', technology: '' }, { description: '', technology: '' }],
  ] as const)('%s', async (_name, patch, expected) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const { changedFiles } = m.updateRelationship(matcher, patch as Parameters<LikeC4Mutator['updateRelationship']>[1]);
    expect(changedFiles).not.toContain('spec.c4');
    const out = m.serialize();
    expect(out['spec.c4']).toBe(SPEC);
    const [rel] = m.getRelationships({ sourceFqn: 'a', targetFqn: 'b' });
    expect(rel).toMatchObject(expected);
    await expectRelationshipsAgreeWithLikeC4(out, m.getRelationships());
  });

  it("tags: [], links: [] and label '' together leave every kind default", async () => {
    const m = LikeC4Mutator.fromFiles(FILES);
    m.updateRelationship(matcher, { tags: [], links: [], label: '' });
    const [rel] = m.getRelationships({ sourceFqn: 'a', targetFqn: 'b' });
    expect(rel).toMatchObject({ title: 'Asynchronous', tags: ['tcp', 'shared'], links: [REL_KIND_LINK] });
    await expectRelationshipsAgreeWithLikeC4(m.serialize(), m.getRelationships());
  });
});

interface KindProperty extends AstNode {
  key: string;
  props?: KindProperty[];
  value?: { markdown?: string; text?: string } | boolean;
}

interface KindDeclaration {
  kind: { name: string };
  props: KindProperty[];
}

function kindNode(source: string, type: KindType, name: string) {
  const parsed = new C4Parser().parse(source);
  expect(parsed.errors).toEqual([]);
  const property = { element: 'elements', deploymentNode: 'deploymentNodes', relationship: 'relationships' }[type];
  const root = parsed.ast as { specifications: Array<Record<string, KindDeclaration[]>> };
  const nodes = root.specifications.flatMap((spec) => spec[property]!);
  const kind = nodes.find((node) => node.kind.name === name);
  expect(kind).toBeDefined();
  return kind!;
}

function styleBlocks(node: ReturnType<typeof kindNode>) {
  return node.props.filter((prop) => prop.$type === 'ElementStyleProperty');
}

function styleLines(style: ElementStyle | RelationshipStyle): string[] {
  return Object.entries(style).map(([key, value]) => `${key} ${value}`);
}

function detail(m: LikeC4Mutator, type: KindType) {
  const spec = m.getSpecification()!;
  if (type === 'element') return spec.elementKindDetails.at(-1)!;
  if (type === 'deploymentNode') return spec.deploymentNodeKindDetails.at(-1)!;
  return spec.relationshipKindDetails.at(-1)!;
}

function refused(m: LikeC4Mutator, field: string, write: () => unknown, related?: unknown): void {
  const files = m.serialize();
  const spec = m.getSpecification();
  const expected = { name: 'InvalidWriteError', field, ...(related !== undefined && { related }) };
  expect(write).toThrow(expect.objectContaining(expected));
  expect(m.serialize()).toEqual(files);
  expect(m.getSpecification()).toEqual(spec);
}

const initialStyle = {
  shape: 'cylinder', color: 'amber', icon: 'tech:go', opacity: '40%', border: 'dashed', multiple: true,
  size: 'lg', sizing: 'fixed', padding: 'sm', textSize: 'xl', iconPosition: 'right', iconColor: 'red', iconSize: 'md',
} as const satisfies ElementStyle;
const nextStyle = {
  shape: 'agent', color: 'blue', icon: 'tech:java', opacity: '60%', border: 'solid', multiple: false,
  size: 'md', sizing: 'auto', padding: 'lg', textSize: 'sm', iconPosition: 'left', iconColor: 'green', iconSize: 'xs',
} as const satisfies ElementStyle;

it.each(['element', 'deploymentNode'] as const)('Element and node kind style field lifecycle (%s)', SLOW, async (type) => {
  const m = LikeC4Mutator.fromFiles({ 's.c4': 'specification { tag core }\n' });
  m.addKind(type, 'targetKind', { style: initialStyle });
  const fields = (source: string) => styleBlocks(kindNode(source, type, 'targetKind'))[0]?.props?.map((p) => p.$cstNode?.text).sort();
  expect(fields(m.serialize()['s.c4']!)).toEqual(styleLines(initialStyle).sort());
  expect(detail(m, type).style).toEqual(initialStyle);

  const own = styleLines(initialStyle).join(' ');
  const uses = type === 'element'
    ? `model { inherited = targetKind controlled = targetKind { style { ${own} } } }`
    : `deployment { targetKind inherited targetKind controlled { style { ${own} } } }`;
  const used = LikeC4Mutator.fromFiles({ ...m.serialize(), 'uses.c4': uses });
  used.updateKind(type, 'targetKind', { style: nextStyle });
  expect(fields(used.serialize()['s.c4']!)).toEqual(styleLines(nextStyle).sort());
  expect(detail(used, type).style).toEqual(nextStyle);
  const keys = Object.keys(nextStyle) as Array<keyof typeof nextStyle>;
  for (const key of keys) {
    used.updateKind(type, 'targetKind', { style: { [key]: null } });
    const files = used.serialize();
    const { [key]: removed, ...remaining } = nextStyle;
    expect(fields(files['s.c4']!), key).toEqual(styleLines(remaining).sort());
    expect(detail(used, type).style, key).toEqual(remaining);
    if (type === 'element') {
      const elements = used.listElements();
      expect(used.getElement('inherited')?.style?.[key], key).toBeUndefined();
      expect(used.getElement('controlled')?.style?.[key], key).toBe(initialStyle[key]);
      await expectElementStylesAgreeWithLikeC4(files, elements.map((node) => ({
        fqn: node.fqn, ownStyle: node.ownStyle, kindStyle: node.fromSpecification?.style, style: node.style,
      })));
    } else {
      expect(used.getDeploymentNode('inherited')?.style?.[key], key).toBeUndefined();
      expect(used.getDeploymentNode('controlled')?.style?.[key], key).toBe(initialStyle[key]);
      await expectDeploymentNodesAgreeWithLikeC4(files, used.listDeploymentNodes());
    }
    used.updateKind(type, 'targetKind', { style: { [key]: removed } });
  }
  expect(fields(used.serialize()['s.c4']!)).toEqual(styleLines(nextStyle).sort());
  refused(used, 'style.sizing', () => used.updateKind(type, 'targetKind', { style: { sizing: 'elastic' as 'auto' } }));
  refused(used, 'multiple', () => used.updateKind(type, 'targetKind', { multiple: false }));
});

it('Relationship kind direct style and multiplicity', SLOW, async () => {
  const initial = { line: 'dashed', color: 'blue', head: 'diamond', tail: 'dot' } as const;
  const changed = { line: 'dotted', color: 'red', head: 'open', tail: 'crow' } as const;
  const m = LikeC4Mutator.fromFiles({ 's.c4': 'specification { element service }\n' });
  refused(m, 'multiple', () => m.addKind('relationship', 'calls', { multiple: null as unknown as boolean }));
  m.addKind('relationship', 'calls', { style: initial, multiple: true });
  const direct = (source: string) => kindNode(source, 'relationship', 'calls').props.map((p) => p.$cstNode?.text).sort();
  expect(direct(m.serialize()['s.c4']!)).toEqual([...styleLines(initial), 'multiple true'].sort());
  const used = LikeC4Mutator.fromFiles({
    ...m.serialize(),
    'm.c4': `model {
  a = service
  b = service
  c = service
  a -[calls]-> b
  a -[calls]-> c { style { ${styleLines(initial).join(' ')} } }
}\n`,
  });
  async function verifyMultiple(value: boolean | undefined) {
    const files = used.serialize();
    const kind = kindNode(files['s.c4']!, 'relationship', 'calls');
    expect(kind.props.filter((p) => p.$type === 'MultipleProperty').map((p) => p.value)).toEqual(value === undefined ? [] : [value]);
    const [details] = used.getSpecification()!.relationshipKindDetails;
    expect(details?.multiple).toBe(value);
    const model = await buildLikeC4Model(files);
    expect(model.errors).toEqual([]);
    expect(model.specification.relationships.calls?.style?.['multiple']).toBe(value);
  }
  await verifyMultiple(true);
  used.updateKind('relationship', 'calls', { style: changed, multiple: false });
  await verifyMultiple(false);
  expect(direct(used.serialize()['s.c4']!)).toEqual([...styleLines(changed), 'multiple false'].sort());
  for (const key of Object.keys(changed) as Array<keyof typeof changed>) {
    const { [key]: removed, ...remaining } = changed;
    used.updateKind('relationship', 'calls', { style: { [key]: null } });
    const files = used.serialize();
    expect(direct(files['s.c4']!), key).toEqual([...styleLines(remaining), 'multiple false'].sort());
    expect(detail(used, 'relationship').style, key).toEqual(remaining);
    const relations = used.getRelationships();
    expect(relations.find((r) => r.targetFqn === 'b')?.style?.[key], key).toBeUndefined();
    expect(relations.find((r) => r.targetFqn === 'c')?.style?.[key], key).toBe(initial[key]);
    await expectRelationshipsAgreeWithLikeC4(files, relations);
    used.updateKind('relationship', 'calls', { style: { [key]: removed } });
  }
  await verifyMultiple(false);
  refused(used, 'multiple', () => used.updateKind('relationship', 'calls', { multiple: 'false' as unknown as boolean }));
  for (const style of [null, [], 'dotted']) {
    refused(used, 'style', () => used.updateKind('relationship', 'calls', { style: style as unknown as RelationshipStyle }));
  }
  used.updateKind('relationship', 'calls', { multiple: null });
  await verifyMultiple(undefined);
  refused(used, 'style.sizing', () => used.updateKind('relationship', 'calls', { style: { sizing: 'fixed' } }));
});

it('Kind patch omission, repeated fields and first-block fallback', SLOW, async () => {
  const source = `specification {
  tag core
  element service {
    #core
    title 'Service'
    notation 'First label'
    notation '''Fallback label'''
    link https://example.com
    style {
      color: red; // first color
      color blue
    }
    // This later block must stay ineffective.
    style { color green }
  }
  relationship calls { line dashed line dotted multiple true multiple false }
}\n`;
  const m = LikeC4Mutator.fromFiles({ 's.c4': source });
  m.updateKind('element', 'service', { style: { color: 'amber' } });
  m.updateKind('relationship', 'calls', { style: { line: 'solid' }, multiple: false });
  const updated = m.serialize()['s.c4']!;
  expect(updated).toContain('color: amber; // first color\n      color amber');
  expect(updated).toContain('line solid line solid multiple false multiple false');
  expect(detail(m, 'element')).toMatchObject({ notation: 'Fallback label', style: { color: 'amber' } });
  m.updateKind('element', 'service', { notation: 'Edited label' });
  const notations = kindNode(m.serialize()['s.c4']!, 'element', 'service').props.filter((prop) => prop.key === 'notation');
  expect(notations[0]?.value).toMatchObject({ text: 'Edited label' });
  expect(notations[1]?.value).toMatchObject({ markdown: expect.stringContaining('Edited label') });
  m.updateKind('element', 'service', { style: { color: null }, notation: null });
  m.updateKind('relationship', 'calls', { style: { line: null }, multiple: null });
  const after = m.serialize()['s.c4']!;
  const element = kindNode(after, 'element', 'service');
  expect(element.props.map((p) => p.key)).toEqual(['title', 'link', 'style', 'style']);
  expect(styleBlocks(element).map((block) => block.props?.map((p) => p.$cstNode?.text))).toEqual([[], ['color green']]);
  expect(kindNode(after, 'relationship', 'calls').props).toEqual([]);
  expect(after).toContain('      // first color\n');
  expect(after).toContain('    // This later block must stay ineffective.\n    style { color green }\n');
  expect(detail(m, 'element')).toMatchObject({ title: 'Service', tags: ['core'], links: [{ url: 'https://example.com' }] });
  expect(detail(m, 'element').notation).toBeUndefined();
  expect(detail(m, 'element').style).toBeUndefined();
  expect(detail(m, 'relationship').style).toBeUndefined();

  const valid = LikeC4Mutator.fromFiles({
    's.c4': 'specification { element service { style { color red } } }',
    'm.c4': 'model { inherited = service controlled = service { style { color blue } } }',
  });
  valid.updateKind('element', 'service', { style: { color: null } });
  const model = await buildLikeC4Model(valid.serialize());
  expect(model.errors).toEqual([]);
  expect(model.elements.inherited?.style?.['color']).toBeUndefined();
  expect(model.elements.controlled?.style?.['color']).toBe('blue');
  expect(valid.getElement('inherited')?.style?.color).toBeUndefined();
  expect(valid.getElement('controlled')?.style?.color).toBe('blue');
});

it.each(['element', 'deploymentNode', 'relationship'] as const)('Kind text and notation forms (%s)', SLOW, async (type) => {
  const m = LikeC4Mutator.fromFiles({ 's.c4': 'specification { element service }\r\n' });
  m.addKind(type, 'targetKind', {
    title: 'First\nSecond', description: { md: '**Description**' }, technology: { txt: 'Go' }, notation: 'Label',
    ...(type !== 'relationship' && { summary: { md: 'Summary\nSecond' } }),
  });
  function textFields() {
    const source = m.serialize()['s.c4']!;
    expect(source.replaceAll('\r\n', '')).not.toContain('\n');
    const kind = kindNode(source, type, 'targetKind');
    return Object.fromEntries(kind.props.flatMap((prop) =>
      typeof prop.value === 'object' ? [[prop.key, prop.value]] : [],
    ));
  }
  const added = textFields();
  expect(added['title']?.markdown).toContain('Second');
  expect(added['description']?.markdown).toContain('**Description**');
  expect(added['technology']?.text).toBe('Go');
  expect(added['notation']?.text).toBe('Label');
  if (type !== 'relationship') expect(added['summary']?.markdown).toContain('Second');
  expect(detail(m, type)).toMatchObject({ title: 'First\r\nSecond', description: '**Description**', technology: 'Go', notation: 'Label' });

  m.updateKind(type, 'targetKind', {
    title: { txt: 'New title' }, description: 'Plain update', technology: { md: 'Rust' }, notation: { md: '**Legend**' },
    ...(type !== 'relationship' && { summary: 'Update summary' }),
  });
  const changed = textFields();
  expect(changed['title']?.text).toBe('New title');
  expect(changed['description']?.markdown).toContain('Plain update');
  expect(changed['technology']?.markdown).toContain('Rust');
  expect(changed['notation']?.markdown).toContain('**Legend**');
  if (type !== 'relationship') expect(changed['summary']?.markdown).toContain('Update summary');

  const usage = type === 'element' ? 'model { inherited = targetKind }'
    : type === 'deploymentNode' ? 'deployment { targetKind inherited }'
      : 'model { a = service b = service a -[targetKind]-> b }';
  const model = await buildLikeC4Model({ ...m.serialize(), 'm.c4': usage });
  expect(model.errors).toEqual([]);
  const computed = type === 'element' ? model.elements.inherited
    : type === 'deploymentNode' ? model.deployments.elements.inherited : model.relations[0];
  const declared = type === 'element' ? model.specification.elements.targetKind
    : type === 'deploymentNode' ? model.deployments.specification.targetKind : model.specification.relationships.targetKind;
  expect(computed?.title).toBe('New title');
  expect(plainText(computed?.description)).toBe('Plain update');
  expect(computed?.technology).toBe('Rust');
  expect(declared?.notation).toBe('**Legend**');
  if (type !== 'relationship') expect(plainText(computed?.summary)).toBe('Update summary');

  m.updateKind(type, 'targetKind', { notation: null });
  expect(textFields()['notation']).toBeUndefined();
  expect(detail(m, type).notation).toBeUndefined();
  if (type === 'relationship') {
    refused(m, 'summary', () => m.updateKind(type, 'targetKind', { summary: { md: 'Unsupported' } }));
  } else {
    refused(m, 'style.head', () => m.updateKind(type, 'targetKind', { style: { head: 'open' } }));
  }
});

it('Unsafe kind title and ambiguous kind updates', SLOW, async () => {
  const files = {
    's.c4': "specification { element service tag core relationship calls { title 'Calls' } }\n",
    'm.c4': 'model { a = service b = service a -[calls]-> b }\n',
    'x.c4': "model {\n  extend a -[calls]-> b 'Calls' { #core }\n}\n",
  };
  const m = LikeC4Mutator.fromFiles(files);
  const before = await buildLikeC4Model(files);
  expect(before.errors).toEqual([]);
  expect(before.relations[0]).toMatchObject({ title: 'Calls', tags: ['core'] });
  expect(m.getRelationships()[0]?.extendedBy.map((block) => block.file)).toEqual(['x.c4']);
  refused(m, 'title', () => m.updateKind('relationship', 'calls', { title: { md: 'Other\nTitle' } }), [
    { file: 'x.c4', line: 2, column: 3, construct: 'extend-block' },
  ]);
  expect((await buildLikeC4Model(m.serialize())).relations).toEqual(before.relations);
  expect(m.getRelationships()[0]?.extendedBy.map((block) => block.file)).toEqual(['x.c4']);

  const duplicates = LikeC4Mutator.fromFiles({
    'a.c4': 'specification {\n  element service\n  element service\n}\n',
    'b.c4': 'specification {\n  element service\n}\n',
  });
  refused(duplicates, 'name', () => duplicates.updateKind('element', 'service', { notation: 'Service' }), [
    { file: 'a.c4', line: 2, column: 11, construct: 'kind-declaration' },
    { file: 'a.c4', line: 3, column: 11, construct: 'kind-declaration' },
    { file: 'b.c4', line: 2, column: 11, construct: 'kind-declaration' },
  ]);
});
