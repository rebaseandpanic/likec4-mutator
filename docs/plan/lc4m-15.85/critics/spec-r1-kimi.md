# Kimi review of the specification, round 1

Reviewed specification at `90ea197c5ca77c8baa49bbf0cbe623da42fbad43`. Verdict **NOT-READY**. The full review is attached to Skein lc4m-15.85.1.1.1.2.

| Finding | Severity | Contract at risk |
|---|---|---|
| 1 | BLOCKER | A move can invalidate a surviving authored deployment relationship by making the deployment ends equal or ancestor-related, including a source-less relationship with an implicit owner. |
| 2 | MAJOR | A duplicate deployment kind is ambiguous even when the requested name matches the currently written name. |
| 3 | MAJOR | Deployment ID uniqueness belongs to each affected project interpretation. An unrelated project can use the same ID. |
| 4 | MINOR | Same-name instance rename and exact-destination instance move need to keep implicit form and all source bytes. |
| 5 | MINOR | False, zero opacity and explicit `none` require exact values. Zero opacity remains the string `'0%'`. |

The sibling endpoint example in finding 1 does not violate the hierarchy rule. The release base and the Codex review establish the finding for identical endpoints or an ancestor and its descendant.
