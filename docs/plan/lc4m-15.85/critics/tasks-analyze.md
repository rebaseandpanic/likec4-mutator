# Трассировка задач lc4m-15.85

Требования [спецификации](../spec.md), шесть задач [плана](../plan.md) и строки [тест-плана](../tests.md#coverage-matrix) сверены с телами карточек и явными рёбрами в Skein. В потоке Declaration edits три группы. Шесть задач совмещают поставку реализации и проверок. 48 строк добавляют проверки, 3 корректируют действующие. Все 51 строка unit выполняются в волне, 15 тестовых файлов. Каждая строка записана в «Сделать» одного владельца [TEST].

| id спеки | задача плана | строка теста | задача Skein | форма владения | пробел? |
|---|---|---|---|---|---|
| US-1, ИНВ-1, ИНВ-3, SC-001 | [T001](../plan.md#T001) | TC-001 · `tests/mutator/deployment-nodes-update-remove.test.ts` · new | lc4m-15.85.2.2.1 | задача плана [TEST] lc4m-15.85.2.2.1 | — |
| US-1, ИНВ-3, SC-001 | [T001](../plan.md#T001) | TC-002 · `tests/mutator/deployment-nodes-update-remove.test.ts` · new | lc4m-15.85.2.2.1 | задача плана [TEST] lc4m-15.85.2.2.1 | — |
| US-1, ИНВ-1, ИНВ-4, SC-001, SC-005 | [T001](../plan.md#T001) | TC-003 · `tests/mutator/deployment-nodes-update-remove.test.ts` · new | lc4m-15.85.2.2.1 | задача плана [TEST] lc4m-15.85.2.2.1 | — |
| US-1, ИНВ-1, ИНВ-4, SC-001, SC-005 | [T001](../plan.md#T001) | TC-004 · `tests/mutator/deployment-nodes-update-remove.test.ts` · new | lc4m-15.85.2.2.1 | задача плана [TEST] lc4m-15.85.2.2.1 | — |
| US-1, ИНВ-1, ИНВ-4, SC-005 | [T001](../plan.md#T001) | TC-005 · `tests/mutator/deployment-nodes-update-remove.test.ts` · new | lc4m-15.85.2.2.1 | задача плана [TEST] lc4m-15.85.2.2.1 | — |
| US-1, ИНВ-1, ИНВ-4, SC-005 | [T001](../plan.md#T001) | TC-006 · `tests/mutator/deployment-nodes-update-remove.test.ts` · new | lc4m-15.85.2.2.1 | задача плана [TEST] lc4m-15.85.2.2.1 | — |
| US-1, ИНВ-1, SC-001, SC-005 | [T001](../plan.md#T001) | TC-007 · `tests/mutator/declaration-kind-update.test.ts` · fix | lc4m-15.85.2.2.1 | задача плана [TEST] lc4m-15.85.2.2.1 | — |
| US-1, SC-001, SC-006 | [T001](../plan.md#T001) | TC-008 · `tests/cli/cli-operation-commands.test.ts` · new | lc4m-15.85.2.2.1 | задача плана [TEST] lc4m-15.85.2.2.1 | — |
| US-1, ИНВ-4, SC-005, SC-006 | [T001](../plan.md#T001) | TC-009 · `tests/cli/cli-operation-commands.test.ts` · fix | lc4m-15.85.2.2.1 | задача плана [TEST] lc4m-15.85.2.2.1 | — |
| SC-006 | [T001](../plan.md#T001) | TC-051 · `tests/cli/cli-operation-commands.test.ts` · fix | lc4m-15.85.2.2.1 | задача плана [TEST] lc4m-15.85.2.2.1 | — |
| US-2, ИНВ-1, ИНВ-2, ИНВ-3, SC-002 | [T002](../plan.md#T002) | TC-010 · `tests/mutator/deployment-node-rename.test.ts` · new | lc4m-15.85.2.3.1 | задача плана [TEST] lc4m-15.85.2.3.1 | — |
| US-2, ИНВ-3, SC-002 | [T002](../plan.md#T002) | TC-011 · `tests/mutator/deployment-node-rename.test.ts` · new | lc4m-15.85.2.3.1 | задача плана [TEST] lc4m-15.85.2.3.1 | — |
| US-2, ИНВ-1, ИНВ-2, ИНВ-3, ИНВ-4, SC-005 | [T002](../plan.md#T002) | TC-012 · `tests/mutator/deployment-node-rename.test.ts` · new | lc4m-15.85.2.3.1 | задача плана [TEST] lc4m-15.85.2.3.1 | — |
| US-2, ИНВ-1, ИНВ-3, ИНВ-4, SC-005 | [T002](../plan.md#T002) | TC-013 · `tests/mutator/deployment-node-rename.test.ts` · new | lc4m-15.85.2.3.1 | задача плана [TEST] lc4m-15.85.2.3.1 | — |
| US-2, ИНВ-1, ИНВ-7, SC-002, SC-005 | [T002](../plan.md#T002) | TC-014 · `tests/mutator/deployment-node-rename.test.ts` · new | lc4m-15.85.2.3.1 | задача плана [TEST] lc4m-15.85.2.3.1 | — |
| US-2, SC-002, SC-006 | [T002](../plan.md#T002) | TC-015 · `tests/cli/cli-deployment-node-rename.test.ts` · new | lc4m-15.85.2.3.1 | задача плана [TEST] lc4m-15.85.2.3.1 | — |
| US-2, ИНВ-1, ИНВ-2, ИНВ-5, ИНВ-7, SC-002 | [T003](../plan.md#T003) | TC-016 · `tests/mutator/deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, ИНВ-1, ИНВ-4, ИНВ-7, SC-002, SC-005 | [T003](../plan.md#T003) | TC-017 · `tests/mutator/deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, ИНВ-2, ИНВ-3, ИНВ-5, SC-002 | [T003](../plan.md#T003) | TC-018 · `tests/mutator/deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, ИНВ-1, ИНВ-2, ИНВ-4, ИНВ-5, SC-005 | [T003](../plan.md#T003) | TC-019 · `tests/mutator/deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, ИНВ-3, ИНВ-4, SC-002, SC-005 | [T003](../plan.md#T003) | TC-020 · `tests/mutator/deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, US-3, ИНВ-2, ИНВ-3, ИНВ-4, SC-002, SC-005, ОСТ-plan-2 | [T003](../plan.md#T003) | TC-021 · `tests/mutator/deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, ИНВ-3, ИНВ-4, SC-005 | [T003](../plan.md#T003) | TC-022 · `tests/mutator/deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, ИНВ-1, ИНВ-3, ИНВ-4, SC-005 | [T003](../plan.md#T003) | TC-023 · `tests/mutator/deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, ИНВ-3, ИНВ-4, SC-005 | [T003](../plan.md#T003) | TC-024 · `tests/mutator/deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, ИНВ-4, SC-005, ОСТ-spec-3, ОСТ-plan-1 | [T003](../plan.md#T003) | TC-025 · `tests/mutator/deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, ИНВ-3, ИНВ-4, SC-005, ОСТ-spec-3, ОСТ-spec-5, ОСТ-plan-1 | [T003](../plan.md#T003) | TC-026 · `tests/mutator/deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, ИНВ-1, ИНВ-4, SC-005, SC-006 | [T003](../plan.md#T003) | TC-027 · `tests/cli/cli-deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, ИНВ-4, SC-005, SC-006, ОСТ-plan-3 | [T003](../plan.md#T003) | TC-028 · `tests/cli/cli-deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-2, ИНВ-4, ИНВ-7, SC-002, SC-006 | [T003](../plan.md#T003) | TC-029 · `tests/cli/cli-deployment-node-move.test.ts` · new | lc4m-15.85.2.3.2 | задача плана [TEST] lc4m-15.85.2.3.2 | — |
| US-3, ИНВ-1, ИНВ-2, ИНВ-3, SC-003 | [T004](../plan.md#T004) | TC-030 · `tests/mutator/deployment-instance-rename.test.ts` · new | lc4m-15.85.2.3.3 | задача плана [TEST] lc4m-15.85.2.3.3 | — |
| US-3, ИНВ-1, ИНВ-7, SC-003, SC-005 | [T004](../plan.md#T004) | TC-031 · `tests/mutator/deployment-instance-rename.test.ts` · new | lc4m-15.85.2.3.3 | задача плана [TEST] lc4m-15.85.2.3.3 | — |
| US-3, ИНВ-2, ИНВ-3, ИНВ-4, SC-005 | [T004](../plan.md#T004) | TC-032 · `tests/mutator/deployment-instance-rename.test.ts` · new | lc4m-15.85.2.3.3 | задача плана [TEST] lc4m-15.85.2.3.3 | — |
| US-3, ИНВ-7, SC-003, SC-006 | [T004](../plan.md#T004) | TC-033 · `tests/cli/cli-deployment-instance-rename.test.ts` · new | lc4m-15.85.2.3.3 | задача плана [TEST] lc4m-15.85.2.3.3 | — |
| US-3, ИНВ-1, ИНВ-2, ИНВ-3, ИНВ-5, ИНВ-7, SC-003 | [T005](../plan.md#T005) | TC-034 · `tests/mutator/deployment-instance-move.test.ts` · new | lc4m-15.85.2.3.4 | задача плана [TEST] lc4m-15.85.2.3.4 | — |
| US-3, ИНВ-1, ИНВ-4, SC-003, SC-005 | [T005](../plan.md#T005) | TC-035 · `tests/mutator/deployment-instance-move.test.ts` · new | lc4m-15.85.2.3.4 | задача плана [TEST] lc4m-15.85.2.3.4 | — |
| US-3, ИНВ-2, ИНВ-3, ИНВ-4, SC-003, ОСТ-plan-2 | [T005](../plan.md#T005) | TC-036 · `tests/mutator/deployment-instance-move.test.ts` · new | lc4m-15.85.2.3.4 | задача плана [TEST] lc4m-15.85.2.3.4 | — |
| US-3, ИНВ-3, ИНВ-4, SC-003, SC-005, ОСТ-spec-3, ОСТ-spec-5, ОСТ-plan-1 | [T005](../plan.md#T005) | TC-037 · `tests/mutator/deployment-instance-move.test.ts` · new | lc4m-15.85.2.3.4 | задача плана [TEST] lc4m-15.85.2.3.4 | — |
| US-3, ИНВ-3, ИНВ-4, SC-003, SC-005 | [T005](../plan.md#T005) | TC-038 · `tests/mutator/deployment-instance-move.test.ts` · new | lc4m-15.85.2.3.4 | задача плана [TEST] lc4m-15.85.2.3.4 | — |
| US-3, ИНВ-1, ИНВ-4, ИНВ-7, SC-003, SC-006, ОСТ-plan-3 | [T005](../plan.md#T005) | TC-039 · `tests/cli/cli-deployment-instance-move.test.ts` · new | lc4m-15.85.2.3.4 | задача плана [TEST] lc4m-15.85.2.3.4 | — |
| US-4, ИНВ-6, SC-004 | [T006](../plan.md#T006) | TC-040 · `tests/mutator/style-merge.test.ts` · new | lc4m-15.85.2.4.1 | задача плана [TEST] lc4m-15.85.2.4.1 | — |
| US-4, ИНВ-6, SC-004 | [T006](../plan.md#T006) | TC-041 · `tests/mutator/style-merge.test.ts` · new | lc4m-15.85.2.4.1 | задача плана [TEST] lc4m-15.85.2.4.1 | — |
| US-4, ИНВ-5, ИНВ-6, SC-004 | [T006](../plan.md#T006) | TC-042 · `tests/mutator/style-merge.test.ts` · new | lc4m-15.85.2.4.1 | задача плана [TEST] lc4m-15.85.2.4.1 | — |
| US-4, ИНВ-6, SC-004, ОСТ-plan-4 | [T006](../plan.md#T006) | TC-043 · `tests/mutator/style-body-icon.test.ts` · new | lc4m-15.85.2.4.1 | задача плана [TEST] lc4m-15.85.2.4.1 | — |
| US-4, ИНВ-6, SC-004, ОСТ-plan-4 | [T006](../plan.md#T006) | TC-044 · `tests/mutator/style-body-icon.test.ts` · new | lc4m-15.85.2.4.1 | задача плана [TEST] lc4m-15.85.2.4.1 | — |
| US-4, ИНВ-6, SC-004 | [T006](../plan.md#T006) | TC-045 · `tests/mutator/style-merge.test.ts` · new | lc4m-15.85.2.4.1 | задача плана [TEST] lc4m-15.85.2.4.1 | — |
| US-4, ИНВ-6, SC-004 | [T006](../plan.md#T006) | TC-046 · `tests/query/project-effective-values.test.ts` · new | lc4m-15.85.2.4.1 | задача плана [TEST] lc4m-15.85.2.4.1 | — |
| US-4, ИНВ-1, ИНВ-4, ИНВ-6, SC-004, SC-005 | [T006](../plan.md#T006) | TC-047 · `tests/mutator/style-merge.test.ts` · new | lc4m-15.85.2.4.1 | задача плана [TEST] lc4m-15.85.2.4.1 | — |
| US-4, ИНВ-6, SC-004 | [T006](../plan.md#T006) | TC-048 · `tests/mutator/style-merge.test.ts` · new | lc4m-15.85.2.4.1 | задача плана [TEST] lc4m-15.85.2.4.1 | — |
| US-1, US-4, ИНВ-4, ИНВ-6, SC-001, SC-004, SC-005 | [T006](../plan.md#T006) | TC-049 · `tests/mutator/style-merge.test.ts` · new | lc4m-15.85.2.4.1 | задача плана [TEST] lc4m-15.85.2.4.1 | — |
| US-4, ИНВ-6, SC-004, SC-006 | [T006](../plan.md#T006) | TC-050 · `tests/cli/cli-declaration-style-clear.test.ts` · new | lc4m-15.85.2.4.1 | задача плана [TEST] lc4m-15.85.2.4.1 | — |

## Проверка узлов и направления

| Узел группы | Задача | Закрыть прежде |
|---|---|---|
| lc4m-15.85.2.2 | T001 · lc4m-15.85.2.2.1 | — |
| lc4m-15.85.2.3 | T002 · lc4m-15.85.2.3.1 | lc4m-15.85.2.2.1 |
| lc4m-15.85.2.3 | T003 · lc4m-15.85.2.3.2 | lc4m-15.85.2.3.1 |
| lc4m-15.85.2.3 | T004 · lc4m-15.85.2.3.3 | lc4m-15.85.2.3.1, lc4m-15.85.2.3.2 |
| lc4m-15.85.2.3 | T005 · lc4m-15.85.2.3.4 | lc4m-15.85.2.3.2, lc4m-15.85.2.3.3 |
| lc4m-15.85.2.4 | T006 · lc4m-15.85.2.4.1 | lc4m-15.85.2.2.1 |

В результате `skein_list` T001 доступна, остальные пять задач ждут перечисленные рёбра. `skein_show` с `depsTypes=["blocks","waits-for"]` подтвердил все семь направлений. Ребро T004 → T003 задаёт утверждённый порядок G02. Для всех строк выполнено соответствие режима прогона, файла и владельца. Типовые проверки `tests/types/project-contract.ts` и `tests/types/style-contract.ts` закреплены за T001 и T006 и входят в lint.

## Адресные проверки

Раздел [Known residuals тест-плана](../tests.md#known-residuals) указывает 13 проверок владельцев и строк. Тела карточек содержат назначенные строки. Критик полноты сверяет эти проверки вместе с таблицей выше.

## Known residuals

Исправления первого круга проверил ведущий. Независимая перепроверка входит в назначенные волны.

- ОСТ-tree-1 · BLOCKER · лимит владельца · этап 5, круг 1 · Самодостаточная приёмка T002 и T005 в `lc4m-15.85.2.3.1` и `lc4m-15.85.2.3.4` под `lc4m-15.85.2.3`. Проверить тело, независимость критериев и неизменный порядок блокировок. → носитель: ревью волны с G02.
- ОСТ-tree-2 · MAJOR · лимит владельца · этап 5, круг 1 · Таблица строк, числа отчёта волны и граница ожидаемых чужих падений у всех шести владельцев из таблицы выше под `lc4m-15.85.2.2`, `lc4m-15.85.2.3`, `lc4m-15.85.2.4`. Проверить тело и отчёт каждой группы своей волны. → носитель: ревью волн с этими задачами.
- ОСТ-tree-3 · MAJOR · лимит владельца · этап 5, круг 1 · Выдержки публичного контракта, поля ошибки и ссылки на механизм у всех шести владельцев из таблицы выше. Для `lc4m-15.85.2.3.4` под `lc4m-15.85.2.3` также проверить контроль TC-039 по локатору `related`. → носитель: ревью волн с этими задачами.
- ОСТ-tree-4 · MAJOR · лимит владельца · этап 5, круг 1 · Точная compile-time приёмка T006 в `lc4m-15.85.2.4.1` под `lc4m-15.85.2.4`. Проверить тело, ссылку на `tests/types/style-contract.ts` и доставку пяти update-вызовов и двух отрицательных границ. → носитель: ревью волны с G03.
