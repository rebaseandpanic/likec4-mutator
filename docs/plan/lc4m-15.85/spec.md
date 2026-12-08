# Deployment declaration identities and authored style removal

**Task** lc4m-15.85 · **Base** 0.19.0 · **Status** Draft · **Date** 2026-12-08

## Problem and goal

Deployment updates address authored declarations by deployment ID. They can convert a node's header spelling and retarget an instance while preserving its ID. Users still need to replace a node's kind, change the identity or authored placement of nodes and instances, and remove an explicit style override so that the underlying model supplies the value.

## Scope

The same operations are available in the TypeScript SDK, JSON `apply` and individual CLI commands. They cover existing deployment nodes and instances in direct and extension bodies, plus style removal from logical elements and relationships, deployment nodes, instances and relationships. Bound and flat editors retain their existing project and file visibility rules.

Add inputs, specification edits, view style edits, extension update inputs, logical rename and move, and instance retargeting keep their existing contracts. A move does not rebase relative resource URIs or update manual layout files. Physical files already editable by the selected editor are the only writable locations.

## Scenarios and acceptance

### US-1 · Change a deployment node's kind · lc4m-15.40

Given a uniquely addressed editable deployment node and an existing deployment node kind, changing the node's kind retains its ID, physical declaration, descendants and extension targets. It keeps its header spelling unless the same write requests another spelling. It combines with ordinary supported property patches and text unsets in one edit.

Own and extended fields keep their precedence. Inherited fields come from the new kind, including style and tags. The authored view predicates remain intact and their computed membership follows the resulting kind and tag values. The update rejects a kind outside the selected deployment-node kind namespace and an unprovable affected reference. This applies to both header forms and a declaration contributed inside an extension.

### US-2 · Rename or move a deployment node · lc4m-15.53

Given a unique editable node, a rename changes its name in its current body. A move keeps its own name and goes to the target node declaration body, an addressed extension of the target node or the root of a loaded editable file. A direct child move creates a declaration body when necessary. A root move uses the first deployment block of the destination file, creating one when necessary, and defaults to the source file when no file is given.

The node and all its deployment descendants take the paths induced by the new name or parent. This includes descendants declared in other files that extend a node of the affected subtree. Their authored extension bodies stay in their files and their strict receiver paths follow the same physical node. Moving between distinct bodies of the same parent retains the deployment IDs. An exact current destination or unchanged name makes no change after validation.

A successful move carries the owned declaration, its authored contents and attached comments. Explicit references still address their corresponding physical declarations from their resulting scopes. Computed wildcard or implicit relationship contents can change with hierarchy. A move that makes the parent the node itself or one of its descendants is rejected.

### US-3 · Rename or move a deployed instance · lc4m-15.54

Given a unique editable named or unnamed instance, a rename changes the instance's name and ID in its current body. A move places it in a node's declaration body or an addressed extension of that node and preserves its own name. A move between different bodies of the same node keeps the ID. An instance requires a parent node.

The instance retains its logical target and the values it inherits from it. A rename of an unnamed instance writes an explicit name when the name changes. A move retains the implicit form while its new valid target spelling implies the original own name. If preserving the logical binding requires a spelling with another last segment, the move makes the original name explicit. An instance path ending in a logical descendant still addresses that same logical descendant through the corresponding moved or renamed instance.

### US-4 · Clear an authored style field · lc4m-15.56

Given an existing declaration eligible for a property update, an update with `style.<field>: null` removes the field from the first authored style block, including all duplicates there. Later style blocks stay as written. If removing the final field would expose a later block, the first block stays empty. A block containing comments stays. An emptied block with neither comments nor a later block is removed. A clear of an absent field creates no block and changes no source. Setting, clearing and omitting fields in one patch works independently.

On a logical element, `style.icon: null` clears only the style block's own icon and `bodyIcon: null` controls the body icon independently. On a deployment node or instance, `style.icon: null` clears the style block's icon and every own body icon together. A non-null value follows the existing write placement. Relationship styles clear supported fields only, so the relation kind and the existing directional arrow defaults apply after removal.

A bound project also uses its existing configuration and builtin defaults. Authored and effective reads expose the resulting model using their existing types. An inherited field need not disappear from the effective read when cleared.

## Shared write contract

| ID | Guarantee |
|---|---|
| ИНВ-1 | Select exactly one authored declaration using the current, fully qualified deployment ID or the existing selector for the applicable update. Validate the receiver's type, editability and required source syntax. The destination of a nested move is one node or one selected extension body of that node. |
| ИНВ-2 | An identity edit maps each affected deployment ID to the new path of its physical declaration. Validate uniqueness against nodes and instances across all loaded files, including children introduced by extensions. Reject a collision and ambiguous source, destination or affected link. For same-ID moves, placement is still identifiable by its authored body and file. |
| ИНВ-3 | Preserve every previously resolved surviving authored reference and the counterpart of its old physical target. Rewrite a changed strict deployment extension receiver as a complete path. For other references, preserve a working spelling, then prefer a local segment change, then a fully qualified visible spelling. Keep suffix selectors, endpoint direction and meaningful comments. The rule covers written deployment relationship endpoints, implicit relationship owners, view includes/excludes and style targets, logical selectors in deployment views, strict extension receivers and instance targets, including scopes carried in moved text or changed by an extension receiver. A previously unresolved ordinary link is left as written. Continue the existing conservative protection for affected names in imports and unrecovered text. |
| ИНВ-4 | Validate the edits as one staged change, including affected consumers and physical binding stability in each loaded interpretation of shared sources. If a needed rewrite is outside the editable scope, a surviving reference loses or changes its target, or affected resolution cannot be proved, publish no text, source revision or computed query change. Keep unrelated baseline diagnostics if the write can establish its required bindings. |
| ИНВ-5 | Move only the physical declaration and its owned text. Whole-line comments attached above the declaration and its trailing comment follow it. Unrelated authored bytes stay unchanged, including multiline string values. Target indentation and line endings follow the destination context. Reject a cross-file move with a relative link or icon in the moved declaration or its physically nested content. |
| ИНВ-6 | Updates accept nullable fields only in the style patch type, and supported non-null values retain their existing validation. Creation and authored/effective read types remain non-nullable style values. A style clear changes the active authored declaration layers described by US-4 and does not edit inherited values. |

## Public operations

| Scenario | SDK | JSON `apply` op | Standalone CLI | Result |
|---|---|---|---|---|
| US-1 | `updateDeploymentNode(id, patch)` adds `kind` | `updateDeploymentNode` adds `kind` | `update-deployment-node --kind` | `{ changedFiles }` |
| US-2 | `renameDeploymentNode(id, newName)` and `moveDeploymentNode(id, target)` | `renameDeploymentNode` and `moveDeploymentNode` | `rename-deployment-node` and `move-deployment-node` | `{ id, changedFiles }` |
| US-3 | `renameDeploymentInstance(id, newName)` and `moveDeploymentInstance(id, target)` | `renameDeploymentInstance` and `moveDeploymentInstance` | `rename-deployment-instance` and `move-deployment-instance` | `{ id, changedFiles }` |
| US-4 | Existing logical and deployment updates with nullable style patch entries | Existing update operations with JSON null in the style object | Existing update commands with JSON null in `--style` | Existing update result |

Rename takes the old `id` and an identifier `newName`. Move takes `id` and a destination with explicit `parent`, plus `file` for a root move or `extend: { file, occurrence? }` for an extension destination. An instance move accepts a non-null `parent` and optional `extend`. A root node move uses `parent: null`; it cannot select an extension. The JSON operation uses the same destination fields and the CLI uses analogous flags to logical move. Include only genuinely changed files in existing load order.

An invalid or ambiguous source reports `id`. Name errors report `newName`, kind errors `kind`, destination errors the relevant `parent`, `file` or `extend.*` field, and style input errors `style.<field>`. A reference refusal uses the operation input responsible for the edit and preserves the existing diagnostic shape, including contributing file and range when available. Batch validation identifies the mutation index and field.

## Architecture and feasibility

The declaration editor owns source selection and text changes. The deployment index distinguishes a declaration's authored file and ancestry from its computed ID, including children in extensions. The reference catalogue records strict receiver locations, deployment view targets, endpoint paths and logical instance targets. Existing staged writes already verify physical bindings and carry references across authored logical moves. Deployment identity edits apply that contract with deployment IDs and scopes. This adds no persisted state or dependency. [Source feasibility check](spikes/declaration-rewrite-feasibility.md)

Header editing already supports both node spellings. Kind and style edits use the declaration-update transaction. Existing kind and view style patches demonstrate nullable update-only values. With deployment views, a predicate reads the resulting node kind rather than the text of the kind assignment. LikeC4's deployment docs also confirm that instances inherit logical properties and extensions use strict paths. [LikeC4 1.60.0 deployment model](https://github.com/likec4/likec4/blob/v1.60.0/apps/docs/src/content/docs/dsl/Deployment/model.mdx) · [LikeC4 1.60.0 deployment views](https://github.com/likec4/likec4/blob/v1.60.0/apps/docs/src/content/docs/dsl/Deployment/views.mdx)

The library applies updates synchronously to its in-memory sources. Existing disk write and export boundaries remain in effect. No migrations, telemetry, service calls or permission changes are required.

## Success criteria

- **SC-001** The two deployment node header forms accept a kind update. Authored identity and link bindings persist, while defaults and kind/tag predicates use the newly assigned kind.
- **SC-002** A node identity edit across direct and extended declarations rewrites references to the node and all affected descendants, including selectors and cross-file extension receiver paths. Destination variants preserve binding and authored content as specified.
- **SC-003** Instance rename and move preserve the logical target, implicit naming policy, descendant endpoint paths and inherited fields. Incompatible destination scopes reject the operation atomically.
- **SC-004** In all five update surfaces, style clears expose inheritance, handle duplicated keys, preserve invisible blocks and comments, and distinguish absent fields, empty blocks, false, zero and the explicit `none` value.
- **SC-005** Missing or ambiguous declarations, collisions, invalid kind or field values, editability violations and unprovable links reject the write without changing any source or revision.
- **SC-006** TypeScript SDK, JSON and standalone CLI agree on the requested write, changed sources and error ownership. User guides and the DSL coverage matrix describe the resulting contract.

## Clarifications and checks

- Which entry points ship? → SDK, JSON apply and standalone CLI.
- Which rewrite is intended for kind predicates? → Preserve the written predicate and reevaluate it against the new kind and defaults.
- Where can declarations move? → Nodes can move to root, authored node body or addressed extension. Instances can move only under a node, in either body. Cross-file moves with authored relative resources are rejected.
- How should implicit names behave? → Preserve implicit form when it still yields the intended name, use an explicit name only when needed.
- Which edit clears an icon? → Logical body icon is separate. Deployment style icon removes both own authoring layers.
- Which repeated style fields are cleared? → Every copy in the first block. Keep the first block when it shields later blocks or preserves comments.

The project provides unit tests via Progon in Docker, local build and lint/type checks including the grammar coverage table, and final mutation tests via Progon with the changed source range. Integration, e2e, smoke and artifact tests are outside the project's configured test levels.

## Implementation areas

- Deployment declaration kind and style patch contracts.
- Source-preserving identity changes and deployment reference verification.
- SDK, batch JSON and CLI parity.
- Behavioral tests, usage guides and DSL coverage.
