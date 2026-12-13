# Разбор тест-плана: Structured edits of authored view rules (lc4m-64)

Файл для исполнителей строк матрицы `docs/plan/lc4m-64/tests.md`. Здесь: почему строка существует, какие образцы брать и чего они не дают, какие существующие тесты задевает изменение, эталоны, ответы на дискриминирующий вопрос, карта остатков ОСТ-2 / ОСТ-3 на строки.

Проверено чтением (без запуска тестов): checkout `.`, HEAD `7d1977f`, LikeC4 1.60.0 в `node_modules`. Номера строк исходников — на этом HEAD.

## 1. Уровни и прогон

- Канон уровней — секция `## Тестирование` в `AGENTS.md`: unit включён; integration, e2e, smoke, контракт артефакта не предусмотрены. Все 56 строк — unit. Библиотека и CLI проверяются в процессе: у SDK шов — `LikeC4Mutator.fromFiles` / `LikeC4Workspace.fromFiles` над строками в памяти; у CLI — `buildProgram` над временным каталогом. Ввода-вывода, кроме временного каталога CLI, нет.
- «Когда гоняем» у всех строк — `волна`: прогон короткий, поднятой системы нет. Набор целиком гоняется в конце волны (`progon likec4-mutator unit`), узко — `progon likec4-mutator unit -- <файл>`.
- Mutation (StrykerJS) — Этап 7 по диффу всей работы; в матрицу не заложен.
- Типовой контракт компилируется `tsc -p tests/types` в `npm run lint`. Это замена теста по TEST_GUIDELINES §5 (механизм включён и бежит в обязательном `npm run lint`); строк Vitest нет. Файл `tests/types/view-contract.ts` — в `paths` T001 и T011, каждая задача расширяет его в своём коммите (bodies/T001.md, bodies/T011.md) и сдаёт с зелёным `npm run lint`:
  - T001: новые публичные типы импортируются из `src/index.ts`; у `ViewRulePatch` нет члена `autoLayout`; `ViewRuleUpdatePatch` принимает `AutoLayoutRulePatch`;
  - T011: `updateViewRule` принимает `kind: 'autoLayout'`; `updateViewsBlockStyle` и `updateGlobalRule` — нет (`@ts-expect-error`).
  Рантайм-граница того же контракта (JSON-вход, нетипизированный вызов) — строки 55 и 56.
- `EVERY_METHOD_CLASSIFIED` в `src/cli/read-commands.ts:419–423` — компиляционная проверка: каждый публичный метод `LikeC4Mutator` либо операция `Mutation['op']`, либо read-команда, либо в `NOT_READ`. Поэтому по плану SDK-методы и их транспорт (`Mutation`, `MUTATION_FIELDS`, `validateMutation`, case `runOperation`, CLI-команды из `MUTATION_FIELDS`) сдаются одним коммитом: item-записи — T006, target-записи — T008. T007 и T009 — только гайды и CHANGELOG, кода и строк матрицы у них нет.

## 2. Раскладка файлов и владельцы (как посчитает скрипт)

Владельцы определяются по плану и матрице; ниже — что получилось на `check` / `view` этой матрицы (21 задача: 12 плана + 9 тест-задач).

| Файл | Строки | «Ждёт код» (объединение) | Судьба |
| --- | --- | --- | --- |
| `tests/mutator/view-rule-items.test.ts` | 1–6 | T001, T002, T003, T006 | тест-задача `@G-items` |
| `tests/mutator/view-rule-item-checks.test.ts` | 7–11 | T002, T004, T005, T006 | тест-задача `@G-items` |
| `tests/cli/cli-rule-items.test.ts` | 12–15 | T001, T006 | тест-задача `@G-items` (T001 — фундамент, встроить нельзя) |
| `tests/mutator/view-rule-item-where.test.ts` | 16–22 | T002, T003, T004, T006 | тест-задача `@G-items` |
| `tests/mutator/view-rule-item-with.test.ts` | 23–26 | T002, T005, T006 | тест-задача `@G-items` |
| `tests/mutator/view-rule-item-references.test.ts` | 27–30 | T006 | встроен в T006 |
| `tests/cli/cli-operation-commands.test.ts` | 31; 43 | T006; T008 | тест-задачи `@G-items` (после T006) и `@G-targets` (после T008), цепочка пути |
| `tests/mutator/view-rule-targets.test.ts` | 32–37 | T001, T002, T003, T008 | тест-задача `@G-targets` |
| `tests/mutator/view-rule-target-references.test.ts` | 38 | T008 | встроен в T008 |
| `tests/cli/cli-rule-targets.test.ts` | 39–42 | T001, T008 | тест-задача `@G-targets` (T001 — фундамент, встроить нельзя) |
| `tests/mutator/view-styles-write.test.ts` | 44 | T010 | встроен в T010 (путь уже в `paths` T010) |
| `tests/mutator/view-rules-update.test.ts` | 45 | T010 | встроен в T010 (путь уже в `paths` T010) |
| `tests/mutator/view-rules-group-title.test.ts` | 46–47 | T010 | встроен в T010 |
| `tests/mutator/view-rules-multiline-literals.test.ts` | 48–51 | T010 | встроен в T010 |
| `tests/mutator/view-rules-autolayout.test.ts` | 52–55 | T011 | встроен в T011 |
| `tests/cli/cli-autolayout-patch.test.ts` | 56 | T011 | встроен в T011 |

Почему так.
- Модули фундамента (`part-inputs.ts`, `list-edits.ts`, `where-edits.ts`, `with-edits.ts`, новые функции `write-checks.ts`) — внутренние. До T006/T008 их не зовёт никакой код продукта, поэтому прямой тест модуля был бы доступом ради теста (TEST_GUIDELINES §5, строка «Доступ, открытый только ради теста»). Все строки фундамента проверяют поведение через публичные методы и транспорт T006/T008. В «Ждёт код» стоят и задача фундамента, и задача публичного метода: строка проверяет код обеих. Паритет транспортов (12, 14, 15, 39, 41, 42) проверяет только код T006/T008 и ждёт только их; строки формы входа (13, 40) проверяют и функции `part-inputs.ts` из T001, поэтому ждут T001 тоже — это и не даёт встроить `cli-rule-*.test.ts`.
- `T004`/`T005` — задачи реализации, но их модули тоже внутренние; строки US-3/US-4 идут через `updateViewRuleItem` (T006).
- Файлы INV-7 (27–30, 38) отделены, чтобы они встроились в T006/T008: их предмет — «текст, записанный новой записью, неотличим для выпущенных операций»; это свойство композиции T006/T008, а не планировщиков. Имена, записанные leaf-патчем, — строка 22 в файле `where` (там ждёт T004).
- `tests/helpers/likec4-model.ts` в «Нужно для прогона» (46, 48, 54) — существующий неизменяемый артефакт, поставщик без задачи. Новых помощников и харнессов нет; `tests/overlay.json` не нужен.
- `[TEST]`-задач в плане нет (plan.md, «Key design decisions», последняя строка); колонка «Владелец [TEST]» — `—` у всех строк.

## 3. Существующие тесты, которые задевает изменение

Поиск — по коду (`grep` по `tests/` и `src/`), транзитивно: изменённая функция → её вызывающие в `src` → тестовые файлы этих операций → помощники и фикстуры.

### 3.1. Меняются (строки `fix`)

- **`tests/cli/cli-operation-commands.test.ts:1844–1857`, TC-051** «the case table covers exactly the legacy generated commands». Тест читает `--help`, берёт все сгенерированные команды и требует, чтобы множество `CASES.map(c => c.args[0])` совпадало с ними. CLI-команды генерируются из `MUTATION_FIELDS` (`src/cli/operation-commands.ts`), поэтому T006 (+6 команд, `MUTATION_FIELDS` в том же коммите, что SDK) и T008 (+9 команд) делают TC-051 красным. Строка 31 ждёт T006, строка 43 — T008: красное появляется на коммите этой задачи; задача перечисляет его в причине закрытия с владельцем-тест-задачей. Второй TC-051 (`:3225`, «every legacy generated command has a rejection case») требует, чтобы команды `REJECTIONS` (`:2866`, `interface Rejection` `:2739`) совпадали с командами `CASES`, поэтому новые случаи `CASES` без отказа делают красным его. Починка — случай в `CASES` и отказ в `REJECTIONS` на каждую новую команду; тогда «row 8» (`:1859`, файлы команды = файлы `apply`), «row 9» (`:2605`, строки вывода) и «row 10» (`:2714`, `--json`) автоматически покроют новые команды. Поля случая — `interface Case` (`:880–896`); `output` — строки, которые `apply` печатает для операции (для новых операций без своих строк `runOperation` — отсутствует, команда печатает `<operation>: done`). Строки 31 и 43.
- **`tests/mutator/view-styles-write.test.ts:759–763`** «rejects multiline ordinary notation and a multiline group title»: `expectRejected(mutator, 'rule.title', () => mutator.addViewRule('ev', { kind: 'group', title: 'one\ntwo' }))` противоречит US-6. Заменить это ожидание принятым результатом; `rule.notation` с `{ txt: 'one\ntwo' }` и `rule.title` с `{ md: 'Group' }` оставить. Строка 44. Соседний тест `:765` «Style notation multiline and plain-only group title» не трогает заголовок группы с переводом строки — не меняется.
- **`tests/mutator/view-rules-update.test.ts:471–473`** «group and rank patches with invalid values»: `patch.title` для `{ kind: 'group', title: 'a\nb' }`. Заменить принятым результатом; остальные отказы теста и `:460` (`patch.notation` для `{ txt: 'a\nb' }`) оставить. Строка 45.
- `autoLayout`: тестов, ожидающих отказа `updateViewRule` на `autoLayout`-правиле, нет (поиск `patch.kind`, `is not patched`, `updateView({ autoLayout })` по `tests/`). Отказы `addViewRule` / `addViewsBlockStyle` с `autoLayout` (`tests/cli/cli-apply-views.test.ts:224`, `tests/mutator/views-blocks-write.test.ts:297`, `tests/mutator/view-styles-write.test.ts:625`) остаются верными — строка 55 подтверждает их как контроль. Отдельной `fix`-строки T011 нет.
- Тесты, которые чинили бы «смену» `moveViewRule` (Q12): в `tests/mutator/view-rules-move.test.ts` и в `move-view-rule`-случаях CLI многострочных литералов нет, ожидания не меняются.

### 3.2. Задеваются, но не меняются (регресс набора конца волны)

Каждая из этих групп обязана пройти без правки; красный — дефект задачи, не матрицы.

- `checkViewRule` → `collectRuleFailures` (T002). Вызовы: `src/mutator/write-checks.ts:1086` (`checkRuleSpec` — `addViewRule`, `replaceViewRule`, вложенные правила групп, `addViewsBlockStyle`, глобальные группы), `src/mutator/mutator.ts:3511` (`addView` includes), `:3765` (`convertView`, `unresolved: 'binding'`). Тесты: `tests/mutator/view-rules-write.test.ts`, `view-styles-write.test.ts`, `view-includes.test.ts`, `views-add.test.ts`, `views-add-fields.test.ts`, `views-add-unnamed.test.ts`, `views-convert.test.ts`, `project-view-convert.test.ts`, `globals-add.test.ts`, `globals-rules.test.ts`, `views-blocks-write.test.ts`, `write-value-checks.test.ts`, `generated-view-writes.test.ts`; CLI: `cli-apply-view-includes.test.ts`, `cli-apply-view-styles.test.ts`, `cli-apply-views.test.ts`, `cli-view-convert.test.ts`, `cli-view-create.test.ts`, `cli-apply-global-references.test.ts`.
- `checkRuleTargets` / RS через `targetParentChains` (T002): `write-checks.ts:1090, 1113, 1293, 1324`. Тесты RS: `view-styles-write.test.ts`, `view-rules-update.test.ts`, `globals-rules.test.ts`, `cli-operation-commands.test.ts:3036` («an RS violation»).
- `checkRuleSpec` / `checkRulePatch` (T010 — заголовок, T011 — `PATCH_FIELDS.autoLayout`): кроме строк 44–45 — `tests/cli/cli-program.test.ts:204–238` (формы `rule`/`patch` в `apply`, в том числе «a patch of a kind that has no patch» на `patch.kind`), `cli-apply-views.test.ts`, `globals-rules.test.ts:256–257`.
- `generateRule(…, eol)` и `preserveLineEndings` (T010): вызовы `mutator.ts:4261, 4283, 4442, 4605, 4639`, `global-ops.ts:152–158`. Тесты: `tests/mutator/line-endings.test.ts`, `view-rules-update.test.ts` (помощник `crlf`, `:23`), `globals-add.test.ts`, `views-blocks-write.test.ts`, `bom-source-edits.test.ts`.
- `moveViewRuleEdits` (T010): `tests/mutator/view-rules-move.test.ts` (row 26/27/65, в том числе «a rule with a blank line moves with the line empty» `:140` — `carriedLines` обязан сохранить пустую строку пустой), `tests/mutator/view-address.test.ts:173`, `tests/cli/cli-operation-commands.test.ts:2458` (row 27), `tests/cli/cli-view-address.test.ts`, `tests/mutator/project-placement.test.ts:110` (read-only → `id`, выпущенное поле `moveViewRule` остаётся).
- Экспорт `carriedLines` из `rename-ops.ts` (T010) без смены поведения: `views-move-file.test.ts`, `project-view-move.test.ts`, `move-element.test.ts`, `deployment-node-move.test.ts`, `deployment-instance-move.test.ts`.
- `mutations-file.ts`: новые операции и наборы видов патча по операциям (T006, T008, T011): `cli-program.test.ts`, `cli-apply-views.test.ts`, `cli-apply-validation.test.ts`, `cli-operation-commands.test.ts` (row 11 `:3224`, row 25 `:2470`).
- Чтение не меняется: `tests/query/view-rules-read.test.ts`, `view-styles-read.test.ts`, `views-blocks-read.test.ts`, `globals-read.test.ts`.
- Помощники `tests/helpers/likec4-model.ts`, `tests/helpers/view-writes.ts`, `tests/helpers/deployment-cli.ts` и фикстуры `tests/fixtures/**` изменённые функции не зовут — транзитивных потребителей сверх перечисленного нет.

## 4. Эталоны

- **Литеральный текст** результата пишется руками из входа по правилам спеки (US-1 правило списка, US-3 скобки и коннекторы, US-4 обёртка, US-6 литерал, US-7 порядок грамматики). Не снимать с вывода кода (§6).
- **Чтение** (`getView(id).rules[i].items` / `.targets` / `.title` / `.autoLayout`, `listViewsBlocks()`, `getGlobals()`) — по выпущенной проекции, которую спека объявляет неизменной (`src/query/types.ts:814–870`: `ViewWhereCondition`, `ViewWithProperties`, `ViewPredicateItem`).
- **LikeC4 1.60.0**: `validateLikeC4` / `expectValidViewWrite` (результат валиден, ошибок не прибавилось); `computedViews` результата сравнивается с `computedViews` рукописного ожидаемого файла (строки 1, 32, 54) — независимый оракул смысла; заголовок группы, который показывает LikeC4, — `computedViews(...).groups[].title` (строки 46, 48); `linkedCatalogueReferences` / `linkedKindReferences` — ссылки до и после (27–30, 38, 22).
- **«Как выпущено»** (строки 49, 50 — комментарии вне правила, нормализация `updateView({ folder })`, отказ `moveView` в свой файл): эталон — правило выпущенного кода, сформулированное в спеке и в plan.md («moves the released CST range `[cst.offset, cst.end)`»; `moveViewToBlockEdits` нормализует переводы строк). Ожидаемый текст пишется руками по этому правилу, а не снимается прогоном.

## 5. По строкам: зачем, дискриминирующий вопрос, образцы

Дискриминирующий вопрос задан по строкам, которые проверяют механизм (гейт, порядок, скоуп, сопоставление полей). Ответ — рассуждением по замыслу проверки.

- **1, 32 (контейнеры).** Механизм — выбор контейнера. Нет вовсе — запись падает или пишет не туда (литерал другой). Собран, но не навешен на контейнер (например, `dynamicPredicateGroup` не подключён) — строка таблицы для него красная. Ключуется не тем (глобальная группа проверяется скоупом вида) — расходится `computedViews` / отказ на допустимом элементе. Годна.
- **2, 34 (правило списка).** Механизм — спаны владения. Если взять выпущенный каскадный рез (`listItemEdits`, режет до следующего элемента) — комментарий перед следующим элементом уходит, литерал другой. Граничные пустые позиции и висячая запятая — отдельные строки таблицы. Годна.
- **3 (ОСТ-3-1).** Без сдвига за перевод строки `//`-комментария следующий токен попадает в комментарий: парсер видит меньше правил или ошибку; строка проверяет число правил и парс без ошибок, а не только текст. Годна.
- **4 (адреса).** Гейт `text`: если guard проверяется не на том уровне (например, `item.text` сверяется с текстом правила), отказ придёт не на `address.item.text`. Если индекс считает пустые позиции, `index = число элементов` не будет отказом. Годна.
- **7 (ограничения места).** Нет проверки — отвергаемый элемент записан (строка требует отказ). Проверка собрана, но не навешена на `addGlobalRuleItem` — строки глобальных групп красные. Ключуется не тем скоупом (вид вместо глобального) — элемент со ссылкой на deployment-узел в `predicateGroup` пройдёт. Пары «отказ ↔ принято» ловят и обратный дефект — проверка шире нужного. Годна.
- **8, 9 (скоупы).** Скоуп `local` не фильтрует по диапазону — строка 8 красная (сосед отвергнут из-за авторского элемента). `wrapper` не навешен на смену выражения — строка 9 (`app.db with {…}` → `*`) пропустит запись. `wrapper` срабатывает на `null`-only патч — строка 9 красная на удалении в `exclude`. Годна.
- **10 (два контекста).** Переставить классы (`null` по итоговому, значение по старому) — оба перехода красные. Не перепроверять после смены выражения — строка «без снятия» пропустит. Перепроверять всегда — «патч без смены выражения» отвергнут. Годна.
- **11 (виды по ролям).** Пространство имён листа перепутано — `vm` в `kind`-листе отвергнут или в `element.kind` принят. Годна.
- **12, 39, 56 (паритет).** Сравнение файлов трёх транспортов на одном входе; поломка одного транспорта — расхождение. Разведённые строки «SDK пишет X» и «CLI пишет X» по отдельности зелены и при разной трактовке `before`, поэтому одна строка.
- **13, 40 (формы).** Механизм — общие функции `part-inputs.ts`. Если `validateMutation` декодирует сам (вторая копия) — пути разойдутся минимум на одной строке таблицы (значение внутри распознанной формы → родительское поле). Годна.
- **14, 41 (read-only и порядок).** Нет проверки — запись в общий файл пройдёт. Проверка после адресов — устаревший `text` даст `….text`, а не поле контейнера. Не то поле (`id` вместо `rule`/`address`) — отказ не на том поле. Для блока — `block.index` вне диапазона раньше `block.file` даст `block.index`. Образец `tests/helpers/deployment-cli.ts:21–58` даёт сборку привязанного workspace и прогон трёх транспортов с `--project`; не даёт новых полей. Конфиг: общий файл вне корней проектов читается как read-only во всех (вывод lc4m-59, `src/workspace/discovery.ts`).
- **15, 42 (batch).** Разрешение адресов по началу batch — индекс 0 во второй операции укажет на удалённый элемент. Частичная запись — файл первой операции изменён. Годна.
- **16–22 (`where`).** Образца в проекте нет: выпущенные записи условий не правят узлы. Ближайшее — адресные правки шагов (`tests/mutator/view-steps-update.test.ts`), но там нет коннекторов и скобок. Эталон дерева — `ViewWhereCondition`; байты — литерал. Для строки 18 механизм — письменная цепочка: если брать коннектор из сплющенного списка чтения, `(metadata.a and metadata.b) and metadata.c` без `b` даст `(metadata.a and metadata.c)`-подобный результат или снимет внешний `and` — байты другие. Строка 19 ловит и недостающие скобки (дерево чтения другое), и лишние (байты другие).
- **20 (leaf).** `false` и `'false'` читаются одинаково, поэтому строка обязана проверять токены, а не только чтение.
- **23–26 (`with`).** Образец `tests/mutator/view-rules-update.test.ts` (style-патч правила) даёт слияние стиля по полям, но не обёртку `with`, не поля связи и не `summary`. `tests/mutator/repeated-string-properties.test.ts` даёт «последнее присваивание решает» для элементов модели.
- **27–30, 38 (INV-7).** Механизм — индексы ссылок выпущенных операций. Если новая запись пишет текст, который индекс не видит (например, без CST-узла ссылки после ручной склейки), rename не перепишет имя — литерал другой; remove не отвергнет. Строки проверяют обе стороны (rewrite и reject/cascade).
- **44, 45 (`fix`).** Замена ожидания, а не ослабление: новое ожидание конкретно (литерал и чтение), соседние отказы остаются (SC-008).
- **46–51 (US-6).** Механизм — `preserveLineEndings` и `carriedLines`. Не навешен на одну из правок (например, на `replaceViewRuleEdit`) — CRLF-строка таблицы красная (`\n` литерала станет `\r\n`). Навешен шире — структурные переводы строк в CRLF файле станут `\n`. Строка 51 ловит второе.
- **52–56 (US-7).** 0 и `9007199254740991` — граница чтения; `9007199254740992` — первый отвергаемый. Строка 54 — два наблюдения раздельно (чтение правила и вычисленная раскладка); вычисленная раскладка сравнивается с рукописным файлом, поэтому правила LikeC4 (последнее правило, `0`, `routing` тела) не переписываются в тесте.

## 6. Карта остатков на строки

| Остаток | Строки |
| --- | --- |
| ОСТ-2-1 (BLOCKER, граничные пустые позиции) | 2, 34 |
| ОСТ-2-2 (BLOCKER, смешанные переводы строк при переносах) | 48, 50 |
| ОСТ-2-3 (показанный заголовок группы) | 46 |
| ОСТ-2-4 (перепроверка после смены выражения) | 10 |
| ОСТ-2-5 (коннектор внутренней письменной группы) | 18 |
| ОСТ-2-6 (формы транспорта, `--at`, `before`, `patch.with.style`) | 12, 13, 39, 40 |
| ОСТ-2-7 (чтение правила и вычисленная раскладка) | 54 |
| ОСТ-2-8 (ссылки, виды deployment, иконки, каскад группы, поле read-only) | 14, 27, 29, 38, 41 |
| ОСТ-2-9 (выпущенные ожидания INV-6) | 44, 45; для T011 ожиданий нет (§3.1) |
| ОСТ-2-10 (правки круга 3 спеки без критики) | все строки по US-1…US-7, INV-3, INV-7, Contract, SC-001…SC-008 |
| ОСТ-3-1 (BLOCKER, `//`-граница) | 3, 34 (контрольные формы блока `line-comment-boundary`), 18 (в условиях) |
| ОСТ-3-2 (BLOCKER, три пути переноса) | 48, 50 |
| ОСТ-3-3 (CST-диапазон `moveViewRule`) | 49 |
| ОСТ-3-4 (два контекста патча) | 10 |
| ОСТ-3-5 (скоупы отказов, `null`-only `with`) | 9, 8 |
| ОСТ-3-6 (цепочки `a or b and c`, крайние операнды, комментарии) | 18 |
| ОСТ-3-7 (общая проверка формы) | 13, 40 |
| ОСТ-3-8 (`autoLayout`: чтение и раскладка) | 54 |
| ОСТ-3-9 (read-only поле и порядок) | 14, 41 |
| ОСТ-3-10 (виды по ролям, `renameKind` общего имени, иконки) | 11, 29 |
| ОСТ-3-11 (только `updateViewRule`) | 55, 56; типы — `tests/types` (§1) |
| ОСТ-3-12 (`rank same` по непустым значениям) | 36 |
| ОСТ-3-13 (табуляции; поля read-only) | 47, 14, 41 |
| ОСТ-3-14 (правки круга 1 плана и ремонта спеки) | 48, 50 (байтовая гарантия отдельно от переноса в том же файле), 14, 41 (порядок INV-7 / Errors), 11, 29 (листья видов) |

Критерии успеха: SC-001 → 1–6; SC-002 → 7–11; SC-003 → 16–22; SC-004 → 13, 23–26; SC-005 → 13, 32–43; SC-006 → 6, 37, 44–51; SC-007 → 52–56; SC-008 → 12–15, 27–31, 38–45, 55, 56 (часть про гайды и `npm run lint` — отказ в tests.md).

## 7. Допущения

- Допущение: `with`-патч только из `null` на элементе в `exclude` / deployment-виде принимается и удаляет свойство (plan.md, «Key design decisions»: «a `null`-only `with` patch writes no value»). Строка 9 фиксирует это поведение; если ведущий решит иначе — меняется одна клетка таблицы строки 9.
- Допущение: имя одновременно element kind и relationship kind (строка 10) допустимо в спецификации LikeC4 1.60.0 (разные пространства имён). Если исполнитель увидит, что `validateLikeC4` отвергает такую спецификацию, — взять пару «element kind ↔ deployment node kind» для `kind`-листа element-предиката против relation `kind`-листа.
- Допущение: строки 46 и 48 берут показанный LikeC4 заголовок из `computedViews(...).groups[].title` (помощник `groupTree` в `tests/mutator/view-rules-move.test.ts:55–58` показывает форму). Если `computedViews` не отдаёт заголовок группы в нужной форме — эталон по спеке (US-6, правило `toSingleLine`) литералом.
- Допущение: новые item- и target-операции без собственных строк вывода печатают в `apply` то же, что выпущенные view-записи без строк (`<operation>: done` у команды). Если T006/T008 вводят строки вывода, поле `output` случая `CASES` (строки 31, 43) берёт их.
