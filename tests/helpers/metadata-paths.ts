import type { LikeC4Mutator } from '../../src/mutator/mutator.js';
import type { MetadataMap } from '../../src/mutator/metadata-ops.js';
import type { MetadataPatch } from '../../src/mutator/metadata-values.js';
import type { LikeC4ModelResult } from './likec4-model.js';

/**
 * The metadata update paths of lc4m-15.81 (US-1, US-2): every public update
 * that patches the metadata of a body.  Each fixture puts one metadata block
 * into one file; the block's lines after the first are indented by
 * {@link MetadataPath.indent}, the indentation of the `metadata` keyword.
 */
export interface MetadataPath {
  readonly name: string;
  /** Indentation of the `metadata` keyword in the fixture. */
  readonly indent: string;
  /** The file holding `block` (its later lines carry their own indentation relative to `indent`). */
  text(block: string): string;
  /** Apply the metadata patch through the path's public update. */
  write(m: LikeC4Mutator, metadata: MetadataPatch): void;
  /** The SDK's effective metadata of the owner. */
  read(m: LikeC4Mutator): MetadataMap | undefined;
  /** LikeC4's metadata of the owner in its own model. */
  native(model: LikeC4ModelResult): Record<string, string | string[]> | undefined;
}

export const FILE = 'model.c4';
export const SPEC = 'specification {\n  element service\n  deploymentNode vm\n}\n';
const ELEMENTS = 'model {\n  x = service\n  y = service\n}\n';

/** `block` with every line after the first indented by `indent`. */
export function indented(block: string, indent: string): string {
  return block.split('\n').map((line, index) => index === 0 || line === '' ? line : indent + line).join('\n');
}

function path(
  name: string, indent: string, wrap: (block: string) => string,
  write: MetadataPath['write'], read: MetadataPath['read'], native: MetadataPath['native'],
): MetadataPath {
  return { name, indent, text: (block) => wrap(indented(block, indent)), write, read, native };
}

export const METADATA_PATHS: readonly MetadataPath[] = [
  path('updateElement', '    ',
    (b) => `${SPEC}model {\n  x = service {\n    ${b}\n  }\n  y = service\n}\n`,
    (m, metadata) => m.updateElement('x', { metadata }),
    (m) => m.getElement('x')?.metadata,
    (model) => model.elements['x']?.metadata),
  path('updateElementExtend', '    ',
    (b) => `${SPEC}model {\n  x = service\n  y = service\n  extend x {\n    ${b}\n  }\n}\n`,
    (m, metadata) => m.updateElementExtend({ fqn: 'x', file: FILE }, { metadata }),
    (m) => m.getElement('x')?.metadata,
    (model) => model.elements['x']?.metadata),
  path('updateRelationship', '    ',
    (b) => `${SPEC}model {\n  x = service\n  y = service\n  x -> y {\n    ${b}\n  }\n}\n`,
    (m, metadata) => m.updateRelationship({ source: 'x', target: 'y' }, { metadata }),
    (m) => m.getRelationships()[0]?.metadata,
    (model) => model.relations[0]?.metadata),
  path('updateRelationshipExtend', '    ',
    (b) => `${SPEC}model {\n  x = service\n  y = service\n  x -> y\n  extend x -> y {\n    ${b}\n  }\n}\n`,
    (m, metadata) => m.updateRelationshipExtend({ source: 'x', target: 'y', file: FILE }, { metadata }),
    (m) => m.getRelationships()[0]?.metadata,
    (model) => model.relations[0]?.metadata),
  path('updateDeploymentNode', '    ',
    (b) => `${SPEC}${ELEMENTS}deployment {\n  vm prod {\n    ${b}\n  }\n}\n`,
    (m, metadata) => m.updateDeploymentNode('prod', { metadata }),
    (m) => m.getDeploymentNode('prod')?.metadata,
    (model) => model.deployments.elements['prod']?.metadata),
  path('updateDeploymentExtend', '    ',
    (b) => `${SPEC}${ELEMENTS}deployment {\n  vm prod\n  extend prod {\n    ${b}\n  }\n}\n`,
    (m, metadata) => m.updateDeploymentExtend({ node: 'prod', file: FILE }, { metadata }),
    (m) => m.getDeploymentNode('prod')?.metadata,
    (model) => model.deployments.elements['prod']?.metadata),
  path('updateDeploymentInstance', '      ',
    (b) => `${SPEC}${ELEMENTS}deployment {\n  vm prod {\n    instanceOf x {\n      ${b}\n    }\n  }\n}\n`,
    (m, metadata) => m.updateDeploymentInstance('prod.x', { metadata }),
    (m) => m.getDeploymentInstance('prod.x')?.metadata,
    (model) => model.deployments.elements['prod.x']?.metadata),
  path('updateDeploymentRelationship', '    ',
    (b) => `${SPEC}${ELEMENTS}deployment {\n  vm prod {\n    instanceOf x\n    instanceOf y\n  }\n  prod.x -> prod.y {\n    ${b}\n  }\n}\n`,
    (m, metadata) => m.updateDeploymentRelationship({ source: { id: 'prod.x' }, target: { id: 'prod.y' } }, { metadata }),
    (m) => m.listDeploymentRelationships()[0]?.metadata,
    (model) => model.deployments.relations[0]?.metadata),
];
