import { LikeC4ProjectConfigOps } from '@likec4/config';
import { compareNaturalHierarchically } from '@likec4/core/utils';
import { URI } from 'langium';
import { relative, sep } from 'node:path';
import { createIsolatedServices, withConsoleDiscarded } from '../parser/services.js';
import {
  effectiveProjectConfig,
  WorkspaceConfigError,
  type EffectiveProjectConfig,
  type LoadedProjectConfig,
} from './config.js';
import { compareWorkspaceKeys, type WorkspaceCandidate } from './paths.js';

const compareConfigPaths = compareNaturalHierarchically('/', true);

function folderKey(root: WorkspaceCandidate): string {
  const path = URI.file(root.physicalPath).path;
  return path.endsWith('/') ? path.slice(0, -1) || '/' : path;
}

export function compareProjectFolders(a: WorkspaceCandidate, b: WorkspaceCandidate): number {
  return compareConfigPaths(folderKey(a), folderKey(b));
}

export interface WorkspaceDirectory extends WorkspaceCandidate {
  readonly missing?: true;
}

export interface RegisteredProject {
  readonly id: string;
  readonly root: WorkspaceCandidate;
  readonly file?: string;
  readonly config: EffectiveProjectConfig;
  readonly includeRoots: readonly WorkspaceDirectory[];
  readonly includePaths: readonly string[];
  readonly includeDepth: number;
  readonly includeThreshold: number;
  excludes(physicalPath: string): boolean;
}

export class WorkspaceProjectError extends Error {
  constructor(readonly project: string | undefined, readonly available: readonly string[]) {
    const issue = project === undefined ? 'Select a project' : `Unknown project '${project}'`;
    super(`${issue}. Available projects: ${available.join(', ')}`);
    this.name = 'WorkspaceProjectError';
  }
}

export function selectWorkspaceProject<T extends { readonly id: string }>(
  projects: readonly T[],
  selection?: string,
): T {
  if (selection === undefined && projects.length <= 2 && projects[0]) return projects[0];
  const exact = projects.find(project => project.id === selection);
  if (exact) return exact;
  throw new WorkspaceProjectError(selection, projects.map(project => project.id));
}

export function includeError(file: string, index: number, cause: unknown): WorkspaceConfigError {
  const detail = cause instanceof Error ? cause.message : String(cause);
  return new WorkspaceConfigError(file, `include.paths[${index}]`, detail, { cause });
}

export async function registerWorkspaceProjects(
  configs: readonly LoadedProjectConfig[],
  workspace: WorkspaceCandidate,
  locateDirectory: (directory: string, relativePath?: string) => WorkspaceDirectory,
): Promise<readonly RegisteredProject[]> {
  return withConsoleDiscarded(async () => {
    const manager = createIsolatedServices().shared.workspace.ProjectsManager;
    const registered: RegisteredProject[] = [];
    const ordered = [...configs].sort((a, b) => compareConfigPaths(a.file, b.file)
      || compareWorkspaceKeys(a.file, b.file));

    for (const { directory, file, config } of ordered) {
      const root = locateDirectory(directory);
      const include = LikeC4ProjectConfigOps.normalizeInclude(config.include && {
        ...config.include,
        paths: [...config.include.paths],
      });
      const includeRoots = include.paths.map((path, index) => {
        try {
          return locateDirectory(directory, path);
        } catch (cause) {
          throw includeError(file, index, cause);
        }
      });
      // The registrar supplies identity and exclusion matching. Keep presentation
      // settings on the configuration snapshot, where they were already normalized.
      const result = await manager.registerProject({
        folderUri: URI.file(root.physicalPath),
        config: {
          name: config.name,
          exclude: config.exclude && [...config.exclude],
          include: {
            ...include,
            paths: includeRoots.map(({ physicalPath }) =>
              relative(root.physicalPath, physicalPath).split(sep).join('/') || '.'),
          },
        },
      });
      if (config.exclude?.length && !manager.getProject(result.id).exclude) {
        throw new WorkspaceConfigError(file, 'exclude', 'LikeC4 could not install the exclusion matcher');
      }
      registered.push({
        id: result.id,
        root,
        file,
        config,
        includeRoots,
        includePaths: include.paths,
        includeDepth: result.includeConfig.maxDepth,
        includeThreshold: result.includeConfig.fileThreshold,
        excludes: physicalPath => manager.isExcluded(result.id, URI.file(physicalPath)),
      });
    }

    const implicit = manager.getProject(manager.all.at(-1)!);
    registered.push({
      id: implicit.id,
      root: workspace,
      config: effectiveProjectConfig(implicit.config),
      includeRoots: [],
      includePaths: [],
      includeDepth: implicit.includeConfig.maxDepth,
      includeThreshold: implicit.includeConfig.fileThreshold,
      excludes: physicalPath => manager.isExcluded(implicit.id, URI.file(physicalPath)),
    });
    return registered;
  });
}
