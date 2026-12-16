import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace, type BlockAddress } from '../../src/index.js';
import { expectRelationshipsAgreeWithLikeC4 } from '../helpers/likec4-model.js';

const file = 'app/m.c4';
const block = { file, index: 1 };
const spec = 'specification { element service relationship calls { color green; line solid; head diamond } deploymentNode zone tag old tag next tag spare }\n';
const model = 'model {\n  a = service\n  b = service\n  a -[calls]-> b\n';
const node = 'deployment {\n  zone prod\n}\n';
const selector = { source: 'a', target: 'b' };
const tags = ['next'];
async function open(source: string, bound: boolean) {
  const files = { [file]: source };
  return bound ? (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: { 'app/.likec4rc': '{name:"app"}' } })).bind('app')
    : LikeC4Mutator.fromFiles(files);
}
function rejected(m: LikeC4Mutator, field: string, write: () => unknown) {
  const before = m.serialize();
  expect(write).toThrow(expect.objectContaining({ field }));
  expect(m.serialize()).toEqual(before);
}

describe.each([false, true])('addressed extensions, bound = %s', bound => {
  it.each([false, true])('matches the first element extension only in the addressed block (row 41) merge = %s', async merge => {
    const prefix = spec + model + '  extend a { #old }\n}\nmodel {\n';
    const body = merge ? '  extend a { #old }\n  extend a { #spare }\n' : '';
    const m = await open(prefix + body + '}\n', bound);
    expect(m.addElementExtend('a', { block, tags })).toEqual({ changedFiles: [file], merged: merge });
    const expected = merge ? '  extend a { #old #next }\n  extend a { #spare }\n' : '  extend a {\n    #next\n  }\n';
    expect(m.serialize()[file]).toBe(prefix + expected + '}\n');
  });

  it.each([
    ['a', 'source'], ['b', 'target'],
  ] as const)('does not merge into a bracket extension bound to another %s (row 42)', async (duplicate, field) => {
    const source = spec + model + '}\nmodel {\n  ' + duplicate + ' = service\n  extend a -[calls]-> b { #old }\n}\n';
    const m = await open(source, bound);
    const receivers = () => m.getRelationships().map(r => [r.sourceFqn, r.targetFqn, r.tags]);
    expect(receivers()).toEqual([['a', 'b', ['old']]]);
    rejected(m, field, () => m.addRelationshipExtend(selector, { block, tags }));
    expect(receivers()).toEqual([['a', 'b', ['old']]]);
    expect(m.addRelationshipExtend(selector, { file, tags })).toEqual({ changedFiles: [file], merged: true });
    expect(m.serialize()[file]).toBe(source.replace('#old', '#old #next'));
  });

  it('merges a reversed bidirectional match and leaves the directed candidate alone (row 42)', async () => {
    const prefix = spec + model + '  a -[calls]<-> b\n}\nmodel {\n  extend a -[calls]-> b { #spare }\n';
    const m = await open(prefix + '  extend b -[calls]<-> a { #old }\n}\n', bound);
    expect(m.addRelationshipExtend({ ...selector, matchBidirectional: true }, { block, tags }))
      .toEqual({ changedFiles: [file], merged: true });
    expect(m.serialize()[file]).toBe(prefix + '  extend b -[calls]<-> a { #old #next }\n}\n');
    expect(m.getRelationships().filter(r => r.tags?.includes('next')).map(r => [r.sourceFqn, r.targetFqn, r.bidirectional]))
      .toEqual([['a', 'b', true]]);
  });

  describe.each(['bracket', 'dot'] as const)('relationship %s (row 42)', kindForm => {
    it.each([false, true])('chooses the first match in this block and preserves receivers, merge = %s', async merge => {
      const prefix = spec + model + '  extend a -[calls]-> b { #old }\n}\nmodel {\n';
      const body = merge ? '  extend a .calls b { #old }\n  extend a -[calls]-> b { #spare }\n' : '';
      const source = prefix + body + '}\n';
      const m = await open(source, bound);
      const ordinary = await open(source, bound);
      ordinary.addRelationshipExtend(selector, { file, kindForm, tags });
      expect(m.addRelationshipExtend(selector, { block, kindForm, tags })).toEqual({ changedFiles: [file], merged: merge });
      const expected = merge ? '  extend a .calls b { #old #next }\n  extend a -[calls]-> b { #spare }\n'
        : kindForm === 'dot' ? '  extend a .calls b {\n    #next\n  }\n' : '  extend a -[calls]-> b {\n    #next\n  }\n';
      expect(m.serialize()[file]).toBe(prefix + expected + '}\n');
      const receivers = (model: LikeC4Mutator) => model.getRelationships().filter(r => r.extendedBy?.some(e => e.tags?.includes('next')))
        .map(r => [r.sourceFqn, r.targetFqn]);
      expect(receivers(m)).toEqual([['a', 'b']]);
      expect(receivers(m)).toEqual(receivers(ordinary));
      await expectRelationshipsAgreeWithLikeC4(m.serialize(), m.getRelationships());
    });

    it('requires consent and checks metadata on other receivers', async () => {
      const source = spec + model + "  a .calls b { metadata { owner 'ops' } }\n}\nmodel {\n}\n";
      const selected = { ...selector, position: { file, line: 5, column: 3 } };
      const m = await open(source, bound);
      for (const opts of [{ file }, { block }]) {
        rejected(m, 'shared', () => m.addRelationshipExtend(selected, { ...opts, tags, kindForm }));
        rejected(m, 'metadata.owner', () => m.addRelationshipExtend(selected, { ...opts, shared: true, kindForm, metadata: { owner: 'other' } }));
      }
      m.addRelationshipExtend(selected, { block, tags, shared: true, kindForm });
      expect(m.getRelationships().map(r => r.tags)).toEqual([tags, tags]);
      await expectRelationshipsAgreeWithLikeC4(m.serialize(), m.getRelationships());
    });

    it('rejects the same spelling at a different physical declaration', async () => {
      const m = await open(spec + model + '}\nmodel {\n  a = service\n}\n', bound);
      rejected(m, 'source', () => m.addRelationshipExtend(selector, { block, tags, kindForm }));
    });
  });
});

type Options = { file?: string; block?: BlockAddress };
const paths = [
  ['element create', (m: LikeC4Mutator, opts: Options) => m.addElementExtend('a', { ...opts, tags }), ''],
  ['element merge', (m: LikeC4Mutator, opts: Options) => m.addElementExtend('a', { ...opts, tags }), '  extend a { #old }\n'],
  ['bracket', (m: LikeC4Mutator, opts: Options) => m.addRelationshipExtend(selector, { ...opts, tags }), ''],
  ['dot', (m: LikeC4Mutator, opts: Options) => m.addRelationshipExtend(selector, { ...opts, tags, kindForm: 'dot' }), ''],
  ['node', (m: LikeC4Mutator, opts: Options) => m.addDeploymentExtend('prod', { ...opts, tags }), ''],
] as const;

it.each([[{ block }, 'block'], [{ block, file }, 'file']] as const)(
  'reports a missing URI after generating an extension in a clean destination (%#)', async (opts, field) => {
    const links = [{ url: '/*x*/' }];
    for (const body of ['', '  extend a { #old }\n']) {
      const m = await open(spec + model + '}\nmodel {\n' + body + '}\n', false);
      rejected(m, field, () => m.addElementExtend('a', { ...opts, links }));
    }
    const m = await open(spec + node + 'deployment {}\n', false);
    rejected(m, field, () => m.addDeploymentExtend('prod', { ...opts, links }));
  },
);

it.each(paths)('checks selector and syntax fields for %s (row 43)', async (path, write, extension) => {
  const source = spec + model + '}\nmodel {\n' + extension + '}\n' + node + 'deployment {\n  extend prod { #old }\n}\n';
  const m = await open(source, false);
  rejected(m, 'file', () => write(m, {}));
  rejected(m, 'block', () => write(m, { block, file: 'other.c4' }));
  write(m, { file, block });
  if (path === 'node') expect(m.serialize()[file]).toBe(source.slice(0, -2) + '  extend prod {\n    #next\n  }\n}\n');
  else expect(m.serialize()[file]).toContain('#next');
  const broken = await open(source + 'views {', false);
  if (path === 'node') {
    expect(() => write(broken, { file })).toThrow(expect.objectContaining({ code: 'INVALID_EDIT_SYNTAX' }));
    expect(broken.serialize()[file]).toBe(source + 'views {');
  }
  const unclosed = await open(spec + model + '}\n' + node + (path === 'node' ? 'deployment {' : 'model {'), false);
  rejected(unclosed, 'block', () => write(unclosed, { block }));
  rejected(unclosed, 'file', () => write(unclosed, { file, block }));
  rejected(broken, 'block', () => write(broken, { block }));
  rejected(broken, 'file', () => write(broken, { file, block }));
  rejected(broken, 'block.index', () => write(broken, { block: { file, index: 2 } }));
  if (path === 'node') rejected(broken, 'node', () => broken.addDeploymentExtend('unknown', { tags, block }));
  else if (path.startsWith('element')) rejected(broken, 'fqn', () => broken.addElementExtend('unknown', { tags, block }));
  else rejected(broken, 'source', () => broken.addRelationshipExtend({ ...selector, source: 'unknown' }, { tags, block }));
});
