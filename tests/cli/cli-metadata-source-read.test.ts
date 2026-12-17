/**
 * `get-metadata-source` (lc4m-15.79 US-10, ИНВ-7, ИНВ-8, D14): rows 40–42 of
 * the test plan.  The command prints exactly the SDK result with `--json`,
 * names subjects, blocks and attributes in its text lines, refuses on the
 * flag path that matches the SDK field path, and translates the host
 * separator in every file field of the owner (the separator is substituted
 * through a mock of `encoding`, as in `cli-deployment-relationship-address`).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { InvalidWriteError, LikeC4Workspace, type LikeC4Mutator, type MetadataOwner } from '../../src/index.js';

const host = vi.hoisted(() => ({ separator: undefined as string | undefined }));
vi.mock('../../src/cli/encoding.js', async importOriginal => {
  const encoding = await importOriginal<typeof import('../../src/cli/encoding.js')>();
  return {
    ...encoding,
    normalizeMetadataOwnerFiles: (owner: Parameters<typeof encoding.normalizeMetadataOwnerFiles>[0]) =>
      encoding.normalizeMetadataOwnerFiles(owner, host.separator),
  };
});
afterEach(() => { host.separator = undefined; });

const files: Record<string, string> = {
  'spec.c4': 'specification {\n  element service\n  relationship calls\n  deploymentNode zone\n}\n',
  'model/main.c4': `model {
  service api {
    metadata {
      owner 'it\\'s'
      on true
    }
    metadata { late ['a', 'b'] }
  }
  service db
  api -[calls]-> db 'T' { metadata { r 'x' } }
  db <-> api
}
deployment {
  zone east {
    metadata { n 'x' }
  }
  zone west {
    inst = instanceOf api { metadata { i 'x' } }
  }
  east -> west { metadata { d 'x' } }
  east -> west
}
`,
  'ext/blocks.c4': `model {
  extend api { metadata { e 'x' } }
  extend api -[calls]-> db 'T' { metadata { re 'x' } }
}
deployment {
  extend east { metadata { de 'x' } }
}
`,
  'broken/b.c4': "model {\n  service gone {\n    metadata {\n      k 'v'\n      k\n    }\n  }\n}\n",
};

let dir = '';
let sdk: LikeC4Mutator;
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'metadata-source-'));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(dir, dirname(file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  sdk = (await LikeC4Workspace.fromDirectory(dir)).bind();
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function read(...args: string[]) {
  let stdout = '', stderr = '';
  const code = await buildProgram({ stdout: { write: s => stdout += s }, stderr: { write: s => stderr += s } })
    .run(['get-metadata-source', '--dir', dir, ...args]);
  return { code, stdout, stderr };
}

// `db <-> api` also matches api -> db: the relationship selectors name the declaration by its position.
const calls = { file: 'model/main.c4', line: 10, column: 3 };
const owners: [string, MetadataOwner][] = [
  ['element', { element: 'api' }],
  ['elementExtend', { elementExtend: { fqn: 'api', file: 'ext/blocks.c4' } }],
  ['relationship', { relationship: { source: 'api', target: 'db', position: calls } }],
  ['relationshipExtend', { relationshipExtend: { source: 'api', target: 'db', file: 'ext/blocks.c4', position: calls } }],
  ['deploymentNode', { deploymentNode: 'east' }],
  ['deploymentExtend', { deploymentExtend: { node: 'east', file: 'ext/blocks.c4' } }],
  ['deploymentInstance', { deploymentInstance: 'west.inst' }],
  ['deploymentRelationship', { deploymentRelationship: { source: { id: 'east' }, target: { id: 'west' }, address: { file: 'model/main.c4', occurrence: 1 } } }],
];

describe('row 40: the result on every surface', () => {
  it.each(owners)('--json prints exactly the SDK result for %s', async (_, owner) => {
    const result = await read('--owner', JSON.stringify(owner), '--json');
    expect([result.code, result.stderr]).toEqual([0, '']);
    expect(JSON.parse(result.stdout)).toEqual(sdk.getMetadataSource(owner));
    expect(sdk.getMetadataSource(owner).blocks).not.toEqual([]);
  });

  it('names subjects, blocks and attributes in the text lines (review w2 finding 14)', async () => {
    const main = 'model/main.c4';
    const element = await read('--owner', '{"element":"api"}');
    // An owner with blocks prints no "No metadata blocks found" line: six lines and the final line break.
    expect(element.stdout.split('\n')).toHaveLength(7);
    expect(element.stdout).not.toContain('No metadata blocks found');
    expect(lines(element)).toEqual([
      { line: 'subject', name: 'element api', ...place(main, 'service api {', "['a', 'b'] }\n  }"), state: 'present', value: '{"owner":"it\'s","on":true,"e":"x"}' },
      { line: 'block', name: '1', ...place(main, 'metadata {\n      owner', 'on true\n    }'), state: 'read' },
      { line: 'attribute', name: 'owner #1', ...place(main, "owner 'it", "\\'s'"), state: 'text', value: '"it\'s"' },
      { line: 'attribute', name: 'on #1', ...place(main, 'on true'), state: 'boolean', value: 'true' },
      { line: 'block', name: '2', ...place(main, 'metadata { late', "['a', 'b'] }"), state: 'not read' },
      { line: 'attribute', name: 'late #1', ...place(main, "late ['a', 'b']"), state: 'array', value: '["a","b"]' },
    ]);
    const reverse = await read('--owner', '{"relationship":{"source":"db","target":"api"}}');
    expect(reverse.stdout.split('\n')).toHaveLength(3);
    expect(lines(reverse)).toEqual([{ line: 'subject', name: 'relationship db <-> api', ...place(main, 'db <-> api'), state: 'present', value: '{}' }]);
    expect(reverse.stdout.split('\n')[1]).toBe('No metadata blocks found');
    const extension = { relationshipExtend: { source: 'api', target: 'db', file: 'ext/blocks.c4', position: calls } };
    expect(lines(await read('--owner', JSON.stringify(extension)))).toEqual([
      { line: 'subject', name: 'relationship api -> db  [calls]  "T"', ...place(main, "api -[calls]-> db 'T' { metadata { r 'x' } }"), state: 'present',
        value: '{"r":"x","re":"x"}' },
      { line: 'block', name: '1', ...place('ext/blocks.c4', "metadata { re 'x' }"), state: 'read' },
      { line: 'attribute', name: 're #1', ...place('ext/blocks.c4', "re 'x'"), state: 'text', value: '"x"' },
    ]);
  });

  it('names an instance absent from the model and a deployment endpoint below an instance', async () => {
    const own = mkdtempSync(join(tmpdir(), 'metadata-source-subjects-'));
    try {
      const main = "model {\n  service app {\n    service worker\n  }\n}\ndeployment {\n  zone east\n  zone west {\n    inst = instanceOf app\n" +
        "    ghost = instanceOf missing { metadata { g 'x' } }\n  }\n  east -> west.inst.worker { metadata { w 'x' } }\n}\n";
      mkdirSync(join(own, 'model'));
      writeFileSync(join(own, 'spec.c4'), 'specification {\n  element service\n  deploymentNode zone\n}\n');
      writeFileSync(join(own, 'model/main.c4'), main);
      const readOwn = async (owner: MetadataOwner) => {
        let stdout = '', stderr = '';
        const code = await buildProgram({ stdout: { write: s => stdout += s }, stderr: { write: s => stderr += s } })
          .run(['get-metadata-source', '--dir', own, '--owner', JSON.stringify(owner)]);
        return { code, stdout, stderr };
      };
      expect(await readOwn({ deploymentInstance: 'west.ghost' })).toEqual({ code: 0, stderr: '', stdout:
        'subject deploymentInstance west.ghost  model/main.c4:10:5 (118-167)  absent  metadata {}\n' +
        'block 1  model/main.c4:10:34 (147-165)  read\n' +
        '  g #1  model/main.c4:10:45 (158-163)  text "x"\n' });
      expect(main.slice(118, 167)).toBe("ghost = instanceOf missing { metadata { g 'x' } }");
      expect(await readOwn({ deploymentRelationship: { source: { id: 'east' }, target: { id: 'west.inst', element: 'app.worker' } } })).toEqual({ code: 0, stderr: '', stdout:
        'subject deploymentRelationship east -> west.inst (app.worker)  model/main.c4:12:3 (174-221)  present  metadata {"w":"x"}\n' +
        'block 1  model/main.c4:12:30 (201-219)  read\n' +
        '  w #1  model/main.c4:12:41 (212-217)  text "x"\n' });
      expect(main.slice(174, 221)).toBe("east -> west.inst.worker { metadata { w 'x' } }");
    } finally {
      rmSync(own, { recursive: true, force: true });
    }
  });

  it('keeps an attribute recovered without a value', async () => {
    const broken = 'broken/b.c4';
    expect(lines(await read('--owner', '{"element":"gone"}'))).toEqual([
      { line: 'subject', name: 'element gone', ...place(broken, 'service gone {', '      k\n    }\n  }'), state: 'present', value: '{"k":"v"}' },
      { line: 'block', name: '1', ...place(broken, 'metadata {', '      k\n    }'), state: 'read' },
      { line: 'attribute', name: 'k #1', ...place(broken, "k 'v'"), state: 'text', value: '"v"' },
      { line: 'attribute', name: 'k #2', ...place(broken, 'k\n    }', 'k'), state: 'no value' },
    ]);
  });
});

/**
 * The place of a construct in the fixture: from the first `start` (at or
 * after `from`) to the end of the first `last` after it, as `file`, 1-based
 * line and column and the offsets.
 */
function place(file: string, start: string, last = start, from = 0) {
  const text = files[file]!;
  const offset = text.indexOf(start, from);
  const end = text.indexOf(last, offset) + last.length;
  if (offset < 0 || end < last.length) throw new Error(`fixture: ${JSON.stringify(start)} or ${JSON.stringify(last)} not found in ${file}`);
  const before = text.slice(0, offset);
  return { file, at: `${before.split('\n').length}:${offset - before.lastIndexOf('\n')}`, offset, end };
}

/** The fields of each printed line: its kind, name, place, state and value. */
function lines(result: { code: number; stdout: string; stderr: string }) {
  expect([result.code, result.stderr]).toEqual([0, '']);
  expect(result.stdout.endsWith('\n')).toBe(true);
  return result.stdout.slice(0, -1).split('\n').filter((line) => line !== 'No metadata blocks found').map((line) => {
    const subject = /^subject (.+?)  ([^ ]+):(\d+:\d+) \((\d+)-(\d+)\)  (present|absent)  metadata (.*)$/.exec(line);
    if (subject) return { line: 'subject', name: subject[1], file: subject[2], at: subject[3], offset: +subject[4]!, end: +subject[5]!, state: subject[6], value: subject[7] };
    const block = /^block (\d+)  ([^ ]+):(\d+:\d+) \((\d+)-(\d+)\)  (read|not read)$/.exec(line);
    if (block) return { line: 'block', name: block[1], file: block[2], at: block[3], offset: +block[4]!, end: +block[5]!, state: block[6] };
    const attribute = /^ {2}([^ ]+ #\d+)  ([^ ]+):(\d+:\d+) \((\d+)-(\d+)\)  (text|boolean|array|no value)(?: (.*))?$/.exec(line);
    if (!attribute) throw new Error(`unexpected line ${JSON.stringify(line)}`);
    return { line: 'attribute', name: attribute[1], file: attribute[2], at: attribute[3], offset: +attribute[4]!, end: +attribute[5]!, state: attribute[6],
      ...(attribute[7] !== undefined && { value: attribute[7] }) };
  });
}

describe('row 41: refusals of the read', () => {
  it('refuses malformed JSON on --owner, with exit code 1 and nothing on stdout', async () => {
    const result = await read('--owner', '{element');
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr.startsWith('Error: --owner: '), result.stderr).toBe(true);
    expect(result.stderr).toContain('"{element"');
  });

  it.each<[string, string, string, string | undefined]>([
    ['no key', '{}', 'owner', 'invalid-owner'],
    ['an empty scalar', '{"element":""}', 'owner.element', 'invalid-owner'],
    ['a nested shape', '{"relationship":{"source":"api"}}', 'owner.relationship.target', 'invalid-owner'],
    ['a reused shape check', '{"elementExtend":{"fqn":"api"}}', 'owner.elementExtend.file', undefined],
    ['an owner not found', '{"element":"nope"}', 'owner.element', 'owner-not-found'],
    ['an extension not found', '{"deploymentExtend":{"node":"west","file":"ext/blocks.c4"}}', 'owner.deploymentExtend.node', 'no-applicable-extend'],
    ['an ambiguous deployment relationship', '{"deploymentRelationship":{"source":{"id":"east"},"target":{"id":"west"}}}',
      'owner.deploymentRelationship.source', undefined],
  ])('refuses %s on the flag path of the SDK field and its reason, with exit code 1 and nothing on stdout (review w2 finding 14)', async (_, owner, field, reason) => {
    const result = await read('--owner', owner);
    expect([result.code, result.stdout]).toEqual([1, '']);
    const prefix = `Error: --${field}: ${reason === undefined ? '' : `[${reason}] `}`;
    expect(result.stderr.startsWith(prefix), result.stderr).toBe(true);
    if (reason === undefined) expect(result.stderr.slice(`Error: --${field}: `.length).startsWith('[')).toBe(false);
    let refusal: InvalidWriteError | undefined;
    try {
      sdk.getMetadataSource(JSON.parse(owner) as MetadataOwner);
    } catch (error) {
      refusal = error as InvalidWriteError;
    }
    expect(refusal?.field).toBe(field);
    // The detail is the SDK's.
    expect(result.stderr.slice(prefix.length).startsWith(refusal!.detail.split('\n')[0]!)).toBe(true);
  });

  it('refuses a malformed owner before the workspace is loaded', async () => {
    let stdout = '', stderr = '';
    const code = await buildProgram({ stdout: { write: s => stdout += s }, stderr: { write: s => stderr += s } })
      .run(['get-metadata-source', '--dir', join(tmpdir(), 'lc4m-metadata-source-nonexistent'), '--owner', '{}']);
    expect([code, stdout]).toEqual([1, '']);
    expect(stderr.startsWith('Error: --owner: [invalid-owner] '), stderr).toBe(true);
  });

  it('prints the SDK field under --owner', async () => {
    for (const owner of [{ element: 'nope' }, { relationship: { source: 'api' } }, { deploymentRelationship: { source: { id: 'east' }, target: { id: 'west' } } }]) {
      let field = '';
      try {
        sdk.getMetadataSource(owner as MetadataOwner);
      } catch (error) {
        field = (error as InvalidWriteError).field;
      }
      expect((await read('--owner', JSON.stringify(owner))).stderr).toMatch(new RegExp(`^Error: --${field.replaceAll('.', '\\.')}: `));
    }
  });
});

describe('row 42: the host separator in every file field of the owner', () => {
  const windows = (file: string) => file.replaceAll('/', '\\');
  it.each<[string, MetadataOwner, MetadataOwner]>([
    ['elementExtend.file', { elementExtend: { fqn: 'api', file: windows('ext/blocks.c4') } }, { elementExtend: { fqn: 'api', file: 'ext/blocks.c4' } }],
    ['relationship.position.file', { relationship: { source: 'api', target: 'db', position: { file: windows('model/main.c4'), line: 10, column: 3 } } },
      { relationship: { source: 'api', target: 'db', position: { file: 'model/main.c4', line: 10, column: 3 } } }],
    ['relationshipExtend.file and .position.file',
      { relationshipExtend: { source: 'api', target: 'db', file: windows('ext/blocks.c4'), position: { file: windows('model/main.c4'), line: 10, column: 3 } } },
      { relationshipExtend: { source: 'api', target: 'db', file: 'ext/blocks.c4', position: { file: 'model/main.c4', line: 10, column: 3 } } }],
    ['deploymentExtend.file', { deploymentExtend: { node: 'east', file: windows('ext/blocks.c4') } }, { deploymentExtend: { node: 'east', file: 'ext/blocks.c4' } }],
    ['deploymentRelationship.address.file',
      { deploymentRelationship: { source: { id: 'east' }, target: { id: 'west' }, address: { file: windows('model/main.c4'), occurrence: 1 } } },
      { deploymentRelationship: { source: { id: 'east' }, target: { id: 'west' }, address: { file: 'model/main.c4', occurrence: 1 } } }],
    ...([
      ['element', { element: 'api' }],
      ['deploymentNode', { deploymentNode: 'east' }],
      ['deploymentInstance', { deploymentInstance: 'west.inst' }],
      ['relationship without a position', { relationship: { source: 'api', target: 'db', matchKind: 'calls' } }],
      ['relationshipExtend without a position', { relationshipExtend: { source: 'api', target: 'db', file: 'ext/blocks.c4', matchKind: 'calls' } }],
    ] as const).map(([name, owner]) => [`an owner without a host-written file field: ${name}`, owner as MetadataOwner, owner as MetadataOwner] as [string, MetadataOwner, MetadataOwner]),
  ])('%s written with the host separator selects the body of the same owner written with /', async (_, hostOwner, owner) => {
    host.separator = '\\';
    const translated = await read('--owner', JSON.stringify(hostOwner), '--json');
    host.separator = '/';
    const plain = await read('--owner', JSON.stringify(owner), '--json');
    expect([translated.code, translated.stderr]).toEqual([0, '']);
    expect([plain.code, plain.stderr]).toEqual([0, '']);
    expect(JSON.parse(translated.stdout)).toEqual(JSON.parse(plain.stdout));
    expect(JSON.parse(plain.stdout)).toEqual(sdk.getMetadataSource(owner));
    expect(sdk.getMetadataSource(owner).blocks).not.toEqual([]);
  });
});
