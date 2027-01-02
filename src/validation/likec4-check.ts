/**
 * The LikeC4 check: what `likec4 validate` of LikeC4 1.60.0 reports for a set
 * of in-memory files, computed with LikeC4's own language services.
 *
 * The command (`validate` in `likec4/dist/cli/index.mjs`) loads the
 * workspace, builds every document with validation and fails on every
 * diagnostic of severity error (`LikeC4.getErrors()`; warnings never fail
 * it), then — unless `--no-layout` — computes and lays out the views
 * (`LikeC4.diagrams()`), failing on an exception escaping that step.  A view
 * LikeC4 fails to lay out is only logged.  The check does the same with
 * fresh services per call; manual layouts are not read, so the command's
 * layout-drift failure cannot occur.
 *
 * The package entry exports {@link ValidationRecord} and {@link ProjectValidationOptions}.
 */
import { DocumentValidator, GrammarUtils, URI, UriUtils, type LangiumDocument } from 'langium';
import { withConsoleDiscarded } from '../parser/services.js';
import type { WorkspaceProject } from '../workspace/workspace.js';
import { buildProjectWorkspace, initializeValidationServices, orderLibraryIconScope, VALIDATION_ROOT } from './project-workspace.js';

/** One failure of the check. */
export interface ValidationRecord {
  /** `language-services`: an error diagnostic; `views`: an exception escaping view computation and layout */
  origin: 'language-services' | 'views';
  message: string;
  /** The file name as loaded (located records only) */
  file?: string;
  /** 1-based line of the diagnostic's range start (located records only) */
  line?: number;
  /** 1-based column of the diagnostic's range start (located records only) */
  column?: number;
  /** Reporting project on project-aware reads. */
  project?: string;
}

export interface ProjectValidationOptions {
  /** Exact project ID. By default, every loaded project is checked. */
  project?: string;
  /** Compute and lay out views (default `true`). */
  layout?: boolean;
}

export interface LikeC4CheckOptions {
  /** Compute and lay out the views (default `true`), as `likec4 validate` without `--no-layout` */
  layout?: boolean;
  /**
   * Top-level folders of the files to register as projects of that name (as
   * a `likec4.config.json` in each would), so that `import` between them
   * resolves; the views of every named project are laid out.
   */
  projects?: readonly string[];
}

const SOURCES = UriUtils.joinPath(VALIDATION_ROOT, 'src');

/**
 * The document URI of a loaded file name (or of a project folder): one path
 * segment per `/`-separated part, so any other character stays in its
 * segment.  Every segment gets the prefix `_` because joining normalizes
 * empty, `.` and `..` segments, which would give two distinct names one URI
 * (`a//b.c4` and `a/b.c4`, `a/../b.c4` and `b.c4`); with the prefix no
 * segment is special, and the prefix being the same for all keeps the
 * documents in the order of their names.
 */
function documentUri(name: string): URI {
  return UriUtils.joinPath(SOURCES, ...name.split('/').map((segment) => `_${segment}`));
}

/** LSP severity of an error diagnostic. */
const ERROR_SEVERITY = 1;

/**
 * Run the check on `files` (file name → source).  Records are the error
 * diagnostics in document order, then at most one unlocated `views` record.
 * Console output written by LikeC4's code while the check runs is discarded.
 */
export async function checkLikeC4(files: Record<string, string>, options: LikeC4CheckOptions = {}): Promise<ValidationRecord[]> {
  return withConsoleDiscarded(() => runCheck(files, options));
}

export function checkProjectWorkspace(
  sources: Readonly<Record<string, string>>,
  projects: readonly WorkspaceProject[],
  { project, layout }: ProjectValidationOptions,
): Promise<ValidationRecord[]> {
  return withConsoleDiscarded(async () => {
    const { services, documents, contributions, ids } = await buildProjectWorkspace(sources, projects);
    const records: ValidationRecord[] = [];
    for (const document of documents) {
      const contribution = contributions.get(document.uri.toString())!;
      if (project !== undefined && project !== contribution.project) continue;
      for (const diagnostic of languageErrors(document, contribution.shared)) {
        records.push({ ...locatedRecord(contribution.file, diagnostic), project: contribution.project });
      }
    }
    if (layout !== false) {
      for (const [name, id] of ids) {
        if (project !== undefined && project !== name) continue;
        try {
          await services.likec4.LanguageServices.diagrams(id);
        } catch (error) {
          records.push({ origin: 'views', message: errorMessage(error), project: name });
        }
      }
    }
    return records;
  });
}

type ValidationServices = Awaited<ReturnType<typeof initializeValidationServices>>;

/**
 * Load `files` (file name → source) into `services` as flat documents, one
 * per file at its {@link documentUri}, and build them with validation.
 * Returns the loaded file name of each document URI.
 */
export async function loadFlatSources(services: ValidationServices, files: Readonly<Record<string, string>>): Promise<Map<string, string>> {
  const workspace = services.shared.workspace;
  const names = new Map<string, string>();
  const documents = Object.entries(files).map(([name, text]) => {
    const uri = documentUri(name);
    names.set(uri.toString(), name);
    const document = workspace.LangiumDocumentFactory.fromString(text, uri);
    workspace.LangiumDocuments.addDocument(document);
    return document;
  });
  orderLibraryIconScope(workspace.IndexManager, uri => names.get(uri));
  await workspace.DocumentBuilder.build(documents, { validation: true });
  return names;
}

async function runCheck(files: Record<string, string>, options: LikeC4CheckOptions): Promise<ValidationRecord[]> {
  const services = await initializeValidationServices();
  const workspace = services.shared.workspace;
  const projects = options.projects ?? [];
  for (const name of projects) {
    await workspace.ProjectsManager.registerProject({ config: { name }, folderUri: documentUri(name) });
  }

  const names = await loadFlatSources(services, files);

  const records: ValidationRecord[] = [];
  for (const document of workspace.LangiumDocuments.userDocuments) {
    const file = names.get(document.uri.toString());
    if (file === undefined) continue;
    for (const diagnostic of languageErrors(document)) {
      records.push(locatedRecord(file, diagnostic));
    }
  }

  if (options.layout !== false) {
    type ProjectId = Parameters<typeof services.likec4.LanguageServices.diagrams>[0];
    const projectIds: ProjectId[] = projects.length > 0 ? projects.map((p) => p as ProjectId) : [undefined];
    try {
      for (const projectId of projectIds) await services.likec4.LanguageServices.diagrams(projectId);
    } catch (e) {
      records.push({ origin: 'views', message: errorMessage(e) });
    }
  }
  return records;
}

type Diagnostic = NonNullable<LangiumDocument['diagnostics']>[number];

function languageErrors(document: LangiumDocument, shared = false): Diagnostic[] {
  const errors = (document.diagnostics ?? []).filter(diagnostic => diagnostic.severity === ERROR_SEVERITY);
  if (!shared || errors.length < 2) return errors;

  const linking = new Set(errors.filter(diagnostic => diagnostic.data?.code === DocumentValidator.LinkingError)
    .map(diagnostic => rangeKey(diagnostic.range)));
  const unresolvedEndpoints = new Set<string>();
  for (const reference of document.references) {
    const range = reference.$refNode?.range;
    if (range === undefined || !linking.has(rangeKey(range))) continue;
    for (let node = reference.error?.info.container; node?.$container; node = node.$container) {
      const { $container: parent, $containerProperty: role } = node;
      if (role !== 'source' && role !== 'target') continue;
      if (parent.$type !== 'Relation' && parent.$type !== 'ExtendRelation' && parent.$type !== 'DeploymentRelation') continue;
      const endpoint = GrammarUtils.findNodeForProperty(parent.$cstNode, role);
      if (endpoint) unresolvedEndpoints.add(`${role}:${rangeKey(endpoint.range)}`);
      break;
    }
  }

  return errors.filter(diagnostic => {
    if (diagnostic.data?.code === DocumentValidator.LinkingError) return true;
    // LikeC4's contextual checks have no diagnostic code in 1.60.0.
    const message = diagnosticMessage(diagnostic);
    const role = message === 'Source not resolved' || message === 'DeploymentRelation source not resolved' ? 'source'
      : message === 'Target not resolved' || /^DeploymentRelation target '[\s\S]*' not resolved$/.test(message) ? 'target'
      : undefined;
    return role === undefined || !unresolvedEndpoints.has(`${role}:${rangeKey(diagnostic.range)}`);
  });
}

function rangeKey({ start, end }: Diagnostic['range']): string {
  return `${start.line}:${start.character}-${end.line}:${end.character}`;
}

function diagnosticMessage(diagnostic: Diagnostic): string {
  // LSP 3.18 allows a markup message; its text is the message.
  return typeof diagnostic.message === 'string' ? diagnostic.message : diagnostic.message.value;
}

function locatedRecord(file: string, diagnostic: Diagnostic): ValidationRecord {
  return {
    origin: 'language-services',
    message: diagnosticMessage(diagnostic),
    file,
    line: diagnostic.range.start.line + 1,
    column: diagnostic.range.start.character + 1,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
