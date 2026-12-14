# Plan: Addressed edits of authored dynamic flows

**Date** 2026-12-14 · **Requirements source**: `docs/plan/lc4m-66/spec.md` · **Task**: lc4m-66 (batch lc4m-15.70, lc4m-15.71, lc4m-15.80)

## Summary

The spec (US-1…US-8, INV-1…INV-10, SC-001…SC-008) adds four writes and two input extensions to the dynamic view writes:
- `addViewChain` creates a chain statement at a statement boundary (US-1);
- chain objects become authored statements in `addViewFlow`, `addViewFlowPart` and the new `addView({ steps })` (US-2, US-7);
- `addViewChainSegment` and `removeViewChainSegment` insert and remove one hop and keep every surviving hop's contribution and effective direction (US-3, US-4, INV-3);
- `moveViewFlowPart` moves one alternative branch or one `catch` / `finally` handler with its comments, with presence checks and the released cleanup (US-5, US-6);
- every write works the same in the SDK, `apply` and the standalone CLI (US-8).

The approach reuses the released dynamic-view write pipeline in `LikeC4Mutator` (`src/mutator/mutator.ts`):
1. shape checks of the inputs (`flow-ops.ts`, a new `chain-ops.ts`), shared by the SDK and `validateMutation`;
2. view selection (`selectDynamicView`) and address resolution (`stepAt`, `stepPartAt`, `stepBoundary` in `view-address.ts`);
3. authored checks of every created or rebound hop (`checkViewStep`, and a per-hop check extracted from `checkActivatedStep`);
4. minimal text edits: generated chain text, token-range hop edits, or the released transfer/cleanup machinery of `moveViewStep` (`stepTransfer`, `planFlowRemoval`, `flowPartInsertionEdits`);
5. `writeViewEdits` with a post-write callback that checks contribution, direction (INV-3), presence (INV-4) and activation (INV-9) and restores on failure.

`addView({ steps })` writes the view, then each statement through the same private writers the single-statement operations use, inside one snapshot.

## Technical context

- One repository: `likec4-mutator` (TypeScript library and CLI), based on 0.23.0.
- LikeC4 / `@likec4/language-server` 1.60.0; Langium. No new dependency.
- Tests: Vitest through Progon on the test VMs; mutation testing with StrykerJS; commands from the `## Тестирование` section of `AGENTS.md`.
- `npm run build` (tsdown); `npm run lint` runs tsc over the sources and `tests/types` and checks `docs/likec4-coverage.md` against the grammar (`scripts/grammar-rules.ts`).
- No release in scope: CHANGELOG entries go under `[Unreleased]`.
- No multi-repo contracts; the work is one stream.

**Code anchors the plan reuses:**

| Area | File · symbol | Use |
| --- | --- | --- |
| Flow inputs | `src/mutator/flow-ops.ts` · `ViewFlowSpec`, `ViewFlowPartSpec`, `ViewFlowBodySpec`, `checkViewFlowSpec`, `checkViewFlowPartSpec`, `checkBody`, `checkStructuredStep`, `checkFlowPath`, `checkFlowAddress`, `renderViewFlow`, `renderBody`, `flowPartInsertionEdits` | The authored-statement dispatch, rendering inside flows, part insertion. |
| Step writes | `src/mutator/step-ops.ts` · `checkViewStep`, `stepText`, `insertStepEdits`, `stepInsertion`, `writtenStep`, `updateStepEdits` (pattern for token edits and `removed`), `stepTransfer`, `planFlowRemoval`, `flowRemoval`, `outerFlowRemovals`, `pathAfterFlowRemoval`, `keptBefore`, `validateStepTransfer`, `checkActivatedStep`, `isOwnBoundary`, `attachedStepStart` | Hop checks, insertion, transfer, cleanup. |
| Addresses | `src/mutator/view-address.ts` · `stepAt`, `stepPartAt`, `stepBoundary`, `requireDynamicView` | Chain, hop, part and boundary addresses with the released fields. |
| Read model | `src/query/view-index.ts` · `ViewStepStatementEntry`, `ViewStepSegment`, `ViewStepBlockPart` (`span`, `text`, `owner`); `src/query/view-resolver.ts` · `StepContribution` (`intrinsic`, `effective`, `activeContext`); `src/query/view-query.ts` · `buildViewSteps` (segment `direction`, LikeC4's call stack) | Contribution and effective direction before and after a write. |
| Codegen | `src/mutator/codegen.ts` · `generateStep`, `GenerateStepOpts`, `formatStepText`, `relationshipStyleEntries`, `generateFlowBlock` | Chain text. |
| Write path | `src/mutator/mutator.ts` · `addViewStep`, `addViewFlow`, `addViewFlowPart`, `writeFlowInsertion`, `validateActivatedViewSteps`, `moveViewStep`, `pairTransferredSteps`, `removeFlowContent`, `writeViewEdits`, `requireEditable`, `snapshot` / `restore`, `addView` | The shared write and restore discipline. |
| Transport | `src/mutations-file.ts` · `Mutation`, `MUTATION_FIELDS`, `validateMutation`, `mutationFieldPath`, `formChecks`, `pathAt`, `requireStepAddress`; `src/operations/run-operation.ts` · `runOperation`, `done`, `implicitFlowRemovalLines`; `src/cli/operation-commands.ts` (commands generated from `MUTATION_FIELDS`, `<op>: done`); `src/cli/read-commands.ts` · `EVERY_METHOD_CLASSIFIED` | New operations in `apply` and the CLI. |
| Oracle | `tests/helpers/likec4-model.ts` · `computedViews` | LikeC4's own computed view (SC-003). |

**LikeC4 1.60.0 facts used by the plan** (from `node_modules/@likec4/language-server/dist`):
- `model/parser/ViewsParser.mjs` · `recursiveParseStepSeries`: a chain returns no step when its first `Step` is not valid (`isValid`), when that `Step` is backward, or when any later `StepSeries` node is not valid; a later hop is returning when it reverses a pair still on the call stack (the read replicates this in `buildViewSteps`).
- `validation/dynamic-view.mjs`: `stepSingle` (every `Step`, so also a chain's first hop) reports an unresolved source or target and `Invalid parent-child relationship` for a distinct pair in one hierarchy; `stepSeries` (later hops) reports an unresolved target and a chain after a backward step, and no parent/descendant check.
- `validation/index.mjs` · `checksFromDiagnostics`: a node with an error diagnostic is invalid.
- The released `chainContributes` (`view-resolver.ts`) checks resolution and a backward first hop, not the parent/descendant rule of the first `Step`.

## Invariant gate

- [x] DEV_GUIDELINES and TEST_GUIDELINES are read; there is no TypeScript stack guideline.
- [x] Business errors → 422: not applicable (library and CLI, no HTTP). Rejections are `InvalidWriteError` with a field, as released.
- [x] Env without silent fallbacks: not applicable.
- [x] DB + external call → outbox: not applicable.
- [x] API changes → documentation: every SDK method ships its JSDoc in the commit that adds it (T003, T004, T005, T006, T008); the user guides, the CHANGELOG and the coverage matrix ship in the guide task of the same group (T007, T009), by the same executor, before the group closes.
- [x] Metrics, logs, secrets: not applicable.

## Public contract (decided here; the executor does not choose)

**Types** (exported from `src/index.ts`):
- `src/mutator/chain-ops.ts`:
  - `ViewChainSegmentSpec` = `Omit<ViewStepSpec, 'source' | 'direction'>` (a later segment: `target` and the optional step fields);
  - `ViewChainFirstSegmentSpec` = `Omit<ViewStepSpec, 'direction'>` (`source`, `target`, fields);
  - `ViewChainSpec { segments: [ViewChainFirstSegmentSpec, ViewChainSegmentSpec, ...ViewChainSegmentSpec[]] }`;
  - `ViewChainAddress { path: number[]; text?: string }` (insertion), `ViewChainSegmentAddress { path: number[]; segment: number; text?: string }` (removal).
- `src/mutator/flow-ops.ts`:
  - `ViewAuthoredStatement = ViewStepSpec | ViewChainSpec | ViewAuthoredFlowSpec`;
  - `ViewAuthoredFlowBodySpec`, `ViewAuthoredFlowPartSpec`, `ViewAuthoredFlowSpec`: the shapes of the released `ViewFlowBodySpec`, `ViewFlowPartSpec`, `ViewFlowSpec` with `statements: ViewAuthoredStatement[]`;
  - the released `ViewFlowBodySpec`, `ViewFlowBranchSpec`, `ViewFlowPartSpec`, `ViewFlowSpec` declarations are not changed; each is assignable to its authored counterpart.
- `ViewFlowPartMoveResult = ViewFlowRemovalResult` (`src/query/types.ts`).
- `AddViewOpts.steps?: ViewAuthoredStatement[]`; `AddUnnamedViewOpts` omits `steps`.

**SDK methods** (`LikeC4Mutator`):
- `addViewChain(id: ViewSelector, chain: ViewChainSpec, opts: { path?: number[] } = {}): ViewWriteResult`;
- `addViewChainSegment(id: ViewSelector, address: ViewChainAddress, at: number, segment: ViewChainFirstSegmentSpec | ViewChainSegmentSpec): ViewWriteResult`;
- `removeViewChainSegment(id: ViewSelector, address: ViewChainSegmentAddress): ViewWriteResult`;
- `moveViewFlowPart(id: ViewSelector, from: ViewFlowAddress, to: number[]): ViewFlowPartMoveResult`;
- `addViewFlow(id, path, flow: ViewAuthoredFlowSpec)`, `addViewFlowPart(id, path, part: ViewAuthoredFlowPartSpec)`: parameter types widened to the authored supersets.

**`apply` and the CLI.** One op per method under the same name, fields named as the SDK arguments: `addViewChain { id, chain, path? }`, `addViewChainSegment { id, address, at, segment }`, `removeViewChainSegment { id, address }`, `moveViewFlowPart { id, from, to }`, `addView.steps`. `MUTATION_FIELDS` kinds: `chain`, `address`, `segment`, `from`, `to`, `path`, `steps` are `json`; `at` is `number`. The CLI commands follow from the table (`add-view-chain`, `add-view-chain-segment`, `remove-view-chain-segment`, `move-view-flow-part`, `add-view --steps`). The internal `Mutation` interfaces of `addViewFlow` / `addViewFlowPart` take the authored types; they are not exported.

## Key design decisions

| Decision | Why | Rejected |
| --- | --- | --- |
| **Authored-statement dispatch** (one definition, T001/T003): an object with `keyword` is a flow, else one with `segments` is a chain, else a step. A chain object takes only `segments`; segment 0 takes `source`, `target` and the step fields; later segments take `target` and the step fields; `direction` is never accepted. A key outside the allowed set is rejected on `<field>.<key>` by the released `fields()` helper. | US-2 fixes the dispatch and the conflict fields (`<statement>.segments`, `flow.statements[0].source`); the released `fields()` gives exactly those. | A separate `type` discriminator (changes released inputs). |
| An unknown field of the operation's chain object is rejected on `chain.<key>`, as the spec's error field table names it (US-8, repair 1) and as US-2 and the released `fields()` name it. | One rule for the operation and for statements inside flows. | Bare `chain`. |
| **Chain text** (T002): segment 0 is `generateStep` (forward); each later segment is a new `generateChainHop` in `codegen.ts`: one space, the connector (`->`, `-[kind]->`, `.kind`), the target, the inline title, the body at the statement's indent + 2. The whole chain is one line apart from bodies. | The read and `updateViewStep` already treat this shape; `generateStep` normalisation (empty strings, Markdown title in the body, `kindForm` without `kind`) is reused. | Re-rendering the whole chain on hop edits (loses written text, INV-6). |
| **Hop authored check** (T002): `checkWrittenHop(view, sourceFqn, segmentNode, resolver, workspace, field)` is extracted from the loop of `checkActivatedStep` (which then calls it); it runs `checkViewStep` on the hop's final endpoints, kind, title and each body property, direction from the written connector. New hops are checked with `checkViewStep` on their input, direction `forward`. | One authored check for activated, created and rebound hops (INV-2); a kind on a later hop is accepted as `updateViewStep` accepts it. | A second copy of the hop checks. |
| **LikeC4 chain survival** (T002): `chainKeptByLikeC4(statement, view, resolver)` = the released `StepContribution.intrinsic(statement)` and, for the first hop, not a distinct parent/descendant pair (`stepSingle`); `chainEffective` adds the released `effective` of the parent. Used for the US-3/US-4 precondition, the INV-3 contribution and the US-1 created-chain check. The released `StepContribution` and the reads are not changed. | The spec's reference is LikeC4's validator and parser (Terms, US-3 `p → p.child → q`); changing `chainContributes` would change released read output (INV-7). | Changing `chainContributes`. |
| **Effective direction** (T002): `chainHopsAt(view, resolver, path)` walks `buildViewSteps(view, resolver)` to the statement at `path` and returns each hop's `direction`. INV-3 compares, for every surviving hop (index mapped through the edit), its direction and the chain's `chainEffective` before and after. | `buildViewSteps` already replicates LikeC4's call stack and reports a hop's direction regardless of presence, which is what Terms define for an inactive context. | A second implementation of the call stack. |
| **Hop insertion edits** (T004): at `0 < at ≤ n`, insert `generateChainHop(segment)` at the end of hop `at-1`; at `at = 0`, replace the first source token with `generateStep({ source, target, … })` (forward) so the old first connector now follows the new target. Nothing else is touched. | Only the following hop's source is rebound, and it is never written (INV-8 (b)). | Rewriting the following hop. |
| **Hop removal edits** (T005): hop `r > 0`: delete `[segments[r].offset, segments[r].end)` (connector, target, title, body, comments inside). Hop `0`: delete from the first source token to the start of hop 0's target token, and from that token's end to `segments[0].end`; the target token stays as the new first source. The removed hop's references are declared through the `removed` set and the edited ranges, as `updateStepEdits` declares a replaced connector. | US-4 and INV-8 (c)/(d) define exactly these deletions; one remaining hop then parses as a single `Step`. | Regenerating the remaining chain. |
| Check order of the hop writes (T004, T005), as `updateViewStep`: `id` (selection) → address (`address`, `path`, `segment`, `text`; a non-chain statement on `path`, resolved by `{ path }` before the segment) → the chain survives in LikeC4 before the write (`address`) → `at` → `segment` shape → new hop checks (`segment.<field>`) → rebound hop check (`at` / `segment`) → write → INV-3 and INV-9 on `at` / `segment`. | US-3/US-4 and the error table; one order in all transports after decoding. | Shapes before the address (differs from `updateViewStep`). |
| The insertion address `{ path, text? }` rejects a `segment` key on `address.segment` in every transport. | The bare SDK field `segment` names the inserted segment input. | Bare `segment` (ambiguous). |
| Field of a non-editable file for the new writes (decision of the lead: follow the closest released writer) — `addViewChain` on `chain` at the write (as `addViewStep` on `step`), `addViewChainSegment` and `moveViewFlowPart` on `id` right after selection (as `updateViewStep` / `moveViewStep`), `removeViewChainSegment` on `address` at the write (as `removeViewStep`), `addView` with `steps` as released `addView`. | Spec: "A non-editable file is rejected as by every released write". | One field for all. |
| **Part move** (T008): source by `stepPartAt` (fields of `removeViewFlowPart`, `from` in place of `address`), destination by `stepBoundary` (branch) or a `try` statement address (handler); cleanup by `planFlowRemoval(view, { part }, …, 'from', { parent, entry: part })`; the part's text carried by a range-based transfer generalised from `stepTransfer`; placed by `flowPartInsertionEdits` with the own-line rule; checked by a part-aware `pairTransferredSteps` (original range = `part.span`) and `validateActivatedViewSteps` on `to`. | Reuses `moveViewStep`'s transfer, cleanup, presence and activation checks (INV-4, INV-5, INV-9). | Remove + re-author (loses comments, US-5 goal). |
| **Own-line rule** (single definition, T008): a moved part always starts its own line. At the destination, when non-blank text other than a line comment follows the previous part's `}` on its line (`} finally {`, a statement), the insertion is `eol + indent + part` and the following text starts a new line at `indent`; otherwise the released `flowPartInsertionEdits` placement applies. At the source, a part that does not start its line is cut from the end of the previous part's `}` to its own end (trailing `//` included), keeping one space or the original separator before the following text. | Spec Edge cases: a trailing `//` of the moved part must not comment out `finally`; neighbours keep their text. | The released inline ` catch { … }` placement. |
| **`addView` with `steps`** (T006): after the released checks and the creation edit, inside one snapshot, each statement is written by the private writer the single-statement operation uses (`insertAuthoredStatement`, factored out of `addViewStep`, `addViewChain`, `addViewFlow`) at the default boundary `[view.steps.length]`, with field `steps[i]`; any error restores the snapshot. Statement shapes are checked for all statements before the creation edit. | Byte equivalence with creation + sequential appends holds by construction (US-7, D-5). | One combined generated body (a second placement path). |
| Допущение: `steps` is checked after the released creation-field checks (after `folder`): `steps` for a non-dynamic type or a non-array on `steps`, then each statement's shape on `steps[i]…`. | The spec does not order `steps` among the creation fields; appending keeps every released double-defect outcome. | Before `id`. |
| Допущение: a hop inserted inside a multi-line chain is written on the line of the previous hop (`generateChainHop` after its end). | The spec defines content, not layout. | Copying the following hop's line break. |
| Допущение: phases and priorities — US-1, US-2, US-3, US-4 → P1; US-5, US-6, US-7 → P2; guides and matrix → polish. | The spec gives no priority. | — |
| No `[TEST]` tasks: Stage 4 designs the tests; each task gate names the classes the test plan must cover. SC-007 (INV-10 regressions) is a gate class of T003, T004, T005 and T008. | A `[TEST]` task without matrix rows is a check violation. | Plan-owned test tasks. |
| SDK method and its `apply` / CLI op in one commit. | `EVERY_METHOD_CLASSIFIED` (`src/cli/read-commands.ts`) fails `tsc` for a public method that is not an op; a new `Mutation` member needs its `runOperation` case, `MUTATION_FIELDS` entry and `validateMutation` case. | SDK first, transport later. |

## Complexity Tracking

| Addition | Why | Without it |
| --- | --- | --- |
| `src/mutator/chain-ops.ts` | Chain types, shapes, checks, survival, directions, hop edits in one module. | Chain logic spread over `step-ops.ts` and `mutator.ts`. |
| `chainKeptByLikeC4` | LikeC4 drops a chain whose first `Step` is a parent/descendant pair; the released `intrinsic` does not see it. | `p → p.child → q` accepted as an addressed chain (US-3). |
| Range-based transfer (generalised `stepTransfer`) | A part's text is its `span`, not its node's CST (a handler's node covers previous parts). | Wrong carried text and reference pairing. |

No new dependency.

## Phases

### Phase Foundational (BLOCKING) — chain contract, rendering and hop semantics

### T001 · Chain and authored-statement types, shape checks
- Paths: `src/mutator/chain-ops.ts` (new: chain types, `checkViewChainSpec`, `checkChainSegmentInput`, `checkChainAddress`, `checkHopAddress`), `src/mutator/flow-ops.ts` (authored types, `checkAuthoredStatement`, `checkFlowAddress(value, field)`), `src/index.ts`, `tests/types/view-flow-contract.ts` (new).
- Requirements: US-1, US-2, US-7 (types), SC-008, ОСТ-2-2, ОСТ-2-3, ОСТ-2-4.
- Gate (class): every malformed chain, segment, address and authored statement is rejected on the field of its defect with the US-1/US-2 fields; the released flow, part and step inputs keep their fields; `tests/types/view-flow-contract.ts` compiles a consumer that discriminates step and flow in the released types and an authored input with a chain; `npm run build`, `npm run lint` green.

### T002 · Chain text, hop checks, LikeC4 survival and effective direction
- Paths: `src/mutator/codegen.ts` (`generateChainHop`), `src/mutator/chain-ops.ts` (`checkViewChain`, `renderViewChain`, `chainKeptByLikeC4`, `chainEffective`, `chainHopsAt`, `checkSurvivingHops`), `src/mutator/step-ops.ts` (`checkWrittenHop` extracted from `checkActivatedStep`).
- Requirements: US-1, US-3, US-4, INV-2, INV-3, SC-003, ОСТ-2-1.
- Gate (class): chain text reads back with the US-1 normalisation for every field and kind form; `checkActivatedStep` keeps its released behaviour; `chainKeptByLikeC4` agrees with LikeC4's computed view on unresolved hops, a backward first hop and a parent/descendant first hop; `checkSurvivingHops` rejects a changed direction or contribution and accepts a changed returning pair.

### Phase US-1 / US-2 / US-3 / US-4 / US-7 — chain and initial-flow authoring

### T003 · `addViewChain` and chains inside `addViewFlow` / `addViewFlowPart`
- Paths: `src/mutator/mutator.ts`, `src/mutator/flow-ops.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`.
- Requirements: US-1, US-2, US-8, INV-1, INV-2, INV-7, INV-9, INV-10, SC-001, SC-002, SC-004, SC-007, ОСТ-2-3, ОСТ-2-4, ОСТ-2-5.
- Gate (class): a chain at every boundary kind (root, flow body, part body, view without body, default) and inside every authored input; every US-1/US-2 rejection on its field in the three transports, including the double defect; contribution and activation on `chain` / the statement field; INV-10 behaviours of a created chain.

### T004 · `addViewChainSegment`
- Paths: `src/mutator/chain-ops.ts` (`insertHopEdits`), `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`.
- Requirements: US-3, US-8, INV-1, INV-3, INV-8, INV-9, INV-10, SC-001, SC-002, SC-003, SC-007, ОСТ-2-4.
- Gate (class): every boundary `0..n`, rebinding of the following hop only; INV-3 rejections on `at` for a changed direction (active and inactive context) and acceptance for a changed pair; precondition on `address`; new and rebound hop checks; references per INV-8 (b).

### T005 · `removeViewChainSegment`
- Paths: `src/mutator/chain-ops.ts` (`removeHopEdits`), `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`.
- Requirements: US-4, US-8, INV-1, INV-3, INV-8, INV-9, INV-10, SC-001, SC-002, SC-003, SC-007, ОСТ-2-1, ОСТ-2-4.
- Gate (class): removal of the first, a middle and the last hop, down to a single step; hop-0 deletion per INV-8 (d) with its body references gone; INV-3 rejections on `segment`; rebound hop checks; a single step address on `path`.

### T006 · `addView` with `steps`
- Paths: `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `tests/types/view-create-contract.ts`.
- Requirements: US-7, US-8, INV-1, INV-2, SC-001, SC-002, SC-004, ОСТ-2-6.
- Gate (class): byte equivalence with creation + sequential appends for steps, chains and flows with and without `autoLayout`; `steps: []`; a late rejection leaves every file unchanged in the SDK and in `apply` in both output modes; `steps[i]…` fields; `navigateTo` to the new view.

### T007 · Chain and `addView` steps guides, coverage matrix rows, CHANGELOG
- Paths: `docs/guides/dynamic-view-steps.md`, `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/write-behavior.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`.
- Requirements: US-8, SC-005, ОСТ-2-5, ОСТ-2-7.
- Gate (class): every chain op and `addView.steps` documented on the three surfaces with inputs, effects, rejection fields and outputs; matrix rows `StepSeries`, `SubflowStep`, `DynamicView`; `[Unreleased]` entries with lc4m-15.70 and lc4m-15.80; `npm run lint` green.

### Phase US-5 / US-6 — part move

### T008 · `moveViewFlowPart`
- Paths: `src/mutator/step-ops.ts` (range-based transfer, part-aware pairing), `src/mutator/flow-ops.ts` (`movedPartInsertionEdits`, own-line rule), `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`.
- Requirements: US-5, US-6, US-8, INV-1, INV-4, INV-5, INV-6, INV-9, INV-10, SC-001, SC-002, SC-003, SC-007, ОСТ-2-4, ОСТ-2-5.
- Gate (class): branch moves within and between alternatives, handler moves both ways with and without the other handler, `} finally {` layouts, comment ownership through cleanup, no-op moves, every `from` / `to` rejection, cleanup ledger and lines.

### T009 · Part move guides, coverage matrix rows, CHANGELOG
- Paths: `docs/guides/dynamic-view-steps.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/write-behavior.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`.
- Requirements: US-5, US-6, US-8, SC-005, SC-006.
- Gate (class): the move documented on the three surfaces; matrix rows `SubflowStep › when / if / else`, `AltSteps`, `TryBlock`, `CatchBlock`, `FinallyBlock`; `[Unreleased]` entry with lc4m-15.71; `npm run lint` green.

## Streams and groups

| Stream | Repository | Group | Tasks in order | Group rationale |
| --- | --- | --- | --- | --- |
| likec4-mutator | likec4-mutator | G-chain-contract | T001, T002 | Foundation of every chain write: types and shapes, then chain text, hop checks, LikeC4 survival and direction. Each later group depends only on it. |
| likec4-mutator | likec4-mutator | G-chain-writes | T003, T004, T005, T006, T007 | One mechanism: authoring and editing chains, and the initial flow of `addView`, which writes through the T003 chain and flow writers; T007 ships their guides and matrix rows. |
| likec4-mutator | likec4-mutator | G-part-move | T008, T009 | One mechanism: the part move on the released transfer and cleanup machinery, then its guides and matrix rows. No dependency on the chain foundation. |

## Dependencies and build order

- One stream; the groups run in the order above.
- G-chain-contract: T002 waits for T001.
- G-chain-writes: T003 waits for T001 and T002; T004 and T005 wait for T002; T006 waits for T001 and T003 (the private writers it composes); T007 waits for T003, T004, T005 and T006.
- G-part-move: T008 has no edge; T009 waits for T008.
- Shared files are edited in stream order, never in parallel:
  - `mutator.ts`, `mutations-file.ts`, `run-operation.ts`: T003, T004, T005, T006, T008;
  - `chain-ops.ts`: T001, T002, T004, T005;
  - `flow-ops.ts`: T001, T003, T008; `step-ops.ts`: T002, T008;
  - guides, matrix and `CHANGELOG.md`: T007, T009.

## Delivery strategy

- MVP is G-chain-contract plus T003. STOP & VALIDATE after T003 with the narrow unit run of the chain tests through Progon.
- Then T004 and T005 (STOP & VALIDATE on the hop tests), T006, T007.
- Then G-part-move; STOP & VALIDATE after T008.
- Full unit run on the final commit; mutation is the final gate on the whole diff, command from the project's `## Тестирование` section (SC-005, SC-006).

## Risks and rollback

- `chainKeptByLikeC4` is derived from the LikeC4 sources, not observed; T002's gate compares it with `computedViews`, and a disagreement is a spec-level stop.
- The hop edits could leave a reference unpaired by `writeViewEdits`; the guard fails loudly, and the gate covers every hop position with kinds and `navigateTo`.
- The own-line rule changes text around a moved handler; the gate covers each layout of Edge cases with read-back of both handlers.
- Rollback: one commit per task on the feature branch; revert the affected group. The released writes change only by extraction (`checkWrittenHop`, range-based transfer, `insertAuthoredStatement`), covered by the released tests.

## Known residuals

Every ОСТ-2 line of the spec is covered by tasks as an ordinary requirement:
- ОСТ-2-1 · MAJOR · fields of hop 0 on removal (US-4, INV-8) → T005 (deletion ranges, kept target token), T002 (hop checks).
- ОСТ-2-2 · MAJOR · compatibility of the released flow input types with the chain object → T001 (unchanged released declarations, authored supersets, `tests/types/view-flow-contract.ts`).
- ОСТ-2-3 · MAJOR · rejection fields of mixed statement objects → T001 (dispatch and `fields()`), T003 (wiring into the flow writers).
- ОСТ-2-4 · MAJOR · error field table → T001 (shape fields), T003, T004, T005, T006, T008 (`mutationFieldPath` per op, check order).
- ОСТ-2-5 · MAJOR · text output lines → T003, T008 (`done` lines), T007, T009 (guides).
- ОСТ-2-6 · MAJOR · late rejection of `apply` and SDK `addView` in both output modes → T006 (snapshot), T003 (batch atomicity gate).
- ОСТ-2-7 · MAJOR · last-round spec edits without critique → traced below; every listed id has a task.

## Spec traceability

| Spec id | Tasks |
| --- | --- |
| US-1 | T001, T002, T003 |
| US-2 | T001, T003 |
| US-3 | T002, T004 |
| US-4 | T002, T005 |
| US-5, US-6 | T008, T009 |
| US-7 | T001, T006, T007 |
| US-8 (transports, error fields, outputs) | T003, T004, T005, T006, T008 |
| US-8 (guides, changelog, matrix) | T007, T009 |
| INV-1 | T003, T004, T005, T006, T008 |
| INV-2 | T002, T003, T004, T005, T006 |
| INV-3 | T002, T004, T005 |
| INV-4, INV-5 | T008 |
| INV-6 | T004, T005, T008 |
| INV-7 | T001, T003 |
| INV-8 | T004, T005 |
| INV-9 | T003, T004, T005, T008 |
| INV-10 | T003, T004, T005, T008 |
| Integration points, D-1…D-5 | T001 (D-1), T004/T005 (D-2, D-3), T008 (D-4), T006 (D-5) |
| SC-001, SC-002 | T003, T004, T005, T006, T008 |
| SC-003 | T002, T004, T005, T008 |
| SC-004 | T003, T006 |
| SC-005 | T007, T009 |
| SC-006 | T009 (final mutation run after the last task) |
| SC-007 | T003, T004, T005, T008 |
| SC-008 | T001 |
| Edge cases | T004, T005 (chains), T008 (moves), T006 (`navigateTo` to the new view) |
| ОСТ-2-1…ОСТ-2-7 | see Known residuals |
