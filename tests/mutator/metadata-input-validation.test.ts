import { describe, expect, it } from 'vitest';
import { generateElement, LikeC4Mutator, type MetadataInput } from '../../src/index.js';
import { parseMutationsFile } from '../../src/mutations-file.js';

const SOURCE = `specification {
  element service
  deploymentNode host
}
model {
  a = service
  b = service
  a -> b 'existing'
}
deployment {
  prod = host { instanceOf a }
}
`;
const PATHS = [
  [[], 'metadata'],
  [null, 'metadata'],
  ['owner', 'metadata'],
  [{ owner: [] }, 'metadata.owner'],
  [{ owner: '' }, 'metadata.owner'],
  [{ owner: { txt: ' \t ' } }, 'metadata.owner'],
  [{ owner: { md: '\n \n' } }, 'metadata.owner'],
  [{ owner: ['', { md: '\n \n' }] }, 'metadata.owner'],
  [{ owner: ['ok', false] }, 'metadata.owner[1]'],
  [{ 'invalid key': 'valid' }, 'metadata.invalid key'],
  [{ owner: ['ok', { md: 'bad', txt: 'also bad' }] }, 'metadata.owner[1]'],
  [{ owner: ['ok', { txt: 'a\nb' }] }, 'metadata.owner[1]'],
  [{ owner: ['ok', 5] }, 'metadata.owner[1]'],
] as const;

describe('Typed validation paths across library and decoder routes', () => {
  it.each(PATHS)('rejects %j on the exact field before writing', (input, field) => {
    const metadata = input as unknown as MetadataInput;
    const m = LikeC4Mutator.fromFiles({ 'model.c4': SOURCE });
    const originalElement = m.getElement('a');
    const originalRelations = m.getRelationships();
    const originalNode = m.getDeploymentNode('prod');
    const originalInstance = m.getDeploymentInstance('prod.a');
    expect(originalElement).not.toBeNull();
    expect(originalNode).not.toBeNull();
    expect(originalInstance).not.toBeNull();
    expect(originalRelations).toHaveLength(1);
    const calls = [
      () => m.addElement(null, { name: 'newElement', kind: 'service', metadata }),
      () => m.updateElement('a', { metadata }),
      () => m.addElementExtend('a', { file: 'model.c4', metadata }),
      () => m.addRelationship('a', 'b', 'new', { metadata }),
      () => m.updateRelationship({ source: 'a', target: 'b' }, { metadata }),
      () => m.addRelationshipExtend({ source: 'a', target: 'b' }, { file: 'model.c4', metadata }),
      () => m.addDeploymentNode('prod', { name: 'newHost', kind: 'host', metadata }),
      () => m.updateDeploymentInstance('prod.a', { metadata }),
      () => generateElement({ indent: '', name: 'newElement', kind: 'service', metadata }),
    ];
    for (const call of calls) {
      expect(call).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
      expect(m.serialize()['model.c4']).toBe(SOURCE);
      expect(m.getElement('a')).toEqual(originalElement);
      expect(m.getRelationships()).toEqual(originalRelations);
      expect(m.getDeploymentNode('prod')).toEqual(originalNode);
      expect(m.getDeploymentInstance('prod.a')).toEqual(originalInstance);
    }
  });

  it.each(PATHS)('keeps the operation, key and item path of %j in the decoder', (metadata, field) => {
    const ops = [
      { op: 'addElement', id: 'newElement', kind: 'service' },
      { op: 'updateElement', fqn: 'a' },
      { op: 'addElementExtend', fqn: 'a', file: 'model.c4' },
      { op: 'addRelationship', source: 'a', target: 'b', label: 'new' },
      { op: 'updateRelationship', source: 'a', target: 'b' },
      { op: 'addRelationshipExtend', source: 'a', target: 'b', file: 'model.c4' },
      { op: 'updateDeploymentInstance', id: 'prod.a' },
    ];
    for (const op of ops) {
      expect(() => parseMutationsFile({ mutations: [
        { op: 'addElement', id: 'validControl', kind: 'service' }, { ...op, metadata },
      ] })).toThrow(expect.objectContaining({ name: 'MutationsFileError', path: `mutations[1].${field}` }));
    }
  });

  it('allows unset only on a patch and accepts keys in the pinned vocabulary', () => {
    const metadata = { element: null, model: { md: 'replacement' }, true1: ['', 'valid'] };
    expect(() => parseMutationsFile({ mutations: [{ op: 'addElement', id: 'newElement', kind: 'service', metadata }] }))
      .toThrow(expect.objectContaining({ name: 'MutationsFileError', path: 'mutations[0].metadata.element' }));
    expect(() => generateElement({ indent: '', name: 'newElement', kind: 'service', metadata: metadata as unknown as MetadataInput }))
      .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'metadata.element' }));
    const decoded = parseMutationsFile({ mutations: [{ op: 'updateElement', fqn: 'a', metadata }] });
    expect(decoded.mutations[0]).toMatchObject({ metadata });
    const m = LikeC4Mutator.fromFiles({ 'model.c4': SOURCE });
    m.updateElement('a', { metadata: { element: 'prior' } });
    m.updateElement('a', { metadata });
    expect(m.getElement('a')?.metadata).toEqual({ model: 'replacement', true1: 'valid' });
  });
});
