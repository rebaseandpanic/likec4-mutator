# Deployment writes

[Documentation](../README.md)

Deployment writes address nodes and instances by their deployment id, as the reads do. A rejected write throws an `InvalidWriteError` naming the option (see [Rejected writes](write-behavior.md#rejected-writes)) and changes no file.

The examples below run on one workspace. `deployment.c4` declares the environment `prod` with the zone `prod.eu` and the hosts `prod.eu.vm1` (instances `api` and `api2` of `shop.api`, and `db` of `shop.db`) and `prod.eu.vm2` (instance `web` of `shop.web`), relationships between them, and a deployment view whose rules name `prod.eu.vm1` and elements inside it. `ext/eu.c4` and `ext/eu-extra.c4` extend `prod.eu` — the first with the tag `#internal`, the metadata key `owner`, the host `vm3` and the relationship `vm3.web -> vm1.api 'proxies'`, the second with the tag `#edge`. The logical model declares `shop.web`, `shop.api` with its child `shop.api.handler`, and `shop.db`.

## Choosing a deployment block

Pass a [block address](write-behavior.md#placement-and-file-choice) such as `block: { file: 'ops.c4', index: 1 }` to `addDeploymentNode(null, opts)`, a top-level `addDeploymentRelationship(source, target, opts)` or `moveDeploymentNode(id, { parent: null, block })` to write in the second deployment block. Both endpoints resolve in that scope. A separate file must agree. Nested placement, authored extension destinations and instances do not accept block addresses.

A move between blocks in one file transfers the declaration. Lifting a child changes its ID and rewrites affected references. A root already in the selected block returns `{ id, changedFiles: [] }`.

## Adding nodes

For a child node, pass `extend: { file, occurrence? }` with its parent ID. The address selects an existing extension of that parent. The child uses the same deployment ID namespace as children in the parent's other bodies. A root node uses the ordinary file placement.

`addDeploymentNode(parentId, opts)` adds a node under the node `parentId`, or a root node when `parentId` is `null`, and returns its id. Omit `declarationForm` or use `'name-first'` for `name = kind`. Pass `'kind-first'` to write `kind name` with the same id. A plain title is inline and a Markdown title goes in the body. Summary, description, technology, tags, links, style and metadata go into the body. A node has no inline technology.

```typescript
mutator.addDeploymentNode('prod.eu', {
  name: 'vm4',
  kind: 'host',
  title: 'VM 4',
  technology: 'KVM',
  tags: ['primary'],
  style: { color: 'blue' },
});
// 'prod.eu.vm4', written at the end of the body of `eu`:
//   vm4 = host 'VM 4' {
//     #primary
//     technology 'KVM'
//     style {
//       color blue
//     }
//   }

mutator.addDeploymentNode(null, { name: 'stage', kind: 'environment', file: 'deployment.c4' });
// 'stage', written at the end of the first deployment block of deployment.c4:
//   stage = environment
```

- **A child node without `extend`** goes at the end of the parent's declaration body. The library creates the body if needed. Use `extend` to select a different authored body of that parent. `file` is available for root nodes.
- **A root node** goes into a `deployment` block. Without a block address, `file` selects the destination (one of the loaded files; no file is created): the first `deployment` block of that file, else a new block at the end of that file. Without `file`: the first `deployment` block of the first file in LikeC4's document order that has one; else a new block at the end of the first file (in that order) with a `model` block; else of the first file.
- **Rejected**, with nothing changed: a `name` that is not one identifier or is reserved, or whose id is already used by a node or instance of a loaded file — children declared in `extend` blocks included (`name`); a `kind` no specification declares as a deployment node kind (`kind`); an undeclared tag (`tags[i]`); a faulty link (`links`, `links[i].url`, `links[i].label`); an invalid style value (`style.<field>`); a `parentId` that is not declared, is an instance or is declared more than once (`parent`, naming the declarations); `file` on a child node, or a `file` that is not loaded (`file`).
- **References stay as they are.** A new node can change how LikeC4 links a reference that is already written: with `prod { inner { x } y }`, `prod.x` links to `prod.inner.x`, the only `x` below `prod`, until `prod.y.x` exists. The write is rejected on `name` when a reference that resolved before — a deployment relationship endpoint, an `instanceOf` target, an `extend` target, a deployment view rule or a reference of the logical model — would then resolve to another target or not at all.

On creation, both plain empty summary forms write `summary ''`. A node then
suppresses its kind's summary, and an instance suppresses its target element's
summary. The SDK reports the written empty value. LikeC4's deployment display
getters treat that value as absent.

## Updating nodes

`updateDeploymentNode(id, patch)` patches a node with the semantics of `updateElement`, on the node's effective values, and returns `{ changedFiles }`:

- `kind` selects a uniquely declared deployment node kind in the selected project. The declaration, deployment id, descendants and extension targets keep their identity. Explicit values and extension contributions stay in place unless the patch changes them. Inherited values and deployment view filtering use the new kind and its tags. The written view predicates stay the same.
- `title`, `summary`, `description` and `technology` accept `TextInput` or `null`. A new plain title goes inline, and Markdown uses the body. The default update preserves existing body placement. Passing `null` removes the node's own assignments for that field and lets the kind's defaults apply.
- `tags` and `links` replace. `metadata` merges, with `null` deleting a key. `style` merges per field, with `null` clearing all occurrences of that field in the first style block. A non-null `style.icon` updates any existing body icons or goes into the style block. A null icon clears both authored icon layers and preserves their comments. A cleared field can inherit from the kind or project defaults.
- The kind's defaults keep applying, as LikeC4 reads them: `tags: []` clears the node's own tags and those of its `extend` blocks, but the kind's tags stay; `links: []` clears own and `extend` links, and the kind's links apply again. A `title` equal to the node's name reads as the kind's title when the kind has one; an empty `title` (`''`) reads as `''`.
- Patched tags, links and metadata keys are removed from every `extend <node>` block whose path is exactly `id`, in every file, so that the patched value is the effective one. Blocks of other nodes, descendants included, are not touched. An extension's former trailing link comments keep their slots and line endings. New links inherit separators only from the direct declaration. If any required extension edit is in a read-only file, the write fails before changing the declaration or another extension.
- `declarationForm` selects `'name-first'` or `'kind-first'`. Omitting it preserves the authored spelling, including during a kind change. Use the ordinary deployment id to update a node declared in an `extend` block.

```typescript
mutator.updateDeploymentNode('prod.eu', { title: 'Europe', tags: ['primary'], metadata: { owner: null } });
// { changedFiles: ['deployment.c4', 'ext/eu-extra.c4', 'ext/eu.c4'] }
// the tags of both extend blocks of prod.eu and the owner key of ext/eu.c4 are removed

mutator.updateDeploymentNode('prod.eu.vm1', { kind: 'container', declarationForm: 'kind-first', title: null });
```

A node update rejects a missing or duplicate declaration, an instance id, or a
read-only declaration on `id`. Invalid tags and style values identify their
own fields, and a faulty link is rejected on `links`, `links[i].url` or
`links[i].label` before anything changes. Tags, links and metadata edits also require enough syntax to locate
extension contributions in every loaded file. Spelling changes and text unsets
check syntax in changed files and require provable surviving bindings. A kind
request checks that the full path of an enclosing `extend` resolves uniquely,
even when the requested kind is already written. An unproved source reports
`id`. An invalid or ambiguous requested kind or an unproved affected binding
reports `kind`. Ordinary property failures keep their own field, such as
`file` for a required edit in a read-only extension. All requested changes
publish together.

## Renaming nodes

`renameDeploymentNode(id, newName)` renames the node in its authored body and returns `{ id, changedFiles }`. The new name must be one identifier. Descendants, including children contributed through extensions, take the new path. Strict extension receivers and other affected references keep their physical targets. A same-name request returns the current ID and an empty file list after validating the source.

```typescript
mutator.renameDeploymentNode('prod.eu', 'central');
// { id: 'prod.central', changedFiles: ['deployment.c4', 'ext/eu.c4'] }
```

Read-only and unproved source declarations report `id`. Name errors, collisions and edits that cannot preserve the affected bindings report `newName` and leave every file untouched.

## Moving nodes

`moveDeploymentNode(id, target)` carries the declaration and its attached comments and returns `{ id, changedFiles }`. Use `{ parent: 'prod' }` for the direct body, `{ parent: 'prod', extend: { file: 'ext/prod.c4', occurrence: 2 } }` for an authored extension, or `{ parent: null, file: 'deployment.c4' }` for the first root deployment block there. Omit `file` for a root move within the source file. A move to the same physical body returns an empty file list. Distinct bodies can share the same deployment ID.

The destination must preserve authored references and the effective presence of the original nodes and instances. Two affected relationship ends must be distinct and neither may be an ancestor of the other. Cross-file moves reject carried relative links and icons. File or extension placement errors identify the corresponding destination field.

## Removing nodes

`removeDeploymentNode(id, { cascade? })` removes a node with its whole subtree — child nodes, instances and the relationships declared in them — and returns `{ removedRelationships }` (with `cascade: true` also `cascaded`). Removed with it, in every file:

- every `extend <node>` block of the node or of a node of its subtree, with what is declared in it;
- every deployment relationship whose source or target is in the subtree — a node or instance of it, or an element stepped into through an instance of it.

`removedRelationships` lists each removed relationship as `listDeploymentRelationships()` reported it before the call: `{ source, target, title? }`, endpoints as `{ id, element? }`.

```typescript
mutator.removeDeploymentNode('prod.eu.vm3'); // declared in the extend block of ext/eu.c4
// { removedRelationships: [{ source: { id: 'prod.eu.vm3.web' }, target: { id: 'prod.eu.vm1.api' }, title: 'proxies' }] }

mutator.removeDeploymentNode('prod.eu.vm1');
// rejected on id (ReferencedRemovalError): the deployment view refers to prod.eu.vm1 and to elements inside it
mutator.removeDeploymentNode('prod.eu.vm1', { cascade: true });
// removes those view items too, unless one is the view's last include
```

Rejected, with nothing changed (field `id`):

- an `id` no node has, that is an instance or that is declared more than once;
- without `cascade`, a rule of a deployment view (`include`, `exclude`, a relationship predicate, `style`) refers to the node or anything in its subtree — a `ReferencedRemovalError` lists the references; with `cascade` the item or target is removed (an emptied rule too), unless that removes a deployment view's last `include`;
- in both modes, an id of the subtree written in text the parser could not recover (a whole identifier or any dotted segment);
- the removal would change what a surviving reference links to. A name can become unique: with `vm n` at the root and `prod { a { n } b { n } c { -> n } }`, `-> n` links to the root `n` while `n` is ambiguous below `prod`; removing `prod.b` would make it link to `prod.a.n`.

## Adding instances

Pass `extend: { file, occurrence? }` to place an instance inside an existing extension of its node. `instanceOf` resolves from that file. A canonical imported element must be visible there. An unnamed instance takes its name from the last segment of the reference the library writes.

`addDeploymentInstance(nodeId, opts)` deploys the element `opts.element` in the node `nodeId` and returns the instance's id. Without `extend`, the instance goes at the end of the node's declaration body, which the library creates if needed. The library writes `name = instanceOf element` or the unnamed form `instanceOf element`. A plain title goes inline. A Markdown title, summary, description, technology, tags, links, style and metadata go into the body. An instance has no inline technology. `file` belongs inside the extension address when selecting an authored block.

```typescript
mutator.addDeploymentInstance('prod.eu.vm2', { element: 'shop.db' });
// 'prod.eu.vm2.db', written at the end of the body of `vm2`:
//   instanceOf shop.db

mutator.addDeploymentInstance('prod.eu.vm1', { element: 'shop.api', name: 'api3', title: 'API 3', tags: ['replica'] });
// 'prod.eu.vm1.api3':
//   api3 = instanceOf shop.api 'API 3' {
//     #replica
//   }
```

- **`element`** accepts a visible written reference or an imported identity such as `@catalogue.platform.api`. The reference resolves in the model scope of the file that receives the instance. That is the node's declaration file by default and the selected extension file when `extend` is supplied. LikeC4 resolves the first segment through document scope and visible project roots and imports. Each further segment resolves among the unique descendants of the previous one.
- **Without `name`** the instance is unnamed, and LikeC4 names it after the last segment of the reference written after `instanceOf`. For example, `shop.db` and a visible `@catalogue.shop.db` both produce `db`. That id must be free. When a node or instance already has it, give a `name`.
- **Rejected**, with nothing changed: a malformed or reserved `name`, or an id already used by a loaded node or instance, including children declared in `extend` blocks (`name`); a malformed `element` reference or identity, or one whose intended declaration has no visible spelling in the destination file (`element`); an undeclared tag (`tags[i]`); a faulty link (`links`, `links[i].url`, `links[i].label`); an invalid style value (`style.<field>`); an absent, duplicate or instance-valued `nodeId` (`node`); a top-level `file` option (`file`).
- **References stay as they are**, as for [nodes](#adding-nodes): the write is rejected on `name` when a reference that resolved before would then resolve to another target or not at all. With `n1 { instanceOf app.db }` and a top-level `n2.web -> db`, `db` links to the only instance named `db`; an unnamed `instanceOf app.db` in another node would make it ambiguous, while `db2 = instanceOf app.db` is accepted. A rule of a deployment view that names an instance by its name alone is protected the same way.

## Updating instances

`updateDeploymentInstance(id, patch)` patches an instance and returns `{ changedFiles }`. An `element` patch changes `instanceOf` using the same reference forms as creation. It keeps the deployment id, adding the old implicit name explicitly when needed. It rejects the patch on `element` if a surviving reference through the instance would lose or change its logical target.

```typescript
mutator.updateDeploymentInstance('prod.eu.vm1.api', { element: 'shop.web', summary: null });
```

The standalone `update-deployment-instance` command and the batch operation use
the existing deployment id and can unset its own text. The SDK exposes target
changes through the `element` patch. [Text removal and placement](text-and-metadata.md#declaration-text-removal-and-placement)

- `title`, `summary`, `description` and `technology` accept `TextInput` or `null`. A new plain title goes inline, and Markdown uses the body. Pass `null` to remove the instance's own assignments and let its target supply the inherited value. When the SDK call also retargets, inheritance follows the new target.
- `tags` replace the instance's own tags. LikeC4 always appends the element's tags, so they stay in the read value: an element tagged `#public` reads `['replica', 'public']` after `tags: ['replica']`, and `['public']` after `tags: []`.
- `links` replace the instance's own links; `links: []` removes them, and the element's links apply again.
- `style` merges per field into the instance's own style. `null` clears all written copies in the first style block, so the logical element's value can apply. `style.icon: null` also clears all of the instance's body icons and keeps their comments. A non-null icon still uses the body when a body icon exists.
- `metadata` is patched on the effective map — the one the read reports. LikeC4 reads the instance's own map when it has one and the element's whole map otherwise, so when the instance has no own map the element's keys are first copied into it, then the patch is applied. Each copy keeps the written form of the source attribute whose value it copies (from the element or one of its `extend` blocks, in any file): its `:` and `;`, its trailing and inner comments, and the comments of the copied array items; an array's own comment comes only when every item of that array is copied. A patched or deleted key, a value deduplicated away and a comment after a source block's closing brace contribute nothing. The copies use the instance's indentation and the instance file's line ending, in the inherited order. Own attributes without an effective value (`k: ''; // local`) pair with the copies of their key in source order: the pair moves to the key's place with its own separators and comments and the copied value; unpaired copies follow it, unpaired own attributes are removed with their comments kept. A patched key's value replaces the value of its first own attribute the same way (`a: '' // local` patched to `'p'` gives `a: 'p' // local`; an array keeps the comments of its matched positions); its other own attributes, and every one of a deleted key, are removed with their comments kept. Text after a `//` comment starts on a new line. The copied values, their order and types, and the rejection below stay as in 0.26.0. A typed metadata input upserts a key and `null` removes it. See [Boolean metadata and migrating reads](text-and-metadata.md#boolean-metadata-and-migrating-reads) for the inherited copy behavior. An own `metadata { ... }` block left without attributes is removed unless it holds a comment or a later metadata block of the body remains ([block rule](text-and-metadata.md#replacing-and-removing-metadata-attributes)).

```typescript
// element shop.api: metadata { owner 'team-a'  tier 'gold' }; instance prod.eu.vm1.api has no own metadata
mutator.updateDeploymentInstance('prod.eu.vm1.api', { metadata: { tier: 'platinum' } });
// written into the instance: metadata { owner 'team-a'  tier 'platinum' }
// effective: { owner: 'team-a', tier: 'platinum' }
```

LikeC4 cannot express an empty own map: an empty `metadata { }`, or values that are empty after trimming, count as absent and the element's map applies again. So a metadata patch is accepted only when every patched key reads as requested afterwards — an upserted key with its value, a `null` key absent — and is otherwise rejected on `metadata.<key>`. Keys of the element the patch does not name can come back:

```typescript
// element app.db: metadata { region 'eu' }; instance prod.db: metadata { tier 'gold' }
mutator.updateDeploymentInstance('prod.db', { metadata: { tier: null } });
// accepted: the own block is removed, effective { region: 'eu' }

// element app.db: metadata { region 'eu' }; instance prod.other has no own metadata
mutator.updateDeploymentInstance('prod.other', { metadata: { region: null } });
// rejected on metadata.region: without an own map LikeC4 reads the element's, where region is 'eu'
```

Rejected, with nothing changed: an `id` no instance has, that is a node or that is declared more than once (`id`, naming the declarations); an undeclared tag or an invalid style value; a faulty link (`links`, `links[i].url`, `links[i].label`); a metadata key that would not read as requested (`metadata.<key>`); a `tags`, `links` or `metadata` update while any loaded file has syntax errors (field `tags`, `links` or `metadata`: the element values the instance inherits could hide in that file); the other fields can still be updated then.

## Renaming instances

`renameDeploymentInstance('prod.api', 'gateway')` returns the new ID and changed files. The instance remains in its authored body and deploys its original logical element. A changed name on an implicit `instanceOf` declaration adds an explicit name. A same-name request validates the source and leaves its spelling and bytes intact.

## Moving instances

`moveDeploymentInstance('prod.api', { parent: 'staging' })` moves the declaration under a node. Supply `extend` with `file` and an `occurrence` when needed to select an authored extension. The move keeps the local instance name and logical provider and can use another import occurrence of that provider. It keeps an unnamed instance implicit when the new target spelling yields the same name. The result contains the new ID and changed files.

## Removing instances

`removeDeploymentInstance(id, { cascade? })` removes an instance with the relationships declared in its body, and every deployment relationship in any file whose source or target is the instance or an element stepped into through it (`prod.eu.vm1.api.handler`). The element it deploys is not touched. It returns `{ removedRelationships }`, listed as for [removing nodes](#removing-nodes), and with `cascade: true` also `cascaded`, the references the cascade removed.

```typescript
mutator.removeDeploymentInstance('prod.eu.vm1.db');
// { removedRelationships: [
//   { source: { id: 'prod.eu.vm1.api' }, target: { id: 'prod.eu.vm1.db' }, title: 'queries' },
//   { source: { id: 'prod.eu.vm1.api2' }, target: { id: 'prod.eu.vm1.db' }, title: 'replicates' },
// ] }
```

Rejected, with nothing changed (field `id`):

- an `id` no instance has, that is a node or that is declared more than once — two unnamed instances of one element in one node share an id, and the error names both;
- without `cascade`, a rule of a deployment view refers to the instance or to an element through it (`style prod.eu.vm1.api.handler`) — a `ReferencedRemovalError` lists the references; with `cascade` the item or target is removed (an emptied rule too), unless that removes a deployment view's last `include`;
- in both modes, the instance's id written in text the parser could not recover (a whole identifier or any dotted segment);
- the removal would change what a surviving reference links to. With `outer { n = instanceOf app.db  prod { a { n = ... }  b { n = ... }  c { -> n } } }`, `-> n` links to `outer.n` while `n` is ambiguous below `prod`; removing `outer.prod.b.n` would make it link to `outer.prod.a.n`. A removal that only makes an ambiguous reference resolve — one that did not resolve before — is accepted.

## Adding deployment relationships

Pass `extend: { node, file, occurrence? }` to write the relationship inside that node's extension. Both endpoint references are explicit and resolve in the selected body, which can see local declarations. An endpoint can step into a logical descendant of an instance. The write verifies the full physical paths, including the instance and descendant, and rejects equal or ancestor-related deployment IDs on `target`.

```typescript
mutator.addDeploymentRelationship(
  { id: 'api' },
  { id: 'db', element: 'app.db.replica' },
  { extend: { node: 'prod.eu', file: 'ext/eu.c4', occurrence: 2 } },
);
```

`addDeploymentRelationship(source, target, opts?)` uses root placement when both `placement` and `extend` are omitted. Explicit `placement: 'top'` allows `file` and `block` and rejects `extend`. Root placement uses the same file and block rules as a root node, including creating a block in the chosen file. Omit `placement` and `file` to select an extension. [Adding nodes](#adding-nodes)

With `placement: 'nested'`, pass the canonical deployment `id` of a unique editable node or instance as `source`. Omit `source.element`, `file` and `extend`. The relationship starts implicitly at the selected declaration. A declaration without a body gets one, including a declaration authored inside an extension. Target references resolve in the declaration body. The write checks both physical bindings and requires the resulting relationship to appear in the deployment reader.

```typescript
mutator.addDeploymentRelationship({ id: 'prod.eu.api' }, { id: 'db' }, {
  placement: 'nested', kind: 'calls', kindForm: 'dot',
});
```

Choose `kindForm: 'dot'` to write `.kind` at any placement. The dot connector requires a declared `kind` and a directed relationship. The default connector is `->` or `<->`, with `-[kind]->` or `-[kind]<->` for a kind. A plain title goes inline. A Markdown title, description, technology, tags, links, metadata and style go into the body. LikeC4 ignores a description or technology written on the relationship line.

Each endpoint is `{ id, element? }`, the form `listDeploymentRelationships` reports:

- **`id`** is written as given and must resolve, from the place it is written and the way LikeC4 links deployment references, to a node or an instance: the full id (`prod.eu.vm1`) or a shorter reference LikeC4 links there (`vm1` where that name is unique). A logical element (`shop.api`) is not an endpoint.
- **`element`** steps into the element the instance deploys. It is the FQN of an element below that element (as reads report it), and it is written as the path from the instance's element: with `api = instanceOf shop.api`, `{ id: 'prod.eu.vm1.api', element: 'shop.api.handler' }` is written `prod.eu.vm1.api.handler`.

For a descendant of an imported instance target, pass the canonical FQN in `element` and the deployment id in `id`. Direct references to logical elements fail on `source.id` or `target.id`.

Such a write succeeds and links, and the deployment reads keep reporting that end by its canonical FQN with the project. LikeC4 1.60.0, however, cannot compute the project's model while it keeps the relationship in the model (both deployment ends are in the model). This affects validation with layout ([Semantic validation](library.md#semantic-validation)), the generated-view reads, and writes that pass the earlier refusals and select a view by a non-empty id without an authored declaration in the selected project, which are refused with `generated-views-unavailable` while the selected project's sources the write sees (earlier steps of the same batch included) hold such a relationship ([Writes by a generated id](views.md#writes-by-a-generated-id)). A relationship LikeC4 drops because an end lies in a node of an undeclared kind has no such effect until the kind is declared. The ordinary behaviour returns when the last affected end of the last such relationship is gone (each affected end replaced, or the relationship removed) and no other unavailability cause remains. An end that stops at the instance itself or reaches a descendant of a local element is not affected. This is reproduced on the pinned LikeC4 1.60.0; in 1.61.1 only the same reference-parsing branch is confirmed, without running the computation.

```typescript
mutator.addDeploymentRelationship({ id: 'prod.eu.vm2.web' }, { id: 'prod.eu.vm1.db' }, {
  kind: 'calls',
  title: 'reads',
  technology: 'SQL',
  tags: ['internal'],
});
// at the end of the first deployment block:
//   prod.eu.vm2.web -[calls]-> prod.eu.vm1.db 'reads' {
//     #internal
//     technology 'SQL'
//   }

mutator.addDeploymentRelationship({ id: 'vm2' }, { id: 'prod.eu.vm1.api', element: 'shop.api.handler' }, { bidirectional: true });
//   vm2 <-> prod.eu.vm1.api.handler
```

Rejected, with nothing changed:

- an `id` that is not a reference, does not resolve to one node or instance from the insertion point (an unknown or ambiguous name, a logical element, a name visible only in another file's `deployment` blocks), or itself steps into an element — `source.id` / `target.id`;
- an `element` that is not an FQN, is given for a node, is not below the instance's element, or is not reached by the written path — `source.element` / `target.element`;
- endpoints that are the same node or instance, or a node and something below it (LikeC4: `Invalid parent-child relationship`; only the `id` parts count, so two elements of one instance are rejected too) — `target`;
- a faulty link — `links`, `links[i].url`, `links[i].label`;
- an undeclared `kind`, an undeclared tag, an invalid style value, metadata LikeC4 cannot hold, a `file` that is not loaded — `kind`, `tags[i]`, `style.<field>`, `metadata.<key>`, `file`.

## Updating deployment relationships

Both update and remove accept `address: { file, occurrence }`. Pass it with the original selector. The one-based occurrence counts only matching relationships in that file, in source order. An ambiguous selector reports ordered candidates with their endpoint data, address and editability. A read-only candidate counts toward ambiguity and cannot be written. Re-read addresses after changing the matching set.

`updateDeploymentRelationship(selector, patch)` changes one deployment relationship and returns `{ changedFiles }`. The selector is `{ source, target, kind?, title? }`: the endpoints exactly as `listDeploymentRelationships` reports them (`{ id, element? }`, the element part being the FQN), narrowed when needed by the reported kind and title (the own title, else the kind's). A bidirectional relationship matches its endpoints in either order.

```typescript
mutator.updateDeploymentRelationship(
  { source: { id: 'prod.eu.vm1' }, target: { id: 'prod.eu.vm2' }, title: 'mirrors' }, // matches `prod.eu.vm2 -[syncs]<-> prod.eu.vm1`
  { title: 'Mirrors', technology: 'rsync', tags: ['public'] },
);
// prod.eu.vm2 -[syncs]<-> prod.eu.vm1 'Mirrors' #public {
//   technology 'rsync'
// }
```

- **`title`** replaces the effective title. To replace an inline title with Markdown, the writer moves the title into the body and removes the positional suffix, including any inline description and technology that LikeC4 ignores. The effective description and technology still come from the body or kind defaults. A plain edit to a body title keeps its placement.
- **`description`, `technology`** replace the body values. Edits that leave the inline title in place preserve any ignored inline description and technology.
- **`null`** on `title`, `description` or `technology` removes every authored assignment of that field. When the removed field occupies a positional slot, any trailing ignored slots are removed with it. Earlier positions and unrelated body properties remain in place. Cleared fields fall back to the kind. Omitting a field keeps it as written, and an explicit empty string remains an assignment.
- **`tags`** replace the tags where LikeC4 reads them: on the relationship line when the line has tags, otherwise in the body. **`links`** replace the links; `[]` clears either. The kind's tags and links keep applying as LikeC4 reads them.
- **`metadata`** merges, with `null` deleting a key. **`style`** merges per field. `null` clears a field from the first authored block and lets kind and arrow defaults apply.
- **`identity`** optionally changes `source`, `target`, `kind`, `kindForm` or `bidirectional` in the selected declaration. The selector still addresses the original relationship. The patch follows the authored source and target roles even if a bidirectional selector lists them in reverse.

Supply changed endpoints as `{ id, element? }` references valid in the declaration's original scope. An unchanged implicit source stays implicit. A changed source becomes explicit in the same body. Set `kind: null` to clear the kind. Choose `kindForm: 'dot'` for a directed relationship with a declared kind. Omitted `kindForm` keeps the authored spelling when compatible, and a dot connector that becomes bidirectional uses brackets. Property edits such as `title: null` can accompany `identity` and use the final kind's defaults.

In an `apply` update, use `title` for the patch and `matchTitle` for the selector. The standalone command accepts Markdown through `--title-text`.

```bash
likec4-mutator update-deployment-relationship --dir ./c4 \
  --source '{"id":"prod.eu.vm1"}' --target '{"id":"prod.eu.vm2"}' \
  --match-title mirrors --title-text '{"md":"**Mirrors**\nVia rsync"}'
```

Rejected, with nothing changed:

- no relationship matches, or several do without an address — `source`. An unavailable or read-only addressed file fails on `address.file`. A missing or unavailable ordinal fails on `address.occurrence`;
- a malformed endpoint — `source.id`, `source.element`, `target.id`, `target.element`;
- an unprovable new or preserved deployment path or logical descendant — `identity.source.id`, `identity.source.element`, `identity.target.id` or `identity.target.element`;
- a completed pair with equal or ancestor-related deployment IDs — `identity.target`;
- an undeclared final kind or an incompatible requested connector — `identity.kind` or `identity.kindForm`;
- an undeclared tag, an invalid style value, metadata LikeC4 cannot hold — `tags[i]`, `style.<field>`, `metadata.<key>`;
- a faulty link — `links`, `links[i].url`, `links[i].label`;
- a `tags`, `links` or `metadata` update while a loaded file has syntax errors (`validate()` is not empty) — that field. A title, description, technology or style update is still accepted.

## Removing deployment relationships

`removeDeploymentRelationship(selector)` removes the one relationship the selector picks — the same selector as for [updating](#updating-deployment-relationships) — wherever it is declared: at the top level of a `deployment` block, in a node or instance body, or in an `extend` block. Nothing else changes. It returns `{ removedRelationships }` with that relationship, as for [removing nodes](#removing-nodes).

```typescript
mutator.removeDeploymentRelationship({ source: { id: 'prod.eu.vm1.api' }, target: { id: 'prod.eu.vm1.db' } });
// { removedRelationships: [{ source: { id: 'prod.eu.vm1.api' }, target: { id: 'prod.eu.vm1.db' }, title: 'queries' }] }
```

Without `address`, a selector with no match or several matches fails on `source`. An ambiguity lists the candidate addresses. With `address`, an unavailable, ambiguous or read-only file fails on `address.file`. A missing or invalid occurrence, or an occurrence beyond the matches in that file, fails on `address.occurrence`. A malformed endpoint fails on the corresponding `source.id`, `source.element`, `target.id` or `target.element`. A rejection leaves the files unchanged.

## Extend blocks of nodes

`updateDeploymentExtend({ node, file, occurrence? }, patch)` updates one existing authored block. Use the address from the node's `extendedBy` with its ID. The extension file must be editable. Its unique node declaration can be read-only. `tags: []` and `links: []` clear that block's decorations, and a `null` metadata value removes its key from every metadata body in the same block. The block, its contents and all other contributions stay in place. The result is `{ changedFiles }`.

```typescript
mutator.updateDeploymentExtend(
  { node: 'prod.eu', file: 'ext/eu.c4', occurrence: 2 },
  { tags: [], links: [], metadata: { region: null } },
);
```

`addDeploymentExtend(nodeId, { file?, block?, tags?, links?, metadata? })` adds a new `extend <node>` occurrence with tags, links and metadata. Give a loaded file or an address such as `block: { file: 'ops.c4', index: 1 }`. The files must agree if both are given. The address selects an existing deployment block. With only a file, the first deployment block receives the extension and one is created if necessary. Existing extensions stay separate. The target is the node's strict ID. The node's reads list the new contribution in `extendedBy`.

```typescript
mutator.addDeploymentExtend('prod.eu', { file: 'ops.c4', tags: ['public'], metadata: { region: 'west' } });
// in ops.c4:
//   deployment {
//     extend prod.eu {
//       #public
//       metadata {
//         region 'west'
//       }
//     }
//   }
```

Rejected, with nothing changed: a node that is not declared, is declared more than once or is an instance (LikeC4: `ExtendDeployment allows only DeploymentNode`) — `node`; a faulty link — `links`, `links[i].url`, `links[i].label` (checked before the contributions are counted, so `links: null` alone is rejected on `links`); nothing to contribute (no tag, link or metadata key) — `tags`; an undeclared tag or metadata LikeC4 cannot hold — `tags[i]`, `metadata.<key>`; a missing or unloaded `file` — `file`.

`removeDeploymentExtend({ node, file, occurrence? })` removes one block, selected by the node id written after `extend` and its file; when the file holds several blocks of the node, `occurrence` picks one, counted from 1 in source order. What is declared in the block goes with it, following the rules of [removing nodes](#removing-nodes): the nodes and instances declared there with their subtrees and the `extend` blocks of those subtrees, the relationships declared there, and every relationship whose endpoint resolves into what was declared there. It returns `{ removedRelationships }`.

```typescript
mutator.removeDeploymentExtend({ node: 'prod.eu', file: 'ext/eu.c4' });
// removes `extend prod.eu { ... host vm3 { ... } vm3.web -> vm1.api 'proxies' }`
// { removedRelationships: [{ source: { id: 'prod.eu.vm3.web' }, target: { id: 'prod.eu.vm1.api' }, title: 'proxies' }] }
```

Rejected, with nothing changed: a malformed node or a file without such a block — `node`; an unloaded file — `file`; several blocks without `occurrence`, or an `occurrence` that is not a whole number from 1 or exceeds the blocks — `occurrence` (the error lists the blocks); a deployment view rule that refers to something declared in the block, or a removal that would change what a surviving reference links to — `node`.
