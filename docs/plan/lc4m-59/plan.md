# Plan: View identity, reading and writing

**Date** 2026-12-09 · **Requirements source**: `docs/plan/lc4m-59/spec.md` · **Task**: lc4m-59 · **Base** `c209de3` (0.21.0 plus the spec)

## Summary

The plan delivers US-1 to US-7 under the Binding rule and INV-1 to INV-6, with the contract rows of the spec, in the SDK, the standalone CLI and batch apply.

Technical approach:
- **One selector.** A single view-selector resolver replaces the id-only resolvers `namedView` and `dynamicView`. It accepts an id string or the unnamed address `{ file, occurrence }`. The occurrence is computed once in `ViewIndex`.
- **One binding check.** One per-interpretation binding check is built on the existing per-project staging in `applyEditGroups` (`buildProjectIndexes`, `planGeneration`, `VerifyProjectEdit`). Rename, move, conversion and `of`/`extends` changes all use it. It classifies each affected reference as `edited`, `none` or `other` and enforces the Binding rule table.
- **Typed refusals.** New refusals use one typed `InvalidWriteError` subclass with a stable `reason` and `incompatible` / `conflicts` items. The CLI and apply render them through the existing `[reason]` path of `writeErrorDetail`.
- **Generated views, two paths.**
  - The asynchronous reads build LikeC4's parsed model with the language services already used by `validateModel`.
  - The synchronous `generated-view` refusal uses a deterministic projection of LikeC4's `buildModel` generation rules. Its equivalence to the native parsed model is proven in tests.
- **Shared adapters.** Every new field and operation goes through `MUTATION_FIELDS`, `validateMutation` and `runOperation`, so the SDK, CLI and apply share one decoding and one result shape (INV-6).

## Technical context

- **Repository and versions.** `likec4-mutator`, one TypeScript repository. LikeC4 1.60.0 is pinned in the lockfile (`@likec4/language-server`, `@likec4/core`). Writes are synchronous and staged atomically in memory by `applyEditGroups`. CLI disk writes follow the released boundary.
- **Contracts touched:**
  - SDK `LikeC4Mutator`: `getView`, `listViews` (`ViewInfo.address`), `addView`, `updateView`, `removeView`, the five rule operations, the step, flow and parallel operations.
  - New SDK methods: `renameView`, `moveView`, `listComputedViews`, `getComputedView`.
  - Public types and errors exported from `src/index.ts`.
  - Batch operations and fields in `src/mutations-file.ts` (`MUTATION_FIELDS`, `validateMutation`, `mutationFieldPath`).
  - CLI operation commands generated from the table (`src/cli/operation-commands.ts`, `src/cli/encoding.ts`), read commands (`src/cli/read-commands.ts`), apply (`src/cli/program.ts`).
  - The shared adapter `src/operations/run-operation.ts`.
- **Code anchors (verified):**
  - `src/query/view-index.ts`: `ViewIndex`, `byId`, `referrersOf`; `ViewDeclaration.id` is undefined for unnamed views.
  - `src/mutator/view-address.ts`: `namedView`, `dynamicView`, used by every view write.
  - `src/mutator/mutator.ts`:
    - `addView` 3329, `updateView` 3441 (variant check 3462), `moveViewToFolder` 3499, `removeView` 3554;
    - `renameGlobal` 4057, the pattern for a multi-file rename with pairing;
    - `moveElement` 1615, the pattern for a cross-file declaration transfer;
    - `applyEditGroups` 6487 and `rejectUnstableProjectReferences` 6540 (per-project staging);
    - `planGeneration` 8250, `extendsChain` 8308, `viewIds` 7721, `validateModel` 6227.
  - `src/mutator/view-ops.ts`: `extendsParent`, cycle walk; `updateViewEdits`; `moveViewToBlockEdits`.
  - `src/mutator/rename-ops.ts`: `declarationText`, `relativeValues`, `renderMovedDeclaration`.
  - `src/mutator/block-placement.ts`: `viewsFolder`, `viewsBlockByFolder`, `chooseBlockPlacement`.
  - `src/mutator/write-checks.ts`: `InvalidWriteError`, `AuthoredExtendError.reason`, `checkViewsFolder` (refuses CR/LF already), `checkTags`, `checkLinks`, `checkViewRule`, `checkRuleSpec`.
  - `src/query/view-resolver.ts`: `frame`, `extendsParent`, `viewOf`.
  - `src/query/reference-catalogue.ts`: view targets `{ view: id }`, `toView`.
  - `src/mutator/deployment-ops.ts`: `selectDeploymentRelationship`, the released `fileKey` address normalization.
  - `src/validation/project-workspace.ts` and `src/validation/likec4-check.ts`: LikeC4 services, `withConsoleDiscarded`.
- **LikeC4 facts used.** Sources are `language-server/dist/model/builder/buildModel.mjs` and `model-builder.mjs`. `buildModel` prepends the generated `index`, adds implicit views under `implicitViews === true` and then applies `resolveRulesExtendedViews`. `ModelBuilder.unsafeSyncJoinedModelData(projectId)` returns `null` both for "no documents" and for a thrown build; `parseModel` turns both into the EMPTY model.
- **Tests.** Vitest through Progon only (`progon likec4-mutator unit`, narrow `progon likec4-mutator unit -- tests/<path>`). Mutation runs once at the end with the command from the project's `## Тестирование` section. Static checks are `npm run build` and `npm run lint`, which includes `tests/types` and `scripts/grammar-rules.ts` against `docs/likec4-coverage.md`. The native oracles in `tests/helpers/likec4-model.ts` are `parsedViews`, `linkedViewReferences` and `computedViews`.

## Invariant gate (before decomposition)

- [x] DEV_GUIDELINES and TEST_GUIDELINES read; the project `## Тестирование` section is the source for every test command.
- [x] Business errors are typed per project convention: `InvalidWriteError` subclasses with `field`, `detail` and a stable `reason`. Exit codes are unchanged (1). No environment variables are introduced, so no silent fallbacks exist.
- [x] DB plus external call in one operation → outbox: **not applicable**. The library has no database, queue or external service. The async read uses in-process LikeC4 services only.
- [x] API changes → documentation in the same commit. Each feature task ships its guide sections, coverage-matrix rows, JSDoc of the public methods and `CHANGELOG.md` entry (lc4m ids only) in its own change. Metrics: **none in this project**.
- [x] Logs: the library does not log. LikeC4 console output during the async read is discarded with `withConsoleDiscarded`, as `validateModel` does. Source text and file names only reach error details already shaped by the released contracts, and no secrets are handled.

## Key design decisions

| Decision | Why | Rejected |
| --- | --- | --- |
| **Selector resolver.** One resolver `selectView(views, selector, ctx, field)` in `src/mutator/view-address.ts` handles string or `{ file, occurrence }`. Every selecting write and `getView` call it. `dynamicView` becomes a type check on its result. | One place enforces malformed-before-anything (US-2), INV-1, the `generated-view` refusal (US-7) and the "not a dynamic view" refusal of step operations. | Per-operation address handling, which would diverge across about 15 call sites (INV-6). |
| **Unnamed occurrence.** `ViewIndex` computes it once per file at index build. | The occurrence counts over the whole file in source order regardless of read filters. Each rebuild after a write renumbers, so batch steps see the new numbering (INV-1). | Computing it in the reads. Filters would skew it, and writes would recompute differently. |
| **Address file.** The address `file` is resolved with `workspace.fileKey`, as `selectDeploymentRelationship` does. | This is the released "address key normalization" for flat and bound modes named in the contract table. | Literal file match, which breaks bound mode with OS separators. |
| **Binding module.** A per-interpretation binding module `src/mutator/view-bindings.ts`. For each interpretation that reads an affected file it builds the before and after catalogues (`planGeneration`, extended to return its `ViewIndex`). It resolves view targets to physical declarations (file plus offset), classifies `edited`/`none`/`other`, and evaluates the Binding rule. | Rename, move, conversion and clause changes all need the same per-interpretation proof and the same `conflicts` item. The released `rejectUnstableProjectReferences` already enumerates `projectInventory` × staged documents. | Four separate checks, or reusing only the id-keyed `{ view: id }` target key, which cannot tell two physical declarations of one id across projects apart. |
| **Id collisions.** Checked against authored declarations in every interpretation that reads the relevant files, with the project inventory of the released contribution check. | FOR-PLAN Grok r1 #2: uniqueness is a criterion separate from target change. | Checking the selected project only, which is the released creation gap (lc4m-60, out of scope). |
| **Patch evaluation.** `updateView` evaluates the patch as one final declaration (`src/mutator/view-patch.ts`): the final type, clauses, folder block and references. Conversion and clause checks then run on that final declaration before any edit. | The US-5 Patch evaluation rules: `null` versus value, and a clause value the final type lacks. US-4 judges incompatibility in the final declaration. | Applying fields one by one, which gives wrong results for `{ type, variant: null }` and similar patches. |
| **`extends` chain.** Traversed in both directions with the released frame resolution (`ViewReferenceResolver.frame`, `extendsParent`) and `extendsChain`. | FOR-PLAN Grok r1 #1, and a frame that is consistent with the catalogue's binding of view-body references. | A new traversal, which could disagree with frames on cycles. |
| **Cross-file move.** Reuses `declarationText` / `renderMovedDeclaration` / `relativeValues` (released `moveElement`) and the folder rules of `moveViewToBlockEdits` / `viewsBlockByFolder`. The move is staged as one `applyEditGroups` call with `MovedDeclarations`. | US-6 requires the same carried text and folder rules as the released folder move, and the multi-file atomic staging. | A remove-and-recreate, which loses comments and breaks references. |
| **Asynchronous reads.** `listComputedViews` / `getComputedView` copy the sources before the first `await`. They build fresh LikeC4 services (`buildProjectWorkspace` for bound, `initializeValidationServices` for flat), count the project's documents, then read `ModelBuilder.unsafeSyncJoinedModelData(projectId)`. A `null` with zero documents is an empty list; a `null` with documents is a failure. | FOR-PLAN Codex r1 #5 and Grok r1 #7: public `parseModel` maps both cases to EMPTY. The joined data is exactly what `parseModel` wraps, so order and titles match the parsed model. | Public `parseModel` only, which cannot tell failure from empty. Computing the views, which is a larger surface and outside US-7. |
| **Synchronous `generated-view` refusal.** A projection module `src/query/generated-views.ts` mirrors `buildModel`: `index` when no surviving authored `index` exists; implicit views under `implicitViews: true`; suppression by surviving authored ids; the later drop of extending views. It runs on the current state. | Writes stay synchronous (US-7). The equivalence to the native parsed model is proven against the async read and `parsedViews` in tests (FOR-PLAN Codex r1 #7, r2 #5, r3 #1). | Making writes async, or calling LikeC4 services from writes. |
| **Error class.** One new `ViewIdentityError extends InvalidWriteError` with `reason: 'generated-view' \| 'generated-views-unavailable' \| 'incompatible-conversion' \| 'interpretation-conflict'` and optional `incompatible` / `conflicts`. A separate `GeneratedViewsUnavailableError` (not a write error, no field) is thrown by the async reads. | Machine reasons row: new refusals are `InvalidWriteError`s with a stable `reason`; a failed read throws an error of its own type. Released error classes keep their shape. | Adding `reason` to `InvalidWriteError` itself, which changes the released shape of every refusal. |
| **CLI selector flags.** Two new `FieldKind`s in `src/mutations-file.ts`: `viewSelector` (CLI `--id <text>` plus `--view-address <json>`) and `unnamedViewId` (CLI `--id <text>` plus `--unnamed`). `rejectionText` maps `id`, `id.file` and `id.occurrence` to `--view-address…` when the address flag was given. | Contract table: `--id` stays literal; the flag replaces the mutation path; `--unnamed` instead of a generated `--unset-id`. The `KindsFor` compile-time tie of the table to the mutation interfaces stays sound. | `json` kind on `id`, which would break `--id` as a literal string. |

## Complexity Tracking

- **No new dependency.** Everything uses LikeC4 1.60.0, langium and commander already in the lockfile.
- **Per-interpretation binding (T004).** It adds one module and extends `planGeneration` to expose its `ViewIndex`. It is needed because shared files are read by several projects and the spec demands one outcome per physical reference (Binding rule, `interpretation-conflict`). The cost is bounded: catalogues are built only for interpretations that read an edited or affected file, as the released staging already does per project.
- **Internal LikeC4 entry point (T011).** `unsafeSyncJoinedModelData` is not in the `LikeC4ModelBuilder` d.ts. It is reached through a narrow local interface type, pinned to 1.60.0, and covered by an oracle test that compares its successful result with public `parseModel`. An upgrade of LikeC4 that removes it fails this test, not silently.
- **Two generated-view paths (T011 async, T012 sync).** The duplication is forced by synchronous writes. It is contained by the equivalence tests in T012.

## Decomposition by phase

The phases are listed in build order. Every feature task ships the SDK, CLI and apply forwarding, its guide sections, coverage-matrix rows, JSDoc and `CHANGELOG.md` entry in the same change. A feature task marked `[TEST]` also delivers its unit tests (Stage 4 designs them). Each gate is checked by the narrow Progon run of the task's test files plus `npm run build` and `npm run lint`.

### Phase Setup

**T001 · Baseline of the unit suite.** `[TEST]`
- **Paths**: none changed.
- **Mechanism**: per TEST_GUIDELINES §4в, the last recorded `progon likec4-mutator unit` run of release 0.21.0 (`db4d6a7`) is the baseline of failures. If none is recorded, run `progon likec4-mutator unit` once at `c209de3` before the first change and record HEAD, the failing tests and the counts in the task comment.
- **Gate**: a baseline exists that names every pre-existing red test, so later suite runs classify new red tests unambiguously.

### Phase Foundational (BLOCKING)

**T002 · Machine-reason error contract and its CLI/apply rendering.**
- **Paths**: `src/mutator/write-checks.ts`, `src/cli/encoding.ts`, `src/cli/program.ts`, `src/cli/read-commands.ts`, `src/index.ts`, `docs/guides/write-behavior.md`, `docs/guides/library.md`, `CHANGELOG.md`.
- **Errors**: add `ViewIdentityError` (reasons as in Key design decisions). It carries `incompatible?: { file, line, column, kind, text }[]` and `conflicts?: { file, line, column, text, bindings: { project, binding: 'edited' | 'none' | 'other', file?, line?, column? }[] }[]`. Also add `GeneratedViewsUnavailableError` with `reason: 'generated-views-unavailable'` and no field. Export both and their item types.
- **Rendering**: extend `writeErrorDetail` so a `ViewIdentityError` renders in the released authored-extend form, for every operation:
  - the detail prefixed `[<reason>]`;
  - one indented `<file>:<line>:<column> <kind> <text>` per `incompatible` item;
  - one indented `<file>:<line>:<column> <text>` per `conflicts` item, followed by one indented `[<project>] <binding>` line per binding.

  Apply (`program.ts`) and the operation commands already route through `writeErrorDetail`. A read command catching `GeneratedViewsUnavailableError` prints `Error: [generated-views-unavailable] <detail>` and exits 1.
- **Gate (class: every typed view-identity refusal)**:
  - A refusal of each reason, with and without items, produces the same field path, `[reason]` line and item lines in operation-command and apply output.
  - The SDK error carries the same `reason` and items.
  - Released refusals (`AuthoredExtendError`, `ReferencedRemovalError`, plain `InvalidWriteError`) render unchanged.

**T003 · View selector, unnamed addresses and address-aware reads.** `[TEST]`
- **Paths**: `src/query/view-index.ts`, `src/query/types.ts`, `src/query/view-query.ts`, `src/mutator/view-address.ts`, `src/mutator/mutator.ts` (every `namedView` / `dynamicView` call site: `getView`, `updateView`, `removeView`, the five rule operations, `addViewFlow*`, `updateViewFlow*`, `removeViewFlowPart`, `addViewStep`, `updateViewStep`, `moveViewStep`, `removeViewStep`, `addViewParallel`), `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/encoding.ts`, `src/cli/operation-commands.ts`, `src/cli/read-commands.ts`, `src/index.ts`, `tests/types/*`, `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/library.md`, `docs/likec4-coverage.md` (`ElementView` › unnamed row), `CHANGELOG.md`.
- **Types and index**:
  - Types `ViewAddress { file, occurrence }` and `ViewSelector = string | ViewAddress`.
  - `ViewDeclaration` gains `occurrence` for unnamed element views, numbered per file in source order at index build.
  - `ViewInfo.address` is reported only for unnamed views (`buildViewInfo`). The address file is the loaded name.
- **Validation (`checkViewSelector`)**: one shape check shared by the SDK, `validateMutation` (`formChecks`) and the CLI decoder. It refuses invalid JSON, wrong shape, a non-string file or a non-positive-integer occurrence on `id`, `id.file` or `id.occurrence`, before any other check, for reads and writes alike.
- **Resolution (`selectView`)**:
  - The file is resolved with `workspace.fileKey`.
  - Writes refuse an unloaded file on `id.file` and an out-of-range occurrence on `id.occurrence`. `getView` returns `null` for them.
  - Strings resolve only authored named declarations, so a native `view_…` id is "no such view".
  - The duplicate-id and read-only refusals stay as released.
  - Step, flow and parallel operations refuse a resolved non-dynamic view on `id` with the released message form.
- **Transport**:
  - `viewSelector` FieldKind for `id` of every selecting operation, typed in `KindsFor`.
  - CLI decoding: `--id` (literal) or `--view-address` (JSON). Both, or neither, is refused on `--id`.
  - `rejectionText` maps to `--view-address`, `--view-address.file` and `--view-address.occurrence` when the address was given.
  - `normalizeWriteFileSelectors` canonicalizes `id.file`.
  - `get-view` accepts `--view-address` through the same decoding and flag mapping.
  - Text output: `list-views` prints `<file> #<occurrence>` instead of `<unnamed>`; `get-view` prints an `Address` line `<file> #<occurrence>`; `list-views-blocks` is unchanged.
- **Gate (class: every operation that selects one existing view, × SDK / batch / CLI)**:
  - An addressed unnamed element view is selected by get, update, remove and each rule operation.
  - Step, flow and parallel operations refuse it on `id`.
  - Malformed addresses (invalid JSON, wrong shape, occurrence 0) refuse on the same part in all three transports, for reads and writes.
  - An unloaded file or an out-of-range occurrence refuses a write on its part, and the read returns `null` (CLI exit 1).
  - A batch step after a removal or folder change of an unnamed view resolves in the new numbering.
  - All released view suites stay green.

**T004 · Per-interpretation binding check.**
- **Paths**: `src/mutator/view-bindings.ts` (new), `src/mutator/mutator.ts` (`planGeneration` returns its `ViewIndex`; a `VerifyProjectEdit` adapter for view operations; the flat-mode `'default'` interpretation path of `applyEditGroups`), `src/query/reference-catalogue.ts` (resolve a `{ view: id }` target to its physical declaration in the interpretation's `ViewIndex`), `src/query/reference-snapshot.ts` (pairing options carry the physical declaration key for view targets).
- **Mechanism** (the planned API surface of the module, named, not written):
  - `affectedInterpretations(files)`: the flat `'default'`, or each project of `projectInventory` reading any of the files, provider projects included.
  - `classifyBinding(entry, interpretation, edited)` returns `edited` / `none` / `other`; `other` carries the declaration file and position.
  - `requireBindingRule(before, after, carry, rewritten, edited)` implements the three-row Binding rule table, including "linked to one, would become ambiguous". It refuses unprovable bindings: unrecovered text, checked with the per-interpretation unmodelled-name inventory (`rejectCapturedName` class `view`).
  - `rejectDivergentBindings` produces `ViewIdentityError('interpretation-conflict')` with `conflicts` items on the caller's field.
  - `rejectDeclaredViewId(id, files, field)` checks authored declarations in every interpretation reading those files (Grok r1 #2).
  - `requireVisibleIn(sourceFile, destinationFile)` checks per interpretation.
- **Gate (class: per-interpretation decisions of all four identity operations)**:
  - The module has no public surface of its own. `npm run build` passes, and all released write suites (`views-*`, `cli-project-*`, `project-view-references`) stay green.
  - Its behavior is proven through its first consumer T007 and then T008–T010, each of which exercises `edited` / `none` / `other` in a shared-file workspace.

### Phase — US-2 — unnamed creation

**T005 · Explicit unnamed element view creation with an address result.** `[TEST]`
- **Paths**: `src/mutator/mutator.ts` (`addView` overloads: named returns `void`, `id: null` returns `{ address }`), `src/mutator/view-ops.ts`, `src/mutator/codegen.ts` (internal view generator emits no name; public `generateView` signature and output unchanged), `src/mutations-file.ts` (`addView.id` as `unnamedViewId`), `src/cli/encoding.ts` (`--unnamed`; `--unnamed` with `--id` refused on `id`; neither refused on `id`), `src/operations/run-operation.ts` (result `{ address }`; text line `address: <file> #<occurrence>`), `src/cli/operation-commands.ts` (`--json` envelope carries the SDK result; named creation keeps `result: null`), `tests/types/*`, `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/library.md`, `docs/likec4-coverage.md` (`ElementView` › unnamed), `CHANGELOG.md`.
- **Mechanism**:
  - Same placement, folder and `of` / `extends` checks as named creation.
  - An omitted `id` is refused on `id`. `id: null` with type `dynamic` or `deployment` is refused on `id`.
  - The address is read back from the rebuilt `ViewIndex` by the inserted declaration's offset.
- **Gate (class: unnamed creation through every transport)**:
  - With and without `of` or `extends`, the view is written and reread with `id: null` and the reported address.
  - The address appears in the SDK result, CLI JSON, CLI text and apply text.
  - Named creation output is unchanged.
  - All three refusals hold in every transport.
  - `generateView` output for released inputs is byte-identical.

### Phase — US-3 — creation fields

**T006 · `tags`, `links`, `variant` at creation.** `[TEST]`
- **Paths**: `src/mutator/mutator.ts` (`addView`), `src/mutator/codegen.ts` (internal body generation: tags first, then properties, as `updateViewEdits` places them), `src/mutations-file.ts` (`addView`: `tags` tagList, `links` json, `variant` str), `src/operations/run-operation.ts`, `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`.
- **Mechanism**: reuse `checkTags`, `checkLinks` and the variant domain check of `updateView`. All fields are checked before the edit. `variant` on a non-dynamic type is refused on `variant`.
- **Gate (class: each creation field × valid/invalid × transport)**:
  - Tags, links and a dynamic variant are written and reread equal to the input.
  - An undeclared tag, an invalid URL and a non-dynamic variant refuse with nothing written.
  - Creation without these fields writes released text.

### Phase — US-1 — rename

**T007 · `renameView` with reference rewriting across interpretations.** `[TEST]`
- **Paths**: `src/mutator/mutator.ts` (`renameView(id, newId)` returning `{ changedFiles }`), `src/mutator/view-bindings.ts`, `src/mutations-file.ts` (`renameView: { id: reqStr, newId: reqStr }`), `src/operations/run-operation.ts`, `src/cli/operation-commands.ts` (generated `rename-view --id --new-id`), `src/index.ts`, `docs/guides/views.md`, `docs/guides/write-behavior.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/library.md`, `docs/likec4-coverage.md` (`ElementView`, `DynamicView`, `DeploymentView`, `ViewRef`, `ElementViewRef` rows), `CHANGELOG.md`.
- **Mechanism**:
  - `checkViewId(newId, 'newId')`. A same-id rename is a no-op.
  - `namedView` selection, so a generated-only id is handled by T012.
  - `rejectDeclaredViewId` over the interpretations reading the view's file and every file holding a rewritten reference.
  - Physical references are candidates when they are `ViewRef` / `ElementViewRef` / `DynamicViewRef` with text `id` in all loaded files, covering every role in US-1.
  - Per reference, the outcome follows US-1 exactly: rewrite iff at least one interpretation proves `edited`, the others prove `edited` or `none`, and after the new text each `none` stays `none` or becomes `edited`. Otherwise the reference stays or the rename refuses (`interpretation-conflict` on `newId` with bindings).
  - A required rewrite in a read-only source, an import or unrecovered text, and unrecovered text that may name the old or new id, refuse.
  - The edits are staged with the `renameGlobal` pairing pattern (`expectedPrefix` / `expectedTarget`) plus `requireBindingRule` per interpretation.
  - Manual layout snapshots are untouched, and the guide states that a snapshot keyed by the old id no longer applies.
- **Gate (class: every reference role × binding outcome, per interpretation)**: SC-001 in full.
  - Element, dynamic and deployment renames rewrite every role and keep unrelated same-text references.
  - A shared-file reference that is `edited` / `none` is rewritten in both after-cases.
  - An all-`none` reference keeps its text.
  - Each refusal leaves every file unchanged: a collision in another interpretation, a read-only reference, an unprovable reference, one that would become ambiguous, and `interpretation-conflict` with `edited` / `other` (all three transports).
  - The native reference oracle `linkedViewReferences` agrees after the write.

### Phase — US-6 — cross-file move

**T008 · `moveView` between editable files of one project.** `[TEST]` Requires planning: the composite source/destination staging and per-interpretation visibility.
- **Paths**: `src/mutator/mutator.ts` (`moveView(selector, { file, folder? })` returning `{ changedFiles, address? }`), `src/mutator/view-ops.ts` (destination block placement reusing `viewsBlockByFolder` / the new-block header of `moveViewToBlockEdits`), `src/mutator/rename-ops.ts` (reuse `declarationText` with the released same-line rule, `renderMovedDeclaration`, `relativeValues`), `src/mutator/view-bindings.ts`, `src/mutations-file.ts` (`moveView: { id: viewSelector, file: reqStr, folder: nullStr }`, CLI `--unset-folder`), `src/operations/run-operation.ts` (`address:` line for unnamed), `src/cli/encoding.ts`, `docs/guides/views.md`, `docs/guides/write-behavior.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md` (`ModelViews` › `folder`, `ElementView`, `DynamicView`, `DeploymentView`), `CHANGELOG.md`.
- **Check order before edits:**
  1. The selector, with the source read-only or unrecovered refused on the selector (INV-4).
  2. `file`: not loaded, read-only or the current file, all refused on `file`.
  3. `checkViewsFolder`, which covers CR/LF including whitespace-only values.
  4. The folder default: omitted keeps the effective folder of the current block.
  5. `relativeValues` `./` / `../` in `icon` or `link`.
  6. `requireVisibleIn` for each interpretation reading the source.
  7. `rejectDeclaredViewId` in the destination's interpretations.
  8. Destination-only interpretations: every reference in the moved text, `of` and `extends` included, must link to the same physical declaration as in the source's interpretations, otherwise `interpretation-conflict` on `file`.
- **Staging**: one `applyEditGroups` with the cut and the insert, `MovedDeclarations` and `requireBindingRule`. References that lose resolution from the destination (missing imports included) refuse. Dangling references may start linking to the moved view only. The source block stays.
- **Documentation**: the drill-down rule as stated in US-6, and that written references keep their targets.
- **Gate (class: placement rules × refusal causes × interpretations)**: SC-006 in full, including:
  - a named and an unnamed view, on own lines and sharing a line;
  - folder normalization and first-block choice;
  - every listed refusal;
  - `/` and alias paths moving;
  - the drill-down example checked against the native `computedViews` oracle, with explicit `navigateTo` kept;
  - a moved unnamed view reporting its new address in every transport;
  - numbering in both files shifting for a later batch step.

### Phase — US-5 — patch evaluation and `of` / `extends`

**T009 · Final-declaration patch evaluation; set, replace and clear `target` and `extends`.** `[TEST]`
- **Paths**: `src/mutator/view-patch.ts` (new: final type, clauses, folder block, field applicability per US-5 Patch evaluation), `src/mutator/view-ops.ts` (`updateViewEdits` header clause edits), `src/mutator/mutator.ts` (`updateView(selector, patch)`), `src/mutator/view-bindings.ts`, `src/query/view-resolver.ts` (chain traversal in both directions reusing `frame` / `extendsParent`; `extendsChain` for descendants), `src/mutations-file.ts` (`updateView`: `target`, `extends` as `nullStr`, CLI `--unset-target`, `--unset-extends`), `src/operations/run-operation.ts`, `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md` (`ElementView` › `of`, `ElementView` › `extends`, `ElementViewRef`), `CHANGELOG.md`.
- **Patch rules**:
  - A value for a clause the final type lacks is refused on that field, never dropped.
  - `null` removes a written clause even when the final type lacks it, and is refused on the field when neither the source nor the final type allows the clause.
  - The released `variant` refusal is unchanged for non-conversion patches.
- **New clauses**:
  - Both clauses remaining after the patch refuse.
  - A new `target` must resolve to an element (`resolveWritten`). A new `extends` goes through `extendsParent`: declared once, element, with a body.
  - The cycle check runs in every interpretation reading the file, refused on `extends` naming the project.
  - Each interpretation must link the new clause to the same physical declaration, otherwise `interpretation-conflict` with `none` / `other`.
- **References**: explicit references of the view, of every direct or transitive child and of the inherited scopes follow `requireBindingRule`. Wildcard anchors keep their target; a bare `*` follows the new scope.
- **Gate (class: clause transitions × chain depth × interpretations)**: SC-005 in full, plus the Patch-evaluation examples of SC-004 that do not convert (`variant: null` on a non-dynamic view refuses as released). Native `parsedViews` agrees on `viewOf` / `extends` after each accepted write.

### Phase — US-4 — type conversion

**T010 · Strict conversion between the three view types.** `[TEST]` Requires planning: assembling the incompatibility inventory per target grammar.
- **Paths**: `src/mutator/view-patch.ts`, `src/mutator/view-ops.ts` (header keyword edit: `view`, `dynamic view`, `deployment view`), `src/mutator/write-checks.ts` (re-check written rules and items under the target container with `checkViewRule` / `checkRuleSpec` and `viewContainer`, including what LikeC4 drops or ignores), `src/mutator/step-ops.ts` (steps outside the dynamic grammar), `src/mutator/view-bindings.ts`, `src/mutator/mutator.ts`, `src/mutations-file.ts` (`updateView.type` str), `src/operations/run-operation.ts`, `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md` (`ElementView`, `DynamicView`, `DeploymentView`, `ViewRef`), `CHANGELOG.md`.
- **Mechanism**: collect every incompatible item of the final declaration, positioned before the write:
  - `property` / `rule` / `step`, including `global predicate`;
  - `clause`;
  - `shared-style`, against the final folder's block and only when crossing the deployment boundary;
  - `reference`: the Binding rule under the target type;
  - `incoming-reference`: `extends` needs element; the `stepNavigateTo` / `relationWithNavigateTo` / `relationshipNavigateTo` / `deploymentRelationshipNavigateTo` roles need dynamic;
  - `unnamed`, with field `id`.

  Then throw `ViewIdentityError('incompatible-conversion')` with the field rule of the Machine reasons row. A same-type `type` is a no-op for that field.
- **Gate (class: six directions × each incompatibility kind)**: SC-004 in full.
  - Compatible content converts and rereads with unchanged content in all six directions, agreeing with native `parsedViews`.
  - Each listed refusal carries the complete `incompatible` list and the specified field, in every transport, with files unchanged.
  - The folder / style asymmetry, the variant enter/leave patches and the clause clearing while leaving element all succeed.

### Phase — US-7 — generated views

**T011 · Asynchronous generated-view reads.** `[TEST]`
- **Paths**: `src/validation/generated-views-read.ts` (new: builds services with `buildProjectWorkspace` / `initializeValidationServices` under `withConsoleDiscarded`; counts the project's documents; reads `unsafeSyncJoinedModelData` through a narrow local interface; keeps views without `docUri`; maps provenance `implicit` (`viewOf`) or `generated-index`), `src/mutator/mutator.ts` (`listComputedViews()`, `getComputedView(id)`: sources copied before the first `await`; project = bound project or the flat default), `src/query/types.ts` (`ComputedViewInfo { id, type, title, provenance }`), `src/cli/read-commands.ts` (async entries are awaited; `list-computed-views`, `get-computed-view --id`; `--project` as for other reads; `null` exits 1; failure prints `Error: [generated-views-unavailable] …`), `src/index.ts`, `docs/guides/views.md`, `docs/guides/library.md`, `docs/guides/cli.md`, `docs/likec4-coverage.md` (Outside the grammar), `CHANGELOG.md`.
- **Gate (class: generation rules × project settings × failure)**: SC-007 for the reads:
  - `implicitViews: true` lists implicit views and `index` in parsed order with provenance and parsed titles; the default and flat modes list only `index`.
  - The suppression and skip cases hold, as do the three bodyless / extends cases.
  - Authored views never appear.
  - A result reflects the sources at call start despite an edit before it resolves.
  - An induced native build failure throws `GeneratedViewsUnavailableError` from both reads (CLI exit 1).
  - Oracle: equal to public `parseModel` views without `docUri` on successful builds.

**T012 · Synchronous `generated-view` and `generated-views-unavailable` refusals of writes.** `[TEST]`
- **Paths**: `src/query/generated-views.ts` (new projection mirroring `buildModel`: `index` unless a surviving authored `index` exists, where surviving means a body and, for `extends`, a resolved parent; implicit `__<fqn with _>` for the project's non-global element FQNs not the `viewOf` of a surviving authored element view; ids already taken; then the `resolveRulesExtendedViews` drop), `src/mutator/view-address.ts` (`selectView` consults the projection only when no authored declaration has the id), `src/mutator/mutator.ts` (project config `implicitViews` from the bound project, default `false` flat), `docs/guides/views.md`, `docs/guides/write-behavior.md`, `CHANGELOG.md`.
- **Outcomes**: `generated-view` on the selector field; `generated-views-unavailable` when undecidable.
- **Assumption (Допущение)**: "cannot be determined" means a file of the selected project has syntax errors while the id has a generated shape (`index`, or `__…` with `implicitViews: true`).
- **Gate (class: every selecting write × generated-only id; projection ≡ native)**:
  - A write by a generated-only id refuses with `generated-view` in every transport.
  - A native `view_…` id is "no such view".
  - An authored declaration of that id, bodyless included, is selected.
  - After a full authored `index` is created the projection drops `index`, and after its removal it returns.
  - An undecidable state refuses with `generated-views-unavailable`.
  - Equivalence suite: for a fixture table including the Codex r3 #1 case, the projection's id set equals the T011 read and `parsedViews`.

### Phase Polish

**T013 · Batch publication and cross-transport parity of the new surfaces.** `[TEST]`
- **Paths**: `tests/cli/cli-apply-publication.test.ts`, `tests/cli/cli-apply-views.test.ts`, `tests/cli/cli-operation-commands.test.ts`.
- **Mechanism**: one batch mixing an unnamed creation, a rename, a move, a conversion and a late refusal, with addresses resolved after earlier steps. A table-driven parity check over every new field and operation covers SDK ↔ apply ↔ operation command: same accepted values, same field paths and reasons, same results.
- **Gate (class: INV-1, INV-2, INV-6 over the new contract)**: a late batch refusal leaves all files untouched and prints no success line, and each new surface is equal across the transports that carry it (SC-008).

**T014 · Documentation consistency, README summaries, coverage matrix and changelog consolidation.**
- **Paths**: `README.md` (the views summary line 96, the validation line 106 on computed views, the boundary line 117), `docs/guides/views.md`, `docs/guides/write-behavior.md`, `docs/guides/library.md`, `docs/guides/batch-mutations.md`, `docs/guides/cli.md`, `docs/likec4-coverage.md`, `CHANGELOG.md` (`[Unreleased]`: one entry per source task with lc4m-15.57…lc4m-15.62, lc4m-15.77 and the subtask ids).
- **Mechanism**: a cross-read that removes every statement the release made false. Examples: "views are never renamed", "moving a view to another file is not supported", "cannot be changed or removed", "not addressable by writes", "separate query for computed views remains pending". It also adds cross-links between the guides.
- **Gate (class: every public statement about view identity)**: `npm run lint` passes (grammar coverage check included). No guide or README statement contradicts a shipped behavior, and each new SDK method, batch operation, CLI command and flag appears in `library.md`, `batch-mutations.md` and `cli.md`.

**T015 · Final verification: full unit suite and mutation.** `[TEST]`
- **Paths**: `.progon/accepted/likec4-mutator.json` (only if mutants are accepted).
- **Mechanism**: `progon likec4-mutator unit` once on the final HEAD and compared with the T001 baseline. Then the mutation run with the command from the project's `## Тестирование` section. Its scope is checked against the fork point, and each survivor is triaged: strengthen an existing test, or accept it with a mutant-specific reason.
- **Gate (class: test-suite sensitivity over the whole diff)**: no new red test against the baseline, the mutation run measured its planned mutants, and every survivor has a verdict.

## Streams and groups

| Stream | Repository (exactly one) | Group | Tasks in order | Group rationale |
| --- | --- | --- | --- | --- |
| `likec4-mutator` | `likec4-mutator` | G1 · Contracts and selection | T001, T002, T003, T004 | The shared contracts every later task consumes: the error and rendering contract, the selector, and the per-interpretation binding check. The baseline is glued here because it must precede the first change. |
| `likec4-mutator` | `likec4-mutator` | G2 · Creation | T005, T006 | One mechanism, `addView` and its generator, and one transport field (`id`/`--unnamed`) plus three creation fields. |
| `likec4-mutator` | `likec4-mutator` | G3 · Cross-file identity | T007, T008 | Multi-file rewrite and declaration transfer under the binding check, id collisions across interpretations, and the `renameGlobal` / `moveElement` patterns. |
| `likec4-mutator` | `likec4-mutator` | G4 · Declaration update | T009, T010 | One final-declaration patch evaluation feeds both clause changes and conversion. Conversion reuses the clause and chain checks. |
| `likec4-mutator` | `likec4-mutator` | G5 · Generated views | T011, T012 | One subject, generated views: the native async read is the oracle for the synchronous projection. |
| `likec4-mutator` | `likec4-mutator` | G6 · Closure | T013, T014, T015 | Cross-cutting verification and documentation that need every surface in place. |

One executor owns the single stream, and the groups and tasks run strictly in table order. No tasks of this stream run in parallel.

## Dependencies and build order

- T001 → T002 → T003 → T004 (foundations; G2 onward depends on all four).
- T005 ← T003 (selector and address), T002. T006 ← T005 (same `addView` path).
- T007 ← T004, T002. T008 ← T003, T004, T007 (shares collision and rewrite staging with rename).
- T009 ← T003, T004. T010 ← T009 (patch evaluation), T004.
- T011 ← T002. T012 ← T003 (selector hook), T011 (oracle for equivalence).
- T013 ← T005–T012. T014 ← T005–T012. T015 ← T013, T014.
- External dependencies of each group are only foundations (G1) and contracts. There are no cycles. The build order equals the table order.

## Delivery strategy — MVP-first, STOP & VALIDATE points

- **MVP = G1 + G2**: unnamed views are readable and addressable by every selecting write, creatable explicitly, and creation takes tags, links and variant.
  - **STOP & VALIDATE**: narrow Progon runs of the view read and write suites and CLI view tests; `npm run build` and `npm run lint`; the released view suites stay green.
- **After G3, STOP & VALIDATE**: a shared-file two-project workspace where rename and move exercise `edited` / `none` / `other`, checked against the native reference oracle.
- **After G4, STOP & VALIDATE**: six-direction conversion against native `parsedViews`, and a `grandchild` chain change refused.
- **After G5, STOP & VALIDATE**: the projection-versus-native equivalence table green, including the bodyless-parent case.
- **Final (G6)**: full unit suite against the baseline, then the mutation command from `## Тестирование`.

## Risks and rollback

- Rewiring about 15 view write sites to `selectView` can change released field paths. T003's gate keeps every released view suite green before anything else builds on it.
- Per-interpretation catalogues multiply staging work in bound workspaces. Interpretations are limited to those reading affected files, as the released staging is.
- `unsafeSyncJoinedModelData` is internal to LikeC4 1.60.0. The T011 oracle test against `parseModel` fails on any upgrade that changes it.
- The synchronous generation projection can drift from native behavior. The T012 equivalence table is the guard, and undecidable states refuse instead of guessing.
- Rollback: the work is source edits only, with no data or migration. Revert the group commits in reverse order. Each group's surface is additive behind new operations and fields, except the T003 selector rewiring, which reverts as one commit.

## Known residuals

| Item | Class | Where handed over |
| --- | --- | --- |
| ОСТ-2-1: the post-round-3 spec edits were not re-reviewed by a spec critic. Mapping: rename outcome of a reference → T007; final-block shared styles → T010; refused clause values → T009; per-interpretation cycles → T009; destination-only projects in a move → T008; binding representation and refusal output format → T002, T004; address read outcomes → T003; generated `index` with an extending child of a bodyless parent → T011, T012; drill-down via computed `viewOf` → T008, T014; CR/LF folders → T008. | spec-critique limit (owner) | Plan critique verifies each against the code. |
| The undecidable-state definition for `generated-views-unavailable` (Допущение in T012). | plan assumption | Plan critique, then test-plan critique (T012 equivalence table). |
| The cross-project id check of named creation remains released behavior. | pre-existing defect, out of scope | lc4m-60. |

## Spec traceability

| Spec id | Tasks |
| --- | --- |
| US-1, SC-001 | T007, T013 |
| US-2, SC-002 | T003, T005, T013 |
| US-3, SC-003 | T006 |
| US-4, SC-004 | T009 (non-converting patch examples), T010 |
| US-5, SC-005 | T009 |
| US-6, SC-006 | T008 |
| US-7, SC-007 | T011, T012 |
| Binding rule | T004, T007, T008, T009, T010 |
| INV-1 | T003, T005, T008, T012, T013 |
| INV-2 | T004, T007, T008, T009, T010, T013 |
| INV-3 | T004, T007, T008, T009, T010 |
| INV-4 | T003, T007, T008 |
| INV-5 | T003, T011, T012 |
| INV-6 | T002, T003, T005–T012, T013 |
| SC-008 | T002–T012 (per-surface coverage), T013, T014, T015 |
| Contract: View selector | T003 |
| Contract: Authored view read | T003 |
| Contract: View creation | T005, T006 |
| Contract: Rename | T007 |
| Contract: Write results in the CLI and apply | T005, T008, T013 |
| Contract: View update | T009, T010 |
| Contract: Move | T008 |
| Contract: Generated views | T011 |
| Contract: Machine reasons | T002, T007, T008, T009, T010, T011, T012 |
| Contract: CLI and apply | T003, T005–T012, T013 |
| Out: `generateView` unchanged | T005, T006 |
| Out: view-naming reference checks unchanged; `views`-block operations not selectors | T003, T014 |
| Edge cases (duplicates, shifting addresses, generated ids, syntax errors, shared files, incoming refs, chain retarget, unread destination, failed native build) | T003, T007, T008, T009, T010, T011, T012 |
| Clarification: move visibility | T008 |
| Clarification: drill-down | T008, T014 |
| Clarification: conversion via `type` | T010 |
| Clarification: current-file move | T008 |
| Clarification: selector flags | T003 |
| Clarification: machine reasons | T002 |
| Clarification: dangling references | T004, T007, T008 |
| Clarification: new clause in a shared file | T009 |
| Clarification: final-block styles | T010 |
| Clarification: refused clause values | T009 |
| Clarification: destination-only projects | T008 |
| FOR-PLAN Grok r1 #1 | T009 |
| FOR-PLAN Grok r1 #2 | T004, T007, T008 |
| FOR-PLAN Codex r1 #5, Grok r1 #7 | T011 |
| FOR-PLAN Codex r1 #7, Codex r2 #5 (r3 #1) | T012 |
| ОСТ-2-1 | see Known residuals mapping |
| Testing (spec section) | T001, T015 |
