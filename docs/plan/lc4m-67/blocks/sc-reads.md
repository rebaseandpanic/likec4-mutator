<!-- выдержка -->
- SC-011 · Calls without `into`, `removeImport` and the other writes keep their released outputs (existing tests pass unchanged).
- SC-012 · `listImports` and `importedFrom` after a replacement name the new provider and the current occurrence; the other contributing occurrences keep their provider, name and file with current addresses; the old provider's element is no longer reported when its last contribution moved, and is still reported while another occurrence imports it.
- SC-013 · The three coverage rows report Add and Update with their limits, and `npm run lint` passes.
