# Codex review of the specification, round 2

Reviewed specification at `61fda8e106ba84adcaf7630b8d94e5e7eb91d888`. Verdict **NOT-READY**. The full review is attached to Skein lc4m-15.85.1.1.2.2.

| Finding | Severity | Contract at risk |
|---|---|---|
| 1 | BLOCKER | Workspace discovery gives each editable source one owner and gives shared sources read-only membership. The old acceptance example requires an editable declaration already present in two deployment models. Preserve the public ownership contract or explicitly expand its scope. |
| 2 | MAJOR | A newly bound empty strict extension is still a new binding. Selecting a source or destination in an extension requires proof of its entire receiver path. |
| 3 | MAJOR | The default-preservation criterion must allow an explicit ordinary patch to change own and extended values. A blocked edit to a read-only extension must leave the kind unchanged and retain diagnostic ownership. |
| 4 | MAJOR | Move validation needs deterministic fields for incompatible destination options, a missing matching extension and a bad occurrence. |
| 5 | MAJOR | The relationship acceptance case must cover an implicit owner and a path through an instance's logical child. Both can bind while their deployment parts become ancestor-related. |
| 6 | MINOR | Style acceptance must observe both icon layers together and use existing valid spellings and types in each declaration family. |
