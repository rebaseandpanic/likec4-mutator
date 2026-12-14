# Addressed edits of existing imports

**Task** lc4m-67 (batch lc4m-15.72, lc4m-15.73) · **Base** 0.24.0 (5f1a099) · **Status** draft · **Date** 2026-12-14
**Affects** rebaseandpanic/likec4-mutator (SDK, standalone CLI, `apply` batch, guides, coverage matrix) · **Type** feature · **Based on** the released import reads and writes (`listImports`, `addImport`, `removeImport`) and the project-aware write checks shared by every write.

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
- The guides (model, library, batch mutations, CLI), the changelog and the grammar coverage matrix rows `ImportsFromPoject`, `ImportsFromPoject › { a, b } / bare list` and `Imported`. (US-5)

**Out of scope.**
- Changing the form of a declaration (bare to braced or back), merging or sorting declarations, or rewriting any import the call does not select.
- Rewriting references when a root name changes: the written spelling of every reference stays as it is (decision Q4). A rename of written references is a separate operation.
- Moving an occurrence to another file or another position than the ones US-3 defines.
- Imports in files the selected project cannot edit, and imports of providers in their own files.
- Changes to the computed content of views that follows from a new provider (an element a view includes through a predicate now comes from the new provider). Only references are checked (INV-3).
- Changes to `listImports` output, `removeImport`, and `addImport` calls without the new field.

**Deliberately deferred.** None.

## Terms

- **Declaration** — one `import … from '<provider>'` statement. **Braced** form: the names are inside `{ }`. **Bare** form: the names are written without braces; a declaration with one bare name is a bare list of one item. The released reads report the braced form as `list` and the bare form as `single`; this contract keeps that reporting.
- **Occurrence** — one written name of a declaration, as `listImports` reports it, with its source address.
- **Provider** — the project a declaration names; **root** — the provider's top-level model element an occurrence names.
- **Interpretation** — one loaded project that reads the file of the occurrence. An editable file of the selected project can also be read by other projects through their include configuration; each such project resolves the file's names with its own local declarations.
- **Reference through an occurrence** — a written reference, in the occurrence's file, whose first segment the interpretation resolves to the occurrence's root. Its **relative path** is the rest of the reference after the root (empty for the root itself). References are the ones the read surfaces resolve: element, relationship, view, view-rule and deployment references alike.
- **Live reference** — a reference that resolves in an interpretation before the write.

## Scenarios and acceptance

### US-1 · Append a root to an addressed declaration · lc4m-15.72

The caller adds a root to an existing declaration by giving `into`, the current address of any occurrence of that declaration as `listImports` reports it, together with the provider `project` and the root `name`.

**Acceptance.**
- The new name becomes the last item of the addressed declaration. A bare declaration stays bare (`import a from 'p'` becomes `import a, b from 'p'`); a braced one stays braced. Every other byte of the file, including the declaration's other items, comments, separators and terminator, is unchanged apart from the separator the new item needs.
- `listImports` reads back the declaration with its previous items in order followed by the new one, and the new item resolves to `@<project>.<name>`.
- The declaration and its file come from `into`. `project` must be the declaration's written provider (field `project`). An explicit `file` must name the same file (field `file`). `form` together with `into` is rejected (field `form`).
- `into` must be a current import occurrence address of the selected project in an editable file (field `into`); a stale, foreign or non-import address is rejected as the other address-taking calls reject it.
- The membership checks of the released `addImport` apply unchanged (INV-2).
- A declaration whose list the parser only partially recovered, so that the place of the new item cannot be determined, is rejected on `file`, as the released braced append rejects a list without its closing brace.

**Current / Expected / Unchanged.** Current: without braces a new root always gets a new declaration. Expected: with `into` it joins the addressed declaration in its form. Unchanged: every call without `into` chooses its declaration exactly as before (INV-5).

### US-2 · Replace an occurrence's root · lc4m-15.73

The caller selects one occurrence with the selector `removeImport` accepts (an address alone, or the written provider, the name and an optional file, matching exactly one occurrence) and gives a patch with a new `name`.

**Acceptance.**
- The written name token of the occurrence is replaced in place in either form; the rest of the file is unchanged.
- The new name must be a unique root of the provider (field `name`) and must not already be written as another import name in the file (field `name`), as `addImport` requires. It must not equal a local name visible in the file in any interpretation that reads it (field `name`).
- No live reference through the occurrence may exist in any interpretation (INV-3): its written spelling would no longer reach the occurrence. A refusal names the reference's project and source location.
- After the write the occurrence resolves to `@<provider>.<new name>`.

### US-3 · Replace an occurrence's provider · lc4m-15.73

The patch gives a new `project`, with or without a new `name`.

**Acceptance.**
- The provider must be another loaded project than the selected one (field `project`); the resulting root (the new `name`, or the current name) must be a unique root of it (field `name`).
- In a declaration of one item the provider clause is rewritten in place; the declaration keeps its form, its comments and its terminator.
- In a declaration of several items the occurrence leaves the declaration as `removeImport` removes an item, and a new declaration with the resulting name and provider, in the same form (braced or bare), is written directly after the original declaration. The other items keep their order, the original declaration keeps its form, and no comment of the file is lost: comments next to the moved item stay in the original declaration.
- A name-only change in a declaration of several items is US-2 and stays in place.
- Every live reference through the occurrence keeps its spelling and, after the write, resolves through the replaced occurrence to `@<new provider>.<root>.<relative path>` in every interpretation that reads the file (INV-3). A reference whose relative path does not exist under the new root, that becomes ambiguous, or that resolves through another occurrence or a local name is refused with its project and location.
- The resulting occurrence must be accepted by LikeC4 in every interpretation that reads the file: a provider equal to a reading project is refused on `project`.

### US-4 · No-op, atomicity and stale addresses · lc4m-15.73

**Acceptance.**
- A valid selector with an empty patch, or with values equal to the occurrence's current provider and name, changes nothing and returns `changedFiles: []`. The selector is still validated.
- Unknown patch fields and non-string values are rejected before any check of the model (field of the patch key).
- Any refusal leaves every source unchanged. A successful write changes the occurrence's file only and returns it in `changedFiles`; addresses read from that file before the write are stale afterwards, as for every write.
- Selection failures (no bound project, no match, several matches, read-only file) are refused as `removeImport` refuses them, on the same fields.

### US-5 · Transports, guides and matrix · lc4m-15.72, lc4m-15.73

**Acceptance.**
- `apply` accepts `into` on `addImport` and a new `updateImport` operation with the selector fields of `removeImport` and a `patch` object; the standalone CLI offers `into` on `add-import` and a new `update-import` command. Refusals name the same fields as the SDK, mapped to the transport's field names as for the released import operations.
- The guides describe `into`, the replacement, the reference policy and the refusals; the changelog lists both changes under lc4m-15.72 and lc4m-15.73.
- The coverage matrix rows `ImportsFromPoject`, `ImportsFromPoject › { a, b } / bare list` and `Imported` report Add and Update for the new behaviour, and `npm run lint` passes the grammar coverage check.

## Architecture overview

### Load-bearing decisions

| # | Decision | Source |
|---|---|---|
| D1 | The append target is chosen by an occurrence address, not by form or by a changed default | Q1 |
| D2 | A one-item bare declaration is a bare list and can be extended | Q2 |
| D3 | Replacement is a separate operation with `removeImport`'s selector and a `{ project?, name? }` patch | Q3 |
| D4 | References keep their spelling; targets may change only through the replaced occurrence, with the same relative path | Q4 |
| D5 | Binding checks cover every interpretation that reads the edited file and refuse capture of references the occurrence did not bind | Q5 |
| D6 | A provider change of one item of a longer list writes a new declaration directly after the original, in the same form | Q6 |

### Component boundaries

The change stays in the import write path: the declaration edit computation, the import operations of the project-bound mutator, the operation descriptors of `apply` and the CLI, and the guides. The reference reads and the project-aware write verification are reused, not changed.

### Data flow

A call validates its inputs, selects the declaration or occurrence from the current reads, computes the text edits of one file, stages them, verifies every interpretation that reads the file, and only then publishes the file. A refusal discards the staged text.

### Key invariants

- **INV-1 · No canonicalization.** A write changes only the selected declaration and, for US-3 on a longer list, inserts one new declaration after it. Every other declaration, comment and blank line of the file keeps its bytes.
- **INV-2 · Membership.** Every new or changed occurrence names a loaded provider other than the selected project, and a unique root of that provider; its name is written once among the file's imports; the file is editable; after the write the occurrence resolves to the provider's root. These are the released `addImport` checks.
- **INV-3 · Reference policy.** In every interpretation that reads the edited file: a reference that resolved through the selected occurrence before the write resolves through the replaced occurrence after it, with the same relative path, to the new provider's element; every other reference keeps its resolution, including references that did not resolve before. A violation is refused with the reference's project and location.
- **INV-4 · Atomicity.** A call publishes all of its edits or none.
- **INV-5 · Released behaviour.** `addImport` without `into`, `removeImport` and `listImports` behave as in 0.24.0.
- **INV-6 · Transport parity.** The SDK, `apply` and the CLI accept the same inputs, produce the same text and refuse on the same fields.
- **INV-7 · Comment preservation.** No comment of the edited file is lost or moved into another declaration.

### Integration points and contracts

| Surface | Change |
|---|---|
| `addImport(options)` | optional `into: SourceAddress` (kind `import`); `form` with `into` refused |
| `updateImport(selector, patch)` | new; selector as `removeImport`; patch `{ project?: string, name?: string }`; returns `{ changedFiles }` |
| `apply` | `addImport.into`; op `updateImport` with `address` or `project`/`name`/`file`, and `patch` |
| CLI | `add-import --into <json>`; `update-import` with `--address <json>` or `--provider`/`--name`/`--file`, and `--patch <json>` |
| Errors | `InvalidWriteError` with fields `into`, `project`, `name`, `file`, `form`, `address`, patch keys; reference refusals carry related locations as `removeImport` does |

### Significant non-functional constraints

The writes are synchronous in-memory edits like the released ones. No new dependency, file format or persisted state.

### Rejected alternatives

- `form: 'append'` or a changed default for bare lists (Q1): both choose a declaration implicitly when a file has several.
- Remove plus add in one batch (Q3): the removal is refused while references use the occurrence.
- Rewriting references on a root change (Q4): widens the write to every reference of the file; a rename operation owns that.
- Merging a moved occurrence into an existing declaration of the new provider (Q6): changes a second declaration the caller did not select.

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

- Security and visibility: writes stay within the selected project's editable files; read-only interpretations are checked, never edited.
- Performance: one verification of the interpretations that read the edited file, as for the released writes.
- Observability: none beyond the returned result and errors.

## Edge cases, failures, concurrency

- `into` and `file` name different files → refused on `file`. `into` with `form` → refused on `form`.
- `into` addresses an occurrence of another provider than `project` → refused on `project`.
- `into` is stale after an edit of its file, belongs to another project, or is an icon address → refused on `into`.
- The appended name is already written in the file (in any declaration) → refused on `name`.
- Replacement provider lacks a descendant a live reference uses (`remote.leaf` without `leaf`) → refused with the reference.
- The edited file is read by two projects and a local declaration of one of them shadows the import name: in that interpretation the shadowed references do not go through the occurrence and must keep their local targets; the other interpretation follows the replacement. Different outcomes are allowed when each satisfies INV-3.
- A reference that did not resolve before would start resolving through the replaced occurrence (a root name change matching a dangling reference) → refused.
- Splitting a list that has comments between items or after the moved item → comments stay in the original declaration (INV-7).
- Concurrency: none; the mutator is single-threaded and every write is checked against the current revision.

## Success criteria

- SC-001 · An append with `into` to a bare declaration of one and of several items reads back as one bare declaration with the new last item, and every other byte of the file is unchanged.
- SC-002 · An append with `into` to a braced declaration gives the same text as the released braced append to that declaration.
- SC-003 · Each conflict of US-1 (`file`/`into`, `form`/`into`, provider mismatch, stale or foreign address) is refused on its named field with no source change.
- SC-004 · A root replacement without live references rewrites the name token only; with a live reference it is refused with the reference's location.
- SC-005 · A provider replacement of a one-item declaration rewrites the provider in place; of a longer list it writes a new declaration directly after the original in the same form, keeping the other items and every comment.
- SC-006 · After a provider replacement every live reference through the occurrence resolves to the new provider's element with the same relative path; a missing descendant, a capture of an unrelated or dangling reference, or a shift to another occurrence or a local name is refused.
- SC-007 · A file read by two projects with different bindings of the imported name is checked in both interpretations, and each keeps its non-occurrence bindings.
- SC-008 · An empty or identical patch returns `changedFiles: []` with the selector validated.
- SC-009 · The SDK, `apply` and the CLI give the same text and the same refusal fields for the same inputs.
- SC-010 · Calls without `into`, and `removeImport`, keep their released outputs (existing tests pass unchanged).
- SC-011 · `npm run lint` passes with the updated coverage rows.

## Clarifications

- Q1 → `addImport({ project, name, file?, into })`; the declaration determines file and form; provider must match; `file` must agree; `form` with `into` refused; released checks apply; no `into` keeps the released choice.
- Q2 → a one-item bare declaration can be extended (`import a, b from 'p'`).
- Q3 → `updateImport({ address } | { project, name, file? }, { project?, name? })`, selection as `removeImport`, atomic across SDK, CLI and `apply`; empty or identical patch returns `changedFiles: []`.
- Q4 → spellings are preserved; targets change only through the selected occurrence with the same relative path; loss, ambiguity, a shift to another occurrence or a local name are refused with the location; a root name change requires no live references by the old name.
- Q5 → the new name must not equal a visible local name or another import of the file; capture of a previously unresolved or differently bound reference is refused; all interpretations touching the write are checked.
- Q6 → a new declaration directly after the original in the same form; other roots, comments and text preserved; one-item declarations change the provider in place; name-only changes stay in place.
- Decisions recorded by the coordinator in lc4m-67.

**Testing.** Unit tests through Progon (`progon likec4-mutator unit`, narrow `progon likec4-mutator unit -- <file>`), on the test VMs in Docker. Build `npm run build`; `npm run lint` checks sources, `tests/types` and the coverage table against the grammar. Mutation with StrykerJS (`progon likec4-mutator mutation --background`) on the final product diff. Integration, e2e, smoke and artifact contract are not provided. The test plan uses unit tests on the SDK, `apply` and the CLI, with native LikeC4 validation of the written sources.

## Open questions

None.

## Decomposition preview

1. Declaration edits: append to an addressed declaration in either form; replace a name token; rewrite a provider clause; split one occurrence into a new declaration.
2. `addImport.into`: selection, conflicts and membership.
3. `updateImport`: selection, patch validation, membership and the reference policy over every interpretation.
4. Transports: `apply` and CLI.
5. Guides, changelog and coverage matrix.

## Known residuals

None.

## FOR-PLAN backlog

None.
