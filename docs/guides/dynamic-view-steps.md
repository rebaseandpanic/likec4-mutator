# Dynamic view steps

[Documentation](../README.md)

## Reading steps

`steps` lists the step statements of a dynamic view in source order, each with `path`, `text` and `sourceRange`:

- `step` — a single step;
- `chain` — `a -> b -> c`, with ordered `segments` and a zero-based `segment` number on each. Segment 0 has the exact source text `a -> b`. Each later segment starts at the end of the previous one and includes the intervening whitespace, so segment 1 has ` -> c`;
- `parallel` — a `par` / `parallel` block (`keyword` as written) with its `statements`, addressed `[i, j]`; `inModel` is `false` when the block contributes no step to LikeC4 (`par { }`, or a block holding only blocks LikeC4 discards, such as `par { opt { } }`), which LikeC4 drops;
- `opaque` — a recovered flow block with its legacy `keyword`, `path`, `text`, `sourceRange` and `inModel`. Its `flow` data exposes the written tree for `opt`, `loop`, `break`, `alt` and `try`, including recovered loose branches.

Each flow reports its written keyword, optional decoded `title`, address, exact source and effective `inModel`. Ordinary blocks have `statements`. An alternative or a try has ordered `parts`, each with its own keyword, title, address, presence and statements. Where both boundaries were recovered, a part's `sourceRange` and `text` run from its keyword to its own closing brace. An empty written title is returned as `""`. An omitted title is absent.

Each index follows source order and counts written statements or parts, including those LikeC4 drops. For a try at `[2]` with no catch, its finally is at `[2, 1]` and the first statement in finally is at `[2, 1, 0]`. A chain keeps one statement address and identifies each hop by its `segment` number. Steps and chain segments exposed through an opaque block's `flow` report `inModel` with the effect of every ancestor. For example, the steps of a populated finally under an empty primary have `inModel: false`.

Rules and comments consume no step positions. For an `alt` at `[0]`, `[0, 1]` addresses its second written branch and `[0, 1, 0]` its first statement. If that statement is a chain, `{ path: [0, 1, 0], segment: 1 }` selects its second hop for a patch. Read paths can be changed by the caller without affecting later reads.

Each step (or chain segment) reports `source` and `target` in the direction LikeC4 uses. For example, `a <- b` has source `b` and target `a`. Both endpoints include the written text and document-scoped target. The result includes `direction`, the written `arrow`, the relationship `kind` with its connector form, any inline `title` and `body` properties. A returning chain segment can have `direction: 'backward'` with a forward written connector. Root and legacy parallel leaves retain the existing shape, with `sequence` for computed steps and no `inModel` field. Steps and chain segments newly exposed through an opaque flow have no legacy sequence position. `list-views --json` and `get-view --json` expose the same tree as the library.

A written parallel block directly inside another parallel block remains readable even when LikeC4 reports a placement diagnostic. The inner block can still contribute to the computed view, and its computed steps keep their legacy `sequence` values.

In a selected project, endpoints resolve through the imports visible in the dynamic view's file. This applies to every hop of a chain and to steps inside nested flows. An imported endpoint keeps its written reference text and reports `@<projectId>.<localFqn>` as its resolved target.

In a step or a nested flow write, `source` and `target` accept those canonical identities. The library writes a spelling that resolves to the identity in the view's file. An identity without a visible spelling fails on its endpoint field.

## Creating flows and editing titles

`addViewFlow(id, path, flow)` inserts a contributing flow at a written statement boundary. The required `path` is relative to the named dynamic view. `[i]` inserts before root statement `i`, and a final index equal to the length of a body appends in that body. A bodyless view gets a body.

| `flow.keyword` | Fields besides `keyword` |
| --- | --- |
| `opt`, `loop`, `break`, `par`, `parallel` | `title?`, `statements` |
| `alt` | `title?`, `parts`. Each branch has `keyword` (`if`, `when` or `else`), `title?` and `statements`. Branch keywords can repeat in written order. |
| `try` | `title?`, primary `statements`, `catch?`, `finally?`. Each handler object takes `title?` and `statements`. The parent field supplies its keyword. |

A child in `statements` is a [step](#writing-steps), a [chain](#writing-chains) or another flow with `keyword`. `kind` on a step names a relationship kind. The schema checks unknown and incompatible fields at every depth. Each new flow and part must contribute to the computed view. A `try` needs a contributing primary body. It accepts at most one catch and one finally, in that order. A secondary flow between two parallel blocks allows legal nesting such as `par → opt → parallel`. A write that creates new direct parallel nesting is rejected.

`addViewFlowPart(id, path, part)` accepts `{ keyword, title?, statements }`. An `if`, `when` or `else` uses the index of a branch boundary in an alternative. A `catch` or `finally` uses the address of the try. A catch is inserted before an existing finally. An existing handler of the same keyword rejects the edit.

```typescript
mutator.addViewFlow('checkout', [0], {
  keyword: 'alt',
  parts: [{ keyword: 'when', title: 'Accepted', statements: [{ source: 'web', target: 'api' }] }],
});
mutator.addViewFlowPart('checkout', [0, 1], {
  keyword: 'else',
  statements: [{ source: 'api', target: 'web' }],
});
mutator.updateViewFlowPart('checkout', { path: [0, 1] }, { title: 'Declined' });
```

`updateViewFlow(id, address, patch)` selects a flow statement. `updateViewFlowPart(id, address, patch)` selects a branch or try part. A try statement's `title` belongs to its primary part. Pass `{ path, text? }` with the exact written text for a guarded change. A mismatched guard rejects on `text` in the library. The add and update operations return `{ changedFiles }`. An update with no change returns an empty array.

Flow and part titles are plain strings. They round-trip through the DSL with quotes, backslashes and representable line breaks. Omit `patch.title` to preserve the source, pass `null` to clear it, or pass `""` to write an empty title. The written tree retains an empty title and LikeC4's computed model omits it. An unpaired Unicode surrogate such as JSON `"\ud800"`, or another title that cannot round-trip, rejects on `flow.title`, `part.title` or `patch.title`.

## Moving branches and handlers

`moveViewFlowPart(id, from, to)` moves a branch, `catch` or `finally` within a named dynamic view. Pass the pre-edit part address `{ path, text? }` as `from`; the optional guard is the part's exact keyword-to-brace text from `getView`.

- For a branch, `to` is an alternative's path followed by a zero-based branch boundary, from zero through the number of branches. Either boundary immediately adjacent to the part in its own alternative gives `{ changedFiles: [] }`.
- For a handler, `to` is the path of another `try` that has no handler of that keyword. A moved catch goes before an existing finally. A moved finally goes last.
- The part carries the comment lines immediately above it without an intervening blank line and any trailing line comment. A part that shares a line with a neighbour gets its own line at the destination. The bytes inside multiline text stay unchanged.
- A move must keep the contribution of the moved steps and hops and must pass the authored checks on any newly activated content. A source container with written content must keep contributing. The operation removes containers it empties, and adds `implicitFlowRemovals` to `{ changedFiles }` when cleanup occurs. Each report has `kind`, `view` and the original `path`.

A source must be a written branch or a handler with a recovered range. A move inside the source itself, into a container removed by cleanup, or into a destination of the wrong kind is rejected. The [error fields](#error-fields) include the SDK, batch and CLI names.

## Writing chains

`addViewChain(id, { segments }, { path? })` inserts one chain statement in a named dynamic view. Give at least two segments. Every segment has a `target`, and the first also has a `source`. Each later segment starts at the previous target. Optional fields are those of a [step](#writing-steps), including `kind`, `kindForm`, text and style. Leave `direction` out. The connectors are written forward and LikeC4 computes which hops return.

`path` is a zero-based statement boundary within the root, a flow or a part body. Omit it to append after the last top-level statement, before a trailing `autoLayout`. A bodyless view gets a body. A chain must contribute on its own, and any existing content that the insertion activates must pass the authored checks.

In `addViewFlow`, `addViewFlowPart` and `addView({ steps })`, an authored statement can be a step, a chain or a flow, at any depth permitted by the grammar. An object with `keyword` is a flow. Otherwise `segments` selects a chain. Other objects are checked as steps. Mixing incompatible keys is rejected at the field of the unsupported key. The surrounding flow's contribution and placement checks still apply.

### Inserting a hop

`addViewChainSegment(id, { path, text? }, at, segment)` addresses a chain, optionally guarded by its exact statement text. The boundary `at` is an integer from zero through the number of hops. At zero, give `source` and `target`; the new hop replaces the old first source. At later boundaries, give `target` and the new hop starts at the previous target. If a hop follows, its source becomes the new target and its written connector, target and body stay in place.

### Removing a hop

`removeViewChainSegment(id, { path, segment, text? })` selects a zero-based hop. The optional guard is the exact hop text from `getView`. Removing hop zero keeps its target token as the new source. Removing a middle hop reconnects the surrounding hops through the previous target. Removing the tail shortens the statement. A chain reduced to one hop becomes a forward single step, keeping that hop's authored fields.

Both writes require a chain that LikeC4 would keep on its own. They also require the direction and contribution of each surviving hop to stay the same. For example, inserting a hop to `x` at boundary 1 of `a -> b -> c -> b -> a` would make `c -> b` forward, so it is rejected. Removing the first hop of `a -> b -> a` would turn the remaining returning hop into a forward step, so it is also rejected. A returning hop may reverse a different earlier pair if its direction and contribution stay the same.

The three writes return `{ changedFiles }`. A rejected edit leaves the loaded files unchanged. The table below lists the field names in the SDK, batch and CLI.

## Writing steps

The step writes — `addViewStep`, `updateViewStep`, `moveViewStep`, `removeViewStep` and `addViewParallel` — take the id of a dynamic view: an element or deployment view is rejected on `id`, as an id that names no view is (`apply`: `mutations[i].id`), with nothing changed.

`addViewStep(id, step, opts?)` adds a step to the named dynamic view `id` and returns `{ changedFiles }`. A step is given by `source` and `target` as LikeC4 means them — the element the interaction goes from and the one it goes to — written as references; `direction: 'backward'` is written `target <- source`, so a step read with `getView` and written back keeps its meaning. Optional: `kind` (a declared relationship kind) with `kindForm` `'bracket'` (`-[kind]->`, default) or `'dot'` (`.kind`); `title` (`TextInput`, plain after the target or Markdown in the body); `description`, `technology`, `notes` and `notation` (`TextInput` in the body); `navigateTo` (a dynamic view), `color`, `line`, `head` and `tail` (in the body).

```typescript
mutator.addViewStep('checkout', { source: 'web', target: 'api', kind: 'https', title: 'Places the order' });
// web -[https]-> api 'Places the order'
mutator.addViewStep('checkout', { source: 'web', target: 'api', direction: 'backward', title: 'Confirms' }, { path: [2, 0] });
// api <- web 'Confirms', first in the par block at [2]
```

- **Where.** `opts.path` is the boundary the step is written at. The final index selects the position before a statement in its written body, or the append position at the body's length. For example, `[2, 1, 0]` inserts before the first statement of part `[2, 1]`. Without a path the step goes right after the last top-level step statement. A view declared without a body gets one.
- **Rejected**, with nothing changed: an `id` that names no view, a view declared more than once or a view that is not a dynamic view — an unnamed view's address included (`id`), an address miss (`id.file`, `id.occurrence`); an endpoint that does not resolve in the view's document — LikeC4 links step endpoints there: a name unique in that document, or a qualified one (`step.source`, `step.target`); a parent and its descendant (`step.target`; a step from an element to itself is valid); an undeclared kind, or a kind on a backward step, which no connector writes (`step.kind`); a `navigateTo` that is not a dynamic view (`step.navigateTo`); an invalid style value (`step.color`, ...); a path that does not name a statement boundary (`path`).

`updateViewStep(id, address, patch)` patches the step at `address` in place and returns `{ changedFiles }`: a single step `{ path, text? }`, or one segment of a chain `{ path, segment, text? }` (as `getView` reports them). Each field of `patch` replaces the step's value, `null` removes an optional one (`kind`, `title`, a body string, `navigateTo`, a style field); only the tokens a field concerns are rewritten — the references, the connector, the title, one body property — and the rest of the step, comments included, is kept.

```typescript
mutator.updateViewStep('checkout', { path: [0] }, { title: 'Pays', technology: null, color: 'green' });
mutator.updateViewStep('checkout', { path: [1] }, { direction: 'backward', kind: null }); // api <- web
```

For a chain at `[0]`, use the selected segment's exact `text` from `getView` as the guard. Preserve its whitespace.

```typescript
const chain = mutator.getView('checkout')?.steps?.[0];
const i = 1;
if (chain?.type === 'chain' && chain.segments[i]) {
  mutator.updateViewStep(
    'checkout',
    { path: chain.path, segment: i, text: chain.segments[i].text },
    { title: 'Confirms' },
  );
}
```

- On a segment of a chain only the title, the kind, body strings, `navigateTo` and style change; changing its endpoints or direction is rejected (`patch.source`, `patch.target`, `patch.direction`), as they belong to the chain. A segment LikeC4 reads as returning stays returning.
- A step that would end up backward with a kind is rejected (`patch.kind`, or `patch.direction` when the patch turns a kind-bearing step backward) unless the same patch removes the kind or makes the step forward.
- The patched values are checked as `addViewStep` checks them, on `patch.<field>`; a chain addressed without a segment is rejected on `segment`, a `text` that does not match on `text`, a path to something other than a step or chain on `path`.

`moveViewStep(id, from, to)`, `removeViewStep(id, address)` and `addViewParallel(id, opts)` move, remove and group whole step statements — a single step, a chain, a `par` block, a block such as `opt` or `alt`:

Each call below is a separate example, starting from the statements in its comment:

```typescript
// [A, B, C] at the top level
mutator.moveViewStep('checkout', { path: [0] }, [2]);    // [B, A, C]

// [A, B, C]
mutator.moveViewStep('checkout', { path: [0] }, [3]);    // [B, C, A]

// [A, par { B }, C]: removing the block's last statement removes the block
mutator.removeViewStep('checkout', { path: [1, 0] });    // [A, C], removedParallelBlocks: [[1]]

// [A, B, C]: A and C go into a new par block, with a new step after them, at the end
mutator.addViewParallel('checkout', { statements: [[0], [2]], steps: [{ source: 'web', target: 'cache' }], path: [3] });
// [B, par { A, C, web -> cache }]
```

- `moveViewStep` uses the pre-edit paths for both endpoints. The last index of `to` inserts before the statement at that index or appends at the length of any written body. Moving to either adjacent boundary in the same body is a no-op. Move a chain by its statement path.
- A directly nested parallel block with an existing placement diagnostic can be reordered within its current parent or moved to a legal destination if the edit passes the other move checks. Moving it directly into a different parallel block fails on `to`.
- A whole misplaced `if`, `when` or `else` can use a branch boundary of an `alt`. For a misplaced branch at `[0]` and an alternative at `[1]`, moving to `[1, 0]` puts the recovered branch at `[0, 0]`. A recovered empty branch can stay outside computation while its contributing siblings remain. The move preserves the branch's title, body and attached comments.
- An interior destination, new illegal placement, invalid step activated by the move or destination that suppresses a previously computed step rejects on `to`. A move that would strand written content in a previously contributing source body rejects on `from`. Activating an existing handler by adding to or repairing its primary also validates the newly active steps and chains on the initiating `step` or `patch` field.
- `addViewParallel` writes a root `par` at `opts.path`, immediately after the last root statement by default. It moves the selected root statements in the supplied order, then adds `opts.steps`. A selected parallel block, misplaced branch or duplicate selection rejects on `statements[i]`. Invalid new steps reject on `steps[i].<field>`. A grouping with no contribution rejects on `statements`.

`removeViewStep` accepts a whole written statement at any nested path. `removeViewFlowPart(id, { path, text? })` targets an alternative branch or a catch or finally part, using its exact keyword-to-brace text as an optional guard. Remove a try primary together with the whole try through `removeViewStep`. Direct removal can empty a view. A removal that would leave written siblings in a previously contributing body while losing its contribution is rejected on `address`.

Cleanup works from the edited body outward. An emptied optional part or ordinary block is removed, as is an alternative with no remaining branches. If a contributing primary would lose its last step while a handler remains written, the edit is rejected even if the handler is empty. With no written handler, emptying the primary removes the whole try. A previously contributing alternative cannot lose its contribution while an unselected branch remains written. Comments between try parts survive part edits and travel with a move of the whole try.

If a removal or move implicitly cleans up a block or part, the result includes a nonempty `implicitFlowRemovals` array of `{ kind, view, path }` with paths from before the edit. The explicitly selected statement or part has no ledger entry. `moveViewStep` and `removeViewStep` also return `removedParallelBlocks` for parallel cleanup. Standalone JSON exposes the same fields. CLI text keeps its existing parallel cleanup lines and reports each additional cleanup once.

## Edit the same flow from the library, JSON or CLI

Start each example with this `c4/model.c4`. The checkout view has one written statement, so `[1]` appends after it.

```likec4
specification {
  element service
}
model {
  web = service
  api = service
  cache = service
}
views {
  dynamic view checkout {
    web -> api 'Start'
  }
}
```

With the library, load that file as `model.c4` and call the mutator.

```typescript
mutator.addViewFlow('checkout', [1], {
  keyword: 'try',
  title: 'Load order',
  statements: [
    { source: 'web', target: 'api' },
    { keyword: 'opt', statements: [{ source: 'api', target: 'cache' }] },
  ],
  finally: { statements: [{ source: 'api', target: 'web' }] },
});
// { changedFiles: ['model.c4'] }
```

With a batch, save this as `mutations.json` and run `npx likec4-mutator apply --dir ./c4 --mutations ./mutations.json --output ./out`.

```json
{
  "mutations": [{
    "op": "addViewFlow",
    "id": "checkout",
    "path": [1],
    "flow": {
      "keyword": "try",
      "title": "Load order",
      "statements": [
        { "source": "web", "target": "api" },
        { "keyword": "opt", "statements": [{ "source": "api", "target": "cache" }] }
      ],
      "finally": { "statements": [{ "source": "api", "target": "web" }] }
    }
  }]
}
```

The equivalent standalone command accepts the same object in `--flow`.

```bash
npx likec4-mutator add-view-flow --dir ./c4 --id checkout --path '[1]' \
  --flow '{"keyword":"try","title":"Load order","statements":[{"source":"web","target":"api"},{"keyword":"opt","statements":[{"source":"api","target":"cache"}]}],"finally":{"statements":[{"source":"api","target":"web"}]}}' \
  --output ./out --json
```

The standalone JSON result is `{"operation":"addViewFlow","result":{"changedFiles":["model.c4"]}}`. Read the result with `getView('checkout')`, `get-view --dir ./out --id checkout --json`, or `list-views --dir ./out --json`. Selected fields at `steps[1]` show the original opaque entry and its new tree.

```json
{
  "type": "opaque",
  "keyword": "try",
  "path": [1],
  "inModel": true,
  "flow": {
    "keyword": "try",
    "path": [1],
    "title": "Load order",
    "inModel": true,
    "parts": [
      { "keyword": "try", "path": [1, 0], "statements": [
        { "type": "step", "path": [1, 0, 0] },
        { "type": "opaque", "keyword": "opt", "path": [1, 0, 1] }
      ] },
      { "keyword": "finally", "path": [1, 1], "statements": [
        { "type": "step", "path": [1, 1, 0], "step": { "inModel": true } }
      ] }
    ]
  }
}
```

On this result, `removeViewStep('checkout', { path: [1, 1, 0] })` removes the cleanup step and the finally it empties. The result contains `removedParallelBlocks: []` and `implicitFlowRemovals: [{ kind: 'finally', view: 'checkout', path: [1, 1] }]`. An explicit `removeViewFlowPart('checkout', { path: [1, 1] })` removes that same finally directly, so it does not add an implicit removal entry.

On the same starting model, the following sequence writes `web -> api -> web` as the second statement, appends a hop to `cache`, then removes that hop.

```typescript
mutator.addViewChain('checkout', { segments: [{ source: 'web', target: 'api' }, { target: 'web' }] }, { path: [1] });
mutator.addViewChainSegment('checkout', { path: [1] }, 2, { target: 'cache' });
mutator.removeViewChainSegment('checkout', { path: [1], segment: 2 });
```

Put the same operations in `mutations.json` to apply them as one batch.

```json
{
  "mutations": [
    { "op": "addViewChain", "id": "checkout", "path": [1], "chain": { "segments": [{ "source": "web", "target": "api" }, { "target": "web" }] } },
    { "op": "addViewChainSegment", "id": "checkout", "address": { "path": [1] }, "at": 2, "segment": { "target": "cache" } },
    { "op": "removeViewChainSegment", "id": "checkout", "address": { "path": [1], "segment": 2 } }
  ]
}
```

```bash
npx likec4-mutator add-view-chain --dir ./c4 --id checkout --path '[1]' --chain '{"segments":[{"source":"web","target":"api"},{"target":"web"}]}'
npx likec4-mutator add-view-chain-segment --dir ./c4 --id checkout --address '{"path":[1]}' --at 2 --segment '{"target":"cache"}'
npx likec4-mutator remove-view-chain-segment --dir ./c4 --id checkout --address '{"path":[1],"segment":2}'
```

Standalone text prints `addViewChain: done`, `addViewChainSegment: done` or `removeViewChainSegment: done`. With `--json`, the result is `{"operation":"addViewChain","result":{"changedFiles":["model.c4"]}}`, with the corresponding operation name for the other two commands. The batch prints its summary.

Start the move example with this `c4/model.c4`.

```likec4
specification { element service }
model {
  web = service
  api = service
  cache = service
}
views {
  dynamic view checkout {
    alt {
      when 'Cache miss' { web -> api }
    }
    alt {
      when 'Cache hit' { api -> cache }
    }
  }
}
```

Read the part and destination paths before the move. Branch `[0, 0]` is the `Cache miss` branch. Destination `[1, 1]` is the boundary after `Cache hit` in the second alternative.

```typescript
mutator.moveViewFlowPart('checkout', { path: [0, 0] }, [1, 1]);
```

```json
{
  "mutations": [
    { "op": "moveViewFlowPart", "id": "checkout", "from": { "path": [0, 0] }, "to": [1, 1] }
  ]
}
```

```bash
npx likec4-mutator move-view-flow-part --dir ./c4 --id checkout --from '{"path":[0,0]}' --to '[1,1]'
```

If the branch was the only one in its original alternative, the command prints `moveViewFlowPart: removed the emptied alt at [0] in view 'checkout'`. The batch prints its cleanup lines in mutation order and then its summary. A standalone move without cleanup or a no-op prints `moveViewFlowPart: done`. With `--json`, the operation is `"moveViewFlowPart"` and the result has `changedFiles` and the cleanup report when present.

## Error fields

The library throws `InvalidWriteError` with a `field`. Batch errors add the zero-based mutation index once. A standalone error uses the JSON flag and retains the nested path.

| Rejection | Library | Batch | Standalone |
| --- | --- | --- | --- |
| Unrepresentable title in a new flow, new part or title patch | `flow.title`, `part.title`, `patch.title` | `mutations[i].flow.title`, `mutations[i].part.title`, `mutations[i].patch.title` | `--flow.title`, `--part.title`, `--patch.title` |
| Stale update or removal guard | `text` | `mutations[i].address.text` | `--address.text` |
| Stale move guard | `text` | `mutations[i].from.text` | `--from.text` |
| Invalid move or removal path component | `from.path[1]`, `to[1]`, `address.path[1]` | `mutations[i].from.path[1]`, `mutations[i].to[1]`, `mutations[i].address.path[1]` | `--from.path[1]`, `--to[1]`, `--address.path[1]` |
| Well-formed move path that does not resolve, or loss of contribution at that endpoint | `from` or `to` | `mutations[i].from` or `mutations[i].to` | `--from` or `--to` |
| Well-formed step removal address that does not resolve, or a removal that would strand the source | `address` | `mutations[i].address` | `--address` |
| Illegal selected grouping statement | `statements[0]` | `mutations[i].statements[0]` | `--statements[0]` |
| Unknown, unnamed or non-dynamic view for a chain write | `id` | `mutations[i].id` | `--id` |
| Chain shape or invalid authored hop | `chain`, `chain.segments`, or its nested field such as `chain.segments[1].kind` | `mutations[i].chain.segments[1].kind` | `--chain.segments[1].kind` |
| Invalid statement boundary | `path` or `path[k]` | `mutations[i].path` or `mutations[i].path[k]` | `--path` or `--path[k]` |
| Chain dropped by LikeC4 or malformed address object | `address` | `mutations[i].address` | `--address` |
| Bad path or stale chain or hop guard | `path`, `text` | `mutations[i].address.path`, `mutations[i].address.text` | `--address.path`, `--address.text` |
| Segment key on a hop insertion address | `address.segment` | `mutations[i].address.segment` | `--address.segment` |
| Invalid hop boundary, invalid rebound or activated hop, or changed surviving direction or contribution on insertion | `at` | `mutations[i].at` | `--at` |
| Invalid inserted hop | `segment` or `segment.<field>` | `mutations[i].segment.<field>` | `--segment.<field>` |
| Invalid hop selection, invalid rebound or activated hop, or changed surviving direction or contribution on removal | `segment` | `mutations[i].address.segment` | `--address.segment` |
| Created chain that fails contribution or activates invalid content | `chain`, or the nested statement field | `mutations[i].chain` or the nested statement field | `--chain` or the nested statement field |
| Invalid initial flow | `steps` or `steps[i]…` | `mutations[i].steps` or `mutations[i].steps[j]…` | `--steps` or `--steps[j]…` |
| Invalid part move selector or read-only view file | `id` or a selector field | `mutations[i].id` or a selector field | `--id` or a selector field |
| Invalid part move source or loss of source contribution | `from`, `from.<key>`, `from.path`, `from.path[k]` or `from.text` | The same field under `mutations[i].` | `--from` and the nested field |
| Stale part move guard | `text` | `mutations[i].from.text` | `--from.text` |
| Invalid part move destination, loss of moved contribution, invalid activated content or rejected edit | `to` or `to[k]` | `mutations[i].to` or `mutations[i].to[k]` | `--to` or `--to[k]` |

A rejected edit preserves the loaded source. A rejected batch exits with status 1 and emits the error on stderr. Its earlier operations produce no file changes or success output in either destination mode.

The SDK resolves the view before checking the chain. The batch and standalone command check input shape before loading any source. For an unknown id with an empty `segments` array, the SDK reports `id`, the batch `mutations[i].chain.segments`, and the command `--chain.segments`. Read-only files or syntax errors that prevent a write are reported on `chain` for creation, on `id` for a read-only insertion (`at` for a failed edit), and on `address` for removal.

## Migrating to 0.15.0

- In 0.14.0, `moveViewStep` accepted a statement boundary inside a top-level `par` as a destination path, including for a misplaced branch. In 0.15.0, moving a misplaced branch to a new illegal placement fails on `to`. Root grouping with `addViewParallel` rejects a selected misplaced branch on `statements[i]`, even when the call adds a contributing new step. Use `moveViewStep` to repair the whole branch at a branch boundary of an existing `alt`. Group valid root statements with the same `addViewParallel` inputs and result fields.
- Use a destination where a moved step or chain keeps its computed presence. To remove it from the view, explicitly remove the whole statement by its path. A newly emptied part or wrapper can disappear in the same edit. Re-read before reusing an address or exact text guard.
- Consumers of `getView` or `listViews` can keep their existing discriminant checks. Use `flow` to read parts and newly surfaced statements. Keep `sequence` for legacy positions and use `path` plus `segment` for nested selectors.
- Read cleanup events from `implicitFlowRemovals ?? []`. Keep `removedParallelBlocks` for legacy parallel-only callers. A consumer that recognizes removal or connector roles should handle typed occurrences in nested flows. See the [reference policy](write-behavior.md#reference-policy).
