import { lstatSync, readlinkSync, readdirSync, realpathSync, type BigIntStats, type Dirent } from 'node:fs';
import { dirname, isAbsolute, join, normalize, parse, relative, resolve, sep } from 'node:path';
import { compareNaturalHierarchically } from '@likec4/core/utils';

const excludedDirectories = new Set(['node_modules', '.git', '.svn', '.yarn', '.pnpm']);
const pathSeparator = sep === '\\' ? /[\\/]/ : '/';

function pathComponents(path: string): string[] {
  return path.split(pathSeparator).filter(part => part !== '' && part !== '.');
}

function scanExcluded(path: string): boolean {
  return pathComponents(path).some(part => excludedDirectories.has(part));
}

export class WorkspacePathError extends Error {
  constructor(readonly path: string, reason: string) {
    super(`Workspace path '${path}': ${reason}`);
    this.name = 'WorkspacePathError';
  }
}

class OutsideWorkspaceError extends WorkspacePathError {
  constructor(path: string) {
    super(path, 'resolves outside the workspace');
  }
}

export function isWithinPath(root: string, path: string): boolean {
  const offset = relative(root, path);
  return !isAbsolute(offset) && offset !== '..' && !offset.startsWith(`..${sep}`);
}

/** A relative key uses slash separators while following the host's path semantics. */
export function workspaceKey(path: string): string {
  const normalized = normalize(path);
  if (parse(path).root || normalized === '..' || normalized.startsWith(`..${sep}`)) {
    throw new OutsideWorkspaceError(path);
  }
  if (normalized === '.' || normalized.endsWith(sep)) {
    throw new WorkspacePathError(path, 'does not name a file');
  }
  return normalized.split(sep).join('/');
}

export interface WorkspaceCandidate {
  readonly key: string;
  readonly physicalPath: string;
  readonly fileIdentity?: string;
}

export function fileIdentity(stat: BigIntStats): string {
  return `${stat.dev}:${stat.ino}`;
}

interface PhysicalPath {
  path: string;
  stat?: BigIntStats;
}

/** Resolve an output path through its nearest existing directory without creating it. */
export function physicalOutputPath(path: string): PhysicalPath {
  const entry = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (entry) {
    const actual = realpathSync.native(path);
    return { path: actual, stat: entry.isSymbolicLink() ? lstatSync(actual, { bigint: true }) : entry };
  }
  const parentPath = dirname(path);
  if (parentPath === path) throw new Error(`Output volume is unavailable: ${path}`);
  const parent = physicalOutputPath(parentPath);
  if (parent.stat && !parent.stat.isDirectory()) throw new Error(`Output parent is not a directory: ${parent.path}`);
  return { path: join(parent.path, parse(path).base) };
}

/** Resolve each existing descendant against the physical output boundary. */
export function physicalOutputFile(root: string, key: string): PhysicalPath {
  if (workspaceKey(key) !== key) throw new WorkspacePathError(key, 'expected a workspace-relative output file');
  let location: PhysicalPath = { path: root };
  const components = key.split('/');
  for (const [index, component] of components.entries()) {
    location = physicalOutputPath(join(location.path, component));
    if (!isWithinPath(root, location.path)) {
      throw new WorkspacePathError(key, 'resolves outside the output directory');
    }
    if (index < components.length - 1 && location.stat && !location.stat.isDirectory()) {
      throw new Error(`Output parent is not a directory: ${location.path}`);
    }
  }
  if (location.stat && !location.stat.isFile()) throw new Error(`Output target is not a regular file: ${location.path}`);
  return location;
}

export function compareWorkspaceKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const compareSourceKeys = compareNaturalHierarchically('/');

/** Physical LikeC4 source keys already use slash separators. */
export function compareSourceOrder(a: string, b: string): number {
  return compareSourceKeys(a, b) || compareWorkspaceKeys(a, b);
}

export class WorkspacePaths {
  readonly root: string;
  readonly physicalRoot: string;
  private readonly directories = new Map<string, readonly Dirent[]>();

  constructor(root: string) {
    this.root = resolve(root);
    this.physicalRoot = realpathSync.native(this.root);
    if (!lstatSync(this.physicalRoot).isDirectory()) {
      throw new Error(`Not a directory: ${this.root}`);
    }
  }

  /** Resolve a caller path without following links outside the physical workspace. */
  locate(path: string): WorkspaceCandidate {
    const absolute = resolve(this.root, path);
    const offset = this.relativeInput(absolute, path);
    return {
      key: offset.split(sep).join('/'),
      physicalPath: this.follow(offset.split(sep), this.physicalRoot, path, new Set()),
    };
  }

  /**
   * Discover bounded candidates before reading their contents. A depth of zero
   * searches the starting directory only.
   */
  walk(matches: (key: string) => boolean, start = this.root, depth = Infinity): WorkspaceCandidate[] {
    const first = this.locate(start);
    const visited = new Set<string>();
    const files = new Map<string, WorkspaceCandidate>();
    const walk = (directory: WorkspaceCandidate, remaining: number): void => {
      if (visited.has(directory.physicalPath)) {
        throw new WorkspacePathError(directory.key, 'directory symlink cycle');
      }
      visited.add(directory.physicalPath);
      for (const entry of this.entries(directory.physicalPath)) {
        const key = directory.key ? `${directory.key}/${entry.name}` : entry.name;
        if (!entry.isFile() && excludedDirectories.has(entry.name)) continue;
        const match = matches(key);
        if (!entry.isDirectory() && !entry.isSymbolicLink() && !(entry.isFile() && match)) continue;
        if (entry.isDirectory() && remaining === 0) continue;
        let physicalPath = join(directory.physicalPath, entry.name);
        if (entry.isSymbolicLink()) {
          try {
            physicalPath = this.follow([entry.name], directory.physicalPath, key, new Set());
          } catch (error) {
            // A link with no recognized source/config name is only a possible
            // directory to search. Explicit includes and extends use locate().
            if (!match && error instanceof OutsideWorkspaceError) continue;
            throw error;
          }
        }
        const candidate = { key, physicalPath };
        const stat = entry.isSymbolicLink() || match ? lstatSync(physicalPath, { bigint: true }) : undefined;
        if ((stat ?? entry).isDirectory()) {
          if (remaining > 0 && !excludedDirectories.has(entry.name)
            && !scanExcluded(relative(this.physicalRoot, physicalPath))) {
            walk(candidate, remaining - 1);
          }
        } else if (match && stat?.isFile()) {
          addWorkspaceCandidate(files, { ...candidate, fileIdentity: fileIdentity(stat) });
        }
      }
      visited.delete(directory.physicalPath);
    };
    const offset = relative(this.physicalRoot, first.physicalPath);
    if (!scanExcluded(offset) && !scanExcluded(first.key)) {
      walk(first, depth);
    }
    return [...files.values()].sort((a, b) => compareWorkspaceKeys(a.key, b.key));
  }

  private relativeInput(absolute: string, original: string): string {
    if (isWithinPath(this.root, absolute)) return relative(this.root, absolute);
    if (isWithinPath(this.physicalRoot, absolute)) return relative(this.physicalRoot, absolute);
    throw new OutsideWorkspaceError(original);
  }

  private follow(components: readonly string[], start: string, original: string, links: Set<string>): string {
    let physical = start;
    for (const component of components) {
      if (component === '' || component === '.') continue;
      const entry = join(physical, component);
      if (!isWithinPath(this.physicalRoot, entry)) {
        throw new OutsideWorkspaceError(original);
      }
      if (!lstatSync(entry).isSymbolicLink()) {
        physical = entry;
        continue;
      }
      if (links.has(entry)) {
        throw new WorkspacePathError(original, 'symlink cycle');
      }
      links.add(entry);
      const target = readlinkSync(entry);
      if (isAbsolute(target)) {
        this.follow(this.absoluteLinkComponents(target, original), this.physicalRoot, original, links);
      } else {
        this.follow(pathComponents(target), dirname(entry), original, links);
      }
      physical = realpathSync.native(entry);
      if (!isWithinPath(this.physicalRoot, physical)) throw new OutsideWorkspaceError(original);
      links.delete(entry);
    }
    return realpathSync.native(physical);
  }

  private absoluteLinkComponents(target: string, original: string): string[] {
    const volume = parse(target).root;
    const parts = pathComponents(target.slice(volume.length));
    for (const root of [this.physicalRoot, this.root]) {
      const rootLength = pathComponents(root.slice(parse(root).root.length)).length;
      const prefix = parts.slice(0, rootLength);
      if (!prefix.includes('..') && relative(root, join(volume, ...prefix)) === '') {
        return parts.slice(rootLength);
      }
    }
    throw new OutsideWorkspaceError(original);
  }

  private entries(directory: string): readonly Dirent[] {
    const cached = this.directories.get(directory);
    if (cached) return cached;
    const entries = readdirSync(directory, { withFileTypes: true })
      .sort((a, b) => compareWorkspaceKeys(a.name, b.name));
    this.directories.set(directory, entries);
    return entries;
  }
}

/** Same lexical source discovery may repeat across include walks. Aliases may not. */
export function addWorkspaceCandidate(
  files: Map<string, WorkspaceCandidate>,
  candidate: WorkspaceCandidate,
): void {
  const identity = candidate.fileIdentity ?? candidate.physicalPath;
  const existing = files.get(identity);
  if (existing && existing.key !== candidate.key) {
    throw new WorkspacePathError(candidate.key, `identifies the same physical file as '${existing.key}'`);
  }
  files.set(identity, candidate);
}
