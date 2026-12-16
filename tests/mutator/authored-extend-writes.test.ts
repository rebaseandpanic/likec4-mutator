import { describe, expect, it } from 'vitest';
import {
  AuthoredExtendError, InvalidWriteError, LikeC4Mutator, LikeC4Workspace, ReferencedRemovalError, RelationshipAmbiguityError,
} from '../../src/index.js';
import { linkedCatalogueReferences } from '../helpers/likec4-model.js';

const BASE = "specification {\n  element service\n  deploymentNode zone\n  relationship calls\n  relationship alternate\n  tag direct\n  tag old\n  tag keep\n  tag fresh\n}\n"
  + "model {\n  app = service {\n    #direct\n    child = service\n  }\n  ext = service\n  other = service\n}\n"
  + 'deployment {\n  zone prod\n}\n';
const first = '  extend app { #keep }\n';
const second = "  extend app {\n    #old\n    link https://example.com/old\n    metadata { owner 'one' }\n    metadata { owner 'two' private 'hidden' }\n    // Keep this line.\n    worker = service\n  }\n";
const authored = 'model {\n' + first + '  extend other { #direct }\n' + second + '}\n';
const address = { fqn: 'app', file: 'ext.c4', occurrence: 2 };
const clear = { tags: [], links: [], metadata: { owner: null } };

function readApp(mutator: LikeC4Mutator) {
  return { element: mutator.getElement('app'), relationships: mutator.getRelationships() };
}

function reject(mutator: LikeC4Mutator, field: string, write: () => unknown) {
  const before = mutator.serialize();
  const reads = readApp(mutator);
  let error: unknown;
  try {
    write();
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect(error).toMatchObject({ field });
  expect(mutator.serialize()).toEqual(before);
  expect(readApp(mutator)).toEqual(reads);
  return error as InvalidWriteError;
}

async function withReadOnlyExtension(owner: string, extension: string) {
  const workspace = await LikeC4Workspace.fromFiles({
    rootName: 'workspace',
    files: { 'app/base.c4': owner, 'shared/ext.c4': extension },
    configs: { 'app/likec4.config.json': JSON.stringify({ name: 'app', include: { paths: ['../shared'] } }) },
  });
  return workspace.bind('app');
}

describe('authored extension selectors', () => {
  it('reads recovered addresses and refuses to edit their damaged source', () => {
    const damaged = authored + 'model { invalid = }\n';
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': damaged });
    const selected = mutator.getElement('app')!.extendedBy[1]!.address;
    expect(selected).toEqual({ file: 'ext.c4', occurrence: 2 });
    expect(mutator.validate()).not.toEqual([]);
    reject(mutator, 'file', () => mutator.updateElementExtend({ fqn: 'app', ...selected! }, { tags: ['fresh'] }));

    const unrelated = 'model { invalid = }\n';
    const editable = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': authored, 'unrelated.c4': unrelated });
    expect(editable.validate()).not.toEqual([]);
    expect(editable.updateElementExtend(address, { tags: ['fresh'] })).toEqual({ changedFiles: ['ext.c4'] });
    expect(editable.getElement('app')!.extendedBy[1]).toMatchObject({ tags: ['fresh'] });
    expect(editable.serialize()['unrelated.c4']).toBe(unrelated);
  });

  it('uses sole-match omission and reports both candidates when omitted with duplicates', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': authored, 'sole.c4': 'model {\n' + first + '}\n' });
    expect(mutator.updateElementExtend({ fqn: 'app', file: 'sole.c4' }, { tags: ['fresh'] })).toEqual({ changedFiles: ['sole.c4'] });
    const error = reject(mutator, 'occurrence', () => mutator.removeElementExtend({ fqn: 'app', file: 'ext.c4' }));
    const candidates = [
      { file: 'ext.c4', line: 2, column: 3, construct: 'extend-block' },
      { file: 'ext.c4', line: 4, column: 3, construct: 'extend-block' },
    ];
    expect(error).toBeInstanceOf(AuthoredExtendError);
    expect(error).toMatchObject({ reason: 'ambiguous-occurrence', related: candidates });
    const outOfRange = reject(mutator, 'occurrence', () => mutator.removeElementExtend({ ...address, occurrence: 3 }));
    expect(outOfRange).toMatchObject({ reason: 'occurrence-out-of-range', related: candidates });
    expect(mutator.updateElementExtend(address, { tags: ['fresh'] })).toEqual({ changedFiles: ['ext.c4'] });
    expect(mutator.getElement('app')!.extendedBy.filter(entry => entry.file === 'ext.c4').map(entry => entry.tags)).toEqual([['keep'], ['fresh']]);
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])('rejects nonselectable occurrence %s', occurrence => {
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': authored });
    reject(mutator, 'occurrence', () => mutator.removeElementExtend({ ...address, occurrence }));
  });

  it.each([
    { fqn: 'missing', file: 'ext.c4', field: 'fqn', reason: 'indeterminate-extend-set' },
    { fqn: 'ext', file: 'ext.c4', field: 'fqn', reason: 'no-applicable-extend' },
    { fqn: 'app', file: 'absent.c4', field: 'file', reason: undefined },
    { fqn: 'app..child', file: 'ext.c4', field: 'fqn', reason: undefined },
  ])('rejects unmatched selection $fqn in $file', ({ fqn, file, field, reason }) => {
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': authored });
    const error = reject(mutator, field, () => mutator.removeElementExtend({ fqn, file }));
    expect((error as AuthoredExtendError).reason).toBe(reason);
  });

  it.each([null, Object.assign(() => {}, address)])('refuses a non-object extension selector (%s)', selector => {
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': authored });
    reject(mutator, 'file', () => mutator.removeElementExtend(selector as unknown as typeof address));
  });
});

describe('local contribution patches', () => {
  it('patches exactly the element occurrence and clears repeated keys while preserving authored bytes', () => {
    const mixed = '\uFEFF' + authored.replace('model {\n', 'model {\r\n').replace('    // Keep this line.\n', '    // Keep this line.\r\n');
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': mixed });
    const readAddress = mutator.getElement('app')!.extendedBy[1]!.address!;
    expect(readAddress).toEqual({ file: 'ext.c4', occurrence: 2 });
    const selector = { fqn: 'app', ...readAddress };
    const patch = { tags: ['fresh'], links: [{ url: 'https://example.com/new' }], metadata: { owner: 'edited' } };
    expect(mutator.updateElementExtend(selector, patch)).toEqual({ changedFiles: ['ext.c4'] });
    const replacement = mixed.replace('#old', '#fresh').replace('https://example.com/old', 'https://example.com/new')
      .replace("owner 'one'", "owner 'edited'").replace("owner 'two' ", '');
    expect(mutator.serialize()).toEqual({ 'base.c4': BASE, 'ext.c4': replacement });
    expect(mutator.getElement('app')).toMatchObject({ tags: ['direct', 'keep', 'fresh'], metadata: { owner: 'edited' } });

    expect(mutator.updateElementExtend(selector, clear)).toEqual({ changedFiles: ['ext.c4'] });
    const cleared = replacement.replace('    #fresh\n', '').replace('    link https://example.com/new\n', '').replace("metadata { owner 'edited' }", 'metadata { }');
    expect(mutator.serialize()).toEqual({ 'base.c4': BASE, 'ext.c4': cleared });
    const app = mutator.getElement('app')!;
    expect(app.tags).toEqual(['direct', 'keep']);
    expect(app.links).toBeUndefined();
    expect(app.metadata).toBeUndefined();
    expect(app.extendedBy[1]!.metadata).toBeUndefined();
    expect(mutator.getElement('app.worker')?.name).toBe('worker');
    expect(mutator.updateElementExtend(selector, clear)).toEqual({ changedFiles: [] });
    expect(mutator.serialize()['ext.c4']).toBe(cleared);
  });

  it.each([
    {
      placement: 'inside the first wrapper',
      body: "    metadata {\n      owner 'one'\n      // Keep the first wrapper comment.\n    }\n",
      expected: "    metadata {\n      // Keep the first wrapper comment.\n    }\n",
      metadata: { stable: 'base' },
    },
    {
      placement: 'inside a later wrapper',
      body: "    metadata { owner 'one' visible 'local' }\n"
        + "    metadata {\n      owner 'two'\n      // Keep the later wrapper comment.\n    }\n",
      expected: "    metadata { visible 'local' }\n    metadata {\n      // Keep the later wrapper comment.\n    }\n",
      metadata: { stable: 'base', visible: 'local' },
    },
    {
      placement: 'after a later wrapper',
      body: "    metadata { owner 'one' visible 'local' }\n    metadata {\n      owner 'two'\n    } // Keep the wrapper tail.\n",
      // The comment after `}` is the block's (ИНВ-9): the emptied block keeps it and stays (ИНВ-3).
      expected: "    metadata { visible 'local' }\n    metadata {\n    } // Keep the wrapper tail.\n",
      metadata: { stable: 'base', visible: 'local' },
    },
    {
      placement: 'after a key in a later wrapper',
      body: "    metadata { owner 'one' visible 'local' }\n"
        + "    metadata {\n      owner 'two' // Keep the key comment.\n      private 'hidden'\n    }\n",
      expected: "    metadata { visible 'local' }\n"
        + "    metadata {\n      // Keep the key comment.\n      private 'hidden'\n    }\n",
      metadata: { stable: 'base', visible: 'local' },
    },
  ])('keeps an authored metadata comment $placement when deleting a key', ({ body, expected, metadata }) => {
    const base = BASE.replace('    child = service\n', "    metadata { stable 'base' }\n    child = service\n");
    const prefix = 'model {\n' + first + '  extend app {\n';
    const suffix = '  }\n}\n';
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': base, 'ext.c4': prefix + body + suffix });
    expect(mutator.updateElementExtend(address, { metadata: { owner: null } })).toEqual({ changedFiles: ['ext.c4'] });
    expect(mutator.serialize()).toEqual({ 'base.c4': base, 'ext.c4': prefix + expected + suffix });
    expect(mutator.getElement('app')!.metadata).toEqual(metadata);
  });

  it('clears local tags without moving their comment and then inserts the first new tag', () => {
    const header = 'model {\n' + first + '  extend app {\n';
    const tail = '    worker = service\n  }\n}\n';
    const comment = '    // Keep these notes.\n';
    const source = header + '    #old // Keep these notes.\n' + tail;
    const m = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': source });
    expect(m.updateElementExtend(address, { tags: [] })).toEqual({ changedFiles: ['ext.c4'] });
    expect(m.serialize()).toEqual({ 'base.c4': BASE, 'ext.c4': header + comment + tail });
    expect(m.getElement('app')?.tags).toEqual(['direct', 'keep']);
    expect(m.updateElementExtend(address, { tags: ['fresh'] })).toEqual({ changedFiles: ['ext.c4'] });
    expect(m.serialize()).toEqual({ 'base.c4': BASE, 'ext.c4': header + '    #fresh\n' + comment + tail });
    expect(m.getElement('app')?.extendedBy[1]).toMatchObject({
      address: { file: 'ext.c4', occurrence: 2 }, tags: ['fresh'],
    });
  });

  it('refuses element patch and removal in a read-only file even for an empty metadata map', async () => {
    const mutator = await withReadOnlyExtension(BASE, authored);
    const selector = { ...address, file: 'shared/ext.c4' };
    expect(mutator.getElement('app')!.extendedBy[1]!.address).toEqual({ file: selector.file, occurrence: 2 });
    reject(mutator, 'file', () => mutator.updateElementExtend(selector, { metadata: {} }));
    reject(mutator, 'file', () => mutator.removeElementExtend(selector));
  });

  it.each([
    { patch: null, field: 'tags' },
    { patch: 'unexpected', field: 'tags' },
    { patch: {}, field: 'tags' },
    { patch: { style: {} }, field: 'style' },
    { patch: { tags: 'fresh' }, field: 'tags' },
    { patch: { tags: ['keep', 'missing'] }, field: 'tags[1]' },
    { patch: { links: 'https://example.com' }, field: 'links' },
    { patch: { links: [{ url: 'https://example.com' }, { url: 'not a url' }] }, field: 'links[1].url' },
    { patch: { links: [{ url: 'https://example.com', lable: 'Typo' }] }, field: 'links[0].lable' },
    { patch: { metadata: { owner: 7 } }, field: 'metadata.owner' },
  ])('validates the patch field $field', ({ patch, field }) => {
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': authored });
    reject(mutator, field, () => mutator.updateElementExtend(address, patch as Parameters<LikeC4Mutator['updateElementExtend']>[1]));
    expect(mutator.updateElementExtend(address, { metadata: {} })).toEqual({ changedFiles: [] });
  });

  it('reports an invalid tag spelling before looking up its extension owner', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': authored });
    reject(mutator, 'tags[0]', () => mutator.updateElementExtend({ ...address, fqn: 'absent' }, { tags: ['bad tag'] }));
  });
});

const rels = "model {\n  app -[calls]-> ext 'reads'\n  app .calls ext { title 'reads' }\n}\n";
const relationFirst = "  extend app -[calls]-> ext 'reads' { #keep }\n";
const relationSecond = "  extend app .calls ext 'reads' {\n    #old\n    link https://example.com/old\n    metadata { owner 'one' }\n    metadata { private 'hidden' owner 'two' }\n  }\n";
const relExt = 'model {\n' + relationFirst + relationSecond + '}\n';
const match = { source: 'app', target: 'ext', matchKind: 'calls', matchTitle: 'reads' };
const relSelector = { ...match, file: 'ext.c4', occurrence: 2, position: { file: 'rels.c4', line: 2, column: 3 } };

describe('authored relationship extensions', () => {
  it.each([true, false])('refuses divergent effective and physical relationship sets (two blocks: %s)', twoBlocks => {
    const file = 'duplicate.c4';
    const firstBlock = "  extend app -[calls]-> ext 'reads' { #old }\n";
    const secondBlock = "  extend app -[calls]-> ext 'reads' { #keep }\n";
    const relationship = "  app -[calls]-> ext 'reads'\n";
    const input = "specification { element service relationship calls tag old tag keep tag fresh }\n"
      + 'model {\n  app = service\n  ext = service\n' + relationship + (twoBlocks ? firstBlock : '')
      + '}\nmodel {\n  app = service\n' + relationship + secondBlock + '}\n';
    const offset = (text: string) => input.indexOf(text);
    const point = (at: number) => ({ file, line: input.slice(0, at).split('\n').length, column: 3 });
    const positions = [point(offset(relationship)), point(input.lastIndexOf(relationship))];
    const visible = twoBlocks ? [firstBlock, secondBlock] : [secondBlock];
    const mutator = LikeC4Mutator.fromFiles({ [file]: input });
    const reads = mutator.getRelationships();
    expect(reads).toHaveLength(2);
    for (const [i, read] of reads.entries()) {
      expect(read.sourceRange.line + 1).toBe(positions[i]!.line);
      expect(read.extendedBy.map(({ address, sourceRange, tags }) => [
        address, input.slice(sourceRange.offset, sourceRange.end), tags,
      ])).toEqual(visible.map((text, index) => [
        { file, occurrence: index + 1 }, text.trim(), [text === firstBlock ? 'old' : 'keep'],
      ]));
      for (const contribution of read.extendedBy) {
        const selector = { ...match, ...contribution.address!, position: positions[i], shared: true };
        for (const write of [
          () => mutator.updateRelationshipExtend(selector, { tags: ['fresh'] }),
          () => mutator.removeRelationshipExtend(selector),
        ]) {
          const locations = twoBlocks ? visible.map(text => point(offset(text))) : (i === 0 ? [point(offset(secondBlock))] : positions);
          expect(reject(mutator, 'source', write)).toMatchObject({
            name: 'AuthoredExtendError',
            reason: 'indeterminate-extend-set',
            related: expect.arrayContaining(locations.map(location => expect.objectContaining(location))),
          });
        }
      }
    }
  });

  it.each(['source', 'target'] as const)('separates equal-offset $0 declarations in different files', side => {
    const duplicate = side === 'source' ? 'app' : 'ext';
    const declaration = '  ' + duplicate + ' = service\n';
    const statement = "  app -[calls]-> ext 'reads'\n";
    const model = 'model {\n' + declaration + statement;
    const files = {
      'base.c4': BASE.replace('  app = service {\n    #direct\n    child = service\n  }\n', side === 'source' ? '' : '  app = service\n')
        .replace('  ext = service\n', side === 'target' ? '' : '  ext = service\n'),
      'left.c4': model + relationFirst + '}\n', 'right.c4': model + '}\n',
    };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.getRelationships().map(({ tags }) => tags)).toEqual([['keep'], ['keep']]);
    const selector = { ...match, file: 'left.c4', position: { file: 'left.c4', line: 3, column: 3 }, shared: true };
    for (const write of [
      () => m.updateRelationshipExtend(selector, { tags: ['fresh'] }),
      () => m.removeRelationshipExtend(selector),
    ]) {
      const error = reject(m, 'source', write);
      expect(error).toMatchObject({
        reason: 'indeterminate-extend-set',
        related: [
          { file: 'left.c4', line: 3, column: 3, construct: 'relationship' },
          { file: 'right.c4', line: 3, column: 3, construct: 'relationship' },
        ],
      });
    }
  });

  it.each<{
    layout: string;
    contributions: Record<string, string>;
    addresses: Array<{ file: string; occurrence: number }>;
    related: Array<{ file: string; line: number; column: number }>;
  }>([
    {
      layout: 'one contribution file',
      contributions: { 'ext.c4': relExt },
      addresses: [{ file: 'ext.c4', occurrence: 1 }, { file: 'ext.c4', occurrence: 2 }],
      related: [{ file: 'ext.c4', line: 2, column: 3 }, { file: 'ext.c4', line: 3, column: 3 }],
    },
    {
      layout: 'two contribution files supplied in reverse merge order',
      contributions: { 'z-extend.c4': 'model {\n' + relationSecond + '}\n', 'a-extend.c4': 'model {\n' + relationFirst + '}\n' },
      addresses: [{ file: 'a-extend.c4', occurrence: 1 }, { file: 'z-extend.c4', occurrence: 1 }],
      related: [{ file: 'z-extend.c4', line: 2, column: 3 }, { file: 'a-extend.c4', line: 2, column: 3 }],
    },
  ])('applies proven relationship contributions despite an unrelated duplicate ($layout)', ({ contributions, addresses, related }) => {
    const duplicate = 'model { unrelated = service }\n';
    const placement = "model {\n  other -> ext 'Earlier'\n  extend app {\n  }\n  ext = service\n}\n";
    const files = {
      'base.c4': BASE.replace('  ext = service\n', ''), 'rels.c4': rels, ...contributions,
      'placement.c4': placement, 'z1.c4': duplicate, 'z2.c4': duplicate,
    };
    const m = LikeC4Mutator.fromFiles(files);
    const addressToUpdate = addresses[1]!;
    expect(m.updateRelationshipExtend({ ...relSelector, ...addressToUpdate, shared: true }, { tags: ['fresh'] }))
      .toEqual({ changedFiles: [addressToUpdate.file] });
    const reads = () => m.getRelationships().filter(r => r.title === 'reads');
    expect(reads().map(({ tags }) => tags)).toEqual([['keep', 'fresh'], ['keep', 'fresh']]);
    const beforeAdd = { ...files, [addressToUpdate.file]: m.serialize()[addressToUpdate.file] };
    expect(m.serialize()).toEqual(beforeAdd);

    const options = { kind: 'calls', extend: { file: 'placement.c4' } };
    m.addRelationship('app', 'ext', 'reads', { ...options, shared: true });
    expect(m.serialize()).toEqual({
      ...beforeAdd,
      'placement.c4': "model {\n  other -> ext 'Earlier'\n  extend app {\n    -[calls]-> ext 'reads'\n  }\n  ext = service\n}\n",
    });
    expect(m.getRelationships()).toHaveLength(4);
    expect(m.getRelationships().find(r => r.title === 'Earlier')).toMatchObject({ sourceFqn: 'other', targetFqn: 'ext' });
    expect(reads().map(({ sourceFqn, targetFqn }) => [sourceFqn, targetFqn]))
      .toEqual([['app', 'ext'], ['app', 'ext'], ['app', 'ext']]);
    expect(reads().map(({ tags, extendedBy }) => [tags, extendedBy.map(({ address }) => address)])).toEqual(
      Array.from({ length: 3 }, () => [['keep', 'fresh'], addresses]),
    );
    const error = reject(m, 'shared', () => m.addRelationship('app', 'ext', 'reads', options));
    expect(error.related).toMatchObject(related);
  });

  it('requires consent for both recipients and patches or removes just the addressed shared block', () => {
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'rels.c4': rels, 'ext.c4': relExt });
    const candidates = reject(mutator, 'source', () => mutator.updateRelationshipExtend({ ...match, file: 'ext.c4', occurrence: 2 }, clear));
    expect(candidates).toBeInstanceOf(RelationshipAmbiguityError);
    expect((candidates as RelationshipAmbiguityError).candidates.map(({ file, line, column }) => [file, line, column]))
      .toEqual([['rels.c4', 2, 3], ['rels.c4', 3, 3]]);
    expect(mutator.getRelationships()[0]!.extendedBy[1]!.address).toEqual({ file: 'ext.c4', occurrence: 2 });
    for (const write of [
      () => mutator.updateRelationshipExtend(relSelector, clear),
      () => mutator.updateRelationshipExtend(relSelector, { metadata: {} }),
      () => mutator.removeRelationshipExtend(relSelector),
    ]) {
      const error = reject(mutator, 'shared', write);
      expect(error.related?.map(({ file, line, column }) => [file, line, column])).toEqual([['rels.c4', 2, 3], ['rels.c4', 3, 3]]);
    }
    const consented = { ...relSelector, shared: true };
    const unsupported = { tags: ['fresh'], title: 'The title belongs to the relationship' };
    reject(mutator, 'title', () => mutator.updateRelationshipExtend(consented, unsupported));
    reject(mutator, 'tags', () => mutator.updateRelationshipExtend(consented, {}));
    expect(mutator.updateRelationshipExtend(consented, { metadata: {} })).toEqual({ changedFiles: [] });
    expect(mutator.updateRelationshipExtend(consented, clear)).toEqual({ changedFiles: ['ext.c4'] });
    expect(mutator.serialize()['ext.c4']).toBe('model {\n' + relationFirst
      + "  extend app .calls ext 'reads' {\n    metadata { }\n    metadata { private 'hidden' }\n  }\n}\n");
    expect(mutator.getRelationships().map(({ tags, links, metadata }) => [tags, links, metadata]))
      .toEqual([[['keep'], undefined, undefined], [['keep'], undefined, undefined]]);
    expect(mutator.removeRelationshipExtend(consented)).toEqual({ changedFiles: ['ext.c4'] });
    expect(mutator.serialize()['ext.c4']).toBe('model {\n' + relationFirst + '}\n');
  });

  it('refuses a consented relationship patch or removal in a read-only extension file', async () => {
    const mutator = await withReadOnlyExtension(BASE + rels, relExt);
    const pos = { file: 'app/base.c4', line: BASE.split('\n').length + 1, column: 3 };
    const selector = { ...relSelector, position: pos, file: 'shared/ext.c4', shared: true };
    reject(mutator, 'file', () => mutator.updateRelationshipExtend(selector, clear));
    reject(mutator, 'file', () => mutator.removeRelationshipExtend(selector));
  });

  it.each([
    { uncertainty: 'implicit owner', target: 'ext', file: 'uncertain.c4', line: 4,
      text: "model {\n  app = service\n  extend app {\n    -[calls]-> ext 'reads'\n  }\n}\n" },
    { uncertainty: 'lexical endpoint', target: 'known.api', file: 'uncertain.c4', line: 4,
      text: "model { known = service { api = service } }\nmodel { elsewhere = service { api = service } }\nmodel {\n  app -[calls]-> api 'reads'\n}\n" },
    { uncertainty: 'winning kind title', target: 'ext', file: 'z-spec.c4', line: 3,
      text: "specification {\n  relationship calls {\n    title\n  }\n}\nmodel { app -[calls]-> ext }\n" },
  ])('refuses when $uncertainty could change the recipients', ({ uncertainty, target, file, line, text }) => {
    const declaration = "  app -[calls]-> " + target + " 'reads'\n";
    const owner = BASE.replace('  ext = service\n', '  ext = service\n' + declaration);
    const block = "  extend app -[calls]-> " + target + " 'reads' { #old }\n";
    const extension = 'model {\n' + block + '}\n';
    const inOwner = uncertainty === 'implicit owner';
    const ownerWithExtension = owner.replace(declaration, declaration + block);
    const files = inOwner ? { 'base.c4': ownerWithExtension, [file]: text } : { 'base.c4': owner, 'ext.c4': extension, [file]: text };
    const mutator = LikeC4Mutator.fromFiles(files);
    const position = { file: 'base.c4', line: owner.slice(0, owner.indexOf(declaration)).split('\n').length, column: 3 };
    const selector = { ...match, target, file: inOwner ? 'base.c4' : 'ext.c4', position, occurrence: 1, shared: true };
    for (const write of [() => mutator.updateRelationshipExtend(selector, clear), () => mutator.removeRelationshipExtend(selector)]) {
      const error = reject(mutator, 'source', write);
      expect(error).toBeInstanceOf(AuthoredExtendError);
      expect(error).toMatchObject({ reason: 'indeterminate-extend-set',
        related: expect.arrayContaining([expect.objectContaining({ file, line })]) });
    }
    if (inOwner) {
      const certain = LikeC4Mutator.fromFiles({ 'base.c4': ownerWithExtension });
      expect(certain.updateRelationshipExtend(selector, { tags: ['fresh'] })).toEqual({ changedFiles: ['base.c4'] });
      expect(certain.serialize()['base.c4']).toBe(ownerWithExtension.replace(block, block.replace('#old', '#fresh')));
    }
  });

  const unrelatedDiagnostic = 'model { unrelated = }\n';
  it.each<{ position: string; declarations: string; extra: Record<string, string>; line: number }>([
    { position: 'in another file', declarations: rels, extra: { 'diagnostic.c4': unrelatedDiagnostic }, line: 2 },
    { position: 'before the header', declarations: unrelatedDiagnostic + rels, extra: {}, line: 3 },
    { position: 'after the header', declarations: rels + unrelatedDiagnostic, extra: {}, line: 2 },
  ])('edits a complete recipient set despite an unrelated diagnostic $position', ({ declarations, extra, line }) => {
    const extension = 'model {\n' + relationFirst + '}\n';
    const files = { 'base.c4': BASE, 'rels.c4': declarations, 'ext.c4': extension, ...extra };
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.validate()).not.toEqual([]);
    expect(mutator.updateRelationshipExtend({
      ...relSelector, occurrence: 1, shared: true, position: { file: 'rels.c4', line, column: 3 },
    }, { tags: ['fresh'] })).toEqual({ changedFiles: ['ext.c4'] });
    expect(mutator.getRelationships().map(({ tags }) => tags)).toEqual([['fresh'], ['fresh']]);
    expect(mutator.serialize()).toEqual({ ...files, 'ext.c4': extension.replace('#keep', '#fresh') });
  });

  it.each([
    { axis: 'endpoint name', candidate: "app -[calls]-> absent 'reads'" },
    { axis: 'kind', candidate: "app -[alternate]-> api 'reads'" },
    { axis: 'explicit title', candidate: "app -[calls]-> api 'different'" },
    { axis: 'direction', candidate: "app -[calls]<-> api 'reads'" },
  ])('excludes an incomplete recipient by its known $axis', ({ candidate }) => {
    const owner = BASE + "model {\n  known = service { api = service }\n  app -[calls]-> known.api 'reads'\n}\n";
    const reference = "model {\n  elsewhere = service { api = service }\n  " + candidate + "\n}\n";
    const extension = "model {\n  extend app -[calls]-> known.api 'reads' { #old }\n}\n";
    const files = { 'base.c4': owner, 'uncertain.c4': reference, 'ext.c4': extension };
    const m = LikeC4Mutator.fromFiles(files);
    const selector = { ...match, target: 'known.api', file: 'ext.c4' };
    expect(m.updateRelationshipExtend(selector, { tags: ['fresh'] })).toEqual({ changedFiles: ['ext.c4'] });
    expect(m.serialize()).toEqual({ ...files, 'ext.c4': extension.replace('#old', '#fresh') });
    expect(m.getRelationships()).toEqual(expect.arrayContaining([
      expect.objectContaining({ targetFqn: 'known.api', title: 'reads', tags: ['fresh'] }),
    ]));
  });

  it('patches the shared block of reverse-written bidirectional recipients with a short endpoint', () => {
    const base = BASE + "model {\n  known = service { api = service }\n  app -[calls]<-> api 'reads'\n}\n";
    const reverse = "model {\n  known.api -[calls]<-> app 'reads'\n}\n";
    const extension = "model {\n  extend app -[calls]<-> known.api 'reads' { #old }\n}\n";
    const files = { 'base.c4': base, 'reverse.c4': reverse, 'ext.c4': extension };
    const m = LikeC4Mutator.fromFiles(files);
    const selector = {
      ...match, target: 'known.api', file: 'ext.c4', matchBidirectional: true, shared: true,
      position: { file: 'reverse.c4', line: 2, column: 3 },
    };
    expect(m.updateRelationshipExtend(selector, { tags: ['fresh'] })).toEqual({ changedFiles: ['ext.c4'] });
    expect(m.serialize()).toEqual({ ...files, 'ext.c4': extension.replace('#old', '#fresh') });
    expect(m.getRelationships()).toMatchObject([
      { sourceFqn: 'app', targetFqn: 'known.api', bidirectional: true, tags: ['fresh'] },
      { sourceFqn: 'known.api', targetFqn: 'app', bidirectional: true, tags: ['fresh'] },
    ]);
  });

  it('keeps different kind, title, direction and imported physical targets isolated', async () => {
    const providers = 'specification { element service }\nmodel { remote = service { leaf = service } }\n';
    const written = "import remote from 'alpha'\nmodel {\n  extend app -[calls]-> remote.leaf 'reads' { #old }\n"
      + "  extend app -[alternate]-> remote.leaf 'reads' { #keep }\n  extend app -[calls]-> remote.leaf 'writes' { #keep }\n"
      + "  extend remote.leaf -[calls]<-> app 'reads' { #keep }\n}\n";
    const betaWrites = "import remote from 'beta'\nmodel {\n  app -[calls]-> remote.leaf 'reads'\n  extend app -[calls]-> remote.leaf 'reads' { #keep }\n}\n";
    const files = {
      'alpha/model.c4': providers, 'beta/model.c4': providers,
      'app/ext.c4': written, 'app/beta.c4': betaWrites,
      'app/base.c4': "import remote from 'alpha'\n" + BASE + "model {\n  app -[calls]-> remote.leaf 'reads'\n"
        + "  app -[alternate]-> remote.leaf 'reads'\n  app -[calls]-> remote.leaf 'writes'\n  app -[calls]<-> remote.leaf 'reads'\n}\n",
    };
    const configs = Object.fromEntries(['app', 'alpha', 'beta'].map(name => [name + '/likec4.config.json', JSON.stringify({ name })]));
    const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
    const selector = { ...match, target: '@alpha.remote.leaf', matchBidirectional: false, ...app.getRelationships()
      .find(r => r.targetFqn === '@alpha.remote.leaf' && r.kind === 'calls' && !r.bidirectional && r.title === 'reads')!.extendedBy[0]!.address! };
    expect(selector).toMatchObject({ file: 'app/ext.c4', occurrence: 1 });
    expect(app.updateRelationshipExtend(selector, { tags: ['fresh'] })).toEqual({ changedFiles: ['app/ext.c4'] });
    expect(app.serialize()).toEqual({ ...files, 'app/ext.c4': written.replace('#old', '#fresh') });
    const values = app.getRelationships().map(r => [r.targetFqn, r.title, r.kind, r.bidirectional, r.tags]);
    expect(values).toHaveLength(5);
    expect(values).toEqual(expect.arrayContaining([
      ['@alpha.remote.leaf', 'reads', 'calls', false, ['fresh']],
      ['@alpha.remote.leaf', 'reads', 'alternate', false, ['keep']],
      ['@alpha.remote.leaf', 'writes', 'calls', false, ['keep']],
      ['@alpha.remote.leaf', 'reads', 'calls', true, ['keep']],
      ['@beta.remote.leaf', 'reads', 'calls', false, ['keep']],
    ]));
  });
});

const removable = "  extend app {\n    worker = service\n    -> ext 'owned'\n  }\n";
const removeSource = 'model {\n' + first + '  // A separated comment.\n\n' + removable + '  extend app { #old }\n}\n';
const removeSelector = { fqn: 'app', file: 'ext.c4', occurrence: 2 };

describe('removing one authored element extension', () => {
  it('cuts only the selected block with its child and implicit edge and shifts the survivor ordinal', () => {
    const direct = '  app = service {\n    #direct\n    child = service\n  }\n';
    const selected = removable.replace("    -> ext 'owned'\n", "    -> ext 'owned'\n    -> missing 'unresolved'\n");
    const source = removeSource.replace('model {\n', 'model {\n' + direct).replace(removable, selected);
    const files = {
      'base.c4': BASE.replace(direct, ''),
      'ext.c4': source,
      'foreign.c4': "model {\n  extend other { #direct }\n  other -> app.child 'uses direct child'\n}\n",
      // Removing an owner of this unrecovered name would be unsafe.
      'notes.c4': 'model {}\nchild\n',
    };
    const mutator = LikeC4Mutator.fromFiles(files);
    const external = { sourceFqn: 'other', targetFqn: 'app.child', title: 'uses direct child' };
    expect(mutator.validate()).not.toEqual([]);
    expect(mutator.getElement('app.worker')?.name).toBe('worker');
    expect(mutator.getRelationships()).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceFqn: 'app', targetFqn: 'ext', title: 'owned' }), expect.objectContaining(external),
    ]));
    expect(mutator.getElement('app')!.extendedBy[2]!.address).toEqual({ file: 'ext.c4', occurrence: 3 });
    expect(mutator.removeElementExtend(removeSelector)).toEqual({ changedFiles: ['ext.c4'] });
    expect(mutator.serialize()).toEqual({ ...files, 'ext.c4': source.replace(selected, '') });
    expect(mutator.getElement('app.worker')).toBeNull();
    expect(mutator.getElementSource('app.child')).toBe('child = service');
    expect(mutator.getRelationships()).toMatchObject([external]);
    expect(mutator.getElement('app')!.extendedBy[1]).toMatchObject({
      address: { file: 'ext.c4', occurrence: 2 }, tags: ['old'],
    });
  });

  const dependent = '  other -> app.worker\n';
  it.each([
    {
      description: 'relationship endpoint', file: 'dependent.c4', source: 'model {\n' + dependent + '}\n',
      line: 2, column: 12, role: 'relationship-endpoint',
    },
    {
      description: 'extension header', file: 'dependent.c4', source: 'model {\n  extend app.worker { #old }\n}\n',
      line: 2, column: 10, role: 'extend-element-target',
    },
    {
      description: 'view origin', file: 'dependent.c4', source: 'views {\n  view worker of app.worker {\n    include *\n  }\n}\n',
      line: 2, column: 18, role: 'view-of',
    },
    {
      description: 'dynamic step', file: 'dependent.c4', source: 'views {\n  dynamic view flow {\n    other -> app.worker\n  }\n}\n',
      line: 3, column: 14, role: 'step-endpoint',
    },
    {
      description: 'relationship before the cut', file: 'ext.c4', source: removeSource.replace('model {\n', 'model {\n' + dependent),
      line: 2, column: 12, role: 'relationship-endpoint',
    },
    {
      description: 'relationship after the cut', file: 'ext.c4', source: removeSource.slice(0, -2) + dependent + '}\n',
      line: 10, column: 12, role: 'relationship-endpoint',
    },
    {
      // The endpoint at offset 65 falls strictly within the cut's range in ext.c4.
      description: 'relationship in another file at an overlapping offset', file: 'dependent.c4',
      source: 'model {\n' + ' '.repeat(48) + 'other -> app.worker\n}\n',
      line: 2, column: 58, role: 'relationship-endpoint',
    },
  ])('rejects an external $description of a declaration owned by the block', ({ file, source, line, column, role }) => {
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': removeSource, [file]: source });
    const error = reject(mutator, 'fqn', () => mutator.removeElementExtend(removeSelector));
    expect(error).toBeInstanceOf(ReferencedRemovalError);
    expect(error).toMatchObject({ references: [{ file, line, column, role, cascadable: false }] });
  });

  it('protects a configured consumer referencing an imported child of the selected block', async () => {
    const extension = 'provider/ext.c4';
    const consumer = 'consumer/base.c4';
    const workspace = await LikeC4Workspace.fromFiles({
      rootName: 'workspace',
      files: { 'provider/base.c4': BASE, [extension]: removeSource,
        [consumer]: "import app from 'provider'\nspecification { element service }\nmodel {\n  client = service\n  client -> app.worker\n}\n" },
      configs: { 'provider/likec4.config.json': '{name:"provider"}', 'consumer/likec4.config.json': '{name:"consumer"}' },
    });
    const mutator = workspace.bind('provider');
    const error = reject(mutator, 'fqn', () => mutator.removeElementExtend({ ...removeSelector, file: extension }));
    expect(error.related).toEqual(expect.arrayContaining([expect.objectContaining({ file: consumer, line: 5, column: 13 })]));
  });

  it('rejects rebinding an equal-text FQN and rejects relevant unrecovered names', () => {
    const selected = "model {\n  extend app {\n    worker = service 'Original'\n  }\n  worker -> ext 'External'\n}\n";
    const duplicate = "model {\n  extend app { worker = service 'Other declaration' }\n}\n";
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': selected, 'alternate.c4': duplicate });
    expect(mutator.getRelationships()).toMatchObject([{ sourceFqn: 'app.worker', targetFqn: 'ext', title: 'External' }]);
    reject(mutator, 'fqn', () => mutator.removeElementExtend({ fqn: 'app', file: 'ext.c4' }));

    const uncertain = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': removeSource, 'incomplete.c4': 'model {}\nworker\n' });
    expect(uncertain.validate()).not.toEqual([]);
    reject(uncertain, 'fqn', () => uncertain.removeElementExtend(removeSelector));
  });

  const receivers = [
    { survivor: 'none', placement: 'before the cut' },
    { survivor: 'none', placement: 'after the cut' },
    { survivor: 'explicit', placement: 'after the cut' },
    { survivor: 'implicit in element', placement: 'after the cut' },
    { survivor: 'implicit in extension', placement: 'after the cut' },
  ];
  it.each(receivers)('checks the last relationship match ($survivor, $placement)', ({ survivor, placement }) => {
    const matching = "  extend app -> ext 'owned' { #keep }\n";
    const unused = "  extend app -> ext 'unused' { #old }\n";
    const remaining = survivor === 'implicit in extension'
      ? removeSource.replace('  extend app { #old }\n', "  extend app {\n    #old\n    -> ext 'owned'\n  }\n")
      : removeSource;
    const source = placement === 'before the cut'
      ? remaining.replace(removable, matching + removable)
      : remaining.slice(0, -2) + matching + unused + '}\n';
    const base = survivor === 'implicit in element'
      ? BASE.replace('    child = service\n', "    child = service\n    -> ext 'owned'\n")
      : BASE;
    const expected = source.replace(removable, '');
    const offset = expected.indexOf(matching.trim());
    const otherBlock = matching.trim().replace("'owned'", "'other'");
    const otherRelation = "other -> ext 'Unrelated'";
    const model = 'model {\n';
    const files = {
      'base.c4': base, 'ext.c4': source,
      'survivor.c4': survivor === 'explicit' ? "model {\n  app -> ext 'owned'\n}\n" : 'model {}\n',
      'collision.c4': model + ' '.repeat(offset - model.length) + otherBlock + '\n}\n',
      'unrelated.c4': model + ' '.repeat(offset + otherBlock.length - otherRelation.length - model.length) + otherRelation + '\n}\n',
    };
    const mutator = LikeC4Mutator.fromFiles(files);
    if (survivor === 'none') {
      const error = reject(mutator, 'fqn', () => mutator.removeElementExtend(removeSelector));
      const line = source.slice(0, source.indexOf(matching)).split('\n').length;
      expect(error).toMatchObject({
        references: [{ file: 'ext.c4', line, column: 3, role: 'extend-relationship-endpoint', cascadable: false }],
      });
      return;
    }
    expect(mutator.removeElementExtend(removeSelector)).toEqual({ changedFiles: ['ext.c4'] });
    expect(mutator.serialize()).toEqual({ ...files, 'ext.c4': expected });
    expect(mutator.getRelationships({ sourceFqn: 'app' })).toMatchObject([{ sourceFqn: 'app', targetFqn: 'ext', title: 'owned', tags: ['keep'], extendedBy: [{
      address: { file: 'ext.c4', occurrence: 1 },
      sourceRange: { offset },
    }] }]);
  });

  it.each([false, true])('checks newly resolved relationships against surviving extensions (match: %s)', async matching => {
    const base = BASE.replace('    child = service\n', '    right = service { worker = service }\n');
    const removed = 'model {\n  extend app {\n    left = service { worker = service }\n  }\n}\n';
    const birth = "model {\n  other -> app.worker 'reads'\n}\n";
    const surviving = "model {\n  extend other -> app.right.worker '" + (matching ? 'reads' : 'unmatched') + "' { #keep }\n}\n";
    const files = { 'base.c4': base, 'ext.c4': removed, 'edges.c4': birth, 'survivor.c4': surviving };
    const prospective = { ...files, 'ext.c4': 'model {\n}\n' };
    const target = (linked: Awaited<ReturnType<typeof linkedCatalogueReferences>>) =>
      linked.filter(r => r.file === 'edges.c4' && r.text === 'app.worker').map(r => r.target);
    expect(target(await linkedCatalogueReferences(files))).toEqual([null]);
    expect(target(await linkedCatalogueReferences(prospective))).toEqual([{ model: 'app.right.worker' }]);

    const mutator = LikeC4Mutator.fromFiles(files);
    const selector = { fqn: 'app', file: 'ext.c4', occurrence: 1 };
    if (matching) {
      expect(reject(mutator, 'fqn', () => mutator.removeElementExtend(selector))).toMatchObject({
        name: 'ReferencedRemovalError',
        references: [{ file: 'edges.c4', line: 2, column: 3, role: 'relationship-endpoint', cascadable: false }],
      });
    } else {
      expect(mutator.removeElementExtend(selector)).toEqual({ changedFiles: ['ext.c4'] });
      expect(mutator.serialize()).toEqual(prospective);
      expect(mutator.getRelationships()).toMatchObject([{ targetFqn: 'app.right.worker', extendedBy: [] }]);
    }
  });

  it.each([false, true])('checks receivers of imported descendants in the consumer (match: %s)', async matching => {
    const declaration = 'provider/model.c4';
    const removed = 'provider/ext.c4';
    const consumer = 'consumer/model.c4';
    const files = {
      [declaration]: 'specification { element service }\nmodel { app = service { right = service { worker = service } } }\n',
      [removed]: 'model {\n  extend app {\n    left = service { worker = service }\n  }\n}\n',
      [consumer]: "import app from 'provider'\nspecification { element service tag keep }\nmodel {\n"
        + "  client = service\n  client -> app.worker 'reads'\n  extend client -> app.right.worker '"
        + (matching ? 'reads' : 'unmatched') + "' { #keep }\n}\n",
    };
    const configs = { 'provider/likec4.config.json': '{"name":"provider"}', 'consumer/likec4.config.json': '{"name":"consumer"}' };
    const open = (sources: Record<string, string>) => LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs });
    const workspace = await open(files);
    const provider = workspace.bind('provider');
    const consumerModel = workspace.bind('consumer');
    expect(consumerModel.getRelationships()).toMatchObject([{ targetFqn: 'app.worker', extendedBy: [] }]);
    const selector = { fqn: 'app', file: removed, occurrence: 1 };
    const prospective = { ...files, [removed]: 'model {\n}\n' };
    const after = (await open(prospective)).bind('consumer');
    expect(after.getRelationships()).toMatchObject([{
      targetFqn: '@provider.app.right.worker',
      extendedBy: matching ? [{ file: consumer, tags: ['keep'] }] : [],
    }]);
    if (matching) {
      expect(reject(provider, 'fqn', () => provider.removeElementExtend(selector))).toMatchObject({
        name: 'ReferencedRemovalError',
        references: [{ file: consumer, line: 5, column: 3, role: 'relationship-endpoint', cascadable: false }],
      });
    } else {
      expect(provider.removeElementExtend(selector)).toEqual({ changedFiles: [removed] });
      expect(provider.serialize()).toEqual(prospective);
    }
  });

  it('refuses an affected surviving block with an unprovable recipient set', () => {
    const extension = "model {\n  extend app {\n    -> known.api 'uses'\n  }\n}\n";
    const uncertain = "model { known = service { api = service } }\nmodel { elsewhere = service { api = service } }\n"
      + "model {\n  app -> api 'uses'\n}\n";
    const mutator = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': extension,
      'matches.c4': "model {\n  extend app -> known.api 'uses' { #keep }\n}\n", 'uncertain.c4': uncertain });
    const error = reject(mutator, 'fqn', () => mutator.removeElementExtend({ fqn: 'app', file: 'ext.c4' }));
    expect(error).toMatchObject({ reason: 'indeterminate-extend-set',
      related: expect.arrayContaining([expect.objectContaining({ file: 'uncertain.c4', line: 4 })]) });
  });
});

describe('SDK extension placement input', () => {
  const extend = { file: 'ext.c4', occurrence: 2 };
  const options = { name: 'added', kind: 'service', extend };
  const nullAddress = null as unknown as typeof extend;
  const unexpected = { ...extend, unexpected: true };
  const invalidParent = 'app..child';
  const deploymentAddress = { node: 'prod', file: 'ext.c4' };
  const nullDeploymentAddress = null as unknown as typeof deploymentAddress;
  const endpoints = [{ id: 'prod' }, { id: 'sink' }] as const;
  const relationshipSelector = { ...relSelector, file: 'relationship-ext.c4', shared: true };
  const malformedSelectors = [
    ...(['source', 'target'] as const).flatMap(field => [relationshipSelector.position, { ...relationshipSelector.position, line: 99 }]
      .map(position => ({ field, selector: { ...relationshipSelector, position, [field]: 'app..child' } }))),
    ...[
      { field: 'matchTitle', value: 1 },
      { field: 'matchKind', value: false },
      { field: 'matchBidirectional', value: 'yes' },
      { field: 'shared', value: 1 },
      { field: 'file', value: '' },
    ].map(({ field, value }) => ({ field, selector: { ...relationshipSelector, [field]: value } as typeof relationshipSelector })),
  ];
  const placements: Array<{ title: string; field: string; run: (mutator: LikeC4Mutator) => unknown }> = [
    { title: 'logical add with a null address', field: 'extend', run: m => m.addElement('app', { ...options, extend: nullAddress }) },
    { title: 'logical move with a null address', field: 'extend', run: m => m.moveElement('app.child', { parent: 'app', extend: nullAddress }) },
    { title: 'logical add with an unknown address key', field: 'extend.unexpected', run: m => m.addElement('app', { ...options, extend: unexpected }) },
    { title: 'logical move with an unknown address key', field: 'extend.unexpected', run: m => m.moveElement('app.child', { parent: 'app', extend: unexpected }) },
    { title: 'logical add with a malformed parent', field: 'parent', run: m => m.addElement(invalidParent, options) },
    { title: 'logical move with a malformed parent', field: 'parent', run: m => m.moveElement('app.child', { parent: invalidParent, extend }) },
    { title: 'logical move with a malformed source', field: 'fqn', run: m => m.moveElement('app.child }', { parent: 'app', extend }) },
    { title: 'malformed move source before destination lookup', field: 'fqn', run: m => m.moveElement('app..child', {
      parent: 'app', extend: { file: 'missing.c4' },
    }) },
    { title: 'logical add without parent', field: 'parent', run: m => m.addElement(null, options) },
    { title: 'logical add with file', field: 'file', run: m => m.addElement('app', { ...options, file: 'base.c4' }) },
    { title: 'logical move with file', field: 'file', run: m => m.moveElement('app.child', { parent: 'app', extend, file: 'base.c4' }) },
    { title: 'logical relationship with file', field: 'file', run: m => m.addRelationship('app', 'ext', undefined, { extend, file: 'base.c4' }) },
    { title: 'logical relationship with top placement', field: 'placement', run: m => m.addRelationship('app', 'ext', undefined, { extend, placement: 'top' }) },
    { title: 'logical relationship with a null address', field: 'extend', run: m => m.addRelationship('app', 'ext', undefined, { extend: nullAddress }) },
    { title: 'logical relationship with an extra key', field: 'extend.extra', run: m => {
      const addressWithExtra = { ...extend, extra: true };
      return m.addRelationship('app', 'ext', undefined, { extend: addressWithExtra });
    } },
    { title: 'logical relationship with a malformed source', field: 'source', run: m => m.addRelationship('app..child', 'ext', undefined, { extend }) },
    { title: 'logical relationship with a malformed target', field: 'target', run: m => m.addRelationship('app', 'ext..target', undefined, { extend }) },
    { title: 'logical relationship with an unloaded file', field: 'extend.file', run: m => m.addRelationship('app', 'ext', 'New relationship', {
      extend: { file: 'missing.c4' },
    }) },
    { title: 'deployment root with extend', field: 'parent', run: m => m.addDeploymentNode(null, { ...options, kind: 'zone' }) },
    { title: 'deployment child with file', field: 'file', run: m => m.addDeploymentNode('prod', { ...options, kind: 'zone', file: 'base.c4' }) },
    { title: 'deployment child with a redundant owner', field: 'extend.node', run: m => m.addDeploymentNode('prod', { ...options, kind: 'zone', extend: deploymentAddress }) },
    { title: 'deployment child with an extra address key', field: 'extend.unexpected', run: m => m.addDeploymentNode('prod', { ...options, kind: 'zone', extend: unexpected }) },
    { title: 'deployment instance with a redundant owner', field: 'extend.node', run: m => m.addDeploymentInstance('prod', { element: 'app', extend: deploymentAddress }) },
    { title: 'malformed instance owner before file conflict', field: 'node', run: m => m.addDeploymentInstance('prod..bad', {
      extend, element: 'app', file: 'base.c4',
    } as unknown as Parameters<LikeC4Mutator['addDeploymentInstance']>[1]) },
    { title: 'deployment instance with file', field: 'file', run: m => m.addDeploymentInstance('prod', {
      extend, element: 'app', file: 'base.c4',
    } as unknown as Parameters<LikeC4Mutator['addDeploymentInstance']>[1]) },
    { title: 'deployment relationship with file', field: 'file', run: m => m.addDeploymentRelationship(...endpoints, {
      extend: { ...extend, node: 'prod' }, file: 'base.c4',
    }) },
    { title: 'deployment relationship without owner', field: 'extend.node', run: m => m.addDeploymentRelationship(...endpoints, {
      extend,
    } as unknown as Parameters<LikeC4Mutator['addDeploymentRelationship']>[2]) },
    { title: 'deployment relationship with a null address', field: 'extend', run: m => m.addDeploymentRelationship(...endpoints, { extend: nullDeploymentAddress }) },
    { title: 'deployment relationship with an extra key', field: 'extend.extra', run: m => {
      const addressWithExtra = { ...deploymentAddress, extra: true };
      return m.addDeploymentRelationship(...endpoints, { extend: addressWithExtra });
    } },
    ...malformedSelectors.map(({ field, selector }) => ({
      title: 'relationship patch with an invalid selector (position line ' + selector.position.line + ')',
      field,
      run: (m: LikeC4Mutator) => m.updateRelationshipExtend(selector, { tags: ['fresh'] }),
    })),
  ];
  it.each(placements)('refuses $title on $field', ({ field, run }) => {
    const mutator = LikeC4Mutator.fromFiles({
      'base.c4': BASE.replace('  zone prod\n', '  zone prod\n  zone sink\n'),
      'ext.c4': authored + 'deployment {\n  extend prod {}\n}\n',
      'rels.c4': rels,
      'relationship-ext.c4': relExt,
    });
    reject(mutator, field, () => run(mutator));
  });

  it('requires a parent when moving into an extension and retains ordinary top-level moves', () => {
    const files = { 'base.c4': BASE, 'ext.c4': authored };
    const mutator = LikeC4Mutator.fromFiles(files);
    reject(mutator, 'parent', () => mutator.moveElement('app.child', { parent: null, extend }));
    const ordinary = LikeC4Mutator.fromFiles(files);
    expect(ordinary.moveElement('app.child', { parent: null })).toEqual({ fqn: 'child', changedFiles: ['base.c4'] });
    expect(ordinary.getElement('app.child')).toBeNull();
    expect(ordinary.getElement('child')?.fqn).toBe('child');
  });
});
