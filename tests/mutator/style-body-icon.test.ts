/** Source placements and effective model styles of body and nested icons. */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { C4Parser } from '../../src/parser/parser.js';
import type { ElementInfo } from '../../src/query/types.js';
import { buildLikeC4Model, expectAcceptedWrite, expectElementStylesAgreeWithLikeC4 } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

const SPEC = 'specification {\n  element system\n}\n';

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
