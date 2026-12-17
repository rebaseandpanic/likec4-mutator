import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import type { SpecificationInfo } from '../../src/query/types.js';
import { buildLikeC4Model } from '../helpers/likec4-model.js';
import { TAG_FILE, TAG_OWNERS } from '../helpers/tag-owners.js';

/**
 * lc4m-15.81 US-4: a replaced tag list keeps its commas, lines and comments.
 * The request states the order LikeC4 reads the list — groups from the last
 * to the first, the tags of a group in source order — and the written
 * positions, taken in that order, receive the requested tags by index.
 * `declared` and the other source-order projections report the source
 * order; the effective reads equal those of 0.26.0 (ИНВ-4).
 */

const ELEMENT = TAG_OWNERS.find((owner) => owner.name === 'updateElement')!;

/** The element `x` once its list reads `list`, and the write of `tags`. */
async function replaced(list: string, tags: string[]) {
  const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: ELEMENT.text(list) });
  ELEMENT.write(m, tags);
  const text = m.serialize()[TAG_FILE]!;
  const native = await buildLikeC4Model({ [TAG_FILE]: text });
  expect(native.errors).toEqual([]);
  return { m, text, effective: ELEMENT.read(m), declared: m.getElement('x')?.declared.tags, native: ELEMENT.native(native) };
}

describe('the US-4 examples (Clarifications 6)', () => {
  it.each([
    { list: '#a, #b // x', tags: ['a', 'c'], written: '#c, #a // x', declared: ['c', 'a'] },
    { list: '#a #b, #c', tags: ['c', 'a', 'd'], written: '#a #d, #c', declared: ['a', 'd', 'c'] },
    { list: '#a, #b;', tags: ['b'], written: '#b;', declared: ['b'] },
    { list: '#a, , #b', tags: ['c', 'd'], written: '#d, , #c', declared: ['d', 'c'] },
  ])('$list replaced by $tags reads in the requested order and keeps the commas', async ({ list, tags, written, declared }) => {
    const result = await replaced(list, tags);
    expect(result.text).toBe(ELEMENT.text(written));
    expect(result.effective).toEqual(tags);
    expect(result.native).toEqual(tags);
    expect(result.declared).toEqual(declared);
  });
});

describe('positions and new tags (US-4, SC-010, ИНВ-9 (1))', () => {
  it('a matched position keeps its comma, its line and its comments; only its name changes', async () => {
    const result = await replaced('#a /* ca */, #b // x', ['b', 'c']);
    expect(result.text).toBe(ELEMENT.text('#c /* ca */, #b // x'));
    expect(result.effective).toEqual(['b', 'c']);
  });

  it('a position written with `#` and its name on two lines keeps that line break', async () => {
    const result = await replaced('#\n    a', ['b']);
    expect(result.text).toBe(ELEMENT.text('#\n    b'));
    expect(result.native).toEqual(['b']);
  });

  it('surplus positions go with the comments they own, kept positions keep theirs', async () => {
    const result = await replaced('#a // ca\n    #b // cb\n    #c', ['a']);
    expect(result.text).toBe(ELEMENT.text('#a // ca'));
    expect(result.effective).toEqual(['a']);
  });

  it('comments with the same text are told apart by their position', async () => {
    // `// n` after `#a` is `#a`'s, `// n` after `#b` is `#b`'s: `#b` takes `c`, the old `#c` goes.
    const result = await replaced('#a // n\n    #b // n\n    #c', ['a', 'c']);
    expect(result.text).toBe(ELEMENT.text('#a // n\n    #c // n'));
    expect(result.effective).toEqual(['a', 'c']);
  });

  it.each([
    ['two tags', '#a  #b', ['a', 'b', 'c'], '#a  #b  #c'],
    ['three tags', '#a  #b  #c', ['a', 'b', 'c', 'd'], '#a  #b  #c  #d'],
    ['a comment between two tags: the separator is the space after it', '#a /* c */ #b', ['a', 'b', 'c'], '#a /* c */ #b #c'],
  ])('new tags after a group of several tags take that group\'s separator: %s', async (_, list, tags, written) => {
    const result = await replaced(list, tags);
    expect(result.text).toBe(ELEMENT.text(written));
    expect(result.effective).toEqual(tags);
  });

  it('new tags after a one-tag group of a one-line body follow on a space', async () => {
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: ELEMENT.text('#a').replace('x = service {\n    #a\n  }', 'x = service { #a }') });
    ELEMENT.write(m, ['a', 'b']);
    const text = m.serialize()[TAG_FILE]!;
    expect(text).toBe(ELEMENT.text('#a').replace('x = service {\n    #a\n  }', 'x = service { #a #b }'));
    expect(ELEMENT.native(await buildLikeC4Model({ [TAG_FILE]: text }))).toEqual(['a', 'b']);
  });

  it('new tags after a one-tag header group on the line after the endpoints follow on a space', async () => {
    const header = TAG_OWNERS.find((owner) => owner.name === 'updateRelationship header')!;
    const before = header.text('#a').replace(" 'r' #a", " 'r'\n    #a");
    expect(header.native(await buildLikeC4Model({ [TAG_FILE]: before }))).toEqual(['a']);
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: before });
    header.write(m, ['a', 'b']);
    const text = m.serialize()[TAG_FILE]!;
    expect(text).toBe(header.text('#a').replace(" 'r' #a", " 'r'\n    #a #b"));
    expect(header.read(m)).toEqual(['a', 'b']);
    expect(header.native(await buildLikeC4Model({ [TAG_FILE]: text }))).toEqual(['a', 'b']);
  });

  it.each(TAG_OWNERS.map((owner) => [owner.name, owner] as const))(
    'new tags after a one-tag group follow the 0.26.0 rule of the owner: %s',
    async (_, owner) => {
      const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: owner.text('#a') });
      owner.write(m, ['a', 'b']);
      // Kinds and relationship headers: a space; every body: a new line at the list's indentation.
      expect(m.serialize()[TAG_FILE]).toBe(owner.text(owner.spaced ? '#a #b' : `#a\n${owner.indent}#b`));
      expect(owner.read(m)).toEqual(['a', 'b']);
    },
  );
});

describe('groups (US-4, ОСТ-3-3, ОСТ-Р-4)', () => {
  it.each([
    { name: 'emptied leading groups go with the comma after each', list: '#a, #b, #c', tags: ['c'], written: '#c' },
    { name: 'a leading empty group before the first kept one goes too', list: '#a, , #b, #c', tags: ['c', 'b'], written: '#b, #c' },
    { name: 'an empty group after the first kept one stays', list: '#a, #b, , #c', tags: ['c', 'b'], written: '#b, , #c' },
    { name: 'the list starts with a position and keeps its `;`', list: '#a, , #b;', tags: ['b'], written: '#b;' },
    { name: 'a comment between commas goes with the position it leads', list: '#a, /* c */, #b;', tags: ['b'], written: '/* c */ #b;' },
    { name: 'a comment on its own line before the list is no position\'s', list: '// note\n    #a, #b', tags: ['b'], written: '// note\n    #b' },
  ])('$name', async ({ list, tags, written }) => {
    const result = await replaced(list, tags);
    expect(result.text).toBe(ELEMENT.text(written));
    expect(result.effective).toEqual(tags);
    expect(result.native).toEqual(tags);
  });

  it('a compact list keeps its indentation (review finding 5)', async () => {
    const result = await replaced('#a,#b;', ['b']);
    expect(result.text).toBe(ELEMENT.text('#b;'));
  });
});

describe('normalization and no-op (US-4, ОСТ-2-2)', () => {
  it('drops a leading # and repeats from the request', async () => {
    const result = await replaced('#a, #b', ['#c', 'a', 'c']);
    expect(result.text).toBe(ELEMENT.text('#a, #c'));
    expect(result.effective).toEqual(['c', 'a']);
  });

  it.each([
    { list: '#a #a', tags: ['a'] },
    { list: '#b, #a', tags: ['a', 'b'] },
    { list: '#a, #b', tags: ['#b', 'a', 'a'] },
    // Review finding 6: a comment between `#` and the name.
    { list: '# /* keep */ old', tags: ['old'] },
  ])('does not rewrite $list that already reads $tags', ({ list, tags }) => {
    const owner = list.includes('old') ? oldTagElement : ELEMENT.text;
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: owner(list) });
    expect(m.updateElement('x', { tags })).toEqual({ changedFiles: [] });
    expect(m.serialize()[TAG_FILE]).toBe(owner(list));
  });

  it('renames a position with a comment between `#` and its name (review finding 6)', async () => {
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: oldTagElement('# /* keep */ old') });
    m.updateElement('x', { tags: ['new'] });
    expect(m.serialize()[TAG_FILE]).toBe(oldTagElement('# /* keep */ new'));
    expect(m.getElement('x')?.tags).toEqual(['new']);
    const native = await buildLikeC4Model({ [TAG_FILE]: m.serialize()[TAG_FILE]! });
    expect(native.errors).toEqual([]);
    expect(ELEMENT.native(native)).toEqual(['new']);
  });
});

describe('a tag written with a comment or a line break after `#` reads by its name, as LikeC4 reads it (review w2 finding 1)', () => {
  const SPEC = 'specification {\n  element service\n  tag old\n  tag new\n  tag keep\n}\n';
  const GAPS = [['a comment', '# /* keep */ '], ['a line break', '#\n    ']] as const;
  /** The element `x` with `list` in its declaration, or in an `extend x` of its own file. */
  const declared = (list: string) => ({ 'm.c4': `${SPEC}model {\n  x = service {\n    ${list}\n  }\n}\n` });
  const extended = (list: string) => ({ 'm.c4': `${SPEC}model {\n  x = service\n}\n`, 'e.c4': `model {\n  extend x {\n    ${list}\n  }\n}\n` });
  /** What LikeC4 reads as the tags of `x`, read without the SDK. */
  async function likec4Tags(files: Record<string, string>) {
    const native = await buildLikeC4Model(files);
    expect(native.errors).toEqual([]);
    return native.elements['x']?.tags;
  }

  it.each(GAPS)('%s: the untouched tag reads `old` in every projection, order and repeats as LikeC4 reads them', async (_, gap) => {
    const list = `${gap}old, #keep #old`;
    const own = LikeC4Mutator.fromFiles(declared(list)).getElement('x')!;
    expect(own.tags).toEqual(['keep', 'old']);
    expect(own.declared.tags).toEqual(['old', 'keep', 'old']);
    expect(await likec4Tags(declared(list))).toEqual(['keep', 'old']);
    const extension = LikeC4Mutator.fromFiles(extended(list)).getElement('x')!;
    expect(extension.tags).toEqual(['keep', 'old']);
    expect(extension.declared.tags ?? []).toEqual([]);
    expect(extension.extendedBy.map((entry) => entry.tags)).toEqual([['old', 'keep', 'old']]);
    expect(await likec4Tags(extended(list))).toEqual(['keep', 'old']);
  });

  it.each(GAPS)('%s: a replace renames the name token and reads the new name; the same request again writes nothing', async (_, gap) => {
    for (const [files, file, write] of [
      [declared(`${gap}old`), 'm.c4', (m: LikeC4Mutator) => m.updateElement('x', { tags: ['new'] })],
      [extended(`${gap}old`), 'e.c4', (m: LikeC4Mutator) => m.updateElementExtend({ fqn: 'x', file: 'e.c4' }, { tags: ['new'] })],
    ] as const) {
      const m = LikeC4Mutator.fromFiles(files);
      expect(write(m)).toEqual({ changedFiles: [file] });
      const text = m.serialize()[file]!;
      expect(text).toBe(files[file as keyof typeof files]!.replace(`${gap}old`, `${gap}new`));
      expect(m.getElement('x')!.tags).toEqual(['new']);
      expect(await likec4Tags({ ...files, ...m.serialize() })).toEqual(['new']);
      expect(write(m)).toEqual({ changedFiles: [] });
      expect(m.serialize()[file]).toBe(text);
    }
  });

  it.each(GAPS)('%s: a later extension merge into the list reads the merged names', async (_, gap) => {
    const files = extended(`${gap}old`);
    const m = LikeC4Mutator.fromFiles(files);
    m.addElementExtend('x', { file: 'e.c4', tags: ['new'] });
    expect(m.serialize()['e.c4']).toBe(files['e.c4'].replace(`${gap}old`, `${gap}old #new`));
    expect(m.getElement('x')!.tags).toEqual(['old', 'new']);
    expect(await likec4Tags({ ...files, ...m.serialize() })).toEqual(['old', 'new']);
  });

  it('a `#` without a name (a syntax error) is no tag in any read', () => {
    const own = LikeC4Mutator.fromFiles({ 'm.c4': `${SPEC}model {\n  x = service {\n    #old #\n  }\n}\n` }).getElement('x')!;
    expect(own.tags).toEqual(['old']);
    expect(own.declared.tags).toEqual(['old']);
    const extension = LikeC4Mutator.fromFiles({ 'm.c4': `${SPEC}model {\n  x = service\n  extend x {\n    #old #\n  }\n}\n` }).getElement('x')!;
    expect(extension.tags).toEqual(['old']);
    expect(extension.extendedBy.map((entry) => entry.tags)).toEqual([['old']]);
  });
});

function oldTagElement(list: string): string {
  return `specification {\n  element service\n  tag old\n  tag new\n}\nmodel {\n  x = service {\n    ${list}\n  }\n}\n`;
}

describe('every owner replaces its list the same way (US-4, Scope)', () => {
  it.each(TAG_OWNERS.map((owner) => [owner.name, owner] as const))('%s', async (_, owner) => {
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: owner.text('#a, #b // x') });
    owner.write(m, ['a', 'c']);
    const text = m.serialize()[TAG_FILE]!;
    expect(text).toBe(owner.text('#c, #a // x'));
    expect(owner.read(m)).toEqual(['a', 'c']);
    const native = await buildLikeC4Model({ [TAG_FILE]: text });
    expect(native.errors).toEqual([]);
    if (owner.name !== 'updateView') expect(owner.native(native)).toEqual(['a', 'c']);
  });
});

describe('the request is the list\'s own contribution (US-4, ИНВ-4)', () => {
  const text = 'specification {\n  element service {\n    #d\n  }\n  tag a\n  tag b\n  tag c\n  tag d\n}\n'
    + 'model {\n  x = service {\n    #a, #b\n  }\n  extend x {\n    #c\n  }\n}\n';

  it('leaves the kind\'s tags out and strips the extension\'s before the rule', () => {
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: text });
    expect(m.getElement('x')?.tags).toEqual(['d', 'b', 'a', 'c']);
    expect(m.updateElement('x', { tags: ['b', 'a'] })).toEqual({ changedFiles: [TAG_FILE] });
    // The own list already reads [b, a] and stays; the extension's #c goes (0.26.0 contract).
    expect(m.serialize()[TAG_FILE]).toBe(text.replace('  extend x {\n    #c\n  }\n', '  extend x {\n  }\n'));
    expect(m.getElement('x')?.tags).toEqual(['d', 'b', 'a']);
  });

  it('checks the tags of a request whose list already reads as requested', () => {
    const files = { [TAG_FILE]: ELEMENT.text('#a #ghost') };
    const m = LikeC4Mutator.fromFiles(files);
    let error: unknown;
    try {
      m.updateElement('x', { tags: ['a', 'ghost'] });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('tags[1]');
    expect(m.serialize()).toEqual(files);
  });
});

describe('source-order projections and the specification reads (ИНВ-4, SC-004, ОСТ-2-3)', () => {
  const kinds = 'specification {\n  element service {\n    #a, #b\n  }\n  relationship rel {\n    #a, #b\n  }\n'
    + '  deploymentNode vm {\n    #a, #b\n  }\n  deploymentNode unused {\n    #a, #b\n  }\n  tag a\n  tag b\n  tag c\n}\n';
  const model = 'model {\n  x = service\n  y = service {\n    #a, #b\n  }\n  x -[rel]-> y\n  extend x {\n    #a, #b\n  }\n}\n'
    + 'deployment {\n  vm prod\n}\n';

  async function getSpecification(files: Record<string, string>): Promise<SpecificationInfo> {
    const dir = mkdtempSync(join(tmpdir(), 'likec4-mutator-tags-'));
    try {
      for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text, 'utf-8');
      let stdout = '';
      let stderr = '';
      const program = buildProgram({ stdout: { write: (s: string) => (stdout += s) }, stderr: { write: (s: string) => (stderr += s) } });
      expect([await program.run(['get-specification', '--dir', dir, '--json']), stderr]).toEqual([0, '']);
      return JSON.parse(stdout) as SpecificationInfo;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('reports the source order in the projections and the effective order in the reads', async () => {
    const m = LikeC4Mutator.fromFiles({ [TAG_FILE]: kinds + model });
    for (const kind of [['element', 'service'], ['relationship', 'rel'], ['deploymentNode', 'vm'], ['deploymentNode', 'unused']] as const) {
      m.updateKind(kind[0], kind[1], { tags: ['a', 'c'] });
    }
    m.updateElementExtend({ fqn: 'x', file: TAG_FILE }, { tags: ['a', 'c'] });
    m.updateElement('y', { tags: ['a', 'c'] });

    // (2) The exact source order of the new text.
    const x = m.getElement('x')!;
    const y = m.getElement('y')!;
    expect(x.extendedBy[0]?.tags).toEqual(['c', 'a']);
    expect(x.fromSpecification?.tags).toEqual(['c', 'a']);
    expect(y.declared.tags).toEqual(['c', 'a']);
    // (1) Against 0.26.0: effective reads exactly, projections as sets.
    expect(x.tags).toEqual(['a', 'c']);
    expect(y.tags).toEqual(['a', 'c']);
    expect(m.getRelationships()[0]?.tags).toEqual(['a', 'c']);
    expect(m.getDeploymentNode('prod')?.tags).toEqual(['a', 'c']);
    expect(m.getDeploymentNodeKind('unused')?.tags).toEqual(['a', 'c']);
    const asSet = (tags: readonly string[] | null | undefined) => new Set(tags ?? []);
    for (const projection of [x.extendedBy[0]?.tags, x.fromSpecification?.tags, y.declared.tags]) {
      expect(asSet(projection)).toEqual(new Set(['a', 'c']));
    }

    const sdk = m.getSpecification()!;
    const cli = await getSpecification(m.serialize());
    // Every kind written above, and only those, each with its tags in the source order `#c, #a` (review w2 finding 15).
    for (const spec of [sdk, cli]) {
      expect({
        element: spec.elementKindDetails.map((detail) => [detail.kind, detail.tags]),
        relationship: spec.relationshipKindDetails.map((detail) => [detail.kind, detail.tags]),
        deploymentNode: spec.deploymentNodeKindDetails.map((detail) => [detail.kind, detail.tags]),
      }).toEqual({
        element: [['service', ['c', 'a']]],
        relationship: [['rel', ['c', 'a']]],
        deploymentNode: [['vm', ['c', 'a']], ['unused', ['c', 'a']]],
      });
    }
    for (const spec of [sdk, cli]) {
      for (const detail of [...spec.elementKindDetails, ...spec.relationshipKindDetails, ...spec.deploymentNodeKindDetails]) {
        expect(asSet(detail.tags), detail.kind).toEqual(new Set(['a', 'c']));
      }
    }
    expect(JSON.parse(JSON.stringify(sdk.elementKindDetails))).toEqual(cli.elementKindDetails);
    expect(JSON.parse(JSON.stringify(sdk.relationshipKindDetails))).toEqual(cli.relationshipKindDetails);
    expect(JSON.parse(JSON.stringify(sdk.deploymentNodeKindDetails))).toEqual(cli.deploymentNodeKindDetails);
  });
});
