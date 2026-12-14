<!-- выдержка -->
The caller addresses a chain statement (`{ path, text? }`, `text` being the exact statement text as read) and gives a hop boundary `at` and a segment object.

- At `at = 0` the segment gives `source` and `target`: the new hop goes from `source` to `target` and becomes the chain's first hop.
- At `0 < at ≤ n` the segment gives `target` only: the new hop goes from the target of hop `at-1` to `target`.
- In both cases, when a hop follows the new one (old hop `at` for `at < n`), it now starts at the new hop's target; its own target and fields stay. This is the only endpoint the write rebinds. At `at = 0` the chain's previous written source is replaced; a caller keeping it gives it as the segment's `target`.

**Acceptance.**
- The chain reads back with `n+1` hops in the requested order; the new hop carries the given fields (US-1 normalization); every other hop keeps its fields and written text, except the rebound source of the following hop, which appears only as the previous hop's target in the chain's written form.
- The new hop is checked as an authored hop at the chain's place (US-1 checks, final endpoints), rejected on `segment.<field>`; the rebound following hop is checked the same way with its new source, rejected on `at`.
- INV-3 holds for every surviving hop, the rebound one included, rejected on `at`. Examples the tests fix: in `a → b → c → b → a` (hops 2 and 3 returning), inserting at `at = 1` a hop to `x` gives `a → b → x → c → b → a`, where `c → b` is computed forward — rejected on `at`; an insertion after which every surviving hop keeps its direction, even if a returning hop now reverses a different earlier pair, is accepted (INV-3 compares direction, not the pair).
- The addressed chain must contribute intrinsically before the write (as LikeC4 reads it); a chain LikeC4 drops (for example `a → missing → c`) is rejected on `address`, and such a chain is repaired by removing or rewriting the statement. A hand-written chain with a parent/descendant pair (`p → p.child → q`) contributes and may be edited, while the hops the write creates or rebinds still pass INV-2. A chain under an inactive ancestor may be edited; its effective contribution stays as it was (INV-3).
- Rejection fields follow the error field table (US-8).
