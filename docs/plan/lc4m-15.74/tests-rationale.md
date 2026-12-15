# Разбор тест-плана lc4m-15.74

Пояснение к `docs/plan/lc4m-15.74/tests.md` для исполнителей T002 и T003. Предмет критики — матрица, не этот файл.

## Уровни и шов

- Канон уровней — секция `## Тестирование` `AGENTS.md` checkout: unit включён (Vitest через Progon; узкий прогон `progon likec4-mutator unit -- <file>`); integration, e2e, smoke и контракт артефакта не предусмотрены. Все строки — `unit`, `волна`.
- Шов unit у каждой строки: `LikeC4Workspace.fromFiles(...).bind(...)`, `LikeC4Workspace.fromDirectory(...)` и `LikeC4Mutator.fromFiles` для SDK; `buildProgram(...).run([...])` в процессе для `apply` и CLI, ввод-вывод — временный каталог (как `tests/cli/cli-project-transport.test.ts`). Подпроцессы не нужны.
- Mutation не закладывается: Этап 7, по диффу всей работы.
- Эталоны внешние к продукту: литералы текстов и файлов из спеки (D7, US-2 — победители `app/a/z.c4` и `app/a/a.c4`, US-5 — строка `  renameLibraryIcon: renamed '<old>' to '<new>'` из публичного контракта плана), нативные оракулы `tests/helpers/likec4-model.ts` (`expectValidLikeC4`, `linkedCatalogueReferences` с `libraryIconReferences` и `declarationLocations`) и нативная связка `libicon` из `probe.built` в `tests/workspace/project-validation.test.ts`.

## Владение файлов

Матрица разведена по файлам так, чтобы каждый файл проверял код одной задачи и встраивался в неё (Этап 5, условия 1–6):

| Файл | Строки | Задача |
|---|---|---|
| `tests/query/library-icon-source-order.test.ts` (новый) | 1–5 | T002 |
| `tests/workspace/project-validation.test.ts` | 6 | T002 |
| `tests/cli/cli-library-icon-source-order.test.ts` (новый) | 7–8 | T002 |
| `tests/mutator/library-icon-rename.test.ts` (новый) | 9–22 | T003 |
| `tests/cli/cli-library-icon-rename.test.ts` (новый) | 23–30 | T003 |
| `tests/cli/cli-project-writes.test.ts` | 31 | T003 |
| `tests/cli/cli-operation-commands.test.ts` | 32–33 (fix) | T003 |

Помощники T001 (`checkRenameLibraryIconInput`, `isBoundTo`, `renameLibraryIconEdits`, `renamedRange`, `renameBindingViolations`) прямых тестов не получают (план T001; TEST_GUIDELINES I §5, §6 «внутреннее устройство»): у них нет вызывающего кода продукта до T003, а их поведение — приёмка T003. Поэтому «Ждёт код» строк переименования — `T003`, а `T001` стоит в «Нужно для прогона» (ребро `T003 → T001` есть в скелете). Строка 15 называет и `T002` (ребро `T003 → T002`): её пара с `\` требует порядка T002.

## Инвентарь существующих тестов (поиск по коду)

Поиск: `grep -rlE "LibraryIcon|library-icon|libraryIcon" tests`, `grep -rn "removeLibraryIcon|remove-library-icon" tests`, `grep -rn "mergeOrder|virtualDocumentKey|denote the same path" tests`, обход помощников `tests/helpers/*.ts` (`linkedCatalogueReferences` — роль `library-icon`; других помощников иконок нет), исчерпывающие проверки команд `cli-operation-commands.test.ts` (TC-051).

Ломаются от изменения (в матрице как `fix`):
- `tests/cli/cli-operation-commands.test.ts` · «TC-051 the case table covers exactly the legacy generated commands» (множество команд из `--help` должно совпасть с `CASES`) и «TC-051 every legacy generated command has a rejection case» (`REJECTIONS` = `CASES`) — новая команда `rename-library-icon` из `MUTATION_FIELDS` (T003) их краснит. Строки 32, 33.

Задеты, но не ломаются (строк нет; бегут в наборе волны):
- `tests/query/project-library-icons.test.ts` (K01): файлы `alpha/icons.c4`, `shared/icons.c4`, `reader/model.c4` — порядок `mergeOrder` и `compareSourceOrder` совпадает (нет `\`, `.`, `..`).
- `tests/mutator/project-library-icon-edits.test.ts` (K03–K05, адреса): файлы `app/icons.c4`, `app/model.c4`, `app/secondary.c4`, `reader/model.c4`, `shared/icons.c4` — порядок совпадает; извлечение `selectLibraryIcon` / `iconUseLocation` (T003) не меняет поля и `related` удаления — эти тесты и есть регрессия INV-6 для T003.
- `tests/mutator/project-library-icon-use.test.ts`, `tests/mutator/view-rule-item-references.test.ts` (иконки в одном файле, `fromFiles`), `tests/mutator/style-body-icon.test.ts`, `tests/mutator/style-merge.test.ts` — один файл или совпадающий порядок.
- `tests/workspace/project-validation.test.ts` (V01): `0-icons/first.c4`, `alpha/a2.c4`, `alpha/a10.c4`, `alpha/model.c4`, `shared/…` — естественный иерархический порядок одинаков в обоих компараторах; извлечение `compareSourceOrder` в `buildProjectWorkspace` — чистый перенос, V01 его регрессия.
- `tests/cli/cli-project-transport.test.ts` (C09–C11), `tests/cli/cli-project-writes.test.ts` (C05), `tests/cli/cli-project-reads.test.ts`, `tests/cli/cli-read-commands.test.ts` — по одному файлу деклараций; `occurrenceSelector`, `requireString`, `writeErrorDetail`, `normalizeWriteFileSelectors` для выпущенных операций не меняются (план T003, «Не делать»).
- `tests/query/extend-properties-read.test.ts` («rejects %s and %s as the same path», порядок `ext\\zz.c4`) — `mergeOrder` и допуск `fromFiles` T002 не трогает.
- `tests/mutator/project-import-update-inputs.test.ts`, `tests/mutator/project-import-append.test.ts` (адрес иконки как адрес чужого вида) — экспорт `requireObject` без изменения текста (T001).

## Разбор строк

- **1–3, 15 (пара `app/a/z.c4` / `app/a\a.c4`).** Под `virtualDocumentKey` `app/a\a.c4` ≡ `app/a/a.c4` и выпущенный порядок ставит его перед `app/a/z.c4`; `compareNaturalHierarchically('/')` LikeC4 1.60.0 ставит `app/a/z.c4` раньше (факт плана, «Facts used by the plan»). Поэтому любая реализация, оставившая `mergeOrder`, даёт обратного победителя — строки дискриминирующие. Литерал победителя пишется в тесте, не вычисляется `compareSourceOrder` и не берётся из валидации (предел V01, план T002).
- **Workspace с `\` на POSIX.** `workspaceKey` при `sep === '/'` не делит по `\` (`src/workspace/paths.ts`, `pathSeparator`), так что `fromFiles` workspace-режима должен принять такие имена; прецедент с диском — I01 (`fromDirectory`). ASSUMPTION: `fromFiles` подходит; если нет — `fromDirectory` во временном каталоге, как I01. Все такие тесты — `it.skipIf(sep === '\\')`.
- **2 (совпадающий ключ).** Сегодня `LibraryIconIndex` бросает в workspace-режиме (`mergeOrder` с `virtualDocumentKey` по умолчанию), хотя прочие индексы ключуют workspace-ключом. Строка краснеет на выпущенном коде исключением.
- **3 (`fromFiles`).** Пара `app/a/z.c4` + `app/a\a.c4` допускается `fromFiles` (виртуальные ключи различны), а пара строки 2 — нет; её отказ уже покрыт (`extend-properties-read`), поэтому отдельной строки допуска нет.
- **4, 7 (порядок внутри файла).** Фиксирует выпущенный обход `AstUtils.streamAst` (виды блоков в порядке первого появления, блоки вида — по тексту), который T002 переписывает в цикле по файлам. Эталон — SC-002, не текущий вывод.
- **6 (нативная связка).** Пробник `probe.built` есть только в этом файле (`vi.mock` модуля language-server), поэтому строка живёт здесь. ASSUMPTION: валидация workspace принимает имя с `\` как отдельный документ; если сборка документов этого не умеет, строка ограничивается парой строки 1 через `fromDirectory` — сообщить ведущему, не ослаблять литерал.
- **9 (места `icon`).** Перечень мест — Terms «Icon reference»; эталон — буквальный ожидаемый текст файла, записанный вручную (не `replaceAll` исходника: он переписал бы и не связанные вхождения). Ссылки на другие иконки, URI, `@alias`, `none` в тех же файлах — контрпример переписывания чужого.
- **10, 12–15 (привязки после записи).** Нативный линкер `linkedCatalogueReferences` строит документы в своём порядке (порядок вставки `files`); для пар без `\` он совпадает с исходным порядком, если ключи передаются отсортированными. Для пары с `\` (строка 15) оракул — `workspace.validateModel()` и чтения T002, закреплённые строками 1 и 6.
- **16–17 (отказы и порядок).** Поля — из таблицы «Refusal fields and order» плана. Пары строки 17 подобраны так, чтобы два дефекта давали разные поля или разный признак `related`; пара «встроенное + объявленное» не различима ничем, кроме текста (см. «Отказы»).
- **18–19, 26 (места).** `project` общего файла — первый проект `projectInventory`, содержащий файл (как `removeLibraryIcon`, K04). Координаты — до вызова: строка отказа после правки токена той же строки сместила бы столбец — контрпример.
- **20 (no-op).** «Адреса прежние» — глубокое равенство повторного чтения, включая `revision`, и успешное последующее использование прежнего адреса.
- **21, 30 (адреса).** Адрес этого экземпляра несёт ревизию файла; копия без `revision` и адрес прежнего запуска CLI сверяются по содержимому (Terms спеки, US-4).
- **22.** Допущение плана («a non-object SDK selector is refused on `address`»), транспорты его не порождают.
- **24.** Таблица — одна на три пути; соответствие поле ↔ флаг: `name` ↔ `--name`, `file` ↔ `--file`, `address` ↔ `--address`, `address.<key>` ↔ `--address.<key>`, `newName` ↔ `--new-name`. Пустая строка в команде: `--name ''`, `--new-name ''`.
- **32–33.** Фикстура `transportIcon` уже содержит декларацию `tech:parity-mark` в `consumer/model.c4`; ожидаемая правка — та же строка с `tech:parity-renamed`.

## Отказы («не тестируем, потому что»)

- **Производная технология (US-5, edge).** Технологию по иконке выводит LikeC4 (`inferTechnologyFromIcon`); библиотека её не вычисляет (`tests/helpers/likec4-model.ts`, комментарий к `inferTechnologyFromIcon`). Проверка «после переименования LikeC4 выводит технологию от нового имени» проверяет LikeC4 (I §5); вклад продукта — переписанный токен при неизменной авторской `technology`, это строка 9.
- **Порядок «встроенное → объявленное» (US-3).** Оба отказа — `newName` без `related`; различие только в тексте сообщения, которое контрактом не названо (I §5).
- **Допуск `fromFiles` (US-2).** Покрыт `extend-properties-read.test.ts`; `mergeOrder` и `WorkspaceIndex` вне правки T002.
- **Документация и матрица покрытия (US-5, SC-008).** Текст гайдов тестом не проверяется; `npm run lint` (`scripts/grammar-rules.ts`) — гейт T004; содержание — ревью.
- **Скорость.** В требовании нет границы.
- **Отказ шага 11 (сверка INV-1).** См. Known residuals матрицы (ОСТ-tests-1): входа публичного контракта, доводящего до него, найти не удалось. Само свойство INV-1 (сохранение привязок) проверяется строками 10, 12–15 нативным оракулом.
- **Сбой физической записи файла после успешной операции.** Спека не обещает атомарности сверх 0.24.0 (US-4).
