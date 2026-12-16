# Text and metadata

[Documentation](../README.md)

## Text forms

At a `MarkdownOrString` property, the library and `apply` accept `TextInput`: a string, `{ md: string }` or `{ txt: string }`. An untagged string uses Markdown if it contains a line break or replaces a Markdown value. `{ md }` forces Markdown even on one line. `{ txt }` forces ordinary quoted text and rejects line breaks. A tagged object must contain exactly one of those keys. Update fields that already support removal also accept `null`.

| Placement | Fields that accept both forms |
| --- | --- |
| Model elements, deployment nodes and instances | Body `title`, `summary`, `description`, `technology` |
| Model and deployment relationships | Body `title` (`label` in logical relationship mutations and `title` in deployment relationship mutations), `description`, `technology` |
| Element and deployment node kinds | `title`, `summary`, `description`, `technology`, `notation` |
| Relationship kinds | `title`, `description`, `technology`, `notation` |
| Element, dynamic and deployment views | `title`, `description` |
| Element and relationship predicates | The supported strings, `notes` and `notation` within the supplied `with { }` DSL. In element predicates, `summary` and `description` share the description slot and the last applicable property wins. |
| Supported dynamic steps and chain segments | Body `title`, `description`, `technology`, `notes`, `notation` |
| View style rules, shared `views` styles, global styles and style groups | `notation` |
| All metadata bodies and extensions | String scalars and individual string array items |

Markdown that would occupy a positional `String` slot goes into the corresponding body property. A plain edit to an existing body property keeps that placement. A dynamic step's body title takes precedence over its positional title. `title: null` on a step clears both written titles and allows its existing fallback. Rule replacements use the form in the supplied DSL.

With default placement when creating a model element, deployment node or deployed instance, both
`summary: ''` and `summary: { txt: '' }` write `summary ''` and suppress the
inherited summary. Omit the field to inherit. `generateElement` uses the same
rule.

Positional `String` slots, group titles, link labels, view folders and selectors retain their existing grammar. A model element body has no `notation` property. Use its kind's notation or an applicable view style or predicate for the legend.

## Declaration text removal and placement

`updateElement`, `updateDeploymentNode` and `updateDeploymentInstance` accept
`null` for `title`, `summary`, `description` and `technology`. An unset removes
the field's inline assignment and every named assignment owned by the selected
declaration. Its usual fallback then applies. Removing an absent assignment leaves
the source unchanged after the declaration is resolved. If removing an early
slot would change the meaning of a later one, the editor moves the surviving
winning values into the body and preserves comments and existing named copies.

Logical `addElement`, `generateElement` and `updateElement` accept a
`textPlacement` object keyed by `title`, `summary` and `technology`.
`description` uses a named body property. Omit a placement key to use the
usual behavior for that field. An empty placement object is equivalent to
omitting the option.

| Intent | Request | Effect |
| --- | --- | --- |
| Write positional text | `{ summary: 'Details', textPlacement: { summary: 'inline' } }` | Writes a nonempty ordinary summary after an inline title. Markdown and gaps in the prefix are rejected. |
| Move the winning own value into the body | `{ textPlacement: { summary: 'body' } }` | Moves a winning inline value to a named property when needed. An existing named value can already be effective. Supply a value to write it in the body. |
| Expose a masked body value on update | `{ textPlacement: { summary: 'remove-inline' } }` | Removes just the inline assignment. The remaining named value then applies, followed by the usual fallback. |
| Clear every own assignment on update | `{ summary: null }` | Removes inline and named assignments, including duplicate named summaries. |
| Store an explicitly empty summary | `{ summary: '', textPlacement: { summary: 'body' } }` | Authors a named empty value and suppresses summary inheritance. `{ txt: '' }` expresses the same empty text. |

Creation requires a value for every placement choice. Updates can use
`inline` or `body` with an existing effective authored value. The inline
positions follow the order title, summary, technology. A decoded zero-length
inline summary falls through to the last named summary or to the default.
Explicit inline placement of an empty summary is rejected. If a declaration
has an opaque fourth string, its position must survive the edit.

```typescript
const text = {
  name: 'api',
  kind: 'service',
  title: 'API',
  summary: 'Public entry point',
  textPlacement: { title: 'inline', summary: 'inline' },
} as const;
generateElement({ indent: '  ', ...text });
mutator.addElement('app', text);
mutator.updateElement('app.api', { textPlacement: { summary: 'remove-inline' } });
```

Moving an authored title preserves its slash escapes and therefore the title
and folder of its implicit view. [Slashes in titles](#slashes-in-titles)

## Boolean metadata and migrating reads

`MetadataInput` accepts `TextInput`, a bare Boolean or a nonempty array of `TextInput` per key. `MetadataPatch` also accepts `null` per key to remove it. This applies to every existing metadata write, including `extend` operations. Boolean array items are rejected at their index. Write `false` for a bare Boolean and `'false'` for text.

LikeC4 drops text that is empty after trimming. A metadata write rejects a blank scalar or an all-blank array on `metadata.<key>`. An array with a nonblank item remains valid.

The effective `metadata` of an element, relationship, deployment node, instance or deployment relationship is a `MetadataMap` (`Record<string, string | boolean | (string | boolean)[]>`). Its `declared` and applicable `extendedBy` metadata are `DeclaredMetadataMap` (`Record<string, string | boolean | string[]>`). Update TypeScript consumers to narrow before using string methods and to check each item before writing mixed effective arrays back.

```typescript
const value = mutator.getElement('app')?.metadata?.enabled;
const entries = Array.isArray(value) ? value : value === undefined ? [] : [value];
const flags = entries.filter((entry): entry is boolean => typeof entry === 'boolean');
const labels = entries.filter((entry): entry is string => typeof entry === 'string');
mutator.updateElement('app', { metadata: { enabled: false, labels: ['false', { md: 'Reviewed' }] } });
```

Effective reads group repeated attributes in source order and deduplicate values of the same type when merging bodies. LikeC4's computed model stringifies Boolean metadata before grouping. A bare `false` and a quoted `'false'` in one body compute to `['false', 'false']`. Split across a declaration and an extension, they compute to `'false'`. The library yields `[false, 'false']` in both cases.

When patching an instance with inherited metadata, the library materializes unpatched inherited values in its body, preserving their order, types and representable source groupings. A mixed array can be represented by repeated attributes. For example, inherited `[false, 'false']` stays `[false, 'false']` in the library, while the computed value changes from `'false'` to `['false', 'false']` when the copy puts both values in one body. The update rolls back if a deleted key would reappear through fallback or a patched key would read differently from the normalized request.

## Replacing and removing metadata attributes

Every metadata update path (`updateElement`, `updateRelationship`, their `extend` updates, `addElementExtend` and `addRelationshipExtend` merges, and the deployment node, extension, instance and relationship updates) edits an existing attribute in its written form:

- **Replacement** rewrites only the value of the key's first occurrence in the first block. The key, a written `:` with its spacing, a trailing `;`, a comment inside the attribute and its trailing comment stay byte for byte: `owner: 'a'; // team` set to `'b'` gives `owner: 'b'; // team`. An array replaced by an array keeps its positions by index: a kept position takes the new item in its text form and keeps its comments, surplus positions go with their comments, and new positions follow the array's layout (on its line for a one-line array, on lines of their own at the item indentation for a multi-line one). A change between text, array and Boolean renders the new value and keeps the separators and the attribute's comments. One space is added only where the new value would join a neighbouring token (`k'x'` set to `true` gives `k true`).
- **Removal** — a `null` key, a later occurrence of a patched key, or a key moved out of an `extend` block — keeps the attribute's trailing and inner comments. They stay on their own line inside the block: at the attribute's indentation when nothing else stays on its line, right after the line when other text stays on it, and just before the closing brace (which then starts its own line) when that brace followed the comment on its line. Comments of the block itself (alone on a line, between two attributes, after the closing brace) never move; comments inside a removed array value go with it. [Property removals](write-behavior.md#property-removals) describes the rule for every property.
- **Blocks.** LikeC4 reads only the first `metadata { … }` block of a body, also an empty one, so an update never changes which block is read. A block left without attributes stays when it holds a comment. The first block stays, emptied, while the body has any later metadata block; it goes only when it is empty of attributes and comments and no later block remains. A later block emptied of its attributes goes when it holds no comment.

The reads stay those of 0.26.0: only the text keeps the written form, comments and lines. Positions later in the file shift, and so does any address bound to the file's content.

## Reading the metadata source

`getMetadataSource(owner)` (CLI [`get-metadata-source`](cli.md#read-commands)) returns the metadata of one owner as it is written. `owner` is an object with exactly one key, which takes the selector of that construct's existing update:

| Key | Selector |
| --- | --- |
| `element` | FQN: the declaration in the first file holding it, in load order (the one `updateElement` edits) |
| `elementExtend` | `{ fqn, file, occurrence? }`: only that `extend` block's own body |
| `relationship` | the relationship selector of `updateRelationship`, `position` included |
| `relationshipExtend` | the selector of `updateRelationshipExtend`; `shared` is not needed to read |
| `deploymentNode`, `deploymentInstance` | deployment ID |
| `deploymentExtend` | `{ node, file, occurrence? }` |
| `deploymentRelationship` | the selector of `updateDeploymentRelationship`, `address` included |

```ts
const { blocks, subjects } = mutator.getMetadataSource({ element: 'cloud.api' });
// blocks[0]: { block: 1, file: 'model.c4', sourceRange, read: true, attributes: [
//   { key: 'owner', occurrence: 1, sourceRange, value: "it's", form: 'text' },
//   { key: 'tags', occurrence: 1, sourceRange, value: ['x', ' y '], form: 'array' },
//   { key: 'owner', occurrence: 2, sourceRange, value: 'two', form: 'text' } ] }
```

- **`blocks`** are the `metadata { … }` blocks of the owner's own body in source order, numbered from 1. `read` is true only for the first: LikeC4 reads no other block of a body. An owner without a block has none, and so has an instance without its own block — its effective value is the inherited one.
- **`attributes`** are in source order. `occurrence` counts from 1 among the attributes with the same key in the same block. `value` is the declared value, as `declared` reports it — escapes decoded (`'it\'s'` reads `it's`, also inside an array), whitespace not normalized — and `form` is `text`, `boolean` or `array`. An attribute the parser recovered without a value, possible only in a file with syntax errors, has a key, an occurrence and a range, and no `value` or `form`; it counts for the occurrences.
- **`subjects`** are the constructs the owner's blocks contribute to, each with the identity its existing read uses (`fqn`; `sourceFqn`, `targetFqn` and `bidirectional` for a relationship; `id`; the endpoints of a deployment relationship), the `file` and `sourceRange` of its declaration, `present` and its effective `metadata` as the existing read returns it. An element or element extension has the element; a relationship extension has every relationship it applies to, one entry each; a deployment node extension has the node. An instance that the model does not have — its target does not resolve — is `present: false` with an empty map. Entries are ordered by file in LikeC4's document order, then position, whatever the order the files were given in.

The read selects the owner as its update does, without the update's write checks: it works on read-only files and on files with syntax errors. A refusal changes nothing. A malformed owner is a `MetadataOccurrenceError` `invalid-owner` on `owner` or `owner.<key>`, an element without a local declaration — only imported, or absent — is `owner-not-found` on `owner.element`, and a selector's own refusal keeps its class and reason under `owner.<key>` (`owner.<key>.<field>` for an object selector), for example `owner.deploymentRelationship.source` for an ambiguous deployment relationship, whose candidates say which files are editable.

## Editing a metadata occurrence

`editMetadataOccurrence(owner, edit)` (`apply` operation [`editMetadataOccurrence`](batch-mutations.md#editmetadataoccurrence), CLI [`edit-metadata-occurrence`](cli.md#editing-a-metadata-occurrence)) edits one attribute, or one key, of a selected metadata block of an owner's own body — also a later block that LikeC4 ignores, or a repeated key that the effective reads merge. `owner` is the object of [Reading the metadata source](#reading-the-metadata-source). `edit` addresses the block and key with the numbers that read lists:

```ts
mutator.editMetadataOccurrence({ element: 'cloud.api' }, { action: 'set', block: 1, key: 'owner', occurrence: 2, value: 'team-b' });
mutator.editMetadataOccurrence({ element: 'cloud.api' }, { action: 'remove', block: 2, key: 'late' });
mutator.editMetadataOccurrence({ deploymentInstance: 'prod.eu.api' },
  { action: 'insert', block: 1, key: 'zone', value: ['eu', 'west'], grouping: 'repeat', position: { after: { key: 'owner', occurrence: 1 } } });
```

| Field | Meaning |
| --- | --- |
| `action` | `set`, `remove` or `insert` |
| `block` | 1-based block number among the owner's blocks |
| `key` | the metadata key; for `insert` it may already exist, and the insert adds an occurrence |
| `occurrence` | 1-based occurrence of the key in the block, for `set` and `remove`; without it, every occurrence of the key in the block |
| `value` | for `set` and `insert`: a text input (string, `{ md }` or `{ txt }`), a Boolean, or a non-empty list of them |
| `grouping` | for `set` and `insert`: `preserve` (default), `array` or `repeat` |
| `position` | for `insert`: `{ before: { key, occurrence } }` or `{ after: { key, occurrence } }`; default the end of the block |

- **`set`** with an occurrence replaces that attribute. Without one it replaces every occurrence of the key in the block as one group, written where the first one is; the others are removed and their trailing comments stay.
- **`remove`** deletes the occurrence, or every occurrence of the key in the block, keeping their trailing comments. The block stays even when emptied — the first one too, so the edit never changes which block LikeC4 reads. An instance whose own block is emptied shows its element's whole map again.
- **`insert`** adds attributes of the key at the end of the block or next to the anchor. The text follows the [existing addition of a key](#replacing-and-removing-metadata-attributes): a one-line block stays on one line when the attribute renders on one line, a value laid out over several lines (explicit Markdown, an array of several items) is placed as that addition places it, and a block whose `{` and `}` are on different lines gets the attribute on a line of its own — when the `}` shares the last line, after what that line holds, a trailing comment included, with the `}` following the new attribute. The same holds next to an anchor in such a block: the attributes go on their own lines above an anchor that starts its line or shares it only with the `{` (the anchor then starts the next line), and below one that ends its line, after its trailing comment, or shares it only with the `}`. Next to an anchor that shares its line with another attribute, and in a one-line block, they go on the anchor's line, so no two attributes are parted. A trailing comment stays with its attribute, and the attributes keep their order. In an empty block the attribute goes after the block's `{`, never after a `{` inside a comment (`metadata /* { */ { }` gives `metadata /* { */ { k 'v' }`); this also holds when an update adds a key to that block.

The grouping decides the written form:

| Grouping | Written as | Takes | Refused |
| --- | --- | --- | --- |
| `preserve` | the selected attribute's form; for `insert`, one text or Boolean attribute for a single value, one array literal for a list | a text slot one text, a Boolean slot one Boolean, an array slot one text or a list of texts | any other value, at `edit.value`; several occurrences without `occurrence`, at `edit.grouping` |
| `array` | one attribute holding an array literal, even for one value | texts, at least one not blank | a Boolean, at `edit.value[i]` in a list, `edit.value` alone |
| `repeat` | one attribute per value, consecutive, where the target is | texts and Booleans, each text not blank | a blank text next to other values, at `edit.value[i]` |

In every grouping matched array positions keep their written form, the first written attribute keeps the separators and the trailing comment of the first one it replaces, a later one takes the separators of the replaced attribute at its index as written — its `:` and `;` with the spaces and tabs around them, a gap holding a comment or a line break getting the default spacing while the comment stays per the removal rule — else the defaults, and one space is added only where two tokens would merge (`a'x'b'y'` with `a` repeated as `[true, false]` gives `a true a false b'y'`). Booleans stay bare and text stays text. Neighbouring attributes, other keys and other blocks are untouched. A write whose text equals the current text changes nothing; gathering scattered repeats into consecutive attributes is a change.

The result reports the edit:

```ts
// { changedFiles: ['model.c4'], block: 1, blockRead: true,
//   subjects: [{ type: 'element', fqn: 'cloud.api', file: 'model.c4', sourceRange, present: true,
//                before: { owner: ['team-a', 'team-c'] }, after: { owner: ['team-a', 'team-b'] }, changed: true }] }
```

`subjects` are those of the source read, ordered the same way, each with its whole effective metadata `before` and `after` the edit as the existing reads return it, and `changed` when the two maps differ. `present` tells whether the SDK model has the subject after the edit, and `file` and `sourceRange` name the declaration in the written text: both describe the state after the operation. An edit of an ignored block reports every subject unchanged; a no-op returns `changedFiles: []` with the same report. The write is never refused because of what it does to the effective value.

The owner is selected and checked as its existing update does it: an extension in an editable file is written even when its target is declared in a read-only one, a relationship extension that applies to several relationships needs `shared: true`, and a body in a read-only file is refused with the update's own error. A key the subject already has from another body is written, and the report shows the merged result.

Validation runs in this order, and the first failure is reported: the shape of `owner` and `edit`; the key and the text values; the owner's selection; the write checks; the address; representability. A refusal changes nothing. The new refusals are `MetadataOccurrenceError` instances with a stable `reason`:

| Input | Field | Reason |
| --- | --- | --- |
| `owner` not an object, with no key, several keys or an unknown one | `owner` | `invalid-owner` |
| An FQN or ID selector that is not a non-empty string, a simple relationship selector of the wrong shape | `owner.<key>`, `owner.relationship.<field>` | `invalid-owner` |
| An extension or deployment relationship selector of the wrong shape, a selection that fails | `owner.<key>.<field>` | the selector's existing error, class and reason |
| An element without a local declaration | `owner.element` | `owner-not-found` |
| An extension in a file with syntax errors | `owner.<key>.file` | the existing `unusable-extend-file` |
| A body in a read-only file | as the update reports it | the update's error |
| Another body in a file with syntax errors | `owner` | `unusable-file`, the syntax diagnostics as `related` |
| `edit` not an object, an unknown field or one the action does not take, a missing or ill-typed field, a value outside its list, a `block` or `occurrence` that is not a positive integer, a `position` without exactly one side, an invalid anchor | that field, such as `edit.position.before.key` | `invalid-edit` |
| An invalid key or text, or only blank texts | `edit.key`, `edit.value`, `edit.value[i]` | `invalid-edit` |
| No block with that number | `edit.block` | `block-out-of-range`, the blocks as `related` (`metadata-block`) |
| The key is not in the block (`set`, `remove`) | `edit.key` | `key-not-found` |
| No occurrence with that number | `edit.occurrence` | `occurrence-out-of-range`, the occurrences as `related` (`metadata-attribute`) |
| No anchor attribute | `edit.position` | `position-not-found`, the block's attributes as `related` |
| Several occurrences under `preserve` without `occurrence` | `edit.grouping` | `grouping-required` |
| A value the grouping cannot write (table above) | `edit.value`, `edit.value[i]` | `not-representable` |

Block and occurrence numbers are valid for the text they were read from: after an `insert` or `remove` the later occurrences of the key shift, so read the source again before addressing them.

## Replacing and removing tag lists

A comma in a tag list starts a group, and LikeC4 reads the groups from the last one to the first, the tags of a group in source order: `#a, #b` reads `[b, a]`. LikeC4 reads a tag by its name token, which a comment or a line break may part from its `#`; every read does the same: `# /* keep */ old` and `#` followed by `old` on the next line read `old`. A `tags` update of an element, deployment node, instance, relationship (its line or its body), deployment relationship, `extend` block, kind or view states that reading order, and an existing list is edited in place:

- The written positions, taken in reading order, receive the requested tags by index. A position keeps its comma, its line, its text — `#` and the name on two lines, or with a comment between them, stay so — and the comments it owns; only the name changes: `# /* keep */ old` with `['new']` becomes `# /* keep */ new`. `#a, #b // x` with `['a', 'c']` becomes `#c, #a // x`; `#a #b, #c` with `['c', 'a', 'd']` becomes `#a #d, #c`.
- Surplus positions go with their comments. A group left without positions goes with its comma, and the list always starts with a position: `#a, #b;` with `['b']` becomes `#b;`, `#a, /* c */, #b;` becomes `/* c */ #b;` (the comment belongs to `#b`). Empty groups after the first kept one stay: `#a, , #b` with `['c', 'd']` becomes `#d, , #c`. The `;` and the list's own trailing comment stay.
- New tags follow the last position in reading order, at the end of the first group: after a group of several tags with that group's separator; after a one-tag group with a space on a kind and on a relationship line, and on a new line at the list's indentation in a body whose list starts its line.
- The request is read as LikeC4 reads tags — a leading `#` dropped, a repeated tag kept once — and a list that already reads that way is not rewritten, even when its source order differs: the file and its content-bound addresses stay.
- `tags: []` removes the list; the comments it owns stay, each on its own line inside the body, as for [property removals](write-behavior.md#property-removals).

The request covers only this list: tags from the kind or from `extend` blocks are not part of it, and the existing checks and the removal of extension contributions run first. `declared`, `extendedBy[].tags` and the kind tags of `fromSpecification` and of the specification read report the source order, which can differ from the request for a list with several groups (`[c, a]` above); the effective reads are those of 0.26.0.

## Multi-line metadata values

An untagged metadata string or string array item with line breaks is written as a LikeC4 Markdown string, one level deeper than its key:

```typescript
mutator.updateElement('app', { metadata: { manifest: 'apiVersion: v1\nkind: Deployment' } });
```

```
    metadata {
      manifest '''
        apiVersion: v1
        kind: Deployment
      '''
    }
```

LikeC4 (and the library) read it back as the value written.  As for any metadata value, LikeC4 removes the indentation shared by all lines and trims the value, so leading and trailing whitespace and common indentation are not kept.  Line breaks are written as the file's line ending, so in a file with CRLF line endings the value reads back with `\r\n` line breaks.  An untagged single-line update keeps Markdown when the existing slot is Markdown. `{ md }` and `{ txt }` select the form explicitly.

## Slashes in titles

In a view title, and in an element title that names an implicit view, LikeC4 reads `/` as a folder separator and `\/` as a literal slash.  Title values (`addView({ title })`, `addElement` / `updateElement` `title`) use the same notation: `\/` is written as is and every other backslash is escaped, so LikeC4 reads the title given.

```typescript
mutator.addView({ id: 'costs', type: 'element', target: 'app', title: 'Cost \\/ Benefit' }); // view "Cost / Benefit", no folder
mutator.addView({ id: 'prod', type: 'element', target: 'app', title: 'Deployment / Prod' });  // view "Prod" in folder "Deployment"
```

`getElement().title` reports such a title with `/` (`'Cost / Benefit'`), as LikeC4's model does; write `\/` again when passing it back as a title that should not create a folder.
