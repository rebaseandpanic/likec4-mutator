# Test plan rationale: View identity, reading and writing (lc4m-59)

This file is for executors. It covers:
- why each row exists and which critic finding it answers;
- the patterns to follow and what they do not give;
- the existing tests the change touches;
- what LikeC4 1.60.0 does natively, with the exact fixture strings.

"Verified" facts were observed read-only:
- in the checkout `.` (HEAD `cbdd3de`);
- in `./node_modules` (LikeC4 1.60.0, langium 4.4.0), by `node --input-type=module -e` probes over in-memory language services, the way `tests/helpers/likec4-model.ts` builds them.

No test was run.

## 1. Kinds and levels

- Every row is **unit**: Vitest through Progon, under `tests/`.
- CLI rows use the released in-process `buildProgram` patterns over temporary directories. Per the triage, the project canon (AGENTS.md `## Тестирование`) puts library and CLI behaviour in unit, and C13 was rejected. Two files show the pattern:
  - `tests/cli/cli-operation-commands.test.ts`: `runCommand` and `runApply` over named models.
  - `tests/cli/cli-authored-extends.test.ts`: standalone and apply routes.
- **When.** Every row is `волна`, T013's included (T015 depends on T013). The full run and mutation belong to T015.
- **Fields** come from the spec:
  - US-1: rename refusals on `newId`, selection on `id`.
  - US-5: the clause field a patch sets, or `target` when it sets both.
  - US-6: move refusals not otherwise named go on `file`.
  - Machine reasons: conversion uses `id` for an unnamed source, the clause field when every item is that one clause, otherwise `type`. `interpretation-conflict` never uses `type`. A read-only shared reference that a conversion breaks is therefore an `incompatible-conversion` item (`incoming-reference` in R052(e)).
- **Write permissions (B1, owner decision).** `src/workspace/discovery.ts:188–198` places a file under a project root only in that project, as editable. A file outside every root goes to each project whose `include.paths` covers it, and is read-only in all of them. So the only files several projects read are read-only. The rows that involve several projects (R021–R024, R032–R034, R043, R044, R052(e), R078) build that state with `LikeC4Workspace.fromFiles` and a `shared/` directory outside the roots. Positive cases keep the shared file byte-identical; refusals show that the shared file is checked.

## 2. Native oracles

- **Generated set (M1; C1, G1).** The helper `nativeGeneratedViews(files, options)` is added to `tests/helpers/likec4-model.ts` by T011 (plan PL6) and used by R057–R064 and R072. Its contract:
  - It builds the files with the same language-service setup as the other helpers, then reads `ModelBuilder.unsafeSyncJoinedModelData(projectId)`.
  - It returns one of three outcomes:
    - `{ kind: 'views', views: [{ id, title, viewOf? }] }`: the views without `docUri`, in joined order.
    - `{ kind: 'no-documents' }`.
    - `{ kind: 'failed', cause: 'null' | 'throw', message }`: a `null` result with documents, or a throw from the join.
- **Why not the old oracle.** `computedViews` minus `parsedViews` is replaced for three reasons:
  - `computeModel` drops views whose compute fails.
  - `computedViews` returns `{}` both on failure and when nothing was computed.
  - `parsedViews` is the pre-`extends` `c4Views`.
- **Second oracle.** R058 also compares the read with public `parseModel` views without `docUri` on successful builds. This pins the internal entry point (plan risk "Internal LikeC4 entry points").
- **Other oracles.**
  - `computedViews` remains only the drill-down oracle (R036).
  - Reference targets come from `linkedViewReferences` and `linkedCatalogueReferences`. View targets are keyed by name, and each document is parsed for one owner project. So per-interpretation `edited`/`none`/`other` and the coordinates (R023, R024, R034, R078) are literal fixture positions, as in `assertBlockedAt`.
- **Literal positive sets (M2; C1).** R072 writes each expected set literally as well as comparing it with the helper. An always-empty projection, or an always-empty helper, therefore fails.

## 3. Native facts verified this round, with fixture strings

`S = 'specification { element system }\nmodel { app = system }\n'` and `SP = 'specification { element system }\n'`. `impl` means a project registered with `implicitViews: true`. `*` marks a view without `docUri`.

### Bodyless views of every type are dropped (C4, G7 → R060, R068, R072)

`ViewsParser.parseDynamicElementView` and `DeploymentViewParser.parseDeploymentView` both `invariant(body)`.

| Fixture | Native result |
|---|---|
| `S + 'views {\n dynamic view index\n}\n'` | `index*` (no diagnostics) |
| `S + 'views {\n deployment view index\n}\n'` | `index*` |
| impl, `S + 'views {\n dynamic view __app\n}\n'` | `index*, __app* of app` |
| impl, `S + 'views {\n view detail of app\n}\n'` | `index*, __app* of app` (a bodyless `of` does not suppress) |

### Implicit id collisions (C4 → R058, R072)

`buildModel.mjs` builds elements with `sortParentsFirst`, reads candidates from the parsed views before `resolveRulesExtendedViews`, and grows `existingViewIds` with each generated id.

| Fixture (impl) | Native result |
|---|---|
| `SP + 'model {\n a = system { b = system }\n a_b = system\n}\n'` | `index*, __a* of a, __a_b* of a_b`. `a_b` wins although `a.b` is declared first. |
| The same with `a_b` declared first | Same result. |
| `SP + 'model {\n a = system { b = system }\n a_b = system\n}\nviews {\n view x of a_b { include * }\n}\n'` | `index*, x of a_b, __a* of a, __a_b* of a.b` |
| `SP + 'model {\n a = system { b_c = system }\n a_b = system { c = system }\n}\n'` | `__a_b_c* of a.b_c` (same depth: `a.b_c` first) |

### Effective colour after merge (C4 → R064, R071, R072)

Where it comes from:
- `SpecificationParser` keeps the first definition within a document (the "already defined" branch continues).
- `MergedSpecification` applies `Object.assign(specs.colors, spec.colors)` per document, so a later document overwrites.
- `buildModel.mjs:25` calls `computeColorValues` on the merged map only.

With `BAD = 'specification {\n  color broken #1' + '0'.repeat(100) + '\n}\n'` and `GOOD = 'specification {\n  color broken #ff0000\n}\n'`:

| Files | Native result |
|---|---|
| `a.c4 = S + BAD`, `b.c4 = GOOD` | `index*`, reads succeed |
| `a.c4 = S + GOOD`, `b.c4 = BAD` | `null` (failed) |
| One document with `color broken #ff0000` then the invalid colour | `index*` |
| One document with the invalid colour then `#ff0000` | `null` |

Document order follows the file names, `a.c4` before `b.c4`.

### Import join DataCloneError (C3 → R064, R065, R071, R072)

How it happens:
- `MergedExtends.mergeMetadata` copies into `{ ...existing }` and reads `result['toString']`. That is `Object.prototype.toString`, not `undefined`, so the merged value list holds a function.
- `unsafeSyncJoinedModelData` calls `structuredClone(imported)` outside the try of `unsafeSyncParseModelData`.

Projects `provider` (folder `/w/provider`) and `consumer` (folder `/w/consumer`):
- `provider/a.c4 = SP + "model {\n app = system\n lib = system\n}\nmodel {\n extend app {\n  metadata {\n   toString 'x'\n  }\n }\n}\n"`
- `consumer/b.c4 = "import app from 'provider'\n" + SP + 'model {\n svc = system\n svc -> app\n}\n'`

Results:
- `consumer` joined data throws `DataCloneError: function toString() { [native code] } could not be cloned.`
- The local parse of both projects succeeds, and there are no error diagnostics.
- `provider` reads `index*`.
- **Control:** `consumer/b.c4` with `import lib from 'provider'` and `svc -> lib` reads `index*`, with `imports: ['provider']`.

### The invalid custom colour (from the earlier round)

`'specification {\n  element system\n  color broken #1' + '0'.repeat(100) + '\n}\nmodel {\n  app = system\n}\n'`. Why it fails:
- `HexColor` lexes all-digit hex as `Number`, so the value becomes `1e100`.
- The length check sees `"1e+100"`, length 6, and passes.
- `computeColorValues('#1e+100')` throws `Invalid color`, so the joined data is `null` with documents.

### Reference resolution under moves and conversion (C2, C7, G3, G4 → R052, R079)

`q/q.c4` declares `app` and `ghost`. `p/a.c4` declares a local `app` and holds `view x { include app; include ghost }`. `p/b.c4` has `import { app, ghost } from 'q'` and the same view. Results:
- In `a.c4`, `ghost` is unresolved.
- In `b.c4`, `ghost` resolves to the `Imported` node of `b.c4`, so imports are per file.
- In `b.c4`, `app` resolves to the local `p/a.c4` `app`: local wins over an import.

With `ghost` declared in both `q` and `r`:
- `import ghost from 'q'` in `a.c4` resolves to q's `ghost`.
- `import ghost from 'r'` in `b.c4` resolves to r's `ghost`.
- Both imports in `c.c4` leave `ghost` unresolved.

For conversion, the spec is `'specification { element system\n deploymentNode node }\nmodel {\n prod = system\n}\ndeployment {\n prod = node\n}\n'`:
- `view v { include prod }` resolves to the model `Element` (line 3).
- `deployment view v { include prod }` resolves to the `DeploymentNode` (line 6).
- A second `deployment { prod = node }` in `b.c4` gives the error diagnostic "Duplicate node name". Native picks the first. The mutator's binding rule counts two physical declarations as ambiguous.

### Verified in the B2 repair (R072)

- **`extends` naming a dynamic view.** `S + "views {\n dynamic view d {\n  title 'D'\n }\n view index extends d { include * }\n}\n"` gives native `index*, d`, with `c4Views` `["d"]` and the diagnostic "Could not resolve reference to ElementView named 'd'". The authored `index` is dropped, and the generated `index` stays.
- **Bound colour order.** A project `app` is registered at `/w/app`. Files are added in the order `app/m10.c4`, `app/m9.c4`, with `BAD`/`GOOD` as in "Effective colour after merge", and `S` is in `m10`.
  - `m10 = S + GOOD`, `m9 = BAD` gives `index*`.
  - `m10 = S + BAD`, `m9 = GOOD` gives `null`.
  - The builder therefore takes `m9` before `m10` (natural order), not insertion or lexicographic order.
  - In the product, `project.files` has the same natural order (`compareNaturalHierarchically('/')` in `discovery.ts:18`), and `buildProjectWorkspace` keeps it through the `d<order>` URI prefix.

### Other facts used

- **Shared styles.** `parseElementView` and `parseDynamicElementView` put the block's `additionalStyles` first in `rules`. `parseDeploymentView` takes none. This is the native evidence for R030 and R053(e).
- **Imports name elements only.** `Imported.imported` has `referenceType: Element`, so no import names a view (see "Not tested").

### From the earlier round, still valid

- `isValid` is always true, because langium 4.4.0 `toDiagnostic` sets no `node`.
- Duplicates, reserved words and an unresolved `of` survive.
- An unresolved `extends` and a bodyless view are dropped.
- `resolveRulesExtendedViews` drops children of dropped parents.

The R072 fixtures for these cases keep their recorded native sets.

**Reserved-word fixture: kept.** Native keeps `view this of app`. A P3 that wrongly mirrors `viewChecks`' reserved-word error would generate `__app`, and no other fixture catches that.

## 4. Discriminating answers for mechanism rows

- **Selector modes (R002, R003, R006, R066, R077).** Each wrong implementation is caught by a different row:
  - Absent: R004 and R002 fail.
  - Not wired into an operation: the tables in R003, R008 and R077 cover every selecting operation, including `moveView`.
  - Read mode wired as write mode: R002.
  - Hook left inert: R066 and R073.
- **Transport routing (R008, R073).** A command that decodes the address but drops it before the call writes different files than the SDK.
- **Path keys (R011).** The flat backslash form selects only through `virtualDocumentKey`. The bound backslash form selects only with the mocked `\\` separator, and is a miss without it.
- **Physical keys (R023, R034(b), R078).**
  - R023 declares `v` in two projects, and a single read-only shared reference reaches both.
  - R034(b) declares `app` twice in one project.
  - R078 is the accepted counterpart: one physical declaration in a read-only shared file, reached from new coordinates.
- **Read-only shared files (R021, R022, R024b/c/d, R032, R033, R034, R043, R044, R052e).** The deciding fact lives in a read-only shared file, the only multi-project file the released loader produces.
  - Positive cases keep that file byte-identical, which catches "rewrite every match by text".
  - Refusals catch an implementation that checks editable files only.
- **Final edge graph (R041, R042, R043).**
  - The self-extend separates "walk from the parent".
  - Replacing `extends` separates "old edge kept".
  - The acyclic chain without `of` separates "undefined frame = cycle".
- **Chain directions (R045).** Separate fixtures cover descendants (B → C, G) and inherited scope (C's new parent).
- **Final type and final block (R046, R053, R054).**
- **Move and conversion binding outcomes (R052, R079).** Each outcome is a separate fixture:
  - stops resolving;
  - dangling → other declaration;
  - one target → another target;
  - ambiguous or unresolved.
- **P3 mirrors (R071, R072).**
  - The colour pair (invalid then valid, valid then invalid) separates "effective map" from "every declaration".
  - The `lib` control separates "join mirrored for the imported elements" from "every `extend` with metadata".
- **Collision order (R058, R072).** `a.b` + `a_b` separates parent-first order from source order. The `view x of a_b` fixture separates "skip the explicit element only" from "skip the id".
- **Snapshot (R062).** An edit happens before `await` for both reads.
- **Addresses after rebuild (R007, R016, R037, R069, R074).** R037 uses a destination that already holds unnamed views and feeds the returned address into the next step.

None of these answers relies on breaking the product.

## 5. Existing tests the change touches

**Searches run** from the checkout root, with results:

- `grep -rn "unnamed" tests --include=*.ts` → `cli-read-commands.test.ts` row 29; `views-read.test.ts` row 27; the generated-unnamed-id write tests.
- `grep -rn "id: null\|<unnamed>\|cannot be addressed" tests`:
  - `views-read.test.ts:153` uses `toMatchObject` and stays green.
  - `cli-apply-views.test.ts:273` `(g) null id` is still refused on `mutations[0].id`.
- `grep -rnE "'index'" tests` → no released write by `index` without an authored `index`.
- `grep -n "^const CASES\|^const REJECTIONS\|row 8\|row 9\|row 10\|row 11" tests/cli/cli-operation-commands.test.ts`:
  - `CASES` (`:1059`) feeds row 8 (`:1823`, TC-051 vs `--help` at `:1824`), row 9 (`:2585`, `output ?? ['<op>: done']`) and row 10 (`:2694`, `--json` vs the SDK `call`).
  - Row 11 (`:3188`) asserts `REJECTIONS` vs `CASES` at `:3190` and runs each rejection.
  - So `rename-view` (T007) and `move-view` (T008) each need a `CASES` entry with `output` and `call`, and a `REJECTIONS` entry: R028 and R040 (C11, G6).
  - `list-computed-views` and `get-computed-view` are excluded by the `/^(get|list)-/` filter.
- `grep -rn "virtualDocumentKey\|workspaceKey" src` → `src/query/workspace-index.ts:1220` (splits on both separators) and `src/workspace/paths.ts:34` (host `sep`). This is the basis for R011.
- `grep -rn "MUTATION_FIELDS\|FieldKind\|KindsFor" tests` → none.
- `grep -rn "listViews\|getView\|addView\|updateView\|removeView" tests/helpers` → only `view-writes.ts` `expectValidViewWrite`, which compares field by field and ignores `address`.
- `grep -rn "color " tests` → only valid colour literals. No released fixture enters a P3 failure state.

**Verdicts:**

- **fix** `tests/cli/cli-read-commands.test.ts` row 29 (R012).
- **fix** `tests/cli/cli-operation-commands.test.ts` rows 8–11: the `rename-view` entries in T007 (R028) and the `move-view` entries in T008 (R040). T013 adds only its own `describe` (R076). These are the file's three owners (plan PL6).
- **Unchanged and must stay green:**
  - the generated-unnamed-id refusals;
  - `views-read.test.ts` rows 27 and 28;
  - `cli-apply-views.test.ts` row 90;
  - `cli-apply-validation.test.ts`;
  - `cli-program.test.ts:148`;
  - `view-steps-move-remove.test.ts:1055`;
  - `codegen.test.ts` `generateView`;
  - `views-folders.test.ts`;
  - the `views-update.test.ts` variant refusals.

**Call sites rewired by T003** (`grep -n "namedView(\|dynamicView(" src/mutator/mutator.ts`):
- `namedView`: 3442, 3500, 3555, 3631, 3653, 3685, 3727, 3760.
- `dynamicView`: 4159, 4173, 4200, 4211, 4299, 4335, 4418, 4496, 4504, 4540.
- Re-selections: 4234, 4254, 4678.
- T008 adds `moveView`, covered by R077.

## 6. Patterns and what they do not give

| Pattern | Used by | Does not give |
|---|---|---|
| `tests/cli/cli-deployment-relationship-address.test.ts` (separator mock) | R011 | `--view-address` paths, read `null` vs found, the flat key |
| `tests/mutator/project-reference-stability.test.ts` (`assertBlockedAt`, `declarationLocations`) | R021–R024, R032–R035, R043, R044, R078, R079 | `reason`, `conflicts`, `bindings` |
| `tests/cli/cli-authored-extends.test.ts` | R026, R038, R047, R055, R073 | `conflicts` and `incompatible` item lines |
| `tests/mutator/views-folders.test.ts` | R029, R030 | cross-file destination, same-line rule, two changed files |
| `tests/mutator/globals-rename.test.ts` | R019 | view roles |
| `tests/mutator/bom-source-edits.test.ts`, `line-endings.test.ts` | R025, R039, R048, R056 | multi-file edits |
| `tests/cli/cli-apply-publication.test.ts` P01 | R074 | addresses, new operations |
| `tests/mutator/move-element.test.ts` (read-only fixtures, `include.paths ['../shared']`) | R024a, R031, R034, R078 | view moves |
| `tests/mutator/project-reference-stability.test.ts:417` (`import client from 'app'`) | R064, R079 | view-level effects |

## 7. Critic findings → rows

**Codex**

| Finding | Rows |
|---|---|
| C1 | Preamble, R057–R064, R072 (oracle, classification domain, literal sets, reason and field, miss) |
| C2 | R019, R022, R024(b, c, d), R034(b), R078, R079 |
| C3 | R064(c), R065, R071, R072 |
| C4 | R058, R060(d–g), R068, R071, R072 |
| C5 | R041, R042, R043, R045 |
| C6 | R003, R008, R011, R073, R077 |
| C7 | R050, R052, R053(e), R055 |
| C8 | R013, R014, R017, R080 |
| C9 | R030, R034, R037, R038 |
| C10 | R059, R062. Accepted part only; the pre-build seam was rejected (see "Not tested"). |
| C11 | R028, R040 |
| C12 | R072 "Needed to run" T011, plus file owners (§5) |
| C14 | R028, R040, R076 |
| C13 | Rejected by the lead; no change. |

**Grok**

| Finding | Rows |
|---|---|
| G1 | Preamble, R064, R072 |
| G2 | R077 |
| G3 | R079 |
| G4 | R052(c, d) |
| G5 | R080 |
| G6 | R028, R040 |
| G7 | R060(g), R072 |
| G "ОСТ-3-2 clean" | Rejected by the lead (refuted by C3). |

**Stage 5 completeness critic (`critics/tasks-codex.md`)**

| Finding | Rows |
|---|---|
| B1 | R021, R022, R023 (read-only S stated), R024, R032, R033, R034, R038, R043, R044, R047, R052(e), R076(c), R078; "Not tested" (two bullets); Known residuals |
| B2 | R072 (`index extends` a dynamic view; bound colour order) |
| B3 | R072 (duplicate refused on `id`; joined read rejects for `failed` fixtures) |
| B4 | R076(a), with the addressed conversion refusal left to R055(c) |

## 8. Why the rows exist (short)

| Rows | Task | What they cover |
|---|---|---|
| R001–R012 | T003 | Selector and authored-read contract per transport; malformed-first; read/write modes; path keys. |
| R013–R016 | T005 | SC-002 creation half, including refusals in every transport. |
| R017–R018 | T006 | SC-003. |
| R019–R028 | T007 | SC-001 clause by clause; snapshots; transports; the shared suite. |
| R029–R040, R077–R079 | T008 | SC-006: selection, carried text, folders and styles, every binding outcome, accepted cross-interpretation move, addresses, transports. |
| R041–R048 | T009 | SC-005: final edge graph, chain directions, non-converting SC-004 examples. |
| R049–R056 | T010 | SC-004: every item kind, references under the target type, styles, transports. |
| R057–R065 | T011 | SC-007 reads, with the native oracle, every native drop case, collisions, and the build, merge and join failures. |
| R066–R073, R080 | T012 | SC-007 writes: precedence, lifecycle, unprovable cases, P3 ≡ native, routes, renaming into generated ids. |
| R074–R076 | T013 | INV-1, INV-2, and the cross-transport cases no owner row asserts. |
