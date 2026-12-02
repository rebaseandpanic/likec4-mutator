# Dynamic view steps

[Documentation](../README.md)

## Reading steps

`steps` lists the step statements of a dynamic view in source order, each with `path`, `text` and `sourceRange`:

- `step` — a single step;
- `chain` — `a -> b -> c`, its `segments` in order, each with its `segment` number and the text from its connector on;
- `parallel` — a `par` / `parallel` block (`keyword` as written) with its `statements`, addressed `[i, j]`; `inModel` is `false` when the block contributes no step to LikeC4 (`par { }`, or a block holding only blocks LikeC4 discards, such as `par { opt { } }`), which LikeC4 drops;
- `opaque` — a recovered flow block with its legacy `keyword`, `path`, `text`, `sourceRange` and `inModel`. Its `flow` data exposes the written tree for `opt`, `loop`, `break`, `alt` and `try`, including recovered loose branches.

Each flow reports its written keyword, optional decoded `title`, address, exact source and effective `inModel`. Ordinary blocks have `statements`. An alternative or a try has ordered `parts`, each with its own keyword, title, address, presence and statements. Where both boundaries were recovered, a part's `sourceRange` and `text` run from its keyword to its own closing brace. An empty written title is returned as `""`. An omitted title is absent.

Each index follows source order and counts written statements or parts, including those LikeC4 drops. For a try at `[2]` with no catch, its finally is at `[2, 1]` and the first statement in finally is at `[2, 1, 0]`. A chain keeps one statement address and identifies each hop by its `segment` number. `inModel` on a nested statement or segment includes the effect of every ancestor. For example, a populated finally under an empty primary remains visible in the written tree with `inModel: false`.

Each step (or chain segment) reports `source` and `target` in the direction LikeC4 uses. For example, `a <- b` has source `b` and target `a`. Both endpoints include the written text and document-scoped target. The result includes `direction`, the written `arrow`, the relationship `kind` with its connector form, any inline `title` and `body` properties. A returning chain segment can have `direction: 'backward'` with a forward written connector. The existing `sequence` numbers root and legacy parallel steps. A dropped step or a leaf newly exposed through an opaque flow has no legacy sequence position. `list-views --json` and `get-view --json` expose the same tree as the library.

## Creating flows and editing titles

`addViewFlow(id, path, flow)` inserts a contributing flow at a written statement boundary. The required `path` is relative to the named dynamic view. `[i]` inserts before root statement `i`, and a final index equal to the length of a body appends in that body. A bodyless view gets a body.

| `flow.keyword` | Contents |
| --- | --- |
| `opt`, `loop`, `break`, `par`, `parallel` | `statements` |
| `alt` | `parts` in written order, each with `keyword` (`if`, `when` or `else`), optional `title`, and `statements` |
| `try` | Primary `statements`, optional `catch` and `finally` objects with their own `title` and `statements` |

A flow can have a plain `title`. On a try it belongs to the primary. A child in `statements` is a step object with `source` and `target`, or another flow with `keyword`. `kind` on a step still names a relationship kind. Each new flow and part must contribute steps. A `par` or `parallel` directly inside another parallel is rejected.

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

`updateViewFlow(id, address, patch)` selects a flow statement. `updateViewFlowPart(id, address, patch)` selects a branch or try part. Pass `address: { path, text? }` with the exact written text for a guarded change. A mismatched guard rejects on `text`. All four operations return `{ changedFiles }`. Omitting `patch.title` leaves the title as written, `null` clears it, and `""` writes an empty title. Unrepresentable plain titles reject on `flow.title`, `part.title` or `patch.title`. Nested fields are validated at their indexed path.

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
- **Rejected**, with nothing changed: an `id` that names no view, an unnamed view, a view declared more than once or a view that is not a dynamic view (`id`); an endpoint that does not resolve in the view's document — LikeC4 links step endpoints there: a name unique in that document, or a qualified one (`step.source`, `step.target`); a parent and its descendant (`step.target`; a step from an element to itself is valid); an undeclared kind, or a kind on a backward step, which no connector writes (`step.kind`); a `navigateTo` that is not a dynamic view (`step.navigateTo`); an invalid style value (`step.color`, ...); a path that does not name a statement boundary (`path`).

`updateViewStep(id, address, patch)` patches the step at `address` in place and returns `{ changedFiles }`: a single step `{ path, text? }`, or one segment of a chain `{ path, segment, text? }` (as `getView` reports them). Each field of `patch` replaces the step's value, `null` removes an optional one (`kind`, `title`, a body string, `navigateTo`, a style field); only the tokens a field concerns are rewritten — the references, the connector, the title, one body property — and the rest of the step, comments included, is kept.

```typescript
mutator.updateViewStep('checkout', { path: [0] }, { title: 'Pays', technology: null, color: 'green' });
mutator.updateViewStep('checkout', { path: [1] }, { direction: 'backward', kind: null }); // api <- web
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

- **Addresses.** `from` and `to` are paths in the view as it is before the move; `to` is the boundary "before the statement at this path" (`[n]` after the last top-level statement, `[i, n]` at the end of the `par` block at `i`), so `[0] → [2]` puts the first statement after the second. A move to the statement's own boundary changes nothing and writes nothing. A chain is moved or removed whole; one of its segments is rejected (`segment`).
- **`par` blocks.** LikeC4 drops a `par` block that gives it no step — an empty one, or one holding only blocks it discards, such as `opt { }` — without an error. So a block a move or removal empties is removed in the same write, and its pre-write path is reported in `removedParallelBlocks`; a move or removal that would leave the block with only such statements is rejected (`from`, `address`), naming the block. `addViewParallel` writes `par { … }` at the top-level boundary `opts.path` (by default after the last top-level statement): the top-level statements at `opts.statements`, moved in the order given, then the new `opts.steps`; rules between moved statements stay where they are. A block that would give LikeC4 no step is rejected (`statements`); so are nested blocks — a `par` moved into a `par` (`to`, `statements[i]`).
- **Rejected** as well, with nothing changed: a path that does not exist (`from`, `address`, `to`, `statements[i]`), a destination inside the moved statement (`to`), a duplicate statement (`statements[i]`), an invalid new step (`steps[i].<field>`), a `text` that does not match (`text`).

`removeViewStep` accepts a whole written statement at any nested path. `removeViewFlowPart(id, { path, text? })` targets an alternative branch or a catch or finally part, using its exact keyword-to-brace text as an optional guard. Remove a try primary together with the whole try through `removeViewStep`. Direct removal can empty a view. A removal that would leave written siblings in a previously contributing body while losing its contribution is rejected on `address`.

If removal implicitly cleans up a block or part, the result includes a nonempty `implicitFlowRemovals` array of `{ kind, view, path }` with paths from before the edit. The explicitly selected statement or part has no ledger entry. `removeViewStep` also retains `removedParallelBlocks` for the previous parallel result. Standalone JSON exposes the same fields. CLI text keeps its existing parallel cleanup lines and reports each additional cleanup once.
