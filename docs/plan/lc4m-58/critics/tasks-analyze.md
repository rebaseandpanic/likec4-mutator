# Relationship task trace

**Head** lc4m-58 · **Implementation** lc4m-58.2 · **Review node** lc4m-58.2.1

Requirements [spec.md](../spec.md), plan [plan.md](../plan.md) and coverage [tests.md](../tests.md). The tracker bodies and `blocks` edges were read back after creation. The specification is the source of truth for expected behavior.

## Requirements, implementation and tests

| Specification ID | Plan tasks | Matrix rows | Skein owners | Ownership | Gap |
| --- | --- | --- | --- | --- | --- |
| US-1 | T004 | L01, L02 | lc4m-58.2.3.1 | embedded in lc4m-58.2.3.1 | — |
| US-2 | T002, T003, T005, T009 | C01, C02, C03, C04, C05, I02 | lc4m-58.2.2.3, lc4m-58.2.3.2 | embedded in lc4m-58.2.2.3, embedded in lc4m-58.2.3.2 | — |
| US-3 | T001, T002, T005 | I01, I02, I03, I04, I05, I06 | lc4m-58.2.3.2 | embedded in lc4m-58.2.3.2 | — |
| US-4 | T001, T008 | D01, D03 | lc4m-58.2.4.2 | embedded in lc4m-58.2.4.2 | — |
| US-5 | T008 | D02, D03, D04 | lc4m-58.2.4.2 | embedded in lc4m-58.2.4.2 | — |
| US-6 | T007 | A01, A02, A03, A04 | lc4m-58.2.4.1 | embedded in lc4m-58.2.4.1 | — |
| US-7 | T006 | N01, N02, N03 | lc4m-58.2.3.3 | embedded in lc4m-58.2.3.3 | — |
| US-8 | T001, T003, T007, T008, T009 | U01, U02, U03 | lc4m-58.2.4.3 | embedded in lc4m-58.2.4.3 | — |
| US-9 | T001, T002 | E01, E02, E03, E04 | lc4m-58.2.2.2 | embedded in lc4m-58.2.2.2 | — |
| INV-1 | T002, T005, T007, T008, T009 | I01, A01, A04, U01, P01 | lc4m-58.2.3.2, lc4m-58.2.4.1, lc4m-58.2.4.3, lc4m-58.2.4.4 | embedded in lc4m-58.2.3.2, embedded in lc4m-58.2.4.1, embedded in lc4m-58.2.4.3, test task lc4m-58.2.4.4 | — |
| INV-2 | T002, T003, T004, T005, T006, T007, T008, T009 | E03, C04, L02, I04, N03, A02, A04, D04, U02, P01, P02 | lc4m-58.2.2.2, lc4m-58.2.2.3, lc4m-58.2.3.1, lc4m-58.2.3.2, lc4m-58.2.3.3, lc4m-58.2.4.1, lc4m-58.2.4.2, lc4m-58.2.4.3, lc4m-58.2.4.4 | embedded in lc4m-58.2.2.2, embedded in lc4m-58.2.2.3, embedded in lc4m-58.2.3.1, embedded in lc4m-58.2.3.2, embedded in lc4m-58.2.3.3, embedded in lc4m-58.2.4.1, embedded in lc4m-58.2.4.2, embedded in lc4m-58.2.4.3, test task lc4m-58.2.4.4 | — |
| INV-3 | T003, T005, T006, T007, T008, T009 | C02, C03, L01, I01, I06, N02, D02, U01 | lc4m-58.2.2.3, lc4m-58.2.3.1, lc4m-58.2.3.2, lc4m-58.2.3.3, lc4m-58.2.4.2, lc4m-58.2.4.3 | embedded in lc4m-58.2.2.3, embedded in lc4m-58.2.3.1, embedded in lc4m-58.2.3.2, embedded in lc4m-58.2.3.3, embedded in lc4m-58.2.4.2, embedded in lc4m-58.2.4.3 | — |
| INV-4 | T002, T003, T004, T005 | E01, E03, C04, I02, I03, I04, I06 | lc4m-58.2.2.2, lc4m-58.2.2.3, lc4m-58.2.3.2 | embedded in lc4m-58.2.2.2, embedded in lc4m-58.2.2.3, embedded in lc4m-58.2.3.2 | — |
| INV-5 | T002, T003, T004, T005, T006, T008, T009 | C01, C02, C03, L01, I02, D01, U01 | lc4m-58.2.2.3, lc4m-58.2.3.1, lc4m-58.2.3.2, lc4m-58.2.4.2, lc4m-58.2.4.3 | embedded in lc4m-58.2.2.3, embedded in lc4m-58.2.3.1, embedded in lc4m-58.2.3.2, embedded in lc4m-58.2.4.2, embedded in lc4m-58.2.4.3 | — |
| INV-6 | T002, T003, T004, T005, T006, T007, T008, T009 | L02, N03, U02, P01 | lc4m-58.2.3.1, lc4m-58.2.3.3, lc4m-58.2.4.3, lc4m-58.2.4.4 | embedded in lc4m-58.2.3.1, embedded in lc4m-58.2.3.3, embedded in lc4m-58.2.4.3, test task lc4m-58.2.4.4 | — |
| SC-001 | T004 | L01, L02 | lc4m-58.2.3.1 | embedded in lc4m-58.2.3.1 | — |
| SC-002 | T002, T003, T005, T009 | C01, C02, C03, C04, I02 | lc4m-58.2.2.3, lc4m-58.2.3.2 | embedded in lc4m-58.2.2.3, embedded in lc4m-58.2.3.2 | — |
| SC-003 | T001, T002, T005 | I01, I02, I03, I04, I05, I06 | lc4m-58.2.3.2 | embedded in lc4m-58.2.3.2 | — |
| SC-004 | T001, T008 | D01, D03 | lc4m-58.2.4.2 | embedded in lc4m-58.2.4.2 | — |
| SC-005 | T008 | D02, D03, D04 | lc4m-58.2.4.2 | embedded in lc4m-58.2.4.2 | — |
| SC-006 | T007 | A01, A02, A03, A04, P01 | lc4m-58.2.4.1, lc4m-58.2.4.4 | embedded in lc4m-58.2.4.1, test task lc4m-58.2.4.4 | — |
| SC-007 | T006 | N01, N02, N03, P01 | lc4m-58.2.3.3, lc4m-58.2.4.4 | embedded in lc4m-58.2.3.3, test task lc4m-58.2.4.4 | — |
| SC-008 | T001, T003, T007, T008, T009 | U01, U02, P01 | lc4m-58.2.4.3, lc4m-58.2.4.4 | embedded in lc4m-58.2.4.3, test task lc4m-58.2.4.4 | — |
| SC-009 | T001, T002 | E01, E02, E03 | lc4m-58.2.2.2 | embedded in lc4m-58.2.2.2 | — |
| SC-010 | T002, T003, T004, T005, T006, T007, T008, T009 | E04, C05, L02, I05, N02, A03, D03, U03, P01, P02 | lc4m-58.2.2.2, lc4m-58.2.2.3, lc4m-58.2.3.1, lc4m-58.2.3.2, lc4m-58.2.3.3, lc4m-58.2.4.1, lc4m-58.2.4.2, lc4m-58.2.4.3, lc4m-58.2.4.4 | embedded in lc4m-58.2.2.2, embedded in lc4m-58.2.2.3, embedded in lc4m-58.2.3.1, embedded in lc4m-58.2.3.2, embedded in lc4m-58.2.3.3, embedded in lc4m-58.2.4.1, embedded in lc4m-58.2.4.2, embedded in lc4m-58.2.4.3, test task lc4m-58.2.4.4 | — |

## Ownership by file

| Test file | Code task | Rows | Skein owner | Form |
| --- | --- | --- | --- | --- |
| `tests/mutator/project-imported-relationships.test.ts` | T002 | E01, E02, E03 | lc4m-58.2.2.2 | embedded |
| `tests/cli/cli-authored-extends.test.ts` | T002 | E04 | lc4m-58.2.2.2 | embedded |
| `tests/mutator/relationship-text-unset.test.ts` | T003 | C01, C02, C03, C04, C05 | lc4m-58.2.2.3 | embedded |
| `tests/mutator/add-relationship-forms.test.ts` | T004 | L01, L02 | lc4m-58.2.3.1 | embedded |
| `tests/mutator/logical-relationship-identity.test.ts` | T005 | I01, I02, I03, I04, I05, I06 | lc4m-58.2.3.2 | embedded |
| `tests/mutator/relationship-navigation.test.ts` | T006 | N01, N02, N03 | lc4m-58.2.3.3 | embedded |
| `tests/mutator/deployment-relationships-write.test.ts` | T007 | A01, A02 | lc4m-58.2.4.1 | embedded |
| `tests/cli/cli-deployment-relationship-address.test.ts` | T007 | A03, A04 | lc4m-58.2.4.1 | embedded |
| `tests/mutator/deployment-relationship-placement.test.ts` | T008 | D01, D02, D03, D04 | lc4m-58.2.4.2 | embedded |
| `tests/mutator/deployment-relationship-identity.test.ts` | T009 | U01, U02, U03 | lc4m-58.2.4.3 | embedded |
| `tests/cli/cli-apply-publication.test.ts` | T006, T007, T009 | P01, P02 | lc4m-58.2.4.4 | test task |

T001 relies on existing connector tests for its regression checkpoint. The 33 new or updated matrix rows belong to the owners in the table. All are unit and run in the implementation wave. P01 and P02 share one test task after their three code prerequisites. The publication task owns the combined late apply proof. T009 is accepted on its own U01, U02 and U03 results.

## Recorded group order and dependencies

| Plan item | Skein task | Waits for |
| --- | --- | --- |
| T001 | lc4m-58.2.2.1 | — |
| T002 | lc4m-58.2.2.2 | lc4m-58.2.2.1 |
| T003 | lc4m-58.2.2.3 | lc4m-58.2.2.1, lc4m-58.2.2.2 |
| T004 | lc4m-58.2.3.1 | lc4m-58.2.2.1, lc4m-58.2.2.2, lc4m-58.2.2.3 |
| T005 | lc4m-58.2.3.2 | lc4m-58.2.2.1, lc4m-58.2.2.2, lc4m-58.2.2.3, lc4m-58.2.3.1 |
| T006 | lc4m-58.2.3.3 | lc4m-58.2.3.2 |
| T007 | lc4m-58.2.4.1 | — |
| T008 | lc4m-58.2.4.2 | lc4m-58.2.2.1, lc4m-58.2.4.1 |
| T009 | lc4m-58.2.4.3 | lc4m-58.2.2.1, lc4m-58.2.2.3, lc4m-58.2.4.1, lc4m-58.2.4.2 |
| Publication | lc4m-58.2.4.4 | lc4m-58.2.3.3, lc4m-58.2.4.1, lc4m-58.2.4.3 |

The group nodes are lc4m-58.2.2, lc4m-58.2.3 and lc4m-58.2.4 in G1, G2 and G3 order. The readback returned ten task bodies and twenty directed blocking edges. T001 has no blockers. The publication test task waits on T006, T007 and T009. Embedded rows have their specified code prerequisites, and no edge points to a deferred final-test task.

## Residuals for the completeness review

- ОСТ-4-1 · MAJOR · лимит владельца · этап 4, круг 1 · E02, E03, I02, I03 and I04 jointly prove edited and unchanged physical scopes where workspace membership permits them. → носитель: критик полноты
- ОСТ-3-3 · MAJOR · лимит владельца · этап 4, круг 1 · D03 distinguishes the fields for explicit `top` plus `file` and `extend`, `nested` and omitted placement. → носитель: критик полноты
- ОСТ-3-4 · MAJOR · лимит владельца · этап 4, круг 1 · Transport rows require the effective result of each field, including nullable navigation, the original identity filters, and implicit-source nested placement. → носитель: критик полноты
- ОСТ-4-4 · MAJOR · лимит владельца · этап 4, круг 1 · N01 distinguishes the first eligible dynamic navigation from a later eligible occurrence. → носитель: критик полноты
- ОСТ-4-5 · MAJOR · лимит владельца · этап 4, круг 1 · D02 and U01 bind through a physical instance to a canonical imported descendant, and U02 differentiates `.id` and `.element` failures. → носитель: критик полноты
- ОСТ-4-6 · MAJOR · лимит владельца · этап 4, круг 1 · C04 and C05 reject a shared, read-only or unprovable required rewrite during null clear. U01 combines own clear with final-kind fallback. → носитель: критик полноты
- ОСТ-4-7 · MAJOR · лимит владельца · этап 4, круг 1 · A02, A03, A04 and P01 separate file alias normalization and host spelling from staged occurrence recalculation. → носитель: критик полноты
- ОСТ-4-8 · MAJOR · лимит владельца · этап 4, круг 1 · E01, E03, D01 and U01 preserve explicit bracket, dot transition rules and existing contribution conflicts. → носитель: критик полноты

All eight items above were checked in the task bodies and cleared by the completeness reviewer.

## Known residuals

- ОСТ-5-1 · BLOCKER · лимит владельца · этап 5, круг 1 · The repaired acceptance of lc4m-58.2.4.3 covers U01, U02 and U03. Confirm that the publication task lc4m-58.2.4.4 owns the later P01 proof and waits for T009. → носитель: ревью волны с T009
- ОСТ-5-2 · MAJOR · лимит владельца · этап 5, круг 1 · Check the corrected SC-010 link to L02 owned by lc4m-58.2.3.1. → носитель: ревью волны с T004
- ОСТ-5-3 · MAJOR · лимит владельца · этап 5, круг 1 · Check the repaired table columns for US-1, the first file owner, and T001 and the repaired marker for ОСТ-4-1. → носитель: ревью первой волны
