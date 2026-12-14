# Addressed edits of authored dynamic flows

**Task** lc4m-66 (batch lc4m-15.70, lc4m-15.71, lc4m-15.80) · **Base** 0.23.0 (b6daf1e) · **Status** READY-FOR-PLANNING (лимит владельца) · **Date** 2026-12-14
**Affects** rebaseandpanic/likec4-mutator (SDK, standalone CLI, `apply` batch, guides, coverage matrix) · **Type** feature · **Based on** the released dynamic step and flow writes (`addViewStep`, `updateViewStep`, `moveViewStep`, `removeViewStep`, `addViewParallel`, `addViewFlow`, `addViewFlowPart`, `updateViewFlow`, `updateViewFlowPart`, `removeViewFlowPart`) and `addView`.

## Problem and goal

The reads report a dynamic view's written flow as a tree: chains with ordered segments, flows with statements, alternatives and tries with ordered parts. The writes stop short of three edits a caller needs.

- A chain `a -> b -> c` can be read, patched hop by hop and moved or removed as a whole, but no write creates one, and a hop cannot be added to or removed from an existing chain. Authored step objects always become single steps.
- A branch of an alternative or a handler of a try can be inserted, retitled and removed, but not moved: reordering branches or carrying a `catch` to another `try` means removing and re-authoring the part, which loses its comments and exact text and repeats every check by hand.
- `addView` writes a dynamic view without steps. A caller creating a view with its flow needs several calls, and a failure after the first leaves a view the caller did not want.

The goal is a set of addressed writes for these three edits, checked as the released writers check authored content, with the same behaviour in the SDK, the standalone CLI and `apply`, and no change to released operations other than the additions listed in INV-7.

## Scope

**In scope.**
- Creating a chain statement at a statement boundary, as its own operation and as an authored statement inside every structured authoring input: the statements of a new flow and of a new part, and the initial flow of a new dynamic view. (US-1, US-2)
- Inserting one hop into an existing chain at any hop boundary. (US-3)
- Removing one hop of an existing chain while keeping the chain continuous. (US-4)
- Moving one branch of an alternative to a branch boundary of the same or another alternative of the same view, and moving one `catch` or `finally` to another `try` of the same view that has no handler of that keyword. (US-5, US-6)
- Creating a dynamic view with an initial authored flow in one atomic write. (US-7)
- The same operations in the standalone CLI and in `apply`. (US-8)
- The guides, the changelog and the grammar coverage matrix rows `StepSeries`, `SubflowStep` (and its `when` / `if` / `else` row), `AltSteps`, `TryBlock`, `CatchBlock`, `FinallyBlock` and `DynamicView`. (US-8)

**Out of scope.**
- Reordering the parts of one `try` and moving a `try` primary: the grammar fixes `try → catch → finally`, and the primary moves with its `try` through the released `moveViewStep`.
- Changing a part's keyword (`if` to `else`, `catch` to `finally`) or a flow's keyword.
- Moving parts or chains between views.
- Chains in `addViewParallel`: its `statements` are addresses of existing statements and its `steps` stay step objects; grouping chains into a parallel block by this call is unchanged.
- Patching a hop's endpoints or direction in place: still rejected by `updateViewStep`. The new hop writes rebind one endpoint of one neighbour only as US-3 and US-4 define.
- Removing a whole chain, a single step or a flow: the released `removeViewStep` keeps that role.
- Changes to the released operations, their inputs, outputs or error fields other than INV-7.

**Deliberately deferred.** None.

## Terms

- **Hop** — one segment of a chain, as the read reports it: hop `i` goes from the target of hop `i-1` (for hop 0, from the chain's written source) to its own written target. A chain of `n` hops has `n ≥ 2`.
- **Hop boundary** — an integer `at` with `0 ≤ at ≤ n`: the position before hop `at`, or after the last hop when `at = n`.
- **Effective direction** — the direction LikeC4 computes for a hop: forward, or returning (read as `direction: 'backward'` with a forward written connector). LikeC4 marks a later hop returning when it reverses a pair still open earlier in the chain; which earlier pair it reverses is not part of this contract. The direction is a property of the written chain alone: for a chain whose context does not contribute (for example a handler of a `try` with an empty primary), it is the direction LikeC4 would compute if the context contributed, which is what the reads report for its written segments.
- **Contribution** — whether a step or hop is present in the computed view, taking every ancestor into account. **Intrinsic contribution** is the same without ancestors. The reference for both is LikeC4 1.60.0's parse and computed view, not its validation diagnostics: a chain with an unresolved endpoint, or whose first connector is backward, is dropped as a whole; a chain with a parent/descendant pair is kept and contributes despite LikeC4's validation error (as the released reads already report, decision D49). A successful parse of the file does not by itself prove contribution. The authored-content check that rejects a parent/descendant pair (INV-2) applies to the hops a write creates or rebinds, not to contribution.
- **Activated content** — written steps and hops, moved or not, whose context was not active before a write and is active after it (for example, the handlers of a `try` whose primary starts to contribute).
- **Authored statement** — one element of a `statements` list or of `addView`'s `steps`: a step object, a chain object or a flow object (US-2).
- **Surviving hop** — a hop of the edited chain that the write neither inserts nor removes.

## Scenarios and acceptance

### US-1 · Create a chain statement · lc4m-15.70

The caller creates a chain at a statement boundary of a dynamic view by giving a chain object `{ segments }` and an optional boundary `path`. `segments` has at least two elements. The first gives `source` and `target`; every later one gives `target` only; its source is the previous target. Each segment accepts the optional step fields the released step writes accept for a hop (`kind` with `kindForm`, `title`, `description`, `technology`, `notes`, `notation`, `navigateTo`, `color`, `line`, `head`, `tail`). No segment takes `direction`: the first connector is always written forward, and the effective direction of every later hop is the one LikeC4 computes.

The boundary follows `addViewStep`: `path` is a statement boundary in any written body (root, flow body, part body); without `path` the chain goes right after the last top-level step statement; a view without a body gets one.

**Acceptance.**
- After the write the view reads back one new chain statement at the requested position with the requested hops: source and targets, and each given field as the released step writer writes and the read reports it (the same normalization as `addViewStep`: a `kindForm` without `kind` writes nothing, empty body strings the step writer omits are omitted, a Markdown title is read in the body); each hop has the effective direction LikeC4 computes; every other statement keeps its source text.
- Each hop is checked as an authored step at its place, as the released writers check a hop whose written connector is forward: endpoints resolve in the view's document scope (written reference or canonical imported identity, as the released step writes accept them); a parent and its descendant are rejected; an undeclared kind, a `navigateTo` that is not a dynamic view, an invalid style value and an unrepresentable text are rejected. A `kind` on a later hop is accepted whether LikeC4 computes it forward or returning, as the released reads, `updateViewStep` and LikeC4 accept a typed returning hop; the restriction on a kind applies only to a step written with `<-`, which a chain never writes.
- The chain must contribute on its own (intrinsic contribution), as each new flow and part of `addViewFlow` must: a chain LikeC4 would drop is rejected on the chain field (`chain` for the operation, the statement's field inside a flow or `addView` input).
- Activated content (INV-9) is checked on `chain`.
- Check order follows the released writers. SDK: the view selector `id` (form, then resolution), then the shape of the chain object, then the checks against the view, as `addViewStep` does. `apply` and the standalone command decode and shape-check the whole input before any file is loaded, as they do for every operation, then the library runs. So with an unknown view and `{ segments: [] }` the SDK rejects on `id`, `apply` on `mutations[i].chain.segments` and the standalone command on `--chain.segments`. A malformed chain object (not an object, `segments` not an array, fewer than two segments, an unknown field, `source` on a later segment, `direction` anywhere) is rejected on the field of the defect.
- Errors name the field of the defect: `chain.segments[i].<field>` for the operation, `<statements path>.segments[i].<field>` inside a flow or `addView` input (US-2, US-7); the batch and the standalone command add their usual prefixes (US-8).

### US-2 · Chains inside authored flows · lc4m-15.70

Wherever an authored statement is accepted — `statements` of a flow and of every part given to `addViewFlow`, the `statements` of `addViewFlowPart`, and `addView`'s `steps` (US-7) — a chain object is accepted next to step objects and flow objects. An authored statement is a flow object when it has `keyword` (as released), otherwise a chain object when it has `segments`, otherwise a step object. Released inputs keep their rejection fields: an object with `keyword` and step fields is still checked as a flow and rejected on the first unsupported field (`flow.statements[0].source`). The conflicts `segments` introduces are rejected the same way, on the unsupported field: `segments` next to `keyword` on `<statement>.segments`, a step field next to `segments` on that field (`flow.statements[0].source` for `{ segments: [...], source: 'a' }`).

**Acceptance.** A chain inside a new flow is written as a chain statement at its position and checked by US-1 with the effective context of that position: its contribution counts toward the contribution the released flow writes require of each new flow and part. The released checks of the surrounding flow input (shape, keywords, parallel nesting, contribution of each flow and part) are unchanged.

### US-3 · Insert one hop into a chain · lc4m-15.70

The caller addresses a chain statement (`{ path, text? }`, `text` being the exact statement text as read) and gives a hop boundary `at` and a segment object.

- At `at = 0` the segment gives `source` and `target`: the new hop goes from `source` to `target` and becomes the chain's first hop.
- At `0 < at ≤ n` the segment gives `target` only: the new hop goes from the target of hop `at-1` to `target`.
- In both cases, when a hop follows the new one (old hop `at` for `at < n`), it now starts at the new hop's target; its own target and fields stay. This is the only endpoint the write rebinds. At `at = 0` the chain's previous written source is replaced; a caller keeping it gives it as the segment's `target`.

**Acceptance.**
- The chain reads back with `n+1` hops in the requested order; the new hop carries the given fields (US-1 normalization); every other hop keeps its fields and written text, except the rebound source of the following hop, which appears only as the previous hop's target in the chain's written form.
- The new hop is checked as an authored hop at the chain's place (US-1 checks, final endpoints), rejected on `segment.<field>`; the rebound following hop is checked the same way with its new source, rejected on `at`.
- INV-3 holds for every surviving hop, the rebound one included, rejected on `at`. Examples the tests fix: in `a → b → c → b → a` (hops 2 and 3 returning), inserting at `at = 1` a hop to `x` gives `a → b → x → c → b → a`, where `c → b` is computed forward — rejected on `at`; an insertion after which every surviving hop keeps its direction, even if a returning hop now reverses a different earlier pair, is accepted (INV-3 compares direction, not the pair).
- The addressed chain must contribute intrinsically before the write (as LikeC4 reads it); a chain LikeC4 drops (for example `a → missing → c`) is rejected on `address`, and such a chain is repaired by removing or rewriting the statement. A hand-written chain with a parent/descendant pair (`p → p.child → q`) contributes and may be edited, while the hops the write creates or rebinds still pass INV-2. A chain under an inactive ancestor may be edited; its effective contribution stays as it was (INV-3).
- Rejection fields follow the error field table (US-8).

### US-4 · Remove one hop of a chain · lc4m-15.70

The caller addresses one hop of a chain (`{ path, segment, text? }`, `text` being the exact hop text as read, as for `updateViewStep`). The chain stays continuous:

- removing hop 0 (`a -> b` in `a -> b -> c`) makes the chain start at `b`;
- removing a hop `x -> y` in the middle makes the next hop `y -> z` go from `x`, with its own target and fields;
- removing the last hop removes the tail.

When one hop remains, the statement is written as a single step with that hop's endpoints and fields; it is written forward, so INV-3 rejects the write if that hop was returning.

**Acceptance.**
- The chain (or the single step) reads back with the remaining hops in order, each with its fields; every remaining hop's written text is kept. Removing a middle or the last hop deletes that hop's connector, target and body and writes nothing new; removing hop 0 deletes the first source, the first connector and hop 0's kind, title and body (its `navigateTo` and other body references included); only hop 0's target token stays, as the chain's written source, unchanged (INV-8). Example the tests fix: removing hop 0 of `a -> b 'old' { navigateTo v } -> c 'keep'` gives the single step `b -> c 'keep'`, and the reference to `v` is gone.
- The rebound hop is checked as an authored hop with its final endpoints (US-1 checks), rejected on `segment` (for example removing hop 1 of `q → a → x → a.child` leaves the parent/descendant pair `a → a.child`).
- INV-3 holds for every surviving hop, rejected on `segment`. Examples the tests fix: removing hop 0 of `a → b → c → a → b → a` gives `b → c → a → b → a`, where the last hop still returns (now reversing a later pair) and every other surviving hop stays forward — accepted; removing hop 0 of `a → b → a` would leave the single step `b → a` written forward although that hop was returning — rejected on `segment`.
- The addressed chain must contribute intrinsically before the write, as in US-3, else rejected on `address`.
- A hop of a single step cannot be addressed: a single step is removed with `removeViewStep`. Other rejection fields follow the error field table (US-8).
- The statement never disappears, so the write performs no flow cleanup and reports none.

### US-5 · Move a branch of an alternative · lc4m-15.71

The caller addresses one branch (`if`, `when` or `else`) of an alternative (`{ path, text? }`, `text` being the part's exact keyword-to-brace text as read) and gives a destination `to`: a branch boundary of any alternative of the same view — the alternative's address followed by an index from `0` to its number of branches. Both addresses are read before the edit.

**Acceptance.**
- The branch reads back at the destination with its keyword, title, body and the comments attached to it, under the preservation rules of INV-6; the source and destination alternatives keep every other branch and their comments. Moving to either boundary adjacent to the branch in its own alternative changes nothing and reports no changed file.
- A destination inside the moved branch (an alternative nested in it), a destination that is not a branch boundary (a statement boundary, a try, a step), and a source that is not a branch of an alternative (a misplaced loose branch, which the released `moveViewStep` repairs; a try part; a statement) are rejected on `to` or `from` respectively.
- INV-4, INV-5 and INV-9 hold: for example moving a contributing branch into an empty alternative that is the primary of `try { alt { } } catch { missing -> d }` activates the handler, which is rejected on `to`; the same move with a valid handler succeeds. An alternative left with no written branch is removed and reported in `implicitFlowRemovals` with the cleanup rules of the released removals, which may remove an emptied parent in turn; a source alternative that would keep written branches but lose its contribution is rejected on `from`.

### US-6 · Move a handler to another try · lc4m-15.71

The caller addresses a `catch` or `finally` part (`{ path, text? }`) and gives as `to` the address of another `try` of the same view that has no handler of that keyword. The handler is placed by the grammar's order: a `catch` before an existing `finally`, a `finally` last.

**Acceptance.**
- The handler reads back in the destination `try` with its keyword, title, body and attached comments; the source `try` keeps its primary and its other handler.
- A destination that already has a handler of that keyword, a destination that is not a `try` (a branch boundary, a statement, a part), the handler's own `try`, a destination inside the moved handler (a `try` nested in it), and a source that is not a handler (a primary, a branch, a statement) are rejected on `to` or `from` respectively.
- Tests cover a move in both directions between two tries, with and without the other handler present in source and destination, and with a destination primary that does not contribute.
- INV-4, INV-5 and INV-9 hold. A handler whose content contributed and whose destination `try` would not let it contribute (a destination primary that does not contribute) is rejected on `to`.

### US-7 · Create a dynamic view with its initial flow · lc4m-15.80

`addView` accepts `steps` for a dynamic view: an array of authored statements (US-2) written in the given order into the new view's body.

**Acceptance.**
- The result reads, byte for byte, as the result of `addView` without `steps` followed by appending each statement, in order, with the released single-statement writers and their default placement (`addViewStep` for a step, the US-1 chain write for a chain, `addViewFlow` for a flow): the first statement goes where `addViewStep` puts the first step of a view with the same creation fields (at the end of the body, before an `autoLayout` rule that ends it), each later one right after the previous.
- Every statement is checked as that writer checks it at its position, in the new view's file and document scope and with the view's other creation fields; a `navigateTo` naming the new view's own id resolves to the new view. Any rejection leaves every loaded file unchanged and names `steps[i]` followed by the field path inside the statement (`steps[1].parts[0].statements[2].segments[1].kind`).
- `steps: []` for a dynamic view is the same as omitting `steps`. `steps` given for an element or deployment view, `[]` included, is rejected on `steps`; a non-array `steps` is rejected on `steps`.
- An unnamed view cannot be dynamic (released rule); `steps` is therefore only reachable with an id.

### US-8 · Transports, guides and matrix · lc4m-15.70, lc4m-15.71, lc4m-15.80

**Acceptance.**
- Every new operation and the new `addView` field write the same text in the SDK, in `apply` (`mutations.json`) and in the standalone CLI, and reject with the same detail on the same field, rendered by the transport (`mutations[i].<field>` in a batch, `--<flag>.<rest>` in the standalone command, as the released commands render it).
- The standalone commands are named by the operation in kebab-case (`add-view-chain`, `add-view-chain-segment`, `remove-view-chain-segment`, `move-view-flow-part`) and take each object, list or number input as the JSON value of its flag (`--chain`, `--path`, `--address`, `--at`, `--segment`, `--from`, `--to`; `add-view --steps`), as the released flow and step commands do.
- Results per channel:
  - SDK: `{ changedFiles }` for the chain writes; `{ changedFiles, implicitFlowRemovals? }` for the move, `implicitFlowRemovals` present only when cleanup removed something, each entry with its pre-edit path; a move that changes nothing returns `{ changedFiles: [] }`. The named `addView` with `steps` keeps returning nothing.
  - Standalone `--json`: `{"operation": <op>, "result": <the SDK value>}`; the named `add-view` keeps `"result": null`.
  - Operation lines: the chain writes give none, as `addViewStep` and `addViewFlow`; the move gives the cleanup lines `removeViewFlowPart` gives for its `implicitFlowRemovals`, and none for a no-op or a move without cleanup.
  - `apply` prints the operation lines of each mutation, then its released summary.
  - Standalone text prints the operation lines, or `<op>: done` when there are none (chain writes, a move without cleanup, a no-op); a move with cleanup prints only its cleanup lines, as `remove-view-flow-part` does. `add-view` keeps its released text.
- Error fields. The SDK names the parts of an address alone, as the released step writers do; the batch puts them under the address field of the operation, and the standalone command under its flag:

| Defect | SDK field | `apply` field (after `mutations[i].`) |
|---|---|---|
| view selector: the new operations take the same `id` selector as the released flow writes and reject it with the same fields (an unknown, unnamed or non-dynamic view on `id`) | `id` | `id` |
| malformed chain or statement | `chain` (not an object), `chain.<key>` (unknown field, as US-2 and the released input checks name it), `chain.segments` (not an array, fewer than two), `chain.segments[i]`, `chain.segments[i].<field>`; inside flows and `addView` the statement path | same |
| malformed boundary | `path`, `path[k]` | same |
| chain or hop address | the field `updateViewStep` reports for the same defect: `address` (not an object), `path` (missing, empty or malformed path, a path to no statement), `segment`, `text` (stale guard), and `path` for a statement that is not a chain | the same under `address.` |
| part address in a move | the field `removeViewFlowPart` reports for the same defect, with `from` in place of `address` (`from`, `path`, `text`), and `from` for an address that selects no branch or handler | the same under `from.` |
| destination of a move | `to`, `to[k]` | same |
| boundary `at`; inserted segment | `at`; `segment`, `segment.<field>` | same |
| a new hop failing authored checks | `chain.segments[i].<field>` / `segment.<field>` | same |
| a created chain that does not contribute or activates invalid content (INV-9) | `chain` (or the statement's field inside flows and `addView`) | same |
| a rebound hop failing authored checks, INV-3, INV-9 | `at` (insertion), `segment` (removal) | `at`, `address.segment` |
| `addView` statements | `steps`, `steps[i]…` | same |

The standalone command renders each field as `--<flag>.<rest>` (`--address.path`, `--from.text`, `--chain.segments`). The channels are equivalent after each one's own pre-load decoding (US-1 shows a double defect).
- The guides document each new operation with its inputs, effects and rejections; the changelog lists them under the task ids; the coverage matrix rows of Scope describe the new support, and `npm run lint` passes the matrix check.

## Architecture overview

### Load-bearing decisions

| # | Decision | Why |
|---|---|---|
| D-1 | One authored-statement contract (step, chain, flow) shared by every structured authoring input (Q1, Q6). | A flow built at once and one built call by call are equivalent; one set of checks. |
| D-2 | Chain hop writes are addressed edits of one statement: insertion at a hop boundary rebinds only the following hop's source; removal rebinds only the next hop's source or the first source (Q2, Q3). | Keeps continuity, which the grammar requires, without regenerating the chain. |
| D-3 | Surviving hops keep contribution and effective direction (Q4, INV-3). | An addressed edit must not change the role of untouched steps in the diagram. |
| D-4 | A part move keeps the part's role; placement inside a `try` follows the fixed order; primaries move only with their `try` (Q5). | The grammar fixes `try → catch → finally`; branch order is free. |
| D-5 | `addView` with `steps` is one atomic write equivalent to creation plus sequential appends (Q6). | The caller never sees a half-created view. |

### Component boundaries

The work stays inside the library's view-write component: input shape checks of authored statements, the addressing of statements, hops and parts, the generation of step, chain and flow text, the presence and authored-step checks, and the edit-and-restore discipline every write uses. The read component is unchanged: it already reports chains, hops, parts, effective direction and presence. The batch and CLI transports gain the new operations through their existing operation table.

### Data flow

Each write: input shape check → selection of the addressed statement, hop or part in the current written tree → planned text edit → apply in memory → re-read of the view → presence, direction and authored-content checks against the pre-edit read → reference check of the changed files → keep, or restore the pre-edit text and throw `InvalidWriteError` with the field.

### Key invariants

- **INV-1 · Atomicity.** A rejected SDK write changes no loaded file. A batch or standalone command rejected by input decoding or by any mutation, a later one after earlier successful mutations included, writes no file and prints no success line: `apply` with `--in-place` and with `--output`, the standalone command in place (without `--output`) and with `--output`. A failure of the file system while the output is being written keeps the released behaviour (files are written one by one, without rollback). (all US)
- **INV-2 · Authored checks.** Every hop, step and flow the write creates or rebinds is checked as the released writers check authored content at its final place: references, parent/descendant, kinds (none on a step written with `<-`; a typed hop LikeC4 computes as returning stays accepted, US-1), `navigateTo`, styles, text forms, parallel nesting, contribution of each new flow, part and chain. (US-1, US-2, US-3, US-4, US-7)
- **INV-3 · Surviving hops.** After a hop insertion or removal, every surviving hop of the edited chain, the rebound one included, has the same contribution and the same effective direction it had before; otherwise the write is rejected on `at` (insertion) or `segment` (removal). (US-3, US-4)
- **INV-4 · Presence through a move.** A moved part's steps and hops that contributed before contribute after; otherwise the write is rejected on `to`. Activated content, moved or stationary, follows INV-9. (US-5, US-6)
- **INV-5 · Source after a move.** A source container that keeps written content must keep its contribution; otherwise the write is rejected on `from`. A container left without content follows the released cleanup and is reported in `implicitFlowRemovals` with pre-edit paths. (US-5, US-6)
- **INV-6 · Preservation.** Text outside the edited statement, part or hop is kept byte for byte, comments included, with exactly these exceptions: comments inside a container removed by cleanup go with it unless the moved part owns them; a part moved next to a neighbour that shared its line is separated from it by a line break (Edge cases). A moved part keeps its own text and owned comments byte for byte apart from the leading indentation of its lines at the new depth; text literals inside it, multi-line ones included, keep every byte; neighbours keep their own text. (US-1, US-2, US-3, US-4, US-5, US-6, US-7)
- **INV-7 · Released contract.** Released operations keep their inputs, outputs and errors except these additions: a chain object is accepted where authored statements are accepted (`addViewFlow`, `addViewFlowPart`); `addView` accepts `steps`. Before this change a chain object was rejected there; nothing that was accepted changes meaning. (US-2, US-7)
- **INV-8 · References.** A write is rejected when it would change what an existing reference links to, as every released view write is, with the released checks of physical targets in every interpretation of a shared file and their diagnostic context. The intended reference changes are exactly: (a) endpoints, kinds and `navigateTo` the request gives are new references, written as the released step writer writes them and checked as authored content; nothing compares them with the references they displace; (b) insertion at `at = 0` deletes the reference of the replaced first source; insertion at `at > 0` deletes nothing (the following hop's source was never written); (c) removal deletes the references written in the removed hop (its target, kind and `navigateTo`), and for hop 0 also the first source; (d) removal of hop 0 deletes hop 0's kind and body references too and keeps only hop 0's target token as the new first source: same text, same resolution, canonical imported identities included. Every other reference of the view, the remaining hops' targets, kinds and `navigateTo` included, keeps its target. (all US)
- **INV-9 · Activated content.** Every written step and hop that is activated content after a write — moved or not, the stationary handlers of a `try` whose primary starts to contribute included — is checked as authored content (INV-2) and must contribute; otherwise the write is rejected on the operation's field (`chain` or the statement's field for creation, `at` or `segment` for hop writes, `to` for moves). (US-1, US-2, US-3, US-4, US-5, US-6, US-7)
- **INV-10 · Ordinary statements.** A chain the new writes create or change, and a part they move, is an ordinary written statement or part: the released `updateViewStep`, `moveViewStep`, `removeViewStep`, `removeElement` (with and without cascade), `renameElement`, `moveElement` and the reads treat it exactly as the same text written by hand, with their released bindings, `implicitFlowRemovals` and `removedParallelBlocks`. Operations on kinds and views (`renameKind`, `removeKind`, `renameView`, `removeView`) treat the kinds and `navigateTo` references the new writes create under the released reference policy. `addViewParallel` keeps taking an existing chain by address in `statements`; its `steps` stay single steps. (US-1, US-3, US-4, US-5, US-6, US-7)

### Integration points and contracts

| Consumer | Contract | Change |
|---|---|---|
| SDK callers | new operations; new `addView` field; chain objects in authored statements | additive; the released exported input types keep their members and meaning, so a typed consumer that reads `statements` and tells the released step and flow variants apart still compiles and behaves the same; the chain object is expressed by a new exported type that the authoring inputs accept in addition |
| `mutations.json` | new `op` values and `addView.steps` | additive |
| Standalone CLI | new commands; `add-view --steps` | additive |
| Readers (`getView`, `listViews`, CLI reads) | unchanged shapes | none |

### Significant non-functional constraints

No new dependency. LikeC4 1.60.0 remains the grammar and the semantics source. No guarantee on cost beyond the released writes; the contract is the result and the rejection.

### Rejected alternatives

- Chain creation only through a dedicated call (Q1 B): leaves chains impossible inside new flows.
- Hop insertion only at the end, removal only at the ends (Q2 B, Q3 B): forces regenerating the chain for the common edit.
- Accepting a changed direction or contribution of a surviving hop (Q4 B): silently changes untouched steps.
- Reordering only within one alternative (Q5 B): no way to carry a handler.
- `flow` as the `addView` field name (Q6 B): `steps` is the vocabulary of the dynamic view reads.

## API surface (collected from the code)

| Operation | Inputs | Result | Status |
|---|---|---|---|
| `addViewChain` | view id, chain `{ segments }`, optional boundary `path` | `{ changedFiles }` | new |
| `addViewChainSegment` | view id, chain address `{ path, text? }`, `at`, segment | `{ changedFiles }` | new |
| `removeViewChainSegment` | view id, hop address `{ path, segment, text? }` | `{ changedFiles }` | new |
| `moveViewFlowPart` | view id, part address `from { path, text? }`, destination `to` | `{ changedFiles, implicitFlowRemovals? }` | new |
| `addView` | `steps` for a dynamic view | unchanged | extended |
| `addViewFlow`, `addViewFlowPart` | chain objects in `statements` | unchanged | extended |
| `addViewStep`, `updateViewStep`, `moveViewStep`, `removeViewStep`, `addViewParallel`, `updateViewFlow`, `updateViewFlowPart`, `removeViewFlowPart` | — | — | unchanged |

## Data, entities, migrations

No persisted data. The DSL is the only state; the written forms are the grammar's `StepSeries`, `Step`, `SubflowStep`, `AltSteps`, `TryBlock`, `CatchBlock`, `FinallyBlock` and `DynamicView`.

## Constraints

- Security and visibility: a library write over loaded files; no new access path. A non-editable file is rejected as by every released write.
- Observability: rejections carry a field and a reason; results carry changed files and, for moves, cleanup entries.

## Edge cases, failures, concurrency

- A chain inside a context that does not contribute (an empty primary's handler): INV-3 compares contribution (absent before and after) and the effective direction as defined in Terms. In `try { } catch { a -> b -> c -> b -> a }`, inserting at `at = 1` a hop to `x` turns the written `c -> b` forward — rejected on `at`; an insertion that keeps every surviving hop's direction is accepted. The tests assert the direction through the reads (the computed view has no hop of that chain before or after). New and rebound hops are still checked as authored content (INV-2).
- A chain with a recovered syntax error in the view's file: the released rule applies — the view's own file must parse after the write; other files may carry errors.
- A hop insertion or removal that changes which earlier pair a later hop returns to while every surviving hop keeps its direction: accepted (INV-3 compares contribution and direction only; US-3 and US-4 examples).
- A hop insertion creating a self-loop hop (`x -> x`): accepted or rejected exactly as an authored single step `x -> x` is.
- A move of a branch into an alternative nested inside a sibling branch of the same alternative: legal; into the moved branch itself: rejected (US-5).
- A move whose destination is inside a part that the move itself removes by cleanup: rejected on `to` (the destination would not survive).
- Comment ownership in a move follows the released step transfer: the part's text runs from its keyword to its closing brace, plus the comment lines directly above it with no blank line between and a line comment after its closing brace on the same line; all of these move with it, also when the part's container is removed by cleanup: ownership by the moved part takes precedence over cleanup. Comments inside a removed container that are not owned by the moved part go with the container, as in the released cleanup; comments owned by remaining parts stay with them. The tests distinguish these three kinds in one scenario (moving the only branch of an alternative out of it). A part that shares a line with its neighbour (`} finally {`) is moved onto its own line; the neighbour keeps its text. When the destination `try` writes `} finally {` on one line, the moved `catch` is placed on its own line between the primary's closing brace and `finally`, its trailing line comment stays after its own closing brace, and `finally` starts a new line with its own text; both handlers read back with their own text and comments. Multi-line text literals inside the part keep their content byte for byte; only the leading indentation of the part's own lines changes.
- A part or destination recovered by the parser without its full source range (an unclosed `alt` or `try`): a source without a full range is rejected on `from`, a destination without an insertion boundary on `to`, before any edit; nothing changes. A syntax error in another file follows the released rule.
- Comments inside a chain statement: a comment inside the removed hop's text is removed with it; every other comment of the chain stays in place.
- `addView` with `steps` whose statement references the view's own id in `navigateTo`: resolves as `addViewStep` would after creation.
- Concurrency and `apply`: see INV-1. File system errors during the final write and external edits of a file between load and write keep the released `apply` behaviour (files are written one by one; no protection against concurrent writers), unchanged by this work.

## Success criteria

- **SC-001** Each new operation and each extended input has at least one passing test per transport (SDK, `apply`, standalone CLI) asserting the written DSL and the channel's result as US-8 defines it, the move with and without cleanup and as a no-op.
- **SC-002** Every rejection named in US-1, US-2, US-3, US-4, US-5, US-6 and US-7 has a test asserting its field in the SDK, and the batch and standalone field forms are covered for at least one rejection per operation that the library raises after loading (not only a decoding error).
- **SC-003** For every successful write in the tests the re-read view reports the expected tree; for every scenario that asserts computed semantics (direction, contribution, activation) LikeC4 1.60.0 confirms it: presence, endpoints and activation against the computed view's steps; a hop's direction against the `isBackward` of LikeC4's parsed chain (for a chain under an inactive ancestor, which LikeC4 leaves out of its parse — for example in a `catch` of an empty `try` — against the same chain text parsed in an active context, together with its absence from the original view), since the computed edge direction follows the diagram's participant order and can differ (`a → b → c → a`: the parsed `c → a` is forward, the computed edge is drawn back); the tests include such a case. Rejections are covered by SC-004.
- **SC-004** A rejected write in a test leaves every loaded file's text identical to the input, including an SDK `addView` with `steps` rejected on a late hop of its last statement after earlier statements were valid. An `apply` batch whose second mutation is rejected after a successful first one leaves the sources unchanged and writes nothing to an `--output` directory, with an empty stdout, in both in-place and `--output` modes.
- **SC-005** `npm run lint` passes, including the coverage matrix check, and the full unit suite is green on the final commit.
- **SC-006** The final mutation run on the product diff is analysed by TEST_GUIDELINES part II: every survivor that shows a real test gap is closed by a test; equivalent or not-worth-a-test survivors are accepted in the Progon register with an individual reason; unmeasured mutants are reported with their count and cause.
- **SC-007** INV-10 regression scenarios, each on a chain or part produced by the new writes: `updateViewStep` of a later hop keeping its role; `moveViewStep` and `removeViewStep` selecting the whole chain; `removeElement` of a later hop's endpoint with cascade (the whole statement goes, last-contribution protection and pre-edit ledger paths as released) and without; `moveElement` creating a parent/descendant pair on a later hop (rejected as released); `renameElement` rebinding an endpoint; `removedParallelBlocks` when the statement was in a parallel block; `renameKind` and `renameView` updating a created hop's kind and `navigateTo`. The chain scenarios are split between a chain from `addViewChain`, a chain after `addViewChainSegment` and a chain after `removeViewChainSegment`, each operation's result covered by at least two of them. For a moved part: after `moveViewFlowPart` the reads report the part at its new address, then `updateViewFlowPart` retitles it and `removeViewFlowPart` removes it with the same text, cleanup and ledger as for the same hand-written result.
- **SC-008** A type-level test (`tests/types`, checked by `npm run lint`) compiles a consumer of the released flow input types that discriminates step and flow statements, and a new input with a chain object.

## Clarifications

- Q1 → A: one `{ segments }` contract in `addViewChain`, `addViewFlow`, `addViewFlowPart` and `addView`'s initial flow; at least two segments; the first gives `source` and `target`, the rest `target`; no `direction`, the first connector forward.
- Q2 → A: insertion at any boundary `0..n`; at `0` a new `source`; elsewhere the source is the previous hop's target; the following hop starts at the inserted target; every new and rebound hop is checked.
- Q3 → A: removal of any hop; first → chain starts at its target; middle `x→y` → next `y→z` becomes `x→z` with its fields; last → tail removed; one remaining hop → single `Step` if Q4 holds; a single step is removed by `removeViewStep`.
- Q4 → A: rejection on the operation's field when any surviving hop, the rebound neighbour included, changes contribution or effective direction; the rebinding Q2/Q3 allow is checked separately.
- Q5 → A: `if`/`when`/`else` to any branch boundary of the same or another `alt` of the same view, keeping role, title, body and comments; `catch`/`finally` to another `try` without that handler; order fixed; primary moves with `try` via `moveViewStep`; pre-edit addresses; source losing remaining effective contribution → `from`; invalid activation or loss of contribution at the destination → `to`.
- Q6 → A: `addView({ type: 'dynamic', …, steps })` with steps, chains and flows in order; same authored-statement contract; `[]` equals omission; an explicit array for element/deployment rejected on `steps`; equivalent to creation plus sequential appends; atomic with `steps[i].…`; available in SDK, CLI and apply.
- Coordinator decisions: Skein lc4m-66.

**Testing.** One repository. Unit tests through Progon (`progon likec4-mutator unit`, narrow `progon likec4-mutator unit -- <file>`) on the test VMs; build `npm run build`; `npm run lint` checks sources, `tests/types` and the coverage matrix. Mutation: StrykerJS through `progon likec4-mutator mutation --background` on the final product diff. Integration, e2e, smoke and artifact contract are not provided for this project. The test plan targets unit tests of the SDK, `apply` and the standalone CLI, plus the matrix check.

## Open questions

None.

## Decomposition preview

1. Authored-statement contract: chain objects in the shape checks and in flow text generation (US-1, US-2).
2. Chain creation operation (US-1).
3. Hop insertion and removal with the surviving-hop invariant (US-3, US-4).
4. Part move for branches and handlers with presence and cleanup (US-5, US-6).
5. `addView` with `steps` (US-7).
6. Transports, guides, changelog, coverage matrix (US-8).

## Known residuals

- ОСТ-2-1 · MAJOR · лимит владельца · этап 2, круг 3 · fields of hop 0 on removal (US-4, INV-8) fixed in the last round → носитель: критика плана
- ОСТ-2-2 · MAJOR · лимит владельца · этап 2, круг 3 · compatibility of the released exported flow input types with the chain object (Integration points, SC-008) → носитель: критика плана
- ОСТ-2-3 · MAJOR · лимит владельца · этап 2, круг 3 · rejection fields of mixed statement objects kept as released (US-2) → носитель: критика плана
- ОСТ-2-4 · MAJOR · лимит владельца · этап 2, круг 3 · error field table: selector, whole array, path defects, INV-9 on creation, channel equivalence after decoding (US-8) → носитель: критика плана
- ОСТ-2-5 · MAJOR · лимит владельца · этап 2, круг 3 · text output lines of the new operations in `apply` and the standalone command (US-8) → носитель: критика плана
- ОСТ-2-6 · MAJOR · лимит владельца · этап 2, круг 3 · late rejection of `apply` and SDK `addView` in both output modes (INV-1, SC-002, SC-004) → носитель: критика плана
- ОСТ-2-7 · MAJOR · лимит владельца · этап 2, круг 3 · правка последнего круга без критики: US-2, US-4, US-8, INV-1, INV-6, INV-8, INV-10, Integration points, SC-001, SC-002, SC-004, SC-007, SC-008 → носитель: критика плана

## Changelog

- 2026-12-14 · repair 1 (from stage 3, plan author): US-4 example corrected to a three-hop chain (`q → a → x → a.child`, removing hop 1), the two-hop example could not produce the pair; error table row for an unknown field of the chain object aligned with US-2 and the released input checks (`chain.<key>`, not bare `chain`). Redo below: plan bodies quoting US-4 and the error table (`blocks/us-4`, `blocks/error-fields`); the test plan uses the three-hop example.

- 2026-12-14 · repair 2 (from stage 3, plan critic, finding 1 BLOCKER and 2): the contribution reference is LikeC4's parse and computed view, not its diagnostics — a parent/descendant chain is kept (D49) and an existing one may be edited (Terms, US-3); SC-003 checks direction against LikeC4's parsed `isBackward`, not the computed edge direction. Redo below: plan T002 (the drop rule), T004/T005 gates and the bodies quoting Terms, US-3 and SC-003; the test plan uses the parsed direction oracle.
- 2026-12-14 · repair 3 (from stage 4, test-plan critic, finding 1 BLOCKER): SC-003 names the direction oracle for a chain under an inactive ancestor (the same chain parsed in an active context, plus absence in the original); US-3 sentence on repairing a dropped chain no longer reads as applying to a parent/descendant chain. Redo below: test plan rows 6 and 24; plan bodies quoting SC-003 or US-3.

## FOR-PLAN backlog

None.
