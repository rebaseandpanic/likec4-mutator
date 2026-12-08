import { expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Mutator, LikeC4Workspace, type AddDeploymentRelationshipOpts, type DeploymentEndpoint } from '../../src/index.js';
import { expectDeploymentDecodeError, runDeploymentWrite } from '../helpers/deployment-cli.js';
import { buildLikeC4Model, nativeDeploymentRelation } from '../helpers/likec4-model.js';

const file = 'primary.c4';
const side = 'selected.c4';
const files = {
  [file]: `specification {
  element service
  deploymentNode zone
  relationship calls { title 'Inherited' technology 'gRPC' }
}
model { service api }
deployment {
  zone east {
    // retain this comment and the sibling
    title 'East'
    zone existing
    idle = instanceOf api
    zone worker
  }
  zone west {
    db = instanceOf api
  }
  zone peer
}
`,
  [side]: 'deployment { extend east { zone remote } }\n',
};
const target = { id: 'west' };
const extend = { node: 'east', file: side };
const root = { id: 'east' };
const nested = { id: 'east.worker' };
const extended = { id: 'remote' };
const placements = [
  { source: root, opts: { placement: 'top', file: side }, file: side, written: 'east', id: 'east' },
  { source: nested, opts: { placement: 'nested' }, file, written: null, id: 'east.worker' },
  { source: extended, opts: { extend }, file: side, written: 'remote', id: 'east.remote' },
] as const;

function transport(route: string, source: DeploymentEndpoint, target: DeploymentEndpoint, opts: object, output?: 'existing') {
  if (route === 'apply') return { mutations: [{ op: 'addDeploymentRelationship', source, target, ...opts }], output };
  const names: Record<string, string> = { kindForm: 'kind-form' };
  const flags = ['--source', JSON.stringify(source), '--target', JSON.stringify(target)];
  for (const [key, value] of Object.entries(opts)) {
    flags.push(`--${names[key] ?? key}`);
    if (value !== true) flags.push(typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  return { command: 'add-deployment-relationship', flags, output };
}

async function expectRelationship(result: Record<string, string>, location: { file: string; written: string | null; id: string }, connector: string) {
  const statement = `${location.written === null ? '' : location.written + ' '}${connector} west`;
  const offset = result[location.file]!.indexOf(statement);
  expect(offset).toBeGreaterThanOrEqual(0);
  const linked = await nativeDeploymentRelation(result, location.file, offset);
  expect(linked.source).toMatchObject({ text: location.written, binding: { deployment: location.id } });
  expect(linked.target).toMatchObject({ text: 'west', binding: { deployment: 'west' } });
  expect(linked.diagnostics).toEqual([]);
  const native = await buildLikeC4Model(result);
  expect(native.errors).toEqual([]);
  expect(native.deployments.relations).toHaveLength(1);
  const [relation] = native.deployments.relations;
  expect(relation).toMatchObject({ kind: 'calls', source: { deployment: location.id }, target: { deployment: 'west' } });
  expect(relation!.isBidirectional ?? false).toBe(false);
  expect(native.deployments.relationGetters[relation!.id]).toMatchObject({ title: 'Inherited', technology: 'gRPC' });
  const mutator = LikeC4Mutator.fromFiles(result);
  expect(mutator.removeDeploymentRelationship({ source: { id: location.id }, target, kind: 'calls', title: 'Inherited' }))
    .toEqual({ removedRelationships: [{ source: { id: location.id }, target, title: 'Inherited' }] });
}

it.each(['sdk', 'standalone', 'apply'])('D01 selects a deployment connector and placement in %s', { timeout: 120_000 }, async route => {
  for (const { opts, source, ...site } of placements) {
    for (const kindForm of ['dot', 'bracket', undefined] as const) {
      const options = { ...opts, kind: 'calls', ...(kindForm === undefined ? {} : { kindForm }) };
      let written: Record<string, string>;
      if (route === 'sdk') {
        const mutator = LikeC4Mutator.fromFiles(files);
        mutator.addDeploymentRelationship(source, target, options);
        written = mutator.serialize();
      } else {
        const result = await runDeploymentWrite(files, transport(route, source, target, options));
        expect(result.code, result.stderr).toBe(0);
        written = result.files;
      }
      await expectRelationship(written, site, kindForm === 'dot' ? '.calls' : '-[calls]->');
    }
  }
  const defaultRoot = route === 'sdk' ? (() => {
    const mutator = LikeC4Mutator.fromFiles(files);
    mutator.addDeploymentRelationship(root, target, { kind: 'calls' });
    return mutator.serialize();
  })() : (await runDeploymentWrite(files, transport(route, root, target, { kind: 'calls' }))).files;
  expect(defaultRoot[side]).toBe(files[side]);
  expect(defaultRoot[file]).toContain('east -[calls]-> west');
});

it.each(['sdk', 'standalone', 'apply'])('D02 preserves the physical nested owner and relative target in %s', { timeout: 120_000 }, async route => {
  const early = "peer -> west 'Earlier root relation'";
  const existing = "-> peer 'Earlier body relation'";
  const seeded = { ...files, [file]: files[file]
    .replace('deployment {\n', `deployment {\n  ${early}\n`)
    .replace('    zone existing\n', `    zone existing\n    ${existing}\n`) };
  for (const [id, ownerFile, header, relativeTarget, targetId] of [
    ['east.worker', file, 'zone worker', 'idle', 'east.idle'],
    ['east.idle', file, 'idle = instanceOf api', 'worker', 'east.worker'],
    ['east', file, 'zone east', 'west', 'west'],
    ['east.remote', side, 'zone remote', 'worker', 'east.worker'],
  ] as const) {
    const options = { placement: 'nested', title: 'New relationship' } as const;
    let written: Record<string, string>;
    if (route === 'sdk') {
      const mutator = LikeC4Mutator.fromFiles(seeded);
      mutator.addDeploymentRelationship({ id }, { id: relativeTarget }, options);
      written = mutator.serialize();
    } else {
      const result = await runDeploymentWrite(seeded, transport(route, { id }, { id: relativeTarget }, options));
      expect(result.code, result.stderr).toBe(0);
      written = result.files;
    }
    const body = written[ownerFile]!;
    const relation = await nativeDeploymentRelation(written, ownerFile, body.indexOf(`-> ${relativeTarget} 'New relationship'`));
    expect(relation.source).toMatchObject({ text: null, binding: { deployment: id }, declaration: { file: ownerFile, offset: body.indexOf(header) } });
    expect(relation.target).toMatchObject({ text: relativeTarget, binding: { deployment: targetId } });
    expect(relation.diagnostics).toEqual([]);
    expect(written[file]).toContain("// retain this comment and the sibling\n    title 'East'\n    zone existing");
    if (id === 'east') {
      expect(written).toEqual({ ...seeded, [file]: seeded[file].replace('    zone worker\n  }\n',
        "    zone worker\n    -> west 'New relationship'\n  }\n") });
      expect(relation.target.declaration).toEqual({ file, offset: body.indexOf('zone west') });
      for (const [statement, from, to] of [[early, 'peer', 'west'], [existing, 'east', 'peer']] as const) {
        const before = await nativeDeploymentRelation(seeded, file, seeded[file].indexOf(statement));
        const after = await nativeDeploymentRelation(written, file, body.indexOf(statement));
        expect(after.range).toEqual(before.range);
        for (const [relation, contents] of [[before, seeded[file]], [after, body]] as const) {
          expect(relation.source).toMatchObject({
            binding: { deployment: from }, declaration: { file, offset: contents.indexOf(`zone ${from}`) },
          });
          expect(relation.target).toMatchObject({
            binding: { deployment: to }, declaration: { file, offset: contents.indexOf(`zone ${to}`) },
          });
        }
      }
    }
  }
});

const appFile = 'app/main.c4';
const providerFile = 'provider/model.c4';
const importedFiles = {
  [appFile]: `import remote from 'provider'\n${files[file].replace('db = instanceOf api', 'broken = instanceOf missing\n    db = instanceOf remote')}`,
  [providerFile]: 'specification { element service }\nmodel { service remote { service leaf } }\n',
  'other/model.c4': 'specification { element service }\nmodel { service remote { service leaf } }\n',
  'shared/extra.c4': 'deployment { zone foreign }\n',
};
const configs = {
  'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}',
  'provider/likec4.config.json': '{name:"provider"}',
  'other/likec4.config.json': '{name:"other"}',
};

it('D02 links to the physical local instance and the intended imported descendant', { timeout: 120_000 }, async () => {
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: importedFiles, configs });
  const model = workspace.bind('app');
  model.addDeploymentRelationship(nested, { id: 'west.db', element: '@provider.remote.leaf' }, { placement: 'nested' });
  const written = { ...importedFiles, ...model.serialize() };
  const statement = '-> west.db.leaf';
  const local = written[appFile]!;
  const native = await nativeDeploymentRelation(written, appFile, local.indexOf(statement), ['provider', 'other', 'app']);
  expect(native.source).toMatchObject({ text: null, binding: { deployment: 'east.worker' } });
  expect(native.target.declaration).toEqual({ file: providerFile, offset: importedFiles[providerFile].indexOf('service leaf') });
  expect(native.target.path).toContainEqual({ file: appFile, offset: local.indexOf('db = instanceOf remote') });
  expect(model.listDeploymentRelationships()).toMatchObject([{
    source: { id: 'east.worker' }, target: { id: 'west.db', element: '@provider.remote.leaf' },
  }]);
});

const invalidPlacement = [
  [{ placement: 'top', extend }, 'extend'], [{ placement: 'top', file, extend }, 'extend'],
  [{ placement: 'nested', file, extend }, 'file'], [{ placement: 'nested', extend }, 'extend'],
  [{ file, extend }, 'file'], [{ placement: 'side' }, 'placement'], [{ kindForm: 'curly' }, 'kindForm'],
  [{ kindForm: 'dot' }, 'kindForm'], [{ kind: 'calls', kindForm: 'dot', bidirectional: true }, 'kindForm'],
  [{ kind: 'unknown', kindForm: 'dot' }, 'kind'],
  [{ extend: 42 }, 'extend'],
] as const;

it.each(invalidPlacement)('D03 refuses deployment creation %j on %s before publishing', async (opts, field) => {
  const model = LikeC4Mutator.fromFiles(files);
  expect(() => model.addDeploymentRelationship(root, target, opts as AddDeploymentRelationshipOpts))
    .toThrow(expect.objectContaining({ name: InvalidWriteError.name, field }));
  expect(model.serialize()).toEqual(files);
  expect(model.listDeploymentRelationships()).toEqual([]);
  if ('extend' in opts && typeof opts.extend === 'number') {
    expectDeploymentDecodeError({ op: 'addDeploymentRelationship', source: root, target, ...opts }, field);
  }
  for (const route of ['standalone', 'apply']) {
    const denied = await runDeploymentWrite(files, transport(route, root, target, opts, 'existing'));
    expect([denied.code, denied.stdout]).toEqual([1, '']);
    expect(denied.stderr).toContain(route === 'apply' ? `mutations[0].${field}:` : `--${field.replace('kindForm', 'kind-form')}:`);
    expect(denied.files).toEqual(files);
    expect(denied.output).toEqual({ 'sentinel.txt': 'keep' });
  }
});

it('D04 refuses an unprovable owner, hierarchy or target and keeps bytes and reads', async () => {
  const withShadow = importedFiles[appFile].replace('    zone existing\n', '    zone existing\n    zone other\n')
    .replace('  zone peer\n', '  zone peer\n  zone other\n');
  const invalid = { ...importedFiles, 'app/isolated.c4': 'deployment { zone isolated }\n', [appFile]: withShadow +
    'deployment { zone duplicate zone duplicate ghost hidden zone unresolved { broken = instanceOf missing } }\n' };
  const model = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: invalid, configs })).bind('app');
  const before = model.serialize();
  const existing = model.listDeploymentRelationships();
  expect(model.getDeploymentNode('foreign')).toMatchObject({ id: 'foreign' });
  expect(model.getDeploymentNode('hidden')).toBeNull();
  expect(model.getDeploymentNode('other')).toMatchObject({ id: 'other' });
  expect(model.getDeploymentNode('east.other')).toMatchObject({ id: 'east.other' });
  const invalidPairs: Array<[DeploymentEndpoint, DeploymentEndpoint, string]> = [
    [{ id: 'absent' }, target, 'source.id'], [{ id: 'duplicate' }, target, 'source.id'],
    [{ id: 'foreign' }, target, 'source.id'], [{ id: 'hidden' }, target, 'source.id'],
    [{ id: 'unresolved.broken' }, target, 'source.id'],
    [{ id: 'east.idle', element: 'api.leaf' }, target, 'source.element'],
    [nested, { id: 'absent' }, 'target.id'], [{ id: 'isolated' }, { id: 'idle' }, 'target.id'],
    [nested, { id: 'hidden' }, 'target.id'],
    [nested, { id: 'this' }, 'target'], [{ id: 'east.idle' }, { id: 'this' }, 'target'],
    [root, { id: 'other' }, 'target'],
    [nested, { id: 'east.worker' }, 'target'], [nested, { id: 'east' }, 'target'],
    [nested, { id: 'west.db', element: '@other.remote.leaf' }, 'target.element'],
  ];
  for (const [source, target, field] of invalidPairs) {
    expect(() => model.addDeploymentRelationship(source, target, { placement: 'nested' }))
      .toThrow(expect.objectContaining({ name: InvalidWriteError.name, field }));
    expect(model.serialize()).toEqual(before);
    expect(model.listDeploymentRelationships()).toEqual(existing);
  }
});

it('D04 attributes a nested deployment refusal to its source in a damaged destination file', () => {
  const input = { ...files, [file]: files[file] + 'views {\n' };
  const m = LikeC4Mutator.fromFiles(input);
  expect(m.getDeploymentNode(nested.id)).toMatchObject({ id: nested.id });
  expect(m.getDeploymentNode(target.id)).toMatchObject({ id: target.id });
  expect(() => m.addDeploymentRelationship(nested, target, { placement: 'nested' }))
    .toThrow(expect.objectContaining({ name: InvalidWriteError.name, field: 'source.id' }));
  expect(m.serialize()).toEqual(input);
  expect(m.listDeploymentRelationships()).toEqual([]);
});

it('D04 refuses a uniquely linked terminal under a duplicate parent in both proven placements', async () => {
  const input = { ...files, [file]: files[file] + 'deployment { zone duplicate { zone only } }\ndeployment { zone duplicate }\n' };
  const hypothetical = input[file].replace('zone worker', 'zone worker { -> only }');
  const native = await nativeDeploymentRelation({ ...input, [file]: hypothetical }, file, hypothetical.indexOf('-> only'));
  expect(native.target).toMatchObject({ binding: { deployment: 'duplicate.only' }, declaration: { file, offset: hypothetical.indexOf('zone only') } });
  const m = LikeC4Mutator.fromFiles(input);
  for (const [source, options] of [[nested, { placement: 'nested' }], [extended, { extend }]] as const) {
    expect(() => m.addDeploymentRelationship(source, { id: 'only' }, options)).toThrow(expect.objectContaining({ field: 'target.id' }));
    expect(m.serialize()).toEqual(input);
    expect(m.listDeploymentRelationships()).toEqual([]);
  }
});
