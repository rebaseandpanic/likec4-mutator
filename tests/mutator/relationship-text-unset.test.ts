import { expect, it } from 'vitest';
import { C4Parser, LikeC4Mutator, LikeC4Workspace } from '../../src/index.js';
import { expectDeploymentDecodeError, runDeploymentWrite } from '../helpers/deployment-cli.js';
import { buildLikeC4Model, linkedCatalogueReferences, plainText } from '../helpers/likec4-model.js';

const file = 'model.c4';
const extension = 'extension.c4';
const selector = { source: 'a', target: 'b' };
const deploymentSelector = { source: { id: 'a' }, target: { id: 'b' } };
const specification = `specification {
  element service
  deploymentNode vm
  relationship calls {
    title 'Kind title'
    description 'Kind description'
    technology 'Kind technology'
  }
  relationship bare
}\n`;
const populated = `'Own title' 'Own description' 'Own technology' {
    title 'One title'
    title 'Two title'
    description /* property comment */ 'One description'
    description 'Two description'
    technology 'One technology'
    technology 'Two technology'
  }`;
const model = (tail: string, kind = 'calls', connector = `-[${kind}]->`) => specification + `model {
  a = service
  b = service
  a ${connector} b ${tail}
}\n`;
const deployment = (tail: string) => specification + `deployment {
  vm a
  vm b
  a -[calls]-> b ${tail}
}\n`;
const baseFields = [
  { key: 'title', field: 'label', fallback: 'Kind title' },
  { key: 'description', field: 'description', fallback: 'Kind description' },
  { key: 'technology', field: 'technology', fallback: 'Kind technology' },
] as const;
const relationRegion = (bytes: string) => bytes.slice(bytes.indexOf('  a -[calls]-> b'));

it.each(baseFields)('C01 removes all logical $field assignments and exposes the kind fallback', async ({ key, field, fallback }) => {
  const mutator = LikeC4Mutator.fromFiles({ [file]: model(populated) });
  expect(mutator.updateRelationship(selector, { [field]: null })).toEqual({ changedFiles: [file] });
  const edited = mutator.serialize();
  const region = relationRegion(edited[file]!);
  expect(region).not.toMatch(new RegExp(`(?:Own|One|Two) ${key}`, 'i'));
  expect(region).not.toMatch(new RegExp(`\\b${key}\\s*(?:/\\*.*?\\*/\\s*)?'`, 'i'));
  expect(region).toContain('/* property comment */');
  const native = await buildLikeC4Model(edited);
  expect(native.relations).toHaveLength(1);
  expect(plainText(native.relations[0]?.[key])).toBe(fallback);
  expect(mutator.updateRelationship(selector, { [field]: null })).toEqual({ changedFiles: [] });
  expect(mutator.serialize()).toEqual(edited);
});

it('C01 distinguishes an empty logical assignment from an omitted field', async () => {
  const mutator = LikeC4Mutator.fromFiles({ [file]: model("'Own title' { technology 'original' }") });
  expect(mutator.updateRelationship(selector, { label: '' })).toEqual({ changedFiles: [file] });
  expect(relationRegion(mutator.serialize()[file]!)).toContain("b '' { technology 'original' }");
  const [native] = (await buildLikeC4Model(mutator.serialize())).relations;
  expect(native?.title).toBe('Kind title');
  expect(native?.technology).toBe('original');
});

it('C01 refuses title removal on a recovered named assignment with no value', () => {
  const text = model("'Own title' {\n    title\n    technology 'SQL'\n  }");
  const parsed = new C4Parser().parse(text);
  expect(parsed.errors.length).toBeGreaterThan(0);
  const files = { [file]: text };
  const m = LikeC4Mutator.fromFiles(files);
  const before = m.getRelationships();
  expect(before).toMatchObject([{ sourceFqn: 'a', targetFqn: 'b', title: 'Own title', technology: 'SQL' }]);
  expect(() => m.updateRelationship(selector, { label: null })).toThrow(expect.objectContaining({ field: 'label' }));
  expect(m.serialize()).toEqual(files);
  expect(m.getRelationships()).toEqual(before);
});

it('C01 allows local edits alongside an absent title clear with a malformed views file', () => {
  const damaged = 'views.c4';
  const bare = { [file]: model(''), [damaged]: 'views {\n' };
  const unchanged = LikeC4Mutator.fromFiles(bare);
  expect(unchanged.updateRelationship(selector, { label: null })).toEqual({ changedFiles: [] });
  expect(unchanged.serialize()).toEqual(bare);
  const files = { [file]: model("{ description 'old' }"), [damaged]: 'views {\n' };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateRelationship(selector, { label: null })).toEqual({ changedFiles: [] });
  expect(mutator.serialize()).toEqual(files);
  const local = LikeC4Mutator.fromFiles(files);
  const update = { description: 'local update' };
  expect(local.updateRelationship(selector, update)).toEqual({ changedFiles: [file] });
  expect(mutator.updateRelationship(selector, { ...update, label: null })).toEqual({ changedFiles: [file] });
  expect(mutator.serialize()).toEqual(local.serialize());
  expect(relationRegion(mutator.serialize()[file]!)).toContain("{ description 'local update' }");
  expect(mutator.serialize()[damaged]).toBe(files[damaged]);
});

it.each([
  { title: 'an explicitly empty inline title', authored: "''" },
  { title: 'duplicate body titles', authored: "{ title 'one' title 'two' }" },
  { title: 'a body title beside a different property', authored: "{ title 'one' description 'neighbor' }" },
])('C04 retains the authored title guard for $title with a malformed views file', ({ authored }) => {
  const files = { [file]: model(authored), 'views.c4': 'views {\n' };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(() => mutator.updateRelationship(selector, { label: null, description: 'local update' }))
    .toThrow(expect.objectContaining({ field: 'label' }));
  expect(mutator.serialize()).toEqual(files);
});

it.each([
  { inline: "''", bodyDescription: true, patch: {}, expectedDescription: 'body description', expectedTechnology: '' },
  { inline: "'one\\ntwo'", bodyDescription: false, patch: {}, expectedDescription: 'Kind description', expectedTechnology: 'one two' },
  { inline: "'old'", bodyDescription: true, patch: { technology: 'patched' }, expectedDescription: 'body description', expectedTechnology: 'patched' },
] as const)('C02 carries effective neighbors across the positional cut ($expectedTechnology)', async row => {
  const text = model(`'Own title' /* between slots */ '' ${row.inline} {
    ${row.bodyDescription ? "description 'body description' // keep desc" : '// no description'}
    technology 'body technology' // keep tech
  }`);
  const mutator = LikeC4Mutator.fromFiles({ [file]: '\uFEFF' + text.replaceAll('\n', '\r\n') });
  expect(mutator.updateRelationship(selector, { label: null, ...row.patch })).toEqual({ changedFiles: [file] });
  const files = mutator.serialize();
  const edited = files[file]!;
  expect(edited.startsWith('\uFEFF')).toBe(true);
  expect(edited.replaceAll('\r\n', '')).not.toContain('\n');
  expect(edited).toContain('/* between slots */');
  expect(edited).toContain('// keep tech');
  const region = relationRegion(edited);
  expect(region).not.toContain("description ''");
  expect(region).toContain(row.bodyDescription ? "description 'body description' // keep desc" : '// no description');
  if (!('technology' in row.patch)) expect(region).toContain("technology 'body technology' // keep tech");
  expect(region).toContain(`technology '${row.expectedTechnology}'`);
  const [native] = (await buildLikeC4Model(files)).relations;
  expect(native?.title).toBe('Kind title');
  expect(plainText(native?.description)).toBe(row.expectedDescription);
  expect(native?.technology).toBe(row.expectedTechnology);
});

it.each(baseFields)('C03 clears deployment $key and drops only its ignored positional suffix', async ({ key, fallback }) => {
  const mutator = LikeC4Mutator.fromFiles({ [file]: deployment(populated) });
  expect(mutator.updateDeploymentRelationship(deploymentSelector, { [key]: null })).toEqual({ changedFiles: [file] });
  const files = mutator.serialize();
  const region = relationRegion(files[file]!);
  expect(region).not.toMatch(new RegExp(`(?:Own|One|Two) ${key}`, 'i'));
  expect(region).not.toMatch(/(?:description|technology)\s+'Own (?:description|technology)'/);
  expect(region).toContain('/* property comment */');
  expect(region).not.toContain("'Own technology'");
  expect(region.includes("'Own title'")).toBe(key !== 'title');
  expect(region.includes("'Own description'")).toBe(key === 'technology');
  const native = await buildLikeC4Model(files);
  expect(native.deployments.relations).toHaveLength(1);
  const [rel] = native.deployments.relations;
  expect(plainText(rel?.[key])).toBe(fallback);
  if (key !== 'description') expect(plainText(rel?.description)).toBe('Two description');
  if (key !== 'technology') expect(rel?.technology).toBe('Two technology');
  expect(mutator.updateDeploymentRelationship(deploymentSelector, { [key]: null })).toEqual({ changedFiles: [] });
  expect(mutator.serialize()).toEqual(files);
});

const attachment = (kind: string, title: string, connector = `-[${kind}]->`) =>
  `model { extend a ${connector} b '${title}' { metadata { owner 'ops' } } }\n`;
const warnings = (diagnostics: readonly string[]) => diagnostics.filter(message => message.includes('This extend does not match any relation'));

it.each([
  { kind: 'bare', title: 'Own title', rewritten: true },
  { kind: 'calls', title: 'Kind title', rewritten: false },
])('C04 preserves physical attachment when clearing $kind title (rewrite=$rewritten)', async ({ kind, title, rewritten }) => {
  const connector = `.${kind}`;
  const files = { [file]: model(`'${title}'`, kind, connector), [extension]: attachment(kind, title, connector) };
  const mutator = LikeC4Mutator.fromFiles(files);
  const before = mutator.getRelationships()[0];
  expect(before?.extendedBy).toHaveLength(1);
  expect(warnings((await buildLikeC4Model(files)).diagnostics)).toEqual([]);
  const result = mutator.updateRelationship(selector, { label: null });
  expect([...result.changedFiles].sort()).toEqual(rewritten ? [extension, file] : [file]);
  const after = mutator.serialize();
  expect(after[extension]).toBe(rewritten ? `model { extend a .bare b { metadata { owner 'ops' } } }\n` : files[extension]);
  expect(mutator.getRelationships()[0]?.extendedBy).toMatchObject([{ address: { file: extension, occurrence: 1 } }]);
  const refs = (source: typeof after) => linkedCatalogueReferences(source, { declarationLocations: true });
  const bindings = (await refs(after)).filter(ref => ref.role === 'extend-relationship-endpoint');
  expect(bindings.map(ref => ref.declaration)).toEqual([
    { file, offset: files[file].indexOf('a = service') }, { file, offset: files[file].indexOf('b = service') },
  ]);
  const native = await buildLikeC4Model(after);
  expect(native.relations.map(rel => rel.metadata?.owner)).toEqual(['ops']);
  if (rewritten) expect(warnings(native.diagnostics)).toEqual([]);
});

it.each([
  { scenario: 'shared', tail: "'Own title'\n  a -[bare]-> b 'Own title'", kind: 'bare' },
  { scenario: 'malformed block', tail: "'Own title'", kind: 'bare' },
  { scenario: 'inherited title warning', tail: "'Own title'", kind: 'calls' },
])('C04 refuses a required rewrite with a $scenario', ({ scenario, tail, kind }) => {
  const broken = scenario === 'malformed block' ? '\nmodel { extend a -[bare]-> b \'Own title\' { metadata { damaged } } }' : '';
  const files = { [file]: model(tail, kind), [extension]: attachment(kind, 'Own title') + broken };
  const mutator = LikeC4Mutator.fromFiles(files);
  const authored = mutator.getRelationships();
  expect(authored[0]?.extendedBy?.map(block => block.address?.file)).toContain(extension);
  const at = { ...selector, position: { file, line: 14, column: 3 } };
  expect(() => mutator.updateRelationship(scenario === 'shared' ? at : selector, { label: null }))
    .toThrow(expect.objectContaining({ field: 'label' }));
  expect(mutator.serialize()).toEqual(files);
  expect(mutator.getRelationships()).toEqual(authored);
});

it.each(['service', 'unknown'])('C04 keeps an empty authored extension after clearing the title and its last contribution (target kind %s)', async targetKind => {
  const declaration = `b = ${targetKind}`;
  const bytes = model("'Own title'", 'bare', '.bare').replace('b = service', declaration);
  const files = { [file]: bytes, [extension]: attachment('bare', 'Own title', '.bare') };
  const mutator = LikeC4Mutator.fromFiles(files);
  const endpoints = async (sources: Record<string, string>) =>
    (await linkedCatalogueReferences(sources, { declarationLocations: true }))
      .filter(ref => ref.file === extension && ref.role === 'extend-relationship-endpoint')
      .map(({ text, offset, declaration }) => ({ text, offset, declaration }));
  const expected = [
    { text: 'a', offset: files[extension].indexOf('extend a') + 'extend '.length,
      declaration: { file, offset: bytes.indexOf('a = service') } },
    { text: 'b', offset: files[extension].indexOf("b 'Own title'"),
      declaration: { file, offset: bytes.indexOf(declaration) } },
  ];
  const address = { file: extension, occurrence: 1 };
  expect(mutator.getRelationships()[0]?.extendedBy).toMatchObject([{ address }]);
  expect(await endpoints(files)).toEqual(expected);
  expect((await buildLikeC4Model(files)).relations.map(({ metadata }) => metadata?.owner)).toEqual(targetKind === 'service' ? ['ops'] : []);

  const result = mutator.updateRelationship(selector, { label: null, metadata: { owner: null } });
  expect([...result.changedFiles].sort()).toEqual([extension, file]);
  const edited = mutator.serialize();
  expect(edited[extension]).toMatch(/^model \{\s*extend a \.bare b\s*\{\s*\}\s*\}\n$/);
  expect(await endpoints(edited)).toEqual(expected);
  expect(mutator.getRelationships()[0]?.extendedBy).toMatchObject([{ address }]);
  expect(mutator.getRelationships()[0]?.metadata?.owner).toBeUndefined();
  const native = await buildLikeC4Model(edited);
  expect(native.relations.map(({ source, target, metadata }) => [source, target, metadata?.owner]))
    .toEqual(targetKind === 'service' ? [[{ model: 'a' }, { model: 'b' }, undefined]] : []);
  expect(warnings(native.diagnostics)).toEqual([]);
});

it.each(['empty destination', 'unbound competing attachment'] as const)('C04 refuses a clear with an %s without publishing', mode => {
  const uncertain = mode === 'unbound competing attachment';
  const files = uncertain ? {
    [file]: specification + "model { a = service east = service { b = service } a -[bare]-> east.b 'Own title' }\n",
    [extension]: "model { first = service { b = service } }\nmodel { second = service { b = service } }\nmodel {\n  extend a -[bare]-> b 'Own title' {}\n}\n",
  } : { [file]: model("'Own title'", 'bare'), [extension]: 'model { extend a -[bare]-> b {} }\n' };
  const mutator = LikeC4Mutator.fromFiles(files);
  const before = mutator.getRelationships();
  expect(before).toHaveLength(1);
  expect(before[0]?.extendedBy ?? []).toEqual([]);
  expect(() => mutator.updateRelationship({ ...selector, target: uncertain ? 'east.b' : 'b' }, { label: null }))
    .toThrow(expect.objectContaining({ field: 'label', ...(uncertain && {
      related: [{ file: extension, line: 4, column: 3, construct: 'extend-block' }],
    }) }));
  expect(mutator.serialize()).toEqual(files);
  expect(mutator.getRelationships()).toEqual(before);
});

it.each(['empty string', 'null'] as const)('C04 retargets an authored extension title with %s and keeps its contribution', async mode => {
  const attached = "model {\n  extend a -[bare]-> b\n    'Own title' // retain the title-line comment\n    { metadata { owner 'ops' } }\n}\n";
  const files = { [file]: model("'Own title'", 'bare'), [extension]: attached };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateRelationship(selector, { label: mode === 'null' ? null : '' }).changedFiles.toSorted()).toEqual([extension, file]);
  const written = mutator.serialize();
  expect(written[extension]).toContain('// retain the title-line comment');
  expect(written[extension]).not.toContain("'Own title'");
  if (mode === 'empty string') expect(written[extension]).toContain("'' // retain the title-line comment");
  const native = await buildLikeC4Model(written);
  expect(native.relations.map(r => r.metadata?.owner)).toEqual(['ops']);
  expect(warnings(native.diagnostics)).toEqual([]);
});

it('C04 keeps decorations when clearing a title would edit an extension with two receivers of the same fingerprint', () => {
  const files = { [file]: model("'Kind title'\n  a -[calls]-> b 'Kind title'"), [extension]: attachment('calls', 'Kind title') };
  const mutator = LikeC4Mutator.fromFiles(files);
  const before = mutator.getRelationships();
  expect(before.map(r => [r.metadata?.owner, r.extendedBy.map(block => block.address)])).toEqual([
    ['ops', [{ file: extension, occurrence: 1 }]], ['ops', [{ file: extension, occurrence: 1 }]],
  ]);
  expect(() => mutator.updateRelationship({ ...selector, position: { file, line: 14, column: 3 } }, {
    label: null, metadata: { owner: null },
  })).toThrow(expect.objectContaining({ name: 'Error' }));
  expect(mutator.serialize()).toEqual(files);
  expect(mutator.getRelationships()).toEqual(before);
});

it('C04 refuses a required rewrite of a read-only block', async () => {
  const root = 'app/model.c4';
  const shared = 'shared/extension.c4';
  const files = { [root]: model("'Own title'", 'bare'), [shared]: attachment('bare', 'Own title') };
  const configs = { 'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}' };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  const mutator = workspace.bind('app');
  expect(workspace.select('app').files).toContain(shared);
  expect(workspace.select('app').editableFiles).not.toContain(shared);
  const before = mutator.getRelationships();
  expect(before[0]?.extendedBy?.map(block => block.address?.file)).toEqual([shared]);
  expect(() => mutator.updateRelationship(selector, { label: null })).toThrow(expect.objectContaining({ field: 'label' }));
  expect(mutator.serialize()).toEqual(files);
  expect(mutator.getRelationships()).toEqual(before);
});

it.each([false, true])('C04 refuses removing read-only metadata with an unchanged title fingerprint (clear title=%s)', async clearTitle => {
  const root = 'app/model.c4';
  const shared = 'shared/extension.c4';
  const files = { [root]: model("'Kind title'"), [shared]: attachment('calls', 'Kind title') };
  const configs = { 'app/likec4.config.json': '{name:"app",include:{paths:["../shared"]}}' };
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const before = m.getRelationships();
  expect(before).toMatchObject([{ title: 'Kind title', metadata: { owner: 'ops' }, extendedBy: [{ address: { file: shared } }] }]);
  expect(() => m.updateRelationship(selector, { metadata: { owner: null }, ...(clearTitle && { label: null }) }))
    .toThrow(expect.objectContaining({ field: clearTitle ? 'label' : 'source' }));
  expect(m.serialize()).toEqual(files);
  expect(m.getRelationships()).toEqual(before);
});

it('C04 refuses acquiring a plausible untitled extension without the receiver import', async () => {
  const root = 'app/model.c4';
  const extension = 'app/extension.c4';
  const provider = 'provider/model.c4';
  const files = {
    [root]: "import remote from 'provider'\n" + specification + "model { a = service a -[bare]-> remote 'Own title' }\n",
    [extension]: 'model { extend a -[bare]-> remote {} }\n',
    [provider]: 'specification { element service }\nmodel { remote = service }\n',
  };
  const projects = ['app', 'provider'].map(name => ({ root: name, config: { name } }));
  const configs = Object.fromEntries(projects.map(({ root, config }) => [root + '/likec4.config.json', JSON.stringify(config)]));
  const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs })).bind('app');
  const before = m.getRelationships();
  expect(before).toMatchObject([{ sourceFqn: 'a', targetFqn: '@provider.remote', title: 'Own title' }]);
  expect(before[0]?.extendedBy ?? []).toEqual([]);
  const links = await linkedCatalogueReferences(files, { configuredProjects: projects, declarationLocations: true });
  expect(links.filter(r => r.text === 'remote' && r.role.endsWith('relationship-endpoint')).toSorted((a, b) => a.file.localeCompare(b.file))
    .map(r => [r.file, r.declaration?.file ?? null]))
    .toEqual([[extension, null], [root, provider]]);
  expect(() => m.updateRelationship({ source: 'a', target: '@provider.remote' }, { label: null }))
    .toThrow(expect.objectContaining({ field: 'label' }));
  expect(m.serialize()).toEqual(files);
  expect(m.getRelationships()).toEqual(before);
});

it.each(baseFields)('C05 applies logical $field removal through SDK, CLI and batch', async ({ field, key }) => {
  const original = { [file]: model(populated) };
  const sdk = LikeC4Mutator.fromFiles(original);
  const selected = { ...selector, matchTitle: 'Own title' };
  expect(sdk.updateRelationship(selected, { [field]: null })).toEqual({ changedFiles: [file] });
  const cli = await runDeploymentWrite(original, { command: 'update-relationship', flags: [
    '--source', 'a', '--target', 'b', '--match-title', 'Own title', '--unset-' + field, '--json',
  ] });
  const batch = await runDeploymentWrite(original, { mutations: [{ op: 'updateRelationship', ...selected, [field]: null }] });
  for (const result of [cli, batch]) {
    expect(result.code, result.stderr).toBe(0);
    expect(result.files).toEqual(sdk.serialize());
    expect(relationRegion(result.files[file]!)).not.toMatch(new RegExp(`(?:Own|One|Two) ${key}`, 'i'));
  }
});

it.each(baseFields)('C05 applies deployment $key removal through SDK, CLI and batch', async ({ key }) => {
  const original = { [file]: deployment(populated) };
  const sdk = LikeC4Mutator.fromFiles(original);
  expect(sdk.updateDeploymentRelationship({ ...deploymentSelector, title: 'Own title' }, { [key]: null }))
    .toEqual({ changedFiles: [file] });
  const cli = await runDeploymentWrite(original, { command: 'update-deployment-relationship', flags: [
    '--source', '{"id":"a"}', '--target', '{"id":"b"}', '--match-title', 'Own title', '--unset-' + key, '--json',
  ] });
  const batch = await runDeploymentWrite(original, { mutations: [{
    op: 'updateDeploymentRelationship', ...deploymentSelector, matchTitle: 'Own title', [key]: null,
  }] });
  for (const result of [cli, batch]) {
    expect(result.code, result.stderr).toBe(0);
    expect(result.files).toEqual(sdk.serialize());
    expect(relationRegion(result.files[file]!)).not.toMatch(new RegExp(`(?:Own|One|Two) ${key}`, 'i'));
  }
});

it('C05 preserves omitted, empty and non-null text and rejects malformed text', async () => {
  const original = { [file]: model("'Own title' { technology 'body' }") };
  const sdk = LikeC4Mutator.fromFiles(original);
  const flags = ['--source', 'a', '--target', 'b', '--match-title', 'Own title'];
  const cli = await runDeploymentWrite(original, {
    command: 'update-relationship', flags: [...flags, '--label', '', '--json'],
  });
  const batch = await runDeploymentWrite(original, { mutations: [{ op: 'updateRelationship', ...selector, label: '' }] });
  for (const result of [cli, batch]) {
    expect(result.code, result.stderr).toBe(0);
    expect(relationRegion(result.files[file]!)).toContain("b '' { technology 'body' }");
  }
  expect(sdk.updateRelationship(selector, { label: 'Renamed' })).toEqual({ changedFiles: [file] });
  expect(relationRegion(sdk.serialize()[file]!)).toContain("b 'Renamed' { technology 'body' }");
  const badSdk = LikeC4Mutator.fromFiles(original);
  expect(() => badSdk.updateRelationship(selector, { label: { txt: 1 } as never })).toThrow(expect.objectContaining({ field: 'label' }));
  expect(badSdk.serialize()).toEqual(original);
  const badCli = await runDeploymentWrite(original, {
    command: 'update-relationship', flags: [...flags, '--label-text', '{"txt":1}'], output: 'existing',
  });
  const badBatch = await runDeploymentWrite(original, {
    mutations: [{ op: 'updateRelationship', ...selector, label: { txt: 1 } }], output: 'existing',
  });
  expect(badCli.stderr).toContain('--label-text:');
  expect(badBatch.stderr).toContain('mutations[0].label:');
  for (const result of [badCli, badBatch]) {
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.files).toEqual(original);
    expect(result.output).toEqual({ 'sentinel.txt': 'keep' });
  }
  const d = LikeC4Mutator.fromFiles({ [file]: deployment("'Own title' { technology 'body' }") });
  expect(d.updateDeploymentRelationship(deploymentSelector, { description: '' })).toEqual({ changedFiles: [file] });
  const bytes = relationRegion(d.serialize()[file]!);
  expect(bytes).toContain("'Own title'");
  expect(bytes).toContain("technology 'body'");
  expect(bytes).toContain("description ''");
});

it.each(baseFields)('C05 preflight rejects malformed logical $field and deployment $key', ({ field, key }) => {
  const malformed = { txt: 1 };
  expectDeploymentDecodeError({ op: 'updateRelationship', ...selector, [field]: malformed }, field);
  expectDeploymentDecodeError({ op: 'updateDeploymentRelationship', ...deploymentSelector, [key]: malformed }, key);
});

it('C05 reports a native attachment refusal on the supplied field and publishes no files', async () => {
  const files = { [file]: model("'Own title'"), [extension]: attachment('calls', 'Own title') };
  const sdk = LikeC4Mutator.fromFiles(files);
  const before = sdk.getRelationships();
  expect(before[0]?.extendedBy).toHaveLength(1);
  expect(() => sdk.updateRelationship(selector, { label: null })).toThrow(expect.objectContaining({ field: 'label' }));
  expect(sdk.serialize()).toEqual(files);
  expect(sdk.getRelationships()).toEqual(before);
  const cli = await runDeploymentWrite(files, { command: 'update-relationship', flags: [
    '--source', 'a', '--target', 'b', '--unset-label',
  ], output: 'existing' });
  const batch = await runDeploymentWrite(files, {
    mutations: [{ op: 'updateRelationship', ...selector, label: null }], output: 'existing',
  });
  expect(cli.stderr).toContain('--unset-label:');
  expect(batch.stderr).toContain('mutations[0].label:');
  for (const result of [cli, batch]) {
    expect([result.code, result.stdout]).toEqual([1, '']);
    expect(result.output).toEqual({ 'sentinel.txt': 'keep' });
    expect(result.files).toEqual(files);
    expect(LikeC4Mutator.fromFiles(result.files).getRelationships()).toEqual(before);
  }
});
