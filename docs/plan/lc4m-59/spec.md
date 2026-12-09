# View identity, reading and writing

**Task** lc4m-59 · **Base** 0.21.0 · **Status** Draft (round 1 revised) · **Date** 2026-12-09 · **Affects** likec4-mutator (SDK, standalone CLI, batch apply, user guides, grammar coverage matrix)
**Type** change · **Based on** the released view, reference and write-behavior contracts; [view identity spike](spikes/likec4-view-identity.md)

## Problem and goal

Views can be read, created, patched and removed only by a declared id. A caller cannot rename a view, address an unnamed view, set tags, links or a dynamic variant at creation, change a view's type, retarget or clear its `of` or `extends`, or move its declaration to another file. Generated views (the default `index`, implicit views) are invisible to every read. Each gap forces a remove-and-recreate that loses authored text and breaks references, or leaves the caller without a way to see what LikeC4 shows.

The goal is one consistent set of view identity operations in the SDK, standalone CLI and batch apply, preserving every proven binding, plus an explicit read-only surface for generated views that keeps them apart from authored declarations.

## Scope

**In.** Flat in-memory projects and bound workspaces. Element, dynamic and deployment views as each operation allows.

- Renaming a named view of any type with its references (lc4m-15.57).
- An address for unnamed element views, accepted wherever an operation selects one existing view; explicit unnamed creation (lc4m-15.58).
- `tags`, `links` and `variant` at creation (lc4m-15.59).
- Strict conversion between the three view types (lc4m-15.60).
- Setting, replacing and clearing an element view's `of` and `extends` in the view update (lc4m-15.61).
- Moving a view declaration to another editable file of the same project (lc4m-15.62).
- Reading generated views of one project with their provenance (lc4m-15.77).
- User guides and the grammar coverage matrix for every shipped surface.

**Out.**

- Reading, renaming or moving manual layout snapshot files.
- Adding or removing imports to make a moved view resolve.
- Automatic migration of rules, steps or properties during a type conversion; dropping incompatible content.
- Nodes, edges or layout of generated views; writes to generated views.
- `order` and `routing` at creation.
- Naming an unnamed view or making a named view unnamed.
- Moving a view to another project.
- Transactional disk writes and detection of external file edits in the CLI. The released boundary applies: every destination is prepared and checked before the first file is written, files are then written one by one, and an I/O failure exits 1 with the reason; edits made to a file between loading and writing are not detected.
- The public text generator `generateView` keeps its released signature and output.
- Reference values that name a view (`navigateTo`, `extends`) keep their released checks; they name authored views only, and an unnamed view cannot be named.
- Operations on `views` blocks (`{ file, index }`) and on global definitions do not select a view and do not take the view selector.

## Scenarios and acceptance

### US-1 · Rename a named view · lc4m-15.57

Given a view declared once with an id, the caller renames it to a new id. The declaration's name changes, and every reference that links to that physical declaration is rewritten to the new id in every loaded interpretation that reads an edited file: `navigateTo` in predicate `with` bodies, relation predicates, dynamic steps and relationship bodies, `extends` of element views and other view references. A reference with the same text that links elsewhere or nowhere stays as written. Reference outcomes follow the binding rule below. The whole rename is refused, with nothing written, when:

- the new id is not one identifier;
- the new id is already declared by an authored view in any loaded interpretation that reads the renamed view's file or a file holding a rewritten reference;
- a reference that must be rewritten is in a read-only source, an import or unrecovered text, or unrecovered text in an affected interpretation may name the old or the new id;
- one physical reference would need different text in different interpretations (it links to the renamed view in one project and elsewhere in another); the refusal names the reference and the projects;
- the binding of a reference cannot be proven.

A rename to the current id changes nothing. Manual layout snapshots are not touched; the user guide states that a snapshot keyed by the old id no longer applies.

### US-2 · Address and create unnamed element views · lc4m-15.58

Given an authored unnamed element view, the authored view read reports `address`: the file and its 1-based occurrence among the authored unnamed element views of that file in source order, counted over the whole file regardless of read filters; its `id` stays `null`. The view selector (see the contract table) accepts the address wherever an operation selects one existing view: the single-view read, update, removal, move, the five view-rule operations, and the step, flow and parallel operations. Step, flow and parallel operations then refuse an addressed view on `id` as not a dynamic view, as they refuse a named element view today. An address whose file is not loaded, whose occurrence is out of range, or which is malformed is refused on its part (`id.file`, `id.occurrence`) before any other check. The address is not stable across edits; after any successful write that changes the order of unnamed element views in a file (creation, removal, move into or out of the file, folder change) a later call or batch step resolves an address against the new numbering of that file. Moving or renaming a named view does not shift unnamed numbering.

Given an explicit request for an unnamed view, creation writes an unnamed element view with or without `of` or `extends`, with the same placement and checks as a named view, and reports the new view's address. The request must say so explicitly: in the SDK and batch an `id` of `null`; in the CLI the `--unnamed` flag. An omitted id without that flag is refused on `id`; `--unnamed` together with `--id` is refused on `id`. An unnamed request for a dynamic or deployment view is refused on `id`, because the grammar requires their names. The native generated id of an unnamed view (`view_…`) is not part of the contract: a selector with that id is "no such view".

### US-3 · Set tags, links and variant at creation · lc4m-15.59

Given a view creation with `tags`, `links` or `variant`, the new declaration contains them with the same values and checks as the released view update: declared tags only, valid link URLs with optional labels, and `variant` (`diagram` or `sequence`) for a dynamic view only. Every field, valid or not, is checked before anything is written; any failure refuses the whole creation on that field. Creation without these fields writes what it wrote before.

### US-4 · Convert a view between types · lc4m-15.60

Given a named view and a requested target type, the view update changes its type in all six directions. The whole patch is evaluated as one final declaration (see US-5, Patch evaluation). The header keyword changes; properties, rules, steps, tags, links and comments stay as written. The conversion is refused as a whole, listing every incompatible item, when any of the following holds in the final declaration:

- a property, rule, nested rule item or step is not in the target type's grammar, or is one that the released rule checks of the target type reject because LikeC4 drops or ignores it there (for example a relation predicate in a dynamic view's `include`, `with` on a wildcard in a dynamic view);
- a `global predicate` remains: it names a predicate group in an element view and a dynamic predicate group in a dynamic view, and deployment views do not accept it, so its target always changes or disappears;
- a reference in the view would link to another target, stop resolving or become ambiguous under the target type;
- `of`, `extends` or `variant` remains on a target type without it;
- an incoming reference requires the old type, such as an `extends` naming an element view or a `navigateTo` that requires a dynamic view;
- the view is unnamed and the target type is not element.

The same patch may clear `of`, `extends` or `variant` and set the new type in one atomic step; nothing else is removed implicitly. A `type` equal to the current type is a no-op for that field; the other fields of the patch apply as usual.

### US-5 · Retarget or clear `of` and `extends` · lc4m-15.61

Given an element view, named or addressed, the view update accepts `target` (the `of` element) and `extends` in the notation of view creation, each optionally `null` to clear it. Omitted fields keep the written clause. The final declaration has at most one of the two; a patch that would leave both is refused, so switching from one clause to the other clears the old one in the same patch. A new `target` must resolve to an element visible from the view's file; a new `extends` must name an element view declared once with a body and must not close an `extends` cycle.

Explicit references are checked over the whole transitive `extends` chain in both directions: the view itself, every view that extends it directly or through other views, and the views whose scope it inherits. Each explicit reference must keep its target; a reference that would link elsewhere, stop resolving or become ambiguous refuses the update. Wildcards and other derived view content follow the new scope, as LikeC4 computes them, and are not a reason to refuse.

**Patch evaluation.** A view update is checked as the final declaration after every field of the patch is applied: field applicability against the final type (`variant` only on a final dynamic view, `target` and `extends` only on a final element view), references in the final scope and the final folder. Only fields the update can set may be cleared in the same patch. The released fields keep their checks and behavior.

### US-6 · Move a view declaration to another file · lc4m-15.62

Given a view selected by id or address and a destination file, the move writes the declaration into the destination file and removes it from its current file. It carries the same text as the released folder move: directly attached leading comments, and the trailing comment of the last line when the declaration stands on its own lines. The destination is a loaded editable file of the same project, other than the current file. The view goes into the destination's `views` block for the requested folder, with the released folder rules: an omitted folder keeps the folder the view has now; `null`, an empty or whitespace-only string choose a block without folder; any other string chooses that folder; of several matching blocks the first is used and the view goes at its end; a missing block is created at the end of the file. The source block stays, even when empty. The type, id, header and body are kept as written, re-indented. Shared styles of the destination block apply to element and dynamic views, as for a folder move, and not to deployment views.

The move is refused, with nothing written, when:

- the source is read-only or unrecovered (INV-4), on the selector, or the destination is read-only, not loaded or the current file, on `file`;
- a reference inside the moved text would link to another target, stop resolving or become ambiguous from the destination, including one that needs an import the destination lacks;
- the moved text holds an `icon` or `link` value starting with `./` or `../`; values starting with `/` or an alias resolve from the project and do not pin the declaration;
- any surviving reference in an affected interpretation would link to another target, stop resolving or become ambiguous;
- a loaded interpretation that reads the source file does not read the destination file, even without references to the view: the moved view must stay visible in every interpretation that saw it, and a generated replacement does not count;
- the view's id is already declared by an authored view in an interpretation that reads the destination file.

LikeC4 assigns the automatic drill-down of an element node to the first matching scoped view in document order. A move may change that order and so the automatically chosen view; this is allowed and the user guide states it. Explicit `navigateTo` and other written references keep their targets (INV-3). A moved unnamed view reports its new address.

### US-7 · Read generated views · lc4m-15.77

Given an unambiguously selected project (the bound project, or the single project of a flat mutator), the caller lists the views LikeC4 generates for it and reads one of them by id. The source of truth is LikeC4's parsed model of that project, built from the sources as they are when the call starts; edits made while the call is pending do not affect its result. A view is generated when it is in that model and has no source document.

- Each result reports `id`, view type, `title` as the parsed model gives it, and `provenance`: `{ kind: 'implicit', element: <fqn> }` or `{ kind: 'generated-index' }`. Results have no file, source range, address, rules or graph.
- The list is in the parsed model's order. A project with no source files lists nothing. Syntax or semantic errors in sources do not fail the read; the result is what LikeC4 builds. A failure of the native build is an error with its own machine reason, never an empty list.
- The single read returns the generated view with that id, or `null` (CLI: exit 1, as released `get-*`) when no generated view has it, including the id of an authored view.
- Implicit views appear only when the project's `implicitViews` setting is `true`; the default is `false`, and a flat mutator, which has no project configuration, uses the default. LikeC4 builds no implicit view for an element that is already the `of` of an authored view, for a global FQN, or when the id is taken.
- An authored view replaces a generated one only when the authored declaration enters LikeC4's parsed model, which requires a body. A bodyless authored `view index` leaves the generated `index` in place; both the authored read and the generated read report `index`, and the guide says so.
- Authored views never appear in this surface, and the authored view reads stay unchanged.

A write whose selector names an id held by a generated view and by no authored declaration is refused with the machine reason `generated-view`, distinct from "no such view". An authored declaration with that id, with or without body, takes precedence and is selected normally. A selector with the native id of an unnamed authored view is "no such view". The refusal is decided at the state the write sees, including earlier batch steps, and the SDK writes stay synchronous. Creating or renaming an authored view to a generated id is not refused; when the declaration has a body it replaces the generated view, as LikeC4 does.

### Binding rule

For rename, move, conversion and `of` / `extends` changes, every reference in an affected interpretation, outside the text the operation rewrites on purpose, is classified before the write:

| Before | Required after | Otherwise |
| --- | --- | --- |
| Proven to link to one declaration | Links to the same declaration (through rewritten text where the operation rewrites it) | Refused |
| Proven to link to nothing | May stay unresolved or start linking to the edited view, as released view creation allows | — |
| Not provable (unrecovered text, an ambiguous binding) and possibly affected by the old or new name or scope | — | Refused |

A reference that linked to exactly one declaration and would become ambiguous is refused even when its text is not rewritten.

## Contract and invariants

| Surface | Fields and outcomes |
| --- | --- |
| View selector | Field `id`: a view id string, or an unnamed view address `{ file, occurrence }`. Address files use the released address key normalization for flat and bound modes; `occurrence` is a positive integer. Failures report on `id`, `id.file`, `id.occurrence`. In the CLI, `--id` stays a literal string, and `--view-address '<json>'` passes an address; giving both, or neither where a view is required, is refused on `id`. |
| Authored view read | An unnamed element view reports `address`; `id` stays `null`. Named views and every other field keep their shape. |
| View creation | `id` accepts `null` for an unnamed element view (CLI `--unnamed`); `tags`, `links`, `variant` as in the view update. An unnamed creation reports `address`; a named creation keeps its released result. |
| Rename | `renameView(id, newId)`; batch op `renameView` with `id`, `newId`; CLI `rename-view --id --new-id`. Result lists changed files. Named views only. |
| View update | Additional optional `type`, `target`, `extends`; `target` and `extends` accept `null` (CLI `--unset-target`, `--unset-extends`). Released fields keep their behavior. |
| Move | `moveView(selector, { file, folder? })`; batch op `moveView` with `id`, `file`, `folder`; CLI `move-view`. `folder` accepts `null` (CLI `--unset-folder`). Result lists changed files and, for an unnamed view, the new `address`. |
| Generated views | `listComputedViews()` and `getComputedView(id)`, asynchronous; CLI `list-computed-views`, `get-computed-view --id`; `--project` selects the project as for other reads. Not in batch apply, which carries mutations only. Results as in US-7. |
| Machine reasons | The SDK refusal is an `InvalidWriteError` on the selector field with a stable `reason`: `generated-view` for a generated id; a conversion refusal lists `incompatible` items with `{ file, line, column, kind, text }`, `kind` naming `property`, `rule`, `step`, `clause` or `incoming-reference`; a cross-interpretation conflict lists the reference and the projects. The generated-view read failure carries the reason `generated-views-unavailable`. The CLI and apply print the field path, the reason and each listed item on stderr and exit 1, as released rejections do. |
| CLI and apply | Each new mutation and field is available in the standalone CLI and in batch apply with the same names; object values accept JSON; batch reports rejection paths with the `mutations[i].` prefix and reports the new address of an unnamed creation or move. Reads are available in the SDK and the standalone CLI. |

- **INV-1** Each write selects exactly one authored declaration at the current state of the project. A batch step sees the results of earlier successful steps, including new and shifted unnamed addresses.
- **INV-2** All edits of one operation are applied atomically to the in-memory state and published atomically by a batch. Every value is checked before anything is changed. A refusal changes nothing and, in a batch, publishes nothing. CLI disk writes follow the released boundary named under Out.
- **INV-3** Every reference outside the text an operation rewrites or removes on purpose follows the binding rule in every interpretation of an edited file. Comments, unrelated text, BOM and line endings survive. A no-op request changes nothing.
- **INV-4** Only editable sources are written. A required edit in a read-only source, an import or unrecovered text refuses the operation.
- **INV-5** Authored and generated views are separate subjects: authored reads and writes address only declarations with a source location; the generated-view read never reports a source location or a writable address.
- **INV-6** SDK, CLI and batch accept the same values, refuse the same inputs on the same field paths with the same reasons, and report the same results, for every surface each transport carries per the contract table.

## Design and feasibility

The authored view index already keeps unnamed declarations, the reference catalogue already models view references by role, and the released global rename, element move and folder move establish the patterns for atomic multi-file rewrite, declaration transfer and reference-stability checks across interpretations. The native generated views and their provenance are available from LikeC4's parsed model of a project, where authored views carry a source document and generated ones do not; that computation is asynchronous, and its public entry point does not distinguish an empty project from a failed build. The grammar allows unnamed element views only and makes `of` and `extends` exclusive. [Spike](spikes/likec4-view-identity.md)

No new dependency, persistent state, migration, service or event is introduced.

## Edge cases and failures

- Two declarations share an id: rename, update, conversion and move of that id are refused on the selector, as released.
- An unnamed address after an earlier batch step created, removed or moved an unnamed view, or changed its folder, in the same file refers to the new numbering; moving an unnamed view shifts the numbering of both files.
- A rename or creation to an id that an implicit view or the generated `index` uses is accepted; the generated view disappears natively once the declaration has a body.
- A file with syntax errors: an edit that would leave an edited file unparsable is refused, as released.
- Several projects read a shared edited file: references and id collisions are checked in each interpretation; one reference that would need different text per project refuses the operation.
- Converting a view that another view extends away from element, or a dynamic view that a relationship or step navigates to away from dynamic, is refused, naming those references.
- Retargeting a view's `of` changes the scope of every view in its `extends` chain; any explicit reference there that would change target refuses the update.
- Moving a view out of a file another project also reads into a file that project does not read is refused, even without references.
- Generated view read when the native build fails: an error with reason `generated-views-unavailable`, not an empty list.

## Success criteria

| Criterion | Observable result |
| --- | --- |
| SC-001 · US-1 | Renaming element, dynamic and deployment views rewrites every reference role in every editable file and keeps unrelated same-text references; a new id taken in another interpretation, a read-only or unprovable reference, a reference that would become ambiguous, and one reference needing different text in two projects refuse with no file changed. |
| SC-002 · US-2 | Unnamed views read with `address` and `id: null`, counted over the whole file; get, update, remove, move and every rule operation select the addressed view; step, flow and parallel operations refuse it as not dynamic; invalid addresses refuse on their part; a later batch step resolves addresses after creation, removal, move and folder change in the new numbering; explicit unnamed creation works with and without `of` or `extends` and reports its address; an omitted id, `--unnamed` with `--id`, and an unnamed dynamic or deployment request refuse. |
| SC-003 · US-3 | Creation writes and rereads tags, links and a dynamic variant; an undeclared tag, an invalid URL or a variant on a non-dynamic view refuses with nothing written. |
| SC-004 · US-4 | Each of the six conversions succeeds on compatible content and rereads the new type with unchanged content; a relation predicate into dynamic, a `global predicate`, a leftover clause or variant, an incoming reference and an unnamed source each refuse with the full `incompatible` list and unchanged files; setting `variant` while entering dynamic and clearing it while leaving dynamic succeed in one patch; a same-type patch with another field applies that field. |
| SC-005 · US-5 | Setting, replacing, switching and clearing `of` and `extends` reread as requested; both clauses, an unresolved target, an invalid or cyclic parent and a changed explicit reference in the view, a direct child or a grandchild refuse; wildcard content follows the new scope. |
| SC-006 · US-6 | A named and an unnamed view move between files into the requested folder with leading and trailing comments kept and the source block kept; folder normalization and first-block choice match the folder move, including a block with a different shared style; an unresolvable reference, a `./` path, the current file, a read-only or unloaded destination, an id taken in the destination's interpretation, and a shared source whose destination another project does not read (no references) refuse; `/` and alias paths move; with two scoped views of one element the automatic drill-down follows the new order while explicit `navigateTo` keeps its target. |
| SC-007 · US-7 | With `implicitViews: true` the list reports the implicit views and the generated `index` with provenance, titles from the parsed model and nothing authored, skipping elements that are an authored view's `of`, global FQNs and taken ids; with the default or in a flat mutator only the generated `index`, if any, is reported; a bodyless authored `index` leaves the generated `index` listed; the generated `index` disappears after a full authored `index` is created and returns after it is removed; a write by a generated-only id refuses with reason `generated-view`, a write by an unnamed view's native id is "no such view"; a failed native build reports `generated-views-unavailable`. |
| SC-008 · INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 | Every new surface has unit coverage for behavior and refusal through each transport that carries it, including reasons and listed items; a late batch refusal leaves all files untouched; the user guides and grammar coverage matrix describe the shipped contract and lint passes. |

## Clarifications

- Unnamed address → `{ file, occurrence }`, 1-based among authored unnamed element views of the whole file in source order; valid in get, update, remove, rule and step operations where compatible; creation by explicit `id: null` or CLI flag; native hash ids excluded. The grammar admits unnamed element views only, so dynamic unnamed creation is refused.
- Rename → named views of all three types; rewrite proven references in all affected loaded interpretations; refuse on collision, protected or unprovable references; snapshots untouched and documented.
- Type conversion → strict in all six directions; refuse with a full list of incompatibilities.
- `of` / `extends` → `target` and `extends` in the view update with creation notation; `null` clears; final clauses exclusive; refuse on cycle, broken dependent view or changed binding.
- Move → separate operation with selector, `file` and optional `folder`; same project; omitted folder keeps the current one, `null` chooses no folder; imports are not added.
- Generated views → separate list and single read for one project with id, type, title and provenance; no source address or graph; distinct refusal for writes by generated ids.
- Creation fields → `tags`, `links`, `variant`; `order` and `routing` excluded.
- Move visibility (owner decision, round 1) → refused when an interpretation that saw the source declaration would not see the destination, even without references.
- Move drill-down (owner decision, round 1) → automatic drill-down follows LikeC4's order after the move; documented; written references keep their bindings.
- Type conversion API (lead decision) → the `type` field of the view update, so a conversion can clear `of`, `extends` or `variant` in the same atomic patch.
- Move to the current file (lead decision) → refused on `file`; folder changes within a file stay with the view update.
- Selector field and CLI flags (lead decision) → the selector stays in `id` (string or address object) so released field paths do not change; the CLI keeps `--id` literal and adds `--view-address`.
- Machine reasons (lead decision) → a stable `reason` on the SDK error, printed with the field path by the CLI and apply, exit 1 as released; no new exit codes.
- Dangling references (lead decision) → a reference that linked to nothing may start linking to a renamed or moved view, as released creation allows.

### Testing

Unit tests through Progon on Docker test VMs cover parser-backed SDK behavior and the CLI and batch contracts; StrykerJS runs once on the final source diff; `npm run build` and `npm run lint` check types, `tests/types` and the grammar coverage matrix. Integration, end-to-end, smoke and artifact contract tests are not enabled in this project.

## Open questions

None.

## Known residuals

None.

## FOR-PLAN backlog

- Grok r1 #1: the `extends` chain check reuses the traversal of the released frame resolution.
- Grok r1 #2: id collisions across interpretations reuse the project inventory of the released contribution check; uniqueness is a criterion separate from target change.
- Codex r1 #5, Grok r1 #7: telling a failed native build from an empty project, and fixing the source state for the asynchronous read, need more than LikeC4's public `parseModel`.
- Codex r1 #7: the synchronous `generated-view` decision uses LikeC4's deterministic generation rules on the current state.

## Work breakdown preview

1. View selector with unnamed addresses across reads, updates, removal, move, rule, step, flow and parallel operations; unnamed creation.
2. Creation fields: tags, links, variant.
3. Rename with reference rewriting across interpretations.
4. View update: patch evaluation, `of` / `extends` clauses and type conversion.
5. Cross-file move.
6. Generated view reads and the `generated-view` refusal.
7. CLI, batch, user guides and coverage matrix for all of the above.
