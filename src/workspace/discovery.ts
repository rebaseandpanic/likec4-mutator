import { compareNaturalHierarchically } from '@likec4/core/utils';
import { lstatSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { getServices } from '../parser/services.js';
import { isProjectConfig, loadProjectConfigs } from './config.js';
import {
  addWorkspaceCandidate,
  compareWorkspaceKeys,
  fileIdentity,
  isWithinPath,
  workspaceKey,
  WorkspacePathError,
  WorkspacePaths,
  type WorkspaceCandidate,
} from './paths.js';
import {
  compareProjectFolders,
  includeError,
  registerWorkspaceProjects,
  type RegisteredProject,
  type WorkspaceDirectory,
} from './registry.js';

const compareSourceKeys = compareNaturalHierarchically('/');

export function likec4FileExtensions(): readonly string[] {
  return getServices().likec4.LanguageMetaData.fileExtensions;
}

function isLikeC4Source(key: string): boolean {
  return likec4FileExtensions().includes(extname(key));
}

export interface ProjectMembership extends RegisteredProject {
  readonly files: readonly string[];
  readonly editableFiles: readonly string[];
}

/** An include directory exceeded its project's file threshold during discovery. */
export interface WorkspaceWarning {
  /** Machine-readable warning code. */
  readonly code: 'include-file-threshold';
  /** Exact project ID, including any suffix assigned by LikeC4. */
  readonly project: string;
  /** Workspace-relative path of the project configuration. */
  readonly configFile: string;
  /** Zero-based position in include.paths. */
  readonly includeIndex: number;
  /** Path as written in the configuration, without normalization. */
  readonly includePath: string;
  /** Workspace-relative include directory, or the empty string for the root. */
  readonly includeDirectory: string;
  /** LikeC4 files found by this walk, before exclusions and membership checks. */
  readonly fileCount: number;
  /** Effective include.fileThreshold for this project. */
  readonly fileThreshold: number;
}

export interface DiscoveredWorkspace {
  readonly warnings: readonly WorkspaceWarning[];
  readonly projects: readonly ProjectMembership[];
  readonly sources: Readonly<Record<string, string>>;
  readonly candidates: readonly WorkspaceCandidate[];
}

export interface DirectoryWorkspaceInputs {
  readonly root: string;
  readonly files: ReadonlyMap<string, WorkspaceCandidate>;
}

export interface SuppliedWorkspaceInput {
  readonly rootName: string;
  readonly files: Readonly<Record<string, string>>;
  readonly configs?: Readonly<Record<string, string>>;
}

interface DiscoveryInput {
  readonly rootName: string;
  readonly root: WorkspaceCandidate;
  readonly candidates: readonly WorkspaceCandidate[];
  locateDirectory(directory: string, relativePath?: string): WorkspaceDirectory;
  resolveExtends(candidate: WorkspaceCandidate, path: string): WorkspaceCandidate;
  scanInclude(root: WorkspaceCandidate, depth: number): readonly WorkspaceCandidate[];
  read(candidate: WorkspaceCandidate): string;
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export async function discoverDirectory(directory: string): Promise<DiscoveredWorkspace & { directory: DirectoryWorkspaceInputs }> {
  const paths = new WorkspacePaths(directory);
  const root = paths.locate(paths.root);
  const candidates = paths.walk(key => isLikeC4Source(key) || isProjectConfig(key));
  const files = new Map(candidates.map(candidate => [candidate.key, candidate]));
  const discovered = await discover({
    rootName: basename(paths.root),
    root,
    candidates,
    locateDirectory(directory, path = '.') {
      const absolute = resolve(paths.root, directory, path);
      let candidate: WorkspaceCandidate;
      try {
        candidate = paths.locate(absolute);
      } catch (error) {
        if (!isMissing(error)) throw error;
        const key = relative(paths.root, absolute).split(sep).join('/');
        return { key, physicalPath: resolve(paths.physicalRoot, key), missing: true };
      }
      if (!lstatSync(candidate.physicalPath).isDirectory()) {
        throw new WorkspacePathError(candidate.key, 'expected a directory');
      }
      return candidate;
    },
    resolveExtends(declaring, path) {
      const candidate = paths.locate(resolve(paths.root, dirname(declaring.key), path));
      const stat = lstatSync(candidate.physicalPath, { bigint: true });
      if (!stat.isFile()) {
        throw new WorkspacePathError(candidate.key, 'expected a regular configuration data file');
      }
      files.set(candidate.key, { ...candidate, fileIdentity: fileIdentity(stat) });
      return candidate;
    },
    scanInclude(root, depth) {
      const found = paths.walk(isLikeC4Source, root.key, depth);
      for (const candidate of found) files.set(candidate.key, candidate);
      return found;
    },
    read: ({ physicalPath }) => readFileSync(physicalPath, 'utf-8'),
  });
  return { ...discovered, directory: { root: paths.physicalRoot, files } };
}

export async function discoverSupplied(input: SuppliedWorkspaceInput): Promise<DiscoveredWorkspace> {
  const virtualRoot = resolve(sep, 'workspace');
  const content = new Map<string, string>();
  const candidates = new Map<string, WorkspaceCandidate>();

  function append(files: Readonly<Record<string, string>>, matches: (key: string) => boolean): void {
    for (const [original, text] of Object.entries(files)) {
      const key = workspaceKey(original);
      const physicalPath = resolve(virtualRoot, key);
      if (content.has(physicalPath)) {
        throw new WorkspacePathError(original, `duplicate input path '${key}'`);
      }
      content.set(physicalPath, text);
      if (matches(key)) candidates.set(physicalPath, { key, physicalPath });
    }
  }
  append(input.files, isLikeC4Source);
  append(input.configs ?? {}, isProjectConfig);

  function locate(directory: string, path: string): WorkspaceCandidate {
    const physicalPath = resolve(virtualRoot, directory, path);
    if (isAbsolute(path) || !isWithinPath(virtualRoot, physicalPath)) {
      throw new WorkspacePathError(path, 'resolves outside the workspace');
    }
    return { key: relative(virtualRoot, physicalPath).split(sep).join('/'), physicalPath };
  }

  return discover({
    rootName: input.rootName,
    root: locate('', '.'),
    candidates: [...candidates.values()],
    locateDirectory(directory, path = '.') {
      const candidate = locate(directory, path);
      for (let location = candidate.physicalPath; relative(virtualRoot, location) !== ''; location = dirname(location)) {
        if (content.has(location)) {
          throw new WorkspacePathError(candidate.key, 'expected a directory but encountered a supplied file');
        }
      }
      return candidate;
    },
    resolveExtends: (declaring, path) => locate(dirname(declaring.key), path),
    scanInclude: () => [],
    read({ physicalPath, key }) {
      const text = content.get(physicalPath);
      if (text === undefined) throw new WorkspacePathError(key, 'file not supplied');
      return text;
    },
  });
}

async function discover(input: DiscoveryInput): Promise<DiscoveredWorkspace> {
  const configs = loadProjectConfigs(input);
  const projects = await registerWorkspaceProjects(configs, input.root, input.locateDirectory);
  const warnings: { root: WorkspaceCandidate; warning: WorkspaceWarning }[] = [];
  const candidates = new Map<string, WorkspaceCandidate>();
  for (const candidate of input.candidates) {
    if (isLikeC4Source(candidate.key)) addWorkspaceCandidate(candidates, candidate);
  }
  for (const project of projects) {
    if (project.file === undefined) continue;
    for (const [index, root] of project.includeRoots.entries()) {
      if (root.missing) continue;
      let included: readonly WorkspaceCandidate[];
      try {
        included = input.scanInclude(root, project.includeDepth);
      } catch (cause) {
        throw includeError(project.file, index, cause);
      }
      for (const candidate of included) {
        addWorkspaceCandidate(candidates, candidate);
      }
      if (included.length > project.includeThreshold) {
        warnings.push({
          root: project.root,
          warning: {
            code: 'include-file-threshold',
            project: project.id,
            configFile: project.file,
            includeIndex: index,
            includePath: project.includePaths[index],
            includeDirectory: root.key,
            fileCount: included.length,
            fileThreshold: project.includeThreshold,
          },
        });
      }
    }
  }

  warnings.sort((a, b) => compareProjectFolders(a.root, b.root));
  const membership = projects.map(project => ({ ...project, files: [] as string[], editableFiles: [] as string[] }));
  const named = membership.slice(0, -1);
  const implicit = membership.at(-1)!;
  const owners = [...named].sort((a, b) => b.root.physicalPath.length - a.root.physicalPath.length);
  const ordered = [...candidates.values()].sort((a, b) =>
    compareSourceKeys(a.key, b.key) || compareWorkspaceKeys(a.key, b.key));
  const loaded: WorkspaceCandidate[] = [];

  for (const candidate of ordered) {
    const { key, physicalPath } = candidate;
    const owner = owners.find(project => isWithinPath(project.root.physicalPath, physicalPath));
    const shared = owner ? [] : named.filter(project => project.includeRoots.some(root =>
      isWithinPath(root.physicalPath, physicalPath)));
    const contributions = owner ? [owner] : shared.length > 0 ? shared : [implicit];
    let admitted = false;
    for (const project of contributions) {
      if (project.excludes(physicalPath)) continue;
      project.files.push(key);
      if (project === owner || project === implicit) project.editableFiles.push(key);
      admitted = true;
    }
    if (admitted) loaded.push(candidate);
  }

  return {
    projects: membership,
    warnings: warnings.map(entry => entry.warning),
    candidates: loaded,
    sources: Object.fromEntries(loaded.map(candidate => [candidate.key, input.read(candidate)])),
  };
}
