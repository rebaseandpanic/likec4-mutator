# Независимая критика спеки authored `extend`

Объект: `docs/plan/lc4m-57/spec.md` на коммите `d1e24f9`.

Источники: lc4m-15.41, lc4m-15.42, lc4m-15.43, lc4m-15.46, lc4m-15.48; описание, решение и рекап lc4m-57; feasibility record `docs/plan/lc4m-57/spikes/extend-addressing.md`.

Проверены обе шляпы: дизайн и полнота. Код, документация и Skein только читались. Тесты не запускались, как требует поручение.

## Результат

Находок уровней BLOCKER, MAJOR и MINOR нет. Новых продуктовых развилок `[USER-DECISION]` нет. Утверждённый выбор `file` + 1-based `occurrence`, локальный patch, удаление точного logical-блока и явный `shared` не пересматривается: проверка кода подтверждает его осуществимость и согласованность с текущими контрактами.

## 1. Дизайн

### 1.1. Адрес и provenance

**Источник, lc4m-57:** «Адрес → file и 1-based occurrence среди той же идентичности, при неоднозначности обязателен. Provenance даёт пригодный для записи селектор».

**Спека:** US-1 и INV-1 задают live ordinal внутри файла, явный `address` в named reads, ошибки нуля/неоднозначности и пересчёт после каждой batch-операции.

**Проверка кода:**

- `src/query/workspace-index.ts:321-329` сохраняет element extension occurrences по точному FQN в document/source order; `extendBlocks` возвращает их без слияния физических блоков (`src/query/workspace-index.ts:342-349`).
- `src/query/workspace-index.ts:437-465` отдельно сохраняет relationship extension blocks по идентичности LikeC4. Сравнение учитывает resolved endpoints, kind, title и direction; порядок insensitive только для bidirectional endpoints (`src/query/relation-extends.ts:58-80`).
- `src/query/deployment-index.ts:181-195` сохраняет deployment blocks по written target в document/source order. Существующий `removeDeploymentExtend` уже выбирает `file` + `occurrence` (`src/mutator/mutator.ts:4888-4896`).
- Все три read-модели сейчас материализуют каждый вклад отдельно в `extendedBy`: `src/query/query.ts:198-207`, `src/query/query.ts:299-311`, `src/query/deployment-query.ts:307-318`. Добавление явного порядкового адреса не требует менять модель слияния.

**Конкретный контрпример, который контракт закрывает:** два `extend app` в одном файле разделены посторонним блоком. `occurrence: 2` обязан выбрать второй блок по source order, а не первый подходящий для merge. После удаления первого блока прежний адрес второго признаётся устаревшим; повторное чтение даёт новый ordinal. Спека прямо запрещает считать ordinal постоянной идентичностью.

### 1.2. Владелец, binding и read-only

**Источник, lc4m-15.43:** «Define occurrence addresses and independent update/removal … including shared matches, owned children and read-only sources».

**Спека:** INV-2 отделяет уникальность владельца/relationship от права записи: read-only declaration может быть владельцем, но выбранный extension file обязан быть editable. Для move дополнительно editable source и файлы переписываемых ссылок.

**Проверка кода:** текущая write boundary проверяет каждый изменяемый файл до публикации (`src/mutator/mutator.ts:5226-5244`). При configured workspace staged references проверяются по каждому проекту (`src/mutator/mutator.ts:5271-5299`). Это позволяет принять запись в editable extension при read-only владельце и отклонить попытку изменить сам read-only блок без изменения остальных файлов.

### 1.3. Logical add/move

**Источник, lc4m-15.41:** «Offer file and occurrence selection for the extend destination, with the same duplicate-name and scope stability checks».

**Спека:** US-2 требует выбранный блок, сохранение FQN при переносе между телами того же владельца, перенос subtree/comments и no-op только после валидации. INV-5 сохраняет bindings; INV-6 ограничивает запись declaration, необходимыми whitespace и reference spellings.

**Проверка кода:** `WorkspaceIndex` индексирует declarations внутри `extend` под владельцем (`src/query/workspace-index.ts:236-249`), а resolver строит frame для `ExtendElement`, включая owner и его descendants (`src/query/workspace-index.ts:681-701`, `src/query/workspace-index.ts:922-932`). Существующая edit transaction поддерживает carried declarations и staged reference verification (`src/mutator/mutator.ts:5226-5268`). Запрет перемещения под себя/потомка и защита относительных links/icons сохранены явно.

**Конкретный контрпример, который контракт закрывает:** перенос `app.api` из direct body в выбранный `extend app` сохраняет FQN, но может изменить lexical scope написанных внутри него ссылок. Операция не вправе ограничиться перемещением текста: каждая затронутая ссылка обязана сохранить прежнюю цель либо вся операция отклоняется. Повторный выбор уже текущего тела не должен обходить эту проверку; US-2 прямо требует сначала validation, затем пустой `changedFiles`.

### 1.4. Logical relationship с неявным источником

**Источник, lc4m-15.42:** «Write into the selected extension occurrence with the correct implicit source and relative target resolution».

**Спека:** US-3 и таблица SDK задают `source` как владельца, implicit-source форму записи и resolution target в контексте выбранного тела и файла, включая imports. Существующие hierarchy/kind/direction/shared правила сохраняются.

**Проверка кода:** sourceless relation получает владельца `ExtendElement` как source (`src/query/workspace-index.ts:936-970`). `DocumentReferenceResolver.resolveInputInModel` использует именно переданный authored container (`src/query/workspace-index.ts:729-765`), а не direct declaration владельца. Import bindings подключаются к document indexes в configured workspace (`src/mutator/mutator.ts:5082-5102`).

**Конкретный контрпример, который контракт закрывает:** одинаковое имя target разрешается по-разному в direct body и в `extend` другого файла. Запись обязана доказать binding из выбранного extension body; недопустимо сначала разрешить target в default model scope и затем записать неоднозначный текст. US-3 и INV-5 это запрещают.

### 1.5. Deployment placement

**Источник, lc4m-15.48:** «Allow nodes, instances and related nested relationships to be added to an editable selected extension, with a compatible id and reference policy».

**Спека:** US-6 покрывает node, named/unnamed instance и explicit-endpoint relationship; ID принадлежит владельцу, конфликты включают direct и extended children, `instanceOf` и endpoints разрешаются в месте вставки. Root node с selected extension исключён в таблице SDK.

**Проверка кода:**

- `DeploymentIndex` строит ID детей выбранного `extend` от target владельца и хранит обе категории детей (`src/query/deployment-index.ts:181-250`).
- `DeploymentResolver` учитывает `ExtendDeploymentBody`, owner и descendants (`src/query/deployment-resolver.ts:374-389`).
- `instanceOf` использует document resolver места записи (`src/query/deployment-resolver.ts:222-236`), а implicit name текущей модели определяется последним сегментом фактически написанного reference (`src/query/deployment-index.ts:255-261`).
- Relationship resolver поддерживает явные endpoints и переход через instance к logical descendant (`src/query/deployment-resolver.ts:339-353`, `src/query/deployment-resolver.ts:411-423`).

Спека правильно сохраняет explicit endpoints для deployment и не переносит logical implicit-source правило на несовместимую поверхность.

### 1.6. Local patch и shared relationship

**Источник, lc4m-57:** «Локальный patch → tags и links заменяются, [] очищает. Метаданные обновляются по ключам, null удаляет локально»; «Shared relationship update/remove требует shared:true, при отказе перечисляет отношения».

**Спека:** INV-3 отличает omitted от empty, сохраняет другие вклады и повторяет first-metadata-body семантику LikeC4. Пустой первый metadata body сохраняется, когда его удаление сделало бы активным поздний body. INV-4 требует `shared: true` даже для текстуально неизменного patch и ограничивает consent одним физическим блоком.

**Проверка кода:** действительно читается только первый `metadata` body (`src/query/extend-merge.ts:47-73`, `src/query/extend-merge.ts:102-110`). Поэтому сохранение пустого первого body при наличии последующих не косметика: иначе следующий body стал бы первым и начал бы участвовать в effective merge. Relationship merge и identity уже разделены (`src/query/relation-extends.ts:72-167`), что позволяет перечислить все relationships, получающие общий вклад.

**Конкретный контрпример, который контракт закрывает:** общий relationship block меняет две authored relationships. Без `shared` операция отклоняется на `shared` и перечисляет source locations; с `shared` меняется выбранный физический блок, но не создаётся локальная копия и не правятся relationship declarations. Блок другой идентичности остаётся нетронутым.

### 1.7. Удаление, атомарность и совместимость

**Источник, lc4m-57:** «При внешнем зависимом authored-содержимом или изменении выжившей привязки отказ».

**Спека:** US-4 перечисляет внешние relationship endpoints, extension ребёнка, view/import и orphaned relationship extension. INV-5 требует сохранения surviving references, включая другие loaded projects, и отката sources/indexes/ordinals. INV-6 защищает соседний authored source.

**Проверка кода:** текущая transaction парсит staged files, проверяет references до публикации и восстанавливает snapshot при ошибке публикации (`src/mutator/mutator.ts:5220-5268`). Существующий reference policy различает owned content и внешние зависимости; spec сознательно не вводит cascade для нового logical-block removal.

Совместимость не нарушена: effective updates, создание/merge `add*Extend`, `removeDeploymentExtend`, обычные add/move и disk-output boundary остаются прежними. Новые операции возвращают существующие формы результатов, а `changedFiles` содержит только фактически изменённый текст.

## 2. Полнота и трассировка

| Исходная задача | Сценарии и инварианты спеки | Критерии успеха | Проверенные отказы/edge |
| --- | --- | --- | --- |
| lc4m-15.41 | US-1, US-2; INV-1, INV-2, INV-5, INV-6 | SC-001, SC-002, SC-006 | duplicate FQN, self/descendant destination, same-body no-op, same-FQN move, read-only source/destination, reference rewrite, relative link/icon |
| lc4m-15.42 | US-1, US-3; INV-1, INV-2, INV-5 | SC-001, SC-003, SC-006 | implicit source, shadowed/ambiguous/invisible target, imports, hierarchy/kind/direction, consent для существующего shared вклада |
| lc4m-15.43 | US-1, US-4; INV-1–INV-6 | SC-001, SC-004, SC-006 | element/relationship patch и removal, shared consent, owned children, внешние views/imports/extensions, orphan extension, rebind/ambiguity, read-only, unchanged patch |
| lc4m-15.46 | US-1, US-5; INV-1, INV-3, INV-6 | SC-001, SC-005, SC-006 | replacement против omission, empty lists, `null` по ключу, repeated metadata bodies, пустой вклад без удаления блока, другие contributions |
| lc4m-15.48 | US-1, US-6; INV-1, INV-2, INV-5, INV-6 | SC-001, SC-005, SC-006 | node/instance name conflicts, named/unnamed instance, фактический written target, explicit endpoints вне subtree, logical descendant через instance, changed binding |

### Отказные и граничные контракты

Спека называет поля для missing/unloaded/read-only file, invalid/ambiguous occurrence, unmatched owner, relationship ambiguity и missing shared consent (`SDK, CLI and batch`, строка после таблицы). `InvalidWriteError`, `RelationshipAmbiguityError` и `ReferencedRemovalError` совместимы с текущей иерархией ошибок (`src/mutator/write-checks.ts:50-73`, `src/mutator/write-checks.ts:117-133`; `src/mutator/relationship-selector.ts:60-76`).

Для shared relationships обычный selector действительно включает `position`; ambiguity error возвращает позиции кандидатов, которые можно передать повторно (`src/mutator/relationship-selector.ts:37-76`, `src/mutator/relationship-selector.ts:103-150`). Поэтому требование сначала выбрать одну relationship не делает общий блок недоступным, когда одинаковые relationships различает только позиция.

Batch читает текущее состояние последовательно и пишет output только после всего цикла (`src/cli/program.ts:109-145`). Live ordinal после предшествующих операций и отсутствие output при позднем отказе прослеживаются в SC-006. Standalone commands и batch проходят через общий operation runner (`src/cli/operation-commands.ts:119-167`), поэтому единый контракт SDK/CLI/batch строится на существующей поверхности, а не на параллельной реализации.

CLI path normalization распространяется на вложенный `extend.file` формулировкой «The CLI uses its existing workspace path normalization»; это обязательная часть parity, а не новый продуктовый выбор. Ошибки вложенных полей сохраняют существующую форму `--extend…` / `mutations[i].extend…`.

### Границы записи и concurrency

- Один SDK write атомарен в памяти; batch атомарен относительно публикации output; file-by-file disk I/O не объявлен транзакционным. Это соответствует текущему документированному поведению.
- Ordinal относится к текущему loaded snapshot, а не к внешней concurrent модификации файла. Persistent identity и optimistic concurrency не обещаются.
- Добавление/удаление до следующей batch-операции обязано быть видно при новом selection; повторное использование старого адреса вне такого live-state контракта не гарантируется.
- Unchanged occurrences, sibling declarations и untouched files защищены byte-for-byte; move допускает только необходимые reference spellings и placement whitespace.
- Unrelated baseline diagnostics не блокируют доказуемую правку; неопределённый owner/binding/source site блокирует её до публикации.

## 3. Проверка feasibility record

Утверждения feasibility record соответствуют прочитанному коду: per-target occurrences существуют, resolver принимает authored `extend` containers, edit transaction staged, move/reference machinery уже учитывает carried declarations и multi-project consumers. Ссылка на baseline и прошедший baseline unit run присутствует; этот критик прогон не повторял и не выдаёт его за свою проверку.

Тестовый раздел спеки использует предусмотренные проектом `npm run build`, `npm run lint`, unit через Progon и финальный StrykerJS mutation. Он не вводит запрещённые/непредусмотренные виды проверок и не подменяет поведенческую приёмку статическим чтением кода.

ВЕРДИКТ READY-FOR-PLANNING
