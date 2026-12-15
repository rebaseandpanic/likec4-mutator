# Трассировка lc4m-15.76

Связь требований, задач и проверок.

| id спеки | задача плана | строка теста | задача Skein | форма владения | пробел? |
|---|---|---|---|---|---|
| US-1 | T001, T002, T003 | 13, 14, 15, 16, 17 | — | 13: задача плана [TEST] T002 · 14: задача плана [TEST] T002 · 15: задача плана [TEST] T002 · 16: задача плана [TEST] T002 · 17: задача плана [TEST] T002 | — |
| US-2 | T001, T002, T003 | 18, 19 | — | 18: задача плана [TEST] T002 · 19: задача плана [TEST] T002 | — |
| US-3 | T001, T002, T003 | 20, 21 | — | 20: задача плана [TEST] T002 · 21: задача плана [TEST] T002 | — |
| US-4 | T001, T002, T003 | 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12 | — | 1: встроен в T001 · 2: встроен в T001 · 3: встроен в T001 · 4: встроен в T001 · 5: встроен в T001 · 6: встроен в T001 · 7: встроен в T001 · 8: встроен в T001 · 9: встроен в T001 · 10: встроен в T001 · 11: встроен в T001 · 12: встроен в T001 | — |
| US-5 | T001, T002, T003 | — | — | — | нет строки матрицы |
| ИНВ-1 | T001, T002, T003 | 13, 14 | — | 13: задача плана [TEST] T002 · 14: задача плана [TEST] T002 | — |
| ИНВ-2 | T001, T002 | 1, 2, 6, 7, 8, 9, 10 | — | 1: встроен в T001 · 2: встроен в T001 · 6: встроен в T001 · 7: встроен в T001 · 8: встроен в T001 · 9: встроен в T001 · 10: встроен в T001 | — |
| ИНВ-3 | T001, T002 | 13, 17, 19 | — | 13: задача плана [TEST] T002 · 17: задача плана [TEST] T002 · 19: задача плана [TEST] T002 | — |
| SC-001 | T001, T002 | 13, 14, 15, 16 | — | 13: задача плана [TEST] T002 · 14: задача плана [TEST] T002 · 15: задача плана [TEST] T002 · 16: задача плана [TEST] T002 | — |
| SC-002 | T001, T002 | 17 | — | 17: задача плана [TEST] T002 | — |
| SC-003 | T001, T002 | 18, 19 | — | 18: задача плана [TEST] T002 · 19: задача плана [TEST] T002 | — |
| SC-004 | T001, T002 | 20, 21 | — | 20: задача плана [TEST] T002 · 21: задача плана [TEST] T002 | — |
| SC-005 | T001, T002 | 1, 3, 11 | — | 1: встроен в T001 · 3: встроен в T001 · 11: встроен в T001 | — |
| SC-006 | T001, T002, T003 | 6, 7, 8, 12 | — | 6: встроен в T001 · 7: встроен в T001 · 8: встроен в T001 · 12: встроен в T001 | — |
| SC-007 | T001, T002, T003 | — | — | — | нет строки матрицы |

## Строки матрицы

| строка | файл | владелец | форма владения | задача Skein |
|---|---|---|---|---|
| 1 | `tests/query/generated-views-equivalence.test.ts` | T001 | встроен в T001 | — |
| 2 | `tests/query/generated-views-equivalence.test.ts` | T001 | встроен в T001 | — |
| 3 | `tests/mutator/generated-view-writes.test.ts` | T001 | встроен в T001 | — |
| 4 | `tests/mutator/generated-view-writes.test.ts` | T001 | встроен в T001 | — |
| 5 | `tests/mutator/generated-view-writes.test.ts` | T001 | встроен в T001 | — |
| 6 | `tests/mutator/generated-view-writes.test.ts` | T001 | встроен в T001 | — |
| 7 | `tests/mutator/generated-view-writes.test.ts` | T001 | встроен в T001 | — |
| 8 | `tests/mutator/generated-view-writes.test.ts` | T001 | встроен в T001 | — |
| 9 | `tests/mutator/generated-view-writes.test.ts` | T001 | встроен в T001 | — |
| 10 | `tests/mutator/generated-view-writes.test.ts` | T001 | встроен в T001 | — |
| 11 | `tests/cli/cli-generated-view-writes.test.ts` | T001 | встроен в T001 | — |
| 12 | `tests/cli/cli-generated-view-writes.test.ts` | T001 | встроен в T001 | — |
| 13 | `tests/workspace/project-validation.test.ts` | T002 | задача плана [TEST] T002 | — |
| 14 | `tests/workspace/project-validation.test.ts` | T002 | задача плана [TEST] T002 | — |
| 15 | `tests/workspace/project-validation.test.ts` | T002 | задача плана [TEST] T002 | — |
| 16 | `tests/workspace/project-validation.test.ts` | T002 | задача плана [TEST] T002 | — |
| 17 | `tests/workspace/project-validation.test.ts` | T002 | задача плана [TEST] T002 | — |
| 18 | `tests/cli/cli-validate.test.ts` | T002 | задача плана [TEST] T002 | — |
| 19 | `tests/cli/cli-validate.test.ts` | T002 | задача плана [TEST] T002 | — |
| 20 | `tests/query/computed-views-read.test.ts` | T002 | задача плана [TEST] T002 | — |
| 21 | `tests/cli/cli-computed-views.test.ts` | T002 | задача плана [TEST] T002 | — |

## Счётчики для отчёта

- задач 3 (реализации 2 · фундамент 0 · тест-задач 1)
- строк матрицы 21, из них встроено 12 (файлов встроено 3); new 21 · fix 0
- групп 1 · потоков 1
- требований 15, со строкой матрицы 13
