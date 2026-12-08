# Deployment declaration identities and authored style removal

**Task** lc4m-15.85 · **Base** 0.19.0 · **Status** READY-FOR-PLANNING (owner limit) · **Date** 2026-12-08

## Problem and goal

Deployment updates address authored declarations by deployment ID. They can convert a node's header spelling and retarget an instance while preserving its ID. Users still need to replace a node's kind, change the identity or authored placement of nodes and instances, and remove an explicit style override so that the underlying model supplies the value.

## Scope

The same operations are available in the TypeScript SDK, JSON `apply` and individual CLI commands. They cover existing deployment nodes and instances in direct and extension bodies, plus style removal from logical elements and relationships, deployment nodes, instances and relationships. In flat mode the supplied files form one editable model. In bound mode the nearest configured owner has exclusive membership of its owned sources. An external source contributed by include rules is read-only in every consuming project. Import of a logical declaration does not add its provider's deployment declarations to the selected model. Workspace ownership and visibility follow these existing rules. [Workspace discovery and membership](../../guides/library.md#discovery-and-membership)

Add inputs, specification edits, view style edits, extension update inputs, logical rename and move, and instance retargeting keep their existing contracts. A move does not rebase relative resource URIs or update manual layout files. Physical files already editable by the selected editor are the only writable locations.

## Scenarios and acceptance

### US-1 · Change a deployment node's kind · lc4m-15.40

Given a uniquely addressed editable deployment node and a uniquely declared requested deployment node kind, changing the node's kind retains its ID, physical declaration, descendants and extension targets. It keeps its header spelling unless the same write requests another spelling. It combines with ordinary supported property patches and text unsets in one edit. The requested kind must be unique even when it matches the written kind. A duplicated previous kind does not by itself prevent replacing it with a uniquely defined kind.

Fields omitted by the patch retain their authored values and precedence. The ordinary patch semantics apply to supplied fields, including clearing tags in the node and its extensions with `tags: []`. Inherited fields come from the new kind, including style and tags. The authored view predicates remain intact. LikeC4's computed membership uses the new kind and tag values for node and relationship endpoint filters. The requested kind must resolve uniquely in the selected namespace. If the node is inside an extension, the full receiver path must be provably bound before any edit, including a same-kind request or a compound patch. A failure to prove this source reports `id`. An unprovable affected reference or required property edit in a read-only file blocks the complete update. Updates without a kind assignment retain their existing source selection scope.

### US-2 · Rename or move a deployment node · lc4m-15.53

Given a unique editable node, a rename changes its name in its current body. A move keeps its own name and goes to the target node declaration body, an addressed extension of the target node or the root of a loaded editable file. A direct child move creates a declaration body when necessary. A root move uses the first deployment block of the destination file, creating one when necessary, and defaults to the source file when no file is given.

The node and all its deployment descendants take the paths induced by the new name or parent. This includes descendants declared in other files that extend a node of the affected subtree. Their authored extension bodies stay in their files and their strict receiver paths follow the same physical node when the required edits are permitted. Moving between distinct bodies of the same parent retains the deployment IDs. A direct move into a read-only node's declaration body is refused. Selecting an editable extension of that same node is allowed when the receiver and surviving bindings can be proved. The shared selection and no-op rules apply.

A successful move carries the owned declaration, its authored contents and attached comments. Explicit references still address their corresponding physical declarations from their resulting scopes. Computed wildcard membership and automatically inherited relationships can change with hierarchy. A move that makes the parent the node itself or one of its descendants is rejected. The authored relationship validity rule applies even when both endpoints are still bound.

### US-3 · Rename or move a deployed instance · lc4m-15.54

Given a unique editable named or unnamed instance, a rename changes the instance's name and ID in its current body. A move places it in a node's declaration body or an addressed extension of that node and preserves its own name. A move between different bodies of the same node keeps the ID. An instance requires a parent node. The shared selection, direct and extension destination permissions, no-op and authored relationship validity rules apply.

The instance retains its logical target and the values it inherits from it. A rename of an unnamed instance writes an explicit name when the name changes. A move retains the implicit form while its new valid target spelling implies the original own name. If preserving the logical binding requires a spelling with another last segment, the move makes the original name explicit. A carried instance target may use a different import occurrence visible at the destination if it resolves to the same physical logical declaration in the same provider project. A reference through an instance continues to bind both the corresponding physical instance and the same physical logical descendant. An unavailable target or a same-named target from another provider blocks the move.

### US-4 · Clear an authored style field · lc4m-15.56

Given an existing declaration eligible for a property update, an update with `style.<field>: null` removes the field from the first authored style block, including all duplicates there. Later style blocks stay as written. If removing the final field would expose a later block, the first block stays empty. A block containing comments stays. Preserve standalone, trailing and inter-token comments of cleared fields, including body-level icons, in the original block or declaration body and in their original order. Remove a block made empty by the patch when it has neither comments nor a later block. A clear of an absent field creates no block and changes no source. Setting, clearing and omitting fields in one patch works independently.

On a logical element, `style.icon: null` clears only the style block's own icon and `bodyIcon: null` controls the body icon independently. On a deployment node or instance, `style.icon: null` clears the style block's icon and every own body icon together. A non-null value follows the existing write placement. Relationship styles clear supported fields only, so the relation kind and the existing directional arrow defaults apply after removal.

A bound project also uses its existing configuration and builtin defaults. Authored and effective reads expose the resulting model using their existing types. An inherited field need not disappear from the effective read when cleared.

## Shared write contract

| ID | Guarantee |
|---|---|
| ИНВ-1 | Select exactly one authored declaration using the current, fully qualified deployment ID or the existing selector for the applicable update. Validate the receiver's type, editability and required source syntax. The destination of a nested move is one node or one selected extension body of that node. Identity edits reject a source or destination in an unresolved or unprovable deployment extension. Kind reassignment applies the same source check. A unique terminal name cannot establish a receiver path with an unresolved or ambiguous intermediate segment. |
| ИНВ-2 | An identity edit maps each affected deployment ID to the new path of its physical declaration. Validate uniqueness against nodes and instances, including those introduced by extensions, within each affected loaded project interpretation. In flat mode the loaded files form one interpretation. Independent projects may use the same ID. Reject a collision and ambiguous source, destination or affected link. For same-ID moves, placement is still identifiable by its authored body and file. |
| ИНВ-3 | Preserve every previously resolved surviving authored reference and the counterpart of its old physical target. For strict extension receivers require a provable path from root to the physical node and rewrite a changed receiver as a complete path. Reject any newly bound affected strict receiver, including an empty extension. For other references, preserve a working spelling, then prefer a local segment change, then a fully qualified visible spelling. Keep suffix selectors, endpoint direction and meaningful comments. This covers explicit and implicit relationship endpoints, view includes/excludes and style targets, logical selectors in deployment views, and instance targets, including scopes carried in moved text or changed by an extension receiver. Preserve a moved instance's provider binding as specified in US-3. Keep previously unresolved ordinary links as written and continue the conservative protection for affected names in imports and unrecovered text. |
| ИНВ-4 | A node, instance or affected descendant previously in an effective deployment model must stay present in that model as the same physical declaration with its expected ID, even without a written reference. This includes loss under a named but ineffective parent. A previously valid surviving authored relationship must stay valid. An authored deployment relation affected by a move must have distinct and non-ancestor deployment endpoints in the result, including implicit owners and paths through logical descendants. This holds when the same violation existed before the move. An unavailable target, a required edit outside the editable scope, a new ID collision or unprovable affected binding also rejects the edit. A refusal publishes no text, source revision or computed query change. Unrelated baseline diagnostics may stay when all required checks can be established. |
| ИНВ-5 | Move only the physical declaration and its owned text. Whole-line comments attached above the declaration and its trailing comment follow it. Unrelated authored bytes stay unchanged, including multiline string values. Target indentation and line endings follow the destination context. Reject a cross-file move with a relative link or icon in the moved declaration or its physically nested content. |
| ИНВ-6 | Add nullable leaf entries to the style patch of the five specified updates. `style` itself must be an object when supplied, using only fields supported by its existing style type and the same non-null validation. Creation and authored/effective read types keep their existing non-null style values. Existing nullable text, body icon and metadata inputs retain their contracts. Style clears affect the authored layers described in US-4, leaving the inherited values in their original declarations. |
| ИНВ-7 | A same-name rename or a move to the exact same authored body and file returns the current ID and an empty changed-file list after source and destination validation. This preserves the authored spelling, text, placement and source revisions. A root move selects the first deployment block of the destination file. A declaration in a later block of that same file has a distinct destination. The same checks apply to node and instance no-ops. |

### Validation across declaration and model boundaries

Apply authored selection and ownership checks before staging an edit or returning a no-op. Verify strict extension paths for identity edit sources and destinations and for a kind patch source. Permission to read the parent is sufficient for an editable extension destination. Changing a strict receiver in a shared file requires an edit to that file and therefore rejects the operation.

Evaluate each candidate effective model in its actual project scope. Check declaration presence, ID uniqueness and affected references independently. Satisfying all three still requires the existing LikeC4 validity rule for surviving authored relationships. Implicit owners count as deployment endpoints, and ancestry for a path through an instance uses its deployment part. For a move, an authored relationship is affected if its text is physically carried or the move changes either deployment endpoint binding. Apply the endpoint rule to every affected relation, including one with the same violation before the move. Refuse on the destination field even when both endpoints still link. An unrelated baseline relation can retain its old diagnostic when its authored declaration and endpoint bindings stay the same. Textual offsets before and after the edit can differ.

## Public operations

| Scenario | SDK | JSON `apply` op | Standalone CLI | Result |
|---|---|---|---|---|
| US-1 | `updateDeploymentNode(id, patch)` adds `kind` | `updateDeploymentNode` adds `kind` | `update-deployment-node --kind` | `{ changedFiles }` |
| US-2 | `renameDeploymentNode(id, newName)` and `moveDeploymentNode(id, target)` | `renameDeploymentNode` and `moveDeploymentNode` | `rename-deployment-node` and `move-deployment-node` | `{ id, changedFiles }` |
| US-3 | `renameDeploymentInstance(id, newName)` and `moveDeploymentInstance(id, target)` | `renameDeploymentInstance` and `moveDeploymentInstance` | `rename-deployment-instance` and `move-deployment-instance` | `{ id, changedFiles }` |
| US-4 | Existing logical and deployment updates with nullable style patch entries | Existing update operations with JSON null in the style object | Existing update commands with JSON null in `--style` | Existing update result |

Rename takes the old `id` and an identifier `newName`. Move takes `id` and a destination with explicit `parent`, plus `file` for a root move or `extend: { file, occurrence? }` for an extension destination. An instance move accepts a non-null `parent` and optional `extend`. A root node move uses `parent: null` and a standalone root move uses `--unset-parent`, without an extension selector. Extension occurrence is one-based within the matching extensions in the specified file. JSON uses these destination fields and the CLI uses the same extension encoding as logical move.

Each operation returns only genuinely changed files in existing load order. Batch operations resolve IDs against the in-memory result of preceding operations. A later failure prevents the batch from publishing output. In-place output uses the final text differences. Explicit separate output retains the existing export behavior, including files whose source bytes match the input.

| Cause | SDK field |
|---|---|
| Malformed, missing, ambiguous, read-only or unsafe source declaration | `id` for identity and node updates |
| Invalid name, rename collision or rename-induced binding or presence refusal | `newName` |
| Invalid, missing or ambiguous requested deployment kind or kind reassignment rejected by affected-model checks | `kind` |
| Nested `parent` supplied with top-level `file`, including when `extend` is also supplied | `file` |
| Node move with null `parent` and supplied `extend` | `extend` |
| Missing, wrong-type or invalid nested parent, cycle, invalid move outcome or induced binding, presence or relationship failure | `file` for a root move with supplied file, `extend.file` for an extension move whose destination selection has already succeeded, and `parent` for other destinations |
| Bad extension selector object, unknown member, unusable file, no applicable block in a usable file, or missing required or invalid occurrence | `extend` for the object, `extend.<key>` for an unknown member, `extend.file` for the file, `parent` for no applicable block, and `extend.occurrence` for the ordinal |
| Null or otherwise malformed style object, invalid style field or value | `style` for the object and `style.<field>` for an entry |
| Failure in another property of a compound update | The field that the ordinary property edit reports on its own |

Preserve structured diagnostics, including the contributing project, file and range when available. Batch errors identify the mutation index and field, such as `mutations[i].kind`. Standalone errors map the same field to its input flag, such as `--kind`, `--extend` or `--style`, retaining nested-key context.

For move requests that can be decoded, validate the required parent value first, including the instance prohibition on null. Next reject incompatible top-level destination options. A nested parent with both `file` and a malformed extension ordinal reports `file`. Validate the extension object's fields and select its occurrence after those checks. Each entry point applies this order to equivalent decoded requests.

Keep the ordinary deployment property-update permission diagnostic when changing kind with that property. For example, clearing a tag contributed by a read-only extension rejects with SDK field `file`, JSON path `mutations[i].file` and the existing CLI `--file` diagnostic label. This is a diagnostic location; the update command has no `--file` input.

## Architecture and feasibility

The declaration editor owns source selection and text changes. The deployment index distinguishes a declaration's authored file and ancestry from its computed ID, including children in extensions. The reference catalogue records strict receiver locations, deployment view targets, endpoint paths and logical instance targets. Existing staged writes already verify physical bindings and carry references across authored logical moves. Deployment identity edits apply that contract with deployment IDs and scopes. This adds no persisted state or dependency. [Source feasibility check](spikes/declaration-rewrite-feasibility.md)

Header editing already supports both node spellings. Kind and style edits use the declaration-update transaction. Existing kind and view style patches demonstrate nullable update-only values. With deployment views, a predicate reads the resulting node kind rather than the text of the kind assignment. LikeC4's deployment docs also confirm that instances inherit logical properties and extensions use strict paths. [LikeC4 1.60.0 deployment model](https://github.com/likec4/likec4/blob/v1.60.0/apps/docs/src/content/docs/dsl/Deployment/model.mdx) · [LikeC4 1.60.0 deployment views](https://github.com/likec4/likec4/blob/v1.60.0/apps/docs/src/content/docs/dsl/Deployment/views.mdx)

The library applies updates synchronously to its in-memory sources. Existing disk write and export boundaries remain in effect. No migrations, telemetry, service calls or permission changes are required.

## Success criteria

- **SC-001** The two deployment node header forms accept a unique kind update. Authored identity and link bindings persist. Verify unchanged written predicates and actual LikeC4 view membership for the new node kind, old and new inherited tags, and kind and tag filtering of relationship endpoints. Own/extended tags stay when the patch omits them. With an editable tagged extension, combining kind and `tags: []` removes its tag and applies the new kind. With a read-only tagged extension, the same compound update rejects at the ordinary field described above, preserving the old kind and revisions. A kind patch with an additional text unset rejects on `id` when its source is in an extension with an unproven receiver.
- **SC-002** A node identity edit across direct and extended declarations rewrites references to the node and all affected descendants, including selectors and strict paths in other files. Moves preserve owned source and can transfer a same-ID root to the first block of the same file. Identical authored destinations and names preserve source and revisions. Verify that the editable extension of a read-only parent is a valid destination and the same parent's read-only direct body is refused.
- **SC-003** Instance rename and move preserve the physical logical provider, the implicit naming policy, descendant endpoint paths and inherited fields. Moving to a file that imports the same provider through another occurrence is accepted when all bindings can be proved. An unavailable or different provider is rejected. Same-name and exact-destination instance edits preserve implicit spelling, source and revisions. Check the direct and extension destination permission distinction for instances too.
- **SC-004** In all five update surfaces, style clears expose inheritance, remove duplicated active keys and preserve later blocks and comments. A mixed patch sets, clears and leaves fields untouched in the same update. With both icon layers present, a logical clear retains the body icon, while node and instance clears remove both own layers, including repeated body icons, and expose the fallback. Verify exact comment retention. Element-like styles distinguish absent fields, empty blocks, `multiple: false`, `opacity: '0%'` and explicit `'none'` where valid. Number `0` remains invalid at `style.opacity`. Verify explicit arrow `'none'` and directional fallback on logical and deployment relationships. Existing nullable non-style fields, add/read types and non-null style validation keep their contracts.
- **SC-005** Missing or ambiguous declarations, ID collisions, invalid or duplicate requested kinds, editability violations and unprovable bindings reject the write atomically. Verify `id` refusal for a read-only source, refusal when a rename or move would need a rewrite in a shared file and refusal when an otherwise unreferenced node would disappear under an ineffective parent. Equal IDs in independent projects are accepted. A rename from `east` to `west` rejects activation of both an empty unresolved `extend west` and one declaring `west.child`. Selecting a declaration in an extension with a unique terminal and ambiguous intermediate segment rejects. A move of `b` under `a` refuses on the destination field for both an implicit authored source in `a` and an explicit authored source `a` pointing to `b.api.leaf`. The linked deployment ends `a` and `a.b.api` violate ancestry. Moving a body that already contains an authored ancestor-to-descendant relation also refuses on the destination field. A separate invalid relation outside a valid move does not prevent that move. Assert successful publication and retained unrelated diagnostic in that case and unchanged source, revisions and queries for the refusals.
- **SC-006** TypeScript SDK, JSON and standalone CLI agree on the requested write, changed sources and error ownership, including incompatible destination combinations, unavailable extensions, invalid occurrence and the failure of the ordinary part of a composite kind update. Check the conflicting nested parent plus file case even when the extension ordinal is also invalid, for equivalent requests in all three inputs. A sequential batch can use the new ID, and a later operation that fails to find a stale ID prevents output. Separate no-op export retains source bytes. User guides and the DSL coverage matrix describe the resulting contract.

## Clarifications and checks

- Which entry points ship? → SDK, JSON apply and standalone CLI.
- Which rewrite is intended for kind predicates? → Preserve the written predicate and reevaluate it against the new kind and defaults.
- Where can declarations move? → Nodes can move to root, authored node body or addressed extension. Instances can move only under a node, in either body. Cross-file moves with authored relative resources are rejected.
- How should implicit names behave? → Preserve implicit form when it still yields the intended name, use an explicit name only when needed.
- Which edit clears an icon? → Logical body icon is separate. Deployment style icon removes both own authoring layers.
- Which repeated style fields are cleared? → Every copy in the first block. Keep the first block when it shields later blocks or preserves comments.
- Can the selected project edit a deployment declaration in a shared file? → Apply current ownership rules and refuse the read-only source. Preserve effective-model presence in each reachable interpretation. Protect authored references in contributed files and verify the selected project's declaration presence even without incoming references.
- Can rename or move repair an unresolved extension implicitly? → Reject a new binding of an affected strict receiver and any source or destination inside an unresolved deployment extension. Ordinary unresolved references stay as written.
- Can a move carry a deployment relationship that was already invalid? → Reject on the destination field when the affected relationship has coincident or ancestor-related deployment endpoints after the move. An unrelated baseline violation outside the move may remain.

The project provides unit tests via Progon in Docker, local build and lint/type checks including the grammar coverage table, and final mutation tests via Progon with the changed source range. Integration, e2e, smoke and artifact tests are outside the project's configured test levels.

## Implementation areas

- Deployment declaration kind and style patch contracts.
- Source-preserving identity changes and deployment reference verification.
- SDK, batch JSON and CLI parity.
- Behavioral tests, usage guides and DSL coverage.

## Known residuals

The final specification incorporates these fixes. Plan reviewers verify the resulting tasks and acceptance coverage for each item.

| ID | Severity | Verification |
|---|---|---|
| ОСТ-spec-1 | MAJOR | Owner limit, specification round 3. Verify proof of the strict receiver chain on kind changes, including a compound patch and its `id` refusal. Carrier: plan review. |
| ОСТ-spec-2 | MAJOR | Owner limit, specification round 3. Verify parent and option conflict precedence and preservation of nested extension diagnostic fields in each entry point. Carrier: plan review. |
| ОСТ-spec-3 | BLOCKER | Owner limit, specification round 3. Verify the candidate ancestry rule for previously invalid affected relations and acceptance of a move with an unrelated baseline diagnostic. Carrier: plan review. |
| ОСТ-spec-4 | BLOCKER | Owner limit, specification round 3. Verify acceptance for both explicit and implicit deployment endpoints ending in a logical descendant. Carrier: plan review. |
| ОСТ-spec-5 | MAJOR | Owner limit, specification round 3. Verify the final-round design change that composes source proof, affected relation ancestry and baseline diagnostics. Carrier: plan review. |
