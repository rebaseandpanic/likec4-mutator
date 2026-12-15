# Plan: include.fileThreshold warning

**Date** 2026-12-15 · **Requirements source**: `docs/plan/lc4m-15.75/spec.md` · **Task**: lc4m-15.75

## Summary

The spec (US-1 … US-6, D1 … D6, ИНВ-1 … ИНВ-6, SC-001 … SC-004; FOR-PLAN backlog empty) adds the LikeC4 1.60.0 startup warning «include path loads more files than `include.fileThreshold`» to directory loading: a frozen list `LikeC4Workspace.warnings` of `WorkspaceWarning` records (US-1 … US-4, US-6, D2, D4, D5) and one escaped stderr line per record in every CLI command that loads a directory (US-5, D3).

The approach adds no disk pass (D1, «Значимые НФ-ограничения»):
1. `registerWorkspaceProjects` keeps two more facts per configured project — the include paths as written and LikeC4's normalized threshold — and exports the comparator LikeC4's `ProjectsManager` sorts projects with; the include loop of `discover()` records the length of each include walk it already runs, and after the loop the records with N > T are ordered by project folder (stable, so include positions stay in declared order) and stored in the snapshot (T001);
2. the CLI's single loading helper `loadWorkspace` takes the command's stderr writer and prints the records right after a successful load (T002);
3. guides, README, coverage row and CHANGELOG (T003).

## Technical context

- One repository: `likec4-mutator` (TypeScript library and CLI), base bc2f1e5 (0.24.0 plus unreleased lc4m-15.74).
- LikeC4 / `@likec4/language-server`, `@likec4/config`, `@likec4/core` 1.60.0; Langium (`URI`). No new dependency.
- `npm run build`; `npm run lint` runs tsc over the sources, `scripts` and `tests/types` and checks `docs/likec4-coverage.md` against the grammar. Tests: Vitest through Progon on the test VMs; mutation with StrykerJS — commands from the `## Тестирование` section of `AGENTS.md`.
- No release in scope: the CHANGELOG entry goes under `[Unreleased]`.
- No multi-repo contracts; one stream.

**Code anchors the plan reuses:**

| Area | File · symbol | Use |
| --- | --- | --- |
| Include walk | `src/workspace/discovery.ts` · `discover()` include loop (`project.includeRoots.entries()`, `root.missing`, `input.scanInclude(root, project.includeDepth)`), `discoverDirectory` (`scanInclude` = `paths.walk(isLikeC4Source, root.key, depth)`), `discoverSupplied` (`scanInclude: () => []`) | N = length of the walk the loop already runs (D1, US-3). |
| Registration | `src/workspace/registry.ts` · `registerWorkspaceProjects` (`LikeC4ProjectConfigOps.normalizeInclude`, `manager.registerProject(...)` → `result.includeConfig`), `RegisteredProject`, `compareConfigPaths = compareNaturalHierarchically('/', true)` | T and the written paths; the LikeC4 folder order. |
| Walk | `src/workspace/paths.ts` · `WorkspacePaths.walk` (skipped names, `maxDepth`, `entries` cache, alias and cycle refusals), `WorkspaceCandidate.key` | What N counts and where it is 0; no extra I/O (cached `readdir`). |
| Snapshot | `src/workspace/workspace.ts` · `LikeC4Workspace` (private constructor freezes `projects`, `sources`), `fromDirectory`, `fromFiles`, `select`, `bind`, `validateModel` | `warnings` next to `projects` (D2, ИНВ-6). |
| Exports | `src/index.ts` · `export type { SuppliedWorkspaceInput } from './workspace/discovery.js'` | Same pattern for `WorkspaceWarning`. |
| CLI loading | `src/cli/files.ts` · `loadWorkspace(dir)`; callers `src/cli/program.ts` (`apply`), `src/cli/operation-commands.ts` (operation commands), `src/cli/validate-command.ts`, `src/cli/read-commands.ts` (`list-projects`, `get-project-config`, read commands); `CliWriter` / `CliIO` of `program.ts` (`import type { CliIO } from './program.js'` already in `operation-commands.ts`) | One print site for every directory-loading command (US-5, SC-003). |

**Facts used by the plan** (checked in the installed code):
- `WorkspaceManager.scanProjectIncludePaths` (1.60.0) warns when `files.length > includeConfig.fileThreshold`, iterating `getAllIncludePaths()`: projects in `ProjectsManager` order, include paths in declared order, no de-duplication.
- `ProjectsManager` orders projects by `ensureProjectsOrder` = `compareNaturalHierarchically("/", true)` over `withoutTrailingSlash(folderUri.path)`; the mutator registers each project with `folderUri: URI.file(root.physicalPath)`, and `registry.ts` already holds the same comparator as `compareConfigPaths`.
- `ProjectsManager.all` may move a configured default project id first, so it is not used for the order.
- `registerProject` returns the project with `includeConfig` = `LikeC4ProjectConfigOps.normalizeInclude(config.include)`; `fileThreshold` is an integer 1..10000, default 30. The include path schema has no transform: `config.include.paths[i]` is the authored string (a trailing `/` kept), index-aligned with `includeRoots`.
- `WorkspacePaths.walk` returns distinct files (an alias throws), skips a start directory inside `node_modules`/`.git`/`.svn`/`.yarn`/`.pnpm` (empty result) and reuses `readdir` results cached per directory, so a repeated include path does not read the disk again.
- `locateDirectory` keys an include root relative to the workspace root (`''` for the root); a missing root is `{ missing: true }` and skipped by the loop; a non-directory throws (load fails as now).

## Invariant gate

- [x] DEV_GUIDELINES and TEST_GUIDELINES are read; there is no TypeScript stack guideline.
- [x] Business errors → 422: not applicable (library and CLI, no HTTP).
- [x] Env without silent fallbacks: not applicable.
- [x] DB + external call → outbox: not applicable.
- [x] API changes → documentation: the SDK field and type ship their JSDoc in T001; guides, README, matrix row and CHANGELOG ship in T003 of the same group.
- [x] Metrics: none. Logs: the library writes nothing to the console (D2); the CLI line is user output on stderr, not service logging. Secrets: none; no absolute host path in the CLI line («Ограничения»).

## Public contract (decided here; the executor does not choose)

**Type** (`src/workspace/discovery.ts`, exported as a type from `src/index.ts`, T001):

| Field | Type | Value (spec US-1) |
| --- | --- | --- |
| `code` | `'include-file-threshold'` | machine code (D6) |
| `project` | `string` | exact project id (as `WorkspaceProject.id`) |
| `configFile` | `string` | workspace-relative config path (as `WorkspaceProject.configFile`) |
| `includeIndex` | `number` | zero-based position in `include.paths` |
| `includePath` | `string` | the path as written in the config, unnormalized |
| `includeDirectory` | `string` | include directory relative to the workspace root, `''` for the root (the `key` of the include root) |
| `fileCount` | `number` | N |
| `fileThreshold` | `number` | T |

All fields `readonly`; `interface WorkspaceWarning`.

**SDK** (T001): `LikeC4Workspace.warnings: readonly WorkspaceWarning[]` — frozen array of frozen records, in the order of US-2; `[]` for `fromFiles` and for a directory without a record.

**CLI line** (T002), one per record, in `warnings` order, right after a successful `loadWorkspace`:

`Warning: [include-file-threshold] Loaded <fileCount> files from include path <dir> (project: <project>) (threshold: <fileThreshold>). Large include directories may slow workspace loading. Consider adjusting "include.fileThreshold" or "include.maxDepth" in the project configuration.`

`<dir>` is `includeDirectory`, or `.` when it is `''`. In `<dir>` and `<project>` every code point of Unicode category `Cc` and U+2028 / U+2029 is written as `\u` plus four lowercase hex digits; nothing else is escaped. The SDK values are not escaped.

## Key design decisions

| Decision | Why | Rejected |
| --- | --- | --- |
| **N is the length of the include walk the discovery loop already runs** (`included.length` in `discover()`); a missing root is skipped as now; a root in a skipped directory walks to `[]`. | D1, ИНВ-2, «Значимые НФ-ограничения»: one walk gives membership and N; the parity boundary of US-3 falls out of the walk. | A separate counting pass (spec «Отклонённые альтернативы»); counting after `exclude` or membership (spike fact 4). |
| **The include loop keeps its order; the records are sorted after it** by `compareProjectFolders` (stable `Array.prototype.sort`, so one project's records keep declared order). | ИНВ-4 needs the LikeC4 order; ИНВ-5 needs today's error precedence (which alias or include refusal is thrown first depends on the loop order). | Iterating projects in folder order inside the loop. |
| **`compareProjectFolders(a, b)` in `registry.ts`**: `compareConfigPaths` over `URI.file(<physicalPath>).path` of the two project roots — the comparator and the URI LikeC4's `ProjectsManager` uses for the projects this module registers. | ИНВ-4 by construction; ids and the project list keep registration order (US-2). | `manager.all` (a configured default project id may be moved first); `getAllIncludePaths()` (would need remapping each native URI to the walk that produced N); comparing workspace keys (lexical, differs from the registered physical folder through a link). |
| **T from `result.includeConfig.fileThreshold`** of `registerProject` (as `includeDepth` takes `maxDepth`), stored as `RegisteredProject.includeThreshold`; **written paths** stored as `RegisteredProject.includePaths` (`include.paths` of the normalized include, index-aligned with `includeRoots`). | ИНВ-3: the normalized LikeC4 value, default 30. The written string is what US-1 requires, without reaching into the config snapshot in discovery. | Reading `config.include.fileThreshold` (the default is applied by the normalizer). |
| **Records built in `discover()`** for both discovery forms; `fromFiles` gets `[]` because its include walk returns no file and T ≥ 1. | One code path (D4, US-6); no special branch to drift. | A separate `warnings: []` in `discoverSupplied`. |
| **The CLI prints in `loadWorkspace(dir, stderr)`**, the single helper every directory-loading command calls once. | US-5 and SC-003 «каждая точка загрузки» by construction: a command cannot load without printing, nor print twice; a failing load throws before printing; a later failure keeps the printed lines. | Printing in each command (five copies); printing in the program wrapper (has no workspace). |
| Допущение: the SDK field names of the contract table. | The spec fixes the fields' meaning (Q1); the names follow `WorkspaceProject` (`project`/`id`, `configFile`) and the config keys (`fileThreshold`). | `directory`, `count`, `threshold`. |
| Допущение: the CLI line text above, modelled on the native message of spike fact 9 with the workspace-relative directory. | D3 fixes the parts, D6 makes the text non-contractual. | A shorter line without the native wording. |
| Допущение: escaping is `\uXXXX` for `Cc` and U+2028 / U+2029 only. | US-5 requires one physical line; these are the code points that end or control a line; other characters print as is. Backslash is not escaped (no round-trip requirement). | `JSON.stringify` of the names (adds quotes, leaves C1 controls raw). |
| Допущение: the coverage row «Config `include` … and `exclude`» keeps status `partial`. | The documented parity boundary (US-3) and the walk refusals keep divergences from LikeC4. | `yes`. |
| No `[TEST]` tasks: Stage 4 designs the tests; each task's gate names the classes. | A `[TEST]` task without matrix rows is a check violation; the precedent run did the same. | Plan-owned test tasks. |

## Complexity Tracking

| Addition | Why | Without it |
| --- | --- | --- |
| `compareProjectFolders` (`registry.ts`) | One definition of the LikeC4 project order next to the registration that mirrors `ProjectsManager`. | An ad-hoc sort in discovery that can drift from the registered folders. |
| `RegisteredProject.includePaths`, `includeThreshold` | Carry the two registration facts the record needs. | Discovery re-reading the config snapshot and re-normalizing the include. |

No new dependency.

## Phases

### Phase US-1 / US-2 / US-3 / US-4 / US-6 — the record

### T001 · WorkspaceWarning records from the include walks of directory discovery
- Paths: `src/workspace/registry.ts` (`RegisteredProject.includePaths`, `includeThreshold`, `compareProjectFolders`), `src/workspace/discovery.ts` (`WorkspaceWarning`, `DiscoveredWorkspace.warnings`, record building in `discover()`), `src/workspace/workspace.ts` (`LikeC4Workspace.warnings`), `src/index.ts` (type export).
- Requirements: US-1, US-2, US-3, US-4, US-6, D1, D2, D4, D5, D6, ИНВ-1 … ИНВ-6, SC-001, SC-002, SC-004.
- Gate (class): build and lint green; for every (project, include position) of a directory load a record exists exactly when the walk's file count exceeds the normalized threshold, with all eight fields of the contract; order by project folder as LikeC4 (nested folder before its prefix, registration ids unchanged), then declared position; repeated and shared paths give separate records; no record for N ≤ T, missing paths, no include, no configs, include into a skipped directory, `fromFiles`, or a failing load; projects, ids, files, sources, errors and read/write/validation results equal to the base on the same input; records frozen and unchanged by `select`, `bind`, writes and `validateModel`.

### Phase US-5 — the CLI line

### T002 · CLI prints one stderr line per workspace warning after a directory load
- Paths: `src/cli/files.ts` (`loadWorkspace(dir, stderr)`, line format, escaping), `src/cli/program.ts`, `src/cli/operation-commands.ts`, `src/cli/validate-command.ts`, `src/cli/read-commands.ts` (callers pass `io.stderr`).
- Requirements: US-5, D3, D5, D6, ИНВ-5, SC-003.
- Gate (class): build and lint green; for every directory-loading command (reads, `list-projects`, `get-project-config`, operation commands, `apply`, `validate`) on the same input stdout, exit code and written files equal to the base and stderr differs exactly by the record lines, one physical line each, in SDK order, even when the command fails after loading; no line when the command fails before or during loading; `--project` does not change the set; control characters in names escaped.

### Phase Polish — documentation

### T003 · Threshold warning in the library and CLI guides, README, coverage matrix and CHANGELOG
- Paths: `docs/guides/library.md`, `docs/guides/cli.md`, `docs/README.md`, `docs/likec4-coverage.md`, `README.md`, `CHANGELOG.md`.
- Requirements: US-1 … US-6 (documented behaviour), US-3 parity boundary, D3, SC-003.
- Gate (class): `npm run lint` green; every field, order rule, no-record case, parity boundary and the CLI line of the contract documented; the «does not emit the native threshold warning» and «Threshold warnings remain pending» statements removed; `[Unreleased]` entry with lc4m-15.75 and the full Skein IDs of the subtasks; every new link resolves.

## Streams and groups

| Stream | Repository | Group | Tasks in order | Group rationale |
| --- | --- | --- | --- | --- |
| likec4-mutator | likec4-mutator | G-include-threshold | T001, T002, T003 | One mechanism and one executor: the record in discovery and the snapshot, its CLI line, its guides. The tasks share the workspace discovery types and the workspace guides; the diff is small, so a second group would pay a second bootstrap for no parallelism (one repository, one stream). |

## Dependencies and build order

- One stream, one group; tasks in the order above.
- T002 waits for T001 (`LikeC4Workspace.warnings`, `WorkspaceWarning`).
- T003 waits for T001 and T002 (documents both surfaces).
- Shared files are edited in stream order only; no file is edited by two tasks.

## Delivery strategy

- MVP: T001 + T002. STOP & VALIDATE after T001 with the narrow unit run of the workspace tests, and after T002 with the narrow run of the CLI tests, through Progon (commands from `## Тестирование`).
- T003, then the final check of the batch: full unit run and `npm run lint`, then mutation on the diff of the whole work — command from the project's `## Тестирование` section.

## Risks and rollback

- Order relies on the mutator registering projects with the same folder URIs that LikeC4 compares; `compareProjectFolders` reads them from the same `root.physicalPath`, and the T001 gate compares with the spike fixtures' native order.
- A change of the include loop's order would change which refusal is reported first; T001 only adds a counter in the loop and sorts afterwards.
- Every CLI command's stderr changes on directories with large includes; tools that treat any stderr as failure will see it — documented in T003 (exit code and stdout unchanged).
- Rollback: one commit per task on the feature branch; revert the group. Nothing is persisted.

## Known residuals

—

## Spec traceability

| Spec id | Tasks |
| --- | --- |
| US-1, US-2, US-3, US-4 | T001, T003 |
| US-5 | T002, T003 |
| US-6 | T001, T003 |
| D1, D2, D4 | T001 |
| D3 | T002, T003 |
| D5, D6 | T001, T002 |
| ИНВ-1, ИНВ-2, ИНВ-3, ИНВ-4, ИНВ-6 | T001 |
| ИНВ-5 | T001, T002 |
| Integration points and contracts | T001 (SDK, export, config), T002 (CLI) |
| Edge cases | T001 (record), T002 (escaping) |
| Значимые НФ-ограничения | T001 (no extra I/O), T002 (relative paths) |
| SC-001, SC-002, SC-004 | T001 |
| SC-003 | T002 |
| Scope «документация» | T003 |
| FOR-PLAN backlog | empty |
