/**
 * Refusals of the occurrence write `editMetadataOccurrence` (lc4m-15.79
 * ИНВ-8, SC-007): rows 49–53 and 55 of the test plan.
 *
 * One table of inputs gives each refusal's field, class and reason in the
 * stated validation order — shape, key and value, owner selection, write
 * checks, address, representability — with combined faults where the first
 * failing step wins.  The same table runs through the SDK, the command
 * `edit-metadata-occurrence` and `apply`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { MutationsFileError, parseMutationsFile } from '../../src/mutations-file.js';
import {
  AuthoredExtendError,
  DeploymentRelationshipAmbiguityError,
  InvalidWriteError,
  LikeC4Mutator,
  LikeC4Workspace,
  MetadataOccurrenceError,
  type MetadataOccurrenceEdit,
  type MetadataOwner,
} from '../../src/index.js';

const SLOW = { timeout: 120_000 };

const spec = 'specification {\n  element service\n  deploymentNode zone\n}\n';
/** Each file carries a library icon whose address revision shows whether the file was written. */
const files: Record<string, string> = {
  'spec.c4': spec + 'likec4lib { icons { tech:spec-rev } }\n',
  'model.c4': "model {\n  service api {\n    metadata {\n      a 'x'\n      a 'y'\n      on true\n      t 'x'\n      list ['p', 'q']\n    }\n" +
    "    metadata { late 'l' }\n  }\n  service db\n  api -> db\n}\nlikec4lib { icons { tech:model-rev } }\n",
  'ext.c4': "model {\n  extend api {\n    metadata { e 'x' }\n  }\n}\n",
  'deploy.c4': "deployment {\n  zone prod {\n    inst = instanceOf api\n  }\n  zone east\n  east -> prod\n  east -> prod 'two'\n}\n",
  'broken/b.c4': "model {\n  extend db {\n    metadata { b 'x' }\n  }\n  service bad {\n    metadata { k 'v' }\n    title\n  }\n}\n",
};

const api = { element: 'api' };
const setA = { action: 'set', block: 1, key: 'a', occurrence: 1, value: 'v' } as const;
const insertA = { action: 'insert', block: 1, key: 'a', value: 'v' } as const;
const badText = { md: 'x', txt: 'y' };

type ErrorClass = typeof MetadataOccurrenceError | typeof InvalidWriteError | typeof AuthoredExtendError | typeof DeploymentRelationshipAmbiguityError;

interface Refusal {
  label: string;
  owner: unknown;
  edit: unknown;
  field: string;
  /** The exact class of the refusal */
  type: ErrorClass;
  reason?: string;
  /** The kinds of the related constructs, in order; omitted: none */
  related?: string[];
}

const refusal = (label: string, owner: unknown, edit: unknown, field: string, type: ErrorClass, reason?: string, related?: string[]): Refusal =>
  ({ label, owner, edit, field, type, reason, related });
const blockKinds = ['metadata-block', 'metadata-block'];

const STEP_1: Refusal[] = [
  refusal('owner not an object', 'api', setA, 'owner', MetadataOccurrenceError, 'invalid-owner'),
  refusal('owner without a key', {}, setA, 'owner', MetadataOccurrenceError, 'invalid-owner'),
  refusal('owner with two keys', { element: 'api', deploymentNode: 'prod' }, setA, 'owner', MetadataOccurrenceError, 'invalid-owner'),
  refusal('owner with an unknown key', { node: 'x' }, setA, 'owner', MetadataOccurrenceError, 'invalid-owner'),
  refusal('owner null', null, setA, 'owner', MetadataOccurrenceError, 'invalid-owner'),
  refusal('a relationship selector that is no object', { relationship: 'api' }, setA, 'owner.relationship', MetadataOccurrenceError, 'invalid-owner'),
  refusal('an empty scalar selector', { element: '' }, setA, 'owner.element', MetadataOccurrenceError, 'invalid-owner'),
  refusal('a scalar selector that is no string', { deploymentInstance: 5 }, setA, 'owner.deploymentInstance', MetadataOccurrenceError, 'invalid-owner'),
  refusal('an extension selector given as a string: the reused form', { elementExtend: 'api' }, setA, 'owner.elementExtend.file', InvalidWriteError),
  refusal('a malformed nested extension address: the reused form', { elementExtend: { fqn: 'api', file: 'ext.c4', occurrence: 0 } }, setA,
    'owner.elementExtend.occurrence', InvalidWriteError),
  refusal('a malformed deployment endpoint: the reused form', { deploymentRelationship: { source: 'east', target: { id: 'prod' } } }, setA,
    'owner.deploymentRelationship.source', InvalidWriteError),
  refusal('a simple relationship selector without its target (D7)', { relationship: { source: 'api' } }, setA,
    'owner.relationship.target', MetadataOccurrenceError, 'invalid-owner'),
  refusal('edit not an object', api, 'x', 'edit', MetadataOccurrenceError, 'invalid-edit'),
  refusal('edit null', api, null, 'edit', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a missing action', api, { block: 1, key: 'a', value: 'v' }, 'edit.action', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a remove without its key', api, { action: 'remove', block: 1 }, 'edit.key', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a value null', api, { ...setA, value: null }, 'edit.value', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a value object with an unknown field', api, { ...setA, value: { foo: 'x' } }, 'edit.value', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a Markdown input that is no string', api, { ...setA, value: { md: 5 } }, 'edit.value', MetadataOccurrenceError, 'invalid-edit'),
  refusal('an unknown edit field', api, { ...setA, foo: 1 }, 'edit.foo', MetadataOccurrenceError, 'invalid-edit'),
  refusal('occurrence for insert', api, { ...insertA, occurrence: 1 }, 'edit.occurrence', MetadataOccurrenceError, 'invalid-edit'),
  refusal('value for remove', api, { action: 'remove', block: 1, key: 'a', value: 'v' }, 'edit.value', MetadataOccurrenceError, 'invalid-edit'),
  refusal('grouping for remove', api, { action: 'remove', block: 1, key: 'a', grouping: 'array' }, 'edit.grouping', MetadataOccurrenceError, 'invalid-edit'),
  refusal('position outside insert', api, { ...setA, position: { before: { key: 'a', occurrence: 1 } } }, 'edit.position', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a missing key', api, { action: 'set', block: 1, value: 'v' }, 'edit.key', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a missing value', api, { action: 'set', block: 1, key: 'a' }, 'edit.value', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a key of the wrong type', api, { ...setA, key: 5 }, 'edit.key', MetadataOccurrenceError, 'invalid-edit'),
  refusal('an empty list of values', api, { ...setA, value: [] }, 'edit.value', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a value of the wrong type', api, { ...setA, value: 5 }, 'edit.value', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a list item of the wrong type', api, { ...setA, value: ['x', 5] }, 'edit.value[1]', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a text input with md and txt: no text input shape', api, { ...setA, value: badText }, 'edit.value', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a list item with md and txt: no text input shape', api, { ...setA, value: ['x', badText], grouping: 'repeat' }, 'edit.value[1]',
    MetadataOccurrenceError, 'invalid-edit'),
  refusal('an unknown action', api, { ...setA, action: 'nope' }, 'edit.action', MetadataOccurrenceError, 'invalid-edit'),
  refusal('an unknown grouping', api, { ...setA, grouping: 'x' }, 'edit.grouping', MetadataOccurrenceError, 'invalid-edit'),
  refusal('block 0', api, { ...setA, block: 0 }, 'edit.block', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a fractional block', api, { ...setA, block: 1.5 }, 'edit.block', MetadataOccurrenceError, 'invalid-edit'),
  refusal('occurrence 0', api, { ...setA, occurrence: 0 }, 'edit.occurrence', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a position with neither side', api, { ...insertA, position: {} }, 'edit.position', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a position that is no object', api, { ...insertA, position: 'x' }, 'edit.position', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a position with an unknown field', api, { ...insertA, position: { before: { key: 'a', occurrence: 1 }, foo: 1 } }, 'edit.position.foo',
    MetadataOccurrenceError, 'invalid-edit'),
  refusal('an anchor that is no object', api, { ...insertA, position: { before: 'x' } }, 'edit.position.before', MetadataOccurrenceError, 'invalid-edit'),
  refusal('an anchor with an unknown field', api, { ...insertA, position: { before: { key: 'a', occurrence: 1, foo: 1 } } }, 'edit.position.before.foo',
    MetadataOccurrenceError, 'invalid-edit'),
  refusal('an anchor without its key', api, { ...insertA, position: { before: { occurrence: 1 } } }, 'edit.position.before.key',
    MetadataOccurrenceError, 'invalid-edit'),
  refusal('an anchor key that is no string', api, { ...insertA, position: { before: { key: 5, occurrence: 1 } } }, 'edit.position.before.key',
    MetadataOccurrenceError, 'invalid-edit'),
  refusal('an anchor without its occurrence', api, { ...insertA, position: { before: { key: 'a' } } }, 'edit.position.before.occurrence',
    MetadataOccurrenceError, 'invalid-edit'),
  refusal('a position with both sides', api, { ...insertA, position: { before: { key: 'a', occurrence: 1 }, after: { key: 'a', occurrence: 1 } } },
    'edit.position', MetadataOccurrenceError, 'invalid-edit'),
  refusal('an anchor key that is no LikeC4 id', api, { ...insertA, position: { before: { key: 'bad key', occurrence: 1 } } },
    'edit.position.before.key', MetadataOccurrenceError, 'invalid-edit'),
  refusal('an anchor occurrence 0', api, { ...insertA, position: { after: { key: 'a', occurrence: 0 } } },
    'edit.position.after.occurrence', MetadataOccurrenceError, 'invalid-edit'),
];

const STEP_2: Refusal[] = [
  refusal('a key that is no LikeC4 id', api, { ...setA, key: 'bad-key!' }, 'edit.key', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a well-shaped txt that cannot be written: a line break in ordinary text', api, { ...setA, value: { txt: 'a\nb' } }, 'edit.value',
    MetadataOccurrenceError, 'invalid-edit'),
  refusal('a well-shaped list item that cannot be written', api, { ...setA, value: ['x', { txt: 'a\nb' }], grouping: 'repeat' }, 'edit.value[1]',
    MetadataOccurrenceError, 'invalid-edit'),
  refusal('a list of blank texts', api, { ...setA, value: ['', ' '], grouping: 'repeat' }, 'edit.value', MetadataOccurrenceError, 'invalid-edit'),
  refusal('one blank text', api, { ...setA, value: '  ' }, 'edit.value', MetadataOccurrenceError, 'invalid-edit'),
];

const STEPS_3_TO_5: Refusal[] = [
  refusal('an element absent from the loaded files', { element: 'zzz' }, setA, 'owner.element', MetadataOccurrenceError, 'owner-not-found'),
  refusal('no extension of the element in the file: the selector refusal', { elementExtend: { fqn: 'api', file: 'model.c4' } }, setA,
    'owner.elementExtend.fqn', AuthoredExtendError, 'no-applicable-extend'),
  refusal('an extension in a file with syntax errors', { elementExtend: { fqn: 'db', file: 'broken/b.c4' } }, setA,
    'owner.elementExtend.file', AuthoredExtendError, 'unusable-extend-file', ['syntax-diagnostic']),
  refusal('a declaration in a file with syntax errors', { element: 'bad' }, { ...setA, key: 'k' }, 'owner', MetadataOccurrenceError, 'unusable-file', ['syntax-diagnostic']),
  refusal('a block number past the blocks', api, { ...setA, block: 3 }, 'edit.block', MetadataOccurrenceError, 'block-out-of-range', blockKinds),
  refusal('a block number past the one block of an extension', { elementExtend: { fqn: 'api', file: 'ext.c4' } }, { ...setA, key: 'e', block: 2 }, 'edit.block',
    MetadataOccurrenceError, 'block-out-of-range', ['metadata-block']),
  refusal('a deployment extension absent from its file: the selector refusal', { deploymentExtend: { node: 'prod', file: 'deploy.c4' } }, setA,
    'owner.deploymentExtend.node', AuthoredExtendError, 'no-applicable-extend'),
  refusal('an instance without its own block', { deploymentInstance: 'prod.inst' }, setA, 'edit.block', MetadataOccurrenceError, 'block-out-of-range', []),
  refusal('set of a key absent in the block', api, { ...setA, key: 'zz' }, 'edit.key', MetadataOccurrenceError, 'key-not-found'),
  refusal('remove of a key absent in the block', api, { action: 'remove', block: 1, key: 'zz' }, 'edit.key', MetadataOccurrenceError, 'key-not-found'),
  refusal('an occurrence past the occurrences', api, { ...setA, occurrence: 3 }, 'edit.occurrence', MetadataOccurrenceError, 'occurrence-out-of-range',
    ['metadata-attribute', 'metadata-attribute']),
  refusal('an absent anchor', api, { ...insertA, position: { after: { key: 'zz', occurrence: 1 } } }, 'edit.position', MetadataOccurrenceError,
    'position-not-found', Array(5).fill('metadata-attribute')),
];

const STEP_6: Refusal[] = [
  refusal('several occurrences under preserve without a number', api, { action: 'set', block: 1, key: 'a', value: 'v' }, 'edit.grouping',
    MetadataOccurrenceError, 'grouping-required'),
  refusal('a Boolean under array', api, { ...setA, value: true, grouping: 'array' }, 'edit.value', MetadataOccurrenceError, 'not-representable'),
  refusal('a Boolean in a preserve array slot', api, { action: 'set', block: 1, key: 'list', value: true }, 'edit.value', MetadataOccurrenceError, 'not-representable'),
  refusal('text in a Boolean slot', api, { action: 'set', block: 1, key: 'on', value: 'x' }, 'edit.value', MetadataOccurrenceError, 'not-representable'),
  refusal('a list in a Boolean slot', api, { action: 'set', block: 1, key: 'on', value: ['x'] }, 'edit.value', MetadataOccurrenceError, 'not-representable'),
  refusal('a Boolean in a text slot', api, { action: 'set', block: 1, key: 't', value: true }, 'edit.value', MetadataOccurrenceError, 'not-representable'),
  refusal('a list in a text slot', api, { action: 'set', block: 1, key: 't', value: ['x'] }, 'edit.value', MetadataOccurrenceError, 'not-representable'),
  refusal('a Boolean first in a list under array', api, { ...setA, value: [true, 'x'], grouping: 'array' }, 'edit.value[0]', MetadataOccurrenceError, 'not-representable'),
  refusal('Booleans in a list under array: the first one', api, { ...setA, value: ['x', true, false], grouping: 'array' }, 'edit.value[1]',
    MetadataOccurrenceError, 'not-representable'),
  refusal('a Boolean in a list for a preserve array slot', api, { action: 'set', block: 1, key: 'list', value: ['x', true] }, 'edit.value[1]',
    MetadataOccurrenceError, 'not-representable'),
  refusal('a Boolean in a list inserted under preserve', api, { action: 'insert', block: 1, key: 'n', value: ['x', true] }, 'edit.value[1]',
    MetadataOccurrenceError, 'not-representable'),
  refusal('blank text under repeat next to other text: the first one', api, { ...setA, value: ['x', '', ' '], grouping: 'repeat' }, 'edit.value[1]',
    MetadataOccurrenceError, 'not-representable'),
];

const relationship = { source: 'api', target: 'db' };

/** Combined faults: the first failing step wins (row 52). */
const COMBINED: Refusal[] = [
  refusal('an element extension with an fqn that is no reference and an invalid edit: the selector shape, step 1', { elementExtend: { fqn: 'bad fqn', file: 'ext.c4' } }, 'x',
    'owner.elementExtend.fqn', InvalidWriteError),
  refusal('a relationship extension without its file and an invalid edit: step 1', { relationshipExtend: relationship }, 'x', 'owner.relationshipExtend.file', InvalidWriteError),
  refusal('a deployment extension without its file and an invalid edit: step 1', { deploymentExtend: { node: 'prod' } }, 'x', 'owner.deploymentExtend.file', InvalidWriteError),
  refusal('a deployment extension with a node that is no reference and an invalid edit: step 1', { deploymentExtend: { node: 'bad node', file: 'deploy.c4' } }, 'x',
    'owner.deploymentExtend.node', InvalidWriteError),
  refusal('a relationship selector with an empty source and an invalid edit: the owner first', { relationship: { ...relationship, source: '' } }, 'x',
    'owner.relationship.source', MetadataOccurrenceError, 'invalid-owner'),
  refusal('a match kind that is no string and an invalid edit: the owner first', { relationship: { ...relationship, matchKind: 5 } }, 'x',
    'owner.relationship.matchKind', MetadataOccurrenceError, 'invalid-owner'),
  refusal('a match kind and title as strings and an invalid edit: the edit', { relationship: { ...relationship, matchKind: 'k', matchTitle: 't' } }, 'x',
    'edit', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a match direction that is no Boolean and an invalid edit: the owner first', { relationship: { ...relationship, matchBidirectional: 'yes' } }, 'x',
    'owner.relationship.matchBidirectional', MetadataOccurrenceError, 'invalid-owner'),
  refusal('a match direction false and an invalid edit: the edit', { relationship: { ...relationship, matchBidirectional: false } }, 'x',
    'edit', MetadataOccurrenceError, 'invalid-edit'),
  refusal('a position on line 0 and an invalid edit: the owner first', { relationship: { ...relationship, position: { file: 'model.c4', line: 0, column: 1 } } }, 'x',
    'owner.relationship.position.line', MetadataOccurrenceError, 'invalid-owner'),
  refusal('a malformed nested selector and invalid text: step 1', { elementExtend: { fqn: 'api', file: 'ext.c4', occurrence: 0 } },
    { ...setA, value: badText }, 'owner.elementExtend.occurrence', InvalidWriteError),
  refusal('all blank text and an absent owner: step 2 before selection', { element: 'zzz' }, { ...setA, value: ['', ''], grouping: 'array' },
    'edit.value', MetadataOccurrenceError, 'invalid-edit'),
  refusal('well-shaped text that cannot be written and an absent owner: step 2 before selection', { element: 'zzz' },
    { ...setA, value: { txt: 'a\nb' } }, 'edit.value', MetadataOccurrenceError, 'invalid-edit'),
  refusal('well-shaped text that cannot be written and an unknown edit field: step 1 first', api,
    { ...setA, value: { txt: 'a\nb' }, foo: 1 }, 'edit.foo', MetadataOccurrenceError, 'invalid-edit'),
  refusal("repeat ['', false]: step 6, not step 2", api, { ...setA, value: ['', false], grouping: 'repeat' }, 'edit.value[0]',
    MetadataOccurrenceError, 'not-representable'),
  refusal('array [false] in an absent block: step 5 before step 6', api, { ...setA, value: [false], grouping: 'array', block: 7 }, 'edit.block',
    MetadataOccurrenceError, 'block-out-of-range', blockKinds),
  refusal('occurrence 0 of an absent key: step 1', api, { ...setA, key: 'zz', occurrence: 0 }, 'edit.occurrence', MetadataOccurrenceError, 'invalid-edit'),
  refusal('occurrence 5 of an absent key: the key first', api, { ...setA, key: 'zz', occurrence: 5 }, 'edit.key', MetadataOccurrenceError, 'key-not-found'),
  refusal('syntax errors and an absent block: step 4 before step 5', { element: 'bad' }, { ...setA, key: 'k', block: 4 }, 'owner',
    MetadataOccurrenceError, 'unusable-file', ['syntax-diagnostic']),
  refusal('an ambiguous deployment relationship and an absent block: the selection', { deploymentRelationship: { source: { id: 'east' }, target: { id: 'prod' } } },
    { ...setA, block: 9 }, 'owner.deploymentRelationship.source', DeploymentRelationshipAmbiguityError),
];

const TABLE = [...STEP_1, ...STEP_2, ...STEPS_3_TO_5, ...STEP_6, ...COMBINED];

function caught(run: () => unknown): InvalidWriteError {
  try {
    run();
  } catch (error) {
    if (error instanceof InvalidWriteError) return error;
    throw error;
  }
  throw new Error('expected a refusal');
}

/** What a mutator shows of its state: the sources, their revisions and the reads of the owner. */
function state(m: LikeC4Mutator) {
  return {
    sources: m.serialize(),
    revisions: m.listLibraryIcons({ kind: 'custom' }).map((icon) => icon.kind === 'custom' && [icon.file, icon.address.revision]),
    read: m.getMetadataSource(api),
    element: m.getElement('api'),
  };
}

function sdkRefusal(r: Refusal): InvalidWriteError {
  const m = LikeC4Mutator.fromFiles(files);
  const before = state(m);
  const error = caught(() => m.editMetadataOccurrence(r.owner as MetadataOwner, r.edit as MetadataOccurrenceEdit));
  expect(state(m)).toEqual(before);
  return error;
}

describe('rows 49–52: each refusal has its field, class and reason, in the order of the validation steps', () => {
  it.each(TABLE.map((r) => [r.label, r] as const))('%s', (_, r) => {
    const error = sdkRefusal(r);
    expect(error.constructor).toBe(r.type);
    expect(error.field).toBe(r.field);
    if (r.reason !== undefined) expect((error as MetadataOccurrenceError | AuthoredExtendError).reason).toBe(r.reason);
    if (r.related !== undefined) expect((error.related ?? []).map((related) => related.construct)).toEqual(r.related);
  });

  it.each(TABLE.filter((r) => r.field.startsWith('owner.') && r.type === InvalidWriteError || r.label === 'owner null').map((r) => [r.label, r] as const))(
    'the refusal carries the name, message and stack its class builds: %s', (_, r) => {
      const error = sdkRefusal(r);
      expect(error.name).toBe(r.type.name);
      expect(error.message).toBe(`Invalid ${error.field}: ${error.detail}`);
      expect(error.stack!.startsWith(`${error.name}: ${error.message}\n`), error.stack).toBe(true);
      // As the class's constructor builds it: field and detail own enumerable keys, message and stack not.
      expect(Object.keys(error)).toEqual(expect.arrayContaining(['field', 'detail', 'name']));
      expect(Object.keys(error)).not.toContain('message');
      expect(Object.keys(error)).not.toContain('stack');
      expect(JSON.parse(JSON.stringify(error))).toEqual({ field: error.field, detail: error.detail, name: error.name, ...('reason' in error && { reason: error.reason }) });
      for (const key of ['field', 'message', 'stack'] as const) {
        const own = Object.getOwnPropertyDescriptor(error, key)!;
        expect([own.enumerable, own.configurable], key).toEqual([key === 'field', true]);
      }
      const writable = error as { field: string; message: string };
      writable.field = 'x';
      writable.message = 'x';
      expect([error.field, error.message]).toEqual(['x', 'x']);
    });

  it('the related constructs name the candidates where they are written', () => {
    const block = sdkRefusal(TABLE.find((r) => r.label === 'a block number past the blocks')!);
    expect(block.related!.map(({ file, line, column }) => `${file}:${line}:${column}`)).toEqual(['model.c4:3:5', 'model.c4:10:5']);
    const occurrence = sdkRefusal(TABLE.find((r) => r.label === 'an occurrence past the occurrences')!);
    expect(occurrence.related!.map(({ file, line, column }) => `${file}:${line}:${column}`)).toEqual(['model.c4:4:7', 'model.c4:5:7']);
    const extension = sdkRefusal(TABLE.find((r) => r.label === 'a block number past the one block of an extension')!);
    expect(extension.related!.map(({ file, line, column }) => `${file}:${line}:${column}`)).toEqual(['ext.c4:3:5']);
    const syntax = sdkRefusal(TABLE.find((r) => r.label === 'a declaration in a file with syntax errors')!);
    expect(syntax.related!.map(({ file, line }) => `${file}:${line}`)).toEqual(['broken/b.c4:8']);
    const ambiguous = sdkRefusal(COMBINED.at(-1)!) as DeploymentRelationshipAmbiguityError;
    expect(ambiguous.candidates.map(({ address }) => address)).toEqual([{ file: 'deploy.c4', occurrence: 1 }, { file: 'deploy.c4', occurrence: 2 }]);
  });

  it('a block on the first line of a file is related at line 1, its column 1-based', () => {
    const m = LikeC4Mutator.fromFiles({ 'spec.c4': spec, 'one.c4': "model { service api { metadata { a 'x' } } }\n" });
    const error = caught(() => m.editMetadataOccurrence(api, { ...setA, block: 2 }));
    expect(error).toMatchObject({ field: 'edit.block', reason: 'block-out-of-range' });
    expect(error.related!.map(({ file, line, column }) => [file, line, column])).toEqual([['one.c4', 1, 23]]);
  });

  it('a syntax error at the end of a file without a final line break is related after its last character, printed once on both channels', SLOW, async () => {
    const sources = { 'spec.c4': spec, 'model.c4': 'model {\n  service api\n  service db\n}\n', 'broken/e.c4': "model {\n  extend db {\n    metadata { b 'x' }" };
    const owner = { elementExtend: { fqn: 'db', file: 'broken/e.c4' } };
    const edit = { ...setA, key: 'b' };
    const m = LikeC4Mutator.fromFiles(sources);
    const error = caught(() => m.editMetadataOccurrence(owner, edit));
    expect(error).toMatchObject({ field: 'owner.elementExtend.file', reason: 'unusable-extend-file' });
    expect(error.related).toEqual([{ file: 'broken/e.c4', line: 3, column: 23, construct: 'syntax-diagnostic' }]);
    for (const [printed, path] of [
      [await command(owner, edit, sources), '--owner.elementExtend.file'],
      [await apply([{ op: 'editMetadataOccurrence', owner, edit }], sources), 'mutations[0].owner.elementExtend.file'],
    ] as const) {
      expectRefusalLine(printed, path, 'unusable-extend-file');
      expect(printed.stderr.split('\n').slice(1)).toEqual(['  broken/e.c4:3:23', '']);
      expect(printed.files).toEqual(sources);
    }
  });

  it("repeat [false, 'x'] is accepted and writes a Boolean and text", () => {
    const m = LikeC4Mutator.fromFiles(files);
    m.editMetadataOccurrence(api, { action: 'set', block: 1, key: 't', value: [false, 'x'], grouping: 'repeat' });
    expect(m.serialize()['model.c4']).toBe(files['model.c4']!.replace("      t 'x'\n", "      t false\n      t 'x'\n"));
  });

  it('a deployment extension in a file not loaded: the selector refusal on its file', () => {
    // Not in the table: the detail lists the loaded files in load order, which the channels take from the directory.
    const error = sdkRefusal(refusal('', { deploymentExtend: { node: 'prod', file: 'nope.c4' } }, setA, 'owner.deploymentExtend.file', InvalidWriteError));
    expect(error.constructor).toBe(InvalidWriteError);
    expect(error.field).toBe('owner.deploymentExtend.file');
  });

  it('a read-only body and an absent block: the write check (step 4) before the address (step 5)', async () => {
    const shared = {
      'shared/s.c4': spec + "model {\n  service api {\n    metadata { k 'ro' }\n  }\n}\n",
      'app/a.c4': 'model {\n}\n',
    };
    const m = (await LikeC4Workspace.fromFiles({
      rootName: 'workspace', files: shared, configs: { 'app/likec4.config.json': JSON.stringify({ name: 'app', include: { paths: ['../shared'] } }) },
    })).bind('app');
    const sources = m.serialize();
    const error = caught(() => m.editMetadataOccurrence(api, { action: 'set', block: 9, key: 'k', value: 'w' }));
    expect(error.constructor).toBe(InvalidWriteError);
    expect(error.field).toBe('owner.element');
    expect(m.serialize()).toEqual(sources);
  });
});

describe('a hole in a sparse list of values is a missing value: step 1 (review w2 finding 8)', () => {
  // A list of length 2 with only index 1 set.
  const sparse: unknown[] = [];
  sparse[1] = 'x';
  it.each<[string, unknown]>([
    ['an existing owner', api],
    ['a missing owner: step 1 comes before the owner is looked up', { element: 'zzz' }],
  ])('%s', (_, owner) => {
    expect([sparse.length, 0 in sparse]).toEqual([2, false]);
    for (const edit of [{ ...setA, value: sparse }, { ...insertA, value: sparse }]) {
      const error = sdkRefusal({ label: '', owner, edit, field: 'edit.value[0]', type: MetadataOccurrenceError });
      expect(error.constructor).toBe(MetadataOccurrenceError);
      expect((error as MetadataOccurrenceError).reason).toBe('invalid-edit');
      expect(error.field).toBe('edit.value[0]');
    }
  });
});

describe('row 53: a refusal changes nothing, and the next write works', () => {
  it.each([
    ['step 1', STEP_1[0]!], ['step 2', STEP_2[0]!], ['step 3', STEPS_3_TO_5[0]!], ['step 4', STEPS_3_TO_5[3]!],
    ['step 5', STEPS_3_TO_5[4]!], ['step 6', STEP_6[1]!],
  ] as const)('%s', (_, r) => {
    const m = LikeC4Mutator.fromFiles(files);
    const before = state(m);
    caught(() => m.editMetadataOccurrence(r.owner as MetadataOwner, r.edit as MetadataOccurrenceEdit));
    expect(state(m)).toEqual(before);
    const result = m.editMetadataOccurrence(api, { action: 'set', block: 1, key: 'a', occurrence: 2, value: 'z' });
    expect(result.changedFiles).toEqual(['model.c4']);
    expect(m.serialize()['model.c4']).toBe(files['model.c4']!.replace("a 'y'", "a 'z'"));
    expect(state(m).revisions).not.toEqual(before.revisions);
  });
});

// ---------------------------------------------------------------------------
// Row 55: the same table through the command and apply
// ---------------------------------------------------------------------------

interface Run { code: number; stdout: string; stderr: string; files: Record<string, string> }

/** The temporary directories of the channel runs, removed after each test. */
const temporary: string[] = [];
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function temporaryDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temporary.push(dir);
  return dir;
}

function workspaceDir(sources: Record<string, string>): string {
  const dir = temporaryDir('likec4-mutator-occurrence-errors-');
  for (const [name, text] of Object.entries(sources)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), text, 'utf-8');
  }
  return dir;
}

/** A run of the program over a directory holding `sources`, and every one of those files afterwards. */
async function run(args: (dir: string) => string[], sources: Record<string, string> = files): Promise<Run> {
  const dir = workspaceDir(sources);
  let stdout = '';
  let stderr = '';
  const program = buildProgram({ stdout: { write: (s: string) => (stdout += s) }, stderr: { write: (s: string) => (stderr += s) } });
  const code = await program.run(args(dir));
  return { code, stdout, stderr, files: Object.fromEntries(Object.keys(sources).map((name) => [name, readFileSync(join(dir, name), 'utf-8')])) };
}

const command = (owner: unknown, edit: unknown, sources?: Record<string, string>, extra: string[] = []) =>
  run((dir) => ['edit-metadata-occurrence', '--dir', dir, ...extra, '--owner', JSON.stringify(owner), '--edit', JSON.stringify(edit)], sources);

function apply(mutations: unknown[], sources?: Record<string, string>, extra: string[] = []): Promise<Run> {
  const batch = join(temporaryDir('likec4-mutator-occurrence-batch-'), 'mutations.json');
  writeFileSync(batch, JSON.stringify({ mutations }), 'utf-8');
  return run((dir) => ['apply', '--dir', dir, ...extra, '--mutations', batch, '--in-place'], sources);
}

/** The detail the channels print: `[reason]` for a refusal with one, then each related location the detail does not name. */
function printedDetail(error: InvalidWriteError): string {
  const reason = (error as { reason?: string }).reason;
  const locations = (error.related ?? []).map(({ file, line, column }) => `${file}:${line}:${column}`)
    .filter((location) => !error.detail.includes(location));
  return [`${reason === undefined ? '' : `[${reason}] `}${error.detail}`, ...locations.map((location) => `  ${location}`)].join('\n');
}

/** The first printed line starts with the channel's field path and, for a refusal with a reason, `[reason]`; then the detail. */
function expectRefusalLine(printed: Run, path: string, reason: string | undefined): void {
  expect(printed.code).toBe(1);
  expect(printed.stdout).toBe('');
  const prefix = `Error: ${path}: ${reason === undefined ? '' : `[${reason}] `}`;
  expect(printed.stderr.startsWith(prefix), printed.stderr).toBe(true);
  expect(printed.stderr.length).toBeGreaterThan(prefix.length + 1);
  if (reason === undefined) expect(printed.stderr.slice('Error: '.length + path.length + 2).startsWith('[')).toBe(false);
}

describe('row 55: the command and apply refuse each input of the table as the SDK does', SLOW, () => {
  it.each(TABLE.map((r) => [r.label, r] as const))('the command: %s', async (_, r) => {
    const viaCommand = await command(r.owner, r.edit);
    expectRefusalLine(viaCommand, `--${r.field}`, r.reason);
    expect(viaCommand.files).toEqual(files);
    expect(viaCommand.stderr).toBe(`Error: --${r.field}: ${printedDetail(sdkRefusal(r))}\n`);
  });

  it.each(TABLE.map((r) => [r.label, r] as const))('apply: %s', async (_, r) => {
    const viaApply = await apply([{ op: 'editMetadataOccurrence', owner: r.owner, edit: r.edit }]);
    expectRefusalLine(viaApply, `mutations[0].${r.field}`, r.reason);
    expect(viaApply.files).toEqual(files);
    expect(viaApply.stderr).toBe(`Error: mutations[0].${r.field}: ${printedDetail(sdkRefusal(r))}\n`);
  });

  it.each([
    ['a block number past the blocks', 'edit.block', 'block-out-of-range', ['model.c4:3:5', 'model.c4:10:5']],
    ['an occurrence past the occurrences', 'edit.occurrence', 'occurrence-out-of-range', ['model.c4:4:7', 'model.c4:5:7']],
  ] as const)('%s: each place on a line of its own after the detail, on both channels (review w2 finding 14)', async (label, field, reason, places) => {
    const r = TABLE.find((entry) => entry.label === label)!;
    for (const [printed, path] of [
      [await command(r.owner, r.edit), `--${field}`],
      [await apply([{ op: 'editMetadataOccurrence', owner: r.owner, edit: r.edit }]), `mutations[0].${field}`],
    ] as const) {
      expectRefusalLine(printed, path, reason);
      const lines = printed.stderr.split('\n');
      expect(lines.slice(1)).toEqual([...places.map((place) => `  ${place}`), '']);
      for (const place of places) expect(lines[0]).not.toContain(place);
      expect(printed.files).toEqual(files);
    }
  });

  it('a read-only body and an absent block: the write check (step 4) on both channels, nothing written (review w2 finding 11)', async () => {
    const sources = {
      'shared/s.c4': spec + "model {\n  service api {\n    metadata { k 'ro' }\n  }\n}\n",
      'app/a.c4': 'model {\n}\n',
      'app/likec4.config.json': JSON.stringify({ name: 'app', include: { paths: ['../shared'] } }),
    };
    const edit = { action: 'set', block: 9, key: 'k', value: 'w' };
    const { 'app/likec4.config.json': config, ...modelFiles } = sources;
    const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: modelFiles, configs: { 'app/likec4.config.json': config } })).bind('app');
    const sdk = caught(() => m.editMetadataOccurrence(api, edit as MetadataOccurrenceEdit));
    expect([sdk.constructor, sdk.field]).toEqual([InvalidWriteError, 'owner.element']);
    const viaCommand = await command(api, edit, sources, ['--project', 'app']);
    const viaApply = await apply([{ op: 'editMetadataOccurrence', owner: api, edit }], sources, ['--project', 'app']);
    for (const [printed, path] of [[viaCommand, '--owner.element'], [viaApply, 'mutations[0].owner.element']] as const) {
      expectRefusalLine(printed, path, undefined);
      expect(printed.stderr.split('\n')).toHaveLength(2);
      expect(printed.files).toEqual(sources);
      expect(printed.stderr).toBe(`Error: ${path}: ${sdk.detail}\n`);
    }
  });

  it('a later refused operation of a batch: the path names its index, nothing is written', async () => {
    const r = STEP_6[1]!;
    const viaApply = await apply([{ op: 'editMetadataOccurrence', owner: api, edit: { action: 'remove', block: 1, key: 't' } },
      { op: 'editMetadataOccurrence', owner: r.owner, edit: r.edit }]);
    expect(viaApply).toEqual({ code: 1, stdout: '', stderr: `Error: mutations[1].${r.field}: ${printedDetail(sdkRefusal(r))}\n`, files });
  });

  it.each<[string, unknown, string, string]>([
    ['a later edit that step 2 refuses', { ...setA, value: '  ' }, 'mutations[1].edit.value', 'invalid-edit'],
    ['a later owner that step 1 refuses', setA, 'mutations[1].owner', 'invalid-owner'],
  ])('the batch checks steps 1 and 2 of every operation before running any: %s', async (label, edit, path, reason) => {
    const later = label.includes('owner') ? { owner: {}, edit } : { owner: api, edit };
    const mutations = [{ op: 'editMetadataOccurrence', owner: { element: 'zzz' }, edit: setA }, { op: 'editMetadataOccurrence', ...later }];
    let thrown: unknown;
    try {
      parseMutationsFile({ mutations });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(MutationsFileError);
    expect(thrown).toMatchObject({ path });
    const viaApply = await apply(mutations);
    expectRefusalLine(viaApply, path, reason);
    expect(viaApply.files).toEqual(files);
  });

  it('batch file shape errors keep their class and format', async () => {
    const mutations = [{ op: 'editMetadataOccurrence', owner: api, edit: { action: 'remove', block: 1, key: 'a' }, extra: 1 }];
    let thrown: unknown;
    try {
      parseMutationsFile({ mutations });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(MutationsFileError);
    expect(thrown).toMatchObject({ path: 'mutations[0].extra', detail: "unknown field 'extra' for op 'editMetadataOccurrence'; expected one of op, owner, edit" });
    const extra = await apply(mutations);
    expect(extra).toEqual({ code: 1, stdout: '', files,
      stderr: "Error: mutations[0].extra: unknown field 'extra' for op 'editMetadataOccurrence'; expected one of op, owner, edit\n" });
    const json = await run((dir) => ['edit-metadata-occurrence', '--dir', dir, '--owner', '{bad', '--edit', '{}']);
    expect(json.code).toBe(1);
    expect(json.stderr).toMatch(/^Error: --owner: expected a JSON value, got /);
    expect(json.files).toEqual(files);
  });
});
