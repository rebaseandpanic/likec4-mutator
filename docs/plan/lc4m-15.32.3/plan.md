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

Extend the in-process language-services harness with a hierarchical projection of upstream parsed dynamic steps and an independent computation check. Read ordered blocks, branches and try handlers from LikeC4's parsed model, with computed sequence/diagram evidence where applicable. Keep the old edge comparison for legacy step sequences and give the new hierarchy its own comparison of parentage, order, normalized titles and leaf data. Read diagnostics separately. The current edge helper extracts only legacy positional IDs and cannot serve as the identity of deeper flow leaves. T001 owns only oracle setup and checks that execute with the baseline public surface. In the Stage 4 matrix, assign new public `flow` assertions to their production prerequisites even when they share a file or helper with T001. Stage 4 records separate written-source and upstream-computation expectations.

**Gate** On the product baseline, the helper can distinguish a try dropped by an empty primary from a contributing try with finally and no catch, and shows hierarchy when flat endpoints alone would give the same answer. Existing sequence checks still recognize their legacy steps. **Trace** SC-001, SC-002, SC-007 and the first FOR-PLAN item.

### Foundational (blocking)

<a id="T002"></a>

#### T002 · Index the written tree and resolve addresses

**Paths** `src/query/view-index.ts`, `src/query/source-range.ts`, `src/mutator/view-address.ts`, `src/mutator/step-ops.ts`.

Extend `readStatement`, `tryParts` and the existing segment index with written paths, semantic keyword/owner, parent container and CST-backed boundaries and spans. Use the primary `TryBlock` and the catch/finally keyword and body features to delimit each part. The enclosing wrapper CST can include earlier parts. Centralize traversal and runtime guards for a statement, a part, a segment and each permitted insertion list. Keep a distinct branch-list boundary for INV-1 recovery, use statement-list boundaries everywhere the operation requires them, and resolve against the view before editing. Provide exact part text and separate the relocation span owned by T005. Preserve the existing entry-point policies until the corresponding write activates the new address classes.

**Gate** The indexed tree and selector results agree for distinct statements, parts, segments and append boundaries in recovered source. Exact guards and shape failures report their field without applying edits. The valid legacy operations continue to address their current entries. **Trace** US-1–US-3, INV-1, INV-5 and the second FOR-PLAN item.

<a id="T003"></a>

#### T003 · Evaluate effective contribution through ancestors

**Paths** `src/query/view-resolver.ts`, `src/query/view-index.ts`.

Extend the `contributesSteps` logic into a reusable projection over the written tree. Distinguish a body's intrinsic survival from effective presence after its parents, and model branches within an alternative separately from a loose branch, and primary versus optional try parts. Leaves and chain segments inherit the effective result. Match the installed model parser for recovered diagnostics and use actual scoped endpoint resolution. Make requested removals and staged edit candidates evaluable against the same projection. T006 consumes the projection for transition checks, and T008 owns legacy numbering and the public shape.

**Gate** Contribution agrees with the independent LikeC4 hierarchy for contributing and dropped structures, including a handler suppressed by its primary and an illegal direct parallel nesting that still computes. A parent-level state change is visible at all affected leaves. **Trace** US-1–US-3, INV-2, INV-3, SC-002, D6, D8.

<a id="T004"></a>

#### T004 · Build typed identity for recovered step occurrences

**Paths** `src/query/reference-catalogue.ts`, `src/query/reference-snapshot.ts`, `src/query/kind-places.ts`, `src/query/unmodelled.ts`, `src/query/view-index.ts`.

Establish typed records for AST-recovered endpoints, navigation targets and both relationship kind connectors, even below an effectively dropped body. Limit the change to ordinary step roles, with source locations, whole-chain ownership for endpoints and owning property for navigation. Use the existing scoped catalogue and kind resolvers. Prepare source-identity correspondence for candidate edits that carry or replace text. `pairReferenceSnapshots` already supports pairing options, but its file/frame/text grouping and occurrence order alone cannot identify a carried occurrence among duplicates. Preserve a one-to-one attribution for typed and residual conservative references. Activate the promoted inventory for existing workspace writes together with T007 so automatic cascades have the matching containment policy.

**Gate** A catalogue consumer can distinguish recovered typed occurrences from unsupported and unrecovered source and can identify the same occurrence before and after a shift or transfer, including duplicate spellings. Normal resolution and unresolved role information survive. **Trace** US-4, INV-4, SC-004 and the third FOR-PLAN item.

<a id="T005"></a>

#### T005 · Preserve source during layout and transfer

**Paths** `src/mutator/step-ops.ts`, `src/mutator/body-layout.ts`, `src/mutator/cst-helpers.ts`, `src/mutator/text-edit.ts`, `src/mutator/text-values.ts`, `src/mutator/codegen.ts`, `src/mutator/mutator.ts`.

Extend `BodyInsertions` and the text edit helpers for statement bodies, branch lists and insertion between try parts, keeping the root placement relative to rules and handling bodyless and inline declarations. Give moves and grouping a shared CST-backed source slice with comment ownership per INV-3 and relative anchors for candidate identity. Use the shared slice in the existing transfer paths at this stage, keeping their present address capabilities. Update surrounding indentation and preserve literal forms and values under the actual grammar and destination layout. `statementText` and `indentedText` provide a layout entry point, whose line-based trimming cannot distinguish code indentation from literal contents. Keep exact guard spans from T002, including for a part edit. Add a plain flow title encoder and token patcher that validates the exact supplied value in the destination grammar. Reuse the grammar round-trip approach in `text-values.ts`, whose step text and view title forms have their own normalization and cannot serve as flow title encoders.

**Gate** The layout collaborators can place or transfer complete constructs across indentation and line layouts. Reparse verifies owned comment placement and decoded literal values, including Markdown and plain values. Flow titles preserve a representable supplied value and report an unrepresentable value at its own field. **Trace** US-2, US-3, INV-1–INV-3, SC-002, SC-003 and the second FOR-PLAN item.

<a id="T006"></a>

#### T006 · Share flow transition checks and atomic candidates

**Paths** `src/mutator/mutator.ts`, `src/mutator/step-ops.ts`, `src/mutator/write-checks.ts`, `src/mutator/cascade-ops.ts`, `src/query/reference-snapshot.ts`.

**Requires implementation planning** Establish candidate occurrence correspondence and the order of transition planning and validation in the existing write boundaries before editing.

Extend the existing `writeViewEdits` transaction and the staged multi-file removal path with flow validation. Keep edited-file parser checks, reference pairings and state restoration, including derived indexes. Validate placement and changed or newly active steps synchronously against the installed grammar and validator rules, extending `checkViewStep` with the existing scoped relationship/endpoint and navigation rules. `checkLikeC4` is the asynchronous semantic validation entry point and remains available to the independent oracle. Pair recoverable semantic violations to the original occurrence and applicable context, including the identity of a relevant parent. Preflight every transferred occurrence with its operation field. The candidate check accounts for shifts and activations while allowing repairs and same-context existing violations under INV-4.

Use one shared inside-out cleanup/transition planner following the priority order and selection exceptions in INV-3. Assess physical emptiness and effective contribution separately across affected ancestors, including when an alternative drops inside a surrounding flow. Promote deliberately removed spans through their empty wrappers and retain carried content as a surviving occurrence. Resolve anchors against the pre-edit tree, accounting for containers removed in the same edit. Treat comments according to the owner spans in T005. Keep a per-view ledger of kind and pre-edit path for implicit removals and project the legacy `removedParallelBlocks` from the same plan where applicable. Retain the separate content floor for cascade, including existing content-producing include and nonempty global-predicate rules. Consolidate the old `leaveParallel` and cascade parallel checks at this common policy point.

**Gate** At this commit, existing root and parallel move/removal paths exercise the shared policy for acceptance, rejection with rollback and legacy wrapper reporting. Legacy explicit deletion can remove the last step, and the existing workspace cascade rejects losing the last contribution. The wired candidate validator distinguishes baseline and introduced violations after offsets shift using currently reachable edits. T007 exercises typed cascades. T009–T011 exercise new part addresses, full transition coverage and recovery or activation through the newly enabled entry points. **Trace** US-2–US-4, INV-2–INV-5, SC-002–SC-004, D1, D2, D4, D8, D9.

<a id="T007"></a>

#### T007 · Promote typed references through workspace writes

**Paths** `src/query/reference-catalogue.ts`, `src/query/kind-places.ts`, `src/query/unmodelled.ts`, `src/mutator/mutator.ts`, `src/mutator/cascade-ops.ts`, `src/operations/run-operation.ts`, `docs/guides/write-behavior.md`, `docs/guides/views.md`, `docs/guides/specification.md`.

Activate T004 across the reference rewrite, capture prevention, default protection and allowed removal paths. Endpoint cascades select whole steps/chains and use the T006 cleanup/content policy in every affected view. View navigation cascades remove the owning property. Both connector forms follow the existing specification kind rename and in-use rejection policies. Preserve ordinary unresolved behavior, import protection and genuinely unrecovered tokens. Reuse the existing multi-file atomic write boundary and expose implicit removal information through the cascade result and its CLI formatting. Update the reference and removal docs with the behavior this slice changes.

**Gate** Existing workspace operations produce one located result per relevant occurrence and preserve binding for the recovered typed class in contributing and dropped flow. Successful cascades retain surviving references and content under INV-3, and a rejection changes zero files. **Trace** US-4, INV-3–INV-5, SC-004, D1, D4, D8, D9 and the third FOR-PLAN item.

### US-1 · Read the written and effective trees

<a id="T008"></a>

#### T008 · Extend the public flow projection

**Paths** `src/query/view-query.ts`, `src/query/types.ts`, `src/index.ts`, `src/cli/read-commands.ts`, `docs/guides/dynamic-view-steps.md`, `docs/guides/library.md`.

Extend `StepReader` with an additive `flow` projection for the opaque constructs. Project independently owned source paths, ranges and titles, including a written empty title, along with effective presence. Reuse segment projections for endpoint, connector, textual and body details. Make presence explicit for newly surfaced leaves, and keep the current legacy numbering traversal or an equivalent compatibility projection feeding existing `sequence`. Preserve the old parallel and opaque fields, rule/step order and text summaries. Check both CLI JSON view list and detail against the same library projection. Document the read contract in the same change.

**Gate** Library and JSON reads describe both legal and recovered trees. Modifying the returned shape cannot affect another read. Old sequences survive, including the direct parallel nesting diagnostic case. For newly surfaced leaves beyond the prior numbering, the position is represented by structural location and effective presence, with the ordinary leaf fields still available. **Trace** US-1, US-5, INV-1, INV-2, SC-001, SC-002, SC-005, D3, D6.

### US-2 and US-5 · Author, patch and remove nested flow content

For T009–T011, use explicit flow and part operations alongside the existing step operations. Integrate each public type and mutator method with strict decode and mutation metadata in `src/mutations-file.ts`, result dispatch in `src/operations/run-operation.ts`, and the generic standalone registry and flag mapping in `src/cli/operation-commands.ts`. Reuse the batch workflow in `src/cli/program.ts`, which validates the whole file and executes operations in order before reaching `writeOutput` or emitting success. Translate runtime field errors through the batch or flag path exactly once. Share structural validations at the library boundary, including recursive unknown/incompatible fields, null/omission semantics and array/record distinction. Update `docs/guides/dynamic-view-steps.md`, `docs/guides/cli.md` and `docs/guides/batch-mutations.md` with the affected operation in its slice.

<a id="T009"></a>

#### T009 · Create and patch flows and parts

**Paths** `src/mutator/mutator.ts`, `src/mutator/codegen.ts`, `src/mutator/step-ops.ts`, `src/mutator/text-values.ts`, `src/query/types.ts`, `src/index.ts`, the public integration paths above.

Use structured flow authoring contracts for ordinary blocks, `alt` and `try`, and explicit part operations for inserting a branch or optional handler and editing part titles. Support legal nesting with parallel bodies under the same placement rules. Reuse step specs/properties and the T005 plain flow title formatter. Render only newly authored subtrees and patch selected title tokens in place. Resolve a try title to the primary part and insert handlers at their canonical pre-edit boundaries using T002. Validate each newly created wrapper and every nested part for contribution and use the T006 checks for changes to existing source. Preserve patch omission, explicit title clearing and bodyless creation semantics from INV-2 and INV-5.

**Gate** Contributing structured forms can be created and selected through every write surface. A title-only edit affects its selected span, and unsuitable form, nesting, title or contribution is rejected on its named field with no mutation. **Trace** US-2, US-5, INV-1, INV-2, INV-4, INV-5, SC-002, SC-003, SC-005, D2, D5.

<a id="T010"></a>

#### T010 · Edit nested steps and remove selected statements or parts

**Paths** `src/mutator/mutator.ts`, `src/mutator/step-ops.ts`, `src/mutator/view-address.ts`, `src/query/types.ts`, `src/index.ts`, the public integration paths above.

Enable nested addresses in `addViewStep`, `updateViewStep` and `removeViewStep`. Keep the established chain segment patch fields and atomic statement removal, retain existing step property encoding and reference validation, and extend strict field checking along the new paths. Provide removal for selected flows and removable parts. Route explicit removal through T006 with distinct selection and cleanup reporting. Keep the current result fields and use the general implicit-removal result across all supported surfaces.

**Gate** Normal read/write entry points handle nested step properties and valid part/statement deletions. A chain segment remains independently patchable and its chain is the unit of removal. Explicit removal can empty a view. Unselected text survives under the T006 policy, with any implicit wrapper identified by its pre-edit address. **Trace** US-2, US-5, INV-1–INV-5, SC-002, SC-003, SC-005, D1, D2, D4, D8, D9.

### US-3 and US-5 · Transfer written statements

<a id="T011"></a>

#### T011 · Move nested statements and validate legacy parallel grouping

**Paths** `src/mutator/mutator.ts`, `src/mutator/view-address.ts`, `src/mutator/step-ops.ts`, `src/mutator/codegen.ts`, `src/query/types.ts`, the public integration paths above.

Use T002 pre-edit statement boundaries for `moveViewStep`, including stable no-op detection and rejection of an interior destination. Use the distinct branch-list recovery boundary from INV-1 when moving a whole misplaced branch into an alternative. Feed the carried statement identity and its references through T004–T006. Taking the source out and inserting it elsewhere share one candidate because the contribution of both sets of ancestors can change. Keep `addViewParallel` rooted in its legacy list and renderer contract. Apply the T006 placement check on each grouping selection, with `statements[i]` attribution even when a new valid step would make the new `par` contribute. Batch resolves later addresses against the updated tree in both output modes.

**Gate** Normal moves preserve spelling, values, comments and bindings. Recovery of both contributing and already empty loose branches clears the placement problem. Illegal transfer, stale text, invalid activation and invalid legacy grouping fail with the operation field and leave in-memory and CLI output sources intact. No-op and valid root grouping retain the existing contract. **Trace** US-2, US-3, US-5, INV-1–INV-5, SC-002, SC-003, SC-005, D2, D4–D5, D7–D11 and the fourth FOR-PLAN item.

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
| T009, T010, T011 | T002–T007 shared edit contracts and promoted reference behavior. |
| T012 | Public read/write, removal and error contracts from T007–T011. |
| T013 | T012 reconciled release documentation and coverage ratings. |

Execute G1 → G2 → G3 → G4 in the one stream, with tasks ordered as listed. The group inputs are the upstream oracle, shared foundations and public contracts. All production groups stay intact. Review G1–G2 before public wiring and G3–G4 before release acceptance. These two proposed waves use seven and six planned tasks respectively within `wave.size = 20`. Stage 5 places approved test work at its corresponding product gate and keeps whole groups within the configured wave limit.

## Delivery strategy

- **Stop and validate after the foundations.** Record the coordinator's full pre-code Progon unit result against the baseline before editing product code. At the foundation review, demonstrate independent hierarchy evidence and the existing transactional write and reference behaviors. Run targeted unit checks for each changed behavior on the project's Progon profile and compile each slice. The old commands remain usable throughout.
- **Stop and validate at the complete public slice.** Require library and CLI JSON read parity and direct, batch and standalone write parity. Check that JSON and text success output reflect the operation result and rejected operations identify their field. A failed batch must yield no publication in either output mode even when earlier operations succeed in memory. Existing disk write failure behavior follows INV-5.
- **Stop and validate at local release readiness.** Run `npm run lint`, `npm run build` and one full project unit run through Progon after the implementation batch. Run the required final mutation assessment once after green unit checks using the command from the project's `## Тестирование` section and the saved comparison base. Inspect the measured scope and surviving changed-line mutants. The Stage 4 test plan defines the behavior matrix, independent expectations and regression placement. The release acceptance evidence is the local diff, type and grammar checks, build, unit report and mutation assessment.

## Risks and rollback

- The upstream parser can compute diagnosed or normalized structures. Keep the locked upstream oracle in the checks and compare diagnostics, structure and legacy sequence as separate observations.
- CST spans and literal whitespace can shift when editing an inline body or moving a subtree. Gate the candidate on source ownership and decoded values before accepting it.
- A failed multi-step or multi-file edit can leave transient indexes. Use the existing restoration boundary for the complete in-memory state and require batch success before disk publication.
- Changes are local and introduce no persistent migration. Roll back approved implementation commits in reverse dependency order if required, preserving work that predates the feature.

## Known residuals

None from the approved specification. The Stage 4 test matrix and the Stage 7 final check results are scheduled deliverables.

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
