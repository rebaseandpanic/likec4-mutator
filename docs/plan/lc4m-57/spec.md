# Select and edit authored LikeC4 extensions

Draft · 2026-12-07 · lc4m-57 · LikeC4 Mutator 0.18.0 · LikeC4 DSL 1.60.0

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

Given a uniquely declared parent and an editable selected element `extend`, adding a child declares its FQN under that parent inside the selected block. Moving a child transports its declaration, subtree and comments under existing ownership rules and preserves authored reference bindings under the normal FQN substitution. A move from the direct body or another occurrence under the same owner can keep its FQN, even in the same file. Selection of the child's current authored body returns the same FQN and an empty changed-file list after validation. The destination owner cannot be the moved child or any of its descendants.

### US-3 · Write an implicit-source logical relationship (lc4m-15.42)

Given an editable selected element `extend` of the specified source, adding a relationship writes the implicit-source form at that block. A relative target resolves from the selected body and its file, including imports visible there in a configured project. The written relationship resolves to the requested source and target. The existing rules for hierarchy, kind and direction, labels and consent to inheriting existing relationship extensions apply. A shadowed, ambiguous or invisible target is accepted only if the caller's input identifies the target in that context and the written spelling proves the intended binding.

### US-4 · Update or remove one logical block (lc4m-15.43)

Given several same-owner or same-identity blocks, a local patch writes only the selected block's allowed contribution properties. A removal deletes exactly that block and its contained declarations and relationships. Dependent authored content outside its range rejects removal. Examples include a relationship endpoint naming an owned child, an extension of that child, a view or import using its declaration, and a surviving relationship extension losing its last matching relationship. A surviving relationship extension with a remaining match stays in place. The removal also rejects when a surviving reference would rebind, become ambiguous or lose its target.

When a relationship block applies to multiple authored relationships, patch and removal require explicit `shared: true`. Failure reports the matching relationships with source locations. With consent, the edit affects the selected physical block and its contribution to every existing match. A block of a different kind, title, direction or endpoint identity remains untouched.

### US-5 · Patch a deployment contribution (lc4m-15.46)

Given a node and multiple extension occurrences, patch the selected authored block. With `tags: []`, `links: []`, and `{ "metadata": { "owner": null } }`, its tags, links and `owner` contribution are cleared. Direct, kind and other extension contributions still take part in the existing merge. A patch that clears every decoration leaves the block and any contents in place.

### US-6 · Place deployment declarations and edges (lc4m-15.48)

Given an editable selected node extension, add a child node or named or unnamed deployed instance inside it. The deployment ID belongs to the owner, and name conflicts include its direct and extended children of both categories. Resolve an `instanceOf` from the selected extension's file and use the actual written target to derive an unnamed instance's ID. Add a deployment relationship with explicit endpoints in the selected body. The endpoints can point into that node's subtree or elsewhere when they are visible, and can include a logical descendant reached through an instance. Ambiguous or changed bindings refuse the operation.

## Selection and write contracts

**INV-1 · Address.** A selector supplies the loaded file and an optional positive, safe, 1-based integer `occurrence`. Count authored blocks of the applicable identity in source order in that file, across all its model or deployment blocks. With a unique candidate, omission selects that candidate. With multiple candidates, omission is an ambiguity with candidate locations. Zero candidates, a bad index or a file outside the loaded set are errors. In reads `address` is `{ file, occurrence }` with an explicit ordinal, present on contributions with a named source. The caller combines it with the element FQN, deployment node ID or ordinary relationship selector. A zero-based `sourceRange` remains available independently. Batch resolves the ordinal after preceding operations, before editing. This is a live ordinal, with no persistent identity guarantee across source edits.

**INV-2 · Identity and ownership.** An element block must resolve to its exact authored local owner and a deployment block to its unique declared node, across selected project files. For a relationship block, the established relationship selector identifies one relationship first, and candidate blocks are the ones LikeC4 applies to that identity, including equivalent bracket and dot forms, normalized title, resolved kind and direction. Only a resolved unambiguous owner or selected relationship qualifies. Bidirectional matches use the existing order-insensitive identity. The selected file must be editable. A read-only declaration can serve as the owner of an editable extension when its binding is unique. A move also requires an editable source and any file whose references must be rewritten.

**INV-3 · Local patch.** Omitted fields preserve authored content. `tags` and `links` replace that block's own property, with empty lists clearing it. The metadata patch merges keys into the first effective metadata body. A patched key is removed from later metadata bodies in that same extension and `null` removes it from every metadata body there. Preserve an empty first metadata body where removal would expose later unpatched metadata. Keep comments under existing ownership rules, unpatched keys, descendant source, mixed line endings and supplied file encoding conventions. The effective merge stays identical to LikeC4's existing tag, link and metadata semantics, including repeated metadata keys across different bodies. The only accepted patch fields are `tags`, `links` and `metadata`. At least one patch field is required. An empty metadata map supplies no keys. The result reports files whose serialized text actually changed.

**INV-4 · Shared block.** A selected logical relationship `extend` with multiple matching authored relationships requires consent on patch or removal, including an otherwise unchanged patch. Consent does not broaden the files or blocks edited. The identity filter includes every authored relationship that receives that contribution in the selected project. Existing project visibility checks still govern every write.

**INV-5 · Binding and atomicity.** Every accepted write has valid syntax in changed files. An inserted or moved construct has its intended logical/deployment identity, occurrence and endpoint binding. Move and removal preserve surviving resolved references, by declared target identity with the intended move substitution, including references in other loaded projects when the workspace is configured. Existing conservative handling of relevant names in unrecoverable syntax or imports is retained. When an affected binding, owner or concrete source site cannot be established, reject before publishing edits. Unrelated existing diagnostics can remain whenever the edit and affected references are still provable. Error leaves the sources, indexes and ordinal order as before the operation. The existing disk-output and batch staging boundaries continue to apply.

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

`extend` placement and the ordinary top-level `file` option conflict. A top-level relationship placement also conflicts with a selected extension. The enclosing owner is always required, including `extend.node` for deployment relationships. SDK selection refusals use `InvalidWriteError` (or the existing relationship ambiguity subtype) with the relevant field. Use `file` or `extend.file` for a missing, invalid or read-only file, `occurrence` or `extend.occurrence` for invalid/ambiguous selection, the owner field or `source` for unmatched identity, and `shared` for missing consent. Other validation errors keep the existing owning field. CLI exits unsuccessfully, and batch identifies `mutations[i]` and the rejected field. The CLI uses its existing workspace path normalization, and SDK file selectors use the loaded source keys exposed by reads.

## Feasibility and constraints

The logical and deployment model indexes already retain extension occurrences and their authored bodies, and the resolvers already understand references from these bodies. The edit transaction and reference policies already protect multi-file moves and cross-project references. The feasibility record links those seams to the existing behavior. [Source and parser checks](spikes/extend-addressing.md)

The feature uses the current persisted DSL and configuration. It adds no service, storage, dependency or telemetry. Public read output gains the optional provenance address. SDK and CLI mutation contracts are additive. Reverting the program leaves valid edited DSL readable by 0.18.0.

## Success criteria

- **SC-001** `extendedBy` ordinals round-trip on all three extension families. A second same-file block can be selected when unrelated blocks intervene, and omitted or malformed selectors give field-level errors.
- **SC-002** A logical child add and a same-file or cross-file move write the chosen authored body, keep the expected FQN and retain existing name, import and reference protections.
- **SC-003** An implicit-source logical relationship in an extension reads back with precisely the requested endpoints and retains existing relationship identity protections.
- **SC-004** A logical contribution patch and removal affect only the selected block, including for shared relationships with consent. Dependency and rebind cases reject with all sources unchanged.
- **SC-005** A deployment patch leaves direct and other extension contributions intact. Additions into the chosen block round-trip as nodes, named and unnamed instances, and explicit relationships in that scope.
- **SC-006** SDK, standalone CLI and batch select the same occurrence and return compatible results and actionable failures. A rejected operation later in a batch leaves the original output untouched.

## Clarifications and verification

The product decision selected file-relative ordinals in place of global ordinals or snapshot fingerprints, local patching in place of effective updates, exact-block logical removal with rejection for dependent external content, and explicit consent for shared relationship contributions. An extension-only move can retain its FQN. Deployment edges retain explicit endpoints.

Build and static checks use `npm run build` and `npm run lint`. Behavioral tests use the repository's Vitest unit profile through Progon. The final run also measures changed product code with the StrykerJS mutation profile. Integration, e2e and smoke profiles are outside the project test contract.

## Decomposition preview

Occurrence selection and provenance, local contribution edits and logical removal, logical placement, deployment placement, and parity across SDK, CLI, batch, tests and documentation.
