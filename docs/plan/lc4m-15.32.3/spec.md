# Complex dynamic flows

**Date** 2026-12-01 · **Status** Draft · **Issue** lc4m-15.32.3 · **Target** LikeC4 Mutator 0.15.0

**Type** Feature · **Baseline** LikeC4 1.60.0 and Langium 4.4.0

## Problem and goal

Dynamic views can already expose simple steps, chains and parallel blocks. Optional and looping blocks, alternatives, and exception handling are returned as single positioned entries. Library and CLI consumers need the nested steps, titles and branches to inspect a flow, modify it and keep references correct when the model changes.

## Scope

- Read and edit `opt`, `loop`, `break`, `alt` with `if`, `when` and `else`, and `try` with optional `catch` and `finally`. Support legal nesting with existing `par` and `parallel` blocks.
- Address inner steps and edit or move statements across supported flow bodies within a view. Include inner references in existing workspace operations and preserve the same reference data as for steps at the top level.
- Expose every new write in the library, a strict JSON batch, and a corresponding CLI command. Cover flow grammar entries and document read and write contracts.
- Project imports and configuration, non-flow syntax coverage, changes to LikeC4 layout or rendering and moves across views are outside this work. Publishing is a separate action.

## Scenarios and acceptance

### US-1 — Inspect a flow and its source (P1)

- **Current.** A flow other than a parallel block reports its keyword and source location as an opaque entry.
- **Expected.** In a view containing nested blocks and branches, source and JSON reads show the written keyword, optional title, ordered parts and statements at every level. Each address is relative to the containing view. Keyword spelling is preserved for aliases. A step carries the same source, target, chain segment, written text, properties and location as it would at the top level.
- **Acceptance.** Read a nested alternative and try sequence, including repeated branch keywords, titles on parts, a chain and a nested parallel block. The tree identifies every written part in order. A parser-recovered declaration remains readable even when an entry contributes nothing to the model. Editing a returned path or tree does not affect subsequent reads.
- **Unchanged.** The existing top-level statement discriminants, path arrays, simple and parallel read fields, and ordering of steps separate from rules are retained. The new tree is additional data on existing opaque entries.

### US-2 — Write flow blocks and their parts (P1)

- **Current.** The editor can add a parallel block and move or remove another flow as a whole.
- **Expected.** Given a selected dynamic view, a caller can create, retitle and remove each flow, insert or remove alternatives by position, and create, retitle or remove optional handlers. Existing step properties can be changed inside any supported body.
- **Acceptance.** Each legal construct can be built from a structured input and read back at the requested position. Adding or updating one part preserves untargeted text, comments, sibling order and spelling. Clearing a title leaves its body intact. Explicit removal of a selected block or optional part removes its own contents. A write that would remove the last valid content from the view is rejected.
- **Unchanged.** Existing parallel writes keep their defaults and output fields. Current step writes keep the same endpoint checks and title, description, technology, notes, notation and navigation semantics, including Markdown where the step grammar supports it.

### US-3 — Move statements in and out of a flow (P1)

- **Expected.** Given two positions in the same view, move a step, chain or whole nested block between legal statement containers, including the view root. Chain segments remain individually editable but move and remove with their whole chain.
- **Acceptance.** Moves preserve the written statement and its associated comments according to the existing step edit rules. Reads give the new paths in source order. An interior destination, out-of-date text guard or illegal containment rejects with a field path and no changes. Empty containers are handled without dropping any unaffected contributing statement.
- **Unchanged.** Destinations refer to boundaries in the pre-edit tree. A move to the existing boundary remains a no-op.

### US-4 — Maintain references during other edits (P1)

- **Expected.** Given resolved references in flow steps, existing workspace rename, move and removal operations see the references as ordinary step references. This includes endpoints, relationship kinds and links to named views.
- **Acceptance.** Element rename or move rewrites all affected nested endpoints with the same binding. A removal that intersects a nested reference rejects by default and reports its location. Where cascade is supported, it removes the same referenced unit as outside a flow. Navigation removal clears the property where allowed. Changing a referenced relationship kind follows the existing by-name policy. Existing unresolvable and parser-unrecovered text follows the existing policy for its location.
- **Unchanged.** References in imports and other unsupported syntax keep their existing protection. Operations that currently have no cascade mode gain none.

### US-5 — Use the same contract from JSON and CLI (P1)

- **Expected.** JSON reads and writes expose the same tree and fields as the library. Valid operations report their changes and invalid inputs identify the relevant field or nested index.
- **Acceptance.** Round-trip legal nested flow input through a direct write, batch and CLI with matching serialized source and results. A batch that contains an invalid nested operation prints no success result and reaches no disk write. A separate CLI command has the corresponding strict error behavior.

## Architecture and contracts

| Surface | Supported change | Compatibility |
| --- | --- | --- |
| View reads | A structured flow payload describes the written block, its ordered parts and child statements. Atomic steps and chains use the existing step representation. | Existing discriminants remain. The old opaque keyword, source text, path, range and computed-presence flag remain readable at their previous locations. |
| Flow writes | Structured create, update and remove operations address a statement or a specific part. One view is the edit boundary. | Existing step and parallel operations accept their prior inputs and additionally address legal nested statement containers. |
| Reference catalogue | Recovered flow nodes carry ordinary typed step references with source locations. | Reference roles, scoping, default protection and cascade rules extend to these occurrences. |
| JSON and CLI | The same contracts apply to direct commands and strictly decoded batch operations. | Existing commands and JSON field meanings remain. Whole-batch validation and publication ordering remain. |
| Documentation | Show the new tree, addresses, usage, legality checks and all flow coverage rows. | Preserve the existing quick start and link to the dynamic steps guide. |

### INV-1 — Source addresses and identity

Statement paths are zero-based in source order, counting written entries, including ones LikeC4 drops. Comments and rules do not occupy step positions. A simple block or parallel block appends a child index to its statement path. An alternative or try statement first appends its part index in written order, then a child statement index for a step in that part. The part's path identifies the part itself. A try statement without a catch gives its finally part the second position. A chain uses the existing segment index in addition to its statement path.

Reads provide independent path arrays. Text guards match the exact source of the addressed entry, part or chain segment. Fields that require a statement reject a part address. Insertions target a boundary in the addressed statement or part list and may append at its length. Shape, path, guard and containing view must be valid before a write starts.

### INV-2 — Syntax and computed presence

LikeC4 1.60.0's grammar, validation and computation define valid flow shapes. `if`, `when` and `else` are legal only as branches of `alt`. An alternative accepts branches, with no additional branch order or uniqueness rule invented by the mutator. A `try` owns one required primary part and at most one catch followed by at most one finally. A parallel block may appear under another flow, including one beneath a parallel block, but direct parallel containment is forbidden.

All written flow titles follow the plain LikeC4 string grammar. Patches preserve omitted titles, set a supplied valid title and clear the title on an explicit null. Invalid inputs and syntactically unrepresentable values reject without an edit. Legal nested steps follow the existing validation of endpoints, hierarchy, chain direction and navigation.

The read tree describes written source even when LikeC4 drops a statement or part during computation. Computed presence is distinguished from structural presence. A try requires a contributing primary body. Catch and finally contribute independently only when that primary body survives. An alternative contributes if at least one legal branch contributes. Existing sequence fields continue to report established positions for old statement forms. A nested step whose computed position cannot be expressed by the existing sequence fields uses its structural path without a synthetic sequence position.

### INV-3 — Content preservation and removal

Writes preserve source outside the selected construct and necessary container adjustments. A successful write cannot silently discard an unaffected computed statement, rebind a surviving reference or leave a view without the content required by its existing write policy. Steps or parts intentionally selected for removal are excluded from this comparison.

When extraction, removal or cascade leaves a body empty, a redundant empty block or part may be removed and its pre-edit address reported. A parallel block emptied by that operation is reported in the existing result as before. If a required primary body is emptied while a contributing handler would be lost, reject the edit unless the caller explicitly selected the enclosing try for removal. Retaining source that was already structurally present but did not contribute remains allowed unless it prevents a valid result required by the edit.

### INV-4 — Resolved references

Ordinary model and view operations treat all modelled flow references the way they treat top-level dynamic steps. Endpoints in a chain keep their existing atomicity rules. The same target must survive moves, including when written with a short name. An edit that would newly expose a syntax, binding or semantic failure in the changed flow is rejected. Unrelated existing diagnostics are neither fixed nor used to reject a valid edit.

### INV-5 — Write atomicity and error location

Every operation is atomic in memory. The failing library field and its JSON or CLI equivalent identify invalid nesting, part kind, address, text, step, or input value. Unknown fields and invalid runtime JSON shapes reject before any source is written. All validated batch operations run in order and finish before the CLI writes any files. Disk write failures retain the existing CLI semantics.

## Evidence and verification

The installed grammar, generated AST, validator and computed-view parser confirm that the supported constructs have stable nested source structure. The language services can distinguish written branches from those in the computed model. See [Dynamic flow rules in LikeC4 1.60.0](spikes/dynamic-flow-grammar.md).

The product has no server, retained session, network call or persistent schema. A write remains a synchronous edit of loaded source text. No dependency, feature flag or user configuration execution is needed. Existing validation and query results should remain independent between workspace instances.

| ID | Success criterion |
| --- | --- |
| SC-001 | Every in-scope written flow form is read as an ordered, addressed tree, including one with an omitted title and one dropped from computation. |
| SC-002 | The language services accept every successful flow write and its computed dynamic view agrees with a separately written expected model. |
| SC-003 | Invalid placement, endpoint, title, path, guard and final content fail by named field with the loaded sources unchanged. |
| SC-004 | A surviving resolved nested reference keeps its target across edits. Default rejection, allowed cascade and rename behavior are verified on nested references. |
| SC-005 | Direct calls, JSON batches and corresponding CLI commands exercise each new contract with matching acceptance, rejection and result fields. |
| SC-006 | The relevant grammar coverage rows, dynamic step guide and changelog identify the actual supported forms and limits. |
| SC-007 | Project unit checks, type checks, build and the required mutation assessment cover the changed behavior. |

## Clarifications

- The supported source forms are those of LikeC4 1.60.0. Existing computed diagrams and sequence views serve as the reference for parity.
- The library and CLI remain generic. Fixture names have no special meaning.
- Unit tests include the existing in-process LikeC4 oracle and CLI paths. The project has no separate integration, end-to-end or container smoke level for this change.

## Work areas

1. Flow and part reads, addressing and compatibility.
2. Flow, part and nested step editing and validation.
3. Nested reference resolution, rename, move and cascade.
4. JSON batch decoding, commands and read output.
5. Compatibility, computed-model parity and documentation.
