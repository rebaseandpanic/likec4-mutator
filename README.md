# likec4-mutator

[![npm version](https://img.shields.io/npm/v/likec4-mutator)](https://www.npmjs.com/package/likec4-mutator)
[![npm downloads](https://img.shields.io/npm/dm/likec4-mutator)](https://www.npmjs.com/package/likec4-mutator)
[![node](https://img.shields.io/node/v/likec4-mutator)](https://www.npmjs.com/package/likec4-mutator)
[![license](https://img.shields.io/npm/l/likec4-mutator)](https://github.com/rebaseandpanic/likec4-mutator/blob/main/LICENSE)

A TypeScript library and CLI for reading and editing LikeC4 models. Use it to add elements and relationships, update views and deployment models, or apply a batch of changes. Edits preserve source text outside the changed ranges.

## Installation

Requires Node.js 22.22.3 or later.

```bash
npm install likec4-mutator      # library
npx likec4-mutator --help       # CLI
```

## Quick start

### Library API

Load a source file, add a child element and serialize the edited text.

```typescript
import { LikeC4Mutator } from 'likec4-mutator';

const mutator = LikeC4Mutator.fromFiles({
  'model.c4': `
specification {
  element service
}
model {
  app = service 'My App'
}
`,
});

mutator.addElement('app', { name: 'api', kind: 'service', title: 'API' });
console.log(mutator.serialize()['model.c4']);
```

The library works with source text in memory. Use `serialize()` to get the updated text of each loaded file. The [library guide](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/library.md) shows queries, edits across multiple files and validation.

### CLI

Save this model as `c4/model.c4`.

```likec4
specification {
  element service
}
model {
  app = service 'My App'
}
```

Add `app.api` and write the edited model to `out/model.c4`.

```bash
npx likec4-mutator add-element --dir ./c4 --parent app --kind service \
  --id api --title 'API' --output ./out
```

<a name="apply"></a>

Use [`apply`](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/cli.md#apply) for a sequence of operations from JSON.

### Configured workspaces

```bash
npx likec4-mutator list-projects --dir ./architecture --json
npx likec4-mutator list-elements --dir ./architecture --project storefront --json
npx likec4-mutator validate --dir ./architecture
```

Use an exact project ID for a scoped read or write. In TypeScript, open the directory with `LikeC4Workspace.fromDirectory` and call `workspace.bind('storefront')`. [Project configuration and SDK example](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/library.md#project-configuration-files) · [CLI selection and overlay example](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/cli.md#project-selection)

## What's new in 0.17.0

- Select `declarationForm: 'kind-first'` or `--declaration-form kind-first` when creating a logical element or deployment node. The default still writes `name = kind`.
- Pass a plain empty summary to suppress inheritance when creating an element, deployment node or deployment instance. Omitting the summary keeps inheritance.
- Edit and validate files with one leading UTF-8 BOM. The SDK and CLI preserve the signature in complete files, and exact declaration slices preserve the written line endings.
- Replacing a link collection carries parsed separators on matched links and keeps former trailing comments at their corresponding source slots. [Changelog](CHANGELOG.md#0170---2026-12-06) · [Replacing links](docs/guides/write-behavior.md#replacing-links)

## Known coverage limits

The [coverage matrix](docs/likec4-coverage.md) lists support by DSL operation for the pinned LikeC4 1.60.0 grammar.

### Declarations and relationships

- Top-level blocks are created as needed by item operations. Explicit block occurrence creation and removal, palette rename or removal of a referenced color, and clearing entire kind style blocks remain pending. [Document root](docs/likec4-coverage.md#document-root) · [Specification](docs/likec4-coverage.md#specification)
- Deployment kind reassignment and selecting an extension body as a child or relationship destination remain pending. Updating or removing one authored logical extension and editing one deployment extension contribution require occurrence selection. [Model](docs/likec4-coverage.md#model) · [Deployment](docs/likec4-coverage.md#deployment)
- Explicit positional placement covers logical title, summary and technology. An opaque fourth string stays in place, and an edit that would shift it is refused. Unsetting own text covers logical elements, deployment nodes and instances. Relationship text removal, relationship header tags on creation, clearing declaration style fields and editing repeated metadata by occurrence remain pending. Authored logical relationship navigation is outside the structured reads and writes. [Declaration text](docs/guides/text-and-metadata.md#declaration-text-removal-and-placement) · [Shared properties](docs/likec4-coverage.md#shared-fragments-and-values)
- Relationship property patches keep the existing endpoints, kind and direction. Logical extension adds use canonical bracket connectors for kinds. Selecting dot spelling is a separate pending operation. Deployment adds use top-level placement and plain or bracket connectors. Nested placement, deployment dot connectors and a positional selector for ambiguous deployment relationships remain pending. Deployment node and instance renames and relocations remain pending. An `element` patch on `updateDeploymentInstance` already changes `instanceOf` when the target is visible and surviving references remain valid. [Deployment](docs/likec4-coverage.md#deployment)

### Views, rules and flows

- View mutations address unique authored names and support a folder move within the source file. Anonymous view writes, renaming, cross-file moves, type conversion and changing `of` or `extends` require separate operations. Initial tags, links, variants and dynamic flow content currently use a subsequent write. [Views](docs/likec4-coverage.md#views)
- Rules accept complete predicate items and target lists as DSL. Independent predicate item, condition, override and style or rank target edits remain pending, along with structured auto-layout spacing and routing and multiline group title writes. [Views](docs/likec4-coverage.md#views)
- Dynamic chains are read as ordered segments and the SDK can patch an existing segment. Chain authoring and independent edits of segments or flow-part ordering remain pending. [Dynamic views](docs/likec4-coverage.md#dynamic-views)

### Imports and library icons

- Import writes add or remove individual roots and can append to an existing braced list. Appending to a selected bare list and atomically changing an import's root or provider remain pending. Custom library icon writes add or remove declarations. Renaming a declaration with its bound uses needs a separate operation. [Imports and library icons](docs/likec4-coverage.md#imports-and-likec4lib)

### Source and workspace handling

- Workspace validation uses the pinned language services. Configured include thresholds are retained as data, and implicit or generated views can appear in validation. Threshold warnings and a separate query for computed views remain pending. A deployment reference through an imported instance descendant can link successfully even when native view computation fails. [Outside the grammar](docs/likec4-coverage.md#outside-the-grammar)
- Malformed link URLs are rejected. Indexed URL error paths depend on the write operation. Matched replacement links and in-place property edits preserve supported separators. Other regenerated constructs can use canonical whitespace or separators. [Text form and preservation](docs/likec4-coverage.md#text-form-and-preservation)
- Executable configs are rejected so a source read or edit cannot run project code. Generator options, asset paths and manual layout snapshots remain data owned by their respective tools. Manual layouts are outside source validation and publication so DSL edits stay independent of generated renderer files. [Workspace boundaries](#workspace-boundaries)

## Upgrading to 0.16.0

Directory CLI reads now use LikeC4 project defaults even without a config. Update consumers for qualified imported identities, project-qualified diagnostics and separate authored and effective fields. Source-only SDK inputs retain their flat behavior. [Migration guide](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/library.md#migrating-to-0160)

### Workspace boundaries

- Project config is JSON5 data. Executable configs are rejected to avoid running project code. Source, include and inheritance paths stay inside the workspace, with physical aliases checked to protect the input boundary.
- Image and stylesheet paths remain data. Manual layouts stay outside validation and edits to keep the model workflow independent of renderer files. View reads and writes address declarations with a source location. Validation can compute generated views.
- Imports start at a provider's root model element and follow LikeC4's file-scoped resolution. Writes require an editable declaration so shared, foreign and excluded files stay outside the write set. Deployment relationship endpoints must start at a local deployment node or instance, so a direct imported logical endpoint is rejected. Reach an imported descendant through a local instance. [Deployment relationship writes](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/deployment-writes.md#adding-deployment-relationships)
- In-place writes update changed editable sources only. A configured copy is an overlay in a disjoint directory to prevent rediscovery inside its input and preserve its external project context. A config-free copy is a complete source tree, including at a distinct nested destination. A config-free destination at the same physical root uses in-place mode. [Output rules](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/cli.md#files) · [Coverage and scope](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/likec4-coverage.md#outside-the-grammar)

## Upgrading to 0.15.0

Use the [dynamic view steps guide](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/dynamic-view-steps.md) to inspect nested flows and edit them from TypeScript, JSON or the CLI. If a parallel grouping selects a misplaced branch, first move that branch into an alternative. [Migration notes](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/dynamic-view-steps.md#migrating-to-0150)

## Upgrading to 0.14.0

<a name="migrating-model-element-icons"></a>

- **Model element icons.** Use `bodyIcon` to set or clear the body icon. `style.icon` targets the nested style block. [Icon migration examples](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/model.md#migrating-model-element-icons)
- <a name="boolean-metadata-and-migrating-reads"></a> **Boolean metadata.** Reads distinguish `false` from `'false'`. Narrow the value and any array items before using string methods. [Metadata migration examples](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/text-and-metadata.md#boolean-metadata-and-migrating-reads)

## Documentation

Start with the [documentation index](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/README.md) to find the guide for your task.

| Task | Guide |
| --- | --- |
| Query a model or validate it | <a name="semantic-validation"></a>[Library API and validation](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/library.md#semantic-validation) |
| Run a command or write `mutations.json` | <a name="batch-mutations-format"></a>[CLI commands and flags](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/cli.md) · [Batch JSON format](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/batch-mutations.md) |
| Edit elements, styles or relationships | <a name="reading-styles"></a><a name="relationship-forms-and-placement"></a><a name="selecting-a-relationship"></a>[Logical model](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/model.md) |
| Work with an `extend` block | <a name="extend-blocks"></a>[Extensions](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/model.md#extend-blocks) |
| Set kind defaults, tags or palette colors | <a name="specification-defaults"></a><a name="palette-and-tag-colors"></a>[Specification defaults](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/specification.md) |
| Write Markdown, quoted text or metadata | <a name="text-forms"></a>[Text and metadata](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/text-and-metadata.md) |
| Read or edit deployment nodes, instances and relationships | <a name="deployment-model"></a>[Deployment reads](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/deployment.md) · [Deployment writes](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/deployment-writes.md) |
| Edit views, rules, globals or dynamic steps | <a name="views"></a><a name="view-folders-and-views-blocks"></a><a name="global-block"></a>[Views and folders](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/views.md) · [Rules and globals](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/view-rules.md) · [Dynamic steps](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/dynamic-view-steps.md) |
| Choose a file, rename, move or cascade a removal | <a name="placement-and-file-choice"></a><a name="reference-policy"></a><a name="renaming-elements"></a><a name="moving-elements"></a>[Write behavior](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/guides/write-behavior.md) |
| Check DSL support or release changes | [DSL coverage matrix](https://github.com/rebaseandpanic/likec4-mutator/blob/main/docs/likec4-coverage.md) · [Changelog](https://github.com/rebaseandpanic/likec4-mutator/blob/main/CHANGELOG.md) |

## Build

```bash
npm ci
npm run build    # ESM and TypeScript declarations
npm test         # Vitest
npm run lint     # Type checking and the DSL coverage matrix check
```

## License

[MIT](https://github.com/rebaseandpanic/likec4-mutator/blob/main/LICENSE)
