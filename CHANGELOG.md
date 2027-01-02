# Changelog

## [Unreleased]

## [0.28.2] - 2027-01-02

### Fixed

- Flat `validateModel()` selects the same first custom icon declaration as the library icon reads, including for a name shared with a built-in. It uses LikeC4's hierarchical natural source order regardless of input order. (lc4m-69, lc4m-69.1)
- `renameTag`, `removeTag` and `removeBlock` of a specification block recognize tag references with spaces, line breaks or comments after `#`, such as `# /* keep */ hot`. Renaming preserves the text between `#` and the name. Removing a referenced tag or its specification block returns `ReferencedRemovalError` with the locations of the references. This applies to the SDK, CLI and `apply`. [Renaming and removing kinds and tags](docs/guides/specification.md#renaming-and-removing-kinds-and-tags) (lc4m-71)

## [0.28.1] - 2026-12-31

### Fixed

- `getView`, `listViews` and `getGlobals`, and `get-view`, `list-views` and `get-globals` in the CLI, no longer fail with an internal `TypeError` on a rule the parser recovered without an operand. A relation without its element (`include ->`) reads with an empty reference `text` and a `null` `target`, a `not` without its operand is left out of `where`, and the other rules and views read as before. A `where` patch of such an item by `updateViewRuleItem` or `updateGlobalRuleItem`, which failed with the same internal error, is now refused with an `InvalidWriteError` on `patch.where` (`--patch.where` in the commands, `mutations[i].patch.where` in `apply`); as before, nothing is written. [Reading view rules](docs/guides/view-rules.md#reading-view-rules) (lc4m-61, lc4m-61.2.2.1, lc4m-61.2.2.2)

## [0.28.0] - 2026-12-31

### Fixed

- `addImport` without `into` now rejects changes to existing reference bindings, including when an imported root would redirect a local reference inside a `view of`. The error identifies `name` and the original reference location. Sources and current addresses are preserved on refusal. (lc4m-68)

## [0.27.0] - 2026-12-17

### Added

- Read and edit metadata as written, block by block and occurrence by occurrence. `getMetadataSource(owner)` and `get-metadata-source --owner <json>` list every `metadata { … }` block of one owner's own body with its number, range and whether LikeC4 reads it, each attribute with its key, occurrence, range, decoded value and form, and the effective metadata of every construct the blocks contribute to (`MetadataSourceInfo`); the read works on read-only files and files with syntax errors. `editMetadataOccurrence(owner, edit)`, the `apply` operation `editMetadataOccurrence` and `edit-metadata-occurrence --owner <json> --edit <json>` edit one occurrence or key of a selected block, a later block LikeC4 ignores included: `set` replaces it, `remove` deletes it and keeps its trailing comments and the block, `insert` adds an occurrence at the end of the block or next to an attribute. `grouping` keeps the attribute's form (`preserve`) or writes one array literal (`array`) or one attribute per value (`repeat`); Booleans stay bare and text stays text. The result names the changed files, the block and whether LikeC4 reads it, and every subject's whole effective metadata before and after the edit (`MetadataOccurrenceResult`). The owner (`MetadataOwner`, one key of `element`, `elementExtend`, `relationship`, `relationshipExtend`, `deploymentNode`, `deploymentExtend`, `deploymentInstance`, `deploymentRelationship`) is selected as its update selects it, and a write is checked as that update checks it. Refusals name `owner…` or `edit…` (`mutations[i].` in `apply`, `--owner…` and `--edit…` in the commands) and keep the selector's and the update's own errors; the new ones are a `MetadataOccurrenceError` (exported, an `InvalidWriteError`) with a `reason` — `invalid-owner`, `owner-not-found`, `unusable-file`, `invalid-edit`, `block-out-of-range`, `key-not-found`, `occurrence-out-of-range`, `position-not-found`, `grouping-required`, `not-representable` — printed as `[<reason>]` with its related locations. The `construct` union of the exported `RelatedConstruct` gains `metadata-block` and `metadata-attribute`: an exhaustive switch over it needs two new branches. (lc4m-15.79)

### Changed

- Metadata and tag updates keep the written form of surviving constructs. A replaced metadata value keeps the attribute's `:`, `;`, its comments and the comments of the array positions that stay; a removed key keeps its trailing comment on a line of its own; a first `metadata { }` block stays while a later block of the body remains, so LikeC4 keeps reading the same block. An instance that copies its element's metadata on its first metadata update copies each attribute in its written form, with its separators and the comments of the copied values, and keeps the separators and comments of its own empty attributes. A tag update states the order LikeC4 reads the list (groups from the last comma group to the first): each written position takes the tag of its index and keeps its comma, line and comments, `tags: []` keeps the list's trailing comment, and a kind's tags are edited in place instead of rewritten as one line. `declared`, `extendedBy[].tags` and kind tags in the specification read report the source order, which can differ from the requested one for a list with several groups. This covers element, relationship, extension, kind, view and deployment updates and extension merges. Two extension merge results change: tags merged into a list with several groups now read last, and a merge into a list ending with `;` now succeeds instead of being refused. A tag written with a comment or a line break after its `#` (`# /* keep */ old`) now reads by its name, `old`, as LikeC4 reads it, in the effective, `declared` and `extendedBy` reads; it was read with the comment or the line break. Because edited files keep more of their text, read every address of an affected file again after a write: positions can name another construct, and content-bound addresses (import and icon fingerprints, live source revisions) change with any change of the file's text, while a full no-op, such as a tag list already in the requested order, now keeps them valid. (lc4m-15.81)

- One link check for every library write that accepts links. `addElement`, `updateElement`, `addRelationship`, `updateRelationship`, `addDeploymentNode`, `updateDeploymentNode`, `addDeploymentInstance`, `updateDeploymentInstance`, `addDeploymentRelationship`, `updateDeploymentRelationship` and `addDeploymentExtend` now throw an `InvalidWriteError` on `links[i].url` for a malformed link URL, with the message `Invalid links[i].url: "<url>" is not a link URL: expected …` that views, kinds and extensions give, instead of the `Error` `Invalid link URL "<url>": expected …`, and before anything changes. Every write that accepts links, kinds, extensions and views included, now rejects a faulty link in the library: links that are not an array, `null` included (`links`); a position without a link object, an empty position of a sparse array included, or a missing, empty or non-string URL (`links[i].url`); a label that is not a string, `null`, `false` and `0` included (`links[i].label`). `links: undefined` and `label: undefined` count as omitted. Library calls that held such a link and were accepted before are now refused: a falsy non-string label written as no label, a non-string URL written as text, `links: null` written as no links by `addKind`, `addElementExtend` and `addRelationshipExtend`, accepted by `updateKind` on a kind without a body, or clearing the links an `extend` block of another file gives an element in `updateElement`. `addDeploymentExtend` with `links: null` as its only contribution was already refused, for lack of a contribution on `tags`; it is now refused on `links`. A caller catching `Error` still catches every rejection; a caller matching the old message text sees the new one. `apply` and the standalone commands report the malformed URL of these eleven operations as `mutations[k].links[i].url` / `--links[i].url` while the input is validated, before the source is loaded (also when the `--dir` directory does not exist), as for views, kinds and extensions; in `apply` it now wins over a failure an earlier mutation would meet only when it runs, and the message names the mutation path. Exit codes do not change. The accepted URLs and the text written for them do not change. (lc4m-15.78)

## [0.26.0] - 2026-12-16

### Added

- Remove a custom color with a replacement or cascade, reporting each removed use and preserving its owner. (lc4m-15.37, lc4m-15.86.2.4.4)

- Rename a custom color and all typed uses with `renameColor` in the library or batch, or `rename-color` in the CLI. (lc4m-15.37, lc4m-15.86.2.4.2)

- Select a views block when adding, updating or moving a view, including moves between blocks with the same folder. (lc4m-15.35, lc4m-15.86.2.3.9)

- Place root deployment nodes, top-level relationships and root moves in an existing deployment block. (lc4m-15.35, lc4m-15.86.2.3.8)

- Target a model or deployment block when adding an extension. (lc4m-15.35, lc4m-15.86.2.3.7)

- Choose the model block for root elements, top-level relationships and moves to the root. (lc4m-15.35, lc4m-15.86.2.3.6)

- Select the destination block of a kind, tag, color or global definition. (lc4m-15.35, lc4m-15.86.2.3.5)

- Remove a top-level block with dependency checks across projects in the library, CLI and batches. (lc4m-15.35, lc4m-15.86.2.3.3)

- Append an empty block and obtain its address with `addBlock`, `add-block` or a batch. (lc4m-15.35, lc4m-15.86.2.3.2)

- List [top-level blocks](docs/guides/write-behavior.md#block-occurrences) with their addresses and source ranges using `listBlocks` or `list-blocks`. (lc4m-15.35, lc4m-15.86.2.3.1)

### Changed

- Reset every style block of an element or deployment node kind with `updateKind` and `style: null` or `update-kind --unset-style`. (lc4m-15.36, lc4m-15.86.2.4.1)

## [0.25.0] - 2026-12-15

### Added

- Directory loading reports LikeC4's `include.fileThreshold` warning in `LikeC4Workspace.warnings` and prints one line per warning on CLI stderr. [Include file threshold warnings](docs/guides/library.md#include-file-threshold-warnings) (lc4m-15.75, lc4m-15.75.2.2.1, lc4m-15.75.2.2.2, lc4m-15.75.2.2.3)
- Append a provider root to an addressed bare or braced import declaration through the SDK, CLI or batch. The declaration keeps its form, comments and terminators. [Imports](docs/guides/model.md#imports) (lc4m-15.72, lc4m-67.2.2.1, lc4m-67.2.2.3, lc4m-67.2.3.1, lc4m-67.2.3.8)
- Replace one import occurrence's root or provider with `updateImport`, `update-import` or a batch operation. Provider changes preserve the full relative paths of bound references and the receivers of unchanged relationship extensions. [Replacing an import](docs/guides/model.md#replacing-an-import) (lc4m-15.73, lc4m-67.2.2.1, lc4m-67.2.2.3, lc4m-67.2.3.2, lc4m-67.2.3.3, lc4m-67.2.3.8)
- Rename a custom library icon and all its bound references with `renameLibraryIcon`, `rename-library-icon` or a batch operation. [Renaming a library icon](docs/guides/model.md#renaming-a-library-icon) (lc4m-15.74, lc4m-15.74.2.2.1, lc4m-15.74.2.2.3, lc4m-15.74.2.2.4)

### Fixed

- Library icon reads and removal protection now resolve duplicate declarations in LikeC4 source order, including POSIX file names containing a literal backslash. [Library icons](docs/guides/model.md#library-icons) (lc4m-15.74, lc4m-15.74.2.2.2)
- A write that passes the earlier refusals and selects a view by a non-empty id without an authored declaration in the selected project is now refused with `generated-views-unavailable` instead of `generated-view` or "no such view" when the sources it sees hold a deployment relationship that steps through a local instance into an imported descendant and that LikeC4 keeps in the model (both deployment ends in the model). LikeC4 1.60.0 cannot compute that project's model, as validation and the generated-view reads already report. [Writes by a generated id](docs/guides/views.md#writes-by-a-generated-id) (lc4m-15.76, lc4m-15.76.2.2.1, lc4m-15.76.2.2.3)

## [0.24.0] - 2026-12-14

### Added

- Move an authored alternative branch or try handler within its dynamic view through the SDK (`moveViewFlowPart`), CLI (`move-view-flow-part`) or batch. The moved part keeps its comments and original LF or CRLF line endings. The result reports any emptied containers at their original paths. [Moving branches and handlers](docs/guides/dynamic-view-steps.md#moving-branches-and-handlers) (lc4m-15.71, lc4m-66.2.4.1, lc4m-66.2.4.2, lc4m-66.2.4.3, lc4m-66.2.4.4, lc4m-66.2.4.5, lc4m-66.2.4.6)
- Create dynamic chains with `addViewChain` and inside authored flow bodies. Insert and remove individual hops with `addViewChainSegment` and `removeViewChainSegment` through the SDK, CLI and batch. Hop edits keep the surrounding text, surviving bindings, and the surviving hops' computed directions. [Writing chains](docs/guides/dynamic-view-steps.md#writing-chains) (lc4m-15.70, lc4m-66.2.3.1, lc4m-66.2.3.2, lc4m-66.2.3.3, lc4m-66.2.3.5, lc4m-66.2.3.6)
- Create a dynamic view and its initial steps, chains and flows in one atomic `addView` call, CLI `add-view --steps` command or batch operation. [Adding views](docs/guides/views.md#adding-views) (lc4m-15.80, lc4m-66.2.3.4, lc4m-66.2.3.5, lc4m-66.2.3.6)

## [0.23.0] - 2026-12-14

### Added

- Add, replace and remove one item of an `include` or `exclude` rule of a view, at any depth, or of a predicate group or dynamic predicate group, through the SDK (`addViewRuleItem`, `updateViewRuleItem`, `removeViewRuleItem`, `addGlobalRuleItem`, `updateGlobalRuleItem`, `removeGlobalRuleItem`), CLI (`add-view-rule-item`, …) or batch. Items are addressed by their read index; list edits keep the comments of the other items, an authored trailing comma and empty positions; every new item is checked as an item of a new rule at that place, and a container in a file that is not editable is rejected on `rule` / `name` or `address` before any other address. [Writing rule items](docs/guides/view-rules.md#writing-rule-items) (lc4m-15.65, lc4m-64.2.2.1, lc4m-64.2.2.2, lc4m-64.2.2.3, lc4m-64.2.3.3, lc4m-64.2.3.10)
- Patch an `autoLayout` rule with `updateViewRule` (`patch.kind: 'autoLayout'`, SDK, CLI and batch): `direction`, `rankSep`, `nodeSep` and `routing` replaced, `null` removing the last three, in grammar order with comments and the rule's position kept; the other rule updates do not take the kind, and `updateView({ autoLayout })` is unchanged. [Patching autoLayout](docs/guides/view-rules.md#patching-autolayout) (lc4m-15.69, lc4m-64.2.5.2)
- Write a `group` title with line breaks through `addViewRule`, `replaceViewRule` and the `group` patch of `updateViewRule` (SDK, CLI and batch): it is written as one literal with exactly the given line breaks and tabs, in LF and CRLF files, and read as LikeC4 shows it. [Multi-line group titles](docs/guides/view-rules.md#multi-line-group-titles) (lc4m-15.64, lc4m-64.2.5.1)
- Edit the `where` condition of a rule item through `updateViewRuleItem` / `updateGlobalRuleItem` with `patch.where`: set, replace or remove the whole condition, or replace, remove or add one node by the read's path, or patch a leaf's operator and value; one connector of the operand's own written group goes with a removed operand, and parentheses are added only where the meaning needs them. [Writing rule items](docs/guides/view-rules.md#writing-rule-items) (lc4m-15.66, lc4m-64.2.2.1, lc4m-64.2.2.2, lc4m-64.2.3.1, lc4m-64.2.3.3, lc4m-64.2.3.10)
- Add, replace and remove one target of a view's `style` or `rank` rule, of a shared style of a `views` block, of a global style or of a style of a style group, through the SDK (`addViewRuleTarget`, `updateViewRuleTarget`, `removeViewRuleTarget`, `addViewsBlockStyleTarget`, `updateViewsBlockStyleTarget`, `removeViewsBlockStyleTarget`, `addGlobalTarget`, `updateGlobalTarget`, `removeGlobalTarget`), CLI (`add-view-rule-target`, …, `--at '{}'` for a global style) or batch. Targets are addressed by their read index; list edits keep the other targets' comments, an authored trailing comma and empty positions; the written target is checked as one target at its place, a `rank same` on the final list, and a container in a file that is not editable is rejected on `rule` / `name`, `address` or `block.file` before any other address. [Writing rule targets](docs/guides/view-rules.md#writing-rule-targets) (lc4m-15.67, lc4m-64.2.2.1, lc4m-64.2.2.2, lc4m-64.2.2.3, lc4m-64.2.4.1, lc4m-64.2.4.5)
- Patch the `with { … }` properties of a rule item with `patch.with`: a value rewrites the effective assignment of a field, `null` removes every assignment, `style` merges per field, and the ` with { … }` wrapper is created and removed with its properties. [Writing rule items](docs/guides/view-rules.md#writing-rule-items) (lc4m-15.68, lc4m-64.2.2.1, lc4m-64.2.2.2, lc4m-64.2.3.2, lc4m-64.2.3.3, lc4m-64.2.3.10)

### Fixed

- `moveViewRule` keeps every multi-line literal of the moved rule and its nested rules (a group `title`, `notes`, `notation`) byte for byte, line breaks included, in LF and CRLF files; only the structural lines are re-indented, with the file's line ending. It used to re-indent the continuation lines of a literal and trim a short one, which could change the title LikeC4 shows. [Writing rules](docs/guides/view-rules.md#writing-rules) (lc4m-15.64, lc4m-64.2.5.1)

## [0.22.0] - 2026-12-13

### Added

- Rename an element, dynamic or deployment view through the SDK (`renameView`), CLI (`rename-view`) or batch, rewriting every view reference that links to the renamed declaration in each project that reads it; same-text references to other views or to nothing keep their text. What each view, element, deployment and global reference links to is proved per project on physical declarations (file and name token); a failed proof is refused in the released "cannot be proved to retain its original binding" form, and a reference whose projects need different outcomes is refused as `interpretation-conflict`. View identity refusals are a `ViewIdentityError` with a stable `reason` and the incompatible items or conflicting bindings, printed by the CLI and batch apply in the `[reason]` form. [Renaming views](docs/guides/views.md#renaming-views) · [Machine reasons](docs/guides/write-behavior.md#machine-reasons) (lc4m-15.57, lc4m-59, lc4m-59.2.2.2, lc4m-59.2.2.4, lc4m-59.2.4.1)
- Select an unnamed element view by its address `{ file, occurrence }`, reported by `listViews` and `getView`, in `getView`, `updateView`, `moveView`, `removeView` and the rule writes through the SDK, CLI (`--view-address`) or batch; the CLI lists it as `<file> #<occurrence>`. Create an unnamed element view, with or without `of` or `extends`, by an explicit `id: null` (CLI `--unnamed`); the SDK result, the CLI `--json` result and the CLI and apply text report its address, and a named creation keeps its result. A later batch step resolves addresses in the numbering the earlier steps left. [Writing views](docs/guides/views.md#writing-views) (lc4m-15.58, lc4m-59, lc4m-59.2.2.3, lc4m-59.2.3.1)
- Give a new view its `tags`, `links` and a dynamic view's `variant` at creation through the SDK, CLI (`--tags`, `--links`, `--variant`) or batch, with the checks of the view update; every field is checked before anything is written. A new view's `extends` is refused, as in the view update, when the parent's chain runs into an existing `extends` cycle, which LikeC4 drops with the new view. [Adding views](docs/guides/views.md#adding-views) (lc4m-15.59, lc4m-59, lc4m-59.2.3.2, lc4m-59.2.7.5)
- Convert a view between the element, dynamic and deployment types through the SDK (`updateView({ type })`), CLI (`update-view --type`) or batch, changing only the header keyword, with the clauses the target type lacks cleared in the same patch; a conversion the final declaration does not fit is refused as `incompatible-conversion` with every incompatible rule, step, clause, reference, shared style of the final `views` block, incoming reference or unnamed source at its position. [Changing a view's type](docs/guides/views.md#changing-a-views-type) (lc4m-15.60, lc4m-59, lc4m-59.2.5.2)
- Set, replace, switch and clear an element view's `of` and `extends` through the SDK (`updateView({ target, extends })`), CLI (`--target`, `--extends`, `--unset-target`, `--unset-extends`) or batch, named or addressed; the patch is checked as the final declaration, a new `extends` must not close a cycle in any project that reads the view's file, and every reference of the whole `extends` chain keeps what it links to; a switch between `of x` and `extends x` of one name is written by one patch as by two writes. [Changing `of` and `extends`](docs/guides/views.md#changing-of-and-extends) (lc4m-15.61, lc4m-59, lc4m-59.2.5.1, lc4m-59.2.7.4)
- Move an element, dynamic or deployment view, named or unnamed, to another editable file of its project through the SDK (`moveView`), CLI (`move-view`, `--unset-folder`) or batch, into the destination's block for the requested folder with the folder move's text and block rules; every reference keeps what it links to in each project that reads the files, and a moved unnamed view reports its new address. [Moving views to another file](docs/guides/views.md#moving-views-to-another-file) (lc4m-15.62, lc4m-59, lc4m-59.2.4.2)
- Read the views LikeC4 generates for the selected project — the generated `index` and, with `implicitViews`, the implicit views — through the asynchronous SDK reads `listComputedViews()` and `getComputedView(id)` and the CLI `list-computed-views` and `get-computed-view --id`, in the order of LikeC4's parsed model with their title and provenance, from the sources at the start of the call; a model LikeC4 cannot build — joined data its `parseModel` cannot materialize included — rejects with `GeneratedViewsUnavailableError` (CLI `Error: [generated-views-unavailable] …`, exit 1). A write whose view selector names an id LikeC4 generates and no authored declaration holds is refused as `generated-view` on the selector instead of "no such view", in every view write of the SDK, CLI and batch, decided synchronously at the state the write sees; when that cannot be decided (a model LikeC4 cannot build or its `parseModel` cannot materialize — a deployment id declared twice whose later declaration makes a parent node an instance included — or unrecovered text that could change it — element names only with `implicitViews`) the write is refused as `generated-views-unavailable`. An authored declaration with the id is selected, and creating or renaming a view to a generated id is accepted. [Generated views](docs/guides/views.md#generated-views) (lc4m-15.77, lc4m-59, lc4m-59.2.6.1, lc4m-59.2.6.2)

### Changed

- Cover view identity batch publication, the apply address lines and the SDK, CLI and batch parity of addressed and unnamed view writes in the CLI tests. (lc4m-59, lc4m-59.2.7.1)
- Describe the view identity writes and the generated view reads in the README, the user guides and the LikeC4 coverage matrix. (lc4m-59, lc4m-59.2.7.2)

### Fixed

- Allow replacing `of` with `extends` or vice versa in one patch when both clauses use the same name and the resulting declaration is valid. (lc4m-59.2.7.4)
- Refuse to add a view whose `extends` clause would join an existing inheritance cycle. (lc4m-59.2.7.5)

## [0.21.0] - 2026-12-08

### Added

- Place logical relationship text and tags in the header or body through the SDK, CLI or batch. (lc4m-15.44, lc4m-58.2.3.1)
- Change logical relationship endpoints, kind and direction in place while preserving verified extension attachments. (lc4m-15.50, lc4m-58.2.3.2)
- Read, set and clear authored logical relationship navigation through the SDK, CLI or batch. (lc4m-15.63, lc4m-58.2.3.3)
- Update or remove an exact deployment relationship by its file and matched occurrence. (lc4m-15.55, lc4m-58.2.4.1)
- Write directed deployment relationships with dot-kind connectors and place a relationship inside its source node or instance declaration. (lc4m-15.51, lc4m-15.52, lc4m-58.2.4.2)
- Change deployment relationship endpoints, kind, connector spelling and direction in the original declaration through the SDK, CLI or batch. (lc4m-15.82, lc4m-58.2.4.3)
- Select directed dot-kind spelling when creating a logical relationship extension through the SDK, CLI or batch. Explicit dot requests verify native applicability for creation and merge. (lc4m-15.83, lc4m-58.2.2.2)
- Remove authored title, description and technology from logical and deployment relationships through the SDK, CLI or batch. Clearing a logical title preserves its extension attachments or rejects the edit. (lc4m-15.49, lc4m-58.2.2.3)

### Changed

- Cover staged relationship changes and output preflight in the batch publication tests. (lc4m-15.55, lc4m-15.63, lc4m-15.82, lc4m-58.2.4.4)
- Use the same connector formatter for logical relationships, deployment relationships and logical relationship extensions. (lc4m-58, lc4m-58.2.2.1)

## [0.20.0] - 2026-12-08

### Added

- Reassign an existing deployment node's kind through the SDK, standalone CLI or batch. Keep its authored identity and resolve inherited defaults and view filters against the new kind. (lc4m-15.40, lc4m-15.85.2.2.1)
- Rename a deployment node through the SDK, CLI or batch while carrying descendant IDs and preserving authored deployment references. (lc4m-15.53, lc4m-15.85.2.3.1)
- Move deployment nodes between authored bodies and files, carrying their declarations, references and provider bindings. (lc4m-15.53, lc4m-15.85.2.3.2)
- Rename named or implicit deployed instances while keeping their logical targets and inherited values. (lc4m-15.54, lc4m-15.85.2.3.3)
- Move deployed instances under a node or into an authored extension while preserving provider bindings and relationship endpoints. (lc4m-15.54, lc4m-15.85.2.3.4)
- Clear authored style fields on elements, deployment nodes, instances and both relationship types through the SDK, CLI or batch. The updates preserve comments and let inherited values apply. (lc4m-15.56, lc4m-15.85.2.4.1)

## [0.19.0] - 2026-12-08

### Added

- Read and select authored LikeC4 extensions by source file and occurrence. Edits that move or add declarations preserve physical reference bindings. (lc4m-57.2.2.1, lc4m-57.2.2.2, lc4m-57.2.2.3)
- Add or move logical children into one selected parent extension through the SDK, CLI or batch. (lc4m-15.41, lc4m-57.2.2.4)
- Add implicit-source relationships in a selected element extension with scope-aware targets and consent for existing matching contributions, regardless of the order in which source files are supplied. (lc4m-15.42, lc4m-57.2.2.5)
- Patch or remove one authored logical extension. Removal preserves surviving references and relationship extension matches. (lc4m-15.43, lc4m-57.2.2.6)
- Patch one authored deployment extension while preserving its contents and the node's other contributions. (lc4m-15.46, lc4m-57.2.2.7)
- Place deployment nodes, instances and explicit relationships in a selected authored deployment extension. (lc4m-15.48, lc4m-57.2.2.8)

## [0.18.0] - 2026-12-07

### Added

- Reassign the kind of an existing logical element while preserving its authored identity and checking surviving references. (lc4m-15.38, lc4m-15.84.2.2.1)
- Convert the header spelling of an existing logical element or deployment node, including name-first headers written with `==`, while preserving authored comments and positional literals. (lc4m-15.39, lc4m-15.84.2.2.2)
- Unset own text on logical elements, deployment nodes and deployed instances so their usual defaults can apply. (lc4m-15.45, lc4m-15.84.2.2.3)
- Choose inline or named placement for logical element text, or remove just an inline assignment on update. These declaration edits are available through the standalone CLI and batch as well as the TypeScript API. (lc4m-15.47, lc4m-15.84.2.2.4, lc4m-15.84.2.2.5)

### Documentation

- Document the new declaration operations and update the LikeC4 coverage matrix. (lc4m-15.84.2.2.6)

## [0.17.0] - 2026-12-07

### Added

- Offer kind-first creation of logical elements and deployment nodes in the SDK, standalone CLI and batch. The default spelling is name-first. (lc4m-15.32.5.2.3.1)

### Fixed

- Accept a leading UTF-8 BOM in LikeC4 source parsing and preserve original text and positions. (lc4m-15.32.5.2.2.1)
- Preserve the UTF-8 signature when editing source files and include it in occurrence fingerprints. (lc4m-15.32.5.2.2.2)
- Support signed files in CLI source reads, validation and output overlays. (lc4m-15.32.5.2.2.3)
- Preserve an explicitly empty summary on elements, deployment nodes and instances created through the SDK or CLI. (lc4m-15.32.5.2.3.2)
- Preserve matched link separators and trailing comments when replacing links on model and deployment declarations and views, including when updating an inline relationship label in the same operation. (lc4m-15.32.5.2.4.1)
- Preserve matched separators on kind links and keep their former trailing comments at the original slots. (lc4m-15.32.5.2.4.2)
- Keep link comments in editable extensions and reject the entire write when a contributing extension is read-only. (lc4m-15.32.5.2.4.3)

### Documentation

- Verify the three pinned parser boundaries with complete positive controls. (lc4m-15.32.5.2.5.1)
- Reconcile the coverage matrix with the authored source, workspace, view and model contracts. Document remaining operations and generated-artifact boundaries. (lc4m-15.32.5.2.5.2, lc4m-15.32.5.2.5.3, lc4m-15.32.5.2.5.4, lc4m-15.32.5.2.5.5)
- Document when a deployment view's descendant selector `.**` yields an empty view in LikeC4 1.60.0. (lc4m-50)

## [0.16.1] - 2026-12-06

### Fixed

- Preserve blank lines and comments when adding a relationship before a model block's inline closing brace. (lc4m-55)
- Reject metadata writes whose text would be dropped entirely by LikeC4, reporting the exact key. (lc4m-56)

## [0.16.0] - 2026-12-05

Project-aware LikeC4 1.60.0 workspaces, imports and library icons (lc4m-15.32.4).

### Added

- `LikeC4Workspace` loads directory or in-memory sources and JSON5 project configuration. It exposes project IDs, inherited settings, file membership and edit eligibility. A bound mutator edits an independent snapshot of one project. [Project configuration](docs/guides/library.md#project-configuration-files) (lc4m-15.32.4.2.2.2, lc4m-15.32.4.2.2.3, lc4m-15.32.4.2.2.4, lc4m-15.32.4.2.2.5)
- Import and library-icon queries expose resolved targets, source locations and occurrence addresses. Add and remove either declaration through the SDK, a standalone command or `apply`. Later operations in a batch can use earlier declarations. [Imports and icons](docs/guides/library.md#import-declarations-and-source-addresses) · [Batch operations](docs/guides/batch-mutations.md#addimport) (lc4m-15.32.4.2.3.1, lc4m-15.32.4.2.4.1, lc4m-15.32.4.2.5.1, lc4m-15.32.4.2.5.3, lc4m-15.32.4.2.8.3)
- Project-aware semantic validation uses the installed LikeC4 language services for one project or the whole workspace. Project settings include inherited `styles.defaults.padding` and `styles.defaults.text` on the mutator JSON5 input, including native view layout. The SDK exposes the text size as `style.textSize`. [Project styles and validation](docs/guides/library.md#project-style-defaults) (lc4m-15.32.4.2.2.2, lc4m-15.32.4.2.7.1, lc4m-15.32.4.2.7.2)

### Breaking changes and migration

- Directory CLI reads and writes select one project. Use the exact `--project` ID for multiple configured projects, or `--project default` for loose sources even when there is one named project. `validate` without a selector checks the entire workspace. Its text errors now include `[project]` and its JSON records include `project`. [CLI project selection](docs/guides/cli.md#project-selection) (lc4m-15.32.4.2.7.3, lc4m-15.32.4.2.8.2)
- Project-aware reads, including config-free CLI reads, apply built-in style defaults and can infer technology from icons. Consume imported reference identities as `@<project>.<fqn>`. `ElementInfo.importedFrom` identifies the provider and the import occurrences. `ViewInfo.effectiveRouting` and group `ViewRuleInfo.effectiveStyle` are separate from authored fields. Accept `project-reference` and optional project and range on related write errors. Existing `LikeC4Mutator.fromFiles` callers retain their flat style, technology and validation output. [Read and type migration](docs/guides/library.md#migrating-to-0160) (lc4m-15.32.4.2.3.6, lc4m-15.32.4.2.4.2, lc4m-15.32.4.2.6.1, lc4m-15.32.4.2.6.2)
- In-place CLI writes update only changed editable sources. A configured project's `--output` is an overlay for a matching workspace and requires a physically disjoint destination. Config-free output can be a complete copy, including a distinct nested destination. An explicit destination equal to the physical input root behaves as in-place in that mode. Target aliases are checked before publication. [Apply a configured overlay](docs/guides/cli.md#apply-a-configured-overlay) (lc4m-15.32.4.2.8.1, lc4m-15.32.4.2.8.2)

## [0.15.0] - 2026-12-03

Nested dynamic view flows for LikeC4 1.60.0. [Dynamic view steps](docs/guides/dynamic-view-steps.md) (lc4m-15.32.3)

### Added

- `getView`, `listViews` and their CLI JSON forms expose an addressed `flow` tree under the existing opaque statement. The tree includes written titles, parts, source spans and effective presence. Newly exposed steps and segments use structural paths. Existing root and parallel steps keep their legacy sequence fields. (lc4m-15.32.3.2.3.1, lc4m-15.32.3.2.3.2, lc4m-15.32.3.2.4.1)
- `addViewFlow`, `updateViewFlow`, `addViewFlowPart`, `updateViewFlowPart` and `removeViewFlowPart` work in the library, in `apply` and as standalone commands. Step edits and moves reach nested bodies. A chain still moves or is removed as one statement. [Shared library, JSON and CLI example](docs/guides/dynamic-view-steps.md#edit-the-same-flow-from-the-library-json-or-cli) (lc4m-15.32.3.2.4.2, lc4m-15.32.3.2.4.3)

### Changed and migration

- `moveViewStep` now rejects moving a misplaced branch to a new illegal placement on `to`. `addViewParallel` rejects a selected misplaced branch on `statements[i]`, even with a contributing new step in the same call. To repair it, use `moveViewStep` to put the whole branch at a branch boundary of an existing `alt`. Valid root groupings retain the existing inputs and output. [Migration guide](docs/guides/dynamic-view-steps.md#migrating-to-0150) (lc4m-15.32.3.2.4.4)
- In the extended nested API, `moveViewStep` rejects a move on `to` if the destination would suppress a previously contributing step or chain. Choose a destination where it still contributes, or use `removeViewStep` to remove the statement intentionally. [Dynamic flow error fields](docs/guides/dynamic-view-steps.md#error-fields) (lc4m-15.32.3.2.3.2, lc4m-15.32.3.2.4.4)
- Recovered endpoints, navigation and relationship kinds follow the ordinary typed reference policies. Consumers that inspected opaque removal roles should handle `step-endpoint`, `navigate-to` and `connector:step`. An allowed cascade removes the whole affected step or chain, or just a cleared navigation property. [Reference policy](docs/guides/write-behavior.md#reference-policy) (lc4m-15.32.3.2.3.3, lc4m-15.32.3.2.3.6)
- An edit that implicitly removes flow contents can add `implicitFlowRemovals` to the library or standalone JSON result. Read it as `implicitFlowRemovals ?? []` and use its pre-edit paths. `removedParallelBlocks` and its text reporting remain available. Re-read before using paths that an edit may have shifted. (lc4m-15.32.3.2.3.5, lc4m-15.32.3.2.3.6)
- Dynamic step operations validate their documented input fields. Remove extra properties and use non-negative integer path components. Match an invalid component of a move or removal path at its indexed field, such as `from.path[1]`, `to[1]` or `address.path[1]`. [Migration and error fields](docs/guides/dynamic-view-steps.md#migrating-to-0150) (lc4m-15.32.3.2.4.2, lc4m-15.32.3.2.4.3, lc4m-15.32.3.2.4.4)

## [0.14.0] - 2026-11-29

Kind defaults, palettes, model element body icons, Boolean metadata and Markdown editing for LikeC4 1.60.0. (lc4m-15.32.2)

### Breaking changes

- `updateElement` now writes `style.icon` into the element's style block. Migrate a write that replaces a body icon to `updateElement(fqn, { bodyIcon: 'tech:go' })`. Use `bodyIcon: null` to clear it and expose the style or kind fallback, and `'none'` to override the fallback. Deployment node and instance icon writes retain their existing placement rules. [Migrating model element icons](docs/guides/model.md#migrating-model-element-icons) (lc4m-15.32.2.2.4.1)
- Metadata reads now distinguish `false` from `'false'`. A `MetadataMap` value can be a string, a Boolean or an array of either. Narrow scalar values and array items before using string methods. Declaration and extension arrays remain `string[]`. LikeC4 still stringifies Booleans in its computed model. Materializing `[false, 'false']` into an instance body can change the inherited computed value from `'false'` to `['false', 'false']` while preserving the typed library read. [Boolean metadata and migrating reads](docs/guides/text-and-metadata.md#boolean-metadata-and-migrating-reads) (lc4m-15.32.2.2.5.2)

### Added

- `getSpecification()` and `get-specification --json` report ordered kind, tag and color details with provenance and original color literals. Kind writes support notation and per-field style updates. Relationship kinds have a separate `multiple` Boolean. Element styles support `sizing: 'auto' | 'fixed'` across model, deployment, predicates and view styles. [Specification defaults](docs/guides/specification.md#specification-defaults) (lc4m-15.32.2.2.2.2, lc4m-15.32.2.2.2.3, lc4m-15.32.2.2.3.1)
- `addColor`, `updateColor`, `removeColor` and `updateTag` are available through the library, standalone commands and `apply`. Used colors are protected with source locations. A color created earlier in a batch is available to later operations. [Palette and tag colors](docs/guides/specification.md#palette-and-tag-colors) (lc4m-15.32.2.2.3.2, lc4m-15.32.2.2.6.1)
- `TextInput` supports inferred Markdown and explicit `{ md: string }` or `{ txt: string }` in supported bodies, kind defaults, view properties, dynamic steps, style notation and metadata. Structured predicates keep their supplied DSL forms. Use `--title-text` or an equivalent opt-in flag for tagged scalar text. Ordinary text flags stay literal. Group titles, positional strings and link labels retain their grammar. Model element notation belongs to a kind or a view. [Text forms](docs/guides/text-and-metadata.md#text-forms) (lc4m-15.32.2.2.2.1, lc4m-15.32.2.2.3.1, lc4m-15.32.2.2.4.1, lc4m-15.32.2.2.4.2, lc4m-15.32.2.2.4.3, lc4m-15.32.2.2.4.4, lc4m-15.32.2.2.5.1, lc4m-15.32.2.2.6.1)
- Metadata writes accept bare Booleans and arrays of text forms. A Boolean array item is rejected at its index. `apply` reports the indexed mutation field and prints success lines only after the batch succeeds and writes its output. [Batch mutations format](docs/guides/batch-mutations.md#batch-mutations-format) (lc4m-15.32.2.2.5.1, lc4m-15.32.2.2.5.2, lc4m-15.32.2.2.6.1)

## [0.13.0] - 2026-11-03

View styling and the `global` block (lc4m-15.32.1): every view rule kind read structurally and written at any depth, the view properties `order`, `routing` and `variant`, view folders and the shared styles of `views` blocks, and the definitions of `global { }` read, written, renamed and removed, with the references inside them modelled. See [Views](docs/guides/views.md#views), [View folders and views blocks](docs/guides/views.md#view-folders-and-views-blocks), [Global block](docs/guides/view-rules.md#global-block) and [Reference policy](docs/guides/write-behavior.md#reference-policy).

### Changed
Existing reads and writes keep their behaviour except for the following.
- **Rules of the former opaque kinds gain fields and paths.** `style`, `group`, `rank`, `includeAncestors`, `global predicate` and `global style` rules were reported by kind, text and address only. They now report their fields — style targets and fields, `notation`, group title, props and nested `rules`, rank `value` and `targets`, the `includeAncestors` value, the global reference's name and the definition it resolves to — and every rule reports its `path` (`[i]`, `[i, j]` inside a group, …). Additive: the existing fields are unchanged.
- **`addViewRule` and `replaceViewRule` take every rule kind but `autoLayout`.** They took `include` / `exclude` only. Rules are given by kind (`{ kind: 'style', targets, style?, notation? }`, `{ kind: 'group', … }`, …); `before` and `into` address any depth by `path`. Additive for the existing calls.
- **References inside `global { }` are modelled.** They were not resolved, so a reference into a global blocked every rename, move or removal of what it names, and its kind and tag uses were listed as `global-or-import`. Now each operation applies its own policy to them, as to the references of views, without new modes:
  - `renameElement`, `moveElement`, `renameKind`, `renameTag` rewrite them;
  - `removeElement`, `removeDeploymentNode`, `removeDeploymentInstance` and `removeView` reject them by default, listing each as `predicate-item`, `style-target` or `navigate-to` with its definition (`global: { type, name }`), and remove the item, target or `navigateTo` with `cascade: true`;
  - `removeDeploymentExtend`, `removeKind` and `removeTag` reject while they are used, as before, and name the modelled place;
  - a cascade that would leave a global definition empty — its last predicate, the last target of a global style, the last `style` rule of a style group — is rejected in both modes.
  `global-or-import` remains for imports.
- **Additions with a name written inside `global { }`.** `addElement`, `addDeploymentNode`, `addDeploymentInstance` and `addView` were rejected when a global named the new name as a bare identifier or the leading segment of a dotted name. They are accepted unless the new name would change what a resolved reference links to, as for references in views.
- **A `global predicate` to a non-empty group is a view's content.** A cascade that removes a view's last `include` while the view keeps a `global predicate` naming a non-empty predicate group (or, in a dynamic view, a dynamic predicate group) is accepted: LikeC4 still computes the view from the group. Before, it was rejected as removing the view's last content. A `global predicate` to an empty or absent group still does not count.

### Added
- **Reads.**
  - `listViewsBlocks(opts?)`: the `views` blocks of every file with their file, `index`, folder, shared styles and view ids (`ViewsBlockInfo`); command `list-views-blocks`.
  - `getGlobals()`: the predicate groups, dynamic predicate groups, global styles and style groups of every `global { }` block, in LikeC4 document order (`GlobalsInfo`); command `get-globals`.
  - Views report `order` (`{ value, inModel }`: the written literal and whether LikeC4 applies it), `routing` and a dynamic view's `variant`; an `autoLayout` rule reports its `routing`.
- **16 write operations**, each with an `apply` operation and a generated command:
  - view rules: `updateViewRule` (patch in place: style fields merge, targets and notation replace), `moveViewRule` (to a boundary at any depth);
  - `views` blocks: `updateViewsBlock` (folder), `addViewsBlockStyle`, `updateViewsBlockStyle`, `removeViewsBlockStyle`;
  - globals: `addGlobalPredicateGroup`, `addGlobalDynamicPredicateGroup`, `addGlobalStyle`, `addGlobalStyleGroup`, `updateGlobalStyle`, `addGlobalRule`, `updateGlobalRule` (a predicate replaced whole), `removeGlobalRule`, `renameGlobal` (with every reference resolving to it), `removeGlobal` (rejecting or cascading its references).
- **New fields.** `updateView` takes `order`, `routing`, `variant` and `folder` (the view's declaration moves into the block of that folder in its file); `addView` takes `folder`. A rule address takes `path`. A listed removal reference may carry `viewsBlock` (a shared style of a `views` block) or `global` (a reference inside a definition).
- **Field kind `nullableNumber`** for the commands: `--order <n>` and `--unset-order`.
- Every new write is checked before writing as LikeC4 1.60.0 would report or silently drop it — a predicate of a global predicate group that names a deployment node, an instance or an element through an instance, and a `global predicate` to a group holding one, are rejected, as LikeC4 then stops computing every view using the group — the rule kinds each place takes, targets that resolve where they are written, declared kinds, tags and colors, style values, `rank same` parents, global references of the right type, unique global names per namespace, non-empty definitions, single-line folders, notations and titles.

### Fixed
- **Paths returned by reads are copies.** The `path` of a step statement (and of a rule) returned by `getView` / `listViews` was the library's own array: changing it changed the addresses later reads and writes used. Callers may now change a returned path freely.
- **Reading `order` stays linear in the size of a file.** The literal after each `order` keyword was recovered by lexing the rest of the file every time; each file is now lexed once per parse.

## [0.12.0] - 2026-10-24

CLI parity with `apply`, semantic validation like `likec4 validate`, and `.likec4` / `.like-c4` files in the CLI (lc4m-15.31, lc4m-28). See [CLI](docs/guides/cli.md#cli) and [Semantic validation](docs/guides/library.md#semantic-validation).

### Changed
Existing CLI invocations keep their behaviour except for the following.
- **`validate` reports what `likec4 validate` reports.** It checks the loaded files with LikeC4's own language services (LikeC4 1.60.0) instead of the library's syntax check: unresolved references, duplicate names, undeclared kinds and tags, invalid relationships and failures of the view computation and layout are now errors too. Each error is a line `file:line:column: message` on stderr with LikeC4's message text (1-based column), or the message alone for an error without a location. The brace-balance line is no longer printed. A file whose only error was the brace-balance line and that LikeC4 accepts now passes with exit code 0 (no known input produces this case, so it is not covered by a test). The exit codes and the success line are unchanged.
- **Every CLI command also loads `.likec4` and `.like-c4` files.** The extensions are those LikeC4 reads. A `--dir` tree containing such files is now a different model: its files are read, written back under their own names, and counted in the success line of `validate`. The "no files found" error names the three extensions.
- **`get-element --source --json`** prints the source text as a JSON string. Before, `--source` ignored `--json` and printed the raw text.
- **`--tags` of `add-element` and `update-element`.** A value that is, as a whole, a JSON array of strings (including `'[]'`, the empty list) is now that list. Before, it was split on commas. A comma list and `--tags ''` (not given) parse as before.
- **Rejections of the five existing commands name the flag with `apply`'s field path.** The path of the field inside the flag is kept, as `apply` reports it with `mutations[i].<field>`: `--tags[1]: …` where `--tags: …` was printed, `--style.color: …`. `remove-element` and `remove-relationship` now name the flag (`--fqn: …`, `--source: …`) before the library's message, which they printed alone before.
- **`validate()` positions a syntax error at the end of a file (lc4m-28).** A file ending inside an open block was reported at `NaN:NaN`. It is now reported at the end of the file: the last line (a trailing newline starts an empty last line) and the column after its last character. Its other messages and the brace-balance line are unchanged.

### Added
- **A command for every `apply` operation.** The 34 operations without one get a command named by the operation in kebab-case (`add-view`, `update-view-step`, `remove-deployment-node`, ...). Its flags are the operation's fields in kebab-case. It runs the same checks and writes the same files as `apply` with that one operation, in place unless `--output` is given. Text output is the lines `apply` prints for the operation, or `<operation>: done`.
- **Flag encoding for every field kind.** Text is taken literally. `--unset-<field>` passes `null`. `--match-bidirectional true|false`. Switches such as `--cascade` take no value. Numbers are JSON numbers. `tags` is a JSON array of strings or a comma list. Every other list and object is JSON. A rejection names the flag and writes nothing; a flag given twice takes its last value.
- **Field parity of `add-element`, `add-relationship`, `update-element`, `remove-element` and `remove-relationship`.**
  - Every field of their operation now has a flag. `add-element` and `update-element` gain `--links`, `--metadata` and `--style`, and `add-element` gains `--file`. `add-relationship` gains `--description`, `--technology`, `--tags`, `--links`, `--metadata`, `--style`, `--kind`, `--kind-form`, `--bidirectional`, `--placement`, `--file` and `--shared`. `remove-element` gains `--cascade`. `remove-relationship` gains the selector flags `--match-kind`, `--match-title`, `--match-bidirectional` and `--position`.
  - `--parent` and `--title` of `add-element` are optional. Without `--parent`, the element is added at the model level; without `--title`, it gets the kind's title, else the name.
  - `remove-element --cascade` lists the removed constructs after its existing lines.
- **`--json` on every single-operation write command.** stdout carries only `{"operation": <the apply name>, "result": <the library method's value, or null>}`. `apply` is unchanged.
- **Read commands.** `get-relationships`, `get-specification`, `list-views`, `get-view`, `list-deployment-nodes`, `get-deployment-node`, `get-deployment-node-kind`, `list-deployment-instances`, `get-deployment-instance` and `list-deployment-relationships`, next to `list-elements` and `get-element`. Their flags are the method's parameters; `--json` prints the method's value. A `get-*` command whose construct does not exist exits 1, with the reason on stderr.
- **`validateModel(options?)`.** An asynchronous method that checks the loaded files as `likec4 validate` 1.60.0 does and resolves to `ValidationRecord[]` (exported type).
  - Located records come from LikeC4's error diagnostics: file, 1-based line and column, message.
  - An exception escaping the computation and layout of the views is an unlocated record.
  - `{ layout: false }` skips the view step.
  - The sources are copied at the call, and concurrent calls are independent.
  - The promise rejects when the check cannot run.
  - `validate()` is unchanged.
- **`validate --no-layout` and `validate --json`.** `--no-layout` skips the view computation and layout. `--json` prints only the array of records on stdout and leaves stderr empty, except `Error: <reason>` when the check cannot run.

### Dependencies
- `@likec4/language-server` and `@likec4/core` `^1.59.4` → `^1.60.0`; dev `langium` `3.5.0` → `4.4.0`, the version `@likec4/language-server@1.60.0` depends on. `esbuild` stays `0.28.2`, the optional peer `@likec4/language-server@1.60.0` pins. The rows of the new and changed grammar rules are in the [DSL coverage](docs/likec4-coverage.md).
- What the library does with the constructs LikeC4 1.60.0 adds. Files using them parse and validate, and other edits keep them as written.
  - **`sizing auto|fixed`** in a `style { }` block, a kind style or a `with { }`: not read (absent from every reported style and from `with`), and not a style field of the writes: `updateElement({ style: { sizing } })` and `updateDeploymentNode({ style: { sizing } })` reject it as an unknown field. Merging another field into the same block keeps it. In a view rule it can be written as part of the rule text.
  - **View property `routing spline|ortho`** of element, dynamic and deployment views: not read and not written; `updateView` keeps it.
  - **`autoLayout … spline|ortho`**, the edge routing after direction and spacing: `addView` and `updateView` accept and write it as part of the `autoLayout` string (`'LeftRight 120 40 ortho'`). The rule's `autoLayout` object does not report it; it is in the rule's `text`.
  - **Shape `agent`**: accepted by the style writes like the other shapes, as their shape keywords come from the grammar.
  - The new keywords are identifiers where LikeC4 1.60.0 accepts them: `addElement` accepts the names `routing`, `ortho`, `spline`, `auto`, `fixed` and `agent`, and `global predicate` / `global style` rules naming a keyword-like global (`global style fixed`) are reported and removed like others.

## [0.11.1] - 2026-10-19

The first published release of the 0.11.0 changes below: the 0.11.0 tag was created, but its release run stopped on a test timeout before publishing to npm. No library or CLI change.

### Fixed
- A CLI test that runs two `apply` subprocesses and the LikeC4 check per case now has the longer timeout the other CLI tests use.

## [0.11.0] - 2026-10-19

References, placement and the specification (lc4m-15.30): one reference policy for every removal, element rename and move, file choice for every creating write, kind and tag writes, relationship kinds, direction and nesting, a relationship selector, `extend` block creation and style reads. See [Placement and file choice](docs/guides/write-behavior.md#placement-and-file-choice), [Reference policy](docs/guides/write-behavior.md#reference-policy), [Renaming elements](docs/guides/write-behavior.md#renaming-elements), [Moving elements](docs/guides/write-behavior.md#moving-elements), [Specification defaults](docs/guides/specification.md#specification-defaults), [Relationship forms and placement](docs/guides/model.md#relationship-forms-and-placement), [Selecting a relationship](docs/guides/model.md#selecting-a-relationship) and [Reading styles](docs/guides/model.md#reading-styles).

### Changed
- **Removals follow one reference policy.** `removeElement`, `removeDeploymentNode`, `removeDeploymentInstance` and `removeView` remove what the removed construct owns and reject every other reference. Rejected now, with nothing written, where references were left dangling before:
  - `removeElement` while a view refers into the subtree: an include or exclude item (with its `with` and `where`), a dynamic step, a style or `rank` target, a view `of`. Before, the element was removed and LikeC4 then reported `Could not resolve reference`.
  - any removal while a reference sits where the library does not resolve references (`global` blocks, imports, dynamic flow blocks other than `par`, unrecovered text), named there as a whole identifier or any dotted segment.
- **The rejection type.** A rejection is a `ReferencedRemovalError`, an `InvalidWriteError` on `fqn` or `id`, whose `references` list every reference as `{ file, line, column, role, cascadable, view? }`. The earlier rejections of these removals have this type too: an `instanceOf`, a deployment relationship through an instance, a deployment view rule, a `navigateTo` or an `extends`.
- **Cascades.** With `{ cascade: true }`, the references the policy allows are removed with the construct: view items (an emptied rule or `group` too), dynamic steps (an emptied `par` too), style and `rank` targets, `navigateTo` properties, instances, and deployment relationships through an instance. The result lists them in `cascaded`, `{ file, line, column, role }` at their positions before the write. `removeElement` with `cascade: true` also returns `removedDeploymentRelationships` when the cascade removed deployment relationships — those of the removed instances and those that step through an instance into the subtree — listed as `removeDeploymentInstance` reports them (`{ source, target, title? }`, endpoints `{ id, element? }`). Rejected in both modes: a view `of` or `extends`, a reference the library does not resolve, and a cascade that would remove a view's last content-producing statement. Content a view takes from `extends` or `global` predicates does not count.
- **Error type of removals (D104).** `removeElement` reports an unknown element as an `InvalidWriteError` on `fqn` instead of a plain `Error`. Every removal reports an edit that would leave a file unparsable as an `InvalidWriteError` on its target's field.
- **Relationship selection (D87).** `removeRelationship(source, target)` no longer removes the first match in load order. Several matches throw a `RelationshipAmbiguityError` (an `InvalidWriteError` on `source`) whose `candidates` give each match's position `{ file, line, column }` with its `kind`, `title`, `effectiveTitle` and `bidirectional`. No match is an `InvalidWriteError` on `source`, or on `position` when one was given. `updateRelationship` reports no match and several matches the same way instead of a plain `Error`. `removeRelationship` returns `{ changedFiles }` instead of nothing. `source` and `target` of both now match a bidirectional relationship (`a <-> b`) in either order; before, only the written order matched.
- **Default file (D62).** A model-level `addElement` and a top-level `addRelationship` without `file` write into the first `model` block of the first file in LikeC4's document order that has one, instead of the first such file in load order. The two differ only when the files were loaded in another order than LikeC4 sorts them.
- **New rejections of additions (US-4).**
  - `addElement` now resolves every reference again with the new element in place: view rules, dynamic steps, `navigateTo`, style and `rank` targets. It is rejected on `name` when one that resolved before would then resolve elsewhere or not at all. Before, only relationship, `extend`, view `of` and deployment references were checked.
  - `addElement`, `addDeploymentNode` and `addDeploymentInstance` are rejected on `name`, and `addView` on `id`, when the new name is written as a bare identifier or the leading segment of a dotted name where the library does not resolve references. Such a reference would start resolving to the new declaration.
- **New rejections of `addRelationship`.**
  - A relationship whose identity — endpoints, kind, title, direction — an `extend a -> b` block already has is rejected on `shared` (D83), with `related` listing the blocks. Pass `shared: true` to let the blocks apply to it.
  - An edit the file's parser refuses is an `InvalidWriteError` on `file`, or on `source` with `placement: 'nested'`, instead of a plain `Error`.
- **Style icon (D75).** `updateElement({ style: { icon } })` on an element with a body-level `icon` rewrites that `icon` instead of adding a `style { icon }`, on which LikeC4 warned `Redundant as icon defined on element`.
- **Standalone CLI (D84).** `remove-element` and `remove-relationship` keep their options and apply the new behaviour: a referenced element and an ambiguous relationship are rejected. The new options are on `apply` only.

### Added
- **Element rename and move.** `renameElement(fqn, newName)` and `moveElement(fqn, { parent, file? })` return `{ fqn, changedFiles }`. They rewrite every reference to the element and its subtree in every file, keeping the written text where it still resolves. A move to the top level may change the file. They are rejected on a name collision, a move into the element's own subtree, a no-op move, an invalid parent–child relationship or step, a cross-file move of a relative `icon` or `link`, and a reference the library does not resolve.
- **Placement and file choice.**
  - `addElement` into a parent without a body creates the body, keeping the parent's declaration form.
  - A model-level `addElement` and a top-level `addRelationship` take `file`.
  - A missing `model` block is created.
  - `file` must be a loaded file and no file is created.
- **Kind and tag writes.**
  - `addKind(type, name, defaults)`, `updateKind(type, name, patch)` and `addTag(name)` work for element, relationship and deployment node kinds. A `specification` block is created when the target file has none.
  - `renameKind`, `renameTag`, `removeKind` and `removeTag` rewrite or check every place that names a kind or tag: declarations, connectors, tags lists, and kind and tag expressions and conditions, negated ones included.
  - Removing a used kind or tag is a `ReferencedRemovalError`, each use with its place as `role`: a `KindPlaceRole` such as `connector:step`, or `opaque-flow`, `global-or-import` or `unrecovered` where the library does not resolve references.
  - All of them return `{ changedFiles }`.
- **Relationship writes.**
  - `addRelationship` options: `kind`, `kindForm` (`'bracket'` writes `-[kind]->`, `'dot'` writes `.kind`), `bidirectional` (`<->`, `-[kind]<->`), `placement: 'nested'`, `file` and `shared`. A nested relationship is written inside the source's body, with the target in the shortest form that resolves there.
  - `updateRelationship` and `removeRelationship` take a selector `{ source, target, matchKind?, matchTitle?, matchBidirectional?, position? }`.
- **Relationship direction.** `RelationshipInfo.bidirectional`; the `extendedBy` entries of a relationship carry `bidirectional`.
- **`extend` blocks.** `addElementExtend(fqn, { file, tags?, links?, metadata? })` and `addRelationshipExtend(selector, { file, tags?, links?, metadata?, shared? })` return `{ changedFiles, merged }`. They write a block into the loaded `file`, or merge into a block of the same target already there. A relationship block needs `shared: true` when it would also apply to other relationships.
- **Style reads.**
  - `ElementInfo.ownStyle` and `style`, and `RelationshipInfo.ownStyle` and `style`, as LikeC4 computes them before theme defaults. A body-level `icon` and the bidirectional `tail` rule are included.
  - The kind's style is in `fromSpecification.style`, and a relationship kind's `multiple` in `fromSpecification.multiple`. The types are `ElementKindDefaults` and `RelationshipKindDefaults`.
- **`apply` operations.** Validated as a whole before anything is written; errors name `mutations[i].<path>`.
  - New ops: `renameElement`, `moveElement`, `addKind`, `updateKind`, `addTag`, `renameKind`, `removeKind`, `renameTag`, `removeTag`, `addElementExtend`, `addRelationshipExtend`.
  - `cascade` on `removeElement`, `removeDeploymentNode`, `removeDeploymentInstance` and `removeView`. A cascade prints the references it removed.
  - `addElement` without `parent` (a root element) and without `title`, and with `file`.
  - `addRelationship` fields `kind`, `kindForm`, `bidirectional`, `placement`, `file` and `shared`.
  - The selector fields `matchBidirectional` and `position` on `updateRelationship` and `removeRelationship`, and `matchKind` and `matchTitle` on `removeRelationship`.
- **Removal results.** With `cascade: true`, `removeElement`, `removeDeploymentNode`, `removeDeploymentInstance` and `removeView` return `cascaded`: every reference the cascade removed, `{ file, line, column, role }` (`CascadedReference`); without `cascade` the key is absent. `removeElement` also returns `removedDeploymentRelationships` when the cascade removed deployment relationships, `{ source, target, title? }` with endpoints `{ id, element? }`.
- **Exported types and errors.**
  - Errors: `ReferencedRemovalError`, `RelationshipAmbiguityError`.
  - Removal: `RemovalReference`, `RemovalReferenceRole`, `RelatedConstruct`, `CascadedReference`, `RemoveOptions`, `RemoveRelationshipResult`.
  - Rename and move: `RenameElementResult`, `MoveElementResult`, `MoveElementTarget`.
  - Kinds: `SpecificationWriteResult`, `AddKindOpts`, `UpdateKindPatch`, `KindType`, `KindLink`, `KindPlaceRole`, `KindConnectorContext`, `KindTagsContext`, `KindExpressionConstruct`, `KindExpressionContext`.
  - `extend` blocks: `AddExtendResult`, `AddElementExtendOpts`, `AddRelationshipExtendOpts`, `ExtendContributions`.
  - Relationships: `RelationshipSelector`, `RelationshipCandidate`, `RelationshipPosition`.
  - Kind defaults: `ElementKindDefaults`, `RelationshipKindDefaults`.

## [0.10.0] - 2026-10-16

Read and edit views (lc4m-15.29): list views with their properties, rules and dynamic view steps; update and remove views; add, replace and remove rules; add, update, move and remove steps and `par` blocks. See [Views](docs/guides/views.md#views).

### Breaking
- `addView` checks its `includes` items as LikeC4 reads them in the new view, as the new rule writes do; before, an item was only checked to form exactly one `include` rule. Rejected now, on `includes[i]`, with nothing written:
  - a reference that does not resolve in the view's scope (its `of` element or its `extends` parent's, its document; in a deployment view deployment nodes and instances, a logical element not accepted in an `include`), an undeclared kind, tag or relationship kind;
  - a `with { }` value LikeC4 reports: an undeclared custom color, a library icon that does not exist, a `file://` icon URI, an opacity outside 0%..100%, an icon given twice in one body (LikeC4: `Icon must be defined once`), a `navigateTo` that names no view (from a relation's `with`, no dynamic view);
  - items LikeC4 drops without an error: a relation predicate in a dynamic view, `with` on a wildcard, `element.kind` or `element.tag` in a dynamic view, `with` on `element.kind` / `element.tag`; a bare wildcard, kind or tag predicate in a dynamic view stays accepted (it adds elements no step names);
  - an item ending with a comma, and one whose text reaches past its rule (closing the view and opening a block-level `style` or a `global` block). The `autoLayout` value is confined to its rule the same way.
- `addView` without `file` writes into the first `views` block of the first file in LikeC4's document order that has one, instead of the first such file in load order; the two differ only when the files were loaded in another order than LikeC4 sorts them.
- `addView` creates a `views` block when there is none to write into — at the end of its `file`, or of the first file in LikeC4's order with a `model` block, else of the first file — instead of throwing `No file with a views block found`.
- `addView` reports an edit the file's parser refuses as an `InvalidWriteError` on `file` instead of a plain `Error`.

### Added
- Reads: `listViews({ type?, file? })` and `getView(id)`. A view reports its own values as LikeC4 parses the declaration (no `extends` inheritance): id, type, `of` / `extends` (as written and resolved), title, description, tags, links, folder, file and source range, `inModel`; its rules in source order with their index, text and structure (predicate items with `where` and `with`, `autoLayout`, the stage-6 rules by kind); for a dynamic view its step statements (steps, chains, `par` blocks, opaque stage-6 blocks) with resolved endpoints, direction as LikeC4 parses it and the position in LikeC4's step sequence. Unnamed views are read with `id: null`; views LikeC4 generates are not listed.
- `addView` options `description`, `extends` (an element view declared once with a body, no `extends` cycle, not together with `target`) and `file`.
- Writes, each returning `{ changedFiles }`: `updateView` (title, description, tags, links, `autoLayout`); `addViewRule`, `replaceViewRule`, `removeViewRule` (a rule given as kind and expression text, addressed by `{ index, text? }`); `addViewStep`, `updateViewStep`, `moveViewStep`, `removeViewStep`, `addViewParallel` (steps given by structured fields, addressed by `{ path, segment?, text? }`; moves and removals also return `removedParallelBlocks`; a view that is not a dynamic view is rejected on `id`); `removeView`, rejected while another view, a step or a relationship refers to the view. Every write throws `InvalidWriteError` naming the option and changes nothing when rejected, also when the edited file would not parse; the writes that add or remove text are rejected when a surviving reference would link elsewhere; view writes are allowed while other files have syntax errors.
- A `par` block that a move or removal empties is removed with it; one left giving LikeC4 no step is rejected, as is a new block that would give none.
- `apply`: `addView` gains `autoLayout` (a string, or `null` for none), `description`, `extends` and `file`; new operations `updateView`, `addViewRule`, `replaceViewRule`, `removeViewRule`, `removeView`, `addViewStep`, `updateViewStep`, `moveViewStep`, `removeViewStep`, `addViewParallel` with the same fields, validated as a whole before anything is written; errors name `mutations[i].<path>`.
- Exported types of the new API: `ViewInfo` and the rule, predicate, step and address types (`ViewRuleInfo`, `ViewPredicateItem`, `ViewStepStatementInfo`, `ViewStepInfo`, `ViewRuleAddress`, `ViewStepAddress`, ...), `ViewWriteResult`, `ViewStepWriteResult`, `UpdateViewPatch`, `ViewRuleText`, `ViewStepSpec`, `ViewStepPatch`, `LinkedTarget`, `DeploymentTarget`.

## [0.9.0] - 2026-10-12

Read and write the deployment model (lc4m-15.28): deployment node kinds, nodes, instances, deployment relationships and `extend <node>` blocks. See [Deployment model](docs/guides/deployment.md#deployment-model).

### Breaking
- `removeElement` is rejected (`InvalidWriteError` on `fqn`, nothing changed) while the deployment model refers to the element or an element of its subtree: as the element of an instance (`instanceOf api`) or as the element part of a deployment relationship endpoint that steps into an instance's element (`prod.vm1.api.handler`). The error lists the instances and endpoints. Before, the element was removed and LikeC4 then reported `Could not resolve reference`.
- `addElement` also protects the references of the deployment model: it is rejected (field `name`) when the new element would change what an `instanceOf` target, the element part of a deployment relationship endpoint, an `extend <node>` target or a reference in a deployment view rule (`include`, `exclude`, relationship predicates, `style`) links to — making it ambiguous, unresolved or linked to another target. E.g. a new root element `api` next to `app.api` would make an existing `instanceOf api` link elsewhere. Before, only references of the logical model were checked.
- `getSpecification()` returns a result for a workspace whose specifications declare only deployment node kinds; it returned `null`.

### Added
- `getSpecification().deploymentNodeKinds` (present when at least one `deploymentNode` kind is declared) and `getDeploymentNodeKind(kind)` with the kind's defaults (`DeploymentNodeKindDefaults`: title, summary, description, technology, tags, links, style).
- Reads: `getDeploymentNode`, `listDeploymentNodes({ kind?, parentId? })`, `getDeploymentInstance`, `listDeploymentInstances({ nodeId?, element? })`, `listDeploymentRelationships({ source?, target?, kind? })`. Effective values are LikeC4's computed ones — kind defaults, `extend` blocks and element inheritance applied — with provenance (`declared`, `extendedBy`, `fromSpecification`) and file and source range, with three documented exceptions: summary and description are inherited field by field, no technology is derived from an icon, and style `opacity` and `icon` keep their written form. `getRelationships()` keeps returning the logical model only.
- Writes: `addDeploymentNode`, `updateDeploymentNode`, `removeDeploymentNode`; `addDeploymentInstance`, `updateDeploymentInstance`, `removeDeploymentInstance`; `addDeploymentRelationship`, `updateDeploymentRelationship`, `removeDeploymentRelationship` (selected by `{ source, target, kind?, title? }`); `addDeploymentExtend`, `removeDeploymentExtend`. Updates return `{ changedFiles }`, removals `{ removedRelationships }`. A `deployment { }` block is created when a root node, relationship or `extend` block needs one; an explicit `file` decides where. Updates follow `updateElement`: strings and tags / links replace, metadata merges with `null` deleting a key, style merges per field, and patched tags, links and metadata keys of a node are removed from its `extend` blocks. Instance metadata is patched on the effective map (inherited keys are copied first); a patch LikeC4 would read differently, as an own map cannot be empty, is rejected on `metadata.<key>`.
- Removals cascade: a node takes its subtree, its `extend` blocks and every deployment relationship touching it; an instance takes the relationships touching it. A removal is rejected while a deployment view rule refers to what it removes, or when a surviving reference would link elsewhere.
- Every deployment write checks what it introduces before writing and throws `InvalidWriteError` naming the option: undeclared deployment node kind, relationship kind or tag; invalid style value; a name or id already used; an `element` or endpoint that does not resolve as LikeC4 links it; a self or parent-child relationship; an `extend` of an instance; a new name that would change what an existing reference links to.
- `apply` operations with the same fields: `addDeploymentNode` (`parent` optional), `updateDeploymentNode`, `removeDeploymentNode`, `addDeploymentInstance`, `updateDeploymentInstance`, `removeDeploymentInstance`, `addDeploymentRelationship`, `updateDeploymentRelationship` and `removeDeploymentRelationship` (selector `source`, `target`, `matchKind`, `matchTitle`), `addDeploymentExtend`, `removeDeploymentExtend`. Validated as a whole before anything is written; errors name `mutations[i].<path>`.
- Exported types of the new API: `DeploymentNodeInfo`, `DeploymentInstanceInfo`, `DeploymentRelationshipInfo`, `DeploymentEndpoint`, `DeploymentNodeKindDefaults`, the filter, option, patch, selector and result types.

## [0.8.0] - 2026-10-10

### Breaking
- Write calls check the identifiers and string parameters they introduce before anything is written, and throw the new `InvalidWriteError` (`field`, `detail`) naming the offending option; no file changes. `apply` exits with code 1 naming `mutations[i].<field>`; the single-purpose CLI commands name the option. Rejected now, written before:
  - an element name or view id that is not one LikeC4 identifier or is a reserved word (`this`, `it`, `self`, `super`, `likec4lib`, `global`) — an empty view id wrote an unnamed view;
  - an element name already declared at the same FQN in a loaded file (a sibling in the parent's body or in an `extend` of the parent, or another root element), and a view id already used by a view of any type;
  - a `kind` that is not one identifier, a relationship endpoint or view `target` that is not identifiers joined by `.`;
  - an `autoLayout` that is not a direction optionally followed by whole-number rankSep and nodeSep;
  - a style value that is not a value of its field (keyword sets of the installed grammar, a theme color or a custom color declared in a loaded file, a percentage from 0% to 100%, a library icon that exists, a URI other than `file://`, `none`, a boolean), and a style field the style type does not have;
  - an `includes` item of a deployment view that uses `with { ... }`.
  - a style value with a comment (`// ...`, `/* ... */`) or a separator (`red;`): written into an existing one-line style block, `color: 'red // x'` commented out the fields after it on that line (`//` inside a URI is not a comment and stays accepted).
  Such values could add other DSL than asked for (`autoLayout: 'LeftRight\n exclude a'` wrote an `exclude` rule) or produced text LikeC4 rejects or ignores.
- Writes LikeC4 would reject semantically are refused before writing, with an `InvalidWriteError` naming the field: an undeclared element kind (`addElement`), an undeclared tag (`addElement`, `updateElement`, `addRelationship`, `updateRelationship`), a relationship endpoint that does not resolve, a self or parent-child relationship (`addRelationship`), and an element view `target` that does not resolve (`addView`). Endpoints are resolved the way LikeC4 links them from the `model` block they are written into (unique descendants included), so `addRelationship('app.gateway', 'app.cache')` is rejected when `app.cache` links to `app.gateway.cache`.
- `addElement` is rejected (field `name`, nothing changed) when the new element would change what an existing reference links to — a relationship endpoint, an `extend a -> b` endpoint, an `extend X` target or a view's `of` target that resolved before and would then resolve to another element or not at all. E.g. with `app.api` the only `api`, a model-level `api -> other` stops resolving once `other.api` is added (LikeC4: `Could not resolve reference`); a new direct child `app.api` would take over `app.api` from the unique descendant `app.inner.api`. References in view rules, dynamic view steps and the deployment model are not checked.
- Only the values a call introduces are checked: problems already in the files do not block valid writes. Only the loaded files are known: a kind, tag, custom color or element declared in a file that is not loaded is rejected.

### Added
- `InvalidWriteError`, exported.

### Bugfix
- Text inserted into an existing block is laid out on lines of its own (lc4m-15.27). A property, tag, link, `style` or `metadata` block added to a one-line body (`a = service { description 'd' }`, `a -> b { }`), and an element, relationship or view added to a one-line parent body, `model { }` or `views { }` block, now spreads the block over several lines, indented one level deeper than its owner, with the closing `}` on its own line. Before, the new text was written on the `{` line and the `}` was moved to the end of the inserted text. Into a body already written over several lines, a property no longer gets the indentation of the `}` line added to its own and no longer pulls the `}` to the start of the line; inserted tags are no longer followed by an empty line.
- Metadata values (and array items) with line breaks are written as Markdown strings `'''...'''` instead of being flattened to one line (lc4m-15.27), so LikeC4 reads back the lines written — e.g. YAML or JSON payloads. Single-line values keep the `'...'` form.
- Written text uses the file's line ending (lc4m-15.27): in a file with CRLF line endings, every inserting write (`addElement`, `addRelationship`, `addView`, `updateElement`, `updateRelationship`) used to add LF-only lines, leaving the file with mixed line endings. The line ending is that of the file's first line break.
- A `\/` in a view or element title (`addView`, `addElement`, `updateElement`) is written as is — LikeC4's escape for a literal slash in a title, where `/` separates view folders — instead of as `\\/` (lc4m-15.27). LikeC4 reads either form as a literal slash; with the documented form the library's `getElement().title` now agrees with LikeC4's (`Cost / Benefit` instead of `Cost \/ Benefit`). Other backslashes are still escaped.
- `updateElement({ style })` and `updateRelationship({ style })` merge the patch into the existing `style { }` block in place (lc4m-15.27). Patched values are rewritten where they are written and missing fields added at the end of the block; comments, other fields, `:` / `;` separators and indentation are kept. Before, the whole block was regenerated, which dropped comments and could mis-indent it.

## [0.7.1] - 2026-10-08

### Bugfix
- CLI `apply`: `addView` accepts `includes` (an array of strings, one `include` rule per item, in order) and passes it to the library. Before 0.6.0 the field was silently dropped; since 0.6.0 it was rejected as an unknown field.
- `addView({ includes })` (library and CLI): one leading `include` keyword followed by whitespace is stripped, so `"include *"` writes `include *` instead of `include include *`. Each item must form exactly one `include` rule of the view's type — an empty item, a bare `include`, an item LikeC4 cannot parse, or one that would add another rule, a view property or another view (`"* exclude x"`, `"*\n autoLayout LeftRight"`) is rejected before anything is written (`apply`: exit code 1 with the path `mutations[i].includes[j]`; library: throws).
- Without `includes` the behaviour is unchanged: an element view gets `include *`.

## [0.7.0] - 2026-10-08

### Breaking
- Effective values include the **specification defaults of the element / relationship kind**, applied as LikeC4 1.59.4 does, before `extend` blocks: `title`, `summary`, `description`, `technology`, `tags` and `links`.
  - Tags are ordered kind, then own, then `extend` (duplicates dropped).
  - Own links replace the kind's links; the kind's links apply only when there are none of its own.
  - Elements: summary / description / technology fall back to the kind value when the element has none.
  - Relationships: description / technology fall back to the kind value when absent; an own `''` overrides.
- `ElementInfo.title` is always defined: the element's own title, else the kind title, else the element name (as LikeC4 computes it). The title as written stays available in `declared`.
- `removeElement().removedRelationships[].title` and the CLI `list-elements` / `get-element` output show effective titles.
- Writes never edit the specification: kind defaults are read-only. After `updateElement({ tags: T })` the effective tags are the kind's tags followed by `T`; `links: []` brings back the kind's links; `title: ''` / `label: ''` falls back to the kind title (elements: then the element name).

### Added
- `ElementInfo.fromSpecification` and `RelationshipInfo.fromSpecification` (kind, file, source range, the defaults the kind declares); exported type `KindDefaults`.
- CLI `get-element` prints the location of the kind specification that contributes defaults.

### Known gaps
- Style / notation defaults, `multiple`, and technology derived from an icon (which depends on project configuration the library does not read) are not reported.

## [0.6.0] - 2026-10-08

### Breaking
- Relationship endpoints are reported and matched as absolute FQNs, resolved the way LikeC4 links references (relative names inside element bodies, `this` / `it`, sourceless `-> x`, `extend` bodies, elements declared in other files). `RelationshipInfo.sourceFqn` / `targetFqn` and the `getRelationships({ sourceFqn, targetFqn })` filters previously carried the reference text as written (e.g. `'api'` for `api -> db` inside `app`); they now return `'app.api'`. Model-level references that were already absolute resolve to the same value. Unresolvable (e.g. ambiguous) names stay as written.
- `getElement().title` prefers the inline title over a body `title` property, as LikeC4 does.
- Invalid tag names (anything that is not a single token of the grammar's `Id` rule — e.g. `1a`, `a b`, `true`, `true-x`, or keywords such as `title` / `with`) and invalid link URLs (whitespace, or not `scheme://…`, `/…`, `./…`, `../…`, `@alias/…`) now throw. Previously tags were written as-is and URLs were silently rewritten.
- CLI `apply` validates the mutations file before touching any `.c4` file and fails with exit code 1 naming the location (e.g. `mutations[0].tags: expected an array of strings, got a string`). Unknown fields are rejected too — top-level keys other than `mutations`, fields an op does not accept, and unknown keys inside `style` objects and `links` entries — so a typo such as `tag` instead of `tags` now fails instead of being silently ignored.
- Metadata keys must be valid LikeC4 identifiers (as the grammar's `Id` rule accepts them): keys such as `1abc`, `-x`, `_`, `true`, `true-x` or keywords like `title` and `metadata` now throw before any text is generated. Previously they produced text that failed to parse, or `generateElement` returned invalid DSL.
- `getSpecification()` returns the merged specification of all files (names in first-declaration order, a name declared in several files listed once) instead of only the first file's.
- Metadata maps returned by the library have a null prototype.
- `getElement` / `listElements` return **effective** `tags`, `links` and `metadata`: the element body merged with every `extend` block of that element in all files, as LikeC4 1.59.4 does. Tags are a union (all comma-separated groups); links are concatenated and keep duplicates; metadata reads only the first `metadata { }` block of each body, values are dedented/trimmed and empty values dropped, then grouped per key (one value → string, several → array). Effective link labels are collapsed to one line. The declarative form is available as `ElementInfo.declared`, and each contributing block as `ElementInfo.extendedBy[]` (file, source range, contribution).
- `updateElement` `tags` / `links` / `metadata` act on the effective value: new values go into the declaration; the patched tags, links or metadata keys are also removed from every `extend` block of exactly that element, in every file (empty `extend` blocks are left in place). A metadata `null` removes the key from every `metadata` block; an emptied first block is kept as `metadata { }` while later blocks still have attributes, so hidden blocks never become effective. The same multi-block metadata handling applies to `updateRelationship`.
- `updateElement` returns `{ changedFiles: string[] }` instead of `void`.
- `getRelationships` returns **effective** `tags`, `links` and `metadata`: the relationship merged with every `extend a -> b { … }` block that applies to it, as LikeC4 1.59.4 does (matched by resolved source / target, kind — an undeclared kind counts as none — title — an untitled relationship by its kind's spec title — and direction). Values are normalized as for elements; a link from a block is dropped when the same url and label are already present. New `RelationshipInfo.declared` and `RelationshipInfo.extendedBy`.
- `updateRelationship` `tags` / `links` / `metadata` act on the effective value: patched tags, links and keys are also removed from every matching `extend a -> b` block in every file. A `label` that changes the title is written into those blocks. An update is rejected (nothing changes) when it would change a block shared with another relationship, or when a label change would move blocks onto another relationship or pull blocks of the new title onto this one. Label / tags / links / metadata updates are rejected while any file has syntax errors. Returns `{ changedFiles }` instead of `void`.
- `getElement` / `listElements` / `getRelationships` report `title`, `summary`, `description` and `technology` normalized as LikeC4 reads them: dedented and trimmed, inline technology on one line, Markdown as its content; an empty Markdown title or technology is no value. An inline value overrides the body as in LikeC4 (title and technology whenever written, summary / description when non-empty); among repeated body declarations the last one counts.
- A metadata patch edits the first `metadata` block attribute by attribute instead of rebuilding it: one-line blocks stay on one line, comments and untouched attributes keep their exact text.
- A tags / links / metadata `updateElement` is rejected while any loaded file has syntax errors. Atomicity is in memory only; the CLI writes files one by one.
- `fromFiles` / `WorkspaceIndex` reject two file names that denote the same path (e.g. `a.c4` and `./a.c4`).

### Bugfix
- `ElementInfo.summary` is reported (it was missing); inline element summary / technology (`a = service 'T' 'S' 'K'`) and inline relationship description / technology (`a -> b 'T' 'D' 'K'`) are read, and updates replace them where they are written instead of writing a body value they override.
- Updating `summary` / `description` / `technology` rewrites every declaration of the key; LikeC4 reads the last one, so editing only the first was a silent no-op.
- Markdown (`'''…'''`) summary and description values are read; they were reported as undefined.
- `RelationshipInfo.kind` reports the `.kind` form (`x .calls y`) and `matchKind` matches it.
- Tags written on the relation line (`x -> y 'T' #a`) are read; `updateRelationship` replaces or clears them in place and removes body tags too.
- `removeRelationship` / `removeElement` remove `extend a -> b` blocks that applied only to removed relationships or point at removed elements.
- Tags written as comma-separated groups (`#a, #b #c`) are read completely; previously only the last group was returned (elements and relationships).
- Links written as `link: url` are read for elements and relationships.
- Replacing `links` no longer deletes properties declared between two `link` lines (elements and relationships).
- `removeElement` now actually removes relationships whose source or target is the removed element or one of its descendants, in every file; `removedRelationships` lists exactly what was removed. All files are restored if a step fails.
- Removing an element or relationship no longer joins neighbouring lines or pulls the next line into a trailing `//` comment.
- `updateElement({ title })` updates titles declared in the element body (every declaration), instead of adding a second inline title.
- `removeRelationship` searches all files, not only the first file with a `model` block, and matches by absolute FQN (falling back to the reference text as written).
- Brace handling no longer misreads block comments, `'''…'''` strings or unquoted URLs such as `link https://…`: `validate()` no longer reports false brace errors and edits on such files are no longer rejected.
- Properties added to an element whose first child sits on the `{` line are inserted before the child.
- Metadata keys named like `Object.prototype` members (`__proto__`, `constructor`) are kept as data.
- Merging metadata keeps untouched attributes byte-for-byte, including boolean and markdown values; reads now include boolean (`'true'` / `'false'`) and markdown values.
- Relationships declared inside `extend` blocks are now returned by `getRelationships`.
- Elements declared inside `extend X { … }` blocks (in any file) are found by `getElement`, `listElements`, `getElementSource`, `updateElement`, `removeElement` and `addElement`, and appear in their parent's `children`. `removeElement` also deletes every `extend` block that targets the removed element or one of its descendants; relationships inside those blocks are listed in `removedRelationships`.

### Dependencies
- `@likec4/core` `^1.59.4` (LikeC4's path ordering) and `strip-indent` `^4.1.1` (LikeC4's value dedenting) are direct runtime dependencies; both were already installed through `@likec4/language-server`.

### Added
- `ElementInfo.declared` and `ElementInfo.extendedBy`; exported types `ElementDecorations`, `ExtendContribution`, `SourceRange`, `UpdateElementResult`, `WorkspaceDocument`, `WorkspaceDocumentAst`, `ExtendBlockRef`, `ExtendElementNode`. `WorkspaceIndex` accepts `{ file, ast }` documents and has `extendBlocks(fqn)`.
- CLI `get-element` prints the `extend` blocks that contribute to an element.
- `WorkspaceIndex.extendRelationBlocks()` / `effectiveIdentity()`; exported types `UpdateRelationshipResult`, `ExtendRelationBlockRef`, `ExtendRelationNode`, `RelationIdentity`.
- `WorkspaceIndex` export (with `children(fqn)`) and an optional second parameter `new C4Query(ast, workspace?)` for cross-file reference resolution.

## [0.5.0] - 2026-10-07

### Breaking
- Minimum Node.js is now `>=22.22.3`, matching the requirement of `@likec4/language-server` (`>=22.22.3` since 1.57.0).
- CLI: passing unexpected positional arguments to a command is now an error (Commander 13+ default), e.g. `likec4-mutator validate --dir ./c4 extra` exits with code 1 and `error: too many arguments for 'validate'. Expected 0 arguments but got 1: extra.`. Previously such arguments were silently ignored.

### Dependencies
- `@likec4/language-server` `^1.55.0` → `^1.59.4`. Tests now run against the same version a clean install resolves to.
- `esbuild` `0.27.4` → `0.28.2`, matching the optional peer pinned by `@likec4/language-server@1.59.4`. A clean install now contains a single esbuild copy instead of two.
- `commander` `^12.0.0` → `^15.0.0`.
- Dev: `vitest` `^3` → `^5`, `tsx` → `^4.23.15`, `@types/node` `^25` → `^22` (types now match the minimum supported Node.js).
- Release workflow runs on Node.js 22.

### Internal
- Build tool switched from `tsup` to `tsdown`; `typescript` `^5.4` → `^7.0.2`. Public exports (runtime and type) are unchanged; the emitted `.d.ts` type-checks for consumers on TypeScript 5.9 and 7.
- `tsconfig.json` lists `"types": ["node"]` explicitly (required since TypeScript 6).

## [0.4.2] - 2026-05-03

### Bugfix
- `updateElement` and `updateRelationship` no longer produce parse errors when adding a property block (`metadata`, `links`, `style`) or a property line (`summary`, `description`, `technology`) for the first time on a body that already contains child elements. Previously the new content was spliced in before the body's closing `}`, which placed it AFTER existing children — the LikeC4 grammar requires `(properties* tags*) children*` ordering, so this produced `Expecting token of type '}' but found …`. The insertion point now lands before the first child whenever children are present.
- `updateElement.metadata` / `updateRelationship.metadata` with a `null` patch that deletes every remaining key no longer squashes the previous and following lines together. `expandRangeToConsumeSurroundingNewlines` previously ate both surrounding newlines on plain deletion; the deletion path now preserves the trailing newline so adjacent body content keeps its own line.

### Internal
- New shared helper `findInsertOffsetBeforeChildren` (`src/mutator/cst-helpers.ts`) implements the "insert before first child, fall back to before closing brace" routing used by both fixes.
- `expandRangeToConsumeSurroundingNewlines` accepts an optional `{ consumeTrailingNewline?: boolean }` (default `true` — backward compatible).

## [0.4.1] - 2026-05-01

### Bugfix
- Pin `bundle-require` and `esbuild` as direct dependencies. Upstream
  `@likec4/config` declares them as optional peer dependencies, so a clean
  `npm install likec4-mutator` did not pull them and the first runtime call
  failed with `ERR_MODULE_NOT_FOUND: Cannot find package 'bundle-require'`.

## [0.4.0] - 2026-05-01

### Breaking changes
- `updateElement.tags`: was APPEND, now REPLACE. Migration: read existing tags first and pass full union if append behaviour is needed. Empty array `[]` clears all tags.
- `updateElement.style`: was full REPLACE, now MERGE per-field. Migration: pass full style object to reproduce the old replace-all behaviour.

### Features
- Add `updateRelationship` operation: update label, description, technology, tags, links, metadata, style on existing relationships. Disambiguate parallel relationships via `matchKind` / `matchTitle`. Available via the programmatic API and the `apply` batch (no standalone CLI command).
- Support array values in metadata: `Record<string, string | string[]>` for `addElement`, `updateElement`, `addRelationship`, `updateRelationship`. Empty arrays are rejected (LikeC4 grammar limitation).
- `null` sentinel in metadata patch deletes a key (applies to `updateElement` and `updateRelationship`).
- Read API: `ElementInfo.metadata`, `ElementInfo.links`, `RelationshipInfo.{kind, tags, links, metadata}` are now exposed.

### Internal
- Verified standalone `LangiumParser.parse()` supports the `MetadataArray` AST type without a linking phase (see `research/spike-array-metadata.mjs`).
- AST shape probe for tag / style / relation-style `$type` strings (`research/spike-ast-shapes.mjs`).
- Codegen preserves original array literal formatting on round-trip for keys not modified by the patch (multi-line vs inline).
- Extracted shared CST helpers (`src/mutator/cst-helpers.ts`) and metadata read/merge/write logic (`src/mutator/metadata-ops.ts`); replaced naive `findClosingBrace` in `relationship-ops.ts` with the string-literal-aware version.

## [0.3.2] - 2026-04-30
- [BUGFIX] Drop NoMCPServer import — incompatible with @likec4/language-server >=1.55.0 which removed MCP server module
- Bump @likec4/language-server dependency from ^1.53.0 to ^1.55.0

## [0.3.1] - 2026-03-25
- [BUGFIX] Fix updateElement duplicating metadata, links, and style blocks — now replaces existing blocks
- [BUGFIX] Fix addElement inserting child inside sibling element due to naive backward brace scan
- [BUGFIX] Add automatic rollback when mutation produces parse errors (Level 1 validation)
- [FEATURE] Add brace balance check to validate() for structural damage detection (Level 2 validation)
- Stable sort in applyEdits for deterministic same-offset edit ordering

## [0.3.0] - 2026-03-22
- [FEATURE] Add GitHub Actions workflow for automated npm publish and GitHub Release on version tag
- Add author and keywords to package.json for npm discoverability

## [0.2.1] - 2026-03-21
- [BUGFIX] addView now adds `include *` by default for element views
- [FEATURE] addElement returns created FQN (CLI outputs it to stdout)
- [FEATURE] removeElement returns list of removed relationships (CLI outputs them)

## [0.2.0] - 2026-03-21
- [FEATURE] Full element property support: summary, tags, links, metadata, style block (shape/color/icon/opacity/border/multiple/size/padding/textSize/iconPosition/iconColor/iconSize)
- [FEATURE] Full relationship property support: technology, tags, links, metadata, style (line/color/head/tail)
- [FEATURE] Standalone CLI commands: update-element, remove-element, remove-relationship
- [FEATURE] CLI add-element --summary and --tags flags
- [FEATURE] Batch apply supports all 6 operations with full properties
- [BUGFIX] Fix fuzzy matching in removeRelationshipEdit — exact FQN matching only
- [BUGFIX] Fix tag # prefix stripping (prevents ##tag)
- Security: URL sanitization, metadata key validation, path traversal protection, JSON input validation
- Code quality: extract shared helpers, clean public API surface, exhaustive switch checks

## [0.1.0] - 2026-03-21
- [FEATURE] Initial release: C4Parser for parsing .c4 files via @likec4/language-server (Langium standalone)
- [FEATURE] Query layer: getElement, listElements, getRelationships by FQN with CST positions
- [FEATURE] Mutation operations: addElement, updateElement, removeElement, addRelationship, removeRelationship, addView via CST text replacement
- [FEATURE] CLI: validate, list-elements, get-element, add-element, add-relationship, apply (batch JSON mutations)
- [ARCHITECTURE] Text replacement mutation engine using CST positions from Langium parser
- [BUGFIX] Fix fuzzy matching in removeRelationshipEdit — use exact FQN matching only
