# Трассировка lc4m-15.74

Связь требований, задач и проверок.

| id спеки | задача плана | строка теста | задача Skein | форма владения | пробел? |
|---|---|---|---|---|---|
| US-1 | T001, T002, T003, T004 | 9, 10, 11, 13 | lc4m-15.74.2.2.1, lc4m-15.74.2.2.2, lc4m-15.74.2.2.3, lc4m-15.74.2.2.4 | 9: встроен в T003 · 10: встроен в T003 · 11: встроен в T003 · 13: встроен в T003 | — |
| US-2 | T001, T002, T003, T004 | 1, 2, 3, 4, 5, 6, 7, 8, 12, 13, 14, 15, 34 | lc4m-15.74.2.2.1, lc4m-15.74.2.2.2, lc4m-15.74.2.2.3, lc4m-15.74.2.2.4 | 1: встроен в T002 · 2: встроен в T002 · 3: встроен в T002 · 4: встроен в T002 · 5: встроен в T002 · 6: встроен в T002 · 7: встроен в T002 · 8: встроен в T002 · 12: встроен в T003 · 13: встроен в T003 · 14: встроен в T003 · 15: встроен в T003 · 34: встроен в T003 | — |
| US-3 | T001, T002, T003, T004 | 16, 17, 18, 19, 26, 35 | lc4m-15.74.2.2.1, lc4m-15.74.2.2.2, lc4m-15.74.2.2.3, lc4m-15.74.2.2.4 | 16: встроен в T003 · 17: встроен в T003 · 18: встроен в T003 · 19: встроен в T003 · 26: встроен в T003 · 35: встроен в T003 | — |
| US-4 | T001, T002, T003, T004 | 13, 16, 20, 21, 22, 24, 25, 27, 28, 29, 30 | lc4m-15.74.2.2.1, lc4m-15.74.2.2.2, lc4m-15.74.2.2.3, lc4m-15.74.2.2.4 | 13: встроен в T003 · 16: встроен в T003 · 20: встроен в T003 · 21: встроен в T003 · 22: встроен в T003 · 24: встроен в T003 · 25: встроен в T003 · 27: встроен в T003 · 28: встроен в T003 · 29: встроен в T003 · 30: встроен в T003 | — |
| US-5 | T003, T004 | 23, 31, 32, 33, 37, 38 | lc4m-15.74.2.2.3, lc4m-15.74.2.2.4 | 23: встроен в T003 · 31: встроен в T003 · 32: встроен в T003 · 33: встроен в T003 · 37: встроен в T003 · 38: встроен в T003 | — |
| SC-001 | T002, T003 | 9, 10 | lc4m-15.74.2.2.2, lc4m-15.74.2.2.3 | 9: встроен в T003 · 10: встроен в T003 | — |
| SC-002 | T002, T003 | 1, 2, 3, 4, 5, 6, 7, 8, 12, 13, 15, 34 | lc4m-15.74.2.2.2, lc4m-15.74.2.2.3 | 1: встроен в T002 · 2: встроен в T002 · 3: встроен в T002 · 4: встроен в T002 · 5: встроен в T002 · 6: встроен в T002 · 7: встроен в T002 · 8: встроен в T002 · 12: встроен в T003 · 13: встроен в T003 · 15: встроен в T003 · 34: встроен в T003 | — |
| SC-003 | T002, T003 | 14 | lc4m-15.74.2.2.2, lc4m-15.74.2.2.3 | 14: встроен в T003 | — |
| SC-004 | T002, T003 | 16, 17, 19, 26 | lc4m-15.74.2.2.2, lc4m-15.74.2.2.3 | 16: встроен в T003 · 17: встроен в T003 · 19: встроен в T003 · 26: встроен в T003 | — |
| SC-005 | T002, T003 | 20, 28 | lc4m-15.74.2.2.2, lc4m-15.74.2.2.3 | 20: встроен в T003 · 28: встроен в T003 | — |
| SC-006 | T001, T002, T003 | 23, 24, 27 | lc4m-15.74.2.2.1, lc4m-15.74.2.2.2, lc4m-15.74.2.2.3 | 23: встроен в T003 · 24: встроен в T003 · 27: встроен в T003 | — |
| SC-007 | T002, T003 | 21, 29, 30 | lc4m-15.74.2.2.2, lc4m-15.74.2.2.3 | 21: встроен в T003 · 29: встроен в T003 · 30: встроен в T003 | — |
| SC-008 | T002, T003, T004 | — | lc4m-15.74.2.2.2, lc4m-15.74.2.2.3, lc4m-15.74.2.2.4 | — | нет строки матрицы |

## Строки матрицы

| строка | файл | владелец | форма владения | задача Skein |
|---|---|---|---|---|
| 1 | `tests/query/library-icon-source-order.test.ts` | T002 | встроен в T002 | lc4m-15.74.2.2.2 |
| 2 | `tests/query/library-icon-source-order.test.ts` | T002 | встроен в T002 | lc4m-15.74.2.2.2 |
| 3 | `tests/query/library-icon-source-order.test.ts` | T002 | встроен в T002 | lc4m-15.74.2.2.2 |
| 4 | `tests/query/library-icon-source-order.test.ts` | T002 | встроен в T002 | lc4m-15.74.2.2.2 |
| 5 | `tests/query/library-icon-source-order.test.ts` | T002 | встроен в T002 | lc4m-15.74.2.2.2 |
| 6 | `tests/workspace/project-validation.test.ts` | T002 | встроен в T002 | lc4m-15.74.2.2.2 |
| 7 | `tests/cli/cli-library-icon-source-order.test.ts` | T002 | встроен в T002 | lc4m-15.74.2.2.2 |
| 8 | `tests/cli/cli-library-icon-source-order.test.ts` | T002 | встроен в T002 | lc4m-15.74.2.2.2 |
| 9 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 10 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 11 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 12 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 13 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 14 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 15 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 16 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 17 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 18 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 19 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 20 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 21 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 22 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 23 | `tests/cli/cli-library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 24 | `tests/cli/cli-library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 25 | `tests/cli/cli-library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 26 | `tests/cli/cli-library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 27 | `tests/cli/cli-library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 28 | `tests/cli/cli-library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 29 | `tests/cli/cli-library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 30 | `tests/cli/cli-library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 31 | `tests/cli/cli-project-writes.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 32 | `tests/cli/cli-operation-commands.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 33 | `tests/cli/cli-operation-commands.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 34 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 35 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 36 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 37 | `tests/mutator/library-icon-rename.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |
| 38 | `tests/cli/cli-library-icon-rename.subprocess.test.ts` | T003 | встроен в T003 | lc4m-15.74.2.2.3 |

## Счётчики для отчёта

- задач 4 (реализации 3 · фундамент 1 · тест-задач 0)
- строк матрицы 38, из них встроено 38 (файлов встроено 8); new 36 · fix 2
- групп 1 · потоков 1
- требований 13, со строкой матрицы 12
