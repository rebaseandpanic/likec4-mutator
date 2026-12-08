import { expect, it } from 'vitest';
import {
  C4Parser, DeploymentRelationshipAmbiguityError, InvalidWriteError, LikeC4Mutator, LikeC4Workspace,
  type UpdateDeploymentRelationshipPatch,
} from '../../src/index.js';
import { expectDeploymentDecodeError, runDeploymentWrite } from '../helpers/deployment-cli.js';
import { buildLikeC4Model, nativeDeploymentRelation } from '../helpers/likec4-model.js';

const file = 'deployment.c4';
const spec = `specification {
  element service
  deploymentNode zone
  relationship calls { title 'Old default' }
  relationship streams { title 'New default' }
}
model { service api { service first service second } }
`;
const nodes = `deployment {
  zone east {
    zone peer
    zone unit { -> west 'Nested' }
  }
  zone west { db = instanceOf api }
  zone spare
`;
const source = { id: 'east' };
const target = { id: 'west' };

it('U01 changes authored roles in root, nested and extension bodies', { timeout: 120_000 }, async () => {
  const files = { [file]: spec + nodes + `  east -[calls]<-> west 'Root'
  extend east { peer -> west 'Extension' }
}\n` };
  const model = LikeC4Mutator.fromFiles(files);
  const nested = { source: { id: 'east.unit' }, target, title: 'Nested' };
  expect(model.updateDeploymentRelationship(nested, { identity: { source: { id: 'this' } } })).toEqual({ changedFiles: [] });
  expect(model.serialize()).toEqual(files);
  expect(model.updateDeploymentRelationship(nested, { identity: { target: { id: 'spare' } } })).toEqual({ changedFiles: [file] });
  const stillImplicit = model.serialize();
  const implicit = await nativeDeploymentRelation(stillImplicit, file, stillImplicit[file]!.indexOf("-> spare 'Nested'"));
  expect(implicit.source).toMatchObject({ text: null, binding: { deployment: 'east.unit' } });
  expect(implicit.target).toMatchObject({ text: 'spare', binding: { deployment: 'spare' } });

  model.updateDeploymentRelationship({ ...nested, target: { id: 'spare' } }, { identity: { source: { id: 'peer' } } });
  model.updateDeploymentRelationship({ source: target, target: source, kind: 'calls', title: 'Root' }, {
    identity: { source: { id: 'spare' }, bidirectional: false },
  });
  model.updateDeploymentRelationship({ source: { id: 'east.peer' }, target, title: 'Extension' }, {
    identity: { target: { id: 'spare' }, kind: 'streams', kindForm: 'dot' },
  });
  const edited = model.serialize();
  const text = edited[file]!;
  for (const [statement, authoredSource, from, to] of [
    ["peer -> spare 'Nested'", 'peer', 'east.peer', 'spare'],
    ["spare -[calls]-> west 'Root'", 'spare', 'spare', 'west'],
    ["peer .streams spare 'Extension'", 'peer', 'east.peer', 'spare'],
  ] as const) {
    const rel = await nativeDeploymentRelation(edited, file, text.indexOf(statement));
    expect(rel.source).toMatchObject({ text: authoredSource, binding: { deployment: from } });
    expect(rel.target.binding).toMatchObject({ deployment: to });
    expect(rel.diagnostics).toEqual([]);
  }
  expect(text).toContain("zone unit { peer -> spare 'Nested' }");
  expect(text).toContain("extend east { peer .streams spare 'Extension' }");
  expect(text).toContain("\n  spare -[calls]-> west 'Root'\n");
});

type Identity = NonNullable<UpdateDeploymentRelationshipPatch['identity']>;
const forms: readonly [before: string, identity: Identity, after: string, kind: string | undefined, bidirectional: boolean][] = [
  ['->', { kind: 'calls' }, '-[calls]->', 'calls', false],
  ['-[calls]->', { kindForm: 'dot' }, '.calls', 'calls', false],
  ['.calls', { kind: 'streams' }, '.streams', 'streams', false],
  ['.calls', { bidirectional: true }, '-[calls]<->', 'calls', true],
  ['.calls', { kindForm: 'bracket' }, '-[calls]->', 'calls', false],
  ['->', { kindForm: 'bracket' }, '->', undefined, false],
  ['.calls', { kind: null }, '->', undefined, false],
];

it.each(forms)('U01 converts %s with %j into %s and keeps inherited behavior', { timeout: 120_000 }, async (before, identity, after, kind, bidirectional) => {
  const input = spec + nodes + `  east ${before} west 'Picked'\n  east -> spare 'Neighbor'\n}\n`;
  const model = LikeC4Mutator.fromFiles({ [file]: input });
  expect(model.updateDeploymentRelationship({ source, target, title: 'Picked' }, { identity })).toEqual({
    changedFiles: before === after ? [] : [file],
  });
  const files = model.serialize();
  expect(files[file]).toBe(input.replace(`east ${before} west`, `east ${after} west`));
  const native = await buildLikeC4Model(files);
  expect(native.errors).toEqual([]);
  const relation = native.deployments.relations.find(r => r.target.deployment === 'west');
  expect(relation).toMatchObject({ source: { deployment: 'east' }, target: { deployment: 'west' } });
  expect([relation!.kind, relation!.isBidirectional ?? false]).toEqual([kind, bidirectional]);
  expect(native.deployments.relationGetters[relation!.id]?.title).toBe('Picked');
});

it('U01 applies a new kind and text fallback in one edit while preserving authored trivia', { timeout: 120_000 }, async () => {
  const text = '\ufeff' + (spec + nodes + `  east /* keep the link comment */ .calls west 'Owned' { technology 'gRPC' }
  east -> spare 'Neighbor title'
}\n`).replaceAll('\n', '\r\n');
  const model = LikeC4Mutator.fromFiles({ [file]: text });
  expect(model.updateDeploymentRelationship({ source, target, kind: 'calls', title: 'Owned' }, {
    identity: { kind: 'streams' }, title: null,
  })).toEqual({ changedFiles: [file] });
  const files = model.serialize();
  expect(files[file]).toBe(text.replace(".calls west 'Owned'", '.streams west'));
  expect(model.listDeploymentRelationships()).toMatchObject([
    { source: { id: 'east.unit' }, target, title: 'Nested' },
    { kind: 'streams', title: 'New default', technology: 'gRPC' }, { title: 'Neighbor title' },
  ]);
  const native = await buildLikeC4Model({ [file]: files[file]!.slice(1) });
  expect(native.errors).toEqual([]);
  const relation = native.deployments.relations.find(r => r.kind === 'streams');
  expect(relation).toBeDefined();
  expect(native.deployments.relationGetters[relation!.id]).toMatchObject({ title: 'New default', technology: 'gRPC' });
});

const main = 'app/deployment.c4';
const shared = 'shared/deployment.c4';
const provider = 'provider/model.c4';
const imported = {
  [main]: `import remote from 'provider'\n` + spec + nodes.replace('instanceOf api', 'instanceOf remote') + "  east .calls west 'Owned'\n}\n",
  [provider]: 'specification { element service }\nmodel { service remote { service first service second } }\n',
  'other/model.c4': 'specification { element service }\nmodel { service remote { service first service second } }\n',
  [shared]: "deployment { east .calls west 'Owned' }\n",
};
const configs = {
  'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}',
  'provider/likec4.config.json': '{name:"provider"}',
  'other/likec4.config.json': '{name:"other"}',
};

it('U01 retains the physical instance and imported descendant in the original nested scope', { timeout: 120_000 }, async () => {
  const files = { ...imported, [shared]: '', [main]: imported[main].replace('db = instanceOf remote', 'broken = instanceOf missing db = instanceOf remote') };
  const model = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const id = { source: { id: 'east.unit' }, target, title: 'Nested' };
  const into = { id: 'west.db', element: '@provider.remote.first' };
  expect(model.updateDeploymentRelationship(id, { identity: { target: into, kind: 'calls', kindForm: 'dot' } })).toEqual({ changedFiles: [main] });
  const written = { ...files, ...model.serialize() };
  const text = written[main]!;
  const rel = await nativeDeploymentRelation(written, main, text.indexOf(".calls west.db.first 'Nested'"), ['provider', 'other', 'app']);
  expect(rel.source).toMatchObject({ text: null, declaration: { file: main, offset: text.indexOf('zone unit') }, binding: { deployment: 'east.unit' } });
  expect(rel.target.declaration).toEqual({ file: provider, offset: imported[provider].indexOf('service first') });
  expect(rel.target.path).toContainEqual({ file: main, offset: text.indexOf('db = instanceOf remote') });
  expect(model.listDeploymentRelationships({ source: 'east.unit' })).toMatchObject([{ target: into, kind: 'calls', title: 'Nested' }]);
  const second = { id: 'west.db', element: '@provider.remote.second' };
  expect(model.updateDeploymentRelationship({ ...id, target: into }, { identity: { target: second } })).toEqual({ changedFiles: [main] });
  const updated = model.serialize();
  expect(updated).toEqual({ ...written, [main]: text.replace(".calls west.db.first 'Nested'", ".calls west.db.second 'Nested'") });
  const next = await nativeDeploymentRelation(updated, main, updated[main]!.indexOf(".calls west.db.second 'Nested'"), ['provider', 'other', 'app']);
  expect(next.source).toEqual(rel.source);
  expect(next.target.declaration).toEqual({ file: provider, offset: imported[provider].indexOf('service second') });
  expect(next.target.path).toContainEqual({ file: main, offset: updated[main]!.indexOf('db = instanceOf remote') });
  expect(model.listDeploymentRelationships({ source: 'east.unit' })).toMatchObject([{ target: second, kind: 'calls', title: 'Nested' }]);
});

it('U01 keeps a no-op and refuses an actual edit with recovered trailing syntax damage', () => {
  const text = spec + nodes + "  east .calls west 'Owned'\n}\nviews {\n";
  const files = { [file]: text };
  expect(new C4Parser().parse(text).errors.length).toBeGreaterThan(0);
  const m = LikeC4Mutator.fromFiles(files);
  const old = { source, target, title: 'Owned' };
  const before = m.listDeploymentRelationships();
  expect(before.some(r => r.title === 'Owned')).toBe(true);
  expect(m.updateDeploymentRelationship(old, { identity: { source, target, kind: 'calls', kindForm: 'dot', bidirectional: false } }))
    .toEqual({ changedFiles: [] });
  expect(() => m.updateDeploymentRelationship(old, { identity: { kind: 'streams' } })).toThrow(expect.objectContaining({ field: 'identity' }));
  expect(m.serialize()).toEqual(files);
  expect(m.listDeploymentRelationships()).toEqual(before);
});

it('U02 rejects unprovable identity fields and selected occurrences without changing bytes', async () => {
  const files = { ...imported, [main]: imported[main] + 'deployment { zone duplicate zone duplicate }\n' };
  const model = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const old = { source, target, kind: 'calls', title: 'Owned' };
  const selector = { ...old, address: { file: main, occurrence: 1 } };
  const before = model.serialize();
  const originalReads = model.listDeploymentRelationships();
  expect(() => model.updateDeploymentRelationship(old, { identity: { kind: 'streams' } })).toThrow(DeploymentRelationshipAmbiguityError);
  expect(() => model.updateDeploymentRelationship({ ...old, address: { file: shared, occurrence: 1 } }, { identity: { kind: 'streams' } }))
    .toThrow(expect.objectContaining({ field: 'address.file' }));

  const invalid = (['source', 'target'] as const).flatMap(role => [
    [role, null], [role, []], [role + '.id', { id: 'bad..id' }], [role + '.id', { id: 'missing' }],
    [role + '.id', { id: 'duplicate' }], [role + '.element', { id: 'west.db', element: 'bad..element' }],
    [role + '.element', { id: 'west.db', element: '@other.remote.first' }], [role + '.element', { id: 'spare', element: 'api.first' }],
    [role + '.extra', { id: 'spare', extra: true }],
  ].map(([field, endpoint]) => [{ [role]: endpoint }, `identity.${field}`] as const));
  const cases = [
    ...invalid,
    [{}, 'identity'], [{ connector: '->' }, 'identity.connector'],
    [{ kind: 'missing' }, 'identity.kind'], [{ kindForm: 'bad' }, 'identity.kindForm'],
    [{ kind: null, kindForm: 'dot' }, 'identity.kindForm'], [{ bidirectional: true, kindForm: 'dot' }, 'identity.kindForm'],
    [{ source: { id: 'west.db', element: '@provider.remote.first' }, target: { id: 'west.db', element: '@provider.remote.second' } }, 'identity.target'],
    [{ source: { id: 'west.db', element: '@provider.remote.first' }, target }, 'identity.target'],
  ] as const;
  for (const [identity, field] of cases) {
    expect(() => model.updateDeploymentRelationship(selector, { identity: identity as Identity, title: 'Must not publish' }))
      .toThrow(expect.objectContaining({ name: InvalidWriteError.name, field }));
    expect(model.serialize()).toEqual(before);
    expect(model.listDeploymentRelationships()).toEqual(originalReads);
  }
  for (const [identity, field] of [[{ source: [] }, 'identity.source'], [{ target: { id: 'spare', extra: true } }, 'identity.target.extra']] as const) {
    expectDeploymentDecodeError({ op: 'updateDeploymentRelationship', source, target, matchKind: old.kind, matchTitle: old.title, identity }, field);
  }

  const legacy = LikeC4Mutator.fromFiles({ [file]: spec + nodes + "  east .unknown west 'Legacy'\n}\n" });
  expect(legacy.updateDeploymentRelationship({ source, target, title: 'Legacy' }, { title: 'Property only' })).toEqual({ changedFiles: [file] });
  expect(legacy.serialize()[file]).toContain("east .unknown west 'Property only'");
  expect(() => legacy.updateDeploymentRelationship({ source, target, title: 'Property only' }, { identity: { bidirectional: false } }))
    .toThrow(expect.objectContaining({ field: 'identity.kind' }));
});

it('U02 rejects an identity target with an undeclared deployment kind', async () => {
  const text = spec + `deployment {
  zone east
  zone west
  ghost hidden
  east -[calls]-> west 'Owned'
}\n`;
  const files = { [file]: text };
  expect(new C4Parser().parse(text).errors).toEqual([]);
  const native = await buildLikeC4Model(files);
  expect(native.deployments.elements).not.toHaveProperty('hidden');
  expect(native.deployments.relations).toMatchObject([{ kind: 'calls', source: { deployment: 'east' }, target: { deployment: 'west' } }]);

  const proposed = text.replace("west 'Owned'", "hidden 'Owned'");
  const linked = await nativeDeploymentRelation({ [file]: proposed }, file, proposed.indexOf('east -[calls]'));
  expect(linked.target).toMatchObject({
    text: 'hidden', binding: { deployment: 'hidden' }, declaration: { file, offset: proposed.indexOf('ghost hidden') },
  });

  const m = LikeC4Mutator.fromFiles(files);
  const before = m.listDeploymentRelationships();
  expect(before).toMatchObject([{ source, target, kind: 'calls', title: 'Owned' }]);
  expect(m.getDeploymentNode('hidden')).toBeNull();
  expect(() => m.updateDeploymentRelationship({ source, target, kind: 'calls', title: 'Owned' }, {
    identity: { target: { id: 'hidden' } },
  })).toThrow(expect.objectContaining({ name: InvalidWriteError.name, field: 'identity.target.id' }));
  expect(m.serialize()).toEqual(files);
  expect(m.listDeploymentRelationships()).toEqual(before);
});

it('U02 refuses a uniquely named child whose deployment parent has two physical declarations', async () => {
  const text = spec + nodes + "  east -> west 'Owned'\n  zone duplicate { zone only }\n}\ndeployment { zone duplicate }\n";
  const files = { [file]: text };
  const hypothetical = text.replace("east -> west 'Owned'", "east -> only 'Owned'");
  const native = await nativeDeploymentRelation({ [file]: hypothetical }, file, hypothetical.indexOf('east -> only'));
  expect(native.target).toMatchObject({ binding: { deployment: 'duplicate.only' }, declaration: { file, offset: hypothetical.indexOf('zone only') } });
  const m = LikeC4Mutator.fromFiles(files);
  const before = m.listDeploymentRelationships();
  expect(() => m.updateDeploymentRelationship({ source, target, title: 'Owned' }, { identity: { target: { id: 'only' } } }))
    .toThrow(expect.objectContaining({ name: InvalidWriteError.name, field: 'identity.target.id' }));
  expect(m.serialize()).toEqual(files);
  expect(m.listDeploymentRelationships()).toEqual(before);
});

it('U02 refuses an element reached through an instance with duplicate physical providers', async () => {
  const text = spec + nodes + "  east -> west 'Owned'\n}\nmodel { service api }\n";
  const files = { [file]: text };
  const hypothetical = text.replace("east -> west 'Owned'", "east -> west.db.first 'Owned'");
  const native = await nativeDeploymentRelation({ [file]: hypothetical }, file, hypothetical.indexOf('east -> west.db.first'));
  expect(native.target).toMatchObject({ binding: { deployment: 'west.db', element: 'api.first' }, declaration: { file, offset: hypothetical.indexOf('service first') } });
  const m = LikeC4Mutator.fromFiles(files);
  const before = m.listDeploymentRelationships();
  expect(() => m.updateDeploymentRelationship({ source, target, title: 'Owned' }, {
    identity: { target: { id: 'west.db', element: 'api.first' } },
  })).toThrow(expect.objectContaining({ name: InvalidWriteError.name, field: 'identity.target.element' }));
  expect(m.serialize()).toEqual(files);
  expect(m.listDeploymentRelationships()).toEqual(before);
});

it.each(['standalone', 'apply'])('U03 carries independent identity fields and the original selector through %s', { timeout: 120_000 }, async route => {
  const filename = 'z file.c4';
  const earlier = { 'a file.c4': "deployment { zone initial zone drain initial -> drain 'Earlier' }\n" };
  const selector = { source, target, matchKind: 'calls', matchTitle: 'Old default', address: { file: './z file.c4', occurrence: 2 } };
  const flags = [
    '--source', JSON.stringify(source), '--target', JSON.stringify(target), '--match-kind', 'calls', '--match-title', 'Old default',
    '--address', JSON.stringify(selector.address), '--title', 'Patched title', '--json',
  ];
  const command = 'update-deployment-relationship';
  const run = (files: Record<string, string>, identity: Identity | undefined, refused = false) => runDeploymentWrite(files,
    route === 'apply' ? {
      mutations: [{ op: 'updateDeploymentRelationship', ...selector, title: 'Patched title', ...(identity && { identity }) }],
      output: refused ? 'existing' : undefined,
    } : {
      command, flags: [...flags, ...(identity ? ['--identity', JSON.stringify(identity)] : [])], output: refused ? 'existing' : undefined,
    });
  for (const [identity, current, result, expectedSource, expectedTarget, expectedKind, bidirectional] of [
    [{ source: { id: 'spare' } }, '-[calls]->', 'spare -[calls]-> west', 'spare', 'west', 'calls', false],
    [{ target: { id: 'spare' } }, '-[calls]->', 'east -[calls]-> spare', 'east', 'spare', 'calls', false],
    [{ kind: 'streams' }, '-[calls]->', 'east -[streams]-> west', 'east', 'west', 'streams', false],
    [{ kind: null }, '-[calls]->', 'east -> west', 'east', 'west', undefined, false],
    [{ kindForm: 'dot' }, '-[calls]->', 'east .calls west', 'east', 'west', 'calls', false],
    [{ bidirectional: true }, '.calls', 'east -[calls]<-> west', 'east', 'west', 'calls', true],
    [{ bidirectional: false }, '-[calls]<->', 'east -[calls]-> west', 'east', 'west', 'calls', false],
    [undefined, '-[calls]->', 'east -[calls]-> west', 'east', 'west', 'calls', false],
  ] as const) {
    const input = { ...earlier, [filename]: spec + nodes + `  east -[calls]-> west\n  west -> spare 'Neighbor'\n  east ${current} west\n}\n` };
    const output = await run(input, identity);
    expect(output.code, output.stderr).toBe(0);
    const expected = input[filename].replace(`  east ${current} west\n}\n`, `  ${result} 'Patched title'\n}\n`);
    expect(output.files).toEqual({ ...input, [filename]: expected });
    if (identity && 'target' in identity) {
      const native = await nativeDeploymentRelation(output.files, filename, expected.indexOf(`${result} 'Patched title'`));
      expect(native.source.declaration).toEqual({ file: filename, offset: expected.indexOf('zone east') });
      expect(native.target.declaration).toEqual({ file: filename, offset: expected.indexOf('zone spare') });
    }
    const actual = LikeC4Mutator.fromFiles(output.files).listDeploymentRelationships().find(r => r.title === 'Patched title');
    expect(actual).toMatchObject({ source: { id: expectedSource }, target: { id: expectedTarget }, bidirectional });
    expect(actual?.kind).toBe(expectedKind);
    if (route === 'standalone') expect(JSON.parse(output.stdout)).toEqual({ operation: 'updateDeploymentRelationship', result: { changedFiles: [filename] } });
    else expect(output.stdout).toContain('Applied 1 mutation');
  }
  const input = { [filename]: spec + nodes + "  east .calls west\n  west -> spare 'Neighbor'\n  east .calls west\n}\n" };
  for (const [identity, field] of [
    [{ source: { id: 'missing' } }, 'source.id'],
    [{ target: { id: 'spare', element: 'api.first' } }, 'target.element'],
  ] as const) {
    const denied = await run(input, identity, true);
    expect([denied.code, denied.stdout]).toEqual([1, '']);
    expect(denied.stderr).toContain(`${route === 'apply' ? 'mutations[0].' : '--'}identity.${field}:`);
    expect(denied.files).toEqual(input);
    expect(denied.output).toEqual({ 'sentinel.txt': 'keep' });
  }
});
