<!-- выдержка -->
**Out of scope.**
- Moving a declaration to another file or another `likec4lib` block, merging or sorting `likec4lib` blocks, or rewriting any declaration the call does not select.
- Renaming or re-targeting built-in icons, or changing which declaration a reference uses (re-pointing a reference from one declaration to another).
- Writes to files the selected project cannot edit. Write access follows the released ownership rules unchanged.
- Rewriting written icon values that are not library icon references: URIs, relative and `@alias` paths, and `none`.
- Changes to the icon reads, `addLibraryIcon`, `removeLibraryIcon`, and the icon value checks of other writes, apart from the consequences of the source order above (INV-6).
- The document order of `validateModel()` without a workspace project, which loads files in the order the caller passed them (US-2, Known residuals).
