import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import type { MetadataPatch } from '../../src/mutator/metadata-values.js';
import { buildLikeC4Model } from '../helpers/likec4-model.js';

/**
 * lc4m-15.81 US-3: an instance without its own metadata that receives a
 * metadata patch copies the inherited values, and each copy carries the
 * written form of the source attribute the merge retained — its separators,
 * the comments it owns and the comments of its copied array items (ИНВ-9) —
 * at the instance's own indentation and with the instance file's line
 * ending.  Which values are copied, their order, types and grouping, and the
 * rollback check stay as in 0.26.0 (ИНВ-4).
 */

const SPEC = 'specification {\n  element service\n  deploymentNode vm\n}\n';
const ID = 'prod.i';

/** The element `x` with `block` in its body (the block's later lines are indented relative to its first). */
function model(block: string): string {
  return `${SPEC}model {\n  x = service {\n    ${block.split('\n').join('\n    ')}\n  }\n}\n`;
}

/** An `extend x` block in its own file holding `block`. */
function extension(block: string): string {
  return `model {\n  extend x {\n    ${block.split('\n').join('\n    ')}\n  }\n}\n`;
}

/** The instance `prod.i` with `body` (empty for no body, else lines at the indentation of the instance's entries). */
function deployment(body?: string): string {
  const inner = body === undefined ? '' : ` {\n${body.split('\n').map((line) => `      ${line}`).join('\n')}\n    }`;
  return `deployment {\n  prod = vm {\n    i = instanceOf x${inner}\n  }\n}\n`;
}

/** The instance file once its new `metadata` block holds `entries` (lines indented relative to the `metadata` keyword). */
function materialized(entries: string): string {
  return deployment(`metadata {\n${entries}\n}`);
}

const crlf = (text: string) => text.replaceAll('\n', '\r\n');

async function write(files: Record<string, string>, patch: MetadataPatch) {
  const m = LikeC4Mutator.fromFiles(files);
  m.updateDeploymentInstance(ID, { metadata: patch });
  const output = m.serialize();
  const native = await buildLikeC4Model(output);
  expect(native.errors).toEqual([]);
  return { m, output, sdk: m.getDeploymentInstance(ID)?.metadata, native: native.deployments.getters[ID]?.metadata };
}

function occurrences(text: string, part: string): number {
  return text.split(part).length - 1;
}

describe('instance materialization keeps the written form of its sources (US-3)', () => {
  it('copies the separators, the trailing and the inner comments of each source attribute', async () => {
    const files = {
      'm.c4': model("metadata {\n  owner: 'a'; // team\n  spaced :  'x' ;\n  inner: /* note */ 'y'\n  boxed 'z' /* tail */\n  flag true;\n}"),
      'd.c4': deployment(),
    };
    const { output, sdk, native } = await write(files, { added: 'n' });
    // The instance's own indentation: the model's entries stand at six spaces, the instance's at eight.
    expect(output['d.c4']).toBe(materialized(
      "  owner: 'a'; // team\n  spaced :  'x' ;\n  inner: /* note */ 'y'\n  boxed 'z' /* tail */\n  flag true;\n  added 'n'",
    ));
    expect(output['m.c4']).toBe(files['m.c4']);
    expect(sdk).toEqual({ owner: 'a', spaced: 'x', inner: 'y', boxed: 'z', flag: true, added: 'n' });
    expect(native).toEqual({ owner: 'a', spaced: 'x', inner: 'y', boxed: 'z', flag: 'true', added: 'n' });
  });

  it('writes the instance file line ending and keeps the comment bytes of a source in another file', async () => {
    const source = "metadata {\n  a: 'x'; // keep\n  tags [\n    'p', // cp\n    /* lead */ 'q'\n  ] // arr\n}";
    for (const [name, sourceEol, instanceEol] of [['LF source, CRLF instance', '\n', '\r\n'], ['CRLF source, LF instance', '\r\n', '\n']] as const) {
      const files = {
        'm.c4': model(source).replaceAll('\n', sourceEol),
        'd.c4': deployment().replaceAll('\n', instanceEol),
      };
      const { output, sdk, native } = await write(files, { z: 'n' });
      const expected = materialized("  a: 'x'; // keep\n  tags [\n    'p', // cp\n    /* lead */ 'q'\n  ] // arr\n  z 'n'");
      expect(output['d.c4'], name).toBe(expected.replaceAll('\n', instanceEol));
      expect(output['m.c4'], name).toBe(files['m.c4']);
      expect(sdk, name).toEqual({ a: 'x', tags: ['p', 'q'], z: 'n' });
      expect(native, name).toEqual({ a: 'x', tags: ['p', 'q'], z: 'n' });
    }
  });
});

describe('a copy moves every line of its source to the instance\'s indentation (US-3)', () => {
  it.each([
    ['a source at column 0', `${SPEC}model {\n  x = service {\nmetadata {\nt [\n'p',\n'q'\n]\n}\n  }\n}\n`,
      "  t [\n  'p',\n  'q'\n  ]\n  z 'n'", { t: ['p', 'q'], z: 'n' }],
    ['a source file without a line break', "specification { element service deploymentNode vm } model { x = service { metadata { a 'x' } } }",
      "  a 'x'\n  z 'n'", { a: 'x', z: 'n' }],
    ['a source indented with tabs and spaces', `${SPEC}model {\n\tx = service {\n\t\tmetadata {\n\t\tt [\n\t\t  'p',\n\t\t  'q'\n\t\t]\n\t\t}\n\t}\n}\n`,
      "  t [\n    'p',\n    'q'\n  ]\n  z 'n'", { t: ['p', 'q'], z: 'n' }],
  ])('%s', async (_, source, entries, read) => {
    const { output, sdk, native } = await write({ 'm.c4': source, 'd.c4': deployment() }, { z: 'n' });
    expect(output['d.c4']).toBe(materialized(entries));
    expect(output['m.c4']).toBe(source);
    expect(sdk).toEqual(read);
    expect(native).toEqual(read);
  });

  it('copies a value with inner spaces and a double-quoted value byte for byte', async () => {
    const { output, sdk, native } = await write({ 'm.c4': model("metadata {\n  pad '  x'\n  dq \"y\"\n}"), 'd.c4': deployment() }, { z: 'n' });
    expect(output['d.c4']).toBe(materialized("  pad '  x'\n  dq \"y\"\n  z 'n'"));
    expect(sdk).toEqual({ pad: 'x', dq: 'y', z: 'n' });
    expect(native).toEqual({ pad: 'x', dq: 'y', z: 'n' });
  });

  it.each([
    ['a scalar: its content one level past the copy, its closing quotes at the copy\'s indentation',
      "metadata {\n  a '''\n    note\n  '''\n}", "  a '''\n    note\n  '''\n  z 'n'", { a: 'note', z: 'n' }],
    ['a position on its own line: its content one level past the position, its closing quotes at the position\'s indentation',
      "metadata {\n  t [\n    '''\n      note\n    ''',\n    'b'\n  ]\n}", "  t [\n    '''\n      note\n    ''',\n    'b'\n  ]\n  z 'n'", { t: ['note', 'b'], z: 'n' }],
  ])('copies a Markdown value at the instance\'s indentation: %s', async (_, block, entries, read) => {
    const { output, sdk, native } = await write({ 'm.c4': model(block), 'd.c4': deployment() }, { z: 'n' });
    expect(output['d.c4']).toBe(materialized(entries));
    expect(sdk).toEqual(read);
    expect(native).toEqual(read);
  });
});

describe('copied array items carry only their own comments (US-3, SC-009)', () => {
  it('copies every position comment and the array comment of a fully copied array', async () => {
    const files = {
      'm.c4': model("metadata {\n  tags [\n    'a', // ca\n    'b' /* cb */\n  ] // arr\n  other ['p' /* cp */, 'q'] // whole\n}"),
      'd.c4': deployment(),
    };
    const { output, sdk } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(materialized(
      "  tags [\n    'a', // ca\n    'b' /* cb */\n  ] // arr\n  other ['p' /* cp */, 'q'] // whole\n  z 'n'",
    ));
    expect(sdk).toEqual({ tags: ['a', 'b'], other: ['p', 'q'], z: 'n' });
  });

  it('drops the comments of positions deduplicated away and the array comment of a partial copy', async () => {
    const files = {
      'm.c4': model("metadata {\n  tags ['a', 'b' /* list */] // attr\n}"),
      // 'b' is already the declaration's: the extension's copy keeps 'c' and the comment that leads it.
      'e.c4': extension("metadata {\n  tags ['b' /* lead c */, 'c' /* elist */] // ext\n}"),
      'd.c4': deployment(),
    };
    const { output, sdk, native } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(materialized("  tags ['a', 'b' /* list */] // attr\n  tags [/* lead c */ 'c'] // ext\n  z 'n'"));
    expect(occurrences(output['d.c4']!, '/* elist */')).toBe(0);
    expect(sdk).toEqual({ tags: ['a', 'b', 'c'], z: 'n' });
    expect(native).toEqual({ tags: ['a', 'b', 'c'], z: 'n' });
  });

  it.each([
    ['a position deduplicated away after the last copied one, with its comma', "metadata {\n  tags ['c', 'b']\n}"],
    ['the array comment of a partial copy, with the spaces before it', "metadata {\n  tags ['b', 'c'  /* elist */ ]\n}"],
  ])('drops %s', async (_, block) => {
    const files = { 'm.c4': model("metadata {\n  tags ['b']\n}"), 'e.c4': extension(block), 'd.c4': deployment() };
    const { output, sdk, native } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(materialized("  tags ['b']\n  tags ['c']\n  z 'n'"));
    expect(sdk).toEqual({ tags: ['b', 'c'], z: 'n' });
    expect(native).toEqual({ tags: ['b', 'c'], z: 'n' });
  });

  it('drops a multi-line position deduplicated away with its comment and keeps the others', async () => {
    const files = {
      'm.c4': model("metadata {\n  t ['a', 'b']\n}"),
      'e.c4': extension("metadata {\n  t [\n    'a', // ca\n    'c', // cc\n    'b', // cb\n    'd' // cd\n  ]\n}"),
      'd.c4': deployment(),
    };
    const { output, sdk } = await write(files, { z: 'n' });
    // `// cd` follows the last position: it is the array's, and the copy is partial.
    expect(output['d.c4']).toBe(materialized("  t ['a', 'b']\n  t [\n    'c', // cc\n    'd'\n  ]\n  z 'n'"));
    for (const comment of ['// ca', '// cb', '// cd']) expect(occurrences(output['d.c4']!, comment), comment).toBe(0);
    expect(sdk).toEqual({ t: ['a', 'b', 'c', 'd'], z: 'n' });
  });
});

describe('what is not copied contributes nothing (US-3, SC-009, ИНВ-9 (2))', () => {
  it('a patched source attribute leaves its trailing comment behind', async () => {
    const files = { 'm.c4': model("metadata { a 'x'; b 'y' // note\n}"), 'd.c4': deployment() };
    const { output, sdk } = await write(files, { b: 'patched' });
    expect(output['d.c4']).toBe(materialized("  a 'x';\n  b 'patched'"));
    expect(sdk).toEqual({ a: 'x', b: 'patched' });
  });

  it('a deleted key copies nothing of its source attribute', async () => {
    const files = { 'm.c4': model("metadata {\n  a 'x' // na\n  c 'z' // nc\n}"), 'd.c4': deployment() };
    const { output, sdk, native } = await write(files, { a: null });
    expect(output['d.c4']).toBe(materialized("  c 'z' // nc"));
    expect(sdk).toEqual({ c: 'z' });
    expect(native).toEqual({ c: 'z' });
  });

  it('a value from several bodies is copied once, in the form of the body the merge retained', async () => {
    const files = {
      'm.c4': model("metadata {\n  k: 'same'; // decl\n}"),
      'e.c4': extension("metadata {\n  k 'same' // ext\n}"),
      'd.c4': deployment(),
    };
    const { output, sdk } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(materialized("  k: 'same'; // decl\n  z 'n'"));
    expect(sdk).toEqual({ k: 'same', z: 'n' });
  });

  it('never copies a comment after a source block\'s closing brace', async () => {
    const files = { 'm.c4': model("metadata { a 'x' } // block"), 'd.c4': deployment() };
    const { output } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(materialized("  a 'x'\n  z 'n'"));
  });

  it('identifies comments by position: the same text is copied once, with the attribute it trails', async () => {
    const files = {
      'm.c4': model("metadata { a 'x'; b 'y' // note\n}"),
      'e.c4': extension("metadata {\n  c 'w' // note\n}"),
      'd.c4': deployment(),
    };
    const { output, sdk } = await write(files, { b: 'patched' });
    expect(output['d.c4']).toBe(materialized("  a 'x';\n  b 'patched'\n  c 'w' // note"));
    expect(occurrences(output['d.c4']!, '// note')).toBe(1);
    expect(sdk).toEqual({ a: 'x', b: 'patched', c: 'w' });
  });
});

describe('local attributes without an effective value pair with the copies (US-3, ОСТ-2-6, ОСТ-Р-3)', () => {
  it('moves pairs to the inherited order, keeps their local form and passes the rollback check', async () => {
    const files = {
      'm.c4': model("metadata {\n  a 'x' // src a\n  b 'y' // src b\n  b true\n}"),
      // Local key order b, a differs from the inherited a, b.
      'd.c4': deployment("metadata {\n  b: ''; // local b\n  c ''\n  a: '' // local a\n  b '' /* second b */\n  b ''\n}"),
    };
    const { output, sdk, native } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(materialized(
      "  c ''\n  a: 'x' // local a\n  b: 'y'; // local b\n  b true /* second b */\n  z 'n'",
    ));
    for (const comment of ['// src a', '// src b']) expect(occurrences(output['d.c4']!, comment), comment).toBe(0);
    expect(sdk).toEqual({ a: 'x', b: ['y', true], z: 'n' });
    expect(native).toEqual({ a: 'x', b: ['y', 'true'], z: 'n' });
  });

  it('inserts unpaired copies of a mixed Boolean and text group right after the pair', async () => {
    const files = {
      'm.c4': model("metadata {\n  k true // bool\n  k 'text' // text\n}"),
      'd.c4': deployment("metadata {\n  k: '' // local only\n}"),
    };
    const { output, sdk, native } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(materialized("  k: true // local only\n  k 'text' // text\n  z 'n'"));
    expect(sdk).toEqual({ k: [true, 'text'], z: 'n' });
    expect(native).toEqual({ k: ['true', 'text'], z: 'n' });
  });

  it('a pair takes the Markdown form of its source, after its own `:`', async () => {
    const files = { 'm.c4': model("metadata {\n  a '''\n    note\n  '''\n}"), 'd.c4': deployment("metadata {\n  a: ''\n}") };
    const { output, sdk, native } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(materialized("  a: '''\n    note\n  '''\n  z 'n'"));
    expect(sdk).toEqual({ a: 'note', z: 'n' });
    expect(native).toEqual({ a: 'note', z: 'n' });
  });

  it('a local array longer than the copy keeps the copied positions and drops the others', async () => {
    const files = { 'm.c4': model("metadata {\n  t ['p']\n}"), 'd.c4': deployment("metadata {\n  t ['', '']\n}") };
    const { output, sdk, native } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(materialized("  t ['p']\n  z 'n'"));
    expect(sdk).toEqual({ t: 'p', z: 'n' });
    expect(native).toEqual({ t: 'p', z: 'n' });
  });

  it('a later block of the instance loses the copied keys, keeps its other keys and stays', async () => {
    const files = { 'm.c4': model("metadata {\n  a 'x'\n}"), 'd.c4': deployment("metadata {\n  a ''\n}\nmetadata {\n  a 'old'\n  b 'keep'\n}") };
    const { output, sdk } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(deployment("metadata {\n  a 'x'\n  z 'n'\n}\nmetadata {\n  b 'keep'\n}"));
    expect(sdk).toEqual({ a: 'x', z: 'n' });
  });

  it('pairs a local array of blank items position by position', async () => {
    const files = {
      'm.c4': model("metadata {\n  t ['p', 'q'] // src\n}"),
      'd.c4': deployment("metadata {\n  t [\n    '', // pos0\n    '' // pos1\n  ] // local\n}"),
    };
    const { output, sdk } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(materialized("  t [\n    'p', // pos0\n    'q' // pos1\n  ] // local\n  z 'n'"));
    expect(occurrences(output['d.c4']!, '// src')).toBe(0);
    expect(sdk).toEqual({ t: ['p', 'q'], z: 'n' });
  });

  it('a patched key replaces the value of its first local attribute in its written form (US-1, review w2 finding 5)', async () => {
    const files = { 'm.c4': model("metadata {\n  a 'x'\n}"), 'd.c4': deployment("metadata {\n  a: '' // local\n}") };
    const { output, sdk, native } = await write(files, { a: 'p' });
    expect(output['d.c4']).toBe(materialized("  a: 'p' // local"));
    expect(sdk).toEqual({ a: 'p' });
    expect(native).toEqual({ a: 'p' });
  });

  it('a patched array keeps the `;` and the comments of its matched local positions (US-1)', async () => {
    const files = { 'm.c4': model("metadata {\n  t ['x', 'y']\n}"), 'd.c4': deployment("metadata {\n  t: ['', /* c0 */ ''];\n}") };
    const { output, sdk, native } = await write(files, { t: ['p', 'q'] });
    expect(output['d.c4']).toBe(materialized("  t: ['p', /* c0 */ 'q'];"));
    expect(sdk).toEqual({ t: ['p', 'q'] });
    expect(native).toEqual({ t: ['p', 'q'] });
  });

  it('the other local attributes of a patched key go and keep their trailing comment (US-2); copies of other keys follow in the inherited order', async () => {
    const files = {
      'm.c4': model("metadata {\n  a 'x'\n  b 'y'\n}"),
      'd.c4': deployment("metadata {\n  a: '' // local\n  a '' /* second */\n}"),
    };
    const { output, sdk } = await write(files, { a: 'p' });
    expect(output['d.c4']).toBe(materialized("  /* second */\n  a: 'p' // local\n  b 'y'"));
    expect(sdk).toEqual({ a: 'p', b: 'y' });
  });

  it('a deleted key removes its local attributes and keeps their trailing comment (US-2)', async () => {
    const files = { 'm.c4': model("metadata {\n  a 'x'\n  b 'y'\n}"), 'd.c4': deployment("metadata {\n  a: '' // local\n}") };
    const { output, sdk } = await write(files, { a: null });
    expect(output['d.c4']).toBe(materialized("  // local\n  b 'y'"));
    expect(sdk).toEqual({ b: 'y' });
  });

  it('a deleted key next to a pair on one line: the line keeps the trailing comment, the pair moves', async () => {
    const files = { 'm.c4': model("metadata {\n  a 'x'\n  b 'y'\n}"), 'd.c4': deployment("metadata {\n  a '' b '' // nb\n}") };
    const { output, sdk } = await write(files, { b: null });
    expect(output['d.c4']).toBe(materialized("  // nb\n  a 'x'"));
    expect(sdk).toEqual({ a: 'x' });
  });
});

describe('a line break follows every kept or copied // comment (US-3, ОСТ-3-5)', () => {
  it('starts the next copy on a new line in a one-line block', async () => {
    const files = {
      'm.c4': model("metadata {\n  a 'x' // src a\n  b 'y' // src b\n}"),
      'd.c4': deployment("metadata { c '' }"),
    };
    const { output, sdk, native } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(deployment("metadata { c '' a 'x' // src a\n  b 'y' // src b\n  z 'n' }"));
    expect(sdk).toEqual({ a: 'x', b: 'y', z: 'n' });
    expect(native).toEqual({ a: 'x', b: 'y', z: 'n' });
  });

  it.each([
    ['a one-line block', "metadata { c '' }", deployment("metadata { c '' a 'p' b 'y' // src b\n}")],
    ['a one-line block with spaces before its brace', "metadata { c ''  }", deployment("metadata { c '' a 'p' b 'y' // src b\n}")],
    // What the block's line holds after its last entry moves with the brace, at the block line's indentation.
    ['a one-line block with a comment before its brace', "metadata { c '' /* note */ }", deployment("metadata { c '' a 'p' b 'y' // src b\n/* note */ }")],
    ['a multi-line block whose brace closes the last entry\'s line', "metadata {\n  c '' }", materialized("  c ''\n  a 'p'\n  b 'y' // src b")],
  ])('moves the closing brace off the line of a last // comment: %s', async (_, block, expected) => {
    const files = {
      'm.c4': model("metadata {\n  a 'x'\n  b 'y' // src b\n}"),
      'd.c4': deployment(block),
    };
    const { output, sdk, native } = await write(files, { a: 'p' });
    expect(output['d.c4']).toBe(expected);
    expect(occurrences(output['d.c4']!, '/* note */')).toBe(occurrences(block, '/* note */'));
    expect(sdk).toEqual({ a: 'p', b: 'y' });
    expect(native).toEqual({ a: 'p', b: 'y' });
  });

  it('an inner // comment of a copy does not end it: the next copy follows on its line', async () => {
    const files = { 'm.c4': model("metadata {\n  a: // why\n    'x'\n  b 'y'\n}"), 'd.c4': deployment("metadata { c '' }") };
    const { output, sdk, native } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(deployment("metadata { c '' a: // why\n    'x' b 'y' z 'n' }"));
    expect(sdk).toEqual({ a: 'x', b: 'y', z: 'n' });
    expect(native).toEqual({ a: 'x', b: 'y', z: 'n' });
  });

  it('keeps a local /* */ comment of a pair in a one-line block', async () => {
    const files = { 'm.c4': model("metadata {\n  a 'x'\n}"), 'd.c4': deployment("metadata { a '' /* local */ }") };
    const { output, sdk } = await write(files, { z: 'n' });
    expect(output['d.c4']).toBe(deployment("metadata { a 'x' /* local */ z 'n' }"));
    expect(sdk).toEqual({ a: 'x', z: 'n' });
  });
});

describe('the copied values and the rollback check stay as in 0.26.0 (ИНВ-4)', () => {
  it('reads the inherited map with the patch applied, in the same order and types', async () => {
    const files = {
      'm.c4': model("metadata {\n  owner: 'team-a'; // team\n  tier 'gold'\n  flag false\n}"),
      'e.c4': extension("metadata {\n  tier 'silver' /* ext */\n  extra ['e1', 'e2']\n}"),
      'd.c4': deployment(),
    };
    const { m, sdk, native } = await write(files, { tier: 'platinum', added: 'n' });
    const expected = { owner: 'team-a', tier: 'platinum', flag: false, extra: ['e1', 'e2'], added: 'n' };
    expect(sdk).toEqual(expected);
    expect(Object.keys(sdk ?? {})).toEqual(['owner', 'tier', 'flag', 'extra', 'added']);
    expect(m.getDeploymentInstance(ID)?.declared.metadata).toEqual(expected);
    expect(native).toEqual({ ...expected, flag: 'false' });
  });

  it.each([
    ['without a block of its own', deployment()],
    ['whose own block holds only the key', deployment("metadata { region '' }")],
  ])('rejects a deletion that would leave no own map, with the field of 0.26.0, and changes no file: an instance %s', (_, instance) => {
    const files = { 'm.c4': model("metadata {\n  region 'eu' // r\n}"), 'd.c4': instance };
    const m = LikeC4Mutator.fromFiles(files);
    let error: unknown;
    try {
      m.updateDeploymentInstance(ID, { metadata: { region: null } });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('metadata.region');
    expect(m.serialize()).toEqual(files);
  });
});
