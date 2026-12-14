# Addressed edits of existing imports

**Task** lc4m-67 (batch lc4m-15.72, lc4m-15.73) · **Base** 0.24.0 (5f1a099) · **Status** READY-FOR-PLANNING (owner's limit) · **Date** 2026-12-14
**Affects** rebaseandpanic/likec4-mutator (SDK, standalone CLI, `apply` batch, README, guides, coverage matrix) · **Type** feature · **Based on** the released import reads and writes (`listImports`, `addImport`, `removeImport`) and the project-aware write checks shared by every write.

## Problem and goal

The import reads report every written import occurrence with its provider, root name, form and source address. The writes stop short of two edits.

- `addImport` appends to an existing declaration only when it is braced (`import { a } from 'p'`). A bare declaration (`import a from 'p'`, `import a, b from 'p'`) is never extended: the new root always gets a separate declaration. A caller who keeps imports in bare lists cannot add a root to one.
- No write changes an existing occurrence. Pointing an import at another provider or at another root of the same provider means `removeImport` followed by `addImport`, and `removeImport` refuses an occurrence that live references use, so the change cannot be made at all while the model uses the import.

The goal is an explicit append to any declaration chosen by address (lc4m-15.72) and an atomic replacement of one occurrence's provider and/or root with a fixed policy for the references that use it (lc4m-15.73), with the same behaviour in the SDK, the standalone CLI and `apply`, and no change to the released behaviour of the existing calls.

## Scope

**In scope.**
- An optional occurrence address on `addImport` that selects the declaration to extend, in either form, including a declaration of one item. (US-1)
- A new operation that replaces the provider, the root name, or both, of one selected import occurrence. (US-2, US-3, US-4)
- The same operations in the standalone CLI and in `apply`. (US-5)
- README, the guides (model, library, batch mutations, CLI), the changelog and the grammar coverage matrix rows `ImportsFromPoject`, `ImportsFromPoject › { a, b } / bare list` and `Imported`. (US-5)

**Out of scope.**
- Changing the form of a declaration (bare to braced or back), merging or sorting declarations, or rewriting any import the call does not select.
- Rewriting references when a root name changes: the written spelling of every reference stays as it is (decision Q4). A rename of written references is a separate operation.
- Moving an occurrence to another file or another position than the ones US-3 defines.
- Writes to files the selected project cannot edit, including files another project reads through its include configuration, and imports of providers in their own files. Write access follows the released ownership rules unchanged.
- Changes to the computed content of views that follows from a new provider: an element a view includes through a predicate such as `include *` now comes from the new provider. Only written references are checked (INV-3a, INV-3b).
- Changes to `listImports` output, `removeImport`, and `addImport` calls without the new field.

**Deliberately deferred.** None.

## Terms

- **Declaration** — one `import … from '<provider>'` statement. **Braced** form: the names are inside `{ }`. **Bare** form: the names are written without braces; a declaration with one bare name is a bare list of one item. The released reads report the braced form as `list` and the bare form as `single`; this contract keeps that reporting. A declaration can carry two optional terminators: `;` after its name list (inside the braces in the braced form) and `;` after the provider.
- **Occurrence** — one written name of a declaration, as `listImports` reports it, with its source address.
- **Provider** — the project a declaration names; **root** — the provider's top-level model element an occurrence names.
- **Interpretation** — the model of one loaded project. The occurrence's file is editable only in the selected project, and the released ownership rules give an editable file exactly one reading project, so the write changes one interpretation: the selected project's. A file other projects read is never editable (Scope).
- **Import-item reference** — the written name of an import occurrence itself, as a reference to the provider's root. It is the subject of the write, not a reference that uses the import: its new target is decided by the membership checks (INV-2), and the reference policies (INV-3a, INV-3b) apply to every other written reference, including the names of other import occurrences.
- **Binding of a reference** — the import occurrence a resolved reference reaches, as the reads report it. A reference is bound to an occurrence when its resolution goes through that occurrence, wherever the reference is written: directly in the occurrence's file, through the scope of a view of an imported element (`view of remote { include api }`, including views that inherit that scope through `extends` from another file), or through a deployment instance of an imported element (`instanceOf remote`, then `deployed.api` in another file).
- **Relative path** — for a reference bound to an occurrence, the part of its fully resolved logical target below the occurrence's root (`@p.remote.backend.api` has the relative path `backend.api`, whether the reference is written `remote.backend.api` or the shortened `remote.api`). The root itself has an empty relative path. A deployment reference resolves to a named deployment instance and that instance's logical element; the instance is part of its target identity, and the relative path applies to the logical element.
- **Live reference** — a reference of the interpretation, other than the selected import-item reference, that resolves before the write.
- **Visible local name** — a name the file resolves before its imports: a name of the file's document scope or a top-level model element of the selected project. A local name shadows an import of the same name.

## Scenarios and acceptance

### US-1 · Append a root to an addressed declaration · lc4m-15.72

The caller adds a root to an existing declaration by giving `into`, the address of any occurrence of that declaration as `listImports` reports it, together with the provider `project` and the root `name`.

**Acceptance.**
- The new name becomes the last item of the addressed declaration's name list: after the last item and before the list's `;` when there is one. A bare declaration stays bare (`import a from 'p'` becomes `import a, b from 'p'`; `import a /* keep */; from 'p';` becomes `import a /* keep */, b; from 'p';`); a braced one stays braced and gets the text the released braced append gives. Every other byte of the file, including the declaration's other items, comments and both terminators, is unchanged apart from the separator the new item needs; the declaration stays one declaration.
- `listImports` reads back the declaration with its previous items in order followed by the new one, and the new item resolves to `@<project>.<name>`.
- The declaration and its file come from `into`. `project` must equal the declaration's written provider (field `project`). An explicit `file` must name the same file (field `file`). `form` together with `into` is rejected (field `form`).
- `into` must be an import occurrence address of the selected project that matches a current occurrence under the released source-address rules, in an editable file (field `into`); a stale, foreign or non-import address is rejected.
- The membership checks of the released `addImport` apply unchanged (INV-2). References follow INV-3a: a reference that did not resolve before and now resolves through the new occurrence is allowed, as with the released `addImport`; a reference bound to a local name by ordinary precedence keeps that binding; a reference that resolved before and would resolve to another target, or to the same target through another import occurrence, after the append is refused with its project and location, on `into` (decision D8). This includes a reference inside a view of the new root (`view of b { include api }`) that resolved to a local `api` and would now resolve to `@p.b.api`, and a reference in a view that inherits the new root's scope through `extends` and reached the same element through its own file's import.
- A declaration whose name list the parser only partially recovered, so that the place of the new item cannot be determined, is rejected on `into`. The whole edited file must parse after the append, as for every released write; a syntax error anywhere in it, including one that was already there outside the declaration, refuses the append on `into`.

**Current / Expected / Unchanged.** Current: without braces a new root always gets a new declaration. Expected: with `into` it joins the addressed declaration in its form. Unchanged: every call without `into` chooses its declaration and behaves exactly as before (INV-5).

### US-2 · Replace an occurrence's root · lc4m-15.73

The caller selects one occurrence with the selector `removeImport` accepts (an address alone, or the written provider, the name and an optional file, matching exactly one occurrence) and gives a patch whose `name` differs from the occurrence's name. Whether a patch changes the root or the provider is decided by the values that differ from the occurrence's current ones; a value equal to the current one is no change.

**Acceptance.**
- When only the name changes, the written name token of the occurrence is replaced in place in either form and in a declaration of any length; the rest of the file is unchanged.
- Whenever the name changes, alone or together with the provider: the new name must be a unique root of the resulting provider (field `patch.name`), must not already be written as another import name in the file (field `patch.name`), and must not equal a visible local name (field `patch.name`).
- Whenever the name changes, no live reference may be bound to the occurrence (INV-3b): a reference written with the old root name would no longer reach it. The refusal is on `patch.name` and names the reference's project and source location.
- Renaming one of two occurrences that share a name is allowed when no reference starts resolving through the remaining one (INV-3b); this repairs a duplicate.
- After the write the occurrence resolves to `@<provider>.<new name>`.

### US-3 · Replace an occurrence's provider · lc4m-15.73

The patch gives a `project` that differs from the occurrence's provider, with or without a changed `name` (a changed name adds every check of US-2).

**Acceptance.**
- The resulting provider must be another loaded project than the selected one (field `patch.project`); the resulting root (the changed name, or the current one) must be a unique root of it (field `patch.name` when the name changes, `patch.project` otherwise).
- When the name does not change, the occurrence's name must be written only once among the file's imports (INV-2); a provider change of one of two occurrences that share a name is refused on `patch.project`. The duplicate is repaired by a name change (US-2).
- An occurrence whose current target does not resolve (an unknown provider or root) can be replaced; its import-item reference gets the new target by the membership checks, and every other reference follows INV-3b.
- In a declaration of one item the provider clause is rewritten in place; the declaration keeps its form, its comments and both terminators.
- In a declaration of several items the occurrence leaves the declaration as `removeImport` removes an item, and a new, syntactically complete declaration with the resulting name and provider, in the same form (braced or bare) and without terminators, is written on its own line directly after the original declaration. Its place is fixed by the text after the original declaration's end (its provider and, when present, its terminator) on the same line. Line breaks the write inserts use the file's line ending, the one of its first line break, and `\n` when the file has none.
  - Only whitespace and comments that end on that line follow: they stay on the original declaration's line, and the new declaration is inserted after that line's line break. When that line is the file's last line and has no line break, a line break is added before the new declaration and the file still ends without one. `import a, b from 'p'; // keep` (no final line break), moving `b` to `q`, becomes `import a from 'p'; // keep` + line break + `import b from 'q'`.
  - Another top-level construct follows: a line break and the new declaration are inserted directly after the original declaration's end, the whitespace between that end and the construct is replaced by one line break, and the construct and the rest of the line follow unchanged. `import a, b from 'p'; import c from 'r'; // c` becomes three lines: `import a from 'p';`, `import b from 'q'`, `import c from 'r'; // c`.
  - A comment that continues onto later lines follows, possibly after comments that end on that line: the comments that end on the line stay after the original declaration; a line break and the new declaration are inserted after the last of them (directly after the original declaration's end when there is none), and the continuing comment, with the whitespace before it, follows the new declaration unchanged. `import a, b from 'p' /* long` + line break + `comment */` becomes `import a from 'p'` + line break + `import b from 'q' /* long` + line break + `comment */`; `import a, b from 'p' /* keep */ /* long` + line break + `comment */` becomes `import a from 'p' /* keep */` + line break + `import b from 'q' /* long` + line break + `comment */`.
- The original declaration keeps its other items in order, its form, both terminators when present, and every comment inside it, including comments next to the moved item, and a comment that ends on its last line stays on that line. Every construct after it keeps its order and text.
- When the boundary of the selected name, of the name list or of the provider clause cannot be determined in recovered syntax, the replacement is refused on the selector field (`address`, or `name` for the field selector), as `removeImport` refuses an item it cannot remove. The whole edited file must parse after the replacement; a syntax error anywhere in it, including one already there, refuses the replacement on the same field. A syntactically complete occurrence whose target does not resolve is not a syntax failure.
- When the name does not change, every live reference bound to the occurrence keeps its spelling and, after the write, is bound to the replaced occurrence with the same relative path, so that its logical target is `@<new provider>.<root>.<relative path>` (INV-3b); a deployment reference keeps its deployment instance and gets that logical element. A reference whose relative path does not exist under the new root, whose shortened spelling now resolves to another branch, that becomes ambiguous, or that is bound to another occurrence or to a local name after the write is refused on `patch.project` with its project and location. A shortened spelling whose full relative path is the same under the new provider is accepted.
- A provider change must not change the set of written relationships that an unchanged `extend` relationship block of the interpretation applies to: an `extend` in another file whose endpoints keep their bindings, while a relationship written through the replaced occurrence now resolves to other endpoints, would lose or gain that block's contribution. Such a loss or gain is refused on `patch.project` with the location of the `extend` block (decision D9).
- The selected project must accept the resulting occurrence: the provider rules above are LikeC4's own (the provider exists and is not the reading project).
- A shadowed occurrence (its name equals a visible local name, so no reference is bound to it) can change provider; the references bound to the local name keep it.

### US-4 · No-op, atomicity, addresses and inputs · lc4m-15.73

**Acceptance.**
- A valid selector with an empty patch, or with values equal to the occurrence's current provider and name, changes nothing and returns `changedFiles: []`. The selector is still validated.
- A missing patch, a patch that is not an object (including `null` and arrays), an unknown patch key, and a patch value that is not a string are rejected before any check of the model: on `patch` for the container, on `patch.<key>` for a key.
- The checks run in two phases and the first failure is reported. On the CLI each JSON flag is decoded first, and a flag that is not valid JSON is refused on that flag before any other check.
  - Shape, before the model is read. `updateImport`: the selector (an address of another kind or a malformed nested key on the nested field, as `removeImport` reports `address.kind`; a missing or mistyped `project`, `name` or `file` on that field; an address together with field selectors on `address`), then the patch. `addImport` with `into`: `project`, then `name`, then the shape of `into` (an icon or other non-import address on `into.kind`, a malformed nested key on that key), then `file` given for another file than `into` names (`file`), then `form` (`form`).
  - Model, in this order: no bound project (`address` or `name` for `updateImport`, `into` for the append); selection (a well-formed address with no current match on `address` or `into`; no match or several matches for the field selector on `name`); a read-only file (`address` or `into` for an address, `file` for the field selector, as `removeImport` reports it); the provider match of `into` (`project`); membership; syntax of the edited file; references.
  - With a stale address and a malformed patch the patch is reported.
- Any refusal leaves every source unchanged. A successful write changes the occurrence's file only and returns it in `changedFiles`.
- Addresses follow the released source-address rules unchanged: an address issued by this mutator carries the revision of its file and is current only at that revision; an address from another instance or without a revision matches by the file's content, so it matches again when the file's text is restored exactly. A write to another file leaves an address usable; a no-op does not change the revision.
- In `apply` the operations run in order on one model, and a refusal of any operation publishes nothing: an operation whose address no longer matches because an earlier operation of the same batch changed its file's text is refused on its indexed field (`mutations[i].address` or `mutations[i].into`), and the batch ends without publishing the earlier operations and without success lines. Errors of writing the output keep their released behaviour, including what the batch guide documents for a failed physical write.
- Selection failures (no bound project, no match, several matches, read-only file) are refused as `removeImport` refuses them, on the selector fields.

### US-5 · Transports, reads, guides and matrix · lc4m-15.72, lc4m-15.73

**Acceptance.**
- `apply` accepts `into` on `addImport` and a new `updateImport` operation with the selector fields of `removeImport` and a `patch` object; the standalone CLI offers `--into <json>` on `add-import` and a new `update-import` command with the selector flags of `remove-import` and `--patch <json>`.
- The three surfaces report the same field: `into` / `mutations[i].into` / `--into`; `patch.project` / `mutations[i].patch.project` / `--patch` with the nested key; and so on for every field, as the released transports map nested fields of JSON arguments. A nested shape error of `into` names the nested key, as `address` does for `removeImport`.
- `into.file` and `address.file` given with the host path separator on the CLI are accepted as `address.file` is for `remove-import`. An address printed by `list-imports --json` is accepted unchanged by `add-import --into`, `update-import --address`, and the `apply` operations.
- After a successful write `listImports` reports the changed occurrence, and `importedFrom` of an element reached through it names the new provider and that occurrence. The other contributing occurrences keep their provider, name and file, with current ranges and addresses (an address in the edited file changes with its content). An element whose last contributing occurrence moved to another provider is no longer reported as imported from the old one; an element still reached through another occurrence keeps it.
- README and the guides describe `into`, the replacement, the reference policy and the refusals; the changelog lists both changes under lc4m-15.72 and lc4m-15.73.
- The coverage matrix rows `ImportsFromPoject`, `ImportsFromPoject › { a, b } / bare list` and `Imported` report Add and Update for the new behaviour with their limits, and `npm run lint` passes the grammar coverage check.

## Architecture overview

### Load-bearing decisions

| # | Decision | Source |
|---|---|---|
| D1 | The append target is chosen by an occurrence address, not by form or by a changed default | Q1 |
| D2 | A one-item bare declaration is a bare list and can be extended | Q2 |
| D3 | Replacement is a separate operation with `removeImport`'s selector and a `{ project?, name? }` patch | Q3 |
| D4 | References keep their spelling; targets may change only through the replaced occurrence, with the same relative path of the full target identity | Q4 |
| D5 | The replacement's binding checks cover every reference of the affected interpretation, wherever it is written, and refuse capture of references the occurrence did not bind | Q5 |
| D6 | A provider change of one item of a longer list writes a new declaration directly after the original, in the same form | Q6 |
| D7 | The selected import-item reference is the subject of the write and follows the membership checks; the reference policies cover every other reference | Q4, Q5 |
| D8 | The append with `into` allows activation of unresolved references, as the released `addImport`, and refuses a change of the target or of the import occurrence of a reference that resolved before; `addImport` without `into` keeps its released checks | Q1, Q5 |
| D9 | A provider change keeps the set of written relationships every unchanged `extend` relationship block applies to; a loss or gain is refused | Q5 |

### Component boundaries

The change stays in the import write path: the declaration edit computation, the import operations of the project-bound mutator, the operation descriptors of `apply` and the CLI, and the guides. The reference reads are reused. The project-aware write verification keeps its policy for every other write; the replacement applies INV-3b in its place for the references it may retarget.

### Data flow

A call validates its inputs, selects the declaration or occurrence from the current reads, computes the text edits of one file, stages them, verifies the affected interpretation, and only then publishes the file. A refusal discards the staged text.

### Key invariants

- **INV-1 · No canonicalization.** A write changes only the selected declaration and, for US-3 on a longer list, inserts one new declaration after it. Every other declaration, comment and blank line of the file keeps its bytes.
- **INV-2 · Membership.** Every new or changed occurrence names a loaded provider other than the selected project, and a unique root of that provider; its name is written once among the file's imports, whether or not the write changes the name; the file is editable; after the write the occurrence resolves to the provider's root. These are the released `addImport` checks.
- **INV-3a · Append references.** In the affected interpretation, for every reference other than the new import-item reference: a reference resolved before keeps its target and binding; a reference that did not resolve before may start resolving through the new occurrence. A violation is refused on `into` with the reference's project and location.
- **INV-3b · Replacement references.** In the affected interpretation, for every reference other than the selected import-item reference, wherever it is written: a reference bound to the selected occurrence before the write is bound to the replaced occurrence after it, with the same relative path, and its target identity changes only by the provider (a deployment target keeps its instance); every other reference keeps its target and binding, and a reference that did not resolve before, or was ambiguous, still does not resolve. The set of written relationships each unchanged `extend` relationship block applies to stays the same (D9). A violation is refused with the reference's or block's project and location. A changed name admits no bound reference (US-2).
- **INV-4 · Atomicity.** A refused call, or an `apply` batch with a refused operation, publishes nothing. Errors of the physical write of a batch's output keep the released behaviour.
- **INV-5 · Released behaviour.** `addImport` without `into`, `removeImport`, `listImports` and the reference policy of every other write behave as in 0.24.0.
- **INV-6 · Transport parity.** The SDK, `apply` and the CLI accept the same inputs, produce the same text and refuse on the same fields.
- **INV-7 · Comment preservation.** No comment of the edited file is lost or moved into another declaration.

### Integration points and contracts

| Surface | Change |
|---|---|
| `addImport(options)` | optional `into: SourceAddress` (kind `import`); `form` with `into` refused |
| `updateImport(selector, patch)` | new; selector as `removeImport`; patch `{ project?: string, name?: string }`; returns `{ changedFiles }` |
| `apply` | `addImport.into`; op `updateImport` with `address` or `project`/`name`/`file`, and `patch` |
| CLI | `add-import --into <json>`; `update-import` with `--address <json>` or `--provider`/`--name`/`--file`, and `--patch <json>` |
| Errors | `InvalidWriteError` with fields `into` (and its nested keys), `project`, `name`, `file`, `form`, `address` (and its nested keys), `patch`, `patch.project`, `patch.name`; reference refusals are on `into` for the append, `patch.name` when the name changes and `patch.project` otherwise, and carry related locations as `removeImport` does |

### Significant non-functional constraints

The writes are synchronous in-memory edits like the released ones. No new dependency, file format or persisted state.

### Rejected alternatives

- `form: 'append'` or a changed default for bare lists (Q1): both choose a declaration implicitly when a file has several.
- Remove plus add in one batch (Q3): the removal is refused while references use the occurrence.
- Rewriting references on a root change (Q4): widens the write to every reference of the file; a rename operation owns that.
- Merging a moved occurrence into an existing declaration of the new provider (Q6): changes a second declaration the caller did not select.
- Write access to files several projects read: contradicts the released ownership rules and is outside this scope.

## API surface (collected from the code)

| Operation | Inputs today | After |
|---|---|---|
| `listImports()` | — | unchanged |
| `addImport` | `project`, `name`, `file?`, `form?` | adds `into?` |
| `removeImport` | `address` or `project`, `name`, `file?` | unchanged |
| `updateImport` | — | new: selector of `removeImport` plus `patch` |
| `apply` op descriptors | `addImport`, `removeImport` | `addImport.into`, `updateImport` |
| CLI | `add-import`, `remove-import` | `add-import --into`, `update-import` |

## Data, entities, migrations

None. Sources are edited in place; no stored data changes.

## Constraints

- Security and visibility: writes stay within the selected project's editable files; files other projects read stay read-only.
- Performance: one verification of the affected interpretation, as for the released writes.
- Observability: none beyond the returned result and errors.

## Edge cases, failures, concurrency

- `into` and `file` name different files → refused on `file`. `into` with `form` → refused on `form`.
- `into` addresses an occurrence of another provider than `project` → refused on `project`.
- `into` is stale after an edit of its file or belongs to another project → refused on `into`; `into` is an icon address → refused on `into.kind`.
- The appended name is already written in the file (in any declaration) → refused on `name`.
- Replacement provider lacks the descendant a live reference uses (`remote.leaf` without `leaf`) → refused with the reference.
- A shortened reference `remote.api` bound to `@p.remote.backend.api`: accepted when the new provider has `remote.backend.api`; refused when its unique `api` is under another branch, even if `remote.backend.api` also exists elsewhere in it.
- A reference outside the occurrence's file bound through a view scope (including a scope inherited through `extends` from another file) or a deployment instance → checked as any reference (INV-3b); global predicates and styles, view-block styles and nested dynamic steps are written references and are checked the same way.
- An append opens the scope of a view of the new root, and a reference inside that view resolved to a local element of the same name → refused on `into` (D8).
- A declaration followed by another construct on the same line, a trailing comment continuing onto later lines, CRLF line endings, a file without a final line break → the split follows US-3's placement rule.
- An `extend` relationship block in another file applies to a relationship written through the replaced occurrence; after the change it would no longer apply, or it would start to apply to another one → refused on `patch.project` (D9).
- The edited file has a syntax error outside the selected declaration → both writes are refused (`into`, or the selector field).
- Two occurrences share a name: a provider change of one → refused on `patch.project`; a name change of one → allowed when no reference starts resolving through the other.
- An occurrence whose target does not resolve → can be replaced; its new target is checked by INV-2.
- Two files of the selected project import the same root name from different providers: replacing one occurrence changes only the references bound to it; references bound to the other file's occurrence keep their targets.
- A file another project reads through its include configuration: its imports resolve in that project, it is not editable, and both writes are refused on the selector or `into` field; its references are unchanged.
- The new name of a replacement matches a dangling reference, or one of two duplicate `remote` imports is renamed so that a previously ambiguous reference would resolve through the other → refused.
- Splitting a list that has comments between items, a comment next to the moved item, a trailing `//` comment, or both terminators → the original declaration keeps them (INV-7).
- Concurrency: none; the mutator is single-threaded and addresses follow the released revision rules.

## Success criteria

- SC-001 · An append with `into` to a bare declaration of one and of several items, with and without terminators, reads back as one bare declaration with the new last item, and every other byte of the file is unchanged. An unresolved reference may start resolving through the new item; a reference to a local element shadowing the new name keeps it; a resolved reference inside a view of the new root that would change target, or keep its target through another occurrence (an inherited view scope), is refused on `into`; a syntax error elsewhere in the file refuses the append on `into`.
- SC-002 · An append with `into` to a braced declaration gives the same text as the released braced append to that declaration.
- SC-003 · Each conflict of US-1 (`file`/`into`, `form`/`into`, provider mismatch, stale or foreign address, icon address on `into.kind`) is refused on its named field with no source change; with `file` and `form` both conflicting `file` is reported; a read-only file is refused on `into` for the append, and on `address` or `file` for the two selector forms of `updateImport`.
- SC-004 · A root replacement without bound references rewrites the name token only; with a bound reference it is refused on `patch.name` with the reference's location; a collision with an import name or a visible local name is refused on `patch.name`. The patch classes are distinguished: name only, provider only, both changed (succeeds with the checks of both), and each with the other field present but equal to the current value (treated as unchanged).
- SC-005 · A provider replacement of a one-item declaration rewrites the provider in place; of a longer list it writes a new declaration directly after the original in the same form, keeping the other items, both terminators and every comment, with exact text for: a trailing line comment, another declaration on the same line, a trailing multi-line comment, a short comment followed by a multi-line comment, CRLF, and no final line break. A shadowed occurrence changes provider and the local references keep their targets. A provider change of a duplicated name is refused on `patch.project`; an unresolved occurrence is replaced; a syntax error elsewhere in the file refuses the replacement on the selector field. The three placement cases of US-3 give exactly the texts given there, with LF and CRLF files.
- SC-006 · After a provider replacement every reference bound to the occurrence has the logical target with the same relative path under the new provider, separately for: a reference in the file; a view of the root in the file; a view inheriting that scope through `extends` from another file; a deployment reference through `instanceOf` in another file, which keeps its instance; a global predicate or style; a nested dynamic step. A missing descendant, a shortened reference moving to another branch, a capture of an unrelated, dangling or ambiguous reference, or a shift to another occurrence or a local name is refused on `patch.project`.
- SC-007 · With two files importing the same root name from different providers, a replacement in one leaves the other file's bindings unchanged; a replacement that would make an `extend` relationship block in the other file lose or gain its relationship is refused on `patch.project` with the block's location; a file another project reads through include stays unchanged and is refused for both writes.
- SC-008 · An empty or identical patch returns `changedFiles: []` with the selector validated; missing, non-object and mistyped patches are refused on `patch` or `patch.<key>`; with a stale address and a malformed patch the patch is reported; a wrong address kind is refused on the nested key and a well-formed address without a match on `address` or `into`.
- SC-009 · The SDK, `apply` and the CLI give the same text and the same refusal fields for the same inputs (for example `patch.project`, `mutations[0].patch.project`, `--patch.project`), and an address printed by `list-imports --json` round-trips into both new writes, also with the host path separator.
- SC-010 · An `apply` batch whose second operation uses an address of the file its first operation changed is refused on `mutations[1].address` for `updateImport` and on `mutations[1].into` for `addImport`, with neither the source (`--in-place`) nor a separate output (`--output`) written and no success line printed. An address printed by `list-imports --json` matches again after the batch restores the file's exact text. In the SDK an address issued by the same mutator is refused after the text is restored, and stays usable after a no-op and after a write to another file.
- SC-011 · Calls without `into`, `removeImport` and the other writes keep their released outputs (existing tests pass unchanged).
- SC-012 · `listImports` and `importedFrom` after a replacement name the new provider and the current occurrence; the other contributing occurrences keep their provider, name and file with current addresses; the old provider's element is no longer reported when its last contribution moved, and is still reported while another occurrence imports it.
- SC-013 · The three coverage rows report Add and Update with their limits, and `npm run lint` passes.

## Clarifications

- Q1 → `addImport({ project, name, file?, into })`; the declaration determines file and form; provider must match; `file` must agree; `form` with `into` refused; released checks apply; no `into` keeps the released choice.
- Q2 → a one-item bare declaration can be extended (`import a, b from 'p'`).
- Q3 → `updateImport({ address } | { project, name, file? }, { project?, name? })`, selection as `removeImport`, atomic across SDK, CLI and `apply`; empty or identical patch returns `changedFiles: []`.
- Q4 → spellings are preserved; targets change only through the selected occurrence with the same relative path; loss, ambiguity, a shift to another occurrence or a local name are refused with the location; a root name change requires no live references by the old name.
- Q5 → the new name must not equal a visible local name or another import of the file; capture of a previously unresolved or differently bound reference is refused; all interpretations touching the write are checked.
- Q6 → a new declaration directly after the original in the same form; other roots, comments and text preserved; one-item declarations change the provider in place; name-only changes stay in place.
- Decisions recorded by the coordinator in lc4m-67. The coordinator's test scenario «different bindings in several visible projections» is covered by SC-007 within the released ownership rules: an editable file has one reading project.

**Testing.** Unit tests through Progon (`progon likec4-mutator unit`, narrow `progon likec4-mutator unit -- <file>`), on the test VMs in Docker. Build `npm run build`; `npm run lint` checks sources, `tests/types` and the coverage table against the grammar. Mutation with StrykerJS (`progon likec4-mutator mutation --background`) on the final product diff. Integration, e2e, smoke and artifact contract are not provided. The test plan uses unit tests on the SDK, `apply` and the CLI, with native LikeC4 validation of the written sources.

## Open questions

None.

## Decomposition preview

1. Declaration edits: append to an addressed declaration in either form; replace a name token; rewrite a provider clause; split one occurrence into a new declaration.
2. `addImport.into`: selection, conflicts and membership.
3. `updateImport`: selection, patch validation, membership and the reference policy INV-3b.
4. Transports: `apply` and CLI.
5. README, guides, changelog and coverage matrix.

## Changelog

- 2026-12-14 · US-3 placement rule and SC-005: a tail of comments that end on the line followed by a comment continuing onto later lines keeps the short comments on the original line and inserts the new declaration before the continuing comment · why: the two placement clauses contradicted each other for a mixed tail (plan critique round 1 #3) · redo below: plan T004 body and gate, test plan rows for SC-005.

## Known residuals

Spec stage closed by the owner's limit of 3 critique rounds; the round 3 edits below were not re-critiqued.

- ОСТ-2-1 · MAJOR · лимит владельца · этап 2, круг 3 · `extend` contributions on a provider change (D9, US-3, SC-007), правка последнего круга без критики → носитель: критика плана
- ОСТ-2-2 · MAJOR · лимит владельца · этап 2, круг 3 · placement of the split declaration next to comments, another construct and the end of file (US-3, SC-005), правка последнего круга без критики → носитель: критика плана
- ОСТ-2-3 · MAJOR · лимит владельца · этап 2, круг 3 · refusal fields and their order on the three surfaces (US-4, SC-003, SC-008, SC-009), правка последнего круга без критики → носитель: критика плана
- ОСТ-2-4 · MAJOR · лимит владельца · этап 2, круг 3 · the append keeps the import occurrence of resolved references (D8, INV-3a, SC-001), правка последнего круга без критики → носитель: критика плана
- ОСТ-2-5 · MAJOR · лимит владельца · этап 2, круг 3 · syntax check of the whole edited file and its order (US-1, US-3, US-4, SC-005), правка последнего круга без критики → носитель: критика плана

## FOR-PLAN backlog

- F-1 (critic codex r1 #9) · The released contribution-reference comparison refuses any change of a protected reference's target key, which a successful US-3 produces by design, and does not refuse activation of unresolved references. The replacement needs its own verification of INV-3b while every other write keeps the released comparison.
- F-2 (critic codex r2 #2, r3 #4) · The released comparison protects only import bindings, import names and references outside the editable files; a local reference in an editable file that changes target is not protected. The append with `into` needs the INV-3a check of the target and the import occurrence of every resolved reference; `addImport` without `into` keeps the released check (D8).
- F-3 (critic codex r3 #1) · The relationship `extend` matching depends on resolved endpoints read separately from the reference catalogue; D9 needs a comparison of the relationships each `extend` block applies to before and after the replacement.
