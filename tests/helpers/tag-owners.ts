import type { LikeC4Mutator } from '../../src/mutator/mutator.js';
import type { LikeC4ModelResult } from './likec4-model.js';

/**
 * The owners of a tag list that an existing update replaces or removes
 * (lc4m-15.81 US-4, US-2): declarations, extensions, kinds and views.  Each
 * fixture puts one tag list, `list`, on its own line (or, for a relationship
 * header, at the end of the relationship line) into one file.
 */
export interface TagOwner {
  readonly name: string;
  /** Indentation of the list's line; for a header, of the relationship line. */
  readonly indent: string;
  /** Whether the list is a relationship header list (it grows with a space). */
  readonly header: boolean;
  /** Whether new tags after a one-tag group follow on a space in 0.26.0 (kinds, headers) rather than on a new line. */
  readonly spaced: boolean;
  /** The file holding `list`. */
  text(list: string): string;
  /** Replace the owner's tags through its public update. */
  write(m: LikeC4Mutator, tags: string[]): void;
  /** The SDK's effective tags of the subject the list applies to. */
  read(m: LikeC4Mutator): readonly string[] | null | undefined;
  /** LikeC4's tags of that subject in its own model. */
  native(model: LikeC4ModelResult): readonly string[] | null | undefined;
}

export const TAG_FILE = 'model.c4';

const TAGS = '  tag a\n  tag b\n  tag c\n  tag d\n';

function spec(kinds: { element?: string; relationship?: string; deploymentNode?: string } = {}): string {
  const kind = (keyword: string, name: string, list: string | undefined) =>
    list === undefined ? `  ${keyword} ${name}\n` : `  ${keyword} ${name} {\n    ${list}\n  }\n`;
  return `specification {\n${kind('element', 'service', kinds.element)}${kind('relationship', 'rel', kinds.relationship)}`
    + `${kind('deploymentNode', 'vm', kinds.deploymentNode)}${TAGS}}\n`;
}

const MODEL = 'model {\n  x = service\n  y = service\n}\n';

function owner(
  name: string, indent: string, text: TagOwner['text'], write: TagOwner['write'], read: TagOwner['read'], native: TagOwner['native'],
  { header = false, spaced = header }: { header?: boolean; spaced?: boolean } = {},
): TagOwner {
  return { name, indent, header, spaced, text, write, read, native };
}

const element = { read: (m: LikeC4Mutator) => m.getElement('x')?.tags, native: (model: LikeC4ModelResult) => model.elements['x']?.tags };
const relation = { read: (m: LikeC4Mutator) => m.getRelationships()[0]?.tags, native: (model: LikeC4ModelResult) => model.relations[0]?.tags };
const node = {
  read: (m: LikeC4Mutator) => m.getDeploymentNode('prod')?.tags,
  native: (model: LikeC4ModelResult) => model.deployments.getters['prod']?.tags,
};
const viewTags = { read: (m: LikeC4Mutator) => m.getView('v')?.tags, native: () => undefined };

export const TAG_OWNERS: readonly TagOwner[] = [
  owner('updateElement', '    ',
    (l) => `${spec()}model {\n  x = service {\n    ${l}\n  }\n  y = service\n}\n`,
    (m, tags) => m.updateElement('x', { tags }), element.read, element.native),
  owner('updateDeploymentNode', '    ',
    (l) => `${spec()}${MODEL}deployment {\n  vm prod {\n    ${l}\n  }\n}\n`,
    (m, tags) => m.updateDeploymentNode('prod', { tags }), node.read, node.native),
  owner('updateDeploymentInstance', '      ',
    (l) => `${spec()}${MODEL}deployment {\n  vm prod {\n    instanceOf x {\n      ${l}\n    }\n  }\n}\n`,
    (m, tags) => m.updateDeploymentInstance('prod.x', { tags }),
    (m) => m.getDeploymentInstance('prod.x')?.tags, (model) => model.deployments.getters['prod.x']?.tags),
  owner('updateRelationship header', '  ',
    (l) => `${spec()}model {\n  x = service\n  y = service\n  x -> y 'r' ${l}\n}\n`,
    (m, tags) => m.updateRelationship({ source: 'x', target: 'y' }, { tags }), relation.read, relation.native, { header: true }),
  owner('updateRelationship body', '    ',
    (l) => `${spec()}model {\n  x = service\n  y = service\n  x -> y {\n    ${l}\n  }\n}\n`,
    (m, tags) => m.updateRelationship({ source: 'x', target: 'y' }, { tags }), relation.read, relation.native),
  owner('updateDeploymentRelationship', '    ',
    (l) => `${spec()}${MODEL}deployment {\n  vm prod {\n    instanceOf x\n    instanceOf y\n  }\n  prod.x -> prod.y {\n    ${l}\n  }\n}\n`,
    (m, tags) => m.updateDeploymentRelationship({ source: { id: 'prod.x' }, target: { id: 'prod.y' } }, { tags }),
    (m) => m.listDeploymentRelationships()[0]?.tags, (model) => model.deployments.relations[0]?.tags),
  owner('updateElementExtend', '    ',
    (l) => `${spec()}model {\n  x = service\n  y = service\n  extend x {\n    ${l}\n  }\n}\n`,
    (m, tags) => m.updateElementExtend({ fqn: 'x', file: TAG_FILE }, { tags }), element.read, element.native),
  owner('updateRelationshipExtend', '    ',
    (l) => `${spec()}model {\n  x = service\n  y = service\n  x -> y\n  extend x -> y {\n    ${l}\n  }\n}\n`,
    (m, tags) => m.updateRelationshipExtend({ source: 'x', target: 'y', file: TAG_FILE }, { tags }), relation.read, relation.native),
  owner('updateDeploymentExtend', '    ',
    (l) => `${spec()}${MODEL}deployment {\n  vm prod\n  extend prod {\n    ${l}\n  }\n}\n`,
    (m, tags) => m.updateDeploymentExtend({ node: 'prod', file: TAG_FILE }, { tags }), node.read, node.native),
  owner('updateKind element', '    ',
    (l) => `${spec({ element: l })}${MODEL}`,
    (m, tags) => m.updateKind('element', 'service', { tags }), element.read, element.native, { spaced: true }),
  owner('updateKind relationship', '    ',
    (l) => `${spec({ relationship: l })}model {\n  x = service\n  y = service\n  x -[rel]-> y\n}\n`,
    (m, tags) => m.updateKind('relationship', 'rel', { tags }), relation.read, relation.native, { spaced: true }),
  owner('updateKind deploymentNode', '    ',
    (l) => `${spec({ deploymentNode: l })}${MODEL}deployment {\n  vm prod\n}\n`,
    (m, tags) => m.updateKind('deploymentNode', 'vm', { tags }), node.read, node.native, { spaced: true }),
  owner('updateView', '    ',
    (l) => `${spec()}${MODEL}views {\n  view v {\n    ${l}\n    include *\n  }\n}\n`,
    (m, tags) => m.updateView('v', { tags }), viewTags.read, viewTags.native),
];
