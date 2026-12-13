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

References in rules resolve as LikeC4 scopes them inside the view: a name unique in the same document, the element of `view … of X` (and of an `extends` parent's `of`), qualified names; deployment views resolve deployment nodes and instances first (the `target` is then `{ deployment }`, or `{ model }` for an element).  Rules of a `views { style … }` block are not rules of its views.  Items LikeC4 ignores — a relation predicate or a `with` on a wildcard, kind or tag in a dynamic view's `include` — are reported as written.

## Writing rules

In a selected project, a visible imported element resolves to `@<projectId>.<localFqn>`. A view's `of`, predicates, styles and ranks use the imports visible in the file where the reference is written. Rules can also use the scope supplied by an imported `of` target or inherited through `extends`. Reads preserve the written DSL text.

Write predicates and target lists with the same LikeC4 expressions you would put in the destination file, such as `platform.api`, `platform.*`, or `api` in a view with the appropriate frame. This also applies to global predicates and styles. Use each file's imports when preparing an expression.

`addViewRule(id, rule, opts?)`, `replaceViewRule(id, address, rule)` and `removeViewRule(id, address)` write the rules of the view its selector `id` names — a view id, or an unnamed view's address `{ file, occurrence }` ([Writing views](views.md#writing-views)) — and return `{ changedFiles }`. A rule is given by its kind (every kind but `autoLayout`, which is written with `updateView`):

- `{ kind: 'include' | 'exclude', expression }` — the predicates written after the keyword, as given (`'app.api, app.db'`, `'* where tag is #next'`);
- `{ kind: 'style', targets, style?, notation? }` — `targets` one comma-separated list of element expressions (`'*'`, `'app.api'`, `'app.*'`, `'app.**'`, `'app._'`, `'element.kind = service'`, `'element.tag != #legacy'`), the style fields (`color`, `shape`, `border`, `opacity`, `icon`, `iconColor`, `iconSize`, `iconPosition`, `multiple`, `size`, `padding`, `textSize`) and `TextInput` notation. Element styles also accept `sizing: 'auto' | 'fixed'`;
- `{ kind: 'group', title?, color?, border?, opacity?, rules? }` — a single-line title, the props and the group's rules, which may be predicates, global predicates and groups;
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
  - a group title with a line break is rejected. Style rule `notation` takes `TextInput`, including multiline Markdown. The explicitly ordinary `{ txt: string }` form is single-line.
- **`element.kind` and `element.tag` in a deployment view.** LikeC4 1.60.0 leaves a deployment view out of its computed views, without an error, when an `include` or `exclude` rule or a style target of it uses an `element.kind` or `element.tag` expression. The library accepts, reads, renames and removes such expressions in rules as written, and rejects them as new style targets; LikeC4 still does not show the view.
- **Replace and remove** take any rule at any depth — `autoLayout` included; a group goes with its rules; a removed rule's lines go, its trailing comma with it.
- **Move** — `moveViewRule(id, from, to)` moves the rule at `from` — any kind, `autoLayout` included, at any depth — to the boundary `to`, both in the state before the move: `[i]` before the top-level rule `i` (`[n]` after the last one), `[i, j]` before rule `j` of the group at `i` (`[i, n]` at its end), and so on. Between top-level positions, into, out of and between groups. The rule's text moves as written, re-indented. A move right before or after the rule itself changes nothing (`changedFiles: []`). Rejected on `to`: a boundary that does not exist, one inside the moved rule (a group into itself or a descendant), or in a container that does not take the kind (`style` or `autoLayout` into a group).
- **Patch** — `updateViewRule(id, address, patch)` changes a rule in place, its `patch.kind` the kind of the rule at the address: a `style`'s `targets` replaced, its `style` merged per field (`null` removes a field; removing the last one leaves `{ }`), its `notation` replaced (`null` removes it); a `group`'s `title`, `color`, `border`, `opacity` replaced (`null` removes; a new prop goes before the group's rules); a `rank`'s `value` replaced (`null` removes it: LikeC4 then uses `same`) and `targets` replaced; an `includeAncestors`'s `value`; a global reference's `name`. Every other byte of the rule — comments, separators such as `opacity: 40%;`, field order, `sizing` — is kept. Each patched value is checked as for `addViewRule`, the `rank same` parent check on the patched value and targets included; an `include` / `exclude` is replaced instead (`patch.kind`), an `autoLayout` written with `updateView`; a field of another kind is rejected on `patch.<field>`.
- **Rejected**, with nothing changed: an `id` that names no view or a view declared more than once (`id`), an address miss (`id.file`, `id.occurrence`; an unnamed view is selected by its address, see [Views](views.md)); an address out of range, through a rule that is not a group, with `index` and `path` naming different rules, or with a `text` that does not match (`address.index`, `address.path`, `address.text`, likewise `before.*`, `into.*`); a kind the place does not take, `autoLayout` included (`rule.kind`, `rule.rules[i].kind` inside a group); the rule's values (`rule.expression`, `rule.targets`, `rule.style.<field>`, `rule.color` / `rule.border` / `rule.opacity`, `rule.value`, `rule.name`, `rule.notation`, `rule.title`).

## Reading globals

`getGlobals()` returns the definitions of every `global { }` block in four lists — `predicateGroups`, `dynamicPredicateGroups`, `styles`, `styleGroups` — each in LikeC4 document order, then source order.  Each definition has its `name`, `file`, `sourceRange` and `declarationCount`:

- `predicates` — of a predicate group (`include` / `exclude`) or a dynamic predicate group (`include`), as view rules with paths `[i]`;
- `targets`, `style`, `notation` — of a global style, as a view `style` rule;
- `styles` — of a style group, its `style` rules with paths `[i]`.

Names are case-sensitive and project-wide; predicate groups of both kinds share one namespace, global styles and style groups another, so `predicateGroup g` and `style g` coexist.  A name defined more than once in its namespace (LikeC4's `Duplicate …` error) is reported for each definition, with `declarationCount` above 1.  A definition LikeC4 drops — a repeated name, or a group written empty — is reported as written.  References inside resolve as LikeC4 scopes `global { }`: an element in the document scope, then a deployment node, then an instance (`target` `{ model }` or `{ deployment }`).

Element references in a named global use the imports of the file that defines it, even when a view in another file refers to that global. Shared styles in a `views` block use the imports of the file that contains the block. In these positions, an import follows local elements, deployment nodes and instances in lookup order.

```typescript
const { predicateGroups, styles } = mutator.getGlobals();
// predicateGroups[0]: { name: 'core', file: 'spec.c4', sourceRange: { ... }, declarationCount: 1, predicates: [ ... ] }
```

## Global block

The definitions of `global { }` blocks are written by name. Four adds write a new definition at the end of the first `global` block of the chosen file and return `{ changedFiles }`:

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

- **Placement.** With `opts.file`: the first `global` block of that file, else a new block at its end. Without it: the first `global` block of the first file in LikeC4's document order that has one; else a new block at the end of the first file with a `model` block; else of the first file. A file with several `global` blocks (LikeC4 warns) gets the definition in its first one.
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
