<!-- выдержка -->
- Every new operation and the new `addView` field write the same text in the SDK, in `apply` (`mutations.json`) and in the standalone CLI, and reject with the same detail on the same field, rendered by the transport (`mutations[i].<field>` in a batch, `--<flag>.<rest>` in the standalone command, as the released commands render it).
- The standalone commands are named by the operation in kebab-case (`add-view-chain`, `add-view-chain-segment`, `remove-view-chain-segment`, `move-view-flow-part`) and take each object, list or number input as the JSON value of its flag (`--chain`, `--path`, `--address`, `--at`, `--segment`, `--from`, `--to`; `add-view --steps`), as the released flow and step commands do.
- Results per channel:
  - SDK: `{ changedFiles }` for the chain writes; `{ changedFiles, implicitFlowRemovals? }` for the move, `implicitFlowRemovals` present only when cleanup removed something, each entry with its pre-edit path; a move that changes nothing returns `{ changedFiles: [] }`. The named `addView` with `steps` keeps returning nothing.
  - Standalone `--json`: `{"operation": <op>, "result": <the SDK value>}`; the named `add-view` keeps `"result": null`.
  - Operation lines: the chain writes give none, as `addViewStep` and `addViewFlow`; the move gives the cleanup lines `removeViewFlowPart` gives for its `implicitFlowRemovals`, and none for a no-op or a move without cleanup.
  - `apply` prints the operation lines of each mutation, then its released summary.
  - Standalone text prints the operation lines, or `<op>: done` when there are none (chain writes, a move without cleanup, a no-op); a move with cleanup prints only its cleanup lines, as `remove-view-flow-part` does. `add-view` keeps its released text.
