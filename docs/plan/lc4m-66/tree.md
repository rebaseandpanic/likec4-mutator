# Дерево задач lc4m-66 — вид для чтения

Дерево по плану и матрице тестов. Детали в `bodies/`, `blocks/` и `tests.md`.

## Группа `G-chain-contract` «Chain contract and hop semantics» · поток likec4-mutator

Обоснование: Foundation of every chain write: types and shape checks, then chain text, hop checks and effective direction. G-chain-writes depends on it; G-part-move depends only on T001 (the field parameter of checkFlowAddress).

### 1. `T001` «Chain and authored-statement types, shape checks» · task · P0

#### Контекст
Foundation: the public types of chains and authored statements, and the input shape checks every later task calls from the SDK and from `validateMutation`. Closes the type and shape parts of US-1, US-2 and US-7, SC-008 (a static contract compiled by `npm run lint`) and ОСТ-2-2 / ОСТ-2-3, and the shape rows of the US-8 error table (ОСТ-2-4).

Wherever an authored statement is accepted — `statements` of a flow and of every part given to `addViewFlow`, the `statements` of `addViewFlowPart`, and `addView`'s `steps` (US-7) — a chain object is accepted next to step objects and flow objects. An authored statement is a flow object when it has `keyword` (as released), otherwise a chain object when it has `segments`, otherwise a step object. Released inputs keep their rejection fields: an object with `keyword` and step fields is still checked as a flow and rejected on the first unsupported field (`flow.statements[0].source`). The conflicts `segments` introduces are rejected the same way, on the unsupported field: `segments` next to `keyword` on `<statement>.segments`, a step field next to `segments` on that field (`flow.statements[0].source` for `{ segments: [...], source: 'a' }`).

**Acceptance.** A chain inside a new flow is written as a chain statement at its position and checked by US-1 with the effective context of that position: its contribution counts toward the contribution the released flow writes require of each new flow and part. The released checks of the surrounding flow input (shape, keywords, parallel nesting, contribution of each flow and part) are unchanged.

- **INV-7 · Released contract.** Released operations keep their inputs, outputs and errors except these additions: a chain object is accepted where authored statements are accepted (`addViewFlow`, `addViewFlowPart`); `addView` accepts `steps`. Before this change a chain object was rejected there; nothing that was accepted changes meaning. (US-2, US-7)

| SDK callers | new operations; new `addView` field; chain objects in authored statements | additive; the released exported input types keep their members and meaning, so a typed consumer that reads `statements` and tells the released step and flow variants apart still compiles and behaves the same; the chain object is expressed by a new exported type that the authoring inputs accept in addition |

> - **SC-008** A type-level test (`tests/types`, checked by `npm run lint`) compiles a consumer of the released flow input types that discriminates step and flow statements, and a new input with a chain object.

From US-1 (shape part): `segments` has at least two elements. The first gives `source` and `target`; every later one gives `target` only; each accepts the optional step fields (`kind` with `kindForm`, `title`, `description`, `technology`, `notes`, `notation`, `navigateTo`, `color`, `line`, `head`, `tail`); no segment takes `direction`. "A malformed chain object (not an object, `segments` not an array, fewer than two segments, an unknown field, `source` on a later segment, `direction` anywhere) is rejected on the field of the defect."

#### Сделать
- src/mutator/chain-ops.ts (new): the public types, exactly:
  - `export type ViewChainFirstSegmentSpec = Omit<ViewStepSpec, 'direction'>;` (`source`, `target` and the step fields);
  - `export type ViewChainSegmentSpec = Omit<ViewStepSpec, 'source' | 'direction'>;` (`target` and the step fields);
  - `export interface ViewChainSpec { segments: [ViewChainFirstSegmentSpec, ViewChainSegmentSpec, ...ViewChainSegmentSpec[]] }` (at least two segments);
  - `export interface ViewChainAddress { path: number[]; text?: string }` (the insertion address);
  - `export interface ViewChainSegmentAddress { path: number[]; segment: number; text?: string }` (the removal address).
- src/mutator/chain-ops.ts: `checkViewChainSpec(value, field)`:
  - not an object → `field`; a key other than `segments` → `<field>.<key>` (released `fields()` of `flow-ops.ts`, exported from there for reuse);
  - `segments` not an array → `<field>.segments`; fewer than two elements → `<field>.segments`;
  - each element through `checkChainSegmentInput(value, '<field>.segments[i]', i === 0)`.
- src/mutator/chain-ops.ts: `checkChainSegmentInput(value, field, first)`: the value checks of the released `checkStructuredStep` (`flow-ops.ts`) with the allowed keys `STEP_KEYS` minus `direction`, and minus `source` when `first` is false; `source` required and non-empty only when `first`. Factor the value checks out of `checkStructuredStep` into one internal helper taking the allowed keys and the required endpoints, so `checkStructuredStep` keeps its released behaviour and messages.
- src/mutator/chain-ops.ts: `checkChainAddress(value)` for `{ path, text? }` (fields as `stepAt` with field `''`: `address`, `path`, `text`; a `segment` key → `address.segment`) and `checkHopAddress(value)` for `{ path, segment, text? }` (`segment` required: missing or not a non-negative integer → `segment`). Form only; resolution stays in `stepAt`.
- src/mutator/flow-ops.ts: the authored types `ViewAuthoredStatement`, `ViewAuthoredFlowBodySpec`, `ViewAuthoredFlowPartSpec`, `ViewAuthoredFlowSpec` (same shapes as the released ones, `statements: ViewAuthoredStatement[]`, nested flows authored too). The released `ViewFlowBodySpec`, `ViewFlowBranchSpec`, `ViewFlowPartSpec`, `ViewFlowSpec` declarations stay as they are.
- src/mutator/flow-ops.ts: `checkAuthoredStatement(value, field, ancestors)`: not an object → `field`; `keyword` present → the released `checkFlow`; else `segments` present → `checkViewChainSpec`; else the released `checkStructuredStep`. Export it; it is wired into `checkBody` by T003, not here.
- src/mutator/flow-ops.ts: `checkFlowAddress(value, field = 'address')`: the field becomes a parameter (`from` for T008); the released callers keep `address`.
- src/index.ts: export the new types.
- tests/types/view-flow-contract.ts (new, static contract compiled by `npm run lint`, never run): a consumer that reads `ViewFlowSpec` / `ViewFlowBodySpec['statements']` and discriminates `'keyword' in s` (flow) from a step (`s.source`) compiles unchanged; each released flow type is assignable to its authored counterpart; an authored flow with a `ViewChainSpec` statement compiles; a `ViewChainSpec` with one segment and a segment with `direction` are `@ts-expect-error`.
- Gate (class), limited to what T001 makes reachable:
  - the directly called `checkViewChainSpec`, `checkChainSegmentInput`, `checkChainAddress`, `checkHopAddress` and `checkAuthoredStatement` reject every defect class of the quoted rules on its field, the dispatch precedence `keyword` → `segments` → step and the mixed-object fields of US-2 included, for a statement given to the dispatcher directly;
  - the released inputs, still on the released dispatcher, keep their rejection fields (`flow.statements[0].source` for a flow object with step fields);
  - `npm run build` and `npm run lint` green.
  - A chain or a conflict inside a recursive public input (`addViewFlow`, `addViewFlowPart`) is gated by T003, which wires the dispatcher into `checkBody`.
  - SC-008: `npm run lint` compiles `tests/types/view-flow-contract.ts` — it fails if `ViewChainSpec` joins a released union (the consumer stops narrowing), the tuple admits one segment or a segment accepts `direction`.

#### Acceptance
- сборка зелёная, поставляемый путь существует; числовой таблицы, `## Прогон` и метки `tests` нет. Поставляемые пути: `src/mutator/chain-ops.ts`, `src/mutator/flow-ops.ts`, `src/index.ts`, `tests/types/view-flow-contract.ts`.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not wire `checkAuthoredStatement` into `checkBody` or `renderBody`, and do not change any SDK method or `Mutation`: T003 does it, with the rendering, in one commit.
- Do not change the declarations of the released flow input types or their exported names.
- No view, resolver or file access in these checks.

#### Зависимости
- ждёт (закрываются раньше): —
- блокирует: `T002` «Chain text, hop checks and effective direction», `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T006` «addView with steps», `T008` «moveViewFlowPart», `test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract` «Тесты: tests/mutator/chain-inputs.test.ts · волна G-chain-contract»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-chain-contract` «Chain contract and hop semantics» · задача 1 из 4

#### Источники
- requirements: docs/plan/lc4m-66/spec.md (US-1, US-2, US-7, US-8 error fields, INV-7, Integration points, SC-008)
- plan: docs/plan/lc4m-66/plan.md#T001
- residuals: ОСТ-2-2 · MAJOR · лимит владельца · этап 2, круг 3 · compatibility of the released exported flow input types with the chain object (Integration points, SC-008) → носитель: критика плана; ОСТ-2-3 · MAJOR · лимит владельца · этап 2, круг 3 · rejection fields of mixed statement objects kept as released (US-2) → носитель: критика плана; ОСТ-3-8 · MAJOR · лимит владельца · этап 3, круг 1 · T001 gate limited to the directly called dispatcher and shapes and the released typing; the recursive public-input gate is T003 → носитель: критика тест-плана
- broader context, open as needed: plan.md «Key design decisions» (authored-statement dispatch, unknown chain field)

ждёт: —
блокирует: `T002` «Chain text, hop checks and effective direction», `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T006` «addView with steps», `T008` «moveViewFlowPart», `test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract` «Тесты: tests/mutator/chain-inputs.test.ts · волна G-chain-contract»

### 2. `test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract` «Тесты: tests/mutator/chain-inputs.test.ts · волна G-chain-contract» · task · P0 · метки: tests

#### Контекст
Тесты файла `tests/mutator/chain-inputs.test.ts` (репозиторий likec4-mutator): строки 1, 2, 3 матрицы docs/plan/lc4m-66/tests.md.

#### Сделать
- строка 1 матрицы: US-1, US-8 (ОСТ-2-4, ОСТ-3-8, ремонт 1): `checkViewChainSpec` и `checkChainSegmentInput` прямым вызовом отвергают каждый класс дефекта на его поле — не объект → `chain`; ключ кроме `segments` → `chain.<key>` (не голый `chain`); `segments` не массив и меньше двух элементов → `chain.segments`; элемент не объект → `chain.segments[i]`; `source` у позднего сегмента, `direction` у любого, нет `target`, нет или пустой `source` у первого, лишний ключ, неверный тип поля шага → `chain.segments[i].<field>`; допустимые сегменты (все поля шага, `kindForm` без `kind`) проходят. Краснеет, если поздний сегмент принимает `source`, любой — `direction`, неизвестный ключ уходит на голый `chain` или путь теряет индекс сегмента. Образец `tests/mutator/view-flow-write.test.ts` (`rejects malformed bodies…`); не даёт: разных допустимых ключей первого и позднего сегмента · unit · `tests/mutator/chain-inputs.test.ts` · new · волна
- строка 2 матрицы: US-2, INV-7 (ОСТ-2-3, ОСТ-3-8): диспетчер `checkAuthoredStatement` прямым вызовом — `keyword` → поток (выпущенный `checkFlow`), иначе `segments` → цепочка, иначе шаг; конфликты на поле неподдерживаемого ключа: `{ keyword, segments }` → `<statement>.segments`, `{ segments, source }` → `<statement>.source`, выпущенный `{ keyword, source }` → `<statement>.source`; не объект → поле оператора. Краснеет, если проверка `segments` стоит раньше `keyword` или конфликт назван полем не того ключа. Образец `tests/mutator/view-flow-write.test.ts` (поля смешанных объектов потока); не даёт: ветки выбора по `segments` · unit · `tests/mutator/chain-inputs.test.ts` · new · волна
- строка 3 матрицы: US-3, US-4, US-8 (ОСТ-2-4): формы адресов прямым вызовом — `checkChainAddress` (`{ path, text? }`): не объект → `address`, дефекты пути и `text` — на полях, которые `updateViewStep` даёт за тот же дефект, ключ `segment` → `address.segment`, иной лишний ключ → `address.<key>`; `checkHopAddress` (`{ path, segment, text? }`): то же, `segment` отсутствует, отрицательный или дробный → `segment`. Краснеет, если адрес вставки молча принимает `segment` или поле дефекта расходится с `updateViewStep`. Образец `tests/mutator/view-steps-update.test.ts` (адреса `updateViewStep`); не даёт: запрета `segment` в адресе вставки · unit · `tests/mutator/chain-inputs.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Chain and authored-statement types, shape checks»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-chain-contract` «Chain contract and hop semantics» · задача 2 из 4

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-66/spec.md
- план: docs/plan/lc4m-66/plan.md
- тест-план: docs/plan/lc4m-66/tests.md
- разбор строк: docs/plan/lc4m-66/tests-rationale.md

ждёт: `T001` «Chain and authored-statement types, shape checks»
блокирует: —

### 3. `T002` «Chain text, hop checks and effective direction» · task · P0

#### Контекст
Foundation: chain text generation, the authored check of one hop and the effective direction of hops; contribution is the released `StepContribution`. T003, T004 and T005 build on these. Closes the generation and check parts of US-1, the semantics INV-2 / INV-3 rely on, and the direction and contribution observation of SC-003.

- **Hop** — one segment of a chain, as the read reports it: hop `i` goes from the target of hop `i-1` (for hop 0, from the chain's written source) to its own written target. A chain of `n` hops has `n ≥ 2`.
- **Hop boundary** — an integer `at` with `0 ≤ at ≤ n`: the position before hop `at`, or after the last hop when `at = n`.
- **Effective direction** — the direction LikeC4 computes for a hop: forward, or returning (read as `direction: 'backward'` with a forward written connector). LikeC4 marks a later hop returning when it reverses a pair still open earlier in the chain; which earlier pair it reverses is not part of this contract. The direction is a property of the written chain alone: for a chain whose context does not contribute (for example a handler of a `try` with an empty primary), it is the direction LikeC4 would compute if the context contributed, which is what the reads report for its written segments.
- **Contribution** — whether a step or hop is present in the computed view, taking every ancestor into account. **Intrinsic contribution** is the same without ancestors. The reference for both is LikeC4 1.60.0's parse and computed view, not its validation diagnostics: a chain with an unresolved endpoint, or whose first connector is backward, is dropped as a whole; a chain with a parent/descendant pair is kept and contributes despite LikeC4's validation error (as the released reads already report, decision D49). A successful parse of the file does not by itself prove contribution. The authored-content check that rejects a parent/descendant pair (INV-2) applies to the hops a write creates or rebinds, not to contribution.
- **Activated content** — written steps and hops, moved or not, whose context was not active before a write and is active after it (for example, the handlers of a `try` whose primary starts to contribute).
- **Authored statement** — one element of a `statements` list or of `addView`'s `steps`: a step object, a chain object or a flow object (US-2).
- **Surviving hop** — a hop of the edited chain that the write neither inserts nor removes.

- **INV-2 · Authored checks.** Every hop, step and flow the write creates or rebinds is checked as the released writers check authored content at its final place: references, parent/descendant, kinds (none on a step written with `<-`; a typed hop LikeC4 computes as returning stays accepted, US-1), `navigateTo`, styles, text forms, parallel nesting, contribution of each new flow, part and chain. (US-1, US-2, US-3, US-4, US-7)

- **INV-3 · Surviving hops.** After a hop insertion or removal, every surviving hop of the edited chain, the rebound one included, has the same contribution and the same effective direction it had before; otherwise the write is rejected on `at` (insertion) or `segment` (removal). (US-3, US-4)

> From US-1 Acceptance: "each given field as the released step writer writes and the read reports it (the same normalization as `addViewStep`: a `kindForm` without `kind` writes nothing, empty body strings the step writer omits are omitted, a Markdown title is read in the body)" and "A `kind` on a later hop is accepted whether LikeC4 computes it forward or returning, as the released reads, `updateViewStep` and LikeC4 accept a typed returning hop; the restriction on a kind applies only to a step written with `<-`, which a chain never writes."

> From US-3: "a chain LikeC4 drops (for example `a → missing → c`) is rejected on `address`, and such a chain is repaired by removing or rewriting the statement. A hand-written chain with a parent/descendant pair (`p → p.child → q`) contributes and may be edited, while the hops the write creates or rebinds still pass INV-2."

> - **SC-003** For every successful write in the tests the re-read view reports the expected tree; for every scenario that asserts computed semantics (direction, contribution, activation) LikeC4 1.60.0 confirms it: presence, endpoints and activation against the computed view's steps; a hop's direction against the `isBackward` of LikeC4's parsed chain (for a chain under an inactive ancestor, which LikeC4 leaves out of its parse — for example in a `catch` of an empty `try` — against the same chain text parsed in an active context, together with its absence from the original view), since the computed edge direction follows the diagram's participant order and can differ (`a → b → c → a`: the parsed `c → a` is forward, the computed edge is drawn back); the tests include such a case. Rejections are covered by SC-004.

#### Сделать
- src/mutator/codegen.ts: `generateChainHop(opts, lineEnding)`: the text of one later hop — `' '` + connector (`->`; `-[kind]->`; `.kind` for `kindForm: 'dot'`) + `' '` + target + inline title + body, with `generateStep`'s field normalisation and body layout (body at `opts.indent + '  '`, closing brace at `opts.indent`). Share the title/body builder with `generateStep` so both normalise identically; `generateStep`'s output stays byte-identical.
- src/mutator/chain-ops.ts: `checkViewChain(view, chain, resolver, workspace, field)`: hop `i` checked by `checkViewStep` with `source` = hop 0's `source` for `i = 0`, else the previous hop's checked target spelling, `direction: 'forward'`, the hop's fields, field `<field>.segments[i]`; returns the generator fields of each hop.
- src/mutator/chain-ops.ts: `renderViewChain(fields, eol)`: `(indent) => generateStep(hop 0) + hops 1…n-1 through generateChainHop`, all at the statement indent.
- src/mutator/step-ops.ts: `checkWrittenHop(view, sourceFqn, segmentNode, resolver, workspace, field)`, extracted from the per-segment loop of `checkActivatedStep` (endpoint check with the written direction, kind, title, every body property occurrence through `activatedStepProperty`); `checkActivatedStep` calls it and keeps its released behaviour and messages.
- Contribution is the released `resolver.stepContribution(view)`: `intrinsic(statement)` (the US-3 / US-4 precondition, the US-1 check of a created chain) and `effective(statement)` (the INV-3 contribution). Its `chainContributes` already matches LikeC4's parse: a chain with an unresolved endpoint or a backward first connector is dropped, a parent/descendant pair is kept (D49). No second contribution check is added.
- src/mutator/chain-ops.ts: `chainHopsAt(view, resolver, path)`: walks `buildViewSteps(view, resolver)` (`src/query/view-query.ts`) through statements, flow statements, parts and parallel bodies to the statement at `path` and returns its hops' `direction`s (a single step gives one hop). This is the read's direction, which replicates LikeC4's parse call stack.
- src/mutator/chain-ops.ts: `checkSurvivingHops(before, after, map, field)`: `before` / `after` hold each hop's direction and the chain's released `effective`; for each surviving old hop `j` with new index `map(j)` both must be equal; otherwise `InvalidWriteError(field, …)` naming the hop.
- Gate (class):
  - `renderViewChain` reads back with every field, both kind forms, Markdown and multi-line titles, empty body strings, LF and CRLF;
  - the released `checkActivatedStep` callers (`validateActivatedViewSteps`, `validateStepTransfer`) keep their released results;
  - `chainHopsAt` agrees with the `isBackward` of the steps of LikeC4's parsed chain (`parsedViews`, `tests/helpers/likec4-model.ts`), not with the computed edge direction, including `a → b → c → a` (parsed `c → a` forward, computed edge drawn back) and a later hop returning to an earlier pair; for a chain under an inactive ancestor (a `catch` of an empty `try`), which LikeC4 leaves out of its parse, against the same chain text parsed in an active context, together with its absence from the original view;
  - the released `intrinsic` agrees with LikeC4's computed view (`computedViews`) on an unresolved later hop and a backward first hop (dropped), and on a parent/descendant chain `p -> p.child -> q` and a valid chain (kept);
  - `checkSurvivingHops` rejects a changed direction and a changed contribution and accepts a hop that keeps its direction while returning to a different pair;
  - `npm run build` and `npm run lint` green.

#### Acceptance
- сборка зелёная, поставляемый путь существует; числовой таблицы, `## Прогон` и метки `tests` нет. Поставляемые пути: `src/mutator/codegen.ts`, `src/mutator/chain-ops.ts`, `src/mutator/step-ops.ts`.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not change `StepContribution`, `chainContributes`, `buildViewSteps` or any read output (INV-7: released reads unchanged); do not add a contribution check that diverges from them.
- Do not treat LikeC4's validation diagnostics (`Invalid parent-child relationship`) as dropping a chain: the parse keeps it (Terms, D49). INV-2 applies only to the hops a write creates or rebinds (`checkViewChain`, `checkWrittenHop`).
- No SDK method, no transport.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Chain and authored-statement types, shape checks»
- блокирует: `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T004` «addViewChainSegment», `T005` «removeViewChainSegment», `test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract` «Тесты: tests/mutator/chain-semantics.test.ts · волна G-chain-contract»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-chain-contract` «Chain contract and hop semantics» · задача 3 из 4

#### Источники
- requirements: docs/plan/lc4m-66/spec.md (Terms, US-1, US-3, US-4, INV-2, INV-3, SC-003, Changelog repair 2)
- plan: docs/plan/lc4m-66/plan.md#T002
- residuals: ОСТ-3-1 · BLOCKER · лимит владельца · этап 3, круг 1 · LikeC4 keeps a parent/descendant chain; the drop rule follows the released contribution → носитель: критика тест-плана; ОСТ-3-2 · MAJOR · лимит владельца · этап 3, круг 1 · direction oracle is the parsed `isBackward`, not the computed edge → носитель: критика тест-плана
- broader context, open as needed: plan.md «Technical context» (LikeC4 1.60.0 facts), «Key design decisions» (chain text, hop authored check, contribution, effective direction); `tests/query/view-steps-read.test.ts` (D49 cases)

ждёт: `T001` «Chain and authored-statement types, shape checks»
блокирует: `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T004` «addViewChainSegment», `T005` «removeViewChainSegment», `test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract` «Тесты: tests/mutator/chain-semantics.test.ts · волна G-chain-contract»

### 4. `test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract` «Тесты: tests/mutator/chain-semantics.test.ts · волна G-chain-contract» · task · P0 · метки: tests

#### Контекст
Тесты файла `tests/mutator/chain-semantics.test.ts` (репозиторий likec4-mutator): строки 4, 5, 6 матрицы docs/plan/lc4m-66/tests.md.

#### Сделать
- строка 4 матрицы: US-1 (нормализация): `generateChainHop` и `renderViewChain` — поздний хоп пишется как `' '` + `->` / `-[kind]->` / `.kind` + цель + заголовок + тело на отступе оператора +2 с `}` на отступе оператора; нормализация как у `generateStep` (`kindForm` без `kind` ничего не пишет, пустые строки тела опущены, Markdown-заголовок, многострочный заголовок); LF и CRLF; записанная в черновой вид цепочка перечитывается библиотекой с ожидаемым деревом (хопы, поля) и разбирается LikeC4 без ошибок. Краснеет, если поздний хоп пишет источник, теряет поле или пишет тело не на том отступе. Образец `tests/mutator/view-steps-add.test.ts` (`every step field (row 75)`); не даёт: позднего хопа и формы `.kind` после цели предыдущего хопа · unit · `tests/mutator/chain-semantics.test.ts` · new · волна
- строка 5 матрицы: SC-003, US-3, US-4 (ОСТ-3-2, ремонты 2 и 3): `chainHopsAt` совпадает с `isBackward` разобранной цепочки LikeC4 (`parsedViews`), а не с вычисленным ребром — `a -> b -> c -> a` (разобранный `c -> a` вперёд при вычисленном ребре назад; тест утверждает оба оракула), `a -> b -> c -> b -> a`, возврат к более ранней паре, цепочка во вложенном потоке и в `par`, одиночный шаг; цепочка в `catch` при пустом `try` — эталон направления — тот же текст цепочки, разобранный LikeC4 в активном контексте (корень чернового вида), плюс утверждение, что в исходном виде этой цепочки нет ни в разборе, ни в вычисленном виде. Краснеет, если направление берётся из вычисленного ребра, неактивная цепочка получает иные направления, чем та же цепочка в активном контексте, или путь ведёт не к той инструкции. Образец `tests/query/view-steps-read.test.ts` (`D36: backward step and returning chain`); не даёт: расхождения оракулов и неактивного контекста · unit · `tests/mutator/chain-semantics.test.ts` · new · волна
- строка 6 матрицы: INV-3 (US-3, US-4): `checkSurvivingHops` прямым вызовом — изменённое направление выжившего хопа и изменённый вклад (`effective`) → `InvalidWriteError` на переданном поле с номером хопа; хоп, сохранивший направление при смене пары возврата, и вклад, отсутствующий до и после, принимаются; сопоставление индексов вставки (`j < at ? j : j + 1`) и удаления (`j < r ? j : j - 1`). Краснеет, если сравнивается не тот хоп после сдвига или вклад не сравнивается · unit · `tests/mutator/chain-semantics.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T002` «Chain text, hop checks and effective direction»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-chain-contract` «Chain contract and hop semantics» · задача 4 из 4

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-66/spec.md
- план: docs/plan/lc4m-66/plan.md
- тест-план: docs/plan/lc4m-66/tests.md
- разбор строк: docs/plan/lc4m-66/tests-rationale.md

ждёт: `T002` «Chain text, hop checks and effective direction»
блокирует: —

## Группа `G-chain-writes` «Chain and initial-flow authoring» · поток likec4-mutator

Обоснование: One mechanism: authoring and editing chains, and the initial flow of addView, which writes through the chain and flow writers of T003; T007 ships their guides and matrix rows.

### 1. `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart» · feature · P1

#### Контекст
The chain creation write `addViewChain` in the SDK, `apply` and the CLI, and chain objects as authored statements of `addViewFlow` and `addViewFlowPart`. Closes US-1 and US-2 with their US-8 transport rows, INV-6 / INV-8 for creation, SC-001 / SC-002 / SC-004 / SC-007 for these writes, the recursive public-input gate of the authored-statement dispatch, and the output-line and field parts of ОСТ-2-4 / ОСТ-2-5.

The caller creates a chain at a statement boundary of a dynamic view by giving a chain object `{ segments }` and an optional boundary `path`. `segments` has at least two elements. The first gives `source` and `target`; every later one gives `target` only; its source is the previous target. Each segment accepts the optional step fields the released step writes accept for a hop (`kind` with `kindForm`, `title`, `description`, `technology`, `notes`, `notation`, `navigateTo`, `color`, `line`, `head`, `tail`). No segment takes `direction`: the first connector is always written forward, and the effective direction of every later hop is the one LikeC4 computes.

The boundary follows `addViewStep`: `path` is a statement boundary in any written body (root, flow body, part body); without `path` the chain goes right after the last top-level step statement; a view without a body gets one.

**Acceptance.**
- After the write the view reads back one new chain statement at the requested position with the requested hops: source and targets, and each given field as the released step writer writes and the read reports it (the same normalization as `addViewStep`: a `kindForm` without `kind` writes nothing, empty body strings the step writer omits are omitted, a Markdown title is read in the body); each hop has the effective direction LikeC4 computes; every other statement keeps its source text.
- Each hop is checked as an authored step at its place, as the released writers check a hop whose written connector is forward: endpoints resolve in the view's document scope (written reference or canonical imported identity, as the released step writes accept them); a parent and its descendant are rejected; an undeclared kind, a `navigateTo` that is not a dynamic view, an invalid style value and an unrepresentable text are rejected. A `kind` on a later hop is accepted whether LikeC4 computes it forward or returning, as the released reads, `updateViewStep` and LikeC4 accept a typed returning hop; the restriction on a kind applies only to a step written with `<-`, which a chain never writes.
- The chain must contribute on its own (intrinsic contribution), as each new flow and part of `addViewFlow` must: a chain LikeC4 would drop is rejected on the chain field (`chain` for the operation, the statement's field inside a flow or `addView` input).
- Activated content (INV-9) is checked on `chain`.
- Check order follows the released writers. SDK: the view selector `id` (form, then resolution), then the shape of the chain object, then the checks against the view, as `addViewStep` does. `apply` and the standalone command decode and shape-check the whole input before any file is loaded, as they do for every operation, then the library runs. So with an unknown view and `{ segments: [] }` the SDK rejects on `id`, `apply` on `mutations[i].chain.segments` and the standalone command on `--chain.segments`. A malformed chain object (not an object, `segments` not an array, fewer than two segments, an unknown field, `source` on a later segment, `direction` anywhere) is rejected on the field of the defect.
- Errors name the field of the defect: `chain.segments[i].<field>` for the operation, `<statements path>.segments[i].<field>` inside a flow or `addView` input (US-2, US-7); the batch and the standalone command add their usual prefixes (US-8).

Wherever an authored statement is accepted — `statements` of a flow and of every part given to `addViewFlow`, the `statements` of `addViewFlowPart`, and `addView`'s `steps` (US-7) — a chain object is accepted next to step objects and flow objects. An authored statement is a flow object when it has `keyword` (as released), otherwise a chain object when it has `segments`, otherwise a step object. Released inputs keep their rejection fields: an object with `keyword` and step fields is still checked as a flow and rejected on the first unsupported field (`flow.statements[0].source`). The conflicts `segments` introduces are rejected the same way, on the unsupported field: `segments` next to `keyword` on `<statement>.segments`, a step field next to `segments` on that field (`flow.statements[0].source` for `{ segments: [...], source: 'a' }`).

**Acceptance.** A chain inside a new flow is written as a chain statement at its position and checked by US-1 with the effective context of that position: its contribution counts toward the contribution the released flow writes require of each new flow and part. The released checks of the surrounding flow input (shape, keywords, parallel nesting, contribution of each flow and part) are unchanged.

- **INV-1 · Atomicity.** A rejected SDK write changes no loaded file. A batch or standalone command rejected by input decoding or by any mutation, a later one after earlier successful mutations included, writes no file and prints no success line: `apply` with `--in-place` and with `--output`, the standalone command in place (without `--output`) and with `--output`. A failure of the file system while the output is being written keeps the released behaviour (files are written one by one, without rollback). (all US)

- **INV-9 · Activated content.** Every written step and hop that is activated content after a write — moved or not, the stationary handlers of a `try` whose primary starts to contribute included — is checked as authored content (INV-2) and must contribute; otherwise the write is rejected on the operation's field (`chain` or the statement's field for creation, `at` or `segment` for hop writes, `to` for moves). (US-1, US-2, US-3, US-4, US-5, US-6, US-7)

- **INV-10 · Ordinary statements.** A chain the new writes create or change, and a part they move, is an ordinary written statement or part: the released `updateViewStep`, `moveViewStep`, `removeViewStep`, `removeElement` (with and without cascade), `renameElement`, `moveElement` and the reads treat it exactly as the same text written by hand, with their released bindings, `implicitFlowRemovals` and `removedParallelBlocks`. Operations on kinds and views (`renameKind`, `removeKind`, `renameView`, `removeView`) treat the kinds and `navigateTo` references the new writes create under the released reference policy. `addViewParallel` keeps taking an existing chain by address in `statements`; its `steps` stay single steps. (US-1, US-3, US-4, US-5, US-6, US-7)

- Every new operation and the new `addView` field write the same text in the SDK, in `apply` (`mutations.json`) and in the standalone CLI, and reject with the same detail on the same field, rendered by the transport (`mutations[i].<field>` in a batch, `--<flag>.<rest>` in the standalone command, as the released commands render it).
- The standalone commands are named by the operation in kebab-case (`add-view-chain`, `add-view-chain-segment`, `remove-view-chain-segment`, `move-view-flow-part`) and take each object, list or number input as the JSON value of its flag (`--chain`, `--path`, `--address`, `--at`, `--segment`, `--from`, `--to`; `add-view --steps`), as the released flow and step commands do.
- Results per channel:
  - SDK: `{ changedFiles }` for the chain writes; `{ changedFiles, implicitFlowRemovals? }` for the move, `implicitFlowRemovals` present only when cleanup removed something, each entry with its pre-edit path; a move that changes nothing returns `{ changedFiles: [] }`. The named `addView` with `steps` keeps returning nothing.
  - Standalone `--json`: `{"operation": <op>, "result": <the SDK value>}`; the named `add-view` keeps `"result": null`.
  - Operation lines: the chain writes give none, as `addViewStep` and `addViewFlow`; the move gives the cleanup lines `removeViewFlowPart` gives for its `implicitFlowRemovals`, and none for a no-op or a move without cleanup.
  - `apply` prints the operation lines of each mutation, then its released summary.
  - Standalone text prints the operation lines, or `<op>: done` when there are none (chain writes, a move without cleanup, a no-op); a move with cleanup prints only its cleanup lines, as `remove-view-flow-part` does. `add-view` keeps its released text.

- Error fields. The SDK names the parts of an address alone, as the released step writers do; the batch puts them under the address field of the operation, and the standalone command under its flag:

| Defect | SDK field | `apply` field (after `mutations[i].`) |
|---|---|---|
| view selector: the new operations take the same `id` selector as the released flow writes and reject it with the same fields (an unknown, unnamed or non-dynamic view on `id`) | `id` | `id` |
| malformed chain or statement | `chain` (not an object), `chain.<key>` (unknown field, as US-2 and the released input checks name it), `chain.segments` (not an array, fewer than two), `chain.segments[i]`, `chain.segments[i].<field>`; inside flows and `addView` the statement path | same |
| malformed boundary | `path`, `path[k]` | same |
| chain or hop address | the field `updateViewStep` reports for the same defect: `address` (not an object), `path` (missing, empty or malformed path, a path to no statement), `segment`, `text` (stale guard), and `path` for a statement that is not a chain | the same under `address.` |
| part address in a move | the field `removeViewFlowPart` reports for the same defect, with `from` in place of `address` (`from`, `path`, `text`), and `from` for an address that selects no branch or handler | the same under `from.` |
| destination of a move | `to`, `to[k]` | same |
| boundary `at`; inserted segment | `at`; `segment`, `segment.<field>` | same |
| a new hop failing authored checks | `chain.segments[i].<field>` / `segment.<field>` | same |
| a created chain that does not contribute or activates invalid content (INV-9) | `chain` (or the statement's field inside flows and `addView`) | same |
| a rebound hop failing authored checks, INV-3, INV-9 | `at` (insertion), `segment` (removal) | `at`, `address.segment` |
| `addView` statements | `steps`, `steps[i]…` | same |

The standalone command renders each field as `--<flag>.<rest>` (`--address.path`, `--from.text`, `--chain.segments`). The channels are equivalent after each one's own pre-load decoding (US-1 shows a double defect).

#### Сделать
- src/mutator/mutator.ts: `addViewChain(id, chain, opts = {})` with JSDoc (inputs, placement, every rejection field, result), in this order:
  1. `selectDynamicView(id)`;
  2. `checkStepOptions(opts)`, then `checkFlowPath(opts.path, 'path')` when given;
  3. `checkViewChainSpec(chain, 'chain')` (T001);
  4. `stepInsertion(view, opts.path, 'path', 'written')`, default path `[view.steps.length]`, as `addViewStep`;
  5. `checkViewChain(view, chain, resolver, workspace, 'chain')` (T002);
  6. write through a private `insertAuthoredStatement(view, render, insertion, path, field, kind)` factored out of `addViewStep` / `addViewFlow` / `writeFlowInsertion` (the released methods call it and keep their fields and results).
- src/mutator/mutator.ts: in the post-write callback of a chain insertion: the released `stepContribution(view).intrinsic` of the inserted statement, else `InvalidWriteError('chain' or the statement field, …)`; then `validateActivatedViewSteps(view, before, field, …)` as `writeFlowInsertion` does.
- src/mutator/flow-ops.ts: `checkBody` dispatches each statement through `checkAuthoredStatement` (T001); `renderBody` renders a chain statement by `checkViewChain` + `renderViewChain` (T002) at its field `<…>.statements[i]`; `checkViewFlowSpec` / `checkViewFlowPartSpec` / `renderViewFlow` / `renderViewFlowPart` take the authored types. The flow contribution check stays the released one (`presence.effective` on `flow` / `part`), so a chain's contribution counts toward it.
- src/mutator/mutator.ts: `addViewFlow(id, path, flow: ViewAuthoredFlowSpec)`, `addViewFlowPart(id, path, part: ViewAuthoredFlowPartSpec)`: types only; JSDoc mentions chain statements.
- src/mutations-file.ts: `AddViewChainMutation { op: 'addViewChain'; id: ViewSelector; chain: ViewChainSpec; path?: number[] }`; `MUTATION_FIELDS.addViewChain = { id: reqView, chain: reqJson, path: json }`; `validateMutation`: `formChecks(op, path, () => checkViewChainSpec(m.chain, 'chain'))`, then `pathAt(m, 'path', path, false)`; `AddViewFlowMutation.flow` / `AddViewFlowPartMutation.part` take the authored types (their decoding already calls `checkViewFlowSpec` / `checkViewFlowPartSpec`).
- src/operations/run-operation.ts: `case 'addViewChain': return done(mutator.addViewChain(m.id, m.chain, m.path === undefined ? {} : { path: m.path }))` — no operation lines. The standalone text output is then the generic fallback of `src/cli/operation-commands.ts`, which prints the camelCase op: `addViewChain: done`; `--json` prints `{"operation":"addViewChain","result":{"changedFiles":[…]}}`; `apply` prints its released summary.
- tests/types/view-selector-contract.ts: add `'addViewChain'` to the `SelectingOp` union, so the static contract checks that the SDK method's selector parameter and the mutation's `id` are `ViewSelector` (compiled by `npm run lint`).
- Gate (class): `npm run build` and `npm run lint` green (compiling `tests/types/view-selector-contract.ts` with `'addViewChain'` in `SelectingOp`) (the method classified as an op), and:
  - a chain at the default boundary, at a root, flow-body and part-body boundary, in a view without body, in LF and CRLF files, reads back with its hops and fields; presence and endpoints agree with LikeC4's computed view and each hop's direction with the `isBackward` of LikeC4's parsed chain (SC-003); every other statement and comment unchanged byte for byte (INV-6);
  - every created endpoint, kind and `navigateTo` resolves as the released step writer's, and every other reference keeps its target (INV-8 (a));
  - a chain as a statement of a new flow, of each part of `addViewFlow` and of `addViewFlowPart`, nested flows included, and a flow whose only contributing statement is the chain;
  - parallel nesting stays released: a `par` directly inside a `par`, with a chain among its statements, is still rejected on the nested `<field>.keyword` (`renderViewFlow`); a legal `par` inside another flow (for example inside an `alt` branch) with a chain succeeds, and the same `par` with a non-contributing sibling statement is rejected as released;
  - the recursive public input: a malformed chain, a mixed object and the US-2 conflicts inside `addViewFlow` / `addViewFlowPart` at nested paths are rejected on the field the dispatcher gives (`flow.parts[0].statements[1].segments[0].source`, `<statement>.segments`, `flow.statements[0].source`), in the SDK, `apply` and the CLI;
  - every US-1 / US-2 rejection on its field in the SDK, and at least one post-load rejection per transport in `apply` (`mutations[i].…`) and the CLI (`--chain.…`), the double defect of US-1 in all three;
  - a created chain that does not contribute intrinsically or that activates invalid content, rejected on `chain` / the statement field (INV-9);
  - SC-001, every channel asserting the written DSL and its result: `addViewChain`, `addViewFlow` with a chain statement and `addViewFlowPart` with a chain statement each succeed in the SDK (`{ changedFiles }`), in `apply` (released summary) and in the standalone command (text `addViewChain: done` / `addViewFlow: done` / `addViewFlowPart: done`, and `--json` `{"operation": <op>, "result": { changedFiles }}`);
  - INV-1: a batch whose second mutation is rejected writes nothing in `--in-place` and `--output` modes with an empty stdout (SC-004); a standalone `add-view-chain` rejected after loading writes no file and prints no success line, in place and with `--output`;
  - SC-007 on a chain from `addViewChain` (each scenario on a created chain): `updateViewStep` of a later hop keeping its role; `moveViewStep` and `removeViewStep` selecting the whole chain; `removedParallelBlocks` when the chain was in a parallel block; `renameKind` and `renameView` updating a created hop's kind and `navigateTo`. T004 and T005 cover the other scenarios on their results.

#### Тесты
- строка 7 матрицы: US-1, INV-6, SC-001 (SDK), SC-003: `addViewChain` на каждой границе — по умолчанию (после последнего верхнеуровневого шага, перед завершающим `autoLayout`), корень `[k]`, тело потока, тело части (ветка, `catch`), вид без тела, однострочное тело; LF и CRLF; файл равен ожидаемому тексту целиком (прочие операторы и комментарии байт в байт); результат `{ changedFiles: [file] }`; перечитать вид: дерево операторов равно ожидаемому, новая цепочка на своём пути с хопами и полями. Краснеет, если граница по умолчанию расходится с `addViewStep`, цепочка пишется не одной инструкцией, задет соседний текст или дерево отличается. Образец `tests/mutator/view-steps-add.test.ts` (`addViewStep paths (row 73)`, `bodyless, one-line and CRLF dynamic views (row 77)`); не даёт: многохоповой записи · unit · `tests/mutator/view-chain-add.test.ts` · new · волна
- строка 8 матрицы: SC-003, US-1 (ОСТ-3-2): присутствие и концы созданной цепочки — по вычисленному виду LikeC4 (`stepSequence`), направление каждого хопа — по `isBackward` разобранной цепочки, включая `a -> b -> c -> a` (тест утверждает оба оракула) и `a -> b -> c -> b -> a` с `kind` на возвращающемся хопе (принимается); перечитанный вид сообщает то же дерево и направления. Краснеет, если запись даёт хопу не то направление или тест сверяет направление с вычисленным ребром. Образец `tests/mutator/view-steps-update.test.ts` (`changes the kind of a returning segment, which stays backward`); не даёт: созданной цепочки · unit · `tests/mutator/view-chain-add.test.ts` · new · волна
- строка 9 матрицы: INV-8 (a), US-1: физическая идентичность целей — эталон каждого вхождения до и после записи по его смещению (сдвиг вставкой тест выписывает сам) и по позиции объявления цели в каждом проекте: концы — `linkedCatalogueReferences({ declarationLocations: true, projects })` (роль `step-endpoint`, `declaration: { file, offset }`), `navigateTo` — роль `navigate-to` с целью `{ view }` и файл её объявления из `parsedViews` того же проекта, виды связей в формах `-[kind]->` и `.kind` — `linkedKindReferences` (место `connector`/`step`, смещение, цель) при фикстуре, где каждый вид связи и каждый вид объявлен в проекте один раз (тест утверждает единственность), так что имя однозначно задаёт объявление; созданные концы (написанная ссылка и каноническое импортированное имя), виды и `navigateTo` связаны так же, как у `addViewStep` с тем же входом; файл вида редактирует один проект и читает второй (включение по `include.paths`): каждая прежняя ссылка сохраняет физическую цель в обоих проектах; перечитать вид: дерево равно ожидаемому. Краснеет, если цепочка пишет конец не в том написании, вид связи связан с другим объявлением или запись перепривязывает чужую ссылку хотя бы в одном проекте. Образец `tests/mutator/project-view-move.test.ts` (`read-only shared references across a move (R034)`); не даёт: ссылок поздних хопов · unit · `tests/mutator/view-chain-add.test.ts` · new · волна
- строка 10 матрицы: US-1, INV-2, SC-002: авторские проверки каждого хопа на `chain.segments[i].<field>` — неразрешённый конец, родитель и потомок, необъявленный `kind`, `navigateTo` не на динамический вид, неверное значение стиля, непредставимый текст — на первом и на позднем хопе; `kind` на хопе, который LikeC4 вычисляет возвращающимся, принимается (перечитать вид: дерево с этим хопом); каждая отвергнутая запись оставляет файлы и чтение без изменений. Краснеет, если поздний хоп проверяется с источником не от цели предыдущего, проверка хопа пропущена или возвращающийся типизированный хоп отвергнут. Образец `tests/mutator/view-steps-add.test.ts` (`addViewStep rejections (row 76)`); не даёт: индекса хопа в поле · unit · `tests/mutator/view-chain-add.test.ts` · new · волна
- строка 11 матрицы: US-1, US-8, SC-002, Constraints (ОСТ-2-4, ОСТ-3-9): отказы формы и порядок проверок SDK — каждый дефект объекта цепочки на своём поле (лишний ключ → `chain.<key>`); граница `path` / `path[k]`, промах границы → `path`, лишний ключ опций — как у `addViewStep`; селектор `id` — неизвестный, неименованный, не динамический вид; двойной дефект «неизвестный вид + `{ segments: [] }`» → `id`; файл вида с восстановленной синтаксической ошибкой → `chain`, ошибка только в другом файле — запись проходит (перечитать вид: дерево); вид в файле только для чтения → `chain` (как `addViewStep` на `step`); файлы без изменений. Краснеет, если форма цепочки проверяется раньше выбора вида, файл только для чтения записан или дефект назван не тем полем. Образец `tests/mutator/project-view-move.test.ts` (`a read-only destination (R031)`); не даёт: полей объекта цепочки · unit · `tests/mutator/view-chain-add.test.ts` · new · волна
- строка 12 матрицы: US-1, INV-9: вклад цепочки проверяется собственный, не эффективный — цепочка в `catch` при пустом `try` записывается (присутствия нет ни до, ни после; перечитать вид: цепочка в дереве на своём пути); цепочка в пустой первичный блок `try { } catch { missing -> d }` активирует обработчик и отвергается на `chain`, файлы без изменений; с допустимым обработчиком та же запись проходит и обработчик появляется в вычисленном виде. Краснеет, если проверяется эффективный вклад вместо собственного или активированное содержимое не проверяется. Образец `tests/mutator/view-steps-add.test.ts` (`rejects filling an empty primary when it would activate %s`); не даёт: поля `chain` · unit · `tests/mutator/view-chain-add.test.ts` · new · волна
- строка 13 матрицы: US-2, D-1, SC-003 (ОСТ-3-8): цепочка как оператор `addViewFlow` — корневые `statements`, каждая ветка `alt`, первичный блок, `catch`, `finally`, вложенный поток, `parallel` — и `addViewFlowPart`; поток, чей единственный вкладывающий оператор — цепочка, принимается; текст цепочки внутри потока равен тексту `addViewChain` на той же позиции; перечитать вид: дерево равно ожидаемому, и разобранное/вычисленное деревья LikeC4 (`observeDynamicFlow`) — с направлениями хопов по разбору. Краснеет, если `checkBody` / `renderBody` не принимают цепочку или её вклад не засчитывается потоку. Образец `tests/mutator/view-flow-write.test.ts` (`model()` с `observeDynamicFlow`); не даёт: `isBackward` хопов, пока ожидание его не называет · unit · `tests/mutator/view-chain-add.test.ts` · new · волна
- строка 14 матрицы: US-2, INV-7, INV-9, SC-002 (ОСТ-2-3, ОСТ-2-7, ОСТ-3-8, ОСТ-3-9): отказы на вложенных путях через публичный вход SDK — дефект цепочки во вложенном потоке → `flow.parts[0].statements[1].segments[0].source`, лишний ключ сегмента → `flow.parts[0].statements[1].segments[1].<key>`; у `addViewFlowPart` те же дефекты → `part.statements[i].segments[0].source`, `part.statements[i].segments[1].<key>`; `{ keyword, segments }` → `<statement>.segments`; `{ segments, source }` → `flow.statements[0].source`; выпущенный `{ keyword, source }` по-прежнему → `flow.statements[0].source`; авторский отказ хопа и активация недопустимого обработчика цепочкой внутри потока — на поле оператора; файлы без изменений. Краснеет, если вложенный путь теряет префикс оператора или выпущенный смешанный объект меняет поле. Образец `tests/mutator/view-flow-write.test.ts` (`rejects malformed bodies…`); не даёт: цепочек и конфликта `segments` · unit · `tests/mutator/view-chain-add.test.ts` · new · волна
- строка 15 матрицы: INV-2, INV-7, SC-002 (проверки окружающего потока при входе с цепочкой), два случая у `addViewFlow` и `addViewFlowPart`: (а) `par`, прямо вложенный в `par`, где во внутреннем `par` цепочка, — отказ на `.keyword` вложенного `par` (`flow.statements[i].keyword`, `part.statements[i].keyword`) ровно как с одиночным шагом вместо цепочки, в том числе без невкладывающего соседа; (б) легальный `par` с цепочкой внутри другого потока (ветка `alt`), рядом с вкладывающей цепочкой — новый невкладывающий блок или часть (пустая ветка, блок без вкладывающего оператора) — отказ на поле этого блока или части ровно как с одиночным шагом вместо цепочки, а тот же вход без невкладывающего соседа принимается (перечитать вид: дерево с `alt`, `par` и цепочкой); при каждом отказе файлы и чтение без изменений. Краснеет, если цепочка снимает запрет прямого `par` в `par`, вход с цепочкой пропускает проверки окружающего потока или `par` с цепочкой проверяется иначе, чем с шагом. Образец `tests/mutator/view-flow-write.test.ts` (`rejects malformed bodies…`); не даёт: цепочки в `par` · unit · `tests/mutator/view-chain-add.test.ts` · new · волна
- строка 16 матрицы: SC-007, INV-10 (доля `addViewChain`; ОСТ-2-7, ОСТ-3-7, ОСТ-3-9): на цепочке от `addViewChain` — `updateViewStep` позднего хопа сохраняет роль (направление по разбору); `moveViewStep` и `removeViewStep` выбирают цепочку целиком; `removedParallelBlocks`, когда цепочка была в `par`; `addViewParallel` берёт её адресом в `statements`, а объект цепочки в `addViewParallel({ steps: [step, { segments: [...] }] })` по-прежнему отвергается выпущенной проверкой шага на `steps[1].segments`, файлы без изменений (граница: `steps` принимает только одиночные шаги); `renameKind` и `renameView` переписывают `kind` и `navigateTo` созданного хопа, `removeKind` и `removeView` обходятся с ними по выпущенной политике ссылок — каждый результат (файлы и перечитанное дерево) равен той же операции на том же тексте, написанном вручную. Краснеет, если созданная цепочка ведёт себя иначе, чем ручная, или общий диспетчер операторов расширил вход `addViewParallel.steps`. Образец `tests/mutator/view-steps-move-remove.test.ts` (`moves a whole chain`); не даёт: цепочки, созданной записью · unit · `tests/mutator/view-chain-add.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-66/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- `addViewParallel` keeps taking step objects in `steps` and statement addresses in `statements`; no chain there: `addViewParallel.steps` stays on `checkStructuredStep` (single steps only), and `checkAuthoredStatement` is not wired into it, so a chain object in `steps[i]` keeps its released rejection on the nested field.
- The released `addViewStep`, `addViewFlow`, `addViewFlowPart` keep their check order, fields and results; only the statement dispatch and the parameter types widen (INV-7).
- Do not add a contribution check of its own: the released `StepContribution` is the reference (T002).
- Guides, matrix and CHANGELOG are T007.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Chain and authored-statement types, shape checks», `T002` «Chain text, hop checks and effective direction»
- блокирует: `T006` «addView with steps», `T007` «Chain and addView steps guides, coverage matrix rows, CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-chain-writes», `test:likec4-mutator:tests/cli/cli-view-address.test.ts@G-part-move` «Тесты: tests/cli/cli-view-address.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/generated-view-writes.test.ts@G-part-move` «Тесты: tests/mutator/generated-view-writes.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/view-address.test.ts@G-part-move` «Тесты: tests/mutator/view-address.test.ts · волна G-part-move»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-chain-writes` «Chain and initial-flow authoring» · задача 1 из 6

#### Источники
- requirements: docs/plan/lc4m-66/spec.md (US-1, US-2, US-8, INV-1, INV-2, INV-6, INV-7, INV-8, INV-9, INV-10, SC-001, SC-002, SC-003, SC-004, SC-007)
- plan: docs/plan/lc4m-66/plan.md#T003
- residuals: ОСТ-2-4 · MAJOR · лимит владельца · этап 2, круг 3 · error field table: selector, whole array, path defects, INV-9 on creation, channel equivalence after decoding (US-8) → носитель: критика плана; ОСТ-2-5 · MAJOR · лимит владельца · этап 2, круг 3 · text output lines of the new operations in `apply` and the standalone command (US-8) → носитель: критика плана; ОСТ-3-7 · MAJOR · лимит владельца · этап 3, круг 1 · camelCase `<op>: done`, SC-001 per channel, INV-1 standalone, SC-007 distribution → носитель: критика тест-плана; ОСТ-3-8 · MAJOR · лимит владельца · этап 3, круг 1 · recursive public-input gate moved here from T001 → носитель: критика тест-плана
- broader context, open as needed: plan.md «Public contract», «Key design decisions» (authored-statement dispatch, non-editable field, one commit per method and op); `src/cli/operation-commands.ts` (fallback line)

ждёт: `T001` «Chain and authored-statement types, shape checks», `T002` «Chain text, hop checks and effective direction»
блокирует: `T006` «addView with steps», `T007` «Chain and addView steps guides, coverage matrix rows, CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-chain-writes», `test:likec4-mutator:tests/cli/cli-view-address.test.ts@G-part-move` «Тесты: tests/cli/cli-view-address.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/generated-view-writes.test.ts@G-part-move` «Тесты: tests/mutator/generated-view-writes.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/view-address.test.ts@G-part-move` «Тесты: tests/mutator/view-address.test.ts · волна G-part-move»

### 2. `T004` «addViewChainSegment» · feature · P1

#### Контекст
The hop insertion write `addViewChainSegment` in the SDK, `apply` and the CLI. Closes US-3 with its US-8 rows, INV-3 / INV-8 (b) for insertion, and SC-001 / SC-002 / SC-003 / SC-007 for this write.

The caller addresses a chain statement (`{ path, text? }`, `text` being the exact statement text as read) and gives a hop boundary `at` and a segment object.

- At `at = 0` the segment gives `source` and `target`: the new hop goes from `source` to `target` and becomes the chain's first hop.
- At `0 < at ≤ n` the segment gives `target` only: the new hop goes from the target of hop `at-1` to `target`.
- In both cases, when a hop follows the new one (old hop `at` for `at < n`), it now starts at the new hop's target; its own target and fields stay. This is the only endpoint the write rebinds. At `at = 0` the chain's previous written source is replaced; a caller keeping it gives it as the segment's `target`.

**Acceptance.**
- The chain reads back with `n+1` hops in the requested order; the new hop carries the given fields (US-1 normalization); every other hop keeps its fields and written text, except the rebound source of the following hop, which appears only as the previous hop's target in the chain's written form.
- The new hop is checked as an authored hop at the chain's place (US-1 checks, final endpoints), rejected on `segment.<field>`; the rebound following hop is checked the same way with its new source, rejected on `at`.
- INV-3 holds for every surviving hop, the rebound one included, rejected on `at`. Examples the tests fix: in `a → b → c → b → a` (hops 2 and 3 returning), inserting at `at = 1` a hop to `x` gives `a → b → x → c → b → a`, where `c → b` is computed forward — rejected on `at`; an insertion after which every surviving hop keeps its direction, even if a returning hop now reverses a different earlier pair, is accepted (INV-3 compares direction, not the pair).
- The addressed chain must contribute intrinsically before the write (as LikeC4 reads it); a chain LikeC4 drops (for example `a → missing → c`) is rejected on `address`, and such a chain is repaired by removing or rewriting the statement. A hand-written chain with a parent/descendant pair (`p → p.child → q`) contributes and may be edited, while the hops the write creates or rebinds still pass INV-2. A chain under an inactive ancestor may be edited; its effective contribution stays as it was (INV-3).
- Rejection fields follow the error field table (US-8).

- **INV-3 · Surviving hops.** After a hop insertion or removal, every surviving hop of the edited chain, the rebound one included, has the same contribution and the same effective direction it had before; otherwise the write is rejected on `at` (insertion) or `segment` (removal). (US-3, US-4)

- **INV-8 · References.** A write is rejected when it would change what an existing reference links to, as every released view write is, with the released checks of physical targets in every interpretation of a shared file and their diagnostic context. The intended reference changes are exactly: (a) endpoints, kinds and `navigateTo` the request gives are new references, written as the released step writer writes them and checked as authored content; nothing compares them with the references they displace; (b) insertion at `at = 0` deletes the reference of the replaced first source; insertion at `at > 0` deletes nothing (the following hop's source was never written); (c) removal deletes the references written in the removed hop (its target, kind and `navigateTo`), and for hop 0 also the first source; (d) removal of hop 0 deletes hop 0's kind and body references too and keeps only hop 0's target token as the new first source: same text, same resolution, canonical imported identities included. Every other reference of the view, the remaining hops' targets, kinds and `navigateTo` included, keeps its target. (all US)

- A chain inside a context that does not contribute (an empty primary's handler): INV-3 compares contribution (absent before and after) and the effective direction as defined in Terms. In `try { } catch { a -> b -> c -> b -> a }`, inserting at `at = 1` a hop to `x` turns the written `c -> b` forward — rejected on `at`; an insertion that keeps every surviving hop's direction is accepted. The tests assert the direction through the reads (the computed view has no hop of that chain before or after). New and rebound hops are still checked as authored content (INV-2).
- A chain with a recovered syntax error in the view's file: the released rule applies — the view's own file must parse after the write; other files may carry errors.
- A hop insertion or removal that changes which earlier pair a later hop returns to while every surviving hop keeps its direction: accepted (INV-3 compares contribution and direction only; US-3 and US-4 examples).
- A hop insertion creating a self-loop hop (`x -> x`): accepted or rejected exactly as an authored single step `x -> x` is.

- Error fields. The SDK names the parts of an address alone, as the released step writers do; the batch puts them under the address field of the operation, and the standalone command under its flag:

| Defect | SDK field | `apply` field (after `mutations[i].`) |
|---|---|---|
| view selector: the new operations take the same `id` selector as the released flow writes and reject it with the same fields (an unknown, unnamed or non-dynamic view on `id`) | `id` | `id` |
| malformed chain or statement | `chain` (not an object), `chain.<key>` (unknown field, as US-2 and the released input checks name it), `chain.segments` (not an array, fewer than two), `chain.segments[i]`, `chain.segments[i].<field>`; inside flows and `addView` the statement path | same |
| malformed boundary | `path`, `path[k]` | same |
| chain or hop address | the field `updateViewStep` reports for the same defect: `address` (not an object), `path` (missing, empty or malformed path, a path to no statement), `segment`, `text` (stale guard), and `path` for a statement that is not a chain | the same under `address.` |
| part address in a move | the field `removeViewFlowPart` reports for the same defect, with `from` in place of `address` (`from`, `path`, `text`), and `from` for an address that selects no branch or handler | the same under `from.` |
| destination of a move | `to`, `to[k]` | same |
| boundary `at`; inserted segment | `at`; `segment`, `segment.<field>` | same |
| a new hop failing authored checks | `chain.segments[i].<field>` / `segment.<field>` | same |
| a created chain that does not contribute or activates invalid content (INV-9) | `chain` (or the statement's field inside flows and `addView`) | same |
| a rebound hop failing authored checks, INV-3, INV-9 | `at` (insertion), `segment` (removal) | `at`, `address.segment` |
| `addView` statements | `steps`, `steps[i]…` | same |

The standalone command renders each field as `--<flag>.<rest>` (`--address.path`, `--from.text`, `--chain.segments`). The channels are equivalent after each one's own pre-load decoding (US-1 shows a double defect).

#### Сделать
- src/mutator/chain-ops.ts: `insertHopEdits(doc, statement, at, fields, eol)`:
  - `0 < at ≤ n`: one zero-width edit at `statement.segments[at - 1].end` with `generateChainHop(fields)` at the statement indent;
  - `at = 0`: one edit replacing the CST range of hop 0's written source reference with `generateStep({ source, target, …fields, direction: 'forward' })` without indent; only that replaced source reference node goes into `removed`.
- src/mutator/mutator.ts: `addViewChainSegment(id, address, at, segment)` with JSDoc, in this order (each step's field in brackets):
  1. `selectDynamicView(id)` [`id`]; `requireEditable(file, 'id')`;
  2. `checkChainAddress(address)`, then `stepAt(view, address, '', 'written')` [`address`, `path`, `text`]; a statement that is not a chain [`path`];
  3. the released `stepContribution(view).intrinsic(statement)` before the write [`address`]: false only for a chain LikeC4 drops (an unresolved endpoint, a backward first connector); a hand-written chain with a parent/descendant pair is kept and passes;
  4. `at`: an integer `0 ≤ at ≤ n` [`at`];
  5. `checkChainSegmentInput(segment, 'segment', at === 0)` [`segment`, `segment.<field>`];
  6. the new hop: `checkViewStep` with source = `segment.source` (at 0) or the resolved target of hop `at - 1`, `direction: 'forward'` [`segment.<field>`];
  7. the rebound hop (old hop `at`, when `at < n`): `checkWrittenHop` (T002) with source = the new hop's target [`at`];
  8. `writeViewEdits(file, edits, removed, 'at', undefined, callback)`; the callback compares `chainHopsAt` and the released `effective` before and after with `checkSurvivingHops(…, map = j < at ? j : j + 1, 'at')`, then `validateActivatedViewSteps(view, before, 'at')`.
- src/mutations-file.ts: `AddViewChainSegmentMutation { op; id; address: ViewChainAddress; at: number; segment: ViewChainFirstSegmentSpec | ViewChainSegmentSpec }`; `MUTATION_FIELDS` `{ id: reqView, address: reqJson, at: { kind: 'number', required: true }, segment: reqJson }`; `validateMutation`: the address shape (`address`, `address.path[k]`, `address.text`, `address.segment`), `at` a non-negative integer (`at`), then `checkChainSegmentInput(m.segment, 'segment', m.at === 0)` through `formChecks`; `mutationFieldPath`: `path`, `text` → `address.<field>` for this op (`segment` and `at` stay).
- src/operations/run-operation.ts: `done(result)` with no lines; the standalone text output is the generic fallback `addViewChainSegment: done`.
- tests/types/view-selector-contract.ts: add `'addViewChainSegment'` to the `SelectingOp` union, so the static contract checks that the SDK method's selector parameter and the mutation's `id` are `ViewSelector` (compiled by `npm run lint`).
- Gate (class): `npm run build` and `npm run lint` green (compiling `tests/types/view-selector-contract.ts` with `'addViewChainSegment'` in `SelectingOp`), and:
  - insertion at `0`, inside, and at `n`, for chains at the root and nested; the chain reads back with `n + 1` hops; the new hop carries its fields (US-1 normalisation); every other hop keeps its text; only the following hop's source changes; each hop's direction agrees with the `isBackward` of LikeC4's parsed chain, presence with its computed view (SC-003);
  - INV-3: the US-3 example (`a → b → c → b → a`, insertion at `1` to `x`) rejected on `at`, the same in `try { } catch { … }` (Edge cases; the direction there observed per SC-003 on the same chain text parsed in an active context, plus its absence from the original view), an insertion that changes the returning pair but keeps every direction accepted;
  - precondition: `a → missing → c` and a chain whose first connector is backward rejected on `address`; a hand-written `p → p.child → q` accepted as an address, with an insertion whose new and rebound hops pass INV-2 succeeding and one that rebinds a hop into a parent/descendant pair rejected on `at`; a chain under an inactive ancestor accepted;
  - new hop rejections on `segment.<field>`, rebound hop rejections on `at` (a parent/descendant pair, an unresolved endpoint), a self-loop as an authored single step;
  - at `0` the replaced first source's reference disappears and every other reference, kinds and `navigateTo` included, keeps its target (INV-8 (b));
  - address rejections on the US-8 fields in all three transports; a rejection after loading in `apply` and the CLI;
  - SC-001: a successful insertion in the SDK (`{ changedFiles }`), `apply` (released summary) and the standalone command (text `addViewChainSegment: done`, `--json` `{"operation":"addViewChainSegment","result":{…}}`), each asserting the DSL;
  - INV-1: a standalone `add-view-chain-segment` rejected after loading writes no file and prints no success line, in place and with `--output`;
  - SC-007 on a chain after `addViewChainSegment`: `updateViewStep` of the inserted hop keeping its role; `removeElement` of a later hop's endpoint with cascade (the whole statement goes, last-contribution protection and pre-edit ledger paths as released) and without; `renameElement` rebinding the inserted hop's target.

#### Тесты
- строка 21 матрицы: US-3, INV-6, SC-001 (SDK), SC-003: вставка на `at = 0` (новый `source`, прежний первый источник заменён), внутри и на `at = n` — в цепочках на корне, в теле потока, в части и в `par`; файл равен ожидаемому тексту целиком; результат `{ changedFiles }`; хоп во многострочной цепочке пишется на строке предыдущего (допущение плана); LF и CRLF; перечитать вид: цепочка с `n + 1` хопами по порядку, новый хоп с полями, прочие — со своим написанным текстом, перепривязанный источник следующего хопа виден только как цель нового; присутствие по вычисленному виду, направления по разбору. Краснеет, если вставка переписывает следующий хоп, пишет его источник или встаёт не на границе `at`. Образец `tests/mutator/view-steps-update.test.ts` (`chain segments (row 79)`); не даёт: изменения числа хопов · unit · `tests/mutator/view-chain-segment-add.test.ts` · new · волна
- строка 22 матрицы: INV-3, US-3, Edge cases (ОСТ-3-2, ОСТ-3-9, ремонты 2 и 3): пример US-3 `a -> b -> c -> b -> a`, `at = 1` к `x` (новый хоп начинается в `b`) — отвергается на `at`, файлы без изменений; независимый эталон отвергаемого результата — ожидаемый по US-3 текст `a -> b -> x -> c -> b -> a`, разобранный LikeC4 отдельно в активном контексте, показывает `c -> b` вперёд, а исходный `a -> b -> c -> b -> a` — назад; тот же вход в `try { } catch { a -> b -> c -> b -> a }` → `at`, эталон направлений до и после — те же два текста цепочки, разобранные в активном контексте, и отдельное утверждение, что в исходном виде этой цепочки нет ни в разборе, ни в вычисленном виде; вставка, после которой возвращающийся хоп отвечает другой паре при тех же направлениях, принимается (перечитать вид: дерево); вставка `c -> a` на `at = 0` в `a -> b -> c -> a` — вычисленное ребро выжившего хопа меняет сторону, разобранное направление нет (тест утверждает оба оракула до и после) — принимается. Краснеет, если INV-3 не применён, сравнивает пару вместо направления или берёт вычисленное ребро. Образец `tests/mutator/view-steps-update.test.ts` (`changes the kind of a returning segment, which stays backward`); не даёт: сравнения до и после правки цепочки · unit · `tests/mutator/view-chain-segment-add.test.ts` · new · волна
- строка 23 матрицы: US-3 (предусловие и адрес), US-8, Constraints (ОСТ-3-1, ремонт 2): `a -> missing -> c` и цепочка с обратной первой связкой → `address`; написанная вручную `p -> p.child -> q` (тест утверждает, что LikeC4 её разбирает и вычисляет) принимается как адрес — вставка, чьи новый и перепривязанный хопы проходят INV-2, пишется (перечитать вид: дерево), а вставка, перепривязывающая хоп в пару родитель/потомок, → `at`; цепочка под неактивным предком принимается, её эффективный вклад не меняется; одиночный шаг и не-цепочка → `path`; адрес не объект → `address`, промах пути → `path`, устаревший `text` → `text`, ключ `segment` → `address.segment`; `id` (неизвестный, не динамический); вид в файле только для чтения → `id` сразу после выбора (как `updateViewStep`); файл вида с восстановленной синтаксической ошибкой → `at`; файлы без изменений. Краснеет, если предусловие опирается на диагностики LikeC4, отсутствует, или файл только для чтения проверяется позже адреса. Образец `tests/query/view-steps-read.test.ts` (D49, `only a parent-child step`); не даёт: записи по такому адресу · unit · `tests/mutator/view-chain-segment-add.test.ts` · new · волна
- строка 24 матрицы: US-3, INV-2, Edge cases, SC-002: новый хоп — форма (нет `target`, `source` при `at > 0`, нет `source` при `at = 0`, `direction`, лишний ключ) и авторские проверки (неразрешённая цель, родитель/потомок с источником, необъявленный `kind`, `navigateTo` не на динамический вид, стиль, текст) → `segment` / `segment.<field>`; перепривязанный хоп в пару родитель/потомок → `at`; перепривязанный хоп с уже написанным полем, которое авторская проверка отвергает, а LikeC4 разбирает (например `navigateTo` на элементный вид), → `at`, а вставка, не перепривязывающая этот хоп (`at = n` после него), принимается (перечитать вид: цепочка с `n + 1` хопами, хоп с полем — со своим написанным текстом); `at` отрицательный, дробный, больше `n` → `at`; самопетля `x -> x` принимается или отвергается ровно как `addViewStep` с одиночным `x -> x` (если принимается — перечитать вид: дерево с хопом `x -> x`). Краснеет, если перепривязанный хоп не проверяется, проверяется только по концам или новый хоп проверяется не с тем источником. Образец `tests/mutator/view-steps-add.test.ts` (`addViewStep rejections (row 76)`); не даёт: перепривязки соседа · unit · `tests/mutator/view-chain-segment-add.test.ts` · new · волна
- строка 25 матрицы: INV-8 (b): при `at = 0` ссылка заменённого первого источника исчезает, новый источник связывается как у `addViewStep`; при `at > 0` ни одна ссылка не удаляется; концы, `navigateTo` и виды в обеих формах прочих хопов — физическая цель каждого вхождения до и после по эталону строки 9 (`linkedCatalogueReferences` с `declarationLocations`, `parsedViews`, `linkedKindReferences` при единственном объявлении), файл вида редактирует один проект и читает второй — в каждом проекте; перечитать вид: дерево. Краснеет, если вставка удаляет или перепривязывает ссылку соседнего хопа хотя бы в одном проекте. Образец `tests/mutator/project-view-move.test.ts` (`read-only shared references across a move (R034)`); не даёт: хопов цепочки · unit · `tests/mutator/view-chain-segment-add.test.ts` · new · волна
- строка 26 матрицы: SC-007, INV-10 (доля `addViewChainSegment`): на цепочке после вставки — `updateViewStep` вставленного хопа сохраняет роль; `removeElement` конца позднего хопа с каскадом (оператор уходит целиком, защита последнего вклада и пути журнала до правки — как выпущено) и без каскада (отказ как выпущено); `renameElement` перепривязывает цель вставленного хопа — каждый результат (файлы и перечитанное дерево) равен той же операции на вручную написанном тексте. Краснеет, если вставленный хоп ведёт себя иначе, чем ручной. Образец `tests/mutator/rename-element.test.ts` (`… rewrites chain segments in place`); не даёт: цепочки после вставки · unit · `tests/mutator/view-chain-segment-add.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-66/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No regeneration of the chain or of the following hop; no change to `updateViewStep`'s rejection of endpoint and direction patches.
- No `segment` key in the insertion address; no `direction` on the inserted segment.
- Do not reject a kept parent/descendant chain on `address`: INV-2 applies only to the new and rebound hops.
- Guides are T007.

#### Зависимости
- ждёт (закрываются раньше): `T002` «Chain text, hop checks and effective direction»
- блокирует: `T007` «Chain and addView steps guides, coverage matrix rows, CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-chain-writes», `test:likec4-mutator:tests/cli/cli-view-address.test.ts@G-part-move` «Тесты: tests/cli/cli-view-address.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/generated-view-writes.test.ts@G-part-move` «Тесты: tests/mutator/generated-view-writes.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/view-address.test.ts@G-part-move` «Тесты: tests/mutator/view-address.test.ts · волна G-part-move»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-chain-writes` «Chain and initial-flow authoring» · задача 2 из 6

#### Источники
- requirements: docs/plan/lc4m-66/spec.md (Terms, US-3, US-8, INV-1, INV-2, INV-3, INV-6, INV-8, INV-9, INV-10, Edge cases, SC-001, SC-002, SC-003, SC-007)
- plan: docs/plan/lc4m-66/plan.md#T004
- residuals: ОСТ-2-4 · MAJOR · лимит владельца · этап 2, круг 3 · error field table: selector, whole array, path defects, INV-9 on creation, channel equivalence after decoding (US-8) → носитель: критика плана; ОСТ-3-1 · BLOCKER · лимит владельца · этап 3, круг 1 · precondition follows LikeC4's parse, a parent/descendant chain is kept → носитель: критика тест-плана; ОСТ-3-7 · MAJOR · лимит владельца · этап 3, круг 1 · camelCase `<op>: done`, SC-001 per channel, INV-1 standalone, SC-007 distribution → носитель: критика тест-плана
- broader context, open as needed: plan.md «Key design decisions» (hop insertion edits, check order of the hop writes, insertion address)

ждёт: `T002` «Chain text, hop checks and effective direction»
блокирует: `T007` «Chain and addView steps guides, coverage matrix rows, CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-chain-writes», `test:likec4-mutator:tests/cli/cli-view-address.test.ts@G-part-move` «Тесты: tests/cli/cli-view-address.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/generated-view-writes.test.ts@G-part-move` «Тесты: tests/mutator/generated-view-writes.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/view-address.test.ts@G-part-move` «Тесты: tests/mutator/view-address.test.ts · волна G-part-move»

### 3. `T005` «removeViewChainSegment» · feature · P1

#### Контекст
The hop removal write `removeViewChainSegment` in the SDK, `apply` and the CLI. Closes US-4 with its US-8 rows, INV-3 / INV-8 (c), (d) for removal, ОСТ-2-1, and SC-001 / SC-002 / SC-003 / SC-007 for this write.

The caller addresses one hop of a chain (`{ path, segment, text? }`, `text` being the exact hop text as read, as for `updateViewStep`). The chain stays continuous:

- removing hop 0 (`a -> b` in `a -> b -> c`) makes the chain start at `b`;
- removing a hop `x -> y` in the middle makes the next hop `y -> z` go from `x`, with its own target and fields;
- removing the last hop removes the tail.

When one hop remains, the statement is written as a single step with that hop's endpoints and fields; it is written forward, so INV-3 rejects the write if that hop was returning.

**Acceptance.**
- The chain (or the single step) reads back with the remaining hops in order, each with its fields; every remaining hop's written text is kept. Removing a middle or the last hop deletes that hop's connector, target and body and writes nothing new; removing hop 0 deletes the first source, the first connector and hop 0's kind, title and body (its `navigateTo` and other body references included); only hop 0's target token stays, as the chain's written source, unchanged (INV-8). Example the tests fix: removing hop 0 of `a -> b 'old' { navigateTo v } -> c 'keep'` gives the single step `b -> c 'keep'`, and the reference to `v` is gone.
- The rebound hop is checked as an authored hop with its final endpoints (US-1 checks), rejected on `segment` (for example removing hop 1 of `q → a → x → a.child` leaves the parent/descendant pair `a → a.child`).
- INV-3 holds for every surviving hop, rejected on `segment`. Examples the tests fix: removing hop 0 of `a → b → c → a → b → a` gives `b → c → a → b → a`, where the last hop still returns (now reversing a later pair) and every other surviving hop stays forward — accepted; removing hop 0 of `a → b → a` would leave the single step `b → a` written forward although that hop was returning — rejected on `segment`.
- The addressed chain must contribute intrinsically before the write, as in US-3, else rejected on `address`.
- A hop of a single step cannot be addressed: a single step is removed with `removeViewStep`. Other rejection fields follow the error field table (US-8).
- The statement never disappears, so the write performs no flow cleanup and reports none.

- **INV-3 · Surviving hops.** After a hop insertion or removal, every surviving hop of the edited chain, the rebound one included, has the same contribution and the same effective direction it had before; otherwise the write is rejected on `at` (insertion) or `segment` (removal). (US-3, US-4)

- **INV-8 · References.** A write is rejected when it would change what an existing reference links to, as every released view write is, with the released checks of physical targets in every interpretation of a shared file and their diagnostic context. The intended reference changes are exactly: (a) endpoints, kinds and `navigateTo` the request gives are new references, written as the released step writer writes them and checked as authored content; nothing compares them with the references they displace; (b) insertion at `at = 0` deletes the reference of the replaced first source; insertion at `at > 0` deletes nothing (the following hop's source was never written); (c) removal deletes the references written in the removed hop (its target, kind and `navigateTo`), and for hop 0 also the first source; (d) removal of hop 0 deletes hop 0's kind and body references too and keeps only hop 0's target token as the new first source: same text, same resolution, canonical imported identities included. Every other reference of the view, the remaining hops' targets, kinds and `navigateTo` included, keeps its target. (all US)

- A chain inside a context that does not contribute (an empty primary's handler): INV-3 compares contribution (absent before and after) and the effective direction as defined in Terms. In `try { } catch { a -> b -> c -> b -> a }`, inserting at `at = 1` a hop to `x` turns the written `c -> b` forward — rejected on `at`; an insertion that keeps every surviving hop's direction is accepted. The tests assert the direction through the reads (the computed view has no hop of that chain before or after). New and rebound hops are still checked as authored content (INV-2).
- A chain with a recovered syntax error in the view's file: the released rule applies — the view's own file must parse after the write; other files may carry errors.
- A hop insertion or removal that changes which earlier pair a later hop returns to while every surviving hop keeps its direction: accepted (INV-3 compares contribution and direction only; US-3 and US-4 examples).
- A hop insertion creating a self-loop hop (`x -> x`): accepted or rejected exactly as an authored single step `x -> x` is.

- Error fields. The SDK names the parts of an address alone, as the released step writers do; the batch puts them under the address field of the operation, and the standalone command under its flag:

| Defect | SDK field | `apply` field (after `mutations[i].`) |
|---|---|---|
| view selector: the new operations take the same `id` selector as the released flow writes and reject it with the same fields (an unknown, unnamed or non-dynamic view on `id`) | `id` | `id` |
| malformed chain or statement | `chain` (not an object), `chain.<key>` (unknown field, as US-2 and the released input checks name it), `chain.segments` (not an array, fewer than two), `chain.segments[i]`, `chain.segments[i].<field>`; inside flows and `addView` the statement path | same |
| malformed boundary | `path`, `path[k]` | same |
| chain or hop address | the field `updateViewStep` reports for the same defect: `address` (not an object), `path` (missing, empty or malformed path, a path to no statement), `segment`, `text` (stale guard), and `path` for a statement that is not a chain | the same under `address.` |
| part address in a move | the field `removeViewFlowPart` reports for the same defect, with `from` in place of `address` (`from`, `path`, `text`), and `from` for an address that selects no branch or handler | the same under `from.` |
| destination of a move | `to`, `to[k]` | same |
| boundary `at`; inserted segment | `at`; `segment`, `segment.<field>` | same |
| a new hop failing authored checks | `chain.segments[i].<field>` / `segment.<field>` | same |
| a created chain that does not contribute or activates invalid content (INV-9) | `chain` (or the statement's field inside flows and `addView`) | same |
| a rebound hop failing authored checks, INV-3, INV-9 | `at` (insertion), `segment` (removal) | `at`, `address.segment` |
| `addView` statements | `steps`, `steps[i]…` | same |

The standalone command renders each field as `--<flag>.<rest>` (`--address.path`, `--from.text`, `--chain.segments`). The channels are equivalent after each one's own pre-load decoding (US-1 shows a double defect).

#### Сделать
- src/mutator/chain-ops.ts: `removeHopEdits(doc, statement, r)`:
  - `r > 0`: delete `[segments[r].offset, segments[r].end)`;
  - `r = 0`: delete `[source.offset, target.offset)` and `[target.end, segments[0].end)` of hop 0, where `source` and `target` are the CST ranges of hop 0's written references; hop 0's target token stays as the new first source;
  - `removed` holds only the nodes whose text the edits delete and that the reference snapshot keys on their own: the removed endpoint reference node (the target of hop `r > 0`; the first source for `r = 0`) and the reference nodes of the removed hop's `custom` body (`navigateTo` values). It never holds a `Step` or `StepSeries` node: for a bracket kind that node is the kind's holder and also carries the surviving references of the statement (`indexStepReferences`, `src/query/view-index.ts`), so excluding it would hide them from the guard. `updateStepEdits` is not the model here: it replaces a connector without declaring it in `removed`.
- src/mutator/chain-ops.ts: `survivingHopKinds(statement, resolver)`: for each hop its written kind name, kind form (bracket or dot) and the declaration the kind resolves to. The removal's post-write callback compares it for every surviving hop (index mapped through the removal) before and after, since the general reference snapshot does not carry step kinds (`readReference`, `src/query/reference-catalogue.ts`); a difference fails the write on `address` (the write's field) as an internal guard.
- src/mutator/mutator.ts: `removeViewChainSegment(id, address)` with JSDoc, in this order (field in brackets):
  1. `selectDynamicView(id)` [`id`];
  2. `checkHopAddress(address)`; `stepAt(view, { path }, '', 'written')` [`address`, `path`]; a statement that is not a chain, a single step included [`path`]; the segment index [`segment`]; the `text` guard against the hop text (`stepSegmentText`) [`text`];
  3. the released `stepContribution(view).intrinsic(statement)` before the write [`address`]: false only for a chain LikeC4 drops (an unresolved endpoint, a backward first connector); a hand-written parent/descendant chain is kept and passes;
  4. the rebound hop (old hop `r + 1`, when `0 < r < n - 1`): `checkWrittenHop` with source = hop `r`'s source [`segment`];
  5. `writeViewEdits(file, edits, removed, 'address', undefined, callback)`, so a non-editable file is rejected on `address` as by `removeViewStep`; the callback runs the kind comparison above, then `checkSurvivingHops(…, map = j < r ? j : j - 1, 'segment')` with `chainHopsAt` and the released `effective`, then `validateActivatedViewSteps(view, before, 'segment')`.
- src/mutations-file.ts: `RemoveViewChainSegmentMutation { op; id; address: ViewChainSegmentAddress }`; `MUTATION_FIELDS` `{ id: reqView, address: reqJson }`; `validateMutation`: the hop address shape with `segment` required (`address.segment`), `address.path[k]`, `address.text`; `mutationFieldPath`: `path`, `segment`, `text` → `address.<field>` for this op.
- src/operations/run-operation.ts: `done(result)` with no lines; the standalone text output is the generic fallback `removeViewChainSegment: done`.
- tests/types/view-selector-contract.ts: add `'removeViewChainSegment'` to the `SelectingOp` union, so the static contract checks that the SDK method's selector parameter and the mutation's `id` are `ViewSelector` (compiled by `npm run lint`).
- Gate (class): `npm run build` and `npm run lint` green (compiling `tests/types/view-selector-contract.ts` with `'removeViewChainSegment'` in `SelectingOp`), and:
  - removal of hop 0, a middle hop and the last hop of chains at the root and nested; a 2-hop chain left as a single step with that hop's endpoints and fields (the `StepSeries` → `Step` transition); every remaining hop's written text kept; comments inside the removed hop gone, every other comment kept; presence against LikeC4's computed view and directions against the `isBackward` of its parsed chain (SC-003);
  - references (INV-8 (c), (d)): the removed hop's endpoint, kind and `navigateTo` disappear; every remaining hop's endpoints, kind and `navigateTo` keep their targets, each in bracket form (`-[kind]->`) and dot form (`.kind`), with the removed hop at 0, in the middle and last, including the transition to a single `Step`; the US-4 example `a -> b 'old' { navigateTo v } -> c 'keep'` → `b -> c 'keep'`, the reference to `v` gone, `b` keeping its text and target;
  - INV-3: the two US-4 examples (accepted, and rejected on `segment`);
  - the rebound hop of the US-4 example (`q → a → x → a.child`, hop 1) rejected on `segment`; precondition on `address` for a chain LikeC4 drops, and a hand-written parent/descendant chain accepted as an address; a single step address on `path`;
  - the statement never disappears: no flow cleanup, no `implicitFlowRemovals`;
  - address rejections on the US-8 fields in all three transports (`address.segment` in `apply`); a rejection after loading in `apply` and the CLI;
  - SC-001: a successful removal in the SDK (`{ changedFiles }`), `apply` (released summary) and the standalone command (text `removeViewChainSegment: done`, `--json` `{"operation":"removeViewChainSegment","result":{…}}`), each asserting the DSL;
  - INV-1: a standalone `remove-view-chain-segment` rejected after loading writes no file and prints no success line, in place and with `--output`;
  - SC-007 on a chain after `removeViewChainSegment`: `moveElement` creating a parent/descendant pair on a later hop (rejected as released); `renameElement` rebinding the new first source (hop 0's kept target token); `removeViewStep` selecting the whole remaining chain.

#### Тесты
- строка 29 матрицы: US-4, INV-6, SC-001 (SDK), SC-003 (ОСТ-2-7, ОСТ-3-5): удаление хопа 0, среднего и последнего в цепочках на корне и вложенных; цепочка из двух хопов становится одиночным шагом (`StepSeries` → `Step`); написанный текст оставшихся хопов сохранён; комментарий внутри удалённого хопа уходит, прочие комментарии оператора на месте; файл равен ожидаемому тексту; результат `{ changedFiles }` без `implicitFlowRemovals`; перечитать вид: цепочка (или шаг `step`) с оставшимися хопами и полями, присутствие по вычисленному виду, направления по разбору. Краснеет, если удаление пишет новый текст, оставляет висящую связку или задевает тело соседа. Образец `tests/mutator/view-steps-update.test.ts` (`chain segments (row 79)`); не даёт: перехода цепочки в шаг · unit · `tests/mutator/view-chain-segment-remove.test.ts` · new · волна
- строка 30 матрицы: INV-8 (c), (d), US-4 (ОСТ-2-1, ОСТ-2-7, ОСТ-3-5, ОСТ-3-9): пример US-4 `a -> b 'old' { navigateTo v } -> c 'keep'` → `b -> c 'keep'` — ссылка на `v` исчезает, `b` сохраняет написание и цель; у удалённого хопа исчезают цель, `kind` и `navigateTo`; у каждого оставшегося хопа концы, `navigateTo` и `kind` в формах `-[kind]->` и `.kind` — физическая цель каждого вхождения до и после по эталону строки 9 (`linkedCatalogueReferences` с `declarationLocations`, `parsedViews`, `linkedKindReferences` при единственном объявлении) — при удалении хопа 0, среднего и последнего, включая переход в одиночный шаг; цель хопа 0 — импортированное имя в файле, который редактирует один проект и читает второй, где оно связано с разными объявлениями: после удаления хопа 0 токен связан в каждом проекте с прежней целью (переписанное каноническое имя видимо меняет привязку в другом проекте); перечитать вид: дерево. Краснеет, если хоп 0 удаляется не целиком, сохранённый токен переписан или перепривязан хотя бы в одном проекте, или вид оставшегося хопа связан с другим объявлением. Образец `tests/mutator/view-bindings.test.ts` (`F1: a reference in a read-only shared file is checked in every project that reads it`); не даёт: хопов цепочки · unit · `tests/mutator/view-chain-segment-remove.test.ts` · new · волна
- строка 31 матрицы: INV-2, INV-3, US-4, Constraints (ОСТ-3-1, ремонты 1 и 2): удаление хопа 0 в `a -> b -> c -> a -> b -> a` принимается (перечитать вид: последний хоп возвращается, прочие вперёд); удаление хопа 0 в `a -> b -> a` → `segment`; удаление хопа 1 в `q -> a -> x -> a.child` → `segment`; перепривязанный хоп с уже написанным полем, которое авторская проверка отвергает, а LikeC4 разбирает (например `navigateTo` на элементный вид), → `segment`, а удаление, не перепривязывающее этот хоп, принимается (перечитать вид: цепочка без удалённого хопа, хоп с полем — со своим написанным текстом); выброшенная LikeC4 цепочка → `address`, написанная вручную `p -> p.child -> q` принимается как адрес (удаление последнего хопа; перечитать вид: шаг `p -> p.child`); одиночный шаг → `path`; номер хопа вне цепочки и отсутствующий `segment` → `segment`; устаревший `text` хопа → `text`; адрес не объект → `address`; `id`; вид в файле только для чтения → `address` (как `removeViewStep`); файл вида с восстановленной синтаксической ошибкой → `address`; файлы без изменений. Краснеет, если остающийся хоп пишется вперёд при возвращавшемся, перепривязанный хоп не проверяется или проверяется только по концам, или предусловие опирается на диагностики. Образец `tests/mutator/view-steps-update.test.ts` (`rejects changing $name of a segment, naming the chain`); не даёт: удаления хопа · unit · `tests/mutator/view-chain-segment-remove.test.ts` · new · волна
- строка 32 матрицы: SC-007, INV-10 (доля `removeViewChainSegment`): на цепочке после удаления — `moveElement`, создающий пару родитель/потомок на позднем хопе, отвергается как выпущено; `renameElement` перепривязывает новый первый источник (сохранённый токен цели хопа 0); `removeViewStep` выбирает оставшуюся цепочку целиком — результат (файлы и перечитанное дерево) как на вручную написанном тексте. Краснеет, если сохранённый токен или оставшаяся цепочка ведут себя иначе, чем ручные. Образец `tests/mutator/move-element.test.ts`; не даёт: цепочки после удаления хопа · unit · `tests/mutator/view-chain-segment-remove.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-66/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No removal of a whole chain or a single step: `removeViewStep` keeps that role.
- Nothing new is written: the edits only delete (INV-8 (c)).
- Do not put a `Step` / `StepSeries` holder into `removed`, and do not reuse `updateStepEdits`'s connector handling as an exclusion mechanism.
- Guides are T007.

#### Зависимости
- ждёт (закрываются раньше): `T002` «Chain text, hop checks and effective direction»
- блокирует: `T007` «Chain and addView steps guides, coverage matrix rows, CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-chain-writes», `test:likec4-mutator:tests/cli/cli-view-address.test.ts@G-part-move` «Тесты: tests/cli/cli-view-address.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/generated-view-writes.test.ts@G-part-move` «Тесты: tests/mutator/generated-view-writes.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/view-address.test.ts@G-part-move` «Тесты: tests/mutator/view-address.test.ts · волна G-part-move»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-chain-writes` «Chain and initial-flow authoring» · задача 3 из 6

#### Источники
- requirements: docs/plan/lc4m-66/spec.md (Terms, US-4, US-8, INV-1, INV-2, INV-3, INV-6, INV-8, INV-9, INV-10, Edge cases, SC-001, SC-002, SC-003, SC-007)
- plan: docs/plan/lc4m-66/plan.md#T005
- residuals: ОСТ-2-1 · MAJOR · лимит владельца · этап 2, круг 3 · fields of hop 0 on removal (US-4, INV-8) fixed in the last round → носитель: критика плана; ОСТ-2-4 · MAJOR · лимит владельца · этап 2, круг 3 · error field table: selector, whole array, path defects, INV-9 on creation, channel equivalence after decoding (US-8) → носитель: критика плана; ОСТ-3-5 · MAJOR · лимит владельца · этап 3, круг 1 · removed set limited to removed endpoint/body nodes, surviving kinds compared in both forms → носитель: критика тест-плана; ОСТ-3-7 · MAJOR · лимит владельца · этап 3, круг 1 · camelCase `<op>: done`, SC-001 per channel, INV-1 standalone, SC-007 distribution → носитель: критика тест-плана
- broader context, open as needed: plan.md «Key design decisions» (hop removal edits, check order of the hop writes, non-editable field); `src/query/view-index.ts` · `indexStepReferences`; `src/query/reference-catalogue.ts` · `readReference`

ждёт: `T002` «Chain text, hop checks and effective direction»
блокирует: `T007` «Chain and addView steps guides, coverage matrix rows, CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-chain-writes», `test:likec4-mutator:tests/cli/cli-view-address.test.ts@G-part-move` «Тесты: tests/cli/cli-view-address.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/generated-view-writes.test.ts@G-part-move` «Тесты: tests/mutator/generated-view-writes.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/view-address.test.ts@G-part-move` «Тесты: tests/mutator/view-address.test.ts · волна G-part-move»

### 4. `T006` «addView with steps» · feature · P2

#### Контекст
`addView` writes a dynamic view with its initial authored flow in one atomic write, in the SDK, `apply` (`addView.steps`) and the CLI (`add-view --steps`). Closes US-7 with its US-8 rows, INV-1 for the SDK `addView` and the standalone `add-view --steps`, INV-6 / INV-8 for the written statements (through the T003 writers; INV-9 activation of stationary content is unreachable in a new view), INV-7 for the extended `addView`, SC-001 / SC-004 for `addView.steps` and ОСТ-2-6.

`addView` accepts `steps` for a dynamic view: an array of authored statements (US-2) written in the given order into the new view's body.

**Acceptance.**
- The result reads, byte for byte, as the result of `addView` without `steps` followed by appending each statement, in order, with the released single-statement writers and their default placement (`addViewStep` for a step, the US-1 chain write for a chain, `addViewFlow` for a flow): the first statement goes where `addViewStep` puts the first step of a view with the same creation fields (at the end of the body, before an `autoLayout` rule that ends it), each later one right after the previous.
- Every statement is checked as that writer checks it at its position, in the new view's file and document scope and with the view's other creation fields; a `navigateTo` naming the new view's own id resolves to the new view. Any rejection leaves every loaded file unchanged and names `steps[i]` followed by the field path inside the statement (`steps[1].parts[0].statements[2].segments[1].kind`).
- `steps: []` for a dynamic view is the same as omitting `steps`. `steps` given for an element or deployment view, `[]` included, is rejected on `steps`; a non-array `steps` is rejected on `steps`.
- An unnamed view cannot be dynamic (released rule); `steps` is therefore only reachable with an id.

- **INV-1 · Atomicity.** A rejected SDK write changes no loaded file. A batch or standalone command rejected by input decoding or by any mutation, a later one after earlier successful mutations included, writes no file and prints no success line: `apply` with `--in-place` and with `--output`, the standalone command in place (without `--output`) and with `--output`. A failure of the file system while the output is being written keeps the released behaviour (files are written one by one, without rollback). (all US)

- **INV-2 · Authored checks.** Every hop, step and flow the write creates or rebinds is checked as the released writers check authored content at its final place: references, parent/descendant, kinds (none on a step written with `<-`; a typed hop LikeC4 computes as returning stays accepted, US-1), `navigateTo`, styles, text forms, parallel nesting, contribution of each new flow, part and chain. (US-1, US-2, US-3, US-4, US-7)

- Every new operation and the new `addView` field write the same text in the SDK, in `apply` (`mutations.json`) and in the standalone CLI, and reject with the same detail on the same field, rendered by the transport (`mutations[i].<field>` in a batch, `--<flag>.<rest>` in the standalone command, as the released commands render it).
- The standalone commands are named by the operation in kebab-case (`add-view-chain`, `add-view-chain-segment`, `remove-view-chain-segment`, `move-view-flow-part`) and take each object, list or number input as the JSON value of its flag (`--chain`, `--path`, `--address`, `--at`, `--segment`, `--from`, `--to`; `add-view --steps`), as the released flow and step commands do.
- Results per channel:
  - SDK: `{ changedFiles }` for the chain writes; `{ changedFiles, implicitFlowRemovals? }` for the move, `implicitFlowRemovals` present only when cleanup removed something, each entry with its pre-edit path; a move that changes nothing returns `{ changedFiles: [] }`. The named `addView` with `steps` keeps returning nothing.
  - Standalone `--json`: `{"operation": <op>, "result": <the SDK value>}`; the named `add-view` keeps `"result": null`.
  - Operation lines: the chain writes give none, as `addViewStep` and `addViewFlow`; the move gives the cleanup lines `removeViewFlowPart` gives for its `implicitFlowRemovals`, and none for a no-op or a move without cleanup.
  - `apply` prints the operation lines of each mutation, then its released summary.
  - Standalone text prints the operation lines, or `<op>: done` when there are none (chain writes, a move without cleanup, a no-op); a move with cleanup prints only its cleanup lines, as `remove-view-flow-part` does. `add-view` keeps its released text.

- Error fields. The SDK names the parts of an address alone, as the released step writers do; the batch puts them under the address field of the operation, and the standalone command under its flag:

| Defect | SDK field | `apply` field (after `mutations[i].`) |
|---|---|---|
| view selector: the new operations take the same `id` selector as the released flow writes and reject it with the same fields (an unknown, unnamed or non-dynamic view on `id`) | `id` | `id` |
| malformed chain or statement | `chain` (not an object), `chain.<key>` (unknown field, as US-2 and the released input checks name it), `chain.segments` (not an array, fewer than two), `chain.segments[i]`, `chain.segments[i].<field>`; inside flows and `addView` the statement path | same |
| malformed boundary | `path`, `path[k]` | same |
| chain or hop address | the field `updateViewStep` reports for the same defect: `address` (not an object), `path` (missing, empty or malformed path, a path to no statement), `segment`, `text` (stale guard), and `path` for a statement that is not a chain | the same under `address.` |
| part address in a move | the field `removeViewFlowPart` reports for the same defect, with `from` in place of `address` (`from`, `path`, `text`), and `from` for an address that selects no branch or handler | the same under `from.` |
| destination of a move | `to`, `to[k]` | same |
| boundary `at`; inserted segment | `at`; `segment`, `segment.<field>` | same |
| a new hop failing authored checks | `chain.segments[i].<field>` / `segment.<field>` | same |
| a created chain that does not contribute or activates invalid content (INV-9) | `chain` (or the statement's field inside flows and `addView`) | same |
| a rebound hop failing authored checks, INV-3, INV-9 | `at` (insertion), `segment` (removal) | `at`, `address.segment` |
| `addView` statements | `steps`, `steps[i]…` | same |

The standalone command renders each field as `--<flag>.<rest>` (`--address.path`, `--from.text`, `--chain.segments`). The channels are equivalent after each one's own pre-load decoding (US-1 shows a double defect).

> - **SC-004** A rejected write in a test leaves every loaded file's text identical to the input, including an SDK `addView` with `steps` rejected on a late hop of its last statement after earlier statements were valid. An `apply` batch whose second mutation is rejected after a successful first one leaves the sources unchanged and writes nothing to an `--output` directory, with an empty stdout, in both in-place and `--output` modes.

#### Сделать
- src/mutator/mutator.ts: `AddViewOpts.steps?: ViewAuthoredStatement[]`; `AddUnnamedViewOpts` omits `steps`; JSDoc of `addView` documents `steps`, its equivalence, its rejections and that the named creation still returns nothing.
- src/mutator/mutator.ts: in `addView`, after every released creation check — the field checks through `checkViewsFolder`, the file choice (`chooseBlockPlacement`), `target` / `extends` resolution and the `includes` checks — immediately before the creation edit (`addViewEdit`) is rendered:
  - `steps` given and `type` not `'dynamic'` (`[]` included) → `steps`; not an array → `steps`;
  - every statement's shape by `checkAuthoredStatement(steps[i], 'steps[i]', new Set())` (T001), all before the creation edit;
  - `steps: []` and an omitted `steps` take the released path unchanged.
- src/mutator/mutator.ts: with a non-empty `steps`, the released creation edit and each statement run inside one `snapshot()`; after the released `rejectChangedReferences` of the creation, `selectDynamicView(id)` and, for each `i` in order, the private writer the single-statement operation uses (`insertAuthoredStatement` of T003: the `addViewStep` path for a step, the `addViewChain` path for a chain, the `addViewFlow` path for a flow) at the default boundary `[view.steps.length]` of the current state, with field `steps[i]`, re-selecting the view after each write; any error → `restore(snapshot)` and rethrow.
- src/mutations-file.ts: `AddViewMutation.steps?: ViewAuthoredStatement[]`; `MUTATION_FIELDS.addView.steps = json`; `validateMutation` `case 'addView'`: after the released checks, the same `steps` checks through `formChecks('addView', …)`.
- src/operations/run-operation.ts: pass `steps` in the `addView` fields; the result and lines stay released (`null`, `add-view` text unchanged).
- tests/types/view-create-contract.ts: `addView({ id, type: 'dynamic', steps: [step, chain, flow] })` compiles; `steps` on `{ id: null, type: 'element' }` is a `@ts-expect-error`.
- Gate (class): `npm run build` and `npm run lint` green (compiling `tests/types/view-create-contract.ts`: `steps` accepted on a named dynamic view with a step, a chain and a flow, rejected on an unnamed view), and:
  - for a step, a chain, a flow and a mix, with and without `autoLayout`, `title`, `variant`, the result equals byte for byte `addView` without `steps` followed by `addViewStep` / `addViewChain` / `addViewFlow` appends;
  - `steps: []` equals omission; `steps` on an element or deployment view (`[]` included) and a non-array on `steps`;
  - rejections named `steps[i]…` down to `steps[1].parts[0].statements[2].segments[1].kind`; a late hop of the last statement rejected after valid earlier statements leaves every file unchanged (SC-004), and the same mutation inside a batch writes nothing in both output modes;
  - a `navigateTo` naming the new view's own id resolves to it;
  - the CLI `--steps` and `apply` `steps` write the same text and reject on `--steps.…` / `mutations[i].steps…`;
  - SC-001, every channel asserting the written DSL and its result: the SDK named `addView` with `steps` returns nothing; `apply` prints its released summary; the standalone `add-view --steps` prints the released `add-view` text and, with `--json`, `{"operation":"addView","result":null}`;
  - INV-1: a standalone `add-view --steps` rejected on a late statement after loading writes no file and prints no success line, in place and with `--output`;
  - INV-6 / INV-8: text outside the new view is kept byte for byte and every existing reference keeps its target; the created endpoints, kinds and `navigateTo` resolve as the single-statement writers write them; a statement failing the authored checks is rejected on `steps[i]…` and every file stays unchanged. Activation of a stationary invalid handler is unreachable here: the new view has no written steps before `steps`, every statement is appended at the root, and the released `renderBody` rejects an empty primary;
  - check order: defective `includes` and defective `steps` together are rejected on `includes[i]`; an unknown `file` with defective `steps` on the released file-choice field;
  - INV-7: `addView` without `steps` (and `steps: []`) keeps its released checks, their order, its result and output text.

#### Тесты
- строка 35 матрицы: US-7, D-5, SC-001 (SDK), SC-003 (ОСТ-3-9): `addView({ id, type: 'dynamic', steps })` для шага, цепочки, потока и их смеси, с `autoLayout` и без, с `title` и `variant` — паритет: файлы байт в байт равны `addView` без `steps` и последовательным `addViewStep` / `addViewChain` с размещением по умолчанию и `addViewFlow` с явной границей `path: [число корневых операторов вида на момент вызова]` (SDK требует `path`); независимое наблюдение: ожидаемый текст нового вида, написанный в тесте (операторы в порядке `steps` внутри тела, после заголовка и перед завершающим `autoLayout`), и перечитанный вид с ожидаемым деревом; вызов возвращает `undefined`. Краснеет, если операторы пишутся вторым путём размещения, порядок расходится с `steps` или общий дефект размещения ставит операторы не на место в обоих путях. Образец `tests/mutator/views-add.test.ts` (`placement (row 48)`); не даёт: тела нового вида · unit · `tests/mutator/views-add-steps.test.ts` · new · волна
- строка 36 матрицы: US-7, INV-7, SC-002: `steps: []` для динамического вида равно его отсутствию (те же файлы; перечитать вид: динамический вид без операторов, как без `steps`); `steps` у вида `element` и `deployment` (включая `[]`) → `steps`; не массив → `steps`; дефект формы любого оператора → `steps[i]…` до записи вида; `steps` проверяются последними из выпущенных проверок создания, перед записью: двойной дефект «дефектные `steps` + неразрешённый элемент в `includes`» → поле выпущенной проверки `includes`, «дефектные `steps` + дефектный `folder`» → `folder`, файлы без изменений. Краснеет, если `[]` пишет иначе, чем без `steps`, `steps` у элементного вида принимается, `steps` проверяются раньше выпущенных полей создания или форма операторов проверяется после записи вида. Образец `tests/mutator/views-add.test.ts` (`existing addView rejections on the new paths (row 55)`); не даёт: поля `steps` · unit · `tests/mutator/views-add-steps.test.ts` · new · волна
- строка 37 матрицы: US-7, INV-1, SC-004 (SDK), INV-2, INV-8: отказ на позднем хопе последнего оператора после допустимых ранних (`steps[2].segments[1].kind`) и глубокий путь `steps[1].parts[0].statements[2].segments[1].kind` оставляют все загруженные файлы и `listViews` без изменений (нового вида нет); успешный вариант: `navigateTo` на id создаваемого вида связывается LikeC4 с ним (роль `navigate-to` с целью `{ view }` и файл объявления из `parsedViews`), прочие ссылки сохраняют физические цели по эталону строки 9; перечитать вид: дерево. Краснеет, если вид или ранние операторы остаются после отказа или поле теряет префикс `steps[i]`. Образец `tests/mutator/view-flow-write.test.ts` (`rejects` — `serialize` до и после); не даёт: отката созданного вида · unit · `tests/mutator/views-add-steps.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-66/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No second placement path: the statements are written only by the single-statement writers.
- The released `addView` checks, their order, its result and output text stay as released.
- Guides are T007.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Chain and authored-statement types, shape checks», `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart»
- блокирует: `T007` «Chain and addView steps guides, coverage matrix rows, CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-chain-writes»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-chain-writes` «Chain and initial-flow authoring» · задача 4 из 6

#### Источники
- requirements: docs/plan/lc4m-66/spec.md (US-7, US-8, INV-1, INV-2, INV-6, INV-7, INV-8, INV-9, SC-001, SC-002, SC-004)
- plan: docs/plan/lc4m-66/plan.md#T006
- residuals: ОСТ-2-6 · MAJOR · лимит владельца · этап 2, круг 3 · late rejection of `apply` and SDK `addView` in both output modes (INV-1, SC-002, SC-004) → носитель: критика плана; ОСТ-3-7 · MAJOR · лимит владельца · этап 3, круг 1 · SC-001 per channel for `addView.steps`, INV-1 standalone in both output modes → носитель: критика тест-плана
- broader context, open as needed: plan.md «Key design decisions» (`addView` with `steps`, the order of the `steps` check)

ждёт: `T001` «Chain and authored-statement types, shape checks», `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart»
блокирует: `T007` «Chain and addView steps guides, coverage matrix rows, CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-chain-writes»

### 5. `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-chain-writes» · task · P2 · метки: tests

#### Контекст
Тесты файла `tests/cli/cli-operation-commands.test.ts` (репозиторий likec4-mutator): строки 17, 18, 19, 20, 27, 28, 33, 34, 38, 39 матрицы docs/plan/lc4m-66/tests.md.

#### Сделать
- строка 17 матрицы: SC-001, SC-003, US-8 (ОСТ-2-5, ОСТ-3-7): случай `add-view-chain` в `CASES` (восстанавливает `TC-051 the case table covers exactly the legacy generated commands`) — `apply` и команда пишут одинаковые файлы, равные ожидаемому DSL; `apply` печатает только сводку; текст команды — `addViewChain: done`; `--json` — `{"operation":"addViewChain","result":{"changedFiles":[…]}}`, равный результату SDK с теми же аргументами; перечитать вид из файлов каждого канала: дерево равно ожидаемому; `add-view-chain --help` перечисляет `--chain` и `--path`. Краснеет, если команды нет в `--help`, строка вывода не в camelCase, JSON расходится с SDK или записанный вид читается иначе. Образец — `FLOW_CASES` (`add-view-flow`); не даёт: перечитывания дерева · unit · `tests/cli/cli-operation-commands.test.ts` · fix · волна
- строка 18 матрицы: SC-001, SC-003 (расширенные входы, ОСТ-3-7): случаи `add-view-flow` с цепочкой в `statements` и `add-view-flow-part` с цепочкой — одинаковый DSL в SDK, `apply` и команде; `addViewFlow: done` / `addViewFlowPart: done`; `--json` равен SDK; перечитать вид из файлов каждого канала: дерево равно ожидаемому. Краснеет, если декодирование `apply` отвергает цепочку в потоке или каналы пишут разный текст. Образец — `FLOW_CASES`; не даёт: перечитывания дерева · unit · `tests/cli/cli-operation-commands.test.ts` · new · волна
- строка 19 матрицы: INV-1, SC-002, SC-004, US-8 (ОСТ-2-4, ОСТ-2-6, ОСТ-2-7, ОСТ-3-7, ОСТ-3-9): отказы `add-view-chain` в `FLOW_REJECTIONS` (восстанавливает `every legacy generated command has a rejection case`) — после загрузки (неразрешённый конец позднего хопа): SDK `chain.segments[1].target`, пакет после успешного первого изменения `mutations[1].chain.segments[1].target` в `--in-place` и в `--output`, команда `--chain.segments[1].target` на месте и с `--json --output` — ничего не записано, stdout пуст, каталог `--output` без изменений; двойной дефект «неизвестный вид + `{ segments: [] }`»: SDK `id`, пакет `mutations[i].chain.segments`, команда `--chain.segments`; до загрузки — дефекты формы цепочки `add-view-chain` и вложенные ошибки формы и ключа цепочки обоих расширенных входов (`mutations[1].flow.parts[0].statements[1].segments[0].source`, `mutations[1].flow.parts[0].statements[1].segments[1].<key>`, `mutations[1].part.statements[0].segments[0].source`, `mutations[1].part.statements[0].segments[1].<key>`) в `reports a later malformed flow operation before loading source…`: сообщается дефект формы второго изменения, хотя первое изменение отвергается в рантайме на `mutations[0].id`, и тот же отказ при несуществующем каталоге источника; те же дефекты флагами `add-view-flow --flow …` / `add-view-flow-part --part …` с несуществующим `--dir` → `--flow.parts[0].statements[1].segments[0].source`, `--part.statements[0].segments[1].<key>` и т. д. Краснеет, если пакет записывает первое изменение, команда печатает строку успеха, каналы расходятся после декодирования или вложенный дефект формы `flow` / `part` находится только после загрузки. Образец — `FLOW_REJECTIONS`, `reports a later malformed flow operation before loading source…`; не даёт: разных полей SDK и пакета для одного входа (нужен `libraryField`) · unit · `tests/cli/cli-operation-commands.test.ts` · fix · волна
- строка 20 матрицы: INV-1, SC-002, SC-004, US-8 (ОСТ-3-7, вложенный отказ библиотеки у расширенных входов): после загрузки неразрешённый конец позднего хопа цепочки во вложенной ветке — `addViewFlow`: SDK `flow.parts[0].statements[0].segments[1].target`, пакет `mutations[1].flow.parts[0].statements[0].segments[1].target`, команда `--flow.parts[0].statements[0].segments[1].target`; `addViewFlowPart`: SDK `part.statements[0].segments[1].target`, пакет `mutations[1].part.…`, команда `--part.…`; в пакете первое изменение валидно; оба режима `apply` и оба вызова команды — ничего не записано, stdout пуст, каталог `--output` без изменений, деталь отказа та же, что у SDK. Краснеет, если пакет или команда теряют префикс вложенного пути или публикуют первое изменение. Образец — `FLOW_REJECTIONS` (`exactFailure`); не даёт: вложенного отказа после загрузки · unit · `tests/cli/cli-operation-commands.test.ts` · new · волна
- строка 27 матрицы: SC-001, SC-003, US-8 (ОСТ-2-5, ОСТ-3-7): случай `add-view-chain-segment` в `CASES` (восстанавливает TC-051) — одинаковые файлы `apply` и команды, равные ожидаемому DSL; текст `addViewChainSegment: done`; `--json` равен SDK; перечитать вид из файлов каждого канала: дерево равно ожидаемому; `--help` перечисляет `--address`, `--at`, `--segment`. Краснеет, если команды нет или вывод расходится. Образец — `FLOW_CASES` (`update-view-step`); не даёт: перечитывания дерева · unit · `tests/cli/cli-operation-commands.test.ts` · fix · волна
- строка 28 матрицы: INV-1, SC-002, US-8 (ОСТ-2-4): отказы `add-view-chain-segment` в `FLOW_REJECTIONS` — после загрузки: промах адреса (SDK `path`, пакет `address.path`, команда `--address.path`), пример INV-3 строки 22 на том же входе (`a -> b -> c -> b -> a`, `at = 1`, сегмент с целью `x`: SDK `at`, пакет `mutations[1].at`, команда `--at`), авторский отказ нового хопа (`segment.target`) — в обоих режимах пакета и обоих вызовах команды ничего не записано и stdout пуст; до загрузки — ключ `segment` в адресе (`address.segment`), нечисловой `at` — в `reports a later malformed flow operation before loading source…` после отвергаемого в рантайме первого изменения и при несуществующем каталоге источника. Краснеет, если пакет кладёт поле адреса не под `address.`, пишет файлы или находит дефект формы только после загрузки. Образец — `FLOW_REJECTIONS` (`update-view-step`); не даёт: — · unit · `tests/cli/cli-operation-commands.test.ts` · fix · волна
- строка 33 матрицы: SC-001, SC-003, US-8 (ОСТ-2-5, ОСТ-3-7): случай `remove-view-chain-segment` в `CASES` (восстанавливает TC-051) — одинаковые файлы, равные ожидаемому DSL; текст `removeViewChainSegment: done`; `--json` равен SDK; перечитать вид из файлов каждого канала: дерево равно ожидаемому; `--help` перечисляет `--address`. Краснеет, если команды нет или вывод расходится. Образец — `FLOW_CASES` (`remove-view-step`); не даёт: перечитывания дерева · unit · `tests/cli/cli-operation-commands.test.ts` · fix · волна
- строка 34 матрицы: INV-1, SC-002, US-8 (ОСТ-2-4): отказы `remove-view-chain-segment` в `FLOW_REJECTIONS` — после загрузки пример INV-3 (`a -> b -> a`, хоп 0): SDK `segment`, пакет `mutations[1].address.segment` в обоих режимах, команда `--address.segment` в обоих вызовах — ничего не записано, stdout пуст; одиночный шаг: SDK `path`, пакет `address.path`; до загрузки — отсутствующий `segment` (`address.segment`) после отвергаемого в рантайме первого изменения и при несуществующем каталоге источника. Краснеет, если пакет называет голый `segment`, пишет файлы или находит дефект формы только после загрузки. Образец — `FLOW_REJECTIONS` (`remove-view-step`); не даёт: — · unit · `tests/cli/cli-operation-commands.test.ts` · fix · волна
- строка 38 матрицы: SC-001, SC-003, US-8 (ОСТ-2-6, ОСТ-3-7): случай `add-view --steps` в `CASES` — `apply` с `steps` и команда пишут одинаковый DSL, равный SDK; текст — выпущенный `addView: done`; `--json` — `{"operation":"addView","result":null}`; перечитать вид из файлов каждого канала: дерево равно ожидаемому. Краснеет, если `--steps` не декодируется как JSON или результат перестаёт быть `null`. Образец — случаи `add-view` в `CASES`; не даёт: — · unit · `tests/cli/cli-operation-commands.test.ts` · new · волна
- строка 39 матрицы: INV-1, SC-002, SC-004, US-7, US-8 (ОСТ-2-6): отказ `addView` на позднем операторе после загрузки — SDK `steps[2].segments[1].kind`, пакет после успешного первого изменения `mutations[1].steps[2].segments[1].kind` в `--in-place` и `--output`, команда `--steps[2].segments[1].kind` на месте и с `--json --output` — ничего не записано, stdout пуст; до загрузки — не массив и `steps` у элементного вида → `mutations[i].steps` после отвергаемого в рантайме первого изменения и при несуществующем каталоге источника. Краснеет, если пакет или команда оставляют созданный вид, печатают успех или находят дефект формы только после загрузки. Образец — `FLOW_REJECTIONS`; не даёт: операции без `id: 'flow'` (нужна своя `Rejection` с `direct`) · unit · `tests/cli/cli-operation-commands.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T004` «addViewChainSegment», `T005` «removeViewChainSegment», `T006` «addView with steps»
- блокирует: `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-part-move»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-chain-writes` «Chain and initial-flow authoring» · задача 5 из 6

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-66/spec.md
- план: docs/plan/lc4m-66/plan.md
- тест-план: docs/plan/lc4m-66/tests.md
- разбор строк: docs/plan/lc4m-66/tests-rationale.md

ждёт: `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T004` «addViewChainSegment», `T005` «removeViewChainSegment», `T006` «addView with steps»
блокирует: `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-part-move»

### 6. `T007` «Chain and addView steps guides, coverage matrix rows, CHANGELOG» · chore · P3

#### Контекст
User documentation of the chain writes and `addView.steps`, the coverage matrix rows they change, and their CHANGELOG entries. Closes the guide, changelog and matrix part of US-8 for US-1…US-4 and US-7, and SC-005 for these rows.

- Every new operation and the new `addView` field write the same text in the SDK, in `apply` (`mutations.json`) and in the standalone CLI, and reject with the same detail on the same field, rendered by the transport (`mutations[i].<field>` in a batch, `--<flag>.<rest>` in the standalone command, as the released commands render it).
- The standalone commands are named by the operation in kebab-case (`add-view-chain`, `add-view-chain-segment`, `remove-view-chain-segment`, `move-view-flow-part`) and take each object, list or number input as the JSON value of its flag (`--chain`, `--path`, `--address`, `--at`, `--segment`, `--from`, `--to`; `add-view --steps`), as the released flow and step commands do.
- Results per channel:
  - SDK: `{ changedFiles }` for the chain writes; `{ changedFiles, implicitFlowRemovals? }` for the move, `implicitFlowRemovals` present only when cleanup removed something, each entry with its pre-edit path; a move that changes nothing returns `{ changedFiles: [] }`. The named `addView` with `steps` keeps returning nothing.
  - Standalone `--json`: `{"operation": <op>, "result": <the SDK value>}`; the named `add-view` keeps `"result": null`.
  - Operation lines: the chain writes give none, as `addViewStep` and `addViewFlow`; the move gives the cleanup lines `removeViewFlowPart` gives for its `implicitFlowRemovals`, and none for a no-op or a move without cleanup.
  - `apply` prints the operation lines of each mutation, then its released summary.
  - Standalone text prints the operation lines, or `<op>: done` when there are none (chain writes, a move without cleanup, a no-op); a move with cleanup prints only its cleanup lines, as `remove-view-flow-part` does. `add-view` keeps its released text.

- Error fields. The SDK names the parts of an address alone, as the released step writers do; the batch puts them under the address field of the operation, and the standalone command under its flag:

| Defect | SDK field | `apply` field (after `mutations[i].`) |
|---|---|---|
| view selector: the new operations take the same `id` selector as the released flow writes and reject it with the same fields (an unknown, unnamed or non-dynamic view on `id`) | `id` | `id` |
| malformed chain or statement | `chain` (not an object), `chain.<key>` (unknown field, as US-2 and the released input checks name it), `chain.segments` (not an array, fewer than two), `chain.segments[i]`, `chain.segments[i].<field>`; inside flows and `addView` the statement path | same |
| malformed boundary | `path`, `path[k]` | same |
| chain or hop address | the field `updateViewStep` reports for the same defect: `address` (not an object), `path` (missing, empty or malformed path, a path to no statement), `segment`, `text` (stale guard), and `path` for a statement that is not a chain | the same under `address.` |
| part address in a move | the field `removeViewFlowPart` reports for the same defect, with `from` in place of `address` (`from`, `path`, `text`), and `from` for an address that selects no branch or handler | the same under `from.` |
| destination of a move | `to`, `to[k]` | same |
| boundary `at`; inserted segment | `at`; `segment`, `segment.<field>` | same |
| a new hop failing authored checks | `chain.segments[i].<field>` / `segment.<field>` | same |
| a created chain that does not contribute or activates invalid content (INV-9) | `chain` (or the statement's field inside flows and `addView`) | same |
| a rebound hop failing authored checks, INV-3, INV-9 | `at` (insertion), `segment` (removal) | `at`, `address.segment` |
| `addView` statements | `steps`, `steps[i]…` | same |

The standalone command renders each field as `--<flag>.<rest>` (`--address.path`, `--from.text`, `--chain.segments`). The channels are equivalent after each one's own pre-load decoding (US-1 shows a double defect).

> - The guides document each new operation with its inputs, effects and rejections; the changelog lists them under the task ids; the coverage matrix rows of Scope describe the new support, and `npm run lint` passes the matrix check.

> - **SC-005** `npm run lint` passes, including the coverage matrix check, and the full unit suite is green on the final commit.

#### Сделать
- docs/guides/dynamic-view-steps.md: sections for `addViewChain`, chains in authored flows, `addViewChainSegment`, `removeViewChainSegment` (inputs, written text, INV-3 rule with the spec's examples, rejections); the «Edit the same flow from the library, JSON or CLI» examples and the «Error fields» table extended with the new rows.
- docs/guides/views.md: `addView` `steps` in «Adding views» (equivalence, atomicity, `steps[i]…` fields).
- docs/guides/cli.md: the three commands and `add-view --steps` in the command table, their JSON flags and their text output, which is the camelCase operation name the CLI prints (`addViewChain: done`, `addViewChainSegment: done`, `removeViewChainSegment: done`; `add-view` keeps its released text), and the `--json` envelope `{"operation": <op>, "result": …}`.
- docs/guides/batch-mutations.md: the three ops and `addView.steps` in the operation table with their fields.
- docs/guides/write-behavior.md: the rejection rows of the new ops.
- docs/likec4-coverage.md: rows `StepSeries` (chains created, hop inserted and removed; the sentence "There is no chain-creation operation" removed), `SubflowStep` (chain statements in authored bodies) and `DynamicView` (`addView` with `steps`), ratings updated where the support changes; grammar hashes untouched.
- CHANGELOG.md: `[Unreleased]` → `### Added` entries for the chain writes (lc4m-15.70) and `addView` with `steps` (lc4m-15.80), each with the ids of the closed subtasks that implemented it, linking the guide sections.
- Gate (class): every new op and field documented on the three surfaces with its SDK name, `apply` op and CLI command, each rejection field and the output; `npm run lint` passes the matrix check; `npm run build` green.

#### Acceptance
- сборка зелёная + смоук (беглая самопроверка).
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No source change.
- The part move and its rows are T009.
- No version bump and no release section: the entries stay under `[Unreleased]`.

#### Зависимости
- ждёт (закрываются раньше): `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T004` «addViewChainSegment», `T005` «removeViewChainSegment», `T006` «addView with steps»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-chain-writes` «Chain and initial-flow authoring» · задача 6 из 6

#### Источники
- requirements: docs/plan/lc4m-66/spec.md (US-8, Scope, SC-005)
- plan: docs/plan/lc4m-66/plan.md#T007
- residuals: ОСТ-2-5 · MAJOR · лимит владельца · этап 2, круг 3 · text output lines of the new operations in `apply` and the standalone command (US-8) → носитель: критика плана; ОСТ-2-7 · MAJOR · лимит владельца · этап 2, круг 3 · правка последнего круга без критики: US-2, US-4, US-8, INV-1, INV-6, INV-8, INV-10, Integration points, SC-001, SC-002, SC-004, SC-007, SC-008 → носитель: критика плана; ОСТ-3-7 · MAJOR · лимит владельца · этап 3, круг 1 · the guides print the camelCase `<op>: done` the CLI prints → носитель: критика тест-плана
- broader context, open as needed: plan.md «Public contract»

ждёт: `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T004` «addViewChainSegment», `T005` «removeViewChainSegment», `T006` «addView with steps»
блокирует: —

## Группа `G-part-move` «Moving branches and handlers» · поток likec4-mutator

Обоснование: One mechanism: the part move on the released transfer and cleanup machinery, then its guides and matrix rows. Depends on the foundation only through T001 (checkFlowAddress with a field parameter).

### 1. `T008` «moveViewFlowPart» · feature · P2

#### Контекст
The part move `moveViewFlowPart` for alternative branches and `catch` / `finally` handlers, in the SDK, `apply` and the CLI. Closes US-5 and US-6 with their US-8 rows, INV-4, INV-5, INV-6, INV-8 (through the reference pairing of the carried part) and INV-9 for moves, and SC-001 / SC-002 / SC-003 / SC-007 for this write.

The caller addresses one branch (`if`, `when` or `else`) of an alternative (`{ path, text? }`, `text` being the part's exact keyword-to-brace text as read) and gives a destination `to`: a branch boundary of any alternative of the same view — the alternative's address followed by an index from `0` to its number of branches. Both addresses are read before the edit.

**Acceptance.**
- The branch reads back at the destination with its keyword, title, body and the comments attached to it, under the preservation rules of INV-6; the source and destination alternatives keep every other branch and their comments. Moving to either boundary adjacent to the branch in its own alternative changes nothing and reports no changed file.
- A destination inside the moved branch (an alternative nested in it), a destination that is not a branch boundary (a statement boundary, a try, a step), and a source that is not a branch of an alternative (a misplaced loose branch, which the released `moveViewStep` repairs; a try part; a statement) are rejected on `to` or `from` respectively.
- INV-4, INV-5 and INV-9 hold: for example moving a contributing branch into an empty alternative that is the primary of `try { alt { } } catch { missing -> d }` activates the handler, which is rejected on `to`; the same move with a valid handler succeeds. An alternative left with no written branch is removed and reported in `implicitFlowRemovals` with the cleanup rules of the released removals, which may remove an emptied parent in turn; a source alternative that would keep written branches but lose its contribution is rejected on `from`.

The caller addresses a `catch` or `finally` part (`{ path, text? }`) and gives as `to` the address of another `try` of the same view that has no handler of that keyword. The handler is placed by the grammar's order: a `catch` before an existing `finally`, a `finally` last.

**Acceptance.**
- The handler reads back in the destination `try` with its keyword, title, body and attached comments; the source `try` keeps its primary and its other handler.
- A destination that already has a handler of that keyword, a destination that is not a `try` (a branch boundary, a statement, a part), the handler's own `try`, a destination inside the moved handler (a `try` nested in it), and a source that is not a handler (a primary, a branch, a statement) are rejected on `to` or `from` respectively.
- Tests cover a move in both directions between two tries, with and without the other handler present in source and destination, and with a destination primary that does not contribute.
- INV-4, INV-5 and INV-9 hold. A handler whose content contributed and whose destination `try` would not let it contribute (a destination primary that does not contribute) is rejected on `to`.

- **INV-4 · Presence through a move.** A moved part's steps and hops that contributed before contribute after; otherwise the write is rejected on `to`. Activated content, moved or stationary, follows INV-9. (US-5, US-6)
- **INV-5 · Source after a move.** A source container that keeps written content must keep its contribution; otherwise the write is rejected on `from`. A container left without content follows the released cleanup and is reported in `implicitFlowRemovals` with pre-edit paths. (US-5, US-6)

- **INV-6 · Preservation.** Text outside the edited statement, part or hop is kept byte for byte, comments included, with exactly these exceptions: comments inside a container removed by cleanup go with it unless the moved part owns them; a part moved next to a neighbour that shared its line is separated from it by a line break (Edge cases). A moved part keeps its own text and owned comments byte for byte apart from the leading indentation of its lines at the new depth; text literals inside it, multi-line ones included, keep every byte; neighbours keep their own text. (US-1, US-2, US-3, US-4, US-5, US-6, US-7)

- **INV-9 · Activated content.** Every written step and hop that is activated content after a write — moved or not, the stationary handlers of a `try` whose primary starts to contribute included — is checked as authored content (INV-2) and must contribute; otherwise the write is rejected on the operation's field (`chain` or the statement's field for creation, `at` or `segment` for hop writes, `to` for moves). (US-1, US-2, US-3, US-4, US-5, US-6, US-7)

- A move of a branch into an alternative nested inside a sibling branch of the same alternative: legal; into the moved branch itself: rejected (US-5).
- A move whose destination is inside a part that the move itself removes by cleanup: rejected on `to` (the destination would not survive).
- Comment ownership in a move follows the released step transfer: the part's text runs from its keyword to its closing brace, plus the comment lines directly above it with no blank line between and a line comment after its closing brace on the same line; all of these move with it, also when the part's container is removed by cleanup: ownership by the moved part takes precedence over cleanup. Comments inside a removed container that are not owned by the moved part go with the container, as in the released cleanup; comments owned by remaining parts stay with them. The tests distinguish these three kinds in one scenario (moving the only branch of an alternative out of it). A part that shares a line with its neighbour (`} finally {`) is moved onto its own line; the neighbour keeps its text. When the destination `try` writes `} finally {` on one line, the moved `catch` is placed on its own line between the primary's closing brace and `finally`, its trailing line comment stays after its own closing brace, and `finally` starts a new line with its own text; both handlers read back with their own text and comments. Multi-line text literals inside the part keep their content byte for byte; only the leading indentation of the part's own lines changes.
- A part or destination recovered by the parser without its full source range (an unclosed `alt` or `try`): a source without a full range is rejected on `from`, a destination without an insertion boundary on `to`, before any edit; nothing changes. A syntax error in another file follows the released rule.
- Comments inside a chain statement: a comment inside the removed hop's text is removed with it; every other comment of the chain stays in place.

- Error fields. The SDK names the parts of an address alone, as the released step writers do; the batch puts them under the address field of the operation, and the standalone command under its flag:

| Defect | SDK field | `apply` field (after `mutations[i].`) |
|---|---|---|
| view selector: the new operations take the same `id` selector as the released flow writes and reject it with the same fields (an unknown, unnamed or non-dynamic view on `id`) | `id` | `id` |
| malformed chain or statement | `chain` (not an object), `chain.<key>` (unknown field, as US-2 and the released input checks name it), `chain.segments` (not an array, fewer than two), `chain.segments[i]`, `chain.segments[i].<field>`; inside flows and `addView` the statement path | same |
| malformed boundary | `path`, `path[k]` | same |
| chain or hop address | the field `updateViewStep` reports for the same defect: `address` (not an object), `path` (missing, empty or malformed path, a path to no statement), `segment`, `text` (stale guard), and `path` for a statement that is not a chain | the same under `address.` |
| part address in a move | the field `removeViewFlowPart` reports for the same defect, with `from` in place of `address` (`from`, `path`, `text`), and `from` for an address that selects no branch or handler | the same under `from.` |
| destination of a move | `to`, `to[k]` | same |
| boundary `at`; inserted segment | `at`; `segment`, `segment.<field>` | same |
| a new hop failing authored checks | `chain.segments[i].<field>` / `segment.<field>` | same |
| a created chain that does not contribute or activates invalid content (INV-9) | `chain` (or the statement's field inside flows and `addView`) | same |
| a rebound hop failing authored checks, INV-3, INV-9 | `at` (insertion), `segment` (removal) | `at`, `address.segment` |
| `addView` statements | `steps`, `steps[i]…` | same |

The standalone command renders each field as `--<flag>.<rest>` (`--address.path`, `--from.text`, `--chain.segments`). The channels are equivalent after each one's own pre-load decoding (US-1 shows a double defect).

#### Сделать
- src/query/types.ts: `export type ViewFlowPartMoveResult = ViewFlowRemovalResult;` with a doc comment (the move's result: `changedFiles`, `implicitFlowRemovals` only when cleanup removed something); src/index.ts: export it next to `ViewFlowRemovalResult`.
- The address form uses `checkFlowAddress(value, 'from')`, whose field parameter T001 introduces (this task waits for T001).
- src/mutator/step-ops.ts: generalise `stepTransfer` into a range-based transfer `sourceTransfer(doc, offset, end, indentNode)` (the released `stepTransfer` calls it and keeps its output); `partTransfer(doc, part)`:
  - own range: from `attachedStepStart(fullText, part.span.offset)` when the part starts its line (the comment lines directly above it, no blank line between), else from `part.span.offset`; to `part.span.end` plus a `//` comment on the same line;
  - removal when the part occupies whole lines: `buildRemovalEdit` as `stepTransfer`;
  - removal of an inline part (it shares a line with a neighbour or with the alternative's braces): the own range plus only the horizontal whitespace adjacent to it on one side, chosen so the remaining neighbours stay separated by exactly the whitespace that separated one of them from the part (one space in `} catch { … } finally {`, none before a closing `}` that follows a newline); nothing outside the own range that is not whitespace is cut, so a `/* … */` between parts stays in place. The first inline branch (`alt { when … { … } else { … } }`) has no previous part: its own range and the whitespace after it are cut, and the text after the `{` of the alternative is kept.
- src/mutator/flow-ops.ts: `movedPartInsertionEdits(doc, parent, anchor, render, otherEdits)`. The anchor is taken in the original tree, before any edit: for a branch, the first part of the destination alternative at or after the requested index that is not the moved part (the next kept part), or the end of the alternative's body when there is none; for a `catch`, the destination's `finally` if any, else after its last part; for a `finally`, after the last part. Placement is the released `flowPartInsertionEdits` placement relative to that anchor's original offsets, plus the own-line rule: when non-blank text other than a line comment follows the previous part's `}` on its line (or precedes the anchor's keyword on its line), the part goes on its own line at the parent's indent and the following text starts a new line at that indent. The cut, the cleanup cuts and the insertion are all computed on the original text and applied together (`inserts.apply(otherEdits)` as the released placement). A source part without a recovered `span` → `from`, a destination without an insertion boundary → `to`, both before any edit.
- The result path of the moved part is computed separately from the anchor: the destination's path after cleanup (`pathAfterFlowRemoval`) plus the number of kept parts before the anchor (`keptBefore`). It is used only for the post-write checks.
- The paths of the remaining statements for the stationary activation check (INV-9) follow `moveViewStep` (`src/mutator/mutator.ts`, its `validateActivatedViewSteps` callback): an entry with an ancestor in `plan.removed` is skipped (`planFlowRemoval` puts the moved part itself into `removed`, so its own content is checked through the pairing, not here); any other entry maps to `pathIncludingInsertion(pathAfterFlowRemoval(view, entry, plan.removed), resultPath)`. Limit of the pattern: `pathIncludingInsertion` shifts statement paths around an inserted statement; for a moved part the inserted index is a part index under the destination's path, so the shift applies to the parts of the destination that follow the anchor (their part index + 1) and to the statements under them, not to statements of the destination's parent. The stationary handlers of the source and destination tries are addressed through this mapping.
- src/mutator/mutator.ts (`pairTransferredSteps`, `CarriedStep`): each carried item carries its original range and the candidate's range of the same class. For a part both are the part `span` (the original `part.span`, and `candidate.span` of the part `stepPartAt` finds at the result path), never the part node's CST (a handler's node starts at its `try`, `src/query/view-index.ts`); for a statement both are the statement node's CST, as released. The released callers keep their behaviour.
- src/mutator/mutator.ts: `moveViewFlowPart(id, from, to)` with JSDoc, in this order (SDK field in brackets):
  1. `selectDynamicView(id)` [`id`]; `requireEditable(file, 'id')`;
  2. the address forms, as `removeViewFlowPart` reports them with `from` in place of `address`: `checkFlowAddress(from, 'from')` [`from`, `from.<key>`, `from.path`, `from.path[k]`, `from.text`]; `checkFlowPath(to, 'to')` [`to`, `to[k]`];
  3. the source by `stepPartAt(view, from, 'from')`; every resolution miss after the form check — a path to a statement, an index past the end, a wrong parent, a try primary, a loose branch — is rethrown on `from` with its message; the stale `text` guard keeps the released `text` field;
  4. a branch: `to` resolved as a branch boundary (`stepBoundary(view, to, 'to', 'written', 'to')` of kind `branches`); every resolution miss — a statement boundary, a try, a step, inside the moved branch — on `to`; `isOwnBoundary` in the same alternative → `{ changedFiles: [] }`;
  5. a handler: `to` must resolve to a `try` statement; a path to no statement, to a statement that is not a `try`, its own `try`, a `try` inside the moved handler, a `try` with a handler of that keyword → `to`;
  6. `planFlowRemoval(view, new Set([part]), resolver, 'from', { parent: destination, entry: part })` [`from`: INV-5]; a destination that the plan removes, or inside a removed node [`to`];
  7. edits: `partTransfer` removal or the outer cleanup cuts (`outerFlowRemovals`, `flowRemoval`), and `movedPartInsertionEdits` at the original anchor;
  8. `writeViewEdits(file, edits, new Set(), 'to', undefined, callback)`: `pairTransferredSteps` with `branch: true` and field `to` (INV-4 through `validateStepTransfer`), then `validateActivatedViewSteps(view, resolver, 'to', …)` with the path mapping above (INV-9).
  Result: `{ changedFiles: [file], ...(ledger.length > 0 && { implicitFlowRemovals: ledger }) }` (`ViewFlowPartMoveResult`).
- src/mutations-file.ts: `MoveViewFlowPartMutation { op; id; from: ViewFlowAddress; to: number[] }`; `MUTATION_FIELDS` `{ id: reqView, from: reqJson, to: reqJson }`; `validateMutation`: `formChecks(op, path, () => checkFlowAddress(m.from, 'from'))`, `pathAt(m, 'to', path, true)`; `mutationFieldPath`: `path`, `text` → `from.<field>` for this op. A semantic miss is `from` / `to` in all three transports (`mutations[i].from`, `--from`).
- src/operations/run-operation.ts: `done(result, implicitFlowRemovalLines(op, result.implicitFlowRemovals))`: cleanup lines only. The standalone text then prints the cleanup lines, or the generic fallback `moveViewFlowPart: done` for a move without cleanup and a no-op.
- tests/types/view-selector-contract.ts: add `'moveViewFlowPart'` to the `SelectingOp` union, so the static contract checks that the SDK method's selector parameter and the mutation's `id` are `ViewSelector` (compiled by `npm run lint`).
- Gate (class): `npm run build` and `npm run lint` green (compiling `tests/types/view-selector-contract.ts` with `'moveViewFlowPart'` in `SelectingOp`), and:
  - a branch moved within its alternative forward and backward across one and several neighbours, to another alternative, into an alternative nested in a sibling branch, into an empty alternative that is a `try` primary (handler activation rejected on `to`, accepted with a valid handler);
  - a handler moved in both directions between two tries, with and without the other handler in source and destination, with a destination primary that does not contribute (rejected on `to` when the handler contributed);
  - inline layouts: the first inline branch of `alt { when … { … } else { … } }`, `} finally {` on one line at the source and at the destination, a `/* … */` between the moved part and a neighbour (kept in place), a trailing `//` of the moved part, multi-line text literals, LF and CRLF: every part reads back with its own text and comments;
  - references (INV-8): endpoints, kinds and `navigateTo` resolved in both handlers of the source and destination tries, with the same reference spelling in the moved part and its neighbours, and in a file shared by several projects (the bound-project pairing): every reference keeps its target and the write is not rejected by the guard;
  - moving the only branch out of an alternative: the alternative removed and reported with its pre-edit path, cascading to an emptied parent, and the three comment kinds of Edge cases in one scenario;
  - no-op moves return `{ changedFiles: [] }`;
  - every `from` / `to` rejection of US-5 / US-6 on its field in the SDK, the resolution misses of step 3 on `from` and of steps 4–5 on `to`, and the same misses after loading in `apply` (`mutations[i].from`, `mutations[i].to`) and the CLI (`--from`, `--to`); the form fields (`from.path[k]`, `from.text`) as released;
  - SC-001, each case asserting the DSL in every channel: with cleanup — SDK `{ changedFiles, implicitFlowRemovals }`, standalone text only the cleanup lines, `--json` `{"operation":"moveViewFlowPart","result":{…}}`, `apply` the cleanup lines before its summary in mutation order; without cleanup — SDK `{ changedFiles: [file] }`, text `moveViewFlowPart: done`, `--json`, `apply` summary; no-op — SDK `{ changedFiles: [] }`, text `moveViewFlowPart: done`, `--json`, `apply` summary;
  - `ViewFlowPartMoveResult` is exported from `src/index.ts` (a consumer type-checks under `npm run lint`);
  - the stationary check addresses handlers after removal and insertion: a move that empties a source alternative before a stationary `try` and inserts before a destination handler checks the right handlers;
  - INV-1: a standalone `move-view-flow-part` rejected after loading writes no file and prints no success line, in place and with `--output`;
  - INV-10: after the move the read reports the part at its new address, `updateViewFlowPart` retitles it and `removeViewFlowPart` removes it with the cleanup and ledger of the same hand-written text (SC-007).

#### Тесты
- строка 40 матрицы: US-5, INV-6, SC-001 (SDK), SC-003 (ОСТ-2-7, ОСТ-3-4, ОСТ-3-9): ветка перемещается внутри своего `alt` вперёд и назад через одного и нескольких соседей (позиция — по якорю исходного дерева), в другой `alt`, в `alt`, вложенный в соседнюю ветку; файл равен ожидаемому тексту; `{ changedFiles: [file] }`; перечитать вид: ветка по новому адресу с ключевым словом, заголовком, телом и комментариями, дерево и вычисленное дерево LikeC4 равны ожидаемым; перемещение на любую из двух соседних границ — `{ changedFiles: [] }`, файлы без изменений. Краснеет, если позиция считается после выреза (сдвиг на одну) или no-op пишет файл. Образец `tests/mutator/view-steps-move-remove.test.ts` (`nested flow transfer and cleanup`); не даёт: переноса части · unit · `tests/mutator/view-flow-part-move.test.ts` · new · волна
- строка 41 матрицы: US-6, SC-003: `catch` и `finally` переносятся в обе стороны между двумя `try`, с другим обработчиком и без него в источнике и в назначении; `catch` встаёт перед существующим `finally`, `finally` — последним; источник сохраняет первичный блок и другой обработчик; назначение с невкладывающим первичным блоком — вкладывавший обработчик → `to`, невкладывавший переносится; перечитать вид: дерево обоих `try` равно ожидаемому. Краснеет, если нарушен порядок `try → catch → finally` или обработчик молча теряет вклад. Образец `tests/mutator/view-flow-write.test.ts` (`inserts %s in the try’s handler order`); не даёт: переноса обработчика · unit · `tests/mutator/view-flow-part-move.test.ts` · new · волна
- строка 42 матрицы: INV-4, INV-5, INV-9, US-5: ветка с вкладом в пустой `alt` — первичный блок `try { alt { } } catch { missing -> d }` → `to` (активация стационарного обработчика), с допустимым обработчиком — принимается, обработчик появляется в вычисленном виде (перечитать вид: дерево `try` с перенесённой веткой в `alt` первичного блока и активным `catch`); `alt`, сохраняющий написанные ветки, но теряющий вклад → `from`; `alt` без веток удаляется и сообщается в `implicitFlowRemovals` путём до правки, опустевший родитель — тоже (перечитать вид: дерево); назначение внутри части, удаляемой очисткой → `to`. Краснеет, если очистка не выполняется, журнал даёт пути после правки или активация не проверяется. Образец `tests/mutator/view-steps-move-remove.test.ts` (`removes an entire nested chain and reports each emptied wrapper in original paths`); не даёт: части как переносимого предмета · unit · `tests/mutator/view-flow-part-move.test.ts` · new · волна
- строка 43 матрицы: INV-4, INV-9, US-5, US-6 (перемещаемое содержимое): ветка, чей единственный вклад — цепочка, переносится в `alt` под неактивным предком (в `catch` пустого `try`) → `to`, файлы без изменений; ветка и обработчик, содержащие цепочку и не вкладывавшие (под пустым `try`), переносятся туда, где становятся активными, тремя раздельными случаями: (а) цепочка с неразрешённым концом (`a -> missing -> c`) → `to`; (б) цепочка, которая в активном контексте вкладывает (тест утверждает это разбором и вычисленным видом того же текста на корне чернового вида), но с написанным полем позднего хопа, которое авторская проверка отвергает, а LikeC4 разбирает (как в контролях строк 24 и 31), → `to`; (в) допустимая цепочка — перенос принимается, цепочка появляется в вычисленном виде (перечитать вид: дерево с перенесённой частью по новому адресу и цепочкой в ней). Краснеет, если перенос проверяет вклад только у шагов, а не у цепочек, активацию только у стационарного содержимого, или у активируемого хопа проверяются только концы. Образец `tests/mutator/view-steps-add.test.ts` (`rejects filling an empty primary when it would activate %s`); не даёт: перемещаемого активированного содержимого · unit · `tests/mutator/view-flow-part-move.test.ts` · new · волна
- строка 44 матрицы: INV-6, Edge cases (ОСТ-3-4): единственная ветка уходит из `alt` — три вида комментариев в одном сценарии (собственные — с частью, несобственные внутри удаляемого контейнера — с ним, принадлежащие оставшимся частям — на месте); первая встроенная ветка `alt { when … { … } else { … } }`; `} finally {` на одной строке в источнике и в назначении (перенесённый `catch` на своей строке, его хвостовой `//` после своей `}`, `finally` с новой строки со своим текстом); `/* … */` между частями остаётся на месте; многострочный литерал сохраняет байты, меняется только ведущий отступ строк части; LF и CRLF; перечитать вид: каждая часть со своим текстом и комментариями, дерево равно ожидаемому. Краснеет, если вырез захватывает чужой текст, хвостовой `//` закомментирует `finally` или литерал переиндентирован. Образец `tests/mutator/view-steps-move-remove.test.ts` (`recovery and preservation in flow transfers`); не даёт: встроенной раскладки частей · unit · `tests/mutator/view-flow-part-move.test.ts` · new · волна
- строка 45 матрицы: INV-8 (ОСТ-3-3): концы, `navigateTo` и виды связей — физическая цель каждого вхождения по эталону строки 9 (`linkedCatalogueReferences` с `declarationLocations`, `parsedViews`, `linkedKindReferences` при единственном объявлении; ожидаемое смещение после переноса тест выписывает сам) — в обоих обработчиках исходного и целевого `try` и в соседних частях, ссылки с другим написанием на соседних позициях (сопоставление по индексу или по CST узла обработчика, начинающемуся с `try`, даёт ложный отказ — запись должна пройти) и с тем же написанием, в файле, который редактирует один проект и читает второй, — каждая ссылка после переноса стоит на ожидаемой позиции и сохраняет физическую цель в каждом проекте; перечитать вид: дерево. Краснеет, если ссылки части сопоставляются не по `span` части с обеих сторон (ложный отказ) или перенос перепривязывает ссылку хотя бы в одном проекте. Образец `tests/mutator/view-steps-move-remove.test.ts` (`transfers a chain to finally and carries the whole try to a branch without changing bindings`); не даёт: обработчика как переносимой единицы · unit · `tests/mutator/view-flow-part-move.test.ts` · new · волна
- строка 46 матрицы: US-5, US-6, US-8, SC-002, Constraints, Edge cases (ОСТ-3-6, ОСТ-2-4): отказы SDK — формы `from` (`from`, `from.<key>`, `from.path`, `from.path[k]`, устаревший `text`) и `to` (`to`, `to[k]`); промахи источника → `from`: путь на оператор, индекс за концом, первичный блок `try`, отбившаяся ветка, часть без полного диапазона (незакрытый `alt`); промахи назначения → `to`: граница операторов, `try` для ветки, шаг, внутри перемещаемой ветки, не-`try` для обработчика, свой `try`, `try` внутри перемещаемого обработчика, `try` с таким обработчиком, назначение без границы вставки (незакрытый `try`); `id`; вид в файле только для чтения → `id` сразу после выбора (как `moveViewStep`); файлы без изменений; синтаксическая ошибка только в другом файле — запись проходит (перечитать вид: дерево). Краснеет, если промах разрешения уходит на `path` или `address` вместо `from` / `to`, проверка назначения пропущена или файл только для чтения записан. Образец `tests/mutator/view-flow-write.test.ts` (поля `removeViewFlowPart`); не даёт: полей `from` / `to` · unit · `tests/mutator/view-flow-part-move.test.ts` · new · волна
- строка 47 матрицы: SC-007, INV-10 (перенесённая часть): после `moveViewFlowPart` чтение даёт часть по новому адресу, `updateViewFlowPart` меняет её заголовок, `removeViewFlowPart` удаляет её с тем же текстом, очисткой и журналом, что на том же тексте, написанном вручную (файлы и перечитанное дерево). Краснеет, если перенесённая часть отличается от ручной. Образец `tests/mutator/view-flow-write.test.ts` (`explicit and implicit flow removal`); не даёт: перенесённой части · unit · `tests/mutator/view-flow-part-move.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-66/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not change `checkFlowAddress` itself: its field parameter is T001's.
- No reordering of a try's own parts, no primary move, no keyword change, no move between views (Scope).
- Do not compute the insertion position from an index counted after the cut, and do not pair a part's references through its node's CST.
- The released `moveViewStep`, `removeViewFlowPart` and `addViewFlowPart` keep their behaviour and fields; only extracted helpers change shape.
- Guides are T009.

#### Зависимости
- ждёт (закрываются раньше): `T001` «Chain and authored-statement types, shape checks»
- блокирует: `T009` «Part move guides, coverage matrix rows, CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-part-move», `test:likec4-mutator:tests/cli/cli-view-address.test.ts@G-part-move` «Тесты: tests/cli/cli-view-address.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/generated-view-writes.test.ts@G-part-move` «Тесты: tests/mutator/generated-view-writes.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/view-address.test.ts@G-part-move` «Тесты: tests/mutator/view-address.test.ts · волна G-part-move»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-part-move` «Moving branches and handlers» · задача 1 из 6

#### Источники
- requirements: docs/plan/lc4m-66/spec.md (US-5, US-6, US-8, INV-1, INV-4, INV-5, INV-6, INV-8, INV-9, INV-10, Edge cases, SC-001, SC-002, SC-003, SC-007)
- plan: docs/plan/lc4m-66/plan.md#T008
- residuals: ОСТ-2-4 · MAJOR · лимит владельца · этап 2, круг 3 · error field table: selector, whole array, path defects, INV-9 on creation, channel equivalence after decoding (US-8) → носитель: критика плана; ОСТ-2-5 · MAJOR · лимит владельца · этап 2, круг 3 · text output lines of the new operations in `apply` and the standalone command (US-8) → носитель: критика плана; ОСТ-3-3 · MAJOR · лимит владельца · этап 3, круг 1 · reference pairing by part span on both sides → носитель: критика тест-плана; ОСТ-3-4 · MAJOR · лимит владельца · этап 3, круг 1 · insertion anchor in the original tree, cut limited to own range and separator → носитель: критика тест-плана; ОСТ-3-6 · MAJOR · лимит владельца · этап 3, круг 1 · resolution misses on `from` / `to` in every transport → носитель: критика тест-плана; ОСТ-3-7 · MAJOR · лимит владельца · этап 3, круг 1 · camelCase `<op>: done`, SC-001 per channel, INV-1 standalone → носитель: критика тест-плана
- broader context, open as needed: plan.md «Key design decisions» (part move, own-line rule); `src/mutator/view-address.ts` · `stepPartAt`; `src/mutator/flow-ops.ts` · `flowPartInsertionEdits`

ждёт: `T001` «Chain and authored-statement types, shape checks»
блокирует: `T009` «Part move guides, coverage matrix rows, CHANGELOG», `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-part-move», `test:likec4-mutator:tests/cli/cli-view-address.test.ts@G-part-move` «Тесты: tests/cli/cli-view-address.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/generated-view-writes.test.ts@G-part-move` «Тесты: tests/mutator/generated-view-writes.test.ts · волна G-part-move», `test:likec4-mutator:tests/mutator/view-address.test.ts@G-part-move` «Тесты: tests/mutator/view-address.test.ts · волна G-part-move»

### 2. `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-part-move» · task · P2 · метки: tests

#### Контекст
Тесты файла `tests/cli/cli-operation-commands.test.ts` (репозиторий likec4-mutator): строки 48, 49, 50 матрицы docs/plan/lc4m-66/tests.md.

#### Сделать
- строка 48 матрицы: SC-001, SC-003, US-8 (ОСТ-2-5, ОСТ-2-7, ОСТ-3-7): случаи `move-view-flow-part` в `CASES` (восстанавливают TC-051) — без очистки: один случай переноса ветки, где DSL `apply`, команды и SDK равны одному ожидаемому тексту, SDK и `--json` — `{ changedFiles: [file] }`, текст `moveViewFlowPart: done`, перечитанный из файлов каждого канала вид — одно ожидаемое дерево; с очисткой: SDK `{ changedFiles, implicitFlowRemovals }` с путями до правки, `apply` печатает строки очистки перед сводкой, текст команды — только строки очистки, `--json` равен SDK, перечитанное дерево равно ожидаемому; пакет из двух перемещений с очисткой печатает строки в порядке изменений; `--help` перечисляет `--from`, `--to`. Краснеет, если каналы одного случая расходятся, строки очистки не те, что у `remove-view-flow-part`, или порядок строк пакета нарушен. Образец — `FLOW_CASES` (`move-view-step` с `output`); не даёт: перечитывания дерева · unit · `tests/cli/cli-operation-commands.test.ts` · fix · волна
- строка 49 матрицы: SC-001 (no-op, ОСТ-3-7): перемещение на соседнюю границу — SDK `{ changedFiles: [] }`, `apply` печатает только сводку и не меняет файлы, текст команды `moveViewFlowPart: done`, `--json` `{"operation":"moveViewFlowPart","result":{"changedFiles":[]}}`. Краснеет, если no-op пишет файл, печатает строку очистки или результат не пуст. Образец `keeps omitted titles in both retitle commands and their batch mutations` (`CASES` требует изменения файлов); не даёт: — · unit · `tests/cli/cli-operation-commands.test.ts` · new · волна
- строка 50 матрицы: INV-1, SC-002, US-8 (ОСТ-3-6, ОСТ-2-4): отказы `move-view-flow-part` в `FLOW_REJECTIONS` (восстанавливают покрытие `REJECTIONS`) — после загрузки промах источника (SDK `from`, пакет `mutations[1].from`, команда `--from`) и назначения (`to`, `--to`), устаревший `text` (SDK `text`, пакет `from.text`, команда `--from.text`) — в обоих режимах ничего не записано, stdout пуст; до загрузки — `from.path[1]`, `to[1]` после отвергаемого в рантайме первого изменения и при несуществующем каталоге источника. Краснеет, если промах разрешения в пакете или команде уходит на другое поле, файлы записаны или дефект формы находится только после загрузки. Образец — `FLOW_REJECTIONS` (`move-view-step`); не даёт: — · unit · `tests/cli/cli-operation-commands.test.ts` · fix · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-chain-writes», `T008` «moveViewFlowPart»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-part-move` «Moving branches and handlers» · задача 2 из 6

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-66/spec.md
- план: docs/plan/lc4m-66/plan.md
- тест-план: docs/plan/lc4m-66/tests.md
- разбор строк: docs/plan/lc4m-66/tests-rationale.md

ждёт: `test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes` «Тесты: tests/cli/cli-operation-commands.test.ts · волна G-chain-writes», `T008` «moveViewFlowPart»
блокирует: —

### 3. `test:likec4-mutator:tests/cli/cli-view-address.test.ts@G-part-move` «Тесты: tests/cli/cli-view-address.test.ts · волна G-part-move» · task · P2 · метки: tests

#### Контекст
Тесты файла `tests/cli/cli-view-address.test.ts` (репозиторий likec4-mutator): строки 53 матрицы docs/plan/lc4m-66/tests.md.

#### Сделать
- строка 53 матрицы: US-8 (селектор через команды и `apply`): четыре новые команды в `STEP_WRITES` — адрес вида флагами `--file`/`--occurrence` и `id` пакета отвергаются как не динамический вид одинаково. Краснеет, если сгенерированная команда не принимает флаги селектора или пакет и команда расходятся. Образец — сам файл · unit · `tests/cli/cli-view-address.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T004` «addViewChainSegment», `T005` «removeViewChainSegment», `T008` «moveViewFlowPart»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-part-move` «Moving branches and handlers» · задача 3 из 6

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-66/spec.md
- план: docs/plan/lc4m-66/plan.md
- тест-план: docs/plan/lc4m-66/tests.md
- разбор строк: docs/plan/lc4m-66/tests-rationale.md

ждёт: `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T004` «addViewChainSegment», `T005` «removeViewChainSegment», `T008` «moveViewFlowPart»
блокирует: —

### 4. `test:likec4-mutator:tests/mutator/generated-view-writes.test.ts@G-part-move` «Тесты: tests/mutator/generated-view-writes.test.ts · волна G-part-move» · task · P2 · метки: tests

#### Контекст
Тесты файла `tests/mutator/generated-view-writes.test.ts` (репозиторий likec4-mutator): строки 52 матрицы docs/plan/lc4m-66/tests.md.

#### Сделать
- строка 52 матрицы: US-8 (селектор `id`): четыре новые операции в списке `writes()` — запись по id только сгенерированного вида отвергается с `generated-view`, файлы без изменений. Краснеет, если новая операция пишет в сгенерированный вид или отвергает иначе. Образец — сам файл · unit · `tests/mutator/generated-view-writes.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T004` «addViewChainSegment», `T005` «removeViewChainSegment», `T008` «moveViewFlowPart»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-part-move` «Moving branches and handlers» · задача 4 из 6

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-66/spec.md
- план: docs/plan/lc4m-66/plan.md
- тест-план: docs/plan/lc4m-66/tests.md
- разбор строк: docs/plan/lc4m-66/tests-rationale.md

ждёт: `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T004` «addViewChainSegment», `T005` «removeViewChainSegment», `T008` «moveViewFlowPart»
блокирует: —

### 5. `test:likec4-mutator:tests/mutator/view-address.test.ts@G-part-move` «Тесты: tests/mutator/view-address.test.ts · волна G-part-move» · task · P2 · метки: tests

#### Контекст
Тесты файла `tests/mutator/view-address.test.ts` (репозиторий likec4-mutator): строки 51 матрицы docs/plan/lc4m-66/tests.md.

#### Сделать
- строка 51 матрицы: US-8 (селектор `id` новых операций): четыре новые операции в таблицах `INVALID_ARGUMENTS` (неверный селектор отвергается на `id` / `id.<part>` раньше своих аргументов) и `STEP_WRITES` (адрес неименованного элементного вида отвергается как не динамический). Краснеет, если операция выбирает вид в обход `selectDynamicView` или проверяет аргументы до селектора. Образец — сам файл; не даёт: — · unit · `tests/mutator/view-address.test.ts` · new · волна

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- строки матрицы других владельцев и чужие тестовые файлы не менять, кроме минимальной правки сборки по Acceptance.

#### Зависимости
- ждёт (закрываются раньше): `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T004` «addViewChainSegment», `T005` «removeViewChainSegment», `T008` «moveViewFlowPart»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-part-move` «Moving branches and handlers» · задача 5 из 6

#### Прогон
- волна

#### Источники
- требования: docs/plan/lc4m-66/spec.md
- план: docs/plan/lc4m-66/plan.md
- тест-план: docs/plan/lc4m-66/tests.md
- разбор строк: docs/plan/lc4m-66/tests-rationale.md

ждёт: `T003` «addViewChain and chains inside addViewFlow / addViewFlowPart», `T004` «addViewChainSegment», `T005` «removeViewChainSegment», `T008` «moveViewFlowPart»
блокирует: —

### 6. `T009` «Part move guides, coverage matrix rows, CHANGELOG» · chore · P3

#### Контекст
User documentation of `moveViewFlowPart`, the coverage matrix rows of branches and try parts, and its CHANGELOG entry. Closes the guide, changelog and matrix part of US-8 for US-5 and US-6, and SC-005 for these rows; the last task before the final runs of SC-005 and SC-006.

- Every new operation and the new `addView` field write the same text in the SDK, in `apply` (`mutations.json`) and in the standalone CLI, and reject with the same detail on the same field, rendered by the transport (`mutations[i].<field>` in a batch, `--<flag>.<rest>` in the standalone command, as the released commands render it).
- The standalone commands are named by the operation in kebab-case (`add-view-chain`, `add-view-chain-segment`, `remove-view-chain-segment`, `move-view-flow-part`) and take each object, list or number input as the JSON value of its flag (`--chain`, `--path`, `--address`, `--at`, `--segment`, `--from`, `--to`; `add-view --steps`), as the released flow and step commands do.
- Results per channel:
  - SDK: `{ changedFiles }` for the chain writes; `{ changedFiles, implicitFlowRemovals? }` for the move, `implicitFlowRemovals` present only when cleanup removed something, each entry with its pre-edit path; a move that changes nothing returns `{ changedFiles: [] }`. The named `addView` with `steps` keeps returning nothing.
  - Standalone `--json`: `{"operation": <op>, "result": <the SDK value>}`; the named `add-view` keeps `"result": null`.
  - Operation lines: the chain writes give none, as `addViewStep` and `addViewFlow`; the move gives the cleanup lines `removeViewFlowPart` gives for its `implicitFlowRemovals`, and none for a no-op or a move without cleanup.
  - `apply` prints the operation lines of each mutation, then its released summary.
  - Standalone text prints the operation lines, or `<op>: done` when there are none (chain writes, a move without cleanup, a no-op); a move with cleanup prints only its cleanup lines, as `remove-view-flow-part` does. `add-view` keeps its released text.

> - The guides document each new operation with its inputs, effects and rejections; the changelog lists them under the task ids; the coverage matrix rows of Scope describe the new support, and `npm run lint` passes the matrix check.

> - **SC-005** `npm run lint` passes, including the coverage matrix check, and the full unit suite is green on the final commit.
> - **SC-006** The final mutation run on the product diff is analysed by TEST_GUIDELINES part II: every survivor that shows a real test gap is closed by a test; equivalent or not-worth-a-test survivors are accepted in the Progon register with an individual reason; unmeasured mutants are reported with their count and cause.

#### Сделать
- docs/guides/dynamic-view-steps.md: a section for `moveViewFlowPart` (branches and handlers, destinations, comment ownership and the own-line rule, cleanup and `implicitFlowRemovals`, no-op, rejections) and its rows in «Error fields» and in the three-surface examples.
- docs/guides/cli.md: `move-view-flow-part` with `--from`, `--to` and its output: the cleanup lines of `removeViewFlowPart` when cleanup removed something, else `moveViewFlowPart: done` (a move without cleanup and a no-op), and the `--json` envelope `{"operation":"moveViewFlowPart","result":…}`.
- docs/guides/batch-mutations.md: the `moveViewFlowPart` op and its fields.
- docs/guides/write-behavior.md: its rejection row.
- docs/likec4-coverage.md: rows `SubflowStep` › `when` / `if` / `else`, `AltSteps`, `TryBlock`, `CatchBlock`, `FinallyBlock` describe the move; ratings updated where the support changes; grammar hashes untouched.
- CHANGELOG.md: `[Unreleased]` → `### Added` entry for the part move (lc4m-15.71) with the ids of the closed subtasks that implemented it, linking the guide section.
- Gate (class): the move documented on the three surfaces with each rejection field and its output; `npm run lint` passes the matrix check; `npm run build` green.

#### Acceptance
- сборка зелёная + смоук (беглая самопроверка).
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No source change; no version bump.
- Do not run the final unit or mutation runs here (SC-005, SC-006): they run after this task on the whole diff, command from the `## Тестирование` section of `AGENTS.md`.

#### Зависимости
- ждёт (закрываются раньше): `T008` «moveViewFlowPart»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-part-move` «Moving branches and handlers» · задача 6 из 6

#### Источники
- requirements: docs/plan/lc4m-66/spec.md (US-5, US-6, US-8, Scope, SC-005, SC-006)
- plan: docs/plan/lc4m-66/plan.md#T009
- residuals: ОСТ-3-7 · MAJOR · лимит владельца · этап 3, круг 1 · the guides print the camelCase `<op>: done` the CLI prints; SC-005 and SC-006 belong to the final check of the whole batch → носитель: критика тест-плана
- broader context, open as needed: plan.md «Delivery strategy»

ждёт: `T008` «moveViewFlowPart»
блокирует: —
