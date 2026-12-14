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
5. `writeViewEdits` with a post-write callback that checks contribution (the released `StepContribution`), direction (INV-3), presence (INV-4) and activation (INV-9) and restores on failure.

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
| Oracle | `tests/helpers/likec4-model.ts` · `computedViews`, `parsedViews` | LikeC4's computed view for presence, endpoints and activation; the `isBackward` of LikeC4's parsed chain for a hop's direction (SC-003). |

**LikeC4 1.60.0 facts used by the plan** (from `node_modules/@likec4/language-server/dist`):
- `model/parser/ViewsParser.mjs` · `recursiveParseStepSeries`: a chain is dropped when an endpoint does not resolve or its first connector is backward; a later hop is returning when it reverses a pair still on the call stack (the read replicates this in `buildViewSteps`).
- `validation/dynamic-view.mjs` reports `Invalid parent-child relationship` for a parent/descendant pair, but the diagnostic carries no AST node, so `checksFromDiagnostics` (`validation/index.mjs`) does not mark the step invalid and the parse keeps the chain; the computed view draws its edges (decision D49, `tests/query/view-steps-read.test.ts`). The released `chainContributes` (`view-resolver.ts`) matches this parse; the spec's Terms take the parse and computed view as the reference (repair 2).
- The computed view's edge direction follows the diagram's participant order, not the parse's call stack (`a → b → c → a`: parsed `c → a` forward, computed edge drawn back); a hop's direction is therefore observed through `parsedViews` (`isBackward`), as SC-003 requires.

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
| **Contribution** (T002): the released `StepContribution` — `intrinsic(statement)` for the US-3/US-4 precondition and the US-1 created-chain check, `effective(statement)` for the INV-3 contribution. A chain LikeC4 drops (an unresolved endpoint, a backward first connector) fails `intrinsic`; a hand-written parent/descendant chain passes it and may be edited, while the hops a write creates or rebinds pass INV-2 through `checkViewChain` / `checkWrittenHop`. | The spec's reference is LikeC4's parse and computed view (Terms, US-3, repair 2), which keep a parent/descendant chain (D49); the released `chainContributes` already implements it, and the reads stay unchanged (INV-7). | A separate survival check on LikeC4's validation diagnostics (diverges from the parse and from the reads). |
| **Effective direction** (T002): `chainHopsAt(view, resolver, path)` walks `buildViewSteps(view, resolver)` to the statement at `path` and returns each hop's `direction`. INV-3 compares, for every surviving hop (index mapped through the edit), its direction and the chain's released `effective` before and after. The tests check it against the `isBackward` of LikeC4's parsed chain, not the computed edge direction (SC-003). | `buildViewSteps` already replicates LikeC4's call stack and reports a hop's direction regardless of presence, which is what Terms define for an inactive context. | A second implementation of the call stack; the computed edge `dir` as the oracle. |
| **Hop insertion edits** (T004): at `0 < at ≤ n`, insert `generateChainHop(segment)` at the end of hop `at-1`; at `at = 0`, replace the first source token with `generateStep({ source, target, … })` (forward) so the old first connector now follows the new target. Nothing else is touched. | Only the following hop's source is rebound, and it is never written (INV-8 (b)). | Rewriting the following hop. |
| **Hop removal edits** (T005): hop `r > 0`: delete `[segments[r].offset, segments[r].end)` (connector, target, title, body, comments inside). Hop `0`: delete from the first source token to the start of hop 0's target token, and from that token's end to `segments[0].end`; the target token stays as the new first source. `removed` holds only the removed endpoint reference and the removed body's reference nodes, never a `Step` / `StepSeries` node (for a bracket kind it is the kind's holder and carries surviving references); the surviving hops' kinds, which the general reference snapshot does not carry, are compared before and after in both kind forms. | US-4 and INV-8 (c)/(d) define exactly these deletions; one remaining hop then parses as a single `Step`; the snapshot walk skips a removed node's whole subtree. | Regenerating the remaining chain; `updateStepEdits` as the exclusion model (it does not declare the replaced connector). |
| Check order of the hop writes (T004, T005), as `updateViewStep`: `id` (selection) → address (`address`, `path`, `segment`, `text`; a non-chain statement on `path`, resolved by `{ path }` before the segment) → the chain contributes intrinsically before the write (released `intrinsic`, `address`) → `at` → `segment` shape → new hop checks (`segment.<field>`) → rebound hop check (`at` / `segment`) → write → INV-3 and INV-9 on `at` / `segment`. | US-3/US-4 and the error table; one order in all transports after decoding. | Shapes before the address (differs from `updateViewStep`). |
| The insertion address `{ path, text? }` rejects a `segment` key on `address.segment` in every transport. | The bare SDK field `segment` names the inserted segment input. | Bare `segment` (ambiguous). |
| Field of a non-editable file for the new writes (decision of the lead: follow the closest released writer) — `addViewChain` on `chain` at the write (as `addViewStep` on `step`), `addViewChainSegment` and `moveViewFlowPart` on `id` right after selection (as `updateViewStep` / `moveViewStep`), `removeViewChainSegment` on `address` at the write (as `removeViewStep`), `addView` with `steps` as released `addView`. | Spec: "A non-editable file is rejected as by every released write". | One field for all. |
| **Part move** (T008): source by `stepPartAt` with the form fields of `removeViewFlowPart` (`from` in place of `address`) and every resolution miss rethrown on `from`; destination by `stepBoundary` (branch) or a `try` statement address (handler), every miss on `to`; cleanup by `planFlowRemoval(view, { part }, …, 'from', { parent, entry: part })`; the part's text carried by a range-based transfer generalised from `stepTransfer`; placed relative to an anchor taken in the original tree (the next kept part or the body boundary), with the result path computed separately (`pathAfterFlowRemoval`, `keptBefore`); checked by `pairTransferredSteps` with ranges of one class on both sides (the part `span` before and after) and `validateActivatedViewSteps` on `to`. | Reuses `moveViewStep`'s transfer, cleanup, presence and activation checks (INV-4, INV-5, INV-9); a handler node's CST starts at its `try`, and an index counted after the cut selects the wrong original part. | Remove + re-author (loses comments, US-5 goal); a post-cut index; the node CST on one side of the pairing. |
| **Own-line rule** (single definition, T008): a moved part always starts its own line. At the destination, when non-blank text other than a line comment follows the previous part's `}` on its line (`} finally {`, a statement), the insertion is `eol + indent + part` and the following text starts a new line at `indent`; otherwise the released `flowPartInsertionEdits` placement applies. At the source, an inline part is cut as its own range (trailing `//` included) plus only the horizontal whitespace on one side, keeping the original separator between the remaining neighbours; a `/* … */` between parts is never cut; the first inline branch has no previous part and is cut with the whitespace after it. | Spec Edge cases: a trailing `//` of the moved part must not comment out `finally`; neighbours keep their text (INV-6). | The released inline ` catch { … }` placement. |
| **`addView` with `steps`** (T006): after the released checks and the creation edit, inside one snapshot, each statement is written by the private writer the single-statement operation uses (`insertAuthoredStatement`, factored out of `addViewStep`, `addViewChain`, `addViewFlow`) at the default boundary `[view.steps.length]`, with field `steps[i]`; any error restores the snapshot. Statement shapes are checked for all statements before the creation edit. | Byte equivalence with creation + sequential appends holds by construction (US-7, D-5). | One combined generated body (a second placement path). |
| Допущение: `steps` is checked after every released creation check — the field checks through `folder`, the file choice, `target` / `extends` resolution and the `includes` checks — immediately before the creation edit is rendered: `steps` for a non-dynamic type or a non-array on `steps`, then each statement's shape on `steps[i]…`. | The spec does not order `steps` among the creation checks; appending keeps every released double-defect outcome (a defective `includes` with defective `steps` → `includes[i]`). | Before `id`; right after `folder`. |
| Допущение: a hop inserted inside a multi-line chain is written on the line of the previous hop (`generateChainHop` after its end). | The spec defines content, not layout. | Copying the following hop's line break. |
| Допущение: phases and priorities — US-1, US-2, US-3, US-4 → P1; US-5, US-6, US-7 → P2; guides and matrix → polish. | The spec gives no priority. | — |
| Static TS contracts (`tests/types/*.ts`) are not matrix rows: each is part of its task's `npm run lint` gate — `view-flow-contract.ts` in T001, `view-create-contract.ts` in T006, `tests/types/view-selector-contract.ts` (one `SelectingOp` entry per op) in T003, T004, T005, T008. | Decision of the lead (test-plan critique, finding 7): they compile, they do not run. | Matrix rows owned by a test task (two writers of one file). |
| No `[TEST]` tasks: Stage 4 designs the tests; each task gate names the classes the test plan must cover. SC-007 (INV-10 regressions) is split: T003 (chain from `addViewChain`: `updateViewStep`, `moveViewStep`, `removeViewStep`, `removedParallelBlocks`, `renameKind` / `renameView`), T004 (after `addViewChainSegment`: `updateViewStep`, `removeElement` with and without cascade, `renameElement`), T005 (after `removeViewChainSegment`: `moveElement`, `renameElement`, `removeViewStep`), T008 (moved part); each chain operation's result is covered by at least two scenarios. | A `[TEST]` task without matrix rows is a check violation; SC-007 requires the split. | Plan-owned test tasks. |
| **Transport outputs** (T003–T006, T008): the chain writes and a move without cleanup return no operation lines, so the standalone text is the generic fallback of `src/cli/operation-commands.ts`, which prints the camelCase op (`addViewChain: done`, `addViewChainSegment: done`, `removeViewChainSegment: done`, `moveViewFlowPart: done`); a move with cleanup prints only `implicitFlowRemovalLines`; `apply` prints the lines of each mutation before its summary. Each gate asserts SC-001 per channel (DSL and result) for every new op and extended input (`addViewFlow`, `addViewFlowPart` with a chain, `addView.steps`) and INV-1 for the standalone command in place and with `--output`. | US-8 fixes `<op>: done`; the released fallback already prints the op name. | A kebab-case line (needs a new CLI branch). |
| SDK method and its `apply` / CLI op in one commit. | `EVERY_METHOD_CLASSIFIED` (`src/cli/read-commands.ts`) fails `tsc` for a public method that is not an op; a new `Mutation` member needs its `runOperation` case, `MUTATION_FIELDS` entry and `validateMutation` case. | SDK first, transport later. |

## Complexity Tracking

| Addition | Why | Without it |
| --- | --- | --- |
| `src/mutator/chain-ops.ts` | Chain types, shapes, checks, survival, directions, hop edits in one module. | Chain logic spread over `step-ops.ts` and `mutator.ts`. |
| Surviving-kind comparison (T005) | The reference snapshot does not carry step kinds, and the removal must not exclude a `Step` / `StepSeries` holder from it. | A removed hop could silently rebind a remaining hop's kind. |
| Range-based transfer (generalised `stepTransfer`) and range-class pairing | A part's text is its `span`, not its node's CST (a handler's node starts at its `try`). | Wrong carried text and reference pairing. |

No new dependency.

## Phases

### Phase Foundational (BLOCKING) — chain contract, rendering and hop semantics

### T001 · Chain and authored-statement types, shape checks
- Paths: `src/mutator/chain-ops.ts` (new: chain types, `checkViewChainSpec`, `checkChainSegmentInput`, `checkChainAddress`, `checkHopAddress`), `src/mutator/flow-ops.ts` (authored types, `checkAuthoredStatement`, `checkFlowAddress(value, field)`), `src/index.ts`, `tests/types/view-flow-contract.ts` (new, static contract).
- Requirements: US-1, US-2, US-7 (types), INV-7, SC-008, ОСТ-2-2, ОСТ-2-3, ОСТ-2-4, ОСТ-3-8.
- Gate (class): the directly called shape checks and dispatcher reject every malformed chain, segment, address and authored statement on the field of its defect with the US-1/US-2 fields; the released flow, part and step inputs, still on the released dispatcher, keep their fields; `npm run build` green; `npm run lint` green, compiling `tests/types/view-flow-contract.ts` (SC-008). The recursive public-input gate is T003's.

### T002 · Chain text, hop checks and effective direction
- Paths: `src/mutator/codegen.ts` (`generateChainHop`), `src/mutator/chain-ops.ts` (`checkViewChain`, `renderViewChain`, `chainHopsAt`, `checkSurvivingHops`), `src/mutator/step-ops.ts` (`checkWrittenHop` extracted from `checkActivatedStep`).
- Requirements: US-1, US-3, US-4, INV-2, INV-3, SC-003, ОСТ-2-1, ОСТ-3-1, ОСТ-3-2.
- Gate (class): chain text reads back with the US-1 normalisation for every field and kind form; `checkActivatedStep` keeps its released behaviour; `chainHopsAt` agrees with the `isBackward` of LikeC4's parsed chain, including `a → b → c → a` where the computed edge is drawn back; the released `intrinsic` agrees with LikeC4's computed view (unresolved and backward-first chains dropped, a parent/descendant chain kept); `checkSurvivingHops` rejects a changed direction or contribution and accepts a changed returning pair.

### Phase US-1 / US-2 / US-3 / US-4 / US-7 — chain and initial-flow authoring

### T003 · `addViewChain` and chains inside `addViewFlow` / `addViewFlowPart`
- Paths: `src/mutator/mutator.ts`, `src/mutator/flow-ops.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `tests/types/view-selector-contract.ts`.
- Requirements: US-1, US-2, US-8, INV-1, INV-2, INV-6, INV-7, INV-8, INV-9, INV-10, SC-001, SC-002, SC-003, SC-004, SC-007, ОСТ-2-3, ОСТ-2-4, ОСТ-2-5, ОСТ-3-7, ОСТ-3-8.
- Gate (class): a chain at every boundary kind (root, flow body, part body, view without body, default) and inside every authored input, nested paths included (the recursive public-input gate); every US-1/US-2 rejection on its field in the three transports, including the double defect; contribution and activation on `chain` / the statement field; SC-001 per channel for `addViewChain`, `addViewFlow` and `addViewFlowPart` with a chain; INV-1 for the batch and the standalone command in both output modes; SC-007 share of a created chain.

### T004 · `addViewChainSegment`
- Paths: `src/mutator/chain-ops.ts` (`insertHopEdits`), `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `tests/types/view-selector-contract.ts`.
- Requirements: US-3, US-8, INV-1, INV-2, INV-3, INV-6, INV-8, INV-9, INV-10, SC-001, SC-002, SC-003, SC-007, ОСТ-2-4, ОСТ-3-1, ОСТ-3-7.
- Gate (class): every boundary `0..n`, rebinding of the following hop only; INV-3 rejections on `at` for a changed direction (active and inactive context) and acceptance for a changed pair; precondition on `address` only for a chain LikeC4 drops, a hand-written parent/descendant chain accepted; new and rebound hop checks; references per INV-8 (b); SC-001 per channel (`addViewChainSegment: done`); INV-1 standalone in both output modes; SC-007 share.

### T005 · `removeViewChainSegment`
- Paths: `src/mutator/chain-ops.ts` (`removeHopEdits`), `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `tests/types/view-selector-contract.ts`.
- Requirements: US-4, US-8, INV-1, INV-2, INV-3, INV-6, INV-8, INV-9, INV-10, SC-001, SC-002, SC-003, SC-007, ОСТ-2-1, ОСТ-2-4, ОСТ-3-1, ОСТ-3-5, ОСТ-3-7.
- Gate (class): removal of the first, a middle and the last hop, down to a single step (`StepSeries` → `Step`); hop-0 deletion per INV-8 (d) with its body references gone; remaining endpoints, kinds (bracket and dot form) and `navigateTo` keep their targets; INV-3 rejections on `segment`; rebound hop checks; precondition as T004; a single step address on `path`; SC-001 per channel (`removeViewChainSegment: done`); INV-1 standalone in both output modes; SC-007 share.

### T006 · `addView` with `steps`
- Paths: `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `tests/types/view-create-contract.ts`.
- Requirements: US-7, US-8, INV-1, INV-2, INV-6, INV-7, INV-8, INV-9, SC-001, SC-002, SC-004, ОСТ-2-6, ОСТ-3-7.
- Gate (class): byte equivalence with creation + sequential appends for steps, chains and flows with and without `autoLayout`; `steps: []`; a late rejection leaves every file unchanged in the SDK, in `apply` and in the standalone command, each in both output modes; `steps[i]…` fields; `navigateTo` to the new view; SC-001 per channel for `addView.steps`; released `addView` unchanged without `steps` (INV-7).

### T007 · Chain and `addView` steps guides, coverage matrix rows, CHANGELOG
- Paths: `docs/guides/dynamic-view-steps.md`, `docs/guides/views.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/write-behavior.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`.
- Requirements: US-8, SC-005, ОСТ-2-5, ОСТ-2-7.
- Gate (class): every chain op and `addView.steps` documented on the three surfaces with inputs, effects, rejection fields and outputs; matrix rows `StepSeries`, `SubflowStep`, `DynamicView`; `[Unreleased]` entries with lc4m-15.70 and lc4m-15.80; `npm run lint` green.

### Phase US-5 / US-6 — part move

### T008 · `moveViewFlowPart`
- Paths: `src/mutator/step-ops.ts` (range-based transfer, part-aware pairing), `src/mutator/flow-ops.ts` (`movedPartInsertionEdits`, own-line rule), `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/query/types.ts` (`ViewFlowPartMoveResult`), `src/index.ts`, `tests/types/view-selector-contract.ts`.
- Requirements: US-5, US-6, US-8, INV-1, INV-4, INV-5, INV-6, INV-8, INV-9, INV-10, SC-001, SC-002, SC-003, SC-007, ОСТ-2-4, ОСТ-2-5, ОСТ-3-3, ОСТ-3-4, ОСТ-3-6, ОСТ-3-7.
- Gate (class): branch moves within and between alternatives, forward and backward through neighbours, handler moves both ways with and without the other handler; the first inline branch, `} finally {` layouts and a `/* … */` separator kept; references in both handlers with the same spelling at neighbours and in a shared file; comment ownership through cleanup; no-op moves; every `from` / `to` rejection, resolution misses on `from` / `to` in all transports; SC-001 with cleanup, without and no-op (text, JSON, `apply` line order); INV-1 standalone in both output modes.

### T009 · Part move guides, coverage matrix rows, CHANGELOG
- Paths: `docs/guides/dynamic-view-steps.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/write-behavior.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`.
- Requirements: US-5, US-6, US-8, SC-005, SC-006.
- Gate (class): the move documented on the three surfaces; matrix rows `SubflowStep › when / if / else`, `AltSteps`, `TryBlock`, `CatchBlock`, `FinallyBlock`; `[Unreleased]` entry with lc4m-15.71; `npm run lint` green.

## Streams and groups

| Stream | Repository | Group | Tasks in order | Group rationale |
| --- | --- | --- | --- | --- |
| likec4-mutator | likec4-mutator | G-chain-contract | T001, T002 | Foundation of every chain write: types and shapes, then chain text, hop checks and direction. G-chain-writes depends on it; G-part-move depends only on T001 (`checkFlowAddress(value, field)`). |
| likec4-mutator | likec4-mutator | G-chain-writes | T003, T004, T005, T006, T007 | One mechanism: authoring and editing chains, and the initial flow of `addView`, which writes through the T003 chain and flow writers; T007 ships their guides and matrix rows. |
| likec4-mutator | likec4-mutator | G-part-move | T008, T009 | One mechanism: the part move on the released transfer and cleanup machinery, then its guides and matrix rows. Depends on the foundation only through T001 (`checkFlowAddress(value, field)`, used with `from`). |

## Dependencies and build order

- One stream; the groups run in the order above.
- G-chain-contract: T002 waits for T001.
- G-chain-writes: T003 waits for T001 and T002; T004 and T005 wait for T002; T006 waits for T001 and T003 (the private writers it composes); T007 waits for T003, T004, T005 and T006.
- G-part-move: T008 waits for T001 (it calls `checkFlowAddress(value, 'from')`, whose field parameter T001 introduces); T009 waits for T008.
- Shared files are edited in stream order, never in parallel:
  - `mutator.ts`, `mutations-file.ts`, `run-operation.ts`: T003, T004, T005, T006, T008;
  - `chain-ops.ts`: T001, T002, T004, T005;
  - `flow-ops.ts`: T001, T003, T008; `step-ops.ts`: T002, T008;
  - `tests/types/view-selector-contract.ts`: T003, T004, T005, T008 (each adds its op to `SelectingOp`);
  - guides, matrix and `CHANGELOG.md`: T007, T009.

## Delivery strategy

- MVP is G-chain-contract plus T003. STOP & VALIDATE after T003 with the narrow unit run of the chain tests through Progon.
- Then T004 and T005 (STOP & VALIDATE on the hop tests), T006, T007.
- Then G-part-move; STOP & VALIDATE after T008.
- SC-005 and SC-006 belong to the final check of the whole batch, after T009: full unit run on the final commit and `npm run lint`, then mutation on the whole diff, commands from the project's `## Тестирование` section.

## Risks and rollback

- The released `chainContributes` and `buildViewSteps` are the contribution and direction references; T002's gate compares them with LikeC4's computed view (presence) and parsed `isBackward` (direction), and a disagreement is a spec-level stop.
- The hop edits could leave a reference unpaired by `writeViewEdits`, or change a kind the snapshot does not carry; the guard and the T005 kind comparison fail loudly, and the gates cover every hop position with both kind forms and `navigateTo`.
- The own-line rule and the inline cut change text around a moved part; the gate covers each layout of Edge cases, the first inline branch and a `/* … */` separator, with read-back of every part.
- Rollback: one commit per task on the feature branch; revert the affected group. The released writes change only by extraction (`checkWrittenHop`, range-based transfer, `insertAuthoredStatement`), covered by the released tests.

## Known residuals

The ОСТ-2 lines of the spec are closed by plan critique round 1 (stage 3): ОСТ-2-2, ОСТ-2-3, ОСТ-2-6 found clean; ОСТ-2-1, ОСТ-2-4, ОСТ-2-5, ОСТ-2-7 confirmed and absorbed into findings 5, 6, 7 and 2–5, 7, fixed by this round:
- ОСТ-2-1 · MAJOR · fields of hop 0 on removal → closed (round 1, finding 5) → T005.
- ОСТ-2-2 · MAJOR · compatibility of the released flow input types with the chain object → closed (round 1, clean) → T001.
- ОСТ-2-3 · MAJOR · rejection fields of mixed statement objects → closed (round 1, clean) → T001, T003.
- ОСТ-2-4 · MAJOR · error field table → closed (round 1, finding 6) → T001, T003, T004, T005, T006, T008.
- ОСТ-2-5 · MAJOR · text output lines → closed (round 1, finding 7) → T003, T008, T007, T009.
- ОСТ-2-6 · MAJOR · late rejection of `apply` and SDK `addView` in both output modes → closed (round 1, clean) → T006, T003.
- ОСТ-2-7 · MAJOR · last-round spec edits without critique → closed (round 1, findings 2–5, 7).

Open after round 1 (no further plan critique):
- ОСТ-3-1 · BLOCKER · лимит владельца · этап 3, круг 1 · LikeC4 keeps a parent/descendant chain; the drop rule and the precondition follow the released `StepContribution`, `chainKeptByLikeC4` removed (T002, T004, T005) → носитель: критика тест-плана
- ОСТ-3-2 · MAJOR · лимит владельца · этап 3, круг 1 · a hop's direction is checked against the parsed `isBackward`, not the computed edge `dir`, with the `a → b → c → a` case (T002, T003, T004, T005) → носитель: критика тест-плана
- ОСТ-3-3 · MAJOR · лимит владельца · этап 3, круг 1 · reference pairing of a moved part uses the part `span` on both sides; gate with references in both handlers, same spelling at neighbours, shared file (T008) → носитель: критика тест-плана
- ОСТ-3-4 · MAJOR · лимит владельца · этап 3, круг 1 · insertion anchor in the original tree, result path computed separately, cut limited to own range and separator; first inline branch, forward/backward moves, `/* … */` kept (T008) → носитель: критика тест-плана
- ОСТ-3-5 · MAJOR · лимит владельца · этап 3, круг 1 · hop removal excludes only removed endpoint/body nodes, surviving kinds compared in both forms, `StepSeries` → `Step` (T005) → носитель: критика тест-плана
- ОСТ-3-6 · MAJOR · лимит владельца · этап 3, круг 1 · part-address resolution misses on `from`, destination misses on `to`, the same in SDK, `apply`, CLI (T008) → носитель: критика тест-плана
- ОСТ-3-7 · MAJOR · лимит владельца · этап 3, круг 1 · camelCase `<op>: done`; SC-001 per op, extended input and channel; T008 with cleanup, without, no-op; INV-1 standalone in both output modes; SC-007 split with at least two per chain-op result; SC-005/SC-006 to the final check (T003–T009) → носитель: критика тест-плана
- ОСТ-3-8 · MAJOR · лимит владельца · этап 3, круг 1 · T001 gate limited to the directly called dispatcher and shapes and the released typing; recursive public-input gate in T003 (T001, T003) → носитель: критика тест-плана
- ОСТ-3-9 · MAJOR · правка последнего круга без критики · T001, T002, T003, T004, T005, T006, T007, T008, T009, Technical context, Key design decisions, Complexity Tracking, Streams and groups, Delivery strategy, Risks, Spec traceability, skeleton.json (G-chain-contract rationale, T002 title), blocks/terms.md, blocks/us-3.md → носитель: критика тест-плана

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
| INV-6 | T003, T004, T005, T006, T008 |
| INV-7 | T001, T003, T006 |
| INV-8 | T003, T004, T005, T006, T008 |
| INV-9 | T003, T004, T005, T008 (T006: activation of stationary content unreachable in a new view; its statements go through the T003 writers) |
| INV-10 | T003, T004, T005, T008 |
| Integration points, D-1…D-5 | T001 (D-1), T004/T005 (D-2, D-3), T008 (D-4), T006 (D-5) |
| SC-001, SC-002 | T003, T004, T005, T006, T008 |
| SC-003 | T002, T003, T004, T005, T008 |
| SC-004 | T003, T006 |
| SC-005 | final check of the batch after T009 (matrix check prepared by T007, T009) |
| SC-006 | final check of the batch after T009 (mutation run on the whole diff) |
| SC-007 | T003, T004, T005 (split, at least two per chain-op result), T008 |
| SC-008 | T001 (`tests/types/view-flow-contract.ts`, static gate `npm run lint`) |
| Edge cases | T004, T005 (chains), T008 (moves), T006 (`navigateTo` to the new view) |
| ОСТ-2-1…ОСТ-2-7, ОСТ-3-1…ОСТ-3-9 | see Known residuals |
