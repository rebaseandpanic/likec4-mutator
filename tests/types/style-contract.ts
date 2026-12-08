/**
 * Compile-time contract between the public element style type and the test
 * oracle (checked by `npm run lint`, never run): the library's
 * `ElementStyle` and `RelationshipStyle` must be assignable to the shapes
 * `expectElementStylesAgreeWithLikeC4` and `expectRelationshipsAgreeWithLikeC4`
 * read, so that the oracle compares every field the library publishes.
 */
import type { ElementStyle, LikeC4Mutator, RelationshipStyle } from '../../src/index.js';
import type { ReportedElementStyle, ReportedRelationshipStyle } from '../helpers/likec4-model.js';

/** Compiles only when `A` is assignable to `B`. */
type Assignable<A extends B, B> = A;

export type StyleContract = [
  Assignable<ElementStyle, ReportedElementStyle>,
  Assignable<RelationshipStyle, ReportedRelationshipStyle>,
  Assignable<Pick<ReportedElementStyle, 'sizing'>, Pick<ElementStyle, 'sizing'>>,
  Assignable<Pick<ElementStyle, 'sizing'>, Pick<ReportedElementStyle, 'sizing'>>,
];

export function declarationStyleContracts(mutator: LikeC4Mutator): void {
  const selector = { source: 'a', target: 'b' };
  const deployment = { source: { id: 'west' }, target: { id: 'east' } };
  mutator.updateElement('a', { style: { opacity: null } });
  mutator.updateDeploymentNode('west', { style: { multiple: null } });
  mutator.updateDeploymentInstance('west.a', { style: { icon: null } });
  mutator.updateRelationship(selector, { style: { line: null } });
  mutator.updateDeploymentRelationship(deployment, { style: { head: null } });

  // @ts-expect-error Creation takes a concrete style value.
  mutator.addElement(null, { kind: 'service', name: 'a', style: { opacity: null } });
  // @ts-expect-error Creation takes a concrete style value.
  mutator.addDeploymentNode(null, { kind: 'zone', name: 'west', style: { multiple: null } });
  // @ts-expect-error Creation takes a concrete style value.
  mutator.addDeploymentInstance('west', { element: 'a', style: { icon: null } });
  // @ts-expect-error Creation takes a concrete style value.
  mutator.addRelationship('a', 'b', undefined, { style: { line: null } });
  // @ts-expect-error Creation takes a concrete style value.
  mutator.addDeploymentRelationship(deployment.source, deployment.target, { style: { head: null } });

  const elements: Array<ElementStyle | undefined> = [mutator.getElement('a')?.ownStyle, mutator.getElement('a')?.style,
    mutator.getDeploymentNode('west')?.style, mutator.getDeploymentInstance('west.a')?.style];
  const relationships: Array<RelationshipStyle | undefined> = [mutator.getRelationships()[0]?.ownStyle,
    mutator.getRelationships()[0]?.style, mutator.listDeploymentRelationships()[0]?.style];
  void elements;
  void relationships;
}
