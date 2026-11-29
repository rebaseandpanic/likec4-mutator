/**
 * Adding global definitions (lc4m-15.32.1 US-9, D182, P10, NE, INV-10;
 * rows 37, 38 and 69): a predicate group, a dynamic predicate group, a
 * global style and a style group written into the `global` block of the
 * chosen file; the rejections, each beside an accepted control.
 *
 * Expected values come from the spec and LikeC4 1.60.0: literal output
 * texts written by hand from the inputs, LikeC4's parsed globals
 * (`expectGlobalsAgreeWithLikeC4`), the computed views of a view
 * referencing the new definition compared with the same view with the
 * definition written inline (CMP+), and `validateLikeC4`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { C4Parser } from '../../src/parser/parser.js';
import { AstUtils } from 'langium';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { computedViews, expectGlobalsAgreeWithLikeC4, expectValidLikeC4, validateLikeC4 } from '../helpers/likec4-model.js';
import { expectSameComputedView, expectValidViewWrite, expectViewWriteOnInvalidInput } from '../helpers/view-writes.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

function readWorkspace(name: string): Files {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  return Object.fromEntries(readdirSync(root).sort().map((file) => [file, readFileSync(join(root, file), 'utf8')]));
}

/** `files` with `from` replaced by `to` in `file`; `from` must occur there exactly once. */
function edited(files: Files, file: string, from: string, to: string): Files {
  const source = files[file]!;
  expect(source.split(from).length, `'${from}' once in ${file}`).toBe(2);
  return { ...files, [file]: source.replace(from, to) };
}

/** Every read the writes are checked against (BI). */
function reads(mutator: LikeC4Mutator): string {
  return JSON.stringify([mutator.listViews(), mutator.listViewsBlocks(), mutator.getGlobals()]);
}

/** BI: `write` throws an `InvalidWriteError` on `field`; the sources and the reads are unchanged. */
function expectRejected(mutator: LikeC4Mutator, field: string, write: () => unknown): void {
  const sources = mutator.serialize();
  const before = reads(mutator);
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, field).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(mutator.serialize()).toEqual(sources);
  expect(reads(mutator)).toBe(before);
}

/** `files` with one more file holding `views { … }` as given. */
const withProbe = (files: Files, views: string): Files => ({ ...files, 'probe.c4': `views {\n${views}}\n` });

const CATALOG = readWorkspace('styles-catalog');
const FLOWS = readWorkspace('styles-flows');

/** The end of the first `global` block of globals.c4 (the file has two). */
const FIRST_BLOCK_END = "      notation 'Core'\n    }\n  }\n}\n\nglobal {\n";
const atFirstBlockEnd = (lines: string): string => `      notation 'Core'\n    }\n  }\n${lines}}\n\nglobal {\n`;

describe('adding global definitions (row 37)', SLOW, () => {
  it('fixture preconditions (FX-P)', async () => {
    await expectValidLikeC4(CATALOG);
    await expectValidLikeC4(FLOWS);
    const views = await computedViews(CATALOG);
    for (const id of ['prodDeploy', 'stageDeploy']) expect(views[id]!.nodes.length).toBeGreaterThan(0);
    // globals.c4 holds two global blocks; spec.c4 and model.c4 hold one each.
    expect(CATALOG['globals.c4']!.split('global {').length).toBe(3);
  });

  it('adds a predicate group: it reads back, and a view referencing it computes as with its predicates inline', async () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    expect(
      mutator.addGlobalPredicateGroup('services', [{ kind: 'include', expression: 'app.*' }, { kind: 'exclude', expression: 'app.db' }], { file: 'globals.c4' }),
    ).toEqual({ changedFiles: ['globals.c4'] });
    const after = mutator.serialize();
    expect(after).toEqual(edited(CATALOG, 'globals.c4', FIRST_BLOCK_END, atFirstBlockEnd('  predicateGroup services {\n    include app.*\n    exclude app.db\n  }\n')));
    expect(mutator.getGlobals().predicateGroups.map((g) => g.name)).toContain('services');
    await expectGlobalsAgreeWithLikeC4(mutator.getGlobals(), after);
    await expectSameComputedView(
      withProbe(after, '  view probe {\n    global predicate services\n  }\n'),
      withProbe(after, '  view probe {\n    include app.*\n    exclude app.db\n  }\n'),
      'probe',
    );
    await expectValidViewWrite(mutator, CATALOG);
  });

  it('adds a dynamic predicate group: a dynamic view referencing it computes as with its predicate inline', async () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    mutator.addGlobalDynamicPredicateGroup('front', [{ kind: 'include', expression: 'app.web' }], { file: 'globals.c4' });
    const after = mutator.serialize();
    expect(after).toEqual(edited(CATALOG, 'globals.c4', FIRST_BLOCK_END, atFirstBlockEnd('  dynamicPredicateGroup front {\n    include app.web\n  }\n')));
    await expectGlobalsAgreeWithLikeC4(mutator.getGlobals(), after);
    await expectSameComputedView(
      withProbe(after, '  dynamic view probe {\n    customer -> app.web\n    global predicate front\n  }\n'),
      withProbe(after, '  dynamic view probe {\n    customer -> app.web\n    include app.web\n  }\n'),
      'probe',
    );
    await expectValidViewWrite(mutator, CATALOG);
  });

  it('adds a global style: a view referencing it computes the style as written inline', async () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    mutator.addGlobalStyle('accent', { targets: 'app.api', style: { color: 'amber', shape: 'cylinder' }, notation: 'Accent' }, { file: 'globals.c4' });
    const after = mutator.serialize();
    expect(after).toEqual(
      edited(CATALOG, 'globals.c4', FIRST_BLOCK_END, atFirstBlockEnd("  style accent app.api {\n    shape cylinder\n    color amber\n    notation 'Accent'\n  }\n")),
    );
    await expectGlobalsAgreeWithLikeC4(mutator.getGlobals(), after);
    const [referenced, inline] = await Promise.all([
      computedViews(withProbe(after, '  view probe {\n    include app.api\n    global style accent\n  }\n')),
      computedViews(withProbe(after, "  view probe {\n    include app.api\n    style app.api {\n      shape cylinder\n      color amber\n      notation 'Accent'\n    }\n  }\n")),
    ]);
    const api = referenced.probe!.nodeDetails['app.api']!;
    expect([api.color, api.shape, api.notation]).toEqual(['amber', 'cylinder', 'Accent']);
    expect(referenced.probe!.nodeDetails).toEqual(inline.probe!.nodeDetails);
    await expectValidViewWrite(mutator, CATALOG);
  });

  it('adds a style group: a view referencing it computes its styles as written inline', async () => {
    const mutator = LikeC4Mutator.fromFiles(CATALOG);
    mutator.addGlobalStyleGroup('quiet', [{ kind: 'style', targets: 'app.*', style: { opacity: '30%' } }, { kind: 'style', targets: 'app.db', style: { color: 'green' } }], {
      file: 'globals.c4',
    });
    const after = mutator.serialize();
    expect(after).toEqual(
      edited(
        CATALOG,
        'globals.c4',
        FIRST_BLOCK_END,
        atFirstBlockEnd('  styleGroup quiet {\n    style app.* {\n      opacity 30%\n    }\n    style app.db {\n      color green\n    }\n  }\n'),
      ),
    );
    await expectGlobalsAgreeWithLikeC4(mutator.getGlobals(), after);
    const [referenced, inline] = await Promise.all([
      computedViews(withProbe(after, '  view probe {\n    include app.*\n    global style quiet\n  }\n')),
      computedViews(withProbe(after, '  view probe {\n    include app.*\n    style app.* {\n      opacity 30%\n    }\n    style app.db {\n      color green\n    }\n  }\n')),
    ]);
    expect(referenced.probe!.nodeDetails['app.db']!.color).toBe('green');
    expect(referenced.probe!.nodeDetails).toEqual(inline.probe!.nodeDetails);
    await expectValidViewWrite(mutator, CATALOG);
  });

  describe('file choice', () => {
    const SPEC = 'specification {\n  element e\n}\n';
    const MODEL = 'model {\n  app = e\n}\n';
    const GLOBAL = 'global {\n  style s app {\n    color red\n  }\n}\n';

    it('without file: the first file in LikeC4 document order that has a global block, not the first loaded', async () => {
      // Loaded z.c4 first; by path, b.c4 comes before z.c4.
      const files = { 'z.c4': `${SPEC}${GLOBAL}`, 'a.c4': MODEL, 'b.c4': GLOBAL.replace('style s', 'style t') };
      await expectValidLikeC4(files);
      const mutator = LikeC4Mutator.fromFiles(files);
      expect(mutator.addGlobalPredicateGroup('g', [{ kind: 'include', expression: 'app' }])).toEqual({ changedFiles: ['b.c4'] });
      expect(mutator.serialize()['b.c4']).toBe('global {\n  style t app {\n    color red\n  }\n  predicateGroup g {\n    include app\n  }\n}\n');
      expect(mutator.serialize()['z.c4']).toBe(files['z.c4']);
      await expectValidLikeC4(mutator.serialize());
    });

    it('with no global block anywhere: a new block at the end of the first file with a model block', async () => {
      const files = { 'b.c4': MODEL, 'a.c4': SPEC };
      const mutator = LikeC4Mutator.fromFiles(files);
      expect(mutator.addGlobalStyle('s', { targets: 'app', style: { color: 'red' } })).toEqual({ changedFiles: ['b.c4'] });
      expect(mutator.serialize()['b.c4']).toBe(`${MODEL}\nglobal {\n  style s app {\n    color red\n  }\n}\n`);
      await expectValidLikeC4(mutator.serialize());
      await expectGlobalsAgreeWithLikeC4(mutator.getGlobals(), mutator.serialize());
    });

    it('with an explicit file without a global block: a new block at its end', () => {
      const files = { 'a.c4': `${SPEC}${MODEL}`, 'b.c4': GLOBAL };
      const mutator = LikeC4Mutator.fromFiles(files);
      mutator.addGlobalStyleGroup('sg', [{ kind: 'style', targets: '*', style: { opacity: '50%' } }], { file: 'a.c4' });
      expect(mutator.serialize()).toEqual({ ...files, 'a.c4': `${SPEC}${MODEL}\nglobal {\n  styleGroup sg {\n    style * {\n      opacity 50%\n    }\n  }\n}\n` });
    });

    it('a file with two global blocks gets the definition in its first one, and no new block', () => {
      const mutator = LikeC4Mutator.fromFiles(CATALOG);
      mutator.addGlobalStyle('accent', { targets: 'app.api', style: { color: 'amber' } }, { file: 'globals.c4' });
      expect(mutator.serialize()['globals.c4']!.split('global {').length).toBe(3);
      expect(mutator.getGlobals().styles.find((s) => s.name === 'accent')!.file).toBe('globals.c4');
    });

    it.each([
      ['a global style', (m: LikeC4Mutator) => m.addGlobalStyle('n', { targets: 'a', style: { color: 'green' } }, { file: 'g.c4' }), 'n', 'styles'],
      ['a style group', (m: LikeC4Mutator) => m.addGlobalStyleGroup('ng', [{ kind: 'style', targets: 'a', style: { color: 'green' } }], { file: 'g.c4' }), 'ng', 'styleGroups'],
    ] as const)('%s added to the first global block keeps the references inside a later block of the file', async (_, write, name, list) => {
      const files = {
        'm.c4': 'specification {\n  element e\n}\nmodel {\n  a = e\n  b = e\n}\nviews {\n  view v {\n    include *\n    global style s2\n    global style g2\n  }\n}\n',
        'g.c4': 'global {\n  style s1 a {\n    color red\n  }\n}\nglobal {\n  style s2 b {\n    color red\n  }\n  styleGroup g2 {\n    style b {\n      color blue\n    }\n  }\n}\n',
      };
      await expectValidLikeC4(files);
      const mutator = LikeC4Mutator.fromFiles(files);
      expect(write(mutator)).toEqual({ changedFiles: ['g.c4'] });
      const after = mutator.serialize();
      // In the first block: before the second block opens.
      const at = after['g.c4']!.indexOf(`${list === 'styles' ? 'style' : 'styleGroup'} ${name} `);
      expect(at).toBeGreaterThan(0);
      expect(at).toBeLessThan(after['g.c4']!.indexOf('}\nglobal {'));
      expect(mutator.getGlobals()[list].find((d) => d.name === name)!.file).toBe('g.c4');
      await expectValidLikeC4(after);
    });
  });
});

describe('global add rejections, each with an accepted control (row 38)', () => {
  const FILES: Files = {
    'm.c4':
      'specification {\n  element e\n}\nmodel {\n  app = e {\n    api = e\n  }\n}\n' +
      'global {\n  predicateGroup g {\n    include app\n  }\n  predicateGroup g {\n    include app.api\n  }\n}\n',
  };

  it('an empty definition of each type is rejected; one with an element is accepted (NE)', () => {
    const rejected = LikeC4Mutator.fromFiles(FILES);
    expectRejected(rejected, 'predicates', () => rejected.addGlobalPredicateGroup('p1', []));
    expectRejected(rejected, 'predicates', () => rejected.addGlobalDynamicPredicateGroup('d1', []));
    expectRejected(rejected, 'styles', () => rejected.addGlobalStyleGroup('sg1', []));
    expectRejected(rejected, 'targets', () => rejected.addGlobalStyle('s1', { targets: '' }));
    expectRejected(rejected, 'targets', () => rejected.addGlobalStyle('s1', null as never));
    const accepted = LikeC4Mutator.fromFiles(FILES);
    accepted.addGlobalPredicateGroup('p1', [{ kind: 'include', expression: 'app' }]);
    accepted.addGlobalDynamicPredicateGroup('d1', [{ kind: 'include', expression: 'app' }]);
    accepted.addGlobalStyleGroup('sg1', [{ kind: 'style', targets: 'app', style: { color: 'red' } }]);
    accepted.addGlobalStyle('s1', { targets: 'app' });
    const globals = accepted.getGlobals();
    expect([globals.predicateGroups, globals.dynamicPredicateGroups, globals.styleGroups, globals.styles].map((list) => list.map((d) => d.name))).toEqual([
      ['g', 'g', 'p1'],
      ['d1'],
      ['sg1'],
      ['s1'],
    ]);
  });

  it.each(['a.b', 'x y', 'x // c', '', 'include', 'pad '])('rejects the name %j, not one identifier', (name) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, 'name', () => mutator.addGlobalStyle(name, { targets: 'app' }));
  });

  it('accepts the name ok_1 (control)', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expect(mutator.addGlobalStyle('ok_1', { targets: 'app' })).toEqual({ changedFiles: ['m.c4'] });
  });

  it('rejects a name used in its namespace; the other namespace accepts it', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, 'name', () => mutator.addGlobalDynamicPredicateGroup('g', [{ kind: 'include', expression: 'app' }]));
    // A third g beside the duplicated one.
    expectRejected(mutator, 'name', () => mutator.addGlobalPredicateGroup('g', [{ kind: 'include', expression: 'app' }]));
    expect(mutator.addGlobalStyle('g', { targets: 'app' })).toEqual({ changedFiles: ['m.c4'] });
    expectRejected(mutator, 'name', () => mutator.addGlobalStyleGroup('g', [{ kind: 'style', targets: 'app' }]));
  });

  it('rejects exclude in a dynamic predicate group; include is accepted', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, 'predicates[0].kind', () =>
      mutator.addGlobalDynamicPredicateGroup('d', [{ kind: 'exclude', expression: 'app' }]),
    );
    expectRejected(mutator, 'styles[0].kind', () => mutator.addGlobalStyleGroup('sg', [{ kind: 'include', expression: 'app' } as never]));
    expect(mutator.addGlobalDynamicPredicateGroup('d', [{ kind: 'include', expression: 'app' }]).changedFiles).toEqual(['m.c4']);
  });

  it('rejects rule checks in the global scope on their path', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, 'predicates[1].expression', () =>
      mutator.addGlobalPredicateGroup('p', [{ kind: 'include', expression: 'app' }, { kind: 'include', expression: 'nope' }]),
    );
    expectRejected(mutator, 'styles[0].style.color', () => mutator.addGlobalStyleGroup('sg', [{ kind: 'style', targets: 'app', style: { color: 'nocolor' } }]));
    expectRejected(mutator, 'targets', () => mutator.addGlobalStyle('s', { targets: 'nope' }));
    expectRejected(mutator, 'style.color', () => mutator.addGlobalStyle('s', { targets: 'app', style: { color: 'nocolor' } }));
    expectRejected(mutator, 'notation', () => mutator.addGlobalStyle('s', { targets: 'app', notation: { txt: 'a\nb' } }));
    expectRejected(mutator, 'file', () => mutator.addGlobalStyle('s', { targets: 'app' }, { file: 'nope.c4' }));
  });
});

it('Global style accepts multiline notation', SLOW, async () => {
  const m = LikeC4Mutator.fromFiles(CATALOG);
  m.addGlobalStyle('richLegend', { targets: 'app.api', notation: 'First\nSecond', style: { color: 'amber' } }, { file: 'globals.c4' });
  const files = m.serialize();
  const parsed = new C4Parser().parse(files['globals.c4']!);
  expect(parsed.errors).toEqual([]);
  const node = AstUtils.streamAst(parsed.ast).find((n) => n.$type === 'GlobalStyle' && (n as { id?: { name?: string } }).id?.name === 'richLegend') as
    { props?: Array<{ $type: string; value?: unknown }> } | undefined;
  expect(node?.props?.find((prop) => prop.$type === 'NotationProperty')?.value).toMatchObject({ markdown: expect.stringContaining('Second') });
  expect(m.getGlobals().styles.find((style) => style.name === 'richLegend')).toMatchObject({ notation: 'First\nSecond', style: { color: 'amber' } });
  const consuming = withProbe(files, '  view probe {\n    include app.api\n    global style richLegend\n  }\n');
  const computed = (await computedViews(consuming)).probe!;
  expect(computed.nodeDetails['app.api']).toMatchObject({ notation: 'First\nSecond', color: 'amber' });
  await expectValidLikeC4(consuming);
});

describe('a global add on an input with an unrelated LikeC4 error (row 69)', SLOW, () => {
  const INVALID = { ...readWorkspace('views-catalog'), 'broken.c4': 'model {\n  x -> ghost\n}\n' };

  it('adds a global style into the default file, introducing no error', async () => {
    // P: the input has a LikeC4 error and parses.
    expect((await validateLikeC4(INVALID)).some((m) => m.startsWith('broken.c4'))).toBe(true);
    const mutator = LikeC4Mutator.fromFiles(INVALID);
    expect(mutator.addGlobalStyle('accent', { targets: 'shop', style: { color: 'red' } })).toEqual({ changedFiles: ['spec.c4'] });
    expect(mutator.serialize()).toEqual(edited(INVALID, 'spec.c4', '  style faded * {\n    opacity 40%\n  }\n}\n', '  style faded * {\n    opacity 40%\n  }\n  style accent shop {\n    color red\n  }\n}\n'));
    expect(mutator.getGlobals().styles.map((s) => s.name)).toEqual(['faded', 'accent']);
    await expectViewWriteOnInvalidInput(mutator, INVALID);
  });
});
