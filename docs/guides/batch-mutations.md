# Batch mutations format

[Documentation](../README.md)

The JSON file contains a `mutations` array. Each mutation has an `op` field and operation-specific parameters. Fields not listed for an op below (including inside `style` and `links` entries), and top-level keys other than `mutations`, are rejected before any `.c4` file is touched, so a misspelled field such as `tag` fails the command instead of being silently ignored.

The whole JSON file is validated before any mutation runs. A missing required field or a value of the wrong type, such as `"tags": "internal"` instead of `["internal"]`, aborts with exit code 1 and an error naming its location, such as `mutations[2].links[0].url`.

The links of every operation that accepts them are checked while the file is validated. A malformed link URL is reported as `mutations[i].links[j].url`, with the detail the library gives, before the source is loaded and before any mutation runs, so it wins over a failure an earlier mutation would meet only when it runs (an unknown parent, a duplicate name, an unresolved target). Within one mutation the reported link fault depends on the operation:

- `updateElementExtend`, `updateRelationshipExtend` and `updateDeploymentExtend` check the links one by one, in index order, the URL of a link (malformed, missing or empty, or an item that is not an object) before its label;
- every other operation that accepts links first checks the shape of the whole list — `links` that are not an array (`mutations[i].links`), an item that is not an object (`mutations[i].links[j]`), a missing, empty or non-string URL (`mutations[i].links[j].url`), a label that is not a string (`mutations[i].links[j].label`), the lowest index first and within one link the URL before the label — and only then the malformed URLs, the lowest index first. So `[{"url":"bad url"},{"url":""}]` is reported on `links[1].url` here and on `links[0].url` in an extension patch, and `[{"url":"bad url","label":false}]` on `links[0].label` here and on `links[0].url` in an extension patch.

An item that is not an object is reported on `mutations[i].links[j]`, except in the three extension patches, where it is `mutations[i].links[j].url` as in the library. When several mutations have such a fault, the first in file order is reported.

The validated operations run in order on one binding of the selected project.
Use `apply --project <id>` to choose an exact ID. With no selector, the CLI uses
the sole configured project, or `default` when there are no configurations.
Several configured projects require a selector. Later operations can use imports,
icons, kinds, tags and colors added earlier in the batch.

If an operation is rejected, source files and the output directory are unchanged
and no success lines are printed. Once every operation succeeds, the CLI checks
the complete destination set, then writes the files and prints the result lines.
In-place output writes changed editable files. Configured separate output contains
the selected project's editable files as an overlay for a matching workspace.
An I/O error during publication can leave some files already written.
[Destination flags](cli.md#apply) · [Overlay example](cli.md#apply-a-configured-overlay)

## Addresses after a write

Writes keep the written form of what they leave — metadata separators and comments, the trailing comments of removed properties, tag commas and comments ([what writes keep](write-behavior.md#what-existing-writes-keep)) — so an edited file's layout differs from the 0.26.0 output. An address is valid for the text it was read from:

- An address that names a source position — a relationship `position`, an extension `occurrence` counted after a layout change, a line and column — can name another construct after a write that changed its file. Read every address of an affected file again from the current text; an address computed from a 0.26.0 result is no exception.
- An address bound to a file's content — an import or icon `fingerprint`, a live source `revision` — changes whenever any part of that file's text changes, even when its coordinates do not move. An old one stays valid only when the whole file text is unchanged: a full no-op, such as a tag list that already reads in the requested order with nothing else written to that file, keeps it valid where 0.26.0 invalidated it; the same unchanged list together with another edit of the file, such as an extension contribution stripped by the same `updateElement`, invalidates it.
- Two extension tag merges (`addElementExtend`, `addRelationshipExtend` into an existing block) change meaning: tags merged into a list with several comma groups now read last, a new effective order; a merge into a list ending with `;` now succeeds where 0.26.0 refused it. A batch that relied on the 0.26.0 outcome must read the result again.

## Operations

The [placement table](write-behavior.md#placement-and-file-choice) lists all writes that accept a top-level `block`. Address errors identify `mutations[i].block`, `.block.file` or `.block.index`. Incompatible selectors fail on `.block`. A destination error uses `.file` when provided and `.block` otherwise. A read such as `listBlocks` has no batch operation.

Use `block` with `addKind`, `addTag`, `addColor`, `addGlobalPredicateGroup`, `addGlobalDynamicPredicateGroup`, `addGlobalStyle` and `addGlobalStyleGroup` to choose an existing [destination](write-behavior.md#placement-and-file-choice). For example, `{"op":"addTag","name":"beta","block":{"file":"spec.c4","index":1}}` selects the second specification.

Top-level `addElement`, `addRelationship` and `moveElement` accept an existing model block. For example, `{"op":"moveElement","fqn":"api","parent":null,"block":{"file":"model.c4","index":1}}` moves the declaration to the second model block.

For `addElementExtend`, `addRelationshipExtend` and `addDeploymentExtend`, give `file` or `block`. A separate file must match the address. Model extensions merge only inside the selected block. Node extensions always create another occurrence.

`addDeploymentNode`, `addDeploymentRelationship` and `moveDeploymentNode` accept `block` for [top-level placement](deployment-writes.md#choosing-a-deployment-block). A root move uses `"parent":null`. Instance operations do not accept `block`.

### addBlock

`{"op":"addBlock","type":"views","file":"views.c4","folder":"Ops"}` appends an empty [top-level block](write-behavior.md#block-occurrences). Supply a type and an editable file. Only views accept an optional single-line folder. If the file had two views blocks, the next mutation can use `"block":{"file":"views.c4","index":2}`. Each address uses the state left by earlier mutations of this batch. Invalid type, file and folder values point to `mutations[i].type`, `mutations[i].file` and `mutations[i].folder` respectively. Success prints `  addBlock: added a views block {"file":"views.c4","index":2}` in this example.

### removeBlock

`{"op":"removeBlock","type":"model","block":{"file":"m.c4","index":0}}` removes the first model block and its own comments. The next model block in that file now has index 0. Other types and files keep their indices. An invalid type or address or a [dependency refusal](write-behavior.md#block-occurrences) aborts the entire batch. The paths are `mutations[i].type`, `mutations[i].block` and the corresponding address fields. Dependencies are reported on `mutations[i].block` with their source locations. Success prints `  removeBlock: removed the model block m.c4#0`.

### Placement output

An explicit address leaves the usual success lines and results unchanged. The following examples show the lines before the batch summary.

```text
  addKind: declared the element kind 'service'
  addTag: declared the tag 'beta'
  addColor: declared the color 'brand'
  addElement: created 'api'
  moveElement: moved 'app.api' to 'api'
  addElementExtend: added an extend block of 'api' in 'model.c4'
  addRelationshipExtend: merged into the extend block of 'api' -> 'db' in 'model.c4'
  addDeploymentNode: created 'prod'
address: views.c4 #1
```

Both model extension operations report `added an extend block` or `merged into the extend block` and the effective file. Only creating or moving an unnamed view prints the address line. Other placing writes add no operation line, including deployment moves, relationship additions, node extensions and global additions.

### addImport

Adds a named root element import to an editable file of the selected project.
The operation's `project` field is the provider's exact ID, equivalent to
`--provider` on the standalone command. Use `apply --project` for the project
that receives the import. The required `name` is the provider root's local name.
Optional `file` selects the destination. Optional `form` is `single` or `list`.
When `form` is omitted or is `list`, an existing braced list for that provider
can receive the item. If there is no matching braced list, the operation creates
a declaration in the requested form, defaulting to a single unbraced item.
Setting `form` to `single` always creates a separate declaration. Existing bare lists
stay intact when adding a declaration.

An addition without `into` preserves existing reference bindings. A conflict
reports `mutations[i].name` and the original reference location.

Set `into` to an import item's `address` from `list-imports --json` to
append to its bare or braced declaration. Use the declaration's provider.
An optional `file` must agree with `into.file`, and `form` must be omitted.
Address errors use `mutations[i].into` or `mutations[i].into.<key>`.

```json
{ "op": "addImport", "project": "catalog", "name": "product", "file": "app/model.c4" }
```

### removeImport

Removal supports both bare and braced lists. Select exactly one unused item
with the written provider in `project`, the item's `name` and
optional `file`, or use `address` alone. Copy the address from the item returned
by `list-imports --json`. Changing the addressed file requires a new address even
if the occurrence's offsets stay the same. An edit to another file leaves the
address usable. A stale address fails on `mutations[i].address` without publication.

### updateImport

Changes the provider or root of exactly one occurrence. Give `address` alone
or the written provider in `project`, the current `name` and optional `file`.
The required `patch` object has optional string fields `project` and `name`.
An empty or identical patch validates the selector and makes no changes.

```json
{ "op": "updateImport", "project": "catalog", "name": "product", "file": "app/model.c4", "patch": { "project": "inventory" } }
```

A malformed patch reports `mutations[i].patch` or `mutations[i].patch.<key>`.
Reference refusals include the relevant location and use
`mutations[i].patch.name` for a changed name or
`mutations[i].patch.project` for a provider change. An earlier operation that
changes the addressed file can make a later address stale on
`mutations[i].address` or `mutations[i].into`. In that case the batch
publishes none of its writes and prints no success lines. A JSON address
from another binding can match again if preceding operations restore the
original bytes. [Reference and placement rules](model.md#replacing-an-import)

### addLibraryIcon

Adds a custom library icon with the specified qualified `name` and optional destination `file`. A name already present in the custom or built-in library is rejected.

### removeLibraryIcon

Select one custom library icon with `name` and optional `file`, or use `address`
alone from `list-library-icons --json`. Removal preserves surviving icon
resolutions across projects. A blocking use is reported with its project and
source location. The source address rules are the same as for import removal.

### renameLibraryIcon

```json
{
  "op": "renameLibraryIcon",
  "name": "tech:team-cache",
  "file": "app/icons.c4",
  "newName": "bootstrap:team-cache"
}
```

Supply a unique custom `name` and optional `file`, or replace both with the
declaration's `address` from `list-library-icons --json`. All operations are
checked for shape before the first runs. Errors identify `mutations[i].name`
then `mutations[i].file` for a name selector, or `mutations[i].address` for
mixed selectors and `mutations[i].address.<key>` for bad address fields.
`mutations[i].newName` is checked last for shape. An empty name or new name
counts as missing.

The [rename checks](model.md#renaming-a-library-icon) then run against the
current batch state. A refusal reports the field under `mutations[i]` and
prints one `  [project] file:line:column` line per offending reference.
No files or success lines are published for a refused batch.

Later operations see the renamed declaration and rewritten uses. The old name
remains usable only if another declaration or a built-in supplies it.
Every success, including a same-name operation, prints
`  renameLibraryIcon: renamed '<old>' to '<new>'` before the batch summary.
A separate output receives the editable files in their final batch state.

### addElement

To add a child in an authored extension, supply `parent` and `"extend": { "file": "ext/ops.c4", "occurrence": 2 }`. Use `extend.file` for this placement. The top-level `file` is exclusive with `extend`. An error identifies the applicable field, including `mutations[i].extend.file` and `mutations[i].extend.occurrence`. [Adding and moving children](model.md#adding-and-moving-children-into-an-extension)

On `addElement` and `addDeploymentNode`, `"declarationForm": "kind-first"`
writes `kind name`. Omitting it or specifying `"name-first"` writes
`name = kind`. Later operations still use the ordinary FQN or deployment id.

With default text placement on `addElement`, `addDeploymentNode` and `addDeploymentInstance`, `"summary": ""`
and `"summary": { "txt": "" }` write an empty summary and suppress inheritance.
Omit the field to inherit the kind or target summary.
`addElement` accepts `textPlacement` with `inline` or `body` for each supplied
`title`, `summary` or `technology`. Earlier inline slots must be filled.

Adds a new element inside a parent, or at model level when `parent` is absent. All fields except `op`, `kind`, `id` are optional. Without `title`, LikeC4 shows the kind's title, else the name. Without `block`, `file` (a loaded file name, exactly as loaded) chooses the file of a model-level element — its first `model` block, else a new one at its end; without it the default file is used (see [Placement and file choice](write-behavior.md#placement-and-file-choice)). `file` together with `parent` fails on `mutations[i].file`: a child goes into the file of its parent.

```json
{
  "op": "addElement",
  "parent": "app",
  "kind": "service",
  "id": "newApi",
  "title": "New API",
  "summary": "Short description for diagram",
  "textPlacement": { "summary": "inline" },
  "description": { "md": "**Detailed description**" },
  "technology": "TypeScript / Express",
  "tags": ["internal", "backend"],
  "links": [
    { "url": "https://github.com/example/api", "label": "Repository" },
    { "url": "https://docs.example.com/api" }
  ],
  "style": {
    "shape": "rectangle",
    "color": "blue",
    "icon": "tech:typescript",
    "opacity": "80%",
    "border": "solid",
    "multiple": false,
    "size": "md",
    "padding": "sm",
    "textSize": "md",
    "iconPosition": "top",
    "iconColor": "blue",
    "iconSize": "sm",
    "sizing": "fixed"
  },
  "metadata": {
    "owner": "platform-team",
    "version": "v2",
    "keywords": ["internal", "critical"]
  }
}
```

### updateElement

Updates properties of an existing element.  Only specified fields are changed.  `tags`, `links` and `metadata` apply to the effective values, including contributions of `extend` blocks (see [`extend` blocks](model.md#extend-blocks)).

| Field | Semantics |
| --- | --- |
| `kind` | Reassign the element to a unique declared logical kind in the selected project. |
| `declarationForm` | Convert to `name-first` or `kind-first`. Omission preserves the current spelling. |
| `textPlacement` | Select `inline`, `body` or `remove-inline` for logical title, summary or technology. |
| `title`, `summary`, `description`, `technology` | Replace with `TextInput` or remove every owned assignment with `null`. Markdown uses the body. |
| `bodyIcon` | REPLACE the body icon, or clear it with `null`. The nested icon is edited independently through `style.icon`. |
| `tags` | REPLACE (v0.4.0 BREAKING — was append).  `[]` clears all tags written for it (kind defaults still apply, see [Specification defaults](specification.md#specification-defaults)). |
| `links` | REPLACE.  `[]` clears all links written for it (the kind links then apply). |
| `metadata` | MERGE. Map a key to `null` to delete it or supply a [typed metadata value](text-and-metadata.md#boolean-metadata-and-migrating-reads) to upsert.  Keys absent from the patch are preserved verbatim (including original array formatting), and so are comments in the block: patched keys are edited in place, new keys added at the end of the block.  A value with line breaks is written as a Markdown string (see [Multi-line metadata values](text-and-metadata.md#multi-line-metadata-values)). |
| `style` | Merge into the first authored `style { }` block. `null` clears every occurrence of that field, a supplied value sets the field and omitted fields keep their text. Comments and later blocks remain. |

```json
{
  "op": "updateElement",
  "fqn": "app.api",
  "title": "Updated Title",
  "description": "Updated description",
  "technology": "Go / Fiber",
  "tags": ["deprecated"],
  "links": [{ "url": "https://migration.example.com", "label": "Migration Guide" }],
  "metadata": {
    "team": "backend",
    "keywords": ["internal", "critical"],
    "deprecatedKey": null
  },
  "style": { "color": "red", "border": "dashed" }
}
```

The five declaration updates `updateElement`, `updateRelationship`, `updateDeploymentNode`, `updateDeploymentInstance` and `updateDeploymentRelationship` accept null style fields. For example, `"style": { "line": "dashed", "head": null }` sets the line and clears the authored head on either relationship. `style` is a JSON object. On deployment nodes and instances, a null icon also clears body icons.

`{"op":"updateElement","fqn":"app.api","summary":null}` removes all owned
summaries. `{"op":"updateElement","fqn":"app.api","textPlacement":{"summary":"remove-inline"}}`
removes only the positional summary. An invalid placement can be reported at
`mutations[i].textPlacement.summary`. [Declaration text removal and placement](text-and-metadata.md#declaration-text-removal-and-placement)

### updateRelationship

Set `navigateTo` to a uniquely declared dynamic view ID or `null` to clear all navigation assignments. Apply resolves the view from the current staged set, including a view added earlier in the batch.

Include an `identity` object to change the authored endpoints or connector, for example `"identity": { "target": "store", "kindForm": "dot" }`. The top-level source, target and match fields continue to select the original relationship.

Use `null` for `label`, `description` or `technology` to remove every authored assignment of that field. The deployment update uses `title` instead of `label`. `matchTitle` still selects by the original title. [Logical relationships](model.md#selecting-a-relationship) · [Deployment relationships](deployment-writes.md#updating-deployment-relationships)

Updates fields on an existing relationship.  Required: `op`, `source`, `target`, plus at least one update field.  The selector fields are the same as for [removeRelationship](#removerelationship): when more than one relation matches `source`/`target`, supply `matchKind`, `matchTitle`, `matchBidirectional` and, for relationships nothing else tells apart, `position`.  `label`, `tags`, `links` and `metadata` also apply to `extend a -> b { ... }` blocks of the relationship (see [Relationships](model.md#relationship-extensions)).

| Field | Semantics |
| --- | --- |
| `label`, `description`, `technology` | REPLACE with `TextInput`. Markdown uses the body when the value has a positional slot. Already written body properties keep their placement. |
| `tags` | REPLACE.  `[]` clears all tags written for it (kind defaults still apply, see [Specification defaults](specification.md#specification-defaults)). |
| `links` | REPLACE.  `[]` clears all links written for it (the kind links then apply). |
| `metadata` | MERGE with `null`-deletion (same as `updateElement`). |
| `style` | MERGE per-field, in place (same as `updateElement`). |

```json
{
  "op": "updateRelationship",
  "source": "app.api",
  "target": "app.db",
  "matchTitle": "reads/writes",
  "label": "persists",
  "description": "Reads and writes user data",
  "technology": "JDBC",
  "tags": ["internal"],
  "links": [{ "url": "https://docs.example.com/db" }],
  "metadata": { "sla": "99.9%", "deprecatedOwner": null },
  "style": { "line": "dashed", "color": "red" }
}
```

### removeElement

Removes an element and all its children. With `"cascade": true` the constructs that refer into the removed subtree are removed too, as the library's `removeElement(fqn, { cascade: true })` does (see [Removing referenced elements](write-behavior.md#removing-referenced-elements)); without it such a reference fails on `mutations[i].fqn` and nothing is written.

```json
{
  "op": "removeElement",
  "fqn": "app.oldService",
  "cascade": true
}
```

The four remove ops (`removeElement`, `removeDeploymentNode`, `removeDeploymentInstance`, `removeView`) take `cascade` (a boolean). A cascade prints one more line listing the references it removed, as `file:line:column (role)` at their positions before the op.

### renameElement

Renames an element and rewrites the references to it and to its subtree, as the library's `renameElement(fqn, newName)` does (see [Renaming elements](write-behavior.md#renaming-elements)). A rejection fails on `mutations[i].newName` or `mutations[i].fqn` and nothing is written.

```json
{
  "op": "renameElement",
  "fqn": "app.api",
  "newName": "gateway"
}
```

### moveElement

Supply `extend` with the file and optional occurrence to move the element into an extension of `parent`. In this mode `parent` must be the owner's FQN and `file` belongs inside `extend`. A move to another body of the same parent can keep the FQN.

Moves an element under `parent` (an element FQN), or with `"parent": null` to the top level of `file` (a loaded file; the element's current file when absent), as the library's `moveElement(fqn, { parent, file })` does (see [Moving elements](write-behavior.md#moving-elements)). `parent` is required, a string or `null`. A rejection fails on `mutations[i].fqn`, `.parent` or `.file` and nothing is written.

```json
{
  "op": "moveElement",
  "fqn": "app.api",
  "parent": null,
  "file": "core.c4"
}
```

### addElementExtend, addRelationshipExtend

For `addRelationshipExtend`, optional `kindForm: "dot"` requests a dot connector on creation for a directed relationship of a declared kind. `"bracket"` and omission use the default connector. A merge keeps the existing connector. Explicit dot requests fail on `source` when native applicability cannot be proved. [Creating blocks](model.md#creating-blocks)

Contribute through an `extend` block, as the library's `addElementExtend(fqn, { file?, block?, … })` and `addRelationshipExtend(selector, { file?, block?, … })` do (see [Creating blocks](model.md#creating-blocks)). `addRelationshipExtend` takes the selector fields of `updateRelationship` (`source`, `target`, `matchKind`, `matchTitle`, `matchBidirectional`, `position`) and `shared`. A rejection fails on `mutations[i].<field>` and nothing is written.

```json
[
  { "op": "addElementExtend", "fqn": "app", "file": "ext/ops.c4", "tags": ["internal"] },
  { "op": "addRelationshipExtend", "source": "app.api", "target": "app.db", "matchTitle": "reads", "file": "ext/ops.c4", "metadata": { "runbook": "db-1" } }
]
```

### updateElementExtend, removeElementExtend, updateRelationshipExtend, removeRelationshipExtend

Select an authored block with `file`, an optional `occurrence` and either `fqn` or the ordinary relationship selector. Each operation resolves its occurrence after applying earlier mutations in the batch. For a shared relationship extension, include `"shared": true`.

```json
{ "op": "updateElementExtend", "fqn": "app", "file": "ext/ops.c4", "occurrence": 2, "tags": [], "metadata": { "owner": null } }
```

Patches accept `tags`, `links` and `metadata`. Removal can be blocked by surviving references. An error identifies the mutation's field and includes available source locations. [Writing extensions](model.md#writing-extensions)

### updateDeploymentExtend

Select an authored deployment extension with `node`, `file` and optional `occurrence`. The patch accepts `tags`, `links` and `metadata` and edits that block's contribution. [Deployment extension writes](deployment-writes.md#extend-blocks-of-nodes)

### editMetadataOccurrence

`owner` is an object with one key that selects the construct as its update does, and `edit` addresses a block, a key and an occurrence of the owner's own body. Both are the library's objects, described in [Editing a metadata occurrence](text-and-metadata.md#editing-a-metadata-occurrence).

```json
[
  { "op": "editMetadataOccurrence", "owner": { "element": "app" }, "edit": { "action": "insert", "block": 1, "key": "owner", "value": "ops", "position": { "before": { "key": "owner", "occurrence": 1 } } } },
  { "op": "editMetadataOccurrence", "owner": { "element": "app" }, "edit": { "action": "set", "block": 1, "key": "owner", "occurrence": 3, "value": "dev" } }
]
```

Each operation addresses the text the earlier operations of the batch left: the insert above shifts the key's former first and second occurrences to 2 and 3, so the `set` names occurrence 3 for the former second one. Read the numbers again with `getMetadataSource` (`get-metadata-source`) after a write before addressing the same key. Each operation prints its own lines — `  editMetadataOccurrence: changed <files>; block <n> read` (`no file changed` for a no-op, `not read` for an ignored block), then one line per subject, `    subject <identity>  <file>:<line>:<column> (<offset>-<end>)  present|absent  changed|unchanged  before <json>  after <json>` — whose maps are those just before and just after that operation. A refusal is reported at `mutations[i].owner…` or `mutations[i].edit…`, with `[<reason>]` before the detail when the refusal has a machine reason, then each related location the detail does not already name on a line of its own, once; the file fields of `owner` take the host's separator or `/`.

### Placement in a deployment extension

`addDeploymentNode` with `parent` and `addDeploymentInstance` with `node` accept `"extend": { "file": "ext/eu.c4", "occurrence": 2 }`. For `addDeploymentRelationship` place the owner in `extend.node` and supply the existing explicit endpoint objects. A top-level `file` is exclusive with `extend`. [Deployment writes](deployment-writes.md)

`addDeploymentRelationship` accepts `"placement": "top"` with an optional `file`, or `"placement": "nested"` with a canonical deployment `source.id`. Nested placement takes its file from the source declaration and resolves the target in its body. To select an extension, omit `placement`. `"kindForm": "dot"` requests `.kind` for a directed relationship of a declared kind. [Adding deployment relationships](deployment-writes.md#adding-deployment-relationships)

`updateDeploymentRelationship` accepts `identity` with optional `source`, `target`, `kind`, `kindForm` and `bidirectional`. The endpoint objects in `identity` resolve in the selected declaration's original scope. Use `"kind": null` inside `identity` to clear the kind. The top-level endpoints, `matchKind`, `matchTitle` and `address` select the original relationship in the state produced by earlier operations. [Updating deployment relationships](deployment-writes.md#updating-deployment-relationships)

### addKind, updateKind, addTag, updateTag, addColor, updateColor, renameColor, removeColor

`{"op":"renameColor","name":"brand","newName":"accent"}` renames the declaration and all [typed uses](specification.md#palette-and-tag-colors). Refusals identify `mutations[i].name` or `mutations[i].newName` and report affected locations. The whole batch rolls back.

`{"op":"removeColor","name":"brand","replacement":"accent"}` rewrites all references before removing the declaration. Use `{"op":"removeColor","name":"brand","cascade":true}` to [remove the properties and tag color clauses](specification.md#removing-a-color-in-use) instead. With `cascade: false`, only a supplied replacement enables removal of a used color. Conflicting options and invalid replacements fail on `mutations[i].replacement`. Other removal failures identify `mutations[i].name`.

`{"op":"updateKind","type":"element","name":"service","style":null}` removes every style block and its own comments. This also works for deployment node kinds. A reset alone with no blocks changes no files. A relationship kind or an `addKind` with `"style":null` fails on `mutations[i].style`. An object such as `"style":{"color":null}` clears only the specified fields.

The [comment rule](write-behavior.md#block-occurrences) applies to both a whole style reset and a color cascade. The examples print `updateKind: changed the element kind 'service'`, `renameColor: renamed the color 'brand' to 'accent'` or `removeColor: removed the color 'brand'`. A nonempty cascade adds `removeColor: cascade removed` followed by each original `file:line:column (role)`. For structured `changedFiles` and `cascaded` results, use the [single-operation CLI](cli.md) with `--json`.

`updateKind` link replacements preserve matched separators and keep comments
at their former slots. [Specification defaults](specification.md#writing)

Kinds use `type: "element"`, `"relationship"` or `"deploymentNode"`. `updateKind` needs at least one field. `style` is checked against the selected kind and merges per field, with `null` removing a field. Relationship kinds also have a separate `multiple` Boolean. `addTag` takes optional `color`, and `updateTag` takes `color` or `null` to clear. `addColor` and `updateColor` take `name` and a literal `value`. `removeColor` takes `name`. A rejection names `mutations[i].<field>`. See [Specification defaults](specification.md#specification-defaults).

```json
[
  { "op": "addColor", "name": "brand", "value": "#3b82f6" },
  { "op": "addTag", "name": "backend", "color": "brand" },
  { "op": "addKind", "type": "element", "name": "service", "title": "Service", "tags": ["backend"], "style": { "color": "brand", "sizing": "fixed" }, "file": "spec.c4" },
  { "op": "updateKind", "type": "relationship", "name": "async", "notation": { "md": "**Asynchronous**" }, "style": { "line": "dashed" }, "multiple": false }
]
```

### renameKind, removeKind, renameTag, removeTag

Rename or remove a kind or a tag, as the library's `renameKind(type, name, newName)`, `removeKind(type, name)`, `renameTag(name, newName)` and `removeTag(name)` do (see [Renaming and removing kinds and tags](specification.md#renaming-and-removing-kinds-and-tags)). Tag names are written without `#`. A rejection fails on `mutations[i].<field>` (`type`, `name`, `newName`) and nothing is written; the removal of a used kind or tag fails on `mutations[i].name`, naming its uses.

```json
[
  { "op": "renameKind", "type": "element", "name": "vm", "newName": "machine" },
  { "op": "renameTag", "name": "hot", "newName": "warm" },
  { "op": "removeKind", "type": "relationship", "name": "legacy" },
  { "op": "removeTag", "name": "unused" }
]
```

### addRelationship

Use `"textPlacement": { "description": "inline", "technology": "body" }` to place supplied text and `"tagsPlacement": "header"` to place supplied tags on the line. Inline fields require an ordinary positional prefix. [Relationship forms](model.md#relationship-forms-and-placement)

For implicit-source placement in an existing extension of `source`, supply `"extend": { "file": "ext/ops.c4", "occurrence": 2 }`. Omit `placement` or use `"placement": "nested"`. Use the file inside `extend`. The target can be a canonical imported identity visible in that file. An existing contribution requires `"shared": true`. A set whose membership cannot be established fails on `mutations[i].source`. [Relationship placement](model.md#relationship-forms-and-placement)

Adds a relationship between two elements. All fields except `op`, `source`, `target` are optional. By default it is written at the end of the first `model` block of the first file, in LikeC4's document order, that has one; else in a new `model` block at the end of the first file. The fields `kind`, `kindForm` (`bracket` or `dot`), `bidirectional`, `placement` (`top` or `nested`), `file`, `block` and `shared` are those of the library (see [Relationship forms and placement](model.md#relationship-forms-and-placement)); a rejection fails on `mutations[i].<field>` and nothing is written.

```json
[
  { "op": "addRelationship", "source": "app.api", "target": "app.db", "label": "reads", "kind": "calls", "bidirectional": true },
  { "op": "addRelationship", "source": "app.api", "target": "app.db", "label": "writes", "placement": "nested", "kind": "calls", "kindForm": "dot" },
  { "op": "addRelationship", "source": "app", "target": "ext", "label": "uses", "file": "model/app.c4", "shared": true }
]
```

```json
{
  "op": "addRelationship",
  "source": "app.api",
  "target": "app.db",
  "label": "reads/writes",
  "description": "Queries user data",
  "technology": "JDBC",
  "tags": ["internal"],
  "links": [{ "url": "https://docs.example.com/db", "label": "DB Docs" }],
  "metadata": { "sla": "99.9%", "owners": ["platform", "data"] },
  "style": {
    "line": "dashed",
    "color": "red",
    "head": "diamond",
    "tail": "none"
  }
}
```

### removeRelationship

Removes a relationship between two elements (matched by absolute source and target FQN, across all files; the reference text as written is accepted as a fallback).  Exactly one relationship must match; extend blocks that applied only to it are removed with it.

| Selector field | Semantics |
| --- | --- |
| `source`, `target` | Required.  A bidirectional relationship (`<->`) matches them in either order. |
| `matchKind` | The relationship kind as written (`-[kind]->` or `.kind`). |
| `matchTitle` | The inline title as written (not the kind's default title). |
| `matchBidirectional` | `true`: only `<->` relationships; `false`: only one-way ones. |
| `position` | `{ "file", "line", "column" }`, 1-based: where the relationship's declaration starts.  Inside a mutations file it refers to the sources after the preceding mutations. |

More than one match fails with the path of the mutation's `source` and lists every candidate as `file:line:column` (with its kind, title and direction); pass one of them back as `position` to select it.  No match fails on `source` (on `position` when one is given).  Nothing is written in either case.

```json
{
  "op": "removeRelationship",
  "source": "app.api",
  "target": "app.oldService",
  "matchTitle": "legacy sync",
  "position": { "file": "model.c4", "line": 42, "column": 3 }
}
```

### addView

`steps` is an optional array of [authored steps, chains and flows](dynamic-view-steps.md#writing-chains) for `type: "dynamic"`. The statements are checked and appended in their given order before a trailing layout directive. A shape error names `mutations[i].steps` or a nested field such as `mutations[i].steps[0].segments`. A rejected statement rolls back the creation and rejects the entire batch.

Adds a new view. Type can be `element`, `dynamic`, or `deployment`. Required: `op`, `id`, `type`; `target`, `extends`, `title`, `description`, `tags` (an array of declared tags), `links` (an array of `{ url, label? }`), `variant` (`"diagram"` or `"sequence"`, dynamic views only), `includes`, `autoLayout` (a string, or `null` for none), `file`, `block` and `folder` (a string, or `null` for a block without folder) are optional, with the meaning and checks of the library's `addView` (see [Adding views](views.md#adding-views)).

```json
{
  "op": "addView",
  "id": "apiView",
  "type": "element",
  "target": "app.api",
  "title": "API Overview",
  "includes": ["*", "app.db", "app.api -> app.db"]
}
```

`"id": null` creates an unnamed element view (`"type": "element"`, with or without `target` or `extends`); an omitted `id`, and `null` with `"type": "dynamic"` or `"deployment"`, are refused on `mutations[i].id`. `apply` prints `address: <file> #<occurrence>` for an unnamed creation, the new view's address in the numbering after it. A later mutation resolves addresses in that numbering: after an unnamed view is created in an earlier block of `F`, the view that was `{ "file": F, "occurrence": 1 }` is `{ "file": F, "occurrence": 2 }`.

`includes` is an array of strings; each item becomes one `include` rule of the view, in order. An item is what follows the keyword: one or more comma-separated predicates, as LikeC4 accepts them after `include` (`"*"`, `"app.db"`, `"app.*, app.api -> app.db"`). One leading `include` keyword followed by whitespace is stripped, so `"include *"` writes `include *`, not `include include *` (`"include*"` is not stripped and is rejected); surrounding whitespace is trimmed. Each item must form exactly one `include` rule of the view's type: an item that is empty or only `include`, that LikeC4 cannot parse, or that would add anything beyond that rule (another rule such as `"* exclude x"` or `"*\n autoLayout LeftRight"`, a view property, or another view) is rejected before any file is touched (exit code 1, path `mutations[i].includes[j]`). Without `includes` (or with `[]`) an element view gets `include *` and other view types get no include rule. The library's `addView({ includes })` handles items the same way and throws on such an item.

### View operations

`addView`, `updateView` and `moveView` accept `block` at the top level. It selects an existing `views` block by file and zero-based index. The address supplies the folder and must agree with any explicit file and folder. Use `updateView` within the same file and `moveView` across files. Failures point to the input field, including `mutations[i].block` or `mutations[i].folder` for a [block change](views.md#view-folders-and-views-blocks).

```json
{ "op": "updateView", "id": "runtime", "block": { "file": "ops.c4", "index": 1 } }
```

Every view write of the library is an op with the same fields as its arguments — `id`, then its options (see [Views › Writing](views.md#writing-views) for what each write does and rejects). `id` is the view selector: a view id, or an unnamed view's address `{ "file": "views.c4", "occurrence": 2 }` as `listViews` reports it. It is checked before every other field of its mutation, unknown fields included: a malformed selector is refused on `mutations[i].id`, `mutations[i].id.file` or `mutations[i].id.occurrence`. An address is resolved when its mutation runs, against the numbering left by the mutations before it: after `removeView` of `{ file: F, occurrence: 1 }`, the next mutation's `{ file: F, occurrence: 1 }` is the file's former second unnamed view.

| op | fields besides `op` and `id` |
| --- | --- |
| `updateView` | `block`, `title`, `description`, `autoLayout` (a string, or `null` to remove), `tags`, `links`, `order` (a number or `null`), `routing`, `variant` (`null` removes), `folder` (a string, or `null` for a block without folder; see [View folders and views blocks](views.md#view-folders-and-views-blocks)), `target` and `extends` (a string, or `null` to clear the clause; see [Changing `of` and `extends`](views.md#changing-of-and-extends)), `type` (`element`, `dynamic` or `deployment`; see [Changing a view's type](views.md#changing-a-views-type)) |
| `addViewRule` | `rule` (a rule of any kind but `autoLayout`, see [Writing rules](view-rules.md#writing-rules): only the fields of its kind), `before` or `into` `{ index?, path?, text? }` |
| `replaceViewRule` | `address` `{ index?, path?, text? }`, `rule` |
| `updateViewRule` | `address`, `patch` (see [Writing rules](view-rules.md#writing-rules): `kind` and only the fields of that kind; `null` removes; `kind: 'autoLayout'` with `direction`, `rankSep`, `nodeSep`, `routing`, see [Patching autoLayout](view-rules.md#patching-autolayout) — `updateViewsBlockStyle` and `updateGlobalRule` do not take that kind) |
| `moveViewRule` | `from` `{ index?, path?, text? }`, `to` (a boundary path) |
| `removeViewRule` | `address` |
| `addViewRuleItem` | `rule` `{ index?, path?, text? }`, `item` (the text of one predicate item), `before` `{ index, text? }` (see [Writing rule items](view-rules.md#writing-rule-items)) |
| `updateViewRuleItem` | `address` `{ index?, path?, text?, item: { index, text? } }`, `patch` `{ expression?, where?, with? }` |
| `removeViewRuleItem` | `address` `{ index?, path?, text?, item: { index, text? } }` |
| `addViewRuleTarget` | `rule` `{ index?, path?, text? }` of a `style` or `rank` rule, `target` (the text of one target), `before` `{ index, text? }` (see [Writing rule targets](view-rules.md#writing-rule-targets)) |
| `updateViewRuleTarget` | `address` `{ index?, path?, text?, target: { index, text? } }`, `target` |
| `removeViewRuleTarget` | `address` `{ index?, path?, text?, target: { index, text? } }` |
| `renameView` | `newId`; `id` is a view id only (an unnamed view has none to rename); prints `  renameView: renamed '<id>' to '<newId>'` (see [Renaming views](views.md#renaming-views)) |
| `moveView` | `file` or `block` required. `folder` (a string, or `null` for a block without folder) defaults to the addressed folder or, without `block`, the current folder; `id` is a view id or an unnamed view's address. For an unnamed view prints `address: <file> #<occurrence>`, its address after the move, which later steps use (see [Moving views to another file](views.md#moving-views-to-another-file)) |
| `removeView` | `cascade` (boolean) |
| `addViewFlow` | Required `path` and `flow` (see [Creating flows and editing titles](dynamic-view-steps.md#creating-flows-and-editing-titles)) |
| `addViewFlowPart` | Required `path` and `part` (`keyword`, optional `title`, and `statements`) |
| `updateViewFlow`, `updateViewFlowPart` | `address` (`path` and optional exact `text`), `patch` (`title` can be omitted, a plain string, or `null` to clear it) |
| `removeViewFlowPart` | `address` (`path` and optional exact `text` of a branch, catch or finally) |
| `moveViewFlowPart` | `from` (`path` and optional exact `text` of a branch or handler) and `to` (the original alternative branch boundary or destination try path) |
| `addViewStep` | `step` `{ source, target, direction?, kind?, kindForm?, title?, description?, technology?, notes?, notation?, navigateTo?, color?, line?, head?, tail? }`, `path` |
| `addViewChain` | Required `chain: { segments }` and optional statement boundary `path` |
| `addViewChainSegment` | Required `address: { path, text? }`, numeric hop boundary `at` and `segment` with a `target` and, at boundary zero, a `source` |
| `removeViewChainSegment` | Required `address: { path, segment, text? }` with the hop index and optional exact hop text |
| `updateViewStep` | `address` `{ path, segment?, text? }`, `patch` (the step fields; `null` removes `kind`, `title`, a body string, `navigateTo` or a style field) |
| `moveViewStep` | `from` (a whole statement address), `to` (a pre-edit statement boundary, or an alternative branch boundary for a misplaced branch) |
| `removeViewStep` | `address` |
| `addViewParallel` | `path`, `statements` (top-level paths), `steps`; at least one of the last two |

Flow mutations use the same nested shapes as the library. A stale retitle guard is reported as `mutations[i].address.text`. A title or payload problem identifies its own field, for example `mutations[i].flow.parts[0].statements[1].source`.

For chain operations, a nested address defect uses fields such as `mutations[i].address.path` or `mutations[i].address.segment`. A rejected inserted hop uses `mutations[i].segment.<field>`. Direction or contribution changes reject on `mutations[i].at` or `mutations[i].address.segment`. The three chain operations add no lines before the batch summary. [Chain operations and error fields](dynamic-view-steps.md#writing-chains)

Later mutations address the tree produced by the preceding mutations. Moving a branch from `[0]` to the alternative boundary at `[1, 0]` places the branch at `[0, 0]`. A later patch can address the branch's first step at `[0, 0, 0]`. A stale move guard identifies `mutations[i].from.text`. The index of a malformed component is retained, for example `mutations[i].from.path[1]`, `mutations[i].to[1]` or `mutations[i].address.path[1]`. A destination that suppresses a previously computed step rejects on `mutations[i].to`. [Shared flow example](dynamic-view-steps.md#edit-the-same-flow-from-the-library-json-or-cli) · [Error fields](dynamic-view-steps.md#error-fields)

`moveViewFlowPart` uses the source and destination paths from the tree immediately before that mutation. A lookup miss reports `mutations[i].from` or `mutations[i].to`. Cleanup lines report the removed containers at their pre-edit paths. A no-op or a move without cleanup adds no lines before the batch summary. [Moving branches and handlers](dynamic-view-steps.md#moving-branches-and-handlers)

The item ops take every SDK argument as a field under its SDK name, and the SDK's `opts.before` as the top-level `before`: `{ "op": "addViewRuleItem", "id": "appView", "rule": { "index": 0 }, "item": "app.cache", "before": { "index": 1 } }`. A rejection names the same field path as the SDK under `mutations[i].`, a value inside a recognised `where` form on its own field (`mutations[i].patch.where.position`, `mutations[i].patch.where.operator`, `mutations[i].patch.where.value`) and a non-object `with` style on `mutations[i].patch.with.style`; a shape that is none of the forms is rejected on `mutations[i].patch.where` or `mutations[i].patch.with`. `mutations[i].patch.where` is also the field of a well-formed `where` patch, by `updateViewRuleItem` or `updateGlobalRuleItem`, of an item the parser recovered without an operand; no operation of the batch is then written ([Writing rule items](view-rules.md#writing-rule-items) gives the order of the checks).

The target ops take their fields in the same way, `at` included: `{ "op": "addGlobalTarget", "type": "styleGroup", "name": "palette", "at": { "index": 1 }, "target": "app.cache", "before": { "index": 0 } }`. A malformed `at`, `block` or target address is rejected on its own field (`mutations[i].at.index`, `mutations[i].block.index`, `mutations[i].address.target.index`) before the batch reads a file, and an address resolves against the state the earlier operations left.

The `views` block ops address a block instead of a view: `block` `{ file, index }` in place of `id` (see [View folders and views blocks](views.md#view-folders-and-views-blocks)):

| op | fields besides `op` and `block` |
| --- | --- |
| `updateViewsBlock` | `folder` (a string, or `null` to remove) |
| `addViewsBlockStyle` | `rule` (a `style` or `globalStyle` rule), `before` `{ index, text? }` |
| `updateViewsBlockStyle` | `address` `{ index, text? }`, `patch` (a `style` or `globalStyle` patch) |
| `removeViewsBlockStyle` | `address` |
| `addViewsBlockStyleTarget` | `style` `{ index, text? }`, `target`, `before` `{ index, text? }` (see [Writing rule targets](view-rules.md#writing-rule-targets)) |
| `updateViewsBlockStyleTarget` | `address` `{ index, text?, target: { index, text? } }`, `target` |
| `removeViewsBlockStyleTarget` | `address` `{ index, text?, target: { index, text? } }` |

The global ops name a definition by `name` (see [Global block](view-rules.md#global-block)). `file` is optional in the ops whose row lists it; the other ops write an existing definition in its own file and take no `file` (rejected as an unknown field):

| op | fields besides `op` |
| --- | --- |
| `addGlobalPredicateGroup`, `addGlobalDynamicPredicateGroup` | `name`, `predicates` (`include` / `exclude` rules), `file` |
| `addGlobalStyle` | `name`, `targets`, `style`, `notation`, `file` |
| `addGlobalStyleGroup` | `name`, `styles` (`style` rules), `file` |
| `updateGlobalStyle` | `name`, `patch` `{ targets?, style?, notation? }` |
| `addGlobalRule` | `type`, `name`, `rule`, `before` `{ index, text? }` |
| `updateGlobalRule` | `type`, `name`, `address` `{ index, text? }`, `rule` (a whole predicate, or a `style` patch in a style group) |
| `removeGlobalRule` | `type`, `name`, `address` |
| `addGlobalRuleItem` | `type` (`predicateGroup` or `dynamicPredicateGroup`), `name`, `rule` `{ index, text? }`, `item`, `before` `{ index, text? }` |
| `updateGlobalRuleItem` | `type`, `name`, `address` `{ index, text?, item: { index, text? } }`, `patch` `{ expression?, where?, with? }` |
| `removeGlobalRuleItem` | `type`, `name`, `address` `{ index, text?, item: { index, text? } }` |
| `addGlobalTarget` | `type` (`style` or `styleGroup`), `name`, `at` (`{}` for a global style, `{ index, text? }` for a style group), `target`, `before` `{ index, text? }` |
| `updateGlobalTarget` | `type`, `name`, `address` (`at` plus `target: { index, text? }`: `{ target }` for a global style, `{ index, text?, target }` for a style group), `target` |
| `removeGlobalTarget` | `type`, `name`, `address` (as for `updateGlobalTarget`) |
| `renameGlobal` | `type`, `name`, `newName` |
| `removeGlobal` | `type`, `name`, `cascade` (boolean) |

```json
{ "op": "addViewStep", "id": "checkout", "step": { "source": "web", "target": "api", "title": "Pays" }, "path": [2, 0] }
```

The whole file is checked before any file is touched. Unknown fields, wrong value types and missing required fields are rejected with their full JSON path, including in nested flow bodies and selectors. Checks that need the loaded files, such as reference resolution, placement and computed contribution, run when the operation is applied. A rejection exits with code 1, names `mutations[i].<path>` on stderr and prints no success output. Both `--in-place` and `--output` write only after every operation succeeds. The move and removal operations report implicit cleanup in the batch text with the pre-edit paths.

### Deployment operations

Deployment relationship update and remove accept `"address": { "file": "deploy/production east.c4", "occurrence": 2 }` alongside the original match fields. An occurrence is counted against the current staged match set in that file.

Deployment operations use the deployment ids or selectors described below.
The SDK also exposes changes to an instance's `element` through
`updateDeploymentInstance`. [Deployment writes](deployment-writes.md#deployment-writes)

| Op | Fields besides the library options | Library call |
|---|---|---|
| `addDeploymentNode` | `parent` (optional: without it the node is a root node) | `addDeploymentNode(parent ?? null, opts)` |
| `updateDeploymentNode` | `id` | `updateDeploymentNode(id, patch)` |
| `renameDeploymentNode` | `id`, `newName` | `renameDeploymentNode(id, newName)` |
| `moveDeploymentNode` | `id`, `parent`, optional `extend` or root `file` and `block` | `moveDeploymentNode(id, target)` |
| `removeDeploymentNode` | `id`, `cascade` | `removeDeploymentNode(id, { cascade })` |
| `addDeploymentInstance` | `node` | `addDeploymentInstance(node, opts)` |
| `updateDeploymentInstance` | `id` | `updateDeploymentInstance(id, patch)` |
| `renameDeploymentInstance` | `id`, `newName` | `renameDeploymentInstance(id, newName)` |
| `moveDeploymentInstance` | `id`, non-null `parent`, optional `extend` | `moveDeploymentInstance(id, target)` |
| `removeDeploymentInstance` | `id`, `cascade` | `removeDeploymentInstance(id, { cascade })` |
| `addDeploymentRelationship` | `source`, `target` | `addDeploymentRelationship(source, target, opts)` |
| `updateDeploymentRelationship` | `source`, `target`, `matchKind`, `matchTitle` | `updateDeploymentRelationship({ source, target, kind: matchKind, title: matchTitle }, patch)` |
| `removeDeploymentRelationship` | `source`, `target`, `matchKind`, `matchTitle` | `removeDeploymentRelationship({ source, target, kind: matchKind, title: matchTitle })` |
| `addDeploymentExtend` | `node` | `addDeploymentExtend(node, { file?, block?, tags, links, metadata })` |
| `removeDeploymentExtend` | — | `removeDeploymentExtend({ node, file, occurrence })` |

- `source` and `target` are endpoint objects `{ "id": ..., "element": ... }`: `id` is the deployment id of a node or instance, `element` (optional) the FQN of an element inside the instance's element. Other keys of an endpoint are rejected (`mutations[i].source.x`).
- The selector of a deployment relationship names its kind and title `matchKind` and `matchTitle`, as in `updateRelationship`, because `title` of `updateDeploymentRelationship` is the new title. Both ops use the same selector.
- An update needs at least one patch field; `addDeploymentExtend` needs at least one tag, link or metadata key. Otherwise the op is rejected at `mutations[i]`.
- `updateDeploymentNode` accepts `kind` and `declarationForm` independently or together with other patch fields. The requested kind must be uniquely declared in the selected deployment namespace. The node keeps its id and inherits the new kind's defaults. Both node and instance updates accept `null` for `title`, `summary`, `description` and `technology`.
- After `renameDeploymentNode`, later mutations use the new ID. An invalid name or an unproved resulting binding reports `mutations[i].newName`.
- For `moveDeploymentNode`, pass `parent: null` for a root move. `file` is exclusive with a nested `parent`. An `extend` selection for a nested move takes `file` and a one-based `occurrence` when needed. Later mutations use the returned ID.
- A kind request rejects an unproved enclosing `extend` receiver at `mutations[i].id` and an invalid kind at `mutations[i].kind`. Ordinary patch errors keep their own path, such as `mutations[i].file` for a required edit in a read-only extension. The whole batch is published only after every mutation succeeds.
- `occurrence` is a whole number from 1; `bidirectional` is a boolean. `addDeploymentInstance` has no `file` field (an instance is written in its node).
- A value the library rejects is reported at the same path as its option: `mutations[i].metadata.<key>`, `mutations[i].file`, `mutations[i].source.id`, `mutations[i].target.element`, `mutations[i].occurrence`; a selector that matches no relationship or several at `mutations[i].source`.

```json
{
  "mutations": [
    { "op": "addDeploymentNode", "parent": "prod", "name": "vm3", "kind": "vm", "title": "VM 3" },
    { "op": "addDeploymentInstance", "node": "prod.vm3", "element": "app.api", "name": "api" },
    { "op": "updateDeploymentNode", "id": "prod.vm3", "kind": "container", "declarationForm": "kind-first" },
    { "op": "updateDeploymentInstance", "id": "prod.vm3.api", "summary": null },
    {
      "op": "addDeploymentRelationship",
      "source": { "id": "prod.vm3.api", "element": "app.api.handler" },
      "target": { "id": "prod.vm2.db" },
      "kind": "calls",
      "title": "writes"
    },
    {
      "op": "updateDeploymentRelationship",
      "source": { "id": "prod.vm1.api" },
      "target": { "id": "prod.vm2.db" },
      "matchTitle": "reads",
      "title": "queries"
    },
    { "op": "addDeploymentExtend", "node": "prod.vm1", "file": "deployment.c4", "tags": ["internal"] },
    { "op": "removeDeploymentExtend", "node": "prod.vm2", "file": "deployment.c4", "occurrence": 1 }
  ]
}
```

## Full batch example

```json
{
  "mutations": [
    { "op": "addElement", "parent": "app", "kind": "service", "id": "gateway", "title": "API Gateway", "description": "Routes requests", "technology": "nginx" },
    { "op": "addRelationship", "source": "app.gateway", "target": "app.api", "label": "proxies" },
    { "op": "updateElement", "fqn": "app.api", "technology": "Go / Fiber" },
    { "op": "updateRelationship", "source": "app.gateway", "target": "app.api", "matchTitle": "proxies", "metadata": { "sla": "99.9%" } },
    { "op": "addView", "id": "gatewayView", "type": "element", "target": "app.gateway", "title": "Gateway" },
    { "op": "removeRelationship", "source": "app.api", "target": "app.legacy" },
    { "op": "removeElement", "fqn": "app.legacy" }
  ]
}
```
