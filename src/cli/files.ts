/**
 * Reading a `--dir` tree into the mutator's file record and writing the
 * mutator's files back.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, lstatSync } from 'node:fs';
import { dirname, resolve, relative, extname, sep } from 'node:path';
import type { LikeC4Mutator } from '../mutator/mutator.js';
import { likec4FileExtensions, type WorkspaceWarning } from '../workspace/discovery.js';
import { fileIdentity, isWithinPath, physicalOutputFile, physicalOutputPath, WorkspacePaths } from '../workspace/paths.js';
import { getDirectoryInputs, LikeC4Workspace } from '../workspace/workspace.js';
import type { CliWriter } from './program.js';

export { likec4FileExtensions } from '../workspace/discovery.js';

/** The extensions as a text for messages and option descriptions: `.c4, .likec4, .like-c4`. */
export function likec4FileExtensionList(): string {
  return likec4FileExtensions().join(', ');
}

function escapeWarningValue(value: string): string {
  return value.replace(/[\p{Cc}\u2028\u2029]/gu, char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
}

function warningLine(warning: WorkspaceWarning): string {
  const directory = escapeWarningValue(warning.includeDirectory || '.');
  return `Warning: [${warning.code}] Loaded ${warning.fileCount} files from include path ${directory} `
    + `(project: ${escapeWarningValue(warning.project)}) (threshold: ${warning.fileThreshold}). `
    + 'Large include directories may slow workspace loading. '
    + 'Consider adjusting "include.fileThreshold" or "include.maxDepth" in the project configuration.\n';
}

/** Load the directory snapshot and report its warnings only after a successful load. */
export async function loadWorkspace(dir: string, stderr: CliWriter): Promise<LikeC4Workspace> {
  const absDir = resolve(dir);
  if (!existsSync(absDir)) throw new Error(`Directory not found: ${absDir}`);
  const workspace = await LikeC4Workspace.fromDirectory(absDir);
  for (const warning of workspace.warnings) stderr.write(warningLine(warning));
  return workspace;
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
  const batch = batchFile === undefined ? undefined : physicalOutputPath(resolve(batchFile));
  const batchIdentity = batch?.stat && fileIdentity(batch.stat);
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
  const destinations = new Set<string>();
  const destinationIdentities = new Set<string>();
  const writes: OutputFile[] = [];
  let multiplyLinkedTarget: string | undefined;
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
    const links = sameRoot ? lstatSync(path, { bigint: true }).nlink : target?.stat?.nlink;
    if (links !== undefined && links > 1n) multiplyLinkedTarget ??= path;
    destinations.add(key);
    if (identity !== undefined) destinationIdentities.add(identity);
    writes.push({ path, content });
  }
  for (const { path } of writes) {
    for (let parent = dirname(path); parent !== dirname(parent); parent = dirname(parent)) {
      if (destinations.has(pathKey(parent))) throw new Error(`An output file is also an output directory: ${parent}`);
    }
  }
  if (multiplyLinkedTarget !== undefined) {
    throw new Error(`Output target has multiple hard links: ${multiplyLinkedTarget}`);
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
