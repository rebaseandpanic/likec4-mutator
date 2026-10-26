# Test-plan rationale: lc4m-15.32.1, v2 (for executors)

Matrix: `tests.md` v2, after critique round 1 (F01–F10; D197–D200). This file explains the choices; the checks themselves are in the matrix.

## 1. Ownership projection

| Test file | Rows | Waits for code | Embedded in |
|---|---|---|---|
| `tests/query/view-styles-read.test.ts` (new) | 2–4 | T007 | T007 |
| `tests/query/view-rules-read.test.ts` | 5 | T007 | T007 |
| `tests/query/view-properties-read.test.ts` (new) | 6, 7 | T008 | T008 |
| `tests/query/views-blocks-read.test.ts` (new) | 8 | T009 | T009 |
| `tests/cli/cli-read-commands.test.ts` | 9 / 11 | T009 / T010 | T009 / T010 |
| `tests/query/globals-read.test.ts` (new) | 10 | T010 | T010 |
| `tests/query/reference-catalogue.test.ts` | 12 / 46 | T006 / T026 | T006 / T026 |
| `tests/query/reference-snapshot.test.ts` | 13 | T006 | T006 |
| `tests/mutator/view-styles-write.test.ts` (new) | 14–19, 63 | T016 | T016 |
| `tests/cli/cli-apply-view-styles.test.ts` (new) | 20 | T016 | T016 |
| `tests/cli/cli-apply-views.test.ts` | 21 | T016 | T016 |
| `tests/cli/cli-operation-commands.test.ts` | 22, 25, 27*, 31, 34*, 36*, 38*, 40*, 42*, 44* | T016 … T025 | each its own task (P1) |
| `tests/mutator/view-rules-update.test.ts` (new) | 23, 24, 64 | T017 | T017 |
| `tests/mutator/view-rules-move.test.ts` (new) | 26, 27, 65 | T018 | T018 |
| `tests/mutator/views-update-properties.test.ts` (new) | 28–30, 66 | T019 | T019 |
| `tests/mutator/views-folders.test.ts` (new) | 32–34, 67 | T020 | T020 |
| `tests/mutator/views-blocks-write.test.ts` (new) | 35, 36, 68 | T021 | T021 |
| `tests/mutator/globals-add.test.ts` (new) | 37, 38, 69 | T022 | T022 |
| `tests/mutator/globals-rules.test.ts` (new) | 39, 40, 72 | T023 | T023 |
| `tests/mutator/globals-rename.test.ts` (new) | 41, 42, 70 | T024 | T024 |
| `tests/mutator/globals-remove.test.ts` (new) | 43–45, 71 | T025 | T025 |
| `tests/query/kind-places.test.ts` | 47 | T026 | T026 |
| `add-references-stability`, `rename-element`, `move-element`, `remove-element-references`, `deployment-remove-references`, `views-remove`, `specification-rename-remove` (`tests/mutator/`) | 48–54 | T026 | T026 (one commit with the switch) |
| `tests/mutator/global-references.test.ts` (new) | 55–61 | T026 | T027 [TEST] |
| `tests/cli/cli-apply-global-references.test.ts` (new) | 62 | T026 | T027 [TEST] |

\* Rows that span two files name one owner; the CLI part goes in the same task's commit.

Checks:
- Every row is `wave`; there are no `final` rows.
- Each row has one owner.
- Suppliers come no later than their owner: fixtures from T001, the oracle from T002/T003 (T003's global-reference entries are opt-in and enabled in T006), and the helper's Globals boundary embedded in T026.
- There is no cycle: T027 is the only test task. It waits on T026, and only G8 follows it.
- The guard count of `cli-operation-commands.test.ts:711` goes 35 (T017), 36 (T018), 40 (T021), 44 (T022), 48 (T023), 49 (T024), 50 (T025).
- Row 1 and `tests/query/styles-fixtures.test.ts` are removed (F04). T002 is gated by the narrow runs named in the plan and by the FX-P preconditions of rows 2, 8, 10, 14, 35 and 37.
- **F08 workspace** (rows 63–71): the copy of `views-catalog` (which holds a `global` block, a `views` block and the view kinds), plus `broken.c4` = `model {\n  x -> ghost\n}\n`. That file parses, and LikeC4 reports an unresolved reference. The helper is `expectViewWriteOnInvalidInput` (`tests/helpers/view-writes.ts:99`). Each row also asserts its own literal text.

## 2. Existing tests searched (transitive inventory)

- **Changed boundary (T026).**
  - Callers of `rejectCapturedName`: `addElement`, `renameElement` (newName), `addView`, `addDeploymentNode`, `addDeploymentInstance`.
  - Files with `global-or-import` or global-place assertions: `reference-catalogue`, `add-references-stability` (rows 10b, 12, 14, 18; rows 17 and 19 unaffected), `rename-element` (row 90), `move-element` (row 106), `remove-element-references` (rows 44, 51, 1189, 1239, 1250, 1306), `deployment-remove-references` (row 63), `views-remove` (row 68), `specification-rename-remove` (rows 120, 122, 784, 793, CASES).
  - `kind-places.test.ts` is affected transitively (row 47). Its unmodelled-places precondition stays true: the `opt` block of `refs-flows/views2.c4` holds `-[calls]->`.
- **Verified unaffected** (confirmed by the critic):
  - `view-rules-write.test.ts`, `specification-write.test.ts`: no expectation changes, no fix rows.
  - `cli-apply-views.test.ts:349`: stays as it is.
- **Oracle helpers** (`tests/helpers/likec4-model.ts`).
  - `linkedCatalogueReferences` is consumed by `reference-snapshot`, `reference-catalogue`, `move-element`, `cli-apply-references`, `deployment-remove-references`, `remove-element-references`, `rename-element` and `add-references-stability`. It changes twice: T003 adds opt-in global-reference entries (enabled in T006), and T026 adds the Globals boundary.
  - `expectSigmaImage`: the construct key `${file} Globals` stays; σ passes `{ global }` targets through unchanged.
  - `expectSameRules` (T007) reaches every Wv caller through `expectViewsAgreeWithLikeC4`; these become stricter without an edit.
  - `computedViews` (T002) adds fields and keeps the existing ones.
  - `expectSameComputedView` compares only nodes and steps, which is why rows 14, 16, 23, 26, 32, 35, 39 and 41 name CMP+ details explicitly (F05).
- **`removeDeploymentExtend`** rejects with a plain `InvalidWriteError(node)` whose listing is in the message only. Row 57 therefore asserts the field and a control pair.

## 3. KT literal (expected side of rows 4, 8, 10, 16, 27, 36, 40)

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

- `autoLayout` is never an input of add, replace or update.
- It is legal for remove and move only within its view's top level (row 26). Moving it into a group is a KT rejection (row 27).

## 4. Literal inputs and expected values

**b) Rows 7 and 29 (D197).** The view body uses four-space indentation; replacement is with `3`. `inModel` always comes from the oracle.

| Layout | Read `value` | Replace | Remove (`null`) |
|---|---|---|---|
| `order -1;` alone on its line | −1 | `    order 3;` | line removed |
| `order -1 include * }` (shared line) | −1 | `order 3 include * }` | ` include * }` (property bytes only) |
| `order 1.5 include * }` | 1.5 | `order 3 include * }` | ` include * }` |
| `order 1.5 }` | 1.5 | `order 3 }` | ` }` |
| `order`⏎`    -1` (alone) | −1 | `    order 3` | both lines removed |
| `order`⏎`    1.5` (alone) | 1.5 | `    order 3` | both lines removed |
| `order /* c */ -1` (alone) | −1 | `    order 3` | line removed |
| `order // c`⏎`    -1` (alone) | −1 | `    order 3` | both lines removed |
| `order include *` | none | no span obligation (row 29 separate case) | no span obligation |

- Every byte outside the span, and outside the removed lines, is identical, CRLF included.
- For comment layouts, LikeC4 applies the unsigned value (spec Changelog). Row 7 asserts `inModel` as the oracle reports it.

**c) Rows 18 and 24 (RS input).**
- Model: `cloud = system { api = service; db = service }`, `other = system { x = service }`.
- View: `view v of cloud { include *, cloud.* … }`.
- The LikeC4 diagnostic is a precondition, asserted on the hand-written text with `same` and targets `api, cloud.db`.

**d) Row 48 capture.** It mirrors `add-references-stability.test.ts:374`:
- input: `app = service { api = service { leaf = service } }` with `global { predicateGroup g { include api.leaf } }`;
- before the write, the oracle links `api.leaf` → `app.api.leaf`; in the hand-written result with a root `api`, it links elsewhere;
- `addElement(null, { name: 'api' })` → BI `name`.

**e) Row 61 capture.**
- input: `deployment { vm prod { i1 = instanceOf app } }` with `global { predicateGroup g { include i1 } }`;
- the oracle links `i1` → instance `prod.i1`; in the hand-written text with a root node `i1`, it links to the node (linker order element, then node, then instance);
- if the oracle shows no re-target, there is no capture case, and the executor reports that.

**f) Row 26 autoLayout input.** `view v { include *; autoLayout TopBottom; group 'G' { include app }; autoLayout LeftRight }`.
- Moving `[1]` to `[4]` (the end): `autoLayout TopBottom` becomes last, and the computed `autoLayout.direction` goes from `LR` to `TB`.
- Moving `[1]` into `[2]` → BI `to`.

**g) Row 13 inputs** (product-internal `takeReferenceSnapshot` / `pairReferenceSnapshots` / `compareReferenceSnapshots`, as in the existing row-28 test "pairs each reference with the one of its own scope when the blocks change places"):
- (a) before: `global { predicateGroup a { include x } predicateGroup b { include x } }`; after: the same with `b` first.
  - Correct key `global:predicateGroup:a#0`: `a`'s `x` (offset in before) pairs with `a`'s `x` (offset in after).
  - Frame missing: the two `x` records share a prefix, so the source ordinal pairs `a`'s `x` with `b`'s → red.
  - Frame by position: `a` moves from position 0 to 1 → red.
- (b) before: `view v { include *; global predicate g1; global predicate g2 }`; after: `g2` before `g1`.
  - With text in the key, each pairs with its own name, and there is no change.
  - Without text, the ordinal pairs `g1` with `g2`, targets differ, and a change is reported → red.
- (c) control: the after text keeps `global predicate g1`, but `g1` is defined as a dynamic predicate group; the element view's reference no longer resolves, and `compareReferenceSnapshots` returns a target change for it (stable text, so pairing succeeds and the comparison is live).

**h) Expected sources.**
- CMP+ values: spec literals (the written color, shape, notation, rank value, direction), or a hand-written equivalent text computed by LikeC4.
- Rejection fields: the plan's paths; D199 fixes `<field>.path` for index/path disagreement. Where the plan names no field, the executor takes it from the JSDoc of that task and pins it.
- `RemovalReference` expectations use the existing `at()` / `ref()` helpers; `global` and `viewsBlock` are P16 additions.
- **Unpinned:** the `cascadable` value of a reference blocked by NE. The spec is silent, so rows 51, 52 and 60 assert the RRE class, the location and the role.

## 5. Discriminating notes

- **Pairing (P15, P20), within D200.** Rows 32 and 41 must succeed. A missing `expectedPrefix` throws the snapshot's "not found" error; a missing `expectedTarget` gives a rejection. Both are red only while the comparison runs. Full bypass and per-reference exemption are accepted as unobservable (D200, "Not covered").
- **Snapshot keys.** Row 13 (§4g) makes wrong frame identity and omitted written text change an observed pairing.
- **Recursive boundary.** `[0,0,0]→[0,0,2]` and `→[0,1,0]` are the depth-3 cases the step helper misreads. `autoLayout` move: row 26 fails if `moveViewRule` accepts only `ViewRuleSpec` kinds.
- **KT.** The literal grids fail on wrong keying in at least one cell.
- **NE, CP, last content, GR, RS.** Each guard has its accepted and its rejected witness in the same row, with the same operation and container (rows 24, 38, 39, 44, 45, 51, 52, 60, 17, 18). An absent or unhooked guard fails the rejection half, and an over-restrictive one fails the accepted half.
- **Introduced-only.** Rows 63–71 fail if a new writer requires a valid workspace, or if it introduces an error.
- **Literal recovery.** Line-bounded, CST-bounded and AST-value implementations each fail at least one cell of §4b. The `;` handling is pinned separately for replacement and for removal.

## 6. Investigations and sequencing notes

- **`include <env>.**`** computes an empty deployment view (issue lc4m-50). No row depends on it; FX-P asserts nonempty deployment views in the consuming files.
- **Oracle Globals boundary (T026).** It covers `unmodelledContainer` dropping `Globals`, `fqnRefRole` learning the global containers, `linkedKindReferences.unmodelled`, and the role doc. It lands in T026's commit with rows 46–54.
