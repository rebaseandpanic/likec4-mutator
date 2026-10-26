# Test-plan rationale: lc4m-15.32.1, v1 (for executors)

Matrix: `tests.md`. This file explains the choices; the checks themselves are in the matrix.

## 1. Ownership projection

| Test file | Rows | Waits for code | Embedded in |
|---|---|---|---|
| `tests/query/styles-fixtures.test.ts` (new) | 1 | T002 | T002 |
| `tests/query/view-styles-read.test.ts` (new) | 2–4 | T007 | T007 |
| `tests/query/view-rules-read.test.ts` | 5 | T007 | T007 |
| `tests/query/view-properties-read.test.ts` (new) | 6, 7 | T008 | T008 |
| `tests/query/views-blocks-read.test.ts` (new) | 8 | T009 | T009 |
| `tests/cli/cli-read-commands.test.ts` | 9 / 11 | T009 / T010 | T009 / T010 (separate rows) |
| `tests/query/globals-read.test.ts` (new) | 10 | T010 | T010 |
| `tests/query/reference-catalogue.test.ts` | 12 / 46 | T006 / T026 | T006 / T026 |
| `tests/query/reference-snapshot.test.ts` | 13 | T006 | T006 |
| `tests/mutator/view-styles-write.test.ts` (new) | 14–19 | T016 | T016 |
| `tests/cli/cli-apply-view-styles.test.ts` (new) | 20 | T016 | T016 |
| `tests/cli/cli-apply-views.test.ts` | 21 | T016 | T016 |
| `tests/cli/cli-operation-commands.test.ts` | 22, 25, 27*, 31, 34*, 36*, 38*, 40*, 42*, 44* | T016 … T025 | each its own task (P1) |
| `tests/mutator/view-rules-update.test.ts` (new) | 23, 24 | T017 | T017 |
| `tests/mutator/view-rules-move.test.ts` (new) | 26, 27 | T018 | T018 |
| `tests/mutator/views-update-properties.test.ts` (new) | 28–30 | T019 | T019 |
| `tests/mutator/views-folders.test.ts` (new) | 32–34 | T020 | T020 |
| `tests/mutator/views-blocks-write.test.ts` (new) | 35, 36 | T021 | T021 |
| `tests/mutator/globals-add.test.ts` (new) | 37, 38 | T022 | T022 |
| `tests/mutator/globals-rules.test.ts` (new) | 39, 40 | T023 | T023 |
| `tests/mutator/globals-rename.test.ts` (new) | 41, 42 | T024 | T024 |
| `tests/mutator/globals-remove.test.ts` (new) | 43–45 | T025 | T025 |
| `tests/query/kind-places.test.ts` | 47 | T026 | T026 |
| `add-references-stability`, `rename-element`, `move-element`, `remove-element-references`, `deployment-remove-references`, `views-remove`, `specification-rename-remove` (`tests/mutator/`) | 48–54 | T026 | T026 (one commit with the switch) |
| `tests/mutator/global-references.test.ts` (new) | 55–61 | T026 | T027 [TEST] |
| `tests/cli/cli-apply-global-references.test.ts` (new) | 62 | T026 | T027 [TEST] |

\* Rows that span two files name one owner; the CLI part goes in the same task's commit.

Checks:
- Every row is `wave`; there are no `final` rows.
- Each row has exactly one owner.
- No "Needed for the run" entry is later than its owner. The fixtures come from T001 and the oracle from T002/T003, all before their consumers. The helper's Globals boundary is embedded in T026 itself.
- No plan task depends on the owner of its own rows. T027 is the only test task. It depends on T026, and only G8 (docs and release) comes after it.
- The guard literal in `cli-operation-commands.test.ts` ("34 generated commands", line 711) goes to 35 (T017), 36 (T018), 40 (T021), 44 (T022), 48 (T023), 49 (T024) and 50 (T025). T016, T019 and T020 add no operation.

## 2. Existing tests searched (transitive inventory)

- **Changed boundary `UNMODELLED_TYPES` / `rejectCapturedName` / `resolveGlobalReference` (T026).**
  - Callers of `rejectCapturedName`: `addElement`, `renameElement` (newName), `addView`, `addDeploymentNode`, `addDeploymentInstance`.
  - Test files asserting `global-or-import` or a global place: `reference-catalogue`, `add-references-stability` (rows 10b, 12, 14, 18; rows 17 and 19 are unaffected), `rename-element` (row 90 ×2), `move-element` (row 106), `remove-element-references` (rows 44, 51, 1189, 1239, 1250, 1306), `deployment-remove-references` (row 63), `views-remove` (row 68), `specification-rename-remove` (rows 120, 122, 784, 793, CASES).
  - `kind-places.test.ts` is not in the plan's pinned list, but changes transitively through `linkedKindReferences.unmodelled` (row 47). Its "FX has unmodelled places" precondition stays true: the `opt` block in `refs-flows/views2.c4` holds `-[calls]->`.
- **Plan's pinned list, verified.**
  - `view-rules-write.test.ts`: no assertion found that INV-7 changes. Row 69 "exclude in a dynamic view → `rule.kind`" stays; the C2 escapes into globals stay rejected on `rule.expression`; the MODEL's `global` block only feeds Wv, where LINK uses `linkedViewReferences`, which skips globals. The executor keeps it unchanged. If T016 or T026 turns a case red, treat it under guidelines §9, never by weakening (see the friction note of the test-plan author).
  - `specification-write.test.ts` row 115 (D107): `addKind` / `addTag` named like the element reference `fresh` in a global predicate creates no kind place there. It stays accepted, so there is no fix row (only the description word "unmodelled" is stale).
  - `cli-apply-views.test.ts:212`: confirmed, row 21. Line 349 (escape into a global) stays.
- **Oracle helpers touched (all in `tests/helpers/likec4-model.ts`).**
  - `linkedCatalogueReferences` is consumed by `reference-snapshot`, `reference-catalogue`, `move-element`, `cli-apply-references`, `deployment-remove-references`, `remove-element-references`, `rename-element` and `add-references-stability`. Two changes reach these consumers: T003 adds global-reference entries, and T026 adds the Globals boundary.
  - `expectSigmaImage`: its construct key for Globals is `${file} Globals`, which is still valid. Its σ mapping must pass `{ global }` targets through unchanged.
  - `expectSameRules` (T007) reaches every Wv caller (`views-add`, `views-update`, `edge-cases`, `view-steps-*`, `cli-apply-views`, `view-rules-write`, `views-remove`) through `expectViewsAgreeWithLikeC4`. These become stricter, with no edit.
  - `computedViews` (T002) keeps its fields, so its 13 consumers are unchanged.
- **Read guards.**
  - `cli-read-commands.test.ts` has no completeness guard over the read table; rows 9 and 11 add cases.
  - `cli-operation-commands.test.ts` excludes `get-` / `list-` commands from its count, so the new read commands do not change it.
- **`removeDeploymentExtend`.** Today it rejects with a plain `InvalidWriteError(node)` whose message lists deployment-view references (`mutator.ts:3407`, `:4479`). The existing test `deployment-extends-write.test.ts:265` stays.

## 3. KT literal (expected side of rows 4, 8, 10, 16, 36, 40)

Copied from spec FR-002:

| Container | Kinds |
|---|---|
| element view | include, exclude, globalPredicate, group, style, globalStyle, autoLayout, rank |
| dynamic view | include, globalPredicate, style, globalStyle, autoLayout |
| deployment view | include, exclude, style, autoLayout, includeAncestors |
| group | include, exclude, globalPredicate, group |
| `views` block | style, globalStyle |
| predicate group | include, exclude |
| dynamic predicate group | include |
| style group | style |

`autoLayout` is in the table but is never an input of add, replace or update (US-6 "Kinds covered"); it is a separate rejection. Read coverage takes the pairs from LikeC4's parse, not from the library.

## 4. Literal inputs and expected values

**a) Row 1.** Spec: `element app`, `deploymentNode env`, `deploymentNode vm`. Model: `app = app`. Deployment: `env prod { vm n { i = instanceOf app } }`. View: `deployment view d { include prod.n.i \n style prod.n.i { color red } }`. Observed in plan probes: `include env.n.i` with a style computed `color: "red"`.

**b) Rows 7 and 29 layouts.** The view is `view v {` … `}`; replacement is with `3`.

| Layout | Read `value` / `inModel` | Replace | Remove |
|---|---|---|---|
| `order -1;` alone on its line | −1 / false | `order 3;` | line removed |
| `order -1 include * }` | −1 / false | `order 3 include * }` | ` include * }` |
| `order 1.5 include * }` | 1.5 / false | `order 3 include * }` | ` include * }` |
| `order 1.5 }` | 1.5 / false | `order 3 }` | ` }` |
| `order`⏎`    -1` | −1 / false | `order 3` | both lines removed |
| `order`⏎`    1.5` | 1.5 / false | `order 3` | both lines removed |
| `order /* c */ -1` | −1 / oracle | `order 3` | line removed |
| `order // c`⏎`    -1` | −1 / oracle | `order 3` | lines removed |
| `order include *` | none / false | — | — |

- Every byte outside the span is identical: the following rule, the `}`, preceding text, CRLF.
- `inModel` is asserted as `parsedViews(...).view.order !== undefined`, never against a mirrored predicate.
- The probe table in plan "Technical context" gives the CST and AST for the first four layout families.

**c) Row 18.** `model { cloud = system { api = service; db = service } other = system { x = service } }`. `view v of cloud { include *, cloud.*; rank same { api, cloud.db } }`. The LikeC4 diagnostic is asserted first, as a precondition. `areSame` in `validation/view-checks.mjs` compares written parent chains (plan "Technical context").

**d) Row 48 capture.** It mirrors the existing views-block case at `add-references-stability.test.ts:374`: `app = service { api = service { leaf = service } }`, with `global { predicateGroup g { include api.leaf } }`. Before the write, the oracle links `api.leaf` to `app.api.leaf`. In the same text written by hand with a root `api`, it links elsewhere. `addElement(null, { name: 'api' })` is BI on `name`.

**e) Row 61 capture.** `deployment { vm prod { i1 = instanceOf app } }`, with `global { predicateGroup g { include i1 } }`. The oracle links `i1` to the instance `prod.i1`. In the text written by hand with a root node `i1`, the oracle links it to that node (linker order: element, then node, then instance). If the oracle does not show the re-target, the capture case does not exist and the executor reports it.

**f) Expected sources.**
- Computed node style, groups, ranks, variant, routing, order and title come from LikeC4's computed view (T002 helper). Expected values are spec literals (the written color and shape), or CMP against a hand-written equivalent text.
- Rejection fields come from the plan's field paths (`rule.<f>`, `patch.<f>`, `address.path`, `to`, `from.path`, `name`, `newName`, `type`, `folder`, `order`, `routing`, `variant`, `block.index` / `block.file`). Where the plan names none, the executor takes the field from the method's JSDoc at that task and pins it in the test.
- `RemovalReference` expectations use the existing `at()` / `ref()` helpers on the test's own literals. `global` / `viewsBlock` are P16 additions.

## 5. Discriminating notes (mechanisms)

- **Pairing (P15, P20).**
  - Without `expectedPrefix`, the carried or rewritten references of the rename and move have no partner, and the snapshot throws "not found after the write", so rows 32 and 41 go red (the write must succeed).
  - Without `expectedTarget`, a global-reference target `global:ns:old` compares unequal to `new`, so the rename is rejected and row 41 goes red.
  - Keyed wrongly (definition frame by ordinal only): row 13 gives equal texts in two definitions the same key.
  - Exemption: see "Not covered".
- **Recursive boundary (P19).** `[0,0,0]→[0,0,2]` and `[0,0,0]→[0,1,0]` are exactly the depth-3 cases where the step helper misreads, so reusing `isOwnBoundary` makes row 26 red.
- **KT.** The grid takes its expectation from the literal table, so wrong keying fails in at least one cell. The negative and positive cells per container pin each row.
- **NE / CP / GR / RS.** Each has a paired accept and reject input in the same row, so "built but not wired" (always accept) and "wired with a disabling threshold" (always reject) both fail.
- **Literal recovery.** The layouts were chosen so that line-bounded recovery, CST-bounded spans and AST values each fail at least one cell.
- **Snapshot keys.** See row 13.

## 6. Investigations and sequencing notes

- **`include <env>.**`** computes an empty deployment view (spike; plan Risks). This is tracker issue lc4m-50. No row depends on it; row 1 asserts that every fixture deployment view is nonempty.
- **Oracle Globals boundary.** It has to land in T026's commit (rows 46–54). It covers `unmodelledContainer` dropping `Globals`, `fqnRefRole` learning the global containers (`GlobalStyle`, predicates inside `GlobalPredicateGroup` / `GlobalDynamicPredicateGroup`), `linkedKindReferences.unmodelled`, and the `CatalogueReferenceRole` doc.
