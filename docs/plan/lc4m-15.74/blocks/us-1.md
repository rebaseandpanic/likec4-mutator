<!-- выдержка -->
**Acceptance.**
- The selected declaration's name is replaced by the new name in place: the same `likec4lib` block, the same position, every other byte of the file unchanged, including other declarations, comments and blank lines.
- Every bound reference, in every file, has its written icon name replaced by the new name in place; the rest of its `icon` property, including the key, an optional `:` or `;`, surrounding comments and spacing, is unchanged. No other icon reference and no other text of any file changes.
- After a write that changes the name, `listLibraryIcons` reports the declaration under the new name in its file. `getLibraryIcon(<new name>)` returns it. Each previously bound reference is reported by `listLibraryIconUses` with the new name and the renamed declaration as its binding.
- The result lists every changed file once: the declaration's file and the files of rewritten references.
- A selector given by `name` and optional `file` considers custom declarations only and must match exactly one of them; a name that is also a built-in icon is selectable when exactly one custom declaration has it (D6). Otherwise the call is refused, and a caller who must choose among duplicates uses the address.
