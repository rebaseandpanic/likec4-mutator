# Select and edit authored LikeC4 extensions

READY-FOR-PLANNING · 2026-12-07 · lc4m-57 · LikeC4 Mutator 0.18.0 · LikeC4 DSL 1.60.0

## Problem and scope

The library reads individual `extend` contributions and the declarations inside them. Most writes target a direct declaration, merge into the first suitable extension, or update the combined values across every contribution. This change gives SDK, CLI and batch users control of one authored block in the selected project.

| Task | Operation | Scope |
| --- | --- | --- |
| lc4m-15.41 | Add or move a logical child | An element `extend` of the requested parent |
| lc4m-15.42 | Add a logical relationship | An element `extend` whose owner is the implicit source |
| lc4m-15.43 | Update or remove one logical extension | One element block or one matching relationship block |
| lc4m-15.46 | Update a deployment extension | One `extend` of the requested deployment node |
| lc4m-15.48 | Add a deployment node, instance or relationship | One `extend` of a deployment node |

Existing callers retain direct declaration placement, effective-value updates, creation/merge policies for `add*Extend`, and existing removal policies, including `removeDeploymentExtend`. This scope covers editing the contribution properties and removing the selected logical block. Changing extension headers, creating missing blocks during selection, adding to a relationship extension body, changing deployment removal, deployment moves and general top-level block addressing are separate work.

## Scenarios and acceptance

### US-1 · Find an authored occurrence

Given named sources with unrelated and repeated extension blocks, the existing element, relationship and deployment node reads report each block's address in `extendedBy` alongside its source range and authored decorations. Feeding that address and the owner or relationship identity into a write selects the corresponding block. A numbered address denotes the current source snapshot of the loaded workspace. Re-read after additions or removals that shift ordinals. Anonymous reads retain their existing provenance without a write address.

### US-2 · Add or move a logical child (lc4m-15.41)

Given a uniquely declared parent and an editable selected element `extend`, adding a child declares its FQN under that parent inside the selected block. It rejects an existing FQN across direct and extended bodies or a change to a previous binding under INV-5. Moving a child requires one authored source declaration across those bodies. It transports the declaration, subtree and comments under existing ownership rules and preserves authored reference bindings under the normal FQN substitution. A move from the direct body or another occurrence under the same owner can keep its FQN, even in the same file. Selection of the child's current authored body returns the same FQN and an empty changed-file list after ownership, editability and source-site validation. The destination owner cannot be the moved child or any of its descendants.

Moving into an extension preserves the established hierarchy checks. Reject on `parent` if the new hierarchy would turn an existing relationship or dynamic step into a newly prohibited relationship between an element and an ancestor. Preserving both endpoint bindings alone is insufficient for this check.

### US-3 · Write an implicit-source logical relationship (lc4m-15.42)

Given an editable selected element `extend` of the specified owner FQN, adding a relationship writes the implicit-source form at that block. Ordinary target text, including dotted text, follows LikeC4's lexical scope at the insertion site. An `@project.fqn` input identifies the exact imported declaration, which must be visible from the selected file. A shadowing local declaration can win lexical resolution of ordinary input. If the selected identity is ambiguous, invisible or cannot be written with the same physical binding, refuse on `target`. The existing rules for hierarchy, kind and direction, labels and consent to inheriting existing relationship extensions apply.

Establish which existing authored relationship extension blocks will apply to the new relationship. With no matching contribution, insertion needs no shared consent. With a known matching contribution, require `shared: true` and report the matching blocks when consent is missing. If a parse or resolution problem prevents establishing the set, reject on `source` and identify the source of the uncertainty, including when the caller consents. Unrelated diagnostics can remain when the set can be established.

### US-4 · Update or remove one logical block (lc4m-15.43)

Given several same-owner or same-identity blocks, a local patch writes only the selected block's allowed contribution properties. A removal deletes exactly that block and its contained declarations and relationships. Dependent authored content outside its range rejects removal. Examples include a relationship endpoint naming an owned child, an extension of that child, a view or import using its declaration, and a surviving relationship extension losing its last matching relationship. A surviving relationship extension with a remaining match stays in place. The removal also rejects when a surviving reference would rebind, become ambiguous or lose its target.

When a relationship block applies to multiple authored relationships, patch and removal require explicit `shared: true`. Failure reports the matching relationships with source locations. With consent, the edit affects the selected physical block and its contribution to every existing match. A block of a different kind, title, direction or endpoint identity remains untouched.

### US-5 · Patch a deployment contribution (lc4m-15.46)

Given a node and multiple extension occurrences, patch the selected authored block. With `tags: []`, `links: []`, and `{ "metadata": { "owner": null } }`, its tags, links and `owner` contribution are cleared. Direct, kind and other extension contributions still take part in the existing merge. A patch that clears every decoration leaves the block and any contents in place.

### US-6 · Place deployment declarations and edges (lc4m-15.48)

Given an editable selected node extension, add a child node or named or unnamed deployed instance inside it. The deployment ID belongs to the owner, and name conflicts include its direct and extended children of both categories. Resolve an `instanceOf` from the selected extension's file and use the actual written target to derive an unnamed instance's ID. Declaring a new node or instance preserves existing target bindings under INV-5.

Add a deployment relationship with explicit endpoints in the selected body. Each `id` is resolved as written in that body. An endpoint's `element` identifies the exact logical descendant reached through the selected instance. The endpoints can refer into the owner's subtree or elsewhere when visible. Require unique bindings and keep the established body and endpoint validation. Equal or ancestor-related deployment IDs reject on `target`, even when two endpoints name different logical descendants of the same instance. Store the relationship only when both written endpoints retain their exact declaration bindings, including the instance and stepped-into logical element when present.

## Selection and write contracts

**INV-1 · Address.** A selector supplies the loaded file and an optional positive, safe, 1-based integer `occurrence`. Count authored blocks of the applicable identity in source order in that file, across all its model or deployment blocks. With a unique candidate, omission selects that candidate. With multiple candidates, omission is an ambiguity with candidate locations. Zero candidates, a bad index or a file outside the loaded set are errors. In reads `address` is `{ file, occurrence }` with an explicit ordinal, present on contributions with a named source. The caller combines it with the element FQN, deployment node ID or ordinary relationship selector. A zero-based `sourceRange` remains available independently. Reads can show recovered occurrences. A write requires a syntactically sound selected file and an established candidate list for the chosen identity, so an ordinal from a recovered source alone does not establish an editable site. Batch resolves the ordinal after preceding operations, before editing. This is a live ordinal, with no persistent identity guarantee across source edits.

**INV-2 · Identity and ownership.** An element block must resolve to its exact authored local owner and a deployment block to its unique declared node, across selected project files. For a relationship block, the established relationship selector identifies one relationship first, and candidate blocks are the ones LikeC4 applies to that identity, including equivalent bracket and dot forms, normalized title, resolved kind and direction. Only a resolved unambiguous owner or selected relationship qualifies. Bidirectional matches use the existing order-insensitive identity. The selected file must be editable. A read-only declaration can serve as the owner of an editable extension when its binding is unique. A move also requires an editable source and any file whose references must be rewritten.

**INV-3 · Local patch.** Omitted fields preserve authored content. `tags` and `links` replace that block's own property, with empty lists clearing it. The metadata patch merges keys into the first effective metadata body. A patched key is removed from later metadata bodies in that same extension and `null` removes it from every metadata body there. Preserve an empty first metadata body where removal would expose later unpatched metadata. Keep comments under existing ownership rules, unpatched keys, descendant source, mixed line endings and supplied file encoding conventions. The effective merge stays identical to LikeC4's existing tag, link and metadata semantics, including repeated metadata keys across different bodies. The patch accepts `tags`, `links` and `metadata` through the established tag, link and metadata syntax and validation. An unknown field rejects on that field and a patch without any supplied contribution field rejects on `tags`. An empty metadata map supplies no keys and is a no-op if submitted alone, subject to the normal selection and shared checks. The result reports files whose serialized text actually changed.

**INV-4 · Shared block.** A selected logical relationship `extend` with multiple matching authored relationships requires consent on patch or removal, including an otherwise unchanged patch. Consent does not broaden the files or blocks edited. Establish the affected set of authored relationships receiving the contribution in the selected project before deciding whether consent is needed. A parse or resolution problem that prevents establishing that set rejects on `source` even with `shared: true`. Existing project visibility checks still govern every write.

**INV-5 · Binding and atomicity.** Every accepted write has valid syntax in changed files. An inserted or moved construct has its intended logical/deployment identity, occurrence and endpoint binding. Adding a child, node or instance, moving a child and removing a block preserve surviving resolved references to their physical declarations. A move applies its intended substitution to references to the moved subtree. This covers all loaded sources in the selected project and affected consumers in the configured workspace. A declaration add that changes a previous binding or encounters an unrecovered occurrence protected by the existing new-name policy rejects on `name`. A previously unresolved ordinary reference may acquire a binding under the existing policy. A move or removal retains the existing conservative handling of relevant names in unrecovered text and imports. Reject before publication if an affected binding, owner, source site or dependency set cannot be established. Unrelated existing diagnostics can remain when address selection and the affected references or match sets can be established. An error leaves sources, indexes and ordinal order as before the operation. The existing disk-output and batch staging boundaries continue to apply.

**INV-6 · Source boundaries.** Unchanged authored occurrences, sibling declarations and untouched files are preserved byte-for-byte. Inside the edited block retain comments that are outside the subject removed, using the conventions of other writes for attached and trailing comments. A move changes only the declaration, required source placement whitespace and reference spellings necessary for that move. Cross-file moves retain the existing rejection for relative links or icons that would acquire a different base.

### SDK, CLI and batch

| Surface | Contract with occurrence selection | Result |
| --- | --- | --- |
| Logical element creation and move | Optional `extend: { file, occurrence? }` in options/destination. `parent` is required in this mode. | Existing FQN or move result |
| Logical relationship creation | Optional `extend` in options implies nested placement. The `source` identifies the owning element by FQN. Omission of `placement` or explicit `nested` is accepted. | Existing relationship creation result |
| Deployment node and instance creation | Optional `extend` in options scoped to parent/node ID. Root node creation cannot select an extension. | Existing deployment ID |
| Deployment relationship creation | Optional `extend: { node, file, occurrence? }` in options, with existing explicit endpoint selectors. | Existing deployment relationship result |
| Logical element extension | `updateElementExtend` and `removeElementExtend` select with `{ fqn, file, occurrence? }`. Update accepts the local contribution patch. | `{ changedFiles }` |
| Logical relationship extension | `updateRelationshipExtend` and `removeRelationshipExtend` combine the ordinary relationship selector with `{ file, occurrence?, shared? }`. Update accepts the local contribution patch. | `{ changedFiles }` |
| Deployment node extension | `updateDeploymentExtend` uses the existing `{ node, file, occurrence? }` selector and accepts the local contribution patch. | `{ changedFiles }` |
| Standalone CLI and batch | Same operation names as derived by the existing CLI/batch conventions, with `--extend` structured JSON for placement and `--file`, `--occurrence` and existing identity flags for single-block writes. Batch uses corresponding JSON objects and writes only after the batch succeeds. | Normal operation JSON/text and batch summary |

`extend` placement and the ordinary top-level `file` option conflict. Selecting an extension also conflicts with placement of the relationship at model level. The enclosing owner is always required, including `extend.node` for deployment relationships. SDK selection refusals use `InvalidWriteError` (or the existing relationship ambiguity subtype) with the relevant field. Use `file` or `extend.file` for a missing, invalid, syntactically damaged or read-only selected file, `occurrence` or `extend.occurrence` for invalid or ambiguous selection, the owner field or `source` for unmatched identity, and `shared` for missing consent. A logical element extension removal blocked by dependency or rebinding reports `fqn`. The user can locate ambiguous occurrences, shared relationships and blocking dependencies in each surface from the file and source locations in the diagnostic. Other validation errors keep the existing owning field, including `tags[i]`, `links[i].url`, `metadata.<key>`, `fqn` for an ambiguous move source, `source.id` or `target.id` for invalid deployment IDs, and `source.element` or `target.element` for invalid stepped-into elements. CLI exits unsuccessfully and names the flag or field. Batch identifies `mutations[i]` and the rejected field. The CLI uses its existing workspace path normalization, and SDK file selectors use the loaded source keys exposed by reads.

File validation takes precedence when the selected extension file itself is syntactically damaged. After validating that file, use `source` when a relationship match set or contribution set cannot be established. If the ordinary relationship selector included a position that is malformed or no longer identifies the relationship, report its existing `position` error independently of the extension's `occurrence`. The CLI and batch share these distinctions.

## Feasibility and constraints

The logical and deployment model indexes already retain extension occurrences and their authored bodies, and the resolvers already understand references from these bodies. The edit transaction and reference policies already protect multi-file moves and cross-project references. The feasibility record links those seams to the existing behavior. [Source and parser checks](spikes/extend-addressing.md)

The feature uses the current persisted DSL and configuration. It adds no service, storage, dependency or telemetry. Public read output gains the optional provenance address. SDK and CLI mutation contracts are additive. Reverting the program leaves valid edited DSL readable by 0.18.0.

## Success criteria

- **SC-001** `extendedBy` ordinals round-trip on all three extension families, including a second same-file block with unrelated blocks in between. Omitted ambiguous or malformed selectors and incomplete candidate lists give field-level errors. A diagnostic unrelated to an otherwise provable selection and write does not block it.
- **SC-002** A logical child add and a same-file or cross-file move write the chosen authored body and keep the expected FQN. Duplicate sources, duplicate destinations, changes to existing bindings and a move that creates a prohibited ancestor relationship or dynamic step all reject with sources unchanged.
- **SC-003** An implicit-source logical relationship reads back with the exact endpoints selected by lexical resolution or imported identity in the chosen body. Existing relationship hierarchy and identity protections apply. A proven contribution set and consent yield the specified insertion or refusal. A set that cannot be established rejects on `source` with sources unchanged.
- **SC-004** A logical contribution patch and removal affect only the selected block, including for shared relationships with consent. Incomplete match sets, dependencies and reference changes reject with all sources unchanged.
- **SC-005** A deployment patch leaves direct and other extension contributions intact. Additions into the chosen block round-trip as nodes, named and unnamed instances, and explicit relationships in that scope. Name capture, invisible or ambiguous endpoints and hierarchy violations reject before publishing edits.
- **SC-006** SDK, standalone CLI and batch select the same occurrence and return compatible results and actionable failures. Distinguish a refused file, an invalid occurrence, an invalid relationship position, and an indeterminate match or contribution set. A rejected operation later in a batch leaves the original output untouched.

## Clarifications and verification

The product decision selected file-relative ordinals in place of global ordinals or snapshot fingerprints, local patching in place of effective updates, exact-block logical removal with rejection for dependent external content, and explicit consent for shared relationship contributions. An extension-only move can retain its FQN. Deployment edges retain explicit endpoints.

Build and static checks use `npm run build` and `npm run lint`. Behavioral tests use the repository's Vitest unit profile through Progon. The final run also measures changed product code with the StrykerJS mutation profile. Integration, e2e and smoke profiles are outside the project test contract.

## Decomposition preview

Occurrence selection and provenance, local contribution edits and logical removal, logical placement, deployment placement, and parity across SDK, CLI, batch, tests and documentation.

## FOR-PLAN backlog

- Verify the match-set transition of surviving relationship extension blocks independently of their endpoint references. Distinguish a last match removed, a match preserved and a block that already matched nothing.
- Resolve deployment relationship endpoints in the actual body scope. A lexical fixture with a local and a root declaration of the same name distinguishes the body from the extension header.
- Exercise nested path normalization, standalone routing and sequential batch ordinals. Document file-by-file disk failures and the scope of the batch publication boundary.
- Verify that physical declaration identity is distinct from equal FQN or ID text. Include the full binding through a deployment instance and ownership of a moved declaration, with both flat and configured sources.
- Apply existing selector shape validation first, including nested `position.line` and `position.column`. After shape validation, distinguish a damaged selected file from an indeterminate relationship set. A well-formed stale relationship coordinate in a valid file remains a `position` error.
- Give distinct reasons on `source` for a proven absence of matching relationship blocks and an indeterminate candidate list. Include an authored source location for the uncertainty when available. Exercise the distinction on SDK, CLI and batch.
