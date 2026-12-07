# Implementation plan for authored LikeC4 extensions

2026-12-07 · lc4m-57 · Draft for critique · [Approved specification](spec.md) · [Feasibility](spikes/extend-addressing.md)

## Summary

The authored extension operations share a file-relative address and the existing staged edit transaction. Reads expose the address alongside authored provenance. Each explicit write resolves the current authored body, applies the operation there, and verifies its intended identity and bindings before publication. The mutation descriptor remains the common entry point for standalone CLI and batch.

## Technical context and invariant gate

LikeC4 Mutator 0.18.0 is a single TypeScript repository with Node.js ≥22.22.3 and the LikeC4 packages pinned to 1.60.0. Logical and deployment indexes retain authored extension blocks with their source ranges. The existing declaration, relationship, and deployment resolvers already provide the lexical scope rules. The staged transaction parses edits and supports checks over prospective documents and configured project consumers. See [pinned logical DSL](https://github.com/likec4/likec4/blob/v1.60.0/skills/likec4-dsl/references/model.md) and [deployment bodies](https://likec4.dev/dsl/deployment/model/).

The project, development, and test guidelines apply. Product checks use the current `InvalidWriteError` family and field conventions. The change introduces no service boundary, storage, credentials, environment configuration, logging, metrics, or new dependency. Update the relevant SDK, CLI and batch documentation in each public operation’s commit. Put the source task IDs in the corresponding Unreleased changelog entries and prefix each implementation commit with its Skein subtask ID.

## Implementation decisions

| Decision | Mechanism and reason |
| --- | --- |
| Number authored blocks within a file and identity | Reuse each index’s per-identity sequence and its source order. Share the enumeration between provenance and write selection. Keep existing merge ordering and the existing `removeDeploymentExtend` entry point. |
| Separate occurrence selection from insertion | Resolve file, position and owner as operation inputs, then carry the concrete body and block location into editing and staged verification. The deployment removal selector supplies the file/ordinal pattern. It does not establish editability, unique ownership or complete candidate sets for the new writes. |
| Prove contribution sets | Use one LikeC4-compatible identity and track both block-to-relationship and relationship-to-block matches. Prove membership and completeness independently, retaining source locations for candidates that cannot be excluded because a relevant endpoint, header or source span is unresolved. |
| Verify physical declaration bindings | Pair source sites through edits and compare full declaration bindings. A move carries source locations and expected ID substitutions. A deployment endpoint can carry both an instance declaration and a logical descendant. |
| Keep one public routing schema | Extend the existing operation descriptor, decoder and dispatcher. Normalize nested file selectors through the standalone and batch normalization path. Keep batch validation and output sequencing in the existing CLI. |

Two additions justify shared logic. A write-facing matching result preserves uncertainty and its source locations because the effective read index drops unresolved entries. A staged physical-binding check extends the existing transaction because FQN/ID comparison alone accepts a rebinding between equal-named physical declarations. Both remain local to the existing indexes, resolvers and transaction.

## Setup

Run one full baseline with `progon likec4-mutator unit` before product edits. Record the baseline HEAD, run ID, counts and any pre-existing failures. Reuse it for the wave comparison. `npm run lint` includes source and public type checks, and `npm run build` verifies package output. The existing unit and mutation profiles supply the runtime checks.

## Foundational work

<a id="T001"></a>

### T001 · Address an editable authored body

Paths: `src/query/types.ts`, `src/query/workspace-index.ts`, `src/query/deployment-index.ts`, `src/mutator/extend-ops.ts`, `src/mutator/deployment-ops.ts`, `src/mutator/body-layout.ts`, `src/mutator/write-checks.ts`.

Provide the common write address and read address types, file-local numbering over an identified candidate sequence, and selection over a supplied proven candidate set. A named read address always includes its ordinal. By syntax family, use each index’s authored nodes and their CST locations. Require an unambiguous local declaration for logical placement or a unique deployment node for deployment placement. Validate the selected file independently of the owner’s file permissions. Return the actual editable block and insertion body, with the field prefix appropriate to the caller. Use the existing body layout and source-boundary helpers. Use loaded source keys.

Fix validation order here for callers. Check request shape first, including nested `position.line` and `position.column`. Then reject a damaged selected file using its file field. When the file is valid, the established relationship selector retains `position` for stale coordinates. Count only proven same-identity blocks. A missing block, an indeterminate set and ambiguous or out-of-bounds ordinals carry their respective reasons and related source locations when available.

Gate: the foundation builds and supplies a generation-local selection seam for all three families. A caller can supply relationship candidate proof separately from the ordinal mechanism.

<a id="T002"></a>

### T002 · Verify staged source identity and bindings

Paths: `src/mutator/mutator.ts`, `src/mutator/rename-ops.ts`, `src/query/reference-snapshot.ts`, `src/query/reference-catalogue.ts`.

Use `applyEditGroups` for syntax validation, source-copy mapping, staged verification and publication. Reuse the existing carried-source and moved-declaration mappings. Supply an opt-in check for selected extension operations that pairs surviving reference sites with their carried ranges and compares the catalogue’s physical declaration and import locations. Reuse the configured workspace’s prospective consumer indexes. For moved declarations, compare the expected substituted identity and the mapped physical declaration. For a new construct, let the caller verify the construct inside the selected body and prove its owning declaration and any newly written references. Apply existing affected/unrecovered-name policies where called for by INV-5.

`changedRequiredReference` compares exact locations for stable declarations. Moves also require the rewrite pipeline’s expected substitution and moved-location mapping. Verify flat and configured workspaces. Preserve the existing opt-in boundaries.

Gate: the foundation builds and can verify ordinary and moved sites before publication, with distinct declaration identities for equal textual keys.

## Scenario work

Each task includes its selected SDK surface, dispatch through `src/mutations-file.ts` and `src/operations/run-operation.ts` when it introduces a write, and corresponding guide updates. Use `MUTATION_FIELDS` so CLI flags derive from the same inputs. T004 supplies normalization of `extend.file` in `src/cli/encoding.ts`, which later placement tasks reuse. Keep the ordinary relationship `position.file` independently normalized, and preserve the existing field translation for SDK `name` and batch `id`. Stage 4 supplies the contract test matrix.

<a id="T003"></a>

### T003 · Publish authored addresses

Paths: `src/query/query.ts`, `src/query/deployment-query.ts`, `src/index.ts`, `docs/guides/model.md`, `docs/guides/deployment.md`.

Add `extendedBy.address` for named occurrences of all three families. Use T001’s numbering, retain existing file and source ranges, authored decorations, direction, and effective reads. Inspect CLI JSON read routing so the new property remains present through serialization. Document loaded source keys and rereading after writes that shift ordinals.

Gate: each named read exposes its file and ordinal among that identity’s occurrences. Interleaved identities and other files do not change the ordinal. Anonymous reads retain provenance with the address absent.

<a id="T004"></a>

### T004 · Add and move logical children into a selected body

Paths: `src/mutator/mutator.ts`, `src/mutator/element-ops.ts`, `src/mutator/rename-ops.ts`, `src/cli/encoding.ts`, `docs/guides/model.md`, `docs/guides/write-behavior.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`. Source lc4m-15.41.

Route selected `addElement` and `moveElement` destinations to the concrete T001 body. Keep declaration generation and the move pipeline for source ownership, adjacent comments, nested text, cross-file relative asset restrictions, substitution and reference rewrites. Check duplicate FQNs across direct and extended bodies. For a move, identify the unique source declaration by its authored site. Distinguish the selected current body from another body in the same file, and validate the source site and destination before returning an empty change list. Invoke the existing hierarchy guard over relationships and recovered dynamic steps. Use T002 for staged binding and destination ownership checks.

Gate: same-file, same-FQN and cross-file writes target the chosen body. Ambiguity, read-only required files, collisions, unprovable bindings and newly prohibited hierarchy all reject atomically.

<a id="T005"></a>

### T005 · Add an implicit-source relationship and prove extension matching

Paths: `src/mutator/mutator.ts`, `src/mutator/relationship-ops.ts`, `src/query/workspace-index.ts`, `src/query/relation-extends.ts`, `src/query/unmodelled.ts`, `docs/guides/model.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`. Source lc4m-15.42.

Select the source owner by exact local FQN. Use `DocumentReferenceResolver` from the concrete `ExtendElement` frame for target text and exact imported identity. Preserve connector, title, kind, hierarchy and style checks. Generate the usual implicit-source form and verify the resulting source owner and target binding in the staged body.

Supply the matching proof for both queries. From a relationship, enumerate all extension blocks that contribute to it. From an extension block, enumerate all authored relationships receiving its contribution, including implicit-source relationships in declaration and extension bodies. Use the existing effective identity for relationships and the written title for extension headers. Keep each physical member and its source position. Use recovered endpoints and bounded CST/token evidence to exclude candidates by known fields or locate possibly relevant incomplete candidates. An unrecovered span that could hide a relevant relationship or block makes the corresponding query indeterminate, even if the inventory already yielded known matches. Unrelated diagnostics can remain when completeness is proven. The token/CST coverage approach in `unmodelled.ts` supplies recovery evidence. Its existing name inventory lacks the connector, role and scope information to prove these sets on its own.

For insertion, prove the complete set of existing blocks that would apply to the staged relationship. A proven empty set permits insertion without consent. A proven nonempty set requires consent and supplies the matching block locations. An indeterminate set rejects on `source` even with consent. Carry the distinct reasons and available source locations through the existing structured diagnostic path.

Gate: authored identity, lexical or imported target, and contribution consent all round-trip. Both query directions distinguish a complete set from partial inventory, with no edits published on an indeterminate insertion.

<a id="T006"></a>

### T006 · Patch and remove exact logical extensions

Paths: `src/mutator/mutator.ts`, `src/mutator/extend-ops.ts`, `src/mutator/metadata-ops.ts`, `src/mutator/relationship-selector.ts`, `src/mutator/cascade-ops.ts`, `docs/guides/model.md`, `docs/guides/write-behavior.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`. Source lc4m-15.43.

Add `updateElementExtend`, `removeElementExtend`, `updateRelationshipExtend` and `removeRelationshipExtend`. Build a reusable local decoration editor over existing tag and link replacement, `BodyInsertions` and metadata patch edit helpers. Preserve the first metadata body when exposing another would change effective values. Keep omitted properties, comments, encoding and owned content according to INV-3 and INV-6. Empty or unchanged patches still pass selection and consent validation.

Combine the ordinary relationship selector with T005’s relationship-to-block proof restricted to the selected file. An indeterminate list rejects on `source`, with a different reason from a proven absence of matching blocks. After selecting the block, use T005’s block-to-relationship proof for all authored recipients in the selected project. Report missing consent with matching relationship locations. A partial inventory cannot establish either the ordinal or the complete recipient count. Consent cannot authorize an indeterminate write.

Remove the one block and its owned range. Use the catalogue, affected-name policy and T002 to detect surviving dependents and rebinding. Independently of endpoint reference checks, use the block-to-relationship proof before and after staging the removal for each surviving block that could be affected. Pair the surviving block’s physical site through the edit. Reject a proven nonempty match set becoming empty, and reject an indeterminate result in either generation for an affected block. Preserve a block with a proven remaining match. A block already proven unmatched before and after can remain when the other reference checks pass. Review affected consumers under INV-5. Use existing cut-range conventions and keep the cut limited to the selected authored range.

Gate: selected authored content alone changes. Shared edits require a proven complete recipient set and consent when required. Dependencies, lost last matches, indeterminate affected transitions and rebinding reject with original sources intact.

<a id="T007"></a>

### T007 · Patch a deployment extension contribution

Paths: `src/mutator/mutator.ts`, `src/mutator/deployment-ops.ts`, `src/index.ts`, `docs/guides/deployment-writes.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`. Source lc4m-15.46.

Add `updateDeploymentExtend` with the node/file/occurrence selector. Apply T006’s local editor to the exact block selected under T001. Use existing contribution value validation and report actual changed files.

Gate: replacing and clearing decorations affects the selected contribution and preserves the direct, kind and sibling contributions, including when the editable extension has a read-only owner declaration.

<a id="T008"></a>

### T008 · Place nodes, instances and relationships in deployment extensions

Paths: `src/mutator/mutator.ts`, `src/mutator/deployment-ops.ts`, `src/query/deployment-resolver.ts`, `src/query/reference-catalogue.ts`, `docs/guides/deployment-writes.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`. Source lc4m-15.48.

Select the body by parent/node ID, or by `extend.node` for a relationship. Append via T001 using the existing generators. Retain one namespace for node and instance IDs under the owner. Resolve `instanceOf` from the selected file and derive an unnamed instance’s ID from its rendered reference. Resolve both explicit relationship endpoints from `ExtendDeploymentBody` using `endpointText` and the deployment resolver. Passing the header misses lookup within that body. Check each stepped-into logical element in the context of its selected instance, and apply the existing deployment ID hierarchy prohibition. Verify staged placement, node/instance identity and full endpoint bindings via T002.

Gate: each construct kind round-trips in the selected body. Duplicate IDs, name capture, invisible or ambiguous endpoints and invalid hierarchy all reject without changing the sources.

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
- Exercise read-to-write round-trips and relationship matching with authored counterexamples. Use flat and configured workspaces for physical binding cases, and cover deployment body versus header shadowing.
- Check the real SDK, standalone CLI and batch routes. Exercise nested file normalization, a live ordinal shifted by an earlier batch operation, and a later rejection that leaves original output untouched.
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
