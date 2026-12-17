# Write behavior

[Documentation](../README.md)

## Line endings

Text the library writes into a file uses that file's line ending — the one of its first line break (`\r\n` or `\n`; `\n` when the file has none).  Text kept from the file is never changed, so a file that already mixes line endings stays mixed.  The one exception is the content of a multi-line `group` title, written with exactly the given line breaks ([Multi-line group titles](view-rules.md#multi-line-group-titles)).

Multi-line literals — a group `title`, `notes`, `notation` — keep their bytes under `moveViewRule` and under `moveView` into another file, LF to CRLF and CRLF to LF included.  `updateView({ folder })` into another block of the same file keeps the lines of a literal but writes its LF and CRLF line breaks with the file's line ending, as released; a lone CR stays.

## Replacing links

Link replacements keep the parsed colon and semicolon of a match in the same
declaration. Exact URL and effective label matches are paired in source order.
An absent or empty label is equivalent for matching, and a label is compared
as it will read after writing. For an unmatched URL, separators carry over only
when exactly one old and one new link use that URL. URL case, encoding and
punctuation are significant. A trailing semicolon in a parsed URI is part of
the URL. A retained semicolon on an unlabeled link is separated by a space.

A trailing line comment becomes a standalone comment with its original
indentation and line ending. When replacement links occupy that slot, they
are written before the comment in the requested order.

## What existing writes keep

The metadata and tag writes edit what they leave in its written form; the reads after them are those of 0.26.0, only the text differs:

- **Metadata form.** A replaced metadata value keeps the attribute's `:`, `;`, comments and indentation, and an array keeps its positions and their comments ([Replacing and removing metadata attributes](text-and-metadata.md#replacing-and-removing-metadata-attributes)). An instance that copies its element's metadata copies each attribute in its written form ([deployment instances](deployment-writes.md)).
- **Trailing comments of removed properties.** A removed metadata key or tag list leaves its comments on their own line inside the body ([Property removals](#property-removals)).
- **Block visibility.** A metadata cleanup never changes which `metadata { }` block LikeC4 reads: the first block stays while a later one remains.
- **Tag commas and comments.** A replaced tag list keeps its commas, lines and comments and reads in the requested order; extension merges append so that new tags read last ([Replacing and removing tag lists](text-and-metadata.md#replacing-and-removing-tag-lists)).

Positions later in an edited file move, and content-bound addresses change: [Addresses after a write](batch-mutations.md#addresses-after-a-write).

## Property removals

An update that removes a single property — a metadata key set to `null`, a later occurrence of a patched key, or a key an update moves out of an `extend` block — keeps the comments the property owns outside its value: its trailing comment and a comment inside it. Each keeps its bytes and order and ends up on its own line inside the enclosing body:

1. Nothing else stays on the line: the comments form a line of their own at the removed property's indentation.
2. The closing brace of the enclosing body follows on the line (a one-line body, or the brace closing the last line of several): the comments move to their own line just before the brace, at the indentation of the body's entries, and the brace starts its own line.
3. Other text stays on the line: the comments move to their own line right after it, at its indentation.

Text after a `//` comment always starts on a new line, and new line breaks use the file's line ending. Comments inside a removed value go with it. An explicit removal of a declaration, an `extend` block or a whole structure keeps the [comment ownership](#block-occurrences) of removals: the comments it owns go with it. [Replacing and removing metadata attributes](text-and-metadata.md#replacing-and-removing-metadata-attributes) gives the metadata block rule.

## Block occurrences

`listBlocks()` or `listBlocks({ type?, file? })` lists the top-level `specification`, `model`, `deployment`, `views` and `global` blocks of the selected project, including shared files and empty blocks. Files follow LikeC4 document order. Each file's blocks follow source order across types.

Each result includes `type`, the address fields `{ file, index }` and `sourceRange` (zero-based offset, exclusive end, line and column). A `views` block also reports its folder when nonblank. The zero-based index counts blocks of the same type in that file, so a `model` and a `views` block can both have index 0. A views address agrees with `listViewsBlocks()`.

Pass either filter, both, or neither. An unknown file returns `[]`. An unknown type raises `InvalidWriteError` on `type`.

`addBlock(type, file, opts?)` appends an empty block after the existing content, preserving the file's line ending. It returns `{ changedFiles, block: { file, index } }`. The index is the previous count of blocks of that type in this file. Earlier addresses stay valid. For `views`, pass `opts.folder` to name the folder. Unknown types fail on `type`, unloaded, read-only or syntactically invalid files on `file`, and multiline folders or folders for types other than `views` on `folder`.

`removeBlock(type, { file, index })` removes the block and its own comments and returns `{ changedFiles }`. The file stays loaded even when empty. Only later blocks of the same type in that file move down one index. A syntax error in the result fails on `block`.

**Comment ownership.** A construct owns comments between its first and last characters. It stands on its own lines when only indentation precedes it on the first line and only whitespace and at most one comment follow it on the last. In that case it also owns the trailing comment and any whole-line comments immediately above, stopping at code or a blank line. If code shares either edge, only internal comments belong to the construct. For example, removing either block in `model { } views { } // note` preserves the note. Other comments keep their original bytes. Removal keeps neighboring code separated and avoids doubling a blank separator.

Empty and comment-only blocks need no reference check. Otherwise the operation checks every loaded project. External uses of declarations, including imports, specification names and colors, deployment paths, views and global definitions, prevent removal. In a bound workspace, imports of a removed root from its provider have role `import-item` and identify the consumer. In a flat `fromFiles` load an exact import name matching a removed element, including a nested one, has role `global-or-import` without a project. A longer name alone does not block removal. An extension losing its last matching relationship also prevents removal. `ReferencedRemovalError` lists all such sites and any dependency that cannot be ruled out, including damaged syntax. Each reference identifies the role, file and one-based line and column, with project and enclosing view, views block or global definition where applicable. Nothing cascades. A surviving reference changing target or gaining a target raises `InvalidWriteError` with the original sites in `related`. Both errors use `block`. Invalid selectors fail on `type`, `block`, `block.file` or `block.index`.

## Placement and file choice

The library writes only the files it was given. A `file` option must equal a loaded file name exactly; no file is created, and a `file` that is not loaded is rejected on `file`. LikeC4's document order, used below, orders files by path, naturally and segment by segment (`a/x.c4` before `a.c4`, `ext9.c4` before `ext10.c4`). It is not the order the files were loaded in.

In a workspace binding, placement considers the selected project's `editableFiles`.
Shared contributions remain available for reads. An explicit file or a structural
destination outside the editable set raises an `InvalidWriteError`. If any destination
in a multi-file edit is ineligible, the entire edit is rejected before publishing changes.

To override the defaults below, pass `block: { file, index }` on a supported write. It selects an existing editable occurrence of the required type. The index starts at zero. An invalid address fails on `block` or its fields. An unloaded or read-only file fails on `block.file`, an invalid or missing occurrence on `block.index`. A different `file`, a conflicting views folder, a nested destination or a selected parent extension fails on `block`. The selected block determines scope for new names, endpoints and extension targets. Hierarchy, identity, capture and protection of existing bindings follow the same rules as without an address. Previously unresolved references can resolve when the ordinary write allows it.

Destination syntax errors, relative icons or links on a cross-file move, loss of import visibility and a same-file `moveView` use `file` when supplied separately and `block` otherwise. Content and changed-reference errors retain their usual fields. See [view block changes](views.md#view-folders-and-views-blocks) for the fields of `updateView`. The address supplies the otherwise required file for all three extension additions and for `moveView`. A move keeps block addresses stable. Selecting the current block is a no-op for an existing top-level declaration, but still lifts a child to the root. Other edits in an `updateView` patch still apply.

| Writes with an explicit `block` | Destination |
| --- | --- |
| `addKind`, `addTag`, `addColor` | End of the selected `specification` |
| `addElement`, `addRelationship`, `moveElement` | [Top level of the selected model block](model.md#choosing-a-model-block) |
| `addElementExtend`, `addRelationshipExtend` | [First matching extension](model.md#creating-blocks) there, otherwise a new one at the end |
| `addDeploymentNode`, `addDeploymentRelationship`, `moveDeploymentNode` | [Root of the selected deployment block](deployment-writes.md#choosing-a-deployment-block). Instances always require a parent |
| `addDeploymentExtend` | New extension at the end of the selected deployment block |
| `addView`, `updateView`, `moveView` | End of the selected `views` block, inheriting its folder. Use `updateView` within a file and `moveView` between files |
| `addGlobalPredicateGroup`, `addGlobalDynamicPredicateGroup`, `addGlobalStyle`, `addGlobalStyleGroup` | End of the selected `global`, with that file's imports |

Without an address the defaults are as follows.

| Write | With `file` | Without `file` |
| --- | --- | --- |
| model-level `addElement`, top-level `addRelationship` | the first `model` block of that file, else a new one at its end | the default file for a `model` block |
| `addKind`, `addTag`, `addColor` | the first `specification` block of that file, else a new one | the default file for a `specification` block |
| `addView` | the first `views` block of that file, else a new one; with `folder`, the first block of that file with the folder, else a new one | the default file for a `views` block; with `folder`, the block of that folder in it, else a new one |
| `moveView` | another file, using the supplied folder or the source folder | rejected, `file` is required |
| `moveDeploymentNode` to the root | first deployment block in that file, creating one if necessary | the node's current file |
| `updateView` with `folder` | — | the first `views` block of the view's own file with that folder, else a new one at its end; `updateView` never changes a view's file (`moveView` does) |
| `addGlobalPredicateGroup`, `addGlobalDynamicPredicateGroup`, `addGlobalStyle`, `addGlobalStyleGroup` | the first `global` block of that file, else a new one | the default file for a `global` block |
| root `addDeploymentNode`, top-level `addDeploymentRelationship` | the first `deployment` block of that file, else a new one | the default file for a `deployment` block |
| `addElementExtend`, `addRelationshipExtend` | the first `model` block of that file, else a new one; an existing block of the same target in that file is extended instead | rejected: `file` is required |
| `addDeploymentExtend` | the first `deployment` block of that file, else a new one | rejected: `file` is required |
| child element, child deployment node, deployment instance, `addRelationship` and `addDeploymentRelationship` with `placement: 'nested'` | rejected: the parent's (the source's) declaration decides the file | the end of the body of the parent's (the source's) declaration; a declaration without a body gets one, keeping its form and inline strings |
| `moveElement` to the top level (`parent: null`) | the first `model` block of that file, else a new one | the element's current file |
| `moveElement` under a parent | rejected | the end of the body of the parent's declaration |
| `addElement` / `moveElement` with `extend: { file, occurrence? }` | a simultaneous top-level `file` is rejected | the end of the selected extension of the required parent |

- **The default file** is the first file in LikeC4's document order that has a block of the kind being written. Without one, it is the first file with a `model` block, else the first file, and a new block goes at its end.
- **Moves.** A top-level element may move to another file. The ordinary move requires a new parent or file. The selected-extension move can keep the parent and file and change the authored body. A cross-file move refuses relative `icon` or `link` values (`./…`, `../…`), which LikeC4 resolves against the file they are written in. [Moving elements](#moving-elements)
- **Updates, renames and removals** edit each construct where it is written, in every file, together with its `extend` blocks. `updateKind` edits the kind's one declaration, wherever it is.

## Reference policy

Removing one authored element extension requires the remaining sources to keep their physical bindings. A reference outside that block, such as an endpoint, view or another extension naming one of its children, can block removal. The library also checks surviving relationship extensions whose receivers could change. A block with a remaining match can stay. A last match that would disappear or a relevant match set that cannot be established blocks publication.

`removeElement`, `removeDeploymentNode`, `removeDeploymentInstance` and `removeView` share one policy for the references into what they remove: a subtree of elements, of deployment nodes or one instance, or a view. What the removed construct owns goes with it in both modes. Every other reference rejects the removal by default; with `cascade: true` it is removed where the table allows it.

| Reference into the removed construct | Default | `cascade: true` |
| --- | --- | --- |
| model relationship endpoint, at any level and in an `extend` body | removed (owned) | removed |
| `extend <element>` target; `extend a -> b` endpoint; an `extend a -> b` block left matching no relationship | removed (owned) | removed |
| deployment relationship endpoint in a removed deployment subtree | removed (owned) | removed |
| `extend <node>` target in a removed node subtree | removed (owned) | removed |
| `instanceOf` of an element in the removed subtree | rejected | the instance is removed, as `removeDeploymentInstance` with `cascade` removes it |
| deployment relationship endpoint that steps through an instance into the removed element subtree | rejected | the relationship is removed |
| view `of` | rejected | rejected |
| view `extends` (`removeView`) | rejected | rejected |
| include or exclude item — an element, a selector, a relation predicate, an `element.*` expression with a reference — in an element, dynamic or deployment view, at the top level or in a `group` | rejected | the item is removed with its `with { … }` and `where`; an emptied rule and an emptied `group` too |
| `navigateTo` (`removeView`) in an element's or a relation's `with`, a step, a model or deployment relationship body | rejected | the property is removed; an emptied predicate `with { }` too |
| dynamic step endpoint at any depth, including a recovered step or chain segment | rejected as a `step-endpoint` | the whole step or chain is removed. The cascade cleans up newly empty blocks and parts and checks the remaining written content's contribution |
| style rule target, in a view or in the `views` block; `rank` target | rejected | the target is removed; the rule when it was its last target |
| a reference in a project import | rejected | rejected |

`where` conditions are not references: they name kinds, tags and metadata only.

**A view's last content.** A cascade that would remove a view's last content-producing statement is rejected, naming the view. This includes an `include` rule, a `global predicate` naming a nonempty group, and any effectively contributing step in a dynamic view. A step in a handler suppressed by an empty `try` primary does not contribute. The check uses the view's own content, with the existing policy for inherited content and empty or absent predicate groups.

**Errors.** A rejection is a `ReferencedRemovalError`, an `InvalidWriteError` on the removed target's field (`fqn` or `id`). Its `references` lists every reference with its position, its role, whether `cascade` removes it, and the view it is written in. With `cascade: true` the result lists every reference the cascade removed in `cascaded`. The shapes are under [Removing referenced elements](#removing-referenced-elements).

### References inside `global { }`

Every reference class the library models in views is modelled inside `global { }` too — LikeC4 resolves a name there as an element, then a deployment node, then an instance. Each operation keeps its own policy and modes; the references inside globals join what it already handles:

| Reference inside `global { }` | Operation | Default | `cascade: true` |
| --- | --- | --- | --- |
| element (predicate items, style targets, `where` / `with` subjects) | `renameElement`, `moveElement` | rewritten like references in views | — |
| element | `removeElement` | rejected, listing them | the predicate item or style target is removed; an emptied rule goes with it |
| deployment node or instance | `removeDeploymentNode`, `removeDeploymentInstance` | rejected, listing them | the item or target is removed |
| deployment node or instance declared in the removed `extend` block | `removeDeploymentExtend` | rejected (no cascade mode) | — |
| `navigateTo` in a `with { }` of a global predicate | `removeView` | rejected, listing it | the `navigateTo` is removed; a `with { }` it empties goes with it |
| `navigateTo` in a `with { }` of a global predicate | `renameView` | rewritten when it links to the renamed view, like references in views | — |
| `navigateTo` in a `with { }` of a global predicate | `moveView` | kept: it links to the moved view by its id, which the move keeps | — |
| kind and tag (`element.kind`, `element.tag`, `where kind is …`, `where tag is …`, negated and participant forms) | `renameKind`, `renameTag` | rewritten, with the protections of views | — |
| kind and tag | `removeKind`, `removeTag` | rejected while used, the use named as a modelled place | — |

A listed reference inside a definition carries `global: { type, name }` instead of a `view`. A cascade that would leave a global definition empty — its last predicate, the last target of a global style, the last `style` rule of a style group — is rejected in both modes: LikeC4 drops an empty definition silently. An addition (`addElement`, `addDeploymentNode`, `addDeploymentInstance`, `addView`) whose name is written inside `global { }` is not rejected for that: like a reference in a view, it is accepted unless it would change what a reference links to.

### References to global definitions

A `global predicate <name>` or `global style <name>` reference — in a view rule at any depth, or in the shared styles of a `views` block — follows the same policy as other references:

- **Rename.** `renameGlobal(type, name, newName)` rewrites the definition's name and every reference that resolves to it, in every loaded file, in one write; a reference with the same text that resolves elsewhere — a definition of the other namespace, or none — is left as it is. The new name is one identifier free in its namespace (`newName`); an unknown definition or a name defined twice in its namespace is rejected (`name`). The write is atomic: when a file would not parse after its edit, or any surviving reference would link elsewhere, no file changes (`newName`).

- **Remove.** `removeGlobal(type, name, { cascade? })` removes a definition. While a reference resolves to it, the removal is rejected with a `ReferencedRemovalError` on `name` listing every reference — `role: 'global-reference'`, `cascadable: true`, and the `view` it is written in, or `viewsBlock: { file, index }` for a shared style of a `views` block (with views, without views, or with only deployment views). With `cascade: true` every referring rule and shared style is removed, and a `group` it empties goes with it; the result lists them in `cascaded`. A view that would lose its last content is protected in both modes (see [A view's last content](#reference-policy)). The removal is atomic over every file.

```typescript
mutator.renameGlobal('predicateGroup', 'services', 'backends');
// predicateGroup backends { … } and every `global predicate services` that named it, in every file
```

### Where the library does not resolve references

The library resolves references in the model, deployment model, views and `global` blocks. Recovered dynamic steps use the ordinary roles and resolution rules for endpoints, relationship kind connectors and `navigateTo` properties. This includes branches and handlers that LikeC4 drops from the computed view. Resolved short endpoints keep their binding across element renames and moves. An addition that would capture one is rejected. A recovered unresolved endpoint follows the same policy as an unresolved endpoint at the root of the view.

Text the parser could not recover retains conservative protection, as do imports in the legacy flat library mode. The library compares names in these places as text outside comments and string values, and reports the file and line when a name blocks a write.

- **remove, rename, move**: when it is the affected name — of the removed, renamed or moved element and everything below it, node, instance, view, kind or tag — as a whole identifier or any dotted segment (`x.api` blocks removing `app.api`). This holds in both modes.
- **new names**: when it is the new name as a bare identifier or the leading segment of a dotted name. New names are those of an added element, deployment node, instance or view, the new name of a rename, and the names of a moved subtree at their new place. A kind or tag addition is not checked.

A longer identifier that only contains the name does not block. A move checks every name of the moved subtree in these protected places. In a recovered step such as `opt { other.api -> x }`, the resolved `other.api` keeps its target when `app.api` moves.

### Every write keeps resolved references

Every write that adds, removes, renames or moves an element, a deployment node or instance, or a view resolves again every reference of the table above. That covers relationship endpoints, `extend` targets, `instanceOf`, deployment endpoints, view `of` and `extends`, rule items, steps, `navigateTo`, style and `rank` targets. The write is rejected when a reference that resolved before would then resolve to another target, become ambiguous or stop resolving. What the write removes or rewrites on purpose follows the operation's reference policy. The field is the one that introduces the name, such as `name` for `addElement`, `addDeploymentNode` and `addDeploymentInstance`, or `id` for `addView`. Deployment renames and moves retain the written text of previously unresolved ordinary references.

In a bound workspace, the library checks surviving links in each project contribution before committing an edit. That includes imports and their uses in other projects and each project's interpretation of a shared file. A rejected edit reports the operation field and a `related` entry with the originating `project`, physical `file`, and zero-based source `range`. Existing rewrite and cascade policies apply to editable sources in the selected project.

Changing a logical kind, converting a declaration's spelling, unsetting text
or choosing an explicit text placement requires one editable authored
declaration, including when the source would remain unchanged. Logical writes
report selection failures on `fqn`. Deployment writes report them on `id`.
Before committing, the editor checks syntax in the changed files and verifies
affected surviving references in the loaded scope and its affected consumers.
Unrelated baseline semantic diagnostics can remain when the affected bindings
can still be established. A refusal leaves all staged documents unpublished.
[Logical model](model.md#element-properties) · [Deployment writes](deployment-writes.md#updating-nodes)

An exported root can move between editable files of its project when the move preserves its FQN and surviving bindings. Import reads then report the root's new declaration file.

A deployment node rename or move keeps previously bound references at their corresponding physical declarations. The editor rewrites a changed `extend` receiver as a full path and refuses the write if a previously unresolved strict receiver would bind.

Deployment node and instance moves carry source comments, preserve logical providers and verify effective presence. A carried or otherwise affected authored relationship must have two proven, effective deployment endpoints. The endpoints must be distinct and outside each other's ancestry. A missing or ineffective endpoint, or an invalid pair, refuses the move. Independent baseline diagnostics can remain when their authored bindings are preserved.

## Removing referenced elements

`removeElement(fqn, { cascade? })` removes the element with its subtree and what it owns, in both modes: the relationships with an endpoint in the subtree (and those declared in it), the `extend` blocks of the subtree, and the `extend a -> b` blocks that lose an endpoint or their relationship. Every other reference into the subtree follows the [reference policy](#reference-policy):

- an `instanceOf` of an element in the subtree rejects the removal; with `cascade` the instance goes, with its deployment relationships and its deployment-view items;
- a view `of` the subtree rejects it in both modes, and so do the views that `extends` such a view;
- a name of the subtree written where the library does not resolve references, as a whole identifier or any dotted segment (`x.api` blocks removing `app.api`), rejects it in both modes;
- view items, steps, style and `rank` targets, the items and targets of global definitions, and deployment relationships through an instance are removed by the cascade, unless a view would lose its last content or a global definition would be left empty.

A rejection is a `ReferencedRemovalError` (an `InvalidWriteError` on `fqn`) whose `references` lists every reference: `{ file, line, column, role, cascadable, view?, viewsBlock?, global? }`, 1-based, `role` naming the place (`instance-of`, `predicate-item`, `step-endpoint`, `style-target`, `rank-target`, `view-of`, `view-extends`, `opaque-flow`, `global-or-import`, `unrecovered`, …), `cascadable` whether `cascade` removes it, `view` the view it is written in. With `cascade: true` the result has `cascaded`: every reference the cascade removed, `{ file, line, column, role }`, at its position before the write; without `cascade` the result has no such key. When the cascade removes deployment relationships with the instances it removes (or one that steps through an instance into the subtree), the result also has `removedDeploymentRelationships`, listed as `removeDeploymentInstance` reports them (`{ source, target, title? }`, endpoints `{ id, element? }`). Nothing is written on a rejection.

If the cascade implicitly removes any flow blocks or parts, the library result and the standalone `remove-element --json` result include a nonempty `implicitFlowRemovals` array. Each entry has `kind` (the block or part keyword), `view` (the view id) and `path` (the zero-based address within that view before the edit). Both standalone and batch text identify each cleanup event. Use `implicitFlowRemovals ?? []` when processing the result. The complete edit rolls back if a surviving reference would change target, or if cleanup would strand written source in a previously contributing body. [Flow removal and cleanup rules](dynamic-view-steps.md#writing-steps)

## Renaming elements

`renameElement(fqn, newName)` replaces the name of the element's declaration (`api = service` and `service api` alike) and rewrites, in every loaded file, each reference whose target the rename changes: the element, everything below it, and an instance declared without a name (`instanceOf app.api`), which LikeC4 names after the element — its id changes with the name, and so do the deployment paths through it (`prod.vm.api.handler`). It returns `{ fqn, changedFiles }` with the new FQN.

Each rewritten reference keeps the shortest change that still links to the new target at its place:

1. its text, when that still resolves there (`handler` inside the renamed element's body stays `handler`);
2. else its text with the segments that name the renamed element (or such an instance) replaced, a selector suffix kept (`app.api.*` → `app.gateway.*`, `api -> db` → `gateway -> db`);
3. else the full FQN (or deployment id) of the new target;
4. else the rename is rejected.

The targets of `extend app.api { … }` blocks are rewritten too. References that did not resolve before the call are left as they are; every other reference must still link to what it linked to before.

The element keeps its own values and those of its kind. An element without a title of its own, whose kind has none either, shows its name as its title, and that title follows the new name; the old name is not written as a title. Manual layouts are not read or updated (see [Moving elements](#moving-elements)).

Rejected, with nothing changed (`InvalidWriteError`):

| Field | When |
| --- | --- |
| `fqn` | no element `fqn` is declared, or an import or unrecovered token writes the old name as an identifier or dotted segment or holds a reference into the renamed subtree |
| `newName` | invalid element name (see [Rejected writes](#rejected-writes)), existing element with the new FQN, the new name written in an import or unrecovered text as a bare identifier or leading segment of a dotted name, an unnamed instance that would get another node or instance's id (including in an `extend` block in any file, LikeC4's `Duplicate node name` or `Duplicate instance name`), or a reference whose target could not be preserved |

A previously unresolved endpoint in `opt { gateway -> other }` may resolve after a rename to `gateway`. If `gateway` already resolved, the rename preserves its existing target or rejects the write.

## Moving elements

Use `moveElement(fqn, { parent: null, block })` to select a [model block](model.md#choosing-a-model-block), even in the same file.

`moveElement(fqn, { parent, extend: { file, occurrence? } })` moves the same owned text to the selected extension body. The parent needs one local declaration, which can be read-only. The source and selected extension must be editable and syntactically sound. Selecting the element's current authored body returns `{ fqn, changedFiles: [] }` after those checks. A move to a different body under the same parent keeps the existing FQN. References that need rewriting must also be in editable files. The library checks their physical targets before publishing any edits.

`moveElement(fqn, { parent, file? })` moves the element's declaration — with its whole body and the comment lines directly above it (no blank line between), plus a comment ending its last line — to the end of the body of `parent` (a body is created when the parent has none), or, with `parent: null`, to the end of the first `model` block of `file` (a block is created when the file has none). Without `file`, a move to the top level stays in the element's current file. The text is indented for its new place and written with the new file's line ending; a file the element leaves keeps its `model` block, even when it is empty.

A comment moves with the declaration only when it is a whole-line comment (`// …` or `/* … */`, possibly over several lines) directly above it, with no blank line or code in between; a comment that ends another declaration's line (`db = service /* database */`) stays with that declaration. The lines inside a multi-line string value (`'…'` or `'''…'''` over several lines) are written as they are, not re-indented, so the value does not change. It returns `{ fqn, changedFiles }` with the new FQN.

Changing the parent gives the element and everything below it new FQNs. Every reference to them, in every file, and every reference written in the moved text, is written so that it links to the same element as before from its place: its text when that still resolves there (a relationship between two children of the moved element usually keeps `api -> db`), else the text with the segments up to the moved element written as its new path (`app.api.handler` → `core.api.handler`), else the full FQN; else the move is rejected. The targets of `extend` blocks of the subtree follow. References that did not resolve before are left as they are.

What LikeC4 derives from the hierarchy changes with a move, as it would by hand: with `app.api` moved to the top level, `include app.*` no longer shows `api`, and wildcards in scoped views, `x.**`, `x._` and implicit relationships follow the new tree. The explicit relationships, the element's properties and every written reference keep their targets. A move is not rejected because such derived view contents change.

**Manual layouts.** The library reads and writes `.c4` sources only. A manual layout that LikeC4's tooling saved for a view (a `.likec4.snap` file) is neither read nor updated by a rename, a move or a removal; after `renameView`, a snapshot keyed by the old id no longer applies to the view.

**Drill-down after a move.** LikeC4 gives a computed element node that has no `navigateTo` its drill-down when it computes the views: among the successfully computed element views whose `of` is that element and that have no `extends`, implicit views included, in the parsed model's order, it takes the first one other than the view the node is in. `moveView` changes the order of the files' views, so it may change the view LikeC4 picks; this is allowed. A written `navigateTo` and every other written reference keep their targets. See [Moving views to another file](views.md#moving-views-to-another-file).

Rejected, with nothing changed (`InvalidWriteError`):

| Field | When |
| --- | --- |
| `fqn` | no element `fqn` is declared, or an import or unrecovered token writes the name of the element or of anything below it as an identifier or dotted segment, or holds a reference into the subtree |
| `parent` | no element `parent` is declared; `parent` is the element or lies below it; the move changes neither the parent nor the file; an element with the new FQN exists; a relationship or a dynamic step would join an element and its ancestor (LikeC4: `Invalid parent-child relationship`); a deployment path through an instance (`prod.vm.app.api`) would name an element outside the instance's element — the error's `related` lists those paths (`{ file, line, column, construct: 'deployment-path' }`); a reference cannot be written so that it links to its target; another reference would link to something else; the moved text, going to another file, holds an `icon` or a `link` starting with `./` or `../` (LikeC4 resolves those against the file they are written in) |
| `file` | given with a parent; not a loaded file; the element's own file for an element already at the top level; and, for a move to the top level with `file`, every reason listed under `parent` after the first two |
| `extend.file` | selected extension file is unloaded, damaged or read-only |
| `extend.occurrence` | malformed, omitted when several blocks match in the file, or outside the matching range |

## Rejected writes

An identity edit of a logical relationship preserves its physical container and extension membership. A required extension rewrite that is shared, read-only or unprovable fails before publication. Endpoint rejections refer to `identity.source` or `identity.target`.

Deployment relationship addresses use workspace-relative file keys in a bound project. Flat input normalizes virtual separators and dot segments for matching. The reader preserves the loaded filename.

Every write call checks the values it introduces before anything changes. A rejected call throws an `InvalidWriteError` (exported): `field` names the offending option in the terms of the call (`name`, `kind`, `id`, `target`, `source`, `autoLayout`, `tags[1]`, `style.color`, `includes[0]`), `detail` says what is wrong, and no file changes. `apply` reports the same as `mutations[i].<field>` (the element name of `addElement` is its `id`) with exit code 1 and writes nothing; the CLI commands report it with the flag in place of the mutation path (`--id`, `--tags[1]`, `--style.color`).

| Value | Accepted |
| --- | --- |
| element `name` (`addElement`), `newName` (`renameElement`), view `id` (`addView`) | One LikeC4 identifier (letters, digits, `_`, `-`; not starting with a digit or `-`; no `.`; not a keyword such as `title`), not a reserved word (`this`, `it`, `self`, `super`, `likec4lib`, `global`), and not used yet: no element of a loaded file has the same FQN (a sibling in the parent's body or in an `extend` of the parent, or another root element), no view of any type has the same id. |
| node `name` (`addDeploymentNode`), instance `name` (`addDeploymentInstance`) | One LikeC4 identifier, not a reserved word, and an id (the parent's id + `.` + name; for an unnamed instance the last segment of `element`) no node or instance of a loaded file has — children declared in `extend` blocks included. |
| `kind` (`addElement`, `addDeploymentNode`) | One identifier. |
| `kind` (`updateElement`) | One identifier resolving to a unique declared logical kind in the selected scope. |
| `declarationForm` (`updateElement`, `updateDeploymentNode`) | `name-first` or `kind-first`. |
| `textPlacement` (`addElement`, `updateElement`) | Per-field placement for logical title, summary and technology. Updates also accept `remove-inline`. Errors name the placement field, for example `textPlacement.summary`. |
| Nullable declaration text fields | `TextInput` or `null` on logical element, deployment node and instance updates. Omission keeps the field. |
| `element` (`addDeploymentInstance`, `updateDeploymentInstance`) | A written model reference (`app.api`) or a canonical imported FQN (`@catalogue.platform.api`) with a visible spelling in the file containing `instanceOf`. |
| Deployment relationship `source.id` and `target.id` | A deployment node or instance reference. Write operations resolve it at the destination, and selectors use the deployment id reported by the read. |
| Deployment relationship `source.element` and `target.element` | A descendant's logical FQN under the named deployed instance. A descendant of an imported element uses its canonical FQN. The writer uses the path through the instance. |
| `node` (`addDeploymentExtend`, `removeDeploymentExtend`) | A local deployment node id, with any segments joined by `.`. |
| `occurrence` (`removeDeploymentExtend`) | A whole number from 1. |
| `source` and `target` (`addRelationship`), `target` (`addView` for an element view) | A written reference (`app.api`) or a canonical imported FQN (`@catalogue.platform.api`) with a visible spelling at the write site. |
| Relationship selector `source` and `target` (`updateRelationship`, `removeRelationship`, `addRelationshipExtend`) | Resolved FQNs, including canonical imported FQNs from relationship reads. Written endpoint text can also select a relationship. A new `extend` block needs a visible spelling for each endpoint in its destination file. |
| `autoLayout` (`addView`) | A direction (`TopBottom`, `LeftRight`, `BottomTop`, `RightLeft`), optionally followed by a whole-number rankSep and nodeSep (`LeftRight 120 40`). |
| `includes` items (`addView`) | Exactly one `include` rule of the view's type, whose references, kinds, tags and `with` values LikeC4 resolves in the new view, and no item LikeC4 drops (see [Adding views](views.md#adding-views)). |
| style values (`addElement`, `updateElement`, `addRelationship`, `updateRelationship` and the add / update writes of deployment nodes, instances and relationships) | See [Element style properties](model.md#element-style-properties) and [Relationship style properties](model.md#relationship-style-properties); a field the style type does not have is rejected. |

Every write that accepts `links` — the element, relationship, deployment node, instance and deployment relationship adds and updates, `addDeploymentExtend`, `addKind`, `updateKind`, the extension adds and patches, `addView` and `updateView` — checks them in the library before anything changes, in index order, the URL of a link before its label. `links` given as `undefined` counts as omitted, and so does a `label` given as `undefined`. A faulty link is an `InvalidWriteError` on `links` when the value is not an array (`null` included), on `links[i].url` when the position holds no link object (a sparse array's empty position included) or its URL is missing, not a string or not a link URL (`scheme://…`, `/…`, `./…`, `../…`, `@alias/…`, no whitespace), and on `links[i].label` when the label is not a string; the malformed-URL detail is the same for every operation (`"<url>" is not a link URL: expected …`). The accepted URLs and the text written for them do not change. `apply` and the commands report a malformed URL on `mutations[k].links[i].url` and `--links[i].url` while the input is validated, before the source is loaded; there an item that is not a link object is reported on `mutations[k].links[i]` (`--links[i]`), except in `updateElementExtend`, `updateRelationshipExtend` and `updateDeploymentExtend`, where it is `mutations[k].links[i].url` (`--links[i].url`) as in the library (see [Batch mutations](batch-mutations.md)).

A value that would add other DSL than the property asked for (`autoLayout: 'LeftRight\n exclude a'`, `style: { color: 'red\n shape cylinder' }`) is rejected by these checks, and so is a style value with a comment (`// ...`, `/* ... */`) or a separator (`color: 'red;'`): a style value is written in place of the existing one, where `red // x` would comment out a field that follows on the same line. Only what LikeC4 lexes as a comment counts: `//` inside a URI (`icon: 'https://example.com/a.svg'`) is accepted. `autoLayout` and `includes` items are written on lines of their own, so a trailing comment there (`'* // every element'`) is accepted and ends with the line.

Writes that accept library icon names can use a built-in or a custom declaration from any active source in the workspace. An unknown library name fails on the field being written. URI icons, aliases, relative paths, and `none` retain their written values.

Writes LikeC4 would reject are refused the same way:

| Call | Rejected when |
| --- | --- |
| `addBlock`, `removeBlock` | [Block type, file, folder, address and dependency errors](#block-occurrences) |
| Addressed placement | [Selector agreement, syntax and destination errors](#placement-and-file-choice) apply to every row below. |
| `addElement` | `kind` is not declared as an element kind by a specification (`element service`); a tag is not declared (`tag internal`); the new name would change what an existing reference links to, or is written where the library does not resolve references (field `name`, see [Reference policy](#reference-policy)). |
| `updateElement`, `updateRelationship`, `updateDeploymentRelationship` | a tag of `tags` is not declared. |
| `addRelationship` | `source` or `target` does not resolve to an element (LikeC4: `Could not resolve reference`); they resolve to the same element or to a parent and its descendant (LikeC4: `Invalid parent-child relationship`); a tag or `kind` is not declared; `kindForm: 'dot'` without a kind or with `bidirectional`; `file` with `placement: 'nested'`, or a file that is not loaded; an `extend a -> b` block with the new relationship's identity without `shared` (field `shared`, see [Relationship forms and placement](model.md#relationship-forms-and-placement)); the edited file would not parse, as when it already has a syntax error (field `file`, or `source` for `placement: 'nested'`). |
| `addView` | an element view's `target` does not resolve to an element; an `includes` item LikeC4 would not accept, resolve or would drop; `extends` with `target`, on a dynamic or deployment view, to no element view with a body, or closing an `extends` cycle (see [Adding views](views.md#adding-views)); the new `id` is written where the library does not resolve references (field `id`, see [Reference policy](#reference-policy)). |
| `updateView` | the view selector `id` is malformed (on `id`, `id.file` or `id.occurrence`), names no view or a view declared more than once, or is an unnamed view's address whose file is not loaded (`id.file`) or that is past the unnamed views of the file (`id.occurrence`) (see [Writing views](views.md#writing-views)); a tag is not declared; a link URL or `autoLayout` is invalid; an `order` that is not a non-negative safe integer, another `routing` or `variant`, a `variant` outside dynamic views; a `folder` with a line break, or a folder move that would change what a reference links to (see [Updating views](views.md#updating-views)); a `target` or `extends` the final type lacks, a patch leaving both clauses, an unresolved `target`, an `extends` that names no single element view with a body or closes a cycle, or a reference of the `extends` chain that would change what it links to (on `target` / `extends`, see [Changing `of` and `extends`](views.md#changing-of-and-extends)); a `type` that is not `element`, `dynamic` or `deployment` (`type`), and a conversion the final declaration does not fit, as `incompatible-conversion` with every item (see [Changing a view's type](views.md#changing-a-views-type)). |
| `addViewRule`, `replaceViewRule`, `updateViewRule`, `moveViewRule`, `removeViewRule` | `id` as for `updateView`; the address names no rule, its `index` and `path` disagree or its `text` does not match; the place has no such rule kind (`addViewRule` and `replaceViewRule` reject an `autoLayout` rule: it is written with `updateView`, and patched with `updateViewRule`); an `autoLayout` patch with no field (`patch`), `direction: null` or an unknown keyword, a spacing that is not a whole number from 0 to 9007199254740991, or a final rule with a `nodeSep` and no `rankSep` (`patch.<field>`, see [Patching autoLayout](view-rules.md#patching-autolayout)); the targets, values, names or expressions are not what LikeC4 resolves at that place and keeps; a move into the moved rule itself (see [Writing rules](view-rules.md#writing-rules)). |
| `updateViewsBlock`, `addViewsBlockStyle`, `updateViewsBlockStyle`, `removeViewsBlockStyle` | the block address names no `views` block of a loaded file (`block.file`, `block.index`); a folder with a line break; a kind other than `style` and `globalStyle`; a style rule's values, resolved in the scope of a `views` block; a shared-style address out of range or a `text` that does not match (see [View folders and views blocks](views.md#view-folders-and-views-blocks)). |
| `addGlobalPredicateGroup`, `addGlobalDynamicPredicateGroup`, `addGlobalStyle`, `addGlobalStyleGroup` | a name that is not one identifier or is used in its namespace; an empty definition; a rule kind the group type does not take; a rule's or the style's values in the global scope; a `file` that is not loaded (see [Global block](view-rules.md#global-block)). |
| `addViewRuleItem`, `updateViewRuleItem`, `removeViewRuleItem` | `id` as for `updateView`; the view's file is not editable (`rule` for an add, `address` for an update or remove, before any other address or value); the rule address misses (`rule.index`, `rule.path`, `rule.text`; `address.index`, `address.path`, `address.text`) or names a rule without items (`rule`, `address`); the item address misses (`address.item.index`, `address.item.text`, `before.index`, `before.text`); the last item would be removed (`address.item`); the item is not one item or the place does not accept it (`item`); an empty patch (`patch`); the expression is not one expression or carries `where` / `with` (`patch.expression`); a `where` edit (`patch.where`, `patch.where.at`, `patch.where.replace`, `patch.where.add`, `patch.where.position`, `patch.where.operator`, `patch.where.value`); a `with` patch (`patch.with`, `patch.with.<field>`, `patch.with.style`, `patch.with.style.<field>`) (see [Writing rule items](view-rules.md#writing-rule-items)). |
| `addViewRuleTarget`, `updateViewRuleTarget`, `removeViewRuleTarget` | `id` as for `updateView`; the view's file is not editable (`rule` for an add, `address` for an update or remove, before any other address or value); the rule address misses (`rule.index`, `rule.path`, `rule.text`; `address.index`, `address.path`, `address.text`) or names a rule other than `style` / `rank` (`rule`, `address`); the target address misses (`address.target.index`, `address.target.text`, `before.index`, `before.text`); the last target would be removed, or an update or remove breaks `rank same` (`address.target`); the target is not one target, the place does not accept it, or an add breaks `rank same` (`target`) (see [Writing rule targets](view-rules.md#writing-rule-targets)). |
| `addViewsBlockStyleTarget`, `updateViewsBlockStyleTarget`, `removeViewsBlockStyleTarget` | a malformed block address (`block`, `block.file`, `block.index` — `-1` even in a file that is not editable); the block's file is not editable or not loaded (`block.file`, before `block.index`), or the index is out of range in an editable file (`block.index`); the shared-style address misses (`style.index`, `style.text`; `address.index`, `address.text`) or names a `global style` reference (`style`, `address`); the target fields as for the view target writes, checked in the scope of the block (see [View folders and views blocks](views.md#view-folders-and-views-blocks)). |
| `addGlobalTarget`, `updateGlobalTarget`, `removeGlobalTarget` | `type` is not `style` or `styleGroup` (`type`); `name` is not a non-empty string, names no definition or one defined more than once (`name`); the definition's file is not editable (`name` for an add, `address` for an update or remove); `at` is not `{}` for a global style (`at`) or not `{ index, text? }` of a style of the group (`at.index`, `at.text`); an `address` of a global style with a key besides `target` (`address`), or an `address` of a style group that misses its style (`address.index`, `address.text`); the target fields as for the view target writes, checked in the global scope (see [Global block](view-rules.md#global-block)). |
| `addGlobalRuleItem`, `updateGlobalRuleItem`, `removeGlobalRuleItem` | `type` is not `predicateGroup` or `dynamicPredicateGroup` (`type`); `name` names no group or one defined more than once (`name`); the group's file is not editable (`name` for an add, `address` for an update or remove); the rule address misses (`rule.index`, `rule.text`; `address.index`, `address.text`); the item, `before`, `patch`, `where` and `with` fields as for the view item writes, checked in the global scope (see [Global block](view-rules.md#global-block)). |
| `updateGlobalStyle`, `addGlobalRule`, `updateGlobalRule`, `removeGlobalRule` | `type` or `name` names no definition, or one defined more than once in its namespace; a rule address out of range; a rule kind or value the group does not take; the last rule of a group (`removeGlobalRule`) (see [Global block](view-rules.md#global-block)). |
| `renameGlobal`, `removeGlobal` | `type` or `name` as above; a `newName` that is not one identifier or is used in its namespace, or an edit a file would not parse (`newName`); a reference to the definition that the mode does not remove, or a view that would lose its last content (`ReferencedRemovalError` on `name`, see [References to global definitions](#references-to-global-definitions)). |
| `addViewStep`, `updateViewStep` | `id` as for `updateView`, or a view that is not a dynamic view; an endpoint does not resolve in the view's document; a parent and its descendant; an undeclared kind, or a kind on a backward step; an endpoint or direction change of a chain segment; an invalid path or style value (see [Dynamic view steps](dynamic-view-steps.md#writing-steps)). |
| `addViewChain` | Invalid selector (`id` or a selector field), invalid statement boundary (`path` or `path[k]`), malformed input or invalid hop (`chain` or its nested field), invalid activation or missing intrinsic contribution (`chain`). |
| `addViewChainSegment` | Invalid selector or read-only file (`id` or a selector field), malformed or dropped chain address (`address`, `address.segment`, `path`, `text`), invalid inserted hop (`segment` or its nested field), invalid boundary, rebound hop or activation, or changed surviving direction or contribution (`at`). |
| `removeViewChainSegment` | Invalid selector (`id` or a selector field), malformed or dropped chain address (`address`, `path`, `text`), invalid hop selection, rebound hop or activation, or changed surviving direction or contribution (`segment`), or a rejected file edit or changed kind binding (`address`). |
| `addView` with `steps` | Invalid initial array or use outside a dynamic view (`steps`), or a rejected statement of the initial flow (`steps[i]` or its nested field). |
| `addViewFlow`, `addViewFlowPart`, `updateViewFlow`, `updateViewFlowPart` | an invalid boundary, stale source guard, unrepresentable title, malformed nested input, illegal placement or authored body that gives the view no steps. [Flow creation and title editing](dynamic-view-steps.md#creating-flows-and-editing-titles) |
| `moveViewStep`, `removeViewStep`, `removeViewFlowPart`, `addViewParallel` | an invalid address or guard, a move inside the source itself, a lost or invalid computed step, a body that would lose its contribution with unselected written content, or new illegal placement of a selected grouping statement. [Dynamic flow error fields](dynamic-view-steps.md#error-fields) |
| `moveViewFlowPart` | Invalid selector or read-only file (`id` or a selector field), malformed or unresolved source or loss of source contribution (`from` or its nested field), stale guard (`text`), invalid destination, loss of moved contribution, invalid activated content or a failed edit (`to` or `to[k]`). [Moving branches and handlers](dynamic-view-steps.md#moving-branches-and-handlers) |
| `renameView` | `id` names no view, a view declared more than once, an unnamed view or a view in a file the mutator cannot edit (`id`); a `newId` that is not one identifier or is declared by an authored view in a project that reads an edited file, a reference that must be rewritten in a read-only source, unrecovered text or an ambiguous view reference naming the old or new id, or a reference that would lose its binding (`newId`); `interpretation-conflict` (`newId`). See [Renaming views](views.md#renaming-views). |
| `moveView` | For addressed moves see [destination errors](#placement-and-file-choice). Without a block, the view selector `id` as for `updateView`, a view in a file the mutator cannot edit or one holding unrecovered text (`id`); a `folder` with a line break (`folder`); a `file` that is not loaded, read-only or the view's current file, moved text with an `icon` or `link` value starting with `./` or `../`, a project that reads the old file but not `file`, the id declared by another authored view in a project that reads `file`, a reference that would lose its binding, link to another declaration or become ambiguous, or cannot be proved, and `interpretation-conflict` (`file`). See [Moving views to another file](views.md#moving-views-to-another-file). |
| `removeView` | the view selector `id` as for `updateView` (`InvalidWriteError`); a reference to the view that the mode does not remove (`ReferencedRemovalError`, see [Removing views](views.md#removing-views)). |
| every view write | the edited file would not parse; a surviving reference would link to something else (see [Views › Writing](views.md#writing-views)). |
| `addDeploymentNode` | `kind` is not declared as a deployment node kind (`deploymentNode vm`); a tag is not declared; the new node would change what an existing reference links to, or its name is written where the library does not resolve references (field `name`, see [Adding nodes](deployment-writes.md#adding-nodes) and [Reference policy](#reference-policy)). |
| `addDeploymentInstance` | `element` does not resolve to one element as LikeC4 links `instanceOf` (LikeC4: `Could not resolve reference`); a tag is not declared; the new instance would change what an existing reference links to, or its id is written where the library does not resolve references (field `name`, see [Adding instances](deployment-writes.md#adding-instances) and [Reference policy](#reference-policy)). |
| `addElementExtend`, `addRelationshipExtend` | see [Creating blocks](model.md#creating-blocks). |
| `addKind`, `updateKind`, `addTag` | see [Specification defaults › Writing](specification.md#writing). |
| `renameElement` | see [Renaming elements](#renaming-elements). |
| `moveElement` | see [Moving elements](#moving-elements). |
| `renameKind`, `renameTag`, `removeKind`, `removeTag` | see [Renaming and removing kinds and tags](specification.md#renaming-and-removing-kinds-and-tags). |
| `removeElement` | `fqn` is not a declared element, or an edit would leave a file that does not parse (`InvalidWriteError`); a reference into the subtree that the mode does not remove (`ReferencedRemovalError`, see [Removing referenced elements](#removing-referenced-elements)). Field `fqn`. |
| `updateDeploymentNode` | `id` is not one declared node; a tag is not declared; `tags`, `links` or `metadata` while a loaded file has syntax errors (see [Updating nodes](deployment-writes.md#updating-nodes)). |
| `updateDeploymentInstance` | `id` is not one declared instance; a tag is not declared; a patched metadata key would not read as requested, as LikeC4 cannot hold an empty own map (`metadata.<key>`); `tags`, `links` or `metadata` while a loaded file has syntax errors (see [Updating instances](deployment-writes.md#updating-instances)). |
| `removeDeploymentNode`, `removeDeploymentInstance` | `id` is not one declared node (instance); the removal would change what a surviving reference links to (`InvalidWriteError`, field `id`); a reference into the subtree that the mode does not remove (`ReferencedRemovalError`, see [Removing referenced elements](#removing-referenced-elements)). |
| `addDeploymentRelationship` | an endpoint does not resolve to a node or instance, or its element part to an element of that instance (LikeC4: `DeploymentRelation target '…' not resolved`); the endpoints are one node or instance, or a parent and its descendant (LikeC4: `Invalid parent-child relationship`); `kind` is not declared as a relationship kind; a tag is not declared (fields `source.id`, `source.element`, `target.id`, `target.element`, `target`, `kind`, `tags[i]`; see [Adding deployment relationships](deployment-writes.md#adding-deployment-relationships)). |
| `updateDeploymentRelationship`, `removeDeploymentRelationship` | the selector matches no relationship or several without an address (`source`); the addressed file or occurrence is unavailable (`address.file`, `address.occurrence`); `tags`, `links` or `metadata` of an update while a loaded file has syntax errors; an identity update cannot prove its completed endpoints, original scope or final connector (`identity` and its fields). |
| `addDeploymentExtend` | `node` is not one declared node, or is an instance (LikeC4: `ExtendDeployment allows only DeploymentNode`); nothing to contribute (`tags`); a tag is not declared; neither `file` nor `block` is supplied, or the selected file is unavailable. |
| `editMetadataOccurrence` | see [Editing a metadata occurrence](text-and-metadata.md#editing-a-metadata-occurrence): the owner's selection and the write checks of its update, then the address (`edit.block`, `edit.key`, `edit.occurrence`, `edit.position`) and what the grouping can write (`edit.grouping`, `edit.value`). |
| `removeDeploymentExtend` | the file has no such block, or a rule of a deployment view refers to something declared in it, or the removal would change what a surviving reference links to (`node`); several blocks of the node in the file and no valid `occurrence` (`occurrence`). |

Where new text goes is described in [Placement and file choice](#placement-and-file-choice).

### Machine reasons

Some refusals carry a stable machine `reason` besides `field` and `detail`. Refusals that existed before keep their shape: a plain `InvalidWriteError` has no `reason`, and `AuthoredExtendError` keeps its own reasons.

View identity refusals are a `ViewIdentityError` (exported, an `InvalidWriteError`):

| `reason` | Field | Listed items |
| --- | --- | --- |
| `generated-view` | the view selector (`id`) | — |
| `generated-views-unavailable` | the view selector (`id`) | — |
| `incompatible-conversion` | `id` for an unnamed source; else the clause (`target`, `extends`, `variant`) when every item is that one written clause; else `type` | `incompatible`: `{ file, line, column, kind, text }` per item, at its position before the write; `kind` is `property`, `rule`, `step`, `clause`, `reference`, `shared-style`, `incoming-reference` or `unnamed` |
| `interpretation-conflict` | the input that caused the divergence (`newId`, `target`, `extends`, the selector or `file`) | `conflicts`: `{ file, line, column, text, bindings }` per reference — the existing reference's position and text, or for a clause the operation adds the view header's position and the proposed clause text; `bindings` holds one `{ project, binding }` per interpretation, `binding` being `edited` (links to the declaration the operation edits or selects), `none` (links to nothing) or `other` (links to another declaration, with its `file`, `line` and `column`) |

A write whose selector names no authored declaration is refused as `generated-view` when LikeC4 generates a view with that id, and as `generated-views-unavailable` when that cannot be decided from the sources the write sees (a model LikeC4 cannot build, or unrecovered text that could change it); any other miss keeps the plain "no such view" refusal ([Writes by a generated id](views.md#writes-by-a-generated-id)).

Metadata source refusals are a `MetadataOccurrenceError` (exported, an `InvalidWriteError`), raised by `getMetadataSource` and `editMetadataOccurrence`. A selector's own refusal keeps its class and reason (an `AuthoredExtendError` for an extension, for example), and a body in a read-only file keeps its update's error:

| `reason` | Field | Listed items (`related`) |
| --- | --- | --- |
| `invalid-owner` | `owner`, `owner.<key>`, `owner.relationship.<field>` | — |
| `owner-not-found` | `owner.element` | — |
| `unusable-file` | `owner` | `syntax-diagnostic` per syntax error of the body's file |
| `invalid-edit` | the `edit` field, such as `edit.action` or `edit.position.before.key`; `edit.key`, `edit.value`, `edit.value[i]` | — |
| `block-out-of-range` | `edit.block` | `metadata-block` per block of the body |
| `key-not-found` | `edit.key` | — |
| `occurrence-out-of-range` | `edit.occurrence` | `metadata-attribute` per occurrence of the key in the block |
| `position-not-found` | `edit.position` | `metadata-attribute` per attribute of the block |
| `grouping-required` | `edit.grouping` | — |
| `not-representable` | `edit.value`, `edit.value[i]` | — |

Each item is `{ file, line, column, range, construct }`, 1-based. The CLI commands and `apply` print the field path, the detail, prefixed with `[<reason>]` when the refusal has one, and one `  <file>:<line>:<column>` line per distinct item the detail does not already name, as for a `ViewIdentityError`. [Reading the metadata source](text-and-metadata.md#reading-the-metadata-source) · [Editing a metadata occurrence](text-and-metadata.md#editing-a-metadata-occurrence)

Positions are 1-based. A failed generated-view read is not a write refusal: it throws a `GeneratedViewsUnavailableError` (exported) with `reason: 'generated-views-unavailable'`, a `detail` and no field.

The CLI commands and `apply` print a `ViewIdentityError`, for every operation, on stderr with exit code 1: the field path, then the detail prefixed with `[<reason>]`, then one indented line per item:

```text
Error: --type: [incompatible-conversion] view 'flow' cannot be converted from a dynamic view to an element view: one item is incompatible, and nothing is removed implicitly
  views.c4:4:5 step a -> b
Error: mutations[0].newId: [interpretation-conflict] a reference would link to different declarations
  shared/views.c4:3:17 navigateTo v
    [app] edited
    [lib] other lib/views.c4:2:8
```

An `incompatible` item reads `<file>:<line>:<column> <kind> <text>`; a `conflicts` item reads `<file>:<line>:<column> <text>`, followed by one line `[<project>] <binding>` per binding (`other` adds the other declaration's `<file>:<line>:<column>`). A failed generated-view read command prints `Error: [generated-views-unavailable] <detail>` and exits 1.

Endpoints of `addRelationship` are resolved the way LikeC4 links them from the first `model` block of the chosen or default file: a name is looked up among the children of that block and the names unique below it, then the names unique across the file's model blocks, then the root elements of every loaded file; each further segment among the unique descendants of the previous one. So `addRelationship('app.gateway', 'app.cache')` is rejected when `cache` is declared only inside `app.gateway`: LikeC4 links `app.cache` to `app.gateway.cache`, a child of the source. `this` / `it` do not resolve at model level.

A new element can change how LikeC4 links references that are already written: with `app = service { api = service }`, a model-level `api -> other` links `api` to `app.api`, the only element of that name; once `other.api` exists, `api` is ambiguous and LikeC4 reports `Could not resolve reference`. A new direct child can also shadow a unique descendant (`app.api` linking to `app.inner.api` would link to a new `app.api`). `addElement` therefore resolves every reference of every loaded file again with the new element in place — view rules, dynamic steps, `navigateTo` and style and `rank` targets included — and is rejected, with nothing changed, when one that resolved before then resolves to another element or not at all. `addView`, `addDeploymentNode` and `addDeploymentInstance` do the same (see [Every write keeps resolved references](#every-write-keeps-resolved-references)). References that did not resolve before the call are not considered.

**Only what the call introduces is checked.** Problems already in the files — undeclared tags or kinds, dangling references, duplicates — are neither reported nor a reason to reject a valid write, so a workspace with unrelated LikeC4 errors still accepts valid edits. `validate()` still reports syntax errors only; [`validateModel()`](library.md#semantic-validation) reports what `likec4 validate` reports.

**Only the loaded files are known.** Declarations and elements of files that were not passed to `fromFiles` (or are outside `--dir`) are invisible: a kind, tag, custom color or endpoint declared only there is rejected, as the library cannot tell it from a typo. Load every file of the project (the CLI loads the whole `--dir` tree).
