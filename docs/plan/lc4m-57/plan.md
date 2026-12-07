# Implementation plan for authored LikeC4 extensions

2026-12-07 · lc4m-57 · PLAN-READY (лимит владельца) · [Approved specification](spec.md) · [Feasibility](spikes/extend-addressing.md)

## Summary

The authored extension operations share a file-relative address and the existing staged edit transaction. Reads expose the address alongside authored provenance. Each explicit write resolves the current authored body, applies the operation there, and verifies its intended identity and bindings before publication. The mutation descriptor remains the common entry point for standalone CLI and batch.

## Technical context and invariant gate

LikeC4 Mutator 0.18.0 is a single TypeScript repository with Node.js ≥22.22.3 and the LikeC4 packages pinned to 1.60.0. Logical and deployment indexes retain authored extension blocks with their source ranges. The existing declaration, relationship, and deployment resolvers already provide the lexical scope rules. The staged transaction parses edits and supports checks over prospective documents and configured project consumers. See [pinned logical DSL](https://github.com/likec4/likec4/blob/v1.60.0/skills/likec4-dsl/references/model.md) and [deployment bodies](https://likec4.dev/dsl/deployment/model/).

The project, development, and test guidelines apply. Product checks use the current `InvalidWriteError` family and field conventions. The change introduces no service boundary, storage, credentials, environment configuration, logging, metrics, or new dependency. Update the relevant SDK, CLI and batch guides and the assigned rows of `docs/likec4-coverage.md` in each public operation’s commit. Preserve the grammar hashes, and rate the Add, Update and Remove columns according to the supported scope. Put the source task IDs in the corresponding Unreleased changelog entries and prefix each implementation commit with its Skein subtask ID.

## Implementation decisions

| Decision | Mechanism and reason |
| --- | --- |
| Number authored blocks within a file and identity | Reuse each index’s per-identity sequence and its source order. Share the enumeration between provenance and write selection. Keep existing merge ordering and the existing `removeDeploymentExtend` entry point. |
| Separate occurrence selection from insertion | Resolve file, position and owner as operation inputs, then carry the concrete body and block location into editing and staged verification. The deployment removal selector supplies the file/ordinal pattern. It does not establish editability, unique ownership or complete candidate sets for the new writes. |
| Prove contribution sets | Use one LikeC4-compatible identity and track both block-to-relationship and relationship-to-block matches. Prove membership and completeness independently. T005 defines the fingerprint inputs and how to locate evidence that makes either query indeterminate. |
| Verify physical declaration bindings | T002 pairs copied and deliberately rewritten source sites through edits and compares full declaration bindings. A move supplies the expected ID substitutions and carries declaration token locations. |
| Keep one public routing schema | Extend the existing operation descriptor, decoder and dispatcher. T001 owns diagnostic rendering. T004 supplies common nested file normalization. Keep batch validation and output sequencing in the existing CLI. |

Two additions justify shared logic. A write-facing matching result preserves uncertainty and its source locations because the effective read index drops unresolved entries. A staged physical-binding check extends the existing transaction because FQN/ID comparison alone accepts a rebinding between equal-named physical declarations. Both remain local to the existing indexes, resolvers and transaction.

## Setup

Run one full baseline with `progon likec4-mutator unit` before product edits. Record the baseline HEAD, run ID, counts and any pre-existing failures. Reuse it for the wave comparison. `npm run lint` includes source and public type checks, and `npm run build` verifies package output. The existing unit and mutation profiles supply the runtime checks.

## Foundational work

<a id="T001"></a>

### T001 · Address an editable authored body

Paths: `src/query/types.ts`, `src/query/workspace-index.ts`, `src/query/deployment-index.ts`, `src/mutator/extend-ops.ts`, `src/mutator/deployment-ops.ts`, `src/mutator/body-layout.ts`, `src/mutator/write-checks.ts`, `src/cli/encoding.ts`.

Provide the common write address and read address types, file-local numbering over an identified candidate sequence, and selection over a supplied proven candidate set. A named read address always includes its ordinal. By syntax family, use each index’s authored nodes and their CST locations. Require an unambiguous local declaration for logical placement or a unique deployment node for deployment placement. Validate the selected file independently of the owner’s file permissions. Return the actual editable block and insertion body, with the field prefix appropriate to the caller. Use the existing body layout and source-boundary helpers. Use loaded source keys.

Fix validation order here for callers. Check request shape first, including nested `position.line` and `position.column` when the selected file is also damaged. Then reject a damaged selected file on `file` or `extend.file`. With a valid file, the established relationship selector retains `position` for stale coordinates before the occurrence is selected. Count only proven same-identity blocks. A missing block, an indeterminate set and ambiguous or out-of-bounds ordinals carry their respective reasons and related source locations when available.

Own the transport of authored diagnostics. Preserve the field and structured locations in SDK errors, including `related` and dependency locations from `references` when present. Extend the shared `writeErrorDetail` formatting in `src/cli/encoding.ts` for the selected extension operations, including opt-in placement on existing commands. It currently appends structured locations only for icon removal. The standalone `asFlagError` and batch `mutationFieldPath` paths retain their field prefixes and render the available authored file, line and column. Preserve ordinary operation diagnostics and avoid duplicate coordinates already included in the detail.

Gate: the foundation builds and supplies a generation-local selection seam for all three families, a common validation order and field-preserving diagnostic rendering for both CLI paths. A caller supplies relationship candidate proof separately from the ordinal mechanism.

<a id="T002"></a>

### T002 · Verify staged source identity and bindings

Paths: `src/mutator/mutator.ts`, `src/mutator/rename-ops.ts`, `src/query/reference-snapshot.ts`, `src/query/reference-catalogue.ts`.

Use `applyEditGroups` for syntax validation, staged verification and publication. In the opt-in extension paths, build source-copy maps for changed files in flat and configured workspaces. Pair copied, shifted or moved sites by their carried locations. For a deliberately rewritten reference, carry its recorded old and staged source sites from the composed rewrite plan, including rewrites outside the moved text. Use that mapping even when changed spelling prevents copying the full source range. Require each protected source site to have a unique counterpart and compare its expected target key under the intended substitution.

Compare each component of the catalogue’s `physicalBinding` against the carried declaration-token and import locations for ordinary, moved and rewritten sites. Include intermediate deployment path components, the instance declaration and any logical descendant. `changedRequiredReference` can pair unchanged references with constant target keys. `rewriteReferences` supplies the expected substitution, intentional rewrite sites and moved-declaration mapping for the selected move path. Its current exact comparison only covers certain moved-text sites in configured workspaces. Reuse prospective consumer indexes with bound imports, preserve the scope of existing entry points and let callers verify new constructs, owning declarations and endpoints in the concrete body before publishing. Apply the existing affected/unrecovered-name policies where INV-5 requires them.

Gate: pairing proves source and full physical target identity before publication for ordinary, shifted, moved and intentionally rewritten sites in flat and configured workspaces, including references with changed spelling and equal textual keys bound to different declarations.

## Scenario work

Each task includes its selected SDK surface, dispatch through `src/mutations-file.ts` and `src/operations/run-operation.ts` when it introduces a write, and corresponding guide and coverage updates. Use `MUTATION_FIELDS` so CLI flags derive from the same inputs. T004 supplies normalization of `extend.file` in `src/cli/encoding.ts`, which later placement tasks reuse. Keep the ordinary relationship `position.file` independently normalized, and preserve the existing field translation for SDK `name` and batch `id`. Reuse the T001 validation order and diagnostic rendering. Where `extend` is present, share its shape, required-owner and conflicting-option rules across the SDK and common decoder. With `extend` omitted, keep the previous validation, dispatch, results and errors. Stage 4 supplies the contract test matrix.

<a id="T003"></a>

### T003 · Publish authored addresses

Paths: `src/query/query.ts`, `src/query/deployment-query.ts`, `src/index.ts`, `docs/guides/model.md`, `docs/guides/deployment.md`.

Add `extendedBy.address` for named occurrences of all three families. Use T001’s numbering, retain existing file and source ranges, authored decorations, direction, and effective reads. Inspect CLI JSON read routing so the new property remains present through serialization. Document loaded source keys and rereading after writes that shift ordinals.

Gate: each named read exposes its file and ordinal among that identity’s occurrences. Interleaved identities and other files do not change the ordinal. Anonymous reads retain provenance with the address absent.

<a id="T004"></a>

### T004 · Add and move logical children into a selected body

Paths: `src/mutator/mutator.ts`, `src/mutator/element-ops.ts`, `src/mutator/rename-ops.ts`, `src/cli/encoding.ts`, `docs/guides/model.md`, `docs/guides/write-behavior.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`. Source lc4m-15.41. Coverage rows: `Element` (Add), `Element` › rename, move, change `kind` (Update), `ExtendElementOrRelation` › `ExtendElement` (Update), and outside-grammar **Rename and move** (Status).

Route `addElement` and `moveElement` to the concrete T001 body when `extend` is supplied. Require `parent` and reject a simultaneous top-level `file` under the shared placement rules. Keep the ordinary direct-parent and model-level file paths when `extend` is absent. Keep declaration generation and the move pipeline for source ownership, adjacent comments, nested text, cross-file relative asset restrictions, substitution and reference rewrites. Check duplicate FQNs across direct and extended bodies. For a move, identify the unique source declaration by its authored site. Distinguish the selected current body from another body in the same file, and validate the source site and destination before returning an empty change list. Invoke the existing hierarchy guard over relationships and recovered dynamic steps. Supply T002 with paired rewrite sites, composed source locations, declaration-token mappings and expected substitutions, including when a reference in another file needs new text or a deployment reference traverses an instance. Verify the moved declaration lies inside the exact staged destination body.

Gate: same-file, same-FQN and cross-file writes target the chosen body. Flat and configured moves preserve the physical binding of rewritten external references and paths through deployments. SDK, CLI and batch reject a missing parent or a conflicting `file`, and retain prior success and refusal behavior when `extend` is omitted. Ambiguity, read-only required files, collisions, unprovable bindings and newly prohibited hierarchy all reject atomically.

<a id="T005"></a>

### T005 · Add an implicit-source relationship and prove extension matching

Paths: `src/mutator/mutator.ts`, `src/mutator/relationship-ops.ts`, `src/query/workspace-index.ts`, `src/query/relation-extends.ts`, `src/query/unmodelled.ts`, `docs/guides/model.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`. Source lc4m-15.42. Coverage rows: `Relation`, its nested-in-element-or-extend and without-source subrows (Add), and outside-grammar **Rename and move** (Status). Limit changes to the relevant authored placement contract.

Select the source owner by exact local FQN. With `extend`, accept omitted `placement` or explicit `nested`, and reject `top` or a simultaneous top-level `file`. Decode the target using the import-aware reference input check in this mode, including canonical `@project.fqn`. Keep ordinary form validation and placement defaults when `extend` is omitted. Use `DocumentReferenceResolver` from the concrete `ExtendElement` frame for target text and imported identity, with visibility from the selected extension file. Preserve connector, title, kind, hierarchy and style checks. Generate the usual implicit-source form and verify the resulting source owner and target binding in the staged body.

Supply the matching proof for both queries. From a relationship, enumerate all extension blocks that contribute to it. From an extension block, enumerate all authored relationships receiving its contribution, including implicit-source relationships in declaration and extension bodies. Prove the inputs to the canonical fingerprint: endpoint resolution and identity in lexical scope, direction, resolved kind and normalized title. For authored relationships use the effective identity, including the winning kind and its default title where applicable. Extension headers use the written title. For an implicit source prove the physical owner of the enclosing authored body, including the target of an element `extend`. Reuse the current and staged `WorkspaceIndex` instances with the relevant project’s imports already bound. Keep each physical member and its source position. Use recovered endpoints and bounded CST/token evidence to exclude candidates by known fields or locate possibly relevant incomplete candidates. A relevant unresolved binding or an unrecovered span that could hide a candidate or change an input to its fingerprint makes the query indeterminate even with known matches. Cover damaged kind declarations that might change the effective default title, damaged or ambiguous lexical bindings, and an implicit owner that cannot be proved despite a fully recovered relationship. Unrelated diagnostics can remain when completeness is proven. The token/CST coverage approach in `unmodelled.ts` supplies recovery evidence. Its existing name inventory lacks the connector, role and scope information to prove these sets on its own.

For insertion, prove the complete set of existing blocks that would apply to the staged relationship. A proven empty set permits insertion without consent. A proven nonempty set requires consent and supplies the matching block locations. An indeterminate set rejects on `source` even with consent. Carry the distinct reasons and available source locations through T001’s structured diagnostic path.

Gate: authored identity, lexical or imported target, and contribution consent all round-trip. Both query directions distinguish completeness from a partial inventory even with fully recovered headers, including material kind/default-title or implicit-owner uncertainty and unrelated diagnostics. No edits are published on an indeterminate insertion. Exercise the actual CLI and batch decoders for a visible `@project.fqn`, omitted or explicit `nested`, conflicting `top` or `file`, and the ordinary route when `extend` is omitted.

<a id="T006"></a>

### T006 · Patch and remove exact logical extensions

Paths: `src/mutator/mutator.ts`, `src/mutator/extend-ops.ts`, `src/mutator/metadata-ops.ts`, `src/mutator/relationship-selector.ts`, `src/mutator/cascade-ops.ts`, `docs/guides/model.md`, `docs/guides/write-behavior.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`. Source lc4m-15.43. Coverage rows: `ExtendElementOrRelation` and its `ExtendElement` and `ExtendRelation` subrows (Update, Remove).

Add `updateElementExtend`, `removeElementExtend`, `updateRelationshipExtend` and `removeRelationshipExtend`. Build a reusable local decoration editor over existing tag and link replacement, `BodyInsertions` and metadata patch edit helpers. Own the shared runtime patch validation for all three families. Reuse tag, link and metadata value checks in patch mode, with precise fields including `tags[i]`, `links[i].url` and `metadata.<key>`. The create path requires a nonempty contribution and its metadata excludes null values. Keep those guards on creation. Reject unknown patch fields on the supplied field, including direct SDK runtime objects. Reject a patch with no supplied contribution fields on `tags`. Empty lists clear `tags` and `links`. A null metadata value removes that key from all bodies in the block, and an upsert uses the first body and clears later repeats of the key. Retain an empty first metadata body when removing it would expose unpatched attributes in a later body. An empty metadata map alone is a no-op after selection and, for a relationship, the shared consent check. Keep omitted properties, comments, encoding and owned content according to INV-3 and INV-6.

Combine the ordinary relationship selector with T005’s relationship-to-block proof restricted to authored block sites in the selected file. Fingerprint dependencies retain their whole-project scope, including configured imports. An indeterminate list rejects on `source`, with a different reason from a proven absence of matching blocks. After selecting the block, use T005’s block-to-relationship proof for all authored recipients in the selected project. Report missing consent with matching relationship locations through T001. A partial inventory cannot establish either the ordinal or the complete recipient count. Consent cannot authorize an indeterminate write.

Remove the one block and its owned range. Use the catalogue, affected-name policy and T002 to detect surviving dependents and rebinding. Independently of endpoint reference checks, use the block-to-relationship proof before and after staging the removal for each surviving block that could be affected. Pair the surviving block’s physical site through the edit and use T005’s full fingerprint and completeness checks with the corresponding current and staged project indexes. Reject a proven nonempty match set becoming empty, and reject an indeterminate result in either generation for an affected block. Preserve a block with a proven remaining match. A block already proven unmatched before and after can remain when the other reference checks pass. Review affected consumers under INV-5. Use existing cut-range conventions and keep the cut limited to the selected authored range.

Gate: selected authored content alone changes. Caller-provided empty lists clear local properties. A metadata null clears repeated keys and leaves the first body empty where necessary, preserving later unpatched authored keys and their effective invisibility. Missing fields, unknown fields and indexed invalid values reject on the owning field. An empty map with consent is a valid no-op, and a shared block still requires consent without edits. Dependencies, lost last matches, indeterminate affected transitions and rebinding reject with original sources intact. On SDK and both CLI routes, inspect the field and available authored locations for an ambiguous ordinal, a shared recipient and a blocking dependency, and distinguish a proven absence from an indeterminate set on `source`.

<a id="T007"></a>

### T007 · Patch a deployment extension contribution

Paths: `src/mutator/mutator.ts`, `src/mutator/deployment-ops.ts`, `src/index.ts`, `docs/guides/deployment-writes.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`. Source lc4m-15.46. Coverage row: `ExtendDeployment` (Update). T008 owns the placement notes for that row.

Add `updateDeploymentExtend` with the node/file/occurrence selector. Apply T006’s shared validation and local editor to the exact block selected under T001. Report actual changed files.

Gate: empty tags and links and null metadata keys clear the selected contribution under T006’s rules, including repeated metadata bodies and the preserved empty first body. Invalid patch shape and values follow T006’s fields, and the direct, kind and sibling contributions remain intact, including when the editable extension has a read-only owner declaration.

<a id="T008"></a>

### T008 · Place nodes, instances and relationships in deployment extensions

Paths: `src/mutator/mutator.ts`, `src/mutator/deployment-ops.ts`, `src/query/deployment-resolver.ts`, `src/query/reference-catalogue.ts`, `docs/guides/deployment-writes.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`. Source lc4m-15.48. Coverage rows: `DeploymentNode`, `DeployedInstance`, `ExtendDeployment` and `DeploymentRelation` (Add). The deployment relationship `extend` subrow still describes the grammar of extending an edge itself.

With `extend`, require a parent for a node and reject root node creation. Use the requested node for an instance and require `extend.node` for a relationship. Reject simultaneous top-level `file`. With `extend` absent, retain existing file rules and declaration/top-level placements. Append via T001 using the existing generators. Retain one namespace for node and instance IDs under the owner. Resolve `instanceOf` from the selected file and derive an unnamed instance’s ID from its rendered reference. Resolve both explicit relationship endpoints from `ExtendDeploymentBody` using `endpointText` and the deployment resolver. Passing the header misses lookup within that body. Check each stepped-into logical element in the context of its selected instance, and apply the existing deployment ID hierarchy prohibition. Verify staged placement, node/instance identity and full endpoint bindings via T002.

Gate: each construct kind round-trips in the selected body. SDK, CLI and batch reject a conflicting `file`, a selected root node and missing required owners, including `extend.node`. Ordinary node and relationship `file` choices and instance placement retain their previous behavior. Duplicate IDs, name capture, invisible or ambiguous endpoints and invalid hierarchy reject without changing the sources.

## Streams and groups

| Stream | Repository | Group | Execution order | Rationale |
| --- | --- | --- | --- | --- |
| Mutator | LikeC4 Mutator | G0 | T001, T002, T003, T004, T005, T006, T007, T008 | One authored-write mechanism with a common occurrence and staged verification foundation. The wave reviews and tests the foundation through its public callers. |

One executor uses the same checkout throughout. T001 and T002 supply the foundation at the front of G0 and have no external dependencies. A prerequisite is an internal edge from the dependent task to the task it needs:

| Task | Prerequisites |
| --- | --- |
| T001 | None |
| T002 | None |
| T003 | T001 |
| T004 | T001, T002 |
| T005 | T001, T002, T004 |
| T006 | T001, T002, T005 |
| T007 | T001, T006 |
| T008 | T001, T002, T004 |

T004 supplies nested file routing to T005 and T008. T005 supplies matching to T006. T006 supplies local patches to T007. Stage 5 adds the test carriers and their internal prerequisites from the approved matrix. Work follows the serial order above. The first executable wave includes the foundations and consumers together.

## Verification and rollback

- Confirm the baseline before the first product edit. Compile and run static checks on each implementation task, then run the wave unit suite and compare its results with baseline.
- Exercise read-to-write round-trips, full physical bindings for rewritten sites in both workspace modes, T005’s fingerprint proof and T006’s surviving match transitions. Include deployment body versus header shadowing.
- Check actual SDK, standalone CLI and batch routes for opt-in placement and local patching. Preserve ordinary add/move, effective updates, `add*Extend` and `removeDeploymentExtend` behavior. Verify `extend.file` and `position.file` normalization independently. Exercise T001’s field precedence and compare fields and actionable source locations across the three surfaces. A rejected later batch operation after an earlier ordinal shift leaves the original disk output untouched.
- Run final unit checks and then the mutation command from the project testing section. Review measured mutants and surviving cases.
- Reverting the implementation restores the previous API. Valid edited DSL stays readable by 0.18.0. CLI publishes files individually after successful in-memory batch preflight. Document that boundary in the output and write behavior guides.

## Specification traceability

| Requirement | Owning work |
| --- | --- |
| US-1, SC-001 | T001, T003, T006 |
| US-2, SC-002 | T001, T002, T004 |
| US-3, SC-003 | T001, T002, T005 |
| US-4, SC-004 | T001, T002, T005, T006 |
| US-5 | T001, T006, T007 |
| US-6 | T001, T002, T008 |
| SC-005 | T002, T007, T008 |
| SC-006 | T001, T003, T004, T005, T006, T007, T008 |
| INV-1 | T001, T003, T005, T006 |
| INV-2 | T001, T004, T005, T006, T007, T008 |
| INV-3 | T006, T007 |
| INV-4 | T005, T006 |
| INV-5 | T002, T004, T005, T006, T008 |
| INV-6 | T001, T004, T005, T006, T007, T008 |
| FOR-PLAN | Last-match and indeterminate transitions T006. Deployment body scope T008. Nested paths and batch ordering T004 and verification. Physical identity T002, T004, T005 and T008. Position precedence T001 and T006. Candidate uncertainty reason T005 and T006. |

## Known residuals

- ОСТ-план-1 · MAJOR · лимит владельца · этап 3, круг 1 · T002/T004. Recheck full physical binding for intentionally rewritten and carried sites in flat and configured moves, including a moved target referenced from another file and through a deployment instance. → носитель: критика тест-плана
- ОСТ-план-2 · MAJOR · лимит владельца · этап 3, круг 1 · T005/T006. Recheck whether fixtures distinguish unknown and complete match sets in both directions when recovered headers depend on a kind default title, lexical binding or an implicit owner. Include affected survivors before and after exact removal. → носитель: критика тест-плана
- ОСТ-план-3 · MAJOR · лимит владельца · этап 3, круг 1 · T004/T005/T008. Recheck selected placement, decoded canonical imports, conflicts and missing owners across the public routes. Exercise ordinary entry points without the option for compatibility. → носитель: критика тест-плана
- ОСТ-план-4 · MAJOR · лимит владельца · этап 3, круг 1 · T006/T007. Recheck empty-list and null-key clearing, a retained empty first metadata body, patch shape and validation fields, and consent for an empty relationship patch map. → носитель: критика тест-плана
- ОСТ-план-5 · MAJOR · лимит владельца · этап 3, круг 1 · T001/T005/T006. Recheck actionable locations and distinct reasons across the SDK, standalone CLI and batch, including selector/file precedence and a late batch failure after an ordinal changes. → носитель: критика тест-плана
