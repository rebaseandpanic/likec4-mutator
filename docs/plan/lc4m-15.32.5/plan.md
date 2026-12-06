# Implementation plan for the final LikeC4 1.60.0 coverage pass

**Date** 2026-12-06 · **Requirements** [Final coverage specification](spec.md) · **Task** lc4m-15.32.5

## Summary

Implement US-2 and US-3 at the shared declaration generator and existing operation transport. Implement US-4 in the package's language service assembly and preserve authored source through the existing transactional write and file-output paths. Implement US-5 once for matching and rendering links, with the existing placement rules for declaration bodies and kinds. Complete the cell-level US-1 audit against the delivered behavior and prepare 0.17.0 after the SC-007 verification gates.

## Technical context

`likec4-mutator` is the sole repository and execution stream. The starting product is 0.16.1 on Node ≥22.22.3, TypeScript 7 and pinned LikeC4 1.60.0 with Langium 4.4.0. The library entry is `src/index.ts`. `C4Parser` and both semantic validation paths create their services through `src/parser/services.ts`. `LikeC4Mutator` retains the original source strings and commits parsed edits and project reference checks together. `buildProgram`, the operation table in `src/mutations-file.ts`, and `runOperation` form the standalone and batch write path. The baseline for the audit is the 324 stable keys in the recorded 1.60.0 index. The published matrix and `scripts/grammar-rules.ts` supply the row definitions and the existing grammar check.

## Invariant gate

- Development, test and project testing instructions were checked. This package has no HTTP service, database, environment-based service configuration, outbox, telemetry changes or persisted schema migration.
- Additive SDK and CLI contracts are documented in their implementation commits. Existing option names, output selection, project membership and reference checks remain authoritative.
- Keep the installed grammar and native language services as the compatibility authority. Verify native meaning independently from SDK formatting. Compare the source payload without its one transport signature when using the unmodified native oracle for US-4.
- Keep source storage, source-address fingerprints, the existing staged edit transaction, and CLI publication preflight. Executable configuration and manual layouts remain inert or unopened as specified. The plan needs no package or runtime dependency changes.

## Design decisions

| Decision | Why | Alternative considered |
| --- | --- | --- |
| Adapt the input of the package's Langium lexer at the single leading signature. Delegate to the pinned lexer with one same-width horizontal space for that character. | Langium builds the root from the original input before it calls the lexer. Lexical coordinates stay in the original UTF-16 frame, and the original CST text, documents and source hashes remain available. The shared service assembly reaches synchronous parsing and both validation paths. | Removing the signature from source strings or compensating in individual consumers would affect CST offsets, the text document, edit ranges and source-address identity. |
| Keep the BOM outside the payload's first-line layout calculations when a source edit needs a line start or treats a file as empty. | An edit of the first meaningful line must preserve the signature, leave its indentation behavior equivalent to the unsigned case, and produce the existing change map. | Prepending a BOM after edits could hide an edit that crossed the prefix and leave carried offsets inconsistent. |
| Validate a single opt-in declaration-form union and choose the prefix in the existing generator. Preserve empty plain summaries in the shared body-field renderer. | The declared identity, insertion routes and reference policies already work for either spelling. The SDK, direct generator, standalone command and batch decoder can share the selected form or the existing summary representation. | New mutation operations, placement rules or a default inferred from neighboring lines would widen the public behavior. |
| Match editable links from parsed `LinkProperty` occurrences in one body, using the effective label from the existing string codec and LikeC4 text normalization. | Only parsed keywords are eligible separators. Parsed URL strings include URI punctuation. An incoming label must compare as it would read after existing rendering, including tab-to-space normalization and an omitted or empty label. Each duplicate match consumes an ordered occurrence. | Matching by index, searching the raw substring for punctuation, or pooling extension and declaration links would transfer tokens to the wrong property. |
| Share link capture, matching, rendering and comment-aware removal across body operations and kind updates. Keep placement in their existing callers. | The body helper owns the first old slot or the existing insertion path. Kind updates append to their existing insertion group. An extension cleanup contributes only removals and comments to its file's staged edit group. | Moving kind updates to first-slot placement or merging edits into output-specific writes would change surrounding source order or bypass transaction checks. |
| Record the audit by stable baseline key, operation and observed result. | It distinguishes multiple limits in a partial cell, proves complete cells were checked, and keeps the document's operation semantics and exclusions traceable. | A count-only audit or grouping by line number cannot prove completeness after the matrix is edited. |

## Complexity tracking

The lexer adapter and a first-line payload boundary, where required, address a new input property without changing the API's coordinate space or dependency graph. Ordered exact and same-URL matching is localized to the link editor because existing replacement has no link identity and mutation input has no occurrence IDs. The shared link helper serves body and kind writes. The audit is a release artifact using the current baseline index and grammar check. It adds no production inventory, build dependency or new code-structure checker.

## Decomposition

Each task owns one commit and a behavior gate. `[TEST]` identifies tasks with a test delivery. Use the smallest project-configured test selection that sees the contract, then the applicable end-of-batch suite. Reuse fixture setup and native-model readers where their outputs apply. A fixture oracle receiving an unsigned native source must independently assert the signature on the actual product output before decoding its payload.

### Setup

Use the recorded 1.60.0 baseline index, the [pinned probes](spikes/pinned-grammar-baseline.md), and the project's existing test modes. No setup change is needed. Preserve the initial commit and prior test observations for the affected diff. Keep the test selection and case-to-file assignment in the test plan.

### Foundational and US-4 — source encoding

#### T001 — Recognize a leading BOM in the shared lexer [TEST]

**Paths** `src/parser/services.ts`, `src/parser/parser.ts`, `tests/parser/parser.test.ts`.

Use the LikeC4 language-module lexer override and subclass the pinned Langium `DefaultLexer`. Convert only the first U+FEFF to a single horizontal space in the text delegated to its tokenizer. Pass original text into the parser or Langium document factory, so the substitution never reaches the source snapshot. Keep non-leading U+FEFF under normal lexical rules. The same module must be installed in the lazy synchronous services and the isolated services returned to validation. Avoid global lexer state and avoid offset translations in AST consumers.

**Gate** Public parser and synchronous syntax checks accept a signed valid source and expose original text and positions. The second leading signature is a lexical error at original offset 1. A literal containing a later U+FEFF retains that literal. Unmarked files retain their prior parses and diagnostics.

#### T002 — Preserve the signature, exact source addresses and edit ranges [TEST]

**Paths** `src/mutator/mutator.ts`, `src/mutator/text-edit.ts`, `src/mutator/block-placement.ts`, `src/mutator/cst-helpers.ts`, `src/mutator/import-ops.ts`, `src/query/import-index.ts`, `src/query/source-range.ts`, `src/workspace/source-address.ts`, `tests/mutator/project-import-edits.test.ts`, `tests/mutator/project-library-icon-edits.test.ts`, `tests/mutator/project-reference-stability.test.ts`, `tests/mutator/remove-element-references.test.ts`, `docs/guides/library.md`.

Use the existing decoded document as the canonical source for source copies, slices, identity and fingerprinting. Treat a signature-only source as an empty payload in both `blockInsertEdit` and the separate `addImportEdits` path so the first construct begins immediately after the signature. Anchor first-line and whole-line edits to the payload boundary. In `buildRemovalEdit`, only consume a preceding line ending if it exists in the payload. The EOF adjustment for a sole first-line declaration must never step back into the signature. Plan edits and carry maps against the same ranges. Reuse the existing source-address fingerprint and revision rules for imports and local icons. Document the coordinate convention and source-address snapshot.

**Gate** Source-only and bound writes round-trip signed documents and preserve unrelated bytes and references. Both occurrence selectors remove a valid addressed occurrence from a signed snapshot. Each refuses an address from the same file with the signature removed in a fresh binding. A second stale-address case replaces only the leading U+FEFF with one ordinary space, keeping the occurrence offsets unchanged so the rejection specifically exercises the original-text fingerprint. Require exact bytes for both a first block and a first import in an otherwise signature-only file. Remove a sole top-level import from a signed file without a terminating newline and verify the result is exactly the signature. Verify the first-line public `SourceRange` reported by a view rule query against literal UTF-16 start/end offsets and zero-based line and column. A preceding comment with a supplementary character distinguishes UTF-16 from code-point counting. Use the same signed fixture for a view-rule reference that can cascade on the first line and another on a following line. Assert the expected one-based positions in the rejected removal's `references` and in the accepted removal's `cascaded`, and verify the rejection leaves all source unchanged. Keep the subsequent-line coordinate control and assert complete snapshots and slices separately.

#### T003 — Verify semantic diagnostics and CLI source transport [TEST]

**Paths** `src/validation/likec4-check.ts`, `src/validation/project-workspace.ts`, `src/workspace/workspace.ts`, `src/cli.ts`, `src/cli/files.ts`, `src/cli/program.ts`, `src/cli/read-commands.ts`, `src/cli/validate-command.ts`, `tests/likec4-validate-oracle.test.ts`, `tests/workspace/project-validation.test.ts`, `tests/cli/cli-project-transport.test.ts`, `tests/cli/cli-read-commands.test.ts`, `tests/cli/cli-apply-publication.test.ts`, `docs/guides/cli.md`.

Keep both document factories fed with the exact source and the shared lexer from T001. Exercise source-only and project-aware diagnostics and layout settings on genuine provider and shared contributions. Use the existing UTF-8 read and write helpers and publication preflight. Change a transport path only where it breaks the signed-source contract. Document the source slice, diagnostics and byte-preservation behavior in the public CLI guide.

**Gate** A signed valid witness validates in SDK and CLI selected-project and whole-workspace modes, with layout enabled and disabled. Nonvalid witnesses cover original first- and later-line positions, the second leading mark and text/JSON diagnostics. Source reads assert the original declaration slice and the complete text and JSON bytes including the final LF. File-output checks cover in-place changed files, untouched BOM-bearing copies, overlay membership, and no writes after a late batch validation failure.

### US-2 and US-3 — declaration creation

#### T004 — Add the opt-in declaration form end to end [TEST]

**Paths** `src/mutator/codegen.ts`, `src/mutator/element-ops.ts`, `src/mutator/deployment-ops.ts`, `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/operation-commands.ts`, `src/index.ts`, `tests/mutator/codegen.test.ts`, `tests/mutator/element-ops.test.ts`, `tests/mutator/deployment-nodes-add.test.ts`, `tests/cli/cli-operation-commands.test.ts`, `docs/guides/model.md`, `docs/guides/deployment-writes.md`, `docs/guides/cli.md`, `docs/guides/batch-mutations.md`.

Introduce the shared optional declaration-form input on logical elements, deployment nodes and the exported logical-element generator. Validate the permitted literals in direct writes and the generator, and use the operation field table and existing enum validation for standalone and batch. Pass the value explicitly through both operation switch branches. Choose the header spelling before the existing title and body generators. Follow the currently loaded file and project, name and resolution rules. Do not add this option to instance creation or update operations. Document SDK, standalone flag and batch fields in this commit.

**Gate** Defaults preserve baseline text. Explicit `name-first` and `kind-first` produce the requested bytes and the same native identity and values for logical elements and nodes. Exercise a named target file for a root, child placement and rejection of a child file, project ownership and subsequent batch addressing by unchanged identity. Check an invalid runtime form at each public error location and verify rollback by snapshots or directory bytes.

#### T005 — Preserve explicit empty plain summaries on creation [TEST]

**Paths** `src/mutator/codegen.ts`, `src/mutator/text-values.ts`, `src/operations/run-operation.ts`, `src/cli/encoding.ts`, `tests/mutator/codegen.test.ts`, `tests/mutator/element-ops.test.ts`, `tests/mutator/deployment-nodes-add.test.ts`, `tests/mutator/deployment-instances-write.test.ts`, `tests/cli/cli-operation-commands.test.ts`, `docs/guides/text-and-metadata.md`, `docs/guides/deployment-writes.md`, `docs/guides/batch-mutations.md`.

Correct the shared `declarationTexts` omission predicate just for a supplied empty summary. Use the existing plain-text encoder and body rendering to keep bare and explicitly plain empty input equivalent. The generator and both name spellings inherit the same behavior. Preserve the existing title and Markdown rules and existing interpretation of empty description, technology and updated fields. Verify that the existing transport does not drop the empty value, including the plain flag versus explicitly typed JSON form. Document the inheritance consequence.

**Gate** Logical elements, nodes and named and unnamed instances serialize the explicit empty property and suppress the applicable fallback. Omitted summary continues to inherit. Source-facing reads and native model data report authored emptiness while native deployment display getters remain absent. Existing other fields are independent. Check SDK, generator, standalone and batch where applicable.

### US-5 — link replacement

#### T006 — Preserve authored separators in body link replacement [TEST]

**Paths** `src/mutator/cst-helpers.ts`, `src/mutator/codegen.ts`, `src/query/likec4-text.ts`, `src/mutator/element-ops.ts`, `src/mutator/relationship-ops.ts`, `src/mutator/view-ops.ts`, `tests/mutator/element-ops.test.ts`, `tests/mutator/update-relationship.test.ts`, `tests/mutator/deployment-nodes-update-remove.test.ts`, `tests/mutator/deployment-instances-write.test.ts`, `tests/mutator/deployment-relationships-write.test.ts`, `tests/mutator/views-update.test.ts`, `tests/cli/cli-operation-commands.test.ts`, `docs/guides/write-behavior.md`.

Capture sorted occurrences, decoded URL and label, and keyword leaves within the current `LinkProperty` ranges using the grammar-aware CST helper. Ignore punctuation inside URI, label or comment tokens. Derive the new comparison label from existing render and decode semantics before `toSingleLine`. Match exact pairs in occurrence order, then consider only the unique unmatched old/new pair for a URL. Build the replacement list in new input order. Render flagged separators, with a separate terminator token even when a new label is omitted. Reuse the existing validators and error policies.

Use the current body collection anchor. Split off a trailing line comment as a standalone line with its original indentation, text and existing terminator, including mixed EOL and a missing final newline. Insert the complete replacement group before the comment at that slot. New lines follow the current file convention. Keep surviving neighboring properties and references outside the replacement ranges wherever possible. Where a link, comment and adjacent edited property require one composite range, compose one nonoverlapping edit and declare the original slices copied into it with the existing source-copy mapping. Carry copied reference spans through project reference checks and keep their original bytes through line-ending normalization. Leave other comment and property handling unchanged. Document the matching, token and comment contract for affected writes.

**Gate** Require one combined two-occurrence fixture family for the same URL. In its normalization case the existing first label `A B` receives the new value with a tab between `A` and `B`, and the second label changes from `B` to `C`. The first pair is exact after rendering and the second is the unique unmatched pair. Give the old lines distinguishable separator sets, such as only `:` first and only a separate `;` second. In the empty-label case the old first line with an explicitly empty label matches an omitted new label, while the second label at that URL changes. Retain a separate terminator on the newly unlabeled line. For both cases assert order, the exact token set on each written line and both actual native URL and label values, including absent label after omission. Also cover equal duplicates, ambiguity, reorder, removal, new URLs and a semicolon inside a URI. Direct SDK replacements of logical relationship and deployment node links each exercise their own authored separators, standalone comment, write order and native URL/label values. Cover the other body classes and CLI and batch via their public entry points. For a shared source line assert exact bytes after reordering two links: both replacement links occupy separate lines in the new order, immediately followed by the original standalone comment. Use a fixture whose first line ends in CRLF and whose checked comment line ends in LF. The new link lines use CRLF and the checked comment retains its LF. Include a resolvable surviving neighbor and a simultaneous neighboring property edit. Assert preserved public binding and refusal of invalid URLs without disk changes.

#### T007 — Apply the same link rules to kind defaults [TEST]

**Paths** `src/mutator/specification-ops.ts`, `src/mutator/cst-helpers.ts`, `tests/mutator/specification-write.test.ts`, `tests/cli/cli-operation-commands.test.ts`, `docs/guides/specification.md`, `docs/guides/batch-mutations.md`.

Use T006 capture, matching, rendering and removal with the kind's direct `props`. Keep kind appends in the existing `BodyInsertions` group. Coordinate link removal with simultaneous tags, strings and style edits on a shared line using disjoint spans or one composed range with exact source-copy locations for retained tokens. Preserve the existing EOL of each standalone comment at its vacated slot. Keep `addKind` defaults and inheritance and reuse the existing API dispatch.

**Gate** Element, deployment node and relationship kinds preserve only their own matched separators. Reorder and removal leave a trailing comment standalone before the originally following property while replacement links go to the kind's existing insertion location. Use a combined link/neighbor-property change in a kind body where the checked comment's existing terminator differs from the first EOL of the file. Assert the exact retained bytes and public native values or bindings. Confirm effective defaults and kind standalone and batch parity.

#### T008 — Complete extension cleanup and cross-file rollback [TEST]

**Paths** `src/mutator/element-ops.ts`, `src/mutator/mutator.ts`, `src/mutator/cst-helpers.ts`, `tests/mutator/extend-properties-write.test.ts`, `tests/mutator/relationship-extends-write.test.ts`, `tests/mutator/deployment-extends-write.test.ts`, `tests/mutator/project-reference-stability.test.ts`, `tests/cli/cli-project-writes.test.ts`, `docs/guides/model.md`, `docs/guides/deployment-writes.md`.

Confirm that element, logical relationship and deployment node extension contributions all clear links through T006's comment-aware removal. Reuse `clearExtendContributionsEdits` and `applyEditGroups`, which check all target files before committing. Match tokens against the direct declaration only. Keep editable extensions' unrelated source, existing comment terminators even in mixed EOL, and any surviving references on a shared line. Reuse T006's disjoint ranges or exact source-copy locations for combined link and neighboring edits, and preserve inherited behavior for empty replacements and the existing shared/noneditable rejection and CLI preflight. Document the cross-file extension rules. Product changes here are limited to making the existing cleanup path satisfy those gates if T006 does not cover it already.

**Gate** An extension with the same URL does not donate its tokens, and comments in editable extensions remain at their slots with their original terminators when links clear. Use a shared-line fixture where the checked comment's existing terminator differs from the first EOL of the file. Assert the exact retained bytes and a surviving reference by its public resolved target. A shared extension outside the editable set rejects the write after attempting the same change to an editable declaration. Check all input and destination files for unchanged bytes and a successful control with editable extensions. Verify late batch rollback in the same family using the in-process CLI.

### US-1 and release polish — evidence and package preparation

#### T009 — Lock in the three documented grammar boundaries [TEST]

**Paths** `tests/parser/parser.test.ts`, `docs/likec4-coverage.md`, `docs/plan/lc4m-15.32.5/spikes/pinned-grammar-baseline.md`.

Recheck the production parser using complete 1.60.0 source fixtures, each with a positive control and an exact expected presence or absence of a parse error. Include both unsupported incoming predicates with a declared relationship kind and their supported relation and conditional forms. Pair the deployment-style rejection with a valid deployment view and a successful logical view that uses the same declared global style. Record both the boundaries and controls against the pinned grammar. Do not expand parsing to match newer documentation.

**Gate** The three actual parser boundaries and all stated controls are verified with the installed parser and complete source context. This is evidence for the listed support boundary, not a change to the vendor grammar.

#### T010 — Audit document, specification, model and deployment cells

**Paths** `docs/plan/lc4m-15.32.5/coverage-audit.md`, `docs/likec4-coverage.md`, `docs/guides/model.md`, `docs/guides/specification.md`, `docs/guides/deployment-writes.md`.

Own the Document root, Specification, Model and Deployment sections through the audit protocol below. Compare table notes to code entry points and existing native fixtures. Map the delivered creation and link behavior back to each affected grammar row. Review prior complete cells as well as previously partial cells. Distinguish editable constructs from wrapper and name-holder rows. Capture actionable model and deployment identity or placement gaps for T013.

**Gate** Exactly the input keys for these four sections are accounted for. All cell statuses, known limits and reasons agree with current code or observed native behavior. Each actionable gap is mapped to T013's final follow-up mapping.

#### T011 — Audit views, flows, globals, imports and library icons

**Paths** `docs/plan/lc4m-15.32.5/coverage-audit.md`, `docs/likec4-coverage.md`, `docs/guides/views.md`, `docs/guides/view-rules.md`, `docs/guides/dynamic-view-steps.md`, `docs/guides/library.md`.

Own the Views, Dynamic views, Global, and Imports and likec4lib sections through the audit protocol. Compare disclosed scope and line/field positions with the real indexes, mutation and validation entry points. Keep rule/flow bodies and independently editable fragments distinct. Verify shared definitions, source identity and extension points covered by prior releases. Fold in T009 evidence for the three exceptions without treating them as rated baseline cells.

**Gate** Exactly the input keys for these four sections are accounted for. Every unimplemented whole or partial action has a concrete reason or a linked actionable disposition, including prior rows already marked complete.

#### T012 — Audit shared fragments, workspace and text preservation

**Paths** `docs/plan/lc4m-15.32.5/coverage-audit.md`, `docs/likec4-coverage.md`, `docs/guides/text-and-metadata.md`, `docs/guides/write-behavior.md`, `docs/guides/library.md`, `docs/guides/cli.md`.

Own Shared fragments and values and every Outside the grammar topic, including Text form and preservation. Evaluate the common fragments across their actual surfaces. Distinguish link preservation from unchanged URL-error field behavior. Explain source validation and BOM handling, safe workspace publication, and limits for executable configuration and native layout artifacts. Preserve grammar fingerprints because the package stays pinned.

**Gate** Exactly the input keys for these sections are accounted for. A shared row reflects every affected domain, without counting whole-declaration deletion as independent property support. Document the intentional exclusions and provide operative evidence for positive coverage.

#### T013 — Consolidate audit evidence and prepare the local minor

**Paths** `docs/plan/lc4m-15.32.5/coverage-audit.md`, `docs/likec4-coverage.md`, `README.md`, `CHANGELOG.md`, `package.json`, `package-lock.json`.

Reconcile T010, T011 and T012 using the common audit protocol and recorded baseline. Deliver the complete evidence in `docs/plan/lc4m-15.32.5/coverage-audit.md`. Link separate follow-ups below the same epic for all remaining actionable cells using their actual task IDs from this project. Combine cells only when they share a concrete policy and operation. Record the equivalent public notes in the matrix and README. Keep deliberate product exclusions distinguishable from pending behavior, including inert executable configuration and native layout artifacts. Prepare 0.17.0 by synchronizing manifest, lockfile root metadata and the matrix version and recording the release changes under the relevant task IDs. Publishing is a separate authorized action.

**Gate** The complete audit file has exactly 324 stable baseline keys, 302 grammar and 22 outside the grammar. Each actionable limit in it can be found in the matrix and README and traced to an actual follow-up under the epic. Each deliberate boundary has a recorded reason in both documents. No in-release requirement is deferred. Grammar synchronization and version consistency pass. Release notes cover creation form, explicit summary, BOM transport, link editing and the audit.

### Audit protocol

Record evidence from T010, T011 and T012 in the same `coverage-audit.md` artifact, retaining one owner per section. Use the recorded baseline key per row. For each cell, capture baseline status, final status, supporting source path/symbol or independent fixture result, observable public behavior, and one of supported, fixed, inapplicable or exception. Include separate evidence and disposition for each independent limit, with the related child row for nonindependent constructs where applicable. Shared evidence can be linked from multiple records. Keep source/fixture links tied to the reviewed revision. Compare baseline keys to all produced keys and explicitly resolve missing, duplicated or extra entries before completing the audit. The three grammar-control pairs are a separate trace in the same evidence package.

Group follow-ups by verified contract rather than one issue per table row. Candidate boundaries include relationship identity changes, declaration kind changes, insertion or movement into extension blocks and independently editable expression fragments. The link URL field-path consistency gap is actionable and gets a follow-up. Each follow-up records affected operations, matched rows/cells, accepted behavior today, its missing behavior and the reason it was kept outside the bounded release. Link the final, existing IDs rather than reserving placeholders. Preserve the approved intentional exclusions and separate linked gaps from those boundaries in the matrix and README.

## Streams and groups

| Stream | Repository | Group | Tasks in order | Group rationale |
| --- | --- | --- | --- | --- |
| likec4-mutator | likec4-mutator | G0 | T001, T002, T003 | A shared source coordinate and storage contract followed by the SDK and CLI paths that expose it. |
| likec4-mutator | likec4-mutator | G1 | T004, T005 | Two independently reviewable changes to the shared declaration renderer and its existing transport. |
| likec4-mutator | likec4-mutator | G2 | T006, T007, T008 | Shared link matching first, then kind placement and extension removal/rollback that reuse it. |
| likec4-mutator | likec4-mutator | G3 | T009, T010, T011, T012, T013 | Parser boundary evidence, related matrix sections and the consolidated audit/release metadata. |

## Dependencies and build order

- T001 → T002 and T003. T002 → T003 for the tested source/snapshot behavior.
- T004 → T005 for the shared declaration renderer and operation fixtures. G1 and G2 require no G0 behavior change to start on unmarked fixtures.
- T006 → T007 and T008. No dependency between kind placement and extension cleanup.
- T004 and T005 feed T010's creation ratings, T006, T007 and T008 feed its link ratings, and T001, T002 and T003 supply T011's BOM-aware addressing and T012's file-validation evidence. T009 precedes the corresponding exclusions in T011. The same G3 tasks read the other finalized public behavior wherever the rows genuinely overlap.
- T010, T011 and T012 → T013. The release audit and metadata describe the tested result, including the first three groups' public contracts.
- A valid serial order is G0, G1, G2, G3 in the table order. The baseline forecast fits one wave of all four complete groups with 13 planned commits. Check actual commit count once test files are assigned. If the test plan makes another wave appropriate, split between complete groups, with implementation first and the release audit after its evidence. Group order remains serial in this repository.

## Delivery and validation

- After the first group, exercise a signed workspace with its exact source slices, diagnostics, reference lookups and changed outputs. After the next two groups, verify native model values and requested bytes with the independently specified fixtures. Use narrow checks for the applicable changes. For corrected behavior with a known baseline failure, show the targeted regression red on its parent and passing after the fix.
- Run local `npm run lint` and `npm run build` as applicable. Execute unit and mutation through the project's testing section. Current test types are unit and final changed-code mutation. Reuse the existing grammar consistency check. No new runner or test mode is needed.
- Before accepting the prepared release, require the full unit suite, lint, grammar synchronization and production build to pass. Then run changed-source mutation once against the intended diff. Record the base, measured scope and complete survivor results. Strengthen behavioral assertions for true gaps and rerun the changed tests narrowly. Record concrete reasons for equivalent or unproductive survivors in the existing acceptance registry. Report uncovered mutants, errors, pending results and timeouts separately and resolve those that undermine the run.
- Keep local release preparation and actual publication distinct. Carry task IDs into commits and relevant changelog entries. Summarize reviewed cells and evidence, not raw internal execution output, in the publishable changes.

## Risks and rollback

- A parser-level substring would shift offsets on the signature line and invalidate occurrences. The same-width lexer boundary and exact-coordinate fixtures detect that failure.
- Layout helpers can inadvertently treat U+FEFF as visible content or absorb it into first-line removal. Verify first-line, BOM-only and unchanged-copy outputs.
- A substring punctuation match can mutate the URL or move a comment with a link. Assert parsed URL values and exact output around edited lines.
- Kind and extension edits can claim overlapping line ranges or mutate an uneditable file. Keep their current builders and staged preflight, and run the multi-file refusal case.
- A grammar-only check proves shape and pins rather than actual editing support. Close audit cells against behavior and evidence. Local commits are independently revertible before release.

## Known residuals

The concluding specification clarifications are carried into T003, T006, T007 and T008. Verify exact LF-terminated CLI source output, the combined same-URL cases after rendered-label normalization, standalone comments with their original terminators following the inserted group or staying at the vacated slot, and extension cleanup rejection. Capture their corresponding test-plan rows explicitly.

## Requirements traceability

| Spec item | Implementation and evidence |
| --- | --- |
| US-1, SC-001 | T010, T011, T012 and T013 record per-cell evidence, reconcile all baseline keys and link remaining work. T013 verifies the completed coverage audit. |
| SC-002 | T009 verifies all three production parser boundaries and controls. T011 records view-specific evidence. |
| US-2, SC-003 | T004 supplies logical and deployment node spelling, generator, validation and transport. |
| US-3, SC-004 | T005 covers logical elements, deployment nodes and named and unnamed instances with shared rendering and public checks. |
| US-4, SC-005 | T001 provides the shared lexer behavior. T002 covers snapshots, editing, ranges, references and runtime stale addresses. T003 covers validation, readers and output transport. |
| US-5, SC-006 | T006 covers body replacement and matching. T007 covers kinds. T008 covers editable extensions and refusal across files. |
| INV-1 | T001 and T004 retain native parsing, placement and project eligibility. T002 and T003 exercise those constraints on signed input. |
| INV-2 | T003 covers late batch refusal. T004 sets exact enum error fields and covers public rejection. T006 and T008 preserve URL-error and extension rollback behavior. T013 links the remaining URL field-path gap. |
| INV-3 | T002 and T003 preserve signatures, coordinates and unrelated bytes. T006, T007 and T008 retain required source around link changes. |
| INV-4 | T004, T005, T006, T007 and T008 compare resulting declarations to native semantics. T001, T003 and T009 verify parser/validation behavior. T010, T011, T012 and T013 trace and reconcile coverage. |
| INV-5 | T001 and T003 preserve the no-filesystem language-service setup. T012 and T013 document the deliberate configuration/layout boundaries and retain the existing dependencies. |
| SC-007 | Delivery and validation defines the final unit, build, lint, grammar and changed-source mutation gates and their survivor evidence. |
| SC-008 | T013 prepares 0.17.0 manifest and lockfile metadata, matrix, README and changelog together. |
