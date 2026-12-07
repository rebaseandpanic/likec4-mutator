import { expect, it } from 'vitest';
import { generateElement, LikeC4Mutator, type TextInput } from '../../src/index.js';
import { buildLikeC4Model, plainText } from '../helpers/likec4-model.js';

const source = `specification {
  element service { summary 'Inherited element' }
  deploymentNode vm { summary 'Inherited node' }
}
model {
  target = service { summary 'Inherited instance' }
}
deployment {
  prod = vm
}
`;

it.each(['', { txt: '' }] as const)('R5 validates a supplied empty inline summary %j before looking up the target', summary => {
  const files = { 'm.c4': source };
  const mutator = LikeC4Mutator.fromFiles(files);
  const textPlacement = { summary: 'inline' } as const;
  expect(() => mutator.updateElement('missing', { summary, textPlacement }))
    .toThrow(expect.objectContaining({ field: 'textPlacement.summary' }));
  expect(() => mutator.updateElement('missing', { textPlacement }))
    .toThrow(expect.objectContaining({ field: 'fqn' }));
  expect(mutator.serialize()).toEqual(files);
});

it.each(['', { txt: '' }] as const)('P07 refuses explicitly empty inline summary %j while body preserves it', async summary => {
  const files = { 'm.c4': source };
  const opts = { name: 'fresh', kind: 'service', title: 'T', summary, textPlacement: { summary: 'inline' } } as const;
  const mutator = LikeC4Mutator.fromFiles(files);
  const error = expect.objectContaining({ field: 'textPlacement.summary' });
  expect(() => generateElement({ ...opts, indent: '  ' })).toThrow(error);
  expect(() => mutator.addElement(null, opts)).toThrow(error);
  expect(mutator.serialize()).toEqual(files);
  expect(mutator.addElement(null, { ...opts, textPlacement: { summary: 'body' } })).toBe('fresh');
  expect(generateElement({ ...opts, indent: '  ', textPlacement: { summary: 'body' } })).toContain("summary ''");
  expect(mutator.getElement('fresh')?.summary).toBe('');
  const created = mutator.serialize();
  expect(() => mutator.updateElement('fresh', { summary, textPlacement: { summary: 'inline' } })).toThrow(error);
  expect(mutator.serialize()).toEqual(created);
  expect(mutator.updateElement('target', { summary, textPlacement: { summary: 'body' } }).changedFiles).toEqual(['m.c4']);
  const updated = mutator.serialize();
  expect(mutator.getElement('target')?.summary).toBe('');
  expect(updated['m.c4']?.match(/summary ''/g)).toHaveLength(2);
  const native = await buildLikeC4Model(updated);
  expect(native.errors).toEqual([]);
  expect(plainText(native.elements.fresh?.summary)).toBe('');
  expect(plainText(native.elements.target?.summary)).toBe('');
});

it('P07 distinguishes inactive empty inline summary with and without an effective named value', async () => {
  const files = { 'm.c4': source + `model {
  none = service 'Title' ''
  named = service 'Title' '' {
    summary 'First'
    summary 'Winning'
  }
}
` };
  const mutator = LikeC4Mutator.fromFiles(files);
  const patch = { textPlacement: { summary: 'body' } } as const;
  expect(mutator.getElement('none')?.summary).toBe('Inherited element');
  expect(() => mutator.updateElement('none', patch)).toThrow(expect.objectContaining({ field: 'textPlacement.summary' }));
  expect(mutator.serialize()).toEqual(files);
  expect(mutator.getElement('named')?.summary).toBe('Winning');
  expect(mutator.updateElement('named', patch).changedFiles).toEqual(['m.c4']);
  const written = mutator.serialize();
  expect(written['m.c4']).toContain("named = service 'Title' {\n    summary 'First'\n    summary 'Winning'");
  expect(written['m.c4']).toContain("none = service 'Title' ''");
  expect(mutator.getElement('named')?.summary).toBe('Winning');
  const native = await buildLikeC4Model(written);
  expect(native.errors).toEqual([]);
  expect(plainText(native.elements.named?.summary)).toBe('Winning');
});

const summaries: Array<{ name: string; summary: TextInput | undefined; authored: boolean }> = [
  { name: 'omitted', summary: undefined, authored: false },
  { name: 'plain empty', summary: '', authored: true },
  { name: 'explicit plain empty', summary: { txt: '' }, authored: true },
];

it.each(summaries)('applies the $name summary to generation and logical element creation', async ({ summary, authored }) => {
  const options = {
    name: 'api', kind: 'service', title: 'API', summary, description: { md: '**Detailed**' }, technology: 'TS',
  };
  const snippet = generateElement({ indent: '  ', ...options });
  const empty = authored ? "    summary ''\n" : '';
  expect(snippet).toBe("  api = service 'API' {\n" + empty + "    description '''\n      **Detailed**\n    '''\n    technology 'TS'\n  }");
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': source });
  expect(mutator.addElement(null, options)).toBe('api');
  const edited = mutator.serialize();
  expect(edited['model.c4']).toContain(snippet);
  expect(mutator.getElement('api')).toMatchObject({
    title: 'API', summary: authored ? '' : 'Inherited element', description: '**Detailed**', technology: 'TS',
  });
  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  expect(native.elements.api).toMatchObject({ title: 'API', description: { md: '**Detailed**' }, technology: 'TS' });
  expect(plainText(native.elements.api?.summary)).toBe(authored ? '' : 'Inherited element');
});

it.each(summaries)('preserves the $name summary on deployment nodes and both instance forms', async ({ summary, authored }) => {
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': source });
  const options = { summary, description: 'Details', technology: 'Runtime' };
  expect(mutator.addDeploymentNode(null, { ...options, name: 'box', kind: 'vm', title: 'Box' })).toBe('box');
  expect(mutator.addDeploymentInstance('prod', { ...options, name: 'named', element: 'target', title: 'Named' })).toBe('prod.named');
  expect(mutator.addDeploymentInstance('prod', { ...options, element: 'target', title: 'Unnamed' })).toBe('prod.target');
  const edited = mutator.serialize();
  expect(edited['model.c4']?.match(/summary ''/g) ?? []).toHaveLength(authored ? 3 : 0);
  expect(edited['model.c4']).toContain("named = instanceOf target 'Named' {");
  expect(edited['model.c4']).toContain("\n    instanceOf target 'Unnamed' {");
  expect(mutator.getDeploymentNode('box')).toMatchObject({
    title: 'Box', summary: authored ? '' : 'Inherited node', description: 'Details', technology: 'Runtime',
  });
  for (const [id, title] of [['prod.named', 'Named'], ['prod.target', 'Unnamed']] as const) {
    expect(mutator.getDeploymentInstance(id)).toMatchObject({
      title, summary: authored ? '' : 'Inherited instance', description: 'Details', technology: 'Runtime',
    });
  }
  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  // LikeC4's instance display uses its own description before the target's
  // summary when no summary is authored. The SDK reports both fields independently.
  for (const [id, displayFallback] of [['box', 'Inherited node'], ['prod.named', 'Details'], ['prod.target', 'Details']] as const) {
    const raw = native.deployments.elements[id];
    expect(raw?.id).toBe(id);
    if (authored) expect(plainText(raw?.summary)).toBe('');
    expect(native.deployments.getters[id]?.summary).toBe(authored ? undefined : displayFallback);
    expect(native.deployments.getters[id]?.description).toBe('Details');
  }
});

it('authors an empty summary alongside the logical and deployment rules for other empty strings', async () => {
  const text = { title: '', summary: '', description: '', technology: '' };
  const element = { name: 'api', kind: 'service', ...text };
  expect(generateElement({ indent: '  ', ...element })).toBe("  api = service {\n    summary ''\n  }");

  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': source });
  expect(mutator.addElement(null, element)).toBe('api');
  expect(mutator.addDeploymentNode(null, { name: 'box', kind: 'vm', ...text })).toBe('box');
  const edited = mutator.serialize();
  expect(edited['model.c4']).toBe(`specification {
  element service { summary 'Inherited element' }
  deploymentNode vm { summary 'Inherited node' }
}
model {
  target = service { summary 'Inherited instance' }
  api = service {
    summary ''
  }
}
deployment {
  prod = vm
  box = vm '' {
    summary ''
  }
}
`);

  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  expect(native.elements.api?.title).toBe('api');
  expect(plainText(native.elements.api?.summary)).toBe('');
  expect(native.elements.api?.description ?? undefined).toBeUndefined();
  expect(native.elements.api?.technology ?? undefined).toBeUndefined();
  expect(plainText(native.deployments.elements.box?.summary)).toBe('');
  expect(native.deployments.getters.box).toMatchObject({
    title: '', summary: undefined, description: undefined, technology: undefined,
  });
});

it('inherits the target summary on both instance forms without an own summary or description', async () => {
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': source });
  expect(mutator.addDeploymentInstance('prod', { name: 'named', element: 'target' })).toBe('prod.named');
  expect(mutator.addDeploymentInstance('prod', { element: 'target' })).toBe('prod.target');
  const edited = mutator.serialize();
  expect(edited['model.c4']).toContain('    named = instanceOf target\n    instanceOf target\n');
  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  for (const id of ['prod.named', 'prod.target']) {
    expect(mutator.getDeploymentInstance(id)?.summary).toBe('Inherited instance');
    expect(native.deployments.elements[id]).toMatchObject({ id, element: 'target' });
    expect(native.deployments.elements[id]?.summary).toBeUndefined();
    expect(native.deployments.getters[id]?.summary).toBe('Inherited instance');
  }
});
