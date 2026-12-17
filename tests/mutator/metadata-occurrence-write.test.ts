/**
 * The occurrence write `editMetadataOccurrence` (lc4m-15.79 US-6 … US-9,
 * ИНВ-5, ИНВ-7, ИНВ-10): rows 43–48 of the test plan.
 *
 * Written texts are spelled out from the spec.  Every write goes through
 * `written`, which compares each subject's `before` with a fresh SDK read
 * of the original files and its `after` with a fresh read of the result, at
 * the declaration the report names in the new text.
 */
import { describe, expect, it } from 'vitest';
import {
  InvalidWriteError,
  LikeC4Mutator,
  LikeC4Workspace,
  type MetadataMap,
  type MetadataOccurrenceEdit,
  type MetadataOwner,
  type MetadataSubject,
} from '../../src/index.js';
import { buildLikeC4Model, expectValidLikeC4 } from '../helpers/likec4-model.js';

type Files = Record<string, string>;

const spec = 'specification {\n  element service\n  deploymentNode zone\n}\n';

/** A model file whose element `api` has `body` (lines ending with `\n`), followed by `db`. */
function apiFile(body: string): string {
  return `model {\n  api = service {\n${body}  }\n  db = service\n}\n`;
}

/** What the existing reads say about `subject`: whether it exists and its effective metadata. */
function fresh(m: LikeC4Mutator, subject: MetadataSubject): { present: boolean; metadata: MetadataMap } {
  const sameRange = (range: { offset: number; end: number }) =>
    range.offset === subject.sourceRange.offset && range.end === subject.sourceRange.end;
  let found: { metadata?: MetadataMap } | null | undefined;
  switch (subject.type) {
    case 'element':
      found = m.getElement(subject.fqn);
      break;
    case 'deploymentNode':
      found = m.getDeploymentNode(subject.id);
      break;
    case 'deploymentInstance':
      found = m.getDeploymentInstance(subject.id);
      break;
    case 'relationship': {
      const matches = m.getRelationships({ sourceFqn: subject.sourceFqn, targetFqn: subject.targetFqn })
        .filter((r) => r.bidirectional === subject.bidirectional && sameRange(r.sourceRange));
      expect(matches, 'one relationship at the reported range').toHaveLength(1);
      found = matches[0];
      break;
    }
    case 'deploymentRelationship': {
      const matches = m.listDeploymentRelationships().filter((r) => r.file === subject.file && sameRange(r.sourceRange));
      expect(matches, 'one deployment relationship at the reported range').toHaveLength(1);
      found = matches[0];
      break;
    }
  }
  return found ? { present: true, metadata: found.metadata ?? {} } : { present: false, metadata: {} };
}

/** The text of the subject's declaration: from its name to the end of its body. */
function declaration(files: Files, subject: MetadataSubject): string {
  return files[subject.file]!.slice(subject.sourceRange.offset, subject.sourceRange.end);
}

/**
 * `edit` on `owner` over `files` (a fresh flat mutator, or `load`): the
 * report, checked against fresh reads before and after the write, and the
 * written files.
 */
async function written(
  files: Files, owner: MetadataOwner, edit: MetadataOccurrenceEdit,
  load: (files: Files) => LikeC4Mutator | Promise<LikeC4Mutator> = (f) => LikeC4Mutator.fromFiles(f),
) {
  const original = await load(files);
  const subjectsBefore = original.getMetadataSource(owner).subjects;
  const m = await load(files);
  const result = m.editMetadataOccurrence(owner, edit);
  const after = { ...files, ...m.serialize() };
  expect(result.subjects).toHaveLength(subjectsBefore.length);
  for (const [index, subject] of result.subjects.entries()) {
    expect(fresh(original, subjectsBefore[index]!), 'before is the read of the original files').toEqual({ present: subject.present, metadata: subject.before });
    expect(fresh(m, subject), 'after is the read of the written files').toEqual({ present: subject.present, metadata: subject.after });
    // The range describes the written text: it starts at the subject's declaration.
    expect(declaration(after, subject)).toBe(declaration(after, m.getMetadataSource(owner).subjects[index]!));
  }
  return { m, result, files: after };
}

describe('row 43: set replaces one occurrence or the key as one group, in the form the grouping gives', () => {
  const files = {
    'spec.c4': spec,
    'a.c4': apiFile("    metadata {\n      a 'x'\n      b 'y' // keep\n      a 'z' // tail z\n    }\n    metadata { a 'late' }\n"),
  };

  it('with an occurrence: only that attribute, its separators and comment kept; other keys and blocks untouched', async () => {
    const { result, files: after } = await written(files, { element: 'api' }, { action: 'set', block: 1, key: 'a', occurrence: 2, value: 'w' });
    expect(after['a.c4']).toBe(files['a.c4'].replace("a 'z' // tail z", "a 'w' // tail z"));
    expect(result).toMatchObject({ changedFiles: ['a.c4'], block: 1, blockRead: true });
    expect(result.subjects).toMatchObject([{ type: 'element', fqn: 'api', present: true,
      before: { a: ['x', 'z'], b: 'y' }, after: { a: ['x', 'w'], b: 'y' }, changed: true }]);
    await expectValidLikeC4(after);
  });

  it('without an occurrence: one array at the first occurrence; the others removed, their trailing comments kept', async () => {
    const { result, files: after } = await written(files, { element: 'api' }, { action: 'set', block: 1, key: 'a', value: ['p', 'q'], grouping: 'array' });
    expect(after['a.c4']).toBe(apiFile(
      "    metadata {\n      a [\n        'p',\n        'q'\n      ]\n      b 'y' // keep\n      // tail z\n    }\n    metadata { a 'late' }\n"));
    expect(result.subjects[0]).toMatchObject({ before: { a: ['x', 'z'], b: 'y' }, after: { a: ['p', 'q'], b: 'y' }, changed: true });
    await expectValidLikeC4(after);
  });

  it('array writes one array literal even for one value', async () => {
    const { files: after, result } = await written(files, { element: 'api' }, { action: 'set', block: 1, key: 'a', occurrence: 1, value: 'p', grouping: 'array' });
    expect(after['a.c4']).toBe(files['a.c4'].replace("      a 'x'\n", "      a ['p']\n"));
    expect(result.subjects[0]!.after).toEqual({ a: ['p', 'z'], b: 'y' });
  });

  it.each<[string, string, unknown, string]>([
    ['an array slot keeps the matched positions and its comment', "tags ['x', 'y'] // t", ['x', 'n'], "tags ['x', 'n'] // t"],
    ['an array slot takes one text as a one-item array', "tags ['x', 'y'] // t", 'solo', "tags ['solo'] // t"],
    ['a Boolean slot takes a Boolean, bare', 'on true', false, 'on false'],
    ['a text slot takes text', "t: 'x';", 'u', "t: 'u';"],
    ['a text slot takes an explicit txt', "t: 'x';", { txt: 'u' }, "t: 'u';"],
  ])('preserve: %s', async (_, attribute, value, expected) => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile(`    metadata {\n      ${attribute}\n      other 'o'\n    }\n`) };
    const key = attribute.split(/[ :]/)[0]!;
    const { files: after } = await written(source, { element: 'api' }, { action: 'set', block: 1, key, value: value as string });
    expect(after['a.c4']).toBe(source['a.c4'].replace(attribute, expected));
  });

  it('repeat: one attribute per value, consecutive at the target; each takes the separators of the replaced one at its index', async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile("    metadata { a 'x'; a: 'z'; b 'k' }\n") };
    const { files: after, result } = await written(source, { element: 'api' },
      { action: 'set', block: 1, key: 'a', value: ['1', '2', '3'], grouping: 'repeat' });
    expect(after['a.c4']).toBe(apiFile("    metadata { a '1'; a: '2'; a '3' b 'k' }\n"));
    expect(result.subjects[0]).toMatchObject({ before: { a: ['x', 'z'], b: 'k' }, after: { a: ['1', '2', '3'], b: 'k' } });
    await expectValidLikeC4(after);
  });

  it('repeat over neighbouring occurrences rewrites each in place, its comment kept on its line', async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile("    metadata {\n      a 'x'\n      a 'z' // two\n      b 'k'\n    }\n") };
    const { files: after, result } = await written(source, { element: 'api' }, { action: 'set', block: 1, key: 'a', value: ['1', '2'], grouping: 'repeat' });
    expect(after['a.c4']).toBe(apiFile("    metadata {\n      a '1'\n      a '2' // two\n      b 'k'\n    }\n"));
    expect(result.subjects[0]!.after).toEqual({ a: ['1', '2'], b: 'k' });
  });

  it('repeat over scattered occurrences: the first keeps its separators and comment, later ones the defaults or theirs, gathered after it', async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile("    metadata {\n      a: 'x'; // one\n      b 'k'\n      a 'z' // two\n    }\n") };
    const { files: after } = await written(source, { element: 'api' }, { action: 'set', block: 1, key: 'a', value: ['1', '2', '3'], grouping: 'repeat' });
    expect(after['a.c4']).toBe(apiFile("    metadata {\n      a: '1'; // one\n      a '2'\n      a '3'\n      b 'k'\n      // two\n    }\n"));
  });

  it.each<[string, string, string[], string]>([
    ['spaces around `:` and before `;`', "      a: 'x'; // one\n      b 'k'\n      a  :   'z' ; // two\n", ['1', '2', '3'],
      "      a: '1'; // one\n      a  :   '2' ;\n      a '3'\n      b 'k'\n      // two\n"],
    ['a tab instead of a colon', "      a 'x'\n      b 'k'\n      a\t'z';\n", ['1', '2'], "      a '1'\n      a\t'2';\n      b 'k'\n"],
    ['a comment between `:` and the value: the default space, the comment kept once', "      a 'x'\n      b 'k'\n      a: /* in */ 'z'\n", ['1', '2'],
      "      a '1'\n      a: '2'\n      b 'k'\n      /* in */\n"],
    ['a comment between the key and `:`: the `:` kept, the comment after the block\'s attributes', "      a 'x'\n      b 'k'\n      a /* c */: 'z'\n", ['1', '2'],
      "      a '1'\n      a: '2'\n      b 'k'\n      /* c */\n"],
    ['a comment between the key and the value: the default space', "      a 'x'\n      b 'k'\n      a /* c */ 'z'\n", ['1', '2'],
      "      a '1'\n      a '2'\n      b 'k'\n      /* c */\n"],
    ['a comment before `;`: the `;` kept', "      a 'x'\n      b 'k'\n      a 'z' /* c */;\n", ['1', '2'],
      "      a '1'\n      a '2';\n      b 'k'\n      /* c */\n"],
    ['three values over three occurrences: each its own', "      a 'x'\n      b 'k'\n      a 'y'\n      a: 'z';\n", ['1', '2', '3'],
      "      a '1'\n      a '2'\n      a: '3';\n      b 'k'\n"],
  ])('repeat over scattered occurrences: a gathered attribute keeps the written separators of the one whose place it takes, %s (review w2 finding 7)', async (_, body, value, expected) => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile(`    metadata {\n${body}    }\n`) };
    const { files: after, result } = await written(source, { element: 'api' }, { action: 'set', block: 1, key: 'a', value, grouping: 'repeat' });
    expect(after['a.c4']).toBe(apiFile(`    metadata {\n${expected}    }\n`));
    expect(result.subjects[0]!.after).toEqual({ a: value, b: 'k' });
    await expectValidLikeC4(after);
  });

  it('repeat with a Boolean writes it bare next to text', async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile("    metadata {\n      a 'x'\n    }\n") };
    const { files: after, result } = await written(source, { element: 'api' }, { action: 'set', block: 1, key: 'a', value: [false, 'x'], grouping: 'repeat' });
    expect(after['a.c4']).toBe(apiFile("    metadata {\n      a false\n      a 'x'\n    }\n"));
    expect(result.subjects[0]!.after).toEqual({ a: [false, 'x'] });
  });

  it('equal text is a no-op: no file, the same report', async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile("    metadata {\n      a 'x'\n      a 'z'\n    }\n") };
    const { m, result, files: after } = await written(source, { element: 'api' }, { action: 'set', block: 1, key: 'a', value: ['x', 'z'], grouping: 'repeat' });
    expect(after).toEqual(source);
    expect(m.serialize()).toEqual(source);
    expect(result).toMatchObject({ changedFiles: [], block: 1, blockRead: true });
    expect(result.subjects[0]).toMatchObject({ before: { a: ['x', 'z'] }, after: { a: ['x', 'z'] }, changed: false });
  });

  it('gathering scattered repeats is a change even when the effective map stays the same', async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile("    metadata {\n      a 'x'\n      b 'y'\n      a 'z'\n    }\n") };
    const { result, files: after } = await written(source, { element: 'api' }, { action: 'set', block: 1, key: 'a', value: ['x', 'z'], grouping: 'repeat' });
    expect(after['a.c4']).toBe(apiFile("    metadata {\n      a 'x'\n      a 'z'\n      b 'y'\n    }\n"));
    expect(result.changedFiles).toEqual(['a.c4']);
    expect(result.subjects[0]).toMatchObject({ before: { a: ['x', 'z'], b: 'y' }, after: { a: ['x', 'z'], b: 'y' }, changed: false });
  });

  describe("form changes in the compact block a'x'b'y': one space only where tokens would merge", () => {
    const compact = { 'spec.c4': spec, 'a.c4': apiFile("    metadata { a'x'b'y' }\n") };
    it.each<[string, MetadataOccurrenceEdit, string, MetadataMap]>([
      ['a to repeated Booleans: left and right boundaries', { action: 'set', block: 1, key: 'a', value: [true, false], grouping: 'repeat' },
        "a true a false b'y'", { a: [true, false], b: 'y' }],
      ['a to text then a Boolean touching b', { action: 'set', block: 1, key: 'a', value: ['1', true], grouping: 'repeat' },
        "a'1' a true b'y'", { a: ['1', true], b: 'y' }],
      ['a to repeated text: no boundary merges', { action: 'set', block: 1, key: 'a', value: ['1', '2'], grouping: 'repeat' },
        "a'1' a '2'b'y'", { a: ['1', '2'], b: 'y' }],
      ['b to a Boolean then text', { action: 'set', block: 1, key: 'b', value: [true, '2'], grouping: 'repeat' },
        "a'x'b true b '2'", { a: 'x', b: [true, '2'] }],
      ['a to a one-item array', { action: 'set', block: 1, key: 'a', value: ['1'], grouping: 'array' },
        "a['1']b'y'", { a: '1', b: 'y' }],
      ['a to one Boolean, touching b', { action: 'set', block: 1, key: 'a', value: [true], grouping: 'repeat' },
        "a true b'y'", { a: true, b: 'y' }],
    ])('%s', async (_, edit, block, metadata) => {
      const { files: after, m } = await written(compact, { element: 'api' }, edit);
      expect(after['a.c4']).toBe(apiFile(`    metadata { ${block} }\n`));
      expect(m.getElement('api')!.metadata).toEqual(metadata);
      await expectValidLikeC4(after);
      // LikeC4 reads both keys: a repeated key as one array of its values.
      const native = await buildLikeC4Model(after);
      expect(Object.keys(native.elements['api']!.metadata ?? {}).sort()).toEqual(['a', 'b']);
    });

    it('two compact occurrences to three Booleans: a space at every boundary', async () => {
      const source = { 'spec.c4': spec, 'a.c4': apiFile("    metadata { a'x'a'y'b'z' }\n") };
      const { files: after, m } = await written(source, { element: 'api' }, { action: 'set', block: 1, key: 'a', value: [true, false, true], grouping: 'repeat' });
      expect(after['a.c4']).toBe(apiFile("    metadata { a true a false a true b'z' }\n"));
      expect(m.getElement('api')!.metadata).toEqual({ a: [true, false, true], b: 'z' });
      await expectValidLikeC4(after);
    });
  });
});

describe('row 44: remove deletes one occurrence or every one of the key; the block stays', () => {
  const files = {
    'spec.c4': spec,
    'a.c4': apiFile("    metadata {\n      a 'x' // keep x\n      b 'y'\n      a 'z' // keep z\n    }\n"),
  };

  it('with an occurrence: that attribute; its trailing comment stays', async () => {
    const { files: after, result } = await written(files, { element: 'api' }, { action: 'remove', block: 1, key: 'a', occurrence: 2 });
    expect(after['a.c4']).toBe(apiFile("    metadata {\n      a 'x' // keep x\n      b 'y'\n      // keep z\n    }\n"));
    expect(result.subjects[0]).toMatchObject({ before: { a: ['x', 'z'], b: 'y' }, after: { a: 'x', b: 'y' }, changed: true });
  });

  it('without an occurrence: every attribute of the key, comments kept', async () => {
    const { files: after, result } = await written(files, { element: 'api' }, { action: 'remove', block: 1, key: 'a' });
    expect(after['a.c4']).toBe(apiFile("    metadata {\n      // keep x\n      b 'y'\n      // keep z\n    }\n"));
    expect(result.subjects[0]!.after).toEqual({ b: 'y' });
  });

  it('the emptied first block stays, so LikeC4 keeps reading it and not the next one', async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile("    metadata { a 'x' }\n    metadata { b 'y' }\n") };
    const { files: after, result } = await written(source, { element: 'api' }, { action: 'remove', block: 1, key: 'a' });
    expect(after['a.c4']).toBe(apiFile("    metadata { }\n    metadata { b 'y' }\n"));
    expect(result.subjects[0]).toMatchObject({ before: { a: 'x' }, after: {}, changed: true });
    const native = await buildLikeC4Model(after);
    expect(native.elements['api']!.metadata ?? {}).toEqual({});
  });

  it.each([
    ['a multi-line block', "    metadata {\n      a 'x' /* tail */ }\n"],
    ['a one-line block', "    metadata { a 'x' /* c */ }\n"],
  ])('the last attribute of %s, its comment followed by `}`: the comment on its own line, `}` on the next', async (_, body) => {
    const comment = /\/\*.*\*\//.exec(body)![0];
    const source = { 'spec.c4': spec, 'a.c4': apiFile(body) };
    const { files: after, result } = await written(source, { element: 'api' }, { action: 'remove', block: 1, key: 'a' });
    expect(after['a.c4']).toBe(apiFile(`    metadata {\n      ${comment}\n    }\n`));
    expect(result.subjects[0]).toMatchObject({ before: { a: 'x' }, after: {}, changed: true });
  });

  it("an instance's emptied own block shows its element's whole map, reported in full", async () => {
    const source = {
      'spec.c4': spec,
      'a.c4': "model {\n  api = service {\n    metadata {\n      v '1'\n      w '2'\n    }\n  }\n}\n" +
        "deployment {\n  zone z {\n    i = instanceOf api {\n      metadata {\n        v '9'\n      }\n    }\n  }\n}\n",
    };
    const { files: after, result } = await written(source, { deploymentInstance: 'z.i' }, { action: 'remove', block: 1, key: 'v' });
    expect(after['a.c4']).toBe(source['a.c4'].replace("      metadata {\n        v '9'\n      }\n", '      metadata {\n      }\n'));
    expect(result.subjects).toMatchObject([{ type: 'deploymentInstance', id: 'z.i', present: true,
      before: { v: '9' }, after: { v: '1', w: '2' }, changed: true }]);
  });
});

describe('row 45: insert adds an occurrence at the end, before or after an attribute, laid out as an addition', () => {
  const multi = { 'spec.c4': spec, 'a.c4': apiFile("    metadata {\n      a 'x' // c\n      b 'y'\n    }\n") };
  const oneLine = { 'spec.c4': spec, 'a.c4': apiFile("    metadata { a 'x'; b 'y' }\n") };

  it.each<[string, Files, MetadataOccurrenceEdit, string, MetadataMap]>([
    ['into an empty multi-line block, on its own line', { 'spec.c4': spec, 'a.c4': apiFile('    metadata {\n    }\n') },
      { action: 'insert', block: 1, key: 'k', value: 'v' }, "    metadata {\n      k 'v'\n    }\n", { k: 'v' }],
    ['into an empty one-line block, on its line', { 'spec.c4': spec, 'a.c4': apiFile('    metadata { }\n') },
      { action: 'insert', block: 1, key: 'k', value: 'v' }, "    metadata { k 'v' }\n", { k: 'v' }],
    ['at the end of a one-line block, which stays one line', oneLine,
      { action: 'insert', block: 1, key: 'k', value: true }, "    metadata { a 'x'; b 'y' k true }\n", { a: 'x', b: 'y', k: true }],
    ['before an attribute of a one-line block, next to it', oneLine,
      { action: 'insert', block: 1, key: 'k', value: 'v', position: { before: { key: 'b', occurrence: 1 } } },
      "    metadata { a 'x'; k 'v' b 'y' }\n", { a: 'x', k: 'v', b: 'y' }],
    ['before an attribute of a one-line block, a list laid out from the block line\'s indentation', oneLine,
      { action: 'insert', block: 1, key: 'k', value: ['v', 'w'], position: { before: { key: 'b', occurrence: 1 } } },
      "    metadata { a 'x'; k [\n      'v',\n      'w'\n    ] b 'y' }\n", { a: 'x', k: ['v', 'w'], b: 'y' }],
    ['before an attribute of a one-line block, repeated: the values on its line', oneLine,
      { action: 'insert', block: 1, key: 'k', value: ['n', 'm'], grouping: 'repeat', position: { before: { key: 'b', occurrence: 1 } } },
      "    metadata { a 'x'; k 'n' k 'm' b 'y' }\n", { a: 'x', k: ['n', 'm'], b: 'y' }],
    ['after an attribute of a one-line block, repeated: the values on its line', oneLine,
      { action: 'insert', block: 1, key: 'k', value: ['n', 'm'], grouping: 'repeat', position: { after: { key: 'a', occurrence: 1 } } },
      "    metadata { a 'x'; k 'n' k 'm' b 'y' }\n", { a: 'x', k: ['n', 'm'], b: 'y' }],
    ['set of a list in a one-line block: laid out from the block line\'s indentation, its `;` kept', oneLine,
      { action: 'set', block: 1, key: 'a', value: ['p', 'q'], grouping: 'array' },
      "    metadata { a [\n      'p',\n      'q'\n    ]; b 'y' }\n", { a: ['p', 'q'], b: 'y' }],
    ['at the end of a multi-line block, on its own line', multi,
      { action: 'insert', block: 1, key: 'k', value: ['1'], grouping: 'array' },
      "    metadata {\n      a 'x' // c\n      b 'y'\n      k ['1']\n    }\n", { a: 'x', b: 'y', k: '1' }],
    ['after an attribute and its comment: a new occurrence of an existing key', multi,
      { action: 'insert', block: 1, key: 'a', value: 'n', position: { after: { key: 'a', occurrence: 1 } } },
      "    metadata {\n      a 'x' // c\n      a 'n'\n      b 'y'\n    }\n", { a: ['x', 'n'], b: 'y' }],
    ['before the first attribute, repeated', multi,
      { action: 'insert', block: 1, key: 'b', value: ['n', 'm'], grouping: 'repeat', position: { before: { key: 'a', occurrence: 1 } } },
      "    metadata {\n      b 'n'\n      b 'm'\n      a 'x' // c\n      b 'y'\n    }\n", { b: ['n', 'm', 'y'], a: 'x' }],
    ['preserve with a list: one array literal laid out one item per line', multi,
      { action: 'insert', block: 1, key: 'k', value: ['v', 'w'] },
      "    metadata {\n      a 'x' // c\n      b 'y'\n      k [\n        'v',\n        'w'\n      ]\n    }\n", { a: 'x', b: 'y', k: ['v', 'w'] }],
  ])('%s', async (_, source, edit, block, metadata) => {
    const { files: after, result } = await written(source, { element: 'api' }, edit);
    expect(after['a.c4']).toBe(apiFile(block));
    expect(result.subjects[0]!.after).toEqual(metadata);
    await expectValidLikeC4(after);
  });

  const BODIES = ["    metadata { a 'x'; b 'y' }\n", "    metadata {\n      a 'x'\n    }\n", '    metadata { }\n'];
  it.each<[string, unknown, string, [string, string, string]]>([
    ['an array laid out one item per line', ['v', 'w'], "k [\n        'v',\n        'w'\n      ]", [
      "    metadata { a 'x'; b 'y' k [\n        'v',\n        'w'\n      ] }\n",
      "    metadata {\n      a 'x'\n      k [\n        'v',\n        'w'\n      ]\n    }\n",
      "    metadata { k [\n        'v',\n        'w'\n      ] }\n",
    ]],
    ['explicit Markdown', { md: 'line\nnext' }, "k '''\n        line\n        next\n      '''", [
      "    metadata { a 'x'; b 'y' k '''\n        line\n        next\n      ''' }\n",
      "    metadata {\n      a 'x'\n      k '''\n        line\n        next\n      '''\n    }\n",
      "    metadata { k '''\n        line\n        next\n      ''' }\n",
    ]],
    ['one text', 'one', "k 'one'", [
      "    metadata { a 'x'; b 'y' k 'one' }\n",
      "    metadata {\n      a 'x'\n      k 'one'\n    }\n",
      "    metadata { k 'one' }\n",
    ]],
  ])('%s is placed as the existing addition of a key places it (review w2 finding 14)', async (_, value, entry, expected) => {
    for (const [index, body] of BODIES.entries()) {
      const files = { 'spec.c4': spec, 'a.c4': apiFile(body) };
      const inserted = LikeC4Mutator.fromFiles(files);
      inserted.editMetadataOccurrence({ element: 'api' }, { action: 'insert', block: 1, key: 'k', value: value as string });
      expect(inserted.serialize()['a.c4']).toBe(apiFile(expected[index]!));
      expect(expected[index]).toContain(entry);
      await expectValidLikeC4({ ...files, ...inserted.serialize() });
      // The same text as the addition of the key by an update.
      const added = LikeC4Mutator.fromFiles(files);
      added.updateElement('api', { metadata: { k: value as string } });
      expect(inserted.serialize()).toEqual(added.serialize());
    }
  });

  it('an insert into a later block leaves the read block, and the report, unchanged', async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile("    metadata { a 'x' }\n    metadata { b 'y' }\n") };
    const { files: after, result } = await written(source, { element: 'api' }, { action: 'insert', block: 2, key: 'a', value: 'late' });
    expect(after['a.c4']).toBe(apiFile("    metadata { a 'x' }\n    metadata { b 'y' a 'late' }\n"));
    expect(result).toMatchObject({ changedFiles: ['a.c4'], block: 2, blockRead: false });
    expect(result.subjects[0]).toMatchObject({ before: { a: 'x' }, after: { a: 'x' }, changed: false });
  });
});

describe('row 46: the report gives every subject its maps before and after, at its declaration in the written text', () => {
  it("a declaration whose own edit changes its length: the range covers the new declaration", async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile("    metadata { a 'x' }\n") };
    const { files: after, result } = await written(source, { element: 'api' }, { action: 'set', block: 1, key: 'a', value: 'a longer value' });
    expect(declaration(after, result.subjects[0]!)).toBe("api = service {\n    metadata { a 'a longer value' }\n  }");
  });

  it('an extension edit above its recipient shifts the recipient; files given in reverse order', async () => {
    const source = {
      'z.c4': "model {\n  extend api {\n    metadata { e 'x' }\n  }\n  service api {\n    metadata { own '1' }\n  }\n}\n",
      'a.c4': spec,
    };
    const { files: after, result } = await written(source, { elementExtend: { fqn: 'api', file: 'z.c4' } },
      { action: 'set', block: 1, key: 'e', value: 'longer value' });
    expect(after['z.c4']).toBe(source['z.c4'].replace("e 'x'", "e 'longer value'"));
    expect(result.subjects).toMatchObject([{ type: 'element', fqn: 'api', file: 'z.c4', present: true,
      before: { own: '1', e: 'x' }, after: { own: '1', e: 'longer value' }, changed: true }]);
    expect(declaration(after, result.subjects[0]!)).toBe("service api {\n    metadata { own '1' }\n  }");
  });

  it('a shared extension: one entry per recipient, told apart by range; the reverse relationship is no subject; changed per map', async () => {
    const source = {
      'spec.c4': spec,
      'm.c4': "model {\n  service a\n  service b\n  a -> b\n  b -> a\n  a -> b {\n    metadata { k 'v' }\n  }\n" +
        "  extend a -> b {\n    metadata { j '1' }\n  }\n}\n",
    };
    const owner = { relationshipExtend: { source: 'a', target: 'b', file: 'm.c4', position: { file: 'm.c4', line: 4, column: 3 }, shared: true } };
    const { files: after, result } = await written(source, owner, { action: 'insert', block: 1, key: 'k', value: 'v' });
    expect(after['m.c4']).toBe(source['m.c4'].replace("metadata { j '1' }", "metadata { j '1' k 'v' }"));
    expect(result.subjects).toEqual([
      { type: 'relationship', sourceFqn: 'a', targetFqn: 'b', bidirectional: false, file: 'm.c4',
        sourceRange: expect.objectContaining({ offset: after['m.c4']!.indexOf('a -> b\n') }), present: true,
        before: { j: '1' }, after: { j: '1', k: 'v' }, changed: true },
      { type: 'relationship', sourceFqn: 'a', targetFqn: 'b', bidirectional: false, file: 'm.c4',
        sourceRange: expect.objectContaining({ offset: after['m.c4']!.indexOf('a -> b {') }), present: true,
        before: { k: 'v', j: '1' }, after: { k: 'v', j: '1' }, changed: false },
    ]);
    expect(declaration(after, result.subjects[0]!)).toBe('a -> b');
    expect(declaration(after, result.subjects[1]!)).toBe("a -> b {\n    metadata { k 'v' }\n  }");
  });

  it('two relationships with the same coordinates in two files: the selected one alone (review w2 finding 10)', async () => {
    // Equal prefixes and lengths: the two relationships have the same range, only the file tells them apart.
    const source = {
      'spec.c4': spec + 'model {\n  service a\n  service b\n}\n',
      'x.c4': "model {\n  a -> b {\n    metadata { k 'x' }\n  }\n}\n",
      'y.c4': "model {\n  a -> b {\n    metadata { k 'y' }\n  }\n}\n",
    };
    const range = { offset: 10, end: 45, line: 1, column: 2 };
    const at = (file: string) => ({ relationship: { source: 'a', target: 'b', position: { file, line: 2, column: 3 } } });
    const read = (m: LikeC4Mutator, file: string) => m.getMetadataSource(at(file)).subjects.map((s) => [s.file, s.sourceRange, s.metadata]);
    const original = LikeC4Mutator.fromFiles(source);
    expect(read(original, 'x.c4')).toEqual([['x.c4', range, { k: 'x' }]]);
    expect(read(original, 'y.c4')).toEqual([['y.c4', range, { k: 'y' }]]);
    // Not through `written`: its relationship read finds a subject by range, which both relationships share.
    const m = LikeC4Mutator.fromFiles(source);
    const result = m.editMetadataOccurrence(at('y.c4'), { action: 'set', block: 1, key: 'k', value: 'z' });
    const after = { ...source, ...m.serialize() };
    expect(result).toMatchObject({ changedFiles: ['y.c4'], block: 1, blockRead: true });
    expect(after['x.c4']).toBe("model {\n  a -> b {\n    metadata { k 'x' }\n  }\n}\n");
    expect(after['y.c4']).toBe("model {\n  a -> b {\n    metadata { k 'z' }\n  }\n}\n");
    expect(result.subjects).toEqual([{
      type: 'relationship', sourceFqn: 'a', targetFqn: 'b', bidirectional: false, file: 'y.c4', sourceRange: range,
      present: true, before: { k: 'y' }, after: { k: 'z' }, changed: true,
    }]);
    expect(read(m, 'x.c4')).toEqual([['x.c4', range, { k: 'x' }]]);
    expect(read(m, 'y.c4')).toEqual([['y.c4', range, { k: 'z' }]]);
  });

  it('a bidirectional relationship is reported as such', async () => {
    const source = { 'spec.c4': spec, 'm.c4': "model {\n  service a\n  service b\n  a <-> b {\n    metadata { k 'v' }\n  }\n}\n" };
    const { result } = await written(source, { relationship: { source: 'a', target: 'b' } }, { action: 'set', block: 1, key: 'k', value: 'w' });
    expect(result.subjects).toMatchObject([{ type: 'relationship', bidirectional: true, before: { k: 'v' }, after: { k: 'w' }, changed: true }]);
  });

  it("an instance whose map switches from its own to the inherited one with the key's value unchanged", async () => {
    const source = {
      'spec.c4': spec,
      'a.c4': "model {\n  api = service {\n    metadata {\n      v '1'\n    }\n  }\n}\n" +
        "deployment {\n  zone z {\n    i = instanceOf api {\n      metadata {\n        v '1'\n      }\n    }\n  }\n}\n",
    };
    const { result } = await written(source, { deploymentInstance: 'z.i' }, { action: 'remove', block: 1, key: 'v' });
    expect(result.subjects).toMatchObject([{ before: { v: '1' }, after: { v: '1' }, changed: false }]);
  });

  it("an instance whose own map is replaced by an inherited one of the same size with other keys is changed", async () => {
    const source = {
      'spec.c4': spec,
      'a.c4': "model {\n  api = service {\n    metadata {\n      w '2'\n    }\n  }\n}\n" +
        "deployment {\n  zone z {\n    i = instanceOf api {\n      metadata {\n        v '9'\n      }\n    }\n  }\n}\n",
    };
    const { result } = await written(source, { deploymentInstance: 'z.i' }, { action: 'remove', block: 1, key: 'v' });
    expect(result.subjects).toMatchObject([{ id: 'z.i', before: { v: '9' }, after: { w: '2' }, changed: true }]);
  });

  it.each<[string, string, MetadataOccurrenceEdit, string, MetadataMap, MetadataMap]>([
    ['two values become one whose text is as long as the list', "    metadata { a 'x'; a 'y' }\n",
      { action: 'set', block: 1, key: 'a', value: ['xy'], grouping: 'repeat' }, "    metadata { a 'xy'; }\n", { a: ['x', 'y'] }, { a: 'xy' }],
    ['one value becomes two', "    metadata { a 'xy' }\n",
      { action: 'insert', block: 1, key: 'a', value: 'n' }, "    metadata { a 'xy' a 'n' }\n", { a: 'xy' }, { a: ['xy', 'n'] }],
  ])('a key whose value changes between a list and one text is changed: %s', async (_, body, edit, expected, before, after) => {
    const { result, files: written_ } = await written({ 'spec.c4': spec, 'a.c4': apiFile(body) }, { element: 'api' }, edit);
    expect(written_['a.c4']).toBe(apiFile(expected));
    expect(result.subjects).toMatchObject([{ before, after, changed: true }]);
  });

  it('an edit in an ignored block: changed false for every subject; the edit is never refused for its effect', async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile("    metadata { a 'x' }\n    metadata { b 'y' }\n") };
    const { result } = await written(source, { element: 'api' }, { action: 'remove', block: 2, key: 'b' });
    expect(result).toMatchObject({ changedFiles: ['a.c4'], block: 2, blockRead: false });
    expect(result.subjects.map((subject) => subject.changed)).toEqual([false]);
  });
});

describe('row 47: the numbers the source read lists address the same constructs in the write', () => {
  const files: Files = {
    'spec.c4': spec,
    'model.c4': "model {\n  service api {\n    metadata { a 'x' }\n    metadata { k 'u'; k 'v'; k 'w' }\n  }\n  service db\n" +
      "  api -> db {\n    metadata { r 'a' }\n    metadata { k 'u'; k 'v'; k 'w' }\n  }\n}\n",
    'ext.c4': "model {\n  extend api {\n    metadata { k 'u'; k 'v'; k 'w' }\n  }\n  extend api -> db {\n    metadata { k 'u'; k 'v'; k 'w' }\n  }\n}\n" +
      "deployment {\n  extend prod {\n    metadata { k 'u'; k 'v'; k 'w' }\n  }\n}\n",
    'deploy.c4': "deployment {\n  zone prod {\n    metadata { n 'x' }\n    metadata { k 'u'; k 'v'; k 'w' }\n" +
      "    inst = instanceOf api {\n      metadata { i 'x' }\n      metadata { k 'u'; k 'v'; k 'w' }\n    }\n  }\n  zone east\n" +
      "  east -> prod {\n    metadata { dr 'x' }\n    metadata { k 'u'; k 'v'; k 'w' }\n  }\n}\n",
  };
  const owners: [string, MetadataOwner][] = [
    ['an element', { element: 'api' }],
    ['an element extension', { elementExtend: { fqn: 'api', file: 'ext.c4' } }],
    ['a relationship', { relationship: { source: 'api', target: 'db' } }],
    ['a relationship extension', { relationshipExtend: { source: 'api', target: 'db', file: 'ext.c4' } }],
    ['a deployment node', { deploymentNode: 'prod' }],
    ['a deployment extension', { deploymentExtend: { node: 'prod', file: 'ext.c4' } }],
    ['an instance', { deploymentInstance: 'prod.inst' }],
    ['a deployment relationship', { deploymentRelationship: { source: { id: 'east' }, target: { id: 'prod' } } }],
  ];

  /** The listed block `k 'u'; k 'v'; k 'w'` of `owner`, its file's text and its three attributes in source order. */
  const listedOf = (owner: MetadataOwner) => {
    const listed = LikeC4Mutator.fromFiles(files).getMetadataSource(owner).blocks.at(-1)!;
    const [u, v, w] = listed.attributes;
    expect(listed.attributes.map(({ key, occurrence, value }) => [key, occurrence, value])).toEqual([['k', 1, 'u'], ['k', 2, 'v'], ['k', 3, 'w']]);
    return { listed, text: files[listed.file]!, u: u!, v: v!, w: w! };
  };
  const shifted = (range: { offset: number; end: number; line: number; column: number }, by: number) =>
    ({ ...range, offset: range.offset - by, end: range.end - by, column: range.column - by });

  it.each(owners)('%s: set hits the listed middle attribute', (_, owner) => {
    const { listed, text, v } = listedOf(owner);
    const set = LikeC4Mutator.fromFiles(files);
    set.editMetadataOccurrence(owner, { action: 'set', block: listed.block, key: 'k', occurrence: v.occurrence, value: 'NEW' });
    // The listed range runs to the attribute's `;`, which the set keeps.
    expect(text.slice(v.sourceRange.offset, v.sourceRange.end)).toBe("k 'v';");
    expect(set.serialize()[listed.file]).toBe(`${text.slice(0, v.sourceRange.offset)}k 'NEW';${text.slice(v.sourceRange.end)}`);
  });

  it.each(owners)('%s: removing the first or the middle of three leaves the others, the later one shifted and renumbered (review w2 finding 13)', (_, owner) => {
    const { listed, text, u, v, w } = listedOf(owner);
    // The first goes with the `; ` after it, the middle one likewise: the next attribute takes its place.
    for (const [gone, next, kept] of [[u, v, [v, w]], [v, w, [u, w]]] as const) {
      const m = LikeC4Mutator.fromFiles(files);
      m.editMetadataOccurrence(owner, { action: 'remove', block: listed.block, key: 'k', occurrence: gone.occurrence });
      const cut = next.sourceRange.offset - gone.sourceRange.offset;
      expect(m.serialize()[listed.file]).toBe(text.slice(0, gone.sourceRange.offset) + text.slice(next.sourceRange.offset));
      const reread = m.getMetadataSource(owner).blocks.at(-1)!;
      expect(reread.attributes).toEqual([
        { ...kept[0], occurrence: 1, sourceRange: kept[0] === u ? u.sourceRange : shifted(kept[0].sourceRange, cut) },
        { ...kept[1], occurrence: 2, sourceRange: shifted(kept[1].sourceRange, cut) },
      ]);
    }
  });

  it.each(owners)('%s: an insert before the listed first attribute shifts the numbers; the next edit takes its number from a re-read', (_, owner) => {
    const { listed, u } = listedOf(owner);
    const m = LikeC4Mutator.fromFiles(files);
    m.editMetadataOccurrence(owner, { action: 'insert', block: listed.block, key: 'k', value: 'first',
      position: { before: { key: u.key, occurrence: u.occurrence } } });
    const reread = m.getMetadataSource(owner).blocks.at(-1)!;
    expect(reread.attributes.map(({ key, occurrence, value }) => [key, occurrence, value]))
      .toEqual([['k', 1, 'first'], ['k', 2, 'u'], ['k', 3, 'v'], ['k', 4, 'w']]);
    const w = reread.attributes.find((attribute) => attribute.value === 'w')!;
    m.editMetadataOccurrence(owner, { action: 'set', block: reread.block, key: w.key, occurrence: w.occurrence, value: 'NEW' });
    expect(m.getMetadataSource(owner).blocks.at(-1)!.attributes.map(({ value }) => value)).toEqual(['first', 'u', 'v', 'NEW']);
  });
});

describe('row 48: the write selects and checks its owner as the matching update does', () => {
  const workspace = (files: Files) => async () => (await LikeC4Workspace.fromFiles({
    rootName: 'workspace', files, configs: { 'app/likec4.config.json': JSON.stringify({ name: 'app', include: { paths: ['../shared'] } }) },
  })).bind('app');

  it('an extension in an editable file is written although its target is declared in a read-only one', async () => {
    const files = {
      'shared/s.c4': spec + 'model {\n  service api\n}\n',
      'app/e.c4': "model {\n  extend api {\n    metadata { e 'x' }\n  }\n}\n",
    };
    const { files: after, result } = await written(files, { elementExtend: { fqn: 'api', file: 'app/e.c4' } },
      { action: 'set', block: 1, key: 'e', value: 'y' }, workspace(files));
    expect(after).toEqual({ ...files, 'app/e.c4': files['app/e.c4'].replace("e 'x'", "e 'y'") });
    expect(result).toMatchObject({ changedFiles: ['app/e.c4'], subjects: [{ fqn: 'api', file: 'shared/s.c4', before: { e: 'x' }, after: { e: 'y' } }] });
  });

  it('a shared relationship extension needs the consent: refused on owner.relationshipExtend.shared, written with it', async () => {
    const files = { 'spec.c4': spec, 'm.c4': "model {\n  service s\n  service t\n  s -> t\n  s -> t\n  extend s -> t { metadata { k 'v' } }\n}\n" };
    const extension = { source: 's', target: 't', file: 'm.c4', position: { file: 'm.c4', line: 4, column: 3 } };
    const m = LikeC4Mutator.fromFiles(files);
    let refused: unknown;
    try {
      m.editMetadataOccurrence({ relationshipExtend: extension }, { action: 'set', block: 1, key: 'k', value: 'w' });
    } catch (error) {
      refused = error;
    }
    expect(refused).toBeInstanceOf(InvalidWriteError);
    expect(refused).toMatchObject({ field: 'owner.relationshipExtend.shared' });
    expect(m.serialize()).toEqual(files);
    const { files: after, result } = await written(files, { relationshipExtend: { ...extension, shared: true } }, { action: 'set', block: 1, key: 'k', value: 'w' });
    expect(after['m.c4']).toBe(files['m.c4'].replace("k 'v'", "k 'w'"));
    expect(result.subjects.map(({ before, after: value }) => [before, value])).toEqual([[{ k: 'v' }, { k: 'w' }], [{ k: 'v' }, { k: 'w' }]]);
  });

  it.each<[string, MetadataOwner, string]>([
    ['an element declared read-only', { element: 'api' }, 'owner.element'],
    ['a relationship declared read-only', { relationship: { source: 'api', target: 'db' } }, 'owner.relationship.source'],
    ['a relationship at its position in a read-only file', { relationship: { source: 'api', target: 'db', position: { file: 'shared/s.c4', line: 10, column: 3 } } },
      'owner.relationship.position'],
    ['a deployment node declared read-only', { deploymentNode: 'east' }, 'owner.deploymentNode'],
    ['a deployment instance declared read-only', { deploymentInstance: 'east.i' }, 'owner.deploymentInstance'],
    ['a deployment relationship found without an address in a read-only file only', {
      deploymentRelationship: { source: { id: 'west' }, target: { id: 'east' } },
    }, 'owner.deploymentRelationship.source'],
    ['a deployment relationship addressed in a read-only file', {
      deploymentRelationship: { source: { id: 'east' }, target: { id: 'west' }, address: { file: 'shared/s.c4', occurrence: 1 } },
    }, 'owner.deploymentRelationship.address.file'],
  ])("%s is refused with the update's error on its field; its block is read", async (_, owner, field) => {
    const files = {
      'shared/s.c4': spec + "model {\n  service api {\n    metadata { k 'ro' }\n  }\n  service db\n  api -> db { metadata { k 'ro' } }\n}\n" +
        "deployment {\n  zone east {\n    metadata { k 'ro' }\n    i = instanceOf api { metadata { k 'ro' } }\n  }\n  zone west\n" +
        "  east -> west { metadata { k 'ro' } }\n  west -> east { metadata { k 'ro' } }\n}\n",
      'app/d.c4': 'deployment {\n  east -> west\n}\n',
    };
    const m = await workspace(files)();
    const sources = m.serialize();
    // The read of the same owner is not refused: the refusal is the write's.
    expect(m.getMetadataSource(owner).blocks.map((block) => [block.file, block.attributes.map(({ key, value }) => [key, value])]))
      .toEqual([['shared/s.c4', [['k', 'ro']]]]);
    let refused: unknown;
    try {
      m.editMetadataOccurrence(owner, { action: 'set', block: 1, key: 'k', value: 'w' });
    } catch (error) {
      refused = error;
    }
    expect(refused).toBeInstanceOf(InvalidWriteError);
    expect(refused).toMatchObject({ field });
    expect(m.serialize()).toEqual(sources);
  });

  it('a key the subject already has from another body is written; the report shows the merged result', async () => {
    const files = { 'spec.c4': spec, 'z.c4': "model {\n  extend api {\n    metadata { e 'x' }\n  }\n  service api {\n    metadata { own '1' }\n  }\n}\n" };
    const { files: after, result } = await written(files, { elementExtend: { fqn: 'api', file: 'z.c4' } }, { action: 'insert', block: 1, key: 'own', value: '2' });
    expect(after['z.c4']).toBe(files['z.c4'].replace("metadata { e 'x' }", "metadata { e 'x' own '2' }"));
    expect(result.subjects).toMatchObject([{ before: { own: '1', e: 'x' }, after: { own: ['1', '2'], e: 'x' }, changed: true }]);
  });
});

describe('the insertion point is the block\'s own `{` token (review w2 finding 3, US-8, ИНВ-1)', () => {
  const commented = "    metadata /* { */ { }\n";
  const added = "    metadata /* { */ { k 'v' }\n";

  it('an insert into an empty block goes after its `{`, not after a `{` inside a comment', async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile(commented) };
    const { m, files: after, result } = await written(source, { element: 'api' }, { action: 'insert', block: 1, key: 'k', value: 'v' });
    expect(after['a.c4']).toBe(apiFile(added));
    expect(m.getMetadataSource({ element: 'api' }).blocks[0]!.attributes).toMatchObject([{ key: 'k', occurrence: 1, value: 'v', form: 'text' }]);
    expect(result.subjects[0]).toMatchObject({ before: {}, after: { k: 'v' }, changed: true });
    await expectValidLikeC4(after);
  });

  it('an update adding a key to that block puts it there too', async () => {
    const m = LikeC4Mutator.fromFiles({ 'spec.c4': spec, 'a.c4': apiFile(commented) });
    m.updateElement('api', { metadata: { k: 'v' } });
    expect(m.serialize()['a.c4']).toBe(apiFile(added));
    expect(m.getElement('api')!.metadata).toEqual({ k: 'v' });
  });

  it('a later block: the new occurrence is read in it, the effective map stays', async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile(`    metadata { a 'x' }\n${commented}`) };
    const { m, files: after, result } = await written(source, { element: 'api' }, { action: 'insert', block: 2, key: 'k', value: 'v' });
    expect(after['a.c4']).toBe(apiFile(`    metadata { a 'x' }\n${added}`));
    expect(m.getMetadataSource({ element: 'api' }).blocks[1]!.attributes).toMatchObject([{ key: 'k', occurrence: 1, value: 'v' }]);
    expect(result).toMatchObject({ blockRead: false, subjects: [{ before: { a: 'x' }, after: { a: 'x' }, changed: false }] });
  });
});

describe('a block whose `{` and `}` are on different lines gets the new attribute on a line of its own (review w2 finding 4, US-8, ИНВ-9)', () => {
  const tailBrace = "    metadata {\n      a 'x' /* tail */ }\n";
  const openLine = "    metadata { a 'x'\n    }\n";
  const below = "    metadata {\n      a 'x' /* tail */\n      k 'v' }\n";
  const crlf = (text: string) => text.replace(/\n/g, '\r\n');
  const insert = (position?: Extract<MetadataOccurrenceEdit, { action: 'insert' }>['position']): MetadataOccurrenceEdit =>
    ({ action: 'insert', block: 1, key: 'k', value: 'v', ...(position && { position }) }) as MetadataOccurrenceEdit;

  it.each<[string, string, MetadataOccurrenceEdit, string, string[]]>([
    ['the `}` after a trailing comment, at the end: below the comment, which stays with a', tailBrace, insert(), below, ['a', 'k']],
    ['the `}` after a trailing comment, after a: the same', tailBrace, insert({ after: { key: 'a', occurrence: 1 } }), below, ['a', 'k']],
    ['a on the `{` line, before a: k on its own line, a starts the next', openLine, insert({ before: { key: 'a', occurrence: 1 } }),
      "    metadata {\n      k 'v'\n      a 'x'\n    }\n", ['k', 'a']],
    ['a on the `{` line, at the end: above the `}`', openLine, insert(), "    metadata { a 'x'\n      k 'v'\n    }\n", ['a', 'k']],
    ['a on the `{` line, after a: below it', openLine, insert({ after: { key: 'a', occurrence: 1 } }), "    metadata { a 'x'\n      k 'v'\n    }\n", ['a', 'k']],
    ['a on the `{` line after spaces, before a: k on its own line', "    metadata {  a 'x'\n    }\n", insert({ before: { key: 'a', occurrence: 1 } }),
      "    metadata {\n      k 'v'\n      a 'x'\n    }\n", ['k', 'a']],
    ['a ending its line with spaces, after a: below it, the spaces kept', "    metadata {\n      a 'x'  \n    }\n", insert({ after: { key: 'a', occurrence: 1 } }),
      "    metadata {\n      a 'x'  \n      k 'v'\n    }\n", ['a', 'k']],
    ['the `}` right after a trailing comment, after a: below the comment, before the `}`', "    metadata {\n      a 'x' /* tail */}\n", insert({ after: { key: 'a', occurrence: 1 } }),
      "    metadata {\n      a 'x' /* tail */\n      k 'v'}\n", ['a', 'k']],
  ])('%s', async (_, body, edit, expected, keys) => {
    for (const convert of [(text: string) => text, crlf]) {
      const source = { 'spec.c4': convert(spec), 'a.c4': convert(apiFile(body)) };
      const { m, files: after } = await written(source, { element: 'api' }, edit);
      expect(after['a.c4']).toBe(convert(apiFile(expected)));
      expect(m.getMetadataSource({ element: 'api' }).blocks[0]!.attributes.map((attribute) => attribute.key)).toEqual(keys);
      expect(m.getElement('api')!.metadata).toEqual({ a: 'x', k: 'v' });
    }
    await expectValidLikeC4({ 'spec.c4': spec, 'a.c4': apiFile(expected) });
  });

  it.each<[string, string, Record<string, string>, string]>([
    ['the `}` after a trailing comment', tailBrace, { k: 'v' }, below],
    ['the `}` on a line of its own, an attribute on the `{` line: one level past the `}` line', "    metadata { c 'c'\n      }\n", { a: 'x' },
      "    metadata { c 'c'\n        a 'x'\n      }\n"],
    ['the `}` after a comment and an attribute: at their line\'s indentation', "    metadata { c 'c'\n      /* x */ d 'd' }\n", { a: 'x' },
      "    metadata { c 'c'\n      /* x */ d 'd'\n      a 'x' }\n"],
    ['the `}` after a tab: the tab stays before the `}`', "    metadata {\n      c 'c'\t}\n", { a: 'x' }, "    metadata {\n      c 'c'\n      a 'x'\t}\n"],
    ['two new keys: each on a line of its own', "    metadata {\n      c 'c' }\n", { a: 'x', b: 'y' }, "    metadata {\n      c 'c'\n      a 'x'\n      b 'y' }\n"],
  ])('an update adding a key to such a block places it the same way: %s', async (_, body, metadata, expected) => {
    const m = LikeC4Mutator.fromFiles({ 'spec.c4': spec, 'a.c4': apiFile(body) });
    m.updateElement('api', { metadata });
    expect(m.serialize()['a.c4']).toBe(apiFile(expected));
    await expectValidLikeC4({ 'spec.c4': spec, 'a.c4': apiFile(expected) });
  });

  it('removing the inserted occurrence again leaves a with its trailing comment', () => {
    const m = LikeC4Mutator.fromFiles({ 'spec.c4': spec, 'a.c4': apiFile(tailBrace) });
    m.editMetadataOccurrence({ element: 'api' }, insert());
    m.editMetadataOccurrence({ element: 'api' }, { action: 'remove', block: 1, key: 'k' });
    const text = m.serialize()['a.c4']!;
    expect(text).toContain("\n      a 'x' /* tail */\n");
    expect(m.getMetadataSource({ element: 'api' }).blocks[0]!.attributes).toMatchObject([{ key: 'a', occurrence: 1, value: 'x' }]);
    expect(m.getElement('api')!.metadata).toEqual({ a: 'x' });
  });

  it.each<[string, string, MetadataOccurrenceEdit, string]>([
    ['after the first', "    metadata {\n      a 'x' b 'y'\n    }\n", insert({ after: { key: 'a', occurrence: 1 } }), "    metadata {\n      a 'x' k 'v' b 'y'\n    }\n"],
    ['before the second', "    metadata {\n      a 'x' b 'y'\n    }\n", insert({ before: { key: 'b', occurrence: 1 } }), "    metadata {\n      a 'x' k 'v' b 'y'\n    }\n"],
    ['before a longer key after `;`', "    metadata { a 'x'; bb 'y' }\n", insert({ before: { key: 'bb', occurrence: 1 } }), "    metadata { a 'x'; k 'v' bb 'y' }\n"],
  ])('next to an attribute that shares its line with another, the new one stays on that line, %s: no two attributes are parted', async (_, body, edit, expected) => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile(body) };
    const { files: after } = await written(source, { element: 'api' }, edit);
    expect(after['a.c4']).toBe(apiFile(expected));
  });

  it('after the last of two attributes that share the line of the `}`: below them, the `}` after it', async () => {
    const source = { 'spec.c4': spec, 'a.c4': apiFile("    metadata {\n      b 'y' a 'x' }\n") };
    const { files: after } = await written(source, { element: 'api' }, insert({ after: { key: 'a', occurrence: 1 } }));
    expect(after['a.c4']).toBe(apiFile("    metadata {\n      b 'y' a 'x'\n      k 'v' }\n"));
  });
});
