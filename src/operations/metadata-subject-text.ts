/**
 * The text of a metadata subject and of a source range, shared by the
 * metadata source read and the occurrence write, so `get-metadata-source`,
 * `edit-metadata-occurrence` and `apply` print a subject the same way
 * (lc4m-15.79 US-10).
 */
import type { DeploymentEndpoint, MetadataSubject, SourceRange } from '../query/types.js';

/** `<file>:<line>:<column> (<offset>-<end>)`, line and column 1-based. */
export function rangeText(file: string, range: SourceRange): string {
  return `${file}:${range.line + 1}:${range.column + 1} (${range.offset}-${range.end})`;
}

function endpointText(e: DeploymentEndpoint): string {
  return e.element !== undefined ? `${e.id} (${e.element})` : e.id;
}

/** A subject's identity as the text output prints it; `<->` marks a bidirectional relationship. */
export function subjectText(subject: MetadataSubject): string {
  switch (subject.type) {
    case 'element':
      return `element ${subject.fqn}`;
    case 'deploymentNode':
    case 'deploymentInstance':
      return `${subject.type} ${subject.id}`;
    case 'relationship':
    case 'deploymentRelationship': {
      const [source, target] = subject.type === 'relationship'
        ? [subject.sourceFqn, subject.targetFqn]
        : [endpointText(subject.source), endpointText(subject.target)];
      return [`${subject.type} ${source} ${subject.bidirectional ? '<->' : '->'} ${target}`,
        ...(subject.kind ? [`[${subject.kind}]`] : []), ...(subject.title ? [`"${subject.title}"`] : [])].join('  ');
    }
  }
}
