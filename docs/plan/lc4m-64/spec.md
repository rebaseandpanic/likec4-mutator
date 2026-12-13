# Structured edits of authored view rules

**Task** lc4m-64 (batch lc4m-15.64, lc4m-15.65, lc4m-15.66, lc4m-15.67, lc4m-15.68, lc4m-15.69) · **Base** 0.22.0 (3d4a998) · **Status** Draft · **Date** 2026-12-13
**Affects** rebaseandpanic/likec4-mutator (SDK, standalone CLI, `apply` batch, guides, coverage matrix) · **Type** feature · **Based on** the released rule writes (`addViewRule`, `replaceViewRule`, `updateViewRule`, `moveViewRule`, `removeViewRule`), the `views`-block style writes and the global writes.

## Problem and goal

The reads already report every rule part as structure: the items of an `include` / `exclude` with their expression, `where` tree and `with` properties; the targets of `style` and `rank` rules; a group's title; an `autoLayout` rule's direction, spacing and routing. The writes do not. A caller who wants to change one predicate item, one condition leaf, one `with` property or one style target must regenerate the whole rule or the whole list as DSL text, which loses comments and neighbouring source text and moves the validation burden onto the caller. A group title with a line break, legal in the grammar, cannot be written at all, and the spacing or routing of an `autoLayout` rule can only be changed by rewriting the last rule's whole string.

The goal is a set of addressed, minimal writes for these parts, with the same validation as the released whole-rule writes, the same behaviour in the SDK, the standalone CLI and `apply`, and no change to released operations other than the three listed in INV-6.

## Scope

**In scope.**
- Item writes (add, update, remove one item) for every authored predicate rule, in every container that holds one: an element view's `include` / `exclude` at the top level and inside groups at any depth; a dynamic view's top-level `include`; a deployment view's top-level `include` / `exclude`; a `predicateGroup`'s `include` / `exclude`; a `dynamicPredicateGroup`'s `include`. (US-1, US-2)
- Condition writes inside one item: set, replace or remove the whole `where`, and addressed edits of one node of its tree. (US-3)
- Property writes inside one item: patch the `with { }` properties field by field. (US-4)
- Target writes (add, update, remove one target) in every container of a target list: an element view's top-level `style` and `rank`, a dynamic view's `style`, a deployment view's `style`, a shared style of a `views` block, a global style and a style of a style group. (US-5)
- Group titles with line breaks in the add, replace and patch of a `group`, and the preservation of multiline literals by the writes and moves listed in US-6, `moveViewRule` included (Q12). (US-6)
- A structured patch of one addressed `autoLayout` rule. (US-7)
- The guides and the grammar coverage matrix for the shipped contract; release 0.23.0.

**Out of scope.**
- Changes to released operations, their inputs, outputs or error fields, other than the three of INV-6: group titles with line breaks, the `autoLayout` patch kind of `updateViewRule`, and `moveViewRule` keeping multiline literals (Q12). `replaceViewRule`, `updateViewRule` for the released kinds, `updateView({ autoLayout })`, `updateGlobalRule`, `updateGlobalStyle` and `updateViewsBlockStyle` keep their behaviour.
- Dynamic view steps and their bodies: they already have structured writes.
- Moving an item or a target between rules, reordering items within a rule, and moving a condition node between parents. A caller removes and adds instead.
- `global predicate` and `global style` references, `includeAncestors`, `rank` values and group props: already patched in place; they hold no item or target list.
- `with` in deployment views and in `exclude`: LikeC4 does not apply them, and the released checks reject them. Item writes keep that rejection.

**Deliberately deferred.** None.

## Scenarios and acceptance

### US-1 · Add, replace and remove one predicate item · lc4m-15.65

Given an authored predicate rule in one of the containers listed in Scope, the caller can:
- add one item, given as the text of one predicate item (an element or relation expression with an optional `where` and optional `with`), at the end of the rule or before an addressed item;
- replace the expression of an addressed item, keeping its `where` and `with` unless the same patch changes them;
- remove an addressed item.

An item is addressed by the rule's address plus `item: { index, text? }`: `index` is the 0-based position in the item list the read reports; `text`, when given, must equal the item's text as read. A trailing comma adds no item, as in the read.

**Acceptance.** The new item is checked exactly as an item of a new rule of that kind at that place (references in the view's scope or the global scope, declared kinds, tags and colors, typed `navigateTo`, and every item LikeC4 drops silently is rejected). After the write the rule reads back with the requested item list. Every other item keeps its source text byte for byte. List edits follow one rule for item and target lists alike (US-5):
- the changed part is the item itself and the one comma that separates it from its neighbour: the comma after it, or, for the last item, the comma before it;
- a comment belongs to the item it precedes on the same or following lines, and a comment between an item and the comma after it belongs to that item; removing an item takes its own comments and keeps the comments of every other item, including a comment written between the removed item and the next one when it precedes that next item;
- an authored trailing comma after the last item stays a trailing comma: removing the last item keeps it after the new last item, adding at the end writes the new item before it, and replacing the last item keeps it;
- an authored empty position (two commas with nothing between them, which the read skips) is not an item and is kept as written; a write whose changed part is next to it takes only its own item and its own separating comma, so the empty position stays where it was, and replacing an expression never touches a comma;
- no write creates a new leading, doubled or empty-position comma, and no write introduces a trailing comma where none was written.

Removing the last item of a rule is rejected on `address.item`; the rule is removed with the released rule remove. A rule of a kind without items (`style`, `group`, …) is rejected on `address` for an update or remove and on `rule` for an add.

### US-2 · Restrictions of the place apply to each item · lc4m-15.65

**Given** an item write at a place with restrictions, **then** the checks the released `addViewRule` applies to one item of a new rule at that place apply to the written item: no `with` in an `exclude`; no `with` and, outside a relation predicate of an `exclude`, no reference to a model element in a deployment view, and outside a relation predicate no reference into an instance (`prod.vm.i.api`) there; no relation predicate in a dynamic view or a dynamic predicate group, and no `with` there on a wildcard, `element.kind` or `element.tag`; no `with` on `element.kind` or `element.tag` anywhere; in a predicate group and a dynamic predicate group no reference to a deployment node, an instance or an element through an instance — the released global-scope checks, whether or not a view uses the group. Q3 keeps every one of these released checks. An `element.kind` / `element.tag` item in a deployment view is accepted as the released rule writes accept it. A rejection names the field of the write and changes nothing.

**Which parts are checked.** The written part is checked: the added item, the replaced expression, the new condition text or leaf value, the patched `with` field. Items and parts the write does not touch are not re-judged, so an authored item that a new write would reject does not block a write to a neighbour, and a write never changes an untouched part. The written part is checked in the context of its rule, and an invariant of the final list — a written `rank same` (US-5) — runs on the final list.

**Context of an item's parts.** An item's expression, `where` and `with` form one item: the kind namespace of a `kind` leaf, the participants of a leaf and the fields a `with` takes depend on whether the expression is an element or a relation expression, and the `with` restrictions depend on its form. When a patch changes the expression, the kept `where` and `with` are checked in the context of the final expression, together with any `where` or `with` the same patch writes; a kept part that the grammar no longer accepts after the new expression (`where source.kind …` or a relation-only style field after an element expression), that would no longer be valid, or a kept reference that would resolve to a different declaration, rejects the write on `patch.expression`. A patch that removes or replaces that part in the same call is checked on its result. A write that keeps the expression does not re-judge the kept parts (Q10).

### US-3 · Edit the condition of one item · lc4m-15.66

Given an addressed item, the caller can:
- set the item's whole `where` (adding it when absent, replacing it when present) from the text of one condition, or remove it (`null`) with its keyword;
- edit one node of the condition tree as the read reports it, addressed by a path: `[]` is the root, each further index selects an operand in source order of an `and` / `or` list or the only operand (`0`) of a `not`.

Node edits:
- **replace** the node with the text of one condition;
- **remove** an operand of an `and` / `or` list together with exactly one adjacent connector; when one operand remains, it stands alone and keeps any parentheses it was written with;
- **add** an operand with `and` or `or` next to an addressed node (before or after it): when the addressed node is an operand of a list with the same operator it joins that list; otherwise the node and the new operand form a new two-operand group with that operator;
- **patch a leaf**: its `operator` (`=`, `!=`, `is`, `is not`) and its `value` (a tag or kind name, or a metadata value: a string or a boolean); for a metadata leaf `value: null` removes the comparison and leaves the key test.

**The tree is the read's tree.** Paths and results are stated in the read projection, where same-operator `and` / `or` chains are flattened as LikeC4 flattens them, across written parentheses too. A write succeeds when the item's `where` reads back as the expected flattened tree:
- a replacement or added operand whose own top-level operator equals its parent list's operator joins that list in the read (replacing `b` in `a and b and c` with `x and y` reads as `and: [a, x, y, c]`); the path of later operands shifts accordingly;
- `not` negates the whole condition that follows it in the grammar, so a `not` that gets a following sibling, an `or` that becomes an operand of an `and`, and a replacement text whose top-level operator binds looser than its new place are written in parentheses; no other parentheses are added;
- removing an operand removes it and the connector after it, or, for the last operand of its list, the connector before it; comments belong to the operand they precede, as in US-1, so a comment before a surviving operand stays; a sole survivor keeps the parentheses written around it and around the group, and an operand inside written parentheses that gains a neighbour is written inside them.

Existing parentheses, operator spellings and every unrelated token are kept. Removing the root or the only operand of a `not` is rejected on `patch.where.at` and changes nothing: the whole condition is removed with `where: null`, and a `not` is removed or replaced through its own path.

**Leaf patch.** The leaf kinds and their values: a `tag` leaf takes a declared tag; a `kind` leaf of an element predicate takes a declared element or deployment node kind, a `kind` leaf of a relation predicate takes a declared relationship kind, and a `source.kind` / `target.kind` leaf takes a declared element or deployment node kind; a `metadata` leaf takes a string or a boolean: a boolean is written as the unquoted `true` / `false` token and a string as a quoted string, so `false` and `'false'` are different written values even where the read reports both the same way. `operator` and `value` combine as follows:
- a leaf with a comparison: `operator` alone, `value` alone or both replace those parts; a value-only patch keeps the operator as written, including an authored `==` or `!==`; a written operator is spelled `=`, `!=`, `is` or `is not`;
- a metadata leaf: `value: null` removes the comparison and keeps the key test, and `operator` in the same patch is then rejected on `patch.where.operator`; a key-only leaf takes a comparison only with both `operator` and `value`, and either alone is rejected on the missing field;
- a tag or kind leaf has no form without a comparison: `value: null` or `operator: null` is rejected on that field;
- a leaf patch with neither `operator` nor `value` is rejected on `patch.where`.

The read is unchanged: an authored `==` / `!==` reads as it does today, and a metadata value reads with the released projection.

**Acceptance.** After each edit the item's `where` reads back as the expected flattened tree, the written tokens are the expected ones (a boolean unquoted, a string quoted, a removed comparison gone), and the rest of the item and rule is unchanged byte for byte. Every written leaf is checked as the released rule writes check it, with the leaf kinds above and `source.` / `target.` participants only in a relation predicate. A path that names no node, a non-leaf for a leaf patch, or text that is not exactly one condition is rejected on the field of that part of the patch.

### US-4 · Patch the `with` properties of one item · lc4m-15.68

Given an addressed item, the caller can patch its `with { }` properties field by field. The patch has the shape of the read's `with` properties: `title`, `description`, `technology`, `notes`, `notation`, `navigateTo` (a view id; a dynamic view for a relation item), `style` (merged per field: for an element item `color`, `shape`, `border`, `opacity`, `icon`, `iconColor`, `iconSize`, `iconPosition`, `multiple`, `size`, `padding`, `textSize` and `sizing`, as the read reports them; for a relation item `color`, `line`, `head`, `tail`) and, for a relation item only, `multiple`. Text fields take `TextInput`.

A value replaces the field: the effective (last) assignment is rewritten in place, keeping its key and form where the new value allows it, or a new property is added when the field is absent. Text values follow the released `TextInput` contract: a plain string that the authored literal form cannot hold (a line break in a single-line form) is written in the form the released writes use for that string; `{ md }` writes Markdown; `{ txt }` with a line break is rejected, as released. `null` removes every assignment of the field, so that no earlier one becomes effective. For an element item `summary` is a spelling of `description`, as the read treats it: `description` rewrites the last of the `description` / `summary` assignments under its key, and `null` removes both keys. Removing the last property removes the whole ` with { … }` (keyword and braces). A non-null value on an item without `with` creates the wrapper with that property; `null` for a field that is absent changes nothing and never creates a wrapper. An empty `style` object is rejected on `patch.with.style`. A value LikeC4 drops on read is rejected on its field, so that the patched value is the one read back: an empty element `notation`. An empty `description`, `notes` or `title` is a value the read reports and is written; with `summary` and `description` both written, the last of them decides, empty or not. A field that does not apply to the item (a relation-only field on an element item and the reverse, an element style field on a relation item and the reverse) is rejected on its field path. An `icon`, which LikeC4 accepts once per body, is the exception to "rewrite the last": a value for `style.icon` leaves exactly one `icon` assignment, the written one; a patch of other fields leaves an authored duplicate `icon` as it is (US-2: untouched parts are not re-judged). The released restrictions on `with` at a place (US-2) reject the write.

**Acceptance.** The item reads back with the patched properties, compared with the released read projection (a long size name such as `small` reads as its short token `sm`); unpatched properties, their order, separators, comments and the item's expression and `where` keep their source text. A `navigateTo` is checked as the released writes check it (a declared view of the right type). Every value is checked as in a new rule.

### US-5 · Add, replace and remove one target of a style or rank rule · lc4m-15.67

Given a target list in one of the containers listed in Scope, the caller can add one target (at the end or before an addressed target), replace the expression of an addressed target, or remove an addressed target. The list is selected first, then the target in it:
- in a view, by the rule's address; in a `views` block, by the block address and the released shared-style address, whose `index` counts the block's shared styles in source order, `global style` references included — an address that names a `global style` reference, which holds no list, is rejected on `style` (an add) or `address` (an update or remove);
- a global style, a single definition, by its type and name; a style of a style group by its type, the group's name and the style's `{ index, text? }` within the group, for an add as well as for an update or remove; a name defined more than once is rejected on `name`, as the released global writes reject it;
- the target by `target: { index, text? }` within the selected list, with `index` and `text` as the read reports them; an add takes `before: { index, text? }` in the same list.
A `text` guard is checked on each level it is given: the rule, the shared style, the style within a group, the target.

**Acceptance.** The written target is checked as one target of the released writes at that place: one element expression, no `where`, `with` or relation; references resolving in the view, the `views` block's file or the global scope as the released writes resolve them (in a deployment view nodes, instances, elements through an instance and model elements); declared kinds and tags; no new `element.kind` / `element.tag` target in a deployment view. A `rank` rule whose value is written as `same` passes the released same-written-parent check on its final list, whichever target changes; a `rank` without a written value and other rank values are not checked, as released. A rejection of that check names `address.target` for an update or remove and `target` for an add. Removing the last target is rejected on `address.target`. Other targets and the rule body keep their source text; the list edit follows US-1.

### US-6 · Group titles with line breaks · lc4m-15.64

Given an add, replace or patch of a `group`, `title` accepts a string with line breaks. It is written as one string literal whose content is exactly the given string: its line breaks are written as given, and continuation lines are written as given and are not re-indented. This is the one exception to the rule that written text uses the file's line ending: a literal's content is not structure, and LikeC4 joins the lines of a title at `\n` only, so a `\r\n` inside a title would leave a `\r` in the title LikeC4 shows. The released escaping of quotes and backslashes applies. The read is unchanged: a group's `title` reports the title as LikeC4 shows it — common indentation removed, then the lines split at `\n` and joined with a space, so an authored `\r\n` keeps its `\r` — and the rule's `text` reports the literal as written.

The following writes keep the bytes of every multiline string literal they do not change: the new writes of this feature and the released rule writes on another rule, an item, target, prop or title of a nested rule; moving the view into another `views` block of the same file or another file, by `updateView({ folder })` or `moveView`, including LF to CRLF and CRLF to LF, which already carries lines that start inside a multiline literal as written; and `moveViewRule` of the group or of a neighbour, at the same depth and to a different depth. The released `moveViewRule` re-indents every line of the moved text and trims a line shorter than the rule's indentation, which can change the title LikeC4 shows; under this feature it keeps the bytes of every multiline string literal in the moved rule and its nested rules — `title`, `notation` and `notes` — in LF and CRLF files, and changes only the structural indentation. This correction of a released operation is recorded in the CHANGELOG. A move the released checks reject (for example because a moved reference would bind to a different target) is rejected as released.

**Acceptance.** A title with a line break is written by add, replace and patch as one literal with exactly the given content, in LF and CRLF files alike; the `group` reads back with LikeC4's single-line form of it (`'a\n  b'` reads as `a b`), and LikeC4 validation reports no error. The moves and writes listed above leave every existing multiline literal byte for byte unchanged, for literals written by this feature and for authored ones; a view move that the released checks reject because a moved reference would bind to a different target is still rejected and changes nothing. Patching another prop of the group leaves the literal unchanged. `null` removes the title as released.

### US-7 · Patch one autoLayout rule by its fields · lc4m-15.69

Given an addressed `autoLayout` rule at the top level of an element, dynamic or deployment view, `updateViewRule` with `patch.kind: 'autoLayout'` patches `direction`, `rankSep`, `nodeSep` and `routing` in place. A value replaces the field; `null` removes `rankSep`, `nodeSep` or `routing`. `direction: null` is rejected on `patch.direction`, and a patch with no field is rejected on `patch`. The final rule must be valid: `nodeSep` requires `rankSep`, so removing `rankSep` while `nodeSep` stays is rejected on `patch.rankSep`, and setting `nodeSep` on a rule without `rankSep` is rejected on `patch.nodeSep` unless the patch sets `rankSep` too. Spacing values are JSON numbers that are whole and between 0 and 9007199254740991 (the largest exact integer), written in plain decimal digits; any other value — negative, fractional, larger, or not a number — is rejected on its field. The released `autoLayout` string input of `updateView` is a separate contract and unchanged. `direction` and `routing` take their grammar keywords. This patch kind exists only for `updateViewRule`; other writes reject it as they reject any unknown patch kind.

**Acceptance.** The rule reads back with the patched fields; comments and the rule's position are kept, so the last-rule precedence among several `autoLayout` rules is unchanged. Removal of each optional field succeeds, removing `rankSep` and `nodeSep` together succeeds, and removal of `direction` is rejected. Patching a rule that is not the last leaves the view's effective layout as it was; patching the last rule changes the effective layout the read reports. `updateView({ autoLayout })` keeps its released behaviour on the last rule.

## Contract and invariants

| Surface | Contract |
| --- | --- |
| View items | `addViewRuleItem(id, rule, item, opts?)` with `opts.before` an item address `{ index, text? }` of that rule; `updateViewRuleItem(id, address, patch)`; `removeViewRuleItem(id, address)`. `id` selects a view as `updateViewRule` does, an unnamed view included; `rule` is a `ViewRuleAddress`; `address` is a `ViewRuleAddress` plus `item: { index, text? }`. `item` is the text of one predicate item. `patch` takes `expression` (text of one element or relation expression without `where` and `with`), `where` (US-3) and `with` (US-4); an empty patch is rejected on `patch`. |
| Global items | `addGlobalRuleItem(type, name, rule, item, opts?)`, `updateGlobalRuleItem(type, name, address, patch)`, `removeGlobalRuleItem(type, name, address)` for `type` `predicateGroup` or `dynamicPredicateGroup`; `rule` and `address` are the released global rule address `{ index, text? }`, the latter plus `item`; `opts.before` as for view items. Another `type` is rejected on `type`. |
| `where` part of an item patch | Either `where: string \| null` (set, replace or remove the whole condition), or exactly one node edit: `where: { at, replace }`, `{ at, remove: true }`, `{ at, add, operator, position }` with `operator` `and` or `or` and `position` `before` or `after`, or `{ at, operator?, value? }` for a leaf (US-3); `at` is a path. Any other shape is rejected on `patch.where`. |
| `with` part of an item patch | An object of the fields of US-4, each `value \| null`; `style` an object of style fields, each `value \| null`. An empty object is rejected on `patch.with`. |
| View targets | `addViewRuleTarget(id, rule, target, opts?)`, `updateViewRuleTarget(id, address, target)`, `removeViewRuleTarget(id, address)`: `rule` a `ViewRuleAddress` of a `style` or `rank` rule; `address` the same plus `target: { index, text? }`; `opts.before` a target address `{ index, text? }`. |
| `views`-block targets | `addViewsBlockStyleTarget(block, style, target, opts?)`, `updateViewsBlockStyleTarget(block, address, target)`, `removeViewsBlockStyleTarget(block, address)`: `block` the released `views`-block address `{ file, index }`; `style` the released block style address `{ index, text? }`; `address` the same plus `target`. |
| Global targets | `addGlobalTarget(type, name, at, target, opts?)`, `updateGlobalTarget(type, name, address, target)`, `removeGlobalTarget(type, name, address)` for `type` `style` or `styleGroup`. `at` selects the list: `{}` for a global style, `{ index, text? }` (the style within the group) for a style group; `address` is `at` plus `target: { index, text? }`; `opts.before` is `{ index, text? }` in that list. Another `type` is rejected on `type`; an `index` given for a global style, or missing for a style group, is rejected on `at` / `address`. |
| Group title | `title` of the group rule spec and of the `group` patch accepts line breaks; the released single-line rejection is lifted for groups only. |
| autoLayout patch | `updateViewRule` accepts `{ kind: 'autoLayout', direction?, rankSep?, nodeSep?, routing? }` with `null` for the three optional fields, on an `autoLayout` rule at the address (US-7). Other operations do not take it. |
| Results | Every new write returns `{ changedFiles }`. A write that leaves the source unchanged returns `changedFiles: []`. |
| CLI and `apply` | Each new operation is an `apply` op with the same fields and options, and a CLI command named after it in kebab-case, with JSON-valued object flags (`--address`, `--rule`, `--before`, `--patch`, `--block`, `--style`) and the released `--address.<field>` style for nested fields, as the released operations. Batch errors carry the `mutations[i].` prefix on the same field path. |
| Errors | `InvalidWriteError` naming the field: `id` and its address fields as released; `rule.index`, `rule.path`, `rule.text`; `at`, `at.index`, `at.text`; `address.index`, `address.path`, `address.text`, `address.item` (removing the last item), `address.item.index`, `address.item.text`, `address.target` (removing the last target, `rank same` on an update or remove), `address.target.index`, `address.target.text`; `before.index`, `before.text`; `block.file`, `block.index`, `style.index`, `style.text`; `type`, `name`; `item`, `target`; `patch`, `patch.kind`, `patch.expression`, `patch.where`, `patch.where.at`, `patch.where.replace`, `patch.where.add`, `patch.where.position`, `patch.where.operator`, `patch.where.value`, `patch.with`, `patch.with.<field>`, `patch.with.style.<field>`, `patch.direction`, `patch.rankSep`, `patch.nodeSep`, `patch.routing`; group titles keep the released `rule.title` and `patch.title`. A rule of the wrong kind for the operation, or a shared style that is a `global style` reference, is rejected on `address` for an update or remove and on `rule` / `style` for an add. |

- **INV-1 · One addressed part, current state.** Each write changes exactly one addressed item, target, condition node, set of `with` fields or `autoLayout` rule. Every address — rule, item, target and condition path — is resolved against the state before that write: in a batch, the state after the earlier operations. A `text` guard checks the text at that index; it detects a changed text, not the identity of an item whose text is unchanged, and an index-only address takes whatever is at that index.
- **INV-2 · Minimal edit.** Source outside the changed part keeps its bytes: comments of other parts, separators (`,`, `;`, `:`), field order, operator spellings, existing parentheses, line endings and BOM. No-op writes change nothing.
- **INV-3 · Same checks as the released writes, on the written part.** Every written part passes the check the released add, replace and patch apply to that part at its place (US-2), and a list-wide check runs on the final list (US-5). Untouched parts are not re-judged. Checks run before any edit; a rejected write changes nothing.
- **INV-4 · Grammar shape.** The written result parses as the same construct at the same place: one item stays one item, one condition stays one condition reading as the expected tree, a rule never ends with an empty item or target list, an `autoLayout` rule keeps the grammar's order (direction, spacing, routing).
- **INV-5 · Transport parity and batch scope.** SDK, CLI and `apply` accept the same inputs, apply the same checks and report the same field paths. A rejection of any operation of an `apply` batch writes no file, as released; writing the output files after all operations succeeded keeps the released behaviour, including a failure of the file system part-way and a file changed by someone else between load and save, which this feature does not change.
- **INV-6 · Compatibility.** Released operations, read results and error fields are unchanged, except that `moveViewRule` keeps the continuation lines of a string literal as written (US-6). The only widenings of an existing input are the group `title` (US-6) and the `autoLayout` patch kind (US-7).
- **INV-7 · References stay managed.** What the new writes write is indistinguishable, for the released operations, from what the released rule writes write in the same place; those operations keep their released outcomes, role by role:
  - element, deployment node and instance references in items, relation predicates and targets: renames and moves rewrite them; removals reject them by default and, with `cascade: true`, remove the item or target — an emptied rule with it — subject to the released protection of a view's last content and the rejection of a cascade that would empty a global definition;
  - `navigateTo` in a `with`: `renameView` rewrites it, `moveView` keeps it, `removeView` rejects or, with `cascade`, removes the property and an emptied `with { }`;
  - element kinds, relationship kinds (in `-[k]->` and `.k` connectors and in `kind` leaves), tags in `element.kind` / `element.tag` and in conditions: `renameKind` / `renameTag` rewrite them; `removeKind` / `removeTag` reject while they are used, without a cascade;
  - custom colors in a `with` style (`color`, `iconColor`): removing a used color is rejected; there is no color rename, and this feature adds none;
  - every write that changes what a reference resolves to keeps the released re-resolution guard, in bound workspaces across every project's interpretation of a shared file;
  - a new write whose rule, group or block sits in a file outside the selected project's editable files is rejected as the released writes reject it, on the address field of the SDK, CLI and batch alike.

## Design and feasibility

The released rule writes already locate a rule by address, report its items and targets through the read, and validate the text of a rule part at its place. The new writes compute the final text of the changed part, validate it as the released writes do, and apply a minimal edit. The released cascade removes one list item with one separating comma but cuts up to the next item, so a comment between two items goes with the removed one; it is not the reference behaviour for these writes, whose list edits follow US-1, and its own observable behaviour stays as released. The grammar fixes the shapes: an item is `ExpressionV2` with optional `where` and `with`; a condition is a tree of `and`/`or` binaries, `not` (negating the whole condition that follows it) and leaves; `with` holds `CustomElementProperties` or `CustomRelationProperties`; targets are `FqnExpressions`; a group title is a grammar `String`; `autoLayout` is direction, optional `rankSep nodeSep?`, optional routing. LikeC4 1.60.0 shows a group title through its single-line conversion (indent removed, lines joined by a space); a line break therefore changes no meaning beyond the source text. The released rule move re-indents every line of the moved text, continuation lines of a literal included; US-6 requires that it stops doing so inside literals.

## Edge cases and failures

- A flattened list operand inside written parentheses (`(a and b) and c`): removing `b` keeps the parentheses around the survivor `a`; adding next to `a` with `and` writes inside them.
- Removing an operand of an `or` that is an operand of an `and` leaves one operand: the parentheses written around the `or` stay.
- Adding `and c` after the operand `not a` writes `(not a) and c`, so that `c` is not negated; `not a and c` reads as `not (a and c)`.
- `(a and b) and c` reads as `and: [a, b, c]`; adding `or x` after `a` forms `or: [a, x]` in place of `a` and writes `((a or x) and b) and c`, which reads as `and: [or: [a, x], b, c]`.
- An item written over several lines, or with comments between items: an item write keeps the comments that belong to other items (US-1).
- A rule with an authored trailing comma (`include a, b,`): removing `b` leaves `include a,`; adding at the end writes before the trailing comma.
- An authored empty position (`style a,, b, c { }`): replacing or removing `c` leaves `a,, b` as written; removing `b` takes `b` and its own comma and leaves the empty position between `a` and what follows.
- Duplicate `with` assignments (`title 'a' title 'b'`): a patch rewrites the last one, `null` removes both; `summary` and `description` count as one field.
- An item or target guard `text` that matches a different index: rejected on `.text`.
- An `apply` batch where an earlier op removes the first of two items: a later index-only address `0` now names the former second item; with `text` of the removed item it is rejected; nothing is written when any op is rejected.
- Two items with the same text: a `text` guard does not tell them apart; the index decides.
- Concurrency: the library edits in-memory documents; a batch is atomic over its operations (INV-5). No new concurrency surface.

## Success criteria

| Criterion | Observable result |
| --- | --- |
| SC-001 · US-1 | In each container of Scope (element view top level and a nested group; dynamic view; deployment view; predicate group; dynamic predicate group) adding, replacing and removing an item reads back as requested; comments of other items, including one between the removed item and the next, stay; an authored trailing comma stays a trailing comma; an authored empty position next to the changed item stays as written; no stray comma appears; the last item cannot be removed. |
| SC-002 · US-2 | Each place restriction of US-2 rejects an item write on its field and leaves every file unchanged; where the same item has a valid place, it is accepted there, and an item that no place accepts (`element.kind = service with { color red }`) is rejected everywhere; a replaced expression that would invalidate the kept `where` or `with` is rejected on `patch.expression`, and succeeds when the same patch also replaces or removes that part; a write next to an authored item that a new write would reject succeeds and leaves that item unchanged. |
| SC-003 · US-3 | Whole-condition set, replace and remove, and each node edit (replace, remove, add with each operator before and after, leaf operator and value combinations, metadata comparison removal) read back as the expected flattened tree and write the expected tokens (`false`, `'false'` and a removed comparison distinguished; a comment before a surviving operand kept), for flat lists, lists across written parentheses, mixed operators and `not`; parentheses appear only where US-3 requires them; written parentheses survive; invalid paths, invalid leaf combinations, removal of the root or of the only operand of a `not`, and undeclared names are rejected on their fields. |
| SC-004 · US-4 | Each element and relation `with` field and style field can be set, replaced and removed; duplicates, the `summary` spelling (an empty effective value included) and `icon` are handled as specified; an empty element `notation` is rejected and empty `description`, `notes` and `title` are written and read back; `{ txt }` with a line break is rejected; `null` for an absent field creates no wrapper and an empty `style` is rejected; the wrapper is created and removed with the first and last property; inapplicable fields and places are rejected. |
| SC-005 · US-5 | In each target container of Scope a target is added, replaced and removed, with two styles of one style group and a `views` block holding a `global style` reference telling the lists apart; the last target cannot be removed; a written `rank same` is checked on the final list; deployment target rules apply. |
| SC-006 · US-6 | A multiline title is written by add, replace and patch, with exactly the given line breaks in an LF and a CRLF file, and reads back as LikeC4's single-line form; it and authored multiline `title`, `notation` and `notes` literals, in the moved rule and its nested rules, survive every move and write listed in US-6 — `moveViewRule` at the same and a different depth included — byte for byte, in LF and CRLF files; the view moves cover another block of the same file and LF to CRLF and CRLF to LF, and a move the released checks reject still changes nothing. |
| SC-007 · US-7 | `direction`, `rankSep`, `nodeSep` and `routing` are set and replaced, and `rankSep`, `nodeSep` and `routing` removed (alone and `rankSep` with `nodeSep`), on a rule that is not the last and on the last rule, with the effective layout observed in both cases; 0 and 9007199254740991 are accepted; a negative, fractional or larger value, `direction: null`, an empty patch and an invalid `nodeSep`/`rankSep` final are rejected; the last-rule behaviour of `updateView` is unchanged. |
| SC-008 · INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7 | Every new operation has SDK, CLI and `apply` coverage with identical field paths; a late batch rejection after earlier operations on several files leaves every source and the output location unchanged; a batch addressing by index after an earlier removal behaves as INV-1 states; for each role of INV-7 — element and deployment references, `navigateTo`, element and relationship kinds in both connector forms and in leaves, tags, custom colors and `iconColor` — the released rename, move and remove (default and cascade) outcomes hold for names written by the new writes in views, global groups and `views` blocks, including the protection of a view's last content and of a global definition, and a bound workspace with a shared file; an address in a non-editable file is rejected on its field in all three transports; released operations' tests pass unchanged; the guides and the coverage matrix describe the shipped contract and `npm run lint` passes. |

## Clarifications

Decisions of the coordinator (lc4m-64):
- Q1 → A: separate item operations for views and global groups, address `item: { index, text? }`, SDK, CLI and batch alike.
- Q2 → A: removing the last item is rejected on `address.item`.
- Q3 → A: all authored predicates (element, dynamic, deployment views, groups, `predicateGroup`, `dynamicPredicateGroup`), place restrictions per item.
- Q4 → A: whole `where` set/replace/remove plus addressed node edits by path from `[]`; replace, add and remove operands, leaf `operator`/`value`; one connector removed, written parentheses kept, no needless parentheses; `not` without child rejected (on `patch.where.at`, US-3).
- Q5 → A: field-by-field `with` patch; value edits the effective last assignment or adds; `null` removes all; wrapper removed with the last property and created with the first.
- Q6 → A: group `title` stays a string and accepts line breaks, written as one literal, continuation content and neighbour indentation preserved; no `TextInput`.
- Q7 → A: structured `autoLayout` patch by address; `null` removes optional fields; `nodeSep` requires `rankSep`, no automatic cascade; `updateView({ autoLayout })` unchanged.
- Q8 → A: separate target operations for view style/rank, deployment style, `views`-block styles, global style and style-group styles; address `target: { index, text? }`; last target not removable; `rank same` and bindings on the final list.
- Q9 → A: release 0.23.0; coverage matrix updated to the implemented operations; released contracts kept.

Decisions of the coordinator on the first review (lc4m-64):
- Q10 → A: the written part is checked in the context of its rule, together with explicit invariants of the final list such as `rank same`; untouched parts stay as written even when a new write would reject them.
- Q11 → A: the one-written-parent check applies to an explicit `rank same` only; a `rank` without a written value keeps the released behaviour.
- Q12 → A: `moveViewRule` keeps the bytes of every multiline string literal of the moved rule and its nested rules (`title`, `notation`, `notes`) in LF and CRLF files; only structural indentation changes; covered by SC-006 and noted in the CHANGELOG.

### Testing

Unit (Vitest) through Progon on the test VMs: `progon likec4-mutator unit`, narrow `progon likec4-mutator unit -- <file>`. Build `npm run build`; `npm run lint` checks sources, `tests/types` and the coverage matrix against the grammar. Mutation: StrykerJS via `progon likec4-mutator mutation --background` on the final diff. Integration, e2e, smoke and artifact contract are not provided for this project. The test plan rests on unit tests of the SDK, CLI and `apply`, and the static matrix check.

## Open questions

None.

## Known residuals

None.

## FOR-PLAN backlog

- The released cascade list cut runs up to the next item and takes a comment that precedes it; the list edits of US-1 and US-5 need their own cut, and the cascade's released behaviour stays unchanged.
- The released rule move re-indents every line of the moved text and trims lines shorter than the rule's indentation; the view moves between `views` blocks and files already keep lines that start inside a multiline token. US-6 requires the rule move to do the same (Q12).

## Work breakdown preview

1. Shared foundation: item and target addressing, final-text validation at a place, minimal list edits (add, replace, remove with one comma).
2. Predicate items for views and global groups (US-1, US-2), with CLI and `apply`.
3. Condition tree edits (US-3).
4. `with` property patch (US-4).
5. Targets in all style and rank containers (US-5).
6. Multiline group titles and the `autoLayout` patch (US-6, US-7).
7. Guides, coverage matrix, CHANGELOG and release 0.23.0.
