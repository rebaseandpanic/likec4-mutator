# Plan: View styling and the `global` block

**Date** 2026-10-27 · **Requirements source**: `docs/plan/lc4m-15.32.1/spec.md` (READY-FOR-PLANNING, owner's round limit) · **Task**: lc4m-15.32.1

## Summary

**Requirements by id.**
- Structured reads:
  - view rules of every kind, with paths (US-1, US-2);
  - the view properties `order`, `routing` and `variant`, and the routing of `autoLayout` (US-3);
  - `views` blocks with their folders and shared styles (US-4);
  - the `global` block (US-5).
- Writes:
  - every rule kind in views and groups: add, replace, update, remove, move (US-6);
  - view properties (US-7);
  - folders and shared styles of `views` blocks (US-8);
  - global definitions: add, update, rename, remove (US-9).
- References inside `global { }` follow the per-operation outcomes of the US-10 table (US-10, D184, D194).
- Every new write is an `apply` operation and a generated CLI command, and every new read has a read command (US-11).
- Rejections before writing follow FR-002. Every rule write is proven against LikeC4's computed view (FR-001). Multi-file writes are atomic (FR-003).

**Technical approach.** The existing view stack is extended rather than forked.
- **Indexes.**
  - `ViewIndex` (`src/query/view-index.ts`) indexes group members as a rule tree with paths. It also indexes the `views` blocks and the nodes of the view properties.
  - A new `GlobalsIndex` holds the global definitions by namespace.
  - The reference catalogue lists references to globals (D183). In one switch it then models every reference class inside `global { }`: removing `Globals` from the unmodelled boundary (D184).
- **Reads.** The rule reader of `src/query/view-query.ts` reports every kind with fields and paths. Two new public reads cover blocks and globals.
- **Writes.**
  - Rules are given as a discriminated `ViewRuleSpec` (D177). Each spec is checked against one container kind table (FR-002), generated as text, and inserted with the existing `BodyInsertions` / `writeViewEdits` path.
  - Patches follow D187. Moves reuse the boundary-path technique of step moves (D178, lc4m-15.29 D37).
  - Folder changes move the view declaration's text within its file (D180).
  - Global writes live in a new `src/mutator/global-ops.ts` and use a `global` keyword in `block-placement.ts`.
- **Wiring and proof.**
  - Each new public write method lands with its `apply` operation, generated command and README section in the same commit. The compile-time method classification of `src/cli/read-commands.ts` forces this.
  - The test oracle is extended first, with computed node styles, groups, ranks, variant, routing, order, title path and parsed globals. The kind-only comparison of the former opaque rules is replaced in the same commit that publishes their fields.

## Technical context

- One repository: `likec4-mutator`, a public npm library and CLI. TypeScript ESM, `tsdown`, vitest. Runtime deps are `@likec4/language-server` and `@likec4/core` 1.60.0 (unlinked `LangiumParser`) and `commander` 15. **No new dependency.**
- **Facts verified in code for this plan:**
  - `RULE_KINDS` (`view-index.ts:135`) reports groups as one entry, and group members are not indexed. `ViewsBlockNode.styles` (`:28`) is not read.
  - `buildViewRules` (`view-query.ts:107`) fills only `items` and `autoLayout`.
  - `ruleAt` (`view-address.ts:73`) handles top-level `{ index, text? }` only.
  - `ViewRuleText` / `checkViewRule` (`write-checks.ts:427`, `:524`) handle `include` / `exclude` only. `checkStyle` (`:367`) and `checkParsedStyleValue` (`:330`) hold the element style checks.
  - `parseViewRule` (`grammar.ts:196`) and `parseAutoLayout` (`:356`, which has no `routing` field) are probe parsers. Both use the `tokensWithin` escape guard.
  - `BlockKeyword` (`block-placement.ts:17`) has no `global`. `blockInsertEdit` writes `keyword {` with no folder.
  - `BodyInsertions.forViewBody` (`body-layout.ts:123`) knows view bodies only. Group bodies have props before `groupRules` (grammar `ViewRuleGroup`).
  - `buildMergeStyleEdits` (`style-ops.ts:33`) does per-field style merges. The step-move helpers in `step-ops.ts` are `statementText`, `indentedText`, `removeStatementEdit` and `isOwnBoundary`. The moved-text helpers in `rename-ops.ts` are `declarationText` and `indented`.
- **Reference policy today:**
  - `UNMODELLED_TYPES` includes `Globals` (`reference-catalogue.ts:153`). References inside get the role `global-or-import`, and their targets come from `resolveGlobalReference` (`:323-326`).
  - The unmodelled inventory ignores `GlobalStyleId`, `GlobalPredicateGroup` and `GlobalDynamicPredicateGroup` (`unmodelled.ts:89`).
  - `kind-places.ts` skips everything under an unmodelled place (`:159`, `:183`).
  - In `cascade-ops.ts`, `RULE_LISTS` (`:61`) and `contentCount` (`:249`) ignore global predicate references.
  - In `mutator.ts`: `CASCADED_ROLES` (`:4694`); `settleRemoval` (`:3898`); `rejectCapturedName` (`:4075`), the new-name guard against names written in global blocks; `removeDeploymentExtend` (`:3382`), which lists only deployment-view references through `viewMessage`.
- **`apply` and the CLI:**
  - In `src/mutations-file.ts`: `MUTATION_FIELDS` (`:1058`) and `KindsFor` (`:1007`). `KindsFor` has no kind for `number | null`. `requireRule` (`:875`) accepts include and exclude only.
  - `run-operation.ts` ends in an exhaustive `assertNever`.
  - `read-commands.ts:290` (`EVERY_METHOD_CLASSIFIED`) fails to compile when a public method is not an operation, a read entry or listed in `NOT_READ`.
- **Oracle** (`tests/helpers/likec4-model.ts`):
  - `computedViews` (`:932`) gives node ids, edges, steps and `autoLayout` only.
  - `parsedViews` (`:833`) has `prepended`.
  - `OPAQUE_RULE_SHAPES` / `expectSameRules` (`:2284`, `:2294`) compare the opaque kinds by kind only.
  - `tests/types/view-contract.ts` holds the assignability contract.
- **LikeC4 1.60.0 facts read from `node_modules`:**
  - `parseViewOrder`: dropped when the text has `order -`, or when the value is not a non-negative safe integer. It reads the first `order` property (`props.find`).
  - `parseViewRouting`: the first `routing` property, else the routing of the last `autoLayout`.
  - `variant`: the first property.
  - `parseViewRuleGroup`: gives `{ title, groupRules, color?, border?, opacity? }`.
  - `parseViewRuleRank`: `rank ?? 'same'`.
  - `parseViewRuleStyle`: gives `{ targets, style, notation? }`.
  - `viewRuleRankChecks` (`validation/view-checks.mjs`): for a written `same`, it compares the written parent chains of the `FqnRefExpr` targets (`areSame`).
  - `GlobalsParser`: definitions are kept per name. A repeat is logged and skipped. An empty group is not stored.
- **What the spike shows (output observed while planning):**
  - a deployment view with an `element.kind` style target disappears from the computed views without an error;
  - `global predicate` to an empty group is ignored;
  - computed group nodes are `@grN` with `parent`;
  - `ranks`, `variant`, `routing` and `order` are present on computed views.
- **Contracts touched:**
  - public read types (additive);
  - `LikeC4Mutator`: new reads and writes, `addView` / `updateView` / `addViewRule` / `replaceViewRule` widened;
  - `apply` operations and fields;
  - generated CLI commands and read commands;
  - `RemovalReference` (additive);
  - behaviour of references inside `global { }` (INV-7 exceptions);
  - README, CHANGELOG, `docs/likec4-coverage.md`.

## Multi-repo and contracts

Not applicable: one repository, one stream. The internal contracts consumed across tasks are all built in Phase Foundational or in Write foundation (G3) before their consumers:
- the oracle extension;
- the rule tree and block index;
- `GlobalsIndex`;
- catalogue entries for global references;
- `ViewRuleSpec` with its generator;
- the container kind table and rule check;
- addresses and insertion anchors;
- the `global` placement;
- the `nullableNumber` field kind.

## Invariant check (gate before decomposition)

- [x] CLAUDE.md, CLAUDE_DEV_GUIDELINES.md and CLAUDE_TEST_GUIDELINES.md read. No stack guideline applies: this is TypeScript, with no .NET or Go.
- [x] Business errors → 422: n/a, this is a library. The equivalent is `InvalidWriteError(field, …)` / `ReferencedRemovalError`, and `apply` reports `mutations[i].<field>` with exit code 1 (INV-2).
- [x] Env without fallbacks: n/a. No environment variable is read or introduced.
- [x] Transactional outbox: n/a. There is no database and no external call; edits are in-memory text, applied atomically.
- [x] API change → documentation in the same commit: every task that adds or changes a public method, `apply` operation or command updates its JSDoc and its README section in that commit. T028 only consolidates cross-cutting sections.
- [x] Metrics: n/a. Logs: none added. Secrets: none. Fixtures and examples use neutral names only (public repository).
- [x] Test rules:
  - unit level only (vitest);
  - runs only through the guarded test wrapper (`safe-vitest.sh`, a local helper outside the repository), narrowed to the task's files;
  - the full suite only at the end of a wave, in three sequential parts (`tests/parser tests/query tests/integration tests/types tests/likec4-validate-oracle.test.ts`, then `tests/mutator`, then `tests/cli`);
  - never two runs at once, and `npm run lint` never in parallel with vitest;
  - no tests that read source text or compare README tables (testing guidelines part III);
  - no mutation testing in tasks: it runs once at stage 7.

## Key design decisions

| # | Decision | Why | Rejected |
|---|---|---|---|
| P1 | Each new public write method lands with its `apply` operation, in the same task: the `Mutation` member, its `MUTATION_FIELDS` entry, `validateMutation`, the dispatch and lines in `run-operation.ts`, its generated command, its README section, and cases in `tests/cli/cli-operation-commands.test.ts` (`CASES` and `REJECTIONS`). New fields of existing operations go in the task that adds them to the library. | `EVERY_METHOD_CLASSIFIED` (`read-commands.ts:290`) and `assertNever` make a public method without an operation fail to compile. Documentation stays in the same commit. | One `apply` group at the end (the spec's decomposition preview, item 7): it does not compile. |
| P2 | `ViewRuleAddress` becomes `{ index?, path?, text? }`. `index` alone is top level; `path` reaches any depth (`[i]`, `[i, j]`, …). When both are given they must name the same rule. Read rules report both `index` (position in the enclosing list) and `path`. | D178 keeps `{ index }` valid (INV-7) and follows the step-path technique. | A second, nested-only address type. |
| P3 | Rule input is `ViewRuleSpec`, a union discriminated by `kind`: `include` / `exclude` `{ expression }` (the existing `ViewRuleText`, still exported); `style` `{ targets, style?, notation? }`; `group` `{ title?, color?, border?, opacity?, rules? }`; `rank` `{ value?, targets }`; `includeAncestors` `{ value }`; `globalPredicate` / `globalStyle` `{ name }`. `ViewRulePatch` is per kind as D187 defines it, with field names equal to the spec's. | D177 and D187. One generator and one checker per kind. | Text-only rules; structured expressions (D23). |
| P4 | **Container kind table (KT)**, one constant in `src/mutator/rule-specs.ts`. It maps each container to its allowed kinds verbatim from FR-002: element, dynamic and deployment view, group, `views` block, predicate group, dynamic predicate group, style group. Every add, replace, move, block write, global write and the `apply` validator use it. `autoLayout` as an input of add / replace / update is rejected separately (US-6 "Kinds covered"). | The single statement of FR-002; no per-writer list. | Per-method kind checks. |
| P5 | **Scopes.** View rules resolve in the view's scope (`ViewReferenceResolver`, lc4m-15.29 D25). Shared styles of `views` blocks and everything inside `global { }` resolve in the global scope: element, then deployment node, then instance (`DeploymentResolver.resolveGlobalReference`, D184). Their targets are reported as `ViewReference<LinkedTarget>`. | This mirrors LikeC4's linker, and the catalogue already resolves those places this way (`reference-catalogue.ts:323`). | A separate resolver. |
| P6 | **Rank-same predicate (RS)**, defined once in `rule-specs.ts`. It applies only when `same` is written. The targets that are element references must have written parent chains that are equal link by link, compared by resolved target. This mirrors LikeC4's `areSame`. A rank without a value is not checked. | The spec edge case on `rank { a }`, and LikeC4's `viewRuleRankChecks`. | Comparing the FQN parents of the resolved targets (not what LikeC4 checks). |
| P7 | **Global resolution (GR)**, defined once in the `GlobalsIndex`. A `global predicate` written in an element view (top level or in a group) names a predicate group. One written in a dynamic view names a dynamic predicate group. `global style` (in views and blocks) names a global style or a style group. The reference resolves when a definition of that namespace and type with that name exists. Names are case-sensitive and project-wide. The predicate namespace holds predicate groups and dynamic predicate groups; the style namespace holds styles and style groups. | D185 and the spike: names are reused across namespaces; `Duplicate …` within one. | Name only. |
| P8 | **Non-empty definition (NE)**, defined once. A predicate group or dynamic predicate group has at least one predicate, a style group at least one `style` rule, and a global style at least one target. It is checked by: global adds, rule removal and replacement inside groups, and every cascade (`planCascade` reports emptied definitions, rejected in both modes). | INV-10 and D184: LikeC4 silently drops an empty group. | Allowing empty definitions. |
| P9 | **Content predicate (CP)**, defined once in `cascade-ops.ts`. The existing D77 content, plus a `global predicate` that resolves by GR to a group that is NE. It is used by every cascade. | D183. A view kept alive by a global predicate is not emptied. | Leaving `contentCount` unchanged (contradicts D183). |
| P10 | **Global writes** take `(type, name, …)` like `renameKind(type, name, newName)`. `GlobalType` is `predicateGroup`, `dynamicPredicateGroup`, `style` or `styleGroup`. Names must be one `Id` token (`isLikeC4Id`) and free in their namespace. Operations:<br>• `addGlobalPredicateGroup`, `addGlobalDynamicPredicateGroup`, `addGlobalStyle`, `addGlobalStyleGroup`;<br>• `updateGlobalStyle`;<br>• `addGlobalRule`, `updateGlobalRule`, `removeGlobalRule`;<br>• `renameGlobal`, `removeGlobal`. | D182; `apply` and CLI fields stay flat strings (`--type`, `--name`). | One `addGlobal` with a union of options (no flat field table); generic container addressing (rejected by the spec). |
| P11 | **Reads.** `listViewsBlocks(opts?: { file? }): ViewsBlockInfo[]` and `getGlobals(): GlobalsInfo` (four lists in LikeC4 document order; each definition has `declarationCount`). A block address is `{ file, index }`, the index counting the `views` blocks of that file. Shared styles are addressed `{ index, text? }`. | D179, D182; read-table forms `filter` and `none` exist already. | Reporting shared styles inside each view. |
| P12 | **Folder move (D180).** The view's declaration text, leading comments included, is cut and inserted with `declarationText` / `indented` (`rename-ops.ts`). The target is the first block of the file whose folder normalizes, as LikeC4 does, to the value (`null`, `''` or blank means none). Otherwise a new `views '<folder>' { … }` block goes at the end of the file through a folder-aware header in `blockInsertEdit`. The folder text is written with `escapeString`; a line break is rejected. | INV-5 (a moved view keeps its text). INV-8 holds because the move stays within the same document. | Per-view folder text; moves across files. |
| P13 | **Own properties (D181).**<br>• `order` is read as `{ value, inModel }`, where `inModel` is LikeC4's `parseViewOrder` predicate mirrored once.<br>• `order`, `routing` and `variant` are read from their first occurrence (LikeC4 `find`).<br>• Updates REPLACE every occurrence; `null` removes all of them. New ones are written after tags, before the first rule or step.<br>• `ViewAutoLayout` gains `routing`. | The INV-4 exception for `order`, and how LikeC4 reads the properties. | Effective values in reads. |
| P14 | **New field kind `nullableNumber`** (`KindsFor` accepts `number | null`). Encoded as `--order <n>` with `--unset-order`. | `updateView.order` is `number | null`, which has no compatible kind today (`mutations-file.ts:1007`). | `json` for one number. |
| P15 | **References to globals are catalogued** with role `global-reference` and target `{ global: { namespace, name } }`. `statementClass` is `rule`; the containers are the rule and the enclosing groups. `ReferenceCatalogue.toGlobal` is added. The snapshot keys them, and frames the inside of global definitions as `global:<type>:<name>#k` and blocks as `views#k`. `renameGlobal` treats the references it rewrites as edited on purpose, and its read-back proves they resolve to the renamed definition. | D183 and INV-8 by the existing snapshot mechanism. | Name matching by text at write time. |
| P16 | **Globals modelled (D184), in one switch.** `Globals` leaves `UNMODELLED_TYPES`, which serves the catalogue, the unmodelled inventory and the kind places.<br>• References inside take the view roles: `predicate-item`, `style-target`, `navigate-to`. Kind places get `…:predicate` / `…:style-target`, with `GlobalStyle` added to `RULE_ROLES` and `EXPRESSION_CONTEXTS`.<br>• Containers end with the global definition, for NE.<br>• `global-or-import` remains for imports only.<br>• `RemovalReference` gains optional `global: { type, name }` and `viewsBlock: { file, index }` (the container in reports, US-9).<br>• No operation gains a mode (D194). | One boundary decides every consumer, so the US-10 rows follow from the existing policies. | Modelling class by class (several inconsistent intermediate states). |
| P17 | **Oracle.** New comparison helpers and mappings land in Foundational. The kind-only comparison of the former opaque kinds (`OPAQUE_RULE_SHAPES`) is replaced by field comparison in T007, the commit that publishes the fields. Every INV-4 exception is a labelled branch. | Each commit stays green, and no weak comparison survives T007. | Switching the oracle before the library reports the fields (red commits). |
| P18 | **Text form of generated rules.** One construct per line, indented one level, through `BodyInsertions`:<br>• `style <targets> {` with one field per line, then `notation '…'`;<br>• `group ['title'] {` with props first, then rules;<br>• `rank [value] { <targets> }`;<br>• `includeAncestors true|false`;<br>• `global predicate|style <name>`.<br>Strings are single-line (D191). | INV-5, and the grammar's order (group props before rules). | Single-line blocks. |
| P19 | **Moves (D178).** `moveViewRule(id, from: ViewRuleAddress, to: number[])` takes a boundary path in the pre-move state, as `moveViewStep` does: `[i]` is before top-level rule `i`, `[n]` is the end, `[i, j]` / `[i, n]` are inside the group at `i`. Moving to its own boundary is a no-op (`isOwnBoundary`). A move into itself or a descendant is rejected. The destination container must allow the kind (KT). | Same technique as lc4m-15.29 D37. | Group-specific operations. |
| P20 | Release 0.13.0. The globals reference change and the other INV-7 exceptions are listed under Changed (D192). | Minor version before 1.0. | Patch release. |

## Complexity Tracking

| Introduced complexity | Why it is needed | Without it |
|---|---|---|
| Rule tree with paths, and block entries in `ViewIndex` | Nested group rules must be addressed, cascaded and compared (D178, US-2, US-4). | Every reader and writer would re-walk groups, and addresses would drift. |
| `GlobalsIndex` (`src/query/globals-index.ts`) | Namespaces, duplicates, definition rules with paths, and GR / NE need one structure (US-5, US-9). | Repeated scans of every document, and two definitions of GR. |
| Container kind table and `ViewRuleSpec` generator (`src/mutator/rule-specs.ts`) | Eight containers × eight kinds of FR-002, in one place. | Per-writer lists drifting from FR-002. |
| `nullableNumber` field kind | `order` in the CLI (P14). | `--order` as JSON, inconsistent with every other scalar. |

No new dependency.

## Decomposition by phase

Every task's acceptance is: code, plus `npm run lint`, plus its narrow test files through the wrapper. Test files are named per task; the matrix rows come from stage 4. "Wv" below means the lc4m-15.29 obligations in `tests/helpers/view-writes.ts`: output validates, reads back equal to LikeC4, SURV (INV-9), LINK (INV-8).

### Phase Setup

- **T001 [TEST] — Fixtures.**
  - **Files:** `tests/fixtures/styles-catalog/`, `tests/fixtures/styles-flows/` (new, multi-file, neutral names, unrelated kinds, tags and custom colors; INV-6, SC-002).
  - **Mechanism:** between them, the two fixtures contain:
    - every `FqnExpr` target form in `style` and `rank` (`*`, a reference, `.*`, `.**`, `._`, `element.kind` and `element.tag` with `=` and `!=`);
    - every `StyleProperty` alternative (`sizing` included) and `notation`;
    - nested groups, with and without title and props;
    - a group with only props;
    - `rank` with each `RankValue` and without one;
    - `includeAncestors` in a deployment view, written twice in one view;
    - `global predicate` / `global style` in element views (top level and in groups) and in dynamic views;
    - `order`, `routing` and `variant`, plus `autoLayout … ortho`;
    - several `views` blocks per file, with and without folder (a blank folder too), holding shared `style` and `global style`;
    - a block without views, and a block with only deployment views;
    - `global { }` blocks in several files with every definition type in mixed order, and two `global` blocks in one file;
    - element, deployment-node and instance references and `navigateTo` inside globals;
    - a CRLF file.
  - **Gate:** both fixtures pass `expectValidLikeC4`, asserted as a precondition by each consuming test file. The INV-4 exception inputs that carry LikeC4 errors (duplicates, a negative order) are inline inputs of the read tests, not fixtures.

### Phase Foundational (BLOCKING)

- **T002 — Oracle: computed details.**
  - **File:** `tests/helpers/likec4-model.ts`.
  - **Mechanism:** `computedViews` keeps `nodes` / `edges` / `steps` / `autoLayout` unchanged and adds:
    - `nodeDetails`: per node id, `parent`, `kind`, `color`, `shape`, `style`, `notation` and `title`;
    - `groups`: computed `@grN` nodes as a tree of `{ title, color, style, parent, members }`, compared by structure, not by id (FOR-PLAN);
    - `ranks`, `variant`, `routing`, `order` and `title` (the folder path).
  - **Requires planning:** a probe of computed deployment views. In the spike, a deployment view with a style rule computed with `nodes: []`. If deployment views compute no nodes in this harness, deployment style writes are proven by the parsed rule plus validation, and this is recorded as a test-plan note.
  - **Gate:** existing tests green and unchanged. Consuming tests assert the oracle preconditions they rely on (group nesting, the title path, routing only for `ortho`).
- **T003 — Oracle: parsed rules, blocks, globals.**
  - **Files:** `tests/helpers/likec4-model.ts`, `tests/types/view-contract.ts`.
  - **Mechanism:**
    - `Reported*` types for the rule fields of P3, paths, view properties, `ViewsBlockInfo` and `GlobalsInfo`;
    - mapping functions per kind onto LikeC4's parsed shapes, with labelled INV-4 branches: D18 written forms (`writtenStyleValue`); `sizing` dropped from LikeC4's side; an absent rank read as `same`; own routing against the first `routing` property / last `autoLayout`; a dropped `order`; duplicate and empty definitions;
    - `parsedGlobals(files)`: per document `c4Globals`, plus the project merge;
    - `expectViewsBlocksAgreeWithLikeC4`, which compares shared styles with the `prepended` rules of each element and dynamic view of the block, and none for deployment views;
    - `expectGlobalsAgreeWithLikeC4`;
    - `linkedCatalogueReferences` reports the linker targets of `ViewRuleGlobalPredicateRef`, `DynamicViewGlobalPredicateRef` and `ViewRuleGlobalStyle` references.
  - Not yet wired into `expectSameRules` (P17).
  - **Gate:** `npm run lint` (the contract compiles with the existing types); existing tests green and unchanged.
- **T004 — ViewIndex: rule tree, blocks, properties.**
  - **File:** `src/query/view-index.ts`.
  - **Mechanism:**
    - `ViewRuleEntry` gains `path`, `members` (for groups, recursive) and `parent`. `rules` stays top level, so existing consumers are unchanged.
    - Block entries: file, document, ordinal in the file, folder node, shared-style entries with paths `[i]`, and the declarations in source order.
    - The `order`, `routing` and `variant` property nodes of each declaration.
  - **Gate:** full existing suite green and unchanged (INV-7). Behaviour is covered by T007–T009.
- **T005 — GlobalsIndex and GR / NE.**
  - **Files:** `src/query/globals-index.ts` (new), `src/query/view-resolver.ts`, `src/mutator/mutator.ts` (`rebuildQueries`).
  - **Mechanism:**
    - definitions of every `global` block in LikeC4 document order;
    - per namespace and name: the declarations, with `declarationCount`;
    - definition rules as `ViewRuleEntry` with paths;
    - GR (P7) and NE (P8) defined here;
    - `ViewReferenceResolver` exposes GR for a view place and for a block place.
  - **Gate:** `tsc`. Behaviour is covered by T010 and T006.
- **T006 — Catalogue and snapshot for global references (P15).**
  - **Files:** `src/query/reference-catalogue.ts`, `src/query/reference-snapshot.ts`, `src/mutator/rename-ops.ts` (`Substitution.target` passes `{ global }` through).
  - **Mechanism:** as P15, for references in views at any depth and in shared block styles.
  - **Gate:** `tests/query/reference-catalogue.test.ts` and `tests/query/reference-snapshot.test.ts` extended:
    - every global reference of both fixtures has the target LikeC4's linker gives (T003), unresolved ones included (an element view's `global predicate` to a dynamic group);
    - equal reference texts in two definitions keep distinct snapshot keys;
    - existing assertions unchanged.

### Phase — US-1 to US-5: read API (MVP)

- **T007 — Structured rules with paths (US-1, US-2).**
  - **Files:** `src/query/view-query.ts`, `src/query/types.ts`, `src/index.ts`, `tests/helpers/likec4-model.ts` (the P17 switch), `tests/types/view-contract.ts`, README "Views › Reading › Rules"; new `tests/query/view-styles-read.test.ts`.
  - **Mechanism:**
    - the rule builder reports `path` and the per-kind fields of US-1 and US-2;
    - targets reuse `PredicateReader`'s element-expression reading, resolved per P5;
    - style fields come from `readElementStyleProps` (`sizing` not reported, D188);
    - `notation` is single-line;
    - group nested rules are recursive;
    - `rank` reports its value only when written;
    - `includeAncestors` reports its boolean;
    - global references are `ViewReference` with GR.
  - `ViewOpaqueRuleKind` stays exported, its JSDoc stating that the kinds are now structured (INV-7, additive).
  - **Gate (class):**
    - on both fixtures, every rule of every view at every depth equals LikeC4's parsed rule field by field, through `expectViewsAgreeWithLikeC4`;
    - every target form, style property and rule kind appears in a compared example;
    - one dedicated example per INV-4 exception of this class: D18 forms, `sizing`, absent rank, `includeAncestors` written twice;
    - a read on a workspace with a syntax error elsewhere succeeds;
    - `views-read.test.ts` and `view-rules-read.test.ts` green under the field comparison (SC-002, SC-007).
- **T008 — View properties (US-3).**
  - **Files:** `src/query/view-query.ts`, `src/query/types.ts`, oracle comparison of `order` / `variant` / `routing` in `expectViewsAgreeWithLikeC4`, README; new `tests/query/view-properties-read.test.ts`.
  - **Mechanism:** P13. The read of `order` reuses the AST value. **Requires planning:** probe how `order -1` and `order 1.5` parse in the standalone parser.
  - **Gate (class):**
    - every view of both fixtures equals LikeC4's parsed `order`, `variant` and routing under the labelled exceptions;
    - dedicated examples: negative, fractional and repeated `order` (`inModel: false` where LikeC4 drops it); a view `routing` together with an `autoLayout` routing (both reported; LikeC4's effective routing equals "the property, else the last `autoLayout`");
    - `autoLayout.routing` read.
- **T009 — `listViewsBlocks` (US-4).**
  - **Files:** `src/query/view-query.ts`, `src/mutator/mutator.ts`, `src/query/types.ts`, `src/index.ts`, `src/cli/read-commands.ts` (entry `list-views-blocks`, filter `file`), README; new `tests/query/views-blocks-read.test.ts`, `tests/cli/cli-read-commands.test.ts` cases.
  - **Mechanism:** P11. Folder read as LikeC4 reads it: single line; blank means none.
  - **Gate (class):**
    - every block of both fixtures: folder, ids in source order, shared styles through `expectViewsBlocksAgreeWithLikeC4` (prepended to element and dynamic views, not to deployment views), including a block without views and one with only deployment views;
    - the `file` filter;
    - the read command `--json` equals the method's value;
    - the text form exits 0.
- **T010 — `getGlobals` (US-5).**
  - **Files:** `src/query/globals-query.ts` (new), `src/mutator/mutator.ts`, `src/query/types.ts`, `src/index.ts`, `src/cli/read-commands.ts` (entry `get-globals`), README; new `tests/query/globals-read.test.ts`, `tests/cli/cli-read-commands.test.ts` cases.
  - **Mechanism:**
    - predicate groups: predicates as view rules with paths;
    - dynamic groups: the same;
    - global styles: `{ name, targets, style, notation }`;
    - style groups: their `style` rules;
    - element references resolved per P5.
  - **Gate (class):**
    - both fixtures equal `parsedGlobals` (per document and merged) field by field;
    - a duplicate name is reported for each definition (inline input with LikeC4's `Duplicate …`);
    - a name reused across namespaces;
    - an empty group reported as written (INV-4);
    - references inside globals equal the linker's targets;
    - the read command `--json` equals the method's value.

### Phase — Write foundation (BLOCKING for US-6 to US-10)

- **T011 — Rule specs and generation.**
  - **Files:** `src/mutator/rule-specs.ts` (new: `ViewRuleSpec`, `ViewRulePatch`, KT), `src/mutator/codegen.ts` (`generateRule` per kind, P18, using `elementStyleEntries`), `src/parser/grammar.ts` (a probe `parseRuleTargets(text, place)` returning exactly one `FqnExpressions` with no trailing comma, with the `tokensWithin` guard; probe wrappers for a view body, group, `views` block and global group), `src/index.ts`.
  - **Gate:** `tsc`; `codegen.test.ts` and `insert-layout.test.ts` unchanged. Behaviour is tested through T016–T025.
- **T012 — Rule check per container.**
  - **Files:** `src/mutator/rule-specs.ts`, `src/mutator/write-checks.ts`.
  - **Mechanism:** `checkRuleSpec(spec, container, …)` in the order KT → form → references → values:
    - KT;
    - targets through the T011 probe, resolved per P5 (unresolved or ambiguous rejected);
    - `element.kind` / `element.tag` declared, and rejected as targets in a deployment view's `style`;
    - style values through `checkStyle(…, 'element')` on `rule.style.<field>`;
    - group props `color`, `border`, `opacity` through the same checks;
    - RS (P6);
    - global references through GR;
    - notation, group title and folder without line breaks;
    - nested group rules recursively, under the group's KT entry;
    - `include` / `exclude` delegate to the existing `checkViewRule`.
  - Error fields: `rule.kind`, `rule.targets`, `rule.style.<f>`, `rule.notation`, `rule.title`, `rule.color` / `.border` / `.opacity`, `rule.value`, `rule.name`, `rule.rules[i].<…>`.
  - **Gate:** existing `view-includes`, `view-rules-write` and `write-value-checks` tests unchanged. Behaviour through T016+.
- **T013 — Addresses and insertion anchors.**
  - **Files:** `src/mutator/view-address.ts`, `src/mutator/body-layout.ts`.
  - **Mechanism:**
    - `ruleAt` resolves P2 addresses through the rule tree, with a text guard and fields `<f>.index` / `<f>.path` / `<f>.text`;
    - `ruleInsertion(view, { before } | { into })` and the move boundary resolver (P19);
    - `BodyInsertions.forRuleContainer` for group bodies (props first, then rules), `views` blocks (styles) and global groups.
  - **Gate:** `insert-layout.test.ts` unchanged.
- **T014 — Placement for `global` and folder blocks.**
  - **File:** `src/mutator/block-placement.ts`.
  - **Mechanism:**
    - `BlockKeyword` gains `global` (AST property `globals`) under the same file-choice rule;
    - a `views` block chooser by folder within a file (P12);
    - `blockInsertEdit` takes an optional header (`views '<folder>'`).
  - **Gate:** deployment and view placement tests unchanged.
- **T015 — Field kind `nullableNumber`.**
  - **Files:** `src/mutations-file.ts` (`FieldKind`, `KindsFor`), `src/cli/encoding.ts`.
  - **Mechanism:** P14.
  - **Gate:** build and lint only. The decoder is asserted through `update-view --order` / `--unset-order` in T019, as lc4m-15.31 D162 did.

### Phase — US-6, US-7: view rule and property writers

- **T016 — Add, replace and remove every kind, nested (US-6).**
  - **Files:** `src/mutator/mutator.ts` (`addViewRule`, `replaceViewRule`, `removeViewRule`), `src/mutator/view-ops.ts`, `src/mutations-file.ts` (`requireRule` becomes a per-kind strict validator of `ViewRuleSpec`; addresses with `path`; `addViewRule.into`), README "Writing rules"; new `tests/mutator/view-styles-write.test.ts`, `tests/cli/cli-apply-view-styles.test.ts`. Rewrites the pinned `tests/cli/cli-apply-views.test.ts:212` (a `style` rule is no longer an unknown kind) and the pinned cases of `tests/mutator/view-rules-write.test.ts` (SC-007).
  - **Mechanism:** `addViewRule(id, rule, { before?, into? })`; replace keeps the kind check per KT; removal at any depth, a group with its rules. The writes go through `writeViewEdits` (INV-8).
  - **Gate (class):**
    - for each kind × container of KT on the three view types, the computed view equals the hand-written expectation (FR-001, SC-004):
      - node color, shape, icon, notation and style fields after `style`;
      - group nodes, parents and titles after `group`, a nested group included;
      - `ranks` after `rank`;
      - ancestors present after `includeAncestors true`;
      - nodes after `global predicate`;
      - node style after `global style`;
    - other rules keep order and bytes (INV-5);
    - every FR-002 rejection class of US-6 is rejected with its field and sources byte-identical (SC-005), and through `apply` exits 1 with `mutations[i].rule.<f>` and writes nothing;
    - Wv on accepted writes.
- **T017 — `updateViewRule` (D187).**
  - **Files:** `src/mutator/mutator.ts`, `src/mutator/view-ops.ts` (per-field edits: `buildMergeStyleEdits` for style fields, a field removal for `null`, header token edits for group title and props, rank value and targets, `includeAncestors` value, global name), apply operation `updateViewRule` (P1), README; new `tests/mutator/view-rules-update.test.ts`.
  - **Gate (class):**
    - each patchable field of each kind (MERGE / REPLACE / `null`) reads back as patched;
    - the computed view equals the expectation, a nested group edited;
    - untouched text, comments and field order byte-identical (INV-5, CRLF included);
    - removing the last style field leaves `{ }` and validates;
    - a predicate rule patch rejected (replace instead);
    - the US-6 rejections on `patch.<f>`;
    - Wv; `apply` and CLI cases.
- **T018 — `moveViewRule` (D178).**
  - **Files:** `src/mutator/mutator.ts`, `src/mutator/view-ops.ts` (move edits through the `step-ops` helpers), apply operation `moveViewRule`, README; new `tests/mutator/view-rules-move.test.ts`.
  - **Gate (class):**
    - every boundary class: top level ↔ top level, into a group, out of a group, between groups, own boundary as a no-op;
    - addresses taken in the pre-move state;
    - a group into itself or a descendant rejected; a kind the destination does not allow rejected (KT);
    - the computed groups and parents equal the expectation;
    - Wv; `apply` and CLI cases.
- **T019 — `updateView` `order`, `routing`, `variant` (US-7).**
  - **Files:** `src/mutator/view-ops.ts` (`updateViewEdits`), `src/mutator/mutator.ts`, `src/mutations-file.ts` (fields: `order` as `nullableNumber`, `routing` / `variant` as `nullableString`), README "Updating views"; new `tests/mutator/views-update-properties.test.ts`.
  - **Gate (class):**
    - each property: replace in place, insert, `null` removes, on all three view types where allowed;
    - LikeC4's parsed and computed `order`, `variant` and routing carry the value (computed routing for `ortho` only);
    - rejections (negative, non-integer or unsafe `order`; keywords outside the set; `variant` outside dynamic views) byte-identical;
    - a view `routing` while an `autoLayout` routing exists is accepted (LikeC4 warning only, INV-1);
    - `update-view --order 3` and `--unset-order` write what `apply` writes (T015 decoder).

### Phase — US-8: folders and `views` blocks

- **T020 — View folder and `addView({ folder })` (D180).**
  - **Files:** `src/mutator/mutator.ts`, `src/mutator/view-ops.ts`, `src/mutator/block-placement.ts`, `src/mutations-file.ts` (`updateView.folder`, `addView.folder`), README "View folders and views blocks"; new `tests/mutator/views-folders.test.ts`.
  - **Mechanism:** P12.
  - **Gate (class):**
    - move into an existing block, into a new block at the end of the file, to a block without folder (`null` and `''`), and the same folder as a no-op;
    - the left block stays;
    - the computed title is `<folder> / <title or id>`;
    - the moved text is byte-identical apart from indentation (INV-5);
    - the shared styles of the new block apply in the computed view (edge case);
    - Wv (INV-8, INV-9);
    - rejections: a line break, an unknown view;
    - `addView` with `folder` and without it (unchanged placement).
- **T021 — Block folder and shared styles.**
  - **Files:** `src/mutator/mutator.ts` (`updateViewsBlock`, `addViewsBlockStyle`, `updateViewsBlockStyle`, `removeViewsBlockStyle`), `src/mutator/view-ops.ts`, four apply operations (P1), README; new `tests/mutator/views-blocks-write.test.ts`.
  - **Gate (class):**
    - each operation reads back;
    - every element and dynamic view of the block computes with the shared style, and deployment views are unchanged;
    - folder set and removed, and every view reads back with it;
    - rejections: unknown block address, a kind outside `style` / `globalStyle` (KT), every US-6 rule check in the block scope, a line break in the folder; all byte-identical;
    - `apply` and CLI cases.

### Phase — US-9: global definitions

- **T022 — Add global definitions.**
  - **Files:** `src/mutator/global-ops.ts` (new), `src/mutator/mutator.ts`, four apply operations, README "Global block"; new `tests/mutator/globals-add.test.ts`.
  - **Mechanism:** placement by T014 into the first `global` block of the chosen file, or a new one at its end. Checks: name per P10, NE, every rule through `checkRuleSpec` with the group's KT entry.
  - **Gate (class):**
    - each type added reads back as in US-5;
    - a view referencing it computes with it;
    - file choice: explicit file, default order, a file with no `global` block;
    - rejections: name not one `Id`, name used in its namespace, empty definition, `exclude` in a dynamic group, rule checks; all byte-identical;
    - `apply` and CLI cases.
- **T023 — Global style update and group rules (D195).**
  - **Files:** `src/mutator/global-ops.ts`, `src/mutator/mutator.ts` (`updateGlobalStyle`, `addGlobalRule`, `updateGlobalRule`, `removeGlobalRule`), four apply operations, README; new `tests/mutator/globals-rules.test.ts`.
  - **Mechanism:**
    - a predicate rule's update is a whole replacement `{ kind, expression }` (include ↔ exclude in predicate groups, include only in dynamic groups);
    - a style rule in a style group is patched as in T017;
    - removing the last rule is rejected (NE).
  - **Gate (class):**
    - library, `apply` and CLI acceptance each cover a kind change, an expression change and a rejected replacement;
    - the last predicate of a group changed without emptying it;
    - computed views referencing the group equal the expectation after each write;
    - rejections byte-identical (INV-2, INV-10).
- **T024 — `renameGlobal` (D183).**
  - **Files:** `src/mutator/global-ops.ts`, `src/mutator/mutator.ts`, apply operation, README "Reference policy"; new `tests/mutator/globals-rename.test.ts`.
  - **Mechanism:**
    - every `global-reference` catalogue entry of the definition (GR) is rewritten in every loaded file, in one atomic group of edits per file;
    - the snapshot is guarded per P15;
    - the new name is checked by P10.
  - **Gate (class):**
    - references from view rules, nested groups and shared block styles (a block with views, without views, with only deployment views) are rewritten across files;
    - a same-named definition in the other namespace is untouched;
    - computed views are unchanged except the name;
    - an ambiguous or unknown definition rejected; rejected writes leave every file byte-identical (FR-003);
    - `apply` and CLI cases.
- **T025 — `removeGlobal` with cascade, and CP.**
  - **Files:** `src/mutator/mutator.ts` (`settleRemoval` path), `src/mutator/cascade-ops.ts` (CP replaces `contentCount`; `global-reference` added to `CASCADED_ROLES`), `src/mutator/write-checks.ts` (`RemovalReference.viewsBlock`), apply operation, README "Reference policy"; new `tests/mutator/globals-remove.test.ts`.
  - **Mechanism:** by default the removal is rejected, listing every reference with file, line, column and container (view or block). With `cascade`, every referring rule is removed (an emptied view group goes with it). A view losing its last content (CP) is rejected in both modes.
  - **Gate (class):**
    - the default and cascade modes for references in view rules, nested groups and the three block forms (SC-006);
    - the protected last-content case;
    - INV-9;
    - multi-file atomicity: a cascade rejected for a view in the second file leaves the first byte-identical (FR-003);
    - the CP change on an existing operation: `removeElement` with cascade on a view kept alive by a `global predicate` to a non-empty group is now accepted. This is a dedicated test, listed for CHANGELOG.

### Phase — US-10: references inside `global { }`

- **T026 — Globals modelled: the switch (D184, D194).** Requires planning.
  - **Files:** `src/query/reference-catalogue.ts`, `src/query/unmodelled.ts`, `src/query/kind-places.ts`, `src/mutator/cascade-ops.ts` (definition containers, the NE emptied-definition report rejected in both modes), `src/mutator/mutator.ts` (`removeDeploymentExtend`'s listing includes catalogue entries inside globals that resolve into the block's nodes and instances, under its existing error form; `RemovalReference.global`), `src/mutator/write-checks.ts`, README "Reference policy".
  - **Pinned tests rewritten to the new behaviour (SC-007):** `tests/query/reference-catalogue.test.ts`, `tests/mutator/add-references-stability.test.ts`, `rename-element.test.ts`, `move-element.test.ts`, `specification-rename-remove.test.ts`, `specification-write.test.ts`, `remove-element-references.test.ts`, `deployment-remove-references.test.ts`, `views-remove.test.ts`, `view-rules-write.test.ts`.
  - **Mechanism:** P16. Each operation keeps its own policy and modes (US-10 table). Rename and move reuse the existing rewrite pipeline through the `Globals` branch of `PlaceResolver`. Additions are guarded by the snapshot instead of the new-name inventory (P16).
  - **Gate (class):**
    - every rewritten pinned test asserts its US-10 row outcome;
    - catalogue roles inside globals equal the linker's classification (T003);
    - full existing suite green in the three parts at the end of the task.
- **T027 [TEST] — US-10 matrix and `apply` families.**
  - **Files:** new `tests/mutator/global-references.test.ts`, `tests/cli/cli-apply-global-references.test.ts`.
  - **Mechanism:**
    - each row of the US-10 table is tested in its default outcome and, where the operation has a cascade mode, in its cascade outcome;
    - LikeC4 validates every accepted result; sources are byte-identical after every rejection;
    - the `removeDeploymentExtend` row is tested with a referenced node and with a referenced instance (RES-spec-1);
    - the `removeView` cascade row: the declaration is absent and every other computed named view is kept (INV-9, RES-spec-2);
    - INV-10: a cascade that would empty the last predicate, the last target of a global style, or the last `style` rule of a style group is rejected in both modes;
    - INV-8 on renames and moves;
    - one `apply` test per family (element, deployment, view, kind / tag).
  - **Gate:** every row and mode has a passing test (SC-006).

### Phase Polish

- **T028 — README consolidation.**
  - **File:** `README.md`.
  - **Mechanism:**
    - "Views" gains rule kinds and their checks, paths and moves, properties, "View folders and views blocks" and "Global block";
    - "Reference policy" gains references to globals (D183) and references inside globals (D184, the US-10 table);
    - the "Rejected writes" table gains rows for the new operations;
    - the CLI operation and read tables list the new commands (D190).
  - **Gate:** at review, the operation and read tables match the code's tables (lc4m-15.31 D166, no README-reading test); `npm run lint`.
- **T029 — Coverage rows.**
  - **File:** `docs/likec4-coverage.md`.
  - **Mechanism:**
    - the rows of parts A and C of lc4m-15.32 "Coverage rows to update";
    - `ViewRoutingProperty`, `EdgeRoutingValue`, `ViewRuleAutoLayout` › `routing`, `FqnExpressions`, `StyleProperty` › view, deployment view and global `style` rules, `ColorProperty` / `BorderProperty` / `OpacityProperty` (groups and view styles), `NotationProperty`;
    - every row whose notes call global blocks unmodelled (`FqnRef`, `ViewRef`, the kind and tag reference rows, the legend);
    - each row `yes`, `n/a` with a reason, or `partial` naming the limit (Markdown, `sizing`, moves across files).
  - **Gate:** `npm run lint` (grammar check; fingerprints unchanged, no rule changed) (SC-001).
- **T030 — CHANGELOG.**
  - **File:** `CHANGELOG.md`.
  - **Mechanism:** a `[0.13.0]` section.
    - **Added:** the reads, the 16 operations and commands, the new fields, the `nullableNumber` encoding.
    - **Changed (INV-7 exceptions):**
      - the former opaque kinds gain fields and paths;
      - `addViewRule` / `replaceViewRule` take every kind except `autoLayout`;
      - references inside `global { }` follow the US-10 outcomes, and additions are no longer rejected for names written in global blocks;
      - content now counts `global predicate` references to non-empty groups (CP).
  - **Gate:** each INV-7 exception and each Added item has an entry; no internal names.
- **T031 — Version 0.13.0 (last task).**
  - **Files:** `package.json`, `package-lock.json`, `docs/likec4-coverage.md` (title paragraph), `CHANGELOG.md` (date).
  - **Gate:** `npm run lint`, the full suite in the three parts, `npm run build`. Not pushed, tagged or published (SC-009).

## Streams and groups

| Stream | Repository (exactly one) | Group | Tasks in order | Group rationale |
|---|---|---|---|---|
| S1 | likec4-mutator | G1 Oracle and read foundation | T001, T002, T003, T004, T005, T006 | The fixtures, the oracle and the indexes every read and write consumes; reviewed before any public surface depends on them. |
| S1 | likec4-mutator | G2 Read API | T007, T008, T009, T010 | US-1 to US-5, the MVP. One layer (`view-query`, the read table), each read fully compared from the commit that publishes it. |
| S1 | likec4-mutator | G3 Write foundation | T011, T012, T013, T014, T015 | Shared write seams: spec and generator, KT check, addresses and anchors, placement, field kind. Each is guarded by the unchanged suite. |
| S1 | likec4-mutator | G4 View rule and property writers | T016, T017, T018, T019 | US-6 and US-7 share `view-ops.ts`, `ruleAt`, `checkRuleSpec` and the computed-view expectations. |
| S1 | likec4-mutator | G5 Folders and blocks | T020, T021 | US-8: one mechanism, a block as the container (folder placement, block-level styles). |
| S1 | likec4-mutator | G6 Global definitions | T022, T023, T024, T025 | US-9 shares `global-ops.ts`, GR, NE and the global placement. |
| S1 | likec4-mutator | G7 References inside globals | T026, T027 | US-10: one boundary switch and its row matrix. Small on purpose: the switch must land atomically with its pinned-test rewrites, and its matrix is reviewed with it. |
| S1 | likec4-mutator | G8 Docs and release | T028, T029, T030, T031 | Cross-cutting documentation of the finished surface; the version last. |

No solo groups. Waves of 20 commits: wave 1 is G1 to G4 (19 tasks); wave 2 is G5 to G8 (12 tasks).

## Dependencies and build order

- The order inside each group is the order of the table (T001 → … → T031 is a topological order).
- G1:
  - T001 → T002 → T003. T003 needs the T001 fixtures for its oracle preconditions.
  - T004 → T005 → T006. The catalogue needs the rule tree containers and GR.
- G2 needs G1. T007 needs T003 (the P17 switch), T004 and T005. T008 and T009 need T004. T010 needs T005. **STOP & VALIDATE: MVP.**
- G3 needs G2: writes read back through the published reads. T012 needs T011. T013 needs T004. T014 has no dependency inside G3. T015 is independent.
- G4 needs G3. T016 → T017 → T018 → T019 (shared `view-ops.ts`; T019 also needs T015).
- G5 needs G4 (block styles reuse the T016 / T017 writers) and T014.
- G6 needs G3, T006 and G4 (style rule patching in T023 reuses T017). T025 needs T024 (shared reference listing).
- G7 needs G6: NE and CP land in T023 / T025 before the switch. T027 needs T026.
- G8 needs every other group. T031 is last.

## Delivery strategy

1. **MVP = G1 + G2 (reads).** STOP & VALIDATE:
   - every read compared field by field with LikeC4 on both fixtures;
   - every INV-4 exception shown by a dedicated example (SC-002);
   - lint green;
   - full suite (three parts) green.
2. **G3.** STOP: pre-existing suite green and unchanged (behaviour-neutral seams).
3. **G4 + G5.** STOP:
   - FR-001 computed-view expectations per kind and container;
   - SC-005 rejection classes byte-identical;
   - Wv on every accepted write;
   - `apply` / CLI cases green;
   - end of wave 1: full suite in three parts.
4. **G6.** STOP: rename and remove of referenced globals in both modes (SC-006); FR-003 atomicity.
5. **G7.** STOP: the US-10 matrix green; pinned tests rewritten (SC-007).
6. **G8.** STOP: `npm run lint && npm run build`, the full suite in three parts; release prepared, not published.

## Risks and rollback

- **The T026 boundary switch** changes every removal, rename and kind policy at once. Mitigations: one commit with the pinned-test rewrites; the T027 row matrix; a full-suite run inside T026; rollback by reverting T026 alone (G6 does not depend on it).
- **Oracle reach for deployment views** (spike: a computed deployment view with no nodes). T002 probes this. If confirmed, deployment style writes are proven by the parsed rule and validation, and recorded in the test plan.
- **Insertion into single-line groups and blocks.** `BodyInsertions` rewrites the block. `applyEditsToFile` refuses unparsable output, and the writer tests cover `{ }`, one-line and CRLF bodies.
- **Probe parsers for targets and rules** could accept text that escapes its place. The `tokensWithin` guard is reused, and escape cases are part of the T016 rejection class.
- **`order` parse forms** (`-1`, `1.5`) in the standalone parser are unverified (T008 probe). The read uses LikeC4's own predicate.
- **Load on the shared host:** about 16 new operations × CLI matrix cases. These run in process through `buildProgram`, and only through the wrapper.
- **Rollback:** each group is a contiguous series of commits on the working branch; nothing is pushed; a failing group is reverted without touching earlier ones.

## Known residuals

- RES-spec-1 (`removeDeploymentExtend` row: nodes and instances declared in the removed block). Carrier: plan critique. Honoured by T026 (listing mechanism) and T027 (a test with a referenced node and one with a referenced instance).
- RES-spec-2 (INV-9 and SC-004 exception for the view `removeView` removes). Carrier: plan critique. Honoured by T027 (`removeView` cascade row: declaration absent, every other computed named view kept) and the existing `expectComputedViewsSurvive(removedId)`.

## Traceability to the spec

| Spec id | Task(s) |
|---|---|
| US-1 | T001, T003, T004, T007 |
| US-2 | T003, T004, T005, T007 |
| US-3 | T008 |
| US-4 | T003, T004, T009 |
| US-5 | T003, T005, T010 |
| US-6 | T011, T012, T013, T016, T017, T018 |
| US-7 | T015, T019 |
| US-8 | T014, T020, T021 |
| US-9 | T005, T014, T022, T023, T024, T025 |
| US-10 | T006, T026, T027 |
| US-11 | T009, T010, T015, T016–T025 (P1), T027, T028 |
| INV-1 | T002, T016–T025, T027 |
| INV-2 | T012, T016–T025, T027 |
| INV-3 | T005, T010, T013, T016–T025 |
| INV-4 | T003, T007, T008, T009, T010 |
| INV-5 | T013, T017, T020, T016–T019 |
| INV-6 | T001, T012 |
| INV-7 | T004, T007, T016, T026, T030 |
| INV-8 | T006, T016–T021, T024, T026, T027 |
| INV-9 | T002, T016–T021, T025, T027 |
| INV-10 | T005 (NE), T022, T023, T026, T027 |
| FR-001 | T002, T016, T017, T018, T021, T023 |
| FR-002 | T011, T012, T016, T019, T021, T022 |
| FR-003 | T024, T025, T026 |
| SC-001 | T029 |
| SC-002 | T001, T003, T007–T010 |
| SC-003 | T016–T025, T027 |
| SC-004 | T002, T016–T021, T023, T025, T027 |
| SC-005 | T016–T023 |
| SC-006 | T024, T025, T027 |
| SC-007 | T007, T016, T026 |
| SC-008 | T028, T030, T031 |
| SC-009 | T029, T030, T031 |
| D177 | T011, T012 (P3) |
| D178 | T004, T013, T016, T018 (P2, P19) |
| D179 | T009, T021 (P11) |
| D180 | T014, T020 (P12) |
| D181 | T008, T019 (P13) |
| D182 | T005, T010, T022, T023 (P10, P11) |
| D183 | T006, T024, T025 (P9, P15) |
| D184 | T026, T027 (P16) |
| D185 | T005, T007 (P7) |
| D186 | T012, T016–T023 (FR-002) |
| D187 | T017, T023 (P3) |
| D188 | T003, T007 |
| D189 | T002, T003 |
| D190 | T016–T025 (P1), T028 |
| D191 | T011, T012 (P18) |
| D192 | T030, T031 (P20) |
| D193 | n/a: process decision; no product task |
| D194 | T026, T027 (no new cascade mode) |
| D195 | T023 |
| RES-spec-1, RES-spec-2 | T026, T027 |
| FOR-PLAN (prev-linked `FqnExpressions`; `RULE_KINDS`; title path; `@grN` by structure; `IGNORED_REFERENCE_TYPES` / `Globals`; `contentCount`) | T011; T004; T002; T002; T006, T026; T025 |
