# Test plan rationale: View identity, reading and writing (lc4m-59)

This file is for executors. It covers why each row exists, which patterns to use, the existing tests the change touches and how they were found, and what LikeC4 1.60.0 does in the generated-view cases.

"Verified" facts were observed in the checkout `.` (base `d642ba4`, with the spec and plan repair in the working tree) and in `./node_modules` (LikeC4 1.60.0, langium 4.4.0). No test was run.

## 1. Kinds and levels

- Every row is **unit**: Vitest through Progon, under `tests/`. CLI rows use the in-process `buildProgram` patterns:
  - `tests/cli/cli-operation-commands.test.ts`: `runCommand` and `runApply` over named models.
  - `tests/cli/cli-authored-extends.test.ts`: standalone and apply routes over a temp directory.
- No new `*.subprocess.test.ts` is needed: nothing in the contract depends on a separate process. Integration, e2e, smoke and artifact-contract tests are not provided by the project.
- **When.** Every row is `волна`. All T013 rows are `волна` too, because T015 depends on T013. The full-suite run and mutation belong to T015's mechanism, not to rows.
- Fields come from the spec's own statements:
  - rename refusals are on `newId`, and selection is on `id`;
  - a patch that leaves both clauses is refused on the clause field it sets, or on `target` when it sets both;
  - move refusals not otherwise named are on `file`.

## 2. Native oracles: what to use and what they cannot show

- **Generated set.** `Object.keys(await computedViews(files, project))` minus `(await parsedViews(files, project)).map(p => p.view.id)`, in `computedViews` order.
  - `computeModel` indexes `values(parsedModelData.views)` in insertion order (`model-builder.mjs`, `unsafeSyncComputeModel`), so the key order is the parsed-model order.
  - Titles: use the literals from `buildModel.mjs`, `"Landscape view"` and `` `Auto / ${title ?? fqn}` ``. This is an independent reference, and no new helper is needed.
- **Failure state.** `computedViews` returns `{}` both for EMPTY and for a failed build. R064 therefore asserts the precondition "elements exist but native computes no view, not even `index`", which happens only when the build failed.
- **Shared files across projects.** `linkedViewReferences` and `linkedCatalogueReferences` key view targets by name (`{ view: <name> }`) and record no physical declaration for view references: `catalogueEntries` passes `linked` only for `FqnRef` and icons. LikeC4 also parses each document for its single owner project. So per-interpretation `edited`/`none`/`other` and the `other` coordinates (R023, R034, R044) are asserted from **literal fixture positions**, as `assertBlockedAt` in `tests/mutator/project-reference-stability.test.ts` does. This satisfies TEST_GUIDELINES §2.3: the expected value is written before and independently of the code.
- **Context7.** Not consulted. The rows use only Vitest APIs already present in the suite (`it.each`, `toMatchObject`, `rejects`, and `vi.mock` for the path separator as in `cli-deployment-relationship-address.test.ts`).

## 3. The failed native build state: invalid custom colour (verified, now in the plan)

**Chain:**

1. The `HexColor.hex = (Hex | Number)` grammar rule: `Number` (`/\b\d+\b/`) is declared before `Hex`, so an all-digit hex lexes as `Number`.
2. langium `convertNumber` is `Number(input)`, so `#1` followed by 100 zeros gives `hex = 1e100`.
3. `colorLiteralRuleChecks` measures `"1e+100".length === 6` and passes.
4. `parseColorLiteral` returns `"#1e+100"`.
5. `buildModelData` calls `computeColorValues`, which hits `invariant(chroma.valid(…))` and throws.
6. `unsafeSyncParseModelData` catches the throw and returns `null` although documents exist.

**Verified by running:**

- `isValidColor('#1e+100') === false`, and `computeColorValues('#1e+100')` throws `Invalid color: #1e+100`.
- Language services built over the fixture give `unsafeSyncJoinedModelData('default') === null`.

**Fixture string for R064, R065, R071 and R072:**

```
'specification {\n  element system\n  color broken #1' + '0'.repeat(100) + '\n}\nmodel {\n  app = system\n}\n'
```

**How the rows use it:**

- R064 and R065 observe the failure through the reads.
- R071 observes it through a write: corrected P3 mirrors this throw point and decides "unprovable", which gives `generated-views-unavailable`.
- R072 also has it in its table, so a wrong mirror (one missing, or one that over-fires on authored ids) is caught next to the other fixtures.

## 4. P3 against native in 1.60.0 (verified; the plan's P3 now follows this)

**Why diagnostics never drop a view.** `validation/index.mjs` `checksFromDiagnostics` marks a node invalid only through `doc.diagnostics[i].node`. langium 4.4.0 `DefaultDocumentValidator.toDiagnostic` builds diagnostics without `node`, and every error diagnostic built in the probe had `'node' in d === false`. So `isValid` is always `true`.

**What does drop views:**

- `ViewsParser` drops a view only when its parse throws: an element view with no body, or an `extends` whose name is unresolved.
- `resolveRulesExtendedViews` later drops extending views.
- The corrected P3 uses exactly these rules, plus mirrors of the build throw points.

**Native outcomes** (verified with `unsafeSyncJoinedModelData`; `*` marks a generated view). Each one is a fixture of R072:

| Fixture | Native views | Wrong mirror it catches |
|---|---|---|
| `implicitViews`, `view detail of app` twice | `index*`, `detail of app` | a "declared once" filter (would generate `__app`) |
| `implicitViews`, `view this of app` (reserved word) | `index*`, `this of app`, `__other*` | a reserved-word filter (would generate `__app`) |
| `implicitViews`, `view v of nope {…}`, `view w extends missing {…}` | `index*`, `v` (no `viewOf`), `__app*`, `__other*` | a filter that drops `v`, or that keeps `w` |
| `view index of nope { include * }` | `index` authored (title `Landscape view`), `__app*` | an "`of` resolves" filter (would generate `index`) |
| bodyless `view index` | `index*` | not treating bodyless declarations as dropped |
| `view parent` bodyless + `view index extends parent {…}` | (none) | a missing `resolveRulesExtendedViews` drop |
| `x = nokind` with `implicitViews` | no `__x` | a missing element-kind filter |
| authored `__app` | `__app` authored | a missing taken-id skip |
| invalid custom colour | build fails (`null`) | a missing throw-point mirror |

**Reserved-word fixture: kept.** Native keeps a reserved-word view. A P3 that wrongly mirrors `viewChecks`' reserved-word error would flip `__app` to generated, and no other fixture in the table exercises that mirror. Removing it would let that mistake pass.

## 5. Discriminating answers for mechanism rows

- **Selector modes (R002, R003, R006, R066).**
  - Absent: R004 and R002 fail.
  - Built but not wired: the tables list all 17 selecting operations plus `getView`, `renameView` and `moveView`.
  - Read mode wired as write mode: R002 expects `null` where write mode throws.
  - Hook left inert: R066 expects `generated-view`.
- **Occurrence keying (R001).** Each wrong scope gives different numbers: all views, per block, starting from 0, across files, after a filter.
- **Physical key versus id or FQN (R023, R034, R044).** The fixtures use two declarations with the same name or FQN in different projects. A proof keyed by id or FQN lets the write pass.
- **Per-interpretation versus selected project (R021, R024b, R032, R033, R043).** The deciding fact lives only in a project that is not selected.
- **Final type versus source type (R046, R054).** `{ type: 'element', variant: 'sequence' }` and `{ type: 'deployment', target: null }` give different outcomes under the two keyings.
- **Final block versus current block (R053).** Two `views 'Ops'` blocks with different styles.
- **Clause field for both clauses (R042).** The set-both patch separates "the field it sets, `target` when both" from "always `extends`" and from "first field seen".
- **Validation order (R003, R009, R010).** A malformed selector is paired with an input that fails a later check.
- **Snapshot before `await` (R062).** A write happens between the call and the `await`.
- **Batch state (R007, R016, R037, R069, R074).** The later step depends on the earlier step's result.
- **Throw-point mirror (R071, R072).** The colour fixture separates mirror present / absent / over-applied.

None of these answers relies on breaking the product.

## 6. Existing tests the change touches

**Searches run** from the checkout root, with results:

- `grep -rn "unnamed" tests --include=*.ts` → `cli-read-commands.test.ts` row 29; `views-read.test.ts` row 27; the generated-unnamed-id write tests in `views-update`, `views-remove`, `view-rules-*`, `view-steps-*` and `view-styles-write`.
- `grep -rn "id: null\|<unnamed>\|cannot be addressed" tests`:
  - `views-read.test.ts:153` uses `toMatchObject` and stays green.
  - `cli-apply-views.test.ts:273` `(g) null id` on `removeView` is still refused on `mutations[0].id`, as a wrong shape.
- `grep -rnE "'index'" tests` → no released test writes by `index` when no authored `index` exists. `views-remove.test.ts:141` writes a declared `index`.
- `grep -rn "'--help'\|Commands:" tests/cli`:
  - `cli-operation-commands.test.ts` TC-051 goes red when `rename-view` (T007) and `move-view` (T008) appear. These are fix rows R028 and R040. `list-computed-views` and `get-computed-view` are excluded by its `/^(get|list)-/` filter.
  - `cli-program.test.ts:148` (update-view has no `--unset-id`) stays green.
- `grep -rnE "declared in the loaded files|cannot tell which one|only dynamic views have steps"` → `view-steps-move-remove.test.ts:1055`. The plan keeps the released message form, so it stays green.
- `grep -rn "MUTATION_FIELDS\|FieldKind\|KindsFor" tests` → none.
- `grep -rn "listViews\|getView\|addView\|updateView\|removeView" tests/helpers` → only `view-writes.ts` `expectValidViewWrite`, which compares through `expectViewsAgreeWithLikeC4` field by field and ignores `address`. Its 26 user files stay green.
- `grep -rlE "toStrictEqual\(asJson\(|getView\(.*\)\)\.toEqual\(" tests` → four files. Each compares library output to library output, or a named view to a literal, so all are unaffected.

**Verdicts:**

- **fix** `tests/cli/cli-read-commands.test.ts` row 29 (R012). The title and file header say "not addressable", which is now false. The assertions themselves still pass.
- **fix** `tests/cli/cli-operation-commands.test.ts` TC-051 / row 8: R028 (T007) and R040 (T008).
- **Unchanged and must stay green:**
  - the generated-unnamed-id refusals (still "no such view" under US-2; R067 adds that no `reason` is set);
  - `views-read.test.ts` rows 27 and 28;
  - `cli-apply-views.test.ts` row 90;
  - `cli-apply-validation.test.ts`;
  - `codegen.test.ts` `generateView`;
  - `views-folders.test.ts`;
  - the `views-update.test.ts` variant refusals.
- **Risk to watch.** Write mode consults P3 on every string miss. Corrected P3 can now also return "unprovable" when a mirrored throw point holds. A released fixture with an invalid custom colour plus a write by an unknown id would change its refusal; the search found none (`grep -rn "color " tests` shows only valid colour literals in fixtures). The T003/T012 gate "released view suites stay green" catches anything missed.

**Call sites rewired by T003** (`grep -n "namedView(\|dynamicView(" src/mutator/mutator.ts`):

- `namedView`: `updateView` 3442, `moveViewToFolder` 3500, `removeView` 3555, `addViewRule` 3631, `replaceViewRule` 3653, `updateViewRule` 3685, `moveViewRule` 3727, `removeViewRule` 3760.
- `dynamicView`: `addViewFlow` 4159, `addViewFlowPart` 4173, `updateViewFlow` 4200, `updateViewFlowPart` 4211, `addViewStep` 4299, `updateViewStep` 4335, `moveViewStep` 4418, `removeViewStep` 4496, `removeViewFlowPart` 4504, `addViewParallel` 4540.
- Re-selections by `view.id!`: 4234, 4254, 4678.

## 7. Patterns and what they do not give

| Pattern | Used by | Does not give |
|---|---|---|
| `tests/cli/cli-deployment-relationship-address.test.ts` | R011 | `--view-address` flag paths, read `null` vs found, view numbering |
| `tests/mutator/project-reference-stability.test.ts` (`assertBlockedAt`) | R021–R024, R032–R035, R043, R044 | `reason`, `conflicts` items, `bindings` values |
| `tests/cli/cli-authored-extends.test.ts` | R026, R055, R073 | `conflicts` and `incompatible` item lines |
| `tests/mutator/views-folders.test.ts` | R029, R030 | cross-file destination, same-line rule, two changed files |
| `tests/mutator/globals-rename.test.ts` | R019 | view roles, namespaces shared with elements |
| `tests/mutator/bom-source-edits.test.ts`, `line-endings.test.ts` | R025, R039, R048, R056 | multi-file edits |
| `tests/cli/cli-apply-publication.test.ts` P01 | R074 | view addresses, new operations |
| `tests/mutator/move-element.test.ts` read-only fixtures (`include.paths ['../shared']`) | R024a, R031, R035 | view moves |

## 8. Why the rows exist (short)

- **R001–R012 (T003):** every contract row of "View selector" and "Authored view read", per transport; the malformed-input-first rule; the read/write mode split.
- **R013–R016 (T005):** SC-002 creation half; result shape.
- **R017–R018 (T006):** SC-003.
- **R019–R028 (T007):** SC-001 clause by clause, as corrected (one after-case for a shared-file reference); snapshot rule; transports.
- **R029–R040 (T008):** SC-006 clause by clause, with the US-6 refusal fields.
- **R041–R048 (T009):** SC-005, including the set-both patch on `target`; plan gates (self-extend, one-project cycle, same-FQN `app`); the non-converting SC-004 examples.
- **R049–R056 (T010):** SC-004.
- **R057–R065 (T011):** SC-007 reads, the empty project, and the failed build.
- **R066–R073 (T012):** SC-007 writes; precedence and the suppression lifecycle; unprovable from text and from the throw point; P3 ≡ native.
- **R074–R076 (T013):** INV-1, INV-2 and INV-6 over the whole new contract (SC-008).
