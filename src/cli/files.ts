/**
 * Reading a `--dir` tree into the mutator's file record and writing the
 * mutator's files back.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve, relative, extname, isAbsolute, sep } from 'node:path';
import type { LikeC4Mutator } from '../mutator/mutator.js';
import { likec4FileExtensions } from '../workspace/discovery.js';
import { fileIdentity, isWithinPath, physicalOutputFile, physicalOutputPath, WorkspacePaths } from '../workspace/paths.js';
import { getDirectoryInputs, LikeC4Workspace } from '../workspace/workspace.js';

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

interface OutputFile {
  path: string;
  content: string;
}

function pathKey(path: string): string {
  return sep === '\\' ? path.toLowerCase() : path;
}

/** Prepare the complete physical write set before the first directory creation or write. */
function prepareOutput(workspace: LikeC4Workspace, mutator: LikeC4Mutator, output?: string, batchFile?: string): OutputFile[] {
  const inputs = getDirectoryInputs(workspace);
  const project = mutator.project;
  if (!inputs || !project) throw new Error('Output requires a project bound to a directory workspace');
  const configured = workspace.projects.some(entry => entry.configFile !== undefined);
  const root = output === undefined ? { path: inputs.root } : physicalOutputPath(resolve(output));
  if (root.stat && !root.stat.isDirectory()) throw new Error(`Output root is not a directory: ${root.path}`);
  const sameRoot = relative(inputs.root, root.path) === '';
  if (output !== undefined && configured
    && (isWithinPath(inputs.root, root.path) || isWithinPath(root.path, inputs.root))) {
    throw new Error('A configured output directory must be physically disjoint from the input workspace');
  }

  const files = mutator.serialize();
  const inputPaths = new Set<string>();
  const inputByIdentity = new Map<string, string[]>();
  for (const { key, physicalPath, fileIdentity: identity } of inputs.files.values()) {
    inputPaths.add(pathKey(physicalPath));
    if (identity === undefined) continue;
    const names = inputByIdentity.get(identity);
    if (names) names.push(key);
    else inputByIdentity.set(identity, [key]);
  }
  const batch = batchFile === undefined ? undefined : physicalOutputPath(resolve(batchFile));
  const batchIdentity = batch?.stat && fileIdentity(batch.stat);
  const destinations = new Set<string>();
  const destinationIdentities = new Set<string>();
  const writes: OutputFile[] = [];
  for (const file of project.editableFiles) {
    const content = files[file]!;
    if (sameRoot && content === workspace.sources[file]) continue;

    const source = inputs.files.get(file)!;
    const target = sameRoot ? undefined : physicalOutputFile(root.path, file);
    const path = target?.path ?? source.physicalPath;
    const key = pathKey(path);
    const identity = sameRoot ? source.fileIdentity : target?.stat && fileIdentity(target.stat);
    const inputNames = identity === undefined ? [] : inputByIdentity.get(identity) ?? [];
    if ((!sameRoot && inputPaths.has(key)) || inputNames.some(name => !sameRoot || name !== file)
      || (batch && (pathKey(batch.path) === key || (identity !== undefined && identity === batchIdentity)))) {
      throw new Error(`Output target for '${file}' collides with an input file: ${path}`);
    }
    if (destinations.has(key) || (identity !== undefined && destinationIdentities.has(identity))) {
      throw new Error(`Multiple output files identify the target for '${file}': ${path}`);
    }
    destinations.add(key);
    if (identity !== undefined) destinationIdentities.add(identity);
    writes.push({ path, content });
  }
  for (const { path } of writes) {
    for (let parent = dirname(path); parent !== dirname(parent); parent = dirname(parent)) {
      if (destinations.has(pathKey(parent))) throw new Error(`An output file is also an output directory: ${parent}`);
    }
  }
  return writes;
}

/** Write only after the whole destination set has passed preparation. */
export function writeWorkspaceOutput(workspace: LikeC4Workspace, mutator: LikeC4Mutator, output?: string, batchFile?: string): void {
  for (const { path, content } of prepareOutput(workspace, mutator, output, batchFile)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, 'utf-8');
  }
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
