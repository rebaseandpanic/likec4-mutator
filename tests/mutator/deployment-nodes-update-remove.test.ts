/**
 * Updating and removing deployment nodes (US-7, US-8, US-12 / INV-8 for
 * node removals).
 *
 *  - Updates: strings of both declaration forms (row 47), collections with
 *    the `extend <node>` strip (row 48), a body-level `icon` (row 49), the
 *    syntax-error guard (row 50).
 *  - Selectors of both operations (row 51).
 *  - Removal: the cascade (row 52), deployment views that refer to the
 *    subtree (row 53), children declared in `extend` bodies (row 54), and
 *    surviving references (row 55).
 *
 * Expected values come from the request itself, the input text, and the
 * model LikeC4 1.60.0 builds from the same files (`buildLikeC4Model`,
 * `linkedReferences`, `validateLikeC4` and the deployment agreement
 * helpers).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import type { UpdateDeploymentNodePatch } from '../../src/mutator/deployment-ops.js';
import type { MetadataPatch } from '../../src/mutator/metadata-ops.js';
import type { TextInput } from '../../src/mutator/text-values.js';
import { LikeC4Workspace } from '../../src/index.js';
import { C4Parser } from '../../src/parser/parser.js';
import { expectAuthoredDeploymentRelation } from '../helpers/deployment-move.js';
import {
  buildLikeC4Model,
  computedViews,
  expectDeploymentInstancesAgreeWithLikeC4,
  expectDeploymentNodesAgreeWithLikeC4,
  expectDeploymentRelationshipsAgreeWithLikeC4,
  expectValidLikeC4,
  linkedCatalogueReferences,
  linkedReferences,
  validateLikeC4,
} from '../helpers/likec4-model.js';

const FIXTURES = join(import.meta.dirname, '..', 'fixtures');

const nodeTextDefaults = "specification { deploymentNode vm { title 'Kind title' summary 'Kind summary' description 'Kind description' technology 'Kind tech' } }\n";

const deploymentKinds = `specification {
  element service
  tag oldKind
  tag newKind
  tag own
  tag extended
  deploymentNode zone
  deploymentNode vm {
    #oldKind
    title 'VM default'
    technology 'Hypervisor'
    style { color red }
  }
  deploymentNode rack {
    #newKind
    title 'Rack default'
    technology 'Bare metal'
    style { color green }
  }
}
`;

it.each([
  ['name-first', 'host = vm', 'host = rack'],
  ['kind-first', 'vm host', 'rack host'],
])('TC-001 reassigns an extension child in its %s header and retains native bindings', async (_, header, replacement) => {
  const files = {
    'model.c4': deploymentKinds + 'model { app = service }\ndeployment { zone region { zone cell } zone peer }\n',
    'extension.c4': `deployment {
  extend region.cell {
    ${header} {
      description 'Own description'
      // Keep beside the instance.
      unit = instanceOf app
    }
  }
}
`,
    'references.c4': `deployment {
  extend region.cell.host {
    zone child
  }
  region.cell.host.unit -> peer
}
views { deployment view hosts { include region.cell.host } }
`,
  };
  const id = 'region.cell.host';
  const checkBindings = async (sources: Record<string, string>) => {
    expect(await linkedCatalogueReferences(sources)).toEqual(expect.arrayContaining([
      expect.objectContaining({ file: 'extension.c4', role: 'extend-node-target', target: { deployment: 'region.cell' } }),
      expect.objectContaining({ file: 'references.c4', role: 'extend-node-target', target: { deployment: id } }),
      expect.objectContaining({ file: 'references.c4', role: 'predicate-item', target: { deployment: id } }),
    ]));
    const native = await buildLikeC4Model(sources);
    expect(native.errors).toEqual([]);
    expect(native.deployments.elements).toMatchObject({
      [`${id}.unit`]: { element: 'app' }, [`${id}.child`]: { kind: 'zone' },
    });
    expect(native.deployments.relations).toMatchObject([{ source: { deployment: `${id}.unit` }, target: { deployment: 'peer' } }]);
    return native.deployments;
  };
  expect((await checkBindings(files)).getters[id]).toMatchObject({ title: 'VM default', technology: 'Hypervisor', tags: ['oldKind'] });
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateDeploymentNode(id, { kind: 'rack' }).changedFiles).toEqual(['extension.c4']);
  const written = mutator.serialize();
  expect(written).toEqual(edited(files, 'extension.c4', header, replacement));
  const native = await checkBindings(written);
  expect(native.elements[id]).toMatchObject({ kind: 'rack', style: { color: 'green' } });
  expect(native.getters[id]).toMatchObject({
    title: 'Rack default', technology: 'Bare metal', tags: ['newKind'], description: 'Own description',
  });
});

it('TC-002 recomputes deployment node and directional endpoint kind and tag predicates', async () => {
  const outgoing = [{ source: 'host', target: 'right' }];
  const incoming = [{ source: 'left', target: 'host' }];
  const nodeViews = [
    ['oldKindNodes', 'kind is vm', ['host', 'steady'], ['steady']],
    ['newKindNodes', 'kind is rack', ['steady'], ['host', 'steady']],
    ['oldTagNodes', 'tag is #oldKind', ['host', 'steady'], ['steady']],
    ['newTagNodes', 'tag is #newKind', ['steady'], ['host', 'steady']],
    ['ownTagNodes', 'tag is #own', ['host', 'steady'], ['host', 'steady']],
    ['extensionTagNodes', 'tag is #extended', ['host', 'steady'], ['host', 'steady']],
  ] as const;
  const edgeViews = [
    ['oldSourceKind', 'source.kind is vm', outgoing, []],
    ['newSourceKind', 'source.kind is rack', [], outgoing],
    ['oldTargetKind', 'target.kind is vm', incoming, []],
    ['newTargetKind', 'target.kind is rack', [], incoming],
    ['oldSourceTag', 'source.tag is #oldKind', outgoing, []],
    ['newSourceTag', 'source.tag is #newKind', [], outgoing],
    ['oldTargetTag', 'target.tag is #oldKind', incoming, []],
    ['newTargetTag', 'target.tag is #newKind', [], incoming],
  ] as const;
  const viewRules = [
    ...nodeViews.map(([id, filter]) => `deployment view ${id} { include steady\n include * where ${filter} }`),
    ...edgeViews.map(([id, filter]) => `deployment view ${id} {
  include steady
  include left -> host where ${filter}
  include host -> right where ${filter}
}`),
  ];
  const files = {
    'model.c4': deploymentKinds + `deployment {
  host = vm { #own }
  extend host { #extended }
  zone steady
  zone left
  zone right
  left -> host
  host -> right
}
`,
    'views.c4': `views {\n${viewRules.join('\n')}\n}\n`,
  };
  const before = await computedViews(files);
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateDeploymentNode('host', { kind: 'rack' }).changedFiles).toEqual(['model.c4']);
  const written = mutator.serialize();
  expect(written).toEqual(edited(files, 'model.c4', 'host = vm', 'host = rack'));
  const after = await computedViews(written);
  for (const [id, , oldNodes, newNodes] of nodeViews) {
    expect(before[id]?.nodes.toSorted(), id).toEqual(oldNodes);
    expect(after[id]?.nodes.toSorted(), id).toEqual(newNodes);
  }
  for (const [id, , oldEdges, newEdges] of edgeViews) {
    expect(before[id]?.edges, id).toEqual(oldEdges);
    expect(after[id]?.edges, id).toEqual(newEdges);
  }
  const native = await buildLikeC4Model(written);
  expect(native.errors).toEqual([]);
  expect(native.deployments.getters.host?.tags.toSorted()).toEqual(['extended', 'newKind', 'own']);
});

it('TC-003 composes spelling, text removal and writable extension tag clearing with the kind', () => {
  const files = {
    'model.c4': deploymentKinds + "deployment { host = vm 'Own title' { #own } }\n",
    'ext.c4': 'deployment { extend host { #extended } }\n',
  };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateDeploymentNode('host', { kind: 'rack', declarationForm: 'kind-first', title: null, tags: [] }))
    .toEqual({ changedFiles: ['model.c4', 'ext.c4'] });
  const written = mutator.serialize();
  expect(written['model.c4']).toMatch(/deployment \{ rack host\s*\{\s*\}/);
  expect(written['ext.c4']).toMatch(/extend host\s*\{\s*\}/);
  expect(mutator.getDeploymentNode('host')).toMatchObject({ kind: 'rack', title: 'Rack default', tags: ['newKind'] });
});

it('TC-003 leaves the old kind, tags and revisions on a read-only extension refusal', async () => {
  const files = {
    'app/model.c4': deploymentKinds + "deployment { host = vm 'Own title' { #own } }\nlikec4lib { icons { tech:kind-source } }\n",
    'shared/ext.c4': 'deployment { extend host { #extended } }\nlikec4lib { icons { tech:kind-contribution } }\n',
  };
  const mutator = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
  } })).bind('app');
  const revisions = () => mutator.listLibraryIcons({ kind: 'custom' }).flatMap(icon =>
    icon.kind === 'custom' ? [{ file: icon.file, revision: icon.address.revision }] : []);
  const before = revisions();
  expect(before).toEqual(expect.arrayContaining([
    { file: 'app/model.c4', revision: { version: 0, issuer: expect.any(String) } },
    { file: 'shared/ext.c4', revision: { version: 0, issuer: expect.any(String) } },
  ]));
  expectRejected(mutator, 'file', 'host', () =>
    mutator.updateDeploymentNode('host', { kind: 'rack', declarationForm: 'kind-first', title: null, tags: [] }));
  expect(revisions()).toEqual(before);
  expect(mutator.getDeploymentNode('host')).toMatchObject({ kind: 'vm', title: 'Own title' });
  expect(mutator.getDeploymentNode('host')?.tags?.toSorted()).toEqual(['extended', 'oldKind', 'own']);
});

it.each([
  ['orphan receiver', 'missing', 'zone peer'],
  ['ambiguous intermediate receiver', 'root.branch.leaf', 'zone root { zone branch { zone leaf } zone branch }'],
])('TC-004 requires full source proof for an %s even for a same-kind request', (_, receiver, roots) => {
  const id = `${receiver}.host`;
  const source = deploymentKinds + `deployment { ${roots}\n extend ${receiver} { host = vm 'Own' } }\n`;
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': source });
  expectRejected(mutator, 'id', id, () => mutator.updateDeploymentNode(id, { kind: 'rack', title: null }));
  expectRejected(mutator, 'id', id, () => mutator.updateDeploymentNode(id, { kind: 'vm' }));
  expect(mutator.updateDeploymentNode(id, { title: 'Legacy' }).changedFiles).toEqual(['model.c4']);
  expect(mutator.serialize()['model.c4']).toBe(source.replace("host = vm 'Own'", "host = vm 'Legacy'"));
  expect(mutator.updateDeploymentNode(id, { declarationForm: 'kind-first', title: 'Legacy form' }))
    .toEqual({ changedFiles: ['model.c4'] });
  expect(mutator.serialize()['model.c4']).toBe(source.replace("host = vm 'Own'", "vm host 'Legacy form'"));
});

it.each([
  {
    location: 'the immediate receiver', id: 'root.host', brokenFile: 'model.c4',
    files: { 'model.c4': deploymentKinds + "deployment { zone root extend root☃ { host = vm 'Own' } }\n" },
  },
  {
    location: 'a receiver ancestor declared in another file', id: 'root.branch.host', brokenFile: 'branch.c4',
    files: {
      'model.c4': deploymentKinds + "deployment { zone root extend root.branch { host = vm 'Own' } }\n",
      'branch.c4': 'deployment { extend root☃ { zone branch } }\n',
    },
  },
])('TC-004 refuses a recovered extend header at $location before changing kind or ordinary fields', ({ id, brokenFile, files }) => {
  const sources = files as Record<string, string>;
  const mutator = LikeC4Mutator.fromFiles(sources);
  const source = sources[brokenFile]!;
  const offset = source.indexOf('☃');
  const linesBefore = source.slice(0, offset).split('\n');
  const line = linesBefore.length;
  const column = linesBefore.at(-1)!.length + 1;
  expect(mutator.validate()).not.toEqual([]);
  expect(mutator.getDeploymentNode(id)).toMatchObject({ kind: 'vm', title: 'Own' });
  for (const patch of [{ kind: 'vm' }, { kind: 'rack', title: null }]) {
    const error = expectRejected(mutator, 'id', id, () => mutator.updateDeploymentNode(id, patch));
    expect(error.related).toEqual([{
      project: 'default', file: brokenFile, line, column, construct: 'syntax-diagnostic',
      range: { offset, end: offset + 1, line: line - 1, column: column - 1 },
    }]);
  }
});

it.each(['☃', ''] as const)('TC-004 accepts a same-kind request with unrelated recovery in the same file (%j before extend)', async earlierError => {
  const file = 'model.c4';
  const source = deploymentKinds + `deployment {
  zone root
  ${earlierError}
  extend root { host = vm 'Own' }
  zone unrelated
  extend unrelated☃ { other = vm }
}
` + (earlierError ? '}\n' : '');
  const files = { [file]: source };
  const mutator = LikeC4Mutator.fromFiles(files);
  const diagnostics = mutator.validate();
  expect(diagnostics.length).toBeGreaterThan(0);
  if (earlierError) {
    expect(new C4Parser().parse(source).errors).toContainEqual(expect.objectContaining({ offset: source.indexOf(earlierError) }));
  }
  expect(await linkedCatalogueReferences(files)).toContainEqual(expect.objectContaining({
    file, role: 'extend-node-target', text: 'root', target: { deployment: 'root' },
  }));
  expect(mutator.updateDeploymentNode('root.host', { kind: 'vm' })).toEqual({ changedFiles: [] });
  expect(mutator.serialize()).toEqual(files);
  expect(mutator.validate()).toEqual(diagnostics);
});

it('TC-004 changes an extension child kind while preserving an unrelated sibling relation', async () => {
  const file = 'model.c4';
  const source = deploymentKinds + 'deployment { zone root extend root { zone sibling { -> missing } host = vm } }\n'
    + 'likec4lib { icons { tech:kind-with-sibling } }\n';
  const files = { [file]: source };
  const observe = (input: Record<string, string>) => expectAuthoredDeploymentRelation(input, file, '-> missing',
    { deployment: 'root.sibling', declaration: 'zone sibling' }, ['missing', null], 'target-link');
  const before = await observe(files);
  const m = LikeC4Mutator.fromFiles(files);
  expect(m.getLibraryIcon('tech:kind-with-sibling')).toMatchObject({ address: { revision: { version: 0 } } });
  expect(m.updateDeploymentNode('root.host', { kind: 'rack' })).toEqual({ changedFiles: [file] });
  expect(m.serialize()).toEqual({ [file]: source.replace('host = vm', 'host = rack') });
  expect(m.getDeploymentNode('root.host')).toMatchObject({ kind: 'rack' });
  expect((await observe(m.serialize())).range).toEqual(before.range);
  expect(m.getLibraryIcon('tech:kind-with-sibling')).toMatchObject({ address: { revision: { version: 1 } } });
});

it('TC-004 rejects an extension of an instance and checks extra fields on a kind-only patch', async () => {
  const file = 'model.c4';
  const text = 'extend root.unit { host = vm }';
  const source = deploymentKinds + `model { service sample }\ndeployment { zone root { unit = instanceOf sample } ${text} }\n`;
  const files = { [file]: source };
  const m = LikeC4Mutator.fromFiles(files);
  expect(await linkedCatalogueReferences(files)).toContainEqual(expect.objectContaining({
    file, role: 'extend-node-target', text: 'root.unit', target: null,
  }));
  expect(m.getDeploymentInstance('root.unit')).toMatchObject({ element: 'sample' });
  const offset = source.indexOf(text);
  const error = expectRejected(m, 'id', 'root.unit.host', () => m.updateDeploymentNode('root.unit.host', { kind: 'rack' }));
  expect(error.related).toEqual([expect.objectContaining({ file, construct: 'extend-block', range: expect.objectContaining({ offset, end: offset + text.length }) })]);
  expect(m.updateDeploymentNode('root.unit.host', { title: 'Authored' })).toEqual({ changedFiles: [file] });
  expect(m.serialize()[file]).toContain("host = vm 'Authored'");

  const patch = { kind: 'rack', unknownField: true };
  expectRejected(m, 'unknownField', 'root', () => m.updateDeploymentNode('root', patch));
});

it.each([
  ['bad.kind', ''], ['missing', ''], ['service', ''],
  ['rack', 'specification { deploymentNode rack }\n'], ['vm', 'specification { deploymentNode vm }\n'],
])('TC-005 refuses an invalid, missing or ambiguous requested kind %s', (kind, otherSpec) => {
  const mutator = LikeC4Mutator.fromFiles({
    'model.c4': deploymentKinds + otherSpec + 'deployment { host = vm }\n',
  });
  const error = expectRejected(mutator, 'kind', 'host', () => mutator.updateDeploymentNode('host', { kind }));
  if (otherSpec !== '') {
    const file = 'model.c4';
    const source = mutator.serialize()[file]!;
    const prefix = 'deploymentNode ';
    const keyword = prefix + kind;
    const first = source.indexOf(keyword) + prefix.length;
    const second = source.indexOf(keyword, first) + prefix.length;
    expect(second).toBeGreaterThan(first);
    expect(error.related).toEqual([first, second].map(offset => {
      const line = source.slice(0, offset).split('\n').length;
      const column = offset - source.lastIndexOf('\n', offset);
      return { project: 'default', file, line, column, construct: 'kind-declaration',
        range: { offset, end: offset + kind.length, line: line - 1, column: column - 1 } };
    }));
  }
});

it('TC-005 refuses declared reserved kind self and retains the host and descendant in LikeC4', async () => {
  const iconName = 'tech:reserved-kind-revision';
  const files = { 'model.c4': `specification { deploymentNode vm deploymentNode self }
deployment { host = vm { vm leaf } }
likec4lib { icons { ${iconName} } }
` };
  const mutator = LikeC4Mutator.fromFiles(files);
  const revision = () => {
    const icon = mutator.getLibraryIcon(iconName);
    return icon?.kind === 'custom' ? icon.address.revision : undefined;
  };
  const before = revision();
  expect(before).toEqual({ version: 0, issuer: expect.any(String) });
  expectRejected(mutator, 'kind', 'host', () => mutator.updateDeploymentNode('host', { kind: 'self' }));
  expect(mutator.serialize()).toEqual(files);
  expect(revision()).toEqual(before);
  const native = await buildLikeC4Model(mutator.serialize());
  expect(native.deployments.elements).toMatchObject({ host: { kind: 'vm' }, 'host.leaf': { kind: 'vm' } });
});

it('TC-005 can replace a duplicated previous kind and no-ops with a unique current kind', () => {
  const source = deploymentKinds + 'specification { deploymentNode vm }\ndeployment { host = vm }\n';
  const mutator = LikeC4Mutator.fromFiles({ 'model.c4': source });
  expect(mutator.updateDeploymentNode('host', { kind: 'rack' }).changedFiles).toEqual(['model.c4']);
  expect(mutator.updateDeploymentNode('host', { kind: 'rack' }).changedFiles).toEqual([]);
  expect(mutator.serialize()['model.c4']).toBe(source.replace('host = vm', 'host = rack'));
});

it('TC-005 deployment kind uniqueness is scoped to the bound project', async () => {
  const files = {
    'app/model.c4': deploymentKinds + 'deployment { host = vm }\n',
    'peer/model.c4': 'specification { deploymentNode rack }\ndeployment { host = rack }\n',
  };
  const mutator = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'app/likec4.config.json': '{"name":"app"}', 'peer/likec4.config.json': '{"name":"peer"}',
  } })).bind('app');
  expect(mutator.updateDeploymentNode('host', { kind: 'rack' }).changedFiles).toEqual(['app/model.c4']);
  expect(mutator.serialize()).toEqual(edited(files, 'app/model.c4', 'host = vm', 'host = rack'));
});

it.each([
  ['unknown host', 'absent', 'deployment { host = vm }'],
  ['duplicate host', 'host', 'deployment { host = vm host = vm }'],
  ['instance', 'host.unit', 'model { app = service } deployment { host = vm { unit = instanceOf app } }'],
  ['recovered host body', 'host', 'deployment { host = vm { title } }'],
])('TC-006 refuses a kind write on an %s without changing the other reads', (_, id, source) => {
  const mutator = LikeC4Mutator.fromFiles({
    'spec.c4': deploymentKinds + 'deployment { zone peer }\n', 'model.c4': source,
  });
  if (id === 'host' && source.includes('title')) expect(mutator.validate()).not.toEqual([]);
  expectRejected(mutator, 'id', id, () => mutator.updateDeploymentNode(id, { kind: 'rack' }));
  expect(mutator.getDeploymentNode('peer')).toMatchObject({ kind: 'zone' });
});

it('TC-006 refuses a kind write on a read-only host', async () => {
  const files = { 'app/spec.c4': deploymentKinds, 'shared/model.c4': 'deployment { host = vm }\n' };
  const mutator = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
  } })).bind('app');
  expect(mutator.getDeploymentNode('host')).toMatchObject({ kind: 'vm' });
  expectRejected(mutator, 'id', 'host', () => mutator.updateDeploymentNode('host', { kind: 'rack' }));
});

it('TC-006 retains the old kind when an affected deployment view binding is unproved', () => {
  const mutator = LikeC4Mutator.fromFiles({
    'model.c4': deploymentKinds + 'deployment { host = vm }\n',
    'views.c4': 'views { deployment view links { include host.missing } }\n',
  });
  expectRejected(mutator, 'kind', 'host', () => mutator.updateDeploymentNode('host', { kind: 'rack' }));
  expect(mutator.getDeploymentNode('host')).toMatchObject({ kind: 'vm' });
});

it('R4 rejects unsupported receiver fields on strict patches and retains legacy updates', () => {
  const source = {
    'nodes.c4': "specification { element service deploymentNode vm }\nmodel { app = service 'Element' }\n" +
      "deployment { prod = vm 'Host' { unit = instanceOf app 'Instance' } }",
  };
  const mutator = LikeC4Mutator.fromFiles(source);
  const badElementPatch = { file: 'nodes.c4', title: null };
  const badNodePatch = { element: 'app', title: null };
  const badFormPatch: UpdateDeploymentNodePatch & { element: string } = { declarationForm: 'kind-first', element: 'app' };
  const badInstancePatch = { name: 'unit', title: null };
  expect(() => mutator.updateElement('app', badElementPatch)).toThrow(expect.objectContaining({ field: 'file' }));
  expect(() => mutator.updateDeploymentNode('prod', badNodePatch)).toThrow(expect.objectContaining({ field: 'element' }));
  expect(() => mutator.updateDeploymentNode('prod', badFormPatch)).toThrow(expect.objectContaining({ field: 'element' }));
  expect(() => mutator.updateDeploymentInstance('prod.unit', badInstancePatch)).toThrow(expect.objectContaining({ field: 'name' }));
  expect(mutator.serialize()).toEqual(source);
  expectRejected(mutator, 'summary', 'missing', () => mutator.updateDeploymentNode('missing', {
    declarationForm: 'kind-first', summary: { txt: 1 } as unknown as TextInput,
  }));

  const legacyPatch = { element: 'app', title: 'Renamed host' };
  expect(mutator.updateDeploymentNode('prod', legacyPatch).changedFiles).toEqual(['nodes.c4']);
  expect(mutator.getDeploymentNode('prod')?.title).toBe('Renamed host');
  expect(mutator.updateDeploymentNode('prod', { title: null }).changedFiles).toEqual(['nodes.c4']);
  expect(mutator.getDeploymentNode('prod')?.title).toBe('prod');
});

it.each([["'Inline'", 'Inline'], ["''", 'Named']])(
  'U04 unsets a node title and preserves summary precedence for %s during form conversion',
  async (summary, expected) => {
    const original = nodeTextDefaults + `deployment {\n  prod = vm 'Own title' /* inline */ ${summary} {\n` +
      "    title /* keep title comment */ 'Masked'\n    summary 'First'\n    summary 'Named'\n  }\n}\n";
    const mutator = LikeC4Mutator.fromFiles({ 'nodes.c4': original });
    expect(mutator.getDeploymentNode('prod')).toMatchObject({ title: 'Own title', summary: expected });
    expect(mutator.updateDeploymentNode('prod', { declarationForm: 'kind-first', title: null }).changedFiles).toEqual(['nodes.c4']);
    const written = mutator.serialize()['nodes.c4']!;
    expect(written).toContain('vm prod');
    expect(written).not.toContain("'Own title'");
    expect(written).not.toContain("'Masked'");
    expect(written).toContain('/* inline */');
    expect(written).toContain('/* keep title comment */');
    expect(written).toContain("summary 'First'\n    summary 'Named'");
    if (expected === 'Inline') expect(written).toContain("summary 'Inline'");
    else expect(written).not.toContain("summary ''");
    expect(mutator.getDeploymentNode('prod')).toMatchObject({ title: 'Kind title', summary: expected });
    const native = await buildLikeC4Model(mutator.serialize());
    expect(native.errors).toEqual([]);
    expect(native.deployments.getters.prod).toMatchObject({ title: 'Kind title', summary: expected });
  },
);

it('U04 clears node summary, description and technology and distinguishes empty and absent title', async () => {
  const source = nodeTextDefaults + `deployment {
  prod = vm '' 'Own summary' {
    summary 'First'
    summary /* keep */ 'Second'
    description 'Own description'
    technology 'Own tech'
  }
  empty = vm { summary '' }
  absent = vm
}
`;
  const mutator = LikeC4Mutator.fromFiles({ 'nodes.c4': source });
  expect(mutator.getDeploymentNode('prod')?.title).toBe('');
  expect(mutator.getDeploymentNode('empty')?.summary).toBe('');
  expect(mutator.updateDeploymentNode('absent', { summary: null }).changedFiles).toEqual([]);
  expect(mutator.serialize()['nodes.c4']).toBe(source);
  mutator.updateDeploymentNode('prod', { summary: null, description: null, technology: null });
  mutator.updateDeploymentNode('empty', { summary: null });
  const written = mutator.serialize()['nodes.c4']!;
  expect(written).not.toMatch(/Own summary|Own description|Own tech|'First'|'Second'|summary ''/);
  expect(written).toContain("prod = vm ''");
  expect(written).toContain('/* keep */');
  const expected = { summary: 'Kind summary', description: 'Kind description', technology: 'Kind tech' };
  expect(mutator.getDeploymentNode('prod')).toMatchObject(expected);
  expect(mutator.getDeploymentNode('empty')?.summary).toBe('Kind summary');
  const native = await buildLikeC4Model(mutator.serialize());
  expect(native.errors).toEqual([]);
  expect(native.deployments.getters.prod).toMatchObject(expected);
});

it('U05 proves a node text-only write before publishing and checks no-op source selection', async () => {
  const broken = { 'nodes.c4': nodeTextDefaults + "deployment { prod = vm 'Own title' }\n}\n" };
  const invalid = LikeC4Mutator.fromFiles(broken);
  expect(invalid.validate().length).toBeGreaterThan(0);
  expectRejected(invalid, 'title', 'prod', () => invalid.updateDeploymentNode('prod', { title: null }));

  const sources = {
    'app/m.c4': nodeTextDefaults + 'deployment { single = vm duplicate = vm }',
    'shared/m.c4': 'deployment { duplicate = vm protectedHost = vm }',
  };
  const app = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs: {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
  } })).bind('app');
  for (const key of ['title', 'summary', 'description', 'technology'] as const) {
    for (const id of ['duplicate', 'protectedHost', 'missing']) {
      expectRejected(app, 'id', id, () => app.updateDeploymentNode(id, { [key]: null }));
    }
    expect(app.updateDeploymentNode('single', { [key]: null }).changedFiles).toEqual([]);
    expect(app.serialize()).toEqual(sources);
  }
});

it('U05 converts a nested node while preserving unrelated logical and deployment links', async () => {
  const file = 'nodes.c4';
  const other = 'references.c4';
  const files = {
    [file]: nodeTextDefaults.replace('specification {', 'specification { element service') +
      "model { root = service { prod = service 'Logical prod' } marker = service }\n" +
      "deployment { root = vm { prod = vm 'Own prod' } other = vm }\n",
    [other]: 'model { marker -> root.prod { navigateTo monitor } }\n' +
      'views { dynamic view monitor { marker -> root.prod } view broken of root.prod.absent { include * }\n' +
      '  deployment view brokenDeployment { include other.absent }\n}\n',
  };
  const expected = [
    { file: other, role: 'navigate-to', text: 'monitor', target: { view: 'monitor' } },
    { file: other, role: 'view-of', text: 'root.prod.absent', target: null },
    { file: other, role: 'predicate-item', text: 'other.absent', target: null },
  ];
  const checkReferences = async (sources: Record<string, string>) => {
    const refs = await linkedCatalogueReferences(sources);
    for (const entry of expected) expect(refs).toContainEqual(expect.objectContaining(entry));
  };
  await checkReferences(files);
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.updateDeploymentNode('root.prod', { declarationForm: 'kind-first' }).changedFiles).toEqual([file]);
  expect(mutator.serialize()).toEqual({ ...files, [file]: files[file].replace("prod = vm 'Own prod'", "vm prod 'Own prod'") });
  expect(mutator.getElement('root.prod')?.title).toBe('Logical prod');
  expect(mutator.getDeploymentNode('root.prod')?.title).toBe('Own prod');
  await checkReferences(mutator.serialize());
});

it.each([
  { id: 'prod.eu', text: 'prod.eu.absent', role: 'predicate-item', before: 'views { deployment view broken { include ', after: ' } }\n' },
  { id: 'prod', text: 'prod.absent', role: 'extend-node-target', before: 'deployment { extend ', after: ' { vm spare } }\n' },
  { id: 'prod.eu', text: 'workload.absent', role: 'predicate-item', before: 'views { deployment view broken { include ', after: ' } }\n' },
])('U05 reports the affected deployment site $text from another file', async ({ id, text, role, before, after }) => {
  const file = 'reference.c4';
  const files = { 'nodes.c4': nodeTextDefaults + 'deployment { prod = vm { eu = vm { workload = vm } } other = vm { workload = vm } }\n',
    [file]: before + text + after };
  expect(await linkedCatalogueReferences(files)).toContainEqual(expect.objectContaining({ file, text, role, target: null }));
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.getDeploymentNode(id)).not.toBeNull();
  if (text === 'workload.absent') {
    expect(mutator.getDeploymentNode('prod.eu.workload')).not.toBeNull();
    expect(mutator.getDeploymentNode('other.workload')).not.toBeNull();
    const short = { ...files, [file]: before + 'workload' + after };
    expect(await linkedCatalogueReferences(short)).toContainEqual(expect.objectContaining({ file, text: 'workload', role, target: null }));
  }
  const error = expectRejected(mutator, 'declarationForm', id, () => mutator.updateDeploymentNode(id, { declarationForm: 'kind-first' }));
  expect(error.related).toEqual([{
    project: 'default', file, line: 1, column: before.length + 1, construct: 'project-reference',
    range: { offset: before.length, end: before.length + text.length, line: 0, column: before.length },
  }]);
});

it('reorders only the selected deployment node links and retains its trailing comment', async () => {
  const head = "specification { deploymentNode vm { link: https://default.example 'Default'; } }\ndeployment {\n";
  const tail = '  other = vm\n}\n';
  const source = head + "  prod = vm {\n    link: https://first.example 'A' // keep\n    link https://second.example 'B';\n  }\n" + tail;
  const mutator = LikeC4Mutator.fromFiles({ 'nodes.c4': source });
  mutator.updateDeploymentNode('prod', {
    links: [{ url: 'https://second.example', label: 'B' }, { url: 'https://first.example', label: 'A' }],
  });
  const edited = mutator.serialize();
  expect(edited['nodes.c4']).toBe(head + "  prod = vm {\n    link https://second.example 'B';\n    link: https://first.example 'A'\n    // keep\n  }\n" + tail);
  const native = await buildLikeC4Model(edited);
  expect(native.errors).toEqual([]);
  expect(native.deployments.getters.prod?.links.map(({ url, title }) => [url, title]))
    .toEqual([['https://second.example', 'B'], ['https://first.example', 'A']]);
  expect(native.deployments.getters.other?.links.map(({ url, title }) => [url, title]))
    .toEqual([['https://default.example', 'Default']]);
});

/** Every `.c4` file of a fixture workspace, keyed by its path relative to the workspace. */
function readWorkspace(name: string): Record<string, string> {
  const root = join(FIXTURES, name);
  const files: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir).sort()) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith('.c4')) files[relative(root, path)] = readFileSync(path, 'utf8');
    }
  };
  walk(root);
  return files;
}

/** `files` with `search` in `file` replaced by `replacement`; the text must occur. */
function edited(files: Record<string, string>, file: string, search: string, replacement: string): Record<string, string> {
  expect(files[file], `${file} contains ${search}`).toContain(search);
  return { ...files, [file]: files[file]!.replace(search, replacement) };
}

/** BI: run `write`, expect an InvalidWriteError on `field`, no file changed and node `id` read as before. */
function expectRejected(m: LikeC4Mutator, field: string, id: string, write: () => unknown): InvalidWriteError {
  const before = m.serialize();
  const read = m.getDeploymentNode(id);
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(m.serialize()).toEqual(before);
  expect(m.getDeploymentNode(id)).toEqual(read);
  return error as InvalidWriteError;
}

/** Wv: the output is valid and every deployment read agrees with LikeC4. */
async function expectValidWrite(m: LikeC4Mutator): Promise<void> {
  const files = m.serialize();
  await expectValidLikeC4(files);
  await expectDeploymentNodesAgreeWithLikeC4(files, m.listDeploymentNodes());
  await expectDeploymentInstancesAgreeWithLikeC4(files, m.listDeploymentInstances());
  await expectDeploymentRelationshipsAgreeWithLikeC4(files, m.listDeploymentRelationships());
}

/** The node with `id`; it must exist. */
function node(m: LikeC4Mutator, id: string) {
  const found = m.getDeploymentNode(id);
  expect(found, id).not.toBeNull();
  return found!;
}

/** LikeC4's errors as a sorted list with line numbers dropped (a write moves lines). */
async function errorSet(files: Record<string, string>): Promise<string[]> {
  return (await validateLikeC4(files)).map((e) => e.replace(/:\d+:/, ':')).sort();
}

/** True when deployment id `id` is `root` or below it. */
const inSubtree = (id: string, root: string): boolean => id === root || id.startsWith(root + '.');

describe('US-7 strings (row 47)', () => {
  /**
   * Where a declaration is in the input text: its first line, and its last
   * line (`close`) as the start of `after`, the text that follows it.
   */
  interface Declaration {
    id: string;
    first: string;
    close: string;
    after: string;
  }

  // Per fixture: a node in the `kind name` form and one in the `name = kind`
  // form.  One of them gets a body title next to its inline title, the
  // `kind name` node of the clusters has no inline title (the new one goes
  // after its name).
  const CASES: Array<{ fixture: string; file: string; prepare: (files: Record<string, string>) => Record<string, string>; kindName: Declaration; nameKind: Declaration }> = [
    {
      fixture: 'deployment-zones',
      file: 'deployment.c4',
      prepare: (files) =>
        edited(files, 'deployment.c4', "environment prod 'Production' {\n    #primary\n", "environment prod 'Production' {\n    #primary\n    title 'Body title'\n"),
      kindName: { id: 'prod', first: "  environment prod 'Production' {\n", close: '  }\n', after: '  }\n\n  prod.eu.vm1.api -[calls]->' },
      nameKind: { id: 'prod.eu.vm1', first: "      vm1 = host 'VM 1' {\n", close: '      }\n', after: '      }\n\n      host vm2 {' },
    },
    {
      fixture: 'deployment-clusters',
      file: 'deployment.c4',
      prepare: (files) =>
        edited(files, 'deployment.c4', "k8s = cluster 'Main cluster' {\n      #critical\n", "k8s = cluster 'Main cluster' {\n      #critical\n      title 'Body title'\n"),
      kindName: { id: 'main.k8s.apps', first: '      namespace apps {\n', close: '      }\n', after: '      }\n\n      namespace data {' },
      nameKind: { id: 'main.k8s', first: "    k8s = cluster 'Main cluster' {\n", close: '    }\n', after: '    }\n  }\n\n  main.k8s.apps.ui ->' },
    },
  ];

  it.each(CASES.flatMap((c) => [
    { ...c, form: 'kind name', declaration: c.kindName },
    { ...c, form: 'name = kind', declaration: c.nameKind },
  ]))('$fixture: $form ($declaration.id)', async ({ fixture, file, prepare, declaration }) => {
    const { id, first, close, after: following } = declaration;
    // Comments right before and right after the declaration mark the text
    // that must stay as it is.
    const indent = /^ */.exec(first)![0];
    const beforeMark = `${indent}// before ${id}\n`;
    const afterMark = `${indent}// after ${id}\n`;
    let files = prepare(readWorkspace(fixture));
    files = edited(files, file, first, beforeMark + first);
    files = edited(files, file, following, close + afterMark + following.slice(close.length));
    // P: the input is valid and LikeC4 has the node.
    await expectValidLikeC4(files);
    expect((await buildLikeC4Model(files)).deployments.elements[id]).toBeDefined();

    const m = LikeC4Mutator.fromFiles(files);
    const patch = { title: 'New title', summary: 'New summary', description: 'New description', technology: 'New technology' };
    expect(m.updateDeploymentNode(id, patch)).toEqual({ changedFiles: [file] });

    const updated = node(m, id);
    expect([updated.title, updated.summary, updated.description, updated.technology]).toEqual([
      patch.title,
      patch.summary,
      patch.description,
      patch.technology,
    ]);
    // Only the declaration's text changed: everything up to the comment
    // before it and from the comment after it is byte-equal.
    const before = files[file]!;
    const after = m.serialize()[file]!;
    const head = before.indexOf(beforeMark) + beforeMark.length;
    expect(after.slice(0, head)).toBe(before.slice(0, head));
    expect(after).toContain(afterMark);
    expect(after.slice(after.indexOf(afterMark))).toBe(before.slice(before.indexOf(afterMark)));
    await expectValidWrite(m);
  });
});

describe('US-7 collections and the extend strip (row 48)', () => {
  interface CollectionCase {
    fixture: string;
    id: string;
    declarationFile: string;
    extendFiles: string[];
    descendantExtend: string;
    patch: UpdateDeploymentNodePatch & { metadata: MetadataPatch };
    /** The node's metadata after the patch: its declaration has none of its own */
    metadata: Record<string, string>;
  }

  // Per fixture: a node extended in two files, and an extend block of one of
  // its descendants (added in a file of its own) that must stay as written.
  const CASES: CollectionCase[] = [
    {
      fixture: 'deployment-zones',
      id: 'prod.eu',
      declarationFile: 'deployment.c4',
      extendFiles: ['ext/eu-extra.c4', 'ext/eu.c4'],
      descendantExtend: "deployment {\n  extend prod.eu.vm1 {\n    #edge\n    link https://example.com/vm1 'VM 1'\n    metadata {\n      tier 'bronze'\n    }\n  }\n}\n",
      patch: { tags: ['public'], links: [{ url: 'https://example.com/eu', label: 'EU' }], metadata: { tier: 'top', owner: null }, style: { color: 'red' } },
      metadata: { tier: 'top' },
    },
    {
      fixture: 'deployment-clusters',
      id: 'main.k8s.apps',
      declarationFile: 'deployment.c4',
      extendFiles: ['ext/apps-more.c4', 'ext/apps.c4'],
      descendantExtend: "deployment {\n  extend main.k8s.apps.workers {\n    #critical\n    link https://example.com/workers 'Workers'\n    metadata {\n      region 'south'\n    }\n  }\n}\n",
      patch: { tags: ['beta'], links: [{ url: 'https://example.com/apps2' }], metadata: { region: 'north', costCenter: null }, style: { color: 'green' } },
      metadata: { region: 'north' },
    },
  ];

  it.each(CASES)('$fixture: $id', async ({ fixture, id, declarationFile, extendFiles, descendantExtend, patch, metadata }) => {
    const files = { ...readWorkspace(fixture), 'ext/zz-descendant.c4': descendantExtend };
    // P: the input is valid; LikeC4 links an extend block of `id` in each
    // extend file, and the descendant's block.
    await expectValidLikeC4(files);
    const extendsBefore = (await linkedReferences(files)).filter((r) => r.role === 'extend');
    expect(extendsBefore.filter((r) => r.text === id && r.target !== null)).toHaveLength(extendFiles.length);
    expect(extendsBefore.filter((r) => r.text !== id && r.target !== null)).toHaveLength(1);

    const m = LikeC4Mutator.fromFiles(files);
    const descendant = extendsBefore.find((r) => r.text !== id)!.text;
    const decorations = (n: ReturnType<typeof node>) => ({ tags: n.tags, links: n.links, metadata: n.metadata });
    const descendantBefore = decorations(node(m, descendant));
    expect(m.updateDeploymentNode(id, patch)).toEqual({ changedFiles: [declarationFile, ...extendFiles] });

    const updated = node(m, id);
    expect(updated.tags).toEqual(patch.tags);
    expect(updated.links).toEqual(patch.links);
    expect(updated.metadata).toEqual(metadata);
    expect(updated.style).toMatchObject(patch.style!);
    // The extend blocks of `id` contribute nothing patched any more; that of
    // the descendant is unchanged.
    expect(updated.extendedBy.map((c) => c.file).sort()).toEqual([...extendFiles].sort());
    for (const contribution of updated.extendedBy) {
      expect(contribution.tags).toBeUndefined();
      expect(contribution.links).toBeUndefined();
      expect(Object.keys(contribution.metadata ?? {}).filter((key) => key in patch.metadata)).toEqual([]);
    }
    expect(m.serialize()['ext/zz-descendant.c4']).toBe(descendantExtend);
    expect(decorations(node(m, descendant))).toEqual(descendantBefore);
    await expectValidWrite(m);
  });
});

describe('kind defaults after an update (US-7 with US-2)', () => {
  const files = {
    'a.c4': `specification {
  deploymentNode vm {
    #kindtag
    title 'Kind title'
    link https://example.com/kind 'Kind link'
  }
  tag kindtag
  tag own
}
deployment {
  vm a 'A' {
    #own
    link https://example.com/own 'Own link'
  }
  vm b 'B'
  vm c 'C'
}
`,
    'b.c4': `deployment {
  extend a {
    #own
    link https://example.com/extend 'Extend link'
  }
}
`,
  };

  it('empty tags and links clear own and extend values; the kind defaults apply as LikeC4 reads them', async () => {
    await expectValidLikeC4(files);
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.updateDeploymentNode('a', { tags: [], links: [] })).toEqual({ changedFiles: ['a.c4', 'b.c4'] });

    const { deployments } = await buildLikeC4Model(m.serialize());
    const getters = deployments.getters['a']!;
    // LikeC4 keeps the kind tag and brings the kind link back.
    expect([...getters.tags]).toEqual(['kindtag']);
    expect(getters.links.map((l) => l.url)).toEqual(['https://example.com/kind']);
    expect(node(m, 'a').tags).toEqual([...getters.tags]);
    expect(node(m, 'a').links?.map((l) => l.url)).toEqual(getters.links.map((l) => l.url));
    await expectValidWrite(m);
  });

  it('a title equal to the node name reads as the kind title; an empty title stays empty', async () => {
    const m = LikeC4Mutator.fromFiles(files);
    m.updateDeploymentNode('b', { title: 'b' });
    m.updateDeploymentNode('c', { title: '' });

    const { deployments } = await buildLikeC4Model(m.serialize());
    expect(deployments.getters['b']!.title).toBe('Kind title');
    expect(deployments.getters['c']!.title).toBe('');
    expect(node(m, 'b').title).toBe(deployments.getters['b']!.title);
    expect(node(m, 'c').title).toBe(deployments.getters['c']!.title);
    await expectValidWrite(m);
  });
});

it.each(['node', 'instance'] as const)('Node and instance Markdown text and precedence (%s)', { timeout: 120_000 }, async (type) => {
  const files = {
    'd.c4': `specification { element service deploymentNode vm }
model { app = service 'Application' }
deployment {
  prod = vm 'Old node title' 'Node header summary' {
    title 'Hidden node title'
    summary """Hidden node summary""" // preserve node summary
    description 'Ordinary node description'
    description """Markdown node description""" // keep node comment
    technology 'Node tech'
    link https://example.com/node 'Node docs'
    item = instanceOf app 'Old instance title' 'Instance header summary' {
      title 'Hidden instance title'
      summary """Hidden instance summary""" // preserve instance summary
      description 'Ordinary instance description'
      description """Markdown instance description""" // keep instance comment
      technology 'Instance tech'
      link https://example.com/instance 'Instance docs'
    }
  }
}`,
  };
  const m = LikeC4Mutator.fromFiles(files);
  const id = type === 'node' ? 'prod' : 'prod.item';
  const change = (patch: UpdateDeploymentNodePatch) => type === 'node'
    ? m.updateDeploymentNode(id, patch) : m.updateDeploymentInstance(id, patch);
  const read = () => type === 'node' ? m.getDeploymentNode(id) : m.getDeploymentInstance(id);
  const parse = () => {
    const result = new C4Parser().parse(m.serialize()['d.c4']!);
    expect(result.errors).toEqual([]);
    return result.ast.deployments[0].elements;
  };
  const declaration = () => type === 'node' ? parse()[0] : parse()[0].body.elements[0];
  const texts = (node: { body: { props: Array<{ $type: string; key: string; value: unknown }> } }) =>
    node.body.props.filter((prop) => prop.$type === 'ElementStringProperty').map(({ key, value }) => ({ key, value }));
  const expectedSummary = type === 'node' ? 'Node header summary' : 'Instance header summary';
  const maskedSummary = type === 'node' ? 'Hidden node summary' : 'Hidden instance summary';

  change({ title: { md: 'Updated title' }, description: 'Updated detail', technology: { txt: 'New runtime' } });
  expect([declaration().title, declaration().summary]).toEqual([undefined, undefined]);
  expect(texts(declaration())).toMatchObject([
    { key: 'title', value: { markdown: expect.stringContaining('Updated title') } },
    { key: 'summary', value: { markdown: maskedSummary } },
    { key: 'description', value: { text: 'Updated detail' } },
    { key: 'description', value: { markdown: expect.stringContaining('Updated detail') } },
    { key: 'technology', value: { text: 'New runtime' } },
    { key: 'summary', value: { text: expectedSummary } },
  ]);
  const staged = await buildLikeC4Model(m.serialize());
  expect(staged.errors).toEqual([]);
  expect(staged.deployments.getters[id]).toMatchObject({
    title: 'Updated title', summary: expectedSummary, description: 'Updated detail', technology: 'New runtime',
  });
  expect(read()).toMatchObject({ title: 'Updated title', summary: expectedSummary, description: 'Updated detail', technology: 'New runtime' });
  const afterMove = m.serialize()['d.c4'];
  expect(afterMove).toContain(`summary """${maskedSummary}""" // preserve ${type} summary\n`);
  if (type === 'node') {
    expect(afterMove).toContain("    summary 'Node header summary'\n    item = instanceOf app");
  }
  expect(afterMove).toContain(`""" // keep ${type} comment`);
  expect(afterMove).toContain(`link https://example.com/${type}`);
  expect(afterMove.endsWith('\n}')).toBe(true);

  change({ title: 'Still Markdown', summary: { md: '**Updated summary**' }, description: { txt: 'Plain detail' } });
  expect(texts(declaration())).toMatchObject([
    { key: 'title', value: { markdown: expect.stringContaining('Still Markdown') } },
    { key: 'summary', value: { markdown: expect.stringContaining('**Updated summary**') } },
    { key: 'description', value: { text: 'Plain detail' } }, { key: 'description', value: { text: 'Plain detail' } },
    { key: 'technology', value: { text: 'New runtime' } },
    { key: 'summary', value: { markdown: expect.stringContaining('**Updated summary**') } },
  ]);

  const opts = { title: { txt: 'Created title' }, summary: { md: 'Created summary' }, description: 'First\nSecond', technology: { md: 'Created runtime' } };
  const created = type === 'node' ? m.addDeploymentNode(null, { name: 'fresh', kind: 'vm', ...opts })
    : m.addDeploymentInstance('prod', { name: 'fresh', element: 'app', ...opts });
  const fresh = type === 'node' ? parse()[1] : parse()[0].body.elements[1];
  expect(fresh.title).toBe('Created title');
  expect(fresh.summary).toBeUndefined();
  expect(texts(fresh)).toMatchObject([
    { key: 'summary', value: { markdown: expect.stringContaining('Created summary') } },
    { key: 'description', value: { markdown: expect.stringContaining('Second') } },
    { key: 'technology', value: { markdown: expect.stringContaining('Created runtime') } },
  ]);
  const computed = await buildLikeC4Model(m.serialize());
  expect(computed.errors).toEqual([]);
  expect(computed.deployments.getters[created]).toMatchObject({
    title: 'Created title', summary: 'Created summary', description: 'First\nSecond', technology: 'Created runtime',
  });
  expect(computed.deployments.getters[id]).toMatchObject({ title: 'Still Markdown', summary: '**Updated summary**', description: 'Plain detail' });
  if (type === 'node') await expectDeploymentNodesAgreeWithLikeC4(m.serialize(), m.listDeploymentNodes());
  else await expectDeploymentInstancesAgreeWithLikeC4(m.serialize(), m.listDeploymentInstances());
  expectRejected(m, 'title', id, () => change({ title: { txt: 'Text\nNewline' } }));
  const invalid = { md: 'one', txt: 'two' } as unknown as TextInput;
  expectRejected(m, 'summary', id, () => type === 'node'
    ? m.addDeploymentNode(null, { name: 'invalid', kind: 'vm', summary: invalid })
    : m.addDeploymentInstance('prod', { name: 'invalid', element: 'app', summary: invalid }));
});

describe('Existing node and new instance style.icon compatibility fixtures', { timeout: 120_000 }, () => {
  it('writes the icon where LikeC4 reads it', async () => {
    const files = {
      'a.c4': `specification {
  deploymentNode vm
}
deployment {
  vm a {
    icon tech:go
    style {
      icon tech:java
      color red
    }
  }
}
`,
    };
    await expectValidLikeC4(files);
    // OP: LikeC4 reads the body icon, not the style block's.
    expect((await buildLikeC4Model(files)).deployments.elements['a']!.style?.icon).toBe('tech:go');

    const m = LikeC4Mutator.fromFiles(files);
    m.updateDeploymentNode('a', { style: { icon: 'tech:rust' } });
    expect(m.serialize()['a.c4']).toBe(files['a.c4'].replace('icon tech:go', 'icon tech:rust'));
    expect(node(m, 'a').style).toEqual({ icon: 'tech:rust', color: 'red' });
    expect((await buildLikeC4Model(m.serialize())).deployments.elements['a']!.style?.icon).toBe('tech:rust');
    await expectValidWrite(m);
  });

  it('patches the deployed-instance body icon and preserves its nested icon bytes', async () => {
    const files = {
      'a.c4': `specification { element service deploymentNode vm }
model { app = service { style { icon tech:postgresql } } }
deployment {
  vm host {
    appI = instanceOf app {
      icon tech:go
      style {
        icon tech:java // still present under the instance style
        color red
      }
    }
  }
}\n`,
    };
    const m = LikeC4Mutator.fromFiles(files);
    await expectValidLikeC4(files);
    const before = await buildLikeC4Model(files);
    expect(before.elements.app?.style?.['icon']).toBe('tech:postgresql');
    expect(before.deployments.elements['host.appI']?.style?.['icon']).toBe('tech:go');
    expect(m.getDeploymentInstance('host.appI')?.style?.icon).toBe('tech:go');
    m.updateDeploymentInstance('host.appI', { style: { icon: 'tech:rust' } });
    expect(m.serialize()['a.c4']).toBe(files['a.c4'].replace('icon tech:go', 'icon tech:rust'));
    const after = await buildLikeC4Model(m.serialize());
    expect(after.errors).toEqual([]);
    expect(after.deployments.elements['host.appI']?.style).toMatchObject({ icon: 'tech:rust', color: 'red' });
    expect(m.getDeploymentInstance('host.appI')?.style).toMatchObject({ icon: 'tech:rust', color: 'red' });
    await expectDeploymentInstancesAgreeWithLikeC4(m.serialize(), m.listDeploymentInstances());
  });
});

describe('syntax errors (row 50)', () => {
  it('rejects tags, links and metadata while a file does not parse, and accepts a title', async () => {
    const files = {
      'a.c4': `specification {
  deploymentNode vm
  tag t
}
deployment {
  vm a 'Old'
}
`,
      'b.c4': 'model {\n  x = \n',
    };
    const errorsBefore = await errorSet(files);
    expect(errorsBefore.length).toBeGreaterThan(0);

    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, 'tags', 'a', () => m.updateDeploymentNode('a', { tags: ['t'] }));
    expectRejected(m, 'links', 'a', () => m.updateDeploymentNode('a', { links: [{ url: 'https://example.com' }] }));
    expectRejected(m, 'metadata', 'a', () => m.updateDeploymentNode('a', { metadata: { key: 'value' } }));

    // Wi: the title reads back and LikeC4's errors are the same.
    expect(m.updateDeploymentNode('a', { title: 'New' })).toEqual({ changedFiles: ['a.c4'] });
    expect(node(m, 'a').title).toBe('New');
    expect(await errorSet(m.serialize())).toEqual(errorsBefore);
  });
});

describe('metadata LikeC4 cannot hold', () => {
  // An empty list has no LikeC4 syntax, and a key must be an identifier.
  it.each<{ label: string; metadata: MetadataPatch; field: string }>([
    { label: 'an empty list', metadata: { key: [] }, field: 'metadata.key' },
    { label: 'a key with a space', metadata: { 'bad key': 'v' }, field: 'metadata.bad key' },
    { label: 'a keyword as key', metadata: { title: 'v' }, field: 'metadata.title' },
  ])('$label → $field', ({ metadata, field }) => {
    const m = LikeC4Mutator.fromFiles(readWorkspace('deployment-zones'));
    expectRejected(m, field, 'prod.eu.vm1', () => m.updateDeploymentNode('prod.eu.vm1', { metadata }));
  });
});

describe('node selectors of update and remove (row 51)', () => {
  const TWICE = {
    'a.c4': 'specification {\n  deploymentNode vm\n}\ndeployment {\n  vm prod\n}\n',
    'b.c4': 'deployment {\n  vm prod\n}\n',
  };

  it.each([
    { op: 'updateDeploymentNode', write: (m: LikeC4Mutator, id: string) => m.updateDeploymentNode(id, { title: 'T' }) },
    { op: 'removeDeploymentNode', write: (m: LikeC4Mutator, id: string) => m.removeDeploymentNode(id) },
  ])('$op', ({ write }) => {
    const unknown = LikeC4Mutator.fromFiles(TWICE);
    expectRejected(unknown, 'id', 'stage', () => write(unknown, 'stage'));

    const twice = LikeC4Mutator.fromFiles(TWICE);
    const error = expectRejected(twice, 'id', 'prod', () => write(twice, 'prod'));
    expect(error.detail).toContain("'a.c4'");
    expect(error.detail).toContain("'b.c4'");
  });
});

/** A removed relationship as `removeDeploymentNode` reports it, built from LikeC4's relation. */
type RemovedRelationship = { source: { id: string; element?: string }; target: { id: string; element?: string }; title?: string };

/** LikeC4's relations with an endpoint in the subtree of `root`, as removed relationships, sorted. */
async function relationsInto(files: Record<string, string>, root: string): Promise<string[]> {
  const { deployments } = await buildLikeC4Model(files);
  const endpoint = (e: { deployment: string; element?: string }) =>
    e.element === undefined ? { id: e.deployment } : { id: e.deployment, element: e.element };
  return deployments.relations
    .filter((r) => inSubtree(r.source.deployment, root) || inSubtree(r.target.deployment, root))
    .map((r) => {
      const title = deployments.relationGetters[r.id]!.title;
      const removed: RemovedRelationship = { source: endpoint(r.source), target: endpoint(r.target), ...(title && { title }) };
      return JSON.stringify(removed);
    })
    .sort();
}

describe('US-8 cascade (row 52)', () => {
  // Per fixture: a node no deployment view refers to, with nested
  // relationships, relationships elsewhere into its subtree, and an extend
  // block of a subtree node in a file of its own.  The views of the zones
  // fixture refer to every node, so they are left out there.
  const CASES = [
    {
      fixture: 'deployment-zones',
      prepare: (files: Record<string, string>) => ({
        ...files,
        'deployment.c4': files['deployment.c4']!.slice(0, files['deployment.c4']!.indexOf('views {')),
        'ext/zz-subtree.c4': 'deployment {\n  extend prod.eu.vm1 {\n    #edge\n  }\n}\n',
      }),
      id: 'prod.eu.vm1',
    },
    {
      fixture: 'deployment-clusters',
      prepare: (files: Record<string, string>) => ({
        ...files,
        'ext/zz-subtree.c4': 'deployment {\n  extend main.k8s.apps.workers {\n    #beta\n  }\n}\n',
      }),
      id: 'main.k8s.apps.workers',
    },
  ];

  it.each(CASES)('$fixture: $id', async ({ fixture, prepare, id }) => {
    const files = prepare(readWorkspace(fixture));
    // P: the input is valid, LikeC4 has relations into the subtree and links
    // the subtree's extend block.
    await expectValidLikeC4(files);
    const expected = await relationsInto(files, id);
    expect(expected.length).toBeGreaterThan(0);
    expect((await linkedReferences(files)).some((r) => r.role === 'extend' && inSubtree(r.text, id) && r.target !== null)).toBe(true);

    const m = LikeC4Mutator.fromFiles(files);
    const { removedRelationships } = m.removeDeploymentNode(id);
    expect(removedRelationships.map((r) => JSON.stringify(r)).sort()).toEqual(expected);

    const after = m.serialize();
    expect(m.listDeploymentNodes().filter((n) => inSubtree(n.id, id))).toEqual([]);
    expect(m.listDeploymentInstances().filter((i) => inSubtree(i.id, id))).toEqual([]);
    expect(await relationsInto(after, id)).toEqual([]);
    expect((await linkedReferences(after)).filter((r) => r.role === 'extend' && inSubtree(r.text, id))).toEqual([]);
    await expectValidWrite(m);
  });

  it('removes the relationships declared in the removed text even when both endpoints survive', async () => {
    // Three relationships between the surviving root nodes `a` and `b`: one
    // written in the body of `gone`, one in its extend block (both removed
    // with their text), one at the top level (it stays).
    const files = {
      'a.c4': `specification {
  deploymentNode vm
}
deployment {
  vm a
  vm b
  vm gone {
    a -> b 'in body'
  }
  a -> b 'outside'
}
`,
      'b.c4': `deployment {
  extend gone {
    a -> b 'in extend'
  }
}
`,
    };
    await expectValidLikeC4(files);
    // OP: LikeC4 links all three between the root nodes `a` and `b`.
    const { deployments } = await buildLikeC4Model(files);
    const byTitle = (title: string) => deployments.relations.filter((r) => deployments.relationGetters[r.id]!.title === title);
    for (const title of ['in body', 'in extend', 'outside']) {
      expect(byTitle(title).map((r) => [r.source, r.target])).toEqual([[{ deployment: 'a' }, { deployment: 'b' }]]);
    }

    const m = LikeC4Mutator.fromFiles(files);
    const { removedRelationships } = m.removeDeploymentNode('gone');
    expect(removedRelationships.map((r) => JSON.stringify(r)).sort()).toEqual(
      [
        { source: { id: 'a' }, target: { id: 'b' }, title: 'in body' },
        { source: { id: 'a' }, target: { id: 'b' }, title: 'in extend' },
      ]
        .map((r) => JSON.stringify(r))
        .sort(),
    );
    const after = await buildLikeC4Model(m.serialize());
    expect(after.deployments.relations.map((r) => [r.source, r.target, after.deployments.relationGetters[r.id]!.title])).toEqual([
      [{ deployment: 'a' }, { deployment: 'b' }, 'outside'],
    ]);
    expect(m.getDeploymentNode('a')).not.toBeNull();
    expect(m.getDeploymentNode('b')).not.toBeNull();
    await expectValidWrite(m);
  });
});

describe('D5: deployment views that refer to the subtree (row 53)', () => {
  const input = (rules: string) => `specification {
  element service
  deploymentNode vm
}
model {
  app = service
}
deployment {
  vm prod {
    vm inner {
      a = instanceOf app
    }
  }
  vm other {
    b = instanceOf app
  }
  prod.inner.a -> other.b 'R'
}
views {
  deployment view dv {
${rules}
  }
}
`;

  it.each([
    { name: 'include', rules: '    include prod.inner.a', reference: 'prod.inner.a' },
    { name: 'exclude', rules: '    include other\n    exclude prod.inner', reference: 'prod.inner' },
    { name: 'a relationship predicate', rules: '    include other.b\n    include prod.inner.a -> other.b', reference: 'prod.inner.a' },
    { name: 'style', rules: '    include other\n    style prod.inner.a {\n      color red\n    }', reference: 'prod.inner.a' },
  ])('a reference to a subtree member through $name rejects the removal', async ({ rules, reference }) => {
    const files = { 'm.c4': input(rules) };
    await expectValidLikeC4(files);
    // OP: LikeC4 links the view reference into the subtree.
    const linked = (await linkedReferences(files)).find((r) => r.role === 'deploymentView' && r.text === reference);
    expect(linked?.target).toEqual({ deployment: reference });

    const m = LikeC4Mutator.fromFiles(files);
    const error = expectRejected(m, 'id', 'prod', () => m.removeDeploymentNode('prod'));
    expect(error.detail).toContain(`'${reference}'`);
  });

  it('a removal no view refers to is accepted', async () => {
    const files = { 'm.c4': input('    include other') };
    await expectValidLikeC4(files);
    const m = LikeC4Mutator.fromFiles(files);
    expect(m.removeDeploymentNode('prod')).toEqual({
      removedRelationships: [{ source: { id: 'prod.inner.a' }, target: { id: 'other.b' }, title: 'R' }],
    });
    expect(m.getDeploymentNode('prod')).toBeNull();
    await expectValidWrite(m);
  });
});

describe('children declared in extend bodies (row 54)', () => {
  it.each([
    { fixture: 'deployment-zones', id: 'prod.eu.vm3' },
    { fixture: 'deployment-clusters', id: 'main.k8s.apps.workers' },
  ])('$fixture: $id is updated and removed by its id', async ({ fixture, id }) => {
    const files = readWorkspace(fixture);
    // P: the input is valid and the node is declared in an extend body.
    await expectValidLikeC4(files);
    expect((await buildLikeC4Model(files)).deployments.elements[id]).toBeDefined();
    const m = LikeC4Mutator.fromFiles(files);
    const file = node(m, id).file!;
    expect(files[file]).toContain('extend ');

    expect(m.updateDeploymentNode(id, { title: 'Updated', technology: 'Updated technology' })).toEqual({ changedFiles: [file] });
    expect([node(m, id).title, node(m, id).technology]).toEqual(['Updated', 'Updated technology']);
    await expectValidWrite(m);

    m.removeDeploymentNode(id);
    expect(m.getDeploymentNode(id)).toBeNull();
    await expectValidWrite(m);
  });
});

describe('removal vs surviving references (row 55)', () => {
  const SPEC = `specification {
  element service
  deploymentNode vm
  tag t
}
`;

  it('rejects a removal that makes a surviving name unique and re-targets it', async () => {
    const input = `${SPEC}deployment {
  vm n
  vm prod {
    vm a {
      vm n
    }
    vm b {
      vm n
    }
    vm c {
      -> n 'R'
    }
  }
}
`;
    const files = { 'm.c4': input };
    await expectValidLikeC4(files);
    // OP: `n` links to the root node while two `n` are below `prod`, and to
    // `prod.a.n` once `prod.b` is gone.
    const target = async (f: Record<string, string>) =>
      (await buildLikeC4Model(f)).deployments.relations.find((r) => r.title === 'R')?.target;
    expect(await target(files)).toEqual({ deployment: 'n' });
    expect(await target({ 'm.c4': input.replace('    vm b {\n      vm n\n    }\n', '') })).toEqual({ deployment: 'prod.a.n' });

    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, 'id', 'prod.b', () => m.removeDeploymentNode('prod.b'));
  });

  it('keeps the two same-target extend blocks of a surviving node matched', async () => {
    const files = {
      'a.c4': `${SPEC}deployment {
  vm x
  vm y {
    vm z
    vm w
  }
  x -> y 'X'
}
`,
      'b.c4': `deployment {
  extend y {
    z -> w 'A'
  }
  extend x {
    #t
  }
  extend y {
    z -> w 'A'
  }
}
`,
    };
    await expectValidLikeC4(files);
    // The survivors: the two `extend y` targets and the relation in each block.
    const survivors = async (f: Record<string, string>) => ({
      extends: (await linkedReferences(f)).filter((r) => r.role === 'extend' && r.text === 'y').map((r) => r.target),
      relations: (await buildLikeC4Model(f)).deployments.relations.filter((r) => r.title === 'A').map((r) => [r.source, r.target]),
    });
    const before = await survivors(files);
    expect(before.extends).toEqual([{ deployment: 'y' }, { deployment: 'y' }]);
    expect(before.relations).toHaveLength(2);

    const m = LikeC4Mutator.fromFiles(files);
    expect(m.removeDeploymentNode('x')).toEqual({
      removedRelationships: [{ source: { id: 'x' }, target: { id: 'y' }, title: 'X' }],
    });
    expect(await survivors(m.serialize())).toEqual(before);
    expect((await linkedReferences(m.serialize())).filter((r) => r.role === 'extend' && r.text === 'x')).toEqual([]);
    await expectValidWrite(m);
  });
});
