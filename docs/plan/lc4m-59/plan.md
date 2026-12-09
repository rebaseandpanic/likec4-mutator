# Plan: View identity, reading and writing

**Date** 2026-12-09 · **Requirements source**: `docs/plan/lc4m-59/spec.md` · **Task**: lc4m-59 · **Base** `c209de3` (0.21.0 plus the spec)

## Summary

The plan delivers US-1 to US-7 under the Binding rule and INV-1 to INV-6, with the contract rows of the spec, in the SDK, the standalone CLI and batch apply.

Technical approach:
- **One selector, two modes.** A single view-selector resolver replaces the id-only resolvers `namedView` and `dynamicView`. It accepts an id string or the unnamed address `{ file, occurrence }`. Reads keep the released semantics; writes refuse, and only writes ask the generated-view projection after a miss (P6). The occurrence is computed once in `ViewIndex`.
- **One binding proof.** Rename, move, conversion and `of`/`extends` changes all use one per-interpretation binding proof. It is built on the existing per-project staging in `applyEditGroups` (`buildProjectIndexes`, `planGeneration`, `VerifyProjectEdit`). It works on physical declaration keys carried through edits (P1, P2), proves each affected reference `edited`, `none` or `other`, stops on unprovable bindings, and enforces the Binding rule table.
- **Typed refusals.** New refusals use one typed `InvalidWriteError` subclass with a stable `reason` and `incompatible` / `conflicts` items. The CLI and apply render them through the existing `[reason]` path of `writeErrorDetail`.
- **Generated views, two paths.**
  - The asynchronous reads build LikeC4's joined parsed data on fresh language services loaded with the source snapshot.
  - The synchronous `generated-view` refusal applies the 1.60.0 drop and generation rules of `buildModel` to the authored set, and mirrors the build's reachable throw points (P3). Its equivalence to the joined data of the asynchronous read is proven in tests.
- **Shared adapters.** Every new field and operation goes through `MUTATION_FIELDS`, `validateMutation` and `runOperation`, so the SDK, CLI and apply share one decoding and one result shape (INV-6).

## Technical context

- **Repository and versions.** `likec4-mutator`, one TypeScript repository. LikeC4 1.60.0 is pinned in the lockfile (`@likec4/language-server`, `@likec4/core`), with langium 4.4.0 as the single installed copy. Writes are synchronous and staged atomically in memory by `applyEditGroups`. CLI disk writes follow the released boundary.
- **Contracts touched:**
  - SDK `LikeC4Mutator`: `getView`, `listViews` (`ViewInfo.address`), `addView`, `updateView`, `removeView`, the five rule operations, the step, flow and parallel operations.
  - New SDK methods: `renameView`, `moveView`, `listComputedViews`, `getComputedView`.
  - Public types and errors exported from `src/index.ts`.
  - Batch operations and fields in `src/mutations-file.ts` (`MUTATION_FIELDS`, `validateMutation`, `mutationFieldPath`).
  - CLI operation commands generated from the table (`src/cli/operation-commands.ts`, `src/cli/encoding.ts`), read commands (`src/cli/read-commands.ts`), apply (`src/cli/program.ts`).
  - The shared adapter `src/operations/run-operation.ts`.
- **Code anchors (verified):**
  - `src/query/view-index.ts`: `ViewIndex`, `byId`, `referrersOf`, `declarationCount`.
  - `src/mutator/view-address.ts`: `namedView` (throws on miss and duplicates) and `dynamicView`.
  - `src/mutator/mutator.ts`:
    - `getView` 1071 (first declaration, `null` on miss), `addView` 3329, `updateView` 3441 (variant check 3462 uses the source type), `moveViewToFolder` 3499 (keeps the current block when its normalized folder equals the request), `removeView` 3554;
    - `renameGlobal` 4057 (pairing mechanics), `moveElement` 1615 (cross-file transfer);
    - `applyEditGroups` 6487 and `rejectUnstableProjectReferences` 6540 (per-project staging);
    - `rejectCapturedName` 7104, `planGeneration` 8250, `extendsChain` 8308, `viewIds` 7721, `validateModel` 6227;
    - `MovedDeclarations` 7859 (declaration name tokens only), `VerifyProjectEdit`.
  - `src/mutator/view-ops.ts`: `extendsParent` (walks from the chosen parent only), `updateViewEdits`, `moveViewToBlockEdits`.
  - `src/mutator/rename-ops.ts`: `declarationText`, `relativeValues`, `renderMovedDeclaration` (returns a `carry` for the moved text).
  - `src/mutator/block-placement.ts`: `viewsFolder`, `viewsBlockByFolder`, `chooseBlockPlacement`.
  - `src/mutator/write-checks.ts`: `InvalidWriteError`, `AuthoredExtendError.reason`, `checkViewsFolder` (refuses CR/LF, whitespace-only included), `checkTags`, `checkLinks`, `checkViewRule`, `checkRuleSpec`.
  - `src/query/view-resolver.ts`: `frame` (undefined for both a cycle and a chain without `of`), `uniqueViewDeclaration` (undefined for both no candidate and several), `viewOf`.
  - `src/query/reference-catalogue.ts`: view targets `{ view: id }`, `toView`.
  - `src/query/unmodelled.ts`: `unmodelledInventory(documents, viewIndex)`, `newNameCaptures` (first segment, new name), `affectedNameHits` (any segment, a name set).
  - `src/mutations-file.ts`: `validateMutation` runs `rejectUnknownFields` before the per-operation `switch` and `formChecks`.
  - `src/mutator/deployment-ops.ts`: `selectDeploymentRelationship`, the released `fileKey` address normalization.
  - `src/validation/project-workspace.ts`: `initializeValidationServices` creates services and an empty workspace and loads no sources; `buildProjectWorkspace` loads, registers and builds projects and returns `ids`.
  - `src/validation/likec4-check.ts`: `runCheck` loads flat sources (`documentUri`, `LangiumDocumentFactory.fromString`, `DocumentBuilder.build`); `withConsoleDiscarded`.
- **LikeC4 facts used (1.60.0 sources):**
  - langium 4.4.0 `DefaultDocumentValidator.toDiagnostic` (`langium/lib/validation/document-validator.js:208`) builds diagnostics without a `node` field, linking errors included, and LikeC4 does not override it. So `checksFromDiagnostics` (`validation/index.mjs`) never marks a node, and `isValid` is always true in 1.60.0.
  - A duplicated view name, a reserved-word name, an unresolved `of` and any `viewChecks` error therefore do not drop a view. A view whose `of` does not resolve survives without `viewOf`.
  - `model/parser/ViewsParser.mjs` drops an element view without a body (invariant) and an `extends` whose parent name does not resolve (invariant); parse errors of one view are caught and logged.
  - `model/builder/buildModel.mjs` `buildModelData`:
    1. It computes custom colors with `computeColorValues` of `@likec4/core/styles` (line 25) outside any guard. An invalid custom color throws, e.g. `color broken #1<100 zeros>`: lexed as a number, written `#1e+100`, accepted by the color-literal check.
    2. Elements are filtered (`toModelElement`, then the parent check) before generation.
    3. `index` is prepended when no parsed view has the id `index`.
    4. Implicit views are added under `implicitViews === true`.
    5. `resolveRulesExtendedViews` runs last.
  - `model/model-builder.mjs`: `unsafeSyncParseModelData` returns `null` for zero documents and for a thrown `buildModelData`. `unsafeSyncJoinedModelData` joins imports outside that try/catch. `parseModel` maps `null` to EMPTY.
- **Tests.** Vitest through Progon only (`progon likec4-mutator unit`, narrow `progon likec4-mutator unit -- tests/<path>`). Mutation runs once at the end with the command from the project's `## Тестирование` section. Static checks are `npm run build` and `npm run lint`, which includes `tests/types` and `scripts/grammar-rules.ts` against `docs/likec4-coverage.md`. The native oracles in `tests/helpers/likec4-model.ts` are `parsedViews` (authored `c4Views` before `extends` resolution), `linkedViewReferences` and `computedViews`.

## Invariant gate (before decomposition)

- [x] DEV_GUIDELINES and TEST_GUIDELINES read; the project `## Тестирование` section is the source for every test command.
- [x] Business errors are typed per project convention: `InvalidWriteError` subclasses with `field`, `detail` and a stable `reason`. Exit codes are unchanged (1). No environment variables are introduced, so no silent fallbacks exist.
- [x] DB plus external call in one operation → outbox: **not applicable**. The library has no database, queue or external service. The async read uses in-process LikeC4 services only.
- [x] API changes → documentation in the same commit. Each feature task ships its guide sections, coverage-matrix rows, JSDoc of the public methods and `CHANGELOG.md` entry (lc4m ids only) in its own change. Metrics: **none in this project**.
- [x] Logs: the library does not log. LikeC4 console output during the async read is discarded with `withConsoleDiscarded`, as `validateModel` does. Source text and file names only reach error details already shaped by the released contracts, and no secrets are handled.

## Key design decisions

| Decision | Why | Rejected |
| --- | --- | --- |
| **Selector resolver with read and write modes (P6).** One resolver `selectView(views, selector, ctx, mode, field)` in `src/mutator/view-address.ts` serves every selecting operation and `getView`. `renameView` and `moveView` use the write mode. `dynamicView` becomes a type check on a write-mode result. | One place enforces malformed-before-anything (US-2), INV-1, the `generated-view` refusal (US-7) and "not a dynamic view". The modes keep the released read semantics apart from write refusals. | Per-operation address handling, which would diverge across about 15 call sites (INV-6); one mode for both, which changes released `getView`. |
| **Unnamed occurrence.** `ViewIndex` computes it once per file at index build. | The occurrence counts over the whole file in source order regardless of read filters. Each rebuild after a write renumbers, so batch steps see the new numbering (INV-1). | Computing it in the reads. Filters would skew it, and writes would recompute differently. |
| **Address file.** The address `file` is resolved with `workspace.fileKey`, as `selectDeploymentRelationship` does. | This is the released "address key normalization" for flat and bound modes named in the contract table. | Literal file match, which breaks bound mode with OS separators. |
| **Binding proof on physical keys (P1, P2).** A per-interpretation module `src/mutator/view-bindings.ts` proves each affected reference against physical declarations in that interpretation. Keys are carried through edits and through moved text. | The spec demands one outcome per physical reference and an `interpretation-conflict` that names physical bindings. A FQN or view id alone cannot tell two physical declarations apart, and `uniqueViewDeclaration` returns undefined for both "none" and "ambiguous". | Comparing catalogue target keys (`{ view: id }`, FQN), or only the local "before" of each project. |
| **Unrecovered text per interpretation.** Each affected interpretation builds `unmodelledInventory` from its own documents and `ViewIndex`, and searches the old and new ids with `affectedNameHits` (class `view`). | US-1 and the Binding rule refuse when unrecovered text in an affected interpretation may name the old or the new id. `rejectCapturedName` cannot do this: it keeps one cache of the selected project, checks the new name only, and only its first segment (`newNameCaptures`). | Reusing `rejectCapturedName`. |
| **Id collisions.** Checked against authored declarations in every interpretation that reads the relevant files, with the project inventory of the released contribution check. | FOR-PLAN Grok r1 #2: uniqueness is a criterion separate from target change. | Checking the selected project only, which is the released creation gap (lc4m-60, out of scope). |
| **Patch evaluation.** `updateView` evaluates the patch as one final declaration (`src/mutator/view-patch.ts`): the final type, clauses, the final block (P4) and references. Conversion and clause checks then run on that final declaration before any edit. | The US-5 Patch evaluation rules: `null` versus value, and a clause value the final type lacks. US-4 judges incompatibility in the final declaration. | Applying fields one by one, which gives wrong results for `{ type, variant: null }` and similar patches. |
| **`extends`: frames for bodies, a separate cycle check (P5).** Body references resolve through the released `frame`. Cycles are decided on the final edge graph of each interpretation. | FOR-PLAN Grok r1 #1 (reuse frame resolution for scopes). `extendsParent` walks from the chosen parent only and misses a direct self-extends, and an undefined `frame` does not prove a cycle. | Using `frame` or `extendsParent` as the cycle test. |
| **Cross-file move.** Reuses `declarationText` / `renderMovedDeclaration` / `relativeValues` (released `moveElement`) and the folder rules of the released folder move (P4 for the destination file). The move is staged as one `applyEditGroups` call. Coordinates of references inside the moved text come from `renderMovedDeclaration`'s `carry`; `MovedDeclarations` carries the declaration name token only. | US-6 requires the same carried text and folder rules as the released folder move, and the multi-file atomic staging. | A remove-and-recreate, which loses comments and breaks references. |
| **Asynchronous reads.** Sources are copied before the first `await`. Flat: the snapshot is loaded into Langium and built as `runCheck` does, and project `'default'` is read. Bound: `buildProjectWorkspace` and its registered id are used. `unsafeSyncJoinedModelData` is read; the document count is LikeC4's own for that project after build. | FOR-PLAN Codex r1 #5 and Grok r1 #7: public `parseModel` maps failure and empty to EMPTY. The joined data is exactly what `parseModel` wraps. `initializeValidationServices` alone loads no sources. | Public `parseModel` only; services without a loaded snapshot. |
| **Synchronous `generated-view` refusal (P3).** A projection module `src/query/generated-views.ts` decides the one id a write names on the current state. It uses exactly the 1.60.0 drop rules and generation rules, and mirrors the reachable throw points of `buildModelData` by calling the same pure functions (`computeColorValues` of `@likec4/core/styles`). | Writes stay synchronous (US-7). In 1.60.0 `isValid` is always true, so the native input is the authored set minus the invariant drops. A build that would throw means no generated set exists, which is "cannot be determined". | Making writes async; mirroring validators that do not drop views natively. |
| **Error class.** One new `ViewIdentityError extends InvalidWriteError` with `reason: 'generated-view' \| 'generated-views-unavailable' \| 'incompatible-conversion' \| 'interpretation-conflict'` and optional `incompatible` / `conflicts`. A separate `GeneratedViewsUnavailableError` (not a write error, no field) is thrown by the async reads. | Machine reasons row: new refusals are `InvalidWriteError`s with a stable `reason`; a failed read throws an error of its own type. Released error classes keep their shape. | Adding `reason` to `InvalidWriteError` itself, which changes the released shape of every refusal. |
| **CLI selector flags.** Two new `FieldKind`s in `src/mutations-file.ts`: `viewSelector` (CLI `--id <text>` plus `--view-address <json>`) and `unnamedViewId` (CLI `--id <text>` plus `--unnamed`). `rejectionText` maps `id`, `id.file` and `id.occurrence` to `--view-address…` when the address flag was given. | Contract table: `--id` stays literal; the flag replaces the mutation path; `--unnamed` instead of a generated `--unset-id`. The `KindsFor` compile-time tie of the table to the mutation interfaces stays sound. | `json` kind on `id`, which would break `--id` as a literal string. |

## Shared predicates

Each predicate is defined once here. Tasks reference it by its P-id and do not restate it.

- **P1 · Binding proof** (defined in T004). For a physical reference R in interpretation I:
  - Candidates are the authored declarations in I that R's grammatical reference type admits:
    - `ViewRef`: views of any type; `ElementViewRef`: element views; `DynamicViewRef`: dynamic views (`TARGET_TYPES` of the role);
    - element and deployment references: the declarations of the resolved FQN or id;
    - global references: the definitions of the namespace.
  - Recovery is the recovered AST versus unrecovered text.
  - The result is:
    - **proven target**: R is recovered and exactly one candidate exists;
    - **proven none**: R is recovered, zero candidates exist, and `affectedNameHits` over I's `unmodelledInventory` finds no unrecovered name equal to R's name in the class;
    - **unprovable**: R is in unrecovered text, more than one candidate exists, or the none-condition fails.
  - An unprovable reference that the operation affects (its name is the old or new id, it lies in rewritten or moved text, or its scope changes) refuses the operation before any `bindings` are formed. It uses the released `projectReferenceError` form ("cannot be proved to retain its original binding") on the operation's refusal field.
  - `binding` is derived from proven results only: `edited` (the target is the edited or selected declaration), `none`, or `other` (another declaration, always with its `file`, `line` and `column`).
- **P2 · Physical key and coordinate transfer** (defined in T004).
  - A target's key is its declaration's file plus the offset of its name token in the interpretation's documents: views via `ViewIndex`, elements via the workspace declaration of the FQN, deployment nodes and instances via `DeploymentIndex`, global definitions via `GlobalsIndex`.
  - A "before" key maps to an "after" key through the staged `CarryReferenceLocation` for edited files, and through `renderMovedDeclaration(...).carry` for text moved to another file.
  - An interpretation with no "before" for a reference (it reads the destination only, or the clause is new) is compared against the keys proven in the interpretations that do have a "before" (moved text), or against the declaration the caller selected (new clause).
  - Two physical `app` declarations with one FQN have different keys.
- **P3 · Native survival, build throw points and the generated id decision** (defined in T012). It relies on 1.60.0 `isValid` being always true (see Technical context). The version is pinned, and the T012 equivalence table fails on an upgrade that changes this.
  - **View survival** is exactly the 1.60.0 rule:
    - an element view needs a body;
    - an element view's `extends` parent name must resolve;
    - an extending view whose parent did not survive is then dropped (`resolveRulesExtendedViews`).
    
    Dynamic and deployment views survive as written. Duplicate names, reserved-word names, an unresolved `of` and `viewChecks` errors do not drop a view. A surviving view with an unresolved `of` has no `viewOf`.
  - **Element survival**: the kind is declared (`toModelElement`), the parent survives (the `buildModel` parent check), and the FQN is not global.
  - **Build throw points**: the mirrored states of the selected project in which `buildModelData` throws with documents:
    - a custom color value for which `computeColorValues` of `@likec4/core/styles` throws; mirrored by calling that function on each declared custom color as LikeC4's specification merge reads it;
    - every further throw point of `buildModelData`, `buildModel` and the import join that a source state can reach. The T012 implementer audits these in 1.60.0 and adds each found one as its own mirror.
    
    Limit: an unmirrored throw point is not detected by P3, and it shows as a mismatch in the T012 equivalence table.
  - **Decision for the one id X a write names** (X has no authored declaration; P6 checks that first):
    - **unprovable** when a mirrored throw point holds; or when an input the decision for X needs cannot be recovered: unrecovered text whose `unmodelledInventory` hits X or the element's segments (`affectedNameHits`, classes `view` and element), or a relevant declaration in text the parser did not recover. A file with diagnostics that still parses goes through the projection.
    - **generated** when X is `index` (no authored `index` declaration exists, so none survives) and the project has documents; or when `implicitViews` is `true`, X equals `__` plus a surviving element FQN with `.` replaced by `_`, and no surviving authored element view has that element as its `viewOf`.
    - **not generated** otherwise.
- **P4 · Final views block** (defined in T009). The block a declaration ends up in follows the released folder-move rules:
  - an omitted `folder` keeps the current block;
  - a folder whose normalization (`viewsFolder`) equals the current block's keeps the current physical block;
  - otherwise the first block of the file with that normalized folder;
  - otherwise a new block without shared styles.

  For a cross-file move, the destination file is searched by the last two rules, and an omitted `folder` means the current block's effective folder.
- **P5 · Final `extends` cycle** (defined in T009). In each interpretation reading the edited view's file, take the graph of element-view declarations (P2 keys). The edited view's edge is its final `extends`; every other edge is its written `extends` resolved by P1. A cycle reachable from the edited view, including a direct self-extends, refuses on `extends` naming that project.
- **P6 · Selector modes** (defined in T003).
  - **Shape.** `checkViewSelector` refuses a non-string non-object, a wrong object shape, a non-string `file` or a non-positive-integer `occurrence` on `id`, `id.file` or `id.occurrence`. It runs at each transport's earliest step:
    - SDK: first statement of each selecting method, on the decoded value;
    - batch: at the top of `validateMutation`, before `rejectUnknownFields`;
    - CLI: `--view-address` JSON decoding (invalid JSON → `--view-address`), then the same `validateMutation` order;
    - CLI read `get-view`: before loading the workspace.
    
    Invalid JSON exists only in the CLI flag and in an apply file that fails to parse as a whole (the released file error).
  - **Read mode** (`getView`, `listViews`): a string returns the first authored declaration with that id or `null`; an address returns the addressed unnamed view or `null`; no refusals besides shape, and no generated lookup.
  - **Write mode**: a string resolves authored named declarations, with the released duplicate refusal and the released read-only refusal. An address miss refuses on `id.file` (unloaded file) or `id.occurrence` (out of range). A string with zero authored declarations consults P3 (from T012): generated → `generated-view`, unprovable → `generated-views-unavailable`, otherwise the released "no such view". Selection refusals are always on the selector field (`id`), whatever the operation's own refusal field is.

## Complexity Tracking

- **No new dependency.** Everything uses LikeC4 1.60.0 (`@likec4/core/styles` included), langium and commander already in the lockfile.
- **Per-interpretation binding (T004).** It adds one module, extends `planGeneration` to expose its `ViewIndex`, and builds per-interpretation unmodelled inventories. It is needed because shared files are read by several projects and the spec demands one outcome per physical reference. The cost is bounded: interpretations are limited to those reading an edited, moved or affected file, as the released staging is.
- **Internal LikeC4 entry points (T011).** `unsafeSyncJoinedModelData` and the builder's project document selection are not in the `LikeC4ModelBuilder` d.ts. They are reached through a narrow local interface type, pinned to 1.60.0, and covered by an oracle test against public `parseModel`. An upgrade that removes them fails this test, not silently.
- **Two generated-view paths (T011 async, T012 sync).** The duplication is forced by synchronous writes. It is contained by the T012 equivalence table, whose oracle is T011's joined data.

## Decomposition by phase

The phases are listed in build order. Every feature task ships the SDK, CLI and apply forwarding, its guide sections, coverage-matrix rows, JSDoc and `CHANGELOG.md` entry in the same change. A feature task marked `[TEST]` also delivers its unit tests (Stage 4 designs them). Each gate is checked by the narrow Progon run of the task's test files plus `npm run build` and `npm run lint`. Refusal fields are those the spec names (US-1 rename paragraph, US-5, US-6 "A refusal whose field is not named above is reported on `file`"); tasks reference them and do not restate them differently.

### Phase Setup

**T001 · Baseline of the unit suite.** `[TEST]`
- **Paths**: none changed.
- **Mechanism**: per TEST_GUIDELINES §4в, the last recorded `progon likec4-mutator unit` run of release 0.21.0 (`db4d6a7`) is the baseline of failures. If none is recorded, run `progon likec4-mutator unit` once at `c209de3` before the first change and record HEAD, the failing tests and the counts in the task comment.
- **Gate**: a baseline exists that names every pre-existing red test, so later suite runs classify new red tests unambiguously.

### Phase Foundational (BLOCKING)

**T002 · Machine-reason error contract and its single rendering.**
- **Paths**: `src/mutator/write-checks.ts`, `src/cli/encoding.ts`, `src/cli/program.ts`, `src/cli/read-commands.ts`, `src/index.ts`, `docs/guides/write-behavior.md`, `docs/guides/library.md`, `CHANGELOG.md`.
- **Errors**: add `ViewIdentityError` with the reasons in Key design decisions. It carries:
  - `incompatible?: { file, line, column, kind, text }[]`;
  - `conflicts?: { file, line, column, text, bindings: Binding[] }[]`, where `Binding` is `{ project, binding: 'edited' | 'none' }` or `{ project, binding: 'other', file, line, column }`, so `other` always carries coordinates.
  
  Position rule of a `conflicts` item: the existing reference's position and text; for a clause the operation adds, the view header's position and the proposed clause text (`of <target>` / `extends <parent>`).

  Also add `GeneratedViewsUnavailableError` with `reason: 'generated-views-unavailable'` and no field. Export both and their item types.
- **Rendering**: one function in `writeErrorDetail` renders a `ViewIdentityError` for every operation:
  - the detail prefixed `[<reason>]`;
  - one indented `<file>:<line>:<column> <kind> <text>` per `incompatible` item;
  - one indented `<file>:<line>:<column> <text>` per `conflicts` item, followed by one indented `[<project>] <binding>` line per binding.
  
  Apply (`program.ts`) and the operation commands already route through `writeErrorDetail`. Read commands print a caught `GeneratedViewsUnavailableError` as `Error: [generated-views-unavailable] <detail>` and exit 1.
- **Gate (class: the error contract within its own boundary)**:
  - The types compile in `tests/types`.
  - Released refusals (`AuthoredExtendError`, `ReferencedRemovalError`, plain `InvalidWriteError`) render unchanged; the released CLI and apply suites stay green.
  - The rendering of each reason is observed through real operations in T007, T010, T011, T012 and T013.

**T003 · View selector (P6), unnamed addresses and address-aware reads.** `[TEST]`
- **Paths**: `src/query/view-index.ts`, `src/query/types.ts`, `src/query/view-query.ts`, `src/mutator/view-address.ts`, `src/mutator/mutator.ts` (`getView`; every `namedView` / `dynamicView` call site: `updateView`, `removeView`, the five rule operations, `addViewFlow*`, `updateViewFlow*`, `removeViewFlowPart`, `addViewStep`, `updateViewStep`, `moveViewStep`, `removeViewStep`, `addViewParallel`), `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/encoding.ts`, `src/cli/operation-commands.ts`, `src/cli/read-commands.ts`, `src/index.ts`, `tests/types/*`, `docs/guides/views.md`, `docs/guides/view-rules.md`, `docs/guides/dynamic-view-steps.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/library.md`, `docs/likec4-coverage.md` (`ElementView` › unnamed row), `CHANGELOG.md`.
- **Types and index**:
  - Types `ViewAddress { file, occurrence }` and `ViewSelector = string | ViewAddress`.
  - `ViewDeclaration` gains `occurrence` for unnamed element views, numbered per file in source order at index build.
  - `ViewInfo.address` is reported only for unnamed views (`buildViewInfo`). The address file is the loaded name.
- **Resolution**: `selectView` with the read and write modes of P6. The P3 lookup of the write mode is a hook left inert until T012. The file is resolved with `workspace.fileKey`. Step, flow and parallel operations refuse a resolved non-dynamic view on `id` with the released message form.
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
  - Malformed selectors refuse on the same part in each transport, before any other error. A wrong object shape and occurrence 0 are checked in SDK, batch and CLI. Invalid JSON is checked in the CLI only. A malformed selector together with an unknown field refuses on the selector.
  - An unloaded file or an out-of-range occurrence refuses a write on its part, and the read returns `null` (CLI exit 1).
  - `getView` keeps the released results: the first match on a duplicate id, `null` for a string miss.
  - A batch step after a removal or folder change of an unnamed view resolves in the new numbering.
  - Every published description of the view selector is updated in this change: `views.md`, `view-rules.md`, `dynamic-view-steps.md`, `cli.md`, `batch-mutations.md` and `library.md`.
  - All released view suites stay green.

**T004 · Per-interpretation binding proof (P1, P2).**
- **Paths**: `src/mutator/view-bindings.ts` (new), `src/mutator/mutator.ts` (`planGeneration` returns its `ViewIndex`; a `VerifyProjectEdit` adapter for view operations that collects the proofs of every interpretation before publication; the flat-mode `'default'` interpretation path of `applyEditGroups`), `src/query/reference-catalogue.ts` (physical keys for view, element, deployment and global targets), `src/query/reference-snapshot.ts` (pairing options take P2 keys and the set of rewritten locations), `src/query/unmodelled.ts` (no change in behavior; used per interpretation).
- **Mechanism** (the planned API surface of the module, named, not written):
  - `affectedInterpretations(files)`: the flat `'default'`, or each project of `projectInventory` reading any of the files, provider projects included.
  - `proveBinding(entry, interpretation, edited)`: P1 with P2 keys.
  - `carryKey(key, carry, movedCarry)`: P2.
  - `requireBindingRule(before, after, rewritten, edited)`: the three-row Binding rule table over proven results, including "linked to one, would become ambiguous".
  - `rejectUnprovable(interpretation, names, field)`: the unprovable branch of P1, with `unmodelledInventory(documents, viewIndex)` per interpretation and `affectedNameHits` for the given names (old and new ids).
  - `rejectDivergentBindings(field)`: `ViewIdentityError('interpretation-conflict')` with `conflicts` items per T002.
  - `rejectDeclaredViewId(id, files, field)`: an authored declaration in any interpretation reading those files.
  - `requireVisibleIn(sourceFile, destinationFile)`: every interpretation reading the source reads the destination.
- **Gate (class: the binding module within its own boundary)**:
  - The named functions exist with these signatures.
  - `npm run build` passes, and all released write suites (`views-*`, `cli-project-*`, `project-view-references`) stay green.
  - The per-interpretation decision classes are gated by T007, T008, T009 and T010.

### Phase — US-2 — unnamed creation

**T005 · Explicit unnamed element view creation with an address result.** `[TEST]`
- **Paths**: `src/mutator/mutator.ts` (`addView` overloads: named returns `void`, `id: null` returns `{ address }`), `src/mutator/view-ops.ts`, `src/mutator/codegen.ts` (internal view generator emits no name; public `generateView` signature and output unchanged), `src/mutations-file.ts` (`addView.id` as `unnamedViewId`), `src/cli/encoding.ts` (`--unnamed`), `src/operations/run-operation.ts` (result `{ address }`; text line `address: <file> #<occurrence>`), `src/cli/operation-commands.ts` (`--json` envelope carries the SDK result; named creation keeps `result: null`), `tests/types/*`, `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/library.md`, `docs/likec4-coverage.md` (`ElementView` › unnamed), `CHANGELOG.md`.
- **Mechanism**:
  - Same placement, folder and `of` / `extends` checks as named creation.
  - SDK and batch: an omitted `id` is refused on `id`; `id: null` with type `dynamic` or `deployment` is refused on `id`.
  - CLI: `--unnamed` with `--id`, and neither flag, are refused on `id`.
  - The address is read back from the rebuilt `ViewIndex` by the inserted declaration's offset.
- **Gate (class: unnamed creation through the inputs each transport has)**:
  - With and without `of` or `extends`, the view is written and reread with `id: null` and the reported address.
  - The address appears in the SDK result, CLI JSON, CLI text and apply text.
  - Named creation output is unchanged.
  - An omitted id and an unnamed dynamic or deployment request refuse in SDK, batch and CLI.
  - The `--unnamed`/`--id` conflict refuses in the CLI.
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
- **Refusal fields**: as US-1 states, rename refusals are on `newId`, and selection (P6 write mode with a string id) is on `id`.
- **Mechanism**:
  - `checkViewId(newId, 'newId')`. A same-id rename is a no-op.
  - `rejectDeclaredViewId` over the interpretations reading the view's file and every file holding a rewritten reference.
  - `rejectUnprovable` with names `{ id, newId }` in every affected interpretation.
  - Candidates are the physical `ViewRef` / `ElementViewRef` / `DynamicViewRef` occurrences with text `id` in all loaded files, covering every role in US-1.
  - Each occurrence gets its P1 binding in every interpretation that reads its file. The outcome follows US-1: rewrite iff at least one interpretation proves `edited`, the others prove `edited` or `none`, and after the new text each `none` stays `none` or becomes `edited`. Otherwise the occurrence stays, or the rename refuses (`interpretation-conflict`, required rewrites in read-only sources, imports or unrecovered text).
  - The rewritten set W is the set of physical occurrences actually rewritten.
  - Expected after-state per record:
    - the new text iff its carried location is in W, otherwise its old text;
    - its target is the renamed declaration's P2 key carried through the name-token edit for `edited`;
    - `none` or that key for `none`;
    - the unchanged carried key for `other`.
  - Only the pairing mechanics of `renameGlobal` are reused (`expectedPrefix` / `expectedTarget` hooks). Its rule of choosing new text by the old target key is not, because it expects the old spelling at a rewritten `none` occurrence.
  - Manual layout snapshots are untouched, and the guide states that a snapshot keyed by the old id no longer applies.
- **Gate (class: every reference role × P1 outcome, per interpretation)**: SC-001 in full.
  - Element, dynamic and deployment renames rewrite every role and keep unrelated same-text references.
  - A shared-file reference that is `edited` in one project and `none` in another is rewritten while the new text still links nowhere there, per SC-001.
  - An all-`none` reference keeps its text.
  - A reference with two matching declarations in another project is unprovable and refuses before bindings.
  - Unrecovered text naming the old or the new id in another project refuses.
  - Each refusal leaves every file unchanged, on the fields named above: a collision in another interpretation, a read-only reference, one that would become ambiguous, and `interpretation-conflict` with `edited` / `other` and the `other` coordinates. Reasons, items and their rendering are checked in all three transports.
  - The native reference oracle `linkedViewReferences` agrees after the write.

### Phase — US-6 — cross-file move

**T008 · `moveView` between editable files of one project.** `[TEST]` Requires planning: the composite source/destination staging and the proof assembly for destination-only interpretations.
- **Paths**: `src/mutator/mutator.ts` (`moveView(selector, { file, folder? })` returning `{ changedFiles, address? }`), `src/mutator/view-ops.ts` (destination block by P4), `src/mutator/rename-ops.ts` (reuse `declarationText` with the released same-line rule, `renderMovedDeclaration` and its `carry`, `relativeValues`), `src/mutator/view-bindings.ts`, `src/mutations-file.ts` (`moveView: { id: viewSelector, file: reqStr, folder: nullStr }`, CLI `--unset-folder`), `src/operations/run-operation.ts` (`address:` line for unnamed), `src/cli/encoding.ts`, `docs/guides/views.md`, `docs/guides/write-behavior.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md` (`ModelViews` › `folder`, `ElementView`, `DynamicView`, `DeploymentView`), `CHANGELOG.md`.
- **Refusal fields**: as US-6 states. The source is refused on the selector, `folder` problems on `folder`, and every refusal whose field US-6 does not name is on `file`.
- **Check order before edits:**
  1. The selector in P6 write mode, with the source read-only or unrecovered refused on the selector (INV-4).
  2. `file`: not loaded, read-only or the current file.
  3. `checkViewsFolder`, then the destination block by P4.
  4. `relativeValues` `./` / `../` in `icon` or `link`.
  5. `requireVisibleIn` for each interpretation reading the source.
  6. `rejectDeclaredViewId` in the destination's interpretations.
  7. Destination-only interpretations: every reference in the moved text, `of` and `extends` included, is P1-proven there. Its P2 key must equal the key proven in the source's interpretations, carried by the move `carry`. Otherwise `interpretation-conflict`; an unprovable reference refuses before bindings.
- **Staging**: one `applyEditGroups` with the cut and the insert. The `VerifyProjectEdit` adapter assembles the proofs of all source and destination interpretations before publication and applies `requireBindingRule`. References that lose resolution from the destination (missing imports included) refuse. Dangling references may start linking to the moved view only. The source block stays.
- **Documentation**: the drill-down rule as stated in US-6, and that written references keep their targets.
- **Gate (class: placement rules × refusal causes × interpretations)**: SC-006 in full, including:
  - a named and an unnamed view, on own lines and sharing a line;
  - folder normalization and first-block choice;
  - every listed refusal on its spec field;
  - a destination-only project where the moved `of` resolves to another physical `app` with the same FQN (refused), and one where it resolves nowhere (refused);
  - `/` and alias paths moving;
  - the drill-down example checked against the native `computedViews` oracle, with explicit `navigateTo` kept;
  - a moved unnamed view reporting its new address in every transport;
  - numbering in both files shifting for a later batch step.

### Phase — US-5 — patch evaluation and `of` / `extends`

**T009 · Final-declaration patch evaluation; set, replace and clear `target` and `extends`.** `[TEST]`
- **Paths**: `src/mutator/view-patch.ts` (new: final type, clauses, P4 block, field applicability per US-5 Patch evaluation, P5 cycle check), `src/mutator/view-ops.ts` (`updateViewEdits` header clause edits; P4 shared with the released folder move), `src/mutator/mutator.ts` (`updateView(selector, patch)` in P6 write mode), `src/mutator/view-bindings.ts`, `src/query/view-resolver.ts` (chain traversal in both directions for body scopes reusing `frame`; `extendsChain` for descendants), `src/mutations-file.ts` (`updateView`: `target`, `extends` as `nullStr`, CLI `--unset-target`, `--unset-extends`), `src/operations/run-operation.ts`, `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md` (`ElementView` › `of`, `ElementView` › `extends`, `ElementViewRef`), `CHANGELOG.md`.
- **Patch rules**:
  - A value for a clause the final type lacks is refused on that field, never dropped. This extends the released `variant` check from the source type to the final type.
  - `null` removes a written clause even when the final type lacks it, and is refused on the field when neither the source nor the final type allows the clause.
  - The released `variant` refusal is unchanged for non-conversion patches.
- **New clauses**:
  - A patch leaving both clauses is refused on the field US-5 names: the clause field the patch sets, and `target` when it sets both.
  - A new `target` must resolve to an element. A new `extends` must be declared once as an element view with a body (the checks of `extendsParent` other than its cycle walk).
  - P5 runs in every interpretation reading the file.
  - Each such interpretation must P1-prove the new clause to the caller-selected declaration's P2 key. Otherwise `interpretation-conflict` on the field with `none` / `other`, at the header-plus-proposed-text position of T002.
- **References**: explicit references of the view, of every direct or transitive child and of the inherited scopes follow `requireBindingRule`, with scopes from `frame`. Wildcard anchors keep their target; a bare `*` follows the new scope.
- **Gate (class: clause transitions × chain depth × interpretations)**: SC-005 in full, plus:
  - both-clause patches refused on the US-5 field, including the set-both case on `target`;
  - a direct self-extends (`updateView('v', { extends: 'v' })`) and a cycle present in only one project, both refused on `extends` naming the project;
  - in a shared file, a new `target` resolving to another physical `app` of the same FQN in another project, and one resolving nowhere there, both refused with `interpretation-conflict`;
  - the Patch-evaluation examples of SC-004 that do not convert (`variant: null` on a non-dynamic view refuses as released).

  Native `parsedViews` agrees on `viewOf` / `extends` after each accepted write.

### Phase — US-4 — type conversion

**T010 · Strict conversion between the three view types.** `[TEST]` Requires planning: assembling the incompatibility inventory per target grammar.
- **Paths**: `src/mutator/view-patch.ts`, `src/mutator/view-ops.ts` (header keyword edit: `view`, `dynamic view`, `deployment view`), `src/mutator/write-checks.ts` (re-check written rules and items under the target container with `checkViewRule` / `checkRuleSpec` and `viewContainer`, including what LikeC4 drops or ignores), `src/mutator/step-ops.ts` (steps outside the dynamic grammar), `src/mutator/view-bindings.ts`, `src/mutator/mutator.ts`, `src/mutations-file.ts` (`updateView.type` str), `src/operations/run-operation.ts`, `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md` (`ElementView`, `DynamicView`, `DeploymentView`, `ViewRef`), `CHANGELOG.md`.
- **Mechanism**: collect every incompatible item of the final declaration, positioned before the write:
  - `property` / `rule` / `step`, including `global predicate`;
  - `clause`;
  - `shared-style`: the styles of the P4 block, only when crossing the deployment boundary, positioned at the style in that block;
  - `reference`: the Binding rule under the target type;
  - `incoming-reference`: `extends` needs element; the `stepNavigateTo` / `relationWithNavigateTo` / `relationshipNavigateTo` / `deploymentRelationshipNavigateTo` roles need dynamic;
  - `unnamed`, with field `id`.

  Then throw `ViewIdentityError('incompatible-conversion')` with the field rule of the Machine reasons row. A same-type `type` is a no-op for that field.
- **Gate (class: six directions × each incompatibility kind)**: SC-004 in full, plus:
  - a view in the second of two `views 'Ops'` blocks, where the first block is styled and the second is not: `{ type: 'deployment', folder: 'Ops' }` keeps the second block and succeeds;
  - the same patch for a view in the first block refuses with a `shared-style` item at the first block's style.

  Compatible content converts and rereads with unchanged content in all six directions, agreeing with native `parsedViews`. Each listed refusal carries the complete `incompatible` list and the specified field, with its rendering, in every transport, with files unchanged.

### Phase — US-7 — generated views

**T011 · Asynchronous generated-view reads.** `[TEST]`
- **Paths**: `src/validation/likec4-check.ts` (extract the flat loading of `runCheck` into a shared loader: `documentUri`, `LangiumDocumentFactory.fromString`, `addDocument`, `DocumentBuilder.build` with validation), `src/validation/generated-views-read.ts` (new), `src/mutator/mutator.ts` (`listComputedViews()`, `getComputedView(id)`), `src/query/types.ts` (`ComputedViewInfo { id, type, title, provenance }`), `src/cli/read-commands.ts` (async entries are awaited; `list-computed-views`, `get-computed-view --id`; `--project` as for other reads; `null` exits 1), `src/index.ts`, `docs/guides/views.md`, `docs/guides/library.md`, `docs/guides/cli.md`, `docs/likec4-coverage.md` (Outside the grammar), `CHANGELOG.md`.
- **Mechanism**:
  - The sources are copied before the first `await`, under `withConsoleDiscarded`.
  - Flat: the shared loader builds the snapshot on `initializeValidationServices` and reads project `'default'` (`ProjectsManager.DefaultProjectId`). `initializeValidationServices` alone creates services and an empty workspace and sees no sources.
  - Bound: `buildProjectWorkspace` and the id it registered for the bound project (`ids`).
  - After the build, the project's document count is LikeC4's own: the builder's project document selection, which `unsafeSyncParseModelData` uses. Then `unsafeSyncJoinedModelData(projectId)` is read through a narrow local interface.
  - Zero documents give an empty list. Views without `docUri` are kept, in joined order, with the joined title. Provenance is `implicit` with `viewOf`, or `generated-index`.
  - One error path: any throw during preparation (service creation, project registration), build or join, and a `null` with documents, throw `GeneratedViewsUnavailableError` carrying the cause's message.
- **Gate (class: generation rules × project settings × failure)**: SC-007 for the reads:
  - `implicitViews: true` lists implicit views and `index` in joined order with provenance and joined titles; the default and flat modes list only `index`.
  - The suppression and skip cases hold, as do the three bodyless / extends cases.
  - Authored views never appear.
  - A result reflects the sources at call start despite an edit before it resolves.
  - A bound project with no files lists nothing.
  - The invalid-custom-color state (P3 build throw points, `color broken #1` followed by 100 zeros) makes both reads throw `GeneratedViewsUnavailableError` (CLI `Error: [generated-views-unavailable] …`, exit 1).
  - Oracle: equal to public `parseModel` views without `docUri` on successful builds.

**T012 · Synchronous `generated-view` and `generated-views-unavailable` refusals of writes (P3).** `[TEST]`
- **Paths**: `src/query/generated-views.ts` (new: P3 survival rules, build throw-point mirrors via `@likec4/core/styles`, and the decision for one id), `src/mutator/view-address.ts` (activates the P6 write-mode hook), `src/mutator/mutator.ts` (project config `implicitViews` from the bound project, default `false` flat; per-interpretation `unmodelledInventory` for the unprovable branch), `docs/guides/views.md`, `docs/guides/write-behavior.md`, `CHANGELOG.md`.
- **Mechanism**: implement P3. The implementer audits the 1.60.0 throw points of `buildModelData`, `buildModel` and the import join, and records each mirrored one in the module's JSDoc. The custom-color invariant is the known reachable one.
- **Outcomes**: `generated-view` on the selector field when P3 decides X is generated; `generated-views-unavailable` when P3 decides X is unprovable; the released "no such view" otherwise. Reads never consult P3.
- **Gate (class: every write-mode operation × generated-only id; P3 ≡ native joined data)**:
  - A write by a generated-only id refuses with `generated-view` in every write-mode operation (update, remove, rename, move, rule, step, flow, parallel) and every transport, with its rendering.
  - `getView` on that id returns `null`.
  - A native `view_…` id is "no such view".
  - An authored declaration of that id, bodyless included, is selected.
  - After a full authored `index` is created the generated `index` is gone, and after its removal it returns.
  - Equivalence table: every expected value comes from the native set, the views without `docUri` of T011's joined data for the same sources. `parsedViews` is not the oracle here. For each fixture, the ids P3 decides as generated (all candidate ids) equal that set. Fixtures:
    - a duplicated scoped view, `view detail of app` declared twice, with `implicitViews: true`: both survive with `viewOf`, so `__app` is not generated;
    - a view with an unresolved `of`, which survives without `viewOf` and does not suppress the implicit view;
    - a model element with an undeclared kind, which has no implicit view;
    - the bodyless authored `index`, `index extends missing`, and `index extends parent` with a bodyless `parent` (no generated `index`, and authored reads and writes by `index` select the declaration);
    - a file with a semantic error and a recovered syntax error elsewhere, where read and classification name the same set;
    - the invalid-custom-color state: the native read fails, and a write by `index` refuses with `generated-views-unavailable`.

### Phase Polish

**T013 · Batch publication and cross-transport parity of the new surfaces.** `[TEST]`
- **Paths**: `tests/cli/cli-apply-publication.test.ts`, `tests/cli/cli-apply-views.test.ts`, `tests/cli/cli-operation-commands.test.ts`.
- **Mechanism**:
  - One batch mixing an unnamed creation, a rename, a move, a conversion and a late refusal, with addresses resolved after earlier steps.
  - A table-driven parity check over every new field and operation, and over every reason (`generated-view`, `generated-views-unavailable`, `incompatible-conversion`, `interpretation-conflict`) as produced by real operations. It compares SDK, apply and operation command: same accepted values, same field paths, reasons and item lines, same results.
- **Gate (class: INV-1, INV-2, INV-6 over the new contract)**: a late batch refusal leaves all files untouched and prints no success line, and each new surface and reason is equal across the transports that carry it (SC-008).

**T014 · Documentation consistency, README summaries, coverage matrix and changelog consolidation.**
- **Paths**: `README.md` (the views summary line 96, the validation line 106 on computed views, the boundary line 117), `docs/guides/views.md`, `docs/guides/view-rules.md`, `docs/guides/dynamic-view-steps.md`, `docs/guides/write-behavior.md`, `docs/guides/library.md`, `docs/guides/batch-mutations.md`, `docs/guides/cli.md`, `docs/likec4-coverage.md`, `CHANGELOG.md` (`[Unreleased]`: one entry per source task with lc4m-15.57…lc4m-15.62, lc4m-15.77 and the subtask ids).
- **Mechanism**: a cross-read after all surfaces are merged that removes every statement the release made false. Examples: "views are never renamed", "moving a view to another file is not supported", "cannot be changed or removed", "not addressable by writes", "separate query for computed views remains pending". It also adds cross-links between the guides.
- **Gate (class: every public statement about view identity)**: `npm run lint` passes (grammar coverage check included). No guide or README statement contradicts a shipped behavior, and each new SDK method, batch operation, CLI command and flag appears in `library.md`, `batch-mutations.md` and `cli.md`.

**T015 · Final verification: full unit suite and mutation.** `[TEST]`
- **Paths**: `.progon/accepted/likec4-mutator.json` (only if mutants are accepted).
- **Mechanism**: `progon likec4-mutator unit` once on the final HEAD and compared with the T001 baseline. Then the mutation run with the command from the project's `## Тестирование` section. Its scope is checked against the fork point, and each survivor is triaged: strengthen an existing test, or accept it with a mutant-specific reason.
- **Gate (class: test-suite sensitivity over the whole diff)**: no new red test against the baseline, the mutation run measured its planned mutants, and every survivor has a verdict.

## Streams and groups

| Stream | Repository (exactly one) | Group | Tasks in order | Group rationale |
| --- | --- | --- | --- | --- |
| `likec4-mutator` | `likec4-mutator` | G1 · Contracts and selection | T001, T002, T003, T004 | The shared contracts every later task consumes: the error and rendering contract, the selector modes, and the binding proof. The baseline is glued here because it must precede the first change. |
| `likec4-mutator` | `likec4-mutator` | G2 · Creation | T005, T006 | One mechanism, `addView` and its generator, and one transport field (`id`/`--unnamed`) plus three creation fields. |
| `likec4-mutator` | `likec4-mutator` | G3 · Cross-file identity | T007, T008 | Multi-file rewrite and declaration transfer under the binding proof, and id collisions across interpretations. |
| `likec4-mutator` | `likec4-mutator` | G4 · Declaration update | T009, T010 | One final-declaration patch evaluation (P4, P5) feeds both clause changes and conversion. |
| `likec4-mutator` | `likec4-mutator` | G5 · Generated views | T011, T012 | One subject, generated views: the native joined data of the async read is the oracle for P3. |
| `likec4-mutator` | `likec4-mutator` | G6 · Closure | T013, T014, T015 | Cross-cutting verification and documentation that need every surface in place. |

One executor owns the single stream, and the groups and tasks run strictly in table order. No tasks of this stream run in parallel.

## Dependencies and build order

- T001 → T002 → T003 → T004 (foundations; G2 onward depends on all four).
- T005 ← T003 (selector and address), T002. T006 ← T005 (same `addView` path).
- T007 ← T003, T004, T002. T008 ← T003, T004, T002. T008 takes no mechanism from T007.
- T009 ← T003, T004. T010 ← T009 (patch evaluation, P4, P5), T004.
- T011 ← T002. T012 ← T003 (write-mode hook), T011 (oracle for equivalence), T007 and T008 (`renameView` and `moveView` are write-mode operations its gate covers).
- T013 ← T005–T012. T014 ← T005–T012. T015 ← T013, T014.
- External dependencies of each group are only foundations (G1) and contracts. There are no cycles. The build order equals the table order.

## Delivery strategy — MVP-first, STOP & VALIDATE points

- **MVP = G1 + G2**: unnamed views are readable and addressable by every selecting write, creatable explicitly, and creation takes tags, links and variant.
  - **STOP & VALIDATE**: narrow Progon runs of the view read and write suites and CLI view tests; `npm run build` and `npm run lint`; the released view suites stay green.
- **After G3, STOP & VALIDATE**: a shared-file two-project workspace where rename and move exercise `edited` / `none` / `other` and an unprovable reference, checked against the native reference oracle.
- **After G4, STOP & VALIDATE**: six-direction conversion against native `parsedViews`, a self-extends refused, and a `grandchild` chain change refused.
- **After G5, STOP & VALIDATE**: the P3-versus-joined-data equivalence table green, including the duplicated-scoped-view, bodyless-parent and invalid-custom-color cases.
- **Final (G6)**: full unit suite against the baseline, then the mutation command from `## Тестирование`.

## Risks and rollback

- Rewiring about 15 view sites to `selectView` can change released field paths or read results. T003's gate keeps every released view suite green before anything else builds on it.
- Per-interpretation proofs and inventories multiply staging work in bound workspaces. Interpretations are limited to those reading affected files, as the released staging is.
- The internal LikeC4 entry points of T011 and the `isValid`-always-true premise of P3 are pinned to 1.60.0. The T011 oracle test and the T012 equivalence table fail on an upgrade that changes them.
- Rollback: the work is source edits only, with no data or migration. Revert the group commits in reverse order. Each group's surface is additive behind new operations and fields, except the T003 selector rewiring, which reverts as one commit.

## Known residuals

| Item | Class | Where handed over |
| --- | --- | --- |
| ОСТ-2-1: the post-round-3 spec edits were not re-reviewed by a spec critic. Plan critique checked them against the code: the spec passages hold; the places where the plan did not yet build them precisely are now P1–P6 and the T002–T012 gates. Mapping: rename outcome of a reference → T007; final-block shared styles → P4, T010; refused clause values → T009; per-interpretation cycles → P5, T009; destination-only projects in a move → P2, T008; binding representation and refusal output format → T002, P1; address read outcomes → P6, T003; generated `index` with an extending child of a bodyless parent → T011, P3, T012; drill-down via computed `viewOf` → T008, T014; CR/LF folders → T008. | spec-critique limit (owner) | Closed by plan critique; the plan edits that followed are ОСТ-3-1. |
| ОСТ-3-1 · BLOCKER: plan critique closed at its limit of one round. The edits made after it were not re-reviewed by a plan critic: P1–P6, read and write selector modes, binding proof on physical keys with coordinate transfer, per-interpretation unrecovered-text search, the final-edge cycle check, the final-block rule, the flat loading and single error path of the asynchronous read, the joined-data oracle of the T012 equivalence table, and the foundation gates of T002 and T004. The Stage 4 repair after it is not re-reviewed either: P3 rebuilt on the 1.60.0 native drop rules (`isValid` always true) with build throw-point mirrors, the invalid-custom-color failure state for T011 and T012, the T012 fixture expectations taken from the native set, the T002 gate narrowed to its own boundary, and the refusal fields of T007, T008 and T009 tied to the spec. | plan-critique limit (owner) | Test-plan critique (Stage 4) verifies each against the code while designing the matrix. |
| ОСТ-3-2 · MAJOR: P3 mirrors only the 1.60.0 build throw points the T012 audit finds; the custom-color invariant is the known reachable one. A throw point that is not mirrored is not detected by P3. It shows as a mismatch in the T012 equivalence table, but only for states that table contains. | plan limit | Test-plan critique (Stage 4); implementer of T012. |
| ОСТ-3-3 · resolved: the failed-native-build input for SC-007 is the invalid-custom-color state (`color broken #1` followed by 100 zeros), observed through the public contract in T011 and T012. | resolved | — |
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
| Binding rule | T004 (P1, P2), T007, T008, T009, T010 |
| INV-1 | T003, T005, T008, T012, T013 |
| INV-2 | T004, T007, T008, T009, T010, T013 |
| INV-3 | T004, T007, T008, T009, T010 |
| INV-4 | T003, T007, T008 |
| INV-5 | T003, T011, T012 |
| INV-6 | T002, T003, T005–T012, T013 |
| SC-008 | T002–T012 (per-surface coverage), T013, T014, T015 |
| Contract: View selector | T003 (P6) |
| Contract: Authored view read | T003 |
| Contract: View creation | T005, T006 |
| Contract: Rename | T007 |
| Contract: Write results in the CLI and apply | T005, T008, T013 |
| Contract: View update | T009, T010 |
| Contract: Move | T008 |
| Contract: Generated views | T011 |
| Contract: Machine reasons | T002, T007, T008, T009, T010, T011, T012, T013 |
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
