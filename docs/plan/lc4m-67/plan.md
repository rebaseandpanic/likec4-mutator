# Plan: Addressed edits of existing imports

**Date** 2026-12-14 · **Requirements source**: `docs/plan/lc4m-67/spec.md` · **Task**: lc4m-67 (batch lc4m-15.72, lc4m-15.73)

## Summary

The spec (US-1…US-5, INV-1…INV-7, D1…D9, SC-001…SC-013, FOR-PLAN F-1…F-3) adds two import writes:
- `addImport({ project, name, file?, into })` appends a root to the declaration an occurrence address selects, in its braced or bare form (US-1);
- `updateImport(selector, { project?, name? })` replaces the provider, the root, or both, of one occurrence, in place or by splitting it into a new declaration after the original (US-2, US-3), with the check order, no-op and atomicity of US-4;
- both work the same in the SDK, `apply` and the standalone CLI, and are documented in README, guides, CHANGELOG and the coverage matrix (US-5).

The approach stays in the import write path of `LikeC4Mutator` (`src/mutator/mutator.ts`):
1. shared shape checks (`src/mutator/import-ops.ts`) called by the SDK and by `validateMutation`, so the three surfaces refuse on the same fields (INV-6);
2. selection from the current reads (`listImports`, `matchesSourceAddress`, a `selectImportOccurrence` extracted from `removeImport`) and the released membership checks of `addImport` (INV-2);
3. minimal text edits of one declaration (`appendImportEdits`, `updateImportEdits`, `splitPlacementEdit`);
4. `applyEditGroups` with a verification of the selected interpretation: the append adds INV-3a to the released comparison through `verify`; the replacement replaces the released comparison in the selected interpretation by INV-3b and D9 through a new optional `selectedComparison` member of `ProjectEditVerification` (F-1). One module, `src/mutator/import-references.ts`, defines the three policies.

## Technical context

- One repository: `likec4-mutator` (TypeScript library and CLI), base 0.24.0 (5f1a099).
- LikeC4 / `@likec4/language-server` 1.60.0; Langium. No new dependency.
- Tests: Vitest through Progon on the test VMs; mutation testing with StrykerJS; commands from the `## Тестирование` section of `AGENTS.md`.
- `npm run build`; `npm run lint` runs tsc over the sources and `tests/types` and checks `docs/likec4-coverage.md` against the grammar (`scripts/grammar-rules.ts`).
- No release in scope: CHANGELOG entries go under `[Unreleased]`.
- No multi-repo contracts; the work is one stream.

**Code anchors the plan reuses:**

| Area | File · symbol | Use |
| --- | --- | --- |
| Import edits | `src/mutator/import-ops.ts` · `addImportEdits` (braced branch), `removeImportEdits`, `separators`, `AddImportOptions`, `RemoveImportSelector` | Braced append text (SC-002), item removal of the split, the lexed `,` / `}` / `;` tokens. |
| Import reads | `src/query/import-index.ts` · `readImportDeclarations`, `ImportDeclaration`, `ImportItem`, `importBindings` | Selection, the occurrence after a write, `importedFrom`. |
| Addresses | `src/workspace/source-address.ts` · `SourceAddress`, `matchesSourceAddress`; `src/mutations-file.ts` · `occurrenceSelector` | Selection by address; the address shape rules moved to `checkSourceAddressShape`. |
| Write path | `src/mutator/mutator.ts` · `addImport`, `removeImport` (its `verify` pattern), `applyEditGroups`, `rejectUnstableProjectReferences`, `ProjectEditVerification`, `refusedOn`, `requireEditable`, `carryLocations`, `copiedFileRanges`, `authoredRelationshipIndex`, `verifyRetainedRelationshipExtension` (receiver comparator) | Staging, syntax refusal on the call's field, the selected interpretation's before/after generations. |
| References | `src/query/reference-snapshot.ts` · `changedContributionReference` (pairing key), `sameReferenceLocation`, `projectReferenceError` (`write-checks.ts`); `src/query/reference-catalogue.ts` · `CatalogueEntry.importBinding`, `declaration` | INV-3a / INV-3b: target key, binding occurrence, declaration. `bindingOf` already binds references through view scopes (`extends` included) and deployment instances. |
| `extend` blocks | `src/query/relation-extends.ts` · `AuthoredRelationshipIndex.extensionsInFile`, `nativeApplicability`, `relationshipSite`, `authoredRelationshipLocation` | D9 receivers before and after. |
| Local names | `src/query/workspace-index.ts` · `DocumentReferenceResolver`, `EndpointResolver` (document scope), `WorkspaceIndex.roots` | The visible local name of Terms. |
| Text | `src/parser/grammar.ts` · `commentRanges`, `isSingleImport`; `src/mutator/text-edit.ts` · `lineEndingOf`, `withLineEnding` | Split placement; the file's line ending. |
| Transport | `src/mutations-file.ts` · `Mutation`, `MUTATION_FIELDS`, `validateMutation`, `formChecks`, `mutationFieldPath`; `src/operations/run-operation.ts` · `runOperation`; `src/cli/operation-commands.ts` (`--provider` rename); `src/cli/encoding.ts` · `normalizeWriteFileSelectors`, `rejectionText`; `src/cli/read-commands.ts` · `EVERY_METHOD_CLASSIFIED` | New op, new field, flags and field rendering. |

**LikeC4 1.60.0 facts used by the plan** (`node_modules/@likec4/language-server/dist/generated/grammar.mjs`):
- `ImportsFromPoject: 'import' ( '{' imports=Imported '}' | imports=Imported ) 'from' project=… ';'?` and `Imported: imported=[…] (',' imported=[…])* ';'?`: the name-list terminator lies before `}` (braced) or before `from` (bare); the provider terminator follows the provider. `from` therefore separates the two `;` tokens of a bare declaration.

## Invariant gate

- [x] DEV_GUIDELINES and TEST_GUIDELINES are read; there is no TypeScript stack guideline.
- [x] Business errors → 422: not applicable (library and CLI, no HTTP). Refusals are `InvalidWriteError` with a field, as released.
- [x] Env without silent fallbacks: not applicable.
- [x] DB + external call → outbox: not applicable.
- [x] API changes → documentation: each SDK method ships its JSDoc in its commit (T003, T005); guides, README, CHANGELOG and matrix ship in T006 of the same group, by the same executor.
- [x] Metrics, logs, secrets: not applicable.

## Public contract (decided here; the executor does not choose)

**Types** (`src/mutator/import-ops.ts`, exported from `src/index.ts`): `AddImportOptions.into?: SourceAddress` (T003); `UpdateImportSelector = RemoveImportSelector`; `ImportPatch { project?: string; name?: string }` (T001).

**SDK** (`LikeC4Mutator`): `addImport(options)` with `into` (T003); `updateImport(selector: UpdateImportSelector, patch: ImportPatch): { changedFiles: string[] }` (T005).

**`apply`**: `addImport.into` (`json`); op `updateImport` with `project` / `name` / `file` (`str`), `address` (`json`), `patch` (`json`, required). **CLI**: `add-import --into <json>`; `update-import` with `--address <json>` or `--provider` / `--name` / `--file`, and `--patch <json>`.

**Refusal fields and order** — one definition, T001 (shape) and T003 / T005 (model):

| Call | Shape phase | Model phase |
| --- | --- | --- |
| `addImport` with `into` | `project` (string) → `name` (string) → `into`, `into.<key>` (icon: `into.kind`) → `file` (type, or another file than `into.file`) → `form` (given at all) | no bound project `into` → no match `into` → read-only `into` → provider match `project` → membership `project` / `name` → recovery and syntax `into` → INV-3a `into` (new item's resolution `name`, as released) |
| `updateImport` | selector: `address` / `address.<key>` (kind `address.kind`), or `project`, `name`, `file`; address with field selectors `address` → patch: `patch`, `patch.<key>` | no bound project `address` / `name` → no match or several `address` / `name` → read-only `address` / `file` → no-op returns → membership `patch.project` / `patch.name` → recovery and syntax `address` / `name` → occurrence resolution, INV-3b `patch.name` if the name changes else `patch.project` → D9 `patch.project` |

## Key design decisions

| Decision | Why | Rejected |
| --- | --- | --- |
| **Shared shape checks** (T001): `checkSourceAddressShape`, `checkAddImportIntoShape`, `checkImportSelectorShape`, `checkImportPatchShape` in `import-ops.ts`, throwing `InvalidWriteError`; the SDK calls them first, `validateMutation` through `formChecks`; `occurrenceSelector`'s address branch calls `checkSourceAddressShape` with the same fields and details. | One definition of every shape field gives INV-6 and US-4 by construction, including `into.kind` / `address.kind` in the SDK. | Separate SDK and transport shape code (the fields drift). |
| The `file`/`into.file` comparison reads the host separator (`sep` of `node:path`) as `/` on both sides in the shape check; the transports then canonicalize `into.file` and `address.file` (`normalizeWriteFileSelectors`). | US-4 puts the comparison before the model and before `form`; the CLI and `apply` decode, validate, then normalize (SC-009). | Comparing after normalization only (breaks the shape order of SC-003). |
| **INV-3a** for the append (T002, T003) runs in `applyEditGroups`'s `verify` of the selected interpretation; the released comparison still runs after it. A reference counts as resolved before the write when LikeC4's linker binds it (`nativelyLinked`): with a target, ambiguous in the catalogue, or starting with a root declared twice, which LikeC4's `MapScope` binds to one of them while the released `rootReference` reports it unresolved (D8); the released reads keep `rootReference`. | The released comparison accepts every append INV-3a accepts (it only adds protection, F-2); `verify` already sees the after generation and the closure the before one (pattern of `removeImport`). | A replacement of the released comparison for the append. |
| **INV-3b and D9** for the replacement (T002, T005) run in a new optional member `ProjectEditVerification.selectedComparison`, which `rejectUnstableProjectReferences` calls in place of `changedContributionReference` for the selected project only, inside the same deferred-refusal `try`. | The released comparison refuses a bound reference's provider change, which US-3 produces by design (F-1); every other write and interpretation keeps it (INV-5). The `verification` object already reaches `rejectUnstableProjectReferences` without changing `applyEditGroups`' signature. | An eighth positional parameter of `applyEditGroups`; switching the released comparison off by a flag. |
| **Binding and relative path** (T002): a reference is bound when its catalogue `importBinding` equals the selected occurrence's location; its expected target after a provider change is `retargetedKey(key, '@p.root', '@q.root')` of the old snapshot key, and its binding must equal the replaced occurrence's location. | `bindingOf` (`reference-catalogue.ts`) already resolves the binding through view scopes, `extends` and deployment instances (Terms); the key keeps the deployment instance and the full relative path, so a shortened spelling moving branch fails the key. | Re-resolving written spellings under the new provider. |
| **Replaced occurrence after the write** (T005): the one item with the resulting name in the prospective file's `readImportDeclarations`. | INV-2 makes the name unique in the file; the split's new item lies in inserted text, which no carry maps. | Offset arithmetic over the edits. |
| **D9** (T002): for each relationship `extend` block whose resolved endpoints are equal before and after, the effective receivers before and after are the same set, paired by `relationshipSite` with the carry. Effective receivers (`AuthoredRelationshipIndex.effectiveReceivers`): those of `nativeApplicability` when the block's contribution, counting only tags the interpretation declares, is not empty; none otherwise. | `nativeApplicability` is LikeC4's builder applicability (`relation-extends.ts`, F-3) but counts any tag name as a contribution, while LikeC4 applies only resolved tags and skips a block with an empty contribution: a block with only `#missing` must not report a loss. Blocks whose own endpoints follow the replaced occurrence are not unchanged. | Matching extends by fingerprint text; `nativeApplicability` as is (false losses). |
| **Membership order** (T005): writable provider and loaded project, then the resulting root, then name collisions, then the local name; a name-only change keeps the current provider and fails on `patch.name` when it does not resolve. | US-2 / US-3 name each check's field; one fixed order is testable. | — |
| **Phase order** (T003, T005, ОСТ-2-5): membership → syntax → references on every surface. Pre-write membership runs before the edit; `applyEditGroups` parses the staged file before any verification (syntax on `into` / the selector field); post-write membership (the new item or the replaced occurrence resolves) runs in `verify`, called for the selected interpretation before the `try` of `rejectUnstableProjectReferences`; both writes pass a `ProjectEditVerification` with `complete`, so every reference refusal of every interpretation is deferred past that `verify`. | US-4 orders the phases; the released `applyEditGroups` already parses before verifying, and the `complete` member already defers in-`try` refusals (lc4m-59). | A separate syntax pass before membership; a reference refusal of an earlier interpretation preceding the post-write membership check. |
| **No-op** (T005) returns after selection and the read-only check, before membership and without an edit. | "The selector is still validated" (US-4), and a read-only file is a selection failure. | Returning before the read-only check. |
| **Split placement** (T004): `splitPlacementEdit` with `commentRanges` from the declaration's CST end, three cases of US-3; line breaks written as `\n` and converted by `applyEditGroups` (`lineEndingOf`: the first line break's, `\n` without one). | Exactly US-3's rule and examples; the line-ending rule of US-3 is the released `lineEndingOf`. | A hand-written comment scanner. |
| **D10** (T004, T005, T006), defaults accepted by the lead: (a) a comment that ends on the original declaration's line before another construct stays before that construct — only the whitespace run directly after the declaration's end is replaced (T004 `splitPlacementEdit` case 2); (b) a rewritten provider clause is written `'<escapeString(project)>'`, as `addImport` writes it, whatever quote the original used (T004 `importDeclarationText`); (c) `apply` prints `  updateImport: updated an import in '<file>'` for a change and no line for a no-op, the standalone CLI text then falls back to `updateImport: done` (T005 `run-operation.ts`); T006 documents (a)–(c). | US-3 names whitespace and a construct, not a comment between them; one provider rendering, checked by `isSingleImport`; the spec does not fix the output line and this follows `removeImport`. | Moving such a comment onto the original declaration's line; keeping the original quote character; always the generic fallback line. |
| `AddImportOptions.into` is a plain optional field (no type-level exclusion of `form`). | The runtime refusal on `form` is required for every caller anyway; the operation table is tied to the interface (`KindsFor`). | A union type with `never`. |
| SDK method and its `apply` / CLI op in one commit (T003, T005). | `EVERY_METHOD_CLASSIFIED` fails `tsc` for an unclassified public method; `MUTATION_FIELDS` is tied to the interfaces at compile time. | SDK first, transport later. |
| Допущение: phases — US-1 … US-4 → P1; guides and matrix → polish. | The spec gives no priority. | — |
| No `[TEST]` tasks: Stage 4 designs the tests; each task's gate names the classes. Static contracts (`tests/types/project-address-contract.ts`) are part of the `npm run lint` gate of T003 and T005. | A `[TEST]` task without matrix rows is a check violation. | Plan-owned test tasks. |

## Complexity Tracking

| Addition | Why | Without it |
| --- | --- | --- |
| `src/mutator/import-references.ts` | One definition of INV-3a, INV-3b and D9, used by two writes. | Policies inlined in two methods of a 10 000-line file, with diverging pairing. |
| `ProjectEditVerification.selectedComparison` | The replacement must not run the released comparison in the selected interpretation (F-1). | No provider change of a bound occurrence could pass. |
| `selectImportOccurrence` (extracted) | `removeImport` and `updateImport` select identically (US-4). | Two copies of the selection. |

No new dependency.

## Phases

### Phase Foundational (BLOCKING) — inputs and reference policies

### T001 · Import write input types and shared shape checks
- Paths: `src/mutator/import-ops.ts` (`UpdateImportSelector`, `ImportPatch`, `checkSourceAddressShape`, `checkAddImportIntoShape`, `checkImportSelectorShape`, `checkImportPatchShape`), `src/mutations-file.ts` (`occurrenceSelector` address branch), `src/index.ts`.
- Requirements: US-4 (shape phase), US-5, INV-5, INV-6, SC-003, SC-008, SC-009, SC-011, ОСТ-2-3.
- Gate (class), reachable at this step: build and lint green; the released address-shape fields and details of `removeImport` / `removeLibraryIcon` in `apply` and the CLI unchanged. The new checks are tested through their product calls in T003 (`into`) and T005 (selector, patch).

### T002 · Import reference policies and the selected-interpretation comparison hook
- Paths: `src/mutator/import-references.ts` (new: `nativelyLinked`, `appendReferenceViolation`, `replacementReferenceViolation`, `retargetedKey`, `extendApplicabilityViolation`), `src/mutator/mutator.ts` (`ProjectEditVerification.selectedComparison`, `rejectUnstableProjectReferences`), `src/query/relation-extends.ts` (`effectiveReceivers`), `src/query/workspace-index.ts` (`hasDuplicateRoot`).
- Requirements: US-1, US-2, US-3, D4, D5, D7, D8, D9, INV-3a, INV-3b, INV-5, F-1, F-2, F-3, SC-001, SC-004, SC-006, SC-007, ОСТ-2-1, ОСТ-2-4.
- Gate (class), reachable at this step: build and lint green; every released test unchanged (no released write sets the hook; `nativeApplicability` and `rootReference` unchanged). The policies are tested through their product calls in T003 (INV-3a, D8) and T005 (INV-3b, D9).

### Phase US-1 — addressed append

### T003 · addImport with into in the SDK, apply and the CLI
- Paths: `src/mutator/import-ops.ts` (`into`, `appendToBracedList`, `appendImportEdits`), `src/mutator/mutator.ts` (`addImport` `into` branch), `src/mutations-file.ts`, `src/cli/encoding.ts`, `tests/types/project-address-contract.ts`.
- Requirements: US-1, US-4, US-5, D1, D2, D8, INV-1, INV-2, INV-3a, INV-4, INV-5, INV-6, INV-7, SC-001, SC-002, SC-003, SC-009, SC-010, SC-011, ОСТ-2-3, ОСТ-2-4, ОСТ-2-5.
- Gate (class): bare and braced appends in every terminator and comment layout, LF and CRLF, with exact text and read-back; INV-3a acceptance (activation, local shadowing) and refusals (view of the new root, inherited `extends` scope with the change of occurrence proved) on `into`, physical targets through the native linker; a duplicated root LikeC4 binds treated as resolved (D8); the shape checks of T001 for `into`; phase order with combined membership + syntax and syntax + reference defects, source unchanged; every US-1 conflict and read-only / syntax refusal on its field; parity in `apply` and `add-import --into`; batch atomicity on `mutations[1].into`; calls without `into` unchanged.

### Phase US-2 / US-3 / US-4 — replacement

### T004 · Replacement text edits: name token, provider clause and split placement
- Paths: `src/mutator/import-ops.ts` (`removeImportEdits` field parameter, `importDeclarationText`, `updateImportEdits`, `splitPlacementEdit`).
- Requirements: US-2, US-3, D6, INV-1, INV-7, SC-004, SC-005, SC-011, ОСТ-2-2.
- Gate (class), reachable at this step: build and lint green; released `removeImport` / `addImport` tests unchanged. The exact replacement texts are tested through the product call in T005.

### T005 · updateImport in the SDK, apply and the CLI
- Paths: `src/mutator/mutator.ts` (`selectImportOccurrence`, `updateImport`), `src/query/workspace-index.ts` (`hasRoot`, `localName`), `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/operation-commands.ts`, `src/cli/encoding.ts`, `tests/types/project-address-contract.ts`.
- Requirements: US-2, US-3, US-4, US-5, D3, D4, D5, D6, D7, D9, INV-1 … INV-7, SC-003 … SC-012, ОСТ-2-1, ОСТ-2-2, ОСТ-2-3, ОСТ-2-5.
- Gate (class): the shape checks of T001 for the selector and the patch; every patch class in both forms and lengths with T004's exact texts, the three placement cases including the mixed tail of short and continuing comments, LF and CRLF; membership and collision refusals on `patch.project` / `patch.name`, a writable provider with an invalid name apart from both fields defective; phase order with combined membership + syntax and syntax + reference defects, source unchanged; INV-3b for every binding route (file, view, inherited view, deployment instance, global, nested step) and every refusal class; D9 loss and gain, and an accepted replacement with a block holding only an undeclared tag; the `extend` block's project and location with `patch.project` on all three surfaces; empty / identical / malformed patches; selection and read-only refusals as `removeImport`; parity in `apply` and `update-import`; batch atomicity on `mutations[1].address`; address revision rules; `listImports` / `importedFrom` after a replacement; released writes unchanged.

### Phase Polish — documentation

### T006 · Import edit guides, README, coverage matrix rows and CHANGELOG
- Paths: `README.md`, `docs/README.md`, `docs/guides/model.md`, `docs/guides/library.md`, `docs/guides/batch-mutations.md`, `docs/guides/cli.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`.
- Requirements: US-5, SC-013.
- Gate (class): every input, field and refusal of US-1 … US-5 documented on the three surfaces; the three matrix rows report Add and Update with limits; `[Unreleased]` entries with lc4m-15.72 and lc4m-15.73; `npm run lint` green.

## Streams and groups

| Stream | Repository | Group | Tasks in order | Group rationale |
| --- | --- | --- | --- | --- |
| likec4-mutator | likec4-mutator | G-import-contract | T001, T002 | Foundation of both writes: one definition of the input shapes and of the reference policies with the hook. G-import-writes depends on it only. |
| likec4-mutator | likec4-mutator | G-import-writes | T003, T004, T005, T006 | One mechanism: edits of one addressed import declaration through the three surfaces — append, replacement edits, `updateImport` — then their guides by the same executor. |

## Dependencies and build order

- One stream; the groups run in the order above.
- G-import-contract: T001 and T002 have no edge between them.
- G-import-writes: T003 waits for T001 and T002; T004 has no edge (it uses nothing T003 adds; it follows T003 in `import-ops.ts` only by the stream order below); T005 waits for T001, T002, T003 and T004; T006 waits for T003 and T005.
- Shared files are edited in stream order, never in parallel:
  - `import-ops.ts`: T001, T003, T004;
  - `mutator.ts`: T002, T003, T005; `query/workspace-index.ts`: T002, T005;
  - `mutations-file.ts`: T001, T003, T005; `cli/encoding.ts`: T003, T005;
  - `tests/types/project-address-contract.ts`: T003, T005.

## Delivery strategy

- MVP: G-import-contract plus T003. STOP & VALIDATE after T003 with the narrow unit run of the append tests through Progon.
- Then T004 and T005; STOP & VALIDATE after T005 with the narrow runs of the replacement tests.
- T006, then the final check of the whole batch: full unit run and `npm run lint`, then mutation on the whole diff — commands from the project's `## Тестирование` section.

## Risks and rollback

- `importBinding` is the binding oracle of INV-3a and INV-3b; a route it does not bind (a scope it misses) would let a capture pass — the gates cover every route of SC-006 against LikeC4's linked targets (`linkedReferences` of `tests/helpers/likec4-model.ts`).
- `effectiveReceivers` approximates LikeC4's builder for D9 (applicability and effective contribution); the SC-007 gate compares with LikeC4's logical model (`nativeLogicalProjects`).
- The split edit composes a removal and an insertion near the declaration's end; the gates cover each US-3 layout with exact text and native validation of the result.
- Rollback: one commit per task on the feature branch; revert the affected group. Released writes change only by extraction (`selectImportOccurrence`, `appendToBracedList`, `checkSourceAddressShape`, the `removeImportEdits` field parameter), covered by the released tests.

## Known residuals

The spec's residuals are carried to plan critique round 1 (носитель: критика плана) and are absorbed by these tasks:
- ОСТ-2-1 · MAJOR · `extend` contributions on a provider change (D9, US-3, SC-007) → T002 (`extendApplicabilityViolation`), T005 (step 7c).
- ОСТ-2-2 · MAJOR · placement of the split declaration (US-3, SC-005) → T004 (`splitPlacementEdit`), T005.
- ОСТ-2-3 · MAJOR · refusal fields and their order on the three surfaces (US-4, SC-003, SC-008, SC-009) → T001 (shape), T003, T005 (model), the refusal table above.
- ОСТ-2-4 · MAJOR · the append keeps the import occurrence of resolved references (D8, INV-3a, SC-001) → T002 (`appendReferenceViolation`), T003.
- ОСТ-2-5 · MAJOR · syntax check of the whole edited file and its order (US-1, US-3, US-4, SC-005) → T003, T005 (`refusedOn` on `into` / the selector field after membership).

Plan stage closed by the owner's limit of 1 critique round; the round 1 edits below were not re-critiqued.

- ОСТ-3-1 · MAJOR · лимит владельца · этап 3, круг 1 · D9 compares the effective receivers of `extend` blocks (declared tags only, empty contribution has no receivers) — T002, T005, правка последнего круга без критики → носитель: критика тест-плана
- ОСТ-3-2 · MAJOR · лимит владельца · этап 3, круг 1 · `extend` refusal location reaches `apply` and the CLI through the shared error detail — T005, правка последнего круга без критики → носитель: критика тест-плана
- ОСТ-3-3 · MAJOR · лимит владельца · этап 3, круг 1 · mixed comment tail placement (spec Changelog 2026-12-14, US-3, SC-005), Ремонт вверх without targeted re-critique — T004, T005, правка последнего круга без критики → носитель: критика тест-плана
- ОСТ-3-4 · MAJOR · лимит владельца · этап 3, круг 1 · provider writability checked with a fixed valid name, invalid `patch.name` reported on `patch.name` — T005, правка последнего круга без критики → носитель: критика тест-плана
- ОСТ-3-5 · MAJOR · лимит владельца · этап 3, круг 1 · native-linker equivalence for duplicated roots in the new writes' reference policies — T002, T003, правка последнего круга без критики → носитель: критика тест-плана
- ОСТ-3-6 · MAJOR · лимит владельца · этап 3, круг 1 · phase order membership → syntax → references through the deferred verification — T003, T005, правка последнего круга без критики → носитель: критика тест-плана
- ОСТ-3-7 · MAJOR · лимит владельца · этап 3, круг 1 · task gates reachable by their own task; contract checks moved to the product-call tasks; T004→T003 edge removed — T001, T002, T004, правка последнего круга без критики → носитель: критика тест-плана

## Spec traceability

| Spec id | Tasks |
| --- | --- |
| US-1 | T002, T003, T006 |
| US-2, US-3 | T002, T004, T005, T006 |
| US-4 | T001, T003, T005 |
| US-5 | T001, T003, T005, T006 |
| D1, D2, D8 | T003 (D8 policy: T002) |
| D3, D6 | T004, T005 |
| D4, D5, D7, D9 | T002, T005 |
| INV-1, INV-7 | T003, T004, T005 |
| INV-2 | T003, T005 |
| INV-3a | T002, T003 |
| INV-3b | T002, T005 |
| INV-4 | T003, T005 |
| INV-5 | T001, T002, T003, T004, T005 |
| INV-6 | T001, T003, T005 |
| F-1, F-3 | T002, T005 |
| F-2 | T002, T003 |
| Integration points and contracts | T001, T003, T005 |
| Edge cases | T003 (append), T004, T005 (replacement) |
| SC-001, SC-002 | T003 (SC-001 policy: T002) |
| SC-003 | T001, T003, T005 |
| SC-004, SC-005 | T004, T005 |
| SC-006, SC-007 | T002, T005 |
| SC-008 | T001, T005 |
| SC-009 | T001, T003, T005 |
| SC-010 | T003, T005 |
| SC-011 | T001 … T005 (released tests), final check |
| SC-012 | T005 |
| SC-013 | T006 |
| ОСТ-2-1 … ОСТ-2-5 | see Known residuals |
