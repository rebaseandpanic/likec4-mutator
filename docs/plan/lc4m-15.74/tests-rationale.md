# Разбор тест-плана lc4m-15.74

Пояснение к `docs/plan/lc4m-15.74/tests.md` для исполнителей T002 и T003. Предмет критики — матрица, не этот файл.

## Уровни и шов

- Канон уровней — секция `## Тестирование` `AGENTS.md` checkout: unit включён (Vitest через Progon; узкий прогон `progon likec4-mutator unit -- <file>`); integration, e2e, smoke и контракт артефакта не предусмотрены. Все строки — `unit`, `волна`.
- Шов unit у каждой строки: `LikeC4Workspace.fromFiles(...).bind(...)`, `LikeC4Workspace.fromDirectory(...)` и `LikeC4Mutator.fromFiles` для SDK; `buildProgram(...).run([...])` в процессе для `apply` и CLI, ввод-вывод — временный каталог (как `tests/cli/cli-project-transport.test.ts`). Правила и форматы CLI проверяются внутри процесса (их видит StrykerJS); внешний запуск `src/cli.ts` (код выхода, реальные потоки), которого требует спека (Clarifications «Testing»), — одна строка 38 в `tests/cli/cli-library-icon-rename.subprocess.test.ts` по образцу `tests/cli/cli-standalone-commands.subprocess.test.ts`; профиль mutation исключает `tests/**/*.subprocess.test.ts`, матрица в двух режимах не дублируется.
- Одиночная команда пишет на место без `--output`; флаг `--in-place` есть только у `apply` (`src/cli/program.ts`, `src/cli/operation-commands.ts`).
- Mutation не закладывается: Этап 7, по диффу всей работы.
- Эталоны внешние к продукту: литералы текстов и файлов из спеки (D7, US-2 — победители `app/a/z.c4` и `app/a/a.c4`, US-5 — строка `  renameLibraryIcon: renamed '<old>' to '<new>'` из публичного контракта плана), нативные оракулы `tests/helpers/likec4-model.ts` (`expectValidLikeC4`, `linkedCatalogueReferences` с `libraryIconReferences` и `declarationLocations`) и нативная связка `libicon` из `probe.built` в `tests/workspace/project-validation.test.ts`.

## Владение файлов

Матрица разведена по файлам так, чтобы каждый файл проверял код одной задачи и встраивался в неё (Этап 5, условия 1–6):

| Файл | Строки | Задача |
|---|---|---|
| `tests/query/library-icon-source-order.test.ts` (новый) | 1–5 | T002 |
| `tests/workspace/project-validation.test.ts` | 6 | T002 |
| `tests/cli/cli-library-icon-source-order.test.ts` (новый) | 7–8 | T002 |
| `tests/mutator/library-icon-rename.test.ts` (новый) | 9–22, 34–37 | T003 |
| `tests/cli/cli-library-icon-rename.test.ts` (новый) | 23–30 | T003 |
| `tests/cli/cli-library-icon-rename.subprocess.test.ts` (новый) | 38 | T003 |
| `tests/cli/cli-project-writes.test.ts` | 31 | T003 |
| `tests/cli/cli-operation-commands.test.ts` | 32–33 (fix) | T003 |

Помощники T001 (`checkRenameLibraryIconInput`, `isBoundTo`, `renameLibraryIconEdits`, `renamedRange`, `renameBindingViolations`) прямых тестов не получают (план T001; TEST_GUIDELINES I §5, §6 «внутреннее устройство»): у них нет вызывающего кода продукта до T003, а их поведение — приёмка T003. Поэтому «Ждёт код» строк переименования — `T003`, а `T001` стоит в «Нужно для прогона» (ребро `T003 → T001` есть в скелете). Строки 15 и 34 называют и `T002` (ребро `T003 → T002`): их пары с `\` требуют порядка T002.

## Инвентарь существующих тестов (поиск по коду)

Поиск: `grep -rlE "LibraryIcon|library-icon|libraryIcon" tests`, `grep -rn "removeLibraryIcon|remove-library-icon" tests`, `grep -rn "mergeOrder|virtualDocumentKey|denote the same path" tests`, обход помощников `tests/helpers/*.ts` (`likec4-model.ts` · `linkedCatalogueReferences` — роль `library-icon`; `deployment-move.ts` · `deploymentMoveRevisions` — читает `listLibraryIcons({ kind: 'custom' })` ради `file` и `revision`), исчерпывающие проверки команд `cli-operation-commands.test.ts` (TC-051).

Ломаются от изменения (в матрице как `fix`):
- `tests/cli/cli-operation-commands.test.ts` · «TC-051 the case table covers exactly the legacy generated commands» (множество команд из `--help` должно совпасть с `CASES`) и «TC-051 every legacy generated command has a rejection case» (`REJECTIONS` = `CASES`) — новая команда `rename-library-icon` из `MUTATION_FIELDS` (T003) их краснит. Строки 32, 33.

Задеты, но не ломаются (строк нет; бегут в наборе волны):
- `tests/query/project-library-icons.test.ts` (K01): файлы `alpha/icons.c4`, `shared/icons.c4`, `reader/model.c4` — порядок `mergeOrder` и `compareSourceOrder` совпадает (нет `\`, `.`, `..`).
- `tests/mutator/project-library-icon-edits.test.ts` (K03–K05, адреса): файлы `app/icons.c4`, `app/model.c4`, `app/secondary.c4`, `reader/model.c4`, `shared/icons.c4` — порядок совпадает; извлечение `selectLibraryIcon` / `iconUseLocation` (T003) не меняет поля и `related` удаления — эти тесты и есть регрессия INV-6 для T003.
- `tests/mutator/project-library-icon-use.test.ts`, `tests/mutator/view-rule-item-references.test.ts` (иконки в одном файле, `fromFiles`), `tests/mutator/style-body-icon.test.ts`, `tests/mutator/style-merge.test.ts` — один файл или совпадающий порядок.
- `tests/workspace/project-validation.test.ts` (V01): `0-icons/first.c4`, `alpha/a2.c4`, `alpha/a10.c4`, `alpha/model.c4`, `shared/…` — естественный иерархический порядок одинаков в обоих компараторах; извлечение `compareSourceOrder` в `buildProjectWorkspace` — чистый перенос, V01 его регрессия.
- `tests/cli/cli-project-transport.test.ts` (C09–C11), `tests/cli/cli-project-writes.test.ts` (C05), `tests/cli/cli-project-reads.test.ts`, `tests/cli/cli-read-commands.test.ts` — по одному файлу деклараций; `occurrenceSelector`, `requireString`, `writeErrorDetail`, `normalizeWriteFileSelectors` для выпущенных операций не меняются (план T003, «Не делать»).
- `tests/query/extend-properties-read.test.ts` («rejects %s and %s as the same path», порядок `ext\\zz.c4`) — `mergeOrder` и допуск `fromFiles` T002 не трогает.
- `tests/mutator/deployment-node-move.test.ts`, `tests/mutator/deployment-instance-move.test.ts` (через `deploymentMoveRevisions` из `tests/helpers/deployment-move.ts`) — сравнивают ревизии деклараций до и после перемещения; файлы с одной декларацией или с совпадающим порядком, смены победителя по D7 нет; переименование они не вызывают.
- `tests/mutator/project-import-update-inputs.test.ts`, `tests/mutator/project-import-append.test.ts` (адрес иконки как адрес чужого вида) — экспорт `requireObject` без изменения текста (T001).

## Разбор строк

- **1–3, 15, 34 (пара `app/a/z.c4` / `app/a\a.c4`).** Под `virtualDocumentKey` `app/a\a.c4` ≡ `app/a/a.c4` и выпущенный порядок ставит его перед `app/a/z.c4`; `compareNaturalHierarchically('/')` LikeC4 1.60.0 ставит `app/a/z.c4` раньше (факт плана, «Facts used by the plan»). Поэтому любая реализация, оставившая `mergeOrder`, даёт обратного победителя — строки дискриминирующие. Литерал победителя пишется в тесте, не вычисляется `compareSourceOrder` и не берётся из валидации (предел V01, план T002).
- **Фикстура строк 1–3, 7 против фикстуры строк 5, 8.** У `LibraryIconIndex` отдельные массивы деклараций и ссылок, поэтому в строках 1–3, 7 ссылки есть в обоих сравниваемых файлах и утверждается литеральная последовательность их собственных `file` (список длины один никакой порядок не различает). Удаление (строки 5, 8) использует отдельную фикстуру с единственной блокирующей ссылкой в `app/model.c4`: место отказа — одна строка-литерал, а положение `app/model.c4` относительно `app/a/…` в порядке файлов не утверждается.
- **Workspace с `\` на POSIX.** `workspaceKey` при `sep === '/'` не делит по `\` (`src/workspace/paths.ts`, `pathSeparator`), так что `fromFiles` workspace-режима должен принять такие имена; прецедент с диском — I01 (`fromDirectory`). ASSUMPTION: `fromFiles` подходит; если нет — `fromDirectory` во временном каталоге, как I01. Все такие тесты — `it.skipIf(sep === '\\')`.
- **2 (совпадающий ключ).** Сегодня `LibraryIconIndex` бросает в workspace-режиме (`mergeOrder` с `virtualDocumentKey` по умолчанию), хотя прочие индексы ключуют workspace-ключом. Строка краснеет на выпущенном коде исключением.
- **3 (`fromFiles`).** Пара `app/a/z.c4` + `app/a\a.c4` допускается `fromFiles` (виртуальные ключи различны), а пара строки 2 — нет; её отказ уже покрыт (`extend-properties-read`), поэтому отдельной строки допуска нет.
- **4, 7 (порядок внутри файла).** Фиксирует выпущенный обход `AstUtils.streamAst` (виды блоков в порядке первого появления, блоки вида — по тексту), который T002 переписывает в цикле по файлам. Эталон — SC-002, не текущий вывод.
- **6 (нативная связка).** Пробник `probe.built` есть только в этом файле (`vi.mock` модуля language-server), поэтому строка живёт здесь. Путь валидации кодирует сегменты раздельно по `/` (`src/validation/project-workspace.ts`), так что `app/a\a.c4` — отдельный документ; обе пары (строк 1 и 2) обязательны, ослаблять строку нельзя.
- **9 (места `icon`).** Перечень мест — Terms «Icon reference»; эталон — буквальный ожидаемый текст файла, записанный вручную (не `replaceAll` исходника: он переписал бы и не связанные вхождения). Ссылки на другие иконки, URI, `@alias`, `none` в тех же файлах — контрпример переписывания чужого.
- **10, 12–15 (привязки после записи).** Нативный линкер `linkedCatalogueReferences` строит документы в своём порядке (порядок вставки `files`); для пар без `\` он совпадает с исходным порядком, если ключи передаются отсортированными. Для пары с `\` в workspace (строка 15) оракул — `workspace.validateModel()` и чтения T002, закреплённые строками 1 и 6; во flat-режиме (строка 34) `validateModel()` эталоном не служит (грузит файлы в порядке передачи, Known residuals спеки) — только литералы и чтения.
- **13 (затенённая).** `{ name, file }` в одном файле совпадает с обеими декларациями — отказ по US-1; успешный выбор по `{ name, file }` — только для дубликатов в разных файлах, в одном файле — по адресу. После правки меняются отпечаток и ревизия файла первой декларации, а они входят в `use.target.address`; поэтому сравнивается физическая цель (`kind`, `file`, диапазон со сдвигом), а свежесть адреса — отдельным использованием повторно прочитанного адреса (как K04).
- **34 (оба режима записи).** Путь подготовки записи различается для flat- и workspace-режима (`src/mutator/mutator.ts`, подготовка документов перед `applyEditGroups`): строка 15 закрывает только workspace с различными виртуальными ключами, строка 34 — flat-пару в двух порядках передачи и workspace-пару с совпадающим ключом.
- **36 (INV-1 после успеха).** Строка 9 держит текст чужих ссылок, строка 10 — цели переписанных; строка 36 — цели остальных: своих в других файлах и проектах, своих после переименованной в том же файле (диапазон цели сдвигается на разницу длин имени — правильный текст при потерянной цели прошёл бы строку 9), встроенных и висячих. Наблюдение — `listLibraryIconUses` до и после на том же экземпляре; отказ сверки привязок внутри записи не вызывается, порча реализации не нужна.
- **37 (производная технология).** SDK сам вычисляет технологию по допустимой иконке (`src/query/query.ts`, `src/query/style-read.ts`) и после записи перестраивает запросы; по E02 своя `tech:`-иконка без авторской `technology` даёт имя из суффикса (`tech:fixture-icon-worker` → `Fixture Icon Worker`), `bootstrap:`-иконка — `undefined`. Предел образца: E02 читает только свежесобранный экземпляр; строка 37 читает тот же связанный экземпляр до и после записи. Литерал выведенного значения для `tech:team-cache` исполнитель пишет по правилу E02.
- **16–17 (отказы и порядок).** Поля — из таблицы «Refusal fields and order» плана. Пары строки 17 подобраны так, чтобы два дефекта давали разные поля или разный признак `related`: неверный непустой токен в паре с недоступной декларацией (побеждает доступ к декларации) и с недоступной связанной ссылкой (побеждает `newName` без мест) различают перенос проверки токена; пара «встроенное + объявленное» не различима ничем, кроме текста (см. «Отказы»).
- **16, 18–19 (свежесть адресов при отказе).** Смена только ревизии в `serialize()` не видна, поэтому до и после каждого отказа сравнивается `listLibraryIcons()` того же экземпляра (адреса с `revision`, включая контрольные декларации в файлах ссылок). Успешное повторное использование прежнего адреса утверждается только там, где препятствие снимается сменой входа (`newName`); отказы по синтаксису или по недоступной декларации повторным вызовом не снимаются.
- **18–19, 26 (места).** `project` общего файла — первый проект `projectInventory`, содержащий файл (как `removeLibraryIcon`, K04). В строке 18 этот проект (`beta`) не совпадает с выбранным (`owner`): иначе подстановка выбранного проекта прошла бы проверку. Координаты — до вызова: строка отказа после правки токена той же строки сместила бы столбец — контрпример.
- **20 (no-op).** «Адреса прежние» — глубокое равенство повторного чтения, включая `revision`, и успешное последующее использование прежнего адреса. Вариант со своей декларацией `tech:postgresql` показывает, что запрет встроенного имени стоит после no-op.
- **25 (проверка партии до исполнения).** Отказ второй операции не публикует файлы и при поздней проверке, поэтому различитель — конкурирующий семантический отказ первой операции при верной форме: при предварительной проверке побеждает поле второй операции, при поздней — `mutations[0].name` (образец C10).
- **35 (граница токена).** Terms «Token»: после двоеточия — возможно пустая последовательность букв, цифр, `_`, `-`.
- **29 (поздняя запись).** Обе развилки US-4: старое имя снова разрешается через позднюю декларацию и через встроенную иконку.
- **21, 30 (адреса).** Адрес этого экземпляра несёт ревизию файла; копия без `revision` и адрес прежнего запуска CLI сверяются по содержимому (Terms спеки, US-4).
- **22.** Допущение плана («a non-object SDK selector is refused on `address`»), транспорты его не порождают.
- **24.** Таблица — одна, с явной применимостью каналов; соответствие поле ↔ флаг: `name` ↔ `--name`, `file` ↔ `--file`, `address` ↔ `--address`, `address.<key>` ↔ `--address.<key>`, `newName` ↔ `--new-name`. Пустая строка в команде: `--name ''`, `--new-name ''`. Числа — только в SDK и JSON партии: CLI несёт `--name 42` как строку `"42"` (`src/cli/encoding.ts`), и проверка типа там не наблюдается. Конфликт адреса с одним `file` отдельно от конфликта с `name`: ветка с `name` пропуск `file` не обнаружит (`src/mutations-file.ts`, `occurrenceSelector`).
- **32–33.** Фикстура `transportIcon` уже содержит декларацию `tech:parity-mark` в `consumer/model.c4`; ожидаемая правка — та же строка с `tech:parity-renamed`. Слепые зоны: в `transportIcon` нет связанной ссылки, а отказ по отсутствующему имени не доходит до проверок нового имени и мест. Переписывание ссылок через три канала держит строка 23, отказы нового имени и места — строки 24, 26.

## Отказы («не тестируем, потому что»)

- **Порядок «встроенное → объявленное» (US-3).** Оба отказа — `newName` без `related`; различие только в тексте сообщения, которое контрактом не названо (I §5).
- **Допуск `fromFiles` (US-2).** Покрыт `extend-properties-read.test.ts`; `mergeOrder` и `WorkspaceIndex` вне правки T002.
- **Документация и матрица покрытия (US-5, SC-008).** Текст гайдов тестом не проверяется; `npm run lint` (`scripts/grammar-rules.ts`) — гейт T004; содержание — ревью.
- **Скорость.** В требовании нет границы.
- **Отказ сверки привязок внутри записи (защитная финальная проверка INV-1).** План (`plan.md`, «Refusal fields and order»; `bodies/T003.md`, гейт) не требует входа, доводящего до этого отказа, и не требует проверки его мест: при исправных предыдущих проверках входа публичного контракта к нему нет. Свойство INV-1 после успешной записи держат строки 10, 12–15, 34 и 36.
- **Сбой физической записи файла после успешной операции.** Спека не обещает атомарности сверх 0.24.0 (US-4).
