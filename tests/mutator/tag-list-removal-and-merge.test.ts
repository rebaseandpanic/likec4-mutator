import { describe, expect, it } from 'vitest';
import { LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { buildLikeC4Model, parsedViews } from '../helpers/likec4-model.js';
import { TAG_FILE, TAG_OWNERS } from '../helpers/tag-owners.js';

/**
 * lc4m-15.81 US-2 for tag lists: a list removed by an update keeps the
 * comments it owns, each on its own line inside the enclosing body (SC-002).
 * US-4 for extension merges: added tags read last, before a `;` (ИНВ-4 (a)
 * and (b)).  A no-op tag write keeps the file and its content-bound
 * addresses (SC-004, ОСТ-2-4).
 */

const SPEC = 'specification {\n  element service\n  relationship rel\n  deploymentNode vm\n  tag a\n  tag b\n  tag c\n  tag d\n}\n';

async function valid(text: string) {
  const model = await buildLikeC4Model({ [TAG_FILE]: text });
  expect(model.errors).toEqual([]);
  return model;
}

describe('tags: [] keeps the list\'s comment on its own line (US-2, SC-002 cases 1 and 2)', () => {
  it.each(TAG_OWNERS.flatMap((owner) => ['// x', '/* x */'].map((comment) => [owner.name, comment, owner] as const)))(
    '%s with %s', async (_, comment, owner) => {
      const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: owner.text(`#a, #b ${comment}`) });
      owner.write(m, []);
      const text = m.serialize()[TAG_FILE]!;
      // Alone on its line: at the list's indentation.  After a relationship header: on its own line after it.
      expect(text).toBe(owner.header
        ? owner.text('#a, #b').replace(" 'r' #a, #b", ` 'r'\n${owner.indent}${comment}`)
        : owner.text(comment));
      expect(text.split(comment).length - 1).toBe(1);
      expect(owner.read(m) ?? []).toEqual([]);
      await valid(text);
    },
  );

  it('keeps the comment of a body list removed because the header list is replaced', async () => {
    const before = `${SPEC}model {\n  x = service\n  y = service\n  x -> y #a {\n    #b // body note\n  }\n}\n`;
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: before });
    m.updateRelationship({ source: 'x', target: 'y' }, { tags: ['b'] });
    const text = m.serialize()[TAG_FILE]!;
    expect(text).toBe(before.replace('x -> y #a {\n    #b // body note', 'x -> y #b {\n    // body note'));
    expect(m.getRelationships()[0]?.tags).toEqual(['b']);
    await valid(text);
  });

  it.each([
    {
      name: 'updateElement',
      before: `${SPEC}model {\n  x = service\n  extend x {\n    #a // why\n    link https://example.com/x\n  }\n}\n`,
      write: (m: LikeC4Mutator) => m.updateElement('x', { tags: ['b'] }),
      read: (m: LikeC4Mutator) => m.getElement('x')?.tags,
    },
    {
      name: 'updateRelationship',
      before: `${SPEC}model {\n  x = service\n  y = service\n  x -> y\n  extend x -> y {\n    #a // why\n    link https://example.com/x\n  }\n}\n`,
      write: (m: LikeC4Mutator) => m.updateRelationship({ source: 'x', target: 'y' }, { tags: ['b'] }),
      read: (m: LikeC4Mutator) => m.getRelationships()[0]?.tags,
    },
    {
      name: 'updateDeploymentNode',
      before: `${SPEC}deployment {\n  vm prod\n  extend prod {\n    #a // why\n    link https://example.com/x\n  }\n}\n`,
      write: (m: LikeC4Mutator) => m.updateDeploymentNode('prod', { tags: ['b'] }),
      read: (m: LikeC4Mutator) => m.getDeploymentNode('prod')?.tags,
    },
  ])('$name keeps the comment of extension tags it strips', async ({ before, write, read }) => {
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: before });
    write(m);
    const text = m.serialize()[TAG_FILE]!;
    expect(text).toContain('  extend');
    expect(text).toContain('    // why\n    link https://example.com/x\n');
    expect(text).not.toContain('#a');
    expect(read(m)).toEqual(['b']);
    await valid(text);
  });
});

describe('a /* */ comment before the enclosing closing brace (US-2 case 3, SC-002, ОСТ-Р-1)', () => {
  it.each([
    {
      name: 'a one-line view body',
      before: `${SPEC}model {\n  x = service\n}\nviews {\n  view v { #a /* c */ }\n}\n`,
      after: `${SPEC}model {\n  x = service\n}\nviews {\n  view v {\n    /* c */\n  }\n}\n`,
      write: (m: LikeC4Mutator) => m.updateView('v', { tags: [] }),
    },
    {
      name: 'a one-line kind body',
      before: SPEC.replace('  element service\n', '  element service { #a /* c */ }\n'),
      after: SPEC.replace('  element service\n', '  element service {\n    /* c */\n  }\n'),
      write: (m: LikeC4Mutator) => m.updateKind('element', 'service', { tags: [] }),
    },
    {
      name: 'a one-line element body',
      before: `${SPEC}model {\n  x = service { #a /* c */ }\n}\n`,
      after: `${SPEC}model {\n  x = service {\n    /* c */\n  }\n}\n`,
      write: (m: LikeC4Mutator) => m.updateElement('x', { tags: [] }),
    },
    {
      name: 'a one-line extension body',
      before: `${SPEC}model {\n  x = service\n  extend x { #a /* c */ }\n}\n`,
      after: `${SPEC}model {\n  x = service\n  extend x {\n    /* c */\n  }\n}\n`,
      write: (m: LikeC4Mutator) => m.updateElementExtend({ fqn: 'x', file: TAG_FILE }, { tags: [] }),
    },
    {
      name: 'a one-line relationship body',
      before: `${SPEC}model {\n  x = service\n  y = service\n  x -> y { #a /* c */ }\n}\n`,
      after: `${SPEC}model {\n  x = service\n  y = service\n  x -> y {\n    /* c */\n  }\n}\n`,
      write: (m: LikeC4Mutator) => m.updateRelationship({ source: 'x', target: 'y' }, { tags: [] }),
    },
    {
      name: 'a brace closing the last line of a multi-line body',
      before: `${SPEC}model {\n  x = service {\n    #a /* c */ }\n}\n`,
      after: `${SPEC}model {\n  x = service {\n    /* c */\n  }\n}\n`,
      write: (m: LikeC4Mutator) => m.updateElement('x', { tags: [] }),
    },
    {
      name: 'a brace on the next line (case 1)',
      before: `${SPEC}model {\n  x = service {\n    #a /* c */\n  }\n}\n`,
      after: `${SPEC}model {\n  x = service {\n    /* c */\n  }\n}\n`,
      write: (m: LikeC4Mutator) => m.updateElement('x', { tags: [] }),
    },
  ])('$name', async ({ before, after, write }) => {
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: before });
    write(m);
    expect(m.serialize()[TAG_FILE]).toBe(after);
    await valid(after);
  });

  it('a view keeps reading no tags after the removal', async () => {
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: `${SPEC}model {\n  x = service\n}\nviews {\n  view v { #a /* c */ }\n}\n` });
    m.updateView('v', { tags: [] });
    const parsed = (await parsedViews(m.serialize())).find(({ view }) => view.id === 'v')!.view as { tags?: string[] | null };
    expect(parsed.tags ?? []).toEqual([]);
    expect(m.getView('v')?.tags ?? []).toEqual([]);
  });
});

describe('extension merges append to the end of the reading order (ИНВ-4 (a), (b), ОСТ-Р-2)', () => {
  const merges = [
    {
      name: 'addElementExtend',
      text: (list: string) => `${SPEC}model {\n  x = service\n  extend x {\n    ${list}\n  }\n}\n`,
      merge: (m: LikeC4Mutator, tags: string[]) => m.addElementExtend('x', { file: TAG_FILE, tags }),
      read: (m: LikeC4Mutator) => m.getElement('x')?.tags,
    },
    {
      name: 'addRelationshipExtend',
      text: (list: string) => `${SPEC}model {\n  x = service\n  y = service\n  x -> y\n  extend x -> y {\n    ${list}\n  }\n}\n`,
      merge: (m: LikeC4Mutator, tags: string[]) => m.addRelationshipExtend({ source: 'x', target: 'y' }, { file: TAG_FILE, tags }),
      read: (m: LikeC4Mutator) => m.getRelationships()[0]?.tags,
    },
  ];
  const cases = [
    // One group without `;`: the text of 0.26.0.
    { list: '#a', written: '#a #d', reads: ['a', 'd'] },
    { list: '#a #b', written: '#a #b #d', reads: ['a', 'b', 'd'] },
    // (a) Several groups: the new tag reads last, at the end of the first group.
    { list: '#a, #b', written: '#a #d, #b', reads: ['b', 'a', 'd'] },
    // (b) A `;`: before it, and the write succeeds.
    { list: '#a #b;', written: '#a #b #d;', reads: ['a', 'b', 'd'] },
    // (a) and (b) together.
    { list: '#a, #b;', written: '#a #d, #b;', reads: ['b', 'a', 'd'] },
  ];
  it.each(merges.flatMap((merge) => cases.map((c) => ({ ...c, ...merge }))))(
    '$name merges d into $list', async ({ list, written, reads, text, merge, read }) => {
      const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: text(list) });
      expect(merge(m, ['d'])).toEqual({ changedFiles: [TAG_FILE], merged: true });
      expect(m.serialize()[TAG_FILE]).toBe(text(written));
      expect(read(m)).toEqual(reads);
      await valid(text(written));
    },
  );

  it('a merge after a replacement reads last (ОСТ-2-1)', async () => {
    const [element] = merges;
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: element!.text('#a, #b') });
    m.updateElementExtend({ fqn: 'x', file: TAG_FILE }, { tags: ['a', 'c'] });
    expect(m.serialize()[TAG_FILE]).toBe(element!.text('#c, #a'));
    element!.merge(m, ['d']);
    expect(m.serialize()[TAG_FILE]).toBe(element!.text('#c #d, #a'));
    expect(m.getElement('x')?.tags).toEqual(['a', 'c', 'd']);
    const native = await valid(m.serialize()[TAG_FILE]!);
    expect(native.elements['x']?.tags).toEqual(['a', 'c', 'd']);
  });
});

describe('a no-op keeps content-bound addresses, another edit of the file invalidates them (SC-004, ОСТ-2-4)', () => {
  const configs = { 'app/likec4.config.json': '{"name":"app"}', 'p/likec4.config.json': '{"name":"p"}' };
  const remote = 'specification { element service }\nmodel { remote = service }\n';
  const app = (extension: string) => "import remote from 'p'\nspecification {\n  element service\n  tag t\n  tag u\n}\n"
    + `model {\n  x = service {\n    #t, #u\n  }\n${extension}}\n`;

  async function open(extension: string) {
    const files = { 'p/main.c4': remote, 'app/a.c4': app(extension) };
    const mutator = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
    const address = () => mutator.listImports().flatMap((entry) => entry.items).find((item) => item.name === 'remote')!.address;
    return { mutator, address, files };
  }

  it('a list that already reads as requested writes nothing and keeps the address', async () => {
    const { mutator, address, files } = await open('');
    const before = address();
    expect(mutator.updateElement('x', { tags: ['u', 't'] })).toEqual({ changedFiles: [] });
    expect(mutator.serialize()).toEqual(files);
    const after = address();
    expect(after.fingerprint).toBe(before.fingerprint);
    expect(after.revision).toEqual(before.revision);
    expect(mutator.updateImport({ address: before }, {})).toEqual({ changedFiles: [] });
  });

  it('an unchanged list with an extension stripped in the same file invalidates the address at the same coordinates', async () => {
    const { mutator, address } = await open('  extend x {\n    #t\n  }\n');
    const before = address();
    expect(mutator.updateElement('x', { tags: ['u', 't'] })).toEqual({ changedFiles: ['app/a.c4'] });
    expect(mutator.serialize()['app/a.c4']).toContain('    #t, #u\n');
    const after = address();
    expect([after.offset, after.end]).toEqual([before.offset, before.end]);
    expect(after.fingerprint).not.toBe(before.fingerprint);
    expect(after.revision?.issuer).toBe(before.revision?.issuer);
    expect(after.revision!.version).toBeGreaterThan(before.revision!.version);
    expect(() => mutator.updateImport({ address: before }, {})).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'address' }));
    expect(mutator.updateImport({ address: after }, {})).toEqual({ changedFiles: [] });
  });
});

describe('clearing a body\'s tags and metadata in one update agrees the boundaries of both removals (review w2 finding 2, US-2, ИНВ-3)', () => {
  const spec = 'specification {\n  element service\n  deploymentNode node\n  tag a\n}\n';
  // Fields written beside `tags: []` and `metadata: { k: null }`.
  type Extra = { links?: []; technology?: null };
  type Owner = { name: string; text: (body: string) => string; write: (m: LikeC4Mutator, extra?: Extra) => unknown };
  const pair = 'model {\n  x = service\n  y = service\n';
  const OWNERS: Owner[] = [
    { name: 'element declaration', text: (b) => `${spec}model {\n  x = service {\n${b}  }\n}\n`, write: (m, extra) => m.updateElement('x', { tags: [], metadata: { k: null }, ...extra }) },
    { name: 'element extension', text: (b) => `${spec}${pair}  extend x {\n${b}  }\n}\n`, write: (m, extra) => m.updateElement('x', { tags: [], metadata: { k: null }, ...extra }) },
    { name: 'relationship declaration', text: (b) => `${spec}${pair}  x -> y {\n${b}  }\n}\n`, write: (m, extra) => m.updateRelationship({ source: 'x', target: 'y' }, { tags: [], metadata: { k: null }, ...extra }) },
    { name: 'relationship extension', text: (b) => `${spec}${pair}  x -> y\n  extend x -> y {\n${b}  }\n}\n`, write: (m, extra) => m.updateRelationship({ source: 'x', target: 'y' }, { tags: [], metadata: { k: null }, ...extra }) },
    { name: 'deployment node declaration', text: (b) => `${spec}deployment {\n  n = node {\n${b}  }\n}\n`, write: (m, extra) => m.updateDeploymentNode('n', { tags: [], metadata: { k: null }, ...extra }) },
    { name: 'deployment node extension', text: (b) => `${spec}deployment {\n  n = node\n  extend n {\n${b}  }\n}\n`, write: (m, extra) => m.updateDeploymentNode('n', { tags: [], metadata: { k: null }, ...extra }) },
  ];
  const declarations = OWNERS.filter((owner) => owner.name.endsWith('declaration'));
  // Each input body, then the body the update leaves.
  const LAYOUTS: [string, string, string][] = [
    ['the list and the block on one line', `    #a metadata { k 'x' }\n`, ''],
    ['the block on the next line, with trailing spaces', `    #a\n    metadata { k 'x' }  \n`, ''],
    ['text after both on their line stays at the line\'s indentation', `    #a metadata { k 'x' } link https://x.example\n`, '    link https://x.example\n'],
    ['the list\'s trailing comment stays on its line', `    #a // list note\n    metadata { k 'x' }\n`, '    // list note\n'],
    ['the list\'s comment before the block becomes a line of its own', `    #a /* c */ metadata { k 'x' }\n`, '    /* c */\n'],
    ['a block with a comment after its brace stays, emptied (ИНВ-3)', `    #a metadata { k 'x' } // block note\n`, '    metadata { } // block note\n'],
  ];
  const crlf = (text: string) => text.replace(/\n/g, '\r\n');

  it.each(OWNERS.flatMap((owner) => LAYOUTS.flatMap(([layout, body, left]) =>
    (['LF', 'CRLF'] as const).map((eol) => [owner.name, layout, eol, owner, body, left] as const))))(
    '%s: %s (%s)', async (_owner, _layout, eol, owner, body, left) => {
      const convert = eol === 'CRLF' ? crlf : (text: string) => text;
      const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: convert(owner.text(body)) });
      owner.write(m);
      const written = m.serialize()[TAG_FILE]!;
      expect(written).toBe(convert(owner.text(left)));
      expect(m.validate()).toEqual([]);
      await valid(written.replace(/\r\n/g, '\n'));
    },
  );

  // A third removal of the same update beside the two: the owners it is
  // written for, the layout, the input body, the extra fields, the body left.
  const NEIGHBOURS: [Owner[], string, string, Extra, string][] = [
    [declarations, 'the list\'s comment kept before a removed property, the block removed with the line break before it',
      `    #a /* c */ technology 't'\n    metadata { k 'x' }\n`, { technology: null }, '    /* c */\n'],
    [OWNERS, 'the list\'s comment kept before a removed link, the block removed with the line break before it',
      `    #a /* c */ link https://x.example\n    metadata { k 'x' }\n`, { links: [] }, '    /* c */\n'],
  ];

  it.each(NEIGHBOURS.flatMap(([owners, layout, body, extra, left]) => owners.flatMap((owner) =>
    (['LF', 'CRLF'] as const).map((eol) => [owner.name, layout, eol, owner, body, extra, left] as const))))(
    'with a third removal, %s: %s (%s)', async (_owner, _layout, eol, owner, body, extra, left) => {
      const convert = eol === 'CRLF' ? crlf : (text: string) => text;
      const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: convert(owner.text(body)) });
      owner.write(m, extra);
      const written = m.serialize()[TAG_FILE]!;
      expect(written).toBe(convert(owner.text(left)));
      expect(m.validate()).toEqual([]);
      await valid(written.replace(/\r\n/g, '\n'));
    },
  );

  // Removals that meet after other text of their line, nothing after them:
  // the joined removal takes the whitespace before it, as one removal does.
  const kindSpec = (body: string) => `specification {\n  element service {\n${body}  }\n  tag a\n}\n`;
  const header = (line: string) => `${spec}${pair}  ${line}\n}\n`;
  const MEETING: [string, string, (m: LikeC4Mutator) => unknown, string][] = [
    ['an element body opened on the declaration line', `${spec}model {\n  x = service { #a metadata { k 'x' }\n  }\n}\n`,
      (m: LikeC4Mutator) => m.updateElement('x', { tags: [], metadata: { k: null } }), `${spec}model {\n  x = service {\n  }\n}\n`],
    ['a relationship header losing its title and its tags', header("x -> y 'T' #a"),
      (m: LikeC4Mutator) => m.updateRelationship({ source: 'x', target: 'y' }, { label: null, tags: [] }), header('x -> y')],
    ['a kind body line holding the list and the title', kindSpec("    #a title 'T'\n    style {\n      color red\n    }\n"),
      (m: LikeC4Mutator) => m.updateKind('element', 'service', { tags: [], title: null }), kindSpec('    style {\n      color red\n    }\n')],
  ];
  it.each(MEETING.flatMap((row) => (['LF', 'CRLF'] as const).map((eol) => [...row, eol] as const)))(
    'removals after other text of their line: %s (%s)', async (_name, before, write, after, eol) => {
      const convert = eol === 'CRLF' ? crlf : (text: string) => text;
      const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: convert(before) });
      write(m);
      const written = m.serialize()[TAG_FILE]!;
      expect(written).toBe(convert(after));
      expect(m.validate()).toEqual([]);
      await valid(written.replace(/\r\n/g, '\n'));
    },
  );

  it('the reads after the write have neither the tag nor the key', () => {
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: OWNERS[1]!.text(`    #a metadata { k 'x' }\n`) });
    OWNERS[1]!.write(m);
    const element = m.getElement('x')!;
    expect(element.tags).toBeUndefined();
    expect(element.metadata).toBeUndefined();
  });
});
