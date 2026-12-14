# Дерево задач lc4m-67 — вид для чтения

Сводка задач реализации и проверок.

## Группа `G-import-contract` «Import write inputs and reference policies» · поток likec4-mutator

Обоснование: Foundation of both writes: one definition of the input shapes (US-4, INV-6) and of the reference policies INV-3a, INV-3b and D9 with the selected-interpretation hook (F-1, F-2, F-3). The write group depends on it only.

### 1. `T001` «Import write input types and shared shape checks» · task · P0

#### Контекст
The input contract of the two new import writes: the patch and selector types and one definition of every shape check (the first phase of US-4) that the SDK and `validateMutation` both call, so the three surfaces refuse a malformed input on the same field (US-5, SC-003, SC-008, SC-009). The released address shape of `removeImport` / `removeLibraryIcon` in `apply` and the CLI moves into the shared check without a change of fields (SC-011).

**Acceptance.**
- A valid selector with an empty patch, or with values equal to the occurrence's current provider and name, changes nothing and returns `changedFiles: []`. The selector is still validated.
- A missing patch, a patch that is not an object (including `null` and arrays), an unknown patch key, and a patch value that is not a string are rejected before any check of the model: on `patch` for the container, on `patch.<key>` for a key.
- The checks run in two phases and the first failure is reported. On the CLI each JSON flag is decoded first, and a flag that is not valid JSON is refused on that flag before any other check.
  - Shape, before the model is read. `updateImport`: the selector (an address of another kind or a malformed nested key on the nested field, as `removeImport` reports `address.kind`; a missing or mistyped `project`, `name` or `file` on that field; an address together with field selectors on `address`), then the patch. `addImport` with `into`: `project`, then `name`, then the shape of `into` (an icon or other non-import address on `into.kind`, a malformed nested key on that key), then `file` given for another file than `into` names (`file`), then `form` (`form`).
  - Model, in this order: no bound project (`address` or `name` for `updateImport`, `into` for the append); selection (a well-formed address with no current match on `address` or `into`; no match or several matches for the field selector on `name`); a read-only file (`address` or `into` for an address, `file` for the field selector, as `removeImport` reports it); the provider match of `into` (`project`); membership; syntax of the edited file; references.
  - With a stale address and a malformed patch the patch is reported.
- Any refusal leaves every source unchanged. A successful write changes the occurrence's file only and returns it in `changedFiles`.
- Addresses follow the released source-address rules unchanged: an address issued by this mutator carries the revision of its file and is current only at that revision; an address from another instance or without a revision matches by the file's content, so it matches again when the file's text is restored exactly. A write to another file leaves an address usable; a no-op does not change the revision.
- In `apply` the operations run in order on one model, and a refusal of any operation publishes nothing: an operation whose address no longer matches because an earlier operation of the same batch changed its file's text is refused on its indexed field (`mutations[i].address` or `mutations[i].into`), and the batch ends without publishing the earlier operations and without success lines. Errors of writing the output keep their released behaviour, including what the batch guide documents for a failed physical write.
- Selection failures (no bound project, no match, several matches, read-only file) are refused as `removeImport` refuses them, on the selector fields.

| Surface | Change |
|---|---|
| `addImport(options)` | optional `into: SourceAddress` (kind `import`); `form` with `into` refused |
| `updateImport(selector, patch)` | new; selector as `removeImport`; patch `{ project?: string, name?: string }`; returns `{ changedFiles }` |
| `apply` | `addImport.into`; op `updateImport` with `address` or `project`/`name`/`file`, and `patch` |
| CLI | `add-import --into <json>`; `update-import` with `--address <json>` or `--provider`/`--name`/`--file`, and `--patch <json>` |
| Errors | `InvalidWriteError` with fields `into` (and its nested keys), `project`, `name`, `file`, `form`, `address` (and its nested keys), `patch`, `patch.project`, `patch.name`; reference refusals are on `into` for the append, `patch.name` when the name changes and `patch.project` otherwise, and carry related locations as `removeImport` does |

- `into` and `file` name different files → refused on `file`. `into` with `form` → refused on `form`.
- `into` addresses an occurrence of another provider than `project` → refused on `project`.
- `into` is stale after an edit of its file or belongs to another project → refused on `into`; `into` is an icon address → refused on `into.kind`.

#### Сделать
- src/mutator/import-ops.ts: types `UpdateImportSelector` (= the released `RemoveImportSelector`) and `ImportPatch { project?: string; name?: string }`. The `into` field of `AddImportOptions` is NOT added here: it is added by T003 together with its `MUTATION_FIELDS` entry, because the operation table is tied to the interface at compile time.
- src/mutator/import-ops.ts: `checkSourceAddressShape(value: unknown, field: string, kind: SourceAddress['kind'])` — the address rules of `occurrenceSelector` (`src/mutations-file.ts`) moved here, throwing `InvalidWriteError` with the same fields and the same detail texts: not an object → `<field>` ('source address object'); unknown key → `<field>.<key>`; `kind` other than `kind` → `<field>.kind`; `project`, `file` strings; `offset` and `end` non-negative safe integers, `end` after `offset` → `<field>.end`; `fingerprint` 64 lowercase hex; `revision` object ('revision object'), its unknown key, `issuer` string, `version` non-negative safe integer.
- src/mutator/import-ops.ts: `checkAddImportIntoShape(options: unknown)`, called only when `into !== undefined`, in this order: `project` is a string (`project`); `name` is a string (`name`); `checkSourceAddressShape(into, 'into', 'import')` (`into`, `into.<key>`, an icon address on `into.kind`); `file`, when given, is a string naming the same file as `into.file`, both compared with the host separator (`sep` of `node:path`) read as `/` (`file`); `form` given at all (`form`). With `file` and `form` both conflicting, `file` is reported.
- src/mutator/import-ops.ts: `checkImportSelectorShape(selector: unknown)` — the `removeImport` rules of `occurrenceSelector` for kind `import`: without `address`, `project` string (`project`), `name` string (`name`), optional `file` string (`file`); with `address` and any of `project` / `name` / `file` → `address` ('supply an address or a name selector'); then `checkSourceAddressShape(address, 'address', 'import')`.
- src/mutator/import-ops.ts: `checkImportPatchShape(patch: unknown)` — missing, `null`, an array or another non-object → `patch`; a key other than `project` / `name` → `patch.<key>`; a value that is not a string → `patch.<key>`. An empty object passes.
- src/mutations-file.ts: `occurrenceSelector` keeps its non-address branch; its address branch calls `checkSourceAddressShape(m.address, 'address', kind)` through `formChecks(op, path, …)`, so `removeImport` and `removeLibraryIcon` keep their released fields (`mutations[i].address.kind`, `…address.revision.version`, …) and the details their tests read ('source address object', 'revision object', 'supply an address or a name selector').
- src/index.ts: export the types `ImportPatch` and `UpdateImportSelector`.
- Gate (class), reachable by this commit alone: `npm run build` and `npm run lint` green; the released transport tests of `removeImport` / `removeLibraryIcon` address shapes (fields and detail fragments), which now run through the extracted `checkSourceAddressShape`, pass unchanged (SC-011). The new checks get no direct tests here (TEST_GUIDELINES part I §5): their fields and order are part of the gates of T003 (`into`) and T005 (selector and patch), which introduce the product calls.

#### Acceptance
- сборка зелёная, поставляемый путь существует; числовой таблицы, `## Прогон` и метки `tests` нет. Поставляемые пути: `src/mutator/import-ops.ts`, `src/mutations-file.ts`, `src/index.ts`.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not change the released SDK `removeImport` / `addImport` paths: they call none of the new checks (INV-5).
- Do not add `into` to `AddImportOptions`, `updateImport` to `Mutation` or to `MUTATION_FIELDS` (T003, T005).
- No model reads in any shape check: they see only the input.

#### Зависимости
- ждёт (закрываются раньше): —
- блокирует: `T003` «addImport with into in the SDK, apply and the CLI», `T005` «updateImport in the SDK, apply and the CLI», `test:likec4-mutator:tests/cli/cli-project-transport.test.ts@G-import-contract` «Тесты: tests/cli/cli-project-transport.test.ts · волна G-import-contract», `test:likec4-mutator:tests/cli/cli-project-writes.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-writes.test.ts · волна G-import-writes»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-contract` «Import write inputs and reference policies» · задача 1 из 5

#### Источники
- требования: docs/plan/lc4m-67/spec.md (Terms, US-4, US-5, Integration points and contracts, Edge cases, SC-003, SC-008, SC-009, SC-011) + нормативное ядро: INV-5, INV-6
- план: docs/plan/lc4m-67/plan.md#T001
- хвосты: ОСТ-2-3 · MAJOR · лимит владельца · этап 2, круг 3 · refusal fields and their order on the three surfaces (US-4, SC-003, SC-008, SC-009), правка последнего круга без критики → носитель: критика плана
- нужно шире — открывай по ходу: `src/mutations-file.ts` · `occurrenceSelector`, `formChecks`, `mutationFieldPath`; `tests/cli/cli-project-transport.test.ts` (released address-shape table)

ждёт: —
блокирует: `T003` «addImport with into in the SDK, apply and the CLI», `T005` «updateImport in the SDK, apply and the CLI», `test:likec4-mutator:tests/cli/cli-project-transport.test.ts@G-import-contract` «Тесты: tests/cli/cli-project-transport.test.ts · волна G-import-contract», `test:likec4-mutator:tests/cli/cli-project-writes.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-writes.test.ts · волна G-import-writes»

### 2. `test:likec4-mutator:tests/cli/cli-project-transport.test.ts@G-import-contract` «Тесты: tests/cli/cli-project-transport.test.ts · волна G-import-contract» · task · P0 · метки: tests

#### Контекст
Тесты файла `tests/cli/cli-project-transport.test.ts` (репозиторий likec4-mutator): строки 40 матрицы docs/plan/lc4m-67/tests.md.

#### Сделать
- строка 40 матрицы: SC-011, INV-5, INV-6 (форма адреса в транспорте): таблицы C10 — поля `mutations[i].address.*` и тексты `source address object`, `revision object`, `supply an address or a name selector` для `removeImport` и `removeLibraryIcon` — без изменений после переноса в `checkSourceAddressShape`. Краснеет, если перенос сменил поле или текст · unit · `tests/cli/cli-project-transport.test.ts` · fix · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Import write input types and shared shape checks»
- блокирует: `test:likec4-mutator:tests/cli/cli-project-transport.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-transport.test.ts · волна G-import-writes»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-contract` «Import write inputs and reference policies» · задача 2 из 5

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-67/spec.md
- план: docs/plan/lc4m-67/plan.md
- тест-план: docs/plan/lc4m-67/tests.md
- разбор строк: docs/plan/lc4m-67/tests-rationale.md

ждёт: `T001` «Import write input types and shared shape checks»
блокирует: `test:likec4-mutator:tests/cli/cli-project-transport.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-transport.test.ts · волна G-import-writes»

### 3. `T002` «Import reference policies and the selected-interpretation comparison hook» · task · P0

#### Контекст
Files: `src/mutator/import-references.ts` (new), `src/mutator/mutator.ts`, `src/query/relation-extends.ts`, `src/query/workspace-index.ts`. One definition of the reference policies of the two writes — INV-3a for the append (US-1, D8), INV-3b and the `extend` applicability of D9 for the replacement (US-2, US-3) — and the hook that lets the replacement run its own comparison in the selected interpretation in place of the released one, while every other write and every other interpretation keep the released comparison (FOR-PLAN F-1, F-2, F-3). Consumed by T003 (INV-3a) and T005 (INV-3b, D9); their tests (SC-001, SC-004, SC-006, SC-007) observe it.

- **Declaration** — one `import … from '<provider>'` statement. **Braced** form: the names are inside `{ }`. **Bare** form: the names are written without braces; a declaration with one bare name is a bare list of one item. The released reads report the braced form as `list` and the bare form as `single`; this contract keeps that reporting. A declaration can carry two optional terminators: `;` after its name list (inside the braces in the braced form) and `;` after the provider.
- **Occurrence** — one written name of a declaration, as `listImports` reports it, with its source address.
- **Provider** — the project a declaration names; **root** — the provider's top-level model element an occurrence names.
- **Interpretation** — the model of one loaded project. The occurrence's file is editable only in the selected project, and the released ownership rules give an editable file exactly one reading project, so the write changes one interpretation: the selected project's. A file other projects read is never editable (Scope).
- **Import-item reference** — the written name of an import occurrence itself, as a reference to the provider's root. It is the subject of the write, not a reference that uses the import: its new target is decided by the membership checks (INV-2), and the reference policies (INV-3a, INV-3b) apply to every other written reference, including the names of other import occurrences.
- **Binding of a reference** — the import occurrence a resolved reference reaches, as the reads report it. A reference is bound to an occurrence when its resolution goes through that occurrence, wherever the reference is written: directly in the occurrence's file, through the scope of a view of an imported element (`view of remote { include api }`, including views that inherit that scope through `extends` from another file), or through a deployment instance of an imported element (`instanceOf remote`, then `deployed.api` in another file).
- **Relative path** — for a reference bound to an occurrence, the part of its fully resolved logical target below the occurrence's root (`@p.remote.backend.api` has the relative path `backend.api`, whether the reference is written `remote.backend.api` or the shortened `remote.api`). The root itself has an empty relative path. A deployment reference resolves to a named deployment instance and that instance's logical element; the instance is part of its target identity, and the relative path applies to the logical element.
- **Live reference** — a reference of the interpretation, other than the selected import-item reference, that resolves before the write.
- **Visible local name** — a name the file resolves before its imports: a name of the file's document scope or a top-level model element of the selected project. A local name shadows an import of the same name.

- **INV-1 · No canonicalization.** A write changes only the selected declaration and, for US-3 on a longer list, inserts one new declaration after it. Every other declaration, comment and blank line of the file keeps its bytes.
- **INV-2 · Membership.** Every new or changed occurrence names a loaded provider other than the selected project, and a unique root of that provider; its name is written once among the file's imports, whether or not the write changes the name; the file is editable; after the write the occurrence resolves to the provider's root. These are the released `addImport` checks.
- **INV-3a · Append references.** In the affected interpretation, for every reference other than the new import-item reference: a reference resolved before keeps its target and binding; a reference that did not resolve before may start resolving through the new occurrence. A violation is refused on `into` with the reference's project and location.
- **INV-3b · Replacement references.** In the affected interpretation, for every reference other than the selected import-item reference, wherever it is written: a reference bound to the selected occurrence before the write is bound to the replaced occurrence after it, with the same relative path, and its target identity changes only by the provider (a deployment target keeps its instance); every other reference keeps its target and binding, and a reference that did not resolve before, or was ambiguous, still does not resolve. The set of written relationships each unchanged `extend` relationship block applies to stays the same (D9). A violation is refused with the reference's or block's project and location. A changed name admits no bound reference (US-2).
- **INV-4 · Atomicity.** A refused call, or an `apply` batch with a refused operation, publishes nothing. Errors of the physical write of a batch's output keep the released behaviour.
- **INV-5 · Released behaviour.** `addImport` without `into`, `removeImport`, `listImports` and the reference policy of every other write behave as in 0.24.0.
- **INV-6 · Transport parity.** The SDK, `apply` and the CLI accept the same inputs, produce the same text and refuse on the same fields.
- **INV-7 · Comment preservation.** No comment of the edited file is lost or moved into another declaration.

| # | Decision | Source |
|---|---|---|
| D1 | The append target is chosen by an occurrence address, not by form or by a changed default | Q1 |
| D2 | A one-item bare declaration is a bare list and can be extended | Q2 |
| D3 | Replacement is a separate operation with `removeImport`'s selector and a `{ project?, name? }` patch | Q3 |
| D4 | References keep their spelling; targets may change only through the replaced occurrence, with the same relative path of the full target identity | Q4 |
| D5 | The replacement's binding checks cover every reference of the affected interpretation, wherever it is written, and refuse capture of references the occurrence did not bind | Q5 |
| D6 | A provider change of one item of a longer list writes a new declaration directly after the original, in the same form | Q6 |
| D7 | The selected import-item reference is the subject of the write and follows the membership checks; the reference policies cover every other reference | Q4, Q5 |
| D8 | The append with `into` allows activation of unresolved references, as the released `addImport`, and refuses a change of the target or of the import occurrence of a reference that resolved before; `addImport` without `into` keeps its released checks | Q1, Q5 |
| D9 | A provider change keeps the set of written relationships every unchanged `extend` relationship block applies to; a loss or gain is refused | Q5 |

The change stays in the import write path: the declaration edit computation, the import operations of the project-bound mutator, the operation descriptors of `apply` and the CLI, and the guides. The reference reads are reused. The project-aware write verification keeps its policy for every other write; the replacement applies INV-3b in its place for the references it may retarget.

### Data flow

A call validates its inputs, selects the declaration or occurrence from the current reads, computes the text edits of one file, stages them, verifies the affected interpretation, and only then publishes the file. A refusal discards the staged text.

- F-1 (critic codex r1 #9) · The released contribution-reference comparison refuses any change of a protected reference's target key, which a successful US-3 produces by design, and does not refuse activation of unresolved references. The replacement needs its own verification of INV-3b while every other write keeps the released comparison.
- F-2 (critic codex r2 #2, r3 #4) · The released comparison protects only import bindings, import names and references outside the editable files; a local reference in an editable file that changes target is not protected. The append with `into` needs the INV-3a check of the target and the import occurrence of every resolved reference; `addImport` without `into` keeps the released check (D8).
- F-3 (critic codex r3 #1) · The relationship `extend` matching depends on resolved endpoints read separately from the reference catalogue; D9 needs a comparison of the relationships each `extend` block applies to before and after the replacement.

#### Сделать
- src/mutator/import-references.ts (new): the type `ReferenceGeneration = { snapshot: ReferenceSnapshot; catalogue: ReferenceCatalogue }` and the pairing of one old record with the record after the write: carry `old.entry` through `carry`, then the after record at `(file, offset, end, role)` — the key of the released `changedContributionReference` (`src/query/reference-snapshot.ts`); no carried location or no record there is a violation of that record.
- src/mutator/import-references.ts: `nativelyLinked(generation, record): boolean` — the resolution LikeC4's linker gives, for the two new writes only: a record with a target, or a record without one whose catalogue reports it `ambiguous` (`catalogue.physicalTarget(entry).kind === 'ambiguous'`) or whose first path segment (`referencePath`) is a root name declared more than once in the interpretation's workspace (new `WorkspaceIndex.hasDuplicateRoot(name)` in `src/query/workspace-index.ts`: the `roots` entry has several FQNs). LikeC4's project scope, `MapScope`, binds one of the duplicate roots, while `WorkspaceIndex.rootReference` reports it unresolved. `generation` carries its `workspace` (`ReferenceGeneration & { workspace: WorkspaceIndex }`). The released reads and `rootReference` are not changed (INV-5).
- src/mutator/import-references.ts: `appendReferenceViolation(before, after, carry, added: ReferenceLocation): ReferenceRecord | undefined` — INV-3a over every record of `before` except none (the new import-item reference does not exist before): a record that resolved keeps its target key, its `declaration` location (`sameReferenceLocation` with `carry`) and its `importBinding` (`sameReferenceLocation` with `carry`); a record without a target that is `nativelyLinked` (it resolved for LikeC4) must after the write still have no target and no `importBinding` — it may not start resolving through the new occurrence; any other record without a target either still does not resolve, or resolves with an `importBinding` equal to `added` (the new occurrence's location after the write). The first violation in snapshot order is returned.
- src/mutator/import-references.ts: `replacementReferenceViolation(before, after, carry, change)` with `change = { selected: ReferenceLocation /* before */, replaced: ReferenceLocation /* after */, from: string /* '@p.root' */, to: string /* '@q.root' */, nameChanged: boolean }`, returning the first violating record — INV-3b over every record of `before` except the selected import-item reference (role `import-item` at `selected`):
  - bound (`importBinding` equal to `selected`, compared in before-coordinates): with `nameChanged` it is a violation (US-2: a changed name admits no bound reference); otherwise the after record must have the target key `retargetedKey(old.target.key, from, to)` and an `importBinding` equal to `replaced`; its `declaration` is not compared (it moves to the new provider);
  - not bound and resolved: target key, `declaration` and `importBinding` unchanged (with `carry`);
  - not resolved before (unknown, ambiguous, or a duplicate root LikeC4 binds — `nativelyLinked`): still no target and no `importBinding` after.
- src/mutator/import-references.ts: `retargetedKey(key, from, to)` — in a snapshot key (`element:<fqn>` or `deployment:<id>/element:<fqn>`, `referenceTarget` of `reference-snapshot.ts`), the logical FQN `from` or `from.<rest>` becomes `to` or `to.<rest>`; the deployment id is kept; any other key is returned unchanged. So `@p.remote.backend.api` written `remote.api` must become `@q.remote.backend.api`, whatever `remote.api` resolves to under `q`.
- src/mutator/import-references.ts: `extendApplicabilityViolation(before: AuthoredRelationshipIndex, after: AuthoredRelationshipIndex, files: Iterable<string>, carry): AuthoredRelationshipMember | undefined` — D9: for every relationship `extend` block (`extensionsInFile(file)` of each file) paired with its block after the write by `relationshipSite` and `carry`, whose resolved source and target FQNs are equal before and after (an unchanged block), the receivers of `effectiveReceivers(block)` before and after are the same set, paired by `relationshipSite` with `carry` (the comparator of `verifyRetainedRelationshipExtension` in `mutator.ts`); a lost or gained receiver returns the block. A block that does not pair is returned too.
- src/query/relation-extends.ts: `AuthoredRelationshipIndex.effectiveReceivers(block)` — the receivers LikeC4 applies the block to: those of `nativeApplicability` when the block's effective contribution is not empty, none otherwise. The effective contribution is `readContribution(block.node.body)` with only the tags the interpretation declares (`WorkspaceIndex.hasTag`), as LikeC4 applies only resolved tags and skips an `extend` whose contribution is empty; a block whose only contribution is an undeclared tag (`#missing`) has no receivers before and after, so it never reports a loss. `nativeApplicability` itself is unchanged (released writes use it, INV-5).
- src/mutator/mutator.ts: `ProjectEditVerification` gets an optional member `selectedComparison(documents: { current, prospective }, before: ReferenceGeneration & { workspace }, after: ReferenceGeneration & { workspace }, carry)`. In `rejectUnstableProjectReferences`, for the selected project only and when the member is present, it is called inside the existing `try` in place of `changedContributionReference` (so its refusal is deferred and `complete()` runs as for the released refusals); every other project, and every write without the member, keeps the released comparison unchanged. `applyEditGroups` keeps its signature.
- Gate (class), reachable by this commit alone: `npm run build` and `npm run lint` green; every released test passes unchanged (no released write sets `selectedComparison`, `nativeApplicability` and `rootReference` unchanged; SC-011). The new functions get no direct tests here (TEST_GUIDELINES part I §5): their behaviour is part of the gates of T003 (INV-3a, native-linker equivalence) and T005 (INV-3b, D9 with the effective contribution), which introduce the product calls.

#### Acceptance
- сборка зелёная, поставляемый путь существует; числовой таблицы, `## Прогон` и метки `tests` нет. Поставляемые пути: `src/mutator/import-references.ts`, `src/mutator/mutator.ts`, `src/query/relation-extends.ts`, `src/query/workspace-index.ts`.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not change `changedContributionReference`, `changedRequiredReference`, `nativeApplicability`, `WorkspaceIndex.rootReference` or the released policy of any write (INV-5).
- No refusal construction here beyond returning the record or block: the calling write chooses the field (`into`, `patch.name`, `patch.project`) and builds the error with `projectReferenceError` / `authoredRelationshipLocation`.
- No membership checks (INV-2): they belong to T003 and T005.

#### Зависимости
- ждёт (закрываются раньше): —
- блокирует: `T003` «addImport with into in the SDK, apply and the CLI», `T005` «updateImport in the SDK, apply and the CLI», `test:likec4-mutator:tests/mutator/project-imported-relationships.test.ts@G-import-contract` «Тесты: tests/mutator/project-imported-relationships.test.ts · волна G-import-contract», `test:likec4-mutator:tests/mutator/project-reference-stability.test.ts@G-import-contract` «Тесты: tests/mutator/project-reference-stability.test.ts · волна G-import-contract», `test:likec4-mutator:tests/query/project-import-links.test.ts@G-import-writes` «Тесты: tests/query/project-import-links.test.ts · волна G-import-writes»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-contract` «Import write inputs and reference policies» · задача 3 из 5

#### Источники
- требования: docs/plan/lc4m-67/spec.md (Terms, US-1, US-2, US-3, Load-bearing decisions D4, D5, D7, D8, D9, Component boundaries, Key invariants INV-3a, INV-3b, FOR-PLAN backlog F-1, F-2, F-3, SC-001, SC-004, SC-006, SC-007) + нормативное ядро: INV-3a, INV-3b, INV-5
- план: docs/plan/lc4m-67/plan.md#T002
- хвосты: ОСТ-2-1 · MAJOR · лимит владельца · этап 2, круг 3 · `extend` contributions on a provider change (D9, US-3, SC-007), правка последнего круга без критики → носитель: критика плана; ОСТ-2-4 · MAJOR · лимит владельца · этап 2, круг 3 · the append keeps the import occurrence of resolved references (D8, INV-3a, SC-001), правка последнего круга без критики → носитель: критика плана
- нужно шире — открывай по ходу: `src/query/reference-snapshot.ts` (`changedContributionReference`, `sameReferenceLocation`, `referenceTarget`); `src/query/reference-catalogue.ts` (`CatalogueEntry.importBinding`, `bindingOf` — bindings through view scopes, `extends` and deployment instances); `src/query/relation-extends.ts` (`AuthoredRelationshipIndex`, `nativeApplicability`, `relationshipSite`); `src/mutator/mutator.ts` (`rejectUnstableProjectReferences`, `verifyRetainedRelationshipExtension`)

ждёт: —
блокирует: `T003` «addImport with into in the SDK, apply and the CLI», `T005` «updateImport in the SDK, apply and the CLI», `test:likec4-mutator:tests/mutator/project-imported-relationships.test.ts@G-import-contract` «Тесты: tests/mutator/project-imported-relationships.test.ts · волна G-import-contract», `test:likec4-mutator:tests/mutator/project-reference-stability.test.ts@G-import-contract` «Тесты: tests/mutator/project-reference-stability.test.ts · волна G-import-contract», `test:likec4-mutator:tests/query/project-import-links.test.ts@G-import-writes` «Тесты: tests/query/project-import-links.test.ts · волна G-import-writes»

### 4. `test:likec4-mutator:tests/mutator/project-imported-relationships.test.ts@G-import-contract` «Тесты: tests/mutator/project-imported-relationships.test.ts · волна G-import-contract» · task · P0 · метки: tests

#### Контекст
Тесты файла `tests/mutator/project-imported-relationships.test.ts` (репозиторий likec4-mutator): строки 44 матрицы docs/plan/lc4m-67/tests.md.

#### Сделать
- строка 44 матрицы: SC-011, INV-5, F-3 (выпущенная применимость `extend`): E01–E03 — `nativeApplicability` и `verifyRetainedRelationshipExtension` без изменений после добавления `effectiveReceivers`. Краснеет, если правка применимости задела выпущенные записи · unit · `tests/mutator/project-imported-relationships.test.ts` · fix · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T002` «Import reference policies and the selected-interpretation comparison hook»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-contract` «Import write inputs and reference policies» · задача 4 из 5

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-67/spec.md
- план: docs/plan/lc4m-67/plan.md
- тест-план: docs/plan/lc4m-67/tests.md
- разбор строк: docs/plan/lc4m-67/tests-rationale.md

ждёт: `T002` «Import reference policies and the selected-interpretation comparison hook»
блокирует: —

### 5. `test:likec4-mutator:tests/mutator/project-reference-stability.test.ts@G-import-contract` «Тесты: tests/mutator/project-reference-stability.test.ts · волна G-import-contract» · task · P0 · метки: tests

#### Контекст
Тесты файла `tests/mutator/project-reference-stability.test.ts` (репозиторий likec4-mutator): строки 43 матрицы docs/plan/lc4m-67/tests.md.

#### Сделать
- строка 43 матрицы: SC-011, INV-5, F-1 (выпущенное сравнение ссылок): R05, R06 — все записи без `selectedComparison` отказывают и принимают как в 0.24.0. Краснеет, если хук включён для выпущенной записи или изменил сравнение невыбранных проектов · unit · `tests/mutator/project-reference-stability.test.ts` · fix · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T002` «Import reference policies and the selected-interpretation comparison hook»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-contract` «Import write inputs and reference policies» · задача 5 из 5

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-67/spec.md
- план: docs/plan/lc4m-67/plan.md
- тест-план: docs/plan/lc4m-67/tests.md
- разбор строк: docs/plan/lc4m-67/tests-rationale.md

ждёт: `T002` «Import reference policies and the selected-interpretation comparison hook»
блокирует: —

## Группа `G-import-writes` «Addressed import append and replacement» · поток likec4-mutator

Обоснование: One mechanism: edits of one addressed import declaration through the SDK, apply and the CLI — the append with into, the replacement edits, updateImport — then their guides and matrix rows by the same executor.

### 1. `T003` «addImport with into in the SDK, apply and the CLI» · feature · P1

#### Контекст
`addImport` with `into` — an explicit append to the addressed declaration in either form — in the SDK, `apply` and the CLI (US-1, lc4m-15.72), with the check order of US-4, the transport parity of US-5 and the reference policy INV-3a of T002. Calls without `into` keep the released path byte for byte (SC-011). Closes SC-001, SC-002, SC-003 (append part), and the `into` parts of SC-009 and SC-010.

The caller adds a root to an existing declaration by giving `into`, the address of any occurrence of that declaration as `listImports` reports it, together with the provider `project` and the root `name`.

**Acceptance.**
- The new name becomes the last item of the addressed declaration's name list: after the last item and before the list's `;` when there is one. A bare declaration stays bare (`import a from 'p'` becomes `import a, b from 'p'`; `import a /* keep */; from 'p';` becomes `import a /* keep */, b; from 'p';`); a braced one stays braced and gets the text the released braced append gives. Every other byte of the file, including the declaration's other items, comments and both terminators, is unchanged apart from the separator the new item needs; the declaration stays one declaration.
- `listImports` reads back the declaration with its previous items in order followed by the new one, and the new item resolves to `@<project>.<name>`.
- The declaration and its file come from `into`. `project` must equal the declaration's written provider (field `project`). An explicit `file` must name the same file (field `file`). `form` together with `into` is rejected (field `form`).
- `into` must be an import occurrence address of the selected project that matches a current occurrence under the released source-address rules, in an editable file (field `into`); a stale, foreign or non-import address is rejected.
- The membership checks of the released `addImport` apply unchanged (INV-2). References follow INV-3a: a reference that did not resolve before and now resolves through the new occurrence is allowed, as with the released `addImport`; a reference bound to a local name by ordinary precedence keeps that binding; a reference that resolved before and would resolve to another target, or to the same target through another import occurrence, after the append is refused with its project and location, on `into` (decision D8). This includes a reference inside a view of the new root (`view of b { include api }`) that resolved to a local `api` and would now resolve to `@p.b.api`, and a reference in a view that inherits the new root's scope through `extends` and reached the same element through its own file's import.
- A declaration whose name list the parser only partially recovered, so that the place of the new item cannot be determined, is rejected on `into`. The whole edited file must parse after the append, as for every released write; a syntax error anywhere in it, including one that was already there outside the declaration, refuses the append on `into`.

**Current / Expected / Unchanged.** Current: without braces a new root always gets a new declaration. Expected: with `into` it joins the addressed declaration in its form. Unchanged: every call without `into` chooses its declaration and behaves exactly as before (INV-5).

- `into` and `file` name different files → refused on `file`. `into` with `form` → refused on `form`.
- `into` addresses an occurrence of another provider than `project` → refused on `project`.
- `into` is stale after an edit of its file or belongs to another project → refused on `into`; `into` is an icon address → refused on `into.kind`.

- SC-001 · An append with `into` to a bare declaration of one and of several items, with and without terminators, reads back as one bare declaration with the new last item, and every other byte of the file is unchanged. An unresolved reference may start resolving through the new item; a reference to a local element shadowing the new name keeps it; a resolved reference inside a view of the new root that would change target, or keep its target through another occurrence (an inherited view scope), is refused on `into`; a syntax error elsewhere in the file refuses the append on `into`.
- SC-002 · An append with `into` to a braced declaration gives the same text as the released braced append to that declaration.
- SC-003 · Each conflict of US-1 (`file`/`into`, `form`/`into`, provider mismatch, stale or foreign address, icon address on `into.kind`) is refused on its named field with no source change; with `file` and `form` both conflicting `file` is reported; a read-only file is refused on `into` for the append, and on `address` or `file` for the two selector forms of `updateImport`.

#### Сделать
- src/mutator/import-ops.ts: `AddImportOptions.into?: SourceAddress` (a plain optional field; `form` with `into` is a runtime refusal for every caller).
- src/mutator/import-ops.ts: the braced branch of `addImportEdits` is factored into `appendToBracedList(doc, declaration, name, field)`; the released `addImportEdits` calls it with `'file'` and keeps its text and refusals.
- src/mutator/import-ops.ts: `appendImportEdits(doc, declaration, name, field)`: a braced declaration → `appendToBracedList` (the same text as the released braced append, SC-002); a bare one → one insertion of `, <name>` directly before the name list's own `;` when the declaration has one before its `from` keyword, else directly after the last item's range; nothing else changes. The declaration's `from` keyword (`GrammarUtils.findNodeForKeyword`) separates the name-list `;` from the provider `;` of `separators()`. A declaration without a recovered `from`, without a last item before it, or (braced) without a closing brace is refused on `field`.
- src/mutator/mutator.ts: `addImport(options)` branches on `options?.into !== undefined`; the released body is the other branch, unchanged. The `into` branch, with JSDoc stating inputs, effects and refusal fields, in this order (field in brackets):
  1. shape: `checkAddImportIntoShape(options)` (T001);
  2. no bound project [`into`];
  3. selection: the one occurrence of `this.listImports()` whose `address` matches `into` by `matchesSourceAddress` (a stale, foreign or non-matching address) [`into`];
  4. read-only file: `requireEditable(declaration.file, 'into')` [`into`];
  5. provider match: `options.project === declaration.project` (the written provider) [`project`];
  6. membership, as the released `addImport`: a loaded provider other than the selected project [`project`]; `isDeclarableName` and a unique root `rootDeclaration(name)` of it [`name`]; the name not already written as an import of the declaration's file [`name`];
  7. edits: `appendImportEdits(doc, declaration, name, 'into')` [`into`];
  8. `refusedOn('into', () => applyEditGroups(new Map([[file, edits]]), 'into', undefined, verify, undefined, undefined, verification))`, so a parse error anywhere in the edited file, one that was already there included, is refused on `into`; `verify` (selected interpretation, after the released pattern of `removeImport`'s `verify`, with `carryLocations` of `copiedFileRanges`): first the new import-item entry at the new item's location resolves to `@<project>.<name>` [`name`, as released], then `appendReferenceViolation(before = { this.referenceSnapshot(), this.referenceCatalogue() }, after, carry, added)` (T002), where `added` is the location of the one item named `name` in the staged file's `readImportDeclarations`; a violation is `projectReferenceError(project, 'into', record.entry, …)`.
  The released comparison of `rejectUnstableProjectReferences` still runs after `verify` (it passes every append INV-3a accepts). Phase order (US-4, ОСТ-2-5): every membership check of steps 2–6 runs before the edit; `applyEditGroups` parses the staged file before any verification (syntax, refused on `into`); `verify` runs for the selected interpretation before the `try` of `rejectUnstableProjectReferences`, its membership check (the new item resolves) before INV-3a; the append passes `verification = { each: () => {}, complete: () => {} }` so the released comparison's refusals of every interpretation are deferred until the loop ends and none of an interpretation visited before the selected one precedes `verify`. The result is membership → syntax → references.
- src/mutations-file.ts: `MUTATION_FIELDS.addImport` gets `into: json`; `validateMutation` `addImport`: with `into` present, `formChecks('addImport', path, () => checkAddImportIntoShape(m))`; without it, the released checks unchanged.
- src/cli/encoding.ts: `normalizeWriteFileSelectors` translates the host separator in `into.file` of `addImport`, as it does for `address.file` of `removeImport`.
- src/operations/run-operation.ts: unchanged line `  addImport: imported '<name>' from '<project>'` for both forms of the call.
- tests/types/project-address-contract.ts: an address read from `listImports()` (and its JSON round trip) is accepted as `AddImportOptions.into` (compiled by `npm run lint`).
- Gate (class): `npm run build` and `npm run lint` green; and the classes the test plan covers:
  - the bare append of one and of several items, with and without each terminator, with comments (`import a /* keep */; from 'p';` → `import a /* keep */, b; from 'p';`), LF and CRLF, reading back one declaration with the previous items then the new one, the new item resolving to `@<project>.<name>`, every other byte unchanged (SC-001); the braced append equal to the released braced append (SC-002);
  - INV-3a, each physical target observed through the native linker (`linkedReferences` of `tests/helpers/likec4-model.ts`) before and after: an unresolved reference starting to resolve through the new item accepted; a reference bound to a local name of the same name kept; a resolved reference inside `view of b { include api }` that would change target refused on `into` with project and location; a reference in a view inheriting the scope through `extends` whose physical target stays the same but whose import occurrence would change to the new item refused on `into`, with the change of occurrence proved, not only the target (SC-001, D8);
  - native-linker equivalence (D8): a reference whose first segment is a root declared twice, which LikeC4 binds to one of them while the released `rootReference` reports it unresolved, is treated as resolved: an append that would bind it to the new item is refused on `into`; the released reads and writes report such a reference as before (SC-011);
  - every US-1 conflict and US-4 order on its field with no source change, observed through the SDK, `apply` and the CLI (this task introduces the calls of T001's `checkAddImportIntoShape`): `file`/`into`, `form`/`into`, both (→ `file`), provider mismatch, stale, foreign and icon (`into.kind`) addresses, malformed `into` shapes, a read-only file on `into`, a syntax error elsewhere in the file on `into` (SC-003);
  - phase order (ОСТ-2-5), each with the source unchanged: a membership conflict (the name already imported in the file) together with a syntax error outside the import → `name`; a syntax error outside the import together with an INV-3a violation → `into` with the syntax detail, not the reference's location;
  - the same text and fields through `apply` (`mutations[i].into…`) and `add-import --into` (`--into…`, host separator), an address printed by `list-imports --json` accepted unchanged (SC-009); a batch whose second `addImport` uses an address of the file its first operation changed refused on `mutations[1].into` with nothing published, in place and with `--output` (SC-010);
  - `addImport` without `into` keeps its released outputs (SC-011).

#### Тесты
- строка 1 матрицы: US-1, SC-001, INV-1, INV-7 (D2): `addImport` с `into` в голую декларацию из одного и из нескольких имён — без терминаторов, с `;` списка, с `;` провайдера, с обоими, с комментариями (`import a /* keep */; from 'p';` → `import a /* keep */, b; from 'p';`), LF и CRLF; адресом служит и последнее, и непоследнее имя (`import a, b from 'p'` по адресу `a` → `import a, b, c from 'p'`): вызов возвращает ровно `{ changedFiles: [<file>] }`, точный текст файла, остальные файлы без изменений, `listImports` читает одну декларацию формы `single` с прежними именами по порядку и новым последним, новое имя ведёт к `@<project>.<name>`; запись проходит нативную валидацию, нативный линкер связывает новое имя с корнем провайдера. Краснеет, если имя ушло в новую декларацию, форма стала фигурной, `, b` встало после `;` списка, после `from` или сразу после адресованного непоследнего имени, возвращён не тот `changedFiles`, `;` провайдера принят за `;` списка, разделитель CRLF испорчен или изменился любой другой байт. Образец `tests/mutator/project-import-edits.test.ts` (таблица W1); не даёт: голых деклараций, двух терминаторов по разные стороны `from`, выбора декларации адресом · unit · `tests/mutator/project-import-append.test.ts` · new · волна
- строка 2 матрицы: SC-002, D1: `into` в фигурную декларацию в пяти раскладках таблицы W1 возвращает `{ changedFiles: [<file>] }` и даёт буквальные тексты W1 (эталон — литералы таблицы, не вызов выпущенного `addImport`); в файле с двумя декларациями одного провайдера (голая и фигурная, в обоих порядках) меняется ровно адресованная, вторая байт в байт прежняя. Краснеет, если фигурная ветка добавления разошлась с выпущенным текстом (запятая, перенос, место перед `}` или `;`) или декларация выбрана по форме или по первой в файле, а не по адресу. Образец `tests/mutator/project-import-edits.test.ts` (W1); не даёт: адресации `into`, файла с несколькими декларациями одного провайдера · unit · `tests/mutator/project-import-append.test.ts` · new · волна
- строка 3 матрицы: SC-001, D8, INV-3a (принятие): ссылка, не разрешавшаяся до записи, начинает разрешаться через новое имя — запись принята, нативный линкер даёт цель под новым корнем и `importSite` на новом вхождении; ссылка на локальный элемент с тем же именем, что новый корень, сохраняет локальную цель (нативная `declaration` — локальный файл). Краснеет, если активация отклонена, как у политики замены, или локальная ссылка захвачена новым импортом. Образец `tests/mutator/project-import-edits.test.ts` (I01, локальный `peer`); не даёт: `into`, `importSite` нового вхождения · unit · `tests/mutator/project-import-append.test.ts` · new · волна
- строка 4 матрицы: SC-001, D8, INV-3a (отказы на `into`), ОСТ-2-4: (а) `view of b { include api }`, где `api` до записи — локальный элемент, после добавления `b` нативно стал бы `@p.b.api`; (б) ссылка в представлении, наследующем через `extends` область корня `b` из другого файла (US-1), до записи и после ведёт к одной физической декларации, но через другое вхождение импорта — в одном сравнении до/после утверждаются равная нативная `declaration` и разные вхождения по нативный путь вхождения (`tests-rationale.md`, «Нативный путь вхождения»): своя ссылка — `importSite` первого сегмента (`linkedCatalogueReferences` с `importLocations`); унаследованная область — `view-extends` представления ссылки → `declaration` базового представления (`viewDeclarationLocations`) → его `view-of` → `importSite`; развёртывание — `deploymentPath` (`deploymentPathLocations`) → объявление экземпляра → его `instance-of` → `importSite`; «после» — нативный линкер на буквальном тексте ожидаемой записи. Оба — `InvalidWriteError` на `into` с `related` `[app] <file>:<line>:<column>` ссылки, источник без изменений. Краснеет, если сравнивается только цель (случай (б) проходит), привязка ключуется не вхождением, поле не `into` или нет местоположения. Образец `tests/query/project-view-references.test.ts` (наследуемая область); не даёт: записи; вхождения по цепочке `extends` — `importSite` выставляется только при прямой связи первого сегмента с `Imported` · unit · `tests/mutator/project-import-append.test.ts` · new · волна
- строка 5 матрицы: SC-001, D8, ОСТ-3-5 (нативная эквивалентность дублированного корня при добавлении): корень `api` объявлен в двух файлах проекта `app` (`leaf` — под одним из них); нативный линкер связывает ссылку с первым сегментом `api` с одним из них, а выпущенный `rootReference` считает её неразрешённой. (а) Захват: добавление `b` с потомком `api` через `into` перевело бы ссылку `api` в области `b` на `@p.b.api` → `into` с местом ссылки. (б) Потеря: ссылка `api.leaf` в области `b` нативно связана до записи, а на буквальном тексте ожидаемой записи нативный линкер оставляет её неразрешённой (`b.api` затеняет локальный `api` и не имеет `leaf`), хотя каталог мутатора в обоих состояниях не даёт ей цели → `into` с `related` `[app] <file>:<line>:<column>`. Пригодность обеих фикстур утверждается нативным линкером на текстах до и после; источник без изменений. Краснеет, если ссылка с дублированным корнем считается неразрешённой (`nativelyLinked` отсутствует или смотрит в `rootReference`) — захват проходит как активация, потеря — как «неразрешённая осталась неразрешённой». Образец `tests/mutator/project-import-edits.test.ts` (`linkedCatalogueReferences`); не даёт: дублированного корня · unit · `tests/mutator/project-import-append.test.ts` · new · волна
- строка 6 матрицы: US-1, US-4, SC-003 (SDK, конфликты координатора file/into и form/into): `file` другого файла, чем `into.file` → `file`; `form` вместе с `into` → `form`; оба конфликта → `file`; `project` не равен записанному провайдеру → `project`; устаревший адрес (файл изменён), адрес другого проекта → `into`; адрес иконки → `into.kind`; неизвестный вложенный ключ → `into.<key>`; не-строка `project`/`name` → `project`/`name` раньше `into`; файл только для чтения (include другого проекта) → `into`; имя уже импортировано в файле (в любой декларации) → `name`; несвязанный мутатор (`LikeC4Mutator.fromFiles`) → `into`. Каждый — `InvalidWriteError` с этим полем, `serialize()` без изменений. Краснеет, если поле или порядок проверок формы иные или источник изменён. Образец `tests/mutator/project-import-edits.test.ts` (I02, I03); не даёт: `into` и порядка формы `project → name → into → file → form` · unit · `tests/mutator/project-import-append.test.ts` · new · волна
- строка 7 матрицы: US-1, ОСТ-2-5: декларация, список имён которой восстановлен парсером частично (фигурная без `}`, голая без `from`) → `into`; синтаксическая ошибка вне декларации, уже бывшая в файле → `into`; источник без изменений. Краснеет, если отказ на `file` (поле выпущенного добавления), добавление прошло или файл разбирается не целиком. Образец `tests/mutator/project-import-edits.test.ts` (W1 без `}`, `broken`); не даёт: поля `into` · unit · `tests/mutator/project-import-append.test.ts` · new · волна
- строка 8 матрицы: US-4, ОСТ-2-5, ОСТ-3-6 (порядок фаз добавления): имя уже импортировано в файле + синтаксическая ошибка вне импорта → `name`; синтаксическая ошибка вне импорта + нарушение INV-3a (случай строки 4а) → `into` с текстом синтаксической ошибки и без `related` ссылки; источник без изменений в обоих. Краснеет, если синтаксис проверяется раньше членства или ссылки раньше синтаксиса. Образец — нет (совмещённые дефекты в выпущенных тестах не встречаются) · unit · `tests/mutator/project-import-append.test.ts` · new · волна
- строка 9 матрицы: US-4, SC-010 (SDK, добавление): адрес, выданный этим мутатором, после правки его файла и возврата точного текста тем же мутатором → `into`; после записи в другой файл адрес годен; адрес без `revision` после возврата текста совпадает по содержимому и принят. Краснеет, если ревизия не учитывается или сбивается записью в другой файл. Образец `tests/mutator/project-import-edits.test.ts` (I03); не даёт: `into` · unit · `tests/mutator/project-import-append.test.ts` · new · волна
- строка 10 матрицы: SC-009, US-5, INV-6, SC-003 (транспорт добавления): одни входы через SDK, `apply` и `add-import --into` дают один текст файлов и одно поле отказа на поверхность — `into` / `mutations[0].into` / `--into`, `into.kind` / `mutations[0].into.kind` / `--into.kind`, `file` / `--file` (оба конфликта), `form` / `--form`, `project` / `--provider`, только-чтение → `into`; адрес из `list-imports --json` принят без изменений; `into.file` с разделителем хоста принят (имитация разделителя — для `normalizeWriteFileSelectors` и для `sep`, которым сравнение формы читает `file`); строка `apply` — `addImport: imported '<name>' from '<project>'`. Разводить нельзя: утверждение — равенство поверхностей. Краснеет, если транспорт отображает поле иначе, CLI сообщает `--form` раньше `--file`, нормализация пропускает `into.file`. Образец `tests/cli/cli-project-transport.test.ts` (C10), `tests/cli/cli-deployment-relationship-address.test.ts` (разделитель); не даёт: `into`, вложенного JSON нового флага, сравнения `file`/`into.file` при чужом разделителе · unit · `tests/cli/cli-import-append-transport.test.ts` · new · волна
- строка 11 матрицы: SC-010, INV-4, US-4 (пакет добавления): `[updateElement в файле X, addImport с into-адресом X]` → `mutations[1].into`, ни исходник (`--in-place`), ни `--output` (страж-файл) не записаны, строк успеха нет; пакет, который правит X и возвращает его точный текст, затем `addImport` с `into` из `list-imports --json` — принят (совпадение по содержимому); `--into` с невалидным JSON отклонён на `--into` раньше прочих проверок. Краснеет, если ранняя операция опубликована, устаревший `into` принят или адрес по содержимому не совпадает после возврата текста. Образец `tests/cli/cli-project-transport.test.ts` (C11 «stale by the preceding batch edit»); не даёт: `into` · unit · `tests/cli/cli-import-append-transport.test.ts` · new · волна
- строка 48 матрицы: US-1, INV-2 (членство для `into`): адресованная декларация с незагруженным провайдером (`from 'missing'`, `project: 'missing'`) → `project`; с провайдером — выбранным проектом (`from 'app'`) → `project`; `name`: недопустимое имя (`two words`) → `name`; неизвестный корень → `name`; вложенный элемент (`leaf`) → `name`; неуникальный корень (`duplicate` в двух файлах провайдера) → `name`; имя представления (`overview`) → `name`; корень исключённого файла (`hidden`) → `name`. Каждый — `InvalidWriteError` с этим полем, `serialize()` без изменений. Краснеет, если ветка `into` пропускает выпущенные проверки членства `addImport`. Образец `tests/mutator/project-import-edits.test.ts` (I02 таблица); не даёт: `into` · unit · `tests/mutator/project-import-append.test.ts` · new · волна
- строка 49 матрицы: US-4, SC-009, ОСТ-3-6 (порядок фаз добавления на трёх поверхностях): одни входы через SDK, `apply` и `add-import --into` — имя уже импортировано + синтаксическая ошибка вне импорта → `name` / `mutations[0].name` / `--name`; синтаксическая ошибка вне импорта + нарушение INV-3a → `into` / `mutations[0].into` / `--into` с текстом синтаксической ошибки, без `related` в SDK и без строк `[app] …` в `apply` и CLI; одна синтаксическая ошибка вне импорта → `into` на трёх поверхностях; не-строка `project` + испорченный `into` → `project` / `--provider`; файлы и `--output` не записаны. Разводить нельзя: утверждение — один порядок на трёх поверхностях. Краснеет, если транспортный валидатор или запись меняет порядок фаз или в синтаксическом отказе появляется место ссылки. Образец `tests/cli/cli-project-transport.test.ts` (C10); не даёт: совмещённых дефектов · unit · `tests/cli/cli-import-append-transport.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-67/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not change the declaration choice, text or checks of `addImport` without `into` (INV-5), nor the form of the addressed declaration (Out of scope).
- Do not merge, sort or rewrite any other declaration (INV-1); no edit outside the addressed declaration's name list.
- `updateImport` and the replacement edits are T004 / T005; guides are T006.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Import write input types and shared shape checks», `T002` «Import reference policies and the selected-interpretation comparison hook»
- блокирует: `T005` «updateImport in the SDK, apply and the CLI», `T006` «Import edit guides, README, coverage matrix rows and CHANGELOG», `test:likec4-mutator:tests/cli/cli-project-transport.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-transport.test.ts · волна G-import-writes», `test:likec4-mutator:tests/cli/cli-project-writes.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-writes.test.ts · волна G-import-writes», `test:likec4-mutator:tests/mutator/project-import-edits.test.ts@G-import-writes` «Тесты: tests/mutator/project-import-edits.test.ts · волна G-import-writes»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-writes` «Addressed import append and replacement» · задача 1 из 8

#### Источники
- требования: docs/plan/lc4m-67/spec.md (US-1, US-4, US-5, D1, D2, D8, INV-1, INV-2, INV-3a, INV-4, INV-5, INV-6, INV-7, Edge cases, SC-001, SC-002, SC-003, SC-009, SC-010, SC-011) + нормативное ядро: INV-2, INV-3a, INV-5
- план: docs/plan/lc4m-67/plan.md#T003
- хвосты: ОСТ-2-3 · MAJOR · лимит владельца · этап 2, круг 3 · refusal fields and their order on the three surfaces (US-4, SC-003, SC-008, SC-009), правка последнего круга без критики → носитель: критика плана; ОСТ-2-4 · MAJOR · лимит владельца · этап 2, круг 3 · the append keeps the import occurrence of resolved references (D8, INV-3a, SC-001), правка последнего круга без критики → носитель: критика плана; ОСТ-2-5 · MAJOR · лимит владельца · этап 2, круг 3 · syntax check of the whole edited file and its order (US-1, US-3, US-4, SC-005), правка последнего круга без критики → носитель: критика плана
- нужно шире — открывай по ходу: `src/mutator/mutator.ts` · `addImport`, `removeImport` (the `verify` pattern), `applyEditGroups`, `refusedOn`; `tests/mutator/project-import-edits.test.ts`; `tests/cli/cli-project-transport.test.ts`

ждёт: `T001` «Import write input types and shared shape checks», `T002` «Import reference policies and the selected-interpretation comparison hook»
блокирует: `T005` «updateImport in the SDK, apply and the CLI», `T006` «Import edit guides, README, coverage matrix rows and CHANGELOG», `test:likec4-mutator:tests/cli/cli-project-transport.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-transport.test.ts · волна G-import-writes», `test:likec4-mutator:tests/cli/cli-project-writes.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-writes.test.ts · волна G-import-writes», `test:likec4-mutator:tests/mutator/project-import-edits.test.ts@G-import-writes` «Тесты: tests/mutator/project-import-edits.test.ts · волна G-import-writes»

### 2. `T004` «Replacement text edits: name token, provider clause and split placement» · task · P1

#### Контекст
The text edits of one occurrence's replacement (US-2, US-3, D6): the name token in place, the provider clause in place for a one-item declaration, and the split of one item of a longer list into a new declaration placed by US-3's rule, with INV-1 and INV-7. The function is called by `updateImport` (T005), whose tests observe the exact texts of SC-004 and SC-005.

The caller selects one occurrence with the selector `removeImport` accepts (an address alone, or the written provider, the name and an optional file, matching exactly one occurrence) and gives a patch whose `name` differs from the occurrence's name. Whether a patch changes the root or the provider is decided by the values that differ from the occurrence's current ones; a value equal to the current one is no change.

**Acceptance.**
- When only the name changes, the written name token of the occurrence is replaced in place in either form and in a declaration of any length; the rest of the file is unchanged.
- Whenever the name changes, alone or together with the provider: the new name must be a unique root of the resulting provider (field `patch.name`), must not already be written as another import name in the file (field `patch.name`), and must not equal a visible local name (field `patch.name`).
- Whenever the name changes, no live reference may be bound to the occurrence (INV-3b): a reference written with the old root name would no longer reach it. The refusal is on `patch.name` and names the reference's project and source location.
- Renaming one of two occurrences that share a name is allowed when no reference starts resolving through the remaining one (INV-3b); this repairs a duplicate.
- After the write the occurrence resolves to `@<provider>.<new name>`.

The patch gives a `project` that differs from the occurrence's provider, with or without a changed `name` (a changed name adds every check of US-2).

**Acceptance.**
- The resulting provider must be another loaded project than the selected one (field `patch.project`); the resulting root (the changed name, or the current one) must be a unique root of it (field `patch.name` when the name changes, `patch.project` otherwise).
- When the name does not change, the occurrence's name must be written only once among the file's imports (INV-2); a provider change of one of two occurrences that share a name is refused on `patch.project`. The duplicate is repaired by a name change (US-2).
- An occurrence whose current target does not resolve (an unknown provider or root) can be replaced; its import-item reference gets the new target by the membership checks, and every other reference follows INV-3b.
- In a declaration of one item the provider clause is rewritten in place; the declaration keeps its form, its comments and both terminators.
- In a declaration of several items the occurrence leaves the declaration as `removeImport` removes an item, and a new, syntactically complete declaration with the resulting name and provider, in the same form (braced or bare) and without terminators, is written on its own line directly after the original declaration. Its place is fixed by the text after the original declaration's end (its provider and, when present, its terminator) on the same line. Line breaks the write inserts use the file's line ending, the one of its first line break, and `\n` when the file has none.
  - Only whitespace and comments that end on that line follow: they stay on the original declaration's line, and the new declaration is inserted after that line's line break. When that line is the file's last line and has no line break, a line break is added before the new declaration and the file still ends without one. `import a, b from 'p'; // keep` (no final line break), moving `b` to `q`, becomes `import a from 'p'; // keep` + line break + `import b from 'q'`.
  - Another top-level construct follows: a line break and the new declaration are inserted directly after the original declaration's end, the whitespace between that end and the construct is replaced by one line break, and the construct and the rest of the line follow unchanged. `import a, b from 'p'; import c from 'r'; // c` becomes three lines: `import a from 'p';`, `import b from 'q'`, `import c from 'r'; // c`.
  - A comment that continues onto later lines follows, possibly after comments that end on that line: the comments that end on the line stay after the original declaration; a line break and the new declaration are inserted after the last of them (directly after the original declaration's end when there is none), and the continuing comment, with the whitespace before it, follows the new declaration unchanged. `import a, b from 'p' /* long` + line break + `comment */` becomes `import a from 'p'` + line break + `import b from 'q' /* long` + line break + `comment */`; `import a, b from 'p' /* keep */ /* long` + line break + `comment */` becomes `import a from 'p' /* keep */` + line break + `import b from 'q' /* long` + line break + `comment */`.
- The original declaration keeps its other items in order, its form, both terminators when present, and every comment inside it, including comments next to the moved item, and a comment that ends on its last line stays on that line. Every construct after it keeps its order and text.
- When the boundary of the selected name, of the name list or of the provider clause cannot be determined in recovered syntax, the replacement is refused on the selector field (`address`, or `name` for the field selector), as `removeImport` refuses an item it cannot remove. The whole edited file must parse after the replacement; a syntax error anywhere in it, including one already there, refuses the replacement on the same field. A syntactically complete occurrence whose target does not resolve is not a syntax failure.
- When the name does not change, every live reference bound to the occurrence keeps its spelling and, after the write, is bound to the replaced occurrence with the same relative path, so that its logical target is `@<new provider>.<root>.<relative path>` (INV-3b); a deployment reference keeps its deployment instance and gets that logical element. A reference whose relative path does not exist under the new root, whose shortened spelling now resolves to another branch, that becomes ambiguous, or that is bound to another occurrence or to a local name after the write is refused on `patch.project` with its project and location. A shortened spelling whose full relative path is the same under the new provider is accepted.
- A provider change must not change the set of written relationships that an unchanged `extend` relationship block of the interpretation applies to: an `extend` in another file whose endpoints keep their bindings, while a relationship written through the replaced occurrence now resolves to other endpoints, would lose or gain that block's contribution. Such a loss or gain is refused on `patch.project` with the location of the `extend` block (decision D9).
- The selected project must accept the resulting occurrence: the provider rules above are LikeC4's own (the provider exists and is not the reading project).
- A shadowed occurrence (its name equals a visible local name, so no reference is bound to it) can change provider; the references bound to the local name keep it.

#### Сделать
- src/mutator/import-ops.ts: `removeImportEdits(doc, declaration, item, field = 'name')` — the field of its "no recovered list separator" refusal becomes a parameter; the released `removeImport` call keeps `'name'`.
- src/mutator/import-ops.ts: `importDeclarationText(project, name, form)` — `import { <name> } from '<project>'` for `list`, `import <name> from '<project>'` for `single`, the provider written as the released `addImportEdits` writes it (`'` + `escapeString(project)` + `'`); no terminator. `addImportEdits` builds its snippet with it.
- src/mutator/import-ops.ts: `updateImportEdits(doc, declaration, item, change: { project?: string; name?: string }, field)`; `change` holds only the values that differ from the occurrence (T005 classifies the patch):
  - `name` only: replace `item.range` with the new name, in either form and any length (the rest of the file unchanged);
  - `project` (with or without `name`) and `declaration.items.length === 1`: replace the provider token — the CST node of the declaration's `project` property (`GrammarUtils.findNodeForProperty`) — with the provider written as in `importDeclarationText`, and the name token when `name` is given; form, comments and both terminators stay;
  - `project` and several items: `removeImportEdits(doc, declaration, item, field)` plus one insertion of `importDeclarationText(project, name ?? item.name, declaration.form)` by `splitPlacementEdit`.
  Refused on `field` when the provider token or the name token cannot be found in the declaration's CST, or when `removeImportEdits` finds no separator.
- src/mutator/import-ops.ts: `splitPlacementEdit(fullText, end, text)` — `end` is the declaration's CST end (after its provider and its optional terminator). Read the rest of `end`'s line with `commentRanges` (`src/parser/grammar.ts`) over the text from `end` on; skipping horizontal whitespace and comments that end on that line:
  1. only whitespace and such comments up to the line break or the end of the file → insert `text + '\n'` directly after that line's line break; on the last line without a line break, insert `'\n' + text` at the end of the file (the file still ends without one);
  2. a non-comment character on that line (another top-level construct) → replace the run of whitespace directly after `end` with `'\n' + text + '\n'`; the construct and the rest of the line follow unchanged;
  3. a comment that starts on that line and ends on a later one, reached before any construct, possibly after comments that end on the line → insert `'\n' + text` directly after the last comment that ends on the line (at `end` when there is none); those short comments stay on the original declaration's line, and the continuing comment, with the whitespace before it, follows the new declaration unchanged (`import a, b from 'p' /* keep */ /* long` + line break + `comment */` → `import a from 'p' /* keep */` + line break + `import b from 'q' /* long` + line break + `comment */`).
  In case 2 a comment that ends on the line before the construct stays before the construct (only the whitespace run directly after `end` is replaced), and the provider clause is always written with single quotes: decision D10 of the plan.
  Line breaks are written as `\n`; `applyEditGroups` writes them with the file's line ending (`withLineEnding(edits, lineEndingOf(source))`: the first line break's, `\n` when the file has none), as US-3 requires. The removal and the insertion never overlap (the removal lies inside the declaration, the insertion at or after its end).
- Gate (class), reachable by this commit alone: `npm run build` and `npm run lint` green; the released `removeImport` and `addImport` tests pass unchanged — their texts and refusal fields stay byte for byte now that `addImportEdits` renders its snippet with `importDeclarationText` and `removeImport` passes `'name'` (SC-011). `updateImportEdits` and `splitPlacementEdit` get no direct tests here (TEST_GUIDELINES part I §5): their exact texts — each patch class in both forms and lengths, the three placement cases of US-3 including the mixed tail of short and continuing comments, LF and CRLF, no final line break, comments between items, next to the moved item and trailing `//`, both terminators (SC-004, SC-005) — are part of the gate of T005, which introduces the product call.

#### Acceptance
- сборка зелёная + смоук (беглая самопроверка).
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No membership, selection or reference checks here: T005 runs them before and after these edits.
- Never touch another declaration, merge the moved item into an existing declaration of the new provider, or change the form of a declaration (INV-1, Out of scope).
- Do not re-render the original declaration: only the removed item with its separator, the replaced token and the inserted declaration change.

#### Зависимости
- ждёт (закрываются раньше): —
- блокирует: `T005` «updateImport in the SDK, apply and the CLI», `test:likec4-mutator:tests/mutator/project-import-edits.test.ts@G-import-writes` «Тесты: tests/mutator/project-import-edits.test.ts · волна G-import-writes»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-writes` «Addressed import append and replacement» · задача 2 из 8

#### Источники
- требования: docs/plan/lc4m-67/spec.md (US-2, US-3, D6, INV-1, INV-7, Edge cases, SC-004, SC-005, SC-011) + нормативное ядро: INV-1, INV-7
- план: docs/plan/lc4m-67/plan.md#T004
- хвосты: ОСТ-2-2 · MAJOR · лимит владельца · этап 2, круг 3 · placement of the split declaration next to comments, another construct and the end of file (US-3, SC-005), правка последнего круга без критики → носитель: критика плана
- нужно шире — открывай по ходу: `src/mutator/import-ops.ts` · `separators`, `removeImportEdits`; `src/mutator/cst-helpers.ts` · `buildRemovalEdit`; `src/mutator/text-edit.ts` · `lineEndingOf`, `withLineEnding`; plan.md «Key design decisions» (D10: placement with a comment before a construct, provider quoting)

ждёт: —
блокирует: `T005` «updateImport in the SDK, apply and the CLI», `test:likec4-mutator:tests/mutator/project-import-edits.test.ts@G-import-writes` «Тесты: tests/mutator/project-import-edits.test.ts · волна G-import-writes»

### 3. `T005` «updateImport in the SDK, apply and the CLI» · feature · P1

#### Контекст
The new `updateImport` write in the SDK, `apply` and the CLI (lc4m-15.73): selection as `removeImport`, the patch classes, membership (INV-2), the edits of T004, and the replacement policy INV-3b with the `extend` applicability of D9 through T002's hook (US-2, US-3, US-4, US-5). Closes SC-003 (update part), SC-004 … SC-010 and SC-012, and keeps SC-011.

The caller selects one occurrence with the selector `removeImport` accepts (an address alone, or the written provider, the name and an optional file, matching exactly one occurrence) and gives a patch whose `name` differs from the occurrence's name. Whether a patch changes the root or the provider is decided by the values that differ from the occurrence's current ones; a value equal to the current one is no change.

**Acceptance.**
- When only the name changes, the written name token of the occurrence is replaced in place in either form and in a declaration of any length; the rest of the file is unchanged.
- Whenever the name changes, alone or together with the provider: the new name must be a unique root of the resulting provider (field `patch.name`), must not already be written as another import name in the file (field `patch.name`), and must not equal a visible local name (field `patch.name`).
- Whenever the name changes, no live reference may be bound to the occurrence (INV-3b): a reference written with the old root name would no longer reach it. The refusal is on `patch.name` and names the reference's project and source location.
- Renaming one of two occurrences that share a name is allowed when no reference starts resolving through the remaining one (INV-3b); this repairs a duplicate.
- After the write the occurrence resolves to `@<provider>.<new name>`.

The patch gives a `project` that differs from the occurrence's provider, with or without a changed `name` (a changed name adds every check of US-2).

**Acceptance.**
- The resulting provider must be another loaded project than the selected one (field `patch.project`); the resulting root (the changed name, or the current one) must be a unique root of it (field `patch.name` when the name changes, `patch.project` otherwise).
- When the name does not change, the occurrence's name must be written only once among the file's imports (INV-2); a provider change of one of two occurrences that share a name is refused on `patch.project`. The duplicate is repaired by a name change (US-2).
- An occurrence whose current target does not resolve (an unknown provider or root) can be replaced; its import-item reference gets the new target by the membership checks, and every other reference follows INV-3b.
- In a declaration of one item the provider clause is rewritten in place; the declaration keeps its form, its comments and both terminators.
- In a declaration of several items the occurrence leaves the declaration as `removeImport` removes an item, and a new, syntactically complete declaration with the resulting name and provider, in the same form (braced or bare) and without terminators, is written on its own line directly after the original declaration. Its place is fixed by the text after the original declaration's end (its provider and, when present, its terminator) on the same line. Line breaks the write inserts use the file's line ending, the one of its first line break, and `\n` when the file has none.
  - Only whitespace and comments that end on that line follow: they stay on the original declaration's line, and the new declaration is inserted after that line's line break. When that line is the file's last line and has no line break, a line break is added before the new declaration and the file still ends without one. `import a, b from 'p'; // keep` (no final line break), moving `b` to `q`, becomes `import a from 'p'; // keep` + line break + `import b from 'q'`.
  - Another top-level construct follows: a line break and the new declaration are inserted directly after the original declaration's end, the whitespace between that end and the construct is replaced by one line break, and the construct and the rest of the line follow unchanged. `import a, b from 'p'; import c from 'r'; // c` becomes three lines: `import a from 'p';`, `import b from 'q'`, `import c from 'r'; // c`.
  - A comment that continues onto later lines follows, possibly after comments that end on that line: the comments that end on the line stay after the original declaration; a line break and the new declaration are inserted after the last of them (directly after the original declaration's end when there is none), and the continuing comment, with the whitespace before it, follows the new declaration unchanged. `import a, b from 'p' /* long` + line break + `comment */` becomes `import a from 'p'` + line break + `import b from 'q' /* long` + line break + `comment */`; `import a, b from 'p' /* keep */ /* long` + line break + `comment */` becomes `import a from 'p' /* keep */` + line break + `import b from 'q' /* long` + line break + `comment */`.
- The original declaration keeps its other items in order, its form, both terminators when present, and every comment inside it, including comments next to the moved item, and a comment that ends on its last line stays on that line. Every construct after it keeps its order and text.
- When the boundary of the selected name, of the name list or of the provider clause cannot be determined in recovered syntax, the replacement is refused on the selector field (`address`, or `name` for the field selector), as `removeImport` refuses an item it cannot remove. The whole edited file must parse after the replacement; a syntax error anywhere in it, including one already there, refuses the replacement on the same field. A syntactically complete occurrence whose target does not resolve is not a syntax failure.
- When the name does not change, every live reference bound to the occurrence keeps its spelling and, after the write, is bound to the replaced occurrence with the same relative path, so that its logical target is `@<new provider>.<root>.<relative path>` (INV-3b); a deployment reference keeps its deployment instance and gets that logical element. A reference whose relative path does not exist under the new root, whose shortened spelling now resolves to another branch, that becomes ambiguous, or that is bound to another occurrence or to a local name after the write is refused on `patch.project` with its project and location. A shortened spelling whose full relative path is the same under the new provider is accepted.
- A provider change must not change the set of written relationships that an unchanged `extend` relationship block of the interpretation applies to: an `extend` in another file whose endpoints keep their bindings, while a relationship written through the replaced occurrence now resolves to other endpoints, would lose or gain that block's contribution. Such a loss or gain is refused on `patch.project` with the location of the `extend` block (decision D9).
- The selected project must accept the resulting occurrence: the provider rules above are LikeC4's own (the provider exists and is not the reading project).
- A shadowed occurrence (its name equals a visible local name, so no reference is bound to it) can change provider; the references bound to the local name keep it.

**Acceptance.**
- A valid selector with an empty patch, or with values equal to the occurrence's current provider and name, changes nothing and returns `changedFiles: []`. The selector is still validated.
- A missing patch, a patch that is not an object (including `null` and arrays), an unknown patch key, and a patch value that is not a string are rejected before any check of the model: on `patch` for the container, on `patch.<key>` for a key.
- The checks run in two phases and the first failure is reported. On the CLI each JSON flag is decoded first, and a flag that is not valid JSON is refused on that flag before any other check.
  - Shape, before the model is read. `updateImport`: the selector (an address of another kind or a malformed nested key on the nested field, as `removeImport` reports `address.kind`; a missing or mistyped `project`, `name` or `file` on that field; an address together with field selectors on `address`), then the patch. `addImport` with `into`: `project`, then `name`, then the shape of `into` (an icon or other non-import address on `into.kind`, a malformed nested key on that key), then `file` given for another file than `into` names (`file`), then `form` (`form`).
  - Model, in this order: no bound project (`address` or `name` for `updateImport`, `into` for the append); selection (a well-formed address with no current match on `address` or `into`; no match or several matches for the field selector on `name`); a read-only file (`address` or `into` for an address, `file` for the field selector, as `removeImport` reports it); the provider match of `into` (`project`); membership; syntax of the edited file; references.
  - With a stale address and a malformed patch the patch is reported.
- Any refusal leaves every source unchanged. A successful write changes the occurrence's file only and returns it in `changedFiles`.
- Addresses follow the released source-address rules unchanged: an address issued by this mutator carries the revision of its file and is current only at that revision; an address from another instance or without a revision matches by the file's content, so it matches again when the file's text is restored exactly. A write to another file leaves an address usable; a no-op does not change the revision.
- In `apply` the operations run in order on one model, and a refusal of any operation publishes nothing: an operation whose address no longer matches because an earlier operation of the same batch changed its file's text is refused on its indexed field (`mutations[i].address` or `mutations[i].into`), and the batch ends without publishing the earlier operations and without success lines. Errors of writing the output keep their released behaviour, including what the batch guide documents for a failed physical write.
- Selection failures (no bound project, no match, several matches, read-only file) are refused as `removeImport` refuses them, on the selector fields.

**Acceptance.**
- `apply` accepts `into` on `addImport` and a new `updateImport` operation with the selector fields of `removeImport` and a `patch` object; the standalone CLI offers `--into <json>` on `add-import` and a new `update-import` command with the selector flags of `remove-import` and `--patch <json>`.
- The three surfaces report the same field: `into` / `mutations[i].into` / `--into`; `patch.project` / `mutations[i].patch.project` / `--patch` with the nested key; and so on for every field, as the released transports map nested fields of JSON arguments. A nested shape error of `into` names the nested key, as `address` does for `removeImport`.
- `into.file` and `address.file` given with the host path separator on the CLI are accepted as `address.file` is for `remove-import`. An address printed by `list-imports --json` is accepted unchanged by `add-import --into`, `update-import --address`, and the `apply` operations.
- After a successful write `listImports` reports the changed occurrence, and `importedFrom` of an element reached through it names the new provider and that occurrence. The other contributing occurrences keep their provider, name and file, with current ranges and addresses (an address in the edited file changes with its content). An element whose last contributing occurrence moved to another provider is no longer reported as imported from the old one; an element still reached through another occurrence keeps it.
- README and the guides describe `into`, the replacement, the reference policy and the refusals; the changelog lists both changes under lc4m-15.72 and lc4m-15.73.
- The coverage matrix rows `ImportsFromPoject`, `ImportsFromPoject › { a, b } / bare list` and `Imported` report Add and Update for the new behaviour with their limits, and `npm run lint` passes the grammar coverage check.

- The appended name is already written in the file (in any declaration) → refused on `name`.
- Replacement provider lacks the descendant a live reference uses (`remote.leaf` without `leaf`) → refused with the reference.
- A shortened reference `remote.api` bound to `@p.remote.backend.api`: accepted when the new provider has `remote.backend.api`; refused when its unique `api` is under another branch, even if `remote.backend.api` also exists elsewhere in it.
- A reference outside the occurrence's file bound through a view scope (including a scope inherited through `extends` from another file) or a deployment instance → checked as any reference (INV-3b); global predicates and styles, view-block styles and nested dynamic steps are written references and are checked the same way.
- An append opens the scope of a view of the new root, and a reference inside that view resolved to a local element of the same name → refused on `into` (D8).
- A declaration followed by another construct on the same line, a trailing comment continuing onto later lines, CRLF line endings, a file without a final line break → the split follows US-3's placement rule.
- An `extend` relationship block in another file applies to a relationship written through the replaced occurrence; after the change it would no longer apply, or it would start to apply to another one → refused on `patch.project` (D9).
- The edited file has a syntax error outside the selected declaration → both writes are refused (`into`, or the selector field).
- Two occurrences share a name: a provider change of one → refused on `patch.project`; a name change of one → allowed when no reference starts resolving through the other.
- An occurrence whose target does not resolve → can be replaced; its new target is checked by INV-2.
- Two files of the selected project import the same root name from different providers: replacing one occurrence changes only the references bound to it; references bound to the other file's occurrence keep their targets.
- A file another project reads through its include configuration: its imports resolve in that project, it is not editable, and both writes are refused on the selector or `into` field; its references are unchanged.
- The new name of a replacement matches a dangling reference, or one of two duplicate `remote` imports is renamed so that a previously ambiguous reference would resolve through the other → refused.
- Splitting a list that has comments between items, a comment next to the moved item, a trailing `//` comment, or both terminators → the original declaration keeps them (INV-7).
- Concurrency: none; the mutator is single-threaded and addresses follow the released revision rules.

- SC-004 · A root replacement without bound references rewrites the name token only; with a bound reference it is refused on `patch.name` with the reference's location; a collision with an import name or a visible local name is refused on `patch.name`. The patch classes are distinguished: name only, provider only, both changed (succeeds with the checks of both), and each with the other field present but equal to the current value (treated as unchanged).
- SC-005 · A provider replacement of a one-item declaration rewrites the provider in place; of a longer list it writes a new declaration directly after the original in the same form, keeping the other items, both terminators and every comment, with exact text for: a trailing line comment, another declaration on the same line, a trailing multi-line comment, a short comment followed by a multi-line comment, CRLF, and no final line break. A shadowed occurrence changes provider and the local references keep their targets. A provider change of a duplicated name is refused on `patch.project`; an unresolved occurrence is replaced; a syntax error elsewhere in the file refuses the replacement on the selector field. The three placement cases of US-3 give exactly the texts given there, with LF and CRLF files.
- SC-006 · After a provider replacement every reference bound to the occurrence has the logical target with the same relative path under the new provider, separately for: a reference in the file; a view of the root in the file; a view inheriting that scope through `extends` from another file; a deployment reference through `instanceOf` in another file, which keeps its instance; a global predicate or style; a nested dynamic step. A missing descendant, a shortened reference moving to another branch, a capture of an unrelated, dangling or ambiguous reference, or a shift to another occurrence or a local name is refused on `patch.project`.
- SC-007 · With two files importing the same root name from different providers, a replacement in one leaves the other file's bindings unchanged; a replacement that would make an `extend` relationship block in the other file lose or gain its relationship is refused on `patch.project` with the block's location; a file another project reads through include stays unchanged and is refused for both writes.
- SC-008 · An empty or identical patch returns `changedFiles: []` with the selector validated; missing, non-object and mistyped patches are refused on `patch` or `patch.<key>`; with a stale address and a malformed patch the patch is reported; a wrong address kind is refused on the nested key and a well-formed address without a match on `address` or `into`.
- SC-009 · The SDK, `apply` and the CLI give the same text and the same refusal fields for the same inputs (for example `patch.project`, `mutations[0].patch.project`, `--patch.project`), and an address printed by `list-imports --json` round-trips into both new writes, also with the host path separator.
- SC-010 · An `apply` batch whose second operation uses an address of the file its first operation changed is refused on `mutations[1].address` for `updateImport` and on `mutations[1].into` for `addImport`, with neither the source (`--in-place`) nor a separate output (`--output`) written and no success line printed. An address printed by `list-imports --json` matches again after the batch restores the file's exact text. In the SDK an address issued by the same mutator is refused after the text is restored, and stays usable after a no-op and after a write to another file.

- SC-011 · Calls without `into`, `removeImport` and the other writes keep their released outputs (existing tests pass unchanged).
- SC-012 · `listImports` and `importedFrom` after a replacement name the new provider and the current occurrence; the other contributing occurrences keep their provider, name and file with current addresses; the old provider's element is no longer reported when its last contribution moved, and is still reported while another occurrence imports it.
- SC-013 · The three coverage rows report Add and Update with their limits, and `npm run lint` passes.

#### Сделать
- src/mutator/mutator.ts: `selectImportOccurrence(selector, byAddress)` extracted from `removeImport`: the matches over `this.listImports()` (address by `matchesSourceAddress`; else written provider, name and optional file), exactly one [`address` / `name`], then `requireEditable(declaration.file, byAddress ? 'address' : 'file')`. `removeImport` keeps its own preamble (bound project, selector conflict, `project`) and calls it; its behaviour is unchanged (INV-5).
- src/query/workspace-index.ts: `WorkspaceIndex.hasRoot(name)` (a root element declared in this index, without imports) and `DocumentReferenceResolver.localName(name)` (the document scope of the file, then `hasRoot`; never an import) — the "visible local name" of Terms.
- src/mutator/mutator.ts: `updateImport(selector: UpdateImportSelector, patch: ImportPatch): { changedFiles: string[] }` with JSDoc (inputs, effects, refusal fields, reference policy). `field` is `address` for an address selector, else `name`. In this order (field in brackets):
  1. shape: `checkImportSelectorShape(selector)`, then `checkImportPatchShape(patch)` (T001);
  2. no bound project [`field`];
  3. `selectImportOccurrence` [`address` / `name`; read-only `address` / `file`];
  4. classification: `nameChanged = patch.name !== undefined && patch.name !== item.name`, `providerChanged = patch.project !== undefined && patch.project !== declaration.project` (the written provider); neither → return `{ changedFiles: [] }` (no edit, no revision change);
  5. membership (INV-2), with `provider = providerChanged ? patch.project : declaration.project` and `name = nameChanged ? patch.name : item.name`: when `providerChanged`, a loaded project other than the selected one, writable as an import: `isSingleImport` on `importDeclarationText` of the provider with the fixed, always declarable name `x` in place of `name`, so that an invalid `patch.name` cannot make the provider look unwritable [`patch.project`]; `isDeclarableName(name)` and a unique root `rootDeclaration(name)` of `provider` [`patch.name` when `nameChanged`, else `patch.project`]; when `nameChanged`, no other import of the file is written `name` and `name` is not a visible local name of the file (`localName`) [`patch.name`]; when not `nameChanged`, `item.name` is written once among the file's imports [`patch.project`];
  6. edits: `updateImportEdits(doc, declaration, item, { project?, name? }, field)` (T004) [`field`];
  7. `refusedOn(field, () => applyEditGroups(new Map([[file, edits]]), field, undefined, verify, undefined, undefined, verification))`, with `refField = nameChanged ? 'patch.name' : 'patch.project'`:
     a. syntax: `applyEditGroups` parses the staged file before any verification, so a parse error anywhere in the edited file is refused on `field` after every membership check of steps 3 and 5 and before any reference check;
     b. post-write membership, in `verify` (called for the selected interpretation before the `try` of `rejectUnstableProjectReferences`, so it is never deferred): the replaced occurrence is the one item named `name` among `readImportDeclarations` of the prospective file and its import-item entry in the `after` catalogue resolves to `@<provider>.<name>`, else [`refField`];
     c. references, in `verification = { each: () => {}, complete: () => {}, selectedComparison }` (T002): the refusals of every interpretation inside the `try`, `selectedComparison` included, are deferred until the loop ends (`complete` present), so no reference refusal of an interpretation visited before the selected one can precede b. `selectedComparison`: `replacementReferenceViolation(before, after, carry, { selected: item location, replaced, from: '@<declaration.project>.<item.name>', to: '@<provider>.<name>', nameChanged })` → `projectReferenceError(project, refField, record.entry, …)` with the reference's project and location; then, when not `nameChanged`, `extendApplicabilityViolation(this.authoredRelationshipIndex(before.workspace, current), this.authoredRelationshipIndex(after.workspace, prospective), files of prospective, carry)` (receivers by the effective contribution, T002) → `InvalidWriteError('patch.project', …, [authoredRelationshipLocation(block) with the project])`.
  The resulting order on every surface is membership (steps 3, 5, 7b) → syntax (7a) → references (7c), as US-4 orders them. An occurrence whose current target does not resolve is replaced the same way (its import-item reference is the subject, INV-2 decides its new target).
- src/mutations-file.ts: `Mutation` member `{ op: 'updateImport' } & UpdateImportSelector & { patch: ImportPatch }`; `MUTATION_FIELDS.updateImport = { project: str, name: str, file: str, address: json, patch: reqJson }`; `validateMutation`: `formChecks('updateImport', path, () => { checkImportSelectorShape(m); checkImportPatchShape(m.patch); })` (fields `address…`, `project`, `name`, `file`, `patch`, `patch.<key>` under `mutations[i].`).
- src/operations/run-operation.ts: `updateImport` case: `mutator.updateImport(selector of m, m.patch)`; the line `  updateImport: updated an import in '<file>'` when `changedFiles` is not empty, none for a no-op (the standalone text then prints the generic `updateImport: done`) — decision D10 of the plan.
- src/cli/operation-commands.ts: `updateImport` added to the operations whose `project` flag is `--provider`; the command `update-import` with `--address`, `--provider`, `--name`, `--file`, `--patch` follows from the table.
- src/cli/encoding.ts: `normalizeWriteFileSelectors` translates the host separator in `address.file` of `updateImport`; `writeErrorDetail` prints the `related` locations for `updateImport` (added to the operations whose detail carries them, one indented line `[<project>] <file>:<line>:<column>` each, as for the selected writes), so the `extend` block of a D9 refusal reaches `apply` (`program.ts`) and `update-import` (`asFlagError`) as it reaches `error.related` in the SDK (US-5).
- src/index.ts: nothing beyond T001's exports (the method is on `LikeC4Mutator`). tests/types/project-address-contract.ts: an address read from `listImports()` is accepted as the `address` of `UpdateImportSelector`; `ImportPatch` accepts `{}`, `{ project }`, `{ name }`, both (compiled by `npm run lint`).
- Gate (class): `npm run build` and `npm run lint` green (`EVERY_METHOD_CLASSIFIED` sees `updateImport` as an op); and the classes the test plan covers:
  - patch classes — name only, provider only, both, each with the other value present and equal — in braced and bare declarations of one and several items; collisions with an import name and with a visible local name; a bound reference under a name change (SC-004); a writable provider with an undeclarable `patch.name` refused on `patch.name`, and an unwritable provider with an undeclarable `patch.name` refused on `patch.project` (US-4 order);
  - phase order (ОСТ-2-5), each with the source unchanged: a membership conflict (`patch.name` colliding with another import) together with a syntax error outside the import → `patch.name`; a syntax error outside the import together with a reference-policy violation (a bound reference losing its descendant) → the selector field;
  - provider in place and split texts, both terminators, comments, the three placement cases with LF and CRLF, including the mixed tail `import a, b from 'p' /* keep */ /* long` + line break + `comment */` → `import a from 'p' /* keep */` + line break + `import b from 'q' /* long` + line break + `comment */`, no final line break (the placement texts of D10 and T004); a shadowed occurrence; a duplicated name refused on `patch.project` and repaired by a name change; an unresolved occurrence replaced; a syntax error elsewhere refused on the selector field (SC-005);
  - INV-3b, each physical target observed through the native linker (`linkedReferences` of `tests/helpers/likec4-model.ts`), for a reference in the file, a view of the root in the file, a view inheriting the scope through `extends` from another file (the import occurrence its references bind to is proved to be the replaced one, not another import of the same name), `instanceOf` in another file (instance kept), a global predicate or style, a nested dynamic step; refusals for a missing descendant, a shortened reference moving branch, capture of an unrelated, dangling or ambiguous reference, a shift to another occurrence or a local name (SC-006);
  - two files importing the same root from different providers; an `extend` relationship block in the other file losing or gaining its relationship, refused on `patch.project` with the block's project and location; a replacement accepted when the only block that changes matching carries nothing but an undeclared tag (`#missing`), which LikeC4 does not apply before or after (D9 with the effective contribution, checked against `nativeLogicalProjects`); a file another project reads through include refused for both writes (SC-007);
  - empty and identical patches with the selector still validated; malformed patches on `patch` / `patch.<key>`; stale address with a malformed patch → patch; wrong address kind on the nested key (SC-008);
  - the same text and fields in the SDK, `apply` (`mutations[i].patch.project`) and `update-import` (`--patch.project`, `--address…`, `--provider`), host separator; for the D9 refusal the `extend` block's `[<project>] <file>:<line>:<column>` is asserted together with the field on all three surfaces (`error.related` in the SDK, the detail lines of `apply` and the CLI); an address from `list-imports --json` accepted (SC-009); SC-010 for `mutations[1].address`, the restored-text match in `apply`, and in the SDK refusal after restore, use after a no-op and after a write to another file;
  - `listImports` / `importedFrom` after a replacement (SC-012); released outputs of every other write unchanged (SC-011).

#### Тесты
- строка 12 матрицы: US-2, SC-004 (текст смены имени): `updateImport` с новым `name` в фигурной и голой декларации из одного и нескольких имён — заменён только токен имени, остальной файл байт в байт; патч с `project`, равным текущему, даёт тот же текст; `listImports` даёт `@<provider>.<new>`; нативная валидация. Вызов возвращает ровно `{ changedFiles: [<file>] }`. Краснеет, если возвращён не тот `changedFiles`, декларация перерисована, произошло разделение или переписан провайдер. Образец `tests/mutator/project-import-edits.test.ts` (I01); не даёт: замены имени · unit · `tests/mutator/project-import-update-text.test.ts` · new · волна
- строка 13 матрицы: US-3, SC-004, SC-005 (провайдер на месте, D10 b): декларация из одного имени, фигурная и голая, с комментариями и обоими терминаторами — переписан только провайдер (`"p"` → `'q'`, всегда одинарные кавычки), форма, комментарии и терминаторы на месте; смена провайдера и имени вместе меняет оба токена; патч с `name`, равным текущему, — только провайдер. Вызов возвращает ровно `{ changedFiles: [<file>] }`. Краснеет, если возвращён не тот `changedFiles`, потерян терминатор или комментарий, форма сменилась, сохранена исходная кавычка, декларация разделена. Образец `tests/mutator/project-import-edits.test.ts` (W1, C1); не даёт: переписи провайдера · unit · `tests/mutator/project-import-update-text.test.ts` · new · волна
- строка 14 матрицы: US-3, D6, SC-005, INV-1, INV-7 (разделение, сохранение комментариев): смена провайдера первого, среднего и последнего имени фигурного и голого списка с комментариями между именами, комментарием рядом с перемещаемым именем, хвостовым `//` и обоими терминаторами — исходная декларация сохраняет прочие имена по порядку, форму, оба терминатора и все комментарии (рядом с перемещённым тоже); новая декларация той же формы без терминаторов на своей строке сразу после исходной; уже существующая декларация провайдера `q` не тронута. Вызов возвращает ровно `{ changedFiles: [<file>] }`. Краснеет, если возвращён не тот `changedFiles`, комментарий потерян или перенесён в новую декларацию, терминатор скопирован в новую, форма сменилась, имя слито в существующую декларацию `q`. Образец `tests/mutator/project-import-edits.test.ts` (I01 «removes … without losing the neighboring import or comment»); не даёт: вставки новой декларации · unit · `tests/mutator/project-import-update-text.test.ts` · new · волна
- строка 15 матрицы: US-3, SC-005 (три случая места, D10 a): точный текст файла для LF и CRLF — хвостовой комментарий строки (`import a, b from 'p'; // keep` без последнего перевода → `import a from 'p'; // keep` + перевод + `import b from 'q'`, файл по-прежнему без последнего перевода); другая конструкция на той же строке (`import a, b from 'p'; import c from 'r'; // c` → три строки); многострочный хвостовой комментарий (`import a, b from 'p' /* long` + перевод + `comment */`); комментарий перед конструкцией остаётся перед ней; файл без переводов строки получает `\n`. Вызов возвращает ровно `{ changedFiles: [<file>] }`. Краснеет, если возвращён не тот `changedFiles`, новая декларация не на месте US-3, вставлен `\n` в CRLF-файл, добавлен последний перевод строки или пробел перед конструкцией не заменён одним переводом. Образец `tests/mutator/line-endings.test.ts`; не даёт: правила места разделения · unit · `tests/mutator/project-import-update-text.test.ts` · new · волна
- строка 16 матрицы: US-3, SC-005, ОСТ-3-3 (смешанный хвост — ремонт спеки 1): `import a, b from 'p' /* keep */ /* long` + EOL + `comment */`, перенос `b` в `q` → ровно `import a from 'p' /* keep */` + EOL + `import b from 'q' /* long` + EOL + `comment */`, плюс вариант с двумя короткими комментариями; один параметризованный тест на LF и CRLF файла (EOL вставки — первый перевод строки файла). Разводить LF и CRLF нельзя: одно утверждение о месте и переводе строки. Вызов возвращает ровно `{ changedFiles: [<file>] }`. Краснеет, если возвращён не тот `changedFiles`, `/* keep */` уехал на строку новой декларации, новая декларация встала после `/* long … */` или перед `/* keep */`, или вставлен перевод строки не того вида (`\n` в CRLF-файле, `\r\n` в LF-файле). Образец `tests/mutator/line-endings.test.ts`; не даёт: смешанного хвоста · unit · `tests/mutator/project-import-update-text.test.ts` · new · волна
- строка 17 матрицы: SC-006, INV-3b, D4, D5, D7 (принятие по маршрутам привязки): смена провайдера `remote` на `q` с теми же относительными путями — вызов возвращает `{ changedFiles: [<file>] }`, ссылки сохраняют написание, нативная `declaration` после записи — тот же относительный путь под `@q.remote`, вхождение по нативный путь вхождения (`tests-rationale.md`, «Нативный путь вхождения»): своя ссылка — `importSite` первого сегмента (`linkedCatalogueReferences` с `importLocations`); унаследованная область — `view-extends` представления ссылки → `declaration` базового представления (`viewDeclarationLocations`) → его `view-of` → `importSite`; развёртывание — `deploymentPath` (`deploymentPathLocations`) → объявление экземпляра → его `instance-of` → `importSite` — заменённое вхождение; маршруты: ссылка в файле, в т.ч. сокращённая `remote.api` при `remote.backend.api` в обоих провайдерах; `view of remote` в файле; представление, наследующее область через `extends` из другого файла; `instanceOf remote` в другом файле и `deployed.api`, сохраняющая экземпляр (`deploymentPath` различает экземпляры); глобальный предикат, глобальный стиль, стиль блока `views`; вложенный динамический шаг; на месте и при разделении. Краснеет, если маршрут не связан с вхождением (запись отклонена) или ожидаемая цель вычислена переразрешением написания. Образец `tests/query/project-view-references.test.ts`, `tests/mutator/project-imported-deployments.test.ts`; не даёт: смены провайдера; отказов по контекстам — строка 53 · unit · `tests/mutator/project-import-update-references.test.ts` · new · волна
- строка 18 матрицы: SC-006, INV-3b (отказы — провайдер без потомка, сокращение в другую ветку): новый провайдер без `leaf` при живой `remote.leaf` → `patch.project` с `related` `[app] <file>:<line>:<column>`, то же для ссылки через наследуемую область в другом файле и через экземпляр развёртывания; сокращённая `remote.api` при `@p.remote.backend.api`, чей единственный `api` в `q` в другой ветке, хотя `remote.backend.api` в `q` есть → `patch.project`; источник без изменений. Краснеет, если сравнение по написанию, а не по относительному пути, или маршрут через представление или развёртывание не сравнивается. Образец `tests/mutator/project-reference-stability.test.ts` (R05 потомки); не даёт: смены провайдера · unit · `tests/mutator/project-import-update-references.test.ts` · new · волна
- строка 19 матрицы: SC-006, D5, INV-3b, US-2, US-3 (захват, сдвиг и крайние вхождения): новое имя совпадает с висячей ссылкой `ghost.x` → `patch.name`; переименование одного из двух `remote`, после которого прежде неоднозначная ссылка разрешилась бы через другое → отказ; ссылка, после записи привязанная к другому вхождению или к локальному имени → `patch.project`; смена провайдера одного из двух одноимённых вхождений → `patch.project`, а переименование одного из них, когда ни одна ссылка не начинает разрешаться через оставшийся, принято (ремонт дубля); вхождение с неразрешённой целью (`'missing'` и неизвестный корень) заменено и ведёт к новому корню; затенённое вхождение (имя = локальный элемент) меняет провайдера, ссылки на локальное имя сохраняют локальную нативную `declaration`. Отказы — источник без изменений. Краснеет, если проверяются только привязанные ссылки, неразрешённые до записи не обязаны остаться неразрешёнными, неразрешённое вхождение отклонено, дубль пропущен при смене провайдера или затенённые ссылки сдвинулись на импорт. Образец `tests/mutator/project-import-edits.test.ts` (I02 `duplicate`, I03 `pending`, I01 локальный `peer`); не даёт: замены · unit · `tests/mutator/project-import-update-references.test.ts` · new · волна
- строка 20 матрицы: US-2, SC-004 (смена имени при живой привязке): живая ссылка через вхождение при смене имени (одного и вместе с провайдером) → `patch.name` с местом ссылки, источник без изменений; без привязанных ссылок смена имени принята. Краснеет, если смена имени проверяется политикой смены провайдера (относительный путь) или поле `patch.project`. Образец `tests/mutator/project-import-edits.test.ts` (I02 live binding); не даёт: замены · unit · `tests/mutator/project-import-update-references.test.ts` · new · волна
- строка 22 матрицы: SC-007 (несколько видимых привязок, сценарий координатора): два файла проекта `app` импортируют `remote` из `p` и из `r`; замена в первом меняет только привязанные к нему ссылки, нативные `declaration` и вхождения ссылок второго файла прежние; файл `shared`, который другой проект читает через include: `updateImport` по адресу → `address`, по полям → `file`, его ссылки (нативно у обоих проектов) и байты без изменений. Разводить нельзя: поле, привязки и байты утверждаются вместе в одном отказе. Краснеет, если привязка ключуется именем корня, а не вхождением, или файл include принят как редактируемый. Образец `tests/mutator/project-import-edits.test.ts` (I01, I02 `shared`); не даёт: замены · unit · `tests/mutator/project-import-update-references.test.ts` · new · волна
- строка 23 матрицы: SC-007, D9, US-3, ОСТ-2-1, ОСТ-3-1 (потеря и появление вклада `extend` в двух файлах): `app/a.c4` пишет отношения через своё вхождение `remote`, `app/b.c4` — блоки `extend … { #tag }` через своё неизменное вхождение; смена провайдера в `a`: (а) один блок теряет отношение; (б) блок, указывающий на `q`, получает отношение; (в) в одной замене один неизменный блок теряет отношение, а другой получает, общее число применений по интерпретации прежнее. Все → `patch.project` с `related` `[app] app/b.c4:<line>:<column>` блока, чьё множество отношений изменилось, источник без изменений; эталон — `nativeLogicalProjects` до записи и на буквальном тексте «после»: применение каждого блока по месту отношения (`file`, `offset`). Краснеет, если блоки `extend` не сравниваются, сравнивается одна сторона (потеря без появления) или общее число вместо множества у каждого блока (случай (в) проходит). Образец `tests/mutator/logical-relationship-identity.test.ts` (`nativeLogicalProjects`), `tests/mutator/project-imported-relationships.test.ts`; не даёт: смены провайдера · unit · `tests/mutator/project-import-update-references.test.ts` · new · волна
- строка 24 матрицы: D9, ОСТ-3-1 (действующий вклад и неизменность блока): (а) блок с единственным необъявленным `#missing`, который LikeC4 не применяет ни до, ни после, — замена принята; (б) блок с `#missing` и объявленным тегом (или иным действующим свойством) в том же положении — непустой вклад, потеря отношения → `patch.project` с местом блока; (в) блок, чьи концы пишутся через заменяемое вхождение (не неизменный), — замена принята при пройденном INV-3b, а `nativeLogicalProjects` показывает различимые множества отношений блока до (`@p…`) и после (`@q…`). Эталон по каждому случаю — `nativeLogicalProjects` до и на тексте «после». Краснеет, если используется сырой `nativeApplicability` (ложная потеря в (а)), любой `#missing` выключает блок ((б) проходит), или «неизменным» считается блок, концы которого следуют за вхождением ((в) отклонён). Образец `tests/mutator/logical-relationship-identity.test.ts`; не даёт: пустого и смешанного вклада · unit · `tests/mutator/project-import-update-references.test.ts` · new · волна
- строка 25 матрицы: SC-012, US-5 (чтения после замены): `listImports` сообщает изменённое вхождение с новым провайдером и именем и текущим адресом; прочие вхождения сохраняют провайдера, имя и файл с текущими диапазонами и адресами; `importedFrom` элемента через него называет нового провайдера и это вхождение; элемент, чей последний вклад ушёл к другому провайдеру, больше не `importedFrom` старого; элемент, ещё достижимый через другое вхождение, сохраняет его. Краснеет, если чтения кэшируют старую декларацию или адреса правленого файла не обновлены. Образец `tests/query/project-imported-elements.test.ts`; не даёт: записи · unit · `tests/mutator/project-import-update-references.test.ts` · new · волна
- строка 26 матрицы: US-4, SC-008, SC-010 (no-op, выбор и адреса в SDK): пустой патч и патч со значениями, равными текущим, → `{ changedFiles: [] }`, `serialize()` прежний, адрес после no-op годен (ревизия не сменилась); селектор всё равно проверяется — устаревший адрес с пустым патчем → `address`; несвязанный мутатор → `address` / `name`; нет совпадения → `address` / `name`; несколько совпадений полевого селектора → `name` (как `removeImport`); адрес, выданный мутатором, после правки файла и возврата точного текста тем же мутатором → `address`, после записи в другой файл годен; адрес без `revision` после возврата текста принят. Краснеет, если no-op пишет правку или сдвигает ревизию, поле отказа выбора отличается от `removeImport` или запись в другой файл делает адрес устаревшим. Образец `tests/mutator/project-import-edits.test.ts` (I02, I03); не даёт: `updateImport` · unit · `tests/mutator/project-import-update-inputs.test.ts` · new · волна
- строка 27 матрицы: US-4, SC-008 (форма): патч отсутствует, `null`, массив, строка → `patch`; неизвестный ключ → `patch.<key>`; не-строковое значение → `patch.<key>`; устаревший адрес + испорченный патч → `patch`; испорченный селектор + испорченный патч → поле селектора (адрес иконки → `address.kind`; полевой селектор без `project` → `project`); испорченный вложенный ключ адреса → `address.<key>`; адрес вместе с полями селектора → `address`; нет `project` → `project`; нет `name` → `name`; не-строка `file` → `file`. Источник без изменений. Краснеет, если модель читается до проверки формы или порядок селектор → патч нарушен. Образец `tests/mutator/project-import-edits.test.ts` (I03 `invalid`); не даёт: патча · unit · `tests/mutator/project-import-update-inputs.test.ts` · new · волна
- строка 29 матрицы: US-2, US-3, INV-2, ОСТ-3-4, ОСТ-3-5 (членство и порядок): провайдер — выбранный проект или незагруженный → `patch.project`; корня нет у нового провайдера при неизменном имени → `patch.project`, при новом имени → `patch.name`; неуникальный корень (`duplicate` в двух файлах провайдера) при неизменном имени → `patch.project`, при новом имени → `patch.name`; новое имя совпадает с другим импортом файла → `patch.name`; с видимым локальным именем — элементом области документа и корнем проекта в другом файле, в т.ч. корнем, объявленным дважды, → `patch.name`; загруженный провайдер + `name: 'two words'` → `patch.name`; непредставимый провайдер (ID с переводом строки) + `two words` → `patch.project`. Источник без изменений. Краснеет, если представимость провайдера проверяется с `patch.name` (первый случай уходит на `patch.project`), поле проверки корня не зависит от смены имени, дубль корня не считается локальным именем или порядок членства иной. Образец `tests/mutator/project-import-edits.test.ts` (I02 таблица `multilineProvider`); не даёт: полей `patch.*` · unit · `tests/mutator/project-import-update-inputs.test.ts` · new · волна
- строка 30 матрицы: US-4, ОСТ-2-5, ОСТ-3-6 (порядок фаз замены): коллизия `patch.name` с другим импортом + синтаксическая ошибка вне импорта → `patch.name`; синтаксическая ошибка вне импорта + нарушение INV-3b (потеря потомка) → поле селектора (`address` / `name`) с текстом синтаксической ошибки и без `related`; одна синтаксическая ошибка вне импорта → поле селектора; источник без изменений. Краснеет, если синтаксис раньше членства или ссылки раньше синтаксиса. Образец — нет · unit · `tests/mutator/project-import-update-inputs.test.ts` · new · волна
- строка 32 матрицы: SC-009, US-5, INV-6, ОСТ-3-4 (транспорт замены): одни входы через SDK, `apply` и `update-import` дают один текст (на месте и с разделением) и одно поле отказа — `patch.project` / `mutations[0].patch.project` / `--patch.project`, `patch.name` / … / `--patch.name`, `patch` / `--patch`, `address.kind` / `--address.kind`, `name` / `--name`, `file` / `--file`, `project` / `--provider`; пара ОСТ-3-4 (представимый провайдер + `two words` → `patch.name`; непредставимый + `two words` → `patch.project`) на трёх поверхностях; адрес из `list-imports --json` принят `--address` и `apply`; `address.file` с разделителем хоста принят. Разводить нельзя: утверждение — равенство поверхностей. Краснеет, если транспорт иначе отображает вложенное поле или нормализация пропускает `address.file` у `updateImport`. Образец `tests/cli/cli-project-transport.test.ts` (C10, C11), `tests/cli/cli-deployment-relationship-address.test.ts`; не даёт: `--patch` · unit · `tests/cli/cli-import-update-transport.test.ts` · new · волна
- строка 33 матрицы: SC-007, SC-009, D9, ОСТ-3-2 (место блока `extend` на трёх поверхностях): отказ строки 23 (потеря) — SDK `error.field = 'patch.project'` и `error.related` с `{ project: 'app', file: 'app/b.c4', line, column }`; `apply` — `mutations[0].patch.project:` и строка `[app] app/b.c4:<line>:<column>`; `update-import` — `--patch.project:` и та же строка. Разводить нельзя: поле и место блока утверждаются вместе на каждой поверхности. Краснеет, если `writeErrorDetail` не печатает `related` для `updateImport` или место блока не доходит до SDK. Образец `tests/cli/cli-project-transport.test.ts` (C10 «foreign use that blocks icon removal»); не даёт: блока `extend` · unit · `tests/cli/cli-import-update-transport.test.ts` · new · волна
- строка 34 матрицы: US-4, SC-008 (форма в транспорте): `--patch` и `--address` с невалидным JSON отклонены на своём флаге раньше прочих проверок; `apply` без `patch` → `mutations[0].patch`; `patch: null`, массив → `mutations[0].patch` / `--patch`; неизвестный ключ → `mutations[0].patch.bogus` / `--patch.bogus`; ничего не записано. Краснеет, если `patch` не обязателен в `apply` или JSON декодируется после модели. Образец `tests/cli/cli-project-transport.test.ts` (C10 `invalid`); не даёт: `patch` · unit · `tests/cli/cli-import-update-transport.test.ts` · new · волна
- строка 35 матрицы: SC-010, INV-4, US-4 (пакет замены): `[updateElement в файле X, updateImport с адресом X]` → `mutations[1].address`, ни `--in-place`, ни `--output` (страж) не записаны, строк успеха нет; пакет, который правит X и возвращает его точный текст, затем `updateImport` с адресом из `list-imports --json` — принят. Краснеет, если ранняя операция опубликована или адрес по содержимому не совпадает после возврата. Образец `tests/cli/cli-project-transport.test.ts` (C11); не даёт: `updateImport` · unit · `tests/cli/cli-import-update-transport.test.ts` · new · волна
- строка 36 матрицы: US-5 (строки вывода, D10 c): `apply` печатает `  updateImport: updated an import in '<file>'` для изменения и не печатает строку для no-op (только итог); `update-import` без `--json` печатает ту же строку для изменения и `updateImport: done` для no-op; `--json` — разобранный JSON равен `{ "operation": "updateImport", "result": { "changedFiles": ["<file>"] } }` для изменения и `{ "operation": "updateImport", "result": { "changedFiles": [] } }` для no-op. Краснеет, если no-op печатает строку изменения, строка изменения иная или конверт несёт другой `result`. Образец `tests/cli/cli-project-transport.test.ts` (C09 строки); не даёт: no-op · unit · `tests/cli/cli-import-update-transport.test.ts` · new · волна
- строка 37 матрицы: US-5, INV-6 (команды из таблицы операций): TC-051 сверяет `CASES` со справкой CLI (`:2101`) и `REJECTIONS` с `CASES` (`:3699`) — в обе таблицы добавлен `update-import`: случай `CASES` (смена провайдера `providerRoot` модели `transportImport` на второй провайдер, добавленный в `transportProviders`, `transportConfigs` и `transportProjects`) и случай `REJECTIONS` с реальным отказом через команду и `apply` (например, незагруженный провайдер → `patch.project` / `--patch.project`); строки 8–11 подтверждают для них: файлы команды = файлы `apply`, строка `apply`, конверт `--json`, поле отказа и неизменные файлы; случаи `add-import` и `remove-import` без изменений. Краснеет (как есть) после T005 до добавления обоих случаев; после — если команда пишет или отказывает не так, как `apply`. Образец — сам файл · unit · `tests/cli/cli-operation-commands.test.ts` · fix · волна
- строка 45 матрицы: SC-011, INV-5 (отказ `removeImport` через области): R03 — удаление избыточного импорта наследуемой области и отказ дублю — без изменений после выноса `selectImportOccurrence`. Краснеет, если вынос сменил выбор или поле · unit · `tests/query/project-view-references.test.ts` · fix · волна
- строка 46 матрицы: SC-011, INV-5 (отказ `removeImport` через развёртывание): R04 — отказ удалению дублирующего импорта — без изменений. Краснеет, если вынос сменил поле или `related` · unit · `tests/query/project-deployment-references.test.ts` · fix · волна
- строка 50 матрицы: US-4, SC-009, ОСТ-3-6 (порядок фаз замены на трёх поверхностях): одни входы через SDK, `apply` и `update-import` — коллизия `patch.name` + синтаксическая ошибка вне импорта → `patch.name` / `mutations[0].patch.name` / `--patch.name`; синтаксическая ошибка вне импорта + нарушение INV-3b (потеря потомка) → `address` / `mutations[0].address` / `--address` (полевой селектор → `name` / `--name`) с текстом синтаксической ошибки, без `related` и без строк `[app] …`; испорченный селектор (адрес иконки) + испорченный патч → `address.kind` / `--address.kind`; полевой селектор без `project` + испорченный патч → `project` / `--provider`; файлы не записаны. Разводить нельзя: утверждение — один порядок на трёх поверхностях. Краснеет, если транспорт проверяет патч раньше селектора или фазы модели переставлены в одном из путей. Образец `tests/cli/cli-project-transport.test.ts` (C10); не даёт: `updateImport` · unit · `tests/cli/cli-import-update-transport.test.ts` · new · волна
- строка 51 матрицы: US-3, US-2, ОСТ-2-5 (восстановленный синтаксис): селектор находит вхождение, но граница выбранного имени, списка имён или провайдера в восстановленном синтаксисе не установлена (фигурная без `}`, голая без строки провайдера) → поле селектора (`address` для адреса, `name` для полей) для смены имени и для смены провайдера; источник без изменений; синтаксически полное вхождение с неразрешённой целью синтаксическим отказом не является (строка 19). Краснеет, если правка выполнена по угаданной границе или отказ на `patch.*`. Образец `tests/mutator/project-import-edits.test.ts` (W1 «recovered import list without its closing brace»); не даёт: замены · unit · `tests/mutator/project-import-update-text.test.ts` · new · волна
- строка 52 матрицы: SC-006, INV-3b, ОСТ-3-5 (потеря нативной привязки к дублированному корню при замене): корень `api` объявлен в двух файлах проекта `app` (`leaf` — под одним), `view of remote { include api.leaf }` до записи нативно связан с локальным `api.leaf` (`rootReference` мутатора считает `api` неразрешённым); смена провайдера `remote` на `q`, у которого `remote.api` без `leaf`, на буквальном тексте ожидаемой записи даёт нативно неразрешённую ссылку → `patch.project` с `related` `[app] <file>:<line>:<column>`; пригодность фикстуры — нативный линкер на текстах до и после; источник без изменений. Краснеет, если ссылка с дублированным корнем до записи считается неразрешённой и её потеря проходит как «осталась неразрешённой». Образец `tests/mutator/project-import-edits.test.ts` (`linkedCatalogueReferences`); не даёт: дублированного корня · unit · `tests/mutator/project-import-update-references.test.ts` · new · волна
- строка 53 матрицы: SC-006, INV-3b (отказы по контекстам): для каждого места — глобальный предикат, глобальный стиль, стиль блока `views`, вложенный динамический шаг — отдельная фикстура, где ссылка через заменяемое вхождение теряет потомка у нового провайдера: → `patch.project` с `related` `[app] <file>:<line>:<column>` именно этого места (глобальный стиль и стиль блока `views` различаются контейнером и строкой, роль у них одна `style-target`); потеря подтверждена нативным линкером на буквальном тексте «после» (`globalReferences` для глобальных); байты прежние. Краснеет, если хотя бы один контекст выпал из политики INV-3b (его случай принят). Образец `tests/query/project-view-references.test.ts` (R03 глобальные и вложенные цепочки); не даёт: замены · unit · `tests/mutator/project-import-update-references.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-67/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not change `removeImport`'s behaviour, `listImports` output, or the reference policy of any other write (INV-5).
- No rename of references when the root changes (Out of scope, D4): a bound reference makes a name change fail.
- No write to a file other than the occurrence's file; no change of the declaration's form (INV-1).
- Guides are T006.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Import write input types and shared shape checks», `T002` «Import reference policies and the selected-interpretation comparison hook», `T003` «addImport with into in the SDK, apply and the CLI», `T004` «Replacement text edits: name token, provider clause and split placement»
- блокирует: `T006` «Import edit guides, README, coverage matrix rows and CHANGELOG», `test:likec4-mutator:tests/cli/cli-project-transport.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-transport.test.ts · волна G-import-writes», `test:likec4-mutator:tests/cli/cli-project-writes.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-writes.test.ts · волна G-import-writes», `test:likec4-mutator:tests/mutator/project-import-edits.test.ts@G-import-writes` «Тесты: tests/mutator/project-import-edits.test.ts · волна G-import-writes», `test:likec4-mutator:tests/query/project-import-links.test.ts@G-import-writes` «Тесты: tests/query/project-import-links.test.ts · волна G-import-writes»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-writes` «Addressed import append and replacement» · задача 3 из 8

#### Источники
- требования: docs/plan/lc4m-67/spec.md (Terms, US-2, US-3, US-4, US-5, D3, D4, D5, D6, D7, D9, INV-1 … INV-7, Integration points and contracts, Edge cases, SC-003 … SC-012) + нормативное ядро: INV-2, INV-3b, INV-4, INV-5, INV-6
- план: docs/plan/lc4m-67/plan.md#T005
- хвосты: ОСТ-2-1 · MAJOR · лимит владельца · этап 2, круг 3 · `extend` contributions on a provider change (D9, US-3, SC-007), правка последнего круга без критики → носитель: критика плана; ОСТ-2-2 · MAJOR · лимит владельца · этап 2, круг 3 · placement of the split declaration next to comments, another construct and the end of file (US-3, SC-005), правка последнего круга без критики → носитель: критика плана; ОСТ-2-3 · MAJOR · лимит владельца · этап 2, круг 3 · refusal fields and their order on the three surfaces (US-4, SC-003, SC-008, SC-009), правка последнего круга без критики → носитель: критика плана; ОСТ-2-5 · MAJOR · лимит владельца · этап 2, круг 3 · syntax check of the whole edited file and its order (US-1, US-3, US-4, SC-005), правка последнего круга без критики → носитель: критика плана
- нужно шире — открывай по ходу: `src/mutator/mutator.ts` · `removeImport`, `rejectUnstableProjectReferences`, `authoredRelationshipIndex`, `importedElementIndex`; `src/query/workspace-index.ts` · `EndpointResolver`, `projectScopeReference`; `src/cli/operation-commands.ts`; `src/cli/encoding.ts` · `rejectionText`

ждёт: `T001` «Import write input types and shared shape checks», `T002` «Import reference policies and the selected-interpretation comparison hook», `T003` «addImport with into in the SDK, apply and the CLI», `T004` «Replacement text edits: name token, provider clause and split placement»
блокирует: `T006` «Import edit guides, README, coverage matrix rows and CHANGELOG», `test:likec4-mutator:tests/cli/cli-project-transport.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-transport.test.ts · волна G-import-writes», `test:likec4-mutator:tests/cli/cli-project-writes.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-writes.test.ts · волна G-import-writes», `test:likec4-mutator:tests/mutator/project-import-edits.test.ts@G-import-writes` «Тесты: tests/mutator/project-import-edits.test.ts · волна G-import-writes», `test:likec4-mutator:tests/query/project-import-links.test.ts@G-import-writes` «Тесты: tests/query/project-import-links.test.ts · волна G-import-writes»

### 4. `test:likec4-mutator:tests/cli/cli-project-transport.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-transport.test.ts · волна G-import-writes» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/cli/cli-project-transport.test.ts` (репозиторий likec4-mutator): строки 41 матрицы docs/plan/lc4m-67/tests.md.

#### Сделать
- строка 41 матрицы: SC-011, INV-5 (выпущенные транспорты импорта): C08, C09, C10, C11 — поля `addImport` / `removeImport` в `apply` и CLI, строки успеха, место чужого использования иконки (`writeErrorDetail`), устаревшие адреса — без изменений. Краснеет, если ветка `into` или новая операция задели выпущенные пути · unit · `tests/cli/cli-project-transport.test.ts` · fix · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `test:likec4-mutator:tests/cli/cli-project-transport.test.ts@G-import-contract` «Тесты: tests/cli/cli-project-transport.test.ts · волна G-import-contract», `T003` «addImport with into in the SDK, apply and the CLI», `T005` «updateImport in the SDK, apply and the CLI»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-writes` «Addressed import append and replacement» · задача 4 из 8

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-67/spec.md
- план: docs/plan/lc4m-67/plan.md
- тест-план: docs/plan/lc4m-67/tests.md
- разбор строк: docs/plan/lc4m-67/tests-rationale.md

ждёт: `test:likec4-mutator:tests/cli/cli-project-transport.test.ts@G-import-contract` «Тесты: tests/cli/cli-project-transport.test.ts · волна G-import-contract», `T003` «addImport with into in the SDK, apply and the CLI», `T005` «updateImport in the SDK, apply and the CLI»
блокирует: —

### 5. `test:likec4-mutator:tests/cli/cli-project-writes.test.ts@G-import-writes` «Тесты: tests/cli/cli-project-writes.test.ts · волна G-import-writes» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/cli/cli-project-writes.test.ts` (репозиторий likec4-mutator): строки 42 матрицы docs/plan/lc4m-67/tests.md.

#### Сделать
- строка 42 матрицы: SC-011, INV-5 (вложенные пути): `remove-import` / `remove-library-icon` по адресу и по полям во вложенном каталоге, `list-imports` — без изменений после правок `normalizeWriteFileSelectors` и `occurrenceSelector`. Краснеет, если нормализация выпущенных адресов изменилась · unit · `tests/cli/cli-project-writes.test.ts` · fix · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Import write input types and shared shape checks», `T003` «addImport with into in the SDK, apply and the CLI», `T005` «updateImport in the SDK, apply and the CLI»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-writes` «Addressed import append and replacement» · задача 5 из 8

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-67/spec.md
- план: docs/plan/lc4m-67/plan.md
- тест-план: docs/plan/lc4m-67/tests.md
- разбор строк: docs/plan/lc4m-67/tests-rationale.md

ждёт: `T001` «Import write input types and shared shape checks», `T003` «addImport with into in the SDK, apply and the CLI», `T005` «updateImport in the SDK, apply and the CLI»
блокирует: —

### 6. `test:likec4-mutator:tests/mutator/project-import-edits.test.ts@G-import-writes` «Тесты: tests/mutator/project-import-edits.test.ts · волна G-import-writes» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/mutator/project-import-edits.test.ts` (репозиторий likec4-mutator): строки 38, 39 матрицы docs/plan/lc4m-67/tests.md.

#### Сделать
- строка 38 матрицы: SC-011, INV-5 (выпущенный `addImport` без `into`): W1 фигурные тексты, I01 отдельные декларации и `form`, I02 поля коллизий, подписанные источники — без изменений после выноса `appendToBracedList` и `importDeclarationText`. Краснеет, если вынос изменил текст или поле выпущенного добавления · unit · `tests/mutator/project-import-edits.test.ts` · fix · волна
- строка 39 матрицы: SC-011, INV-5 (выпущенный `removeImport`): I01, C1 тексты удаления, I02 поля `address` / `file` / `name` и `related` живой привязки, I03 правила ревизии — без изменений после параметра поля `removeImportEdits` и выноса `selectImportOccurrence`. Краснеет, если вынос сменил поле или выбор · unit · `tests/mutator/project-import-edits.test.ts` · fix · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T003` «addImport with into in the SDK, apply and the CLI», `T004` «Replacement text edits: name token, provider clause and split placement», `T005` «updateImport in the SDK, apply and the CLI»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-writes` «Addressed import append and replacement» · задача 6 из 8

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-67/spec.md
- план: docs/plan/lc4m-67/plan.md
- тест-план: docs/plan/lc4m-67/tests.md
- разбор строк: docs/plan/lc4m-67/tests-rationale.md

ждёт: `T003` «addImport with into in the SDK, apply and the CLI», `T004` «Replacement text edits: name token, provider clause and split placement», `T005` «updateImport in the SDK, apply and the CLI»
блокирует: —

### 7. `test:likec4-mutator:tests/query/project-import-links.test.ts@G-import-writes` «Тесты: tests/query/project-import-links.test.ts · волна G-import-writes» · task · P1 · метки: tests

#### Контекст
Тесты файла `tests/query/project-import-links.test.ts` (репозиторий likec4-mutator): строки 47 матрицы docs/plan/lc4m-67/tests.md.

#### Сделать
- строка 47 матрицы: SC-011, INV-5 (выпущенные чтения импортов): адреса, ревизии, отпечатки и цели `listImports` — без изменений после добавления `hasDuplicateRoot`, `hasRoot` и `localName` в `workspace-index.ts` (`rootReference` прежний). Краснеет, если правка индекса задела чтения · unit · `tests/query/project-import-links.test.ts` · fix · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T002` «Import reference policies and the selected-interpretation comparison hook», `T005` «updateImport in the SDK, apply and the CLI»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-writes` «Addressed import append and replacement» · задача 7 из 8

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-67/spec.md
- план: docs/plan/lc4m-67/plan.md
- тест-план: docs/plan/lc4m-67/tests.md
- разбор строк: docs/plan/lc4m-67/tests-rationale.md

ждёт: `T002` «Import reference policies and the selected-interpretation comparison hook», `T005` «updateImport in the SDK, apply and the CLI»
блокирует: —

### 8. `T006` «Import edit guides, README, coverage matrix rows and CHANGELOG» · task · P3

#### Контекст
README, the guides, the changelog and the grammar coverage matrix for the append with `into` and for `updateImport` (US-5, SC-013), shipped by the same executor after T003 and T005. The guides describe `into`, the replacement, the reference policy and the refusals on the three surfaces.

**Acceptance.**
- `apply` accepts `into` on `addImport` and a new `updateImport` operation with the selector fields of `removeImport` and a `patch` object; the standalone CLI offers `--into <json>` on `add-import` and a new `update-import` command with the selector flags of `remove-import` and `--patch <json>`.
- The three surfaces report the same field: `into` / `mutations[i].into` / `--into`; `patch.project` / `mutations[i].patch.project` / `--patch` with the nested key; and so on for every field, as the released transports map nested fields of JSON arguments. A nested shape error of `into` names the nested key, as `address` does for `removeImport`.
- `into.file` and `address.file` given with the host path separator on the CLI are accepted as `address.file` is for `remove-import`. An address printed by `list-imports --json` is accepted unchanged by `add-import --into`, `update-import --address`, and the `apply` operations.
- After a successful write `listImports` reports the changed occurrence, and `importedFrom` of an element reached through it names the new provider and that occurrence. The other contributing occurrences keep their provider, name and file, with current ranges and addresses (an address in the edited file changes with its content). An element whose last contributing occurrence moved to another provider is no longer reported as imported from the old one; an element still reached through another occurrence keeps it.
- README and the guides describe `into`, the replacement, the reference policy and the refusals; the changelog lists both changes under lc4m-15.72 and lc4m-15.73.
- The coverage matrix rows `ImportsFromPoject`, `ImportsFromPoject › { a, b } / bare list` and `Imported` report Add and Update for the new behaviour with their limits, and `npm run lint` passes the grammar coverage check.

| # | Decision | Source |
|---|---|---|
| D1 | The append target is chosen by an occurrence address, not by form or by a changed default | Q1 |
| D2 | A one-item bare declaration is a bare list and can be extended | Q2 |
| D3 | Replacement is a separate operation with `removeImport`'s selector and a `{ project?, name? }` patch | Q3 |
| D4 | References keep their spelling; targets may change only through the replaced occurrence, with the same relative path of the full target identity | Q4 |
| D5 | The replacement's binding checks cover every reference of the affected interpretation, wherever it is written, and refuse capture of references the occurrence did not bind | Q5 |
| D6 | A provider change of one item of a longer list writes a new declaration directly after the original, in the same form | Q6 |
| D7 | The selected import-item reference is the subject of the write and follows the membership checks; the reference policies cover every other reference | Q4, Q5 |
| D8 | The append with `into` allows activation of unresolved references, as the released `addImport`, and refuses a change of the target or of the import occurrence of a reference that resolved before; `addImport` without `into` keeps its released checks | Q1, Q5 |
| D9 | A provider change keeps the set of written relationships every unchanged `extend` relationship block applies to; a loss or gain is refused | Q5 |

#### Сделать
- README.md: the «Imports and library icons» bullet — appending to an addressed declaration in either form and replacing an occurrence's provider or root are supported, with links to the guide and the matrix section; the «remain pending» sentence for these two edits removed.
- docs/guides/model.md («Imports»): `addImport({ …, into })` — the addressed declaration decides file and form, `project` must match its provider, `file` must agree, `form` with `into` refused, references follow INV-3a; `updateImport(selector, patch)` — selection as `removeImport`, patch classes and no-op, in-place edits and the split into a new declaration after the original (US-3 placement with its examples, the mixed tail of short and continuing comments included; plan decision D10: a comment before another construct stays before it, the provider is written in single quotes), INV-2 membership, INV-3b (relative path kept, a name change admits no bound reference), D9 (`extend` blocks), refusals with their fields.
- docs/guides/library.md («Import declarations and source addresses»): the two calls with their types (`AddImportOptions.into`, `UpdateImportSelector`, `ImportPatch`), the refusal fields of US-4 in their order, address use after a write (revision and content rules unchanged, a no-op keeps the revision).
- docs/guides/batch-mutations.md: `addImport.into` and a new `### updateImport` section with an example, the `mutations[i].into…` / `mutations[i].patch.<key>` fields, atomicity of the batch (SC-010).
- docs/guides/cli.md: `updateImport` ↔ `update-import` in the command table; `add-import --into <json>`, `update-import --address <json> | --provider --name [--file]` and `--patch <json>`; `--into.<key>` / `--patch.<key>` refusals; the host separator in `into.file` / `address.file`; the apply line `  updateImport: updated an import in '<file>'`, no line for a no-op and the standalone `updateImport: done` (plan decision D10); the `[<project>] <file>:<line>:<column>` lines of an `extend` refusal.
- docs/likec4-coverage.md: rows `ImportsFromPoject`, `ImportsFromPoject` › `{ a, b }` / bare list and `Imported`: Add and Update report the new behaviour and its limits (no form change, no merge, no reference rename, editable files only, `extend` and reference refusals); each row keeps its `<!-- grammar-hash: … -->` comment unchanged.
- CHANGELOG.md: under `## [Unreleased]` → `### Added`, one entry for the append with `into` and one for `updateImport`, each listing lc4m-15.72 / lc4m-15.73 respectively and the IDs of the implementing tasks, with a guide link, in the style of the existing entries.
- docs/README.md: the «Read or edit imports and library icons» row also links the new `updateImport` batch section.
- Gate (class): `npm run lint` green (the grammar coverage check of `scripts/grammar-rules.ts` over the edited rows); every public input, field and refusal of US-1 … US-5 appears in the guides; every link resolves to an existing heading (SC-013).

#### Acceptance
- сборка зелёная + смоук (беглая самопроверка).
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No code changes; no new guide file.
- Do not document behaviour outside the spec (no form change, merge or reference rename).
- Do not change grammar-hash comments.

#### Зависимости
- ждёт (закрываются раньше): `T003` «addImport with into in the SDK, apply and the CLI», `T005` «updateImport in the SDK, apply and the CLI»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-import-writes` «Addressed import append and replacement» · задача 8 из 8

#### Источники
- требования: docs/plan/lc4m-67/spec.md (US-5, Load-bearing decisions, SC-013) + нормативное ядро: INV-6
- план: docs/plan/lc4m-67/plan.md#T006
- нужно шире — открывай по ходу: docs/README.md; docs/guides/write-behavior.md («Reference policy»); `scripts/grammar-rules.ts` (row format)

ждёт: `T003` «addImport with into in the SDK, apply and the CLI», `T005` «updateImport in the SDK, apply and the CLI»
блокирует: —
