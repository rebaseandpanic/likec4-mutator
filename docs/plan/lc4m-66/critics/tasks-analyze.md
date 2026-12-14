# Трассировка lc4m-66

Построено из файлов плана и матрицы; задачи Skein — после импорта (карта ключ → id).

| id спеки | задача плана | строка теста | задача Skein | форма владения | пробел? |
|---|---|---|---|---|---|
| US-1 | T001, T002, T003, T004, T005, T006, T007, T008 | 1, 4, 7, 8, 9, 10, 11, 12 | — | 1: тест-задача test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract · 4: тест-задача test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract · 7: встроен в T003 · 8: встроен в T003 · 9: встроен в T003 · 10: встроен в T003 · 11: встроен в T003 · 12: встроен в T003 | — |
| US-2 | T001, T002, T003, T004, T005, T006, T007, T008 | 2, 13, 14 | — | 2: тест-задача test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract · 13: встроен в T003 · 14: встроен в T003 | — |
| US-3 | T002, T003, T004, T005, T006, T008 | 3, 5, 6, 21, 22, 23, 24 | — | 3: тест-задача test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract · 5: тест-задача test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract · 6: тест-задача test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract · 21: встроен в T004 · 22: встроен в T004 · 23: встроен в T004 · 24: встроен в T004 | — |
| US-4 | T002, T003, T004, T005, T006, T007, T008 | 3, 5, 6, 29, 30, 31 | — | 3: тест-задача test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract · 5: тест-задача test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract · 6: тест-задача test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract · 29: встроен в T005 · 30: встроен в T005 · 31: встроен в T005 | — |
| US-5 | T003, T008, T009 | 40, 42, 43, 46 | — | 40: встроен в T008 · 42: встроен в T008 · 43: встроен в T008 · 46: встроен в T008 | — |
| US-6 | T003, T008, T009 | 41, 43, 46 | — | 41: встроен в T008 · 43: встроен в T008 · 46: встроен в T008 | — |
| US-7 | T001, T002, T003, T006, T007, T008 | 35, 36, 37, 39 | — | 35: встроен в T006 · 36: встроен в T006 · 37: встроен в T006 · 39: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | — |
| US-8 | T001, T003, T004, T005, T006, T007, T008, T009 | 1, 3, 11, 17, 19, 20, 23, 27, 28, 33, 34, 38, 39, 46, 48, 50, 51, 52, 53 | — | 1: тест-задача test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract · 3: тест-задача test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract · 11: встроен в T003 · 17: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 19: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 20: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 23: встроен в T004 · 27: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 28: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 33: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 34: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 38: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 39: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 46: встроен в T008 · 48: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move · 50: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move · 51: тест-задача test:likec4-mutator:tests/mutator/view-address.test.ts@G-part-move · 52: тест-задача test:likec4-mutator:tests/mutator/generated-view-writes.test.ts@G-part-move · 53: тест-задача test:likec4-mutator:tests/cli/cli-view-address.test.ts@G-part-move | — |
| SC-001 | T003, T004, T005, T006, T007, T008 | 7, 17, 18, 21, 27, 29, 33, 35, 38, 40, 48, 49 | — | 7: встроен в T003 · 17: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 18: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 21: встроен в T004 · 27: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 29: встроен в T005 · 33: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 35: встроен в T006 · 38: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 40: встроен в T008 · 48: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move · 49: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move | — |
| SC-002 | T003, T004, T005, T006, T007, T008 | 10, 11, 14, 15, 19, 20, 24, 28, 34, 36, 39, 46, 50 | — | 10: встроен в T003 · 11: встроен в T003 · 14: встроен в T003 · 15: встроен в T003 · 19: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 20: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 24: встроен в T004 · 28: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 34: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 36: встроен в T006 · 39: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 46: встроен в T008 · 50: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move | — |
| SC-003 | T002, T003, T004, T005, T008 | 5, 7, 8, 13, 17, 18, 21, 27, 29, 33, 35, 38, 40, 41, 48 | — | 5: тест-задача test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract · 7: встроен в T003 · 8: встроен в T003 · 13: встроен в T003 · 17: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 18: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 21: встроен в T004 · 27: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 29: встроен в T005 · 33: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 35: встроен в T006 · 38: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 40: встроен в T008 · 41: встроен в T008 · 48: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move | — |
| SC-004 | T002, T003, T006, T007 | 19, 20, 37, 39 | — | 19: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 20: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes · 37: встроен в T006 · 39: тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | — |
| SC-005 | T007, T009 | — | — | — | нет строки матрицы |
| SC-006 | T009 | — | — | — | нет строки матрицы |
| SC-007 | T003, T004, T005, T007, T008 | 16, 26, 32, 47 | — | 16: встроен в T003 · 26: встроен в T004 · 32: встроен в T005 · 47: встроен в T008 | — |
| SC-008 | T001, T007 | — | — | — | нет строки матрицы |

## Строки матрицы

| строка | файл | владелец | форма владения | задача Skein |
|---|---|---|---|---|
| 1 | `tests/mutator/chain-inputs.test.ts` | test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract | тест-задача test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract | — |
| 2 | `tests/mutator/chain-inputs.test.ts` | test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract | тест-задача test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract | — |
| 3 | `tests/mutator/chain-inputs.test.ts` | test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract | тест-задача test:likec4-mutator:tests/mutator/chain-inputs.test.ts@G-chain-contract | — |
| 4 | `tests/mutator/chain-semantics.test.ts` | test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract | тест-задача test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract | — |
| 5 | `tests/mutator/chain-semantics.test.ts` | test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract | тест-задача test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract | — |
| 6 | `tests/mutator/chain-semantics.test.ts` | test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract | тест-задача test:likec4-mutator:tests/mutator/chain-semantics.test.ts@G-chain-contract | — |
| 7 | `tests/mutator/view-chain-add.test.ts` | T003 | встроен в T003 | — |
| 8 | `tests/mutator/view-chain-add.test.ts` | T003 | встроен в T003 | — |
| 9 | `tests/mutator/view-chain-add.test.ts` | T003 | встроен в T003 | — |
| 10 | `tests/mutator/view-chain-add.test.ts` | T003 | встроен в T003 | — |
| 11 | `tests/mutator/view-chain-add.test.ts` | T003 | встроен в T003 | — |
| 12 | `tests/mutator/view-chain-add.test.ts` | T003 | встроен в T003 | — |
| 13 | `tests/mutator/view-chain-add.test.ts` | T003 | встроен в T003 | — |
| 14 | `tests/mutator/view-chain-add.test.ts` | T003 | встроен в T003 | — |
| 15 | `tests/mutator/view-chain-add.test.ts` | T003 | встроен в T003 | — |
| 16 | `tests/mutator/view-chain-add.test.ts` | T003 | встроен в T003 | — |
| 17 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | — |
| 18 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | — |
| 19 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | — |
| 20 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | — |
| 21 | `tests/mutator/view-chain-segment-add.test.ts` | T004 | встроен в T004 | — |
| 22 | `tests/mutator/view-chain-segment-add.test.ts` | T004 | встроен в T004 | — |
| 23 | `tests/mutator/view-chain-segment-add.test.ts` | T004 | встроен в T004 | — |
| 24 | `tests/mutator/view-chain-segment-add.test.ts` | T004 | встроен в T004 | — |
| 25 | `tests/mutator/view-chain-segment-add.test.ts` | T004 | встроен в T004 | — |
| 26 | `tests/mutator/view-chain-segment-add.test.ts` | T004 | встроен в T004 | — |
| 27 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | — |
| 28 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | — |
| 29 | `tests/mutator/view-chain-segment-remove.test.ts` | T005 | встроен в T005 | — |
| 30 | `tests/mutator/view-chain-segment-remove.test.ts` | T005 | встроен в T005 | — |
| 31 | `tests/mutator/view-chain-segment-remove.test.ts` | T005 | встроен в T005 | — |
| 32 | `tests/mutator/view-chain-segment-remove.test.ts` | T005 | встроен в T005 | — |
| 33 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | — |
| 34 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | — |
| 35 | `tests/mutator/views-add-steps.test.ts` | T006 | встроен в T006 | — |
| 36 | `tests/mutator/views-add-steps.test.ts` | T006 | встроен в T006 | — |
| 37 | `tests/mutator/views-add-steps.test.ts` | T006 | встроен в T006 | — |
| 38 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | — |
| 39 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-chain-writes | — |
| 40 | `tests/mutator/view-flow-part-move.test.ts` | T008 | встроен в T008 | — |
| 41 | `tests/mutator/view-flow-part-move.test.ts` | T008 | встроен в T008 | — |
| 42 | `tests/mutator/view-flow-part-move.test.ts` | T008 | встроен в T008 | — |
| 43 | `tests/mutator/view-flow-part-move.test.ts` | T008 | встроен в T008 | — |
| 44 | `tests/mutator/view-flow-part-move.test.ts` | T008 | встроен в T008 | — |
| 45 | `tests/mutator/view-flow-part-move.test.ts` | T008 | встроен в T008 | — |
| 46 | `tests/mutator/view-flow-part-move.test.ts` | T008 | встроен в T008 | — |
| 47 | `tests/mutator/view-flow-part-move.test.ts` | T008 | встроен в T008 | — |
| 48 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move | — |
| 49 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move | — |
| 50 | `tests/cli/cli-operation-commands.test.ts` | test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move | тест-задача test:likec4-mutator:tests/cli/cli-operation-commands.test.ts@G-part-move | — |
| 51 | `tests/mutator/view-address.test.ts` | test:likec4-mutator:tests/mutator/view-address.test.ts@G-part-move | тест-задача test:likec4-mutator:tests/mutator/view-address.test.ts@G-part-move | — |
| 52 | `tests/mutator/generated-view-writes.test.ts` | test:likec4-mutator:tests/mutator/generated-view-writes.test.ts@G-part-move | тест-задача test:likec4-mutator:tests/mutator/generated-view-writes.test.ts@G-part-move | — |
| 53 | `tests/cli/cli-view-address.test.ts` | test:likec4-mutator:tests/cli/cli-view-address.test.ts@G-part-move | тест-задача test:likec4-mutator:tests/cli/cli-view-address.test.ts@G-part-move | — |

## Счётчики для отчёта

- задач 16 (реализации 7 · фундамент 2 · тест-задач 7)
- строк матрицы 53, из них встроено 31 (файлов встроено 5); new 45 · fix 8
- групп 3 · потоков 1
- требований 16, со строкой матрицы 13
