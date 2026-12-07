# Критика плана authored LikeC4 extensions · lc4m-57 · круг 1

Проверены `docs/plan/lc4m-57/plan.md` и источник истины `docs/plan/lc4m-57/spec.md` на закреплённом коммите плана. Основания: lc4m-57, lc4m-15.41, lc4m-15.42, lc4m-15.43, lc4m-15.46, lc4m-15.48, feasibility record и текущий код. Отдельно проверены FOR-PLAN, доказуемость contribution sets и physical bindings, потоки и зависимости, локальный patch, SDK/CLI/batch и границы прежних операций.

Работа выполнена read-only. Тесты, сборка и линт по условию поручения не запускались. Выводы ниже основаны на чтении кода, а не на новых исполнениях.

## Находки

BLOCKER: 0 · MAJOR: 0 · MINOR: 0.

Must-fix нет. Теги `[SPEC-CONCERN]` и `[USER-DECISION]` не потребовались: замысел спеки не переоткрывался, противоречий между спекой и кодом не найдено.

## Покрытие спеки и владельцы контрактов

| Контракт | Закрытие планом | Проверка реализуемости |
| --- | --- | --- |
| US-1, INV-1, SC-001 | T001 создаёт общий file/occurrence selector и единую нумерацию; T003 публикует `extendedBy.address`; T006 использует адрес для точечных logical writes. | Индексы уже хранят последовательности блоков и CST: `src/query/workspace-index.ts:321-329,347-349`, `src/query/deployment-index.ts:181-195`. Существующий deployment selector задаёт исходную file/ordinal форму: `src/mutator/deployment-ops.ts:476-526`. План прямо запрещает наследовать из этого образца editability и полноту candidate set (`plan.md:20`). |
| US-2, SC-002 | T004 направляет add/move в выбранное тело, сохраняет move pipeline, same-FQN move, no-op после проверок и hierarchy guard; T002 проверяет staged bindings. | Текущий move уже переносит текст, комментарии, делает substitution и переписывает ссылки (`src/mutator/mutator.ts:1532-1618,5895-6104`). Существующий guard различает прежнюю и новую иерархию для relationships и dynamic steps (`src/mutator/mutator.ts:1630-1665`). План отдельно требует unique authored source и не использует прежний no-op refusal как препятствие выбранному телу (`plan.md:77-79`). |
| US-3, INV-4, SC-003 | T005 разрешает implicit source и target из конкретного `ExtendElement`, строит оба направления matching proof и проверяет contribution set staged relationship перед consent. | `DocumentReferenceResolver` действительно добавляет scope `ExtendElement`: `src/query/workspace-index.ts:681-702`. Действующий `extendRelationBlockList` содержит только разрешённые блоки (`src/query/workspace-index.ts:437-453`), поэтому отдельный proof с неопределённостью необходим и задан планом, а не подменён пустым lookup. |
| US-4, INV-3/4/5, SC-004 | T006 добавляет четыре logical operations, локальный editor, shared consent, exact-range removal и независимую проверку match-set transitions. | Metadata helpers уже реализуют first-body patch, удаление patched keys из последующих bodies и сохранение пустого первого body, когда иначе откроется другое значение: `src/mutator/metadata-ops.ts:183-214,291-393`. Staged transaction проверяет документы до публикации (`src/mutator/mutator.ts:5226-5268`). |
| US-5, SC-005 | T007 переиспользует T001 и локальный editor T006 для `updateDeploymentExtend`, не меняя `removeDeploymentExtend`. | Deployment provenance формируется из точных authored blocks (`src/query/deployment-query.ts:307-318`). Owner declaration и extension file разведены T001, поэтому read-only owner не делает editable extension недоступным. |
| US-6, SC-005 | T008 выбирает тело, использует общий namespace, file-scope `instanceOf`, body-scope endpoints и полные staged bindings. | `DeploymentResolver.resolveText` принимает конкретный container, а при `ExtendDeploymentBody` добавляет owner scope (`src/query/deployment-resolver.ts:216-220,374-389`). `endpointText` уже проверяет instance и stepped-into logical element (`src/mutator/deployment-ops.ts:325-375`). План явно передаёт тело, а не header (`plan.md:125`). |
| SC-006 и поверхности | Каждая write-задача включает SDK, descriptor, dispatcher и `MUTATION_FIELDS`; T004 добавляет nested file normalization; verification требует standalone/batch round-trips и live ordinals. | Поля и standalone commands действительно выводятся из общей таблицы (`src/mutations-file.ts:1436-1465`, `src/cli/operation-commands.ts:119-167`). Batch последовательно вызывает общий runner на одном mutator и публикует output только после успешного цикла (`src/cli/program.ts:109-140`). |

INV-2 и INV-6 прослеживаются через T001 и все scenario tasks; INV-5 — через T002 и потребителей. Таблица `Specification traceability` не оставляет висячих US, SC, INV или пунктов FOR-PLAN.

## Доказуемость contribution sets

План правильно разделяет membership и completeness. T005 требует два обратных запроса — relationship → blocks и block → relationships — и запрещает считать effective read index доказательством отсутствия кандидатов (`plan.md:87-93`). Для неопределённого набора предусмотрены отдельная причина и source locations; consent не снимает отказ.

Это соответствует коду: effective matching строится из `resolveExtendRelations` и поэтому не содержит блоки с недоказанными endpoints (`src/query/workspace-index.ts:437-453`). План также называет предел образца `unmodelled.ts`: существующий name inventory не содержит connector, role и scope, необходимые для доказательства (`plan.md:89`). Слепая зона образца не унаследована.

T006 использует proof в обе стороны и для последующего удаления: до и после staging сравниваются surviving blocks, физический сайт блока переносится через edit, отдельно различаются last match removed, match preserved и already unmatched (`plan.md:103-107`). Это закрывает случай, который endpoint-only reference check не видит. Affected consumers прямо включены в INV-5 review той же задачи.

## Physical declaration bindings

T002 опирается на реальные, а не предполагаемые механизмы:

- каталог хранит declaration/import locations и выдаёт полный physical binding (`src/query/reference-catalogue.ts:128-153,243-250`);
- `changedRequiredReference` уже сравнивает не только semantic target key, но и последовательность физических declaration locations (`src/query/reference-snapshot.ts:98-137`);
- deployment binding включает промежуточные hops и terminal logical declaration (`src/query/reference-catalogue.ts:480-524`);
- configured staging строит prospective indexes для selected project и consumers (`src/mutator/mutator.ts:5271-5299`);
- moved declaration names и carried ranges уже имеют mapping (`src/mutator/mutator.ts:6562-6608`).

План не ограничивает проверку равенством FQN/ID: для moves дополнительно требуются expected substitution и moved-location mapping, для новых constructs — проверка owning declaration и новых references (`plan.md:49-55`). Flat и configured workspaces оба включены в gate.

## Локальный patch и границы источника

T006/T007 сохраняют требуемую локальную семантику: omitted fields не трогаются, tags/links заменяются, metadata редактируется по ключам, соседние вклады и descendant source сохраняются. Пустые или неизменённые входы проходят selection и consent checks, а INV-3 остаётся нормой для fieldless patch и пустой metadata map; противоречия плана спеке здесь нет.

Существующий metadata helper подтверждает осуществимость тонких случаев first/later bodies (`src/mutator/metadata-ops.ts:305-393`). Removal ограничен выбранным authored range; cut-range conventions не расширяются на внешние зависимости. Старые effective updates, add/merge `add*Extend` и `removeDeploymentExtend` не заменяются новыми путями.

## SDK, CLI, batch и диагностика

T001 фиксирует правильный порядок: request shape, включая `position.line/column`; затем selected file; затем stale relationship `position` и candidate-set ошибки (`plan.md:39-43`). T005/T006 различают proven absence и indeterminate set на `source` с доступными source locations. Это закрывает все диагностические пункты FOR-PLAN.

Текущий standalone path декодирует и валидирует mutation до загрузки workspace, затем нормализует file selectors (`src/cli/operation-commands.ts:146-154`). Batch использует тот же runner и normalization (`src/cli/program.ts:120-126`). Поэтому отдельный nested `extend.file` normalization в T004 достаточен для последующих placement tasks; независимый `position.file` сохраняется.

Поздний batch refusal не вызывает output write: запуск записи находится после цикла (`src/cli/program.ts:131-140`). План одновременно сохраняет существующую file-by-file disk boundary и требует документировать её, не обещая недостижимой транзакции на все файлы (`plan.md:154-156`; `src/cli/files.ts:116-121`).

## Потоки, зависимости и калитки

Один репозиторий представлен одним stream и одной группой G0 с последовательным исполнителем. Параллельность не заявлена, поэтому ограничение о параллельной работе только между репозиториями не нарушено. Solo-group основание записано: общий occurrence/staged-verification foundation и единый checkout (`plan.md:129-148`).

Циклов нет. Зависимости соответствуют поставляемым контрактам: T001 → reads/placement, T002 → binding consumers, T004 → nested normalization, T005 → matching для T006, T006 → local editor для T007. Внешних зависимостей и ожидания реализации другого репозитория нет.

Задачи атомарны по продуктовым сценариям. Их калитки проверяют классы отказов, а не списки call-sites: неоднозначность, read-only required files, collision, unprovable binding, hierarchy refusal, indeterminate set, shared consent и atomic rollback. Недостижимых собственных калиток не найдено: условия каждой калитки поставляются самой задачей или явно объявленным prerequisite.

Отдельные Stage 4/5 обозначены как последующие поставщики test matrix и test carriers; их отсутствие в implementation task list не является висячей продуктовой задачей на этом этапе.

## ВЕРДИКТ

PLAN-READY

Пронумерованный must-fix: отсутствует.
