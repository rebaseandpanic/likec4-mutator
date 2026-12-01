# Plan for complex dynamic flows

**Date** 2026-12-01 · **Requirements** [spec.md](spec.md) · **Skein** `lc4m-15.32.3` · **Target** 0.15.0

## Summary

Deliver US-1–US-5 by extending the existing dynamic-view AST index into a written source tree with shared address resolution, evaluating contribution through that tree, and preserving legacy `sequence` as a separate read projection. Reuse the view write transaction, text edits and workspace reference policies to edit this tree, validate candidate source before accepting a change, and expose the same operations through the library, JSON batch and CLI. Prepare the complete 0.15.0 release locally.

## Technical context

- `likec4-mutator` is the repository and the only stream. The baseline is `d0d16ed200507b3fb7479c5519a5495caf2c58d0`. `package.json` defines a TypeScript 7 ESM library and Commander 15 CLI for Node.js `>=22.22.3`. The grammar and semantic evidence come from the installed `@likec4/language-server` and `@likec4/core` 1.60.0 and Langium 4.4.0.
- `src/query/view-index.ts` already reads branches and the left-associated try/catch/finally AST, with full paths only across the old parallel boundary. `src/query/view-resolver.ts` provides scoped resolution and local survival rules. `StepReader` in `src/query/view-query.ts` projects the existing result types and numbers the legacy visible steps. `stepAt` and `stepInsertion` in `src/mutator/view-address.ts` and `src/mutator/step-ops.ts` stop at the old parallel boundary.
- `src/mutator/mutator.ts` routes view writes through `writeViewEdits`, which takes a reference snapshot, applies and parses edits, checks bindings and restores state on rejection. `src/mutator/cascade-ops.ts` handles workspace removals. `src/query/reference-catalogue.ts`, `kind-places.ts` and `unmodelled.ts` currently treat opaque source as a conservative protection boundary, with independent indexes for endpoint/navigation and kind usage.
- The upstream generated AST exposes distinct wrapper and body nodes for `TryBlock`, `CatchBlock` and `FinallyBlock`. The installed `dist/validation/dynamic-view.mjs` defines direct placement and step violations. `dist/model/parser/ViewsParser.mjs` defines subtree survival and normalizes the parallel alias. The public guide explains the dialect and its diagram/sequence variants. [Grammar spike](spikes/dynamic-flow-grammar.md) · [LikeC4 1.60.0 DSL guide](https://github.com/likec4/likec4/blob/v1.60.0/skills/likec4-dsl/references/dynamic-views.md)

## Invariant gate

- [x] Read the project instructions, `DEV_GUIDELINES.md` and `TEST_GUIDELINES.md`. The affected stack is TypeScript.
- [x] The synchronous library and CLI use typed field errors and the existing CLI exit contract. HTTP 422, service environment defaults, storage/outbox and health checks are inapplicable to this scope.
- [x] Include affected public API documentation with each contract change. Preserve the current diagnostics channel and package runtime footprint. This work introduces zero dependencies, metrics or secrets.
- [x] Follow the project's `## Тестирование` for unit and mutation runs. Use `npm run lint` and `npm run build` for static checks and compilation.

## Key design decisions

The cited specification norms are the definitions used by all dependent tasks.

| Decision | Mechanism and reason | Discarded approach |
| --- | --- | --- |
| Written identity and public compatibility (INV-1, US-1, D3) | Keep one indexed source tree for written order, typed containers, part spans and guards. Project `flow` through the existing opaque discriminant and reuse legacy parallel and step shapes. | Addressing from computed edges would omit recovered source and change paths as contribution changes. |
| Contribution and numbering (INV-2, D6) | Compute effective presence through the full ancestry. Keep the existing numbering projection and its legacy context for formerly visible steps, including diagnosed parallel nesting. Newly visible leaves beyond that representation carry structural addresses and presence. | Deriving `sequence` or edge IDs from new path depth would change existing results. |
| Atomic write policy (INV-2–INV-5, D1–D2, D4, D8–D9) | Validate precise source identity, effective contribution and relevant semantic violations against a staged parse before accepting edits. Use the existing synchronous snapshot/restore and diagnostic-independent workspace resolution. | A global semantic clean-slate check would lock existing recovered source and unrelated files. |
| Transfer (INV-1–INV-4, D5, D7, D10–D11) | Share a CST-backed transfer through the existing layout helpers. Compare baseline and candidate occurrence identities and contexts for each carried statement, including references, decoded literals and placement. | Generic indentation changes and checks of only the outer block can alter values or hide a transferred violation. |
| Typed recovered references (US-4, INV-3–INV-4) | Use ordinary catalogue, kind and fallback boundaries for recovered nodes and retain their wrappers as structured context for existing consumers. | Blanket opaque protection would retain false blockers and prevent supported rewrites and cascades. |
| Public contracts (US-5, INV-5, D5) | Keep library, strict mutation decoding, `run-operation` dispatch and the generic standalone command registration in the same operation slice. Apply field translation at the CLI/batch boundary. | A separate CLI parser or writer would drift from the library's accepted shapes and error locations. |

## Complexity Tracking

| Mechanism | Why it is needed |
| --- | --- |
| Part/container identity and exact spans on the existing AST index | Path arrays identify written positions. Editors also need the actual owning body and boundary tokens, especially when a catch/finally AST node encloses preceding parts. |
| Effective-contribution projection alongside legacy numbering | Recovered syntax and ancestor suppression are visible separately. One numbering result cannot represent both newly exposed leaves and existing caller-visible sequences. |
| Shared transactional flow validation and occurrence pairing | Removal and transfer can change contribution, placement or reference binding across multiple ancestors. Moved or duplicate text needs correspondence beyond ordinal paths, offset equality or spelling. |

## Decomposition by phase

### Setup

<a id="T001"></a>

#### T001 · Establish an independent flow oracle [TEST]

**Paths** `tests/helpers/likec4-model.ts`, `tests/query/view-steps-read.test.ts`, `tests/helpers/view-writes.ts`.

Extend the in-process language-services harness with a hierarchical projection of upstream parsed dynamic steps and an independent computation check. Read ordered blocks, branches and try handlers from LikeC4's parsed model, with computed sequence/diagram evidence where applicable. Keep the old edge comparison for legacy step sequences and give the new hierarchy its own comparison of parentage, order, normalized titles and leaf data. Read diagnostics separately. The current edge helper extracts only legacy positional IDs and cannot serve as the identity of deeper flow leaves. T001 delivers the hierarchy harness and checks it on the baseline. It supplies a run prerequisite for feature matrix rows. T007 updates the separate legacy reference oracle in the reference section of the shared helper file. Assign new public `flow` assertions to their production prerequisites in Stage 4, including assertions added to a file first touched by T001. Stage 4 records separate written-source and upstream-computation expectations.

**Gate** On the product baseline, the helper can distinguish a try dropped by an empty primary from a contributing try with finally and no catch, and shows hierarchy when flat endpoints alone would give the same answer. Existing sequence checks still recognize their legacy steps. **Trace** SC-001, SC-002, SC-007 and the first FOR-PLAN item.

### Foundational (blocking)

<a id="T002"></a>

#### T002 · Index the written tree and resolve addresses

**Paths** `src/query/view-index.ts`, `src/query/source-range.ts`, `src/mutator/view-address.ts`, `src/mutator/step-ops.ts`.

Extend `readStatement`, `tryParts` and the existing segment index with written paths, semantic owner, parent container and CST-backed boundaries and spans. Provide two distinct pieces of deletion metadata for each try part: its exact source span from keyword to closing brace and the owner of the references within that span. Use the primary `TryBlock` and the catch/finally body features to identify those owners. The enclosing wrapper CST and AST can include earlier parts, so the whole wrapper's span and owner are reserved for deleting the entire statement. T006 consumes this metadata for edits and snapshot exclusions. Keep exact part text separate from the relocation span owned by T005. Connect the shared traversal and guard evaluation to `stepAt` and `stepInsertion` in the current root and parallel operations. The resolver also supplies typed statement, part and branch-list boundaries to the later operation slices under INV-1.

**Gate** Existing step insertion, update and removal still select the correct root or parallel statement or chain segment through the shared resolver. Append boundaries and a stale guard produce the expected source change or named rejection through those current entry points. T009–T011 expose the new selectors. T007 and T010 exercise the exact part spans and removed owners through cascade and explicit part removal. **Trace** US-1–US-3, INV-1, INV-5 and the second FOR-PLAN item.

<a id="T003"></a>

#### T003 · Evaluate effective contribution through ancestors

**Paths** `src/query/view-resolver.ts`, `src/query/view-index.ts`.

Extend the `contributesSteps` logic into a reusable projection over the written tree. Distinguish a body's intrinsic survival from effective presence after its parents, and model branches within an alternative separately from a loose branch, and primary versus optional try parts. Leaves and chain segments inherit the effective result. Match the installed model parser for recovered diagnostics and use actual scoped endpoint resolution. Feed the projection to the existing `buildViewSteps` path for reported block presence and existing sequence slot allocation. T006 consumes it for candidate transitions and effective content checks. T008 exposes the previously hidden descendant presence.

**Gate** The existing `getView` reports legacy-visible presence and following sibling sequence consistently with the independent oracle for both contributing and dropped blocks, including a try suppressed by its primary and a diagnosed direct parallel nesting. Descendant effective presence under a suppressed ancestor is observed through T008 and candidate transitions through T006. **Trace** US-1–US-3, INV-2, INV-3, SC-002, D6, D8.

<a id="T004"></a>

#### T004 · Build typed identity for recovered step occurrences

**Paths** `src/query/reference-catalogue.ts`, `src/query/reference-snapshot.ts`, `src/query/kind-places.ts`, `src/query/unmodelled.ts`, `src/query/view-index.ts`.

Build shared source identity and owner selection for ordinary step endpoints, navigation and both relationship kind connector forms from the written tree. Use it in the existing catalogue and kind-inventory paths for root and parallel occurrences, with whole-chain owners for endpoint deletion and property owners for navigation. The resulting source descriptors give T006 and T011 a way to pair carried occurrences through staged edits. `pairReferenceSnapshots` already supports pairing options, but its file/frame/text grouping and occurrence order alone cannot identify a carried occurrence among duplicates. T007 extends the same typed roles and ownership to the remaining AST-recovered flow occurrences, with matching cascade and fallback behavior.

**Gate** Existing reference catalogue and kind-usage consumers obtain the correct step roles and source locations for root and parallel steps and chains, including repeated reference spellings. Existing default removal or kind-use rejection names the appropriate occurrences through those consumers. T006 and T011 observe preserved occurrence identity across staged or carried edits. T007 observes recovered typed roles and remaining conservative protection together. **Trace** US-4, INV-4, SC-004 and the third FOR-PLAN item.

<a id="T005"></a>

#### T005 · Preserve source during layout and transfer

**Paths** `src/mutator/step-ops.ts`, `src/mutator/body-layout.ts`, `src/mutator/cst-helpers.ts`, `src/mutator/text-edit.ts`, `src/mutator/text-values.ts`, `src/mutator/codegen.ts`, `src/mutator/mutator.ts`.

Extend `BodyInsertions` and the text edit helpers for statement bodies, keeping root placement relative to rules and handling bodyless and inline declarations. Give `moveViewStep` and `addViewParallel` a shared CST-backed source slice with comment ownership per INV-3 and relative anchors for candidate identity. Use it in their existing transfer paths. Update surrounding indentation and preserve literal forms and values under the actual grammar and destination layout. `statementText` and `indentedText` provide a layout entry point, whose line-based trimming cannot distinguish code indentation from literal contents. Keep exact guard spans from T002 separate. T009 applies the layout primitives at branch and try-part boundaries and supplies the plain flow title formatter.

**Gate** Existing `moveViewStep` and `addViewParallel` can transfer a statement between indentation levels. Source and independent reparse observations confirm comment ownership and decoded literal values, including Markdown and plain values. T009 first verifies the supplied flow title and its named rejection. **Trace** US-2, US-3, INV-1–INV-3, SC-002, SC-003 and the second FOR-PLAN item.

### US-2 through US-4 · Supply the shared write contract and activate reference policy

These are production implementation tasks in the foundation delivery group. T006 changes the cascade content floor, and T007 activates the typed reference policy and supplies its oracle helper. The Stage 5 file owner migrates affected assertions in the same wave under the verification ownership rules below.

<a id="T006"></a>

#### T006 · Share flow transition checks and atomic candidates

**Paths** `src/mutator/mutator.ts`, `src/mutator/step-ops.ts`, `src/mutator/write-checks.ts`, `src/mutator/cascade-ops.ts`, `src/query/reference-snapshot.ts`.

**Requires implementation planning** Establish candidate occurrence correspondence and the order of transition planning and validation in the existing write boundaries before editing.

Extend the existing `writeViewEdits` transaction and the staged multi-file removal path with flow validation. Keep edited-file parser checks, reference pairings and state restoration, including derived indexes. Validate placement and changed or newly active steps synchronously using the installed grammar and validator rules and shared scoped endpoint, relationship kind and navigation checks from `checkViewStep`. The shared validator distinguishes `Step` and `StepSeries` and takes the written connector separately from the computed `isBackward` of a chain return. This preserves legal returning segments with a relationship kind when recovery activates the chain. `checkLikeC4` supplies the asynchronous independent oracle. Pair recoverable violations to the original occurrence and applicable context, including the identity of a relevant parent. The candidate validator supports operation-field attribution for every carried occurrence and allows repairs and same-context existing violations under INV-4.

Use one shared inside-out cleanup/transition planner following the priority order and selection exceptions in INV-3. Assess physical emptiness and effective contribution separately across affected ancestors, including when an alternative drops inside a surrounding flow. Resolve anchors against the pre-edit tree, accounting for containers removed in the same edit. Follow T002 for exact part spans and removed owners and T005 for comment ownership. The plan produces the edit ranges, the genuinely removed reference owners for `takeReferenceSnapshot`, retained identities and a per-view implicit-removal ledger of kind and pre-edit path. Deleting an optional handler passes only that part's span and reference owner to the transaction. Compare any reparented surviving try or handler references in the final candidate, and include only truly selected descendants in the snapshot exclusions. Derive the legacy `removedParallelBlocks` field from the same ledger where applicable. Apply the separate cascade effective content floor at the existing `removeElement` path, including current include and nonempty global-predicate behavior. Consolidate the old `leaveParallel` and cascade parallel checks at this common policy point.

**Gate** Existing root and parallel moves/removals exercise shared acceptance, rollback and legacy wrapper reporting. Legacy explicit deletion can remove the last step. Existing `removeElement` cascade rejects losing the last contribution and succeeds when an unaffected contributing `opt` remains. The file owner verifies both outcomes in G2. T007 exercises exact handler removal and surviving bindings through typed cascade. T009–T011 exercise the remaining new transitions, indexed fields and activated steps through their public entry points. **Trace** US-2–US-4, INV-2–INV-5, SC-002–SC-004, D1, D2, D4, D8, D9.

<a id="T007"></a>

#### T007 · Promote typed references through workspace writes

**Paths** `src/query/reference-catalogue.ts`, `src/query/kind-places.ts`, `src/query/unmodelled.ts`, `src/mutator/mutator.ts`, `src/mutator/cascade-ops.ts`, `src/operations/run-operation.ts`, `src/cli/operation-commands.ts`, `docs/guides/write-behavior.md`, `docs/guides/views.md`, `docs/guides/specification.md`, `tests/helpers/likec4-model.ts`.

Activate T004 across reference rewrite, capture prevention, default protection and allowed removal paths, including recoverable AST occurrences below an effectively dropped body. Endpoint cascades select whole steps or chains and hand nested cleanup to T006 using the part spans and removed owners defined in T002. Keep the current rule/group removal policy on its own lists. Apply and validate the complete edit across affected files in the existing multi-file boundary, including references in surviving parts. View navigation cascades remove the owning property. Both connector forms follow the existing specification kind rename and in-use rejection policies. Preserve ordinary unresolved behavior, import protection and genuinely unrecovered tokens. Expose implicit removals through the library result, standalone JSON and text and batch results, including the `remove-element` formatter's `cascadeLines`. Update the reference and removal docs with the changed behavior.

Update the legacy reference oracle in `tests/helpers/likec4-model.ts` with activation, after T001's earlier hierarchy changes to the same helper. The oracle represents the new roles, kind usage and residual protection. File owners migrate affected consumer assertions by the end of G2.

**Gate** Existing workspace operations produce one located result per relevant occurrence and preserve binding for the recovered typed class in contributing and dropped flow. A cascade that empties only `catch` preserves the `try` primary and `finally`, their source and bindings, while library and CLI results record the implicit removal for that view at the pre-edit part path. A rejected cascade changes zero files. **Trace** US-4, INV-3–INV-5, SC-004, D1, D4, D8, D9 and the third FOR-PLAN item.

### US-1 · Read the written and effective trees

<a id="T008"></a>

#### T008 · Extend the public flow projection

**Paths** `src/query/view-query.ts`, `src/query/types.ts`, `src/index.ts`, `src/cli/read-commands.ts`, `docs/guides/dynamic-view-steps.md`, `docs/guides/library.md`.

Extend `StepReader` with an additive `flow` projection for the opaque constructs. Project independently owned source paths, ranges and titles, including a written empty title, along with effective presence. Reuse segment projections for endpoint, connector, textual and body details. Make presence explicit for newly surfaced leaves, and keep the current legacy numbering traversal or an equivalent compatibility projection feeding existing `sequence`. Preserve the old parallel and opaque fields, rule/step order and text summaries. Check both CLI JSON view list and detail against the same library projection. Document the read contract in the same change.

**Gate** Library and JSON reads describe both legal and recovered trees, including written descendant leaves excluded from effective presence by an ancestor. Modifying the returned shape cannot affect another read. Old sequences survive, including the direct parallel nesting diagnostic case. For newly surfaced leaves beyond the prior numbering, the position is represented by structural location and effective presence, with the ordinary leaf fields still available. **Trace** US-1, US-5, INV-1, INV-2, SC-001, SC-002, SC-005, D3, D6.

### US-2 and US-5 · Author, patch and remove nested flow content

For T009–T011, use explicit flow and part operations alongside the existing step operations. Integrate each public type and mutator method with strict decode and mutation metadata in `src/mutations-file.ts`, result dispatch in `src/operations/run-operation.ts`, and the generic standalone registry and flag mapping in `src/cli/operation-commands.ts`. Reuse the batch workflow in `src/cli/program.ts`, which validates the whole file and executes operations in order before reaching `writeOutput` or emitting success. Translate runtime field errors through the batch or flag path exactly once. Share structural validations at the library boundary, including recursive unknown/incompatible fields, null/omission semantics and array/record distinction. Update `docs/guides/dynamic-view-steps.md`, `docs/guides/cli.md` and `docs/guides/batch-mutations.md` with the affected operation in its slice.

<a id="T009"></a>

#### T009 · Create and patch flows and parts

**Paths** `src/mutator/mutator.ts`, `src/mutator/codegen.ts`, `src/mutator/step-ops.ts`, `src/mutator/text-values.ts`, `src/query/types.ts`, `src/index.ts`, the public integration paths above.

Use structured flow authoring contracts for ordinary blocks, `alt` and `try`, and explicit part operations for inserting a branch or optional handler and editing part titles. Support legal nesting with parallel bodies under the same placement rules. Reuse step specs and T005 layout. Introduce the plain flow title encoder and token patcher on these entry points, using the destination grammar round trip to validate the exact supplied value under INV-2. Existing encoders in `text-values.ts` provide a parsing pattern and apply their own step or view title normalization. Render newly authored subtrees and patch selected title tokens in place. Resolve a try title to the primary part and insert handlers at their canonical pre-edit boundaries using T002. Validate each newly created wrapper and nested part for contribution and apply the T006 checks for changes to existing source. Preserve patch omission, explicit title clearing and bodyless creation semantics from INV-2 and INV-5.

**Gate** Contributing structured forms can be created and selected through every write surface. A title-only edit affects its selected span, and unsuitable form, nesting, title or contribution is rejected on its named field with no mutation. **Trace** US-2, US-5, INV-1, INV-2, INV-4, INV-5, SC-002, SC-003, SC-005, D2, D5.

<a id="T010"></a>

#### T010 · Edit nested steps and remove selected statements or parts

**Paths** `src/mutator/mutator.ts`, `src/mutator/step-ops.ts`, `src/mutator/view-address.ts`, `src/query/types.ts`, `src/index.ts`, the public integration paths above.

Enable nested addresses in `addViewStep`, `updateViewStep` and `removeViewStep`. Keep the established chain segment patch fields and atomic statement removal. Pass the written structural form to the shared T006 validator for additions and patches while retaining existing property encoders. Extend strict field checking along the new paths. Provide removal for selected flows and removable parts. Route explicit removal through T006 with distinct selection and cleanup reporting, exact part spans and removed owners from T002. Keep the current result fields and use the general implicit-removal result across the supported surfaces.

**Gate** Normal read/write entry points handle nested step properties and valid part/statement deletions. A returning chain segment with a kind remains independently patchable and its chain is the unit of removal. Explicit removal can empty a view. Deleting an optional handler keeps the source and bindings of untouched parts. Under the T006 policy, implicit wrappers are identified by their pre-edit addresses. **Trace** US-2, US-5, INV-1–INV-5, SC-002, SC-003, SC-005, D1, D2, D4, D8, D9.

### US-3 and US-5 · Transfer written statements

<a id="T011"></a>

#### T011 · Move nested statements and validate legacy parallel grouping

**Paths** `src/mutator/mutator.ts`, `src/mutator/view-address.ts`, `src/mutator/step-ops.ts`, `src/mutator/codegen.ts`, `src/query/types.ts`, the public integration paths above.

Use T002 pre-edit statement boundaries for `moveViewStep`, including stable no-op detection and rejection of an interior destination. Use the distinct branch-list recovery boundary from INV-1 when moving a whole misplaced branch into an alternative. Feed the carried identity and its references through T004–T006. Pass each activated step or chain to the shared T006 validator in its written structural form, as the nested step writer does in T010. Taking the source out and inserting it elsewhere share one candidate because the contribution of both sets of ancestors can change. Keep `addViewParallel` rooted in its legacy list and renderer contract. Apply the T006 placement check on each grouping selection, with `statements[i]` attribution even when a new valid step would make the new `par` contribute. Batch resolves later addresses against the updated tree in both output modes.

**Gate** Normal moves preserve spelling, values, comments and bindings. Recovery of both contributing and already empty loose branches clears the placement problem. An activated legal chain return keeps its written connector kind and computed direction. Illegal transfer, stale text, invalid activation and invalid legacy grouping fail with the operation field and leave in-memory and CLI output sources intact. No-op and valid root grouping retain the existing contract. **Trace** US-2, US-3, US-5, INV-1–INV-5, SC-002, SC-003, SC-005, D2, D4–D5, D7–D11 and the fourth FOR-PLAN item.

### Polish

<a id="T012"></a>

#### T012 · Reconcile the guides and DSL coverage

**Paths** `README.md`, `docs/README.md`, `docs/guides/{dynamic-view-steps,library,cli,batch-mutations,write-behavior,views,specification}.md`, `docs/likec4-coverage.md`.

Verify the quick start and links, finish whole-feature examples and reconcile the coverage rows with the delivered operation contracts. Cover typed references, aliases, statement and part addresses, accepted recovery versus newly invalid grouping, source guards, implicit removals and differences between written tree, computed presence and legacy sequence. Retain wrapper ratings where grammar rules lack their own operation. Confirm that API, standalone CLI and batch guides use matching terms and flag paths.

**Gate** A reader can follow the same edit or recovery through the three public interfaces, understand the reported results and locate any migration advice. Grammar coverage lint accepts the updated document. **Trace** US-5, SC-006, SC-007, D3, D5–D7, D10–D11.

<a id="T013"></a>

#### T013 · Prepare the local 0.15.0 release

**Paths** `package.json`, `package-lock.json`, `docs/likec4-coverage.md`, `CHANGELOG.md`.

Align manifest, lockfile and coverage metadata on 0.15.0. Write the changelog, including the narrowed legacy parallel grouping acceptance and the repair path, and record other actual compatibility changes with migration instructions. Complete local `npm run lint` and `npm run build` with the release metadata. Review the release diff and preserve the incoming `.gitignore` and `.gitattributes` edits. Local preparation is the delivery boundary. Publishing, tagging and pushing are outside it.

**Gate** The three version sources agree, the changelog describes actual changes, and static validation and the package build succeed. **Trace** SC-006, SC-007, D5, D7, D10, D11.

## Streams and groups

| Stream | Repository | Group | Tasks in order | Why these tasks belong together |
| --- | --- | --- | --- | --- |
| `likec4-mutator` | `likec4-mutator` | G1 Oracle | T001 | The standalone test harness has its own reviewable gate and establishes the upstream acceptance reference before product changes. |
| `likec4-mutator` | `likec4-mutator` | G2 Foundations | T002, T003, T004, T005, T006, T007 | Written addresses, effective contribution, typed identity, source spans, atomic edits and existing reference consumers form the shared mechanism for surface operations. The typed inventory and safe cascade behavior reach callers together. |
| `likec4-mutator` | `likec4-mutator` | G3 Public flow operations | T008, T009, T010, T011 | Library, batch and CLI share the public tree, mutation contracts and error mapping. The same executor completes each slice with its wiring and operation documentation. |
| `likec4-mutator` | `likec4-mutator` | G4 Local release | T012, T013 | Release guidance and metadata are reviewed together against the delivered public contracts. |

## Dependencies and build order

| Tasks | Required inputs |
| --- | --- |
| T001, T002 | Approved spec and stated baseline. |
| T003 | T001 oracle and T002 written-tree contract. |
| T004, T005 | T002 paths, owner identities and source spans. |
| T006 | T002 address contract, T003 contribution projection, T004 occurrence identity and T005 source edit collaborators. |
| T007 | T004 typed records and T006 atomic removal policy. |
| T008 | T001 oracle, T002 written tree and T003 contribution projection. |
| T009, T010 | T002–T007 shared edit contracts and promoted reference behavior. |
| T011 | T002–T007 shared edit contracts and promoted reference behavior, plus T009's branch-list layout. |
| T012 | Public read/write, removal and error contracts from T007–T011. |
| T013 | T012 reconciled release documentation and coverage ratings. |

Execute G1 → G2 → G3 → G4 in the one stream, with tasks ordered as listed. Stage 6 takes only whole groups whose external blockers have already closed. The current graph forecasts four waves, `G1`, `G2`, `G3`, then `G4`, with the foundation review at the end of `G2`. Each listed group fits `wave.size = 20` on the current plan. Stage 5 assigns approved test work to its product gates. The final wave forecast uses the resulting task counts and dependencies, and Stage 6 uses actual readiness.

### Verification ownership for Stages 4 and 5

- T001 is the standalone oracle setup and supplies a harness prerequisite for the feature rows. In the matrix, name T001 under **Needed to run** for rows that use its hierarchy helper. Name the task implementing the behavior under **Waits for code**. A row that checks another task and uses the reference-oracle section supplied with activation can name T007 as a prerequisite. Explicit task IDs distinguish the two changes to `tests/helpers/likec4-model.ts`.
- Record the obsolete assertion about an unaffected contributing `opt` as a `fix` waiting for T006. Record recovered reference-role and cascade assertion fixes, including affected catalogue and workspace write consumers, under T007 in **Waits for code**. The file owner edits the assertions. Embed a file only when the Stage 5 conditions hold for the whole file, including exactly one production task in the union of **Waits for code**, all rows scheduled for the wave, and prerequisites supplied by that same task, an unchanged artifact or an explicit blocker of that task. The embedded file changes with that production commit without a self-edge.
- The two classes in `tests/mutator/remove-element-references.test.ts` go to one G2 file task after T006, T007 and its run prerequisites. That owner replaces the obsolete assertions and maps each matrix row to its test before the G2 unit suite provides the acceptance results. Apply the same Stage 5 projection to `tests/query/reference-catalogue.test.ts` and the other affected consumers, with the same-path dependency chain and exactly one acceptance owner per row. When a production change leaves a stale assertion in a file owned elsewhere, record the exact expected failing test and its owner for migration before the current wave suite.

## Delivery strategy

- **Prepare the checkout.** For a separate executor worktree, copy the existing local Progon profile to that worktree's `.progon/likec4-mutator.toml` as required by the project `AGENTS.md`. Keep the profile local. The executor runs unit and mutation with the Progon profile from the exact checkout being built, because the profile determines the snapshot root. Runs use Docker on the test VMs.
- **Validate each wave.** Use the already recorded pre-code Progon result as the baseline. Build each task and run the project unit suite through Progon at the end of the wave, after file owners migrate the listed obsolete assertions. Reserve targeted runs for failure diagnosis and fix verification under the wave process. At the foundation review, demonstrate independent hierarchy evidence and existing transactional write and reference behaviors.
- **Stop and validate at the complete public slice.** Require library and CLI JSON read parity and direct, batch and standalone write parity. Check that JSON and text success output reflect the operation result and rejected operations identify their field. A failed batch must yield no publication in either output mode even when earlier operations succeed in memory. Existing disk write failure behavior follows INV-5.
- **Stop and validate at local release readiness.** Run `npm run lint`, `npm run build` and one full project unit run through Progon after the implementation batch. Run the required final mutation assessment once after green unit checks using the command from the project's `## Тестирование` section and the saved comparison base. Inspect the measured scope and surviving changed-line mutants. The Stage 4 test plan defines the behavior matrix, independent expectations and regression placement. The release acceptance evidence is the local diff, type and grammar checks, build, unit report and mutation assessment.

## Risks and rollback

- The upstream parser can compute diagnosed or normalized structures. Keep the locked upstream oracle in the checks and compare diagnostics, structure and legacy sequence as separate observations.
- CST spans and literal whitespace can shift when editing an inline body or moving a subtree. Gate the candidate on source ownership and decoded values before accepting it.
- A failed multi-step or multi-file edit can leave transient indexes. Use the existing restoration boundary for the complete in-memory state and require batch success before disk publication.
- A contract change can temporarily leave an obsolete assertion in another owner's file. Record the exact test and file owner at the production task, then require the owner to migrate it before the same wave's unit suite.
- Changes are local and introduce no persistent migration. Roll back approved implementation commits in reverse dependency order if required, preserving work that predates the feature.

## Known residuals

- `ОСТ-3-1 · MAJOR · owner limit · stage 3, round 2` — A production change and its matrix verification can affect the same legacy assertions even when the test file has a separate owner. Stage 4 test-plan critique verifies the projection: the content-floor and typed-reference fixes in `tests/mutator/remove-element-references.test.ts` go to one G2 file task after T006 and T007, and each other affected file has a single eligible owner under the Stage 5 rules. Verify that each stale assertion has a named owner and is migrated before the wave unit suite.

## Specification traceability

| Specification ID | Tasks |
| --- | --- |
| US-1 | T001, T002, T003, T008 |
| US-2 | T002, T003, T005, T006, T009, T010, T011 |
| US-3 | T002, T003, T004, T005, T006, T011 |
| US-4 | T004, T006, T007, T011 |
| US-5 | T007, T008, T009, T010, T011, T012 |
| INV-1 | T002, T005, T008, T009, T010, T011 |
| INV-2 | T003, T005, T006, T008, T009, T010, T011 |
| INV-3 | T003, T005, T006, T007, T010, T011 |
| INV-4 | T004, T006, T007, T009, T010, T011 |
| INV-5 | T002, T006, T007, T009, T010, T011 |
| SC-001 | T001, T002, T003, T008 |
| SC-002 | T001, T003, T005, T006, T008, T009, T010, T011 |
| SC-003 | T002, T005, T006, T009, T010, T011 |
| SC-004 | T004, T006, T007, T011 |
| SC-005 | T007, T008, T009, T010, T011 |
| SC-006 | T007, T008, T009, T010, T011, T012, T013 |
| SC-007 | T001, T012, T013 and the final delivery gates |

| Approved decision | Specification norm | Tasks |
| --- | --- | --- |
| D1 | US-2 and INV-3, explicit removal and cascade content floor | T006, T007, T010 |
| D2 | INV-2 and INV-4, baseline diagnostics and activation | T003, T006, T009, T010, T011 |
| D3 | US-1 and the read contract, additive `flow` | T008, T012 |
| D4 | INV-3, priority and ownership of newly empty wrappers | T005, T006, T007, T010, T011 |
| D5 | US-2, US-5 and INV-5, legacy grouping and public flow operations | T009, T010, T011, T012, T013 |
| D6 | INV-2, legacy numbering and independent computed presence | T001, T003, T008, T012 |
| D7 | INV-1, pre-edit branch boundary for recovery | T002, T011, T012, T013 |
| D8 | INV-3, contextual contribution across ancestors | T003, T006, T007, T010, T011 |
| D9 | INV-3, unselected written alternatives | T006, T007, T010, T011 |
| D10 | INV-1 and INV-2, empty misplaced branch recovery | T002, T003, T011, T012, T013 |
| D11 | US-2 and INV-4, selected-statement grouping rejection | T006, T011, T012, T013 |
