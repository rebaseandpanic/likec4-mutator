# Codex review of the specification, round 3

Reviewed specification at `41e46097f699e416652acb03ff0efd14154c778f`. Verdict **NOT-READY**. The full review is attached to Skein lc4m-15.85.1.1.3.2.

| Finding | Severity reported | Contract at risk |
|---|---|---|
| 1 | MAJOR | Kind reassignment and compound kind updates need a provable source receiver path when the declaration is inside an extension. |
| 2 | MAJOR | Incompatible destination fields can occur together with an invalid parent or extension member. Define which diagnostic applies and preserve the field of unknown extension keys. |
| 3 | MAJOR | Moving an authored relation that already joins an ancestor and its descendant needs an explicit rule. The owner selected atomic rejection on the destination field for an affected relation. |
| 4 | MINOR | Acceptance needs both explicit and implicit sources for a relationship ending in a logical descendant through an instance. |

The plan should use the native model validator for relation validity and verify intermediate strict receiver path segments on both sides of a move.
