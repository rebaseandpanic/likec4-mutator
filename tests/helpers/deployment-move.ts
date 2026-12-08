import { expect } from 'vitest';
import type { LikeC4Mutator } from '../../src/index.js';
import { nativeDeploymentRelation, type LinkedTarget } from './likec4-model.js';

type WrittenEndpoint = readonly [text: string, binding: LinkedTarget | null];
type ImplicitEndpoint = { deployment: string; declaration: string };

export async function expectAuthoredDeploymentRelation(
  files: Record<string, string>, file: string, statement: string,
  source: WrittenEndpoint | ImplicitEndpoint, target: WrittenEndpoint,
  diagnostic?: 'ancestry' | 'source-link' | 'target-link', projects?: readonly string[],
) {
  const text = files[file]!;
  const offset = text.indexOf(statement);
  expect(offset, statement).toBeGreaterThanOrEqual(0);
  expect(text.indexOf(statement, offset + 1), statement).toBe(-1);
  const relation = await nativeDeploymentRelation(files, file, offset, projects);
  expect(relation.range).toEqual({ offset, end: offset + statement.length });
  expect(relation.text).toBe(statement);
  const expected = ([written, binding]: WrittenEndpoint, start: number) => ({
    range: { offset: start, end: start + written.length }, text: written, binding,
  });
  const sourceRange = 'deployment' in source ? undefined : expected(source, offset);
  if ('deployment' in source) {
    const owner = text.indexOf(source.declaration);
    expect(owner, source.declaration).toBeGreaterThanOrEqual(0);
    expect(relation.source).toEqual({ range: null, text: null, binding: { deployment: source.deployment }, declaration: { file, offset: owner } });
  } else {
    expect(relation.source).toMatchObject(sourceRange!);
  }
  const targetRange = expected(target, offset + statement.lastIndexOf(target[0]));
  expect(relation.target).toMatchObject(targetRange);
  const atStatement = relation.diagnostics.filter(d => relation.range.offset <= d.offset && d.end <= relation.range.end);
  if (diagnostic === 'ancestry') {
    // LikeC4's ancestry validator attaches an error without a diagnostic code to the entire statement.
    expect(atStatement).toContainEqual({ code: undefined, ...relation.range });
  } else if (diagnostic) {
    expect(atStatement).toContainEqual({ code: 'linking-error', ...(diagnostic === 'source-link' ? sourceRange!.range : targetRange.range) });
  } else {
    expect(atStatement).toEqual([]);
  }
  return relation;
}

export function deploymentMoveRevisions(mutator: LikeC4Mutator) {
  return mutator.listLibraryIcons({ kind: 'custom' }).flatMap(icon => icon.kind === 'custom'
    ? [{ file: icon.file, revision: icon.address.revision }]
    : []);
}
