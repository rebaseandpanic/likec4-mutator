# Plan — Edit declaration kinds, spelling and authored text

**Date** 2026-12-07 · **Requirements** [Approved specification](spec.md) · **Run** `lc4m-15.84` · **Baseline** `2f80bd1dc426b315e5b85615319601cb0b390b41`

## Summary

Implement US-1, US-2, US-3 and US-4 in the existing declaration writers. Use the current per-project indexes, CST edits and staged reference validation. Route the four affected CLI commands and `apply` entries through the same SDK operations. The original tasks are `lc4m-15.38`, `lc4m-15.39`, `lc4m-15.45` and `lc4m-15.47`.

## Technical context

`likec4-mutator` is the sole repository. The baseline package uses Node `>=22.22.3`, TypeScript `^7.0.2` and LikeC4 `1.60.0`. Stateful writes enter `LikeC4Mutator` in `src/mutator/mutator.ts`. `updateDeclarationEdits` already handles text and body edits for all three receiver types. `generateElement` is public and serves logical creation. `MUTATION_FIELDS`, `validateMutation`, `runOperation` and the CLI encoder already share the standalone and batch paths.

The flat SDK uses its loaded documents. A mutator bound through `LikeC4Workspace` uses the selected project's documents for local resolution and an editable subset for writes. Its existing reference transaction stages the selected and affected loaded projects. The live SDK query indexes rebuild after a successful publication.

## Invariant gate

- [x] Read the applicable DEV and TEST rules. This TypeScript scope uses no .NET or Go rules.
- [x] The changed public boundaries are TypeScript, CLI and batch. Preserve `InvalidWriteError.field` and existing mutation-path and flag translation. HTTP 422 and environment configuration do not apply.
- [x] The transaction is the existing in-memory source snapshot. This change adds no database, external call or outbox obligation.
- [x] Update the public guides and changelog in the commit that completes the public surfaces. There are no service events, metrics, logging or secrets in the change.
- [x] Use observable public behavior and pinned native parsing for acceptance. Run typechecks and grammar lint through `npm run lint`. Run unit and mutation on Progon test VMs.

## Key design decisions

| Decision | Mechanism | Why |
| --- | --- | --- |
| **Target selection for new updates** | Validate request fields, resolve one authored declaration in the receiver's existing scope, check source editability and validate any requested kind, then evaluate no-op. Count logical occurrences using `forEachElementDeclaration` in `src/query/fqn.ts`, which retains duplicates across document walks. Use existing deployment selector and declaration arrays for nodes and instances. | `findFileContaining` takes the first matching document and `buildFqnIndex` keeps one entry for each FQN. Their results cannot establish uniqueness. Local authored children in extensions participate in the same walk. Read-only or import-only targets fail on `fqn` or `id`. Keep legacy requests on their existing selection path and use the existing creation contract for destination selection. |
| **Declaration header and reference validation** | Use the new-update preflight defined in T001 for all three receivers. Stage minimal CST token edits and record source copies for unchanged tokens and trivia that move. Reuse `applyEditGroups` and prospective indexes for the flat scope or the selected configured project and affected loaded consumers. | A logically identical spelling can change the name token's offset. Project checks compare physical source locations and logical target keys. The existing reference check skips sites with no baseline target or missing source carry, and the configured callback sees only the selected project. T001 explicitly verifies the required sites in every affected scope. |
| **Text planning from the pre-edit declaration** | Compute one final positional prefix and named edits before applying the mixed operation. Reuse CST anchors, `BodyInsertions`, range removal and existing literal encoders where they preserve the needed trivia and token provenance. Track authored presence, decoded and normalized values and surviving syntax independently. | Deleting an early literal can change a later literal's inferred field. Comment-aware cuts retain internal comments, and copied text retains its original LF/CRLF. One transaction preserves original precedence and rollback. |
| **Receiver and transport boundaries** | Keep shared text fields separate from receiver-specific fields in exported SDK patch types and runtime validation. Reject unsupported new keys at their own field before editing. Extend the existing mutation-field table, receiver-specific patch-presence validation and dispatcher. | Deployment patch types currently derive from the logical element patch, and their runtime writers read known fields. Explicit boundaries protect untyped calls and reject unsupported options without changing unrelated legacy input handling. Instance retarget stays an SDK action. |
| **Publication** | Reuse the staged SDK commit and `apply`'s private instance. Preserve standalone and batch preflight for in-place and separate output. | A late semantic rejection leaves the filesystem untouched. Physical I/O failure recovery and separate-process coordination continue to use the established CLI boundary. |

The scoped target check and positional edit planning are the only added coordination. They address duplicate authored declarations and order-dependent fields. No new dependency, generic patch framework, parallel writer or configuration is needed.

## Implementation

### Setup

Use the current checkout and project profile. The existing build, test and lint commands are sufficient. No setup commit is required.

### T001 — Reassign an existing logical element kind [TEST]

**Original** `lc4m-15.38` · **Depends on** none.

**Paths** `src/mutator/mutator.ts`, `src/mutator/element-ops.ts`, `src/mutator/write-checks.ts`, `src/mutator/deployment-ops.ts`, `src/mutator/specification-ops.ts`, `src/query/fqn.ts`, `src/query/kind-specs.ts`, `src/query/reference-catalogue.ts`, `src/query/reference-snapshot.ts`. Add `tests/mutator/declaration-kind-update.test.ts`.

- Add `kind` only to the logical update patch and reject the key on both deployment update receivers at runtime. Establish the target selection rule above as a reusable boundary for T002 through T004. Count exact logical kind declarations in the selected scope through `specificationDeclarations`, including same-file duplicates. Use the selected scope before consulting the effective kind map.
- Replace the authored kind token while keeping the FQN, source identity and all other source fragments. Establish one strict preflight for updates using the new behaviors, called before publication from `updateElement`, `updateDeploymentNode` and `updateDeploymentInstance` as their new fields are delivered. Verify the requested new kind and preserve the existing staged syntax, editability and protected-contribution checks. Supply the strict reference verifier to both flat staging and every affected loaded configured generation, including the selected project's writable source and affected provider, importer and read-only source contributions.
- Define the required set from authored reference sites in the pre-edit generation independently of which sites survive the carry map. Include sites targeting the selected declaration or descendants and sites in changed constructs that the edit promises to retain. For each required surviving site prove its carried site is unique, still exists and has the same binding to the exact physical declaration, including any import occurrence and deployment chain. In flat mode obtain the baseline and staged name-token range from the catalogue's place-aware binding resolver and the corresponding declaration indexes, since the serialized logical target key alone carries no physical location. Compare the carried name-token range and document with the staged physical target. Keep this proof within the existing index/snapshot mechanism. Track intentionally deleted or replaced reference-bearing tokens by exact old ranges from the requested edits, including the selected kind token as appropriate. Missing source carry, missing staged site, ambiguity or unprovable relevant binding fails preflight. An unresolved baseline site is admissible only when it can be established as unrelated to the affected target and edits.
- Translate a prospective syntax or binding refusal to the existing `InvalidWriteError` at the responsible request field before it leaves the SDK. Use `refusedOn` for parser refusals and preserve a typed refusal raised by the binding checks. Kind reassignment owns `kind`; the subsequent SDK tasks connect their own fields to the same preflight. A legacy request remains on the existing validation path.
- Preserve the authored expressions in views, predicates, imports, extensions, relationships and `instanceOf`. Default and membership changes follow the rebuilt query indexes. Verify consumers using the updated source snapshot, without implying that a separately held mutator instance is live-updated.

**Gate** SDK fixtures distinguish flat versus configured declarations and providers versus consumers. Cover editable extension children, duplicates within and across documents, ambiguity before same-kind no-op, and rejection on `kind` for invalid reassignment or a late failed preflight. Prove exact physical binding in flat scope, fail when a relevant site cannot be verified or carried, and allow an unrelated existing semantic diagnostic. A successful kind change preserves direct and protected bindings and authored overrides while local, imported and deployment reads reflect the appropriate new defaults. Include an authored predicate that matches zero elements after the edit. Compare source snapshots on rejection, including an unsupported deployment `kind` accompanied by an otherwise valid change. Typecheck with `npm run lint`.

### T002 — Convert declaration header spelling [TEST]

**Original** `lc4m-15.39` · **Depends on** T001 for target selection and staged reference verification.

**Paths** `src/mutator/element-ops.ts`, `src/mutator/deployment-ops.ts`, `src/mutator/cst-helpers.ts`, `src/mutator/text-edit.ts`, `src/mutator/mutator.ts`. Extend `tests/mutator/declaration-form.test.ts`.

- Expose `declarationForm` on logical element and deployment node updates. Use the existing form values. Locate the name, kind, `=` and intervening trivia through CST tokens. Compose a header edit with optional logical kind replacement in the same plan. Keep the moved name's source mapping, comment order, line-comment boundaries and original copied line breaks. Leave the positional suffix, body and adjacent bytes outside the header edit.
- Both logical elements and deployment nodes use T001's target rule and strict preflight on a form update, including a form-only request. Validate the requested form before identifying a no-op. Map a form-attributable validation, staging or binding refusal to `declarationForm`. Reject `declarationForm` at runtime on an instance; T001 owns rejection of node kind reassignment.

**Gate** SDK fixtures cover both directions for root and nested elements and nodes, both sides of `=`, adjacent comments and literals, mixed line endings, BOM and the opaque fourth logical string. A round-trip preserves parsed identities, bindings and all comments. A same-form request alone leaves bytes unchanged. Check form-only and mixed kind/form staging, the field on a late form refusal and atomic rejection of an instance receiving spelling alongside an otherwise valid edit. Typecheck with `npm run lint`.

### T003 — Unset owned declaration text [TEST]

**Original** `lc4m-15.45` · **Depends on** T001 for target selection and T002 for header composition.

**Paths** `src/mutator/element-ops.ts`, `src/mutator/body-layout.ts`, `src/mutator/cst-helpers.ts`, `src/mutator/deployment-ops.ts`, `src/mutator/mutator.ts`. Extend `tests/mutator/repeated-string-properties.test.ts`, `tests/mutator/deployment-nodes-update-remove.test.ts` and `tests/mutator/deployment-instances-write.test.ts`.

- Extend the shared SDK text patch so `null` removes every owned occurrence of the designated field. Use the three existing receiver anchors. Distinguish a positional token, a full named assignment range and the authored trivia surrounding each. Preserve unaffected duplicate assignments and comments. With a hole, retain the valid prefix and move a later winning value into the body only as needed to preserve precedence and normalization. The plan must keep an unused zero-length positional summary from becoming a winning named empty summary. Refuse a positional edit that would shift or discard the opaque fourth logical string.
- For an instance without a body, put the body immediately before its terminal CST `;` token when present. Coordinate that insertion with the positional cut and any retarget edits at the original offsets. Keep the terminator and exterior comment in place. Reuse the ordinary existing-body path when a body is already present.
- Preserve comments within a removed named assignment, including trivia between the key, separators and value. Separate CST syntax tokens to cut from comment tokens and their line boundaries to retain. Use the existing full-range helper only where there are no retained tokens in the cut. Carry source-copy metadata for retained or moved literals and comments through body insertion and staging so their original LF/CRLF survives document newline normalization. Apply that same rule in T004.
- Keep the calculation in the same edit group as kind, form and the existing decoration updates. Invoke T001's strict preflight for any new unset on an element, a node or an instance, including a text-only patch in flat mode. A late refusal caused by the unset identifies its text field. For SDK-only instance retarget plus unset, compose this check with the existing final-`instanceOf` verification and preserved identity, and use the final target as the inheritance source. Keep extension cleanup, metadata and read-only guards.

**Gate** Assert source removal and read-back separately for all three receivers, including named and unnamed instances. Cover duplicate named assignments with a winning inline value, title removal ahead of a significant or zero-length summary, existing and newly inserted instance bodies before a terminal semicolon, inner and exterior comments with mixed EOL, normalization, named emptiness versus inheritance, missing own assignments, final-kind and final-target fallback, and a typed late rollback at the unset field. Where instance SDK, raw native and display reads differ, assert each applicable observation against its contract. Typecheck with `npm run lint`.

### T004 — Choose logical positional text in creation and update [TEST]

**Original** `lc4m-15.47` · **Depends on** T003 for positional edit planning.

**Paths** `src/mutator/codegen.ts`, `src/mutator/text-values.ts`, `src/mutator/element-ops.ts`, `src/mutator/mutator.ts`, `src/index.ts`. Extend `tests/mutator/element-ops.test.ts`, `tests/mutator/title-slash.test.ts` and `tests/mutator/empty-summary-on-create.test.ts`.

- Define the logical `textPlacement` contract and validate it at the SDK boundary, including `generateElement`. Share representation checks with the declaration editor so generator and stateful logical creation choose the same slots and fail on the same field. Support replacement or relocation of a winning authored value on update, plus `remove-inline` with its distinct behavior. Keep `description` body-only and reject `textPlacement` at runtime on both deployment update receivers.
- Honor the final contiguous prefix and preserve authored literals or their equivalent meaning on a move. Keep an escaped title's implicit view title and folder. Preserve named duplicates and use T003's internal-comment and source-copy policy for mixed EOL. Validate inline Markdown, gaps, conflicting same-field instructions, the absent authored value, strictly inline empty summary and the opaque fourth string before committing. Use T003's precedence and materialization policy for later slots. Apply T001's strict preflight to updates even when placement is the only requested behavior. Attribute a late placement refusal to `textPlacement.<field>`. Creation retains its destination validation and uses the same field path for text representation and staged placement failures.

**Gate** Public generator and SDK fixtures cover the supported slots on create and update, placement without re-entry, `remove-inline` versus full unset, body duplicates, retained internal comments and mixed EOL, escaped title read-back, and empty summary behavior across plain, tagged and decoded text forms. Prove strict inline, opaque-token and late placement refusals preserve the snapshot and report the field. Omitted or empty placement preserves existing output. A deployment patch with a valid change and unsupported placement fails without publishing. Typecheck with `npm run lint`.

### T005 — Ship the four CLI and batch surfaces with their public documentation [TEST]

**Originals** `lc4m-15.38`, `lc4m-15.39`, `lc4m-15.45`, `lc4m-15.47` · **Depends on** T002, T003 and T004.

**Paths** `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/operation-commands.ts`, `src/cli/encoding.ts`, `docs/guides/model.md`, `docs/guides/deployment-writes.md`, `docs/guides/text-and-metadata.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`, `docs/guides/write-behavior.md`, `CHANGELOG.md`. Extend `tests/cli/cli-operation-commands.test.ts`, `tests/cli/cli-apply-validation.test.ts`, `tests/cli/cli-apply-publication.test.ts` and `tests/types/project-contract.ts`.

- Update `AddElementMutation`, the three update payloads and `MUTATION_FIELDS` together. Extend operation validation for the allowed form, nullable text fields and the per-field placement JSON. Make `requirePatchField` receiver-specific: a node update containing only `declarationForm` is a nonempty patch, while an instance update rejects that field. Keep the four dispatchers intact and forward the fields through the shared SDK. Use existing nullable-text flag encoding, `--declaration-form`, `--kind` where specified and `--text-placement`. For update help, omission preserves the current declaration form. Keep the existing creation help and default. Map typed syntax and reference refusals arising from staged execution as well as upfront validation to the supplied flag or nested placement key. `apply` retains the indexed `mutations[i]` path.
- Document the same four operation pairs, the TypeScript SDK and the public generator in the existing guides. Provide examples of explicit empty, unset, authoring placement and removing only an inline assignment. Update the rejected-write guide for receiver-specific fields and unrelated older diagnostics versus unverifiable affected bindings. Keep the existing in-place and separate-output publication contract. Place the four original issue IDs in the Unreleased changelog. Each implementation commit starts with the full task ID of its implementation task.

**Gate** Check all four standalone and batch operations through the in-process CLI, including a form-only deployment node update on both surfaces. Cover typed negative receiver cases, conflict and nested diagnostics, omitted old options, correct omission help, and unchanged text/JSON success shape. Use a valid early edit followed by a late staged syntax or reference refusal on a later item, checking the indexed input path and unchanged in-place source files and separate destination. Check the matching standalone flag attribution. Reject SDK-only instance retarget on these transports. Typecheck with `npm run lint`.

### T006 — Reconcile scoped coverage documentation

**Originals** `lc4m-15.38`, `lc4m-15.39`, `lc4m-15.45`, `lc4m-15.47` · **Depends on** T005.

**Paths** `docs/likec4-coverage.md` and `README.md` where its documented gaps changed.

- Update the coverage cells and public limitations for the four original tasks. Retain the distinctions for an opaque authored fourth string, deployment kind reassignment, extension-specific writes and relationship text. Validate the completed coverage claims against the delivered public surface and the changelog entries in T005.
- The documentation task's gate is coverage and scope agreement plus `npm run lint`. The final run gate owns the measured acceptance results. T006 requires only the delivered coverage claims, changelog and its own lint result.

**Gate** Coverage claims name the shipped receiver and operation. Project lint passes its grammar and source checks. The four original issue IDs remain traceable through the implementation tasks and Unreleased entries.

## Streams and groups

| Stream | Repository | Group | Tasks in order | Justification |
| --- | --- | --- | --- | --- |
| `likec4-mutator` | repository root | G01 · Authored declaration update contract | T001, T002, T003, T004, T005, T006 | One source-edit transaction and its direct public adapters. All updates share target selection, and combined patches share ranges and effective values. Publish the CLI and document the coverage after the SDK contract is complete. |

## Dependencies and build order

T001 → T002 → T003 → T004. T005 consumes T002, T003 and T004. T006 follows T005. G01 has no external dependency. One executor in `likec4-mutator` owns the group in this order, with one atomic commit per task.

## Delivery and verification

- **First build point** after T001 and T002. Validate the source-identity path and compile the SDK and its fixtures. During the wave, `npm run lint` covers TypeScript, typed fixtures and grammar checks for each task. Run `npm run build` at the completed wave gate.
- **Wave acceptance** after G01. Use the required VM/container and `progon likec4-mutator unit`. For a fix, use the failing or affected test-file filter from the project `## Тестирование` section. Tests run through public SDK/CLI surfaces. Verify exact source bytes where the contract requires it and structured diagnostic type or field where it does not require wording.
- **Final acceptance for SC-006** uses `## Тестирование` in `AGENTS.md` and the final verification gate. The run coordinator owns the measured results. Reuse a qualifying wave unit result when the final stage allows it. Run the changed-code mutation gate through the configured Progon profile. Confirm the expected diff scope, inspect measured counts, semantic gap survivors and other incomplete results, and use the repository's existing mutation disposition process. No integration, e2e, smoke or artifact contract suite is introduced.

## Risks and rollback

- Target resolution can silently select a duplicate if it consumes a collapsed map. T001 checks authored source occurrences before no-op.
- Reordered header tokens can break protected source-location comparison. T002 preserves token provenance and verifies the prospective generation.
- Positional shifts can change effective meaning or activate an opaque value. T003 and T004 compare authored and effective behavior and reject an unrepresentable edit.
- Shared SDK types can expose unsupported deployment fields. T005 verifies receiver-specific types and runtime payloads.
- The changes are additive and have no migration. Revert the contiguous implementation commits as a group if the delivered contract needs rollback.

## Known residuals

None listed in the approved specification. Its `FOR-PLAN backlog` contains no concrete pending item.

## Requirements trace

| Requirement | Tasks and acceptance |
| --- | --- |
| US-1, SC-001 | T001 source and kind identity, staged reference validation and consumer defaults. T005 transports and diagnostics. |
| US-2, SC-002 | T002 CST conversion, byte and comment preservation, stable bindings. T005 transports and diagnostics. |
| US-3, SC-003 | T003 shared unset, duplicate assignments, positional suffix, receiver read-back and mixed SDK updates. T005 transports and rollback. |
| US-4, SC-004 | T003 shared positional cut, T004 explicit placement, generator parity and escaped syntax. T005 transports. |
| ИНВ-1 | T001, T002 and the mixed patch gates in T003. |
| ИНВ-2 | T003, T004, T005 distinguish omitted, unset, empty and replacement and reject conflicts. |
| ИНВ-3 | T001 defines the completeness proof for required source sites in flat and configured scope. T001, T002, T003 and T004 connect all new SDK updates and their typed error fields. T005 checks CLI prepublication rollback and stage-refusal paths. |
| ИНВ-4 | T002, T003, T004 verify source bytes, comments, effective values and surviving slot order. |
| SC-005 | T005 verifies SDK/standalone/JSON operation parity, form-only node updates, flag and indexed paths, and late staged failure. |
| SC-006 | T005 guides and changelog, T006 coverage, and project wave and final verification gates with measured results owned by the final run coordinator. |
