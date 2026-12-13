# Plan: Structured edits of authored view rules

**Date** 2026-12-13 · **Requirements source**: `docs/plan/lc4m-64/spec.md` · **Task**: lc4m-64 (batch lc4m-15.64…lc4m-15.69)

## Summary

The spec (US-1…US-7, INV-1…INV-7, SC-001…SC-008) adds addressed, minimal writes for the parts of authored view rules:
- one predicate item (US-1, US-2);
- one condition node or the whole `where` of an item (US-3);
- the `with` properties of an item (US-4);
- one target of a `style` / `rank` list (US-5);
- multiline group titles with a literal-preserving `moveViewRule` (US-6);
- a structured `autoLayout` patch (US-7).

All of them work in the SDK, the CLI and `apply`, and ship as release 0.23.0.

The approach is one pipeline inside `LikeC4Mutator` (`src/mutator/mutator.ts`) for every new write:
1. check the input shapes;
2. select the container and reject a non-editable file at once;
3. resolve the part address against the current state;
4. plan minimal text edits for the part (new modules `list-edits.ts`, `where-edits.ts`, `with-edits.ts`; token edits in `view-ops.ts` for `autoLayout` and titles);
5. build the final text of the touched rule part and check it at its place with the released checks, made scope-aware (`write-checks.ts`);
6. apply through the released `writeViewEdits` (line endings, parse, re-resolution guard).

Released operations stay as they are, except the three INV-6 changes.

## Technical context

- One repository: `likec4-mutator` (TypeScript library and CLI).
- LikeC4 / `@likec4/language-server` 1.60.0, Langium 4.4.0.
- Tests: Vitest through Progon on the test VMs; mutation testing with StrykerJS.
- `npm run build`; `npm run lint` runs tsc over the sources and `tests/types`, and checks the coverage matrix against the grammar with `scripts/grammar-rules.ts`.
- The package version is 0.22.0; this release is 0.23.0.
- There are no multi-repo contracts; the work is one stream.

**Code anchors that the plan reuses:**

| Area | File · symbol | Use |
| --- | --- | --- |
| Rule specs and patches | `src/mutator/rule-specs.ts` · `ViewRuleSpec`, `ViewRulePatch`, `StylePatch`, `CONTAINER_KINDS`, `containerAllows`, `sameWrittenParents` | New public part types; the `updateViewRule`-only patch type; RS for `rank same`. |
| Place checks | `src/mutator/write-checks.ts` · `checkViewRule`, `checkRuleItemStructure`, `collectRuleContents` / `REFERENCE_ROLES`, `checkRuleSpec`, `checkRuleTargets`, `checkRulePatch`, `PATCH_FIELDS`, `RuleSpecPlace`, `InvalidWriteError` | A scope-aware variant of the item check; the group title; the `autoLayout` patch. |
| Addresses | `src/mutator/view-address.ts` · `ruleAt`, `viewsBlockAt` (`checkFile` on `block.file`), `viewsBlockStyleAt`; `src/mutator/global-ops.ts` · `globalDefinitionAt`, `globalGroup`, `globalRuleAt`, `GlobalRuleAddress` | The container part of every new address. |
| Read model | `src/query/view-index.ts` · `ViewRuleEntry` (`items`, `node`), `readRule`, `listValues`; `src/query/view-query.ts` · `PredicateReader` (`item`, `condition`, `leaf`, `whereOperator`, `withProperties`) | Item indices, the flattened condition tree and the `with` projection used by addresses and post-conditions. |
| Edits | `src/mutator/text-edit.ts` · `TextEdit` (`preserveLineEndings`), `withLineEnding`, `lineEndingOf`; `src/mutator/body-layout.ts` · `BodyInsertions`; `src/mutator/cst-helpers.ts` · `buildRemovalEdit`, `removalEditsForRanges`; `src/parser/grammar.ts` · `parseViewRule`, `parseRuleTargets`, `commentRanges`, `multiLineTokenRanges` | Building the minimal edits. |
| Values | `src/mutator/text-values.ts` · `TextInput`, `readTextInput`, `formatTextValue`, `formatNotation`; `src/mutator/codegen.ts` · `generateRule`, `escapeString`, `formatTag`, `elementStyleEntries`, `relationshipStyleEntries`; `src/mutator/style-ops.ts` · `ElementStylePatch`, `RelationshipStylePatch` | Rendering written values as the released writes render them. |
| Patterns | `src/mutator/view-ops.ts` · `updateViewRuleEdits`, `moveViewRuleEdits`; `src/mutator/step-ops.ts` · `updateStepEdits`; `src/mutator/cascade-ops.ts` · `planNavigateToCascade` | Patch-in-place, body creation and wrapper removal patterns. |
| Literal-preserving move | `src/mutator/rename-ops.ts` · `carriedLines` (private today), `renderMovedDeclaration`, `DeclarationText` | The `moveViewRule` fix (US-6, Q12), applied to the released CST range of the rule. |
| Write path | `src/mutator/mutator.ts` · `writeViewEdits` (`referenceSnapshot`, `applyEditsToFile`, `rejectChangedReferences`), `applyEditGroups`, `requireEditable`, `checkRule`, `rejectDroppingGlobalPredicates`, `ruleField` | The shared apply step of every new write. |
| Transport | `src/mutations-file.ts` · `Mutation`, `MUTATION_FIELDS`, `validateMutation`, `requireRulePatch` / `RULE_PATCH_FIELDS`, `mutationFieldPath`, `formChecks`; `src/operations/run-operation.ts` · `runOperation`; `src/cli/operation-commands.ts`, `src/cli/encoding.ts` (`rejectionText`) | New ops. CLI commands are generated from `MUTATION_FIELDS`. |
| Computed layout | `tests/helpers/likec4-model.ts` · `computedViews` (`autoLayout`, `routing`) | The computed-layout observation of US-7. |

**LikeC4 1.60.0 grammar facts used by the plan.** Productions are from the pinned `node_modules/@likec4/language-server/dist/generated/grammar.mjs`.
- Lists are prev-linked:
  - `Expressions: value=ExpressionV2 ({Expressions.prev=current} ',' value=ExpressionV2?)*`;
  - `FqnExpressions` has the same shape with `FqnExpr`;
  - an empty position is a list node without `value`.
- An item:
  - `FqnExprOrWith: FqnExprOrWhere ('with' CustomElementProperties?)?`;
  - `FqnExprOrWhere: FqnExpr ('where' WhereElementExpression?)?`;
  - the relation forms are the same, with `RelationExprWith` / `RelationExprWhere` / `CustomRelationProperties`.
- Conditions:
  - `WhereElementOr: And ({WhereBinaryExpression.left=current} 'or' right=And)*`, and `And` is the same over `Primary`, so `and` binds tighter than `or`;
  - `Primary: '(' Expression ')' | Negation | WhereElement` — parentheses create no AST node;
  - `Negation: 'not' value=WhereElementExpression`.
- Leaves:
  - `EqOperator: (Eq | NotEqual) | 'is' 'not'?` (`==` / `!==` also accepted);
  - `MetadataFilterValue: String | BOOLEAN`.
- Kind references by role:
  - `ElementKindExpression.kind` → `ElementKind` only;
  - `WhereElementKind.value` and `WhereRelationParticipantKind.value` → `DeploymentNodeOrElementKind`;
  - `WhereRelationKind.value` → `RelationshipKind`.
- Properties:
  - `CustomElementProperties` and `CustomRelationProperties` hold flat properties, the style properties among them;
  - the relation form adds `RelationshipStyleProperty` and `multiple`.
- Rules:
  - `ViewRuleAutoLayout: 'autoLayout' direction (rankSep=Number nodeSep=Number?)? routing=EdgeRoutingValue?`;
  - `ViewRuleGroup: 'group' title=String? '{' … '}'`.

## Invariant gate

- [x] DEV_GUIDELINES and TEST_GUIDELINES are read; there is no stack guideline for TypeScript.
- [x] Business errors → 422: not applicable (a library and CLI with no HTTP). Rejections are `InvalidWriteError` with a field path, as released.
- [x] Env without silent fallbacks: not applicable (no environment variables).
- [x] DB + external call → outbox: not applicable.
- [x] API changes → documentation in the same commit as the surface:
  - the operation tasks T006 and T008 ship, in one commit, the SDK methods, their JSDoc and their `apply` / CLI operations; the build requires this (see «Key design decisions»);
  - the guide tasks T007 and T009 ship the user guides and CHANGELOG entries of those operations; each is the next commit of the same group, by the same executor, and the group is not closed without it;
  - T010 and T011 ship JSDoc and guides together, because each is one commit across all surfaces;
  - T012 ships only release-wide docs (coverage matrix, README, version).
- [x] Metrics, logs, secrets: not applicable (none added).

## Public contract (decided here; the executor does not choose)

All new SDK methods are on `LikeC4Mutator` and return the released `ViewWriteResult` (`{ changedFiles }`, which is `[]` for a no-op). The types live in `src/mutator/rule-specs.ts` (T001) and are exported from `src/index.ts`.

**Address types:**
- `RulePartAddress { index: number; text?: string }`;
- `ViewRuleItemAddress = ViewRuleAddress & { item: RulePartAddress }`;
- `GlobalRuleItemAddress = GlobalRuleAddress & { item: RulePartAddress }`;
- `ViewRuleTargetAddress = ViewRuleAddress & { target: RulePartAddress }`;
- `ViewsBlockStyleTargetAddress = ViewsBlockStyleAddress & { target: RulePartAddress }`;
- `GlobalTargetListAddress { index?: number; text?: string }`;
- `GlobalTargetAddress = GlobalTargetListAddress & { target: RulePartAddress }`.

**Patch types:**
- `RuleItemPatch { expression?: string; where?: WherePatch; with?: WithPatch }`.
- `WherePatch` has five forms:
  - `string | null`;
  - `{ at: number[]; replace: string }`;
  - `{ at: number[]; remove: true }`;
  - `{ at: number[]; add: string; operator: 'and' | 'or'; position: 'before' | 'after' }`;
  - `{ at: number[]; operator?: '=' | '!=' | 'is' | 'is not' | null; value?: string | boolean | null }`.
- `WithPatch`:
  - `title`, `description`, `technology`, `notes`, `notation`: `TextInput | null`;
  - `navigateTo`: `string | null`;
  - `multiple`: `boolean | null`;
  - `style`: `ElementStylePatch & RelationshipStylePatch`.
- `AutoLayoutRulePatch { kind: 'autoLayout'; direction?: ViewLayoutDirection; rankSep?: number | null; nodeSep?: number | null; routing?: ViewRouting | null }`.
- `ViewRuleUpdatePatch = ViewRulePatch | AutoLayoutRulePatch`.
  - Only `updateViewRule` takes `ViewRuleUpdatePatch`.
  - The released `ViewRulePatch` union, used by `updateViewsBlockStyle` and `updateGlobalRule`, is not widened.

**SDK methods** (signatures as in the spec's Contract table):
- items: `addViewRuleItem`, `updateViewRuleItem`, `removeViewRuleItem`, `addGlobalRuleItem`, `updateGlobalRuleItem`, `removeGlobalRuleItem`;
- targets: `addViewRuleTarget`, `updateViewRuleTarget`, `removeViewRuleTarget`, `addViewsBlockStyleTarget`, `updateViewsBlockStyleTarget`, `removeViewsBlockStyleTarget`, `addGlobalTarget`, `updateGlobalTarget`, `removeGlobalTarget`.

**`apply` and the CLI.** There is one `apply` op per SDK method under the same name. Its fields are the SDK argument names (`at` included), and `opts.before` becomes the field `before`. The CLI command is the kebab-case name with JSON-valued object flags, generated from `MUTATION_FIELDS`. `--address.<field>` is how CLI errors name a nested field (`rejectionText`), not a separate flag.

## Key design decisions

| Decision | Why | Rejected |
| --- | --- | --- |
| A new list-edit planner, `src/mutator/list-edits.ts`, serves both item and target lists, on the CST of `Expressions` / `FqnExpressions`. | US-1 and US-5 define one comment-ownership rule that differs from the released cascade cut. | Reusing or changing `listItemEdits` (cascade-ops.ts): it cuts up to the next item, and its behaviour stays as released. |
| Ownership spans:<br>- `ownStart(i)` is the first comment after the preceding comma (for the first item, after the rule head), else the item start.<br>- `ownEnd(i)` is the end of the last comment before the comma after the item, else the item end.<br>Removal:<br>- first item: `[ownStart(0), ownStart(next remaining))`;<br>- last item: `[B(ownEnd(prev remaining)), ownEnd(last))`;<br>- middle item: `[ownStart(i), end of its own comma + whitespace to the next token)`.<br>Add:<br>- at the end: `, <item>` at `B(ownEnd(last))`, before an authored trailing comma;<br>- before `j`: `<item>,<sep>` at `ownStart(j)`.<br>A replacement touches only the expression's CST range. `B` is the line-comment boundary (next row). | These are the US-1 rules spelled as offsets. The boundary cases take the empty positions (ОСТ-2-1). | Re-rendering the list text, which loses comments and separators (INV-2). |
| **Line-comment boundary** (single definition, `blocks/line-comment-boundary.md`): a cut or insertion point that would fall at the end of a kept `//` comment moves past that comment's line break, to the next token. After planning, the candidate is re-tokenized and the kept tokens (items or operands, connectors, trailing comma, rule body) are compared in order; a mismatch is an internal `Error`. It applies to list edits (T003) and condition edits (T004). | A `//` comment runs to the end of its line, so a contiguous cut or a write at its end would comment out a trailing comma, the body or the new item. `buildRemovalEdit` keeps line breaks for the same reason. | Treating the comment end as a token end. |
| Допущение: a comment after the last item that no comma follows belongs to no item and is kept. | The spec gives ownership only to the item a comment precedes, or to the item before its comma. | Giving it to the last item. |
| Допущение: the separator of an add before an item copies the whitespace that follows the comma before the anchor item, else one space; the insert is `text + ',' + separator` with exactly one comma (`x, a` before the first item). | It keeps both one-per-line and inline lists in their style. | A fixed `, `; `BodyInsertions` layout. |
| **Input shape checks** (single definition, `blocks/input-shapes.md`, module `src/mutator/part-inputs.ts`, T001): the SDK methods call them first, and `validateMutation` calls the same functions through `formChecks`. Composite addresses (`address` with `item` / `target`) are checked as the outer projection plus the nested part, because the released `ruleAddressAt` / `blockStyleAddressAt` reject the extra key; `block.index` (an integer ≥ 0) is a shape too, checked before `viewsBlockAt` in the SDK as well (lead's decision, INV-7 repair 2). | INV-5: the same field paths on all three surfaces, including values inside a recognised `where` / `with` form. | Decoding-only checks in `mutations-file.ts`, which the direct SDK path would bypass. |
| **Item contexts and check scopes** (single definition, `blocks/check-scopes.md`, T002):<br>- the old class addresses `null` removals;<br>- the final class checks written values;<br>- kept parts are re-checked only after an expression change.<br>Each failure has a scope (local, wrapper, duplicate `icon`, item form) that decides when it fires and on which field. | US-2 «Context of an item's parts» and ОСТ-2-4. Attribution by range alone misses the wrapper-level restrictions and over-reports the authored duplicate `icon`. | Filtering by range only; re-checking kept parts on every write (against Q10). |
| Допущение: a `null`-only `with` patch writes no value, so the wrapper restriction (US-2) does not fire. | US-2 checks the written part; a removal writes none. | Rejecting every `with` patch in an `exclude`. |
| `collectRuleFailures` runs the released `checkViewRule` stages and returns failures with range and scope. `checkViewRule` throws the first of them, so released messages and fields stay. | One implementation of "the checks the released writes apply" (INV-3). | Per-part bespoke checks, which would drift. |
| "Exactly one" for a written text: parse a probe built from the final neighbours, and require the parsed node's CST range to equal the text range. The helper is `isExactlyOne` (T002), used by T004 and T006. | It rejects trailing junk, a second item and a second condition, on the field of that text. | Regex or token counting. |
| **Condition chains** (T004):<br>- the condition is indexed as `PredicateReader` flattens it;<br>- every operand also belongs to its **written chain**: a maximal run of same-operator binaries that does not cross written parentheses (parentheses are taken from CST tokens);<br>- removing an operand takes one connector of its written chain: the one after it, or the one before it when it is the chain's last operand;<br>- the comments between the removed operand and that connector go with it;<br>- the candidate is re-read and compared with the expected flattened tree; a mismatch is an internal `Error`. | The spec states paths in the read projection and connectors in written groups. `and` / `or` precedence makes chains without parentheses (`a or b and c`). | Using the read's flattened list for the connector (it crosses written parentheses); AST rewrite plus regeneration (INV-2). |
| The `with` patch uses token edits (`with-edits.ts`):<br>- text through `formatTextValue` with `existingLiteral`;<br>- style through `elementStyleEntries` / `relationshipStyleEntries`;<br>- removal through `removalEditsForRanges`;<br>- the wrapper is created with the first property and removed with the last, as `planNavigateToCascade` removes it. | Reuses the released value rendering. | Regenerating `with { }`. |
| `rank same` on the final list: chains are computed per non-empty value of the final list, each value resolved alone (`targetParentChains` over the value texts), then `sameWrittenParents`. Only the written target is validated with `checkRuleTargets`. | `parseRuleTargets` drops an authored trailing empty node, so the whole list text cannot be parsed. Per-value chains keep a trailing comma and empty positions legal. | Re-parsing the final list text. |
| Group title, line breaks:<br>- `checkRuleSpec` / `checkRulePatch` lift the single-line rejection for `group` only;<br>- a new codegen escape keeps the given line breaks;<br>- the edits that carry the literal are `preserveLineEndings`, while their structural breaks use the file's line ending. | The US-6 literal contract in LF and CRLF files. | Normalising the title's breaks to the file EOL. |
| Group title, tabs: a title with a line break keeps tabs as given, on every line. A title without a line break is written by the released `escapeString` (tab → space). **Decision of the lead** (lc4m-64, owner's round limit), now in US-6. | Exact content for multiline titles; INV-6 for single-line ones. | Tab → space in both cases. |
| `moveViewRule`:<br>- moves the released CST range of the rule (as today, `[cst.offset, cst.end)`);<br>- builds a `DeclarationText` from it with the exported `carriedLines` and `ownIndent`;<br>- renders it with `renderMovedDeclaration(…, sourceText)`;<br>- inserts it with `preserveLineEndings`;<br>- removes it with `buildRemovalEdit` as released;<br>- outside comments, as released (`cst-helpers.ts` `buildRemovalEdit`): in the source, a rule alone on its lines takes the whole lines and their trailing `//` with it, a rule sharing a line is cut by its range only, a `/* … */` after `}` on the same line stays, and comments above stay; the destination receives only the CST range. | Q12 changes only how literal lines are carried; comments outside the rule keep their released behaviour. | `declarationText`: it widens the range to the comments above and after the rule, which would duplicate or move them. |
| Move paths (US-6 «Byte guarantee», OQ-4 → B):<br>- `moveViewRule` and `moveView` to another file keep literal bytes;<br>- `updateView({ folder })` within one file is outside the byte guarantee and keeps the released normalisation: LF and CRLF breaks inside a literal take the file's line ending, and a lone CR stays;<br>- `moveView` to the view's own file stays rejected on `file`.<br>Only `moveViewRule` changes code. | The repaired US-6 states the three paths separately. | One byte guarantee for every move. |
| The `autoLayout` patch kind is reachable only through `updateViewRule`:<br>- in types, via `ViewRuleUpdatePatch`;<br>- in checks, via `PATCH_FIELDS.autoLayout` / `checkRulePatch`;<br>- in decoding, via per-op patch-kind sets in `mutations-file.ts`.<br>`updateViewsBlockStyle` and `updateGlobalRule` keep `ViewRulePatch` and the released kind sets. | US-7: "other writes reject it as they reject any unknown patch kind", both in typing and at the input of every transport. | Widening `ViewRulePatch` or the shared `RULE_PATCH_FIELDS`. |
| Spacing values are accepted only as `Number.isSafeInteger(n) && n >= 0` and written as `String(n)`. | Plain decimal digits, `0` included. | Locale or `toFixed` formatting. |
| **Non-editable file and check order** (single definition, `blocks/non-editable-order.md`):<br>- order: input form (T001 shape checks, as the released `apply` preflight; a malformed input is rejected on its own field even in a non-editable file), then container selection, then the editable check, then addresses, guards and values;<br>- for the new view and global operations, the field is `rule` for a view add, `name` for a global add and `address` for an update or remove, checked right after the view or the global definition is selected, before any other address, guard or value check;<br>- every `views`-block write rejects on `block.file`, checked by the released `viewsBlockAt` before `block.index`;<br>- the released operations keep their fields and order.<br>**Decision of the lead** (lc4m-64, owner's round limit), now in INV-7. | One field per operation, as in INV-7. | `id` for view adds; `address` for block updates. |
| Kind references by role (INV-7):<br>- element kinds are valid in `element.kind`, in the `kind` leaf of an element predicate and in `source.kind` / `target.kind`;<br>- deployment node kinds are valid only in those leaves;<br>- a deployment-node-only kind in `element.kind` keeps the released rejection;<br>- a `renameKind` to or from a name that is both an element kind and a deployment node kind, used in those shared leaves, keeps its released rejection;<br>- the released checks (`REFERENCE_ROLES`, `view-resolver.ts`) already make these distinctions, so no new role is added. | The grammar's `element.kind` references `ElementKind` only. | One kind namespace for every place. |
| Item and target ops live in `LikeC4Mutator` next to the released rule writes, with shared private helpers. | The same private dependencies (`writeViewEdits`, `checkRule`). | A separate service class. |
| SDK method and its `apply` / CLI op in one commit (T006 items, T008 targets); user guides and CHANGELOG in the next task of the same group (T007, T009). | `EVERY_METHOD_CLASSIFIED` (`src/cli/read-commands.ts`) is a type check: `tsc --noEmit` in `npm run lint` rejects it (`npm run build` is `tsdown`) for a public `LikeC4Mutator` method that is not a `Mutation['op']`, a read command or `NOT_READ`. A new `Mutation` member in turn needs its `runOperation` case (`assertNever`), its `MUTATION_FIELDS` entry and its `validateMutation` case, so SDK and operations cannot be split into two green commits. Keeping the four guides in a separate task keeps the code commit reviewable; the guide task follows in the same group and executor, and the group does not close without it. | SDK first, transport later (the SDK commit fails the build); listing the new methods in `NOT_READ` until the transport lands (a placeholder classification that would be wrong in between); private methods made public later (a temporary API shape); guides inside T006 / T008 as well (one commit with code, transport and four guides). |
| Допущение: phases and priorities are US-1, US-2 and US-5 → P1; US-3 and US-4 → P2; US-6 and US-7 → P3; the release → polish. | The spec gives no priority. | — |
| No `[TEST]` tasks. Stage 4 designs the tests. T010 and T011 change only the released test expectations that the INV-6 changes replace (ОСТ-2-9). Each task gate names the classes that the test plan must cover. | A `[TEST]` task without matrix rows is a check violation. | Plan-owned test tasks. |

## Complexity Tracking

| Addition | Why | Without it |
| --- | --- | --- |
| `src/mutator/part-inputs.ts` | One shape check for the SDK and the transports (INV-5). | Diverging field paths between the SDK and `apply`. |
| `src/mutator/list-edits.ts` | One list-edit rule for items and targets. | Two copies of the ownership logic. |
| `src/mutator/where-edits.ts` | Written-chain addressing, the parentheses rules, the post-condition. | Condition logic spread over the mutator. |
| `src/mutator/with-edits.ts` | Duplicates, the `summary` spelling, `icon`, the wrapper. | The same logic inlined in the item op. |
| `collectRuleFailures` with scopes | Attributes failures to written parts. | A second copy of the place checks. |

No new dependency.

## Phases

### Phase Foundational (BLOCKING) — contract types, input shapes, addressing, scope-aware checks, list edits

### T001 · Public part types, input shape checks and addressing of items, targets and lists
- Paths:
  - `src/mutator/rule-specs.ts`: the types of «Public contract»;
  - `src/mutator/part-inputs.ts`: new, the input shape checks;
  - `src/mutator/view-address.ts` and `src/mutator/global-ops.ts`: `itemAt`, `targetAt`, `blockStyleListAt`, `globalTargetListAt` and `globalPredicateRuleAt`, with `.index` / `.text` errors;
  - `src/index.ts`: the exports;
  - `tests/types/view-contract.ts`: the compile-time contract of the new public types: they are exported from `src/index.ts`, and `ViewRulePatch` has no `autoLayout` member.
- Requirements: US-1, US-5, US-7 (type), INV-1, INV-5, Contract rows.
- Gate (class):
  - every address level resolves by index against the current state, and a stale `text` is rejected on that level's `.text`;
  - every recognised input form with a bad value is rejected on that value's field;
  - composite addresses (`address` with `item` / `target`) are checked as outer projection plus nested part, and `block.index` as an integer ≥ 0, both before any container is selected;
  - `ViewRuleUpdatePatch` is the only public type that carries `autoLayout`; `tests/types/view-contract.ts` asserts it and `npm run lint` (`tsc -p tests/types`) is green.

### T002 · Scope-aware rule-part checks and per-value parent chains
- Path: `src/mutator/write-checks.ts`.
- Mechanism:
  - `collectRuleFailures` returns failures with range and scope; `checkViewRule` throws the first of them;
  - `checkRuleItemAt` applies the item contexts and check scopes;
  - `isExactlyOne`, which returns the parsed node on acceptance;
  - exported `checkRuleTarget` (exactly one target, released per-value checks), the contract T008 calls;
  - `targetParentChains` works over value texts.
- Requirements: US-2, US-5, INV-3, SC-002, ОСТ-2-4.
- Gate (class):
  - every released place restriction is produced with its released message;
  - the released write tests stay unchanged;
  - every scope fires exactly under its definition;
  - chains of a list with a trailing comma or empty positions are those of its non-empty values.

### T003 · Minimal list edits for item and target lists
- Path: `src/mutator/list-edits.ts` (new).
- Mechanism: `listLayout`, ownership spans, the line-comment boundary and the re-tokenize post-condition, plus remove, add and replace.
- Requirements: US-1, US-5, SC-001, SC-005, ОСТ-2-1.
- Gate (class): every list shape follows the US-1 rule and creates no stray comma; an add before the first item writes `text, ` (one comma). This covers kept `//` comments next to a cut at the boundary, together with a boundary empty position and a trailing comma.

### Phase US-1 / US-2 / US-3 / US-4 — item writes

### T004 · Condition tree edit planner
- Path: `src/mutator/where-edits.ts` (new).
- Mechanism: written-chain index, the edit forms, parentheses only in the three US-3 cases, and the re-read post-condition through the exported `globalScopeReader(resolver).item(node).where` on the candidate re-parsed by `isExactlyOne` (`PredicateReader` is not exported).
- Uses `isExactlyOne` (T002) and the line-comment boundary helper (T003), with explicit edges to both.
- Requirements: US-3, SC-003, ОСТ-2-5.
- Gate (class):
  - first and last operands of nested chains, with and without written parentheses;
  - mixed precedence (`a or b and c`);
  - comments next to the removed connector;
  - `not`;
  - each case reads back as the expected tree, and unrelated tokens are kept.

### T005 · `with` property patch planner
- Path: `src/mutator/with-edits.ts` (new).
- Mechanism: `planWithPatch(item, patch, { oldClass, finalClass })`. `null` removals are addressed by the old layout and class; written values are rendered and checked for applicability by the final class.
- Requirements: US-4, SC-004, ОСТ-2-4.
- Gate (class):
  - every element and relation field and style field can be set, replaced and removed;
  - unpatched properties are byte-identical;
  - the relation → element and element → relation transitions accept the removal of an old-class field and the write of a new-class field in one patch.

### T006 · Item writes in the SDK, `apply` and the CLI (views and global groups), with JSDoc
- Paths: `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`.
- Mechanism:
  - the SDK methods run these steps in order:
    1. input shapes (T001);
    2. container selection plus the non-editable check;
    3. addresses;
    4. composition of the T003, T004 and T005 plans with both contexts;
    5. `checkRuleItemAt`;
    6. `writeViewEdits`;
  - in the same commit, the six `Mutation` interfaces, `MUTATION_FIELDS` entries, `validateMutation` cases (through the shared T001 shape checks) and `runOperation` cases. The CLI commands follow from `MUTATION_FIELDS`.
  - Output: `done(result)` with no lines, as the released line-less operations; the CLI prints `<op>: done` (`--json`: `{"operation","result":{"changedFiles"}}`), `apply` only `Applied <n> mutation(s) successfully`.
  - Why one commit: `EVERY_METHOD_CLASSIFIED` in `src/cli/read-commands.ts` is a type check: `tsc --noEmit` in `npm run lint` rejects it (`npm run build` is `tsdown`) for a public `LikeC4Mutator` method that is not a `Mutation['op']`, a read command or `NOT_READ`. Adding a `Mutation` member in turn forces its `runOperation` case (`assertNever`) and its `MUTATION_FIELDS` entry.
- Requirements: US-1, US-2, SC-001, SC-002, SC-008, INV-1…INV-5, INV-7, ОСТ-2-4, ОСТ-2-6, ОСТ-2-8.
- Gate (class): `npm run build` and `npm run lint` are green with the new methods classified as ops, and:
  - add, replace and remove work in each container of Scope;
  - every US-2 restriction is rejected on its field, a full item add with two icons in its `with` on `item`;
  - both expression transitions work;
  - inputs and field paths are identical in the SDK, the CLI and `apply`, including a recognised `where` / `with` object with an error on a child field, the `patch.with.style` rejection and a top-level `before` in a batch;
  - a late batch rejection writes nothing;
  - a malformed input in a read-only file is rejected on its shape field first, a malformed composite `address` included;
  - a read-only file is rejected on `rule` / `name` (add) or `address` (update/remove) right after the view or definition is selected, with correct and with stale nested addresses, in all three transports;
  - INV-7 holds role by role for names written by item writes: deployment kinds only in the element-predicate `kind` and `source.kind` / `target.kind` leaves, a deployment-only kind in `element.kind` rejected, and the released `renameKind` rejection for a name shared by both kind types kept; bound workspaces rely on the released `writeViewEdits` guard, whose two-context rejection the released R05 test covers in the wave regression.

### T007 · Item write guides and CHANGELOG
- Paths: `docs/guides/view-rules.md`, `docs/guides/batch-mutations.md`, `docs/guides/cli.md`, `docs/guides/write-behavior.md`, `CHANGELOG.md`.
- Mechanism:
  - user guides for the six item operations on all three surfaces;
  - `[Unreleased]` entries for lc4m-15.65, lc4m-15.66 and lc4m-15.68.
- Requirements: US-1…US-4, INV-5, SC-008, ОСТ-2-6.
- Gate (class):
  - every item op and every rejection field is documented with its SDK name, apply op and CLI command;
  - `--address.<field>` is explained as the error form;
  - `npm run build` and `npm run lint` are green.

### Phase US-5 — target writes

### T008 · Target writes in the SDK, `apply` and the CLI (view rules, `views`-block styles, global styles), with JSDoc
- Paths: `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`.
- Mechanism:
  - the nine SDK methods:
    1. list selection with the non-editable check;
    2. the exported `checkRuleTarget` (T002) on the written target, exactly one value;
    3. `rank same` on the per-value chains of the final list;
    4. T003 list edits;
    5. `writeViewEdits`;
  - in the same commit, the nine `Mutation` interfaces, `MUTATION_FIELDS` entries, `validateMutation` cases and `runOperation` cases, for the same build reason as T006, with the T006 output contract.
- Requirements: US-5, SC-005, SC-008, INV-1…INV-5, INV-7, ОСТ-2-1, ОСТ-2-6, ОСТ-2-8.
- Gate (class): `npm run build` and `npm run lint` are green, and:
  - add, replace and remove work in every target container;
  - `rank same` is checked as compatible or incompatible, with a trailing comma and inner empty positions kept;
  - inputs and paths are identical in all three transports, including `--at '{}'`, a non-first style of a group without `before`, a top-level `before` in a batch, and a mismatched `text` at every level;
  - a malformed input in a read-only file is rejected on its shape field first, a malformed composite `address` and `block.index: -1` (→ `block.index`) included; a well-formed out-of-range `block.index` in a read-only file → `block.file`;
  - a read-only file is rejected on `rule` / `name` / `address` right after the view or definition is selected, and on `block.file` before `block.index` for blocks, with correct and stale nested addresses, in all three transports;
  - deployment target rules hold.

### T009 · Target write guides and CHANGELOG
- Paths: `docs/guides/view-rules.md`, `docs/guides/views.md`, `docs/guides/batch-mutations.md`, `docs/guides/cli.md`, `docs/guides/write-behavior.md`, `CHANGELOG.md`.
- Mechanism:
  - user guides for the nine target operations;
  - `[Unreleased]` entry for lc4m-15.67.
- Requirements: US-5, INV-5, SC-008, ОСТ-2-6.
- Gate (class):
  - every target op and every rejection field is documented on all three surfaces;
  - `npm run build` and `npm run lint` are green.

### Phase US-6 / US-7 and Polish — titles, `autoLayout`, release

### T010 · Multiline group titles and literal-preserving `moveViewRule`
- Paths: `src/mutator/write-checks.ts`, `src/mutator/codegen.ts`, `src/mutator/view-ops.ts`, `src/mutator/body-layout.ts` (`forRuleContainer` takes `lineEnding`), `src/mutator/rename-ops.ts`, `src/mutator/mutator.ts`, two released test files, the guides and `CHANGELOG.md`.
- Requirements: US-6, SC-006, INV-6, ОСТ-2-2, ОСТ-2-3, ОСТ-2-9.
- Gate (class), the three move paths checked separately:
  - `moveViewRule` (same and different depth) and `moveView` to another file (LF ↔ CRLF) keep literal bytes where the grammar places them: `title` on groups, `notes` in item `with` blocks, `notation` only on a top-level `style` (checked by moving that rule itself and by `moveView`; a group fixture holds no `style`);
  - `updateView({ folder })` within a file is outside the byte guarantee: matching breaks stay byte for byte, and with mixed endings LF and CRLF breaks take the file's line ending while a lone CR stays, as released;
  - `moveView` to the view's own file is rejected on `file`;
  - outside comments follow the released `buildRemovalEdit` rule: a rule alone on its lines takes the whole lines and their trailing `//` with it; a rule sharing a line is cut by its range only; a `/* … */` after `}` on the same line and comments above the rule stay in the source; the destination receives only the rule's CST range;
  - a CRLF move or add into a group writes CRLF structural lines and keeps the literal's own bytes;
  - tabs in multiline titles are kept, and tab → space applies to single-line titles.

### T011 · `autoLayout` patch kind of `updateViewRule`
- Paths: `src/mutator/write-checks.ts`, `src/mutator/view-ops.ts`, `src/mutator/mutator.ts` (`updateViewRule` takes `ViewRuleUpdatePatch` from T001), `src/mutations-file.ts` (`UpdateViewRuleMutation.patch` widened to `ViewRuleUpdatePatch`; other ops keep their types), `tests/types/view-contract.ts` (`updateViewRule` accepts `ViewRuleUpdatePatch`; `updateViewsBlockStyle` and `updateGlobalRule` do not accept an `autoLayout` patch), `docs/guides/view-rules.md`, `docs/guides/batch-mutations.md`, `docs/guides/write-behavior.md` (the `updateViewRule` row, line 247 today) and `CHANGELOG.md`.
- Requirements: US-7, SC-007, INV-4, INV-6, ОСТ-2-7, ОСТ-2-9.
- Gate (class), with two separate observations:
  - the rule's own read `rules[i].autoLayout`;
  - the computed layout (`computedViews` `autoLayout` / `routing`) on a non-last and on the last rule, a written `0`, body `routing` precedence, and removal of the last rule's `routing`.
- The other ops reject the kind in typing (`tests/types/view-contract.ts`, checked by `npm run lint`) and at every transport's input.

### T012 · Coverage matrix, README and release 0.23.0
- Paths: `docs/likec4-coverage.md`, `README.md`, `CHANGELOG.md`, `package.json`, `package-lock.json`.
- Requirements: SC-008, Q9.
- Gate (class): the matrix and the README describe the shipped contract, and `npm run lint` passes.

## Streams and groups

| Stream | Repository | Group | Tasks in order | Group rationale |
| --- | --- | --- | --- | --- |
| likec4-mutator | likec4-mutator | G-foundation | T001, T002, T003 | The foundation of every new write: contract types and input shapes, addresses, scope-aware checks, list edits. Each later group depends only on it. |
| likec4-mutator | likec4-mutator | G-items | T004, T005, T006, T007 | One mechanism: the item write. The `where` and `with` planners feed the single item update composition; T006 ships the SDK methods with their operations, T007 their guides. |
| likec4-mutator | likec4-mutator | G-targets | T008, T009 | One mechanism: target lists in every container; T008 ships the SDK methods with their operations, T009 their guides. |
| likec4-mutator | likec4-mutator | G-layout-release | T010, T011, T012 | Rule-level writes outside item and target lists, then the release pass. The release alone is too small for its own group. |

## Dependencies and build order

- One stream; the groups run strictly in the order above.
- G-foundation: T001 first; T002 and T003 wait for T001.
- G-items:
  - T004 waits for T001 (types and shapes), T002 (`isExactlyOne`) and T003 (line-comment boundary);
  - T005 waits for T001 and T002 (contexts and scopes);
  - T006 waits for T002, T003, T004 and T005;
  - T007 waits for T006.
- G-targets: T008 waits for T001, T002 and T003; T009 waits for T008.
- G-layout-release:
  - T010 has no foundation dependency;
  - T011 waits for T001 (`AutoLayoutRulePatch`, `ViewRuleUpdatePatch`);
  - T012 waits for T010 and T011 (edges).
  - T012 must also follow T007 and T009, whose `[Unreleased]` entries it moves. The skeleton format rejects that edge (`group-external-edge`: a group's external edges go only to foundation), so it is a barrier written in the T012 body: the executor checks that T007 and T009 are closed in Skein and that their entries are in `CHANGELOG.md` before any edit, and stops otherwise. Stream order (G-items and G-targets before G-layout-release) gives the same order.
- Shared files are edited in stream order, never in parallel:
  - `mutator.ts`: T006, T008, T010, T011;
  - `mutations-file.ts` and `run-operation.ts`: T006, T008, T011 (`mutations-file.ts` only);
  - guides and `CHANGELOG.md`: T007, T009, T010, T011, T012;
  - `tests/types/view-contract.ts`: T001, T011;
  - `write-checks.ts`: T002, T010, T011;
  - `rule-specs.ts`: T001 only.

## Delivery strategy

- MVP is G-foundation plus G-items. STOP & VALIDATE after T007 (code complete since T006) with the narrow unit run of the item tests through Progon.
- Then G-targets, with STOP & VALIDATE after T009.
- Then T010 and T011 and the full unit run, then T012.
- Mutation is the final gate on the whole diff. The command comes from the project's `## Тестирование` section.

## Risks and rollback

- The scope-aware refactor of `checkViewRule` (T002) could shift a released message or field. `checkViewRule` stays a thin wrapper that throws the first collected failure, and the released write tests must pass unchanged.
- The list and condition planners could diverge from the parser or the read. The re-tokenize and re-read post-conditions fail loudly instead of writing a wrong result.
- The `moveViewRule` change touches a released operation. It keeps the released range and comment behaviour, changes only how literal lines are carried, and is recorded in the CHANGELOG.
- Rollback: every task is one commit on the feature branch, so revert the commits of the affected group. G-foundation is additive.

## Known residuals

Every ОСТ-2 line is closed by a task:
- ОСТ-2-1 · BLOCKER · closed by T003 (ownership spans, list boundary, line-comment boundary), applied by T006 and T008.
- ОСТ-2-2 · BLOCKER · closed by T010: the three move paths are separate, and only `moveViewRule` changes, over its released CST range (OQ-4 → B).
- ОСТ-2-3 · MAJOR · closed by T010: the read of a group title stays the released projection, and T010 writes the literal only.
- ОСТ-2-4 · MAJOR · closed by T002 (contexts and scopes), T005 (old and final classes) and T006 (composition).
- ОСТ-2-5 · MAJOR · closed by T004 (written chains, connector and its comments).
- ОСТ-2-6 · MAJOR · closed by T001 (shared shape checks), T006 and T008 (operations), T007 and T009 (guides).
- ОСТ-2-7 · MAJOR · closed by T011 (the rule read and the computed layout observed separately).
- ОСТ-2-8 · MAJOR · closed by T006 and T008: non-editable order and fields by the lead's decision, kinds by role, and icon and cascade outcomes as released.
- ОСТ-2-9 · MAJOR · closed by T010 and T011, which replace only the INV-6 expectations.
- ОСТ-2-10 · MAJOR · closed: every round-3 edit of the spec traces to a task below.

Stage 3 closed at the owner's round limit (1 round, one critic). Every ≥MAJOR finding of that round was triaged and edited into this plan; the edits were not criticised again. The carrier of every line is the test-plan critique.
- ОСТ-3-1 · BLOCKER · лимит владельца · этап 3, круг 1 · a boundary list edit next to a kept `//` comment must keep the line break after it and re-tokenize the list and the rule body (T003) → носитель: критика тест-плана
- ОСТ-3-2 · BLOCKER · лимит владельца · этап 3, круг 1 · three move paths: `updateView({ folder })` in one file normalizes LF/CRLF and keeps a lone CR, `moveView` to its own file is rejected on `file`, `moveViewRule` and `moveView` to another file keep literal bytes (T010, spec 154e556) → носитель: критика тест-плана
- ОСТ-3-3 · MAJOR · лимит владельца · этап 3, круг 1 · `moveViewRule` moves its released CST range and keeps the released behaviour of comments outside the rule (T010) → носитель: критика тест-плана
- ОСТ-3-4 · MAJOR · лимит владельца · этап 3, круг 1 · a composed item patch addresses `null` by the old context and checks written values by the final one, both transition directions (T005, T006) → носитель: критика тест-плана
- ОСТ-3-5 · MAJOR · лимит владельца · этап 3, круг 1 · every check failure has a scope (local, `with` wrapper, `icon` duplicate, item form); a patch writing any `with` field runs the wrapper check, and a `with` patch of only `null` values does not (author's assumption) (T002) → носитель: критика тест-плана
- ОСТ-3-6 · MAJOR · лимит владельца · этап 3, круг 1 · condition connectors come from operator chains bounded by written parentheses (`a or b and c`), first and last operands, comments next to the cut (T004) → носитель: критика тест-плана
- ОСТ-3-7 · MAJOR · лимит владельца · этап 3, круг 1 · one shape check shared by the SDK and both transports: `patch.where.position`, global `type`, `at` without `index`, `--at '{}'`, a top-level batch `before`, `patch.with.style` under SC-004 (T001, T007, T009) → носитель: критика тест-плана
- ОСТ-3-8 · MAJOR · лимит владельца · этап 3, круг 1 · the `autoLayout` patch is observed in the rule read and separately in the computed layout: not-last and last rule, a written `0`, view-body `routing`, removed `routing` (T011) → носитель: критика тест-плана
- ОСТ-3-9 · MAJOR · лимит владельца · этап 3, круг 1 · non-editable field and order: `rule` / `name` / `address` right after the view or definition is selected, `block.file` before `block.index`, with valid and stale nested addresses in SDK, CLI and batch (T006–T009) → носитель: критика тест-плана
- ОСТ-3-10 · MAJOR · лимит владельца · этап 3, круг 1 · kinds by role: a deployment-only kind is rejected in `element.kind` and accepted in the `kind`, `source.kind` and `target.kind` leaves; the released `renameKind` rejection for a shared name and the library-icon binding stay (T002, T006) → носитель: критика тест-плана
- ОСТ-3-11 · MAJOR · лимит владельца · этап 3, круг 1 · only `updateViewRule` takes `ViewRuleUpdatePatch`; `updateViewsBlockStyle` and `updateGlobalRule` keep their released type and fields (T001, T011) → носитель: критика тест-плана
- ОСТ-3-12 · MAJOR · лимит владельца · этап 3, круг 1 · `rank same` parent chains come from each non-empty value of the final list, with an authored trailing comma and inner empty positions (T002, T008) → носитель: критика тест-плана
- ОСТ-3-13 · MAJOR · лимит владельца · этап 3, круг 1 · the lead's decisions on the limit round: a tab in a title with a line break is kept and a single-line title keeps the released tab-to-space; the non-editable fields of ОСТ-3-9 (T010, T006–T009) → носитель: критика тест-плана
- ОСТ-3-14 · MAJOR · лимит владельца · этап 3, круг 1 · правка последнего круга без критики: all plan edits of round 1 and the spec repair 1 edits after its targeted re-critique (US-6 byte guarantee, INV-7 and Errors order, kind leaves) → носитель: критика тест-плана

## Spec traceability

| Spec id | Tasks |
| --- | --- |
| US-1 · SC-001 | T001, T003, T006, T007 |
| US-2 · SC-002 | T002, T006, T007 |
| US-3 · SC-003 | T004, T006, T007 |
| US-4 · SC-004 | T005, T006, T007 (incl. `patch.with.style` named in SC-005) |
| US-5 · SC-005 | T001, T002, T003, T008, T009 |
| US-6 · SC-006 (three move paths, tabs) | T010 |
| US-7 · SC-007 | T001, T011 |
| SC-008 | T006, T007, T008, T009, T010, T011, T012 |
| INV-1 | T001, T006, T008 |
| INV-2 | T003, T004, T005, T006, T008, T011 |
| INV-3 | T002, T006, T008 |
| INV-4 | T003, T004, T011 |
| INV-5 | T001, T006, T007, T008, T009 |
| INV-6 | T010, T011 |
| INV-7 (roles, non-editable field and order) | T006, T008 |
| Contract rows | T001, T006, T007, T008, T009, T010, T011 |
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
