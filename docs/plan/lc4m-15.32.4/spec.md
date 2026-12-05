# Project-aware LikeC4 workspaces

**Date** 2026-12-04 · **Status** Draft · **Task** `lc4m-15.32.4` · **Repository** `likec4-mutator`

## Problem and goal

Version 0.15.0 loads a directory as one model. A local name can become ambiguous when a nested project declares it again, and an import can appear unresolved even when its provider is present. Callers need the file membership and effective values of LikeC4 1.60.0, a way to inspect imported elements and declared icons, and edits that preserve project and reference boundaries.

## Scope

- Discover project membership, read the supported JSON5 config forms, and offer a project-scoped input for the library and CLI.
- Read imports with resolved targets, add and remove import items, and maintain the reference guarantees for existing operations.
- Read, add and remove `likec4lib` icon declarations. Recognize declared icons at all existing library-icon write surfaces.
- Expose the effective configuration and compute the supported style and technology defaults. Report image aliases and implicit-view settings as configuration data. Preserve original URI text. View reads and edits address declared views. Validation can exercise LikeC4's generated views internally.
- Treat the selected workspace as the boundary for filesystem-backed inputs. JSON5 is the supported on-disk configuration format. Encountering an executable LikeC4 project config yields a located unsupported-format error. Configuration files are input data. Source edits target LikeC4 DSL files.

## Scenarios and acceptance

### US-1 — Discover and select a project (P1)

- Given a directory with sibling and nested projects, shared include paths, exclusions, and default-project files, inventory lists each project and its contributing files. Directory and in-memory inputs yield the same project identity and scope for the same sources. A nested configuration defines a separate physical owner and model scope. A file owned by a nested project is available to its parent through an import. Explicit include paths can contribute shared files outside configured project roots as read-only input.
- Given two projects with the same local FQN, an element or deployment read and a write resolve only in the selected project. File-scoped target and placement options respect that selection, including the distinction between shared read input and writable project source. CLI reads, mutations and validation load the same project context.
- Without a selector, zero configured projects select the implicit `default` project, and one configured project selects that project. Several configured projects require an explicit selector for a model-scoped read or write. Inventory includes the implicit `default` project and its contributing files. An explicit selector uses that exact inventory identity, including `default` in a workspace with one configured project. Unknown or missing required selectors report the available identities. Workspace inventory and validation can inspect the whole workspace.
- Given a project with JSON5 comments, trailing commas, an omitted name, and inherited styles, the effective config reports the normalized name and values. Repeated names from different compatible configs receive the deterministic suffixed identities that LikeC4 assigns. A malformed file, invalid value, competing config files in one directory, cyclic `extends`, unsupported executable format, or path outside the permitted workspace yields an error before exports or source writes.

### US-2 — Read and edit imports (P1)

- Given an import in either grammar form, the read retains the declared order, the written project and names, file and stable source addresses. Each resolvable item identifies its provider project, root model element and declaration file. Missing, excluded, or ambiguous targets are visible as unresolved declarations with their original spelling.
- Given an imported root with descendants, references that LikeC4 links through it resolve to `@<projectId>.<localFqn>`. The selected project's local FQNs use their established spelling. An import is visible at the reference's source site. Importing a root grants access to that subtree; imports of the provider are separate. Project reads distinguish editable local definitions from imported contributions and keep foreign and local source locations apart.
- Given a loaded provider and a valid unused root model element name, adding an import yields the same link and model identity as LikeC4. The implicit `default` project is a valid provider for another project. A single write and an equivalent batch produce the same output. Invalid fields, an unknown or self project, a non-root or non-model target, a duplicate import, or an edit that would retarget a surviving reference fails before any write.
- Given a removable item, a removal preserves the other items and unrelated source text, deleting the declaration when the last item is removed. If a reference still relies on the import, the write rejects it with the use location. A provider-side change that would invalidate a surviving foreign import or dependent reference also rejects with the originating file and field. A removal address is scoped by project and file and identifies the exact item against that file's source snapshot. See the removal address rules in Data, failures and boundaries.

### US-3 — Read and edit library icons (P1)

- Given source files that declare library icons, reads expose qualified literal names and declaration addresses in source order. Icon names are visible across the loaded workspace, combining built-in and custom declarations. An in-use declaration is protected even if the consumer belongs to another project. A same-instance batch can consume an icon introduced in an earlier operation.
- Given a valid custom name and an explicit or conventionally selected writable file, add writes a valid declaration, creating the needed block when absent. Remove targets a single declaration and keeps unrelated icon declarations, comments, and formatting. A removal that eliminates the last resolution of an icon in use rejects with locations. A declaration masking a built-in, a duplicate custom name, an invalid literal, a missing or stale target, or a foreign write destination fails before writing. Icon addresses follow the same removal address rules as import items.
- Element and deployment icons, kind styles, and view, block, predicate and global styles accept an in-scope custom library icon wherever their grammar accepts a library icon. URI icon forms, including aliases and relative paths, keep their written value. `none` retains its override semantics.

### US-4 — Read configured style and technology defaults (P1)

- Given configured input, read `styles.defaults` after the JSON style inheritance chain. Overlay configured default fields on the LikeC4 built-in defaults, then apply kind style and own style to the effective logical element. Own style, kind style and project config remain separately inspectable. Logical relationship defaults supply color, line and head. Bidirectional tail follows the stored tail, then the merged style's head, then the built-in normal arrow. Group and view defaults apply to their respective objects.
- Given a missing or empty element technology after own and kind values have been applied, infer technology from the merged icon when inference is enabled. For configured input the omitted setting defaults to enabled, and explicit `false` disables it. Families `aws`, `azure`, `gcp` and `tech` derive the technology by removing a final `-icon` and capitalizing hyphen-separated words. The declared technology and icon stay separately inspectable. Instance inheritance uses the effective element values and retains the deployment contract for summary, description, opacity and icon form.
- Given a provider and consumer with different configured defaults, an imported element carries the provider's declared values, merged kind/own style and inferred technology. Its presentation uses the consumer's configured style and theme defaults before overlaying the provider style. An imported element without own or kind color takes the consumer default color. Selecting the provider directly shows that same declaration with the provider defaults.

### US-5 — Keep edited workspaces valid (P1)

- Given a workspace with local and imported references, semantic validation uses the same project membership, configuration and imports as ordinary operations. Diagnostics identify the actual loaded files. CLI validation without a selector checks the whole workspace, including the implicit project's source and view layout. Explicit selection and an instance bound to a project report diagnostics for contributing files and compute that project's views. Providers supply link context and their own diagnostics appear when their project is validated. Explicit `default` selects the implicit project. Disabling layout still runs language diagnostics. Syntax validation is the standalone check of loaded source text.
- Given a batch that edits declarations and then uses them, later operations see the updated in-memory state. Failure in any operation reports the indexed field and writes no output. Single commands expose the equivalent failing field. Source-preserving operations retain comments, unaffected declarations, indentation and line endings.
- Given an in-place CLI write, changed source paths are limited to the selected project. A separate output directory receives every editable source of the selected project, with original workspace-relative paths. For a project-aware input this is an overlay to apply to a matching workspace that supplies config, provider, and shared files. The config-free output remains a complete source copy. All destinations are checked before writing. An aliased output path that reaches a foreign input, a shared source or configuration file fails even when its spelling lies under the output root.

## Architecture and contracts

| Component | Observable contract |
| --- | --- |
| Workspace input | A caller supplies source files and project input, or a filesystem-backed CLI workspace root. Canonical paths identify one physical source each. Membership and project metadata are computed once for the input and included in diagnostic context. |
| Project registry | Provides the configured name, assigned project identity, relative root, configuration source, ordered contributing files, and effective config. The built-in `default` project handles eligible files outside configured projects. An omitted name uses the directory name and its usual validation. The registry applies LikeC4's project ownership and include/exclude rules within the supplied boundary. |
| Project read and write surface | The selected project fixes the interpretation of local names, placement and declarations for the lifetime of an operation set. Loaded foreign projects supply read context. Existing source-only inputs remain synchronous and remain compatible with existing options and result shapes. |
| Imports | A declaration record preserves the list and form as written. An item address denotes one source occurrence. A resolved target carries the provider identity and source location. Removal and source mutations use resolved identities to check surviving references. |
| Icon declarations | The declaration read reports source spelling and locations. Writes address one occurrence. Resolved custom icon identity follows the installed LikeC4 language service across the loaded documents. |
| Style and technology reads | Preserve own styles, kind contributions, and declared value information. On configured input, the source project's settings govern technology inference, and the selected model's settings govern presentation defaults, including for imported elements. |
| Validation | Uses a call-time snapshot of the sources, membership, selection and effective configuration. Diagnostic names remain caller-facing. Overlapping calls on the same or separate instances are independent. Each run honors its layout selection. |
| CLI and `apply` | Project inventory, config and declaration reads support JSON. Import and icon add/remove use the existing operation and batch conventions, including standalone commands, JSON results, and indexed errors. All mutation payloads are checked before disk writes. |

### Invariants

- **INV-1 — Project identity.** The pair of project identity and local identity distinguishes every cross-project reference. An import names a root of a different loaded project. Names, defaults, and declaration reads remain scoped even when names coincide.
- **INV-2 — Editable source.** A write can change only source in the selected project. A shared input or foreign provider is read context. Each input path is canonicalized and accounted for before any output location is accessed. Includes and inherited config reads use the explicit workspace boundary, including when a path traverses a symlink.
- **INV-3 — Reference stability.** A write cannot silently resolve an existing reference to a different import, declaration, or project. Reject a surviving dependency that cannot be preserved under the existing operation policy. Compare both local and foreign consumers of an affected declaration, with actionable source locations.
- **INV-4 — Config as data.** Projects can be discovered and validated without executing source-supplied code, accessing the network, resolving assets or loading rendered stylesheets. Applying project defaults affects reads and validation only. Config files and manual layout files are outside the DSL edit surface.
- **INV-5 — Atomic in-memory update.** A rejected mutation keeps the same sources, resolved identities and applicable defaults. An equivalent one-operation batch and standalone mutation produce the same source changes. The CLI prepares and validates the write set before applying it.
- **INV-6 — Compatibility.** Existing calls with a source record and no project options retain local identity, legacy effective values, error field semantics, and serialization shape. Project data is additive for configured reads; the documented project-aware CLI changes identify the cases that require a selector or change the set of loaded files.

### Reference and mutation contract

Imported reference reads carry the global identity `@<projectId>.<localFqn>` in resolved FQN fields and preserve the written DSL text where provided today. Selectors that address a reference or relationship endpoint accept these resolved identities. An endpoint supplied for a new edit may be a written reference valid at its placement or an identity with an available spelling at that placement. Generated DSL uses the visible source spelling. When no spelling is available, the operation rejects the reference field before writing.

| Operation surface | Eligibility with imports |
| --- | --- |
| Element lookup and relationship, deployment, or view reference filters | Within the selected model, return matching local or imported contributions. Canonical imported identities can be round-tripped into their corresponding selectors. Declaration source and provenance identify the provider. |
| Add, update, and remove a selected project's model relationship | A visible imported element can be a model endpoint where the installed grammar and language service accept it. Existing selectors can disambiguate imported endpoints and address the resulting relationship. Upstream warnings alone do not fail semantic validation. |
| Add or edit a selected project's view, dynamic step, global predicate or style, and deployed instance | A visible imported target is eligible where LikeC4 accepts that reference. Direct references to imported model elements as deployment relationship endpoints are rejected with the endpoint field. |
| Add child, element or relationship extension, and update, rename, move, or remove a declaration | A structural write destination must be an editable declaration and file of the selected project. A reference that resolves only through an import cannot supply this destination. Selecting the provider permits its normal writes subject to cross-project reference stability. |

### Configuration details

- **FR-001.** Supported discovery names are `likec4.config.json`, `.likec4.config.json`, and `.likec4rc`, interpreted as JSON5. The six recognized JS and TS variants are diagnosed as unsupported. Allow one configuration file per directory so competing configs cannot silently select a different edit target. An empty config uses the directory name. A configured name must be nonempty, differ from `default`, and contain none of `.`, `@`, or `#`. Registered identities preserve LikeC4's stable suffix allocation for repeated names across separate project roots. Configuration errors identify the file and applicable field.
- **FR-002.** Apply the installed include and exclude match rules within the workspace, subject to the separate project boundary in US-1. Named project roots own their files before considering explicit include roots. The nearest configured root determines ownership, even for a file excluded by its owner. Explicit includes contribute eligible shared files outside configured roots and keep them read-only. An include overlapping another configured root cannot make those project-owned files part of the including project's model. The include depth limits additional filesystem discovery only. A supplied file or one already found in the workspace scan is still eligible under the membership rules. Filesystem discovery skips `node_modules`, `.git`, `.svn`, `.yarn`, and `.pnpm` directories for workspace roots and include scans. Independently, the implicit project and an omitted project `exclude` apply the default `**/node_modules/**` filter to model membership. An explicit list controls the project filter, including an empty list.
- **FR-003.** Resolve relative and recursive `extends` within the permitted workspace. Merge the styles section with the declaring file taking precedence; project membership and other settings come from the root config. Preserve cycle and unreadable-file failures as located configuration errors.
- **FR-004.** Normalize configured style defaults for element and relationship reads with LikeC4's precedence. Apply the provider/consumer distinction in US-4. Report `imageAliases` including the implicit `@` → `./images` mapping and any configured replacement. Report `implicitViews` as a config Boolean with default `false`. Resource strings stay as written. The oracle compares custom library icon literals and accounts for LikeC4's normalization of URI icons separately.
- **FR-005.** Source writes support explicit placement within the selected editable set, use established file ordering for defaults, and preserve source text outside the edit. `apply` validation rejects unknown fields and names `mutations[i].<field>`.
- **FR-006.** Align the package, lockfile, coverage metadata and English changelog with 0.16.0. Update the README and guide with project usage, overlay usage and migration for changed reads or read types. Update coverage for `ImportsFromPoject`, `Imported`, `LikeC4Lib`, `LibIcon`, `IconId`, `Uri`, the URI value of `IconProperty`, and project configuration, includes, excludes, styles, inference, aliases, implicit views and semantic validation. Record every deliberate restriction and its reason in README and the coverage table.

## Data, failures and boundaries

- Definitions and references use source file and range information. Relative source names and edit addresses use the caller's workspace convention. An occurrence address selects the read item in its project, file and source snapshot. A change to its file requires a fresh address. Retrying the old address rejects on the address field, even when a neighbor now occupies its old range. Edits to another file leave that address usable. A batch can select a uniquely matching item by its declared name, defining project for imports, and file; ambiguous matches are errors. A stale address in a batch reports its operation index and field.
- Inputs outside the directory boundary, a conflicting real path, and file symlink escapes fail before reading model content from the target or writing it. Configuration-derived paths are data and do not grant additional access. Separate output destinations must stay inside the physical output root, be distinct and leave all actual input paths untouched. CLI commands expect an external process to leave input files and destination mappings stable during an invocation. The pre-write guarantees cover validation, selection, placement and mapping failures.
- Invalid input, unstable links, and malformed or ambiguous project registration leave all in-memory source and indexes usable for the next operation. Configuration reads are per loaded snapshot. A caller can construct a new workspace to pick up disk or config changes.
- Discover and parse each loaded source at most once during the initial inventory/index build; reuse the inventory across command operations. A source edit updates the affected workspace snapshot without reading the filesystem. There is no latency target beyond avoiding redundant scans and repeated parsing of unchanged source for one load.

## Success criteria

| ID | Observable outcome |
| --- | --- |
| SC-001 | Fixtures verify LikeC4 1.60.0 membership where project ownership and contribution agree. Observe nested isolation separately with a child-only element, a colliding local FQN, and an explicit include that overlaps the nested root. Cover scanner exclusions, name suffixes, a deep shared file already found by the workspace scan, and matching in-memory membership. With one configured project and with several, verify selector behavior, `default` inventory and imports. |
| SC-002 | JSON5 config discovery, inherited styles, aliases, technology flags and configuration failures are exercised with exact expected results. Executable configs and paths that leave the workspace fail before evaluating or accessing their target. |
| SC-003 | Both import list forms read correctly. Round-trip an imported endpoint through relationship creation, update and removal. Verify eligible view and instance references, rejected direct imported deployment endpoints and rejected foreign declaration writes. Compare qualified targets to LikeC4. Scope, duplicate, stale and live-use failures preserve the complete input and identify the operation field. |
| SC-004 | Custom library icon add, use and removal succeed through the library and batch as applicable. A live use in another loaded project blocks removal and names the correct source. Compare library icon references to LikeC4 and assert exact written URI values independently. |
| SC-005 | Library reads show the configured effective styles and inferred technology, including bidirectional defaults and disabled inference. An imported element with different consumer/provider defaults uses the consumer color and the provider technology, with declared/own values separately available. |
| SC-006 | Exercise CLI project selection, validation, JSON reads, standalone and batch writes, indexed errors and separate output. A selected validation excludes an unrelated diagnostic, workspace validation includes it, and explicit `default` selects orphan source and views. Apply a separate output to its matching workspace and validate it. Attempting to map output onto a provider or shared input leaves every input unchanged. Version 0.16.0 meets the release and coverage requirements in FR-006. |
| SC-007 | Repeating a removed import or icon address rejects with the address field and leaves the former neighbor intact. An address from another selected project also rejects. Apply reports the stale operation index and leaves the batch output unwritten. |

## Evidence and verification

The [compatibility notes](spikes/likec4-project-behavior.md) identify the published reference for LikeC4 1.60.0 discovery, resolution and defaults. The acceptance fixtures compare the affected values and references to its language services, and exercise the library and CLI with real in-memory and filesystem source inputs. Unit is the project's enabled behavior test level. The final check also includes lint, build, and a mutation run on changed production code.

## Clarifications

- **Which config format?** JSON5 and safe JSON `extends` support the required settings for unfamiliar project trees. The loader reports executable configs with the file path instead of using them as trusted code.
- **How is scope selected?** Model reads and writes work in one project per operation set. An explicit selector addresses a listed identity, including the implicit `default` project. Repeated names across roots use LikeC4's registered identities. Competing config files in one folder produce a diagnostic so the write target remains explicit.
- **What can a parent model see?** Use the nearest configured root as the ownership and model boundary. A nested project's elements become visible by import. Included sources outside configured roots can serve as read-only shared input.
- **How do I use separate output?** Overlay the selected project's exported source tree on the matching workspace to supply its original config and providers. Config-free projects can open their output directory directly.
- **What is an effective value?** The project's configured defaults and the installed LikeC4 precedence determine effective values. Declared contents, including a written icon or technology, remain available for editing and provenance.

## Work areas

1. Project input, normalization, membership and CLI selection.
2. File-scoped import resolution, identity and reference safety.
3. Import and library icon read and write operations.
4. Configured effective values and semantic validation.
5. CLI parity, verification, guides and release preparation.

## FOR-PLAN backlog

- Exercise cyclic and non-transitive import fixtures, including same-name symbols in different provider projects and source-file visibility.
- Cover all existing modeled reference classes that can see an import, including view, dynamic, global, and deployment references. Keep global custom-icon resolution distinct from project-scoped declaration ownership.
