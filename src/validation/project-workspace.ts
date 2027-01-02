import { URI, UriUtils, stream, type IndexManager, type LangiumDocument } from 'langium';
import { createIsolatedServices } from '../parser/services.js';
import { compareSourceOrder } from '../workspace/paths.js';
import type { WorkspaceProject } from '../workspace/workspace.js';

export const VALIDATION_ROOT = URI.parse('file:///workspace');

export async function initializeValidationServices() {
  const services = createIsolatedServices().likec4;
  const { WorkspaceManager } = services.shared.workspace;
  const folder = { name: 'workspace', uri: VALIDATION_ROOT.toString() };
  WorkspaceManager.initialize({ capabilities: {}, processId: null, rootUri: folder.uri, workspaceFolders: [folder] });
  await WorkspaceManager.initializeWorkspace([folder]);
  return services;
}

/** A physical source contributed to one project. */
interface Contribution {
  file: string;
  project: string;
  shared: boolean;
}

/** Build exactly the captured inventory on fresh language services. */
export async function buildProjectWorkspace(sources: Readonly<Record<string, string>>, projects: readonly WorkspaceProject[]) {
  const services = await initializeValidationServices();
  const { ProjectsManager, IndexManager, LangiumDocumentFactory, LangiumDocuments, DocumentBuilder } = services.shared.workspace;
  const implicit = ProjectsManager.all[0];
  const ensureProjectId = ProjectsManager.ensureProjectId.bind(ProjectsManager);
  // The native omitted-selection policy aliases an explicit default to a sole named project.
  ProjectsManager.ensureProjectId = id => id === implicit ? implicit : ensureProjectId(id);

  const scopes = projects.map((project, index) => ({
    project,
    root: UriUtils.joinPath(VALIDATION_ROOT, project.id === implicit ? 'loose' : `project-${index}`),
  }));
  const ids = new Map<string, typeof implicit>();
  for (const { project, root } of scopes) {
    ids.set(project.id, project.id === implicit ? implicit : await registerProject(ProjectsManager, project, root));
  }

  const contributions = new Map<string, Contribution>();
  const documents: LangiumDocument[] = [];
  for (const { project, root } of scopes) {
    const editable = new Set(project.editableFiles);
    for (const [order, file] of project.files.entries()) {
      // Preserve project order and encode path segments so the native matcher sees neutral names.
      const segments = file.split('/').map(segment => `p${Buffer.from(segment, 'utf16le').toString('hex')}`);
      const location = UriUtils.joinPath(root, `d${String(order).padStart(12, '0')}`, ...segments);
      const uri = location.with({ path: `${location.path}.c4` });
      const document = LangiumDocumentFactory.fromString(sources[file]!, uri);
      contributions.set(uri.toString(), { file, project: project.id, shared: !editable.has(file) });
      LangiumDocuments.addDocument(document);
      documents.push(document);
    }
  }

  orderLibraryIconScope(IndexManager, uri => contributions.get(uri)?.file);
  await DocumentBuilder.build(documents, { validation: true });
  return { services, documents, contributions, ids };
}

/** Order authored icon declarations before built-ins and collapse copies of shared declarations. */
export function orderLibraryIconScope(index: IndexManager, sourceFile: (uri: string) => string | undefined): void {
  const allElements = index.allElements.bind(index);
  index.allElements = (type, uris) => {
    const descriptions = allElements(type, uris);
    if (type !== 'LibIcon') return descriptions;
    const icons = descriptions.map(description => ({
      description,
      file: sourceFile(description.documentUri.toString()),
    })).toArray().sort((a, b) => {
      if (a.file === undefined) return b.file === undefined ? 0 : 1;
      if (b.file === undefined) return -1;
      return compareSourceOrder(a.file, b.file);
    });
    return stream(icons)
      .distinct(({ description, file }) => file === undefined ? description : JSON.stringify([file, description.path]))
      .map(({ description }) => description);
  };
}

type ProjectRegistry = Awaited<ReturnType<typeof initializeValidationServices>>['shared']['workspace']['ProjectsManager'];

async function registerProject(registry: ProjectRegistry, project: WorkspaceProject, root: URI) {
  const { name, title, contactPerson, metadata, imageAliases, styles, manualLayouts, implicitViews, inferTechnologyFromIcon } = project.config;
  const { padding, text, ...defaults } = styles?.defaults ?? {};
  const native = await registry.registerProject({
    folderUri: root,
    config: {
      name, title, contactPerson, metadata: structuredClone(metadata), imageAliases: { ...imageAliases },
      manualLayouts: structuredClone(manualLayouts), implicitViews, inferTechnologyFromIcon, exclude: [],
      styles: styles && { theme: structuredClone(styles.theme), defaults, customCss: styles.customCss?.paths?.slice() },
    },
  });
  if (native.id !== project.id) throw new Error(`Validation registered '${native.id}' for project '${project.id}'`);

  // The model accepts these two validated settings outside the native JSON schema (D825).
  if (padding !== undefined || text !== undefined) {
    const modelDefaults = { ...native.config.styles?.defaults, padding, text };
    native.config.styles = { ...native.config.styles, defaults: modelDefaults };
  }
  return native.id;
}
