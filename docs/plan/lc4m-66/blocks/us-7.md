<!-- выдержка -->
`addView` accepts `steps` for a dynamic view: an array of authored statements (US-2) written in the given order into the new view's body.

**Acceptance.**
- The result reads, byte for byte, as the result of `addView` without `steps` followed by appending each statement, in order, with the released single-statement writers and their default placement (`addViewStep` for a step, the US-1 chain write for a chain, `addViewFlow` for a flow): the first statement goes where `addViewStep` puts the first step of a view with the same creation fields (at the end of the body, before an `autoLayout` rule that ends it), each later one right after the previous.
- Every statement is checked as that writer checks it at its position, in the new view's file and document scope and with the view's other creation fields; a `navigateTo` naming the new view's own id resolves to the new view. Any rejection leaves every loaded file unchanged and names `steps[i]` followed by the field path inside the statement (`steps[1].parts[0].statements[2].segments[1].kind`).
- `steps: []` for a dynamic view is the same as omitting `steps`. `steps` given for an element or deployment view, `[]` included, is rejected on `steps`; a non-array `steps` is rejected on `steps`.
- An unnamed view cannot be dynamic (released rule); `steps` is therefore only reachable with an id.
