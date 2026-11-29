import { AstUtils, GrammarUtils, type AstNode } from 'langium';
import { describe, it, expect } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { generateElement, type ElementDecorations, type MetadataInput, type MetadataMap } from '../../src/index.js';
import { parseMutationsFile } from '../../src/mutations-file.js';
import { C4Parser } from '../../src/parser/parser.js';
import { buildLikeC4Model, type LikeC4ModelResult } from '../helpers/likec4-model.js';

/**
 * Metadata values in the LikeC4 grammar:
 *   MetadataAttribute: key=Id ':'? (value=MetadataValue | boolValue=BOOLEAN) ';'?
 *   MetadataValue:     MarkdownOrString | MetadataArray
 *   MarkdownOrString:  markdown=MarkdownString | text=String
 * LikeC4 itself exposes a boolean as 'true' / 'false' and a markdown string as
 * its content.
 */

function elementSource(literal: string): string {
  return `specification {
  element service
}
model {
  a = service {
    metadata {
      test ${literal}
      owner 'original'
    }
  }
  b = service
  a -> b 'uses' {
    metadata {
      test ${literal}
      owner 'original'
    }
  }
}
`;
}

const valueForms: Array<{ name: string; literal: string; read: MetadataMap[string] }> = [
  { name: 'boolean true', literal: 'true', read: true },
  { name: 'boolean false', literal: 'false', read: false },
  { name: 'quoted true', literal: "'true'", read: 'true' },
  { name: 'quoted false', literal: "'false'", read: 'false' },
  { name: "markdown '''", literal: "'''md **content**'''", read: 'md **content**' },
  { name: 'markdown """', literal: '"""md **content**"""', read: 'md **content**' },
  { name: 'array with a markdown item', literal: "['''md item''', 'plain']", read: ['md item', 'plain'] },
];

function attributes(text: string): Array<AstNode & { key: string; value?: { text?: string }; boolValue: boolean }> {
  return AstUtils.streamAllContents(new C4Parser().parse(text).ast)
    .filter((node) => node.$type === 'MetadataAttribute').toArray() as ReturnType<typeof attributes>;
}

describe('Existing Boolean read and retention cases', () => {
  it.each(valueForms)('$name: getElement / getRelationships read the value', async ({ literal, read }) => {
    const files = { 'm.c4': elementSource(literal) };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.validate()).toEqual([]);
    const element = m.getElement('a');
    const [relation] = m.getRelationships({ sourceFqn: 'a' });
    expect(element?.metadata?.test).toEqual(read);
    expect(relation?.metadata?.test).toEqual(read);
    if (typeof read !== 'boolean' && read !== 'true' && read !== 'false') return;

    const attrs = attributes(files['m.c4']).filter((attr) => attr.key === 'test');
    expect(attrs).toHaveLength(2);
    for (const attr of attrs) {
      const token = GrammarUtils.findNodeForProperty(attr.$cstNode, 'boolValue');
      if (typeof read === 'boolean') {
        expect(token?.text).toBe(literal);
        expect(attr.value).toBeUndefined();
      } else {
        expect(token).toBeUndefined();
        expect(attr.value?.text).toBe(read);
      }
    }
    expect(element?.declared.metadata?.test).toEqual(read);
    expect(relation?.declared.metadata?.test).toEqual(read);
    const computed = await buildLikeC4Model(files);
    expect(computed.errors).toEqual([]);
    expect(computed.elements.a?.metadata?.test).toBe(String(read));
    expect(computed.relations[0]?.metadata?.test).toBe(String(read));
  });

  it.each(valueForms)(
    '$name: updateElement merging another key keeps the attribute verbatim',
    ({ literal, read }) => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': elementSource(literal) });
      m.updateElement('a', { metadata: { owner: 'new' } });
      const out = m.serialize()['m.c4'];
      const elementPart = out.slice(0, out.indexOf('a -> b'));
      expect(elementPart).toContain(`test ${literal}`);
      expect(m.validate()).toEqual([]);
      expect(m.getElement('a')?.metadata).toEqual({ test: read, owner: 'new' });
    },
  );

  it.each(valueForms)(
    '$name: updateRelationship merging another key keeps the attribute verbatim',
    ({ literal, read }) => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': elementSource(literal) });
      m.updateRelationship({ source: 'a', target: 'b' }, { metadata: { owner: 'new' } });
      const out = m.serialize()['m.c4'];
      const relationPart = out.slice(out.indexOf('a -> b'));
      expect(relationPart).toContain(`test ${literal}`);
      expect(m.validate()).toEqual([]);
      expect(m.getRelationships({ sourceFqn: 'a' })[0]?.metadata).toEqual({
        test: read,
        owner: 'new',
      });
    },
  );

  it('null in the patch deletes a boolean-valued key', () => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': elementSource('true') });
    m.updateElement('a', { metadata: { test: null } });
    expect(m.validate()).toEqual([]);
    expect(m.getElement('a')?.metadata).toEqual({ owner: 'original' });
  });

  it('upserting a boolean-valued key replaces it in place', () => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': elementSource('true') });
    m.updateElement('a', { metadata: { test: 'replaced' } });
    expect(m.validate()).toEqual([]);
    expect(m.getElement('a')?.metadata).toEqual({ test: 'replaced', owner: 'original' });
  });

  it('omits a recovered missing value whose AST Boolean defaults to false', () => {
    const source = elementSource(';');
    const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
    expect(m.validate().length).toBeGreaterThan(0);
    const recovered = attributes(source).find((attr) => attr.key === 'test');
    expect(recovered).toBeDefined();
    expect(recovered?.boolValue).toBe(false);
    expect(GrammarUtils.findNodeForProperty(recovered?.$cstNode, 'boolValue')?.text).not.toBe('false');
    expect(m.getElement('a')?.declared.metadata).toEqual({ owner: 'original' });
    expect(m.getElement('a')?.metadata).toEqual({ owner: 'original' });
  });
});

describe('Typed grouping versus upstream contribution merge', () => {
  it.each([
    { name: 'one body', inside: "test 'false'", extension: '', last: 'false', computedValue: ['false', 'false'] },
    { name: 'separate bodies', inside: '', extension: "model { extend a { metadata { test 'false' } } }", last: false, computedValue: 'false' },
  ])('distinguishes bare and quoted false in $name', async ({ inside, extension, last, computedValue }) => {
    const source = elementSource(`false\n      ${inside}`);
    const files = { 'm.c4': source, ...(extension && { 'ext.c4': extension }) };
    const element = LikeC4Mutator.fromFiles(files).getElement('a');
    expect(element?.metadata?.test).toEqual([false, 'false']);
    expect(element?.metadata?.owner).toBe('original');
    expect(element?.declared.metadata?.test).toBe(last);
    const elementAttrs = attributes(source.slice(0, source.indexOf('  a -> b')) + '}');
    const written = [...elementAttrs, ...attributes(extension)].filter((attr) => attr.key === 'test');
    expect(written).toHaveLength(2);
    expect(GrammarUtils.findNodeForProperty(written[0]!.$cstNode, 'boolValue')?.text).toBe('false');
    expect(written[0]?.value).toBeUndefined();
    expect(written[1]?.value?.text).toBe('false');
    if (extension) expect(element?.extendedBy[0]?.metadata).toEqual({ test: 'false' });
    const computed = await buildLikeC4Model(files);
    expect(computed.errors).toEqual([]);
    expect(computed.elements.a?.metadata).toEqual({ test: computedValue, owner: 'original' });
  });
});

describe('Boolean scalars through declarations and extensions', () => {
  const files = {
    'model.c4': `specification {
  element service
  deploymentNode host
}
model {
  a = service
  b = service
  a -> b 'existing'
}
`,
    'deployment.c4': `deployment {
  prod = host {
    vm = host { api = instanceOf a }
    targetVm = host
  }
  prod.vm -> prod.targetVm 'existing'
}
`,
  };
  const payload = { enabledFlag: true, disabledFlag: false, trueText: 'true', falseText: 'false' };
  const expectedComputed = { enabledFlag: 'true', disabledFlag: 'false', trueText: 'true', falseText: 'false' };
  const logical = { source: 'a', target: 'b' };
  const deployed = { source: { id: 'prod.vm' }, target: { id: 'prod.targetVm' } };
  type Owner = { metadata?: MetadataMap; declared: ElementDecorations; extendedBy?: ElementDecorations[] };
  type Route = [
    operation: string,
    write: (m: LikeC4Mutator, metadata: MetadataInput) => unknown,
    read: (m: LikeC4Mutator) => Owner | null | undefined,
    computed: (result: LikeC4ModelResult) => Record<string, string | string[]> | undefined,
    extension?: true,
  ];
  const routes: Route[] = [
    ['addElement', (m, metadata) => m.addElement(null, { name: 'c', kind: 'service', metadata }),
      (m) => m.getElement('c'), (model) => model.elements.c?.metadata],
    ['updateElement', (m, metadata) => m.updateElement('a', { metadata }),
      (m) => m.getElement('a'), (model) => model.elements.a?.metadata],
    ['addElementExtend', (m, metadata) => m.addElementExtend('a', { file: 'model.c4', metadata }),
      (m) => m.getElement('a'), (model) => model.elements.a?.metadata, true],
    ['addRelationship', (m, metadata) => m.addRelationship('b', 'a', 'new', { metadata }),
      (m) => m.getRelationships({ sourceFqn: 'b' })[0], (model) => model.relations.find((r) => r.source.model === 'b')?.metadata],
    ['updateRelationship', (m, metadata) => m.updateRelationship(logical, { metadata }),
      (m) => m.getRelationships({ sourceFqn: 'a' })[0], (model) => model.relations[0]?.metadata],
    ['addRelationshipExtend', (m, metadata) => m.addRelationshipExtend(logical, { file: 'model.c4', metadata }),
      (m) => m.getRelationships({ sourceFqn: 'a' })[0], (model) => model.relations[0]?.metadata, true],
    ['addDeploymentNode', (m, metadata) => m.addDeploymentNode('prod', { name: 'newVm', kind: 'host', metadata }),
      (m) => m.getDeploymentNode('prod.newVm'), (model) => model.deployments.getters['prod.newVm']?.metadata],
    ['updateDeploymentNode', (m, metadata) => m.updateDeploymentNode('prod.vm', { metadata }),
      (m) => m.getDeploymentNode('prod.vm'), (model) => model.deployments.getters['prod.vm']?.metadata],
    ['addDeploymentExtend', (m, metadata) => m.addDeploymentExtend('prod.vm', { file: 'deployment.c4', metadata }),
      (m) => m.getDeploymentNode('prod.vm'), (model) => model.deployments.getters['prod.vm']?.metadata, true],
    ['addDeploymentInstance', (m, metadata) => m.addDeploymentInstance('prod.vm', { name: 'newApi', element: 'b', metadata }),
      (m) => m.getDeploymentInstance('prod.vm.newApi'), (model) => model.deployments.getters['prod.vm.newApi']?.metadata],
    ['updateDeploymentInstance', (m, metadata) => m.updateDeploymentInstance('prod.vm.api', { metadata }),
      (m) => m.getDeploymentInstance('prod.vm.api'), (model) => model.deployments.getters['prod.vm.api']?.metadata],
    ['addDeploymentRelationship', (m, metadata) => m.addDeploymentRelationship(deployed.target, deployed.source, { title: 'new', metadata }),
      (m) => m.listDeploymentRelationships().find((r) => r.title === 'new'),
      (model) => model.deployments.relations.find((r) => r.source.deployment === 'prod.targetVm')?.metadata],
    ['updateDeploymentRelationship', (m, metadata) => m.updateDeploymentRelationship(deployed, { metadata }),
      (m) => m.listDeploymentRelationships()[0], (model) => model.deployments.relations[0]?.metadata],
  ];

  it.each(routes)('%s reads native scalars and quoted controls', async (_, write, read, computed, extension) => {
    const m = LikeC4Mutator.fromFiles(files);
    write(m, payload);
    const written = m.serialize();
    const attrs = Object.values(written).flatMap(attributes);
    expect(attrs.map((attr) => attr.key)).toEqual(['enabledFlag', 'disabledFlag', 'trueText', 'falseText']);
    expect(attrs.map((attr) => GrammarUtils.findNodeForProperty(attr.$cstNode, 'boolValue')?.text)).toEqual(['true', 'false', undefined, undefined]);
    expect(attrs.map((attr) => attr.value?.text)).toEqual([undefined, undefined, 'true', 'false']);
    const owner = read(m);
    expect(owner?.metadata).toEqual(payload);
    expect(extension ? owner?.extendedBy?.[0]?.metadata : owner?.declared.metadata).toEqual(payload);
    const modeled = await buildLikeC4Model(written);
    expect(modeled.errors).toEqual([]);
    expect(computed(modeled)).toEqual(expectedComputed);
  });

  it('accepts a Boolean scalar in the decoder and rejects the same Boolean at an array index', () => {
    const op = { op: 'updateElement', fqn: 'a' };
    const valid = parseMutationsFile({ mutations: [{ ...op, metadata: { flag: false } }] });
    expect(valid.mutations[0]).toMatchObject({ metadata: { flag: false } });
    expect(() => parseMutationsFile({ mutations: [{ ...op, metadata: { flag: ['ok', false] } }] }))
      .toThrow(expect.objectContaining({ name: 'MutationsFileError', path: 'mutations[0].metadata.flag[1]' }));
    const m = LikeC4Mutator.fromFiles(files);
    m.updateElement('a', { metadata: { flag: false } });
    const written = m.serialize();
    expect(() => m.updateElement('a', { metadata: { flag: ['ok', false] as unknown as string[] } }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'metadata.flag[1]' }));
    expect(m.serialize()).toEqual(written);
    expect(m.getElement('a')?.declared.metadata?.flag).toBe(false);
    m.updateElement('a', { metadata: { flag: null } });
    expect(m.getElement('a')?.metadata?.flag).toBeUndefined();
  });
});

describe('metadata keys that collide with Object.prototype members', () => {
  // `__proto__` and `constructor` are valid LikeC4 identifiers; they must be
  // kept as plain data keys, never interpreted as JavaScript object members.
  const source = `specification {
  element service
}
model {
  a = service {
    metadata {
      __proto__ ['one']
      constructor 'ctor'
      owner 'original'
    }
  }
  b = service
}
`;

  it('getElement exposes them as own keys', () => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
    // Effective metadata collapses a single-element array to a string, as
    // LikeC4 does; `declared` keeps the form as written.
    expect(Object.entries(m.getElement('a')?.metadata ?? {})).toEqual([
      ['__proto__', 'one'],
      ['constructor', 'ctor'],
      ['owner', 'original'],
    ]);
    expect(Object.entries(m.getElement('a')?.declared.metadata ?? {})).toEqual([
      ['__proto__', ['one']],
      ['constructor', 'ctor'],
      ['owner', 'original'],
    ]);
  });

  it('merging an unrelated key keeps them in the source and on read', () => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
    m.updateElement('a', { metadata: { owner: 'new' } });
    const out = m.serialize()['m.c4'];
    expect(out).toContain("__proto__ ['one']");
    expect(out).toContain("constructor 'ctor'");
    expect(m.validate()).toEqual([]);
    expect(Object.entries(m.getElement('a')?.metadata ?? {})).toEqual([
      ['__proto__', 'one'],
      ['constructor', 'ctor'],
      ['owner', 'new'],
    ]);
  });

  it.each([
    { name: 'into an existing block', fqn: 'a' },
    { name: 'into a new block', fqn: 'b' },
  ])('a patch parsed from JSON can upsert __proto__ $name', ({ fqn }) => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
    const patch = JSON.parse('{"__proto__": "patched"}') as Record<string, string>;
    m.updateElement(fqn, { metadata: patch });
    expect(m.validate()).toEqual([]);
    const metadata = m.getElement(fqn)?.metadata ?? {};
    expect(Object.getOwnPropertyDescriptor(metadata, '__proto__')?.value).toBe('patched');
  });

  it('a patch parsed from JSON can null-delete __proto__', () => {
    const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
    const patch = JSON.parse('{"__proto__": null}') as Record<string, null>;
    m.updateElement('a', { metadata: patch });
    expect(m.validate()).toEqual([]);
    expect(Object.keys(m.getElement('a')?.metadata ?? {})).toEqual(['constructor', 'owner']);
  });
});

describe('metadata keys must form a LikeC4 metadata attribute key', () => {
  // MetadataAttribute: key=Id.  Id is IdTerminal /([a-zA-Z]|_+[a-zA-Z0-9])[-\w]*/
  // or one of the keywords the Id rule lists (e.g. `element`, `model`).  Other
  // keywords (`title`, `link`, `metadata`, ...) are lexed as keywords and are
  // not an Id; BOOLEAN /\b(true|false)\b/ wins over IdTerminal.
  const source = `specification {
  element service
}
model {
  a = service {
    metadata {
      owner 'original'
    }
  }
  b = service
  a -> b 'uses'
}
`;

  const rejected = ['1abc', '-x', '_', '_-', 'title', 'link', 'metadata', 'style', 'true', 'false', 'true-x', 'a b', 'a.b'];
  const accepted = ['team', 'Team1', '_a', '__1', 'a-b', 'x-', 'a_b', 'element', 'model', 'true1', 'false_x', 'version'];

  type Apply = (m: LikeC4Mutator, metadata: Record<string, string>) => void;
  const operations: Array<{ op: string; apply: Apply }> = [
    { op: 'updateElement (existing block)', apply: (m, metadata) => m.updateElement('a', { metadata }) },
    { op: 'updateElement (new block)', apply: (m, metadata) => m.updateElement('b', { metadata }) },
    {
      op: 'addElement',
      apply: (m, metadata) => m.addElement('a', { name: 'c', kind: 'service', title: 'C', metadata }),
    },
    { op: 'addRelationship', apply: (m, metadata) => m.addRelationship('b', 'a', 'calls', { metadata }) },
    {
      op: 'updateRelationship',
      apply: (m, metadata) => m.updateRelationship({ source: 'a', target: 'b' }, { metadata }),
    },
  ];
  const cases = <T>(keys: string[], f: (key: string, op: string, apply: Apply) => T) =>
    keys.flatMap((key) => operations.map(({ op, apply }) => f(key, op, apply)));

  it.each(cases(rejected, (key, op, apply) => ({ key, op, apply })))(
    'rejects key $key in $op and leaves the source unchanged',
    ({ key, apply }) => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
      expect(() => apply(m, { [key]: 'v' })).toThrow();
      expect(m.serialize()['m.c4']).toBe(source);
    },
  );

  it.each(cases(accepted, (key, op, apply) => ({ key, op, apply })))(
    'accepts key $key in $op',
    ({ key, apply }) => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': source });
      apply(m, { [key]: 'v' });
      expect(m.validate()).toEqual([]);
      const out = m.serialize()['m.c4'];
      const reparsed = LikeC4Mutator.fromFiles({ 'm.c4': out });
      expect(reparsed.validate()).toEqual([]);
      expect(out).toContain(`${key} 'v'`);
    },
  );

  it.each(rejected)('generateElement rejects key %s', (key) => {
    expect(() =>
      generateElement({ indent: '', name: 'c', kind: 'service', metadata: { [key]: 'v' } }),
    ).toThrow();
  });
});
