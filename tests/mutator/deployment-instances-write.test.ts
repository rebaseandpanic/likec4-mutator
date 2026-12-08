/**
 * Adding, updating and removing deployed instances (US-9, US-12 / INV-8 for
 * instance additions and removals).
 *
 *  - Addition: values and placement (row 56), the implicit name (row 57),
 *    rejection classes (row 58), the implicit name taken from the written
 *    reference (row 86), unsafe reference input (row 88).
 *  - Update: own values (row 59), metadata on the effective map (row 60),
 *    the syntax-error guard (row 63).
 *  - Removal: the cascade and deployment views (row 61).
 *  - Selectors of update and removal (row 87).
 *  - Additions, retargeting and removals against existing references (row 62).
 *
 * Expected values come from the request itself, the input text, and the
 * model LikeC4 1.60.0 builds from the same files (`buildLikeC4Model`,
 * `linkedReferences`, `validateLikeC4` and the deployment agreement
 * helpers).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { AstUtils, GrammarUtils } from 'langium';
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import type { AddDeploymentInstanceOpts } from '../../src/mutator/deployment-ops.js';
import { LikeC4Workspace, type MetadataPatch, type TextInput } from '../../src/index.js';
import { C4Parser } from '../../src/parser/parser.js';
import {
  buildLikeC4Model,
  expectDeploymentInstancesAgreeWithLikeC4,
  expectDeploymentNodesAgreeWithLikeC4,
  expectDeploymentRelationshipsAgreeWithLikeC4,
  expectValidLikeC4,
  linkedCatalogueReferences,
  linkedReferences,
  plainText,
  validateLikeC4,
} from '../helpers/likec4-model.js';

const FIXTURES = join(import.meta.dirname, '..', 'fixtures');

const instanceTextSpec = "specification { element service deploymentNode vm }\n" +
  "model { api = service 'Target title' { summary 'Target summary' description 'Target description' } }\n";

it.each([
  { spelling: 'named', receiver: 'replica = instanceOf api', id: 'prod.replica', body: true, inline: "'Inline summary'", expected: 'Inline summary' },
  { spelling: 'named', receiver: 'replica = instanceOf api', id: 'prod.replica', body: false, inline: "'Inline summary'", expected: 'Inline summary' },
  { spelling: 'named', receiver: 'replica = instanceOf api', id: 'prod.replica', body: true, inline: "''", expected: 'Named summary' },
  { spelling: 'named', receiver: 'replica = instanceOf api', id: 'prod.replica', body: false, inline: "''", expected: 'Target summary' },
  { spelling: 'unnamed', receiver: 'instanceOf api', id: 'prod.api', body: true, inline: "'Inline summary'", expected: 'Inline summary' },
  { spelling: 'unnamed', receiver: 'instanceOf api', id: 'prod.api', body: false, inline: "'Inline summary'", expected: 'Inline summary' },
  { spelling: 'unnamed', receiver: 'instanceOf api', id: 'prod.api', body: true, inline: "''", expected: 'Named summary' },
  { spelling: 'unnamed', receiver: 'instanceOf api', id: 'prod.api', body: false, inline: "''", expected: 'Target summary' },
])('U06 removes a $spelling instance title with body=$body and summary $inline', async ({ receiver, id, body, inline, expected }) => {
  const properties = body
    ? " {\r\n      title 'First title'\n      title /* retain */ 'Last title'\n      summary 'Earlier summary'\n      summary 'Named summary'\r\n    }" : '';
  const source = instanceTextSpec + `deployment {\r\n  prod = vm {\n    ${receiver} 'Own title' /* slots */ ${inline}${properties}; // exterior\r\n  }\n}\r\n`;
  const mutator = LikeC4Mutator.fromFiles({ 'deployment.c4': source });
  expect(mutator.getDeploymentInstance(id)?.title).toBe('Own title');
  expect(mutator.updateDeploymentInstance(id, { title: null }).changedFiles).toEqual(['deployment.c4']);
  const after = mutator.serialize()['deployment.c4']!;
  expect(after).toContain(receiver);
  expect(after).toContain('/* slots */');
  expect(after).toContain('; // exterior\r\n  }\n}\r\n');
  expect(after).not.toMatch(/Own title|First title|Last title/);
  if (body) {
    expect(after).toContain('/* retain */');
    expect(after).toContain("summary 'Earlier summary'\n      summary 'Named summary'\r\n");
  }
  if (inline !== "''") {
    expect(after).toContain("summary 'Inline summary'");
    expect(after).toMatch(/\}; \/\/ exterior\r\n/);
  } else {
    expect(after).not.toContain("summary ''");
  }
  expect(mutator.getDeploymentInstance(id)).toMatchObject({ id, title: 'Target title', summary: expected });
  const native = await buildLikeC4Model(mutator.serialize());
  expect(native.errors).toEqual([]);
  expect(native.deployments.elements[id]).toMatchObject({ id, element: 'api' });
  expect(native.deployments.elements[id]?.title).toBeUndefined();
  expect(native.deployments.getters[id]).toMatchObject({ title: 'Target title', summary: expected });
});

it('U07 preserves separate SDK summary and description after removing an instance override', async () => {
  const source = instanceTextSpec + `deployment { prod = vm {
  replica = instanceOf api '' 'Own summary' {
    summary 'Masked'
    description 'Instance description'
  }
  instanceOf api { description 'Own description' }
} }
`;
  const mutator = LikeC4Mutator.fromFiles({ 'deployment.c4': source });
  mutator.updateDeploymentInstance('prod.replica', { summary: null });
  mutator.updateDeploymentInstance('prod.api', { description: null });
  const after = mutator.serialize()['deployment.c4']!;
  expect(after).not.toMatch(/Own summary|Masked|Own description/);
  expect(mutator.getDeploymentInstance('prod.replica')).toMatchObject({ summary: 'Target summary', description: 'Instance description' });
  expect(mutator.getDeploymentInstance('prod.api')).toMatchObject({ summary: 'Target summary', description: 'Target description' });
  const native = await buildLikeC4Model(mutator.serialize());
  expect(native.errors).toEqual([]);
  expect(native.deployments.elements['prod.replica']?.summary).toBeUndefined();
  expect(plainText(native.deployments.elements['prod.replica']?.description)).toBe('Instance description');
  expect(native.deployments.elements['prod.api']?.description).toBeUndefined();
  expect(native.deployments.getters['prod.replica']).toMatchObject({ summary: 'Instance description', description: 'Instance description' });
  expect(native.deployments.getters['prod.api']).toMatchObject({ summary: 'Target summary', description: 'Target description' });
});

it.each([false, true])('U07 observes configured technology inference when own instance technology is cleared (%s)', async infer => {
  const files = { 'app/model.c4': "specification { element service deploymentNode vm }\n" +
    "model { api = service { icon tech:go } }\ndeployment { vm prod { instanceOf api { technology 'Own' } } }" };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'app/likec4.config.json': JSON.stringify({ name: 'app', inferTechnologyFromIcon: infer }),
  } });
  const mutator = workspace.bind('app');
  expect(mutator.getDeploymentInstance('prod.api')?.technology).toBe('Own');
  mutator.updateDeploymentInstance('prod.api', { technology: null });
  expect(mutator.serialize()['app/model.c4']).not.toContain("technology 'Own'");
  expect(mutator.getDeploymentInstance('prod.api')?.technology).toBe(infer ? 'Go' : undefined);
  const native = await buildLikeC4Model(mutator.serialize(), { inferTechnologyFromIcon: infer });
  expect(native.errors).toEqual([]);
  expect(native.deployments.elements['prod.api']?.technology).toBeUndefined();
  expect(native.deployments.getters['prod.api']?.technology).toBe(infer ? 'Go' : undefined);
});

it('U07 verifies named and unnamed selectors also for absent own fields', async () => {
  const sources = {
    'app/model.c4': instanceTextSpec + 'deployment { vm prod { named = instanceOf api instanceOf api } vm single { instanceOf api only = instanceOf api } }',
    'shared/model.c4': 'deployment { extend prod { named = instanceOf api instanceOf api } vm protectedHost { instanceOf api only = instanceOf api } }',
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs: {
    'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}',
  } });
  const mutator = workspace.bind('app');
  for (const id of ['prod.named', 'prod.api', 'protectedHost.only', 'protectedHost.api', 'missing.named', 'missing.api']) {
    expectRejected(mutator, 'id', () => mutator.updateDeploymentInstance(id, { technology: null }));
  }
  for (const id of ['single.only', 'single.api']) {
    expect(mutator.updateDeploymentInstance(id, { technology: null }).changedFiles).toEqual([]);
  }
  expect(mutator.serialize()).toEqual(sources);
});

it('U08 combines retarget and unset against the final target while retaining the deployment identity', async () => {
  const source = instanceTextSpec + "model { replacement = service { summary 'New target' } }\n" +
    "deployment { vm prod { instanceOf api 'T' 'Old own' } vm watcher watcher -> prod.api }\n" +
    'views { deployment view inventory { include prod.api, watcher } }\n';
  const files = { 'deployment.c4': source };
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(mutator.getDeploymentInstance('prod.api')?.summary).toBe('Old own');
  expect(mutator.updateDeploymentInstance('prod.api', { element: 'replacement', summary: null }).changedFiles).toEqual(['deployment.c4']);
  expect(mutator.serialize()['deployment.c4']).toContain("api = instanceOf replacement 'T'");
  expect(mutator.serialize()['deployment.c4']).not.toContain('Old own');
  expect(mutator.getDeploymentInstance('prod.api')).toMatchObject({ id: 'prod.api', element: 'replacement', summary: 'New target' });
  const after = await linkedCatalogueReferences(mutator.serialize());
  expect(after.filter(ref => ref.text === 'prod.api').map(ref => ref.target)).toEqual([
    { deployment: 'prod.api' }, { deployment: 'prod.api' },
  ]);
  expect((await buildLikeC4Model(mutator.serialize())).deployments.getters['prod.api']?.summary).toBe('New target');

  const unresolved = { 'deployment.c4': source.replace('include prod.api, watcher', 'include prod.api.absent, watcher') };
  expect(await linkedCatalogueReferences(unresolved)).toContainEqual(expect.objectContaining({ text: 'prod.api.absent', target: null }));
  for (const patch of [{ summary: null }, { element: 'replacement', summary: null }]) {
    const unsafe = LikeC4Mutator.fromFiles(unresolved);
    expectRejected(unsafe, 'summary', () => unsafe.updateDeploymentInstance('prod.api', patch));
  }
});

it.each([false, true])('U08 retargets a CRLF unnamed instance with the same leaf and unset=%s', async unset => {
  const file = 'deployment.c4';
  const link = 'links.c4';
  const id = 'prod.api';
  const source = "specification { element service deploymentNode vm }\r\n" +
    "model { old = service { api = service { summary 'Old fallback' } }\r\n" +
    "  next = service { api = service { summary 'New fallback' } } }\r\n" +
    "deployment { vm prod {\r\n  instanceOf old.api 'Title' 'Own summary'\r\n} }\r\n";
  const files = { [file]: source, [link]: 'deployment { vm watcher watcher -> prod.api }\r\n' };
  const binding = expect.objectContaining({ file: link, role: 'deployment-relationship-endpoint', text: id, target: { deployment: id } });
  expect(await linkedCatalogueReferences(files)).toContainEqual(binding);
  const mutator = LikeC4Mutator.fromFiles(files);
  expect(instance(mutator, id)).toMatchObject({ id, element: 'old.api', summary: 'Own summary' });
  expect(mutator.updateDeploymentInstance(id, { element: 'next.api', ...(unset ? { summary: null } : {}) }).changedFiles).toEqual([file]);
  const written = mutator.serialize();
  const replacement = unset ? "instanceOf next.api 'Title'" : "instanceOf next.api 'Title' 'Own summary'";
  expect(written).toEqual({ ...files, [file]: source.replace("instanceOf old.api 'Title' 'Own summary'", replacement) });
  expect(instance(mutator, id)).toMatchObject({ id, element: 'next.api', summary: unset ? 'New fallback' : 'Own summary' });
  expect(await linkedCatalogueReferences(written)).toContainEqual(binding);
});

it('U08 retains the authored short spelling when unsetting against the same canonical target', () => {
  const file = 'deployment.c4';
  const source = "specification { element service deploymentNode vm }\n" +
    "model { root = service { api = service { summary 'Fallback' } } }\n" +
    "deployment { vm prod {\n  instanceOf api 'Title' 'Own summary'\n} }\n";
  const mutator = LikeC4Mutator.fromFiles({ [file]: source });
  expect(instance(mutator, 'prod.api')).toMatchObject({ element: 'root.api', summary: 'Own summary' });
  expect(mutator.updateDeploymentInstance('prod.api', { element: 'root.api', summary: null }).changedFiles).toEqual([file]);
  expect(mutator.serialize()).toEqual({ [file]: source.replace(" 'Own summary'", '') });
  expect(instance(mutator, 'prod.api')).toMatchObject({ element: 'root.api', summary: 'Fallback' });
});

it.each([
  { field: 'description', patch: { description: { txt: 1 } as unknown as TextInput } },
  { field: 'element', patch: { element: 'bad..path' } },
])('U07 validates $field before looking up an instance on a strict patch', ({ field, patch }) => {
  const mutator = LikeC4Mutator.fromFiles({ 'deployment.c4': instanceTextSpec + 'deployment { vm prod { instanceOf api } }\n' });
  expectRejected(mutator, field, () => mutator.updateDeploymentInstance('missing', { summary: null, ...patch }));
});

it('U07 retains legacy instance updates with an extra key and byte-identical updates on recovered files', () => {
  const file = 'deployment.c4';
  const source = instanceTextSpec + "deployment { vm prod { unit = instanceOf api 'Own title' } }\n";
  const valid = LikeC4Mutator.fromFiles({ [file]: source });
  const legacy = { name: 'unused', title: 'Renamed' };
  expect(valid.updateDeploymentInstance('prod.unit', legacy).changedFiles).toEqual([file]);
  expect(instance(valid, 'prod.unit')).toMatchObject({ id: 'prod.unit', title: 'Renamed' });
  expect(valid.serialize()).toEqual({ [file]: source.replace('Own title', 'Renamed') });

  const files = { [file]: source + '}\n' };
  const recovered = LikeC4Mutator.fromFiles(files);
  expect(recovered.validate().length).toBeGreaterThan(0);
  expect(instance(recovered, 'prod.unit')).toMatchObject({ id: 'prod.unit', element: 'api', title: 'Own title' });
  expect(recovered.updateDeploymentInstance('prod.unit', {}).changedFiles).toEqual([]);
  expect(recovered.serialize()).toEqual(files);
});

it.each([false, true])('U08 replaces a short imported target with a local target and unset=%s', async unset => {
  const file = 'app/instances.c4';
  const id = 'prod.api';
  const source = "import api from 'provider'\nspecification { deploymentNode vm }\n" +
    "deployment { vm prod {\n  instanceOf api 'Title' 'Own summary'\n} }\n";
  const files = {
    [file]: source,
    'app/elements.c4': "specification { element service }\nmodel { group = service { api = service { summary 'Local fallback' } } }\n",
    'provider/model.c4': instanceTextSpec,
  };
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: {
    'app/likec4.config.json': '{"name":"app"}', 'provider/likec4.config.json': '{"name":"provider"}',
  } });
  const app = workspace.bind('app');
  expect(app.listImports()[0]?.items[0]?.target).toMatchObject({ fqn: '@provider.api', file: 'provider/model.c4' });
  expect(instance(app, id)).toMatchObject({ element: '@provider.api', summary: 'Own summary' });
  expect(app.updateDeploymentInstance(id, { element: 'group.api', ...(unset ? { summary: null } : {}) }).changedFiles).toEqual([file]);
  expect(instance(app, id)).toMatchObject({ element: 'group.api', summary: unset ? 'Local fallback' : 'Own summary' });
  expect(app.serialize()).toEqual({ ...files, [file]: source.replace(
    "instanceOf api 'Title' 'Own summary'", unset ? "instanceOf group.api 'Title'" : "instanceOf group.api 'Title' 'Own summary'",
  ) });
});

it('retains instance link separators and leaves the target fallback untouched', async () => {
  const url = 'https://same.example';
  const head = "specification { element service deploymentNode vm }\n"
    + "model { api = service { link: https://same.example 'Inherited'; } }\n"
    + "deployment {\n  prod = vm {\n    replica = instanceOf api {\n";
  const tail = '    }\n  }\n}\n';
  const mutator = LikeC4Mutator.fromFiles({
    'model.c4': head + "      link https://same.example 'Own'; // keep\n" + tail,
  });
  mutator.updateDeploymentInstance('prod.replica', { links: [{ url, label: 'New' }] });
  expect(mutator.serialize()['model.c4']).toBe(head + "      link https://same.example 'New';\n      // keep\n" + tail);
  expect(mutator.getDeploymentInstance('prod.replica')?.links).toEqual([{ url, label: 'New' }]);
  let actual = await buildLikeC4Model(mutator.serialize());
  expect(actual.errors).toEqual([]);
  expect(actual.deployments.getters['prod.replica']?.links.map(({ url, title }) => [url, title])).toEqual([[url, 'New']]);
  mutator.updateDeploymentInstance('prod.replica', { links: [] });
  expect(mutator.serialize()['model.c4']).toBe(head + '      // keep\n' + tail);
  expect(mutator.getDeploymentInstance('prod.replica')?.links).toEqual([{ url, label: 'Inherited' }]);
  actual = await buildLikeC4Model(mutator.serialize());
  expect(actual.errors).toEqual([]);
  expect(actual.deployments.getters['prod.replica']?.links.map(({ url, title }) => [url, title])).toEqual([[url, 'Inherited']]);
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

/** `files` without the `views { ... }` block that ends `file`. */
function withoutViews(files: Record<string, string>, file: string): Record<string, string> {
  const text = files[file]!;
  expect(text).toContain('views {');
  return { ...files, [file]: text.slice(0, text.indexOf('views {')) };
}

/** BI: run `write`, expect an InvalidWriteError on `field`, no file changed and every deployment read as before. */
function expectRejected(m: LikeC4Mutator, field: string, write: () => unknown): InvalidWriteError {
  const before = m.serialize();
  const nodes = m.listDeploymentNodes();
  const instances = m.listDeploymentInstances();
  const relationships = m.listDeploymentRelationships();
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(m.serialize()).toEqual(before);
  expect(m.listDeploymentNodes()).toEqual(nodes);
  expect(m.listDeploymentInstances()).toEqual(instances);
  expect(m.listDeploymentRelationships()).toEqual(relationships);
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

/** The instance with `id`; it must exist. */
function instance(m: LikeC4Mutator, id: string) {
  const found = m.getDeploymentInstance(id);
  expect(found, id).not.toBeNull();
  return found!;
}

/** LikeC4's errors as a sorted list with line numbers dropped (a write moves lines). */
async function errorSet(files: Record<string, string>): Promise<string[]> {
  return (await validateLikeC4(files)).map((e) => e.replace(/:\d+:/, ':')).sort();
}

/** True when `sub` is a sub-multiset of `all` (both sorted lists). */
function isSubMultiset(sub: readonly string[], all: readonly string[]): boolean {
  const left = [...all];
  return sub.every((item) => {
    const i = left.indexOf(item);
    if (i < 0) return false;
    left.splice(i, 1);
    return true;
  });
}

/** True when deployment id `id` is `root` or below it. */
const inSubtree = (id: string, root: string): boolean => id === root || id.startsWith(root + '.');

/** Links of LikeC4's model as the library reports them. */
const reportedLinks = (links: ReadonlyArray<{ url: string; title?: string }> | null | undefined) =>
  (links ?? []).map(({ url, title }) => (title === undefined ? { url } : { url, label: title }));

const SPEC = `specification {
  element service
  deploymentNode vm
  tag t
}
`;

describe('US-9 addition (row 56)', () => {
  // Per fixture: a node declared in deployment.c4 with `extend` blocks in
  // other files.  Comments right before and right after its declaration
  // mark the text that must stay as it is: the instance goes into the
  // declaration's body, not into an extend block and not into another node.
  const CASES: Array<{
    fixture: string;
    node: string;
    first: string;
    close: string;
    named: AddDeploymentInstanceOpts & { name: string };
    unnamed: AddDeploymentInstanceOpts;
    unnamedName: string;
  }> = [
    {
      fixture: 'deployment-zones',
      node: 'prod.eu',
      first: '    zone eu {\n',
      close: "      vm2.web -> vm1.api.handler 'dispatches'\n    }\n",
      named: {
        name: 'api3',
        element: 'shop.api',
        title: 'API 3',
        summary: 'Third replica',
        description: 'Serves reads',
        technology: 'Go 1.22',
        tags: ['replica'],
        links: [{ url: 'https://example.com/api3', label: 'API 3 docs' }],
        metadata: { tier: 'bronze', zones: ['a', 'b'] },
        style: { color: 'green', shape: 'cylinder' },
      },
      unnamed: { element: 'shop.web' },
      unnamedName: 'web',
    },
    {
      fixture: 'deployment-clusters',
      node: 'main.k8s.apps',
      first: '      namespace apps {\n',
      close: "        backendA -> backendB 'balances' {\n          #critical\n        }\n      }\n",
      named: {
        name: 'ui2',
        element: 'portal.ui',
        title: 'UI 2',
        summary: 'Second UI',
        description: 'Canary',
        technology: 'Vue',
        tags: ['spot'],
        links: [{ url: 'https://example.com/ui2' }],
        metadata: { owner: 'web' },
        style: { color: 'red' },
      },
      unnamed: { element: 'portal.storage' },
      unnamedName: 'storage',
    },
  ];

  it.each(CASES)('$fixture: into $node', async ({ fixture, node, first, close, named, unnamed, unnamedName }) => {
    const marked = edited(
      edited(readWorkspace(fixture), 'deployment.c4', first, `    // before node\n${first}`),
      'deployment.c4',
      close,
      `${close}    // after node\n`,
    );
    // P: the input is valid, LikeC4 has the node and extend blocks of it in
    // other files.
    await expectValidLikeC4(marked);
    const { deployments, elements } = await buildLikeC4Model(marked);
    expect(deployments.elements[node]?.kind).toBeDefined();
    expect((await linkedReferences(marked)).filter((r) => r.role === 'extend' && r.text === node).length).toBeGreaterThan(0);

    const m = LikeC4Mutator.fromFiles(marked);
    expect(m.addDeploymentInstance(node, named)).toBe(`${node}.${named.name}`);
    expect(m.addDeploymentInstance(node, unnamed)).toBe(`${node}.${unnamedName}`);

    // Placement: only the declaration's text changed.
    const after = m.serialize();
    const text = marked['deployment.c4']!;
    const head = text.slice(0, text.indexOf('    // before node\n'));
    const tail = text.slice(text.indexOf('    // after node\n'));
    expect(after['deployment.c4']!.startsWith(head)).toBe(true);
    expect(after['deployment.c4']!.endsWith(tail)).toBe(true);
    for (const file of Object.keys(marked).filter((f) => f !== 'deployment.c4')) expect(after[file]).toBe(marked[file]);

    // Values: the request, and the element's tags after the own ones.
    const read = instance(m, `${node}.${named.name}`);
    expect(read).toMatchObject({
      name: named.name,
      parentId: node,
      element: named.element,
      title: named.title,
      summary: named.summary,
      description: named.description,
      technology: named.technology,
      links: named.links,
      metadata: named.metadata,
      style: named.style,
      tags: [...named.tags!, ...(elements[named.element]!.tags ?? [])],
    });
    expect(instance(m, `${node}.${unnamedName}`)).toMatchObject({ name: unnamedName, parentId: node, element: unnamed.element });
    await expectValidWrite(m);
  });
});

describe('implicit name (row 57)', () => {
  it.each([
    { fixture: 'deployment-zones', node: 'prod.eu.vm1', element: 'shop.api' },
    { fixture: 'deployment-clusters', node: 'main.k8s.apps.workers', element: 'portal.backend' },
  ])('$fixture: an unnamed $element in $node needs a name', async ({ fixture, node, element }) => {
    const files = readWorkspace(fixture);
    const id = `${node}.${element.slice(element.lastIndexOf('.') + 1)}`;
    const m = LikeC4Mutator.fromFiles(files);
    // P: the implicit id is already taken.
    expect(m.getDeploymentInstance(id)).not.toBeNull();
    expect(Object.keys((await buildLikeC4Model(files)).deployments.elements)).toContain(id);

    expectRejected(m, 'name', () => m.addDeploymentInstance(node, { element }));
    expect(m.addDeploymentInstance(node, { element, name: 'second' })).toBe(`${node}.second`);
    await expectValidWrite(m);
  });

  it('LikeC4 reports the unnamed duplicate the call refuses', async () => {
    const files = { 'a.c4': `${SPEC}model {\n  app = service {\n    api = service\n  }\n}\ndeployment {\n  vm prod {\n    instanceOf app.api\n  }\n}\n` };
    await expectValidLikeC4(files);
    const handWritten = edited(files, 'a.c4', '    instanceOf app.api\n', '    instanceOf app.api\n    instanceOf app.api\n');
    expect((await validateLikeC4(handWritten)).length).toBeGreaterThan(0);

    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, 'name', () => m.addDeploymentInstance('prod', { element: 'app.api' }));
  });
});

describe('rejection classes of an addition (row 58)', () => {
  const zones = readWorkspace('deployment-zones');
  const AMBIGUOUS = {
    'a.c4': `${SPEC}model {\n  a = service {\n    api = service\n  }\n  b = service {\n    api = service\n  }\n}\ndeployment {\n  vm prod\n}\n`,
  };

  it.each<{ label: string; files: Record<string, string>; node: string; opts: AddDeploymentInstanceOpts; field: string }>([
    { label: 'unresolved element', files: zones, node: 'prod.eu.vm2', opts: { element: 'shop.nope' }, field: 'element' },
    { label: 'a node as element', files: zones, node: 'prod.eu.vm2', opts: { element: 'prod' }, field: 'element' },
    { label: 'ambiguous element', files: AMBIGUOUS, node: 'prod', opts: { element: 'api' }, field: 'element' },
    { label: 'id of an instance', files: zones, node: 'prod.eu.vm2', opts: { element: 'shop.api', name: 'web' }, field: 'name' },
    { label: 'id of a sibling node', files: zones, node: 'prod.eu', opts: { element: 'shop.api', name: 'vm1' }, field: 'name' },
    { label: 'name with a dot', files: zones, node: 'prod.eu.vm2', opts: { element: 'shop.api', name: 'a.b' }, field: 'name' },
    { label: 'reserved name', files: zones, node: 'prod.eu.vm2', opts: { element: 'shop.api', name: 'this' }, field: 'name' },
    { label: 'undeclared tag', files: zones, node: 'prod.eu.vm2', opts: { element: 'shop.db', tags: ['public', 'undeclared'] }, field: 'tags[1]' },
    { label: 'invalid style', files: zones, node: 'prod.eu.vm2', opts: { element: 'shop.db', style: { color: 'nocolor' } }, field: 'style.color' },
    { label: 'empty metadata list', files: zones, node: 'prod.eu.vm2', opts: { element: 'shop.db', metadata: { key: [] } }, field: 'metadata.key' },
    { label: 'metadata key with a space', files: zones, node: 'prod.eu.vm2', opts: { element: 'shop.db', metadata: { 'bad key': 'v' } }, field: 'metadata.bad key' },
    { label: 'keyword as metadata key', files: zones, node: 'prod.eu.vm2', opts: { element: 'shop.db', metadata: { title: 'v' } }, field: 'metadata.title' },
    { label: 'node is an instance', files: zones, node: 'prod.eu.vm1.api', opts: { element: 'shop.db' }, field: 'node' },
    { label: 'node is not declared', files: zones, node: 'prod.nowhere', opts: { element: 'shop.db' }, field: 'node' },
    { label: 'file', files: zones, node: 'prod.eu.vm2', opts: { element: 'shop.db', file: 'deployment.c4' } as unknown as AddDeploymentInstanceOpts, field: 'file' },
  ])('$label → $field', ({ files, node, opts, field }) => {
    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, field, () => m.addDeploymentInstance(node, opts));
  });

  it('LikeC4 does not resolve the refused elements from the node', async () => {
    // OP: written by hand into the node, each of them is an unresolved
    // reference: `instanceOf` looks among elements only.
    const cases = [
      { files: zones, file: 'deployment.c4', anchor: '        -[syncs]-> vm1\n', element: 'shop.nope' },
      { files: zones, file: 'deployment.c4', anchor: '        -[syncs]-> vm1\n', element: 'prod' },
      { files: AMBIGUOUS, file: 'a.c4', anchor: '  vm prod\n', element: 'api' },
    ];
    for (const { files, file, anchor, element } of cases) {
      await expectValidLikeC4(files);
      const replacement = anchor === '  vm prod\n' ? `  vm prod {\n    instanceOf ${element}\n  }\n` : `${anchor}        x = instanceOf ${element}\n`;
      expect((await validateLikeC4(edited(files, file, anchor, replacement))).length, element).toBeGreaterThan(0);
    }
  });
});

describe('implicit name from the written reference (row 86)', () => {
  it('a node named like an instance whose element does not resolve is a duplicate', async () => {
    const files = { 'a.c4': `${SPEC}model {\n  app = service\n}\ndeployment {\n  vm prod {\n    instanceOf missing\n  }\n}\n` };
    // OP: the hand-written node adds an error to the one already there.
    const handWritten = edited(files, 'a.c4', '    instanceOf missing\n', '    instanceOf missing\n    vm missing\n');
    const before = await errorSet(files);
    const after = await errorSet(handWritten);
    expect(after.length).toBeGreaterThan(before.length);
    expect(isSubMultiset(before, after)).toBe(true);

    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, 'name', () => m.addDeploymentNode('prod', { name: 'missing', kind: 'vm' }));
  });
});

describe('adding instances to a selected authored deployment extension', () => {
  const ext = 'app/z-extension.c4';
  const owner = 'app/a-owner.c4';
  const provider = 'provider/model.c4';
  const peer = 'peer/model.c4';
  const imports = "import remote from 'provider'\n";
  const first = '  extend prod.eu { vm spare }\n';
  const second = '  extend prod.eu {\n    vm existing\n  }\n';
  const contribution = 'deployment {\n' + first + second + '}\n';
  const files = {
    [owner]: "import remote from 'peer'\nspecification { element service deploymentNode vm }\ndeployment { vm prod { vm eu } vm sink }\n",
    [ext]: imports + contribution,
    [provider]: 'specification { element service }\nmodel { remote = service { leaf = service } }\n',
    [peer]: "specification { element service }\nmodel { remote = service { leaf = service 'Other' } }\n",
  };
  const projects = [
    { root: 'app', config: { name: 'app' } },
    { root: 'provider', config: { name: 'provider' } },
    { root: 'peer', config: { name: 'peer' } },
  ];
  const configs = Object.fromEntries(projects.map(p => [p.root + '/likec4.config.json', JSON.stringify(p.config)]));
  const select = { file: ext, occurrence: 2 };
  const add = (m: LikeC4Mutator, name?: string) => m.addDeploymentInstance('prod.eu', { name, element: '@provider.remote.leaf', extend: select });
  const open = async (sources: Record<string, string>) =>
    (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: sources, configs })).bind('app');

  it('uses the selected file for the imported target and the last written token for an implicit id', async () => {
    const m = await open(files);
    expect(add(m, 'replica')).toBe('prod.eu.replica');
    expect(add(m)).toBe('prod.eu.leaf');
    const after = m.serialize();
    const inserted = '  extend prod.eu {\n    vm existing\n    replica = instanceOf remote.leaf\n    instanceOf remote.leaf\n  }\n';
    expect(after).toEqual({ ...files, [ext]: imports + 'deployment {\n' + first + inserted + '}\n' });
    expect(m.getDeploymentInstance('prod.eu.replica')).toMatchObject({ element: '@provider.remote.leaf', file: ext });
    expect(m.getDeploymentInstance('prod.eu.leaf')).toMatchObject({ element: '@provider.remote.leaf', file: ext });
    const linked = (await linkedCatalogueReferences(after, { configuredProjects: projects, declarationLocations: true }))
      .filter(r => r.file === ext && r.role === 'instance-of');
    const location = { file: provider, offset: files[provider].indexOf('leaf = service') };
    expect(linked.map(r => ({ text: r.text, declaration: r.declaration }))).toEqual([
      { text: 'remote.leaf', declaration: location }, { text: 'remote.leaf', declaration: location },
    ]);
    await expectValidLikeC4(after, { configuredProjects: projects });
  });

  it('binds the selected instance to a later same-file declaration while retaining an earlier instance', async () => {
    const earlier = 'deployment { extend prod { previous = instanceOf legacy } }\n';
    const model = 'model { legacy = service local = service { leaf = service } }\n';
    const sources = { ...files, [ext]: earlier + contribution + model };
    const m = await open(sources);
    expect(m.addDeploymentInstance('prod.eu', { name: 'replica', element: 'local.leaf', extend: select })).toBe('prod.eu.replica');
    const after = m.serialize();
    const inserted = second.replace('    vm existing\n', '    vm existing\n    replica = instanceOf local.leaf\n');
    expect(after).toEqual({ ...sources, [ext]: earlier + 'deployment {\n' + first + inserted + '}\n' + model });
    expect(m.getDeploymentInstance('prod.previous')?.element).toBe('legacy');
    expect(m.getDeploymentInstance('prod.eu.replica')?.element).toBe('local.leaf');
    const linked = (await linkedCatalogueReferences(after, { configuredProjects: projects, declarationLocations: true }))
      .filter(r => r.file === ext && r.role === 'instance-of');
    expect(linked).toMatchObject([
      { text: 'legacy', declaration: { file: ext, offset: after[ext]!.indexOf('legacy = service') } },
      { text: 'local.leaf', declaration: { file: ext, offset: after[ext]!.indexOf('leaf = service') } },
    ]);
    await expectValidLikeC4(after, { configuredProjects: projects });
  });

  it.each(['', "import remote from 'peer'\n"])('refuses a selected file without the correct provider import %j', async header => {
    const m = await open({ ...files, [ext]: header + contribution });
    expectRejected(m, 'element', () => add(m));
  });

  it.each([
    { kind: 'node', setting: 'vm leaf', refs: '' },
    { kind: 'instance', setting: 'leaf = instanceOf remote.leaf', refs: '' },
    { kind: 'short path binding', setting: 'vm inner { vm leaf }', refs: '  prod.eu.leaf -> sink\n' },
  ])('protects the implicit id from a competing $kind', async ({ setting, refs }) => {
    const selected = imports + 'deployment {\n' + first + '  extend prod.eu {\n    ' + setting + '\n  }\n' + refs + '}\n';
    const m = await open({ ...files, [ext]: selected });
    expectRejected(m, 'name', () => add(m));
  });

  it.each([
    { node: '', file: ext, field: 'node' },
    { node: 'prod.missing', file: ext, field: 'node' },
    { node: 'prod.eu', file: 'app/missing.c4', field: 'extend.file' },
  ])('reports $field for invalid selected instance placement (%j)', async ({ node, file, field }) => {
    const m = await open(files);
    expectRejected(m, field, () => m.addDeploymentInstance(node, { name: 'replica', element: '@provider.remote.leaf', extend: { file } }));
  });

  it('refuses an ordinary instance insertion into a read-only declared node', async () => {
    const workspace = await LikeC4Workspace.fromFiles({
      rootName: 'workspace',
      files: {
        'app/model.c4': 'specification { element service deploymentNode vm }\nmodel { local = service }\n',
        'shared/deployment.c4': 'deployment { vm reserved }\n',
      },
      configs: { 'app/likec4.config.json': JSON.stringify({ name: 'app', include: { paths: ['../shared'] } }) },
    });
    const m = workspace.bind('app');
    expect(m.getDeploymentNode('reserved')?.file).toBe('shared/deployment.c4');
    expectRejected(m, 'node', () => m.addDeploymentInstance('reserved', { name: 'replica', element: 'local' }));
  });

  it('refuses a protected unrecovered last token and permits an ordinary unresolved reference to bind', async () => {
    const referenceFile = 'app/refs.c4';
    const damaged = await open({ ...files, [referenceFile]: "deployment { sink -> -> leaf.uncovered 'damaged' }\n" });
    expect(damaged.validate()).not.toEqual([]);
    expectRejected(damaged, 'name', () => add(damaged));
    expect(damaged.getDeploymentInstance('prod.eu.leaf')).toBeNull();
    const ordinary = 'deployment { sink -> prod.eu.leaf }\n';
    const m = await open({ ...files, [referenceFile]: ordinary });
    expect(m.listDeploymentRelationships().filter(r => r.target.id === 'prod.eu.leaf')).toEqual([]);
    expect(add(m)).toBe('prod.eu.leaf');
    expect(m.listDeploymentRelationships()).toMatchObject([{ source: { id: 'sink' }, target: { id: 'prod.eu.leaf' } }]);
    expect(m.serialize()[referenceFile]).toBe(ordinary);
  });
});

describe('unsafe reference input (row 88)', () => {
  const zones = readWorkspace('deployment-zones');

  it.each([
    { field: 'element', node: 'prod.eu.vm2', element: "shop.api'" },
    { field: 'element', node: 'prod.eu.vm2', element: 'shop.api }' },
    { field: 'element', node: 'prod.eu.vm2', element: 'shop api' },
    { field: 'element', node: 'prod.eu.vm2', element: 'shop..api' },
    { field: 'element', node: 'prod.eu.vm2', element: '' },
    { field: 'element', node: 'prod.eu.vm2', element: 'shop.api\n  x = vm' },
    { field: 'node', node: 'prod }', element: 'shop.db' },
    { field: 'node', node: "prod'", element: 'shop.db' },
  ])('$field: $element in $node', ({ field, node, element }) => {
    const m = LikeC4Mutator.fromFiles(zones);
    expectRejected(m, field, () => m.addDeploymentInstance(node, { element }));
  });

  it.each(['@.remote', '@provider.'])('reports the full malformed identity %s before an invalid tag', (element) => {
    const m = LikeC4Mutator.fromFiles(zones);
    const node = 'prod.eu.vm2';
    const tags = ['undeclared'];
    expectRejected(m, 'tags[0]', () => m.addDeploymentInstance(node, { element: 'shop.db', tags }));
    const error = expectRejected(m, 'element', () => m.addDeploymentInstance(node, { element, tags }));
    expect(error.detail).toContain(element);
  });
});

describe('D9 own values (row 59)', () => {
  // Per fixture: an instance whose element has tags and — after `prepare`,
  // which edits the model file only — links.
  const CASES = [
    {
      fixture: 'deployment-zones',
      prepare: (files: Record<string, string>) =>
        edited(files, 'model.c4', "      description 'Storefront'\n", "      description 'Storefront'\n      link https://example.com/web 'Web docs'\n"),
      id: 'prod.eu.vm2.web',
      tag: 'replica',
    },
    {
      fixture: 'deployment-clusters',
      prepare: (files: Record<string, string>) =>
        edited(files, 'model.c4', "    backend = component 'Backend' {\n", "    backend = component 'Backend' {\n      #managed\n      link https://example.com/backend 'Backend docs'\n"),
      id: 'main.k8s.apps.backendB',
      tag: 'critical',
    },
  ];

  it.each(CASES)('$fixture: $id', async ({ fixture, prepare, id, tag }) => {
    const files = prepare(readWorkspace(fixture));
    // P: the input is valid; LikeC4 gives the element tags and links.
    await expectValidLikeC4(files);
    const { deployments, elements } = await buildLikeC4Model(files);
    const fqn = deployments.elements[id]!.element!;
    const element = elements[fqn]!;
    expect(element.tags?.length).toBeGreaterThan(0);
    expect(element.links?.length).toBeGreaterThan(0);

    const m = LikeC4Mutator.fromFiles(files);
    const patch = {
      title: 'New title',
      summary: 'New summary',
      description: 'New description',
      technology: 'New technology',
      tags: [tag],
      links: [{ url: 'https://example.com/own', label: 'Own' }],
      style: { color: 'sky' as const },
    };
    expect(m.updateDeploymentInstance(id, patch)).toEqual({ changedFiles: ['deployment.c4'] });
    expect(instance(m, id)).toMatchObject({
      element: fqn,
      title: patch.title,
      summary: patch.summary,
      description: patch.description,
      technology: patch.technology,
      tags: [tag, ...element.tags!],
      links: patch.links,
      style: patch.style,
    });
    expect(m.serialize()['model.c4']).toBe(files['model.c4']);
    await expectValidWrite(m);

    // Without own links the element's apply again.
    m.updateDeploymentInstance(id, { links: [] });
    expect(instance(m, id).links).toEqual(reportedLinks(element.links));
    expect(m.serialize()['model.c4']).toBe(files['model.c4']);
    await expectValidWrite(m);
  });
});

describe('D9 / D14 metadata (row 60)', () => {
  // Element app.db has { region }; instance prod.db has its own { tier },
  // prod.other has no own map.
  const EXAMPLE = {
    'a.c4': `${SPEC}model {
  app = service {
    db = service {
      metadata {
        region 'eu'
      }
    }
  }
}
`,
    'b.c4': `deployment {
  vm prod {
    db = instanceOf app.db {
      metadata {
        tier 'gold'
      }
    }
    other = instanceOf app.db
  }
}
`,
  };

  it('Existing metadata copy and empty-own-map fallback', async () => {
    // Without an own map the element's keys are copied first.
    const zones = readWorkspace('deployment-zones');
    const before = await buildLikeC4Model(zones);
    const inherited = before.deployments.getters['prod.eu.vm1.api']!.metadata;
    // P: LikeC4 has no own map for the instance and gives it the element's.
    expect(before.deployments.elements['prod.eu.vm1.api']!.metadata ?? {}).toEqual({});
    expect(inherited).toEqual({ owner: 'team-a', tier: 'gold' });
    const copied = LikeC4Mutator.fromFiles(zones);
    expect(instance(copied, 'prod.eu.vm1.api').metadata).toEqual({ owner: 'team-a', tier: 'gold' });
    expect(instance(copied, 'prod.eu.vm1.api').declared.metadata).toBeUndefined();
    copied.updateDeploymentInstance('prod.eu.vm1.api', { metadata: { tier: 'platinum' } });
    const expected = { owner: 'team-a', tier: 'platinum' };
    expect(instance(copied, 'prod.eu.vm1.api').metadata).toEqual(expected);
    expect(instance(copied, 'prod.eu.vm1.api').declared.metadata).toEqual(expected);
    expect((await buildLikeC4Model(copied.serialize())).deployments.elements['prod.eu.vm1.api']!.metadata).toEqual(expected);
    await expectValidWrite(copied);

    // Deleting the last own key: the emptied block goes, the element's map applies.
    await expectValidLikeC4(EXAMPLE);
    const emptied = LikeC4Mutator.fromFiles(EXAMPLE);
    expect(emptied.updateDeploymentInstance('prod.db', { metadata: { tier: null } })).toEqual({ changedFiles: ['b.c4'] });
    expect(instance(emptied, 'prod.db').metadata).toEqual({ region: 'eu' });
    expect(instance(emptied, 'prod.db').declared.metadata).toBeUndefined();
    expect(emptied.serialize()['b.c4']).not.toContain('metadata');
    const fallback = (await buildLikeC4Model(emptied.serialize())).deployments;
    expect(fallback.elements['prod.db']!.metadata ?? {}).toEqual({});
    expect(fallback.getters['prod.db']?.metadata).toEqual({ region: 'eu' });
    await expectValidWrite(emptied);
  });

  it('Metadata fallback and normalized-upsert rollback', async () => {
    const zones = readWorkspace('deployment-zones');
    // A deletion LikeC4 cannot express: the element's map would come back with the key.
    const inheritedOnly = LikeC4Mutator.fromFiles(EXAMPLE);
    expectRejected(inheritedOnly, 'metadata.region', () => inheritedOnly.updateDeploymentInstance('prod.other', { metadata: { region: null } }));

    const unresolvedFiles = edited(EXAMPLE, 'b.c4', 'other = instanceOf app.db', 'other = instanceOf missing');
    const unresolved = LikeC4Mutator.fromFiles(unresolvedFiles);
    expect(unresolved.validate()).toEqual([]);
    const unresolvedReferences = await linkedCatalogueReferences(unresolvedFiles);
    expect(unresolvedReferences.find(ref => ref.file === 'b.c4' && ref.role === 'instance-of' && ref.text === 'missing'))
      .toMatchObject({ target: null });
    expect(unresolved.getDeploymentInstance('prod.other')).toBeNull();
    expectRejected(unresolved, 'metadata.owner', () =>
      unresolved.updateDeploymentInstance('prod.other', { metadata: { owner: 'ops' } }));

    const retainedFiles = edited(EXAMPLE, 'a.c4', "region 'eu'", "region 'eu'\n        owner 'ops'");
    const reduced = LikeC4Mutator.fromFiles(retainedFiles);
    expect(instance(reduced, 'prod.other')).toMatchObject({ metadata: { region: 'eu', owner: 'ops' } });
    expect(instance(reduced, 'prod.other').declared.metadata).toBeUndefined();
    expect(reduced.updateDeploymentInstance('prod.other', { metadata: { region: null } })).toEqual({ changedFiles: ['b.c4'] });
    expect(instance(reduced, 'prod.other').metadata).toEqual({ owner: 'ops' });
    expect(instance(reduced, 'prod.other').declared.metadata).toEqual({ owner: 'ops' });
    expect(reduced.serialize()['a.c4']).toBe(retainedFiles['a.c4']);
    expect((await buildLikeC4Model(reduced.serialize())).deployments.getters['prod.other']?.metadata).toEqual({ owner: 'ops' });
    await expectValidWrite(reduced);

    // Upserts whose values are empty after trimming, with and without an own map.
    const cases: Array<{ files: Record<string, string>; id: string; patch: MetadataPatch; field: string }> = [
      { files: zones, id: 'prod.eu.vm1.api', patch: { tier: '   ' }, field: 'metadata.tier' },
      { files: zones, id: 'prod.eu.vm1.api2', patch: { tier: ['', ' '] }, field: 'metadata.tier' },
      { files: EXAMPLE, id: 'prod.db', patch: { tier: '' }, field: 'metadata.tier' },
    ];
    for (const { files, id, patch, field } of cases) {
      const m = LikeC4Mutator.fromFiles(files);
      expectRejected(m, field, () => m.updateDeploymentInstance(id, { metadata: patch }));
    }

    const booleans = { ...EXAMPLE, 'a.c4': EXAMPLE['a.c4'].replace("region 'eu'", 'region false') };
    const m = LikeC4Mutator.fromFiles(booleans);
    expect(instance(m, 'prod.other').metadata).toEqual({ region: false });
    expect(instance(m, 'prod.other').declared.metadata).toBeUndefined();
    expectRejected(m, 'metadata.region', () => m.updateDeploymentInstance('prod.other', { metadata: { region: null } }));
    expectRejected(m, 'metadata.tier', () => m.updateDeploymentInstance('prod.other', { metadata: { tier: { md: '   ' } } }));
    expectRejected(m, 'metadata.tier', () => m.updateDeploymentInstance('prod.db', { metadata: { tier: { txt: '   ' } } }));
    m.updateDeploymentInstance('prod.other', { metadata: { tier: { md: ' added ' } } });
    expect(instance(m, 'prod.other').metadata).toEqual({ region: false, tier: 'added' });
    const result = await buildLikeC4Model(m.serialize());
    expect(result.errors).toEqual([]);
    expect(result.deployments.getters['prod.other']?.metadata).toEqual({ region: 'false', tier: 'added' });
  });

  it.each([
    { name: 'LF to CRLF', sourceEol: '\n', targetEol: '\r\n', inherited: 'first "quoted" at C:\\work\n\n  indented\nlast', patched: 'new\r\n  paragraph' },
    { name: 'CRLF to LF', sourceEol: '\r\n', targetEol: '\n', inherited: 'first "quoted" at C:\\work\r\n\r\n  indented\r\nlast', patched: 'new\n  paragraph' },
  ])('retains inherited Markdown across $name', async ({ sourceEol, targetEol, inherited, patched }) => {
    const model = (SPEC + String.raw`model {
  app = service {
    metadata {
      runbook """
        first "quoted" at C:\\work

          indented
        last
      """
      teamName 'ops'
    }
  }
}
`).replaceAll('\n', sourceEol);
    const deployment = 'deployment {\n  prod = vm {\n    api = instanceOf app\n  }\n}\n'.replaceAll('\n', targetEol);
    const m = LikeC4Mutator.fromFiles({ 'model.c4': model, 'deployment.c4': deployment });
    const id = 'prod.api';
    expect(instance(m, id).metadata?.runbook).toBe(inherited);
    m.updateDeploymentInstance(id, { metadata: { added: { md: 'new\n  paragraph' } } });

    const output = m.serialize();
    expect(output['model.c4']).toBe(model);
    expect(output['deployment.c4']!.replaceAll(targetEol, '')).not.toMatch(/[\r\n]/);
    const parsed = new C4Parser().parse(output['deployment.c4']!);
    expect(parsed.errors).toEqual([]);
    const attrs = AstUtils.streamAllContents(parsed.ast).filter((node) => node.$type === 'MetadataAttribute').toArray();
    expect(attrs[0]).toMatchObject({ key: 'runbook', value: { markdown: expect.stringContaining(inherited) } });
    expect(attrs[0]?.$cstNode?.text).toMatch(/^runbook """/);
    expect(Object.entries(instance(m, id).metadata ?? {})).toEqual([
      ['runbook', inherited], ['teamName', 'ops'], ['added', patched],
    ]);
    const computed = await buildLikeC4Model(output);
    expect(computed.errors).toEqual([]);
    expect(computed.deployments.elements[id]?.metadata).toEqual({ runbook: inherited, teamName: 'ops', added: patched });
    expect(computed.deployments.getters[id]?.metadata).toEqual({ runbook: inherited, teamName: 'ops', added: patched });
  });

  it('Mixed inherited metadata materialization', async () => {
    const files = {
      'a.c4': `${SPEC}model {
  app = service {
    metadata {
      zPair false
      bOrdinary 'source text'
      pArray ['one', """two"""]
    }
  }
}
`,
      'b.c4': `model {
  extend app {
    metadata {
      zPair 'false'
      aHealthy true
      yNote """
        first
        second
      """
    }
  }
}
`,
      'deployment.c4': `deployment {
  prod = vm {
    api = instanceOf app
  }
}
`,
    };
    const m = LikeC4Mutator.fromFiles(files);
    const id = 'prod.api';
    const expected = { zPair: [false, 'false'], bOrdinary: 'source text', pArray: ['one', 'two'], aHealthy: true, yNote: 'first\nsecond' };
    expect(Object.entries(instance(m, id).metadata ?? {})).toEqual(Object.entries(expected));
    expect(instance(m, id).declared.metadata).toBeUndefined();
    const previous = await buildLikeC4Model(files);
    expect(previous.errors).toEqual([]);
    expect(previous.deployments.getters[id]?.metadata.zPair).toBe('false');
    expect(previous.deployments.elements[id]?.metadata ?? {}).toEqual({});

    expect(m.updateDeploymentInstance(id, { metadata: { missingKey: null } })).toEqual({ changedFiles: [] });
    expect(m.serialize()).toEqual(files);
    expect(m.updateDeploymentInstance(id, { title: 'Updated title', metadata: { missingKey: null } }))
      .toEqual({ changedFiles: ['deployment.c4'] });
    expect(instance(m, id).title).toBe('Updated title');
    expect(instance(m, id).metadata).toEqual(expected);
    expect(instance(m, id).declared.metadata).toBeUndefined();
    expect(m.updateDeploymentInstance(id, { metadata: { missingKey: null, newKey: { md: 'new **content**' } } }))
      .toEqual({ changedFiles: ['deployment.c4'] });
    const output = m.serialize();
    expect(output['a.c4']).toBe(files['a.c4']);
    expect(output['b.c4']).toBe(files['b.c4']);
    expect(Object.entries(instance(m, id).metadata ?? {})).toEqual(Object.entries({ ...expected, newKey: 'new **content**' }));
    expect(instance(m, id).declared.metadata?.zPair).toBe('false');
    expect(instance(m, id).declared.metadata?.aHealthy).toBe(true);
    const parsed = new C4Parser().parse(output['deployment.c4']!);
    expect(parsed.errors).toEqual([]);
    const items = AstUtils.streamAllContents(parsed.ast).filter((node) => node.$type === 'MetadataAttribute').toArray();
    expect(items).toMatchObject([
      { key: 'zPair', boolValue: false },
      { key: 'zPair', value: { text: 'false' } },
      { key: 'bOrdinary', value: { text: 'source text' } },
      { key: 'pArray', value: { values: [{ text: 'one' }, { markdown: expect.any(String) }] } },
      { key: 'aHealthy', boolValue: true },
      { key: 'yNote', value: { markdown: expect.any(String) } },
      { key: 'newKey', value: { markdown: expect.any(String) } },
    ]);
    expect(GrammarUtils.findNodeForProperty(items[0]!.$cstNode, 'boolValue')?.text).toBe('false');
    expect(GrammarUtils.findNodeForProperty(items[4]!.$cstNode, 'boolValue')?.text).toBe('true');
    expect(items[3]?.$cstNode?.text).toContain('"""');
    expect(items[5]?.$cstNode?.text).toMatch(/^yNote """/);
    const computed = await buildLikeC4Model(output);
    expect(computed.errors).toEqual([]);
    const upstream = { ...expected, zPair: ['false', 'false'], aHealthy: 'true', newKey: 'new **content**' };
    expect(computed.deployments.elements[id]?.metadata).toEqual(upstream);
    expect(computed.deployments.getters[id]?.metadata).toEqual(upstream);
  });

  it('keeps inherited scalar occurrences and the boundaries of source arrays', async () => {
    const files = {
      'model.c4': `${SPEC}model {
  app = service {
    metadata {
      repeated 'first scalar'
      repeated """second scalar"""
      mixed false
      mixed ['false', """first array"""]
      mixed ['second array']
    }
  }
}
`,
      'extension.c4': `model {
  extend app {
    metadata { mixed ["""first array""", 'extension array'] }
  }
}
`,
      'deployment.c4': 'deployment {\n  prod = vm {\n    api = instanceOf app\n  }\n}\n',
    };
    const m = LikeC4Mutator.fromFiles(files);
    const id = 'prod.api';
    const expected = {
      repeated: ['first scalar', 'second scalar'],
      mixed: [false, 'false', 'first array', 'second array', 'extension array'],
    };
    expect(Object.entries(instance(m, id).metadata ?? {})).toEqual(Object.entries(expected));
    const inherited = await buildLikeC4Model(files);
    expect(inherited.errors).toEqual([]);
    expect(inherited.deployments.getters[id]?.metadata.mixed).toEqual(['false', 'first array', 'second array', 'extension array']);

    m.updateDeploymentInstance(id, { metadata: { added: 'override' } });
    const output = m.serialize();
    expect(output['model.c4']).toBe(files['model.c4']);
    expect(output['extension.c4']).toBe(files['extension.c4']);
    const parsed = new C4Parser().parse(output['deployment.c4']!);
    expect(parsed.errors).toEqual([]);
    const attrs = AstUtils.streamAllContents(parsed.ast).filter((node) => node.$type === 'MetadataAttribute').toArray();
    expect(attrs.map((attr) => (attr as unknown as { key: string }).key)).toEqual([
      'repeated', 'repeated', 'mixed', 'mixed', 'mixed', 'mixed', 'added',
    ]);
    expect(attrs).toMatchObject([
      { value: { text: 'first scalar' } },
      { value: { markdown: expect.stringContaining('second scalar') } },
      { boolValue: false },
      { value: { $type: 'MetadataArray', values: [{ text: 'false' }, { markdown: expect.stringContaining('first array') }] } },
      { value: { $type: 'MetadataArray', values: [{ text: 'second array' }] } },
      { value: { $type: 'MetadataArray', values: [{ text: 'extension array' }] } },
      { value: { text: 'override' } },
    ]);
    expect(GrammarUtils.findNodeForProperty(attrs[2]!.$cstNode, 'boolValue')?.text).toBe('false');
    expect(Object.entries(instance(m, id).metadata ?? {})).toEqual(Object.entries({ ...expected, added: 'override' }));
    expect(instance(m, id).declared.metadata?.mixed).toEqual(['extension array']);
    const computed = await buildLikeC4Model(output);
    expect(computed.errors).toEqual([]);
    const upstream = {
      repeated: ['first scalar', 'second scalar'],
      mixed: ['false', 'false', 'first array', 'second array', 'extension array'],
      added: 'override',
    };
    expect(computed.deployments.getters[id]?.metadata).toEqual(upstream);
    expect(computed.deployments.elements[id]?.metadata).toEqual(upstream);
  });
});

describe('metadata LikeC4 cannot hold, in an update', () => {
  // An empty list has no LikeC4 syntax, and a key must be an identifier; with
  // and without an own map of the instance.
  it.each<{ label: string; id: string; metadata: MetadataPatch; field: string }>([
    { label: 'an empty list', id: 'prod.eu.vm1.api2', metadata: { key: [] }, field: 'metadata.key' },
    { label: 'an empty list, no own map', id: 'prod.eu.vm1.api', metadata: { key: [] }, field: 'metadata.key' },
    { label: 'a key with a space', id: 'prod.eu.vm1.api2', metadata: { 'bad key': 'v' }, field: 'metadata.bad key' },
    { label: 'a keyword as key', id: 'prod.eu.vm1.api', metadata: { title: 'v' }, field: 'metadata.title' },
  ])('$label → $field', ({ id, metadata, field }) => {
    const m = LikeC4Mutator.fromFiles(readWorkspace('deployment-zones'));
    expectRejected(m, field, () => m.updateDeploymentInstance(id, { metadata }));
  });
});

describe('syntax errors (row 63)', () => {
  it('rejects tags, links and metadata of an instance while a file does not parse, and accepts a title and technology', async () => {
    const files = {
      'a.c4': `${SPEC}model {\n  app = service\n}\ndeployment {\n  vm prod {\n    web = instanceOf app 'Old'\n  }\n}\n`,
      'b.c4': 'model {\n  x = \n',
    };
    const errorsBefore = await errorSet(files);
    expect(errorsBefore.length).toBeGreaterThan(0);

    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, 'tags', () => m.updateDeploymentInstance('prod.web', { tags: ['t'] }));
    expectRejected(m, 'links', () => m.updateDeploymentInstance('prod.web', { links: [{ url: 'https://example.com' }] }));
    expectRejected(m, 'metadata', () => m.updateDeploymentInstance('prod.web', { metadata: { key: 'value' } }));

    // Wi: the values read back and LikeC4's errors are the same.
    expect(m.updateDeploymentInstance('prod.web', { title: 'New', technology: 'Tech' })).toEqual({ changedFiles: ['a.c4'] });
    expect(instance(m, 'prod.web')).toMatchObject({ title: 'New', technology: 'Tech' });
    expect(await errorSet(m.serialize())).toEqual(errorsBefore);
  });
});

/** A removed relationship as `removeDeploymentInstance` reports it, built from LikeC4's relation. */
type RemovedRelationship = { source: { id: string; element?: string }; target: { id: string; element?: string }; title?: string };

/** LikeC4's relations with an endpoint at `id` or below it, as removed relationships, sorted. */
async function relationsInto(files: Record<string, string>, id: string): Promise<string[]> {
  const { deployments } = await buildLikeC4Model(files);
  const endpoint = (e: { deployment: string; element?: string }) =>
    e.element === undefined ? { id: e.deployment } : { id: e.deployment, element: e.element };
  return deployments.relations
    .filter((r) => inSubtree(r.source.deployment, id) || inSubtree(r.target.deployment, id))
    .map((r) => {
      const title = deployments.relationGetters[r.id]!.title;
      const removed: RemovedRelationship = { source: endpoint(r.source), target: endpoint(r.target), ...(title && { title }) };
      return JSON.stringify(removed);
    })
    .sort();
}

describe('removal (row 61)', () => {
  // Per fixture, with the views left out: an instance with relationships in
  // its body or in other nodes, and one whose element is stepped into by an
  // endpoint (`<instance>.<element>`).
  it.each([
    { fixture: 'deployment-zones', id: 'prod.eu.vm2.web' },
    { fixture: 'deployment-zones', id: 'prod.eu.vm1.api' },
    { fixture: 'deployment-clusters', id: 'main.k8s.apps.backendB' },
    { fixture: 'deployment-clusters', id: 'main.k8s.apps.backendA' },
  ])('$fixture: $id', async ({ fixture, id }) => {
    const files = withoutViews(readWorkspace(fixture), 'deployment.c4');
    // P: the input is valid and LikeC4 has relations at the instance.
    await expectValidLikeC4(files);
    const expected = await relationsInto(files, id);
    expect(expected.length).toBeGreaterThan(0);

    const m = LikeC4Mutator.fromFiles(files);
    const { removedRelationships } = m.removeDeploymentInstance(id);
    expect(removedRelationships.map((r) => JSON.stringify(r)).sort()).toEqual(expected);
    expect(m.getDeploymentInstance(id)).toBeNull();
    expect(await relationsInto(m.serialize(), id)).toEqual([]);
    expect(m.serialize()['model.c4']).toBe(files['model.c4']);
    await expectValidWrite(m);
  });

  it('removes the relationships declared in its body even when both endpoints survive', async () => {
    const files = {
      'a.c4': `${SPEC}model {\n  app = service\n}\ndeployment {\n  vm a\n  vm b\n  vm host {\n    gone = instanceOf app {\n      a -> b 'in body'\n    }\n  }\n  a -> b 'outside'\n}\n`,
    };
    await expectValidLikeC4(files);
    // OP: LikeC4 links both between the root nodes `a` and `b`.
    const { deployments } = await buildLikeC4Model(files);
    expect(deployments.relations.map((r) => [r.source, r.target, deployments.relationGetters[r.id]!.title]).sort()).toEqual([
      [{ deployment: 'a' }, { deployment: 'b' }, 'in body'],
      [{ deployment: 'a' }, { deployment: 'b' }, 'outside'],
    ]);

    const m = LikeC4Mutator.fromFiles(files);
    expect(m.removeDeploymentInstance('host.gone')).toEqual({
      removedRelationships: [{ source: { id: 'a' }, target: { id: 'b' }, title: 'in body' }],
    });
    const after = await buildLikeC4Model(m.serialize());
    expect(after.deployments.relations.map((r) => [r.source, r.target, after.deployments.relationGetters[r.id]!.title])).toEqual([
      [{ deployment: 'a' }, { deployment: 'b' }, 'outside'],
    ]);
    await expectValidWrite(m);
  });

  it.each([
    { fixture: 'deployment-zones', id: 'prod.eu.vm1.api' },
    { fixture: 'deployment-zones', id: 'prod.eu.vm1.api2' },
    { fixture: 'deployment-clusters', id: 'main.k8s.apps.backendA' },
  ])('$fixture: a deployment view refers to $id', async ({ fixture, id }) => {
    const files = readWorkspace(fixture);
    // OP: LikeC4 links a view rule to the instance or into its element.
    const refs = await linkedReferences(files);
    expect(refs.some((r) => r.role === 'deploymentView' && r.target !== null && 'deployment' in r.target && r.target.deployment === id)).toBe(true);

    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, 'id', () => m.removeDeploymentInstance(id));
  });
});

describe('instance selectors of update and remove (row 87)', () => {
  const TWICE = { 'a.c4': `${SPEC}model {\n  app = service {\n    api = service\n  }\n}\ndeployment {\n  vm prod {\n    instanceOf app.api\n    instanceOf app.api\n  }\n}\n` };
  /** 1-based lines of the two declarations in the input. */
  const lines = TWICE['a.c4'].split('\n').flatMap((line, i) => (line.trim() === 'instanceOf app.api' ? [i + 1] : []));

  it.each([
    { op: 'updateDeploymentInstance', write: (m: LikeC4Mutator, id: string) => m.updateDeploymentInstance(id, { title: 'T' }) },
    { op: 'removeDeploymentInstance', write: (m: LikeC4Mutator, id: string) => m.removeDeploymentInstance(id) },
  ])('$op', async ({ write }) => {
    // OP: LikeC4 reports the duplicate id.
    expect((await validateLikeC4(TWICE)).length).toBeGreaterThan(0);
    expect(lines).toHaveLength(2);

    const m = LikeC4Mutator.fromFiles(TWICE);
    expectRejected(m, 'id', () => write(m, 'prod.web'));
    expectRejected(m, 'id', () => write(m, 'prod'));
    const error = expectRejected(m, 'id', () => write(m, 'prod.api'));
    for (const line of lines) expect(error.detail).toContain(`line ${line}`);
  });
});

describe('additions, retargeting and removals vs existing references (row 62)', () => {
  it('(a) a second instance that makes a view rule ambiguous is rejected; a named one is accepted', async () => {
    const files = {
      'a.c4': `${SPEC}model {\n  db = service\n}\ndeployment {\n  vm n1 {\n    instanceOf db\n  }\n  vm n2\n}\nviews {\n  deployment view v {\n    include db\n  }\n}\n`,
    };
    await expectValidLikeC4(files);
    // OP: `db` links to the instance n1.db; with a second instance `db` it
    // links to something else.
    const ruleTarget = async (f: Record<string, string>) => (await linkedReferences(f)).find((r) => r.role === 'deploymentView' && r.text === 'db')?.target;
    expect(await ruleTarget(files)).toEqual({ deployment: 'n1.db' });
    expect(await ruleTarget(edited(files, 'a.c4', '  vm n2\n', '  vm n2 {\n    instanceOf db\n  }\n'))).not.toEqual({ deployment: 'n1.db' });

    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, 'name', () => m.addDeploymentInstance('n2', { element: 'db' }));
    expect(m.addDeploymentInstance('n2', { element: 'db', name: 'db2' })).toBe('n2.db2');
    expect(await ruleTarget(m.serialize())).toEqual({ deployment: 'n1.db' });
    await expectValidWrite(m);
  });

  it('(b) an unnamed second instance that makes an endpoint unresolved is rejected; a named one is accepted', async () => {
    const files = {
      'a.c4': `${SPEC}model {\n  app = service {\n    db = service\n    web = service\n  }\n}\ndeployment {\n  vm n1 {\n    instanceOf app.db\n  }\n  vm n2 {\n    instanceOf app.web\n  }\n  vm n3\n  n2.web -> db\n}\n`,
    };
    await expectValidLikeC4(files);
    // OP: the endpoint `db` links to n1.db; written by hand, the unnamed
    // second instance leaves it unresolved.
    const { deployments } = await buildLikeC4Model(files);
    expect(deployments.relations.map((r) => r.target)).toEqual([{ deployment: 'n1.db' }]);
    expect((await validateLikeC4(edited(files, 'a.c4', '  vm n3\n', '  vm n3 {\n    instanceOf app.db\n  }\n'))).length).toBeGreaterThan(0);

    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, 'name', () => m.addDeploymentInstance('n3', { element: 'app.db' }));
    expect(m.addDeploymentInstance('n3', { element: 'app.db', name: 'db2' })).toBe('n3.db2');
    const after = await buildLikeC4Model(m.serialize());
    expect(after.deployments.relations.map((r) => r.target)).toEqual([{ deployment: 'n1.db' }]);
    await expectValidWrite(m);
  });

  it('(c) a removal that lets an ambiguous reference resolve is accepted (Wi)', async () => {
    const files = {
      'a.c4': `${SPEC}model {\n  app = service {\n    db = service\n    web = service\n  }\n}\ndeployment {\n  vm n1 {\n    instanceOf app.db\n  }\n  vm n2 {\n    instanceOf app.db\n  }\n  vm n3 {\n    instanceOf app.web\n  }\n  n3.web -> db\n}\n`,
    };
    const errorsBefore = await errorSet(files);
    expect(errorsBefore.length).toBeGreaterThan(0);

    const m = LikeC4Mutator.fromFiles(files);
    m.removeDeploymentInstance('n2.db');
    expect(m.getDeploymentInstance('n2.db')).toBeNull();
    expect(m.getDeploymentInstance('n1.db')).not.toBeNull();
    expect(isSubMultiset(await errorSet(m.serialize()), errorsBefore)).toBe(true);
  });

  it('(d) a removal that re-targets a resolved reference is rejected', async () => {
    const files = {
      'a.c4': `${SPEC}model {
  app = service {
    db = service
  }
}
deployment {
  vm outer {
    n = instanceOf app.db
    vm prod {
      vm a {
        n = instanceOf app.db
      }
      vm b {
        n = instanceOf app.db
      }
      vm c {
        -> n
      }
    }
  }
}
`,
    };
    await expectValidLikeC4(files);
    // OP: `-> n` links to outer.n while `n` is ambiguous below prod; without
    // prod.b.n it links to prod.a.n.
    const targets = async (f: Record<string, string>) => (await buildLikeC4Model(f)).deployments.relations.map((r) => r.target);
    expect(await targets(files)).toEqual([{ deployment: 'outer.n' }]);
    expect(await targets(edited(files, 'a.c4', '      vm b {\n        n = instanceOf app.db\n      }\n', '      vm b {\n      }\n'))).toEqual([
      { deployment: 'outer.prod.a.n' },
    ]);

    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, 'id', () => m.removeDeploymentInstance('outer.prod.b.n'));
  });

  it.each([
    {
      outcome: 'changes the leaf',
      body: " { leaf = service 'Alternative leaf' }",
      target: { deployment: 'prod.copy', element: 'alternative.leaf' },
    },
    { outcome: 'loses the leaf', body: '', target: null },
  ])('rejects retargeting an instance reached through an existing endpoint when it $outcome', async ({ body, target }) => {
    const file = 'a.c4';
    const path = 'prod.copy.leaf';
    const source = `${SPEC}model {
  original = service { leaf = service 'Original leaf' }
  alternative = service${body}
}
deployment {
  vm origin
  vm prod { copy = instanceOf original }
  origin -> ${path}
}
`;
    const files = { [file]: source };
    const endpoint = async (sources: Record<string, string>) => {
      const refs = await linkedCatalogueReferences(sources, { declarationLocations: true });
      return refs.find(ref => ref.file === file && ref.role === 'deployment-relationship-endpoint' && ref.text === path);
    };
    const original = {
      target: { deployment: 'prod.copy', element: 'original.leaf' },
      declaration: { file, offset: source.indexOf("leaf = service 'Original leaf'") },
    };
    expect(await endpoint(files)).toMatchObject(original);
    const manuallyRetargeted = edited(files, file, 'instanceOf original', 'instanceOf alternative');
    expect(await endpoint(manuallyRetargeted)).toMatchObject({
      target,
      ...(target && { declaration: { file, offset: source.indexOf("leaf = service 'Alternative leaf'") } }),
    });

    const m = LikeC4Mutator.fromFiles(files);
    const error = expectRejected(m, 'element', () => m.updateDeploymentInstance('prod.copy', { element: 'alternative' }));
    const offset = source.indexOf(path);
    const precedingLines = source.slice(0, offset).split('\n');
    const line = precedingLines.length;
    const column = precedingLines.at(-1)!.length + 1;
    expect(error.related).toEqual([{
      project: 'default', file, line, column, construct: 'project-reference',
      range: { offset, end: offset + path.length, line: line - 1, column: column - 1 },
    }]);
    expect(instance(m, 'prod.copy').element).toBe('original');
    expect(await endpoint(m.serialize())).toMatchObject(original);
  });

  it('matches a replaced instance target by file as well as by its byte range', async () => {
    const main = 'deployment.c4';
    const endpoint = 'links.c4';
    const path = 'prod.copy.leaf';
    const oldTarget = 'originalTarget';
    const source = SPEC + `model { ${oldTarget} = service { leaf = service } alternative = service }\n` +
      `deployment { vm prod { copy = instanceOf ${oldTarget} } }\n`;
    const replacement = `instanceOf ${oldTarget}`;
    const offset = source.indexOf(replacement) + 'instanceOf '.length;
    const prefix = 'deployment { vm origin origin -> ';
    const relation = `${prefix}${path} }\n`;
    const files = { [main]: source, [endpoint]: relation.padStart(relation.length + offset - prefix.length) };
    expect(files[endpoint].indexOf(path)).toBe(offset);
    expect(path.length).toBe(oldTarget.length);
    const binding = { file: endpoint, role: 'deployment-relationship-endpoint', text: path,
      target: { deployment: 'prod.copy', element: `${oldTarget}.leaf` } };
    expect(await linkedCatalogueReferences(files)).toContainEqual(expect.objectContaining(binding));
    const manual = edited(files, main, replacement, 'instanceOf alternative');
    expect(await linkedCatalogueReferences(manual)).toContainEqual(expect.objectContaining({ ...binding, target: null }));

    const mutator = LikeC4Mutator.fromFiles(files);
    const error = expectRejected(mutator, 'element', () => mutator.updateDeploymentInstance('prod.copy', { element: 'alternative' }));
    expect(instance(mutator, 'prod.copy').element).toBe(oldTarget);
    expect(error.related).toEqual([{
      project: 'default', file: endpoint, line: 1, column: offset + 1, construct: 'project-reference',
      range: { offset, end: offset + path.length, line: 0, column: offset },
    }]);
  });
});
