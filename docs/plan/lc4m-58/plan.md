# Implementation plan for authored relationship writes

**Task** `lc4m-58` · **Date** 2026-12-08 · **Base** `adb4cdf` (0.20.0) · **Requirements** [Specification](spec.md)

## Summary

Extend the existing SDK update and add operations and their standalone CLI and apply adapters. The editor selects the original authored declaration, composes source-range edits in its original container, and verifies the staged references and extension membership before publishing. Logical and deployment relations share the connector and property editors. Each retains its own selector, endpoint resolution, and read model.

## Technical context and invariant gate

LikeC4 Mutator is one TypeScript repository with a synchronous write API and LikeC4 1.60.0 in the lockfile. `src/mutator/mutator.ts` owns the staged commit boundary. `src/mutations-file.ts` defines the operation schema and shared CLI/apply input. `src/operations/run-operation.ts` adapts each decoded operation to the SDK for both command paths. The workspace indexes distinguish matching documents from editable documents. `applyEditGroups` already stages text, preserves line endings and publishes all in-memory changes together. Its selected-project verification callback and cross-project reference checks need a separate per-project relationship applicability check to satisfy INV-4.

The project guidelines authorize Progon unit tests and final mutation testing. Static gates are `npm run build` and `npm run lint`. The repository changes are confined to the library, CLI and their documentation and tests. Each feature task ships its SDK types, error contract, CLI/apply forwarding, guide changes and relevant `lc4m` changelog IDs in the same change as the behavior they describe. Update all affected public statements about supported behavior, placement and error paths, including the existing DSL coverage matrix when support changes without a grammar change. [Documentation index](../../README.md)

## Implementation decisions

| Decision | Mechanism and existing boundary |
| --- | --- |
| Preserve authored declaration identity across edits | Use the document, physical container and carried source locations to find the same declaration and its complete endpoint roles after reparsing. The existing reference catalogue and carry utilities compare bindings. A final FQN can identify several authored occurrences. |
| Verify logical extension applicability per project | Reuse the staged project indexes and the existing authored fingerprint. Record each affected physical relation and block, including an empty authored block. Compare the intended before-and-after membership sets. Separately evaluate the native validator’s parsed relationship key and the builder’s effective relationship key after kind defaults and native model eligibility. The builder omits an empty contribution. The validator checks its written header. The endpoint and contribution checks follow the pinned parser and builder, including declared element kinds, containing ancestors, and canonical imported/global references. Refuse when the existing indexes cannot prove an affected binding or membership. [Native validator](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/validation/relation.ts) · [Native builder](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/model/builder/buildModel.ts) |
| Keep the write API synchronous | Project the pinned matching rules over the staged source in the existing relationship query and write code. Use the native builder and diagnostics as independent unit-test oracles. Public `validateModel` is asynchronous and omits warnings. |
| Keep selectors distinct from patches | Preserve the transport’s existing selector fields during mutation decoding. Resolve the complete final pair against the old container and stage it together with text and decorations. Keep the released property-only paths for unchanged contracts. |
| Work from the deployment reader’s result set | Start from the complete ordered match list, join candidates to physical declarations and resolve the supplied occurrence in one normalized file. Use the released lexical workspace key for bound inputs and the existing virtual document normalization for flat inputs. Read-only candidates affect ambiguity before any editability decision. |
| Preserve a single transport contract | T002, T003, T004, T005, T006, T007, T008 and T009 each update their explicit field forwarding in `runOperation`. Use the existing typed schema, shared form checks and error encoders. Each task verifies the same authored effect through direct SDK, standalone CLI and apply, with each surface’s released result shape and the corresponding field path for refusals. Apply keeps its publication boundary. Verify the staged sequence through both output modes with the same selector filters and structured error path. |

### Complexity tracking

Per-project attachment verification is required because another project can consume the same declaration or block through workspace configuration and interpret the final edit differently. The existing publication checks prove reference stability. The new relationship-specific proof also tracks each receiving relation and its contributing block. Reuse staged index construction and compute the proof for relevant projects and relationships only.

The deployment selector needs a file-key lookup and addressed ambiguity data because title and kind filters can leave multiple physically distinct declarations. Keep the occurrence calculation beside the existing deployment reader selector and use that implementation for update and removal.

## Foundational work

### T001 · Reuse the existing relationship connector across source writers

**Paths** `src/mutator/codegen.ts`, `src/mutator/extend-ops.ts`, `src/mutator/relationship-ops.ts`, `src/mutator/mutator.ts`, `src/query/relation-node.ts`.

Use the existing logical connector formatter in the other relationship generators where it preserves the released spelling. Keep the SDK’s path-specific connector validation at the write boundary. Expose the authored connector spelling and token span through the existing relationship syntax helpers when required by the writers. Use the specification’s **Identity connector** row for both relationship edits and rewritten extension headers.

**Gate** All existing add and extension add paths keep their plain, bracket and directed dot behavior. The existing writers consume the shared mechanism, and the build confirms the callers use compatible connector inputs.

### T002 · Prove native logical extension applicability and ship dot create and merge

**Paths** `src/query/relation-extends.ts`, `src/query/workspace-index.ts`, `src/query/reference-snapshot.ts`, `src/mutator/extend-ops.ts`, `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/operation-commands.ts`, `docs/guides/model.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`. **Depends on** T001. **Issue** `lc4m-15.83`.

Add the relationship-specific staged proof in **Implementation decisions** and use dot extension add as its first caller. Work from each relevant project’s staged `WorkspaceIndex` and reference evidence. Pair blocks and relationship declarations with physical source sites. Reuse the normalized authored fingerprint for attachment and the effective identity for the builder comparison. For applicability diagnostics compare the staged extension’s written header against the project’s parsed relationships before defaults. Compare effective builder receivers only among relations with provable native model participation. A normalized empty block retains authored membership and has no builder contribution. A resolved authored name alone leaves the native participation of its declaration unproved.

Validate explicit connector shape, selected kind and direction before examining the destination. Use the released shared consent, contribution conflicts and first eligible block selection. Determine the physical destination before composing edits. For merge, prove the written endpoints in the selected block’s own `model` scope. For create, prove the intended written endpoints at the actual insertion site. Run the staged proof after composing either edit, including a contribution-only merge with a preserved bracket header. Verify the resulting contribution, native model participation and exact consented receiving set before publication. Forward `kindForm` from the shared adapter and preserve omitted-option behavior.

**Gate** Successful dot create and dot merge target the intended physical relationships, appear in the native builder and produce no applicability warning. An existing merge header retains its exact spelling. Exercise a file where the default insertion model and the selected merge model bind the same spelling to different endpoints. An authored match whose endpoint is omitted by the native builder refuses both pertinent paths on `source`, preserving the original files. Tests use native builder and warning diagnostics independently of the staged proof, including project membership that makes one file visible from more than one interpretation. Covers `ОСТ-2-1` and `ОСТ-2-2`.

### T003 · Clear authored text using one composed property edit

**Paths** `src/mutator/relationship-ops.ts`, `src/mutator/cst-helpers.ts`, `src/mutator/mutator.ts`, `src/query/likec4-text.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/encoding.ts`, `docs/guides/model.md`, `docs/guides/deployment-writes.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`. **Depends on** T002. **Issue** `lc4m-15.49`.

Extend the shared property editor with nullable inputs and occurrence removal for all three text fields. Compute the positional cut and the neighboring effective own values before composing removal, insertion and replacement ranges. Preserve comments, including those within a removed span. Use the existing normalization of positional technology when emitting its named property. Preserve the semantic distinction between absent and explicitly empty. An empty inline description that already defers to another value must not produce a new winning assignment. An empty inline technology can be the winning own value and must remain so when carried into the body. Preserve unrelated body values, and let an explicit adjacent patch win over a carry. Deployment removes only the necessary suffix of ignored positions and retains effective body properties.

Use the T002 proof when clearing a logical title requires an extension rewrite. Derive the final title and kind from the staged declaration. Leave property-only retitle with a non-null title on the released path. Use the existing nullable-text schema and flags. The adapter forwards omission, empty and null distinctly and retains deployment `title` and logical `label` on their existing surfaces. Document text removal in the coverage matrix as well as the write guides.

**Gate** Both domain updates remove every authored occurrence of the selected field and preserve unaffected body values, comments and final-kind fallback. Logical title clear preserves the physical membership set or refuses the entire write. Exercise a required rewrite whose inherited title would warn, an independent edit with preserved membership, and a no-op clear. Released non-null retitle and deployment patch behavior still pass regression checks.

## Scenario work

### T004 · Author logical text and tags in a selected header or body

**Paths** `src/mutator/codegen.ts`, `src/mutator/relationship-ops.ts`, `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/operation-commands.ts`, `docs/guides/model.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`. **Depends on** T001. **Issue** `lc4m-15.44`.

Compute the legal contiguous positional prefix and the body property set in the shared logical generator. Feed the same option validation and generation through model root, element declaration and selected element extension. Use the existing text formatter for literal forms, with relationship-specific prefix checks. Element `textPlacement` validates a different positional grammar and accepts a different field set. Forward `textPlacement` and `tagsPlacement` through the shared adapter. Keep the no-option formatting path and apply extension-consent checks to the resulting relationship identity.

**Gate** Each supported container writes each requested property in exactly one authored slot and rereads the correct effective values. Cover inline description and technology, header tags, tags-only headers, mixed placement and an explicitly empty body value. An absent or Markdown prerequisite and conflicting placement fail on the requested field before any write. Legacy calls keep their authored forms and extension-consent behavior.

### T005 · Change logical relationship identity and retain authored attachment

**Paths** `src/mutator/relationship-ops.ts`, `src/mutator/mutator.ts`, `src/mutator/extend-ops.ts`, `src/query/relation-extends.ts`, `src/query/workspace-index.ts`, `src/query/reference-catalogue.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `docs/guides/model.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/write-behavior.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`. **Depends on** T001, T002, T003. **Issue** `lc4m-15.50`. **Implementation planning required** for composite source ranges and membership changes.

Select the old declaration with the existing selector and derive the authored roles from its node. Resolve intended endpoint changes from the original container, preserving the written form when the physical binding is unchanged. Apply the US-3 final-pair check to both resolved endpoints, including an identity patch that supplies only one endpoint. The shared adapter keeps old selection fields separate from `identity`. Compose endpoint, connector and property edits. Identify the same declaration after staging and verify both final endpoint roles, even if both were rewritten or the original source was implicit. Determine the final fingerprint from staged own text and final kind. Use T002 to compare the physical relation-to-block map in every affected interpretation, including consumers of shared files. Plan necessary header edits using each extension file’s own resolver and connector spelling. Leave spelling-only identity changes independent of extension edits. Verify the final composition with simultaneous contribution removal, including an extension that becomes empty. The absent-kind and declared `default` fingerprint equivalence governs attachment. The final authored kind governs fallback.

**Gate** Supported containers retain the declaration and its verified endpoint bindings for simple and composite patches. Equal or ancestor-related final endpoints fail on `identity.target` in SDK, standalone CLI and apply and preserve every file, including when only one endpoint changes. Rewritten extensions reach exactly the intended declarations, including when direction or title changes. A map conflict, an unwritable required rewrite or unprovable binding leaves every file unchanged. An unchanged matched read-only header permits spelling-only changes. Preserve the released property-only validation path and unrelated view source.

### T006 · Expose and edit logical relationship navigation

**Paths** `src/query/query.ts`, `src/query/types.ts`, `src/query/view-resolver.ts`, `src/query/reference-catalogue.ts`, `src/mutator/view-address.ts`, `src/mutator/relationship-ops.ts`, `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/read-commands.ts`, `docs/guides/model.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`. **Issue** `lc4m-15.63`.

Resolve ordered authored navigation references using the dynamic view role and build `text` and `target` from the same occurrence. Reuse the view declaration index for the stricter write check across view types. Set or clear source-range edits in the declaration’s body through the shared property editor, retaining comments and making set leave one assignment. Reuse the existing reference catalogue and view removal cascade. The read commands expose the SDK’s structured pair. The shared write adapter forwards `navigateTo`, including null. Resolve the target from the current staged index during apply so a prior view operation is visible.

**Gate** The read distinguishes absent, unresolved and uniquely resolved navigation and agrees with the specification’s mixed-view-type example. A valid set or clear preserves surrounding text, rejects invalid set on `navigateTo` and never revives an older assignment after view cascade. SDK and JSON reads expose the same pair.

### T007 · Address deployment matches by normalized file and occurrence

**Paths** `src/mutator/deployment-ops.ts`, `src/mutator/mutator.ts`, `src/query/deployment-query.ts`, `src/query/workspace-index.ts`, `src/workspace/paths.ts`, `src/index.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/encoding.ts`, `src/cli/program.ts`, `docs/guides/deployment-writes.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/write-behavior.md`, `CHANGELOG.md`. **Issue** `lc4m-15.55`.

Keep the full released reader selector and order and pair its output with authored ranges. Then apply the address file filter and count only matching declarations in that file. Reuse virtual document normalization and the bound workspace key for their respective modes. The existing authored extension and source-address helpers provide occurrence patterns. Deployment relationship selection needs its own complete reader order and mode-specific keys. Use a typed `InvalidWriteError` subtype following the logical ambiguity error pattern. Expose each address and editability in the ordered payload and render standalone and apply details from that same payload, including file paths with spaces. The shared adapter forwards `address` as a selector field for both update and remove. Both use the same resolver and current staged state.

**Gate** An unchanged emitted address and filters resolve the same physical relation across relevant containers. A mixed editable/read-only set stays ambiguous without an address and has complete metadata. Separately verify an unusable file and an invalid or unavailable ordinal, with no fallback. Apply can re-count after an earlier mutation, and preserves outputs and suppresses success lines on a late error.

### T008 · Add deployment dot spelling and declaration-body placement

**Paths** `src/mutator/deployment-ops.ts`, `src/mutator/codegen.ts`, `src/mutator/body-layout.ts`, `src/mutator/mutator.ts`, `src/query/deployment-index.ts`, `src/query/deployment-resolver.ts`, `src/query/deployment-query.ts`, `src/query/reference-catalogue.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `docs/guides/deployment-writes.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/write-behavior.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`. **Depends on** T001. **Issues** `lc4m-15.51`, `lc4m-15.52`.

Use the connector contract from T001 for all deployment add placements. Forward `placement` and `kindForm` through the shared adapter. Use the specification’s **Deployment creation** row for placement selection and error precedence before writing. Retain the released root default and explicit-source selected extension path. For nested placement identify a unique editable reader-visible owner by its physical declaration. Insert a source-less relation through `BodyInsertions` even when no body exists. Resolve the target from the staged body in the actual owner’s context. Compare both authored endpoint bindings including the logical descendant’s provider reached through the selected instance. Apply the released equal-or-ancestor hierarchy check to the completed deployment pair on `target`, including the implicit source. The existing explicit extension add supplies the staged endpoint-binding pattern. For nested placement, the staged deployment query also verifies the implicit owner and reader membership before publication.

**Gate** A root, declaration-body or explicitly extended deployment permits a valid directed dot connector and preserves bracket defaults. Both declaration types can acquire a new body, including a declaration physically authored inside an extension. Explicit `top` with `extend` fails on `extend`. `nested` with `file` fails on `file`, including when `extend` is also present. `nested` with only `extend` fails on `extend`. With `placement` omitted, `file` and a selected `extend` fail on `file`. An invalid hierarchy or unprovable target fails before publication. A target into an imported logical descendant retains both physical components and the new relation stays visible in the mutator reader.

### T009 · Change deployment relationship identity in its original container

**Paths** `src/mutator/deployment-ops.ts`, `src/mutator/relationship-ops.ts`, `src/mutator/mutator.ts`, `src/query/deployment-resolver.ts`, `src/query/deployment-query.ts`, `src/query/reference-catalogue.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `docs/guides/deployment-writes.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/write-behavior.md`, `docs/likec4-coverage.md`, `CHANGELOG.md`. **Depends on** T001, T003, T007, T008. **Issue** `lc4m-15.82`. **Implementation planning required** for role-specific range edits and verification against the original receiver.

Use T007 to select the original declaration. The shared adapter forwards `identity` separately from the original endpoint, kind, title and address filters. Resolve endpoint edits using the existing resolver and the proof pattern from T008. Check both completed endpoint roles and the final declaration’s reader visibility, including the declared instance target and its physical logical descendant. Keep an unchanged implicit owner implicit. A changed source only becomes explicit if the original body admits it and the new spelling is provable. Compose connector and text edits with the existing property editor, applying the specification’s validation paths to identity fields while keeping the existing property-only validation. Deployment edits stay in the original deployment container and concern only the selected relation.

**Gate** Authored orientation, scope, unchanged references and exact occurrence survive in root, declaration and extension bodies. Reject equal or ancestor-related deployment paths even when their logical descendants differ. Invalid, ambiguous or read-only operations make no changes. U01, U02 and U03 verify T009’s own behavior and atomic refusals.

## Streams and groups

| Stream | Repository | Group | Ordered tasks | Reason |
| --- | --- | --- | --- | --- |
| `likec4-mutator` | `rebaseandpanic/likec4-mutator` | G1 · Shared writes and applicability | T001, T002, T003 | Connector and property editing are shared across the domains. T002 supplies the common logical applicability proof with an immediate public consumer. |
| `likec4-mutator` | `rebaseandpanic/likec4-mutator` | G2 · Logical relationship source and navigation | T004, T005, T006 | These tasks share authored logical scopes, relationship source editing, and the logical read path. |
| `likec4-mutator` | `rebaseandpanic/likec4-mutator` | G3 · Deployment relationship selection and source | T007, T008, T009 | Address selection and placement supply the concrete declaration and proof mechanisms used by deployment identity updates. |

One executor owns the stream. Complete the groups and tasks in the table’s order. G2 depends on T001, T002 and T003. G3 depends on T001 and T003. Within a group the task dependencies above determine the order. SDK, CLI and apply move together in each public feature task. Stage 4 assigns test files and behavior and refusal checks to those implementation tasks in the test matrix.

## Verification and delivery

- After G1, verify the common editors against the pinned native diagnostics and builder with both empty and contributing logical extensions. Run the relevant unit selection through the project’s testing section and check build and lint.
- After G2, verify that composed logical edits preserve physical source and extension membership, including another project’s interpretation. Confirm the logical usage guides and DSL coverage matrix describe the released behaviors, including changes to support under unchanged syntax.
- After G3, verify the complete transport contract through Progon unit tests. Include a candidate file with spaces, an ordinal after an interleaved nonmatch, and a staged operation that changes the next selection. T006, T007 and T009 are prerequisites of the single publication test owner. P01 in `tests/cli/cli-apply-publication.test.ts` checks that a deliberate late apply rejection keeps staged identity and occurrence changes private, preserves destination files and produces no success output. Use the project’s testing section for the final unit and mutation commands.

## Risks and rollback

- A declaration can resolve in the authored index and still be absent from the native builder. Require the T002 builder and validator checks before publishing extension changes.
- Property and identity edits can touch adjacent ranges. Compose them before reparsing, and refuse when the resulting physical declaration or bindings cannot be proved.
- Workspace paths and normalized virtual keys have different rules. Preserve the loaded document names in reads and confine normalization to matching addresses.
- Other projects can interpret a shared file differently. Verify the affected project membership before committing the staged source maps.
- Before integration, revert the dependent change set in reverse dependency order if verification fails. This release changes only source edits and needs no data migration.

## Specification traceability

| Requirement | Tasks |
| --- | --- |
| US-1, SC-001 | T004 |
| US-2, SC-002 | T002, T003, T005, T009 |
| US-3, SC-003 | T001, T002, T005 |
| US-4, SC-004 | T001, T008 |
| US-5, SC-005 | T008 |
| US-6, SC-006 | T007 |
| US-7, SC-007 | T006 |
| US-8, SC-008 | T001, T003, T007, T008, T009 |
| US-9, SC-009 | T001, T002 |
| INV-1 | T002, T005, T007, T008, T009 |
| INV-2 | T002, T003, T004, T005, T006, T007, T008, T009 |
| INV-3 | T003, T005, T006, T007, T008, T009 |
| INV-4 | T002, T003, T004, T005 |
| INV-5 | T002, T003, T004, T005, T006, T008, T009 |
| INV-6 | T002, T003, T004, T005, T006, T007, T008, T009 |
| SC-010 | T002, T003, T004, T005, T006, T007, T008, T009 and the final transport verification |

## Known residuals

Both plan reviewers cleared `ОСТ-2-1` and `ОСТ-2-2`. The first test-plan review checks these findings after the prescribed review limit:

- ОСТ-3-1 · MAJOR · лимит владельца · этап 3, круг 1 · T002 must verify merge in the selected block’s actual scope and create at the insertion scope. → носитель: критика тест-плана
- ОСТ-3-2 · MAJOR · лимит владельца · этап 3, круг 1 · T005 rejects the completed logical pair on `identity.target` across all write surfaces. → носитель: критика тест-плана
- ОСТ-3-3 · MAJOR · лимит владельца · этап 3, круг 1 · T008 needs distinct placement conflict paths and precedence across all write surfaces. → носитель: критика тест-плана
- ОСТ-3-4 · MAJOR · лимит владельца · этап 3, круг 1 · T002, T003, T004, T005, T006, T007, T008 and T009 must exercise actual adapter forwarding into the SDK. → носитель: критика тест-плана
