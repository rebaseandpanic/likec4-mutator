# View rules and globals

[Documentation](../README.md)

## Reading view rules

`rules` lists the rules of the view body in source order — for a dynamic view its rules only, its steps are reported separately.  Each rule has:

- `index` — its 0-based position in this list (for a rule inside a group, in the group's list), and `text` — its exact source text, with `sourceRange`.  A rule is addressed by `{ index, text? }`: when `text` is given it must equal the rule's text as read, otherwise a write is rejected;
- `path` — the rule's address at any depth: `[i]` at the top level of the view, `[i, j]` for rule `j` of the group at `i`, `[i, j, k]` one group deeper, and so on;
- `kind` — `include`, `exclude`, `autoLayout`, `style`, `group`, `rank`, `globalPredicate`, `globalStyle` or `includeAncestors`, with the fields of its kind below;
- `autoLayout` — `{ direction, rankSep?, nodeSep?, routing? }` (direction as written, e.g. `LeftRight`; `routing` `spline` or `ortho` when written); a view may have several `autoLayout` rules, LikeC4 uses the last;
- `style` rules — `targets` (each with its `text`, `sourceRange` and `expression`, an element expression as for `items`; deployment views target nodes, instances, elements through an instance and model elements, which LikeC4 applies to their instances), `style` (the style fields as written: `color`, `shape`, `border`, `opacity` such as `'40%'`, `icon`, `iconColor`, `iconSize`, `iconPosition`, `multiple`, `size`, `padding`, `textSize`; `{}` for `style * { }`), including `sizing`, and `notation` (the first one written);
- `group` — `title` when written, `color`, `border`, `opacity` as written, and `rules`: its predicates, `global predicate` references and nested groups in source order, recursively, each with its own `index` and `path` (a group with props only has `rules: []`);
- `rank` — `value` (`same`, `min`, `max`, `source`, `sink`) only when written — LikeC4 uses `same` when none is — and `targets` as for `style`;
- `includeAncestors` — `value`, its boolean (written twice, both are reported; LikeC4 uses the last);
- `globalPredicate`, `globalStyle` — `global`: the name as written (`text`) and the definition it resolves to (`target`: `{ type, name }`, `null` when none): an element view's `global predicate` names a predicate group, a dynamic view's a dynamic predicate group, `global style` a global style or a style group; names are case-sensitive and project-wide;
- `items` — the items of an `include` / `exclude` in source order (a trailing comma adds none), each with its `text`, `sourceRange` and structure:
  - `expression` — an element expression (`wildcard`; `element` with its reference and selector `children` `.*`, `descendants` `.**` or `expanded` `._`; `elementKind` / `elementTag` with `=` or `!=`) or a relation expression (`direct`, `incoming`, `outgoing`, `inOut`, with the relationship kind and the form it is written in — `bracket` `-[k]->` or `dot` `.k` — and the bidirectional flag);
  - `where` — the condition tree: `{ and: [...] }`, `{ or: [...] }`, `{ not }`, and leaves `{ field: 'tag' | 'kind' | 'metadata', participant?, key?, operator?, value? }` with the operator as written (`=`, `!=`, `is`, `is not`);
  - `with` — the properties of the `with { … }` block: `title`, `description`, `technology`, `notation`, `notes`, `navigateTo` (resolved to a view id), style fields as written, `multiple` of a relation.

On a file with syntax errors the parser can recover an item without an operand. Such an incomplete item is reported at its position, and its `text` still shows what is written:

- A relation without its element keeps its type, and the missing element is an `element` whose reference has an empty `text` and a `null` `target`. `include ->` reads as `{ type: 'incoming', target: { type: 'element', ref: { text: '', target: null } } }`, and `include -> ->` has the same element in `element` of an `inOut`. An empty `text` means that no reference was recovered; a written reference that does not resolve keeps its text. A recovered `where` or `with` is reported as for a complete item: `include -> where kind is calls with { title 'x' }` keeps both, `include -> where` has no `where`, and `include -> with` and `include -> with { }` read with `with: {}`.
- A `not` without its operand is left out of `where`, and so is a `not`, `and` or `or` that keeps no operand: `* where (not) and tag is #a` reads with `where` `{ and: [{ field: 'tag', operator: 'is', value: 'a' }] }`. When nothing remains, as in `* where not`, the item has no `where`.

References in rules resolve as LikeC4 scopes them inside the view: a name unique in the same document, the element of `view … of X` (and of an `extends` parent's `of`), qualified names; deployment views resolve deployment nodes and instances first (the `target` is then `{ deployment }`, or `{ model }` for an element).  Rules of a `views { style … }` block are not rules of its views.  Items LikeC4 ignores — a relation predicate or a `with` on a wildcard, kind or tag in a dynamic view's `include` — are reported as written.

## Writing rules

In a selected project, a visible imported element resolves to `@<projectId>.<localFqn>`. A view's `of`, predicates, styles and ranks use the imports visible in the file where the reference is written. Rules can also use the scope supplied by an imported `of` target or inherited through `extends`. Reads preserve the written DSL text.

Write predicates and target lists with the same LikeC4 expressions you would put in the destination file, such as `platform.api`, `platform.*`, or `api` in a view with the appropriate frame. This also applies to global predicates and styles. Use each file's imports when preparing an expression.

`addViewRule(id, rule, opts?)`, `replaceViewRule(id, address, rule)` and `removeViewRule(id, address)` write the rules of the view its selector `id` names — a view id, or an unnamed view's address `{ file, occurrence }` ([Writing views](views.md#writing-views)) — and return `{ changedFiles }`. A rule is given by its kind (every kind but `autoLayout`, which is written with `updateView`):

- `{ kind: 'include' | 'exclude', expression }` — the predicates written after the keyword, as given (`'app.api, app.db'`, `'* where tag is #next'`);
- `{ kind: 'style', targets, style?, notation? }` — `targets` one comma-separated list of element expressions (`'*'`, `'app.api'`, `'app.*'`, `'app.**'`, `'app._'`, `'element.kind = service'`, `'element.tag != #legacy'`), the style fields (`color`, `shape`, `border`, `opacity`, `icon`, `iconColor`, `iconSize`, `iconPosition`, `multiple`, `size`, `padding`, `textSize`) and `TextInput` notation. Element styles also accept `sizing: 'auto' | 'fixed'`;
- `{ kind: 'group', title?, color?, border?, opacity?, rules? }` — a title (line breaks allowed, see [Multi-line group titles](#multi-line-group-titles)), the props and the group's rules, which may be predicates, global predicates and groups;
- `{ kind: 'rank', value?, targets }` — `same`, `min`, `max`, `source` or `sink` (none written: LikeC4 uses `same`) and the targets as for `style`;
- `{ kind: 'includeAncestors', value }` — a boolean;
- `{ kind: 'globalPredicate' | 'globalStyle', name }` — the name of a global definition.

A rule is written one construct per line — a `style` with one field per line, then its notation; a group with its props first, then its rules one level deeper. A rule is addressed by `{ index?, path?, text? }` as `getView` reports it: `index` in the view's top-level rule list, `path` at any depth (`[i, j]` is rule `j` of the group at `i`); given both, they must name the same rule; `text`, when given, must equal the rule's text.

```typescript
// appView's rules: include *, autoLayout TopBottom
mutator.addViewRule('appView', { kind: 'exclude', expression: 'app.db' });
// include *, exclude app.db, autoLayout TopBottom
mutator.addViewRule('appView', { kind: 'include', expression: 'app.api with { navigateTo checkout }' }, { before: { index: 0 } });
// include app.api with { navigateTo checkout }, include *, exclude app.db, autoLayout TopBottom
mutator.replaceViewRule('appView', { index: 2, text: 'exclude app.db' }, { kind: 'group', title: 'Data', color: 'amber', rules: [{ kind: 'include', expression: 'app.db' }] });
mutator.addViewRule('appView', { kind: 'style', targets: 'app.db', style: { shape: 'cylinder' } }, { into: { path: [2] } });
// ✗ rejected on rule.kind: a group holds predicates, global predicates and groups only
mutator.addViewRule('appView', { kind: 'include', expression: 'app.api' }, { into: { path: [2] } });
// … group 'Data' { color amber, include app.db, include app.api } …
mutator.removeViewRule('appView', { path: [2, 0] });
```

- **Position.** `addViewRule` writes the rule before the rule at `opts.before` (any depth: the rule joins that rule's group), at the end of the group at `opts.into` (after its props), or by default at the top level after the last item of the body, or before it when that item is an `autoLayout` rule — so in a dynamic view after the last step. A view declared without a body gets one; a group written on one line is laid out over several.
- **Checks** of `addViewRule` and `replaceViewRule`, at the place the rule is written — what LikeC4 1.60.0 reports or drops silently is rejected:
  - the kind: element views take `include`, `exclude`, `globalPredicate`, `group`, `style`, `globalStyle`, `rank`; dynamic views `include`, `globalPredicate`, `style`, `globalStyle`; deployment views `include`, `exclude`, `style`, `includeAncestors`; a group `include`, `exclude`, `globalPredicate`, `group`;
  - predicates as [Adding views](views.md#adding-views) checks `includes` — references resolved in the view's scope (its `of` element or its `extends` parent's, its document), declared kinds, tags and custom colors, typed `navigateTo`, no item LikeC4 drops; also no `with` in an `exclude`, and in a deployment view a logical element only inside a relation predicate of an `exclude` (`exclude app.api -> app.db`). An expression ending with a comma is rejected: it would join the next line of the body to the rule; so is one whose text reaches past the rule;
  - targets: exactly one list of element expressions (no `where`, `with`, relation, trailing comma or further text), each reference resolving in the view (a deployment view's targets are its nodes and instances; `element.kind` / `element.tag` there are rejected — LikeC4 drops the whole view), declared kinds and tags;
  - style and group prop values: theme colors or declared custom colors, library icons, no `file://` icon, an opacity between 0% and 100%, the keywords of each field;
  - `rank same`: its element targets must share one written parent — `rank same { api, cloud.db }` is rejected even when `api` is `cloud.api` (LikeC4: `All targets must have the same parent rank same`); a rank without a value is not checked;
  - a global reference: a definition of the type the view takes (a predicate group for an element view's `global predicate`, a dynamic predicate group for a dynamic view's, a global style or style group for `global style`); a `global predicate` to a group with a predicate that names a deployment node, an instance or an element through an instance (`prod.vm.i.api`) is rejected — except at a relation end of a dynamic predicate group — as LikeC4 1.60.0 then stops computing the view, without an error;
  - a group title is a string, line breaks allowed. Style rule `notation` takes `TextInput`, including multiline Markdown. The explicitly ordinary `{ txt: string }` form is single-line.
- **`element.kind` and `element.tag` in a deployment view.** LikeC4 1.60.0 leaves a deployment view out of its computed views, without an error, when an `include` or `exclude` rule or a style target of it uses an `element.kind` or `element.tag` expression. The library accepts, reads, renames and removes such expressions in rules as written, and rejects them as new style targets; LikeC4 still does not show the view.
- **Replace and remove** take any rule at any depth — `autoLayout` included; a group goes with its rules; a removed rule's lines go, its trailing comma with it.
- **Move** — `moveViewRule(id, from, to)` moves the rule at `from` — any kind, `autoLayout` included, at any depth — to the boundary `to`, both in the state before the move: `[i]` before the top-level rule `i` (`[n]` after the last one), `[i, j]` before rule `j` of the group at `i` (`[i, n]` at its end), and so on. Between top-level positions, into, out of and between groups. The rule's text — the range of the rule itself — moves as written: its structural lines are re-indented to the destination with the file's line ending, and every multi-line literal of the rule and its nested rules (a group `title`, `notes` in a `with`, a style's `notation`) keeps its bytes, line breaks included, also a continuation line shorter than the rule's indentation. Comments outside the rule stay: a rule alone on its lines is removed with its lines and a `//` comment after its `}` (which is not carried); a rule sharing a line with other code is cut alone, one space left between the code around it; a `/* … */` after its `}` and comments above it stay in the source. A move right before or after the rule itself changes nothing (`changedFiles: []`). Rejected on `to`: a boundary that does not exist, one inside the moved rule (a group into itself or a descendant), or in a container that does not take the kind (`style` or `autoLayout` into a group).
- **Patch** — `updateViewRule(id, address, patch)` changes a rule in place, its `patch.kind` the kind of the rule at the address: a `style`'s `targets` replaced, its `style` merged per field (`null` removes a field; removing the last one leaves `{ }`), its `notation` replaced (`null` removes it); a `group`'s `title`, `color`, `border`, `opacity` replaced (`null` removes; a new prop goes before the group's rules); a `rank`'s `value` replaced (`null` removes it: LikeC4 then uses `same`) and `targets` replaced; an `includeAncestors`'s `value`; a global reference's `name`; an `autoLayout`'s fields (see [Patching autoLayout](#patching-autolayout)). Every other byte of the rule — comments, separators such as `opacity: 40%;`, field order, `sizing` — is kept. Each patched value is checked as for `addViewRule`, the `rank same` parent check on the patched value and targets included; an `include` / `exclude` is replaced instead (`patch.kind`); a field of another kind is rejected on `patch.<field>`.
- **Rejected**, with nothing changed: an `id` that names no view or a view declared more than once (`id`), an address miss (`id.file`, `id.occurrence`; an unnamed view is selected by its address, see [Views](views.md)); an address out of range, through a rule that is not a group, with `index` and `path` naming different rules, or with a `text` that does not match (`address.index`, `address.path`, `address.text`, likewise `before.*`, `into.*`); a kind the place does not take, `autoLayout` included (`rule.kind`, `rule.rules[i].kind` inside a group); the rule's values (`rule.expression`, `rule.targets`, `rule.style.<field>`, `rule.color` / `rule.border` / `rule.opacity`, `rule.value`, `rule.name`, `rule.notation`, `rule.title`).

### Multi-line group titles

A `group` title with a line break — in `addViewRule`, `replaceViewRule`, a group's `rules` and the `group` patch of `updateViewRule` — is written as one literal whose content is exactly the given string: its `\n` and `\r\n` as given, also in a file with the other line ending, its tabs as given on every line, continuation lines not re-indented; `\` and `'` are escaped. A title without a line break is written on one line, a tab as a space. The read reports the title as LikeC4 shows it: the common indentation removed only when every non-blank line has it, trimmed, the lines joined at `\n` with a space — `'a\nb'` reads `a b`, `'a\n  b'` reads `a   b`, `'  a\n  b'` reads `a b`, and an authored `\r\n` keeps its `\r` (`'a\r\n  b'` reads `a\r   b`); `rules[i].text` reports the literal as written. A patch of another prop keeps the literal byte for byte; `title: null` removes it. A patch with the title already written changes nothing (`changedFiles: []`).

### Patching autoLayout

`updateViewRule(id, address, { kind: 'autoLayout', direction?, rankSep?, nodeSep?, routing? })` patches the `autoLayout` rule at the address — at the top level of an element, dynamic or deployment view — in place. A value replaces its field, `null` removes `rankSep`, `nodeSep` or `routing`. The tokens keep the grammar's order, `autoLayout <direction> <rankSep> <nodeSep> <routing>`: a new `rankSep` goes after the direction, a new `nodeSep` after the `rankSep`, a new `routing` after the last spacing; spacings are written in plain decimal digits (`9007199254740991`, not `9.007199254740991e+15`). Comments around and between the tokens and the rule's position are kept, so of several `autoLayout` rules the last one written is still the one LikeC4 uses. A patch that leaves the bytes as they are — the same values, the removal of an absent field — changes nothing (`changedFiles: []`).

```ts
// autoLayout TopBottom 100 50 // spacing
mutator.updateViewRule('appView', { index: 3 }, { kind: 'autoLayout', nodeSep: null, routing: 'ortho' });
// autoLayout TopBottom 100 ortho // spacing
```

- **Rejected**, with nothing changed: a patch that sets no field (`patch`); `direction: null` or a direction that is not `TopBottom`, `BottomTop`, `LeftRight` or `RightLeft` (`patch.direction`); a routing other than `spline`, `ortho` or `null` (`patch.routing`); a spacing that is not a whole number from 0 to 9007199254740991 — negative, fractional, larger, a string, `NaN` (`patch.rankSep`, `patch.nodeSep`); a final rule with a `nodeSep` and no `rankSep` — on `patch.rankSep` when the patch removes the `rankSep`, else on `patch.nodeSep` (a patch that sets both is accepted); an `autoLayout` patch on another kind of rule, or another kind of patch on an `autoLayout` rule (`patch.kind`).
- **Read and layout.** The rule's own read (`rules[i].autoLayout`) reports exactly the written fields, `0` included. The view's computed layout follows LikeC4's rules, which this patch does not change: only the last `autoLayout` rule takes effect, a spacing of `0` is not applied, and a `routing` written in the view body takes precedence over the rule's. Patching a rule that is not the last leaves the computed layout as it was.
- **Other writes.** Only `updateViewRule` takes the `autoLayout` patch: `updateViewsBlockStyle` rejects it on `patch.kind`, `updateGlobalRule` on `rule.kind`, and `addViewRule` and `replaceViewRule` still reject an `autoLayout` rule on `rule.kind`. `updateView({ autoLayout })` keeps its string input and still writes the last `autoLayout` rule.

### Writing rule items

`addViewRuleItem(id, rule, item, opts?)`, `updateViewRuleItem(id, address, patch)` and `removeViewRuleItem(id, address)` edit one item of an `include` or `exclude` rule in place and return `{ changedFiles }`; the rest of the rule and of the file keeps its bytes. The rule is addressed as for `replaceViewRule` (`{ index?, path?, text? }`, at any depth), an item by `item: { index, text? }` added to it: `index` is the 0-based position in the item list `getView` reports (`rules[i].items`), `text`, when given, must equal the item's text as read. A trailing comma and an empty position (`a,, b`) are not items and take no index. Two items of the same text are told apart by their index.

- **Add** — `item` is the text of exactly one predicate item: an element or relation expression with an optional `where` and an optional `with`. It is written at the end of the rule, or before the item at `opts.before` (`{ index, text? }`).
- **Update** — `patch` has at least one of `expression`, `where` and `with`:
  - `expression` replaces the item's expression alone and keeps its `where` and `with`. It is exactly one expression, without `where` or `with`.
  - `where` edits the condition (below).
  - `with` patches the `with { … }` properties (below).
- **Remove** — removes the item. The last item of a rule is not removed (`address.item`). Remove the rule with `removeViewRule`.

List edits follow one rule:

- The changed part is the item and one comma: the comma after it, or the comma before it for the last item.
- A comment belongs to the item it precedes on the same or following lines. A comment between an item and the comma after it belongs to that item.
- Removing an item takes its own comments and keeps every other item's comments. That includes a comment between the removed item and the next one when it precedes that next item:
  - `a, b, /* to c */ c` without `b` is `a, /* to c */ c`;
  - `a, /* to b */ b, c` without `b` is `a, c`.
- An authored trailing comma stays a trailing comma:
  - `a, b,` without `b` is `a,`;
  - an add at the end writes before the trailing comma;
  - replacing the last item keeps the trailing comma.
- An authored empty position is kept: `a,, b, c` without `c` is `a,, b`.
- At the list boundary, removing the first or last item also takes the empty positions next to it: `a,, b` without `a` is `b`, and without `b` is `a`.
- No write creates a leading, doubled or new trailing comma.
- A `//` comment keeps its line break, so the next comma, item or rule never ends up inside it.

**`where`.** The condition tree and its paths are the read's (`items[i].where`): same-operator `and` / `or` chains are flattened as LikeC4 flattens them, across written parentheses too; `[]` is the root, `[i]` the operand `i` of the root list, `[0]` the operand of a `not`. `where` is one of:

- `'kind is service'` — sets or replaces the whole condition with exactly one condition, written after the expression and before any `with`; `null` removes it with its keyword;
- `{ at, replace }` — replaces the node at `at` (the root included) by one condition;
- `{ at, remove: true }` — removes an operand of an `and` / `or` list with one connector of its innermost written group (the connector after it, or before it for the last operand), never one outside written parentheses: `(metadata.a and metadata.b) and metadata.c` without `b` is `(metadata.a) and metadata.c`. A comment between the operand and its connector goes with them; a comment before a surviving operand stays; a sole survivor keeps its parentheses and the group's. The root and the only operand of a `not` are not removed (`patch.where.at`): use `where: null`, or replace the `not` through its own path;
- `{ at, add, operator, position }` — adds a condition `before` or `after` the node at `at`: with the operator of the node's list it joins the list; with the other operator the node and the new condition become a group of two;
- `{ at, operator?, value? }` — patches a leaf: `operator` one of `=`, `!=`, `is`, `is not`; `value` a tag or kind name (without `#`) or a metadata value, a string written quoted or a boolean written bare (`false` and `'false'` differ). A value-only patch keeps an authored `==` / `!==`. A metadata `value: null` removes the comparison and keeps the key (not together with an `operator`); a key-only metadata leaf takes both fields; on a tag or kind leaf neither field is `null`.

Parentheses are added only where the meaning needs them: around a `not` that gets a following sibling (`(not tag is #a) and tag is #c`), around an `or` that becomes an operand of an `and`, and around a replacement whose top-level operator binds looser than its place (`a and (x or y)`). Existing parentheses and operator spellings are kept, and an operand inside written parentheses that gains a neighbour is written inside them. A name a leaf patch writes is a reference as an authored one: `renameTag` / `renameKind` rewrite it and `removeTag` / `removeKind` reject while it is used, for element, deployment node and relationship kinds by their role.

**`with`.** A `WithPatch` object of the fields `title`, `description`, `technology`, `notes`, `notation` (`TextInput`), `navigateTo` (a view id), `multiple` (a relation item; an element's `multiple` is a style field) and `style`, each a value or `null`. `style` merges per field: `color`, `shape`, `border`, `opacity`, `icon`, `iconColor`, `iconSize`, `iconPosition`, `multiple`, `size`, `padding`, `textSize`, `sizing` on an element item; `color`, `line`, `head`, `tail` on a relation item. A value rewrites the effective — last — assignment of its field and keeps its key, so `with { summary 'a' description 'b' }` patched with `description` rewrites `description 'b'` (an element's `summary` and `description` are one field); `null` removes every assignment of the field. `style.icon` leaves exactly one `icon`; a patch of other fields keeps an authored duplicate. A new property goes after the last one, in the body's one-line or multi-line form; a value on an item without `with` writes ` with { … }`; removing the last property removes the whole ` with { … }`; a `null` of an absent field changes nothing. A one-line literal stays one-line while its value fits, and a value with a line break moves to the multi-line Markdown form. Empty plain `title`, `description`, `notes` are written; an empty `{ md }` `title`, `technology` or `notation` and an empty element `notation` are rejected on their field, as LikeC4 would show another value.

**Checks.** A new item, a new expression and every written value are checked as an item of a new rule of that kind at that place — references in the view's scope (a global group's in the global scope), declared kinds, tags, colors and icons, a `navigateTo` of the right view type, no `with` in an `exclude`, in a deployment view or on `*` / `element.kind` / `element.tag` in a dynamic view or a dynamic predicate group, no relation predicate there. Parts the write does not touch are not re-judged: an authored item a new write would reject stays as written beside an add, a replace or a remove. An expression change re-checks the kept `where` and `with` against the new expression class, on `patch.expression`; a field written for the wrong class is rejected on its own field. A write that changes nothing returns `changedFiles: []`. CRLF line endings, a BOM and the multi-line literals of other rules keep their bytes.

**Order of the checks.** The input form first — as `apply` checks the whole batch before it reads a file — so a malformed input is rejected on its own field even in a file that is not editable; then the view (`id`) or global definition (`type`, `name`); then whether its file is editable, rejected on `rule` (`name` for a global group) for an add and on `address` for an update or remove; only then the rule and item addresses, their `text` guards and the values. In a read-only file a well-formed input with a stale guard or a bad value is therefore rejected on the container field.

A `where` patch of an incomplete item ([Reading view rules](#reading-view-rules)), `null` included, is refused on `patch.where`, also when `expression` would complete the item. Any check that refuses the call before the item's condition is read keeps its own error. Examples are the form of the input, the form of `expression`, a `with` field that does not apply to the expression, and an invalid value of a `with` field that applies: `{ where: null, with: { navigateTo: 'other color red' } }` on `include ->` is refused on `patch.with.navigateTo`. A name that does not exist and a `where` path that names no node are not reported for such an item. To change it, replace the whole rule with `replaceViewRule` (`updateGlobalRule` for a global group) or correct the source text. The replacement passes the usual checks of a written rule ([Writing rules](#writing-rules)), so `include missing` is refused on `rule.expression`, and the file must have no other syntax error after it.

```typescript
// appView: include app.api, app.db
mutator.addViewRuleItem('appView', { index: 0 }, 'app.cache with { color amber }', { before: { index: 1 } });
// include app.api, app.cache with { color amber }, app.db
mutator.updateViewRuleItem('appView', { index: 0, item: { index: 1 } }, { expression: 'app.queue', where: 'tag is #next', with: { style: { color: null, shape: 'queue' } } });
// include app.api, app.queue where tag is #next with { shape queue }, app.db
mutator.updateViewRuleItem('appView', { index: 0, item: { index: 1, text: 'app.queue where tag is #next with { shape queue }' } }, { where: { at: [], add: 'kind is service', operator: 'and', position: 'after' } });
// include app.api, app.queue where tag is #next and kind is service with { shape queue }, app.db
mutator.removeViewRuleItem('appView', { index: 0, item: { index: 0 } });
// include app.queue where tag is #next and kind is service with { shape queue }, app.db
```

- **Rejected**, with nothing changed:
  - `id` as for `replaceViewRule` (`id`, `id.file`, `id.occurrence`).
  - The rule address (`rule.index`, `rule.path`, `rule.text` for an add; `address.index`, `address.path`, `address.text` for an update or remove).
  - A rule without items — `style`, `group`, `rank`, `autoLayout`, a global reference — is rejected on `rule` for an add and on `address` for an update or remove.
  - The item address (`address.item.index`, `address.item.text`) and removing the last item (`address.item`).
  - `before.index`, `before.text`.
  - An item that is not exactly one item, or that the place does not accept (`item`).
  - An empty patch (`patch`).
  - An expression that is not exactly one expression or that carries `where` / `with` (`patch.expression`).
  - The `where` forms:
    - `patch.where` — a text that is not exactly one condition, a shape that is none of the forms, or any `where` patch of an incomplete item, `null` included, unless an earlier check refuses it (see the order of the checks above);
    - `patch.where.at` — a path that names no node, a leaf patch of a node that is not a leaf, or removing the root or a `not`'s only operand;
    - `patch.where.replace` / `patch.where.add` — a text that is not one condition, or an undeclared name;
    - `patch.where.operator`, `patch.where.value`, `patch.where.position` — a value out of its form, or an undeclared name in a `value`.
    - A `source.` / `target.` leaf in an element predicate is rejected on the field that writes it.
  - The `with` patch:
    - `patch.with` — an empty patch, or a `with` patch that writes a value at a place that takes no `with`; a patch of `null`s only is accepted there and removes those properties (`exclude a with { title 'T' }` patched with `{ title: null }` is `exclude a`);
    - `patch.with.<field>` — an unknown field, a field of the other class, or a value LikeC4 would not keep;
    - `patch.with.style` — a style that is not a non-empty object;
    - `patch.with.style.<field>` — an unknown style field, a style field of the other class, or an undeclared color or icon.

### Writing rule targets

`addViewRuleTarget(id, rule, target, opts?)`, `updateViewRuleTarget(id, address, target)` and `removeViewRuleTarget(id, address)` edit one target of a `style` or `rank` rule of a view — an element view's top-level `style` and `rank`, a dynamic view's `style`, a deployment view's `style` — and return `{ changedFiles }`; the other targets and the rule body keep their bytes. The rule is addressed as for `replaceViewRule` (`{ index?, path?, text? }`), a target by `target: { index, text? }` added to it: `index` is the 0-based position in the target list `getView` reports (`rules[i].targets`), `text`, when given, must equal the target's text as read. A trailing comma and an empty position are not targets and take no index. The shared styles of a `views` block ([View folders and views blocks](views.md#view-folders-and-views-blocks)) and global styles ([Global block](#global-block)) have the same three writes.

- **Add** — `target` is the text of exactly one target: one element expression (`*`, `app.api`, `app.*`, `element.kind = service`, …) without `where`, `with` or a relation. It is written at the end of the list, or before the target at `opts.before` (`{ index, text? }`).
- **Update** — `target` replaces the expression of the target at `address`; no comma or comment is touched. A target already written so changes nothing (`changedFiles: []`).
- **Remove** — removes the target with its own comments and one comma. The last target of a list is not removed (`address.target`): remove the rule with `removeViewRule`.

The list edits follow the rule of [Writing rule items](#writing-rule-items): comments stay with the target they precede, an authored trailing comma and inner empty positions are kept, a boundary empty position goes with the first or last target, and no write creates a leading, doubled or new trailing comma (`style a, b { }` with `x` added before `a` is `style x, a, b { }`).

**Checks.** The written target is checked as one target of a new rule at that place: references resolve in the view (in a deployment view nodes, instances, elements through an instance and model elements), kinds and tags are declared, and a deployment view takes no new `element.kind` / `element.tag` target. A `rank` written as `rank same` keeps one written parent of its element targets on the final list, whichever target an add, update or remove changes — the written parent chains are compared, not the FQNs, so `api` beside `cloud.db` in a view of `cloud` is rejected although both are children of `cloud`. A `rank` without a value and the other rank values are not checked. The kept targets are not re-judged. Every written reference is a reference as an authored one: renames and moves rewrite it, removals reject it or, with `cascade`, remove the target and an emptied rule.

**Order of the checks.** As for the item writes: the input form first, even in a file that is not editable; then the view (`id`); then whether its file is editable, rejected on `rule` for an add and on `address` for an update or remove; only then the rule and target addresses, their `text` guards and the target.

```typescript
// appView: style app.api, app.db { color amber }
mutator.addViewRuleTarget('appView', { index: 1 }, 'app.cache', { before: { index: 1 } });
// style app.api, app.cache, app.db { color amber }
mutator.updateViewRuleTarget('appView', { index: 1, target: { index: 0, text: 'app.api' } }, 'app.*');
// style app.*, app.cache, app.db { color amber }
mutator.removeViewRuleTarget('appView', { index: 1, target: { index: 2 } });
// style app.*, app.cache { color amber }
```

- **Rejected**, with nothing changed:
  - `id` as for `replaceViewRule` (`id`, `id.file`, `id.occurrence`).
  - The view's file is not editable: `rule` for an add, `address` for an update or remove, before any other address or value.
  - The rule address (`rule.index`, `rule.path`, `rule.text` for an add; `address.index`, `address.path`, `address.text` for an update or remove).
  - A rule other than `style` or `rank` is rejected on `rule` for an add and on `address` for an update or remove.
  - The target address (`address.target.index`, `address.target.text`), and removing the last target or breaking `rank same` on an update or remove (`address.target`).
  - `before`, `before.index`, `before.text`.
  - A target that is not exactly one target — a list, an empty text, a `where`, a `with`, a relation — or that the place does not accept, and an add that breaks `rank same` (`target`).

## Reading globals

`getGlobals()` returns the definitions of every `global { }` block in four lists — `predicateGroups`, `dynamicPredicateGroups`, `styles`, `styleGroups` — each in LikeC4 document order, then source order.  Each definition has its `name`, `file`, `sourceRange` and `declarationCount`:

- `predicates` — of a predicate group (`include` / `exclude`) or a dynamic predicate group (`include`), as view rules with paths `[i]`; both kinds report incomplete items as view rules do ([Reading view rules](#reading-view-rules));
- `targets`, `style`, `notation` — of a global style, as a view `style` rule;
- `styles` — of a style group, its `style` rules with paths `[i]`.

Names are case-sensitive and project-wide; predicate groups of both kinds share one namespace, global styles and style groups another, so `predicateGroup g` and `style g` coexist.  A name defined more than once in its namespace (LikeC4's `Duplicate …` error) is reported for each definition, with `declarationCount` above 1.  A definition LikeC4 drops — a repeated name, or a group written empty — is reported as written.  References inside resolve as LikeC4 scopes `global { }`: an element in the document scope, then a deployment node, then an instance (`target` `{ model }` or `{ deployment }`).

Element references in a named global use the imports of the file that defines it, even when a view in another file refers to that global. Shared styles in a `views` block use the imports of the file that contains the block. In these positions, an import follows local elements, deployment nodes and instances in lookup order.

```typescript
const { predicateGroups, styles } = mutator.getGlobals();
// predicateGroups[0]: { name: 'core', file: 'spec.c4', sourceRange: { ... }, declarationCount: 1, predicates: [ ... ] }
```

## Global block

The four global adds return `{ changedFiles }` and use the first global block of the chosen file by default. Pass an existing [block address](write-behavior.md#placement-and-file-choice) to append elsewhere. For example, `mutator.addGlobalStyle('hot', { targets: '*', style: { color: 'red' } }, { block: { file: 'globals.c4', index: 1 } })` selects the second global block.

- `addGlobalPredicateGroup(name, predicates, opts?)` — `predicateGroup <name> { … }` with `include` / `exclude` rules (`{ kind, expression }`), checked as predicates of an element view;
- `addGlobalDynamicPredicateGroup(name, predicates, opts?)` — `dynamicPredicateGroup <name> { … }` with `include` rules, checked as predicates of a dynamic view;
- `addGlobalStyle(name, { targets, style?, notation? }, opts?)` — `style <name> <targets> { … }`, checked as a view `style` rule;
- `addGlobalStyleGroup(name, styles, opts?)` — `styleGroup <name> { … }` with `style` rules.

```typescript
mutator.addGlobalPredicateGroup('services', [{ kind: 'include', expression: 'app.*' }, { kind: 'exclude', expression: 'app.db' }]);
mutator.addGlobalStyle('accent', { targets: 'app.api', style: { color: 'amber' }, notation: 'Accent' }, { file: 'globals.c4' });
// global {
//   …
//   style accent app.api {
//     color amber
//     notation 'Accent'
//   }
// }
```

- **Placement without `opts.block`.** With `opts.file`: the first `global` block of that file, else a new block at its end. Without it: the first `global` block of the first file in LikeC4's document order that has one; else a new block at the end of the first file with a `model` block; else of the first file. A file with several `global` blocks (LikeC4 warns) gets the definition in its first one.
- **References inside** resolve as LikeC4 scopes `global { }`: an element, then a deployment node, then an instance, from any file; kinds, tags and custom colors must be declared. A style target that links to a deployment node or instance is rejected, as LikeC4 drops it from the style; so is a predicate of a group that links to one or to an element through an instance (`prod.vm.i.api`), as LikeC4 then stops computing every view that uses the group. Groups written by hand with such a predicate are read, renamed and removed.
- **Names** are one identifier, case-sensitive, and free in their namespace: predicate groups and dynamic predicate groups share one, global styles and style groups another (LikeC4 reports `Duplicate …` within a namespace), so `predicateGroup g` and `style g` coexist.
Existing definitions are addressed by their `type` — `predicateGroup`, `dynamicPredicateGroup`, `style` or `styleGroup` — and `name`; a name defined more than once in its namespace (LikeC4's `Duplicate …`) is ambiguous and rejected (`name`). A rule of a group is addressed `{ index, text? }`, as `getGlobals` lists it:

- `updateGlobalStyle(name, patch)` patches a global style in place as `updateViewRule` patches a view `style` rule: `targets` replaced, `style` fields merged (`null` removes one), `notation` replaced (`null` removes it); comments and the other bytes are kept.
- `addGlobalRule(type, name, rule, opts?)` adds a rule to a group, at its end or before the rule at `opts.before`: `include` / `exclude` in a predicate group, `include` in a dynamic predicate group, `style` in a style group (`rule.kind` otherwise).
- `updateGlobalRule(type, name, address, rule)` replaces a predicate whole — the new `{ kind, expression }`, `include` ↔ `exclude` in a predicate group — so the group's last predicate can be changed without emptying it; in a style group `rule` is a `style` patch.
- `removeGlobalRule(type, name, address)` removes a rule; the last rule of a group is not removed (`address`): LikeC4 drops an empty group silently.

A rule is checked as `addGlobalPredicateGroup` checks the rules of a new group; an invalid one changes nothing, the group keeping its rule. Rules inside a group are not moved: a rule's place is set by `addGlobalRule`.

```typescript
mutator.updateGlobalRule('predicateGroup', 'services', { index: 1 }, { kind: 'include', expression: 'app.db' });
mutator.updateGlobalStyle('accent', { style: { color: 'red', opacity: null } });
```

- **Rejected**, with nothing changed: a name that is not one identifier or is already used in its namespace (`name`); an empty definition — a group without rules or a style without targets, which LikeC4 drops silently and whose references it ignores (`predicates`, `styles`, `targets`); a rule kind the group does not take — `exclude` in a dynamic predicate group, anything but `style` in a style group (`predicates[i].kind`, `styles[i].kind`); the values of a rule (`predicates[i].expression`, `styles[i].targets`, `styles[i].style.<field>`, …) or of a global style (`targets`, `style.<field>`, `notation`); a `file` that is not loaded (`file`).

**Writing rule items.** The items of a predicate group's or a dynamic predicate group's rule are edited as those of a view rule ([Writing rule items](#writing-rule-items)), checked in the global scope: `addGlobalRuleItem(type, name, rule, item, opts?)` with `rule` `{ index, text? }` and `opts.before`, `updateGlobalRuleItem(type, name, address, patch)` and `removeGlobalRuleItem(type, name, address)` with `address` `{ index, text?, item: { index, text? } }`. A rule of a group has no `path`. `type` is `predicateGroup` or `dynamicPredicateGroup` (`style` and `styleGroup` are rejected on `type`); a name defined more than once is rejected on `name`; a definition in a file that is not editable is rejected on `name` for an add and on `address` for an update or remove, right after the definition is selected. A group's predicate may not name a deployment node, an instance or an element through an instance, whether a view uses the group or not. The rule address is rejected on `rule.index` / `rule.text` for an add and on `address.index` / `address.text` for an update or remove; the item, `before`, `patch` and `with` fields as for a view.

```typescript
mutator.addGlobalRuleItem('predicateGroup', 'services', { index: 0 }, 'app.cache');
mutator.updateGlobalRuleItem('predicateGroup', 'services', { index: 0, item: { index: 1 } }, { where: 'tag is #next' });
mutator.removeGlobalRuleItem('predicateGroup', 'services', { index: 0, item: { index: 0, text: 'app.*' } });
```

**Writing targets.** The targets of a global style and of a style of a style group are edited as those of a view rule ([Writing rule targets](#writing-rule-targets)), checked in the global scope (no deployment node, instance or element through an instance): `addGlobalTarget(type, name, at, target, opts?)`, `updateGlobalTarget(type, name, address, target)` and `removeGlobalTarget(type, name, address)`. `type` is `style` or `styleGroup` (another type is rejected on `type`). `at` selects the list: `{}` for a global style, which is one list (any key is rejected on `at`); `{ index, text? }`, the style within the group, for a style group (`{}` or `{ text }` is rejected on `at.index`, a style out of range on `at.index`, a stale `text` on `at.text`), so two styles of one group are told apart by `at.index` and a non-first style needs no `before`. `address` is `at` plus `target: { index, text? }`: `{ target }` for a global style, where any other key is rejected on `address`, and `{ index, text?, target }` for a style group (`address.index`, `address.text`, `address.target.index`, `address.target.text`); `opts.before` is `{ index, text? }` in that list. A name defined more than once is rejected on `name`; a definition in a file that is not editable is rejected on `name` for an add and on `address` for an update or remove, right after the definition is selected. The last target of a list is not removed (`address.target`): change it with `updateGlobalTarget`.

```typescript
mutator.addGlobalTarget('style', 'accent', {}, 'app.cache');
mutator.updateGlobalTarget('styleGroup', 'palette', { index: 1, target: { index: 0 } }, 'app.db');
mutator.removeGlobalTarget('styleGroup', 'palette', { index: 1, target: { index: 1, text: 'app.queue' } });
```
