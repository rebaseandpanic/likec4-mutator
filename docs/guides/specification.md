# Specification defaults

[Documentation](../README.md)

`getSpecification()` and `get-specification --json` expose the same `SpecificationInfo` or `null` for an empty specification. The existing `elementKinds`, `relationshipKinds`, `deploymentNodeKinds` (when present) and `tags` lists remain. `elementKindDetails`, `relationshipKindDetails`, `deploymentNodeKindDetails`, `tagDetails` and `colors` follow first-seen name order. They include declaration `sourceRange` and `file` when named. Kind details report the selected defaults even for unused kinds. `tagDetails[].color` contains the written reference or literal when present. `colors[].value` preserves the literal spelling. A color-only specification is included.

A kind declared in a `specification` block can carry defaults, and LikeC4 applies them to every element or relationship of that kind:

```
specification {
  element service {
    #backend
    title 'Service'
    technology 'Node'
    link https://wiki.example.com/services 'Service guide'
  }
  relationship async {
    #queue
    title 'Asynchronous'
    technology 'Kafka'
  }
  tag backend
  tag queue
  tag critical
}
model {
  api = service {
    #critical
  }
  db = service 'DB'
  api -[async]-> db
}
```

`getElement` / `listElements` / `getRelationships` report the values LikeC4 1.60.0 computes from them, and `fromSpecification` tells where they come from:

```typescript
const api = mutator.getElement('api')!;
api.title;             // 'Service'
api.technology;        // 'Node'
api.tags;              // ['backend', 'critical']
api.links;             // [{ url: 'https://wiki.example.com/services', label: 'Service guide' }]
api.fromSpecification; // { kind: 'service', file: 'spec.c4', sourceRange: {...}, title: 'Service', technology: 'Node', tags: ['backend'], links: [...] }

const [rel] = mutator.getRelationships({ sourceFqn: 'api', targetFqn: 'db' });
rel.title;             // 'Asynchronous'
rel.tags;              // ['queue']
```

Rules (LikeC4's own, applied before any `extend` block):

| Property | Element | Relationship |
| --- | --- | --- |
| `title` | own when non-empty (after dedent and trim); else the kind's when non-empty; else the element **name** — so an element `title` is always defined | own when non-empty; else the kind's; else own (`''` or none) |
| `summary` | own, else the kind's. An empty summary written after the title (`x = s 'T' ''`) is no summary; an empty body `summary ''` is a summary | — (a relationship kind has none) |
| `description` | own (an empty body `description ''` included), else the kind's | own (an empty one in the body included; an empty one written after the title is none), else the kind's |
| `technology` | own (`''` included), else the kind's, with icon inference on bound reads | own (`''` included), else the kind's |
| `tags` | the kind's, then own, then `extend` blocks — without duplicates | same |
| `links` | own; the kind's only when the element has none of its own; then `extend` blocks | same, with the `extend` link rule for relationships |
| `metadata` | not affected (a kind declares none) | not affected |

- `fromSpecification` (`KindDefaults`) holds the kind name, its file and `sourceRange`, the strings normalized like the effective values, and tags and links as written. It is present whenever a specification declares the kind (also without defaults) and absent otherwise: an element of an undeclared kind (LikeC4 leaves it out of its model; the library still reports it, with its name as title), a relationship without a kind or with an undeclared one.
- A kind declared more than once (a LikeC4 validation error the library does not report) is taken as LikeC4's model builder takes it: the declaration of the last file (ordered as for `extend` blocks); within a file the last one for an element kind, the first one for a relationship kind.
- The kind's `style` is reported in `fromSpecification.style`, and a relationship kind's `multiple` in `fromSpecification.multiple`; the effective style combines it with the own one (see [Reading styles](model.md#reading-styles)).

A bound project uses `project.config.styles` together with LikeC4's built-in presentation defaults. The effective model element style applies the declaration's kind and own values on top. Imported elements keep their provider's own and kind values and use the selected project's presentation. Relationships fill missing `color`, `line` and `head` after computing the bidirectional tail from the own or kind `tail`, then the own or kind `head`, then `normal`. `ownStyle`, `fromSpecification.style` and `project.config.styles` expose the individual inputs. Flat `fromFiles` reads keep the own and kind merge.
- Kind notation is available in `getSpecification()` through `elementKindDetails`, `deploymentNodeKindDetails` and `relationshipKindDetails`. Reads of elements, deployment nodes and model or deployment relationships with a declared kind can also use `fromSpecification.notation`.

For bound elements, `inferTechnologyFromIcon` defaults to `true`. If technology is missing or empty, the effective icon can supply it (`tech:postgresql` gives `Postgresql`). A valid body icon takes precedence over a style block icon, then a kind icon. A configured image alias or `icon none` supplies no technology. An unknown alias allows the next icon to take precedence. The source project supplies the setting and aliases for imported elements. Aliases are read as configuration data and icon strings stay as written. Flat reads keep the written or kind technology, including `''`.

## Writing

`addKind`, `addTag` and `addColor` accept an existing [block address](write-behavior.md#placement-and-file-choice). For example, `mutator.addTag('beta', { block: { file: 'spec.c4', index: 1 } })` appends to the second specification in that file.

Kinds and tags are declared and their defaults changed with their own calls:

```typescript
mutator.addTag('backend');                                   // => { changedFiles }
mutator.addKind('element', 'service', {                      // 'element' | 'relationship' | 'deploymentNode'
  title: 'Service', summary: 'Runs code', description: 'A service', technology: 'Node',
  tags: ['backend'], links: [{ url: 'https://wiki.example.com/services', label: 'Service guide' }],
  file: 'spec.c4',                                           // optional
});
mutator.updateKind('relationship', 'async', { title: null, technology: 'Kafka' });
mutator.updateKind('element', 'service', { style: null });
```

- **Where.** Without a block address, a new kind, tag or color goes to the end of the first `specification` block of `file`, else of the first file in LikeC4's document order that has a `specification` block, else of the first file with a `model` block, else of the first file; a block is created when that file has none, never a second one in a file (LikeC4 warns `Prefer one specification per document`).
- **Names.** A name must be one LikeC4's grammar accepts for that declaration — `element model` is accepted, `element view` is not — and a kind name none of LikeC4's reserved words (`this`, `it`, `self`, `super`, `likec4lib`, `global`), which it rejects for kinds but not for tags. Element kinds, relationship kinds, deployment node kinds and tags are separate name spaces: a name is taken only by a declaration of the same type, in any loaded file.
- **Defaults.** `title`, `summary` (element and deployment node kinds), `description`, `technology` and `notation` accept `TextInput`. `updateKind` edits the declaration where it is. A text value replaces the kind's value and `null` removes it. `tags` and `links` replace the written ones (`[]` removes them); a kind's tag list keeps its commas and comments and reads in the requested order ([tag lists](text-and-metadata.md#replacing-and-removing-tag-lists)). `style` merges per field, so an omitted field stays and `null` removes a field. Element and deployment node kinds use `style { }` and include `style.multiple`. Relationship kinds write `color`, `line`, `head` and `tail` directly in the kind body, with a separate optional `multiple` (`true`, `false` or `null` on update). A `sizing` field is legal in element styles, including deployment styles and view overrides.
- **Rejected** (`InvalidWriteError`, nothing changed): on `type`, a type other than the three; on `name`, a name the grammar does not accept, a name already declared for the type, an update of an undeclared kind or of one declared more than once; on `patch`, an empty update; on `summary`, a relationship kind summary; on `tags[i]`, an undeclared tag; on `links`, `links[i].url` or `links[i].label`, a faulty link (links that are not an array, `null` included; a position without a link object; a missing, non-string or invalid URL; a label that is not a string); on `file`, a file that is not loaded; on `title`, a relationship kind title change that would make an `extend a -> b` block start or stop applying to a relationship of that kind written without a title — LikeC4 matches the blocks by the title the relationship takes from its kind — with `related` listing those blocks (`construct: 'extend-block'`).

`updateElement` and `updateRelationship` edit the declaration and its `extend` blocks as described below, never the specification. The patch is written as given, and the effective value afterwards follows the rules above:

| Patch | Effective value after the update |
| --- | --- |
| `tags: T` | kind tags, then `T`, without duplicates — `tags: []` leaves the kind tags |
| `links: L` | `L` when non-empty; `links: []` brings back the kind links |
| element `title: ''` / relationship `label: ''` | the kind title; for an element of a kind without one, the element name |
| element `summary: S` / `description: S` | `S`, `''` included when written in the body (an empty summary written after the title reads as the kind summary) |
| element `technology: S` | `S`, including `''` on flat reads or when inference is disabled. An empty value on a bound read with inference enabled can derive technology from the effective icon. |
| relationship `description: S` / `technology: S` | `S`, `''` included. An empty relationship description written after the title reads as the kind description. |
| `metadata` | as without kind defaults |

For an element or deployment node kind, `updateKind` with `style: null` removes every style block and its [own comments](write-behavior.md#block-occurrences). Other properties and comments stay in place. With no block to remove, the reset alone returns `{ changedFiles: [] }`. Other patch fields still apply. A field patch such as `style: { color: null }` keeps the first block even when empty. A relationship kind rejects a whole reset on `style`, as does `addKind` for any kind. Duplicate declarations prevent selection on `name`.

The CLI accepts `update-kind --type element --name service --unset-style`. A relationship kind or a simultaneous `--style` fails on `--unset-style`. The batch form is `{"op":"updateKind","type":"element","name":"service","style":null}` and rejects a relationship reset on `mutations[i].style`. Both examples print `updateKind: changed the element kind 'service'`.

An `updateKind` link replacement keeps matched separators from that kind.
Replacement links are appended at the usual kind insertion point. Each old
trailing comment stays at its original slot on a line of its own, ahead of
any properties that followed it. [Link matching](write-behavior.md#replacing-links)

## Palette and tag colors

```typescript
mutator.addColor('brand', '#3b82f6', { file: 'spec.c4' });
mutator.addTag('critical', { color: 'brand' });
mutator.updateColor('brand', 'rgba(59, 130, 246, 0.5)');
mutator.updateTag('critical', { color: null });
mutator.removeColor('brand'); // succeeds when the color has no other uses
```

A palette declaration takes a hexadecimal color, `rgb(...)` or `rgba(...)`. Hexadecimal literals in palette declarations and tag colors are checked for 3, 6 or 8 digits after LikeC4 converts the value. For example, `#00123` is valid and has the same effective color as `#123`. Declaration reads preserve `#00123` as written. RGB channels range from 0 to 255, and alpha from 0 to 1 or 0% to 100%. Tags also accept a theme token or a declared custom token. Style `color` and `iconColor` take references, including custom tokens that resolve in the loaded workspace. `removeColor` checks every loaded file, including recoverable references in unsupported constructs. A live reference or uncheckable syntax rejects `name` and reports source locations.

`mutator.renameColor('brand', 'accent')` changes the declaration name and every typed use in tag colors, `color` and `iconColor`, including repeated properties and parsed uses inside unsupported constructs. Each edited file appears once in `changedFiles`. The literal, strings, markdown, comments, keywords and theme tokens stay unchanged.

The check covers all loaded projects. A missing or duplicate declaration or a read-only declaration or use rejects `name`. An invalid, inherited, theme or already declared name, a previously unresolved use of the new name or a result that fails to parse rejects `newName`. An exact import item or unrecovered text naming either value rejects its field. Affected places appear in both `detail` and `related`. A refusal leaves all files unchanged.

The CLI command `rename-color --name brand --new-name accent` and the batch operation `{"op":"renameColor","name":"brand","newName":"accent"}` print `renameColor: renamed the color 'brand' to 'accent'`. The [CLI](cli.md) reports errors on `--name` or `--new-name`. A [batch](batch-mutations.md) reports `mutations[i].name` or `mutations[i].newName`.

### Removing a color in use

With no options or `{ cascade: false }`, `removeColor('brand')` still rejects a used color. Choose one strategy to remove a used color.

- `mutator.removeColor('brand', { replacement: 'accent' })` rewrites every typed use to another custom color declared once in the project or a theme token such as `blue`. The replacement must be storable in LikeC4's palette. The check applies even with no uses.
- `mutator.removeColor('brand', { cascade: true })` removes each referring `color` or `iconColor` property, including its separator, or the color clause of a tag. Each loses its [own comments](write-behavior.md#block-occurrences). A trailing comment stays when the property shares its line with other code. Clearing a tag with `updateTag` still preserves the trailing comment. Owners stay even when empty. Other occurrences keep their values. Where no value remains, LikeC4 applies inheritance or its default.

Both strategies remove the declaration exactly as an ordinary removal does and return `changedFiles`. Only a cascade returns `cascaded`, an array with one entry per removed reference token or `[]` for an unused color. Each entry includes the original `file`, one-based `line` and `column`, `role` (`color-reference` or `icon-color-reference`) and the enclosing `view`, `viewsBlock` or `global` when applicable.

An invalid replacement or a replacement combined with `cascade: true` rejects `replacement`. A missing or duplicate source color, read-only declaration or use, exact import item, unrecovered use or damaged syntax in any checked project rejects `name`. Places appear in `related` and `detail`. A refusal writes nothing.

Use `remove-color --name brand` with `--replacement accent` or `--cascade`. In a batch, add `"replacement":"accent"` or `"cascade":true` to `{"op":"removeColor","name":"brand"}`. Both print `removeColor: removed the color 'brand'`. A nonempty cascade adds `removeColor: cascade removed` followed by the comma-separated `file:line:column (role)` entries.

The equivalent CLI flags are `add-color --name brand --value '#3b82f6'`, `update-color --name brand --value 'rgba(59, 130, 246, 0.5)'`, `remove-color --name brand`, `add-tag --name critical --color brand` and `update-tag --name critical --unset-color`. For kinds, use `--style` JSON, `--notation` or `--notation-text`, `--unset-notation` on update, and `--multiple true|false` or `--unset-multiple` for relationship kinds.

## Renaming and removing kinds and tags

```typescript
mutator.renameKind('element', 'vm', 'machine');   // => { changedFiles }
mutator.renameTag('hot', 'warm');                 // names without '#'
mutator.removeKind('relationship', 'calls');
mutator.removeTag('legacy');
```

**Where a kind or tag is named.** A rename rewrites, and a removal looks for, every place where a reference names the kind or tag, in every loaded file:

- the kind token of an element or deployment node declaration (`api = vm 'API'`, `vm api 'API'`);
- the kind of a relationship connector (`-[calls]->`, `-[calls]<->`, `.calls`) of a model, deployment or `extend` relationship, a dynamic step or a relation predicate;
- every tags list (`#hot`): of elements, relationships, deployment nodes, instances and deployment relationships, views, `extend` blocks and kind defaults;
- the expressions `element.kind`, `element.tag`, `where … kind is`, `where … tag is`, relation `where` kind and tag conditions, participant kind and tag conditions (`source.kind is vm`) — negated forms (`!=`, `!==`, `is not`, `not (…)`) included — in include and exclude rules, style rule targets and `rank` targets.

A tag is named by its name token, which spaces, line breaks and comments may part from its `#`: `# /* keep */ hot` names `hot`. A rename changes only the name (`# /* keep */ warm`), and a removal lists the use at its `#`. Tag lists are read by the same rule, see [Replacing and removing tag lists](text-and-metadata.md#replacing-and-removing-tag-lists).

Each place has a type: an element kind, a deployment node kind, a relationship kind or a tag. `where … kind is` and participant kind conditions name element kinds and deployment node kinds at once (LikeC4 matches them by name against both). A rename rewrites the places of the kind's own type and, for an element or deployment node kind, these shared conditions; they never name a relationship kind. A same-spelled name of another type (a tag `x` beside a kind `x`, an element kind `vm` beside a deployment node kind `vm`) is untouched, and so is text inside string and markdown values. A tag keeps its color block; each changed file is written once.

**Element and deployment node kinds with one name.** When the old or the new name is also a kind of the other of these two types, LikeC4 would match a shared condition against both. Neither rewriting it nor keeping it preserves what it selects, so the rename is rejected while such a condition names the old or the new name. `related` lists the conditions (`construct: 'where-condition'`). The field is `name` when the old name is the other type's, else `newName`. A potential kind condition in an import or in text the parser could not recover has the same protection. When it names the new name and that name is the other type's, the rename rejects on `newName` without `related`. Without such a condition the rename is accepted.

**Removal.** Only a kind or tag that no place names is removed. The emptied `specification { }` block stays. A used one is rejected with a `ReferencedRemovalError` on `name` whose `references` list every use, all with `cascadable: false`. The `role` of a use is its place name, `<construct>:<context>`:

| Construct | Contexts |
| --- | --- |
| `declaration` | `element`, `deploymentNode` |
| `connector` | `model-relationship`, `deployment-relationship`, `extend-relationship`, `step`, `predicate` |
| `tags` | `element`, `relationship`, `deploymentNode`, `instance`, `deployment-relationship`, `view`, `extend`, `kind-default` |
| `element.kind`, `element.tag`, `where-kind`, `where-tag`, `relation-where-kind`, `relation-where-tag`, `participant-kind`, `participant-tag` | `predicate`, `style-target`, `rank-target` |

For example, `connector:step` or `where-tag:predicate`. Both connector forms in a recovered dynamic step use `connector:step`, including chain hops in branches or handlers dropped by computation. Renaming `calls` to `request` rewrites `-[calls]->` to `-[request]->` or `.calls` to `.request`. A removal reports each remaining use with its source location. Imports and unrecovered source retain their protection. A use inside a named view carries its `view` id, and one inside `global { }` carries its definition as `global: { type, name }`. The type `KindPlaceRole` is exported.

**Rejected** (`InvalidWriteError`, nothing changed):
- on `type`: not one of the three kind types;
- on `name`:
  - no such kind or tag is declared, or it is declared more than once;
  - for a rename, a construct the library does not resolve names it;
  - the shared-condition case above;
- on `newName`:
  - a name the grammar does not accept for the declaration, or one already declared for the type;
  - the shared-condition case above, at a resolved place or at one the library does not resolve;
  - an edit that would not parse.

A removal of an undeclared kind or tag is a plain `InvalidWriteError`, not a `ReferencedRemovalError`.
