import { describe, it, expect, vi } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { C4Parser } from '../../src/parser/parser.js';
import { LikeC4Workspace } from '../../src/index.js';
import { buildLikeC4Model, expectAgreesWithLikeC4, expectValidLikeC4 } from '../helpers/likec4-model.js';

it('clears extension links without borrowing separators and keeps the original scoped owner', async () => {
  const main = 'app/model.c4';
  const ext = 'app/extend.c4';
  const head = "specification { element system element service { link https://fallback.example 'Default' } }\nmodel {\n  app = system {\n";
  const tail = '  }\n  other = system { worker = service }\n}\n';
  const base = head + '    worker = service\n' + tail;
  const extension = "model {\r\n  extend app.worker { link: https://moved.example 'Old'; // keep LF\n"
    + "    metadata { owner 'ops' }\r\n  }\r\n}\r\n";
  const retained = "model {\r\n  extend app.worker {\r\n  // keep LF\n    metadata { owner 'ops' }\r\n  }\r\n}\r\n";
  const mutator = (await LikeC4Workspace.fromFiles({
    rootName: 'workspace',
    files: { [main]: base, [ext]: extension },
    configs: { 'app/likec4.config.json': '{"name":"app"}' },
  })).bind('app');
  const binding = () => {
    expect(mutator.getElement('app.worker')?.extendedBy).toMatchObject([{ file: ext, metadata: { owner: 'ops' } }]);
    expect(mutator.getElement('other.worker')?.extendedBy).toEqual([]);
  };
  binding();
  const url = 'https://moved.example';
  expect(mutator.updateElement('app.worker', { links: [{ url, label: 'New' }] }).changedFiles.sort()).toEqual([ext, main]);
  expect(mutator.serialize()).toEqual({
    [main]: head + "    worker = service {\n      link https://moved.example 'New'\n    }\n" + tail,
    [ext]: retained,
  });
  binding();
  let native = await buildLikeC4Model(mutator.serialize());
  expect(native.errors).toEqual([]);
  expect(native.elements['app.worker']?.links?.map(({ url, title }) => [url, title])).toEqual([[url, 'New']]);
  mutator.updateElement('app.worker', { links: [] });
  expect(mutator.serialize()[ext]).toBe(retained);
  binding();
  native = await buildLikeC4Model(mutator.serialize());
  expect(native.errors).toEqual([]);
  expect(native.elements['app.worker']?.links?.map(({ url, title }) => [url, title]))
    .toEqual([['https://fallback.example', 'Default']]);
});

/**
 * `updateElement` applies the documented semantics — `tags` / `links`
 * REPLACE, `metadata` MERGE with `null` deletion — to the element's
 * effective values, which include contributions of `extend X { ... }` blocks.
 * New values go into the declaration; the patched properties / keys are
 * removed from every `extend` block of exactly that element, in every file.
 */

const SPEC = `specification {
  element system
  element service
  tag a
  tag b
  tag c
  tag d
  tag z
}
`;

const BASE = `${SPEC}model {
  app = system 'App' {
    #a #b
    description 'base desc'
    link https://base.example.com 'Base'
    metadata {
      owner 'team-a'
      port '8080'
      same 'x'
      arr ['v1', 'v2']
    }
  }
}
`;

const EXT1 = `model {
  extend app {
    #b #c
    link https://base.example.com 'Base'
    link https://ext1.example.com
    metadata {
      port '9090'
      same 'x'
      arr ['v2', 'v3']
      region 'eu'
    }
  }
}
`;

const EXT2 = `model {
  extend app {
    #d
    metadata {
      port '8080'
      region 'us'
    }
  }
}
`;

function makeMutator(): LikeC4Mutator {
  return LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext1.c4': EXT1, 'ext2.c4': EXT2 });
}

describe('updateElement tags / links through extend blocks', () => {
  it('REPLACE tags: new tags in the declaration, none left in extend blocks', () => {
    const m = makeMutator();
    const result = m.updateElement('app', { tags: ['a'] });
    const files = m.serialize();
    expect(files['base.c4']).toBe(BASE.replace('    #a #b\n', '    #a\n'));
    expect(files['ext1.c4']).toBe(EXT1.replace('    #b #c\n', ''));
    expect(files['ext2.c4']).toBe(EXT2.replace('    #d\n', ''));
    expect(m.getElement('app')!.tags).toEqual(['a']);
    expect(result).toEqual({ changedFiles: ['base.c4', 'ext1.c4', 'ext2.c4'] });
    expect(m.validate()).toEqual([]);
  });

  it('tags: [] clears the tags of the declaration and of every extend block', () => {
    const m = makeMutator();
    m.updateElement('app', { tags: [] });
    const files = m.serialize();
    expect(files['base.c4']).toBe(BASE.replace('    #a #b\n', ''));
    expect(files['ext1.c4']).toBe(EXT1.replace('    #b #c\n', ''));
    expect(files['ext2.c4']).toBe(EXT2.replace('    #d\n', ''));
    expect(m.getElement('app')!.tags).toBeUndefined();
    expect(m.validate()).toEqual([]);
  });

  it.each([
    {
      name: 'links: [] clears every link',
      links: [],
      base: BASE.replace("    link https://base.example.com 'Base'\n", ''),
      expected: undefined,
    },
    {
      name: 'links: [x] leaves exactly x',
      links: [{ url: 'https://new.example.com', label: 'New' }],
      base: BASE.replace("link https://base.example.com 'Base'", "link https://new.example.com 'New'"),
      expected: [{ url: 'https://new.example.com', label: 'New' }],
    },
  ])('$name', ({ links, base, expected }) => {
    const m = makeMutator();
    const result = m.updateElement('app', { links });
    const files = m.serialize();
    expect(files['base.c4']).toBe(base);
    expect(files['ext1.c4']).toBe(
      EXT1.replace("    link https://base.example.com 'Base'\n    link https://ext1.example.com\n", ''),
    );
    expect(files['ext2.c4']).toBe(EXT2);
    expect(m.getElement('app')!.links).toEqual(expected);
    expect(result.changedFiles).toEqual(['base.c4', 'ext1.c4']);
    expect(m.validate()).toEqual([]);
  });
});

describe('updateElement tags written with commas', () => {
  const base = `${SPEC}model {\n  app = system 'App' {\n    #a, #b #c\n    description 'd'\n  }\n}\n`;
  const ext = `model {\n  extend app {\n    #d, #b\n    metadata { k 'v' }\n  }\n}\n`;

  it.each([
    ['replaces every comma group', ['z'], base.replace('    #a, #b #c\n', '    #z\n'), ['z']],
    ['clears every comma group', [], base.replace('    #a, #b #c\n', ''), undefined],
  ])('%s of the declaration and of extend blocks', (_name, tags, expectedBase, expectedTags) => {
    const m = LikeC4Mutator.fromFiles({ 'base.c4': base, 'ext.c4': ext });
    m.updateElement('app', { tags });
    expect(m.serialize()).toEqual({ 'base.c4': expectedBase, 'ext.c4': ext.replace('    #d, #b\n', '') });
    expect(m.getElement('app')!.tags).toEqual(expectedTags);
    expect(m.validate()).toEqual([]);
  });
});

describe('updateElement metadata through extend blocks', () => {
  it('null deletes the key everywhere and keeps every other key byte-for-byte', () => {
    const m = makeMutator();
    m.updateElement('app', { metadata: { port: null } });
    const files = m.serialize();
    expect(files['base.c4']).toBe(BASE.replace("      port '8080'\n", ''));
    expect(files['ext1.c4']).toBe(EXT1.replace("      port '9090'\n", ''));
    expect(files['ext2.c4']).toBe(EXT2.replace("      port '8080'\n", ''));
    expect(m.getElement('app')!.metadata).toEqual({
      owner: 'team-a',
      same: 'x',
      arr: ['v1', 'v2', 'v3'],
      region: ['eu', 'us'],
    });
    expect(m.validate()).toEqual([]);
  });

  it('upsert writes the value into the declaration and removes the key from extend blocks', () => {
    const m = makeMutator();
    m.updateElement('app', { metadata: { region: 'global' } });
    const files = m.serialize();
    expect(files['base.c4']).toBe(BASE.replace("      arr ['v1', 'v2']\n", "      arr ['v1', 'v2']\n      region 'global'\n"));
    expect(files['ext1.c4']).toBe(EXT1.replace("      region 'eu'\n", ''));
    expect(files['ext2.c4']).toBe(EXT2.replace("      region 'us'\n", ''));
    const el = m.getElement('app')!;
    expect(el.metadata!.region).toBe('global');
    expect(el.metadata!.port).toEqual(['8080', '9090']);
    expect(m.validate()).toEqual([]);
  });

  it('removes the metadata block of an extend when its last key goes', () => {
    const m = makeMutator();
    m.updateElement('app', { metadata: { port: null, region: null } });
    expect(m.serialize()['ext2.c4']).toBe(`model {\n  extend app {\n    #d\n  }\n}\n`);
    expect(m.validate()).toEqual([]);
  });

  it('reads a written single-element array back as LikeC4 does', () => {
    const m = makeMutator();
    m.updateElement('app', { metadata: { port: ['1'] } });
    const el = m.getElement('app')!;
    expect(el.metadata!.port).toBe('1');
    expect(el.declared.metadata!.port).toEqual(['1']);
    expect(el.extendedBy.some((e) => e.metadata && 'port' in e.metadata)).toBe(false);
  });
});

describe('updateElement metadata when a body has several metadata blocks', () => {
  // LikeC4 reads only the first `metadata { ... }` block of a body, even an
  // empty one.  A patched key is removed from every block; when the first
  // block loses its last attribute while a later block keeps attributes, the
  // first block stays as `metadata { }` so the later one does not become
  // effective.
  const decl = (blocks: string) => `${SPEC}model {\n  app = system 'App' {\n${blocks}  }\n}\n`;

  it.each([
    {
      name: 'null removes a key repeated in later blocks and keeps the first block empty',
      before: `    metadata { k 'first' }\n    metadata { k 'second' extra 'e' }\n`,
      patch: { k: null },
      after: `    metadata { }\n    metadata { extra 'e' }\n`,
      metadata: undefined,
    },
    {
      name: 'null removes every block that has nothing left',
      before: `    metadata { k 'first' }\n    metadata { k 'second' }\n`,
      patch: { k: null },
      after: ``,
      metadata: undefined,
    },
    {
      name: 'an upsert goes into the first block and leaves no copy in later blocks',
      before: `    metadata { k 'first' }\n    metadata { k 'second' extra 'e' }\n`,
      patch: { k: 'new' },
      after: `    metadata { k 'new' }\n    metadata { extra 'e' }\n`,
      metadata: { k: 'new' },
    },
    {
      name: 'a first block without the key stays byte-for-byte',
      before: `    metadata { o 'x' }\n    metadata { k 'hidden' }\n`,
      patch: { k: null },
      after: `    metadata { o 'x' }\n`,
      metadata: { o: 'x' },
    },
  ])('declaration: $name', async ({ before, patch, after, metadata }) => {
    const m = LikeC4Mutator.fromFiles({ 'base.c4': decl(before) });
    m.updateElement('app', { metadata: patch });
    const files = m.serialize();
    expect(files['base.c4']).toBe(decl(after));
    const el = m.getElement('app')!;
    expect(el.metadata).toEqual(metadata);
    expect(m.validate()).toEqual([]);
    await expectAgreesWithLikeC4(files, 'app', el);
  });

  it('extend block: null keeps the first block empty when a later one keeps attributes', async () => {
    const ext = `model {\n  extend app {\n    metadata { port '1' }\n    metadata { extra 'e' port '2' }\n  }\n}\n`;
    const m = LikeC4Mutator.fromFiles({ 'base.c4': decl(`    metadata { owner 'a' }\n`), 'ext.c4': ext });
    m.updateElement('app', { metadata: { port: null } });
    const files = m.serialize();
    expect(files['ext.c4']).toBe(
      `model {\n  extend app {\n    metadata { }\n    metadata { extra 'e' }\n  }\n}\n`,
    );
    const el = m.getElement('app')!;
    expect(el.metadata).toEqual({ owner: 'a' });
    await expectAgreesWithLikeC4(files, 'app', el);
  });

  it('relationship: null does not reveal a later block', () => {
    const src = `${SPEC}model {\n  app = system\n  db = system\n  app -> db {\n    metadata { k 'first' }\n    metadata { k 'second' extra 'e' }\n  }\n}\n`;
    const m = LikeC4Mutator.fromFiles({ 'base.c4': src });
    m.updateRelationship({ source: 'app', target: 'db' }, { metadata: { k: null } });
    expect(m.serialize()['base.c4']).toBe(
      src.replace("metadata { k 'first' }", 'metadata { }').replace("k 'second' extra 'e'", "extra 'e'"),
    );
    expect(m.getRelationships({ sourceFqn: 'app' })[0].metadata).toBeUndefined();
    expect(m.validate()).toEqual([]);
  });
});

describe('updateElement — what is left in place', () => {
  it('leaves an extend block that became empty', () => {
    const m = makeMutator();
    m.updateElement('app', { tags: [], metadata: { port: null, region: null } });
    expect(m.serialize()['ext2.c4']).toBe(`model {\n  extend app {\n  }\n}\n`);
    expect(m.getElement('app')!.extendedBy.map((e) => e.file)).toEqual(['ext1.c4', 'ext2.c4']);
    expect(m.validate()).toEqual([]);
  });

  it('keeps elements and relationships declared inside an extend block', async () => {
    const ext = `model {\n  extend app {\n    #b\n    cache = service 'Cache' {\n      #c\n    }\n    store = service 'Store'\n    cache -> store 'reads'\n  }\n}\n`;
    const m = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'ext.c4': ext });
    m.updateElement('app', { tags: [] });
    expect(m.serialize()['ext.c4']).toBe(ext.replace('    #b\n', ''));
    expect(m.getElement('app.cache')!.tags).toEqual(['c']);
    expect(m.getRelationships({ sourceFqn: 'app.cache' })).toHaveLength(1);
    await expectValidLikeC4(m.serialize());
  });

  it('does not touch extend blocks of descendants', () => {
    const base = `${SPEC}model {\n  app = system 'App' {\n    api = service 'API'\n  }\n}\n`;
    const ext = `model {\n  extend app {\n    #b\n  }\n  extend app.api {\n    #c\n    metadata { k 'v' }\n  }\n}\n`;
    const m = LikeC4Mutator.fromFiles({ 'base.c4': base, 'ext.c4': ext });
    m.updateElement('app', { tags: [], metadata: { k: null } });
    expect(m.serialize()['ext.c4']).toBe(ext.replace('    #b\n', ''));
    expect(m.getElement('app.api')!.tags).toEqual(['c']);
  });

  it('leaves extend files untouched when only declaration-only properties change', () => {
    const m = makeMutator();
    const result = m.updateElement('app', { description: 'new', title: 'New App' });
    const files = m.serialize();
    expect(files['ext1.c4']).toBe(EXT1);
    expect(files['ext2.c4']).toBe(EXT2);
    expect(result.changedFiles).toEqual(['base.c4']);
  });

  it('reports no changed file when nothing changes', () => {
    const m = LikeC4Mutator.fromFiles({ 'base.c4': `${SPEC}model {\n  app = system 'App'\n}\n` });
    expect(m.updateElement('app', { tags: [], metadata: { k: null } })).toEqual({ changedFiles: [] });
  });
});

describe('updateElement — declaration and extend blocks in one file', () => {
  it('edits the declaration and an extend block that precedes it in the same file', () => {
    const one = `${SPEC}model {\n  extend app {\n    #b\n    metadata { k 'ext' }\n  }\n  app = system 'App' {\n    #a\n    metadata { k 'body' }\n  }\n}\n`;
    const m = LikeC4Mutator.fromFiles({ 'one.c4': one });
    const result = m.updateElement('app', { tags: ['z'], metadata: { k: 'new' } });
    expect(m.serialize()['one.c4']).toBe(
      `${SPEC}model {\n  extend app {\n  }\n  app = system 'App' {\n    #z\n    metadata { k 'new' }\n  }\n}\n`,
    );
    expect(result.changedFiles).toEqual(['one.c4']);
    const el = m.getElement('app')!;
    expect(el.tags).toEqual(['z']);
    expect(el.metadata).toEqual({ k: 'new' });
    expect(m.validate()).toEqual([]);
  });

  it('creates a body for an element that only had properties from extend blocks', () => {
    const m = LikeC4Mutator.fromFiles({
      'base.c4': `${SPEC}model {\n  app = system 'App'\n}\n`,
      'ext.c4': `model {\n  extend app {\n    #c\n  }\n}\n`,
    });
    m.updateElement('app', { tags: ['z'] });
    expect(m.serialize()['base.c4']).toBe(`${SPEC}model {\n  app = system 'App' {\n    #z\n  }\n}\n`);
    expect(m.serialize()['ext.c4']).toBe(`model {\n  extend app {\n  }\n}\n`);
    expect(m.getElement('app')!.tags).toEqual(['z']);
  });
});

describe('updateElement — failures change nothing', () => {
  const BROKEN = `model {\n  extend app {\n    #c\n`;

  it.each([
    ['tags', { tags: ['a'] }],
    ['links', { links: [] }],
    ['metadata', { metadata: { port: null } }],
  ])('rejects a %s update while a loaded file has syntax errors', (_name, patch) => {
    const files = { 'base.c4': BASE, 'ext1.c4': EXT1, 'broken.c4': BROKEN };
    const m = LikeC4Mutator.fromFiles(files);
    expect(() => m.updateElement('app', patch)).toThrow(/broken\.c4/);
    expect(m.serialize()).toEqual(files);
    expect(m.getElement('app')!.tags).toEqual(['a', 'b', 'c']);
  });

  it('still updates declaration-only properties while a loaded file has syntax errors', () => {
    const m = LikeC4Mutator.fromFiles({ 'base.c4': BASE, 'broken.c4': BROKEN });
    expect(m.updateElement('app', { description: 'new' }).changedFiles).toEqual(['base.c4']);
  });

  it('restores every file when the declaration edit fails after an extend file was edited', () => {
    // ext1.c4 is edited first (load order); the reparse of the edited base.c4
    // then reports an error.  Every value of the call is valid, so the failure
    // is injected at the parser, the boundary that judges the edited text.
    const files = { 'ext1.c4': EXT1, 'base.c4': BASE };
    const m = LikeC4Mutator.fromFiles(files);
    const parse = C4Parser.prototype.parse;
    const spy = vi.spyOn(C4Parser.prototype, 'parse').mockImplementation(function (this: C4Parser, source: string) {
      const doc = parse.call(this, source);
      if (!source.startsWith(SPEC) || source === BASE) return doc;
      return { ...doc, errors: [{ message: 'injected', line: 1, column: 1, offset: 0, length: 1 }] };
    });
    try {
      expect(() => m.updateElement('app', { tags: [], style: { color: 'red' } })).toThrow(/base\.c4/);
    } finally {
      spy.mockRestore();
    }
    expect(m.serialize()).toEqual(files);
    expect(m.getElement('app')!.tags).toEqual(['a', 'b', 'c']);
  });
});

describe('operations that keep declaration semantics', () => {
  it('removeElement removes extend blocks that only carry tags and metadata', () => {
    const m = makeMutator();
    m.removeElement('app');
    const files = m.serialize();
    expect(files['ext1.c4']).toBe('model {\n}\n');
    expect(files['ext2.c4']).toBe('model {\n}\n');
    expect(m.validate()).toEqual([]);
  });

  it('getElementSource returns the declaration only', () => {
    const src = makeMutator().getElementSource('app')!;
    expect(src.startsWith("app = system 'App' {")).toBe(true);
    expect(src).not.toContain('#c');
  });
});
