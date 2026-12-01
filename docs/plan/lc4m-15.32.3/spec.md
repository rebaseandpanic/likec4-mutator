# Complex dynamic flows

**Date** 2026-12-01 · **Status** Draft · **Issue** lc4m-15.32.3 · **Target** LikeC4 Mutator 0.15.0

**Type** Feature · **Baseline** LikeC4 1.60.0 and Langium 4.4.0

## Problem and goal

Dynamic views can already expose simple steps, chains and parallel blocks. Optional and looping blocks, alternatives, and exception handling are returned as single positioned entries. Library and CLI consumers need the nested steps, titles and branches to inspect a flow, modify it and keep references correct when the model changes.

## Scope

- Read and edit `opt`, `loop`, `break`, `alt` with `if`, `when` and `else`, and `try` with optional `catch` and `finally`. Support legal nesting with existing `par` and `parallel` blocks. Existing parallel creation and grouping keep their root-level inputs, title and keyword behavior, with the placement checks in INV-4.
- Address inner steps and edit or move statements across supported flow bodies within a view. Include inner references in existing workspace operations and preserve the same reference data as for steps at the top level.
- Expose every new write in the library, a strict JSON batch, and a corresponding CLI command. Cover flow grammar entries and document read and write contracts.
- Project imports and configuration, non-flow syntax coverage, changes to LikeC4 layout or rendering and moves across views are outside this work. Publishing is a separate action.

## Scenarios and acceptance

### US-1 — Inspect a flow and its source (P1)

- **Current.** A flow other than a parallel block reports its keyword and source location as an opaque entry.
- **Expected.** Library view reads and JSON view reads expose `flow` on recovered opaque blocks. This data identifies the written keyword, optional title, ordered parts, statements and computed presence at every level. Each address is relative to the containing view. Keyword spelling is preserved for aliases. Nested steps preserve the usual endpoints, segments, text, properties and locations.
- **Acceptance.** Read a nested alternative and try sequence, including repeated branch keywords, titles on parts, a chain and a nested parallel block. The tree identifies every written part in order. A parser-recovered tree is readable whether LikeC4 drops it or computes it despite a diagnostic. Editing a returned path or tree does not affect subsequent reads.
- **Unchanged.** The existing top-level statement discriminants, path arrays, simple and parallel read fields, and ordering of steps separate from rules are retained. The new tree is additional data on existing opaque entries.

### US-2 — Write flow blocks and their parts (P1)

- **Current.** The editor can add a parallel block and move or remove another flow as a whole.
- **Expected.** Given a selected dynamic view, a caller can create, retitle and remove each new flow, insert or remove alternatives by position, and create, retitle or remove optional handlers. Existing step properties can be changed inside any supported body.
- **Acceptance.** Each supported contributing construct can be built from structured input and read back at the requested position. Adding or updating one part preserves untargeted text, comments, sibling order and spelling. Clearing a title leaves its body intact. Removing a selected block or optional part removes its own contents. An explicit step or block removal may leave the view empty.
- **Compatibility.** `addViewParallel` keeps its input shape, valid root-level groupings, default insertion position, title, keyword and output fields. Grouping a misplaced root branch under a new `par` rejects on its selected statement index, even when a supplied new step would give the `par` a computed contribution. Current step writes retain their endpoint checks and title, description, technology, notes, notation and navigation semantics, including Markdown where the step grammar supports it.

### US-3 — Move statements in and out of a flow (P1)

- **Expected.** Given two positions in the same view, move a step, chain or whole nested block between legal statement containers, including the view root. Chain segments remain individually editable but move and remove with their whole chain.
- **Acceptance.** A move or root-level parallel grouping across indentation levels preserves the written spelling, associated comments and decoded values of plain and Markdown literals. Reads give the new paths in source order. An interior destination, out-of-date text guard or newly illegal containment rejects with a field path and no changes. Empty containers are handled without dropping an unaffected contributing statement.
- **Unchanged.** Destinations refer to boundaries in the pre-edit tree. A move to the existing boundary remains a no-op.

### US-4 — Maintain references during other edits (P1)

- **Expected.** Typed references from recovered syntax are ordinary step references for every existing consumer, including when a recovered flow does not contribute to the computed view. This includes endpoints, both relationship kind connector forms and navigation to named views.
- **Acceptance.** Element rename or move rewrites affected endpoints with the same binding. Adding a declaration that would change an existing short reference is rejected. Default removal reports the nested reference and location once. Where cascade is supported, endpoint removal takes the whole step or chain and navigation removal clears the affected property. Kind rename rewrites the written kind and kind removal still rejects an in-use kind. Repeat the checks for a recovered branch excluded from the computed view.
- **Unchanged.** References in imports and other unsupported syntax keep their existing protection. Operations that currently have no cascade mode gain none.

### US-5 — Use the same contract from JSON and CLI (P1)

- **Expected.** JSON reads and writes expose the same tree and fields as the library. Valid operations report their changes and invalid inputs identify the relevant field or nested index.
- **Acceptance.** Round-trip legal nested flow input through a direct write, batch and CLI with matching serialized source and equivalent results in their existing output formats. JSON view list and detail include the tree. Their text summaries retain their current format. A batch with an invalid nested operation exits 1, names the indexed field on stderr, prints no success and reaches no disk write for either output mode. A separate CLI command reports the equivalent flag and nested field.

## Architecture and contracts

| Surface | Supported change | Compatibility |
| --- | --- | --- |
| View reads | A structured flow payload describes the written block, its ordered parts and child statements. Atomic steps and chains use the existing step representation. | Existing discriminants remain. The old opaque keyword, source text, path, range and computed-presence flag remain readable at their previous locations. |
| Flow writes | Structured create, update and remove operations address a statement or a specific part. One view is the edit boundary. | Existing step editing and movement extend to nested addresses. Parallel grouping keeps its root-level input shape and applies INV-4 to selected statements. |
| Reference catalogue | Recovered flow nodes carry ordinary typed step references with source locations. | Reference roles, scoping, default protection and cascade rules extend to these occurrences. |
| JSON and CLI | The same contracts apply to direct commands and strictly decoded batch operations. | Existing commands and JSON field meanings remain. Whole-batch validation and publication ordering remain. |
| Documentation | Show the new tree, addresses, usage, legality checks and all flow coverage rows. | Preserve the existing quick start and link to the dynamic steps guide. |

### INV-1 — Source addresses and identity

Statement paths are zero-based in source order, counting written entries, including ones LikeC4 drops. Comments and rules do not occupy step positions. A simple block or parallel block appends a child index to its statement path. An alternative or try statement first appends its part index in written order, then a child statement index for a step in that part. The part's path identifies the part itself. A try statement without a catch gives its finally part the second position. A chain uses the existing segment index in addition to its statement path.

Reads provide independent path arrays. Text guards match the exact source of the addressed entry, part or chain segment. A part spans its own keyword through its closing brace and leaves comments between parts outside that span. Fields that require a statement reject a part address. Insertions target a boundary in the list selected by the operation and may append at its length. Shape, path, guard and containing view must be valid before a write starts.

For a try at `[2]` with no catch, `[2, 0]` identifies the primary, `[2, 1]` identifies the finally and `[2, 1, 0]` identifies the first statement in finally. A step insertion at `[2, 1, 0]` goes before that statement. Creating a catch inserts it before finally. Paths for a later action in a batch refer to the tree after the previous action. The primary part owns the try title. A part title edit targets that part and removal of the enclosing statement targets the entire try. Moving into the moved statement or selecting both an ancestor and its descendant is rejected.

A recovery move may place a whole misplaced `if`, `when` or `else` statement at a branch boundary of an `alt`. For a misplaced root branch at `[0]` and a contributing alternative at `[1]`, the destination `[1, 0]` inserts it before the first branch. After the move the alternative is at `[0]` and the moved branch is at `[0, 0]`. Its title, body and associated comments survive and the placement diagnostic clears. This includes an already written empty branch, which remains outside the computed model while the existing contributing branches keep their computed presence. Only a branch can target a branch boundary through this recovery operation. A normal statement targets a statement boundary.

### INV-2 — Syntax and computed presence

LikeC4 1.60.0's grammar and validator define legal placement. `if`, `when` and `else` are legal only as branches of `alt`. An alternative accepts branches in their written order and can repeat a branch keyword. A `try` owns one required primary part and at most one catch followed by at most one finally. A parallel block may appear under another flow, including one beneath a parallel block, but direct parallel containment is forbidden. Each newly authored flow, branch and handler must contribute to the computed model. Movement of already written source uses the preservation and placement checks in INV-3 and INV-4. A recovery move can correct the placement of a branch that stays noncontributing. Every step activated by such a move must pass the same checks as a newly authored step.

Flow titles use the plain LikeC4 string form. The written title must round-trip as supplied, including empty text, quotes, backslashes and representable line breaks. Creation permits omission or a string. Patches preserve omitted titles, set a representable string and clear the title on an explicit null. LikeC4's computed model omits an empty title even when the source has one. Invalid inputs and unrepresentable titles reject without an edit. Moving or grouping a flow retains the decoded title and nested text values. New or changed step values follow the existing endpoint, hierarchy, chain direction and navigation rules.

The read tree describes recovered source, including an illegal loose branch that LikeC4 drops and a direct parallel nesting that LikeC4 diagnoses but still computes. Computed presence describes the actual model, independently of diagnostics. A try needs a contributing primary body. Catch and finally contribute independently only when that primary body survives. An alternative contributes if at least one branch survives computation. A nested leaf or chain segment exposes its computed presence in the context of all its ancestors. Preserve every previously visible `sequence` value, including legacy numbering in a diagnosed direct parallel nesting. A contributing flow takes one slot at its level, so previously visible sibling positions stay fixed. For a newly surfaced leaf whose nested numbering exceeds the old representation, expose its structural path and computed presence without a `sequence` value or a computed edge ID.

### INV-3 — Content preservation and removal

Writes preserve source outside the selected construct and necessary container adjustments. A successful write cannot silently discard an unaffected computed statement or rebind a surviving reference. Steps or parts intentionally selected for removal are excluded. A cascade rejects if it takes a view from contributing content to none. Count contributing steps at any depth and the include rules and nonempty global predicate references recognised by the existing policy. An explicit removal may take a view from one step to none. This applies to a lone top-level step and a lone step within a flow.

After an extraction, removal or cascade, compare computed presence in the enclosing view before and after the edit, including the effect of all ancestors. Process the affected bodies and their ancestors from the inside out. At each level apply the first matching rule:

| State left by the edit | Outcome |
| --- | --- |
| A primary that contributed would lose all contribution while an unselected handler remains written | Reject on the affected edit or removal field, even if the primary is physically empty. Explicit removal of the try selects its handlers too. |
| A primary becomes physically empty and no handler remains written | Remove the whole try. |
| An optional part or an ordinary block becomes physically empty | Remove the empty part or block. If there are no branches left, remove the alternative. |
| A previously contributing body keeps written statements but would become noncontributing | Reject the edit. It would otherwise silently strand the written statements. |
| A body that was already noncontributing stays noncontributing | Preserve surviving source. Use the validation policy for edits against existing diagnostics. |

Reject the loss of an alternative's contribution when an unselected branch remains written, even when that branch was already empty. This includes an alternative that becomes the last dropped statement within another flow. Inside a handler already excluded by its primary, a deletion can leave noncontributing written source under the existing diagnostics policy. For example, removing a step from an already excluded finally leaves any unselected `opt {}` there. The same deletion in a contributing finally rejects if it would strand that `opt {}`.

Removal of a newly empty wrapper removes its own title, delimiters and enclosed comments. Comments outside that wrapper remain with the surrounding source. During movement or grouping a trailing line comment immediately after the moved statement's closing token travels with that statement. Comments between try parts stay with the surrounding source on a part edit and travel inside the try when the whole statement moves. Report the kind, view and pre-edit path of each implicitly removed flow or part across library and CLI results, including workspace cascades. Root paths are specific to the view before the operation. The existing parallel removal result keeps its field and meaning. Removal of an explicitly selected block is not an implicit removal of every descendant.

### INV-4 — Resolved references

Ordinary model and view operations treat each recovered typed reference as a top-level step reference with the same resolution status. Unresolved typed references retain the ordinary policy for their role. Tokens the parser could not recover and references in imports retain their conservative protection. Endpoints in a chain keep their existing atomicity rules. The same target must survive moves, including when written with a short name. Syntax in edited files must parse after a write. Problems in other loaded files do not reject an otherwise valid edit. A newly activated step is covered by the same binding and contribution checks as an added step.

An existing semantic diagnostic does not lock the recovered node. Allow removal, a move that corrects the problem, and edits that introduce no new violation. A title edit or reorder may leave an existing diagnostic on the same recovered occurrence in the same context. The placement rule applies to each occurrence transferred by a move or a grouping, including `addViewParallel`. Reject an attempted write that introduces an invalid relation, places an occurrence in a new illegal context or activates an invalid step. For grouping, an invalid selected statement identifies `statements[i]` before any write. A no-op move still returns with no change. Acceptance includes an existing misplaced branch, a parallel block directly inside a parallel block, and a parent-child step. Remove, repair or edit each under this policy and reject equivalent newly introduced violations.

### INV-5 — Write atomicity and error location

Every operation is atomic in memory. Structured inputs are strict at every level. A missing view, an invalid view kind, an object-versus-array mismatch, an unknown field, a field incompatible with the selected form or a non-integer index rejects at the relevant path. Creation can open a body on a valid bodyless dynamic view. A patch that omits every editable field makes no change. Rejection exposes the precise nested field, including the mutation index in a batch and the corresponding flag path in a standalone command. All validated batch operations run in order and finish before the CLI writes any files. Disk write failures retain the existing CLI semantics.

## Evidence and verification

The installed grammar, generated AST, validator and computed-view parser confirm that the supported constructs have stable nested source structure. The language services can distinguish written branches from those in the computed model. See [Dynamic flow rules in LikeC4 1.60.0](spikes/dynamic-flow-grammar.md).

The product has no server, retained session, network call or persistent schema. A write remains a synchronous edit of loaded source text. No dependency, feature flag or user configuration execution is needed. Existing validation and query results should remain independent between workspace instances.

| ID | Success criterion |
| --- | --- |
| SC-001 | Every in-scope written flow form is read as an ordered, addressed tree, including one with an omitted title and one dropped from computation. |
| SC-002 | On a valid baseline, every successful flow write remains valid. Compare the written tree with a separate source expectation and the LikeC4 computed tree with a separate expectation for normalized titles, order, parentage and leaf properties. A recovery fixture asserts the expected diagnostic or dropped node separately. |
| SC-003 | Invalid placement, endpoint, title, path, guard and final content fail by named field with the loaded sources unchanged. A misplaced root branch and a valid new step in the same parallel grouping fail at the selected branch field. An already written empty misplaced branch can move into a contributing alternative and fix its placement without adding a computed branch. |
| SC-004 | A surviving resolved nested reference keeps its target across edits. Default rejection, allowed cascade and rename behavior are verified on nested references. |
| SC-005 | Direct calls, JSON batches and corresponding CLI commands exercise each new contract with matching acceptance, rejection and result fields. |
| SC-006 | Prepare 0.15.0 in the manifest, lockfile and coverage version. Update the README, dynamic steps guide, CLI and batch guides, reference policy, view and specification removal descriptions, flow and related reference coverage rows, and changelog. Retain grammar wrapper ratings where the wrapper has no independent operation. Document that parallel grouping now rejects moving already misplaced branches into a new invalid context and that a recovery move into an alternative can fix the input. List any other actual incompatibilities with migration notes. |
| SC-007 | Project unit checks, type checks, grammar coverage lint, build and the required mutation assessment cover the changed behavior. |

## Clarifications

- The supported source forms are those of LikeC4 1.60.0. Existing computed diagrams and sequence views serve as the reference for parity.
- The library and CLI remain generic. Fixture names have no special meaning.
- Unit tests include the existing in-process LikeC4 oracle and CLI paths. The project has no separate integration, end-to-end or container smoke level for this change.

- Explicit deletion retains its previous behavior. The cascade guard covers the loss of all contributing view content.
- Existing semantic diagnostics allow incremental repairs and edits that introduce no new violation. The language service is authoritative for new structure and for computed presence.

## Work areas

1. Flow and part reads, addressing and compatibility.
2. Flow, part and nested step editing and validation.
3. Nested reference resolution, rename, move and cascade.
4. JSON batch decoding, commands and read output.
5. Compatibility, computed-model parity, documentation and release preparation.

## Implementation questions for the plan

- Extend the LikeC4 oracle to compare the flow hierarchy independently of the flat edge list, including empty primary bodies and a finally without catch.
- Locate the individual source spans of try parts and preserve literal values when statements change indentation.
- Trace nested endpoint, kind and navigation references through all existing consumers and preserve named error paths throughout each command surface.
- Cover both an empty and a contributing misplaced branch moved into an existing alternative, and check that grouping the same misplaced source under a new parallel block rejects before publication through each write surface.
