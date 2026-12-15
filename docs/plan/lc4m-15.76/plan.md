# Plan: computation unavailability for imported descendants through instances

**Date** 2026-12-15 · **Requirements source**: `docs/plan/lc4m-15.76/spec.md` · **Task**: lc4m-15.76

## Summary

The spec (US-1 … US-5, D1 … D3, ИНВ-1 … ИНВ-3, SC-001 … SC-007; FOR-PLAN backlog empty) keeps the native result of validation and of the generated-view reads for a deployment relationship that steps through a local instance into a descendant of an imported element, fixes the one place where the mutator disagrees with LikeC4 — the synchronous decision of writes by an id without an authored declaration (US-4, D3) — and documents the upstream boundary (US-5).

The approach:
1. `deploymentThrows` in `src/query/generated-views.ts` looks up the element a kept deployment relationship steps into the way LikeC4 1.60.0 does: by the element's FQN inside the project that declares it, without the `@project.` prefix, among the elements of the selected project's model. For an imported descendant the lookup misses, the model is unbuildable, `GeneratedViewProjection.classify` returns `unprovable` for every id, and the released `selectView` path refuses the write with `ViewIdentityError` reason `generated-views-unavailable` on the selector in the SDK, CLI and `apply` (T001);
2. a `[TEST]` task pins the unchanged surfaces — validation with and without layout, CLI `validate`, and the generated-view reads — on the US-1 fixture family (T002);
3. guides, coverage matrix, coverage audit and CHANGELOG name the upstream boundary (T003).

## Technical context

- One repository: `likec4-mutator` (TypeScript library and CLI); run start point d9a3e11 (0.24.0 plus unreleased lc4m-15.74 and lc4m-15.75), spec commits after it.
- LikeC4 `@likec4/core` and `@likec4/language-server` 1.60.0, unchanged. No new dependency.
- `npm run build`; `npm run lint` runs `tsc` over the sources, `scripts` and `tests/types` and checks `docs/likec4-coverage.md` against the grammar. Tests: Vitest through Progon on the test VMs; mutation with StrykerJS — commands from the `## Тестирование` section of `AGENTS.md`.
- No release in scope: the CHANGELOG entry goes under `[Unreleased]`.
- No multi-repo contracts; one stream.

**Code anchors the plan reuses:**

| Area | File · symbol | Use |
| --- | --- | --- |
| Synchronous P3 | `src/query/generated-views.ts` · `GeneratedViewProjection` (constructor → `unprovableAll`, `classify`), `modelThrows`, `deploymentThrows` (inner `throws(endpoint)`, the relationship filter `found(kept, endpoints.source.deployment) && found(kept, endpoints.target.deployment)`) | The only behaviour change (D3). |
| Canonical FQN split | `src/query/fqn.ts` · `splitImportedFqn(fqn)` → `{ project, localFqn }` or `undefined` | The provider-local FQN LikeC4 looks up. |
| Endpoint resolution | `src/query/deployment-resolver.ts` · `DeploymentResolver.relationEndpoints`, `resolveRef` (an instance steps into `workspace.uniqueDescendants(instanceElement)`, giving the canonical `@provider.…` FQN for an imported descendant), `instanceElement` | Unchanged; supplies `DeploymentTarget.element`. |
| Deployment relations | `src/query/deployment-index.ts` · `DeploymentIndex.relations()` (top level, node and instance bodies, `extend` bodies) | Every written place of US-1 is already iterated. |
| Write decision | `src/mutator/view-address.ts` · `selectView` (write mode: shape, empty selector, duplicates, single authored declaration, then `ctx.generatedView(id)`: `generated` → `generated-view`, `unprovable` → `generated-views-unavailable`, else "no such view") | Unchanged; precedence of US-4 holds by construction. |
| Per-state projection | `src/mutator/mutator.ts` · `generatedViewProjection()` (cached on the `ViewIndex` instance), `rebuildQueries()` (new `ViewIndex` after every write and every batch step), `generatedViewProviders()` | Each operation and batch step decides on the sources it sees; each bound project on its own sources. |
| Reads and validation | `src/mutator/mutator.ts` · `listComputedViews` / `getComputedView` (native, `GeneratedViewsUnavailableError`), `validateModel`; `src/workspace/workspace.ts` · `validateModel` | Unchanged (US-1 … US-3). |

**Facts used by the plan** (checked in the installed code):
- `@likec4/language-server` 1.60.0 `dist/model/parser/FqnRefParser.mjs`, `parseFqnRef`: a reference reaching an element through a deployed instance returns `{ deployment, element: this.resolveFqn(refValue) }` without `project`; `resolveFqn` of an element declared in the provider is its provider-local FQN (`remote.leaf`). The `importsRef` branch (with `project`) applies only when the reference chain starts at an import, which a deployment endpoint never does.
- `instanceOf <imported>` resolves through the `isImported` branch with `project`, so the instance's own element is looked up canonically: the existing instance check in `deploymentThrows` stays as it is (spike, probe 1, control `origin -> prod.replica`).
- `src/query/generated-views.ts` today checks `model.has(endpoint.element)` with the canonical FQN `@provider.remote.leaf`, which the model holds; LikeC4 looks up `remote.leaf`, which it does not hold — the divergence of the spike, probe 1 (`updateView('index')` → `generated-view`, `updateView('missing')` → no reason).
- The model set built in `modelThrows` holds the selected project's surviving local FQNs and `@<provider>.<fqn>` for the requested provider elements, as LikeC4's joined model does.
- `rebuildQueries()` replaces `this.views`, so `generatedViewProjection()` recomputes after every successful write or batch step (`addDeploymentRelationship`, `removeDeploymentRelationship`, `updateDeploymentRelationship` with `identity`, node and instance removal, `addKind`).

## Invariant gate

- [x] DEV_GUIDELINES and TEST_GUIDELINES are read; there is no TypeScript stack guideline.
- [x] Business errors → 422: not applicable (library and CLI, no HTTP).
- [x] Env without silent fallbacks: not applicable.
- [x] DB + external call → outbox: not applicable.
- [x] API changes → documentation: the refusal state set of a public contract widens (`ViewIdentityError` reason `generated-views-unavailable`, spec «Точки интеграции и контракты»); its guides ship in T003 of the same group; the module JSDoc in T001.
- [x] Metrics: none. Logs: none. Secrets: none.

## Key design decisions

| Decision | Why | Rejected |
| --- | --- | --- |
| **Endpoint element lookup in `deploymentThrows` by the FQN without project**: `splitImportedFqn(endpoint.element)?.localFqn ?? endpoint.element`, checked against the same `model` set; the own-entry and instance-type checks of `throws` and the relationship filter (both deployment ids found in the builder's object) stay as they are. | D3 verbatim: «по FQN элемента поставщика без проекта среди элементов модели проекта, и только для связей, которые LikeC4 сохраняет в данных модели». One expression mirrors `parseFqnRef` + `LikeC4Model.element`; the filter already mirrors «оба deployment-конца есть в модели», so a relationship dropped with an undeclared-kind node gives no refusal (US-1, US-4). A local element keeps its own FQN (no `@`), so a local descendant through an instance and an instance bound to a local root that shadows the import behave as today (US-4 «Unchanged»). The «found» branch of D3 is mirrored by the same lookup without a special case. | A separate predicate «any affected relationship» outside the throw-point model (a second definition of the same lookup that can drift from `modelThrows`); stripping the project for the instance's own element too (contradicts the parser's `isImported` branch and the spike control). |
| **No change in `selectView`, `mutator.ts`, CLI or `apply`.** | `unprovableAll` already makes `classify` return `unprovable` for every id, and `selectView` turns that into `ViewIdentityError` `generated-views-unavailable` on the channel's selector after the released precedence (shape, empty selector, duplicates, single authored declaration). Per-step and per-project decisions come from `rebuildQueries()` and the bound project's own sources. | New refusal code or message for this cause (spec: «Объяснение отказа — собственное объяснение синхронного решения»). |
| **Module JSDoc of `generated-views.ts` updated** in the same commit: throw point 3 names the lookup without project, with the parser branch it mirrors. | The module comment is the audit of the mirrored throw points; it must describe the lookup it implements. | Leaving the comment («the element a kept deployment relationship steps into») ambiguous about which FQN is looked up. |
| **US-1 … US-3 are pinned by a `[TEST]` task (T002)** with no product change. | Those surfaces already behave as the spec requires (spike; spec «Current»); the requirement is a fixture, and its rows have no implementation task to embed into. | Naming US-1 … US-3 in T001 (its code does not touch validation or reads). |
| Допущение: the coverage audit keeps the `### lc4m-15.76` section and its anchor, rewritten as a resolved follow-up with an upstream boundary; rows 141 and 394 move `[lc4m-15.76](#lc4m-1576)` from the exception list to `upstream boundary [lc4m-15.76](#lc4m-1576)`; the ratings stay `partial`. | US-5: «больше не ссылаются на lc4m-15.76 как на открытое исключение, а называют upstream-границу»; the anchor keeps existing links valid; the other partial reasons of both rows (other exceptions, manual layout drift) remain. | Deleting the section (breaks the anchor); raising the ratings. |
| Допущение: the matrix rows `DeploymentRelation` and `Semantic validation` of `docs/likec4-coverage.md` keep status `partial` and their `grammar-hash` comments; only the boundary sentences change. | The rows have other partial reasons; the hash belongs to the grammar rule, not to the text. | Status changes. |
| Допущение: the CHANGELOG entry goes under `### Fixed` of `[Unreleased]`. | The write decision had a documented contract it did not meet (spike, conclusions). | `### Changed`. |

## Complexity Tracking

None: one expression in an existing function, no new layer, no new dependency.

## Phases

### Phase US-4 — the write decision (D3)

### T001 · Generated-view write decision looks up a deployment endpoint element as LikeC4 does
- Paths: `src/query/generated-views.ts` (`deploymentThrows` → inner `throws(endpoint)`: element lookup by `splitImportedFqn(endpoint.element)?.localFqn ?? endpoint.element` in `model`; import of `splitImportedFqn` from `./fqn.js`; module JSDoc throw point 3 and the `deploymentThrows` JSDoc bullet on relationship endpoints). No other product code changes; the US-4 test rows the matrix embeds into T001 are written in the same commit, including the comparison of the write decision with the reads on the same sources (ИНВ-2, pattern `tests/query/generated-views-equivalence.test.ts:354–404`); standalone checks of US-1 … US-3 stay with T002.
- Requirements: US-4, D1, D3, ИНВ-2, SC-005, SC-006; edge cases of US-4.
- Gate (class): `npm run build` and `npm run lint` green; for every write that selects a view by a non-empty id without an authored declaration in the selected project and passes the released refusals, in every channel (SDK `id`, CLI selector path, `apply` `mutations[i]` selector path): `ViewIdentityError` reason `generated-views-unavailable` exactly when the sources the operation sees hold at least one affected relationship (kept by LikeC4, at least one affected end, in any written place, as source or target) or another released unavailability cause; otherwise the base classification (`generated-view` / "no such view"); `apply` publishes nothing and changes no file on the refusal; the batch transitions of US-4 and SC-006; other projects of the workspace decided on their own sources; the write decision agrees with the reads on the US-1, US-3 and US-4 fixtures (ИНВ-2); all released generated-view and deployment-relationship behaviour unchanged.

### Phase US-1 / US-2 / US-3 — pinned surfaces

### T002 · [TEST] Validation, CLI validate and generated-view reads on the imported-descendant fixtures
- Paths: `tests/workspace/project-validation.test.ts`, `tests/cli/cli-validate.test.ts`, `tests/query/computed-views-read.test.ts`, `tests/cli/cli-computed-views.test.ts` (the matrix of Stage 4 assigns the rows; these are the files that already hold the V01 and generated-view read cases).
- Requirements: US-1, US-2, US-3, D2, ИНВ-1, ИНВ-3, SC-001, SC-002, SC-003, SC-004.
- Gate (class): every row assigned by the matrix is green on the unchanged product, with two separate checks per case of the US-1 fixture family (consumer, provider, independent third project; the affected relationship of spec US-1 as source and as target, at the top level, in an instance or node body and in an `extend` body; the instance bound to the imported root and to an imported descendant (`deep = instanceOf remote.mid`, relationship to `prod.deep.leaf`); the shadowing control; the undeclared-kind exclusion and its re-inclusion): (1) **records** — exactly the records of US-1 per selection and layout mode; (2) **layout result per project** — each healthy project yields its own distinguishable diagrams in the result of the real layout step, the set of laid-out projects is exact for each selection (whole workspace: every healthy project; exact selection: only the selected one), and there is no layout result at all with `layout: false`; with several affected projects, one `views` record per affected project and the healthy project's layout result kept. CLI `validate` gives the output and exit codes of US-2, the reads the results of US-3. LikeC4's message is never asserted as a text literal: the whole message of the record or read error equals the message of the real native failure on the same sources (spec «Ограничения»).
- Limit of the V01 pattern (`tests/workspace/project-validation.test.ts:259–298`), to be named and not inherited: it has two projects only (no independent third project); the `probe.layout` hook of the wrapper (lines 40–44) calls `computedModel` before the real `diagrams`, so on a failure it can stop the check before `diagrams` and on success it does not prove the layout finished — layout is observed with `probe.layoutResult` (after `diagrams`) without enabling `probe.layout`; `targetReference` (lines 64–73) inspects only `target`, so a binding check for the source case selects the affected end itself, not the target.

### Phase Polish — documentation

### T003 · Upstream boundary in the guides, coverage matrix, coverage audit and CHANGELOG
- Paths: `docs/guides/library.md`, `docs/guides/views.md`, `docs/guides/deployment-writes.md`, `docs/likec4-coverage.md`, `docs/plan/lc4m-15.32.5/coverage-audit.md`, `CHANGELOG.md`.
- Requirements: US-5, SC-007; the scope «Документация».
- Gate (class): `npm run lint` green; each fact of the US-5 list is found in the library, views and deployment-writes guides, each surface of US-1 … US-4 named; every statement of the `generated-views-unavailable` refusal — guides, matrix, audit and the CHANGELOG entry — carries the full condition of US-4 (the operation passed the earlier refusals and reached the selection of a view by a non-empty id without an authored declaration in the selected project, and the sources it sees hold at least one affected relationship of spec US-1, kept by LikeC4 in the model: both deployment ends in the model) and names no write outside it, and holds on both sides of the SC-006 transition (end in a node of an undeclared kind → `generated-view`; after `addKind` → `generated-views-unavailable`); the guides tie the return of the ordinary classification to the removal of the last affected end of the last such relationship with no other unavailability cause; no matrix or audit row lists lc4m-15.76 as an exception; the audit section states the upstream boundary; a `[Unreleased]` `### Fixed` entry with lc4m-15.76 and the full Skein IDs of the subtasks; every new or changed link resolves.

## Streams and groups

| Stream | Repository | Group | Tasks in order | Group rationale |
| --- | --- | --- | --- | --- |
| likec4-mutator | likec4-mutator | G-imported-descendant | T001, T002, T003 | One boundary and one executor: the write-decision fix, the fixtures that pin the unchanged surfaces on the same fixture family, and the documentation of that boundary. The diff is one expression plus tests and prose; a second group would pay a second bootstrap of the same spec and fixtures for no parallelism (one repository, one stream). |

## Dependencies and build order

- One stream, one group; tasks in the order above.
- T002 has no dependency: it pins behaviour T001 does not touch (reads and validation never consult the projection).
- T003 waits for T001 (documents the new write refusal).
- No file is edited by two tasks.

## Delivery strategy

- MVP: T001. Every commit: `npm run build` and `npm run lint` green; no test run per task. Unit: the wave-end suite of the group, through Progon (command from `## Тестирование`).
- After T003 and the wave-end unit suite, Stage 7: full unit run and `npm run lint`; after a green unit run, mutation on the diff of the whole work with the base fixed to the run's start point d9a3e11 — the mutation command from the project's `## Тестирование` section with `--since d9a3e11`, as that section prescribes when a release is already in `origin/main` (the default base, fork point 5f1a099 of `origin/main`, would also mutate the `src/` changes of lc4m-15.74 and lc4m-15.75). Before waiting for mutants, compare the base Progon prints with d9a3e11.

## Risks and rollback

- Released tests that write views by id in a fixture with an affected relationship would now see `generated-views-unavailable`; the wave-end unit suite finds them, and the expected change is exactly the US-4 class.
- If a future LikeC4 parser keeps the project on this branch, the lookup diverges again; the version is pinned at 1.60.0, and a version bump reruns the generated-view equivalence suite.
- Rollback: one commit per task on the feature branch; revert the group. Nothing is persisted.

## Known residuals

Plan critique was limited to one round by the owner; the round's must-fix were applied but not re-critiqued.

- ОСТ-P1 · MAJOR · T002 gate may accept a validation that skips the layout of healthy projects unless the layout result is observed per project after the real `diagrams` call (V01 limits: two projects, `probe.layout` before `diagrams`, `targetReference` sees only the target). Applied in T002; carrier: test-plan critique (Stage 4), wave review (Stage 6).
- ОСТ-P2 · MAJOR · T003 could promise the `generated-views-unavailable` refusal for a relationship LikeC4 drops (an end in a node of an undeclared kind), in the guides or the CHANGELOG entry. Applied in T003 with both sides of the SC-006 transition in the gate; carrier: wave review (Stage 6).

## Spec traceability

| Spec id | Tasks |
| --- | --- |
| US-1, US-2, US-3 | T002, T003 |
| US-4 | T001, T003 |
| US-5 | T003 |
| D1 | T001 (no native fix, no write refusal of the relationship), T003 |
| D2 | T002 |
| D3 | T001 |
| ИНВ-1, ИНВ-3 | T002 |
| ИНВ-2 | T001 |
| Integration points and contracts | T001 (`ViewIdentityError` state set), T002 (`ValidationRecord`, `GeneratedViewsUnavailableError` unchanged), T003 |
| Значимые НФ-ограничения | T001 (synchronous, no LikeC4 services on the write path) |
| Edge cases | T001 (write-side cases), T002 (validation and read cases) |
| SC-001, SC-002, SC-003, SC-004 | T002 |
| SC-005, SC-006 | T001 |
| SC-007 | T003 |
| Scope «Документация» | T003 |
| FOR-PLAN backlog | empty |
