/**
 * The read commands, from the read table: one command per public model read
 * of the mutator (`serialize` and the lower-level `C4Query` aside), with a
 * flag per parameter of the method (its filter fields, or the addressed id;
 * see `encoding.ts`) and the shared flags `--dir` and `--json`.
 *
 * Output: readable text, or with `--json` the method's value unchanged.  A
 * `get-*` command whose construct does not exist exits 1 with the reason on
 * stderr and nothing on stdout; `get-specification` of a model without a
 * specification and an empty list succeed.
 *
 * The table is tied to the mutator at compile time: every public method is
 * an `apply` operation, a read entry, or named in {@link NOT_READ}.
 */
import { sep } from 'node:path';
import type { Command } from 'commander';
import type { LikeC4Mutator } from '../mutator/mutator.js';
import type { Mutation } from '../mutations-file.js';
import { checkViewSelector } from '../mutator/view-address.js';
import { checkMetadataOwnerShape } from '../mutator/metadata-owner.js';
import { GeneratedViewsUnavailableError, InvalidWriteError } from '../mutator/write-checks.js';
import type {
  ComputedViewProvenance,
  DeploymentEndpoint,
  ElementInfo,
  MetadataOwner,
  MetadataSourceInfo,
  MetadataSubjectEntry,
  SourceRange,
  ViewAddress,
  ViewSelector,
} from '../query/types.js';
import {
  addFieldOptions,
  decodeFieldOptions,
  type FieldFlag,
  fieldFlags,
  normalizeMetadataOwnerFiles,
  occurrenceFlagError,
  selectorFlagError,
} from './encoding.js';
import { loadWorkspace } from './files.js';
import type { OperationCommandContext } from './operation-commands.js';

/** The public methods of the mutator. */
type PublicMethod = { [K in keyof LikeC4Mutator]: LikeC4Mutator[K] extends (...args: never[]) => unknown ? K : never }[keyof LikeC4Mutator];

/** How a read method takes its parameters. */
type ReadForm =
  /** No parameter */
  | 'none'
  /** One parameter, the addressed construct; required */
  | 'address'
  /** One optional filter object; each field a parameter */
  | 'filter';

/** One read command: the method it calls, its parameters and its text output. */
export interface ReadCommand<M extends PublicMethod = PublicMethod> {
  readonly command: string;
  readonly method: M;
  readonly description: string;
  readonly form: ReadForm;
  /**
   * The parameters, by the name the method gives them (the field of the
   * filter, or the address); each one string flag, named by the parameter in
   * kebab-case unless `flag` is given; a `viewSelector` parameter is a
   * view selector (`--id` or `--view-address`, see `FieldKind`); a `json`
   * parameter is one JSON value (`--owner <json>`).
   */
  readonly params: readonly { readonly name: string; readonly flag?: string; readonly description: string; readonly kind?: 'viewSelector' | 'json' }[];
  /** The reason a `get-*` command prints when the method finds nothing (`null`), naming the address */
  readonly notFound?: (address: string) => string;
  /** The text of a `null` value that is not a failure (`get-specification` of a model without one) */
  readonly nullText?: string;
  /** The text output of the method's value (a found value, for a `get-*` command) */
  readonly render: (value: NonNullable<Awaited<ReturnType<LikeC4Mutator[M]>>>) => string[];
}

/** An unnamed view address as the text output prints it: `<file> #<occurrence>`. */
function addressText(address: ViewAddress): string {
  return `${address.file} #${address.occurrence}`;
}

/**
 * The view selector of a read command, checked as writes check it (P6):
 * required, then well-formed; an address file has the host separator
 * translated.  Refusals name the flag (`--id`, `--view-address`,
 * `--view-address.file`, `--view-address.occurrence`).
 */
function readViewSelector(flags: readonly FieldFlag[], opts: Readonly<Record<string, unknown>>, selector: unknown): ViewSelector {
  if (selector === undefined || selector === '') {
    throw selectorFlagError(flags, opts, new InvalidWriteError('id', 'required: a view id, or an unnamed view address with --view-address'));
  }
  try {
    checkViewSelector(selector, 'id');
  } catch (err) {
    if (err instanceof InvalidWriteError) throw selectorFlagError(flags, opts, err);
    throw err;
  }
  return typeof selector === 'string' ? selector : { ...selector, file: selector.file.split(sep).join('/') };
}

/**
 * The metadata owner of `get-metadata-source`, checked before the workspace
 * is loaded (step 1 of the validation order) and with the host separator
 * translated in its file fields (D14).  A refusal names the flag
 * (`--owner`, `--owner.<key>`, `--owner.<key>.<field>`).
 */
function readMetadataOwner(flags: readonly FieldFlag[], opts: Readonly<Record<string, unknown>>, owner: unknown): MetadataOwner {
  try {
    checkMetadataOwnerShape(owner);
  } catch (err) {
    if (err instanceof InvalidWriteError) throw occurrenceFlagError(flags, opts, err);
    throw err;
  }
  return normalizeMetadataOwnerFiles(owner);
}

/** `<file>:<line>:<column> (<offset>-<end>)`, the line and column 1-based. */
function rangeText(file: string, range: SourceRange): string {
  return `${file}:${range.line + 1}:${range.column + 1} (${range.offset}-${range.end})`;
}

/** A subject's identity as the text output prints it; `<->` marks a bidirectional relationship. */
function subjectText(subject: MetadataSubjectEntry): string {
  switch (subject.type) {
    case 'element':
      return `element ${subject.fqn}`;
    case 'deploymentNode':
    case 'deploymentInstance':
      return `${subject.type} ${subject.id}`;
    case 'relationship':
    case 'deploymentRelationship': {
      const [source, target] = subject.type === 'relationship'
        ? [subject.sourceFqn, subject.targetFqn]
        : [endpoint(subject.source), endpoint(subject.target)];
      return [`${subject.type} ${source} ${subject.bidirectional ? '<->' : '->'} ${target}`,
        ...(subject.kind ? [`[${subject.kind}]`] : []), ...quoted(subject.title)].join('  ');
    }
  }
}

/**
 * The text output of a metadata source read: one line per subject (identity,
 * declaration, `present` or `absent`, effective metadata as JSON), then one
 * line per block (number, range, `read` or `not read`) followed by one
 * indented line per attribute (key, `#<occurrence>`, range, form and value
 * as JSON, or `no value` for a recovered attribute).
 */
function metadataSourceLines(info: MetadataSourceInfo): string[] {
  const lines = info.subjects.map(subject => [
    `subject ${subjectText(subject)}`,
    rangeText(subject.file, subject.sourceRange),
    subject.present ? 'present' : 'absent',
    `metadata ${JSON.stringify(subject.metadata)}`,
  ].join('  '));
  if (info.blocks.length === 0) lines.push('No metadata blocks found');
  for (const block of info.blocks) {
    lines.push(`block ${block.block}  ${rangeText(block.file, block.sourceRange)}  ${block.read ? 'read' : 'not read'}`);
    for (const attribute of block.attributes) {
      lines.push([
        `  ${attribute.key} #${attribute.occurrence}`,
        rangeText(block.file, attribute.sourceRange),
        attribute.form === undefined ? 'no value' : `${attribute.form} ${JSON.stringify(attribute.value)}`,
      ].join('  '));
    }
  }
  return lines;
}

/** The provenance of a generated view as the text output prints it. */
function provenanceText(provenance: ComputedViewProvenance): string {
  return provenance.kind === 'implicit' ? `implicit ${provenance.element}` : provenance.kind;
}

/** A read entry, typed by its method. */
function read<M extends PublicMethod>(entry: ReadCommand<M>): ReadCommand<M> {
  return entry;
}

/** `"title"` when there is one. */
function quoted(text: string | undefined): string[] {
  return text ? [`"${text}"`] : [];
}

/** A list rendered one line per item, or `No <what> found`. */
function listed<T>(what: string, line: (item: T) => string): (items: T[]) => string[] {
  return (items) => (items.length === 0 ? [`No ${what} found`] : items.map(line));
}

/** `<label>: <value>` lines for the values given, labels padded to one width. */
function fields(entries: ReadonlyArray<readonly [string, string | undefined]>): string[] {
  const given = entries.filter((entry): entry is readonly [string, string] => entry[1] !== undefined && entry[1] !== '');
  const width = Math.max(...given.map(([label]) => label.length)) + 2;
  return given.map(([label, value]) => `${`${label}:`.padEnd(width)}${value}`);
}

function endpoint(e: DeploymentEndpoint): string {
  return e.element !== undefined ? `${e.id} (${e.element})` : e.id;
}

/** The text of an element, as `get-element` has printed it. */
function elementLines(el: ElementInfo): string[] {
  const lines = [`FQN:         ${el.fqn}`, `Name:        ${el.name}`, `Kind:        ${el.kind}`];
  if (el.title) lines.push(`Title:       ${el.title}`);
  if (el.summary) lines.push(`Summary:     ${el.summary}`);
  if (el.description) lines.push(`Description: ${el.description}`);
  if (el.technology) lines.push(`Technology:  ${el.technology}`);
  if (el.parentFqn) lines.push(`Parent:      ${el.parentFqn}`);
  if (el.children.length > 0) lines.push(`Children:    ${el.children.join(', ')}`);
  if (el.tags && el.tags.length > 0) lines.push(`Tags:        ${el.tags.join(', ')}`);
  if (el.fromSpecification) {
    // 1-based line of the kind declaration whose defaults apply.
    const spec = el.fromSpecification;
    lines.push(`Kind spec:   ${spec.file ?? '<unnamed>'}:${spec.sourceRange.line + 1}`);
  }
  if (el.extendedBy.length > 0) {
    // 1-based line of each `extend` block that contributes to the element.
    const places = el.extendedBy.map((e) => `${e.file ?? '<unnamed>'}:${e.sourceRange.line + 1}`);
    lines.push(`Extended by: ${places.join(', ')}`);
  }
  return lines;
}

/**
 * The read commands, in the order the program lists them.  `get-element`
 * has a second mode, `--source`, reading `getElementSource` (see
 * {@link NOT_READ}).
 */
export const READ_COMMANDS = [
  read({
    command: 'list-elements',
    method: 'listElements',
    description: 'List all elements across the LikeC4 files in a directory',
    form: 'filter',
    params: [
      { name: 'kind', description: 'Filter by element kind' },
      { name: 'parentFqn', flag: 'parent', description: 'Filter by parent FQN' },
    ],
    render: listed('elements', (el) => [el.fqn, `[${el.kind}]`, ...quoted(el.title), ...(el.technology ? [`(${el.technology})`] : [])].join('  ')),
  }),
  read({
    command: 'get-element',
    method: 'getElement',
    description: 'Get a single element by its fully qualified name',
    form: 'address',
    params: [{ name: 'fqn', description: 'Fully qualified name of the element' }],
    notFound: (fqn) => `Element '${fqn}' not found`,
    render: elementLines,
  }),
  read({
    command: 'get-relationships',
    method: 'getRelationships',
    description: 'List the relationships of the model, optionally by source and target',
    form: 'filter',
    params: [
      { name: 'sourceFqn', description: 'Filter by source element FQN' },
      { name: 'targetFqn', description: 'Filter by target element FQN' },
    ],
    render: listed('relationships', (r) => [`${r.sourceFqn} -> ${r.targetFqn}`, ...(r.kind ? [`[${r.kind}]`] : []), ...quoted(r.title)].join('  ')),
  }),
  read({
    command: 'get-specification',
    method: 'getSpecification',
    description: 'Show specification names. JSON includes kind, tag and color declarations with source locations',
    form: 'none',
    params: [],
    nullText: 'No specification',
    render: (spec) =>
      fields([
        ['Element kinds', spec.elementKinds.join(', ') || '(none)'],
        ['Relationship kinds', spec.relationshipKinds.join(', ') || '(none)'],
        ['Deployment node kinds', spec.deploymentNodeKinds?.join(', ')],
        ['Tags', spec.tags.join(', ') || '(none)'],
      ]),
  }),
  read({
    command: 'list-imports',
    method: 'listImports',
    description: 'List the selected project’s import declarations and their targets',
    form: 'none',
    params: [],
    render: listed('imports', declaration => {
      const items = declaration.items.map(item => `${item.name} → ${item.target?.fqn ?? 'unresolved'}`);
      return `${declaration.file}:${declaration.range.line + 1}:${declaration.range.column + 1}  ${declaration.project}  ${items.join(', ')}`;
    }),
  }),
  read({
    command: 'list-library-icons',
    method: 'listLibraryIcons',
    description: 'List built-in and declared library icons',
    form: 'filter',
    params: [{ name: 'kind', description: 'Filter by kind (builtin or custom)' }],
    render: listed('library icons', icon => icon.kind === 'custom'
      ? `${icon.name}  [custom]  ${icon.file}:${icon.range.line + 1}:${icon.range.column + 1}`
      : `${icon.name}  [builtin]`),
  }),
  read({
    command: 'get-library-icon',
    method: 'getLibraryIcon',
    description: 'Show the library icon resolved by its qualified name',
    form: 'address',
    params: [{ name: 'name', description: 'Qualified icon name' }],
    notFound: name => `Library icon '${name}' not found`,
    render: icon => fields([
      ['Name', icon.name], ['Kind', icon.kind],
      ['Declared at', icon.kind === 'custom' ? `${icon.file}:${icon.range.line + 1}:${icon.range.column + 1}` : undefined],
    ]),
  }),
  read({
    command: 'list-library-icon-uses',
    method: 'listLibraryIconUses',
    description: 'List written library icon references and their resolutions',
    form: 'filter',
    params: [{ name: 'name', description: 'Filter by qualified icon name' }, { name: 'file', description: 'Filter by source file' }],
    render: listed('library icon uses', use => `${use.file}:${use.range.line + 1}:${use.range.column + 1}  ${use.name}  [${use.target?.kind ?? 'unresolved'}]`),
  }),
  read({
    command: 'list-views',
    method: 'listViews',
    description: 'List the views, optionally by type and file. JSON includes written dynamic flows',
    form: 'filter',
    params: [
      { name: 'type', description: 'Filter by view type (element, dynamic or deployment)' },
      { name: 'file', description: 'Filter by the loaded file the view is declared in' },
    ],
    render: listed('views', (v) => [v.id ?? (v.address ? addressText(v.address) : '<unnamed>'), `[${v.type}]`, ...quoted(v.title), `(${v.file})`].join('  ')),
  }),
  read({
    command: 'list-blocks',
    method: 'listBlocks',
    description: 'List top-level blocks in document and source order',
    form: 'filter',
    params: [
      { name: 'type', description: 'Filter by block type: specification, model, deployment, views or global' },
      { name: 'file', description: 'Filter by the loaded file the block is written in' },
    ],
    render: listed('blocks', b => [`${b.file}#${b.index}`, b.type, ...quoted(b.folder)].join('  ')),
  }),
  read({
    command: 'list-views-blocks',
    method: 'listViewsBlocks',
    description: 'List the views blocks with their folder, shared styles and views, optionally of one file',
    form: 'filter',
    params: [{ name: 'file', description: 'Filter by the loaded file the block is written in' }],
    render: listed('views blocks', (b) =>
      [
        `${b.file}#${b.index}`,
        ...quoted(b.folder),
        `views: ${b.views.length === 0 ? '-' : b.views.map((v) => v ?? '<unnamed>').join(', ')}`,
        `styles: ${b.styles.length}`,
      ].join('  '),
    ),
  }),
  read({
    command: 'get-globals',
    method: 'getGlobals',
    description: 'Get the global predicate groups, dynamic predicate groups, styles and style groups',
    form: 'none',
    params: [],
    render: (g) => {
      const line = (type: string) => (d: { name: string; file: string; sourceRange: { line: number } }) =>
        `${type}  ${d.name}  (${d.file}:${d.sourceRange.line + 1})`;
      const lines = [
        ...g.predicateGroups.map(line('predicateGroup')),
        ...g.dynamicPredicateGroups.map(line('dynamicPredicateGroup')),
        ...g.styles.map(line('style')),
        ...g.styleGroups.map(line('styleGroup')),
      ];
      return lines.length === 0 ? ['No global definitions found'] : lines;
    },
  }),
  read({
    command: 'get-view',
    method: 'getView',
    description: 'Get a single view by its id, or an unnamed view by its address. JSON includes written dynamic flows',
    form: 'address',
    params: [{ name: 'id', description: 'Id of the view', kind: 'viewSelector' }],
    notFound: (id) => `View '${id}' not found`,
    render: (v) =>
      fields([
        ['ID', v.id ?? undefined],
        ['Address', v.address ? addressText(v.address) : undefined],
        ['Type', v.type],
        ['Title', v.title],
        ['Of', v.of?.text],
        ['Extends', v.extends?.text],
        ['Tags', v.tags?.join(', ')],
        ['File', `${v.file}:${v.sourceRange.line + 1}`],
        ['Rules', String(v.rules.length)],
        ['Steps', v.steps === undefined ? undefined : String(v.steps.length)],
      ]),
  }),
  read({
    command: 'list-computed-views',
    method: 'listComputedViews',
    description: 'List the views LikeC4 generates for the project (the generated index and implicit views)',
    form: 'none',
    params: [],
    render: listed('generated views', (v) => [v.id, `[${v.type}]`, ...quoted(v.title ?? undefined), `(${provenanceText(v.provenance)})`].join('  ')),
  }),
  read({
    command: 'get-computed-view',
    method: 'getComputedView',
    description: 'Get a single view LikeC4 generates for the project, by its id',
    form: 'address',
    params: [{ name: 'id', description: 'Id of the generated view' }],
    notFound: (id) => `Generated view '${id}' not found`,
    render: (v) =>
      fields([
        ['ID', v.id],
        ['Type', v.type],
        ['Title', v.title ?? undefined],
        ['Provenance', provenanceText(v.provenance)],
      ]),
  }),
  read({
    command: 'list-deployment-nodes',
    method: 'listDeploymentNodes',
    description: 'List the deployment nodes, optionally by kind and parent',
    form: 'filter',
    params: [
      { name: 'kind', description: 'Filter by deployment node kind' },
      { name: 'parentId', description: 'Filter by the id of the parent node' },
    ],
    render: listed('deployment nodes', (n) => [n.id, `[${n.kind}]`, ...quoted(n.title)].join('  ')),
  }),
  read({
    command: 'get-deployment-node',
    method: 'getDeploymentNode',
    description: 'Get a single deployment node by its id',
    form: 'address',
    params: [{ name: 'id', description: 'Id of the deployment node' }],
    notFound: (id) => `Deployment node '${id}' not found`,
    render: (n) =>
      fields([
        ['ID', n.id],
        ['Kind', n.kind],
        ['Title', n.title],
        ['Summary', n.summary],
        ['Description', n.description],
        ['Technology', n.technology],
        ['Parent', n.parentId],
      ]),
  }),
  read({
    command: 'get-deployment-node-kind',
    method: 'getDeploymentNodeKind',
    description: 'Get the declaration of a deployment node kind',
    form: 'address',
    params: [{ name: 'kind', description: 'Name of the deployment node kind' }],
    notFound: (kind) => `Deployment node kind '${kind}' not found`,
    render: (k) =>
      fields([
        ['Kind', k.kind],
        ['Title', k.title],
        ['Summary', k.summary],
        ['Description', k.description],
        ['Technology', k.technology],
        ['Tags', k.tags?.join(', ')],
        ['File', k.file === undefined ? undefined : `${k.file}:${k.sourceRange.line + 1}`],
      ]),
  }),
  read({
    command: 'list-deployment-instances',
    method: 'listDeploymentInstances',
    description: 'List the deployed instances, optionally by node and element',
    form: 'filter',
    params: [
      { name: 'nodeId', description: 'Filter by the id of the node holding the instance' },
      { name: 'element', description: 'Filter by the FQN of the deployed element' },
    ],
    render: listed('deployment instances', (i) => [i.id, `[instanceOf ${i.element}]`, ...quoted(i.title)].join('  ')),
  }),
  read({
    command: 'get-deployment-instance',
    method: 'getDeploymentInstance',
    description: 'Get a single deployed instance by its id',
    form: 'address',
    params: [{ name: 'id', description: 'Id of the deployed instance' }],
    notFound: (id) => `Deployment instance '${id}' not found`,
    render: (i) =>
      fields([
        ['ID', i.id],
        ['Element', i.element],
        ['Title', i.title],
        ['Summary', i.summary],
        ['Description', i.description],
        ['Technology', i.technology],
        ['Parent', i.parentId],
      ]),
  }),
  read({
    command: 'list-deployment-relationships',
    method: 'listDeploymentRelationships',
    description: 'List the deployment relationships, optionally by source, target and kind',
    form: 'filter',
    params: [
      { name: 'source', description: 'Filter by source node or instance id' },
      { name: 'target', description: 'Filter by target node or instance id' },
      { name: 'kind', description: 'Filter by relationship kind' },
    ],
    render: listed('deployment relationships', (r) =>
      [`${endpoint(r.source)} ${r.bidirectional ? '<->' : '->'} ${endpoint(r.target)}`, ...(r.kind ? [`[${r.kind}]`] : []), ...quoted(r.title)].join('  '),
    ),
  }),
  read({
    command: 'get-metadata-source',
    method: 'getMetadataSource',
    description: 'Read the metadata blocks of one owner as written, with the effective metadata of the constructs they contribute to',
    form: 'address',
    params: [{
      name: 'owner',
      description: 'The owner as a JSON object with one key: element, elementExtend, relationship, relationshipExtend, ' +
        'deploymentNode, deploymentExtend, deploymentInstance or deploymentRelationship, with the selector of that construct',
      kind: 'json',
    }],
    render: metadataSourceLines,
  }),
] as const;

/**
 * The public methods of the mutator that are neither an `apply` operation
 * nor a read entry: `serialize` (the files, not the model), `validate` and
 * the semantic `validateModel` (checks, not reads) and `getElementSource`,
 * read by `get-element --source`.
 */
export const NOT_READ = ['serialize', 'validate', 'validateModel', 'getElementSource'] as const satisfies readonly PublicMethod[];

/** The public methods the tables do not classify; must be none. */
type Unclassified = Exclude<PublicMethod, Mutation['op'] | (typeof READ_COMMANDS)[number]['method'] | (typeof NOT_READ)[number]>;

// Fails to compile, naming the method, when a public method of the mutator is unclassified.
const EVERY_METHOD_CLASSIFIED: [Unclassified] extends [never] ? true : { unclassified: Unclassified } = true;
void EVERY_METHOD_CLASSIFIED;

/** The flags of a read command's parameters. */
export function readFlags(entry: ReadCommand): FieldFlag[] {
  const specs = Object.fromEntries(entry.params.map((p) => [p.name, { kind: p.kind ?? 'string' as const, ...(entry.form === 'address' && { required: true as const }) }]));
  const renames = Object.fromEntries(entry.params.flatMap((p) => (p.flag !== undefined ? [[p.name, p.flag]] : [])));
  return fieldFlags(specs, renames);
}

/** Add the command of `entry` to `program`. */
function addReadCommand(program: Command, entry: ReadCommand, context: OperationCommandContext): void {
  const { io } = context;
  const flags = readFlags(entry);
  const command = program.command(entry.command).description(entry.description).requiredOption('--dir <path>', context.dirDescription);
  const descriptions = new Map(entry.params.map((p) => [p.name, p.description]));
  addFieldOptions(command, flags, (flag) => descriptions.get(flag.field) ?? flag.field, new Set(entry.form === 'address' ? flags.map((f) => f.flag) : []));
  const sourceMode = entry.method === 'getElement';
  if (sourceMode) command.option('--source', 'Output the raw DSL source text of the element (getElementSource)');
  command
    .option('--project <id>', 'Select an exact project')
    .option('--json', 'Output the value the library returns, as JSON')
    .action(context.action(async (opts: Record<string, unknown> & { dir: string; project?: string; json?: boolean; source?: boolean }) => {
      try {
        const given = decodeFieldOptions(flags, opts);
        if (entry.form === 'filter' && typeof given.file === 'string') given.file = given.file.split(sep).join('/');
        const args = entry.form === 'none' ? [] : entry.form === 'address' ? [given[flags[0].field]] : [given];
        // A view selector is checked before the workspace is loaded (P6).
        if (entry.form === 'address' && flags[0].kind === 'viewSelector') args[0] = readViewSelector(flags, opts, args[0]);
        // A metadata owner too, as step 1 of its validation order (lc4m-15.79).
        if (entry.method === 'getMetadataSource') args[0] = readMetadataOwner(flags, opts, args[0]);
        const workspace = await loadWorkspace(opts.dir, io.stderr);
        const mutator = workspace.bind(opts.project);
        const method = sourceMode && opts.source ? 'getElementSource' : entry.method;
        // Awaited so that an asynchronous read (the generated views) is printed and fails here too.
        const value = await (mutator[method] as (...a: unknown[]) => unknown).apply(mutator, args);
        if (value === null && entry.notFound) {
          io.stderr.write(`${entry.notFound(typeof args[0] === 'object' && args[0] !== null ? addressText(args[0] as ViewAddress) : String(args[0]))}\n`);
          return 1;
        }
        if (opts.json) {
          io.stdout.write(JSON.stringify(value, null, 2) + '\n');
        } else if (method === 'getElementSource') {
          io.stdout.write(`${value as string}\n`);
        } else if (value === null) {
          io.stdout.write(`${entry.nullText}\n`);
        } else {
          for (const line of (entry.render as (v: unknown) => string[])(value)) io.stdout.write(`${line}\n`);
        }
        return 0;
      } catch (err) {
        if (entry.method === 'listBlocks' && err instanceof InvalidWriteError) {
          io.stderr.write(`Error: --${err.field}: ${err.detail}\n`);
          return 1;
        }
        if (entry.method === 'getMetadataSource' && err instanceof InvalidWriteError) {
          io.stderr.write(`Error: ${occurrenceFlagError(flags, opts, err).message}\n`);
          return 1;
        }
        if (err instanceof GeneratedViewsUnavailableError) {
          io.stderr.write(`Error: [${err.reason}] ${err.detail}\n`);
          return 1;
        }
        io.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
        return 1;
      }
    }));
}

/** Add the read commands to `program`, in table order. */
export function addReadCommands(program: Command, context: OperationCommandContext): void {
  const { io } = context;
  program.command('list-projects')
    .description('List all projects and their contributing files')
    .requiredOption('--dir <path>', context.dirDescription)
    .option('--json', 'Output the project inventory as JSON')
    .action(context.action(async (opts: { dir: string; json?: boolean }) => {
      try {
        const { projects } = await loadWorkspace(opts.dir, io.stderr);
        if (opts.json) io.stdout.write(JSON.stringify(projects, null, 2) + '\n');
        else for (const project of projects) {
          io.stdout.write(`${project.id}  (${project.root || '.'})\n`);
          for (const file of project.files) io.stdout.write(`  ${file}\n`);
        }
        return 0;
      } catch (error) {
        io.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
        return 1;
      }
    }));
  program.command('get-project-config')
    .description('Show the effective configuration of the selected project')
    .requiredOption('--dir <path>', context.dirDescription)
    .option('--project <id>', 'Select an exact project')
    .option('--json', 'Output the effective configuration as JSON')
    .action(context.action(async (opts: { dir: string; project?: string; json?: boolean }) => {
      try {
        const workspace = await loadWorkspace(opts.dir, io.stderr);
        const project = workspace.select(opts.project);
        if (opts.json) io.stdout.write(JSON.stringify(project.config, null, 2) + '\n');
        else for (const line of fields([
          ['Project', project.id], ['Config file', project.configFile],
          ...Object.entries(project.config).map(([name, value]) => [name, typeof value === 'string' ? value : JSON.stringify(value)] as const),
        ])) io.stdout.write(`${line}\n`);
        return 0;
      } catch (error) {
        io.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
        return 1;
      }
    }));
  for (const entry of READ_COMMANDS) addReadCommand(program, entry as ReadCommand, context);
}
