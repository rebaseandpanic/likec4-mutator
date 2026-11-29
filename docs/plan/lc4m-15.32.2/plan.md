# Implementation plan for specification styling and lossless text writes

**Target** likec4-mutator 0.14.0 · **Requirements** [Specification](spec.md) · **Grammar** LikeC4 1.60.0

## Approach

Use the installed grammar and CST spans to recognize and edit the written form. Extend the workspace indexes and readers for source declarations, reuse fieldwise edits and the existing atomic write boundary, and expose the new library inputs through the shared operation table. Compare successful writes with the pinned validator and compare computed properties with LikeC4 at the projection appropriate to each property. [Grammar and model evidence](spikes/grammar-compatibility.md), [LikeC4 specification syntax](https://github.com/likec4/likec4/blob/v1.60.0/skills/likec4-dsl/references/specification.md), [LikeC4 view title and folder syntax](https://github.com/likec4/likec4/blob/v1.60.0/apps/docs/src/content/docs/dsl/Views/organize.mdx).

## Technical context

The repository ships a TypeScript library and a Node.js CLI. `src/parser/grammar.ts` already probes the installed language grammar. `src/mutator/body-layout.ts`, `src/mutator/cst-helpers.ts` and `src/mutator/style-ops.ts` locate and edit existing source. `src/mutator/mutator.ts` owns the loaded file snapshot and refreshes dependent reads. `src/mutations-file.ts` and `src/operations/run-operation.ts` connect `apply` and the generated commands to library operations. The existing Vitest helpers can parse, link and compute the resulting workspace in memory. Extend the oracle projections in `tests/helpers/likec4-model.ts` where the current helpers assume string-only metadata or omit specification properties.

## Invariant gate

- DEV and TEST guidance applies to the TypeScript library, CLI and their test changes. Existing configured test types and the existing grammar coverage check suffice.
- INV-1 requires field validation followed by a grammar-valid edit. For form-sensitive writes, verify the written AST branch and compare the corresponding normalization or computed value independently.
- INV-2 requires source-range edits, the same document and occurrence ordering, and verification of precedence, attachment or fallback wherever a write changes placement.
- INV-3 uses field errors and the existing in-memory snapshot boundary for validation and rollback. Batch validation must finish before output starts. Keep the existing CLI write contract.
- This scope adds no HTTP endpoints, database or external calls, environment settings, project configuration, logging, metrics, secret inputs or package dependencies. Update exported API documentation with the changed declarations and describe migration behavior in the release documentation.

## Types and operation controls

| Surface | Planned contract |
| --- | --- |
| Structured text | Export `TextInput` for a string or strict single-key `{ md: string }` / `{ txt: string }`. Use exclusive keys in the TypeScript object union and check the shape at runtime. Keep existing read projections, including existing tagged view text. Keep selector strings, full DSL expressions and plain-only fields on their existing types. Retain nullability only where the operation already supports clearing text. |
| Model element icon | Add `bodyIcon?: string` to creation and `bodyIcon?: string \| null` to update. Read optional `bodyIcon` and `styleBlockIcon` on `ElementInfo`. The standalone update takes `--body-icon <icon>` or `--unset-body-icon`; creation takes the set flag. |
| Styles and kind notation | Add `sizing?: 'auto' \| 'fixed'` to `ElementStyle`. Add `notation?: TextInput` to kind creation and the corresponding nullable field to its update. Kind creation accepts the applicable style shape. Kind update accepts a fieldwise nullable patch of that shape. Relationship kinds take top-level `multiple?: boolean` on creation and `multiple?: boolean \| null` on update. Element and deployment kinds take `multiple` inside `style`. Keep relationship style types and grammar separate. For the kind CLI use `--style <json>`, the text controls below for `notation`, and relationship kind `--multiple <true\|false>` or update `--unset-multiple`. |
| Specification summaries | Extend `SpecificationInfo` with ordered `elementKindDetails`, `relationshipKindDetails`, `deploymentNodeKindDetails`, `tagDetails` and `colors` arrays. Reuse the three kind defaults types and add `notation` to `KindDefaults`. Tag details include `name`, optional declared `color`, `file` when known and `sourceRange`. Color details include `name`, raw `value` and the same provenance. Keep existing name arrays and each existing kind getter's computed semantics and previously returned fields. |
| Palette declarations | `addTag(name, { file?, color? })`; `updateTag(name, { color: string \| null })`; `addColor(name, value, { file? })`; `updateColor(name, value)`; `removeColor(name)`. Use `SpecificationWriteResult` for declaration writes. Batch fields are `name`, `color`, `value` and `file` where applicable. Standalone controls are `add-tag --name <name> [--file <file>] [--color <color>]`, `update-tag --name <name> (--color <color> \| --unset-color)`, `add-color --name <name> --value <literal> [--file <file>]`, `update-color --name <name> --value <literal>` and `remove-color --name <name>`. The existing `get-specification --json` exposes the new structured details. |
| Metadata | Export `MetadataInput` for create maps with values `TextInput \| boolean \| TextInput[]`; keep `MetadataPatch` for the same inputs plus per-key `null`. Widen exported `MetadataMap` for the effective value `string \| boolean \| (string \| boolean)[]` and expose `DeclaredMetadataMap` for `string \| boolean \| string[]`. Check nonempty write arrays at runtime. Keep `--metadata <json>` and existing nested JSON controls. |
| Standalone scalar text | Keep `--<field> <text>` literal and the existing `--unset-<field>` where available. Add opt-in `--<field>-text <json>` for a tagged object, using the actual existing flag name as the prefix, for example `--title-text '{"md":"Heading"}'` and `--label-text '{"txt":"reads"}'`. Supply at most one form per field. Existing JSON options such as `--patch`, `--rule`, `--style`, `--step` and `--steps` take the supported nested values directly. |

## Implementation tasks

Code changes compile. The task gates describe expected behavior and the suggested test paths identify existing coverage and possible locations for new checks. The test specification defines the assertions and fixture paths. Assign each test file and its checks to one delivery when scheduling the work, including files shared by several changes. Check the changed field and the specific surrounding source whose preservation is required through existing public operations or generators. On valid, successful changed writes in these fixtures, call the pinned validator with layout disabled and require zero errors. Recovered-input cases use source assertions under their own gates. Successful cases involving a recoverable name can use valid but currently unsupported syntax.

<a id="T001" name="T001"></a>

### T001 — Introduce the shared text formatter and connect view titles and descriptions

**Code** `src/mutator/text-values.ts` (new), `src/mutator/codegen.ts`, `src/mutator/view-ops.ts`, `src/mutator/mutator.ts`, `src/query/likec4-text.ts`, `src/query/view-query.ts`, `src/index.ts`.

**Suggested test paths** `tests/mutator/views-update-properties.test.ts`, `tests/mutator/title-slash.test.ts`.

**Mechanism.** Add a grammar-aware text formatter that takes the input field, destination slot, existing CST value and containing line ending when available. Select source form once per written slot using US-6 and prefer the existing Markdown delimiter. Reuse the installed converter by reparsing candidate tokens in a matching grammar slot and checking the AST branch and content after the applicable normalization. Generate safe quote and backslash sequences for delimiter runs and preserve meaningful internal whitespace. Use the view string properties as the first consumer. Apply the existing title slash convention with separate ordinary and Markdown encodings, and use the corresponding title projection and views-block folder prefix when validating the result.

**Gate.** Creation and edits for the three existing view types pass the source-form and computed-title/description comparisons. Independently check folder path, literal slash and multi-line AST title. The codec covers default form, both existing delimiters, explicit override, invalid tags or unrepresentable text, interior indentation and blank lines, escapes, whitespace and actual LF/CRLF bytes built in memory. Check a failed field leaves the source identical.

<a id="T002" name="T002"></a>

### T002 — Support sizing in the shared element style pipeline

**Code** `src/mutator/codegen.ts`, `src/mutator/write-checks.ts`, `src/parser/grammar.ts`, `src/query/style-read.ts`.

**Suggested test paths** `tests/types/style-contract.ts`, `tests/mutator/style-merge.test.ts`, `tests/mutator/deployment-instances-write.test.ts`.

**Mechanism.** Add `SizingProperty` to the common element style AST reader, the grammar-backed validator and the generator field order. Keep the range-based merge and the relationship style field set. Reuse these paths in kind and view consumers. Defer kind field deletion and CLI shape routing to their respective tasks.

**Gate.** Element bodies and deployment node and instance bodies support creation with `fixed`, change to `auto`, and retain sizing on an unrelated patch. The reported own and effective styles distinguish the field where it is written. The wrong keyword fails on the sizing field and relationship-style writes reject it. The standalone type admits both values only in element styles.

<a id="T003" name="T003"></a>

### T003 — Index written specification details in workspace order

**Code** `src/query/workspace-index.ts`, `src/query/kind-specs.ts`, `src/query/query.ts`, `src/query/types.ts`, `src/mutator/mutator.ts`, `src/index.ts`.

**Suggested test paths** `tests/query/spec-defaults-read.test.ts`, `tests/query/deployment-specification-read.test.ts`, `tests/helpers/likec4-model.ts`.

**Mechanism.** Add source declaration entries using the existing workspace document order and AST/CST ranges. Track the selected detail and all occurrences separately. Use the existing winning kind records, read notation with LikeC4's kind text normalization, and attach the per-kind style and relationship `multiple`. Populate each summary's ordered details from its names and winning records. Keep `C4Query.getSpecification()` document-local and `LikeC4Mutator.getSpecification()` workspace-wide. Define the tag and color winner here and reuse it in palette validation and regression fixtures: the first written occurrence in each document is its candidate and the last contributing document supplies the definition. Collect tag colors by AST branch and custom color literals by their CST span. Use source spelling for both, including recovered candidates.

**Gate.** Existing name lists and per-entity behavior are retained. Unused kinds and a color-only specification are observable. The recovery fixtures distinguish same-document first and later-document winner, including invalid source candidates and inherited-key names. Valid tag and palette cases separately check normalized values and presence in the upstream model. Assertions identify definition provenance and stable ordering when the files are loaded in an order different from LikeC4's merge order.

<a id="T004" name="T004"></a>

### T004 — Edit notation and each kind's grammatical style fields

**Code** `src/mutator/specification-ops.ts`, `src/mutator/style-ops.ts`, `src/mutator/mutator.ts`, `src/index.ts`.

**Suggested test paths** `tests/mutator/spec-defaults-write.test.ts`, `tests/query/spec-defaults-relations-read.test.ts`, `tests/helpers/likec4-model.ts`.

**Mechanism.** Route element and deployment defaults through their first nested style block, with body/block insertion when needed. Route relationship style entries directly to the kind body and handle top-level `multiple` separately, using the existing first occurrence rule for reads. Update only supplied fields and clear every copy in the effective placement on a null patch. Retain an emptied first style block when removing it would activate a later one. Compose body and style edits before committing. Route notation and kind text through T001. Feed the exact prospective normalized relationship-kind title to the existing extension-attachment guard before the edit group is published.

**Gate.** Each kind family supports adding, replacing and removing its allowed style fields and notation, including first-block semantics, repeated fields, `agent`, sizing and both Boolean values. Remove, omit and set `false` are distinguishable for `multiple`. Kind settings read back immediately in the same workspace. Compare the valid model, deployment and relationship projections with the upstream model, using the kind record for relationship `multiple`. Own overrides and unaffected fields survive. A duplicate kind, an incompatible field or a Markdown kind-title edit that changes extension attachment rejects with the correct field and unchanged files.

<a id="T005" name="T005"></a>

### T005 — Write palette and tag declarations with a project-wide reference guard

**Code** `src/parser/grammar.ts`, `src/query/workspace-index.ts`, `src/mutator/specification-ops.ts`, `src/mutator/write-checks.ts`, `src/mutator/mutator.ts`, `src/index.ts`.

**Suggested test paths** `tests/mutator/specification-write.test.ts`, `tests/mutator/write-value-checks.test.ts`.

**Mechanism.** Probe a single complete grammar declaration and its token spans for `CustomColorId`, tag color and color literals. Apply the pinned converted hex length check and RGB/RGBA range checks. Apply the inherited-property rule in FR-002 and distinguish literal, theme and declared custom branches when validating color values. Use T003 for lookup and duplicate refusal and the existing specification placement helpers for additions. Update the color token or optional tag-color clause in place. Scan all loaded ASTs for typed custom color references with CST locations, including AST subtrees opaque to the existing query model. Keep the palette proof independent of name text in comments and string tokens. Refuse on `name` with recoverable reference locations or syntax diagnostic locations when recovery leaves the scan unreliable. Refresh declaration and reference availability after every successful edit.

**Gate.** Round-trip custom literals, tag literals/theme/custom references and palette placement in explicit/default files. Compare valid computed declarations independently of T003's source recovery fixtures. Cover converted hex edge cases, component bounds, inherited property names, undeclared tokens, injection-shaped input, duplicates, and unused removal. Referenced colors fail with typed locations spanning specification, model, deployment, view, globals and an opaque-but-recoverable use. Comment and string mentions alone allow removal. Failure leaves the declaration byte-identical.

<a id="T006" name="T006"></a>

### T006 — Route element and deployment declaration text and split the model icon placements

**Code** `src/mutator/element-ops.ts`, `src/mutator/deployment-ops.ts`, `src/mutator/codegen.ts`, `src/mutator/mutator.ts`, `src/query/query.ts`, `src/query/style-read.ts`, `src/query/types.ts`.

**Suggested test paths** `tests/mutator/repeated-string-properties.test.ts`, `tests/mutator/style-body-icon.test.ts`, `tests/mutator/deployment-nodes-update-remove.test.ts`.

**Mechanism.** Apply T001 to each source text slot selected for a patch. On a move from a positional field to a body, use the declaration's inline anchor and the upstream precedence to remove the masking value and retain the other positional fields in their roles. Rehome displaced values if an earlier token must be vacated, preserving their effective meanings, escaping and form within the grammar. Preserve existing body placement and the form of each rewritten body copy under US-6. Combine body insertions for mixed text, icon and style patches. Read the first body and first style-block icon separately, then reuse the existing own/effective merge. Target the body only from `bodyIcon` on model elements and continue routing deployment `style.icon` updates through their existing compatibility option. Validate body icons with the existing catalog and URI checks.

**Gate.** Model elements, deployment nodes and instances support both forms in all legal body slots with the requested values surviving positional precedence. Cover an occupied header with multiple positional values and an existing body copy. Verify model title escapes with upstream implicit view paths and preserve nearby comments and final newline state. Set and change each icon placement independently or together, then clear the body icon. Verify `none`, fallback to the style block and kind, and rejection of invalid built-ins and URIs. Deployment writes with a body icon retain existing behavior.

<a id="T007" name="T007"></a>

### T007 — Preserve relationship text, selection and extension attachment

**Code** `src/mutator/relationship-ops.ts`, `src/mutator/relationship-selector.ts`, `src/mutator/codegen.ts`, `src/mutator/mutator.ts`, `src/query/relation-extends.ts`, `src/query/deployment-query.ts`.

**Suggested test paths** `tests/mutator/relationship-extends-write.test.ts`, `tests/mutator/relationship-selector.test.ts`, `tests/mutator/relationship-inline-description-technology.test.ts`, `tests/mutator/deployment-relationships-write.test.ts`.

**Mechanism.** Route relation text through T001 with logical and deployment precedence, including existing deployment fields whose inline spelling is ignored. Update selectors with an exact inline-title path and a normalized declared body-only path for logical relations, preserving kind/direction/position and ambiguity checks. Derive the prospective effective identity from the candidate source, including kind fallback. Validate any replacement extension title in its ordinary `String` grammar and compare its decoded fingerprint before assembling the multi-file edit. Preserve existing source and destination attachment guards. Map title-related semantic refusals to `label` and commit the complete edit group under the snapshot boundary.

**Gate.** Both relation families support tagged and inferred text, keeping sibling values and placements effective. Verify ordinary exact inline matches, normalized body selection, precise-position and ambiguity cases, and deployment's effective-title selector. A valid retarget preserves the same attached contributions, and a later update or removal can address the body-only title. Unrepresentable extension titles and collisions reject on `label` with byte identity of all files.

<a id="T008" name="T008"></a>

### T008 — Complete sizing and Markdown notation in view and global rule families

**Code** `src/mutator/rule-specs.ts`, `src/mutator/global-ops.ts`, `src/mutator/view-ops.ts`, `src/mutator/codegen.ts`, `src/mutator/write-checks.ts`, `src/query/view-query.ts`, `src/query/globals-query.ts`.

**Suggested test paths** `tests/mutator/view-styles-write.test.ts`, `tests/mutator/views-blocks-write.test.ts`, `tests/mutator/globals-rules.test.ts`, `tests/query/view-rules-read.test.ts`.

**Mechanism.** Use T002's style data for view, shared and global rules, including style-group members and AST-backed reads of element `with { }`. Keep predicate text as whole DSL and use the existing placement-specific grammar probe and semantic checks. Preserve Markdown tags in applicable predicate fields and fold element-predicate `summary` and `description` into the same description slot in source order. Use T001 for notation generation and patch each existing notation occurrence using its own CST value. A whole-rule replacement uses the new rule's input. Keep view group titles plain and keep existing placement and addressing rules.

**Gate.** Both sizing values round-trip across the remaining legal style classes and invalid sizing fails at the field or predicate, including a relationship-style rejection. Test independent model and view style values. Verify element and relationship predicate text forms, notes, notation and the last applicable description value in view and global predicate inputs. Deployment-view `with { }` still rejects. Structured rule operations and shared/global style operations preserve or explicitly change notation form, with valid source and retained unrelated rules and placements.

<a id="T009" name="T009"></a>

### T009 — Edit supported dynamic step text in its effective slot

**Code** `src/mutator/step-ops.ts`, `src/mutator/codegen.ts`, `src/mutator/mutator.ts`, `src/query/view-query.ts`.

**Suggested test paths** `tests/mutator/view-steps-add.test.ts`, `tests/mutator/view-steps-update.test.ts`, `tests/query/view-steps-read.test.ts`.

**Mechanism.** Apply T001 to `title`, `description`, `technology`, `notes` and `notation` for step construction and patching, including steps in parallel blocks and supported chain segments. Distinguish positional title tokens from body title CST ranges and keep the body-over-positional precedence. Place Markdown in the body, preserve the effective slot for an ordinary update, and clear all written titles for `null`. Preserve existing selectors, chain boundaries and step reference guards.

**Gate.** Validate creation and patches across the supported step forms, including mixed-form title copies, body Markdown replacement, explicit ordinary text, title removal restoring fallback, and both notes and notation. Check the AST placements and independently compare the computed step title and content, with untouched neighbours and endpoint order preserved.

<a id="T010" name="T010"></a>

### T010 — Keep Boolean metadata typed through body writes and contribution merges

**Code** `src/mutator/metadata-ops.ts`, `src/mutator/codegen.ts`, `src/mutator/write-checks.ts`, `src/mutator/extend-ops.ts`, `src/mutator/deployment-ops.ts`, `src/mutator/mutator.ts`, `src/query/extend-merge.ts`, `src/query/relation-extends.ts`, `src/query/deployment-query.ts`, `src/query/types.ts`, `src/index.ts`.

**Suggested test paths** `tests/mutator/metadata-values.test.ts`, `tests/mutator/metadata-first-block-edits.test.ts`, `tests/mutator/metadata-multiline.test.ts`, `tests/helpers/likec4-model.ts`.

**Mechanism.** Separate typed source and effective reads from input shapes. Guard against interpreting an incomplete recovered attribute as a written `false` by checking the AST branch and Boolean token. Keep first-block and last-occurrence rules for declarative maps and typed grouping/merge for effective maps. Retain ordered source occurrences internally for reuse by T011. Use T001 for metadata strings, choosing existing scalar or per-index array form from the first edited occurrence. Reuse the existing attribute-level edit and extension-clear paths across logical and deployment mutations. Keep user arrays limited to text items and report the exact rejected index.

**Gate.** Verify round trips through creation, patch and extension across logical and deployment entity families. Bare `true` and `false` differ from quoted spellings in written AST, declared map and effective library values. In the independent computed assertion, the US-5 sample computes to `['false', 'false']` in one body and `'false'` across declaration and extension. Exercise first-block/repeated-key semantics, tagged array elements, array/scalar replacement, null removal, rejected Boolean array positions and byte preservation of unpatched entries and comments.

<a id="T011" name="T011"></a>

### T011 — Copy inherited instance metadata with its provenance

**Code** `src/mutator/metadata-ops.ts`, `src/mutator/element-ops.ts`, `src/mutator/mutator.ts`, `src/query/extend-merge.ts`, `src/query/deployment-query.ts`.

**Suggested test paths** `tests/mutator/deployment-instances-write.test.ts`, `tests/query/deployment-instances-read.test.ts`.

**Mechanism.** In the existing instance copy-on-write branch, use T010's ordered declaration and extension occurrences to retain the provenance of each surviving typed value and its representable form. Apply the same grouping and merge rules to pick source occurrences, including retained repeats and the first representative of a deduplicated value. Build an internal instance-body edit from the contribution and patch. Preserve source arrays when they represent the retained values, and use repeated attributes when the effective array includes Boolean items. Use T001 to preserve decoded content when copying between files with different line endings. After staging, compare unpatched inherited keys with the previous typed read and check patched keys with the requested normalization. Restore the snapshot when the result fails the metadata read checks, including an unset defeated by fallback.

**Gate.** An inherited array built from a declaration and extension preserves typed values, key and value order, and the representable string forms while a different key is patched. Validate the new source. Separately verify the upstream model now computes the new body, including the US-5 pair for which the previous inherited scalar becomes a repeated string array. Exercise failed unset and failed normalized upsert, with serialization and reads unchanged after rejection.

<a id="T012" name="T012"></a>

### T012 — Expose and validate all changed operations in apply and CLI

**Code** `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/encoding.ts`, `src/cli/operation-commands.ts`, `src/cli/read-commands.ts`, `src/cli/program.ts`.

**Suggested test paths** `tests/cli/cli-operation-commands.test.ts`, `tests/cli/cli-apply-validation.test.ts`, `tests/cli/cli-apply-specification.test.ts`, `tests/cli/cli-read-commands.test.ts`.

**Mechanism.** Extend the typed operation field table and nested validators with the contracts above. Route the new declaration operations through the shared runner and add explicit text and nullable Boolean field encodings. Register all alternative flags in the collision check. Validate required scalar input after alternative decoding when either text flag satisfies it. Connect supplied flag names to field errors and route library errors through the existing indexed batch path. Retain the one-mutator batch and output-after-success control flow, and expose the structured read summary through the existing read command.

**Gate.** The shared library contracts are reachable through the corresponding `apply` and standalone operation arguments. Equivalent requests yield the same files and results. Tagged opt-in and existing plain flags handle JSON-looking text, and mutually exclusive flags, malformed tagged values, nesting, nullability and array items produce the correct field paths. A valid batch can reference a color added earlier. A later rejected operation following a valid cross-file write exits 1, names `mutations[i].<path>`, preserves all original bytes and creates no output files or directory. The successful changed CLI fixtures pass the pinned validator.

<a id="T013" name="T013"></a>

### T013 — Document the new contracts and prepare the release version

**Files** `README.md`, `CHANGELOG.md`, `package.json`, `package-lock.json`, `docs/likec4-coverage.md`.

**Mechanism.** Document the public types, CLI and batch controls, the source/computed distinctions, and the legal placements and limits from US-1–US-6. Include migration examples for the model-body icon shortcut and for Boolean metadata read narrowing, with the inherited copy normalization difference. Update the npm package and root lockfile version to 0.14.0 and reconcile the coverage document's release version and affected rows with SC-008. Cover specification declarations, color references and literals, body icons, kind and element-style fields, sizing at each legal placement, Boolean metadata, all three text-form rows, notes and notation. Keep the existing grammar hashes and update the text-form notes.

**Gate.** README and changelog examples agree with the accepted library and CLI contracts and identify both breaking changes. The coverage report records each affected production and placement class in SC-008 and keeps its plain-only and element-body notation limits explicit. `npm run lint` passes type, script and grammar coverage checks, and `npm run build` produces the library declarations and CLI bundle for the release version.

## Stream, groups and build order

| Stream | Repository | Group | Ordered tasks | Group scope |
| --- | --- | --- | --- | --- |
| Library and CLI | likec4-mutator | Text, style and source index foundations | T001 → T002 → T003 | Shared form handling, field vocabulary and declaration records |
| Library and CLI | likec4-mutator | Specification writes | T004 → T005 | Kind, tag and palette mutations using the same placement and declaration index |
| Library and CLI | likec4-mutator | Declaration and view consumers | T006 → T007 → T008 → T009 | CST editing and effective text/style reads across model, deployment and views |
| Library and CLI | likec4-mutator | Typed metadata | T010 → T011 | Shared value representation and its inherited-instance consumer |
| Library and CLI | likec4-mutator | Public commands and release documentation | T012 → T013 | Shared entry points followed by their documentation and version checks |

| Task | Required predecessors |
| --- | --- |
| T001 | — |
| T002 | — |
| T003 | T002 |
| T004 | T001, T002, T003 |
| T005 | T002, T003 |
| T006 | T001, T002 |
| T007 | T001 |
| T008 | T001, T002 |
| T009 | T001 |
| T010 | T001 |
| T011 | T010 |
| T012 | T004, T005, T006, T007, T008, T009, T011 |
| T013 | T012 |

Use the sequential order T001 through T013. Validate the shared text, style and declaration mechanisms after T003, then the library contracts after T011. Validate the CLI equivalents and release checks after T013. Build waves keep groups together, with the wave count set once all implementation and test assignments are known.

## Acceptance gates by class

| Class | Gate |
| --- | --- |
| Source form and grammar | In Vitest, use the pinned parser and validator for all legal changed-write families. Assert the corresponding AST node, placement, token form or source range. Exercise whole-value validation, disallowed positions, ambiguous addresses and unrecoverable input with named fields. |
| Computed values and source recovery | Assert valid effective values with LikeC4 ModelBuilder and check declared values independently. In recovered duplicate fixtures, check the source candidates and guard behavior. Exercise the metadata coercion/grouping cases in T010 and the separate materialized-instance computation in T011. |
| Preservation and atomicity | Compare targeted bytes such as comments, line endings, other properties and surviving metadata entries. For rejection require unchanged serialized reads/files, including cross-file retargets and batch failures. Build CRLF bytes in fixture data. |
| API, CLI and build | Cover the exported signatures with the existing type checks and public behavior tests. Run the configured project unit checks and `npm run lint` and `npm run build`. |
| Mutation sensitivity | After passing unit checks, use the configured project mutation command with the saved release baseline. Confirm the run measured implementation changes and inspect the surviving mutants for uncovered behavior. |

## Risks and rollback

- Positional text movement can change precedence or attachment. Verify the staged AST, prospective effective value and relationship identity before retaining the edit.
- Metadata copy-on-write can change fallback and upstream grouping. Check the typed before/after values and the independent computed value from the resulting body.
- Syntax recovery can hide references. Refuse a palette removal when a reliable workspace-wide scan is unavailable.
- Rejected writes restore the current in-memory workspace. A rejected batch leaves output untouched. Before release, a regression can be rolled back by reverting the affected dependent changes as one compatible set.

## Specification follow-ups

| Item | Coverage |
| --- | --- |
| RES-spec-1 | T011 checks typed preservation and the independent grouping of the new instance body. |
| RES-spec-2 | T003 exercises source-order recovery separately from the valid computed tag and palette comparisons in T003 and T005. |
| RES-spec-3 | T003 and T005 keep source and computed palette checks distinct. T010 and T011 compare metadata source branches, typed effective values, and computed grouping and merging. |

## Requirements traceability

| Requirement | Tasks |
| --- | --- |
| US-1 | T003, T004, T012 |
| US-2 | T002, T004, T008, T012 |
| US-3 | T003, T005, T012 |
| US-4 | T006, T012, T013 |
| US-5 | T010, T011, T012, T013 |
| US-6 | T001, T004, T006, T007, T008, T009, T010, T012 |
| FR-001 | T003, T004, T005 |
| FR-002 | T005, T012 |
| FR-003 | T002, T004, T006 |
| FR-004 | T001, T002, T004–T012 |
| FR-005 | T001, T004–T012 |
| FR-006 | T001, T004–T011 |
| INV-1 | T001, T002, T004–T012 |
| INV-2 | T002–T011 |
| INV-3 | T001, T004–T012 |
| SC-001 | T003, T004, T012 |
| SC-002 | T002, T004, T008, T012 |
| SC-003 | T003, T005, T012 |
| SC-004 | T006, T012, T013 |
| SC-005 | T010, T011, T012 |
| SC-006 | T001, T004, T006–T010, T012 |
| SC-007 | T012 and the successful-write validator gates |
| SC-008 | T013 and the unit and mutation gates |
| FOR-PLAN · separate metadata grouping and merge fixtures | T010, T011 |
| FOR-PLAN · relationship kind record and icon precedence | T004, T006 |
| FOR-PLAN · rejected batch following a valid cross-file operation | T012 |
| FOR-PLAN · view and model title projection and folder splitting | T001, T006 |
