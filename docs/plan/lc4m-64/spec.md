# Structured edits of authored view rules

**Task** lc4m-64 (batch lc4m-15.64, lc4m-15.65, lc4m-15.66, lc4m-15.67, lc4m-15.68, lc4m-15.69) · **Base** 0.22.0 (3d4a998) · **Status** Draft · **Date** 2026-12-13
**Affects** rebaseandpanic/likec4-mutator (SDK, standalone CLI, `apply` batch, guides, coverage matrix) · **Type** feature · **Based on** the released rule writes (`addViewRule`, `replaceViewRule`, `updateViewRule`, `moveViewRule`, `removeViewRule`), the `views`-block style writes and the global writes.

## Problem and goal

The reads already report every rule part as structure: the items of an `include` / `exclude` with their expression, `where` tree and `with` properties; the targets of `style` and `rank` rules; a group's title; an `autoLayout` rule's direction, spacing and routing. The writes do not. A caller who wants to change one predicate item, one condition leaf, one `with` property or one style target must regenerate the whole rule or the whole list as DSL text, which loses comments and neighbouring source text and moves the validation burden onto the caller. A group title with a line break, legal in the grammar, cannot be written at all, and the spacing or routing of an `autoLayout` rule can only be changed by rewriting the last rule's whole string.

The goal is a set of addressed, minimal writes for these parts, with the same validation as the released whole-rule writes, the same behaviour in the SDK, the standalone CLI and `apply`, and no change to any released operation.

## Scope

**In scope.**
- Item writes (add, update, remove one item) for every authored `include` / `exclude` rule: element, dynamic and deployment views, at any group depth, and the rules of `predicateGroup` and `dynamicPredicateGroup` definitions. (US-1, US-2)
- Condition writes inside one item: set, replace or remove the whole `where`, and addressed edits of one node of its tree. (US-3)
- Property writes inside one item: patch the `with { }` properties field by field. (US-4)
- Target writes (add, update, remove one target) for `style` and `rank` rules of views, `style` rules of deployment views, shared `views`-block styles, global styles and the styles of a style group. (US-5)
- Group titles with line breaks in the add, replace and patch of a `group`, and their preservation by every rule write. (US-6)
- A structured patch of one addressed `autoLayout` rule. (US-7)
- The guides and the grammar coverage matrix for the shipped contract; release 0.23.0.

**Out of scope.**
- Changes to released operations, their inputs, outputs or error fields. `replaceViewRule`, `updateViewRule` for the released kinds, `updateView({ autoLayout })`, `updateGlobalRule`, `updateGlobalStyle` and `updateViewsBlockStyle` keep their behaviour.
- Dynamic view steps and their bodies: they already have structured writes.
- Moving an item or a target between rules, reordering items within a rule, and moving a condition node between parents. A caller removes and adds instead.
- Global style references, `includeAncestors`, `rank` values and group props: already patched in place.
- `with` in deployment views and in `exclude`: LikeC4 does not apply them, and the released checks reject them. Item writes keep that rejection.

**Deliberately deferred.** None.

## Scenarios and acceptance

### US-1 · Add, replace and remove one predicate item · lc4m-15.65

Given an authored `include` or `exclude` rule in a view (any type, any group depth) or in a predicate group or dynamic predicate group, the caller can:
- add one item, given as the text of one predicate item (an element or relation expression with an optional `where` and optional `with`), at the end of the rule or before an addressed item;
- replace the expression of an addressed item, keeping its `where` and `with`;
- remove an addressed item.

An item is addressed by the rule's address plus `item: { index, text? }`: `index` is the 0-based position in the item list the read reports; `text`, when given, must equal the item's text as read. A trailing comma adds no item, as in the read.

**Acceptance.** The new item is checked exactly as an item of a new rule of that kind at that place (references in the view's scope or the global scope, declared kinds, tags and colors, typed `navigateTo`, and every item LikeC4 drops silently is rejected). After the write the rule reads back with the requested item list. Every other item keeps its source text byte for byte, including comments between items. Removing an item takes one separating comma and the whitespace that belonged to it, leaving no leading, doubled or trailing comma. Removing the last item of a rule is rejected on `address.item`; the rule is removed with the released rule remove. A view rule of a kind without items (`style`, `group`, …) is rejected on `address`.

### US-2 · Restrictions of the place apply to each item · lc4m-15.65

**Given** an item write at a place with restrictions, **then** the restriction applies to the final item: no `with` in an `exclude`; no `with` and, outside an `exclude` relation predicate, no logical element in a deployment view; no relation predicate and no `with` on a wildcard, kind or tag predicate in a dynamic view `include` or a dynamic predicate group; in a deployment view no new `element.kind` / `element.tag` expression; and a predicate group that a view's `global predicate` uses stays usable by the views that use it (the released check that a predicate group must not name a deployment node, an instance or an element through an instance). A rejection names the field of the write and changes nothing.

### US-3 · Edit the condition of one item · lc4m-15.66

Given an addressed item, the caller can:
- set the item's whole `where` (adding it when absent, replacing it when present) from the text of one condition, or remove it (`null`) with its keyword;
- edit one node of the condition tree as the read reports it, addressed by a path: `[]` is the root, each further index selects an operand in source order of an `and` / `or` list or the only operand (`0`) of a `not`.

Node edits:
- **replace** the node with the text of one condition;
- **remove** an operand of an `and` / `or` list together with exactly one adjacent connector; when one operand remains, it stands alone and keeps any parentheses it was written with;
- **add** an operand with `and` or `or` next to an addressed node (before or after it): when the addressed node is an operand of a list with the same operator it joins that list; otherwise the node and the new operand form a new two-operand group with that operator;
- **patch a leaf**: its `operator` (`=`, `!=`, `is`, `is not`) and its `value` (a tag or kind name, or a metadata value: a string or a boolean); for a metadata leaf `value: null` removes the comparison and leaves the key test.

Parentheses are added only where the precedence of `and` over `or` or of `not` requires them to keep the written grouping; existing parentheses, operator spellings and every unrelated token are kept. Removing the only operand of a `not`, or removing the root, is not a node edit: the root is removed by removing the whole `where`, and a `not` is removed through its parent.

**Acceptance.** After each edit the item's `where` reads back as the requested tree and the rest of the item and rule is unchanged byte for byte. A condition leaf is checked as the released rule writes check it: a tag or a kind must be declared (an element kind or deployment node kind for an element predicate, a relationship kind for a relation predicate), `source.` / `target.` participants only in a relation predicate. A path that names no node, a non-leaf for a leaf patch, or text that is not exactly one condition is rejected on the field of that part of the patch.

### US-4 · Patch the `with` properties of one item · lc4m-15.68

Given an addressed item, the caller can patch its `with { }` properties field by field. An element item takes `title`, `description`, `technology`, `notes`, `notation`, `navigateTo` (a view id) and the element style fields; a relation item takes `title`, `description`, `technology`, `notes`, `notation`, `navigateTo` (a dynamic view id), the relationship style fields (`color`, `line`, `head`, `tail`) and `multiple`. Text fields take `TextInput`.

A value replaces the field: the effective (last) assignment is rewritten in place, keeping its form where the new value allows it, or a new property is added when the field is absent. `null` removes every assignment of the field, so that no earlier one becomes effective. Removing the last property removes the whole ` with { … }` (keyword and braces); patching an item without `with` creates it. A field that does not apply to the item (a relation field on an element item and the reverse, `summary` as a written key) is rejected on its field path. The released restrictions on `with` at a place (US-2) reject the write.

**Acceptance.** The item reads back with the patched properties; unpatched properties, their order, separators, comments and the item's expression and `where` keep their source text. A `navigateTo` is checked as the released writes check it (a declared view of the right type). Every value is checked as in a new rule.

### US-5 · Add, replace and remove one target of a style or rank rule · lc4m-15.67

Given a `style` or `rank` rule of a view, a `style` rule of a deployment view, a shared style of a `views` block, a global style, or a style of a style group, the caller can add one target (at the end or before an addressed target), replace the expression of an addressed target, or remove an addressed target. A target is addressed by the rule's address plus `target: { index, text? }`, as `index` and `text` are reported by the read; a global style, which has no rule list, is addressed by its name alone plus `target`.

**Acceptance.** The new target is checked as one target of the released writes at that place (one element expression, no `where`, `with` or relation, resolving in the view, the `views` block's file or the global scope; declared kinds and tags; no new `element.kind` / `element.tag` target in a deployment view; deployment views resolve nodes and instances). The final list of a `rank same` rule passes the released same-written-parent check. Removing the last target is rejected on `address.target`. Other targets and the rule body keep their source text; removal takes exactly one separating comma.

### US-6 · Group titles with line breaks · lc4m-15.64

Given an add, replace or patch of a `group`, `title` accepts a string with line breaks. It is written as one string literal whose content is exactly the given string: continuation lines are written as given and are not re-indented. The released escaping of quotes and backslashes applies. The read is unchanged: a group's `title` reports the title as LikeC4 shows it (common indentation removed, lines joined with a space), and the rule's `text` reports the literal as written.

Every rule write keeps a multiline title literal unchanged: a write to another rule, an item, target, prop or title of a nested rule, a move of the group or of a rule into or out of it, and a move of the view to another file. A move re-indents the rule's lines, but never the lines inside a string literal.

**Acceptance.** A title with a line break is written by add, replace and patch as one literal with exactly the given content; the `group` reads back with LikeC4's single-line form of it, and LikeC4 validation reports no error. Moving the group or a neighbour leaves the literal's bytes unchanged. Patching another prop of the group leaves the literal unchanged. `null` removes the title as released.

### US-7 · Patch one autoLayout rule by its fields · lc4m-15.69

Given an addressed `autoLayout` rule at the top level of an element, dynamic or deployment view, the caller can patch `direction`, `rankSep`, `nodeSep` and `routing` in place. A value replaces the field; `null` removes `rankSep`, `nodeSep` or `routing` (`direction` cannot be removed). The final rule must be valid: `nodeSep` requires `rankSep`, so removing `rankSep` while `nodeSep` stays is rejected on `patch.rankSep`, and setting `nodeSep` on a rule without `rankSep` is rejected on `patch.nodeSep` unless the patch sets `rankSep` too. Spacing values are whole numbers as in the released `autoLayout` string; direction and routing take their keywords.

**Acceptance.** The rule reads back with the patched fields; comments and the rule's position are kept, so the last-rule precedence among several `autoLayout` rules is unchanged. `updateView({ autoLayout })` keeps its released behaviour on the last rule.

## Contract and invariants

| Surface | Contract |
| --- | --- |
| View items | `addViewRuleItem(id, rule, item, opts?)` with `opts.before` an item address `{ index, text? }`; `updateViewRuleItem(id, address, patch)`; `removeViewRuleItem(id, address)`. `id` selects a view as `updateViewRule` does; `rule` is a `ViewRuleAddress`; `address` is a `ViewRuleAddress` plus `item: { index, text? }`. `patch` takes `expression` (text of one element or relation expression without `where` and `with`), `where` (US-3) and `with` (US-4); an empty patch is rejected. |
| Global items | `addGlobalRuleItem(type, name, rule, item, opts?)`, `updateGlobalRuleItem(type, name, address, patch)`, `removeGlobalRuleItem(type, name, address)` for `type` `predicateGroup` or `dynamicPredicateGroup`; `rule` and `address` are the released global rule address `{ index, text? }`, the latter plus `item`. Another `type` is rejected on `type`. |
| `where` part of an item patch | Either `where: string \| null` (set, replace or remove the whole condition), or one node edit `where: { at, replace }`, `{ at, remove: true }`, `{ at, add, operator, position }` with `position` `before` or `after`, or `{ at, operator?, value? }` for a leaf; `at` is a path. |
| `with` part of an item patch | An object of the fields of US-4, each `value \| null`. |
| Targets | `addViewRuleTarget(id, rule, target, opts?)`, `updateViewRuleTarget(id, address, target)`, `removeViewRuleTarget(id, address)`; `addViewsBlockStyleTarget(block, style, target, opts?)`, `updateViewsBlockStyleTarget(block, address, target)`, `removeViewsBlockStyleTarget(block, address)`; `addGlobalTarget(type, name, target, opts?)`, `updateGlobalTarget(type, name, address, target)`, `removeGlobalTarget(type, name, address)` for `type` `style` (address `{ target }`) or `styleGroup` (address `{ index, text?, target }`). `target` is the text of one element expression; `opts.before` and `address.target` are `{ index, text? }`. |
| Group title | `title` of `GroupRuleSpec` and of the `group` patch accepts line breaks; the released single-line rejection is lifted for groups only. |
| autoLayout patch | `updateViewRule` accepts `{ kind: 'autoLayout', direction?, rankSep?, nodeSep?, routing? }` with `null` for the three optional fields, on an `autoLayout` rule at the address. |
| Results | Every new write returns `{ changedFiles }`. A write that leaves the source unchanged returns `changedFiles: []`. |
| CLI and `apply` | Each new operation is an `apply` op with the same fields and options, and a CLI command named after it in kebab-case, with JSON-valued object flags, as the released operations. Batch errors carry the `mutations[i].` prefix. |
| Errors | `InvalidWriteError` naming the field: `id`, `address.index`, `address.path`, `address.text`, `address.item.index`, `address.item.text`, `address.target.index`, `address.target.text`, `before.*`, `rule.*`, `type`, `name`, `item`, `target`, `patch.expression`, `patch.where`, `patch.where.at`, `patch.where.<part>`, `patch.with.<field>`, `patch.<autoLayout field>`; group titles keep the released `rule.title` and `patch.title`. |

- **INV-1 · One addressed part.** Each write changes exactly one addressed item, target, condition node, `with` field set or `autoLayout` rule. The addressed rule, item and target are resolved against the source before the write; `text` guards reject a stale address.
- **INV-2 · Minimal edit.** Source outside the changed part keeps its bytes: comments, separators (`,`, `;`, `:`), field order, operator spellings, existing parentheses, line endings and BOM. No-op writes change nothing.
- **INV-3 · Same checks as whole-rule writes.** The final rule, as it would be written, passes every check the released add and replace apply at its place, including the restrictions of US-2 and, for a predicate group, the views that use it. Checks run before any edit; a rejected write changes nothing.
- **INV-4 · Grammar shape.** The written result parses as the same construct at the same place: one item stays one item, one condition stays one condition with the requested grouping, a rule never ends with an empty item or target list, an `autoLayout` rule keeps the grammar's order (direction, spacing, routing).
- **INV-5 · Transport parity.** SDK, CLI and `apply` accept the same inputs, apply the same checks and report the same field paths; `apply` stays atomic over the batch.
- **INV-6 · Compatibility.** Released operations, read results and error fields are unchanged. The only widening of an existing input is the group `title` (US-6) and the `autoLayout` patch kind (US-7).
- **INV-7 · References stay managed.** Names written by the new writes (elements, kinds, tags, views, global names) are references like those written by the released writes: renames rewrite them and removals reject or cascade them under the released reference policy.

## Design and feasibility

The released rule writes already locate a rule by address, its items and targets by the reads, and validate the text of a whole rule at its place; the cascade already removes one target with exactly one separating comma. The new writes reuse these: they compute the final rule text locally, validate it as the released writes do, and apply the minimal edit. The grammar fixes the shapes: an item is `ExpressionV2` with optional `where` and `with`; a condition is a tree of `and`/`or` binaries, `not` and leaves; `with` holds `CustomElementProperties` or `CustomRelationProperties`; targets are `FqnExpressions`; a group title is a grammar `String`; `autoLayout` is direction, optional `rankSep nodeSep?`, optional routing. LikeC4 1.60.0 shows a group title through its single-line conversion (indent removed, lines joined by a space); a line break therefore changes no meaning beyond the source text. The read flattens same-operator `and`/`or` chains as LikeC4 does, including chains that span explicit parentheses; node paths follow that flattened tree.

## Edge cases and failures

- A flattened list operand that sits inside written parentheses (`(a and b) and c`): removing `b` keeps the parentheses around the survivor `a`; adding next to `a` with `and` writes inside them.
- Removing an operand of an `or` that is an operand of an `and` leaves one operand: the parentheses written around the `or` stay.
- An item written over several lines, or with comments between items: an item write keeps the comments that belong to other items.
- Duplicate `with` assignments (`title 'a' title 'b'`): a patch rewrites the last one, `null` removes both.
- An item or target guard `text` that matches a different index: rejected on `.text`.
- A predicate group used by views: an item write that would make the group unusable by those views is rejected (INV-3).
- An `apply` batch where an earlier op removes the addressed rule or item: the later op sees the earlier state and is rejected on its address; nothing is written.
- Concurrency: the library edits in-memory documents; a batch is atomic. No new concurrency surface.

## Success criteria

| Criterion | Observable result |
| --- | --- |
| SC-001 · US-1 | In each container family (element, dynamic and deployment views at top level and inside a group; predicate group; dynamic predicate group) adding, replacing and removing an item reads back as requested, with comments of other items intact and no stray comma; the last item cannot be removed. |
| SC-002 · US-2 | Each place restriction of US-2 rejects an item write on its field and leaves every file unchanged; the same item is accepted at a place without the restriction. |
| SC-003 · US-3 | Whole-condition set, replace and remove, and each node edit (replace, remove, add with each operator before and after, leaf operator and value, metadata comparison removal) read back as the requested tree; parentheses appear only where precedence requires them; written parentheses survive; invalid paths and undeclared names are rejected. |
| SC-004 · US-4 | Each element and relation `with` field can be set, replaced and removed; duplicate assignments are handled as specified; the wrapper is created and removed with the first and last property; inapplicable fields and places are rejected. |
| SC-005 · US-5 | In each target container a target is added, replaced and removed; the last target cannot be removed; `rank same` is checked on the final list; deployment target rules apply. |
| SC-006 · US-6 | A multiline title is written by add, replace and patch and its literal survives moves, neighbour writes and patches of the group's props byte for byte. |
| SC-007 · US-7 | Each `autoLayout` field is set, replaced and removed on an addressed rule that is not the last; the `nodeSep`/`rankSep` rule rejects invalid finals; the last-rule behaviour of `updateView` is unchanged. |
| SC-008 · INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7 | Every new operation has SDK, CLI and `apply` coverage with identical field paths; a late batch rejection leaves earlier files unchanged; renaming and removing a name written by a new write behaves as for the released writes; released operations' tests pass unchanged; the guides and the coverage matrix describe the shipped contract and `npm run lint` passes. |

## Clarifications

Decisions of the coordinator (lc4m-64):
- Q1 → A: separate item operations for views and global groups, address `item: { index, text? }`, SDK, CLI and batch alike.
- Q2 → A: removing the last item is rejected on `address.item`.
- Q3 → A: all authored predicates (element, dynamic, deployment views, groups, `predicateGroup`, `dynamicPredicateGroup`), place restrictions per item.
- Q4 → A: whole `where` set/replace/remove plus addressed node edits by path from `[]`; replace, add and remove operands, leaf `operator`/`value`; one connector removed, written parentheses kept, no needless parentheses; `not` without child rejected.
- Q5 → A: field-by-field `with` patch; value edits the effective last assignment or adds; `null` removes all; wrapper removed with the last property and created with the first.
- Q6 → A: group `title` stays a string and accepts line breaks, written as one literal, continuation content and neighbour indentation preserved; no `TextInput`.
- Q7 → A: structured `autoLayout` patch by address; `null` removes optional fields; `nodeSep` requires `rankSep`, no automatic cascade; `updateView({ autoLayout })` unchanged.
- Q8 → A: separate target operations for view style/rank, deployment style, `views`-block styles, global style and style-group styles; address `target: { index, text? }`; last target not removable; `rank same` and bindings on the final list.
- Q9 → A: release 0.23.0; coverage matrix updated to the implemented operations; released contracts kept.

### Testing

Unit (Vitest) through Progon on the test VMs: `progon likec4-mutator unit`, narrow `progon likec4-mutator unit -- <file>`. Build `npm run build`; `npm run lint` checks sources, `tests/types` and the coverage matrix against the grammar. Mutation: StrykerJS via `progon likec4-mutator mutation --background` on the final diff. Integration, e2e, smoke and artifact contract are not provided for this project. The test plan rests on unit tests of the SDK, CLI and `apply`, and the static matrix check.

## Open questions

None.

## Known residuals

None.

## FOR-PLAN backlog

None.

## Work breakdown preview

1. Shared foundation: item and target addressing, final-text validation at a place, minimal list edits (add, replace, remove with one comma).
2. Predicate items for views and global groups (US-1, US-2), with CLI and `apply`.
3. Condition tree edits (US-3).
4. `with` property patch (US-4).
5. Targets in all style and rank containers (US-5).
6. Multiline group titles and the `autoLayout` patch (US-6, US-7).
7. Guides, coverage matrix, CHANGELOG and release 0.23.0.
