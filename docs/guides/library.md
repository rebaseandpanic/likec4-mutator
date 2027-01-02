# Library API

[Documentation](../README.md)

```typescript
import { LikeC4Mutator } from 'likec4-mutator';

const mutator = LikeC4Mutator.fromFiles({
  'model.c4': `
specification {
  element service
  element database
  tag internal
  tag critical
  tag deprecated
}
model {
  app = service 'My App' {
    api = service 'API'
  }
}
views {
  view index {
    include *
  }
}
`,
  'views/ops.c4': `
views 'Ops' {
}
`,
});

// Query
const el = mutator.getElement('app');
const all = mutator.listElements({ kind: 'service' });
const rels = mutator.getRelationships({ sourceFqn: 'app' });
const source = mutator.getElementSource('app');
const spec = mutator.getSpecification();
const views = mutator.listViews();
// An unnamed view (`id: null`) is selected by the address it is listed with
const unnamed = views.find((v) => v.address !== undefined);
if (unnamed?.address) mutator.updateView(unnamed.address, { title: 'Overview' });
const blocks = mutator.listViewsBlocks();
const globals = mutator.getGlobals();

// Add element (all properties)
mutator.addElement('app', {
  name: 'db',
  kind: 'database',
  title: 'PostgreSQL',
  summary: 'Primary data store',
  description: 'Main database for user and transaction data',
  technology: 'PostgreSQL 16',
  tags: ['internal', 'critical'],
  links: [
    { url: 'https://docs.example.com/db', label: 'DB Docs' },
    { url: 'https://github.com/example/db' },
  ],
  style: {
    shape: 'cylinder',
    color: 'blue',
    icon: 'tech:postgresql',
    opacity: '80%',
    border: 'dashed',
  },
  metadata: {
    owner: 'platform-team',
    env: 'production',
    keywords: ['internal', 'critical'], // array values are supported
  },
});

// Add relationship (all properties)
mutator.addRelationship('app.api', 'app.db', 'reads/writes', {
  description: 'Queries the main database',
  technology: 'JDBC',
  tags: ['internal'],
  links: [{ url: 'https://docs.example.com/db', label: 'DB Docs' }],
  metadata: { sla: '99.9%' },
  style: { line: 'dashed', color: 'red', head: 'diamond', tail: 'none' },
});

// Add view
mutator.addView({
  id: 'appView',
  type: 'element',    // 'element' | 'dynamic' | 'deployment'
  target: 'app',
  title: 'App Overview',
  tags: ['internal'],  // declared tags; `links` and, for a dynamic view, `variant` are set the same way
  includes: ['*'],     // one `include` rule per item; a leading `include` keyword is stripped
});
mutator.addView({ id: 'flow', type: 'dynamic', variant: 'sequence' });
// Add an unnamed element view: `id: null` returns its address `{ file, occurrence }`
const { address } = mutator.addView({ id: null, type: 'element', target: 'app.api' });

// Update a view: `target` / `extends` set or clear (`null`) its `of` / `extends`, `type` converts it
mutator.updateView(address, { target: 'app' });
mutator.updateView('flow', { type: 'element', variant: null }); // a dynamic view becomes an element view

// Rename a view: its declaration and every view reference that links to it
mutator.renameView('appView', 'appOverview'); // { changedFiles: [...] }

// Move a view to another file of the project, into its block for `folder`
mutator.moveView('appOverview', { file: 'views/ops.c4', folder: 'Ops' }); // { changedFiles: [...] }

// Update element (only specified fields are changed).  tags / links / metadata
// apply to the effective values, including `extend` blocks — see "`extend` blocks".
const { changedFiles } = mutator.updateElement('app.db', {
  title: 'Updated Title',             // REPLACE
  summary: 'Updated summary',         // REPLACE
  description: 'Updated description', // REPLACE
  technology: 'PostgreSQL 17',        // REPLACE
  tags: ['deprecated'],               // REPLACE (v0.4.0 BREAKING — was append). Empty [] clears own and extend tags.
  links: [{ url: 'https://new.link' }], // REPLACE.  Empty [] clears own and extend links.
  metadata: {                         // MERGE + null-deletion
    team: 'backend',                  //   upsert (string)
    keywords: ['core', 'critical'],   //   upsert (array)
    deprecated: null,                 //   delete the key
  },
  style: { color: 'red' },            // MERGE per-field (v0.4.0 BREAKING — was full replace)
});

// Update an existing relationship (=> { changedFiles })
mutator.updateRelationship(
  { source: 'app.api', target: 'app.db' },
  {
    label: 'persists',
    description: 'Reads and writes user data',
    technology: 'JDBC',
    tags: ['internal'],                                  // REPLACE
    links: [{ url: 'https://docs.example.com/db' }],     // REPLACE
    metadata: { sla: '99.9%', owner: null },             // MERGE + null-delete
    style: { line: 'dashed', color: 'red' },             // MERGE per-field
  },
);

// Remove
mutator.removeRelationship('app.api', 'app.db'); // => { changedFiles }
mutator.removeElement('app.db'); // rejected while other constructs refer to it — see "Removing referenced elements"
// or: mutator.removeElement('app.db', { cascade: true }); // removes the referring view items, steps and instances too

// Rename (=> { fqn, changedFiles }); every reference to the element and its subtree is rewritten — see "Renaming elements"
mutator.renameElement('app.api', 'gateway');
// Move (=> { fqn, changedFiles }) under a new parent, or to the top level of a file — see "Moving elements"
mutator.moveElement('app.gateway', { parent: null, file: 'model.c4' });

// Validate & serialize
const errors = mutator.validate(); // syntax only, synchronous: [] = valid
const records = await mutator.validateModel(); // as `likec4 validate` does: [] = valid
const files = mutator.serialize(); // { 'model.c4': '...' }

// Views LikeC4 generates (the generated `index`, implicit views) — see "Generated views" in views.md
await mutator.listComputedViews(); // []: model.c4 declares its own `index`, so LikeC4 generates none
await mutator.getComputedView('index'); // null
const bare = LikeC4Mutator.fromFiles({ 'model.c4': 'specification { element service }\nmodel {\n  app = service\n}\n' });
await bare.listComputedViews(); // [{ id: 'index', type: 'element', title: 'Landscape view', provenance: { kind: 'generated-index' } }]
await bare.getComputedView('index'); // the same entry
```

A rejected write throws an `InvalidWriteError` with `field` and `detail` and changes nothing ([Rejected writes](write-behavior.md#rejected-writes)). View identity refusals are a `ViewIdentityError`, an `InvalidWriteError` with a stable `reason` and, for some reasons, the `incompatible` items or `conflicts` it is about; a failed generated-view read throws a `GeneratedViewsUnavailableError` with no field ([Machine reasons](write-behavior.md#machine-reasons)).

```typescript
import { InvalidWriteError, ViewIdentityError } from 'likec4-mutator';

try {
  mutator.updateView('flow', { title: 'Flow' });
} catch (error) {
  if (error instanceof ViewIdentityError) console.error(error.field, error.reason, error.conflicts ?? error.incompatible);
  else if (error instanceof InvalidWriteError) console.error(error.field, error.detail);
  else throw error;
}
```

## Project configuration files

Use a workspace to inspect project membership and bind a mutator to one project.

```typescript
import { LikeC4Workspace } from 'likec4-mutator';

const workspace = await LikeC4Workspace.fromDirectory('./architecture');
const projects = workspace.projects;
const mutator = workspace.bind('storefront');
const storefront = mutator.getElement('storefront');
```

With in-memory input, use `LikeC4Workspace.fromFiles({ rootName, files, configs })`.
`files` maps workspace-relative names to LikeC4 source text. The optional `configs`
record maps names to JSON5 text and includes any fragments referenced by `extends`.
`rootName` supplies the virtual directory basename for a config at the workspace root.

Each inventory entry contains the assigned `id`, configured `name`, relative `root`,
`configFile` when present, effective `config`, contributing `files` and `editableFiles`.
`workspace.select(id)` returns the matching entry. An exact `default` selects the
implicit project. Omit the ID to select the sole configured project, or the implicit
project when there are no configurations. With several configured projects, supply an ID.

Each binding reads the selected model and owns its own mutable source snapshot.
`serialize()` returns the complete loaded source record. The synchronous `validate()`
checks every loaded source, including files outside the selected model.

### Discovery and membership

Project discovery recognizes `likec4.config.json`, `.likec4.config.json`, and `.likec4rc`
as JSON5. Each project directory may have one configuration. If it omits `name`, the
directory basename becomes the name and follows the same validation rules as an explicit
name. Repeated names in different directories get distinct IDs. Recognized JavaScript
and TypeScript configs produce a located error so loading a workspace cannot execute project code.

`extends` accepts a path or an ordered list of paths, resolved from the file that declares
them and bounded by the workspace. Only styles are inherited. The declaring file has
precedence, then later list entries supply defaults ahead of earlier entries. Configuration
errors carry the file path and the applicable field, when available.

The nearest configured root owns a source. A nested project has its own model scope.
`include.paths` can contribute sources outside the configured roots as read-only
shared files. Exclusions apply in each project. A file excluded by every matching
include stays outside every project, including `default`. The implicit project holds
eligible files outside configured roots and include scopes. Only admitted source
owned by the selected project is editable.

An include path may name a missing directory, which contributes no files. A file
at an include path or an exclusion filter that LikeC4 cannot install stops loading
with a configuration error. The directory and include scans skip `node_modules`,
`.git`, `.svn`, `.yarn` and `.pnpm`. An omitted `exclude` uses the native
default filter, while `exclude: []` permits all candidates within that project's
scope. Include and inheritance paths remain within the workspace.

An include scan skips a starting directory inside any of those five directories,
whether the written path or a symlink leads there. It also skips a child symlink
whose target is inside one of them. LikeC4 1.60.0 can scan both and report a
higher count. The mutator uses the directory it resolves on the host. For example,
on Windows with workspace `C:\repo`, `\repo\shared` resolves to `shared` from the
drive root. LikeC4's URI resolution can treat the backslashes as ordinary
characters and scan a different directory under the project.

### Include file threshold warnings

`LikeC4Workspace.fromDirectory` records a warning for each entry in a project's
`include.paths` whose scan finds **more than** `include.fileThreshold` LikeC4
files. The default threshold is 30. The scan respects `include.maxDepth` and the
directory boundaries above. It counts files before applying `exclude` or
determining membership, including files owned by another project and files
already found in the workspace scan.

```typescript
const workspace = await LikeC4Workspace.fromDirectory('./architecture');
for (const warning of workspace.warnings) {
  console.log(warning.project, warning.includePath, warning.fileCount, warning.fileThreshold);
}
```

`workspace.warnings` is a frozen `readonly WorkspaceWarning[]`. The package
exports the `WorkspaceWarning` type. Each record is frozen.

| Field | Meaning |
| --- | --- |
| `code` | `'include-file-threshold'` |
| `project` | Exact project ID, including any assigned suffix |
| `configFile` | Project configuration path relative to the workspace |
| `includeIndex` | Zero-based position in `include.paths` |
| `includePath` | Original configuration value, including any trailing slash. This value can be rooted on Windows. |
| `includeDirectory` | Resolved directory relative to the workspace, with `''` for the root |
| `fileCount` | Number of LikeC4 files found by this include scan |
| `fileThreshold` | Effective threshold for the project |

Warnings follow LikeC4's natural, segment-by-segment order of project folders,
with nested folders before their parents, then the order of `include.paths`.
Repeated paths and paths shared across projects each get a separate check.
The project list and IDs retain registration order. For example, `store-1` in
`a/z` can warn before `store` in `a`.

Counts at or below the threshold and missing or skipped directories produce no
warning. The list is empty without project configs or include paths, and always
empty for `fromFiles`. A failed load returns no workspace or partial warnings.
The library prints nothing and preserves raw characters in the records.
The list covers the entire load. Calling `select`, `bind` or `validateModel`,
or editing a bound model, leaves it unchanged. Load the directory again to
refresh the counts.

### Project style defaults

The configuration snapshot reports the `@` image alias, which defaults to `./images`,
and the effective values of `inferTechnologyFromIcon` and `implicitViews`, which default
to `true` and `false` respectively. Reads preserve written icon URIs. Aliases are
configuration data, so the SDK can check whether an alias is known during technology
inference without opening the asset. Validation may compute implicit views. The view
read and edit methods continue to address declared views with source locations.

`styles.defaults` supplies missing presentation values on bound reads. The kind's
authored values and the declaration's own values take precedence. Imported elements
use the consumer's presentation and the provider's kind and own values. The provider's
inference and alias settings govern their inferred technology. Deployment instances
inherit effective values from their logical elements when they have no own value.

The mutator's JSON5 loader accepts `styles.defaults.padding` and `styles.defaults.text`
as `xs`, `sm`, `md`, `lg` or `xl`. It checks each authored value in a root config
or inherited fragment, including values overridden later. An invalid token identifies
the file that declares it and the exact field. The usual style inheritance precedence
applies. SDK style reads expose these values as `padding` and `textSize`. LikeC4 1.60.0's
standard JSON schema rejects these two fields. Its model supports both, and project-aware
validation supplies the checked values when computing the native model.

### Import declarations and source addresses

`mutator.listImports()` reads import declarations of the selected project with their
original name order, form, provider, file and ranges. Each item keeps its written name
when resolution fails. A resolved target identifies the provider root and declaration.
`addImport({ project, name, file?, form?, into? })` imports a root element of another loaded
project. The import is visible in its source file, giving access to the root and its
descendants. The provider's own imports are separate. `removeImport({ address })`
selects an exact occurrence. A unique `{ project, name, file? }` also works.

`AddImportOptions.into` takes an import `SourceAddress` and chooses the
declaration to append to. `updateImport(selector, patch)` accepts
`UpdateImportSelector` (the same forms as `RemoveImportSelector`) and
`ImportPatch` with optional string fields `project` and `name`. Both
return `{ changedFiles }`.

| Call | Input checks in order | Model checks in order |
| --- | --- | --- |
| `addImport` with `into` | String `project`, string `name`, import address shape on `into` or `into.<key>`, agreeing optional `file`, absence of `form`. | Bound project, current occurrence and editable file on `into`. Provider agreement and availability on `project`. Unique provider root and unused import name on `name`. The edited file must parse and keep existing reference bindings on `into`. |
| `updateImport` | An exclusive address on `address` or `address.<key>`, or string `project`, `name` and optional `file`. Then an object on `patch` with known string fields on `patch.<key>`. | Bound project and exact match on `address` or `name`, editable file on `address` or `file`, then no-op detection. Provider availability and unique root on `patch.project` or `patch.name`, including name collisions on `patch.name`. Recovered declaration and whole-file syntax on `address` or `name`. Reference conflicts on `patch.name` for a changed name and `patch.project` otherwise. |

An icon address is refused on `into.kind` or `address.kind`. An unwritable
resulting provider is refused on `patch.project` before checking the new
root. A no-op keeps the source revision. After a change, `listImports` and
`importedFrom` report the current provider, occurrences and addresses. An
element remains visible through its other contributing occurrences.

Use `listLibraryIcons()` for custom declarations and built-ins, `getLibraryIcon(name)`
for the current binding, and `listLibraryIconUses()` for uses. `addLibraryIcon({ name, file? })`
adds a qualified custom name to an editable file. `removeLibraryIcon` accepts an
address or a unique `{ name, file? }` selector. Any use that would lose its binding
or resolve elsewhere blocks removal, including uses in other projects.

`renameLibraryIcon(selector, newName)` accepts a `RenameLibraryIconSelector`
and returns `{ changedFiles }`. It rewrites one custom declaration and all its
bound references, preserving other bindings. The SDK, batch and CLI check
selector fields before `newName`. An empty `name` or `newName` counts as missing.

| Check in order | `InvalidWriteError.field` |
| --- | --- |
| Selector object, then either a required name and optional string file or an exclusive icon address with valid nested fields | `address` for a non-object or mixed selector, `name`, `file`, `address` or `address.<key>` (including `address.kind` for an import) |
| Required non-empty new name string | `newName` |
| Exactly one current custom declaration, then file ownership | `address` or `name`, then `address` or `file` |
| Same name | Success with `changedFiles: []` and unchanged addresses |
| One token, then no built-in or custom name conflict | `newName` |
| All bound uses editable, then no capture of unresolved uses | `address` or `name`, then `newName` |
| Edited files parse and every binding is preserved | `address` or `name`, with capture on `newName` |

For reference failures, `error.related` gives the project, file, one-based
line and column, and original source range of each offending use. See
[Renaming a library icon](model.md#renaming-a-library-icon) for duplicate
selection, derived technology and the file order shared with removal.

Copy an occurrence's JSON `address` from the corresponding read to use it with a
fresh CLI invocation or another binding of the same project. The address records
the selected project, canonical relative file, offsets and source fingerprint.
Changes to a different file leave the address usable. An address used on its
issuing live mutator must match the current file revision, even after a write
restores the previous text. A different binding or an address without
`revision` matches the file's contents and can match again when its bytes
are restored. [Import details](model.md#imports) · [Library icon details](model.md#library-icons)

The parser accepts a single leading UTF-8 byte order mark (BOM). Full source
snapshots and serialized files retain it, and occurrence fingerprints include it.
Offsets and columns count UTF-16 code units in the original decoded text. The
first token immediately after a BOM starts at offset 1 and zero-based column 1.
Later lines use their ordinary columns. A declaration slice starts at the
declaration token, so it excludes the file's signature.

## Migrating to 0.16.0

- **Input and scope.** Directory CLI reads and writes select a single project. A
  config-free directory selects `default` and uses the built-in LikeC4 defaults.
  Use `LikeC4Workspace.fromFiles({ rootName, files, configs })` to opt into the
  same behavior in memory. `LikeC4Mutator.fromFiles(files)` keeps the legacy
  source-only styles, technology and serialization shape.
- **Effective values.** A bound element without authored or kind style can still
  have an effective `style`. A missing or empty `technology` can be inferred
  from an eligible library icon. Use `ownStyle`, `styleBlockIcon`, `bodyIcon`
  and `fromSpecification` for authored and kind contributions. For relationships,
  the declaration's authored style overrides the kind's style field by field.
  A bidirectional relationship uses the merged style's tail, then its head,
  then the `normal` arrow. Project defaults then fill missing color, line and head.
- **View and group reads.** `ViewInfo.routing` remains the written value.
  `effectiveRouting` is available for a bound view with a body and follows
  the written value, the last `autoLayout` rule's routing, and the project
  default. Group rule `color`, `border` and `opacity` remain authored values.
  `ViewRuleInfo.effectiveStyle` supplies their bound values, with effective
  opacity clamped to 0–100%. Group color uses the authored color, then the
  configured group color, then the project element color.
- **Reference identities.** Keep canonical `@<project>.<fqn>` values in resolved
  element and endpoint fields. Pass them back to the matching query or selector.
  A write that introduces a reference needs a visible spelling at its destination.
  `ElementInfo.importedFrom` supplies the provider project ID, the declaration's file
  and range, and its provider-local qualified name in `localFqn`. Its `imports`
  array lists the contributing occurrences in the consumer. A write to a
  declaration requires selecting its owner.
- **Diagnostics and types.** Bound and CLI validation add `ValidationRecord.project`.
  Keep handling the optional field for legacy SDK records. CLI stderr prefixes
  each diagnostic with `[project]`, including failures without a file position.
  Consumers that switch on `RelatedConstruct.construct` should handle
  `project-reference` and its optional `project` and `range`.

[CLI and overlay migration](cli.md#project-selection)

## Semantic validation

`validate()` is a synchronous syntax check. `validateModel(options?)` checks the loaded files as `likec4 validate` of LikeC4 1.60.0 does, using its language services. The package exports `ValidationRecord` and `ProjectValidationOptions`.

```typescript
interface ValidationRecord {
  origin: 'language-services' | 'views';
  message: string;
  file?: string;   // located records: the file name as loaded
  line?: number;   // 1-based
  column?: number; // 1-based
  project?: string; // reporting project on project-aware reads
}
```

- A diagnostic of error severity is a located record (`origin: 'language-services'`) with LikeC4's message and the position of the diagnostic's start. This includes syntax errors, unresolved references, duplicate names, undeclared kinds and tags, and invalid relationships. The result excludes warnings and applies the shared-file exception below.
- Unless `{ layout: false }` is given, the views are computed and laid out. An exception escaping that step produces an unlocated record (`origin: 'views'`) with its message. A view LikeC4 fails to lay out without failing the step is logged by LikeC4 and is not an error, as for the command. Console output LikeC4 writes during the check is discarded. Manual layouts are not read, so layout drift is never reported.
- The result is empty when LikeC4 accepts the files; language-service records come first, in document order.
- The sources are copied when the method is called: mutations made while the check runs do not change its result, and concurrent calls, on one instance or on several, are independent.
- The promise rejects when the check cannot run (LikeC4's services cannot be built); that is not a record.

For a mutator created with `LikeC4Mutator.fromFiles(files)`, semantic validation
resolves a library icon to its first custom declaration when one exists, as
the [library icon reads](model.md#library-icons) do. Custom declarations follow
LikeC4's hierarchical natural file order (`m2.c4` before `m10.c4`) and text
order within a file. Only `/` separates path segments, and code units break
ties between source keys. Built-in icons supply names without a custom declaration.

`workspace.validateModel()` checks every project, including `default`. Use
`workspace.validateModel({ project: 'default' })` to check only that exact project.
A mutator bound with `workspace.bind(...)` checks its selected project's current
sources. Providers supply references in either case. Diagnostics for a shared file
use the original file path and the ID of the project that reported them. Within
one project's shared-file contribution, if the linker reports an unresolved
relationship endpoint and LikeC4 emits a contextual error for that same endpoint,
the result keeps the linker error and suppresses the contextual duplicate.
Separate occurrences, other projects' reports, and other errors are retained.
A layout failure carries its project ID and can be reported alongside results
from the other projects. With `layout: false`, language diagnostics still run.

A deployment relationship can step through a local instance of an imported
element (the imported element or one of its descendants) into a descendant of
that element, at the top of `deployment`, in the body of a node or instance or
in an `extend` body, as source or target. Such a relationship is written and
passes language checking, and the deployment reads report that end by its
canonical FQN with the project (`@provider.remote.leaf`). LikeC4's model builder
then looks the descendant up without the project and does not find it, so while
LikeC4 keeps the relationship in the model (both deployment ends are among the
model's deployment elements) the project's model cannot be computed:

- with `{ layout: false }` the result has no record for it; language diagnostics
  are reported alone;
- with layout, the affected project gets one unlocated record
  (`origin: 'views'`, its `project`, no `file` or position) with LikeC4's message,
  however many such relationships it has;
- an exact selection computes only the selected project; a check of the whole
  workspace also computes and lays out the other projects, which report only
  their own records;
- CLI `validate` prints that record as a line with the project prefix and
  without a file position, and exits 1.

A relationship LikeC4 drops (an end in a node of an undeclared kind) has no such
effect until the kind is declared. An end that stops at the instance itself or
reaches a descendant of a local element is not affected. The boundary is lifted
by replacing each affected end. It is reproduced on the pinned LikeC4 1.60.0; in
1.61.1 only the same reference-parsing branch is confirmed, without running the
computation. In that project the generated-view reads reject, and writes that
pass the earlier refusals and select a view by a non-empty id without an
authored declaration in the selected project are refused with
`generated-views-unavailable` while the selected project's sources the write
sees (earlier steps of the same batch included) hold such a relationship: see
[Generated views](views.md#generated-views) and
[Adding deployment relationships](deployment-writes.md#adding-deployment-relationships).

A source-only mutator from `LikeC4Mutator.fromFiles` returns every language-service
error with its original location and omits `project` on all records. It returns
at most one view failure, with just `origin` and `message`.

```typescript
const records = await mutator.validateModel({ layout: false });
for (const r of records) {
  const project = r.project === undefined ? '' : `[${r.project}] `;
  const location = r.file === undefined ? '' : `${r.file}:${r.line}:${r.column}: `;
  console.error(`${project}${location}${r.message}`);
}
```

The deployment model (`deployment { ... }`: nodes, instances, their relationships and `extend <node>` blocks) has its own read and write methods — see [Deployment model](deployment.md#deployment-model). So have views — their rules, the steps of dynamic views and their removal; see [Views](views.md#views).

`getView` and `listViews` expose a written `flow` tree on recovered opaque statements. Use its paths and exact source text to create, retitle, move or remove nested flow content. Root and legacy parallel leaves keep their existing sequence fields. [Reading dynamic view steps](dynamic-view-steps.md#reading-steps) · [Flow write example](dynamic-view-steps.md#edit-the-same-flow-from-the-library-json-or-cli)

## How it works

1. **Parse** — `.c4` source → AST + CST via `@likec4/language-server` (Langium standalone, no LSP)
2. **Query** — find elements by FQN, walk AST, build index
3. **Mutate** — compute text edits from CST positions (`$cstNode.offset`/`end`)
4. **Apply** — splice edits into source text (end → start to preserve offsets)
5. **Reparse** — verify result is valid `.c4`
