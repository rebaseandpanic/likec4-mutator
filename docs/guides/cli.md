# CLI

[Documentation](../README.md)

The CLI exposes the library's reads and writes. Use an operation command for a single write, or [`apply`](#apply) to run several operations with the same fields and checks. [Read commands](#read-commands) return the library's values. `validate` checks a model the way `likec4 validate` does.

## Project selection

`list-projects` lists each project ID, root and contributing source paths.
`--json` also reports `editableFiles` separately from the contributing `files`.
Use each entry's `id` as the exact `--project` selector. Model
reads, standalone writes and `apply` use the sole configured project by default.
A directory with no config uses `default`. With several configured projects,
pass `--project`. An explicit `--project default` selects loose files even when
there is one named project. Unknown or missing required selectors report the
available IDs. `validate` without a selector checks the whole workspace.

```bash
likec4-mutator list-projects --dir ./architecture --json
likec4-mutator get-project-config --dir ./architecture --project storefront --json
likec4-mutator list-elements --dir ./architecture --project storefront --json
likec4-mutator validate --dir ./architecture --project storefront
```

Directory reads apply LikeC4 defaults even for a config-free workspace. Project
configs use JSON5. Include and inheritance paths stay inside the workspace.
Discovered executable configs fail with a file-specific error, so loading a
model cannot run project code. [Project configuration](library.md#project-configuration-files) · [Read migration](library.md#migrating-to-0160)

## Files

Every command discovers LikeC4 sources (`.c4`, `.likec4`, `.like-c4`) and any project configurations under `--dir`. Discovery skips `node_modules`, `.git`, `.svn`, `.yarn`, and `.pnpm` directories. It follows directory links only within the tree. A source path that leaves the tree, a directory cycle, or multiple paths to the same real source file cause loading to fail before source contents are read. References between files of different extensions resolve, and a write chooses its default file among eligible files of any extension. With no sources, `validate` exits 1, a read succeeds with an empty result, and a write fails when it needs a missing file or declaration.

An in-place edit writes only changed, editable sources of the selected project. A separate destination receives all its editable sources at their original workspace-relative paths. Unchanged sources are copied byte for byte. Shared, foreign and excluded sources, configs, manual layouts and resources stay in the input workspace.

LikeC4 source files can begin with a single UTF-8 byte order mark (BOM).
Edits preserve this signature and the existing line-ending convention.

Use the loaded workspace-relative names for file selectors and occurrence addresses.
Input accepts the host path separator, including `\` on Windows. Reported file keys
use `/`. A file excluded from a project cannot be selected for its edits.

For a workspace with project configuration, use a physically separate `--output` directory that neither contains nor is inside the input workspace. Its files form an overlay to apply to a matching workspace with its existing configs, providers and shared sources. With no configuration, an explicit destination that resolves to the input directory is in-place, including through a symlink. A distinct nested destination is a copy. The CLI checks every target for escapes, invalid file or directory types, and collisions with other targets or input files before creating directories or writing files. Both modes reject an existing write target with multiple hard links.

### Include threshold warnings

Every command that successfully loads `--dir` writes one line to stderr for
each [include file threshold warning](library.md#include-file-threshold-warnings),
in workspace order. For example, a project with a threshold of 30 and 31 files
under `shared` produces this line.

```text
Warning: [include-file-threshold] Loaded 31 files from include path shared (project: storefront) (threshold: 30). Large include directories may slow workspace loading. Consider adjusting "include.fileThreshold" or "include.maxDepth" in the project configuration.
```

The directory is relative to the workspace, with `.` for the root. In directory
names and project IDs, control characters and the Unicode line and paragraph
separators appear as `\u` followed by four lowercase hexadecimal digits.
Each warning occupies one physical line, even for a name containing a newline.

`--project` leaves the full set of warnings intact. They appear before the
command's result or any later error. A failure before or during loading produces
no warnings. Warnings leave stdout, `--json` output, exit codes and written files
unchanged.

### Apply a configured overlay

Export the selected project's editable sources to a separate output, then apply
them at their original paths in a matching copy. Keep that copy's config files,
providers and shared sources so imports and references resolve during validation.

```bash
likec4-mutator update-element --dir ./architecture --project storefront \
  --fqn storefront --title 'Storefront API' --output ./overlay
mkdir ./verification
cp -R ./architecture/. ./verification/
cp -R ./overlay/. ./verification/
likec4-mutator validate --dir ./verification
```

## Operation commands

The command of an operation is the operation name in kebab-case, except the five commands that existed before the others (`add-element`, `add-relationship`, `update-element`, `remove-element`, `remove-relationship`), which keep their names, flags and output.

Standalone writes default to in-place. Select the editable project with `--project <id>`. [Selection rules](#project-selection)

| `apply` operation | Command |
| --- | --- |
| `addImport` | `add-import` |
| `addBlock` | `add-block` |
| `removeBlock` | `remove-block` |
| `updateImport` | `update-import` |
| `removeImport` | `remove-import` |
| `addLibraryIcon` | `add-library-icon` |
| `removeLibraryIcon` | `remove-library-icon` |
| `renameLibraryIcon` | `rename-library-icon` |
| `addElement` | `add-element` |
| `updateElement` | `update-element` |
| `removeElement` | `remove-element` |
| `renameElement` | `rename-element` |
| `moveElement` | `move-element` |
| `addKind` | `add-kind` |
| `updateKind` | `update-kind` |
| `addTag` | `add-tag` |
| `updateTag` | `update-tag` |
| `addColor` | `add-color` |
| `updateColor` | `update-color` |
| `renameColor` | `rename-color` |
| `removeColor` | `remove-color` |
| `renameKind` | `rename-kind` |
| `removeKind` | `remove-kind` |
| `renameTag` | `rename-tag` |
| `removeTag` | `remove-tag` |
| `addElementExtend` | `add-element-extend` |
| `addRelationshipExtend` | `add-relationship-extend` |
| `updateElementExtend` | `update-element-extend` |
| `removeElementExtend` | `remove-element-extend` |
| `updateRelationshipExtend` | `update-relationship-extend` |
| `removeRelationshipExtend` | `remove-relationship-extend` |
| `addRelationship` | `add-relationship` |
| `updateRelationship` | `update-relationship` |
| `removeRelationship` | `remove-relationship` |
| `addView` | `add-view` (optional `--steps <json>` for dynamic views) |
| `updateView` | `update-view` |
| `renameView` | `rename-view` |
| `moveView` | `move-view` |
| `removeView` | `remove-view` |
| `addViewRule` | `add-view-rule` |
| `updateViewRule` | `update-view-rule` |
| `moveViewRule` | `move-view-rule` |
| `replaceViewRule` | `replace-view-rule` |
| `removeViewRule` | `remove-view-rule` |
| `addViewRuleItem` | `add-view-rule-item` |
| `updateViewRuleItem` | `update-view-rule-item` |
| `removeViewRuleItem` | `remove-view-rule-item` |
| `addViewRuleTarget` | `add-view-rule-target` |
| `updateViewRuleTarget` | `update-view-rule-target` |
| `removeViewRuleTarget` | `remove-view-rule-target` |
| `updateViewsBlock` | `update-views-block` |
| `addViewsBlockStyle` | `add-views-block-style` |
| `updateViewsBlockStyle` | `update-views-block-style` |
| `removeViewsBlockStyle` | `remove-views-block-style` |
| `addViewsBlockStyleTarget` | `add-views-block-style-target` |
| `updateViewsBlockStyleTarget` | `update-views-block-style-target` |
| `removeViewsBlockStyleTarget` | `remove-views-block-style-target` |
| `addGlobalPredicateGroup` | `add-global-predicate-group` |
| `addGlobalDynamicPredicateGroup` | `add-global-dynamic-predicate-group` |
| `addGlobalStyle` | `add-global-style` |
| `addGlobalStyleGroup` | `add-global-style-group` |
| `updateGlobalStyle` | `update-global-style` |
| `addGlobalRule` | `add-global-rule` |
| `updateGlobalRule` | `update-global-rule` |
| `removeGlobalRule` | `remove-global-rule` |
| `addGlobalRuleItem` | `add-global-rule-item` |
| `updateGlobalRuleItem` | `update-global-rule-item` |
| `removeGlobalRuleItem` | `remove-global-rule-item` |
| `addGlobalTarget` | `add-global-target` |
| `updateGlobalTarget` | `update-global-target` |
| `removeGlobalTarget` | `remove-global-target` |
| `renameGlobal` | `rename-global` |
| `removeGlobal` | `remove-global` |
| `addViewFlow` | `add-view-flow` |
| `addViewFlowPart` | `add-view-flow-part` |
| `updateViewFlow` | `update-view-flow` |
| `updateViewFlowPart` | `update-view-flow-part` |
| `removeViewFlowPart` | `remove-view-flow-part` |
| `moveViewFlowPart` | `move-view-flow-part --from <json> --to <json>` |
| `addViewStep` | `add-view-step` |
| `addViewChain` | `add-view-chain --chain <json> [--path <json>]` |
| `addViewChainSegment` | `add-view-chain-segment --address <json> --at <number> --segment <json>` |
| `removeViewChainSegment` | `remove-view-chain-segment --address <json>` |
| `updateViewStep` | `update-view-step` |
| `moveViewStep` | `move-view-step` |
| `removeViewStep` | `remove-view-step` |
| `addViewParallel` | `add-view-parallel` |
| `addDeploymentNode` | `add-deployment-node` |
| `updateDeploymentNode` | `update-deployment-node` |
| `removeDeploymentNode` | `remove-deployment-node` |
| `addDeploymentInstance` | `add-deployment-instance` |
| `updateDeploymentInstance` | `update-deployment-instance` |
| `removeDeploymentInstance` | `remove-deployment-instance` |
| `addDeploymentRelationship` | `add-deployment-relationship` |
| `updateDeploymentRelationship` | `update-deployment-relationship` |
| `removeDeploymentRelationship` | `remove-deployment-relationship` |
| `addDeploymentExtend` | `add-deployment-extend` |
| `removeDeploymentExtend` | `remove-deployment-extend` |
| `updateDeploymentExtend` | `update-deployment-extend` |
| `editMetadataOccurrence` | `edit-metadata-occurrence` |

The fields of each operation are described in [Batch mutations format](batch-mutations.md#batch-mutations-format); `likec4-mutator <command> --help` lists the flags of a command.

`add-kind`, `add-tag`, `add-color` and the four `add-global-*` commands accept `--block '{"file":"spec.c4","index":1}'` to select the second [block of the required type](write-behavior.md#placement-and-file-choice). A separate `--file` must agree.

`rename-color --name brand --new-name accent` changes the [palette declaration and typed uses](specification.md#palette-and-tag-colors). A refusal identifies `--name` or `--new-name` and lists affected locations, including the project for a use outside the selected project.

`remove-color --name brand` rejects a used color. Add `--replacement accent` to rewrite all uses, or `--cascade` to [remove the referring properties](specification.md#removing-a-color-in-use). Supplying both fails on `--replacement`. A cascade with uses prints an extra line such as `removeColor: cascade removed model.c4:2:34 (color-reference), model.c4:2:50 (icon-color-reference)`. With `--json`, only a cascade includes `result.cascaded`, even when empty.

`update-kind --type element --name service --unset-style` removes all style blocks and their own comments. Use `--type deploymentNode` for a deployment node kind. A relationship kind or combining the reset with `--style` fails on `--unset-style`. The `--style` flag takes a JSON object and rejects `--style null`. With no style block, the reset alone succeeds with an empty `changedFiles` list. The success line remains `  updateKind: changed the element kind 'service'` for this example.

The palette examples print `renameColor: renamed the color 'brand' to 'accent'` and `removeColor: removed the color 'brand'`. A missing, duplicate or read-only color or uneditable use fails on `--name`. Invalid or occupied new names fail on `--new-name`. An invalid replacement fails on `--replacement` even when the color has no uses. The [comment rule](write-behavior.md#block-occurrences) applies to both a cascade and a whole kind style reset.

All three commands return `result.changedFiles` with `--json`. Each removed use in `result.cascaded` includes the original `file`, `line`, `column`, `role` and applicable `view`, `viewsBlock` or `global` context.

For `add-element`, `add-relationship` and `move-element`, use `--block '{"file":"model.c4","index":1}'` for top-level placement. A move to the top level uses `--unset-parent`. See [model blocks](model.md#choosing-a-model-block).

For `add-element-extend`, `add-relationship-extend` and `add-deployment-extend`, give `--file` or `--block <json>`. If you give both, the files must agree.

The top-level forms of `add-deployment-node`, `add-deployment-relationship` and `move-deployment-node` take `--block '{"file":"ops.c4","index":1}'`. For a root move pass `--unset-parent`. Read the resulting ID with `--json`.

### Editing a metadata occurrence

`edit-metadata-occurrence --owner <json> --edit <json>` runs [`editMetadataOccurrence`](text-and-metadata.md#editing-a-metadata-occurrence): `--owner` takes the owner object of `get-metadata-source`, whose file fields take the host's separator or `/`, and `--edit` the edit object. The text output is the lines `apply` prints for the operation ([editMetadataOccurrence](batch-mutations.md#editmetadataoccurrence)); `--json` prints `{"operation": "editMetadataOccurrence", "result": <MetadataOccurrenceResult>}`. A refusal names the field as a flag path, `--owner.<key>…` or `--edit.<field>…`, with `[<reason>]` before the detail when the refusal has a machine reason (a selector shape refusal has none), then each related location the detail does not already name on a line of its own, once.

```bash
$ likec4-mutator edit-metadata-occurrence --dir ./c4 --owner '{"element":"app"}' --edit '{"action":"set","block":1,"key":"owner","occurrence":2,"value":"c"}'
  editMetadataOccurrence: changed model.c4; block 1 read
    subject element app  model.c4:5:3 (45-116)  present  changed  before {"owner":["a","b"]}  after {"owner":["a","c"]}
$ likec4-mutator edit-metadata-occurrence --dir ./c4 --owner '{"element":"app"}' --edit '{"action":"set","block":2,"key":"owner","value":"c"}'
Error: --edit.block: [block-out-of-range] the owner has 1 metadata block
  model.c4:6:5
```

### Editing addressed imports

Copy the item's `address` object from `list-imports --json` into
`ADDRESS_JSON`. The same object works as `--into` for appending and as
`--address` for replacement.

```bash
likec4-mutator add-import --dir ./c4 --project app --provider catalog --name stock --into "$ADDRESS_JSON"
likec4-mutator update-import --dir ./c4 --project app --address "$FRESH_ADDRESS_JSON" --patch '{"project":"inventory"}'
likec4-mutator update-import --dir ./c4 --project app --provider inventory --name product --file app/model.c4 --patch '{"name":"item"}'
```

Use a fresh address after editing its file. `into.file` and `address.file`
accept the host path separator. Malformed JSON is refused on its flag.
Nested errors name the property, for example `--into.kind` or
`--patch.name`. A conflicting `extend` reports `--patch.project` and an
indented `[<project>] <file>:<line>:<column>` location.

Both standalone text output and `apply` print
`  updateImport: updated an import in '<file>'` for a change. A no-op prints
`updateImport: done` in standalone text mode and adds no operation line to
`apply`. Standalone `--json` returns the SDK result in its `result` field.

In `checkout`, move a misplaced root branch at `[0]` to the first branch boundary of the alternative at `[1]`. Both paths refer to the current source.

```bash
npx likec4-mutator move-view-step --dir ./c4 --id checkout --from '{"path":[0]}' --to '[1,0]'
```

A stale guard is reported on `--from.text`. A malformed index is reported at its position, for example `--to[1]`. `--to` identifies a destination that introduces illegal placement, activates an invalid step or suppresses a previously computed step. [Dynamic flow error fields](dynamic-view-steps.md#error-fields)

Pass structured flow arguments as JSON with `--path`, `--flow`, `--part`, `--address` or `--patch` as applicable. To clear a flow or part title, pass `--patch '{"title":null}'`. The standalone `--json` envelope carries the library result, including `implicitFlowRemovals` when cleanup occurs. Text mode prints existing parallel cleanup lines and reports other cleanup events once. [Standalone flow example](dynamic-view-steps.md#edit-the-same-flow-from-the-library-json-or-cli)

### Flags

A command's flags are its operation's fields in kebab-case (`viewId` → `--view-id`, `matchKind` → `--match-kind`), plus `--dir`, `--project`, `--output` and `--json`. A value is encoded by the kind of the field:

| Field | Flag | Example |
| --- | --- | --- |
| text | `--field <text>`, taken literally: `--title null` is the four-letter text, `--title ''` the empty text | `--title 'Payments API'` |
| `TextInput` with explicit form | `--field-text` with a JSON object containing `md` or `txt`. Use one of `--field`, `--field-text` or the applicable `--unset-field`. | `--title-text '{"md":"**Payments**"}'`, `--label-text '{"txt":"sends"}'` |
| a field that accepts `null` (removes the property; for `moveElement`, `parent: null` is the model level) | also `--unset-field`, which passes `null`; giving both is rejected | `update-view --id index --unset-title` |
| a number that accepts `null` (`updateView`'s `order`) | `--field <number>`, plus `--unset-field`; a value that is not a number, or both flags, is rejected | `update-view --id index --order 3` |
| Boolean value (`matchBidirectional`, relationship-kind `multiple`) | `--field true` or `--field false`. `update-kind` also accepts `--unset-multiple`. | `--match-bidirectional false`, `--multiple false` |
| a switch that matters only when on (`cascade`, `bidirectional`, `shared`) | `--field`, without a value | `--cascade` |
| a number (`occurrence`) | `--field <number>`, a JSON number | `--occurrence 2` |
| `tags` | a value that is, as a whole, a JSON array of strings is that list; any other value is a comma-separated list, items trimmed and empty items dropped; `--tags ''` means not given; `--tags '[]'` is the empty list | `--tags internal,backend`, `--tags '["internal"]'` |
| a view selector (`id` of the view writes) | `--id <text>`, a view id taken literally, or `--view-address <json>`, an unnamed view's address `{"file":…,"occurrence":…}`; both, or neither, are rejected on `--id`; invalid JSON or a wrong shape is rejected on `--view-address`, a bad part on `--view-address.file` or `--view-address.occurrence` | `update-view --view-address '{"file":"views.c4","occurrence":2}' --title Overview` |
| the `id` of a new view (`add-view`) | `--id <text>`, a view id taken literally, or `--unnamed`, which passes `null` and creates an unnamed element view; both, neither, and `--unnamed` with `--type dynamic` or `--type deployment` are rejected on `--id` | `add-view --unnamed --type element --target app.api` |
| any other list (`includes`, whose items may contain commas) and every object or list of objects (`links`, `metadata`, `style`, `patch`, `rule`, `step`, `steps`, `address`, `position`, endpoints) | the JSON value as the flag's text | `--links '[{"url":"https://example.com"}]'` |

Use `--style '{"color":null}'` to clear an authored style field on `update-element`, `update-deployment-node`, `update-deployment-instance`, `update-relationship` or `update-deployment-relationship`. You can mix cleared fields and new values in the same JSON object.

`update-view --id v --target cloud.api` sets an element view's `of`, `--extends index --unset-target` switches it to `extends`, and `--unset-target` / `--unset-extends` clear a clause; `--view-address` selects an unnamed view. Refusals land on `--target` or `--extends`, a reference with different outcomes in different projects in the `interpretation-conflict` form. [Changing `of` and `extends`](views.md#changing-of-and-extends)

`update-view --id v --type dynamic` converts a view to another type, with `--unset-target`, `--unset-extends` or `--unset-variant` in the same call when the target type lacks the clause. An `incompatible-conversion` refusal prints the flag (`--type`, the clause flag when the only item is that clause, or `--view-address` for an unnamed view), the detail prefixed `[incompatible-conversion]`, and one indented `<file>:<line>:<column> <kind> <text>` line per item, for example:

```text
Error: --type: [incompatible-conversion] view 'v' cannot be converted from an element view to a dynamic view: 3 items are incompatible, and nothing is removed implicitly
  views.c4:15:10 clause of app
  views.c4:16:13 rule app -> other
  views.c4:17:5 rule global predicate g
```

[Changing a view's type](views.md#changing-a-views-type)

`rename-view --id checkout --new-id payment` renames a named view and rewrites the view references that link to it; text mode prints `  renameView: renamed 'checkout' to 'payment'`, `--json` prints `{"operation": "renameView", "result": {"changedFiles": [...]}}`. A refusal on `--new-id` with reason `interpretation-conflict` lists the reference and each project's binding ([Machine reasons](write-behavior.md#machine-reasons)). Manual layout files are not touched. [Renaming views](views.md#renaming-views)

`add-view`, `update-view` and `move-view` accept `--block '{"file":"ops.c4","index":1}'` for the second `views` block of `ops.c4`. Use `update-view` within one file and `move-view` across files. An address supplies both file and folder. Conflicts with `--file` or `--folder` use `--block`. See [view block selection and refusals](views.md#view-folders-and-views-blocks).

`move-view --id runtime --file ops.c4 --folder Team` moves a view's declaration to another loaded editable file of the project; `--view-address '{"file":"views.c4","occurrence":1}'` selects an unnamed view instead of `--id`, and `--unset-folder` passes `null` for a block without folder. Text mode prints `moveView: done`, and for an unnamed view one more line `address: <file> #<occurrence>`, its address after the move; `--json` prints `{"operation": "moveView", "result": {"changedFiles": [...]}}`, with `address` for an unnamed view. Refusals land on the flag of the input they concern ([Rejected writes](write-behavior.md#rejected-writes), the `moveView` row), the selector and the source before the destination: a malformed `--view-address` on it (or its `.file` / `.occurrence`), an address whose file is not loaded on `--view-address.file`, and one past the unnamed views of its file on `--view-address.occurrence`; a view `--id` names nowhere or more than once, a view in a read-only file, or one holding text the parser could not recover, on `--id` (`--view-address` for an addressed view); a line break in the folder on `--folder`; a destination that is not loaded, read-only or the view's own file, a relative `icon` or `link` in the moved text, and every binding refusal on `--file`. With only `--block`, same-file moves, relative values, loss of project or import visibility and destination syntax errors use `--block`. A duplicate id in the destination and changed reference bindings still use `--file`. [Moving views to another file](views.md#moving-views-to-another-file)

`add-view` takes the creation fields `--tags`, `--links <json>` and, for a dynamic view, `--variant diagram` or `--variant sequence`, with the checks of `update-view`: `add-view --id checkout --type dynamic --tags critical --links '[{"url":"https://example.com","label":"Docs"}]' --variant sequence`. An undeclared tag is refused on `--tags[i]`, an invalid URL on `--links[i].url`, a variant on a non-dynamic view or outside the two values on `--variant`, with nothing written.

Use `add-view --id checkout --type dynamic --steps <json>` to create a view with ordered step, chain and flow objects. Its text result is `addView: done` and its JSON result is `{"operation":"addView","result":null}`. Invalid initial input names `--steps` or the nested field, such as `--steps[0].segments[1].target`.

The chain commands use the dynamic view `--id`. Pass chain specifications and addresses as JSON, and pass the boundary `--at` as an integer. Standalone text prints `addViewChain: done`, `addViewChainSegment: done` or `removeViewChainSegment: done`. With `--json`, the envelope has the corresponding `operation` and a `result` containing `changedFiles`. Rejections name the JSON flag and its nested field where applicable. [Chain examples and error fields](dynamic-view-steps.md#writing-chains)

`move-view-flow-part` takes the named dynamic view `--id`, the JSON part address `--from` and the JSON destination path `--to`. It prints the same cleanup line format as `remove-view-flow-part`, with the operation name `moveViewFlowPart`. A move without cleanup or a no-op prints `moveViewFlowPart: done`. JSON uses `{"operation":"moveViewFlowPart","result":{"changedFiles":[]}}` for a no-op and adds the changed files and any `implicitFlowRemovals` for a write. [Moving branches and handlers](dynamic-view-steps.md#moving-branches-and-handlers)

Use `add-relationship-extend --kind-form dot` to create a logical extension with `.kind` or merge its contributions into an eligible block. `--kind-form bracket` uses the default connector for creation. An existing block keeps its connector. [Creating blocks](model.md#creating-blocks)

Use `update-relationship --unset-label` or `update-deployment-relationship --unset-title` to remove the relationship's own title. Both commands accept `--unset-description` and `--unset-technology`. Select by the original title with `--match-title`.

For a deployment identity edit use `update-deployment-relationship --identity '{"target":{"id":"prod.logs"},"kind":"streams","kindForm":"dot"}'`. Supply the original `--source`, `--target` and any needed `--match-kind`, `--match-title` and `--address` flags. Use JSON `null` inside `--identity` to clear the kind. [Deployment identity and property edits](deployment-writes.md#updating-deployment-relationships)

For logical relationships, pass a JSON object with `--identity`, for example `--identity '{"target":"db","kind":null}'`. Supply the original selector separately.

Use `update-relationship --navigate-to checkout` to choose one uniquely declared dynamic view, or `--unset-navigate-to` to clear all authored navigation. `get-relationships --json` includes the written reference and its resolved target.

Use `--address '{"file":"deploy/production east.c4","occurrence":2}'` on deployment relationship update and remove with the original endpoint and match flags. An ambiguity lists addresses and marks read-only candidates.

The rule item commands take their object arguments as JSON: `--rule`, `--address`, `--before` and `--patch`; `--item` is the item's text, taken literally, and `--type` / `--name` name a global group. The view is `--id` or `--view-address`, as for the other view writes. [Writing rule items](view-rules.md#writing-rule-items)

```bash
likec4-mutator add-view-rule-item --dir ./c4 --id index --rule '{"index":0}' --item 'cloud.db' --before '{"index":1}'
likec4-mutator update-view-rule-item --dir ./c4 --id index --address '{"index":0,"item":{"index":1}}' --patch '{"where":{"at":[],"add":"tag is #next","operator":"and","position":"after"}}'
likec4-mutator remove-global-rule-item --dir ./c4 --type predicateGroup --name services --address '{"index":0,"item":{"index":0}}'
```

The rule target commands take their object arguments as JSON — `--rule`, `--address`, `--before`, `--block`, `--style` and `--at` (`--at '{}'` for a global style) — and `--target` as the target's text, taken literally; `--type` / `--name` name a global style or style group. Each prints `<op>: done`, or `{"operation", "result": { "changedFiles" } }` with `--json`. [Writing rule targets](view-rules.md#writing-rule-targets)

```bash
likec4-mutator add-view-rule-target --dir ./c4 --id index --rule '{"index":1}' --target 'cloud.db' --before '{"index":0}'
likec4-mutator update-views-block-style-target --dir ./c4 --block '{"file":"views.c4","index":0}' --address '{"index":0,"target":{"index":1}}' --target 'cloud.*'
likec4-mutator remove-global-target --dir ./c4 --type styleGroup --name palette --address '{"index":1,"target":{"index":0}}'
likec4-mutator add-global-target --dir ./c4 --type style --name accent --at '{}' --target 'cloud.api'
```

An error names a field inside a JSON flag as `--<flag>.<field>`, for example `Error: --address.item.index: …`, `Error: --address.target.text: …`, `Error: --at.index: …` or `Error: --patch.where.operator: …`. This is the CLI's text form of the nested field path (the same path the SDK reports as `address.item.index` and `apply` as `mutations[i].address.item.index`), not a flag: there is no `--address.item.index` option.

Nested `TextInput` values go directly into their JSON flag, for example `--metadata '{"enabled":false,"owners":[{"md":"**Ops**"}]}'` or `--rule '{"kind":"style","targets":"*","style":{"sizing":"fixed"},"notation":{"md":"**Services**"}}'`. The ordinary scalar flags remain literal, including JSON-looking text. Tagged flags are available only on eligible scalar fields. A flag given twice takes its last value. A value that does not fit its encoding (invalid JSON, a wrong shape, `yes` for `true`), a missing required field, an unknown flag, or a field the library rejects fails the command with exit code 1, the reason on stderr and nothing written. A rejected field carries the detail `apply` gives, with the flag in place of the mutation path. Every command that takes `--links` rejects a malformed link URL on `--links[i].url` before the source is loaded, so also when the `--dir` directory does not exist; the order of link faults is the one of [`apply`](batch-mutations.md):

```
Error: --rule: expected a JSON value, got "{bad" (Expected property name or '}' in JSON at position 1 (line 1 column 2))
Error: --title: cannot be given together with --unset-title
Error: --tags[1]: tag 'nope' is not declared by a specification of the loaded files (`specification { tag nope }`)
Error: --match-bidirectional: expected true or false, got "yes"
```

### Output

For a single-block extension write, supply `--file` and either the element `--fqn` or the ordinary relationship selector flags. Include `--occurrence` when several applicable blocks share that file. Relationship `--position` continues to locate the relationship declaration, while `--file` and `--occurrence` locate the extension. Use `--shared` for an extension that applies to several relationships. [Writing extensions](model.md#writing-extensions)

For deployment placement, use `--extend '{"file":"ext/eu.c4","occurrence":2}'` with the owner argument of `add-deployment-node` or `add-deployment-instance`. For `add-deployment-relationship` include the owner inside the flag as `"node": "prod.eu"`. The top-level `--file` is exclusive with this placement. [Deployment writes](deployment-writes.md)

`add-deployment-relationship` also accepts `--placement top` with optional `--file` and `--block`, or `--placement nested` with an exact deployment declaration in `--source`, for example `--source '{"id":"prod.eu.api"}'`. Both explicit placements reject `--extend`. `--kind-form dot --kind calls` writes a directed `.calls` connector in any placement. [Adding deployment relationships](deployment-writes.md#adding-deployment-relationships)

Text output of a command is every line `apply` prints for its operation (cascade lines and emptied-`par` lines included), without `apply`'s summary line; when `apply` prints none, one line `<operation>: done`. An unnamed view's creation then prints one more line, `address: <file> #<occurrence>`, the new view's address (`apply` prints the same line). The five older commands keep their own lines (`Created element 'app.api'`, ...); `remove-element --cascade` lists the removed constructs after them, in the form `apply` uses.

```bash
$ likec4-mutator rename-element --dir ./c4 --fqn app.api --new-name gateway
  renameElement: renamed 'app.api' to 'app.gateway'
$ likec4-mutator add-view-rule --dir ./c4 --id index --rule '{"kind":"exclude","expression":"db"}'
addViewRule: done
$ likec4-mutator add-view --dir ./c4 --unnamed --type element --target app.api --file views.c4
addView: done
address: views.c4 #2
```

With `--json`, stdout carries only `{"operation": <the apply operation name>, "result": <the library method's value, or null when it returns nothing>}`; `add-view --unnamed --json` prints `"result": {"address": {"file": …, "occurrence": …}}`, a named `add-view` keeps `"result": null`:

```bash
$ likec4-mutator update-view --dir ./c4 --id index --title Overview --json
{
  "operation": "updateView",
  "result": {
    "changedFiles": [
      "model.c4"
    ]
  }
}
```

A rejection prints its reason on stderr and nothing on stdout, with or without `--json`.

For import operations, `--project` selects the workspace project to edit and `--provider` identifies the project written in the import. In batch JSON, the operation's `project` field names the provider, and `apply --project` selects the project to edit.

For removal, give the provider and name (or just the name for a library icon),
with `--file` to distinguish occurrences. Alternatively, pass `--address` with
the occurrence's JSON address from `list-imports --json` or
`list-library-icons --json`. Re-read the address after a change anywhere in its
file. An edit to a different file leaves the address usable. A library icon use
that blocks removal is reported with its project and source location.
[Import and icon batch fields](batch-mutations.md#addimport)

### Renaming a library icon

```sh
likec4-mutator rename-library-icon --dir ./c4 --project app \
  --name tech:team-cache --file app/icons.c4 --new-name bootstrap:team-cache
```

Choose one custom declaration with `--name` and optional `--file`, or use
`--address <json>` from `list-library-icons --json` alone as the selector.
The command accepts host separators in `--file` and `address.file`.
The selector is checked first, then `--new-name`. Empty `--name` and
`--new-name` values count as missing. Errors identify the relevant flag
or nested field such as `--address.kind`. Each offending reference gets
its own `  [project] file:line:column` line on stderr. The full range is
available in the SDK. A refusal writes nothing and leaves stdout empty.

The command rewrites the declaration and all its bound uses. See
[selection, conflicts and derived values](model.md#renaming-a-library-icon).
Text output is `  renameLibraryIcon: renamed '<old>' to '<new>'`, including
when the two names match. With `--json` a same-name success prints
`{"operation":"renameLibraryIcon","result":{"changedFiles":[]}}`.
In place only changed files are written. A separate `--output` receives
all editable files even when no name changed.

### Block commands

Use `list-blocks --file views.c4 --type views --json` to find a destination. Copy its `file` and `index` into `--block`. The [placement table](write-behavior.md#placement-and-file-choice) lists every supported operation. An invalid address, including a missing file or index inside it, and incompatible placement flags fail on `--block`. Destination failures use `--file` when supplied separately and `--block` otherwise. A malformed folder fails on `--folder`. A conflicting folder fails on `--block`.

`add-block --type views --file views.c4 --folder Ops` appends an empty [block](write-behavior.md#block-occurrences). Both `--type` and `--file` are required. Only views accept the optional single-line `--folder`. The success line looks like `  addBlock: added a views block {"file":"views.c4","index":1}`. Pass the JSON address to the next command's `--block`, or read `result.block` and `result.changedFiles` with `--json`. An unknown type fails on `--type`, an unavailable or damaged file on `--file` and an invalid folder on `--folder`.

`remove-block --type model --block '{"file":"model.c4","index":0}'` removes the first model block. It prints `  removeBlock: removed the model block model.c4#0`. JSON includes `result.changedFiles`. Both flags are required. An unknown type fails on `--type`. A dependency refusal on `--block` lists each affected source location. Read the [removal rules](write-behavior.md#block-occurrences) before reusing addresses.

An addressed placement keeps the operation's usual output. See [operation lines](batch-mutations.md#placement-output) for the lines shared with `apply`. `add-element` prints `Created element '<fqn>'` and `add-relationship` prints `Relationship '<source>' -> '<target>' added successfully`. Commands without a batch line print `<operation>: done`. Creating or moving an unnamed view also prints its address.

## Read commands

Each public read of the library has a command (`serialize` aside); `get-element` has two modes. Flags are the method's parameters in kebab-case. The output is readable text, or with `--json` the value the method returns, unchanged.

| Command | Library method | Flags |
| --- | --- | --- |
| `list-projects` | workspace inventory | — |
| `get-project-config` | selected project's effective configuration | — |
| `list-imports` | `listImports` | — |
| `list-library-icons` | `listLibraryIcons` | `--kind` (`builtin` or `custom`) |
| `get-library-icon` | `getLibraryIcon` | `--name` |
| `list-library-icon-uses` | `listLibraryIconUses` | `--name`, `--file` |
| `list-elements` | `listElements` | `--kind`, `--parent` (the `parentFqn` filter) |
| `get-element` | `getElement` | `--fqn` |
| `get-element --source` | `getElementSource` | `--fqn` |
| `get-relationships` | `getRelationships` | `--source-fqn`, `--target-fqn` |
| `get-specification` | `getSpecification` | — |
| `list-views` | `listViews` | `--type`, `--file` |
| `list-views-blocks` | `listViewsBlocks` | `--file` |
| `list-blocks` | `listBlocks` | `--type`, `--file` |
| `get-globals` | `getGlobals` | — |
| `get-view` | `getView` | `--id` or `--view-address` |
| `list-computed-views` | `listComputedViews` | — |
| `get-computed-view` | `getComputedView` | `--id` |
| `list-deployment-nodes` | `listDeploymentNodes` | `--kind`, `--parent-id` |
| `get-deployment-node` | `getDeploymentNode` | `--id` |
| `get-deployment-node-kind` | `getDeploymentNodeKind` | `--kind` |
| `list-deployment-instances` | `listDeploymentInstances` | `--node-id`, `--element` |
| `get-deployment-instance` | `getDeploymentInstance` | `--id` |
| `list-deployment-relationships` | `listDeploymentRelationships` | `--source`, `--target`, `--kind` |
| `get-metadata-source` | `getMetadataSource` | `--owner` (JSON) |

A `get-*` command whose construct does not exist exits 1 with the reason on stderr (`View 'nope' not found`) and nothing on stdout. `get-specification` of a model without a specification succeeds (`--json` prints `null`), and so does an empty list. `list-views` prints an unnamed view's address `<file> #<occurrence>` in place of its id (`list-views-blocks` keeps `<unnamed>`); `get-view --view-address '{"file":"views.c4","occurrence":1}'` selects it and prints an `Address` line in that form instead of the `ID` line. An address past the end, or into a file that is not loaded, is not found (exit 1).

`get-view`, `list-views` and `get-globals` succeed on a file where the parser recovered a rule without an operand, such as `include ->`: they print their usual summary, or the library result with `--json`, which reports the incomplete item ([Reading view rules](view-rules.md#reading-view-rules)).

`list-computed-views` and `get-computed-view --id <id>` read the views LikeC4 generates for the selected project ([Generated views](views.md#generated-views)); the text output names each id, its type, title and provenance (`generated-index` or `implicit <fqn>`). A `get-computed-view` id that is not in the generated set is not found (exit 1, nothing on stdout); an authored view with that id does not decide it, since a bodyless declaration leaves the generated view in place ([Generated views](views.md#generated-views)). When LikeC4 cannot build the project's model, both print `Error: [generated-views-unavailable] <detail>` on stderr, nothing on stdout, and exit 1. Reads are not operations of `apply`.

`get-element --source` prints the exact declaration slice followed by a LF.
With `--json` it prints the slice as a JSON string followed by a LF. The slice
starts at the declaration token and excludes the file's UTF-8 signature.

`list-projects` reports the entire workspace, including `default`. Other reads
accept `--project <id>` and use an exact ID from that inventory. With a single
configured project the selector can be omitted. A directory with no configuration
uses `default`, and a directory with several configured projects requires a selection.
`get-project-config --json` prints the selected project's effective configuration.

```bash
likec4-mutator list-elements --dir ./c4 --kind service
likec4-mutator get-element --dir ./c4 --fqn app.api --json
likec4-mutator get-element --dir ./c4 --fqn app.api --source
likec4-mutator list-views --dir ./c4 --type dynamic --json
```

`get-metadata-source --owner <json>` reads the metadata blocks of one owner as written ([Reading the metadata source](text-and-metadata.md#reading-the-metadata-source)). `--owner` takes the owner object of the library, for example `'{"element":"cloud.api"}'` or `'{"elementExtend":{"fqn":"cloud.api","file":"ext/api.c4"}}'`; its file fields take the host's separator or `/`. The text output prints one line per subject — `subject <identity>  <file>:<line>:<column> (<offset>-<end>)  present|absent  metadata <json>`, the identity `element <fqn>`, `relationship <source> -> <target>` (`<->` when bidirectional, then `[<kind>]` and the quoted title), `deploymentNode <id>`, `deploymentInstance <id>` or `deploymentRelationship <source> -> <target>` — then one line per block, `block <n>  <file>:<line>:<column> (<offset>-<end>)  read|not read`, each followed by its attributes, `  <key> #<occurrence>  <location>  <form> <value as JSON>` or `no value` for an attribute the parser recovered without one. An owner without blocks prints `No metadata blocks found` after its subjects. `--json` prints the library's `MetadataSourceInfo`. A refusal exits 1 with nothing on stdout and names the owner's field as a flag path: `Error: --owner.relationship.source: …` for the library's `owner.relationship.source`, with `[<reason>]` before the detail of a `MetadataOccurrenceError` or an extension selection refusal. A malformed JSON value is refused on `--owner`. The read works on read-only files and files with syntax errors.

```bash
likec4-mutator get-metadata-source --dir ./c4 --owner '{"element":"cloud.api"}'
likec4-mutator get-metadata-source --dir ./c4 --owner '{"deploymentInstance":"prod.eu.api"}' --json
```

`list-blocks` prints `<file>#<index>  <type>` and a quoted folder for a views block with a folder. An empty list prints `No blocks found`. Use `--json` for the [block records](write-behavior.md#block-occurrences) including source ranges. Both filters are optional and combine. An unknown `--type` exits 1.

## validate

An [include threshold warning](#include-threshold-warnings) on stderr is separate from validation records and leaves the exit code unchanged.

Check the loaded files as `likec4 validate` (LikeC4 1.60.0) does, with LikeC4's own language services, and report what it reports (see [`validateModel`](library.md#semantic-validation)): syntax errors, unresolved references, duplicate names, undeclared kinds and tags, invalid relationships, and the computation and layout of the views. Warnings are not errors.

```bash
likec4-mutator validate --dir ./c4
likec4-mutator validate --dir ./c4 --no-layout
likec4-mutator validate --dir ./c4 --json
likec4-mutator validate --dir ./c4 --project default --json
```

Omit `--project` to check the whole workspace. Select an exact ID to report diagnostics and layout failures from that project. Each located diagnostic starts with `[project] file:line:column: ` on stderr, with 1-based positions. An exception from view computation or layout starts with `[project] ` and has no file or position. The exit code is 1 when there is any error. Success exits 0 and prints `All files are valid (N file(s) checked)` on stdout.

```
[default] bad.likec4:2:7: Could not resolve reference to ElementKind named 'nokind'.
```

`--json` prints the records on stdout (`[]` when valid). Each record carries `origin`, `message` and `project`. Located records also carry `file`, `line` and `column`.

Located diagnostics count columns in the original decoded UTF-16 text. A
first-line error immediately after the BOM is reported at column 2. The BOM
does not affect columns on subsequent lines.

```json
[
  {
    "origin": "language-services",
    "message": "Could not resolve reference to ElementKind named 'nokind'.",
    "file": "bad.likec4",
    "line": 2,
    "column": 7,
    "project": "default"
  }
]
```

`--no-layout` skips the computation and layout of the views; only the language-service errors are reported. When the check itself cannot run, the command prints `Error: <reason>` on stderr and exits 1.

Validation uses the same project membership as workspace reads. Config influences
the native model, and validation leaves assets, stylesheets and manual layout
snapshots unopened. In LikeC4 1.60.0, a deployment relationship through an instance
of an imported element may link to a descendant and still fail during view
computation. The CLI reports that failure under the affected project.
[Library validation and limitations](library.md#semantic-validation)

## add-element

Use `--extend '{"file":"ext/ops.c4","occurrence":2}'` together with `--parent` to add a child inside that extension. The same flag on `move-element` selects the destination body. Use the file and occurrence from `get-element --json`. The top-level `--file` flag is exclusive with `--extend`.

```sh
likec4-mutator add-element --dir ./c4 --parent app --kind service --id cache --extend '{"file":"ext/ops.c4","occurrence":2}'
likec4-mutator move-element --dir ./c4 --fqn app.api --parent app --extend '{"file":"ext/ops.c4","occurrence":2}'
```

Add a new element, at the model level or as a child of `--parent`. `--kind` and `--id` are required; every other field of [addElement](batch-mutations.md#addelement) has its flag.

Both `add-element` and `add-deployment-node` accept `--declaration-form kind-first`
to write `kind name`. Omit the flag or pass `name-first` for `name = kind`.
`add-element` also accepts `--text-placement` as a JSON object. For example,
`--title 'API' --summary 'Entry point' --text-placement '{"summary":"inline"}'`
writes the summary after the inline title.

```bash
likec4-mutator add-element --dir ./c4 \
  --parent app \
  --kind service \
  --id myApi \
  --title 'My API' \
  --summary 'Short label shown on diagrams' \
  --description 'REST API' \
  --technology 'TypeScript' \
  --tags internal,backend \
  --links '[{"url":"https://docs.example.com/api"}]' \
  --output ./out
```

## add-relationship

Use `--text-placement '{"description":"inline","technology":"inline"}'` with a supplied ordinary label, description and technology. Use `--tags-placement header` to put supplied tags on the relationship line.

`--extend '{"file":"ext/ops.c4","occurrence":2}'` selects an extension body of the local `--source` element. The relationship is implicit-source and accepts omitted `--placement` or `--placement nested`. Resolve `--target` from that body, including canonical imported identities such as `@catalog.remote.api`. Use `--shared` if you intend to inherit the existing matching extensions. [Relationship placement](model.md#relationship-forms-and-placement)

Add a relationship between two elements; `--source` and `--target` are required, and every other field of [addRelationship](batch-mutations.md#addrelationship) (kind, direction, placement, file, style, ...) has its flag.

```bash
likec4-mutator add-relationship --dir ./c4 \
  --source app.myApi \
  --target app.db \
  --label 'reads/writes' \
  --technology JDBC \
  --output ./out
```

## update-element

Update the properties named by the flags. `--tags` replaces all tags of the element, including those added by `extend` blocks. In-place writes update only changed editable files. A separate output receives all editable files of the selected project. [File selection and output rules](#files) · [`extend` blocks](model.md#extend-blocks)

`--kind` selects a declared logical kind. `--declaration-form name-first` and
`--declaration-form kind-first` convert the existing declaration. Omit the form
flag to preserve the current spelling. Use `--text-placement` with `inline`,
`body` or `remove-inline` for each selected logical text field. For example,
`--text-placement '{"summary":"remove-inline"}'` exposes an existing named
summary. [Declaration text removal and placement](text-and-metadata.md#declaration-text-removal-and-placement)

`--unset-title`, `--unset-summary`, `--unset-description` and
`--unset-technology` clear the selected field. Each conflicts with its
literal flag and tagged-text flag. For instance, `--summary ''` supplies
an explicit empty summary and `--unset-summary` lets the default apply.

```bash
likec4-mutator update-element --dir ./c4 --fqn app.api \
  --title 'New Title' \
  --description 'New description' \
  --technology 'Go' \
  --summary 'Updated summary' \
  --tags deprecated,legacy \
  --output ./out
```

## Updating deployment declarations

`rename-deployment-node --id prod.eu --new-name central` changes the authored name and returns the new deployment ID and changed files with `--json`. Descendant references follow the renamed node. [Renaming nodes](deployment-writes.md#renaming-nodes)

`move-deployment-node --id prod.eu --parent staging` moves the node into the parent body. Use `--extend '{"file":"ext/staging.c4","occurrence":2}'` for an authored extension, or `--unset-parent --file deployment.c4` for a root move. With `--json`, the command returns the new ID and changed files. [Moving nodes](deployment-writes.md#moving-nodes)

`rename-deployment-instance --id prod.api --new-name gateway` renames the instance and keeps its logical target. The `--json` result includes `id` and `changedFiles`. [Renaming instances](deployment-writes.md#renaming-instances)

`move-deployment-instance --id prod.api --parent staging` moves the instance to a node. Pass `--extend` with a file and optional occurrence to choose the parent's extension. [Moving instances](deployment-writes.md#moving-instances)

`update-deployment-node --id <id> --declaration-form kind-first` converts
the existing header. Omit the form flag to preserve the spelling. Use
`--kind <kind>` to reassign a node to a uniquely declared deployment kind in
the selected project. The node keeps its id and inherits the new kind's defaults.
Both `update-deployment-node` and `update-deployment-instance` accept the four
`--unset-<field>` flags. Each command uses the existing deployment id.

```bash
likec4-mutator update-deployment-node --dir ./c4 --id prod.eu --kind container --declaration-form kind-first
likec4-mutator update-deployment-instance --dir ./c4 --id prod.eu.api --unset-summary
```

Syntax and binding refusals identify the responsible option, such as
`--kind`, `--unset-title` or `--text-placement.summary`. The command
prepares the complete write before publishing to the selected destination.
An unproved source receiver reports `--id`. A compound patch that needs to
clear tags in a read-only extension reports `--file` as its diagnostic field.

## remove-element

Remove an element (and its entire body block) from the model. A removal that other constructs refer to fails, naming them; `--cascade` removes them too, and lists them after the removal line (see [removeElement](batch-mutations.md#removeelement)).

```bash
likec4-mutator remove-element --dir ./c4 --fqn app.api --output ./out
likec4-mutator remove-element --dir ./c4 --fqn app.api --cascade
```

## remove-relationship

Remove a relationship matched by source and target FQN (searched across all files), together with `extend a -> b` blocks that applied only to it. When several relationships match, the command fails listing them; select one with the selector flags of [removeRelationship](batch-mutations.md#removerelationship) (`--match-kind`, `--match-title`, `--match-bidirectional`, `--position`).

```bash
likec4-mutator remove-relationship --dir ./c4 --source app.api --target app.db --output ./out
likec4-mutator remove-relationship --dir ./c4 --source app.api --target app.db --match-bidirectional true
```

## apply

Run a [batch of mutations](batch-mutations.md#batch-mutations-format) from a JSON file. Project selection follows the same rules as [standalone operations](#operation-commands). Supply `--in-place` or `--output`. When both are supplied, `--output` takes precedence. See [Files](#files) for copy and overlay rules.

```bash
# Write to a separate output directory
likec4-mutator apply --dir ./c4 --mutations mutations.json --output ./out

# Overwrite source files in-place
likec4-mutator apply --dir ./c4 --mutations mutations.json --in-place
```
