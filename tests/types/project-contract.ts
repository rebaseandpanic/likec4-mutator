import {
  generateElement,
  LikeC4Mutator,
  LikeC4Workspace,
  type EffectiveProjectConfig,
  type SuppliedWorkspaceInput,
  type WorkspaceProject,
  type WorkspaceWarning,
} from '../../src/index.js';

export async function workspaceContract(input: SuppliedWorkspaceInput): Promise<void> {
  const supplied = await LikeC4Workspace.fromFiles(input);
  const directory = await LikeC4Workspace.fromDirectory('architecture');
  const inventory: readonly WorkspaceProject[] = supplied.projects;
  const suppliedWarnings: readonly WorkspaceWarning[] = supplied.warnings;
  const directoryWarnings: readonly WorkspaceWarning[] = directory.warnings;
  const record: WorkspaceWarning = directory.warnings[0];
  const code: 'include-file-threshold' = record.code;
  const warningProject: string = record.project;
  const configFile: string = record.configFile;
  const includeIndex: number = record.includeIndex;
  const includePath: string = record.includePath;
  const includeDirectory: string = record.includeDirectory;
  const fileCount: number = record.fileCount;
  const fileThreshold: number = record.fileThreshold;
  void [suppliedWarnings, directoryWarnings, code, warningProject, configFile, includeIndex, includePath,
    includeDirectory, fileCount, fileThreshold];
  const project: WorkspaceProject = directory.select('default');
  const id: string = project.id;
  const config: EffectiveProjectConfig = project.config;
  const aliases: Readonly<Record<string, string>> = config.imageAliases;
  const implicitViews: boolean = config.implicitViews;
  const inference: boolean = config.inferTechnologyFromIcon;
  const includePaths: readonly string[] | undefined = config.include?.paths;
  const exclusions: readonly string[] | undefined = config.exclude;
  const style: string | undefined = config.styles?.defaults?.color;
  const editable: readonly string[] = project.editableFiles;
  const bound: LikeC4Mutator = supplied.bind(id);
  const selected: WorkspaceProject | undefined = bound.project;
  const sources: Record<string, string> = bound.serialize();
  const legacy: LikeC4Mutator = LikeC4Mutator.fromFiles(sources);
  const syntax: string[] = legacy.validate();
  void [inventory, aliases, implicitViews, inference, editable, selected, syntax, includePaths, exclusions, style];

  // @ts-expect-error Workspace input describes the virtual root as well as its files.
  LikeC4Workspace.fromFiles({ files: {} });
  // @ts-expect-error Supplied configs are source text, like an on-disk config.
  LikeC4Workspace.fromFiles({ rootName: 'app', files: {}, configs: { '.likec4rc': {} } });
  // @ts-expect-error Selectors use assigned string IDs.
  supplied.bind(1);
  // @ts-expect-error Inventory is immutable.
  supplied.projects.push(project);
  // @ts-expect-error Warnings cannot be appended.
  supplied.warnings.push(record);
  // @ts-expect-error The load's warning list cannot be replaced.
  supplied.warnings = [];
  // @ts-expect-error Individual warning fields are immutable.
  supplied.warnings[0].fileCount = 1;
  // @ts-expect-error A nested include list is immutable.
  config.include?.paths.push('other');
  // @ts-expect-error The exclusion list is immutable.
  config.exclude?.push('other');
  // @ts-expect-error Nested style settings are immutable.
  config.styles!.defaults!.color = 'red';
}

export function declarationEditContract(mutator: LikeC4Mutator): void {
  generateElement({ indent: '  ', name: 'api', kind: 'service', title: 'API', textPlacement: { title: 'inline' } });
  mutator.addElement(null, { name: 'api', kind: 'service', title: 'API', textPlacement: { title: 'body' } });
  mutator.updateElement('api', {
    kind: 'worker', declarationForm: 'kind-first', description: null, textPlacement: { summary: 'remove-inline' },
  });
  mutator.updateDeploymentNode('prod', { kind: 'worker', declarationForm: 'name-first', title: null });
  mutator.updateDeploymentInstance('prod.api', { element: 'other', summary: null });

  // @ts-expect-error Creation accepts only inline and body choices.
  mutator.addElement(null, { name: 'api', kind: 'service', textPlacement: { title: 'remove-inline' } });
  // @ts-expect-error Description has only a named body assignment.
  mutator.updateElement('api', { textPlacement: { description: 'body' } });
  // @ts-expect-error Deployment node updates have no logical placement fields.
  mutator.updateDeploymentNode('prod', { textPlacement: { title: 'inline' } });
  // @ts-expect-error Instances use the instanceOf spelling.
  mutator.updateDeploymentInstance('prod.api', { declarationForm: 'kind-first' });
  // @ts-expect-error Instance updates have no logical placement fields.
  mutator.updateDeploymentInstance('prod.api', { textPlacement: { title: 'body' } });
  // @ts-expect-error Instance updates do not reassign kinds.
  mutator.updateDeploymentInstance('prod.api', { kind: 'worker' });
}
