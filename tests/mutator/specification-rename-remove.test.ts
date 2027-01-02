/**
 * Renames and removals of kinds and tags (lc4m-15.30 US-7; FR-002, FR-004,
 * D78, D79, D94, D109, D111, D113, D114, D128; rows 118–127 of the test
 * matrix): `renameKind`, `renameTag`, `removeKind` and `removeTag` on every
 * FR-002 place, positive and negated, with the declaration in one file and
 * the place in another.
 *
 * Expected values come from the inputs and from LikeC4: an expected text is
 * the input written with the new name; the computed model of the result
 * reports the new name on the same elements, relationships, nodes and view
 * contents as the computed model of the input reports the old one; the
 * positions of a removal's uses are those of LikeC4's linker
 * (`linkedKindReferences`).
 *
 * Abbreviations of the matrix: AWB (the accepted-write bundle), BI (an
 * `InvalidWriteError` on the named field, sources and reads unchanged), RRE
 * (BI with a `ReferencedRemovalError`), REFS (`error.references` equals a
 * literal list), REL (`error.related` equals a literal list), P (a
 * precondition asserted first).
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { LikeC4Workspace } from '../../src/workspace/workspace.js';
import type { KindType } from '../../src/mutator/specification-ops.js';
import { InvalidWriteError, ReferencedRemovalError, type RemovalReference } from '../../src/mutator/write-checks.js';
import {
  buildLikeC4Model,
  computedViews,
  expectAcceptedWrite,
  expectAgreesWithLikeC4,
  expectDeploymentNodesAgreeWithLikeC4,
  expectRelationshipsAgreeWithLikeC4,
  expectValidLikeC4,
  linkedKindReferences,
} from '../helpers/likec4-model.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;
type NameType = KindType | 'tag';

/** Every read the mutator offers, for BI. */
function reads(mutator: LikeC4Mutator): string {
  return JSON.stringify([
    mutator.getSpecification(),
    mutator.listElements(),
    mutator.getRelationships(),
    mutator.listDeploymentNodes(),
    mutator.listViews(),
  ]);
}

/** BI: `write` throws an `InvalidWriteError` on `field`; the sources and the reads are unchanged. */
function expectRejected(mutator: LikeC4Mutator, write: () => unknown, field: string): InvalidWriteError {
  const sources = mutator.serialize();
  const before = reads(mutator);
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(mutator.serialize()).toEqual(sources);
  expect(reads(mutator)).toBe(before);
  return error as InvalidWriteError;
}

/** RRE: BI where the error is a `ReferencedRemovalError`. */
function expectReferencedRemoval(mutator: LikeC4Mutator, write: () => unknown, field: string): ReferencedRemovalError {
  const error = expectRejected(mutator, write, field);
  expect(error).toBeInstanceOf(ReferencedRemovalError);
  return error as ReferencedRemovalError;
}

const rename = (m: LikeC4Mutator, type: NameType, from: string, to: string): unknown =>
  type === 'tag' ? m.renameTag(from, to) : m.renameKind(type, from, to);
const remove = (m: LikeC4Mutator, type: NameType, name: string): unknown =>
  type === 'tag' ? m.removeTag(name) : m.removeKind(type, name);

/** A computed LikeC4 model of `files`, as far as kind and tag names on it are compared. */
async function namedModel(files: Files): Promise<{
  elements: Record<string, { kind: string; tags: string[] }>;
  relations: string[];
  deployments: Record<string, { kind?: string; tags: string[] }>;
  deploymentRelations: string[];
  views: Record<string, { nodes: string[]; edges: Array<{ source: string; target: string }> }>;
}> {
  const model = await buildLikeC4Model(files);
  const tags = (value: { tags?: readonly string[] | null }): string[] => [...(value.tags ?? [])].sort();
  const views = await computedViews(files);
  return {
    elements: Object.fromEntries(
      Object.entries(model.elements).map(([id, e]) => [id, { kind: (e as unknown as { kind: string }).kind, tags: tags(e) }]),
    ),
    relations: model.relations.map((r) => JSON.stringify([r.source.model, r.target.model, r.title ?? '', r.kind ?? null, tags(r)])).sort(),
    deployments: Object.fromEntries(
      Object.entries(model.deployments.elements).map(([id, e]) => [id, { ...(e.kind !== undefined && { kind: e.kind }), tags: tags(e) }]),
    ),
    deploymentRelations: model.deployments.relations
      .map((r) => JSON.stringify([r.source, r.target, r.title ?? '', r.kind ?? null, tags(r)]))
      .sort(),
    views: Object.fromEntries(Object.entries(views).map(([id, v]) => [id, { nodes: v.nodes, edges: v.edges }])),
  };
}

/**
 * The computed model of `after` reports `to` where the computed model of
 * `before` reports the `type` name `from`, on the same elements,
 * relationships, deployment nodes and instances, and the views compute the
 * same nodes and edges.  `from` must occur in `before`'s model.
 */
async function expectRenamedInModel(before: Files, after: Files, type: NameType, from: string, to: string): Promise<void> {
  const [old, now] = [await namedModel(before), await namedModel(after)];
  const name = (t: NameType, value: string | null | undefined): string | null | undefined => (t === type && value === from ? to : value);
  const renamedTags = (list: string[]): string[] => list.map((tag) => name('tag', tag)!).sort();
  const elements = Object.fromEntries(
    Object.entries(old.elements).map(([id, e]) => [id, { kind: name('element', e.kind), tags: renamedTags(e.tags) }]),
  );
  const relations = old.relations
    .map((json) => {
      const [source, target, title, kind, list] = JSON.parse(json) as [string, string, string, string | null, string[]];
      return JSON.stringify([source, target, title, name('relationship', kind), renamedTags(list)]);
    })
    .sort();
  const deployments = Object.fromEntries(
    Object.entries(old.deployments).map(([id, e]) => [id, { ...(e.kind !== undefined && { kind: name('deploymentNode', e.kind) }), tags: renamedTags(e.tags) }]),
  );
  const deploymentRelations = old.deploymentRelations
    .map((json) => {
      const [source, target, title, kind, list] = JSON.parse(json) as [unknown, unknown, string, string | null, string[]];
      return JSON.stringify([source, target, title, name('relationship', kind), renamedTags(list)]);
    })
    .sort();
  // P: the old name is reported somewhere, so the comparison observes the rename.
  const reported = JSON.stringify(old);
  expect(reported.includes(`"${from}"`) || reported.includes(`\\"${from}\\"`), `'${from}' in the computed model before`).toBe(true);
  expect(now.elements).toEqual(elements);
  expect(now.relations).toEqual(relations);
  expect(now.deployments).toEqual(deployments);
  expect(now.deploymentRelations).toEqual(deploymentRelations);
  expect(now.views).toEqual(old.views);
}

// ----- FR-002 places ---------------------------------------------------------

/**
 * One FR-002 place: the name of type `type` written there, in the model file.
 * Each fragment is a function of the name (`#name` for a tag) and is written
 * into its block of the workspace.
 */
interface PlaceCase {
  label: string;
  type: NameType;
  /** The FR-002 place name (D128) */
  role: string;
  negated: boolean;
  /** The view the place lies in, when it lies in a named view */
  view?: string;
  spec?: (n: string) => string;
  model?: (n: string) => string;
  deployment?: (n: string) => string;
  views?: (n: string) => string;
  /** A definition of a `global` block */
  global?: (n: string) => string;
  /** The global definition the place lies in */
  definition?: NonNullable<RemovalReference['global']>;
}

const view = (body: string): string => `  view v {\n${body}  }\n`;
const elementView = (rule: string): string => view(`    ${rule}\n`);

const PLACES: PlaceCase[] = [
  // declarations
  { label: 'element declaration', type: 'element', role: 'declaration:element', negated: false, model: (n) => `  f = ${n} 'F'\n` },
  { label: 'deployment node declaration', type: 'deploymentNode', role: 'declaration:deploymentNode', negated: false, deployment: (n) => `  ${n} edge\n` },
  // connectors
  { label: 'model relationship', type: 'relationship', role: 'connector:model-relationship', negated: false, model: (n) => `  b -[${n}]-> a 'back'\n` },
  { label: 'model relationship, dot form', type: 'relationship', role: 'connector:model-relationship', negated: false, model: (n) => `  b .${n} a 'dotted'\n` },
  {
    label: 'deployment relationship',
    type: 'relationship',
    role: 'connector:deployment-relationship',
    negated: false,
    deployment: (n) => `  prod.ib -[${n}]-> prod.ia 'deployed'\n`,
  },
  {
    label: 'extend relationship',
    type: 'relationship',
    role: 'connector:extend-relationship',
    negated: false,
    model: (n) => `  extend a -[${n}]-> b 'second' {\n    #base\n  }\n`,
  },
  {
    label: 'dynamic step',
    type: 'relationship',
    role: 'connector:step',
    negated: false,
    view: 'dv',
    views: (n) => `  dynamic view dv {\n    a -[${n}]-> b\n  }\n`,
  },
  {
    label: 'dynamic step chain, second hop',
    type: 'relationship',
    role: 'connector:step',
    negated: false,
    view: 'dv',
    views: (n) => `  dynamic view dv {\n    a -> b -[${n}]-> a\n  }\n`,
  },
  { label: 'relation predicate', type: 'relationship', role: 'connector:predicate', negated: false, view: 'v', views: (n) => elementView(`include a -[${n}]-> b`) },
  // tags lists
  { label: 'element tags', type: 'tag', role: 'tags:element', negated: false, model: (n) => `  g = sys 'G' {\n    ${n}\n  }\n` },
  { label: 'relationship tags', type: 'tag', role: 'tags:relationship', negated: false, model: (n) => `  b -> a 'tagged' {\n    ${n}\n  }\n` },
  { label: 'deployment node tags', type: 'tag', role: 'tags:deploymentNode', negated: false, deployment: (n) => `  env tagged {\n    ${n}\n  }\n` },
  {
    label: 'instance tags',
    type: 'tag',
    role: 'tags:instance',
    negated: false,
    deployment: (n) => `  env other {\n    ic = instanceOf a {\n      ${n}\n    }\n  }\n`,
  },
  {
    label: 'deployment relationship tags',
    type: 'tag',
    role: 'tags:deployment-relationship',
    negated: false,
    deployment: (n) => `  prod.ib -> prod.ia 'back' {\n    ${n}\n  }\n`,
  },
  { label: 'view tags', type: 'tag', role: 'tags:view', negated: false, view: 'v', views: (n) => view(`    ${n}\n    include *\n`) },
  { label: 'extend block tags', type: 'tag', role: 'tags:extend', negated: false, model: (n) => `  extend a {\n    ${n}\n  }\n` },
  { label: 'kind default tags', type: 'tag', role: 'tags:kind-default', negated: false, spec: (n) => `  element tagged {\n    ${n}\n  }\n` },
  // element.kind and element.tag
  ...(['=', '!='] as const).flatMap((op): PlaceCase[] => [
    { label: `element.kind ${op} in an include`, type: 'element', role: 'element.kind:predicate', negated: op === '!=', view: 'v', views: (n) => elementView(`include element.kind ${op} ${n}`) },
    { label: `element.tag ${op} in an exclude`, type: 'tag', role: 'element.tag:predicate', negated: op === '!=', view: 'v', views: (n) => view(`    include *\n    exclude element.tag ${op} ${n}\n`) },
    {
      label: `element.kind ${op} as a style target`,
      type: 'element',
      role: 'element.kind:style-target',
      negated: op === '!=',
      view: 'v',
      views: (n) => view(`    include *\n    style element.kind ${op} ${n} {\n      color red\n    }\n`),
    },
    {
      label: `element.tag ${op} as a style target of the views block`,
      type: 'tag',
      role: 'element.tag:style-target',
      negated: op === '!=',
      views: (n) => `  style element.tag ${op} ${n} {\n    color red\n  }\n`,
    },
    {
      label: `element.kind ${op} as a rank target`,
      type: 'element',
      role: 'element.kind:rank-target',
      negated: op === '!=',
      view: 'v',
      views: (n) => view(`    include *\n    rank same {\n      element.kind ${op} ${n}\n    }\n`),
    },
    {
      label: `element.tag ${op} as a rank target`,
      type: 'tag',
      role: 'element.tag:rank-target',
      negated: op === '!=',
      view: 'v',
      views: (n) => view(`    include *\n    rank same {\n      element.tag ${op} ${n}\n    }\n`),
    },
  ]),
  // where conditions
  ...(['is', 'is not'] as const).flatMap((op): PlaceCase[] => {
    const negated = op === 'is not';
    return [
      { label: `where kind ${op}, element kind`, type: 'element', role: 'where-kind:predicate', negated, view: 'v', views: (n) => elementView(`include * where kind ${op} ${n}`) },
      {
        label: `where kind ${op} in a deployment view, deployment node kind`,
        type: 'deploymentNode',
        role: 'where-kind:predicate',
        negated,
        view: 'dv',
        views: (n) => `  deployment view dv {\n    include * where kind ${op} ${n}\n  }\n`,
      },
      {
        label: `where tag ${op} in a group`,
        type: 'tag',
        role: 'where-tag:predicate',
        negated,
        view: 'v',
        views: (n) => view(`    group 'G' {\n      include * where tag ${op} ${n}\n    }\n`),
      },
      {
        label: `where tag ${op} in a dynamic view`,
        type: 'tag',
        role: 'where-tag:predicate',
        negated,
        view: 'dv',
        views: (n) => `  dynamic view dv {\n    include * where tag ${op} ${n}\n    a -> b\n  }\n`,
      },
      { label: `relation where kind ${op}`, type: 'relationship', role: 'relation-where-kind:predicate', negated, view: 'v', views: (n) => elementView(`include * -> * where kind ${op} ${n}`) },
      { label: `relation where tag ${op}`, type: 'tag', role: 'relation-where-tag:predicate', negated, view: 'v', views: (n) => elementView(`include * -> * where tag ${op} ${n}`) },
      {
        label: `participant kind ${op}, element kind`,
        type: 'element',
        role: 'participant-kind:predicate',
        negated,
        view: 'v',
        views: (n) => elementView(`include * -> * where source.kind ${op} ${n}`),
      },
      {
        label: `participant kind ${op} in a deployment view, deployment node kind`,
        type: 'deploymentNode',
        role: 'participant-kind:predicate',
        negated,
        view: 'dv',
        views: (n) => `  deployment view dv {\n    include prod\n    exclude * -> * where target.kind ${op} ${n}\n  }\n`,
      },
      { label: `participant tag ${op}`, type: 'tag', role: 'participant-tag:predicate', negated, view: 'v', views: (n) => elementView(`include * -> * where target.tag ${op} ${n}`) },
    ];
  }),
  { label: 'where not (tag is …)', type: 'tag', role: 'where-tag:predicate', negated: true, view: 'v', views: (n) => elementView(`include * where not (tag is ${n})`) },
  { label: 'where kind !==, element kind', type: 'element', role: 'where-kind:predicate', negated: true, view: 'v', views: (n) => elementView(`include * where kind !== ${n}`) },
];

/** The written form of the name `name` of type `type` at a place: `#name` for a tag, with `gap` after the `#`. */
const written = (type: NameType, name: string, gap = ''): string => (type === 'tag' ? `#${gap}${name}` : name);

/** The declaration of `name` for `type` in a specification. */
const declaration = (type: NameType, name: string): string => (type === 'tag' ? `tag ${name}` : `${type} ${name}`);

/**
 * The workspace of `place` with the name `name`: the declaration in
 * `spec.c4`, the place in `model.c4`.  With `use`, the model also uses the
 * name outside the place (an element, node, relationship or tagged element),
 * so the computed model reports it.  `gap` separates a tag's name from its
 * `#` at the place only.
 */
function workspace(place: PlaceCase, name: string, use: boolean, gap = ''): Files {
  const n = written(place.type, name, gap);
  const uses: Partial<Record<NameType, { model?: string; deployment?: string }>> = use
    ? {
        element: { model: `  d = ${name} 'D'\n` },
        deploymentNode: { deployment: `  ${name} stage {\n    ix = instanceOf a\n  }\n` },
        relationship: { model: `  a -[${name}]-> b 'second'\n` },
        tag: { model: `  e = sys 'E' {\n    #${name}\n  }\n` },
      }
    : {};
  return {
    'spec.c4':
      `specification {\n  element sys\n  deploymentNode env\n  relationship uses\n  tag base\n  ${declaration(place.type, name)}\n` +
      `${place.spec?.(n) ?? ''}}\n`,
    'model.c4':
      `model {\n  a = sys 'A'\n  b = sys 'B'\n  a -[uses]-> b 'calls'\n${uses[place.type]?.model ?? ''}${place.model?.(n) ?? ''}}\n` +
      `deployment {\n  env prod {\n    ia = instanceOf a\n    ib = instanceOf b\n  }\n${uses[place.type]?.deployment ?? ''}${place.deployment?.(n) ?? ''}}\n` +
      `views {\n${place.views?.(n) ?? ''}}\n${place.global ? `global {\n${place.global(n)}}\n` : ''}`,
  };
}

/** The column (1-based) of `offset` in `text`. */
function column(text: string, offset: number): number {
  return offset - (text.lastIndexOf('\n', offset - 1) + 1) + 1;
}

describe('rename at every FR-002 place (row 118)', SLOW, () => {
  it.each(PLACES.map((place) => [place.label, place] as const))('%s', async (_label, place) => {
    const before = workspace(place, 'old', true);
    // P: LikeC4 links the place to the declaration, with the case's negation.
    const linked = (await linkedKindReferences(before)).filter((r) => r.file === 'model.c4' || r.file === 'spec.c4');
    const atPlace = linked.filter((r) => `${r.place.construct}:${r.place.context}` === place.role && r.target === 'old');
    expect(atPlace.length, 'the place in LikeC4').toBeGreaterThan(0);
    expect(atPlace.every((r) => r.negated === place.negated), 'negation').toBe(true);

    const m = LikeC4Mutator.fromFiles(before);
    rename(m, place.type, 'old', 'fresh');
    const after = m.serialize();
    expect(after).toEqual(workspace(place, 'fresh', true));
    await expectAcceptedWrite(before, after);
    await expectRenamedInModel(before, after, place.type, 'old', 'fresh');
  });
});

describe('removal of a kind or tag used at one FR-002 place (row 120)', SLOW, () => {
  it.each(PLACES.map((place) => [place.label, place] as const))('%s', async (_label, place) => {
    const files = workspace(place, 'old', false);
    // P: LikeC4 links exactly one reference to the declaration, at the place.
    const linked = (await linkedKindReferences(files)).filter((r) => r.target === 'old');
    expect(linked.map((r) => `${r.place.construct}:${r.place.context}`)).toEqual([place.role]);
    const [use] = linked;

    const m = LikeC4Mutator.fromFiles(files);
    const error = expectReferencedRemoval(m, () => remove(m, place.type, 'old'), 'name');
    const expected: RemovalReference[] = [
      {
        file: use!.file,
        line: use!.line,
        column: column(files[use!.file]!, use!.offset),
        role: place.role as RemovalReference['role'],
        cascadable: false,
        ...(place.view !== undefined && { view: place.view }),
      },
    ];
    expect(error.references).toEqual(expected);
  });
});

// ----- isolation of same-spelled names of another type ----------------------

/**
 * Two types sharing a spelling (row 119).  `files(a, b)` writes the renamed
 * type's name as `a` and the other type's as `b`; the rename of the first
 * type's `x` must leave every byte of the other type's declaration and uses.
 */
interface IsolationCase {
  label: string;
  type: NameType;
  files: (a: string, b: string) => Files;
  /** The other type's values as LikeC4 computes them, compared through the library's reads */
  check: (m: LikeC4Mutator, files: Files) => Promise<void>;
}

const VM = (a: string, b: string): Files => ({
  'spec.c4': `specification {\n  element sys\n  element ${a}\n  deploymentNode ${b}\n}\n`,
  'model.c4':
    `model {\n  web = sys 'Web'\n  m = ${a} 'M'\n}\ndeployment {\n  ${b} host {\n    iw = instanceOf web\n  }\n  ${b} spare\n}\n` +
    `views {\n  view ev {\n    include element.kind = ${a}\n  }\n  deployment view dv {\n    include host\n  }\n}\n`,
});
const VM_NODES = (a: string, b: string): Files => ({
  'spec.c4': `specification {\n  element sys\n  deploymentNode ${a}\n  element ${b}\n}\n`,
  'model.c4':
    `model {\n  web = sys 'Web'\n  m = ${b} 'M'\n}\ndeployment {\n  ${a} host {\n    iw = instanceOf web\n  }\n}\n` +
    `views {\n  view ev {\n    include element.kind = ${b}\n  }\n  deployment view dv {\n    include host\n  }\n}\n`,
});
const REL_ELEMENT = (a: string, b: string): Files => ({
  'spec.c4': `specification {\n  element sys\n  element ${b}\n  relationship ${a}\n}\n`,
  'model.c4':
    `model {\n  web = sys 'Web'\n  m = ${b} 'M'\n  web -[${a}]-> m 'calls'\n}\nviews {\n  view ev {\n    include element.kind = ${b}, * -> * where kind is ${a}\n` +
    `    include * where kind is ${b}\n  }\n}\n`,
});
const ELEMENT_REL = (a: string, b: string): Files => REL_ELEMENT(b, a);
const TAG_KIND = (a: string, b: string): Files => ({
  'spec.c4': `specification {\n  element sys\n  element ${b}\n  tag ${a}\n}\n`,
  'model.c4': `model {\n  web = sys 'Web' {\n    #${a}\n  }\n  m = ${b} 'M'\n}\nviews {\n  view ev {\n    include element.kind = ${b}, element.tag = #${a}\n  }\n}\n`,
});
const KIND_TAG = (a: string, b: string): Files => TAG_KIND(b, a);

const ISOLATION: IsolationCase[] = [
  {
    label: 'element kind x beside deployment node kind x',
    type: 'element',
    files: VM,
    check: (m, files) => expectDeploymentNodesAgreeWithLikeC4(files, m.listDeploymentNodes()),
  },
  {
    label: 'deployment node kind x beside element kind x',
    type: 'deploymentNode',
    files: VM_NODES,
    check: (m, files) => expectAgreesWithLikeC4(files, 'm', m.getElement('m')!),
  },
  {
    label: 'relationship kind x beside element kind x',
    type: 'relationship',
    files: REL_ELEMENT,
    check: (m, files) => expectAgreesWithLikeC4(files, 'm', m.getElement('m')!),
  },
  {
    label: 'element kind x beside relationship kind x',
    type: 'element',
    files: ELEMENT_REL,
    check: (m, files) => expectRelationshipsAgreeWithLikeC4(files, m.getRelationships()),
  },
  {
    label: 'tag x beside element kind x',
    type: 'tag',
    files: TAG_KIND,
    check: (m, files) => expectAgreesWithLikeC4(files, 'm', m.getElement('m')!),
  },
  {
    label: 'element kind x beside tag x',
    type: 'element',
    files: KIND_TAG,
    check: (m, files) => expectAgreesWithLikeC4(files, 'web', m.getElement('web')!),
  },
];

describe('a rename leaves a same-spelled name of another type (row 119)', SLOW, () => {
  it.each(ISOLATION.map((c) => [c.label, c] as const))('%s', async (_label, c) => {
    const before = c.files('x', 'x');
    const m = LikeC4Mutator.fromFiles(before);
    rename(m, c.type, 'x', 'y');
    const after = m.serialize();
    expect(after).toEqual(c.files('y', 'x'));
    await expectAcceptedWrite(before, after);
    await expectRenamedInModel(before, after, c.type, 'x', 'y');
    await c.check(m, after);
  });
});

describe('a relationship kind never takes a shared condition (row 119)', SLOW, () => {
  // `where kind is x` names element and deployment node kinds only (FR-002): the element kind `x` here.
  const files = (relationship: boolean): Files => ({
    'spec.c4': `specification {\n  element sys\n  element x\n${relationship ? '  relationship x\n' : ''}}\n`,
    'model.c4': "model {\n  web = sys 'Web'\n  m = x 'M'\n}\nviews {\n  view ev {\n    include * where kind is x\n  }\n}\n",
  });

  it('removes an unused relationship kind beside an element kind of that name used in a condition', async () => {
    const before = files(true);
    const m = LikeC4Mutator.fromFiles(before);
    m.removeKind('relationship', 'x');
    const after = m.serialize();
    expect(after).toEqual(files(false));
    await expectAcceptedWrite(before, after);
    await expectAgreesWithLikeC4(after, 'm', m.getElement('m')!);
  });
});

// ----- removal of an unused kind or tag --------------------------------------

describe('removal of an unused kind or tag (row 121)', SLOW, () => {
  const OTHERS = `specification {\n  element sys\n  relationship uses\n}\nmodel {\n  a = sys 'A'\n  b = sys 'B'\n  a -[uses]-> b\n}\nviews {\n  view v {\n    include *\n  }\n}\n`;
  it.each([
    ['element', 'element spare'],
    ['deploymentNode', 'deploymentNode spare'],
    ['relationship', 'relationship spare'],
    ['tag', 'tag spare {\n    color #ff0000\n  }'],
  ] as const)('removes the %s declaration and keeps the other declarations', async (type, text) => {
    const before = { 'spec.c4': `specification {\n  element keep\n  ${text}\n  tag keepTag\n}\n`, 'model.c4': OTHERS };
    const m = LikeC4Mutator.fromFiles(before);
    remove(m, type, 'spare');
    const after = m.serialize();
    expect(after).toEqual({ 'spec.c4': 'specification {\n  element keep\n  tag keepTag\n}\n', 'model.c4': OTHERS });
    await expectAcceptedWrite(before, after);
  });

  it.each(['element', 'deploymentNode', 'relationship', 'tag'] as const)('keeps the emptied specification block after the %s removal', async (type) => {
    const before = { 'spec.c4': `specification {\n  ${declaration(type, 'last')}\n}\n`, 'model.c4': OTHERS };
    const m = LikeC4Mutator.fromFiles(before);
    remove(m, type, 'last');
    const after = m.serialize();
    expect(after).toEqual({ 'spec.c4': 'specification {\n}\n', 'model.c4': OTHERS });
    await expectAcceptedWrite(before, after);
  });
});

// ----- affected mode ---------------------------------------------------------

describe('renameKind/removeKind nested relationship usage', SLOW, () => {
  const OPAQUE: Files = {
    'spec.c4': 'specification {\n  element sys\n  relationship old\n}\n',
    'model.c4':
      "model {\n  a = sys 'A'\n  b = sys 'B'\n  a -> b\n}\nviews {\n  dynamic view d {\n    a -> b\n    opt {\n      a -[old]-> b\n    }\n    try { } finally {\n      a -> b .old a\n    }\n  }\n}\n",
  };
  const GLOBAL: Files = {
    'spec.c4': 'specification {\n  element sys\n  tag old\n}\n',
    'model.c4': "model {\n  a = sys 'A'\n}\nglobal {\n  predicateGroup tagged {\n    include * where tag is #old\n  }\n}\n",
  };

  it('renames bracket and dot connectors and protects both from in-use removal', async () => {
    const linked = (await linkedKindReferences(OPAQUE)).filter((r) => r.target === 'old');
    expect(linked.map((r) => [r.unmodelled, r.line, column(OPAQUE[r.file]!, r.offset)])).toEqual([[false, 10, 11], [false, 13, 15]]);
    const m = LikeC4Mutator.fromFiles(OPAQUE);
    const error = expectReferencedRemoval(m, () => remove(m, 'relationship', 'old'), 'name');
    expect(error.references).toEqual([
      { file: 'model.c4', line: 10, column: 11, role: 'connector:step', cascadable: false, view: 'd' },
      { file: 'model.c4', line: 13, column: 15, role: 'connector:step', cascadable: false, view: 'd' },
    ]);
    rename(m, 'relationship', 'old', 'fresh');
    const after = m.serialize();
    expect(after).toEqual({
      'spec.c4': OPAQUE['spec.c4']!.replace('relationship old', 'relationship fresh'),
      'model.c4': OPAQUE['model.c4']!.replace('-[old]->', '-[fresh]->').replace('.old', '.fresh'),
    });
    expect((await linkedKindReferences(after)).filter(({ kindType }) => kindType === 'relationship')
      .map(({ text, target }) => [text, target])).toEqual([['fresh', 'fresh'], ['fresh', 'fresh']]);
  });

  // Inside `global { }` the places are modelled (lc4m-15.32.1 D184, US-10).
  it('a tag in a global predicate is renamed, and its removal lists the modelled place with its definition', async () => {
    // P: LikeC4 links the name there to the declaration, at a modelled place.
    const linked = (await linkedKindReferences(GLOBAL)).filter((r) => r.target === 'old');
    expect(linked.map((r) => [r.unmodelled, r.line, column(GLOBAL[r.file]!, r.offset)])).toEqual([[false, 6, 28]]);
    const removing = LikeC4Mutator.fromFiles(GLOBAL);
    expect(expectReferencedRemoval(removing, () => remove(removing, 'tag', 'old'), 'name').references).toEqual([
      { file: 'model.c4', line: 6, column: 28, role: 'where-tag:predicate', cascadable: false, global: { type: 'predicateGroup', name: 'tagged' } },
    ]);
    const m = LikeC4Mutator.fromFiles(GLOBAL);
    m.renameTag('old', 'fresh');
    const after = m.serialize();
    expect(after).toEqual({
      'spec.c4': GLOBAL['spec.c4']!.replace('  tag old\n', '  tag fresh\n'),
      'model.c4': GLOBAL['model.c4']!.replace('where tag is #old', 'where tag is #fresh'),
    });
    await expectAcceptedWrite(GLOBAL, after);
  });
});

// ----- element and deployment node kinds sharing a name (D78) ---------------

/**
 * The D78 fixture: element kind `vm` and deployment node kind `vm`, with the
 * rule `rule` (a function of the kind name) in the element view (`ev`) or
 * the deployment view (`dv`); line 12 of `model.c4` holds the element
 * view's rule, line 15 the deployment view's.
 */
function sharedVm(element: string, node: string, at: 'ev' | 'dv' | undefined, rule: (name: string) => string): Files {
  return {
    'spec.c4': `specification {\n  element sys\n  element ${element}\n  deploymentNode ${node}\n}\n`,
    'model.c4':
      `model {\n  a = sys 'A'\n  m = ${element} 'M'\n}\ndeployment {\n  ${node} host {\n    ia = instanceOf a\n  }\n}\nviews {\n` +
      `  view ev {\n    ${at === 'ev' ? rule('vm') : 'include *'}\n  }\n  deployment view dv {\n    ${at === 'dv' ? rule('vm') : 'include host'}\n  }\n}\n`,
  };
}

describe('the D78 matrix (row 123)', SLOW, () => {
  const conditions = [
    ['where kind is vm', (n: string) => `include * where kind is ${n}`],
    ['where kind is not vm', (n: string) => `include * where kind is not ${n}`],
  ] as const;

  it.each(
    (['element', 'deploymentNode'] as const).flatMap((type) =>
      conditions.flatMap(([label, rule]) => (['ev', 'dv'] as const).map((at) => [`${type}, ${label} in ${at}`, type, at, rule] as const)),
    ),
  )('rejects the rename: %s', async (_label, type, at, rule) => {
    const files = sharedVm('vm', 'vm', at, rule);
    const m = LikeC4Mutator.fromFiles(files);
    const error = expectRejected(m, () => m.renameKind(type, 'vm', 'other'), 'name');
    expect(error.related).toEqual([{ file: 'model.c4', line: at === 'ev' ? 12 : 15, column: 21, construct: 'where-condition' }]);
  });

  it.each(['element', 'deploymentNode'] as const)('accepts the %s rename without a condition', async (type) => {
    const before = sharedVm('vm', 'vm', undefined, () => '');
    const m = LikeC4Mutator.fromFiles(before);
    m.renameKind(type, 'vm', 'other');
    const after = m.serialize();
    expect(after).toEqual(type === 'element' ? sharedVm('other', 'vm', undefined, () => '') : sharedVm('vm', 'other', undefined, () => ''));
    await expectAcceptedWrite(before, after);
  });
});

describe('a rename into the name of the other type while a condition names it (row 124)', SLOW, () => {
  it('rejects the element kind rename on newName, listing the condition', () => {
    const files = sharedVm('app', 'vm', 'ev', (n) => `include * where kind is ${n}`);
    const m = LikeC4Mutator.fromFiles(files);
    const error = expectRejected(m, () => m.renameKind('element', 'app', 'vm'), 'newName');
    expect(error.related).toEqual([{ file: 'model.c4', line: 12, column: 21, construct: 'where-condition' }]);
  });
});

// ----- D109 ------------------------------------------------------------------

describe('element.kind and element.tag in a deployment view (row 125)', SLOW, () => {
  const D109 = (type: 'element' | 'tag', name: string): Files => {
    const n = type === 'tag' ? `#${name}` : name;
    const expression = type === 'tag' ? 'element.tag' : 'element.kind';
    return {
      'spec.c4': `specification {\n  element sys\n  deploymentNode env\n  ${declaration(type, name)}\n}\n`,
      'model.c4':
        `model {\n  a = sys 'A'${type === 'tag' ? ` {\n    ${n}\n  }` : `\n  b = ${name} 'B'`}\n}\ndeployment {\n  env prod {\n    ia = instanceOf a\n  }\n}\n` +
        `views {\n  deployment view dv {\n    include prod\n    include ${expression} = ${n}\n    exclude ${expression} != ${n}\n` +
        `    style ${expression} = ${n} {\n      color red\n    }\n  }\n}\n`,
    };
  };

  it.each(['element', 'tag'] as const)('renames the %s in the rules of a view LikeC4 does not compute', async (type) => {
    const before = D109(type, 'old');
    // P: LikeC4 drops the view from its computed views (spike 06).
    expect(Object.keys(await computedViews(before))).not.toContain('dv');
    const m = LikeC4Mutator.fromFiles(before);
    rename(m, type, 'old', 'fresh');
    const after = m.serialize();
    await expectAcceptedWrite(before, after);
    const e = type === 'tag' ? 'element.tag' : 'element.kind';
    const n = type === 'tag' ? '#fresh' : 'fresh';
    expect(m.getView('dv')!.rules.map((rule) => rule.text)).toEqual([
      'include prod',
      `include ${e} = ${n}`,
      `exclude ${e} != ${n}`,
      `style ${e} = ${n} {\n      color red\n    }`,
    ]);
  });
});

// ----- rejections ------------------------------------------------------------

describe('rejections (row 126)', SLOW, () => {
  const FILES: Files = {
    'spec.c4': 'specification {\n  element box\n  element taken\n  deploymentNode env\n  relationship uses\n  tag hot\n  tag cold\n}\n',
    'model.c4': "model {\n  a = box 'A'\n  b = box 'B'\n  a -[uses]-> b\n}\n",
  };
  const TWICE: Files = {
    'spec.c4': 'specification {\n  element box\n  tag hot\n}\n',
    'other.c4': 'specification {\n  element box\n  tag hot\n}\n',
  };

  it.each([
    ['an invalid new element kind name', FILES, (m: LikeC4Mutator) => m.renameKind('element', 'box', 'self'), 'newName'],
    ['a new element kind name with a dot', FILES, (m: LikeC4Mutator) => m.renameKind('element', 'box', 'a.b'), 'newName'],
    ['an invalid new tag name', FILES, (m: LikeC4Mutator) => m.renameTag('hot', '1x'), 'newName'],
    ['a new kind name already declared for the type', FILES, (m: LikeC4Mutator) => m.renameKind('element', 'box', 'taken'), 'newName'],
    ['a new tag name already declared', FILES, (m: LikeC4Mutator) => m.renameTag('hot', 'cold'), 'newName'],
    ['a rename of an undeclared kind', FILES, (m: LikeC4Mutator) => m.renameKind('relationship', 'box', 'crate'), 'name'],
    ['a rename of an undeclared tag', FILES, (m: LikeC4Mutator) => m.renameTag('warm', 'hotter'), 'name'],
    ['a kind type that is not one', FILES, (m: LikeC4Mutator) => m.renameKind('view' as KindType, 'box', 'crate'), 'type'],
    ['a rename of a kind declared twice', TWICE, (m: LikeC4Mutator) => m.renameKind('element', 'box', 'crate'), 'name'],
    ['a rename of a tag declared twice', TWICE, (m: LikeC4Mutator) => m.renameTag('hot', 'warm'), 'name'],
    ['a removal of a kind declared twice', TWICE, (m: LikeC4Mutator) => m.removeKind('element', 'box'), 'name'],
    ['a removal of a tag declared twice', TWICE, (m: LikeC4Mutator) => m.removeTag('hot'), 'name'],
    ['a removal with a kind type that is not one', FILES, (m: LikeC4Mutator) => m.removeKind('view' as KindType, 'box'), 'type'],
    ['a new tag name with a comment', FILES, (m: LikeC4Mutator) => m.renameTag('hot', 'x // c'), 'newName'],
    ['a new kind name with a comment', FILES, (m: LikeC4Mutator) => m.renameKind('relationship', 'uses', 'a b2 // c'), 'newName'],
  ] as const)('rejects %s', (_label, files, write, field) => {
    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, () => write(m), field);
  });

  it.each([
    ['kind', (m: LikeC4Mutator) => m.removeKind('deploymentNode', 'box')],
    ['tag', (m: LikeC4Mutator) => m.removeTag('box')],
  ] as const)('rejects the removal of an undeclared %s with a plain InvalidWriteError', (_label, write) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const error = expectRejected(m, () => write(m), 'name');
    expect(error).not.toBeInstanceOf(ReferencedRemovalError);
  });
});

// ----- text kept as written --------------------------------------------------

describe('text kept as written (row 127)', SLOW, () => {
  const FILES = (tag: string, kind: string): Files => ({
    'spec.c4': `specification {\n  element sys\n  element ${kind}\n  tag ${tag} {\n    color #22aa66\n  }\n}\n`,
    'model.c4':
      `model {\n  a = sys 'A' {\n    #${tag}\n    description 'see #old and old'\n  }\n  ${kind} b 'B' {\n    description '''\n      **#old** old\n    '''\n  }\n}\n`,
  });

  it('keeps the color block of a renamed tag and #old inside strings', async () => {
    const before = FILES('old', 'old');
    const m = LikeC4Mutator.fromFiles(before);
    m.renameTag('old', 'fresh');
    const after = m.serialize();
    expect(after).toEqual(FILES('fresh', 'old'));
    await expectAcceptedWrite(before, after);
  });

  it('rewrites the kind token of a kind-first declaration and keeps its name and strings', async () => {
    const before = FILES('old', 'old');
    const m = LikeC4Mutator.fromFiles(before);
    m.renameKind('element', 'old', 'fresh');
    const after = m.serialize();
    expect(after).toEqual(FILES('old', 'fresh'));
    await expectAcceptedWrite(before, after);
    expect(m.getElement('b')).toMatchObject({ kind: 'fresh' });
  });
});

/** `{ file, line, column }` (1-based) of `needle` on the first line of `files[file]` that holds `lineText`. */
function place(files: Files, file: string, lineText: string, needle: string): { file: string; line: number; column: number } {
  const lines = files[file]!.split('\n');
  const index = lines.findIndex((l) => l.includes(lineText));
  if (index < 0 || !lines[index]!.includes(needle)) throw new Error(`test input: '${needle}' on '${lineText}' not found in ${file}`);
  return { file, line: index + 1, column: lines[index]!.indexOf(needle) + 1 };
}

describe('a rename and a removal leave the other tags (rows 118, 121)', SLOW, () => {
  const FILES = (tag: string): Files => ({
    'spec.c4': `specification {\n  element sys\n  tag ${tag}\n  tag other\n}\n`,
    'model.c4': `model {\n  a = sys 'A' {\n    #${tag} #other\n  }\n  b = sys 'B' {\n    #other\n  }\n}\n`,
  });

  it('renames one tag and keeps another used next to it', async () => {
    const before = FILES('old');
    const m = LikeC4Mutator.fromFiles(before);
    m.renameTag('old', 'fresh');
    const after = m.serialize();
    expect(after).toEqual(FILES('fresh'));
    await expectAcceptedWrite(before, after);
  });

  it('removes an unused tag while another tag is used', async () => {
    const before: Files = {
      'spec.c4': 'specification {\n  element sys\n  tag spare\n  tag other\n}\n',
      'model.c4': "model {\n  a = sys 'A' {\n    #other\n  }\n}\n",
    };
    const m = LikeC4Mutator.fromFiles(before);
    m.removeTag('spare');
    const after = m.serialize();
    expect(after).toEqual({ ...before, 'spec.c4': 'specification {\n  element sys\n  tag other\n}\n' });
    await expectAcceptedWrite(before, after);
  });

  it('removes an unused tag x while the element kind x is used', async () => {
    const before: Files = {
      'spec.c4': 'specification {\n  element sys\n  element x\n  tag x\n}\n',
      'model.c4': "model {\n  m = x 'M'\n}\nviews {\n  view ev {\n    include element.kind = x\n  }\n}\n",
    };
    const m = LikeC4Mutator.fromFiles(before);
    m.removeTag('x');
    const after = m.serialize();
    expect(after).toEqual({ ...before, 'spec.c4': 'specification {\n  element sys\n  element x\n}\n' });
    await expectAcceptedWrite(before, after);
  });
});

describe('the D78 matrix without a condition on the shared name (row 123)', SLOW, () => {
  it('accepts the element kind rename when the only condition names another kind', async () => {
    const before = sharedVm('vm', 'vm', 'ev', () => 'include * where kind is sys');
    const m = LikeC4Mutator.fromFiles(before);
    m.renameKind('element', 'vm', 'other');
    const after = m.serialize();
    expect(after).toEqual(sharedVm('other', 'vm', 'ev', () => 'include * where kind is sys'));
    await expectAcceptedWrite(before, after);
  });

  /** The outcome of `write` on `files`: the rejected field, or the files written. */
  const outcome = (files: Files, write: (m: LikeC4Mutator) => unknown): { field: string } | { files: Files } => {
    const m = LikeC4Mutator.fromFiles(files);
    try {
      write(m);
    } catch (err) {
      expect(err).toBeInstanceOf(InvalidWriteError);
      return { field: (err as InvalidWriteError).field };
    }
    return { files: m.serialize() };
  };

  it('a global condition naming the new name has the outcome of the same condition in an element view (lc4m-15.32.1 D184)', () => {
    const rename = (m: LikeC4Mutator): unknown => m.renameKind('element', 'vm', 'other');
    // The paired control: the condition in the element view `ev`.
    const inView = outcome(sharedVm('vm', 'vm', 'ev', () => 'include * where kind is other'), rename);
    const inGlobal = outcome({ ...sharedVm('vm', 'vm', undefined, () => ''), 'global.c4': 'global {\n  predicateGroup g {\n    include * where kind is other\n  }\n}\n' }, rename);
    // Both reject the rename on name: after it, `where kind is other` would select the element kind other and the deployment node kind vm by their names alike (D78).
    expect(inView).toEqual({ field: 'name' });
    expect(inGlobal).toEqual(inView);
  });

  it('rejects the rename on newName when a global condition names the new name of the other type, relating the condition', () => {
    const files: Files = {
      ...sharedVm('app', 'vm', undefined, () => ''),
      'global.c4': 'global {\n  predicateGroup g {\n    include * where kind is vm\n  }\n}\n',
    };
    const m = LikeC4Mutator.fromFiles(files);
    const error = expectRejected(m, () => m.renameKind('element', 'app', 'vm'), 'newName');
    expect(error.related).toEqual([{ file: 'global.c4', line: 3, column: 21, construct: 'where-condition' }]);
  });
});

describe('kind names in globals and in unrecovered text (row 122; lc4m-15.32.1 row 54, D184)', SLOW, () => {
  const SPEC = 'specification {\n  element sys\n  element old\n  deploymentNode vm\n  tag hot\n}\n';

  it('a deployment node kind in unrecovered text rejects the rename on name and lists the use on removal', () => {
    const files: Files = { 'spec.c4': SPEC, 'model.c4': "model {\n  a = sys 'A'\n  a -> -> vm\n}\n" };
    const m = LikeC4Mutator.fromFiles(files);
    expectRejected(m, () => rename(m, 'deploymentNode', 'vm', 'fresh'), 'name');
    const error = expectReferencedRemoval(m, () => remove(m, 'deploymentNode', 'vm'), 'name');
    expect(error.references).toEqual([{ ...place(files, 'model.c4', 'a -> -> vm', 'vm'), role: 'unrecovered', cascadable: false }]);
  });

  it('a refused kind removal preserves subsequent import-name checks in both workspace modes', async () => {
    const model = 'app/model.c4';
    const provider = 'provider/model.c4';
    const source = "import remote from 'provider'\n" + SPEC + 'model {\n  client = sys\n}\n';
    const add = (mutator: LikeC4Mutator) => mutator.addElement(null, { name: 'remote', kind: 'sys', file: model });
    const refuseRemoval = (mutator: LikeC4Mutator) => {
      const error = expectReferencedRemoval(mutator, () => mutator.removeKind('element', 'sys'), 'name');
      expect(error.references).toMatchObject([{ file: model, role: 'declaration:element', cascadable: false }]);
    };

    const flatFiles = { [model]: source };
    const flat = LikeC4Mutator.fromFiles(flatFiles);
    expect(flat.listImports()).toMatchObject([{ file: model, items: [{ name: 'remote', target: null }] }]);
    const flatControl = LikeC4Mutator.fromFiles(flatFiles);
    expectRejected(flatControl, () => add(flatControl), 'name');
    refuseRemoval(flat);
    expectRejected(flat, () => add(flat), 'name');
    expect(flat.serialize()).toEqual(flatFiles);

    const files = {
      ...flatFiles,
      [provider]: 'specification { element sys }\nmodel { remote = sys }\n',
    };
    const configs = {
      'app/likec4.config.json': '{name:"app"}',
      'provider/likec4.config.json': '{name:"provider"}',
    };
    const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
    const control = workspace.bind('app');
    expect(add(control)).toBe('remote');

    const bound = workspace.bind('app');
    const imports = bound.listImports().map(({ items }) => items.map(({ target }) => target));
    expect(imports).toMatchObject([[{ file: provider, fqn: '@provider.remote' }]]);
    refuseRemoval(bound);
    expect(bound.serialize()).toEqual(files);
    expect(bound.getElement('remote')).toBeNull();
    expect(add(bound)).toBe('remote');
    expect(bound.serialize()).toEqual(control.serialize());
    expect(bound.serialize()[provider]).toBe(files[provider]);
    expect(bound.getElement('remote')).toMatchObject({ fqn: 'remote', kind: 'sys' });
    expect(bound.listImports().map(({ items }) => items.map(({ target }) => target))).toEqual(imports);
    await expectValidLikeC4(bound.serialize(), { configuredProjects: [
      { root: 'app', config: { name: 'app' }, members: [model] },
      { root: 'provider', config: { name: 'provider' }, members: [provider] },
    ] });
  });

  // Inside `global { }` the places are modelled: the rename rewrites them, the removal lists them with their definition.
  const CASES: Array<[string, 'element' | 'deploymentNode' | 'tag', string, Files, Array<[string, string, string, RemovalReference['role'], string]>, Array<[string, string]>]> = [
    [
      'an element kind in a global where kind condition',
      'element',
      'old',
      { 'spec.c4': SPEC, 'model.c4': "model {\n  a = sys 'A'\n}\nglobal {\n  predicateGroup g {\n    include * where kind is old\n  }\n}\n" },
      [['model.c4', 'where kind is old', 'old', 'where-kind:predicate', 'g']],
      [['where kind is old', 'where kind is fresh']],
    ],
    [
      'an element kind in a global element.kind and where kind condition',
      'element',
      'sys',
      {
        'spec.c4': SPEC.replace('  element sys\n', '  element sys\n  element unused\n'),
        'model.c4': "model {\n  a = unused 'A'\n}\nglobal {\n  predicateGroup g1 {\n    include element.kind = sys\n  }\n  predicateGroup g2 {\n    include * where kind is sys\n  }\n}\n",
      },
      [
        ['model.c4', 'element.kind = sys', 'sys', 'element.kind:predicate', 'g1'],
        ['model.c4', 'where kind is sys', 'sys', 'where-kind:predicate', 'g2'],
      ],
      [['element.kind = sys', 'element.kind = fresh'], ['where kind is sys', 'where kind is fresh']],
    ],
    [
      'a deployment node kind in a global where kind condition',
      'deploymentNode',
      'vm',
      { 'spec.c4': SPEC, 'model.c4': "model {\n  a = sys 'A'\n}\nglobal {\n  predicateGroup g {\n    include * where kind is vm\n  }\n}\n" },
      [['model.c4', 'where kind is vm', 'vm', 'where-kind:predicate', 'g']],
      [['where kind is vm', 'where kind is fresh']],
    ],
    [
      'a tag at two places in global predicates',
      'tag',
      'hot',
      {
        'spec.c4': SPEC,
        'model.c4': "model {\n  a = sys 'A'\n}\nglobal {\n  predicateGroup g1 {\n    include * where tag is #hot\n  }\n  predicateGroup g2 {\n    include * where tag is not #hot\n  }\n}\n",
      },
      [
        ['model.c4', 'where tag is #hot', '#hot', 'where-tag:predicate', 'g1'],
        ['model.c4', 'where tag is not #hot', '#hot', 'where-tag:predicate', 'g2'],
      ],
      [['where tag is #hot', 'where tag is #fresh'], ['where tag is not #hot', 'where tag is not #fresh']],
    ],
  ];

  it.each(CASES)('%s: the removal lists every use with its definition', (_, type, name, files, uses) => {
    const m = LikeC4Mutator.fromFiles(files);
    const error = expectReferencedRemoval(m, () => remove(m, type, name), 'name');
    expect(error.references).toEqual(
      uses.map(([file, line, needle, role, definition]) => ({ ...place(files, file, line, needle), role, cascadable: false, global: { type: 'predicateGroup', name: definition } })),
    );
  });

  it.each(CASES)('%s: the rename rewrites every use', async (_, type, name, files, _uses, rewrites) => {
    await expectValidLikeC4(files);
    const m = LikeC4Mutator.fromFiles(files);
    rename(m, type, name, 'fresh');
    const after = m.serialize();
    const declaration = type === 'tag' ? `  tag ${name}\n` : type === 'element' ? `  element ${name}\n` : `  deploymentNode ${name}\n`;
    expect(after).toEqual({
      'spec.c4': files['spec.c4']!.replace(declaration, declaration.replace(name, 'fresh')),
      'model.c4': rewrites.reduce((text, [from, to]) => text.replace(from, to), files['model.c4']!),
    });
    await expectAcceptedWrite(files, after);
  });
});

describe('the order of the uses a removal lists (row 120)', SLOW, () => {
  it('lists the uses in LikeC4 document order, then by position, unmodelled ones included', () => {
    // Loaded as views10, views2: LikeC4 orders views2 first.
    const files: Files = {
      'views10.c4': 'views {\n  view a {\n    include element.kind = old\n  }\n}\n',
      'views2.c4': 'global {\n  predicateGroup g {\n    include element.kind = old\n  }\n}\nviews {\n  view b {\n    include element.kind = old\n  }\n}\n',
      'spec.c4': 'specification {\n  element sys\n  element old\n}\nmodel {\n  x = sys\n}\n',
    };
    const m = LikeC4Mutator.fromFiles(files);
    const error = expectReferencedRemoval(m, () => m.removeKind('element', 'old'), 'name');
    expect(error.references).toEqual([
      { file: 'views2.c4', line: 3, column: 28, role: 'element.kind:predicate', cascadable: false, global: { type: 'predicateGroup', name: 'g' } },
      { file: 'views2.c4', line: 8, column: 28, role: 'element.kind:predicate', cascadable: false, view: 'b' },
      { file: 'views10.c4', line: 3, column: 28, role: 'element.kind:predicate', cascadable: false, view: 'a' },
    ]);
  });
});

describe('an edit the file would not parse after (row 126)', () => {
  // The specification file has a stray closing brace, so the edited file would not parse.
  const BROKEN: Files = {
    'spec.c4': 'specification {\n  element box\n  element spare\n  tag hot\n}\n}\n',
    'model.c4': "model {\n  a = box 'A'\n}\n",
  };
  it.each([
    ['renameKind', (m: LikeC4Mutator) => m.renameKind('element', 'box', 'crate'), 'newName'],
    ['renameTag', (m: LikeC4Mutator) => m.renameTag('hot', 'warm'), 'newName'],
    ['removeKind', (m: LikeC4Mutator) => m.removeKind('element', 'spare'), 'name'],
  ] as const)('refuses %s on %s', (_, write, field) => {
    const m = LikeC4Mutator.fromFiles(BROKEN);
    // P: the loaded file does not parse.
    expect(m.validate().length).toBeGreaterThan(0);
    expectRejected(m, () => write(m), field);
  });
});

// ----- tag uses with text between `#` and the name (lc4m-71) -----------------

/** The gap of the place tests: a comment that holds `#old`, a line break, a line comment and indentation. */
const GAP = ' /* #old */\n// keep old\n    ';

/** The forms of a tag predicate: its construct, the positive form first, then the negated ones. */
const TAG_PREDICATES: Array<{ label: string; role: string; forms: Array<[string, (n: string) => string]> }> = [
  {
    label: 'element.tag',
    role: 'element.tag:predicate',
    forms: [
      ['=', (n) => `element.tag = ${n}`],
      ['!=', (n) => `element.tag != ${n}`],
      ['!==', (n) => `element.tag !== ${n}`],
    ],
  },
  ...([
    ['where tag of an element', 'where-tag:predicate', '*', 'tag'],
    ['where tag of a relation', 'relation-where-tag:predicate', '* -> *', 'tag'],
    ['where source.tag', 'participant-tag:predicate', '* -> *', 'source.tag'],
    ['where target.tag', 'participant-tag:predicate', '* -> *', 'target.tag'],
  ] as const).map(([label, role, subject, operand]) => ({
    label,
    role,
    forms: [
      ['is', (n) => `${subject} where ${operand} is ${n}`],
      ['is not', (n) => `${subject} where ${operand} is not ${n}`],
      ['!==', (n) => `${subject} where ${operand} !== ${n}`],
      ['not (… is …)', (n) => `${subject} where not (${operand} is ${n})`],
    ] as Array<[string, (n: string) => string]>,
  })),
];

/** A context of a predicate: `views` or `global` writes the rule into its block. */
interface PredicateContext extends Pick<PlaceCase, 'view' | 'definition'> {
  name: string;
  views?: (rule: string) => string;
  global?: (rule: string) => string;
}

const ELEMENT_VIEW: PredicateContext = { name: 'an element view', view: 'v', views: (rule) => view(`    include *\n    ${rule}\n`) };
const CONTEXTS_WITH_EXCLUDE: PredicateContext[] = [
  { name: 'a group', view: 'v', views: (rule) => view(`    group 'G' {\n      include *\n      ${rule}\n    }\n`) },
  { name: 'a deployment view', view: 'dv', views: (rule) => `  deployment view dv {\n    include prod\n    ${rule}\n  }\n` },
  {
    name: 'a global predicateGroup',
    definition: { type: 'predicateGroup', name: 'g' },
    global: (rule) => `  predicateGroup g {\n    include *\n    ${rule}\n  }\n`,
  },
];
const CONTEXTS_WITHOUT_EXCLUDE: PredicateContext[] = [
  { name: 'a dynamic view', view: 'dv', views: (rule) => `  dynamic view dv {\n    ${rule}\n    a -> b\n  }\n` },
  {
    name: 'a global dynamicPredicateGroup',
    definition: { type: 'dynamicPredicateGroup', name: 'g' },
    global: (rule) => `  dynamicPredicateGroup g {\n    include *\n    ${rule}\n  }\n`,
  },
];

const STYLE_BODY = '{\n      color red\n    }';

/** Every tag place of the specification guide, with each owner, view type, direction and negated form. */
const TAG_PLACES: PlaceCase[] = [
  ...PLACES.filter((place) => place.type === 'tag' && /^(tags:|element\.tag:(style|rank)-target$)/.test(place.role)),
  // tags lists of the owners `PLACES` leaves out
  ...([
    { label: 'relationship tags in the header', role: 'tags:relationship', model: (n) => `  b -> a 'tagged' ${n}\n` },
    { label: 'deployment relationship tags in the header', role: 'tags:deployment-relationship', deployment: (n) => `  prod.ib -> prod.ia 'back' ${n}\n` },
    { label: 'dynamic view tags', role: 'tags:view', view: 'dv', views: (n) => `  dynamic view dv {\n    ${n}\n    a -> b\n  }\n` },
    { label: 'deployment view tags', role: 'tags:view', view: 'dv', views: (n) => `  deployment view dv {\n    ${n}\n    include prod\n  }\n` },
    { label: 'extend relationship tags', role: 'tags:extend', model: (n) => `  extend a -[uses]-> b 'calls' {\n    ${n}\n  }\n` },
    { label: 'extend deployment node tags', role: 'tags:extend', deployment: (n) => `  extend prod {\n    ${n}\n  }\n` },
    { label: 'relationship kind default tags', role: 'tags:kind-default', spec: (n) => `  relationship tagged {\n    ${n}\n  }\n` },
    { label: 'deployment node kind default tags', role: 'tags:kind-default', spec: (n) => `  deploymentNode tagged {\n    ${n}\n  }\n` },
  ] as Array<Omit<PlaceCase, 'type' | 'negated'>>).map((place): PlaceCase => ({ ...place, type: 'tag', negated: false })),
  // predicates: every form in both directions in an element view, a positive and a negated form elsewhere
  ...TAG_PREDICATES.flatMap(({ label, role, forms }): PlaceCase[] => {
    const at = ({ name, views, global, ...context }: PredicateContext, direction: 'include' | 'exclude', index: number): PlaceCase => {
      const [form, expression] = forms[index]!;
      return {
        ...context,
        label: `${label} ${form} in an ${direction} of ${name}`,
        type: 'tag',
        role,
        negated: index > 0,
        ...(views && { views: (n) => views(`${direction} ${expression(n)}`) }),
        ...(global && { global: (n) => global(`${direction} ${expression(n)}`) }),
      };
    };
    return [
      ...forms.flatMap((_, index) => [at(ELEMENT_VIEW, 'include', index), at(ELEMENT_VIEW, 'exclude', index)]),
      ...CONTEXTS_WITH_EXCLUDE.flatMap((context) => [at(context, 'include', 0), at(context, 'exclude', 1)]),
      ...CONTEXTS_WITHOUT_EXCLUDE.flatMap((context) => [at(context, 'include', 0), at(context, 'include', 1)]),
    ];
  }),
  // style and rank targets `PLACES` leaves out
  ...([
    { label: 'style target in an element view', negated: false, view: 'v', views: (n) => view(`    include *\n    style element.tag = ${n} ${STYLE_BODY}\n`) },
    { label: 'style target !== in an element view', negated: true, view: 'v', views: (n) => view(`    include *\n    style element.tag !== ${n} ${STYLE_BODY}\n`) },
    { label: 'style target in a dynamic view', negated: false, view: 'dv', views: (n) => `  dynamic view dv {\n    a -> b\n    style element.tag = ${n} ${STYLE_BODY}\n  }\n` },
    { label: 'style target in a deployment view', negated: false, view: 'dv', views: (n) => `  deployment view dv {\n    include prod\n    style element.tag = ${n} ${STYLE_BODY}\n  }\n` },
    { label: 'target of a global style', negated: false, definition: { type: 'style', name: 'g' }, global: (n) => `  style g element.tag = ${n} {\n    color red\n  }\n` },
    { label: 'target in a global styleGroup', negated: false, definition: { type: 'styleGroup', name: 'g' }, global: (n) => `  styleGroup g {\n    style element.tag = ${n} ${STYLE_BODY}\n  }\n` },
  ] as Array<Omit<PlaceCase, 'type' | 'role'>>).map((place): PlaceCase => ({ ...place, type: 'tag', role: 'element.tag:style-target' })),
  {
    label: 'element.tag !== as a rank target',
    type: 'tag',
    role: 'element.tag:rank-target',
    negated: true,
    view: 'v',
    views: (n) => view(`    include *\n    rank same {\n      element.tag !== ${n}\n    }\n`),
  },
];

/** The file and offset of the one `needle` in `files`. */
function only(files: Files, needle: string): { file: string; offset: number } {
  const found = Object.entries(files).flatMap(([file, text]) => (text.includes(needle) ? [{ file, offset: text.indexOf(needle), last: text.lastIndexOf(needle) }] : []));
  if (found.length !== 1 || found[0]!.offset !== found[0]!.last) throw new Error(`test input: '${needle}' is not written exactly once`);
  return { file: found[0]!.file, offset: found[0]!.offset };
}

/** LikeC4's reference at the exact position of the gapped `#` of `files`. */
async function linkedAtGap(files: Files): Promise<{ role: string; target: string | null; negated: boolean } | undefined> {
  const { file, offset } = only(files, `#${GAP}`);
  const linked = (await linkedKindReferences(files)).find((r) => r.file === file && r.offset === offset);
  return linked && { role: `${linked.place.construct}:${linked.place.context}`, target: linked.target, negated: linked.negated };
}

describe('renameTag at every tag place with a gap (lc4m-71 row 2)', SLOW, () => {
  it.each(TAG_PLACES.map((place) => [place.label, place] as const))('%s', async (_label, place) => {
    const before = workspace(place, 'old', true, GAP);
    // P: the input is valid and LikeC4 links the gapped use, at its place, to `old`.
    await expectValidLikeC4(before);
    expect(await linkedAtGap(before)).toEqual({ role: place.role, target: 'old', negated: place.negated });

    const m = LikeC4Mutator.fromFiles(before);
    m.renameTag('old', 'fresh');
    const after = m.serialize();
    expect(after).toEqual(workspace(place, 'fresh', true, GAP));
    await expectValidLikeC4(after);
    expect(await linkedAtGap(after)).toEqual({ role: place.role, target: 'fresh', negated: place.negated });
  });
});

describe('removeTag and removeBlock with a gapped use at every tag place (lc4m-71 row 3)', SLOW, () => {
  /** The kinds the model uses, in a block of their own. */
  const KINDS = 'specification {\n  element sys\n  deploymentNode env\n  relationship uses\n  tag base\n}\n';
  /** The workspace of `place` where the second specification block holds only the tag and, for a kind default, its unused kind. */
  const apart = (place: PlaceCase, gap = ''): Files => ({
    ...workspace(place, 'old', false, gap),
    'spec.c4': `${KINDS}specification {\n  tag old\n${place.spec?.(written('tag', 'old', gap)) ?? ''}}\n`,
  });

  it.each(TAG_PLACES.map((place) => [place.label, place] as const))('%s', (_label, place) => {
    const gapped = apart(place, GAP);
    const { file, offset } = only(gapped, `#${GAP}`);
    const record: RemovalReference = {
      file,
      line: gapped[file]!.slice(0, offset).split('\n').length,
      column: column(gapped[file]!, offset),
      role: place.role as RemovalReference['role'],
      cascadable: false,
      ...(place.view !== undefined && { view: place.view }),
      ...(place.definition && { global: place.definition }),
    };
    for (const files of [gapped, apart(place)]) {
      const m = LikeC4Mutator.fromFiles(files);
      expect(expectReferencedRemoval(m, () => m.removeTag('old'), 'name').references).toEqual([record]);
      const removeBlock = (): unknown => m.removeBlock('specification', { file: 'spec.c4', index: 1 });
      if (place.role === 'tags:kind-default') {
        // The only use lies inside the removed block.
        removeBlock();
        expect(m.serialize()).toEqual({ ...files, 'spec.c4': KINDS });
      } else {
        expect(expectReferencedRemoval(m, removeBlock, 'block').references).toEqual([record]);
      }
    }
  });
});

describe('each form of the gap (lc4m-71 row 4)', SLOW, () => {
  const GAPS: Array<[string, string]> = [
    ['a space', ' '],
    ['a tab', '\t'],
    ['a line break', '\n'],
    ['a CRLF line break', '\r\n'],
    ['a block comment', '/* keep */'],
    ['a block comment between spaces', ' /* keep */ '],
    ['a line comment', ' // keep\n'],
    ['two comments and line breaks', ' /* one */\n    // two\n    '],
    ['a comment with the name', ' /* #old old */ '],
  ];
  const list = (gap: string, name: string): Files => ({
    'spec.c4': `specification {\n  element sys\n}\nspecification {\n  tag ${name}\n}\n`,
    'model.c4': `model {\n  a = sys 'A' {\n    #${gap}${name}\n  }\n}\n`,
  });
  const condition = (gap: string, name: string): Files => ({
    'spec.c4': `specification {\n  element sys\n  tag ${name}\n}\n`,
    'model.c4': `model {\n  a = sys 'A'\n}\nviews {\n  view v {\n    include * where tag is #${gap}${name}\n  }\n}\n`,
  });
  const listUse: RemovalReference = { file: 'model.c4', line: 3, column: 5, role: 'tags:element', cascadable: false };
  const conditionUse: RemovalReference = { file: 'model.c4', line: 6, column: 28, role: 'where-tag:predicate', cascadable: false, view: 'v' };

  it.each(GAPS)('%s: the rename keeps it and the removal lists the use at its #', (_label, gap) => {
    for (const [files, use] of [[list, listUse], [condition, conditionUse]] as const) {
      const m = LikeC4Mutator.fromFiles(files(gap, 'old'));
      expect(expectReferencedRemoval(m, () => m.removeTag('old'), 'name').references).toEqual([use]);
      m.renameTag('old', 'fresh');
      expect(m.serialize()).toEqual(files(gap, 'fresh'));
    }
  });

  it.each([['no gap', ''], ...GAPS])('%s: the block that declares the tag is not removed', (_label, gap) => {
    const m = LikeC4Mutator.fromFiles(list(gap, 'old'));
    const error = expectReferencedRemoval(m, () => m.removeBlock('specification', { file: 'spec.c4', index: 1 }), 'block');
    expect(error.references).toEqual([listUse]);
  });
});

describe('a gapped tag beside other tags (lc4m-71 row 5)', SLOW, () => {
  const before: Files = {
    'spec.c4':
      "specification {\n  element sys\n  tag old\n  tag other\n}\nmodel {\n  a = sys 'A' {\n    # /* keep */ old, #other, #old\n  }\n}\n",
    'model.c4':
      "model {\n  b = sys 'B' {\n    # /* old */ other #old /* old tail */, #\n      old\n  }\n  c = sys 'C' {\n    #\n    third\n  }\n" +
      "  d = sys 'D' {\n    # /* old */ fresh\n  }\n  e = sys 'E' {\n    #old\n  }\n}\n",
  };
  const targets = async (files: Files): Promise<Array<[string, string | null]>> =>
    (await linkedKindReferences(files)).filter((r) => r.kindType === 'tag').map((r) => [r.file, r.target]);

  it('renames every use of the tag in both files and leaves the other and the undeclared tags', async () => {
    // P: LikeC4 resolves neither `third` nor `fresh` before the rename.
    expect(await targets(before)).toEqual([
      ['spec.c4', 'old'], ['spec.c4', 'other'], ['spec.c4', 'old'],
      ['model.c4', 'other'], ['model.c4', 'old'], ['model.c4', 'old'], ['model.c4', null], ['model.c4', null], ['model.c4', 'old'],
    ]);
    const m = LikeC4Mutator.fromFiles(before);
    const { changedFiles } = m.renameTag('old', 'fresh');
    expect([...changedFiles].sort()).toEqual(['model.c4', 'spec.c4']);
    const after = m.serialize();
    expect(after).toEqual({
      'spec.c4':
        "specification {\n  element sys\n  tag fresh\n  tag other\n}\nmodel {\n  a = sys 'A' {\n    # /* keep */ fresh, #other, #fresh\n  }\n}\n",
      'model.c4':
        "model {\n  b = sys 'B' {\n    # /* old */ other #fresh /* old tail */, #\n      fresh\n  }\n  c = sys 'C' {\n    #\n    third\n  }\n" +
        "  d = sys 'D' {\n    # /* old */ fresh\n  }\n  e = sys 'E' {\n    #fresh\n  }\n}\n",
    });
    expect(await targets(after)).toEqual([
      ['spec.c4', 'fresh'], ['spec.c4', 'other'], ['spec.c4', 'fresh'],
      ['model.c4', 'other'], ['model.c4', 'fresh'], ['model.c4', 'fresh'], ['model.c4', null], ['model.c4', 'fresh'], ['model.c4', 'fresh'],
    ]);
  });
});

describe('a gapped use in a file the project may not edit (lc4m-71 row 6)', () => {
  it('refuses the rename on newName and the removal on name', async () => {
    const files: Files = {
      'app/m.c4': 'specification {\n  element service\n  tag old\n}\nmodel {\n  app = service\n}\n',
      'shared/s.c4': 'views {\n  view v of app {\n    # /* keep */ old\n    include *\n  }\n}\n',
    };
    const workspace = await LikeC4Workspace.fromFiles({
      rootName: 'workspace', files, configs: { 'app/.likec4rc': '{name:"app",include:{paths:["../shared"]}}' },
    });
    const m = workspace.bind('app');
    expectRejected(m, () => m.renameTag('old', 'fresh'), 'newName');
    expect(expectReferencedRemoval(m, () => m.removeTag('old'), 'name').references).toEqual([
      { file: 'shared/s.c4', line: 3, column: 5, role: 'tags:view', cascadable: false, view: 'v' },
    ]);
  });
});

describe('the order of gapped and plain uses a removal lists (lc4m-71 row 7)', () => {
  it('lists each use once, in LikeC4 document order, then by position', () => {
    // Loaded as views10, views2: LikeC4 orders views2 first.
    const files: Files = {
      'views10.c4': 'views {\n  view a {\n    #\n      old, #old\n    include *\n  }\n}\n',
      'views2.c4':
        'global {\n  predicateGroup g {\n    include * where tag is # /* keep */ old\n  }\n}\n' +
        'views {\n  view b {\n    #old\n    include element.tag = #\n      old\n  }\n}\n',
      'spec.c4': 'specification {\n  element sys\n  tag old\n}\nmodel {\n  x = sys\n}\n',
    };
    const m = LikeC4Mutator.fromFiles(files);
    expect(expectReferencedRemoval(m, () => m.removeTag('old'), 'name').references).toEqual([
      { file: 'views2.c4', line: 3, column: 28, role: 'where-tag:predicate', cascadable: false, global: { type: 'predicateGroup', name: 'g' } },
      { file: 'views2.c4', line: 8, column: 5, role: 'tags:view', cascadable: false, view: 'b' },
      { file: 'views2.c4', line: 9, column: 27, role: 'element.tag:predicate', cascadable: false, view: 'b' },
      { file: 'views10.c4', line: 3, column: 5, role: 'tags:view', cascadable: false, view: 'a' },
      { file: 'views10.c4', line: 4, column: 12, role: 'tags:view', cascadable: false, view: 'a' },
    ]);
  });
});

describe('a gapped use of a tag without one declaration (lc4m-71 row 8)', () => {
  it.each([
    ['undeclared', ''],
    ['declared twice', '  tag old\n  tag old\n'],
  ])('%s: the rename and the removal are refused on name', (_label, tags) => {
    const m = LikeC4Mutator.fromFiles({
      'spec.c4': `specification {\n  element sys\n${tags}}\n`,
      'model.c4': "model {\n  a = sys 'A' {\n    # /* keep */ old\n  }\n}\n",
    });
    for (const write of [() => m.renameTag('old', 'fresh'), () => m.removeTag('old')]) {
      expect(expectRejected(m, write, 'name')).not.toBeInstanceOf(ReferencedRemovalError);
    }
  });
});

describe('a comment in the gap names no tag (lc4m-71 row 9)', () => {
  const MODEL = "model {\n  a = sys 'A' {\n    # /* #old */ keep\n  }\n}\n";
  const APART: Files = {
    'spec.c4': 'specification {\n  element sys\n  tag keep\n}\nspecification {\n  tag old\n}\n',
    'model.c4': MODEL,
  };

  it.each([
    ['renameTag', (m: LikeC4Mutator) => m.renameTag('old', 'fresh'), 'specification {\n  tag fresh\n}\n'],
    ['removeTag', (m: LikeC4Mutator) => m.removeTag('old'), 'specification {\n}\n'],
    ['removeBlock', (m: LikeC4Mutator) => m.removeBlock('specification', { file: 'spec.c4', index: 1 }), ''],
  ] as const)('%s of the tag in the comment changes only its declaration', (_label, write, block) => {
    const m = LikeC4Mutator.fromFiles(APART);
    write(m);
    expect(m.serialize()).toEqual({ 'spec.c4': `specification {\n  element sys\n  tag keep\n}\n${block}`, 'model.c4': MODEL });
  });

  it('removeBlock lists the use of the tag the token names', () => {
    const m = LikeC4Mutator.fromFiles({
      'spec.c4': 'specification {\n  element sys\n}\nspecification {\n  tag old\n  tag keep\n}\n',
      'model.c4': MODEL,
    });
    const error = expectReferencedRemoval(m, () => m.removeBlock('specification', { file: 'spec.c4', index: 1 }), 'block');
    expect(error.references).toEqual([{ file: 'model.c4', line: 3, column: 5, role: 'tags:element', cascadable: false }]);
  });
});

describe('kinds beside a gapped tag of the same name (lc4m-71 row 10)', () => {
  const files = (kind: string, relationship: string, spare = '  element spare\n'): Files => ({
    'spec.c4': `specification {\n  element sys\n  element ${kind}\n${spare}  relationship ${relationship}\n  tag old\n}\n`,
    'model.c4':
      `model {\n  a = ${kind} 'A' {\n    # /* old */ old\n  }\n  b = sys 'B'\n  a .${relationship} b 'dotted'\n}\n` +
      `views {\n  view v {\n    include element.kind = ${kind}\n  }\n  dynamic view d {\n    a -[${relationship}]-> b\n    b .${relationship} a\n  }\n}\n`,
  });

  it.each([
    ['the element kind', (m: LikeC4Mutator) => m.renameKind('element', 'old', 'fresh'), files('fresh', 'calls')],
    ['the relationship kind', (m: LikeC4Mutator) => m.renameKind('relationship', 'calls', 'asks'), files('old', 'asks')],
    ['an unused kind, removed,', (m: LikeC4Mutator) => m.removeKind('element', 'spare'), files('old', 'calls', '')],
  ] as const)('a write of %s leaves the tag use as written', (_label, write, after) => {
    const m = LikeC4Mutator.fromFiles(files('old', 'calls'));
    write(m);
    expect(m.serialize()).toEqual(after);
  });

  it('removeKind lists only the uses of the kind', () => {
    const m = LikeC4Mutator.fromFiles(files('old', 'calls'));
    expect(expectReferencedRemoval(m, () => m.removeKind('element', 'old'), 'name').references).toEqual([
      { file: 'model.c4', line: 2, column: 7, role: 'declaration:element', cascadable: false },
      { file: 'model.c4', line: 10, column: 28, role: 'element.kind:predicate', cascadable: false, view: 'v' },
    ]);
  });
});

describe('tag references in a file with a syntax error (lc4m-71 rows 11, 12)', () => {
  const SPEC = 'specification {\n  element s\n}\nspecification {\n  tag old\n}\n';
  const recovered = (form: string, tail = ''): Files => ({ 's.c4': SPEC, 'm.c4': `model {\n  a = s {\n    ${form}\n  }\n}\n${tail}` });
  const at = (role: RemovalReference['role'], line: number, column: number): RemovalReference => ({ file: 'm.c4', line, column, role, cascadable: false });
  const removeBlock = (m: LikeC4Mutator): unknown => m.removeBlock('specification', { file: 's.c4', index: 1 });

  it.each([
    ['# 1old', recovered('# 1old'), at('tags:element', 3, 5), at('syntax-diagnostic', 3, 7)],
    ['## old', recovered('## old'), at('tags:element', 3, 6), at('syntax-diagnostic', 3, 6)],
    ['# /* keep */ old and a stray brace', recovered('# /* keep */ old', '}\n'), at('tags:element', 3, 5), at('syntax-diagnostic', 6, 1)],
  ])('%s is a use of the tag', (_label, files, use, diagnostic) => {
    const m = LikeC4Mutator.fromFiles(files);
    expect(expectReferencedRemoval(m, () => m.removeTag('old'), 'name').references).toEqual([use]);
    expect(expectReferencedRemoval(m, () => removeBlock(m), 'block').references).toEqual([use, diagnostic]);
    expect(expectRejected(m, () => m.renameTag('old', 'fresh'), 'newName')).not.toBeInstanceOf(ReferencedRemovalError);
  });

  it.each([
    ['#', [at('syntax-diagnostic', 4, 3)]],
    ["# 'old'", [at('syntax-diagnostic', 3, 7)]],
    ['# .old', [at('syntax-diagnostic', 3, 7), at('syntax-diagnostic', 4, 3)]],
    ['# /* old */', [at('syntax-diagnostic', 4, 3)]],
  ])('%s is a use of no tag', (form, diagnostics) => {
    const files = recovered(form);
    const m = LikeC4Mutator.fromFiles(files);
    expect(expectReferencedRemoval(m, () => removeBlock(m), 'block').references).toEqual(diagnostics);
    m.renameTag('old', 'fresh');
    expect(m.serialize()).toEqual({ ...files, 's.c4': SPEC.replace('tag old', 'tag fresh') });
    const removing = LikeC4Mutator.fromFiles(files);
    removing.removeTag('old');
    expect(removing.serialize()).toEqual({ ...files, 's.c4': SPEC.replace('  tag old\n', '') });
  });

  it('#1 old is a use of no tag, and its name in unrecovered text is protected as before', () => {
    const m = LikeC4Mutator.fromFiles(recovered('#1 old'));
    expect(expectRejected(m, () => m.renameTag('old', 'fresh'), 'name')).not.toBeInstanceOf(ReferencedRemovalError);
    expect(expectReferencedRemoval(m, () => m.removeTag('old'), 'name').references).toEqual([at('unrecovered', 3, 8)]);
    expect(expectReferencedRemoval(m, () => removeBlock(m), 'block').references).toEqual([
      at('syntax-diagnostic', 3, 6), at('syntax-diagnostic', 3, 8), at('unrecovered', 3, 8), at('syntax-diagnostic', 5, 1),
    ]);
  });
});
