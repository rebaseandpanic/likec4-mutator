# lc4m-59 · Stage 5 · traceability (spec → plan → test rows → Skein)

Inputs: `docs/plan/lc4m-59/spec.md`, `docs/plan/lc4m-59/plan.md`, `docs/plan/lc4m-59/tests.md` (R001–R080) at `75e2858`; tree under `lc4m-59.2` read from Skein. Row ownership: every row is owned by its `[TEST]` plan task (de-dup); no test file is embedded in a `## Тесты` section and no separate test-file card exists.

## Plan task → Skein

| Plan | Skein | Group node | Kind | Rows | Ownership form |
|---|---|---|---|---|---|
| T001 | lc4m-59.2.2.1 | lc4m-59.2.2 (G1) | foundation (baseline) | — | — |
| T002 | lc4m-59.2.2.2 | lc4m-59.2.2 (G1) | foundation | — | — |
| T003 | lc4m-59.2.2.3 | lc4m-59.2.2 (G1) | implementation `[TEST]` | R001–R012 | задача плана [TEST] lc4m-59.2.2.3 |
| T004 | lc4m-59.2.2.4 | lc4m-59.2.2 (G1) | foundation | — | — |
| T005 | lc4m-59.2.3.1 | lc4m-59.2.3 (G2) | implementation `[TEST]` | R013–R016 | задача плана [TEST] lc4m-59.2.3.1 |
| T006 | lc4m-59.2.3.2 | lc4m-59.2.3 (G2) | implementation `[TEST]` | R017–R018 | задача плана [TEST] lc4m-59.2.3.2 |
| T007 | lc4m-59.2.4.1 | lc4m-59.2.4 (G3) | implementation `[TEST]` | R019–R028 | задача плана [TEST] lc4m-59.2.4.1 |
| T008 | lc4m-59.2.4.2 | lc4m-59.2.4 (G3) | implementation `[TEST]` | R029–R040, R077–R079 | задача плана [TEST] lc4m-59.2.4.2 |
| T009 | lc4m-59.2.5.1 | lc4m-59.2.5 (G4) | implementation `[TEST]` | R041–R048 | задача плана [TEST] lc4m-59.2.5.1 |
| T010 | lc4m-59.2.5.2 | lc4m-59.2.5 (G4) | implementation `[TEST]` | R049–R056 | задача плана [TEST] lc4m-59.2.5.2 |
| T011 | lc4m-59.2.6.1 | lc4m-59.2.6 (G5) | implementation `[TEST]` | R057–R065 | задача плана [TEST] lc4m-59.2.6.1 |
| T012 | lc4m-59.2.6.2 | lc4m-59.2.6 (G5) | implementation `[TEST]` | R066–R073, R080 | задача плана [TEST] lc4m-59.2.6.2 |
| T013 | lc4m-59.2.7.1 | lc4m-59.2.7 (G6) | test `[TEST]` | R074–R076 | задача плана [TEST] lc4m-59.2.7.1 |
| T014 | lc4m-59.2.7.2 | lc4m-59.2.7 (G6) | docs | — | — |
| T015 | lc4m-59.2.7.3 | lc4m-59.2.7 (G6) | final verification (Stage 7) | — | — |

Shared test paths (one stream, chained by edges): `tests/cli/cli-operation-commands.test.ts` — T007 → T008 → T013; `tests/cli/cli-view-create.test.ts` — T005 → T006; `tests/helpers/likec4-model.ts` (oracle helper) — T011 → T012.

## Spec id → plan → rows → Skein

| Spec id | Plan tasks | Test rows | Skein | Form | Gap? |
|---|---|---|---|---|---|
| US-1, SC-001 | T007 (T012 rename into generated id, T013) | R019–R028, R080, R074 | lc4m-59.2.4.1, .2.6.2, .2.7.1 | [TEST] | no |
| US-2, SC-002 | T003, T005, T008 (move by address), T013 | R001–R016, R037, R077, R075 | lc4m-59.2.2.3, .2.3.1, .2.4.2, .2.7.1 | [TEST] | no |
| US-3, SC-003 | T006 | R017–R018 | lc4m-59.2.3.2 | [TEST] | no |
| US-4, SC-004 | T009 (non-converting examples), T010 | R046, R049–R056 | lc4m-59.2.5.1, .2.5.2 | [TEST] | no |
| US-5, SC-005 | T009 | R041–R048 | lc4m-59.2.5.1 | [TEST] | no |
| US-6, SC-006 | T008 | R029–R040, R077–R079 | lc4m-59.2.4.2 | [TEST] | no |
| US-7, SC-007 | T011, T012 | R057–R073, R080 | lc4m-59.2.6.1, .2.6.2 | [TEST] | no |
| Binding rule | T004, T007, T008, T009, T010 | R019–R024, R034–R035, R044–R045, R052, R078–R079 | .2.2.4, .2.4.1, .2.4.2, .2.5.1, .2.5.2 | foundation + [TEST] | no (T004 has no rows by plan: gated through consumers) |
| INV-1 | T003, T005, T008, T012, T013 | R007, R016, R037, R069, R074 | as above | [TEST] | no |
| INV-2 | T004, T007–T010, T013 | refusal rows of each (files unchanged), R074 | as above | [TEST] | no |
| INV-3 | T007–T010 | R025, R039, R048, R056 | as above | [TEST] | no |
| INV-4 | T003, T007, T008 | R011, R024(a), R031 | as above | [TEST] | no |
| INV-5 | T003, T011, T012 | R002, R061, R066 | as above | [TEST] | no |
| INV-6 | T002, T003, T005–T013 | R008, R015, R026, R038, R047, R055, R065, R073, R076 | as above | [TEST] | no |
| SC-008 | T002–T014, T015 | R076; guides/coverage — "Not tested" (T014 cross-read, lint) | .2.7.2, .2.7.3 | docs / final | no |
| Contracts (selector, authored read, creation, rename, write results, update, move, generated views, machine reasons, CLI/apply) | per plan traceability | per rows above | per tasks above | [TEST] | no |
| Out: `generateView` unchanged; released texts | T005, T006 | "Not tested" (existing suites) | .2.3.1, .2.3.2 | — | no |
| Testing (spec section) | T001, T015 | — | .2.2.1, .2.7.3 | foundation / final | no |

## Residual carriers

| Residual | Class | Carried in |
|---|---|---|
| ОСТ-3-1 · BLOCKER — plan edits after plan critique and both Stage 4 repairs not re-reviewed | plan/test-plan critique limit | completeness critic round 1 (this stage); bodies of T003, T004, T007, T008, T009, T011, T012 (+ all row owners via the tests.md row); wave reviews |
| ОСТ-3-2 · MAJOR — unmirrored build/join throw points beyond colour and join | plan limit | body of T012 (audit + R072 fixture per point) |

## Completeness critic

Round 1 of 1 (Codex): `critics/tasks-codex.md`, NOT-READY (6 BLOCKER, 1 MAJOR, 2 MINOR). B1 went to the owner (decision A: released write permissions kept). B1–B4 and M1 were repaired upstream in the spec, plan and test plan, B5 and B6 were partly accepted (plan wording; T015 acceptance), m1 was accepted and m2 rejected. The structural fixes were applied without a re-check at the owner limit: TASKS-READY (лимит владельца).

## Known residuals

| Id | Severity | Finding | Fixed in | Carrier |
|---|---|---|---|---|
| ОСТ-5-1 | BLOCKER | B1: scenarios that edit a file several projects read were unreachable. The owner decision rewrote the spec («Write permissions», edge cases, SC-001/005/006), plan T007–T009 and rows R021–R024, R032–R034, R038, R043, R044, R047, R052, R076, R078. Not re-reviewed. | spec, plan, tests.md; bodies of lc4m-59.2.4.1 (T007), .2.4.2 (T008), .2.5.1 (T009), .2.5.2 (T010), .2.7.1 (T013) | Review of the waves with these tasks: check the bodies against the new spec text and rows, and that fixtures use public loading only |
| ОСТ-5-2 | BLOCKER | B2 + B3: P3 element-view parent and flat/bound order; R072 split (duplicate refused, failed list rejects) and two new cases. Not re-reviewed. | plan P3, T012; R072; body of lc4m-59.2.6.2 (T012) | Review of the wave with T012 |
| ОСТ-5-3 | BLOCKER | B4: R076(a) without the addressed `--type dynamic`; R076(c) replaced by addressed-move refusal parity. Not re-reviewed. | R076; body of lc4m-59.2.7.1 (T013) | Review of the wave with T013 |
| ОСТ-5-4 | MAJOR | M1: physical key of an unnamed view (header `view` keyword, carried by `carry`). Not re-reviewed. | plan P2, T004, T008; bodies of lc4m-59.2.2.4 (T004), .2.4.2 (T008) | Review of wave 1 (T004) and of the wave with T008 |
| ОСТ-5-5 | BLOCKER | B6: gate wording aligned to the one unit run per wave; T015 acceptance names the `[набор] … · база` record, not T001. | plan gates; bodies of lc4m-59.2.2.2–.2.2.4, .2.7.3 | Review of wave 1 (tree check: bodies of T002–T004) |
