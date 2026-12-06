import { expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/index.js';
import { expectValidLikeC4 } from '../helpers/likec4-model.js';

it.each([
  {
    name: 'the first block in a signature-only file',
    before: '\uFEFF',
    after: '\uFEFFmodel {\n  added = service\n}\n',
  },
  {
    name: 'a CRLF block with no final newline',
    before: '\uFEFFmodel {\r\n  existing = service\r\n}',
    after: '\uFEFFmodel {\r\n  existing = service\r\n  added = service\r\n}',
  },
])('preserves original bytes when adding to $name', async ({ before, after }) => {
  const specification = 'specification { element service }\r\n';
  const mutator = LikeC4Mutator.fromFiles({ 'spec.c4': specification, 'model.c4': before });
  expect(mutator.serialize()).toEqual({ 'spec.c4': specification, 'model.c4': before });
  expect(mutator.addElement(null, { name: 'added', kind: 'service', file: 'model.c4' })).toBe('added');
  const edited = mutator.serialize();
  expect(Buffer.from(edited['model.c4']!)).toEqual(Buffer.from(after));
  expect(edited['spec.c4']).toBe(specification);
  expect(mutator.getElementSource('added')).toBe('added = service');
  await expectValidLikeC4({ ...edited, 'model.c4': edited['model.c4']!.slice(1) });
});
