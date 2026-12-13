# Plan: Structured edits of authored view rules

**Date** 2026-12-13 · **Requirements source**: `docs/plan/lc4m-64/spec.md` · **Task**: lc4m-64 (batch lc4m-15.64…lc4m-15.69)

## Summary

The spec (US-1…US-7, INV-1…INV-7, SC-001…SC-008) adds addressed, minimal writes for the parts of authored view rules: one predicate item (US-1, US-2), one condition node or the whole `where` of an item (US-3), the `with` properties of an item (US-4), one target of a `style` / `rank` list (US-5), multiline group titles with a literal-preserving `moveViewRule` (US-6) and a structured `autoLayout` patch (US-7), in the SDK, the CLI and `apply`, released as 0.23.0.

Approach: every new write follows one pipeline inside `LikeC4Mutator` (`src/mutator/mutator.ts`):
1. resolve the container and the part address against the current state (released `selectWrittenView`, `ruleAt`, `viewsBlockAt`, `viewsBlockStyleAt`, `globalDefinitionAt`, `globalRuleAt` plus new item / target / list addressing);
2. plan minimal text edits for the part (new modules `list-edits.ts`, `where-edits.ts`, `with-edits.ts`; token edits in `view-ops.ts` for `autoLayout` and titles);
3. build the final text of the touched rule part and check it at its place with the released checks, made location-aware so a failure is attributed to the written part's field and untouched parts are not re-judged (`write-checks.ts`);
4. apply through the released `writeViewEdits` (editable-file check, line endings, parse, re-resolution guard).

Released operations stay as they are, except the three INV-6 changes.

## Technical context

- One repository: `likec4-mutator` (TypeScript library and CLI). LikeC4 / `@likec4/language-server` 1.60.0, Langium 4.4.0. The tests are Vitest through Progon on the test VMs; mutation testing is StrykerJS.
- Build is `npm run build`. `npm run lint` runs tsc over the sources and `tests/types`, and checks the coverage matrix against `scripts/grammar-rules.ts`.
- Package version is 0.22.0 now; this release is 0.23.0.
- No multi-repo contracts. One stream.

**Code anchors that the plan reuses:**

| Area | File · symbol | Use |
| --- | --- | --- |
| Rule specs and patches | `src/mutator/rule-specs.ts` · `ViewRuleSpec`, `ViewRulePatch`, `StylePatch`, `CONTAINER_KINDS`, `containerAllows`, `sameWrittenParents` | new public part types; `autoLayout` patch variant; RS for `rank same` |
| Place checks | `src/mutator/write-checks.ts` · `checkViewRule`, `checkRuleItemStructure`, `collectRuleContents` / `REFERENCE_ROLES`, `checkRuleSpec`, `checkRuleTargets`, `checkRulePatch`, `PATCH_FIELDS`, `RuleSpecPlace`, `InvalidWriteError` | located variant of the item check; split chain computation out of target check; group title and `autoLayout` patch |
| Addresses | `src/mutator/view-address.ts` · `ruleAt`, `viewsBlockAt`, `viewsBlockStyleAt`; `src/mutator/global-ops.ts` · `globalDefinitionAt`, `globalGroup`, `globalRuleAt`, `GlobalRuleAddress` | the container part of every new address |
| Read model | `src/query/view-index.ts` · `ViewRuleEntry` (`items`, `node`), `readRule`, `listValues`; `src/query/view-query.ts` · `PredicateReader` (`item`, `condition`, `leaf`, `whereOperator`, `withProperties`) | item indices, the flattened condition tree and `with` projection that addresses and post-conditions use |
| Edits | `src/mutator/text-edit.ts` · `TextEdit` (`preserveLineEndings`), `withLineEnding`, `lineEndingOf`; `src/mutator/body-layout.ts` · `BodyInsertions`; `src/mutator/cst-helpers.ts` · `buildRemovalEdit`, `removalEditsForRanges`; `src/parser/grammar.ts` · `parseViewRule`, `parseRuleTargets`, `commentRanges`, `multiLineTokenRanges` | building the minimal edits |
| Values | `src/mutator/text-values.ts` · `TextInput`, `readTextInput`, `formatTextValue`, `formatNotation`; `src/mutator/codegen.ts` · `generateRule`, `escapeString`, `formatTag`, `elementStyleEntries`, `relationshipStyleEntries`; `src/mutator/style-ops.ts` · `ElementStylePatch`, `RelationshipStylePatch` | rendering written values as the released writes render them |
| Patterns | `src/mutator/view-ops.ts` · `updateViewRuleEdits`, `moveViewRuleEdits`, `moveViewToBlockEdits`; `src/mutator/step-ops.ts` · `updateStepEdits`; `src/mutator/cascade-ops.ts` · `planNavigateToCascade` | patch-in-place, body creation and wrapper removal patterns |
| Literal-preserving move | `src/mutator/rename-ops.ts` · `declarationText`, `carriedLines` (private today), `indented`, `renderMovedDeclaration` | fix of `moveViewRule` (US-6, Q12) |
| Write path | `src/mutator/mutator.ts` · `writeViewEdits` (`referenceSnapshot`, `applyEditsToFile`, `rejectChangedReferences`), `applyEditGroups`, `requireEditable`, `checkRule`, `rejectDroppingGlobalPredicates`, `ruleField` | the shared apply step of every new write |
| Transport | `src/mutations-file.ts` · `Mutation`, `MUTATION_FIELDS`, `validateMutation`, `requireRulePatch` / `RULE_PATCH_FIELDS`, `mutationFieldPath`, `formChecks`; `src/operations/run-operation.ts` · `runOperation`; `src/cli/operation-commands.ts` | new ops; the CLI commands follow from `MUTATION_FIELDS` |

**LikeC4 1.60.0 grammar facts used by the plan** (from `npx tsx scripts/grammar-rules.ts`):
- The item and target lists are prev-linked lists:
  - `Expressions: value=ExpressionV2 ({Expressions.prev=current} ',' value=ExpressionV2?)*`;
  - `FqnExpressions` has the same shape with `FqnExpr`.
  - An empty position is a list node without `value`.
- An item is `FqnExprOrWith: FqnExprOrWhere ('with' CustomElementProperties?)?`, and `FqnExprOrWhere: FqnExpr ('where' WhereElementExpression?)?`. The relation forms are the same with `RelationExprWith` / `RelationExprWhere` / `CustomRelationProperties`.
- Conditions:
  - `WhereElementOr: And ({WhereBinaryExpression.left=current} 'or' right=And)*`, and `And` is the same over `Primary`;
  - `Primary: '(' Expression ')' | Negation | WhereElement`, and parentheses create no AST node;
  - `Negation: 'not' value=WhereElementExpression`, so `not` negates the whole condition that follows.
- Leaves:
  - `EqOperator: (Eq | NotEqual) | 'is' 'not'?`, where Eq / NotEqual also accept `==` / `!==`;
  - `MetadataFilterValue: String | BOOLEAN`.
- `CustomElementProperties` / `CustomRelationProperties` hold flat properties, the style properties among them; the relation form adds `RelationshipStyleProperty` and `multiple`.
- `ViewRuleAutoLayout: 'autoLayout' direction (rankSep=Number nodeSep=Number?)? routing=EdgeRoutingValue?`.
- `ViewRuleGroup: 'group' title=String? '{' … '}'`.

## Invariant gate

- [x] DEV_GUIDELINES and TEST_GUIDELINES read; there is no stack guideline for TypeScript.
- [x] Business errors → 422: not applicable, this is a library and CLI with no HTTP. Rejections are `InvalidWriteError` with a field path, as released.
- [x] Env without silent fallbacks: not applicable, no environment variables.
- [x] DB + external call → outbox: not applicable.
- [x] API changes → documentation in the same commit: every task that adds or changes an operation updates JSDoc and the user guides for that operation in its own commit (T007, T009, T010, T011). T012 only does the release-wide docs (coverage matrix, README, version).
- [x] Metrics, logs, secrets: not applicable, nothing is added.

## Public contract (decided here; the executor does not choose)

All new SDK methods are on `LikeC4Mutator` and return the released `ViewWriteResult` (`{ changedFiles }`, `[]` for a no-op). The new types are defined in `src/mutator/rule-specs.ts` (T001) and exported from `src/index.ts`.

**Address types:**
- `RulePartAddress { index: number; text?: string }` — an item, a target, `before`, or a style within a style group.
- `ViewRuleItemAddress = ViewRuleAddress & { item: RulePartAddress }`.
- `GlobalRuleItemAddress = GlobalRuleAddress & { item: RulePartAddress }`.
- `ViewRuleTargetAddress = ViewRuleAddress & { target: RulePartAddress }`.
- `ViewsBlockStyleTargetAddress = ViewsBlockStyleAddress & { target: RulePartAddress }`.
- `GlobalTargetListAddress { index?: number; text?: string }` (`{}` for a global style) and `GlobalTargetAddress = GlobalTargetListAddress & { target: RulePartAddress }`.

**Patch types:**
- `RuleItemPatch { expression?: string; where?: WherePatch; with?: WithPatch }`.
- `WherePatch` is one of:
  - `string | null` for the whole condition;
  - `{ at: number[]; replace: string }`;
  - `{ at: number[]; remove: true }`;
  - `{ at: number[]; add: string; operator: 'and' | 'or'; position: 'before' | 'after' }`;
  - `{ at: number[]; operator?: '=' | '!=' | 'is' | 'is not' | null; value?: string | boolean | null }`.
- `WithPatch`:
  - text fields `title`, `description`, `technology`, `notes`, `notation`: `TextInput | null`;
  - `navigateTo`: `string | null`;
  - `multiple`: `boolean | null`;
  - `style`: `ElementStylePatch & RelationshipStylePatch`. Applicability is checked at runtime by the item class.
- `AutoLayoutRulePatch { kind: 'autoLayout'; direction?: ViewLayoutDirection; rankSep?: number | null; nodeSep?: number | null; routing?: ViewRouting | null }` joins the `ViewRulePatch` union.

**SDK methods** — signatures as in the spec's Contract table:
- items: `addViewRuleItem`, `updateViewRuleItem`, `removeViewRuleItem`; `addGlobalRuleItem`, `updateGlobalRuleItem`, `removeGlobalRuleItem`;
- targets: `addViewRuleTarget`, `updateViewRuleTarget`, `removeViewRuleTarget`; `addViewsBlockStyleTarget`, `updateViewsBlockStyleTarget`, `removeViewsBlockStyleTarget`; `addGlobalTarget`, `updateGlobalTarget`, `removeGlobalTarget`.

**apply / CLI** — one `apply` op per SDK method under the same name. Its fields are the SDK argument names, and `opts.before` is `before`. The CLI command is the kebab-case name, generated from `MUTATION_FIELDS`.

## Key design decisions

| Decision | Why | Rejected |
| --- | --- | --- |
| New list-edit planner `src/mutator/list-edits.ts`, shared by item and target lists. It works on the CST of an `Expressions` / `FqnExpressions` list and computes ownership spans (US-1 comment rule), the boundary rule for empty positions, and the trailing comma. | US-1/US-5 define one comment-ownership rule that differs from the released cascade cut. | Reusing or changing `listItemEdits` (cascade-ops.ts): it cuts up to the next item and takes that item's leading comment, and the spec keeps its released behaviour. |
| Ownership spans. `ownStart(i)` is the first comment after the preceding comma (for the first item, after the rule head), else the item start. `ownEnd(i)` is the end of the last comment before the comma after the item, else the item end. Removal is one of three cases. First item: `[ownStart(0), ownStart(next remaining))`. Last item: `[ownEnd(prev remaining), ownEnd(last))`. Middle item: `[ownStart(i), end of its own comma plus the whitespace up to the next token)`. Add at the end inserts `, <item>` at `ownEnd(last)`, before an authored trailing comma. Add before `j` inserts `<item>,<sep>` at `ownStart(j)`. A replacement touches only the expression's CST range. | Each case is the US-1 rule spelled as offsets. The boundary cases take the empty positions (ОСТ-2-1). | Re-rendering the list text. It loses comments and separators (INV-2). |
| Допущение: a comment after the last item that is not followed by a comma precedes no item and belongs to none. It is kept by every write. | The spec gives ownership only to the item a comment precedes or to the item before its comma. | Giving it to the last item (removing the last item would remove it). |
| Допущение: the separator written by an add copies the whitespace that follows the comma before the anchor item (the last item for an end add, item `j` for a before add). With no such comma it is `, `. | It keeps one-per-line and inline lists in their own style. | A fixed `, ` (it breaks multi-line lists) or the file's indent rules (`BodyInsertions` is for bodies, not lists). |
| Located validation. `collectRuleFailures` (write-checks.ts) runs the released `checkViewRule` stages on a candidate rule text. Each failure carries its range in that text. `checkViewRule` keeps throwing the first failure, so the released messages and fields stay. A new item write checks the final item at its place, and each failure maps to the written part whose range contains it. | It is one implementation of "the checks the released writes apply" (INV-3). Attribution by range gives the US-2 fields, and untouched parts are skipped. | Per-part bespoke checks (they drift from released checks); checking the whole final rule and failing on any failure (it re-judges untouched items, against Q10). |
| A failure inside an untouched part of the same item is ignored, unless the patch changed the expression; then it is reported on `patch.expression`. A parse failure of the final item after an expression change is on `patch.expression`. A kept `kind` leaf whose namespace or resolved declaration differs between the old and the new expression class is on `patch.expression`. `null` for a `with` field or for `where` is accepted when that field applied to the item before the write. | This is US-2 «Context of an item's parts» and ОСТ-2-4. | Re-checking kept parts on every write, against Q10. |
| "Exactly one" for a written text (an item, an expression, a condition): parse a probe built from the final neighbours (`include <expr> where <text>`, etc.) and require the parsed node's CST range to equal the given text's range. | It rejects trailing junk, a second item or a second condition, and gives the field of that text. | A regex or token counting. |
| Where edits are planned on the read projection. `where-edits.ts` indexes the item's condition as `PredicateReader` flattens it: every flattened path maps to its AST node and its innermost written group, and written parentheses are taken from CST tokens. After the edit the candidate is re-read with the released reader and compared with the expected flattened tree. | The spec states paths and results in the read projection, and the post-condition proves that. | AST rewrite plus regeneration (it loses spellings, parentheses and comments, against INV-2). |
| Допущение: a mismatch between the expected and the re-read condition tree throws a plain `Error` (an internal defect), not `InvalidWriteError`. | Every input the spec allows has a defined result. A mismatch is a planner bug, not a user error. | Reporting it on `patch.where` (it would hide the defect as a user error). |
| `with` patch by token edits (`with-edits.ts`). Text values are rendered by `formatTextValue` with `existingLiteral` of the rewritten assignment; style values by `elementStyleEntries` / `relationshipStyleEntries`. Removal uses `removalEditsForRanges` with kept line comments. The wrapper ` with { … }` is created with the first property and removed with the last, as `planNavigateToCascade` removes it. | It reuses the released value rendering and checks, so "checked as in a new rule" holds by construction. | Regenerating the whole `with { }` (it loses order and comments). |
| Group title: `checkRuleSpec` / `checkRulePatch` stop rejecting line breaks for `group` only. A new codegen escape keeps the given line breaks and escapes `\` and `'`. The edits that carry the title literal are marked `preserveLineEndings`, and their structural breaks use the file's line ending. | This is the US-6 literal contract in LF and CRLF files. | Normalising the title's line breaks to the file EOL (US-6 forbids it). |
| Допущение · [USER-DECISION] tab in a group title · default: a tab is still written as a space, as the released `escapeString` does. | INV-6 keeps released results for titles without line breaks. US-6 speaks about line breaks. | Writing tabs verbatim (it changes the released single-line output). |
| `moveViewRule` renders the moved text with `declarationText` + the exported `carriedLines` + `renderMovedDeclaration(…, sourceText)` (rename-ops.ts), and inserts it with `preserveLineEndings`. | The view moves already keep lines that start inside a multiline token. One mechanism, Q12. | A new re-indenter in `moveViewRuleEdits`, which duplicates `carriedLines`. |
| The `autoLayout` patch kind exists only in the `updateViewRule` path: in `PATCH_FIELDS` / `checkRulePatch` and in a per-op patch-kind set in `mutations-file.ts`. `updateViewsBlockStyle` and `updateGlobalRule` still reject it as an unknown kind on `patch.kind` / `rule.kind`. | US-7: "other writes reject it as they reject any unknown patch kind". | Adding it to the shared `RULE_PATCH_FIELDS` (the other ops would accept the form at decode time). |
| Spacing values are accepted only as `Number.isSafeInteger(n) && n >= 0` and written as `String(n)`. | It gives plain decimal digits for every allowed value, `0` included. | `toFixed` / locale formatting. |
| Допущение · [USER-DECISION] field of the non-editable rejection (INV-7) · default:<br>• add to a view: `rule`;<br>• add to a global definition: `name`;<br>• update or remove in a view or a global definition: `address`;<br>• every `views`-block target op: `block` (the released `viewsBlockAt` rejects there first, as the released block style writes do).<br>The view and global checks run explicitly with `requireEditable` before any other check of the write. | The spec's list allows both `id` and `rule`. The released add names the rule, and the released block writes name `block`. | `id` for view adds (the view is selected, but the container written is the rule); `address` for block updates (it would need a second editable-file path that bypasses `viewsBlockAt`). |
| Item and target ops live in `LikeC4Mutator` next to the released rule writes, and share private helpers for the "resolve → plan → check → write" steps. | The released rule writes have the same shape and the same private dependencies (`writeViewEdits`, `checkRule`). | A separate service class: it would need access to private state. |
| Допущение: phase and priority. US-1/US-2/US-5 are P1; US-3/US-4 are P2; US-6/US-7 are P3; the release is polish. | The spec gives no priority. Items and targets are the base the others patch inside. | — |
| No `[TEST]` tasks. Stage 4 designs the tests and assigns the matrix rows. T010 and T011 update only the released tests whose expectations the INV-6 changes replace (ОСТ-2-9). | A `[TEST]` task without matrix rows is a check violation. The test plan is the Stage-4 product. | Plan-owned test tasks. |

## Complexity Tracking

| Addition | Why | Without it |
| --- | --- | --- |
| `src/mutator/list-edits.ts` | One list-edit rule for items and targets (US-1/US-5). | Two copies of the ownership logic in the item and target ops. |
| `src/mutator/where-edits.ts` | The flattened-path addressing, the parentheses rules and the post-condition. | Condition logic spread over the mutator. |
| `src/mutator/with-edits.ts` | Field-by-field patch with duplicates, the `summary` spelling, `icon` and wrapper rules. | The same logic inlined in the item op. |
| `collectRuleFailures` (located failures) | It attributes failures to written parts. | A second, diverging copy of the place checks. |

No new dependency.

## Phases

### Phase Foundational (BLOCKING) — contract types, addressing, located checks, list edits

### T001 · Public part types and addressing of items, targets and lists
- Paths: `src/mutator/rule-specs.ts`, `src/mutator/view-address.ts`, `src/mutator/global-ops.ts`, `src/index.ts`.
- Mechanism:
  - the types of «Public contract», with the `AutoLayoutRulePatch` variant added to `ViewRulePatch`;
  - `itemAt(rule, address, field)` and `targetAt(list, address, field)`. They take indices from `ViewRuleEntry.items` / the read targets, check the `text` guard, and report errors on `<field>.index` / `<field>.text`;
  - `globalTargetListAt(definition, at, field)`: a global style has `at = {}`; a style group requires `at.index`, and `index` given for a global style, or missing for a style group, is rejected on `at` / `address`;
  - `blockStyleListAt`, which rejects a `global style` reference on `style` / `address`.
- Requirements: US-1, US-5, INV-1, Contract rows.
- Gate (class): every address level (rule, shared style, style within a group, item, target, `before`) resolves by index against the current state. A `text` mismatch is rejected on that level's `.text`. A kind without a list is rejected on `address` (update/remove) or `rule` / `style` (add). Build and lint are green.

### T002 · Located rule-part checks and written parent chains
- Path: `src/mutator/write-checks.ts`.
- Mechanism:
  - `collectRuleFailures(rule, place, resolver, workspace, options)` returns `{ range, detail }[]` from the released `checkViewRule` stages (form, structure, references, declarations, `with` bodies); `checkViewRule` throws the first failure, so it is unchanged;
  - `checkRuleItemAt(finalItem, writtenRanges, context)` maps failures to written-part fields and handles the expression-change context: kept parts go to `patch.expression`, and `kind`-leaf namespace and declaration are compared between the old and the new expression class;
  - `targetParentChains(targets, place, resolver)` is extracted from `checkRuleTargets` and does not fail; `checkRuleTargets` uses it.
- Requirements: US-2, INV-3, SC-002, ОСТ-2-4.
- Gate (class): every released place restriction is reachable through the located API with the same message. The released write tests stay unchanged. Failures in untouched ranges are ignored when the expression is kept.

### T003 · Minimal list edits for item and target lists
- Path: `src/mutator/list-edits.ts` (new).
- Mechanism: `listLayout(listNode, text)` gives the items, separating commas, empty positions, the trailing comma and the comment ownership spans. Over it: `removeListItemEdit`, `addListItemEdit` (end / before) and `replaceListItemEdit` (expression range only), per «Key design decisions».
- Requirements: US-1, US-5, SC-001, SC-005, ОСТ-2-1.
- Gate (class): for every list shape the result follows the US-1 rule and has no new leading, doubled, empty-position or trailing comma. The shapes are one line and multi-line, comments before / after / between, an authored trailing comma, and empty positions at the boundary and inside.

### Phase US-1 / US-2 / US-3 / US-4 — item writes

### T004 · Condition tree edit planner
- Path: `src/mutator/where-edits.ts` (new); a probe parse helper in `src/parser/grammar.ts` if `parseViewRule` cannot parse the probe.
- Mechanism:
  - `conditionIndex(itemNode, text)` gives each flattened path → node, its innermost written group, and its written parentheses;
  - `planWherePatch(item, patch, relation)` → `{ edits, expectedTree, writtenRanges }` for each `WherePatch` form:
    - whole set / replace / remove (` where …` after the expression);
    - replace;
    - remove with one connector of the innermost written group;
    - add (join a same-operator list or form a two-operand group);
    - leaf patch with the operator / value / metadata-comparison rules (string quoted, boolean bare, tag through `formatTag`);
  - parentheses are added only for the three US-3 cases;
  - after the edit the candidate is re-read with `PredicateReader` and compared with `expectedTree`.
- Requirements: US-3, SC-003, ОСТ-2-5.
- Gate (class): each node edit on flat lists, lists across written parentheses, mixed operators and `not` reads back as the expected flattened tree. Every unrelated token is kept. Invalid paths, root or only-`not`-operand removal, a non-leaf leaf patch and invalid leaf combinations are rejected on their `patch.where.*` field.

### T005 · `with` property patch planner
- Path: `src/mutator/with-edits.ts` (new).
- Mechanism: `planWithPatch(item, patch, relation, file)` → `{ edits, writtenRanges }`:
  - a value rewrites the last assignment of the field (`summary` / `description` are one field) or appends a property;
  - `null` removes every assignment;
  - `style.icon` leaves exactly one `icon`;
  - the wrapper is created and removed with the first and last property;
  - the US-4 rejections: empty `style`, empty element `notation`, empty `{ md }` for `title` / `technology` / `notation`, `{ txt }` with a line break, and an inapplicable field.
- Requirements: US-4, SC-004.
- Gate (class): every element and relation field and style field can be set, replaced and removed, and reads back through the released projection. Unpatched properties, their order, separators and comments are byte-identical.

### T006 · Item writes in the SDK (views and global groups)
- Path: `src/mutator/mutator.ts`.
- Mechanism: six methods on the item contract. Each one does the following:
  - explicit `requireEditable` on its container field (Допущение above);
  - rule via `ruleAt` / `globalRuleAt`; a kind without items is rejected on `address` / `rule`;
  - item via `itemAt`;
  - compose the final item from the expression, `where` (T004) and `with` (T005) plans;
  - `checkRuleItemAt` at the view or global place, with the global-scope checks whether or not a view uses the group;
  - list edits via T003; removing the only item is rejected on `address.item`;
  - `writeViewEdits` with `removed` = the replaced or removed subtree;
  - an unchanged source gives `changedFiles: []`.
- Requirements: US-1, US-2, SC-001, SC-002, INV-1…INV-4, INV-7, ОСТ-2-4, ОСТ-2-8.
- Gate (class): in each container of Scope, add / replace / remove reads back as requested. Each US-2 place restriction rejects on its field and writes nothing. Names written by item writes behave under the released rename, move and remove (cascade included) as names written by `addViewRule`.

### T007 · Item writes in `apply` and the CLI, with guides
- Paths: `src/mutations-file.ts`, `src/operations/run-operation.ts`, `docs/guides/view-rules.md`, `docs/guides/batch-mutations.md`, `docs/guides/cli.md`, `docs/guides/write-behavior.md`, `CHANGELOG.md`.
- Mechanism:
  - `Mutation` interfaces and `MUTATION_FIELDS` entries (with `before`);
  - `validateMutation` shape checks for `WherePatch` / `WithPatch`: a value inside a recognised shape is rejected on its own field;
  - `runOperation` cases;
  - guide sections;
  - `[Unreleased]` entries for lc4m-15.65, lc4m-15.66 and lc4m-15.68.
- Requirements: US-1…US-4, INV-5, SC-008, ОСТ-2-6.
- Gate (class): every item op has the same inputs and field paths in the SDK, the CLI and `apply`. Batch errors are prefixed `mutations[i].`. A late batch rejection writes nothing.

### Phase US-5 — target writes

### T008 · Target writes in the SDK (view rules, `views`-block styles, global styles)
- Path: `src/mutator/mutator.ts`.
- Mechanism: nine methods on the target contract.
  - The list is selected by `ruleAt` (a `style` / `rank` rule), by `viewsBlockAt` + `blockStyleListAt`, or by `globalDefinitionAt` + `globalTargetListAt`.
  - The written target is checked by `checkRuleTargets` at the released place (view; `{ scope: 'global', container: 'styleGroup', node }` for global styles; the block's view-less place for a `views` block).
  - A written `rank same` runs `sameWrittenParents` on the final list's `targetParentChains`. Its failure is on `address.target` for an update or remove, and on `target` for an add.
  - List edits come from T003; removing the only target is rejected on `address.target`.
  - The write goes through `writeViewEdits`.
- Requirements: US-5, SC-005, INV-1…INV-4, INV-7, ОСТ-2-1, ОСТ-2-8.
- Gate (class): in every target container a target is added, replaced and removed with the released target checks and the deployment target rules. A duplicate global name is rejected on `name`.

### T009 · Target writes in `apply` and the CLI, with guides
- Paths: `src/mutations-file.ts`, `src/operations/run-operation.ts`, `docs/guides/view-rules.md`, `docs/guides/views.md`, `docs/guides/batch-mutations.md`, `docs/guides/cli.md`, `docs/guides/write-behavior.md`, `CHANGELOG.md`.
- Mechanism: the same as T007 for the nine target ops (`at`, `style`, `block`, `before` fields), plus the `[Unreleased]` entry for lc4m-15.67.
- Requirements: US-5, INV-5, SC-005, SC-008, ОСТ-2-6.
- Gate (class): parity of inputs and field paths across the SDK, the CLI and `apply` for every target op.

### Phase US-6 / US-7 and Polish — titles, `autoLayout`, release

### T010 · Multiline group titles and literal-preserving `moveViewRule`
- Paths: `src/mutator/write-checks.ts`, `src/mutator/codegen.ts`, `src/mutator/view-ops.ts`, `src/mutator/rename-ops.ts`, `src/mutator/mutator.ts`, `tests/mutator/view-styles-write.test.ts`, `tests/mutator/view-rules-update.test.ts`, `docs/guides/view-rules.md`, `docs/guides/write-behavior.md`, `CHANGELOG.md`.
- Mechanism:
  - the group-only lift of `singleLine` in `checkRuleSpec` / `checkRulePatch`;
  - `generateRule(indent, spec, step, eol)` with a title escape that keeps line breaks;
  - `preserveLineEndings` on the add / replace / group-patch edits that carry a title literal;
  - `moveViewRuleEdits` through `carriedLines` + `renderMovedDeclaration`;
  - the released expectations of a rejected group title with a line break are replaced by the new results, and the neighbouring rejections stay;
  - `[Unreleased]` Added and Fixed entries for lc4m-15.64.
- Requirements: US-6, SC-006, INV-6, ОСТ-2-2, ОСТ-2-3, ОСТ-2-9.
- Gate (class): every multiline `title` / `notation` / `notes` literal is byte-identical after each US-6 write and move, in LF and CRLF files. A title with a line break is written with exactly the given content.

### T011 · `autoLayout` patch kind of `updateViewRule`
- Paths: `src/mutator/write-checks.ts`, `src/mutator/view-ops.ts`, `src/mutator/mutator.ts`, `src/mutations-file.ts`, `docs/guides/view-rules.md`, `docs/guides/batch-mutations.md`, `CHANGELOG.md`.
- Mechanism:
  - `PATCH_FIELDS.autoLayout` and the US-7 checks in `checkRulePatch` (`direction` not null, non-empty patch, safe integers, `nodeSep` requires `rankSep` on the final rule);
  - the `autoLayout` branch of `updateViewRuleEdits` with token edits in grammar order;
  - per-op patch-kind sets in `mutations-file.ts`;
  - `[Unreleased]` entry for lc4m-15.69.
- Requirements: US-7, SC-007, INV-4, INV-6, ОСТ-2-7, ОСТ-2-9.
- Gate (class): each field can be set, replaced and removed (optional ones) on any `autoLayout` rule. The rule's own read reports exactly the written fields. The other patch ops still reject the kind.

### T012 · Coverage matrix, README and release 0.23.0
- Paths: `docs/likec4-coverage.md`, `README.md`, `CHANGELOG.md`, `package.json`, `package-lock.json`.
- Mechanism:
  - update the coverage rows for the shipped writes: `ViewRuleGroup` title, `ViewRuleAutoLayout` parts, `Expressions` / `FqnExpressions`, `Where*`, `EqOperator`, `MetadataFilterValue`, `CustomElementProperties` / `CustomRelationProperties` and their properties in `with`;
  - the header version and the README «What's new in 0.23.0»;
  - move `[Unreleased]` to `## [0.23.0] - <date>` keeping every task id;
  - version 0.23.0.
- Requirements: SC-008, Q9.
- Gate (class): the matrix and the guides describe the shipped contract, and `npm run lint` passes.

## Streams and groups

| Stream | Repository | Group | Tasks in order | Group rationale |
| --- | --- | --- | --- | --- |
| likec4-mutator | likec4-mutator | G-foundation | T001, T002, T003 | Foundation of every new write: contract types and addresses, located checks, list edits. Each later group depends only on it. |
| likec4-mutator | likec4-mutator | G-items | T004, T005, T006, T007 | One mechanism: the item write. The `where` and `with` planners feed the single `updateViewRuleItem` composition, and transport follows the SDK. |
| likec4-mutator | likec4-mutator | G-targets | T008, T009 | One mechanism: target lists in every container, SDK then transport. |
| likec4-mutator | likec4-mutator | G-layout-release | T010, T011, T012 | Rule-level writes outside item and target lists (group title, rule move, `autoLayout` patch), followed by the release pass that documents the whole shipped contract. The release is too small for its own group. |

## Dependencies and build order

- One stream, so the groups run strictly in the order above.
- G-foundation runs first. T001 has no prerequisites. T002 and T003 wait for T001: they use the address and patch types.
- G-items:
  - T004 and T005 wait for T001;
  - T006 waits for T002, T003, T004 and T005;
  - T007 waits for T006.
- G-targets: T008 waits for T001, T002 and T003; T009 waits for T008.
- G-layout-release:
  - T010 has no foundation dependency;
  - T011 waits for T001, which holds the `AutoLayoutRulePatch` type;
  - T012 waits for T010 and T011 inside its group.
  - T012 also runs after G-items and G-targets because of the stream order. It has no edge to them, because a group's external edges go only to foundation.
- Shared files are edited in stream order, never in parallel: `mutator.ts` (T006, T008, T010, T011), `mutations-file.ts` (T007, T009, T011) and `write-checks.ts` (T002, T010, T011).

## Delivery strategy

- MVP: G-foundation + G-items. It covers predicate items, conditions and `with` in all containers, through all three transports.
- STOP & VALIDATE after T007 with the narrow unit run of the item tests through Progon.
- Then G-targets. STOP & VALIDATE after T009.
- Then T010–T011, and the full unit run.
- Then T012. Mutation is the final gate on the whole diff; the command is in the project's `## Тестирование` section.

## Risks and rollback

- The located-failure refactor of `checkViewRule` (T002) could shift a released message or field. Mitigation: `checkViewRule` stays a thin wrapper that throws the first collected failure, and the released write tests must pass unchanged.
- The condition planner could diverge from `PredicateReader` flattening. Mitigation: the re-read post-condition fails loudly instead of writing a wrong tree.
- The `moveViewRule` change touches a released operation. Mitigation: it reuses the `carriedLines` path that is already proven by the view moves, and it is recorded in the CHANGELOG.
- Rollback: every task is one commit on the feature branch; revert the commits of the affected group. G-foundation is additive and only backs the new writes.

## Known residuals

- ОСТ-2-1 · BLOCKER · closed by mechanism: the list boundary rule in T003, applied by T006 / T008.
- ОСТ-2-2 · BLOCKER · closed by mechanism: T010. `moveViewRule` uses `carriedLines`, a `moveView` to another file keeps the bytes as released, and a move within one file keeps the released normalization (OQ-4 → B).
- ОСТ-2-3 · MAJOR · closed: the read of a group title stays the released `toSingleLine(removeIndent)` projection. T010 writes the literal only.
- ОСТ-2-4 · MAJOR · closed by mechanism: the expression-change context in T002, applied by T006.
- ОСТ-2-5 · MAJOR · closed by mechanism: the innermost-written-group connector in T004.
- ОСТ-2-6 · MAJOR · closed by mechanism: transport shapes and fields in T007 / T009.
- ОСТ-2-7 · MAJOR · closed by mechanism: T011 changes only the rule. The computed layout keeps LikeC4's rules.
- ОСТ-2-8 · MAJOR · closed by mechanism: T006 / T008. Written text is the released form; the non-editable field is decided by the Допущение with [USER-DECISION] in «Key design decisions».
- ОСТ-2-9 · MAJOR · closed by mechanism: T010 / T011 replace only the INV-6 expectations.
- ОСТ-2-10 · MAJOR · closed: every round-3 edit of the spec is traced to a task in the table below.

## Spec traceability

| Spec id | Tasks |
| --- | --- |
| US-1 · SC-001 | T001, T003, T006, T007 |
| US-2 · SC-002 | T002, T006, T007 |
| US-3 · SC-003 | T004, T006, T007 |
| US-4 · SC-004 | T005, T006, T007 |
| US-5 · SC-005 | T001, T002, T003, T008, T009 |
| US-6 · SC-006 | T010 |
| US-7 · SC-007 | T001, T011 |
| SC-008 | T006, T007, T008, T009, T010, T011, T012 |
| INV-1 | T001, T006, T008 |
| INV-2 | T003, T004, T005, T006, T008, T011 |
| INV-3 | T002, T006, T008 |
| INV-4 | T003, T004, T011 |
| INV-5 | T007, T009 |
| INV-6 | T010, T011 |
| INV-7 | T006, T008 |
| Contract rows (items, global items, `where`, `with`, targets, group title, autoLayout, results, CLI/apply, errors) | T001, T006, T007, T008, T009, T010, T011 |
| Q1, Q2, Q3 | T006, T007 |
| Q4 | T004 |
| Q5 | T005 |
| Q6, Q12, OQ-4 | T010 |
| Q7 | T011 |
| Q8, Q11 | T008 |
| Q9 | T012 |
| Q10 | T002 |
| FOR-PLAN backlog: list cut | T003 |
| FOR-PLAN backlog: rule move | T010 |
| ОСТ-2-1…ОСТ-2-10 | see Known residuals |
