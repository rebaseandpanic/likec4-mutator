# Deployment declaration identity, kind and style editing plan

**Date** 2026-12-08

**Task** lc4m-15.85 · Planning lc4m-15.85.1.2

**Source of requirements** [Specification](spec.md) at `afcae29c61a648f47b8d1b05248930fd221c2b8c`

**Release base** `ce02a87a333dd27de867199e824c0aa8dc493df2`

## Summary

For US-1, extend the existing atomic deployment property update and establish strict authored receiver proof. For US-2 and US-3, carry the physical declarations and reference sites through deployment-specific staged generations before publishing a single edit group. For US-4, extend the active style-block writer to clear fields while preserving authored comments and inherited reads. Each feature commit includes its SDK, JSON `apply`, standalone CLI, tests and API documentation.

## Technical context

This plan covers one TypeScript repository, `likec4-mutator`, on Node.js 22.22.3 or later. It uses the existing pinned LikeC4 1.60.0 parser and model and the Vitest 5 unit suite declared as `^5.0.3` in `package.json`. The public surface is `LikeC4Mutator` and exported TypeScript types in `src/index.ts`. JSON and CLI share `src/mutations-file.ts` and `src/operations/run-operation.ts`. The standalone registrar derives options from `MUTATION_FIELDS`. Workspace discovery and output use the existing editable-source model. [Source feasibility check](spikes/declaration-rewrite-feasibility.md)

## Engineering gates

| Rule | Application |
|---|---|
| Development and testing guides | Follow the project guidelines. Use `npm run build` and `npm run lint`. Lint checks source, script and dedicated `tests/types` TypeScript projects and the grammar matrix. The Vitest unit suite exercises the behavioral test files through the existing Progon profile at the wave and final gates. |
| Input and failure contract | Keep `InvalidWriteError` and structured site provenance. Carry field ownership through JSON mutation paths and CLI diagnostics. |
| API documentation | Update JSDoc, the deployment and logical-model guides, the JSON and CLI guides and applicable grammar coverage rows in the same commits as behavior. Record the originating lc4m task in each applicable changelog entry. |
| Infrastructure | This is an in-memory editor and file-based CLI. HTTP status, environment fallback, transactional outbox, service logs, metrics and secrets requirements are inapplicable. |

## Design decisions

### Deployment reference validation

Use original and staged parsed documents with the same selected project membership. The deployment index supplies declarations, frames, relationships and extension sites. The reference catalogue supplies authored roles, logical targets and physical evidence. Pair original and staged references by carried file, range and role, with explicit correspondence for replaced tokens. A spelling is acceptable only when both the intended target key and the physical binding can be established in the candidate scope.

Verify both deployment paths completely and compare the mapped physical declarations retained on them, including the terminal deployment declaration. For an endpoint inside an instance, also prove the same logical descendant and provider. An introduced destination ancestor must be the identified physical destination, and omitted source ancestors are justified by the move. Retain the original import occurrence except where US-3 permits a carried instance to reach the same provider declaration via a different destination occurrence. That exception also applies to references through the carried instance, with physical instance and logical descendant identity still required. A copied implicit name can become an explicit name, so the mapping pairs declaration occurrences even when the name token changes position or spelling.

The existing logical rename planner supplies token spelling, text transfer and source provenance primitives. Its existing prefix pairing and `changedRequiredReference` equal-length path comparison are insufficient for changed deployment ancestry and occurrence changes. Keep logical behavior intact and add deployment-specific comparison where those assumptions diverge. Existing `DeploymentResolver` lookup and indexed IDs also need a strict authored receiver proof for writes. A lookup of the terminal name alone does not establish the physical receiver chain.

Pair all previously resolved surviving sites before publication, including ordinary references outside the affected subtree that could be captured. Include changed scopes inside physically carried text and untouched extension bodies whose receiver changed. Keep unresolved ordinary links written as before and use the existing conservative checks for opaque references. Treat strict extension receivers separately. Stage their changed full paths with the declaration edits so descendants in extension files and their scope can be reconstructed at their intended new IDs before resolving ordinary references. Refuse a newly bound affected receiver, including an empty extension.

### Source placement, presence and publication

Choose exact physical source and destination owners with existing deployment placement and body insertion primitives. Keep a physical placement identity separate from deployment ID. Compose copied ranges, token mappings and reference edits over the original sources, then submit to staged edit publication through `applyEditGroups`. Preserve changed-files load order and update revisions only for files whose final text changes. Check editability of files that need patches in addition to the selected declaration and destination.

Apply the specification's [validation across declaration and model boundaries](spec.md#validation-across-declaration-and-model-boundaries). Effective presence uses the same node-kind, instance-target and ancestor availability criteria as `DeploymentQuery`, independently of inbound references. Scoped ID uniqueness and physical binding checks use each actual project interpretation. For move ancestry, compare staged authored deployment relationships by physical statement occurrence and both resolved endpoints via `DeploymentResolver.relationEndpoints`, including its implicit owner. Classify affected relations from physical carry or changed deployment bindings, with the ancestry check on the deployment components only. An unchanged baseline relation can retain its diagnostic where a carry shifts text offsets. Test this with the native validator and linked targets as appropriate. A resolved SDK relation read alone does not establish native validity.

### SDK, batch and CLI validation

The declaration-specific mutation entries use existing error and output paths. For identity moves, share semantic destination validation between SDK and `validateMutation`, and let the registrar decode `MUTATION_FIELDS`. Establish parent validity before top-level option compatibility and validate extension members and occurrence after those checks. See [public operations](spec.md#public-operations) for expected fields. Keep JSON `apply` sequential over the mutable workspace and use existing in-place diff and separate-export publication. Exercise the actual CLI code path so automatic flag registration and error mapping are included.

### Style editing

Use nullable leaf types on the five update payloads. Reuse style field validation with patch-specific null handling and reject invalid style object shapes at the SDK boundary. Use `patchStyleFields` to distinguish replacements, cleared authored fields and additions. Compute the disposition of the first block from the final mixed patch, then use CST ranges to preserve original comments and edit only the authored layer. The logical body icon and deployment body-icon placement remain distinct. Existing read behavior supplies inheritance and arrow fallback.

## Complexity tracking

| Mechanism | Reason |
|---|---|
| Deployment-specific staged path correspondence | Node moves can change the length and membership of the path, and a moved instance can lawfully resolve via another import occurrence. An unchanged key or textual match cannot establish correspondence. |
| Independent authored ownership and effective presence checks | Extension children can be indexed under a written but ineffective parent, even when no inbound reference reveals the loss. |
| Comment-aware style subtraction alongside merge | Whole-block replacement can expose a later block or discard inter-token and trailing comments. |

## Implementation tasks

Setup is the recorded base and the existing test profile. Code tasks are ordered below. `[TEST]` denotes test code included in the commit. The test plan assigns concrete rows and independent fixtures. Each task's gate specifies the behavior its tests must exercise. In a wave, task closure uses the existing build and lint checks plus the mapping from its test-plan rows to the committed tests. The wave suite supplies execution results.

<a id="T001"></a>
### T001 · Prove the authored deployment receiver and ship kind reassignment [TEST]

- **Source task** lc4m-15.40. **Depends on** release base.
- **Paths** `src/mutator/mutator.ts`, `src/mutator/deployment-ops.ts`, `src/mutator/element-ops.ts`, `src/query/deployment-resolver.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`. Update `docs/guides/deployment-writes.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, the deployment kind rows in `docs/likec4-coverage.md` and `CHANGELOG.md`.
- **Mechanism** Establish shared authored receiver proof for deployment identity editing and kind reassignment. Verify each component of an enclosing strict extension path in the actual project. Apply the existing node writer with requested deployment kind uniqueness, the existing header-token editor adapted to node headers and the existing per-file contribution patch. Stage kind, optional header spelling, property edits and related reference checks together. Identify the deliberately replaced kind token and verify the requested kind at the same authored declaration. Add the update-node field and dispatch so the table-backed CLI exposes `--kind`. Keep the existing deployment property-error mapping and selection scope of kind-free writes.
- **Gate** Implement US-1 and SC-001 across both spellings, same-kind and compound requests. An unproved enclosing path rejects on `id`, and a duplicate requested kind rejects on `kind`. Ordinary property failures reject atomically with their prior field. Use `computedViews` in `tests/helpers/likec4-model.ts` to observe changed kind and tag predicates against the resulting source. Cover in `tests/mutator/deployment-nodes-update-remove.test.ts` and JSON and standalone input tests.

<a id="T002"></a>
### T002 · Ship deployment node rename and the staged deployment reference foundation [TEST]

- **Source task** lc4m-15.53. **Depends on** T001. **Requires planning** for correspondence and scope ordering.
- **Paths** `src/mutator/mutator.ts`, `src/mutator/deployment-ops.ts` and a deployment-specific identity edit module if needed, `src/query/deployment-index.ts`, `src/query/reference-catalogue.ts`, `src/query/reference-snapshot.ts`, `src/index.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`. Update deployment/write-behavior/CLI/JSON guides, affected deployment and qualified-reference coverage rows and `CHANGELOG.md`.
- **Mechanism** Use T001 selection and [deployment reference validation](#deployment-reference-validation). Map the node and its authored descendants, including children in newly spelled extension scopes. Replace the selected header name, record the changed name token's physical provenance, stage strict receiver rewrites and preserve/correct the surviving authored sites. Evaluate scoped collisions, same-name no-op and unsupported references. Expose the new operation and result through the common dispatch and option table.
- **Gate** Through normal inputs, a successful rename preserves all corresponding declarations and reference targets, including extension bodies in other files and paths through instances. Cover stable text, local segment rewrite and fully visible qualified rewrite classes. An impossible rewrite, capture, protected source, newly bound strict receiver or ID collision publishes nothing. Verify the strict receiver refusal even with no declarations in the receiver's extension. Use behavior tests in a deployment identity unit file and CLI/apply tests. This gate concerns rename and its foundation. Move-specific acceptance is T003 and T005.

<a id="T003"></a>
### T003 · Ship deployment node move and authored relationship validation [TEST]

- **Source task** lc4m-15.53. **Depends on** T002. **Requires planning** for staged cut, copy and ancestry checks.
- **Paths** `src/mutator/mutator.ts`, `src/mutator/deployment-ops.ts`, the deployment identity edit module if introduced by T002, existing placement/text edit helpers as required, `src/query/deployment-resolver.ts`, `src/query/deployment-query.ts`, `src/index.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`. Update deployment/write-behavior/CLI/JSON guides, affected placement, relationship and qualified-reference coverage rows and `CHANGELOG.md`.
- **Mechanism** Use T002 staged mapping and [source placement, presence and publication](#source-placement-presence-and-publication) for exact-body destinations, including root block selection, editable extension of a read-only node, and creation of an eligible body or block. Carry full authored content with attached comments using range-aware move helpers. Apply [input validation](#sdk-batch-and-cli-validation), cycle and resource checks. Stage source cut, destination insertion and dependent rewrites together. Distinguish carried relations, relations with changed bindings and unrelated baseline relations. Enforce the specification's ancestry condition on staged authored relationships across explicit and implicit endpoints.
- **Gate** Implement the node-move side of SC-002, SC-005 and SC-006. Check same-ID changes between different bodies, exact-body no-op, parent and extension file permissions, root selection in multi-block files, cross-file content preservation, strict receiver proof, relative resource refusal and effective presence without inbound references. Exercise both relationship source variants through a logical descendant and the two baseline diagnostic cases, as specified in SC-005. Require refusal on the specified destination field and unchanged source, revisions and queries. Verify native validity separately from SDK endpoint reads. Include changed-ID sequential batch, stale-ID rollback and equivalent frontend destination diagnostics.

<a id="T004"></a>
### T004 · Ship deployment instance rename [TEST]

- **Source task** lc4m-15.54. **Depends on** T002.
- **Paths** `src/mutator/mutator.ts`, `src/mutator/deployment-ops.ts`, the deployment identity edit paths from T002, `src/index.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`. Update deployment/write-behavior/CLI/JSON guides, instance named and unnamed rows in `docs/likec4-coverage.md` and `CHANGELOG.md`.
- **Mechanism** Apply [deployment reference validation](#deployment-reference-validation) to a unique instance, preserving its logical target and authored contents. Change a named instance's token, or make an unnamed instance explicit only when renaming it. Map the resulting deployment ID and provenance of the name even when the old occurrence was part of the logical target. Carry the membership and bindings of dependent endpoints and view references. Register the normal SDK, batch and CLI entries.
- **Gate** Implement the rename side of SC-003, SC-005 and SC-006 for both naming forms and direct or extended sources. Verify the logical provider preservation, rewrite of references through the instance, same-name no-op without explicit name insertion and scoped collision and ambiguity refusal. Extend the deployment identity and CLI/apply tests introduced by T002.

<a id="T005"></a>
### T005 · Ship deployment instance move [TEST]

- **Source task** lc4m-15.54. **Depends on** T003 and T004. **Requires planning** for implicit name and provider binding.
- **Paths** `src/mutator/mutator.ts`, `src/mutator/deployment-ops.ts`, shared deployment identity edit paths, `src/query/deployment-resolver.ts`, `src/query/reference-catalogue.ts`, `src/index.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`. Update deployment/write-behavior/CLI/JSON guides, affected instance, relationship, qualified-reference and rename-and-move coverage rows and `CHANGELOG.md`.
- **Mechanism** Reuse T003's exact-body placement, copy and move guards, including authored relationship validation and common destination precedence. Resolve a carried `instanceOf` in the destination document. Select a visible spelling for the original physical logical declaration, including a proven same-provider occurrence. Keep the implicit name when the spelling yields the original name. Otherwise materialize the unchanged name and carry its physical correspondence. Protect both components of descendant endpoint paths with [deployment reference validation](#deployment-reference-validation). Keep the independent instance-retarget writer.
- **Gate** Implement the move side of SC-003, SC-005 and SC-006, including same-ID move and no-op, direct versus extension permissions, and destination import visibility. Verify successful different-occurrence provider binding, refusal of unavailable or different providers, and preservation of inherited values and descendant endpoint bindings. Reuse T003's ancestry and baseline rules for relations carried or indirectly affected by an instance move. Exercise required parent and equivalent frontend diagnostics for conflicting destination inputs and sequential/no-op publication behavior.

<a id="T006"></a>
### T006 · Ship authored style field clearing in five updates [TEST]

- **Source task** lc4m-15.56. **Depends on** T001 for the combined node update gate.
- **Paths** `src/mutator/style-ops.ts`, `src/mutator/element-ops.ts`, `src/mutator/relationship-ops.ts`, `src/mutator/deployment-ops.ts`, `src/mutator/write-checks.ts`, `src/mutator/mutator.ts`, `src/index.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`. Update `docs/guides/model.md`, `docs/guides/deployment-writes.md`, CLI/JSON guides, applicable style coverage rows and `CHANGELOG.md`.
- **Mechanism** Implement [style editing](#style-editing) in the common update writer. Consume explicit null leaves to remove all their occurrences from the first block. Keep the first block when it shields a later block or contains comments after the patch. Use the comment-preserving CST helper where it covers the field, and retain standalone, trailing and inter-token comments of removed fields in order, including existing line endings. For the deployment icon path clear body-level duplicates as well as the first style block's icon. Keep ordinary non-null style placement behavior and use identical update-only shape/value semantics across SDK, decoded JSON and CLI.
- **Gate** Implement SC-004 and style input parity in SC-006 for the two relationship and three element-like update surfaces. Validate comment retention, first/later block behavior, mixed set/clear/omit, logical versus deployment icon behavior, no-op on absent entries, and inherited scalar, arrow and project defaults. Use `tests/mutator/style-merge.test.ts`, `tests/mutator/style-body-icon.test.ts`, `tests/types/style-contract.ts` and normal CLI/apply tests. Confirm creation/read type and runtime validation contracts through representative existing paths.

## Flow and groups

| Flow | Repository | Group | Tasks in execution order | Group rationale |
|---|---|---|---|---|
| Declaration edits | `likec4-mutator` | G01 · Kind and strict authored selection | T001 | The outward kind edit provides the shared strict source proof needed by the following group. It is a standalone foundation and delivery slice. |
| Declaration edits | `likec4-mutator` | G02 · Deployment identity | T002, T003, T004, T005 | The tasks share staged declaration and reference provenance, and T003 supplies placement and relationship checks reused by T005. G01 is its only external prerequisite. |
| Declaration edits | `likec4-mutator` | G03 · Authored style clearing | T006 | One coordinated patch and CST mechanism across five existing updates. G01 supplies the combined deployment kind update gate. |

One executor owns the flow in this checkout. File ownership overlaps by design across sequential commits. Each change includes its tests and API docs.

## Dependencies and build order

T001 establishes strict authored receiver proof and kind reassignment. T002 builds the identity rewrite transaction used by T003 and T004. T005 depends on both move placement and instance identity behavior. T006 depends only on T001 and is taken after G02 in the default sequence.

Each code task gates on build, lint and its test-plan row-to-test mapping. Type contract checks run with lint for the dedicated `tests/types` project. The test plan assigns concrete tests and narrow filters for red-test diagnosis and follow-up checks after fixes. Grammar coverage claims reflect the behavior shipped in their commit and keep verified existing fingerprints.

## Delivery and validation

- Deliver G01 before the identity group consumes its source proof. Its committed tests cover the three entry points, both header forms, extension ownership and computed view filters.
- Commit the G02 behavioral witnesses with their code. They cover multi-file results, unchanged state on refusals and staged publication across SDK and CLI tests. Use existing LikeC4 language services in test helpers when native link or model validity is the oracle.
- Commit the G03 witnesses for the five update surfaces and the compound deployment node case. At the end of each wave, execute the full Progon unit suite once. For a failing wave result, diagnose the responsible change and rerun only the failed and affected tests after the fix.
- On the final revision, run the final full unit, build and lint checks under the existing project instructions before mutation.
- Run final mutation using the command and changed-source scope from [project testing](../../../AGENTS.md#тестирование). Inspect surviving mutants and coverage evidence before accepting the result.

## Risks and rollback

- A generated ID can appear to identify the same declaration while its physical target or deployment ancestor has changed. Keep proof at the exact authored sites and candidate scope.
- Follow neither generic model FQN rules nor authored-text equality as the sole deployment binding oracle. Use strict receiver paths, implicit owners and the logical descendant reached through a specific instance.
- Source spans can be reordered within one file and can cross differently formatted destinations. Carry provenance for attached comments, literal content and name tokens using the existing transfer helpers.
- A mid-batch failure must precede any output writes. Roll back a shipped change by reverting its feature commits in reverse dependency order, including the corresponding code, documentation and changelog entries.

## Known residuals

The specification defines the required behavior. Plan critics confirm the following contract-to-task mappings and pass any remaining verification to the next stage.

| ID | Severity | Plan verification |
|---|---|---|
| ОСТ-spec-3 | BLOCKER | T003 and T005 use the same move ancestry decision for previously invalid affected relations and the independent baseline diagnostic case. |
| ОСТ-spec-4 | BLOCKER | T003 observes both source roles reaching an instance descendant under SC-005, and T005 uses the validation mechanism for its moved targets. |
| ОСТ-spec-1 | MAJOR | T001 establishes full strict receiver proof and gates a compound update refusal on `id`. T002, T003 and T005 consume the proof. |
| ОСТ-spec-2 | MAJOR | T003 defines common destination precedence and includes equivalent decoded requests across all inputs. T005 uses it with the required non-null parent. |
| ОСТ-spec-5 | MAJOR | T001, T002, T003 and T005 separate source selection, candidate presence, target correspondence and authored relationship validity, including baseline behavior. |

## Specification traceability

| Requirement | Tasks |
|---|---|
| US-1 · Deployment node kind | T001 |
| US-2 · Deployment node identity | T002, T003 |
| US-3 · Deployment instance identity | T004, T005 |
| US-4 · Authored style clear | T006 |
| ИНВ-1 · Authored source and destination proof | T001, T002, T003, T004, T005, T006 |
| ИНВ-2 · Scoped IDs and physical placement | T002, T003, T004, T005 |
| ИНВ-3 · Reference preservation and strict receivers | T001, T002, T003, T004, T005 |
| ИНВ-4 · Presence, relationship validity and atomicity | T001, T002, T003, T004, T005, T006 |
| ИНВ-5 · Authored carry and resource integrity | T003, T005 |
| ИНВ-6 · Nullable update leaves | T006 |
| ИНВ-7 · Validated no-op | T002, T003, T004, T005 |
| SC-001 · Computed kind and tag behavior | T001 |
| SC-002 · Node rewrite and placement | T002, T003 |
| SC-003 · Instance placement, name and provider | T004, T005 |
| SC-004 · Style fallback and comments | T006 |
| SC-005 · Failures and baseline diagnostics | T001, T002, T003, T004, T005, T006 |
| SC-006 · Surface parity and documentation | T001, T002, T003, T004, T005, T006 |
