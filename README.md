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
