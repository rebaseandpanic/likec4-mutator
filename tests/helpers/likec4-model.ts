/**
 * Independent reference for tests: builds the LikeC4 model of a set of
 * in-memory `.c4` files with LikeC4's own language services (linking,
 * validation and `ModelBuilder`), the way the language server does for a
 * workspace.  Used to compare what the library reports against what LikeC4
 * computes from the same sources.
 */
import { stepGuards, type ComputedEdge as UpstreamComputedEdge, type DynamicViewFlow, type Step } from '@likec4/core/types';
import type { LikeC4ProjectConfigInput } from '@likec4/config';
import { createLanguageServices, NoFileSystem, NoLikeC4ManualLayouts } from '@likec4/language-server/module';
import { AstUtils, GrammarUtils, isReference, URI, type AstNode, type CstNode, type LangiumDocument, type Reference } from 'langium';
import { expect } from 'vitest';
import type { MetadataMap } from '../../src/index.js';
import { checkLikeC4 } from '../../src/validation/likec4-check.js';

/** A string value of the LikeC4 model: plain, or `{ md }` / `{ txt }` for Markdown-or-string properties. */
export type LikeC4ModelString = string | { md?: string; txt?: string };

/** The plain text of a LikeC4 model string value. */
export function plainText(value: LikeC4ModelString | undefined): string | undefined {
  return typeof value === 'object' ? (value.md ?? value.txt) : value;
}

/** Element data of the computed LikeC4 model, as far as the tests read it. */
export interface LikeC4ModelElement {
  title?: string;
  summary?: LikeC4ModelString;
  description?: LikeC4ModelString;
  technology?: string;
  tags?: readonly string[] | null;
  links?: ReadonlyArray<{ url: string; title?: string }> | null;
  metadata?: Record<string, string | string[]>;
  /** Effective style before theme defaults (`$data`, D88): the kind style overridden by the own style */
  style?: LikeC4ModelStyle;
}

/** Relation data of the computed LikeC4 model, as far as the tests read it; style fields are top-level, before theme defaults (D88). */
export interface LikeC4ModelRelation extends LikeC4ModelElement {
  source: { model: string };
  target: { model: string };
  kind?: string;
  isBidirectional?: boolean;
  line?: string;
  color?: string;
  head?: string;
  tail?: string;
}

/** Style data of the computed LikeC4 model (`style` of an element, node or kind): opacity is a number there. */
export type LikeC4ModelStyle = Record<string, string | number | boolean | undefined>;

/**
 * A deployment node or instance of the computed LikeC4 model
 * (`$data.deployments.elements`), as far as the tests read it.  Nodes carry
 * `kind`; instances carry `element`, the FQN of the element they deploy, and
 * only their own values (inheritance from the element is a getter rule).
 */
export interface LikeC4DeploymentElement extends LikeC4ModelElement {
  id: string;
  kind?: string;
  element?: string;
  style?: LikeC4ModelStyle;
}

/** An endpoint of a computed deployment relation: the deployment id, plus the element FQN when it steps into an instance's element. */
export interface LikeC4DeploymentEndpoint {
  deployment: string;
  element?: string;
}

/** A deployment relation of the computed LikeC4 model (`$data.deployments.relations`): style fields are top-level there. */
export interface LikeC4DeploymentRelation extends LikeC4ModelElement {
  id: string;
  source: LikeC4DeploymentEndpoint;
  target: LikeC4DeploymentEndpoint;
  kind?: string;
  isBidirectional?: boolean;
  line?: string;
  color?: string;
  head?: string;
  tail?: string;
}

/** A deployment node kind of the computed specification (`$data.specification.deployments`). */
export interface LikeC4DeploymentKind extends LikeC4ModelElement {
  notation?: string;
  style?: LikeC4ModelStyle;
}

/**
 * The values LikeC4's model getters (`model.deployment.element(id)`,
 * `model.deployment.relationships()`) report — what diagrams and view
 * filters use.  Rich text is reduced to its source text, `null` to absent.
 */
export interface LikeC4DeploymentGetters {
  title?: string;
  summary?: string;
  description?: string;
  technology?: string;
  tags: readonly string[];
  links: ReadonlyArray<{ url: string; title?: string }>;
  metadata: Record<string, string | string[]>;
}

/** The deployment model of {@link LikeC4ModelResult}. */
export interface LikeC4DeploymentModel {
  /** Nodes and instances by deployment id (`$data` layer). */
  elements: Record<string, LikeC4DeploymentElement>;
  /** Deployment relations, in the order of the model (`$data` layer). */
  relations: LikeC4DeploymentRelation[];
  /** Deployment node kinds by name. */
  specification: Record<string, LikeC4DeploymentKind>;
  /** Getter values by deployment id, for every node and instance. */
  getters: Record<string, LikeC4DeploymentGetters>;
  /** Effective style from `model.deployment.element(id).style`. */
  effectiveStyles: Record<string, LikeC4ModelStyle>;
  /** Getter values by relation id, for every deployment relation. */
  relationGetters: Record<string, LikeC4DeploymentGetters>;
}

/** Result of {@link buildLikeC4Model}. */
export interface LikeC4ModelResult {
  /** `<file>:<line>: <message>` for every diagnostic LikeC4 reported. */
  diagnostics: string[];
  /** The same for diagnostics of severity error only. */
  errors: string[];
  /** Computed elements by FQN. */
  elements: Record<string, LikeC4ModelElement>;
  /** Computed relations, in the order of the model. */
  relations: LikeC4ModelRelation[];
  /** Computed views by id: the title LikeC4 shows and the folder path the title puts the view in (`''` for none). */
  views: Record<string, { title: string | null; folder: string }>;
  /** Source form and normalized content of the description on each computed view. */
  viewDescriptions: Record<string, LikeC4ModelString | null>;
  /** Pinned ModelBuilder's specification, including unused kinds and palette. */
  specification: {
    elements: Record<string, { notation?: string; style?: LikeC4ModelStyle }>;
    relationships: Record<string, { notation?: string; style?: LikeC4ModelStyle }>;
    customColors: Record<string, { elements: { fill: string }; relationships: { labelBg: string } }>;
    tags: Record<string, { color: string }>;
  };
  /** The computed deployment model. */
  deployments: LikeC4DeploymentModel;
}

/** Project configuration for {@link buildLikeC4Model}, as in `likec4.config.json`. */
export interface LikeC4ProjectOptions {
  /** LikeC4's `implicitViews` setting: generate a view for every element without one. */
  implicitViews?: boolean;
  /**
   * LikeC4's `inferTechnologyFromIcon` setting (default `true`): an element
   * without a technology takes one derived from its icon.  It reaches the
   * model builder through `MergedSpecification` (LS:3486).
   */
  inferTechnologyFromIcon?: boolean;
}

/** Project name used when {@link LikeC4ProjectOptions} are given. */
const PROJECT = 'test';

const WORKSPACE = 'file:///test/workspace';
const SOURCES = '/test/workspace/src/';

/**
 * LikeC4 language services with `files` loaded and built, validation included.
 * Each name of `projects` is a top-level folder of `files` registered as a
 * project of that name (as a `likec4.config.json` in it would), so that its
 * files form that project and can `import` from the others.
 */
interface ConfiguredProjectFixture {
  readonly root: string;
  readonly config: LikeC4ProjectConfigInput;
  readonly members?: readonly string[];
}

async function buildWorkspace(
  files: Record<string, string>,
  project?: LikeC4ProjectOptions,
  projects: readonly string[] = [],
  configuredProjects: readonly ConfiguredProjectFixture[] = [],
) {
  const services = createLanguageServices({ ...NoFileSystem, ...NoLikeC4ManualLayouts }).likec4;
  const folder = { name: 'test', uri: WORKSPACE };
  services.shared.workspace.WorkspaceManager.initialize({
    capabilities: {},
    processId: null,
    rootUri: folder.uri,
    workspaceFolders: [folder],
  });
  await services.shared.workspace.WorkspaceManager.initializeWorkspace([folder]);
  if (project) {
    await services.shared.workspace.ProjectsManager.registerProject({
      config: { name: PROJECT, ...project },
      folderUri: URI.parse(WORKSPACE),
    });
  }
  for (const name of projects) {
    await services.shared.workspace.ProjectsManager.registerProject({
      config: { name },
      folderUri: URI.parse(`${WORKSPACE}/src/${name}`),
    });
  }
  const configured = [];
  for (const fixture of configuredProjects) {
    const { id } = await services.shared.workspace.ProjectsManager.registerProject({
      config: fixture.config,
      folderUri: URI.parse(`${WORKSPACE}/src/${fixture.root}`),
    });
    configured.push({ id, members: fixture.members });
  }

  const documents = Object.entries(files).map(([name, text]) => {
    const document = services.shared.workspace.LangiumDocumentFactory.fromString(
      text,
      URI.from({ scheme: 'file', path: `${SOURCES}${name}` }),
    );
    services.shared.workspace.LangiumDocuments.addDocument(document);
    return document;
  });
  await services.shared.workspace.DocumentBuilder.build(documents, { validation: true });
  return { services, documents, configured };
}

/**
 * Build the LikeC4 model of `files` (file name → source).  File names are
 * resolved below one workspace folder, so they order exactly as LikeC4 orders
 * documents of a project.  With `project`, the folder is registered as a
 * project with that configuration (as a `likec4.config.json` would);
 * without it, the files form LikeC4's default project.
 */
export async function buildLikeC4Model(
  files: Record<string, string>,
  project?: LikeC4ProjectOptions,
): Promise<LikeC4ModelResult> {
  const { services, documents } = await buildWorkspace(files, project);
  const format = (onlyErrors: boolean): string[] =>
    documents.flatMap((d) =>
      (d.diagnostics ?? [])
        .filter((x) => !onlyErrors || x.severity === 1)
        .map((x) => `${d.uri.path.slice(SOURCES.length)}:${x.range.start.line + 1}: ${x.message}`),
    );
  const diagnostics = format(false);
  const errors = format(true);
  const model = project
    ? await services.likec4.ModelBuilder.computeModel(PROJECT as Parameters<typeof services.likec4.ModelBuilder.computeModel>[0])
    : await services.likec4.ModelBuilder.computeModel();
  const elements = (model?.$data?.elements ?? {}) as unknown as Record<string, LikeC4ModelElement>;
  const relations = Object.values(model?.$data?.relations ?? {}) as unknown as LikeC4ModelRelation[];
  const views: LikeC4ModelResult['views'] = {};
  const viewDescriptions: LikeC4ModelResult['viewDescriptions'] = {};
  for (const view of model?.views() ?? []) {
    views[view.id] = { title: view.title, folder: view.folder.path };
    viewDescriptions[view.id] = view.description.$source;
  }
  const deployments: LikeC4DeploymentModel = {
    elements: (model?.$data?.deployments?.elements ?? {}) as unknown as Record<string, LikeC4DeploymentElement>,
    relations: Object.values(model?.$data?.deployments?.relations ?? {}) as unknown as LikeC4DeploymentRelation[],
    specification: (model?.$data?.specification?.deployments ?? {}) as unknown as Record<string, LikeC4DeploymentKind>,
    getters: {},
    effectiveStyles: {},
    relationGetters: {},
  };
  if (model) {
    for (const id of Object.keys(deployments.elements)) {
      const element = model.deployment.element(id);
      deployments.getters[id] = getterValues(element as unknown as DeploymentGetterSource);
      deployments.effectiveStyles[id] = element.style;
    }
    for (const relation of model.deployment.relationships()) {
      deployments.relationGetters[relation.id] = getterValues(relation as unknown as DeploymentGetterSource);
    }
  }
  const specification = model?.$data.specification as LikeC4ModelResult['specification'] | undefined;
  return {
    diagnostics, errors, elements, relations, views, viewDescriptions, deployments,
    specification: {
      elements: specification?.elements ?? {},
      relationships: specification?.relationships ?? {},
      customColors: specification?.customColors ?? {},
      tags: specification?.tags ?? {},
    },
  };
}

/** The getters of a LikeC4 deployment node, instance or relation model that {@link getterValues} reads. */
interface DeploymentGetterSource {
  title: string | null;
  summary: { $source: LikeC4ModelString | null };
  description: { $source: LikeC4ModelString | null };
  technology: string | null;
  tags: readonly string[];
  links: ReadonlyArray<{ url: string; title?: string }>;
  metadata: Record<string, string | string[]>;
}

/** Snapshot the getter values of one deployment model object. */
function getterValues(source: DeploymentGetterSource): LikeC4DeploymentGetters {
  return {
    title: source.title ?? undefined,
    summary: plainText(source.summary.$source ?? undefined),
    description: plainText(source.description.$source ?? undefined),
    technology: source.technology ?? undefined,
    tags: source.tags,
    links: source.links,
    metadata: source.metadata,
  };
}

/**
 * What `likec4 validate` of LikeC4 1.60.0 reports for `files`, in process:
 * an empty array means the command would exit with 0.
 *
 * The records come from the product's LikeC4 check
 * (`src/validation/likec4-check.ts`, see there for what the command does
 * and how the check follows it): every diagnostic of severity error in a
 * source file, as `<file>:<line>: <message>` (1-based line, as in
 * {@link LikeC4ModelResult.errors}), then an exception while laying out the
 * views, as `Layout validation failed: <message>`.  A view that graphviz fails
 * to lay out is only logged, by the command and by the check; manual layouts
 * are not read, so a layout drift cannot occur.
 *
 * Limits.  The sources are one in-memory workspace folder, so there is one
 * project and no project configuration (`likec4.config.json`, its `include` /
 * `exclude`, multi-project `import` — except as below); `--project` and `--file` are not
 * implemented.  No fixture is known that makes the layout step throw.
 *
 * With `options.projects`, each named top-level folder of `files` is
 * registered as a project, so `import` between them resolves, and the layout
 * of every named project is checked.  This multi-project form has not been
 * compared with the command's output.
 */
export async function validateLikeC4(
  files: Record<string, string>,
  options: { projects?: readonly string[] } = {},
): Promise<string[]> {
  const records = await checkLikeC4(files, { projects: options.projects ?? [] });
  return records.map((r) =>
    r.origin === 'views' ? `Layout validation failed: ${r.message}` : `${r.file}:${r.line}: ${r.message}`,
  );
}

/** Assert that `files` pass `likec4 validate` of LikeC4 1.60.0 — see {@link validateLikeC4}. */
export async function expectValidLikeC4(
  files: Record<string, string>,
  options: {
    projects?: readonly string[];
    configuredProjects?: readonly ConfiguredProjectFixture[];
    expectedViews?: Readonly<Record<string, readonly string[]>>;
    /** One known native model-construction failure, after membership and diagnostics have passed. */
    expectedNativeModelError?: { project: string; message: string };
  } = {},
): Promise<void> {
  if (options.configuredProjects) {
    const { services, documents, configured } = await buildWorkspace(files, undefined, [], options.configuredProjects);
    const workspace = services.shared.workspace;
    const names = Object.keys(files);
    const sourceNames = new Map(documents.map((doc, i) => [doc.uri.toString(), names[i]!]));
    for (const { id, members } of configured) {
      if (members !== undefined) {
        const actual = workspace.LangiumDocuments.projectDocuments(id)
          .map(doc => sourceNames.get(doc.uri.toString()))
          .filter(name => name !== undefined).toArray().sort();
        expect(actual).toEqual([...members].sort());
      }
    }
    const errors = documents.flatMap(doc => (doc.diagnostics ?? [])
      .filter(diagnostic => diagnostic.severity === 1)
      .map(diagnostic => ({ file: sourceNames.get(doc.uri.toString()), message: diagnostic.message })));
    expect(errors).toEqual([]);
    const layoutedViews: Record<string, string[]> = Object.create(null);
    const expectedNativeModelError = options.expectedNativeModelError;
    if (expectedNativeModelError) expect(configured.map(({ id }) => id)).toContain(expectedNativeModelError.project);
    for (const id of workspace.ProjectsManager.all) {
      // The documents are built above. Compute this exact model because the
      // async builder also aliases "default" to a sole configured project.
      if (id === expectedNativeModelError?.project) {
        let thrown: unknown;
        try {
          services.likec4.ModelBuilder.unsafeSyncComputeModel(id);
        } catch (error) {
          thrown = error;
        }
        expect(thrown).toBeInstanceOf(Error);
        expect((thrown as Error).message).toBe(expectedNativeModelError.message);
        continue;
      }
      const model = services.likec4.ModelBuilder.unsafeSyncComputeModel(id);
      const layouts = await Promise.all(Object.values(model.$data.views).map(view =>
        services.likec4.Layouter.layout({ view, styles: model.$styles }),
      ));
      layoutedViews[id] = layouts.map(({ diagram }) => diagram.id).sort();
    }
    if (options.expectedViews) {
      expect(layoutedViews).toEqual(Object.fromEntries(
        Object.entries(options.expectedViews).map(([id, views]) => [id, [...views].sort()]),
      ));
    }
    return;
  }
  expect(await validateLikeC4(files, options)).toEqual([]);
}

/** Effective values of an element as the library reports them. */
export interface EffectiveValues {
  title?: string;
  summary?: string;
  description?: string;
  technology?: string;
  tags?: string[];
  links?: Array<{ url: string; label?: string }>;
  metadata?: MetadataMap;
}

/**
 * Assert that `actual` — the library's effective title, summary,
 * description, technology, tags, links and metadata of `fqn` — equal what
 * LikeC4 computes for `files`, which must build without diagnostics.  Only
 * the API shape is mapped: LikeC4's link `title` is the library's `label`,
 * LikeC4's `null` is an absent value, a `{ md }` / `{ txt }` value is its
 * text.
 */
export async function expectAgreesWithLikeC4(
  files: Record<string, string>,
  fqn: string,
  actual: EffectiveValues,
): Promise<void> {
  const reference = await buildLikeC4Model(files);
  expect(reference.diagnostics).toEqual([]);
  const expected = reference.elements[fqn];
  expect(expected).toBeDefined();
  expectSameValues(actual, expected!);
}

/**
 * Assert that `actual` — the library's effective values of one element —
 * equal `expected`, an element of the LikeC4 model, with the API shape
 * mapped as for {@link expectAgreesWithLikeC4}.
 */
export function expectSameValues(actual: EffectiveValues, expected: LikeC4ModelElement): void {
  expect(actual.title).toBe(expected.title);
  expect(actual.summary).toBe(plainText(expected.summary));
  expect(actual.description).toBe(plainText(expected.description));
  expect(actual.technology).toBe(expected.technology);
  expect(actual.tags).toEqual(expected.tags ?? undefined);
  expect(actual.links).toEqual(
    expected.links?.map((l) => (l.title === undefined ? { url: l.url } : { url: l.url, label: l.title })) ??
      undefined,
  );
  expect(actual.metadata).toEqual(expected.metadata);
  if (expected.metadata) expect(Object.keys(actual.metadata!)).toEqual(Object.keys(expected.metadata));
}

/** A relationship as the library reports it, as far as the comparison reads it. */
export interface ReportedRelationship extends EffectiveValues {
  sourceFqn: string;
  targetFqn: string;
  kind?: string;
  /** Direction: compared with LikeC4's `isBidirectional` (D69) */
  bidirectional: boolean;
  /** Effective style: compared with LikeC4's `line`, `color`, `head`, `tail` before theme defaults (D74) */
  style?: ReportedRelationshipStyle;
}

/** A relationship style as the library reports it: the fields LikeC4's model holds on a relation. */
export interface ReportedRelationshipStyle {
  line?: string;
  color?: string;
  head?: string;
  tail?: string;
}

/**
 * Assert that the library reports the same relationships — endpoints, kind,
 * direction (`bidirectional` against LikeC4's `isBidirectional`), effective
 * style (`line`, `color`, `head`, `tail` before theme defaults), effective title, description, technology, tags, links and metadata — as
 * LikeC4 computes for `files`,
 * which must build without errors.  Warnings are allowed: LikeC4's validator
 * warns about an `extend a -> b` block whose relationship takes its title from
 * the kind's specification, although the model builder applies it.  Relationships are compared as a
 * multiset (the two sides list them in different orders); metadata key order
 * counts.  A relationship without a title has the title '' in LikeC4's
 * model and none in the library's: both compare as ''.
 */
export async function expectRelationshipsAgreeWithLikeC4(
  files: Record<string, string>,
  actual: ReportedRelationship[],
): Promise<void> {
  const reference = await buildLikeC4Model(files);
  expect(reference.errors).toEqual([]);
  const canonical = (r: {
    source: string;
    target: string;
    kind?: string;
    bidirectional: boolean;
    style?: ReportedRelationshipStyle;
    title?: string;
    description?: string;
    technology?: string;
    tags?: readonly string[] | null;
    links?: ReadonlyArray<{ url: string; label?: string }> | null;
    metadata?: MetadataMap;
  }): string =>
    JSON.stringify([
      r.source,
      r.target,
      r.kind ?? null,
      r.bidirectional,
      [r.style?.line ?? null, r.style?.color ?? null, r.style?.head ?? null, r.style?.tail ?? null],
      r.title ?? '',
      r.description ?? null,
      r.technology ?? null,
      r.tags ?? null,
      r.links ?? null,
      r.metadata ?? null,
    ]);
  const expected = reference.relations.map((r) =>
    canonical({
      source: r.source.model,
      target: r.target.model,
      kind: r.kind,
      bidirectional: r.isBidirectional === true,
      style: { line: r.line, color: r.color, head: r.head, tail: r.tail },
      title: r.title,
      description: plainText(r.description),
      technology: r.technology,
      tags: r.tags,
      links: r.links?.map((l) => (l.title === undefined ? { url: l.url } : { url: l.url, label: l.title })),
      metadata: r.metadata,
    }),
  );
  const reported = actual.map((r) => canonical({ ...r, source: r.sourceFqn, target: r.targetFqn }));
  expect(reported.sort()).toEqual(expected.sort());
}

/** Where a linked reference points, as LikeC4's linker resolved it. */
export type LinkedTarget = { model: string } | { deployment: string } | { deployment: string; element: string };

/** One reference of a linked LikeC4 workspace — see {@link linkedReferences}. */
export interface LinkedReference {
  /** `<file>:<line>` of the reference (1-based line). */
  at: string;
  /** `instanceOf` target, `extend <node>` target, or a reference in a deployment view body. */
  role: 'instanceOf' | 'extend' | 'deploymentView';
  /** The reference as written. */
  text: string;
  /** The target LikeC4 resolved it to; `null` when LikeC4 left it unresolved, an ambiguous name included. */
  target: LinkedTarget | null;
}

/** A Langium cross-reference as the linked AST holds it. */
interface LinkedRef {
  ref?: AstNode;
}

/** A `FqnRef` / `StrictFqnRef` of the linked AST: `a.b.c` is `c` with the parent chain `b`, `a`. */
interface FqnRefNode extends AstNode {
  value: LinkedRef;
  parent?: FqnRefNode;
}

/**
 * The references of `files` that LikeC4's linker resolves, with their
 * targets: every `instanceOf` target, every `extend <node>` target and every
 * topmost reference in a deployment view body (include / exclude, relation
 * predicates and style rules alike).  Independent of the library: the
 * targets are what LikeC4's own linker bound
 * (`services.likec4.FqnIndex.resolve`, LS:2917-2921).  A reference to an
 * element through an instance (`prod.api.sub`) reports the instance's
 * deployment id with the element's FQN.  References are listed per file in
 * the order of the source.
 */
export async function linkedReferences(
  files: Record<string, string>,
  project?: LikeC4ProjectOptions,
): Promise<LinkedReference[]> {
  const { services, documents } = await buildWorkspace(files, project);
  const fqnIndex = services.likec4.FqnIndex;
  const fqn = (node: AstNode): string => fqnIndex.resolve(node as Parameters<typeof fqnIndex.resolve>[0]);
  const targetOf = (ref: FqnRefNode): LinkedTarget | null => {
    const resolved = ref.value.ref;
    if (!resolved) return null;
    if (resolved.$type === 'DeploymentNode' || resolved.$type === 'DeployedInstance') {
      return { deployment: fqn(resolved) };
    }
    for (let step = ref.parent; step; step = step.parent) {
      const via = step.value.ref;
      if (via?.$type === 'DeployedInstance') return { deployment: fqn(via), element: fqn(resolved) };
    }
    return { model: fqn(resolved) };
  };
  const result: LinkedReference[] = [];
  const report = (document: LangiumDocument, role: LinkedReference['role'], ref: FqnRefNode, written: AstNode): void => {
    const cst = written.$cstNode!;
    result.push({
      at: `${document.uri.path.slice(SOURCES.length)}:${cst.range.start.line + 1}`,
      role,
      text: cst.text,
      target: targetOf(ref),
    });
  };
  for (const document of documents) {
    for (const node of AstUtils.streamAst(document.parseResult.value)) {
      if (node.$type === 'DeployedInstance') {
        const target = (node as AstNode & { target?: AstNode & { modelElement?: FqnRefNode } }).target;
        if (target?.modelElement) report(document, 'instanceOf', target.modelElement, target);
      } else if (node.$type === 'ExtendDeployment') {
        const ref = (node as AstNode & { deploymentNode?: FqnRefNode }).deploymentNode;
        if (ref) report(document, 'extend', ref, ref);
      } else if (
        node.$type === 'FqnRef' &&
        node.$container?.$type !== 'FqnRef' &&
        AstUtils.getContainerOfType(node, (n): n is AstNode => n.$type === 'DeploymentView')
      ) {
        report(document, 'deploymentView', node as FqnRefNode, node);
      }
    }
  }
  return result;
}

/** A style as the library reports it: opacity as written (`'40%'`). */
export type ReportedStyle = Record<string, string | boolean | undefined>;

/** A deployment node or instance as the library reports it, as far as the comparison reads it. */
export interface ReportedDeploymentElement extends EffectiveValues {
  id: string;
  /** The library's `ElementStyle` (an interface, so typed as an object) */
  style?: object;
}

/** A deployment relationship endpoint as the library reports it. */
export interface ReportedDeploymentEndpoint {
  id: string;
  element?: string;
}

/** A deployment relationship as the library reports it, as far as the comparison reads it. */
export interface ReportedDeploymentRelationship extends Omit<EffectiveValues, 'summary'> {
  source: ReportedDeploymentEndpoint;
  target: ReportedDeploymentEndpoint;
  kind?: string;
  bidirectional?: boolean;
  /** The library's `RelationshipStyle` (an interface, so typed as an object) */
  style?: object;
}

/**
 * The reference for the deployment comparisons: `files` built with
 * `inferTechnologyFromIcon: false` — the library derives no technology from
 * icons (D10) — and without errors.
 */
async function deploymentReference(files: Record<string, string>): Promise<LikeC4ModelResult> {
  const reference = await buildLikeC4Model(files, { inferTechnologyFromIcon: false });
  expect(reference.errors).toEqual([]);
  return reference;
}

/** A computed style in the library's shape: opacity `N` is `'N%'`; no field → absent. */
function reportedStyle(style: LikeC4ModelStyle | undefined): ReportedStyle | undefined {
  const result: ReportedStyle = {};
  for (const [key, value] of Object.entries(style ?? {})) {
    if (value === undefined) continue;
    result[key] = key === 'opacity' && typeof value === 'number' ? `${value}%` : (value as string | boolean);
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/** LikeC4 links in the library's shape (`title` is `label`); none → absent. */
function reportedLinks(
  links: ReadonlyArray<{ url: string; title?: string }> | null | undefined,
): Array<{ url: string; label?: string }> | undefined {
  if (!links || links.length === 0) return undefined;
  return links.map((l) => (l.title === undefined ? { url: l.url } : { url: l.url, label: l.title }));
}

/**
 * Assert a reported node or instance style against LikeC4's computed
 * `$data` style, with the written form of D18: the same fields; `opacity`
 * is a written percent (`'40%'`, `'040%'`, `'150%'`) whose value, clamped
 * to 0…100 as LikeC4 does, is LikeC4's number; `icon` equals LikeC4's for a
 * library icon, `none` and an absolute URL, and for an icon LikeC4 resolves
 * to a file of the project (a relative or root-relative path, an image
 * alias) it is a path or alias as written, not resolved.  The exact written
 * spelling of such values is asserted against the input literals by the
 * tests that write them.
 */
function expectSameStyle(actual: object | undefined, computed: LikeC4ModelStyle | undefined, id: string): void {
  const expected = reportedStyle(computed);
  expect(Object.keys(actual ?? {}).sort(), `${id} style fields`).toEqual(Object.keys(expected ?? {}).sort());
  for (const [key, value] of Object.entries(actual ?? {})) {
    const lc4 = computed![key];
    if (key === 'opacity') {
      expect(value, `${id} style.opacity`).toMatch(/^\d+%$/);
      expect(Math.min(100, Math.max(0, parseFloat(value as string))), `${id} style.opacity`).toBe(lc4);
    } else if (key === 'icon' && typeof lc4 === 'string' && lc4.startsWith('file:')) {
      expect(value, `${id} style.icon`).toMatch(/^(\.{1,2}\/|\/|@)/);
    } else {
      expect(value, `${id} style.${key}`).toBe(lc4);
    }
  }
}

/** Assert one reported deployment node or instance against its expected values; `id` names it in failures. */
function expectSameDeploymentValues(
  actual: ReportedDeploymentElement,
  expected: Omit<ReportedDeploymentElement, 'id' | 'style'> & { style?: LikeC4ModelStyle },
  id: string,
): void {
  expect(actual.title, `${id} title`).toBe(expected.title);
  expect(actual.summary, `${id} summary`).toBe(expected.summary);
  expect(actual.description, `${id} description`).toBe(expected.description);
  expect(actual.technology, `${id} technology`).toBe(expected.technology);
  expect(actual.tags, `${id} tags`).toEqual(expected.tags);
  expect(actual.links, `${id} links`).toEqual(expected.links);
  expect(actual.metadata, `${id} metadata`).toEqual(expected.metadata);
  if (expected.metadata) expect(Object.keys(actual.metadata!), `${id} metadata order`).toEqual(Object.keys(expected.metadata));
  expectSameStyle(actual.style, expected.style, id);
}

/** Getter tags / metadata in the library's shape: none → absent. */
function nonEmpty<T extends object>(value: T): T | undefined {
  return Object.keys(value).length > 0 ? value : undefined;
}

/**
 * Assert that `actual` — every deployment node the library reports for
 * `files` — has exactly the ids of LikeC4's computed nodes, and each node's
 * effective values equal LikeC4's (`files` must build without errors):
 * - title, technology, tags (kind tags appended), links and metadata as the
 *   getters report them;
 * - summary and description per field from the `$data` layer (D2: no
 *   fallback between the two, which the getters add);
 * - style from the `$data` layer (kind style overridden per field by own
 *   style), no theme defaults; opacity and icon in their written form (D18,
 *   see `expectSameStyle`).
 * The reference is built without icon inference (D10).  An empty tag list,
 * link list, metadata map or style compares as absent.
 */
export async function expectDeploymentNodesAgreeWithLikeC4(
  files: Record<string, string>,
  actual: ReportedDeploymentElement[],
): Promise<void> {
  const reference = await deploymentReference(files);
  const nodes = Object.values(reference.deployments.elements).filter((e) => e.element === undefined);
  expect(actual.map((n) => n.id).sort()).toEqual(nodes.map((n) => n.id).sort());
  for (const node of nodes) {
    const getters = reference.deployments.getters[node.id]!;
    expectSameDeploymentValues(
      actual.find((n) => n.id === node.id)!,
      {
        title: getters.title,
        summary: plainText(node.summary),
        description: plainText(node.description),
        technology: getters.technology,
        tags: nonEmpty([...getters.tags]),
        links: reportedLinks(getters.links),
        metadata: nonEmpty(getters.metadata),
        style: node.style,
      },
      node.id,
    );
  }
}

/**
 * Assert that `actual` — every deployment instance the library reports for
 * `files` — has exactly the ids of LikeC4's computed instances, and each
 * instance's effective values equal LikeC4's (`files` must build without
 * errors):
 * - title, technology, tags (own then the element's), links and metadata
 *   (own map, else the element's whole map) as the getters report them;
 * - summary and description per field, own else the element's, from the
 *   `$data` layer (D2: the getters fall back between the two);
 * - technology from a build without icon inference (D10);
 * - style: the element's `$data` style overridden per field by the
 *   instance's; opacity and icon in their written form (D18, see
 *   `expectSameStyle`).
 * An empty tag list, link list, metadata map or style compares as absent.
 */
export async function expectDeploymentInstancesAgreeWithLikeC4(
  files: Record<string, string>,
  actual: ReportedDeploymentElement[],
): Promise<void> {
  const reference = await deploymentReference(files);
  const instances = Object.values(reference.deployments.elements).filter((e) => e.element !== undefined);
  expect(actual.map((i) => i.id).sort()).toEqual(instances.map((i) => i.id).sort());
  for (const instance of instances) {
    const getters = reference.deployments.getters[instance.id]!;
    const element = reference.elements[instance.element!] as LikeC4ModelElement & { style?: LikeC4ModelStyle };
    expect(element, `${instance.id} element ${instance.element}`).toBeDefined();
    expectSameDeploymentValues(
      actual.find((i) => i.id === instance.id)!,
      {
        title: getters.title,
        summary: plainText(instance.summary) ?? plainText(element.summary),
        description: plainText(instance.description) ?? plainText(element.description),
        technology: getters.technology,
        tags: nonEmpty([...getters.tags]),
        links: reportedLinks(getters.links),
        metadata: nonEmpty(getters.metadata),
        style: { ...element.style, ...instance.style },
      },
      instance.id,
    );
  }
}

/**
 * Assert that the library reports the same deployment relationships as
 * LikeC4 computes for `files` (which must build without errors), compared as
 * a multiset: endpoints `{ id, element? }`, kind, bidirectional flag (absent
 * is `false`), and
 * - title and technology as the getters report them (an own `''` title is
 *   no title; an own `''` technology falls back to the kind's);
 * - description, tags (kind tags prepended, line tags over body tags),
 *   links and metadata from the `$data` layer;
 * - style from the `$data` layer's `line`, `color`, `head` and `tail`.
 * An empty tag list, link list, metadata map or style compares as absent.
 */
export async function expectDeploymentRelationshipsAgreeWithLikeC4(
  files: Record<string, string>,
  actual: ReportedDeploymentRelationship[],
): Promise<void> {
  const reference = await deploymentReference(files);
  const endpoint = (e: LikeC4DeploymentEndpoint): ReportedDeploymentEndpoint =>
    e.element === undefined ? { id: e.deployment } : { id: e.deployment, element: e.element };
  const canonical = (r: ReportedDeploymentRelationship): string =>
    JSON.stringify([
      r.source.id,
      r.source.element ?? null,
      r.target.id,
      r.target.element ?? null,
      r.kind ?? null,
      r.bidirectional ?? false,
      r.title ?? null,
      r.description ?? null,
      r.technology ?? null,
      r.tags ?? null,
      r.links ?? null,
      r.metadata ?? null,
      r.metadata ? Object.keys(r.metadata) : null,
      r.style ? Object.entries(r.style).filter(([, v]) => v !== undefined).sort() : null,
    ]);
  const expected = reference.deployments.relations.map((r) => {
    const getters = reference.deployments.relationGetters[r.id]!;
    return canonical({
      source: endpoint(r.source),
      target: endpoint(r.target),
      kind: r.kind,
      bidirectional: r.isBidirectional === true,
      title: getters.title,
      description: plainText(r.description),
      technology: getters.technology,
      tags: r.tags && r.tags.length > 0 ? [...r.tags] : undefined,
      links: reportedLinks(r.links),
      metadata: r.metadata && Object.keys(r.metadata).length > 0 ? r.metadata : undefined,
      style: reportedStyle({ line: r.line, color: r.color, head: r.head, tail: r.tail }),
    });
  });
  expect(actual.map(canonical).sort()).toEqual(expected.sort());
}

// ---------------------------------------------------------------------------
// Views: LikeC4's parsed, computed and linked views, and the comparisons of
// the library's view reads against them.
//
// The `Reported*` interfaces below are the shape the comparisons read from
// the library: the public view read types must stay assignable to them.
// Every expected value is taken from LikeC4 only (its parsed views, computed
// views and linked AST); the library's values are mapped onto LikeC4's
// parsed form, and each INV-4 exception is a separate, labelled branch.
// ---------------------------------------------------------------------------

/** A view of LikeC4's per-document parse (`c4Views`, before `extends` resolution), as far as the tests read it. */
export interface LikeC4ParsedView {
  _type: 'element' | 'dynamic' | 'deployment';
  /** Declared name, or the id LikeC4 generates for an unnamed view */
  id: string;
  /** AST path of the declaration inside its document */
  astPath: string;
  /** Title: the folder prefix added, single line; `null` when none is written and there is no folder */
  title: string | null;
  description: { md: string } | { txt: string } | null;
  tags: string[] | null;
  links: Array<{ url: string; title?: string }> | null;
  viewOf?: string;
  extends?: string;
  /** The `order` LikeC4 applies (LS `parseViewOrder`); absent when none or dropped */
  order?: number;
  /** The view's `routing` property, else the routing of its last `autoLayout` (LS `parseViewRouting`) */
  routing?: string;
  /** Dynamic views: the `variant` property */
  variant?: string;
  /** Block-level styles of the enclosing `views` block first (see {@link ParsedViewEntry.prepended}), then the view's own rules */
  rules: unknown[];
  /** Dynamic views only */
  steps?: unknown[];
}

/** One view of {@link parsedViews}. */
export interface ParsedViewEntry {
  /** File name of the declaration */
  file: string;
  /** The view as LikeC4 parsed it */
  view: LikeC4ParsedView;
  /** The declaration has a name (an unnamed element view gets an id generated by LikeC4) */
  named: boolean;
  /** The folder string of the enclosing `views` block as LikeC4's AST holds it; absent when none or blank */
  folder?: string;
  /**
   * The rules LikeC4 prepends to the view's rules from the enclosing
   * `views { style … }` block, as LikeC4 parses them (element and dynamic
   * views; none for deployment views, LS:6411).
   */
  prepended: unknown[];
}

/** LikeC4's document parser, as far as {@link parsedViews} uses it. */
interface LikeC4DocumentParser {
  parseViewRuleStyleOrGlobalRef(node: AstNode): unknown;
}

/** A `views { … }` block of LikeC4's AST, as far as the view helpers read it. */
interface ViewsBlockNode extends AstNode {
  folder?: string;
  styles: AstNode[];
  views: AstNode[];
}

/**
 * LikeC4's per-document parsed views of `files`, in LikeC4's document
 * order and, within a file, in declaration order: `c4Views` of
 * `services.likec4.ModelParser.parse(doc)` (LS:6850-6855), which come
 * before `extends` resolution and title defaulting (LS:3590-3632).  A view
 * declared without a body is not among them (LikeC4 builds no view from it);
 * neither is a view LikeC4 drops while parsing.
 */
export async function parsedViews(
  files: Record<string, string>, project?: LikeC4ProjectOptions, configuredProjects?: readonly ConfiguredProjectFixture[],
): Promise<ParsedViewEntry[]> {
  const { services, documents } = await buildWorkspace(files, project, undefined, configuredProjects);
  const modelParser = services.likec4.ModelParser as unknown as {
    parse(doc: LangiumDocument): { c4Views: LikeC4ParsedView[] };
    forDocument(doc: LangiumDocument): LikeC4DocumentParser;
  };
  const locator = services.workspace.AstNodeLocator;
  const result: ParsedViewEntry[] = [];
  for (const document of documents) {
    const parser = modelParser.forDocument(document);
    const root = document.parseResult.value;
    for (const view of modelParser.parse(document).c4Views) {
      const node = locator.getAstNode(root, view.astPath);
      const block = node && AstUtils.getContainerOfType(node, (n): n is ViewsBlockNode => n.$type === 'ModelViews');
      const folder = block?.folder && block.folder.trim() !== '' ? block.folder : undefined;
      const prepended =
        view._type === 'deployment' || !block ? [] : block.styles.flatMap((s) => [parser.parseViewRuleStyleOrGlobalRef(s)].flat());
      const named = Boolean((node as (AstNode & { name?: string }) | undefined)?.name);
      result.push({ file: fileName(document), view, named, ...(folder !== undefined && { folder }), prepended });
    }
  }
  return result;
}

/** LikeC4's parsed globals: rules by name, per namespace map (`ParsedAstGlobals`). */
export interface LikeC4ParsedGlobals {
  /** Predicate groups: their `include` / `exclude` rules */
  predicates: Record<string, unknown[]>;
  /** Dynamic predicate groups: their `include` rules */
  dynamicPredicates: Record<string, unknown[]>;
  /** Global styles (one style rule) and style groups (their style rules) */
  styles: Record<string, unknown[]>;
}

/** {@link parsedGlobals}: LikeC4's globals of each document, and of the project. */
export interface ParsedGlobalsResult {
  /** `c4Globals` of each document's parse, in LikeC4's document order */
  documents: Array<{ file: string; globals: LikeC4ParsedGlobals }>;
  /** The project's globals (`globals` of the parsed model: the documents' maps assigned over each other in document order) */
  merged: LikeC4ParsedGlobals;
}

/**
 * LikeC4's parsed globals of `files`: per document, `c4Globals` of
 * `ModelParser.parse(doc)` (LS `GlobalsParser`: within a document the first
 * definition of a predicate name and of a style name is kept, a repeat is
 * logged and skipped, an empty group is not stored); for the project, the
 * `globals` of `ModelBuilder.parseModel()` (LS `MergedSpecification`:
 * `Object.assign` of the documents' maps in document order).
 */
export async function parsedGlobals(files: Record<string, string>): Promise<ParsedGlobalsResult> {
  const { services, documents } = await buildWorkspace(files);
  const modelParser = services.likec4.ModelParser as unknown as {
    parse(doc: LangiumDocument): { c4Globals: LikeC4ParsedGlobals };
  };
  const model = await services.likec4.ModelBuilder.parseModel();
  const merged = (model?.$data as unknown as { globals?: LikeC4ParsedGlobals } | undefined)?.globals ?? {
    predicates: {},
    dynamicPredicates: {},
    styles: {},
  };
  return {
    documents: documents.map((document) => ({ file: fileName(document), globals: modelParser.parse(document).c4Globals })),
    merged,
  };
}

/** The file name of a workspace document, as given to the helpers. */
function fileName(document: LangiumDocument): string {
  return document.uri.path.slice(SOURCES.length);
}

/** An ordered LikeC4 flow tree, with the leaf data from the observed model stage. */
export type LikeC4FlowNode<Leaf> =
  | { type: 'step'; step: Leaf }
  | { type: DynamicViewFlow.SubFlowType | 'series'; title?: string; children: LikeC4FlowNode<Leaf>[] };

type ParsedFlowLeaf = Omit<Step, 'astPath'>;

function projectParsedFlow(step: Step.Any): LikeC4FlowNode<ParsedFlowLeaf> {
  if (stepGuards.isStep(step)) {
    const { astPath: _astPath, ...leaf } = step;
    return { type: 'step', step: leaf };
  }
  switch (step._type) {
    case 'alt':
      return {
        type: 'alt', title: step.title,
        children: step.branches.map((branch) => ({
          type: `alt-${branch._type}`, title: branch.title, children: branch.steps.map(projectParsedFlow),
        })),
      };
    case 'try':
      return {
        type: 'try',
        children: ([['try-block', step.try], ['try-catch', step.catch], ['try-finally', step.finally]] as const)
          .flatMap(([type, part]) => part ? [{ type, title: part.title, children: part.steps.map(projectParsedFlow) }] : []),
      };
    case 'series':
      return { type: 'series', children: step.steps.map(projectParsedFlow) };
    default:
      return { type: step._type, title: step.title, children: step.steps.map(projectParsedFlow) };
  }
}

function projectComputedFlow(
  nodes: readonly DynamicViewFlow.AnyStep[],
  edges: ReadonlyMap<string, UpstreamComputedEdge>,
): LikeC4FlowNode<UpstreamComputedEdge>[] {
  return nodes.map((node) => {
    if (typeof node !== 'string') {
      return { type: node._type, title: node.title, children: projectComputedFlow(node.flow, edges) };
    }
    const edge = edges.get(node);
    if (!edge) throw new Error(`LikeC4 computed flow references missing edge ${node}`);
    return { type: 'step', step: edge };
  });
}

/** Observe both model stages for either display variant. The computed tree uses LikeC4's own flow edge IDs. */
export async function observeDynamicFlow(files: Record<string, string>, id: string) {
  const { services, documents } = await buildWorkspace(files);
  const parsed = documents
    .flatMap((document) => services.likec4.ModelParser.parse(document).c4Views)
    .find((view) => view.id === id);
  if (!parsed || !('steps' in parsed)) throw new Error(`LikeC4 did not parse dynamic view '${id}'`);

  const view = (await services.likec4.ModelBuilder.computeModel())?.findView(id);
  if (!view?.isDynamicView()) throw new Error(`LikeC4 did not compute dynamic view '${id}'`);
  const { edges, flow, variant } = view.$view;
  return {
    variant,
    parsed: parsed.steps.map(projectParsedFlow),
    computed: projectComputedFlow(flow, new Map(edges.map((edge) => [edge.id, edge]))),
    edgeEndpoints: edges.map(({ source, target }) => [source, target] as const),
    diagnostics: documents.flatMap((document) => (document.diagnostics ?? []).map(({ severity, range, message }) => ({
      file: fileName(document),
      severity,
      offset: document.textDocument.offsetAt(range.start),
      end: document.textDocument.offsetAt(range.end),
      message,
    }))),
  };
}

/** One step of a computed dynamic view, taken from its computed edge. */
export interface LikeC4ComputedStep {
  /** LikeC4's positional id: `step-NN`, `step-NN:par.MM`, or a deeper id inside a stage-6 block (`step-NN:opt.MM`, …) */
  id: string;
  /** `NN` of the id */
  step: number;
  /** `MM` when the id is `step-NN:par.MM` */
  parallel?: number;
  source: string;
  target: string;
  /** The edge label: the step's title, else the title LikeC4 takes from the relationship it finds; `null` when none */
  title: string | null;
  description?: LikeC4ModelString;
  technology?: string;
  notes?: LikeC4ModelString;
  /** The step's kind, else the kind of the relationship LikeC4 finds for it */
  kind?: string;
  /**
   * LikeC4's computed backward flag (`dir: 'back'`): the target's actor
   * comes before the source's in the computed actor order — not the parsed
   * direction of the step (`isBackward` of {@link parsedViews})
   */
  backward: boolean;
}

/** LikeC4's parsed step of view `id` at the computed position `sequence`, without positional keys. */
export async function parsedStepAt(files: Record<string, string>, id: string, sequence: { step: number; parallel?: number }): Promise<unknown> {
  const computed = (await computedViews(files))[id]!.steps;
  const index = computed.findIndex((s) => s.step === sequence.step && s.parallel === sequence.parallel);
  expect(index, `LikeC4 computes a step ${JSON.stringify(sequence)} of '${id}'`).not.toBe(-1);
  const flat: Array<Record<string, unknown>> = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node !== 'object' || node === null) return;
    const n = node as Record<string, unknown>;
    let block = false;
    for (const key of ['steps', 'branches']) if (Array.isArray(n[key])) ((block = true), walk(n[key]));
    for (const key of ['try', 'catch', 'finally']) {
      const part = n[key] as { steps?: unknown } | undefined;
      if (part?.steps) ((block = true), walk(part.steps));
    }
    if (!block && typeof n.source === 'string') flat.push(n);
  };
  walk((await parsedViews(files)).find((e) => e.view.id === id)!.view.steps);
  const { astPath: _astPath, ...content } = flat[index]! as Record<string, unknown> & { astPath?: unknown };
  return content;
}

/** A computed LikeC4 view, as far as the tests read it. */
export interface LikeC4ComputedView {
  id: string;
  type: 'element' | 'dynamic' | 'deployment';
  /** Node ids in LikeC4's order */
  nodes: string[];
  /** Edge endpoints in LikeC4's order */
  edges: Array<{ source: string; target: string }>;
  /** The step sequence of a dynamic view (one entry per computed edge, in order); empty for other views */
  steps: LikeC4ComputedStep[];
  /** The layout LikeC4 computes the view with (`autoLayout` of the computed view) */
  autoLayout: { direction: string; rankSep?: number; nodeSep?: number };
  /** The view each node navigates to, for the nodes that have a `navigateTo` */
  navigateTo: Record<string, string>;
  /** What LikeC4 computes for each node that is not a group, by node id (SC-004: node styles after style writes) */
  nodeDetails: Record<string, LikeC4ComputedNodeDetails>;
  /**
   * The computed `@grN` group nodes as a tree, in LikeC4's order: the
   * top-level groups, each with its nested groups.  Group ids depend on
   * the order of entry, so groups are compared by this structure (title,
   * props, enclosing group, members), not by id.
   */
  groups: LikeC4ComputedGroup[];
  /** The rank constraints of an element view (`ranks` of the computed view); empty for other views and when none */
  ranks: Array<{ type: string; nodes: string[] }>;
  /** The display variant of a dynamic view (`diagram` when none is written); absent for other views */
  variant?: string;
  /** The edge routing LikeC4 uses: the view's `routing`, else the last `autoLayout` routing; absent when none */
  routing?: string;
  /** The navigation order LikeC4 keeps for the view; absent when none (or dropped) */
  order?: number;
  /** The computed title: `<folder> / <title or id>` in a folder, else the title; `null` when none */
  title: string | null;
}

/** One computed node that is not a group, as far as the tests read it. */
export interface LikeC4ComputedNodeDetails {
  /** The enclosing node id (an element, a deployment node or a group `@grN`); `null` at the top */
  parent: string | null;
  /** Element kind or deployment node kind */
  kind: string;
  title: string;
  color: string;
  shape: string;
  /** The icon, when LikeC4 computes one */
  icon?: string;
  /** The other style fields (`border`, `opacity`, `size`, `multiple`, …) as LikeC4 computes them */
  style: Record<string, unknown>;
  /** `null` / absent when none */
  notation?: string | null;
}

/** One computed group (`@grN` node) of {@link LikeC4ComputedView.groups}. */
export interface LikeC4ComputedGroup {
  /** The title LikeC4 gives the group (what it computes for an untitled group included) */
  title: string;
  color: string;
  /** `border`, `opacity`, … as LikeC4 computes them */
  style: Record<string, unknown>;
  /** The ids of the nodes that are not groups whose parent is this group, in LikeC4's order */
  members: string[];
  /** The groups whose parent is this group, in LikeC4's order */
  groups: LikeC4ComputedGroup[];
}

/** A computed node, as far as {@link computedViews} reads it. */
interface ComputedNode {
  id: string;
  kind: string;
  parent: string | null;
  title: string;
  color: string;
  shape: string;
  icon?: string | null;
  style: Record<string, unknown>;
  notation?: string | null;
  navigateTo?: string | null;
}

/** The computed group tree of {@link LikeC4ComputedView.groups}: the groups under `parent` (`null`: the top level). */
function computedGroups(nodes: readonly ComputedNode[], parent: string | null): LikeC4ComputedGroup[] {
  return nodes
    .filter((n) => n.kind === '@group' && n.parent === parent)
    .map((group) => ({
      title: group.title,
      color: group.color,
      style: { ...group.style },
      members: nodes.filter((n) => n.kind !== '@group' && n.parent === group.id).map((n) => n.id),
      groups: computedGroups(nodes, group.id),
    }));
}

/** A computed edge, as far as {@link computedViews} reads it. */
interface ComputedEdge {
  id: string;
  source: string;
  target: string;
  label: string | null;
  description?: LikeC4ModelString | null;
  technology?: string | null;
  notes?: LikeC4ModelString | null;
  kind?: string;
  dir?: string;
}

/**
 * The relationship kinds of LikeC4's computed specification of `files`
 * (`$data.specification.relationships`): there the kind's `line`, `color`,
 * `head`, `tail` and `multiple` are held in `style`.
 */
export async function likec4RelationshipKinds(
  files: Record<string, string>,
): Promise<Record<string, { style?: { line?: string; color?: string; head?: string; tail?: string; multiple?: boolean } }>> {
  const { services } = await buildWorkspace(files);
  const model = await services.likec4.ModelBuilder.computeModel();
  return ((model?.$data as unknown as { specification?: { relationships?: object } })?.specification?.relationships ?? {}) as Record<
    string,
    { style?: { line?: string; color?: string; head?: string; tail?: string; multiple?: boolean } }
  >;
}

/**
 * LikeC4's computed views of `files` by id (`model.views()` of
 * `ModelBuilder.computeModel()`), generated views included.  Separate from
 * {@link buildLikeC4Model}, whose `views` keep their `{ title, folder }`
 * shape.
 */
export async function computedViews(
  files: Record<string, string>,
  project?: LikeC4ProjectOptions,
): Promise<Record<string, LikeC4ComputedView>> {
  const { services } = await buildWorkspace(files, project);
  const model = project
    ? await services.likec4.ModelBuilder.computeModel(PROJECT as Parameters<typeof services.likec4.ModelBuilder.computeModel>[0])
    : await services.likec4.ModelBuilder.computeModel();
  const result: Record<string, LikeC4ComputedView> = {};
  for (const view of model?.views() ?? []) {
    const computed = view.$view as unknown as {
      _type: LikeC4ComputedView['type'];
      nodes: readonly ComputedNode[];
      edges: readonly ComputedEdge[];
      autoLayout: LikeC4ComputedView['autoLayout'];
      ranks?: ReadonlyArray<{ type: string; nodes: readonly string[] }>;
      variant?: string;
      routing?: string;
      order?: number;
      title: string | null;
    };
    const steps: LikeC4ComputedStep[] = [];
    if (computed._type === 'dynamic') {
      for (const edge of computed.edges) {
        const match = /^step-(\d+)(?::par\.(\d+))?/.exec(edge.id);
        expect(match, `computed step id ${edge.id}`).not.toBeNull();
        steps.push({
          id: edge.id,
          step: Number(match![1]),
          ...(match![2] !== undefined && { parallel: Number(match![2]) }),
          source: edge.source,
          target: edge.target,
          title: edge.label,
          ...(edge.description != null && { description: edge.description }),
          ...(edge.technology != null && { technology: edge.technology }),
          ...(edge.notes != null && { notes: edge.notes }),
          ...(edge.kind !== undefined && { kind: edge.kind }),
          backward: edge.dir === 'back',
        });
      }
    }
    result[view.id] = {
      id: view.id,
      type: computed._type,
      nodes: computed.nodes.map((n) => n.id),
      edges: computed.edges.map((e) => ({ source: e.source, target: e.target })),
      steps,
      autoLayout: computed.autoLayout,
      navigateTo: Object.fromEntries(computed.nodes.flatMap((n) => (n.navigateTo ? [[n.id, n.navigateTo]] : []))),
      nodeDetails: Object.fromEntries(
        computed.nodes
          .filter((n) => n.kind !== '@group')
          .map((n) => [
            n.id,
            {
              parent: n.parent,
              kind: n.kind,
              title: n.title,
              color: n.color,
              shape: n.shape,
              ...(n.icon != null && { icon: n.icon }),
              style: { ...n.style },
              ...(n.notation !== undefined && { notation: n.notation }),
            },
          ]),
      ),
      groups: computedGroups(computed.nodes, null),
      ranks: (computed.ranks ?? []).map((r) => ({ type: r.type, nodes: [...r.nodes] })),
      ...(computed.variant !== undefined && { variant: computed.variant }),
      ...(computed.routing !== undefined && { routing: computed.routing }),
      ...(computed.order !== undefined && { order: computed.order }),
      title: computed.title ?? null,
    };
  }
  return result;
}

/** The names of the views declared in `files` (named declarations only, with or without a body). */
async function declaredViewNames(files: Record<string, string>): Promise<Set<string>> {
  const { documents } = await buildWorkspace(files);
  const names = new Set<string>();
  for (const document of documents) {
    for (const node of AstUtils.streamAst(document.parseResult.value)) {
      if (node.$type === 'ElementView' || node.$type === 'DynamicView' || node.$type === 'DeploymentView') {
        const name = (node as AstNode & { name?: string }).name;
        if (name) names.add(name);
      }
    }
  }
  return names;
}

/**
 * Assert INV-9: every named view LikeC4 computes for `before` is still among
 * the views it computes for `after`, except `removedId` (the view a
 * `removeView` removes on purpose).  Views LikeC4 generates (an `index`
 * that is not declared, implicit views) and unnamed views are exempt: only
 * computed ids that are declared names of `before` are checked.
 */
export async function expectComputedViewsSurvive(
  before: Record<string, string>,
  after: Record<string, string>,
  removedId?: string,
): Promise<void> {
  const declared = await declaredViewNames(before);
  const was = Object.keys(await computedViews(before)).filter((id) => declared.has(id) && id !== removedId);
  const now = new Set(Object.keys(await computedViews(after)));
  expect(was.filter((id) => !now.has(id)), 'named views LikeC4 no longer computes').toEqual([]);
}

/** Where a linked view reference points: a model element, a deployment target, or a view (`{ view: id }`). */
export type LinkedViewTarget = LinkedTarget | { view: string };

/** The role of one {@link LinkedViewReference}. */
export type LinkedViewReferenceRole =
  /** `view … of <element>` */
  | 'of'
  /** `view … extends <view>` */
  | 'extends'
  /** a topmost element or deployment reference in a view rule (include / exclude, `with`, `where`, style, group, rank targets) */
  | 'rule'
  /** a step endpoint of a dynamic view, inside stage-6 blocks too */
  | 'step'
  /** `navigateTo` in an element predicate's `with { … }` */
  | 'elementWithNavigateTo'
  /** `navigateTo` in a relation predicate's `with { … }` */
  | 'relationWithNavigateTo'
  /** `navigateTo` in a dynamic step body */
  | 'stepNavigateTo'
  /** `navigateTo` in a model relationship body */
  | 'relationshipNavigateTo'
  /** `navigateTo` in a deployment relationship body */
  | 'deploymentRelationshipNavigateTo';

/** One reference of {@link linkedViewReferences}. */
export interface LinkedViewReference {
  /** File the reference is written in */
  file: string;
  /** `<file>:<line>` of the reference (1-based line) */
  at: string;
  /** Name of the view the reference is written in; `null` outside a view or in an unnamed view */
  view: string | null;
  role: LinkedViewReferenceRole;
  /** The reference as written */
  text: string;
  /** The target LikeC4's linker bound it to; `null` when it left the reference unresolved, an ambiguous name included */
  target: LinkedViewTarget | null;
}

/** Where a `navigateTo` property sits: the role of its reference. */
function navigateToRole(node: AstNode): LinkedViewReferenceRole | undefined {
  for (let up = node.$container; up; up = up.$container) {
    switch (up.$type) {
      case 'FqnExprWith':
        return 'elementWithNavigateTo';
      case 'RelationExprWith':
        return 'relationWithNavigateTo';
      case 'Step':
      case 'StepSeries':
        return 'stepNavigateTo';
      case 'DeploymentRelation':
        return 'deploymentRelationshipNavigateTo';
      case 'Relation':
        return 'relationshipNavigateTo';
    }
  }
  return undefined;
}

/** The view declaration `node` is written in, if any. */
function enclosingView(node: AstNode): (AstNode & { name?: string }) | undefined {
  return AstUtils.getContainerOfType(
    node,
    (n): n is AstNode & { name?: string } =>
      n.$type === 'ElementView' || n.$type === 'DynamicView' || n.$type === 'DeploymentView',
  );
}

/**
 * The view references of `files` with the targets LikeC4's linker bound
 * them to: every `of` and `extends` target, every topmost element or
 * deployment reference in a view body (role `rule`, or `step` for a step
 * endpoint), and every `navigateTo` in each of its five places.  Element
 * and deployment targets as in {@link linkedReferences}; a view target is
 * `{ view: <name> }`.  References are listed per file in source order.
 * Independent of the library.
 */
export async function linkedViewReferences(
  files: Record<string, string>,
  project?: LikeC4ProjectOptions,
): Promise<LinkedViewReference[]> {
  const { services, documents } = await buildWorkspace(files, project);
  const fqnIndex = services.likec4.FqnIndex;
  const fqn = (node: AstNode): string => fqnIndex.resolve(node as Parameters<typeof fqnIndex.resolve>[0]);
  const elementTarget = (ref: FqnRefNode): LinkedTarget | null => {
    const resolved = ref.value.ref;
    if (!resolved) return null;
    if (resolved.$type === 'DeploymentNode' || resolved.$type === 'DeployedInstance') return { deployment: fqn(resolved) };
    for (let step = ref.parent; step; step = step.parent) {
      const via = step.value.ref;
      if (via?.$type === 'DeployedInstance') return { deployment: fqn(via), element: fqn(resolved) };
    }
    return { model: fqn(resolved) };
  };
  const viewTarget = (ref: LinkedRef & { $refText?: string }): LinkedViewTarget | null => {
    const name = (ref.ref as (AstNode & { name?: string }) | undefined)?.name;
    return name ? { view: name } : null;
  };
  const result: LinkedViewReference[] = [];
  for (const document of documents) {
    const file = fileName(document);
    // AST order lists a dynamic body's rules before its steps; references are sorted by offset.
    const found: Array<{ offset: number; reference: LinkedViewReference }> = [];
    const report = (written: AstNode, role: LinkedViewReferenceRole, target: LinkedViewTarget | null): void => {
      const cst = written.$cstNode!;
      found.push({ offset: cst.offset, reference: {
        file,
        at: `${file}:${cst.range.start.line + 1}`,
        view: enclosingView(written)?.name ?? null,
        role,
        text: cst.text,
        target,
      } });
    };
    for (const node of AstUtils.streamAst(document.parseResult.value)) {
      switch (node.$type) {
        case 'ElementView': {
          const view = node as AstNode & { viewOf?: AstNode & { modelElement: FqnRefNode }; extends?: AstNode & { view: LinkedRef } };
          if (view.viewOf) report(view.viewOf, 'of', elementTarget(view.viewOf.modelElement));
          if (view.extends) report(view.extends, 'extends', viewTarget(view.extends.view));
          break;
        }
        case 'NavigateToProperty':
        case 'RelationNavigateToProperty': {
          const value = (node as AstNode & { value?: AstNode & { view: LinkedRef } }).value;
          const role = navigateToRole(node);
          if (value && role) report(value, role, viewTarget(value.view));
          break;
        }
        case 'FqnRef': {
          if (node.$container?.$type === 'FqnRef') break;
          const body = AstUtils.getContainerOfType(
            node,
            (n): n is AstNode =>
              n.$type === 'ElementViewBody' || n.$type === 'DynamicViewBody' || n.$type === 'DeploymentViewBody',
          );
          if (!body) break;
          const endpoint = node.$container?.$type === 'ElementRef' && /^(Step|StepSeries)$/.test(node.$container.$container?.$type ?? '');
          report(node, endpoint ? 'step' : 'rule', elementTarget(node as FqnRefNode));
          break;
        }
      }
    }
    result.push(...found.sort((a, b) => a.offset - b.offset).map((f) => f.reference));
  }
  return result;
}

// ----- the catalogue universe: every written cross-reference ---------------

/**
 * The role of one {@link LinkedCatalogueReference}: the FR-001 role enum of
 * lc4m-15.30, the same values the library's reference catalogue uses.
 */
export type CatalogueReferenceRole =
  /** model relationship endpoint, at any nesting level and in `extend` bodies */
  | 'relationship-endpoint'
  /** `extend <element>` target */
  | 'extend-element-target'
  /** `extend a -> b` endpoint */
  | 'extend-relationship-endpoint'
  /** deployment relationship endpoint, a path through an instance included */
  | 'deployment-relationship-endpoint'
  /** `extend <node>` target */
  | 'extend-node-target'
  | 'instance-of'
  | 'view-of'
  | 'view-extends'
  /** include / exclude item of an element, dynamic or deployment view (top level or in a `group`), dynamic `include` */
  | 'predicate-item'
  /** `navigateTo` in any of its five containers */
  | 'navigate-to'
  | 'step-endpoint'
  /** target of a view style rule, a `views`-block style rule, a global style or a style group's rule */
  | 'style-target'
  | 'rank-target'
  /** any reference at an unmodelled flow place */
  | 'opaque-flow'
  /** any reference in an `import` (references inside `global { }` take the roles of the same places in views) */
  | 'global-or-import'
  /**
   * `global predicate` / `global style` reference to a global definition
   * (reported only with the `globalReferences` option of
   * {@link linkedCatalogueReferences})
   */
  | 'global-reference'
  /** A library icon occurrence, included only when explicitly requested. */
  | 'library-icon';

/** The target of a `global-reference`: the definition's namespace (predicate groups of both kinds, or styles and style groups) and name. */
export interface LinkedGlobalTarget {
  global: { namespace: 'predicate' | 'style'; name: string };
}

/** The target of a {@link LinkedCatalogueReference}. */
export type LinkedCatalogueTarget = LinkedViewTarget | LinkedGlobalTarget | { icon: string };

/** One reference of {@link linkedCatalogueReferences}. */
export interface LinkedCatalogueReference {
  file: string;
  /** Offset of the written reference in its file */
  offset: number;
  /** 1-based line of the written reference */
  line: number;
  role: CatalogueReferenceRole;
  /** The reference as written (a whole dotted chain) */
  text: string;
  /** The target LikeC4's linker bound it to; `null` when it left the reference unresolved, an ambiguous name included */
  target: LinkedCatalogueTarget | null;
  /** Physical declaration selected for a model reference when locations are requested. */
  declaration?: { file: string; offset: number };
  /** Authored native import occurrence used by the first segment. */
  importSite?: { file: string; offset: number };
  /** LikeC4's linked declarations at each written deployment endpoint or strict receiver segment, in order. */
  deploymentPath?: ReadonlyArray<{ file: string; offset: number } | null>;
  /** The reference lies at an unmodelled place (see {@link unmodelledContainer}) */
  unmodelled: boolean;
}

/** Imports remain protected. The linker supplies ordinary roles in recovered flows. */
function unmodelledContainer(node: AstNode): AstNode | undefined {
  for (let up = node.$container; up; up = up.$container) {
    if (up.$type === 'ImportsFromPoject') return up;
  }
  return undefined;
}

/** The role of a topmost `FqnRef` at a modelled place, from its containers. */
function fqnRefRole(node: AstNode): CatalogueReferenceRole {
  const container = node.$container!;
  switch (container.$type) {
    case 'Relation':
      return 'relationship-endpoint';
    case 'ExtendRelation':
      return 'extend-relationship-endpoint';
    case 'DeploymentRelation':
      return 'deployment-relationship-endpoint';
    case 'ElementRef':
      switch (container.$container?.$type) {
        case 'DeployedInstance':
          return 'instance-of';
        case 'ElementView':
          return 'view-of';
        case 'Step':
        case 'StepSeries':
          return 'step-endpoint';
      }
      break;
    case 'FqnRefExpr':
      for (let up = container.$container; up; up = up.$container) {
        switch (up.$type) {
          case 'ViewRuleStyle':
          case 'DeploymentViewRuleStyle':
          case 'GlobalStyle':
            return 'style-target';
          case 'ViewRuleRank':
            return 'rank-target';
          case 'ViewRulePredicate':
          case 'DynamicViewIncludePredicate':
          case 'DeploymentViewRulePredicate':
            return 'predicate-item';
        }
      }
      break;
  }
  throw new Error(`linkedCatalogueReferences: no role for a FqnRef in ${container.$type} (${node.$cstNode?.text})`);
}

/**
 * Every written element, deployment, view and import cross-reference of
 * `files`, resolved or not, with the target LikeC4's linker bound it to —
 * the independent oracle of the library's reference catalogue.  Walks the
 * linked AST (`AstUtils.streamAst`) and reports every topmost `FqnRef` chain,
 * every topmost `StrictFqnRef` chain (`extend <node>`), every topmost
 * `StrictFqnElementRef` chain (`extend <element>`), every view-reference
 * wrapper (`ViewRef`, `DynamicViewRef`, `ElementViewRef`) and every
 * `Imported` name.
 *
 * Targets: an element, deployment node or instance, or an imported element,
 * is `FqnIndex.resolve` of the linked declaration (`{ model }` /
 * `{ deployment }`); a path under an instance is `{ deployment, element }`,
 * as in {@link linkedReferences}; a view is `{ view: <name> }`; `null` when
 * unresolved.  The role is classified from AST container types only, and a
 * reference at an unmodelled place is `opaque-flow` (flow blocks) or
 * `global-or-import` (`import`) whatever its local container; references
 * inside `global { }` are modelled: `predicate-item`, `style-target`,
 * `navigate-to`.
 * An `FqnRef` at a modelled place the classification does not know throws,
 * so a grammar change cannot go unreported.  Text the parser could not
 * recover has no AST node and is not reported.  References are listed per
 * file in source order.  Independent of the library.
 *
 * `options.projects` registers top-level folders as projects, as for
 * {@link validateLikeC4}.  With `options.globalReferences` (off by
 * default), every `global predicate` / `global style` reference — of an
 * element view (at any depth of its groups), a dynamic view or a `views`
 * block — is reported too, with role `global-reference` and the linker's
 * target: a `predicateGroup` for an element view's `global predicate`, a
 * `dynamicPredicateGroup` for a dynamic view's, a `style` or `styleGroup`
 * for `global style` (`null` when none of that type has the name).
 */
export async function linkedCatalogueReferences(
  files: Record<string, string>,
  options: {
    projects?: readonly string[];
    configuredProjects?: readonly ConfiguredProjectFixture[];
    globalReferences?: boolean;
    declarationLocations?: boolean;
    viewDeclarationLocations?: boolean;
    importLocations?: boolean;
    deploymentPathLocations?: boolean;
    strictDeploymentPathLocations?: boolean;
    libraryIconReferences?: boolean;
  } = {},
): Promise<LinkedCatalogueReference[]> {
  const { services, documents } = await buildWorkspace(files, undefined, options.projects, options.configuredProjects);
  return catalogueEntries(services, documents, options).map(
    (entry) => entry.reference,
  );
}

/** Observe one authored deployment relation and the native diagnostics at its file. */
export async function nativeDeploymentRelation(files: Record<string, string>, file: string, offset: number, projects: readonly string[] = []) {
  const { services, documents } = await buildWorkspace(files, undefined, projects);
  const document = documents.find(doc => fileName(doc) === file);
  if (!document) throw new Error(`Missing source '${file}'`);
  const relation = AstUtils.streamAst(document.parseResult.value).find(node => node.$type === 'DeploymentRelation' && node.$cstNode?.offset === offset) as
    (AstNode & { source?: FqnRefNode; target: FqnRefNode }) | undefined;
  if (!relation?.$cstNode) throw new Error(`Missing deployment relationship at '${file}:${offset}'`);
  const links = catalogueEntries(services, [document], { declarationLocations: true, deploymentPathLocations: true });
  const endpoint = (ref: FqnRefNode) => {
    const entry = links.find(link => link.node === ref)?.reference;
    if (!entry || !ref.$cstNode) throw new Error(`Missing written endpoint at '${file}:${offset}'`);
    return { range: { offset: entry.offset, end: ref.$cstNode.end }, text: entry.text, binding: entry.target, declaration: entry.declaration, path: entry.deploymentPath };
  };
  const owner = relation.source ? undefined : relation.$container?.$container;
  const source = relation.source ? endpoint(relation.source) : {
    range: null, text: null, binding: owner ? { deployment: services.likec4.FqnIndex.resolve(owner as Parameters<typeof services.likec4.FqnIndex.resolve>[0]) } : null,
    declaration: owner?.$cstNode && { file: fileName(AstUtils.getDocument(owner)), offset: owner.$cstNode.offset },
  };
  const diagnostics = (document.diagnostics ?? []).filter(diagnostic => diagnostic.severity === 1).map(({ code, data, range }) => ({
    code: code ?? (data as { code?: string } | undefined)?.code,
    offset: document.textDocument.offsetAt(range.start), end: document.textDocument.offsetAt(range.end),
  }));
  return { range: { offset, end: relation.$cstNode.end }, text: relation.$cstNode.text, source, target: endpoint(relation.target), diagnostics };
}

/** The effective deployment declarations of one configured native model. */
export async function nativeDeploymentIds(files: Record<string, string>, projects: readonly string[], project: string): Promise<string[]> {
  const { services } = await buildWorkspace(files, undefined, projects);
  const builder = services.likec4.ModelBuilder;
  const model = builder.unsafeSyncComputeModel(project as Parameters<typeof builder.unsafeSyncComputeModel>[0]);
  return Object.keys(model.$data.deployments?.elements ?? {});
}

/** Logical relationships from the native builder, paired to their parser source sites. */
export async function nativeLogicalProjects(files: Record<string, string>, projects: readonly ConfiguredProjectFixture[]) {
  const { services, configured } = await buildWorkspace(files, undefined, [], projects);
  const { shared } = services;
  const { ModelBuilder, ModelParser } = services.likec4;
  return Object.fromEntries(configured.map(({ id }) => {
    const documents = shared.workspace.LangiumDocuments.projectDocuments(id).toArray();
    const parsed = new Map(documents.flatMap(document => ModelParser.parse(document).c4Relations.map(relation => {
      const node = services.workspace.AstNodeLocator.getAstNode(document.parseResult.value, relation.astPath);
      if (!node?.$cstNode) throw new Error(`Missing native relationship site in ${fileName(document)}`);
      return [relation.id, { file: fileName(document), offset: node.$cstNode.offset }] as const;
    })));
    const model = ModelBuilder.unsafeSyncComputeModel(id);
    const relations = Object.entries(model.$data.relations).map(([id, relation]) => {
      const site = parsed.get(id as Parameters<typeof parsed.get>[0]);
      if (!site) throw new Error(`Missing parser relationship for native relation ${id}`);
      return { ...site, ...relation };
    });
    const bindings = catalogueEntries(services, documents, { declarationLocations: true })
      .map(entry => entry.reference)
      .filter(entry => entry.role === 'extend-relationship-endpoint');
    const warnings = documents.flatMap(document => (document.diagnostics ?? [])
      .filter(diagnostic => diagnostic.severity === 2 && typeof diagnostic.message === 'string' && diagnostic.message.includes('This extend does not match any relation'))
      .map(diagnostic => ({ file: fileName(document), offset: document.textDocument.offsetAt(diagnostic.range.start) })));
    return [id, { files: documents.map(fileName).sort(), relations, bindings, warnings }] as const;
  }));
}

/** The references of {@link linkedCatalogueReferences} of built `documents`, each with its AST node. */
function catalogueEntries(
  services: Awaited<ReturnType<typeof buildWorkspace>>['services'],
  documents: LangiumDocument[],
  options: { globalReferences?: boolean; declarationLocations?: boolean; viewDeclarationLocations?: boolean; importLocations?: boolean; deploymentPathLocations?: boolean; strictDeploymentPathLocations?: boolean; libraryIconReferences?: boolean } = {},
): Array<{ reference: LinkedCatalogueReference; node: AstNode }> {
  const fqnIndex = services.likec4.FqnIndex;
  const fqn = (node: AstNode): string => fqnIndex.resolve(node as Parameters<typeof fqnIndex.resolve>[0]);
  const chainTarget = (resolved: AstNode | undefined, parents: Array<AstNode | undefined>): LinkedTarget | null => {
    if (!resolved) return null;
    // A name an `import` brings in links to its `Imported` node, which leads nowhere when the import does not resolve.
    if (resolved.$type === 'Imported' && !(resolved as AstNode & { imported: LinkedRef }).imported.ref) return null;
    if (resolved.$type === 'DeploymentNode' || resolved.$type === 'DeployedInstance') return { deployment: fqn(resolved) };
    const via = parents.find((p) => p?.$type === 'DeployedInstance');
    return via ? { deployment: fqn(via), element: fqn(resolved) } : { model: fqn(resolved) };
  };
  const fqnChainTarget = (ref: FqnRefNode): LinkedTarget | null => {
    const parents: Array<AstNode | undefined> = [];
    for (let step = ref.parent; step; step = step.parent) parents.push(step.value.ref);
    return chainTarget(ref.value.ref, parents);
  };
  const viewTarget = (ref: LinkedRef): LinkedViewTarget | null => {
    const name = (ref.ref as (AstNode & { name?: string }) | undefined)?.name;
    return name ? { view: name } : null;
  };
  const result: Array<{ reference: LinkedCatalogueReference; node: AstNode }> = [];
  for (const document of documents) {
    const file = fileName(document);
    const found: Array<{ reference: LinkedCatalogueReference; node: AstNode }> = [];
    const report = (
      written: { offset: number; text: string; range: { start: { line: number } } },
      node: AstNode,
      modelledRole: () => CatalogueReferenceRole,
      target: LinkedCatalogueTarget | null,
      linked?: AstNode,
    ): void => {
      const boundary = unmodelledContainer(node);
      const role: CatalogueReferenceRole = !boundary
        ? modelledRole()
        : boundary.$type === 'ImportsFromPoject'
          ? 'global-or-import'
          : 'opaque-flow';
      const declaration = linked?.$type === 'Imported' ? (linked as AstNode & { imported: LinkedRef }).imported.ref : linked;
      const linkedSource = declaration?.$cstNode;
      let first = node as FqnRefNode;
      while (node.$type === 'FqnRef' && first.parent) first = first.parent;
      const imported = options.importLocations && node.$type === 'FqnRef' ? first.value.ref : undefined;
      const importToken = imported?.$type === 'Imported'
        ? (imported as AstNode & { imported: LinkedRef & { $refNode?: CstNode } }).imported.$refNode
        : undefined;
      const importSite = imported && importToken
        ? { file: fileName(AstUtils.getDocument(imported)), offset: importToken.offset } : undefined;
      const deploymentPath: Array<{ file: string; offset: number } | null> = [];
      if ((options.deploymentPathLocations && role === 'deployment-relationship-endpoint' && node.$type === 'FqnRef') ||
          (options.strictDeploymentPathLocations && role === 'extend-node-target' && node.$type === 'StrictFqnRef')) {
        for (let step: FqnRefNode | undefined = node as FqnRefNode; step; step = step.parent) {
          const declaration = step.value.ref;
          const cst = declaration?.$cstNode;
          deploymentPath.unshift(cst && declaration ? { file: fileName(AstUtils.getDocument(declaration)), offset: cst.offset } : null);
        }
      }
      found.push({
        node,
        reference: {
          file,
          offset: written.offset,
          line: written.range.start.line + 1,
          role,
          text: written.text,
          target,
          ...(declaration && linkedSource && { declaration: { file: fileName(AstUtils.getDocument(declaration)), offset: linkedSource.offset } }),
          ...(importSite && { importSite }),
          ...(deploymentPath.length > 0 && { deploymentPath }),
          unmodelled: boundary !== undefined,
        },
      });
    };
    for (const node of AstUtils.streamAst(document.parseResult.value)) {
      switch (node.$type) {
        case 'FqnRef':
          if (node.$container?.$type === 'FqnRef') break;
          report(node.$cstNode!, node, () => fqnRefRole(node), fqnChainTarget(node as FqnRefNode),
            options.declarationLocations ? (node as FqnRefNode).value.ref : undefined);
          break;
        case 'StrictFqnRef':
          if (node.$container?.$type === 'StrictFqnRef') break;
          report(node.$cstNode!, node, () => 'extend-node-target', fqnChainTarget(node as FqnRefNode));
          break;
        case 'StrictFqnElementRef': {
          if (node.$container?.$type === 'StrictFqnElementRef') break;
          const ref = node as AstNode & { el: LinkedRef; parent?: AstNode & { el: LinkedRef } };
          report(node.$cstNode!, node, () => 'extend-element-target', chainTarget(ref.el.ref, []));
          break;
        }
        case 'ViewRef':
        case 'DynamicViewRef':
        case 'ElementViewRef': {
          const role = (): CatalogueReferenceRole => {
            switch (node.$container?.$type) {
              case 'ElementView':
                return 'view-extends';
              case 'NavigateToProperty':
              case 'RelationNavigateToProperty':
                return 'navigate-to';
            }
            throw new Error(`linkedCatalogueReferences: no role for a ${node.$type} in ${node.$container?.$type}`);
          };
          const view = (node as AstNode & { view: LinkedRef }).view;
          report(node.$cstNode!, node, role, viewTarget(view), options.viewDeclarationLocations ? view.ref : undefined);
          break;
        }
        case 'Imported': {
          const imported = (node as AstNode & { imported: LinkedRef & { $refNode?: CstNode } }).imported;
          const target = imported.ref ? { model: fqn(imported.ref) } : null;
          report(imported.$refNode!, node, () => 'global-or-import', target);
          break;
        }
        case 'IconProperty': {
          if (!options.libraryIconReferences) break;
          const icon = (node as AstNode & { libicon?: LinkedRef & { $refNode?: CstNode } }).libicon;
          if (icon?.$refNode) {
            const name = (icon.ref as (AstNode & { name?: string }) | undefined)?.name;
            report(icon.$refNode, node, () => 'library-icon', name ? { icon: name } : null,
              options.declarationLocations ? icon.ref : undefined);
          }
          break;
        }
        case 'ViewRuleGlobalPredicateRef':
        case 'DynamicViewGlobalPredicateRef':
        case 'ViewRuleGlobalStyle': {
          if (!options.globalReferences) break;
          const isStyle = node.$type === 'ViewRuleGlobalStyle';
          const ref = (node as AstNode & { predicate?: LinkedRef & { $refNode?: CstNode }; style?: LinkedRef & { $refNode?: CstNode } })[
            isStyle ? 'style' : 'predicate'
          ]!;
          const name = (ref.ref as (AstNode & { name?: string }) | undefined)?.name;
          const target: LinkedGlobalTarget | null = name ? { global: { namespace: isStyle ? 'style' : 'predicate', name } } : null;
          report(ref.$refNode!, node, () => 'global-reference', target);
          break;
        }
      }
    }
    result.push(...found.sort((a, b) => a.reference.offset - b.reference.offset));
  }
  return result;
}

/** The kind type of a {@link LinkedKindReference}: `shared` names element and deployment node kinds at once. */
export type LinkedKindType = 'element' | 'deploymentNode' | 'shared' | 'relationship' | 'tag';

/**
 * The FR-002 place of a {@link LinkedKindReference}: the construct, and
 * where it is written.
 * - `declaration`: the kind token of an element (`element`) or deployment
 *   node (`deploymentNode`) declaration;
 * - `connector`: `-[k]->`, `-[k]<->` or `.k` of a `model-relationship`,
 *   `deployment-relationship`, `extend-relationship`, dynamic `step`, or a
 *   relation `predicate`;
 * - `tags`: a tags list of an `element`, `relationship`, `deploymentNode`,
 *   `instance`, `deployment-relationship`, `view`, `extend` block or
 *   `kind-default`;
 * - an expression (`element.kind`, `element.tag`, `where-kind`, `where-tag`,
 *   `relation-where-kind`, `relation-where-tag`, `participant-kind`,
 *   `participant-tag`) in a `predicate`, `style-target` or `rank-target`.
 */
export type LinkedKindPlace =
  | { construct: 'declaration'; context: 'element' | 'deploymentNode' }
  | {
      construct: 'connector';
      context: 'model-relationship' | 'deployment-relationship' | 'extend-relationship' | 'step' | 'predicate';
    }
  | {
      construct: 'tags';
      context:
        | 'element'
        | 'relationship'
        | 'deploymentNode'
        | 'instance'
        | 'deployment-relationship'
        | 'view'
        | 'extend'
        | 'kind-default';
    }
  | { construct: KindExpressionConstruct; context: 'predicate' | 'style-target' | 'rank-target' };

/** The expression constructs of {@link LinkedKindPlace}. */
export type KindExpressionConstruct =
  | 'element.kind'
  | 'element.tag'
  | 'where-kind'
  | 'where-tag'
  | 'relation-where-kind'
  | 'relation-where-tag'
  | 'participant-kind'
  | 'participant-tag';

/** One reference of {@link linkedKindReferences}. */
export interface LinkedKindReference {
  file: string;
  /** Offset of the written name (`#t` for a tag) in its file */
  offset: number;
  /** 1-based line */
  line: number;
  /** The name as written (`#t` for a tag) */
  text: string;
  kindType: LinkedKindType;
  /** The declared name LikeC4's linker bound it to; `null` when unresolved */
  target: string | null;
  declaration?: { file: string; offset: number };
  place: LinkedKindPlace;
  /**
   * The view type the place is written in: `views` for a style rule of a
   * `views` block, `global` inside a `global` block, `null` outside views.
   */
  viewType: 'element' | 'dynamic' | 'deployment' | 'views' | 'global' | null;
  /** Written in a negated form: `!=`, `!==`, `is not`, or inside a `not (…)` condition */
  negated: boolean;
  /** The reference lies at an unmodelled place (the boundary of {@link linkedCatalogueReferences}) */
  unmodelled: boolean;
}

/** Reference types of the LikeC4 grammar that name a kind or a tag, with their kind type. */
const KIND_REFERENCE_TYPES: Readonly<Record<string, LinkedKindType>> = {
  ElementKind: 'element',
  DeploymentNodeKind: 'deploymentNode',
  DeploymentNodeOrElementKind: 'shared',
  RelationshipKind: 'relationship',
  Tag: 'tag',
};

const EXPRESSION_CONSTRUCTS: Readonly<Record<string, KindExpressionConstruct>> = {
  ElementKindExpression: 'element.kind',
  ElementTagExpression: 'element.tag',
  WhereElementKind: 'where-kind',
  WhereElementTag: 'where-tag',
  WhereRelationKind: 'relation-where-kind',
  WhereRelationTag: 'relation-where-tag',
  WhereRelationParticipantKind: 'participant-kind',
  WhereRelationParticipantTag: 'participant-tag',
};

const CONNECTOR_CONTEXTS: Readonly<Record<string, Extract<LinkedKindPlace, { construct: 'connector' }>['context']>> = {
  Relation: 'model-relationship',
  DeploymentRelation: 'deployment-relationship',
  ExtendRelation: 'extend-relationship',
  Step: 'step',
  StepSeries: 'step',
  OutgoingRelationExpr: 'predicate',
};

const TAGS_CONTEXTS: Readonly<Record<string, Extract<LinkedKindPlace, { construct: 'tags' }>['context']>> = {
  Element: 'element',
  Relation: 'relationship',
  DeploymentNode: 'deploymentNode',
  DeployedInstance: 'instance',
  DeploymentRelation: 'deployment-relationship',
  ElementView: 'view',
  DynamicView: 'view',
  DeploymentView: 'view',
  ExtendElement: 'extend',
  ExtendRelation: 'extend',
  ExtendDeployment: 'extend',
  SpecificationElementKind: 'kind-default',
  SpecificationDeploymentNodeKind: 'kind-default',
  SpecificationRelationshipKind: 'kind-default',
};

/** The view type `node` is written in — see {@link LinkedKindReference.viewType}. */
function kindViewType(node: AstNode): LinkedKindReference['viewType'] {
  for (let up: AstNode | undefined = node; up; up = up.$container) {
    switch (up.$type) {
      case 'ElementView':
        return 'element';
      case 'DynamicView':
        return 'dynamic';
      case 'DeploymentView':
        return 'deployment';
      case 'Globals':
        return 'global';
      case 'ModelViews':
        return 'views';
    }
  }
  return null;
}

/** The FR-002 place of a kind or tag reference held by `holder` (the node owning the reference property). */
function kindPlace(holder: AstNode): LinkedKindPlace {
  const fail = (): never => {
    throw new Error(`linkedKindReferences: no place for a reference in ${holder.$type} (${holder.$cstNode?.text})`);
  };
  // A tag reference sits in a `TagRef`; a dot connector `.k` in a `RelationKindDotRef`.
  const owner = holder.$type === 'TagRef' || holder.$type === 'RelationKindDotRef' ? holder.$container! : holder;
  if (owner.$type === 'Element' && holder === owner) return { construct: 'declaration', context: 'element' };
  if (owner.$type === 'DeploymentNode' && holder === owner) return { construct: 'declaration', context: 'deploymentNode' };
  const connector = CONNECTOR_CONTEXTS[owner.$type];
  if (connector) return { construct: 'connector', context: connector };
  if (owner.$type === 'Tags') {
    // `Tags` lists chain through `prev`, sit in a body or directly in their owner.
    for (let up = owner.$container; up; up = up.$container) {
      const context = TAGS_CONTEXTS[up.$type];
      if (context) return { construct: 'tags', context };
    }
    return fail();
  }
  const construct = EXPRESSION_CONSTRUCTS[owner.$type];
  if (!construct) return fail();
  for (let up = owner.$container; up; up = up.$container) {
    switch (up.$type) {
      case 'ViewRuleStyle':
      case 'DeploymentViewRuleStyle':
      case 'GlobalStyle':
        return { construct, context: 'style-target' };
      case 'ViewRuleRank':
        return { construct, context: 'rank-target' };
      case 'ViewRulePredicate':
      case 'DynamicViewIncludePredicate':
      case 'DeploymentViewRulePredicate':
        return { construct, context: 'predicate' };
    }
  }
  return fail();
}

/** Whether the expression owning a kind or tag reference is written negated (operator, or an enclosing `not`). */
function kindNegated(holder: AstNode): boolean {
  const owner = holder.$type === 'TagRef' ? holder.$container! : holder;
  const expression = owner as AstNode & { isEqual?: boolean; operator?: string; not?: boolean };
  // LikeC4 `parseEquals`: an operator starting with `!=` (`!=`, `!==`) is not-equal, one starting
  // with `=` is equal, otherwise (`is` / `is not`) the `not` flag decides.
  if (expression.isEqual === false || expression.operator?.startsWith('!=')) return true;
  if (!expression.operator?.startsWith('=') && expression.not === true) return true;
  return AstUtils.getContainerOfType(
    owner,
    (n): n is AstNode => n.$type === 'WhereElementNegation' || n.$type === 'WhereRelationNegation',
  ) !== undefined;
}

/**
 * Every linked reference of `files` to an element kind, deployment node kind,
 * the union of both (`where … kind is`, participant kind conditions),
 * relationship kind or tag, resolved or not — the FR-002 places as LikeC4's
 * linker sees them.  Found generically: every Langium cross-reference whose
 * reference type (`AstReflection.getReferenceType`) is `ElementKind`,
 * `DeploymentNodeKind`, `DeploymentNodeOrElementKind`, `RelationshipKind` or
 * `Tag`; a reference of those types at a place the classification does not
 * know throws.  Each carries its place, view type, negation and the
 * unmodelled flag of {@link linkedCatalogueReferences}.  Text inside string
 * and markdown values is never a reference.  Listed per file in source
 * order.  Independent of the library.
 */
export async function linkedKindReferences(
  files: Record<string, string>,
  options: { projects?: readonly string[]; configuredProjects?: readonly ConfiguredProjectFixture[]; declarationLocations?: boolean } = {},
): Promise<LinkedKindReference[]> {
  const { services, documents } = await buildWorkspace(files, undefined, options.projects, options.configuredProjects);
  const reflection = services.shared.AstReflection;
  const result: LinkedKindReference[] = [];
  for (const document of documents) {
    const file = fileName(document);
    const found: LinkedKindReference[] = [];
    for (const node of AstUtils.streamAst(document.parseResult.value)) {
      for (const info of AstUtils.streamReferences(node)) {
        const kindType = KIND_REFERENCE_TYPES[reflection.getReferenceType(info)];
        if (!kindType) continue;
        const written = info.reference.$refNode!;
        // A kind reference names one kind; langium 4 types a reference as single or multi.
        if (!isReference(info.reference)) throw new Error(`kind reference at ${file}:${written.offset} is not a single reference`);
        const target = info.reference.ref as (AstNode & { name?: string }) | undefined;
        const declaration = options.declarationLocations ? target?.$cstNode : undefined;
        found.push({
          file,
          offset: written.offset,
          line: written.range.start.line + 1,
          text: written.text,
          kindType,
          target: target?.name ?? null,
          ...(declaration && target && { declaration: { file: fileName(AstUtils.getDocument(target)), offset: declaration.offset } }),
          place: kindPlace(info.container),
          viewType: kindViewType(info.container),
          negated: kindNegated(info.container),
          unmodelled: unmodelledContainer(info.container) !== undefined,
        });
      }
    }
    result.push(...found.sort((a, b) => a.offset - b.offset));
  }
  return result;
}

/** Inputs with ambiguous, read-only or uncertain palette sites. Columns are one-based. */
export const paletteDeclaration = 'specification { color brand #abc }\n';
const paletteConfig = { 'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}' };
const paletteView = 'views { view v { style * { color brand } } }\n';
const paletteGlobal = 'global { style hero * { iconColor brand } }\n';
const otherProject = { 'app/likec4.config.json': '{"name":"app"}', 'other/likec4.config.json': '{"name":"other"}' };
const declared = { construct: 'color-declaration', line: 1, column: 23 };
export const paletteViews = `views {}
views {
  style * { color brand }
  view named { include * style * { iconColor brand } }
  view { include * style * { color brand } }
}
`;
export const paletteViewsAfter = `views {}
views {
  style * { }
  view named { include * style * { } }
  view { include * style * { } }
}
`;
export const paletteViewCascade = [
  { file: 'v.c4', line: 3, column: 19, role: 'color-reference', viewsBlock: { file: 'v.c4', index: 1 } },
  { file: 'v.c4', line: 4, column: 46, role: 'icon-color-reference', view: 'named' },
  { file: 'v.c4', line: 5, column: 36, role: 'color-reference' },
];

/** Read only the documented position records, independent of the refusal's explanation. */
export function expectPalettePlaceDetails(detail: string, places: readonly object[]) {
  const records = /(?:\[([^\]]+)\] )?([\w-]+) at ([^\s,]+):(\d+):(\d+)(?: \(([^)]+)\))?/g;
  const actual = Array.from(detail.matchAll(records), ([, project, construct, file, line, column, context]) => {
    const position = { file, line: Number(line), column: Number(column), construct, ...(project && { project }) };
    if (!context) return position;
    const [type, name] = context.split(' ');
    if (type === 'view') return { ...position, view: name };
    if (type === 'views') {
      const [source, index] = name!.split('#');
      return { ...position, viewsBlock: { file: source, index: Number(index) } };
    }
    return { ...position, global: { type, name } };
  });
  expect(actual).toEqual(places);
}

export const paletteNameCases = [
  { label: 'mixed views', configs: paletteConfig, files: { 'app/a.c4': paletteDeclaration, 'shared/v.c4': paletteViews },
    places: [
      { file: 'shared/v.c4', line: 3, column: 19, construct: 'color-reference', viewsBlock: { file: 'shared/v.c4', index: 1 } },
      { file: 'shared/v.c4', line: 4, column: 46, construct: 'icon-color-reference', view: 'named' },
      { file: 'shared/v.c4', line: 5, column: 36, construct: 'color-reference' },
    ] },
  { label: 'missing', files: { 'a.c4': 'specification {}' }, places: [] },
  { label: 'duplicate', files: { 'a.c4': paletteDeclaration, 'b.c4': paletteDeclaration },
    places: [{ ...declared, file: 'a.c4' }, { ...declared, file: 'b.c4' }] },
  { label: 'shared declaration', configs: paletteConfig, files: { 'app/a.c4': 'model {}', 'shared/b.c4': paletteDeclaration },
    places: [{ ...declared, file: 'shared/b.c4' }] },
  { label: 'shared uses', configs: paletteConfig, files: { 'app/a.c4': paletteDeclaration, 'shared/b.c4': paletteView + paletteGlobal },
    places: [
      { file: 'shared/b.c4', line: 1, column: 34, construct: 'color-reference', view: 'v' },
      { file: 'shared/b.c4', line: 2, column: 35, construct: 'icon-color-reference', global: { type: 'style', name: 'hero' } },
    ] },
  { label: 'other project', configs: otherProject, files: { 'app/a.c4': paletteDeclaration, 'other/o.c4': paletteView },
    places: [{ file: 'other/o.c4', line: 1, column: 34, construct: 'color-reference', view: 'v', project: 'other' }] },
  { label: 'import', files: { 'a.c4': paletteDeclaration, 'b.c4': "import brand, branded from 'p'\n" },
    places: [{ file: 'b.c4', line: 1, column: 8, construct: 'import-item' }] },
  { label: 'unrecovered', files: { 'a.c4': paletteDeclaration, 'b.c4': 'model {\n  a -> -> brand\n}\n' },
    places: [{ file: 'b.c4', line: 2, column: 11, construct: 'unrecovered' }] },
] as const;

export const paletteNewNameCases = [
  { newName: 'two words', extra: '', places: [] },
  { newName: 'blue', extra: '', places: [] },
  { newName: 'constructor', extra: '', places: [] },
  { newName: 'brand', extra: '', places: [{ ...declared, file: 'a.c4' }] },
  { newName: 'taken', extra: 'specification { color taken #123 }', places: [{ ...declared, file: 'b.c4' }] },
  { newName: 'free', extra: 'views { view v { style * { color free } } }\nviews { style * { color free } }\nglobal { style hero * { iconColor free } }',
    places: [
      { file: 'b.c4', line: 1, column: 34, construct: 'color-reference', view: 'v' },
      { file: 'b.c4', line: 2, column: 25, construct: 'color-reference', viewsBlock: { file: 'b.c4', index: 1 } },
      { file: 'b.c4', line: 3, column: 35, construct: 'icon-color-reference', global: { type: 'style', name: 'hero' } },
    ] },
  { newName: 'imported', extra: "import imported, importedLong from 'p'\n",
    places: [{ file: 'b.c4', line: 1, column: 8, construct: 'import-item' }] },
  { newName: 'lost', extra: 'model {\n  a -> -> lost\n}\n',
    places: [{ file: 'b.c4', line: 2, column: 11, construct: 'unrecovered' }] },
] as const;

/** Color sites shared by the rename, replacement and cascade examples. */
export function paletteSources(token: string, declaration: string) {
  return {
    's.c4': `specification {
  color accent #456
  tag core { color ${token} }
  element service { style { color ${token} iconColor ${token} } }
  relationship calls { color ${token} line dashed }
  deploymentNode host { style { color ${token} iconColor ${token} } }
${declaration}}
`,
    'm.c4': `model {
  a = service 'dashed' {
    description '''
      **dashed**
    '''
    style { color ${token}; color ${token}; iconColor ${token} }
  }
  b = service { style { color blue } } // dashed
  a -[calls]-> b { style { color ${token} } }
  extend a { -> b 'nested' { style { color ${token} } } }
}
deployment {
  host prod {
    style { color ${token} iconColor ${token} }
    one = instanceOf a { style { color ${token} iconColor ${token} } }
    host two
    one -> two { style { color ${token} } }
  }
  extend prod { two -> one { style { color ${token} } } }
}
`,
    'v.c4': `views {
  style a { color ${token} iconColor ${token} }
  view landscape {
    include a with { color ${token} iconColor ${token} }
    include a -> b with { color ${token} }
    group 'Services' {
      color ${token}
      include b
    }
    style b { color ${token} iconColor ${token} }
  }
  dynamic view flowView {
    a -> b 'Step' { color ${token} }
    loop {
      a -> b 'Loop' { color ${token} }
    }
  }
  deployment view placement {
    include prod
    style prod { color ${token} iconColor ${token} }
  }
}
`,
    'g.c4': `global {
  predicateGroup hostFilter {
    include a with { color ${token} iconColor ${token} }
  }
  style highlighted a { color ${token} iconColor ${token} }
  styleGroup contained {
    style b { color ${token} iconColor ${token} }
  }
}
`,
  };
}

interface LinkedColor {
  file: string;
  offset: number;
  text: string;
  customColor?: { file: string; offset: number; end: number } | null;
  themeColor?: string;
}

/** Observe LikeC4's actual color grammar branch and linked declaration at each token. */
export async function linkedColorReferences(files: Record<string, string>): Promise<LinkedColor[]> {
  const { documents } = await buildWorkspace(files);
  const colors: LinkedColor[] = [];
  for (const document of documents) {
    const file = fileName(document);
    for (const node of AstUtils.streamAst(document.parseResult.value)) {
      if (!['ColorProperty', 'IconColorProperty', 'SpecificationTag'].includes(node.$type)) continue;
      const { customColor, themeColor } = node as AstNode & { customColor?: Reference<AstNode>; themeColor?: string };
      if (customColor) {
        const token = customColor.$refNode!;
        const target = customColor.ref;
        const range = target?.$cstNode;
        colors.push({ file, offset: token.offset, text: token.text, customColor: target && range
          ? { file: fileName(AstUtils.getDocument(target)), offset: range.offset, end: range.end } : null });
      } else if (themeColor) {
        const token = GrammarUtils.findNodeForProperty(node.$cstNode, 'themeColor')!;
        colors.push({ file, offset: token.offset, text: token.text, themeColor });
      }
    }
  }
  return colors.sort((a, b) => a.file.localeCompare(b.file) || a.offset - b.offset);
}

// ----- styles, warnings, the accepted-write bundle and σ images ------------

/**
 * An element style as the library reports it: the `StyleProperty` keys of
 * LikeC4's grammar, values as written (D18) — opacity `'40%'`, `multiple` a
 * boolean.
 */
export interface ReportedElementStyle {
  shape?: string;
  color?: string;
  icon?: string;
  opacity?: string;
  border?: string;
  multiple?: boolean;
  size?: string;
  sizing?: 'auto' | 'fixed';
  padding?: string;
  textSize?: string;
  iconPosition?: string;
  iconColor?: string;
  iconSize?: string;
}

/** An element's styles as the library reports them, as far as {@link expectElementStylesAgreeWithLikeC4} reads them. */
export interface ReportedElementStyles {
  fqn: string;
  /** Own style: the first `style { }` block plus a body-level `icon` */
  ownStyle?: ReportedElementStyle;
  /** The style of the element's kind */
  kindStyle?: ReportedElementStyle;
  /** Effective style: the kind style overridden by the own style */
  style?: ReportedElementStyle;
}

/** LikeC4's per-document parser output, as far as the style and σ comparisons read it (`ModelParser.parse`). */
interface LikeC4ParsedDocumentElements {
  c4Elements?: Array<{ id: string; title?: string | null; style?: LikeC4ModelStyle }>;
}

/** Own element values of LikeC4's document parser by FQN, before kind defaults are merged (LS `c4Elements`). */
function parsedElements(
  services: Awaited<ReturnType<typeof buildWorkspace>>['services'],
  documents: LangiumDocument[],
): Map<string, { title?: string | null; style?: LikeC4ModelStyle }> {
  const modelParser = services.likec4.ModelParser as unknown as { parse(doc: LangiumDocument): LikeC4ParsedDocumentElements };
  const result = new Map<string, { title?: string | null; style?: LikeC4ModelStyle }>();
  for (const document of documents) {
    for (const element of modelParser.parse(document).c4Elements ?? []) result.set(element.id, element);
  }
  return result;
}

/**
 * Assert that each reported element's own, kind and effective style equal
 * LikeC4's values before theme defaults (D88), for `files`, which must build
 * without errors (warnings are allowed: a body `icon` next to
 * `style { icon }` warns).  Own style is LikeC4's document parser value
 * (`c4Elements[].style`, before kind defaults); kind style is
 * `$data.specification.elements[kind].style`; effective style is
 * `$data.elements[fqn].style`.  Written forms are compared as for
 * deployment styles: the same fields, opacity a written percentage whose
 * value is LikeC4's number.  `actual` must not be empty.
 */
export async function expectElementStylesAgreeWithLikeC4(
  files: Record<string, string>,
  actual: ReportedElementStyles[],
): Promise<void> {
  expect(actual.length, 'reported elements').toBeGreaterThan(0);
  const { services, documents } = await buildWorkspace(files);
  expect(services.likec4.LanguageServices.getErrors()).toEqual([]);
  const model = await services.likec4.ModelBuilder.computeModel();
  const data = model!.$data as unknown as {
    elements: Record<string, { kind: string; style?: LikeC4ModelStyle }>;
    specification: { elements: Record<string, { style?: LikeC4ModelStyle }> };
  };
  const own = parsedElements(services, documents);
  for (const reported of actual) {
    const element = data.elements[reported.fqn];
    expect(element, `${reported.fqn} in LikeC4's model`).toBeDefined();
    expectSameStyle(reported.style, element!.style, `${reported.fqn} effective`);
    expectSameStyle(reported.kindStyle, data.specification.elements[element!.kind]?.style, `${reported.fqn} kind`);
    expectSameStyle(reported.ownStyle, own.get(reported.fqn)?.style, `${reported.fqn} own`);
  }
}

/** The LikeC4 warnings an accepted write must not introduce (INV-2). */
const INV2_WARNINGS: readonly string[] = [
  'Redundant as icon defined on element',
  'This extend does not match any relation',
  'Prefer one specification per document',
];

/**
 * The INV-2 warnings LikeC4 reports for `after` and not for `before`, as
 * `<file>:<line>: <message>`.  Warnings are matched by file and message
 * (a write moves lines), as a multiset: a second warning of the same
 * message in the same file is introduced.
 */
export async function introducedWarnings(
  before: Record<string, string>,
  after: Record<string, string>,
): Promise<string[]> {
  const inv2 = async (files: Record<string, string>): Promise<Array<{ key: string; text: string }>> =>
    (await buildLikeC4Model(files)).diagnostics.flatMap((text) => {
      const match = /^([^:]*):\d+: (.*)$/s.exec(text);
      if (!match || !INV2_WARNINGS.some((w) => match[2]!.startsWith(w))) return [];
      return [{ key: `${match[1]}\n${match[2]}`, text }];
    });
  const was = new Map<string, number>();
  for (const { key } of await inv2(before)) was.set(key, (was.get(key) ?? 0) + 1);
  const introduced: string[] = [];
  for (const { key, text } of await inv2(after)) {
    const left = was.get(key) ?? 0;
    if (left > 0) was.set(key, left - 1);
    else introduced.push(text);
  }
  return introduced;
}

/**
 * The accepted-write bundle: `before` is a non-empty file set that passes
 * `likec4 validate` (the state the write starts from), `after` passes it
 * too ({@link expectValidLikeC4}, INV-1), every named view LikeC4 computed
 * for `before` is still computed except `removedViewId`
 * ({@link expectComputedViewsSurvive}, INV-9), and the write introduced no
 * INV-2 warning ({@link introducedWarnings}).
 */
export async function expectAcceptedWrite(
  before: Record<string, string>,
  after: Record<string, string>,
  options: { removedViewId?: string } = {},
): Promise<void> {
  expect(Object.keys(before).length, 'files before the write').toBeGreaterThan(0);
  expect(await validateLikeC4(before), 'before the write').toEqual([]);
  await expectValidLikeC4(after);
  await expectComputedViewsSurvive(before, after, options.removedViewId);
  expect(await introducedWarnings(before, after), 'introduced INV-2 warnings').toEqual([]);
}

/** JSON of `value` with object keys sorted at every level, for multiset comparisons. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

/** The last segment of a dotted id. */
function lastSegment(id: string): string {
  return id.slice(id.lastIndexOf('.') + 1);
}

/** Constructs that are neither moved nor renamed by an element σ, keyed by their ordinal among their kind in a file. */
const ORDINAL_CONSTRUCTS: ReadonlySet<string> = new Set(['ExtendElement', 'ExtendRelation', 'ExtendDeployment']);

/**
 * The construct a catalogue reference of `document` is written in, for
 * pairing references across a rename or move — a key that a correct σ
 * write leaves unchanged once ids are mapped with `map`:
 * - a named view: its name (view ids are not changed by σ);
 * - otherwise the innermost element, deployment node or instance: its id
 *   mapped by `map` (its text may move to another file);
 * - otherwise an unnamed view or an `extend` block: the file and its
 *   ordinal among the constructs of its type in the file;
 * - otherwise the file and the top-level block keyword.
 */
function referenceConstructs(
  document: LangiumDocument,
  fqn: (node: AstNode) => string,
  map: (id: string) => string,
): (node: AstNode) => string {
  const file = fileName(document);
  const ordinals = new Map<AstNode, string>();
  const counters = new Map<string, number>();
  for (const node of AstUtils.streamAst(document.parseResult.value)) {
    const unnamedView = /^(ElementView|DynamicView|DeploymentView)$/.test(node.$type) && !(node as AstNode & { name?: string }).name;
    if (!unnamedView && !ORDINAL_CONSTRUCTS.has(node.$type)) continue;
    const kind = unnamedView ? 'unnamed view' : node.$type;
    const ordinal = counters.get(kind) ?? 0;
    counters.set(kind, ordinal + 1);
    ordinals.set(node, `${file} ${kind}#${ordinal}`);
  }
  return (node) => {
    for (let up = node.$container; up; up = up.$container) {
      switch (up.$type) {
        case 'ElementView':
        case 'DynamicView':
        case 'DeploymentView': {
          const name = (up as AstNode & { name?: string }).name;
          return name ? `view ${name}` : ordinals.get(up)!;
        }
        case 'Element':
        case 'DeploymentNode':
        case 'DeployedInstance':
          return `${up.$type} ${map(fqn(up))}`;
        case 'ExtendElement':
        case 'ExtendRelation':
        case 'ExtendDeployment':
          return ordinals.get(up)!;
        case 'Model':
        case 'ModelDeployments':
        case 'ModelViews':
        case 'Globals':
        case 'ImportsFromPoject':
          return `${file} ${up.$type}`;
      }
    }
    throw new Error(`expectSigmaImage: no construct for a reference in ${node.$container?.$type}`);
  };
}

/**
 * Assert that `after` is the image of `before` under σ (D76): `sigma` maps
 * every element FQN and deployment id that the write changes to its new
 * value, literally — an id not in it is unchanged.  Then:
 * - the computed elements of `after` are those of `before` with ids mapped,
 *   all values equal (own and kind-default ones, style included), except a
 *   title LikeC4 derived from the name — none written on the element and
 *   none on its kind (LikeC4 falls back to the name only then) — which
 *   follows the new name;
 * - the computed deployment elements likewise, with an instance's
 *   `element` mapped;
 * - the explicit model and deployment relations, compared as multisets
 *   without their ids, with endpoints mapped;
 * - reference by reference, every {@link linkedCatalogueReferences} entry
 *   of `before` has its partner in `after`, whose target is σ of its old
 *   target (`null` stays `null`).  Partners are paired independently of
 *   the library: references are grouped by the construct they are written
 *   in (see {@link referenceConstructs}, ids mapped by σ on the `before`
 *   side) and by role, and paired in source order within each group; the
 *   groups and their sizes must be the same on both sides.  Offsets and
 *   written texts are not compared — the write may rewrite them.
 * Both sides must build without errors.
 */
export async function expectSigmaImage(
  before: Record<string, string>,
  after: Record<string, string>,
  sigma: Record<string, string>,
): Promise<void> {
  const s = (id: string): string => sigma[id] ?? id;
  const side = async (files: Record<string, string>, map: (id: string) => string) => {
    const { services, documents } = await buildWorkspace(files);
    expect(services.likec4.LanguageServices.getErrors()).toEqual([]);
    const data = (await services.likec4.ModelBuilder.computeModel())!.$data as unknown as {
      specification: { elements: Record<string, { title?: string | null }> };
    };
    const fqnIndex = services.likec4.FqnIndex;
    const fqn = (node: AstNode): string => fqnIndex.resolve(node as Parameters<typeof fqnIndex.resolve>[0]);
    const groups = new Map<string, LinkedCatalogueReference[]>();
    const constructs = new Map(documents.map((d) => [fileName(d), referenceConstructs(d, fqn, map)]));
    for (const { reference, node } of catalogueEntries(services, documents)) {
      const key = `${constructs.get(reference.file)!(node)} | ${reference.role}`;
      groups.set(key, [...(groups.get(key) ?? []), reference]);
    }
    return {
      model: await buildLikeC4Model(files),
      own: parsedElements(services, documents),
      kindTitles: data.specification.elements,
      groups,
    };
  };
  const was = await side(before, s);
  const now = await side(after, (id) => id);

  const elements = Object.fromEntries(
    Object.entries(was.model.elements).map(([id, element]) => {
      const kind = (element as LikeC4ModelElement & { kind?: string }).kind;
      const derived = !was.own.get(id)?.title && !(kind && was.kindTitles[kind]?.title);
      return [s(id), { ...element, id: s(id), ...(derived && { title: lastSegment(s(id)) }) }];
    }),
  );
  expect(now.model.elements, 'elements under σ').toEqual(elements);

  const deployments = Object.fromEntries(
    Object.entries(was.model.deployments.elements).map(([id, element]) => [
      s(id),
      { ...element, id: s(id), ...(element.element !== undefined && { element: s(element.element) }) },
    ]),
  );
  expect(now.model.deployments.elements, 'deployment elements under σ').toEqual(deployments);

  const canonical = (relation: object): string => {
    const { id: _id, ...rest } = relation as { id?: string };
    return stableJson(rest);
  };
  const endpoint = (e: { model?: string; deployment?: string; element?: string }) => ({
    ...(e.model !== undefined && { model: s(e.model) }),
    ...(e.deployment !== undefined && { deployment: s(e.deployment) }),
    ...(e.element !== undefined && { element: s(e.element) }),
  });
  const mapped = (relations: Array<LikeC4ModelRelation | LikeC4DeploymentRelation>): string[] =>
    relations.map((r) => canonical({ ...r, source: endpoint(r.source), target: endpoint(r.target) })).sort();
  expect(now.model.relations.map(canonical).sort(), 'relations under σ').toEqual(mapped(was.model.relations));
  expect(now.model.deployments.relations.map(canonical).sort(), 'deployment relations under σ').toEqual(
    mapped(was.model.deployments.relations),
  );

  const sizes = (groups: Map<string, LinkedCatalogueReference[]>) =>
    Object.fromEntries([...groups].map(([key, list]) => [key, list.length]));
  expect(sizes(now.groups), 'references by construct and role under σ').toEqual(sizes(was.groups));
  const mapTarget = (t: LinkedCatalogueTarget | null): LinkedCatalogueTarget | null =>
    t === null || 'view' in t || 'global' in t || 'icon' in t ? t : (endpoint(t) as LinkedViewTarget);
  const changed: string[] = [];
  for (const [key, list] of was.groups) {
    list.forEach((old, i) => {
      const partner = now.groups.get(key)![i]!;
      const expected = mapTarget(old.target);
      if (stableJson(partner.target) !== stableJson(expected)) {
        changed.push(
          `${old.file}:${old.line} ${old.text} (${key}) → ${partner.file}:${partner.line} ${partner.text}: ` +
            `expected ${stableJson(expected)}, got ${stableJson(partner.target)}`,
        );
      }
    });
  }
  expect(changed, 'references whose target is not σ of the old one').toEqual([]);
}

// ----- the library's view reads, as the comparisons read them --------------

/** A Markdown-or-string value as LikeC4 parses it: `{ md }` for `'''…'''`, `{ txt }` for a plain string. */
export type ReportedText = { md: string } | { txt: string };

/** A reference as written, with the target the library resolved it to (`null` when unresolved). */
export interface ReportedReference<T = string> {
  /** The reference as written */
  text: string;
  /** The resolved target — an element FQN or a view id; a `LinkedTarget` in deployment views — or `null` */
  target: T | null;
}

/** A relationship kind of a predicate or step: its name, and the form it is written in (`-[k]->` / `.k`). */
export interface ReportedRelationKind {
  name: string;
  form: 'bracket' | 'dot';
}

/** An element expression of a view predicate (US-3). Kinds and tags are names (no `#`). */
export type ReportedElementExpression =
  | { type: 'wildcard' }
  | {
      type: 'element';
      ref: ReportedReference | ReportedReference<LinkedTarget>;
      selector?: 'children' | 'descendants' | 'expanded';
    }
  | { type: 'elementKind'; operator: '=' | '!='; kind: string }
  | { type: 'elementTag'; operator: '=' | '!='; tag: string };

/** A relation expression of a view predicate (US-3); each endpoint is an element expression. */
export type ReportedRelationExpression =
  | {
      type: 'direct';
      source: ReportedElementExpression;
      target: ReportedElementExpression;
      kind?: ReportedRelationKind;
      bidirectional: boolean;
    }
  | { type: 'incoming'; target: ReportedElementExpression }
  | { type: 'outgoing'; source: ReportedElementExpression; kind?: ReportedRelationKind; bidirectional: boolean }
  | { type: 'inOut'; element: ReportedElementExpression };

/** A leaf of a `where` condition: tag, kind or metadata, optionally of the relation's `source` / `target`. */
export interface ReportedWhereLeaf {
  field: 'tag' | 'kind' | 'metadata';
  participant?: 'source' | 'target';
  /** Metadata key */
  key?: string;
  /** Absent for a metadata key without a value */
  operator?: '=' | '!=' | 'is' | 'is not';
  /** Tag or kind name (no `#`), or the metadata value */
  value?: string | boolean;
}

/** A `where` condition tree. */
export type ReportedWhereCondition =
  | { and: ReportedWhereCondition[] }
  | { or: ReportedWhereCondition[] }
  | { not: ReportedWhereCondition }
  | ReportedWhereLeaf;

/** The properties written in a `with { … }` block; style values in their written form (D18). */
export interface ReportedWithProperties {
  title?: string;
  /** LikeC4 keeps the last `description` or `summary` as the description */
  description?: ReportedText;
  technology?: string;
  notation?: string;
  notes?: ReportedText;
  navigateTo?: ReportedReference;
  /** Element style fields (element `with`, `multiple` included) or relationship style fields (relation `with`): the library's `ElementStyle` / `RelationshipStyle` (interfaces, so typed as an object) */
  style?: object;
  /** Relation `with` only */
  multiple?: boolean;
}

/** One item of an include / exclude rule (US-3). */
export interface ReportedPredicateItem {
  expression: ReportedElementExpression | ReportedRelationExpression;
  where?: ReportedWhereCondition;
  with?: ReportedWithProperties;
}

/** The stage-6 rule kinds reported as opaque positions (D30). */
export type ReportedOpaqueRuleKind = 'style' | 'group' | 'rank' | 'globalPredicate' | 'globalStyle' | 'includeAncestors';

/** A global definition type (P10): the predicate namespace holds the first two, the style namespace the last two. */
export type ReportedGlobalType = 'predicateGroup' | 'dynamicPredicateGroup' | 'style' | 'styleGroup';

/** A target of a `style` or `rank` rule, or of a global style (US-1): its source text and its element expression. */
export interface ReportedRuleTarget {
  text: string;
  expression: ReportedElementExpression;
}

/**
 * A `global predicate` / `global style` reference (US-2, D185): the name as
 * written, and the definition of the right type it resolves to (`null`
 * when none).
 */
export type ReportedGlobalReference = ReportedReference<{ type: ReportedGlobalType; name: string }>;

/**
 * One rule of a view (US-2), of a group, of a `views` block or of a
 * global group, with the fields of its kind.
 */
export interface ReportedViewRule {
  kind: 'include' | 'exclude' | 'autoLayout' | ReportedOpaqueRuleKind;
  /** Address (D178): `[i]` in the enclosing container's rule list, `[i, j]` for rule `j` of the group at `i`, … */
  path: number[];
  /** include / exclude only */
  items?: ReportedPredicateItem[];
  /** autoLayout only; `direction` is the keyword as written (`TopBottom`, …); `routing` when written */
  autoLayout?: { direction: string; rankSep?: number; nodeSep?: number; routing?: string };
  /** style, rank: the targets in order */
  targets?: ReportedRuleTarget[];
  /** Style fields as written (D18); the library's `ElementStyle` is typed as an object here. */
  style?: object;
  /** style: single line */
  notation?: string;
  /** group: the title, when written */
  title?: string;
  /** group: `color` as written */
  color?: string;
  /** group: `border` as written */
  border?: string;
  /** group: `opacity` as written (`'20%'`) */
  opacity?: string;
  /** group: its rules in source order (predicates, global predicates, groups) */
  rules?: ReportedViewRule[];
  /** rank: the value as written (absent when none is written; LikeC4 then uses `same`); includeAncestors: its boolean */
  value?: string | boolean;
  /** globalPredicate, globalStyle */
  global?: ReportedGlobalReference;
}

/** A `views` block (US-4, D179), as far as {@link expectViewsBlocksAgreeWithLikeC4} reads it. */
export interface ReportedViewsBlock {
  file: string;
  /** Position among the `views` blocks of its file */
  index: number;
  /** The folder as LikeC4 reads it (single line); absent when none or blank */
  folder?: string;
  /** The shared styles (kinds `style`, `globalStyle`), paths `[i]` */
  styles: ReportedViewRule[];
  /** The ids of the views the block declares, in source order; `null` for an unnamed view */
  views: Array<string | null>;
}

/** Fields of every global definition (US-5). */
export interface ReportedGlobalDefinition {
  name: string;
  file: string;
  sourceRange: { offset: number };
  /** How many definitions of the project have this name in its namespace (more than one: LikeC4's `Duplicate …` error) */
  declarationCount: number;
}

/** A predicate group or dynamic predicate group: its predicates (kinds `include` / `exclude`, paths `[i]`). */
export interface ReportedGlobalPredicateGroup extends ReportedGlobalDefinition {
  predicates: ReportedViewRule[];
}

/** A global style: its targets, written style fields and notation, as a style rule. */
export interface ReportedGlobalStyle extends ReportedGlobalDefinition {
  targets: ReportedRuleTarget[];
  style: object;
  notation?: string;
}

/** A style group: its `style` rules (paths `[i]`). */
export interface ReportedGlobalStyleGroup extends ReportedGlobalDefinition {
  styles: ReportedViewRule[];
}

/** The globals of a workspace (US-5): each list in LikeC4's document order, then source order. */
export interface ReportedGlobals {
  predicateGroups: ReportedGlobalPredicateGroup[];
  dynamicPredicateGroups: ReportedGlobalPredicateGroup[];
  styles: ReportedGlobalStyle[];
  styleGroups: ReportedGlobalStyleGroup[];
}

/** A step body (US-4); style values in their written form. */
export interface ReportedStepBody {
  title?: string;
  description?: ReportedText;
  technology?: string;
  notes?: ReportedText;
  notation?: string;
  navigateTo?: ReportedReference;
  /** `color`, `line`, `head`, `tail`: the library's `RelationshipStyle` (an interface, so typed as an object) */
  style?: object;
}

/** One step or chain segment (US-4); source and target in LikeC4's sense (D36). */
export interface ReportedViewStep {
  source: ReportedReference;
  target: ReportedReference;
  direction: 'forward' | 'backward';
  kind?: ReportedRelationKind;
  /** The title written after the target */
  title?: string;
  body?: ReportedStepBody;
  /** Position in LikeC4's step sequence: `step-NN[:par.MM]`; absent when LikeC4's parse drops the step */
  sequence?: { step: number; parallel?: number };
}

/** A step statement of a dynamic view (US-4). */
export type ReportedStepStatement =
  | { type: 'step'; step: ReportedViewStep }
  | { type: 'chain'; segments: ReportedViewStep[] }
  | {
      type: 'parallel';
      title?: string;
      /** False when the block contributes no LikeC4 step (D40) */
      inModel: boolean;
      statements: ReportedStepStatement[];
    }
  | {
      type: 'opaque';
      /** Keyword as written: `opt`, `loop`, `alt`, `try`, `break`, or a stray `if` / `when` / `else` */
      keyword: string;
      /** False when LikeC4 drops the block; absent means true */
      inModel?: boolean;
    };

/** A view declaration as the library reports it (US-1), as far as the comparisons read it. */
export interface ReportedView {
  /** `null` for an unnamed element view (D28) */
  id: string | null;
  type: 'element' | 'dynamic' | 'deployment';
  of?: ReportedReference;
  extends?: ReportedReference;
  /** Own title, without the folder prefix */
  title?: string;
  description?: ReportedText;
  tags?: string[];
  links?: Array<{ url: string; label?: string }>;
  /** Folder string of the enclosing `views` block */
  folder?: string;
  file: string;
  sourceRange: { offset: number };
  /** False for a declaration LikeC4 builds no view from (no body) */
  inModel: boolean;
  rules: ReportedViewRule[];
  /** Dynamic views only */
  steps?: ReportedStepStatement[];
  /** The view's own `order` (D181): the written literal, and whether LikeC4 applies it */
  order?: { value?: number; inModel: boolean };
  /** The view's own `routing` property, as written */
  routing?: string;
  /** Dynamic views: the `variant` property, as written */
  variant?: string;
}

/** The fields {@link expectRulesAgreeWithLikeC4} reads. */
export type ReportedViewRules = Pick<ReportedView, 'id' | 'type' | 'file' | 'sourceRange' | 'inModel' | 'rules'>;

/** The fields {@link expectStepsAgreeWithLikeC4} reads. */
export type ReportedViewSteps = Pick<ReportedView, 'id' | 'type' | 'file' | 'sourceRange' | 'inModel' | 'steps'>;

// ----- mapping the library's values onto LikeC4's parsed form ----------------

/** LikeC4's spelling of a size token (LS `parseAstSizeValue`). */
const SIZE_TOKENS: Record<string, string> = { xsmall: 'xs', small: 'sm', medium: 'md', large: 'lg', xlarge: 'xl' };
const SIZE_KEYS = new Set(['size', 'padding', 'textSize', 'iconSize']);
/** Stands for an icon path / alias on both sides: LikeC4 resolves it to a `file:` URI, the library reports it as written. */
const ICON_PATH = '<icon path>';

/**
 * INV-4 exception: D18 written forms of style values.  A written value is
 * mapped onto LikeC4's parsed value: opacity `'40%'` → `40` (clamped to
 * 0…100), a long size token → the short one, an icon path or alias → a
 * marker that LikeC4's `file:` icon is mapped to as well.
 */
function writtenStyleValue(key: string, value: string | boolean | undefined): unknown {
  if (typeof value !== 'string') return value;
  if (key === 'opacity') return Math.min(100, Math.max(0, parseFloat(value)));
  if (SIZE_KEYS.has(key)) return SIZE_TOKENS[value] ?? value;
  if (key === 'icon' && /^(\.{1,2}\/|\/|@)/.test(value)) return ICON_PATH;
  return value;
}

/** LikeC4's `file:` icon, mapped as {@link writtenStyleValue} maps a written path. */
function computedIcon<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (key, v) => (key === 'icon' && typeof v === 'string' && v.startsWith('file:') ? ICON_PATH : v)),
  ) as T;
}

/** A resolved reference target, or a marker that fails every comparison. */
function resolved<T>(ref: ReportedReference<T>): T | string {
  return ref.target ?? `<unresolved ${ref.text}>`;
}

/** An element expression in LikeC4's parsed form. */
function lc4ElementExpr(expr: ReportedElementExpression): unknown {
  switch (expr.type) {
    case 'wildcard':
      return { wildcard: true };
    case 'element': {
      const target = resolved(expr.ref as ReportedReference<unknown>);
      const ref = typeof target === 'string' ? { model: target } : target;
      return expr.selector ? { ref, selector: expr.selector } : { ref };
    }
    case 'elementKind':
      return { elementKind: expr.kind, isEqual: expr.operator === '=' };
    case 'elementTag':
      return { elementTag: expr.tag, isEqual: expr.operator === '=' };
  }
}

/** A where leaf operator in LikeC4's form. */
function lc4Equals(leaf: ReportedWhereLeaf, value: unknown): unknown {
  return leaf.operator === '!=' || leaf.operator === 'is not' ? { neq: value } : { eq: value };
}

/** A `where` condition in LikeC4's parsed form: `and` / `or` chains flattened as LikeC4 flattens them (LS `createBinaryOperator`). */
function lc4Condition(condition: ReportedWhereCondition): unknown {
  if ('and' in condition) return { and: condition.and.flatMap((c) => flattened('and', c)) };
  if ('or' in condition) return { or: condition.or.flatMap((c) => flattened('or', c)) };
  if ('not' in condition) return { not: lc4Condition(condition.not) };
  const operator =
    condition.field === 'metadata'
      ? {
          metadata: {
            key: condition.key,
            ...(condition.value !== undefined && { value: lc4Equals(condition, String(condition.value)) }),
          },
        }
      : { [condition.field]: lc4Equals(condition, condition.value) };
  return condition.participant ? { participant: condition.participant, operator } : operator;
}

/** Operands of a flattened `and` / `or`. */
function flattened(op: 'and' | 'or', condition: ReportedWhereCondition): unknown[] {
  const mapped = lc4Condition(condition) as Record<string, unknown[]>;
  return op in mapped ? mapped[op]! : [mapped];
}

/** LikeC4's `where` wrapper for an inline relationship kind and / or a written condition (LS `parseRelationExprWhere`). */
function lc4Where(expr: unknown, kind: ReportedRelationKind | undefined, where: ReportedWhereCondition | undefined): unknown {
  const kindCondition = kind ? { kind: { eq: kind.name } } : undefined;
  const written = where ? lc4Condition(where) : undefined;
  if (!kindCondition && !written) return expr;
  const condition =
    kindCondition && written
      ? { and: [kindCondition, ...('and' in (written as object) ? (written as { and: unknown[] }).and : [written])] }
      : (kindCondition ?? written);
  return { where: { expr, condition } };
}

/** `with` properties in LikeC4's parsed form (`custom` / `customRelation` members). */
function lc4WithProps(props: ReportedWithProperties): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  if (props.title !== undefined) result.title = props.title;
  if (props.description !== undefined) result.description = props.description;
  if (props.technology !== undefined) result.technology = props.technology;
  if (props.notation !== undefined) result.notation = props.notation;
  if (props.notes !== undefined) result.notes = props.notes;
  if (props.navigateTo !== undefined) result.navigateTo = resolved(props.navigateTo);
  for (const [key, value] of Object.entries((props.style ?? {}) as Record<string, string | boolean | undefined>)) {
    if (value !== undefined) result[key] = writtenStyleValue(key, value);
  }
  if (props.multiple !== undefined) result.multiple = props.multiple;
  return result;
}

/** One predicate item in LikeC4's parsed form; `undefined` when LikeC4 drops it. */
function lc4PredicateItem(item: ReportedPredicateItem, viewType: ReportedView['type']): unknown {
  const expr = item.expression;
  if (expr.type === 'direct' || expr.type === 'incoming' || expr.type === 'outgoing' || expr.type === 'inOut') {
    // INV-4 exception: D34 constructs LikeC4 drops.  A relation predicate in
    // a dynamic view's include is dropped by LikeC4's parser (LS:6579-6590
    // keeps `FqnExprOrWith` items only); the library reports it as written.
    if (viewType === 'dynamic') return undefined;
    let base: unknown;
    let kind: ReportedRelationKind | undefined;
    switch (expr.type) {
      case 'direct':
        base = { source: lc4ElementExpr(expr.source), target: lc4ElementExpr(expr.target), isBidirectional: expr.bidirectional };
        kind = expr.kind;
        break;
      case 'incoming':
        base = { incoming: lc4ElementExpr(expr.target) };
        break;
      case 'outgoing':
        // INV-4 exception: source-only field.  The bidirectional flag of an
        // outgoing expression (`a ->` / `a <->`) is not kept by LikeC4's
        // parse (LS `parseRelationExpr` writes `{ outgoing }` only), so it
        // cannot be compared here; the tests that read outgoing expressions
        // assert it against the written connector.
        base = { outgoing: lc4ElementExpr(expr.source) };
        kind = expr.kind;
        break;
      case 'inOut':
        base = { inout: lc4ElementExpr(expr.element) };
        break;
    }
    const subject = lc4Where(base, kind, item.where);
    return item.with ? { customRelation: { ...lc4WithProps(item.with), expr: subject } } : subject;
  }
  const element = lc4ElementExpr(expr);
  const subject = item.where ? { where: { expr: element, condition: lc4Condition(item.where) } } : element;
  return item.with ? { custom: { expr: subject, ...lc4WithProps(item.with) } } : subject;
}

/** LikeC4's direction of an `autoLayout` keyword (LS `toAutoLayout`). */
const LAYOUT_DIRECTIONS: Record<string, string> = { TopBottom: 'TB', BottomTop: 'BT', LeftRight: 'LR', RightLeft: 'RL' };

/** Style fields as written (D18), mapped onto LikeC4's parsed values (LS `parseStyleProps`). */
function lc4StyleFields(style: object | undefined): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries((style ?? {}) as Record<string, string | boolean | undefined>)) {
    if (value !== undefined) result[key] = writtenStyleValue(key, value);
  }
  return result;
}

/**
 * The targets of a `style` / `rank` rule or a global style, in LikeC4's
 * parsed form.
 *
 * INV-4 exception: D34 constructs LikeC4 drops.  Outside deployment views
 * LikeC4 keeps only model element expressions as targets (LS
 * `parseViewRuleStyle` / `parseViewRuleRank`: `isFqnExpr`), so a target
 * that links to a deployment node or instance — possible where references
 * resolve in the global scope (`views`-block styles, global styles) — is
 * dropped from its parse; the library reports it as written.
 */
function lc4Targets(targets: ReportedRuleTarget[] | undefined, viewType: ReportedView['type']): unknown[] {
  return (targets ?? [])
    .filter((t) => {
      if (viewType === 'deployment' || t.expression.type !== 'element') return true;
      const target = t.expression.ref.target;
      return !(typeof target === 'object' && target !== null && 'deployment' in target);
    })
    .map((t) => lc4ElementExpr(t.expression));
}

/** A rule of any kind in LikeC4's parsed form (LS `ViewsParser`, `DeploymentViewParser`, `GlobalsParser`); `undefined` for none. */
function lc4ViewRule(rule: ReportedViewRule, viewType: ReportedView['type']): unknown {
  switch (rule.kind) {
    case 'include':
    case 'exclude':
      return { [rule.kind]: (rule.items ?? []).map((item) => lc4PredicateItem(item, viewType)).filter((x) => x !== undefined) };
    case 'autoLayout': {
      // INV-4 exception: own routing.  LikeC4's parsed `autoLayout` has no
      // routing (LS `toAutoLayout`); it is merged into the view's `routing`
      // and compared there.
      const layout = rule.autoLayout!;
      return {
        direction: LAYOUT_DIRECTIONS[layout.direction] ?? layout.direction,
        ...(layout.rankSep !== undefined && { rankSep: layout.rankSep }),
        ...(layout.nodeSep !== undefined && { nodeSep: layout.nodeSep }),
      };
    }
    case 'style':
      return {
        targets: lc4Targets(rule.targets, viewType),
        style: lc4StyleFields(rule.style),
        ...(rule.notation !== undefined && { notation: rule.notation }),
      };
    case 'group':
      return {
        title: rule.title ?? null,
        groupRules: (rule.rules ?? []).map((r) => lc4ViewRule(r, viewType)),
        ...lc4StyleFields({ color: rule.color, border: rule.border, opacity: rule.opacity }),
      };
    case 'rank':
      // INV-4 exception: the default rank value.  The library reports the
      // value only when written; LikeC4 parses an absent one as `same`.
      return { rank: rule.value ?? 'same', targets: lc4Targets(rule.targets, viewType) };
    case 'includeAncestors':
      return { includeAncestors: rule.value };
    case 'globalPredicate':
      return { predicateId: rule.global?.text };
    case 'globalStyle':
      return { styleId: rule.global?.text };
  }
}

/**
 * Assert rules of any kind (US-1, US-2) — of a view (its own rules, block
 * styles removed), a group, a `views` block or a global group — against
 * LikeC4's parsed rules field by field: kinds in order; include / exclude
 * items as {@link expectRulesAgreeWithLikeC4}; `autoLayout` values; style
 * targets (structure, as resolved), fields and notation; group title, props
 * and nested rules recursively; rank value and targets; `includeAncestors`;
 * global reference names.  A rule's `path`, when reported, is its position
 * under `parent`.  Exceptions (INV-4): D18 written style values;
 * the default rank value; `autoLayout` routing (compared as the view's
 * routing); D34 constructs LikeC4 drops; source-only fields (text, ranges).
 */
export function expectSameRuleFields(
  actual: ReportedViewRule[],
  expected: unknown[],
  viewType: ReportedView['type'],
  name: string,
  parent: number[] = [],
): void {
  expect(actual.map((r) => r.kind), `${name} rule kinds`).toHaveLength(expected.length);
  actual.forEach((rule, i) => {
    const where = `${name} rules[${[...parent, i].join(', ')}]`;
    expect(rule.path, `${where} path`).toEqual([...parent, i]);
    expect(lc4ViewRule(rule, viewType), where).toEqual(computedIcon(expected[i]));
    if (rule.kind === 'group') {
      const groupRules = (expected[i] as { groupRules?: unknown[] }).groupRules ?? [];
      expectSameRuleFields(rule.rules ?? [], groupRules, viewType, name, [...parent, i]);
    }
  });
}

/**
 * Assert the library's rules of one view against LikeC4's parsed rules of
 * that view (prepended block styles already removed): every kind field by
 * field, see {@link expectSameRuleFields}.
 */
function expectSameRules(actual: ReportedViewRule[], expected: unknown[], viewType: ReportedView['type'], name: string): void {
  expectSameRuleFields(actual, expected, viewType, name);
}

/** A parsed LikeC4 step, as far as the comparisons read it. */
interface LikeC4ParsedStep {
  source: string;
  target: string;
  isBackward?: boolean;
  title?: string;
  kind?: string;
  description?: ReportedText;
  technology?: string;
  notes?: ReportedText;
  notation?: string;
  navigateTo?: string;
  color?: string;
  line?: string;
  head?: string;
  tail?: string;
}

/** A parsed LikeC4 step statement: a step, or a `_type`d block. */
type LikeC4StepNode = LikeC4ParsedStep & {
  _type?: string;
  steps?: LikeC4StepNode[];
  title?: string;
  branches?: LikeC4StepNode[];
  try?: { steps: LikeC4StepNode[] };
  catch?: { steps: LikeC4StepNode[] };
  finally?: { steps: LikeC4StepNode[] };
};

/** The content of one step as the comparisons see it. */
function stepContent(step: LikeC4ParsedStep, sequence: { step: number; parallel?: number } | undefined): Record<string, unknown> {
  const content: Record<string, unknown> = {
    source: step.source,
    target: step.target,
    backward: step.isBackward === true,
    sequence,
  };
  for (const key of ['title', 'kind', 'description', 'technology', 'notes', 'notation', 'navigateTo', 'color', 'line', 'head', 'tail'] as const) {
    if (step[key] !== undefined) content[key] = step[key];
  }
  return content;
}

/** How many computed edges a parsed statement yields (inner steps of every block counted). */
function edgeCount(node: LikeC4StepNode): number {
  if (node._type === undefined) return 1;
  const children = [
    ...(node.steps ?? []),
    ...(node.branches ?? []),
    ...(node.try?.steps ?? []),
    ...(node.catch?.steps ?? []),
    ...(node.finally?.steps ?? []),
  ];
  return children.reduce((n, child) => n + edgeCount(child), 0);
}

/**
 * The expected statements of a dynamic view: LikeC4's parsed steps, each
 * step with its position in LikeC4's computed sequence.  Parsed steps and
 * computed edges are walked together in order; the endpoints of each pair
 * must agree, so a misalignment fails instead of shifting positions.
 */
function expectedStatements(steps: LikeC4StepNode[], edges: LikeC4ComputedStep[], name: string): unknown[] {
  let next = 0;
  const take = (step: LikeC4ParsedStep): { step: number; parallel?: number } => {
    const edge = edges[next++];
    expect(edge, `${name}: computed edge for parsed step ${step.source} -> ${step.target}`).toBeDefined();
    expect([edge!.source, edge!.target], `${name}: computed edge ${edge!.id}`).toEqual([step.source, step.target]);
    return edge!.parallel === undefined ? { step: edge!.step } : { step: edge!.step, parallel: edge!.parallel };
  };
  const statement = (node: LikeC4StepNode): unknown => {
    switch (node._type) {
      case undefined:
        return { type: 'step', step: stepContent(node, take(node)) };
      case 'series':
        return { type: 'chain', segments: node.steps!.map((s) => stepContent(s, take(s))) };
      case 'par':
        return { type: 'parallel', ...(node.title !== undefined && { title: node.title }), statements: node.steps!.map(statement) };
      default:
        next += edgeCount(node);
        return { type: 'opaque', keyword: node._type };
    }
  };
  const result = steps.map(statement);
  expect(next, `${name}: computed edges consumed`).toBe(edges.length);
  return result;
}

/** The content of one library step, mapped onto LikeC4's parsed step. */
function reportedStepContent(step: ReportedViewStep): Record<string, unknown> {
  const body = step.body ?? {};
  const parsed: LikeC4ParsedStep = {
    source: String(resolved(step.source)),
    target: String(resolved(step.target)),
    ...(step.direction === 'backward' && { isBackward: true }),
    // LikeC4 keeps one title: the body's `title` overrides the one written after the target.
    ...((body.title ?? step.title) !== undefined && { title: body.title ?? step.title }),
    ...(step.kind && { kind: step.kind.name }),
    ...(body.description !== undefined && { description: body.description }),
    ...(body.technology !== undefined && { technology: body.technology }),
    ...(body.notes !== undefined && { notes: body.notes }),
    ...(body.notation !== undefined && { notation: body.notation }),
    ...(body.navigateTo !== undefined && { navigateTo: String(resolved(body.navigateTo)) }),
  };
  const content = stepContent(parsed, step.sequence);
  for (const [key, value] of Object.entries((body.style ?? {}) as Record<string, string | undefined>)) {
    if (value !== undefined) content[key] = writtenStyleValue(key, value);
  }
  return content;
}

/**
 * The library's statements mapped onto the expected form.  Source-only
 * fields (addresses, source text, written arrow, kind form, keyword
 * spelling, segment numbers) are not mapped: LikeC4 does not keep them.
 */
function reportedStatements(statements: ReportedStepStatement[]): unknown[] {
  return statements.flatMap((statement): unknown[] => {
    switch (statement.type) {
      // A step or chain without a sequence position is one LikeC4's parse
      // drops (an unresolved endpoint, a chain after a backward step):
      // compared by its absence.
      case 'step':
        return statement.step.sequence ? [{ type: 'step', step: reportedStepContent(statement.step) }] : [];
      case 'chain':
        return statement.segments.every((s) => s.sequence)
          ? [{ type: 'chain', segments: statement.segments.map(reportedStepContent) }]
          : [];
      case 'parallel':
        // INV-4 exception: a `par` statement that contributes no LikeC4 step
        // (`par { }`, `par { opt { } }`) is dropped by LikeC4 (D40); the
        // library reports it with `inModel: false`, compared by its absence.
        if (!statement.inModel) return [];
        return [
          {
            type: 'parallel',
            ...(statement.title !== undefined && { title: statement.title }),
            statements: reportedStatements(statement.statements),
          },
        ];
      case 'opaque':
        if (statement.inModel === false) return [];
        // `try { } catch { } finally { }` is one `try` statement in LikeC4's parse.
        return [{ type: 'opaque', keyword: statement.keyword }];
    }
  });
}

/** A library view and the LikeC4 view it is compared with. */
interface ViewPair<V> {
  actual: V;
  expected: ParsedViewEntry;
  name: string;
}

/**
 * Pair the library's views with LikeC4's parsed views of `files`, file by
 * file in declaration order (the library's by source offset).  Views the
 * library marks `inModel: false` are not paired:
 *
 * INV-4 exception: a view without a body (`view v`, `dynamic view d`) is not
 * turned into a view by LikeC4 — compared by its absence: no parsed view of
 * its file carries its id, and the library reports no rules and no steps.
 */
async function pairViews<V extends Pick<ReportedView, 'id' | 'file' | 'sourceRange' | 'inModel'>>(
  views: V[],
  files: Record<string, string>,
): Promise<ViewPair<V>[]> {
  const parsed = await parsedViews(files);
  const pairs: ViewPair<V>[] = [];
  expect([...new Set(views.map((v) => v.file))].filter((f) => !(f in files)), 'files of the reported views').toEqual([]);
  for (const file of Object.keys(files)) {
    const reported = views.filter((v) => v.file === file).sort((a, b) => a.sourceRange.offset - b.sourceRange.offset);
    const expected = parsed.filter((p) => p.file === file);
    for (const view of reported.filter((v) => !v.inModel)) {
      const name = `${file}: view ${view.id ?? '(unnamed)'}`;
      expect(
        expected.some((p) => p.view.id === view.id),
        `${name} has no body: LikeC4 builds no view from it`,
      ).toBe(false);
      const reportedView = view as unknown as Partial<ReportedView>;
      if (reportedView.rules !== undefined) expect(reportedView.rules, `${name} rules`).toEqual([]);
      if (reportedView.steps !== undefined) expect(reportedView.steps, `${name} steps`).toEqual([]);
    }
    const inModel = reported.filter((v) => v.inModel);
    expect(
      inModel.map((v) => v.id ?? '(unnamed)'),
      `${file}: views LikeC4 parsed`,
    ).toEqual(expected.map((p) => (p.named ? p.view.id : '(unnamed)')));
    inModel.forEach((actual, i) => pairs.push({ actual, expected: expected[i]!, name: `${file}: view ${actual.id ?? expected[i]!.view.id}` }));
  }
  return pairs;
}

/**
 * LikeC4's own rules of a view: its parsed rules without the block-level
 * styles.
 *
 * INV-4 exception: LikeC4 prepends the rules of the enclosing
 * `views { style … }` block to every element and dynamic view of the block;
 * they are not the view's rules, and are compared after removing them from
 * LikeC4's list.  That they are prepended is asserted here.
 */
function ownRules(entry: ParsedViewEntry, name: string): unknown[] {
  const prefix = entry.view.rules.slice(0, entry.prepended.length);
  expect(prefix, `${name}: block-level styles prepended by LikeC4`).toEqual(entry.prepended);
  return entry.view.rules.slice(entry.prepended.length);
}

/**
 * Assert that the library's rules of `views` — every declared view of
 * `files` — equal LikeC4's parsed rules (US-2, US-3), view by view: rule
 * kinds in order, paths; include / exclude items with their structure,
 * references as resolved and `with` / `where` contents; `autoLayout` values;
 * the fields of every other kind ({@link expectSameRuleFields}).  Exceptions
 * (INV-4): block-level styles removed from LikeC4's list; D34 constructs
 * LikeC4 drops; D18 written style values; the default rank value;
 * `autoLayout` routing; bodyless views by absence; source-only fields
 * (index, text, ranges, kind form, `#`) ignored.
 */
export async function expectRulesAgreeWithLikeC4(views: ReportedViewRules[], files: Record<string, string>): Promise<void> {
  for (const { actual, expected, name } of await pairViews(views, files)) {
    expect(actual.type, `${name} type`).toBe(expected.view._type);
    expectSameRules(actual.rules, ownRules(expected, name), actual.type, name);
  }
}

/**
 * Assert that the library's steps of `views` — every declared view of
 * `files` — equal LikeC4's parsed steps (US-4) one to one: statement
 * structure (step, chain, `par` with its statements, stage-6 block by
 * kind), and for each step its source, target, backward flag, title, kind,
 * body properties and its position in LikeC4's computed sequence
 * (`step-NN[:par.MM]`).  Exceptions (INV-4): a `par` statement contributing
 * no LikeC4 step compared by its absence; D18 written style values;
 * bodyless views by absence; source-only fields ignored.
 */
export async function expectStepsAgreeWithLikeC4(views: ReportedViewSteps[], files: Record<string, string>): Promise<void> {
  const computed = await computedViews(files);
  for (const { actual, expected, name } of await pairViews(views, files)) {
    expect(actual.type, `${name} type`).toBe(expected.view._type);
    if (expected.view._type !== 'dynamic') {
      expect(actual.steps ?? [], `${name} steps`).toEqual([]);
      continue;
    }
    const edges = computed[expected.view.id]?.steps ?? [];
    expect(
      reportedStatements(actual.steps ?? []),
      `${name} steps`,
    ).toEqual(expectedStatements(computedIcon(expected.view.steps ?? []) as LikeC4StepNode[], edges, name));
  }
}

/**
 * Assert that `views` — every view declaration the library reports for
 * `files` — equal LikeC4's per-document parsed views field by field (US-1 to
 * US-4, INV-4): type; id (named views); `of`, `extends`; title and folder;
 * description; tags in LikeC4's order (D39); links; rules as
 * {@link expectRulesAgreeWithLikeC4}; steps as
 * {@link expectStepsAgreeWithLikeC4}; `order`, `routing` and `variant`.
 * Every exception of INV-4 is applied (see the labelled branches).
 * `files` are expected to have no LikeC4 errors, except a dropped `order`.
 */
export async function expectViewsAgreeWithLikeC4(views: ReportedView[], files: Record<string, string>): Promise<void> {
  for (const { actual, expected, name } of await pairViews(views, files)) {
    const lc4 = expected.view;
    expect(actual.type, `${name} type`).toBe(lc4._type);
    expect(actual.of && resolved(actual.of), `${name} of`).toBe(lc4.viewOf);
    expect(actual.extends && resolved(actual.extends), `${name} extends`).toBe(lc4.extends);
    // INV-4 exception: the folder prefix of titles.  LikeC4 writes
    // `<folder> / <title or id>` (LS:6414-6417); the library reports the
    // title and the folder separately, so its values are mapped onto
    // LikeC4's title, and its folder must be present exactly when LikeC4's
    // AST has one.
    expect(actual.folder !== undefined, `${name} folder present`).toBe(expected.folder !== undefined);
    const title = actual.folder !== undefined ? `${actual.folder} / ${actual.title || lc4.id}` : (actual.title ?? null);
    expect(title, `${name} title`).toBe(lc4.title);
    expect(actual.description ?? null, `${name} description`).toEqual(lc4.description);
    expect(actual.tags ?? null, `${name} tags`).toEqual(lc4.tags);
    // A link is its URL and title (US-1); LikeC4's `relative` is derived from the document path.
    expect(
      actual.links?.map((l) => (l.label === undefined ? { url: l.url } : { url: l.url, title: l.label })) ?? null,
      `${name} links`,
    ).toEqual(lc4.links?.map((l) => (l.title === undefined ? { url: l.url } : { url: l.url, title: l.title })) ?? null);
    expect(actual.variant, `${name} variant`).toBe(lc4.variant);
    // INV-4 exception: own routing (D181).  The library reports the view's
    // property; LikeC4's parsed routing is the property, else the routing
    // of the view's last `autoLayout`.
    const lastLayout = actual.rules.filter((r) => r.kind === 'autoLayout').at(-1);
    expect(actual.routing ?? lastLayout?.autoLayout?.routing, `${name} routing`).toBe(lc4.routing);
    // INV-4 exception: a dropped `order`.  The library reports the written
    // literal and whether LikeC4 applies it; an applied negative literal
    // (a comment between `order` and `-`) is applied unsigned.
    const order = actual.order;
    const applied = order?.inModel ? (order.value !== undefined && order.value < 0 ? -order.value : order.value) : undefined;
    expect(applied, `${name} order`).toBe(lc4.order);
  }
  await expectRulesAgreeWithLikeC4(views, files);
  await expectStepsAgreeWithLikeC4(views, files);
}

// ----- `views` blocks and globals ---------------------------------------------

/** LikeC4's reading of a block folder (LS `parseViews`): blank means none; else `toSingleLine` (dedented, trimmed, lines joined by a space). */
function lc4Folder(folder: string | undefined): string | undefined {
  if (!folder || folder.trim() === '') return undefined;
  const lines = folder.split(/\r?\n/);
  const indents = lines.slice(1).filter((l) => l.trim() !== '').map((l) => l.length - l.trimStart().length);
  const indent = indents.length > 0 ? Math.min(...indents) : 0;
  return [lines[0]!, ...lines.slice(1).map((l) => l.slice(indent))].join('\n').trim().split('\n').join(' ');
}

/**
 * Assert that `blocks` — every `views` block the library reports for
 * `files` — equal LikeC4's `views` blocks (US-4, D179), file by file in
 * source order: the file and `index` among the blocks of that file; the
 * folder as LikeC4 reads it (blank: none), which is the prefix of the
 * computed title of every view of the block; the ids of the views it
 * declares, in order; its shared styles field by field
 * ({@link expectSameRuleFields}) against LikeC4's parse of the block's
 * `styles`, with paths `[i]`.
 *
 * INV-4 exception: the shared styles LikeC4 prepends to views.  They are
 * reported per block; that LikeC4 prepends exactly them to each element and
 * dynamic view of the block, and nothing to its deployment views, is
 * asserted here on LikeC4's parsed views.
 */
export async function expectViewsBlocksAgreeWithLikeC4(blocks: ReportedViewsBlock[], files: Record<string, string>): Promise<void> {
  const { services, documents } = await buildWorkspace(files);
  const modelParser = services.likec4.ModelParser as unknown as {
    parse(doc: LangiumDocument): { c4Views: LikeC4ParsedView[] };
    forDocument(doc: LangiumDocument): LikeC4DocumentParser;
  };
  const locator = services.workspace.AstNodeLocator;
  expect([...new Set(blocks.map((b) => b.file))].filter((f) => !(f in files)), 'files of the reported blocks').toEqual([]);
  for (const document of documents) {
    const file = fileName(document);
    const parser = modelParser.forDocument(document);
    const root = document.parseResult.value as AstNode & { views: ViewsBlockNode[] };
    const parsed = modelParser.parse(document).c4Views;
    const reported = blocks.filter((b) => b.file === file).sort((a, b) => a.index - b.index);
    expect(reported.map((b) => b.index), `${file}: block indices`).toEqual(root.views.map((_, i) => i));
    root.views.forEach((node, i) => {
      const block = reported[i]!;
      const name = `${file}: views block ${i}`;
      const folder = lc4Folder(node.folder);
      expect(block.folder, `${name} folder`).toBe(folder);
      const declared = node.views as Array<AstNode & { name?: string; body?: AstNode & { rules: AstNode[] } }>;
      expect(block.views, `${name} views`).toEqual(declared.map((v) => v.name ?? null));
      const styles = node.styles.flatMap((s) => [parser.parseViewRuleStyleOrGlobalRef(s)].flat());
      expectSameRuleFields(block.styles, styles, 'element', `${name} styles`);
      for (const view of parsed) {
        const declaration = locator.getAstNode(root, view.astPath);
        if (!declaration || !declared.includes(declaration as (typeof declared)[number])) continue;
        const where = `${name}: view ${view.id}`;
        if (folder !== undefined) expect(view.title?.startsWith(`${folder} / `), `${where} title ${view.title}`).toBe(true);
        if (view._type === 'deployment') {
          // LikeC4 prepends no block style to a deployment view (LS:6411): its rules are its own.
          expect(view.rules, `${where} rules`).toHaveLength((declaration as (typeof declared)[number]).body?.rules.length ?? 0);
        } else {
          expect(view.rules.slice(0, styles.length), `${where}: block styles prepended`).toEqual(styles);
        }
      }
    });
  }
}

/** The LikeC4 diagnostic of a repeated global name, per namespace (LS validation). */
const DUPLICATE_GLOBAL: Record<'predicate' | 'style', (name: string) => string> = {
  predicate: (name) => `Duplicate GlobalPredicateGroup or GlobalDynamicPredicateGroup name '${name}'`,
  style: (name) => `Duplicate GlobalStyleId name '${name}'`,
};

/**
 * Assert that `globals` — what the library reports for `files` — equal
 * LikeC4's parsed globals (US-5) field by field, per document and for the
 * project ({@link parsedGlobals}): predicate groups and dynamic predicate
 * groups with their predicates (as {@link expectSameRuleFields}, paths
 * `[i]`), global styles as one style rule, style groups with their style
 * rules.  Each definition's `declarationCount` is the number of LikeC4's
 * `Duplicate …` diagnostics for its name in its namespace (1 when none).
 *
 * INV-4 exception: definitions LikeC4 drops as duplicates or empty.  The
 * library reports every definition as written; LikeC4's maps are expected to
 * hold what its parser keeps of them (LS `GlobalsParser`): per document, in
 * source order, a predicate-namespace name already stored as a predicate
 * group is skipped (so a repeated dynamic group replaces the earlier one,
 * and a predicate group after a dynamic group of the same name is kept
 * too), a style-namespace name already stored is skipped, and an empty
 * definition is not stored; the project's maps assign the documents' over
 * each other in document order.
 */
export async function expectGlobalsAgreeWithLikeC4(globals: ReportedGlobals, files: Record<string, string>): Promise<void> {
  const lc4 = await parsedGlobals(files);
  const diagnostics = await validateLikeC4(files);
  const all = [...globals.predicateGroups, ...globals.dynamicPredicateGroups, ...globals.styles, ...globals.styleGroups];
  expect([...new Set(all.map((d) => d.file))].filter((f) => !(f in files)), 'files of the reported globals').toEqual([]);
  const byOffset = <T extends ReportedGlobalDefinition>(list: T[], file: string): T[] =>
    list.filter((d) => d.file === file).sort((a, b) => a.sourceRange.offset - b.sourceRange.offset);
  const rulesWithPaths = (rules: ReportedViewRule[], name: string): void =>
    rules.forEach((r, i) => expect(r.path, `${name} rules[${i}] path`).toEqual([i]));
  const merged: LikeC4ParsedGlobals = { predicates: {}, dynamicPredicates: {}, styles: {} };
  for (const { file, globals: parsed } of lc4.documents) {
    const kept: LikeC4ParsedGlobals = { predicates: {}, dynamicPredicates: {}, styles: {} };
    const predicateNamespace = [
      ...byOffset(globals.predicateGroups, file).map((d) => ({ d, dynamic: false })),
      ...byOffset(globals.dynamicPredicateGroups, file).map((d) => ({ d, dynamic: true })),
    ].sort((a, b) => a.d.sourceRange.offset - b.d.sourceRange.offset);
    for (const { d, dynamic } of predicateNamespace) {
      rulesWithPaths(d.predicates, `${file}: ${d.name}`);
      if (d.name in kept.predicates || d.predicates.length === 0) continue;
      (dynamic ? kept.dynamicPredicates : kept.predicates)[d.name] = d.predicates.map((r) =>
        lc4ViewRule(r, dynamic ? 'dynamic' : 'element'),
      );
    }
    const styleNamespace = [
      ...byOffset(globals.styles, file).map((d) => ({
        name: d.name,
        offset: d.sourceRange.offset,
        rules: [
          lc4ViewRule(
            { kind: 'style', path: [0], targets: d.targets, style: d.style, ...(d.notation !== undefined && { notation: d.notation }) },
            'element',
          ),
        ],
      })),
      ...byOffset(globals.styleGroups, file).map((d) => {
        rulesWithPaths(d.styles, `${file}: ${d.name}`);
        return { name: d.name, offset: d.sourceRange.offset, rules: d.styles.map((r) => lc4ViewRule(r, 'element')) };
      }),
    ].sort((a, b) => a.offset - b.offset);
    for (const { name, rules } of styleNamespace) {
      if (name in kept.styles || rules.length === 0) continue;
      kept.styles[name] = rules;
    }
    expect(kept, `${file}: globals`).toEqual(computedIcon(parsed));
    Object.assign(merged.predicates, kept.predicates);
    Object.assign(merged.dynamicPredicates, kept.dynamicPredicates);
    Object.assign(merged.styles, kept.styles);
  }
  expect(merged, 'project globals').toEqual(computedIcon(lc4.merged));
  const count = (namespace: 'predicate' | 'style', name: string): number =>
    Math.max(1, diagnostics.filter((m) => m.endsWith(`: ${DUPLICATE_GLOBAL[namespace](name)}`)).length);
  for (const d of [...globals.predicateGroups, ...globals.dynamicPredicateGroups]) {
    expect(d.declarationCount, `${d.file}: ${d.name} declarationCount`).toBe(count('predicate', d.name));
  }
  for (const d of [...globals.styles, ...globals.styleGroups]) {
    expect(d.declarationCount, `${d.file}: ${d.name} declarationCount`).toBe(count('style', d.name));
  }
}

// ---------------------------------------------------------------------------
// The native generated set (lc4m-59 US-7; test plan "Native oracles")
// ---------------------------------------------------------------------------

/** One view LikeC4 generates, as the joined model data holds it. */
export interface NativeGeneratedView {
  id: string;
  title: string | null;
  /** The element of an implicit view; absent for the generated `index` */
  viewOf?: string;
}

/**
 * {@link nativeGeneratedViews}: the views without `docUri` of the joined
 * data, in joined order; no documents in the project; or no data although
 * the project has documents (`null`), a throw while joining (`throw`), or a
 * throw of the public `parseModel` materializing the joined data (`model`).
 */
export type NativeGeneratedViews =
  | { kind: 'views'; views: NativeGeneratedView[] }
  | { kind: 'no-documents' }
  | { kind: 'failed'; cause: 'null' | 'throw' | 'model'; message: string };

/** The project of {@link nativeGeneratedViews} and {@link publicParsedGeneratedViews}. */
export interface NativeGeneratedViewsOptions {
  /** Register the workspace folder as one project with this configuration (as in {@link buildLikeC4Model}) */
  project?: LikeC4ProjectOptions;
  /** Register these configured projects; `select` names the one read */
  configuredProjects?: readonly ConfiguredProjectFixture[];
  /** The id of the configured project to read (with `configuredProjects`) */
  select?: string;
}

/** The two entry points of the 1.60.0 model builder the native oracle reads (not in its d.ts). */
interface NativeJoinedModelBuilder {
  unsafeSyncJoinedModelData(projectId: string): { views: Record<string, { id: string; title: string | null; viewOf?: string; docUri?: string }> } | null;
}

async function nativeGeneratedWorkspace(files: Record<string, string>, options: NativeGeneratedViewsOptions) {
  const { services } = await buildWorkspace(files, options.project, [], options.configuredProjects ?? []);
  const projectId = options.select ?? (options.project ? PROJECT : 'default');
  return { services, projectId };
}

/**
 * LikeC4's generated views of one project of `files`: the views without
 * `docUri` of `ModelBuilder.unsafeSyncJoinedModelData(projectId)`, in the
 * joined data's order, with the joined titles, once the public
 * `ModelBuilder.parseModel(projectId)` has materialized the same data
 * without throwing; the project's documents are counted by
 * `LangiumDocuments.projectDocuments`.  The project is LikeC4's default
 * one, the registered `project`, or `select` among `configuredProjects`.
 */
export async function nativeGeneratedViews(files: Record<string, string>, options: NativeGeneratedViewsOptions = {}): Promise<NativeGeneratedViews> {
  const { services, projectId } = await nativeGeneratedWorkspace(files, options);
  const builder = services.likec4.ModelBuilder as unknown as NativeJoinedModelBuilder;
  let data: ReturnType<NativeJoinedModelBuilder['unsafeSyncJoinedModelData']>;
  try {
    data = builder.unsafeSyncJoinedModelData(projectId);
  } catch (error) {
    return { kind: 'failed', cause: 'throw', message: error instanceof Error ? error.message : String(error) };
  }
  const documents = services.shared.workspace.LangiumDocuments.projectDocuments(projectId as Parameters<typeof services.shared.workspace.LangiumDocuments.projectDocuments>[0]).count();
  if (data === null) {
    return documents === 0 ? { kind: 'no-documents' } : { kind: 'failed', cause: 'null', message: `no model data for project '${projectId}'` };
  }
  try {
    await services.likec4.ModelBuilder.parseModel(projectId as Parameters<typeof services.likec4.ModelBuilder.parseModel>[0]);
  } catch (error) {
    return { kind: 'failed', cause: 'model', message: error instanceof Error ? error.message : String(error) };
  }
  return {
    kind: 'views',
    views: Object.values(data.views).filter(view => view.docUri === undefined)
      .map(({ id, title, viewOf }) => ({ id, title, ...(viewOf !== undefined && { viewOf }) })),
  };
}

/**
 * The views without `docUri` of the public `ModelBuilder.parseModel` of the
 * same project as {@link nativeGeneratedViews}, in the model's order.  On a
 * successful build it is the same set; the public model is empty on a
 * failure and without documents alike.
 */
export async function publicParsedGeneratedViews(files: Record<string, string>, options: NativeGeneratedViewsOptions = {}): Promise<NativeGeneratedView[]> {
  const { services, projectId } = await nativeGeneratedWorkspace(files, options);
  const model = await services.likec4.ModelBuilder.parseModel(projectId as Parameters<typeof services.likec4.ModelBuilder.parseModel>[0]);
  const views = Object.values(model?.$data.views ?? {}) as unknown as Array<{ id: string; title: string | null; viewOf?: string; docUri?: string }>;
  return views.filter(view => view.docUri === undefined)
    .map(({ id, title, viewOf }) => ({ id, title, ...(viewOf !== undefined && { viewOf }) }));
}
