# Независимая критика спецификации authored extend · lc4m-57 · раунд 3

Проверена спецификация `docs/plan/lc4m-57/spec.md` на коммите `4581607`, только дельта от `5025848` и связанные с ней US, INV, таблица SDK/CLI/batch, SC и FOR-PLAN. Основания — lc4m-15.41, lc4m-15.42, lc4m-15.43, lc4m-15.46, lc4m-15.48, утверждённый рекап lc4m-57, оба отчёта второго круга и запись полноты lc4m-57.1.1.2.

Утверждённые file/occurrence, локальный patch, exact-block removal, shared consent, implicit-source/explicit-endpoint placement и same-FQN move не пересматривались. Поведение сверено с исходным кодом и существующими фикстурами. Тесты по условию задания не запускались.

## Находки

BLOCKER: 0 · MAJOR: 0 · MINOR: 0. Must-fix нет.

Оба MAJOR второго круга закрыты. Диагностические уточнения проведены через общий контракт и SC-006; физическая идентичность имеет нормативное основание в INV-5 и отдельную проверку в FOR-PLAN. Новых продуктовых развилок нет, блок `[USER-DECISION]` не требуется.

## 1. Перенос сохраняет запрет на новую связь предка и потомка

**Место:** US-2, INV-5, SC-002.

**Источник:** lc4m-15.41 требует «the same duplicate-name and scope stability checks». US-2 теперь прямо говорит: «Reject on `parent` if the new hierarchy would turn an existing relationship or dynamic step into a newly prohibited relationship between an element and an ancestor» (`docs/plan/lc4m-57/spec.md:29`). SC-002 требует отказа с неизменными источниками для relationship и dynamic step (`docs/plan/lc4m-57/spec.md:93`).

**Конкретный контрпример:** при исходных `app.api -> core` перенос `app.api` в выбранный `extend core` сохраняет физические концы, но создаёт запрещённую пару `core.api -> core`. Тот же результат возможен для шага динамического вида. Теперь оба исхода обязаны отклоняться на `parent` до публикации; сохранения endpoint bindings недостаточно для принятия.

**Проверка осуществимости:** существующий путь вызывает отдельную hierarchy-проверку до вычисления и применения правок (`src/mutator/mutator.ts:1581-1588`). Она проходит связи всех документов, включая вложенные и extension bodies, а также сегменты recovered dynamic steps (`src/mutator/mutator.ts:1621-1665`). Существующая фикстура подтверждает отказ именно на `parent` для обоих классов (`tests/mutator/move-element.test.ts:690-707`). Атомарность нового отказа закреплена INV-5, а не только примером.

**Итог:** неполное закрытие `docs/plan/lc4m-57/critics/spec-r2-codex.md#1` устранено. Противоречия с same-FQN move нет: при неизменной иерархии не возникает «newly prohibited» пары, а разрешённый no-op по-прежнему проходит ownership, editability и source-site validation.

## 2. Добавление связи требует доказуемого contribution set

**Место:** US-3, INV-4/5, общий абзац диагностик SDK/CLI/batch, SC-003/006.

**Источник:** lc4m-15.42 требует «its own compatibility and validation contract». US-3 теперь различает доказанное отсутствие совпадений, известные совпадения с обязательным `shared: true` и неопределённый набор с отказом на `source` даже при согласии (`docs/plan/lc4m-57/spec.md:35`). SC-003 требует тех же исходов и неизменных источников при неопределённости (`docs/plan/lc4m-57/spec.md:94`). Для соседних patch/remove INV-4 сохраняет доказательство affected set до решения о consent (`docs/plan/lc4m-57/spec.md:61`).

**Конкретный контрпример:** новая `client -> db 'x'` вставляется в чистый `extend client`, а повреждение заголовка потенциально совпадающего `extend client -> db 'x'` в другом файле мешает установить его endpoints. Пустой результат индекса нельзя считать доказанным отсутствием вкладов: иначе запись без `shared` молча унаследует свойства. По новой норме операция отклоняется на `source` независимо от переданного consent; посторонняя диагностика при доказанном наборе запретом не является.

**Проверка осуществимости:** существующий guard уже требует `shared` и перечисляет найденные блоки (`src/mutator/mutator.ts:2478-2505`), а индекс intentionally включает только relationship extend с двумя разрешёнными endpoints (`src/query/workspace-index.ts:856-880`). Поэтому спецификация правильно не приравнивает пустой lookup к доказанному пустому contribution set. Общий контракт назначает неопределённый match/contribution set на `source` после проверки selected file (`docs/plan/lc4m-57/spec.md:82`), а SC-006 делает различие наблюдаемым на всех трёх поверхностях (`docs/plan/lc4m-57/spec.md:97`).

**Итог:** неполное закрытие `docs/plan/lc4m-57/critics/spec-r2-codex.md#2` устранено. Направления проверок согласованы: при добавлении ищутся существующие блоки, которые начнут применяться к новой связи; при patch/remove — существующие связи, получающие вклад выбранного блока.

## 3. Поля диагностик имеют однозначный приоритет

**Место:** INV-1/4, абзац после таблицы SDK/CLI/batch, SC-001/006, FOR-PLAN.

**Источник:** INV-1 требует syntactically sound selected file, а INV-4 назначает `source` при недоказуемом match set. Новый абзац сначала отдаёт повреждение самого selected file на `file`/`extend.file`, затем неопределённый match/contribution set на `source`, а malformed или устаревший relationship address оставляет на `position`, независимо от `occurrence` (`docs/plan/lc4m-57/spec.md:82`). SC-006 явно требует различать refused file, invalid occurrence, invalid relationship position и indeterminate set (`docs/plan/lc4m-57/spec.md:97`).

**Конкретные контрпримеры:**

- повреждённый selected relationship-файл и одновременно недоказуемый shared set дают отказ на файловое поле, а не разные поля из-за порядка проверок;
- после успешной проверки selected file неопределённость в другом участвующем файле даёт `source`, включая вызов с `shared: true`;
- устаревшая позиция одной из двух одинаковых authored-связей при корректном extension occurrence остаётся ошибкой `position`, а не `source` или `occurrence`.

**Проверка осуществимости:** существующий селектор возвращает `position`, если позиция была задана и не совпала (`src/mutator/relationship-selector.ts:103-129`). Standalone CLI переводит поле ошибки в флаг, batch — в путь внутри `mutations[i]` (`src/cli/encoding.ts:273-311`, `src/cli/program.ts:120-126`), поэтому зафиксированные различия переносятся на обе поверхности без отдельной семантики.

**Итог:** новая диагностическая находка `docs/plan/lc4m-57/critics/spec-r2-kimi.md#1` и находка `docs/plan/lc4m-57/critics/spec-r2-codex.md#3` закрыты как требования спецификации. Практическая nested path normalization и standalone/batch проверка дополнительно остаются в FOR-PLAN (`docs/plan/lc4m-57/spec.md:113`).

## 4. Физическая идентичность не подменяется равенством FQN или ID

**Место:** US-2/3/6, INV-5, SC-002/003/005, FOR-PLAN.

**Источник:** INV-5 требует сохранять surviving resolved references к их «physical declarations» и отклонять запись, если affected binding или source site нельзя установить (`docs/plan/lc4m-57/spec.md:63`). US-3 отдельно требует тот же physical binding цели, US-6 — точные declaration bindings обоих deployment endpoints, включая instance и stepped-into logical element (`docs/plan/lc4m-57/spec.md:33`, `:51`). Новый FOR-PLAN пункт требует отличать physical declaration identity от равного FQN/ID, проверить полный путь через deployment instance и ownership moved declaration на flat и configured sources (`docs/plan/lc4m-57/spec.md:114`).

**Конкретные контрпримеры:**

- перенос `traveler` между файлами, где `-> slot` до и после обозначает одинаковый FQN, но разные физические декларации, не должен считаться безопасным по одному тексту цели;
- deployment reference с прежним полным ID при потере однозначности промежуточного узла не должен считаться сохранившим binding;
- endpoint, проходящий через instance к logical descendant, должен сохранять обе части привязки, а не только итоговый текст ID/FQN.

**Проверка осуществимости:** каталог уже хранит source occurrence, declaration и import binding (`src/query/reference-catalogue.ts:128-153`) и предоставляет полный physical binding (`src/query/reference-catalogue.ts:243-250`). Сравнение поддерживает не только target key, но и точные source locations (`src/query/reference-snapshot.ts:98-137`, `:432-446`). Существующие фикстуры содержат оба независимых контрпримера: одинаковый FQN у разных `slot` (`tests/mutator/project-reference-stability.test.ts:96-142`) и одинаковый deployment ID при дубликате промежуточного узла (`tests/query/reference-snapshot.test.ts:234-250`).

**Итог:** находка `docs/plan/lc4m-57/critics/spec-r2-codex.md#4` закрыта на уровне спецификации и вынесенной проверки плана. Это не разрешение ослабить INV-5 до сравнения строк: FOR-PLAN лишь задаёт наблюдаемые сценарии для уже обязательной нормы.

## Сквозная полнота изменённого куста

- **US-1 / INV-1 / SC-001.** Live file-relative ordinal, recovered reads и editable writes различены. Batch разрешает адрес после предшествующих операций; неполный candidate list остаётся отказом, посторонняя диагностика при доказуемом выборе допустима.
- **US-2 / INV-2/5/6 / SC-002.** Unique source и destination, ownership, read-only source/destination, same-FQN move и no-op совместимы с новым hierarchy refusal. Проверка предок–потомок дополняет, а не заменяет physical binding и conservative handling unrecovered text/imports. Соседние байты и границы cross-file move не расширены.
- **US-3 / INV-4/5 / SC-003.** Lexical и exact-imported target, implicit owner, hierarchy/kind/direction, contribution-set proof и shared consent образуют один контракт. Известные совпадения перечисляются при отсутствии consent; неизвестный набор не обходится consent.
- **US-4 / INV-3/4/5 / SC-004.** Local patch и exact-block removal сохраняют прежние решения. Для shared patch/remove требуется полный match set; для removal отдельно сохранены dependent content, last-match и rebind refusals. FOR-PLAN по-прежнему требует различать last match removed, match preserved и already unmatched block независимо от endpoint references (`docs/plan/lc4m-57/spec.md:111`).
- **US-5 / INV-3 / SC-005.** Deployment patch по-прежнему локален: пустые tags/links и metadata `null` очищают только выбранный вклад, остальные direct/kind/extension contributions сохраняются. Новые нормы эту семантику не меняют.
- **US-6 / INV-2/5 / SC-005 / FOR-PLAN.** Node/instance name stability, body-scope `id`, exact logical descendant и hierarchy refusal сохранены. FOR-PLAN отдельно проверяет body против header на shadowing (`docs/plan/lc4m-57/spec.md:112`) и полную physical binding через instance (`:114`).
- **SDK / standalone CLI / batch / SC-006.** Таблица сохраняет additive options и прежние результаты; конфликт `extend` с top-level `file`/`placement` не изменён. Поля `file`, `occurrence`, `position`, `source` и `shared` различимы на всех поверхностях. Batch выполняет операции последовательно в одном mutator и публикует output только после успеха (`src/cli/program.ts:109-139`).
- **Атомарность и граница публикации.** INV-5 обещает откат in-memory sources/indexes/ordinals при ошибке. Существующая запись staged documents проходит проверки до обновления состояния (`src/mutator/mutator.ts:5226-5268`), включая selected project и затронутых consumers (`src/mutator/mutator.ts:5271-5299`). File-by-file disk failures не объявлены транзакционными: существующая последовательная запись (`src/cli/files.ts:116-121`) и её предел явно оставлены FOR-PLAN.

## Трассировка исходных требований

| Источник | Изменённые нормы и критерии | Итог |
| --- | --- | --- |
| lc4m-15.41 | US-2; INV-2/5/6; SC-002 | Duplicate/scope stability дополнены обязательным hierarchy refusal для relationship и dynamic step; same-FQN и no-op сохранены. |
| lc4m-15.42 | US-3; INV-4/5; SC-003/006 | Correct implicit source и relative target resolution дополнены доказуемым contribution set, consent и отказом при неопределённости. |
| lc4m-15.43 | US-4; INV-1/3/4/5; SC-004/006 | Exact physical edit, shared matches, dependencies и read-only boundaries сохранены; `position`, file и set failures разведены. |
| lc4m-15.46 | US-5; INV-1/2/3; SC-005/006 | Independent local patch и сохранение остальных вкладов не затронуты дельтой; общие диагностики применимы. |
| lc4m-15.48 | US-6; INV-2/5; SC-005/006 | Explicit endpoints, ID/reference policy и hierarchy refusal дополнены проверкой физической идентичности полного binding. |

Все пять исходных требований отражены в сценариях и критериях успеха. Открытых поисковых направлений вне назначенной дельты нет.

ВЕРДИКТ READY-FOR-PLANNING