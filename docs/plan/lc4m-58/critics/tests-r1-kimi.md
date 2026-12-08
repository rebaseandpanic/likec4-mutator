# Критика полноты тест-плана lc4m-58, раунд 1

## ОСТАТКИ

- ОСТ-3-1 → чисто. E02 различает scope существующего блока и scope создания, связывает authored binding, native receivers и warning в одной проверке. Дополнительный multi-project пробел вынесен в находку 1, а не засчитан как повтор ОСТ-3-1.
- ОСТ-3-2 → чисто. I05 меняет только один endpoint до самосвязи или ancestor/descendant, требует `identity.target`, отсутствие записи и проходит SDK, standalone и apply.
- ОСТ-3-3 → чисто. D03 содержит все четыре конфликта placement и требуемый приоритет `file`/`extend`, включая indexed path в apply.
- ОСТ-3-4 → чисто. E04, C05, L02, I05, N02, A03, D01, D03 и U03 используют in-process `buildProgram`; через standalone и apply исполняется настоящий `runOperation`, а не подменённый адаптер.

## Находки

### 1. MAJOR · класс `новая` · нет native proof во всех проектах при реальной перезаписи extension

**Место:** `docs/plan/lc4m-58/tests.md:22-24` (E01–E03), `:34-36` (I02–I04); требования `docs/plan/lc4m-58/spec.md:31`, `:74`, `:90`, `:96`; план `docs/plan/lc4m-58/plan.md:46-50`, `:76-78`.

**Наблюдаемая проблема:** E02 различает два model-scope внутри destination, а I03 использует два проекта с `include.paths` только для spelling-only edit с read-only блоком, который не перезаписывается. I02 проверяет rewrite и emptied block, но не называет несколько затронутых проектов. Таким образом, ни одна строка не требует одновременно реально изменённый contributing/empty block и независимые native diagnostics и builder receivers в каждом проекте, читающем общие файлы. Общая инструкция про `buildProjectWorkspace` в `tests.md:14` сама по себе такого сценария не создаёт.

**Последствия:** реализация может проверить membership и native applicability только в выбранном проекте, а второй проект с другой интерпретацией общего файла получит неправильное attachment или warning незамеченным. Это прямой пробел US-3, US-9, INV-4, SC-003 и SC-009.

**Поправка матрицы:** в E02 добавить bound multi-project create/merge с общим файлом через `include.paths`; в I02 добавить реальный identity rewrite общего contributing или emptied block. В обоих случаях сначала утвердить физическую membership-фикстуру, затем для каждого затронутого проекта через `buildProjectWorkspace` проверить diagnostics конкретного блока и native receivers/contribution. Сохранить контроль, что другой проект и нецелевые relationships не изменили membership.

### 2. MAJOR · класс `новая` · не покрыты обязательные отказы logical `title: null`

**Место:** `docs/plan/lc4m-58/tests.md:29-30` (C04–C05); требование `docs/plan/lc4m-58/spec.md:25`; существующий эталон только для non-null retitle — `tests/mutator/relationship-extends-write.test.ts:189-225`.

**Наблюдаемая проблема:** C04 покрывает успешный rewrite, отказ из-за inherited-title warning и независимый clear без rewrite. C05 доказывает передачу null через transport, но только на обычных text slots и malformed value. Нет случаев, когда именно null-clear требует rewrite, но entitled extension shared, read-only или имеет недоказуемый binding. Существующие проверки shared retitle используют non-null `label` и не закрывают новую ветку T003.

**Последствия:** новый путь удаления title может обойти released retitle safety: изменить общий блок, попытаться писать read-only файл или опубликовать недоказанное attachment. Нарушение затрагивает US-2, INV-2, INV-4, SC-002 и согласование путей ошибок в SC-010.

**Поправка матрицы:** расширить C04 таблицей null-clear с shared, read-only и unprovable required rewrite; для каждого случая утверждать неизменные байты всех затронутых файлов и прежнюю authored membership. В C05 провести хотя бы один такой отказ через SDK, standalone и apply, проверив различие logical `label` и deployment `title` на соответствующих путях без fallthrough.

### 3. MAJOR · класс `новая` · не заданы успешные connector transitions для deployment identity

**Место:** `docs/plan/lc4m-58/tests.md:49-51` (U01–U03); общий контракт `docs/plan/lc4m-58/spec.md:63`; US-8 `spec.md:51`; план `docs/plan/lc4m-58/plan.md:108-110`.

**Наблюдаемая проблема:** I06 задаёт таблицу переходов только для logical identity. U01 общими словами меняет identity и сравнивает kind/direction/fallback, но не требует `identity.kindForm`, `identity.kind: null` или конкретные переходы написания. U02 содержит отказы, а U03 передаёт другой `identity.kind`, endpoint/direction и title, но не connector form и не clear kind. Существующий `tests/mutator/deployment-relationships-write.test.ts` таких identity edits не содержит.

**Последствия:** deployment update может проигнорировать `kindForm`, не удалить kind или оставить недопустимый dot при переходе к bidirectional, и матрица это не обнаружит. Не проверены обязательные правила Identity connector для US-8, INV-5, INV-6 и SC-008; отдельно остаётся возможность dropped forwarding в `runOperation`.

**Поправка матрицы:** добавить в U01 deployment-таблицу, зеркалирующую применимые переходы I06: kind на unkinded, explicit dot, dot→bidirectional со сменой на bracket, clear kind без form в обычный unkinded connector, explicit bracket на unkinded и spelling-only edit. Проверять literal connector, native kind/direction и final-kind fallback вместе. В U03 добавить успешный explicit dot и `kind: null` через standalone и apply с прежними match filters, чтобы доказать фактическую передачу обоих полей.

### 4. MAJOR · класс `новая` · не покрыт Windows separator для bound deployment address

**Место:** `docs/plan/lc4m-58/tests.md:43-44` (A02–A03); нормативное уточнение `docs/plan/lc4m-58/spec.md:105`.

**Наблюдение:** A02 явно различает flat separators, bound canonical slash keys и POSIX literal backslash, но не содержит обязательного Windows-случая, в котором backslash является separator. A03 проверяет round-trip emitted key, однако не требует bound Windows input вида `dir\d.c4`.

**Последствия:** реализация может принимать POSIX и flat forms, но на Windows искать буквальное имя с backslash вместо загруженного `dir/d.c4`; обязательный address не найдётся либо выберется другой путь. Это непокрытый edge US-6, SC-006 и транспортного согласования INV-6.

**Поправка матрицы:** в A02 добавить Windows-параметр bound normalization: `dir\d.c4` должен адресовать `dir/d.c4`, emitted key должен использовать slash, абсолютный и escaping input по-прежнему отвергаются на `address.file`. Для transport использовать существующий параметризованный separator-приём из `tests/cli/cli-authored-extends.test.ts:9-17`, `:151-153`; в A03 повторно использовать показанный canonical address в update и remove.

## Проверка требований

### User scenarios

- US-1 → L01–L02: полнота prefix/body/header tags, пустых ordinary values, отказов, старого layout и consent подтверждена.
- US-2 → C01–C05, I02: базовые clear/carry/fallback/transport есть; пробел — находка 2.
- US-3 → I01–I06: endpoints, roles, bindings, fingerprint, attachment и connector transitions есть; пробел per-project proof — находка 1.
- US-4 → D01, D03: все placements, dot/bracket и отказы покрыты.
- US-5 → D01–D04: node/instance bodies, extension-authored owner, relative/imported descendant, bindings и отказы покрыты; native layout правильно не подменяет authored/reader oracle.
- US-6 → A01–A03, P01: order, candidates, occurrence, editability, staged state и transports есть; пробел Windows bound path — находка 4.
- US-7 → N01–N03, P01: ordered read, mixed view types, set/clear, protection/cascade и staged view покрыты.
- US-8 → U01–U03, P01: roles, scopes, physical providers и отказы есть; пробел connector/kind transitions — находка 3.
- US-9 → E01–E04: create/merge scopes, dot/bracket, native eligibility, consent и forwarding есть; пробел per-project proof — находка 1.

### Инварианты

- INV-1 → I01, A01, U01, P01: выбор одной authored declaration и текущее staged состояние покрыты.
- INV-2 → отказные строки и P01–P02: byte/publication atomicity и отсутствие success lines предусмотрены; необходимые дополнения — находки 1–3.
- INV-3 → C02–C03, I01, N02, A01, D02, U01: comments, BOM/CRLF, controls, ownership и physical bindings покрыты.
- INV-4 → E01–E03, C04, I02–I04: fingerprints, default kind, empty block и отказы есть; обязательный multi-project пробел — находка 1, null-clear — находка 2.
- INV-5 → C01–C03, I02, D01, U01: native precedence/fallback используется; deployment connector/fallback требует находки 3.
- INV-6 → transport-строки E04, C05, L02, I05, N02–N03, A03, D01, D03, U03, P01: настоящий общий adapter покрыт; недостающие ветки — находки 2–4.

### Success criteria

- SC-001 → L01–L02: чисто.
- SC-002 → C01–C05, I02: находка 2.
- SC-003 → I01–I06: находка 1.
- SC-004 → D01, D03: чисто.
- SC-005 → D01–D04: чисто.
- SC-006 → A01–A03, P01: находка 4.
- SC-007 → N01–N03, P01: чисто.
- SC-008 → U01–U03, P01: находка 3.
- SC-009 → E01–E04: находка 1.
- SC-010 → transport-строки, P01–P02 и раздел вне behavioral matrix: publication и docs/static gates назначены; контрактные пробелы перечислены в находках 2–4.

## Существующие тесты, исполнимость и владение

- A01 обоснованно помечена `fix`: released deployment ambiguity уже живёт в `tests/mutator/deployment-relationships-write.test.ts:591-647`, а новый typed ordered payload расширяет этот предмет.
- N02 правильно опирается на released direct removal в `tests/mutator/views-remove.test.ts:262-331`, добавляя preceding set и запрет revived navigation; старый сценарий не дублируется.
- Прямые SDK швы и in-process standalone/apply через `buildProgram` существуют. `tests/helpers/deployment-cli.ts:59-105` действительно исполняет обе команды; `src/operations/run-operation.ts` является общим вызовом SDK.
- `tests/helpers/likec4-model.ts` поставляет независимый native linker/builder oracle; `src/validation/project-workspace.ts:27-79` поставляет per-project services, documents и contributions. Пути prerequisites существуют либо разрешаются в более ранние T001/T002/T003/T007; неизвестных поставщиков нет.
- Все строки имеют уровень `unit`, режим `волна`, существующие `T0NN` и один файл. Файлы с одной code task встраиваются в неё; общий файл P01–P02 требует одну тест-задачу после T009 с рёбрами на T006, T007 и T009. Обратных зависимостей и циклов в плане нет; строк непредусмотренного уровня нет.
- Дополнительных существующих тестов, которым потребуется `fix` из-за заявленного изменения контракта, при чтении прямых вызовов и общих помощников не выявлено. Старые subprocess launcher tests сохраняются отдельно и не подменяют новые in-process проверки.

## ВЕРДИКТ: NOT-READY

Must-fix:

1. Закрыть per-project native create/merge и identity rewrite из находки 1.
2. Добавить shared/read-only/unprovable отказы logical `title: null` и их transport-проверку из находки 2.
3. Добавить успешные deployment `kind`/`kindForm` transitions и forwarding из находки 3.
4. Добавить Windows bound backslash normalization и address round-trip из находки 4.
