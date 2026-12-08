# Authored relationship writes

**Task** lc4m-58 · **Base** 0.20.0 · **Status** In review · **Date** 2026-12-08

## Problem and goal

A user can currently add, patch and remove logical and deployment relationships but cannot author several legal forms through the write API. Property writes cannot remove authored text assignments. Deployment writes cannot address otherwise identical relationships. Changing relationship identity by removing and recreating the declaration can discard source text and alter extension attachment.

## Scope

The SDK, standalone CLI and batch support the same changes. The logical and deployment models keep their respective scopes, readers and selectors. Applies to flat in-memory projects and bound workspaces. Read-only sources and imports participate in resolution under existing workspace rules. Every edited file must be editable. No persistent migration, service, event or new dependency is required.

Released top-level and nested logical writes, selected logical element extensions, top-level deployment writes and explicit relationship writes into a selected deployment node extension remain supported. This work adds deployment placement in the physical node or instance declaration. It covers logical relationship navigation only. Deployment navigation writes, view renaming, relationship relocation to a different container, and changes to view predicates, dynamic steps, element headings and inherited kind declarations are outside the request.

## Scenarios and acceptance

### US-1 · Place logical text and tags in the header · lc4m-15.44

Given an eligible top-level logical relationship, an implicit-source relationship in an element declaration, or one in a selected authored element extension, the caller can request inline description and technology independently and choose line tags. The optional positional prefix comprises ordinary literals in title, description and technology order. An inline description requires a supplied ordinary title. Inline technology requires a supplied ordinary title and inline description. A supplied empty ordinary string or tagged ordinary empty string fills a slot when explicitly placed there or needed for that prefix. If a prerequisite slot is absent, marked for the body, or Markdown, reject on the requesting placement field. An explicit body placement writes its supplied text, including an empty string. Header tags may appear without any positional values. Header tags follow positional strings and precede the body. Each requested property appears only in its selected slot. With no placement requests, use the released layout and empty-value handling. Existing extension consent checks use the identity of the written relationship.

### US-2 · Remove own relationship text · lc4m-15.49

Given any selected relationship, a null label or title, description, or technology removes all authored assignments of that field in the declaration. An omitted field is untouched. Explicit empty text remains an assignment subject to native fallback and precedence. A field already absent is a no-op. When a logical header slot is removed, any surviving positional values that can no longer remain in place move to named properties. Preserve each unpatched neighbor's effective own value and its normalization. Where an empty inline description already yields to a body assignment or kind fallback, the empty slot must not become a competing body assignment. An explicitly empty technology still wins over a competing body assignment. Preserve unrelated authored body values and comments. An explicit patch to a neighbor takes precedence over carrying its old value. Kind-derived values come from the final kind. For example, clearing a title while changing the kind cannot materialize the old kind's description as authored text.

In deployment relationships, remove only the necessary positional suffix when a gap would otherwise change the meaning of the remaining tokens. Positional description and technology dropped by that rule are already ineffective. Preserve an unaffected earlier position, effective body assignments and comments. Do not promote ineffective text into a body assignment. Logical title clearing follows the released retitle rules for extension attachment and refuses a shared, read-only or unprovable rewrite. It keeps the declaration itself in the same container.

### US-3 · Change logical identity in place · lc4m-15.50

Given a selector for an existing authored logical relationship, the caller can change either endpoint, its kind or its direction, optionally with ordinary property updates in the same operation. The selection uses the original identity. The patch names the authored source and target roles, even when a bidirectional selector supplies the pair in reverse order. Reject an equal or ancestor-related final logical pair on `identity.target`. A property-only patch keeps the released validation path. The new endpoints resolve in the existing declaration container, at model level, in an element body or in a selected authored element extension. Unchanged endpoints keep their physical bindings and written form, including relative spellings and canonical imported providers. An implicit source stays implicit when it still names the owner. A different source is written explicitly in the same container when that form is legal and its binding is provable.

Logical extensions that apply to the selected declaration follow its final identity, including an addressable block emptied by a simultaneous decoration replacement. When a formerly symmetric relationship becomes directed, any rewritten matching extension must use the new authored orientation. Compare membership by physical declaration and authored block in every project that reads the edited files. Other relationships retain their pre-edit extension membership. The selected relationship cannot acquire an unrelated authored extension. Refuse when an entitled extension would have to change while still shared, an edited extension is read-only, a destination would match the wrong relationship, or the same physical endpoint and written identity cannot be proved in an extension file. Prove both the native builder match and the absence of a validator applicability warning for any block a new identity patch or unset must rewrite. A title found only in kind defaults can have an effective match without a warning-free authored spelling. Reject when an edited block would require that unprovable combination. If an independent edit preserves membership without rewriting the block, the inherited title alone does not cause a refusal. Ordinary property-only retitle with non-null text retains the released contract. Keep unaffected extension header text and contributions and respect any simultaneous property-patch rules.

### US-4 · Create deployment relationships in dot form · lc4m-15.51

Given a valid deployment creation and a declared relationship kind, the explicit dot choice writes a directed dot-kind connector. This applies in root, supported declaration-body and selected deployment-extension placements. Without it, kinded relationships retain bracket spelling. An unknown connector form, a dot request with no kind, or a bidirectional dot request fails on `kindForm`. An undeclared supplied kind fails on `kind`. The matching and inheritance behavior of a directed kinded relationship is independent of connector spelling.

### US-5 · Create a relationship with its deployment declaration as source · lc4m-15.52

Given a unique editable deployment node or instance declaration represented by the deployment reader, a nested add writes a source-less relationship inside its declaration body, creating the body when absent. The source input identifies that physical node or instance and has no logical descendant segment. The target input resolves in the resulting local deployment scope and may step into a descendant through an instance. A target whose deployed provider is imported must retain that physical provider and descendant binding. A body already containing comments, properties or sibling declarations keeps them. Check the authored source and target after the edit and require the new relationship to be visible in the deployment reader. For an imported logical descendant through a local instance, the criterion is authored linking and the mutator read. Full native layout computation is outside this write contract. Reject an invalid hierarchy, an unwritable, missing or ambiguous owner, an unresolved target, or a conflicting file or extension placement. A declaration may itself be authored inside an extension without making that extension the placement owner.

### US-6 · Select identical deployment relationships in one file · lc4m-15.55

The optional address works with any number of initial matches. Start with the released selector's reader-visible endpoint, written kind and effective title matches, including reversed pairs for bidirectional relationships. Restrict them to one loaded file, then count one-based by declaration start in source order. The ambiguity error is an `InvalidWriteError` with an ordered `candidates` list containing `source`, `target`, `bidirectional`, written `kind` and effective `title` when present, and `address: { file, occurrence }`. Standalone and batch errors print those same addresses. A returned address round-trips unchanged with the original filters. A selected address limits patch and removal to that authored declaration, across root, declaration and extension bodies. An unknown, nonunique or read-only file fails on `address.file`. A malformed or missing ordinal, no remaining match or out-of-range occurrence fails on `address.occurrence`. Neither case searches another file. Occurrences are relative to the current state, including changes already staged by earlier batch operations. After structural edits, re-read candidates before addressing another occurrence.

### US-7 · Read and edit logical relationship navigation · lc4m-15.63

Given a selected logical relationship, its read exposes the authored navigation reference as written and the uniquely resolved dynamic view ID. Read `text` and `target` from the same authored occurrence. Choose the first occurrence that resolves unambiguously to a dynamic view. For example, an earlier unknown name does not hide a later resolved target. If none resolves, report the first written occurrence with a null target. If no assignment exists, omit the read field. An update accepts a dynamic view ID or null. Set requires exactly one available declaration with that ID among all view types, and that declaration must be dynamic. Set leaves exactly one authored navigation, preserving comments and unrelated properties. Clearing removes all own navigation assignments and is idempotent. A missing, ambiguous or non-dynamic requested view fails on `navigateTo`. Existing view removal protects authored navigations by default. Cascade removes a targeted property and keeps the relationship. Following a set and then a cascade of that target, an older navigation must not reappear. Extension contribution matching is independent of navigation.

### US-8 · Change deployment identity in place · lc4m-15.82

Given an existing authored deployment relationship, its selector picks the original declaration. The atomic update changes selected endpoints, direction or kind in that declaration, optionally with ordinary property updates. Identity fields refer to authored roles even with a reversed bidirectional selector. Resolve a changed endpoint from the original container and confirm its physical deployment path and any logical descendant declared below the instance's own target. The unchanged implicit source stays implicit when it denotes the original owner. A changed implicit source may become explicit within the same body. Root and selected deployment-extension relationships always retain explicit source syntax. Reject the whole operation when the new pair shares one deployment ID or has ancestor-related deployment IDs, even when the element descendants differ. Both complete endpoints must resolve unambiguously and remain visible in the deployment reader. The selected declaration and its final endpoint roles must be provable in the original scope. There are no logical-style attachment edits for deployment relationships.

### US-9 · Create a matching logical extension in dot form · lc4m-15.83

Given a selected directed logical relationship of a resolved kind, a dot option creates a logical relationship extension in dot spelling. Its endpoints, kind, direction and title continue to address the same declaration or existing consented set. The endpoint spelling must resolve to the same physical model declarations in the destination. Reject an unsupported direction, absent resolved kind or unprovable destination endpoint before choosing creation or merge. A new dot block must match in the native builder and pass native validation of its applicability. The default remains the canonical bracket form. If an existing extension in the destination is eligible for the released merge, merge the contribution and retain its header spelling. Existing shared and contribution conflict rules apply.

## Contract and invariants

| Surface | Fields and outcomes |
| --- | --- |
| Logical creation | Optional `textPlacement` for description and technology with `inline` or `body`. Optional `tagsPlacement` with `header` or `body`. Existing label input supplies the title in its normal form. Placement of a field requires a supplied value. |
| Logical and deployment update | Existing `label` or `title`, `description`, and `technology` accept `TextInput \| null`. An optional `identity` object uses `source`, `target`, `kind`, `kindForm`, and `bidirectional`. Logical endpoint inputs are references or canonical imported identities. Deployment inputs are existing endpoint objects. Omitted identity fields keep their values. Null kind clears the kind. Empty identity or unknown fields fail input validation. |
| Identity connector | Explicit dot requires a resolved kind and directed form. Each non-null final kind in an identity patch must resolve to a declared relationship kind of the selected project. Reject an undeclared or otherwise unresolvable non-null kind on `identity.kind`. Omission of connector spelling preserves the authored form independently for the relationship and any rewritten extension where expressible. Use brackets when adding a kind to an unkinded connector, or when a dot connector becomes bidirectional. Clearing the kind without a spelling request uses the unkinded connector. An explicit bracket form in creation or update means use brackets if kinded and the normal unkinded connector otherwise. An invalid explicit dot form fails even if a merge would otherwise succeed. |
| Deployment creation | Optional `placement` with `top` or `nested`. An omitted placement chooses a selected extension when supplied and the released root selection otherwise. Explicit top allows `file` and rejects `extend`. Nested forbids `file` and `extend`. An existing `extend` request continues to use explicit endpoints and cannot also name a top-level file. Optional `kindForm` follows the directed-kind rule. |
| Deployment selection | Optional `address` with `file` and `occurrence` on both update and remove. Bound files use the workspace-relative key. Flat keys are normalized as virtual paths for the address only. Normalize separators and dot segments consistently in SDK, CLI and batch. Reject collisions after normalization. Existing read file fields retain their released form. Without an address one exact match is required. |
| Logical navigation | `navigateTo` read is an optional reference with `text` and `target`. Logical update takes `navigateTo: string \| null`. |
| Logical extension creation | Optional `kindForm` with `bracket` and `dot`, with the selected identity's kind and direction. |
| CLI and apply | The same named fields. Object flags accept JSON. `--unset-<field>` passes null for nullable scalar fields. Batch keeps `source` and `target` for selection and reports rejection paths with `mutations[i].` prefix. Standalone JSON reads surface the additive structured data, and existing success results retain their shape. |

- **INV-1** An operation selects exactly one authored declaration except explicit existing relationship-extension sharing. Selection and validation take place at the project's current state. Batch operations observe prior successful mutations on their private working state.
- **INV-2** All required staged edits publish atomically in memory. Shape checks precede mutation. A selection, value, grammar, binding, editability or output preflight failure publishes zero bytes and emits no batch success lines. The existing filesystem error contract during final writing is outside this feature. Compatible old requests keep their behavior and return shapes.
- **INV-3** Existing authored comments, unrelated tokens, document BOM and line endings survive. Edits preserve physical ownership, including duplicate names in different scopes and references through a specific instance into its logical provider. Unchanged references keep their binding. No-op writes produce no changes.
- **INV-4** One final logical identity includes the resolved endpoint pair, kind, effective title and direction. The final state determines attachment alongside simultaneous patch fields. Verify per-project attachment membership for all affected authored blocks, including empty blocks indexed by the relationship read. A read-only or externally owned required rewrite is refused. Refuse when an involved malformed source prevents proving attachment or destination binding. No selected relationship inherits a new extension implicitly through an identity edit.
- **INV-5** Text and decoration reads follow pinned native precedence and fallback. Changing a kind changes the kind-derived values. Explicit text, navigation, style and decorations remain in force unless their patch requests a change.
- **INV-6** Flag and JSON validation match SDK validation, including nested field errors. Existing `InvalidWriteError` handling and batch atomic publishing remain the error contract.

## Design and feasibility

The authored source editor owns physical declaration selection, minimal source writes and validation of staged text. Logical and deployment selectors continue to expose domain-specific endpoint forms. Both use the same public write contract across transports. Encapsulation keeps selection of the old identity separate from authoring its new value.

The pinned grammar distinguishes root and deployment extension bodies with explicit source from node and instance declaration bodies with optional source. It permits dot connectors without bidirectional direction and requires contiguous positional strings before header tags. The native model reads logical navigation in authored order and uses the first resolved target. The existing extension writer, scoped deployment writer and shared property editor already support cross-file edits and binding checks. The companion feasibility record links the underlying evidence. [Feasibility](spikes/relationship-grammar.md)

## Success criteria

| Criterion | Observable result |
| --- | --- |
| SC-001 · US-1 | All three logical placements write and reread the requested valid header forms. Invalid prefix, Markdown and conflicting requests leave the input unchanged. |
| SC-002 · US-2 | Each allowed own text field clears to native fallback, including repeated properties, mixed header and body, and composite patches. Adjacent effective own values and comments survive. The final kind determines fallback. Test refusal when applying the full extension contract requires a warning-producing inherited title, and success for an independent edit that keeps extension attachment without a header rewrite. |
| SC-003 · US-3 | Identity changes work in tested writable scopes with authored orientation, preserved attachment and bindings, including imported endpoints, implicit source and combined title, kind or decoration updates. Prohibited logical pairs, unresolvable kinds, shared, unresolvable or read-only cases leave every file unchanged. |
| SC-004 · US-4 | Directed dot creation links to the intended kind in root, nested and selected extension placements, with bracket defaults and field-specific failures intact. |
| SC-005 · US-5 | New declaration bodies are supported for both owner types. Relative and imported descendant targets bind physically and disallowed or ambiguous placements fail without writing. |
| SC-006 · US-6 | The same address from ambiguity metadata selects the intended repeated relation for update and removal, keeping each identical neighbor. An invalid address stops selection. |
| SC-007 · US-7 | Logical navigation reads across an earlier unresolved assignment, validates uniqueness and target type, sets a single authored value and clears correctly. Cascade of a newly set navigation leaves no revived prior assignment. |
| SC-008 · US-8 | Deployment identity patches preserve physical bindings in all supported contexts and refuse ambiguous, invalid, equal or ancestor-related final endpoints and read-only operations atomically. |
| SC-009 · US-9 | Dot and bracket extensions resolve identical target relationships. Dot validity, destination resolution and no reformatting on merge are checked. |
| SC-010 · INV-1, INV-2, INV-3, INV-4, INV-5, INV-6 | Every new public surface has unit coverage for behavior and refusal. SDK, standalone and batch agree on the supported mutation or field path. A late batch rejection after an earlier relation, view or kind change leaves each requested destination untouched. The user guides and grammar coverage matrix describe the shipped contract. |

## Clarifications

- Header creation and missing prerequisite slots → Allow supplied empty ordinary literals and refuse any gap in all three logical placements.
- Unsetting text with a dependent slot → Preserve logical own values. Remove the minimum dependent ignored deployment positions. Keep existing retitle safety.
- Identity API and retained scope → Add the identity patch to existing updates on all three entry points. Retain the authored container and check membership in every affected project.
- Deployment declaration placement → Use the node or instance as implicit source. Selected deployment extension placement retains its explicit source.
- Deployment occurrence address → Normalize the file and count original matches from one within that file.
- Repeated navigation and cascade → Set one authored target, clear all, preserve comments, choose the first unambiguously resolved dynamic reference on read. Setting an ID requires uniqueness among all view declarations.
- Inherited title for new logical rewrites → Refuse a necessary creation or rewrite when warning-free native applicability cannot be proved. Allow an independent write when the existing attachment remains provable without rewriting a block.

### Testing

The repository uses Progon unit tests in Docker on test VMs, StrykerJS on the final source diff, and `npm run build` plus `npm run lint` for static checks. Unit coverage includes parser-backed SDK behavior and CLI and batch contracts; the grammar coverage matrix is checked by lint. Integration, end-to-end and container contract tests are outside the project's enabled test levels.

## Open questions

None.

## FOR-PLAN backlog

- Compare staged attachment membership against the selected and contributing project scopes. File-wide reference stability alone cannot prove membership.
- Count filtered deployment candidates against the reader's current declaration order and apply one consistent normalization policy to the address object in all transports.
- Test full physical bindings for implicit owners and imported descendant endpoints, including a declaration created in a deployment extension.

## Work breakdown preview

1. Preserve authored text placement and fallback.
2. Unify connector spelling choices in the offered creation paths.
3. Address and stage deployment selections and declaration-body placement.
4. Change identity in original logical and deployment scopes with reference protection.
5. Expose and edit logical navigation, and document the public surface.
