# Project-aware LikeC4 workspaces

**Date** 2026-12-04 · **Status** Draft · **Task** `lc4m-15.32.4` · **Repository** `likec4-mutator`

## Problem and goal

Version 0.15.0 loads a directory as one model. A local name can become ambiguous when a nested project declares it again, and an import can appear unresolved even when its provider is present. Callers need the file membership and effective values of LikeC4 1.60.0, a way to inspect imported elements and declared icons, and edits that preserve project and reference boundaries.

## Scope

- Discover project membership, read the supported JSON5 config forms, and offer a project-scoped input for the library and CLI.
- Read imports with resolved targets, add and remove import items, and maintain the reference guarantees for existing operations.
- Read, add and remove `likec4lib` icon declarations. Recognize declared icons at all existing library-icon write surfaces.
- Expose the effective configuration and compute the supported style and technology defaults. Report image aliases and implicit-view settings as configuration data. The original URI remains available as written, and explicit views remain the editable view surface.
- Treat the selected workspace as the boundary for filesystem-backed inputs. JSON5 is the supported on-disk configuration format. Encountering an executable LikeC4 project config yields a located unsupported-format error. Configuration files are input data. Source edits target LikeC4 DSL files.

## Scenarios and acceptance

### US-1 — Discover and select a project (P1)

- Given a directory with sibling and nested projects, shared include paths, exclusions, and default-project files, inventory lists each project and its contributing files. The same root and input always produce the same membership. Directory and in-memory inputs support the same project identity and scope for the provided files.
- Given two projects with the same local FQN, an element or deployment read and a write resolve only in the selected project. File-scoped target and placement options respect that selection, including the distinction between shared read input and writable project source. CLI reads, mutations and validation load the same project context.
- Given zero configured projects or a single project, ordinary queries can run without spelling a selector. Given several named projects, the CLI requires the name for a model-scoped read or write and reports the known names when the choice is missing or unknown. Workspace inventory and validation can inspect the whole workspace.
- Given a project with JSON5 comments, trailing commas, an omitted name, and inherited styles, the effective config reports the normalized name and values. A malformed file, invalid value, duplicate configured name, competing config files in one directory, cyclic `extends`, unsupported executable format, or path outside the permitted workspace yields an error before exports or source writes.

### US-2 — Read and edit imports (P1)

- Given an import in either grammar form, the read retains the declared order, the written project and names, file and stable source addresses. Each resolvable item identifies its provider project, top-level target and declaration file. Missing, excluded, or ambiguous targets are visible as unresolved declarations with their original spelling.
- Given an imported root with descendants, references that LikeC4 links through it resolve to the canonical project-qualified identities. Local elements without a project prefix keep their established FQNs. An imported element becomes available only through an import visible at the reference's source site. Reading a selected project distinguishes local definitions from imported contributions and keeps foreign and local source locations apart.
- Given a loaded provider and a valid unused top-level import name, adding an import yields the same link and model identity as LikeC4. A single write and an equivalent batch produce the same output. Invalid fields, an unknown or self project, missing or nested provider target, a duplicate import, or an edit that would retarget a surviving reference fails before any write.
- Given a removable item, a removal preserves the other items and unrelated source text, deleting the declaration when the last item is removed. If a reference still relies on the import, the write rejects it with the use location. A provider-side change that would invalidate a surviving foreign import or dependent reference also rejects with the originating file and field.

### US-3 — Read and edit library icons (P1)

- Given source files that declare library icons, reads expose qualified literal names and declaration addresses in source order. Icon validation follows LikeC4's visibility for the loaded workspace, combining built-in and custom declarations. A same-instance batch can consume an icon introduced in an earlier operation.
- Given a valid custom name and an explicit or conventionally selected writable file, add writes a valid declaration, creating the needed block when absent. Remove targets a single declaration and keeps unrelated icon declarations, comments, and formatting. A removal that eliminates the last resolution of an icon in use rejects with locations. A declaration masking a built-in, a duplicate custom name, an invalid literal, a missing or stale target, or a foreign write destination fails before writing.
- Element and deployment icons, kind styles, and view, block, predicate and global styles accept an in-scope custom library icon wherever their grammar accepts a library icon. URI icon forms and literal `none` retain their respective semantics.

### US-4 — Read configured style and technology defaults (P1)

- Given a configured project, read `styles.defaults` after applying the JSON style inheritance chain. The own and kind style remain separately inspectable. Effective style layers use the configured element and relationship defaults in the same precedence as LikeC4, including partial overrides and bidirectional relationships.
- Given a missing or empty element technology, derive the effective value from the resolved style icon when the project enables inference. Explicit value and kind default precedence match LikeC4. Icons outside LikeC4's technology families leave the value absent. The reader preserves the declared technology and icon separately. A deployment instance continues to inherit its effective element values according to the deployment contract.
- Given two projects using different style or technology settings, switching selection switches the effective defaults. Reading a foreign element contribution uses its provider's settings. Changing one project's source does not recompute it against another project's config.

### US-5 — Keep edited workspaces valid (P1)

- Given a workspace with local and imported references, semantic validation uses the same project membership, configuration and imports as the directory loader and library. Diagnostics identify the actual loaded files. Whole-workspace validation includes all applicable projects. Syntax validation remains a standalone check of loaded source text.
- Given a batch that edits declarations and then uses them, later operations see the updated in-memory state. Failure in any operation reports the indexed field and writes no output. Single commands expose the equivalent failing field. Source-preserving operations retain comments, unaffected declarations, indentation and line endings.
- Given an in-place CLI write, changed source paths are limited to the selected project. Given a separate output directory, source paths preserve their workspace-relative names. Read-only provider files, shared inputs and configuration files are excluded from the write set. A write with an invalid placement is rejected before creating or rewriting any file.

## Architecture and contracts

| Component | Observable contract |
| --- | --- |
| Workspace input | A caller supplies source files and project input, or a filesystem-backed CLI workspace root. Canonical paths identify one physical source each. Membership and project metadata are computed once for the input and included in diagnostic context. |
| Project registry | Provides the project name, relative root, configuration source, ordered contributing files, and effective config. The built-in default project handles eligible files outside configured projects. A config without a name uses its directory name. The registry applies LikeC4's project ownership and include/exclude rules within the supplied boundary. |
| Project read and write surface | The selected project fixes the interpretation of local names, placement and declarations for the lifetime of an operation set. Loaded foreign projects supply read context. Existing source-only inputs remain synchronous and remain compatible with existing options and result shapes. |
| Imports | A declaration record preserves the list and form as written. An item address denotes one source occurrence. A resolved target carries the provider identity and source location. Removal and source mutations use resolved identities to check surviving references. |
| Icon declarations | The declaration read reports source spelling and locations. Writes address one occurrence. Resolved custom icon identity follows the installed LikeC4 language service across the loaded documents. |
| Style and technology reads | Preserve own styles, kind contributions, and declared value information. Apply project style defaults and icon-derived technology at the effective-value layer for configured input. |
| Validation | Uses a snapshot of the sources and project description at call time. Diagnostic file names remain caller-facing. A read or write in another instance cannot change the result of that snapshot. |
| CLI and `apply` | Project inventory, config and declaration reads support JSON. Import and icon add/remove use the existing operation and batch conventions, including standalone commands, JSON results, and indexed errors. All mutation payloads are checked before disk writes. |

### Invariants

- **INV-1 — Project identity.** The pair of project identity and local identity distinguishes every cross-project reference. An import names a root of a different loaded project. Names, defaults, and declaration reads remain scoped even when names coincide.
- **INV-2 — Editable source.** A write can change only source in the selected project. A shared input or foreign provider is read context. Each input path is canonicalized and accounted for before any output location is accessed. Includes and inherited config reads use the explicit workspace boundary, including when a path traverses a symlink.
- **INV-3 — Reference stability.** A write cannot silently resolve an existing reference to a different import, declaration, or project. Reject a surviving dependency that cannot be preserved under the existing operation policy. Compare both local and foreign consumers of an affected declaration, with actionable source locations.
- **INV-4 — Config as data.** Projects can be discovered and validated without executing source-supplied code, accessing the network, resolving assets or loading rendered stylesheets. Applying project defaults affects reads and validation only. Config files and manual layout files are outside the DSL edit surface.
- **INV-5 — Atomic in-memory update.** A rejected mutation keeps the same sources, resolved identities and applicable defaults. An equivalent one-operation batch and standalone mutation produce the same source changes. The CLI prepares and validates the write set before applying it.
- **INV-6 — Compatibility.** Existing calls with a source record and no project options retain local identity, legacy effective values, error field semantics, and serialization shape. Project data is additive for configured reads; the documented project-aware CLI changes identify the cases that require a selector or change the set of loaded files.

### Configuration details

- **FR-001.** Supported discovery names are `likec4.config.json`, `.likec4.config.json`, and `.likec4rc`, interpreted as JSON5. The six recognized JS and TS variants are diagnosed as unsupported. Empty valid config input uses the directory name. Validate the fields used for membership and effective values and return file and field context for a failure. Unknown presentation settings may be exposed as data where supported by LikeC4.
- **FR-002.** Match the installed project's include and exclude behavior within the workspace. Support nested roots, the supported include shapes and scan depth, default exclusions, explicit exclusions, shared include roots and deterministic ownership. Distinguish intentionally shared read input from project-owned source for writes. An ambiguous ownership that could affect a write must be reported before the edit.
- **FR-003.** Resolve relative and recursive `extends` within the permitted workspace. Merge the styles section with the declaring file taking precedence; project membership and other settings come from the root config. Preserve cycle and unreadable-file failures as located configuration errors.
- **FR-004.** Normalize configured style defaults for element and relationship reads with LikeC4's precedence. Technology defaults derive only on the relevant missing or empty effective values and follow installed LikeC4's icon families. The configuration read reports `imageAliases` and `implicitViews`, with scope documented in the guide and coverage table.
- **FR-005.** Source writes support explicit placement within the selected editable set, use established file ordering for defaults, and preserve source text outside the edit. `apply` validation rejects unknown fields and names `mutations[i].<field>`.
- **FR-006.** Version 0.16.0 has an English changelog entry, project usage and migration guidance, and updated coverage rows for imports, imported names, `likec4lib`, `LibIcon`, associated icon writes, project config, includes, excludes, styles, inference, aliases, implicit views and semantic validation. Every supported or restricted dimension carries a reason in the coverage table.

## Data, failures and boundaries

- Definitions and references use source file and range information. Relative source names and edit addresses use the caller's workspace convention. Duplicate names, stale addresses, and reference conflicts use the corresponding typed write error and field, with locations when applicable.
- Inputs outside the directory boundary, a conflicting real path, and file symlink escapes fail before reading model content from the target or writing it. Configuration-derived paths are data and do not grant additional access. A separate output directory undergoes the same containment check for the mapped source paths.
- Invalid input, unstable links, and malformed or ambiguous project registration leave all in-memory source and indexes usable for the next operation. Configuration reads are per loaded snapshot. A caller can construct a new workspace to pick up disk or config changes.
- Discover and parse each loaded source at most once during the initial inventory/index build; reuse the inventory across command operations. A source edit updates the affected workspace snapshot without reading the filesystem. There is no latency target beyond avoiding redundant scans and repeated parsing of unchanged source for one load.

## Success criteria

| ID | Observable outcome |
| --- | --- |
| SC-001 | A fixture with nested and sibling projects, exclusions and a shared input yields the same member files and separation as the LikeC4 1.60.0 language service. An element with a colliding name is read and edited in the selected project. |
| SC-002 | JSON5 config discovery, inherited styles, aliases, technology flags and configuration failures are exercised with exact expected results. Executable configs and paths that leave the workspace fail before evaluating or accessing their target. |
| SC-003 | Both import list forms read correctly. A written import can be used from a relationship or view, and its target and computed values agree with LikeC4. Scope, duplicate, stale and live-use failures preserve the complete input. |
| SC-004 | Custom library icon add, use and removal succeed through the library and batch as applicable. An in-scope live use blocks the removal and names the correct source. The affected render inputs agree with the installed LikeC4 language service. |
| SC-005 | Library reads show the configured effective styles and inferred technology, including precedence, provider values and disabled inference. Declared and own values still let callers distinguish provenance. |
| SC-006 | CLI project selection, validation, JSON reads, standalone writes, batch writes, complete failure, and output placement are exercised through normal entry points. Version 0.16.0 includes the user-facing changes in the guides, changelog and coverage table. |

## Evidence and verification

The [compatibility notes](spikes/likec4-project-behavior.md) identify the published reference for LikeC4 1.60.0 discovery, resolution and defaults. The acceptance fixtures compare the affected values and references to its language services, and exercise the library and CLI with real in-memory and filesystem source inputs. Unit is the project's enabled behavior test level. The final check also includes lint, build, and a mutation run on changed production code.

## Clarifications

- **Which config format?** JSON5 and safe JSON `extends` support the required settings for unfamiliar project trees. The loader reports executable configs with the file path instead of using them as trusted code.
- **How is scope selected?** Model reads and writes work in one project per operation set. Loaded providers are available to the linker, and a write that would break their surviving references is rejected under the reference policy.
- **What is an effective value?** The project's configured defaults and the installed LikeC4 precedence determine effective values. Declared contents, including a written icon or technology, remain available for editing and provenance.

## Work areas

1. Project input, normalization, membership and CLI selection.
2. File-scoped import resolution, identity and reference safety.
3. Import and library icon read and write operations.
4. Configured effective values and semantic validation.
5. CLI parity, verification, guides and release preparation.

## FOR-PLAN backlog
