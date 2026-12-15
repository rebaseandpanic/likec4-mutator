<!-- выдержка -->
| Surface | Change |
|---|---|
| `renameLibraryIcon(selector, newName)` | new; selector `{ address }` or `{ name, file? }` as `removeLibraryIcon`; returns `{ changedFiles }` |
| `apply` | op `renameLibraryIcon` with `address` or `name`/`file`, and `newName` |
| CLI | `rename-library-icon` with the selector flags of `remove-library-icon` and the new name |
| Errors | `InvalidWriteError` on `address` (and its nested keys), `name`, `file`, `newName`; a non-editable bound reference, a syntax refusal and a binding verification refusal are on the selector field, a capture refusal is on `newName`; reference refusals carry related locations as US-3 defines |
| Exports | the selector type of the new operation is exported with the other icon types |
