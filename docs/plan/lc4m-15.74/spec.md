# Rename a local library icon

**Task** lc4m-15.74 · **Base** 0.24.0 (cd7849c) · **Status** READY-FOR-PLANNING (closed by round limit, residual ОСТ-spec-1) · **Date** 2026-12-15
**Affects** rebaseandpanic/likec4-mutator (SDK, standalone CLI, `apply` batch, README, guides, coverage matrix) · **Type** feature · **Based on** the released library icon reads and writes (`listLibraryIcons`, `getLibraryIcon`, `listLibraryIconUses`, `addLibraryIcon`, `removeLibraryIcon`), the icon value checks of the body and style writers, and the project-aware write checks shared by every write.

## Problem and goal

The library reads report every custom `likec4lib` icon declaration with its source address, and every authored icon reference with the declaration it resolves to. The writes add a declaration and remove one while protecting the references that still use it. No write renames a declaration: renaming means removing it and adding the new name, and the removal is refused while any reference uses the icon, so a used custom icon cannot be renamed at all.

The goal is one operation that renames one selected custom declaration and rewrites, in the same atomic write, every icon reference bound to that declaration, with the same behaviour in the SDK, the standalone CLI and `apply`, while built-in icons stay out of reach and no other reference changes what it resolves to.

## Scope

**In scope.**
- A new operation that renames one selected custom library icon declaration and rewrites the references bound to it. (US-1, US-2)
- The checks that keep every other reference's resolution, across all loaded projects, and protect built-in names. (US-3, US-4)
- The order of declarations and references in the library icon index follows LikeC4's source order for every file name the workspace accepts, so that the reads, the removal protection, the rename and LikeC4's project validation agree on every binding. (US-2)
- The same operation in the standalone CLI and in `apply`. (US-5)
- README, the guides (model, library, batch mutations, CLI), the changelog and the grammar coverage matrix rows `LibIcon` and `IconProperty`, including the `libicon` subrow. (US-5)

**Out of scope.**
- Moving a declaration to another file or another `likec4lib` block, merging or sorting `likec4lib` blocks, or rewriting any declaration the call does not select.
- Renaming or re-targeting built-in icons, or changing which declaration a reference uses (re-pointing a reference from one declaration to another).
- Writes to files the selected project cannot edit. Write access follows the released ownership rules unchanged.
- Rewriting written icon values that are not library icon references: URIs, relative and `@alias` paths, and `none`.
- Changes to the icon reads, `addLibraryIcon`, `removeLibraryIcon`, and the icon value checks of other writes, apart from the consequences of the source order above (INV-6).
- The document order of `validateModel()` without a workspace project, which loads files in the order the caller passed them (US-2, Known residuals).

**Deliberately deferred.** None.

## Terms

- **Declaration** — one name inside `likec4lib { icons { … } }`, as `listLibraryIcons` reports it with kind `custom`, with its file and source address. A file may hold several `likec4lib` blocks; a name may be declared more than once in the workspace.
- **Built-in icon** — a name of the library that ships with the pinned LikeC4 grammar, reported with kind `builtin`. It has no source and no address.
- **Icon reference** — the library icon name written as the value of an `icon` property (`IconProperty.libicon`), wherever the property occurs: element bodies and style blocks, specification kind styles, deployment nodes and instances, view, shared and global style rules, and `with` bodies. This is the only reference to a library icon in the grammar. Icon values written as URIs, paths or `none` are not icon references.
- **Global icon scope** — LikeC4 1.60.0 resolves an icon reference in one scope shared by every loaded project: the declarations of all physical source files in source order, then the built-in icons. The first declaration with the referenced name wins.
- **Source order** — the order in which LikeC4's project validation loads the physical source files, used by the library icon index in both modes, with and without a workspace project: file names compared by LikeC4's hierarchical natural order with `/` as the only segment separator, ties broken by their code units. A backslash is part of a segment, so on a POSIX host `app/a\a.c4` and `app/a/a.c4` are different files in this order. The icon reads and the rename use this order (D7).
- **Binding of an icon reference** — the declaration, or the built-in icon, the reference resolves to by the global icon scope, as `listLibraryIconUses` reports it. A reference that resolves to nothing is **dangling**.
- **Bound reference** — an icon reference whose binding is the selected physical declaration. A declaration shadowed by an earlier declaration of the same name has no bound references.
- **Editable file** — a file the selected project may write under the released ownership rules. Without a workspace every loaded file is editable.
- **Token** — a single `LIB_ICON` token of the pinned grammar: one of the prefixes `aws`, `azure`, `bootstrap`, `gcp` or `tech`, a colon and a possibly empty run of letters, digits, `_` and `-`, as the released `addLibraryIcon` accepts it.

## Scenarios and acceptance

### US-1 · Rename a declaration and its bound references

The caller selects one custom declaration and gives the new name. The selector is the one `removeLibraryIcon` accepts: the declaration's address alone, or its `name` with an optional `file`.

**Acceptance.**
- The selected declaration's name is replaced by the new name in place: the same `likec4lib` block, the same position, every other byte of the file unchanged, including other declarations, comments and blank lines.
- Every bound reference, in every file, has its written icon name replaced by the new name in place; the rest of its `icon` property, including the key, an optional `:` or `;`, surrounding comments and spacing, is unchanged. No other icon reference and no other text of any file changes.
- After a write that changes the name, `listLibraryIcons` reports the declaration under the new name in its file. `getLibraryIcon(<new name>)` returns it. Each previously bound reference is reported by `listLibraryIconUses` with the new name and the renamed declaration as its binding.
- The result lists every changed file once: the declaration's file and the files of rewritten references.
- A selector given by `name` and optional `file` considers custom declarations only and must match exactly one of them; a name that is also a built-in icon is selectable when exactly one custom declaration has it (D6). Otherwise the call is refused, and a caller who must choose among duplicates uses the address.

**Current / Expected / Unchanged.** Current: a used custom icon cannot be renamed; removal is refused while references use it. Expected: one call renames the declaration and its bound references. Unchanged: reads, add and remove behave as in 0.24.0 (INV-6).

### US-2 · Duplicates and shadowed declarations

A name may be declared in several places. The rename follows the physical binding, not the spelling.

**Acceptance.**
- Renaming the first declaration of a name rewrites every reference bound to it. A later declaration of the old name stays as it was. After the write no icon reference still has the old name bound to the renamed declaration, and the later declaration becomes the one the old name resolves to; since every reference to the old name was bound to the renamed declaration and was rewritten, no remaining reference changes its binding.
- Renaming a shadowed declaration changes only its own name. It has no bound references, and every reference of the old name keeps its binding to the earlier declaration.
- A custom declaration whose name equals a built-in icon (it shadows the built-in) can be renamed. Its bound references are rewritten with it, so they keep their binding to the renamed declaration and do not fall back to the built-in.
- Which of several declarations of a name is first follows the source order (Terms), including file names with a literal backslash on a POSIX host and names that differ only by `\` and `/`. `listLibraryIcons`, `getLibraryIcon` and `listLibraryIconUses` report the bindings LikeC4's project validation computes, and the rename preserves exactly those bindings.
- `removeLibraryIcon` keeps its protection rule and applies it to the same bindings: with a reference to a name declared in `app/a/z.c4` and `app/a\a.c4` on a POSIX host, removing the declaration in `app/a/z.c4` is refused with that reference's location, and removing the one in `app/a\a.c4` succeeds, in the SDK, `apply` and the CLI. In 0.24.0 the outcomes were the other way round.
- `listLibraryIcons` lists custom declarations, and `listLibraryIconUses` lists references, file by file in source order; within one file both keep the released order of 0.24.0 (references follow the walk of the parsed file, which visits the kinds of top-level blocks in the order each kind first appears in the file and, within a kind, its blocks in text order, so it does not follow the text where `model` and `deployment` blocks alternate). Only the relative order of files changes, and only for files whose names the released reads ordered differently.
- Without a workspace project (`fromFiles`) the bindings of the reads and the rename follow the same source order of the given file names, whatever order the files were passed in. The released admission rules for file names in this mode are unchanged: a set the constructor refuses, such as `app/a/a.c4` together with `app/a\a.c4`, is still refused; D7 applies to the sets it accepts. `validateModel()` in this mode loads files in the order they were passed and can bind a duplicated name to another declaration; it reports no diagnostic for that difference. The guarantee of US-2 in this mode is the binding of the reads, and the guides state this limitation.

### US-3 · Refusals that keep every other resolution

The rename never changes what any reference resolves to, other than the bound references moving with their declaration, and it never writes outside the selected project's editable files.

**Acceptance.**
- The new name must be one token (field `newName`). A built-in icon name is refused (field `newName`). A name already declared by any custom declaration in any loaded file, of any project, is refused (field `newName`).
- An icon reference with the new name that is dangling before the write, in any loaded file of any project, would become bound to the renamed declaration; the call is refused on `newName` with that reference's project and location.
- The selected declaration must be in an editable file (field `address` or `file`, as `removeLibraryIcon`).
- On a real name change, a bound reference in a file the selected project cannot edit, including a file of another project or a shared file, refuses the call on the selector field (`address` when the selector is an address, otherwise `name`). Nothing is written.
- Every edited file must parse after the write, as for every released write. A syntax error in an edited file, the declaration's file or a file of a bound reference, including one that was already there, refuses the call on the selector field.
- A selector that matches no current custom declaration, or matches more than one, is refused on the selector field. An address that passed the input shape check (US-4), which requires the kind `icon`, and matches no current custom declaration (stale, issued for another project or for another file content) is refused on `address`, under the released source-address rules.
- **Related locations.** Both reference refusals (non-editable bound reference, dangling capture) report every offending reference once, as one related location with its file, line, column, range and the project that the workspace lists first among the projects containing its file, as `removeLibraryIcon` does; several references in one file are reported separately. The SDK error carries each location with its range; `apply` and the CLI print the same locations, one line each, in the released form of `removeLibraryIcon` (project, file, line and column).
- **Binding verification.** After the edits are staged, any icon reference whose binding would differ from INV-1 refuses the call on the selector field; a reference that changes binding because the new name captures it is reported on `newName` as above.
- **Related locations of every reference refusal** (non-editable bound reference, dangling capture, binding verification) follow the same rule: one location per physical reference, with the coordinates of the source before the call, since a refused call leaves the source unchanged.
- **Order of checks.** A call is checked in this order and refused at the first failure: input shape (presence and types of the fields and the address shape, US-4); selector match; editability of the declaration's file; same name (US-4, success); new-name token (its content: one token, no surrounding whitespace or comment); built-in name; declared name; editability of the bound references' files; dangling capture; parse and binding verification of the edited files. In `apply` the shape of every operation is checked before the first operation runs, as for every released operation.

### US-4 · No-op, atomicity, addresses and inputs

**Acceptance.**
- A new name equal to the declaration's current name returns `changedFiles: []` once the selector has matched exactly one current custom declaration in an editable file. No source changes, no address becomes stale, the reads report the same declarations, bindings and addresses as before (for a shadowed declaration `getLibraryIcon` still returns the first declaration of the name), and the later checks of US-3 do not run, including the editability of bound references: a same-name call succeeds even when a bound reference lies in another project's file. A declaration in a non-editable file is refused before the same-name check.
- A refused call publishes nothing: no source changes, every address stays current, and the CLI and `apply` write nothing, neither in place nor to a separate output, and print no success line.
- A successful call, the no-op included, is published by the released output rules: in place only changed files are written, while a separate output receives the project's editable files as for any other successful operation. A failure of the physical file write after a successful operation keeps the released behaviour; no atomicity beyond 0.24.0 is promised for it.
- Addresses follow the released source-address rules. An address issued by this mutator carries the revision of its file: after a rename the addresses it issued for the declaration's file and for every file with a rewritten reference are stale, and stay stale even if a later operation restores the same bytes. An address without a revision or issued by another mutator instance (for example printed by an earlier CLI run) matches by project, file, range and content: it is refused while the content differs and matches again once the exact bytes are restored. Addresses of unchanged files stay current.
- Later operations of a batch see the new name: a later write may use the new name as an icon value, and the old name is accepted only where it still resolves (a later declaration or a built-in of the same name).
- Malformed input is refused by the shape check on its field in every transport: an address together with `name` or `file` on `address`; an address of the wrong shape on its nested field, including an address of another kind such as one from `listImports` on `address.kind`, as `apply` and the CLI already report it for `removeLibraryIcon`; a non-string `name` or `file` on that field; a missing or non-string `newName` on `newName`. An empty `name` or `newName` counts as missing, as the released required-string rule of `apply` treats it. The fields are checked in one order on every surface: the selector fields first, then `newName`, so an input with several defects is refused on the same field in the SDK, `apply` and the CLI. A non-empty string `newName` whose content is not one token, including leading or trailing whitespace or a comment, is refused on `newName` by the token check, at its place in the order of checks.

### US-5 · Transports, reads, guides and matrix

**Acceptance.**
- The SDK operation, the `apply` operation `renameLibraryIcon` and the standalone CLI command `rename-library-icon` accept the same selector and new name, write the same text and refuse on the same fields (INV-5). The CLI command takes the selector as `remove-library-icon` does and the new name as other CLI rename commands do. In text mode the standalone command and each `apply` operation report success, the no-op included, with one line naming the old and the new name, and `apply` adds its released batch summary; with `--json` the standalone command prints the SDK result in the released JSON envelope.
- README, the model and library guides, the batch mutation and CLI guides document the operation, its selector, the binding rule, the refusals, the no-op and its derived effects: values LikeC4 derives from an icon name, such as technology inferred from an icon when the project enables it, follow the new name by the usual rules, while an authored technology and all text outside the rewritten names stay. The changelog records the operation under lc4m-15.74.
- The coverage matrix `LibIcon` row marks update as supported and names the operation; its "pending" note is removed. The `IconProperty` row and its `libicon` subrow state that a rename rewrites bound library icon references. `npm run lint` passes the matrix check.

## Architecture overview

### Load-bearing decisions

| # | Decision | Source |
|---|---|---|
| D1 | A new operation `renameLibraryIcon(selector, newName)` with `removeLibraryIcon`'s selector, returning `{ changedFiles }`; CLI `rename-library-icon`; `apply` op `renameLibraryIcon` | Q1 |
| D2 | The references rewritten are exactly those bound to the selected physical declaration, in every file; a bound reference in a non-editable file refuses the whole call | Q2 |
| D3 | The new name is one token, not built-in, not declared anywhere in the workspace, and must not capture a dangling reference anywhere in the workspace | Q3 |
| D4 | Duplicates are allowed; the physical binding decides, a shadowed declaration changes only its name, a later duplicate survives | Q4 |
| D5 | The same name is a no-op after selector and editability checks | Q5 |
| D6 | A custom declaration that shadows a built-in may be renamed; built-ins are never selectable or a target name | Q6 |
| D7 | The library icon index orders files by LikeC4's source order in both modes; reads, the removal protection and the rename share its binding, which equals LikeC4's project validation | lead, from US-2 and Q4 |

### Component boundaries

The change stays in the library icon write path: the declaration and reference edit computation, the icon operations of the mutator, the operation descriptors of `apply` and the CLI, and the guides, plus the declaration order of the icon index (D7). The binding checks compare the bindings of every icon reference before and after the staged edits (INV-1); the released removal compares only the references of the removed name.

### Data flow

A call validates its inputs, selects the declaration from the current reads, collects its bound references, refuses on any check of US-3, computes the text edits of every affected file, stages them, verifies the bindings of every icon reference of the workspace after the edits, and only then publishes the files. A refusal discards the staged text.

### Key invariants

- **INV-1 · Binding preservation.** For every icon reference in every loaded file, of every project: a bound reference is, after the write, written with the new name and bound to the renamed declaration; every other reference keeps its written name and its binding (the same declaration, the same built-in, or dangling). A violation refuses the call with the reference's project and location.
- **INV-2 · Name validity.** After a write that changes the name, the new name is one token, no other custom declaration and no built-in icon has it.
- **INV-3 · Editable scope.** A write edits only editable files of the selected project.
- **INV-4 · Minimal text.** A write changes only the selected declaration's name and the names of bound references. Every other byte of every file stays.
- **INV-5 · Transport parity.** The SDK, `apply` and the CLI accept the same inputs, produce the same text and refuse on the same fields.
- **INV-6 · Released behaviour.** The icon reads, `addLibraryIcon`, `removeLibraryIcon`, the icon value checks of other writes and every other write behave as in 0.24.0, except for files whose names the released icon index ordered differently from LikeC4's source order: there duplicate declarations bind as LikeC4 binds them, the removal protection follows that binding, and the icon lists follow that order (D7, US-2); in a workspace project on a POSIX host, a pair of file names the released icon index refused as one path is read as two files; the order of declarations and references within one file and the admission of file names without a workspace project are unchanged.
- **INV-7 · Atomicity.** A refused call, or an `apply` batch with a refused operation, publishes nothing.

### Integration points and contracts

| Surface | Change |
|---|---|
| `renameLibraryIcon(selector, newName)` | new; selector `{ address }` or `{ name, file? }` as `removeLibraryIcon`; returns `{ changedFiles }` |
| `apply` | op `renameLibraryIcon` with `address` or `name`/`file`, and `newName` |
| CLI | `rename-library-icon` with the selector flags of `remove-library-icon` and the new name |
| Errors | `InvalidWriteError` on `address` (and its nested keys), `name`, `file`, `newName`; a non-editable bound reference, a syntax refusal and a binding verification refusal are on the selector field, a capture refusal is on `newName`; reference refusals carry related locations as US-3 defines |
| Exports | the selector type of the new operation is exported with the other icon types |

### Significant non-functional constraints

The write is a synchronous in-memory edit like the released ones. No new dependency, file format or persisted state.

### Rejected alternatives

- `updateLibraryIcon(selector, { name })` (Q1): the declaration has only a name to change, so a patch object adds nothing.
- Rewriting only the bound references in editable files (Q2): references in other projects would silently resolve to another declaration, a built-in or nothing.
- Allowing the new name to capture a dangling reference (Q3): it silently changes the meaning of a reference the caller did not select.
- Refusing any rename while the old name has duplicates (Q4): the address already makes the selection unambiguous.
- Refusing a same-name call (Q5): an identical request is idempotent, as `updateImport` with an identical patch.

## API surface (collected from the code)

| Operation | Today | After |
|---|---|---|
| `listLibraryIcons({ kind? })` | custom declarations with address, then built-ins | unchanged, except the source order (D7) |
| `getLibraryIcon(name)` | the binding of a name | unchanged, except the source order (D7) |
| `listLibraryIconUses({ name?, file? })` | authored icon references with binding | unchanged, except the source order (D7) |
| `addLibraryIcon({ name, file? })` | add a declaration; refuses built-in and declared names | unchanged |
| `removeLibraryIcon(selector)` | remove a declaration; protects surviving bindings across projects | unchanged rule; bindings by the source order (D7) |
| `renameLibraryIcon(selector, newName)` | — | new (US-1 to US-4) |
| `apply`: `addLibraryIcon`, `removeLibraryIcon` | as the SDK | as the SDK; `renameLibraryIcon` added |
| CLI: `list-library-icons`, `get-library-icon`, `list-library-icon-uses`, `add-library-icon`, `remove-library-icon` | as the SDK | as the SDK; `rename-library-icon` added |

## Data, entities, migrations

No persisted data. The operation edits source text only. No migration.

## Constraints

- **Security and visibility.** The operation reads every loaded file for the binding checks, as the released removal does, and writes only editable files of the selected project.
- **Performance.** One rename costs one index of the workspace before and one after the staged edits, the same order as the released removal.
- **Observability.** No logs or metrics; refusals carry their field and related locations.

## Edge cases, failures, concurrency

- Several `likec4lib` blocks in one file, or the same name declared twice in one file: the address selects one declaration; the first in source order is the binding one.
- Duplicate declarations in `app/a/z.c4` and `app/a\a.c4` on a POSIX host: `app/a/z.c4` is first by source order; the reads and the rename bind to it, as LikeC4 does.
- A shared file read by two projects holds a bound reference: one related location, reported with the first project listing that file.
- Technology inference from icons is enabled and an element relies on it: after renaming `tech:team-cache` to `bootstrap:team-cache` the inferred technology follows the new name by LikeC4's rules.
- The selected declaration is the only one of a block: the block stays, with the new name.
- A bound reference written in a `with` body of a view rule, a global style or a deployment node: rewritten like any other bound reference.
- A file that holds both the declaration and bound references: one changed file, reported once.
- A file of another project uses an icon that the selected project declares: that reference is bound through the global icon scope, so the rename is refused (US-3).
- Renaming to a name a later operation of the same batch declares: the later `addLibraryIcon` is refused by its released check.
- Renaming back and forth within one batch: each call is checked against the state the previous one left.
- The selected declaration's file has an unrelated syntax error: refused (US-3).
- Concurrency: the mutator is a synchronous in-memory model; a stale address after another write is refused by the released address rules.

## Success criteria

Source of truth: the scenario acceptance above; this list is secondary.

- SC-001 · A rename of a declaration with bound references in two files of the selected project changes exactly the declaration and those references, byte for byte elsewhere, and the reads report the new name and bindings.
- SC-002 · With a duplicate later declaration of the old name, the rename of the first leaves the later one in place and no reference changes binding other than the rewritten ones; the rename of a shadowed declaration changes only its own name. With duplicates whose file names contain a literal backslash on a POSIX host, the reads, the removal protection and the rename bind to the declaration LikeC4's project validation binds to, the removal outcomes of US-2 hold in all three transports, and the edited workspace validates with the same bindings. Without a workspace project, the binding does not depend on the order in which files were passed. In one file with `model`, `deployment`, `model` blocks, and in one with `deployment`, `model`, `deployment` blocks, `listLibraryIconUses` and `list-library-icon-uses --json` keep the order of 0.24.0 (model, model, deployment and deployment, deployment, model uses respectively).
- SC-003 · A custom declaration that shadows a built-in is renamed with its bound references, which then resolve to the renamed declaration.
- SC-004 · Each refusal of US-3 and US-4 is reported on its field, in the order of checks, with related locations and project where US-3 names them, and writes nothing: invalid token, built-in name, declared name, dangling capture, non-editable declaration, bound reference in another project's or a shared file, syntax error in the declaration's file and in a reference's file, unmatched or ambiguous selector, a name selector that matches a built-in only, a stale address, an address issued for another project, an import address (on `address.kind`), malformed input with nested fields.
- SC-005 · A same-name call returns `changedFiles: []` and leaves addresses current, also when a bound reference lies in another project's file; with a separate output it publishes the editable files as any successful operation. A same-name call on a shadowed declaration leaves both declarations, both addresses and the binding to the first unchanged.
- SC-006 · The SDK, `apply` and the CLI produce the same text and the same refusal fields for the same inputs, including inputs with several defects and an empty `name` or `newName`; a refused `apply` batch writes neither in place nor to a separate output and prints no success line.
- SC-007 · Later operations of a batch see the new name. An address this mutator issued for a changed file is refused after the rename, also after a later operation restores the bytes; an address from an earlier CLI run is refused while the content differs and accepted again once the bytes are restored; an address of an unchanged file stays usable.
- SC-008 · README, guides, changelog and the matrix rows describe the operation, and `npm run lint` passes.

## Clarifications

- Q1 → `renameLibraryIcon({ address } | { name, file? }, newName)` → `{ changedFiles }`; CLI `rename-library-icon`; `apply` op `renameLibraryIcon`.
- Q2 → every `IconProperty.libicon` reference bound to the physically selected declaration is rewritten; the declaration or any such reference in a non-editable file refuses the call atomically, with the reference's project and location; other references keep their bindings.
- Q3 → the new name is one `LIB_ICON` token by the existing validator; on a real change a built-in name, any existing custom declaration of that name and capture of a previously dangling reference in any project are refused; the global scope requires a workspace-wide check.
- Q4 → duplicates are allowed; an ambiguous selection needs the address; a shadowed declaration changes only its name; renaming the first rewrites all references bound to it and keeps a later duplicate.
- Q5 → the same name after selector and editability checks returns `{ changedFiles: [] }`, with no write and no name-availability check.
- Q6 → a custom declaration with a built-in name may be renamed with its bound references; a built-in icon is neither selectable nor a valid new name.
- Q7 → a successful no-op follows the released output contract: a separate `--output` receives all editable files of the project in their final state, in place nothing is written; in a composite `apply` the separate output receives the result of the whole batch; `changedFiles` stays `[]` and source revisions do not change.
- **Testing.** Unit tests (Vitest) through Progon: `progon likec4-mutator unit`, narrow with a file, directory or `-t` after `--`; CLI scenarios run as subprocess tests. Mutation (StrykerJS) at the end on the source diff of this run. `npm run build` and `npm run lint` (types of sources and tests, matrix against grammar). Integration, e2e and container smoke are not provided by the project.

## Open questions

None.

## Decomposition preview

1. Rename edit computation for a declaration and its bound references.
2. The mutator operation with selection, name checks, editability, binding verification and no-op.
3. `apply` operation and CLI command with transport parity.
4. Documentation: README, guides, changelog, coverage matrix.
5. Tests across SDK, `apply` and CLI.

## Known residuals

- `validateModel()` without a workspace project loads files in the order they were passed, not in source order, and can bind a duplicated icon name differently from the reads; it is pre-existing and out of scope (US-2). Class: discovered limitation · carrier: lc4m-69 (discovered from lc4m-15.74) and the guides' note of US-2.
- ОСТ-spec-1 · MAJOR · the round 3 fixes of the specification (US-1 postconditions only on a real change; US-2 order within a file kept as in 0.24.0 and only the relative order of files changes; flat admission of file names unchanged; US-4 same-name reads unchanged; INV-6; SC-002; SC-005) were not re-read by a specification critic. Class: owner round limit · carrier: plan critique round 1.

## FOR-PLAN backlog

- Empty `newName`: the shared required-string check (`src/mutations-file.ts` `requireString`) treats `""` as missing, so in `apply` it is a shape refusal before the first operation runs; the plan keeps this released behaviour and tests it (critic r3 [FOR-PLAN]).
