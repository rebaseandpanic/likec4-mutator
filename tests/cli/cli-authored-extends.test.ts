import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildProgram } from '../../src/cli/program.js';
import { AuthoredExtendError, InvalidWriteError, LikeC4Mutator, LikeC4Workspace, type RelatedConstruct } from '../../src/index.js';
import { linkedCatalogueReferences } from '../helpers/likec4-model.js';

const separator = vi.hoisted(() => ({ value: undefined as string | undefined }));
vi.mock('../../src/cli/encoding.js', async importOriginal => {
  const encoding = await importOriginal<typeof import('../../src/cli/encoding.js')>();
  return {
    ...encoding,
    normalizeWriteFileSelectors: (mutation: Parameters<typeof encoding.normalizeWriteFileSelectors>[0]) =>
      encoding.normalizeWriteFileSelectors(mutation, separator.value),
  };
});

const roots: string[] = [];
afterEach(() => {
  separator.value = undefined;
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Files = Record<string, string>;
type Route = 'standalone' | 'apply';
const routes = ['standalone', 'apply'] as const;
const hostFile = (file: string) => separator.value === '\\' ? file.replaceAll('/', '\\') : file;
const main = 'app/base.c4';
const extension = 'app/blocks/extend.c4';
const relations = 'app/model/edges.c4';
const provider = 'provider/base.c4';
const base = `specification { element service deploymentNode vm tag first tag second tag fresh }
model {
  app = service {
    moving = service
  }
  other = service
}
deployment {
  vm prod {
    vm core
  }
  vm sink
}
`;
const first = '  extend app { #first }\n';
const second = '  extend app {\n    #second\n    child = service\n  }\n';
const relFirst = "  extend app -> other 'reads' { #first }\n";
const relSecond = "  extend app -> other 'reads' { #second }\n";
const deployFirst = '  extend prod { #first }\n';
const deploySecond = '  extend prod {\n    #second\n    vm inside\n  }\n';
const edges = "model {\n  app -> other 'reads'\n}\n";
const authored = 'model {\n' + first + second + relFirst + relSecond + '}\ndeployment {\n' + deployFirst + deploySecond + '}\n';
const simple = { [main]: base, [extension]: authored, [relations]: edges };
const atRelationship = { file: relations, line: 2, column: 3 };
const relation = { source: 'app', target: 'other', matchTitle: 'reads', position: atRelationship };
const selection = { file: extension, occurrence: 2 };
const selectedRelation = { ...relation, ...selection };
const elementFlags = ['--fqn', 'app'];

function sandbox(files: Files) {
  const root = mkdtempSync(join(tmpdir(), 'likec4-authored-extend-'));
  roots.push(root);
  const input = join(root, 'in');
  const output = join(root, 'out');
  const batch = join(root, 'mutations.json');
  for (const [file, bytes] of Object.entries(files)) {
    const path = join(input, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
  const snapshot = () => Object.fromEntries(Object.keys(files).map(file => [file, readFileSync(join(input, file), 'utf8')]));
  return { input, output, batch, snapshot };
}

async function invoke(args: readonly string[]) {
  let stdout = '';
  let stderr = '';
  const program = buildProgram({ stdout: { write: text => stdout += text }, stderr: { write: text => stderr += text } });
  const code = await program.run([...args]);
  return { code, stdout, stderr };
}

type Box = ReturnType<typeof sandbox>;
async function write(box: Box, route: Route, args: readonly string[], mutation: object, project?: string, reject = false) {
  const common = ['--dir', box.input, ...(project ? ['--project', project] : []), ...(reject ? ['--output', box.output] : [])];
  if (route === 'standalone') return invoke([...args, '--json', ...common]);
  writeFileSync(box.batch, JSON.stringify({ mutations: [mutation] }));
  return invoke(['apply', '--mutations', box.batch, ...(reject ? [] : ['--in-place']), ...common]);
}

async function refusal(route: Route, files: Files, args: readonly string[], mutation: object, field: string, flag = field) {
  const box = sandbox(files);
  const result = await write(box, route, args, mutation, undefined, true);
  expect([result.code, result.stdout]).toEqual([1, '']);
  expect(result.stderr).toContain((route === 'standalone' ? '--' + flag : 'mutations[0].' + field) + ':');
  expect(box.snapshot()).toEqual(files);
  expect(existsSync(box.output)).toBe(false);
  return result.stderr;
}

const relationshipArgs = (op: string, fields: { file: string; occurrence?: number; position?: { file: string; line: number; column: number }; shared?: boolean }) => [
  op, '--source', 'app', '--target', 'other', '--match-title', 'reads', '--file', fields.file,
  ...(fields.position === undefined ? [] : ['--position', JSON.stringify(fields.position)]),
  ...(fields.occurrence === undefined ? [] : ['--occurrence', String(fields.occurrence)]),
  ...(fields.shared ? ['--shared'] : []),
];

describe.each(routes)('E04 logical extension connector via %s', route => {
  const typedBase = base.replace('deploymentNode vm', 'deploymentNode vm relationship calls');
  const typed = (connector: string, block?: string, kindValid = true) => ({
    [main]: kindValid ? typedBase : typedBase.replace('other = service', 'other = unknown'),
    [relations]: `model { app ${connector} other 'reads' }\n`,
    [extension]: block ? `model { ${block} { metadata { old 'value' } } }\n` : 'model {}\n',
  });
  const args = relationshipArgs('add-relationship-extend', { file: extension });
  const selector = { source: 'app', target: 'other', matchTitle: 'reads' };
  const fields = { file: extension, metadata: { added: 'fresh' } };
  const mutation = { op: 'addRelationshipExtend', ...selector, ...fields };
  const contributionFlags = ['--metadata', JSON.stringify(fields.metadata)];

  it.each([
    { form: 'dot', merge: false, expected: '.calls' },
    { form: 'bracket', merge: false, expected: '-[calls]->' },
    { form: undefined, merge: false, expected: '-[calls]->' },
    { form: 'dot', merge: true, expected: '-[calls]->' },
  ] as const)('writes the expected connector with $form (merge=$merge)', async ({ form, merge, expected }) => {
    const files = typed('-[calls]->', merge ? "extend app -[calls]-> other 'reads'" : undefined);
    const box = sandbox(files);
    const opt = form ? ['--kind-form', form] : [];
    const result = await write(box, route, [...args, ...contributionFlags, ...opt], { ...mutation, kindForm: form });
    expect(result.code, result.stderr).toBe(0);
    const bytes = box.snapshot();
    expect(bytes[extension]).toContain(`extend app ${expected} other 'reads'`);
    const read = LikeC4Mutator.fromFiles(bytes).getRelationships({ sourceFqn: 'app', targetFqn: 'other' });
    expect(read).toHaveLength(1);
    expect(read[0]?.extendedBy).toHaveLength(1);
    expect(read[0]?.metadata?.added).toBe('fresh');
    expect(read[0]?.metadata?.old).toBe(merge ? 'value' : undefined);
    expect(bytes[main]).toBe(files[main]);
    expect(bytes[relations]).toBe(files[relations]);
  });

  it.each([
    { connector: '-[calls]<->', kindValid: true, field: 'kindForm', flag: 'kind-form' },
    { connector: '-[calls]->', kindValid: false, field: 'source', flag: 'source' },
  ])('rejects dot merge on $field before publication', async ({ connector, kindValid, field, flag }) => {
    const files = typed(connector, `extend app ${connector} other 'reads'`, kindValid);
    const mutator = LikeC4Mutator.fromFiles(files);
    expect(() => mutator.addRelationshipExtend(selector, { ...fields, kindForm: 'dot' }))
      .toThrow(expect.objectContaining({ field }));
    expect(mutator.serialize()).toEqual(files);
    await refusal(route, files, [...args, ...contributionFlags, '--kind-form', 'dot'], { ...mutation, kindForm: 'dot' }, field, flag);
  });
});

describe('structured placement over both CLI routes', () => {
  const remote = '@provider.remote.leaf';
  const configured = {
    ...simple,
    [extension]: "import remote from 'provider'\n" + authored,
    [provider]: 'specification { element service }\nmodel { remote = service { leaf = service } }\n',
    'app/likec4.config.json': '{"name":"app"}',
    'provider/likec4.config.json': '{"name":"provider"}',
  };
  const later = 'app/blocks/z-extend.c4';
  const onePerFile = {
    ...configured,
    [extension]: 'model {\n' + first + '}\n',
    [later]: 'model {\n' + second + '}\n',
  };
  const cases = [
    { op: 'addElement', args: ['add-element', '--parent', 'app', '--id', 'newChild', '--kind', 'service'],
      mutation: { parent: 'app', id: 'newChild', kind: 'service' }, body: second, statement: 'newChild = service', result: 'app.newChild',
      line: "  addElement: created 'app.newChild'\n" },
    { op: 'addElement', args: ['add-element', '--parent', 'app', '--id', 'laterChild', '--kind', 'service'],
      mutation: { parent: 'app', id: 'laterChild', kind: 'service' }, body: second, statement: 'laterChild = service', result: 'app.laterChild',
      line: "  addElement: created 'app.laterChild'\n", fixture: onePerFile, address: { file: later, occurrence: 1 } },
    { op: 'moveElement', args: ['move-element', '--fqn', 'app.moving', '--parent', 'app'],
      mutation: { fqn: 'app.moving', parent: 'app' }, body: second, statement: 'moving = service', result: { fqn: 'app.moving', changedFiles: [main, extension] },
      line: "  moveElement: moved 'app.moving' to 'app.moving'\n" },
    { op: 'addRelationship', args: ['add-relationship', '--source', 'app', '--target', remote, '--label', 'Nested'],
      mutation: { source: 'app', target: remote, label: 'Nested' }, body: second, statement: "-> remote.leaf 'Nested'", result: null, line: '' },
    { op: 'addRelationship', args: ['add-relationship', '--source', 'app', '--target', remote, '--label', 'Nested', '--placement', 'nested'],
      mutation: { source: 'app', target: remote, label: 'Nested', placement: 'nested' }, body: second, statement: "-> remote.leaf 'Nested'", result: null, line: '' },
    { op: 'addDeploymentNode', args: ['add-deployment-node', '--parent', 'prod', '--name', 'newHost', '--kind', 'vm'],
      mutation: { parent: 'prod', name: 'newHost', kind: 'vm' }, body: deploySecond, statement: 'newHost = vm', result: 'prod.newHost',
      line: "  addDeploymentNode: created 'prod.newHost'\n" },
    { op: 'addDeploymentInstance', args: ['add-deployment-instance', '--node', 'prod', '--element', remote, '--name', 'replica'],
      mutation: { node: 'prod', element: remote, name: 'replica' }, body: deploySecond, statement: 'replica = instanceOf remote.leaf', result: 'prod.replica',
      line: "  addDeploymentInstance: created 'prod.replica'\n" },
    { op: 'addDeploymentRelationship', args: ['add-deployment-relationship', '--source', '{"id":"inside"}', '--target', '{"id":"sink"}'],
      mutation: { source: { id: 'inside' }, target: { id: 'sink' } }, body: deploySecond, statement: 'inside -> sink', result: null, line: '' },
  ];
  it.each(cases)('writes the selected occurrence for $op with $statement', async ({
    op, args, mutation, body, statement, result, line, fixture = configured, address = selection,
  }) => {
    for (const simulated of [undefined, '\\']) {
      separator.value = simulated;
      const extend = { ...address, file: hostFile(address.file), ...(op === 'addDeploymentRelationship' ? { node: 'prod' } : {}) };
      for (const route of routes) {
        const box = sandbox(fixture);
        const accepted = await write(box, route, [...args, '--extend', JSON.stringify(extend)], { op, ...mutation, extend }, 'app');
        expect([accepted.code, accepted.stderr]).toEqual([0, '']);
        if (route === 'standalone') expect(JSON.parse(accepted.stdout)).toMatchObject({ operation: op, result });
        else expect(accepted.stdout).toBe(line + 'Applied 1 mutation(s) successfully\n');
        const files = box.snapshot();
        const expected = (fixture as Files)[address.file]!.replace(body, body.replace('  }\n', '    ' + statement + '\n  }\n'));
        expect(files).toEqual({
          ...fixture, [address.file]: expected,
          ...(op === 'moveElement' ? { [main]: base.replace('    moving = service\n', '') } : {}),
        });
        if (op === 'addRelationship' || op === 'addDeploymentInstance') {
          const workspace = await LikeC4Workspace.fromDirectory(box.input);
          const m = workspace.bind('app');
          expect(m.getRelationships({ targetFqn: remote }).length + (m.getDeploymentInstance('prod.replica')?.element === remote ? 1 : 0)).toBe(1);
          const upstream = await linkedCatalogueReferences({
            [main]: files[main]!, [extension]: expected, [relations]: files[relations]!, [provider]: files[provider]!,
          }, { configuredProjects: [{ root: 'app', config: { name: 'app' } }, { root: 'provider', config: { name: 'provider' } }], declarationLocations: true });
          expect(upstream).toContainEqual(expect.objectContaining({ file: extension, text: 'remote.leaf',
            declaration: { file: provider, offset: configured[provider].indexOf('leaf = service') } }));
        }
      }
    }
  });
});

describe('structured placement validation and legacy placement', () => {
  const add = ['add-element', '--id', 'freshChild', '--kind', 'service'];
  const node = ['add-deployment-node', '--name', 'freshNode', '--kind', 'vm'];
  const edge = ['add-relationship', '--source', 'app', '--target', 'other'];
  const rootMove = ['move-element', '--fqn', 'app.moving', '--unset-parent'];
  const move = { op: 'moveElement', fqn: 'app.moving', parent: null };
  it.each([
    { reason: 'a malformed occurrence', args: [...add, '--parent', 'app'], mutation: { op: 'addElement', id: 'freshChild', kind: 'service', parent: 'app' },
      extend: { ...selection, occurrence: 0 }, field: 'extend.occurrence' },
    { reason: 'an ordinary file conflict', args: [...add, '--parent', 'app', '--file', main], mutation: { op: 'addElement', id: 'freshChild', kind: 'service', parent: 'app', file: main },
      extend: selection, field: 'file' },
    { reason: 'a missing logical parent', args: add, mutation: { op: 'addElement', id: 'freshChild', kind: 'service' }, extend: selection, field: 'parent' },
    { reason: 'an explicit top-level relationship', args: [...edge, '--placement', 'top'],
      mutation: { op: 'addRelationship', source: 'app', target: 'other', placement: 'top' }, extend: selection, field: 'placement' },
    { reason: 'a root deployment node', args: node, mutation: { op: 'addDeploymentNode', name: 'freshNode', kind: 'vm' },
      extend: selection, field: 'parent' },
    { reason: 'an absent extension node', args: ['add-deployment-relationship', '--source', '{"id":"prod"}', '--target', '{"id":"sink"}'],
      mutation: { op: 'addDeploymentRelationship', source: { id: 'prod' }, target: { id: 'sink' } }, extend: selection, field: 'extend.node' },
    { reason: 'a null move parent', args: rootMove, mutation: move, extend: selection, field: 'parent', flag: 'unset-parent' },
  ])('refuses $reason without publishing', async ({ args, mutation, extend, field, flag }) => {
    for (const route of routes) await refusal(route, simple, [...args, '--extend', JSON.stringify(extend)], { ...mutation, extend }, field, flag);
  });

  it('moves the same child to the top level when the selector is omitted', async () => {
    for (const route of routes) {
      const box = sandbox(simple);
      const result = await write(box, route, rootMove, move);
      expect([result.code, result.stderr]).toEqual([0, '']);
      expect(box.snapshot()).toEqual({ ...simple, [main]: base.replace('    moving = service\n', '').replace('  other = service\n', '  other = service\n  moving = service\n') });
    }
  });

  it.each([
    { op: 'addElement', args: [...add, '--parent', 'app'], mutation: { parent: 'app', id: 'freshChild', kind: 'service' },
      file: main, edit: (source: string) => source.replace('    moving = service\n', '    moving = service\n    freshChild = service\n') },
    { op: 'addElement', args: add, mutation: { id: 'freshChild', kind: 'service' },
      file: main, edit: (source: string) => source.replace('  other = service\n', '  other = service\n  freshChild = service\n') },
    { op: 'addRelationship', args: [...edge, '--placement', 'nested', '--label', 'Legacy'],
      mutation: { source: 'app', target: 'other', placement: 'nested', label: 'Legacy' },
      file: main, edit: (source: string) => source.replace('    moving = service\n', "    moving = service\n    -> other 'Legacy'\n") },
    { op: 'addRelationship', args: [...edge, '--file', relations, '--label', 'Legacy'],
      mutation: { source: 'app', target: 'other', file: relations, label: 'Legacy' },
      file: relations, edit: (source: string) => source.replace('}\n', "  app -> other 'Legacy'\n}\n") },
    { op: 'addDeploymentNode', args: [...node, '--parent', 'prod'], mutation: { parent: 'prod', name: 'freshNode', kind: 'vm' },
      file: main, edit: (source: string) => source.replace('    vm core\n', '    vm core\n    freshNode = vm\n') },
    { op: 'addDeploymentInstance', args: ['add-deployment-instance', '--node', 'prod', '--name', 'unit', '--element', 'app'],
      mutation: { node: 'prod', name: 'unit', element: 'app' },
      file: main, edit: (source: string) => source.replace('    vm core\n', '    vm core\n    unit = instanceOf app\n') },
    { op: 'addDeploymentRelationship', args: ['add-deployment-relationship', '--source', '{"id":"prod"}', '--target', '{"id":"sink"}', '--file', extension],
      mutation: { source: { id: 'prod' }, target: { id: 'sink' }, file: extension },
      file: extension, edit: (source: string) => source.replace(deploySecond + '}\n', deploySecond + '  prod -> sink\n}\n') },
    { op: 'removeDeploymentExtend', args: ['remove-deployment-extend', '--node', 'prod', '--file', extension, '--occurrence', '2'],
      mutation: { node: 'prod', ...selection }, file: extension, edit: (source: string) => source.replace(deploySecond, '') },
  ])('keeps the ordinary write path of $op when extend is omitted', async ({ op, args, mutation, file, edit }) => {
    for (const route of routes) {
      const box = sandbox(simple);
      const result = await write(box, route, args, { op, ...mutation });
      expect([result.code, result.stderr]).toEqual([0, '']);
      expect(box.snapshot()).toEqual({ ...simple, [file]: edit((simple as Files)[file]!) });
    }
  });

  it('keeps the effective update and ordinary extension create-and-merge transport', async () => {
    for (const route of routes) {
      const box = sandbox(simple);
      const update = await write(box, route, ['update-element', ...elementFlags, '--tags', 'fresh'], { op: 'updateElement', fqn: 'app', tags: ['fresh'] });
      expect([update.code, update.stderr]).toEqual([0, '']);
      const read = await invoke(['get-element', ...elementFlags, '--dir', box.input, '--json']);
      expect(JSON.parse(read.stdout).tags).toEqual(['fresh']);
      const created = await write(box, route, ['add-element-extend', ...elementFlags, '--file', relations, '--metadata', '{"owner":"team"}'],
        { op: 'addElementExtend', fqn: 'app', file: relations, metadata: { owner: 'team' } });
      expect([created.code, created.stderr]).toEqual([0, '']);
      const merged = await write(box, route, ['add-element-extend', ...elementFlags, '--file', relations, '--tags', 'second'],
        { op: 'addElementExtend', fqn: 'app', file: relations, tags: ['second'] });
      expect([merged.code, merged.stderr]).toEqual([0, '']);
      const reread = await invoke(['get-element', ...elementFlags, '--dir', box.input, '--json']);
      expect(JSON.parse(reread.stdout).extendedBy.filter((entry: { file: string }) => entry.file === relations))
        .toMatchObject([{ tags: ['second'], metadata: { owner: 'team' }, address: { file: relations, occurrence: 1 } }]);
    }
  });
});

describe('addresses, selector precedence and reasons through SDK and both CLI routes', () => {
  it.each(routes)('reads real source coordinates and round-trips independent selectors through %s', async route => {
    const box = sandbox(simple);
    for (const [args, block] of [
      [['get-element', ...elementFlags], second],
      [['get-relationships', '--source-fqn', 'app', '--target-fqn', 'other'], relSecond],
      [['get-deployment-node', '--id', 'prod'], deploySecond],
    ] as const) {
      const response = await invoke([...args, '--dir', box.input, '--json']);
      expect([response.code, response.stderr]).toEqual([0, '']);
      const decoded = JSON.parse(response.stdout);
      const value = Array.isArray(decoded) ? decoded[0] : decoded;
      const entry = value.extendedBy[1];
      const offset = authored.indexOf(block.trim());
      expect(entry).toMatchObject({ tags: ['second'], address: selection, sourceRange: { offset, end: offset + block.trim().length } });
    }
    const query = await invoke(['get-relationships', '--source-fqn', 'app', '--dir', box.input, '--json']);
    const [read] = JSON.parse(query.stdout);
    expect(read).toMatchObject({ sourceRange: { offset: edges.indexOf('app ->'), line: 1, column: 2 } });
    separator.value = '\\';
    const selector = {
      ...read.extendedBy[1].address, file: hostFile(read.extendedBy[1].address.file),
      position: { file: hostFile(relations), line: read.sourceRange.line + 1, column: read.sourceRange.column + 1 },
    };
    const args = [...relationshipArgs('update-relationship-extend', selector), '--tags', 'fresh'];
    const result = await write(box, route, args, { op: 'updateRelationshipExtend', ...relation, ...selector, tags: ['fresh'] });
    expect([result.code, result.stderr]).toEqual([0, '']);
    if (route === 'standalone') expect(JSON.parse(result.stdout)).toEqual({ operation: 'updateRelationshipExtend', result: { changedFiles: [extension] } });
    expect(box.snapshot()).toEqual({ ...simple, [extension]: authored.replace(relSecond, relSecond.replace('#second', '#fresh')) });
  });

  it.each([
    { title: 'line shape first', file: extension, position: { ...atRelationship, line: 0 }, occurrence: 3, damaged: true, field: 'position.line' },
    { title: 'column shape first', file: extension, position: { ...atRelationship, column: 0 }, occurrence: 3, damaged: true, field: 'position.column' },
    { title: 'stale position before ordinal', file: extension, position: { ...atRelationship, line: 4 }, occurrence: 3, damaged: false, field: 'position' },
    { title: 'ordinal with corrected position', file: extension, position: atRelationship, occurrence: 3, damaged: false, field: 'occurrence',
      reason: 'occurrence-out-of-range' },
    { title: 'unknown selected file', file: 'missing.c4', position: atRelationship, occurrence: 2, damaged: false, field: 'file' },
  ])('rejects $title', async ({ file, position, occurrence, damaged, field, reason }) => {
    const files = damaged ? { ...simple, [extension]: authored + 'model { damaged = }\n' } : simple;
    const selector = { ...relation, file, position, occurrence };
    const m = LikeC4Mutator.fromFiles(files);
    const update = () => m.updateRelationshipExtend(selector, { tags: ['fresh'] });
    expect(update).toThrow(expect.objectContaining({ field, ...(reason && { reason }) }));
    expect(m.serialize()).toEqual(files);
    const args = [...relationshipArgs('update-relationship-extend', selector), '--tags', 'fresh'];
    for (const route of routes) {
      const output = await refusal(route, files, args, { op: 'updateRelationshipExtend', ...selector, tags: ['fresh'] }, field);
      if (reason) expect(output).toContain('[' + reason + ']');
    }
  });

  it.each([false, true])('checks selected-file damage before an independent incomplete recipient set (damaged: %s)', async damaged => {
    const witnessFile = 'app/model/uncertain.c4';
    const written = authored.replaceAll("app -> other 'reads'", "app -> known.leaf 'reads'");
    const invalid = 'model { damaged = }';
    const files = {
      ...simple,
      [extension]: written + (damaged ? invalid + '\n' : ''),
      [relations]: edges.replace('other', 'known.leaf'),
      [witnessFile]: "model { known = service { leaf = service } rival = service { leaf = service } }\nmodel {\n  app -> leaf 'reads'\n}\n",
    };
    const witness = damaged
      ? { file: extension, line: written.split('\n').length, column: invalid.indexOf('}') + 1, construct: 'syntax-diagnostic' }
      : { file: witnessFile, line: 3, column: 3, construct: 'relationship' };
    const field = damaged ? 'file' : 'source';
    const reason = damaged ? 'unusable-extend-file' : 'indeterminate-extend-set';
    const selector = { ...selectedRelation, target: 'known.leaf', occurrence: 1, shared: true };
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.getRelationships({ targetFqn: 'known.leaf' })).toMatchObject([{ sourceRange: { line: 1, column: 2 } }]);
    expect(() => m.updateRelationshipExtend(selector, { tags: ['fresh'] })).toThrow(expect.objectContaining({
      name: 'AuthoredExtendError', field, reason, related: expect.arrayContaining([witness]),
    }));
    expect(m.serialize()).toEqual(files);
    const args = [...relationshipArgs('update-relationship-extend', selector), '--tags', 'fresh'];
    args[args.indexOf('--target') + 1] = selector.target;
    for (const route of routes) {
      const output = await refusal(route, files, args, { op: 'updateRelationshipExtend', ...selector, tags: ['fresh'] }, field);
      expect(output).toContain('[' + reason + ']');
      expect(output).toContain([witness.file, witness.line, witness.column].join(':'));
    }
  });

  async function relationshipRefusal(
    files: Files, selector: Parameters<LikeC4Mutator['removeRelationshipExtend']>[0],
    expected: {
      field: string;
      reason?: string;
      coordinates: ReadonlyArray<{ file: string; line: number; column: number; construct?: RelatedConstruct['construct'] }>;
    },
  ) {
    const m = LikeC4Mutator.fromFiles(files);
    for (const op of ['updateRelationshipExtend', 'removeRelationshipExtend'] as const) {
      const patch = op === 'updateRelationshipExtend';
      let caught: unknown;
      try {
        if (patch) m.updateRelationshipExtend(selector, { tags: ['fresh'] });
        else m.removeRelationshipExtend(selector);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(expected.reason ? AuthoredExtendError : InvalidWriteError);
      expect(caught).toMatchObject({ field: expected.field, ...(expected.reason && { reason: expected.reason }),
        related: expect.arrayContaining(expected.coordinates.map(at => expect.objectContaining(at))) });
      expect(m.serialize()).toEqual(files);
      const cliOperation = patch ? 'update-relationship-extend' : 'remove-relationship-extend';
      const args = relationshipArgs(cliOperation, selector);
      args[args.indexOf('--target') + 1] = selector.target;
      if (selector.matchKind) args.push('--match-kind', selector.matchKind);
      if (patch) args.push('--tags', 'fresh');
      for (const route of routes) {
        const diagnostic = await refusal(route, files, args, { op, ...selector, ...(patch && { tags: ['fresh'] }) }, expected.field);
        if (expected.reason) expect(diagnostic).toContain('[' + expected.reason + ']');
        for (const at of expected.coordinates) expect(diagnostic).toContain([at.file, at.line, at.column].join(':'));
      }
    }
  }

  it('reports ambiguous occurrences, missing consent and dependent coordinates', async () => {
    await relationshipRefusal(simple, { ...relation, file: extension }, {
      field: 'occurrence', reason: 'ambiguous-occurrence', coordinates: [
        { file: extension, line: 7, column: 3 }, { file: extension, line: 8, column: 3 },
      ],
    });
    const duplicateRelations = { ...simple, [relations]: edges.replace('}\n', "  app -> other 'reads'\n}\n") };
    await relationshipRefusal(duplicateRelations, selectedRelation, {
      field: 'shared', coordinates: [atRelationship, { file: relations, line: 3, column: 3 }],
    });
    const dependentFile = 'app/model/dependent.c4';
    const hasDependent = { ...simple, [dependentFile]: 'model {\n  other -> app.child\n}\n' };
    const selector = { fqn: 'app', ...selection };
    const m = LikeC4Mutator.fromFiles(hasDependent);
    expect(() => m.removeElementExtend(selector)).toThrow(expect.objectContaining({
      name: 'ReferencedRemovalError', field: 'fqn', references: [expect.objectContaining({ file: dependentFile, line: 2, column: 12 })],
    }));
    expect(m.serialize()).toEqual(hasDependent);
    for (const route of routes) {
      const args = ['remove-element-extend', ...elementFlags, '--file', extension, '--occurrence', '2'];
      const output = await refusal(route, hasDependent, args, { op: 'removeElementExtend', ...selector }, 'fqn');
      expect(output).toContain(dependentFile + ':2:12');
    }
  });

  it('distinguishes proven absence of a selected contribution', async () => {
    const files = { ...simple, [extension]: authored.replace(relFirst + relSecond, '') };
    await relationshipRefusal(files, { ...selectedRelation, occurrence: 1, shared: true }, {
      field: 'source', reason: 'no-applicable-extend', coordinates: [{ ...atRelationship, construct: 'relationship' }],
    });
    const empty = { ...files, [relations]: 'model {}\n' };
    const options = { extend: selection };
    const m = LikeC4Mutator.fromFiles(empty);
    m.addRelationship('app', 'other', 'reads', options);
    const expected = { ...empty, [extension]: empty[extension].replace('    child = service\n', "    child = service\n    -> other 'reads'\n") };
    expect(m.serialize()).toEqual(expected);
    for (const route of routes) {
      const box = sandbox(empty);
      const args = ['add-relationship', '--source', 'app', '--target', 'other', '--label', 'reads', '--extend', JSON.stringify(selection)];
      const applied = await write(box, route, args, { op: 'addRelationship', source: 'app', target: 'other', label: 'reads', ...options });
      expect([applied.code, applied.stderr]).toEqual([0, '']);
      expect(box.snapshot()).toEqual(expected);
    }
  });

  it.each([
    { reason: 'lexical endpoint', target: 'known.leaf', kind: undefined, file: 'app/model/uncertain.c4', line: 4, column: 3,
      text: "model { known = service { leaf = service } }\nmodel { rival = service { leaf = service } }\nmodel {\n  app -> leaf 'reads'\n}\n" },
    { reason: 'winning kind default title', target: 'other', kind: 'calls', file: 'app/model/zz-uncertain.c4', line: 3, column: 5,
      text: 'specification {\n  relationship calls {\n    title\n  }\n}\nmodel { app -[calls]-> other }\n' },
    { reason: 'implicit owner', target: 'other', kind: undefined, file: 'app/model/uncertain.c4', line: 4, column: 5,
      text: "model {\n  app = service\n  extend app {\n    -> other 'reads'\n  }\n}\n" },
  ])('refuses editing a partial relationship set with uncertain $reason', async ({ reason, file, text, target, kind, line, column }) => {
    const connector = kind ? ' -[' + kind + ']-> ' : ' -> ';
    const matching = "app" + connector + target + " 'reads'";
    const block = '  extend ' + matching + ' { #second }\n';
    const chosen = authored.replace(relFirst + relSecond, block);
    const inOwner = reason === 'implicit owner';
    const declaration = '  ' + matching + '\n';
    const withOwner = base.replace('  other = service\n', '  other = service\n' + declaration + block);
    const position = inOwner
      ? { file: main, line: withOwner.slice(0, withOwner.indexOf(declaration)).split('\n').length, column: 3 }
      : atRelationship;
    const files = {
      ...simple,
      [main]: inOwner ? withOwner : kind ? base + "specification { relationship calls { title 'reads' } }\n" : base,
      [extension]: inOwner ? authored.replace(relFirst + relSecond, '') : chosen,
      [relations]: inOwner ? 'model {}\n' : 'model {\n' + declaration + '}\n',
      [file]: text,
    };
    await relationshipRefusal(files, { ...selectedRelation, file: inOwner ? main : extension, position, target, occurrence: 1, matchKind: kind, shared: true }, {
      field: 'source', reason: 'indeterminate-extend-set', coordinates: [{ file, line, column }],
    });
  });

  it.each([
    { issue: 'a lexical endpoint', file: 'app/model/uncertain.c4', line: 2, column: 3, target: 'known.leaf', kind: undefined, title: 'reads',
      text: "model {\n  extend app -> leaf 'reads' { #second }\n}\n",
      roots: 'model { known = service { leaf = service } rival = service { leaf = service } }\n' },
    { issue: 'the kind default title', file: 'app/model/zz-uncertain.c4', line: 3, column: 5, target: 'other', kind: 'calls', title: undefined,
      text: 'specification {\n  relationship calls {\n    title\n  }\n}\n',
      roots: "specification { relationship calls { title 'reads' } }\n" },
    { issue: 'the implicit owner', file: extension, line: 3, column: 3, target: 'other', kind: undefined, title: 'reads',
      text: 'model { app = service }\n', roots: '' },
  ])('refuses an implicit write with an unprovable contribution set because of $issue', async ({ file, line, column, target, kind, title, text, roots }) => {
    const implicitOwner = file === extension;
    const known = "  extend app" + (kind ? ' -[' + kind + ']-> ' : ' -> ') + target + " 'reads' { #first }\n";
    const files = {
      ...simple,
      [main]: base + roots,
      [relations]: 'model {\n' + known + '}\n',
      [extension]: authored.replace(relFirst + relSecond, ''),
      ...(implicitOwner ? { 'app/model/other-owner.c4': text } : { [file]: text }),
    };
    const options = { extend: selection, shared: true, ...(kind && { kind }) };
    const m = LikeC4Mutator.fromFiles(files);
    expect(() => m.addRelationship('app', target, title, options)).toThrow(expect.objectContaining({
      name: 'AuthoredExtendError', field: 'source', reason: 'indeterminate-extend-set',
      related: expect.arrayContaining([expect.objectContaining({ file, line, column })]),
    }));
    expect(m.serialize()).toEqual(files);
    const args = ['add-relationship', '--source', 'app', '--target', target, '--shared', '--extend', JSON.stringify(selection),
      ...(kind ? ['--kind', kind] : []), ...(title ? ['--label', title] : [])];
    for (const route of routes) {
      const output = await refusal(route, files, args, { op: 'addRelationship', source: 'app', target, label: title, ...options }, 'source');
      expect(output).toContain('[indeterminate-extend-set]');
      expect(output).toContain([file, line, column].join(':'));
    }
  });
});
