<!-- выдержка -->
The caller addresses one hop of a chain (`{ path, segment, text? }`, `text` being the exact hop text as read, as for `updateViewStep`). The chain stays continuous:

- removing hop 0 (`a -> b` in `a -> b -> c`) makes the chain start at `b`;
- removing a hop `x -> y` in the middle makes the next hop `y -> z` go from `x`, with its own target and fields;
- removing the last hop removes the tail.

When one hop remains, the statement is written as a single step with that hop's endpoints and fields; it is written forward, so INV-3 rejects the write if that hop was returning.

**Acceptance.**
- The chain (or the single step) reads back with the remaining hops in order, each with its fields; every remaining hop's written text is kept. Removing a middle or the last hop deletes that hop's connector, target and body and writes nothing new; removing hop 0 deletes the first source, the first connector and hop 0's kind, title and body (its `navigateTo` and other body references included); only hop 0's target token stays, as the chain's written source, unchanged (INV-8). Example the tests fix: removing hop 0 of `a -> b 'old' { navigateTo v } -> c 'keep'` gives the single step `b -> c 'keep'`, and the reference to `v` is gone.
- The rebound hop is checked as an authored hop with its final endpoints (US-1 checks), rejected on `segment` (for example removing hop 1 of `q → a → x → a.child` leaves the parent/descendant pair `a → a.child`).
- INV-3 holds for every surviving hop, rejected on `segment`. Examples the tests fix: removing hop 0 of `a → b → c → a → b → a` gives `b → c → a → b → a`, where the last hop still returns (now reversing a later pair) and every other surviving hop stays forward — accepted; removing hop 0 of `a → b → a` would leave the single step `b → a` written forward although that hop was returning — rejected on `segment`.
- The addressed chain must contribute intrinsically before the write, as in US-3, else rejected on `address`.
- A hop of a single step cannot be addressed: a single step is removed with `removeViewStep`. Other rejection fields follow the error field table (US-8).
- The statement never disappears, so the write performs no flow cleanup and reports none.
