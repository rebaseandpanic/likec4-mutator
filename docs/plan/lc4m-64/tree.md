# Дерево задач lc4m-64 — вид для чтения

Дерево по плану и матрице тестов. Детали задач в `bodies/` и `blocks/`, сценарии в `tests.md`.

## Группа `G-foundation` «Foundation: part types, addressing, located checks, list edits» · поток likec4-mutator

Обоснование: Foundation of every new write: contract types and addresses, located checks, list edits; each later group depends only on it.

### 1. `T001` «Public part types, input shape checks and addressing of items, targets and lists» · task · P0

#### Контекст
This task lays the foundation contract for the batch. It provides:
- the public types of every new write, including the `updateViewRule`-only `autoLayout` patch type;
- the input shape checks, shared by the SDK and every transport;
- the resolution of item, target and list addresses against the current state.

It closes the address and input part of US-1, US-5, INV-1, INV-5 and the Contract table, and the type part of US-7, which T011 uses.

> An item is addressed by the rule's address plus `item: { index, text? }`: `index` is the 0-based position in the item list the read reports; `text`, when given, must equal the item's text as read. A trailing comma adds no item, as in the read.

> - in a view, by the rule's address; in a `views` block, by the block address and the released shared-style address, whose `index` counts the block's shared styles in source order, `global style` references included — an address that names a `global style` reference, which holds no list, is rejected on `style` (an add) or `address` (an update or remove);
> - a global style, a single definition, by its type and name; a style of a style group by its type, the group's name and the style's `{ index, text? }` within the group, for an add as well as for an update or remove; a name defined more than once is rejected on `name`, as the released global writes reject it;
> - the target by `target: { index, text? }` within the selected list, with `index` and `text` as the read reports them; an add takes `before: { index, text? }` in the same list.
> A `text` guard is checked on each level it is given: the rule, the shared style, the style within a group, the target.

> | Global targets | `addGlobalTarget(type, name, at, target, opts?)`, `updateGlobalTarget(type, name, address, target)`, `removeGlobalTarget(type, name, address)` for `type` `style` or `styleGroup`. `at` selects the list: `{}` for a global style, `{ index, text? }` (the style within the group) for a style group; `address` is `at` plus `target: { index, text? }`; `opts.before` is `{ index, text? }` in that list. Another `type` is rejected on `type`; an `index` given for a global style, or missing for a style group, is rejected on `at` / `address`. |
> | autoLayout patch | `updateViewRule` accepts `{ kind: 'autoLayout', direction?, rankSep?, nodeSep?, routing? }` with `null` for the three optional fields, on an `autoLayout` rule at the address (US-7). Other operations do not take it. |

| CLI and `apply` | Each new operation is an `apply` op with the same fields and options, and a CLI command named after it in kebab-case, with JSON-valued object flags (`--address`, `--rule`, `--at`, `--before`, `--patch`, `--block`, `--style`) and the released `--address.<field>` style for nested fields, as the released operations. In an `apply` op every SDK argument is a field of the op under its SDK name (`at` included) and `opts.before` is the op's `before` field, as in the released batch. Batch errors carry the `mutations[i].` prefix on the same field path. A value inside a recognised shape is rejected on its own field (`patch.where.position`, `patch.where.operator`, `patch.where.value`, `patch.with.style`); only a shape that is none of the listed forms is rejected on `patch.where` or `patch.with`. |
| Errors | `InvalidWriteError` naming the field: `id` and its address fields as released; `rule.index`, `rule.path`, `rule.text`; `at`, `at.index`, `at.text`; `address.index`, `address.path`, `address.text`, `address.item` (removing the last item), `address.item.index`, `address.item.text`, `address.target` (removing the last target, `rank same` on an update or remove), `address.target.index`, `address.target.text`; `before.index`, `before.text`; `block.file`, `block.index`, `style.index`, `style.text`; `type`, `name`; `item`, `target`; `patch`, `patch.kind`, `patch.expression`, `patch.where`, `patch.where.at`, `patch.where.replace`, `patch.where.add`, `patch.where.position`, `patch.where.operator`, `patch.where.value`, `patch.with`, `patch.with.<field>`, `patch.with.style`, `patch.with.style.<field>`, `patch.direction`, `patch.rankSep`, `patch.nodeSep`, `patch.routing`; group titles keep the released `rule.title` and `patch.title`. A rule of the wrong kind for the operation, or a shared style that is a `global style` reference, is rejected on `address` for an update or remove and on `rule` / `style` for an add. A container in a file outside the editable files is rejected on the field and in the order INV-7 fixes: `rule` / `name` for an add and `address` for an update or remove, right after the view or global definition is selected; `block.file` before `block.index` for a `views` block. |

**Input shape checks (one definition, owned by T001 in `src/mutator/part-inputs.ts`; plan.md «Key design decisions»).** One set of functions decides the form of every new input and its field path, before any address or file is touched: part addresses `{ index, text? }` (`item`, `target`, `before`, `at`, the style within a group), `at` for global targets (`{}` for a global style, `{ index, text? }` for a style group; rejection fields as the released `blockStyleAddressAt`: a style-group `at` that is not an object → `at`, `{ text }` or `{}` without `index` → `at.index`, an `at.index` that is not an integer ≥ 0 → `at.index`, a non-string `text` → `at.text`, an unknown key → `at.<key>`; for a global style any key in `at` → `at`, since the only form is `{}`), the global `type` sets of the item ops (`predicateGroup`, `dynamicPredicateGroup`) and the target ops (`style`, `styleGroup`), the item `patch` (empty → `patch`), the `WherePatch` forms (recognised by their keys; a recognised form with a bad value is rejected on that value's field — `patch.where.at`, `.replace`, `.add`, `.operator`, `.position`, `.value`; an unrecognised shape on `patch.where`), and the `WithPatch` (empty → `patch.with`, unknown field → `patch.with.<field>`, non-object or empty `style` → `patch.with.style`, unknown style field → `patch.with.style.<field>`). Composite addresses are checked as one input, never by passing the whole object to a released check that rejects foreign keys (`ruleAddressAt` and `blockStyleAddressAt` reject unknown fields): `compositeAddressShape(value, field, outerKeys, partKey)` requires an object (else `field`), rejects a key outside `outerKeys` plus `partKey` on `field.<key>`, checks the outer projection (the object without `partKey`) with the released rules of its kind — a view rule address `{ index?, path?, text? }` (index or path required → `field.index`, `index` an integer ≥ 0, `path`, `text` a string), a shared-style or global-rule address `{ index, text? }`, a global-style `at` `{}` / style-group `at` as above — and then the nested part `{ index, text? }` on `field.<partKey>` (missing or non-integer or negative `index` → `field.<partKey>.index`, non-string `text` → `field.<partKey>.text`). It covers `address` with `item` (view and global item ops), `address` with `target` (view, `views`-block and global target ops), and the outer inputs `rule`, `style` and `at`. The `views`-block address `block` is a shape too: an object (else `block`), `file` a string (`block.file`), `index` an integer ≥ 0 (`block.index`). The SDK checks it here, before the released `viewsBlockAt`, so `block.index: -1` is rejected on `block.index` in the SDK, the CLI and the batch, even in a read-only file; a well-formed index out of range in a read-only file is rejected on `block.file` by `viewsBlockAt`, which checks the file first. They run before the container selection and before the editable check (INV-7: the input form comes first, as the released `apply` preflight), so a malformed input is rejected on its own field even in a non-editable file. The SDK methods call them first; `validateMutation` calls the same functions through `formChecks`, so the batch reports `mutations[i].<same path>` and the CLI the same path. `--address.<field>` in an error is the CLI's rejection-text form of a nested field (`rejectionText` in `src/cli/encoding.ts`); the CLI flags are the JSON-valued `--address`, `--rule`, `--at`, `--before`, `--patch`, `--block`, `--style`.

- **INV-1 · One addressed part, current state.** Each write changes exactly one addressed item, target, condition node, set of `with` fields or `autoLayout` rule. Every address — rule, item, target and condition path — is resolved against the state before that write: in a batch, the state after the earlier operations. A `text` guard checks the text at that index; it detects a changed text, not the identity of an item whose text is unchanged, and an index-only address takes whatever is at that index.
- **INV-2 · Minimal edit.** Source outside the changed part keeps its bytes: comments of other parts, separators (`,`, `;`, `:`), field order, operator spellings, existing parentheses, line endings and BOM. No-op writes change nothing.
- **INV-3 · Same checks as the released writes, on the written part.** Every written part passes the check the released add, replace and patch apply to that part at its place (US-2), and a list-wide check runs on the final list (US-5). Untouched parts are not re-judged, except the parts an expression change puts into a new context (US-2, «Context of an item's parts»). Checks run before any edit; a rejected write changes nothing.
- **INV-4 · Grammar shape.** The written result parses as the same construct at the same place: one item stays one item, one condition stays one condition reading as the expected tree, a rule never ends with an empty item or target list, an `autoLayout` rule keeps the grammar's order (direction, spacing, routing).

#### Сделать
- src/mutator/rule-specs.ts: add the public types of plan.md «Public contract», each with JSDoc per the spec:
  - addresses: `RulePartAddress`, `ViewRuleItemAddress`, `GlobalRuleItemAddress`, `ViewRuleTargetAddress`, `ViewsBlockStyleTargetAddress`, `GlobalTargetListAddress`, `GlobalTargetAddress`;
  - patches: `RuleItemPatch`, `WherePatch` (five forms), `WithPatch`;
  - `AutoLayoutRulePatch` and `ViewRuleUpdatePatch = ViewRulePatch | AutoLayoutRulePatch`. The released `ViewRulePatch` union is not widened.
- src/mutator/part-inputs.ts (new): the input shape checks of the block above, one function per input kind (part address, composite address `compositeAddressShape`, `views`-block address, global `at`, global `type` per op family, item patch, `WherePatch`, `WithPatch`). The composite check validates the outer projection and the nested `item` / `target` part separately, because the released `ruleAddressAt` / `blockStyleAddressAt` reject the extra key. Each throws `InvalidWriteError` on the exact field path and touches no address or file.
- src/mutator/view-address.ts:
  - `itemAt(rule, address, field)` over `ViewRuleEntry.items`;
  - `targetAt(list, address, field)` over the read targets of a `style` / `rank` rule or shared style;
  - for both, an out-of-range index is rejected on `<field>.index` and a stale `text` on `<field>.text`;
  - `blockStyleListAt(block, address, field)` over the released `viewsBlockStyleAt`; a `global style` reference is rejected on `field`.
- src/mutator/global-ops.ts:
  - `globalTargetListAt(definition, at, field)`: a global style takes `at = {}`; a style group requires `at.index`, with the `text` guard;
  - the `at` shape fields (in `part-inputs.ts`, before the definition is selected): style group — `{ text }` without `index` → `at.index`, `at.index` not an integer ≥ 0 → `at.index`, as the released `blockStyleAddressAt`; global style — any key in `at` → `at`;
  - `globalPredicateRuleAt` over `globalDefinitionAt` + `globalRuleAt`.
- src/index.ts: export every new public type.
- tests/types/view-contract.ts: extend the compile-time contract, which `npm run lint` checks with `tsc -p tests/types` and never runs:
  - every new public type is importable from `src/index.ts`;
  - `ViewRulePatch` has no `autoLayout` member;
  - `ViewRuleUpdatePatch` accepts `AutoLayoutRulePatch`.

  The `updateViewRule` signature part belongs to T011.
- Gate (class):
  - every address level resolves by index against the current state;
  - a stale `text` is rejected on that level's `.text`;
  - every recognised input form with a bad value is rejected on that value's field, and an unrecognised shape on its parent field;
  - `at`: a style group `{ text }` without `index` → `at.index`, a non-integer or negative `at.index` → `at.index`, a global style `at` with any key → `at`;
  - a composite `address` with a valid `item` / `target` passes; an unknown key → `address.<key>`; a bad outer part → its released field (`address.index`, `address.path`, `address.text`); a bad nested part → `address.item.index` / `address.target.index` / `.text`;
  - `block.index: -1` → `block.index`, before any file is looked at;
  - only `ViewRuleUpdatePatch` carries `autoLayout`, asserted in `tests/types/view-contract.ts`;
  - `npm run build` and `npm run lint` are green.

#### Acceptance
- сборка зелёная, поставляемый путь существует; числовой таблицы, `## Прогон` и метки `tests` нет. Поставляемые пути: `src/mutator/rule-specs.ts`, `src/mutator/part-inputs.ts`, `src/mutator/view-address.ts`, `src/mutator/global-ops.ts`, `src/index.ts`, `tests/types/view-contract.ts`.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No mutator methods, edits or transport here (T006–T009, T011).
- Do not change `ruleAt`, `viewsBlockAt`, `viewsBlockStyleAt`, `globalDefinitionAt`, `globalRuleAt` or their error fields.
- Do not change the parameter types of `updateViewsBlockStyle` / `updateGlobalRule` (they keep `ViewRulePatch`).
- Do not change the behaviour, inputs, outputs or error fields of released operations, except the three INV-6 changes owned by T010 (group title with line breaks, `moveViewRule` keeping multiline literals) and T011 (`autoLayout` patch kind of `updateViewRule`).
- Do not change the read projection (`src/query/view-query.ts`, `src/query/likec4-text.ts`) or the released cascade cut (`listItemEdits` in `src/mutator/cascade-ops.ts`).
- Do not run tests in the agent container: unit and mutation runs go through Progon on the test VMs (command — from the project's `## Тестирование` section). `npm run build` and `npm run lint` are run locally and must pass.
- The commit title starts with the Skein id of this task.

#### Зависимости
- ждёт (закрываются раньше): —
- блокирует: `T002` «Scope-aware rule-part checks and per-value parent chains», `T003` «Minimal list edits for item and target lists», `T004` «Condition tree edit planner», `T005` «with property patch planner», `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc», `T011` «autoLayout patch kind of updateViewRule», `test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items` «Тесты: tests/cli/cli-rule-items.test.ts · волна G-items», `test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets` «Тесты: tests/cli/cli-rule-targets.test.ts · волна G-targets», `test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items` «Тесты: tests/mutator/view-rule-items.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets` «Тесты: tests/mutator/view-rule-targets.test.ts · волна G-targets»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-foundation` «Foundation: part types, addressing, located checks, list edits» · задача 1 из 3

#### Источники
- requirements: docs/plan/lc4m-64/spec.md (US-1, US-5, US-7, Contract and invariants)
- plan: docs/plan/lc4m-64/plan.md#T001
- residuals: ОСТ-2-6 · MAJOR · лимит владельца · этап 2, круг 3 · transport forms: `--at`, `before` in a batch op, error fields inside a recognised shape, `patch.with.style` (Contract, SC-005, SC-008) → носитель: критика плана
- broader context, open as needed: plan.md «Public contract», «Key design decisions» (input shape row)

ждёт: —
блокирует: `T002` «Scope-aware rule-part checks and per-value parent chains», `T003` «Minimal list edits for item and target lists», `T004` «Condition tree edit planner», `T005` «with property patch planner», `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc», `T011` «autoLayout patch kind of updateViewRule», `test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items` «Тесты: tests/cli/cli-rule-items.test.ts · волна G-items», `test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets` «Тесты: tests/cli/cli-rule-targets.test.ts · волна G-targets», `test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items` «Тесты: tests/mutator/view-rule-items.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets` «Тесты: tests/mutator/view-rule-targets.test.ts · волна G-targets»

### 2. `T002` «Scope-aware rule-part checks and per-value parent chains» · task · P0

#### Контекст
This foundation task makes the released place checks of a rule scope-aware. A new write then checks its final text with exactly the released checks, reports each failure on the field of the written part, and does not re-judge parts the write leaves untouched. The task also exposes per-value written parent chains for `rank same` on a final list. It closes US-2, SC-002 (the check side), the chain side of US-5, INV-3, and ОСТ-2-4 (the mechanism).

> **Which parts are checked.** The written part is checked: the added item, the replaced expression, the new condition text or leaf value, the patched `with` field. Items and parts the write does not touch are not re-judged — except the `where` and `with` of an item whose expression the write replaces, which are checked in the new context (below) — so an authored item that a new write would reject does not block a write to a neighbour, and a write never changes an untouched part. The written part is checked in the context of its rule, and an invariant of the final list — a written `rank same` (US-5) — runs on the final list.

> **Context of an item's parts.** An item's expression, `where` and `with` form one item: the kind namespace of a `kind` leaf, the participants of a leaf and the fields a `with` takes depend on whether the expression is an element or a relation expression, and the `with` restrictions depend on its form. When a patch changes the expression, the kept `where` and `with` are checked in the context of the final expression, together with any `where` or `with` the same patch writes; a kept part that the grammar no longer accepts after the new expression (`where source.kind …` or a relation-only style field after an element expression), that would no longer be valid, or a kept reference that would resolve to a different declaration, rejects the write on `patch.expression`. A patch that removes or replaces that part in the same call is checked on its result: a `null` for a `with` field or for the `where` is accepted when the field applied to the item before the write, so a relation-only field can be removed in the same patch that turns a relation expression into an element expression, and the reverse; written values are checked against the final expression. A write that keeps the expression does not re-judge the kept parts (Q10).

> A `rank` rule whose value is written as `same` passes the released same-written-parent check on its final list, whichever target changes; a `rank` without a written value and other rank values are not checked, as released.

**Item contexts and check scopes (one definition, owned by T002; plan.md «Key design decisions»).**
- Two contexts per item update: the old class (element or relation expression, before the write) and the final class (after the patch's `expression`). A `null` in `patch.with` / `patch.where` is resolved against the old layout and accepted when the field applied to the item before the write. Every written value is checked against the final class. Kept parts are re-checked against the final class only when the expression changes (failures → `patch.expression`).
- Every collected failure has a scope, not only a range:
  - local — a value, a reference or a declared name inside one written range: reported on that range's field (`item`, `patch.expression`, `patch.where.*`, `patch.with.<field>`, `patch.with.style.<field>`); ignored when it lies only in an untouched range and the expression is kept;
  - wrapper — `with` not allowed at the place or on that expression form (`exclude`, deployment view, wildcard / `element.kind` / `element.tag` in a dynamic view or dynamic predicate group, `element.kind` / `element.tag` anywhere): fires for every write that puts a non-null value into `with` (on `patch.with`, or on `item` for an add), and for an expression change that keeps a `with` (on `patch.expression`); a `null`-only `with` patch writes no value and does not fire it;
  - duplicate `icon` — fires when a write puts an `icon` twice into one `with` body: a full item add (or replace) whose `with` holds two icons is rejected on `item` (as the released `addViewRule` rejects `app.api with { icon tech:react icon https://example.com/b.svg }`, `tests/mutator/view-rules-write.test.ts`); a patch that writes `style.icon` is checked on `patch.with.style.icon`, and writing it replaces every authored `icon` of that body, so the patch clears an authored duplicate; a patch of another field leaves an authored duplicate as it is;
  - item form — a relation predicate where none is allowed: on `item` / `patch.expression`.

- **INV-1 · One addressed part, current state.** Each write changes exactly one addressed item, target, condition node, set of `with` fields or `autoLayout` rule. Every address — rule, item, target and condition path — is resolved against the state before that write: in a batch, the state after the earlier operations. A `text` guard checks the text at that index; it detects a changed text, not the identity of an item whose text is unchanged, and an index-only address takes whatever is at that index.
- **INV-2 · Minimal edit.** Source outside the changed part keeps its bytes: comments of other parts, separators (`,`, `;`, `:`), field order, operator spellings, existing parentheses, line endings and BOM. No-op writes change nothing.
- **INV-3 · Same checks as the released writes, on the written part.** Every written part passes the check the released add, replace and patch apply to that part at its place (US-2), and a list-wide check runs on the final list (US-5). Untouched parts are not re-judged, except the parts an expression change puts into a new context (US-2, «Context of an item's parts»). Checks run before any edit; a rejected write changes nothing.
- **INV-4 · Grammar shape.** The written result parses as the same construct at the same place: one item stays one item, one condition stays one condition reading as the expected tree, a rule never ends with an empty item or target list, an `autoLayout` rule keeps the grammar's order (direction, spacing, routing).

#### Сделать
- src/mutator/write-checks.ts: add `collectRuleFailures(rule, place, resolver, workspace, options)`.
  - It runs the released `checkViewRule` stages in their released order: form, structure (`checkRuleItemStructure`), references, declarations (`REFERENCE_ROLES`), and `with` bodies.
  - It returns every failure as `{ range, scope, detail }`. The scope is one of the scopes defined in the block above.
  - `checkViewRule` becomes: collect, then throw the first failure on its released field with its released message.
- src/mutator/write-checks.ts: add `checkRuleItemAt(candidate, written, contexts, fields)`. It applies the item contexts and the check scopes of the block above.
  - Local failures are attributed by the written range that contains them.
  - Wrapper failures fire on any non-null `with` value, or on an expression change that keeps a `with`.
  - Duplicate-`icon` failures fire when a full item add or replace writes a `with` with two icons (on `item`) and when a patch writes `style.icon` (on `patch.with.style.icon`); a patch of another field never reports an authored duplicate.
  - After an expression change, it compares each kept `kind` leaf's namespace (the role the grammar gives the leaf: element or deployment node kind for `kind` / `source.kind` / `target.kind`, relationship kind for a relation `kind`) and its resolved declaration between the old and the final class. A difference is reported on `patch.expression`.
- src/mutator/write-checks.ts: add `isExactlyOne(probe, text, field)`. It accepts only when the parsed node's CST range is exactly the given text's range in the probe, and then returns that parsed node. T004 (re-read of the candidate item) and T006 use it.
- src/mutator/write-checks.ts: export `checkRuleTarget(text, kind, place, resolver, field): Array<string | undefined>`, the check of exactly one written target, as the contract T008 calls:
  - `parseRuleTargets(text, place, kind)` (`src/parser/grammar.ts`) parses a list, so the function itself requires exactly one value; a list of two or more, an empty text or a text that is not a target is rejected on `field`;
  - that one value gets the same per-value checks as the private `checkRuleTargets` (wildcard, kind, tag, reference resolution at the place), through one shared per-value helper, so the released messages are the same;
  - it returns the value's written parent chain (for `rank same`);
  - `checkRuleTargets` keeps its signature and behaviour.
- src/mutator/write-checks.ts: add `targetParentChains(valueTexts, kind, place, resolver)`. It is non-failing.
  - It resolves each non-empty value of a list on its own and returns its written parent chain, with `undefined` links for unresolved prefixes.
  - It never parses the whole list text, so an authored trailing comma or empty position does not matter.
  - `checkRuleTargets` uses it for its own RS check, so its behaviour is unchanged.
- Gate (class):
  - every released place restriction is produced by `collectRuleFailures` with the released message, and the released write tests pass unchanged;
  - every scope fires exactly under its definition;
  - the chains of a list with a trailing comma or inner empty positions equal those of its non-empty values;
  - `npm run build` and `npm run lint` are green.

#### Acceptance
- сборка зелёная, поставляемый путь существует; числовой таблицы, `## Прогон` и метки `tests` нет. Поставляемые пути: `src/mutator/write-checks.ts`.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not add, remove or reorder released checks. Do not change their messages or the fields the released operations report.
- Do not give deployment node kinds a new role in `element.kind`: the released rejection stays (INV-7, by role).
- No mutator wiring (T006, T008). No group title or `autoLayout` changes (T010, T011).
- Do not change the behaviour, inputs, outputs or error fields of released operations, except the three INV-6 changes owned by T010 (group title with line breaks, `moveViewRule` keeping multiline literals) and T011 (`autoLayout` patch kind of `updateViewRule`).
- Do not change the read projection (`src/query/view-query.ts`, `src/query/likec4-text.ts`) or the released cascade cut (`listItemEdits` in `src/mutator/cascade-ops.ts`).
- Do not run tests in the agent container: unit and mutation runs go through Progon on the test VMs (command — from the project's `## Тестирование` section). `npm run build` and `npm run lint` are run locally and must pass.
- The commit title starts with the Skein id of this task.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Public part types, input shape checks and addressing of items, targets and lists»
- блокирует: `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc», `T004` «Condition tree edit planner», `T005` «with property patch planner», `test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-checks.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-where.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-with.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items` «Тесты: tests/mutator/view-rule-items.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets` «Тесты: tests/mutator/view-rule-targets.test.ts · волна G-targets»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-foundation` «Foundation: part types, addressing, located checks, list edits» · задача 2 из 3

#### Источники
- requirements: docs/plan/lc4m-64/spec.md (US-2, US-5, INV-3, Q10)
- plan: docs/plan/lc4m-64/plan.md#T002
- residuals: ОСТ-2-4 · MAJOR · лимит владельца · этап 2, круг 3 · an expression change re-checks the kept `where` / `with` in the new context, and a `null` for a field that applied before is accepted in the same patch (US-2, INV-3, SC-002) → носитель: критика плана
- broader context, open as needed: plan.md «Key design decisions» (check scopes, `rank same` rows)

ждёт: `T001` «Public part types, input shape checks and addressing of items, targets and lists»
блокирует: `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc», `T004` «Condition tree edit planner», `T005` «with property patch planner», `test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-checks.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-where.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-with.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items` «Тесты: tests/mutator/view-rule-items.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets` «Тесты: tests/mutator/view-rule-targets.test.ts · волна G-targets»

### 3. `T003` «Minimal list edits for item and target lists» · task · P0

#### Контекст
This foundation task builds one minimal list-edit planner for predicate item lists (`Expressions`) and target lists (`FqnExpressions`). The item writes (T006) and the target writes (T008) use it, and the condition edits (T004) use its line-comment boundary helper. It closes the list-edit rule of US-1 and US-5, the list side of SC-001 and SC-005, and ОСТ-2-1.

- the changed part is the item itself and the one comma that separates it from its neighbour: the comma after it, or, for the last item, the comma before it;
- a comment belongs to the item it precedes on the same or following lines, and a comment between an item and the comma after it belongs to that item; removing an item takes its own comments and keeps the comments of every other item, including a comment written between the removed item and the next one when it precedes that next item;
- an authored trailing comma after the last item stays a trailing comma: removing the last item keeps it after the new last item, adding at the end writes the new item before it, and replacing the last item keeps it;
- an authored empty position (two commas with nothing between them, which the read skips) is not an item and is kept as written; a write whose changed part is next to it takes only its own item and its own separating comma, so the empty position stays where it was, and replacing an expression never touches a comma. The one exception is the list boundary: removing the first or the last item also takes the empty positions between it and the next remaining item, because LikeC4 requires a first item and the remaining commas would otherwise become a leading comma or a trailing comma that was not written as one (`style a,, b` without `a` is `style b`, without `b` is `style a`); an authored trailing comma after the removed last item still stays;
- no write creates a new leading, doubled or empty-position comma, and no write introduces a trailing comma where none was written.

> - An authored empty position (`style a,, b, c { }`): replacing or removing `c` leaves `a,, b` as written; removing `b` takes `b` and its own comma and leaves the empty position between `a` and what follows.
> - A rule with an authored trailing comma (`include a, b,`): removing `b` leaves `include a,`; adding at the end writes before the trailing comma.

**Line-comment boundary (one definition for list edits and condition edits; plan.md «Key design decisions»).** A cut or an insertion point that would fall at the end of a kept `//` comment moves past that comment's line break and indentation, to the start of the next token: the line break that ends a kept `//` comment is never removed, and nothing is written between a `//` and its line break. Block comments (`/* … */`) need no such shift. After planning, the candidate text is re-tokenized: the kept list items / operands, connectors, an authored trailing comma and the following rule body must appear as tokens in their order; a mismatch throws a plain internal `Error` and nothing is written. Control shapes: `style a // to a` + newline + `,, b, { }` without `b` keeps the trailing comma and the body as tokens; adding `c` to `style a // to a` + newline + `, { }` writes `c` as a token, not inside the comment.

#### Сделать
- src/mutator/list-edits.ts: `listLayout(listNode, fullText)`. It walks the prev-linked `Expressions` / `FqnExpressions` CST. The released `listValues` in `src/query/view-index.ts` shows the shape: an empty position is a list node without `value`. It returns, in source order:
  - the items, each with its expression range;
  - the separating commas, the empty positions and the authored trailing comma;
  - the comment ranges, each marked as a line (`//`) or block comment (`commentRanges` from `src/parser/grammar.ts`).
- src/mutator/list-edits.ts: ownership spans per item.
  - `ownStart(i)` is the start of the first comment after the preceding comma (for item 0, after the rule keyword or the target head), else the item start.
  - `ownEnd(i)` is the end of the last comment before the comma after the item, else the item end.
  - A comment after the last item that no comma follows belongs to no item and is always kept.
- src/mutator/list-edits.ts: `boundaryAfter(offset)`, the line-comment boundary of the block above, exported for T004.
- src/mutator/list-edits.ts: `removeListItemEdit(layout, i)`.
  - First item: cut `[ownStart(0), ownStart(next remaining))`. This takes the boundary empty positions.
  - Last item: cut `[boundaryAfter(ownEnd(previous remaining)), ownEnd(last))`. This takes the boundary empty positions and keeps an authored trailing comma.
  - Middle item: cut `[ownStart(i), end of its own following comma + the whitespace up to the next token)`. This keeps an adjacent empty position.
  - The caller rejects the removal of the only item.
- src/mutator/list-edits.ts: `addListItemEdit(layout, text, before?)`.
  - At the end: insert `, ` + text at `boundaryAfter(ownEnd(last))`, before an authored trailing comma.
  - Before item `j`: insert `text + ',' + separator` at `ownStart(j)`, exactly one comma. The separator copies the whitespace after the comma that precedes the anchor item. When there is no such comma (`j = 0`) or the copied whitespace is empty, the separator is one space, so the insert is `text + ', '`: `include a` before `a` gives `include x, a`, never `x,, a`.
- src/mutator/list-edits.ts: `replaceListItemEdit(layout, i, text)`. It replaces only the item's expression CST range and never touches a comma.
- src/mutator/list-edits.ts: the re-tokenize post-condition of the block above runs after every planned edit.
- Gate (class): every list shape follows the rule above and creates no new leading, doubled, empty-position or trailing comma. The shapes are:
  - one line and multi-line lists;
  - block and `//` comments before, after and between items, including a kept `//` comment right before a cut;
  - an authored trailing comma;
  - empty positions at either boundary and inside.

  `npm run build` and `npm run lint` are green.

#### Acceptance
- сборка зелёная, поставляемый путь существует; числовой таблицы, `## Прогон` и метки `tests` нет. Поставляемые пути: `src/mutator/list-edits.ts`.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not reuse or change `listItemEdits` in `src/mutator/cascade-ops.ts`. The released cascade cut stays as released.
- The planner returns `TextEdit`s only. It does no address resolution, no checks and no file writes.
- Do not change the behaviour, inputs, outputs or error fields of released operations, except the three INV-6 changes owned by T010 (group title with line breaks, `moveViewRule` keeping multiline literals) and T011 (`autoLayout` patch kind of `updateViewRule`).
- Do not change the read projection (`src/query/view-query.ts`, `src/query/likec4-text.ts`) or the released cascade cut (`listItemEdits` in `src/mutator/cascade-ops.ts`).
- Do not run tests in the agent container: unit and mutation runs go through Progon on the test VMs (command — from the project's `## Тестирование` section). `npm run build` and `npm run lint` are run locally and must pass.
- The commit title starts with the Skein id of this task.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Public part types, input shape checks and addressing of items, targets and lists»
- блокирует: `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc», `T004` «Condition tree edit planner», `test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-where.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items` «Тесты: tests/mutator/view-rule-items.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets` «Тесты: tests/mutator/view-rule-targets.test.ts · волна G-targets»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-foundation` «Foundation: part types, addressing, located checks, list edits» · задача 3 из 3

#### Источники
- requirements: docs/plan/lc4m-64/spec.md (US-1, US-5, Edge cases, FOR-PLAN backlog)
- plan: docs/plan/lc4m-64/plan.md#T003
- residuals: ОСТ-2-1 · BLOCKER · лимит владельца · этап 2, круг 3 · authored empty positions at a list boundary: removing the first or the last item takes the empty positions up to the next remaining item (US-1, SC-001, SC-005) → носитель: критика плана
- broader context, open as needed: plan.md «Key design decisions» (list-edit and line-comment rows)

ждёт: `T001` «Public part types, input shape checks and addressing of items, targets and lists»
блокирует: `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc», `T004` «Condition tree edit planner», `test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-where.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items` «Тесты: tests/mutator/view-rule-items.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets` «Тесты: tests/mutator/view-rule-targets.test.ts · волна G-targets»

## Группа `G-items` «Predicate item writes» · поток likec4-mutator

Обоснование: One mechanism, the item write: where and with planners feed the single item update composition; transport follows the SDK.

### 1. `T004` «Condition tree edit planner» · feature · P2

#### Контекст
This task builds the condition-edit planner of an item. It covers the whole `where` and addressed node edits on the read's flattened tree, with connectors taken from written chains, minimal token edits and a re-read post-condition. `updateViewRuleItem` (T006) uses it. It depends explicitly on `isExactlyOne` (T002) and on the line-comment boundary helper `boundaryAfter` (T003). It closes US-3, SC-003 and ОСТ-2-5. Batch id: lc4m-15.66.

> - set the item's whole `where` (adding it when absent, replacing it when present) from the text of one condition, or remove it (`null`) with its keyword;
> - edit one node of the condition tree as the read reports it, addressed by a path: `[]` is the root, each further index selects an operand in source order of an `and` / `or` list or the only operand (`0`) of a `not`.

> - **replace** the node with the text of one condition;
> - **remove** an operand of an `and` / `or` list together with exactly one adjacent connector; when one operand remains, it stands alone and keeps any parentheses it was written with;
> - **add** an operand with `and` or `or` next to an addressed node (before or after it): when the addressed node is an operand of a list with the same operator it joins that list; otherwise the node and the new operand form a new two-operand group with that operator;
> - **patch a leaf**: its `operator` (`=`, `!=`, `is`, `is not`) and its `value` (a tag or kind name, or a metadata value: a string or a boolean); for a metadata leaf `value: null` removes the comparison and leaves the key test.

> - a replacement or added operand whose own top-level operator equals its parent list's operator joins that list in the read (replacing `b` in `a and b and c` with `x and y` reads as `and: [a, x, y, c]`); the path of later operands shifts accordingly;
> - `not` negates the whole condition that follows it in the grammar, so a `not` that gets a following sibling, an `or` that becomes an operand of an `and`, and a replacement text whose top-level operator binds looser than its new place are written in parentheses; no other parentheses are added;
> - a comment between an operand and the connector that goes with it belongs to that operand; removing an operand removes it and one connector of the innermost written group that holds it: the connector after it, or, when it is the last operand of that group, the connector before it — never a connector outside the written parentheses, even where the read's flattened list continues past them (`(metadata.a and metadata.b) and metadata.c` without `b` is `(metadata.a) and metadata.c`); comments belong to the operand they precede, as in US-1, so a comment before a surviving operand stays; a sole survivor keeps the parentheses written around it and around the group, and an operand inside written parentheses that gains a neighbour is written inside them.

> Existing parentheses, operator spellings and every unrelated token are kept. Removing the root or the only operand of a `not` is rejected on `patch.where.at` and changes nothing: the whole condition is removed with `where: null`, and a `not` is removed or replaced through its own path.

> - a leaf with a comparison: `operator` alone, `value` alone or both replace those parts; a value-only patch keeps the operator as written, including an authored `==` or `!==`; a written operator is spelled `=`, `!=`, `is` or `is not`;
> - a metadata leaf: `value: null` removes the comparison and keeps the key test, and `operator` in the same patch is then rejected on `patch.where.operator`; a key-only leaf takes a comparison only with both `operator` and `value`, and either alone is rejected on the missing field;
> - a tag or kind leaf has no form without a comparison: `value: null` or `operator: null` is rejected on that field;
> - a leaf patch with neither `operator` nor `value` is rejected on `patch.where`.

> - Adding `and c` after the operand `not a` writes `(not a) and c`, so that `c` is not negated; `not a and c` reads as `not (a and c)`.
> - `(a and b) and c` reads as `and: [a, b, c]`; adding `or x` after `a` forms `or: [a, x]` in place of `a` and writes `((a or x) and b) and c`, which reads as `and: [or: [a, x], b, c]`.

**Line-comment boundary (one definition for list edits and condition edits; plan.md «Key design decisions»).** A cut or an insertion point that would fall at the end of a kept `//` comment moves past that comment's line break and indentation, to the start of the next token: the line break that ends a kept `//` comment is never removed, and nothing is written between a `//` and its line break. Block comments (`/* … */`) need no such shift. After planning, the candidate text is re-tokenized: the kept list items / operands, connectors, an authored trailing comma and the following rule body must appear as tokens in their order; a mismatch throws a plain internal `Error` and nothing is written. Control shapes: `style a // to a` + newline + `,, b, { }` without `b` keeps the trailing comma and the body as tokens; adding `c` to `style a // to a` + newline + `, { }` writes `c` as a token, not inside the comment.

**Input shape checks (one definition, owned by T001 in `src/mutator/part-inputs.ts`; plan.md «Key design decisions»).** One set of functions decides the form of every new input and its field path, before any address or file is touched: part addresses `{ index, text? }` (`item`, `target`, `before`, `at`, the style within a group), `at` for global targets (`{}` for a global style, `{ index, text? }` for a style group; rejection fields as the released `blockStyleAddressAt`: a style-group `at` that is not an object → `at`, `{ text }` or `{}` without `index` → `at.index`, an `at.index` that is not an integer ≥ 0 → `at.index`, a non-string `text` → `at.text`, an unknown key → `at.<key>`; for a global style any key in `at` → `at`, since the only form is `{}`), the global `type` sets of the item ops (`predicateGroup`, `dynamicPredicateGroup`) and the target ops (`style`, `styleGroup`), the item `patch` (empty → `patch`), the `WherePatch` forms (recognised by their keys; a recognised form with a bad value is rejected on that value's field — `patch.where.at`, `.replace`, `.add`, `.operator`, `.position`, `.value`; an unrecognised shape on `patch.where`), and the `WithPatch` (empty → `patch.with`, unknown field → `patch.with.<field>`, non-object or empty `style` → `patch.with.style`, unknown style field → `patch.with.style.<field>`). Composite addresses are checked as one input, never by passing the whole object to a released check that rejects foreign keys (`ruleAddressAt` and `blockStyleAddressAt` reject unknown fields): `compositeAddressShape(value, field, outerKeys, partKey)` requires an object (else `field`), rejects a key outside `outerKeys` plus `partKey` on `field.<key>`, checks the outer projection (the object without `partKey`) with the released rules of its kind — a view rule address `{ index?, path?, text? }` (index or path required → `field.index`, `index` an integer ≥ 0, `path`, `text` a string), a shared-style or global-rule address `{ index, text? }`, a global-style `at` `{}` / style-group `at` as above — and then the nested part `{ index, text? }` on `field.<partKey>` (missing or non-integer or negative `index` → `field.<partKey>.index`, non-string `text` → `field.<partKey>.text`). It covers `address` with `item` (view and global item ops), `address` with `target` (view, `views`-block and global target ops), and the outer inputs `rule`, `style` and `at`. The `views`-block address `block` is a shape too: an object (else `block`), `file` a string (`block.file`), `index` an integer ≥ 0 (`block.index`). The SDK checks it here, before the released `viewsBlockAt`, so `block.index: -1` is rejected on `block.index` in the SDK, the CLI and the batch, even in a read-only file; a well-formed index out of range in a read-only file is rejected on `block.file` by `viewsBlockAt`, which checks the file first. They run before the container selection and before the editable check (INV-7: the input form comes first, as the released `apply` preflight), so a malformed input is rejected on its own field even in a non-editable file. The SDK methods call them first; `validateMutation` calls the same functions through `formChecks`, so the batch reports `mutations[i].<same path>` and the CLI the same path. `--address.<field>` in an error is the CLI's rejection-text form of a nested field (`rejectionText` in `src/cli/encoding.ts`); the CLI flags are the JSON-valued `--address`, `--rule`, `--at`, `--before`, `--patch`, `--block`, `--style`.

#### Сделать
- src/mutator/where-edits.ts: `conditionIndex(itemNode, fullText)`.
  - It walks the item's `where` AST as `PredicateReader.condition` in `src/query/view-query.ts` flattens it. Same-operator `WhereBinaryExpression` children join the parent list; `not` has operand `0`.
  - For every flattened path it records:
    - the AST node;
    - its written parentheses, taken from CST tokens because parentheses create no AST node;
    - its **written chain**: the maximal run of `WhereBinaryExpression` nodes with the same operator that contains the operand as a direct operand and does not cross written parentheses;
    - the chain's connectors, in source order, with the comment ranges between each operand and each connector.
  - A chain is bounded by its operator as well as by parentheses. In `metadata.a or metadata.b and metadata.c` the operand `metadata.b` (path `[1, 0]`) belongs to the `and` chain, not to the `or` chain. In `(a and b) and c` the operand `b` belongs to the parenthesised `and` chain.
- src/mutator/where-edits.ts: `planWherePatch(item, patch, contexts)` returns `{ edits, expectedTree, writtenRanges }`. The patch has already passed the T001 shape checks.
  - Whole condition: a string sets ` where <text>` after the expression or replaces the condition range; `null` removes ` where …`.
  - `replace`: replaces the node's range.
  - `remove`: removes the operand together with one connector of its written chain.
    - If the operand is not the chain's last, the cut is `[operand start, end of the connector after it + whitespace up to the next token)`. It takes the comments between the operand and that connector.
    - If the operand is the chain's last, the cut is `[boundaryAfter(end of the previous operand), operand end)`. It takes the connector before the operand and the comments next to that connector. In `(metadata.a /* to b */ and metadata.b) and metadata.c`, removing `metadata.b` leaves `(metadata.a) and metadata.c`.
    - A comment that precedes a surviving operand stays.
  - `add`: joins a same-operator written chain, written inside its parentheses, or wraps the node and the new operand as a two-operand group.
  - Leaf patch: replaces the operator and value tokens. For metadata, `value: null` removes `EqOperator value`. A boolean is written bare, a string through the released quoting, and a tag through `formatTag`.
  - Parentheses are added only in the three excerpt cases.
  - `expectedTree` is computed on the `ViewWhereCondition` projection (`src/query/types.ts`).
- src/mutator/where-edits.ts: post-conditions. After the edit:
  - the candidate is re-tokenized per the line-comment block;
  - the candidate item text is re-parsed with `isExactlyOne` (T002) on an item probe of the item's place, which returns the parsed item node, and read with the exported `globalScopeReader(resolver).item(node)` (`src/query/view-query.ts`); its `where` is compared with `expectedTree`. `PredicateReader` itself is not exported; its `condition` read uses neither the view nor the resolver, so the global-scope reader gives the same `ViewWhereCondition` as the view reader. `contexts` carries the resolver.

  A mismatch throws a plain `Error` (an internal defect), never `InvalidWriteError`.
- src/mutator/where-edits.ts: tree-dependent rejections. Shape errors, such as a bad `position` or `operator`, are rejected by T001 before this planner runs.
  - Unknown path, root, or the only operand of a `not` for remove → `patch.where.at`.
  - A non-leaf node for a leaf patch → `patch.where.at`.
  - Text that is not exactly one condition → `patch.where`, `patch.where.replace` or `patch.where.add`. This uses `isExactlyOne` (T002) with a probe built from the final expression.
  - Invalid leaf combinations → the field named in the excerpt.
- Gate (class): each case below reads back as the expected flattened tree, adds parentheses only where the excerpt requires them, and keeps every unrelated token byte for byte. `npm run build` and `npm run lint` are green.
  - the first and last operand of nested chains, with and without written parentheses;
  - mixed precedence (`a or b and c`);
  - block and `//` comments next to the removed connector, and before a surviving operand;
  - `not`;
  - leaf combinations.

#### Acceptance
- сборка зелёная + смоук (беглая самопроверка).
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not change the read projection or `whereOperator`. An authored `==` / `!==` reads as it does today.
- Declared-name checks of written leaves are not done here. T006 checks the final item through `checkRuleItemAt` (T002) using `writtenRanges`.
- Do not move nodes between parents (out of scope).
- Do not change the behaviour, inputs, outputs or error fields of released operations, except the three INV-6 changes owned by T010 (group title with line breaks, `moveViewRule` keeping multiline literals) and T011 (`autoLayout` patch kind of `updateViewRule`).
- Do not change the read projection (`src/query/view-query.ts`, `src/query/likec4-text.ts`) or the released cascade cut (`listItemEdits` in `src/mutator/cascade-ops.ts`).
- Do not run tests in the agent container: unit and mutation runs go through Progon on the test VMs (command — from the project's `## Тестирование` section). `npm run build` and `npm run lint` are run locally and must pass.
- The commit title starts with the Skein id of this task.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Public part types, input shape checks and addressing of items, targets and lists», `T002` «Scope-aware rule-part checks and per-value parent chains», `T003` «Minimal list edits for item and target lists»
- блокирует: `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-checks.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-where.test.ts · волна G-items»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-items` «Predicate item writes» · задача 1 из 10

#### Источники
- requirements: docs/plan/lc4m-64/spec.md (US-3, Edge cases, Contract «`where` part of an item patch»)
- plan: docs/plan/lc4m-64/plan.md#T004
- residuals: ОСТ-2-5 · MAJOR · лимит владельца · этап 2, круг 3 · removing a condition operand takes a connector of its innermost written group, with the comment between them (US-3, SC-003) → носитель: критика плана
- broader context (open when needed): plan.md «Key design decisions» (condition chains row)

ждёт: `T001` «Public part types, input shape checks and addressing of items, targets and lists», `T002` «Scope-aware rule-part checks and per-value parent chains», `T003` «Minimal list edits for item and target lists»
блокирует: `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-checks.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-where.test.ts · волна G-items»

### 2. `T005` «with property patch planner» · feature · P2

#### Контекст
This task builds the `with` property patch planner of an item. It patches field by field with minimal token edits, and it plans in two contexts, the old class and the final class. `updateViewRuleItem` (T006) uses it. It closes US-4 and SC-004, and the `with` side of ОСТ-2-4. Batch id: lc4m-15.68.

**Item contexts and check scopes (one definition, owned by T002; plan.md «Key design decisions»).**
- Two contexts per item update: the old class (element or relation expression, before the write) and the final class (after the patch's `expression`). A `null` in `patch.with` / `patch.where` is resolved against the old layout and accepted when the field applied to the item before the write. Every written value is checked against the final class. Kept parts are re-checked against the final class only when the expression changes (failures → `patch.expression`).
- Every collected failure has a scope, not only a range:
  - local — a value, a reference or a declared name inside one written range: reported on that range's field (`item`, `patch.expression`, `patch.where.*`, `patch.with.<field>`, `patch.with.style.<field>`); ignored when it lies only in an untouched range and the expression is kept;
  - wrapper — `with` not allowed at the place or on that expression form (`exclude`, deployment view, wildcard / `element.kind` / `element.tag` in a dynamic view or dynamic predicate group, `element.kind` / `element.tag` anywhere): fires for every write that puts a non-null value into `with` (on `patch.with`, or on `item` for an add), and for an expression change that keeps a `with` (on `patch.expression`); a `null`-only `with` patch writes no value and does not fire it;
  - duplicate `icon` — fires when a write puts an `icon` twice into one `with` body: a full item add (or replace) whose `with` holds two icons is rejected on `item` (as the released `addViewRule` rejects `app.api with { icon tech:react icon https://example.com/b.svg }`, `tests/mutator/view-rules-write.test.ts`); a patch that writes `style.icon` is checked on `patch.with.style.icon`, and writing it replaces every authored `icon` of that body, so the patch clears an authored duplicate; a patch of another field leaves an authored duplicate as it is;
  - item form — a relation predicate where none is allowed: on `item` / `patch.expression`.

> Given an addressed item, the caller can patch its `with { }` properties field by field. The patch has the shape of the read's `with` properties: `title`, `description`, `technology`, `notes`, `notation`, `navigateTo` (a view id; a dynamic view for a relation item), `style` (merged per field: for an element item `color`, `shape`, `border`, `opacity`, `icon`, `iconColor`, `iconSize`, `iconPosition`, `multiple`, `size`, `padding`, `textSize` and `sizing`, as the read reports them; for a relation item `color`, `line`, `head`, `tail`) and, for a relation item only, `multiple`. Text fields take `TextInput`.

> A value replaces the field: the effective (last) assignment is rewritten in place, keeping its key and form where the new value allows it, or a new property is added when the field is absent. Text values follow the released `TextInput` contract: a plain string that the authored literal form cannot hold (a line break in a single-line form) is written in the form the released writes use for that string; `{ md }` writes Markdown; `{ txt }` with a line break is rejected, as released. `null` removes every assignment of the field, so that no earlier one becomes effective. For an element item `summary` is a spelling of `description`, as the read treats it: `description` rewrites the last of the `description` / `summary` assignments under its key, and `null` removes both keys. Removing the last property removes the whole ` with { … }` (keyword and braces). A non-null value on an item without `with` creates the wrapper with that property; `null` for a field that is absent changes nothing and never creates a wrapper. An empty `style` object is rejected on `patch.with.style`. A value LikeC4 drops on read is rejected on its field, so that the patched value is the one read back: an empty element `notation`. An empty plain `description`, `notes` or `title` is a value the read reports and is written; an empty or blank `{ md }` is written for `description` and `notes`, which read it as `{ md: '' }`, and rejected on its field for `title`, `technology` and `notation`, whose read falls back to the plain text and would show an earlier value; with `summary` and `description` both written, the last of them decides, empty or not. A field that does not apply to the item (a relation-only field on an element item and the reverse, an element style field on a relation item and the reverse) is rejected on its field path. An `icon`, which LikeC4 accepts once per body, is the exception to "rewrite the last": a value for `style.icon` leaves exactly one `icon` assignment, the written one; a patch of other fields leaves an authored duplicate `icon` as it is (US-2: untouched parts are not re-judged). The released restrictions on `with` at a place (US-2) reject the write.

> **Acceptance.** The item reads back with the patched properties, compared with the released read projection (a long size name such as `small` reads as its short token `sm`); unpatched properties, their order, separators, comments and the item's expression and `where` keep their source text. A `navigateTo` is checked as the released writes check it (a declared view of the right type). Every value is checked as in a new rule.

> | `with` part of an item patch | An object of the fields of US-4, each `value \| null`; `style` an object of style fields, each `value \| null`. An empty object is rejected on `patch.with`. |

#### Сделать
- src/mutator/with-edits.ts: `withLayout(itemNode)` collects the `CustomElementProperties` / `CustomRelationProperties` properties of the item: per field, every assignment in source order (`summary` and `description` are one field for an element item), with its key token, value range and separators, plus the wrapper range from the end of the subject (the expression or `where`) to the closing brace.
- src/mutator/with-edits.ts: `planWithPatch(item, patch, { oldClass, finalClass }, ctx)` returns `{ edits, writtenRanges }`. The patch has already passed the T001 shape checks.
  - A `null` is addressed in the old layout and checked against the old class. It is accepted when the field applied to the item before the write. Example: `line: null` on `a -> b with { line dashed }` in the same patch that turns the expression into `a`.
  - A written value is rendered, and checked for applicability, against the final class. Example: an element-only field written in the same patch.
  - A value rewrites the value of the last assignment, keeping its key. Text goes through `formatTextValue` (`src/mutator/text-values.ts`) with the released rule names (`ElementStringProperty` / `RelationStringProperty` / `NotesProperty` / `NotationProperty`), the file's indent and line ending, and `existingLiteral`. Style values are rendered by `elementStyleEntries` / `relationshipStyleEntries` (`src/mutator/codegen.ts`). `navigateTo` is written as a view id.
  - An absent field is appended as a new property before the closing brace.
  - `null` removes every assignment with `removalEditsForRanges` (`src/mutator/cst-helpers.ts`), keeping line comments.
  - `style.icon` removes every other `icon`.
  - Removing the last property removes the whole ` with { … }` as `planNavigateToCascade` (`src/mutator/cascade-ops.ts`) does.
  - A non-null value on an item without `with` creates ` with { <prop> }` after the subject, inline, or as a multi-line body when the rendered value is multi-line.
  - `null` for an absent field produces no edit.
- src/mutator/with-edits.ts: rejections on the field path:
  - a written value of a field that does not apply to the final class → `patch.with.<field>` / `patch.with.style.<field>`;
  - a `null` for a field that applied to neither class → `patch.with.<field>` / `patch.with.style.<field>`;
  - empty `patch.with` and empty `style` are T001 shape errors (`blocks/input-shapes.md`);
  - an empty element `notation`, and an empty or blank `{ md }` for `title`, `technology` or `notation` → that field;
  - `{ txt }` with a line break → as released by `readTextInput`.
- Gate (class): every element and relation field and style field can be set, replaced and removed and reads back through the released projection, including duplicates, the `summary` spelling and `icon`. Unpatched properties, their order, separators and comments are byte-identical. The relation → element and element → relation transitions accept, in one patch, the removal of an old-class field and the write of a new-class field. `npm run build` and `npm run lint` are green.

#### Acceptance
- сборка зелёная + смоук (беглая самопроверка).
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Declared-name and value checks (colors, icons, `navigateTo` view type, US-2 place restrictions) are not re-implemented here: T006 checks the final item through `checkRuleItemAt` (T002) using `writtenRanges`.
- Do not change the read of `with` properties.
- Do not change the behaviour, inputs, outputs or error fields of released operations, except the three INV-6 changes owned by T010 (group title with line breaks, `moveViewRule` keeping multiline literals) and T011 (`autoLayout` patch kind of `updateViewRule`).
- Do not change the read projection (`src/query/view-query.ts`, `src/query/likec4-text.ts`) or the released cascade cut (`listItemEdits` in `src/mutator/cascade-ops.ts`).
- Do not run tests in the agent container: unit and mutation runs go through Progon on the test VMs (command — from the project's `## Тестирование` section). `npm run build` and `npm run lint` are run locally and must pass.
- The commit title starts with the Skein id of this task.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Public part types, input shape checks and addressing of items, targets and lists», `T002` «Scope-aware rule-part checks and per-value parent chains»
- блокирует: `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-checks.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-with.test.ts · волна G-items»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-items` «Predicate item writes» · задача 2 из 10

#### Источники
- requirements: docs/plan/lc4m-64/spec.md (US-4, Contract «`with` part of an item patch»)
- plan: docs/plan/lc4m-64/plan.md#T005
- residuals: ОСТ-2-4 · MAJOR · лимит владельца · этап 2, круг 3 · an expression change re-checks the kept `where` / `with` in the new context, and a `null` for a field that applied before is accepted in the same patch (US-2, INV-3, SC-002) → носитель: критика плана
- broader context — open as needed: plan.md «Key design decisions» (with row)

ждёт: `T001` «Public part types, input shape checks and addressing of items, targets and lists», `T002` «Scope-aware rule-part checks and per-value parent chains»
блокирует: `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-checks.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-with.test.ts · волна G-items»

### 3. `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc» · feature · P1

#### Контекст
This task adds the item writes for views and global predicate groups: the SDK methods with their JSDoc and, in the same commit, their `apply` operations and CLI commands (generated from `MUTATION_FIELDS`), because the build requires every public method to be an operation. They compose the expression, `where` (T004) and `with` (T005) parts of one item, check the final item at its place (T002), and apply minimal list edits (T003) through the released write path. Closes US-1, US-2, SC-001, SC-002, ОСТ-2-4 and ОСТ-2-8 (item side). Batch ids lc4m-15.65, lc4m-15.66, lc4m-15.68.

> Given an authored predicate rule in one of the containers listed in Scope, the caller can:
> - add one item, given as the text of one predicate item (an element or relation expression with an optional `where` and optional `with`), at the end of the rule or before an addressed item;
> - replace the expression of an addressed item, keeping its `where` and `with` unless the same patch changes them;
> - remove an addressed item.

> - Item writes (add, update, remove one item) for every authored predicate rule, in every container that holds one: an element view's `include` / `exclude` at the top level and inside groups at any depth; a dynamic view's top-level `include`; a deployment view's top-level `include` / `exclude`; a `predicateGroup`'s `include` / `exclude`; a `dynamicPredicateGroup`'s `include`. (US-1, US-2)

> **Acceptance.** The new item is checked exactly as an item of a new rule of that kind at that place (references in the view's scope or the global scope, declared kinds, tags and colors, typed `navigateTo`, and the silent drops the released writes reject for one item at that place are rejected; an `element.kind` / `element.tag` item in a deployment view stays accepted, as in US-2). After the write the rule reads back with the requested item list. Every other item keeps its source text byte for byte. List edits follow one rule for item and target lists alike (US-5):

> Removing the last item of a rule is rejected on `address.item`; the rule is removed with the released rule remove. A rule of a kind without items (`style`, `group`, …) is rejected on `address` for an update or remove and on `rule` for an add.

> **Given** an item write at a place with restrictions, **then** the checks the released `addViewRule` applies to one item of a new rule at that place apply to the written item: no `with` in an `exclude`; no `with` and, outside a relation predicate of an `exclude`, no reference to a model element in a deployment view, and outside a relation predicate no reference into an instance (`prod.vm.i.api`) there; no relation predicate in a dynamic view or a dynamic predicate group, and no `with` there on a wildcard, `element.kind` or `element.tag`; no `with` on `element.kind` or `element.tag` anywhere; in a predicate group and a dynamic predicate group no reference to a deployment node, an instance or an element through an instance — the released global-scope checks, whether or not a view uses the group. Q3 keeps every one of these released checks. An `element.kind` / `element.tag` item in a deployment view is accepted as the released rule writes accept it. A rejection names the field of the write and changes nothing.

> | View items | `addViewRuleItem(id, rule, item, opts?)` with `opts.before` an item address `{ index, text? }` of that rule; `updateViewRuleItem(id, address, patch)`; `removeViewRuleItem(id, address)`. `id` selects a view as `updateViewRule` does, an unnamed view included; `rule` is a `ViewRuleAddress`; `address` is a `ViewRuleAddress` plus `item: { index, text? }`. `item` is the text of one predicate item. `patch` takes `expression` (text of one element or relation expression without `where` and `with`), `where` (US-3) and `with` (US-4); an empty patch is rejected on `patch`. |
> | Global items | `addGlobalRuleItem(type, name, rule, item, opts?)`, `updateGlobalRuleItem(type, name, address, patch)`, `removeGlobalRuleItem(type, name, address)` for `type` `predicateGroup` or `dynamicPredicateGroup`; `rule` and `address` are the released global rule address `{ index, text? }`, the latter plus `item`; `opts.before` as for view items. Another `type` is rejected on `type`. |

- **INV-1 · One addressed part, current state.** Each write changes exactly one addressed item, target, condition node, set of `with` fields or `autoLayout` rule. Every address — rule, item, target and condition path — is resolved against the state before that write: in a batch, the state after the earlier operations. A `text` guard checks the text at that index; it detects a changed text, not the identity of an item whose text is unchanged, and an index-only address takes whatever is at that index.
- **INV-2 · Minimal edit.** Source outside the changed part keeps its bytes: comments of other parts, separators (`,`, `;`, `:`), field order, operator spellings, existing parentheses, line endings and BOM. No-op writes change nothing.
- **INV-3 · Same checks as the released writes, on the written part.** Every written part passes the check the released add, replace and patch apply to that part at its place (US-2), and a list-wide check runs on the final list (US-5). Untouched parts are not re-judged, except the parts an expression change puts into a new context (US-2, «Context of an item's parts»). Checks run before any edit; a rejected write changes nothing.
- **INV-4 · Grammar shape.** The written result parses as the same construct at the same place: one item stays one item, one condition stays one condition reading as the expected tree, a rule never ends with an empty item or target list, an `autoLayout` rule keeps the grammar's order (direction, spacing, routing).

- **INV-7 · References stay managed.** What the new writes write is indistinguishable, for the released operations, from what the released rule writes write in the same place; those operations keep their released outcomes, role by role:
  - element, deployment node and instance references in items, relation predicates and targets: renames and moves rewrite them; removals reject them by default and, with `cascade: true`, remove the item or target — an emptied rule and an emptied `group` with it, as the released cascade does — subject to the released protection of a view's last content and the rejection of a cascade that would empty a global definition;
  - `navigateTo` in a `with`: `renameView` rewrites it, `moveView` keeps it, `removeView` rejects or, with `cascade`, removes the property and an emptied `with { }`;
  - element kinds (in `element.kind`, in the `kind` leaf of an element predicate and in `source.kind` / `target.kind` leaves) and deployment node kinds (in those leaves only; a deployment-node-only kind in `element.kind` stays rejected, as released; a `renameKind` to or from a name that is both an element and a deployment node kind used in those shared leaves keeps its released rejection), relationship kinds (in `-[k]->` and `.k` connectors and in relation `kind` leaves), tags in `element.tag` and in conditions: `renameKind` / `renameTag` rewrite them; `removeKind` / `removeTag` reject while they are used, without a cascade;
  - custom colors in a `with` style (`color`, `iconColor`): removing a used color is rejected; there is no color rename, and this feature adds none;
  - a library icon in a `with` style `icon`: it is indexed as a use like an authored one, and `removeLibraryIcon` keeps its released outcome for that use;
  - every write that changes what a reference resolves to keeps the released re-resolution guard, in bound workspaces across every project's interpretation of a shared file;
  - a new write whose rule, group or block sits in a file outside the selected project's editable files is rejected as the released writes reject it, on a field fixed per operation — for the new view and global operations `rule` for an add in a view, `name` for an add in a global definition and `address` for an update or remove, checked once the view or the global definition is selected and before any other address, guard or value check (the form of the input — the shape checks the released `apply` runs on the whole file before it reads any source — still comes first, and a malformed input is rejected on its own field even in a non-editable file); for every write in a `views` block `block.file`, checked as the released `viewsBlockAt` checks it, before `block.index` — with the same path in the SDK, CLI and batch. The released operations keep their released fields and order.

**Non-editable file and check order (one definition; lead's decision on the owner's round limit, INV-7 after spec repair 2; plan.md «Key design decisions»).** Every new write runs its checks in this order:
1. input form — the T001 input shape checks (`blocks/input-shapes.md`), as the released `apply` preflight checks the whole file before it reads any source. A malformed input is rejected on its own field even in a non-editable file.
2. container selection;
3. the editable check of the container's file;
4. only then any other address, `text` guard, and value or meaning check.

Per operation family:
- view writes: after `selectWrittenView(id)`, `requireEditable(view file, field)` with `rule` for an add and `address` for an update or remove; then `ruleAt`, the item / target / `before` addresses and their guards;
- global writes: after `globalDefinitionAt(type, name)` (type and duplicate-name checks), `requireEditable(definition file, field)` with `name` for an add and `address` for an update or remove; then the rule / style / target addresses;
- `views`-block writes: the shape of `block` (`file` a string, `index` an integer ≥ 0) is part of step 1, so `block.index: -1` is rejected on `block.index` even in a read-only file; then the released `viewsBlockAt(views, editableFiles, block)`, which rejects a non-editable file on `block.file` before the range of `block.index` (a well-formed index out of range in a read-only file → `block.file`) and before the style, target and value checks.

The released operations keep their released fields and order. In a read-only file, a well-formed input with a stale `text` guard or a bad value is therefore rejected on the container field, never on the guard. A malformed input is rejected on its shape field. The SDK, CLI and batch report the same path.

**Item contexts and check scopes (one definition, owned by T002; plan.md «Key design decisions»).**
- Two contexts per item update: the old class (element or relation expression, before the write) and the final class (after the patch's `expression`). A `null` in `patch.with` / `patch.where` is resolved against the old layout and accepted when the field applied to the item before the write. Every written value is checked against the final class. Kept parts are re-checked against the final class only when the expression changes (failures → `patch.expression`).
- Every collected failure has a scope, not only a range:
  - local — a value, a reference or a declared name inside one written range: reported on that range's field (`item`, `patch.expression`, `patch.where.*`, `patch.with.<field>`, `patch.with.style.<field>`); ignored when it lies only in an untouched range and the expression is kept;
  - wrapper — `with` not allowed at the place or on that expression form (`exclude`, deployment view, wildcard / `element.kind` / `element.tag` in a dynamic view or dynamic predicate group, `element.kind` / `element.tag` anywhere): fires for every write that puts a non-null value into `with` (on `patch.with`, or on `item` for an add), and for an expression change that keeps a `with` (on `patch.expression`); a `null`-only `with` patch writes no value and does not fire it;
  - duplicate `icon` — fires when a write puts an `icon` twice into one `with` body: a full item add (or replace) whose `with` holds two icons is rejected on `item` (as the released `addViewRule` rejects `app.api with { icon tech:react icon https://example.com/b.svg }`, `tests/mutator/view-rules-write.test.ts`); a patch that writes `style.icon` is checked on `patch.with.style.icon`, and writing it replaces every authored `icon` of that body, so the patch clears an authored duplicate; a patch of another field leaves an authored duplicate as it is;
  - item form — a relation predicate where none is allowed: on `item` / `patch.expression`.

**Input shape checks (one definition, owned by T001 in `src/mutator/part-inputs.ts`; plan.md «Key design decisions»).** One set of functions decides the form of every new input and its field path, before any address or file is touched: part addresses `{ index, text? }` (`item`, `target`, `before`, `at`, the style within a group), `at` for global targets (`{}` for a global style, `{ index, text? }` for a style group; rejection fields as the released `blockStyleAddressAt`: a style-group `at` that is not an object → `at`, `{ text }` or `{}` without `index` → `at.index`, an `at.index` that is not an integer ≥ 0 → `at.index`, a non-string `text` → `at.text`, an unknown key → `at.<key>`; for a global style any key in `at` → `at`, since the only form is `{}`), the global `type` sets of the item ops (`predicateGroup`, `dynamicPredicateGroup`) and the target ops (`style`, `styleGroup`), the item `patch` (empty → `patch`), the `WherePatch` forms (recognised by their keys; a recognised form with a bad value is rejected on that value's field — `patch.where.at`, `.replace`, `.add`, `.operator`, `.position`, `.value`; an unrecognised shape on `patch.where`), and the `WithPatch` (empty → `patch.with`, unknown field → `patch.with.<field>`, non-object or empty `style` → `patch.with.style`, unknown style field → `patch.with.style.<field>`). Composite addresses are checked as one input, never by passing the whole object to a released check that rejects foreign keys (`ruleAddressAt` and `blockStyleAddressAt` reject unknown fields): `compositeAddressShape(value, field, outerKeys, partKey)` requires an object (else `field`), rejects a key outside `outerKeys` plus `partKey` on `field.<key>`, checks the outer projection (the object without `partKey`) with the released rules of its kind — a view rule address `{ index?, path?, text? }` (index or path required → `field.index`, `index` an integer ≥ 0, `path`, `text` a string), a shared-style or global-rule address `{ index, text? }`, a global-style `at` `{}` / style-group `at` as above — and then the nested part `{ index, text? }` on `field.<partKey>` (missing or non-integer or negative `index` → `field.<partKey>.index`, non-string `text` → `field.<partKey>.text`). It covers `address` with `item` (view and global item ops), `address` with `target` (view, `views`-block and global target ops), and the outer inputs `rule`, `style` and `at`. The `views`-block address `block` is a shape too: an object (else `block`), `file` a string (`block.file`), `index` an integer ≥ 0 (`block.index`). The SDK checks it here, before the released `viewsBlockAt`, so `block.index: -1` is rejected on `block.index` in the SDK, the CLI and the batch, even in a read-only file; a well-formed index out of range in a read-only file is rejected on `block.file` by `viewsBlockAt`, which checks the file first. They run before the container selection and before the editable check (INV-7: the input form comes first, as the released `apply` preflight), so a malformed input is rejected on its own field even in a non-editable file. The SDK methods call them first; `validateMutation` calls the same functions through `formChecks`, so the batch reports `mutations[i].<same path>` and the CLI the same path. `--address.<field>` in an error is the CLI's rejection-text form of a nested field (`rejectionText` in `src/cli/encoding.ts`); the CLI flags are the JSON-valued `--address`, `--rule`, `--at`, `--before`, `--patch`, `--block`, `--style`.

| CLI and `apply` | Each new operation is an `apply` op with the same fields and options, and a CLI command named after it in kebab-case, with JSON-valued object flags (`--address`, `--rule`, `--at`, `--before`, `--patch`, `--block`, `--style`) and the released `--address.<field>` style for nested fields, as the released operations. In an `apply` op every SDK argument is a field of the op under its SDK name (`at` included) and `opts.before` is the op's `before` field, as in the released batch. Batch errors carry the `mutations[i].` prefix on the same field path. A value inside a recognised shape is rejected on its own field (`patch.where.position`, `patch.where.operator`, `patch.where.value`, `patch.with.style`); only a shape that is none of the listed forms is rejected on `patch.where` or `patch.with`. |
| Errors | `InvalidWriteError` naming the field: `id` and its address fields as released; `rule.index`, `rule.path`, `rule.text`; `at`, `at.index`, `at.text`; `address.index`, `address.path`, `address.text`, `address.item` (removing the last item), `address.item.index`, `address.item.text`, `address.target` (removing the last target, `rank same` on an update or remove), `address.target.index`, `address.target.text`; `before.index`, `before.text`; `block.file`, `block.index`, `style.index`, `style.text`; `type`, `name`; `item`, `target`; `patch`, `patch.kind`, `patch.expression`, `patch.where`, `patch.where.at`, `patch.where.replace`, `patch.where.add`, `patch.where.position`, `patch.where.operator`, `patch.where.value`, `patch.with`, `patch.with.<field>`, `patch.with.style`, `patch.with.style.<field>`, `patch.direction`, `patch.rankSep`, `patch.nodeSep`, `patch.routing`; group titles keep the released `rule.title` and `patch.title`. A rule of the wrong kind for the operation, or a shared style that is a `global style` reference, is rejected on `address` for an update or remove and on `rule` / `style` for an add. A container in a file outside the editable files is rejected on the field and in the order INV-7 fixes: `rule` / `name` for an add and `address` for an update or remove, right after the view or global definition is selected; `block.file` before `block.index` for a `views` block. |

- **INV-5 · Transport parity and batch scope.** SDK, CLI and `apply` accept the same inputs, apply the same checks and report the same field paths. A rejection of any operation of an `apply` batch writes no file, as released; writing the output files after all operations succeeded keeps the released behaviour, including a failure of the file system part-way and a file changed by someone else between load and save, which this feature does not change.

#### Сделать
- src/mutator/mutator.ts: add the six public methods with the Contract signatures and JSDoc (`@returns { changedFiles }`, `@throws {InvalidWriteError}` with the fields). The JSDoc ships in this commit; the guides ship in T007. Add private helpers that the methods share: shapes, container, address, plan, check and write.
- Build constraint: `EVERY_METHOD_CLASSIFIED` in `src/cli/read-commands.ts` is a type check: `tsc --noEmit` in `npm run lint` rejects it (`npm run build` is `tsdown`) for a public `LikeC4Mutator` method that is not a `Mutation['op']`, a read command or in `NOT_READ`. A new `Mutation` member in turn needs its `runOperation` case (`assertNever`) and its `MUTATION_FIELDS` entry. Therefore the SDK methods and their `apply` / CLI operations ship in this one commit; do not add the methods to `NOT_READ`.
- src/mutations-file.ts: add the `Mutation` interfaces for `addViewRuleItem`, `updateViewRuleItem`, `removeViewRuleItem`, `addGlobalRuleItem`, `updateGlobalRuleItem` and `removeGlobalRuleItem`, and join them to the `Mutation` union. Add `MUTATION_FIELDS` entries whose fields are the SDK argument names: `id`, `rule`, `item`, `before`, `address`, `patch`, `type`, `name`.
- src/mutations-file.ts: add the `validateMutation` cases for the six item ops.
  - Call the T001 input shape checks (`src/mutator/part-inputs.ts`) through `formChecks` / `mutationFieldPath`: the same functions as the SDK, so a recognised `where` / `with` form with a bad child value is rejected on that child's field (`patch.where.position`, `patch.where.operator`, `patch.where.value`, `patch.with.style`, …) and batch errors carry `mutations[i].` on the same path.
  - Do not write a second decoding of `where` / `with` here.
  - Address forms: `rule` through `ruleAddressAt`; the composite `address` (rule or global-rule address plus `item`) through the T001 `compositeAddressShape`, not through `ruleAddressAt` / `blockStyleAddressAt` directly, since they reject the `item` key.
- src/operations/run-operation.ts: add one `runOperation` case per op. Each calls the T006 method, with the op's top-level `before` field mapped to `opts.before`.
- Output contract, as for the released operations without output lines (`src/operations/run-operation.ts`, `src/cli/operation-commands.ts`, `src/cli/program.ts`):
  - each new `runOperation` case returns `done(result)` with no lines, the cascade and address lines empty too;
  - the CLI command is not in `KEPT_COMMANDS`, so it prints `<op>: done` (the camelCase op name); with `--json` it prints `{"operation": "<op>", "result": { "changedFiles": [...] }}` (the SDK `ViewWriteResult`, `[]` for a no-op);
  - `apply` prints no line of its own for the op, only the closing `Applied <n> mutation(s) successfully`.
- src/mutator/mutator.ts: shapes. Call the T001 input shape checks first (block below), the composite `address` included, before `selectWrittenView` / `globalDefinitionAt`.
- src/mutator/mutator.ts: container and the non-editable check, in the order of the non-editable block above.
  - Views: call `selectWrittenView(id)`, then `requireEditable(view file, 'rule' | 'address')`.
  - Globals: call `globalDefinitionAt(type, name)` (released `type` and duplicate-`name` checks), then `requireEditable(definition file, 'name' | 'address')`.
  - Only after this check run `ruleAt` / `globalRuleAt`, `itemAt` (fields `before`, `address.item`) and their `text` guards.
  - A rule kind without items is rejected on `address` (update or remove) or `rule` (add).
- src/mutator/mutator.ts: plan.
  - Add and replace-expression use the T003 list edits.
  - Remove also uses T003. Removing the only item → `address.item`.
  - Update composes three parts into one set of non-overlapping edits on the item:
    - `patch.expression`, on the expression CST range only;
    - `patch.where`, through `planWherePatch` (T004);
    - `patch.with`, through `planWithPatch` (T005).
  - Both contexts are passed: the old class from the current expression, and the final class from `patch.expression` or the kept expression.
- src/mutator/mutator.ts: check.
  - Build the final item text and run `checkRuleItemAt` (T002) at the place, with the check scopes of the block above.
  - Views: the view body, a nested group included.
  - Global groups: the global scope `{ type: element | dynamic, scope: node }`, with the released global-scope checks and `dropsConsumingViews` (the `rejectDroppingGlobalPredicates` / `checkRule` path), whether or not a view uses the group.
  - A new item text that is not exactly one item → `item`; an expression text that is not exactly one expression → `patch.expression` (`isExactlyOne`, T002).
- src/mutator/mutator.ts: write.
  - Call `writeViewEdits(file, edits, removed, field)`.
  - `removed` holds only the replaced expression, the replaced or removed condition subtree, the removed `with` properties, or the removed item, so the released re-resolution guard covers every changed reference.
  - An unchanged source returns `changedFiles: []`.
  - The released rename, cascade, kind, tag, color and icon outcomes hold because the written text is the released form; no change in rename, cascade or index code.
- Gate (class):
  - identical inputs and field paths in the SDK, the CLI and `apply`, including:
    - a recognised `where` object with an error on a child field (for example `position: 'sideways'` → `patch.where.position`);
    - a recognised `with` object with an error on a child field;
    - an empty `with.style` → `patch.with.style` (the SC-005 / SC-004 case);
    - a top-level `before` in a batch;
    - a read-only container rejected on its INV-7 field;
    - a late batch rejection after earlier ops on several files, which writes nothing.
  - in each container of Scope, add, replace and remove read back as requested;
  - every US-2 place restriction rejects on its field and writes nothing;
  - a full item add whose `with` holds two icons (`app.api with { icon tech:react icon https://example.com/b.svg }`) is rejected on `item`; a `patch.with.style.icon` write clears an authored duplicate; a patch of another field keeps an authored duplicate unchanged;
  - a write next to an authored item that a new write would reject succeeds and leaves that item unchanged;
  - both expression transitions (relation → element, element → relation) succeed when the same patch removes an old-class `with` field and writes a new-class one; a kept part invalid in the new class is rejected on `patch.expression`;
  - a malformed input in a read-only file is rejected on its own shape field (input form first, as the released `apply` preflight), a malformed composite `address` (bad `item` part, unknown key) included;
  - a container in a read-only file is rejected on `rule` / `name` (add) or `address` (update or remove), right after the view or global definition is selected. This holds with correct and with stale nested addresses (`rule`, `item`, `before` with a wrong `text`), in the SDK, the CLI and batch;
  - INV-7 holds role by role for names written by item writes:
    - element and deployment references (cascade-emptied rule and `group`, last-content and global-definition protection);
    - `navigateTo`;
    - element kinds in `element.kind`, the element-predicate `kind` leaf and `source.kind` / `target.kind`;
    - deployment node kinds only in those leaves; a deployment-only kind in `element.kind` stays rejected as released;
    - `renameKind` to or from a name shared by both kind types and used in those leaves keeps its released rejection;
    - relationship kinds in both connector forms and in relation `kind` leaves;
    - tags;
    - custom colors and `iconColor`;
    - library icons in `icon`: removing the bound declaration is still rejected when a use would lose its binding;
    - bound workspaces: T006 uses the released `writeViewEdits` guard unchanged and adds no second-project fixture; the distinguishing rejection across two project contexts is the released R05 test (`tests/mutator/project-reference-stability.test.ts`), run in the wave regression.
  - `npm run build` and `npm run lint` are green;
  - the CLI prints `<op>: done` (and `{"operation","result":{"changedFiles"}}` with `--json`), `apply` prints only `Applied <n> mutation(s) successfully`.

#### Тесты
- строка 27 матрицы: INV-7, SC-008, ОСТ-2-8: ссылки в элементах, записанных item-записями. Контейнеры: вид, вложенная группа, `predicateGroup`, `dynamicPredicateGroup`, relation-предикаты, deployment-вид.<br>– Rename и move переписывают: `renameElement` / `moveElement`; `renameDeploymentNode` / `moveDeploymentNode` и `renameDeploymentInstance` / `moveDeploymentInstance` (в deployment-виде).<br>– `removeElement`, `removeDeploymentNode`, `removeDeploymentInstance` по умолчанию отвергают.<br>– С `cascade: true` удаляют элемент, опустевшее правило и опустевшую `group`.<br>– Защита последнего содержимого вида; каскад, опустошающий глобальное определение, отвергнут.<br>Литеральные тексты и `linkedCatalogueReferences` до и после. Краснеет, если записанный текст невидим индексу ссылок или каскад видит его иначе, чем выпущенный. Образец `tests/mutator/remove-element-references.test.ts`, `tests/mutator/global-references.test.ts`; не даёт: имена, записанные новыми записями. · unit · `tests/mutator/view-rule-item-references.test.ts` · new · волна
- строка 28 матрицы: INV-7, SC-008: `navigateTo` в `with`, записанном `addViewRuleItem`:<br>– `renameView` переписывает;<br>– `moveView` сохраняет;<br>– `removeView` отвергает;<br>– с `cascade` снимает свойство и опустевший `with { }`.<br>Краснеет, если записанная ссылка на вид не индексируется. Образец `tests/mutator/views-remove.test.ts`; не даёт: `navigateTo`, записанный элементом. · unit · `tests/mutator/view-rule-item-references.test.ts` · new · волна
- строка 29 матрицы: INV-7, ОСТ-3-10, SC-008: виды, теги, цвета, иконки, записанные `addViewRuleItem` и `updateViewRuleItem` (`patch.expression`, `where` строкой, `patch.with.style.icon`).<br>– Element kind в `element.kind`, в `kind`-листе и в `source.kind` / `target.kind`; deployment node kind только в листьях; relationship kind в `-[k]->`, `.k` и в relation `kind`-листе; теги в `element.tag` и в условиях. `renameKind` / `renameTag` переписывают, `removeKind` / `removeTag` отвергают.<br>– `renameKind` к имени и от имени, которое одновременно element kind и deployment node kind и использовано в общих листьях, — выпущенный отказ.<br>– Свой цвет в `color` и `iconColor`: `removeColor` отвергнут.<br>– Пользовательская иконка, записанная в `icon` (через add и отдельно через `patch.with.style.icon`): до удаления `listLibraryIconUses` показывает использование с разрешённой привязкой к пользовательскому объявлению. `removeLibraryIcon({ name })` отвергнут на `name`, `removeLibraryIcon({ address })` — на `address`. Объявление, использование и привязка после отказа прежние.<br>Краснеет, если какая-то роль не индексирована для записанного текста или иконка, записанная патчем, невидима индексу. Образец `tests/mutator/specification-rename-remove.test.ts`, `tests/mutator/project-library-icon-use.test.ts`; не даёт: записанное новыми записями. · unit · `tests/mutator/view-rule-item-references.test.ts` · new · волна
- строка 30 матрицы: INV-7, SC-008: охрана переразрешения при замене и снятии своей ссылки (`removed`). T006 использует выпущенную охрану `writeViewEdits` без изменений. Случаи: замена элемента со ссылкой (`a.x` → `b.y`, через `updateViewRuleItem` с `patch.expression` и через `updateGlobalRuleItem`) и удаление элемента `a.x` (`removeViewRuleItem`, `removeGlobalRuleItem`) приняты; литеральный результат; `expectLinksKept` с `editedBefore` для убранной ссылки и `insertedAfter` для записанной — все прочие ссылки прежние. Различающий отказ двух проектов с общим файлом (существующая ссылка разрешилась бы иначе только во втором контексте) закрывает выпущенный тест R05 `tests/mutator/project-reference-stability.test.ts:691` («checks the shared occurrence under both project contexts») в регрессе набора конца волны; новой отрицательной фикстуры на item-записи нет (rationale §8). Краснеет, если `removed` не передан в `writeViewEdits` (тогда допустимая замена или удаление отвергается на поле записи). Образец `tests/mutator/project-reference-stability.test.ts`; не даёт: item writes. · unit · `tests/mutator/view-rule-item-references.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No guides and no CHANGELOG entries here (T007).
- Do not move items between rules or reorder items (out of scope).
- Do not change `rename-ops.ts`, `cascade-ops.ts`, `icon-index.ts` or `kind-places.ts`: INV-7 holds because the written text is the released form; a needed change there is a finding to report, not to make silently.
- Do not change the behaviour, inputs, outputs or error fields of released operations, except the three INV-6 changes owned by T010 (group title with line breaks, `moveViewRule` keeping multiline literals) and T011 (`autoLayout` patch kind of `updateViewRule`).
- Do not change the read projection (`src/query/view-query.ts`, `src/query/likec4-text.ts`) or the released cascade cut (`listItemEdits` in `src/mutator/cascade-ops.ts`).
- Do not run tests in the agent container: unit and mutation runs go through Progon on the test VMs (command — from the project's `## Тестирование` section). `npm run build` and `npm run lint` are run locally and must pass.
- The commit title starts with the Skein id of this task.

#### Зависимости
- ждёт (закрываются раньше): `T002` «Scope-aware rule-part checks and per-value parent chains», `T003` «Minimal list edits for item and target lists», `T004` «Condition tree edit planner», `T005` «with property patch planner»
- блокирует: `T007` «Item write guides and CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-items` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-items», `test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items` «Тесты: tests/cli/cli-rule-items.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-checks.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-where.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-with.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items` «Тесты: tests/mutator/view-rule-items.test.ts · волна G-items»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-items` «Predicate item writes» · задача 3 из 10

#### Источники
- requirements: docs/plan/lc4m-64/spec.md (US-1, US-2, Scope, Contract and invariants)
- plan: docs/plan/lc4m-64/plan.md#T006
- residuals: ОСТ-2-4 · MAJOR · лимит владельца · этап 2, круг 3 · an expression change re-checks the kept `where` / `with` in the new context, and a `null` for a field that applied before is accepted in the same patch (US-2, INV-3, SC-002) → носитель: критика плана
- residuals: ОСТ-2-8 · MAJOR · лимит владельца · этап 2, круг 3 · managed references extended to deployment node kinds and library icons; the cascade removes an emptied `group`; the non-editable rejection names the container-selecting field (INV-7, SC-008) → носитель: критика плана
- broader context — open as needed: plan.md «Public contract», «Key design decisions» (non-editable field row)

ждёт: `T002` «Scope-aware rule-part checks and per-value parent chains», `T003` «Minimal list edits for item and target lists», `T004` «Condition tree edit planner», `T005` «with property patch planner»
блокирует: `T007` «Item write guides and CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-items` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-items», `test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items` «Тесты: tests/cli/cli-rule-items.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-checks.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-where.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-with.test.ts · волна G-items», `test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items` «Тесты: tests/mutator/view-rule-items.test.ts · волна G-items»

### 4. `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-items` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-items» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/cli/cli-operation-commands.test.ts` (репозиторий likec4-mutator): строки 31 матрицы docs/plan/lc4m-64/tests.md.

#### Сделать
- строка 31 матрицы: US-1…US-4 (транспорт), INV-5: транзитивная починка `tests/cli/cli-operation-commands.test.ts` после T006 (шесть новых команд).<br>**Стенд — существующий в файле, не меняется:** `runCommand` / `runApply` (`:364–380`, `buildProgram` над временным каталогом, `apply --in-place`), таблицы `CASES` / `REJECTIONS`. Меняются только данные. **Договор вывода** (внешнее ожидание, тела T006/T008) строка `<op>: done` (camelCase) команды без `--json` — существующий row 9 через запасное значение при опущенном `output` (`output` случая задаёт вывод операции в batch, а `apply` для этих операций строк не печатает, только `Applied <n> mutation(s) successfully`); `--json` проверяется существующим row 10 как `{"operation": "<op>", "result": {"changedFiles": [...]}}`.<br>Предмет — данные файла: `CASES` кормит проверки файлов команды (row 8 `:1862`), её вывода (row 9 `:2606`, row 10 `:2715`), а `REJECTIONS` — проверку реального отказа (row 11 `:3229`). Добавить по случаю на каждую item-команду в `CASES`: `model`, `args`, `mutation`, `call`, `expected` — литеральная правка, `output` опущен (пустой вывод операции в batch). В `REJECTIONS` — по отказу на различимом вложенном поле (`address.item.text` / `before.text`) с флагом. Разделение со строкой 12: здесь обязательные данные и контракт вывода каждой команды; специфика `before` и связь трёх транспортов на одном входе — в `tests/cli/cli-rule-items.test.ts`, не здесь. Новых проверок реестра не добавлять. Краснеет, если команда пишет не то, что `apply`, печатает не `<op>: done` или называет отказ не тем флагом. · unit · `tests/cli/cli-operation-commands.test.ts` · fix · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc»
- блокирует: `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-targets` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-targets»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-items` «Predicate item writes» · задача 4 из 10

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-64/spec.md
- план: docs/plan/lc4m-64/plan.md
- тест-план: docs/plan/lc4m-64/tests.md
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

ждёт: `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc»
блокирует: `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-targets` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-targets»

### 5. `test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items` «Тесты: tests/cli/cli-rule-items.test.ts · волна G-items» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/cli/cli-rule-items.test.ts` (репозиторий likec4-mutator): строки 12, 13, 14, 15 матрицы docs/plan/lc4m-64/tests.md.

#### Сделать
- строка 12 матрицы: INV-5, SC-008, US-1…US-4: паритет шести item-операций в трёх транспортах. Для каждой операции — CLI-команда (`add-view-rule-item` …, флаги-JSON `--rule`, `--address`, `--before`, `--patch`) и `apply`-операция с полями под именами SDK и `before` на верхнем уровне.<br>**Стенд.** `buildProgram` (`src/cli/program.ts`) в процессе Vitest над временным каталогом (`mkdtempSync`), свой `run` в файле по образцу `tests/cli/cli-operation-commands.test.ts:328–380`; SDK — `LikeC4Mutator.fromFiles` / `LikeC4Workspace.fromFiles` над теми же строками. **Режимы** (где проверяется эффект на диске): команда по умолчанию (запись на месте) и с `--output <dir>`; `apply --in-place` и `apply --output <dir>`. **Договор вывода** (внешнее ожидание, тела T006/T008): успех — SDK возвращает `{ changedFiles }`; команда без `--json` печатает ровно одну строку `<op>: done` (имя операции в camelCase, например `addViewRuleItem: done`), с `--json` — `{"operation": "<op>", "result": {"changedFiles": [...]}}` (`[]` для no-op); `apply` печатает ровно `Applied <n> mutation(s) successfully`. Отказ — SDK `InvalidWriteError.field`, CLI код 1, пустой stdout, stderr `--<поле>:`, batch `mutations[i].<поле>:`; файлы и каталог `--output` не тронуты. **Помощники:** только `src/cli/program.ts`; общих тестовых помощников нет.<br>Успех:<br>– на не-default входе (`before` у add; `patch` с `where` и `with` у update; безымянный вид `{ file, occurrence }` у одной операции) файлы трёх транспортов равны рукописному литеральному тексту — элемент стоит перед адресованным, значения записаны;<br>– результат SDK `{ changedFiles }`, вывод команды без `--json` и с `--json`, вывод `apply` — ровно по договору вывода выше;<br>– команда пишет на месте и в `--output <dir>`; `apply` — `--in-place` и `--output <dir>`.<br>Отказ — у каждой операции свой различимый вложенный отказ на валидном контейнере: add → `before.text`, update → `address.item.text`, remove → `address.item.index` для вида и для глобальной группы. Поле одно и то же в SDK, CLI и batch, файлы не тронуты.<br>Краснеет, если транспорт теряет `before`, переименовывает поле, вызывает не тот метод, печатает не то или один транспорт теряет вложенное поле отказа. Разводить нельзя, потому что проверяется равенство трёх результатов на одном входе. Образец `tests/cli/cli-operation-commands.test.ts` (`changedWrite`, row 9/10); не даёт: item-операции и `before` верхнего уровня. · unit · `tests/cli/cli-rule-items.test.ts` · new · волна
- строка 13 матрицы: ОСТ-3-7, ОСТ-2-6, SC-004, SC-005 (`patch.with.style`), INV-5: одна проверка формы на SDK, CLI и `apply`, таблица «вход → поле»:<br>**Стенд.** `buildProgram` (`src/cli/program.ts`) в процессе Vitest над временным каталогом (`mkdtempSync`), свой `run` в файле по образцу `tests/cli/cli-operation-commands.test.ts:328–380`; SDK — `LikeC4Mutator.fromFiles` / `LikeC4Workspace.fromFiles` над теми же строками. **Режимы** (где проверяется эффект на диске): команда по умолчанию (запись на месте) и с `--output <dir>`; `apply --in-place` и `apply --output <dir>`. **Договор вывода** (внешнее ожидание, тела T006/T008): успех — SDK возвращает `{ changedFiles }`; команда без `--json` печатает ровно одну строку `<op>: done` (имя операции в camelCase, например `addViewRuleItem: done`), с `--json` — `{"operation": "<op>", "result": {"changedFiles": [...]}}` (`[]` для no-op); `apply` печатает ровно `Applied <n> mutation(s) successfully`. Отказ — SDK `InvalidWriteError.field`, CLI код 1, пустой stdout, stderr `--<поле>:`, batch `mutations[i].<поле>:`; файлы и каталог `--output` не тронуты. **Помощники:** только `src/cli/program.ts`; общих тестовых помощников нет.<br>– `where: { at: [0], add: 'x', operator: 'and', position: 'sideways' }` → `patch.where.position`;<br>– `operator: 'xor'` → `patch.where.operator`;<br>– leaf `value: 1` → `patch.where.value`;<br>– `at: 'x'` → `patch.where.at`;<br>– `replace: 1` → `patch.where.replace`;<br>– `add: 1` → `patch.where.add`;<br>– нераспознанная форма `{ foo: 1 }` → `patch.where`;<br>– пустой `with` → `patch.with`;<br>– неизвестное поле → `patch.with.<field>`;<br>– `style: 'red'` и `style: {}` → `patch.with.style`;<br>– неизвестное поле стиля → `patch.with.style.<field>`;<br>– пустой `patch` → `patch`;<br>– `address.item.index: -1` → `address.item.index`;<br>– `address.item.text: 1` → `address.item.text`;<br>– `type: 'style'` у item-операции → `type`.<br>SDK — `InvalidWriteError.field`, CLI — `--<поле>:`, batch — `mutations[0].<поле>:`; файлы не тронуты. Preflight batch: операция 0 корректна по форме, но упала бы при применении (устаревший `address.item.text`), операция 1 несёт неверное дочернее значение (`position: 'sideways'`). Ожидается `mutations[1].patch.where.position`, ничего не записано ни в `--in-place`, ни в `--output`. Краснеет, если `validateMutation` декодирует форму иначе, чем SDK, пропускает `formChecks` (отказ тогда придёт из операции 0 при применении), или значение внутри распознанной формы отвергнуто на родительском поле. Разводить нельзя, потому что предмет — одинаковость пути в трёх транспортах. Образец `tests/cli/cli-program.test.ts:198–239` (preflight `apply`); не даёт: SDK-путь и формы `where`/`with`. · unit · `tests/cli/cli-rule-items.test.ts` · new · волна
- строка 14 матрицы: ОСТ-3-9, ОСТ-3-13, ОСТ-2-8, INV-7 (ремонт спеки 2): порядок «форма → выбор контейнера → read-only → адреса, guard'ы, смысл». Стенд: привязанный workspace (`LikeC4Workspace.fromFiles` с конфигами), вид, `predicateGroup` и `dynamicPredicateGroup` в общем read-only файле.<br>**Стенд.** `buildProgram` (`src/cli/program.ts`) в процессе Vitest над временным каталогом (`mkdtempSync`), свой `run` в файле по образцу `tests/cli/cli-operation-commands.test.ts:328–380`; SDK — `LikeC4Mutator.fromFiles` / `LikeC4Workspace.fromFiles` над теми же строками. **Режимы** (где проверяется эффект на диске): команда по умолчанию (запись на месте) и с `--output <dir>`; `apply --in-place` и `apply --output <dir>`. **Договор вывода** (внешнее ожидание, тела T006/T008): успех — SDK возвращает `{ changedFiles }`; команда без `--json` печатает ровно одну строку `<op>: done` (имя операции в camelCase, например `addViewRuleItem: done`), с `--json` — `{"operation": "<op>", "result": {"changedFiles": [...]}}` (`[]` для no-op); `apply` печатает ровно `Applied <n> mutation(s) successfully`. Отказ — SDK `InvalidWriteError.field`, CLI код 1, пустой stdout, stderr `--<поле>:`, batch `mutations[i].<поле>:`; файлы и каталог `--output` не тронуты. **Помощники:** только `src/cli/program.ts`; общих тестовых помощников нет.<br>Отказ read-only на поле контейнера: `addViewRuleItem` → `rule`, `update/removeViewRuleItem` → `address`, `addGlobalRuleItem` → `name`, `update/removeGlobalRuleItem` → `address`. Он приходит:<br>– при верных вложенных адресах;<br>– при устаревших адресах (`rule.text`, `address.item.text`, `before.text` чужие);<br>– конфликт «семантика против read-only»: вход корректен по форме, но со смысловой ошибкой (необъявленный тег в `item` или `patch.expression`, неразрешимая ссылка) — отказ всё равно на поле контейнера.<br>Конфликт «форма против read-only» (форма проверяется первой во всех трёх входах — решение ведущего):<br>– неверная форма патча (`patch.where.position: 'sideways'`, `patch.with.style: {}`) → поле формы (`patch.where.position`, `patch.with.style`);<br>– неверно сформированный внешний адрес: `rule: { index: -1 }` у add → `rule.index`; `address: { index: 'x', item: { index: 0 } }` → `address.index`; лишний ключ во внешнем адресе (`address: { index: 0, item: { index: 0 }, foo: 1 }`) → `address.foo` (выпущенное правило `rejectUnknownFields`, `src/mutations-file.ts:882–894`); `name: 1` у глобальной add → `name`.<br>Все случаи — в SDK, в CLI с `--project` и в batch (`--in-place` и `--output`); файлы и `--output` не тронуты. Краснеет, если проверка редактируемости идёт после адресов, guard'ов или смысловых проверок, раньше проверки формы, названа выпущенным `id` или отсутствует для `dynamicPredicateGroup`. Разводить нельзя, потому что порядок проверок наблюдается только на столкновении двух ошибок в read-only файле. Образец `tests/mutator/project-placement.test.ts` (сборка read-only общего файла); `tests/helpers/deployment-cli.ts` — только образец сборки трёх транспортов с `--project`, не импортируется (`expectDeploymentRelatedRefusal` требует `related`, которого отказ `requireEditable` не обещает); не даёт: новые поля и порядок (выпущенные view-записи отвергают на `id`). · unit · `tests/cli/cli-rule-items.test.ts` · new · волна
- строка 15 матрицы: INV-5, INV-1, SC-008: batch.<br>**Стенд.** `buildProgram` (`src/cli/program.ts`) в процессе Vitest над временным каталогом (`mkdtempSync`), свой `run` в файле по образцу `tests/cli/cli-operation-commands.test.ts:328–380`; SDK — `LikeC4Mutator.fromFiles` / `LikeC4Workspace.fromFiles` над теми же строками. **Режимы** (где проверяется эффект на диске): команда по умолчанию (запись на месте) и с `--output <dir>`; `apply --in-place` и `apply --output <dir>`. **Договор вывода** (внешнее ожидание, тела T006/T008): успех — SDK возвращает `{ changedFiles }`; команда без `--json` печатает ровно одну строку `<op>: done` (имя операции в camelCase, например `addViewRuleItem: done`), с `--json` — `{"operation": "<op>", "result": {"changedFiles": [...]}}` (`[]` для no-op); `apply` печатает ровно `Applied <n> mutation(s) successfully`. Отказ — SDK `InvalidWriteError.field`, CLI код 1, пустой stdout, stderr `--<поле>:`, batch `mutations[i].<поле>:`; файлы и каталог `--output` не тронуты. **Помощники:** только `src/cli/program.ts`; общих тестовых помощников нет.<br>(а) Поздний отказ после item-операций над двумя файлами: ни один файл не записан, ни в `--in-place`, ни в `--output`; каталог `--output` не создан или пуст.<br>(б) Операция 1 удаляет элемент 0, операция 2 с `item: { index: 0 }` правит бывший элемент 1 — литеральный результат. С `text` удалённого → `mutations[1].address.item.text`, ничего не записано.<br>Краснеет, если адреса разрешаются по состоянию начала batch или batch пишет частично в одном из режимов. Общая точка записи (`writeWorkspaceOutput` после всех операций) — в rationale §1; оба режима проверяются, потому что ранняя запись могла бы появиться только в одном. Образец `tests/cli/cli-apply-references.test.ts` («writes nothing when a later removal is rejected»); не даёт: адресацию по индексу после удаления. · unit · `tests/cli/cli-rule-items.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T001` «Public part types, input shape checks and addressing of items, targets and lists»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-items` «Predicate item writes» · задача 5 из 10

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-64/spec.md
- план: docs/plan/lc4m-64/plan.md
- тест-план: docs/plan/lc4m-64/tests.md
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

ждёт: `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T001` «Public part types, input shape checks and addressing of items, targets and lists»
блокирует: —

### 6. `test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-checks.test.ts · волна G-items» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/mutator/view-rule-item-checks.test.ts` (репозиторий likec4-mutator): строки 7, 8, 9, 10, 11 матрицы docs/plan/lc4m-64/tests.md.

#### Сделать
- строка 7 матрицы: SC-002, US-2, Q3: ограничения места на одном элементе, пары «отказ ↔ принято» таблицей.<br>– В `exclude` нет `with`.<br>– В deployment-виде нет `with`, нет ссылки на элемент модели вне relation-предиката `exclude`, нет ссылки внутрь инстанса вне relation-предиката.<br>– В динамическом виде и в `dynamicPredicateGroup` нет relation-предиката и нет `with` на `*`, `element.kind`, `element.tag`.<br>– Нигде нет `with` на `element.kind` / `element.tag`.<br>– В `predicateGroup` / `dynamicPredicateGroup` нет ссылок на deployment-узел, инстанс и элемент через инстанс — и когда группу использует вид, и когда нет.<br>– Отвергаются необъявленные вид, тег, цвет, иконка и `navigateTo` не того типа.<br>Каждый отказ проверяется через add (поле `item`) и через `patch.expression` (поле `patch.expression`), файлы не меняются. Тот же элемент на допустимом месте принят. `element.kind = service with { color red }` отвергнут везде. Принятые deployment-формы `element.kind`/`element.tag` проверяются своим выпущенным исходом чтения и вычисления: `items[].text` и `getView` — как написано; `computedViews` — как у рукописного файла с тем же текстом (LikeC4 может не показать вид). Универсальное требование выживания вида там не применяется. Краснеет, если проверка места не вызвана для элемента, глобальная группа проверяется скоупом вида или отказ назван не тем полем. Образец `tests/mutator/view-rules-write.test.ts` (`PLACE_CASES`, `WITH_CASES`); не даёт: поля записи элемента, глобальные группы, вложенную группу, нетронутых соседей. · unit · `tests/mutator/view-rule-item-checks.test.ts` · new · волна
- строка 8 матрицы: SC-002, US-2 «Which parts are checked», Q10, INV-3: нетронутое не перепроверяется. Рядом стоит авторский элемент, который новая запись отвергла бы: `element.kind = service with { color red }`; в deployment-виде `include app.api`; в динамическом виде и в `dynamicPredicateGroup` `* with { color red }`. Add, replace и remove соседа проходят, авторский элемент побайтно прежний. Краснеет, если отказ из нетронутого диапазона приписан записи (скоуп `local` фильтруется не по диапазону) или запись переписывает нетронутую часть. Образец `tests/mutator/semantic-write-checks.test.ts` («only problems the call introduces are rejected»); не даёт: атрибуцию отказа по диапазону внутри одного правила. · unit · `tests/mutator/view-rule-item-checks.test.ts` · new · волна
- строка 9 матрицы: ОСТ-3-5, US-2, Contract «Errors»: скоупы отказов (`blocks/check-scopes.md`).<br>`wrapper` на авторском запрещённом `with`, во всех местах: `exclude` вида, deployment-вид, `*` / `element.kind` / `element.tag` в динамическом виде и в `dynamicPredicateGroup`. На одном и том же входе:<br>– патч обычного поля (`with.title: 'x'`) → `patch.with`;<br>– патч только `with.style` (`with.style.color: 'red'`) → `patch.with`;<br>– `null`-only патч того же поля (`with.title: null`) принят и удаляет свойство (допущение плана);<br>– у add запрещённый `with` → `item`;<br>– смена выражения, сохраняющая `with`, на форму без `with` (`app.db with { color red }` → `*` в динамическом виде) → `patch.expression`.<br>`item form`: relation-предикат в динамическом виде → `item` / `patch.expression`.<br>Duplicate `icon` (токены валидны по грамматике: `IconProperty` — плоское свойство тела `with`):<br>– add целого элемента `app.api with { icon tech:react icon https://example.com/b.svg }` → `item`, файл не меняется; `app.api with { icon tech:react }` принят (образец `tests/mutator/view-rules-write.test.ts:409–410, 447`);<br>– авторский `app.api with { icon tech:react icon https://example.com/b.svg }`: патч `style.icon: 'https://example.com/c.svg'` оставляет ровно одно `icon https://example.com/c.svg`;<br>– на том же авторском элементе патч `style.color: 'red'` оставляет оба `icon tech:react` и `icon https://example.com/b.svg` побайтно.<br>Краснеет, если `wrapper` висит только на прямом поле или только на `with.style`, только на view-ветке, срабатывает на `null`-only, или если duplicate-`icon` не проверяется на add, переписывает не то присваивание либо трогает дубль при чужом патче. Образец `tests/mutator/view-rules-write.test.ts` (`WITH_CASES`, «an icon given twice»); не даёт: скоупы и поля патча элемента. · unit · `tests/mutator/view-rule-item-checks.test.ts` · new · волна
- строка 10 матрицы: ОСТ-3-4, ОСТ-2-4, SC-002, US-2 «Context of an item's parts»: два контекста, в обе стороны, снятие старого и запись нового в одном патче.<br>Relation → element: `a -> b where source.kind is service with { line dashed }`; патч `expression: 'a'`, `where: null`, `with.style.line: null`, `with.style.shape: 'cylinder'` принят, результат `a with { shape cylinder }` литерально. Тот же патч с `where: 'kind is service'` вместо `null` тоже принят: `where` заменён, а не снят — `a where kind is service with { shape cylinder }`.<br>Element → relation: `a with { shape cylinder }`; патч `expression: 'a -> b'`, `with.style.shape: null`, `with.style.line: 'dotted'` принят.<br>Отрицательные пары, файлы не меняются:<br>– сохранённое `where source.kind …` или relation-поле после element-выражения → `patch.expression`;<br>– сохранённый `kind`-лист, который после смены разрешился бы в другое объявление (имя одновременно relationship kind и element kind) → `patch.expression`;<br>– записанное поле не того итогового класса (relation → element с `with.style.line: 'dotted'`; element → relation с `with.style.shape: 'cylinder'`) → `patch.with.style.<field>` именно этого поля;<br>– `null` поля, неприменимого ни к старому, ни к новому классу → `patch.with.<field>`;<br>– патч без смены выражения не перепроверяет сохранённое.<br>Краснеет, если `null` адресуется по итоговому классу, записанное значение проверяется по старому (в любом из двух направлений), сохранённые части не перепроверяются после смены выражения или перепроверяются без неё. Разводить нельзя, потому что отказ живёт в связке «смена выражения + снятие поля в том же патче». Образец `tests/mutator/view-rules-update.test.ts` (style-патчи с `null`); не даёт: смену класса элемента. · unit · `tests/mutator/view-rule-item-checks.test.ts` · new · волна
- строка 11 матрицы: ОСТ-3-10, INV-7 (виды по ролям), US-2:<br>– deployment-only вид `vm` в `element.kind = vm` отвергнут (`item`, `patch.expression`, как выпущено);<br>– `vm` в `kind`-листе element-предиката (`* where kind is vm`) и в `source.kind` / `target.kind` принят — через add и через leaf-патч `value`;<br>– element kind в `element.kind` и в этих листьях принят;<br>– relationship kind в relation `kind`-листе принят; element kind там отвергнут на поле записи.<br>Краснеет, если deployment kind получил роль в `element.kind`, лист проверяется не тем пространством имён или leaf-патч обходит проверку объявления. Образец `tests/query/kind-places.test.ts`; не даёт: записи элементов и leaf-патч. · unit · `tests/mutator/view-rule-item-checks.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T002` «Scope-aware rule-part checks and per-value parent chains», `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T005` «with property patch planner», `T004` «Condition tree edit planner»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-items` «Predicate item writes» · задача 6 из 10

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-64/spec.md
- план: docs/plan/lc4m-64/plan.md
- тест-план: docs/plan/lc4m-64/tests.md
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

ждёт: `T002` «Scope-aware rule-part checks and per-value parent chains», `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T005` «with property patch planner», `T004` «Condition tree edit planner»
блокирует: —

### 7. `test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-where.test.ts · волна G-items» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/mutator/view-rule-item-where.test.ts` (репозиторий likec4-mutator): строки 16, 17, 18, 19, 20, 21, 22 матрицы docs/plan/lc4m-64/tests.md.

#### Сделать
- строка 16 матрицы: SC-003, US-3: `where` целиком. Строка на элементе без `where` добавляет ` where <текст>` после выражения и перед `with`. Также замена; `null` снимает условие вместе с ключевым словом. Текст, который не ровно одно условие (`tag is #a and`, `tag is #a, b`, хвост) → `patch.where`. Чтение `items[i].where` — ожидаемое дерево, остальное побайтно. Краснеет, если `where` вставлен после `with`, ключевое слово осталось или лишний хвост прошёл. Образец `tests/query/view-rules-read.test.ts` (проекция `where`); не даёт: запись. · unit · `tests/mutator/view-rule-item-where.test.ts` · new · волна
- строка 17 матрицы: SC-003, US-3: правки узла, в том числе корень и потомок `not`. Литеральный текст и дерево чтения.<br>– `replace` по `[]` заменяет всё условие (положительный случай корня).<br>– `replace` потомка `not` по `[0]` в `not tag is #a` → `not tag is #b`.<br>– `replace` в плоском списке: замена `b` в `a and b and c` на `x and y` читается `and: [a, x, y, c]`. Следующий адресный вызов по новому пути `c` (`[3]`) правит именно `c`.<br>– `remove` первого, среднего и последнего операнда `and` и `or` — с одним коннектором.<br>– `add` с тем же оператором вливается в список (до и после); с другим — новая группа из двух операндов.<br>Краснеет, если снято больше или меньше одного коннектора, новая группа не образована, сдвиг путей не учтён, корень правится только через `where: null` или правки под `not` запрещены целиком. Образец `tests/mutator/view-steps-update.test.ts` (адресная правка по пути); не даёт: дерево условия; проекция `src/query/view-query.ts:529–543` различает бинарный список и потомка `not`. · unit · `tests/mutator/view-rule-item-where.test.ts` · new · волна
- строка 18 матрицы: ОСТ-3-6, ОСТ-2-5, SC-003: письменные цепочки.<br>– `metadata.a or metadata.b and metadata.c`: путь `[1, 0]` = `b` в `and`-цепочке; без `b` → `metadata.a or metadata.c`, без `c` → `metadata.a or metadata.b`.<br>– `(metadata.a and metadata.b) and metadata.c`: без `b` → `(metadata.a) and metadata.c`, без `a` → `(metadata.b) and metadata.c`; внешний коннектор цел.<br>– `(metadata.a /* to b */ and metadata.b) and metadata.c` без `b` → `(metadata.a) and metadata.c`.<br>– Блочный и `//`-комментарий перед выжившим операндом остаются; `//`-комментарий рядом со снимаемым коннектором не поглощает следующий токен.<br>Краснеет, если коннектор берётся из сплющенного списка чтения (пересекает скобки) или из цепочки другого оператора, либо комментарий уходит не с тем операндом. Образца в проекте нет (rationale §5); не даёт: —. · unit · `tests/mutator/view-rule-item-where.test.ts` · new · волна
- строка 19 матрицы: SC-003, US-3: скобки только там, где их требует US-3. Дерево чтения и байты.<br>– `and c` после `not a` → `(not a) and c`.<br>– `or x` после `a` в `(a and b) and c` → `((a or x) and b) and c`, читается `and: [or: [a, x], b, c]`.<br>– `or`, ставший операндом `and`, — в скобках.<br>– Замена `b` в `a and b` на `x or y` → `a and (x or y)`.<br>– Замена тем же или более тесным оператором и `add` тем же оператором — без скобок.<br>– Единственный выживший сохраняет свои скобки и скобки группы: `(a or b) and c` без `b` → `(a) and c`.<br>– Операнд в письменных скобках, получивший соседа, пишется внутри них.<br>Краснеет, если скобок нет там, где без них меняется смысл (дерево чтения другое), или есть лишние (байты другие). Образца нет (rationale §5). · unit · `tests/mutator/view-rule-item-where.test.ts` · new · волна
- строка 20 матрицы: SC-003, US-3: leaf-патч.<br>Лист со сравнением:<br>– только `operator`, только `value`, оба;<br>– value-only сохраняет авторские `==` / `!==`;<br>– записанный оператор — `=`, `!=`, `is`, `is not`;<br>– metadata `value: null` снимает сравнение и оставляет ключ (чтение без `operator`); с `operator` в том же патче → `patch.where.operator`.<br>Лист только с ключом: оба поля → сравнение добавлено; только `operator` → `patch.where.value`; только `value` → `patch.where.operator`.<br>Tag / kind: `value: null` → `patch.where.value`; `operator: null` → `patch.where.operator`; ни того ни другого → `patch.where`.<br>Boolean `false` пишется без кавычек, строка `'false'` — в кавычках (токены различаются при одинаковом чтении).<br>Краснеет, если неверно кавычкование, value-only переписывает `==` или комбинация принята вопреки спеке. Образец `tests/mutator/metadata-values.test.ts` (булево против строки); не даёт: лист условия. · unit · `tests/mutator/view-rule-item-where.test.ts` · new · волна
- строка 21 матрицы: SC-003, US-3: отказы дерева, файлы не меняются:<br>– удаление `[]` и единственного операнда `not` (`[0]` в `not a`) → `patch.where.at`;<br>– несуществующий путь → `patch.where.at`;<br>– leaf-патч на не-листе → `patch.where.at`;<br>– `replace`, который не ровно одно условие → `patch.where.replace`;<br>– `add`, который не ровно одно условие → `patch.where.add`;<br>– необъявленный тег или вид в `replace` / `add` / `value` → на этом поле;<br>– `source.` / `target.`-лист в element-предикате → на поле записи.<br>Пара к строке 17: `replace` по тем же `[]` и `[0]` под `not` принят. Краснеет, если поле не то или отвергнутая запись успела что-то записать. Образец `tests/mutator/view-steps-update.test.ts` (отказы по пути); не даёт: поля `patch.where.*`. · unit · `tests/mutator/view-rule-item-where.test.ts` · new · волна
- строка 22 матрицы: INV-7, SC-008: имена, записанные leaf-патчем `value`, по ролям.<br>– Тег и element kind в листе: `renameTag` / `renameKind` переписывают (литеральный текст; `linkedKindReferences` видит использование), `removeTag` / `removeKind` отвергнуты, пока используются.<br>– Deployment-only kind в `kind`-листе и в `source.kind` / `target.kind`: `renameKind('deploymentNode', …)` переписывает лист (раздельно: `kind`-лист, `source.kind`, `target.kind`), `removeKind('deploymentNode', …)` отвергнут (`KindType`, `src/mutator/specification-ops.ts:17`).<br>– Relationship kind в relation `kind`-листе: `renameKind('relationship', …)` переписывает, `removeKind` отвергнут.<br>Краснеет, если записанный leaf-токен какой-то роли не попадает в индекс ссылок. Образец `tests/mutator/specification-rename-remove.test.ts`; не даёт: имена, записанные leaf-патчем. · unit · `tests/mutator/view-rule-item-where.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T004` «Condition tree edit planner», `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T003` «Minimal list edits for item and target lists», `T002` «Scope-aware rule-part checks and per-value parent chains»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-items` «Predicate item writes» · задача 7 из 10

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-64/spec.md
- план: docs/plan/lc4m-64/plan.md
- тест-план: docs/plan/lc4m-64/tests.md
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

ждёт: `T004` «Condition tree edit planner», `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T003` «Minimal list edits for item and target lists», `T002` «Scope-aware rule-part checks and per-value parent chains»
блокирует: —

### 8. `test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items` «Тесты: tests/mutator/view-rule-item-with.test.ts · волна G-items» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/mutator/view-rule-item-with.test.ts` (репозиторий likec4-mutator): строки 23, 24, 25, 26 матрицы docs/plan/lc4m-64/tests.md.

#### Сделать
- строка 23 матрицы: SC-004, US-4: каждое поле `with`, set, replace и remove (`null`).<br>– Элемент: `title`, `description`, `technology`, `notes`, `notation`, `navigateTo`; стиль `color`, `shape`, `border`, `opacity`, `icon`, `iconColor`, `iconSize`, `iconPosition`, `multiple`, `size`, `padding`, `textSize`, `sizing`.<br>– Связь: `title`, `description`, `technology`, `notes`, `notation`, `navigateTo` (динамический вид), `multiple`; стиль `color`, `line`, `head`, `tail`.<br>Чтение — по выпущенной проекции (`small` → `sm`). Непатченные свойства, порядок, разделители, комментарии, выражение и `where` — побайтно; плюс `expectValidViewWrite`. Для замены и снятия `navigateTo` — тот же шов, что в строках 1 и 32: `editedBefore` исключает намеренно заменённую или снятую ссылку `navigateTo`, `insertedAfter` — записанную; новая привязка `navigateTo` сравнивается явно (цель — ожидаемый вид), все прочие ссылки остаются (LINK `tests/helpers/view-writes.ts:58–87`; `linkedViewReferences` включает `NavigateToProperty` и `RelationNavigateToProperty`). Краснеет, если поле пишется не тем ключом, стиль не сливается по полям или порядок свойств меняется. Образец `tests/mutator/view-rules-update.test.ts` (style-патч правила); не даёт: `with` элемента, поля связи. · unit · `tests/mutator/view-rule-item-with.test.ts` · new · волна
- строка 24 матрицы: SC-004, US-4: дубли, `summary`, `icon`.<br>– `title 'a' title 'b'`: значение переписывает последнее присваивание, `null` снимает оба.<br>– Элемент `summary` / `description` — одно поле: `description` переписывает последнее из двух под его ключом, `null` снимает оба. Последнее решает и пустым (`summary ''` после `description 'x'`).<br>– `style.icon` оставляет ровно одно `icon`; патч других полей оставляет авторский дубль `icon` (вход: `app.api with { icon tech:react icon https://example.com/b.svg }`, новое значение `https://example.com/c.svg`); add элемента с двумя `icon` → `item` (строка 9).<br>Краснеет, если переписано первое присваивание или после `null` действует более раннее. Образец `tests/mutator/repeated-string-properties.test.ts`; не даёт: `with` элемента. · unit · `tests/mutator/view-rule-item-with.test.ts` · new · волна
- строка 25 матрицы: SC-004, US-4: обёртка и текстовые формы.<br>Обёртка:<br>– не-`null` на элементе без `with` создаёт ` with { … }`;<br>– `null` отсутствующего поля → `changedFiles: []`, обёртки нет;<br>– снятие последнего свойства снимает весь ` with { … }`.<br>Форма литерала (US-4), два текстовых результата:<br>– `with { title 'a' }` в одну строку + однострочное значение → прежняя однострочная форма;<br>– то же + значение с переводом строки → переход в выпущенную многострочную форму.<br>Текстовые значения:<br>– `{ md }` — Markdown; `{ txt }` с переводом строки → отказ на поле;<br>– пустые простые `description`, `notes`, `title` записаны и читаются;<br>– пустой и пробельный `{ md }` записан для `description` / `notes` (чтение `{ md: '' }`);<br>– поверх авторского `title 'Old'` пустой `{ md: '' }` для `title` → `patch.with.title`, `title 'Old'` побайтно прежний и читается `Old`;<br>– то же для `technology` и `notation`;<br>– пустая element `notation` → `patch.with.notation`.<br>Краснеет, если остаётся пустой `with { }`, обёртка создаётся на `null`, отвергнутое значение записано, однострочная форма не сохранена или не сменена, когда не вмещает значение. Образец `tests/mutator/metadata-text-writes.test.ts` (`TextInput`); не даёт: обёртку `with`. · unit · `tests/mutator/view-rule-item-with.test.ts` · new · волна
- строка 26 матрицы: SC-004, US-4: неприменимые поля, файлы не меняются:<br>– `multiple` верхнего уровня и `style.line` на элементе → `patch.with.multiple` / `patch.with.style.line`;<br>– `style.shape` на связи → `patch.with.style.shape`;<br>– `navigateTo` вида элементов у связи → `patch.with.navigateTo`;<br>– необъявленные цвет и иконка → `patch.with.style.color` / `.icon`;<br>– `with`-патч в `exclude`, в deployment-виде и на `*` в `dynamicPredicateGroup` → `patch.with` (обе ветки — строка 9).<br>Краснеет, если применимость проверяется не по классу выражения или значение не проверяется как в новом правиле. Образец `tests/mutator/view-rules-write.test.ts` (`WITH_CASES`); не даёт: поля патча. · unit · `tests/mutator/view-rule-item-with.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T005` «with property patch planner», `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T002` «Scope-aware rule-part checks and per-value parent chains»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-items` «Predicate item writes» · задача 8 из 10

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-64/spec.md
- план: docs/plan/lc4m-64/plan.md
- тест-план: docs/plan/lc4m-64/tests.md
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

ждёт: `T005` «with property patch planner», `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T002` «Scope-aware rule-part checks and per-value parent chains»
блокирует: —

### 9. `test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items` «Тесты: tests/mutator/view-rule-items.test.ts · волна G-items» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/mutator/view-rule-items.test.ts` (репозиторий likec4-mutator): строки 1, 2, 3, 4, 5, 6 матрицы docs/plan/lc4m-64/tests.md.

#### Сделать
- строка 1 матрицы: SC-001, US-1, Scope: контейнеры элементов, таблицей «контейнер × add в конец / add перед / replace / remove». Вид элементов — `include` и `exclude` верхнего уровня, `include` и `exclude` в `group` глубины 2. Динамический вид — `include`. Deployment-вид — `include` и `exclude`. `predicateGroup` — `include` и `exclude`. `dynamicPredicateGroup` — `include`. Безымянный вид адресуется `{ file, occurrence }`: из двух безымянных видов одного файла правится второй, первый побайтно прежний. Вставка перед первым элементом: `include a, b` + add `x` перед `a` → `include x, a, b` литерально, без `,,` и без ведущей запятой; то же в многострочной форме. Эталоны: литеральный текст файла, `items[].text` чтения, `expectValidViewWrite` с `editedBefore` / `insertedAfter` для намеренно заменённых и удалённых ссылок. Для вида — `computedViews` результата равен `computedViews` рукописного ожидаемого файла. Для глобальной группы — вид-потребитель (`global predicate <name>`), его `computedViews` равен рукописному и отличается от исходного. Замена выражения сохраняет `where` и `with` элемента. Краснеет, если какой-то контейнер не поддержан, запись во вложенной группе правит правило верхнего уровня, выбран не тот безымянный вид, глобальная группа проверяется в скоупе вида или замена теряет `where`/`with`. Образец `tests/mutator/view-rules-write.test.ts` (row 66, позиции `addViewRule`); не даёт: адреса элементов, глобальные группы, правку внутри списка. · unit · `tests/mutator/view-rule-items.test.ts` · new · волна
- строка 2 матрицы: SC-001, US-1, ОСТ-2-1: правило правки списка, таблица «форма списка × запись» с литеральным результатом. Формы: в одну строку и по строке на элемент. Комментарии: блочные и `//`, перед, после и между элементами. Комментарий выжившего: удаление среднего `b` в `a, b, /* to c */ c` → `a, /* to c */ c`; в `a, b,` + перевод строки + `// to c` + перевод строки + `c` — строка `// to c` и `c` остаются побайтно. Комментарий удаляемого, отдельно: удаление `b` в `a, /* to b */ b, c` → `a, c` (комментарий перед `b` уходит с ним, US-1 `ownStart`); то же с `// to b` на строке перед `b`. Авторская висячая запятая: `include a, b,` без `b` → `include a,`; добавление в конец пишет перед ней; замена последнего её сохраняет. Пустые позиции внутри: `a,, b, c` без `c` → `a,, b`; замена `c` на `x` → `a,, b, x` (все запятые на месте, новое выражение на позиции `c`); без `b` пустая позиция остаётся. Пустые позиции на границе: `a,, b` без `a` → `b`, без `b` → `a`; `a,, b,` без `b` → `a,`. Краснеет, если владение комментариями взято из выпущенного каскадного реза (комментарий перед следующим элементом уходит с удалённым), замена теряет запятые, появилась ведущая, двойная или новая висячая запятая, потеряна авторская висячая запятая или граничная пустая позиция осталась. Образец `tests/mutator/remove-element-references.test.ts` (каскад удаляет элемент с запятой); не даёт: владение комментариями по US-1, пустые позиции, висячую запятую, добавление и замену. · unit · `tests/mutator/view-rule-items.test.ts` · new · волна
- строка 3 матрицы: ОСТ-3-1 (BLOCKER), SC-001: граница `//`-комментария в списке элементов. Случаи: `include a // to a` + перевод строки + `, b` без `b`; добавление `c` после `include a // to a` + перевод строки + `,`; удаление последнего элемента после сохраняемого `//`-комментария со следующим правилом ниже. Проверка: файл парсится без ошибок, число и виды правил вида прежние, элементы читаются как ожидается, текст комментария и его перевод строки на месте, `c` — токен, а не часть комментария. Краснеет, если рез забирает перевод строки после `//` (следующая запятая, тело или правило уходят в комментарий) или вставка попадает между `//` и концом строки. Образец `tests/mutator/view-rules-write.test.ts` («a group added into a file that would not parse»); не даёт: `//`-границу внутри списка. · unit · `tests/mutator/view-rule-items.test.ts` · new · волна
- строка 4 матрицы: INV-1, US-1, Contract «Errors»: адреса. Таблица «вход → поле» на валидном редактируемом контейнере, файлы и чтения не меняются:<br>– `item: { index }` без `text` берёт то, что стоит по индексу; висячая запятая и пустые позиции индекс не занимают;<br>– индекс = число элементов → `address.item.index`; устаревший `text` → `address.item.text`;<br>– `before` вне диапазона → `before.index`, чужой текст → `before.text`;<br>– ошибки правила вида (адрес `{ index, path?, text? }`): `rule.index` / `rule.path` / `rule.text` у add, `address.index` / `address.path` / `address.text` у update и remove;<br>– ошибки правила глобальной группы (адрес только `{ index, text? }`, Contract; `path` там не уровень): `rule.index` / `rule.text` у add, `address.index` / `address.text` у update и remove; имя, определённое дважды → `name`;<br>– два элемента с одинаковым текстом различает только индекс;<br>– безымянный вид, раздельно: правильной формы `{ file: 'x.c4', occurrence: 3 }` при двух видах в файле → `id.occurrence`; правильной формы неизвестный файл `{ file: 'nope.c4', occurrence: 1 }` → `id.file` (как выпущено: файла нет); неверный тип `{ file: 1, occurrence: 1 }` → `id.file` (форма).<br>Краснеет, если индекс считает пустые позиции или висячую запятую, guard проверяется не на своём уровне или отказ назван другим полем. Образец `tests/mutator/view-rules-write.test.ts` (row 68, адреса правил); не даёт: уровень `item` и `before` элемента. · unit · `tests/mutator/view-rule-items.test.ts` · new · волна
- строка 5 матрицы: US-1, Q2, Contract. Отказы, файлы не меняются:<br>– удаление единственного элемента → `address.item`, правило цело;<br>– правило без элементов (`style`, `group`, `rank`, `autoLayout`, `globalPredicate`) → `address` у update и remove, `rule` у add;<br>– глобальная группа другого `type` (`style`, `styleGroup`) → `type`;<br>– пустой `patch` → `patch`;<br>– текст элемента, который не ровно один элемент (`a, b`, `a }`, хвост после `with { }`) → `item`;<br>– текст выражения, который не ровно одно выражение или несёт `where`/`with` → `patch.expression`.<br>Краснеет, если остаётся пустой `include`, проверка вида правила пропущена или `isExactlyOne` пропускает второй элемент. Образец `tests/mutator/view-rules-write.test.ts` (row 69, «expression forming two rules»); не даёт: поля `item`/`patch.expression`, правило без элементов. · unit · `tests/mutator/view-rule-items.test.ts` · new · волна
- строка 6 матрицы: INV-2, US-6 (байтовая гарантия для новых записей), Contract «Results»:<br>– no-op (то же выражение) → `changedFiles: []`, исходник побайтно прежний;<br>– add, replace и remove в файле с CRLF и в файле с BOM оставляют байты вне изменённой части, переводы строк и BOM;<br>– авторские многострочные литералы в соседних правилах побайтно прежние в LF и CRLF файлах: `title` группы и вложенной группы, `notes` в `with` элемента, `notation` у `style` верхнего уровня.<br>Краснеет, если запись нормализует переводы строк, теряет BOM, пишет файл при no-op или трогает чужой многострочный литерал. Образец `tests/mutator/bom-source-edits.test.ts`; не даёт: списки элементов и многострочные литералы. · unit · `tests/mutator/view-rule-items.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Public part types, input shape checks and addressing of items, targets and lists», `T003` «Minimal list edits for item and target lists», `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T002` «Scope-aware rule-part checks and per-value parent chains»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-items` «Predicate item writes» · задача 9 из 10

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-64/spec.md
- план: docs/plan/lc4m-64/plan.md
- тест-план: docs/plan/lc4m-64/tests.md
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

ждёт: `T001` «Public part types, input shape checks and addressing of items, targets and lists», `T003` «Minimal list edits for item and target lists», `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc», `T002` «Scope-aware rule-part checks and per-value parent chains»
блокирует: —

### 10. `T007` «Item write guides and CHANGELOG» · task · P1

#### Контекст
This task writes the user guides and the `[Unreleased]` CHANGELOG entries of the six item operations that T006 ships in the SDK, `apply` and the CLI. It is the next commit of G-items, by the same executor; the group does not close without it. It closes the documentation side of US-1…US-4, INV-5, SC-008 and ОСТ-2-6. Batch ids lc4m-15.65, lc4m-15.66, lc4m-15.68.

| CLI and `apply` | Each new operation is an `apply` op with the same fields and options, and a CLI command named after it in kebab-case, with JSON-valued object flags (`--address`, `--rule`, `--at`, `--before`, `--patch`, `--block`, `--style`) and the released `--address.<field>` style for nested fields, as the released operations. In an `apply` op every SDK argument is a field of the op under its SDK name (`at` included) and `opts.before` is the op's `before` field, as in the released batch. Batch errors carry the `mutations[i].` prefix on the same field path. A value inside a recognised shape is rejected on its own field (`patch.where.position`, `patch.where.operator`, `patch.where.value`, `patch.with.style`); only a shape that is none of the listed forms is rejected on `patch.where` or `patch.with`. |
| Errors | `InvalidWriteError` naming the field: `id` and its address fields as released; `rule.index`, `rule.path`, `rule.text`; `at`, `at.index`, `at.text`; `address.index`, `address.path`, `address.text`, `address.item` (removing the last item), `address.item.index`, `address.item.text`, `address.target` (removing the last target, `rank same` on an update or remove), `address.target.index`, `address.target.text`; `before.index`, `before.text`; `block.file`, `block.index`, `style.index`, `style.text`; `type`, `name`; `item`, `target`; `patch`, `patch.kind`, `patch.expression`, `patch.where`, `patch.where.at`, `patch.where.replace`, `patch.where.add`, `patch.where.position`, `patch.where.operator`, `patch.where.value`, `patch.with`, `patch.with.<field>`, `patch.with.style`, `patch.with.style.<field>`, `patch.direction`, `patch.rankSep`, `patch.nodeSep`, `patch.routing`; group titles keep the released `rule.title` and `patch.title`. A rule of the wrong kind for the operation, or a shared style that is a `global style` reference, is rejected on `address` for an update or remove and on `rule` / `style` for an add. A container in a file outside the editable files is rejected on the field and in the order INV-7 fixes: `rule` / `name` for an add and `address` for an update or remove, right after the view or global definition is selected; `block.file` before `block.index` for a `views` block. |

**Input shape checks (one definition, owned by T001 in `src/mutator/part-inputs.ts`; plan.md «Key design decisions»).** One set of functions decides the form of every new input and its field path, before any address or file is touched: part addresses `{ index, text? }` (`item`, `target`, `before`, `at`, the style within a group), `at` for global targets (`{}` for a global style, `{ index, text? }` for a style group; rejection fields as the released `blockStyleAddressAt`: a style-group `at` that is not an object → `at`, `{ text }` or `{}` without `index` → `at.index`, an `at.index` that is not an integer ≥ 0 → `at.index`, a non-string `text` → `at.text`, an unknown key → `at.<key>`; for a global style any key in `at` → `at`, since the only form is `{}`), the global `type` sets of the item ops (`predicateGroup`, `dynamicPredicateGroup`) and the target ops (`style`, `styleGroup`), the item `patch` (empty → `patch`), the `WherePatch` forms (recognised by their keys; a recognised form with a bad value is rejected on that value's field — `patch.where.at`, `.replace`, `.add`, `.operator`, `.position`, `.value`; an unrecognised shape on `patch.where`), and the `WithPatch` (empty → `patch.with`, unknown field → `patch.with.<field>`, non-object or empty `style` → `patch.with.style`, unknown style field → `patch.with.style.<field>`). Composite addresses are checked as one input, never by passing the whole object to a released check that rejects foreign keys (`ruleAddressAt` and `blockStyleAddressAt` reject unknown fields): `compositeAddressShape(value, field, outerKeys, partKey)` requires an object (else `field`), rejects a key outside `outerKeys` plus `partKey` on `field.<key>`, checks the outer projection (the object without `partKey`) with the released rules of its kind — a view rule address `{ index?, path?, text? }` (index or path required → `field.index`, `index` an integer ≥ 0, `path`, `text` a string), a shared-style or global-rule address `{ index, text? }`, a global-style `at` `{}` / style-group `at` as above — and then the nested part `{ index, text? }` on `field.<partKey>` (missing or non-integer or negative `index` → `field.<partKey>.index`, non-string `text` → `field.<partKey>.text`). It covers `address` with `item` (view and global item ops), `address` with `target` (view, `views`-block and global target ops), and the outer inputs `rule`, `style` and `at`. The `views`-block address `block` is a shape too: an object (else `block`), `file` a string (`block.file`), `index` an integer ≥ 0 (`block.index`). The SDK checks it here, before the released `viewsBlockAt`, so `block.index: -1` is rejected on `block.index` in the SDK, the CLI and the batch, even in a read-only file; a well-formed index out of range in a read-only file is rejected on `block.file` by `viewsBlockAt`, which checks the file first. They run before the container selection and before the editable check (INV-7: the input form comes first, as the released `apply` preflight), so a malformed input is rejected on its own field even in a non-editable file. The SDK methods call them first; `validateMutation` calls the same functions through `formChecks`, so the batch reports `mutations[i].<same path>` and the CLI the same path. `--address.<field>` in an error is the CLI's rejection-text form of a nested field (`rejectionText` in `src/cli/encoding.ts`); the CLI flags are the JSON-valued `--address`, `--rule`, `--at`, `--before`, `--patch`, `--block`, `--style`.

**Non-editable file and check order (one definition; lead's decision on the owner's round limit, INV-7 after spec repair 2; plan.md «Key design decisions»).** Every new write runs its checks in this order:
1. input form — the T001 input shape checks (`blocks/input-shapes.md`), as the released `apply` preflight checks the whole file before it reads any source. A malformed input is rejected on its own field even in a non-editable file.
2. container selection;
3. the editable check of the container's file;
4. only then any other address, `text` guard, and value or meaning check.

Per operation family:
- view writes: after `selectWrittenView(id)`, `requireEditable(view file, field)` with `rule` for an add and `address` for an update or remove; then `ruleAt`, the item / target / `before` addresses and their guards;
- global writes: after `globalDefinitionAt(type, name)` (type and duplicate-name checks), `requireEditable(definition file, field)` with `name` for an add and `address` for an update or remove; then the rule / style / target addresses;
- `views`-block writes: the shape of `block` (`file` a string, `index` an integer ≥ 0) is part of step 1, so `block.index: -1` is rejected on `block.index` even in a read-only file; then the released `viewsBlockAt(views, editableFiles, block)`, which rejects a non-editable file on `block.file` before the range of `block.index` (a well-formed index out of range in a read-only file → `block.file`) and before the style, target and value checks.

The released operations keep their released fields and order. In a read-only file, a well-formed input with a stale `text` guard or a bad value is therefore rejected on the container field, never on the guard. A malformed input is rejected on its shape field. The SDK, CLI and batch report the same path.

> | `where` part of an item patch | Either `where: string \| null` (set, replace or remove the whole condition), or exactly one node edit: `where: { at, replace }`, `{ at, remove: true }`, `{ at, add, operator, position }` with `operator` `and` or `or` and `position` `before` or `after`, or `{ at, operator?, value? }` for a leaf (US-3); `at` is a path. Any other shape is rejected on `patch.where`. |
> | `with` part of an item patch | An object of the fields of US-4, each `value \| null`; `style` an object of style fields, each `value \| null`. An empty object is rejected on `patch.with`. |

- **INV-5 · Transport parity and batch scope.** SDK, CLI and `apply` accept the same inputs, apply the same checks and report the same field paths. A rejection of any operation of an `apply` batch writes no file, as released; writing the output files after all operations succeeded keeps the released behaviour, including a failure of the file system part-way and a file changed by someone else between load and save, which this feature does not change.

#### Сделать
- docs/guides/view-rules.md: in «Writing rules» and «Global block», add a «Writing rule items» part. It covers:
  - the item address and the list-edit rule;
  - the `where` forms and paths;
  - the `with` patch;
  - the non-editable field and its order;
  - the rejections;
  - one SDK example per operation.
- docs/guides/batch-mutations.md: add the op table rows, with fields named as in the SDK and `before` at top level.
- docs/guides/cli.md: add the op → command rows. Explain that the object flags take JSON (`--address`, `--rule`, `--before`, `--patch`) and that `--address.<field>` is how an error names a nested field (the released `rejectionText`), not a flag.
- docs/guides/write-behavior.md: add the rejected-writes rows with the new fields.
- CHANGELOG.md: under `## [Unreleased]`, add `### Added` entries for:
  - item writes (lc4m-15.65);
  - condition edits (lc4m-15.66);
  - the `with` patch (lc4m-15.68).

  Each entry carries the Skein ids of T001–T007.
- Gate (class): every item operation and every rejection field of the Contract is documented with its SDK name, `apply` op and CLI command; `--address.<field>` is explained as the CLI error form, not a flag; `npm run build` and `npm run lint` are green.

#### Acceptance
- сборка зелёная + смоук (беглая самопроверка).
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No code here: the SDK methods and their `apply` / CLI operations are in the previous task of the group; a code defect found while documenting goes back to it as a finding.
- Do not change released ops' decoding, fields or messages.
- Coverage matrix, README and the version are T012.
- Do not change the behaviour, inputs, outputs or error fields of released operations, except the three INV-6 changes owned by T010 (group title with line breaks, `moveViewRule` keeping multiline literals) and T011 (`autoLayout` patch kind of `updateViewRule`).
- Do not change the read projection (`src/query/view-query.ts`, `src/query/likec4-text.ts`) or the released cascade cut (`listItemEdits` in `src/mutator/cascade-ops.ts`).
- Do not run tests in the agent container: unit and mutation runs go through Progon on the test VMs (command — from the project's `## Тестирование` section). `npm run build` and `npm run lint` are run locally and must pass.
- The commit title starts with the Skein id of this task.

#### Зависимости
- ждёт (закрываются раньше): `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-items` «Predicate item writes» · задача 10 из 10

#### Источники
- requirements: docs/plan/lc4m-64/spec.md (Contract and invariants, US-1…US-4)
- plan: docs/plan/lc4m-64/plan.md#T007
- residuals: ОСТ-2-6 · MAJOR · лимит владельца · этап 2, круг 3 · transport forms: `--at`, `before` in a batch op, error fields inside a recognised shape, `patch.with.style` (Contract, SC-005, SC-008) → носитель: критика плана
- broader context — open as needed: plan.md «Public contract»

ждёт: `T006` «Item writes in the SDK, apply and the CLI for views and global groups, with JSDoc»
блокирует: —

## Группа `G-targets` «Style and rank target writes» · поток likec4-mutator

Обоснование: One mechanism: target lists in every container, SDK then transport.

### 1. `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc» · feature · P1

#### Контекст
The target writes for every target list (the SDK methods with JSDoc and, in the same commit, their `apply` operations and CLI commands, because the build requires every public method to be an operation): view `style` / `rank` rules, `views`-block shared styles, a global style and the styles of a style group. Each written target is checked with the released target checks, `rank same` is checked on the final list, and the list is edited with T003. Closes US-5, SC-005 (SDK side), ОСТ-2-1 and ОСТ-2-8 (target side). Batch id lc4m-15.67.

> - Target writes (add, update, remove one target) in every container of a target list: an element view's top-level `style` and `rank`, a dynamic view's `style`, a deployment view's `style`, a shared style of a `views` block, a global style and a style of a style group. (US-5)

> Given a target list in one of the containers listed in Scope, the caller can add one target (at the end or before an addressed target), replace the expression of an addressed target, or remove an addressed target. The list is selected first, then the target in it:

> **Acceptance.** The written target is checked as one target of the released writes at that place: one element expression, no `where`, `with` or relation; references resolving in the view, the `views` block's file or the global scope as the released writes resolve them (in a deployment view nodes, instances, elements through an instance and model elements); declared kinds and tags; no new `element.kind` / `element.tag` target in a deployment view. A `rank` rule whose value is written as `same` passes the released same-written-parent check on its final list, whichever target changes; a `rank` without a written value and other rank values are not checked, as released. A rejection of that check names `address.target` for an update or remove and `target` for an add. Removing the last target is rejected on `address.target`. Other targets and the rule body keep their source text; the list edit follows US-1.

> | View targets | `addViewRuleTarget(id, rule, target, opts?)`, `updateViewRuleTarget(id, address, target)`, `removeViewRuleTarget(id, address)`: `rule` a `ViewRuleAddress` of a `style` or `rank` rule; `address` the same plus `target: { index, text? }`; `opts.before` a target address `{ index, text? }`. |
> | `views`-block targets | `addViewsBlockStyleTarget(block, style, target, opts?)`, `updateViewsBlockStyleTarget(block, address, target)`, `removeViewsBlockStyleTarget(block, address)`: `block` the released `views`-block address `{ file, index }`; `style` the released block style address `{ index, text? }`; `address` the same plus `target`; `opts.before` is `{ index, text? }` in the selected list. |
> | Global targets | `addGlobalTarget(type, name, at, target, opts?)`, `updateGlobalTarget(type, name, address, target)`, `removeGlobalTarget(type, name, address)` for `type` `style` or `styleGroup`. `at` selects the list: `{}` for a global style, `{ index, text? }` (the style within the group) for a style group; `address` is `at` plus `target: { index, text? }`; `opts.before` is `{ index, text? }` in that list. Another `type` is rejected on `type`; an `index` given for a global style, or missing for a style group, is rejected on `at` / `address`. |

- the changed part is the item itself and the one comma that separates it from its neighbour: the comma after it, or, for the last item, the comma before it;
- a comment belongs to the item it precedes on the same or following lines, and a comment between an item and the comma after it belongs to that item; removing an item takes its own comments and keeps the comments of every other item, including a comment written between the removed item and the next one when it precedes that next item;
- an authored trailing comma after the last item stays a trailing comma: removing the last item keeps it after the new last item, adding at the end writes the new item before it, and replacing the last item keeps it;
- an authored empty position (two commas with nothing between them, which the read skips) is not an item and is kept as written; a write whose changed part is next to it takes only its own item and its own separating comma, so the empty position stays where it was, and replacing an expression never touches a comma. The one exception is the list boundary: removing the first or the last item also takes the empty positions between it and the next remaining item, because LikeC4 requires a first item and the remaining commas would otherwise become a leading comma or a trailing comma that was not written as one (`style a,, b` without `a` is `style b`, without `b` is `style a`); an authored trailing comma after the removed last item still stays;
- no write creates a new leading, doubled or empty-position comma, and no write introduces a trailing comma where none was written.

- **INV-1 · One addressed part, current state.** Each write changes exactly one addressed item, target, condition node, set of `with` fields or `autoLayout` rule. Every address — rule, item, target and condition path — is resolved against the state before that write: in a batch, the state after the earlier operations. A `text` guard checks the text at that index; it detects a changed text, not the identity of an item whose text is unchanged, and an index-only address takes whatever is at that index.
- **INV-2 · Minimal edit.** Source outside the changed part keeps its bytes: comments of other parts, separators (`,`, `;`, `:`), field order, operator spellings, existing parentheses, line endings and BOM. No-op writes change nothing.
- **INV-3 · Same checks as the released writes, on the written part.** Every written part passes the check the released add, replace and patch apply to that part at its place (US-2), and a list-wide check runs on the final list (US-5). Untouched parts are not re-judged, except the parts an expression change puts into a new context (US-2, «Context of an item's parts»). Checks run before any edit; a rejected write changes nothing.
- **INV-4 · Grammar shape.** The written result parses as the same construct at the same place: one item stays one item, one condition stays one condition reading as the expected tree, a rule never ends with an empty item or target list, an `autoLayout` rule keeps the grammar's order (direction, spacing, routing).

- **INV-7 · References stay managed.** What the new writes write is indistinguishable, for the released operations, from what the released rule writes write in the same place; those operations keep their released outcomes, role by role:
  - element, deployment node and instance references in items, relation predicates and targets: renames and moves rewrite them; removals reject them by default and, with `cascade: true`, remove the item or target — an emptied rule and an emptied `group` with it, as the released cascade does — subject to the released protection of a view's last content and the rejection of a cascade that would empty a global definition;
  - `navigateTo` in a `with`: `renameView` rewrites it, `moveView` keeps it, `removeView` rejects or, with `cascade`, removes the property and an emptied `with { }`;
  - element kinds (in `element.kind`, in the `kind` leaf of an element predicate and in `source.kind` / `target.kind` leaves) and deployment node kinds (in those leaves only; a deployment-node-only kind in `element.kind` stays rejected, as released; a `renameKind` to or from a name that is both an element and a deployment node kind used in those shared leaves keeps its released rejection), relationship kinds (in `-[k]->` and `.k` connectors and in relation `kind` leaves), tags in `element.tag` and in conditions: `renameKind` / `renameTag` rewrite them; `removeKind` / `removeTag` reject while they are used, without a cascade;
  - custom colors in a `with` style (`color`, `iconColor`): removing a used color is rejected; there is no color rename, and this feature adds none;
  - a library icon in a `with` style `icon`: it is indexed as a use like an authored one, and `removeLibraryIcon` keeps its released outcome for that use;
  - every write that changes what a reference resolves to keeps the released re-resolution guard, in bound workspaces across every project's interpretation of a shared file;
  - a new write whose rule, group or block sits in a file outside the selected project's editable files is rejected as the released writes reject it, on a field fixed per operation — for the new view and global operations `rule` for an add in a view, `name` for an add in a global definition and `address` for an update or remove, checked once the view or the global definition is selected and before any other address, guard or value check (the form of the input — the shape checks the released `apply` runs on the whole file before it reads any source — still comes first, and a malformed input is rejected on its own field even in a non-editable file); for every write in a `views` block `block.file`, checked as the released `viewsBlockAt` checks it, before `block.index` — with the same path in the SDK, CLI and batch. The released operations keep their released fields and order.

**Non-editable file and check order (one definition; lead's decision on the owner's round limit, INV-7 after spec repair 2; plan.md «Key design decisions»).** Every new write runs its checks in this order:
1. input form — the T001 input shape checks (`blocks/input-shapes.md`), as the released `apply` preflight checks the whole file before it reads any source. A malformed input is rejected on its own field even in a non-editable file.
2. container selection;
3. the editable check of the container's file;
4. only then any other address, `text` guard, and value or meaning check.

Per operation family:
- view writes: after `selectWrittenView(id)`, `requireEditable(view file, field)` with `rule` for an add and `address` for an update or remove; then `ruleAt`, the item / target / `before` addresses and their guards;
- global writes: after `globalDefinitionAt(type, name)` (type and duplicate-name checks), `requireEditable(definition file, field)` with `name` for an add and `address` for an update or remove; then the rule / style / target addresses;
- `views`-block writes: the shape of `block` (`file` a string, `index` an integer ≥ 0) is part of step 1, so `block.index: -1` is rejected on `block.index` even in a read-only file; then the released `viewsBlockAt(views, editableFiles, block)`, which rejects a non-editable file on `block.file` before the range of `block.index` (a well-formed index out of range in a read-only file → `block.file`) and before the style, target and value checks.

The released operations keep their released fields and order. In a read-only file, a well-formed input with a stale `text` guard or a bad value is therefore rejected on the container field, never on the guard. A malformed input is rejected on its shape field. The SDK, CLI and batch report the same path.

**Input shape checks (one definition, owned by T001 in `src/mutator/part-inputs.ts`; plan.md «Key design decisions»).** One set of functions decides the form of every new input and its field path, before any address or file is touched: part addresses `{ index, text? }` (`item`, `target`, `before`, `at`, the style within a group), `at` for global targets (`{}` for a global style, `{ index, text? }` for a style group; rejection fields as the released `blockStyleAddressAt`: a style-group `at` that is not an object → `at`, `{ text }` or `{}` without `index` → `at.index`, an `at.index` that is not an integer ≥ 0 → `at.index`, a non-string `text` → `at.text`, an unknown key → `at.<key>`; for a global style any key in `at` → `at`, since the only form is `{}`), the global `type` sets of the item ops (`predicateGroup`, `dynamicPredicateGroup`) and the target ops (`style`, `styleGroup`), the item `patch` (empty → `patch`), the `WherePatch` forms (recognised by their keys; a recognised form with a bad value is rejected on that value's field — `patch.where.at`, `.replace`, `.add`, `.operator`, `.position`, `.value`; an unrecognised shape on `patch.where`), and the `WithPatch` (empty → `patch.with`, unknown field → `patch.with.<field>`, non-object or empty `style` → `patch.with.style`, unknown style field → `patch.with.style.<field>`). Composite addresses are checked as one input, never by passing the whole object to a released check that rejects foreign keys (`ruleAddressAt` and `blockStyleAddressAt` reject unknown fields): `compositeAddressShape(value, field, outerKeys, partKey)` requires an object (else `field`), rejects a key outside `outerKeys` plus `partKey` on `field.<key>`, checks the outer projection (the object without `partKey`) with the released rules of its kind — a view rule address `{ index?, path?, text? }` (index or path required → `field.index`, `index` an integer ≥ 0, `path`, `text` a string), a shared-style or global-rule address `{ index, text? }`, a global-style `at` `{}` / style-group `at` as above — and then the nested part `{ index, text? }` on `field.<partKey>` (missing or non-integer or negative `index` → `field.<partKey>.index`, non-string `text` → `field.<partKey>.text`). It covers `address` with `item` (view and global item ops), `address` with `target` (view, `views`-block and global target ops), and the outer inputs `rule`, `style` and `at`. The `views`-block address `block` is a shape too: an object (else `block`), `file` a string (`block.file`), `index` an integer ≥ 0 (`block.index`). The SDK checks it here, before the released `viewsBlockAt`, so `block.index: -1` is rejected on `block.index` in the SDK, the CLI and the batch, even in a read-only file; a well-formed index out of range in a read-only file is rejected on `block.file` by `viewsBlockAt`, which checks the file first. They run before the container selection and before the editable check (INV-7: the input form comes first, as the released `apply` preflight), so a malformed input is rejected on its own field even in a non-editable file. The SDK methods call them first; `validateMutation` calls the same functions through `formChecks`, so the batch reports `mutations[i].<same path>` and the CLI the same path. `--address.<field>` in an error is the CLI's rejection-text form of a nested field (`rejectionText` in `src/cli/encoding.ts`); the CLI flags are the JSON-valued `--address`, `--rule`, `--at`, `--before`, `--patch`, `--block`, `--style`.

| CLI and `apply` | Each new operation is an `apply` op with the same fields and options, and a CLI command named after it in kebab-case, with JSON-valued object flags (`--address`, `--rule`, `--at`, `--before`, `--patch`, `--block`, `--style`) and the released `--address.<field>` style for nested fields, as the released operations. In an `apply` op every SDK argument is a field of the op under its SDK name (`at` included) and `opts.before` is the op's `before` field, as in the released batch. Batch errors carry the `mutations[i].` prefix on the same field path. A value inside a recognised shape is rejected on its own field (`patch.where.position`, `patch.where.operator`, `patch.where.value`, `patch.with.style`); only a shape that is none of the listed forms is rejected on `patch.where` or `patch.with`. |
| Errors | `InvalidWriteError` naming the field: `id` and its address fields as released; `rule.index`, `rule.path`, `rule.text`; `at`, `at.index`, `at.text`; `address.index`, `address.path`, `address.text`, `address.item` (removing the last item), `address.item.index`, `address.item.text`, `address.target` (removing the last target, `rank same` on an update or remove), `address.target.index`, `address.target.text`; `before.index`, `before.text`; `block.file`, `block.index`, `style.index`, `style.text`; `type`, `name`; `item`, `target`; `patch`, `patch.kind`, `patch.expression`, `patch.where`, `patch.where.at`, `patch.where.replace`, `patch.where.add`, `patch.where.position`, `patch.where.operator`, `patch.where.value`, `patch.with`, `patch.with.<field>`, `patch.with.style`, `patch.with.style.<field>`, `patch.direction`, `patch.rankSep`, `patch.nodeSep`, `patch.routing`; group titles keep the released `rule.title` and `patch.title`. A rule of the wrong kind for the operation, or a shared style that is a `global style` reference, is rejected on `address` for an update or remove and on `rule` / `style` for an add. A container in a file outside the editable files is rejected on the field and in the order INV-7 fixes: `rule` / `name` for an add and `address` for an update or remove, right after the view or global definition is selected; `block.file` before `block.index` for a `views` block. |

- **INV-5 · Transport parity and batch scope.** SDK, CLI and `apply` accept the same inputs, apply the same checks and report the same field paths. A rejection of any operation of an `apply` batch writes no file, as released; writing the output files after all operations succeeded keeps the released behaviour, including a failure of the file system part-way and a file changed by someone else between load and save, which this feature does not change.

#### Сделать
- src/mutator/mutator.ts: add the nine public methods with the Contract signatures and JSDoc. The JSDoc ships in this commit; the guides ship in T009. Share private helpers with each other, and with T006 where the step is the same.
- Build constraint: `EVERY_METHOD_CLASSIFIED` in `src/cli/read-commands.ts` is a type check: `tsc --noEmit` in `npm run lint` rejects it (`npm run build` is `tsdown`) for a public `LikeC4Mutator` method that is not a `Mutation['op']`, a read command or in `NOT_READ`. A new `Mutation` member in turn needs its `runOperation` case (`assertNever`) and its `MUTATION_FIELDS` entry. Therefore the SDK methods and their `apply` / CLI operations ship in this one commit; do not add the methods to `NOT_READ`.
- src/mutations-file.ts: add the `Mutation` interfaces and `MUTATION_FIELDS` entries for these ops: `addViewRuleTarget`, `updateViewRuleTarget`, `removeViewRuleTarget`, `addViewsBlockStyleTarget`, `updateViewsBlockStyleTarget`, `removeViewsBlockStyleTarget`, `addGlobalTarget`, `updateGlobalTarget`, `removeGlobalTarget`. Their fields are the SDK argument names: `id`, `rule`, `block`, `style`, `type`, `name`, `at`, `target`, `address`, `before`.
- src/mutations-file.ts: add the `validateMutation` cases.
  - Call the T001 input shape checks through `formChecks`: `at` (`{}` or `{ index, text? }`), `target`, `before`, and the target-op `type` set. The SDK calls the same functions, so the paths are the same.
  - Outer inputs: `rule` through `ruleAddressAt`, `style` through `blockStyleAddressAt`, `block` through the T001 `views`-block shape (the same as `requireBlockAddress`: `block.index` an integer ≥ 0). The composite `address` (outer address plus `target`) goes through the T001 `compositeAddressShape`, not through `ruleAddressAt` / `blockStyleAddressAt` directly, since they reject the `target` key.
- src/operations/run-operation.ts: add one case per op. The top-level `before` field maps to `opts.before`.
- Output contract, as for the released operations without output lines (`src/operations/run-operation.ts`, `src/cli/operation-commands.ts`, `src/cli/program.ts`):
  - each new `runOperation` case returns `done(result)` with no lines, the cascade and address lines empty too;
  - the CLI command is not in `KEPT_COMMANDS`, so it prints `<op>: done` (the camelCase op name); with `--json` it prints `{"operation": "<op>", "result": { "changedFiles": [...] }}` (the SDK `ViewWriteResult`, `[]` for a no-op);
  - `apply` prints no line of its own for the op, only the closing `Applied <n> mutation(s) successfully`.
- src/mutator/mutator.ts: shapes come first, from the T001 input shape checks: `at`, `target`, `before`, the composite `address`, the `block` shape (`block.index` an integer ≥ 0, so `-1` is rejected on `block.index` before `viewsBlockAt`) and the target-op `type` set (`style`, `styleGroup`).
- src/mutator/mutator.ts: container and non-editable check, in the order of the non-editable block above.
  - View:
    - `selectWrittenView` + `requireEditable(view file, 'rule' | 'address')`;
    - then `ruleAt`; a rule other than `style` / `rank` is rejected on `rule` (add) or `address` (update or remove).
  - `views` block:
    - the released `viewsBlockAt(views, editableFiles, block)`, which rejects a non-editable file on `block.file` before `block.index`;
    - then `blockStyleListAt` (T001).
  - Global:
    - `globalDefinitionAt` + `requireEditable(definition file, 'name' | 'address')`;
    - then `globalTargetListAt` (T001).
  - The target or `before` comes from `targetAt` (T001), with its `text` guard, after the editable check.
- src/mutator/mutator.ts: check.
  - Check the single written target with the exported `checkRuleTarget` (T002; the private `checkRuleTargets` is not callable from here) at the released place, on field `target`:
    - the view, for view rules;
    - `{ scope: 'global', container: 'styleGroup', node }`, for a global style and a style-group style, as `updateGlobalStyle` builds it;
    - the block's place, as `addViewsBlockStyle` checks it.
  - A text that is not exactly one target is rejected on `target`: `checkRuleTarget` requires exactly one value, because `parseRuleTargets` accepts a comma-separated list.
  - For a rule written as `rank same`, collect the texts of the non-empty values of the final list (the kept targets as read plus the written one), compute `targetParentChains` (T002) over them and run `sameWrittenParents`. A failure is rejected on `target` (add) or `address.target` (update or remove). The final list text is never re-parsed as a whole, because `parseRuleTargets` drops an authored trailing empty node.
- src/mutator/mutator.ts: plan and write.
  - Add, replace and remove use the T003 list edits. Removing the only target is rejected on `address.target`.
  - Then `writeViewEdits(file, edits, removed, field)`, with `removed` set to the replaced or removed target.
  - An unchanged source returns `changedFiles: []`.
- Gate (class): `npm run build` and `npm run lint` are green, and:
  - the CLI prints `<op>: done` (and `{"operation","result":{"changedFiles"}}` with `--json`), `apply` prints only `Applied <n> mutation(s) successfully`;
  - identical inputs and field paths in the SDK, the CLI and `apply`, including:
    - `--at '{}'` for a global style;
    - a non-first style of a style group addressed without `before`;
    - a top-level `before` in a batch;
    - a mismatched `text` at every address level;
    - a read-only container rejected on its INV-7 field, including `block.file` before `block.index`;
    - a late batch rejection, which writes nothing.
  - In every target container of Scope a target is added, replaced and removed, with the released target checks and the deployment target rules.
  - Two styles of one style group, and a `views` block holding a `global style` reference, are told apart by address.
  - A mismatched `text` is rejected at every address level.
  - A written `rank same` passes with compatible chains and is rejected with incompatible ones, also with an authored trailing comma and inner empty positions kept.
  - A malformed input in a read-only file is rejected on its own shape field (input form first, as the released `apply` preflight): a malformed composite `address`, and `block.index: -1` → `block.index` in all three transports; a well-formed `block.index` out of range in a read-only file → `block.file`.
  - A container in a read-only file is rejected:
    - on `rule` / `name` (add) or `address` (update or remove), right after the view or global definition is selected;
    - on `block.file`, before `block.index`, for `views`-block writes;

    with correct and with stale nested addresses, in the SDK, the CLI and batch.
  - INV-7 holds for names written by target writes (references, kinds by role, tags; cascade with last-content and global-definition protection).

#### Тесты
- строка 38 матрицы: INV-7, SC-008, ОСТ-2-8: имена в целях, записанных target-записями. Контейнеры: вид, `views`-блок, глобальный `style`, `styleGroup`, `style` deployment-вида.<br>– Rename и move переписывают: `renameElement` / `moveElement`; в deployment-виде `renameDeploymentNode` / `moveDeploymentNode` и `renameDeploymentInstance` / `moveDeploymentInstance`.<br>– `removeElement`, `removeDeploymentNode`, `removeDeploymentInstance` по умолчанию отвергают; с `cascade: true` удаляют цель и опустевшее правило.<br>– Защита последнего содержимого вида и глобального определения.<br>– `element.kind` / `element.tag`-цели: `renameKind` / `renameTag` переписывают, `removeKind` / `removeTag` отвергают.<br>Литеральные тексты и `linkedCatalogueReferences`. Краснеет, если записанная цель невидима индексу ссылок. Образец `tests/mutator/global-references.test.ts`; не даёт: цели, записанные новыми записями. · unit · `tests/mutator/view-rule-target-references.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No guides and no CHANGELOG entry here (T009).
- Do not change `updateGlobalStyle`, `updateViewsBlockStyle`, `updateViewRule` or `updateGlobalRule`: their `targets` replace stays as released.
- A `rank` without a written value and other rank values get no new check (Q11).
- Do not change the behaviour, inputs, outputs or error fields of released operations, except the three INV-6 changes owned by T010 (group title with line breaks, `moveViewRule` keeping multiline literals) and T011 (`autoLayout` patch kind of `updateViewRule`).
- Do not change the read projection (`src/query/view-query.ts`, `src/query/likec4-text.ts`) or the released cascade cut (`listItemEdits` in `src/mutator/cascade-ops.ts`).
- Do not run tests in the agent container: unit and mutation runs go through Progon on the test VMs (command — from the project's `## Тестирование` section). `npm run build` and `npm run lint` are run locally and must pass.
- The commit title starts with the Skein id of this task.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Public part types, input shape checks and addressing of items, targets and lists», `T002` «Scope-aware rule-part checks and per-value parent chains», `T003` «Minimal list edits for item and target lists»
- блокирует: `T009` «Target write guides and CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-targets` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-targets», `test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets` «Тесты: tests/cli/cli-rule-targets.test.ts · волна G-targets», `test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets` «Тесты: tests/mutator/view-rule-targets.test.ts · волна G-targets»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-targets` «Style and rank target writes» · задача 1 из 5

#### Источники
- requirements: docs/plan/lc4m-64/spec.md (US-5, Scope, Contract and invariants)
- plan: docs/plan/lc4m-64/plan.md#T008
- residuals: ОСТ-2-1 · BLOCKER · лимит владельца · этап 2, круг 3 · authored empty positions at a list boundary: removing the first or the last item takes the empty positions up to the next remaining item (US-1, SC-001, SC-005) → носитель: критика плана
- residuals: ОСТ-2-8 · MAJOR · лимит владельца · этап 2, круг 3 · managed references extended to deployment node kinds and library icons; the cascade removes an emptied `group`; the non-editable rejection names the container-selecting field (INV-7, SC-008) → носитель: критика плана
- broader context — open as needed: plan.md «Public contract», «Key design decisions» (non-editable field row)

ждёт: `T001` «Public part types, input shape checks and addressing of items, targets and lists», `T002` «Scope-aware rule-part checks and per-value parent chains», `T003` «Minimal list edits for item and target lists»
блокирует: `T009` «Target write guides and CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-targets` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-targets», `test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets` «Тесты: tests/cli/cli-rule-targets.test.ts · волна G-targets», `test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets` «Тесты: tests/mutator/view-rule-targets.test.ts · волна G-targets»

### 2. `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-targets` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-targets» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/cli/cli-operation-commands.test.ts` (репозиторий likec4-mutator): строки 43 матрицы docs/plan/lc4m-64/tests.md.

#### Сделать
- строка 43 матрицы: US-5 (транспорт), INV-5: транзитивная починка `tests/cli/cli-operation-commands.test.ts` после T008 (девять новых команд).<br>**Стенд — существующий в файле, не меняется:** `runCommand` / `runApply` (`:364–380`, `buildProgram` над временным каталогом, `apply --in-place`), таблицы `CASES` / `REJECTIONS`. Меняются только данные. **Договор вывода** (внешнее ожидание, тела T006/T008) строка `<op>: done` (camelCase) команды без `--json` — существующий row 9 через запасное значение при опущенном `output` (`output` случая задаёт вывод операции в batch, а `apply` для этих операций строк не печатает, только `Applied <n> mutation(s) successfully`); `--json` проверяется существующим row 10 как `{"operation": "<op>", "result": {"changedFiles": [...]}}`.<br>Предмет — данные файла: `CASES` кормит проверки файлов и вывода (rows 8, 9, 10), `REJECTIONS` — проверку реального отказа (row 11). Добавить по случаю на каждую target-команду в `CASES`: `model`, `args`, `mutation`, `call`, `expected`, `output` опущен (пустой вывод операции в batch). В `REJECTIONS` — по отказу на различимом вложенном поле (`address.target.text` / `at.index`) с флагом. Специфика `at` / `before` и связь трёх транспортов на одном входе — в `tests/cli/cli-rule-targets.test.ts`, не здесь. Новых проверок реестра не добавлять. Краснеет, если команда пишет не то, что `apply`, печатает не `<op>: done` или называет отказ не тем флагом. · unit · `tests/cli/cli-operation-commands.test.ts` · fix · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-items` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-items», `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-targets` «Style and rank target writes» · задача 2 из 5

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-64/spec.md
- план: docs/plan/lc4m-64/plan.md
- тест-план: docs/plan/lc4m-64/tests.md
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

ждёт: `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-items` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-items», `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc»
блокирует: —

### 3. `test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets` «Тесты: tests/cli/cli-rule-targets.test.ts · волна G-targets» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/cli/cli-rule-targets.test.ts` (репозиторий likec4-mutator): строки 39, 40, 41, 42 матрицы docs/plan/lc4m-64/tests.md.

#### Сделать
- строка 39 матрицы: INV-5, SC-005, SC-008: паритет девяти target-операций в трёх транспортах. CLI-команды с `--rule`, `--address`, `--block`, `--style`, `--at` (в том числе `--at '{}'` для глобального `style`), `--before`, `--target`; `apply`-операции с полями под именами SDK и `before` верхнего уровня.<br>**Стенд.** `buildProgram` (`src/cli/program.ts`) в процессе Vitest над временным каталогом (`mkdtempSync`), свой `run` в файле по образцу `tests/cli/cli-operation-commands.test.ts:328–380`; SDK — `LikeC4Mutator.fromFiles` / `LikeC4Workspace.fromFiles` над теми же строками. **Режимы** (где проверяется эффект на диске): команда по умолчанию (запись на месте) и с `--output <dir>`; `apply --in-place` и `apply --output <dir>`. **Договор вывода** (внешнее ожидание, тела T006/T008): успех — SDK возвращает `{ changedFiles }`; команда без `--json` печатает ровно одну строку `<op>: done` (имя операции в camelCase, например `addViewRuleItem: done`), с `--json` — `{"operation": "<op>", "result": {"changedFiles": [...]}}` (`[]` для no-op); `apply` печатает ровно `Applied <n> mutation(s) successfully`. Отказ — SDK `InvalidWriteError.field`, CLI код 1, пустой stdout, stderr `--<поле>:`, batch `mutations[i].<поле>:`; файлы и каталог `--output` не тронуты. **Помощники:** только `src/cli/program.ts`; общих тестовых помощников нет.<br>Успех:<br>– на не-default входе (`before`; `at: { index: 1 }` — не первый стиль группы без `before`) файлы трёх транспортов равны рукописному литеральному тексту;<br>– `{ changedFiles }`, вывод команды и `apply` — ровно по договору вывода выше;<br>– запись: команда на месте и в `--output <dir>`, `apply --in-place` и `apply --output <dir>`.<br>Отказ — у каждой операции свой различимый вложенный отказ на валидном контейнере: add → `before.text`, update → `address.target.text`, remove → `address.target.index` для вида, блока и глобала. Поле одно и то же в SDK, CLI и batch.<br>Краснеет, если транспорт теряет `at` или `before`, один транспорт теряет вложенное поле или печатает не то. Разводить нельзя, потому что проверяется равенство трёх результатов. Образец `tests/cli/cli-operation-commands.test.ts` (`changedWrite`); не даёт: target-операции. · unit · `tests/cli/cli-rule-targets.test.ts` · new · волна
- строка 40 матрицы: ОСТ-3-7, ОСТ-2-6, SC-005, INV-5: формы target-входа в трёх транспортах, по одному полю на вход:<br>**Стенд.** `buildProgram` (`src/cli/program.ts`) в процессе Vitest над временным каталогом (`mkdtempSync`), свой `run` в файле по образцу `tests/cli/cli-operation-commands.test.ts:328–380`; SDK — `LikeC4Mutator.fromFiles` / `LikeC4Workspace.fromFiles` над теми же строками. **Режимы** (где проверяется эффект на диске): команда по умолчанию (запись на месте) и с `--output <dir>`; `apply --in-place` и `apply --output <dir>`. **Договор вывода** (внешнее ожидание, тела T006/T008): успех — SDK возвращает `{ changedFiles }`; команда без `--json` печатает ровно одну строку `<op>: done` (имя операции в camelCase, например `addViewRuleItem: done`), с `--json` — `{"operation": "<op>", "result": {"changedFiles": [...]}}` (`[]` для no-op); `apply` печатает ровно `Applied <n> mutation(s) successfully`. Отказ — SDK `InvalidWriteError.field`, CLI код 1, пустой stdout, stderr `--<поле>:`, batch `mutations[i].<поле>:`; файлы и каталог `--output` не тронуты. **Помощники:** только `src/cli/program.ts`; общих тестовых помощников нет.<br>– `at: { text: 'x' }` у `styleGroup` → `at.index`;<br>– `at: { index: 0 }` у глобального `style` → `at`;<br>– `at.index: 'x'` → `at.index`;<br>– `type: 'predicateGroup'` у target-операции → `type`;<br>– `address.target.index: -1` → `address.target.index`;<br>– `address.target.text: 1` → `address.target.text`.<br>Поле одно в SDK, CLI (`--<поле>:`) и batch (`mutations[0].<поле>:`). Preflight batch: операция 0 корректна по форме, но упала бы при применении (устаревший `address.target.text`); операция 1 с `at: { text: 'x' }` у `styleGroup` → `mutations[1].at.index`; ничего не записано. Краснеет, если пути расходятся между транспортами или `formChecks` пропущен. Разводить нельзя, потому что предмет — одинаковость пути. Образец `tests/cli/cli-program.test.ts:198–239`; не даёт: SDK-путь, `at`. · unit · `tests/cli/cli-rule-targets.test.ts` · new · волна
- строка 41 матрицы: ОСТ-3-9, ОСТ-3-13, ОСТ-2-8, INV-7 (ремонт спеки 2): read-only файл для target-записей, порядок «форма → выбор контейнера → read-only → адреса, guard'ы, смысл».<br>**Стенд.** `buildProgram` (`src/cli/program.ts`) в процессе Vitest над временным каталогом (`mkdtempSync`), свой `run` в файле по образцу `tests/cli/cli-operation-commands.test.ts:328–380`; SDK — `LikeC4Mutator.fromFiles` / `LikeC4Workspace.fromFiles` над теми же строками. **Режимы** (где проверяется эффект на диске): команда по умолчанию (запись на месте) и с `--output <dir>`; `apply --in-place` и `apply --output <dir>`. **Договор вывода** (внешнее ожидание, тела T006/T008): успех — SDK возвращает `{ changedFiles }`; команда без `--json` печатает ровно одну строку `<op>: done` (имя операции в camelCase, например `addViewRuleItem: done`), с `--json` — `{"operation": "<op>", "result": {"changedFiles": [...]}}` (`[]` для no-op); `apply` печатает ровно `Applied <n> mutation(s) successfully`. Отказ — SDK `InvalidWriteError.field`, CLI код 1, пустой stdout, stderr `--<поле>:`, batch `mutations[i].<поле>:`; файлы и каталог `--output` не тронуты. **Помощники:** только `src/cli/program.ts`; общих тестовых помощников нет.<br>`views`-блок в общем read-only файле → `block.file`:<br>– при целом неотрицательном `block.index` вне диапазона (например, `block.index: 5` при одном блоке);<br>– при чужом `style.text`;<br>– при цели со смысловой ошибкой (неразрешимая ссылка, `element.kind` в deployment-контексте).<br>Цели вида → `rule` (add) / `address`; глобальные `style` и `styleGroup` → `name` (add) / `address`. Оба при верных и устаревших вложенных адресах (`at.text`, `address.target.text`, `before.text`) и при цели со смысловой ошибкой.<br>Конфликт «форма против read-only» (форма первой во всех трёх входах — решение ведущего):<br>– `block.index: -1` (и `block.index` отсутствует) в read-only файле → `block.index`; контраст — целый `block.index` ≥ 0 вне диапазона в том же файле → `block.file` (выше);<br>– неверно сформированный внешний адрес: `rule: { index: -1 }` → `rule.index`; `style: { index: 'x' }` → `style.index`; лишний ключ во внешнем адресе цели (`foo: 1`) → `address.foo`; `block: { file: 'x.c4', index: 0, foo: 1 }` → `block.foo`;<br>– `at: { text: 'x' }` у `styleGroup` → `at.index`; `address.target.index: -1` → `address.target.index`.<br>SDK, CLI с `--project`, batch (`--in-place` и `--output`); файлы и `--output` не тронуты. Краснеет, если `block.index`, guard или смысл цели проверяются раньше read-only, read-only раньше формы, или поле не то. Разводить нельзя, потому что порядок виден только на столкновении двух ошибок в read-only файле. Образец `tests/mutator/project-placement.test.ts` (`block.file` у `updateViewsBlock`); не даёт: target-операции и порядок. · unit · `tests/cli/cli-rule-targets.test.ts` · new · волна
- строка 42 матрицы: INV-5, INV-1, SC-008: batch target-операций.<br>**Стенд.** `buildProgram` (`src/cli/program.ts`) в процессе Vitest над временным каталогом (`mkdtempSync`), свой `run` в файле по образцу `tests/cli/cli-operation-commands.test.ts:328–380`; SDK — `LikeC4Mutator.fromFiles` / `LikeC4Workspace.fromFiles` над теми же строками. **Режимы** (где проверяется эффект на диске): команда по умолчанию (запись на месте) и с `--output <dir>`; `apply --in-place` и `apply --output <dir>`. **Договор вывода** (внешнее ожидание, тела T006/T008): успех — SDK возвращает `{ changedFiles }`; команда без `--json` печатает ровно одну строку `<op>: done` (имя операции в camelCase, например `addViewRuleItem: done`), с `--json` — `{"operation": "<op>", "result": {"changedFiles": [...]}}` (`[]` для no-op); `apply` печатает ровно `Applied <n> mutation(s) successfully`. Отказ — SDK `InvalidWriteError.field`, CLI код 1, пустой stdout, stderr `--<поле>:`, batch `mutations[i].<поле>:`; файлы и каталог `--output` не тронуты. **Помощники:** только `src/cli/program.ts`; общих тестовых помощников нет.<br>– Поздний отказ после операций над двумя файлами — ничего не записано ни в `--in-place`, ни в `--output`.<br>– Удаление цели 0, затем `target: { index: 0 }` правит бывшую цель 1 — литеральный результат.<br>– С `text` удалённой цели → `mutations[1].address.target.text`.<br>Краснеет, если batch пишет частично в одном из режимов или адреса разрешены по началу batch. Образец `tests/cli/cli-apply-references.test.ts`; не даёт: цели. · unit · `tests/cli/cli-rule-targets.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc», `T001` «Public part types, input shape checks and addressing of items, targets and lists»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-targets` «Style and rank target writes» · задача 3 из 5

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-64/spec.md
- план: docs/plan/lc4m-64/plan.md
- тест-план: docs/plan/lc4m-64/tests.md
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

ждёт: `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc», `T001` «Public part types, input shape checks and addressing of items, targets and lists»
блокирует: —

### 4. `test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets` «Тесты: tests/mutator/view-rule-targets.test.ts · волна G-targets» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/mutator/view-rule-targets.test.ts` (репозиторий likec4-mutator): строки 32, 33, 34, 35, 36, 37 матрицы docs/plan/lc4m-64/tests.md.

#### Сделать
- строка 32 матрицы: SC-005, US-5, Scope: в каждом контейнере списка целей add в конец и перед целью, replace, remove. Контейнеры: `style` и `rank` верхнего уровня вида элементов, `style` динамического и deployment-вида, общий стиль `views`-блока, глобальный `style`, стиль `styleGroup`. Эталоны:<br>– чтение целей (`getView`, `listViewsBlocks`, `getGlobals`); остальные цели и тело правила побайтно;<br>– `expectValidViewWrite` с `editedBefore` / `insertedAfter` для намеренно изменённых ссылок;<br>– для вида `computedViews` равно рукописному ожидаемому файлу;<br>– для `views`-блока и глобала — вид-потребитель (вид в блоке; `global style <name>` / `global style <group>`), чей `computedViews` равен рукописному и отличается от исходного;<br>– безымянный вид `{ file, occurrence }` у целей вида;<br>– вставка перед первой целью: `style a, b { }` + add `x` перед `a` → `style x, a, b { }` литерально, без `,,`.<br>Краснеет, если выбран не тот список, запись правит тело правила или вставка перед первой целью даёт двойную запятую. Образец `tests/mutator/views-blocks-write.test.ts`, `tests/mutator/globals-rules.test.ts`; не даёт: адресную правку цели. · unit · `tests/mutator/view-rule-targets.test.ts` · new · волна
- строка 33 матрицы: SC-005, US-5, Contract: выбор списка и цели, отказы на валидном редактируемом контейнере.<br>Выбор:<br>– два стиля одной `styleGroup` различаются `at.index`; не первый стиль группы адресуется без `before`;<br>– `views`-блок с `global style`-ссылкой: `style.index` считает и её; адрес на неё → `style` (add) / `address` (update и remove);<br>– `at: {}` для глобального `style`.<br>Отказы:<br>– `at: { index: 0 }` у глобального `style` → `at`;<br>– `at: {}` у `styleGroup` → `at.index`;<br>– `at.index` вне диапазона групп → `at.index`;<br>– имя, определённое дважды → `name`;<br>– правило не `style` / `rank` → `rule` / `address`;<br>– `block.index` вне диапазона редактируемого файла → `block.index`; неизвестный `block.file` → `block.file`;<br>– `address.target.index` = число непустых целей → `address.target.index` (пустые позиции индекс не занимают);<br>– `before.index` вне диапазона → `before.index`;<br>– несовпавший `text` на каждом уровне: `rule.text` / `address.text`, `style.text`, `at.text`, `address.target.text`, `before.text`;<br>– удаление последней цели → `address.target`.<br>Краснеет, если индекс считает не тот список или пустые позиции, либо guard проверяется не на своём уровне. Образец `tests/mutator/views-blocks-write.test.ts` (адрес общего стиля); не даёт: `at`, уровень `target`. · unit · `tests/mutator/view-rule-targets.test.ts` · new · волна
- строка 34 матрицы: SC-005, US-5, ОСТ-2-1, ОСТ-3-1 (BLOCKER): правило правки списка на целях.<br>– `style a,, b, c { }` без `c` → `a,, b`; замена `c` на `x` → `a,, b, x` (все запятые на месте).<br>– Без `b` пустая позиция остаётся.<br>– Комментарий выжившего: удаление среднего `b` в `style a, b, /* to c */ c { }` → `style a, /* to c */ c { }`; аналог с `// to c` на строке перед `c` — строка комментария и `c` побайтно.<br>– Комментарий удаляемого, отдельно: удаление `b` в `style a, /* to b */ b, c { }` → `style a, c { }`.<br>– Граница: `a,, b` без `a` → `b`, без `b` → `a`; висячая запятая.<br>Контрольные формы `//`:<br>– `style a // to a` + перевод строки + `,, b, { }` без `b` — висячая запятая и тело остаются токенами;<br>– добавление `c` к `style a // to a` + перевод строки + `, { }` — `c` остаётся токеном.<br>Файл парсится, тело правила читается прежним. Краснеет, если тело или запятая уходят в комментарий, замена теряет запятые, комментарий следующей цели уходит с удалённой или граничная пустая позиция осталась. Образец — строка 2 этого плана для элементов; не даёт: `FqnExpressions` и тело `{ }` после списка. · unit · `tests/mutator/view-rule-targets.test.ts` · new · волна
- строка 35 матрицы: SC-005, US-5: проверка записанной цели. Файлы не меняются.<br>– Ровно одно element-выражение: список `a, b`, пустой текст и не цель → `target` (`parseRuleTargets` разбирает список, поэтому «ровно одно» — отдельная проверка); `where`, `with`, relation → `target`.<br>– Неразрешимая ссылка, необъявленный вид или тег → `target`.<br>– В deployment-виде узлы, инстансы, элементы через инстанс и элементы модели принимаются; новая цель `element.kind` / `element.tag` отвергнута.<br>– В `views`-блоке — скоуп файла блока; в глобальном — глобальный скоуп.<br>Краснеет, если проверка цели пропущена или взята не для того места. Образец `tests/mutator/view-styles-write.test.ts` (D213, цели deployment-стиля); не даёт: одну цель списка. · unit · `tests/mutator/view-rule-targets.test.ts` · new · волна
- строка 36 матрицы: ОСТ-3-12, SC-005, US-5, Q11: `rank same` на итоговом списке, на add, update и remove.<br>– `rank same { a.x, a.y }`: add `b.z` → `target`; update на несовместимую → `address.target`; совместимые add и update приняты.<br>– Авторский уже нарушенный `rank same { a.x, a.y, b.z }`: remove `b.z` принят (итоговый список совместим). Remove `a.x` → `address.target` (нарушение остаётся), ничего не записано.<br>– Написанная цепочка против FQN: `api` — это `cloud.api`, `rank same { cloud.db }` + add `api` → `target` (написанные родители `[]` и `[cloud]` различны при общем FQN-родителе). Add `cloud.api` принят.<br>– `rank same { a.x,, a.y, }` с авторской висячей запятой и пустой позицией: цепочки по непустым значениям, совместимая запись принята, несовместимая отвергнута, запятые сохранены.<br>– `rank` без значения и `rank min` не проверяются. Их выпущенный исход: `getView` читает цели как написаны, `computedViews` — как у рукописного файла с тем же текстом.<br>Краснеет, если цепочки сравниваются по FQN или по тексту всего списка, гейт стоит только на add и update, проверка не идёт на итоговом списке или применяется не только к `same`. Образец `tests/mutator/view-rules-update.test.ts` (RS на `rank`-патче); не даёт: remove, висячую запятую и пустые позиции. · unit · `tests/mutator/view-rule-targets.test.ts` · new · волна
- строка 37 матрицы: INV-2, US-6 (байтовая гарантия для новых записей):<br>– no-op цели → `changedFiles: []`;<br>– add, replace и remove цели в CRLF и BOM файлах оставляют байты вне изменённой части;<br>– авторская многострочная `notation` этого `style` верхнего уровня и `title` группы рядом — побайтно прежние.<br>Краснеет, если запись нормализует файл или трогает чужой литерал. Образец `tests/mutator/bom-source-edits.test.ts`; не даёт: цели. · unit · `tests/mutator/view-rule-targets.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Public part types, input shape checks and addressing of items, targets and lists», `T003` «Minimal list edits for item and target lists», `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc», `T002` «Scope-aware rule-part checks and per-value parent chains»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-targets` «Style and rank target writes» · задача 4 из 5

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-64/spec.md
- план: docs/plan/lc4m-64/plan.md
- тест-план: docs/plan/lc4m-64/tests.md
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

ждёт: `T001` «Public part types, input shape checks and addressing of items, targets and lists», `T003` «Minimal list edits for item and target lists», `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc», `T002` «Scope-aware rule-part checks and per-value parent chains»
блокирует: —

### 5. `T009` «Target write guides and CHANGELOG» · task · P1

#### Контекст
This task writes the user guides and the `[Unreleased]` CHANGELOG entry of the nine target operations that T008 ships in the SDK, `apply` and the CLI. It is the next commit of G-targets, by the same executor; the group does not close without it. It closes the documentation side of US-5, INV-5, SC-008 and ОСТ-2-6. Batch id lc4m-15.67.

| CLI and `apply` | Each new operation is an `apply` op with the same fields and options, and a CLI command named after it in kebab-case, with JSON-valued object flags (`--address`, `--rule`, `--at`, `--before`, `--patch`, `--block`, `--style`) and the released `--address.<field>` style for nested fields, as the released operations. In an `apply` op every SDK argument is a field of the op under its SDK name (`at` included) and `opts.before` is the op's `before` field, as in the released batch. Batch errors carry the `mutations[i].` prefix on the same field path. A value inside a recognised shape is rejected on its own field (`patch.where.position`, `patch.where.operator`, `patch.where.value`, `patch.with.style`); only a shape that is none of the listed forms is rejected on `patch.where` or `patch.with`. |
| Errors | `InvalidWriteError` naming the field: `id` and its address fields as released; `rule.index`, `rule.path`, `rule.text`; `at`, `at.index`, `at.text`; `address.index`, `address.path`, `address.text`, `address.item` (removing the last item), `address.item.index`, `address.item.text`, `address.target` (removing the last target, `rank same` on an update or remove), `address.target.index`, `address.target.text`; `before.index`, `before.text`; `block.file`, `block.index`, `style.index`, `style.text`; `type`, `name`; `item`, `target`; `patch`, `patch.kind`, `patch.expression`, `patch.where`, `patch.where.at`, `patch.where.replace`, `patch.where.add`, `patch.where.position`, `patch.where.operator`, `patch.where.value`, `patch.with`, `patch.with.<field>`, `patch.with.style`, `patch.with.style.<field>`, `patch.direction`, `patch.rankSep`, `patch.nodeSep`, `patch.routing`; group titles keep the released `rule.title` and `patch.title`. A rule of the wrong kind for the operation, or a shared style that is a `global style` reference, is rejected on `address` for an update or remove and on `rule` / `style` for an add. A container in a file outside the editable files is rejected on the field and in the order INV-7 fixes: `rule` / `name` for an add and `address` for an update or remove, right after the view or global definition is selected; `block.file` before `block.index` for a `views` block. |

- **INV-5 · Transport parity and batch scope.** SDK, CLI and `apply` accept the same inputs, apply the same checks and report the same field paths. A rejection of any operation of an `apply` batch writes no file, as released; writing the output files after all operations succeeded keeps the released behaviour, including a failure of the file system part-way and a file changed by someone else between load and save, which this feature does not change.

> | SC-005 · US-5 | In each target container of Scope a target is added, replaced and removed, with two styles of one style group and a `views` block holding a `global style` reference telling the lists apart, an authored empty position next to the changed target kept as in US-1, a non-first style of a group addressed without `before`, `at: {}` for a global style, a mismatched `text` at every address level, and an empty `style` patch rejected on `patch.with.style`, through the SDK, the CLI and `apply`; the last target cannot be removed; a written `rank same` is checked on the final list; deployment target rules apply. |

The `patch.with.style` case named in SC-005 belongs to the item patch: T007 and SC-004 own it, and T009 takes no `with` input.

**Input shape checks (one definition, owned by T001 in `src/mutator/part-inputs.ts`; plan.md «Key design decisions»).** One set of functions decides the form of every new input and its field path, before any address or file is touched: part addresses `{ index, text? }` (`item`, `target`, `before`, `at`, the style within a group), `at` for global targets (`{}` for a global style, `{ index, text? }` for a style group; rejection fields as the released `blockStyleAddressAt`: a style-group `at` that is not an object → `at`, `{ text }` or `{}` without `index` → `at.index`, an `at.index` that is not an integer ≥ 0 → `at.index`, a non-string `text` → `at.text`, an unknown key → `at.<key>`; for a global style any key in `at` → `at`, since the only form is `{}`), the global `type` sets of the item ops (`predicateGroup`, `dynamicPredicateGroup`) and the target ops (`style`, `styleGroup`), the item `patch` (empty → `patch`), the `WherePatch` forms (recognised by their keys; a recognised form with a bad value is rejected on that value's field — `patch.where.at`, `.replace`, `.add`, `.operator`, `.position`, `.value`; an unrecognised shape on `patch.where`), and the `WithPatch` (empty → `patch.with`, unknown field → `patch.with.<field>`, non-object or empty `style` → `patch.with.style`, unknown style field → `patch.with.style.<field>`). Composite addresses are checked as one input, never by passing the whole object to a released check that rejects foreign keys (`ruleAddressAt` and `blockStyleAddressAt` reject unknown fields): `compositeAddressShape(value, field, outerKeys, partKey)` requires an object (else `field`), rejects a key outside `outerKeys` plus `partKey` on `field.<key>`, checks the outer projection (the object without `partKey`) with the released rules of its kind — a view rule address `{ index?, path?, text? }` (index or path required → `field.index`, `index` an integer ≥ 0, `path`, `text` a string), a shared-style or global-rule address `{ index, text? }`, a global-style `at` `{}` / style-group `at` as above — and then the nested part `{ index, text? }` on `field.<partKey>` (missing or non-integer or negative `index` → `field.<partKey>.index`, non-string `text` → `field.<partKey>.text`). It covers `address` with `item` (view and global item ops), `address` with `target` (view, `views`-block and global target ops), and the outer inputs `rule`, `style` and `at`. The `views`-block address `block` is a shape too: an object (else `block`), `file` a string (`block.file`), `index` an integer ≥ 0 (`block.index`). The SDK checks it here, before the released `viewsBlockAt`, so `block.index: -1` is rejected on `block.index` in the SDK, the CLI and the batch, even in a read-only file; a well-formed index out of range in a read-only file is rejected on `block.file` by `viewsBlockAt`, which checks the file first. They run before the container selection and before the editable check (INV-7: the input form comes first, as the released `apply` preflight), so a malformed input is rejected on its own field even in a non-editable file. The SDK methods call them first; `validateMutation` calls the same functions through `formChecks`, so the batch reports `mutations[i].<same path>` and the CLI the same path. `--address.<field>` in an error is the CLI's rejection-text form of a nested field (`rejectionText` in `src/cli/encoding.ts`); the CLI flags are the JSON-valued `--address`, `--rule`, `--at`, `--before`, `--patch`, `--block`, `--style`.

**Non-editable file and check order (one definition; lead's decision on the owner's round limit, INV-7 after spec repair 2; plan.md «Key design decisions»).** Every new write runs its checks in this order:
1. input form — the T001 input shape checks (`blocks/input-shapes.md`), as the released `apply` preflight checks the whole file before it reads any source. A malformed input is rejected on its own field even in a non-editable file.
2. container selection;
3. the editable check of the container's file;
4. only then any other address, `text` guard, and value or meaning check.

Per operation family:
- view writes: after `selectWrittenView(id)`, `requireEditable(view file, field)` with `rule` for an add and `address` for an update or remove; then `ruleAt`, the item / target / `before` addresses and their guards;
- global writes: after `globalDefinitionAt(type, name)` (type and duplicate-name checks), `requireEditable(definition file, field)` with `name` for an add and `address` for an update or remove; then the rule / style / target addresses;
- `views`-block writes: the shape of `block` (`file` a string, `index` an integer ≥ 0) is part of step 1, so `block.index: -1` is rejected on `block.index` even in a read-only file; then the released `viewsBlockAt(views, editableFiles, block)`, which rejects a non-editable file on `block.file` before the range of `block.index` (a well-formed index out of range in a read-only file → `block.file`) and before the style, target and value checks.

The released operations keep their released fields and order. In a read-only file, a well-formed input with a stale `text` guard or a bad value is therefore rejected on the container field, never on the guard. A malformed input is rejected on its shape field. The SDK, CLI and batch report the same path.

#### Сделать
- docs/guides/view-rules.md: add target writes for view rules and the global block. Include the non-editable fields and their order.
- docs/guides/views.md: add target writes of shared styles next to the `views`-block style writes. Name `block.file` as the non-editable field.
- docs/guides/batch-mutations.md, docs/guides/cli.md: add the op table rows and the op → command rows. As in T007, `--address.<field>` is the form in which an error names a nested field.
- docs/guides/write-behavior.md: add the rejected-writes rows.
- CHANGELOG.md: under `## [Unreleased]`, add an `### Added` entry for target writes (lc4m-15.67) with the Skein ids of T008, T009 and the foundation tasks.
- Gate (class): every target operation and every rejection field (including `block.file` and `at`) is documented with its SDK name, `apply` op and CLI command; `npm run build` and `npm run lint` are green.

#### Acceptance
- сборка зелёная + смоук (беглая самопроверка).
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not change released ops' decoding, fields or messages.
- Coverage matrix, README and the version are T012.
- Do not change the behaviour, inputs, outputs or error fields of released operations, except the three INV-6 changes owned by T010 (group title with line breaks, `moveViewRule` keeping multiline literals) and T011 (`autoLayout` patch kind of `updateViewRule`).
- Do not change the read projection (`src/query/view-query.ts`, `src/query/likec4-text.ts`) or the released cascade cut (`listItemEdits` in `src/mutator/cascade-ops.ts`).
- Do not run tests in the agent container: unit and mutation runs go through Progon on the test VMs (command — from the project's `## Тестирование` section). `npm run build` and `npm run lint` are run locally and must pass.
- The commit title starts with the Skein id of this task.

#### Зависимости
- ждёт (закрываются раньше): `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-targets` «Style and rank target writes» · задача 5 из 5

#### Источники
- requirements: docs/plan/lc4m-64/spec.md (Contract and invariants, US-5)
- plan: docs/plan/lc4m-64/plan.md#T009
- residuals: ОСТ-2-6 · MAJOR · лимит владельца · этап 2, круг 3 · transport forms: `--at`, `before` in a batch op, error fields inside a recognised shape, `patch.with.style` (Contract, SC-005, SC-008) → носитель: критика плана
- broader context — open as needed: plan.md «Public contract»

ждёт: `T008` «Target writes in the SDK, apply and the CLI for view rules, views-block styles and global styles, with JSDoc»
блокирует: —

## Группа `G-layout-release` «Group titles, autoLayout patch and release 0.23.0» · поток likec4-mutator

Обоснование: Rule-level writes outside item and target lists, then the release pass; the release alone is too small for a group.

### 1. `T010` «Multiline group titles and literal-preserving moveViewRule» · feature · P3

#### Контекст
This task makes a `group` accept a title with line breaks in add, replace and patch, written as one literal with exactly the given line breaks and tabs. It also makes `moveViewRule` keep every multiline literal of the moved rule byte for byte, over its released CST range. These are two of the three INV-6 changes. Only `moveViewRule` changes among the three move paths. It closes US-6, SC-006, ОСТ-2-2, ОСТ-2-3 and the title and move side of ОСТ-2-9. Batch id: lc4m-15.64.

Given an add, replace or patch of a `group`, `title` accepts a string with line breaks. It is written as one string literal whose content is exactly the given string: its line breaks are written as given, and continuation lines are written as given and are not re-indented. This is the one exception to the rule that written text uses the file's line ending: a literal's content is not structure, and LikeC4 joins the lines of a title at `\n` only, so a `\r\n` inside a title would leave a `\r` in the title LikeC4 shows. The released escaping of quotes and backslashes applies. A tab in a title with a line break is written as given, on every line; a title without a line break is written as released, with a tab written as a space. The read is unchanged: a group's `title` reports the title as LikeC4 shows it — common indentation removed only when every non-blank line has it, then trimmed, then the lines split at `\n` and joined with a space, so a continuation's own spaces stay and an authored `\r\n` keeps its `\r` (`'a\r\n  b'` reads as `a\r   b`) — and the rule's `text` reports the literal as written.

Byte guarantee. These writes keep the bytes of every multiline string literal they do not change: the new writes of this feature and the released rule writes on another rule, an item, target, prop or title of a nested rule; `moveViewRule` of the group or of a neighbour, at the same depth and to a different depth; and moving the view into another file by `moveView`, including LF to CRLF and CRLF to LF, which already carries lines that start inside a multiline literal as written. Moving the view into another `views` block of the same file is not covered by this guarantee: it goes through `updateView({ folder })`, which keeps the lines of a literal as written except their line breaks — each LF or CRLF line break inside the literal is written with the file's line ending, as released (OQ-4), while a lone CR inside the literal stays — so a mixed-ending title can gain or lose a `\r` in the title LikeC4 shows. A `moveView` that names the view's own file stays rejected on `file`, as released. The released `moveViewRule` re-indents every line of the moved text and trims a line shorter than the rule's indentation, which can change the title LikeC4 shows; under this feature it keeps the bytes of every multiline string literal in the moved rule and its nested rules — `title`, `notation` and `notes` — in LF and CRLF files, and changes only the structural indentation. This correction of a released operation is recorded in the CHANGELOG. A move the released checks reject (for example because a moved reference would bind to a different target) is rejected as released.

**Acceptance.** A title with a line break is written by add, replace and patch as one literal with exactly the given content, in LF and CRLF files alike; the `group` reads back with LikeC4's single-line form of it (`'a\nb'` reads as `a b`; `'a\n  b'` keeps the continuation's spaces and reads as `a   b`, as LikeC4 shows it), and LikeC4 validation reports no error. The writes of the byte guarantee — `moveViewRule` and a `moveView` into another file (LF to CRLF and CRLF to LF) included — leave every existing multiline literal byte for byte unchanged, for literals written by this feature and for authored ones; `updateView({ folder })` into another block of the same file leaves it byte for byte unchanged when its line breaks match the file's and, with mixed LF/CRLF, writes its LF and CRLF line breaks with the file's line ending and keeps a lone CR, as released (OQ-4); a `moveView` naming the view's own file is rejected on `file` and changes nothing; a view move that the released checks reject because a moved reference would bind to a different target is still rejected and changes nothing. Patching another prop of the group leaves the literal unchanged. `null` removes the title as released.

> | SC-006 · US-6 | A multiline title is written by add, replace and patch, with exactly the given line breaks in an LF and a CRLF file, and reads back as LikeC4's single-line form, the literal and the shown title checked separately (`'a\nb'` → `a b`, `'a\n  b'` → `a   b`, `'  a\n  b'` → `a b`); it and authored multiline `title`, `notation` and `notes` literals, in the moved rule and its nested rules (`title` on groups, `notes` in item `with` blocks, `notation` only on a top-level `style` rule, since a group holds no `style`), survive every write of the US-6 byte guarantee byte for byte, in LF and CRLF files; the three move paths are checked separately: `moveViewRule` (same and different depth) and `moveView` to another file (LF to CRLF and CRLF to LF) keep them byte for byte; `updateView({ folder })` into another block of the same file keeps them byte for byte when their line breaks match the file's, and with mixed LF/CRLF shows the released normalization of LF and CRLF line breaks to the file's line ending, a lone CR kept (OQ-4); a `moveView` naming the view's own file is rejected on `file`; a tab in a title with a line break is kept and a title without one keeps the released tab-to-space; a move the released checks reject still changes nothing. |

> - **INV-6 · Compatibility.** Released operations, read results and error fields are unchanged, except that `moveViewRule` keeps the continuation lines of a string literal as written (US-6). The only widenings of an existing input are the group `title` (US-6) and the `autoLayout` patch kind (US-7).

#### Сделать
- src/mutator/write-checks.ts: in `checkRuleSpec` and `checkRulePatch`, the `group` title check keeps its string-type check and stops rejecting line breaks. The `singleLine` helper stays for every other field.
- src/mutator/codegen.ts: add a title-literal escape. It escapes `\` and `'` as `escapeString` does. For a title with a line break it keeps `\n` / `\r\n` and every tab exactly as given, on every line. A title without a line break goes through the released `escapeString`, so a tab is written as a space (decision of the lead, now in US-6). `generateRule(indent, spec, step, eol)` takes the file's line ending for its structural breaks and uses this escape for a `group` title.
- src/mutator/view-ops.ts: mark `preserveLineEndings` on every edit that carries a multiline group title literal; the structural breaks of those edits are already in the file's line ending. This covers:
  - the `addViewRuleEdits` / `addGroupRuleEdits` insertions (`BodyInsertions` with its `lineEnding` parameter — for a group through the new `forRuleContainer` parameter — the ` {…}` creation for a view without a body included);
  - `replaceViewRuleEdit`;
  - the group `title` replace or insert in `updateViewRuleEdits`.
- src/mutator/body-layout.ts: `BodyInsertions.forRuleContainer(container, members, fullText, indent, lineEnding?)` takes an optional `lineEnding` and passes it to the constructor, as `forBody` / `forViewBody` do. Without it the released behaviour is unchanged (`this.eol` is LF, no `preserveLineEndings`). Only the calls that carry a multiline literal pass `lineEndingOf(fullText)`: `addGroupRuleEdits` and the group destination of `moveViewRuleEdits` (and `forViewBody` there for a view-body destination). The structural lines then use the file's line ending and the literal's own line breaks stay as written. The group-props insertion of `updateViewRuleEdits` does not change.
- src/mutator/rename-ops.ts: export `carriedLines`.
- src/mutator/view-ops.ts: rework `moveViewRuleEdits`.
  - Keep the released moved range `[cst.offset, cst.end)` of the rule and the released `buildRemovalEdit` removal.
  - Build a `DeclarationText` over that range with `carriedLines(fullText, cst.offset, cst.end, ownIndent)`. Do not use `declarationText`: it widens the range to comments above and after the rule.
  - Render it with `renderMovedDeclaration(declaration, innerIndent, eol, fullText)`. Lines that start inside a multiline token are carried verbatim with their source line break; only structural lines are re-indented.
  - Insert with `preserveLineEndings`.
  - Comments outside the rule's CST range keep the released `moveViewRule` behaviour, which is fixed in `moveViewRuleEdits` (`src/mutator/view-ops.ts`) and `buildRemovalEdit` (`src/mutator/cst-helpers.ts`):
    - Source, rule alone on its lines (only indentation before it, only whitespace and optionally a `//` comment after it on its last line): the whole lines are deleted, the trailing `//` comment of its last line included. That comment is not carried to the destination.
    - Source, rule sharing a line with other code: only its range is cut, together with the horizontal whitespace on one side. Line breaks stay; a single space separates code left on both sides.
    - Source, `/* … */` after the closing `}` on the same line: the trailing text is not whitespace or `//`, so only the rule's range is cut and the block comment stays in the source line.
    - Source, comments on lines above the rule: they stay in the source.
    - Destination: only the rule's CST range is inserted, so no outside comment arrives there.
- src/mutator/mutator.ts: pass `lineEndingOf(source)` to `generateRule` in `addViewRule`, `replaceViewRule` and the group paths. `moveViewRule` keeps its released checks (`requireEditable` on `id`, `ruleAt`, `ruleBoundary`, the `writeViewEdits` guard).
- tests/mutator/view-styles-write.test.ts, tests/mutator/view-rules-update.test.ts: replace only the released expectations that reject a group `title` with a line break (`rule.title` with 'one\ntwo', `patch.title` with 'a\nb') with the new accepted results. Keep the neighbouring rejections: a non-string title and a `{ md }` title.
- docs/guides/view-rules.md, docs/guides/write-behavior.md: update the guides.
  - Document multiline group titles, including the tab rule.
  - Document the `moveViewRule` literal guarantee.
  - State that `updateView({ folder })` within one file keeps the released normalisation: LF and CRLF breaks take the file's line ending, and a lone CR stays.
  - Remove "a group title with a line break is rejected" from the list of released checks.
  - The JSDoc of `addViewRule`, `replaceViewRule`, `updateViewRule` and `moveViewRule` ships in this commit too.
- CHANGELOG.md: under `## [Unreleased]`, add:
  - `### Added`: multiline group titles;
  - `### Fixed`: `moveViewRule` keeps multiline literals.

  Both carry lc4m-15.64 and the Skein id of T010.
- Gate (class): `npm run build` and `npm run lint` are green, and each move path is checked separately:
  - `moveViewRule` at the same and at a different depth, and `moveView` to another file (LF → CRLF and CRLF → LF), keep every multiline literal byte-identical where the grammar places it — `title` of a group and its nested groups, `notes` in item `with` blocks, `notation` only on a top-level `style` rule (a group holds no `style`, so a moved group is checked with titles and `notes`, and `notation` is checked by moving the top-level `style` rule itself and by `moveView` to another file), in LF and CRLF files.
  - `updateView({ folder })` into another block of the same file is outside the byte guarantee:
    - literals whose breaks match the file's stay byte-identical;
    - with mixed endings, LF and CRLF breaks take the file's line ending and a lone CR stays, as released.
  - `moveView` naming the view's own file is rejected on `file` and changes nothing.
  - A move that the released checks reject changes nothing.
  - Outside comments follow the explicit released rule above, in the source and at the destination:
    - a rule alone on its line, with a trailing `//` (whole line deleted with the comment);
    - a rule sharing a line (only its range cut);
    - `/* … */` after `}` on the same line (kept in the source);
    - comments above the rule (kept in the source);
    - nothing outside the range arrives at the destination.
  - A CRLF move or add into a group: the added structural lines end in CRLF and the literal keeps its own LF / CRLF bytes.
  - A title with a line break is written with exactly the given content, tabs included. A title without a line break keeps tab → space.
  - The shown title follows the released projection.
  - Patching another prop of the group leaves the literal unchanged.

#### Тесты
- строка 44 матрицы: ОСТ-2-9, INV-6, SC-008: в тесте «rejects multiline ordinary notation and a multiline group title» ожидание `rule.title` для `{ kind: 'group', title: 'one\ntwo' }` заменить минимальным принятым результатом: запись прошла, файл содержит литерал `'one\ntwo'`. Литерал и проекция подробно — строка 46. Соседние отказы остаются без правки: `rule.notation` для `{ txt: 'one\ntwo' }`, `rule.title` для `{ md: 'Group' }`. Контроль без правки — выпущенный однострочный `title` вне группы: `tests/mutator/view-steps-update.test.ts:100` (`patch.title` для `{ txt: 'Invalid\nordinary' }`) проходит в наборе конца волны. Краснеет, если снятие однострочной проверки задело `notation`, `{ md }`-заголовок или однострочный `title` других записей. · unit · `tests/mutator/view-styles-write.test.ts` · fix · волна
- строка 45 матрицы: ОСТ-2-9, INV-6, SC-008: в тесте «group and rank patches with invalid values» ожидание `patch.title` для `{ kind: 'group', title: 'a\nb' }` заменить минимальным принятым результатом (запись прошла, литерал с `\n` в файле). Остальные отказы теста (`patch.opacity`, `patch.value`, `patch.color`, `patch.border`, `patch.targets`) и `patch.notation` для `{ txt: 'a\nb' }` остаются. Краснеет, если снятие проверки задело другие поля `group`-патча. · unit · `tests/mutator/view-rules-update.test.ts` · fix · волна
- строка 46 матрицы: SC-006, US-6, ОСТ-2-3: многострочный `title` группы через `addViewRule`, `replaceViewRule`, `updateViewRule` (`group`-патч) и вложенную `group` в `rules` — в LF и CRLF файле.<br>Литерал — ровно данная строка: `\n` остаётся `\n` и в CRLF файле, данный `\r\n` остаётся `\r\n`, строки продолжения не переотступлены, кавычки и `\` экранированы как выпущено.<br>Чтение отдельно:<br>– `rule.title` — одна строка LikeC4: `'a\nb'` → `a b`, `'a\n  b'` → `a   b`, `'  a\n  b'` → `a b`, `'a\r\n  b'` → `a\r   b`;<br>– `rule.text` — литерал как написан;<br>– `computedViews(...).groups[].title` — тот же показанный заголовок;<br>– `validateLikeC4` без ошибок.<br>Транспорт на выпущенных командах: `add-view-rule --rule '{"kind":"group","title":"a\nb",…}'` и `apply` `addViewRule` пишут тот же литерал, что SDK. Неверная форма (`title: 1`) — `rule.title` в SDK, `--rule.title:` в CLI, `mutations[0].rule.title:` в batch.<br>**Стенд CLI.** `buildProgram` (`src/cli/program.ts`) над временным каталогом, свой `run` по образцу `tests/cli/cli-operation-commands.test.ts:328–380`; режимы — команда по умолчанию и с `--output <dir>`, `apply --in-place` и `apply --output <dir>`. Вывод выпущенных команд не меняется: `addViewRule: done` / `apply` — `Applied 1 mutation(s) successfully`; отказ — CLI код 1, пустой stdout. **Помощники:** `tests/helpers/likec4-model.ts`, `src/cli/program.ts`. <br>Краснеет, если переводы строк литерала приведены к переводу строки файла, продолжение переотступлено, изменено чтение заголовка или транспорт всё ещё отвергает многострочный ввод. Образец `tests/mutator/metadata-multiline.test.ts` (многострочные значения в CRLF); не даёт: заголовок группы и его проекцию. · unit · `tests/mutator/view-rules-group-title.test.ts` · new · волна
- строка 47 матрицы: ОСТ-3-13, SC-006, US-6: табуляции и соседние правки.<br>– Заголовок с переводом строки сохраняет табуляции на каждой строке.<br>– Заголовок без перевода строки пишет табуляцию пробелом (выпущено).<br>– Патч `color` группы оставляет литерал побайтно.<br>– `title: null` снимает заголовок как выпущено.<br>Краснеет, если табуляция в многострочном заголовке заменена, однострочный перестал заменять её или патч соседнего свойства переписал литерал. · unit · `tests/mutator/view-rules-group-title.test.ts` · new · волна
- строка 48 матрицы: ОСТ-3-2 (BLOCKER), ОСТ-2-2, SC-006 (ремонт спеки 2), US-6, Q12: `moveViewRule` хранит байты литералов, только на валидных фикстурах грамматики (`group` держит предикаты, ссылки на глобальные предикаты и группы, но не `style`). В LF и в CRLF файле; литералы с совпадающими и со смешанными переводами строк; строка продолжения короче отступа правила.<br>– Группа с многострочным `title`, вложенной группой с многострочным `title` и `include x with { notes '…многострочно…' }`: перенос на той же глубине, в другую группу (глубже) и из группы на верхний уровень.<br>– `style` верхнего уровня с многострочной `notation`: перенос самого правила на другую позицию верхнего уровня.<br>– Перенос соседа этих правил.<br>– CRLF-файл, перенос в группу с перестройкой границы вставки: целевая группа в компактной форме (`group 'g' { include a }` на одной строке и пустая `group 'g' { }`), вставка разворачивает её тело. Переносимое правило несёт литерал со смешанными LF/CRLF внутри. Два сравнения раздельно: (1) каждая добавленная или перестроенная структурная строка (открытие тела, отступы, закрывающая `}`) кончается `\r\n` — ни одного голого `\n` вне литерала; (2) байты литерала, включая его внутренние `\n` и `\r\n`, равны исходным.<br>Каждый многострочный литерал побайтно прежний; структурные строки переотступлены; короткая строка продолжения не обрезана; LikeC4 показывает тот же заголовок (`computedViews`), `validateLikeC4` без ошибок. Внешние комментарии в той же операции — по правилу строки 49. Краснеет, если выпущенный переотступ применяется внутри литерала или нормализует его перевод строки, или если вставка в группу пишет структурный LF в CRLF-файле (`BodyInsertions.forRuleContainer` без перевода строки файла). Образец `tests/mutator/view-rules-move.test.ts` (`groupTree` `:55–58` — форма дерева заголовков, без байтов литерала); не даёт: многострочные литералы. · unit · `tests/mutator/view-rules-multiline-literals.test.ts` · new · волна
- строка 49 матрицы: ОСТ-3-3, SC-006: `moveViewRule` переносит выпущенный CST-диапазон `[cst.offset, cst.end)`; внешние комментарии — по выпущенному правилу `buildRemovalEdit`. Каждый случай — на правиле с многострочным `title`, в LF и CRLF; ожидаемый текст источника и назначения — руками:<br>– Правило одно на своих строках, после `}` — `// tail`: строки удалены вместе с `// tail`; в назначение он не приходит.<br>– Правило делит строку с другим кодом: вырезан только диапазон с горизонтальным пробелом с одной стороны; переводы строк на месте; между оставшимся кодом один пробел.<br>– `/* tail */` после `}` на той же строке: вырезан только диапазон, `/* tail */` остаётся в строке источника.<br>– Комментарии на строках над правилом остаются в источнике.<br>– Комментарии внутри правила едут с ним; пустая строка внутри правила переносится пустой.<br>– В назначении нет ничего вне диапазона.<br>Краснеет, если перенос расширен до `declarationText` (комментарии над правилом уезжают или дублируются), `// tail` переносится или остаётся, `/* tail */` удаляется, или литерал теряет байты. Образец `tests/mutator/view-rules-move.test.ts` («a rule with a blank line moves with the line empty»); не даёт: комментарии снаружи правила. · unit · `tests/mutator/view-rules-multiline-literals.test.ts` · new · волна
- строка 50 матрицы: ОСТ-3-2 (BLOCKER), ОСТ-2-2, ОСТ-3-14, SC-006, OQ-4: три пути переноса вида, раздельно. Вид держит группу с многострочным `title`, `with { notes }` и `style` верхнего уровня с многострочной `notation`.<br>– `moveView` в другой файл LF → CRLF и CRLF → LF: многострочные литералы (написанные T010 и авторские) побайтно.<br>– `moveView` в собственный файл → `file`, ничего не изменено.<br>– `updateView({ folder })` в другой блок того же файла: литералы с переводами строк файла — побайтно. Со смешанными LF/CRLF внутри литерала LF и CRLF становятся переводом строки файла, одиночный CR остаётся (выпущенная нормализация).<br>– Перенос, который выпущенные проверки отвергают (перенесённая ссылка связалась бы иначе), ничего не меняет.<br>Краснеет, если байтовая гарантия нарушена на `moveView` или нормализация `updateView({ folder })` изменена в любую сторону. Разводить нельзя, потому что спека различает три пути на одних и тех же литералах. Образец `tests/mutator/views-move-file.test.ts`, `tests/mutator/views-folders.test.ts`; не даёт: многострочные литералы и смешанные переводы строк. · unit · `tests/mutator/view-rules-multiline-literals.test.ts` · new · волна
- строка 51 матрицы: SC-006, US-6 «Byte guarantee»: выпущенные записи правил оставляют многострочные литералы соседей побайтно, в LF и CRLF файле. Записи: `addViewRule`, `replaceViewRule`, `updateViewRule`, `removeViewRule` — на другом правиле, на вложенном правиле, на свойстве и на заголовке вложенной группы. Соседи: `title` групп, `notes`, `notation` у `style` верхнего уровня. Краснеет, если `preserveLineEndings` не выставлен на правке, несущей литерал, или выставлен шире. · unit · `tests/mutator/view-rules-multiline-literals.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not change the group title read (`toSingleLine` / `removeIndent` in `src/query/likec4-text.ts`, `src/query/view-query.ts`).
- Do not change `moveViewToBlockEdits`, `moveView` or `updateView({ folder })`: within one file the released normalisation stays (OQ-4 → B), and a `moveView` to the view's own file stays rejected.
- Group titles stay plain strings (no `TextInput`, Q6). The single-line checks stay for every other field.
- Only the two released test expectations named above change; no other released test is edited.
- Do not change the behaviour, inputs, outputs or error fields of released operations, except the three INV-6 changes owned by T010 (group title with line breaks, `moveViewRule` keeping multiline literals) and T011 (`autoLayout` patch kind of `updateViewRule`).
- Do not change the read projection (`src/query/view-query.ts`, `src/query/likec4-text.ts`) or the released cascade cut (`listItemEdits` in `src/mutator/cascade-ops.ts`).
- Do not run tests in the agent container: unit and mutation runs go through Progon on the test VMs (command — from the project's `## Тестирование` section). `npm run build` and `npm run lint` are run locally and must pass.
- The commit title starts with the Skein id of this task.

#### Зависимости
- ждёт (закрываются раньше): —
- блокирует: `T012` «Coverage matrix, README and release 0.23.0»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-layout-release` «Group titles, autoLayout patch and release 0.23.0» · задача 1 из 3

#### Источники
- requirements: docs/plan/lc4m-64/spec.md (US-6, INV-6, Q6, Q12, OQ-4, FOR-PLAN backlog, Changelog)
- plan: docs/plan/lc4m-64/plan.md#T010
- residuals: ОСТ-2-2 · BLOCKER · лимит владельца · этап 2, круг 3 · multiline literals whose line ending differs from the file's: released normalization for a move within one file, bytes kept by `moveViewRule` and a move to another file (US-6, SC-006, OQ-4 → B) → носитель: критика плана
- residuals: ОСТ-2-3 · MAJOR · лимит владельца · этап 2, круг 3 · the shown group title follows the released projection: dedent only when every non-blank line is indented, continuation spaces and `\r` kept (US-6, SC-006) → носитель: критика плана
- residuals: ОСТ-2-9 · MAJOR · лимит владельца · этап 2, круг 3 · released tests whose expectations the three INV-6 changes replace (SC-008) → носитель: критика плана
- broader context (open when needed): plan.md «Key design decisions» (group title, tabs, `moveViewRule`, move paths rows)

ждёт: —
блокирует: `T012` «Coverage matrix, README and release 0.23.0»

### 2. `T011` «autoLayout patch kind of updateViewRule» · feature · P3

#### Контекст
A structured patch of one addressed `autoLayout` rule through `updateViewRule` (`patch.kind: 'autoLayout'`), with token edits in grammar order. This is the third INV-6 change. JSDoc and guides ship in this commit. It closes US-7, SC-007, ОСТ-2-7, ОСТ-2-9 (`autoLayout` side). Batch id lc4m-15.69.

> Given an addressed `autoLayout` rule at the top level of an element, dynamic or deployment view, `updateViewRule` with `patch.kind: 'autoLayout'` patches `direction`, `rankSep`, `nodeSep` and `routing` in place. A value replaces the field; `null` removes `rankSep`, `nodeSep` or `routing`. `direction: null` is rejected on `patch.direction`, and a patch with no field is rejected on `patch`. The final rule must be valid: `nodeSep` requires `rankSep`, so removing `rankSep` while `nodeSep` stays is rejected on `patch.rankSep`, and setting `nodeSep` on a rule without `rankSep` is rejected on `patch.nodeSep` unless the patch sets `rankSep` too. Spacing values are JSON numbers that are whole and between 0 and 9007199254740991 (the largest exact integer), written in plain decimal digits; any other value — negative, fractional, larger, or not a number — is rejected on its field. The released `autoLayout` string input of `updateView` is a separate contract and unchanged. `direction` and `routing` take their grammar keywords. This patch kind exists only for `updateViewRule`; other writes reject it as they reject any unknown patch kind.

> **Acceptance.** The rule reads back with the patched fields; comments and the rule's position are kept, so the last-rule precedence among several `autoLayout` rules is unchanged. Removal of each optional field succeeds, removing `rankSep` and `nodeSep` together succeeds, and removal of `direction` is rejected. The rule's own read (`rules[i].autoLayout`) reports exactly the written fields, `0` included. The view's computed layout keeps LikeC4's rules, which this feature does not change: only the last `autoLayout` rule takes effect, a spacing of `0` is not applied, and a `routing` written in the view body takes precedence over the rule's `routing`. Patching a rule that is not the last leaves the computed layout as it was; patching the last rule changes it as those rules say. `updateView({ autoLayout })` keeps its released behaviour on the last rule.

> | autoLayout patch | `updateViewRule` accepts `{ kind: 'autoLayout', direction?, rankSep?, nodeSep?, routing? }` with `null` for the three optional fields, on an `autoLayout` rule at the address (US-7). Other operations do not take it. |

#### Сделать
- src/mutator/write-checks.ts: add `PATCH_FIELDS.autoLayout = ['kind', 'direction', 'rankSep', 'nodeSep', 'routing']`. The `checkRulePatch` branch for `autoLayout`:
  - a patch with no field besides `kind` → `patch`;
  - `direction` must be a `ViewLayoutDirection` keyword and not null → `patch.direction`;
  - `routing` must be a `ViewRouting` keyword or null → `patch.routing`;
  - `rankSep` / `nodeSep` must satisfy `Number.isSafeInteger(n) && n >= 0` or be null → their field;
  - the final rule (patch over the current fields of the rule) must not have `nodeSep` without `rankSep` → `patch.rankSep` when the patch removes `rankSep`, else `patch.nodeSep`.
  - The released "write it with updateView" rejection goes, because the rule is now patched.
- src/mutator/view-ops.ts: add an `autoLayout` branch of `updateViewRuleEdits` with token edits on the rule's CST. It replaces the direction token. It replaces, inserts or removes the `rankSep` / `nodeSep` numbers right after the direction, written as `String(n)`, and the routing token at the end. Grammar order, comments and the rule's position are kept.
- src/mutator/mutator.ts: `updateViewRule(id, address, patch: ViewRuleUpdatePatch)` takes the T001 type and reaches the `autoLayout` branch through its released path: address, `checkRulePatch`, `writeViewEdits`. `updateViewsBlockStyle` and `updateGlobalRule` keep `ViewRulePatch`, so the SDK types do not let them take the kind. The JSDoc ships in this commit.
- src/mutations-file.ts: widen `UpdateViewRuleMutation.patch` to `ViewRuleUpdatePatch`; `UpdateViewsBlockStyleMutation`, `UpdateGlobalRuleMutation` and every other op keep their released types and checks.
- src/mutations-file.ts: per-op patch-kind sets. `updateViewRule` accepts `autoLayout` with its four optional fields. `updateViewsBlockStyle` and `updateGlobalRule` keep the released kind sets, so `autoLayout` stays an unknown kind there, on the released field.
- docs/guides/view-rules.md, docs/guides/batch-mutations.md: document the `autoLayout` patch, the rule read versus the computed layout, and that `updateView({ autoLayout })` is unchanged.
- docs/guides/write-behavior.md: in the rule-writes row of the rejected-writes table (today line 247, "`autoLayout` is written with `updateView`"), state the new contract. `addViewRule` and `replaceViewRule` still reject an `autoLayout` rule (written with `updateView`). `updateViewRule` patches an existing `autoLayout` rule with the US-7 rejections.
- CHANGELOG.md: under `## [Unreleased]`, add an `### Added` entry for the `autoLayout` patch, with lc4m-15.69 and the Skein id of T011.
- If a released test expects `updateViewRule` on an `autoLayout` rule to be rejected, replace only that expectation with the new result. Keep the `addViewRule` / `addViewsBlockStyle` rejections of an `autoLayout` rule.
- Gate (class): `npm run build` and `npm run lint` are green, and:
  - on any top-level `autoLayout` rule, each field is set and replaced, and each optional field is removed, alone or `rankSep` together with `nodeSep`;
  - every invalid value and every invalid final state is rejected on its field;
  - two observations are made separately, on a rule that is not the last and on the last rule:
    - the rule's own read (`rules[i].autoLayout`) reports exactly the written fields, `0` and 9007199254740991 included;
    - the computed layout (`computedViews` in `tests/helpers/likec4-model.ts`: computed `autoLayout` and `routing`) changes only when the last rule is patched. A written `0` spacing is not applied. A `routing` written in the view body takes precedence over the rule's `routing`. Removing the last rule's `routing` leaves the computed `routing` that LikeC4's rules give;
  - `updateViewsBlockStyle` and `updateGlobalRule` reject the kind at the type level (`tests/types/view-contract.ts`) and at the input of the SDK, the CLI and `apply`.
- tests/types/view-contract.ts: extend the compile-time contract started by T001. `updateViewRule` accepts a `ViewRuleUpdatePatch` with `kind: 'autoLayout'`; `updateViewsBlockStyle` and `updateGlobalRule` do not accept it (`@ts-expect-error` assertions). `npm run lint` checks it with `tsc -p tests/types`.

#### Тесты
- строка 52 матрицы: SC-007, US-7, INV-4: `updateViewRule` с `patch.kind: 'autoLayout'` на правиле верхнего уровня вида элементов, динамического и deployment-вида.<br>– Set и replace: `direction`, `rankSep`, `nodeSep`, `routing`.<br>– Remove: `rankSep`, `nodeSep`, `routing` по одному и `rankSep` с `nodeSep` вместе.<br>Литеральный текст в порядке грамматики; комментарии и позиция правила сохранены. Верхняя граница, положительный случай: `rankSep: 9007199254740991, nodeSep: 9007199254740991` пишется десятичными токенами `9007199254740991` (не `9.007199254740991e+15`), `getView(id).rules[i].autoLayout` — ровно `{ direction, rankSep: 9007199254740991, nodeSep: 9007199254740991 }`; то же для `0`. Краснеет, если порядок токенов нарушен, число записано не десятичными цифрами, лимит меньше контрактного или правило перемещено. Образец `tests/mutator/view-rules-update.test.ts` (row 25, патч на месте); не даёт: `autoLayout`. · unit · `tests/mutator/view-rules-autolayout.test.ts` · new · волна
- строка 53 матрицы: SC-007, US-7: отказы, файлы не меняются:<br>– `direction: null` → `patch.direction`;<br>– патч без поля → `patch`;<br>– снятие `rankSep` при сохранённом `nodeSep` → `patch.rankSep`;<br>– `nodeSep` без `rankSep` → `patch.nodeSep`; с `rankSep` в том же патче — принято;<br>– `-1`, `1.5`, `9007199254740992`, `'10'`, `NaN` → своё поле;<br>– неизвестное ключевое слово `direction` / `routing` → своё поле;<br>– `autoLayout`-патч на правиле другого вида и чужой патч на `autoLayout`-правиле → `patch.kind`.<br>Краснеет, если итоговое правило не проверяется на `nodeSep` без `rankSep` или граница числа другая. · unit · `tests/mutator/view-rules-autolayout.test.ts` · new · волна
- строка 54 матрицы: ОСТ-3-8, ОСТ-2-7, SC-007: в одном и том же вызове `updateViewRule` два независимых наблюдения — точный `getView(id).rules[i].autoLayout` и `computedViews` вида. Вид с двумя `autoLayout`; `routing` правил и `routing` тела вида различны.<br>– Патч не последнего (`rankSep: 120`): его `rules[i].autoLayout` = `{ direction, rankSep: 120, … }` ровно; `computedViews` (`autoLayout`, `routing`) равен исходному.<br>– Патч последнего тем же входом: `rules[i].autoLayout` ровно записанное; `computedViews` равен рукописному файлу с ожидаемым текстом правила и отличается от исходного.<br>– `rankSep: 0` у последнего: чтение — ровно `0`; `computedViews` равен рукописному файлу с `0` и отличается от рукописного с положительным `rankSep`.<br>– `routing` в теле вида главнее `routing` правила.<br>– Снятие `routing` у последнего правила, где он был виден: `computedViews` — как у рукописного файла без него.<br>– `updateView({ autoLayout })` по-прежнему правит последнее правило.<br>Краснеет, если патч не записан (не последний), правит не адресованное правило или меняет позицию правила. Образец `tests/mutator/view-rules-move.test.ts` («moves an autoLayout rule: the last one written is what LikeC4 uses»); не даёт: поля `rankSep` / `nodeSep` / `routing`. · unit · `tests/mutator/view-rules-autolayout.test.ts` · new · волна
- строка 55 матрицы: ОСТ-3-11, US-7, INV-6: только `updateViewRule` принимает вид `autoLayout`, на выпущенных полях, ничего не записано:<br>– `updateViewsBlockStyle(block, address, { kind: 'autoLayout', … })` → `patch.kind`;<br>– `updateGlobalRule('styleGroup', name, address, { kind: 'autoLayout', … })` → `rule.kind`;<br>– `addViewRule` и `replaceViewRule` с входным spec `kind: 'autoLayout'` → `rule.kind`.<br>Выпущенный `replaceViewRule` по-прежнему выбирает существующее `autoLayout`-правило и заменяет его поддержанным видом (контроль). Краснеет, если `PATCH_FIELDS.autoLayout` открыл вид другим операциям. · unit · `tests/mutator/view-rules-autolayout.test.ts` · new · волна
- строка 56 матрицы: INV-5, ОСТ-3-11, SC-007, SC-008: транспорт `autoLayout`-патча.<br>– `update-view-rule --patch '{"kind":"autoLayout",…}'` и `apply` пишут те же файлы, что SDK; `{ changedFiles }` и вывод — ровно по договору выше.<br>– Отказы (`rankSep: -1`, `direction: null`, `nodeSep` без `rankSep`) — одно поле в SDK, CLI (`--patch.rankSep:`) и batch (`mutations[0].patch.rankSep:`).<br>– `update-views-block-style` (`--patch` с `kind: 'autoLayout'`) → `--patch.kind:`; `update-global-rule` (`--rule`) → `--rule.kind:`; их `apply`-операции → `mutations[0].patch.kind:` / `mutations[0].rule.kind:`.<br>**Стенд.** `buildProgram` (`src/cli/program.ts`) над временным каталогом, свой `run` по образцу `tests/cli/cli-operation-commands.test.ts:328–380`. **Режимы:** команда по умолчанию и с `--output <dir>`; `apply --in-place` и `apply --output <dir>`. **Договор вывода** выпущенной `update-view-rule` не меняется: без `--json` — ровно `updateViewRule: done`, с `--json` — `{"operation": "updateViewRule", "result": {"changedFiles": [...]}}`; `apply` — ровно `Applied <n> mutation(s) successfully`. Отказ — CLI код 1, пустой stdout, файлы и `--output` не тронуты. **Помощники:** только `src/cli/program.ts`. <br>Краснеет, если наборы видов патча в `mutations-file.ts` общие для всех операций или CLI декодирует иначе SDK. Разводить нельзя, потому что предмет — одинаковость в трёх транспортах. Образец `tests/cli/cli-operation-commands.test.ts` (row 25 `update-view-rule`); не даёт: `autoLayout`. · unit · `tests/cli/cli-autolayout-patch.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-64/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not change `updateView({ autoLayout })`, `checkAutoLayout` or the computed-layout code: LikeC4's last-rule, `0`-spacing and view-body `routing` rules stay as they are.
- Do not add `autoLayout` to `RULE_PATCH_FIELDS` as shared by every op, and do not widen `ViewRulePatch`.
- Do not change the behaviour, inputs, outputs or error fields of released operations, except the three INV-6 changes owned by T010 (group title with line breaks, `moveViewRule` keeping multiline literals) and T011 (`autoLayout` patch kind of `updateViewRule`).
- Do not change the read projection (`src/query/view-query.ts`, `src/query/likec4-text.ts`) or the released cascade cut (`listItemEdits` in `src/mutator/cascade-ops.ts`).
- Do not run tests in the agent container: unit and mutation runs go through Progon on the test VMs (command — from the project's `## Тестирование` section). `npm run build` and `npm run lint` are run locally and must pass.
- The commit title starts with the Skein id of this task.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Public part types, input shape checks and addressing of items, targets and lists»
- блокирует: `T012` «Coverage matrix, README and release 0.23.0»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-layout-release` «Group titles, autoLayout patch and release 0.23.0» · задача 2 из 3

#### Источники
- requirements: docs/plan/lc4m-64/spec.md (US-7, INV-6, Q7)
- plan: docs/plan/lc4m-64/plan.md#T011
- residuals: ОСТ-2-7 · MAJOR · лимит владельца · этап 2, круг 3 · the rule's own `autoLayout` read versus the computed layout (`0` spacing, view-body `routing`) (US-7, SC-007) → носитель: критика плана
- residuals: ОСТ-2-9 · MAJOR · лимит владельца · этап 2, круг 3 · released tests whose expectations the three INV-6 changes replace (SC-008) → носитель: критика плана
- broader context — open as needed: plan.md «Key design decisions» (autoLayout rows)

ждёт: `T001` «Public part types, input shape checks and addressing of items, targets and lists»
блокирует: `T012` «Coverage matrix, README and release 0.23.0»

### 3. `T012` «Coverage matrix, README and release 0.23.0» · chore · P3

#### Контекст
The release pass for 0.23.0. The grammar coverage matrix and the README describe the shipped contract, the `[Unreleased]` entries become the 0.23.0 section, and the package version moves to 0.23.0. Closes SC-008 (documentation part), Q9 and ОСТ-2-10 (traceability of the round-3 edits). Batch ids lc4m-15.64…lc4m-15.69.

> - The guides and the grammar coverage matrix for the shipped contract; release 0.23.0.

> - Q9 → A: release 0.23.0; coverage matrix updated to the implemented operations; released contracts kept.

> | SC-008 · INV-1, INV-2, INV-3, INV-4, INV-5, INV-6, INV-7 | Every new operation has SDK, CLI and `apply` coverage with identical field paths; a late batch rejection after earlier operations on several files leaves every source and the output location unchanged; a batch addressing by index after an earlier removal behaves as INV-1 states; for each role of INV-7 — element and deployment references, `navigateTo`, element and relationship kinds in both connector forms and in leaves, tags, custom colors, `iconColor` and library icons in `icon`, deployment node kinds — the released rename, move and remove (default and cascade) outcomes hold for names written by the new writes in views, global groups and `views` blocks, including the removal of an emptied rule and `group` by a cascade, the protection of a view's last content and of a global definition, and a bound workspace with a shared file; an address in a non-editable file is rejected on its field in all three transports; released operations' tests pass unchanged, except expectations of the three INV-6 changes, which are replaced by the new results while the neighbouring rejections stay tested (a single-line title check for other writes, `title` with a line break outside a group); the guides and the coverage matrix describe the shipped contract and `npm run lint` passes. |

#### Сделать
- docs/likec4-coverage.md: update the header version to 0.23.0. Update the rows that the new writes change to the operations that now write them:
  - `ViewRuleGroup` title (line breaks);
  - `ViewRuleAutoLayout` and its rankSep / nodeSep / routing sub-rows;
  - `Expressions` / `FqnExpressions` / `FqnExpr`;
  - the `Where*` rows and `EqOperator`;
  - `MetadataFilterValue`;
  - `CustomElementProperties` / `CustomRelationProperties`;
  - the `with` sub-rows of `ElementStringProperty`, `RelationStringProperty`, `StyleProperty` and `RelationshipStyleProperty`.
  - Rows are rated by the shipped operations only.
- README.md: replace «What's new in 0.22.0» with «What's new in 0.23.0», with lines and guide links for item writes, condition and `with` edits, target writes, multiline group titles and the `autoLayout` patch.
- Barrier, before any edit: T010 and T011 are closed (tree edges), and T007 and T009 are closed in Skein (no tree edge: the skeleton format allows a group's external edges only to foundation tasks). The `[Unreleased]` entries of all four are present in `CHANGELOG.md`. If any of this fails, stop and report to the lead; do not write the release.
- CHANGELOG.md: add `## [0.23.0] - <release date>` under `## [Unreleased]`, holding every entry written by T007, T009, T010 and T011 with all their task ids kept.
- package.json, package-lock.json: set version 0.23.0.
- Gate (class): every coverage row touched by the batch names the shipped operations; `npm run lint` (with the grammar-rule check of the matrix) and `npm run build` are green.

#### Acceptance
- сборка зелёная + смоук (беглая самопроверка).
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not create the git tag or publish; the release itself is the lead's step.
- Do not rewrite guide sections owned by T007, T009, T010 and T011; fix only links and the README.
- Do not change the behaviour, inputs, outputs or error fields of released operations, except the three INV-6 changes owned by T010 (group title with line breaks, `moveViewRule` keeping multiline literals) and T011 (`autoLayout` patch kind of `updateViewRule`).
- Do not change the read projection (`src/query/view-query.ts`, `src/query/likec4-text.ts`) or the released cascade cut (`listItemEdits` in `src/mutator/cascade-ops.ts`).
- Do not run tests in the agent container: unit and mutation runs go through Progon on the test VMs (command — from the project's `## Тестирование` section). `npm run build` and `npm run lint` are run locally and must pass.
- The commit title starts with the Skein id of this task.

#### Зависимости
- ждёт (закрываются раньше): `T010` «Multiline group titles and literal-preserving moveViewRule», `T011` «autoLayout patch kind of updateViewRule»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-layout-release` «Group titles, autoLayout patch and release 0.23.0» · задача 3 из 3

#### Источники
- requirements: docs/plan/lc4m-64/spec.md (Scope, Q9, SC-008)
- plan: docs/plan/lc4m-64/plan.md#T012
- residuals: ОСТ-2-10 · MAJOR · лимит владельца · этап 2, круг 3 · правка последнего круга без критики: all round-3 edits of US-1…US-7, INV-3, INV-7, Contract and SC-001…SC-008 → носитель: критика плана

ждёт: `T010` «Multiline group titles and literal-preserving moveViewRule», `T011` «autoLayout patch kind of updateViewRule»
блокирует: —
