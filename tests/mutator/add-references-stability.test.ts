/**
 * Additions keep references stable (lc4m-15.30, US-4, INV-3, FR-004):
 * `addElement`, `addView`, `addDeploymentNode` and `addDeploymentInstance`
 * are rejected when they would re-target a reference of any FR-001 kind, or
 * when a construct the library does not resolve names the new name as a
 * bare identifier or the leading segment of a dotted name (new mode, D101,
 * D107); additions that do neither are accepted.  Rows 8 and 10–20.  Since
 * lc4m-15.32.1 (D184, INV-7) a name inside `global { }` is a modelled
 * reference: guarded by the stability check, not by the new mode (row 48).
 *
 * Expected values come from LikeC4: the targets its linker binds
 * (`linkedCatalogueReferences`) before the write and in the text the write
 * would produce, its parse tree for unrecovered tokens, and the
 * accepted-write bundle for acceptances.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { createLanguageServices, NoFileSystem, NoLikeC4ManualLayouts } from '@likec4/language-server/module';
import { CstUtils } from 'langium';
import { describe, expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import {
  expectAcceptedWrite,
  expectValidLikeC4,
  linkedCatalogueReferences,
  validateLikeC4,
  type LinkedCatalogueReference,
} from '../helpers/likec4-model.js';
import { errorMultiset } from '../helpers/view-writes.js';

const SPEC = 'specification {\n  element service\n  deploymentNode vm\n}\n';

/** The files of a fixture, keyed by `/`-separated path. */
function readFixture(name: string): Record<string, string> {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  const paths: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else paths.push(relative(root, path).split(sep).join('/'));
    }
  };
  walk(root);
  expect(paths.length, name).toBeGreaterThan(0);
  return Object.fromEntries(paths.sort().map((path) => [path, readFileSync(join(root, ...path.split('/')), 'utf8')]));
}

/** Run `write` and expect BI: an `InvalidWriteError` on `field`, with the sources and the reads unchanged. */
function expectRejected(m: LikeC4Mutator, field: string, write: (m: LikeC4Mutator) => unknown): void {
  const before = { files: m.serialize(), elements: m.listElements(), views: m.listViews() };
  let error: unknown;
  try {
    write(m);
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(m.serialize()).toEqual(before.files);
  expect(m.listElements()).toEqual(before.elements);
  expect(m.listViews()).toEqual(before.views);
}

/** The one oracle reference of `role` and `text` in `files`. */
async function linked(files: Record<string, string>, role: string, text: string, options: { projects?: readonly string[] } = {}): Promise<LinkedCatalogueReference> {
  const found = (await linkedCatalogueReferences(files, options)).filter((r) => r.role === role && r.text === text);
  expect(found, `${role} ${text}`).toHaveLength(1);
  return found[0]!;
}

/**
 * STAB for an addition (σ is the identity): every reference that resolved
 * before the write is found after it in the same file, with the same role,
 * text and target.
 */
async function expectStable(before: Record<string, string>, after: Record<string, string>): Promise<void> {
  const key = (r: LinkedCatalogueReference): string => JSON.stringify([r.file, r.role, r.text, r.target]);
  const was = (await linkedCatalogueReferences(before)).filter((r) => r.target !== null);
  expect(was.length).toBeGreaterThan(0);
  const pool = new Map<string, number>();
  for (const r of await linkedCatalogueReferences(after)) pool.set(key(r), (pool.get(key(r)) ?? 0) + 1);
  const lost: string[] = [];
  for (const r of was) {
    const left = pool.get(key(r)) ?? 0;
    if (left === 0) lost.push(`${r.file}:${r.line} ${r.role} ${r.text}`);
    else pool.set(key(r), left - 1);
  }
  expect(lost, 'references whose target the addition changed').toEqual([]);
}

/** LikeC4's own view of `source`: its parse errors, and whether a token at `offset` lies in no CST leaf. */
function likec4Parse(source: string): { parserErrors: number; uncovered: (image: string) => boolean; inError: (image: string) => boolean } {
  const services = createLanguageServices({ ...NoFileSystem, ...NoLikeC4ManualLayouts }).likec4;
  const parsed = services.parser.LangiumParser.parse(source);
  const leaves = [...CstUtils.streamCst(parsed.value.$cstNode!)].filter((node) => !('content' in node));
  const tokens = services.parser.Lexer.tokenize(source).tokens;
  const token = (image: string) => {
    const found = tokens.find((t) => t.image === image);
    expect(found, image).toBeDefined();
    return found!;
  };
  return {
    parserErrors: parsed.parserErrors.length,
    uncovered: (image) => !leaves.some((leaf) => leaf.offset <= token(image).startOffset && token(image).startOffset < leaf.end),
    /** Whether the token lies in the range of a token a parser error is reported at. */
    inError: (image) =>
      parsed.parserErrors.some((e) => e.token.startOffset <= token(image).startOffset && token(image).startOffset <= (e.token.endOffset ?? e.token.startOffset)),
  };
}

describe('addElement/addView and deployment-add capture policy', () => {
  const MODEL = `${SPEC}model {
  app = service {
    api = service
  }
  other = service {
  }
}
`;
  const STEPS = {
    'a top-level step': '    api -> other\n',
    'a step in opt': '    opt {\n      api -> other\n    }\n',
    'a step in an alt branch': "    alt {\n      if 'ok' {\n        api -> other\n      }\n    }\n",
    'a step in a finally suppressed by its empty primary': '    other -> app\n    try { } finally { api -> other }\n',
  };
  const cases = Object.entries(STEPS).flatMap(([where, step]) => [
    [`${where}, with include api`, where, `${MODEL}views {\n  view index {\n    include api\n  }\n  dynamic view d {\n${step}  }\n}\n`],
    [`${where}, the step alone`, where, `${MODEL}views {\n  view index {\n    include other\n  }\n  dynamic view d {\n${step}  }\n}\n`],
  ]);

  it.each(cases)('rejects addElement(other, api) with %s', async (_, _where, source) => {
    const files = { 'm.c4': source };
    // P: valid input whose step endpoint `api` LikeC4 links to `app.api`.
    await expectValidLikeC4(files);
    expect((await linkedCatalogueReferences(files)).filter((r) => r.role === 'step-endpoint' && r.text === 'api').map((r) => r.target)).toEqual([
      { model: 'app.api' },
    ]);
    expectRejected(LikeC4Mutator.fromFiles(files), 'name', (m) => m.addElement('other', { name: 'api', kind: 'service' }));
  });
});

describe('newly covered reference kinds (row 10)', () => {
  const MODEL = `${SPEC}model {
  app = service {
    inner = service {
      api = service
    }
  }
  other = service
}
`;
  const ADDED = '    api = service\n';
  const KINDS: Array<[string, string, string]> = [
    ['rule item', 'predicate-item', '  view v {\n    include api\n  }\n'],
    ['step', 'step-endpoint', '  dynamic view d {\n    api -> other\n  }\n'],
    ['dynamic include', 'predicate-item', '  dynamic view d {\n    include api\n  }\n'],
    ['element with navigateTo', 'predicate-item', '  view v {\n    include api with {\n      navigateTo w\n    }\n  }\n  view w {\n    include *\n  }\n'],
    ['of scope of an extends view', 'predicate-item', '  view base of app {\n    include *\n  }\n  view child extends base {\n    include api\n  }\n'],
    ['style target', 'style-target', '  view v {\n    include *\n    style api {\n      color red\n    }\n  }\n'],
    ['rank target', 'rank-target', '  view v {\n    include *\n    rank same {\n      api, other\n    }\n  }\n'],
    ['views-block style', 'style-target', '  style api {\n    color red\n  }\n  view v {\n    include *\n  }\n'],
  ];

  it.each(KINDS)('rejects addElement that re-targets a %s', async (_, role, views) => {
    const files = { 'm.c4': `${MODEL}views {\n${views}}\n` };
    const written = { 'm.c4': files['m.c4'].replace('  app = service {\n', `  app = service {\n${ADDED}`) };
    // P: LikeC4 links the reference to `app.inner.api`, and elsewhere in the text the write would produce.
    await expectValidLikeC4(files);
    expect((await linked(files, role, 'api')).target).toEqual({ model: 'app.inner.api' });
    expect((await linked(written, role, 'api')).target).not.toEqual({ model: 'app.inner.api' });
    expectRejected(LikeC4Mutator.fromFiles(files), 'name', (m) => m.addElement('app', { name: 'api', kind: 'service' }));
  });
});

describe('non-colliding additions on FX (row 11)', () => {
  const ADDITIONS: Array<[string, string, (m: LikeC4Mutator) => unknown]> = [
    ['refs-catalog', 'addElement', (m) => m.addElement('shop', { name: 'cache', kind: 'store' })],
    ['refs-catalog', 'addView', (m) => m.addView({ id: 'extraView', type: 'element' })],
    ['refs-catalog', 'addDeploymentNode', (m) => m.addDeploymentNode('prod', { name: 'tertiary', kind: 'host' })],
    ['refs-catalog', 'addDeploymentInstance', (m) => m.addDeploymentInstance('prod.secondary', { element: 'shop.db', name: 'replica' })],
    ['refs-flows', 'addElement', (m) => m.addElement('platform', { name: 'queue', kind: 'component' })],
    ['refs-flows', 'addView', (m) => m.addView({ id: 'extraView', type: 'element' })],
    ['refs-flows', 'addDeploymentNode', (m) => m.addDeploymentNode('main', { name: 'side', kind: 'pod' })],
    ['refs-flows', 'addDeploymentInstance', (m) => m.addDeploymentInstance('main.front', { element: 'client', name: 'probe' })],
  ];

  it.each(ADDITIONS)('%s: %s passes the accepted-write bundle and keeps every reference', async (fixture, _, write) => {
    const before = readFixture(fixture);
    const m = LikeC4Mutator.fromFiles(before);
    write(m);
    const after = m.serialize();
    expect(after).not.toEqual(before);
    await expectAcceptedWrite(before, after);
    await expectStable(before, after);
  });
});

describe('new mode, element class (row 12)', () => {
  const MODEL = `${SPEC}model {\n  app = service {\n  }\n  other = service\n}\n`;

  it.each(['    ghost -> other', '    opt { ghost -> other }'])('accepts addElement for a previously unresolved endpoint in %s', async (step) => {
    const files = { 'm.c4': `${MODEL}views {\n  dynamic view d {\n    app -> other\n${step}\n  }\n}\n` };
    // P: the reference does not resolve before the write, so no stability check covers it (D93).
    expect((await linked(files, 'step-endpoint', 'ghost')).target).toBeNull();
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.addElement('app', { name: 'ghost', kind: 'service' })).toBe('app.ghost');
    expect((await linked(m.serialize(), 'step-endpoint', 'ghost')).target).toEqual({ model: 'app.ghost' });
  });

  it('accepts addElement named as an unresolved reference in a global predicate, which then links (lc4m-15.32.1 INV-7, D93)', async () => {
    const files = { 'm.c4': `${MODEL}global {\n  predicateGroup g {\n    include ghost\n  }\n}\n` };
    // P: inside `global { }` the reference is modelled, and does not resolve before the write.
    expect((await linked(files, 'predicate-item', 'ghost')).target).toBeNull();
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.addElement('app', { name: 'ghost', kind: 'service' })).toBe('app.ghost');
    const after = m.serialize();
    expect((await linked(after, 'predicate-item', 'ghost')).target).toEqual({ model: 'app.ghost' });
    await expectValidLikeC4(after);
  });
});

describe('new mode, deployment additions (row 13)', () => {
  const FILES = {
    'm.c4': `${SPEC}model {
  app = service {
    ghost = service
  }
  other = service
}
deployment {
  vm n {
  }
}
views {
  dynamic view d {
    other -> app
    opt {
      ghost -> other
    }
  }
}
`,
  };
  const WRITES: Array<[string, (m: LikeC4Mutator) => unknown]> = [
    ['addDeploymentNode', (m) => m.addDeploymentNode(null, { name: 'ghost', kind: 'vm' })],
    ['a named addDeploymentInstance', (m) => m.addDeploymentInstance('n', { element: 'other', name: 'ghost' })],
    ['an addDeploymentInstance whose id is taken from the element', (m) => m.addDeploymentInstance('n', { element: 'app.ghost' })],
  ];

  it.each(WRITES)('accepts %s that shares an element-only name in a step', async (_, write) => {
    const top = { 'm.c4': FILES['m.c4'].replace('    opt {\n      ghost -> other\n    }', '    ghost -> other') };
    for (const files of [top, FILES]) {
      await expectValidLikeC4(files);
      expect((await linked(files, 'step-endpoint', 'ghost')).target).toEqual({ model: 'app.ghost' });
      const m = LikeC4Mutator.fromFiles(files);
      write(m);
      expect(m.serialize()).not.toEqual(files);
      expect((await linked(m.serialize(), 'step-endpoint', 'ghost')).target).toEqual({ model: 'app.ghost' });
    }
  });
});

describe('new mode, view class (row 14)', () => {
  const MODEL = `${SPEC}model {\n  app = service\n  other = service\n}\n`;

  it.each(['    app -> other { navigateTo later }', '    opt { app -> other { navigateTo later } }'])('accepts addView for a previously unresolved target in %s', async (step) => {
    const files = { 'm.c4': `${MODEL}views {\n  dynamic view d {\n    app -> other\n${step}\n  }\n}\n` };
    // P: the view reference does not resolve before the write.
    const references = (await linkedCatalogueReferences(files)).filter((r) => r.text === 'later');
    expect(references.map((r) => [r.unmodelled, r.role, r.target])).toEqual([[false, 'navigate-to', null]]);
    const m = LikeC4Mutator.fromFiles(files);
    m.addView({ id: 'later', type: 'dynamic' });
    expect((await linked(m.serialize(), 'navigate-to', 'later')).target).toEqual({ view: 'later' });
  });

  it("accepts addView with the id of a view reference in a global predicate's with { navigateTo }, which then links (lc4m-15.32.1 INV-7)", async () => {
    const files = { 'm.c4': `${MODEL}global {\n  predicateGroup g {\n    include app with {\n      navigateTo later\n    }\n  }\n}\n` };
    // P: inside `global { }` the view reference is modelled, and does not resolve before the write.
    const references = (await linkedCatalogueReferences(files)).filter((r) => r.text === 'later');
    expect(references.map((r) => [r.unmodelled, r.role, r.target])).toEqual([[false, 'navigate-to', null]]);
    const m = LikeC4Mutator.fromFiles(files);
    m.addView({ id: 'later', type: 'element' });
    const after = m.serialize();
    expect((await linked(after, 'navigate-to', 'later')).target).toEqual({ view: 'later' });
    await expectValidLikeC4(after);
  });
});

describe('new mode, imported names (row 15)', () => {
  it('rejects addElement named as an imported name', async () => {
    const files = readFixture('refs-import');
    // P: LikeC4 links the imported `solo` (projects main and other, D116); the new `shared.solo` changes no reference the library resolves.
    expect((await linked(files, 'global-or-import', 'solo', { projects: ['main', 'other'] })).target).toEqual({ model: 'solo' });
    expectRejected(LikeC4Mutator.fromFiles(files), 'name', (m) => m.addElement('shared', { name: 'solo', kind: 'unit' }));
  });

  // A refused write that selects an unknown view id reads the generated views first, which takes the inventory
  // of unresolved names; the addition that follows reads the same inventory.
  it('rejects it after a refused view write that read the generated views', () => {
    const m = LikeC4Mutator.fromFiles(readFixture('refs-import'));
    expectRejected(m, 'id', (mutator) => mutator.updateView('nope', { title: 'T' }));
    expectRejected(m, 'name', (mutator) => mutator.addElement('shared', { name: 'solo', kind: 'unit' }));
  });

  it('in a bound project, an imported name is linked: addElement with its name is accepted after such a refused write', async () => {
    const files = {
      'p/a.c4': `import { a } from 'q'\n${SPEC}model {\n  sys = service\n}\n`,
      'q/a.c4': `${SPEC}model {\n  a = service\n}\n`,
    };
    const configs = { 'p/likec4.config.json': JSON.stringify({ name: 'p' }), 'q/likec4.config.json': JSON.stringify({ name: 'q' }) };
    const p = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('p');
    expectRejected(p, 'id', (mutator) => mutator.updateView('nope', { title: 'T' }));
    expect(p.addElement('sys', { name: 'a', kind: 'service' })).toBe('sys.a');
    expect(p.serialize()).toEqual({ ...files, 'p/a.c4': files['p/a.c4'].replace('  sys = service\n', '  sys = service {\n    a = service\n  }\n') });
  });
});

describe('new mode, unrecovered text (row 16)', () => {
  const MODEL = `${SPEC}model {\n  app = service {\n  }\n}\n`;
  const BROKEN = "model {\n  a -> -> zork.zap 'quux' // quux\n}\n";

  it('rejects a name among unparsed tokens and accepts one only in a comment or a string there', () => {
    // P: LikeC4 fails on the file; its parse tree covers neither `zork` nor the string, and the comment is no token.
    const parse = likec4Parse(BROKEN);
    expect(parse.parserErrors).toBeGreaterThan(0);
    expect(parse.uncovered('zork')).toBe(true);
    expect(parse.uncovered("'quux'")).toBe(true);

    const files = { 'm.c4': MODEL, 'b.c4': BROKEN };
    expectRejected(LikeC4Mutator.fromFiles(files), 'name', (m) => m.addElement('app', { name: 'zork', kind: 'service' }));
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.addElement('app', { name: 'quux', kind: 'service' })).toBe('app.quux');
    expect(m.getElement('app.quux')).not.toBeNull();
  });

  it('rejects addView with an id among unparsed tokens, on id', () => {
    // P: as above, LikeC4's parse tree does not cover `zork`, a name of unknown class.
    expect(likec4Parse(BROKEN).uncovered('zork')).toBe(true);
    expectRejected(LikeC4Mutator.fromFiles({ 'm.c4': MODEL, 'b.c4': BROKEN }), 'id', (m) => m.addView({ id: 'zork', type: 'element', file: 'm.c4' }));
  });
});

describe('a global style with a library icon (row 17)', () => {
  it('accepts an addition with the accepted-write bundle', async () => {
    const before = readFixture('refs-flows');
    // P: the fixture's global block styles with a library icon.
    expect(before['specification.c4']).toContain('icon tech:go');
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.addElement('platform', { name: 'cache', kind: 'database' })).toBe('platform.cache');
    await expectAcceptedWrite(before, m.serialize());
  });
});

describe('new-mode positions (row 18)', () => {
  const global = (model: string, item: string): Record<string, string> => ({
    'm.c4': `${SPEC}model {\n${model}}\nglobal {\n  predicateGroup g {\n    include ${item}\n  }\n}\n`,
  });

  it('accepts a bare name equal to the new name, which then links (lc4m-15.32.1 INV-7, D93)', async () => {
    const files = global('  app = service\n', 'zz');
    // P: the modelled reference does not resolve before the write (D93).
    expect((await linkedCatalogueReferences(files)).filter((r) => r.role === 'predicate-item').map((r) => r.target)).toEqual([null]);
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.addElement(null, { name: 'zz', kind: 'service' })).toBe('zz');
    expect((await linked(m.serialize(), 'predicate-item', 'zz')).target).toEqual({ model: 'zz' });
    await expectValidLikeC4(m.serialize());
  });

  it('accepts a leading dotted segment equal to the new name, introducing no error (lc4m-15.32.1 INV-7, D93)', async () => {
    const files = global('  app = service\n', 'zz.part');
    expect((await linkedCatalogueReferences(files)).filter((r) => r.role === 'predicate-item').map((r) => r.target)).toEqual([null]);
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.addElement(null, { name: 'zz', kind: 'service' })).toBe('zz');
    // After the write `zz` resolves and `part` below it does not: the error on `zz` goes, the others stay.
    const unresolvedZz = "m.c4: Could not resolve reference to Referenceable named 'zz'.";
    const before = await errorMultiset(files);
    expect(before).toContain(unresolvedZz);
    expect(await errorMultiset(m.serialize())).toEqual(before.filter((error) => error !== unresolvedZz));
  });

  it.each([
    ['a later dotted segment', global('  app = service {\n    zz = service\n  }\n', 'app.zz')],
    ['a longer identifier', global('  zzz = service\n', 'zzz')],
  ])('accepts %s equal to or containing the new name', async (_, before) => {
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.addElement(null, { name: 'zz', kind: 'service' })).toBe('zz');
    await expectAcceptedWrite(before, m.serialize());
  });
});

describe('comments and string values (row 19)', () => {
  const MODEL = `${SPEC}model {\n  app = service\n  other = service\n}\n`;

  it.each([
    ['a comment', `${MODEL}global {\n  predicateGroup g {\n    // zz\n    include app\n  }\n}\n`],
    ['a string value', `${MODEL}views {\n  dynamic view d {\n    app -> other\n    opt 'zz' {\n      app -> other 'zz'\n    }\n  }\n}\n`],
  ])('accepts a name found only in %s', async (_, source) => {
    const before = { 'm.c4': source };
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.addElement(null, { name: 'zz', kind: 'service' })).toBe('zz');
    await expectAcceptedWrite(before, m.serialize());
  });
});

describe('references unresolved before the write (row 20, D93)', () => {
  const FILES = {
    'm.c4': `${SPEC}model {
  a = service {
    x = service
  }
  b = service {
    x = service
  }
}
views {
  view v {
    include x
  }
}
`,
  };

  it('accepts an addition that makes an ambiguous name resolve, without checking or rewriting it', async () => {
    // P: LikeC4 leaves the ambiguous `x` unresolved — so the input is invalid and the full bundle,
    // which requires a valid input, cannot apply; the result is checked with expectValidLikeC4.
    expect((await linked(FILES, 'predicate-item', 'x')).target).toBeNull();
    expect(await validateLikeC4(FILES)).not.toEqual([]);

    const m = LikeC4Mutator.fromFiles(FILES);
    expect(m.addElement(null, { name: 'x', kind: 'service' })).toBe('x');
    const after = m.serialize();
    expect(after['m.c4']).toContain('  view v {\n    include x\n  }\n');
    expect((await linked(after, 'predicate-item', 'x')).target).toEqual({ model: 'x' });
    await expectValidLikeC4(after);
  });
});

describe('views-block and global references, as LikeC4 links them (review fix of row 10)', () => {
  const NESTED = `${SPEC}model {
  app = service {
    api = service {
      leaf = service
    }
  }
}
`;

  it.each(['api. leaf', 'api./* note */leaf'])(
    "rejects a root addElement 'api' that re-targets the views-block style target '%s'",
    async (text) => {
      const files = { 'm.c4': `${NESTED}views {\n  style ${text} {\n    color red\n  }\n  view v {\n    include *\n  }\n}\n` };
      const written = { 'm.c4': files['m.c4'].replace('model {\n', 'model {\n  api = service\n') };
      // P: LikeC4 links the dotted name by its segments to `app.api.leaf`, and elsewhere in the text the write would produce.
      await expectValidLikeC4(files);
      expect((await linked(files, 'style-target', text)).target).toEqual({ model: 'app.api.leaf' });
      expect((await linked(written, 'style-target', text)).target).not.toEqual({ model: 'app.api.leaf' });
      expectRejected(LikeC4Mutator.fromFiles(files), 'name', (m) => m.addElement(null, { name: 'api', kind: 'service' }));
    },
  );

  const DEPLOYED = `${SPEC}model {
  app = service
}
deployment {
  vm prod {
    vm edge
  }
}
`;

  it.each([
    ['a views-block style', 'style-target', 'views {\n  style edge {\n    color red\n  }\n  view v {\n    include *\n  }\n}\n'],
    ['a global predicate', 'predicate-item', 'global {\n  predicateGroup g {\n    include edge\n  }\n}\nviews {\n  view v {\n    include *\n  }\n}\n'],
  ])('rejects removeDeploymentNode of a node that %s outside deployment views names', async (_, role, rest) => {
    const files = { 'm.c4': `${DEPLOYED}${rest}` };
    // P: LikeC4 links the name, which exists only in the deployment model, to the node.
    await expectValidLikeC4(files);
    expect((await linked(files, role, 'edge')).target).toEqual({ deployment: 'prod.edge' });
    expectRejected(LikeC4Mutator.fromFiles(files), 'id', (m) => m.removeDeploymentNode('prod.edge'));
  });
});

describe('additions with a name written inside global { } (lc4m-15.32.1 row 48, INV-7, INV-8)', () => {
  it('accepts an addElement that changes no resolution of a global predicate on the fixture input', async () => {
    const files = readFixture('styles-catalog');
    // P: the global predicate names an element by a short name.
    const before = await linked(files, 'predicate-item', 'api.handler');
    expect(before.target).toEqual({ model: 'app.api.handler' });
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.addElement('app', { name: 'cache', kind: 'store' })).toBe('app.cache');
    const after = m.serialize();
    expect((await linked(after, 'predicate-item', 'api.handler')).target).toEqual(before.target);
    await expectAcceptedWrite(files, after);
  });

  it('rejects an addElement that would capture a resolved global reference', async () => {
    const files = {
      'm.c4': `${SPEC}model {\n  app = service {\n    api = service {\n      leaf = service\n    }\n  }\n}\nglobal {\n  predicateGroup g {\n    include api.leaf\n  }\n}\n`,
    };
    const written = { 'm.c4': files['m.c4'].replace('model {\n', 'model {\n  api = service\n') };
    // P: LikeC4 links `api.leaf` to `app.api.leaf`, and elsewhere in the hand-written text with a root `api`.
    await expectValidLikeC4(files);
    expect((await linked(files, 'predicate-item', 'api.leaf')).target).toEqual({ model: 'app.api.leaf' });
    expect((await linked(written, 'predicate-item', 'api.leaf')).target).not.toEqual({ model: 'app.api.leaf' });
    expectRejected(LikeC4Mutator.fromFiles(files), 'name', (m) => m.addElement(null, { name: 'api', kind: 'service' }));
  });
});

describe('new mode respects the name class (row 14)', () => {
  it('accepts an element named like a view an opaque step navigates to', async () => {
    const before = {
      'm.c4': `${SPEC}model {\n  app = service\n  other = service\n}\nviews {\n  dynamic view d {\n    app -> other\n    opt {\n      app -> other {\n        navigateTo later\n      }\n    }\n  }\n  dynamic view later {\n    app -> other\n  }\n}\n`,
    };
    await expectValidLikeC4(before);
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.addElement(null, { name: 'later', kind: 'service' })).toBe('later');
    await expectAcceptedWrite(before, m.serialize());
  });
});

describe('a custom color in a global style (row 17)', () => {
  it('accepts an addition with the accepted-write bundle', async () => {
    const before = {
      'm.c4': "specification {\n  element service\n  color brand #3366ff\n}\nmodel {\n  app = service\n}\nglobal {\n  style gs * {\n    color brand\n  }\n}\n",
    };
    await expectValidLikeC4(before);
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.addElement('app', { name: 'cache', kind: 'service' })).toBe('app.cache');
    await expectAcceptedWrite(before, m.serialize());
  });
});

describe('unrecovered text, token by token (row 16)', () => {
  const MODEL = `${SPEC}model {\n  app = service {\n  }\n}\n`;

  it('lets a parsed identifier of a broken file through', () => {
    const broken = "model {\n  keep = service\n  a -> -> zork\n}\n";
    // P: the file does not parse, and `keep` is part of its parse tree.
    const parse = likec4Parse(broken);
    expect(parse.parserErrors).toBeGreaterThan(0);
    expect(parse.uncovered('keep')).toBe(false);
    expect(parse.inError('keep')).toBe(false);
    const m = LikeC4Mutator.fromFiles({ 'm.c4': MODEL, 'b.c4': broken });
    expect(m.addElement('app', { name: 'keep', kind: 'service' })).toBe('app.keep');
  });

  it.each([
    ['the first token of a file', 'zork\nmodel {\n}\n', 'zork'],
    ['the last tokens of a file without a closing brace', 'model {\n  a -> -> zork', 'zork'],
    ['an identifier after another, with an arrow between', 'model {\n  a -> -> zork -> zap\n}\n', 'zap'],
    ['an identifier after another, without a dot between', 'model {\n  a -> -> zork zap\n}\n', 'zap'],
    ['a name after a string and a dot', "model {\n  a -> -> 's'.zork\n}\n", 'zork'],
    ['a name after a library icon and a dot', 'model {\n  a -> -> tech:go.zork\n}\n', 'zork'],
  ] as const)('rejects a name that is %s', (_, broken, name) => {
    // P: the name is not part of the parse tree of the broken file.
    const parse = likec4Parse(broken);
    expect(parse.parserErrors).toBeGreaterThan(0);
    expect(parse.uncovered(name)).toBe(true);
    expectRejected(LikeC4Mutator.fromFiles({ 'm.c4': MODEL, 'b.c4': broken }), 'name', (m) => m.addElement('app', { name, kind: 'service' }));
  });

  it('rejects an unparsed name outside every parser error', () => {
    const broken = 'model {\n  a -> -> zork zap\n}\n';
    // P: `zork` is not in the parse tree, and no parser error is reported at it.
    const parse = likec4Parse(broken);
    expect(parse.uncovered('zork')).toBe(true);
    expect(parse.inError('zork')).toBe(false);
    expectRejected(LikeC4Mutator.fromFiles({ 'm.c4': MODEL, 'b.c4': broken }), 'name', (m) => m.addElement('app', { name: 'zork', kind: 'service' }));
  });

  it('rejects a name of the parse tree at which a parser error is reported', () => {
    const broken = 'model {\n  x = service {\n    link zork.zap\n  }\n}\n';
    // P: `zork` is a leaf of the parse tree, and the parser error is reported at it.
    const parse = likec4Parse(broken);
    expect(parse.uncovered('zork')).toBe(false);
    expect(parse.inError('zork')).toBe(true);
    expectRejected(LikeC4Mutator.fromFiles({ 'm.c4': MODEL, 'b.c4': broken }), 'name', (m) => m.addElement('app', { name: 'zork', kind: 'service' }));
  });
});
