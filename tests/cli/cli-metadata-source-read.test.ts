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

  it('names subjects, blocks and attributes in the text lines', async () => {
    expect(await read('--owner', '{"element":"api"}')).toEqual({ code: 0, stderr: '', stdout: [
      'subject element api  model/main.c4:2:3 (10-115)  present  metadata {"owner":"it\'s","on":true,"e":"x"}',
      'block 1  model/main.c4:3:5 (28-78)  read',
      '  owner #1  model/main.c4:4:7 (45-58)  text "it\'s"',
      '  on #1  model/main.c4:5:7 (65-72)  boolean true',
      'block 2  model/main.c4:7:5 (83-111)  not read',
      '  late #1  model/main.c4:7:16 (94-109)  array ["a","b"]',
      '',
    ].join('\n') });
    expect(await read('--owner', '{"relationship":{"source":"db","target":"api"}}')).toEqual({ code: 0, stderr: '', stdout: [
      'subject relationship db <-> api  model/main.c4:11:3 (178-188)  present  metadata {}',
      'No metadata blocks found',
      '',
    ].join('\n') });
    const extension = { relationshipExtend: { source: 'api', target: 'db', file: 'ext/blocks.c4', position: calls } };
    expect(await read('--owner', JSON.stringify(extension))).toEqual({ code: 0, stderr: '', stdout: [
      'subject relationship api -> db  [calls]  "T"  model/main.c4:10:3 (131-175)  present  metadata {"r":"x","re":"x"}',
      'block 1  ext/blocks.c4:3:34 (77-96)  read',
      '  re #1  ext/blocks.c4:3:45 (88-94)  text "x"',
      '',
    ].join('\n') });
  });

  it('keeps an attribute recovered without a value', async () => {
    expect(await read('--owner', '{"element":"gone"}')).toEqual({ code: 0, stderr: '', stdout: [
      'subject element gone  broken/b.c4:2:3 (10-69)  present  metadata {"k":"v"}',
      'block 1  broken/b.c4:3:5 (29-65)  read',
      '  k #1  broken/b.c4:4:7 (46-51)  text "v"',
      '  k #2  broken/b.c4:5:7 (58-59)  no value',
      '',
    ].join('\n') });
  });
});

describe('row 41: refusals of the read', () => {
  it.each<[string, string, string]>([
    ['malformed JSON', '{element', '--owner: expected a JSON value, got "{element"'],
    ['no key', '{}', '--owner: [invalid-owner] expected one of element, elementExtend, relationship, relationshipExtend, deploymentNode, deploymentExtend, deploymentInstance, deploymentRelationship'],
    ['an empty scalar', '{"element":""}', '--owner.element: [invalid-owner] expected a non-empty string'],
    ['a nested shape', '{"relationship":{"source":"api"}}', '--owner.relationship.target: [invalid-owner] required non-empty string is missing'],
    ['a reused shape check', '{"elementExtend":{"fqn":"api"}}', '--owner.elementExtend.file: expected a non-empty source file'],
    ['an owner not found', '{"element":"nope"}', "--owner.element: [owner-not-found] no local declaration of 'nope' in the loaded files"],
    ['an extension not found', '{"deploymentExtend":{"node":"west","file":"ext/blocks.c4"}}', '--owner.deploymentExtend.node: [no-applicable-extend] '],
    ['an ambiguous deployment relationship', '{"deploymentRelationship":{"source":{"id":"east"},"target":{"id":"west"}}}',
      "--owner.deploymentRelationship.source: 2 deployment relationships match from 'east' to 'west'"],
  ])('refuses %s on the flag path of the SDK field, with exit code 1 and nothing on stdout', async (_, owner, message) => {
    const result = await read('--owner', owner);
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.stderr.startsWith(`Error: ${message}`), result.stderr).toBe(true);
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
