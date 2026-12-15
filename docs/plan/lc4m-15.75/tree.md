# Дерево задач lc4m-15.75 — вид для чтения

Сводка задач реализации и проверок.

## Группа `G-include-threshold` «Include fileThreshold warning in discovery, SDK, CLI and guides» · поток likec4-mutator

Обоснование: One mechanism and one executor: the warning record is born in directory discovery and carried by the workspace snapshot (T001), printed by the CLI's one loading helper (T002) and documented (T003). The three tasks share the workspace discovery types and the workspace guides; the whole diff is small, so a second group would pay a second bootstrap for no parallelism (one repository, one stream).

### 1. `T001` «WorkspaceWarning records from the include walks of directory discovery» · feature · P1

#### Контекст
The SDK half of the include `fileThreshold` warning (US-1, US-2, US-3, US-4, US-6; D1, D2, D4, D5, D6; ИНВ-1 … ИНВ-6; SC-001, SC-002, SC-004): directory discovery counts the files of each include walk it already runs and turns every count above the project's normalized threshold into a `WorkspaceWarning` record, ordered as LikeC4 orders its startup warnings, stored frozen in the `LikeC4Workspace` snapshot. The CLI line is T002; the guides are T003.

### US-1 — предупреждение при загрузке каталога (P1)

Пользователь загружает каталог, где проект с конфигом объявляет include-путь, под которым больше файлов, чем порог.

- **Приёмка**: Дано каталог, у проекта P include-путь I существует и обход I с глубиной `include.maxDepth` P даёт N файлов LikeC4, порог P равен T. Когда каталог загружен. Тогда `warnings` workspace содержит ровно одну запись для пары (P, I) тогда и только тогда, когда N > T; в записи — код `include-file-threshold`, точный id проекта P, путь конфига P относительно workspace, индекс I в `include.paths` с нуля, I как записан в конфиге (строка конфига без нормализации, завершающий `/` сохраняется; это значение автора, оно воспроизводит то, что уже доступно в конфиге, и его относительность не гарантируется: на Windows схема LikeC4 допускает `\repo\shared` — путь от корня диска), каталог I относительно корня workspace (корень workspace — пустая строка, как у `root` проекта), N и T.
- **Current / Expected / Unchanged**: сейчас предупреждений нет · должно быть как в приёмке · состав проектов, файлы, источники, ошибки загрузки и результаты чтений и записей не меняются.

### US-2 — область и порядок как в LikeC4 (P1)

- **Приёмка**: Дано несколько проектов и include-путей. Тогда предупреждения идут в порядке LikeC4: проекты в порядке их папок по правилу LikeC4 (посегментное естественное сравнение путей папок; когда одна папка — префикс другой, вложенная идёт первой), внутри проекта — include-пути в порядке объявления. Порядок предупреждений не равен порядку регистрации: для одноимённых проектов в `a` и `a/z` id `store` и `store-1` назначаются как сейчас, а запись `store-1` (папка `a/z`) идёт раньше записи `store`. Id проектов, порядок списка проектов и выбор проекта не меняются; повтор пути в одном проекте и тот же путь в разных проектах дают отдельные предупреждения со своими числами и порогами; выбор проекта (CLI `--project`, `select`, `bind`) набор предупреждений не меняет.

### US-3 — счёт как в LikeC4 (P1)

- **Приёмка**: N — число файлов с расширением LikeC4, которые даёт обход include-пути при загрузке, до применения `exclude` проекта и правил принадлежности. Файлы, исключённые `exclude` проекта, принадлежащие папке другого проекта или уже найденные обходом корня workspace, в N входят. Каталоги, которые обход пропускает, и файлы глубже `maxDepth` в N не входят.
- **Граница паритета**: N считается только по обходу мутатора. Include-путь, чей стартовый каталог (по записанному пути или физически, через ссылку) лежит внутри пропускаемого каталога (`node_modules`, `.git`, `.svn`, `.yarn`, `.pnpm`), мутатор не обходит: N = 0, записи нет, состав источников как сейчас. LikeC4 1.60.0 такой каталог обходит и может предупредить — это осознанное расхождение, оно документируется вместе с остальными границами обхода. Так же дочерняя ссылка, чья физическая цель лежит в пропускаемом каталоге: мутатор её поддерево не обходит, LikeC4 обходит по имени ссылки; N — число остальных файлов, найденных обходом мутатора, и запись есть, если оно больше T. Если одна авторская строка include разрешается мутатором и LikeC4 в разные стартовые каталоги (пример Windows в edge-кейсах), N и каталог записи — по разрешению мутатора.

### US-4 — без предупреждения (P1)

- **Приёмка**: предупреждения нет, когда N ≤ T (включая N = T); include-путь не существует; у проекта нет include-путей; в каталоге нет конфигов проектов; workspace составлен из переданных файлов (US-6); загрузка завершилась ошибкой (ошибка отдаётся как сейчас, предупреждений нет).

### US-6 — переданные файлы (P2)

- **Приёмка**: workspace из переданных файлов несёт пустой список предупреждений при любых конфигах: дисковой стадии обхода include там нет.

| id | Решение | Основание |
|---|---|---|
| D1 | Предупреждение рождается на стадии обхода include-путей в directory discovery, по тому же обходу, что даёт состав проектов. Отдельного прохода по диску нет. Где обход мутатора отказывает, записи нет; где он не входит в стартовый каталог, N = 0 и записи нет; где он пропускает поддерево, которое LikeC4 обходит, N — число остальных найденных файлов (граница паритета US-3). | Стадия LikeC4 — `scanProjectIncludePaths` при старте; обход мутатора совпадает с LikeC4 по глубине и пропуску обычных дочерних каталогов по имени (спайк, раздел «Mutator comparison»). |
| D2 | Предупреждение — данные загруженного workspace: `LikeC4Workspace.warnings`, неизменяемый список записей `WorkspaceWarning`, часть снимка. Библиотека в консоль не пишет. | Решение координатора Q1. |
| D3 | CLI при каждой успешной загрузке каталога печатает одну физическую строку stderr на запись (управляющие символы экранированы): префикс `Warning: [include-file-threshold]`, проект, каталог относительно workspace, N, T и подсказка про `include.fileThreshold` / `include.maxDepth`. stdout, схема JSON и код выхода не меняются. | Решение координатора Q2 («одна строка stderr на предупреждение»). |
| D4 | `LikeC4Workspace.fromFiles` даёт пустой `warnings`; CLI без загрузки каталога предупреждений не печатает. | Решение координатора Q3. |
| D5 | `warnings` — все предупреждения загрузки, независимо от `--project`, `select`, `bind(project)`. Смена привязки и валидация не сканируют заново и не создают предупреждений повторно. | Решение координатора Q4. |
| D6 | Машинный код записи — `include-file-threshold`; тесты и потребители опираются на код и поля, не на текст. | `TEST_GUIDELINES.md` §5: точный текст не контракт. |

### Границы компонентов

- **Directory discovery**: считает файлы каждого обхода include-пути и сравнивает с нормализованным порогом проекта; формирует записи.
- **Workspace (SDK)**: хранит записи вместе со снимком источников и отдаёт их пользователю.
- **CLI**: после загрузки каталога печатает записи в stderr; остальное поведение команд не меняется.
- **Supplied discovery**: записей не формирует.

### Потоки данных

Каталог → регистрация проектов (порог нормализован как в LikeC4) → обход каждого существующего include-пути → (N, T) → запись при N > T → снимок workspace → SDK-чтение / строка CLI.

### Ключевые инварианты

- **ИНВ-1** Одна пара (проект, позиция include-пути), прошедшая обход, даёт не больше одной записи; запись есть ⇔ N > T.
- **ИНВ-2** N равно числу файлов, которые обход этого include-пути вернул при этой загрузке; запись не зависит от `exclude`, принадлежности и других include-путей.
- **ИНВ-3** T — нормализованный порог проекта: авторское значение или 30, если не задано.
- **ИНВ-4** Порядок записей — порядок LikeC4 по папкам проектов, затем по позиции include-пути (US-2); он не зависит от порядка регистрации и стабилен между загрузками одного и того же дерева.
- **ИНВ-5** На одном и том же входе (каталог, конфиги, файлы, аргументы) поведение совпадает с базой bc2f1e5 во всём, кроме самих записей и строк stderr CLI: состав и id проектов, файлы, источники, результаты чтений, записей и валидации, stdout, схема JSON, коды выхода.
- **ИНВ-6** Записи неизменяемы и принадлежат снимку: правки через привязанный мутатор, смена привязки, `select` и валидация их не меняют и не сканируют диск заново; только новая загрузка каталога считает заново.

### Точки интеграции и контракты

| Поверхность | Контракт | Совместимость |
|---|---|---|
| SDK `LikeC4Workspace` (из каталога) | новое чтение списка предупреждений; поля записи: код, проект (точный id), файл конфига (путь относительно workspace), индекс include-пути с нуля, путь как записан в конфиге (значение автора, относительность не гарантирована), каталог include относительно корня workspace (корень — пустая строка), N, T | аддитивно; существующие поля и методы не меняются |
| SDK `LikeC4Workspace` (из файлов) | то же чтение, всегда пусто | аддитивно |
| CLI, команды с каталогом (чтения, записи, `apply`, `validate`) | одна физическая строка stderr на запись после успешной загрузки, с кодом `[include-file-threshold]` | на том же входе stdout, JSON, коды выхода и записанные файлы не меняются |
| Экспорт пакета | тип записи предупреждения | аддитивно |
| Конфиг `include.fileThreshold` | значение валидируется схемой LikeC4 1.60.0 (целое 1..10000), отказ — как сейчас, с полем конфига | без изменений |

### Значимые НФ-ограничения

- Счёт — побочный продукт существующего обхода: ни одного дополнительного чтения каталога или файла.
- Сообщение CLI не содержит абсолютных путей хоста: каталог include — относительно workspace, как в остальном выводе CLI.

- N = T — записи нет; N = T + 1 — есть.
- Порог по умолчанию 30 при `include` без `fileThreshold`.
- Один include-путь написан дважды (в том числе с завершающим `/`) — две записи с разными индексами.
- Include `.` (папка самого проекта) — файлы вложенного проекта входят в N; у проекта в корне workspace каталог записи — пустая строка (CLI `.`).
- Одноимённые вложенные проекты (`a`, `a/z`) — id как сейчас, записи в порядке папок: сначала `a/z`.
- Include-путь в пропускаемый каталог или ссылка на него — записи нет (граница паритета US-3).
- Имя каталога с управляющими символами — запись SDK несёт его как есть, строка CLI остаётся одной.
- Windows, include `\repo\shared` у workspace `C:\repo` — дисковая загрузка мутатора разрешает его от корня диска в каталог `shared` внутри workspace, загрузка как сейчас; в записи путь как записан — `\repo\shared`, каталог — `shared`, N — по обходу `shared`; строка CLI показывает `shared`. LikeC4 разрешает ту же строку через URI (`UriUtils.resolvePath`), где `\` не разделитель, и может обходить другой каталог под папкой проекта — граница паритета US-3 (по разбору кода, на Windows не прогонялось).
- Include-путь не существует — записи нет, загрузка успешна, как сейчас.
- Отказы обхода (явно заданный include-путь за границей workspace, цикл симлинков, два пути к одному физическому файлу, путь — не каталог) — загрузка падает как сейчас; записей нет. LikeC4 в этих случаях считает файлы, мутатор отказывает раньше — граница сохранена.
- Дочерняя ссылка внутри include-каталога, ведущая за границу workspace, — обход её пропускает, как сейчас, загрузка продолжается; N — число остальных файлов (D1).
- Ошибка конфига любого проекта — загрузка падает как сейчас; LikeC4 в этом случае пропускает только сломанный проект — граница сохранена.
- Конкурентность: изменение дерева во время загрузки — вне контракта, как сейчас. Записи принадлежат результату завершённой загрузки и после неё не меняются (ИНВ-6).

- **SC-001** Для каждой пары (проект, include-путь) фикстур спайка (ws1, ws2 без симлинка, ws3) и пары одноимённых вложенных проектов (`a`, `a/z`) мутатор выдаёт запись тогда и только тогда, когда её выдаёт LikeC4 1.60.0, с теми же N и T и в том же порядке.
- **SC-002** На фикстурах с N = T, без include, без конфигов, с include в пропускаемый каталог и из переданных файлов записей ноль.
- **SC-003** Для каждой из точек загрузки CLI (чтения, `list-projects`, `get-project-config`, одиночные операции, `apply`, `validate`) на том же входе stdout, код выхода и записанные файлы совпадают с базой bc2f1e5, а stderr отличается ровно строками предупреждений, по одной физической строке на запись с кодом `include-file-threshold`; при отказе до загрузки или в загрузке stderr совпадает с базой.
- **SC-004** На том же входе чтения, записи и валидация SDK дают те же результаты, что база bc2f1e5 (ИНВ-5).

- Q1 Как SDK отдаёт предупреждение? → A (координатор): `LikeC4Workspace.warnings: readonly WorkspaceWarning[]` в снимке; поля — код, id проекта, путь конфига, индекс include с нуля, путь как записан, каталог относительно workspace, N, T; порядок LikeC4; без логов из библиотеки.
- Q2 Как показывает CLI? → A (координатор): одна строка stderr на запись при каждой успешной загрузке каталога, префикс `Warning: [include-file-threshold]`, проект, относительный каталог, N, T, подсказка про `include.fileThreshold` / `include.maxDepth`; stdout, схема JSON и код выхода не меняются.
- Q3 Переданные файлы? → A (координатор): `fromFiles` — пустой `warnings`; CLI без загрузки каталога ничего не печатает.
- Q4 Область при выборе проекта? → A (координатор): все предупреждения загрузки независимо от `--project` и `bind(project)`; смена привязки и валидация не сканируют заново и не повторяют предупреждения.

#### Сделать
- src/workspace/registry.ts: `RegisteredProject` gains `readonly includePaths: readonly string[]` — `include.paths` of the normalized include (`LikeC4ProjectConfigOps.normalizeInclude(...)` already computed there), the authored strings unchanged and index-aligned with `includeRoots` — and `readonly includeThreshold: number` — `result.includeConfig.fileThreshold` of `manager.registerProject(...)`, taken the way `includeDepth` takes `maxDepth`. The implicit project gets `includePaths: []` and `implicit.includeConfig.fileThreshold`. Registration order, ids, `includeRoots`, `includeDepth` and every refusal unchanged.
- src/workspace/registry.ts: `export function compareProjectFolders(a: WorkspaceCandidate, b: WorkspaceCandidate): number` = `compareConfigPaths(folderKey(a), folderKey(b))`, where the module-local project-folder sort key `folderKey(c)` is `URI.file(c.physicalPath).path` with LikeC4's `withoutTrailingSlash` rule (`ufo`, as `ProjectsManager.compareUri` calls it, without query handling): when the path ends with `/`, drop that one character; an empty result becomes `/` (the POSIX root stays `/`; a Windows volume root `/c:/` becomes `/c:`). Implement the rule locally — no new dependency, `ufo` is not a direct dependency. This is exactly `compareUri(a, b) = compare(withoutTrailingSlash(a.path), withoutTrailingSlash(b.path))` with `compare = compareNaturalHierarchically('/', true)` (`ProjectsManager.mjs` lines 42–43) over the folder URIs this module registers (`folderUri: URI.file(root.physicalPath)`): a nested folder sorts before its prefix (`a/z` before `a`), also when the prefix's URI path ends with the separator. Registration order and the walk order do not change.
- src/workspace/discovery.ts: `export interface WorkspaceWarning` with the readonly fields `code: 'include-file-threshold'`, `project` (exact id), `configFile` (workspace-relative config path, `project.file`), `includeIndex` (zero-based), `includePath` (`project.includePaths[index]`, as written), `includeDirectory` (`root.key` of the include root; `''` for the workspace root), `fileCount` (N), `fileThreshold` (T, `project.includeThreshold`); JSDoc on the type and each field with the meaning from the contract table of plan.md. `DiscoveredWorkspace` gains `readonly warnings: readonly WorkspaceWarning[]`.
- src/workspace/discovery.ts, `discover()`: inside the existing include loop, after `included` is obtained and its candidates are added, when `included.length > project.includeThreshold` push a record for (`project`, `index`, `root`) — no other change to the loop (same order, same `root.missing` skip, same `includeError` wrapping, same `addWorkspaceCandidate` calls). After the loop, sort the records with `compareProjectFolders` on the projects' `root` (stable sort: one project's records keep declared order; registration order breaks ties) and return them as `warnings`. N is `included.length` of the walk the loop already runs: no I/O beyond the base (D1, «Значимые НФ-ограничения»; the walk's `entries` cache holds only `readdir` entry lists, its `locate` / `realpath` / `lstat` calls stay as in the base). `discoverSupplied` needs no change: its `scanInclude` returns `[]`, so N = 0 ≤ T and `warnings` is `[]` (D4, US-6).
- src/workspace/workspace.ts: `readonly warnings: readonly WorkspaceWarning[]` on `LikeC4Workspace`, set in the private constructor as a frozen array of frozen copies of `discovered.warnings`; JSDoc: the warnings of this load, in LikeC4's order, `[]` for `fromFiles`; computed once per load, not changed by `select`, `bind`, writes or `validateModel` (D5, ИНВ-6). `fromDirectory` / `fromFiles` otherwise unchanged.
- src/index.ts: `export type { SuppliedWorkspaceInput, WorkspaceWarning } from './workspace/discovery.js';` (the type export of the contract).
- tests/types/project-contract.ts (type contract checked by `npm run lint` through `tsc -p tests/types`; Vitest does not check types): import `type WorkspaceWarning` from `'../../src/index.js'` in the existing import list, as the file imports the other workspace types; in `workspaceContract` read `supplied.warnings` and `directory.warnings` as `readonly WorkspaceWarning[]` and one record's eight fields with their contract types (`code` assignable to `'include-file-threshold'`, `project` / `configFile` / `includePath` / `includeDirectory` `string`, `includeIndex` / `fileCount` / `fileThreshold` `number`); and with `// @ts-expect-error` lines in the file's style: an assignment to a field of a record (e.g. `fileCount`), an assignment to `workspace.warnings`, and a mutation of the list (`warnings.push(...)`). Each `@ts-expect-error` must be needed (an unused one fails `tsc`).
- Gate (class), reachable by this commit alone: `npm run build` and `npm run lint` green (the lint includes the type contract above: export of `WorkspaceWarning`, field types, readonly record, readonly property and readonly list); released workspace, discovery, CLI and validation tests pass unchanged (ИНВ-5). Behaviour classes for Stage 4: record ⇔ N > T per (project, include position) with all eight fields (US-1, ИНВ-1); N = files of the walk regardless of `exclude`, membership and the root walk, bounded by `maxDepth` and the skipped names (US-3, ИНВ-2); default threshold 30 (ИНВ-3); LikeC4 order on the spike fixtures and the `a` / `a/z` pair with ids `store` / `store-1` unchanged (US-2, ИНВ-4, SC-001); the sort key of a prefix folder whose URI path ends with the separator (volume root, `/c:/`) still orders the nested folder first, and the POSIX root key stays `/`; N equals `included.length` without I/O beyond the base (D1); every no-record case of US-4 and the parity boundary of US-3 (SC-002); equality with the base bc2f1e5 on projects, ids, files, sources, errors, reads, writes and validation (ИНВ-5, SC-004); frozen and stable under `select`, `bind`, writes and `validateModel` (ИНВ-6).

#### Тесты
- строка 1 матрицы: SC-001, US-1, US-2, US-3, ИНВ-1, ИНВ-2 (фикстура ws1 спайка): `fromDirectory` на ws1 (скрипт `native-threshold-fixture.sh` литералами) — `warnings` равен литералу из пяти записей со всеми восемью полями, в этом порядке: alpha `../shared` (индекс 0, каталог `shared`, 4/2), beta `../shared` (0, `shared`, 4/3), gamma `../shared` (0, `shared`, 3/1), gamma `../shared/` (1, `shared`, 3/1), gamma `../edge` (2, `edge`, 2/1); `configFile` — `<проект>/likec4.config.json`; записи для alpha `../missing` (индекс 1) нет. Краснеет, если механизма нет; если N считается после `exclude` (beta 3 ≤ 3 — записи нет); если не соблюдён `maxDepth` (gamma 4); если повтор пути схлопнут или ключуется по пути без проекта (alpha/beta, gamma 0/1); если `includePath` нормализован (`../shared/` → `../shared`); если сравнение нестрогое. Образец `tests/workspace/project-discovery.test.ts` (помощник `disk`); не даёт: порядка папок, где регистрация и папки расходятся (строка 4) · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 2 матрицы: SC-001, US-2, US-3, ИНВ-2 (ws2 без симлинка): ws2 (скрипт `native-threshold-order-fixture.sh` без `ln -s`) — `warnings` равен литералу: inner `../../lib` (0, `lib`, 2/1), outer `../lib` (0, `lib`, 2/1), outer `.` (1, `a`, 3/1), zed `../lib` (0, `lib`, 2/1) — порядок и N/T наблюдены на LikeC4 1.60.0 (спайк, факт 3). Краснеет, если N считается по принадлежности (outer `.` без `a/b/m.c4` даст 2), если префикс `a` идёт раньше вложенной `a/b` (лексический порядок ключей или папок). Порядок регистрации и порядок по id здесь совпадают с порядком LikeC4 — их различает строка 4. Образец `tests/workspace/project-discovery.test.ts` (W03: include вложенного каталога); не даёт: счёта include-пути · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 3 матрицы: SC-001, SC-002, US-4, ИНВ-3, edge «N = T», «N = T + 1», «порог по умолчанию 30» (ws3): ws3 (скрипт `native-threshold-equal-fixture.sh`) — `warnings` равен литералу из одной записи fallback `../many` (0, `many`, 31/30, `configFile` `dflt/likec4.config.json`); у equal (2/2) записи нет. Краснеет, если сравнение `>=` (запись equal), если порог по умолчанию не 30 или берётся сырой `config.include.fileThreshold` (undefined — записи fallback нет или `fileThreshold` не 30). Образец `tests/workspace/project-discovery.test.ts`; не даёт: границ схемы порога (строка 12) · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 4 матрицы: SC-001, US-2, ИНВ-4 (одноимённые `a` / `a/z`): `a/likec4.config.json` `{name:"store", include:{paths:["../shared"], fileThreshold:1}}`, `a/z/likec4.config.json` `{name:"store", include:{paths:["../../zz","../../aa"], fileThreshold:1}}`, по 2 файла в `shared`, `zz`, `aa`. Литералы: `projects` id в порядке `store` (`a`), `store-1` (`a/z`), `default` — как до изменения; `select('store').root` = `a`; `warnings` — store-1 `../../zz` (0, `zz`), store-1 `../../aa` (1, `aa`), store `../shared` (0, `shared`). Разводить нельзя: id и порядок записей в одной загрузке — отказ живёт ровно в их связке. Краснеет, если записи идут в порядке регистрации или по пути конфига (store первым), по лексическому ключу workspace (`a` раньше `a/z`), если сортировка меняет id или список проектов, если внутри проекта порядок не объявленный (сортировка по каталогу даст `aa` раньше `zz`). Образец `tests/workspace/project-discovery.test.ts` (W04: суффиксы id); не даёт: порядка записей · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 5 матрицы: ОСТ-P1, ИНВ-4 (ключ папки-префикса с завершающим разделителем): прямой вызов экспортируемого `compareProjectFolders` из `src/workspace/registry.ts` (его зовёт `discover()`) на кандидатах с `physicalPath`: `/c:/` против `/c:/z` — вложенная первой (знак результата > 0 для пары (префикс, вложенная)); `/w/a` против `/w/a/z` — вложенная первой; `/` против `/z` — `/` первым (ключ корня POSIX остаётся `/`, правило LikeC4); `/w/app2` против `/w/app10` — естественное сравнение, `app2` первым; у каждой пары `key` кандидатов упорядочены лексически противоположно ожидаемому знаку. Эталон — знаки, выведенные из `ProjectsManager.compareUri` LikeC4 1.60.0 (`compareNaturalHierarchically('/', true)` над `withoutTrailingSlash(path)`), литералы. Краснеет, если завершающий `/` не снят (`/c:/` раньше `/c:/z`), если ключ — ключ workspace или путь конфига, если сравнение лексическое. Образец — нет (новый шов); не даёт: реального тома Windows — путь вида `/c:/` на POSIX моделирует его ключ · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 6 матрицы: US-3, ИНВ-2, edge «Include `.` в корне» (что входит в N): проект в корне workspace (`.likec4rc` `{name:"top", include:{paths:["."], fileThreshold:1, maxDepth:2}}`) и проект `z/.likec4rc` `{name:"zed", include:{paths:["."], fileThreshold:1}}` с 2 файлами; в дереве файлы `.c4`, `.likec4`, `.like-c4` (считаются), `.txt` и `.json` (не считаются), файлы в дочерних `node_modules`, `.git`, `.svn`, `.yarn`, `.pnpm` (не считаются), файл на глубине 3 (не считается), файлы проекта `z` и исключённые `exclude` проекта `top` (считаются). `warnings` — литерал из двух записей: zed (0, `.`, каталог `z`, 2/1), затем top (0, `.`, каталог `''`, `fileCount` — литерал числа считаемых файлов, включая файлы `z`). Краснеет, если считаются все файлы или все расширения, если пропускаемые каталоги или файлы глубже `maxDepth` входят в N, если исключённые или чужие файлы вычтены, если каталог корня — `.` вместо `''`, если папка корня workspace идёт раньше вложенной `z`. Образец `tests/workspace/project-discovery.test.ts` (W01: пропускаемые каталоги); не даёт: счёта include-пути · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 7 матрицы: US-3 граница паритета, SC-002, edge «Include-путь в пропускаемый каталог или ссылка на него», «дочерняя ссылка за границу workspace»: параметризованно, у каждого проекта `fileThreshold:1`: include `../node_modules/lib` (по записанному пути), include `../vendor`, где `vendor` → `node_modules/lib` (физически через ссылку) — записи нет, `sources` и `files` проекта такие же, как у того же дерева без этого include-пути; include `../shared`, где в `shared` 2 файла, дочерняя ссылка `shared/dep` → `node_modules/pkg` (3 файла) и дочерняя ссылка `shared/ext` → каталог вне workspace — запись с `fileCount` 2, загрузка успешна. Краснеет, если стартовый каталог в пропускаемом обходится или считается (N > 0), если поддерево ссылки в пропускаемый каталог или ссылка наружу считаются (N 5), если наружная ссылка роняет загрузку. Образец `tests/workspace/project-discovery.test.ts` (W01: ссылка `vendor` на `node_modules`); не даёт: счёта · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 8 матрицы: US-4, SC-002 (нет записи): параметризованно — проект без `include` с 40 файлами в своей папке; проект с include `["."]` без `fileThreshold` и ровно 30 файлами в своей папке (N = порогу по умолчанию); каталог без конфигов с 40 файлами в корне; include-путь не существует (`../absent`) при `fileThreshold:1`. В каждом случае загрузка успешна и `warnings` — пустой массив. Краснеет, если неявный проект или собственная папка проекта проверяются по порогу, если отсутствующий путь даёт запись с N = 0 или роняет загрузку. Образец `tests/workspace/project-config.test.ts` (W08: отсутствующий include); не даёт: `warnings` · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 9 матрицы: US-6, D4, SC-002 (переданные файлы): `fromFiles` с конфигом `{name:"p", include:{paths:["../shared"], fileThreshold:1}}` и тремя переданными файлами `shared/*.c4` — `warnings` равен `[]`, при этом `select('p').files` содержит файлы `shared` (include действует на состав). Краснеет, если записи считаются по переданным файлам include-пути или у `fromFiles` нет поля. Образец `tests/workspace/project-discovery.test.ts` (W02: одно дерево с диска и переданное); не даёт: `warnings` · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 10 матрицы: ИНВ-6, D5, US-2 (выбор проекта), D2: на дереве с записями — `warnings` заморожен (`Object.isFrozen` у массива и у каждой записи, присваивание поля в strict-режиме бросает); после добавления на диск файлов в include-каталог (новый N больше прежнего) вызовы `select(p)` для каждого проекта, `bind(p)` с записью через мутатор и `serialize()`, `validateModel()` и `validateModel({project})` оставляют `workspace.warnings` тем же объектом (`toBe`) и равным литералу до вызовов; новая `fromDirectory` того же каталога даёт новый N. За загрузку и вызовы ни `process.stdout.write`, ни `process.stderr.write`, ни `console.warn`/`console.log` не вызваны. Краснеет, если `warnings` — геттер с пересчётом или пересчитывается при `bind`/`validateModel`, если массив или записи изменяемы, если библиотека печатает предупреждение. Образец `tests/workspace/project-discovery.test.ts` (W04: `select`/`bind`); не даёт: заморозки и повторного обхода · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 11 матрицы: ИНВ-5, SC-004 (на том же входе — как без записей): деревья-близнецы A и B с одинаковыми конфигами и файлами, B дополнительно содержит в include-каталоге файлы, исключённые `exclude` проекта, так что в A N ≤ T, в B N > T. `warnings` A = `[]`, B — одна запись; `projects` (id, name, root, configFile, config, files, editableFiles), `sources`, `bind(p).serialize()`, результат и `serialize()` одной записи через `bind(p)`, `validateModel()` у A и B равны. Краснеет, если подсчёт меняет состав, источники, конфиг, результаты записи или валидации. Образец `tests/workspace/project-discovery.test.ts` (W02: равенство двух загрузок); не даёт: записей · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 12 матрицы: US-4 «загрузка завершилась ошибкой», ИНВ-5, контракт «Конфиг `include.fileThreshold`», edge «Ошибка конфига любого проекта»: параметризованно — (а) проект p с N > T и проект q с `fileThreshold` 0, 10001, 2.5 — `fromDirectory` отклоняется `WorkspaceConfigError` с `file` конфига q и `field` `include.fileThreshold`; (б) проект p с N > T и проект q, чей include-путь — файл, — отклонение с тем же `name`, `file`, `field` и `message`, что у дерева без проекта p (близнец). Пограничные `fileThreshold` 1 и 10000 принимаются (при N 2 и 1 — запись и нет записи). Краснеет, если порог из `normalizeInclude` подменяет отказ значением 30, если отказ сменился или загрузка частично отдаёт записи. Образец `tests/workspace/project-config.test.ts` (W08: `rejects.toMatchObject` с `file`/`field`); не даёт: `fileThreshold` · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 13 матрицы: US-1 «значения SDK не экранируются», edge «Имя каталога с управляющими символами»: include-каталог с именем, содержащим `\n`, `\t`, `\u001b`, `\u0085`, `\u2028` и `\\`, и проект с `name`, содержащим `\n`, — `includeDirectory`, `includePath` и `project` записи равны исходным строкам посимвольно (литерал). Краснеет, если SDK экранирует или нормализует значения. Образец `tests/workspace/project-discovery.test.ts`; не даёт: имён с управляющими символами · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- строка 14 матрицы: D1, «Значимые НФ-ограничения» (без дополнительного ввода-вывода): шпионы на `fs.readdirSync`, `fs.lstatSync`, `fs.realpathSync.native`, `fs.readlinkSync`, `fs.readFileSync` (`syncBuiltinESMExports`); один и тот же каталог загружается дважды — с конфигом `fileThreshold:1000` (записи нет) и `fileThreshold:1` (запись есть, текст конфига переписан между загрузками) — последовательности путей вызовов каждого шпиона равны; в каждой загрузке `readdirSync` не вызван дважды для одного каталога и `readFileSync` не вызван для include-файла, не вошедшего в `sources`. Краснеет, если счёт — отдельный проход по диску (повтор `readdirSync` или чтение лишних файлов), если подсчёт выполняется только при превышении порога. Образец `tests/workspace/project-config.test.ts` (`observeContentReads`); не даёт: сравнения с базой bc2f1e5 — отдельный проход через тот же кэш `entries` без `lstat`/`realpath` не виден · unit · `tests/workspace/include-threshold.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-15.75/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- Do not change the order of the include loop, the walk (`WorkspacePaths.walk`), `locateDirectory`, membership, `exclude`, registration order or ids, or any refusal (scope «НЕ входит»: «изменение правил состава проекта, обхода, отказов по путям и валидации конфига»).
- No console output from the library (D2); no other LikeC4 startup warning (overlapping include paths — out of scope).
- No new field on `WorkspaceProject` and no change to its JSON (CLI `list-projects --json` must stay byte-equal).
- No CLI change (T002); no documentation (T003).

#### Зависимости
- ждёт (закрываются раньше): —
- блокирует: `T002` «CLI prints one stderr line per workspace warning after a directory load», `T003` «Threshold warning in the library and CLI guides, README, coverage matrix and CHANGELOG»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-include-threshold` «Include fileThreshold warning in discovery, SDK, CLI and guides» · задача 1 из 3

#### Источники
- требования: docs/plan/lc4m-15.75/spec.md (US-1, US-2, US-3, US-4, US-6, Архитектурный обзор, Edge-кейсы, Success criteria, Clarifications) + нормативное ядро: ИНВ-1 … ИНВ-6
- план: docs/plan/lc4m-15.75/plan.md#T001
- нужно шире — открывай по ходу: docs/plan/lc4m-15.75/spikes/native-threshold-1.60.md (native facts and fixtures); `@likec4/language-server` 1.60.0 `dist/workspace/ProjectsManager.mjs` (`compareUri`, `ensureProjectsOrder`, `getAllIncludePaths`) and `dist/workspace/WorkspaceManager.mjs` (`scanProjectIncludePaths`) in node_modules; `src/workspace/paths.ts` · `WorkspacePaths.walk`

ждёт: —
блокирует: `T002` «CLI prints one stderr line per workspace warning after a directory load», `T003` «Threshold warning in the library and CLI guides, README, coverage matrix and CHANGELOG»

### 2. `T002` «CLI prints one stderr line per workspace warning after a directory load» · feature · P1

#### Контекст
The CLI half of the include `fileThreshold` warning (US-5, D3, D5, D6, ИНВ-5, SC-003): every command that loads `--dir` prints each `LikeC4Workspace.warnings` record (T001) as one physical stderr line right after the successful load, through the one helper all these commands already call. stdout, JSON, exit codes and written files do not change.

### US-5 — CLI показывает предупреждение (P1)

- **Приёмка**: Дано каталог из US-1. Когда любая команда CLI успешно загружает этот каталог. Тогда каждое предупреждение печатается одной физической строкой в stderr при этой загрузке, в порядке US-2, с префиксом `Warning: [include-file-threshold]`, проектом, каталогом include относительно workspace (корень — `.`, как в остальном выводе CLI), N, T и подсказкой про `include.fileThreshold` / `include.maxDepth`. Управляющие символы в именах (перевод строки и другие) выводятся экранированными, так что строка остаётся одной; значения SDK не экранируются. По сравнению с поведением до изменения (база bc2f1e5) на том же входе — те же каталог, конфиги, файлы и аргументы — единственная прибавка: эти строки stderr. stdout, схема JSON, код выхода, записанные файлы и отказы записи не меняются. Строки печатаются и тогда, когда команда после загрузки завершается ошибкой. Команда, которая отказывает до загрузки каталога или чья загрузка отказывает, строк не печатает. Команда загружает каталог один раз и печатает каждую запись один раз.

| id | Решение | Основание |
|---|---|---|
| D1 | Предупреждение рождается на стадии обхода include-путей в directory discovery, по тому же обходу, что даёт состав проектов. Отдельного прохода по диску нет. Где обход мутатора отказывает, записи нет; где он не входит в стартовый каталог, N = 0 и записи нет; где он пропускает поддерево, которое LikeC4 обходит, N — число остальных найденных файлов (граница паритета US-3). | Стадия LikeC4 — `scanProjectIncludePaths` при старте; обход мутатора совпадает с LikeC4 по глубине и пропуску обычных дочерних каталогов по имени (спайк, раздел «Mutator comparison»). |
| D2 | Предупреждение — данные загруженного workspace: `LikeC4Workspace.warnings`, неизменяемый список записей `WorkspaceWarning`, часть снимка. Библиотека в консоль не пишет. | Решение координатора Q1. |
| D3 | CLI при каждой успешной загрузке каталога печатает одну физическую строку stderr на запись (управляющие символы экранированы): префикс `Warning: [include-file-threshold]`, проект, каталог относительно workspace, N, T и подсказка про `include.fileThreshold` / `include.maxDepth`. stdout, схема JSON и код выхода не меняются. | Решение координатора Q2 («одна строка stderr на предупреждение»). |
| D4 | `LikeC4Workspace.fromFiles` даёт пустой `warnings`; CLI без загрузки каталога предупреждений не печатает. | Решение координатора Q3. |
| D5 | `warnings` — все предупреждения загрузки, независимо от `--project`, `select`, `bind(project)`. Смена привязки и валидация не сканируют заново и не создают предупреждений повторно. | Решение координатора Q4. |
| D6 | Машинный код записи — `include-file-threshold`; тесты и потребители опираются на код и поля, не на текст. | `TEST_GUIDELINES.md` §5: точный текст не контракт. |

### Точки интеграции и контракты

| Поверхность | Контракт | Совместимость |
|---|---|---|
| SDK `LikeC4Workspace` (из каталога) | новое чтение списка предупреждений; поля записи: код, проект (точный id), файл конфига (путь относительно workspace), индекс include-пути с нуля, путь как записан в конфиге (значение автора, относительность не гарантирована), каталог include относительно корня workspace (корень — пустая строка), N, T | аддитивно; существующие поля и методы не меняются |
| SDK `LikeC4Workspace` (из файлов) | то же чтение, всегда пусто | аддитивно |
| CLI, команды с каталогом (чтения, записи, `apply`, `validate`) | одна физическая строка stderr на запись после успешной загрузки, с кодом `[include-file-threshold]` | на том же входе stdout, JSON, коды выхода и записанные файлы не меняются |
| Экспорт пакета | тип записи предупреждения | аддитивно |
| Конфиг `include.fileThreshold` | значение валидируется схемой LikeC4 1.60.0 (целое 1..10000), отказ — как сейчас, с полем конфига | без изменений |

### Ключевые инварианты

- **ИНВ-1** Одна пара (проект, позиция include-пути), прошедшая обход, даёт не больше одной записи; запись есть ⇔ N > T.
- **ИНВ-2** N равно числу файлов, которые обход этого include-пути вернул при этой загрузке; запись не зависит от `exclude`, принадлежности и других include-путей.
- **ИНВ-3** T — нормализованный порог проекта: авторское значение или 30, если не задано.
- **ИНВ-4** Порядок записей — порядок LikeC4 по папкам проектов, затем по позиции include-пути (US-2); он не зависит от порядка регистрации и стабилен между загрузками одного и того же дерева.
- **ИНВ-5** На одном и том же входе (каталог, конфиги, файлы, аргументы) поведение совпадает с базой bc2f1e5 во всём, кроме самих записей и строк stderr CLI: состав и id проектов, файлы, источники, результаты чтений, записей и валидации, stdout, схема JSON, коды выхода.
- **ИНВ-6** Записи неизменяемы и принадлежат снимку: правки через привязанный мутатор, смена привязки, `select` и валидация их не меняют и не сканируют диск заново; только новая загрузка каталога считает заново.

#### Сделать
- src/cli/files.ts: `loadWorkspace(dir: string, stderr: CliWriter): Promise<LikeC4Workspace>` (`import type { CliWriter } from './program.js'`, as `operation-commands.ts` imports `CliIO`): unchanged directory check and `LikeC4Workspace.fromDirectory`; after it resolves, write one line per `workspace.warnings` record, in that order, then return the workspace. A load that throws prints nothing (the error reaches the caller as now). JSDoc updated.
- src/cli/files.ts: a module-local line formatter, exactly `Warning: [include-file-threshold] Loaded <fileCount> files from include path <dir> (project: <project>) (threshold: <fileThreshold>). Large include directories may slow workspace loading. Consider adjusting "include.fileThreshold" or "include.maxDepth" in the project configuration.` followed by `\n`; `<dir>` is `includeDirectory`, `.` when it is `''`; `<dir>` and `<project>` pass through a module-local escape that writes each code point of Unicode category `Cc` (`/\p{Cc}/u`) and U+2028 / U+2029 as `\u` + four lowercase hex digits and leaves every other character (backslash included) as is. Only workspace-relative values appear (no absolute host path, «Значимые НФ-ограничения»).
- src/cli/program.ts (`apply`), src/cli/operation-commands.ts (operation commands), src/cli/validate-command.ts (`validate`), src/cli/read-commands.ts (`list-projects`, `get-project-config`, the read commands of `READ_COMMANDS`): pass `io.stderr` to `loadWorkspace`. Each command keeps its single call at its current place (so `apply` still parses the mutations file first, read commands still check a view selector first: a refusal before loading prints no line). No other change in these files.
- Gate (class), reachable by this commit alone: `npm run build` and `npm run lint` green; released CLI tests pass unchanged (inputs without large includes print no new line). Behaviour classes for Stage 4: for each loading point (reads, `list-projects`, `get-project-config`, operation commands, `apply`, `validate`), in each output mode and with each selector that command supports (text, and `--json` only where the command has it — `apply` has none; `--project` only where the command has it — `list-projects` has none), on the same input as base bc2f1e5 — stdout, exit code and written files equal, stderr equal plus exactly the record lines, one physical line each, in SDK order, before any later error line; a failure after loading keeps the lines; a refusal before loading or a failing load prints none — including an option the command does not support (e.g. `apply --json`, `list-projects --project`), which commander refuses before loading with the base stderr; where `--project` exists, the selection does not change the lines (D5); a name with a line feed or another control character stays one line, while the SDK value keeps the raw character; root include printed as `.`.

#### Тесты
- строка 15 матрицы: ОСТ-P2, SC-003, US-5, ИНВ-5, D3, D6 (каждая точка загрузки, успешная команда): деревья-близнецы A (записей нет) и B (= A плюс исключённые файлы в include-каталогах; записи store-1, затем store — порядок строки 4). Для каждого вызова на A и на B: `list-projects` (текст, `--json`); `get-project-config --project store-1` (текст, `--json`); `list-elements --project store` (текст, `--json`); `get-element --project store --id <есть>` (текст, `--json`, `--source`); `get-view --project store` с верным селектором вида; `add-element --project store` (на месте и с `--output`, текст и `--json`); `apply --project store` (`--in-place` и `--output`); `validate` (без `--project` и с `--project store`; текст, `--json`, `--no-layout`). stdout B = stdout A, код выхода равен, записанные файлы деревьев A и B (и каталогов `--output`) совпадают; первые k строк stderr B начинаются с `Warning: [include-file-threshold] `, k = `warnings.length`, i-я содержит id проекта, каталог, N и T i-й записи SDK, а также `include.fileThreshold` и `include.maxDepth`; остаток stderr B = stderr A. Краснеет, если какая-то точка не печатает или печатает дважды, печатает в stdout, после результата, не в порядке SDK, меняет код выхода или запись. Образец `tests/cli/cli-project-reads.test.ts` (помощник `invoke`); не даёт: сравнения близнецов, строк предупреждений · unit · `tests/cli/cli-include-threshold.test.ts` · new · волна
- строка 16 матрицы: ОСТ-P2, SC-003, US-5 (отказ после загрузки, до и в загрузке), близнецы строки 15. После загрузки — stderr B = k строк предупреждений + stderr A, код и stdout равны: `get-project-config` без `--project`; любая точка с `--project absent`; `get-element --id absent`; `apply` без `--output` и `--in-place`; `add-element` с занятым id (файлы не записаны); `validate` модели с ошибкой (строки записей после строк предупреждений, код 1); `validate` дерева, где все источники исключены (строка `No LikeC4 files…` после предупреждений). До загрузки — stderr B = stderr A без строк предупреждений: `apply` с неверным файлом мутаций; `get-view` с неверным селектором вида; `add-element` с неразбираемым значением флага; отказы commander `apply --json`, `list-projects --project store`, команда без `--dir`. В загрузке — то же: `--dir` не существует; близнецы A и B с добавленным в оба проектом `fileThreshold:0` (`validate`, `list-projects`). Краснеет, если строки печатаются до проверок, идущих раньше загрузки, если отказ загрузки печатает частичные строки, если строки теряются или печатаются после ошибки. Образец `tests/cli/cli-program.test.ts` (отказы commander, row 5); не даёт: строк предупреждений · unit · `tests/cli/cli-include-threshold.test.ts` · new · волна
- строка 17 матрицы: D5, US-2 «выбор проекта не меняет набор», US-5: на дереве B строки 15 строки предупреждений stderr совпадают между `--project store`, `--project store-1`, `--project default` (проект без записей) и вызовом без `--project` (где он допустим) для `get-project-config`, `list-elements`, `add-element`, `apply`, `validate`. Краснеет, если CLI фильтрует строки по выбранному проекту или печатает только для `bind`-проекта. Образец `tests/cli/cli-project-reads.test.ts` (C01: точный выбор проекта); не даёт: предупреждений · unit · `tests/cli/cli-include-threshold.test.ts` · new · волна
- строка 18 матрицы: US-5, D3, edge «Имя каталога с управляющими символами» (экранирование): фикстура строки 13 через `list-projects` — каждая строка предупреждения содержит ровно один `\n` (завершающий) и ни одного `\r`, `\u2028`, `\u2029`, `\u0085`; каталог и проект выведены с `\u000a`, `\u0009`, `\u001b`, `\u0085`, `\u2028` (четыре строчные шестнадцатеричные цифры), `\\` и не-управляющий символ (`é`, `\u00a0`) — как есть; число строк с префиксом равно `warnings.length`. Краснеет, если экранируется только `\n`, если используется `JSON.stringify` (кавычки, C1 `\u0085` сырым), если цифры прописные, если экранируются обратная косая или обычные символы. Образец — нет; не даёт: — · unit · `tests/cli/cli-include-threshold.test.ts` · new · волна
- строка 19 матрицы: US-5 «корень — `.`», «Значимые НФ-ограничения» (нет абсолютных путей): фикстура строки 6 через `validate` и `list-projects` — строка записи top показывает каталог `.`, ни одна строка предупреждения не содержит абсолютного пути каталога workspace (`resolve(root)` и его `realpath`). Краснеет, если печатается `''`, абсолютный путь include или каталог относительно папки проекта. Образец `tests/cli/cli-project-reads.test.ts`; не даёт: предупреждений · unit · `tests/cli/cli-include-threshold.test.ts` · new · волна
- строка 20 матрицы: SC-001 через CLI, US-5 «каждая запись один раз, в порядке US-2»: ws1 строки 1 через `list-projects --dir` — ровно пять строк с префиксом, порядок проектов и N/T — литерал строки 1 (alpha 4/2, beta 4/3, gamma 3/1, gamma 3/1, gamma 2/1), повтор пути gamma даёт две строки; код 0. Краснеет, если CLI склеивает одинаковые строки, теряет повтор пути или переупорядочивает. Образец `tests/cli/cli-project-reads.test.ts` (помощник `invoke`); не даёт: предупреждений · unit · `tests/cli/cli-include-threshold.test.ts` · new · волна
- разбор строк: docs/plan/lc4m-15.75/tests-rationale.md

#### Acceptance
- сборка зелёная. Каждая своя строка матрицы (раздел `## Тесты` либо строки в «Сделать») реализована в названном файле и собирается вместе с тестовыми проектами; по задаче тесты не гоняются. Результат строк — числа отчёта (выполнено / пропущено / упало) из прогона набора уровня `волна`, который исполнитель гонит один раз в конце волны; прогон с нулём выполненных не зелёный. В причину закрытия — таблица `строка матрицы → тест (файл::имя)`, числа — в отчёт волны.
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No change to stdout, JSON shapes, exit codes, error texts, write preparation or the order of checks before loading (ИНВ-5).
- No new CLI option to silence or reformat warnings; no warnings for in-memory inputs (the CLI has none).
- Do not read or recompute counts in the CLI: print the SDK records only (D2, D5).
- No documentation (T003).

#### Зависимости
- ждёт (закрываются раньше): `T001` «WorkspaceWarning records from the include walks of directory discovery»
- блокирует: `T003` «Threshold warning in the library and CLI guides, README, coverage matrix and CHANGELOG»

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-include-threshold` «Include fileThreshold warning in discovery, SDK, CLI and guides» · задача 2 из 3

#### Источники
- требования: docs/plan/lc4m-15.75/spec.md (US-5, Архитектурный обзор: D3, D5, D6, Точки интеграции и контракты, Значимые НФ-ограничения, SC-003) + нормативное ядро: ИНВ-5
- план: docs/plan/lc4m-15.75/plan.md#T002
- нужно шире — открывай по ходу: `src/cli/program.ts` · `CliWriter`, `CliIO`; `src/cli/read-commands.ts` · `addReadCommand` (view selector checked before loading)

ждёт: `T001` «WorkspaceWarning records from the include walks of directory discovery»
блокирует: `T003` «Threshold warning in the library and CLI guides, README, coverage matrix and CHANGELOG»

### 3. `T003` «Threshold warning in the library and CLI guides, README, coverage matrix and CHANGELOG» · task · P3

#### Контекст
User documentation of the include `fileThreshold` warning (scope «документация: руководства по библиотеке и CLI, матрица покрытия, CHANGELOG»): the SDK list of T001 (US-1 … US-4, US-6) and the CLI line of T002 (US-5, D3), with the parity boundary of US-3 next to the other walk boundaries, written by the same executor after T001 and T002.

**Входит**
- предупреждение `include-file-threshold` при загрузке каталога (directory discovery);
- его структурированный контракт в SDK и строка в CLI;
- документация: руководства по библиотеке и CLI, матрица покрытия, CHANGELOG.

**НЕ входит**
- другие стартовые предупреждения LikeC4: пересечение include-пути с папкой или include-путём другого проекта — отдельные сообщения `ProjectsManager`, у них нет задачи в этом прогоне;
- предупреждения редактора (workspace exclude из настроек IDE) — в мутаторе такого источника нет;
- изменение правил состава проекта, обхода, отказов по путям и валидации конфига;
- задачи группы 07 A, B, D; изменения upstream.

**Осознанно отложено** — нет.

### US-3 — счёт как в LikeC4 (P1)

- **Приёмка**: N — число файлов с расширением LikeC4, которые даёт обход include-пути при загрузке, до применения `exclude` проекта и правил принадлежности. Файлы, исключённые `exclude` проекта, принадлежащие папке другого проекта или уже найденные обходом корня workspace, в N входят. Каталоги, которые обход пропускает, и файлы глубже `maxDepth` в N не входят.
- **Граница паритета**: N считается только по обходу мутатора. Include-путь, чей стартовый каталог (по записанному пути или физически, через ссылку) лежит внутри пропускаемого каталога (`node_modules`, `.git`, `.svn`, `.yarn`, `.pnpm`), мутатор не обходит: N = 0, записи нет, состав источников как сейчас. LikeC4 1.60.0 такой каталог обходит и может предупредить — это осознанное расхождение, оно документируется вместе с остальными границами обхода. Так же дочерняя ссылка, чья физическая цель лежит в пропускаемом каталоге: мутатор её поддерево не обходит, LikeC4 обходит по имени ссылки; N — число остальных файлов, найденных обходом мутатора, и запись есть, если оно больше T. Если одна авторская строка include разрешается мутатором и LikeC4 в разные стартовые каталоги (пример Windows в edge-кейсах), N и каталог записи — по разрешению мутатора.

### US-5 — CLI показывает предупреждение (P1)

- **Приёмка**: Дано каталог из US-1. Когда любая команда CLI успешно загружает этот каталог. Тогда каждое предупреждение печатается одной физической строкой в stderr при этой загрузке, в порядке US-2, с префиксом `Warning: [include-file-threshold]`, проектом, каталогом include относительно workspace (корень — `.`, как в остальном выводе CLI), N, T и подсказкой про `include.fileThreshold` / `include.maxDepth`. Управляющие символы в именах (перевод строки и другие) выводятся экранированными, так что строка остаётся одной; значения SDK не экранируются. По сравнению с поведением до изменения (база bc2f1e5) на том же входе — те же каталог, конфиги, файлы и аргументы — единственная прибавка: эти строки stderr. stdout, схема JSON, код выхода, записанные файлы и отказы записи не меняются. Строки печатаются и тогда, когда команда после загрузки завершается ошибкой. Команда, которая отказывает до загрузки каталога или чья загрузка отказывает, строк не печатает. Команда загружает каталог один раз и печатает каждую запись один раз.

### Точки интеграции и контракты

| Поверхность | Контракт | Совместимость |
|---|---|---|
| SDK `LikeC4Workspace` (из каталога) | новое чтение списка предупреждений; поля записи: код, проект (точный id), файл конфига (путь относительно workspace), индекс include-пути с нуля, путь как записан в конфиге (значение автора, относительность не гарантирована), каталог include относительно корня workspace (корень — пустая строка), N, T | аддитивно; существующие поля и методы не меняются |
| SDK `LikeC4Workspace` (из файлов) | то же чтение, всегда пусто | аддитивно |
| CLI, команды с каталогом (чтения, записи, `apply`, `validate`) | одна физическая строка stderr на запись после успешной загрузки, с кодом `[include-file-threshold]` | на том же входе stdout, JSON, коды выхода и записанные файлы не меняются |
| Экспорт пакета | тип записи предупреждения | аддитивно |
| Конфиг `include.fileThreshold` | значение валидируется схемой LikeC4 1.60.0 (целое 1..10000), отказ — как сейчас, с полем конфига | без изменений |

#### Сделать
- docs/guides/library.md: a `### Include file threshold warnings` subsection after `### Discovery and membership` — `workspace.warnings` (`readonly WorkspaceWarning[]`) with the eight fields and their meaning (contract table of docs/plan/lc4m-15.75/plan.md), a short example reading it; when a record exists (N > T per project and include position, N counted by the include walk before `exclude` and membership, bounded by `maxDepth` and the skipped directories, default threshold 30); order (projects by folder as LikeC4 — a nested folder before its prefix — then declared position; repeated and shared paths give separate records; ids unchanged); the no-record cases of US-4 and `fromFiles` (US-6); loaded once per load, unchanged by `select`, `bind`, writes and `validateModel`; the library prints nothing; the parity boundary of US-3 (start directory in a skipped directory or a child link into one, Windows `\repo\shared`) stated next to the scan sentence of `### Discovery and membership`.
- docs/guides/cli.md: a `### Include threshold warnings` subsection in `## Files` before `### Apply a configured overlay` — every command that loads `--dir` prints one stderr line per record after a successful load, the line form with an example, `.` for the workspace root, control characters escaped, stdout, `--json`, exit codes and written files unchanged, printed also when the command then fails, not printed when the command fails before or during loading, independent of `--project`; one sentence in `## validate` that a warning line on stderr is not a validation record and does not change the exit code.
- docs/README.md: the «Discover projects, inspect configuration or select an exact project» row also links the new library subsection.
- docs/likec4-coverage.md: row «Config `include` (`paths`, `maxDepth`, `fileThreshold`) and `exclude`» — replace «The effective config preserves an authored `fileThreshold` as data. The mutator does not emit the native threshold warning.» by the warning (`LikeC4Workspace.warnings`, CLI stderr line) and the parity boundary of US-3 with a link to the library subsection; status stays `partial`; every `<!-- grammar-hash: … -->` comment unchanged.
- README.md: in the «Workspace validation …» bullet replace «Configured include thresholds are retained as data» and «Threshold warnings remain pending.» by one sentence that directory loading reports include threshold warnings through `LikeC4Workspace.warnings` and on CLI stderr.
- CHANGELOG.md, under `## [Unreleased]`, `### Added`: directory loading reports LikeC4's include `fileThreshold` warning in `LikeC4Workspace.warnings` and as a CLI stderr line, with a guide link, listing lc4m-15.75 and the full Skein IDs of the subtasks delivering it (T001, T002 and this task), checked against the actual Skein subtasks of the group when the entry is written. Style of the existing entries.
- Gate (class): `npm run lint` green (the coverage check over the edited row); every field, order rule, no-record case, the parity boundary and the CLI line form of the contract appear in the guides; every new or changed link resolves to an existing heading.

#### Acceptance
- сборка зелёная + смоук (беглая самопроверка).
- ожидаемо красные — красные тестовые файлы, которыми владеет не эта задача (незакрытая тест-задача или другая задача реализации), перечисляются в причине закрытия с владельцем: строки `fix`, ждущие эту задачу (обязательный минимум), и предусмотренная матрицей адаптация чужого `fix`-ожидания к изменённому контракту. Закрытие требует только сборки и таблицы `строка → тест`. Стоп по новому красному — в прогоне набора конца волны: новое красное вне списка, причина которого не дефект кода задачи, — СТОП и доклад; чужой файл сломан, а строки `fix` на него нет → дефект матрицы: СТОП, ремонт вверх. Чужой файл в той же цели компиляции перестал собираться из-за коммита этой задачи → допустима минимальная правка сборки в этом коммите (сигнатуры, импорты; утверждения не трогать), перечисленная в причине закрытия с пометкой владельцу файла. Существующий тест во встроенном файле приводится в этом же коммите.

#### Не делать / границы
- No code changes; no new guide file.
- Do not document behaviour outside the spec (no other LikeC4 startup warning, no option to silence warnings).
- Do not change `grammar-hash` comments; do not write task journals into AGENTS.md.

#### Зависимости
- ждёт (закрываются раньше): `T001` «WorkspaceWarning records from the include walks of directory discovery», `T002` «CLI prints one stderr line per workspace warning after a directory load»
- блокирует: —

#### Затрагиваемые репо
- likec4-mutator

#### Группа
- поток likec4-mutator · узел `G-include-threshold` «Include fileThreshold warning in discovery, SDK, CLI and guides» · задача 3 из 3

#### Источники
- требования: docs/plan/lc4m-15.75/spec.md (Scope, US-1 … US-6, Точки интеграции и контракты, Edge-кейсы) + нормативное ядро: US-3 (граница паритета), US-5
- план: docs/plan/lc4m-15.75/plan.md#T003
- нужно шире — открывай по ходу: `scripts/grammar-rules.ts` (row format); docs/plan/lc4m-15.32.5/coverage-audit.md (row «Config include»)

ждёт: `T001` «WorkspaceWarning records from the include walks of directory discovery», `T002` «CLI prints one stderr line per workspace warning after a directory load»
блокирует: —
