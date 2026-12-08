/** Source placements and effective model styles of body and nested icons. */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { C4Parser } from '../../src/parser/parser.js';
import type { ElementInfo } from '../../src/query/types.js';
import { buildLikeC4Model, expectAcceptedWrite, expectElementStylesAgreeWithLikeC4 } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

const SPEC = 'specification {\n  element system\n}\n';
const INHERITED_ICONS = `specification {
  element system { style { icon tech:postgresql } }
  deploymentNode zone { style { icon tech:postgresql } }
}
`;

const reported = (element: ElementInfo) => ({
  fqn: element.fqn,
  ownStyle: element.ownStyle,
  kindStyle: element.fromSpecification?.style,
  style: element.style,
});

function icons(files: Record<string, string>, name: string) {
  const { ast, errors } = new C4Parser().parse(files['m.c4']!);
  expect(errors).toEqual([]);
  type Prop = { $type: string; value?: string; libicon?: { $refText: string }; props?: Prop[] };
  const element = ast.models[0].elements.find((candidate: { name: string }) => candidate.name === name);
  const props = element.body?.props as Prop[] | undefined;
  const icon = (items: Prop[] | undefined) => {
    const found = items?.find((p) => p.$type === 'IconProperty');
    return found?.libicon?.$refText ?? found?.value;
  };
  return [icon(props), icon(props?.find((p) => p.$type === 'ElementStyleProperty')?.props)];
}

describe('Independent model icon placement', SLOW, () => {
  it('patches the style icon and other style fields with a body icon present', async () => {
    const before = { 'm.c4': SPEC + "model {\n  a = system 'A' {\n    icon tech:go\n    style {\n      icon tech:java\n      color red\n    }\n  }\n}\n" };
    const m = LikeC4Mutator.fromFiles(before);
    m.updateElement('a', { style: { icon: 'tech:rust', color: 'green' } });
    const after = m.serialize();
    expect(after).toEqual({ 'm.c4': before['m.c4'].replace('icon tech:java', 'icon tech:rust').replace('color red', 'color green') });
    expect(icons(after, 'a')).toEqual(['tech:go', 'tech:rust']);
    expect(m.getElement('a')).toMatchObject({
      bodyIcon: 'tech:go', styleBlockIcon: 'tech:rust', ownStyle: { icon: 'tech:go', color: 'green' },
      style: { icon: 'tech:go', color: 'green' },
    });
    const computed = await buildLikeC4Model(after);
    expect(computed.errors).toEqual([]);
    expect(computed.elements.a?.style).toMatchObject({ icon: 'tech:go', color: 'green' });
    await expectElementStylesAgreeWithLikeC4(after, [reported(m.getElement('a')!)]);
  });

  it('creates a style block without changing the existing body icon', async () => {
    const before = { 'm.c4': SPEC + "model {\n  a = system 'A' {\n    icon tech:go\n  }\n}\n" };
    const m = LikeC4Mutator.fromFiles(before);
    m.updateElement('a', { style: { icon: 'tech:java', color: 'green' } });
    expect(icons(m.serialize(), 'a')).toEqual(['tech:go', 'tech:java']);
    expect(m.getElement('a')).toMatchObject({ bodyIcon: 'tech:go', styleBlockIcon: 'tech:java', ownStyle: { icon: 'tech:go', color: 'green' } });
    await expectElementStylesAgreeWithLikeC4(m.serialize(), [reported(m.getElement('a')!)]);
  });
});

it('Body icon lifecycle and fallback', SLOW, async () => {
  const added = LikeC4Mutator.fromFiles({
    'm.c4': 'specification {\n  element system { style { icon tech:postgresql } }\n}\nmodel { }\n',
  });
  added.addElement(null, { name: 'dual', kind: 'system', bodyIcon: 'tech:go', style: { icon: 'tech:java', color: 'red' } });
  const comment = '// Keep the body icon note.';
  const m = LikeC4Mutator.fromFiles({
    'm.c4': added.serialize()['m.c4']!.replace('    icon tech:go\n', `    icon tech:go  ${comment}\n`),
  });
  async function read(name: string, bodyIcon: string | undefined, nestedIcon: string | undefined, applied: string) {
    const files = m.serialize();
    expect(icons(files, name)).toEqual([bodyIcon, nestedIcon]);
    const info = m.getElement(name)!;
    expect([info.bodyIcon, info.styleBlockIcon, info.ownStyle?.icon, info.style?.icon]).toEqual([bodyIcon, nestedIcon, bodyIcon ?? nestedIcon, applied]);
    const computed = await buildLikeC4Model(files);
    expect(computed.errors).toEqual([]);
    expect(computed.elements[name]?.style?.['icon']).toBe(applied);
  }
  await read('dual', 'tech:go', 'tech:java', 'tech:go');
  m.updateElement('dual', { bodyIcon: 'tech:rust', style: { icon: 'tech:aws-lambda', color: 'green' }, description: { md: '**Detail**' } });
  await read('dual', 'tech:rust', 'tech:aws-lambda', 'tech:rust');
  expect(m.getElement('dual')).toMatchObject({ description: '**Detail**', style: { color: 'green' } });
  m.updateElement('dual', { bodyIcon: 'none' });
  await read('dual', 'none', 'tech:aws-lambda', 'none');
  const beforeClear = m.serialize()['m.c4']!;
  const iconLine = `    icon none  ${comment}\n`;
  expect(beforeClear).toContain(iconLine);
  m.updateElement('dual', { bodyIcon: null });
  expect(m.serialize()['m.c4']).toBe(beforeClear.replace(iconLine, `    ${comment}\n`));
  await read('dual', undefined, 'tech:aws-lambda', 'tech:aws-lambda');

  m.addElement(null, { name: 'bodyOnly', kind: 'system', bodyIcon: 'none' });
  await read('bodyOnly', 'none', undefined, 'none');

  m.addElement(null, { name: 'kindFallback', kind: 'system' });
  m.updateElement('kindFallback', { bodyIcon: 'tech:go' });
  await read('kindFallback', 'tech:go', undefined, 'tech:go');
  m.updateElement('kindFallback', { bodyIcon: null });
  await read('kindFallback', undefined, undefined, 'tech:postgresql');

  const before = m.serialize();
  for (const icon of ['tech:no-such-icon', 'file:///tmp/invalid.svg']) {
    expect(() => m.addElement(null, { name: 'invalid', kind: 'system', bodyIcon: icon }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'bodyIcon' }));
    expect(() => m.updateElement('dual', { bodyIcon: icon, style: { color: 'blue' } }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'bodyIcon' }));
    expect(() => m.updateElement('dual', { style: { icon } }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'style.icon' }));
    expect(m.serialize()).toEqual(before);
  }
});

it.each(['style first', 'body first'])('TC-043 clears logical icon layers in either order: %s', SLOW, async order => {
  const body = '    icon: /* own icon */ tech:go; // body note\r\n';
  const nested = '    style { icon tech:java; color blue; }\r\n';
  const source = `${INHERITED_ICONS.replaceAll('\n', '\r\n')}model {\r\n  system a {\r\n${body}${nested}  }\r\n}\r\n` +
    'likec4lib { icons { tech:body-icon-revision } }\r\n';
  const mutator = LikeC4Mutator.fromFiles({ 'm.c4': source });
  mutator.updateElement('a', { style: { icon: 'tech:rust' } });
  expect(mutator.serialize()['m.c4']).toBe(source.replace('icon tech:java', 'icon tech:rust'));
  expect(mutator.getElement('a')).toMatchObject({ bodyIcon: 'tech:go', styleBlockIcon: 'tech:rust' });
  async function expectEffective(expected: string) {
    expect(mutator.getElement('a')?.style?.icon).toBe(expected);
    const native = await buildLikeC4Model(mutator.serialize());
    expect(native.errors).toEqual([]);
    expect(native.elements.a?.style?.icon).toBe(expected);
  }
  if (order === 'style first') {
    mutator.updateElement('a', { style: { icon: null } });
    expect(icons(mutator.serialize(), 'a')).toEqual(['tech:go', undefined]);
    await expectEffective('tech:go');
    mutator.updateElement('a', { bodyIcon: null });
  } else {
    mutator.updateElement('a', { bodyIcon: null });
    expect(icons(mutator.serialize(), 'a')).toEqual([undefined, 'tech:rust']);
    expect(mutator.serialize()['m.c4']).toContain('   /* own icon */  // body note\r\n');
    await expectEffective('tech:rust');
    mutator.updateElement('a', { style: { icon: null } });
  }
  expect(icons(mutator.serialize(), 'a')).toEqual([undefined, undefined]);
  expect(mutator.serialize()['m.c4']).toBe(source.replace('icon: /* own icon */ tech:go;', ' /* own icon */ ')
    .replace('icon tech:java; ', ''));
  await expectEffective('tech:postgresql');

  const cleared = mutator.serialize();
  const revision = mutator.getLibraryIcon('tech:body-icon-revision');
  expect(revision).toMatchObject({ kind: 'custom', address: { revision: { version: 3 } } });
  expect(mutator.updateElement('a', { bodyIcon: null })).toEqual({ changedFiles: [] });
  expect(mutator.serialize()).toEqual(cleared);
  expect(mutator.getLibraryIcon('tech:body-icon-revision')).toEqual(revision);
});

it.each(['node', 'instance'])('TC-044 clears all own deployment icon layers on a %s', SLOW, async kind => {
  const body = `{
    // above
    icon: /* within */ tech:go; // after
    icon tech:go
    style { icon tech:java; }
    style { icon tech:aws-lambda; }
  }`;
  const deployment = kind === 'node' ? `deployment { zone west ${body} }` : `deployment { zone west { instanceOf a ${body} } }`;
  const before = INHERITED_ICONS + `model { system a }
${deployment}
`;
  const mutator = LikeC4Mutator.fromFiles({ 'm.c4': before });
  const id = kind === 'node' ? 'west' : 'west.a';
  const update = (icon: string | null) => kind === 'node' ? mutator.updateDeploymentNode(id, { style: { icon } })
    : mutator.updateDeploymentInstance(id, { style: { icon } });
  const effective = () => (kind === 'node' ? mutator.getDeploymentNode(id) : mutator.getDeploymentInstance(id))?.style?.icon;
  const clearAbsentColor = { style: { color: null } };
  expect(kind === 'node' ? mutator.updateDeploymentNode(id, clearAbsentColor) : mutator.updateDeploymentInstance(id, clearAbsentColor))
    .toEqual({ changedFiles: [] });
  expect(update('')).toEqual({ changedFiles: [] });
  expect(mutator.serialize()['m.c4']).toBe(before);
  expect(effective()).toBe('tech:go');
  update('tech:rust');
  expect(mutator.serialize()['m.c4']).toBe(before.replaceAll('icon tech:go', 'icon tech:rust').replace('tech:go;', 'tech:rust;'));
  expect(effective()).toBe('tech:rust');
  expect(update(null)).toEqual({ changedFiles: ['m.c4'] });
  expect(mutator.serialize()['m.c4']).toBe(before.replace('icon: /* within */ tech:go;', ' /* within */ ')
    .replace('    icon tech:go\n', '').replace(/style \{ icon tech:java; \}/, 'style { }'));
  expect(effective()).toBe('tech:postgresql');
  const native = await buildLikeC4Model(mutator.serialize());
  expect(native.errors).toEqual([]);
  expect(native.deployments.effectiveStyles[id]?.icon).toBe('tech:postgresql');

  const adjacent = '{icon tech:go  style {icon tech:java}}';
  const compactSource = before.replace(body, adjacent);
  const compact = LikeC4Mutator.fromFiles({ 'm.c4': compactSource });
  const clearIcons = { style: { icon: null } };
  expect(kind === 'node' ? compact.updateDeploymentNode(id, clearIcons) : compact.updateDeploymentInstance(id, clearIcons))
    .toEqual({ changedFiles: ['m.c4'] });
  expect(compact.serialize()['m.c4']).toBe(compactSource.replace(adjacent, '{ }'));
});

describe('text kept as written (row 165)', SLOW, () => {
  it('leaves a style { icon } next to the body icon byte for byte', async () => {
    const styleBlock = '    style {\n      icon tech:java\n      color red\n    }\n';
    const before = { 'm.c4': `${SPEC}model {\n  a = system 'A' {\n    icon tech:go\n${styleBlock}  }\n}\n` };
    const m = LikeC4Mutator.fromFiles(before);
    m.updateElement('a', { bodyIcon: 'tech:aws-lambda' });
    const after = m.serialize();
    expect(after).toEqual({ 'm.c4': `${SPEC}model {\n  a = system 'A' {\n    icon tech:aws-lambda\n${styleBlock}  }\n}\n` });
    await expectAcceptedWrite(before, after);
    await expectElementStylesAgreeWithLikeC4(after, [reported(m.getElement('a')!)]);
  });

  it('writes the icon into the style block of an element without a body icon', async () => {
    const before = { 'm.c4': `${SPEC}model {\n  a = system 'A' {\n    style {\n      color red\n    }\n  }\n}\n` };
    const m = LikeC4Mutator.fromFiles(before);
    m.updateElement('a', { style: { icon: 'tech:go' } });
    const after = m.serialize();
    expect(after).toEqual({ 'm.c4': `${SPEC}model {\n  a = system 'A' {\n    style {\n      color red\n      icon tech:go\n    }\n  }\n}\n` });
    await expectAcceptedWrite(before, after);
  });
});
