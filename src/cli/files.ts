/**
 * Reading a `--dir` tree into the mutator's file record and writing the
 * mutator's files back.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, relative, extname, isAbsolute, sep } from 'node:path';
import type { LikeC4Mutator } from '../mutator/mutator.js';
import { likec4FileExtensions } from '../workspace/discovery.js';
import { WorkspacePaths } from '../workspace/paths.js';
import { LikeC4Workspace } from '../workspace/workspace.js';

export { likec4FileExtensions } from '../workspace/discovery.js';

/** The extensions as a text for messages and option descriptions: `.c4, .likec4, .like-c4`. */
export function likec4FileExtensionList(): string {
  return likec4FileExtensions().join(', ');
}

/** Load the directory snapshot used by project-aware CLI commands. */
export async function loadWorkspace(dir: string): Promise<LikeC4Workspace> {
  const absDir = resolve(dir);
  if (!existsSync(absDir)) throw new Error(`Directory not found: ${absDir}`);
  return LikeC4Workspace.fromDirectory(absDir);
}

/**
 * Recursively load every LikeC4 file (see {@link likec4FileExtensions}) of a
 * directory tree.  Returns a record mapping relative paths to file contents.
 */
export function loadDirectory(dir: string): Record<string, string> {
  const absDir = resolve(dir);
  if (!existsSync(absDir)) {
    throw new Error(`Directory not found: ${absDir}`);
  }
  const extensions = likec4FileExtensions();
  const candidates = new WorkspacePaths(absDir).walk(key => extensions.includes(extname(key)));
  return Object.fromEntries(candidates.map(({ key, physicalPath }) => [
    key.split('/').join(sep),
    readFileSync(physicalPath, 'utf-8'),
  ]));
}

/**
 * Write mutator's serialized files to the given output directory,
 * preserving the relative path structure: each file under its own relative
 * path and extension.
 */
export function writeOutput(mutator: LikeC4Mutator, outputDir: string) {
  const absOutputDir = resolve(outputDir);
  const files = mutator.serialize();
  mkdirSync(absOutputDir, { recursive: true });
  for (const [filename, content] of Object.entries(files)) {
    const outPath = resolve(absOutputDir, filename);
    // Prevent path traversal: ensure resolved output path stays within the output directory.
    // Use path.relative for cross-platform safety (POSIX `/` vs Windows `\`).
    const rel = relative(absOutputDir, outPath);
    if (rel.startsWith('..') || isAbsolute(rel)) {
      throw new Error(`Path traversal detected: '${filename}' resolves outside output directory`);
    }
    mkdirSync(resolve(outPath, '..'), { recursive: true });
    writeFileSync(outPath, content, 'utf-8');
  }
}
