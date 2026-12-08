/**
 * `moveElement` (lc4m-15.30 US-3; FR-004, FR-010, FR-011, FR-020, D76, D85,
 * D92, D98, D99, D110, D114; rows 94–106 of the test matrix): the
 * declaration moves as text with its leading comments to its new place;
 * every reference whose target σ changes, and every reference in the moved
 * text, links to σ of its old target; what cannot be moved rejects the
 * move with nothing changed.
 *
 * Expected values come from the spec and the inputs: σ is a literal per
 * test, expected texts are the inputs with literal edits, and the targets
 * and computed views are LikeC4's own (`expectSigmaImage`,
 * `linkedCatalogueReferences`, `computedViews`).
 *
 * Abbreviations of the matrix: SIG (`expectSigmaImage` with a literal σ),
 * AWB (the accepted-write bundle), BI (an `InvalidWriteError` on the named
 * field, sources and reads unchanged), REL (`error.related` equals a
 * literal list), P (a precondition asserted first).
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Workspace } from '../../src/index.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import {
  computedViews,
  expectAcceptedWrite,
  expectSigmaImage,
  expectValidLikeC4,
  linkedCatalogueReferences,
  type LinkedCatalogueReference,
  validateLikeC4,
} from '../helpers/likec4-model.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

/** `text` with each `[from, to]` replaced; every `from` must occur in it, all its occurrences are replaced. */
function replaced(text: string, replacements: ReadonlyArray<readonly [string, string]>): string {
  return replacements.reduce((current, [from, to]) => {
    if (!current.includes(from)) throw new Error(`test input: '${from}' not found`);
    return current.split(from).join(to);
  }, text);
}

/** Every read the mutator offers, for BI. */
function reads(mutator: LikeC4Mutator): string {
  return JSON.stringify([
    mutator.listElements(),
    mutator.getRelationships(),
    mutator.listDeploymentNodes(),
    mutator.listDeploymentInstances(),
    mutator.listDeploymentRelationships(),
    mutator.listViews(),
  ]);
}

/** BI: `write` throws an `InvalidWriteError` on `field`; the sources and the reads are unchanged. */
function expectRejected(mutator: LikeC4Mutator, write: () => unknown, field: string): InvalidWriteError {
  const sources = mutator.serialize();
  const before = reads(mutator);
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(mutator.serialize()).toEqual(sources);
  expect(reads(mutator)).toBe(before);
  return error as InvalidWriteError;
}

/** `{ file, line, column }` of the first `needle` in `files[file]` (1-based), from the test's own input. */
function at(files: Files, file: string, needle: string): { file: string; line: number; column: number } {
  const text = files[file]!;
  const offset = text.indexOf(needle);
  if (offset < 0) throw new Error(`test input: '${needle}' not found in ${file}`);
  const before = text.slice(0, offset);
  return { file, line: before.split('\n').length, column: offset - (before.lastIndexOf('\n') + 1) + 1 };
}

/** The target LikeC4 links the reference written as `text` on the line holding `marker` in `file` to. */
async function linkedAt(files: Files, file: string, marker: string, text: string): Promise<LinkedCatalogueReference['target']> {
  const line = files[file]!.split('\n').findIndex((l) => l.includes(marker)) + 1;
  expect(line, marker).toBeGreaterThan(0);
  const found = (await linkedCatalogueReferences(files)).filter((r) => r.file === file && r.line === line && r.text === text);
  expect(found.length, `${file}:${line} ${text}`).toBe(1);
  return found[0]!.target;
}

const SPEC = `specification {
  element system
  element service
  deploymentNode vm
}
`;

/** Every FR-001 reference kind that a move rewrites, into `app.api` and below it, across two files. */
const KINDS: Files = {
  'a.c4': `${SPEC}model {
  app = system 'App' {
    api = service 'API' {
      handler = service 'Handler'
      handler -> db 'loads'
      -> web 'notifies'
    }
    db = service 'DB'
    web = service 'Web'
    web -> api 'calls'
  }
  core = system 'Core'
  other = system 'Other'
  other -> app.api 'uses'
  app.api -> app.db 'stores'
}
deployment {
  vm prod {
    gw = instanceOf app.api
    instanceOf app.db
    gw -> db 'writes'
  }
  vm edge {
    instanceOf app.web
  }
  prod.gw.handler -> prod.db 'queries'
  edge.web -> prod.gw 'routes'
}
`,
  'b.c4': `model {
  extend app.api {
    worker = service 'Worker'
    worker -> handler 'feeds'
  }
  extend app.api -> app.db 'stores' {
    link https://example.com/stores
  }
  app.api.worker -> other 'reports'
}
views {
  style app.api, other {
    color amber
  }
  view index {
    include *
    include app.api, app.api.*
    group 'Inner' {
      include app.api.handler
    }
    style app.api {
      color green
    }
    rank same {
      app.api.handler, app.api.worker
    }
  }
  view apiView of app.api {
    include *, handler
  }
  dynamic view flow {
    include app.api
    other -> app.api 'asks'
    app.web -> app.api -> app.db
    par {
      app.api -> app.db
    }
  }
  deployment view deployed {
    include prod.**
    include prod.gw
  }
}
`,
};

describe('σ-equality over every reference kind (row 94)', () => {
  it('moves app.api referenced through every rewritable FR-001 kind in two files under core', SLOW, async () => {
    // P: valid input with every rewritable role into the subtree, in both files.
    await expectValidLikeC4(KINDS);
    const into = (await linkedCatalogueReferences(KINDS)).filter((r) => {
      const t = r.target;
      return t !== null && ('model' in t ? t.model : 'element' in t ? t.element : '').startsWith('app.api');
    });
    const roles = new Set<string>(into.map((r) => r.role));
    for (const role of [
      'relationship-endpoint',
      'extend-element-target',
      'extend-relationship-endpoint',
      'deployment-relationship-endpoint',
      'instance-of',
      'view-of',
      'predicate-item',
      'step-endpoint',
      'style-target',
      'rank-target',
    ]) {
      expect(roles.has(role), role).toBe(true);
    }
    expect(new Set(into.map((r) => r.file))).toEqual(new Set(['a.c4', 'b.c4']));

    const mutator = LikeC4Mutator.fromFiles(KINDS);
    expect(mutator.moveElement('app.api', { parent: 'core' })).toEqual({ fqn: 'core.api', changedFiles: ['a.c4', 'b.c4'] });
    const after = mutator.serialize();
    await expectSigmaImage(KINDS, after, { 'app.api': 'core.api', 'app.api.handler': 'core.api.handler', 'app.api.worker': 'core.api.worker' });
    await expectAcceptedWrite(KINDS, after);
  });
});

describe('block ordinals and files (row 95)', () => {
  it('moves an element from a later model block into an earlier one', SLOW, async () => {
    const before: Files = {
      'm.c4': `${SPEC}model {
  a = system 'A'
}
model {
  b = system 'B' {
    c = service 'C'
    c -> x 'calls'
  }
  x = system 'X'
}
views {
  view v {
    include b.c, x
  }
}
`,
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('b.c', { parent: 'a' });
    const after = mutator.serialize();
    await expectSigmaImage(before, after, { 'b.c': 'a.c' });
    await expectAcceptedWrite(before, after);
  });

  it('moves a root element to the top level of another file', SLOW, async () => {
    const before: Files = {
      'a.c4': `${SPEC}model {
  x = system 'X' {
    y = service 'Y'
  }
  z = system 'Z'
  z -> x.y 'uses'
}
`,
      'b.c4': `model {
  w = system 'W'
}
views {
  view v of x {
    include *, y
  }
}
`,
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    expect(mutator.moveElement('x', { parent: null, file: 'b.c4' })).toEqual({ fqn: 'x', changedFiles: ['a.c4', 'b.c4'] });
    const after = mutator.serialize();
    expect(after['b.c4']).toContain("  x = system 'X' {\n    y = service 'Y'\n  }\n}\n");
    await expectSigmaImage(before, after, {});
    await expectAcceptedWrite(before, after);
  });
});

describe('the hierarchy effect (row 96)', () => {
  it('shows app.api in `include app.*` before the move and app after it (spike 03)', SLOW, async () => {
    const before: Files = {
      'a.c4': `specification { element e }
model { app = e 'App' { api = e 'Api' }
other = e 'Other' }
views { view v { include app.* } }`,
    };
    expect((await computedViews(before))['v']!.nodes).toEqual(['app.api']);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api', { parent: 'other' });
    const after = mutator.serialize();
    expect((await computedViews(after))['v']!.nodes).toEqual(['app']);
    await expectAcceptedWrite(before, after);
  });
});

describe('top-level placement (row 97)', () => {
  const BEFORE: Files = {
    'a.c4': `${SPEC}model {
  app = system 'App' {
    api = service 'API'
  }
}
model {
  more = system 'More'
}
`,
    'b.c4': `model {
  b = system 'B'
}
model {
  bb = system 'BB'
}
`,
    'c.c4': `views {
  view index {
    include *
  }
}
`,
  };
  it.each([
    [
      'a chosen file with a model block: the end of its first block',
      { parent: null, file: 'b.c4' },
      {
        'a.c4': replaced(BEFORE['a.c4']!, [["  app = system 'App' {\n    api = service 'API'\n  }", "  app = system 'App' {\n  }"]]),
        'b.c4': replaced(BEFORE['b.c4']!, [["  b = system 'B'\n", "  b = system 'B'\n  api = service 'API'\n"]]),
      },
    ],
    [
      'a chosen file without a model block: a new block',
      { parent: null, file: 'c.c4' },
      {
        'a.c4': replaced(BEFORE['a.c4']!, [["  app = system 'App' {\n    api = service 'API'\n  }", "  app = system 'App' {\n  }"]]),
        'c.c4': `${BEFORE['c.c4']}\nmodel {\n  api = service 'API'\n}\n`,
      },
    ],
    [
      'no file: the end of the first model block of the current file (D98)',
      { parent: null },
      {
        'a.c4': replaced(BEFORE['a.c4']!, [
          ["  app = system 'App' {\n    api = service 'API'\n  }\n}", "  app = system 'App' {\n  }\n  api = service 'API'\n}"],
        ]),
      },
    ],
  ] as const)('places at %s', SLOW, async (_, target, changed) => {
    await expectValidLikeC4(BEFORE);
    const mutator = LikeC4Mutator.fromFiles(BEFORE);
    mutator.moveElement('app.api', target);
    const after = mutator.serialize();
    expect(after).toEqual({ ...BEFORE, ...changed });
    await expectAcceptedWrite(BEFORE, after);
  });
});

describe('a bodiless parent (row 98)', () => {
  it('creates the body of the new parent, keeping its declaration form', SLOW, async () => {
    const before: Files = {
      'm.c4': `${SPEC}model {
  app = system 'App' {
    api = service 'API'
  }
  service cache 'Cache'
}
`,
    };
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api', { parent: 'cache' });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(
      replaced(before['m.c4']!, [
        ["  app = system 'App' {\n    api = service 'API'\n  }", "  app = system 'App' {\n  }"],
        ["  service cache 'Cache'\n", "  service cache 'Cache' {\n    api = service 'API'\n  }\n"],
      ]),
    );
    await expectAcceptedWrite(before, after);
  });
});

describe('leading comments, indentation and line endings (row 99)', () => {
  it('moves contiguous comment lines and a trailing comment, keeps a separated one, re-indents, and uses CRLF', SLOW, async () => {
    const before: Files = {
      'a.c4': `${SPEC}model {
  app = system 'App' {
    // about the file

    // the API
    /* serves requests */
    api = service 'API' {
      handler = service 'Handler'
    } // end of api
  }
}
`,
      'b.c4': 'model {\r\n  core = system \'Core\' {\r\n    inner = system \'Inner\'\r\n  }\r\n}\r\n',
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api', { parent: 'core.inner' });
    const after = mutator.serialize();
    expect(after['a.c4']).toBe(
      replaced(before['a.c4']!, [
        [
          "    // about the file\n\n    // the API\n    /* serves requests */\n    api = service 'API' {\n      handler = service 'Handler'\n    } // end of api\n",
          '    // about the file\n\n',
        ],
      ]),
    );
    expect(after['b.c4']).toBe(
      "model {\r\n  core = system 'Core' {\r\n    inner = system 'Inner' {\r\n" +
        "      // the API\r\n      /* serves requests */\r\n      api = service 'API' {\r\n        handler = service 'Handler'\r\n      } // end of api\r\n" +
        '    }\r\n  }\r\n}\r\n',
    );
    await expectAcceptedWrite(before, after);
  });
});

describe('what counts as a leading comment (row 99)', () => {
  it('leaves a sibling above that ends with a comment in place', SLOW, async () => {
    const before: Files = {
      'm.c4': `${SPEC}model {
  app = system 'App' {
    db = service 'DB' /* database */
    api = service 'API'
  }
  core = system 'Core'
}
`,
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api', { parent: 'core' });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(
      replaced(before['m.c4']!, [
        ["    api = service 'API'\n", ''],
        ["  core = system 'Core'\n", "  core = system 'Core' {\n    api = service 'API'\n  }\n"],
      ]),
    );
    await expectSigmaImage(before, after, { 'app.api': 'core.api' });
    await expectAcceptedWrite(before, after);
  });

  it('moves a multi-line block comment whose inner lines do not start with *', SLOW, async () => {
    const before: Files = {
      'm.c4': `${SPEC}model {
  app = system 'App' {
    db = service 'DB'
    /* the API,
       which serves requests */
    api = service 'API'
  }
  core = system 'Core'
}
`,
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api', { parent: 'core' });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(
      replaced(before['m.c4']!, [
        ["    /* the API,\n       which serves requests */\n    api = service 'API'\n", ''],
        ["  core = system 'Core'\n", "  core = system 'Core' {\n    /* the API,\n       which serves requests */\n    api = service 'API'\n  }\n"],
      ]),
    );
    await expectSigmaImage(before, after, { 'app.api': 'core.api' });
    await expectAcceptedWrite(before, after);
  });
});

describe('multi-line strings in the moved text (row 99)', () => {
  it('keeps the lines inside a multi-line string as written, so its value does not change', SLOW, async () => {
    const before: Files = {
      'm.c4': `${SPEC}model {
  app = system 'App' {
    inner = system 'Inner' {
      api = service 'API' {
        description 'one
            two'
        summary \'\'\'
          First
            second
        \'\'\'
      }
    }
  }
}
`,
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.inner.api', { parent: null });
    const after = mutator.serialize();
    // The declaration lines move two levels out; the string lines after the first stay byte for byte.
    expect(after['m.c4']).toContain("  api = service 'API' {\n    description 'one\n            two'\n    summary \'\'\'\n          First\n            second\n        \'\'\'\n  }\n");
    await expectSigmaImage(before, after, { 'app.inner.api': 'api' });
    await expectAcceptedWrite(before, after);
  });
});

describe('multi-line strings of a declaration that shares its line (row 99)', () => {
  it('keeps the continuation lines of a quoted string when the moved declaration starts after other code', SLOW, async () => {
    const before: Files = {
      'm.c4': `${SPEC}model {
  app = system 'App' {
    inner = system 'Inner' { api = service 'API' {
        description 'one
            two'
      }
    }
  }
}
`,
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.inner.api', { parent: null });
    const after = mutator.serialize();
    // The body lines lose the indentation of the line the declaration started on; the string's second line stays.
    expect(after['m.c4']).toContain("  api = service 'API' {\n      description 'one\n            two'\n    }\n}\n");
    await expectSigmaImage(before, after, { 'app.inner.api': 'api' });
    await expectAcceptedWrite(before, after);
  });
});

describe('references inside the moved body (row 100)', () => {
  it('keeps a relative text between two children and rewrites one that would link elsewhere', SLOW, async () => {
    const before: Files = {
      'm.c4': `${SPEC}model {
  app = system 'App' {
    api = service 'API' {
      handler = service 'Handler'
      store = service 'Store'
      handler -> store 'keeps'
      -> db 'reads'
    }
    db = service 'DB'
  }
  core = system 'Core' {
    db = service 'Core DB'
  }
}
`,
    };
    await expectValidLikeC4(before);
    // P: written unchanged under core, `db` links to core.db.
    const handWritten = {
      'm.c4': replaced(before['m.c4']!, [
        [
          "    api = service 'API' {\n      handler = service 'Handler'\n      store = service 'Store'\n      handler -> store 'keeps'\n      -> db 'reads'\n    }\n",
          '',
        ],
        [
          "    db = service 'Core DB'\n",
          "    db = service 'Core DB'\n    api = service 'API' {\n      handler = service 'Handler'\n      store = service 'Store'\n      handler -> store 'keeps'\n      -> db 'reads'\n    }\n",
        ],
      ]),
    };
    expect(await linkedAt(handWritten, 'm.c4', "'reads'", 'db')).toEqual({ model: 'core.db' });

    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api', { parent: 'core' });
    const after = mutator.serialize();
    expect(after).toEqual({ 'm.c4': replaced(handWritten['m.c4'], [["-> db 'reads'", "-> app.db 'reads'"]]) });
    await expectSigmaImage(before, after, { 'app.api': 'core.api', 'app.api.handler': 'core.api.handler', 'app.api.store': 'core.api.store' });
  });
});

describe('a move between files (row 101)', () => {
  it('leaves the emptied model block in place and rewrites extend blocks in other files', SLOW, async () => {
    const before: Files = {
      'a.c4': `${SPEC}model {
  app = system 'App'
}
`,
      'b.c4': `model {
  solo = system 'Solo'
}
`,
      'c.c4': `model {
  extend solo {
    link https://example.com/solo
  }
}
`,
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('solo', { parent: 'app' });
    const after = mutator.serialize();
    expect(after).toEqual({
      'a.c4': replaced(before['a.c4']!, [["  app = system 'App'\n", "  app = system 'App' {\n    solo = system 'Solo'\n  }\n"]]),
      'b.c4': 'model {\n}\n',
      'c.c4': replaced(before['c.c4']!, [['extend solo', 'extend app.solo']]),
    });
    await expectAcceptedWrite(before, after);
  });
});

describe('moving into selected authored extensions', () => {
  const direct = '    // Carries the API.\n    api = service {\n      handler = service\n    }\n';
  const owner = SPEC + 'model {\n  app = system {\n' + direct + '    ui = service\n  }\n}\n';
  const first = '  extend app {\n    one = service\n  }\n';
  const second = '  extend app {\n    two = service\n  }\n';
  const extensions = 'model {\n' + first + second + '}\n';
  const other = 'model { spare = system }\n';
  const selected = (occurrence: number) => ({ parent: 'app', extend: { file: 'ext.c4', occurrence } });

  it.each([false, true])('moves the exact declaration and recognizes its current body (literal and reference: %s)', async detailed => {
    const literal = "description '''\n  Summary bound to these bytes.\n      Preserved offset.\n      '''";
    const contents = '      ' + literal + '\n      handler = service\n\n          \n'
      + "      -> spare.\n         endpoint 'Calls'\n";
    const plain = '      handler = service\n';
    const declaration = detailed ? direct.replace(plain, contents) : direct;
    const rendered = declaration.replace('\n          \n', '\n\n').replace('spare.\n         endpoint', 'spare.endpoint');
    const ownerSource = owner.replace(direct, declaration);
    const unrelated = detailed ? 'model { spare = system { endpoint = service } }\n' : other;
    const m = LikeC4Mutator.fromFiles({ 'owner.c4': ownerSource, 'ext.c4': extensions, 'other.c4': unrelated });
    const originalDescription = m.getElement('app.api')?.description;
    const base = ownerSource.replace(declaration, '');
    const afterSecond = 'model {\n' + first + '  extend app {\n    two = service\n' + rendered + '  }\n}\n';
    const firstMove = m.moveElement('app.api', selected(2));
    expect(firstMove.fqn).toBe('app.api');
    expect([...firstMove.changedFiles].sort()).toEqual(['ext.c4', 'owner.c4']);
    const inSecond = m.serialize();
    expect(inSecond).toEqual({ 'owner.c4': base, 'ext.c4': afterSecond, 'other.c4': unrelated });
    expect(m.getElement('app.api.handler')).toMatchObject({
      fqn: 'app.api.handler', sourceRange: { offset: afterSecond.indexOf('handler = service') },
    });
    const result = m.moveElement('app.api', selected(1));
    const afterFirst = 'model {\n  extend app {\n    one = service\n' + rendered + '  }\n' + second + '}\n';
    expect(result).toEqual({ fqn: 'app.api', changedFiles: ['ext.c4'] });
    expect(m.serialize()).toEqual({ ...inSecond, 'ext.c4': afterFirst });
    expect(m.listElements().filter(e => e.fqn === 'app.api')).toHaveLength(1);
    expect(m.moveElement('app.api', selected(1))).toEqual({ fqn: 'app.api', changedFiles: [] });
    expect(m.serialize()['ext.c4']).toBe(afterFirst);
    await expectValidLikeC4(m.serialize());
    if (detailed) {
      expect(originalDescription).toBeDefined();
      expect(m.getElement('app.api')?.description).toEqual(originalDescription);
      const linked = await linkedCatalogueReferences(m.serialize(), { declarationLocations: true });
      expect(linked.find(r => r.file === 'ext.c4' && r.offset === afterFirst.indexOf('spare.'))).toMatchObject({
        role: 'relationship-endpoint', target: { model: 'spare.endpoint' },
        declaration: { file: 'other.c4', offset: unrelated.indexOf('endpoint = service') },
      });
    }

    const earlier = { ...m.serialize(),
      'ext.c4': afterFirst.replace('    one = service\n' + rendered, rendered + '    one = service\n') };
    const alreadyPlaced = LikeC4Mutator.fromFiles(earlier);
    expect(alreadyPlaced.moveElement('app.api', selected(1))).toEqual({ fqn: 'app.api', changedFiles: [] });
    expect(alreadyPlaced.serialize()).toEqual(earlier);
  });

  it('requires a unique source even if an occurrence already contains the child', () => {
    const ext = extensions.replace('    one = service\n', '    one = service\n' + direct);
    const m = LikeC4Mutator.fromFiles({ 'owner.c4': owner, 'ext.c4': ext });
    expectRejected(m, () => m.moveElement('app.api', selected(1)), 'fqn');
  });

  it.each([
    { name: 'missing source', source: 'app.none', parent: 'core', occurrence: 1, field: 'fqn' },
    { name: 'unmatched occurrence', source: 'app.api', parent: 'core', occurrence: 2, field: 'extend.occurrence' },
    { name: 'invalid parent', source: 'app.api', parent: 'absent', occurrence: 1, field: 'parent' },
    { name: 'taken name', source: 'app.api', parent: 'taken', occurrence: 1, field: 'parent' },
    { name: 'self', source: 'app.api', parent: 'app.api', occurrence: 1, field: 'parent' },
    { name: 'descendant', source: 'app.api', parent: 'app.api.handler', occurrence: 1, field: 'parent' },
  ])('refuses a move with $name', ({ source, parent, occurrence, field }) => {
    const declarations = owner + 'model { core = system taken = system { api = service } }\n';
    const choices = 'model { extend core {} extend taken {} extend app.api {} extend app.api.handler {} }\n';
    const m = LikeC4Mutator.fromFiles({ 'owner.c4': declarations, 'ext.c4': choices });
    expectRejected(m, () => m.moveElement(source, { parent, extend: { file: 'ext.c4', occurrence } }), field);
  });

  it('refuses to move a recovered declaration out of a damaged source', () => {
    const damaged = owner.replace('      handler = service\n', '      handler = service\n      missing =\n');
    const m = LikeC4Mutator.fromFiles({ 'owner.c4': damaged, 'ext.c4': extensions });
    expect(m.validate()).not.toEqual([]);
    expect(m.getElementSource('app.api.handler')).toBe('handler = service');
    expectRejected(m, () => m.moveElement('app.api', selected(2)), 'fqn');
  });

  it.each([
    { kind: 'model relationship', relation: "\nmodel { app.api -> core 'reports' }\n" },
    { kind: 'direct step', relation: "\nviews { dynamic view d { app.api -> core 'reports' } }\n" },
    { kind: 'recovered chain hop', relation: "\nviews { dynamic view d { opt { spare -> core -> app.api } } }\n" },
  ])('refuses a new ancestor at a $kind', async ({ relation }) => {
    const m = LikeC4Mutator.fromFiles({
      'owner.c4': owner + 'model { core = system spare = system }\n',
      'refs.c4': relation,
      'ext.c4': 'model { extend core {} }\n',
    });
    await expectValidLikeC4(m.serialize());
    expectRejected(m, () => m.moveElement('app.api', { parent: 'core', extend: { file: 'ext.c4' } }), 'parent');
  });

  it.each([
    { kind: 'current body', src: 'app/owner.c4', dst: 'shared/ext.c4', refs: 'app/refs.c4', field: 'extend.file' },
    { kind: 'source declaration', src: 'shared/owner.c4', dst: 'app/ext.c4', refs: 'app/refs.c4', field: 'fqn' },
    { kind: 'external reference', src: 'app/owner.c4', dst: 'app/ext.c4', refs: 'shared/refs.c4', field: 'file' },
  ])('refuses moves that would edit a read-only $kind', async ({ kind, src, dst, refs, field }) => {
    const currentBody = kind === 'current body';
    const files = {
      [src]: (currentBody ? owner.replace(direct, '') : owner) + 'model { core = system client = system }\n',
      [dst]: currentBody ? 'model {\n  extend app {\n' + direct + '  }\n}\n' : 'model { extend core {} }\n',
      [refs]: 'model { client -> app.api }\n',
    };
    const workspace = await LikeC4Workspace.fromFiles({
      rootName: 'workspace', files,
      configs: { 'app/likec4.config.json': JSON.stringify({ name: 'app', include: { paths: ['../shared'] } }) },
    });
    const m = workspace.bind('app');
    expect(m.getRelationships().map(r => r.targetFqn)).toEqual(['app.api']);
    expectRejected(m, () => m.moveElement('app.api', { parent: currentBody ? 'app' : 'core', extend: { file: dst } }), field);
  });
});

describe('move rejections (row 102)', () => {
  const FILES: Files = {
    'a.c4': `${SPEC}model {
  app = system 'App' {
    api = service 'API' {
      handler = service 'Handler'
    }
  }
  core = system 'Core' {
    api = service 'Core API'
  }
  solo = system 'Solo'
}
`,
    'b.c4': 'model {\n}\n',
  };
  it.each([
    ['file with a parent target', 'app.api', { parent: 'core', file: 'b.c4' }, 'file'],
    ['the same parent', 'app.api', { parent: 'app' }, 'parent'],
    ['a root move without file', 'solo', { parent: null }, 'parent'],
    ['a root move into its own file', 'solo', { parent: null, file: 'a.c4' }, 'file'],
    ['the element itself as the parent', 'app.api', { parent: 'app.api' }, 'parent'],
    ['its own subtree as the parent', 'app.api', { parent: 'app.api.handler' }, 'parent'],
    ['a name taken at the target', 'app.api', { parent: 'core' }, 'parent'],
    ['an unknown fqn', 'app.nope', { parent: 'core' }, 'fqn'],
    ['an unknown parent', 'app.api', { parent: 'nowhere' }, 'parent'],
    ['a file that is not loaded', 'app.api', { parent: null, file: 'z.c4' }, 'file'],
  ] as const)('rejects %s', (_, fqn, target, field) => {
    const mutator = LikeC4Mutator.fromFiles(FILES);
    expectRejected(mutator, () => mutator.moveElement(fqn, target), field);
  });
});

describe('values relative to the declaring file (row 103)', () => {
  const FILES = (body: string): Files => ({
    'a.c4': `${SPEC}model {
  app = system 'App' {
    api = service 'API' {
      ${body}
    }
  }
  core = system 'Core'
}
`,
    'b.c4': 'model {\n  far = system \'Far\'\n}\n',
  });
  const CASES = [
    ['a relative body icon', 'icon ./icons/api.svg'],
    ['a relative style icon', 'style {\n        icon ../icons/api.svg\n      }'],
    ['a relative link', 'link ./docs/api.md'],
  ] as const;
  it.each(CASES)('rejects moving %s to another file', async (_, body) => {
    const files = FILES(body);
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    expectRejected(mutator, () => mutator.moveElement('app.api', { parent: 'far' }), 'parent');
    expectRejected(mutator, () => mutator.moveElement('app.api', { parent: null, file: 'b.c4' }), 'file');
  });
  it.each(CASES)('accepts moving %s within its file', SLOW, async (_, body) => {
    const files = FILES(body);
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.moveElement('app.api', { parent: 'core' });
    await expectAcceptedWrite(files, mutator.serialize());
  });
});

describe('a deployment path without an image (row 104)', () => {
  it('rejects moving a deployed element’s child out of the instance’s element and lists the paths', async () => {
    const files: Files = {
      'a.c4': `${SPEC}model {
  app = system 'App' {
    api = service 'API' {
      handler = service 'Handler'
    }
    db = service 'DB'
  }
}
deployment {
  vm prod {
    gw = instanceOf app.api
    instanceOf app.db
  }
  prod.gw.handler -> prod.db 'queries'
}
`,
      'b.c4': `deployment {
  prod.gw.handler -> prod.db 'reads'
}
`,
    };
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    const error = expectRejected(mutator, () => mutator.moveElement('app.api.handler', { parent: 'app' }), 'parent');
    expect(error.related).toEqual([
      { ...at(files, 'a.c4', 'prod.gw.handler'), construct: 'deployment-path' },
      { ...at(files, 'b.c4', 'prod.gw.handler'), construct: 'deployment-path' },
    ]);
  });
});

describe('an element and its new ancestor (row 105)', () => {
  it.each([
    ['a relationship', `  app.api -> core 'reports'\n`, ''],
    ['a step', '', `views {\n  dynamic view d {\n    app.api -> core 'reports'\n  }\n}\n`],
  ])('rejects a move that makes %s join the element and its new parent', async (_, relation, views) => {
    const files: Files = {
      'm.c4': `${SPEC}model {
  app = system 'App' {
    api = service 'API'
  }
  core = system 'Core'
${relation}}
${views}`,
    };
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    expectRejected(mutator, () => mutator.moveElement('app.api', { parent: 'core' }), 'parent');
  });
});

describe('moveElement typed endpoint rewrite and semantic guard', () => {
  /** `app.api` with a child `handler`, `other.handler` beside it, and `text` at `place`. */
  const FILES = (place: 'opt' | 'finally' | 'global', text: string, counterpart = 'peer'): Files => ({
    'm.c4': `${SPEC}model {
  app = system 'App' {
    api = service 'API' {
      handler = service 'Handler'
    }
  }
  other = system 'Other' {
    handler = service 'Other handler'
  }
  core = system 'Core'
  peer = system 'Peer'
}
${place === 'global' ? `global {\n  predicateGroup g {\n    include ${text}\n  }\n}\n` : ''}views {
  dynamic view d {
    app.api -> other
${place !== 'global' ? `    ${place === 'finally' ? 'try { } finally' : 'opt'} {\n      ${text} -> ${counterpart}\n    }\n` : ''}  }
}
`,
  });
  const endpoints = [
    { text: 'api', before: 'app.api', after: 'core.api' },
    { text: 'app.api.handler', before: 'app.api.handler', after: 'core.api.handler' },
    { text: 'other.handler', before: 'other.handler', after: 'other.handler' },
  ];
  const cases = (['opt', 'finally'] as const).flatMap((place) => endpoints.map((endpoint) => ({ place, ...endpoint })));
  it.each(cases)('keeps the binding of $text in $place while moving app.api', SLOW, async ({ place, text, before, after }) => {
    const files = FILES(place, text);
    await expectValidLikeC4(files);
    const links = async (source: Files) => (await linkedCatalogueReferences(source))
      .filter((reference) => reference.role === 'step-endpoint').map((reference) => reference.target);
    expect(await links(files)).toEqual([{ model: 'app.api' }, { model: 'other' }, { model: before }, { model: 'peer' }]);
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(mutator.moveElement('app.api', { parent: 'core' }).fqn).toBe('core.api');
    const written = mutator.serialize();
    expect(await links(written)).toEqual([{ model: 'core.api' }, { model: 'other' }, { model: after }, { model: 'peer' }]);
    if (text === 'other.handler') expect(written['m.c4']).toContain('other.handler -> peer');
  });

  it('refuses a move that turns a nested step into a parent-child step', async () => {
    const files = FILES('opt', 'api', 'core');
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    expectRejected(mutator, () => mutator.moveElement('app.api', { parent: 'core' }), 'parent');
  });

  const chain = (model: string, steps: string): Files => ({
    'm.c4': `${SPEC}model {\n${model}\n}\nviews {\n  dynamic view d {\n    opt { ${steps} }\n  }\n}\n`,
  });
  const roots = '  a = system\n  b = system\n  c = system';

  it('rejects a new parent-child relationship in the second hop of an opt chain', async () => {
    const files = chain(roots, 'a -> b -> c');
    await expectValidLikeC4(files);
    const mutator = LikeC4Mutator.fromFiles(files);
    expectRejected(mutator, () => mutator.moveElement('c', { parent: 'b' }), 'parent');
  });

  it('leaves earlier diagnostics and unresolved endpoints in nested chains on legal element moves', SLOW, async () => {
    const links = async (files: Files) => (await linkedCatalogueReferences(files))
      .filter(({ role }) => role === 'step-endpoint').map(({ target }) => target);
    const gap = chain(roots, 'b -> missing -> c');
    expect(await links(gap)).toEqual([{ model: 'b' }, null, { model: 'c' }]);
    const throughGap = LikeC4Mutator.fromFiles(gap);
    expect(throughGap.moveElement('c', { parent: 'b' }).fqn).toBe('b.c');
    expect(throughGap.serialize()).toEqual(chain('  a = system\n  b = system {\n    c = system\n  }', 'b -> missing -> c'));
    expect(await links(throughGap.serialize())).toEqual([{ model: 'b' }, null, { model: 'b.c' }]);

    const diagnosed = chain('  a = system\n  b = system {\n    child = service\n  }\n  c = system', 'b -> child -> a');
    expect(await validateLikeC4(diagnosed)).not.toEqual([]);
    expect(await links(diagnosed)).toEqual([{ model: 'b' }, { model: 'b.child' }, { model: 'a' }]);
    const withDiagnostic = LikeC4Mutator.fromFiles(diagnosed);
    expect(withDiagnostic.moveElement('b', { parent: 'c' }).fqn).toBe('c.b');
    expect(withDiagnostic.serialize()).toEqual(chain(
      '  a = system\n  c = system {\n    b = system {\n      child = service\n    }\n  }',
      'b -> child -> a',
    ));
    expect(await links(withDiagnostic.serialize())).toEqual([{ model: 'c.b' }, { model: 'c.b.child' }, { model: 'a' }]);
  });

  // Inside `global { }` the references are modelled (lc4m-15.32.1 D184): they keep their targets under σ, as in views.
  it.each([
    ['the moved name as a whole identifier in a global predicate', FILES('global', 'api')],
    ['a subtree name as a later dotted segment in a global predicate', FILES('global', 'api.handler')],
  ] as const)('accepts the move with %s', SLOW, async (_, before) => {
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    expect(mutator.moveElement('app.api', { parent: 'core' }).fqn).toBe('core.api');
    const after = mutator.serialize();
    await expectSigmaImage(before, after, { 'app.api': 'core.api', 'app.api.handler': 'core.api.handler' });
    await expectAcceptedWrite(before, after);
  });
});

describe('moves next to unrelated relationships and unresolved steps (row 94)', () => {
  const MODEL = `${SPEC}model {
  a = system 'A'
  b = system 'B'
  c = system 'C'
  d = system 'D'
  a -> b
  c -> d
}
`;
  it('moves an element under the target of an unrelated relationship', SLOW, async () => {
    const before: Files = { 'm.c4': MODEL };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    expect(mutator.moveElement('c', { parent: 'b' })).toEqual({ fqn: 'b.c', changedFiles: ['m.c4'] });
    const after = mutator.serialize();
    // `c` stays the only element of its name, so `c -> d` keeps its text.
    expect(after['m.c4']).toBe(
      replaced(before['m.c4']!, [
        ["  c = system 'C'\n", ''],
        ["  b = system 'B'\n", "  b = system 'B' {\n    c = system 'C'\n  }\n"],
      ]),
    );
    await expectSigmaImage(before, after, { c: 'b.c' });
    await expectAcceptedWrite(before, after);
  });

  it('moves an element while a dynamic step names an element that does not resolve', () => {
    const before: Files = { 'm.c4': `${MODEL}views {\n  dynamic view d {\n    a -> ghost\n  }\n}\n` };
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('c', { parent: 'b' });
    expect(mutator.getElement('b.c')).not.toBeNull();
    expect(mutator.serialize()['m.c4']).toContain('  dynamic view d {\n    a -> ghost\n  }\n');
  });
});

describe('a move inside the element of an instance (row 104)', () => {
  it('rewrites a deployment path through the instance to the new path', SLOW, async () => {
    // After the move `prod.gw.handler` would name two descendants of app.api (inner.handler, other.handler).
    const before: Files = {
      'a.c4': `${SPEC}model {
  app = system 'App' {
    api = service 'API' {
      handler = service 'Handler'
      inner = service 'Inner'
      other = service 'Other' {
        handler = service 'Other handler'
      }
    }
    db = service 'DB'
  }
}
deployment {
  vm prod {
    gw = instanceOf app.api
    instanceOf app.db
  }
  prod.gw.handler -> prod.db 'queries'
}
`,
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api.handler', { parent: 'app.api.inner' });
    const after = mutator.serialize();
    expect(after['a.c4']).toBe(
      replaced(before['a.c4']!, [
        ["      handler = service 'Handler'\n", ''],
        ["      inner = service 'Inner'\n", "      inner = service 'Inner' {\n        handler = service 'Handler'\n      }\n"],
        ["  prod.gw.handler -> prod.db 'queries'\n", "  prod.gw.inner.handler -> prod.db 'queries'\n"],
      ]),
    );
    await expectSigmaImage(before, after, { 'app.api.handler': 'app.api.inner.handler' });
    await expectAcceptedWrite(before, after);
  });
});

describe('values that are not relative to the declaring file (row 103)', () => {
  it.each([
    ['an absolute link with ../ in its path', 'link https://example.com/a/../b.md'],
    ['a description starting with ./', "description './notes'"],
  ] as const)('accepts moving %s to another file', SLOW, async (_, body) => {
    const before: Files = {
      'a.c4': `${SPEC}model {\n  app = system 'App' {\n    api = service 'API' {\n      ${body}\n    }\n  }\n}\n`,
      'b.c4': "model {\n  far = system 'Far'\n}\n",
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api', { parent: 'far' });
    const after = mutator.serialize();
    expect(after['a.c4']).toBe(`${SPEC}model {\n  app = system 'App' {\n  }\n}\n`);
    expect(after['b.c4']).toBe(`model {\n  far = system 'Far' {\n    api = service 'API' {\n      ${body}\n    }\n  }\n}\n`);
    await expectSigmaImage(before, after, { 'app.api': 'far.api' });
    await expectAcceptedWrite(before, after);
  });
});

describe('the moved text at line edges (row 99)', () => {
  it('moves only the declaration when the parent’s brace follows it on its line, leaving the comment above', SLOW, async () => {
    const before: Files = {
      'm.c4': `${SPEC}model {\n  app = system 'App' {\n    db = service 'DB'\n    // the API\n    api = service 'API' }\n  core = system 'Core'\n}\n`,
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api', { parent: 'core' });
    const after = mutator.serialize();
    expect(after['m.c4']).toContain("    db = service 'DB'\n    // the API\n");
    expect(after['m.c4']).toContain("  core = system 'Core' {\n    api = service 'API'\n  }\n");
    await expectSigmaImage(before, after, { 'app.api': 'core.api' });
    await expectAcceptedWrite(before, after);
  });

  it('leaves the comment above a declaration that shares the last line of a file without a final newline', SLOW, async () => {
    const before: Files = { 'm.c4': `${SPEC}model {\n  core = system 'Core'\n  // c\n  api = service 'A' }` };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('api', { parent: 'core' });
    const after = mutator.serialize();
    expect(after['m.c4']).toContain('\n  // c\n');
    expect(after['m.c4']).toContain("  core = system 'Core' {\n    api = service 'A'\n  }\n");
    await expectSigmaImage(before, after, { api: 'core.api' });
    await expectAcceptedWrite(before, after);
  });

  it('moves a trailing block comment followed by spaces, and the comment above, with the declaration', SLOW, async () => {
    const before: Files = {
      'm.c4': `${SPEC}model {\n  app = system 'App' {\n    // the API\n    api = service 'API' {\n      handler = service 'Handler'\n    } /* end of api */  \n  }\n  core = system 'Core'\n}\n`,
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api', { parent: 'core' });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(
      `${SPEC}model {\n  app = system 'App' {\n  }\n  core = system 'Core' {\n    // the API\n    api = service 'API' {\n      handler = service 'Handler'\n    } /* end of api */  \n  }\n}\n`,
    );
    await expectAcceptedWrite(before, after);
  });

  it('cuts a CRLF source at its line end and writes the text with the target’s line ending', SLOW, async () => {
    const lf = `${SPEC}model {
  app = system 'App' {
    // the API
    api = service 'API' {
      handler = service 'Handler'
    } // end of api
  }
}
`;
    const before: Files = { 'a.c4': lf.replace(/\n/g, '\r\n'), 'b.c4': "model {\n  core = system 'Core'\n}\n" };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api', { parent: 'core' });
    const after = mutator.serialize();
    expect(after['a.c4']).toBe(`${SPEC}model {\n  app = system 'App' {\n  }\n}\n`.replace(/\n/g, '\r\n'));
    expect(after['b.c4']).toBe(
      "model {\n  core = system 'Core' {\n    // the API\n    api = service 'API' {\n      handler = service 'Handler'\n    } // end of api\n  }\n}\n",
    );
    await expectAcceptedWrite(before, after);
  });

  it('moves a declaration written at column 0', SLOW, async () => {
    const before: Files = { 'm.c4': `${SPEC}model {\napi = service 'API'\ncore = system 'Core'\n}\n` };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('api', { parent: 'core' });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(`${SPEC}model {\ncore = system 'Core' {\n  api = service 'API'\n}\n}\n`);
    await expectAcceptedWrite(before, after);
  });

  it('keeps blank and whitespace-only lines of the moved body empty', SLOW, async () => {
    const before: Files = {
      'm.c4': `${SPEC}model {\n  app = system 'App' {\n    api = service 'API' {\n      handler = service 'Handler'\n\n      store = service 'Store'\n      \n      db = service 'DB'\n    }\n  }\n}\n`,
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api', { parent: null });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(
      `${SPEC}model {\n  app = system 'App' {\n  }\n  api = service 'API' {\n    handler = service 'Handler'\n\n    store = service 'Store'\n\n    db = service 'DB'\n  }\n}\n`,
    );
    await expectAcceptedWrite(before, after);
  });
});

describe('several rewritten references in the moved body (row 100)', () => {
  it('rewrites each reference that would link elsewhere at the new place', SLOW, async () => {
    const before: Files = {
      'm.c4': `${SPEC}model {
  app = system 'App' {
    api = service 'API' {
      -> db 'reads'
      -> web 'calls'
      -> db 'writes'
    }
    db = service 'DB'
    web = service 'Web'
  }
  core = system 'Core' {
    db = service 'Core DB'
    web = service 'Core web'
  }
}
`,
    };
    await expectValidLikeC4(before);
    const mutator = LikeC4Mutator.fromFiles(before);
    mutator.moveElement('app.api', { parent: 'core' });
    const after = mutator.serialize();
    expect(after['m.c4']).toBe(
      replaced(before['m.c4']!, [
        ["    api = service 'API' {\n      -> db 'reads'\n      -> web 'calls'\n      -> db 'writes'\n    }\n", ''],
        [
          "    web = service 'Core web'\n",
          "    web = service 'Core web'\n    api = service 'API' {\n      -> app.db 'reads'\n      -> app.web 'calls'\n      -> app.db 'writes'\n    }\n",
        ],
      ]),
    );
    await expectSigmaImage(before, after, { 'app.api': 'core.api' });
  });
});

describe('an edit the file would not parse after (row 102)', () => {
  it('refuses the move on parent', () => {
    const files: Files = { 'm.c4': `${SPEC}model {\n  app = system 'App' {\n    api = service 'API'\n  }\n  core = system 'Core'\n}\n}\n` };
    const mutator = LikeC4Mutator.fromFiles(files);
    // P: the loaded file does not parse.
    expect(mutator.validate().length).toBeGreaterThan(0);
    expectRejected(mutator, () => mutator.moveElement('app.api', { parent: 'core' }), 'parent');
  });
});
