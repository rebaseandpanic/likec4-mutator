# Logical model

## Choosing a model block

`addElement(null, { name: 'api', kind: 'service', block })`, `addRelationship('api', 'db', undefined, { block })` and `moveElement('api', { parent: null, block })` accept an [address](write-behavior.md#placement-and-file-choice) such as `{ file: 'model.c4', index: 1 }`. It selects the second model block, including its scope for short names. It cannot be combined with nested placement, an extension or a parent.

A move between blocks of one file transfers the declaration and its comments even if the FQN stays the same. Moving a root to its current block returns `{ changedFiles: [], fqn }`. Lifting a child to that block's top level changes its FQN and updates its references. Without an address a move that changes neither parent nor file still fails.

## Library icons

`listLibraryIcons()` lists authored `likec4lib` declarations in file and source order, followed by the installed built-in names. Use `{ kind: 'custom' }` or `{ kind: 'builtin' }` to filter the list. A custom record includes its physical file, source range, and occurrence address. A shared file contributes each declaration once to the workspace. Each active project sees the same names.

`getLibraryIcon('tech:checkout')` returns the current binding or `null`. `listLibraryIconUses({ name?, file? })` lists the written reference and its resolved declaration at each physical location. URI icons, aliases, and `none` have their usual model style fields.

`addLibraryIcon({ name, file? })` adds a qualified token and makes it available to subsequent writes on the same instance. Without a file, it uses the first editable file with a `likec4lib` block, then the first editable file with a `model` block, then the first editable file, in LikeC4's file order. It rejects built-in names and any existing custom declaration with the same name.

The first custom declaration of a name wins across all loaded projects, ahead
of any built-in. Both lists use LikeC4's hierarchical natural file order,
breaking ties by code unit. Only `/` separates segments. On POSIX, `app/a/z.c4`
precedes `app/a\a.c4`, and `app/a/a.c4` and `app/a\a.c4` are distinct workspace
files. Within each file declarations follow the text. Uses follow the parsed
tree, visiting top-level block kinds in order of first appearance, then each
kind's blocks in text order. For example, `model`, `deployment`, `model` yields
the two model blocks' uses followed by the deployment uses.

`LikeC4Mutator.fromFiles` uses that same icon order regardless of input order.
It still rejects names that represent the same virtual path, including
`app/a/a.c4` together with `app/a\a.c4`. Without a workspace project,
`validateModel()` loads files in input order and can silently resolve a
duplicate differently from the reads.

`removeLibraryIcon({ address })` removes an occurrence returned by `listLibraryIcons`. `removeLibraryIcon({ name, file? })` requires a unique matching custom declaration. It removes an empty library wrapper with its last icon and protects the bindings above. In the POSIX example, a use of the duplicated name blocks removal from `app/a/z.c4` and allows removal from `app/a\a.c4`. Both add and remove return `{ changedFiles }`.

### Renaming a library icon

```ts
const { changedFiles } = mutator.renameLibraryIcon(
  { name: 'tech:team-cache', file: 'app/icons.c4' },
  'bootstrap:team-cache',
)
```

Use a unique custom name, optionally narrowed by file, or pass `{ address }`
from `listLibraryIcons` to choose one occurrence. A custom declaration can
shadow a built-in and still be selected. Built-ins alone have no address and
cannot be renamed.

The declaration stays in its block. Every bound `icon` reference moves with it,
including those in kind styles, deployment, views, shared and global styles,
and `with` bodies. Only name tokens change. Comments, line endings, URI and
path values, `none` and authored technology stay intact. Inferred technology
follows the new name when enabled. In this example the inferred `Team Cache`
disappears because the new icon uses the `bootstrap` prefix.

Renaming the first duplicate leaves the next declaration available under the
old name. Renaming a shadowed declaration changes only its own name. The
result lists each changed file once.

Checks run in order. The selector field below is `address` or `name`.

1. Check the selector shape and then `newName` as described in the [library guide](library.md#import-declarations-and-source-addresses).
2. Match exactly one custom declaration (selector field), then check that its file is editable (`address` or `file`). The same name now succeeds with `changedFiles: []`, even with uses in another project.
3. Check `newName` for a single token, then a built-in conflict, then a custom declaration anywhere in the workspace. The prefix is `aws:`, `azure:`, `bootstrap:`, `gcp:` or `tech:`, followed by zero or more letters, digits, underscores or hyphens. Spaces and comments are invalid.
4. Reject bound uses outside the editable files on the selector field. Reject capture of any unresolved use of the new name on `newName`, including in another project.
5. Parse every edited file, including any pre-existing errors, and verify all reference bindings before publication. Syntax and other binding failures use the selector field. Capture uses `newName`.

Reference failures report each offending occurrence at its original position,
once per physical use. The CLI prints `[project] file:line:column`, using the
first project listing a shared file. A refusal changes no files or addresses.
After a change, refresh addresses for the declaration file and every rewritten
file. Addresses in untouched files remain current. See the [revision and
content rules](library.md#import-declarations-and-source-addresses).

## Imports

`mutator.listImports()` returns the import declarations of the bound project.
Each item preserves its spelling and address even when its target cannot be
resolved. A resolved target carries the exact provider ID, local root name,
provider file and source range, and the identity `@<projectId>.<localFqn>`.
The implicit project can be referenced by its exact ID, `default`.

An imported name is visible in the file containing its declaration. Local
names retain precedence. References through an imported root can address its
descendants and report their project-qualified identities. A provider's own
imports stay in that provider's files.

`addImport({ project, name, file?, form? })` imports one provider root into an editable source. It appends to the provider's first braced declaration in that file when one is present. `form: 'single'` writes a separate declaration. With no suitable list, the default is a new singleton and `form: 'list'` writes braces.

The addition can resolve a previously unresolved reference. It preserves the
target, physical declaration and import occurrence of each resolved reference
in the selected project. This includes local references inside a `view of`
whose scope opens with the import. A binding conflict raises `InvalidWriteError`
on `name` with the reference's original project, file, line and column. The
sources and current addresses are preserved on refusal.

`addImport({ project, name, into, file? })` appends a root to the declaration
containing the occurrence addressed by `into`. The declaration supplies its
file and keeps its bare or braced form. Give its written provider in `project`.
An explicit `file` must agree with the address. Passing `form` with `into`
is refused. A bare declaration such as `import a /* keep */; from 'p';`
becomes `import a /* keep */, b; from 'p';`. A previously unresolved reference
may start resolving through the new occurrence. A live reference must keep
its target and import occurrence, including inside a view that inherits its
scope through `extends`. A conflict reports the source location on `into`.

`removeImport({ address })` removes the occurrence read by `listImports()`. `removeImport({ project, name, file? })` selects a unique written occurrence by provider and name. The library removes the declaration when its last item goes. Both calls return `{ changedFiles }`. A rejected removal of an in-use occurrence includes the use location. Read a fresh address after editing its file.

### Replacing an import

`updateImport(selector, { project?, name? })` uses the same selector as removal.
Omit a patch value to keep it. Passing the current value also keeps it.
An empty or identical patch validates the selector and returns
`{ changedFiles: [] }`. A change returns the one edited file in `changedFiles`.

The resulting provider must be a different loaded project from the reader,
and the name must be a unique provider root. A new name must be free among
the file's imports and visible local names. A provider-only change requires
a single written occurrence of the name in the file. The selected file
must be editable. The replacement may repair an unresolved occurrence.

A name change replaces its token in place and requires the occurrence to
have no live references. A provider change rewrites the provider in single
quotes in a one-item declaration. In a longer list, the original keeps its
other names, form, comments and terminators. The moved item goes into a
separate declaration of the same form immediately after the original.

- A trailing comment that ends on the declaration's line stays there. For
  example, `import a, b from 'p'; // keep` becomes `import a from 'p'; // keep`
  followed by `import b from 'q'` on its own line. The file keeps its
  original lack of a final newline when the comment ends the file.
- A construct on the same line moves to the line after the new declaration.
  `import a, b from 'p'; import c from 'r'; // c` becomes three lines.
  A short comment before the following construct stays with that construct.
- A comment continuing onto later lines follows the new declaration. In
  `import a, b from 'p' /* keep */ /* long…`, the short comment stays with
  the original and `/* long…` follows `import b from 'q'`.
  Inserted line breaks use the file's first line ending, or LF in a file
  with no line breaks.

A provider-only change keeps every bound reference's full relative path
under the imported root, including a path written using a shorter spelling.
A deployment reference keeps its instance. Other references keep their
targets and bindings. An unresolved or ambiguous reference must stay
unresolved. An unchanged relationship `extend` block must keep the same set
of receiving relationships. A violation reports the reference or block
location on `patch.name` when the name changes, or `patch.project` for a
provider change. See [Input checks and source addresses](library.md#import-declarations-and-source-addresses).

`listElements()` includes each imported root and its descendants once. Use an identity such as `@catalogue.platform.api` with `getElement`, `getElementSource`, or the `parentFqn` filter. `importedFrom` gives the provider project, file, local FQN, declaration range, and the contributing consumer import occurrences. The element source, own values, and kind defaults come from the provider. Structural element changes require a local declaration in an editable file.

Model relationships accept a visible written endpoint such as `platform.api` or its identity `@catalogue.platform.api`. `addRelationship` writes a spelling that links in the destination file and model scope. A nested relationship still needs an editable local source element. Pass the canonical endpoint from `getRelationships` into `updateRelationship` or `removeRelationship` to select the consumer's relationship.

[Documentation](../README.md)

## Supported properties reference

Which LikeC4 DSL constructs the library can read, add, update and remove — rule by rule of the LikeC4 grammar, including what is not supported yet — is listed in the [DSL coverage matrix](../likec4-coverage.md).

### Element properties

`addElement` and `generateElement` accept `declarationForm: 'kind-first'` to
write `kind name`. Omit the option or pass `'name-first'` for `name = kind`.
`updateElement` accepts both spellings and preserves the current form when the
option is omitted. A form-only edit retains the FQN, the authored literals and
body, and the order and line boundaries of comments in the header.

`updateElement(fqn, { kind })` reassigns an editable authored element to one
logical kind declared in the selected scope. The element keeps its FQN, children,
extensions and surviving links. The new kind supplies defaults wherever the
element inherits values, including imported reads and deployment instances.
Kind and inherited-tag predicates reevaluate with the new defaults.

```typescript
mutator.updateElement('app.api', {
  kind: 'worker',
  declarationForm: 'kind-first',
  summary: null,
});
```

Here the worker kind supplies the summary. The kind must be declared before the
update. [Text removal and placement](text-and-metadata.md#declaration-text-removal-and-placement)

| Property | Type | addElement | updateElement | DSL syntax |
|----------|------|:----------:|:-------------:|------------|
| kind | string | required | yes (reassign) | `name = kind` or `kind name` |
| declarationForm | `DeclarationForm` | yes | yes | `name = kind` or `kind name` |
| textPlacement | per-field placement | yes | yes | Positional title, summary and technology, or named body fields |
| title | `TextInput`, or `null` on update | yes | yes (replace or unset) | `= kind 'Title'` |
| summary | `TextInput`, or `null` on update | yes | yes (replace or unset) | `summary 'text'` or `= kind 'Title' 'summary'` |
| description | `TextInput`, or `null` on update | yes | yes (replace or unset) | `description 'text'` |
| technology | `TextInput`, or `null` on update | yes | yes (replace or unset) | `technology 'text'` or `= kind 'Title' 'summary' 'technology'` |
| tags | string[] | yes | yes (replace) | `#tagname` |
| links | {url, label?}[] | yes | yes (replace) | `link url 'label'` |
| bodyIcon | string (or `null` on update) | yes | yes (replace or clear) | `icon tech:go` |
| style | `ElementStyle` on create, `ElementStylePatch` on update | yes | yes (merge per-field, `null` clears) | `style { shape ... }` |
| metadata | `MetadataInput` / `MetadataPatch` | yes | yes (merge, `null` deletes a key) | `metadata { key 'val' }` or `metadata { key ['v1', 'v2'] }` |

`getElement`, `listElements` and `getRelationships` report `title`, `summary`, `description` and `technology` as LikeC4 reads them: common indentation removed and trimmed, a technology written inline (`= kind 'Title' 'summary' 'technology'`, `-> target 'label' 'description' 'technology'`) joined into one line, a Markdown string (`'''...'''`) as its content. `summary '  text  '` reads as `'text'`; a whitespace-only Markdown summary or description reads as `''`; an empty Markdown `title` or `technology` is no value.

### Element style properties

| Property | Values |
|----------|--------|
| shape | rectangle, component, person, browser, mobile, cylinder, storage, queue, bucket, document, agent |
| sizing | auto, fixed |
| color | primary, secondary, muted, slate, blue, indigo, sky, red, gray, green, amber, or a custom color declared in a specification (`color brand #3b82f6`) |
| icon | A built-in (`tech:postgresql`, `aws:lambda`) or declared library icon, a URI (`https://…`, `/…`, `./…`, `../…`, `@alias/…`; not `file://`) or `none` |
| opacity | Percentage from `0%` to `100%` (`40%`) |
| border | solid, dashed, dotted, none |
| multiple | true, false (a boolean) |
| size | xs, sm, md, lg, xl, xsmall, small, medium, large, xlarge |
| padding | Same as size |
| textSize | Same as size |
| iconPosition | left, right, top, bottom |
| iconColor | Same as color |
| iconSize | Same as size |

Values are checked before writing (see [Rejected writes](write-behavior.md#rejected-writes)); the keyword sets are taken from the grammar of the installed LikeC4.

`sizing` applies to model element styles, element and deployment node kind styles, and deployment node and instance styles. It also applies to supported element predicates with `with { }` in views and global element or dynamic predicate groups, to element, dynamic and deployment view style rules, and to shared `views` styles, global styles and global style groups. A sizing patch can change `fixed` back to `auto`. Omitting the field preserves its value. Relationship styles reject `sizing`, and deployment views retain their rejection of predicate `with { }`.

### Relationship properties

| Property | Type | addRelationship | updateRelationship | DSL syntax |
|----------|------|:---------------:|:------------------:|------------|
| label | `TextInput` | yes | yes (replace) | `-> target 'label'` |
| description | `TextInput` | yes | yes (replace) | `description 'text'` or `-> target 'label' 'description'` |
| technology | `TextInput` | yes | yes (replace) | `technology 'text'` or `-> target 'label' 'description' 'technology'` |
| tags | string[] | yes | yes (replace) | `#tagname` |
| links | {url, label?}[] | yes | yes (replace) | `link url 'label'` |
| metadata | `MetadataInput` / `MetadataPatch` | yes | yes (merge, `null` deletes a key) | `metadata { key 'val' }` or `metadata { key ['v1', 'v2'] }` |
| style | `RelationshipStyle` on create, `RelationshipStylePatch` on update | yes | yes (merge per-field, `null` clears) | `style { line ... }` |

### Relationship forms and placement

`addRelationship(source, target, label, { extend: { file, occurrence? } })` writes an implicit-source relationship inside an existing extension of the local element identified by `source`. Omit `placement` or pass `'nested'`. Use `extend.file` for this placement. A top-level `file` is exclusive with `extend`.

The target resolves from the selected extension body. An ordinary target uses that body's lexical scope. A canonical `@provider.element.child` requires a visible import of that exact declaration in the selected file. The write verifies the authored source and target before publishing. If existing relationship extensions would contribute to the new relationship, the error on `shared` lists those blocks. Use `shared: true` to accept the contributions. If the match set cannot be established, the write fails on `source` with the available authored locations.

```typescript
mutator.addRelationship('app', 'other.api', 'Reads', {
  extend: { file: 'ext/ops.c4', occurrence: 2 },
  kind: 'calls',
});
```

`addRelationship(source, target, label?, opts)` also takes the kind, the direction and the place of the new relationship:

```typescript
mutator.addRelationship('app.api', 'app.db', 'reads', { kind: 'calls' });                     // app.api -[calls]-> app.db 'reads'
mutator.addRelationship('app.api', 'app.db', 'reads', { kind: 'calls', kindForm: 'dot' });    // app.api .calls app.db 'reads'
mutator.addRelationship('app.api', 'ext', 'syncs', { bidirectional: true });                  // app.api <-> ext 'syncs'
mutator.addRelationship('app.api', 'ext', 'syncs', { kind: 'calls', bidirectional: true });   // app.api -[calls]<-> ext 'syncs'
mutator.addRelationship('app.api', 'app.db', 'reads', { placement: 'nested' });               // inside app.api: -> db 'reads'
mutator.addRelationship('app', 'ext', 'uses', { file: 'model/app.c4' });                      // top level of that file
```

- **`kind`.** A declared relationship kind, written `-[kind]->` by default or `.kind` with `kindForm: 'dot'`. The dot form has no bidirectional spelling, so `bidirectional` with `kindForm: 'dot'` is rejected.
- **`bidirectional`.** Writes `<->`, or `-[kind]<->` with a kind.
- **`textPlacement` and `tagsPlacement`.** Set `description` or `technology` in `textPlacement` to `'inline'` or `'body'`. Supply an ordinary label for inline description and an inline description for inline technology. An explicitly supplied empty string can fill a slot. Set `tagsPlacement: 'header'` to put supplied tags after the positional text, including on a line without text.
- **`placement: 'nested'`.** Writes the relationship without a source inside the body of the source element's declaration: `-> target`, `<-> target`, `-[kind]-> target`, `-[kind]<-> target` or `.kind target`.
  - A source without a body is given one, keeping its declaration form.
  - A local target is written in the shortest form that resolves there to the requested element, such as its name or a longer tail of its FQN (`other.api`). An imported target uses a written reference visible there or a spelling resolved from its canonical identity.
  - `file` is rejected with `nested`: the source's declaration decides the file.
- **`file` without `block`.** Places a top-level relationship at the end of the first `model` block of that loaded file. A `model` block is created when the file has none. Without `file`, the default file is used (see [Placement and file choice](write-behavior.md#placement-and-file-choice)).
- **`shared`.** When an `extend a -> b` block already has the identity of the new relationship — endpoints, kind, title (the kind's title when it has none), direction — LikeC4 would apply the block's tags, links and metadata to it. Such a write is rejected on `shared`, with `related` listing the blocks (`construct: 'extend-block'`). With `shared: true` it is written, and the blocks apply.

Top-level endpoints resolve from the selected model block, defaulting to the chosen file's first `model` block. For `nested`, the default file's first `model` block resolves the source. In a bound project, the target resolves inside that element's body, with the scopes and imports of its declaration file. With `fromFiles`, the target input resolves from the default file's first `model` block before the writer chooses its nested spelling.

### Selecting a relationship

Logical relationship reads report `navigateTo: { text, target }` when authored. The first reference to a uniquely named dynamic view wins. If none resolves, the first written value has a null target. Set `navigateTo` to the ID of a single declared dynamic view or use `null` to remove every navigation assignment.

Pass `identity` to change `source`, `target`, `kind`, `kindForm` or `bidirectional` inside the original declaration. The selector still identifies the original relationship, and endpoint changes use the roles as written. Set `kind: null` to clear the kind. Endpoint bindings and required extension rewrites are verified before the edit is published.

`updateRelationship(selector, patch)` and `removeRelationship(selector)` address exactly one model relationship of the workspace (`removeRelationship(source, target)` is the same as `{ source, target }`):

```typescript
mutator.removeRelationship({ source: 'app.api', target: 'app.db', matchTitle: 'reads' });
try {
  mutator.updateRelationship({ source: 'app.api', target: 'app.db' }, { technology: 'JDBC' });
} catch (e) {
  if (e instanceof RelationshipAmbiguityError) e.candidates; // [{ file, line, column, kind?, title?, effectiveTitle?, bidirectional }, ...]
}
```

- **`source`, `target`** — the absolute FQNs, else the reference text as written. A bidirectional relationship matches them in either order.
- **`matchKind`** — the kind as written (`-[kind]->` or `.kind`); **`matchTitle`** — the inline title as written, not the kind's title; **`matchBidirectional`** — `true` for `<->` relationships only, `false` for one-way ones only.
- **`position`** — `{ file, line, column }`, 1-based: where the relationship's declaration starts. It tells apart relationships no other field does.
- **Result.** Both return `{ changedFiles }`: the files whose text changed, in load order — for `removeRelationship` the file of the declaration and the files of the `extend a -> b` blocks removed with it. The changes are in memory; `serialize()` gives the texts.
- **Outcome.** No match is an `InvalidWriteError` on `position` when one was given, else on `source`. More than one match is a `RelationshipAmbiguityError` (an `InvalidWriteError`) on `source`. Its `candidates` list every match in LikeC4's document order, then source order. Passing one candidate's position back, with the same other fields, selects it.

Deployment relationships have their own selector (see [Updating deployment relationships](deployment-writes.md#updating-deployment-relationships)).

Set `label`, `description` or `technology` to `null` to remove every authored assignment of that field. Omitting a field leaves it as written. An explicit empty string remains an authored assignment and follows LikeC4's precedence. When a positional slot is removed, the writer carries any displaced effective own values into named body properties. The kind supplies defaults for cleared fields. If clearing `label` changes an extension's header, the write verifies its authored membership and native applicability before publishing. A block that must change and is shared, read-only or unprovable causes an atomic `label` error.

### Relationship style properties

| Property | Values |
|----------|--------|
| line | solid, dashed, dotted |
| color | Same as the element `color` |
| head | normal, onormal, diamond, odiamond, crow, open, vee, dot, odot, none |
| tail | Same as head |

### Reading styles

Pass `null` for a field in an update's `style` object to remove all its occurrences from the first authored style block. Other fields can be set or omitted in the same update. A first block emptied by the update stays when it contains comments or shields a later style block. Comments from cleared fields stay in the block. Clearing an absent field leaves the source bytes unchanged. The resulting effective style can still inherit the field from the kind or a project default. Relationship arrow defaults follow the authored direction.

`getElement`, `listElements` and `getRelationships` expose the authored styles, kind styles and effective styles.

```typescript
const api = mutator.getElement('app.api')!;
api.ownStyle;                 // { color: 'red', icon: 'tech:go' } — the first style { } block, then a body-level icon
api.fromSpecification?.style; // the kind's style { } block
api.style;                    // effective style for the selected context

const [rel] = mutator.getRelationships({ sourceFqn: 'app.api' });
rel.ownStyle;                    // { line: 'dashed' } — the relationship's first style { } block
rel.fromSpecification?.style;    // line, color, head and tail written in the relationship kind
rel.fromSpecification?.multiple; // the relationship kind's multiple flag, as written
rel.style;                       // effective; a bidirectional relationship always has a tail
```

- **Element.** The own style is the first `style { }` block (a later property overrides an earlier one), then a body-level `icon`. The body `icon` wins over `style { icon }`, as in LikeC4.
- **Relationship.** The relationship's own `line`, `color`, `head` and `tail` override the kind's. A bidirectional relationship gets the written or kind `tail`, then the written or kind `head`, then `'normal'` in order of preference.
- **Project defaults.** Bound reads fill missing fields from the selected project's configuration and LikeC4's built-in defaults. Flat reads use the kind and own style values. Authored opacity and icons are reported in their written form.
- **Technology.** A bound element with missing or empty technology can inherit technology from its effective library icon. The element's source project controls inference and alias lookup, including when it is imported. Authored icon values remain available in the style reads.
- **Where kind styles appear.** The kind's style and `multiple` are reported in `fromSpecification` and in the appropriate `getSpecification()` detail array. A view override has its own rule style, separate from the model or deployment style.

#### Migrating model element icons

Use `bodyIcon` when creating or updating a model element's body icon. Callers that used `style.icon` to replace a body icon must migrate that write. `style.icon` now always targets the element's nested style block. Both placements can be set together.

```typescript
mutator.updateElement('app.api', { bodyIcon: 'tech:go', style: { icon: 'tech:postgresql' } });
const api = mutator.getElement('app.api')!;
api.bodyIcon;       // 'tech:go'
api.styleBlockIcon; // 'tech:postgresql'
api.ownStyle?.icon; // 'tech:go'
mutator.updateElement('app.api', { bodyIcon: null });
```

After clearing `bodyIcon`, the nested icon applies, or the kind icon if the style block supplies none. A value of `'none'` in `bodyIcon` explicitly overrides both. The `apply` field is `bodyIcon`, with `null` on `updateElement`. The standalone flags are `--body-icon` and `update-element --unset-body-icon`. On a logical element, `style: { icon: null }` clears the nested icon independently of `bodyIcon`.

## `extend` blocks

An element can get tags, links and metadata from `extend X { ... }` blocks, in the same or other files:

```
// base.c4
model {
  app = service 'App' {
    #internal
    metadata { owner 'team-a' }
  }
}

// ext/ops.c4
model {
  extend app {
    #critical
    link https://runbooks.example.com/app 'Runbook'
    metadata { owner 'ops' }
  }
}
```

### Reading extensions

`getElement` / `listElements` report the **effective** `tags`, `links` and `metadata` — what LikeC4 itself builds for the element — plus their provenance:

```typescript
const app = mutator.getElement('app')!;
app.tags;        // ['internal', 'critical']
app.links;       // [{ url: 'https://runbooks.example.com/app', label: 'Runbook' }]
app.metadata;    // { owner: ['team-a', 'ops'] }
app.declared;    // { tags: ['internal'], metadata: { owner: 'team-a' } } — the declaration body only
app.extendedBy;  // [{ file: 'ext/ops.c4', address: { file: 'ext/ops.c4', occurrence: 1 }, sourceRange: {...}, tags: ['critical'], links: [...], metadata: { owner: 'ops' } }]
```

Merge rules (LikeC4 1.60.0):

- The defaults of the element's kind come first (see [Specification defaults](specification.md#specification-defaults)), then the declaration body, then every `extend` block of exactly this element — files ordered by path the way LikeC4 orders documents (natural and segment by segment: `a/x.c4` before `a.c4`, `ext9.c4` before `ext10.c4`; independent of the order passed to `fromFiles`), then source order within a file.
- `tags`: union without duplicates. Within one body, comma-separated groups (`#a, #b #c`) are taken last group first, as LikeC4 does (`['b', 'c', 'a']`); `declared` and `extendedBy` list them in source order.
- `links`: concatenated; duplicates are kept.
- `metadata`: every value of a key is collected (a key repeated inside one block too); when a key appears in more than one body, duplicate values are dropped. A key with one value maps to its scalar, including when written as `key ['v1']`. More than one value produces an array, which can include strings and Booleans. `declared` and `extendedBy` keep the form as written.
- Only the first `metadata { ... }` block of a body counts, as in LikeC4 — for the effective values, `declared`, `extendedBy` and relationship metadata alike. Later blocks are ignored, even when the first block is empty.
- Values are normalized as LikeC4 does: metadata values are dedented and trimmed and empty ones dropped (`k '  x  '` reads as `'x'`, `k ''` not at all); a link label is dedented, trimmed and joined into one line, an empty label is dropped. `declared` and `extendedBy` keep strings as written.
- `getElementSource` and `sourceRange` still refer to the declaration; each `extendedBy` entry carries the range of its block. Blocks that only declare nested elements, or nothing, are listed too.
- File names must denote distinct paths: `fromFiles({ 'a.c4': ..., './a.c4': ... })` throws.
- In the SDK and CLI JSON, a named block exposes `address: { file, occurrence }`. The file is the loaded source key. The 1-based occurrence counts blocks of this element in source order across the file's model blocks. Re-read after additions or removals that can shift an occurrence.
- A standalone `new C4Query(ast)` merges the document's own `extend` blocks and reports their decorations and ranges. Pass a `WorkspaceIndex` built from `{ file, ast }` documents to also obtain files and write addresses.
- A workspace with syntax errors is read best effort: what the parser recovers is merged.
- Relationships have `extend a -> b { ... }` blocks with their own matching and merge rules — see [Relationships](#relationship-extensions).

### Writing extensions

Use the existing element FQN with an address from `extendedBy` to patch or remove one authored element block. For a relationship block, supply the ordinary relationship selector alongside the block's file and occurrence.

```typescript
mutator.updateElementExtend({ fqn: 'app', file: 'ext/ops.c4', occurrence: 2 }, {
  tags: [],
  metadata: { owner: null },
});
mutator.removeRelationshipExtend({
  source: 'app.api', target: 'app.db', matchTitle: 'reads',
  file: 'ext/ops.c4', occurrence: 1, shared: true,
});
```

`updateElementExtend` and `updateRelationshipExtend` accept `tags`, `links` and `metadata`. Omitted fields keep their authored values. Empty tag or link lists clear that block's values. A metadata key set to `null` is removed from every metadata body in the block. An empty metadata map leaves the content as written after selection checks. A shared relationship block also requires `shared: true` for a no-op update.

`removeElementExtend` and `removeRelationshipExtend` cut the selected block. An element block's children and relationships go with it. Surviving dependents and surviving relationship extensions that would lose their last receiver block the cut. The result for all four operations is `{ changedFiles }`. [Removal and references](write-behavior.md#reference-policy)

`updateElement` keeps its documented semantics for the effective values:

| Patch | Declaration body | Every `extend X { ... }` of exactly this element, in every file |
| --- | --- | --- |
| `title`, `summary`, `description`, `technology`, `style` | updated as before | untouched (the grammar does not allow them there) |
| `tags: [...]` / `tags: []` | replaced / removed | tags removed |
| `links: [...]` / `links: []` | replaced / removed | links removed |
| `metadata: { k: value }` | `k` upserted | `k` removed |
| `metadata: { k: null }` | `k` removed | `k` removed |
| metadata keys not in the patch | kept verbatim | kept verbatim |

```typescript
mutator.updateElement('app', { tags: ['internal'], metadata: { owner: 'platform' } });
// base.c4:    #internal, metadata { owner 'platform' }
// ext/ops.c4: extend app { link https://runbooks.example.com/app 'Runbook' }
// => { changedFiles: ['base.c4', 'ext/ops.c4'] }
```

- New values always go into the declaration; `extend` blocks only lose the patched properties / keys. Nested elements, relationships, comments and other keys in the blocks are kept; a block that ends up empty (`extend app { }`) stays in place — remove it by hand if you do not want it.
- Extend blocks of descendants (`extend app.api`) are not touched by `updateElement('app', ...)`.
- A body may hold several `metadata { ... }` blocks; LikeC4 reads only the first. A patched key is upserted into the first block and removed from every block of the declaration and of the `extend` blocks; a removed attribute keeps its trailing comment. A block left without attributes is removed only when it holds no comment and, for a first block, no later block of the same body remains: otherwise it stays as an empty `metadata { }`, so the later block does not start counting. `updateRelationship` handles a relationship's blocks the same way. See [Replacing and removing metadata attributes](text-and-metadata.md#replacing-and-removing-metadata-attributes).
- After the update, reading the element returns what LikeC4 makes of the written value: e.g. `metadata: { k: ['v1'] }` reads back as `k: 'v1'` (`declared` keeps `['v1']`).
- `updateElement` returns `{ changedFiles }`: the files whose text changed, in load order (`[]` when nothing changed). It describes the in-memory state — use it to save only those files from `serialize()`.
- A faulty link is rejected before anything changes — `extend` blocks of other files included — on `links`, `links[i].url` or `links[i].label` (see [Rejected writes](write-behavior.md#rejected-writes)).
- An update of `tags`, `links` or `metadata` is rejected, before anything changes, while any loaded file has syntax errors (`validate()` is not empty): an `extend` block in that file could not be found reliably. Other properties can still be updated.
- The update is atomic in memory: when any file's edit fails, all files are restored. Writing files to disk (e.g. the CLI's `--output` / `--in-place`) happens file by file and is not atomic.
- `removeElement` deletes every `extend` block of the element's subtree; `addElement` and `generateElement` write only the new declaration — `extend` blocks that already target the new FQN start contributing once it exists.

When a link replacement clears links contributed by an `extend` block, that
block keeps its former trailing comments and their original line endings.
Only links in the direct declaration can donate separators to new links.
If a contributing extension is in a read-only or shared file, the complete
write fails and leaves every file untouched.

### Adding and moving children into an extension

Pass `extend: { file, occurrence? }` to `addElement(parent, options)` or `moveElement(fqn, { parent, extend })`. The address selects an existing editable extension of the specified parent. Use the `address` from `getElement(parent).extendedBy`. Omit `occurrence` when the file has exactly one extension of that parent.

```typescript
const extend = { file: 'ext/ops.c4', occurrence: 2 };
mutator.addElement('app', { name: 'cache', kind: 'service', extend });
mutator.moveElement('app.api', { parent: 'app', extend });
```

The move keeps `app.api` as its FQN in this example. Moving to its current authored body returns an empty `changedFiles` list. Use `extend.file` for this placement. The top-level `file` option is exclusive with `extend`. [Placement and write errors](write-behavior.md#moving-elements)

### Creating blocks

`addElementExtend(fqn, { file?, block?, tags?, links?, metadata? })` and `addRelationshipExtend(selector, { file?, block?, kindForm?, tags?, links?, metadata?, shared? })` require a loaded file or an existing model block. Both return `{ changedFiles, merged }`.

With `block: { file: 'ops.c4', index: 1 }`, only the first match in the second model block receives the contribution. If there is no match there, a new extension goes at its end. The address determines the scope for spelling both endpoints. Consent and metadata checks still cover every receiver. A separate `file` must agree.

```typescript
mutator.addElementExtend('app', { file: 'ext/ops.c4', tags: ['internal'], metadata: { runbook: 'ops-12' } });
mutator.addRelationshipExtend({ source: 'app.api', target: 'app.db', matchTitle: 'reads' }, { file: 'ext/ops.c4', links: [{ url: 'https://runbooks.example.com/db' }] });
// ext/ops.c4: extend app { #internal ... }  and  extend app.api -[jdbc]-> app.db 'reads' { link ... }
```

- **Merging without an address.** When `file` already has a block of the element (exactly its FQN), or one applying to the relationship, the contributions are merged into its first one: new tags at the end of its reading order — the end of its first group, before a `;`, after a space — so that they read last ([tag lists](text-and-metadata.md#replacing-and-removing-tag-lists)), new links and metadata keys at its end (a `metadata { }` block is created when it has none). A tag or link the block already has is not repeated; the same link in a block of another file is kept, as LikeC4 keeps duplicates. Otherwise a new block goes to the end of the file's first `model` block, created when the file has none. `merged` tells which.
- **The relationship block** is selected with the selector of `updateRelationship` (`source`, `target`, `matchKind`, `matchTitle`, `matchBidirectional`, `position`). A new block in a source-only SDK writes the absolute endpoint FQNs. In a bound project the destination file must have a spelling that resolves to each exact declaration, with `source` or `target` errors when it cannot. By default, new blocks use the canonical bracket connector for a kinded relationship, even if the selected relationship has a dot connector. An unkinded block uses `->` or `<->`. The block carries the relationship's effective title. LikeC4 applies a block to every relationship of its identity. When others share it, the call is rejected on `shared` with `related` listing them (`{ file, line, column, construct: 'relationship' }`). With `shared: true` the block applies to all of them.
- **Rejected** (`InvalidWriteError`, nothing changed): on `fqn`, an element no loaded file declares; on `source` / `position`, no relationship or several (`RelationshipAmbiguityError` on `source`), and, with omitted or bracket form, a relationship whose only title is its kind's default title; on `file`, an unloaded file or a missing file without a block address; on `links`, `links[i].url`, `links[i].label`, a faulty link; on `tags[i]`, `metadata.<key>`, an undeclared tag, an invalid metadata value, and a metadata key the element or relationship already has in its declaration or in any `extend` block of any file (with `shared`, also a key of the other relationships the block applies to) (a second value would turn LikeC4's value into an array — change it with an update); on `tags`, nothing to add.

- **`kindForm`.** Omit this option or pass `'bracket'` for the default connector. Pass `'dot'` to create a block with `.kind` for a directed relationship of a declared kind. Merging into the first eligible block keeps its authored connector. Explicit dot requests verify the physical endpoint bindings, the native receiving set and the absence of an applicability warning in every affected project. An invalid form, missing kind or bidirectionality fails on `kindForm`. If the write cannot prove applicability, it fails on `source` before publishing.

### Relationship extensions

A relationship can get tags, links and metadata from `extend a -> b { ... }` blocks (only directly in a `model` block):

```
// base.c4
model {
  api -[calls]-> db 'reads' {
    metadata { sla '99.9%' }
  }
}

// ext/ops.c4
model {
  extend api -[calls]-> db 'reads' {
    #critical
    metadata { owner 'ops' }
  }
}
```

Every relationship `getRelationships()` reports carries its direction: `bidirectional` is `true` for `a <-> b` and `a -[kind]<-> b`, `false` for `->`, `-[kind]->` and `.kind` — LikeC4's `isBidirectional`, the field deployment relationships report too. Each `extendedBy` entry of a relationship carries the direction of its block (`extend a <-> b` → `bidirectional: true`); entries of element and deployment node blocks have no such field.

`getRelationships()` reports effective `tags`, `links` and `metadata`, `declared` and `extendedBy`, as for elements. A relationship block's address counts occurrences of its matching identity within the loaded file. Use the ordinary relationship selector separately to identify the relationship itself.

LikeC4 1.60.0 decides which relationships a block applies to, and merges, as follows:

- A block applies to every relationship with the same source and target (resolved to FQNs), kind, title and direction. No kind matches only relationships without a kind (`-[calls]->` and `.calls` are the same kind); a kind no specification declares counts as no kind, as LikeC4 resolves it (`kind` in `getRelationships()` still reports it as written). Titles are compared dedented and trimmed; the title may be written after the target or as a `title` body property, and a relationship without a title is compared with the `title` of its kind's specification when that declares one. A bidirectional block (`extend b <-> a`) matches `a <-> b`; a directed block never matches a bidirectional relationship.
- The defaults of the relationship's kind come first (see [Specification defaults](specification.md#specification-defaults)), then the relationship's own values — its tags are those written on the relation line (`a -> b 'x' #t`) or else those of its body — then every matching block in the order used for elements. `updateRelationship` replaces tags where the relationship has them: on the relation line when it has any there (body tags in the same relationship, which LikeC4 reports as an error, are removed so they cannot take over), otherwise in the body.
- `tags` and `metadata` merge as for elements. `links` differ: a block's link is skipped when a link with the same url and label is already present; the relationship's own duplicates are kept.
- The kind's tags and links take part as described in [Specification defaults](specification.md#specification-defaults): a block's link equal to a kind link is skipped too.

`updateRelationship` treats these blocks like `updateElement` treats `extend X` blocks — same table and rules (new values go into the relationship; patched tags, links and metadata keys leave every matching block in every file; empty blocks stay; rejected while a file has syntax errors; atomic in memory) — and returns `{ changedFiles }`. In addition:

- The title identifies the relationship for its blocks, so a `label` that changes the title is written into every matching block as well (`extend api -[calls]-> db 'queries' { ... }`); otherwise they would stop applying.
- A block applies to every relationship with the same identity (e.g. `a -> b 'x'` and `a -> b { title 'x' }`). When an update would change such a shared block, it is rejected before anything changes, because the other relationship would change too.
- A `label` that changes the identity is rejected, before anything changes, when the relationship's blocks would then also apply to another relationship that already has the new identity, or when blocks of the new identity with tags, links or metadata exist (even if no relationship has it yet): they would start applying to the renamed relationship.
- `removeRelationship` also removes the blocks that applied to the removed relationship and apply to no remaining one (they would match nothing). `removeElement` removes, besides those of the relationships it removes, every block whose source or target is in the removed subtree. Blocks that matched nothing before are left alone.
