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
`});

// Query
const el = mutator.getElement('app');
const all = mutator.listElements({ kind: 'service' });
const rels = mutator.getRelationships({ sourceFqn: 'app' });
const source = mutator.getElementSource('app');
const spec = mutator.getSpecification();
const views = mutator.listViews();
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
  includes: ['*'],     // one `include` rule per item; a leading `include` keyword is stripped
});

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

### Import declarations and source addresses

`mutator.listImports()` reads import declarations in source order for the
selected project. Each record identifies the file, provider spelling, source
range and declaration form. The items retain their written names and order.

Each item has a JSON-serializable address for its exact occurrence. The address
records the selected project, relative file, offsets and source fingerprint.
Addresses issued by a live mutator carry its file revision. Re-read the item
after editing that file to obtain its new address.

Project discovery recognizes `likec4.config.json`, `.likec4.config.json`, and `.likec4rc`
as JSON5. Each project directory may have one configuration. If it omits `name`, the
directory basename becomes the name and follows the same validation rules as an explicit
name. Recognized JavaScript and TypeScript configuration filenames produce a configuration error.

`extends` accepts a path or an ordered list of paths, resolved from the file that declares
them and bounded by the workspace. Only styles are inherited. The declaring file has
precedence, then later list entries supply defaults ahead of earlier entries. Configuration
errors carry the file path and the applicable field, when available.

An include path may name a missing directory, which contributes no files. A file
at an include path or an exclusion filter that LikeC4 cannot install stops loading
with a configuration error.

The configuration snapshot reports the `@` image alias, which defaults to `./images`,
and the effective values of `inferTechnologyFromIcon` and `implicitViews`, which default
to `true` and `false` respectively. Asset and stylesheet paths stay as data.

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
