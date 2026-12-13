/**
 * The views LikeC4 1.60.0 generates for one project, read from LikeC4's own
 * parsed model of the sources (US-7, contract "Generated views").
 *
 * A generated view is a view of the joined model data of the project that
 * has no source document: the `index` LikeC4 adds when no authored `index`
 * survives parsing, and, with the project's `implicitViews` setting, the
 * implicit view of an element.  Authored views always have a document and
 * are never reported.
 *
 * The joined data is what the public `parseModel` wraps, but `parseModel`
 * maps both a failed build and a project without documents to its empty
 * model; this read tells them apart.  Like `parseModel`, it then
 * materializes the joined data with `LikeC4Model.create`, which throws
 * when the data names an element it does not hold (a relationship
 * endpoint of an imported element the join did not bring, the element of
 * a deployed instance or of a deployment relationship endpoint that did
 * not survive the build): `parseModel` then fails, and so does this read.
 * It uses two entry points of the
 * 1.60.0 model builder that its d.ts does not declare, through the narrow
 * {@link JoinedModelBuilder} interface: `unsafeSyncJoinedModelData` (the
 * parsed data with the imported elements joined) and `documents` (the
 * builder's own selection of the project's documents).  Both are pinned to
 * 1.60.0; the read is compared with `parseModel` in the tests, so an
 * upgrade that changes them fails there.
 */
import type { ParsedLikeC4ModelData } from '@likec4/core';
import { LikeC4Model } from '@likec4/core/model';
import { withConsoleDiscarded } from '../parser/services.js';
import { GeneratedViewsUnavailableError } from '../mutator/write-checks.js';
import type { ComputedViewInfo, ViewType } from '../query/types.js';
import type { WorkspaceProject } from '../workspace/workspace.js';
import { loadFlatSources } from './likec4-check.js';
import { buildProjectWorkspace, initializeValidationServices } from './project-workspace.js';

/** A view of LikeC4's joined model data, as far as this read uses it. */
interface JoinedView {
  readonly _type: ViewType;
  readonly id: string;
  readonly title: string | null;
  readonly viewOf?: string;
  /** The document of an authored view; absent for a generated one */
  readonly docUri?: string;
}

/** LikeC4's joined model data of one project: what `LikeC4Model.create` takes, with the views as this read uses them. */
type JoinedModelData = ParsedLikeC4ModelData & {
  readonly views: Readonly<Record<string, JoinedView>>;
};

/** The internal entry points of the 1.60.0 model builder this read uses. */
interface JoinedModelBuilder {
  /** The project's documents the builder parses, in its order (`LikeC4ModelBuilder.documents`) */
  documents(projectId: string): readonly unknown[];
  /** The parsed data joined with the imported elements; `null` without documents or when the build fails */
  unsafeSyncJoinedModelData(projectId: string): JoinedModelData | null;
}

/** The project a read selects: the bound project in its workspace; absent in flat mode. */
export interface GeneratedViewsProject {
  readonly projects: readonly WorkspaceProject[];
  readonly project: string;
}

/**
 * The generated views of `files` (file name → source): of LikeC4's default
 * project for a flat read, of `selection.project` for a bound one, in the
 * joined data's order.  `files` is read before the first `await`, so a
 * caller that passes its own copy gets the sources of the call.  Console
 * output LikeC4 writes meanwhile is discarded.
 *
 * @returns An empty list when the project has no documents
 * @throws {GeneratedViewsUnavailableError} when LikeC4 cannot build the
 *   project's model: any failure while creating the services, registering
 *   the projects, building the documents, joining the imports or
 *   materializing the joined data as `parseModel` does, or no model data
 *   although the project has documents.  It carries the cause's message.
 */
export function readGeneratedViews(
  files: Readonly<Record<string, string>>,
  selection?: GeneratedViewsProject,
): Promise<ComputedViewInfo[]> {
  return withConsoleDiscarded(async () => {
    try {
      const { builder, projectId } = await loadProject(files, selection);
      const data = builder.unsafeSyncJoinedModelData(projectId);
      if (data === null) {
        if (builder.documents(projectId).length === 0) return [];
        throw new GeneratedViewsUnavailableError(`LikeC4 could not build the model of ${projectName(selection)}`);
      }
      // `parseModel` wraps the joined data in this model; its failure is the build's.
      LikeC4Model.create(data);
      return Object.values(data.views).filter(view => view.docUri === undefined).map(generatedView);
    } catch (error) {
      if (error instanceof GeneratedViewsUnavailableError) throw error;
      throw new GeneratedViewsUnavailableError(error instanceof Error ? error.message : String(error));
    }
  });
}

/** Load and build the sources, and name the selected project as LikeC4 registered it. */
async function loadProject(files: Readonly<Record<string, string>>, selection: GeneratedViewsProject | undefined) {
  if (selection === undefined) {
    const services = await initializeValidationServices();
    // With no project registered, the only project is LikeC4's default one.
    const projectId: string = services.shared.workspace.ProjectsManager.all[0];
    await loadFlatSources(services, files);
    return { builder: services.likec4.ModelBuilder as unknown as JoinedModelBuilder, projectId };
  }
  const { services, ids } = await buildProjectWorkspace(files, selection.projects);
  const projectId = ids.get(selection.project);
  if (projectId === undefined) throw new Error(`project '${selection.project}' is not loaded`);
  return { builder: services.likec4.ModelBuilder as unknown as JoinedModelBuilder, projectId: projectId as string };
}

function projectName(selection: GeneratedViewsProject | undefined): string {
  return selection === undefined ? 'the loaded files' : `project '${selection.project}'`;
}

function generatedView(view: JoinedView): ComputedViewInfo {
  return {
    id: view.id,
    type: view._type,
    title: view.title,
    provenance: view.viewOf !== undefined ? { kind: 'implicit', element: view.viewOf } : { kind: 'generated-index' },
  };
}
