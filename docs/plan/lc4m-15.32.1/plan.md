# Plan: View styling and the `global` block

**Date** 2026-10-27 · **Requirements source**: `docs/plan/lc4m-15.32.1/spec.md` (READY-FOR-PLANNING by the owner's round limit; repaired in 07af16f, see its `## Changelog`) · **Task**: lc4m-15.32.1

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
- References inside `global { }` follow the per-operation outcomes of the US-10 table (US-10, D184, D194). Additions are no longer rejected for a name written inside `global { }` (INV-7).
- Every new write is an `apply` operation and a generated CLI command, and every new read has a read command (US-11, D190, D196).
- Rejections before writing follow FR-002. Every rule write is proven against LikeC4's computed view (FR-001). Multi-file writes are atomic (FR-003).

**Technical approach.** The existing view stack is extended rather than forked.
- **Indexes.**
  - `ViewIndex` (`src/query/view-index.ts`) indexes group members as a rule tree with paths of any depth. It also indexes the `views` blocks and the nodes of the view properties.
  - A new `GlobalsIndex` holds the global definitions by namespace.
  - The reference catalogue lists references to globals (D183). In one switch it then models every reference class inside `global { }`: removing `Globals` from the unmodelled boundary (D184).
- **Reads.** The rule reader of `src/query/view-query.ts` reports every kind with fields and paths. Two new public reads cover blocks and globals.
- **Writes.**
  - Rules are given as a discriminated `ViewRuleSpec` (D177). Each spec is checked against one container kind table (FR-002), generated as text, and inserted with the existing `BodyInsertions` / `writeViewEdits` path.
  - Patches follow D187. Moves use recursive boundary paths (D178).
  - Folder changes move the view declaration's text within its file, with an explicit relocation pairing of the reference snapshot (D180).
  - Global writes live in a new `src/mutator/global-ops.ts` and use a `global` keyword in `block-placement.ts`.
  - Global renames translate both the pairing prefixes and the targets of the snapshot (D183).
- **Wiring and proof.**
  - Each new public write method lands with its `apply` operation, generated command and README section in the same commit (D196). The compile-time method classification of `src/cli/read-commands.ts` forces this.
  - The test oracle is extended first, with computed node styles, groups, ranks, variant, routing, order, title path and parsed globals. Its public-type contract is strengthened in the commits that publish the fields.

## Technical context

- One repository: `likec4-mutator`, a public npm library and CLI. TypeScript ESM, `tsdown`, vitest. Runtime deps are `@likec4/language-server` and `@likec4/core` 1.60.0 (unlinked `LangiumParser`) and `commander` 15. **No new dependency.**
- **Facts verified in code for this plan:**
  - `RULE_KINDS` (`view-index.ts:135`) reports groups as one entry, and group members are not indexed. `ViewsBlockNode.styles` (`:28`) is not read.
  - `buildViewRules` (`view-query.ts:107`) fills only `items` and `autoLayout`.
  - `ruleAt` (`view-address.ts:73`) handles top-level `{ index, text? }` only.
  - `ViewRuleText` / `checkViewRule` (`write-checks.ts:427`, `:524`) handle `include` / `exclude` only. `checkStyle` (`:367`) and `checkParsedStyleValue` (`:330`) hold the element style checks.
  - `parseViewRule` (`grammar.ts:196`) and `parseAutoLayout` (`:356`, which has no `routing` field) are probe parsers. Both use the `tokensWithin` escape guard.
  - `BlockKeyword` (`block-placement.ts:17`) has no `global`. `blockInsertEdit` writes `keyword {` with no folder.
  - `BodyInsertions.forViewBody` (`body-layout.ts:123`) knows view bodies only. Group bodies have props before `groupRules` (grammar `ViewRuleGroup`, whose members are only `ViewRulePredicate | ViewRuleGlobalPredicateRef | ViewRuleGroup`).
  - `buildMergeStyleEdits` (`style-ops.ts:33`) does per-field style merges.
  - Step-move helpers in `step-ops.ts`: `statementText`, `indentedText`, `removeStatementEdit`, `isOwnBoundary`. `levelOf` (`:530`) handles paths of length one or two only. Moved-text helpers in `rename-ops.ts`: `declarationText`, `indented`. They move and reindent text only; they do no reference pairing.
- **Reference snapshot.**
  - `takeReferenceSnapshot` keys every reference by its file, frame path (including `views#<ordinal>` and `view:<id>#<ordinal>`, `reference-snapshot.ts:180`), role and **written text** (`referencePrefix`, `:213`).
  - `pairReferenceSnapshots` groups records by `PairingOptions.expectedPrefix` (or their own prefix) before pairing. `compareReferenceSnapshots` applies `expectedTarget` to the resulting pairs only (`:222`, `:249`, `:315`). Rename and move already use both (`mutator.ts:4247`).
  - `writeViewEdits` (`mutator.ts:2710`) and `rejectChangedReferences` (`:4337`) pass no pairing options.
- **Reference policy today:**
  - `UNMODELLED_TYPES` includes `Globals` (`reference-catalogue.ts:153`). References inside get the role `global-or-import`, and their targets come from `resolveGlobalReference` (`:323-326`).
  - The unmodelled inventory ignores `GlobalStyleId`, `GlobalPredicateGroup` and `GlobalDynamicPredicateGroup` (`unmodelled.ts:89`).
  - `kind-places.ts` skips everything under an unmodelled place (`:159`, `:183`).
  - In `cascade-ops.ts`, `RULE_LISTS` (`:61`) and `contentCount` (`:249`) ignore global predicate references.
  - In `mutator.ts`: `CASCADED_ROLES` (`:4694`); `settleRemoval` (`:3898`); `rejectCapturedName` (`:4075`), the new-name guard through the inventory; `removeDeploymentExtend` (`:3382`), which lists deployment-view references only, through `viewMessage`.
- **`apply` and the CLI:**
  - In `src/mutations-file.ts`: `MUTATION_FIELDS` (`:1058`) and `KindsFor` (`:1007`). `KindsFor` has no kind for `number | null`. `requireRule` (`:875`) accepts include and exclude only.
  - `run-operation.ts` ends in an exhaustive `assertNever`.
  - `read-commands.ts:290` (`EVERY_METHOD_CLASSIFIED`) fails to compile when a public method is not an operation, a read entry or listed in `NOT_READ`.
- **Oracle** (`tests/helpers/likec4-model.ts`):
  - `computedViews` (`:932`) gives node ids, edges, steps and `autoLayout` only.
  - `parsedViews` (`:833`) has `prepended`.
  - `OPAQUE_RULE_SHAPES` / `expectSameRules` (`:2284`, `:2294`) compare the opaque kinds by kind only.
  - `tests/types/view-contract.ts` requires the public read types to be assignable to `Reported*`.
- **LikeC4 1.60.0 facts read from `node_modules`:**
  - `parseViewOrder` (`Base.mjs:78`): dropped when the CST text has `order -`, or when the value is not a non-negative safe integer. It reads the first `order` property.
  - `parseViewRouting`: the first `routing` property, else the routing of the last `autoLayout`.
  - `toAutoLayout` omits routing from the parsed rule.
  - `variant`: the first property.
  - `parseViewRuleGroup`: gives `{ title, groupRules, color?, border?, opacity? }`.
  - `parseViewRuleRank`: `rank ?? 'same'`.
  - `parseViewRuleStyle`: gives `{ targets, style, notation? }`.
  - `viewRuleRankChecks` (`validation/view-checks.mjs`, `areSame`) compares the written parent chains of the targets for a written `same`.
  - `GlobalsParser`: definitions are kept per name. A repeat is logged and skipped. An empty group is not stored.
- **Probes observed while planning** (the spike, and probes reported in plan critique rounds 1 and 2):
  - A deployment view with an `element.kind` style target disappears from the computed views without an error.
  - `include environment.**` computed an empty deployment view. `include environment.n.i` with `style environment.n.i { color red }` computed a node with `color: "red"`. A wildcard include gave a nonempty styled view.
  - The standalone parser on invalid `order` values:

    | Source fragment | Property CST | AST value |
    |---|---|---|
    | `order -1 include * }` | `order -1` | `1` |
    | `order 1.5 include * }` | `order` | absent |
    | `order -1;` | `order -1;` | `1` |
    | `order`, a newline, then `-1` | `order`, newline, `-1` | `1` |

  - Computed group nodes are `@grN` with `parent`. `ranks`, `variant`, `routing` and `order` are present on computed views.
- **Contracts touched:**
  - public read types (additive);
  - `LikeC4Mutator`: new reads and writes, `addView` / `updateView` / `addViewRule` / `replaceViewRule` widened;
  - `apply` operations and fields;
  - generated CLI commands and read commands;
  - `RemovalReference` (additive);
  - behaviour of references inside `global { }` and of additions (the INV-7 exceptions);
  - README, CHANGELOG, `docs/likec4-coverage.md`.

## Multi-repo and contracts

Not applicable: one repository, one stream. The internal contracts consumed across tasks are all built in Phase Foundational or in Write foundation (G3) before their consumers:
- the oracle extension;
- the rule tree and block index;
- `GlobalsIndex`;
- catalogue entries and snapshot frames for globals;
- `ViewRuleSpec` with its generator;
- the container kind table and rule check;
- addresses, insertion anchors and recursive move boundaries;
- the pairing option on view writes;
- the `global` placement;
- the `nullableNumber` field kind.

## Invariant check (gate before decomposition)

- [x] CLAUDE.md, CLAUDE_DEV_GUIDELINES.md and CLAUDE_TEST_GUIDELINES.md read. No stack guideline applies: this is TypeScript, with no .NET or Go.
- [x] Business errors → 422: n/a, this is a library. The equivalent is `InvalidWriteError(field, …)` / `ReferencedRemovalError`, and `apply` reports `mutations[i].<field>` with exit code 1 (INV-2).
- [x] Env without fallbacks: n/a. No environment variable is read or introduced.
- [x] Transactional outbox: n/a. There is no database and no external call; edits are in-memory text, applied atomically.
- [x] API change → documentation in the same commit: every task that adds or changes a public method, `apply` operation or command updates its JSDoc and its README section in that commit (D196). T028 only consolidates cross-cutting sections.
- [x] Metrics: n/a. Logs: none added. Secrets: none. Fixtures and examples use neutral names only (public repository).
- [x] **Test schedule** (one schedule for the whole plan):
  - unit level only (vitest);
  - each task runs only its named test files, narrowly, through the guarded test wrapper (`safe-vitest.sh <files>`, a local helper outside the repository);
  - the full suite runs only at the end of a wave, in three sequential parts (`tests/parser tests/query tests/integration tests/types tests/likec4-validate-oracle.test.ts`, then `tests/mutator`, then `tests/cli`). The wave ends are after T019 (wave 1) and T031 (wave 2, the last);
  - never two runs at once, and `npm run lint` never in parallel with vitest;
  - no tests that read source text or compare README tables (testing guidelines part III);
  - no mutation testing in tasks: it runs once at stage 7.

## Key design decisions

| # | Decision | Why | Rejected |
|---|---|---|---|
| P1 (D196) | Each new public write method lands with its `apply` operation, in the same task: the `Mutation` member, its `MUTATION_FIELDS` entry, `validateMutation`, the dispatch and lines in `run-operation.ts`, its generated command, its README section, and cases in `tests/cli/cli-operation-commands.test.ts` (`CASES` and `REJECTIONS`). New fields of existing operations go in the task that adds them to the library. | `EVERY_METHOD_CLASSIFIED` (`read-commands.ts:290`) and `assertNever` make a public method without an operation fail to compile. Documentation stays in the same commit. | One `apply` group at the end: it does not compile. |
| P2 | `ViewRuleAddress` becomes `{ index?, path?, text? }`. `index` alone is top level; `path` reaches any depth (`[i]`, `[i, j]`, `[i, j, k]`, …). When both are given they must name the same rule. Read rules report both `index` (position in the enclosing list) and `path`. | D178 keeps `{ index }` valid (INV-7) and follows the step-path technique. | A second, nested-only address type. |
| P3 | Rule input is `ViewRuleSpec`, a union discriminated by `kind`: `include` / `exclude` `{ expression }` (the existing `ViewRuleText`, still exported); `style` `{ targets, style?, notation? }`; `group` `{ title?, color?, border?, opacity?, rules? }`; `rank` `{ value?, targets }`; `includeAncestors` `{ value }`; `globalPredicate` / `globalStyle` `{ name }`. `ViewRulePatch` is per kind as D187 defines it. | D177 and D187. One generator and one checker per kind. | Text-only rules; structured expressions (D23). |
| P4 | **Container kind table (KT)**, one constant in `src/mutator/rule-specs.ts`. It maps each container to its allowed kinds verbatim from FR-002: element, dynamic and deployment view, group, `views` block, predicate group, dynamic predicate group, style group. Every add, replace, move, block write, global write, the `apply` validator and the fixture coverage of T001 use it.<br>Read coverage of the legal pairs is partitioned by published surface: view and group containers in T007, `views`-block pairs in T009, global-group pairs in T010. The union is required at the MVP stop.<br>`autoLayout` as an input of add / replace / update is rejected separately (US-6 "Kinds covered"). | The single statement of FR-002; each read task closes the pairs of the surface it publishes. | Per-method kind checks; one task gating pairs it does not publish. |
| P5 | **Scopes.** View rules resolve in the view's scope (`ViewReferenceResolver`, lc4m-15.29 D25). Shared styles of `views` blocks and everything inside `global { }` resolve in the global scope: element, then deployment node, then instance (`DeploymentResolver.resolveGlobalReference`, D184). Their targets are reported as `ViewReference<LinkedTarget>`. | This mirrors LikeC4's linker, and the catalogue already resolves those places this way (`reference-catalogue.ts:323`). | A separate resolver. |
| P6 | **Rank-same predicate (RS)**, defined once in `rule-specs.ts`. It applies only when `same` is written. The targets that are element references must have written parent chains that are equal link by link, compared by resolved target (LikeC4's `areSame`). A rank without a value is not checked. | The spec edge case on `rank { a }`, and LikeC4's `viewRuleRankChecks`. | Comparing the FQN parents of the resolved targets. |
| P7 | **Global resolution (GR)**, defined once in the `GlobalsIndex`. A `global predicate` written in an element view (top level or in a group) names a predicate group. One written in a dynamic view names a dynamic predicate group. `global style` (element or dynamic view top level, `views`-block styles) names a global style or a style group. The reference resolves when a definition of that namespace and type with that name exists. Names are case-sensitive and project-wide. The predicate namespace holds predicate groups and dynamic predicate groups; the style namespace holds styles and style groups. | D185 and the spike: names are reused across namespaces; `Duplicate …` within one. | Name only. |
| P8 | **Non-empty definition (NE)**, defined once. A predicate group or dynamic predicate group has at least one predicate, a style group at least one `style` rule, and a global style at least one target. It is checked by: global adds, rule removal and replacement inside groups, and every cascade (`planCascade` reports emptied definitions, rejected in both modes). | INV-10 and D184. | Allowing empty definitions. |
| P9 | **Content predicate (CP)**, defined once in `cascade-ops.ts`. The existing D77 content, plus a `global predicate` that resolves by GR to a group that is NE. It is used by every cascade. | D183. | Leaving `contentCount` unchanged. |
| P10 | **Global writes** take `(type, name, …)` like `renameKind(type, name, newName)`. `GlobalType` is `predicateGroup`, `dynamicPredicateGroup`, `style` or `styleGroup`. Names must be one `Id` token (`isLikeC4Id`) and free in their namespace. Operations:<br>• `addGlobalPredicateGroup`, `addGlobalDynamicPredicateGroup`, `addGlobalStyle`, `addGlobalStyleGroup`;<br>• `updateGlobalStyle`;<br>• `addGlobalRule`, `updateGlobalRule`, `removeGlobalRule`;<br>• `renameGlobal`, `removeGlobal`. | D182; `apply` and CLI fields stay flat strings (`--type`, `--name`). | One `addGlobal` with a union of options; generic container addressing (rejected by the spec). |
| P11 | **Reads.** `listViewsBlocks(opts?: { file? }): ViewsBlockInfo[]` and `getGlobals(): GlobalsInfo` (four lists in LikeC4 document order; each definition has `declarationCount`). A block address is `{ file, index }`, the index counting the `views` blocks of that file. Shared styles are addressed `{ index, text? }`. | D179, D182; read-table forms `filter` and `none` exist already. | Reporting shared styles inside each view. |
| P12 | **Folder move (D180), text.** The view's declaration text, leading comments included, is cut and inserted with `declarationText` / `indented` (`rename-ops.ts`). These helpers move and reindent text only; reference stability is P20's job. The target is the first block of the file whose folder normalizes, as LikeC4 does, to the value (`null`, `''` or blank means none). Otherwise a new `views '<folder>' { … }` block goes at the end of the file through a folder-aware header in `blockInsertEdit`. The folder text is written with `escapeString`; a line break is rejected. | INV-5 (a moved view keeps its text). | Per-view folder text; moves across files. |
| P13 | **Own properties (D181).**<br>• `order` is read as `{ value, inModel }`:<br>  – `value` is the written numeric literal. It comes from the AST when the property parsed cleanly.<br>  – For an invalid written form it comes from the lexer tokens of the source after the `order` keyword. The AST holds `1` for `order -1` and no value for `order 1.5`, and the CST may miss the literal. Hidden tokens (whitespace, newlines, comments) are skipped. Exactly the literal is consumed: an optional `-`, the digits, an optional `.` plus digits. Recovery stops at the literal's end, whatever follows (`;`, `}`, another construct on the same line).<br>  – The recovered **literal span** (first to last literal token) is kept with the property for writes.<br>  – `inModel` is LikeC4's `parseViewOrder` applicability predicate, mirrored once and kept separate from the value recovery: CST text `order -`, or a value that is not a non-negative safe integer, or no value, gives `false`.<br>• `order`, `routing` and `variant` are read from their first occurrence (LikeC4 `find`).<br>• Updates REPLACE every occurrence: the edit spans the property's CST joined with its literal span, and nothing beyond it, so adjacent syntax and bytes are kept. `null` removes the same span. New ones are written after tags, before the first rule or step.<br>• `ViewAutoLayout` gains `routing`. | US-3 / INV-4: the written value of a dropped `order` must be reportable whatever the layout; neither the AST nor the CST holds it. | AST-only reading; line-bounded recovery (fails before `;`, `}` or following syntax, and across a newline). |
| P14 | **New field kind `nullableNumber`** (`KindsFor` accepts `number | null`). Encoded as `--order <n>` with `--unset-order`. | `updateView.order` is `number | null`, which has no compatible kind today. | `json` for one number. |
| P15 | **References to globals are catalogued** with role `global-reference` and target `{ global: { namespace, name } }`. `statementClass` is `rule`; the containers are the rule and the enclosing groups. `ReferenceCatalogue.toGlobal` is added. The snapshot keys them, and frames the inside of global definitions as `global:<type>:<name>#k`; blocks keep `views#k`.<br>`renameGlobal` pairs every reference with **both** `PairingOptions` translations:<br>(a) **incoming global references** of the renamed definition: `expectedPrefix` replaces the written text old → new in the prefix (file, frames and role kept); `expectedTarget` maps `global:<ns>:<old>` → `global:<ns>:<new>`;<br>(b) **references carried inside the renamed definition** (element, deployment and `navigateTo` references in its body): `expectedPrefix` translates the frame `global:<type>:<old>#k` → `global:<type>:<new>#k`; targets are unchanged (own target key).<br>Every other prefix is unchanged. Every surviving reference is paired and its expected target compared; none is exempted. | D183, INV-8. The snapshot prefix contains the written text and the definition frame, so `expectedTarget` alone cannot pair them (probe: "not found after the write"). | Name matching by text at write time; target-only translation; exempting rewritten or carried references. |
| P16 | **Globals modelled (D184, INV-7), in one switch.** `Globals` leaves `UNMODELLED_TYPES`, which serves the catalogue, the unmodelled inventory and the kind places.<br>• References inside take the view roles: `predicate-item`, `style-target`, `navigate-to`. Kind places get `…:predicate` / `…:style-target`, with `GlobalStyle` added to `RULE_ROLES` and `EXPRESSION_CONTEXTS`.<br>• Containers end with the global definition, for NE.<br>• `global-or-import` remains for imports only.<br>• `RemovalReference` gains optional `global: { type, name }` and `viewsBlock: { file, index }`.<br>• No operation gains a mode (D194).<br>• Additions (`addElement`, `addDeploymentNode`, `addDeploymentInstance`, `addView`) are no longer rejected by `rejectCapturedName` for a name written inside `global { }`. They are guarded by the reference-stability check (INV-8). | One boundary decides every consumer; the spec's INV-7 lists the addition change. | Modelling class by class. |
| P17 | **Oracle staging.**<br>• New comparison helpers, mappings and `Reported*` shapes land in Foundational (T003) as separate types or optional members. The existing assignability obligations of `tests/types/view-contract.ts` stay unchanged there.<br>• Each read task strengthens the contract for what it publishes, atomically with the public fields and the comparison switch:<br>  – T007: rule fields and paths; the kind-only `OPAQUE_RULE_SHAPES` comparison is replaced by field comparison;<br>  – T008: view properties;<br>  – T009: `ViewsBlockInfo → ReportedViewsBlock`;<br>  – T010: `GlobalsInfo → ReportedGlobals`.<br>• Every INV-4 exception is a labelled branch. | Each commit is green, and no weak comparison or loosened contract survives the task that publishes a field. | Strengthening the contract in T003 (red until T007); switching the comparison early. |
| P18 | **Text form of generated rules.** One construct per line, indented one level, through `BodyInsertions`:<br>• `style <targets> {` with one field per line, then `notation '…'`;<br>• `group ['title'] {` with props first, then rules;<br>• `rank [value] { <targets> }`;<br>• `includeAncestors true|false`;<br>• `global predicate|style <name>`.<br>Strings are single-line (D191). | INV-5 and the grammar's order. | Single-line blocks. |
| P19 | **Recursive move boundaries (D178).** `moveViewRule(id, from: ViewRuleAddress, to: number[])` takes a boundary path in the pre-move state.<br>• `to` = parent path + terminal index: before the rule at that index of the container at the parent path, or at the container's end when the index equals its length. The parent path is `[]` for the view, else a group path of any depth.<br>• Own-boundary no-op: the full parent paths are equal and the terminal is `t` or `t + 1`, where `t` is the terminal of `from`.<br>• Rejected when `from` is a prefix of the destination's parent path (into itself or a descendant), and when the destination container does not allow the kind (KT).<br>• Insertion anchors are resolved against pre-move nodes, so no index shifting is needed.<br>From the step implementation only the boundary convention and the remove-plus-insert text-edit technique are reused. `isOwnBoundary` / `levelOf` (`step-ops.ts:530`, depth ≤ 2) are not used. | Arbitrary nesting (P2). The step helper misreads depth ≥ 3: `isOwnBoundary([0,0,0],[0,0,2])` and `([0,0,0],[0,1,0])` return true. | Reusing `isOwnBoundary`; group-specific operations. |
| P20 | **Relocation pairing for folder moves (INV-8).** `writeViewEdits` / `rejectChangedReferences` gain an optional `PairingOptions`, as rename and move already use. For a folder move:<br>• `expectedPrefix` maps each reference carried by the moved declaration from its old frames (`views#<source ordinal>`, `view:<id>#<old ordinal>`, …) to the frames of the moved declaration in the edited generation. The destination block's ordinal and the view's ordinal are located in the post-write index.<br>• References outside the declaration keep their own prefix. A new block is appended at the end of the file, so earlier block ordinals do not shift.<br>• Every carried reference is paired and its target compared; none is exempted.<br>• The new block header is inserted text. | The snapshot frame changes with the block (critic probe: an unpaired move throws "not found after the write"). | Exempting the moved references; relying on "same document". |
| P21 | Release 0.13.0. The globals reference change, the addition change and the other INV-7 exceptions are listed under Changed (D192). | Minor version before 1.0. | Patch release. |

## Complexity Tracking

| Introduced complexity | Why it is needed | Without it |
|---|---|---|
| Rule tree with paths of any depth, and block entries in `ViewIndex` | Nested group rules must be addressed, cascaded, moved and compared (D178, US-2, US-4). | Every reader and writer would re-walk groups, and addresses would drift. |
| `GlobalsIndex` (`src/query/globals-index.ts`) | Namespaces, duplicates, definition rules with paths, and GR / NE need one structure (US-5, US-9). | Repeated scans, and two definitions of GR. |
| Container kind table and `ViewRuleSpec` generator (`src/mutator/rule-specs.ts`) | Eight containers × eight kinds of FR-002, in one place. | Per-writer lists drifting from FR-002. |
| Recursive move boundary resolver (P19) | The step helper is limited to depth 2. | Silent no-ops for real moves at depth ≥ 3. |
| Pairing options on view and global writes (P15, P20) | Folder moves change snapshot frames; global renames change written texts and definition frames. | Folder moves and renames with references throw, or INV-8 is unguarded. |
| Literal-bounded token recovery of an invalid `order` (P13) | Neither the AST nor the CST holds the written literal. | The required written value cannot be reported or replaced exactly. |
| `nullableNumber` field kind | `order` in the CLI (P14). | `--order` as JSON. |

No new dependency.

## Decomposition by phase

Every task's acceptance is: code, plus `npm run lint`, plus a narrow run of its named test files through the wrapper. The matrix rows come from stage 4. "Wv" below means the lc4m-15.29 obligations in `tests/helpers/view-writes.ts`: output validates, reads back equal to LikeC4, SURV (INV-9), LINK (INV-8). Full-suite runs follow the test schedule above (wave ends only).

### Phase Setup

- **T001 [TEST] — Fixtures.**
  - **Files:** `tests/fixtures/styles-catalog/`, `tests/fixtures/styles-flows/` (new, multi-file, neutral names, unrelated kinds, tags and custom colors; INV-6, SC-002).
  - **Mechanism:** coverage is defined over the **legal** rule/container pairs of KT (P4). Every allowed pair of all eight containers appears at least once across the two fixtures:
    - `style` with every `FqnExpr` target form (`*`, a reference, `.*`, `.**`, `._`, `element.kind` and `element.tag` with `=` and `!=`) in element and dynamic views. Deployment-view `style` uses node and instance targets only.
    - every `StyleProperty` alternative (`sizing` included) and `notation`;
    - `rank` with each `RankValue` and without one;
    - groups nested to depth ≥ 3, with and without title and props, holding include, exclude, `global predicate` and groups;
    - a group with only props;
    - `global predicate` at the top level of element views, inside groups, and at the top level of dynamic views;
    - `global style` at the top level of element and dynamic views and in shared `views`-block styles;
    - `includeAncestors` in deployment views, written twice in one view;
    - `order`, `routing`, `variant`, `autoLayout … ortho`;
    - several `views` blocks per file, with and without folder (a blank folder too), holding shared `style` and `global style`;
    - a block without views, and a block with only deployment views;
    - `global { }` blocks in several files with every definition type in mixed order and all their legal rule kinds, two `global` blocks in one file, and element, deployment-node, instance and `navigateTo` references inside definitions of both namespaces;
    - every deployment view with a nonempty computed node set: targeted includes such as `include env.n.i` or a wildcard, not relying on `include env.**`;
    - **the INV-7 addition input:** a `global` predicate group whose predicate names an element by a short name. This is the input of the addition case in T026;
    - a CRLF file.
  - Illegal pairs (`global style` in a group or a deployment view, `rank` in a group, `exclude` in a dynamic view or dynamic group) and inputs with LikeC4 errors (duplicates, invalid `order` literals) are **only** inline inputs of the rejection and read tests, never fixtures.
  - **Gate:** both fixtures pass `expectValidLikeC4`, asserted as a precondition by each consuming test file.

### Phase Foundational (BLOCKING)

- **T002 — Oracle: computed details.**
  - **File:** `tests/helpers/likec4-model.ts`.
  - **Mechanism:** `computedViews` keeps `nodes` / `edges` / `steps` / `autoLayout` unchanged and adds:
    - `nodeDetails`: per node id, `parent`, `kind`, `color`, `shape`, `style`, `notation` and `title`;
    - `groups`: computed `@grN` nodes as a tree of `{ title, color, style, parent, members }`, compared by structure, not by id (FOR-PLAN);
    - `ranks`, `variant`, `routing`, `order` and `title` (the folder path).
  - **Deployment views are proven by computed views like the others (FR-001, SC-004).** No parse-only fallback. Consuming tests assert a nonempty computed node set and the presence of each node a style write targets as preconditions.
  - That `include env.**` computes an empty deployment view is recorded in the test plan as a separate investigation. Fixtures do not depend on that selector.
  - **Gate:** existing oracle consumers unchanged (narrow: `tests/likec4-validate-oracle.test.ts`, `tests/mutator/title-slash.test.ts`, `tests/query/views-read.test.ts`). The consuming product tests (T007, T016, T021 rows) assert as preconditions that the fixtures validate, that every deployment view computes a nonempty node set holding each styled node, and the computed style of a targeted deployment node; there is no standalone fixture or oracle test.
- **T003 — Oracle: parsed rules, blocks, globals (staged contract, P17).**
  - **File:** `tests/helpers/likec4-model.ts`.
  - **Mechanism:**
    - new `Reported*` shapes as separate types or optional members: rule fields and paths, view properties, `ReportedViewsBlock`, `ReportedGlobals`;
    - mapping functions per kind onto LikeC4's parsed shapes, with labelled INV-4 branches: D18 written forms; `sizing` dropped from LikeC4's side; an absent rank read as `same`; own routing; a dropped `order`; duplicate and empty definitions;
    - `parsedGlobals(files)`: per document `c4Globals`, plus the project merge;
    - `expectViewsBlocksAgreeWithLikeC4`, which compares shared styles with the `prepended` rules of element and dynamic views, and none for deployment views;
    - `expectGlobalsAgreeWithLikeC4`;
    - `linkedCatalogueReferences` reports the linker targets of `ViewRuleGlobalPredicateRef`, `DynamicViewGlobalPredicateRef` and `ViewRuleGlobalStyle` behind an opt-in option, which T006 turns on together with the library's catalogue entries (Changelog).
  - `tests/types/view-contract.ts` keeps its existing obligations unchanged in this task. `expectSameRules` is not switched.
  - **Gate:** `npm run lint`; narrow runs of `tests/query/views-read.test.ts` and `tests/query/view-rules-read.test.ts` unchanged and green.
- **T004 — ViewIndex: rule tree, blocks, properties.**
  - **File:** `src/query/view-index.ts`.
  - **Mechanism:**
    - `ViewRuleEntry` gains `path`, `members` (for groups, recursive to any depth) and `parent`. `rules` stays top level.
    - Block entries: file, document, ordinal in the file, folder node, shared-style entries with paths `[i]`, and declarations.
    - The `order`, `routing` and `variant` property nodes of each declaration.
  - **Gate:** narrow runs of the index consumers, unchanged and green: `tests/query/views-read.test.ts`, `view-rules-read.test.ts`, `view-steps-read.test.ts`, `view-resolution.test.ts`, `reference-catalogue.test.ts`, `tests/mutator/view-rules-write.test.ts`, `views-remove.test.ts`.
- **T005 — GlobalsIndex and GR / NE.**
  - **Files:** `src/query/globals-index.ts` (new), `src/query/view-resolver.ts`, `src/mutator/mutator.ts` (`rebuildQueries`).
  - **Mechanism:**
    - definitions in LikeC4 document order;
    - per namespace and name: the declarations, with `declarationCount`;
    - definition rules with paths;
    - GR (P7) and NE (P8) defined here;
    - the resolver exposes GR for a view place and for a block place.
  - **Gate:** `tsc`. Behaviour is covered by T006 and T010.
- **T006 — Catalogue and snapshot for global references (P15).**
  - **Files:** `src/query/reference-catalogue.ts`, `src/query/reference-snapshot.ts` (the `global:<type>:<name>#k` frame for the bodies of global definitions; `global-reference` records keyed with their written name text), `src/mutator/rename-ops.ts` (`Substitution.target` passes `{ global }` through).
  - **Gate:**
    - `tests/query/reference-catalogue.test.ts` and `tests/query/reference-snapshot.test.ts` extended: every global reference of both fixtures has the linker's target, unresolved ones included (an element view's `global predicate` to a dynamic group);
    - equal reference texts in two definitions keep distinct keys (distinct `global:` frames);
    - existing assertions unchanged.

### Phase — US-1 to US-5: read API (MVP)

- **T007 — Structured rules with paths (US-1, US-2).**
  - **Files:** `src/query/view-query.ts`, `src/query/types.ts`, `src/index.ts`, `tests/helpers/likec4-model.ts` (the `expectSameRules` switch), `tests/types/view-contract.ts` (strengthened for `ViewRuleInfo` fields and paths, P17), README "Views › Reading › Rules"; new `tests/query/view-styles-read.test.ts`.
  - **Mechanism:**
    - the rule builder reports `path` and the per-kind fields of US-1 and US-2;
    - targets reuse `PredicateReader`'s element-expression reading, resolved per P5;
    - style fields come from `readElementStyleProps` (`sizing` not reported, D188);
    - `notation` is single-line;
    - nested rules are recursive;
    - `rank` reports its value only when written;
    - global references are `ViewReference` with GR.
  - The rule builder is shared with T009 and T010. `ViewOpaqueRuleKind` stays exported, its JSDoc stating that the kinds are now structured (INV-7, additive).
  - **Gate (class)** — bounded to the containers this task publishes (element, dynamic and deployment views, and groups):
    - on both fixtures, every rule of every view at every depth equals LikeC4's parsed rule field by field;
    - every target form, style property and legal rule/container pair of those containers appears in a compared example;
    - dedicated INV-4 examples: D18 forms, `sizing`, absent rank, `includeAncestors` written twice;
    - a read on a workspace with a syntax error elsewhere succeeds;
    - narrow runs of `views-read.test.ts`, `view-rules-read.test.ts` and `view-styles-read.test.ts` green under the field comparison (SC-002, SC-007);
    - lint green with the strengthened contract.
  - Block and global-group pairs close in T009 and T010.
- **T008 — View properties (US-3).**
  - **Files:** `src/query/view-query.ts`, `src/query/types.ts`, the oracle comparison of `order` / `variant` / `routing` in `expectViewsAgreeWithLikeC4`, `tests/types/view-contract.ts` (strengthened for the properties), README; new `tests/query/view-properties-read.test.ts`.
  - **Mechanism:** P13. Two functions:
    - the literal-bounded token recovery, which returns the value and its span;
    - LikeC4's applicability predicate.
  - **Gate (class):**
    - every view of both fixtures equals LikeC4's parsed `order`, `variant` and routing under the labelled exceptions;
    - inline inputs, each reading `value: -1 | 1.5` (the written literal) with `inModel` equal to LikeC4's applicability for that text (false for the layouts LikeC4 drops; for a comment between `order` and a `-` literal LikeC4 applies the unsigned value, spec INV-4): negative and fractional literals before `;` (`order -1;`), before following same-line syntax (`order -1 include * }`, `order 1.5 include * }`), before `}` (`order 1.5 }`), with a newline between the keyword and the literal, and with a comment between them; the span is observed through T019's writes;
    - a repeated `order` reads the first;
    - a valid `order 3` reads `{ value: 3, inModel: true }` and agrees with LikeC4;
    - a view `routing` with an `autoLayout` routing reports both, and LikeC4's effective routing equals "the property, else the last `autoLayout`";
    - `autoLayout.routing` read.
- **T009 — `listViewsBlocks` (US-4).**
  - **Files:** `src/query/view-query.ts`, `src/mutator/mutator.ts`, `src/query/types.ts`, `src/index.ts`, `src/cli/read-commands.ts` (`list-views-blocks`, filter `file`), `tests/types/view-contract.ts` (`ViewsBlockInfo → ReportedViewsBlock`), README; new `tests/query/views-blocks-read.test.ts`, cases in `tests/cli/cli-read-commands.test.ts`.
  - **Gate (class):**
    - every block of both fixtures: folder (LikeC4 normalization), ids in source order, shared styles through `expectViewsBlocksAgreeWithLikeC4`, including a block without views and one with only deployment views;
    - every legal `views`-block pair of KT (`style` with its target forms and style properties, `globalStyle`) appears in a compared example;
    - the `file` filter;
    - the read command `--json` equals the method's value, and the text form exits 0.
- **T010 — `getGlobals` (US-5).**
  - **Files:** `src/query/globals-query.ts` (new), `src/mutator/mutator.ts`, `src/query/types.ts`, `src/index.ts`, `src/cli/read-commands.ts` (`get-globals`), `tests/types/view-contract.ts` (`GlobalsInfo → ReportedGlobals`), README; new `tests/query/globals-read.test.ts`, cases in `tests/cli/cli-read-commands.test.ts`.
  - **Gate (class):**
    - both fixtures equal `parsedGlobals` (per document and merged) field by field;
    - every legal global-group pair of KT appears in a compared example: include and exclude in predicate groups, include in dynamic groups, `style` in style groups, plus the targets and fields of global styles;
    - a duplicate name is reported for each definition (inline input);
    - a name reused across namespaces;
    - an empty group reported as written;
    - references inside globals equal the linker's targets;
    - the read command `--json` equals the method's value.

### Phase — Write foundation (BLOCKING for US-6 to US-10)

- **T011 — Rule specs and generation.**
  - **Files:** `src/mutator/rule-specs.ts` (new: `ViewRuleSpec`, `ViewRulePatch`, KT), `src/mutator/codegen.ts` (`generateRule` per kind, P18), `src/parser/grammar.ts` (a probe `parseRuleTargets(text, place)` returning exactly one `FqnExpressions` with no trailing comma, with the `tokensWithin` guard; probe wrappers for a view body, group, `views` block and global group), `src/index.ts`.
  - **Gate:** `tsc`; narrow runs of `tests/mutator/codegen.test.ts` and `tests/mutator/insert-layout.test.ts` unchanged.
- **T012 — Rule check per container.**
  - **Files:** `src/mutator/rule-specs.ts`, `src/mutator/write-checks.ts`.
  - **Mechanism:** `checkRuleSpec`:
    - KT;
    - targets through the probe, resolved per P5;
    - `element.kind` / `element.tag` declared, and rejected as targets in a deployment view's `style`;
    - style values through `checkStyle(…, 'element')`;
    - group props `color`, `border`, `opacity` through the same checks;
    - RS (P6);
    - GR for global references;
    - notation and title without line breaks;
    - nested rules recursively, under the group's KT entry;
    - `include` / `exclude` delegate to `checkViewRule`.
  - **Gate:** narrow runs of `view-includes`, `view-rules-write` and `write-value-checks` tests unchanged.
- **T013 — Addresses, insertion anchors, recursive boundaries.**
  - **Files:** `src/mutator/view-address.ts`, `src/mutator/body-layout.ts`.
  - **Mechanism:**
    - `ruleAt` resolves P2 addresses at any depth, with a text guard and fields `<f>.index` / `<f>.path` / `<f>.text`;
    - `ruleInsertion(view, { before } | { into })`;
    - `ruleBoundary(view, to)` implements P19: parent path, terminal, own-boundary test, self or descendant test;
    - `BodyInsertions.forRuleContainer` for group bodies (props first, then rules), `views` blocks and global groups.
  - **Gate:** narrow run of `insert-layout.test.ts` unchanged. The boundary classes are gated in T018.
- **T014 — Placement for `global` and folder blocks; pairing option.**
  - **Files:** `src/mutator/block-placement.ts` (`BlockKeyword` + `global`, chooser by folder, optional header), `src/mutator/mutator.ts` (`writeViewEdits` / `rejectChangedReferences` take an optional `PairingOptions` with `expectedPrefix` and `expectedTarget`, used by P20 and P15).
  - **Gate:** narrow runs of the deployment and view placement tests (`deployment-nodes-add`, `views-add`) unchanged. The pairing is gated in T020 and T024.
- **T015 — Field kind `nullableNumber`.**
  - **Files:** `src/mutations-file.ts`, `src/cli/encoding.ts`.
  - **Gate:** build and lint only. The decoder is asserted through `update-view --order` / `--unset-order` in T019.

STOP after G3: narrow runs of the test files named in T011–T015 unchanged and green; lint green.

### Phase — US-6, US-7: view rule and property writers

- **T016 — Add, replace and remove every kind, nested (US-6).**
  - **Files:** `src/mutator/mutator.ts`, `src/mutator/view-ops.ts`, `src/mutations-file.ts` (`requireRule` becomes a strict per-kind `ViewRuleSpec` validator; addresses with `path`; `addViewRule.into`), README "Writing rules"; new `tests/mutator/view-styles-write.test.ts`, `tests/cli/cli-apply-view-styles.test.ts`. Rewrites the pinned `tests/cli/cli-apply-views.test.ts:212` and the pinned cases of `tests/mutator/view-rules-write.test.ts` (SC-007).
  - **Gate (class):**
    - for each legal kind × container of KT on the three view types and groups, the computed view equals the hand-written expectation (FR-001, SC-004):
      - node color, shape, icon, notation and style fields after `style`, deployment views included through targeted nodes;
      - group nodes, parents and titles after `group`, a nested group included;
      - `ranks` after `rank`;
      - ancestors after `includeAncestors true`;
      - nodes after `global predicate`;
      - node style after `global style`;
    - other rules keep order and bytes (INV-5);
    - every FR-002 rejection class of US-6 is rejected with its field and sources byte-identical (SC-005), including the illegal pairs and `element.kind` in a deployment `style`; through `apply` it exits 1 with `mutations[i].rule.<f>`;
    - Wv on accepted writes.
- **T017 — `updateViewRule` (D187).**
  - **Files:** `src/mutator/mutator.ts`, `src/mutator/view-ops.ts` (`buildMergeStyleEdits` for style fields, a field removal for `null`, header token edits for title and props, rank value and targets, `includeAncestors` value, global name), apply operation, README; new `tests/mutator/view-rules-update.test.ts`.
  - **Gate (class):**
    - each patchable field of each kind (MERGE / REPLACE / `null`) reads back as patched;
    - the computed view equals the expectation, a nested group edited;
    - untouched text byte-identical (INV-5, CRLF included);
    - removing the last style field leaves `{ }` and validates;
    - a predicate rule patch rejected;
    - the US-6 rejections on `patch.<f>`;
    - Wv; `apply` and CLI cases.
- **T018 — `moveViewRule` (D178, P19).**
  - **Files:** `src/mutator/mutator.ts`, `src/mutator/view-ops.ts` (remove-plus-insert edits on `ruleBoundary`), apply operation, README; new `tests/mutator/view-rules-move.test.ts`.
  - **Gate (class)** — boundary classes at depth 1, 2 and ≥ 3:
    - top level ↔ top level;
    - into, out of and between groups;
    - non-adjacent siblings inside one outer group at depth 3 (`[0,0,0] → [0,0,2]` is a real reorder);
    - a transfer between nested groups (`[0,0,0] → [0,1,0]`);
    - real own-boundary no-ops (`[0,0,0] → [0,0,0]` and `→ [0,0,1]`) changing nothing;
    - addresses in the pre-move state;
    - a group into itself or a descendant rejected; a kind the destination does not allow rejected (KT);
    - the computed groups and parents equal the expectation;
    - Wv; `apply` and CLI cases.
- **T019 — `updateView` `order`, `routing`, `variant` (US-7).**
  - **Files:** `src/mutator/view-ops.ts`, `src/mutator/mutator.ts`, `src/mutations-file.ts` (`order` as `nullableNumber`, `routing` / `variant` as `nullableString`), README "Updating views"; new `tests/mutator/views-update-properties.test.ts`.
  - **Gate (class):**
    - each property: replace, insert, `null` removes;
    - every T008 invalid-literal layout (before `;`, before following same-line syntax, before `}`, keyword and literal on different lines) is replaced and, separately, removed over exactly the span of P13. The bytes before and after the span (the `;`, the following rule, the `}`, the newline layout outside the span) are byte-identical, and the result parses and validates;
    - LikeC4's parsed and computed values carry the value (computed routing for `ortho` only);
    - rejections (negative, non-integer or unsafe `order`; keywords outside the set; `variant` outside dynamic views) byte-identical;
    - a view `routing` while an `autoLayout` routing exists is accepted (INV-1);
    - `update-view --order 3` and `--unset-order` write what `apply` writes.

End of wave 1 (after T019): full suite in three parts.

### Phase — US-8: folders and `views` blocks

- **T020 — View folder and `addView({ folder })` (D180, P12, P20).**
  - **Files:** `src/mutator/mutator.ts`, `src/mutator/view-ops.ts`, `src/mutator/block-placement.ts`, `src/mutations-file.ts` (`updateView.folder`, `addView.folder`), README "View folders and views blocks"; new `tests/mutator/views-folders.test.ts`.
  - **Gate (class):**
    - moves into an existing block and into a new block at the end of the file, each with references inside the moved declaration (a rule reference, a `navigateTo`, an `extends`) and in other views of both blocks. LINK holds: every carried and surviving reference is paired and keeps its target; no exemption;
    - a move to a block without folder (`null`, `''`); the same folder as a no-op;
    - the left block stays;
    - the computed title is `<folder> / <title or id>`;
    - the moved text is byte-identical apart from indentation (INV-5);
    - the new block's shared styles apply in the computed view;
    - Wv (INV-8, INV-9);
    - rejections: a line break, an unknown view;
    - `addView` with and without `folder`.
- **T021 — Block folder and shared styles.**
  - **Files:** `src/mutator/mutator.ts` (`updateViewsBlock`, `addViewsBlockStyle`, `updateViewsBlockStyle`, `removeViewsBlockStyle`), `src/mutator/view-ops.ts`, four apply operations, README; new `tests/mutator/views-blocks-write.test.ts`.
  - **Gate (class):**
    - each operation reads back;
    - every element and dynamic view of the block computes with the shared style, and deployment views are unchanged;
    - folder set and removed;
    - rejections: unknown block address, a kind outside `style` / `globalStyle` (KT), every US-6 rule check in the block scope, a line break in the folder; all byte-identical;
    - `apply` and CLI cases.

### Phase — US-9: global definitions

- **T022 — Add global definitions.**
  - **Files:** `src/mutator/global-ops.ts` (new), `src/mutator/mutator.ts`, four apply operations, README "Global block"; new `tests/mutator/globals-add.test.ts`.
  - **Gate (class):**
    - each type added reads back as in US-5;
    - a view referencing it computes with it;
    - file choice: explicit file, default order, a file with no `global` block;
    - rejections: name not one `Id`, name used in its namespace, empty definition (NE), `exclude` in a dynamic group, rule checks; all byte-identical;
    - `apply` and CLI cases.
- **T023 — Global style update and group rules (D195).**
  - **Files:** `src/mutator/global-ops.ts`, `src/mutator/mutator.ts` (`updateGlobalStyle`, `addGlobalRule`, `updateGlobalRule`, `removeGlobalRule`), four apply operations, README; new `tests/mutator/globals-rules.test.ts`.
  - **Gate (class):**
    - library, `apply` and CLI each cover a kind change, an expression change and a rejected replacement;
    - the last predicate of a group changed without emptying it;
    - removing the last rule rejected (NE);
    - computed views referencing the group equal the expectation;
    - rejections byte-identical (INV-2, INV-10).
- **T024 — `renameGlobal` (D183, P15).**
  - **Files:** `src/mutator/global-ops.ts`, `src/mutator/mutator.ts` (rename through the T014 pairing option with both translations of P15), apply operation, README "Reference policy"; new `tests/mutator/globals-rename.test.ts`.
  - **Gate (class):**
    - renames in **both namespaces**: a predicate group, a dynamic predicate group, a global style, a style group;
    - each with incoming references from view rules, nested groups and shared block styles (a block with views, without views, with only deployment views) across files, rewritten and paired under the translated prefix and target;
    - each renamed definition carries resolved element, deployment and `navigateTo` references in its body, paired under the translated frame, targets unchanged;
    - nothing is exempted, and the comparison reports no change;
    - a same-named definition in the other namespace is untouched;
    - computed views are unchanged except the name;
    - an ambiguous or unknown definition is rejected; rejected writes leave every file byte-identical (FR-003);
    - `apply` and CLI cases.
- **T025 — `removeGlobal` with cascade, and CP.**
  - **Files:** `src/mutator/mutator.ts`, `src/mutator/cascade-ops.ts` (CP; `global-reference` added to `CASCADED_ROLES`), `src/mutator/write-checks.ts` (`RemovalReference.viewsBlock`), apply operation, README "Reference policy"; new `tests/mutator/globals-remove.test.ts`.
  - **Gate (class):**
    - default and cascade modes for references in view rules, nested groups and the three block forms (SC-006);
    - the protected last-content case;
    - INV-9;
    - a cascade rejected for a view in the second file leaves the first byte-identical (FR-003);
    - the CP change on `removeElement` with cascade (a view kept alive by a `global predicate` to a non-empty group is accepted), as a dedicated test listed for CHANGELOG.

### Phase — US-10: references inside `global { }`

- **T026 — Globals modelled: the switch (D184, D194, INV-7).** Requires planning.
  - **Files:** `src/query/reference-catalogue.ts`, `src/query/unmodelled.ts`, `src/query/kind-places.ts`, `src/mutator/cascade-ops.ts` (definition containers; the NE report, rejected in both modes), `src/mutator/mutator.ts` (`removeDeploymentExtend`'s listing includes catalogue entries inside globals that resolve into the block's nodes and instances, in its existing error form; `RemovalReference.global`; additions no longer reach the inventory for globals), `src/mutator/write-checks.ts`, README "Reference policy".
  - **Pinned tests rewritten (SC-007):** `tests/query/reference-catalogue.test.ts`, `tests/query/kind-places.test.ts`, `tests/mutator/add-references-stability.test.ts`, `rename-element.test.ts`, `move-element.test.ts`, `specification-rename-remove.test.ts`, `remove-element-references.test.ts`, `deployment-remove-references.test.ts`, `views-remove.test.ts`; `specification-write.test.ts` and `view-rules-write.test.ts` are run narrowly and kept unchanged (no assertion INV-7 changes was found in them; a red case there is handled under testing guidelines §9, never by weakening).
  - **Oracle:** `tests/helpers/likec4-model.ts` changes in this same commit: its Globals boundary (`unmodelledContainer`, `fqnRefRole` for global containers, `linkedKindReferences.unmodelled`) switches with the library's.
  - **Mechanism:** P16.
  - **The INV-7 addition case** is in the rewritten `tests/mutator/add-references-stability.test.ts`, on the T001 input. An `addElement` whose new name is written inside a global predicate is accepted when no resolution changes, and rejected on `name` when it would capture the reference (INV-8).
  - **Gate (class):**
    - every rewritten pinned test asserts its US-10 row outcome;
    - catalogue roles inside globals equal the linker's classification;
    - narrow runs of the rewritten pinned files and of `tests/query/kind-places.test.ts`, `tests/cli/cli-apply-references.test.ts` and `tests/cli/cli-apply-rename-move.test.ts`.
- **T027 [TEST] — US-10 matrix and `apply` families.**
  - **Files:** new `tests/mutator/global-references.test.ts`, `tests/cli/cli-apply-global-references.test.ts`.
  - **Mechanism:**
    - each US-10 row in its default outcome and, where the operation has one, its cascade outcome;
    - LikeC4 validates accepted results; sources are byte-identical after rejections;
    - `removeDeploymentExtend` with a referenced node and with a referenced instance (RES-spec-1);
    - the `removeView` cascade row: the declaration is absent and every other computed named view is kept (INV-9, RES-spec-2);
    - INV-10: the last predicate, the last global-style target and the last style-group rule each rejected in both modes;
    - INV-8 on renames and moves;
    - the addition families `addDeploymentNode`, `addDeploymentInstance` and `addView` with a name written inside a global (INV-7);
    - one `apply` test per family (element, deployment, view, kind / tag).
  - **Gate:** every row and mode has a passing test (SC-006).

### Phase Polish

- **T028 — README consolidation.**
  - **File:** `README.md`.
  - **Mechanism:**
    - "Views" gains rule kinds and their checks, paths and moves, properties, "View folders and views blocks" and "Global block";
    - "Reference policy" gains D183, D184 and the US-10 table, and additions with names inside globals;
    - "Rejected writes" gains rows for the new operations;
    - the CLI operation and read tables are updated (D190, D196).
  - **Gate:** at review, the README tables match the code's tables (no README-reading test); lint.
- **T029 — Coverage rows.**
  - **File:** `docs/likec4-coverage.md`.
  - **Mechanism:**
    - the rows of parts A and C of lc4m-15.32;
    - `ViewRoutingProperty`, `EdgeRoutingValue`, `ViewRuleAutoLayout` › `routing`, `FqnExpressions`, `StyleProperty` › view, deployment view and global `style` rules, `ColorProperty` / `BorderProperty` / `OpacityProperty` (groups and view styles), `NotationProperty`;
    - every row whose notes call global blocks unmodelled (`FqnRef`, `ViewRef`, the kind and tag reference rows, the legend);
    - each row `yes`, `n/a` with a reason, or `partial` naming the limit (Markdown, `sizing`, moves across files).
  - **Gate:** `npm run lint` (fingerprints unchanged) (SC-001).
- **T030 — CHANGELOG.**
  - **File:** `CHANGELOG.md`.
  - **Mechanism:** a `[0.13.0]` section.
    - **Added:** the reads, the 16 operations and commands, the new fields, `nullableNumber`.
    - **Changed (INV-7 exceptions):**
      - the former opaque kinds gain fields and paths;
      - `addViewRule` / `replaceViewRule` take every kind except `autoLayout`;
      - references inside `global { }` follow US-10;
      - additions are no longer rejected for names inside `global { }`;
      - content counts `global predicate` references to non-empty groups (CP).
  - **Gate:** each INV-7 exception and Added item has an entry; no internal names.
- **T031 — Version 0.13.0 (last task, end of wave 2).**
  - **Files:** `package.json`, `package-lock.json`, `docs/likec4-coverage.md` (title), `CHANGELOG.md` (date).
  - **Gate:** `npm run lint`, the full suite in three parts, `npm run build`. Not pushed, tagged or published (SC-009).

## Streams and groups

| Stream | Repository (exactly one) | Group | Tasks in order | Group rationale |
|---|---|---|---|---|
| S1 | likec4-mutator | G1 Oracle and read foundation | T001, T002, T003, T004, T005, T006 | Fixtures, oracle and indexes every read and write consumes; reviewed before any public surface depends on them. |
| S1 | likec4-mutator | G2 Read API | T007, T008, T009, T010 | US-1 to US-5, the MVP; each read is fully compared, closes the KT pairs of its surface, and strengthens its type contract in the commit that publishes it (P4, P17). |
| S1 | likec4-mutator | G3 Write foundation | T011, T012, T013, T014, T015 | Shared write seams: spec and generator, KT check, addresses and recursive boundaries, placement and pairing option, field kind. |
| S1 | likec4-mutator | G4 View rule and property writers | T016, T017, T018, T019 | US-6 and US-7 share `view-ops.ts`, `ruleAt`, `checkRuleSpec` and the computed-view expectations. |
| S1 | likec4-mutator | G5 Folders and blocks | T020, T021 | US-8: one mechanism, a block as the container (folder placement with relocation pairing, block-level styles). |
| S1 | likec4-mutator | G6 Global definitions | T022, T023, T024, T025 | US-9 shares `global-ops.ts`, GR, NE, the global placement and the pairing option. |
| S1 | likec4-mutator | G7 References inside globals | T026, T027 | US-10: one boundary switch landing atomically with its pinned-test rewrites, and its row matrix reviewed with it. |
| S1 | likec4-mutator | G8 Docs and release | T028, T029, T030, T031 | Cross-cutting documentation of the finished surface; the version last. |

No solo groups. Waves of 20 commits: wave 1 is G1 to G4 (19 tasks, ending with T019); wave 2 is G5 to G8 (12 tasks, ending with T031).

## Dependencies and build order

- The order inside each group is the order of the table (T001 → … → T031 is a topological order).
- G1:
  - T001 → T002 → T003. T002 asserts its nonempty deployment preconditions on the T001 fixtures.
  - T004 → T005 → T006.
- G2 needs G1. T007 needs T003 (staged shapes), T004 and T005. T008 and T009 need T004. T009 and T010 reuse T007's rule builder. T010 needs T005. **STOP & VALIDATE: MVP.**
- G3 needs G2. T012 needs T011. T013 needs T004. T014 (placement, pairing option) needs the existing snapshot API only. T015 is independent.
- G4 needs G3. T016 → T017 → T018 → T019. T018 needs T013's `ruleBoundary`; T019 needs T015 and T008's literal span.
- G5 needs G4 and T014.
- G6 needs G3, T006 (global frames and keys) and G4 (style patching in T023 reuses T017). T024 needs T014's pairing option. T025 needs T024.
- G7 needs G6 (NE and CP before the switch). T027 needs T026.
- G8 needs every other group. T031 is last.

## Delivery strategy

1. **MVP = G1 + G2 (reads).** STOP & VALIDATE:
   - narrow runs of every test file named in T001–T010 green;
   - every read compared field by field on both fixtures;
   - the full KT legal-pair union compared across T007 (views and groups), T009 (`views` blocks) and T010 (global groups);
   - every INV-4 exception shown by a dedicated example (SC-002);
   - the strengthened type contracts compile (lint).
2. **G3.** STOP: narrow runs of the files named in T011–T015 unchanged and green; lint.
3. **G4.** STOP:
   - FR-001 computed-view expectations per legal kind and container, deployment views included;
   - SC-005 rejection classes;
   - the invalid-`order` replacement and removal byte-exact;
   - Wv; `apply` / CLI cases.
   - **End of wave 1:** full suite in three parts.
4. **G5 + G6.** STOP: relocation LINK on folder moves; rename pairing in both namespaces; rename and remove of referenced globals in both modes (SC-006); FR-003 atomicity (narrow runs of the T020–T025 files).
5. **G7.** STOP: the US-10 matrix green; the rewritten pinned files green in narrow runs (SC-007); the INV-7 addition case.
6. **G8.** STOP, at the end of wave 2: `npm run lint`, the full suite in three parts, `npm run build` (T031). The release is prepared, not published.

## Risks and rollback

- **The T026 boundary switch** changes every removal, rename, kind and addition policy at once. Mitigations: one commit with the pinned-test rewrites; narrow runs of those files and of the CLI reference files; the T027 matrix; the full suite at the end of wave 2. Rollback: revert T026 alone (G6 does not depend on it).
- **The deployment selector `include env.**`** computed an empty deployment view (spike). It is recorded for separate investigation in the test plan. The oracle is not weakened: fixtures use targeted includes, and every deployment style write is asserted on computed node styles (T002 preconditions).
- **Pairing translations (P15, P20)** depend on locating the moved declaration's new frames, and on rewriting exactly the old name in incoming prefixes and the definition frame. A mismatch surfaces as the snapshot's internal "not found" error. T020 and T024 gate both directions with references inside and outside the moved or renamed construct.
- **Token recovery of an invalid `order`** reads the lexer stream after the keyword, consumes exactly one numeric literal (optional `-`, digits, optional fraction) across hidden tokens, and keeps its span. Text after `order` that is not such a literal reads as no value, with `inModel: false`. T008 and T019 gate the layout classes.
- **Insertion into single-line groups and blocks.** `BodyInsertions` rewrites the block. `applyEditsToFile` refuses unparsable output, and the tests cover `{ }`, one-line and CRLF bodies.
- **Probe parsers for targets and rules** could accept text that escapes its place. The `tokensWithin` guard is reused, and escape cases are in the T016 rejection class.
- **Load on the shared host.** CLI cases run in process; runs go only through the wrapper, per the test schedule.
- **Rollback.** Each group is a contiguous series of commits; nothing is pushed; a failing group is reverted without touching earlier ones.

## Known residuals

- RES-spec-1 (`removeDeploymentExtend` row: nodes and instances of the removed block). Carrier: plan critique round 1, checked clean. Honoured by T026 (listing) and T027 (a referenced-node test and a referenced-instance test).
- RES-spec-2 (INV-9 and SC-004 exception for the view `removeView` removes). Carrier: plan critique round 1, checked clean. Honoured by T027 and `expectComputedViewsSurvive(removedId)`.
- RES-plan-1 · MAJOR · owner's round limit · stage 3, round 2 · invalid-`order` recovery bounded by the numeric literal rather than the line (P13, T008, T019, Risks: literal tokens across hidden tokens; exact span carried into replacement and removal) — fix of the last round without critique → carrier: test-plan critique
- RES-plan-2 · MAJOR · owner's round limit · stage 3, round 2 · `renameGlobal` pairing with `expectedPrefix` as well as `expectedTarget` (P15, T006, T014, T024: incoming references with the text translated and the target translated; references inside the renamed definition with the frame translated and targets unchanged; nothing exempted) — fix of the last round without critique → carrier: test-plan critique
- RES-tests-10 · MAJOR · owner's round limit · stage 4, round 1 · F11: T008's gate reads `inModel` as LikeC4's applicability, comment layouts included (spec INV-4 repair) — plan fix of the last test-plan round without critique → carrier: tree completeness critic

## Traceability to the spec

| Spec id | Task(s) |
|---|---|
| US-1 | T001, T003, T004, T007 |
| US-2 | T003, T004, T005, T007 |
| US-3 | T008 |
| US-4 | T003, T004, T009 |
| US-5 | T003, T005, T010 |
| US-6 | T011, T012, T013, T016, T017, T018 |
| US-7 | T008 (literal span), T015, T019 |
| US-8 | T014, T020, T021 |
| US-9 | T005, T014, T022, T023, T024, T025 |
| US-10 | T006, T026, T027 |
| US-11 | T009, T010, T015, T016–T025 (P1), T027, T028 |
| INV-1 | T002, T016–T025, T027 |
| INV-2 | T012, T016–T025, T027 |
| INV-3 | T005, T010, T013, T016–T025 |
| INV-4 | T003, T007, T008, T009, T010 |
| INV-5 | T013, T016–T020 |
| INV-6 | T001, T012 |
| INV-7 | T004, T007, T016, T026 (incl. the addition case), T027, T030 |
| INV-8 | T006, T014 (P15, P20), T016–T021, T024, T026, T027 |
| INV-9 | T002, T016–T021, T025, T027 |
| INV-10 | T005 (NE), T022, T023, T026, T027 |
| FR-001 | T002, T016, T017, T018, T021, T023 |
| FR-002 | T011, T012, T016, T019, T021, T022 |
| FR-003 | T024, T025, T026 |
| SC-001 | T029 |
| SC-002 | T001, T003, T007–T010 (KT union at the MVP stop) |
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
| D180 | T014, T020 (P12, P20) |
| D181 | T008, T019 (P13) |
| D182 | T005, T010, T022, T023 (P10, P11) |
| D183 | T006, T014, T024, T025 (P9, P15) |
| D184 | T026, T027 (P16) |
| D185 | T005, T007 (P7) |
| D186 | T012, T016–T023 |
| D187 | T017, T023 (P3) |
| D188 | T003, T007 |
| D189 | T002, T003 |
| D190 | T016–T025 (P1), T028 |
| D191 | T011, T012 (P18) |
| D192 | T030, T031 (P21) |
| D193 | n/a: process decision; no product task |
| D194 | T026, T027 |
| D195 | T023 |
| D196 | P1; T009, T010, T016–T025 (operation, command and README with each library task), T028 |
| RES-spec-1, RES-spec-2 | T026, T027 |
| RES-plan-1 | T008, T019 |
| RES-plan-2 | T006, T014, T024 |
| FOR-PLAN (prev-linked `FqnExpressions`; `RULE_KINDS`; title path; `@grN` by structure; `IGNORED_REFERENCE_TYPES` / `Globals`; `contentCount`) | T011; T004; T002; T002; T006, T026; T025 |

## Changelog
- 2026-10-27 · After PLAN-READY, from the test-plan author's friction (stage 4): T002's fixture precondition test is `tests/query/styles-fixtures.test.ts`; T003's global-reference entries of `linkedCatalogueReferences` are opt-in until T006 enables them (otherwise the one-to-one catalogue equality is red between T003 and T006); T026 also switches the oracle's Globals boundary in `tests/helpers/likec4-model.ts` and rewrites `tests/query/kind-places.test.ts`, while `specification-write` and `view-rules-write` stay unchanged; the guard literal of `tests/cli/cli-operation-commands.test.ts` grows with each task that adds operations (35 … 50). P13 details (D197–D199 on lc4m-15.32.1): replacing an `order` keeps a `;` that follows the literal (`order 3;`), removal takes the property with its `;` and, when alone on its line, the line; a repeated `order` is replaced in its first occurrence and the later occurrences are removed; an address whose `index` and `path` disagree is rejected on `<field>.path`.
- 2026-10-27 · After the test-plan critique (F04, F11): T002's standalone precondition test is dropped (its preconditions live in the consuming product tests); T008's gate reads `inModel` as LikeC4's applicability, comment layouts included (spec INV-4 repair).
- 2026-10-29 · Wave-2 review F01 (spec FR-002 repair, D208): global predicate group and dynamic predicate group writers, and the `global predicate` rule writers, reject a predicate target resolving to a deployment node or instance when LikeC4 1.60.0 would stop computing a consuming view; test row 73 (tests.md), fix commit attached to T023.
