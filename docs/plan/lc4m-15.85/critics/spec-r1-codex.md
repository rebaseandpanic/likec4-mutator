# Codex review of the specification, round 1

Reviewed specification at `90ea197c5ca77c8baa49bbf0cbe623da42fbad43`. Verdict **NOT-READY**. The full review is attached to Skein lc4m-15.85.1.1.1.1.

| Finding | Severity | Contract at risk |
|---|---|---|
| 1 | BLOCKER | An authored deployment relationship can resolve both endpoints after a move and become invalid when the endpoints share a deployment branch. The spec needs to protect authored relations independently of computed wildcard membership. |
| 2 | MAJOR | A kind or ID may be valid in the selected project and invalid in another interpretation of a changed source. Define namespace scope and the cross-project presence guarantee when a declaration moves between file sets. |
| 3 | MAJOR | The written path of an unresolved strict extension already contributes IDs to the authored index. Define whether edits may activate that extension and whether an orphaned authored child can be selected. |
| 4 | MAJOR | A carried instance can retain the same logical provider through a different import occurrence. Define the accepted binding and preserve the physical instance and logical descendant for endpoint paths. |
| 5 | MAJOR | A combined kind and property patch can fail in its ordinary property edit or consumer validation. Identify the field for each failure across SDK, batch and standalone CLI. |
| 6 | MAJOR | Cover instance no-ops, same-file moves between blocks, per-operation changed files, sequential addressing in a batch and the existing export behavior. |
| 7 | MAJOR | Narrow the added null handling to supported style leaves in the five updates and retain other nullable properties and current add and read types. |
| 8 | MINOR | Preserve comments inside removed fields and next to body icons. |
| 9 | MINOR | Verify computed predicate membership as well as unchanged authored rule text. |

Owner decisions requested for cross-project membership and unresolved strict extension receivers. The plan should verify the full strict receiver chain, carry physical declaration identity through hierarchy changes and distinguish an editable extension from a read-only direct destination.
