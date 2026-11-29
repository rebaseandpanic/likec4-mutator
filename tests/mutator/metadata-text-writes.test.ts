import { AstUtils } from 'langium';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, type MetadataInput, type MetadataMap } from '../../src/index.js';
import { C4Parser } from '../../src/parser/parser.js';
import { buildLikeC4Model, type LikeC4ModelResult } from '../helpers/likec4-model.js';

const FILES = {
  'model.c4': `specification {
  element service
  deploymentNode host
}
model {
  a = service {
    metadata { inheritedKey 'plain inherited' }
  }
  b = service
  a -> b 'existing'
}
`,
  'deployment.c4': `deployment {
  prod = host {
    vm = host { api = instanceOf a }
    targetVm = host
  }
  prod.vm -> prod.targetVm 'existing deployment'
}
`,
};
const LOGICAL = { source: 'a', target: 'b' };
const DEPLOYED = { source: { id: 'prod.vm' }, target: { id: 'prod.targetVm' } };

type Active = {
  route: string;
  write: (m: LikeC4Mutator, metadata: MetadataInput) => unknown;
  read: (m: LikeC4Mutator) => MetadataMap | undefined;
  computed: (model: LikeC4ModelResult) => Record<string, string | string[]> | undefined;
};

const modelElement = (name: string) => ({
  read: (m: LikeC4Mutator) => m.getElement(name)?.metadata,
  computed: (model: LikeC4ModelResult) => model.elements[name]?.metadata,
});
const modelRelation = (title: string, source = 'a') => ({
  read: (m: LikeC4Mutator) => m.getRelationships({ sourceFqn: source }).find((r) => r.title === title)?.metadata,
  computed: (model: LikeC4ModelResult) => model.relations.find((r) => r.title === title)?.metadata,
});
const node = (id: string) => ({
  read: (m: LikeC4Mutator) => m.getDeploymentNode(id)?.metadata,
  computed: (model: LikeC4ModelResult) => model.deployments.getters[id]?.metadata,
});
const instance = (id: string) => ({
  read: (m: LikeC4Mutator) => m.getDeploymentInstance(id)?.metadata,
  computed: (model: LikeC4ModelResult) => model.deployments.getters[id]?.metadata,
});
const deploymentRelation = (target: string) => ({
  read: (m: LikeC4Mutator) => m.listDeploymentRelationships().find((relation) => relation.target.id === target)?.metadata,
  computed: (model: LikeC4ModelResult) => model.deployments.relations.find((relation) => relation.target.deployment === target)?.metadata,
});

const ROUTES: Active[] = [
  { route: 'addElement', write: (m, metadata) => m.addElement(null, { name: 'c', kind: 'service', metadata }), ...modelElement('c') },
  { route: 'updateElement', write: (m, metadata) => m.updateElement('b', { metadata }), ...modelElement('b') },
  { route: 'addElementExtend', write: (m, metadata) => m.addElementExtend('b', { file: 'model.c4', metadata }), ...modelElement('b') },
  { route: 'addRelationship', write: (m, metadata) => m.addRelationship('b', 'a', 'new', { metadata }), ...modelRelation('new', 'b') },
  { route: 'updateRelationship', write: (m, metadata) => m.updateRelationship(LOGICAL, { metadata }), ...modelRelation('existing') },
  { route: 'addRelationshipExtend', write: (m, metadata) => m.addRelationshipExtend(LOGICAL, { file: 'model.c4', metadata }), ...modelRelation('existing') },
  { route: 'addDeploymentNode', write: (m, metadata) => m.addDeploymentNode('prod', { name: 'newVm', kind: 'host', metadata }), ...node('prod.newVm') },
  { route: 'updateDeploymentNode', write: (m, metadata) => m.updateDeploymentNode('prod.vm', { metadata }), ...node('prod.vm') },
  { route: 'addDeploymentInstance', write: (m, metadata) => m.addDeploymentInstance('prod.vm', { name: 'newApi', element: 'a', metadata }), ...instance('prod.vm.newApi') },
  { route: 'updateDeploymentInstance', write: (m, metadata) => m.updateDeploymentInstance('prod.vm.api', { metadata }), ...instance('prod.vm.api') },
  { route: 'addDeploymentRelationship', write: (m, metadata) => m.addDeploymentRelationship(DEPLOYED.target, DEPLOYED.source, { title: 'new deployment', metadata }), ...deploymentRelation('prod.vm') },
  { route: 'updateDeploymentRelationship', write: (m, metadata) => m.updateDeploymentRelationship(DEPLOYED, { metadata }), ...deploymentRelation('prod.targetVm') },
  { route: 'addDeploymentExtend', write: (m, metadata) => m.addDeploymentExtend('prod.vm', { file: 'deployment.c4', metadata }), ...node('prod.vm') },
];

describe('Existing metadata families and inherited text', () => {
  it.each(ROUTES)('$route writes plain, inferred and tagged text through the same boundary', async ({ write, read, computed }) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    write(m, {
      zTagged: { md: 'tagged scalar' },
      aItems: ['plain item', 'inferred\nitem', { md: 'tagged item' }, { txt: 'forced item' }],
      mInferred: 'inferred\nscalar',
      bPlain: 'plain scalar',
    });
    const expected = {
      zTagged: 'tagged scalar',
      aItems: ['plain item', 'inferred\nitem', 'tagged item', 'forced item'],
      mInferred: 'inferred\nscalar',
      bPlain: 'plain scalar',
    };
    const output = m.serialize();
    const parser = new C4Parser();
    const attrs = Object.values(output).flatMap((text) => {
      const parsed = parser.parse(text);
      expect(parsed.errors).toEqual([]);
      return AstUtils.streamAllContents(parsed.ast).filter((ast) => ast.$type === 'MetadataAttribute').toArray();
    });
    const written = attrs.filter((attr) => Object.hasOwn(expected, (attr as unknown as { key: string }).key));
    expect(written).toMatchObject([
      { key: 'zTagged', value: { markdown: expect.any(String) } },
      { key: 'aItems', value: { values: [
        { text: 'plain item' }, { markdown: expect.any(String) }, { markdown: expect.any(String) }, { text: 'forced item' },
      ] } },
      { key: 'mInferred', value: { markdown: expect.any(String) } },
      { key: 'bPlain', value: { text: 'plain scalar' } },
    ]);
    const result = await buildLikeC4Model(output);
    expect(result.errors).toEqual([]);
    const publicMetadata = read(m);
    expect(publicMetadata).toMatchObject(expected);
    expect(Object.keys(publicMetadata ?? {}).filter((key) => Object.hasOwn(expected, key))).toEqual(['zTagged', 'aItems', 'mInferred', 'bPlain']);
    expect(computed(result)).toMatchObject(expected);
  });

  it('writes a CRLF tagged patch to an inherited-only instance and retains the independent inherited key', async () => {
    const deployment = FILES['deployment.c4'].replaceAll('\n', '\r\n');
    const m = LikeC4Mutator.fromFiles({ ...FILES, 'deployment.c4': deployment });
    expect(m.getDeploymentInstance('prod.vm.api')?.metadata).toEqual({ inheritedKey: 'plain inherited' });
    m.updateDeploymentInstance('prod.vm.api', { metadata: { newKey: { md: 'first\r\nsecond' } } });
    const output = m.serialize();
    expect(output['model.c4']).toBe(FILES['model.c4']);
    expect(output['deployment.c4']!.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
    const expected = { inheritedKey: 'plain inherited', newKey: 'first\r\nsecond' };
    expect(m.getDeploymentInstance('prod.vm.api')?.metadata).toEqual(expected);
    const computed = await buildLikeC4Model(output);
    expect(computed.errors).toEqual([]);
    expect(computed.deployments.getters['prod.vm.api']?.metadata).toEqual(expected);
  });
});
