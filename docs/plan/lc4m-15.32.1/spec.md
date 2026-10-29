# Spec: View styling and the `global` block

**Date** 2026-10-26 · **Status** READY-FOR-PLANNING (owner's round limit) · **Task**: lc4m-15.32.1 (run 1 of lc4m-15.32, epic lc4m-15, stage 6, parts A and C) · **Affects**: likec4-mutator (library, `apply`, generated CLI commands, README, CHANGELOG, docs/likec4-coverage.md)
**Type**: feature (+ behaviour changes: references inside `global { }` become modelled) · **Based on**: lc4m-15.29 spec (views, D21–D43), lc4m-15.30 spec (reference policy, placement and file choice), lc4m-15.31 (CLI command per operation); spike `spikes/01-view-styles-globals.ts` (LikeC4 1.60.0)

Identifiers: scenarios `US-N`, invariants `INV-N`, other requirements `FR-NNN`, success criteria `SC-NNN`. Decisions of this run are D177–D192 (decision comment on lc4m-15.32.1, listed in "Load-bearing decisions"); earlier decisions of the epic are cited by number (D18, D21–D43 of lc4m-15.29, the reference policy of lc4m-15.30).

## Problem / Goal

The view rules that style a view — `style`, `group`, `rank`, `includeAncestors`, references to globals — are reported today only as opaque positions: they can be removed or replaced by an `include`, never created or edited. The view properties `order`, `routing` (new in LikeC4 1.60.0) and dynamic `variant`, the `routing` of `autoLayout`, the folder of a `views` block and its shared styles are not read at all, and a view cannot change folder. The `global { }` block is not read, cannot be written, and every element reference inside it blocks renames, moves and removals of what it names.

Goal: read every construct of parts A and C of lc4m-15.32 structurally, add, update and remove each through the library and `apply` (and the generated CLI commands), reject before writing what LikeC4 1.60.0 would reject, report as an error or silently drop, and prove each write against LikeC4's own parse and computed views.

## Scope

**In scope**
- **A. View styling.**
  - Rules of element, dynamic and deployment views, read structurally and written: `style` (targets, style fields, `notation`), `group` (title, `color` / `border` / `opacity`, nested rules in order), `rank` (value, targets), `includeAncestors`, `global predicate` / `global style` references; rules inside groups addressed, added, updated, removed and moved.
  - View properties: `order`, `routing`, dynamic `variant`; `autoLayout` `routing` read.
  - `views` blocks: listed with their folder, their shared styles and their views; shared styles added, updated and removed; a block's folder set or removed; a view moved into the block of another folder in its file; `addView` into a folder.
- **C. `global` block.** Predicate groups, dynamic predicate groups, global styles and style groups read across files and written (definitions added, updated, renamed, removed; rules inside groups added, updated, removed); a `global` block created when missing; view references to globals resolved; element references inside `global { }` resolved, rewritten by rename / move and handled by the removal policy.
- `apply` operations (and their generated CLI commands) for every new write.
- Test helper extensions: LikeC4's computed node styles, groups, ranks, variant, routing, order and title path.
- Coverage rows A and C of lc4m-15.32 "Coverage rows to update".

**Not in scope**
- Parts B, D, E, F, G of lc4m-15.32 (runs lc4m-15.32.2 … .5).
- Markdown values (part F): `notation` and group titles are written as single-line strings (D191).
- `sizing` in style rules (not read anywhere in the library today; part B / G): kept as written by every edit.
- Moving a view to another file; renaming a view; changing its type (lc4m-15.29 out-of-scope list).
- Project configuration (`styles.defaults.view.routing`, part D): the library reports what the files say.

**Deliberately deferred**
- Structured input for predicate expressions and style / rank targets: they stay text, checked by parsing (D23, D177).
- A move operation for shared `views`-block styles and for rules inside global groups: their order is set by the insertion position of an add (remove and add again); groups inside views do get a move (D178).

## Scenarios and acceptance

### US-1 — Read style rules (P1)
- **Acceptance**: Given element, dynamic and deployment views with `style` rules whose targets use every `FqnExpr` form (`*`, element references with no selector, `.*`, `.**`, `._`, `element.kind =` / `!=`, `element.tag =` / `!=`) and whose bodies use every style property of the grammar and `notation`, when the caller reads the view, then each `style` rule reports, besides its kind, index, text and range: its targets in order, each with its source text and structure as an element expression of lc4m-15.29 US-3 (references resolved in the rule's scope, deployment targets in deployment views), its style fields as written (D18; the element style shape), and its `notation` (single line).
- Values agree with LikeC4's parsed rule `{ targets, style, notation }` for the same text (INV-4), except D18 written forms and `sizing`, which LikeC4 parses and the library does not report (D188).

### US-2 — Read groups, rank, `includeAncestors` and global references (P1)
- **Acceptance**: Given an element view with nested groups (with and without a title and props), `rank` rules (with every `RankValue` and without a value) and references to globals, a dynamic view with `global predicate` / `global style` references and a deployment view with `includeAncestors`, when the caller reads them, then:
  - a `group` reports its title, `color`, `border`, `opacity` as written and its rules in source order — predicates (as lc4m-15.29 US-3), `global predicate` references and nested groups, recursively;
  - a `rank` reports its value as written (absent when not written; LikeC4 then uses `same`) and its targets as in US-1;
  - `includeAncestors` reports its boolean;
  - a `global predicate` / `global style` reference reports the name as written and whether it resolves to a definition of the right type for the view (D185): an element view's `global predicate` to a predicate group, a dynamic view's to a dynamic predicate group, `global style` to a global style or style group.
- Every rule, at every depth, reports its **path** (D178): `[i]` at the top level of the view's rule list, `[i, j]` for rule `j` of the group at `i`, and so on; `index` keeps its meaning (the position at the top level) for top-level rules and is the position in the enclosing group's list for nested ones.
- Values agree with LikeC4's parsed rules (`{ title, groupRules, color, border, opacity }`, `{ rank, targets }`, `{ includeAncestors }`, `{ predicateId }`, `{ styleId }`) (INV-4).

### US-3 — Read view properties `order`, `routing`, `variant` and `autoLayout` routing (P1)
- **Acceptance**: Given views with `order`, `routing` and (dynamic) `variant` and `autoLayout` rules with a routing, when the caller reads them, then the view reports `order`, `routing` and `variant` as written (own values, D21: the view property only, not the routing LikeC4 derives from the last `autoLayout`) and each `autoLayout` rule reports its `routing` when written (D181).
- `order` agrees with LikeC4's parsed `order` (a negative or non-integer `order` is a LikeC4 error that drops the property; it is reported as written and marked as not applied — see Edge cases); `variant` with LikeC4's parsed `variant`; the view `routing` with LikeC4's parsed routing when no `autoLayout` routing is written after it, and LikeC4's effective routing equals "the view property, else the last `autoLayout`'s routing" (INV-4).

### US-4 — Read `views` blocks: folders and shared styles (P1)
- **Acceptance**: Given several files with several `views` blocks — with and without a folder string, with and without shared `style` / `global style` rules — when the caller lists the `views` blocks, then each block is reported with its file, its position among the `views` blocks of that file (its address, D179), its folder (as LikeC4 reads it: single line, empty means none), its shared styles as rules (US-1, US-2 shapes; kinds `style` and `globalStyle` only) with paths, and the ids of the views it declares in source order. A view's own `folder` (lc4m-15.29 US-1) is unchanged.
- Shared styles agree with the rules LikeC4 prepends to each element and dynamic view of the block (and not to its deployment views) (INV-4).

### US-5 — Read the `global` block (P1)
- **Acceptance**: Given `global { }` blocks in several files holding predicate groups, dynamic predicate groups, global styles and style groups in any order, when the caller reads the globals, then every definition is reported with its type, name, file and source range: predicate groups and dynamic predicate groups with their predicates in order (as view rules, kinds `include` / `exclude`, with paths), global styles with targets, style fields and notation (US-1), style groups with their `style` rules in order. Element references inside them resolve as LikeC4 resolves references inside `global { }` (element, then deployment node, then instance; D184).
- A name defined more than once in its namespace (LikeC4 error `Duplicate …`) is reported for each definition; writes addressing it are rejected as ambiguous (INV-3). A name may be reused across namespaces: predicate groups and dynamic predicate groups share one namespace, global styles and style groups another (spike: `predicateGroup g` and `style g` coexist without an error).
- Values agree with LikeC4's parsed globals (`predicates`, `dynamicPredicates`, `styles`) (INV-4).

### US-6 — Add, update, replace and remove view rules of every kind (P1)
- **Kinds covered** (the single statement of which operation takes which rule kind; summaries elsewhere refer to it). Add and replace take every rule kind except `autoLayout`, which is written only through `updateView({ autoLayout })` (lc4m-15.29 D33, D181). Update (a patch) takes `style`, `group`, `rank`, `includeAncestors`, `globalPredicate` and `globalStyle` rules; an `include` / `exclude` rule is not patched but replaced whole (`replaceViewRule`, as today). Remove by address and move take every rule kind, `autoLayout` included. Inside a global group (US-9) the same holds, with one difference: the group's update of a predicate rule takes a whole replacement predicate (kind and expression), because global groups have no replace operation. FR-002's tables list the kinds a container may hold, `autoLayout` among them; they are not a promise that every listed kind is an input of add / replace / update.
- **Acceptance (add)**: Given a named view, when the caller adds a rule of any kind of the list below (D177: `include` / `exclude` by expression text; `style` by targets text, style fields and notation; `group` by title, props and nested rules; `rank` by value and targets text; `includeAncestors` by value; `global predicate` / `global style` by name) before a rule address or into a group (D178), then the rule is written there and the view reads back with it at the expected path, the other rules in their order; LikeC4's computed view after the write equals the expectation for the rule (FR-001).
- **Update** (`updateViewRule`, D187): a style rule's targets (REPLACE), style fields (MERGE per field, `null` removes a field), notation (REPLACE, `null` removes); a group's title and props (REPLACE, `null` removes); a rank's value (`null` removes, LikeC4 then uses `same`) and targets; `includeAncestors`' value; a global reference's name. Untouched text inside the rule (comments, separators, field order) is kept; patching a predicate rule is rejected (it is replaced, as today).
- **Replace** a rule at an address with a rule of any kind add takes; **remove** a rule at any address, nested ones included; a group goes with its nested rules.
- **Move** (`moveViewRule`) a rule from one address to another position — between top-level positions, into a group, out of a group, between groups — with source and destination addressed in the pre-move state (as lc4m-15.29 D37); moving a group into itself or one of its descendants is rejected.
- Rejected before writing (FR-002): a rule kind the view type does not have (`group` and `rank` outside element views; `includeAncestors` outside deployment views; `global style` in deployment views; `global predicate` in deployment views; `exclude` in dynamic views; group nesting outside a group's allowed members: only predicates, `global predicate` and groups); targets that are not exactly one `FqnExpressions` (a `where`, a `with`, a trailing comma, another rule) or that do not resolve in the rule's scope; undeclared kinds, tags or custom colors; invalid style values (the element style checks: theme or declared custom color, library icon, no `file://`, opacity 0%–100%, keyword values); `element.kind` / `element.tag` targets in a deployment view's `style` (LikeC4 drops the whole view silently — spike); a `rank same` (written `same`) whose element-reference targets do not all share one written parent (LikeC4 error `All targets must have the same parent rank same`); a global reference whose name resolves to no definition of the right type (LikeC4 `Could not resolve reference`); a notation or group title containing a line break; an address that does not exist or whose text guard does not match.

### US-7 — Update view properties `order`, `routing`, `variant` (P1)
- **Acceptance**: Given a named view, when the caller patches `order` (a non-negative safe integer), `routing` (`spline` | `ortho`) or, for a dynamic view, `variant` (`diagram` | `sequence`), then each replaces the property in place or adds it where the grammar puts properties (after tags, before the first rule or step), `null` removes it; the view reads back with the value, LikeC4's parsed and computed view carry it (computed `order`, `variant`, `routing` — the computed routing is `ortho` or absent).
- Rejected: an `order` that is negative, not an integer or not a safe integer; a `routing` or `variant` outside the keyword set; `variant` on an element or deployment view. Writing a view `routing` while an `autoLayout` routing exists is accepted (LikeC4 warns, no error, INV-1) and documented.

### US-8 — Folders and shared styles of `views` blocks (P1)
- **Acceptance (view folder)**: Given a named view, when the caller sets its `folder` to a string or to `null`, then the view's declaration — its text as written — is moved into the first `views` block of the same file whose folder equals the value (`null` or `''`: a block without folder), or into a new block with that folder at the end of the file when there is none (D180); the view reads back with that folder; LikeC4's computed title path is `<folder> / <title or id>`. Setting the folder the view already has changes nothing. The block it leaves stays, emptied or not.
- **Acceptance (`addView`)**: `addView` takes an optional `folder` and writes the new view into the first block of the chosen file with that folder, creating the block at the end of the file when there is none; without `folder` it behaves as today (first `views` block of the file, whatever its folder).
- **Acceptance (block)**: Given a `views` block address (file and position), when the caller sets the block's folder (or removes it with `null`), every view of the block reads back with that folder; when the caller adds, updates or removes a shared style (kinds `style` and `globalStyle`, US-6 rules and checks, scope of a `views` block: element, then deployment node, then instance), each element and dynamic view of the block computes with it.
- Rejected: a folder with a line break; a block address that does not exist; a shared rule of another kind; everything US-6 rejects for the rule; a move that would change what a surviving reference links to (INV-8; a reference inside the moved view resolves in the same document, so this rejects nothing expected — the check runs as for every write).

### US-9 — Add, update, rename and remove global definitions (P1)
- **Acceptance (add)**: Given any loaded workspace, when the caller adds a predicate group or dynamic predicate group (name, predicates), a global style (id, targets, style fields, notation) or a style group (id, `style` rules), with an optional `file`, then the definition is appended to the first `global` block of the chosen file — by default the first file in LikeC4 document order that has one, else the first file with a `model` block, else the first file, as for other blocks (lc4m-15.30 placement); a missing block is created at the end of the chosen file — and reads back as US-5; a view referencing it computes with it.
- **Update**: a global style's targets, fields and notation as a style rule (US-6 update); rules inside a group added, updated and removed (predicates inside predicate groups, `include` only in dynamic ones; `style` rules inside style groups), with the US-6 checks for the rule in the global scope. Updating a predicate rule of a group replaces it whole: the caller gives the new kind and expression (`include` ↔ `exclude` allowed in a predicate group; only `include` in a dynamic predicate group); a `style` rule of a style group is patched as a view style rule (US-6 update). An invalid replacement or patch is rejected with nothing changed, the group keeping its rule (so the last predicate of a group can be changed without emptying it, INV-10). Library, `apply` and CLI acceptance cover a kind change, an expression change and a rejected replacement.
- **Rename** a definition: every `global predicate` / `global style` reference to it in every loaded file is rewritten in the same write (D183); the new name must be free in its namespace and one `Id` token.
- **Remove** a definition: rejected while any written reference refers to it — a rule of a view (at any depth) or a shared style of a `views` block, whether the block declares views or not — with an error listing every reference with file, line, column and its container (the view, or the `views` block when the reference is a shared style); with `cascade: true` every referring rule is removed, shared block styles included (a view group it empties goes with it, as for other cascades), and a removal that would leave a view without its last content-producing statement is rejected in both modes (D183; a `global predicate` to a non-empty predicate group counts as content).
- Rejected: a name that is not one `Id` token or is already used in its namespace (LikeC4 `Duplicate …`); an empty definition (a group without predicates, a style group without styles — LikeC4 drops it silently and ignores references to it); a predicate kind the group type does not have (`exclude` in a dynamic predicate group); a rule check failing in the global scope; a global addressed by a name that is unknown or ambiguous.

### US-10 — References inside `global { }` (P1)
Every reference class the library models in views is modelled inside `global { }` (D184). **Each existing operation keeps its own policy and modes; the references inside globals only join the set it already handles.** The table below is the single statement of the outcomes; every summary elsewhere in this spec refers to it and does not restate it.

| Reference class inside `global { }` | Operation | Default | `cascade: true` |
|---|---|---|---|
| element (predicate items, style targets, `where` / `with` subjects) | `renameElement`, `moveElement` | rewritten like references in views (lc4m-15.30), instead of rejecting | — (no mode) |
| element | `removeElement` | rejected, listing them | the predicate item or style target is removed; an emptied rule goes with it |
| deployment node / instance (LikeC4 resolves `global` references to elements, then deployment nodes, then instances) | `removeDeploymentNode`, `removeDeploymentInstance` | rejected, listing them | the item or target is removed, as for the same references in deployment views |
| deployment node and instance declared in the removed `extend` block (or inside the subtrees it removes) | `removeDeploymentExtend` | rejected, listing them, like the external references that reject it today (it has no cascade mode, and gets none in this run) | — (no mode) |
| `navigateTo` in a `with { }` of a global predicate | `removeView` | rejected, listing it | the `navigateTo` property is removed; a `with { }` it empties goes with it |
| kind and tag (`element.kind`, `element.tag`, `where kind is …`, `where tag is …`, negated and participant forms) | `renameKind`, `renameTag` | rewritten, with the collision and ambiguity protection of views | — (no mode) |
| kind and tag | `removeKind`, `removeTag` | rejected while used (they have no cascade mode); the use reports name the place as a modelled place instead of `global-or-import` | — (no mode) |

- In every row a cascade that would empty a global definition — its last predicate, the last target of a global style, the last `style` rule of a style group — is rejected in both modes (INV-10); every write keeps surviving references resolving the same (INV-8); a rejected or failing write changes no file (INV-2, FR-003).
- **Acceptance**: each row has a library test of its default outcome and, where the operation has a cascade mode, of its cascade outcome, with LikeC4 validating every accepted result and sources byte-identical after every rejection (the `removeDeploymentExtend` row with a referenced node and with a referenced instance; the `removeView` cascade row with the removed declaration absent and every other computed named view kept, INV-9); one `apply` test per operation family (element, deployment, view, kind / tag).

### US-11 — `apply` and CLI (P1)
- **Acceptance**: Every new write of US-6, US-7, US-8, US-9 is an `apply` operation with the same fields and strict validation (unknown fields rejected, `mutations[i].<path>` errors, nothing written on error, exit 1), and has a generated CLI command (lc4m-15.31: one command per `apply` operation; nested fields as JSON); every new read method has a read command. `updateView` in `apply` accepts `order`, `routing`, `variant`, `folder`; `addView` accepts `folder`.

## Architecture overview

### Load-bearing decisions
| # | Decision | Why | Rejected |
|---|---|---|---|
| D177 | Rule input by kind: structured fields for style / group / rank / `includeAncestors` / global references; predicate expressions and style / rank targets as text | style fields reuse the element style checks and patch per field; the expression grammar is too wide for structured input (D23) | text-only rules; structured expressions |
| D178 | Rules have a path; nested group rules are addressed by path; insertion before an address or into a group; a move operation for view rules | same technique as step paths (D24); `{ index }` stays valid | top-level index only; group-specific operations |
| D179 | `views` blocks are listed and addressed by file + position; shared styles are written per block, not reported as view rules | they are not rules of a view (LikeC4 prepends them, not to deployment views) | reporting them inside each view |
| D180 | A view's folder is set by moving its declaration into a block of that folder in the same file (new block at the end when none) | the folder belongs to the block; a same-file move keeps every reference resolving the same | per-view folder text; cross-file moves |
| D181 | `order`, `routing`, `variant` are own view properties, read as written and REPLACE-written; `autoLayout` routing is read, written through the `autoLayout` string | own values (D21); the string already writes routing | effective routing in the read; structured `autoLayout` input |
| D182 | Globals are read with one call and written per definition and per rule inside a group; `global` blocks are created by the common placement rule | separate container with its own names; reuses rule specs and patches | generic rule-container addressing |
| D183 | Global references — in view rules at any depth and in shared styles of `views` blocks — follow the reference policy: rename rewrites, remove rejects or cascades, a view's last content is protected | same policy as every other reference (lc4m-15.30) | silent removal; blocking rename |
| D184 | Every reference class modelled in views (elements, deployment nodes and instances, `navigateTo`, kinds, tags) is modelled inside `global { }`; each consuming operation keeps its own policy and modes (US-10 table); a cascade never empties a global definition | otherwise globals written by the library block element renames forever; an empty definition is dropped silently by LikeC4 | keeping them unmodelled |
| D185 | Global references report name + resolution to a definition of the right type | a write needs to know the reference is live | name only |
| D186 | Rejections before writing mirror LikeC4 1.60.0 errors and silent drops (list in FR-002) | INV-1 and D34 | relying on the oracle |
| D187 | Style rule patch: fields MERGE (`null` removes), targets and notation REPLACE; group fields REPLACE | a style rule is a set of independent fields; targets are one list | REPLACE whole style |
| D188 | Style values as written (D18), `rank` value only when written, `sizing` not reported | the value a write changes; LikeC4's default is documented | effective values |
| D189 | Proof by LikeC4's parse and computed views (node styles, groups, ranks, variant, routing, order, title path) | the computed view is what the reader sees | parse-only comparison |
| D190 | New operations get CLI commands from the operation table | lc4m-15.31 policy | hand-written commands |
| D191 | `notation` and group titles are written single-line | Markdown is part F | Markdown now |
| D192 | Release 0.13.0; the globals reference change is listed under Changed | minor before 1.0 | patch release |
| D194 | `removeDeploymentExtend`, `removeKind`, `removeTag` gain no cascade mode; references inside globals join what they already reject (US-10 table) | each operation keeps its policy and modes | adding cascade modes |
| D195 | A predicate rule of a global group is updated by whole replacement (kind and expression); view predicates keep `replaceViewRule` | global groups have no replace; remove + add cannot change the last predicate (INV-10) | patching predicates |

### Component boundaries
- **View index** (extended): `views` blocks with folder, shared styles and views; rule trees with paths (group members indexed); view properties `order`, `routing`, `variant`.
- **Globals index** (new): every `global` block of the loaded files, definitions by namespace and name, their rules with paths.
- **Reference catalogue and resolver** (extended): references inside `global { }` modelled (D184); `global predicate` / `global style` references catalogued with their target definition (D183).
- **View queries** (extended): structured rule info for every kind; block listing; globals read.
- **Rule writers** (extended / new): rule generation for every kind, rule patching in place, nested insertion, moves; block folder and view moves; global definitions and their rules; `global` block placement.
- **Write checks** (extended): the FR-002 rejections; namespace uniqueness; rule-kind table per container.
- **Reference writers** (extended): rename / move rewrite inside globals; removal policy for globals and for every modelled reference class inside globals (US-10).
- **`apply` and CLI** (extended): new operations and fields in the operation table.
- **Test helper** (extended): computed node style, color, shape, notation, parent group, group nodes, ranks, variant, routing, order, title.

### Data flow
Read: documents → view index and globals index (with the logical and deployment indexes for references) → rule, block and global info. Write: validate form → resolve address (with guard) → check rule spec against the container (kind table, references, values) → compute edits → apply atomically → rebuild indexes → reference-stability check (roll back on change) → result.

### Key invariants
- **INV-1** An accepted write introduces no LikeC4 error (introduced-only rule): files that passed `likec4 validate` 1.60.0 before pass after (`expectValidLikeC4`); errors already present may remain; LikeC4 warnings (`Rank rule should have at least 2 targets`, the routing override warning, `Prefer one global block per document`) are not errors.
- **INV-2** A rejected write changes no file and no in-memory state; the error names the offending field (`InvalidWriteError` or `ReferencedRemovalError`); `apply` reports `mutations[i].<field>` and writes nothing.
- **INV-3** Every write addresses exactly one named view, `views` block or global definition, and within it exactly one rule; an unknown, unnamed or ambiguous container, a missing address or a failing text guard is an explicit error.
- **INV-4** Read values equal LikeC4 1.60.0's parse of the same text, for every field of US-1 to US-5, with these exceptions only: D18 written forms of style values; `sizing` (D188); the default `rank` value (reported absent, LikeC4 `same`); the view `routing` (own property, LikeC4 merges it with the last `autoLayout` routing); a negative or non-integer `order` (LikeC4 drops it; when a comment separates `order` from a `-` literal, LikeC4's lexer error leaves it applying the unsigned value — the library reports the written literal and LikeC4's applicability); the shared styles LikeC4 prepends to views (reported per block, compared against LikeC4's prepended rules); definitions LikeC4 drops as duplicates or empty (reported as written); and the source-level fields LikeC4 does not keep (paths, text, ranges).
- **INV-5** Text outside the edited ranges is unchanged byte for byte; a moved view keeps its text; edits keep indentation and line endings.
- **INV-6** Generic: no kinds, tags, colors, names, folders or nesting depths are assumed.
- **INV-7** Existing reads and writes keep their behaviour, except: rules of the former opaque kinds gain fields and paths (additive); references inside `global { }` are modelled, with the per-operation outcomes of the US-10 table (each operation keeps its modes: no new cascade mode is added anywhere); additions (`addElement`, `addDeploymentNode`, `addDeploymentInstance`, `addView`) are no longer rejected merely because the new name is written inside `global { }` — a name there is a modelled reference, guarded like references in views by the reference-stability check (INV-8); `replaceViewRule` and `addViewRule` accept every rule kind except `autoLayout` (additive).
- **INV-8** No accepted write changes the target a surviving reference resolves to (view rules, steps, `navigateTo`, `extends`, `of`, style and rank targets, references inside `global { }`, global references); references a write removes on purpose are not surviving.
- **INV-9** Every named view LikeC4 computed before an accepted write is still computed after it, except the view `removeView` removes on purpose (no write makes LikeC4 drop a view; generated and unnamed views exempt, and a synthesized `index` appearing after a declared `index` is removed is accepted, as lc4m-15.29 INV-9).
- **INV-10** A global definition the library writes or leaves after a cascade is never empty (D184).

### Integration points and contracts
| Surface | Contract |
|---|---|
| View read | rules gain `path` and per-kind fields (US-1, US-2); views gain `order`, `routing`, `variant`; `autoLayout` gains `routing` |
| New reads | list `views` blocks (US-4); read globals (US-5) |
| View rule writes | add, replace, update, remove, move — kinds per US-6 "Kinds covered"; add before an address or into a group |
| `updateView` | + `order`, `routing`, `variant`, `folder` |
| `addView` | + `folder` |
| `views` block writes | set folder; add / update / remove shared style (kinds `style`, `globalStyle`) |
| Global writes | add definition, update global style, add / update / remove rule inside a group (update of a predicate rule = whole replacement, US-9), rename, remove (`cascade`) |
| Reference policy | global references (views and `views`-block styles) join the lc4m-15.30 policy (D183); every modelled reference class inside `global { }` follows the US-10 table (D184) |
| `apply` / CLI | one operation and one generated command per write; strict validation |
| LikeC4 scoping (1.60.0, read from the language server) | references inside a view rule resolve in the view's scope (lc4m-15.29 D25); inside `global { }` and `views`-block styles: element, then deployment node, then instance (any file of the project); global names resolve project-wide, case-sensitive, by type |

### Significant non-functional constraints
- Atomic in memory across files; formatting, comments and line endings kept as existing writers do.
- Reads are best effort on files with syntax errors.

### Rejected alternatives
- Generic "rule container" addressing for views, blocks and global groups in one set of operations: fewer operations, but the view id parameter of existing operations would change type and the CLI flag form with it (D182).

## API / event surface (from code)

| Today | Change |
|---|---|
| `listViews` / `getView`: opaque kinds `style`, `group`, `rank`, `globalPredicate`, `globalStyle`, `includeAncestors` with index, text, range | + `path`, structured fields per kind; nested group rules; view `order`, `routing`, `variant`; `autoLayout.routing` |
| no read of `views` blocks or globals | + list `views` blocks; read globals |
| `addViewRule` / `replaceViewRule`: `include` / `exclude` only; `removeViewRule`: top-level rules | every rule kind except `autoLayout` (kept with `updateView`); nested addresses; + update and move of view rules |
| `updateView`: title, description, tags, links, `autoLayout` | + `order`, `routing`, `variant`, `folder` |
| `addView`: first `views` block of the file | + `folder` |
| no `views` block or global writes | + block folder and shared styles; global definitions and their rules, rename, remove |
| rename / move / remove of an element, deployment node / instance / extend, view, kind or tag referenced in `global { }`: rejected, or reported as `global-or-import` | the outcomes of the US-10 table (D184) |
| `apply` and CLI: one op and command per write | + one per new write |

## Data / entities / migrations
No persistent data; `.c4` text only. No migration. New read types: rule fields per kind, `views` block info, globals info.

## Constraints
- Security: no DSL injection through string parameters — names, folders, titles, notations, targets and style values are checked to form exactly one token or construct of the grammar, as the stage-0a checks do.
- Performance: no numeric target; reads and writes stay linear in workspace size.
- Observability: n/a (library).

## Edge cases, failures, concurrency
- A `group` with only props and no rules: valid in LikeC4; read with no rules; writable.
- A style rule with no fields (`style * { }`): read with no fields; an update that removes the last field leaves `{ }` (LikeC4 accepts it).
- `rank { a }` without a value: LikeC4 uses `same` and runs no `same`-parent check (it compares the written keyword); the library mirrors this (written value only).
- `rank same { a }` with one target: LikeC4 warning only; accepted.
- `includeAncestors` written twice: LikeC4 uses the last one; both are reported.
- An `order` with a leading `-` or a fractional value already in the text: reported as written and marked as dropped by LikeC4 (INV-4 exception); `updateView({ order })` replaces it.
- A view `routing` and an `autoLayout` routing both written: both reported; LikeC4 uses the property and warns.
- A view that `extends` another: its own rules and properties are reported (D21); LikeC4 adds the parent's rules first and drops the parent's `order`.
- A `views` block whose folder is `''` or whitespace: no folder (LikeC4).
- Moving a view between blocks changes which shared styles apply to it: intended, documented; the computed view after the move reflects the new block's styles.
- A `global predicate` to an empty group (written by hand): LikeC4 ignores it silently (spike); reported as resolving; a cascade never creates one (INV-10).
- An element view's `global predicate` to a dynamic predicate group: LikeC4 `Could not resolve reference` — reported unresolved, rejected on write.
- The same global name defined twice: both reported; writes addressing it are ambiguous (INV-3); add of a third rejected.
- Several `global` blocks in one file: LikeC4 warns; the library writes into the first.
- Syntax errors elsewhere: reads best effort; writes behave as other view writes (lc4m-15.29 D42); an edit leaving the edited file unparsable is refused.
- Concurrency: n/a (single in-memory instance).

## Success criteria
- **SC-001** Every row of docs/likec4-coverage.md named in parts A and C of lc4m-15.32 "Coverage rows to update" (and `ViewRoutingProperty`, `EdgeRoutingValue`, `ViewRuleAutoLayout` › `routing`) has `yes` or `n/a` with a reason in each column, or `partial` with the limit named (Markdown, `sizing`, cross-file moves), and `npm run lint` passes.
- **SC-002** For each read scenario (US-1 to US-5), in at least two unrelated fixtures, the library's values equal LikeC4's parse field by field; every `FqnExpr` target form, every style property and every rule kind appears in at least one compared example; every INV-4 exception has a dedicated example.
- **SC-003** Every successful write in the test suite on a valid input passes `expectValidLikeC4`; a write on an input that already has LikeC4 errors introduces no new error (INV-1).
- **SC-004** After each write of US-6 to US-10, the view LikeC4 computes is compared with an expectation derived from the rule's meaning: node styles (color, shape, icon, notation, style fields) after style writes and global style writes; group nodes and parent assignments after group writes and moves (a nested group edited); `ranks` after rank writes; ancestors present after `includeAncestors true`; nodes after global predicate writes and cascades; `order`, `variant`, `routing` and the title path after property and folder writes; every named view computed before is still computed, except the view `removeView` removes on purpose, whose declaration is absent after the write (INV-9).
- **SC-005** Each rejection class of US-6 to US-10 and FR-002 has a test showing rejection with the field named and sources byte-identical; the `apply` path exits 1 and writes nothing.
- **SC-006** Rename and removal of a referenced global — referenced from view rules, nested groups and shared `views`-block styles (a block with views, a block without views, a block with only deployment views) — are tested in default and cascade modes, and every row of the US-10 table in its default mode and, where the operation has one, its cascade mode; the protected last-content and non-empty-definition cases included.
- **SC-007** All pre-existing tests pass, except tests that pinned behaviour INV-7 changes, which are rewritten to assert the new behaviour.
- **SC-008** `npm run lint` and `npm test` pass; README documents the new reads, the rule kinds and their checks, paths and moves, folders and blocks, the globals API and the reference policy for globals; CHANGELOG lists additions and the Changed behaviour.
- **SC-009** Version 0.13.0 is prepared (package.json, docs/likec4-coverage.md, CHANGELOG) and is not pushed, tagged or published without the owner's explicit command.

## Functional requirements
- **FR-001** After every accepted rule write the computed view equals the expectation derived from the rule (SC-004), not merely a valid file.
- **FR-002** Rejected before writing, naming the field (in addition to the US-specific lists): every rule kind outside the container's table (element view: include, exclude, global predicate, group, style, global style, autoLayout, rank; dynamic view: include, global predicate, style, global style, autoLayout; deployment view: include, exclude, style, autoLayout, includeAncestors; group: include, exclude, global predicate, group; `views` block: style, global style; predicate group: include, exclude; dynamic predicate group: include; style group: style); targets that are not exactly one `FqnExpressions`; unresolved target references; undeclared element kinds, tags, custom colors; invalid style values; kind / tag targets in deployment view styles; `rank same` across written parents; global references to no definition of the right type; global names already used in their namespace or not one `Id` token; empty global definitions; line breaks in folder, notation and group title; `order` not a non-negative safe integer; `routing` / `variant` outside their keywords; `variant` outside dynamic views; targets that resolve to a deployment node or instance where LikeC4 1.60.0 drops them or the consuming view silently: in `views`-block styles and global styles (the target is dropped), and in a predicate of a predicate group or dynamic predicate group, and in a `global predicate` reference to a group holding such a predicate (every consuming view stops being computed, INV-9).
- **FR-003** Every new operation is atomic: a write that edits several files (rename of a global, cascades) changes all of them or none.

## Clarifications
- Q: Structured or text rule input for the new kinds? → A: structured fields, text for expressions and targets (D177).
- Q: How are rules inside groups addressed? → A: paths; insertion before an address or into a group; moves (D178).
- Q: How are shared `views`-block styles read and written? → A: per block (D179).
- Q: How does a view change folder? → A: its declaration moves to a block of that folder in the same file (D180).
- Q: Own or effective `routing`? → A: own property; `autoLayout` routing read separately (D181).
- Q: Globals API shape? → A: one read, writes per definition and per group rule (D182).
- Q: Remove / rename of a referenced global? → A: lc4m-15.30 policy, rename rewrites (D183).
- Q: References inside `global { }`? → A: every class modelled in views is modelled there, for every consuming operation (D184).
- Q: Is `autoLayout` added by address? → A: no; it stays with `updateView` (lc4m-15.29 D33); removal by address and moves cover it.
- Q: Rejections? → A: LikeC4 1.60.0 errors and silent drops (D186, FR-002).
- Q: Style rule update semantics? → A: fields MERGE, targets / notation REPLACE (D187).
- **Testing** (the testing section of the project instructions): unit level only (vitest; CLI tests run as subprocesses or through the program, as existing CLI tests do); integration, e2e and smoke are not provided by the project; mutation (StrykerJS) runs once at the end of the run on the test VM. Oracles: `expectValidLikeC4` (likec4 validate 1.60.0 in-process), LikeC4's parsed views and globals, and its computed views (extended helper, D189).

## Open questions / [NEEDS CLARIFICATION]
None.

## Decomposition preview
1. Test helper: computed node styles, groups, ranks, variant, routing, order, title path; parsed globals.
2. Read foundation: rule trees with paths, view properties, `views` blocks, globals index; reference catalogue for globals.
3. Read API (US-1 to US-5).
4. View rule writers for every kind, nested insertion, update, move (US-6); view properties (US-7).
5. Folders and `views`-block styles (US-8).
6. Globals writes, rename, removal; references inside globals for every consuming operation (US-9, US-10).
7. `apply` / CLI, README, CHANGELOG, coverage, release (US-11).

## FOR-PLAN backlog
- `FqnExpressions` is a `prev`-linked list like `Expressions`; a trailing comma is an item without value (lc4m-15.29 RECON note 3).
- The opaque-rule kinds are produced by `RULE_KINDS` in the view index; groups are one entry today and their members are not indexed.
- LikeC4 renders a view's folder path as `folder + ' / ' + (title || id)`; the test helper can read it from the computed view's title.
- Group ids in computed views are `@gr1`, `@gr2`, … in depth-first order of entry; compare groups by structure (title, parent, members), not only by id.
- Global references are not catalogued today (`IGNORED_REFERENCE_TYPES` in the unmodelled inventory) and everything under `Globals` is unmodelled; both change (D183, D184).
- `contentCount` of the removal cascade ignores `global predicate` references; D183 counts a reference to a non-empty group as content.

## Known residuals
Source of truth for the residuals of this spec; the decision record on lc4m-15.32.1 lists them too.
- RES-spec-1 · MAJOR · owner's round limit · stage 2, round 3 · the `removeDeploymentExtend` row of the US-10 table named deployment nodes only; fixed (nodes and instances declared in the removed block, acceptance with a referenced node and a referenced instance) — fix of the last round without critique → carrier: plan critique.
- RES-spec-2 · MAJOR · owner's round limit · stage 2, round 3 · INV-9 and SC-004 lacked the exception for the view `removeView` removes on purpose; fixed (exception restored, US-10 acceptance names it) — fix of the last round without critique → carrier: plan critique.

## Changelog
- 2026-10-27 · INV-7 lists additions (`addElement`, `addDeploymentNode`, `addDeploymentInstance`, `addView`) no longer rejected for a name written inside `global { }` (consequence of D184); D194 and D195 added to the decision table (already in US-9 / US-10 by content) · found by the plan author (stage 3 friction: `rejectCapturedName` guards additions through the unmodelled-name inventory) · redo: plan P16 / T026 / T030 already cover it; tests.md must hold a row for an addition whose name is written in a global predicate.
- 2026-10-27 · INV-4 `order` exception extended to a comment between `order` and a negative literal (LikeC4 applies the unsigned value after its lexer error) · found by the test-plan author (stage 4 friction; LikeC4 `parseViewOrder` tests the CST text with `/^\s*order\b\s*-/`) · redo: tests.md rows 7 and 29 assert `inModel` against LikeC4's parse (already so).
- 2026-10-29 · FR-002 names the deployment-resolving targets LikeC4 1.60.0 drops silently: in `views`-block and global styles (the target; implemented in wave 1, D186) and in predicates of global predicate groups and in `global predicate` references to such groups (every consuming view; D208) · found by the wave-2 code review (codex, F01: `updateGlobalRule` with a deployment target made a computed view disappear, against INV-9) · redo: tests.md row 73; plan Changelog; the fix goes to the global group writers and the `global predicate` rule writers.
