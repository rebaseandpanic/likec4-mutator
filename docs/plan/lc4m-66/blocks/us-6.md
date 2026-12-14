<!-- выдержка -->
The caller addresses a `catch` or `finally` part (`{ path, text? }`) and gives as `to` the address of another `try` of the same view that has no handler of that keyword. The handler is placed by the grammar's order: a `catch` before an existing `finally`, a `finally` last.

**Acceptance.**
- The handler reads back in the destination `try` with its keyword, title, body and attached comments; the source `try` keeps its primary and its other handler.
- A destination that already has a handler of that keyword, a destination that is not a `try` (a branch boundary, a statement, a part), the handler's own `try`, a destination inside the moved handler (a `try` nested in it), and a source that is not a handler (a primary, a branch, a statement) are rejected on `to` or `from` respectively.
- Tests cover a move in both directions between two tries, with and without the other handler present in source and destination, and with a destination primary that does not contribute.
- INV-4, INV-5 and INV-9 hold. A handler whose content contributed and whose destination `try` would not let it contribute (a destination primary that does not contribute) is rejected on `to`.
