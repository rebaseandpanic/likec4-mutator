# Authored relationship writes

**Task** lc4m-58 · **Base** 0.20.0 · **Status** In review · **Date** 2026-12-08

## Problem and goal

A user can currently add, patch and remove logical and deployment relationships but cannot author several legal forms through the write API. Property writes cannot remove authored text assignments. Deployment writes cannot address otherwise identical relationships. Changing relationship identity by removing and recreating the declaration can discard source text and alter extension attachment.

## Scope

The SDK, standalone CLI and batch support the same changes. The logical and deployment models keep their respective scopes, readers and selectors. Applies to flat in-memory projects and bound workspaces. Read-only sources and imports participate in resolution under existing workspace rules. Every edited file must be editable. No persistent migration, service, event or new dependency is required.

Released top-level and nested logical writes, selected logical element extensions, top-level deployment writes and explicit relationship writes into a selected deployment node extension remain supported. This work adds deployment placement in the physical node or instance declaration. It covers logical relationship navigation only. Deployment navigation writes, view renaming, relationship relocation to a different container, and changes to view predicates, dynamic steps, element headings and inherited kind declarations are outside the request.

## Scenarios and acceptance

### US-1 · Place logical text and tags in the header · lc4m-15.44

Given an eligible top-level logical relationship, an implicit-source relationship in an element declaration, or one in a selected authored element extension, the caller can request inline description and technology independently and choose line tags. The exact positional prefix comprises ordinary literals for title, description and technology in that order. A preceding slot may be filled by its supplied ordinary value or explicitly empty literal. If a prerequisite slot is absent, marked for the body, or Markdown, reject the conflicting placement without a write. With no placement requests, use the released layout. Header tags follow positional strings and precede the body. Mixed header and body properties keep their intended values and only appear in their chosen slots. Existing extension consent checks still apply.

### US-2 · Remove own relationship text · lc4m-15.49

Given any selected relationship, a null label or title, description, or technology removes all authored assignments of that field in the declaration. An omitted field is untouched. Explicit empty text remains an assignment subject to native fallback and precedence. A field already absent is a no-op. When a logical header slot is removed, any surviving positional values that can no longer remain in place move to named properties. The pre-edit effective value of each unpatched field is preserved, including where an empty inline description exposes an existing body value or an explicitly empty technology overrides a body value. Retain unrelated authored body values and comments. Subsequent rereads use the normal kind and own-text rules.

In deployment relationships, remove only the necessary positional suffix when a gap would otherwise change the meaning of the remaining tokens. Positional description and technology dropped by that rule are already ineffective. Preserve an unaffected earlier position, effective body assignments and comments. Do not promote ineffective text into a body assignment. Logical title clearing follows the released retitle rules for extension attachment and refuses a shared, read-only or unprovable rewrite. It keeps the declaration itself in the same container.

### US-3 · Change logical identity in place · lc4m-15.50

Given a selector for an existing authored logical relationship, the caller can change either endpoint, its kind or its direction, optionally with ordinary property updates in the same operation. The selection uses the original identity. The new endpoints resolve in the existing declaration container, at model level, in an element body or in a selected authored element extension. Unchanged endpoints keep their physical bindings and written form, including relative spellings and canonical imported providers. An implicit source stays implicit when it still names the owner. A different source is written explicitly in the same container when that form is legal and its binding is provable.

Logical extensions that apply to the selected declaration follow its final identity. Other relationships retain their pre-edit extension membership, and the selected relationship cannot acquire an unrelated existing extension. Refuse when an entitled extension would have to change while still shared, an edited extension is read-only, a destination would match the wrong relationship, or the same physical endpoint and written identity cannot be proved in an extension file. This includes inherited titles that cannot be expressed as a valid extension match in the pinned language. Keep unaffected extension header text and contributions and respect any simultaneous property-patch rules.

### US-4 · Create deployment relationships in dot form · lc4m-15.51

Given a valid deployment creation and a declared relationship kind, the explicit dot choice writes a directed dot-kind connector. This applies in root, supported declaration-body and selected deployment-extension placements. Without it, kinded relationships retain bracket spelling. A dot request with no kind or with bidirectional direction fails atomically. The matching and inheritance behavior of a directed kinded relationship is independent of connector spelling.

### US-5 · Create a relationship with its deployment declaration as source · lc4m-15.52

Given a unique editable deployment node or instance declaration, a nested add writes a source-less relationship inside its declaration body, creating the body when absent. The source input identifies that physical node or instance and has no logical descendant segment. The target input resolves in the resulting local deployment scope and may step into a descendant through an instance. A target whose deployed provider is imported must retain that physical provider and descendant binding. A body already containing comments, properties or sibling declarations keeps them. Check the authored source and target after the edit. Reject an invalid hierarchy, an unwritable, missing or ambiguous owner, an unresolved target, or a conflicting file or extension placement. A declaration may itself be authored inside an extension without making that extension the placement owner.

### US-6 · Select identical deployment relationships in one file · lc4m-15.55

Given more than one matching authored deployment relationship, the selector can add an address with a normalized source-file key and a positive one-based occurrence among the original endpoint, kind and title matches in that file, in source order. Bidirectional matching still permits reversed selectors. The ambiguity error lists candidates and provides each address for reuse with the same original filters. Given a selected address, patch and remove touch only that authored relationship, across root, declaration body and extension body locations. A missing or read-only file, invalid ordinal, no match of the supplied filters or out-of-range occurrence gives a field-specific rejection without falling through to another file. An occurrence is snapshot-relative. After a structural edit, re-read the matches before addressing another occurrence.

### US-7 · Read and edit logical relationship navigation · lc4m-15.63

Given a selected logical relationship, its read exposes the authored navigation reference as written and the uniquely resolved dynamic view ID. An unresolved authored reference reports its text with a null target. With repeated historical assignments, the first resolved value is effective under the pinned parser. If all are unresolved, report the first written occurrence with a null target. If no assignment exists, omit the optional read field. An update accepts a dynamic view ID or null. Setting the value addresses the selected declaration and makes that view effective, preserving unrelated properties and comments. Clearing removes all its own navigation assignments and is idempotent. A missing, ambiguous or non-dynamic view request is rejected. Existing view removal protects authored navigations by default. With cascade, it removes the targeted properties without removing the relationship. Extension contribution matching is independent of navigation.

### US-8 · Change deployment identity in place · lc4m-15.82

Given an existing authored deployment relationship, its selector picks the original declaration. The atomic update changes selected endpoints, direction or kind in that declaration, optionally with ordinary property updates. Resolve a changed endpoint from the original container and confirm its physical deployment path and any logical descendant declared below the instance's own target. The unchanged implicit source stays implicit when it denotes the original owner. A changed implicit source may become explicit within the same body. Root and selected deployment-extension relationships always retain explicit source syntax. Reject the whole operation when the new pair shares one deployment ID, is ancestor-related, has ambiguous or invalid endpoints, or cannot be proved in the selected scope. There are no logical-style attachment edits for deployment relationships.

### US-9 · Create a matching logical extension in dot form · lc4m-15.83

Given a selected directed logical relationship of a resolved kind, a dot option creates a logical relationship extension in dot spelling. Its endpoints, kind, direction and title continue to address the same declaration or existing consented set. The endpoint spelling must resolve to the same physical model declarations in the destination. Reject an unsupported direction, absent resolved kind or unprovable destination endpoint. The default remains the canonical bracket form. If an existing extension in the destination is eligible for the released merge, merge the contribution and retain its header spelling. Existing shared and contribution conflict rules apply.

## Contract and invariants

| Surface | Fields and outcomes |
| --- | --- |
| Logical creation | Optional `textPlacement` for description and technology with `inline` or `body`. Optional `tagsPlacement` with `header` or `body`. Existing label input supplies the title in its normal form. Placement of a field requires a supplied value. |
| Logical and deployment update | Existing `label` or `title`, `description`, and `technology` accept `TextInput \| null`. An optional `identity` object uses `source`, `target`, `kind`, `kindForm`, and `bidirectional`. Logical endpoint inputs are references or canonical imported identities. Deployment inputs are existing endpoint objects. Omitted identity fields keep their values. Null kind clears the kind. Empty identity or unknown fields fail input validation. |
| Identity connector | Explicit dot requires a resolved kind and directed form. Omission of connector spelling preserves the current spelling when expressible. If changing a dot relationship to bidirectional without a spelling request, use the equivalent bracket connector. Clearing the kind with no spelling request uses the unkinded connector. An explicitly supplied bracket form requires a kind. |
| Deployment creation | Optional `placement` with `top` or `nested`. With an offered placement other than the default, reject combinations that address two containers. An existing `extend` request continues to use explicit endpoints. Optional `kindForm` follows the directed-kind rule. |
| Deployment selection | Optional `address` with `file` and `occurrence` on both update and remove. Existing filters still apply. Without an address one exact match is required. |
| Logical navigation | `navigateTo` read is an optional reference with `text` and `target`. Logical update takes `navigateTo: string \| null`. |
| Logical extension creation | Optional `kindForm` with `bracket` and `dot`, with the selected identity's kind and direction. |
| CLI and apply | The same named fields. Object flags accept JSON. `--unset-<field>` passes null for nullable scalar fields. Batch keeps `source` and `target` for selection and reports rejection paths with `mutations[i].` prefix. Standalone JSON reads surface the additive structured data, and existing success results retain their shape. |

- **INV-1** An operation selects exactly one authored declaration except explicit existing relationship-extension sharing. Selection and validation take place at the project's current state. Batch operations observe prior successful mutations on their private working state.
- **INV-2** All required edits publish atomically. A selection, value, grammar, binding or editability failure publishes zero bytes and emits no batch success lines. Compatible old requests keep their behavior and return shapes.
- **INV-3** Existing authored comments, unrelated tokens, document BOM and line endings survive. Edits preserve physical ownership, including duplicate names in different scopes and references through a specific instance into its logical provider. Unchanged references keep their binding. No-op writes produce no changes.
- **INV-4** One final logical identity includes the resolved endpoint pair, kind, effective title and direction. The final state determines attachment alongside simultaneous patch fields. Refuse when an involved malformed source prevents proving the attachment or destination binding. No selected relationship inherits a new extension implicitly through an identity edit.
- **INV-5** Text and decoration reads follow pinned native precedence and fallback. Changing a kind changes the kind-derived values. Explicit text, navigation, style and decorations remain in force unless their patch requests a change.
- **INV-6** Flag and JSON validation match SDK validation, including nested field errors. Existing `InvalidWriteError` handling and batch atomic publishing remain the error contract.

## Design and feasibility

The authored source editor owns physical declaration selection, minimal source writes and validation of staged text. Logical and deployment selectors continue to expose domain-specific endpoint forms. Both use the same public write contract across transports. Encapsulation keeps selection of the old identity separate from authoring its new value.

The pinned grammar distinguishes root and deployment extension bodies with explicit source from node and instance declaration bodies with optional source. It permits dot connectors without bidirectional direction and requires contiguous positional strings before header tags. The native model reads logical navigation in authored order and uses the first resolved target. The existing extension writer, scoped deployment writer and shared property editor already support cross-file edits and binding checks. The companion feasibility record links the underlying evidence. [Feasibility](spikes/relationship-grammar.md)

## Success criteria

| Criterion | Observable result |
| --- | --- |
| SC-001 · US-1 | All three logical placements write and reread the requested valid header forms. Invalid prefix, Markdown and conflicting requests leave the input unchanged. |
| SC-002 · US-2 | Each allowed own text field clears to native fallback, including repeated properties, mixed header and body, and composite patches. Adjacent effective values and comments survive, and extension policy still applies. |
| SC-003 · US-3 | Identity changes work in tested writable scopes with preserved attachment and bindings, including imported endpoints, implicit source and combined title or decoration update. Shared, unresolvable or read-only cases leave every file unchanged. |
| SC-004 · US-4 | Directed dot creation links to the intended kind in root, nested and selected extension placements, with bracket defaults and field-specific failures intact. |
| SC-005 · US-5 | New declaration bodies are supported for both owner types. Relative and imported descendant targets bind physically and disallowed or ambiguous placements fail without writing. |
| SC-006 · US-6 | The same address from ambiguity metadata selects the intended repeated relation for update and removal, keeping each identical neighbor. An invalid address stops selection. |
| SC-007 · US-7 | Logical navigation survives valid reads and unrelated updates, validates the target type, clears correctly and follows existing cascade behavior. |
| SC-008 · US-8 | Deployment identity patches preserve physical bindings in all supported contexts and refuse ambiguous, invalid, hierarchy-changing or read-only operations atomically. |
| SC-009 · US-9 | Dot and bracket extensions resolve identical target relationships. Dot validity, destination resolution and no reformatting on merge are checked. |
| SC-010 · INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 | Every new public surface has unit coverage for behavior and refusal. SDK, standalone and batch agree on the supported mutation or field path. The user guides and grammar coverage matrix describe the actual shipped contract. |

## Clarifications

- Header creation permits supplied empty literals and rejects a gap, for all three existing logical placements.
- Text removal keeps logical neighbor values and uses retitle safety. Deployment removes the minimum grammatically dependent ignored positions.
- Identity updates use the existing three entry points, retain the original container and preserve surviving applicability.
- Nested deployment adds use the source declaration as owner. Explicit writes in selected node extensions remain available.
- A deployment address uses normalized file and a one-based filtered occurrence. Dot choices and navigation keep the scope of the original requests.

### Testing

The repository uses Progon unit tests in Docker on test VMs, StrykerJS on the final source diff, and `npm run build` plus `npm run lint` for static checks. Unit coverage includes parser-backed SDK behavior and CLI and batch contracts; the grammar coverage matrix is checked by lint. Integration, end-to-end and container contract tests are outside the project's enabled test levels.

## Open questions

None.

## Work breakdown preview

1. Preserve authored text placement and fallback.
2. Unify connector spelling choices in the offered creation paths.
3. Address and stage deployment selections and declaration-body placement.
4. Change identity in original logical and deployment scopes with reference protection.
5. Expose and edit logical navigation, and document the public surface.
