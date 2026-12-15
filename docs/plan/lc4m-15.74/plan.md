# Plan: Rename a local library icon

**Date** 2026-12-15 · **Requirements source**: `docs/plan/lc4m-15.74/spec.md` · **Task**: lc4m-15.74

## Summary

The spec (US-1 … US-5, D1 … D7, INV-1 … INV-7, SC-001 … SC-008, FOR-PLAN backlog) adds one write, `renameLibraryIcon(selector, newName)`, that renames one selected custom `likec4lib` declaration and rewrites, in the same atomic write, every icon reference bound to it, with the same behaviour in the SDK, `apply` and the standalone CLI (US-1, US-3, US-4, US-5); and it makes the library icon index order files by LikeC4's source order, so that the reads, the removal protection and the rename bind as LikeC4's project validation binds (D7, US-2).

The approach stays in the library icon write path:
1. pure helpers in `src/mutator/icon-ops.ts`: the selector type, the SDK shape check over the released address shape check, the single-token text edits, and the INV-1 comparison of two `LibraryIconIndex` generations (T001);
2. one comparator for Terms «Source order», shared by `LibraryIconIndex` and the validation build (T002);
3. `LikeC4Mutator.renameLibraryIcon` with the check order of US-3, the selection extracted from `removeLibraryIcon`, refusals with related locations, and the binding verification in the released `verify` hook of `applyEditGroups`; the `apply` op and the generated CLI command (T003);
4. guides, README, matrix rows and changelog (T004).

## Technical context

- One repository: `likec4-mutator` (TypeScript library and CLI), base 0.24.0 plus the unreleased lc4m-67 import writes (HEAD 4634a4e).
- LikeC4 / `@likec4/language-server` 1.60.0; Langium. No new dependency.
- Tests: Vitest through Progon on the test VMs; mutation testing with StrykerJS; commands from the `## Тестирование` section of `AGENTS.md`.
- `npm run build`; `npm run lint` runs tsc over the sources, `scripts` and `tests/types` and checks `docs/likec4-coverage.md` against the grammar (`scripts/grammar-rules.ts`).
- No release in scope: CHANGELOG entries go under `[Unreleased]`.
- No multi-repo contracts; the work is one stream.

**Code anchors the plan reuses:**

| Area | File · symbol | Use |
| --- | --- | --- |
| Icon index | `src/query/icon-index.ts` · `LibraryIconIndex` (`declarations`, `uses`, `get`, `hasCustom`), `CustomLibraryIcon`, `LibraryIconUse` | Selection, bound uses, name checks, before/after bindings. |
| Icon writes | `src/mutator/mutator.ts` · `removeLibraryIcon` (selection, `verify` pattern, related locations), `libraryIcons`, `indexLibraryIcons`, `requireEditable`, `applyEditGroups`, `refusedOn`; `src/mutator/icon-ops.ts` · `RemoveLibraryIconSelector` | Selection and location helpers extracted, staging, syntax refusal on the selector field, verification with the staged documents. |
| Shape checks | `src/mutator/import-ops.ts` · `checkSourceAddressShape`, `requireObject`, `checkImportSelectorShape` (pattern); `src/mutations-file.ts` · `occurrenceSelector`, `requireString` (transport order and empty-string rule to mirror) | SDK shape fields and their order equal to the transports'. |
| Names | `src/parser/grammar.ts` · `isLibraryIconName`, `libraryIconNames` | Token and built-in checks (as `addLibraryIcon`). |
| Source order | `src/validation/project-workspace.ts` · `buildProjectWorkspace` (`LibIcon` order of `IndexManager.allElements`); `src/workspace/paths.ts` · `compareWorkspaceKeys`; `@likec4/core/utils` · `compareNaturalHierarchically` | One comparator for D7. |
| Addresses | `src/workspace/source-address.ts` · `matchesSourceAddress` | Selection and the old name of the success line. |
| Transport | `src/mutations-file.ts` · `Mutation`, `MUTATION_FIELDS`, `validateMutation`, `occurrenceSelector`, `requireString`; `src/operations/run-operation.ts` · `runOperation`; `src/cli/encoding.ts` · `normalizeWriteFileSelectors`, `writeErrorDetail`; `src/cli/operation-commands.ts` (generated command); `src/cli/read-commands.ts` · `EVERY_METHOD_CLASSIFIED` | New op, flags, field paths and location lines. |

**Facts used by the plan** (checked in the installed code):
- `LibIcon: name=IconId` (`@likec4/language-server` 1.60.0 `grammar.mjs`): the declaration's CST range is its name; `IconProperty.libicon` `$refNode` is the reference token. Both edits are single-token replacements.
- `applyEditGroups` parses every staged file before it calls `verify` (`parseEdited` → `EditRefusedError` → `refusedOn`); `verify` runs once on the selected interpretation, flat or bound (`rejectUnstableProjectReferences`), outside the deferred `try`.
- `LibraryIconIndex` orders files today with `mergeOrder` and `virtualDocumentKey` (`\` is a separator, same-path names throw); the validation build orders `LibIcon` descriptions with `compareNaturalHierarchically('/')` then code units.
- `LibraryIconIndex` collects uses by `AstUtils.streamAst` of each parsed file: the kinds of top-level blocks in the order each kind first appears, the blocks of one kind in text order (the root node holds one array per kind); T002 keeps this.
- `compareNaturalHierarchically('/')` of LikeC4 1.60.0 sorts both `app/a/a.c4` and `app/a/z.c4` before `app/a\a.c4` (checked by calling it).
- `validateMutation` refuses an empty required string as missing (`requireString` of `mutations-file.ts`) before any operation runs.

## Invariant gate

- [x] DEV_GUIDELINES and TEST_GUIDELINES are read; there is no TypeScript stack guideline.
- [x] Business errors → 422: not applicable (library and CLI, no HTTP). Refusals are `InvalidWriteError` with a field, as released.
- [x] Env without silent fallbacks: not applicable.
- [x] DB + external call → outbox: not applicable (in-memory edit of source text).
- [x] API changes → documentation: the SDK method ships its JSDoc in T003; guides, README, CHANGELOG and matrix ship in T004 of the same group, by the same executor.
- [x] Metrics, logs, secrets: not applicable.

## Public contract (decided here; the executor does not choose)

**Types** (`src/mutator/icon-ops.ts`, exported from `src/index.ts`, T001): `RenameLibraryIconSelector = RemoveLibraryIconSelector`.

**SDK** (T003): `renameLibraryIcon(selector: RenameLibraryIconSelector, newName: string): { changedFiles: string[] }`.

**`apply`** (T003): op `renameLibraryIcon` with `name`, `file` (`str`), `address` (`json`), `newName` (`str`, required). **CLI**: `rename-library-icon --name <n> [--file <f>] | --address <json>`, `--new-name <n>` (generated from `MUTATION_FIELDS`). Success line in both: `  renameLibraryIcon: renamed '<old>' to '<new>'`, the no-op included.

**Refusal fields and order** — one definition, used by T003 and documented by T004 (`field` = `address` for an address selector, else `name`):

| Step | Check | Field |
| --- | --- | --- |
| 1 | shape, in this field order on every surface: selector object (SDK only); `name` a non-empty string, `file` a string; address with `name` / `file`; address shape and kind; then `newName` a non-empty string. An empty `name` or `newName` counts as missing. | `address`, `address.<key>`, `name`, `file`, `newName` |
| 2 | one current custom declaration matches | `field` |
| 3 | its file is editable | `address` / `file` |
| 4 | same name → `{ changedFiles: [] }` | — |
| 5 | the non-empty `newName` is one token | `newName` |
| 6 | not a built-in | `newName` |
| 7 | not declared by any custom declaration in any loaded file | `newName` |
| 8 | every bound use is in an editable file (related locations) | `field` |
| 9 | no dangling use of `newName` anywhere (related locations) | `newName` |
| 10 | every edited file parses | `field` |
| 11 | INV-1 binding verification (related locations): a defensive final check before publication; steps 6–9 refuse every public input known to the plan that could change a binding | `newName` for a capture, else `field` |

INV-1 preservation is proven by the rename gates (every reference other than the bound ones keeps its name and binding after each successful rename), not by triggering step 11; the gates require no public input that reaches step 11.

**Related locations** (steps 8, 9, and step 11 by construction through the same helpers): the SDK `InvalidWriteError.related` holds one entry per physical reference with project, file, line, column and range of the source before the call; `apply` and the CLI print the same entries through `writeErrorDetail`, one `  [<project>] <file>:<line>:<column>` line each, the released form of `removeLibraryIcon` (no range, no new format).

## Key design decisions

| Decision | Why | Rejected |
| --- | --- | --- |
| **Shape check in the SDK** (T001): `checkRenameLibraryIconInput(selector, newName)` built on the exported `requireObject` and `checkSourceAddressShape` of `import-ops.ts` and a local non-empty string check; it follows the field order of the transports (`occurrenceSelector` for kind `icon`, then `newName`) and counts an empty `name` or `newName` as missing; a non-object selector is refused on `address`, as `checkImportSelectorShape` does. The transports keep `occurrenceSelector` plus `requireString(newName)`. | US-4 and SC-006 require the same field on every surface for the same input, also with several defects; reusing the released address check gives the same nested fields by construction, and mirroring the transport order gives the same first defect. The shared checks of the released operations are untouched. | Duplicating the address rules in `icon-ops.ts`; a new transport rule; leaving the SDK without a shape check as `removeLibraryIcon` does. |
| Допущение: a non-object SDK selector is refused on `address`. | The spec names no field for it; the import selector check of the same codebase uses `address`; the transports cannot produce it. | `name`. |
| **Binding verification as a comparison of two `LibraryIconIndex` generations** (T001 `renameBindingViolations`, run in `verify` of `applyEditGroups`, T003). Positions after the write by the length deltas of the edits (`renamedRange`). | INV-1 is a statement about every use's binding, which the index already computes in LikeC4's scope; `verify` runs after the syntax check and before publication in both modes, as in `removeLibraryIcon`. Token replacements without line breaks make offset shifting exact, while `carryLocations` cannot carry a rewritten token. | A reference-snapshot comparison (icon references are not in the catalogue); `carryLocations` for rewritten tokens. |
| **Editability and dangling capture before staging**, each one refusal listing every offending use once with `iconUseLocation` (extracted from `removeLibraryIcon`). | US-3 orders them before the parse and verification and requires all locations; one location helper keeps the project rule of `removeLibraryIcon`. | Letting `applyEditGroups`' `requireEditable` refuse (no related locations, wrong order). |
| **Selection extracted** (`selectLibraryIcon`) from `removeLibraryIcon`. | US-1 requires the selector «`removeLibraryIcon` accepts»; one definition keeps them identical. | A copy. |
| **D7 by one comparator** `compareSourceOrder` in `src/workspace/paths.ts`, used by `LibraryIconIndex` and the validation build's `LibIcon` order (T002); the index no longer checks virtual-key collisions, so a workspace pair colliding under `virtualDocumentKey` is read as two files. | D7 requires the index to equal LikeC4's project validation; sharing the comparator makes it so by construction. Because both then share it, the T002 gate fixes each expected winner file as a test literal instead of relying on agreement with the validation (the V01 pattern). `mergeOrder` stays for the other indexes and for the admission of `fromFiles` names. | Changing `mergeOrder` / `virtualDocumentKey` (changes admission and every other index, out of scope). |
| **Old name of the success line** read by `runOperation` before the call: `mutation.name`, or the custom declaration matching the address in `listLibraryIcons({ kind: 'custom' })`. | US-5 requires the old and new name in the line while D1 fixes the result to `{ changedFiles }`; on success the read and the call select the same declaration. | Extending the SDK result. |
| Допущение: the success line is `  renameLibraryIcon: renamed '<old>' to '<new>'`, printed for the no-op too. | Same form as `renameTag` / `renameKind`; US-5 requires a line for the no-op. | No line for the no-op (as `updateImport`). |
| **Empty `name` or `newName`** (FOR-PLAN): counts as missing on every surface. `apply` and the CLI refuse it by the released required-string rule before the first operation runs, also when it is in a later operation of the batch; the SDK refuses it in its shape check, on the same field and at the same place of the field order. Only a non-empty `newName` reaches the token check after selection and the no-op. | One rule for required strings on every surface (US-4, SC-006); the released transport rule is kept as it is. | Refusing an empty SDK `newName` at the token check (another field than the transports when the selector is also defective); a new transport rule. |
| **Location lines** in `apply` and the CLI: `renameLibraryIcon` joins the operations whose `writeErrorDetail` prints `related` in the released `[<project>] <file>:<line>:<column>` form; the range stays in the SDK error. | US-3 fixes the released `removeLibraryIcon` form for the transports and the range for the SDK. | A new CLI line format with offsets. |
| SDK method and its `apply` / CLI op in one commit (T003). | `EVERY_METHOD_CLASSIFIED` fails `tsc` for an unclassified public method; `MUTATION_FIELDS` is tied to the `Mutation` interface at compile time. | SDK first, transport later. |
| Допущение: phases — T002 and T003 → P1; T004 → polish; T002 is typed `bug` (the released reads bind against LikeC4 for such names). | The spec gives no priority. | — |
| No `[TEST]` tasks: Stage 4 designs the tests; each task's gate names the classes. | A `[TEST]` task without matrix rows is a check violation; the precedent run did the same. | Plan-owned test tasks. |

## Complexity Tracking

| Addition | Why | Without it |
| --- | --- | --- |
| `renameBindingViolations` / `renamedRange` (`icon-ops.ts`) | One definition of INV-1 for every use of every project, testable through the product call. | The comparison inlined in a 10 000-line class, with ad-hoc offset arithmetic. |
| `compareSourceOrder` (`paths.ts`) | D7 equality of the index and the validation by construction. | Two comparators that can drift. |
| `selectLibraryIcon`, `iconUseLocation` (extracted) | `removeLibraryIcon` and `renameLibraryIcon` select and report identically (US-1, US-3). | Two copies. |

No new dependency.

## Phases

### Phase Foundational (BLOCKING) — inputs and edit helpers

### T001 · Rename selector type, input shape check and text edits
- Paths: `src/mutator/icon-ops.ts` (`RenameLibraryIconSelector`, `checkRenameLibraryIconInput`, `isBoundTo`, `renameLibraryIconEdits`, `renamedRange`, `renameBindingViolations`), `src/mutator/import-ops.ts` (export `requireObject`), `src/index.ts`.
- Requirements: US-1, US-3, US-4, D1, D2, INV-1, INV-4, INV-5, SC-006.
- Gate (class), reachable at this step: build and lint green; released import and icon tests unchanged. The helpers are tested through their product call in T003.

### Phase US-2 — source order

### T002 · Library icon index in LikeC4 source order
- Paths: `src/workspace/paths.ts` (`compareSourceOrder`), `src/query/icon-index.ts` (`LibraryIconIndex` ordering), `src/validation/project-workspace.ts` (shared comparator).
- Requirements: US-2, D4, D7, INV-6, SC-002.
- Gate (class): for names whose relative order differs between `mergeOrder` and source order, the reads bind to the declaration of the file the test fixes as a literal from D7 (agreement with the validation build alone does not prove D7, since both share the comparator) and the native `libicon` link names the same file; a workspace pair colliding under `virtualDocumentKey` (`app/a/a.c4`, `app/a\a.c4`) is read as two files with separate addresses and the D7 winner, while `fromFiles` still refuses it; files listed in source order; the within-file order of 0.24.0 for both `model, deployment, model` and `deployment, model, deployment` in the SDK and `list-library-icon-uses --json`; the removal outcomes of US-2 in the SDK, `apply` and the CLI; `fromFiles` independent of the passed order; released tests otherwise unchanged.

### Phase US-1 / US-3 / US-4 / US-5 — the rename

### T003 · renameLibraryIcon in the SDK, apply and the CLI
- Paths: `src/mutator/mutator.ts` (`selectLibraryIcon`, `iconUseLocation`, `renameLibraryIcon`), `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/encoding.ts`.
- Requirements: US-1 … US-5, D1 … D6, INV-1 … INV-5, INV-7, SC-001 … SC-007, FOR-PLAN backlog.
- Gate (class): rewrite exactness in every `icon` placement, files and line endings; duplicates, shadowed and built-in-shadowing declarations, the backslash pair; every refusal of SC-004 on its field in the order of checks with related locations and unchanged source; INV-1 shown by the unchanged bindings of every other reference after each rename (no input required to reach the final binding verification); location parity of the non-editable and dangling-capture refusals on three surfaces (range in the SDK, the released `[project] file:line:column` lines in `apply` and the CLI), several references in one file included; shape parity on three surfaces for inputs with several defects and an empty `name` or `newName`, also in the second operation of a batch; the no-op; batch atomicity, later operations and address staleness; derived technology; released icon writes unchanged.

### Phase Polish — documentation

### T004 · Library icon rename guides, README, coverage matrix rows and CHANGELOG
- Paths: `README.md`, `docs/README.md`, `docs/guides/model.md`, `docs/guides/library.md`, `docs/guides/batch-mutations.md`, `docs/guides/cli.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`.
- Requirements: US-2, US-5, INV-6, SC-008, Known residuals (lc4m-69 note).
- Gate (class): every input, field, refusal and output line of US-1 … US-5 and the source order documented; `LibIcon`, `IconProperty`, `libicon` rows updated; `[Unreleased]` entries with lc4m-15.74 and the full IDs of the subtasks that deliver them (the rename entry: T001, T003, T004; the order entry: T002); `npm run lint` green.

## Streams and groups

| Stream | Repository | Group | Tasks in order | Group rationale |
| --- | --- | --- | --- | --- |
| likec4-mutator | likec4-mutator | G-icon-rename | T001, T002, T003, T004 | One mechanism and one executor: the library icon index and its one new write, then their guides. The tasks share the icon index, `icon-ops.ts` and the icon guides; the whole diff is small, so a second group would pay a second bootstrap for no parallelism (one repository, one stream). |

## Dependencies and build order

- One stream, one group; tasks in the order above.
- T001 and T002 have no edge between them (T002 does not use the helpers; T001 does not depend on the order).
- T003 waits for T001 (helpers, exported type) and T002 (its backslash gate needs the source order).
- T004 waits for T002 and T003.
- Shared files are edited in stream order only: `src/mutator/icon-ops.ts` (T001), `src/mutator/mutator.ts` (T003), `src/query/icon-index.ts` (T002).

## Delivery strategy

- MVP: T001 + T002 + T003. STOP & VALIDATE after T002 with the narrow unit run of the icon read and removal tests, and after T003 with the narrow runs of the rename tests, through Progon.
- T004, then the final check of the whole batch: full unit run and `npm run lint`, then mutation on the whole diff — commands from the project's `## Тестирование` section.

## Risks and rollback

- D7 changes released bindings for names that the two orders sort differently; files with ordinary names keep their order, and the gate of T002 compares with the validation build's native links.
- INV-1 rests on `LibraryIconIndex` reproducing LikeC4's global icon scope; T002 and T003 gates compare with the native validation after the write.
- Offset shifting assumes single-token edits without line breaks; `renameLibraryIconEdits` produces only such edits, and the gate checks exact text in LF and CRLF files.
- Rollback: one commit per task on the feature branch; revert the group. `removeLibraryIcon` changes only by the two extractions, covered by its released tests.

## Known residuals

- `validateModel()` without a workspace project loads files in the order they were passed and can bind a duplicated icon name differently from the reads · discovered limitation · carrier lc4m-69; T004 writes the guides' note of US-2.
- ОСТ-spec-1 · MAJOR · the round 3 fixes of the specification (US-1 postconditions on a real change, the order within a file, flat admission, same-name reads, INV-6, SC-002, SC-005) were not re-read by a specification critic · owner round limit · носитель: критика плана, круг 1; absorbed by T002 (order within a file and admission) and T003 (postconditions and no-op).
- The final binding verification of `renameLibraryIcon` (refusal step 11, T003) has no reachable public input known to the plan · defensive check · mutation survivors inside it are judged at Stage 7 as possibly unproductive.
- ОСТ-plan-1 · MAJOR · the corrections of the plan and the upward repair of the specification after the single plan critique (the walk order of US-2 and SC-002; empty `name` / `newName` and the field order of US-4 and SC-006; transport locations of US-3; the V01 limit and the colliding workspace pair of T002; the CHANGELOG IDs of T004) were not re-read by a plan critic · owner round limit · carrier: test plan critique, round 1.

## Spec traceability

| Spec id | Tasks |
| --- | --- |
| US-1 | T001, T003, T004 |
| US-2 | T002, T003, T004 |
| US-3, US-4 | T001, T003, T004 |
| US-5 | T003, T004 |
| D1, D2 | T001, T003 |
| D3, D5, D6 | T003 |
| D4 | T002, T003 |
| D7 | T002 |
| INV-1 | T001, T003 |
| INV-2, INV-3, INV-7 | T003 |
| INV-4, INV-5 | T001, T003 |
| INV-6 | T002, T003, T004 |
| Integration points and contracts | T001, T003 |
| Edge cases | T002 (order), T003 |
| SC-001, SC-003, SC-004, SC-005, SC-007 | T003 |
| SC-006 | T001, T003 |
| SC-002 | T002, T003 |
| SC-008 | T004 |
| FOR-PLAN backlog (empty `newName`) | T003 |
| Known residuals | T004 (lc4m-69 note); ОСТ-spec-1 — T002, T003 |
