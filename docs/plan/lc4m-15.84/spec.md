# Edit declaration kinds, spelling and authored text

Status: READY-FOR-PLANNING. Baseline: likec4-mutator 0.17.0 and LikeC4 1.60.0.

## Problem and goal

Existing declaration writes preserve kind and spelling. They can replace text, including with an explicitly empty value, but cannot remove its own assignment or give callers control of optional positional text. Expose these four capabilities through the established declaration write surfaces.

## Scope

Logical element kind reassignment (lc4m-15.38), logical element and deployment node spelling conversion (lc4m-15.39), text removal on logical elements, deployment nodes and instances (lc4m-15.45), and explicit positional text placement for logical elements (lc4m-15.47). Deployment kind reassignment, occurrence-specific extension editing and relationship text belong to their own tasks. Existing add and update requests keep their current defaults unless the caller selects new behavior.

## Scenarios and acceptance

### US-1 — Change a logical element kind

A caller selects one accessible authored logical element by its existing FQN and one uniquely declared logical kind visible in the same project. A change preserves the element identity, its children and extensions, and surviving reference bindings, including imports, instanceOf, relationship endpoints and view targets across editable and protected sources. Inherited defaults and the results of kind, style, rank and inherited-tag predicates may change. In particular, an authored rule may match zero elements after the change. Existing synchronous write validation rejects new syntax errors, missing or rebound surviving links, and changes whose reference safety cannot be established. The write does not require successful renderer layout. An unrelated baseline diagnostic that stays outside the change is allowed. Failures attributable to reassignment identify the kind field on each surface.

The selected kind's defaults take effect for local and imported reads and for deployment instances targeting the element, including inherited text, styles, tags and links. Keep authored overrides and consumer source unchanged during pure reassignment. Check surviving links in flat mode or in the selected project and the loaded affected consumers in project mode. Any syntax error remaining in a changed staged file rejects the write. An older semantic error elsewhere is allowed when the target and surviving links can still be verified. After verifying the source and requested kind, a same-kind request alone leaves bytes unchanged. An unknown, invisible, deployment-only or multiply declared kind fails on the kind field even if its spelling equals the current kind.

### US-2 — Switch declaration spelling

A caller selects either supported spelling on an existing logical element or deployment node. Both forms keep the same identifier, kind, authored header literals, owned body and reference bindings. Pure conversion edits the header tokens and their separators only. Preserve every comment exactly once, in order, including a comment alongside the removed equals token, and keep its line-comment boundary before the following token. Outside the changed header token span, bytes remain identical, including BOM, mixed LF/CRLF, positional literals and later comments. Round trips guarantee equivalent parsed source and comment preservation; the old whitespace around equals is not reconstructed. In a mixed write the other requested fields may touch their normal source paths. Once source selection and form validation succeed, repeating the current spelling alone leaves bytes unchanged.

### US-3 — Remove an authored text field

An explicit null on title, summary, description or technology clears every owned named assignment and its applicable positional assignment. Omission preserves the current behavior. The authored presence of an empty value is distinguishable from removal even where the current effective getter already falls back for emptiness. For example an empty positional summary falls through to a named body value or default, while an explicit empty named summary can suppress fallback. The logical title can fall back to a kind title or the element name; a deployment node can inherit its kind's title under normal node semantics; an instance has the existing own-to-element fallback. Preserve the SDK's distinct summary and description fields on instances. Use LikeC4 as the oracle for authored parsing and computed behavior, comparing each result to its corresponding existing public layer. A remove of an absent authorial value preserves bytes. Both named and unnamed instances are supported through their existing selectors.

| Field | Authored precedence and observed fallback |
| --- | --- |
| Title | Any inline title takes precedence over body title. Logical title then uses the existing kind or name fallback for empty text. Deployment node and instance preserve the existing empty-title behavior. Without an authored title, the node and instance fall back to their kind and target respectively, then the name. |
| Summary | LikeC4 tests the original decoded inline text before normalization. Only a decoded zero-length value falls through to the last named assignment and then defaults. A whitespace-only authored inline value can normalize to empty after winning. An empty named summary remains an authored assignment and can suppress inheritance. |
| Description | The last named value wins. Removing the last own value exposes the previous default, if any. |
| Technology | Logical inline technology wins, including empty text, and keeps its existing single-line normalization. Deployment technology is body-only. After removing all own assignments the existing fallback, including configured icon inference where applicable, takes effect. |

For an instance with own description and inherited target summary, SDK reads continue to report those separately. The raw native model is checked for presence of own fields and the display getter retains its own description/summary fallback rules. Keep independent assertions where these values differ.

For all three receivers, removing a positional slot keeps the semantics of later surviving slots. In particular, unsetting a deployment node's title or a named or unnamed instance's title removes the title and moves a winning inline summary to the body if needed, preserving duplicate named values and comments in order. A zero-length inline summary that already fell through does not create a new winning empty summary. If preservation is impossible, reject on the field being unset.

### US-4 — Choose positional logical element text

An explicit placement choice can write plain title, summary and technology inline or as a named body property. The create path and public element snippet generator share the same behavior. On update the caller can provide a replacement or move the currently effective authored value without re-entering it. Placement without an authored or supplied value fails on that placement field. Description remains body-only. Moving a value keeps its meaning and takes precedence over masked copies of the same property. Removing just the inline assignment instead exposes the existing named value (if present), unlike withdrawing all owned forms with null. The remove-inline intent requires no conflicting value in the same request and is a no-op when the targeted slot is absent. Reject explicit inline gaps, Markdown-inline placement and requests whose text cannot round-trip in that position. For example empty inline summary requires a named empty summary for a request that must suppress fallback. If an earlier inline slot is removed or changed to body, move the surviving later values into their corresponding named properties. Preserve their effective values, normalization, existing named copies and comments. A skipped empty inline summary must not become an effective empty body value. A fourth parser-accepted string is opaque and is never exposed as an authorable semantic slot. Preserve it during spelling/kind edits and text edits that leave its position unchanged. Reject a positional edit that would shift or discard it.

The supported positions form a contiguous prefix of title, summary, technology after all changes. Keep existing positional fields before a cut and preserve later effective values through named body assignments. Preserve existing named duplicates and their order. Materialize a value after existing named copies only when needed to retain its precedence and value. For example, removing only the inline summary in a header with title, inline summary, and technology exposes the existing body summary. Technology retains its effective value via a named property. Full unset of the summary also removes all own named summaries.

An explicitly supplied empty summary, plain or tagged plain text, combined with strict inline placement fails on the summary placement field on creation and update. Body placement can express that value. For a placement-only request with a zero-length inline summary and no named value, fail on the placement field. When a named value already wins, body placement can remove the unused inline value while retaining the winning named summary, all named duplicates and their order. Moving an authored title without a replacement preserves its authored escape semantics, including the folder and title of any implicit view derived from a slash-escaped title.

## Architecture and invariants

Use the existing editable snapshot, source ownership and synchronous validation boundaries. A pure kind change or spelling conversion leaves all unrelated data intact. Updating an existing declaration with new behavior requires a uniquely identified editable authored declaration even on apparent no-ops. This includes duplicates in a single file, across files, or in a logical extension. The declaration of a child authored inside an extension is eligible if it remains uniquely identified and editable. Configured and flat modes resolve in their existing project or workspace scope. A provider-only imported declaration or read-only shared source is rejected. Creation retains its existing destination and duplicate checks. The standalone generator checks authored input and placement representability without requiring a workspace. Requests using only legacy features retain their existing selection behavior.

Each receiver can combine its new operations with each other and with the existing fields supported on the same transport. Resolve and validate every requested change against the final kind, instance target and declaration. Existing tag, link and metadata behavior, including editable extension cleanup and protected-source rejection, still applies. A mixed write that sets a new kind and clears summary uses the new kind fallback. In the SDK, instance retarget plus unset uses the newly declared target fallback and the existing identity-preserving retarget contract. Instance retarget remains SDK-only. Any unsupported field or conflicting placement and text requests reject the entire mutation.

The SDK commits staged source only after the complete write succeeds. The CLI prepares the complete result before writing output, for in-place and separate output. A rejected batch item, including a semantic rejection after earlier successful operations in the private snapshot, leaves the files untouched. The existing filesystem behavior after output starts and coordination between separate CLI processes remain outside this scope. There is no new dependency, migration, service or event.

- ИНВ-1. Pure spelling changes preserve the same parsed declaration and bindings. Kind changes preserve identity and permit the documented differences in computed defaults and predicate membership.
- ИНВ-2. Unset, omitted, empty and set are distinct. Reject conflicting instructions for the same property and keep existing validation for supplied values.
- ИНВ-3. Resolve a unique editable authored declaration before treating a new update as a no-op. A rejected SDK operation or a batch rejection before publication leaves every affected document unchanged. Check reference safety in the loaded scope and its affected consumers. Existing semantic diagnostics outside the operation may remain if declaration and link safety can be verified. Syntax errors remaining in changed staged files prevent publication.
- ИНВ-4. Preserve authored comments and unrelated text when editing or relocating slots. Preserve the existing BOM, line endings, effective surviving values, and publication scope. Removing an early positional field in any of the three receivers cannot change the meaning of a later slot.

## API surface

| SDK and JSON operation | Standalone command | Requested behavior |
| --- | --- | --- |
| Logical element creation and snippet generation | `add-element` for `addElement` | Optional positional placement, with parity between the public generator and the stateful operation. |
| Logical element update, `updateElement` | `update-element` | Optional logical kind, declaration form, text unset and placement. |
| Deployment node update, `updateDeploymentNode` | `update-deployment-node` | Optional declaration form and text unset. |
| Deployment instance update, `updateDeploymentInstance` | `update-deployment-instance` | Optional text unset. Existing SDK-only instance retarget remains available in SDK mixed patches. |

| Request field | SDK and JSON interpretation | Standalone option and errors |
| --- | --- | --- |
| `kind` | A declared kind name on logical element update. | `--kind`; errors on this field for target kind or changed reference validation. |
| `declarationForm` | `name-first` or `kind-first` on logical element and deployment node updates. Omitted form preserves existing spelling. | `--declaration-form`; invalid forms point to this field. |
| `title`, `summary`, `description`, `technology` | Existing plain or tagged text, or `null` for unset on the three update receivers. | Existing literal and tagged text flags, and `--unset-<field>`. Set and unset flags for one field conflict. |
| `textPlacement` | Per-field object for logical title, summary and technology. Values are `inline`, `body`, and on update `remove-inline`. Fields without a placement choice retain their defaults. An empty placement object is equivalent to omission. Reject null and a placement for the same key, or a text value combined with `remove-inline`. | `--text-placement` accepts the same JSON object. Conflicts and invalid positions point to the selected key, such as `textPlacement.summary`. |

Existing selectors and success output remain. SDK errors identify the applicable field. Standalone errors identify the option, and batch errors identify the indexed property, such as `mutations[2].textPlacement.summary`. Identity and editability failures use the receiver's selector field. Validate provided input first, then resolve the unique editable source and validated target kind, then recognize changes that leave bytes unchanged. Document differences among unset, remove-inline, body placement and explicit empty text, and add the four task IDs to the changelog.

## Evidence and constraints

The pinned grammar provides both header forms for elements and nodes and gives positional text a fixed order. Existing parser and writer checks cover both declaration spellings and explicit empty summaries. The source edits already work with positional anchors, named body properties and grouped validation. Acceptance distinguishes authored assignments, SDK effective reads, raw LikeC4 model and display reads. [Pinned declaration and positional text evidence](spikes/pinned-declaration-text.md)

## Success criteria

- SC-001. Kind changes preserve direct and protected bindings in flat and configured contexts, including instanceOf and import paths. Local, imported and instance reads reflect the new defaults where eligible. Computed membership changes are accepted, including a now-empty rule result. Ambiguous targets, unverifiable links and syntax errors remaining in changed files reject atomically. An unrelated baseline semantic diagnostic can remain.
- SC-002. Round trips between both spellings work for elements and nodes, including nested declarations, comments on both sides of equals, mixed EOL, BOM and an opaque fourth element string. Same-spelling requests alone leave bytes unchanged.
- SC-003. Unset removes own inline and repeated named assignments. Assert separate authored, SDK and native observations when appropriate. Cover deployment node and both instance forms with title removed ahead of a winning or a zero-length summary and competing named copies. Cover own instance description with inherited target summary, absent own fields and mixed patches with final kind or SDK-only final target.
- SC-004. Positional authoring and removal cover every supported slot, mixed named duplicates, retaining differently normalized values, and an escaped title's implicit view title and path. Check plain and tagged empty inline summary rejection and placement-only with a zero-length inline summary, with and without an effective named value. Check generator parity, gaps, Markdown inline and refusal when an edit would activate or discard the fourth opaque string.
- SC-005. The new operations and field diagnostics work across the SDK, all four standalone commands and their batch entries, including existing flag and field boundaries. A late validation error leaves in-place sources and separate output unchanged despite an earlier successful operation in the staged snapshot.
- SC-006. Typechecks, grammar check, full unit suite and changed-code mutation review pass the project gates. Coverage and changelog reflect the four tasks.

## Clarifications

| Question | Options | Decision and reason |
| --- | --- | --- |
| What happens to filters after kind reassignment? | Rewrite authored conditions, forbid membership changes, or recompute them | Recompute using unchanged rules. Filters describe kinds rather than individual source declarations. |
| How should removing text differ from storing empty text? | Store empty text or withdraw the assignment | Withdraw the assignment so LikeC4 applies its own fallback, preserving the existing explicit-empty behavior. |
| How to handle gaps in explicit positional text? | Invent a placeholder or require representable contiguous values | Require contiguous values in explicit requests. During an unset, preserve subsequent text by moving it to named body properties when needed. |
| What happens to an extra positional string? | Discard, risk activating it, or refuse a shift that would affect it | Keep it opaque and refuse the edit only when preserving its position is impossible. |
| Does removing an inline assignment expose an existing body property? | Always move the value, always unset every copy, or offer separate intents | Offer separate intents for remove-inline, explicit body placement and unset so the caller can choose. |
| Which surfaces? | Stateful SDK only, or SDK and generator plus existing standalone and batch paths | Include the generator for positional creation and all existing transports for each applicable operation. |
| Do failed filesystem writes need a new transaction? | Implement filesystem rollback now, or retain the existing pre-publication boundary | Retain the current boundary. The four tasks change declaration editing, and output failure recovery applies across the CLI. |

### Testing

Use Progon VMs for unit and changed-code mutation. Run focused Vitest checks via the project profile, full unit, lint and build, then mutation with survivor review. Integration, end-to-end, smoke and artifact contract tests are outside this project profile.

## Open questions

None identified before review.

## Decomposition preview

Declaration source transforms and kind checks, authored text operations, transport and compatibility, and documented and measured acceptance.

## Known residuals

None recorded before review.

## FOR-PLAN backlog

No pending design items.
