# Plan: View identity, reading and writing

**Date** 2026-12-09 · **Requirements source**: `docs/plan/lc4m-59/spec.md` · **Task**: lc4m-59 · **Base** `c209de3` (0.21.0 plus the spec)

## Summary

The plan delivers US-1 to US-7 under the Binding rule and INV-1 to INV-6, with the contract rows of the spec, in the SDK, the standalone CLI and batch apply.

Technical approach:
- **One selector, two modes.** A single view-selector resolver replaces the id-only resolvers `namedView` and `dynamicView`. It accepts an id string or the unnamed address `{ file, occurrence }`. Reads keep the released semantics. Writes refuse, and only writes ask the generated-view projection after a miss (P6). The occurrence is computed once in `ViewIndex`.
- **One binding proof.** Rename, move, conversion and `of`/`extends` changes all use one per-interpretation binding proof. It is built on the existing per-project staging in `applyEditGroups` (`buildProjectIndexes`, `planGeneration`, `VerifyProjectEdit`). It works on physical declaration keys carried through edits (P1, P2), proves each affected reference `edited`, `none` or `other`, stops on unprovable bindings, and enforces the Binding rule table.
- **Typed refusals.** New refusals use one typed `InvalidWriteError` subclass with a stable `reason` and `incompatible` / `conflicts` items. The CLI and apply render them through the existing `[reason]` path of `writeErrorDetail`.
- **Generated views, two paths.**
  - The asynchronous reads build LikeC4's joined parsed data on fresh language services loaded with the source snapshot.
  - The synchronous `generated-view` refusal replays the 1.60.0 `buildModelData` drop and generation rules, in the builder's order, on the authored set. It also mirrors the reachable throw points of the build and of the import join (P3). Tests prove it equivalent to the joined data of the asynchronous read.
- **Shared adapters.** Every new field and operation goes through `MUTATION_FIELDS`, `validateMutation` and `runOperation`, so the SDK, CLI and apply share one decoding and one result shape (INV-6).

## Technical context

- **Repository and versions.** `likec4-mutator`, one TypeScript repository. LikeC4 1.60.0 is pinned in the lockfile (`@likec4/language-server`, `@likec4/core`). Langium 4.4.0 is the single installed copy. Writes are synchronous and staged atomically in memory by `applyEditGroups`. CLI disk writes follow the released boundary.
- **Contracts touched:**
  - SDK `LikeC4Mutator`: `getView`, `listViews` (`ViewInfo.address`), `addView`, `updateView`, `removeView`, the five rule operations, and the step, flow and parallel operations.
  - New SDK methods: `renameView`, `moveView`, `listComputedViews`, `getComputedView`.
  - Public types and errors exported from `src/index.ts`.
  - Batch operations and fields in `src/mutations-file.ts` (`MUTATION_FIELDS`, `validateMutation`, `mutationFieldPath`).
  - CLI operation commands generated from the table (`src/cli/operation-commands.ts`, `src/cli/encoding.ts`), read commands (`src/cli/read-commands.ts`) and apply (`src/cli/program.ts`).
  - The shared adapter `src/operations/run-operation.ts`.
- **Code anchors (verified):**
  - `src/query/view-index.ts`: `ViewIndex`, `byId`, `referrersOf`, `declarationCount`.
  - `src/mutator/view-address.ts`: `namedView` (throws on a miss and on duplicates), `dynamicView`.
  - `src/mutator/mutator.ts`:
    - view operations: `getView` 1071 (first declaration, `null` on a miss), `addView` 3329, `updateView` 3441 (the variant check at 3462 uses the source type), `moveViewToFolder` 3499 (keeps the current block when its normalized folder equals the request), `removeView` 3554;
    - reusable mechanics: `renameGlobal` 4057 (pairing), `moveElement` 1615 (cross-file transfer);
    - staging: `applyEditGroups` 6487, `rejectUnstableProjectReferences` 6540 (per-project), `planGeneration` 8250, `VerifyProjectEdit`;
    - other: `rejectCapturedName` 7104, `extendsChain` 8308, `viewIds` 7721, `validateModel` 6227, `MovedDeclarations` 7859 (declaration name tokens only).
  - `src/mutator/view-ops.ts`: `extendsParent` (walks from the chosen parent only), `updateViewEdits`, `moveViewToBlockEdits`.
  - `src/mutator/rename-ops.ts`: `declarationText`, `relativeValues`, `renderMovedDeclaration` (returns a `carry` for the moved text).
  - `src/mutator/block-placement.ts`: `viewsFolder`, `viewsBlockByFolder`, `chooseBlockPlacement`.
  - `src/mutator/write-checks.ts`: `InvalidWriteError`, `AuthoredExtendError.reason`, `checkViewsFolder` (refuses CR/LF, whitespace-only included), `checkTags`, `checkLinks`, `checkViewRule`, `checkRuleSpec`.
  - `src/query/view-resolver.ts`: `frame` (undefined both for a cycle and for a chain without `of`), `uniqueViewDeclaration` (undefined both for no candidate and for several), `viewOf`.
  - `src/query/reference-catalogue.ts`: view targets `{ view: id }`, `toView`.
  - `src/query/unmodelled.ts`: `unmodelledInventory(documents, viewIndex)`, `newNameCaptures` (first segment of the new name), `affectedNameHits` (any segment, a set of names).
  - `src/mutations-file.ts`: `validateMutation` runs `rejectUnknownFields` before the per-operation `switch` and `formChecks`.
  - `src/mutator/deployment-ops.ts`: `selectDeploymentRelationship`, the released `fileKey` address normalization.
  - `src/validation/project-workspace.ts`: `initializeValidationServices` creates services and an empty workspace and loads no sources. `buildProjectWorkspace` loads, registers and builds the projects and returns `ids`.
  - `src/validation/likec4-check.ts`: `runCheck` loads flat sources (`documentUri`, `LangiumDocumentFactory.fromString`, `DocumentBuilder.build`); `withConsoleDiscarded`.
- **LikeC4 facts used** (paths relative to `@likec4/language-server/dist/`, unless the package is named):
  - **Validity filter.** langium 4.4.0 `DefaultDocumentValidator.toDiagnostic` (`langium/lib/validation/document-validator.js:208`) builds diagnostics without a `node` field, and LikeC4 does not override it. `checksFromDiagnostics` (`validation/index.mjs`) therefore never marks a node, and `isValid` is always true in 1.60.0. A duplicated name, a reserved-word name, an unresolved `of` and any `viewChecks` error do not drop a view.
  - **View parsing** (`model/parser/ViewsParser.mjs`):
    - `parseViews` catches a throw while parsing one view, logs it and drops that view.
    - `parseElementView` (`invariant(body)`, line 51), `parseDynamicElementView` (`invariant(body)`, line 172) and `parseDeploymentView` (`model/parser/DeploymentViewParser.mjs:16`, `invariant(body)`) drop a bodyless view of every type.
    - `parseElementView` drops an `extends` whose parent name the linker did not resolve (line 88). A bodyless parent still resolves.
    - An `of` that does not resolve leaves the view without `viewOf` (`safeCall`, line 57).
    - Rules and steps are parsed through `tryMap`, so their throws do not drop the view.
  - **Document order.**
    - The builder reads `LangiumDocuments.projectDocuments(projectId)` (`workspace/LangiumDocuments.mjs:61`).
    - It is the `sorted` list (line 23), ordered by `compareByUri` (`utils/compareByUri.mjs`). That is `compareNaturalHierarchically('/')` from `@likec4/core/utils`, applied to URI paths.
  - **Custom colours.**
    - `SpecificationParser.mjs:72–81` keeps the first definition of a name per document; the check is `colorName in c4Specification.colors`, a plain object.
    - A literal for which `parseColorLiteral` (`model/parser/Base.mjs:265`) returns nothing is not stored.
    - `MergedSpecification.mjs:60–69` merges documents in order with `Object.assign`, so a later document overwrites an earlier one.
  - **`buildModelData`** (`model/builder/buildModel.mjs:22`):
    1. `computeColorValues` of `@likec4/core/styles` runs on every effective custom colour (line 25) without a guard. `color broken #1` followed by 100 zeros lexes as a number, renders as `#1e+100` and throws.
    2. `elementExtends.merge` and `toModelElement` run per document in order. A falsy result (undeclared kind) is filtered out, then `sortParentsFirst` runs. The reduce drops an element whose parent is missing; the surviving keys of the record are the element order (lines 34–45).
    3. `parsedViews` holds the parsed views of each document in document order. `index` is prepended when no parsed view has the id `index` (line 140).
    4. With `implicitViews === true`, `elementsWithExplicitViews` and `existingViewIds` are read from `parsedViews`. Each element in `keys(elements)` order then gets `__<fqn>` with `.` replaced by `_`, unless:
       - it is an explicit `viewOf`;
       - it is global;
       - its id is already in `existingViewIds`, which grows with every generated id (lines 148–167).
    5. `resolveRulesExtendedViews` (`@likec4/core/compute-view`) runs after generation. It drops views whose parent is missing and views on a cycle (self-extends included), logs a warning, and does not throw.
  - **Import join.**
    - `MergedExtends.mergeMetadata` (`model/builder/MergedExtends.mjs:7`) copies into `{ ...existing }` and reads `result[key]`. A key on `Object.prototype` (e.g. `toString`) returns the inherited function, which then lands in the merged metadata of the extended element.
    - `unsafeSyncJoinedModelData` (`model/model-builder.mjs:104`) calls `structuredClone(imported)` on the elements a project imports from another project (`isRequestedImportedElement`: the FQN or a descendant). This happens outside the try/catch of `unsafeSyncParseModelData`, so a function in that data throws `DataCloneError`.
    - A provider whose own parse returns `null` is skipped.
  - **`unsafeSyncParseModelData`** (`model/model-builder.mjs:84`) returns `null` for zero documents and when `buildModelData` throws. `parseModel` maps `null` to EMPTY.
- **Tests.**
  - Vitest runs through Progon only (`progon likec4-mutator unit`, or narrow: `progon likec4-mutator unit -- tests/<path>`). The mutation run happens once at the end, with the command from the project's `## Тестирование` section.
  - Static checks are `npm run build` and `npm run lint`. Lint includes `tests/types` and `scripts/grammar-rules.ts` checked against `docs/likec4-coverage.md`.
  - Existing native oracles in `tests/helpers/likec4-model.ts`: `parsedViews` (authored `c4Views` before `extends` resolution), `linkedViewReferences`, `computedViews`. T011 adds the joined-data oracle.

## Invariant gate (before decomposition)

- [x] DEV_GUIDELINES and TEST_GUIDELINES are read. The project `## Тестирование` section is the source for every test command.
- [x] Business errors are typed per project convention: `InvalidWriteError` subclasses with `field`, `detail` and a stable `reason`. Exit codes are unchanged (1). No environment variables are introduced, so there are no silent fallbacks.
- [x] A database plus an external call in one operation would need an outbox: **not applicable**. The library has no database, queue or external service. The async read uses in-process LikeC4 services only.
- [x] API changes ship their documentation in the same commit. Each feature task ships its guide sections, coverage-matrix rows, the JSDoc of its public methods and its `CHANGELOG.md` entry (lc4m ids only) in its own change. Metrics: **none in this project**.
- [x] Logs: the library does not log. LikeC4 console output during the async read is discarded with `withConsoleDiscarded`, as `validateModel` does. Source text and file names reach only the error details the released contracts already shape. No secrets are handled.

## Key design decisions

| Decision | Why | Rejected |
| --- | --- | --- |
| **Selector resolver with read and write modes (P6).** One resolver `selectView(views, selector, ctx, mode, field)` in `src/mutator/view-address.ts` serves every selecting operation and `getView`. `renameView` and `moveView` use the write mode. `dynamicView` becomes a type check on a write-mode result. | One place enforces malformed-before-anything (US-2), INV-1, the `generated-view` refusal (US-7) and "not a dynamic view". The two modes keep the released read semantics apart from the write refusals. | Per-operation address handling diverges across about 15 call sites (INV-6). A single mode for both changes the released `getView`. |
| **Unnamed occurrence.** `ViewIndex` computes it once per file at index build. | The occurrence counts over the whole file in source order, regardless of read filters. Each rebuild after a write renumbers, so batch steps see the new numbering (INV-1). | Computing it in the reads: filters would skew it, and writes would recompute it differently. |
| **Address file.** The address `file` is resolved with `workspace.fileKey`, as `selectDeploymentRelationship` does. | This is the released "address key normalization" for flat and bound modes named in the contract table. | A literal file match, which breaks bound mode with OS separators. |
| **Binding proof on physical keys (P1, P2).** A per-interpretation module `src/mutator/view-bindings.ts` proves each affected reference against the physical declarations of that interpretation. Keys are carried through edits and through moved text. | The spec demands one outcome per physical reference and an `interpretation-conflict` that names physical bindings. A FQN or view id alone cannot tell two physical declarations apart. `uniqueViewDeclaration` returns undefined for both "none" and "ambiguous". | Comparing catalogue target keys (`{ view: id }`, FQN); comparing only the local "before" of each project. |
| **Unrecovered text per interpretation.** Each affected interpretation builds `unmodelledInventory` from its own documents and `ViewIndex`, and searches the old and new ids with `affectedNameHits` (class `view`). | US-1 and the Binding rule refuse when unrecovered text in an affected interpretation may name the old or the new id. `rejectCapturedName` keeps one cache for the selected project and checks only the first segment of the new name (`newNameCaptures`). | Reusing `rejectCapturedName`. |
| **Id collisions.** Checked against authored declarations in every interpretation that reads the relevant files, using the project inventory of the released contribution check. A generated-only id is not a collision (spec, Assumptions). | FOR-PLAN Grok r1 #2: uniqueness is a criterion separate from target change. | Checking only the selected project, which is the released creation gap (lc4m-60, out of scope). Counting generated ids. |
| **Patch evaluation.** `updateView` evaluates the patch as one final declaration (`src/mutator/view-patch.ts`): final type, clauses, final block (P4) and references. The conversion and clause checks then run on that final declaration before any edit. | The US-5 Patch evaluation rules: `null` versus a value, and a clause value the final type lacks. US-4 judges incompatibility in the final declaration. | Applying fields one by one, which gives wrong results for `{ type, variant: null }` and similar patches. |
| **`extends`: frames for bodies, a separate cycle check (P5).** Body references resolve through the released `frame`. Cycles are decided on the final edge graph of each interpretation. | FOR-PLAN Grok r1 #1 (reuse frame resolution for scopes). `extendsParent` walks from the chosen parent only and misses a direct self-extends, and an undefined `frame` does not prove a cycle. | Using `frame` or `extendsParent` as the cycle test. |
| **Cross-file move.** It reuses `declarationText`, `renderMovedDeclaration` and `relativeValues` (released `moveElement`) and the folder rules of the released folder move (P4 for the destination file), staged as one `applyEditGroups` call. Coordinates of references inside the moved text, and the header-keyword key of a moved unnamed view (P2), come from `renderMovedDeclaration`'s `carry`. `MovedDeclarations` carries only declaration name tokens. | US-6 requires the same carried text and folder rules as the released folder move, and multi-file atomic staging. | A remove-and-recreate, which loses comments and breaks references. |
| **Asynchronous reads.** Sources are copied before the first `await`. Flat: the snapshot is loaded into Langium and built as `runCheck` does, and project `'default'` is read. Bound: `buildProjectWorkspace` and its registered id. Then `unsafeSyncJoinedModelData` is read. The document count is LikeC4's own for that project after the build. | FOR-PLAN Codex r1 #5 and Grok r1 #7: the public `parseModel` maps both failure and empty to EMPTY. The joined data is exactly what `parseModel` wraps. `initializeValidationServices` alone loads no sources. | Using only the public `parseModel`; services without a loaded snapshot. |
| **Synchronous `generated-view` refusal (P3).** A projection module `src/query/generated-views.ts` replays the 1.60.0 drop and generation rules in the builder's document and element order. It mirrors the build and join throw points: it calls the same pure function for colours (`computeColorValues`) and evaluates the join condition from the same merged extend data. | Writes stay synchronous (US-7). In 1.60.0 `isValid` is always true, so the native input is the authored set minus the parse drops. A build or join that would throw leaves no generated set, which is "cannot be determined". | Making writes async; mirroring validators that do not drop views natively. |
| **Error class.** One new `ViewIdentityError extends InvalidWriteError` with `reason: 'generated-view' \| 'generated-views-unavailable' \| 'incompatible-conversion' \| 'interpretation-conflict'` and optional `incompatible` / `conflicts`. A separate `GeneratedViewsUnavailableError` (not a write error, no field) is thrown by the async reads. | Machine reasons row: new refusals are `InvalidWriteError`s with a stable `reason`, and a failed read throws an error of its own type. Released error classes keep their shape. | Adding `reason` to `InvalidWriteError` itself, which changes the released shape of every refusal. |
| **CLI selector flags.** Two new `FieldKind`s in `src/mutations-file.ts`: `viewSelector` (CLI `--id <text>` plus `--view-address <json>`) and `unnamedViewId` (CLI `--id <text>` plus `--unnamed`). `rejectionText` maps `id`, `id.file` and `id.occurrence` to `--view-address…` when the address flag was given. | Contract table: `--id` stays literal; the flag replaces the mutation path; `--unnamed` replaces a generated `--unset-id`. The `KindsFor` compile-time tie between the table and the mutation interfaces stays sound. | A `json` kind on `id`, which would break `--id` as a literal string. |

## Shared predicates

Each predicate is defined here once. Tasks reference it by its P-id and do not restate it.

- **P1 · Binding proof** (defined in T004). For a physical reference R in interpretation I:
  - **Candidates** are the authored declarations in I that R's grammatical reference type admits:
    - `ViewRef`: views of any type. `ElementViewRef`: element views. `DynamicViewRef`: dynamic views (`TARGET_TYPES` of the role).
    - Element and deployment references: the declarations of the resolved FQN or id.
    - Global references: the definitions of the namespace.
  - **Recovery** means R is in the recovered AST, not in unrecovered text.
  - **Results:**
    - **proven target**: R is recovered and exactly one candidate exists;
    - **proven none**: R is recovered, there are zero candidates, and `affectedNameHits` over I's `unmodelledInventory` finds no unrecovered name equal to R's name in the class;
    - **unprovable**: R is in unrecovered text, there are several candidates, or the none-condition fails.
  - An unprovable reference that the operation affects refuses the operation before any `bindings` are formed. "Affects" means its name is the old or new id, it lies in rewritten or moved text, or its scope changes. The refusal uses the released `projectReferenceError` form ("cannot be proved to retain its original binding") on the operation's refusal field.
  - `binding` is derived from proven results only:
    - `edited`: the target is the edited or selected declaration;
    - `none`;
    - `other`: another declaration, always with its `file`, `line` and `column`.
- **P2 · Physical key and coordinate transfer** (defined in T004).
  - A target's key is its declaration's file plus the offset of its name token in the interpretation's documents: views via `ViewIndex`, elements via the workspace declaration of the FQN, deployment nodes and instances via `DeploymentIndex`, global definitions via `GlobalsIndex`.
  - An unnamed element view has no name token: `ViewDeclaration.id` is undefined (`src/query/view-index.ts:148`), and `MovedDeclarations` carries `names` only.
    - Its key is its file plus the offset of the `view` keyword of its header.
    - Through edits and moves, the key is carried by the same `carry` as moved text (position and file both change). It is never derived from `occurrence`.
    - Unnamed views have no id, so they are never reference targets. This key identifies only a P5 graph vertex and the declaration the operation selected or moved.
  - A "before" key maps to an "after" key through the staged `CarryReferenceLocation` for edited files, and through `renderMovedDeclaration(...).carry` for text moved to another file.
  - An interpretation with no "before" for a reference (it reads only the destination, or the clause is new) is compared against:
    - the keys proven in the interpretations that do have a "before" (moved text);
    - the declaration the caller selected (new clause).
  - Two physical `app` declarations with one FQN have different keys.
- **P3 · Native generated set, build and join throw points, and the decision for one id** (defined in T012).
  - **Scope.** P3 replays the selected project as the 1.60.0 builder sees it (see the LikeC4 facts in Technical context). It relies on `isValid` being always true. The version is pinned; the T012 equivalence table fails on an upgrade that changes this.
  - **Document order.** The builder sorts a project's documents by `compareNaturalHierarchically('/')` (`@likec4/core/utils`) over their URI paths, so the order follows from the URIs each loader assigns. The two modes have different sources of order, and P3 mirrors each one:
    - **Flat** (T011's shared loader, `documentUri` in `src/validation/likec4-check.ts:64–66`): every `/`-separated segment of the loaded file name gets the prefix `_`. P3 sorts by `compareNaturalHierarchically('/')` over those `documentUri` paths.
    - **Bound** (`buildProjectWorkspace`, `src/validation/project-workspace.ts:46–55`): the first segment of each URI is `d` plus the file's index in `project.files`, padded to 12 digits. The path segments are hex-encoded behind it. That first segment decides the sort, so P3 takes the documents in `project.files` order.
  - **Parsed views V**, in document order and source order: the authored declarations of every type that have a body. An element view with `extends` must also have a parent name that resolves to an element view. A bodyless element view counts as a resolved parent. A name held only by a dynamic or deployment view does not resolve, because `ElementViewRef.view` is a `Reference<ElementView>` (`generated/ast.d.mts:577`). The extending view then fails `invariant(extendsView?.name)` (`ViewsParser.mjs:88`) and is dropped. An element view has `viewOf` when its `of` resolves.
    - A bodyless view of any type is not in V. Its id does not suppress `index` or `__<fqn>`, and its `of` does not suppress `__<fqn>`.
    - Duplicates, reserved words, an unresolved `of` and `viewChecks` errors do not remove a view from V.
    - The later `resolveRulesExtendedViews` drop (missing parent, cycle) removes authored views only. It runs after generation, so it does not change the generated set.
  - **Surviving elements E**, in builder order: the order of `keys(elements)` in `buildModelData`. Per document in document order, each element whose kind is declared (`toModelElement`) is taken in the document's parsed order. The list is then reordered by `sortParentsFirst` (`@likec4/core/utils`), and an element is dropped when its parent is not already kept. A repeated FQN keeps its first position.
  - **Generated set G**, in builder order:
    1. `index`, first, when no view in V has the id `index` and the project has documents.
    2. When `implicitViews` is `true`: let T be the ids of V plus `index` if generated. For each FQN in E, skip it if it is global or is the `viewOf` of an element view in V. Otherwise compute `__` plus the FQN with `.` replaced by `_`. If that id is in T, skip it; otherwise add it to G and to T.

    So with `a.b` and `a_b`, only the first in E order gets `__a_b`.
  - **Throw points.** In each of these states the selected project has no generated set:
    - **Colour.** For each document in order, the document's colours keep the first definition of each name whose literal `parseColorLiteral` renders. A name for which `in` already holds on a plain object counts as defined. Later documents overwrite earlier ones. A throw point holds when `computeColorValues` of `@likec4/core/styles` throws on an effective value. Every colour declaration is not checked separately.
    - **Join (bound mode).** The selected project imports from a provider project whose own parse does not hit a throw point. A throw point holds when an element the import requests (the FQN or a descendant, among the provider's surviving elements) has an applied `extend` whose metadata has a key that is a property of `Object.prototype`.
    - **Further throw points.** The T012 implementer audits `buildModelData`, `buildModel` and the join in 1.60.0 and adds each further reachable throw point as its own mirror, recorded in the module's JSDoc.

    Limit: an unmirrored throw point, and a throw while parsing one view other than the body and `extends` invariants, are not detected by P3. Each shows as a T012 equivalence mismatch, but only for states that table contains.
  - **Decision for the one id X a write names.** X has no authored declaration; P6 checks that first.
    - **Unprovable** when:
      - a throw point holds;
      - or an input to G or to a throw point cannot be recovered: unrecovered text whose `unmodelledInventory` hits X or the element's segments (`affectedNameHits`, classes `view` and element), or a relevant declaration (view, element, colour, `extend`, `import`, including in a provider of the join) in text the parser did not recover.
      
      A file with diagnostics that still parses goes through the projection.
    - **Generated** when X is in G.
    - **Not generated** otherwise.
- **P4 · Final views block** (defined in T009). The block a declaration ends up in follows the released folder-move rules:
  - an omitted `folder` keeps the current block;
  - a folder whose normalization (`viewsFolder`) equals the current block's keeps the current physical block;
  - otherwise, the first block of the file with that normalized folder;
  - otherwise, a new block without shared styles.
  
  For a cross-file move, the destination file is searched by the last two rules, and an omitted `folder` means the current block's effective folder.
- **P5 · Final `extends` cycle** (defined in T009). In each interpretation that reads the edited view's file, take the graph of element-view declarations (P2 keys):
  - the edited view's edge is its final `extends`;
  - every other edge is its written `extends`, resolved by P1.
  
  A cycle reachable from the edited view, including a direct self-extends, refuses on `extends` and names that project.
- **P6 · Selector modes** (defined in T003).
  - **Shape.** `checkViewSelector` refuses a non-string non-object, a wrong object shape, a non-string `file` or a non-positive-integer `occurrence`. The refusal is on `id`, `id.file` or `id.occurrence`. The check runs at each transport's earliest step:
    - SDK: the first statement of each selecting method, on the decoded value;
    - batch: the top of `validateMutation`, before `rejectUnknownFields`;
    - CLI: `--view-address` JSON decoding (invalid JSON is refused on `--view-address`), then the same `validateMutation` order;
    - CLI read `get-view`: before loading the workspace.
    
    Invalid JSON exists only in the CLI flag, and in an apply file that fails to parse as a whole (the released file error).
  - **Read mode** (`getView`, `listViews`). A string returns the first authored declaration with that id, or `null`. An address returns the addressed unnamed view, or `null`. There are no refusals besides shape, and no generated lookup.
  - **Write mode.**
    - A string resolves the authored named declarations, with the released duplicate refusal and the released read-only refusal.
    - An address miss refuses on `id.file` (file not loaded) or `id.occurrence` (out of range).
    - A string with zero authored declarations consults P3 (from T012): generated → `generated-view`; unprovable → `generated-views-unavailable`; otherwise the released "no such view".
    - Selection refusals are always on the selector field (`id`), whatever the operation's own refusal field is.

## Complexity Tracking

- **No new dependency.** Everything uses LikeC4 1.60.0 (`@likec4/core/styles` and `@likec4/core/utils` included), langium and commander, all already in the lockfile.
- **Per-interpretation binding (T004).** It adds one module, extends `planGeneration` to expose its `ViewIndex`, and builds per-interpretation unmodelled inventories. This is needed because a read-only shared file is read by several projects, and its references and their derived bindings must be checked in each of them (spec, Write permissions). An editable file is read by its owning interpretation only. The cost is bounded: only interpretations that read an edited, moved or affected file are built, as in the released staging.
- **Internal LikeC4 entry points (T011).** `unsafeSyncJoinedModelData` and the builder's project document selection are not in the `LikeC4ModelBuilder` d.ts. They are reached through a narrow local interface type, pinned to 1.60.0, and covered by an oracle test against the public `parseModel`. An upgrade that removes them fails this test instead of failing silently.
- **Two generated-view paths (T011 async, T012 sync).** Synchronous writes force the duplication. The T012 equivalence table contains it, with T011's joined data as the oracle.

## Decomposition by phase

The phases are listed in build order.
- **What each feature task ships.** The SDK, CLI and apply forwarding, its guide sections, coverage-matrix rows, JSDoc and `CHANGELOG.md` entry, all in the same change.
- **Tests.** A `[TEST]` task also delivers its unit tests (Stage 4 designs them). Its **Paths** list its test files from the "Where" column of `tests.md`.
- **Gates.** Per task, only `npm run build` and `npm run lint` run. A task closes on a passing build plus its `row → test` table. The numbers (executed, skipped, failed) come from the one full `progon likec4-mutator unit` run at the end of the wave, which also shows the released suites green.
- **Refusal fields.** They are the ones the spec names: the US-1 rename paragraph, US-5, and US-6 ("A refusal whose field is not named above is reported on `file`"). Tasks reference these and do not restate them differently.
- **Shared test files and their row owners:**
  - `tests/cli/cli-operation-commands.test.ts`: T007 (rename-view `CASES` / `REJECTIONS`), T008 (move-view), T013 (parity);
  - `tests/cli/cli-view-create.test.ts`: T005 and T006;
  - `tests/helpers/likec4-model.ts`: T011 supplies the joined-data oracle that T012 uses.

### Phase Setup

**T001 · Baseline of the unit suite.** `[TEST]`
- **Paths**: none changed.
- **Mechanism**: per TEST_GUIDELINES §4в, the baseline of failures is the last recorded `progon likec4-mutator unit` run of release 0.21.0 (`db4d6a7`). If none is recorded, run `progon likec4-mutator unit` once at `c209de3` before the first change. Record HEAD, the failing tests and the counts in the task comment.
- **Gate**: a baseline exists that names every pre-existing red test, so later suite runs classify new red tests unambiguously.

### Phase Foundational (BLOCKING)

**T002 · Machine-reason error contract and its single rendering.**
- **Paths**: `src/mutator/write-checks.ts`, `src/cli/encoding.ts`, `src/cli/program.ts`, `src/cli/read-commands.ts`, `src/index.ts`, `docs/guides/write-behavior.md`, `docs/guides/library.md`, `CHANGELOG.md`.
- **Errors**:
  - Add `ViewIdentityError` with the reasons listed in Key design decisions. It carries:
    - `incompatible?: { file, line, column, kind, text }[]`;
    - `conflicts?: { file, line, column, text, bindings: Binding[] }[]`, where `Binding` is `{ project, binding: 'edited' | 'none' }` or `{ project, binding: 'other', file, line, column }`. So `other` always carries coordinates.
  - Position rule of a `conflicts` item: the existing reference's position and text. For a clause the operation adds, it is the view header's position and the proposed clause text (`of <target>` / `extends <parent>`).
  - Add `GeneratedViewsUnavailableError` with `reason: 'generated-views-unavailable'` and no field.
  - Export both errors and their item types.
- **Rendering**: one function in `writeErrorDetail` renders a `ViewIdentityError` for every operation:
  - the detail, prefixed with `[<reason>]`;
  - one indented `<file>:<line>:<column> <kind> <text>` line per `incompatible` item;
  - one indented `<file>:<line>:<column> <text>` line per `conflicts` item, followed by one indented `[<project>] <binding>` line per binding.

  Apply (`program.ts`) and the operation commands already route through `writeErrorDetail`. Read commands print a caught `GeneratedViewsUnavailableError` as `Error: [generated-views-unavailable] <detail>` and exit 1.
- **Gate (class: the error contract within its own boundary)**:
  - The types compile in `tests/types`.
  - Released refusals (`AuthoredExtendError`, `ReferencedRemovalError`, plain `InvalidWriteError`) render unchanged. The full unit run at the end of the wave shows the released CLI and apply suites green.
  - The rendering of each reason is observed through real operations in T007, T010, T011, T012 and T013.

**T003 · View selector (P6), unnamed addresses and address-aware reads.** `[TEST]`
- **Paths**:
  - Source: `src/query/view-index.ts`, `src/query/types.ts`, `src/query/view-query.ts`, `src/mutator/view-address.ts`, `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/encoding.ts`, `src/cli/operation-commands.ts`, `src/cli/read-commands.ts`, `src/index.ts`.
  - In `src/mutator/mutator.ts`: `getView`, and every `namedView` / `dynamicView` call site: `updateView`, `removeView`, the five rule operations, `addViewFlow*`, `updateViewFlow*`, `removeViewFlowPart`, `addViewStep`, `updateViewStep`, `moveViewStep`, `removeViewStep`, `addViewParallel`.
  - Tests: `tests/types/*`, `tests/query/views-read.test.ts`, `tests/mutator/view-address.test.ts`, `tests/cli/cli-view-address.test.ts`, `tests/cli/cli-read-commands.test.ts`.
  - Docs: `docs/guides/views.md`, `docs/guides/view-rules.md`, `docs/guides/dynamic-view-steps.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/library.md`, `docs/likec4-coverage.md` (`ElementView` › unnamed row), `CHANGELOG.md`.
- **Types and index**:
  - New types `ViewAddress { file, occurrence }` and `ViewSelector = string | ViewAddress`.
  - `ViewDeclaration` gains `occurrence` for unnamed element views, numbered per file in source order at index build.
  - `ViewInfo.address` is reported only for unnamed views (`buildViewInfo`). The address file is the loaded name.
- **Resolution**:
  - `selectView` implements the read and write modes of P6. The P3 lookup of the write mode is a hook that stays inert until T012.
  - The file is resolved with `workspace.fileKey`.
  - Step, flow and parallel operations refuse a resolved non-dynamic view on `id`, with the released message form.
- **Transport**:
  - The `viewSelector` FieldKind covers `id` of every selecting operation and is typed in `KindsFor`.
  - CLI decoding takes `--id` (literal) or `--view-address` (JSON). Both together, or neither, is refused on `--id`.
  - `rejectionText` maps to `--view-address`, `--view-address.file` and `--view-address.occurrence` when the address flag was given.
  - `normalizeWriteFileSelectors` canonicalizes `id.file`.
  - `get-view` accepts `--view-address` through the same decoding and flag mapping.
  - Text output: `list-views` prints `<file> #<occurrence>` instead of `<unnamed>`; `get-view` prints an `Address` line `<file> #<occurrence>`; `list-views-blocks` is unchanged.
- **Gate (class: every operation that selects one existing view, × SDK / batch / CLI)**:
  - An addressed unnamed element view is selected by get, update, remove and each rule operation. Step, flow and parallel operations refuse it on `id`.
  - Malformed selectors are refused on the same part in each transport, before any other error. A wrong object shape and occurrence 0 are checked in SDK, batch and CLI. Invalid JSON is checked in the CLI only. A malformed selector together with an unknown field is refused on the selector.
  - An unloaded file or an out-of-range occurrence refuses a write on its part. The read returns `null` (the CLI exits 1).
  - `getView` keeps the released results: the first match on a duplicate id, and `null` for a string miss.
  - A batch step after a removal or folder change of an unnamed view resolves in the new numbering.
  - Every published description of the view selector is updated in this change: `views.md`, `view-rules.md`, `dynamic-view-steps.md`, `cli.md`, `batch-mutations.md`, `library.md`.
  - The full unit run at the end of the wave shows the released view suites green.

**T004 · Per-interpretation binding proof (P1, P2).**
- **Paths**:
  - `src/mutator/view-bindings.ts` (new).
  - `src/mutator/mutator.ts`:
    - `planGeneration` returns its `ViewIndex`;
    - a `VerifyProjectEdit` adapter for view operations collects the proofs of every interpretation before publication;
    - the flat-mode `'default'` interpretation path of `applyEditGroups`.
  - `src/query/reference-catalogue.ts`: physical keys for view, element, deployment and global targets.
  - `src/query/reference-snapshot.ts`: pairing options take P2 keys and the set of rewritten locations.
  - `src/query/unmodelled.ts`: no change in behavior; used per interpretation.
- **Mechanism** (the planned API surface of the module, named here, not written):
  - `affectedInterpretations(files)`: the flat `'default'`, or each project of `projectInventory` that reads any of the files, provider projects included.
  - `proveBinding(entry, interpretation, edited)`: P1 with P2 keys.
  - `carryKey(key, carry, movedCarry)`: P2, including the header-keyword key of an unnamed element view.
  - `requireBindingRule(before, after, rewritten, edited)`: the three-row Binding rule table over proven results, including "linked to one, would become ambiguous".
  - `rejectUnprovable(interpretation, names, field)`: the unprovable branch of P1. It uses `unmodelledInventory(documents, viewIndex)` per interpretation and `affectedNameHits` for the given names (old and new ids).
  - `rejectDivergentBindings(field)`: `ViewIdentityError('interpretation-conflict')`, with `conflicts` items as defined in T002.
  - `rejectDeclaredViewId(id, files, field)`: refuses when an authored declaration with that id exists in any interpretation that reads those files. It counts authored declarations only; a generated-only id is not a collision.
  - `requireVisibleIn(sourceFile, destinationFile)`: every interpretation that reads the source also reads the destination.
- **Gate (class: the binding module within its own boundary)**:
  - The named functions exist with these signatures.
  - `npm run build` passes.
  - The full unit run at the end of the wave shows the released write suites (`views-*`, `cli-project-*`, `project-view-references`) green.
  - The per-interpretation decision classes are gated by T007, T008, T009 and T010.
  - The unnamed-view key is observed through rows R037 (moved unnamed view), R041 (P5 vertex) and R077.

### Phase — US-2 — unnamed creation

**T005 · Explicit unnamed element view creation with an address result.** `[TEST]`
- **Paths**:
  - `src/mutator/mutator.ts`: `addView` overloads. Named creation returns `void`; `id: null` returns `{ address }`.
  - `src/mutator/view-ops.ts`.
  - `src/mutator/codegen.ts`: the internal view generator emits no name; the public `generateView` signature and output are unchanged.
  - `src/mutations-file.ts`: `addView.id` as `unnamedViewId`.
  - `src/cli/encoding.ts`: `--unnamed`.
  - `src/operations/run-operation.ts`: result `{ address }`; text line `address: <file> #<occurrence>`.
  - `src/cli/operation-commands.ts`: the `--json` envelope carries the SDK result; named creation keeps `result: null`.
  - Tests: `tests/types/*`, `tests/mutator/views-add-unnamed.test.ts`, `tests/cli/cli-view-create.test.ts` (shared with T006).
  - Docs: `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/library.md`, `docs/likec4-coverage.md` (`ElementView` › unnamed), `CHANGELOG.md`.
- **Mechanism**:
  - Unnamed creation uses the same placement, folder and `of` / `extends` checks as named creation.
  - SDK and batch: an omitted `id` is refused on `id`. `id: null` with type `dynamic` or `deployment` is refused on `id`.
  - CLI: `--unnamed` together with `--id`, and neither flag, are refused on `id`.
  - The address is read back from the rebuilt `ViewIndex` by the inserted declaration's offset.
- **Gate (class: unnamed creation through the inputs each transport has)**:
  - With and without `of` or `extends`, the view is written and reread with `id: null` and the reported address.
  - The address appears in the SDK result, CLI JSON, CLI text and apply text.
  - Named creation output is unchanged.
  - An omitted id and an unnamed dynamic or deployment request are refused in SDK, batch and CLI.
  - The `--unnamed` / `--id` conflict is refused in the CLI.
  - `generateView` output for released inputs is byte-identical.

### Phase — US-3 — creation fields

**T006 · `tags`, `links`, `variant` at creation.** `[TEST]`
- **Paths**:
  - `src/mutator/mutator.ts` (`addView`).
  - `src/mutator/codegen.ts`: internal body generation puts tags first, then properties, as `updateViewEdits` places them.
  - `src/mutations-file.ts`: `addView` gets `tags` (tagList), `links` (json) and `variant` (str).
  - `src/operations/run-operation.ts`.
  - Tests: `tests/mutator/views-add-fields.test.ts`, `tests/cli/cli-view-create.test.ts` (shared with T005).
  - Docs: `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`.
- **Mechanism**:
  - Reuse `checkTags`, `checkLinks` and the variant domain check of `updateView`.
  - All fields are checked before the edit.
  - `variant` on a non-dynamic type is refused on `variant`.
- **Gate (class: each creation field × valid/invalid × transport)**:
  - Tags, links and a dynamic variant are written and reread equal to the input.
  - An undeclared tag, an invalid URL and a non-dynamic variant are refused, with nothing written.
  - Creation without these fields writes the released text.

### Phase — US-1 — rename

**T007 · `renameView` with reference rewriting across interpretations.** `[TEST]`
- **Paths**:
  - `src/mutator/mutator.ts`: `renameView(id, newId)` returning `{ changedFiles }`.
  - `src/mutator/view-bindings.ts`.
  - `src/mutations-file.ts`: `renameView: { id: reqStr, newId: reqStr }`.
  - `src/operations/run-operation.ts`.
  - `src/cli/operation-commands.ts`: generated `rename-view --id --new-id`.
  - `src/index.ts`.
  - Tests: `tests/mutator/views-rename.test.ts`, `tests/mutator/project-view-rename.test.ts`, `tests/cli/cli-view-rename.test.ts`, `tests/cli/cli-operation-commands.test.ts` (rename-view `CASES` / `REJECTIONS`).
  - Docs: `docs/guides/views.md`, `docs/guides/write-behavior.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/library.md`, `docs/likec4-coverage.md` (rows `ElementView`, `DynamicView`, `DeploymentView`, `ViewRef`, `ElementViewRef`), `CHANGELOG.md`.
- **Refusal fields**: as US-1 states. Rename refusals are on `newId`. Selection (P6 write mode with a string id) is on `id`.
- **Mechanism**:
  - **Pre-checks**:
    - `checkViewId(newId, 'newId')`. Renaming to the same id is a no-op.
    - `rejectDeclaredViewId` over the interpretations that read the view's file and every file that holds a rewritten reference. A generated-only `newId` (`index`, `__<fqn>`) is accepted; the generated view disappears natively once the renamed declaration survives parsing.
    - `rejectUnprovable` with the names `{ id, newId }` in every affected interpretation.
  - **Candidates** are the physical `ViewRef` / `ElementViewRef` / `DynamicViewRef` occurrences with text `id` in all loaded files, covering every role in US-1.
  - **Per-occurrence outcome.** Each occurrence gets its P1 binding in every interpretation that reads its file. The outcome follows US-1:
    - rewrite iff at least one interpretation proves `edited`, the others prove `edited` or `none`, and after the new text each `none` stays `none` or becomes `edited`;
    - otherwise the occurrence stays, or the rename refuses: `interpretation-conflict`, or required rewrites in read-only sources, imports or unrecovered text.
  - **Expected after-state.** W is the set of physical occurrences actually rewritten. For each record:
    - the text is the new text iff its carried location is in W, and the old text otherwise;
    - the target is the renamed declaration's P2 key carried through the name-token edit, for `edited`;
    - for `none`, the target is `none` or that key;
    - for `other`, the target is the unchanged carried key.
  - **Reuse.** Only the pairing mechanics of `renameGlobal` are reused (the `expectedPrefix` / `expectedTarget` hooks). Its rule of choosing the new text by the old target key is not, because that rule expects the old spelling at a rewritten `none` occurrence.
  - Manual layout snapshots are untouched. The guide states that a snapshot keyed by the old id no longer applies.
- **Gate (class: every reference role × P1 outcome, per interpretation)**: SC-001 in full.
  - Element, dynamic and deployment renames rewrite every role and keep unrelated references with the same text.
  - A rename succeeds while a read-only shared file, read by several projects, holds references with the same text that link to other declarations or to nothing in each of them. Those references keep their text and targets.
  - A reference that is `none` in every interpretation keeps its text.
  - A reference in a read-only shared file is never rewritten:
    - one that links to the renamed view in every project that reads it, and so would need rewriting, refuses as a read-only reference;
    - one that links to the renamed view in one project and to another declaration in another refuses with `interpretation-conflict`, with `bindings` `edited` / `other` and the `other` coordinates.
  - A reference with two matching declarations in an affected interpretation is unprovable and refuses before any bindings are formed.
  - Unrecovered text in an affected interpretation that names the old or the new id refuses.
  - Each refusal leaves every file unchanged and is reported on the fields named above. The cases: a new id taken by an authored view in the renamed view's project, a read-only reference, a reference that would become ambiguous, and the `interpretation-conflict` case above.
  - Reasons, items and their rendering are checked in all three transports.
  - The native reference oracle `linkedViewReferences` agrees after the write.

### Phase — US-6 — cross-file move

**T008 · `moveView` between editable files of one project.** `[TEST]` Requires planning: the composite source/destination staging.
- **Paths**:
  - `src/mutator/mutator.ts`: `moveView(selector, { file, folder? })` returning `{ changedFiles, address? }`.
  - `src/mutator/view-ops.ts`: destination block by P4.
  - `src/mutator/rename-ops.ts`: reuse `declarationText` with the released same-line rule, `renderMovedDeclaration` and its `carry`, and `relativeValues`.
  - `src/mutator/view-bindings.ts`.
  - `src/mutations-file.ts`: `moveView: { id: viewSelector, file: reqStr, folder: nullStr }`, CLI `--unset-folder`.
  - `src/operations/run-operation.ts`: `address:` line for unnamed views.
  - `src/cli/encoding.ts`.
  - Tests: `tests/mutator/views-move-file.test.ts`, `tests/mutator/project-view-move.test.ts`, `tests/cli/cli-view-move.test.ts`, `tests/cli/cli-operation-commands.test.ts` (move-view `CASES` / `REJECTIONS`).
  - Docs: `docs/guides/views.md`, `docs/guides/write-behavior.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md` (`ModelViews` › `folder`, `ElementView`, `DynamicView`, `DeploymentView`), `CHANGELOG.md`.
- **Refusal fields**: as US-6 states. The source is refused on the selector, `folder` problems on `folder`, and every refusal whose field US-6 does not name on `file`.
- **Check order before edits**:
  1. The selector, in P6 write mode. A source that is read-only or unrecovered is refused on the selector (INV-4).
  2. `file`: not loaded, read-only, or the current file.
  3. `checkViewsFolder`, then the destination block by P4.
  4. `./` or `../` values (`relativeValues`) in `icon` or `link`.
  5. `requireVisibleIn` for each interpretation that reads the source.
  6. `rejectDeclaredViewId` in the destination's interpretations.
  7. Defensive check, on the code path shared with P2. If an interpretation reads only the destination, every reference in the moved text, `of` and `extends` included, must be P1-proven there to the key proven in the source's interpretation, carried by the move `carry`. Otherwise the move refuses with `interpretation-conflict`. Under the released write permissions (spec, Write permissions) this cannot happen: source and destination are editable files of one project, read by that project only. It is not planned work and not tested.
- **Staging**:
  - The cut and the insert go into one `applyEditGroups` call.
  - The `VerifyProjectEdit` adapter assembles the proofs of all source and destination interpretations before publication and applies `requireBindingRule`.
  - A moved unnamed view is identified by its P2 header-keyword key, carried by the move `carry`; its reported address is reread from the rebuilt `ViewIndex` (rows R037, R077).
  - References that lose resolution from the destination, missing imports included, refuse.
  - Dangling references may start linking to the moved view only.
  - The source block stays.
- **Documentation**: the drill-down rule as US-6 states it, and that written references keep their targets.
- **Gate (class: placement rules × refusal causes × interpretations × selector forms)**: SC-006 in full, including:
  - a named and an unnamed view, each on its own lines and sharing a line;
  - folder normalization and the choice of the first block;
  - every listed refusal on its spec field;
  - references to the moved view from a read-only shared file, read by several projects, keep their targets in the moved view's project, and the file is not changed;
  - a view declared in a read-only shared file refuses on the selector (INV-4);
  - moving with `/` and alias paths;
  - the drill-down example checked against the native `computedViews` oracle, with explicit `navigateTo` kept;
  - a moved unnamed view reporting its new address in every transport;
  - numbering in both files shifting for a later batch step;
  - P6 write-mode selection by address in every transport:
    - occurrence 2, in a file with two unnamed views and one named view, moves the second unnamed view;
    - a malformed selector is refused before any `file` or `folder` error;
    - an unloaded `id.file` and an out-of-range `id.occurrence` are refused on their parts.

### Phase — US-5 — patch evaluation and `of` / `extends`

**T009 · Final-declaration patch evaluation; set, replace and clear `target` and `extends`.** `[TEST]`
- **Paths**:
  - `src/mutator/view-patch.ts` (new): final type, clauses, P4 block, field applicability per US-5 Patch evaluation, and the P5 cycle check.
  - `src/mutator/view-ops.ts`: `updateViewEdits` header clause edits; P4 shared with the released folder move.
  - `src/mutator/mutator.ts`: `updateView(selector, patch)` in P6 write mode.
  - `src/mutator/view-bindings.ts`.
  - `src/query/view-resolver.ts`: chain traversal in both directions for body scopes, reusing `frame`; `extendsChain` for descendants.
  - `src/mutations-file.ts`: `updateView` gets `target` and `extends` as `nullStr`, with CLI `--unset-target` and `--unset-extends`.
  - `src/operations/run-operation.ts`.
  - Tests: `tests/mutator/views-update-clauses.test.ts`, `tests/mutator/project-view-clauses.test.ts`, `tests/cli/cli-view-update-clauses.test.ts`.
  - Docs: `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md` (`ElementView` › `of`, `ElementView` › `extends`, `ElementViewRef`), `CHANGELOG.md`.
- **Patch rules**:
  - A value for a clause the final type lacks is refused on that field, never dropped. This extends the released `variant` check from the source type to the final type.
  - `null` removes a written clause, even when the final type lacks it. It is refused on the field when neither the source type nor the final type allows the clause.
  - The released `variant` refusal is unchanged for non-conversion patches.
- **New clauses**:
  - A patch that would leave both clauses is refused on the field US-5 names: the clause field the patch sets, or `target` when it sets both.
  - A new `target` must resolve to an element.
  - A new `extends` must be declared once, as an element view with a body. These are the checks of `extendsParent` other than its cycle walk.
  - P5 runs in every interpretation that reads the file.
  - Each such interpretation must P1-prove the new clause to the P2 key of the declaration the caller selected. Otherwise it refuses with `interpretation-conflict` on the field, with `none` / `other`, at the header-plus-proposed-text position defined in T002.
- **References**: explicit references of the view, of every direct or transitive child, and of the inherited scopes follow `requireBindingRule`, with scopes from `frame`. Wildcard anchors keep their target; a bare `*` follows the new scope.
- **Gate (class: clause transitions × chain depth × interpretations)**: SC-005 in full, plus:
  - both-clause patches refused on the US-5 field, including the set-both case refused on `target`;
  - a direct self-extends (`updateView('v', { extends: 'v' })`) refused on `extends`, naming the project;
  - a new `extends` that closes a cycle through a view declared in a read-only shared file, refused on `extends`, naming the project;
  - an update of a view declared in a read-only shared file, refused on the selector (INV-4);
  - a changed explicit reference in a child declared in a read-only shared file, refused;
  - the Patch-evaluation examples of SC-004 that do not convert (`variant: null` on a non-dynamic view refuses as released).

  Native `parsedViews` agrees on `viewOf` / `extends` after each accepted write.

### Phase — US-4 — type conversion

**T010 · Strict conversion between the three view types.** `[TEST]` Requires planning: assembling the incompatibility inventory per target grammar.
- **Paths**:
  - `src/mutator/view-patch.ts`.
  - `src/mutator/view-ops.ts`: header keyword edit (`view`, `dynamic view`, `deployment view`).
  - `src/mutator/write-checks.ts`: re-check the written rules and items under the target container with `checkViewRule` / `checkRuleSpec` and `viewContainer`, including what LikeC4 drops or ignores.
  - `src/mutator/step-ops.ts`: steps outside the dynamic grammar.
  - `src/mutator/view-bindings.ts`, `src/mutator/mutator.ts`.
  - `src/mutations-file.ts`: `updateView.type` (str).
  - `src/operations/run-operation.ts`.
  - Tests: `tests/mutator/views-convert.test.ts`, `tests/mutator/project-view-convert.test.ts`, `tests/cli/cli-view-convert.test.ts`.
  - Docs: `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md` (`ElementView`, `DynamicView`, `DeploymentView`, `ViewRef`), `CHANGELOG.md`.
- **Mechanism**: collect every incompatible item of the final declaration, with its position, before the write:
  - `property` / `rule` / `step`, including `global predicate`;
  - `clause`;
  - `shared-style`: the styles of the P4 block, only when the conversion crosses the deployment boundary, positioned at the style in that block;
  - `reference`: the Binding rule under the target type;
  - `incoming-reference`: `extends` needs an element view; the `stepNavigateTo` / `relationWithNavigateTo` / `relationshipNavigateTo` / `deploymentRelationshipNavigateTo` roles need a dynamic view;
  - `unnamed`, with field `id`.

  Then throw `ViewIdentityError('incompatible-conversion')`, with the field rule of the Machine reasons row. A `type` equal to the current type is a no-op for that field.
- **Gate (class: six directions × each incompatibility kind)**: SC-004 in full, plus:
  - a view in the second of two `views 'Ops'` blocks, where the first block is styled and the second is not: `{ type: 'deployment', folder: 'Ops' }` keeps the second block and succeeds;
  - the same patch for a view in the first block is refused with a `shared-style` item at the first block's style.

  Compatible content converts and rereads unchanged in all six directions, agreeing with native `parsedViews`. Each listed refusal carries the complete `incompatible` list and the specified field, with its rendering, in every transport, and leaves the files unchanged.

### Phase — US-7 — generated views

**T011 · Asynchronous generated-view reads.** `[TEST]`
- **Paths**:
  - `src/validation/likec4-check.ts`: extract the flat loading of `runCheck` into a shared loader (`documentUri`, `LangiumDocumentFactory.fromString`, `addDocument`, `DocumentBuilder.build` with validation).
  - `src/validation/generated-views-read.ts` (new).
  - `src/mutator/mutator.ts`: `listComputedViews()`, `getComputedView(id)`.
  - `src/query/types.ts`: `ComputedViewInfo { id, type, title, provenance }`.
  - `src/cli/read-commands.ts`: async entries are awaited; `list-computed-views` and `get-computed-view --id`; `--project` works as for other reads; `null` exits 1.
  - `src/index.ts`.
  - Tests: `tests/query/computed-views-read.test.ts`, `tests/cli/cli-computed-views.test.ts`, `tests/helpers/likec4-model.ts`. The helper adds the joined-data oracle: the views without `docUri` of `unsafeSyncJoinedModelData` in joined order, `null` with documents, and the join throw. T012's equivalence table consumes it.
  - Docs: `docs/guides/views.md`, `docs/guides/library.md`, `docs/guides/cli.md`, `docs/likec4-coverage.md` (Outside the grammar), `CHANGELOG.md`.
- **Mechanism**:
  - **Snapshot.** The sources are copied before the first `await`, and the work runs under `withConsoleDiscarded`.
  - **Flat mode.** The shared loader builds the snapshot on `initializeValidationServices` and reads project `'default'` (`ProjectsManager.DefaultProjectId`). `initializeValidationServices` alone creates services and an empty workspace and sees no sources.
  - **Bound mode.** `buildProjectWorkspace` and the id it registered for the bound project (`ids`).
  - **Read.** After the build, the project's document count is LikeC4's own: the builder's project document selection that `unsafeSyncParseModelData` uses. Then `unsafeSyncJoinedModelData(projectId)` is read through a narrow local interface.
  - **Result.** Zero documents give an empty list. Views without `docUri` are kept in joined order, with the joined title. Provenance is `implicit` with `viewOf`, or `generated-index`.
  - **One error path.** Any throw during preparation (service creation, project registration), build or join, and a `null` result with documents, all throw `GeneratedViewsUnavailableError` carrying the cause's message.
- **Gate (class: generation rules × project settings × failure)**: SC-007 for the reads:
  - `implicitViews: true` lists the implicit views and `index` in joined order, with provenance and joined titles. The default setting and flat mode list only `index`.
  - The suppression and skip cases hold, as do the three bodyless / `extends` cases of `index`.
  - Authored views never appear.
  - The result of `listComputedViews` and of `getComputedView` reflects the sources at call start, even when an edit comes before the call resolves.
  - A bound project with no files lists nothing.
  - Failure states. Both reads throw `GeneratedViewsUnavailableError` (CLI `Error: [generated-views-unavailable] …`, exit 1) in two states:
    - the invalid custom colour (`color broken #1` followed by 100 zeros), where the build throws;
    - the join throw: in bound mode, a provider project's `extend` with the metadata key `toString` reaches an element the selected project imports.
    
    In a control fixture where that element is not imported, the reads succeed.
  - Oracle: equal to the public `parseModel` views without `docUri` on successful builds.

**T012 · Synchronous `generated-view` and `generated-views-unavailable` refusals of writes (P3).** `[TEST]`
- **Paths**:
  - `src/query/generated-views.ts` (new): P3 document and element order, parsed views, generated set, and the colour, join and audited throw-point mirrors, using `@likec4/core/styles` and `@likec4/core/utils`.
  - `src/mutator/view-address.ts`: activates the P6 write-mode hook.
  - `src/mutator/mutator.ts`: the project config `implicitViews` comes from the bound project and defaults to `false` in flat mode; per-interpretation `unmodelledInventory` for the unprovable branch.
  - Tests: `tests/mutator/generated-view-writes.test.ts`, `tests/query/generated-views-equivalence.test.ts`, `tests/cli/cli-generated-view-writes.test.ts`.
  - Docs: `docs/guides/views.md`, `docs/guides/write-behavior.md`, `CHANGELOG.md`.
- **Mechanism**: implement P3. The implementer audits the 1.60.0 throw points of `buildModelData`, `buildModel` and the import join, and records each mirrored one in the module's JSDoc. The colour throw and the join throw are the known reachable ones. The R072 equivalence table gains two cases (the test-plan owner adds the rows):
  - `index extends <name>`, where `<name>` is declared only as a dynamic view: the authored `index` is dropped at parse time, so the generated `index` stays in the native set, and a write by `index` selects the authored declaration;
  - a bound project with several documents defining one custom colour, whose effective value depends on `project.files` order.
- **Outcomes**:
  - `generated-view` on the selector field when P3 decides X is generated;
  - `generated-views-unavailable` when P3 decides X is unprovable;
  - the released "no such view" otherwise.
  
  Reads never consult P3.
- **Gate (class: every write-mode operation × generated-only id; P3 ≡ native joined data)**:
  - **Refusals.**
    - A write by a generated-only id refuses with `generated-view`, with its rendering, in every write-mode operation and every transport. The operations are update, remove, rename, move, rule, step, flow and parallel.
    - `getView` on that id returns `null`.
    - A native `view_…` id is "no such view".
    - An authored declaration with that id, bodyless included, is selected.
  - **Creation and removal of `index`.** After a full authored `index` is created, the generated `index` is gone. After the authored `index` is removed, the generated one returns.
  - **Rename into a generated id.** Renaming a view that has a body into a generated-only id (`index`, and `__<fqn>` with `implicitViews: true`) succeeds. Afterwards `getView` returns the authored view and `listComputedViews` no longer lists that id.
  - **Equivalence table.** Every expected value comes from the native set: the views without `docUri` of the joined data from T011's helper, for the same sources. `parsedViews` is not the oracle here. For each fixture:
    - each candidate id with no authored declaration is classified by P3, and the classification is compared with membership in the native set (both the positive and the negative ids are listed explicitly);
    - for candidate ids that do have an authored declaration (bodyless, or dropped by `extends`), a separate assertion on the same fixture checks that writes and `getView` select the authored declaration, whatever the native set holds.
  - **Fixtures**:
    - a duplicated scoped view (`view detail of app` declared twice) with `implicitViews: true`: both are parsed with `viewOf`, so `__app` is not generated;
    - a view whose `of` does not resolve: it has no `viewOf` and does not suppress the implicit view;
    - an element with an undeclared kind, which gets no implicit view;
    - bodyless `index` cases: the bodyless authored `index` and `index extends missing` leave the generated `index` in the native set. `index extends parent` with a bodyless `parent` leaves no `index`. In all three, authored reads and writes by `index` select the declaration;
    - bodyless `dynamic view index`, bodyless `deployment view index` and bodyless `dynamic view __app`: generated `index` and `__app` stay in the native set, and the authored declarations are selected. A bodyless `view … of app` does not suppress `__app`;
    - an implicit-id collision (`a.b` and `a_b`) with `implicitViews: true`: `__a_b` belongs to the first element in builder order, with that provenance;
    - nested FQNs encoded as `__a_b_c`;
    - a file with a semantic error and a recovered syntax error elsewhere: read and classification name the same set;
    - the invalid custom colour in an earlier document, overridden by a valid one in a later document: reads succeed, and a write by a missing id is the plain "no such view";
    - the invalid custom colour as the effective value: the native read fails, and a write by `index` refuses with `generated-views-unavailable`;
    - the join throw state of T011: the native read fails, and a write by a generated-only id refuses with `generated-views-unavailable`. In the control fixture without the import, it is classified as generated.

### Phase Polish

**T013 · Batch publication and cross-transport parity of the new surfaces.** `[TEST]`
- **Paths**: `tests/cli/cli-apply-publication.test.ts`, `tests/cli/cli-apply-views.test.ts`, `tests/cli/cli-operation-commands.test.ts` (parity rows).
- **Mechanism**:
  - One batch mixes an unnamed creation, a rename, a move, a conversion and a late refusal, with addresses resolved after earlier steps.
  - A table-driven parity check covers every new field and operation, and every reason (`generated-view`, `generated-views-unavailable`, `incompatible-conversion`, `interpretation-conflict`) as produced by real operations. It compares the SDK, apply and the operation command: same accepted values, same field paths, reasons and item lines, same results.
- **Gate (class: INV-1, INV-2, INV-6 over the new contract)**:
  - A late batch refusal leaves all files untouched and prints no success line.
  - Each new surface and reason is equal across the transports that carry it (SC-008).

**T014 · Documentation consistency, README summaries, coverage matrix and changelog consolidation.**
- **Paths**:
  - `README.md`: the views summary (line 96), the validation line on computed views (line 106) and the boundary line (line 117).
  - Guides: `docs/guides/views.md`, `docs/guides/view-rules.md`, `docs/guides/dynamic-view-steps.md`, `docs/guides/write-behavior.md`, `docs/guides/library.md`, `docs/guides/batch-mutations.md`, `docs/guides/cli.md`.
  - `docs/likec4-coverage.md`.
  - `CHANGELOG.md`: under `[Unreleased]`, one entry per source task, with lc4m-15.57…lc4m-15.62, lc4m-15.77 and the subtask ids.
- **Mechanism**: after all surfaces are merged, cross-read the docs and remove every statement the release made false. Examples: "views are never renamed", "moving a view to another file is not supported", "cannot be changed or removed", "not addressable by writes", "separate query for computed views remains pending". Add cross-links between the guides.
- **Gate (class: every public statement about view identity)**:
  - `npm run lint` passes, including the grammar coverage check.
  - No guide or README statement contradicts a shipped behavior.
  - Each new SDK method, batch operation, CLI command and flag appears in `library.md`, `batch-mutations.md` and `cli.md`.

**T015 · Final verification: full unit suite and mutation.** `[TEST]`
- **Paths**: `.progon/accepted/likec4-mutator.json`, only if mutants are accepted.
- **Mechanism**:
  - Run `progon likec4-mutator unit` once on the final HEAD and compare with the `[набор] likec4-mutator · база` record in the head task.
  - Then run the mutation command from the project's `## Тестирование` section. Check its scope against the fork point.
  - Triage each survivor: strengthen an existing test, or accept it with a reason specific to that mutant.
- **Gate (class: test-suite sensitivity over the whole diff)**:
  - No new red test against the baseline.
  - The mutation run measured its planned mutants.
  - Every survivor has a verdict.

## Streams and groups

| Stream | Repository (exactly one) | Group | Tasks in order | Group rationale |
| --- | --- | --- | --- | --- |
| `likec4-mutator` | `likec4-mutator` | G1 · Contracts and selection | T001, T002, T003, T004 | The shared contracts every later task consumes: the error and rendering contract, the selector modes and the binding proof. The baseline belongs here because it must precede the first change. |
| `likec4-mutator` | `likec4-mutator` | G2 · Creation | T005, T006 | One mechanism (`addView` and its generator) and one transport field (`id` / `--unnamed`), plus three creation fields. |
| `likec4-mutator` | `likec4-mutator` | G3 · Cross-file identity | T007, T008 | Multi-file rewriting and declaration transfer under the binding proof, and id collisions across interpretations. |
| `likec4-mutator` | `likec4-mutator` | G4 · Declaration update | T009, T010 | One final-declaration patch evaluation (P4, P5) feeds both clause changes and conversion. |
| `likec4-mutator` | `likec4-mutator` | G5 · Generated views | T011, T012 | One subject, generated views. The native joined data of the async read is the oracle for P3. |
| `likec4-mutator` | `likec4-mutator` | G6 · Closure | T013, T014, T015 | Cross-cutting verification and documentation that need every surface in place. |

One executor owns the single stream. Groups and tasks run strictly in table order, and no tasks of this stream run in parallel.

## Dependencies and build order

- T001 → T002 → T003 → T004. These are the foundations. G2–G5 each depend only on the foundations they consume, as the per-task edges below list.
- T005 ← T003 (selector and address), T002. T006 ← T005 (same `addView` path).
- T007 ← T003, T004, T002. T008 ← T003, T004, T002. T008 takes no mechanism from T007.
- T009 ← T003, T004. T010 ← T009 (patch evaluation, P4, P5), T004.
- T011 ← T002. T012 ← T003 (the write-mode hook), T007 and T008 (rename and move under the refusal), T011 (oracle helper and reads).
- T013 ← T005–T012. T014 ← T005–T012. T015 ← T013, T014.
- Each group depends from outside only on the foundations (G1) and contracts. There are no cycles.
- The group order of the Streams table is the dispatcher's order for the single executor. The dispatcher forms waves in table order. The table order adds no dependency edges.

## Delivery strategy — MVP-first, STOP & VALIDATE points

- **MVP = G1 + G2.** Unnamed views can be read and addressed by every selecting write, and created explicitly. Creation takes tags, links and variant.
  - **STOP & VALIDATE**: the full unit run at the end of the wave covers the view read and write suites and the CLI view tests; `npm run build` and `npm run lint`; the released view suites stay green.
- **After G3, STOP & VALIDATE**: a workspace where a read-only shared file is read by two projects; rename exercises `edited` / `none` / `other` and an unprovable reference, and move keeps the shared references' targets, checked against the native reference oracle.
- **After G4, STOP & VALIDATE**: conversion in all six directions against native `parsedViews`, a self-extends refused, and a `grandchild` chain change refused.
- **After G5, STOP & VALIDATE**: the P3 equivalence table against the joined data is green, including the cases of the bodyless view types, the implicit-id collision, the colour override and invalid colour, and the join throw.
- **Final (G6)**: the full unit suite against the baseline, then the mutation command from `## Тестирование`.

## Risks and rollback

- Rewiring about 15 view sites to `selectView` can change released field paths or read results. T003's gate keeps every released view suite green before anything else builds on it.
- Per-interpretation proofs and inventories multiply the staging work in bound workspaces. Only interpretations that read affected files are built, as in the released staging.
- Three things are pinned to 1.60.0: the internal LikeC4 entry points of T011, the premise that `isValid` is always true, and the builder order replayed by P3. The T011 oracle test and the T012 equivalence table fail on an upgrade that changes them.
- Rollback: the work is source edits only, with no data or migration. Revert the group commits in reverse order. Each group's surface is additive behind new operations and fields, except the T003 selector rewiring, which reverts as one commit.

## Known residuals

| Item | Class | Where handed over |
| --- | --- | --- |
| **ОСТ-2-1**: the spec edits made after round 3 were not re-reviewed by a spec critic. Plan critique checked them against the code: the spec passages hold, and the places where the plan did not yet build them precisely are now P1–P6 and the T002–T012 gates. Mapping:<br>• rename outcome of a reference → T007<br>• final-block shared styles → P4, T010<br>• refused clause values → T009<br>• per-interpretation cycles → P5, T009<br>• destination-only projects in a move → P2, T008<br>• binding representation and refusal output format → T002, P1<br>• address read outcomes → P6, T003<br>• generated `index` with an extending child of a bodyless parent → T011, P3, T012<br>• drill-down via computed `viewOf` → T008, T014<br>• CR/LF folders → T008 | spec-critique limit (owner) | Closed by plan critique. The plan edits that followed are ОСТ-3-1. |
| **ОСТ-3-1 · BLOCKER**: plan critique closed at its limit of one round. These later edits were not re-reviewed by a plan critic:<br>• **after plan critique**: P1–P6; the read and write selector modes; the binding proof on physical keys with coordinate transfer; the per-interpretation search of unrecovered text; the final-edge cycle check; the final-block rule; the flat loading and single error path of the asynchronous read; the joined-data oracle; the foundation gates of T002 and T004.<br>• **Stage 4 repair, round 1**: P3 rebuilt on the 1.60.0 parse drops (`isValid` always true) with throw-point mirrors; the invalid-colour state for T011 and T012; T012 expectations taken from the native set; the T002 gate narrowed; the refusal fields of T007, T008 and T009 tied to the spec.<br>• **Stage 4 repair, round 2**: the body requirement for all three view types; the builder's document and element order with the growing id set; the colour mirror on the effective merged map; the import-join throw mirror; classification compared only for ids with no authored declaration; rename into a generated-only id; the test paths and row owners per task; `moveView` address selection; the T011 snapshot and join-failure gate. | plan-critique limit (owner) | The test-plan critique (Stage 4) verifies each item against the code while designing the matrix. |
| **ОСТ-3-2 · MAJOR**: P3 mirrors the colour throw and the import-join throw, plus whatever the T012 audit adds. These are not detected by P3:<br>• a reachable throw point of `buildModelData`, `buildModel` or the join beyond those;<br>• a throw while parsing one view, other than the body and `extends` invariants (it drops that view natively).<br>Such a case shows as a mismatch in the T012 equivalence table, but only for states the table contains. | plan limit | Test-plan critique (Stage 4); implementer of T012. |
| **ОСТ-3-3 · resolved**: the failed-native-build input for SC-007 is the invalid-colour state (`color broken #1` followed by 100 zeros), plus the join throw state. Both are observed through the public contract in T011 and T012. | resolved | — |
| **ОСТ-5-1 · MAJOR**: the owner decision on critic B1 (Stage 5; released write permissions kept: a file read by several projects is read-only) changed the spec's Write permissions paragraph, its edge cases and SC-001, SC-005 and SC-006 after all critique rounds. The matching plan edits are in T007, T008, T009 and the traceability rows, together with the Stage 5 fixes of P2 (unnamed-view key), P3 (element-view parent, flat and bound order) and the gate wording. Neither the spec change nor these plan edits were reviewed by a critic. | owner decision after critique | Review of the waves that contain T004, T007–T010, T012 and T013. |
| The cross-project id check of named creation remains released behavior. | pre-existing defect, out of scope | lc4m-60. |

## Spec traceability

| Spec id | Tasks |
| --- | --- |
| US-1, SC-001 | T007, T012 (rename into a generated id), T013 |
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
| Contract: View selector | T003 (P6), T008 (move by address) |
| Contract: Authored view read | T003 |
| Contract: View creation | T005, T006 |
| Contract: Rename | T007 |
| Contract: Write results in the CLI and apply | T005, T008, T013 |
| Contract: View update | T009, T010 |
| Contract: Move | T008 |
| Contract: Generated views | T011 |
| Contract: Machine reasons | T002, T007, T008, T009, T010, T011, T012, T013 |
| Contract: CLI and apply | T003, T005–T012, T013 |
| Assumption: rename or creation into a generated id | T004 (`rejectDeclaredViewId`), T007, T012 |
| Out: `generateView` unchanged | T005, T006 |
| Out: view-naming reference checks unchanged; `views`-block operations are not selectors | T003, T014 |
| Edge cases (duplicates, shifting addresses, generated ids, syntax errors, read-only shared files read by several projects, incoming refs, chain retarget, moves between editable files of one project, failed native build) | T003, T007, T008, T009, T010, T011, T012 |
| Clarification: move visibility | T008 |
| Clarification: drill-down | T008, T014 |
| Clarification: conversion via `type` | T010 |
| Clarification: current-file move | T008 |
| Clarification: selector flags | T003 |
| Clarification: machine reasons | T002 |
| Clarification: dangling references | T004, T007, T008 |
| Clarification: new clause in a shared file (unreachable under the released write permissions: a shared file is read-only; reachable form is the read-only shared cases of SC-005) | T009 |
| Clarification: final-block styles | T010 |
| Clarification: refused clause values | T009 |
| Clarification: destination-only projects (unreachable under the released write permissions; kept as the defensive step 7) | T008 |
| FOR-PLAN Grok r1 #1 | T009 |
| FOR-PLAN Grok r1 #2 | T004, T007, T008 |
| FOR-PLAN Codex r1 #5, Grok r1 #7 | T011 |
| FOR-PLAN Codex r1 #7, Codex r2 #5 (r3 #1) | T012 |
| ОСТ-2-1 | see the Known residuals mapping |
| Testing (spec section) | T001, T015 |
