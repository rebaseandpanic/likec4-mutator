import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { InvalidWriteError, LikeC4Mutator } from '../../src/index.js';

/**
 * lc4m-15.78 T002: `apply` and the standalone commands check the link URLs of
 * every operation that accepts links in the form validation that runs before
 * the LikeC4 source is loaded (spec US-3, US-4, US-5, D2, ИНВ-2, ИНВ-3).  The
 * program runs in process through `buildProgram`.
 */

const SOURCE = `specification {
  element service
  relationship calls
  deploymentNode zone
  tag ok
}
model {
  a = service
  b = service
  a -> b
  extend a {
    #ok
  }
  extend a -> b {
    #ok
  }
}
deployment {
  zone prod {
    instanceOf a
  }
  zone stage
  prod -> stage
  extend stage {
    #ok
  }
}
views {
  view v {
    include *
  }
}
`;
const FILE = 'model.c4';

type Links = unknown;

interface Op {
  op: string;
  /** `new`: indexed by lc4m-15.78; `indexed`: on the C1 contract before it */
  group: 'new' | 'indexed';
  /** The three extension patches, which check links one by one */
  patch: boolean;
  /** The `apply` mutation without `links` */
  mutation: Record<string, unknown>;
  /** The standalone command and its flags without `--links` */
  args: readonly string[];
  /** The same write through the library, with `links` */
  library(m: LikeC4Mutator, links: Links): unknown;
}

function op(group: Op['group'], mutation: Record<string, unknown>, args: readonly string[], library: Op['library'], patch = false): Op {
  return { op: mutation.op as string, group, patch, mutation, args, library };
}

const any = (value: Record<string, unknown>) => value as never;

const OPS: readonly Op[] = [
  op('new', { op: 'addElement', id: 'added', kind: 'service' }, ['add-element', '--id', 'added', '--kind', 'service'],
    (m, links) => m.addElement(null, any({ name: 'added', kind: 'service', links }))),
  op('new', { op: 'updateElement', fqn: 'a' }, ['update-element', '--fqn', 'a'],
    (m, links) => m.updateElement('a', any({ links }))),
  op('new', { op: 'addRelationship', source: 'b', target: 'a', label: 'added' },
    ['add-relationship', '--source', 'b', '--target', 'a', '--label', 'added'],
    (m, links) => m.addRelationship('b', 'a', 'added', any({ links }))),
  op('new', { op: 'updateRelationship', source: 'a', target: 'b' }, ['update-relationship', '--source', 'a', '--target', 'b'],
    (m, links) => m.updateRelationship({ source: 'a', target: 'b' }, any({ links }))),
  op('new', { op: 'addDeploymentNode', name: 'added', kind: 'zone' }, ['add-deployment-node', '--name', 'added', '--kind', 'zone'],
    (m, links) => m.addDeploymentNode(null, any({ name: 'added', kind: 'zone', links }))),
  op('new', { op: 'updateDeploymentNode', id: 'prod' }, ['update-deployment-node', '--id', 'prod'],
    (m, links) => m.updateDeploymentNode('prod', any({ links }))),
  op('new', { op: 'addDeploymentInstance', node: 'stage', element: 'b' },
    ['add-deployment-instance', '--node', 'stage', '--element', 'b'],
    (m, links) => m.addDeploymentInstance('stage', any({ element: 'b', links }))),
  op('new', { op: 'updateDeploymentInstance', id: 'prod.a' }, ['update-deployment-instance', '--id', 'prod.a'],
    (m, links) => m.updateDeploymentInstance('prod.a', any({ links }))),
  op('new', { op: 'addDeploymentRelationship', source: { id: 'stage' }, target: { id: 'prod' }, title: 'added' },
    ['add-deployment-relationship', '--source', '{"id":"stage"}', '--target', '{"id":"prod"}', '--title', 'added'],
    (m, links) => m.addDeploymentRelationship({ id: 'stage' }, { id: 'prod' }, any({ title: 'added', links }))),
  op('new', { op: 'updateDeploymentRelationship', source: { id: 'prod' }, target: { id: 'stage' } },
    ['update-deployment-relationship', '--source', '{"id":"prod"}', '--target', '{"id":"stage"}'],
    (m, links) => m.updateDeploymentRelationship({ source: { id: 'prod' }, target: { id: 'stage' } }, any({ links }))),
  op('new', { op: 'addDeploymentExtend', node: 'prod', file: FILE }, ['add-deployment-extend', '--node', 'prod', '--file', FILE],
    (m, links) => m.addDeploymentExtend('prod', any({ file: FILE, links }))),
  op('indexed', { op: 'addKind', type: 'element', name: 'added' }, ['add-kind', '--type', 'element', '--name', 'added'],
    (m, links) => m.addKind('element', 'added', any({ links }))),
  op('indexed', { op: 'updateKind', type: 'element', name: 'service' }, ['update-kind', '--type', 'element', '--name', 'service'],
    (m, links) => m.updateKind('element', 'service', any({ links }))),
  op('indexed', { op: 'addElementExtend', fqn: 'b', file: FILE }, ['add-element-extend', '--fqn', 'b', '--file', FILE],
    (m, links) => m.addElementExtend('b', any({ file: FILE, links }))),
  op('indexed', { op: 'addRelationshipExtend', source: 'a', target: 'b', file: FILE },
    ['add-relationship-extend', '--source', 'a', '--target', 'b', '--file', FILE],
    (m, links) => m.addRelationshipExtend({ source: 'a', target: 'b' }, any({ file: FILE, links }))),
  op('indexed', { op: 'updateElementExtend', fqn: 'a', file: FILE }, ['update-element-extend', '--fqn', 'a', '--file', FILE],
    (m, links) => m.updateElementExtend({ fqn: 'a', file: FILE }, any({ links })), true),
  op('indexed', { op: 'updateRelationshipExtend', source: 'a', target: 'b', file: FILE },
    ['update-relationship-extend', '--source', 'a', '--target', 'b', '--file', FILE],
    (m, links) => m.updateRelationshipExtend({ source: 'a', target: 'b', file: FILE }, any({ links })), true),
  op('indexed', { op: 'updateDeploymentExtend', node: 'stage', file: FILE }, ['update-deployment-extend', '--node', 'stage', '--file', FILE],
    (m, links) => m.updateDeploymentExtend({ node: 'stage', file: FILE }, any({ links })), true),
  op('indexed', { op: 'addView', id: 'added', type: 'element' }, ['add-view', '--id', 'added', '--type', 'element'],
    (m, links) => m.addView(any({ id: 'added', type: 'element', links }))),
  op('indexed', { op: 'updateView', id: 'v' }, ['update-view', '--id', 'v'],
    (m, links) => m.updateView('v', any({ links }))),
];

const NEW = OPS.filter(o => o.group === 'new');
const INDEXED = OPS.filter(o => o.group === 'indexed');
const PATCHES = OPS.filter(o => o.patch);
const LIST_FIRST = OPS.filter(o => !o.patch);
const LIST_FIRST_INDEXED = INDEXED.filter(o => !o.patch);

const OK = { url: 'https://example.com/ok' };
const C1 = [OK, { url: 'bad url' }];

/** A mutation that passes and would write. */
const VALID = { op: 'addElement', id: 'first', kind: 'service' };
/** A mutation whose form is valid and which fails only when it runs (an unknown parent). */
const RUNTIME_FAILURE = { op: 'addElement', id: 'orphan', kind: 'service', parent: 'nowhere' };

interface Run { code: number; stdout: string; stderr: string }

async function run(args: readonly string[]): Promise<Run> {
  let stdout = '';
  let stderr = '';
  const program = buildProgram({ stdout: { write: (s: string) => (stdout += s) }, stderr: { write: (s: string) => (stderr += s) } });
  return { code: await program.run(args), stdout, stderr };
}

function readTree(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (current: string): void => {
    for (const entry of readdirSync(current).sort()) {
      const path = join(current, entry);
      if (statSync(path).isDirectory()) walk(path);
      else files[relative(dir, path).split('\\').join('/')] = readFileSync(path, 'utf-8');
    }
  };
  walk(dir);
  return files;
}

/** The detail the library gives for `links` in the write of `o`. */
function libraryDetail(o: Op, links: Links): string {
  let error: unknown;
  try {
    o.library(LikeC4Mutator.fromFiles({ [FILE]: SOURCE }), links);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  return (error as InvalidWriteError).detail;
}

function expectRejectedAt(result: Run, field: string): void {
  expect(result.code).toBe(1);
  expect(result.stdout).toBe('');
  expect(result.stderr.startsWith('Error: ' + field + ': '), result.stderr).toBe(true);
}

/** A temporary root with `input` (the source), `output` (holding only a sentinel) and a mutations file path. */
interface Sandbox { root: string; input: string; output: string; missing: string; mutations: string }

async function sandbox(test: (box: Sandbox) => Promise<void>): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'likec4-cli-link-rejection-'));
  const box = { root, input: join(root, 'input'), output: join(root, 'output'), missing: join(root, 'missing'), mutations: join(root, 'mutations.json') };
  try {
    mkdirSync(box.input);
    mkdirSync(box.output);
    writeFileSync(join(box.input, FILE), SOURCE);
    writeFileSync(join(box.output, 'sentinel.txt'), 'unchanged');
    await test(box);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** Nothing was published: the input as it was, the output directory holding only its sentinel. */
function expectNothingPublished(box: Sandbox): void {
  expect(readTree(box.input)).toEqual({ [FILE]: SOURCE });
  expect(readTree(box.output)).toEqual({ 'sentinel.txt': 'unchanged' });
}

/** `apply` of `mutations` on `dir`, in place or into `output`. */
async function apply(box: Sandbox, mutations: readonly object[], dir: string, target: 'in-place' | 'output'): Promise<Run> {
  writeFileSync(box.mutations, JSON.stringify({ mutations }));
  const write = target === 'in-place' ? ['--in-place'] : ['--output', box.output];
  return run(['apply', '--dir', dir, '--mutations', box.mutations, ...write]);
}

/** The standalone command of `o` with `--links`, on `dir`, in place or into `output`. */
async function command(box: Sandbox, o: Op, links: Links, dir: string, target: 'in-place' | 'output', extra: readonly string[] = []): Promise<Run> {
  const [name, ...flags] = o.args;
  const write = target === 'in-place' ? [] : ['--output', box.output];
  return run([name!, '--dir', dir, ...flags, ...extra, '--links', JSON.stringify(links), ...write]);
}

describe('standalone commands name --links[i].url before the source is loaded (row 12: US-3, SC-002, SC-006, ИНВ-2)', () => {
  it.each(NEW)('$op', o => sandbox(async box => {
    const detail = libraryDetail(o, C1);
    for (const [dir, target] of [[box.input, 'output'], [box.input, 'in-place'], [box.missing, 'output'], [box.missing, 'in-place']] as const) {
      const result = await command(box, o, C1, dir, target);
      expectRejectedAt(result, '--links[1].url');
      expect(result.stderr).toContain(detail);
      expectNothingPublished(box);
    }
  }));
});

describe('apply names mutations[k].links[i].url before any mutation runs (row 13: US-4, SC-003, ИНВ-1, ИНВ-2)', () => {
  it.each(NEW)('$op', o => sandbox(async box => {
    const detail = libraryDetail(o, C1);
    for (const [dir, target] of [[box.input, 'in-place'], [box.input, 'output'], [box.missing, 'in-place']] as const) {
      const result = await apply(box, [VALID, { ...o.mutation, links: C1 }], dir, target);
      expectRejectedAt(result, 'mutations[1].links[1].url');
      expect(result.stderr).toContain(detail);
      expectNothingPublished(box);
    }
  }));
});

describe('a later C1 wins over a runtime failure (row 14: US-4, SC-004, ИНВ-3)', () => {
  it.each(NEW)('$op after a mutation that fails only when it runs', o => sandbox(async box => {
    const alone = await apply(box, [RUNTIME_FAILURE], box.input, 'in-place');
    expect(alone.code).toBe(1);
    expect(alone.stderr.startsWith('Error: mutations[0]'), alone.stderr).toBe(true);
    expect(alone.stderr).not.toContain('links');
    const result = await apply(box, [RUNTIME_FAILURE, { ...o.mutation, links: C1 }], box.input, 'in-place');
    expectRejectedAt(result, 'mutations[1].links[1].url');
    expectNothingPublished(box);
  }));

  const missingTargets: Array<{ o: Op; mutation: Record<string, unknown>; args: readonly string[] }> = [
    { o: NEW.find(o => o.op === 'updateElement')!, mutation: { fqn: 'missing' }, args: ['update-element', '--fqn', 'missing'] },
    { o: NEW.find(o => o.op === 'updateRelationship')!, mutation: { target: 'missing' },
      args: ['update-relationship', '--source', 'a', '--target', 'missing'] },
    { o: NEW.find(o => o.op === 'updateDeploymentNode')!, mutation: { id: 'missing' }, args: ['update-deployment-node', '--id', 'missing'] },
    { o: NEW.find(o => o.op === 'updateDeploymentInstance')!, mutation: { id: 'prod.missing' },
      args: ['update-deployment-instance', '--id', 'prod.missing'] },
    { o: NEW.find(o => o.op === 'updateDeploymentRelationship')!, mutation: { target: { id: 'missing' } },
      args: ['update-deployment-relationship', '--source', '{"id":"prod"}', '--target', '{"id":"missing"}'] },
  ];
  it.each(missingTargets.map(t => ({ ...t, op: t.o.op })))('$op with a well-formed missing target reports the link', ({ o, mutation, args }) =>
    sandbox(async box => {
      expectRejectedAt(await apply(box, [{ ...o.mutation, ...mutation, links: C1 }], box.input, 'in-place'), 'mutations[0].links[1].url');
      expectRejectedAt(await command(box, { ...o, args }, C1, box.input, 'in-place'), '--links[1].url');
      expectNothingPublished(box);
    }));
});

describe('order of link faults by group (row 15: US-5, SC-009)', () => {
  const examples: Array<{ title: string; links: Links; listFirst: string; linkByLink: string }> = [
    { title: 'a malformed URL then an empty one', links: [{ url: 'bad url' }, { url: '' }], listFirst: 'links[1].url', linkByLink: 'links[0].url' },
    { title: 'two malformed URLs', links: [{ url: 'bad url' }, { url: 'x y' }], listFirst: 'links[0].url', linkByLink: 'links[0].url' },
    { title: 'a malformed URL and a bad label', links: [{ url: 'bad url', label: false }], listFirst: 'links[0].label', linkByLink: 'links[0].url' },
  ];
  const cases = [...NEW, ...PATCHES].flatMap(o => examples.map(e => ({ ...e, o, op: o.op, field: o.patch ? e.linkByLink : e.listFirst })));
  it.each(cases)('$op: $title → $field', ({ o, links, field }) => sandbox(async box => {
    expectRejectedAt(await apply(box, [{ ...o.mutation, links }], box.missing, 'in-place'), 'mutations[0].' + field);
    expectRejectedAt(await command(box, o, links, box.missing, 'in-place'), '--' + field);
  }));

  it('reports the first mutation with a form fault', () => sandbox(async box => {
    const [first, second] = [NEW[0]!, PATCHES[0]!];
    const result = await apply(box, [VALID, { ...first.mutation, links: [{ url: 'bad url' }] }, { ...second.mutation, links: [{ url: '' }] }],
      box.missing, 'in-place');
    expectRejectedAt(result, 'mutations[1].links[0].url');
  }));
});

describe('the indexed operations keep their stage, path and detail (row 16: SC-006, SC-007, ИНВ-2)', () => {
  it.each(INDEXED)('$op', o => sandbox(async box => {
    const detail = libraryDetail(o, C1);
    for (const dir of [box.missing, box.input]) {
      const applied = await apply(box, [VALID, { ...o.mutation, links: C1 }], dir, 'output');
      expectRejectedAt(applied, 'mutations[1].links[1].url');
      expect(applied.stderr).toContain(detail);
      const commanded = await command(box, o, C1, dir, 'output');
      expectRejectedAt(commanded, '--links[1].url');
      expect(commanded.stderr).toContain(detail);
      expectNothingPublished(box);
    }
  }));
});

describe('shape faults keep their paths (row 17: SC-007, Rejection categories, ОСТ-план-2)', () => {
  const faults: Array<{ title: string; links: Links; listFirst: string; linkByLink: string }> = [
    { title: 'C2 empty URL', links: [{ url: '' }], listFirst: 'links[0].url', linkByLink: 'links[0].url' },
    { title: 'C2a null item', links: [null], listFirst: 'links[0]', linkByLink: 'links[0].url' },
    { title: 'C3 false label', links: [{ url: OK.url, label: false }], listFirst: 'links[0].label', linkByLink: 'links[0].label' },
    { title: 'C4 null links', links: null, listFirst: 'links', linkByLink: 'links' },
  ];
  const cases = OPS.flatMap(o => faults.map(f => ({ ...f, o, op: o.op, field: o.patch ? f.linkByLink : f.listFirst })));
  it.each(cases)('$op: $title → $field', ({ o, links, field }) => sandbox(async box => {
    for (const dir of [box.missing, box.input]) {
      expectRejectedAt(await apply(box, [{ ...o.mutation, links }], dir, 'output'), 'mutations[0].' + field);
      expectRejectedAt(await command(box, o, links, dir, 'output'), '--' + field);
      expectNothingPublished(box);
    }
  }));
});

describe('first-pass faults of the list-first group (row 18: US-5, SC-007)', () => {
  const examples: Array<{ title: string; links: Links; field: string }> = [
    { title: 'a malformed URL then an empty one', links: [{ url: 'bad url' }, { url: '' }], field: 'links[1].url' },
    { title: 'two malformed URLs', links: [{ url: 'bad url' }, { url: 'x y' }], field: 'links[0].url' },
    { title: 'a malformed URL and a bad label', links: [{ url: 'bad url', label: false }], field: 'links[0].label' },
  ];
  const competing: Array<{ title: string; links: Links; field: string }> = [
    { title: 'a null item before an empty URL', links: [OK, null, { url: '' }], field: 'links[1]' },
    { title: 'an empty URL and a bad label in one link', links: [{ url: '', label: false }], field: 'links[0].url' },
  ];
  const patchCompeting: Array<{ title: string; links: Links; field: string }> = [
    { title: 'an empty URL before a null item', links: [OK, { url: '' }, null], field: 'links[1].url' },
    { title: 'an empty URL and a bad label in one link', links: [{ url: '', label: false }], field: 'links[0].url' },
  ];
  const cases = [
    ...LIST_FIRST_INDEXED.flatMap(o => examples.map(e => ({ ...e, o }))),
    ...LIST_FIRST.flatMap(o => competing.map(c => ({ ...c, o }))),
    ...PATCHES.flatMap(o => patchCompeting.map(c => ({ ...c, o }))),
  ].map(c => ({ ...c, op: c.o.op }));
  it.each(cases)('$op: $title → $field', ({ o, links, field }) => sandbox(async box => {
    expectRejectedAt(await apply(box, [{ ...o.mutation, links }], box.missing, 'in-place'), 'mutations[0].' + field);
    expectRejectedAt(await command(box, o, links, box.missing, 'in-place'), '--' + field);
  }));
});

describe('addDeploymentExtend with links: [] only (row 19: Edge cases)', () => {
  const extend = NEW.find(o => o.op === 'addDeploymentExtend')!;

  it('is refused as a whole for lack of a contribution, before the source is loaded', () => sandbox(async box => {
    const applied = await apply(box, [{ ...extend.mutation, links: [] }], box.missing, 'in-place');
    expectRejectedAt(applied, 'mutations[0]');
    const result = await command(box, extend, [], box.missing, 'in-place');
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    // The command reports the reason of the whole operation that apply reports
    // under mutations[0] — not a field, and not a failure to load the source.
    expect(result.stderr.startsWith('Error: '), result.stderr).toBe(true);
    expect(result.stderr.slice('Error: '.length)).toBe(applied.stderr.slice('Error: mutations[0]: '.length));
    expect(result.stderr).not.toContain('--links');
    expect(result.stderr).not.toContain('--tags');
  }));

  it('with a malformed link as its only contribution is rejected on the link', () => sandbox(async box => {
    const links = [{ url: 'bad url' }];
    expectRejectedAt(await apply(box, [{ ...extend.mutation, links }], box.missing, 'in-place'), 'mutations[0].links[0].url');
    expectRejectedAt(await command(box, extend, links, box.missing, 'in-place'), '--links[0].url');
  }));
});

describe('existing exceptions of the order stay (row 20: US-5, SC-007)', () => {
  const updateView = INDEXED.find(o => o.op === 'updateView')!;
  const bad = [{ url: 'bad url' }];

  it('update-view reports a malformed view address before the links', () => sandbox(async box => {
    const result = await command(box, { ...updateView, args: ['update-view'] }, bad, box.missing, 'in-place',
      ['--view-address', '{"file":"a.c4","occurrence":0}']);
    expectRejectedAt(result, '--view-address.occurrence');
    expect(result.stderr).not.toContain('--links');
  }));

  it('update-view without a selector reports --id before the links', () => sandbox(async box => {
    expectRejectedAt(await command(box, { ...updateView, args: ['update-view'] }, bad, box.missing, 'in-place'), '--id');
  }));

  it.each(INDEXED)('$op checks tags before links', o => sandbox(async box => {
    expectRejectedAt(await apply(box, [{ ...o.mutation, tags: ['bad tag'], links: bad }], box.missing, 'in-place'), 'mutations[0].tags[0]');
    expectRejectedAt(await command(box, o, bad, box.missing, 'in-place', ['--tags', 'bad tag']), '--tags[0]');
  }));
});
