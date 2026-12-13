/**
 * Moving a view between files of a workspace under the released write
 * permissions (lc4m-59 US-6, SC-006, INV-4, Binding rule; rows R031 (the
 * read-only destination), R032–R035, R078 and R079 of the lc4m-59 test
 * matrix): a project root's sources are editable only there, and `shared/`
 * — outside every root, reached through `include.paths` — is read-only in
 * every project that reads it.  The source and visibility checks, the id
 * collision, shared references that keep their targets, the unprovable
 * reference, the transfer of coordinates, and references whose binding the
 * move would change through the destination's imports.
 *
 * Expected sides: the fixture's own positions (1-based lines and columns
 * counted from the literal sources), LikeC4 1.60.0's linking
 * (`linkedCatalogueReferences`), the refusal fields the spec names, and the
 * bytes of every file the write must not touch.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import type { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { linkedCatalogueReferences } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const SPEC = 'specification { element system }\n';
const project = (name: string, shared: boolean) => (shared ? { name, include: { paths: ['../shared'] } } : { name });
const configsOf = (projects: Record<string, boolean>): Files =>
  Object.fromEntries(Object.entries(projects).map(([name, shared]) => [`${name}/likec4.config.json`, JSON.stringify(project(name, shared))]));
const BOTH_SHARED = configsOf({ p1: true, p2: true });
/** The native oracle of p1's linking: p1 alone, reading `shared/` through `include.paths`. */
const P1_ORACLE = [{ root: 'p1', config: project('p1', true) }];
const onlyP1 = (files: Files): Files => Object.fromEntries(Object.entries(files).filter(([file]) => !file.startsWith('p2/')));

async function bound(files: Files, configs: Files, name: string): Promise<LikeC4Mutator> {
  return (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind(name);
}

/** `write` throws on `field`; every file of `files` keeps its bytes.  Returns the error. */
function refused(mutator: LikeC4Mutator, files: Files, field: string, write: () => unknown): InvalidWriteError {
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, field).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(mutator.serialize()).toEqual(files);
  return error as InvalidWriteError;
}

/** Every read of `bind(name)` a move could change: the views and the elements. */
async function reads(files: Files, configs: Files, name: string) {
  const mutator = await bound(files, configs, name);
  return { views: mutator.listViews(), elements: mutator.listElements() };
}

describe('a read-only destination (R031)', SLOW, () => {
  it('the shared file p1 reads is refused on file', async () => {
    const files = { 'p1/a.c4': `${SPEC}model { app = system }\nviews {\n  view v {\n    include *\n  }\n}\n`, 'p2/a.c4': SPEC, 'shared/s.c4': 'views {\n}\n' };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    refused(p1, files, 'file', () => p1.moveView('v', { file: 'shared/s.c4' }));
  });
});

describe('visibility under the released write permissions (R032)', SLOW, () => {
  it('(a) a view declared in the read-only shared file is refused on the selector id', async () => {
    const files = {
      'p1/a.c4': `${SPEC}model { app = system }\n`,
      'p1/b.c4': 'views {\n}\n',
      'p2/a.c4': SPEC,
      'shared/s.c4': 'views {\n  view sv {\n    include *\n  }\n}\n',
    };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    refused(p1, files, 'id', () => p1.moveView('sv', { file: 'p1/b.c4' }));
  });

  it("(b) a move between two files of p1 leaves every read of p2 as it was", async () => {
    const files = {
      'p1/a.c4': `${SPEC}model { app = system }\nviews {\n  view v {\n    include *\n  }\n}\n`,
      'p1/b.c4': 'views {\n}\n',
      'p2/a.c4': `${SPEC}model { other = system }\nviews {\n  view w {\n    include *\n  }\n}\n`,
      'shared/s.c4': 'model {\n}\n',
    };
    const p2Before = await reads(files, BOTH_SHARED, 'p2');
    const p1 = await bound(files, BOTH_SHARED, 'p1');

    expect(p1.moveView('v', { file: 'p1/b.c4' })).toEqual({ changedFiles: ['p1/a.c4', 'p1/b.c4'] });
    expect(p1.getView('v')?.file).toBe('p1/b.c4');
    expect(await reads(p1.serialize(), BOTH_SHARED, 'p2')).toEqual(p2Before);
  });
});

describe('an id declared again in the shared file p1 reads (R033)', SLOW, () => {
  it('is a duplicate selection in p1: refused on the selector id, nothing written', async () => {
    const files = {
      'p1/a.c4': `${SPEC}model { app = system }\nviews {\n  view v {\n    include *\n  }\n}\n`,
      'p1/b.c4': 'views {\n}\n',
      'p2/a.c4': SPEC,
      'shared/s.c4': 'views {\n  view v {\n    include *\n  }\n}\n',
    };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    refused(p1, files, 'id', () => p1.moveView('v', { file: 'p1/b.c4' }));
  });
});

describe('read-only shared references across a move (R034)', SLOW, () => {
  it("(a) shared `navigateTo v` keeps linking to the moved v in p1 and to p2's own v; shared/s.c4 is byte-identical", async () => {
    const files = {
      'p1/a.c4': `${SPEC}model { app = system }\nviews {\n  view v {\n    include *\n  }\n}\n`,
      'p1/b.c4': 'views {\n}\n',
      'p1/m.c4': 'model {\n}\n',
      'p2/a.c4': `${SPEC}model { app = system }\nviews {\n  view v {\n    title 'p2 v'\n    include *\n  }\n}\n`,
      'shared/s.c4': 'views {\n  view sv {\n    include app with { navigateTo v }\n  }\n}\n',
    };
    const p2Before = (await bound(files, BOTH_SHARED, 'p2')).getView('v');
    const p1 = await bound(files, BOTH_SHARED, 'p1');

    expect(p1.moveView('v', { file: 'p1/b.c4' })).toEqual({ changedFiles: ['p1/a.c4', 'p1/b.c4'] });
    expect(p1.serialize()['shared/s.c4']).toBe(files['shared/s.c4']);
    expect(p1.getView('sv')?.rules[0]).toMatchObject({ items: [{ with: { navigateTo: { text: 'v', target: 'v' } } }] });
    expect(p1.getView('v')?.file).toBe('p1/b.c4');
    expect((await bound(p1.serialize(), BOTH_SHARED, 'p2')).getView('v')).toEqual(p2Before);
  });

  it('(b) `of app` with app declared in p1/m.c4 and in shared/s.c4 cannot be proved: refused on file', async () => {
    const files = {
      'p1/a.c4': `${SPEC}views {\n  view v of app {\n    include *\n  }\n}\n`,
      'p1/b.c4': 'views {\n}\n',
      'p1/m.c4': 'model {\n  app = system\n}\n',
      'p2/a.c4': SPEC,
      'shared/s.c4': 'model {\n  app = system\n}\n',
    };
    const p1 = await bound(files, BOTH_SHARED, 'p1');
    const error = refused(p1, files, 'file', () => p1.moveView('v', { file: 'p1/b.c4' }));
    // `app` of `view v of app`: line 3, column 13 of p1/a.c4.
    expect(error.related).toMatchObject([{ project: 'p1', file: 'p1/a.c4', line: 3, column: 13 }]);
  });
});

describe('surviving references and imports (R035)', SLOW, () => {
  const configs = configsOf({ p: false, q: false });
  const Q = `${SPEC}model {\n  ghost = system\n}\n`;

  it('a moved reference that needs an import the destination lacks is refused on file', async () => {
    const files = { 'q/q.c4': Q, 'p/a.c4': `import ghost from 'q'\n${SPEC}views {\n  view x {\n    include ghost\n  }\n}\n`, 'p/b.c4': 'views {\n}\n' };
    const p = await bound(files, configs, 'p');
    const error = refused(p, files, 'file', () => p.moveView('x', { file: 'p/b.c4' }));
    // `ghost` of `include ghost`: line 5, column 13 of p/a.c4.
    expect(error.related).toMatchObject([{ project: 'p', file: 'p/a.c4', line: 5, column: 13 }]);
  });

  it('written navigateTo keeps its native target; a shared navigateTo dangling in p2 stays dangling there and is accepted', async () => {
    const files = {
      'p1/a.c4': `${SPEC}model { app = system }\nviews {\n  view v {\n    include *\n  }\n}\n`,
      'p1/b.c4': 'views {\n}\n',
      'p1/c.c4': 'views {\n  view nav {\n    include app with { navigateTo v }\n  }\n}\n',
      'p2/a.c4': `${SPEC}model { app = system }\n`,
      'shared/s.c4': 'views {\n  view sv {\n    include app with { navigateTo v }\n  }\n}\n',
    };
    const navigations = async (sources: Files) =>
      (await linkedCatalogueReferences(onlyP1(sources), { configuredProjects: P1_ORACLE })).filter((ref) => ref.role === 'navigate-to' && ref.file === 'p1/c.c4');
    expect(await navigations(files)).toMatchObject([{ text: 'v', target: { view: 'v' } }]);
    const p2Before = (await bound(files, BOTH_SHARED, 'p2')).getView('sv');
    expect(p2Before?.rules[0]).toMatchObject({ items: [{ with: { navigateTo: { text: 'v', target: null } } }] });
    const p1 = await bound(files, BOTH_SHARED, 'p1');

    expect(p1.moveView('v', { file: 'p1/b.c4' })).toEqual({ changedFiles: ['p1/a.c4', 'p1/b.c4'] });
    expect(await navigations(p1.serialize())).toMatchObject([{ text: 'v', target: { view: 'v' } }]);
    expect(p1.serialize()['p1/c.c4']).toBe(files['p1/c.c4']);
    expect(p1.serialize()['shared/s.c4']).toBe(files['shared/s.c4']);
    expect((await bound(p1.serialize(), BOTH_SHARED, 'p2')).getView('sv')).toEqual(p2Before);
  });
});

describe('an accepted move with shifted coordinates (R078)', SLOW, () => {
  it('`of app` and `include api` move to another file and lines and keep their shared declarations', async () => {
    const shared = 'model {\n  app = system {\n    api = system\n  }\n}\n';
    // `view v of app` on line 12 of p1/a.c4.
    const source = `${SPEC}${'\n'.repeat(9)}views {\n  view v of app {\n    include api\n  }\n}\n`;
    const files = {
      'p1/a.c4': source,
      'p1/b.c4': 'views {\n  view other {\n    include *\n  }\n}\n',
      'p2/a.c4': SPEC,
      'shared/m.c4': shared,
    };
    expect(source.split('\n')[11]).toBe('  view v of app {');
    const declarations = { app: { file: 'shared/m.c4', offset: shared.indexOf('app = system') }, api: { file: 'shared/m.c4', offset: shared.indexOf('api = system') } };
    const linked = async (sources: Files, file: string) =>
      (await linkedCatalogueReferences(onlyP1(sources), { configuredProjects: P1_ORACLE, declarationLocations: true }))
        .filter((ref) => ref.file === file)
        .map(({ text, line, declaration }) => ({ text, line, declaration }));
    expect(await linked(files, 'p1/a.c4')).toEqual([
      { text: 'app', line: 12, declaration: declarations.app },
      { text: 'api', line: 13, declaration: declarations.api },
    ]);
    const p2Before = await reads(files, BOTH_SHARED, 'p2');
    const p1 = await bound(files, BOTH_SHARED, 'p1');

    expect(p1.moveView('v', { file: 'p1/b.c4', folder: 'Moved' })).toEqual({ changedFiles: ['p1/a.c4', 'p1/b.c4'] });
    const after = p1.serialize();
    expect(after['p1/b.c4']).toBe(`${files['p1/b.c4']}\nviews 'Moved' {\n  view v of app {\n    include api\n  }\n}\n`);
    expect(after['shared/m.c4']).toBe(shared);
    expect(await linked(after, 'p1/b.c4')).toEqual([
      { text: 'app', line: 8, declaration: declarations.app },
      { text: 'api', line: 9, declaration: declarations.api },
    ]);
    expect(p1.getView('v')?.of?.target).toBe('app');
    expect(await reads(after, BOTH_SHARED, 'p2')).toEqual(p2Before);
  });
});

describe('references whose binding the move would change through imports (R079)', SLOW, () => {
  const configs = configsOf({ p: false, q: false, r: false });
  const GHOST = `${SPEC}model {\n  ghost = system\n}\n`;
  const VIEW = 'views {\n  view x {\n    include ghost\n  }\n}\n';

  it.each([
    {
      name: '(a) dangling → another declaration: B imports ghost from q',
      a: `${SPEC}${VIEW}`, b: "import ghost from 'q'\nviews {\n}\n",
      // `ghost` of `include ghost`: line 4, column 13 of p/a.c4.
      at: { line: 4, column: 13 },
    },
    {
      name: '(b) one target → another: A imports ghost from q, B from r',
      a: `import ghost from 'q'\n${SPEC}${VIEW}`, b: "import ghost from 'r'\nviews {\n}\n",
      at: { line: 5, column: 13 },
    },
    {
      name: '(c) one target → unresolved: B imports ghost from both q and r',
      a: `import ghost from 'q'\n${SPEC}${VIEW}`, b: "import ghost from 'q'\nimport ghost from 'r'\nviews {\n}\n",
      at: { line: 5, column: 13 },
    },
  ])('$name: refused on file at the reference, nothing written', async ({ a, b, at }) => {
    const files = { 'q/q.c4': GHOST, 'r/r.c4': GHOST, 'p/a.c4': a, 'p/b.c4': b };
    const p = await bound(files, configs, 'p');
    expect(refused(p, files, 'file', () => p.moveView('x', { file: 'p/b.c4' })).related)
      .toMatchObject([{ project: 'p', file: 'p/a.c4', ...at }]);
  });
});

describe('ambiguous names come from the imported projects only (review G4)', SLOW, () => {
  /** p2 declares `widget` twice; p1's `include widget` links to nothing. */
  const configs = configsOf({ p1: false, p2: false });
  const files = (imports: string): Files => ({
    'p1/a.c4': `${imports}${SPEC}model { app = system }\nviews {\n  view v {\n    include widget\n  }\n}\n`,
    'p1/b.c4': 'views {\n}\n',
    'p2/m.c4': `${SPEC}model {\n  a = system {\n    widget = system\n  }\n  b = system {\n    widget = system\n  }\n}\n`,
  });

  it('p1 imports nothing from p2: the dangling widget is proven to link to nothing, and the move is written', async () => {
    const source = files('');
    const p1 = await bound(source, configs, 'p1');
    expect(p1.moveView('v', { file: 'p1/b.c4' })).toEqual({ changedFiles: ['p1/a.c4', 'p1/b.c4'] });
    expect(p1.serialize()['p1/b.c4']).toBe('views {\n  view v {\n    include widget\n  }\n}\n');
  });

  it("p1 imports from p2: widget may be p2's ambiguous name, cannot be proved, and the move is refused on file", async () => {
    const source = files("import { a } from 'p2'\n");
    const p1 = await bound(source, configs, 'p1');
    refused(p1, source, 'file', () => p1.moveView('v', { file: 'p1/b.c4' }));
  });

  it("only the destination imports from p2: widget, proven to link to nothing where it is, would become unprovable, and the move is refused on file", async () => {
    const source = files('');
    source['p1/b.c4'] = "import { a } from 'p2'\nviews {\n}\n";
    const p1 = await bound(source, configs, 'p1');
    // `    include widget` is line 5 of p1/a.c4; `widget` is its 13th character.
    expect(refused(p1, source, 'file', () => p1.moveView('v', { file: 'p1/b.c4' })).related)
      .toMatchObject([{ project: 'p1', file: 'p1/a.c4', line: 5, column: 13 }]);
  });

  it('p1 imports from a project that is not loaded: it contributes no names, and the move is written', async () => {
    const source = files("import { a } from 'ghost'\n");
    const p1 = await bound(source, configs, 'p1');
    expect(p1.moveView('v', { file: 'p1/b.c4' })).toEqual({ changedFiles: ['p1/a.c4', 'p1/b.c4'] });
    expect(p1.serialize()['p1/b.c4']).toBe('views {\n  view v {\n    include widget\n  }\n}\n');
  });

  it('a dangling app.ghost whose segments are each declared at most once is proven to link to nothing, and the move is written', async () => {
    const source = files('');
    source['p1/a.c4'] = source['p1/a.c4']!.replace('include widget', 'include app.ghost');
    const p1 = await bound(source, configs, 'p1');
    expect(p1.moveView('v', { file: 'p1/b.c4' })).toEqual({ changedFiles: ['p1/a.c4', 'p1/b.c4'] });
    expect(p1.serialize()['p1/b.c4']).toBe('views {\n  view v {\n    include app.ghost\n  }\n}\n');
  });
});
