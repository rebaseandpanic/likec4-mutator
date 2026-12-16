# LikeC4 Mutator documentation

Use the [quick start](../README.md#quick-start) for installation and first examples.

| I want to… | Open |
| --- | --- |
| Use the TypeScript library, read a model or serialize an edit | [Library API](guides/library.md) |
| Discover projects, inspect configuration or select an exact project | [Workspace configuration](guides/library.md#project-configuration-files) · [Include file threshold warnings](guides/library.md#include-file-threshold-warnings) · [CLI project selection](guides/cli.md#project-selection) |
| List, append, select or remove a top-level block | [Block occurrences](guides/write-behavior.md#block-occurrences) · [Placement](guides/write-behavior.md#placement-and-file-choice) · [CLI](guides/cli.md#block-commands) · [Batch addition](guides/batch-mutations.md#addblock) · [Batch removal](guides/batch-mutations.md#removeblock) |
| Choose a destination for an element, deployment node or view | [Model blocks](guides/model.md#choosing-a-model-block) · [Deployment blocks](guides/deployment-writes.md#choosing-a-deployment-block) · [Views blocks](guides/views.md#view-folders-and-views-blocks) |
| Read or edit imports and library icons | [Imports and source addresses](guides/library.md#import-declarations-and-source-addresses) · [Batch append](guides/batch-mutations.md#addimport) · [Batch replacement](guides/batch-mutations.md#updateimport) · [Rename a library icon](guides/model.md#renaming-a-library-icon) · [Batch rename](guides/batch-mutations.md#renamelibraryicon) |
| Export an editable project and validate the result with its configuration | [Apply a configured overlay](guides/cli.md#apply-a-configured-overlay) |
| Update a CLI or TypeScript reader for 0.16.0 | [Read and type migration](guides/library.md#migrating-to-0160) · [Changelog](../CHANGELOG.md#0160---2026-12-05) |
| Compare syntax and semantic validation | [Library validation](guides/library.md#semantic-validation) · [CLI validation](guides/cli.md#validate) |
| Choose a CLI command, encode a flag or read JSON output | [Command-line reference](guides/cli.md) |
| Write a `mutations.json` file or interpret a `mutations[i]` error | [Batch mutations format](guides/batch-mutations.md) · [Full batch example](guides/batch-mutations.md#full-batch-example) |
| Edit an element, select a relationship or contribute through `extend` | [Logical model](guides/model.md) · [Relationship selectors](guides/model.md#selecting-a-relationship) · [Extensions](guides/model.md#extend-blocks) |
| Set kind defaults, tags and palette colors | [Specification defaults](guides/specification.md) |
| Write Markdown, quoted text or metadata | [Text forms and metadata](guides/text-and-metadata.md) |
| Know what metadata and tag updates keep, or refresh addresses after a write | [What existing writes keep](guides/write-behavior.md#what-existing-writes-keep) · [Metadata attributes](guides/text-and-metadata.md#replacing-and-removing-metadata-attributes) · [Tag lists](guides/text-and-metadata.md#replacing-and-removing-tag-lists) · [Property removals](guides/write-behavior.md#property-removals) · [Addresses after a write](guides/batch-mutations.md#addresses-after-a-write) |
| Read every metadata block as written, or edit a repeated key or a later block by occurrence | [Reading the metadata source](guides/text-and-metadata.md#reading-the-metadata-source) · [Editing a metadata occurrence](guides/text-and-metadata.md#editing-a-metadata-occurrence) · [Batch operation](guides/batch-mutations.md#editmetadataoccurrence) · [CLI](guides/cli.md#editing-a-metadata-occurrence) · [Machine reasons](guides/write-behavior.md#machine-reasons) |
| Read deployment nodes, instances and relationships | [Deployment reads](guides/deployment.md) |
| Add, update or remove deployment constructs | [Deployment writes](guides/deployment-writes.md) |
| Read views, edit view properties, organize folders or set shared styles | [Views and folders](guides/views.md) · [View folders and views blocks](guides/views.md#view-folders-and-views-blocks) |
| Address an unnamed view, rename, convert, retarget or move a view to another file | [Writing views](guides/views.md#writing-views) · [Renaming views](guides/views.md#renaming-views) · [Changing a view's type](guides/views.md#changing-a-views-type) · [Changing `of` and `extends`](guides/views.md#changing-of-and-extends) · [Moving views to another file](guides/views.md#moving-views-to-another-file) |
| Read the views LikeC4 generates (the generated `index`, implicit views) | [Generated views](guides/views.md#generated-views) |
| Address a nested view rule or edit a global definition | [View rules and globals](guides/view-rules.md) |
| Read or edit a nested dynamic flow, branch, handler, step or chain | [Dynamic view steps](guides/dynamic-view-steps.md) · [Library, JSON and CLI example](guides/dynamic-view-steps.md#edit-the-same-flow-from-the-library-json-or-cli) |
| Migrate a dynamic flow write or reference consumer to 0.15.0 | [Dynamic flow migration](guides/dynamic-view-steps.md#migrating-to-0150) |
| Find where a write goes, understand a rejection or check what `cascade` removes | [Placement and file choice](guides/write-behavior.md#placement-and-file-choice) · [Reference policy](guides/write-behavior.md#reference-policy) · [Rejected writes](guides/write-behavior.md#rejected-writes) |
| Migrate model element icon writes or Boolean metadata reads to 0.14.0 | [Model element icons](guides/model.md#migrating-model-element-icons) · [Boolean metadata](guides/text-and-metadata.md#boolean-metadata-and-migrating-reads) |
| Check support for a LikeC4 grammar construct | [DSL coverage matrix](likec4-coverage.md) |
