<!-- выдержка -->
The caller selects one occurrence with the selector `removeImport` accepts (an address alone, or the written provider, the name and an optional file, matching exactly one occurrence) and gives a patch whose `name` differs from the occurrence's name. Whether a patch changes the root or the provider is decided by the values that differ from the occurrence's current ones; a value equal to the current one is no change.

**Acceptance.**
- When only the name changes, the written name token of the occurrence is replaced in place in either form and in a declaration of any length; the rest of the file is unchanged.
- Whenever the name changes, alone or together with the provider: the new name must be a unique root of the resulting provider (field `patch.name`), must not already be written as another import name in the file (field `patch.name`), and must not equal a visible local name (field `patch.name`).
- Whenever the name changes, no live reference may be bound to the occurrence (INV-3b): a reference written with the old root name would no longer reach it. The refusal is on `patch.name` and names the reference's project and source location.
- Renaming one of two occurrences that share a name is allowed when no reference starts resolving through the remaining one (INV-3b); this repairs a duplicate.
- After the write the occurrence resolves to `@<provider>.<new name>`.
