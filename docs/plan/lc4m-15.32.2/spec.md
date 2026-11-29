# Specification styling and lossless text writes

**Status** Ready for planning · **Target** likec4-mutator 0.14.0 · **Language** LikeC4 1.60.0

## Problem and scope

Callers can edit kind defaults and existing styles, but cannot set all kind style properties, manage custom colors or independently edit an element's body icon. `sizing` is missing from the public style model. A structured text update can flatten an existing Markdown value and a metadata write cannot encode a Boolean scalar.

This release covers specification kind styles and notation, custom colors, tag colors, model element body icons, `sizing` across element-style placements, native Boolean metadata and Markdown in the supported `MarkdownOrString` placements below. It builds on the existing [specification and style contracts](../lc4m-15.30/spec.md) and separates syntax as declared from the values LikeC4 computes.

Project configuration, cross-project imports, custom icon library declarations, complex dynamic flows and the remaining DSL coverage audit are separate work. No new view-rule kind, placement or addressing mode is introduced. The scope of existing operations that remove text properties is unchanged.

## Scenarios and acceptance

### US-1 — Publish kind defaults in the specification

**Current.** Callers can edit a kind's default text, tags and links. They can read styles from the kind details that accompany model or deployment entities, and relationship-kind details report `multiple`.

**Expected.** Given a declared element, deployment-node or relationship kind, a caller can read and edit its notation and every style field of its grammar, even if the kind has no instances. On a fieldwise update, omitted style fields keep their values, a supplied value replaces that field and `null` removes it. `multiple` is an independent optional Boolean for relationship kinds, including `false`. An element or deployment-node kind takes `multiple` within its style. Element styles belong in their `style { }` block. Relationship-kind style fields written by the API use the direct properties of the kind body.

**Preserved behavior.** Kind-name lists and existing per-entity kind details remain available. Successful edits preserve tags, links, text and style fields outside the patch. An instance's own value continues to override its kind's corresponding default. Compare the effective element, deployment-node and relationship styles after a default changes with LikeC4's computed model. The same workspace reflects the change immediately on the next read.

### US-2 — Use a fixed sizing policy in any element style

**Current.** The reader omits `sizing` and the structured writer rejects it.

**Expected.** Given `sizing auto` or `sizing fixed`, readers report the written value. Existing style inputs accept both values in the following positions. Each position supports changing `fixed` back to `auto`; omitting the field from a patch leaves the existing policy in place.

| Placement | Mutation surface |
| --- | --- |
| Model element body style | Element creation and update |
| Element and deployment-node kind style | Kind creation and update |
| Deployment node and deployed instance body style | Deployment creation and update |
| Element-style `with { }` in a view predicate, including a predicate in a global element or dynamic group | Existing predicate text input and replacement. Deployment-view predicates retain the existing rejection of `with { }`. |
| Element and deployment view style rule, including dynamic views where the rule is legal | Existing style-rule creation, replacement and patch |
| Shared `views` style, named global style and styles within a global style group | Existing shared and global style mutations |

A scope that takes `RelationshipStyleProperty` rejects `sizing`. A model or deployment style remains distinguishable from its view override. Kind style tests also exercise `agent` shape with the existing shape handling.

### US-3 — Define a palette and set tag colors

**Current.** Specification summaries expose tag names. Existing styles may use references to declared custom colors, but the declarations and tag colors have no structured editing surface.

**Expected.** Given a loaded specification, callers can list custom color definitions with their names and literals and read each tag's declared color. They can add, change or remove a named color, and set or clear a tag color. A tag color accepts a LikeC4 theme token, a declared custom color token or a literal. A custom color definition accepts a literal. A style property taking `ColorRef` continues to accept theme or resolved custom tokens. An addition earlier in an `apply` batch can supply a reference for a later operation in that batch.

**Refusal.** Removing a color still used anywhere in the loaded project fails on `name` and identifies the references with source locations. This includes uses through `color` and `iconColor` in specification, model and deployment declarations, views, dynamic steps, groups, `with { }` and shared or global styles. A matching comment or text string is unrelated. An otherwise unsupported construct with a recoverable color reference still protects that reference. If syntax recovery prevents a reliable project-wide check, the removal fails without editing the color declaration. Removing an unused color succeeds. Renaming and cascading color removal are outside this release.

### US-4 — Address the element body icon directly

**Current.** An element's `style.icon` update changes a body `icon` when one exists. There is no way to add or remove that property independently.

**Expected.** A read of a model element exposes `bodyIcon` for the written body property and `styleBlockIcon` for the written icon in its first style block. Both are optional. `ownStyle.icon` remains the body-over-style result, and the effective `style.icon` continues to include the kind fallback. A write uses `bodyIcon` to add or replace the body property, `bodyIcon: null` to clear it and `style.icon` to address the style block. The two placements can be set together. When the body icon is removed, the style block icon becomes effective, or the kind icon if the style block supplies none. The body property `icon none` is a value and continues to override both. Body icon inputs use the existing icon grammar and validation, including the built-in icon catalogue and URI rules.

**Compatibility.** The existing read fields retain their values and precedence. A caller who relied on `style.icon` replacing an existing model-element body property migrates that write to `bodyIcon`. Publish this write change in the release notes. Deployment node and instance writes keep their current behavior of updating a preexisting body icon when given `style.icon`.

### US-5 — Read and write Boolean metadata

**Current.** The read API reports a Boolean as `'true'` or `'false'`, and the write API stores those values as strings.

**Expected.** Given a metadata entry with a bare Boolean or a quoted value with the same spelling, declared and effective library reads distinguish the two. Boolean scalars are available wherever an existing mutation accepts metadata, including logical declarations and extensions and deployment nodes, instances, relationships and extensions. An upsert of `false` writes a bare `false`, a string `'false'` stays a string, and `null` still removes a key in update inputs that support removal. Arrays in a write input have at least one item and accept text values in the plain or tagged forms in US-6. The validator reports the offending array index when a Boolean is supplied as an item.

**Compatibility.** First-body-block selection, last-occurrence declarative reads, source-order grouping and the existing declaration/extension merge order remain the same. The public `metadata` maps of elements, relationships, deployment nodes, deployed instances and deployment relationships expose `string`, `boolean` or an array of either scalar type. Their declared and extension-provenance maps expose `string`, `boolean` or `string[]`, following the source shape. Typed effective merges keep `false` and `'false'` distinct. Effective arrays from repeated attributes or extension merges can contain Booleans. Such arrays cannot be supplied directly as metadata writes. Compare each scalar spelling and form with the parsed LikeC4 AST. The computed oracle is the final LikeC4 value after both its per-body grouping and any declaration/extension merge. LikeC4 stringifies Booleans before grouping, retains repeated values within one body and deduplicates when merging the same key across contributions. A bare `false` and quoted `'false'` in one body compute to `['false', 'false']`. The same pair split across a declaration and an extension computes to the scalar `'false'`. List the changed read types as breaking in the changelog.

**Inherited metadata.** An update on a deployed instance with only inherited metadata still edits the effective map by placing its own data in the instance. Existing inherited entries outside the patch keep their order, effective library values and scalar types, including entries from extensions. Preserve representable source forms when copying an existing contribution. An inherited effective array containing Booleans is expressible through repeated metadata entries in the instance. The public write array contract still follows the source-array grammar. For the computed oracle, compare the result after LikeC4 groups the new instance body. For example, a copied `[false, 'false']` stays `[false, 'false']` in the library. Where the old inherited computed value was a scalar `'false'`, the new instance body computes to `['false', 'false']`. Document this normalization difference. Reject and roll back an update if an unset key would reappear through fallback or any patched key would read differently from the requested normalized value.

### US-6 — Preserve Markdown wherever the grammar accepts it

**Current.** The read API understands both Markdown delimiters. Structured writers generally emit ordinary single-line strings and flatten multiline updates, with an existing exception for multiline metadata.

**Expected.** Given a property with a `MarkdownOrString` slot, a caller can write either form. A string input without a form tag uses Markdown for multiline content or when updating an existing Markdown slot, and an ordinary quoted string otherwise. A single-line edit to a Markdown property keeps it Markdown. `{ md: string }` selects Markdown even for one line. `{ txt: string }` selects ordinary text. Both object forms are strict and accept exactly one key. An explicitly ordinary value with line breaks is rejected. Where the existing input is a whole DSL expression, the supplied DSL continues to specify the form directly. Whole-rule replacement defines new source for that rule.

| Placement | Values and limits |
| --- | --- |
| Logical elements, deployment nodes and deployed instances | Body `title`, `summary`, `description`, `technology` |
| Logical and deployment relationships | Body `title`, `description`, `technology` |
| Element and deployment-node kinds | `title`, `summary`, `description`, `technology`, `notation` |
| Relationship kinds | `title`, `description`, `technology`, `notation`. LikeC4 has no relationship-kind `summary`. |
| Element, dynamic and deployment views | `title`, `description` |
| Element and relationship predicate `with { }` | Legal body strings, `notes` and `notation` using the existing predicate DSL. In element predicates, `summary` and `description` share the effective `description` slot. The last applicable occurrence wins. |
| Supported dynamic steps, including chain segments | Body `title`, `description`, `technology`, `notes`, `notation`. The positional title slot is an ordinary `String` and the body title overrides it. |
| Element, dynamic and deployment view style rules, shared and global styles and global style groups | `notation` |
| All metadata bodies | Scalar strings and each string array item, including multiline values |

The view group's title, positional `String` slots, link labels and non-text fields keep their existing grammar. A Markdown value supplied to an operation that previously wrote a positional title, label, summary or technology is placed in the corresponding supported body field. Preserve the meaning of other positional values and ensure the requested value applies under LikeC4's precedence rules. A plain edit to an existing body value keeps its body placement. If a value has multiple written copies, each remaining copy keeps its text form except where an explicit form or a positional grammar restriction governs it. In a supported dynamic step, an ordinary update targets the effective title slot and a Markdown update goes into the body. `title: null` clears the written titles so neither masks the intended absence, allowing the step's existing kind or model fallback. No `notation` field exists in the model element body. The supported way to supply its legend label is through an appropriate kind or view position.

**Round trip.** Markdown writes preserve content under LikeC4's dedent and trim rules, including interior blank lines, relative indentation and representable slash, backslash and delimiter sequences. Written line breaks follow the containing file, so a multiline metadata value in a CRLF file can read back with CRLF after normalization. Both delimiters are accepted on read. Prefer the existing delimiter when replacing Markdown and a valid quoting or escaping form for embedded delimiters. Reject an unrepresentable value on its input field instead of changing its content. Form-sensitive properties that already return `{ md }` or `{ txt }` retain that distinction. Compare raw form with the AST and effective content with the upstream model using the appropriate projection for each field.

**View titles.** The source can be Markdown while the read title is LikeC4's dedented, trimmed, single-line projection. Multiline title text can therefore be verified in the AST separately from the one-line title in the model. A `/` in the decoded title separates folders and `\/` denotes a literal slash under the existing caller contract. A Markdown literal must encode the backslash so it survives the Markdown converter, which differs from ordinary title token handling. Keep the existing views-block folder prefix in the model, and compare its resulting folder path and title with LikeC4 for both forms. Reject any title whose requested folder or literal-slash semantics cannot be expressed in the selected form.

**Relationship titles.** Existing logical relationship selectors retain exact inline-title matching when the declaration has an inline title. A declaration with a body-only title can be addressed by its normalized declared title using the same selector field. Both use the existing ambiguity and precise-position rules. Deployment selectors keep their effective-title contract. A logical label update preserves the existing extension attachment and collision rules, including when the label moves to the body. Rewrite the corresponding `extend` titles when their ordinary `String` slots can carry the prospective title. Reject on `label` before any change if the matching extension title cannot be represented or the write would violate the existing attachment rules. A subsequent update or removal of a Markdown-titled relationship remains possible.

**Metadata form.** For patching a key, form preservation uses the first occurrence being edited in the first metadata block. Array items retain the previous form at the same index when present. New entries and new array positions use the default selection above. A scalar/array conversion takes the new cardinality, and an explicit per-item tag controls its item. Unpatched keys, their literal forms and comments remain intact.

## Architecture and contracts

| Boundary | Contract |
| --- | --- |
| Parser and source declarations | The installed LikeC4 grammar determines legal placements and vocabulary. The parser distinguishes Boolean, string, Markdown and source-array syntax. Palette declarations and references are indexed as language constructs. |
| Read and resolution layer | Written properties and computed projections have distinct contracts. The existing read APIs expose kind details, ordered name lists, declared colors and both icon placements while preserving effective-value precedence. |
| Write layer | Structured requests share the same acceptance rules for each grammatical value class. A successful edit touches its target fields and any syntax placement required to make their values effective. Setting one field cannot rewrite an unrelated declaration. |
| `apply` and single-operation CLI | Validate the complete input shapes, reject extra fields, and pass each operation through the library's semantic checks. Existing command names, literal scalar options (including JSON-looking values) and unset flags keep their meaning. Use a distinct opt-in CLI input for tagged scalar text and reject a request that supplies more than one form for the same field. Existing structured JSON options accept the same forms as their `apply` fields. |

### Load-bearing decisions

- **FR-001 — Structured specification.** Preserve existing name lists. Add ordered definition details for kind styles and notation, tag colors and custom colors. A specification containing only colors is observable. Reports include names, declared values and provenance. For recovered duplicate tags and colors the first source declaration within each document is the local candidate and the last contributing document in LikeC4 order supplies the reported definition. Use source declarations and document order to verify this recovery behavior. The validated upstream model may omit invalid or duplicate declarations and inherited object keys, and may choose a different color after discarding an invalid source candidate. Report such existing tags and colors as source. Use the computed comparison for valid declarations. The existing read policies for duplicate kind declarations are unchanged. Writes that name a duplicate declaration fail on `name` without selecting one.
- **FR-002 — Independent color declarations.** Add to the selected file, or use the existing default specification placement. Update and remove at the declaration. Validate the name with `CustomColorId` and reject an existing declaration on add. A color name that LikeC4 1.60.0 cannot expose in its computed palette because it collides with an inherited object key is rejected on add, update or when supplied as a custom reference. An unused source declaration with such a name can be removed. Validate hex and RGB/RGBA literals as a whole value. LikeC4 checks that the parsed hex value has length 3, 6 or 8 after conversion, so source digit count alone does not determine validity. RGB channels range from 0 to 255 and alpha from 0 to 1 or 0% to 100% when present. Reject comments, additional tokens and trailing declarations. Preserve the source literal spelling for reads and compare normalized values and palette presence with LikeC4's model.
- **FR-003 — Conflict-free style patches.** Kind changes preserve unrelated fields and keep existing declaration precedence. A `null` removal clears all copies that could become effective. Preserve first-block selection when a second style block is present. If a style property formerly present in a default is removed, local overrides remain and any fallback is recomputed from the resulting source. `multiple: false` is distinct from an omitted or removed value.
- **FR-004 — Existing operation families.** Extend kind creation/update and tag creation with their new optional fields. Provide `updateTag`, `addColor`, `updateColor` and `removeColor` for the new declaration changes. Extend element creation/update and existing style, metadata and text write inputs where specified above. Each operation is accessible in `apply` and through its own CLI command. Exact command flags, argument routing and type declarations belong to the implementation plan.
- **FR-005 — Validation paths and atomicity.** Public library errors identify the field and reference locations when applicable. `apply` names `mutations[i].<path>`, exits with status 1 on rejection and writes no files, even if earlier operations in the same batch were valid. An individual library write publishes its fully validated set of edited files or retains its original state. Preserve existing reference guards, including the relationship-kind title guard for extension attachment, when the same field gains Markdown.
- **FR-006 — Text preservation.** Keep comments, indentation, line endings, final newline presence, declaration order and surrounding source outside required edits. Preserve the normalized values and effective precedence of untouched properties when an inline field needs to move to a body. Empty or whitespace-only content follows the target property's existing semantics and LikeC4 normalization.

### Invariants

- **INV-1.** Every written value is legal at its placement in the pinned LikeC4 grammar and has the promised source form, following US-6 and FR-002.
- **INV-2.** Precedence, relationships, references and metadata outside the requested change follow US-1, US-3, US-4, US-5, US-6, FR-003 and FR-006.
- **INV-3.** Library and CLI rejections identify the invalid field and leave the workspace or files unchanged under FR-005.

### Alternatives and consequences

- **Body icon.** A legacy shortcut that implicitly routes `style.icon` to the body makes an independent update ambiguous. Two explicit input locations give callers direct control and require a migration note for that shortcut.
- **Text form.** A tagged value as the only input would require existing plain-text callers to change. Plain strings plus optional `{ md }` or `{ txt }` retain simple inputs and let callers choose when preservation is undesirable.
- **Metadata types.** Keeping upstream's string coercion in the mutator would make a Boolean indistinguishable from its quoted spelling. Native Boolean reads require consumers that assumed all metadata was text to narrow the widened type. Source and computed comparisons use distinct contracts.

No persistence migrations, new services, dependencies, executable project configuration or network calls are required. Each library call works on the loaded workspace snapshot. The CLI retains its existing file-write and output-directory behavior. Concurrency with external writers is outside the guarantee of an in-memory mutation or CLI batch.

## Success criteria

| ID | Acceptance |
| --- | --- |
| SC-001 | Add, update and remove kind style fields and notation through the supported interfaces. Own and inherited differences survive and computed LikeC4 styles agree for elements, deployment nodes and relationships. |
| SC-002 | Exercise both `sizing` values and an invalid keyword across the applicable placement families in US-2, including shared/global rules and element `with { }`. |
| SC-003 | Read and edit palette/tag values and accept an earlier declaration in a valid batch. Check computed presence and values for valid declarations. Use source precedence and write refusals for recovered duplicates. Reject invalid names, literal forms, undeclared references and removal of a used color with actionable locations. |
| SC-004 | Add, change and remove body `icon` independently of the nested icon. Verify the source positions, `none` and the style/kind fallback. Document the element-body notation grammar limit. |
| SC-005 | Boolean `true` and `false` round-trip independently of quoted strings. Reject Boolean array items. Assert both the single-body and declaration/extension examples in US-5. For inherited instance copy-on-write, assert preservation of the unpatched typed values and verify the computed result of the new body independently. Check unset rollback. |
| SC-006 | Generate, preserve and explicitly change text form across US-6. Check the DSL and upstream model with multiline and single-line content, both delimiters, positional precedence, whitespace, LF, CRLF and embedded escapes. Cover folder and literal slash, dynamic step body titles, valid attachment retargets, collisions and subsequent selection of a Markdown-titled relation. |
| SC-007 | Exercise library, `apply` and single-operation CLI equivalents, including literal JSON-looking CLI text, tagged text and unset validation. A later rejected `apply` mutation leaves the earlier operation and all files unwritten. Every fixture produced by a successful changed write passes the LikeC4 1.60.0 validator. |
| SC-008 | README and changelog describe supported forms and breaking behavior. Update the package and coverage versions for 0.14.0. Lint, unit tests and final mutation testing cover the change. |

The coverage update includes kind styles, string properties and notation, `SpecificationTag`, `SpecificationColor`, `ColorRef`, `CustomColorId`, literal color forms, element body `IconProperty`, color, shape, border, size, line and arrow fields, `MultipleProperty` for relationship kinds, `MetadataAttribute` including `boolValue`, `MarkdownOrString` and its `text` and `markdown` rows, `NotesProperty`, `NotationProperty` and the affected text-form notes. Include `SizingProperty`, `SizingValue` and every style placement in US-2, including the `ViewRuleStyle`, `DeploymentViewRuleStyle`, `GlobalStyle`, shared `views` styles, `CustomElementProperties` and `ElementStyleProperty` entries. Record limits for plain-only positions and element-body notation.

## Clarification and feasibility

LikeC4 1.60.0 rejects `notation` inside the body of a model element. The release documents that limit and supports the grammatical positions listed above. Group titles use `String`. See the [grammar and model evidence](spikes/grammar-compatibility.md) for the installed parser and validator checks behind these boundaries.

The project uses Vitest for public library and CLI behavior. Successful write fixtures are validated with the pinned language server. Computed checks use LikeC4's ModelBuilder. Type checking and the existing grammar coverage audit run with `npm run lint`, and mutation testing targets the implementation diff after the final unit run.

## Implementation areas

1. Text and metadata value forms, including their validation and source/model comparisons.
2. Specification and style declarations, sizing, colors, icons and reference integrity.
3. Consumer surfaces across model, deployment, views and CLI, plus release documentation and tests.

## Planning notes

- Use separate fixtures for two metadata attributes of one body and the same values split across a declaration and an extension. LikeC4 performs string projection before extension deduplication.
- Use the kind or style record for `multiple: false` and compare the computed relation properties that LikeC4 actually carries. Check body, style block and kind icon precedence independently.
- Keep a CLI rejection fixture with a valid earlier cross-file operation and an invalid later one. Check byte identity of the original workspace and absence of any newly written output.
- Compare the public title, parsed title and computed folder separately. LikeC4's single-line projection replaces LF with a space, so LF in CRLF text can leave an interior CR. Cover escaped slashes in model titles because LikeC4 uses them to derive implicit view paths.

## Known residuals

| ID | Severity | Follow-up | Verification |
| --- | --- | --- | --- |
| RES-spec-1 | MAJOR | Make the copy-on-write checks assert both typed preservation and the new computed metadata grouping. | Implementation plan review |
| RES-spec-2 | MAJOR | Keep source-order recovery tests distinct from computed palette and tag checks on valid declarations. | Implementation plan review |
| RES-spec-3 | MAJOR | Check the revised metadata and palette oracle contracts against their read/write tasks and acceptance. | Implementation plan review |
