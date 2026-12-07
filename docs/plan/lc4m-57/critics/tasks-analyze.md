# Traceability for authored LikeC4 extensions

lc4m-57 · Group G0 · lc4m-57.2.2 · [Requirements](../spec.md) · [Plan](../plan.md) · [Test matrix](../tests.md)

The Skein task bodies carry all 41 rows in 16 files. Nine rows in five files are embedded in T003 and T005. Eleven test tasks carry the other 32 rows.

Skein lists 19 tasks and 57 blocking dependencies inside G0. Both foundation tasks have zero blockers. Each edge points from a dependent task to an earlier prerequisite in the group. The checks found every dependency named in the plan and matrix.

| Requirement IDs | Plan tasks under test | Matrix row | Skein task | Ownership | Gap |
| --- | --- | ---: | --- | --- | --- |
| US-1, INV-1, SC-001 | [T003](../plan.md#T003) | 1 | `lc4m-57.2.2.3` | встроен в lc4m-57.2.2.3 | — |
| US-1, INV-1, SC-001 | [T003](../plan.md#T003) | 2 | `lc4m-57.2.2.3` | встроен в lc4m-57.2.2.3 | — |
| US-1, INV-1, SC-001 | [T003](../plan.md#T003) | 3 | `lc4m-57.2.2.3` | встроен в lc4m-57.2.2.3 | — |
| US-1, INV-1, INV-2, SC-001 | [T003](../plan.md#T003) | 4 | `lc4m-57.2.2.3` | встроен в lc4m-57.2.2.3 | — |
| US-1, INV-1, INV-2, SC-001 | [T003](../plan.md#T003) | 5 | `lc4m-57.2.2.3` | встроен в lc4m-57.2.2.3 | — |
| US-1, INV-1, INV-2, INV-5, SC-001 | [T001](../plan.md#T001), [T006](../plan.md#T006) | 6 | `lc4m-57.2.2.9` | тест-задача lc4m-57.2.2.9 | — |
| US-1, INV-1, INV-2, SC-001, SC-006 | [T001](../plan.md#T001), [T006](../plan.md#T006) | 7 | `lc4m-57.2.2.9` | тест-задача lc4m-57.2.2.9 | — |
| US-1, US-2, INV-2, SC-001, SC-002 | [T001](../plan.md#T001), [T004](../plan.md#T004) | 8 | `lc4m-57.2.2.10` | тест-задача lc4m-57.2.2.10 | — |
| US-2, INV-2, INV-5, INV-6, SC-002 | [T004](../plan.md#T004) | 9 | `lc4m-57.2.2.10` | тест-задача lc4m-57.2.2.10 | — |
| US-2, INV-5, SC-002 | [T002](../plan.md#T002), [T004](../plan.md#T004) | 10 | `lc4m-57.2.2.10` | тест-задача lc4m-57.2.2.10 | — |
| US-2, INV-2, INV-5, INV-6, SC-002 | [T004](../plan.md#T004) | 11 | `lc4m-57.2.2.11` | тест-задача lc4m-57.2.2.11 | — |
| US-2, INV-2, INV-5, SC-002 | [T002](../plan.md#T002), [T004](../plan.md#T004) | 12 | `lc4m-57.2.2.11` | тест-задача lc4m-57.2.2.11 | — |
| US-2, INV-5, INV-6, SC-002 | [T002](../plan.md#T002), [T004](../plan.md#T004) | 13 | `lc4m-57.2.2.12` | тест-задача lc4m-57.2.2.12 | — |
| US-2, INV-5, INV-6, SC-002 | [T002](../plan.md#T002), [T004](../plan.md#T004) | 14 | `lc4m-57.2.2.12` | тест-задача lc4m-57.2.2.12 | — |
| US-3, INV-2, INV-5, SC-003 | [T005](../plan.md#T005) | 15 | `lc4m-57.2.2.5` | встроен в lc4m-57.2.2.5 | — |
| US-3, INV-2, INV-5, SC-003 | [T005](../plan.md#T005) | 16 | `lc4m-57.2.2.5` | встроен в lc4m-57.2.2.5 | — |
| US-3, INV-4, INV-5, SC-003 | [T005](../plan.md#T005) | 17 | `lc4m-57.2.2.5` | встроен в lc4m-57.2.2.5 | — |
| US-3, INV-4, INV-5, SC-003 | [T005](../plan.md#T005) | 18 | `lc4m-57.2.2.5` | встроен в lc4m-57.2.2.5 | — |
| US-4, INV-2, INV-3, INV-6, SC-004 | [T006](../plan.md#T006) | 19 | `lc4m-57.2.2.9` | тест-задача lc4m-57.2.2.9 | — |
| US-4, INV-3, SC-004 | [T006](../plan.md#T006) | 20 | `lc4m-57.2.2.9` | тест-задача lc4m-57.2.2.9 | — |
| US-4, INV-1, INV-2, INV-3, INV-4, SC-004 | [T001](../plan.md#T001), [T006](../plan.md#T006) | 21 | `lc4m-57.2.2.9` | тест-задача lc4m-57.2.2.9 | — |
| US-4, INV-2, INV-4, INV-5, SC-004 | [T005](../plan.md#T005), [T006](../plan.md#T006) | 22 | `lc4m-57.2.2.9` | тест-задача lc4m-57.2.2.9 | — |
| US-4, INV-2, INV-4, SC-004 | [T005](../plan.md#T005), [T006](../plan.md#T006) | 23 | `lc4m-57.2.2.9` | тест-задача lc4m-57.2.2.9 | — |
| US-4, INV-2, INV-5, INV-6, SC-004 | [T006](../plan.md#T006) | 24 | `lc4m-57.2.2.9` | тест-задача lc4m-57.2.2.9 | — |
| US-4, INV-2, INV-5, INV-6, SC-004 | [T002](../plan.md#T002), [T006](../plan.md#T006) | 25 | `lc4m-57.2.2.9` | тест-задача lc4m-57.2.2.9 | — |
| US-4, INV-4, INV-5, SC-004 | [T002](../plan.md#T002), [T005](../plan.md#T005), [T006](../plan.md#T006) | 26 | `lc4m-57.2.2.9` | тест-задача lc4m-57.2.2.9 | — |
| US-5, INV-1, INV-2, INV-3, INV-6, SC-005 | [T007](../plan.md#T007) | 27 | `lc4m-57.2.2.13` | тест-задача lc4m-57.2.2.13 | — |
| US-5, INV-2, INV-3, SC-005 | [T001](../plan.md#T001), [T007](../plan.md#T007) | 28 | `lc4m-57.2.2.13` | тест-задача lc4m-57.2.2.13 | — |
| US-6, INV-1, INV-2, INV-5, SC-005 | [T002](../plan.md#T002), [T008](../plan.md#T008) | 29 | `lc4m-57.2.2.14` | тест-задача lc4m-57.2.2.14 | — |
| US-6, INV-2, INV-5, SC-005 | [T002](../plan.md#T002), [T008](../plan.md#T008) | 30 | `lc4m-57.2.2.15` | тест-задача lc4m-57.2.2.15 | — |
| US-6, INV-2, INV-5, INV-6, SC-005 | [T002](../plan.md#T002), [T008](../plan.md#T008) | 31 | `lc4m-57.2.2.16` | тест-задача lc4m-57.2.2.16 | — |
| US-6, INV-2, INV-5, SC-005 | [T008](../plan.md#T008) | 32 | `lc4m-57.2.2.16` | тест-задача lc4m-57.2.2.16 | — |
| US-2, US-3, US-6, INV-2, SC-002, SC-003, SC-005, SC-006 | [T001](../plan.md#T001), [T004](../plan.md#T004), [T005](../plan.md#T005), [T008](../plan.md#T008) | 33 | `lc4m-57.2.2.9` | тест-задача lc4m-57.2.2.9 | — |
| US-4, US-5, SC-006 | [T006](../plan.md#T006), [T007](../plan.md#T007) | 34 | `lc4m-57.2.2.17` | тест-задача lc4m-57.2.2.17 | — |
| US-2, US-3, US-6, INV-2, SC-006 | [T004](../plan.md#T004), [T005](../plan.md#T005), [T008](../plan.md#T008) | 35 | `lc4m-57.2.2.18` | тест-задача lc4m-57.2.2.18 | — |
| US-2, US-3, US-6, INV-1, INV-2, SC-006 | [T001](../plan.md#T001), [T004](../plan.md#T004), [T005](../plan.md#T005), [T008](../plan.md#T008) | 36 | `lc4m-57.2.2.18` | тест-задача lc4m-57.2.2.18 | — |
| US-1, US-4, INV-1, INV-2, SC-001, SC-006 | [T001](../plan.md#T001), [T003](../plan.md#T003), [T006](../plan.md#T006) | 37 | `lc4m-57.2.2.18` | тест-задача lc4m-57.2.2.18 | — |
| US-1, US-4, INV-1, INV-5, SC-006 | [T001](../plan.md#T001), [T005](../plan.md#T005), [T006](../plan.md#T006) | 38 | `lc4m-57.2.2.18` | тест-задача lc4m-57.2.2.18 | — |
| US-3, US-4, INV-1, INV-4, INV-5, SC-003, SC-004, SC-006 | [T001](../plan.md#T001), [T005](../plan.md#T005), [T006](../plan.md#T006) | 39 | `lc4m-57.2.2.18` | тест-задача lc4m-57.2.2.18 | — |
| US-1, US-4, INV-1, INV-5, INV-6, SC-006 | [T001](../plan.md#T001), [T006](../plan.md#T006) | 40 | `lc4m-57.2.2.19` | тест-задача lc4m-57.2.2.19 | — |
| US-2, US-3, US-4, US-5, US-6, INV-2, INV-3, SC-006 | [T004](../plan.md#T004), [T005](../plan.md#T005), [T006](../plan.md#T006), [T007](../plan.md#T007), [T008](../plan.md#T008) | 41 | `lc4m-57.2.2.18` | тест-задача lc4m-57.2.2.18 | — |

| Plan task | Skein implementation task |
| --- | --- |
| [T001](../plan.md#T001) | `lc4m-57.2.2.1` |
| [T002](../plan.md#T002) | `lc4m-57.2.2.2` |
| [T003](../plan.md#T003) | `lc4m-57.2.2.3` |
| [T004](../plan.md#T004) | `lc4m-57.2.2.4` |
| [T005](../plan.md#T005) | `lc4m-57.2.2.5` |
| [T006](../plan.md#T006) | `lc4m-57.2.2.6` |
| [T007](../plan.md#T007) | `lc4m-57.2.2.7` |
| [T008](../plan.md#T008) | `lc4m-57.2.2.8` |

## Residuals assigned for completeness review

| Residual | Matrix rows | Skein test carriers |
| --- | --- | --- |
| ОСТ-план-1 | 13, 14, 31 | `lc4m-57.2.2.12`, `lc4m-57.2.2.16` |
| ОСТ-план-2 | 17, 18, 22, 26, 39 | `lc4m-57.2.2.5`, `lc4m-57.2.2.9`, `lc4m-57.2.2.18` |
| ОСТ-план-3 | 15, 16, 33, 35, 36, 41 | `lc4m-57.2.2.5`, `lc4m-57.2.2.9`, `lc4m-57.2.2.18` |
| ОСТ-план-4 | 19, 20, 21, 27, 28 | `lc4m-57.2.2.9`, `lc4m-57.2.2.13` |
| ОСТ-план-5 | 35, 37, 38, 39, 40 | `lc4m-57.2.2.18`, `lc4m-57.2.2.19` |
| ОСТ-тест-1 | 13, 14 | `lc4m-57.2.2.12` |
| ОСТ-тест-2 | 17, 18, 22, 26, 39 | `lc4m-57.2.2.5`, `lc4m-57.2.2.9`, `lc4m-57.2.2.18` |
| ОСТ-тест-3 | 33, 36, 41 | `lc4m-57.2.2.9`, `lc4m-57.2.2.18` |
| ОСТ-тест-4 | 19, 20, 21, 27, 28 | `lc4m-57.2.2.9`, `lc4m-57.2.2.13` |
| ОСТ-тест-5 | 35, 37, 38, 39, 40 | `lc4m-57.2.2.18`, `lc4m-57.2.2.19` |
| ОСТ-тест-6 | 29, 30 | `lc4m-57.2.2.14`, `lc4m-57.2.2.15` |
| ОСТ-тест-7 | 8, 11, 12, 19, 21, 24, 28 | `lc4m-57.2.2.10`, `lc4m-57.2.2.11`, `lc4m-57.2.2.9`, `lc4m-57.2.2.13` |

## Known residuals

- ОСТ-полнота-1 · BLOCKER · лимит владельца · этап 5, круг 1 · Verify the full unit baseline before the first product edit. `lc4m-57.2.2` records the entry gate for work on `lc4m-57.2.2.1` and `lc4m-57.2.2.2`. Check the HEAD, Progon ID and test results in the baseline record. → носитель: ревью волны с этими задачами
- ОСТ-полнота-2 · MAJOR · лимит владельца · этап 5, круг 1 · Check the complete SDK, standalone and batch contract excerpts in `lc4m-57.2.2.9`, `lc4m-57.2.2.17` and `lc4m-57.2.2.18` and the corresponding tests. → носитель: ревью волны с этими задачами
- ОСТ-полнота-3 · MAJOR · лимит владельца · этап 5, круг 1 · Check the residual row and owner mapping above against both residual sections of the approved test plan and the listed task bodies. → носитель: ревью волны с этими задачами
