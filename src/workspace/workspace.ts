import { LikeC4Mutator } from '../mutator/mutator.js';
import { checkProjectWorkspace, type ProjectValidationOptions, type ValidationRecord } from '../validation/likec4-check.js';
import type { EffectiveProjectConfig } from './config.js';
import {
  discoverDirectory,
  discoverSupplied,
  type DirectoryWorkspaceInputs,
  type DiscoveredWorkspace,
  type SuppliedWorkspaceInput,
  type WorkspaceWarning,
} from './discovery.js';
import { selectWorkspaceProject } from './registry.js';

const directoryInputs = new WeakMap<LikeC4Workspace, DirectoryWorkspaceInputs>();

/** Physical inputs for CLI write preparation. */
export function getDirectoryInputs(workspace: LikeC4Workspace): DirectoryWorkspaceInputs | undefined {
  return directoryInputs.get(workspace);
}

export interface WorkspaceProject {
  /** Exact selector, including any suffix assigned by LikeC4. */
  readonly id: string;
  /** Configured name before suffix allocation. */
  readonly name: string;
  /** Workspace-relative directory. The workspace root is the empty string. */
  readonly root: string;
  readonly configFile?: string;
  readonly config: EffectiveProjectConfig;
  readonly files: readonly string[];
  readonly editableFiles: readonly string[];
}

/** A loaded source and configuration snapshot. Each binding can be edited independently. */
export class LikeC4Workspace {
  readonly projects: readonly WorkspaceProject[];
  readonly sources: Readonly<Record<string, string>>;
  /**
   * Warnings from this load in LikeC4 order. Always empty for fromFiles.
   * Computed once and unchanged by select, bind, writes or validateModel.
   */
  readonly warnings: readonly WorkspaceWarning[];

  private constructor(discovered: DiscoveredWorkspace) {
    this.projects = Object.freeze(discovered.projects.map((project): WorkspaceProject => Object.freeze({
      id: project.id,
      name: project.config.name,
      root: project.root.key,
      ...(project.file === undefined ? {} : { configFile: project.file }),
      config: project.config,
      files: Object.freeze([...project.files]),
      editableFiles: Object.freeze([...project.editableFiles]),
    })));
    this.sources = Object.freeze(discovered.sources);
    this.warnings = Object.freeze(discovered.warnings.map(warning => Object.freeze({ ...warning })));
  }

  static async fromDirectory(directory: string): Promise<LikeC4Workspace> {
    const discovered = await discoverDirectory(directory);
    const workspace = new LikeC4Workspace(discovered);
    directoryInputs.set(workspace, discovered.directory);
    return workspace;
  }

  static async fromFiles(input: SuppliedWorkspaceInput): Promise<LikeC4Workspace> {
    return new LikeC4Workspace(await discoverSupplied(input));
  }

  select(project?: string): WorkspaceProject {
    return selectWorkspaceProject(this.projects, project);
  }

  bind(project?: string): LikeC4Mutator {
    return LikeC4Mutator.fromWorkspace(this, project);
  }

  /** Validate the loaded snapshot, reporting all projects or one exact selection. */
  async validateModel({ project, layout }: ProjectValidationOptions = {}): Promise<ValidationRecord[]> {
    if (project !== undefined) this.select(project);
    return checkProjectWorkspace(this.sources, this.projects, { project, layout });
  }
}
