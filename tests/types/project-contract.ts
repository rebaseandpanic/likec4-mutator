import {
  LikeC4Mutator,
  LikeC4Workspace,
  type EffectiveProjectConfig,
  type SuppliedWorkspaceInput,
  type WorkspaceProject,
} from '../../src/index.js';

export async function workspaceContract(input: SuppliedWorkspaceInput): Promise<void> {
  const supplied = await LikeC4Workspace.fromFiles(input);
  const directory = await LikeC4Workspace.fromDirectory('architecture');
  const inventory: readonly WorkspaceProject[] = supplied.projects;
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
  // @ts-expect-error A nested include list is immutable.
  config.include?.paths.push('other');
  // @ts-expect-error The exclusion list is immutable.
  config.exclude?.push('other');
  // @ts-expect-error Nested style settings are immutable.
  config.styles!.defaults!.color = 'red';
}
