# Независимая критика спецификации authored extend · lc4m-57 · раунд 2

Проверены `docs/plan/lc4m-57/spec.md` на коммите `5025848`, дельта от `d1e24f9`, must-fix 1, 2, 3, 4 и 6 из первого ревью, пять исходных задач и утверждённый рекап lc4m-57. Поведение сверено с кодом базовой версии 0.18.0 и LikeC4 1.60.0. Новые операции ещё не реализованы; по условию задания тесты не запускались.

Область проверки ограничена изменёнными нормами и их отражением во всех US, INV, таблице SDK/CLI/batch, SC и FOR-PLAN. Утверждённые живые ordinal, локальный patch, exact-block removal, shared consent и implicit-source/explicit-endpoint placement не пересматривались.

## Находки

### 1. MINOR · Полнота · [FOR-PLAN] Не задан приоритет полей `file` и `source` при повреждённом выбранном relationship-файле · следствие правки `docs/plan/lc4m-57/critics/spec-r1-codex.md#6`

**Место** — INV-1, INV-4, абзац диагностик после таблицы SDK/CLI/batch, SC-004 и SC-006.

**Источник** — INV-1 требует: «A write requires a syntactically sound selected file». Таблица назначает «`file` or `extend.file` for a … syntactically damaged … selected file». Одновременно INV-4 требует: «A parse or resolution problem that prevents establishing that set rejects on `source` even with `shared: true`». SC-006 требует «compatible results and actionable failures» на SDK, standalone CLI и batch. Сейчас CLI выводит флаг из поля ошибки (`src/cli/encoding.ts:282-311`), а batch — путь из того же поля (`src/cli/program.ts:120-126`).

**Почему** — пусть выбранный `extend app.api -> app.db 'x'` находится в файле с синтаксической ошибкой, а полный shared match set поэтому не доказуем. При patch или removal одновременно выполняются обе нормы: повреждён именно selected file (`file`), и не установлен affected set (`source`). Разные порядки проверок дадут SDK-поле `file` либо `source`, а CLI и batch соответственно разные публичные пути отказа даже при одинаковом `shared`. Запись в обоих вариантах правильно запрещена; неопределён только обещанный контракт диагностики.

**Предложение** — в плане закрепить приоритет: после выбора файла его собственная синтаксическая повреждённость всегда относится к `file`/`extend.file`; отказ INV-4 на `source` применяется к невозможности доказать match set после успешной проверки selected site, включая проблемы в других участвующих файлах. Проверить одинаковое поле на трёх поверхностях с `shared` в обоих состояниях. Это уточнение механизма диагностики, не продуктовая развилка.

Других находок в заданной дельте нет. Эта находка не отменяет защиту записи и не требует изменения выбранного продукта, поэтому не является must-fix спеки.

## Проверка прежних must-fix

### Must-fix 1 — закрыт

US-2 теперь прямо запрещает существующий FQN и изменение прежней привязки; US-6 распространяет INV-5 на node и instance. INV-5 требует сохранять физические declaration bindings для add, move и removal во всех источниках выбранного проекта и затронутых потребителях, назначает захват имени и защищённое unrecovered occurrence на `name`, разрешает прежнюю политику для ранее unresolved reference. SC-002 и SC-005 содержат отказы до публикации с неизменными источниками.

Это опирается на действующие механизмы, а не на новый вид проверки: три добавления уже делают snapshot и откат (`src/mutator/mutator.ts:1108-1132`, `:4201-4233`, `:4461-4491`); каталог хранит source occurrence и physical binding (`src/query/reference-catalogue.ts:149-153`, `:243-250`); staged project verification проходит выбранный проект и потребителей (`src/mutator/mutator.ts:5280-5299`); conservative new-name policy уже существует (`src/mutator/mutator.ts:5808-5827`). Исходный сценарий перенаправления `other -> app.api` подтверждён фикстурой `tests/mutator/add-element-references.test.ts:62-84`; deployment name capture — `tests/mutator/global-references.test.ts:541-550`.

### Must-fix 2 — закрыт

US-6 теперь сохраняет established body/endpoint validation и явно отклоняет равные или ancestor-related deployment IDs на `target`, включая разные logical descendants одного instance. Таблица сохраняет `source.id`/`target.id` и `source.element`/`target.element`; SC-005 требует hierarchy violation rejection до публикации.

Это в точности соответствует текущей проверке `isSameHierarchy` до генерации и записи (`src/mutator/mutator.ts:4697-4716`) и документированному правилу, что element parts не смягчают запрет (`docs/guides/deployment-writes.md:203-208`). Положительный случай двух независимых ветвей остаётся в рамках явных endpoints.

### Must-fix 3 — закрыт

US-3 различает owner FQN, обычный lexical target (включая dotted text) и точный `@project.fqn`; локальное shadowing признано допустимым результатом lexical resolution, а ambiguous/invisible/physically unstable target отклоняется. US-6 помещает `id` в фактический body scope, определяет `element` через выбранный instance и требует сохранить declaration bindings обоих полных endpoints. INV-5 и SC-003/SC-005 закрепляют это как условие записи, а не только как сравнение строки.

Текущие resolver’ы поддерживают выбранный контракт: `ExtendElement` входит в lexical chain (`src/query/workspace-index.ts:680-702`), exact imported spelling имеет отдельный путь (`src/query/workspace-index.ts:728-765`), deployment `ExtendDeploymentBody` добавляет owner scope (`src/query/deployment-resolver.ts:374-389`), а endpoint validation уже проверяет полный instance-plus-element результат (`src/mutator/deployment-ops.ts:325-375`). Импортная видимость и shadowing уже различены в `tests/mutator/project-imported-relationships.test.ts:133-200`.

### Must-fix 4 — закрыт

US-2 требует один authored source declaration во всех direct и extended bodies до move. No-op разрешён только после ownership, editability и source-site validation; таблица назначает ambiguous move source на `fqn`; SC-002 отдельно требует отказа для duplicate sources. Это закрывает и смену родителя, и перенос между телами с прежним FQN, и однофайловый no-op.

Требование необходимо именно для нового пути: прежний `moveElement` выбирает первый файл и document map entry (`src/mutator/mutator.ts:1532-1535`), а построение map перезаписывает повторный FQN (`src/query/fqn.ts:67-72`). Спека не распространяет новое требование на legacy-вызов без `extend`, сохраняя заявленную совместимость.

### Must-fix 6 — закрыт по безопасности записи; диагностическое уточнение вынесено в находку 1

INV-1 разрешает recovered occurrences только для reads, но требует syntactically sound selected file и established candidate list для записи. INV-4 запрещает patch/remove при неполном shared match set даже с consent. INV-5 добавляет dependency set к условиям доказуемости и сохраняет допуск unrelated diagnostics. SC-001 и SC-004 требуют field-level rejection для incomplete candidate/match sets и допуск посторонней диагностики.

Граница соответствует реальному индексу: logical/deployment индексы пропускают непрочитанные strict paths (`src/query/workspace-index.ts:321-328`, `src/query/deployment-index.ts:181-194`), а relationship extend list зависит от resolved endpoints (`src/query/workspace-index.ts:437-453`). Поэтому recovered read address нельзя считать сам по себе доказательством editable site. Обратный безусловный отказ на любую diagnostics спека не вводит.

## Сквозная проверка изменённого куста

| Участок | Результат проверки |
| --- | --- |
| US-1 / INV-1 | Named-source address остаётся live ordinal; recovered read и editable write разведены; batch переустанавливает ordinal после предшествующих операций. |
| US-2 / INV-2 / INV-5 / INV-6 | Unique source и destination, same-FQN move, no-op, read-only owner, editable source/reference files, physical bindings и atomic rollback образуют непротиворечивый контракт. |
| US-3 | Implicit source остаётся владельцем выбранного тела; lexical и exact-imported target различимы; hierarchy/kind/direction/title/shared inheritance не ослаблены. |
| US-4 / INV-3 / INV-4 | Local patch не расширяется consent'ом; shared set доказывается до записи; removal по-прежнему ограничен выбранным блоком и отклоняет внешние зависимости и rebind. |
| US-5 | Deployment patch использует тот же local contribution contract; пустые списки и metadata `null` не затрагивают другие вклады. |
| US-6 | Node/instance name stability, unnamed ID по фактически записанному target, body-scope endpoints, exact logical step и hierarchy refusal трассируются в INV-5 и SC-005. |
| SDK/CLI/batch | Новые опции additive; конфликт `extend` и top-level `file` сохранён; legacy effective updates/addExtend/removeDeploymentExtend не переопределены. Остался только вопрос приоритета диагностического поля из находки 1. |
| SC-001—006 | Каждый прежний must-fix имеет наблюдаемый критерий: неполные списки, duplicate source/destination, physical/lexical endpoints, shared/dependency refusal, name capture/hierarchy и трёхповерхностный паритет. |
| FOR-PLAN | Три существующих пункта корректно вынесены из нормативной спеки: match-set transition отдельно от endpoints, фактический deployment body scope, nested path/standalone/batch и disk publication. Находка 1 добавляется туда же. |

Атомарность не обещана шире существующей границы: staged documents публикуются после проверок (`src/mutator/mutator.ts:5240-5268`), batch сначала выполняет все операции в памяти и лишь затем вызывает output (`src/cli/program.ts:109-139`), а файловая публикация остаётся последовательной (`src/cli/files.ts:116-121`). Read-only shared files остаются доступными для reads, но не входят в editable set (`src/workspace/discovery.ts:188-200`).

## Трассировка исходных задач

| Источник | Нормы и критерии | Итог |
| --- | --- | --- |
| lc4m-15.41 | US-2; INV-1/2/5/6; SC-001/002/006 | Add/move в выбранное тело, duplicate/scope stability, unique source, same-FQN и no-op покрыты. |
| lc4m-15.42 | US-3; INV-1/2/5; SC-001/003/006 | Implicit owner, lexical target, exact imported declaration и compatibility покрыты. |
| lc4m-15.43 | US-4; INV-1—5; SC-001/004/006 | Exact physical patch/remove, shared consent, dependencies, match sets и diagnostics покрыты; приоритет одного отказа — FOR-PLAN. |
| lc4m-15.46 | US-5; INV-1—4; SC-001/005/006 | Локальный deployment patch и сохранение остальных вкладов покрыты. |
| lc4m-15.48 | US-6; INV-1/2/5; SC-001/005/006 | Node, named/unnamed instance и explicit relationship placement покрыты вместе с ID/reference policy. |

Открытых продуктовых развилок нет; блок `[USER-DECISION]` не требуется. Все пять прежних must-fix закрыты, новых BLOCKER или MAJOR не найдено.

ВЕРДИКТ READY-FOR-PLANNING
