# Implementation plan for project-aware LikeC4 workspaces

**Date** 2026-12-05 · **Requirements** [Specification](spec.md) at `65deb73` · **Task** `lc4m-15.32.4`

## Summary

For US-1 through US-5, load an immutable project inventory, bind existing source queries and edits to its selected contribution, and use the same inventory for the separate semantic check and CLI write preflight. Keep one parsed source per physical file for synchronous queries and edits, with a distinct resolution context for every project contribution. Use LikeC4 1.60.0 for configuration validation, matching, defaults and semantic validation. Retain the flat synchronous SDK route and its existing results.

## Technical context

`likec4-mutator` is the sole repository and stream. The baseline package is 0.15.0, with Node ≥22.22.3, TypeScript 7.0.2, Langium 4.4.0 and LikeC4 core and language server locked at 1.60.0. `src/index.ts` exports the API. `LikeC4Mutator` owns current source and parsed documents, rebuilds `WorkspaceIndex`, deployment, view and global indexes after edits, and uses `ReferenceCatalogue` and `ReferenceSnapshot` for prospective writes. `C4Parser` calls Langium synchronously. `checkLikeC4` runs with fresh language services and no filesystem or manual layouts. `buildProgram` is the CLI entry point for the read table, generated operation commands, `validate` and `apply`. `MUTATION_FIELDS`, `parseMutationsFile` and `runOperation` define the operation contract. The existing verification anchors are `tests/helpers/likec4-model.ts`, `tests/likec4-validate-oracle.test.ts`, `tests/query/reference-catalogue.test.ts`, `tests/cli/cli-program.test.ts` and the compiler checks in `tests/types/`.

Use the pinned upstream references in the [compatibility spike](spikes/likec4-project-behavior.md). Installed 1.60.0 stores imports as `ImportsFromPoject` nodes containing a reverse `Imported.prev` chain. `FqnRef.parent` also links a chain. The scope provider checks lexical and project scope before file-local `Imported` symbols, then uses the provider's unique descendants of a resolved imported root. `StrictFqnElementRef` and deployment reference forms have separate rules. The raw `Imported` symbol and the provider declaration have distinct identities. `LibIcon` uses global symbol scope. `ProjectsManager.ensureProjectId('default')` aliases a sole configured project, and `LangiumDocuments.projectDocuments` can reassign a shared document's project. These behaviors determine the application and validation boundaries below. [Scope provider](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/references/scope-provider.ts), [project registry](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/workspace/ProjectsManager.ts), [Langium documents](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/workspace/LangiumDocuments.ts).

## Invariant gate

- Applicable development and test guidelines and the project's testing section were checked. The product surface is a TypeScript library and CLI. HTTP statuses, outbox, service environment configuration and metrics have no affected contract here.
- Each public surface change carries its API or CLI documentation in the same commit. Use the project's existing error types and output channels where applicable. Configuration errors add typed location and applicable field information. Application diagnostics preserve source paths and keep validation output independent of upstream logs.
- Tests observe the existing public entry points or the production seams that those entry points use. Independent fixtures compare to LikeC4 in compatible cases and use specification expectations for the ownership, shared-context and output differences. Type declarations and CLI/JSON parity remain checked by the existing compiler and test entry points.

## Design decisions

| Decision | Reason | Rejected approach |
| --- | --- | --- |
| Add `LikeC4Workspace.fromFiles` for an explicit in-memory workspace and use the same construction path for the directory loader. Bind a workspace snapshot to a `LikeC4Mutator` with a project selector. Construction may await the released project registrar, while normal reads and writes on the bound instance stay synchronous. | Registration and file collection precede operations. Every operation on the instance uses the current edited snapshot and the same project selection. Public source-only construction, `C4Parser`, `C4Query` and `WorkspaceIndex` keep their existing calling conventions. | A selector on every existing method or a global union of all project declarations. |
| Keep physical source identity, project contribution and edit eligibility as distinct fields in one inventory. Keep caller paths for display and canonical paths for security and matching. The project's document order comes from LikeC4 natural hierarchical order. | A shared file can link differently under each project while retaining one physical identity and one icon declaration. Fully excluded include candidates must remain distinguishable from unclaimed sources. | Assigning a shared document to its first matching project or deriving `default` by subtraction of admitted files. |
| Reuse `ProjectsManager.registerProject` and `isExcluded` on real/canonical or equivalent in-memory file URIs for config-aware names and matching. Apply the specified ownership and contribution rules above those per-project predicates. | The manager compiles `picomatch` options and per-root patterns with URI and Windows normalization. It supplies the collision-safe base/suffix allocation in the same deterministic, natural hierarchical config-file order as `reloadProjects`. The mutator supplies strict nested ownership and exact selection. | Using upstream model membership unmodified or recreating glob matching. |
| Retain a synchronous project link layer over the existing mutator indexes and CST. Compare physical occurrence identity and project-qualified link targets on prospective writes. | Existing editors require declared values, CST ranges, unresolved entries and text preservation. The async semantic builder is appropriate for validation and the separate oracle. | Replacing the mutator's source graph with a computed model or trusting an FQN string as a declaration identity. |
| Project-aware semantic validation builds a fresh virtual workspace from the call-time snapshot. Virtual URI identity includes the project contribution, and diagnostics translate back to caller file names and project IDs. | The installed workspace can change one document's active project. A URI per contribution under disjoint virtual project roots lets the language service link providers, cycles and shared copies together without cross-project collisions. | Reusing a live validator or keying diagnostics by file name alone. |
| Use `LikeC4Styles.from` from `@likec4/core/styles` for style default and theme normalization. Compute declaration data and technology in origin scope and presentation in the selected scope. | The upstream model builder parses each provider without recursively including its imports. Imported own and kind data come from the provider, and model getters take presentation defaults from the consumer. | Applying all defaults in one pass over the consumer or normalizing the source's URI text on read. |
| Use one prepared CLI write set for single commands and `apply`. Keep `serialize()` as the full loaded source record so SDK callers can inspect the snapshot and verify rollback. | File placement and disk publication have different responsibilities. The write set filters strictly by edit eligibility and uses physical path preflight before filesystem mutations. | Exporting `serialize()` directly or adding an SDK batch protocol to duplicate the CLI. |

## Complexity tracking

| Addition | Why it is required | Scope limit |
| --- | --- | --- |
| Inventory and contextual indexes | Shared source has multiple link scopes, but needs one canonical input and one parse. | Use the existing AST, declaration order, indexes and CST editors. Rebuild affected link/index state from cached parsed documents after edits. |
| Registration and validation adapters | Discovery needs exact upstream matching, and semantic validation needs the specification's stricter contribution boundaries and implicit identity. | Keep translation in workspace construction and validation. Use service instances and public package exports. No changed upstream source or process-wide project state. |
| Occurrence address identity and prospective links | Ranges shift after removal and a surviving reference can rebind on either side of a project boundary. | Use the existing CST offsets and snapshot pairing. Add only project/contribution identity, declaration origin and per-file snapshot revision. |
| Physical CLI preflight | Symlinked ancestors, real input aliases, and output roots that overlap a configured workspace can defeat lexical path checks. | Resolve each destination before creating the output tree. Keep the specification's stable-mapping precondition and pre-write failure boundary. |
| Exact runtime versions for the pinned LikeC4 behavior | npm installs dependencies from their published manifest and uses the consumer's root lockfile. The existing caret ranges can resolve newer LikeC4 versions with different runtime requirements. `@likec4/config` provides exported config operations and filenames, `json5` parses inherited data before project normalization, and `defu` applies the upstream style merge. The stock `loadConfig` opens `extends` paths itself and can execute source-supplied code for its executable input branch. Explicit runtime declarations keep package imports independent of npm's hoisting decisions. | Pin the existing `@likec4/core` and `@likec4/language-server` declarations to their locked 1.60.0 versions. Declare locked `@likec4/config` 1.60.0, `json5` 2.2.3 and `defu` 6.1.7. Reuse the installed `ProjectsManager` matcher. Limit changes to root manifest and lockfile declarations and the later local release version. Every resolved package entry and the supported Node range stay identical. |

The 1.61.1 language server already specifies Node ≥22.23.3. T002 keeps configuration, core and the language server on the agreed 1.60.0 behavior. [npm lockfile behavior](https://docs.npmjs.com/cli/v11/configuring-npm/package-lock-json/#package-lockjson-vs-npm-shrinkwrapjson), [LikeC4 1.61.1 package manifest](https://github.com/likec4/likec4/blob/v1.61.1/packages/language-server/package.json).

## Decomposition

Each task is one commit for one mechanism. The gate is the behavior class the commit delivers. Implementation gates use the build and the corresponding behavior rows from the test matrix. Tests go with the mechanism except for a separately identified test-only delivery.

### Setup

Use the current commands in the project's testing section and the existing `npm run lint` and `npm run build`. The implementation baseline `05639c65180c108be9ea1005e7817a5acf9bb9da` already has a passing unit result. Preserve it for final mutation analysis. [0.15.0 release checks](https://github.com/rebaseandpanic/likec4-mutator/actions/runs/47114544910).

### Foundations for US-1 and US-5

<a id="T001"></a>
#### T001 — Canonical workspace candidates

**Paths** `src/workspace/paths.ts`, `src/cli/files.ts`.

**Mechanism** Establish a common path model for supplied paths and filesystem-backed candidates. Give the existing directory DSL loader a single path-candidate walker driven by its LikeC4 language-metadata predicate. The walker accepts a caller-supplied predicate so later consumers can recognize additional candidates during the same walk. Normalize workspace-relative display keys, keep deterministic candidate order and apply the required scanner pruning. Check containment, symlink ancestors, cycles and duplicate physical identity before opening source content. Expose the same path checks for subsequent include, config inheritance and output planning consumers.

**Gate** Candidate path normalization, deterministic order and DSL filtering agree for equivalent filesystem and in-memory paths. The existing directory loader prunes the five directories in FR-002 and rejects escaped or conflicting candidates before reading their contents.

<a id="T002"></a>
#### T002 — Configuration data loader

**Paths** `src/workspace/config.ts`, `package.json`, `package-lock.json`, `docs/guides/library.md`.

**Mechanism** Apply the exact runtime declarations in Complexity tracking. Supply the config package's filename predicate to the T001 candidate walk. Load JSON5 as data through the canonical input and reject executable and competing files. Before `LikeC4ProjectConfigOps` validates the root, supply its config-directory basename when `name` is omitted. Use the equivalent virtual basename from the in-memory caller for a config at the virtual root. Apply normal name validation to that value. For inherited files validate `extends` and `styles` only, including the two project style sizes named in T023, preserve the declaring-file location and cycle stack, and collect inherited styles depth-first in declared `extends` order, appending each declaring file after its ancestors. Pass the resulting styles to the pinned `defu` in reverse order so the declaring file wins and later sibling branches fill defaults ahead of earlier branches. Map the config validator's field paths to typed, located configuration errors. Keep aliases, inference and implicit-view settings as effective values on the immutable config snapshot. Keep asset, stylesheet, generator and manual-layout data inert. Classify recognized config roots separately from fragments read only via `extends`. [LikeC4 configuration loader](https://github.com/likec4/likec4/blob/v1.60.0/packages/config/src/node/load-config.ts).

**Gate** Legal JSON5 forms produce the validated directory-derived or explicit name and the inherited styles with declaring-file and later-sibling precedence. Malformed, conflicting, cyclic, unreadable, executable and out-of-bound configurations fail at their input location and applicable field. The manifest and root lock entries agree on the exact runtime versions, and the resolved dependency graph matches the baseline.

<a id="T003"></a>
#### T003 — Project identities and installed exclusion matching

**Paths** `src/workspace/registry.ts`, `src/parser/services.ts`, `src/validation/likec4-check.ts`.

**Mechanism** Register validated named configurations on fresh no-filesystem LikeC4 services in LikeC4 config discovery order. Share the existing invocation-local output isolation with registration so that upstream messages cannot pollute CLI reads. Retain the reported IDs, normalized include configuration and `isExcluded(projectId, candidate)` predicates for the canonical project/include roots. Register an internal path-normalized copy of include roots in the same path space as candidate URIs and preserve authored config data in the effective read. T004 applies the ownership and include admission rules to those predicates. Synthesize the inventory entry for implicit `default` separately, with its default filter. Expose exact identity selection and a separate omitted-selection policy. Keep validation's layout routing independent of those registrar defaults.

**Gate** Duplicate names in separate roots get LikeC4's deterministic IDs, including collisions with a suffix-bearing name. Selection of an explicit `default` returns that inventory entry even with a single configured project.

<a id="T004"></a>
#### T004 — Contribution and ownership classification

**Paths** `src/workspace/registry.ts`, `src/workspace/discovery.ts`, `src/cli/files.ts`.

**Mechanism** Union and deduplicate the workspace scan and bounded include scan before classification. Include depth limits discovery and leaves supplied or previously found candidates eligible. For each source determine the nearest physical configured root first. Only its owner may admit or edit that file. Outside every configured root, record include matches before filtering and allow each admitting project a read-only contribution. A matched source excluded by every project has zero contributions. Only a genuinely unclaimed source may enter the implicit project after its filter. Read source text only for files admitted by at least one contribution. Cache scanned directories/source identities and order each admitted set independently.

**Gate** Inventory, admitted physical files, per-project contributions and editable files agree for nested roots, shared contributors, fully excluded include candidates, explicit empty exclusions, deep candidates already scanned and eligible unclaimed files.

<a id="T005"></a>
#### T005 — Project-aware SDK construction

**Paths** `src/workspace/workspace.ts`, `src/index.ts`, `src/mutator/mutator.ts`, `docs/guides/library.md`, `tests/types/project-contract.ts`.

**Mechanism** Add the workspace input and binding API, including typed inventory/effective config reads and exact project selection. Directory and in-memory entry points share the same registry. Feed the caller's virtual root basename and inherited config data by caller path into the naming and loading contract in T002. Keep loading separate from mutator binding so inventory and semantic-only CLI validation can use the source snapshot directly. Parse each admitted physical source once when building the mutator's initial index. Feed the selected project's contributing documents into existing logical, deployment, view, specification and global indexes. Bind each mutator to an independent editable snapshot and use the full loaded source/parse cache for serialization and syntax validation. Preserve existing source-only public type signatures and result shape. Validate new type contracts with the existing compilation entry point.

**Gate** Project-aware binding scopes actual existing SDK reads and syntax checks while admitting provider files to the latter. Legacy source-only callers continue to compile and get their original results.

<a id="T006"></a>
#### T006 — Scoped edit transaction and placement

**Paths** `src/mutator/mutator.ts`, `src/mutator/text-edit.ts`, `src/query/workspace-index.ts`, `docs/guides/write-behavior.md`, `tests/helpers/likec4-model.ts`.

**Mechanism** Split the selected collection used for reads from editable placement. Apply the same write eligibility to implicit placement, explicit file fields, structural destinations and multi-file edit plans, including cascading writes. Use the existing order among eligible files. Establish a staged edit/snapshot seam that validates complete edit groups, reparses changed files only, and restores source, addresses and indexes on rejection. Reuse full snapshot state for incremental edits and new linked-context guards. Use `InvalidWriteError` fields at the public boundary. Extend the existing `expectValidLikeC4` fixture oracle here for positive writes. In compatible cases it takes the fixture's effective sources and project configuration, with membership supplied explicitly by fixtures where needed, and uses the installed upstream services. Keep specification-specific scope differences in the relevant fixture's explicit expectations.

**Gate** Existing operations can edit their normal selected destinations and their positive fixtures pass the supplied `expectValidLikeC4` oracle. Every foreign, shared, excluded or absent edit destination fails on its applicable field without changing the loaded snapshot.

### Link foundations for US-2 and US-3

<a id="T007"></a>
#### T007 — Source occurrence addresses and import declaration traversal

**Paths** `src/workspace/source-address.ts`, `src/query/import-index.ts`, `src/mutator/mutator.ts`, `src/index.ts`, `docs/guides/library.md`, `tests/types/project-address-contract.ts`.

**Mechanism** Define the common import/icon occurrence address type and issue addresses through selected import declaration reads. Traverse the reverse `Imported.prev` chain in source order, preserving written names, project, form and CST bounds. Each JSON-round-trippable address records selected project, canonical file, exact occurrence and a fingerprint of its source content. The edit consumers match those attributes against the current snapshot. Addresses issued by a live instance also carry that instance's file revision for comparison by the issuer. Retain the revision across unrelated file edits and restore it on rollback, so a new revision has a different address even if bytes recur. The content fingerprint supports matching across separate CLI invocations.

**Gate** Import declaration reads preserve both written forms and issue exact occurrence addresses. Issued addresses distinguish neighboring entries and project/file identities. Re-reading after unrelated edits returns the same address and a superseding file revision yields a different address. The existing `tsc -p tests/types` lint step compiles the fixture for the published serializable occurrence address and import declaration read.

<a id="T008"></a>
#### T008 — Import inventories and root targets

**Paths** `src/query/import-index.ts`, `src/query/workspace-index.ts`, `src/mutator/mutator.ts`, `src/index.ts`, `docs/guides/model.md`.

**Mechanism** Link T007 declaration records against an index of all local root declarations per project, allowing cycles without recursive binding. Bind against a unique root model declaration of the exact provider including `default`, with provider file/range and project-qualified identity. Keep unresolved items visible, including unknown, ambiguous, excluded and self targets. Index provider declarations independently of the provider's own imported symbols. Keep import entries separately available per source contribution.

**Gate** Selected declaration reads preserve the two written forms and all their source occurrences. Resolved targets use the provider root identity, and unresolved declarations retain their original spelling.

<a id="T009"></a>
#### T009 — File-scoped logical resolver

**Paths** `src/query/workspace-index.ts`, `src/query/import-index.ts`, `src/query/fqn.ts`, `src/query/query.ts`, `docs/guides/model.md`.

**Mechanism** Extend the existing position-aware resolver with import bindings from the referencing AST's file and current project. Follow local lexical, document and project precedence before the import symbol for a root. For a qualified imported reference, resolve unique descendants inside that provider root using the provider's own index. Track the exact import occurrence as well as the declaration target and expose `@<projectId>.<localFqn>` at resolved API fields. Keep strict structural reference lookup and legacy local resolution behavior. Define a common placement-aware spelling seam for consumers to check a supplied DSL spelling or find one for an identity.

**Gate** Logical references distinguish local scope, file-local imported roots and provider descendants. A root imported in one file confers no access in a different file, and a provider's own imports confer no transitive access.

<a id="T010"></a>
#### T010 — View and global reference contexts

**Paths** `src/query/view-resolver.ts`, `src/query/view-query.ts`, `src/query/globals-query.ts`, `src/query/reference-catalogue.ts`, `docs/guides/view-rules.md`, `docs/guides/dynamic-view-steps.md`.

**Mechanism** Apply T009 to the view and global resolver paths while retaining existing frame, variant and deployment rules. Resolve the `of` target, scoped view frame, predicates/styles, global definitions and references, and dynamic steps including chains and nested flows under the context of the source declaration where each FQN occurs. Preserve written reference text and pass canonical targets into existing filters.

**Gate** Eligible view, dynamic and global reads yield the same project-qualified targets as the upstream links and keep source-site visibility, including when a selected view uses a global definition in another file.

<a id="T011"></a>
#### T011 — Deployment reference contexts

**Paths** `src/query/deployment-resolver.ts`, `src/query/deployment-index.ts`, `src/query/deployment-query.ts`, `docs/guides/deployment.md`.

**Mechanism** Reuse T009 for a deployed instance's logical target and for descent through that target. Keep deployment IDs and the logical FQN component distinct. Resolve existing deployment reference positions with their original endpoint eligibility. A directly imported model element is a logical target and cannot be written as a deployment relationship endpoint.

**Gate** Imported instance targets and their descendants round-trip through deployment reads and filters without conflating local deployment identifiers, logical imported identities or direct relationship endpoint roles.

<a id="T012"></a>
#### T012 — Project-aware prospective reference comparison

**Paths** `src/query/reference-catalogue.ts`, `src/query/reference-snapshot.ts`, `src/query/unmodelled.ts`, `src/mutator/mutator.ts`, `docs/guides/write-behavior.md`.

**Mechanism** Route all project-aware mutation commit points through the staged prospective snapshot from T006. Add modeled import-item entries and record exact bound import and declaration identities at use sites. Key occurrence pairing by contribution, physical file and its surviving CST position, using the existing replacement, removal and transfer rules. Use original-source project, file, range and owning operation field in errors. Apply existing intentional local rewrite/cascade policies only to editable source. Compare unchanged foreign import declarations and uses, and every shared contribution, against their own prospective state. Replace import text-only protection on the project-aware route while retaining unrecovered syntax protection and the legacy flat-path conservative checks.

**Gate** A selected-project mutation cannot break or retarget a surviving bound import, logical reference, view/global reference or deployment reference, including an unchanged shared consumer whose other project context has a different link. Intentional local rewrites allowed by existing policy still work.

### US-2 implementation

<a id="T013"></a>
#### T013 — Import item edits

**Paths** `src/mutator/import-ops.ts`, `src/parser/grammar.ts`, `src/mutator/mutator.ts`, `src/index.ts`, `docs/guides/model.md`.

**Mechanism** Edit individual occurrences with parsed CST tokens, preserving comments, delimiters and line endings. Add in an editable file, create a declaration when needed, and verify generated spelling round-trips to the exact root and project ID in T008. Reject same-file duplicate provider/root or name collisions in either form. Remove by a T007 address match or an exact unique project/name/file selector against the current snapshot. Remove the wrapper when deleting its last item and reuse T012 for live uses, including switches between separate imports of the same declaration. Map errors to the operation field and provide use locations.

**Gate** Adding and removing imports produces valid, source-preserving text in both list forms. An address remains usable after an unrelated file edit. Stale content, a superseded live revision or another project's address rejects on the address field without changing a neighboring item. Duplicate, non-root, missing, ambiguous and in-use changes also reject atomically on the applicable field. Positive outputs meet the successful-write verification gate.

<a id="T014"></a>
#### T014 — Imported element contribution reads

**Paths** `src/query/query.ts`, `src/query/types.ts`, `src/mutator/mutator.ts`, `src/index.ts`, `docs/guides/model.md`.

**Mechanism** Project selected-model lookup and list operations over local elements and the union of resolved imported subtrees. Use provider declarations and provider-local indexes for raw source, own and kind values and provenance. Keep imported records read-only, deduplicate the contribution when several files import it, and expose origin project/file/range separately from the consumer identity and source of the import. The upstream join contributes elements. Relationship, view and deployment filters query selected constructs using those imported endpoint identities.

**Gate** Model reads return eligible provider subtrees with canonical identities and correct source addresses, while foreign definitions outside the imported roots remain outside the selected read model.

<a id="T015"></a>
#### T015 — Imported model relationship endpoints

**Paths** `src/mutator/relationship-ops.ts`, `src/mutator/relationship-selector.ts`, `src/mutator/extend-ops.ts`, `src/mutator/mutator.ts`, `docs/guides/model.md`.

**Mechanism** Thread resolved imported identities through existing relationship filters and selectors, add and supported update/remove. Resolve supplied visible spellings in the intended scope. For a canonical endpoint, try grammar-legal spelling candidates and verify they link to the same identity at the proposed position. Reject an unavailable spelling on the endpoint field. Keep structural model `extend` and declaration changes behind T006.

**Gate** An imported endpoint reported by a relationship read can be passed into the supported relationship operations, and source generation uses a spelling that links to that same endpoint where it is written.

<a id="T016"></a>
#### T016 — Imported targets in view and global edits

**Paths** `src/mutator/mutator.ts`, `src/mutator/write-checks.ts`, `src/mutator/rule-specs.ts`, `src/mutator/global-ops.ts`, `src/mutator/flow-ops.ts`, `docs/guides/views.md`, `docs/guides/view-rules.md`, `docs/guides/dynamic-view-steps.md`.

**Mechanism** Route typed reference fields in view, dynamic and global edits through the T009 spelling seam and the T010 position rules. In authored expressions, check the original reference tokens in their grammar context, keeping syntax and existing expression contracts. Keep flow moves and inherited/scoped contexts covered by T012. Build writes against actual local declaration/placement targets.

**Gate** Eligible imported targets work in declared view, global and nested dynamic-step edits, and a foreign identity without a spelling at the edit site fails on its reference field.

<a id="T017"></a>
#### T017 — Imported targets in deployment edits

**Paths** `src/mutator/mutator.ts`, `src/mutator/deployment-ops.ts`, `src/mutator/write-checks.ts`, `docs/guides/deployment-writes.md`.

**Mechanism** Reuse the T011 resolution context and T009 spelling verification for deployed instance creation and supported retargeting. Apply existing validation for a reference descending through a deployed instance. Keep direct imported model references out of deployment relationship endpoint fields, and preserve scope restrictions for structural deployment writes.

**Gate** Imported instance writes and eligible descendant references pass the same project-aware semantics as the reads, and direct imported model endpoints are rejected on the applicable endpoint field before publication.

### US-3 implementation

<a id="T018"></a>
#### T018 — Physical custom icon inventory

**Paths** `src/query/icon-index.ts`, `src/parser/grammar.ts`, `src/mutator/mutator.ts`, `src/index.ts`, `docs/guides/model.md`.

**Mechanism** Index `LikeC4Lib.icons` from the active physical-source union in source order. Record qualified literal name, file and address with physical declaration provenance. Build a global library local to this workspace from custom declarations and the existing `libraryIconNames()` built-ins. Keep each shared physical declaration once and omit every zero-contribution file. Record grammar-typed `IconProperty.libicon` use occurrences and their resolved identities across active documents. Preserve the precedence of the installed global library for pre-existing duplicates when checking removal and surviving targets.

**Gate** Inventory and icon lookups include loaded custom and built-in icons, exclude inactive sources, and identify a shared physical declaration and its uses without duplicating them across contribution contexts.

<a id="T019"></a>
#### T019 — Custom icon use in existing write surfaces

**Paths** `src/mutator/write-checks.ts`, `src/mutator/mutator.ts`, `src/parser/grammar.ts`, `docs/guides/write-behavior.md`.

**Mechanism** Feed the current T018 icon resolver through existing style/body validation for elements, deployment nodes and instances, specification kinds, views, block styles, predicates and global styles wherever the grammar admits an icon. Recognize only library-token references through that resolver. Use existing URI and `none` parsing and preserve written values. Keep structural eligibility independent of global icon availability.

**Gate** A custom icon declared in a loaded source is accepted at the existing grammar-valid icon surfaces and an absent library icon fails at the specific surface field.

<a id="T020"></a>
#### T020 — Icon declaration edits

**Paths** `src/mutator/icon-ops.ts`, `src/parser/grammar.ts`, `src/mutator/mutator.ts`, `src/index.ts`, `docs/guides/model.md`.

**Mechanism** Validate a single `IconId` grammar token through the existing parser probe approach. Add one declaration to an eligible file and create its block if needed. Reject built-in masking and duplicate custom declarations across the active physical workspace. Remove by a T007 address match or a unique name/file match, preserving unrelated declarations and comments. Re-evaluate T018 resolved uses on the prospective snapshot and reject a surviving lost or retargeted icon at its source location, including foreign use. Check availability on the current source snapshot for the next operation.

**Gate** Icon declaration writes preserve surrounding text, and the same instance can use an icon immediately after adding it. An address remains usable after an unrelated file edit. Stale content, a superseded live revision or another project's address rejects on the address field without changing a neighboring declaration. Ambiguous, duplicate, missing, invalid and referenced inputs also roll back, including an icon used only in another project's source. Positive outputs meet the successful-write verification gate.

### US-4 implementation

<a id="T021"></a>
#### T021 — Project presentation defaults

**Paths** `src/query/style-read.ts`, `src/query/query.ts`, `src/query/view-query.ts`, `src/query/types.ts`, `docs/guides/specification.md`, `docs/guides/views.md`.

**Mechanism** Normalize configured defaults and theme through `LikeC4Styles.from` for project-aware reads, including implicit `default`. Overlay authored kind and own style at the existing merge points after the presentation defaults. Keep the contributed layers separately inspectable. For logical relationships, compute the bidirectional stored tail from the merged kind/own tail, then kind/own head, then the built-in normal arrow. Apply the color, line and head presentation defaults at the getter layer. A configured default head does not override the stored tail. Apply group/view defaults to their respective presentation fields while preserving declared-only view traversal and authored provenance. Retain the legacy source-only branch. [Relation model getters](https://github.com/likec4/likec4/blob/v1.60.0/packages/core/src/model/RelationModel.ts).

**Gate** Project-aware logical, relationship and declared view/group presentation matches the pinned model for configured and built-in defaults, and declared values and source-only results stay available.

<a id="T022"></a>
#### T022 — Source-project icon and technology inference

**Paths** `src/query/style-read.ts`, `src/query/query.ts`, `src/workspace/config.ts`, `docs/guides/specification.md`, `docs/guides/model.md`.

**Mechanism** Apply provider own/kind technology and icon precedence before inference. An unrecognized URI alias contributes no override for inference, while a recognized alias and `none` do. Leave the authored URI string independent of the inference representation. Consult only the source contribution's project alias table, including for a shared file, and apply default-on inference for the four supported families, final `-icon` stripping and LikeC4 capitalization. Present the resulting imported values using the consumer default/theme layer from T021 before the provider style, preserving provider own/kind data and separating the two configurations.

**Gate** Effective technology and authored icon values follow LikeC4 on configured, disabled and implicit scopes, including missing/known alias fallback and imported provider technology displayed with consumer presentation defaults.

<a id="T023"></a>
#### T023 — Deployment effective values

**Paths** `src/query/deployment-query.ts`, `src/query/style-read.ts`, `src/mutator/mutator.ts`, `src/query/types.ts`, `src/workspace/config.ts`, `docs/guides/deployment.md`.

**Mechanism** Thread T021's supported shape, color, border, size, padding, text-size and icon-position defaults through existing node own/kind precedence. Resolve instance inheritance from the effective element including T022 technology and imported origin context. Preserve authored icon and opacity representations and the existing summary/description contract. Before style inheritance, check each authored occurrence of `styles.defaults.padding` and `styles.defaults.text` against the native size tokens. The pinned JSON schema omits both fields. Validate the remaining data against it and restore only these validated settings to the effective snapshot. Report a wrong value against its declaring file and exact config field even if another config shadows it. Merge the validated settings with the established declaring-file precedence.

**Gate** Configured nodes and instances, including imported instances and nodes without own color, report the specified effective values and retain existing written-source and text-property semantics.

### US-5 implementation

<a id="T024"></a>
#### T024 — Isolated language-service workspace adapter

**Paths** `src/validation/likec4-check.ts`, `src/validation/project-workspace.ts`, `src/parser/services.ts`.

**Mechanism** Reuse fresh no-filesystem/no-manual-layout language services and the existing `checkLikeC4` workspace, builder and layout entry points. Project exactly the T004 contributions using disjoint synthetic sibling roots and one fixed-owner virtual document per `(project ID, physical file)` pair. Register named config in the T003 allocation order with no additional include paths and explicit `exclude: []`. Omitting `exclude` activates the language service's default matcher, which validators consult again. Encode user path segments reversibly into a neutral virtual path space and place implicit sources outside named roots. This keeps the loader's original include/exclude decisions authoritative, including in-memory contributions admitted by an explicit empty exclusion list. Use only the captured sources. Preserve original per-project document order, aliases and layout settings. Register the isolated project with the fields accepted by `ProjectsManager`'s pinned JSON schema. Apply the two validated `styles.defaults.padding` and `styles.defaults.text` values to that same registered project's in-memory model style settings before building documents. Keep the copied settings isolated per validation call. Give the fresh `ProjectsManager.ensureProjectId` a typed instance-local override for literal `default` and delegate other IDs. In global `LibIcon` queries through `IndexManager.allElements`, collapse duplicate descriptions from shared-copy URIs to the canonical physical declaration. Keep every provider and distinct custom icon available. Reuse the existing async-local output isolation around the upstream work. [LikeC4 exclusion behavior](https://github.com/likec4/likec4/blob/v1.60.0/packages/language-server/src/workspace/ProjectsManager.ts).

**Gate** Through the adapter used by semantic validation, observe distinct model declarations and located diagnostics supplied by fixture sources. Compare the observed `(project ID, caller file)` contribution set with T004's inventory by giving each fixture contribution a recognizable declaration or diagnostic. An in-memory shared path containing `node_modules` remains active in each named project with `exclude: []` and produces distinct links in the two contexts. A fully excluded candidate produces neither declaration nor diagnostic, and an unclaimed source contributes to `default`. Both named and default providers resolve. Selecting `default` with one named project computes the orphan source's views. T025 owns the final diagnostic records.

<a id="T025"></a>
#### T025 — Semantic validation scope and diagnostics

**Paths** `src/validation/likec4-check.ts`, `src/mutator/mutator.ts`, `src/workspace/workspace.ts`, `src/index.ts`, `docs/guides/library.md`.

**Mechanism** Capture sources, inventory, selected identity and effective config before the first await. Use T024 for a bound project's validation and a workspace-wide entry point. Filter error diagnostics by the reporting contribution, using providers only as context for selected validation. Map virtual URIs to original paths plus project identity and preserve legacy shape on flat validation. For a shared unresolved occurrence, collapse its Langium linker report and any redundant LikeC4 contextual report using the diagnostic classification and source reference site, preserving other errors, projects and occurrences. Compute selected or whole-workspace layout in separate project contexts including `default`, continue after a project layout failure, and honor `layout: false` for each call. The independent language-service run builds its own isolated documents outside the initial SDK parse and indexing pass.

**Gate** Selected and whole-workspace validation report the expected project-qualified shared-file diagnostics for the T024 projection, including an explicit-empty-exclusion contribution. Overlapping calls from independent workspaces that use the same diagnostic file path, and calls spanning an edit on one instance, each report their own snapshot, path, project and layout choice.

<a id="T026"></a>
#### T026 — CLI read and validation routing

**Paths** `src/cli/files.ts`, `src/cli/read-commands.ts`, `src/cli/validate-command.ts`, `src/cli/program.ts`, `docs/guides/cli.md`.

**Mechanism** Use the directory workspace constructor at the normal CLI entry, including config-free inputs. Add `--project` to selected reads and validation, and expose project inventory, effective config, import and library icon read records using the existing text/JSON conventions. Leave inventory whole-workspace. On the semantic-only CLI path, validate the loaded workspace directly and pass the exact project only when supplied. Report physical caller paths and project context in both diagnostic modes without service output in JSON. Preserve existing empty directory behavior and existing readers' argument spellings.

**Gate** Directory CLI reads, inventory and validation honor their selection rules, and both text and JSON distinguish the failing project when two contributing projects read the same file.

<a id="T027"></a>
#### T027 — Physical output mapping and preflight

**Paths** `src/cli/files.ts`, `src/workspace/paths.ts`, `docs/guides/cli.md`.

**Mechanism** Prepare the entire write set from edit eligibility and current source in the common writer. For in-place use changed editable files only. For a separate destination map all editable files, including unchanged files, with their workspace-relative paths. Resolve existing path components and the nearest existing ancestor of new paths, reject escapes, aliases, invalid parent/target types and physically overlapping configured output roots. Check canonical paths and existing physical file identities, including hardlink collisions with all actual inputs, including the batch file when supplied. Classify an explicit output root physically equal to a config-free input as in-place, and a distinct nested config-free root as a copy. A configured overlay requires a physically disjoint explicit output root. Leave config, excluded/foreign/shared DSL and manual layouts outside the write set. Guarantee preparation failures before any directory creation or file write.

**Gate** A prepared write set covers precisely the selected editable sources for its destination mode. Physical collision, escape and configured overlap failures leave input and destination untouched.

<a id="T028"></a>
#### T028 — Common CLI publication path

**Paths** `src/cli/program.ts`, `src/cli/operation-commands.ts`, `src/cli/files.ts`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`.

**Mechanism** Add `--project` to every standalone write and to `apply`. Both call the T003 selection policy used by reads, bind one selected mutator and prepare the T027 write set. Preserve standalone default in-place, existing `apply` destination requirements and explicit-output precedence. Check the complete batch payload before loading mutation targets. Run operations in order on the one mutable instance, map `InvalidWriteError` through the indexed field path in `apply` and retain fields on standalone commands. Prepare the disk write only after successful operation validation and publish success output after write completion.

**Gate** The same `--project` choice selects the intended declaration in both write paths when local names collide, including the exact implicit `default` with one named project. A missing required or unknown selector reports the available identities before writing. A one-operation batch and equivalent standalone command use the same physical output classification and produce identical sources. A later failed operation reports its index and field and leaves both input and destination untouched. Positive outputs meet the successful-write verification gate.

<a id="T029"></a>
#### T029 — Import and icon operation transport

**Paths** `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/operation-commands.ts`, `src/cli/encoding.ts`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`.

**Mechanism** Add strict, typed operation definitions and field encoders for import and icon add/remove using the existing generated standalone CLI table. Decode structured address and unique selectors as explicit alternatives, reject unknown fields and contradictory inputs, and let `runOperation` dispatch to the same library methods. Pass errors and result records through the existing standalone JSON and indexed batch contracts.

**Gate** The four operations are reachable through both CLI paths, share updated state across operations, and reject malformed selectors at their fields. An address from a separate CLI read works against the same file snapshot and fails on the address field when that snapshot has changed. An address for an unchanged file remains usable. A stale address in `apply` reports the operation index and leaves the output unwritten. Positive outputs meet the successful-write verification gate.

### Polish

<a id="T030"></a>
#### T030 — Prepare local 0.16.0 metadata and migration

**Paths** `package.json`, `package-lock.json`, `CHANGELOG.md`, `README.md`, `docs/README.md`, `docs/likec4-coverage.md`, `docs/guides/library.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`.

**Mechanism** Set the package and coverage version to 0.16.0, add the dated English changelog, and update the English usage guides for library/CLI selection, configuration, import/icon operations, overlay application and the breaking read/read-type migration, including config-free CLI defaults. Update the FR-006 grammar coverage rows and the project/config/validation rows. Document the two project-style size fields supported by the mutator's JSON input and the pinned LikeC4 model. State each deliberate scope restriction and its reason in the README and coverage table, including executable configs, workspace paths, asset and manual-layout handling, generated views, root-only imports, foreign and shared write boundaries, and the supported output modes. Prepare the commit locally. Push, tag and publication stay gated on explicit owner instruction.

**Gate** Package, lockfile, coverage and changelog agree at 0.16.0. T002's five exact runtime versions are present in the final package manifest and root lock entry, with the baseline resolved package entries and Node range intact. The docs explain every changed read contract and the supported project and overlay workflows, and the existing coverage check passes.

## Stream and groups

| Stream | Repository | Group | Tasks in order | Group boundary |
| --- | --- | --- | --- | --- |
| `likec4-mutator` | `likec4-mutator` | Workspace input | T001 → T002 → T003 → T004 → T005 → T006 | From file candidates through a scoped mutable instance. |
| `likec4-mutator` | `likec4-mutator` | Reference foundations | T007 → T008 → T009 → T010 → T011 → T012 | From occurrence identity and file-local binding through prospective validation of all references. |
| `likec4-mutator` | `likec4-mutator` | Import operations | T013 → T014 → T015 → T016 → T017 | Consumers of the shared reference seam at each existing query/edit surface. |
| `likec4-mutator` | `likec4-mutator` | Library icons | T018 → T019 → T020 | The physical icon inventory and its existing and new write paths. |
| `likec4-mutator` | `likec4-mutator` | Effective values | T021 → T022 → T023 | Project style, technology and deployment readers. |
| `likec4-mutator` | `likec4-mutator` | Validation and CLI reads | T024 → T025 → T026 | Virtual language-service inputs, result mapping and CLI consumers. |
| `likec4-mutator` | `likec4-mutator` | CLI writes | T027 → T028 → T029 | Physical mapping, common writer and operation transport. |
| `likec4-mutator` | `likec4-mutator` | Local release preparation | T030 | A distinct release-version commit after feature contracts are complete. |

There are 30 planned commits before the test matrix. The delivery target is 20 tasks per wave. Groups are indivisible and the single stream runs in sequence. The first four groups contain 20 tasks. Readiness and attached test work determine the actual wave boundaries.

## Dependencies and build order

Consumers wait for the tasks in their row. The table lists direct prerequisites, with inherited prerequisites following the same chain. The groups above provide the serial execution order within the stream.

| Consumer | Requires | Interface or behavior consumed |
| --- | --- | --- |
| T002 | T001 | Bounded config path and candidate access. |
| T003 | T002 | Validated configuration. |
| T004 | T001, T003 | Canonical candidates and registered matching. |
| T005 | T002, T004 | Configuration naming contract and immutable contribution and selection inventory. |
| T006 | T005 | Bound normal SDK entry point. |
| T007 | T006 | File snapshot and transaction lifetime. |
| T008 | T005, T007 | Physical documents and occurrence addresses. |
| T009 | T008 | Imported symbols and provider-root bindings. |
| T010, T011 | T009 | Position-aware imported resolution and spelling. |
| T012 | T006, T010, T011 | Atomic edits and complete model/view/deployment binding contexts. |
| T013 | T007, T008, T012 | Addressed imports and preservation check. |
| T014 | T008 | Provider roots and import provenance. |
| T015 | T009, T012 | Logical endpoint spelling and mutation guard. |
| T016 | T010, T012 | View/global target resolution and mutation guard. |
| T017 | T011, T012 | Deployment target resolution and mutation guard. |
| T018 | T004, T005, T007 | Active physical sources, bound SDK and addresses. |
| T019 | T018 | Global icon resolution. |
| T020 | T006, T007, T018 | Selection, transaction, occurrence addressing and physical icon-use identity. |
| T021 | T005 | Effective config and read context. |
| T022 | T014, T021 | Provider values and independent presentation context. |
| T023 | T011, T022 | Deployed instance target and effective element values. |
| T024 | T004, T018 | Explicit contribution sets and canonical physical icons. |
| T025 | T005, T024 | SDK call-time sources and isolated upstream check. |
| T026 | T008, T018, T025 | Public declaration and validation contracts. |
| T027 | T001, T004, T006 | Physical input identity, eligibility and editable source state. |
| T028 | T003, T026, T027 | Common project selection, directory workspace entry point and write preparation. |
| T029 | T013, T020, T028 | Library edit contract and CLI operation routing. |
| T030 | T002, T015, T016, T017, T019, T023, T029 | Exact dependency declarations and completed reference/style and CLI contracts. |

## Delivery gates

- First checkpoint after the workspace input and reference foundations. Verify selected SDK lookups, exact `default`, guarded write placement and application-level project/reference isolation. Use the independent builder from T006 and its real source fixtures for compatible multi-project comparisons. For specification-specific differences, use separately stated behavior expectations.
- Second checkpoint after validation and CLI writes. Verify shared contribution diagnostics and link stability, import and icon edits followed by use, effective values, and both output paths. Use the public library and in-process CLI program, with narrow checks through the project's testing section.
- Before local release preparation is accepted, run `npm run lint`, `npm run build`, and the full unit suite, then the changed-code mutation gate. Use commands from the project's testing section for unit and mutation. Verify that the mutation run measured the intended diff and inspect the surviving mutants by behavior. Use independently established expected values for compatible LikeC4 fixtures and explicitly assert the project's scoped differences.

### Successful-write verification

Every successful write output in the affected behavior tests must pass `expectValidLikeC4`, including the existing operation surfaces exercised under project scope. The test invokes the oracle on the resulting effective workspace. A configured overlay is applied to an independent matching workspace fixture with its unchanged config, provider and shared files before validation. In-place writes use the resulting input workspace, config-free copies use their copied source set, and SDK mutations use the resulting source snapshot with the fixture's configuration.

T006 supplies the independent fixture oracle in `tests/helpers/likec4-model.ts` for the earliest writes. It builds directly from fixture inputs with installed LikeC4 services, independently of T024–T025. In the test plan, attach this gate to T006 and T012 for existing project-scoped edits, T013 and T015–T017 for import and reference writes, T019–T020 for icon writes, and T028–T029 for standalone and batch outputs. This is a test-time check that leaves the synchronous write APIs and their existing validation policy intact.

## Risks and rollback

- The language-service adapter depends on pinned behavior. Keep the virtual projection and exact `default` handling together and verify them with the multi-project oracle and shared-source cases.
- Reference comparisons can confuse equal FQNs or shifted neighbors. Preserve occurrence and declaration provenance across staged edits and verify the live-use and stale-address regressions.
- Output safety depends on stable roots and mappings during a CLI invocation. Reject invalid or overlapping mappings before mutation of the filesystem. The preparation gate covers source and mapping validation failures.
- Changes are confined to the library/CLI branch and documentation. Before any publication, roll back dependent commits in reverse order if a gate cannot be met.

## Known residuals

Stage 4 test-plan critique carries these owner-limit items from Stage 3, round 1.

| Item | Class | Verification row |
| --- | --- | --- |
| `ОСТ-3-1` | MAJOR | **Runtime dependency alignment**. Verify the T002 and T030 manifest pins, baseline resolved entries and unchanged Node support through the release diff and existing build. |
| `ОСТ-3-2` | MAJOR | **Shared validation contribution equality and diagnostics**. Use T024 to compare the actual language-service contribution set with T004's inventory, including an in-memory shared file admitted by explicit empty exclusions. Use T025–T026 to verify project-qualified records and the same caller path in selected and whole-workspace modes. Use an eligible on-disk shared path for CLI parity. This is the validation projection portion of `ОСТ-2-2` under SC-008. |
| `ОСТ-3-3` | MAJOR | **Standalone and batch write selection**. Verify T028 in both entry points with same-name declarations, exact `default`, available identities on selector rejection and an untouched destination on failure. |
| `ОСТ-3-4` | MAJOR | **Successful-write validation**. Require `expectValidLikeC4` for each affected write outcome using the fixture's complete effective workspace. Include recomposition of configured overlays in T028–T029 and the other owning tasks in the successful-write gate. |
| `ОСТ-3-5` | MAJOR | **Configuration naming and inheritance precedence**. Verify T002's omitted-name behavior, including T005's equivalent virtual basename, alongside conflicting styles in the declaring file and multiple inherited branches. |

## Requirements traceability

| Requirement | Tasks |
| --- | --- |
| US-1 | T001–T006, T026, T028 |
| US-2 | T007–T017, T029 |
| US-3 | T006, T007, T018–T020, T024, T029 |
| US-4 | T002, T005, T014, T021–T023 |
| US-5 | T005, T006, T012, T024–T030 |
| INV-1 | T003–T005, T008–T012, T014–T017 |
| INV-2 | T001–T006, T013, T020, T027–T028 |
| INV-3 | T008–T013, T015–T017, T018, T020 |
| INV-4 | T001–T004, T021–T024, T027 |
| INV-5 | T006, T007, T012–T013, T020, T025, T027–T029 |
| INV-6 | T005, T009, T012, T021–T023, T025–T026, T030 |
| FR-001 | T001–T003, T005 |
| FR-002 | T001, T003–T004, T024–T025 |
| FR-003 | T001–T002 |
| FR-004 | T002, T018–T024 |
| FR-005 | T006–T007, T013, T020, T027–T029 |
| FR-006 | T002, T030 |
| SC-001 | T001–T005, T008–T009, T026, T028 |
| SC-002 | T001–T003, T005, T026 |
| SC-003 | T007–T017, T024–T025, T029 |
| SC-004 | T018–T020, T024, T029 |
| SC-005 | T002, T021–T023, T026 |
| SC-006 | T003, T006, T013, T020, T024–T030 |
| SC-007 | T007, T013, T020, T028–T029 |
| SC-008 | T004–T006, T008–T012, T018, T024–T028 |
| `ОСТ-2-1` | T004–T006, T018, T024–T027. SC-008 covers the fully excluded candidate and truly unclaimed control. |
| `ОСТ-2-2` | T008–T012 preserve per-project links. T024–T026 cover exact validation projection and project-qualified diagnostics. T027–T029 cover shared output classification under SC-006. |
| `ОСТ-3-1` | T002, T030 |
| `ОСТ-3-2` | T004, T024–T026 |
| `ОСТ-3-3` | T003, T028–T029 |
| `ОСТ-3-4` | T006, T012–T013, T015–T017, T019–T020, T028–T029 |
| `ОСТ-3-5` | T002, T005 |
| Common successful-write verification | T006 supplies `tests/helpers/likec4-model.ts`. T012–T013, T015–T017, T019–T020 and T028–T029 use that fixture oracle. |
| FOR-PLAN import cycles, non-transitivity, same-name providers and source-file visibility | T008–T010, T012–T015, T024–T025 |
| FOR-PLAN existing reference classes and separate global icon resolution | T009–T012, T015–T020, T024 |
