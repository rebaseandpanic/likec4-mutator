import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { expect, it } from 'vitest';
import { C4Parser, LikeC4Mutator, LikeC4Workspace, type UpdateRelationshipPatch } from '../../src/index.js';
import { expectDeploymentDecodeError, runDeploymentWrite } from '../helpers/deployment-cli.js';
import { buildLikeC4Model, linkedCatalogueReferences, nativeLogicalProjects, plainText } from '../helpers/likec4-model.js';

const file = 'model.c4';
const spec = `specification {
  element sys
  relationship one { description 'old kind' }
  relationship two { description 'new kind' }
  relationship default
}\n`;
const ends = { source: 'a', target: 'b' };
const declarations = 'a = sys { leaf = sys }\n  b = sys\n  c = sys\n  d = sys';
const model = (relations: string) => spec + `model {\n  ${declarations}\n  ${relations}\n}\n`;
const applicability = (lines: readonly string[]) => lines.filter(line => line.includes('This extend does not match any relation'));

it('I01 changes only the second authored relationship at its exact position', async () => {
  const first = 'first.c4';
  const text = "model {\n  a -> b 'reads'\n  a -> b 'reads'\n}\n";
  const files = { 'elements.c4': model(''), [first]: text, [file]: text };
  const m = LikeC4Mutator.fromFiles(files);
  const selected = { ...ends, position: { file, line: 3, column: 3 } };
  expect(m.updateRelationship(selected, { identity: { target: 'c' } })).toEqual({ changedFiles: [file] });
  const changed = "model {\n  a -> b 'reads'\n  a -> c 'reads'\n}\n";
  expect(m.serialize()).toEqual({ ...files, [file]: changed });
  const refs = (await linkedCatalogueReferences(m.serialize(), { declarationLocations: true }))
    .filter(ref => ref.role === 'relationship-endpoint');
  const physicalEnds = (file: string) => refs.filter(ref => ref.file === file).map(({ target, declaration }) => [target, declaration]);
  const declaration = (name: string) => [{ model: name }, { file: 'elements.c4', offset: files['elements.c4'].indexOf(`${name} = sys`) }];
  expect(physicalEnds(first)).toEqual(['a', 'b', 'a', 'b'].map(declaration));
  expect(physicalEnds(file)).toEqual(['a', 'b', 'a', 'c'].map(declaration));
});

it('I01 returns an exact identity no-op before parsing unrelated damage', () => {
  const text = model("a -[one]-> b 'reads'") + 'views {\n';
  const files = { [file]: text };
  expect(new C4Parser().parse(text).errors.length).toBeGreaterThan(0);
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.getRelationships()).toMatchObject([{ sourceFqn: 'a', targetFqn: 'b', kind: 'one', title: 'reads' }]);
  expect(m.updateRelationship(ends, { identity: { ...ends, kind: 'one', bidirectional: false } })).toEqual({ changedFiles: [] });
  expect(m.serialize()).toEqual(files);
});

it('I01 keeps an implicit source when the same owner is explicitly requested', async () => {
  const owner = 'elements.c4';
  const text = "model { extend a { -> b 'reads' } }\n";
  const files = { [owner]: model(''), [file]: text };
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.updateRelationship(ends, { identity: { source: 'a' }, description: 'Same owner' })).toEqual({ changedFiles: [file] });
  const edited = m.serialize();
  expect(edited[file]).toContain("extend a { -> b 'reads'");
  expect(edited[owner]).toBe(files[owner]);
  const native = (await linkedCatalogueReferences(edited, { declarationLocations: true })).filter(ref => ref.file === file);
  expect(native).toMatchObject([
    { role: 'extend-element-target', text: 'a', target: { model: 'a' } },
    { role: 'relationship-endpoint', text: 'b', target: { model: 'b' }, declaration: { file: owner, offset: files[owner].indexOf('b = sys') } },
  ]);
  const computed = await buildLikeC4Model(edited);
  expect(computed.errors).toEqual([]);
  expect(computed.relations).toMatchObject([{ source: { model: 'a' }, target: { model: 'b' } }]);
  expect(m.getRelationships()).toMatchObject([{ sourceFqn: 'a', targetFqn: 'b', description: 'Same owner' }]);
});

it.each([
  { container: 'root', text: `model { ${declarations} a <-> b 'reads' }`, middle: 'a -> c', final: 'd -> c' },
  { container: 'declaration', text: `model { a = sys { <-> b 'reads' } b = sys c = sys d = sys }`, middle: '-> c', final: 'd -> c' },
  { container: 'extension', text: `model { a = sys b = sys c = sys d = sys extend a { <-> b 'reads' } }`, middle: '-> c', final: 'd -> c' },
])('I01 edits authored roles in the original $container', async ({ text, middle, final }) => {
  const view = 'views { view context { include a -> b } dynamic view sequence { a -> b } }\n';
  const m = LikeC4Mutator.fromFiles({ [file]: spec + text, 'views.c4': view });
  expect(m.updateRelationship({ source: 'b', target: 'a' }, { identity: { target: 'c', bidirectional: false } })).toEqual({ changedFiles: [file] });
  expect(m.serialize()[file]).toBe(spec + text.replace(/(?:a )?<-> b/, middle));
  const selected = { source: 'a', target: 'c' };
  expect(m.updateRelationship(selected, { identity: { source: 'd' } })).toEqual({ changedFiles: [file] });
  expect(m.serialize()[file]).toBe(spec + text.replace(/(?:a )?<-> b/, final));
  expect(m.serialize()['views.c4']).toBe(view);
  const links = await linkedCatalogueReferences(m.serialize(), { declarationLocations: true });
  expect(links.filter(link => link.role === 'relationship-endpoint').map(link => link.target)).toEqual([{ model: 'd' }, { model: 'c' }]);
});

it('I01 keeps the physical imported target when editing its other endpoint', async () => {
  const owner = 'app/model.c4';
  const files = {
    [owner]: "import remote from 'alpha'\n" + spec + 'model { a = sys c = sys a -> remote.leaf }',
    'app/other.c4': "import remote from 'beta'\nmodel { }",
    'alpha/model.c4': spec + 'model { remote = sys { leaf = sys } }',
    'beta/model.c4': spec + 'model { remote = sys { leaf = sys } }',
  };
  const projects = ['app', 'alpha', 'beta'].map(name => ({ root: name, config: { name } }));
  const configs = Object.fromEntries(projects.map(({ root, config }) => [root + '/likec4.config.json', JSON.stringify(config)]));
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(app.updateRelationship({ source: 'a', target: '@alpha.remote.leaf' }, { identity: { source: 'c' } })).toEqual({ changedFiles: [owner] });
  expect(app.serialize()[owner]).toContain('c -> remote.leaf');
  const refs = await linkedCatalogueReferences(app.serialize(), { configuredProjects: projects, declarationLocations: true });
  expect(refs.filter(ref => ref.file === owner && ref.role === 'relationship-endpoint').map(ref => ref.declaration?.file))
    .toEqual([owner, 'alpha/model.c4']);
});

it.skipIf(sep === '\\')('I01 keeps literal backslash and directory paths distinct during a bound identity edit', async () => {
  const selected = 'app/dir/d.c4';
  const neighbor = 'app/dir\\d.c4';
  const files = {
    [selected]: spec + "model { a = sys b = sys a -> b 'Picked' }\n",
    [neighbor]: "model { c = sys d = sys c -> d 'Neighbor' }\n",
  };
  const root = mkdtempSync(join(tmpdir(), 'lc4m-identity-paths-'));
  try {
    mkdirSync(dirname(join(root, selected)), { recursive: true });
    writeFileSync(join(root, 'app/likec4.config.json'), '{"name":"app"}');
    for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
    const workspace = await LikeC4Workspace.fromDirectory(root);
    expect(workspace.select('app').editableFiles.toSorted()).toEqual([selected, neighbor].toSorted());
    const mutator = workspace.bind('app');
    const recorded = (sources: Record<string, string>) => linkedCatalogueReferences(sources, { projects: ['app'], declarationLocations: true });
    const before = await recorded(files);
    expect(mutator.updateRelationship({ source: 'a', target: 'b', matchTitle: 'Picked' }, { identity: { target: 'd' } }))
      .toEqual({ changedFiles: [selected] });
    const after = mutator.serialize();
    expect(after).toEqual({ ...files, [selected]: files[selected].replace('a -> b', 'a -> d') });
    const references = await recorded(after);
    const inSelected = (entries: typeof references) => entries.filter(ref => ref.file === selected && ref.role === 'relationship-endpoint')
      .map(({ text, target, declaration }) => [text, target, declaration]);
    const a = ['a', { model: 'a' }, { file: selected, offset: files[selected].indexOf('a = sys') }];
    expect(inSelected(before)).toEqual([a, ['b', { model: 'b' }, { file: selected, offset: files[selected].indexOf('b = sys') }]]);
    expect(inSelected(references)).toEqual([a, ['d', { model: 'd' }, { file: neighbor, offset: files[neighbor].indexOf('d = sys') }]]);
    expect(references.filter(ref => ref.file === neighbor)).toEqual(before.filter(ref => ref.file === neighbor));
    expect(() => LikeC4Mutator.fromFiles(files)).toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it('I02 rewrites two applicable headers and keeps the block emptied by the same patch', async () => {
  const files = {
    [file]: model("a -[one]<-> b 'reads'"),
    'first.c4': "model { extend b -[one]<-> a 'reads' { metadata { owner 'ops' } } }\n",
    'second.c4': "model { extend a -[one]<-> b 'reads' { metadata { clear 'old' } } }\n",
  };
  const mutator = LikeC4Mutator.fromFiles(files);
  const matchFiles = () => mutator.getRelationships()[0]?.extendedBy?.map(item => item.address?.file).sort();
  expect(matchFiles()).toEqual(['first.c4', 'second.c4']);
  const result = mutator.updateRelationship({ source: 'b', target: 'a' }, {
    identity: { kind: 'two', kindForm: 'dot', bidirectional: false }, label: null, metadata: { clear: null },
  });
  expect([...result.changedFiles].sort()).toEqual(['first.c4', file, 'second.c4']);
  const after = mutator.serialize();
  expect(after[file]).toBe(model('a .two b'));
  expect(after['first.c4']).toContain("extend a -[two]-> b { metadata { owner 'ops' } }");
  expect(after['second.c4']).toMatch(/extend a -\[two\]-> b\s*\{\s*\}/);
  expect(matchFiles()).toEqual(['first.c4', 'second.c4']);
  const native = await buildLikeC4Model(after);
  expect(native.relations.map(relation => [relation.metadata?.owner, relation.metadata?.clear, plainText(relation.description)]))
    .toEqual([['ops', undefined, 'new kind']]);
  expect(applicability(native.diagnostics)).toEqual([]);
});

it('I02 rewrites owned attachments while preserving the shared file in both projects', { timeout: 120_000 }, async () => {
  const owner = 'app/model.c4';
  const first = 'app/first.c4';
  const second = 'app/second.c4';
  const shared = 'shared/control.c4';
  const files = {
    [owner]: model("a -[one]<-> b 'reads'").slice(spec.length),
    [first]: "model { extend b -[one]<-> a 'reads' { metadata { owner 'ops' } } }\n",
    [second]: "model { extend a -[one]<-> b 'reads' { metadata { clear 'old' } } }\n",
    [shared]: spec + "model { left = sys right = sys left -> right 'Shared' extend left -> right 'Shared' { metadata { owner 'shared' } } }\n",
    'guest/model.c4': 'model { guest = sys }\n',
  };
  const projects = ['app', 'guest'].map(name => ({ root: name, config: { name, include: { paths: ['../shared'] } } }));
  const configs = Object.fromEntries(projects.map(({ root, config }) => [root + '/likec4.config.json', JSON.stringify(config)]));
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  expect(workspace.select('app').editableFiles.toSorted()).toEqual([first, owner, second]);
  expect(workspace.select('guest').editableFiles).toEqual(['guest/model.c4']);
  expect(workspace.select('app').files).toContain(shared);
  expect(workspace.select('guest').files).toContain(shared);

  const app = workspace.bind('app');
  const attached = () => app.getRelationships().find(relation => relation.sourceFqn === 'a' && relation.targetFqn === 'b')!
    .extendedBy!.map(({ address, sourceRange }) => [address?.file, address?.occurrence, sourceRange?.offset]);
  const sites = [first, second].map(file => [file, 1, files[file]!.indexOf('extend ')]);
  const before = await nativeLogicalProjects(files, projects);
  const bindings = (project: typeof before.app, file: string) => project.bindings.filter(reference => reference.file === file)
    .map(({ text, target, declaration }) => [text, target, declaration?.file]);
  expect(attached()).toEqual(sites);
  expect(bindings(before.app, first)).toEqual([['b', { model: 'b' }, owner], ['a', { model: 'a' }, owner]]);
  expect(bindings(before.app, second)).toEqual([['a', { model: 'a' }, owner], ['b', { model: 'b' }, owner]]);

  const result = app.updateRelationship({ source: 'b', target: 'a' }, {
    identity: { kind: 'two', kindForm: 'dot', bidirectional: false }, label: null, metadata: { clear: null },
  });
  expect(result.changedFiles.toSorted()).toEqual([first, owner, second]);
  expect(attached()).toEqual(sites);
  const written = app.serialize();
  expect(written[owner]).toContain('a .two b');
  expect(written[first]).toContain("extend a -[two]-> b { metadata { owner 'ops' } }");
  expect(written[second]).toMatch(/extend a -\[two\]-> b\s*\{\s*\}/);
  expect(written[shared]).toBe(files[shared]);
  const after = await nativeLogicalProjects({ ...files, ...written }, projects);
  expect(after.guest).toEqual(before.guest);
  expect(bindings(after.app, shared)).toEqual(bindings(before.app, shared));
  expect(bindings(after.app, first)).toEqual([['a', { model: 'a' }, owner], ['b', { model: 'b' }, owner]]);
  expect(bindings(after.app, second)).toEqual(bindings(after.app, first));
  expect(after.app.warnings).toEqual([]);
  expect(after.app.relations.filter(relation => relation.file === owner).map(relation =>
    [relation.source, relation.target, relation.metadata?.owner, relation.metadata?.clear, plainText(relation.description)]))
    .toEqual([[{ model: 'a' }, { model: 'b' }, 'ops', undefined, 'new kind']]);
  expect(after.app.relations.filter(relation => relation.file === shared)).toEqual(before.app.relations.filter(relation => relation.file === shared));
});

it('I03 retains the default-fingerprint extension and refuses unrelated new membership', async () => {
  const ext = "model { extend a -> b 'reads' { metadata { owner 'ops' } } extend a -> c 'reads' { metadata { owner 'other' } } }";
  const mutator = LikeC4Mutator.fromFiles({ [file]: model("a -[default]-> b 'reads'"), 'ext.c4': ext });
  expect(mutator.updateRelationship(ends, { identity: { kind: null } })).toEqual({ changedFiles: [file] });
  const after = mutator.serialize();
  expect(after).toEqual({ [file]: model("a -> b 'reads'"), 'ext.c4': ext });
  expect(mutator.getRelationships()[0]?.extendedBy).toMatchObject([{ address: { file: 'ext.c4', occurrence: 1 } }]);
  expect((await buildLikeC4Model(after)).relations[0]?.metadata?.owner).toBe('ops');
  expect(() => mutator.updateRelationship(ends, { identity: { target: 'c' } })).toThrow(expect.objectContaining({ field: 'identity' }));
  expect(mutator.serialize()).toEqual(after);
});

it('I03 keeps a shared read-only header on a spelling-only edit and I04 refuses a necessary shared rewrite', async () => {
  const appFile = 'app/model.c4';
  const guestFile = 'guest/model.c4';
  const shared = 'shared/model.c4';
  const files = {
    [appFile]: "model { a -[one]-> b 'reads' }\n",
    [guestFile]: "model { a -[one]-> b 'reads' }\n",
    [shared]: model("extend a -[one]-> b 'reads' { metadata { owner 'ops' } }"),
  };
  const projects = ['app', 'guest'].map(name => ({ root: name, config: { name, include: { paths: ['../shared'] } } }));
  const configs = Object.fromEntries(projects.map(({ root, config }) => [root + '/likec4.config.json', JSON.stringify(config)]));
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  expect(workspace.select('app').editableFiles).toEqual([appFile]);
  expect(workspace.select('guest').editableFiles).toEqual([guestFile]);
  for (const name of ['app', 'guest']) expect(workspace.select(name).files).toContain(shared);
  const app = workspace.bind('app');
  const before = await nativeLogicalProjects(files, projects);
  expect(app.getRelationships()[0]?.extendedBy).toMatchObject([{ address: { file: shared, occurrence: 1 } }]);
  expect(app.updateRelationship(ends, { identity: { kindForm: 'dot' } })).toEqual({ changedFiles: [appFile] });
  const written = app.serialize();
  expect(written[appFile]).toBe("model { a .one b 'reads' }\n");
  expect(written[shared]).toBe(files[shared]);
  const verified = await nativeLogicalProjects({ ...files, ...written }, projects);
  expect(verified.guest).toEqual(before.guest);
  expect(verified.app.relations.map(({ file, offset, metadata }) => [file, offset, metadata?.owner]))
    .toEqual([[appFile, files[appFile].indexOf('a -['), 'ops']]);
  expect(verified.app.warnings).toEqual(before.app.warnings);
  expect(() => app.updateRelationship(ends, { identity: { target: 'c' } })).toThrow(expect.objectContaining({ field: 'identity' }));
  expect(app.serialize()).toEqual(written);
  expect(await nativeLogicalProjects({ ...files, ...app.serialize() }, projects)).toEqual(verified);
});

it.each([
  ['one', '-[one]<->', true], ['default', '<->', false],
] as const)('I03 preserves the physical read-only %s extension when both bidirectional endpoints swap', { timeout: 120_000 }, async (kind, extendedConnector, guestReceiver) => {
  const owner = 'app/model.c4';
  const guest = 'guest/model.c4';
  const shared = 'shared/model.c4';
  const files = {
    [owner]: `model { a -[${kind}]<-> b 'reads' }\n`,
    [guest]: guestReceiver ? `model { b -[${kind}]<-> a 'reads' }\n` : 'model { observer = sys }\n',
    [shared]: spec + `model { a = sys b = sys extend a /* keep header */ ${extendedConnector} b 'reads' { metadata { owner 'ops' } } }\n`,
  };
  const projects = ['app', 'guest'].map(name => ({ root: name, config: { name, include: { paths: ['../shared'] } } }));
  const configs = Object.fromEntries(projects.map(({ root, config }) => [root + '/likec4.config.json', JSON.stringify(config)]));
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  expect(workspace.select('app').editableFiles).toEqual([owner]);
  const app = workspace.bind('app');
  const address = { file: shared, occurrence: 1 };
  const previous = app.getRelationships()[0];
  expect(previous).toMatchObject({ sourceFqn: 'a', targetFqn: 'b', extendedBy: [{ address }] });
  const before = await nativeLogicalProjects(files, projects);
  const expectedBindings = [
    { text: 'a', target: { model: 'a' }, declaration: { file: shared, offset: files[shared].indexOf('a = sys') } },
    { text: 'b', target: { model: 'b' }, declaration: { file: shared, offset: files[shared].indexOf('b = sys') } },
  ];
  expect(before.app.bindings).toMatchObject(expectedBindings);
  expect(before.guest.bindings).toMatchObject(expectedBindings);
  const sharedWarnings = guestReceiver ? [] : [{ file: shared, offset: files[shared].indexOf('extend ') }];
  expect(before.app.warnings).toEqual(sharedWarnings);
  expect(before.guest.warnings).toEqual(sharedWarnings);
  expect(before.guest.relations).toHaveLength(guestReceiver ? 1 : 0);
  expect(app.updateRelationship({ source: 'b', target: 'a', matchKind: kind }, { identity: { source: 'b', target: 'a' } }))
    .toEqual({ changedFiles: [owner] });
  const edited = app.serialize();
  expect(edited[owner]).toBe(`model { b -[${kind}]<-> a 'reads' }\n`);
  expect(edited[shared]).toBe(files[shared]);
  expect(app.getRelationships()[0]).toMatchObject({
    sourceFqn: 'b', targetFqn: 'a', bidirectional: true, metadata: { owner: 'ops' }, extendedBy: previous!.extendedBy,
  });
  const after = await nativeLogicalProjects({ ...files, ...edited }, projects);
  expect(after.guest).toEqual(before.guest);
  expect(after.app.bindings).toEqual(before.app.bindings);
  expect(after.app.warnings).toEqual(before.app.warnings);
  expect(after.app.relations).toMatchObject([{ file: owner, source: { model: 'b' }, target: { model: 'a' }, metadata: { owner: 'ops' } }]);

  expect(() => app.updateRelationship({ source: 'a', target: 'b', matchKind: kind }, {
    identity: { source: 'a', target: 'b', kind: 'two' }, label: null, metadata: { owner: null },
  })).toThrow(expect.objectContaining({ field: 'identity' }));
  expect(app.serialize()).toEqual(edited);
});

it('I03 isolates a spelling-only edit from guest recovery and refuses an unproven retained swap', async () => {
  const owner = 'app/model.c4';
  const guest = 'guest/model.c4';
  const shared = 'shared/model.c4';
  const files = {
    [owner]: "model { a -[one]<-> b 'reads' a -[one]-> c 'other' }\n",
    [guest]: "model {}\na -[one]<-> b 'reads'\n",
    [shared]: model("extend a -[one]<-> b 'reads' { metadata { owner 'ops' } } extend a -[one]-> c 'other' { metadata { owner 'oncall' } }"),
  };
  const projects = ['app', 'guest'].map(name => ({ root: name, config: { name, include: { paths: ['../shared'] } } }));
  const configs = Object.fromEntries(projects.map(({ root, config }) => [root + '/likec4.config.json', JSON.stringify(config)]));
  expect(new C4Parser().parse(files[guest]).errors.length).toBeGreaterThan(0);
  const before = await nativeLogicalProjects(files, projects);
  expect(before.guest.relations).toEqual([]);
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  expect(m.updateRelationship({ source: 'a', target: 'c' }, { identity: { kindForm: 'dot' } })).toEqual({ changedFiles: [owner] });
  const written = m.serialize();
  expect(written).toEqual({ ...files, [owner]: files[owner].replace("a -[one]-> c 'other'", "a .one c 'other'") });
  expect((await nativeLogicalProjects(written, projects)).guest).toEqual(before.guest);
  const read = m.getRelationships();
  expect(() => m.updateRelationship(ends, { identity: { source: 'b', target: 'a' } })).toThrow(expect.objectContaining({ field: 'identity' }));
  expect(m.serialize()).toEqual(written);
  expect(m.getRelationships()).toEqual(read);
});

it.each(['swap', 'dot'] as const)('I03 preserves both physical receivers of a retained shared header (%s)', async mode => {
  const owner = 'app/model.c4';
  const shared = 'shared/model.c4';
  const connector = mode === 'swap' ? '-[one]<->' : '-[one]->';
  const original = `a ${connector} b 'reads'`;
  const files = {
    [owner]: `model {\n  ${original}\n  ${original}\n}\n`,
    [shared]: model(`extend ${original} { metadata { owner 'ops' } }`),
  };
  const projects = [{ root: 'app', config: { name: 'app', include: { paths: ['../shared'] } } }];
  const configs = { 'app/likec4.config.json': JSON.stringify(projects[0]!.config) };
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const { app: before } = await nativeLogicalProjects(files, projects);
  expect(before.relations.map(r => [r.file, r.metadata?.owner])).toEqual([[owner, 'ops'], [owner, 'ops']]);
  const identity = mode === 'swap' ? { source: 'b', target: 'a' } : { kindForm: 'dot' as const };
  const updated = mode === 'swap' ? "b -[one]<-> a 'reads'" : "a .one b 'reads'";
  expect(m.updateRelationship({ ...ends, position: { file: owner, line: 3, column: 3 } }, { identity }))
    .toEqual({ changedFiles: [owner] });
  const written = m.serialize();
  expect(written).toEqual({ ...files, [owner]: `model {\n  ${original}\n  ${updated}\n}\n` });
  const { app: after } = await nativeLogicalProjects(written, projects);
  expect(after.warnings).toEqual([]);
  expect(after.bindings).toEqual(before.bindings);
  expect(after.relations.map(r => [r.file, r.offset, r.source, r.target, r.metadata?.owner])).toEqual([
    [owner, files[owner].indexOf('a -['), { model: 'a' }, { model: 'b' }, 'ops'],
    [owner, files[owner].lastIndexOf('a -['), { model: mode === 'swap' ? 'b' : 'a' }, { model: mode === 'swap' ? 'a' : 'b' }, 'ops'],
  ]);
});

it('I03 refuses a new native applicability warning on a retained inherited-title header', async () => {
  const owner = 'app/model.c4';
  const shared = 'shared/model.c4';
  const files = {
    [owner]: "model { a -[one]<-> b 'reads' }\n",
    [shared]: model("extend a -[one]<-> b 'reads' { metadata { owner 'ops' } }").replace("description 'old kind'", "title 'reads'"),
  };
  const projects = [{ root: 'app', config: { name: 'app', include: { paths: ['../shared'] } } }];
  const configs = { 'app/likec4.config.json': JSON.stringify(projects[0]!.config) };
  const { app: before } = await nativeLogicalProjects(files, projects);
  const { app: staged } = await nativeLogicalProjects({ ...files, [owner]: 'model { b -[one]<-> a }\n' }, projects);
  expect(before.warnings).toEqual([]);
  expect(staged.warnings).toEqual([{ file: shared, offset: files[shared].indexOf('extend ') }]);
  expect(staged.bindings).toEqual(before.bindings);
  expect(staged.relations.map(r => [r.file, r.source, r.target, r.title, r.metadata?.owner]))
    .toEqual([[owner, { model: 'b' }, { model: 'a' }, 'reads', 'ops']]);
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const read = m.getRelationships();
  expect(() => m.updateRelationship(ends, { identity: { source: 'b', target: 'a' }, label: null }))
    .toThrow(expect.objectContaining({ field: 'identity' }));
  expect(m.serialize()).toEqual(files);
  expect(m.getRelationships()).toEqual(read);
});

it('I02 preserves a bidirectional extension orientation during a combined kind, title and metadata edit', async () => {
  const ext = 'extensions.c4';
  const files = {
    [file]: model("a -[one]<-> b 'reads'"),
    [ext]: "model { extend a -[one]<-> b 'reads' { metadata { retained 'ops' clear 'old' } } }\n",
  };
  const mutator = LikeC4Mutator.fromFiles(files);
  const before = await linkedCatalogueReferences(files, { declarationLocations: true });
  expect(mutator.updateRelationship({ source: 'b', target: 'a', matchKind: 'one' }, {
    identity: { source: 'b', target: 'a', kind: 'two' }, label: null, metadata: { clear: null },
  }).changedFiles.toSorted()).toEqual([ext, file]);
  const edited = mutator.serialize();
  expect(edited[file]).toBe(model('b -[two]<-> a'));
  expect(edited[ext]).toContain('extend a -[two]<-> b {');
  const bindings = (refs: typeof before) => refs.filter(ref => ref.file === ext && ref.role === 'extend-relationship-endpoint')
    .map(({ text, target, declaration }) => [text, target, declaration?.file]);
  expect(bindings(before)).toEqual([['a', { model: 'a' }, file], ['b', { model: 'b' }, file]]);
  expect(bindings(await linkedCatalogueReferences(edited, { declarationLocations: true }))).toEqual(bindings(before));
  expect(mutator.getRelationships()).toMatchObject([{
    sourceFqn: 'b', targetFqn: 'a', bidirectional: true, kind: 'two', description: 'new kind',
    metadata: { retained: 'ops' }, extendedBy: [{ address: { file: ext, occurrence: 1 } }],
  }]);
  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  expect(applicability(native.diagnostics)).toEqual([]);
  expect(native.relations.map(relation => [relation.kind, relation.metadata?.retained, relation.metadata?.clear])).toEqual([['two', 'ops', undefined]]);
});

it.each(['rewrite', 'spelling'] as const)('I02 applies explicit tag and link clears during %s while retaining omitted contributions', async mode => {
  const ext = 'extends.c4';
  const declarations = spec.replace('  element sys', '  element sys\n  tag audit');
  const receiver = "model { a = sys b = sys c = sys a -[one]-> b 'reads' }\n";
  const extension = "model {\n  extend a -[one]-> b 'reads' {\n    #audit\n    link https://example.com\n    metadata { owner 'ops' }\n  }\n}\n";
  const files = { [file]: declarations + receiver, [ext]: extension };
  const selective = LikeC4Mutator.fromFiles(files);
  const identity = mode === 'rewrite' ? { target: 'c' } : { kindForm: 'dot' as const };
  const target = mode === 'rewrite' ? 'c' : 'b';
  const connector = mode === 'rewrite' ? '-[one]->' : '.one';
  const header = mode === 'rewrite' ? 'extend a -[one]-> c' : 'extend a -[one]-> b';
  const appText = files[file].replace("a -[one]-> b 'reads'", `a ${connector} ${target} 'reads'`);
  const extensionText = extension.replace('extend a -[one]-> b', header);
  expect(selective.updateRelationship(ends, { identity }).changedFiles.toSorted())
    .toEqual(mode === 'rewrite' ? [ext, file] : [file]);
  expect(selective.serialize()).toEqual({ [file]: appText, [ext]: extensionText });
  expect(selective.getRelationships()).toMatchObject([{ tags: ['audit'], links: [{ url: 'https://example.com' }], metadata: { owner: 'ops' } }]);

  const m = LikeC4Mutator.fromFiles(files);
  expect(m.updateRelationship(ends, { identity, tags: [], links: [] }).changedFiles.toSorted()).toEqual([ext, file]);
  expect(m.serialize()).toEqual({ [file]: appText, [ext]: extensionText.replace('    #audit\n    link https://example.com\n', '') });
  expect(m.getRelationships().map(r => [r.tags, r.links, r.metadata?.owner])).toEqual([[undefined, undefined, 'ops']]);
  const native = await buildLikeC4Model(m.serialize());
  expect(native.errors).toEqual([]);
  expect(native.relations.map(r => [r.tags ?? [], r.links ?? [], r.metadata?.owner])).toEqual([[[], [], 'ops']]);
  expect(applicability(native.diagnostics)).toEqual([]);
});

it('I02 refuses to clear decorations contributed to two authored receivers', () => {
  const ext = 'extends.c4';
  const bytes = {
    [file]: model("a -[one]-> b 'reads'\n  a -[one]-> b { title 'reads' }").replace('  element sys', '  element sys\n  tag audit'),
    [ext]: "model {\n  extend a -[one]-> b 'reads' {\n    #audit\n    link https://example.com\n  }\n}\n",
  };
  const m = LikeC4Mutator.fromFiles(bytes);
  const before = m.getRelationships();
  expect(before.map(r => r.extendedBy?.map(item => item.address?.file))).toEqual([[ext], [ext]]);
  expect(() => m.updateRelationship({ ...ends, position: { file, line: 13, column: 3 } }, {
    identity: { kindForm: 'dot' }, tags: [], links: [],
  })).toThrow(expect.objectContaining({ field: 'identity' }));
  expect(m.serialize()).toEqual(bytes);
  expect(m.getRelationships()).toEqual(before);
});

it.each(['visible', 'hidden', 'keep title', 'insert title'] as const)('I02 resolves a rewritten dot extension in its own import scope (%s)', async scenario => {
  const owner = 'app/model.c4';
  const ext = 'app/extends.c4';
  const provider = 'provider/model.c4';
  const title = scenario === 'insert title' ? '' : scenario === 'keep title' ? ' "reads"' : " 'reads'";
  const files = {
    [owner]: "import remote from 'provider'\nimport alternate from 'other'\n" + spec +
      `model { scope = sys { client = sys client .one remote.first${title} } }\n`,
    [ext]: `import remote from 'provider'\nmodel { extend scope.client .one remote.first${title} { metadata { owner 'ops' } } }\n`,
    [provider]: spec + 'model { remote = sys { first = sys second = sys } }\n',
    'other/model.c4': spec + 'model { alternate = sys }\n',
  };
  const projects = ['app', 'provider', 'other'].map(name => ({ root: name, config: { name } }));
  const configs = Object.fromEntries(projects.map(({ root, config }) => [root + '/likec4.config.json', JSON.stringify(config)]));
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const selector = { source: 'scope.client', target: '@provider.remote.first' };
  const before = m.getRelationships();
  expect(before.map(r => r.extendedBy?.map(block => block.address?.file))).toEqual([[ext]]);
  if (scenario === 'insert title') {
    expect(before[0]?.title ?? '').toBe('');
    const nativeBefore = (await nativeLogicalProjects(files, projects)).app;
    expect(nativeBefore.warnings).toEqual([]);
    expect(nativeBefore.relations).toMatchObject([{
      file: owner, target: { model: 'remote.first' }, metadata: { owner: 'ops' },
    }]);
    expect(nativeBefore.relations[0]?.title ?? '').toBe('');
  }
  const label = scenario === 'insert title' ? 'Stryker was here!' : 'fetches';
  const patch = { identity: { target: scenario === 'hidden' ? '@other.alternate' : '@provider.remote.second' },
    ...(scenario !== 'keep title' && { label }) };
  if (scenario === 'hidden') {
    expect(() => m.updateRelationship(selector, patch)).toThrow(expect.objectContaining({ field: 'identity.target' }));
    expect(m.serialize()).toEqual(files);
    expect(m.getRelationships()).toEqual(before);
    return;
  }
  expect(m.updateRelationship(selector, patch).changedFiles.toSorted()).toEqual([ext, owner]);
  const written = m.serialize();
  const writtenTitle = scenario === 'keep title' ? title : ` '${label}'`;
  const expectedTitle = scenario === 'keep title' ? 'reads' : label;
  expect(written).toEqual({ ...files, [owner]: files[owner].replace(`remote.first${title}`, `remote.second${writtenTitle}`),
    [ext]: files[ext].replace(`remote.first${title}`, `remote.second${writtenTitle}`) });
  const { app } = await nativeLogicalProjects(written, projects);
  expect(app.warnings).toEqual([]);
  expect(app.relations).toMatchObject([{
    file: owner, source: { model: 'scope.client' }, target: { model: 'remote.second' }, title: expectedTitle, metadata: { owner: 'ops' },
  }]);
  expect(m.getRelationships()).toMatchObject([{
    sourceFqn: 'scope.client', targetFqn: '@provider.remote.second', title: expectedTitle, metadata: { owner: 'ops' },
    extendedBy: [{ address: { file: ext, occurrence: 1 }, sourceRange: { offset: files[ext].indexOf('extend ') } }],
  }]);
  expect(app.bindings).toMatchObject([
    { file: ext, text: 'scope.client', declaration: { file: owner, offset: written[owner]!.indexOf('client = sys') } },
    { file: ext, text: 'remote.second', declaration: { file: provider, offset: files[provider].indexOf('second = sys') } },
  ]);
});

it('I02 binds a rewritten target by its visible suffix in the extension file', async () => {
  const ext = 'extension.c4';
  const files = {
    [file]: spec + "model { client = sys observer = sys work = sys client -[one]-> observer 'reads' }\n",
    [ext]: `model {
  first = sys { work = sys { localTarget = sys } }
}
model {
  extend work { localTarget = sys }
  extend client -[one]-> observer 'reads' { metadata { owner 'ops' } }
}
`,
  };
  const m = LikeC4Mutator.fromFiles(files);
  const selector = { source: 'client', target: 'observer' };
  expect(m.getRelationships()).toMatchObject([{ sourceFqn: 'client', targetFqn: 'observer', metadata: { owner: 'ops' } }]);
  const candidates = { ...files, [ext]: files[ext].replace('-> observer', '-> work.localTarget') };
  const nativeCandidate = (await linkedCatalogueReferences(candidates, { declarationLocations: true }))
    .find(ref => ref.file === ext && ref.role === 'extend-relationship-endpoint' && ref.text === 'work.localTarget');
  expect(nativeCandidate?.declaration).toEqual({ file: ext, offset: files[ext].indexOf('localTarget = sys') });
  expect(m.updateRelationship(selector, { identity: { target: 'work.localTarget' } }).changedFiles.toSorted()).toEqual([ext, file]);
  const after = m.serialize();
  expect(after[ext]).toBe(files[ext].replace('-> observer', '-> localTarget'));
  const refs = await linkedCatalogueReferences(after, { declarationLocations: true });
  expect(refs.find(ref => ref.file === ext && ref.role === 'extend-relationship-endpoint' && ref.text === 'localTarget'))
    .toMatchObject({ target: { model: 'work.localTarget' }, declaration: { file: ext, offset: files[ext].lastIndexOf('localTarget = sys') } });
});

it.each(['source', 'target'] as const)('I02 preserves the other short endpoint while rewriting %s through a shadowed suffix', async role => {
  const ext = 'extension.c4';
  const old = "scope.client -[one]-> scope.observer 'reads'";
  const originalHeader = "client -[one]-> observer 'reads'";
  const files = {
    [file]: spec + `model { asked = sys { leaf = sys } ${old} }\n`,
    [ext]: `model { scope = sys { client = sys observer = sys } shadow = sys { leaf = sys } extend ${originalHeader} { metadata { owner 'ops' } } }\n`,
  };
  const m = LikeC4Mutator.fromFiles(files);
  const selector = { source: 'scope.client', target: 'scope.observer' };
  const spelling = { source: 'client', target: 'observer' };
  const replacement = old.replace(selector[role], 'asked.leaf');
  const expectedHeader = originalHeader.replace(spelling[role], 'asked.leaf');
  const bindings = async (sources: Record<string, string>) => (await linkedCatalogueReferences(sources, { declarationLocations: true }))
    .filter(ref => ref.role === 'extend-relationship-endpoint').map(ref => [ref.text, ref.target, ref.declaration]);
  expect(await bindings(files)).toEqual((['source', 'target'] as const).map(side => [
    spelling[side], { model: selector[side] }, { file: ext, offset: files[ext].indexOf(`${spelling[side]} = sys`) },
  ]));
  expect(m.updateRelationship(selector, { identity: { [role]: 'asked.leaf' } }).changedFiles.toSorted()).toEqual([ext, file]);
  const after = m.serialize();
  expect(after).toEqual({ [file]: files[file].replace(old, replacement), [ext]: files[ext].replace(originalHeader, expectedHeader) });
  const expected = { ...selector, [role]: 'asked.leaf' };
  expect(await bindings(after)).toEqual((['source', 'target'] as const).map(side => {
    const name = expected[side];
    const declaration = side === role ? file : ext;
    return [side === role ? name : spelling[side], { model: name }, { file: declaration, offset: files[declaration].indexOf(`${name.split('.').at(-1)} = sys`) }];
  }));
});

it.each([
  { identity: 'x', field: 'identity' },
  { identity: { bidirectional: 'false' }, field: 'identity.bidirectional' },
  { identity: { source: 1 }, field: 'identity.source' },
  { identity: { target: false }, field: 'identity.target' },
  { identity: { kind: 'bad..kind' }, field: 'identity.kind' },
  { identity: { kind: null, extra: true }, field: 'identity.extra' },
])('I05 validates malformed identity $identity before authored selection', ({ identity, field }) => {
  const files = { [file]: model("a -[one]-> b 'reads'\n  a -[one]-> b 'reads'") };
  const m = LikeC4Mutator.fromFiles(files);
  expect(() => m.updateRelationship(ends, { identity } as unknown as UpdateRelationshipPatch)).toThrow(expect.objectContaining({ field }));
  expectDeploymentDecodeError({ op: 'updateRelationship', ...ends, identity }, field);
  expect(m.serialize()).toEqual(files);
});

it.each([
  { encoder: 'shared', relationship: "a -> b 'reads'\n  a -> b { title 'reads' }", extension: "extend a -> b 'reads' { metadata { old 'x' } }" },
  { encoder: 'malformed', relationship: "a -> b 'reads'", extension: "extend a -> b 'reads' { metadata { old } }" },
])('I04 refuses $encoder membership without changing sources or reads', ({ relationship, extension }) => {
  const m = LikeC4Mutator.fromFiles({ [file]: model(relationship), 'ext.c4': `model { ${extension} }` });
  const bytes = m.serialize();
  const read = m.getRelationships();
  expect(() => m.updateRelationship({ ...ends, matchTitle: 'reads', position: { file, line: 12, column: 3 } }, { identity: { target: 'c' } }))
    .toThrow(expect.objectContaining({ field: 'identity' }));
  expect(m.serialize()).toEqual(bytes);
  expect(m.getRelationships()).toEqual(read);
});

it('I06 changes an adjacent connector and preserves a line comment inside a kinded connector', async () => {
  const text = model("a // adjacent link\n    ->b 'Plain'\n  a -[ // selected link\n    one]->b 'Kinded'");
  const m = LikeC4Mutator.fromFiles({ [file]: text });
  expect(m.updateRelationship({ ...ends, matchTitle: 'Plain' }, { identity: { bidirectional: true } })).toEqual({ changedFiles: [file] });
  const intermediate = text.replace("->b 'Plain'", "<->b 'Plain'");
  expect(m.serialize()[file]).toBe(intermediate);
  expect(m.updateRelationship({ ...ends, matchTitle: 'Kinded' }, { identity: { target: 'c' } })).toEqual({ changedFiles: [file] });
  expect(m.serialize()[file]).toBe(intermediate.replace("one]->b 'Kinded'", "one]->c 'Kinded'"));
  const native = await buildLikeC4Model(m.serialize());
  expect(native.errors).toEqual([]);
  expect(native.relations.map(r => [r.title, r.source, r.target, r.kind, r.isBidirectional === true])).toEqual([
    ['Plain', { model: 'a' }, { model: 'b' }, undefined, true],
    ['Kinded', { model: 'a' }, { model: 'c' }, 'one', false],
  ]);
});

const adapterCases = [
  { identity: { source: 'd' }, line: "d -[one]-> b 'reads'" }, { identity: { target: 'd' }, line: "a -[one]-> d 'reads'" },
  { identity: { kind: 'two' }, line: "a -[two]-> b 'reads'" }, { identity: { kind: null }, line: "a -> b 'reads'" },
  { identity: { kindForm: 'dot' }, line: "a .one b 'reads'" },
  { identity: { bidirectional: true }, line: "a -[one]<-> b 'reads'" },
  { identity: { bidirectional: false }, line: "a -[one]-> b 'reads'", initial: '-[one]<->' },
] as const;

it.each(adapterCases)('I05 forwards logical identity through both commands ($identity)', async ({ identity, line, ...rest }) => {
  const source = { [file]: model(`a ${'initial' in rest ? rest.initial : '-[one]->'} b 'reads'\n  a -> c 'neighbor'`) };
  const selector = { ...ends, matchKind: 'one', matchTitle: 'reads' };
  for (const result of [
    await runDeploymentWrite(source, { command: 'update-relationship', flags: [
      '--source', 'a', '--target', 'b', '--match-kind', 'one', '--match-title', 'reads', '--identity', JSON.stringify(identity),
    ] }),
    await runDeploymentWrite(source, { mutations: [{ op: 'updateRelationship', ...selector, identity }] }),
  ]) {
    expect(result.code, result.stderr).toBe(0);
    expect(result.files[file]).toBe(model(`${line}\n  a -> c 'neighbor'`));
    expect(LikeC4Mutator.fromFiles(result.files).getRelationships()).toHaveLength(2);
  }
});

it.each([
  { identity: { target: 'a' }, field: 'identity.target' }, { identity: { target: 'a.leaf' }, field: 'identity.target' },
  { identity: { source: 'missing' }, field: 'identity.source' }, { identity: { kind: 'missing' }, field: 'identity.kind' },
  { identity: { kind: null, kindForm: 'dot' }, field: 'identity.kindForm' }, { identity: { kindForm: 'x' }, field: 'identity.kindForm' },
  { identity: { extra: 1 }, field: 'identity.extra' }, { identity: {}, field: 'identity' }, { identity: null, field: 'identity' },
])('I05 rejects invalid logical identity on $field ($identity)', async ({ identity, field }) => {
  const files = { [file]: model("a -[one]-> b 'reads'") };
  const sdk = LikeC4Mutator.fromFiles(files);
  expect(() => sdk.updateRelationship(ends, { identity } as UpdateRelationshipPatch)).toThrow(expect.objectContaining({ field }));
  expect(sdk.serialize()).toEqual(files);
  const cli = await runDeploymentWrite(files, { command: 'update-relationship', output: 'existing', flags: [
    '--source', 'a', '--target', 'b', '--identity', JSON.stringify(identity),
  ] });
  const batch = await runDeploymentWrite(files, { output: 'existing', mutations: [{ op: 'updateRelationship', ...ends, identity }] });
  expect(cli.stderr).toContain(`--${field}:`);
  expect(batch.stderr).toContain(`mutations[0].${field}:`);
  for (const result of [cli, batch]) {
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.files).toEqual(files);
    expect(result.output).toEqual({ 'sentinel.txt': 'keep' });
  }
});

it.each([
  { before: '->', identity: { kind: 'one' }, connector: '-[one]->', kind: 'one', direction: false },
  { before: '->', identity: { kindForm: 'bracket' }, connector: '->', kind: undefined, direction: false },
  { before: '.one', identity: { bidirectional: true }, connector: '-[one]<->', kind: 'one', direction: true },
  { before: '.one', identity: { kind: null }, connector: '->', kind: undefined, direction: false },
  { before: '-[one]->', identity: { kindForm: 'dot' }, connector: '.one', kind: 'one', direction: false },
] as const)('I06 applies the connector transition $before to $connector', async ({ before, identity, connector, kind, direction }) => {
  const m = LikeC4Mutator.fromFiles({ [file]: model(`a ${before} b`) });
  m.updateRelationship(ends, { identity });
  expect(m.serialize()[file]).toBe(model(`a ${connector} b`));
  const [relation] = (await buildLikeC4Model(m.serialize())).relations;
  expect(relation?.kind).toBe(kind);
  expect(relation?.isBidirectional === true).toBe(direction);
});
