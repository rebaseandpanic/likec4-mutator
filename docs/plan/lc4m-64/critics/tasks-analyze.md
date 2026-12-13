# Трассировка lc4m-64

Построено из файлов плана и матрицы; задачи Skein — после импорта (карта ключ → id).

| id спеки | задача плана | строка теста | задача Skein | форма владения | пробел? |
|---|---|---|---|---|---|
| US-1 | T001, T003, T004, T006, T007, T008, T009, T012 | 1, 2, 4, 5, 12, 31 | — | 1: тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items · 2: тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items · 4: тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items · 5: тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items · 12: тест-задача test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items · 31: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-items | — |
| US-2 | T001, T002, T005, T006, T008 | 7, 8, 9, 10, 11 | — | 7: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items · 8: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items · 9: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items · 10: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items · 11: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items | — |
| US-3 | T004, T006, T007 | 16, 17, 19, 20, 21 | — | 16: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items · 17: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items · 19: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items · 20: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items · 21: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | — |
| US-4 | T005, T006, T007 | 12, 23, 24, 25, 26, 31 | — | 12: тест-задача test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items · 23: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items · 24: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items · 25: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items · 26: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items · 31: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-items | — |
| US-5 | T001, T002, T003, T006, T008, T009 | 32, 33, 34, 35, 36, 43 | — | 32: тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets · 33: тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets · 34: тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets · 35: тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets · 36: тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets · 43: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-targets | — |
| US-6 | T010 | 6, 37, 46, 47, 48, 51 | — | 6: тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items · 37: тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets · 46: встроен в T010 · 47: встроен в T010 · 48: встроен в T010 · 51: встроен в T010 | — |
| US-7 | T001, T010, T011, T012 | 52, 53, 55 | — | 52: встроен в T011 · 53: встроен в T011 · 55: встроен в T011 | — |
| SC-001 | T003, T006, T008, T012 | 1, 2, 3 | — | 1: тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items · 2: тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items · 3: тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | — |
| SC-002 | T002, T005, T006 | 7, 8, 10 | — | 7: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items · 8: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items · 10: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items | — |
| SC-003 | T004 | 16, 17, 18, 19, 20, 21 | — | 16: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items · 17: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items · 18: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items · 19: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items · 20: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items · 21: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | — |
| SC-004 | T005, T006, T009 | 13, 23, 24, 25, 26 | — | 13: тест-задача test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items · 23: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items · 24: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items · 25: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items · 26: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items | — |
| SC-005 | T001, T003, T006, T007, T008, T009 | 13, 32, 33, 34, 35, 36, 39, 40 | — | 13: тест-задача test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items · 32: тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets · 33: тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets · 34: тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets · 35: тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets · 36: тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets · 39: тест-задача test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets · 40: тест-задача test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets | — |
| SC-006 | T010 | 46, 47, 48, 49, 50, 51 | — | 46: встроен в T010 · 47: встроен в T010 · 48: встроен в T010 · 49: встроен в T010 · 50: встроен в T010 · 51: встроен в T010 | — |
| SC-007 | T011 | 52, 53, 54, 56 | — | 52: встроен в T011 · 53: встроен в T011 · 54: встроен в T011 · 56: встроен в T011 | — |
| SC-008 | T001, T006, T007, T008, T009, T010, T011, T012 | 12, 15, 22, 27, 28, 29, 30, 38, 39, 42, 44, 45, 56 | — | 12: тест-задача test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items · 15: тест-задача test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items · 22: тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items · 27: встроен в T006 · 28: встроен в T006 · 29: встроен в T006 · 30: встроен в T006 · 38: встроен в T008 · 39: тест-задача test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets · 42: тест-задача test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets · 44: встроен в T010 · 45: встроен в T010 · 56: встроен в T011 | — |

## Строки матрицы

| строка | файл | владелец | форма владения | задача Skein |
|---|---|---|---|---|
| 1 | `tests/mutator/view-rule-items.test.ts` | test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | — |
| 2 | `tests/mutator/view-rule-items.test.ts` | test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | — |
| 3 | `tests/mutator/view-rule-items.test.ts` | test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | — |
| 4 | `tests/mutator/view-rule-items.test.ts` | test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | — |
| 5 | `tests/mutator/view-rule-items.test.ts` | test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | — |
| 6 | `tests/mutator/view-rule-items.test.ts` | test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-items.test.ts@G-items | — |
| 7 | `tests/mutator/view-rule-item-checks.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items | — |
| 8 | `tests/mutator/view-rule-item-checks.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items | — |
| 9 | `tests/mutator/view-rule-item-checks.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items | — |
| 10 | `tests/mutator/view-rule-item-checks.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items | — |
| 11 | `tests/mutator/view-rule-item-checks.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-checks.test.ts@G-items | — |
| 12 | `tests/cli/cli-rule-items.test.ts` | test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items | тест-задача test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items | — |
| 13 | `tests/cli/cli-rule-items.test.ts` | test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items | тест-задача test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items | — |
| 14 | `tests/cli/cli-rule-items.test.ts` | test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items | тест-задача test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items | — |
| 15 | `tests/cli/cli-rule-items.test.ts` | test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items | тест-задача test:likec4-mutator:tests/cli/cli-rule-items.test.ts@G-items | — |
| 16 | `tests/mutator/view-rule-item-where.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | — |
| 17 | `tests/mutator/view-rule-item-where.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | — |
| 18 | `tests/mutator/view-rule-item-where.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | — |
| 19 | `tests/mutator/view-rule-item-where.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | — |
| 20 | `tests/mutator/view-rule-item-where.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | — |
| 21 | `tests/mutator/view-rule-item-where.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | — |
| 22 | `tests/mutator/view-rule-item-where.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-where.test.ts@G-items | — |
| 23 | `tests/mutator/view-rule-item-with.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items | — |
| 24 | `tests/mutator/view-rule-item-with.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items | — |
| 25 | `tests/mutator/view-rule-item-with.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items | — |
| 26 | `tests/mutator/view-rule-item-with.test.ts` | test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items | тест-задача test:likec4-mutator:tests/mutator/view-rule-item-with.test.ts@G-items | — |
| 27 | `tests/mutator/view-rule-item-references.test.ts` | T006 | встроен в T006 | — |
| 28 | `tests/mutator/view-rule-item-references.test.ts` | T006 | встроен в T006 | — |
| 29 | `tests/mutator/view-rule-item-references.test.ts` | T006 | встроен в T006 | — |
| 30 | `tests/mutator/view-rule-item-references.test.ts` | T006 | встроен в T006 | — |
| 31 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-items | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-items | — |
| 32 | `tests/mutator/view-rule-targets.test.ts` | test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets | тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets | — |
| 33 | `tests/mutator/view-rule-targets.test.ts` | test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets | тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets | — |
| 34 | `tests/mutator/view-rule-targets.test.ts` | test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets | тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets | — |
| 35 | `tests/mutator/view-rule-targets.test.ts` | test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets | тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets | — |
| 36 | `tests/mutator/view-rule-targets.test.ts` | test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets | тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets | — |
| 37 | `tests/mutator/view-rule-targets.test.ts` | test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets | тест-задача test:likec4-mutator:tests/mutator/view-rule-targets.test.ts@G-targets | — |
| 38 | `tests/mutator/view-rule-target-references.test.ts` | T008 | встроен в T008 | — |
| 39 | `tests/cli/cli-rule-targets.test.ts` | test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets | тест-задача test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets | — |
| 40 | `tests/cli/cli-rule-targets.test.ts` | test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets | тест-задача test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets | — |
| 41 | `tests/cli/cli-rule-targets.test.ts` | test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets | тест-задача test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets | — |
| 42 | `tests/cli/cli-rule-targets.test.ts` | test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets | тест-задача test:likec4-mutator:tests/cli/cli-rule-targets.test.ts@G-targets | — |
| 43 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-targets | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-targets | — |
| 44 | `tests/mutator/view-styles-write.test.ts` | T010 | встроен в T010 | — |
| 45 | `tests/mutator/view-rules-update.test.ts` | T010 | встроен в T010 | — |
| 46 | `tests/mutator/view-rules-group-title.test.ts` | T010 | встроен в T010 | — |
| 47 | `tests/mutator/view-rules-group-title.test.ts` | T010 | встроен в T010 | — |
| 48 | `tests/mutator/view-rules-multiline-literals.test.ts` | T010 | встроен в T010 | — |
| 49 | `tests/mutator/view-rules-multiline-literals.test.ts` | T010 | встроен в T010 | — |
| 50 | `tests/mutator/view-rules-multiline-literals.test.ts` | T010 | встроен в T010 | — |
| 51 | `tests/mutator/view-rules-multiline-literals.test.ts` | T010 | встроен в T010 | — |
| 52 | `tests/mutator/view-rules-autolayout.test.ts` | T011 | встроен в T011 | — |
| 53 | `tests/mutator/view-rules-autolayout.test.ts` | T011 | встроен в T011 | — |
| 54 | `tests/mutator/view-rules-autolayout.test.ts` | T011 | встроен в T011 | — |
| 55 | `tests/mutator/view-rules-autolayout.test.ts` | T011 | встроен в T011 | — |
| 56 | `tests/cli/cli-autolayout-patch.test.ts` | T011 | встроен в T011 | — |

## Счётчики для отчёта

- задач 21 (реализации 9 · фундамент 3 · тест-задач 9)
- строк матрицы 56, из них встроено 18 (файлов встроено 8); new 52 · fix 4
- групп 4 · потоков 1
- требований 15, со строкой матрицы 15
