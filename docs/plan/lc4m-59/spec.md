# View identity, reading and writing

**Task** lc4m-59 · **Base** 0.21.0 · **Status** Ready for planning (closed at the round limit; see ОСТ-2-1) · **Date** 2026-12-09 · **Affects** likec4-mutator (SDK, standalone CLI, batch apply, user guides, grammar coverage matrix)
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
- Id collision checks of named view creation across other loaded projects; the released check of the selected project stays (lc4m-60).

## Scenarios and acceptance

**Write permissions (released, unchanged; owner decision on Stage 5 critique B1).** A source under a project root belongs to that project only and is editable there; a source outside every root that projects contribute through `include.paths` is read-only in every project that reads it; a source that no project owns or includes belongs to the implicit project and is editable there. So every editable file is read by exactly one interpretation, and a file read by several projects is always read-only. The per-interpretation rules below therefore act on references and declarations in such read-only shared files: an operation on an editable file checks every loaded interpretation it affects, including references and derived bindings in read-only shared files; a reference there is never rewritten, and an operation that would need to rewrite one, or would change its target against the binding rule, is refused as a whole. Rules worded for "several interpretations of an edited file" stay in force and reduce to the single owning interpretation on supported inputs.

### US-1 · Rename a named view · lc4m-15.57

Given a view declared once with an id, the caller renames it to a new id. The declaration's name changes, and every reference that links to that physical declaration is rewritten to the new id in every loaded interpretation that reads an edited file: `navigateTo` in predicate `with` bodies, relation predicates, dynamic steps and relationship bodies, `extends` of element views and other view references. Each physical reference has one outcome across all its interpretations. It is rewritten when at least one interpretation proves a link to the renamed declaration, every other interpretation proves a link to it or to nothing, and after the new text every interpretation that linked to nothing still links to nothing or links to that same declaration. A reference that no interpretation links to the renamed declaration stays as written, even when every interpretation links to nothing. Other references follow the binding rule below. The whole rename is refused, with nothing written, when:

- the new id is not one identifier;
- the new id is already declared by an authored view in any loaded interpretation that reads the renamed view's file or a file holding a rewritten reference;
- a reference that must be rewritten is in a read-only source, an import or unrecovered text, or unrecovered text in an affected interpretation may name the old or the new id;
- one physical reference links to the renamed declaration in one interpretation and to another declaration in another, or would link to another declaration after the new text; the refusal (reason `interpretation-conflict`) names the reference and each project with its binding (`edited`, `none` or `other`);
- the binding of a reference cannot be proven.

These refusals are reported on `newId`; selecting the view (no such view, a duplicated id) is refused on `id`. A rename to the current id changes nothing. Manual layout snapshots are not touched; the user guide states that a snapshot keyed by the old id no longer applies.

### US-2 · Address and create unnamed element views · lc4m-15.58

Given an authored unnamed element view, the authored view read reports `address`: the file and its 1-based occurrence among the authored unnamed element views of that file in source order, counted over the whole file regardless of read filters; its `id` stays `null`. The view selector (see the contract table) accepts the address wherever an operation selects one existing view: the single-view read, update, removal, move, the five view-rule operations, and the step, flow and parallel operations. Step, flow and parallel operations then refuse an addressed view on `id` as not a dynamic view, as they refuse a named element view today. A malformed address — invalid JSON, a wrong shape, a file that is not a string, an occurrence that is not a positive integer — is an `InvalidWriteError` without `reason` on `id`, `id.file` or `id.occurrence` (CLI `--view-address`, `--view-address.file`, `--view-address.occurrence`; batch `mutations[i].id…`) for writes and reads alike, before any other check. A well-formed address whose file is not loaded or whose occurrence is out of range is refused on `id.file` or `id.occurrence` by a write; the single-view read returns `null` for it, and the CLI reports not found with exit 1, as for a string id that names no view. The address is not stable across edits; after any successful write that changes the order of unnamed element views in a file (creation, removal, move into or out of the file, folder change) a later call or batch step resolves an address against the new numbering of that file. Moving or renaming a named view does not shift unnamed numbering.

Given an explicit request for an unnamed view, creation writes an unnamed element view with or without `of` or `extends`, with the same placement and checks as a named view, and reports the new view's address. The request must say so explicitly: in the SDK and batch an `id` of `null`; in the CLI the `--unnamed` flag. An omitted id without that flag is refused on `id`; `--unnamed` together with `--id` is refused on `id`. An unnamed request for a dynamic or deployment view is refused on `id`, because the grammar requires their names. The native generated id of an unnamed view (`view_…`) is not part of the contract: a selector with that id is "no such view".

### US-3 · Set tags, links and variant at creation · lc4m-15.59

Given a view creation with `tags`, `links` or `variant`, the new declaration contains them with the same values and checks as the released view update: declared tags only, valid link URLs with optional labels, and `variant` (`diagram` or `sequence`) for a dynamic view only. Every field, valid or not, is checked before anything is written; any failure refuses the whole creation on that field. Creation without these fields writes what it wrote before.

### US-4 · Convert a view between types · lc4m-15.60

Given a named view and a requested target type, the view update changes its type in all six directions. The whole patch is evaluated as one final declaration (see US-5, Patch evaluation). The header keyword changes; properties, rules, steps, tags, links and comments stay as written. The conversion is refused as a whole, listing every incompatible item, when any of the following holds in the final declaration:

- a property, rule, nested rule item or step is not in the target type's grammar, or is one that the released rule checks of the target type reject because LikeC4 drops or ignores it there (for example a relation predicate in a dynamic view's `include`, `with` on a wildcard in a dynamic view);
- a `global predicate` remains: it names a predicate group in an element view and a dynamic predicate group in a dynamic view, and deployment views do not accept it, so its target always changes or disappears;
- the `views` block the declaration is in after the whole patch (the final folder's block, or the current block when `folder` is omitted) has a shared style and the conversion crosses the deployment boundary: LikeC4 applies shared styles to element and dynamic views and not to deployment views, so the style would stop or start applying through the type change; the item (`shared-style`) points to the style in that block, which is not edited. Styles of a block the declaration leaves are not an item: losing or gaining them through `folder` is the released folder-move effect;
- a reference in the view breaks the binding rule under the target type (item `reference`): one that had a target would link elsewhere, stop resolving or become ambiguous, or one that linked to nothing would link to a declaration other than this view;
- `of`, `extends` or `variant` remains on a target type without it;
- an incoming reference requires the old type, such as an `extends` naming an element view or a `navigateTo` that requires a dynamic view;
- the view is unnamed and the target type is not element.

The same patch may clear `of`, `extends` or `variant` and set the new type in one atomic step; nothing else is removed implicitly. A `type` equal to the current type is a no-op for that field; the other fields of the patch apply as usual.

### US-5 · Retarget or clear `of` and `extends` · lc4m-15.61

Given an element view, named or addressed, the view update accepts `target` (the `of` element) and `extends` in the notation of view creation, each optionally `null` to clear it. Omitted fields keep the written clause. The final declaration has at most one of the two; a patch that would leave both is refused on the clause field it sets (on `target` when it sets both), so switching from one clause to the other clears the old one in the same patch. A new `target` must resolve to an element and a new `extends` to an element view declared once with a body, and must not close an `extends` cycle in any loaded interpretation that reads the view's file, even when its direct target is the same everywhere (refused on `extends`, naming the project with the cycle). A new clause is checked in every loaded interpretation that reads the view's file: in each it must link to the same physical declaration the caller selected, and it is refused otherwise, including when it does not resolve in one interpretation or links to another declaration of the same name there (reason `interpretation-conflict`, naming each project).

Explicit references are checked over the whole transitive `extends` chain in both directions: the view itself, every view that extends it directly or through other views, and the views whose scope it inherits. Each explicit reference follows the binding rule: one that had a target must keep it. This includes the written anchor of a wildcard expression such as `api` in `include api.*`. The elements a wildcard selects may change with the new scope as LikeC4 computes them, while its anchor keeps its target; a bare `*` has no anchor and simply follows the new scope.

**Patch evaluation.** A view update is checked as the final declaration after every field of the patch is applied: references in the final scope and the final folder. A field set to a value applies only to a final type that has it: `variant` to a final dynamic view, `target` and `extends` to a final element view; a value for a clause the final type lacks is refused on that field and never dropped (`{ type: 'element', variant: 'sequence' }` refuses on `variant`, written variant or not). A field set to `null` removes the clause if the declaration has it written, even when the final type lacks that clause (so `{ type: 'element', variant: null }` leaves a dynamic view with its variant removed, and `{ type: 'deployment', target: null }` clears `of`). A `null` for a clause the declaration does not have is a no-op when the source or the final type allows that clause, and is refused on that field when neither does, as the released update refuses `variant` on a view that is not dynamic. The released fields keep their checks and behavior otherwise.

### US-6 · Move a view declaration to another file · lc4m-15.62

Given a view selected by id or address and a destination file, the move writes the declaration into the destination file and removes it from its current file. It carries the same text as the released folder move: when the declaration stands on its own lines, its directly attached leading comments and the trailing comment of its last line; when it shares a line with other code, the declaration alone. The destination is a loaded editable file of the same project, other than the current file. The view goes into the destination's `views` block for the requested folder, with the released folder rules: an omitted folder keeps the effective folder of the view's current block; a value with a CR or LF is refused on `folder`, even when it is otherwise only whitespace; `null`, an empty or single-line whitespace-only string choose a block without folder; any other string chooses that folder, matched against block folders after the released normalization; of several matching blocks the first is used and the view goes at its end; a missing block is created at the end of the file. The source block stays, even when empty. The type, id, header and body are kept as written, re-indented. Shared styles of the destination block apply to element and dynamic views, as for a folder move, and not to deployment views.

The move is refused, with nothing written, when:

- the source is read-only or unrecovered (INV-4), on the selector, or the destination is read-only, not loaded or the current file, on `file`;
- a reference inside the moved text that had a target would link to another target, stop resolving or become ambiguous from the destination, including one that needs an import the destination lacks;
- the moved text holds an `icon` or `link` value starting with `./` or `../`; values starting with `/` or an alias resolve from the project and do not pin the declaration;
- any surviving reference in an affected interpretation breaks the binding rule: one that had a target would link elsewhere, stop resolving or become ambiguous, or one that linked to nothing would link to a declaration other than the moved view;
- a loaded interpretation that reads the source file does not read the destination file, even without references to the view: the moved view must stay visible in every interpretation that saw it, and a generated replacement does not count;
- the view's id is already declared by an authored view in an interpretation that reads the destination file;
- in an interpretation that reads the destination file but not the source file, a reference in the moved text, including `of` and `extends`, would not resolve or would link to another physical declaration than in the source's interpretations (reason `interpretation-conflict` on `file`, naming each project).

A refusal whose field is not named above is reported on `file`.

LikeC4 assigns the automatic drill-down of a computed element node that has no `navigateTo` yet when it computes views: among the successfully computed element views whose `viewOf` is that element and that have no `extends`, implicit views included, in the parsed model's order, it takes the first one other than the view the node is in. A move may change that order and so the automatically chosen view; this is allowed and the user guide states the rule as given here. Explicit `navigateTo` and other written references keep their targets (INV-3). A moved unnamed view reports its new address.

### US-7 · Read generated views · lc4m-15.77

Given an unambiguously selected project (the bound project, or the single project of a flat mutator), the caller lists the views LikeC4 generates for it and reads one of them by id. The source of truth is LikeC4's parsed model of that project, built from the sources as they are when the call starts; edits made while the call is pending do not affect its result. A view is generated when it is in that model and has no source document.

- Each result reports `id`, view type, `title` as the parsed model gives it, and `provenance`: `{ kind: 'implicit', element: <fqn> }` or `{ kind: 'generated-index' }`. Results have no file, source range, address, rules or graph.
- The list is in the parsed model's order. A project with no source files lists nothing. Syntax or semantic errors in sources do not fail the read; the result is what LikeC4 builds. A failure of the native build is an error with its own machine reason, never an empty list.
- The single read returns the generated view with that id, or `null` (CLI: exit 1, as released `get-*`) when no generated view has it, including the id of an authored view.
- Implicit views appear only when the project's `implicitViews` setting is `true`; the default is `false`, and a flat mutator, which has no project configuration, uses the default. LikeC4 builds no implicit view for an element that is already the `of` of an authored view, for a global FQN, or when the id is taken.
- LikeC4 suppresses a generated view when an authored declaration with that id survives parsing, which requires a body and, for `extends`, a resolved parent name; it later drops an extending view whose parent did not survive parsing. Three cases follow, and the guide states them. A bodyless `view index`, or `view index extends missing { include * }`: the generated `index` stays listed. `view index extends parent { include * }` with a bodyless `parent`: no generated `index` is built and the authored one is dropped, so the generated list has no `index` and the single generated read returns `null`. In every case the authored read reports the declaration and a write by `index` selects it.
- Authored views never appear in this surface, and the authored view reads stay unchanged.

A write whose selector names an id held by a generated view and by no authored declaration is refused with the machine reason `generated-view`, distinct from "no such view". An authored declaration with that id, with or without body, takes precedence and is selected normally. A selector with the native id of an unnamed authored view is "no such view". The refusal is decided at the state the write sees, including earlier batch steps, and the SDK writes stay synchronous. When an id matches no authored declaration and whether LikeC4 would generate it cannot be determined at that state, the write is refused with reason `generated-views-unavailable` instead of being reported as a missing view. Creating or renaming an authored view to a generated id is not refused; once the declaration survives LikeC4's parsing it suppresses the generated view, as LikeC4 does.

### Binding rule

For rename, move, conversion and `of` / `extends` changes, every reference in an affected interpretation, outside the text the operation rewrites on purpose, is classified before the write:

| Before | Required after | Otherwise |
| --- | --- | --- |
| Proven to link to one declaration | Links to the same declaration (through rewritten text where the operation rewrites it) | Refused |
| Proven to link to nothing | Stays unresolved, or links to the edited view only, as released view creation allows | Refused (it would link to another declaration) |
| Not provable (unrecovered text, an ambiguous binding) and possibly affected by the old or new name or scope | — | Refused |

A reference that linked to exactly one declaration and would become ambiguous is refused even when its text is not rewritten. The rule applies per interpretation; a physical reference whose interpretations need different outcomes is refused with reason `interpretation-conflict`.

## Contract and invariants

| Surface | Fields and outcomes |
| --- | --- |
| View selector | Field `id`: a view id string, or an unnamed view address `{ file, occurrence }`. Address files use the released address key normalization for flat and bound modes; `occurrence` is a positive integer. Failures report on `id`, `id.file`, `id.occurrence`; batch prefixes `mutations[i].`. In the CLI, `--id` stays a literal string, and `--view-address '<json>'` passes an address; giving both, or neither where a view is required, is refused on `--id`; invalid JSON or a wrong shape is refused on `--view-address`, and a part on `--view-address.file` or `--view-address.occurrence`, following the released rule that the flag replaces the mutation path. |
| Authored view read | An unnamed element view reports `address`; `id` stays `null`. Named views and every other field keep their shape. The CLI text of `list-views` prints an unnamed view's address as `<file> #<occurrence>` in place of `<unnamed>`, and `get-view` adds an `Address` line in the same form (it prints no ID line for an unnamed view). `list-views-blocks` keeps `<unnamed>` in its views list. |
| View creation | `id` accepts `null` for an unnamed element view (CLI `--unnamed`); `tags`, `links`, `variant` as in the view update. An unnamed creation returns `{ address }`; a named creation keeps its released result (no value). |
| Rename | `renameView(id, newId)`; batch op `renameView` with `id`, `newId`; CLI `rename-view --id --new-id`. Result lists changed files. Named views only. |
| Write results in the CLI and apply | The CLI `--json` envelope `{ operation, result }` carries the SDK result, including `address`; a named creation keeps its released `result: null`. Text mode of the CLI and apply print the released result lines plus one line `address: <file> #<occurrence>` for an unnamed creation or move. |
| View update | Additional optional `type`, `target`, `extends`; `target` and `extends` accept `null` (CLI `--unset-target`, `--unset-extends`). Released fields keep their behavior. |
| Move | `moveView(selector, { file, folder? })`; batch op `moveView` with `id`, `file`, `folder`; CLI `move-view`. `folder` accepts `null` (CLI `--unset-folder`). Result lists changed files and, for an unnamed view, the new `address`. |
| Generated views | `listComputedViews()` and `getComputedView(id)`, asynchronous; CLI `list-computed-views`, `get-computed-view --id`; `--project` selects the project as for other reads. Not in batch apply, which carries mutations only. Results as in US-7. |
| Machine reasons | New write refusals are `InvalidWriteError`s with a stable `reason`. Released refusals of other operations, including "no such view" and the reasons `AuthoredExtendError` already has, keep their shape. `generated-view` on the selector field. `incompatible-conversion` lists every incompatible item, including `{ kind: 'unnamed' }` for an unnamed source, as `incompatible` items `{ file, line, column, kind, text }` at their positions before the write, `kind` one of `property`, `rule`, `step`, `clause`, `reference`, `shared-style`, `incoming-reference`, `unnamed`; its field is `id` when the source is unnamed, else the clause field (`target`, `extends`, `variant`) when every item is that one written clause, else `type`. A value for a clause the final type lacks is a plain refusal on that field before conversion is judged, not an `incompatible-conversion` item. `interpretation-conflict` on the input field that caused the divergence (`newId`, `target`, `extends`, the selector or `file`); it lists `conflicts` items `{ file, line, column, text, bindings }`, where the position and text are those of the existing reference, or for a clause the operation adds, the header of the view and the proposed clause text; `bindings` holds one `{ project, binding }` per interpretation, `binding` one of `edited` (links to the declaration the operation edits or selects), `none` (links to nothing), `other` (links to another declaration, with its `file`, `line`, `column`). `generated-views-unavailable` on the selector field for a write. A failed generated-view list or single read throws an error of its own type with `reason: 'generated-views-unavailable'` and no field. The CLI and apply print refusals on stderr and exit 1 in the released form of authored-extend refusals: the field path, the detail prefixed `[<reason>]`, then one indented line per item, `<file>:<line>:<column> <kind> <text>` for `incompatible` and `<file>:<line>:<column> <text>` followed by one indented `[<project>] <binding>` line per binding for `conflicts`. A failed generated-view read in the CLI prints `Error: [generated-views-unavailable] <detail>` and exits 1. |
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
- A rename or creation to an id that an implicit view or the generated `index` uses is accepted; the generated view disappears natively once the declaration survives LikeC4's parsing (US-7).
- A file with syntax errors: an edit that would leave an edited file unparsable is refused, as released.
- Several projects read a read-only shared file that references an edited view: each of their interpretations is checked; the reference is never rewritten, so a rename that would need to rewrite it is refused, with `interpretation-conflict` when its bindings differ across those projects (for example `edited` in one, `other` in another) and as a read-only reference otherwise. An edit in the owning project that keeps every shared reference's target succeeds. Named view creation keeps its released id check, which covers the selected project only (tracked separately as lc4m-60).
- Converting a view that another view extends away from element, or a dynamic view that a relationship or step navigates to away from dynamic, is refused, naming those references.
- Retargeting a view's `of` changes the scope of every view in its `extends` chain; any explicit reference there that would change target refuses the update.
- Moving a view between files: both files are editable files of one project and are read by that project only, so the visibility rule of US-6 holds by construction on supported inputs; references to the moved view from read-only shared files keep their targets in that project.
- Generated view read when the native build fails: an error with reason `generated-views-unavailable`, not an empty list.

## Success criteria

| Criterion | Observable result |
| --- | --- |
| SC-001 · US-1 | Renaming element, dynamic and deployment views rewrites every reference role in every editable file and keeps unrelated same-text references; a rename succeeds while a read-only shared file read by several projects holds same-text references that link to other declarations or to nothing in each of them, and those references keep their text and targets; a reference that links to nothing in every interpretation keeps its text; a new id taken by an authored view in the renamed view's project, a reference that must be rewritten in a read-only source (a shared file linking to the renamed view in every project that reads it), an unprovable reference, a reference that would become ambiguous, and one read-only shared reference linking to the renamed view in one project and to another declaration in another refuse with no file changed, the last with `interpretation-conflict` and `bindings` `edited` / `other` in every transport. |
| SC-002 · US-2 | Unnamed views read with `address` and `id: null`, counted over the whole file, and the CLI text shows `<file> #<occurrence>`; get, update, remove, move and every rule operation select the addressed view; step, flow and parallel operations refuse it as not dynamic; a malformed address (invalid JSON, wrong shape, occurrence 0) refuses on the same part for reads and writes in SDK, batch and CLI paths; a well-formed address with an unloaded file or out-of-range occurrence refuses a write on its part and makes the single read return `null` (CLI exit 1); a later batch step resolves addresses after creation, removal, move and folder change in the new numbering; explicit unnamed creation works with and without `of` or `extends` and reports its address in the SDK result, the CLI JSON and text output and the apply output, while a named creation keeps `result: null`; an omitted id, `--unnamed` with `--id`, and an unnamed dynamic or deployment request refuse. |
| SC-003 · US-3 | Creation writes and rereads tags, links and a dynamic variant; an undeclared tag, an invalid URL or a variant on a non-dynamic view refuses with nothing written. |
| SC-004 · US-4 | Each of the six conversions succeeds on compatible content and rereads the new type with unchanged content; a relation predicate into dynamic, a `global predicate`, a shared style of the final block when converting to or from deployment, a leftover clause or variant, an incoming reference, a dangling reference that would link to another declaration, and an unnamed source each refuse with `incompatible-conversion`, the full `incompatible` list with the specified field and unchanged files; a dangling reference that would link to the converted view itself is accepted; `{ type: 'deployment', folder }` out of a styled block into an unstyled one succeeds and the reverse into a styled block refuses; setting `variant` while entering dynamic and clearing it with `variant: null` while leaving dynamic succeed in one patch; `{ type: 'element', variant: 'sequence' }` refuses on `variant` whether or not a variant is written; leaving element with `target: null` or `extends: null` in the same patch succeeds; `variant: null` on a non-dynamic view without conversion refuses as released; a same-type patch with another field applies that field. |
| SC-005 · US-5 | Setting, replacing, switching and clearing `of` and `extends` reread as requested; both clauses, an unresolved target, an invalid or cyclic parent, a new `extends` that closes a cycle through a view declared in a read-only shared file, an update of a view declared in a read-only shared file (INV-4, on the selector), and a changed explicit reference in the view, a direct child or a grandchild, including a child declared in a read-only shared file, refuse; a bare `*` follows the new scope while a wildcard anchor such as `api` in `api.*` whose target would change refuses. |
| SC-006 · US-6 | A named and an unnamed view move between files into the requested folder with their comment text as the folder move carries it, for a declaration on its own lines and one sharing a line, and the source block kept; folder normalization and first-block choice match the folder move, including reuse of a block whose folder matches after normalization and a block with a different shared style; an unresolvable reference, a `./` path, the current file, a folder with a line break including a whitespace-only one, a read-only or unloaded destination, an id taken in the destination's interpretation, a dangling reference that would link to another declaration, and a read-only source (a view declared in a shared file) refuse; a dangling reference may start linking to the moved view; references from a read-only shared file keep their targets across the move; `/` and alias paths move; with two scoped views of one element, a node outside both follows the new order, a node inside the first of them gets the other one, and explicit `navigateTo` keeps its target. |
| SC-007 · US-7 | With `implicitViews: true` the list reports the implicit views and the generated `index` in the parsed model's order with provenance, titles from the parsed model and nothing authored, skipping elements that are an authored view's `of`, global FQNs and taken ids; with the default or in a flat mutator only the generated `index`, if any, is reported; the single read returns a generated view or `null`; a result reflects the sources at the start of the call even when an edit follows before it resolves; a bodyless authored `index` and `index extends missing` leave the generated `index` listed, while `index extends parent` with a bodyless `parent` leaves no `index` in the list and the single read `null`, and in all three authored reads and writes select the declaration; the generated `index` disappears after a full authored `index` is created and returns after it is removed; a write by a generated-only id refuses with reason `generated-view`, a write by an unnamed view's native id is "no such view"; a failed native build throws `generated-views-unavailable` from the list and single read (CLI exit 1) and refuses a write whose id cannot be classified. |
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
- Machine reasons (lead decision) → a stable `reason` on the SDK error, printed with the field path by the CLI and apply in the released `[reason]` form, exit 1 as released; no new exit codes; released refusals unchanged.
- Dangling references (lead decision) → a reference that linked to nothing may start linking to the renamed or moved view, and to nothing else, as released creation allows.
- New clause in a shared file (lead decision, round 2) → refused unless it links to the same chosen declaration in every interpretation that reads the file; consistent with the owner's rule of refusing unproven bindings.
- Named creation across projects (lead decision, round 2) → the released id check stays; the cross-project gap is a pre-existing defect tracked as lc4m-60, outside the seven source tasks.
- Shared styles with `type` and `folder` in one patch (lead decision, round 3) → judged against the block the declaration ends up in; styles gained or lost by changing the folder are the released folder-move effect.
- A clause value the final type lacks (lead decision, round 3) → refused on that field, never dropped.
- A moved view seen for the first time by a project that reads only the destination (lead decision, round 3) → its references must link to the same physical declarations as in the source's projects, else `interpretation-conflict` on `file`; same rule as a new clause in a shared file. Under the released write permissions (owner decision, Stage 5) this case cannot arise: source and destination are editable files of one project.
- Write permissions of shared files (owner decision, Stage 5 critique B1) → unchanged: files read by several projects stay read-only; scenarios that edit such a file are replaced by reachable ones (edits in the owning file with shared references kept, and refusals where a shared reference would need rewriting or change target). Options not taken: editable shared sources with a write owner (new product contract for every write); testing through an artificial loader (checks a state users cannot reach).

### Testing

Unit tests through Progon on Docker test VMs cover parser-backed SDK behavior and the CLI and batch contracts; StrykerJS runs once on the final source diff; `npm run build` and `npm run lint` check types, `tests/types` and the grammar coverage matrix. Integration, end-to-end, smoke and artifact contract tests are not enabled in this project.

## Open questions

None.

## Known residuals

- **ОСТ-2-1** · The spec critique closed at its limit of three rounds. The edits made after round 3 (Codex r3 #1–#8, Grok r3 #1–#7: rename outcome of a reference, final-block shared styles, refused clause values, per-interpretation cycles, destination-only projects in a move, binding representation and output format of refusals, address read outcomes, generated `index` with an extending child of a bodyless parent, drill-down via computed `viewOf`, CR/LF folders) were not re-reviewed by a spec critic. The plan critics check them against the code as part of plan critique.
- **ОСТ-5-1** · MAJOR · The owner decision on Stage 5 completeness finding B1 (released write permissions kept) added the "Write permissions" paragraph and rewrote the shared-file edge cases, SC-001, SC-005 and SC-006 after all critique rounds; no spec critic reviewed it. Carrier: review of the waves that contain T007–T010 and T013.

## FOR-PLAN backlog

- Grok r1 #1: the `extends` chain check reuses the traversal of the released frame resolution.
- Grok r1 #2: id collisions across interpretations reuse the project inventory of the released contribution check; uniqueness is a criterion separate from target change.
- Codex r1 #5, Grok r1 #7: telling a failed native build from an empty project, and fixing the source state for the asynchronous read, need more than LikeC4's public `parseModel`.
- Codex r1 #7, Codex r2 #5: the synchronous `generated-view` decision uses LikeC4's deterministic generation rules on the current state; its equivalence to the native parsed model, including the parse-time suppression and later drop of extending views (Codex r3 #1), needs proof in tests.

## Work breakdown preview

1. View selector with unnamed addresses across reads, updates, removal, move, rule, step, flow and parallel operations; unnamed creation.
2. Creation fields: tags, links, variant.
3. Rename with reference rewriting across interpretations.
4. View update: patch evaluation, `of` / `extends` clauses and type conversion.
5. Cross-file move.
6. Generated view reads and the `generated-view` refusal.
7. CLI, batch, user guides and coverage matrix for all of the above.

## Changelog

- 2026-12-09 · Repair after READY (Stage 5 completeness critic, finding B1; owner decision A, coordinator). Changed: the "Write permissions" paragraph at the top of "Scenarios and acceptance"; the edge cases about shared files and moves between files; SC-001, SC-005, SC-006; the decision log. Why: a file read by several projects is always read-only under the released loader (src/workspace/discovery.ts:188-198), so scenarios that edited such a file were unreachable. Rebuilt below: plan T007-T009, gates and traceability; test rows R021-R024, R032-R034, R038, R043, R044, R047, R052, R076, R078; task bodies T007-T010, T013 (a032a4d and the Skein bodies). Re-check: the reviews of the waves with these tasks (residual ОСТ-5-1).
