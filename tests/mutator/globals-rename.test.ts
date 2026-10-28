/**
 * Renaming global definitions (lc4m-15.32.1 US-9, D183, P15, INV-8,
 * FR-003; rows 41, 42 and 70): the definition and every `global predicate`
 * / `global style` reference resolving to it rewritten in one write, in
 * both namespaces; the rejections and the atomicity of a multi-file write.
 *
 * Expected values come from the spec and LikeC4 1.60.0: literal output
 * texts written by hand from the inputs, LikeC4's linker
 * (`linkedCatalogueReferences` with global references: CAT-LINK under the
 * stated translation), the computed views and `validateLikeC4`.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import type { GlobalType } from '../../src/query/types.js';
import { computedViews, expectValidLikeC4, linkedCatalogueReferences, validateLikeC4, type LinkedCatalogueReference } from '../helpers/likec4-model.js';
import { expectValidViewWrite, expectViewWriteOnInvalidInput } from '../helpers/view-writes.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

function readWorkspace(name: string): Files {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  return Object.fromEntries(readdirSync(root).sort().map((file) => [file, readFileSync(join(root, file), 'utf8')]));
}

/** `text` with every `[from, to]` replaced; each `from` must occur `count` times. */
function replaced(text: string, replacements: ReadonlyArray<readonly [from: string, to: string, count: number]>): string {
  return replacements.reduce((current, [from, to, count]) => {
    expect(current.split(from).length - 1, `'${from}'`).toBe(count);
    return current.split(from).join(to);
  }, text);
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

/**
 * CAT-LINK under the rename's translation: every reference LikeC4's linker
 * sees in `before`, keyed by file, role, text and ordinal — a global
 * reference to the renamed definition with the new text — is there in
 * `after` with the same target, the renamed definition's under its new
 * name; and no other reference is there.
 */
async function expectLinksTranslated(before: Files, after: Files, namespace: 'predicate' | 'style', name: string, newName: string): Promise<void> {
  const renamed = (r: LinkedCatalogueReference): boolean =>
    r.role === 'global-reference' && r.target !== null && 'global' in r.target && r.target.global.namespace === namespace && r.target.global.name === name;
  const keyed = (references: LinkedCatalogueReference[], translate: boolean): Record<string, unknown> => {
    const counts = new Map<string, number>();
    const result: Record<string, unknown> = {};
    for (const r of references) {
      const moved = translate && renamed(r);
      const prefix = JSON.stringify([r.file, r.role, moved ? newName : r.text]);
      const ordinal = counts.get(prefix) ?? 0;
      counts.set(prefix, ordinal + 1);
      result[`${prefix}#${ordinal}`] = moved ? { global: { namespace, name: newName } } : r.target;
    }
    return result;
  };
  const was = await linkedCatalogueReferences(before, { globalReferences: true });
  expect(was.filter(renamed).length, `references to ${name} before the write`).toBeGreaterThan(0);
  expect(keyed(await linkedCatalogueReferences(after, { globalReferences: true }), false)).toEqual(keyed(was, true));
}

const A = `specification {
  element e
  deploymentNode node
}
model {
  app = e {
    api = e
    db = e
  }
  web = e
  web -> app.api
}
deployment {
  prod = node {
    vm = node {
      apiI = instanceOf app.api
    }
  }
}
global {
  predicateGroup core {
    include app.api, prod.vm, prod.vm.apiI
    include web with {
      navigateTo overview
    }
  }
  dynamicPredicateGroup flow {
    include app.api, prod.vm, prod.vm.apiI
    include web with {
      navigateTo overview
    }
  }
  style core web {
    color red
  }
  style hot app.api, prod.vm, prod.vm.apiI {
    color amber
  }
  styleGroup calm {
    style app.db, prod.vm, prod.vm.apiI {
      opacity 50%
    }
  }
}
views {
  global style hot
  view overview {
    include app.db
    global predicate core
    global style core
    global style hot
    group {
      group {
        global predicate core
      }
    }
  }
  dynamic view steps {
    web -> app.api
    global style calm
    global style hot
  }
  dynamic view flows {
    global predicate flow
  }
}
views 'Empty' {
  global style calm
}
views 'Deploy' {
  global style hot
  deployment view d {
    include prod.vm
  }
}
`;
const B = `views {
  view second {
    include *
    global predicate core
    global style hot
    global style calm
  }
}
`;
const FILES: Files = { 'a.c4': A, 'b.c4': B };

/** Four renames, one per type, with the literal edits of each file. */
const RENAMES: Array<{ type: GlobalType; namespace: 'predicate' | 'style'; name: string; newName: string; a: Array<[string, string, number]>; b: Array<[string, string, number]> }> = [
  {
    type: 'predicateGroup',
    namespace: 'predicate',
    name: 'core',
    newName: 'main',
    a: [['predicateGroup core {', 'predicateGroup main {', 1], ['global predicate core', 'global predicate main', 2]],
    b: [['global predicate core', 'global predicate main', 1]],
  },
  {
    type: 'dynamicPredicateGroup',
    namespace: 'predicate',
    name: 'flow',
    newName: 'stream',
    a: [['dynamicPredicateGroup flow {', 'dynamicPredicateGroup stream {', 1], ['global predicate flow', 'global predicate stream', 1]],
    b: [],
  },
  {
    type: 'style',
    namespace: 'style',
    name: 'hot',
    newName: 'warm',
    a: [['style hot app.api', 'style warm app.api', 1], ['global style hot', 'global style warm', 4]],
    b: [['global style hot', 'global style warm', 1]],
  },
  {
    type: 'styleGroup',
    namespace: 'style',
    name: 'calm',
    newName: 'quiet',
    a: [['styleGroup calm {', 'styleGroup quiet {', 1], ['global style calm', 'global style quiet', 2]],
    b: [['global style calm', 'global style quiet', 1]],
  },
];

describe('renameGlobal in both namespaces (row 41)', SLOW, () => {
  it('the input is valid; every incoming and carried reference resolves', async () => {
    await expectValidLikeC4(FILES);
    const unresolved = (await linkedCatalogueReferences(FILES, { globalReferences: true })).filter((r) => r.target === null);
    expect(unresolved).toEqual([]);
    // LikeC4 1.60.0 computes no view whose global predicate group includes a
    // deployment node or instance (no error): overview, second and flows are
    // read, not computed — before and after every rename.
    expect(Object.keys(await computedViews(FILES)).sort()).toEqual(['d', 'index', 'steps']);
  });

  it.each(RENAMES.map((r) => [`${r.type} ${r.name} → ${r.newName}`, r] as const))('%s', async (_, r) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expect(mutator.renameGlobal(r.type, r.name, r.newName)).toEqual({ changedFiles: r.b.length > 0 ? ['a.c4', 'b.c4'] : ['a.c4'] });
    const after = mutator.serialize();
    expect(after).toEqual({ 'a.c4': replaced(A, r.a), 'b.c4': replaced(B, r.b) });
    const definition = Object.values(mutator.getGlobals()).flat().find((d) => d.name === r.newName);
    expect(definition, `${r.newName} reads back`).toBeDefined();
    // Computed views are unchanged.
    expect(await computedViews(after)).toEqual(await computedViews(FILES));
    await expectLinksTranslated(FILES, after, r.namespace, r.name, r.newName);
    await expectValidViewWrite(mutator, FILES);
  });

  it('leaves a same-named definition of the other namespace and its references as they are', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    mutator.renameGlobal('predicateGroup', 'core', 'main');
    const after = mutator.serialize()['a.c4']!;
    expect(after).toContain('  style core web {\n');
    expect(after).toContain('    global style core\n');
    expect(mutator.getGlobals().styles.map((s) => s.name)).toEqual(['core', 'hot']);
  });
});

describe('renameGlobal rejections and atomicity (row 42)', () => {
  it.each(['a.b', 'x y', '', 'include'])('rejects the new name %j, not one identifier', (newName) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, 'newName', () => mutator.renameGlobal('predicateGroup', 'core', newName));
  });

  it('rejects a new name used in its namespace; one used only in the other namespace is accepted', () => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, 'newName', () => mutator.renameGlobal('predicateGroup', 'core', 'flow'));
    expectRejected(mutator, 'newName', () => mutator.renameGlobal('predicateGroup', 'core', 'core'));
    expectRejected(mutator, 'newName', () => mutator.renameGlobal('styleGroup', 'calm', 'hot'));
    expect(mutator.renameGlobal('predicateGroup', 'core', 'hot').changedFiles).toEqual(['a.c4', 'b.c4']);
  });

  it('rejects an unknown or duplicated definition', () => {
    const mutator = LikeC4Mutator.fromFiles({ ...FILES, 'c.c4': 'global {\n  styleGroup calm {\n    style web {\n      color red\n    }\n  }\n}\n' });
    expectRejected(mutator, 'name', () => mutator.renameGlobal('predicateGroup', 'nope', 'x'));
    expectRejected(mutator, 'name', () => mutator.renameGlobal('dynamicPredicateGroup', 'core', 'x'));
    expectRejected(mutator, 'name', () => mutator.renameGlobal('styleGroup', 'calm', 'x'));
    expectRejected(mutator, 'type', () => mutator.renameGlobal('bogus' as never, 'core', 'x'));
  });

  it('a referencing file whose edit would not parse refuses the rename, every file byte-identical (FR-003)', () => {
    const files = { ...FILES, 'b.c4': `${B}}\n` };
    const mutator = LikeC4Mutator.fromFiles(files);
    // P: the stray brace is a syntax error of b.c4 only; its reference is read.
    expect(mutator.listViews().find((v) => v.id === 'second')).toBeDefined();
    expectRejected(mutator, 'newName', () => mutator.renameGlobal('predicateGroup', 'core', 'main'));
    expect(mutator.serialize()).toEqual(files);
  });
});

describe('a global rename on an input with an unrelated LikeC4 error (row 70)', SLOW, () => {
  const INVALID = { ...readWorkspace('views-catalog'), 'broken.c4': 'model {\n  x -> ghost\n}\n' };

  it('renames a referenced predicate group, introducing no error', async () => {
    // P: the input has a LikeC4 error and parses.
    expect((await validateLikeC4(INVALID)).some((m) => m.startsWith('broken.c4'))).toBe(true);
    const mutator = LikeC4Mutator.fromFiles(INVALID);
    expect(mutator.renameGlobal('predicateGroup', 'coreServices', 'services')).toEqual({ changedFiles: ['spec.c4', 'views.c4'] });
    expect(mutator.serialize()).toEqual({
      ...INVALID,
      'spec.c4': replaced(INVALID['spec.c4']!, [['predicateGroup coreServices {', 'predicateGroup services {', 1]]),
      'views.c4': replaced(INVALID['views.c4']!, [['global predicate coreServices', 'global predicate services', 1]]),
    });
    await expectViewWriteOnInvalidInput(mutator, INVALID);
  });
});
