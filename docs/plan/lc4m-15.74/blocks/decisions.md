<!-- выдержка -->
| # | Decision | Source |
|---|---|---|
| D1 | A new operation `renameLibraryIcon(selector, newName)` with `removeLibraryIcon`'s selector, returning `{ changedFiles }`; CLI `rename-library-icon`; `apply` op `renameLibraryIcon` | Q1 |
| D2 | The references rewritten are exactly those bound to the selected physical declaration, in every file; a bound reference in a non-editable file refuses the whole call | Q2 |
| D3 | The new name is one token, not built-in, not declared anywhere in the workspace, and must not capture a dangling reference anywhere in the workspace | Q3 |
| D4 | Duplicates are allowed; the physical binding decides, a shadowed declaration changes only its name, a later duplicate survives | Q4 |
| D5 | The same name is a no-op after selector and editability checks | Q5 |
| D6 | A custom declaration that shadows a built-in may be renamed; built-ins are never selectable or a target name | Q6 |
| D7 | The library icon index orders files by LikeC4's source order in both modes; reads, the removal protection and the rename share its binding, which equals LikeC4's project validation | lead, from US-2 and Q4 |
