# Implementation plan for specification styling and lossless text writes

**Target** likec4-mutator 0.14.0 · **Requirements** [Specification](spec.md) · **Grammar** LikeC4 1.60.0

## Approach

Use the installed grammar and CST spans to recognize and edit the written form. Extend the workspace indexes and readers for source declarations, reuse fieldwise edits and the existing atomic write boundary, and expose the new library inputs through the shared operation table. Compare successful writes with the pinned validator and compare computed properties with LikeC4 at the projection appropriate to each property. [Grammar and model evidence](spikes/grammar-compatibility.md), [LikeC4 view title and folder syntax](https://github.com/likec4/likec4/blob/v1.60.0/apps/docs/src/content/docs/dsl/Views/organize.mdx).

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
| Specification summaries | Extend `SpecificationInfo` with ordered `elementKindDetails`, `relationshipKindDetails`, `deploymentNodeKindDetails`, `tagDetails` and `colors` arrays. T003 defines how the local and workspace summaries select details. Reuse the three kind defaults types and add `notation` to `KindDefaults`. Tag details include `name`, optional declared `color`, `file` when known and `sourceRange`. Color details include `name`, raw `value` and the same provenance. Keep existing name arrays and each existing kind getter's computed semantics and previously returned fields. |
| Palette declarations | `addTag(name, { file?, color? })`; `updateTag(name, { color: string \| null })`; `addColor(name, value, { file? })`; `updateColor(name, value)`; `removeColor(name)`. Use `SpecificationWriteResult` for declaration writes. Batch fields are `name`, `color`, `value` and `file` where applicable. Standalone controls are `add-tag --name <name> [--file <file>] [--color <color>]`, `update-tag --name <name> (--color <color> \| --unset-color)`, `add-color --name <name> --value <literal> [--file <file>]`, `update-color --name <name> --value <literal>` and `remove-color --name <name>`. The existing `get-specification --json` exposes the new structured details. |
| Metadata | Export `MetadataInput` for create maps with values `TextInput \| boolean \| TextInput[]`; keep `MetadataPatch` for the same inputs plus per-key `null`. Widen exported `MetadataMap` for the effective value `string \| boolean \| (string \| boolean)[]` and expose `DeclaredMetadataMap` for `string \| boolean \| string[]`. Check nonempty write arrays at runtime. Keep `--metadata <json>` and existing nested JSON controls. T010 delivers text forms and shared validation. T011 widens the public metadata types together with the internal inherited-value writer. |
| Standalone scalar text | Keep `--<field> <text>` literal and the existing `--unset-<field>` where available. Add opt-in `--<field>-text <json>` for a tagged object, using the actual existing flag name as the prefix, for example `--title-text '{"md":"Heading"}'` and `--label-text '{"txt":"reads"}'`. Supply at most one form per field. Existing JSON options such as `--patch`, `--rule`, `--style`, `--step` and `--steps` take the supported nested values directly. |

## Implementation tasks

Code changes compile. The task gates describe expected behavior and the suggested test paths identify existing coverage and possible locations for new checks. The forthcoming test matrix will define the assertions, fixture paths and ownership of each test case file. Shared test helpers can be extended alongside the relevant implementation tasks in their sequential order. Check the changed field and the specific surrounding source whose preservation is required through existing public operations or generators. On valid, successful changed writes in these fixtures, call the pinned validator with layout disabled and require zero errors. Recovered-input cases use source assertions under their own gates. Successful cases involving a recoverable name can use valid but currently unsupported syntax.

<a id="T001" name="T001"></a>

### T001 — Introduce the shared text formatter and connect view titles and descriptions

**Code** `src/mutator/text-values.ts` (new), `src/mutator/codegen.ts`, `src/mutator/view-ops.ts`, `src/mutator/mutator.ts`, `src/query/likec4-text.ts`, `src/query/view-query.ts`, `src/index.ts`.

**Suggested test paths** `tests/mutator/views-update-properties.test.ts`, `tests/mutator/title-slash.test.ts`.

**Mechanism.** Add a grammar-aware text formatter that takes the input field, destination slot, existing CST value and containing line ending when available. Select source form once per written slot using US-6 and prefer the existing Markdown delimiter. Reuse the installed converter by reparsing candidate tokens in a matching grammar slot and checking the AST branch and content after the applicable normalization. Generate safe quote and backslash sequences for delimiter runs and preserve meaningful internal whitespace. Use the view string properties as the first consumer. Apply the existing title slash convention with separate ordinary and Markdown encodings, and use the corresponding title projection and views-block folder prefix when validating the result.

**Gate.** Creation and edits for the three existing view types pass the source-form and computed-title/description comparisons. Independently check folder path, literal slash and multi-line AST title. The codec covers default form, both existing delimiters, explicit override, invalid tags or unrepresentable text, interior indentation and blank lines, escapes, whitespace and actual LF/CRLF bytes built in memory. Check a failed field leaves the source identical.

<a id="T002" name="T002"></a>

### T002 — Activate sizing across the shared element style pipeline

**Code** `src/mutator/codegen.ts`, `src/mutator/write-checks.ts`, `src/parser/grammar.ts`, `src/query/style-read.ts`, `src/query/view-query.ts`, `src/query/types.ts`, `src/mutations-file.ts`.

**Suggested test paths** `tests/types/style-contract.ts`, `tests/mutator/style-merge.test.ts`, `tests/mutator/view-rules-update.test.ts`, `tests/mutator/view-styles-write.test.ts`, `tests/query/view-styles-read.test.ts`, `tests/query/views-blocks-read.test.ts`, `tests/query/globals-read.test.ts`, `tests/helpers/likec4-model.ts`.

**Mechanism.** Add `SizingProperty` to the common element-style AST reader, grammar-backed validator, generator field order and structured style validation for existing operations. Apply the same field in the current view and global consumers, including parsed element predicates, shared styles and style groups. Keep relationship style fields separate and reuse the range-based merge. Update the affected view/global read and write expectations in this delivery and include sizing in the upstream oracle for rules, predicates and globals. T004 owns kind field edits.

**Gate.** For model and deployment bodies and the legal existing view, shared, global and element-predicate placements listed in US-2, verify read presence and both values, a change to `auto` and retention under an unrelated patch. Assert that the body and view values can differ. Existing structured style patches accept sizing and preserve their existing null-removal rules. Use an invalid keyword for rejection coverage on the sizing field and check relationship-style and deployment-predicate restrictions. Verify the view and global results against the pinned LikeC4 projections with sizing included.

<a id="T003" name="T003"></a>

### T003 — Index written specification details for local and workspace reads

**Code** `src/query/workspace-index.ts`, `src/query/kind-specs.ts`, `src/query/query.ts`, `src/query/types.ts`, `src/mutator/mutator.ts`, `src/index.ts`.

**Suggested test paths** `tests/query/query.test.ts`, `tests/query/spec-defaults-read.test.ts`, `tests/query/deployment-specification-read.test.ts`, `tests/helpers/likec4-model.ts`.

**Mechanism.** Build per-document candidates and all named occurrences from the AST and CST. Retain document identity so `C4Query.getSpecification()` can use only that document’s entries and known file even when given a shared index. Keep its existing name lists in local source order, including repetitions. For the workspace summary, preserve the existing unique name lists in first-seen load and source order, then look up each detail using the selected declaration from LikeC4 document order. Order the new detail arrays by first-seen names within their own summary. Within a document keep the last declaration of an element or deployment-node kind and the first declaration of a relationship kind. In the workspace, use the last contributing document. Attach kind notation, style and relationship `multiple`. For tags and colors use the first written declaration in each document and the last contributing document for a workspace winner. Read tag color branches and custom color literals from CST spans. For valid fixtures expose `ModelBuilder.computeModel()` projections `$data.specification.customColors` and `$data.specification.tags` through the oracle. Those carry LikeC4’s computed color values and assigned tag colors.

**Gate.** Unused kinds and a color-only specification are observable. Check conflicting kinds, tags and colors across two loaded documents with load order different from LikeC4 merge order. Verify a local query with the shared index and the workspace summary independently for ordered names, selected field values and provenance. Include same-document duplicate, invalid source candidate and inherited-key recovery examples. Compare normalized palette and tag values and membership separately using the computed projections for valid inputs.

<a id="T004" name="T004"></a>

### T004 — Edit notation and each kind's grammatical style fields

**Code** `src/mutator/specification-ops.ts`, `src/mutator/style-ops.ts`, `src/mutator/mutator.ts`, `src/index.ts`.

**Suggested test paths** `tests/mutator/spec-defaults-write.test.ts`, `tests/query/spec-defaults-relations-read.test.ts`, `tests/helpers/likec4-model.ts`.

**Mechanism.** Route element and deployment defaults through their first nested style block, with body/block insertion when needed. Route relationship style entries directly to the kind body and handle top-level `multiple` separately, using the existing first occurrence rule for reads. Update only supplied fields and clear every copy in the effective placement on a null patch. Retain an emptied first style block when removing it would activate a later one. Compose body and style edits before committing. Route notation and kind text through T001. Feed the exact prospective normalized relationship-kind title to the existing extension-attachment guard before the edit group is published.

**Gate.** Each kind family supports adding, replacing and removing its allowed style fields and notation, including first-block semantics, repeated fields, `agent`, sizing and both Boolean values. Remove, omit and set `false` are distinguishable for `multiple`. Kind settings read back immediately in the same workspace. Compare the valid model, deployment and relationship projections with the upstream model, using the kind record for relationship `multiple`. Own overrides and unaffected fields survive. A duplicate kind, an incompatible field or a Markdown kind-title edit that changes extension attachment rejects with the correct field and unchanged files.

<a id="T005" name="T005"></a>

### T005 — Write palette and tag declarations with a project-wide reference guard

**Code** `src/parser/grammar.ts`, `src/query/workspace-index.ts`, `src/mutator/specification-ops.ts`, `src/mutator/write-checks.ts`, `src/mutator/mutator.ts`, `src/index.ts`, `src/mutations-file.ts`, `src/operations/run-operation.ts`.

**Suggested test paths** `tests/mutator/specification-write.test.ts`, `tests/mutator/write-value-checks.test.ts`, `tests/helpers/likec4-model.ts`, `tests/cli/cli-operation-commands.test.ts`.

**Mechanism.** Probe a single complete grammar declaration and its token spans for `CustomColorId`, tag color and color literals. Apply the pinned converted hex length check and RGB/RGBA range checks. Apply the inherited-property rule in FR-002 and distinguish literal, theme and declared custom branches when validating color values. Use T003 for lookup and duplicate refusal and the existing specification placement helpers for additions. Update the color token or optional tag-color clause in place. Scan all loaded ASTs for typed custom color references with CST locations, including AST subtrees opaque to the existing query model. Keep the palette proof independent of name text in comments and string tokens. Refuse on `name` with recoverable reference locations or syntax diagnostic locations when recovery leaves the scan unreliable. Refresh declaration and reference availability after every successful edit.

Register `updateTag`, `addColor`, `updateColor` and `removeColor` in the typed operation table, strict decoder and shared runner. Extend `addTag` with its optional color, preserving the existing file placement. The table generates the standalone commands, flags and help, including `--unset-color` for `updateTag`.

**Gate.** Round-trip custom literals, tag literals/theme/custom references and palette placement in explicit/default files. Using T003’s computed projections, check palette membership after add and update and compare a written RGB/RGBA spelling with the computed color values for an independently specified canonical literal. After unused removal, check that the name is absent from source details and the computed palette, with a neighbouring color still present. After clearing a tag color, check that the tag remains in the source details and computed tag map, its source color is absent, and its assigned computed color agrees with LikeC4 for an equivalent valid fixture where the tag never had a color. Cover converted hex edge cases, component bounds, inherited property names, undeclared tokens, injection-shaped input and duplicate refusal. Referenced colors fail with typed locations spanning specification, model, deployment, view, globals and an opaque-but-recoverable use. Comment and string mentions alone allow removal. Failure leaves the declaration byte-identical.

Row 60 checks the generated command and help coverage, and compares standalone and `apply` palette writes with independent source and result expectations. It includes `addTag` with and without a color.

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

### T008 — Preserve text forms in view and global rules and predicates

**Code** `src/mutator/rule-specs.ts`, `src/mutator/global-ops.ts`, `src/mutator/view-ops.ts`, `src/mutator/codegen.ts`, `src/mutator/write-checks.ts`, `src/query/view-query.ts`, `src/query/globals-query.ts`.

**Suggested test paths** `tests/mutator/view-styles-write.test.ts`, `tests/mutator/views-blocks-write.test.ts`, `tests/mutator/globals-rules.test.ts`, `tests/query/view-rules-read.test.ts`.

**Mechanism.** Keep predicate text as whole DSL and use the existing placement-specific grammar probe and semantic checks. Preserve Markdown tags in applicable predicate fields and fold element-predicate `summary` and `description` into the same description slot in source order. Use T001 for notation generation and patch each existing notation occurrence using its own CST value. A whole-rule replacement uses the new rule’s input. Keep view group titles plain, keep existing placement and addressing rules, and reuse the style pipeline from T002.

**Gate.** Verify element and relationship predicate text forms, notes, notation and the last applicable description value in view and global predicate inputs. Deployment-view `with { }` still rejects. Structured view rule, shared-style and global-style operations preserve or explicitly change notation form, with valid source and untouched neighbouring rules. Check a mixed notation and sizing patch and retention of sizing when notation alone changes.

<a id="T009" name="T009"></a>

### T009 — Edit supported dynamic step text in its effective slot

**Code** `src/mutator/step-ops.ts`, `src/mutator/codegen.ts`, `src/mutator/mutator.ts`, `src/query/view-query.ts`.

**Suggested test paths** `tests/mutator/view-steps-add.test.ts`, `tests/mutator/view-steps-update.test.ts`, `tests/query/view-steps-read.test.ts`.

**Mechanism.** Apply T001 to `title`, `description`, `technology`, `notes` and `notation` for step construction and patching, including steps in parallel blocks and supported chain segments. Distinguish positional title tokens from body title CST ranges and keep the body-over-positional precedence. Place Markdown in the body, preserve the effective slot for an ordinary update, and clear all written titles for `null`. Preserve existing selectors, chain boundaries and step reference guards.

**Gate.** Validate creation and patches across the supported step forms, including mixed-form title copies, body Markdown replacement, explicit ordinary text, title removal restoring fallback, and both notes and notation. Check the AST placements and independently compare the computed step title and content, with untouched neighbours and endpoint order preserved.

<a id="T010" name="T010"></a>

### T010 — Validate every metadata write and preserve metadata text forms

**Code** `src/mutator/metadata-values.ts` (new), `src/mutator/metadata-ops.ts`, `src/mutator/codegen.ts`, `src/mutator/write-checks.ts`, `src/mutator/element-ops.ts`, `src/mutator/relationship-ops.ts`, `src/mutator/extend-ops.ts`, `src/mutator/deployment-ops.ts`, `src/mutator/mutator.ts`, `src/mutations-file.ts`, `src/index.ts`.

**Suggested test paths** `tests/mutator/metadata-values.test.ts`, `tests/mutator/metadata-first-block-edits.test.ts`, `tests/mutator/metadata-multiline.test.ts`, `tests/mutator/update-relationship.test.ts`, `tests/mutator/deployment-instances-write.test.ts`, `tests/cli/cli-apply-validation.test.ts`.

**Mechanism.** Use one metadata input validator before generating or editing metadata. Put the shared shape checks in a leaf module used by the field validator, public generators and structured write decoder. Route logical element, relationship and extension operations and the existing deployment callers through it. Distinguish create and patch nullability, reject empty arrays on the key, and report invalid text, Boolean array members and other invalid items with the array index. Use T001 for text writes and select the previous scalar or per-index form from the first edited occurrence. Keep the existing attribute-level edit and extension-clear paths, and expose ordered source occurrences internally for T011. This delivery adds metadata text forms while retaining the current read representation. Keep the instance’s existing metadata post-write check and use the destination’s normalized decoded text when comparing a tagged patch with the read value.

**Gate.** Each existing public metadata family can write plain, inferred and tagged text at both scalar and array positions. Verify the first-occurrence form, scalar/array conversion, null removal and retention of unpatched entries and comments across blocks. Verify that a later block stays hidden when the first block is emptied. Through a logical relationship write that previously bypassed `checkMetadata` and an existing checked deployment write, reject a Boolean array item on `metadata.<key>[i]` and an empty array on `metadata.<key>`. Check field paths and unchanged bytes for both routes. Exercise the shared decoded path and the current inherited metadata update.

<a id="T011" name="T011"></a>

### T011 — Publish typed Boolean metadata with inherited instance materialization

**Code** `src/mutator/metadata-values.ts`, `src/mutator/metadata-ops.ts`, `src/mutator/codegen.ts`, `src/mutator/element-ops.ts`, `src/mutator/mutator.ts`, `src/query/extend-merge.ts`, `src/query/relation-extends.ts`, `src/query/deployment-query.ts`, `src/query/types.ts`, `src/mutations-file.ts`, `src/index.ts`.

**Suggested test paths** `tests/mutator/metadata-values.test.ts`, `tests/mutator/deployment-instances-write.test.ts`, `tests/query/deployment-instances-read.test.ts`, `tests/helpers/likec4-model.ts`.

**Mechanism.** Extend T010’s validator and encoder to accept bare Boolean scalars. Keep arrays limited to text input items. Distinguish the Boolean AST branch and actual Boolean token from a recovered default `false`. Preserve declarative first-block and last-occurrence behavior, and group effective values by type and source order before merging declaration and extension contributions. Widen the public read maps and replace the live inherited-instance copy branch in the same change. Build a separate internal instance-body edit from the patch and retained typed source occurrences. Copy representable string forms and arrays, and express Boolean-containing effective arrays using repeated attributes. Use T001 for cross-file text content and T010’s source occurrence data to retain ordering and the representative values of each merge. Compare the staged typed read with unpatched inherited values and normalized patch values and restore the snapshot if any check fails, including an unset defeated by fallback.

**Gate.** Both bare Booleans round-trip through creation, updates and extensions across logical and deployment metadata write families. Compare each with its quoted spelling in the AST and both library read forms. Assert that LikeC4 computes `['false', 'false']` for the pair written in one body and `'false'` across a declaration and extension. The existing inherited-instance update still works. Also materialize an inherited mixed array with declared and extension values, preserving typed values, order and representable forms. Assert the computed grouping of the resulting body independently, including the US-5 transition from a scalar to a repeated string array. Reject fallback-driven unset or normalized upsert mismatches with unchanged serialization and reads.

<a id="T012" name="T012"></a>

### T012 — Expose and validate all changed operations in apply and CLI

**Code** `src/mutations-file.ts`, `src/operations/run-operation.ts`, `src/cli/encoding.ts`, `src/cli/operation-commands.ts`, `src/cli/read-commands.ts`, `src/cli/program.ts`.

**Suggested test paths** `tests/cli/cli-operation-commands.test.ts`, `tests/cli/cli-apply-validation.test.ts`, `tests/cli/cli-apply-specification.test.ts`, `tests/cli/cli-read-commands.test.ts`.

**Mechanism.** Extend the typed operation field table and nested validators with the remaining contracts above. Use the palette operations registered by T005 in the batch checks and add explicit text and nullable Boolean field encodings. Reuse the metadata validation from T010 and T011 and preserve its key and item index through batch and standalone paths. Register all alternative flags in the collision check. Validate required scalar input after alternative decoding when either text flag satisfies it. Connect supplied flag names to field errors and route library errors through the existing indexed batch path. Retain the one-mutator batch and output-after-success control flow, and expose the structured read summary through the existing read command.

**Gate.** The shared library contracts are reachable through the corresponding `apply` and standalone operation arguments. Equivalent requests yield the same files and results. Tagged opt-in and existing plain flags handle JSON-looking text, and mutually exclusive flags, malformed tagged values, nesting, nullability and array items produce the correct field paths. Check `mutations[i].metadata.<key>[j]` for a rejected Boolean array item and the corresponding standalone flag path. A valid batch can reference a color added earlier. A later rejected operation following a valid cross-file write exits 1, names `mutations[i].<path>`, preserves all original bytes and creates no output files or directory. The successful changed CLI fixtures pass the pinned validator.

<a id="T013" name="T013"></a>

### T013 — Document the new contracts and prepare the release version

**Files** `README.md`, `CHANGELOG.md`, `package.json`, `package-lock.json`, `docs/likec4-coverage.md`.

**Mechanism.** Document the public types, CLI and batch controls, the source/computed distinctions, and the legal placements and limits from US-1–US-6. Include migration examples for the model-body icon shortcut and for Boolean metadata read narrowing, with the inherited copy normalization difference. Update the npm package and root lockfile version to 0.14.0 and reconcile the coverage document's release version and affected rows with SC-008. Cover specification declarations, color references and literals, body icons, kind and element-style fields, sizing at each legal placement, Boolean metadata, all three text-form rows, notes and notation. Keep the existing grammar hashes and update the text-form notes.

**Gate.** README and changelog examples agree with the accepted library and CLI contracts and identify both breaking changes. The coverage report records each affected production and placement class in SC-008 and keeps its plain-only and element-body notation limits explicit. `npm run lint` passes type, script and grammar coverage checks, and `npm run build` produces the library declarations and CLI bundle for the release version.

## Stream, groups and build order

| Stream | Repository | Group | Ordered tasks | Group scope |
| --- | --- | --- | --- | --- |
| Library and CLI | likec4-mutator | Text, style and source index foundations | T001 → T002 → T003 | Shared text handling, sizing activation and local/workspace declaration records |
| Library and CLI | likec4-mutator | Specification writes | T004 → T005 | Kind, tag and palette mutations using the same placement and declaration index |
| Library and CLI | likec4-mutator | Declaration and view consumers | T006 → T007 → T008 → T009 | CST text editing and effective text reads across model, deployment and views, with model-body icon controls |
| Library and CLI | likec4-mutator | Metadata validation and typed materialization | T010 → T011 | Shared validation and text editing followed by one Boolean read/write and inherited materialization delivery |
| Library and CLI | likec4-mutator | Public commands and release documentation | T012 → T013 | Shared entry points followed by their documentation and version checks |

| Task | Required predecessors |
| --- | --- |
| T001 | — |
| T002 | — |
| T003 | T002 |
| T004 | T001, T002, T003 |
| T005 | T003 |
| T006 | T001, T002 |
| T007 | T001 |
| T008 | T001, T002 |
| T009 | T001 |
| T010 | T001 |
| T011 | T001, T010 |
| T012 | T004, T005, T006, T007, T008, T009, T011 |
| T013 | T012 |

T005 uses the source selection and computed palette and tag projections from T003. T011 uses T001 for cross-file text encoding and T010 for metadata validation and source occurrences. T012 consumes the metadata contract delivered by T010 and T011.

Use the sequential order T001 through T013. Validate the shared text, style and declaration mechanisms after T003, then the library contracts after T011. Validate the CLI equivalents and release checks after T013. Build waves keep groups together, with the wave count set once all implementation and test assignments are known.

## Acceptance gates by class

| Class | Gate |
| --- | --- |
| Source form and grammar | In Vitest, use the pinned parser and validator for all legal changed-write families. Assert the corresponding AST node, placement, token form or source range. Exercise whole-value validation, disallowed positions, ambiguous addresses and unrecoverable input with named fields. |
| Computed values and source recovery | Assert valid effective values with LikeC4 ModelBuilder and check declared values independently. In recovered duplicate fixtures, check the source candidates and guard behavior. Exercise the original-body coercion and contribution merge cases and the independent materialized-instance computation in T011. Use T003’s computed palette and tag projections for the valid writes in T005. |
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
| RES-spec-2 | T003 keeps local and workspace source recovery separate from its computed comparison for valid inputs. T005 uses the same computed projections to verify declaration changes. |
| RES-spec-3 | T003 provides the independent computed palette and tag projections. T005 checks presence, removal and assigned fallback against them. T010 checks text forms and input errors. T011 compares metadata source branches, typed effective values and computed grouping and merging. |

## Requirements traceability

| Requirement | Tasks |
| --- | --- |
| US-1 | T003, T004, T012 |
| US-2 | T002, T004, T012 |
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
| SC-002 | T002, T004, T012 |
| SC-003 | T003, T005, T012 |
| SC-004 | T006, T012, T013 |
| SC-005 | T010, T011, T012 |
| SC-006 | T001, T004, T006–T012 |
| SC-007 | T012 and the successful-write validator gates |
| SC-008 | T013 and the unit and mutation gates |
| FOR-PLAN · separate metadata grouping and merge fixtures | T011 |
| FOR-PLAN · relationship kind record and icon precedence | T004, T006 |
| FOR-PLAN · rejected batch following a valid cross-file operation | T012 |
| FOR-PLAN · view and model title projection and folder splitting | T001, T006 |

## Known residuals

| Item | Severity | Verification target | Follow-up |
| --- | --- | --- | --- |
| RES-plan-1 | BLOCKER | T011 publishes the typed metadata contract and inherited instance materialization at the same gate. Cover the existing copy path, mixed typed arrays and rollback. | Test plan review |
| RES-plan-2 | MAJOR | T002 activates sizing across existing consumers and updates affected read and write assertions and LikeC4 projections at activation. | Test plan review |
| RES-plan-3 | MAJOR | T010 checks key and item paths through previously bypassed and already validated writes. T012 checks indexed batch and standalone error paths. | Test plan review |
| RES-plan-4 | MAJOR | T003 checks local and workspace specification detail selection, ordering and provenance with conflicting declarations across files. | Test plan review |
| RES-plan-5 | MAJOR | T005 uses T003’s computed projections to verify palette removal and tag color fallback after clearing the declared color. | Test plan review |
| RES-plan-6 | MAJOR | Check the revised task boundaries and dependencies at the sizing and notation gates in T002 and T008 and the metadata validation and typed materialization gates in T010 and T011. | Test plan review |
