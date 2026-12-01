# Dynamic flow rules in LikeC4 1.60.0

The installed dependency can be inspected with `npx tsx scripts/grammar-rules.ts`. The grammar output and language service package below use the locked LikeC4 1.60.0 release.

| Source | Finding |
| --- | --- |
| Grammar rules `StepStatement`, `SubflowStep` and `StepsBlockFragment` | A body holds an ordered list of step statements. A statement may be a subflow, alternative, try step or step series. Each subflow has an optional plain string title. |
| Grammar rules `AltSteps` and `SubflowKind` | Alternatives have an optional title and store written branches. The branch production itself is a subflow. |
| Grammar rules `TryStep`, `TryBlock`, `CatchBlock` and `FinallyBlock` | A try has its own optional title and body. The optional catch and finally are ordered and store their own titles and bodies. Finally may follow try directly. |
| Dependency's dynamic-view validator | An if, when or else branch belongs to an alternative. An alternative rejects other subflow keywords as branches. A parallel block cannot have a parallel block as its direct parent. A single step between a parent and child is invalid. |
| Dependency's view model parser | Empty ordinary blocks and an alternative with no contributing branch disappear. An empty primary try drops the whole try. Empty catch or finally parts are omitted. A loose branch does not contribute. These are read/computation observations and are distinct from syntax validity. |
| Mutator's view index, resolver and reference catalogue | The index already collects the parts of alternatives and exception blocks. The opaque boundary skips their paths and makes their references unmodelled. The resolver already distinguishes block survival from written syntax. |

The public [LikeC4 dynamic views guide](https://likec4.dev/dsl/views/dynamic/) illustrates legal nesting and separate diagram and sequence variants. The installed grammar and validator decide acceptance when the guide and package differ.
