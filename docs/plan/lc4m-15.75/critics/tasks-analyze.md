# Трассировка lc4m-15.75

Связь требований, задач и проверок.

| id спеки | задача плана | строка теста | задача Skein | форма владения | пробел? |
|---|---|---|---|---|---|
| US-1 | T001, T002, T003 | 1, 13, 21 | — | 1: встроен в T001 · 13: встроен в T001 · 21: встроен в T001 | — |
| US-2 | T001, T002, T003 | 1, 2, 4, 10, 17, 20 | — | 1: встроен в T001 · 2: встроен в T001 · 4: встроен в T001 · 10: встроен в T001 · 17: встроен в T002 · 20: встроен в T002 | — |
| US-3 | T001, T002, T003 | 1, 2, 6, 7 | — | 1: встроен в T001 · 2: встроен в T001 · 6: встроен в T001 · 7: встроен в T001 | — |
| US-4 | T001, T003 | 3, 8, 12, 23 | — | 3: встроен в T001 · 8: встроен в T001 · 12: встроен в T001 · 23: встроен в T001 | — |
| US-5 | T002, T003 | 15, 16, 17, 18, 19, 20, 22 | — | 15: встроен в T002 · 16: встроен в T002 · 17: встроен в T002 · 18: встроен в T002 · 19: встроен в T002 · 20: встроен в T002 · 22: встроен в T002 | — |
| US-6 | T001, T003 | 9 | — | 9: встроен в T001 | — |
| ИНВ-1 | T001, T002 | 1, 21 | — | 1: встроен в T001 · 21: встроен в T001 | — |
| ИНВ-2 | T001, T002 | 1, 2, 6 | — | 1: встроен в T001 · 2: встроен в T001 · 6: встроен в T001 | — |
| ИНВ-3 | T001, T002 | 3 | — | 3: встроен в T001 | — |
| ИНВ-4 | T001, T002 | 4, 5 | — | 4: встроен в T001 · 5: встроен в T001 | — |
| ИНВ-5 | T001, T002 | 11, 12, 15, 23 | — | 11: встроен в T001 · 12: встроен в T001 · 15: встроен в T002 · 23: встроен в T001 | — |
| ИНВ-6 | T001, T002 | 10 | — | 10: встроен в T001 | — |
| SC-001 | T001 | 1, 2, 3, 4, 20 | — | 1: встроен в T001 · 2: встроен в T001 · 3: встроен в T001 · 4: встроен в T001 · 20: встроен в T002 | — |
| SC-002 | T001 | 3, 7, 8, 9 | — | 3: встроен в T001 · 7: встроен в T001 · 8: встроен в T001 · 9: встроен в T001 | — |
| SC-003 | T001, T002 | 15, 16, 22 | — | 15: встроен в T002 · 16: встроен в T002 · 22: встроен в T002 | — |
| SC-004 | T001 | 11 | — | 11: встроен в T001 | — |

## Строки матрицы

| строка | файл | владелец | форма владения | задача Skein |
|---|---|---|---|---|
| 1 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 2 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 3 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 4 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 5 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 6 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 7 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 8 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 9 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 10 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 11 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 12 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 13 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 14 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 15 | `tests/cli/cli-include-threshold.test.ts` | T002 | встроен в T002 | — |
| 16 | `tests/cli/cli-include-threshold.test.ts` | T002 | встроен в T002 | — |
| 17 | `tests/cli/cli-include-threshold.test.ts` | T002 | встроен в T002 | — |
| 18 | `tests/cli/cli-include-threshold.test.ts` | T002 | встроен в T002 | — |
| 19 | `tests/cli/cli-include-threshold.test.ts` | T002 | встроен в T002 | — |
| 20 | `tests/cli/cli-include-threshold.test.ts` | T002 | встроен в T002 | — |
| 21 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |
| 22 | `tests/cli/cli-include-threshold.test.ts` | T002 | встроен в T002 | — |
| 23 | `tests/workspace/include-threshold.test.ts` | T001 | встроен в T001 | — |

## Счётчики для отчёта

- задач 3 (реализации 3 · фундамент 0 · тест-задач 0)
- строк матрицы 23, из них встроено 23 (файлов встроено 2); new 23 · fix 0
- групп 1 · потоков 1
- требований 16, со строкой матрицы 16
