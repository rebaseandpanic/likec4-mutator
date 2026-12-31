# Views

[Documentation](../README.md)

## Reading views

`listViews(opts?)` lists every view declaration of every file — element, dynamic and deployment views — in LikeC4 document order, then source order; `opts.type` keeps one view type, `opts.file` the views of one file (exact file name).  `getView(id)` returns the view its selector names — a view id, or an unnamed view's `address` (see [Writing views](#writing-views)) — or `null`.

```typescript
const views = mutator.listViews({ type: 'dynamic' });
const view = mutator.getView('index');
// { id: 'index', type: 'element', title: 'Landscape', tags: ['next'], folder: 'Overview',
//   file: 'views.c4', sourceRange: { ... }, inModel: true, rules: [ ... ] }
```

A view reports its own values, as LikeC4 parses the declaration:

- `id` — the declared id; `null` for an unnamed element view (`view of app { … }`), which is selected by its `address`;
- `address` — unnamed element views only: `{ file, occurrence }`, the loaded file and the view's 1-based position among the unnamed element views of that file, in source order over all of its `views` blocks (named views and other files do not count, and read filters do not change it). It is not stable across edits: adding, removing or moving an unnamed view of the file, or changing its folder, renumbers the file; moving or renaming a named view does not;
- `type` — `element`, `dynamic` or `deployment`;
- `of`, `extends` — the reference as written (`text`) and what it resolves to (`target`: an element FQN, an element view id; `null` when it does not resolve, including `extends` of a view that is not an element view). An `of` whose first name is a top-level element declared more than once reads `target: null`, even where LikeC4 links it to one of those declarations;
- `title` — normalized to one line, an escaped slash `\/` kept, without the folder prefix LikeC4 adds (`views 'Ops' { view x { title 'T' } }` reads `title: 'T'`, `folder: 'Ops'`);
- `description` — `{ md }` for a Markdown string, `{ txt }` for a plain string;
- `tags` — without duplicates, in the order LikeC4's parse returns them: comma-separated groups last group first (`#next, #deprecated` reads `['deprecated', 'next']`);
- `links` — `{ url, label? }`;
- `folder` — the folder string of the enclosing `views` block;
- `file`, `sourceRange` — where the declaration is written;
- `inModel` — `false` for a declaration without a body (`view v`): LikeC4 builds no view from it;
- `order` — `{ value?, inModel }`: `value` is the numeric literal as written after the keyword (`3`, `-1`, `1.5`; absent when none is written), `inModel` whether LikeC4 applies it — a negative or non-integer `order` is a LikeC4 error that drops the property (with a comment between `order` and `-1`, LikeC4 applies `1`);
- `routing` — the view's own `routing` property, `spline` or `ortho`; when it is absent, LikeC4 uses the routing of the last `autoLayout` rule, which is reported on that rule (both written: LikeC4 uses the property and warns);
- `effectiveRouting` — in a bound project, the declared view's routing after applying its own `routing`, the routing of its last `autoLayout` rule, and the project default in that order of precedence;
- `variant` — a dynamic view's `variant`, `diagram` or `sequence`;
- `rules` — [view rules](view-rules.md#reading-view-rules); `steps` — [dynamic view steps](dynamic-view-steps.md#reading-steps), for dynamic views only.

`order`, `routing` and `variant` are read from their first occurrence, as LikeC4 reads them; a view that `extends` another reports only its own.

Absent fields mean the view declares none.  Values a view gets through `extends` from its parent, the element title LikeC4 shows for an untitled `view of X`, and the default title of `index` are not applied.  Views LikeC4 generates — an `index` when none is declared, implicit views — are not listed; [Generated views](#generated-views) reads them.  An id declared more than once (a LikeC4 error) is listed once per declaration; `getView` reports its first declaration in LikeC4 document order.

Reads are best effort on files with syntax errors: a view the parser recovers is listed with the rules the parser recovered. A recovered rule missing an operand, such as `include ->`, is reported at its position among them ([Reading view rules](view-rules.md#reading-view-rules) shows how it reads); text the parser does not recover into a rule is absent.

### Generated views

`listComputedViews()` lists the views LikeC4 generates for the selected project (the bound project, or the files of a flat mutator), and `getComputedView(id)` returns the one with that id, or `null` when the id is not in the generated set. An authored view with the same id does not decide it: a surviving authored declaration suppresses its generated view, while a bodyless one leaves it generated (see the cases below). Both are asynchronous. The source is LikeC4's own parsed model of the project, built from the sources as they are when the call starts: writes made while the call is pending do not change its result.

```typescript
await mutator.listComputedViews();
// [{ id: 'index', type: 'element', title: 'Landscape view', provenance: { kind: 'generated-index' } },
//  { id: '__app_api', type: 'element', title: 'Auto / API', provenance: { kind: 'implicit', element: 'app.api' } }]
await mutator.getComputedView('index'); // the first entry, or null
```

- A view is generated when it is in LikeC4's model and has no source document. Each result has `id`, `type`, `title` as LikeC4's model gives it, and `provenance`: `{ kind: 'implicit', element }` or `{ kind: 'generated-index' }`. There is no file, source range, address, rules or graph, and authored views never appear; `listViews` and `getView` read those.
- The list is in the order of LikeC4's model. A project with no source files lists nothing. Syntax or semantic errors in the sources do not fail the read: the result is what LikeC4 builds.
- Implicit views appear only when the project's `implicitViews` setting is `true`. The default is `false`, and a flat mutator, which has no project configuration, uses the default. LikeC4 builds no implicit view for an element that is the `of` of an authored view, for an imported element, or when the id is taken; the id is `__` and the element's FQN with `.` replaced by `_`, and when two elements give one id, the element LikeC4 builds first (parents before children) gets it.
- LikeC4 suppresses a generated view when an authored declaration with that id survives its parsing, which requires a body and, for `extends`, a parent name that resolves to an element view. It later drops an extending view whose parent did not survive. So:
  - a bodyless `view index` (or `dynamic view index`, `deployment view index`), or `view index extends missing { include * }`: the generated `index` stays listed;
  - `view index extends parent { include * }` with a bodyless `parent`: no generated `index` is built and the authored one is dropped, so the list has no `index` and `getComputedView('index')` is `null`.

  In every case `getView('index')` reports the declaration and a write by `index` selects it.
- When LikeC4 cannot build the project's model — for example an invalid custom color as the effective value, an imported element whose `extend` has a metadata key LikeC4 cannot copy, or a model that names an element LikeC4 dropped (a relationship to an imported element of an undeclared kind, a deployed instance of an element of an undeclared kind), or a kept deployment relationship that steps through a local instance into a descendant of an imported element ([Semantic validation](library.md#semantic-validation)) — both reads reject with a `GeneratedViewsUnavailableError` (`reason: 'generated-views-unavailable'`, no field), never an empty list or `null` ([Machine reasons](write-behavior.md#machine-reasons)).

The CLI reads are `list-computed-views` and `get-computed-view --id <id>` ([CLI](cli.md)). They are not operations of `apply`, which carries writes only.

#### Writes by a generated id

A generated view has no declaration to write. Every write that selects a view by id (`updateView`, `removeView`, `renameView`, `moveView`, the rule, step, flow and parallel writes, in the SDK, the CLI and `apply`) first selects the authored declaration with that id; an authored declaration, with or without a body, always wins. When no authored declaration has the id, the write is decided synchronously from the sources as the write sees them, earlier batch steps included:

- the id is one LikeC4 generates for the selected project: refused with `ViewIdentityError` reason `generated-view` on the selector (`id`), not as a missing view. A flat mutator generates `index` only; a bound project with `implicitViews: true` also generates its `__…` ids;
- whether LikeC4 generates it cannot be decided: refused with reason `generated-views-unavailable` on the selector. That is the case when LikeC4 cannot build the project's model (the states in which the reads above reject), and when text the parser could not recover names the id or, for an implicit view with `implicitViews`, an element name it is made of, or declares a custom color or an import;
- otherwise the released "no such view" refusal, without a reason — also for LikeC4's id of an unnamed view (`view_…`).

An affected deployment relationship is one LikeC4 keeps in the model (both deployment ends are among the model's deployment elements) with at least one end that steps through a local instance of an imported element into a descendant of that element ([Semantic validation](library.md#semantic-validation)). A write that passed the earlier refusals (the shape of the address and the patch, an empty selector, an ambiguous selection, the single authored declaration with or without a body) and selects a view by a non-empty id without an authored declaration in the selected project, while the sources it sees (earlier batch steps included) hold at least one affected relationship, is refused with `generated-views-unavailable` on the selector: `id` in the SDK, the selector of the command in the CLI, `mutations[i]` of the refused step in `apply`, where no step is published. This holds for `index`, the implicit ids with `implicitViews` and any other id. A relationship LikeC4 drops (an end in a node of an undeclared kind) does not count: when it is the only such relationship, no other unavailability cause remains and no authored `index` exists, `index` is refused as `generated-view`. Once the kind is declared (`addKind`, also in an earlier step of the same batch) the relationship is kept and `index` is refused with `generated-views-unavailable`. Removing one of two affected relationships, or patching a relationship's properties, changes nothing. The ordinary classification (`generated-view` or "no such view") returns only when the last affected end of the last such relationship is gone, by removing the relationship, replacing each affected end, or removing the node or instance with it, and no other unavailability cause remains (for example an invalid custom color). Writes that select no view by such an id are not refused for this: creating a view, the new id of a rename, `extends` and `navigateTo` references, addresses of unnamed views, block styles and globals. This is reproduced on the pinned LikeC4 1.60.0; in 1.61.1 only the same reference-parsing branch is confirmed, without running the computation.

```typescript
mutator.updateView('index', { title: 'Overview' });
// ViewIdentityError: field 'id', reason 'generated-view' — no authored `index`
```

Creating a view or renaming one to a generated id is not refused: once the declaration survives LikeC4's parsing it replaces the generated view, as LikeC4 does (after `addView({ id: 'index', type: 'element' })`, `listComputedViews()` no longer lists `index`; after removing it, `index` is generated again).

In a bound project, a `group` rule also reports `effectiveStyle` with its color, border and opacity. The authored `opacity` keeps its spelling, and the effective percentage is limited to 0–100 as in LikeC4. Missing fields use the configured group defaults, and a missing group color falls back to the project element color.

### `views` blocks

`listViewsBlocks(opts?)` lists the `views` blocks of every file, in LikeC4 document order, then source order; `opts.file` keeps the blocks of one file (exact file name).  A block is addressed by its `file` and its `index` among the `views` blocks of that file.  Each block reports:

- `file`, `index`, `sourceRange`;
- `folder` — as LikeC4 reads it, on one line; absent when none is written or it is blank (`views '' { … }`);
- `styles` — the shared styles (`style` and `global style` rules) in source order, with the fields of view rules (see [Reading view rules](view-rules.md#reading-view-rules)) and paths `[i]`; their references resolve as LikeC4 scopes a `views` block — an element in the document scope, then a deployment node, then an instance (`target` in the `{ model }` / `{ deployment }` shape).  LikeC4 applies them before the own rules of each element and dynamic view of the block, and not to its deployment views; they are not listed among the rules of the views.  A target that links to a deployment node or instance is reported, but LikeC4 drops it from the style;
- `views` — the ids of the views the block declares, in source order (`null` for an unnamed view).

```typescript
mutator.listViewsBlocks({ file: 'views.c4' });
// [{ file: 'views.c4', index: 0, folder: 'Overview', styles: [ ... ], views: ['index', 'flow'], sourceRange: { ... } }]
```

## Writing views

View writes and `getView` select a view by its view selector `id`: a view id, or an unnamed view's address `{ file, occurrence }` (as `listViews` reports it; the file is matched as the other address files are, so `./tmp/../views.c4` names `views.c4`). The step, flow and parallel writes refuse an addressed view on `id`, as any element view: only dynamic views have steps. A malformed selector — not a string or an object, an object with other keys than `file` and `occurrence`, a `file` that is not a string, an `occurrence` that is not a whole number from 1 — is refused before any other check, on `id`, `id.file` or `id.occurrence`, by reads and writes alike. A write refuses an address whose file is not one loaded file on `id.file`, and one past the unnamed views of the file on `id.occurrence`; `getView` returns `null` for either. A rejected write throws an `InvalidWriteError` naming the option (see [Rejected writes](write-behavior.md#rejected-writes)) and changes no file. That includes an edit the edited file would not parse after (for example while it already has syntax errors): it is refused on the input that addresses the text — `id` for `updateView` and `removeView`, `file` for `addView`, `rule.expression` / `address` for the rule writes, `step`, `patch`, `to`, `address` or `statements` for the step writes.

View writes are allowed while other loaded files have syntax errors. Every view write that adds or removes text other than view properties resolves the references of the loaded files again, view rules, steps, `navigateTo`, `extends` and `of` included, and is rejected when one that survives the write would then link to something else or no longer resolve; references inside the text a write removes do not survive it. Only an `updateView` that changes view properties alone — not the header (`target`, `extends`), the type or the block (`folder`) — is not checked this way. The error names the option that writes the text: `id` (`addView`, `removeView`), `folder` (`updateView`), `target`, `extends` or `type` (`updateView`, under the rules of [Changing `of` and `extends`](#changing-of-and-extends) and [Changing a view's type](#changing-a-views-type)), `newId` ([`renameView`](#renaming-views)), `file` ([`moveView`](#moving-views-to-another-file)), `rule.expression` or `address` (rule writes), `step`, `patch`, `to`, `address` or `statements` (step writes).

### Adding views

A named dynamic view can take `steps`, an array of [authored steps, chains and flows](dynamic-view-steps.md#writing-chains). The result is the same as creating the view, then appending each statement in order after its properties and before a trailing `autoLayout`. A statement can use `navigateTo` with the new view's own id. An empty array works like omission. A non-array or `steps` on an element or deployment view rejects on `steps`. A rejected statement names its field, such as `steps[1].segments[0].target`, and rolls back the whole creation. A named creation returns `undefined`.

`addView(opts)` adds a view: `id` (`null` for an unnamed element view, below), `type` (`element`, `dynamic` or `deployment`), and optionally `target` (the `of` element of an element view), `extends` (the element view an element view extends), `title`, `description` (both fields accept `TextInput`), `tags`, `links`, `variant` (a dynamic view's `diagram` or `sequence`), `includes`, `autoLayout`, `file`, `folder` and `block`. `tags`, `links` and `variant` are written and checked as [`updateView`](#updating-views) writes them: declared tags only, first in the body; link URLs in a LikeC4 URI form, with an optional label, after the title and description; `variant` only on a dynamic view. Every field is checked before anything is written; `order` and `routing` are set afterwards with `updateView`.

Pass `target` as a visible written reference such as `platform.api` or its canonical imported identity `@catalogue.platform.api`. The library writes the spelling visible in the destination file and uses that element's scope to check `includes`.

```typescript
mutator.addView({
  id: 'appDetails',
  type: 'element',
  extends: 'appView',
  title: 'App details',
  description: 'The services of the app',
  includes: ['app.db'],
  file: 'views.c4',
});
// written at the end of the first views block of views.c4:
//   view appDetails extends appView {
//     title 'App details'
//     description 'The services of the app'
//     include app.db
//     autoLayout TopBottom
//   }
```

- **Placement with `block`.** Append to the selected existing `views` block and inherit its folder. Both `file` and `folder` are optional and must agree with the address when supplied.
- **Placement without `block`.** Use the loaded `file` if given. Otherwise choose the first file in LikeC4's document order with a `views` block, then the first with a `model` block, then the first loaded file. Append to the first `views` block in the chosen file, or the first matching [folder](#view-folders-and-views-blocks) when supplied. If no such block exists, create it at the end of that file.
- **Includes** are checked as LikeC4 reads them in the new view: each item forms one `include` rule; its references resolve in the chosen file with the scope of the `of` element, or of the `extends` parent's `of` element (a name unique in the document, the frame's descendants, qualified names; in a deployment view deployment nodes and instances — a logical element is not accepted in an `include`); kinds, tags, relationship kinds and custom colors are declared, library icons exist, an icon URI does not start with `file://`, an opacity lies within 0%..100%, a `with` body gives its icon once; a `navigateTo` names a declared view (from a relation's `with`, a dynamic view). Rejected as well are the items LikeC4 drops without an error: a relation predicate in a dynamic view, `with` on a wildcard, `element.kind` or `element.tag` in a dynamic view, `with` on `element.kind` / `element.tag`, and `with` in a deployment view.
- **`extends`** needs an element view without `target`; the parent must be declared once, as an element view with a body (LikeC4 makes no view of `view p`), and its own `extends` chain must neither lead back to the new view nor run into a cycle of other views: LikeC4 drops the views of an `extends` cycle, and every view that extends into one, without an error.
- **Unnamed element view.** `id: null` asks for a view without a name; it must be said explicitly, so an omitted `id` is refused. Only an element view can be unnamed (the grammar requires the name of a dynamic or deployment view), with or without `target` or `extends`. The header is written without the id (`view of app.api {`, `view extends appView {`, `view {`); placement, folder and every other check are those of a named view. A named creation returns nothing; an unnamed one returns `{ address }`, the new view's address in the numbering of its file after the write (the same address `listViews` then reports for it), which a later call or batch step uses to select it. LikeC4's generated id of an unnamed view (`view_…`) is not an address: a selector with it names no view.

```typescript
const { address } = mutator.addView({ id: null, type: 'element', target: 'app.api', folder: 'Services' });
mutator.updateView(address, { title: 'API' });
```

- **Rejected**, with nothing changed: an omitted `id`, `null` for a dynamic or deployment view, a bad or already declared `id` (`id`); a `target` that is not a reference or does not resolve (`target`); `extends` with `target`, on a dynamic or deployment view, or naming no element view with a body, or closing a cycle or extending into an existing one (`extends`); a `file` that is not loaded (`file`); an `includes` item as above (`includes[i]`); a bad `autoLayout` (`autoLayout`); an undeclared tag (`tags[i]`); a faulty link: links that are not an array (`links`), a position without a link object or a missing or invalid URL (`links[i].url`), a label that is not a string (`links[i].label`); `variant` on an element or deployment view, or a value other than `diagram` or `sequence` (`variant`); a `folder` with a line break (`folder`).
- A `navigateTo` or `extends` already written with the new id resolves once the view exists; that is not a change.

### Updating views

`updateView(id, patch)` changes the own properties of the view its selector `id` names — a view id or an unnamed view's address — and returns `{ changedFiles }` (the view's file, or `[]` when nothing changed). `target` and `extends` change its `of` and `extends` ([Changing `of` and `extends`](#changing-of-and-extends)), and `type` converts it ([Changing a view's type](#changing-a-views-type)); the other fields are:

- `title`, `description` — REPLACE using `TextInput`. `null` removes the property and `''` writes an empty value.
- `tags` — REPLACE (declared tags only; `[]` removes them, keeping the list's comment); an existing list keeps its commas and comments ([tag lists](text-and-metadata.md#replacing-and-removing-tag-lists)); `links` — REPLACE (`{ url, label? }`; `[]` removes them);
- `autoLayout` — replaces the view's last `autoLayout` rule in place (the one LikeC4 uses), or is appended as the last rule; `null` removes every `autoLayout` rule;
- `order` — a non-negative safe integer, REPLACE; `null` removes it. LikeC4 reads the first `order`: it is replaced and later ones are removed. An invalid literal already written (`order -1`, `order 1.5`, with comments or a line break before it) is replaced or removed over exactly the keyword and the literal: a `;` after it is kept by a replacement and removed with it, a line the property stands alone on goes with it, a rule or `}` after it on its line is kept;
- `routing` — `spline` or `ortho`, REPLACE; `null` removes it. Written next to an `autoLayout` routing, LikeC4 uses the property (and warns); the `autoLayout` routing is written with `autoLayout`;
- `variant` — a dynamic view's `diagram` or `sequence`, REPLACE; `null` removes it;
- `folder` — moves the declaration into the `views` block of that folder in the same file (see [View folders and views blocks](#view-folders-and-views-blocks)).

```typescript
mutator.updateView('appView', { title: 'App', tags: ['next'], autoLayout: 'LeftRight' });
// { changedFiles: ['views.c4'] }
```

Properties go where the grammar puts them: tags first in the body, then the other properties, before any rule or step; a view declared without a body (`view v`) gets one, and LikeC4 then makes it a view. Other text and comments of the body are kept. The update is allowed while another loaded file has syntax errors; an edit that would leave the view's own file unparsable is refused, on `id`. Rejected, with nothing changed: an `id` that names no view or a view declared more than once, a read-only file (`id`); an address miss (`id.file`, `id.occurrence`); an undeclared tag (`tags[i]`); a faulty link (`links`, `links[i].url`, `links[i].label`, as for `addView`); an invalid `autoLayout`, `''` included (`autoLayout`); an `order` that is negative, not an integer or not a safe integer (`order`); another `routing` (`routing`); another `variant`, or a `variant` of an element or deployment view (`variant`); a `folder` with a line break, or a move that would change what a reference links to (`folder`).

### Changing `of` and `extends`

`updateView(selector, { target, extends })` sets, replaces or clears an element view's `of` element (`target`, in the notation of [Adding views](#adding-views)) and its `extends` parent, named or addressed; `null` clears a clause, an omitted field keeps the written one. The final declaration has at most one of the two, so a switch clears the old clause in the same patch. A switch between `of x` and `extends x` of one name, where `x` is both an element and a view, is written as two writes would write it: the old reference goes with its keyword, and the new clause is checked as any new one:

```typescript
mutator.updateView('v', { target: 'cloud.api' });           // view v of cloud.api
mutator.updateView('v', { extends: 'index', target: null }); // view v extends index
mutator.updateView({ file: 'views.c4', occurrence: 1 }, { extends: null });
```

- **The final declaration.** The patch is checked as the declaration after all its fields: a value for a clause the view's type lacks is refused on that field, never dropped (`target` or `extends` on a dynamic or deployment view, `variant` on an element view); `null` removes a written clause; a `null` for a clause the view neither has nor can have is refused on that field, and otherwise changes nothing.
- **References.** Every reference keeps what it links to ([Reference policy](write-behavior.md#reference-policy)), checked over the whole `extends` chain in both directions: the view, every view that extends it directly or through other views (one in a read-only shared file included), and the views whose scope it inherits. An explicit reference that would link to another element refuses the update, the written anchor `api` of `include api.*` included; the elements a wildcard selects follow the new scope, and a bare `*` simply follows it.
- **Projects.** In a workspace, the new clause and the chain are checked in every project that reads the view's file; a reference that would need different outcomes in different projects is refused as `interpretation-conflict`.
- **Rejected**, with nothing changed: a patch that would leave both clauses, on the clause field it sets (`target` when it sets both); a `target` that does not resolve to an element (`target`); an `extends` naming no view, a view declared more than once, a dynamic or deployment view or one without a body (`extends`); an `extends` that would close a cycle — through the view itself, as `extends` of the view's own id, or through other views, in any project that reads the view's file, which the detail names (`extends`); a view in a read-only file (`id`); and a reference that would lose its binding, link to another declaration, become ambiguous, or cannot be proved, on the clause field the patch sets.

### Changing a view's type

`updateView(selector, { type })` converts a view to `element`, `dynamic` or `deployment`, in all six directions. Only the header keyword changes (`view`, `dynamic view`, `deployment view`); the name, title, description, tags, links, properties, rules, steps and comments stay as written. A `type` equal to the view's own type changes nothing, and the patch's other fields apply as usual.

```typescript
mutator.updateView('checkout', { type: 'dynamic' });                     // dynamic view checkout { … }
mutator.updateView('index', { type: 'dynamic', target: null });         // clears `of` in the same patch
mutator.updateView('flow', { type: 'element', variant: null });         // clears the variant in the same patch
mutator.updateView('runtime', { type: 'deployment', folder: 'Deploy' }); // type and views block in one patch
```

- **The final declaration.** The whole patch is evaluated as one declaration ([Changing `of` and `extends`](#changing-of-and-extends)): the same patch may clear `of`, `extends` or `variant` and change the type; a value for a clause the final type lacks (`{ type: 'element', variant: 'sequence' }`) is refused on that field before the conversion is judged. Nothing is removed implicitly.
- **Strict conversion.** The conversion is refused as a whole, with nothing changed, when the final declaration does not fit the target type. The `ViewIdentityError` has `reason: 'incompatible-conversion'` and lists every item in `incompatible`, `{ file, line, column, kind, text }` at its position before the write, in source order:

  | `kind` | Item |
  |---|---|
  | `rule` | a rule kind the target type lacks (`exclude`, `group` and `rank` in a dynamic view; `group`, `rank` and `global style` in a deployment view; `includeAncestors` outside a deployment view), every `global predicate` (it names a predicate group in an element view and a dynamic predicate group in a dynamic view), and each predicate item the target type's rule checks reject because LikeC4 reports, drops or ignores it there: a relation predicate in a dynamic view, `with` on a wildcard, kind or tag in a dynamic view, `with` in a deployment view, a model element in a deployment view's `include` |
  | `step` | a step, chain or `parallel` block outside a dynamic view |
  | `clause` | a written `of` or `extends` on a dynamic or deployment view, a written `variant` outside a dynamic view, that the patch keeps |
  | `reference` | a reference in the view that breaks the binding rule under the target type: one that links to a declaration would link elsewhere, stop resolving or become ambiguous; one that links to nothing would link to a declaration other than this view. One that would link to the converted view itself is accepted |
  | `shared-style` | a shared style of the `views` block the view is in after the patch, when the conversion crosses the deployment boundary: LikeC4 applies shared styles to element and dynamic views and not to deployment views. The style is not edited. A block the view leaves through `folder` does not count |
  | `incoming-reference` | a reference to the view that requires its current type: an `extends` naming an element view; a `navigateTo` that accepts only a dynamic view (in a relation predicate's `with { }`, a dynamic step, a model or deployment relationship) |
  | `unnamed` | an unnamed view converted to dynamic or deployment, which LikeC4 declares only with a name |

  The refusal's `field` is `id` for an unnamed view; the clause field (`target`, `extends` or `variant`) when the only item is that written clause; else `type`. LikeC4 1.60.0 has no other property that one view type has and another lacks, so the contract's `property` kind does not occur. The references of an unnamed view are judged as if it had a name, so its refusal lists them with the `unnamed` item.
- **Projects.** References are checked in every project that reads the view's file, those in read-only shared files included: a shared `extends` that links to the converted view in its project is an `incoming-reference` item; one that links to another project's view of the same name, or to nothing, is not.

### Renaming views

`renameView(id, newId)` renames the element, dynamic or deployment view declared once as `id` and returns `{ changedFiles }`, in load order. The declaration's name and every view reference that links to that declaration are rewritten in one write: `navigateTo` in an element or relation predicate's `with { }`, in a dynamic step, in a model or deployment relationship body and in a global predicate's `with { }`, and `extends` of element views. Other text with the same spelling stays: an element named like the view, a title, a comment, and a view reference that links to another view or to nothing.

```typescript
mutator.renameView('checkout', 'payment');
// { changedFiles: ['model.c4', 'views.c4'] }
```

- **Per project.** In a workspace, a reference is checked in every project that reads its file. It is rewritten when one project links it to the renamed declaration and every other project links it to that declaration or to nothing. Every other reference of those projects must keep what it links to ([Reference policy](write-behavior.md#reference-policy)). A file read by several projects is read-only, so a reference there that must be rewritten refuses the rename: as `interpretation-conflict`, with each project's binding, when the projects that read it bind it differently (the renamed view in one, nothing or another view in another), else in the read-only form.
- **No-op.** Renaming a view to its own id changes nothing.
- **Unnamed views** have no id and are not renamed.
- **Manual layouts.** A manual layout snapshot keyed by the old id is not touched and no longer applies to the renamed view.
- **Rejected**, with nothing changed: no view `id`, an `id` declared more than once, an unnamed view's address, or a view in a file the mutator cannot edit (`id`); a `newId` that is not one identifier, that an authored view (with or without a body) already declares in a project that reads an edited file, a reference that must be rewritten in a read-only source, text the parser could not recover or an ambiguous view reference that names `id` or `newId` (the "cannot be proved" form), or a reference that would lose its binding or become ambiguous (`newId`). A reference that links to the renamed view in one project and to another view in another is refused as a `ViewIdentityError` with `reason: 'interpretation-conflict'` and its `conflicts`: the reference and each project's binding (`edited`, `none`, or `other` with the declaration's position).

### View folders and views blocks

Use `block: { file, index }` to select an existing [block](write-behavior.md#block-occurrences) by its zero-based position among the file's `views` blocks. The view takes that block's folder. Any separate file or folder must agree with the address. An address never creates a block.

```typescript
const block = { file: 'views.c4', index: 1 };
mutator.addView({ id: 'runtime', type: 'element', block });
mutator.updateView('index', { block, title: 'Overview' });
mutator.moveView('runtime', { block: { file: 'ops.c4', index: 0 } });
```

`addView` appends to the selected block. `updateView` moves the declaration to its end within the same file, even across equal folders. Selecting the current block leaves the declaration in place and applies any other edits. Block addresses stay unchanged. Element and dynamic views inherit the destination's shared styles and lose the source's. Deployment views use neither block's shared styles.

An addressed update rolls back the entire patch on failure.

| Cause | Field |
| --- | --- |
| Invalid folder value | `folder` |
| Different folder after LikeC4 normalization, or another file | `block` |
| Incompatible type change, including shared styles of the selected destination | `type` for a named view or `id` for an unnamed view, with all incompatible items |
| Changed reference caused by relocation | `folder` when supplied, otherwise `block` |
| Syntax error in the file or the relocated result | `block` |

The following folder selection rules apply without an address.

LikeC4 takes a view's folder from its `views` block: `views 'Ops' { view a { … } }` is the view `a` in the folder `Ops`, and LikeC4 shows its title as `Ops / <title or id>`. A folder that is absent, `''` or blank is no folder. So a view changes folder by moving: `updateView(id, { folder })` moves the view's declaration — its text as written, with the comments directly above it, re-indented — to the end of the first `views` block of the same file whose folder is `folder` as LikeC4 reads both, or into a new `views '<folder>' { … }` block at the end of the file when there is none. `null`, `''` and a blank folder choose the first block without folder, or a new `views { … }` block. `updateView` never moves a view to another file; `moveView` does ([Moving views to another file](#moving-views-to-another-file)).

```typescript
// views.c4: views { view index { … } }  views 'Ops' { view runtime { … } }
mutator.updateView('runtime', { folder: 'Team' });
// views { view index { … } }  views 'Ops' { }  views 'Team' { view runtime { … } }
mutator.addView({ id: 'flow', type: 'dynamic', folder: 'Ops' });
// … views 'Ops' { view flow { … } } …
```

- The block a view leaves stays, emptied or not; a view whose block already has that folder is not moved (`changedFiles: []`).
- The folder is written as a single-quoted string, escaped (`views 'It\'s' {`); a folder with a line break is rejected (`folder`).
- References inside the moved declaration keep what they link to — it stays in the same document — and the move is checked like the other view writes (rejected on `folder` otherwise).
- An element or dynamic view gets the shared styles of its new block (`views { style … }`) and loses those of the old one; LikeC4 applies them before its own rules.
- `addView({ folder })` writes the new view into the first block of the chosen file with that folder, or a new block at its end; without `folder`, into the first `views` block of the file, whatever its folder.

A block itself is written by its address `{ file, index }` — `index` its position among the `views` blocks of that file, as `listViewsBlocks` reports it. Each write returns `{ changedFiles }`:

- `updateViewsBlock(block, { folder })` sets the block's folder, replacing the written string or writing it after the keyword (`views 'Ops' {`); `null`, `''` or a blank folder remove it (`views {`). Every view of the block then reads that folder; a folder equal to the block's changes nothing.
- `addViewsBlockStyle(block, rule, opts?)` adds a shared style: a `style` or `globalStyle` rule as for [Writing rules](view-rules.md#writing-rules), written right after the block's last shared style (before its first view when it has none), or before the shared style at `opts.before` `{ index, text? }`.
- `updateViewsBlockStyle(block, address, patch)` patches the shared style at `address` `{ index, text? }` in place, as `updateViewRule` patches a view rule; `removeViewsBlockStyle(block, address)` removes it with its lines.

```typescript
mutator.addViewsBlockStyle({ file: 'views.c4', index: 0 }, { kind: 'style', targets: 'app.db', style: { shape: 'cylinder' } });
mutator.updateViewsBlockStyle({ file: 'views.c4', index: 0 }, { index: 0 }, { kind: 'style', style: { color: 'amber' } });
mutator.updateViewsBlock({ file: 'views.c4', index: 1 }, { folder: null });
```

- `addViewsBlockStyleTarget(block, style, target, opts?)`, `updateViewsBlockStyleTarget(block, address, target)` and `removeViewsBlockStyleTarget(block, address)` add, replace and remove one target of the shared style at `style` / `address` `{ index, text? }` — `global style` references count in `index` and hold no targets (rejected on `style` for an add, `address` for an update or remove) — with the target address `target: { index, text? }` in `address` and `opts.before` `{ index, text? }`, as [Writing rule targets](view-rules.md#writing-rule-targets) writes a view rule's targets; a target is checked in the scope of the block.

```typescript
mutator.addViewsBlockStyleTarget({ file: 'views.c4', index: 0 }, { index: 0 }, 'app.cache');
mutator.removeViewsBlockStyleTarget({ file: 'views.c4', index: 0 }, { index: 0, target: { index: 0, text: 'app.db' } });
```

The input form of every target write is checked first, `block` included (`block.index` an integer from 0, so `-1` is rejected on `block.index` even in a file that is not editable); then a block in a file that is not editable is rejected on `block.file`, before the range of `block.index` and before the style, target and value checks.

Shared styles are checked as view rules are — target lists, references, declared kinds, tags and colors, style values, `TextInput` notation, a `global style` naming a global style or style group — with two differences: a block takes `style` and `globalStyle` only, and its references resolve as LikeC4 scopes a `views` block (an element, then a deployment node, then an instance); a target that links to a deployment node or instance is rejected, as LikeC4 drops it from the style. LikeC4 applies the shared styles before the own rules of each element and dynamic view of the block, and not to its deployment views. There is no move of a shared style: its place is set by `addViewsBlockStyle`. Rejected, with nothing changed: a file that is not loaded (`block.file`), an index out of range (`block.index`), a folder with a line break (`folder`), a kind other than `style` and `globalStyle` (`rule.kind`), the rule's values (`rule.*`, `patch.*`), an address out of range or a `text` that does not match (`address.index`, `address.text`, `before.*`).

### Moving views to another file

`moveView(selector, { file?, block?, folder? })` moves the declaration of the view its selector names — a view id, or an unnamed view's address `{ file, occurrence }` — to `file`, another loaded editable file of the same project, and returns `{ changedFiles }` (both files, in load order); for an unnamed view also `address`, its address in `file` after the move. The declaration moves as the folder move carries it: on lines of its own, with the comments directly above it and the trailing comment of its last line; sharing a line with other code (`views { view a { … } view b { … } }`), the declaration alone. Type, id, header and body are kept as written, re-indented.

```typescript
mutator.moveView('runtime', { file: 'ops.c4' });
// { changedFiles: ['ops.c4', 'views.c4'] }
mutator.moveView({ file: 'views.c4', occurrence: 1 }, { file: 'ops.c4', folder: 'Team' });
// { changedFiles: ['ops.c4', 'views.c4'], address: { file: 'ops.c4', occurrence: 3 } }
```

- **The block.** Supply `file`, `block` or both. A block address supplies its own file and folder and appends the declaration to that exact block. Without an address, an omitted `folder` keeps the folder of the view's current block as LikeC4 reads it. The view goes to the end of the first `views` block of `file` with that folder, or into a new block at the end of `file`, as for [a folder move](#view-folders-and-views-blocks): `null`, `''` and a blank folder choose a block without folder, and a block whose folder matches after LikeC4 reads it is reused, whatever its shared styles. The block the view leaves stays, even when empty. Shared styles of the new block apply to element and dynamic views, not to deployment views.
- **References.** Every reference in the two files keeps what it links to, in every project that reads them ([Reference policy](write-behavior.md#reference-policy)): those in the moved text too, resolved from `file` — an import that only the old file has is not added. A reference that linked to nothing may start linking to the moved view, and to nothing else. References to the moved view from other files, read-only shared files included, keep their target; they are not rewritten.
- **Drill-down.** LikeC4 gives a computed element node with no `navigateTo` its drill-down when it computes the views: among the successfully computed element views whose `of` is that element and that have no `extends`, implicit views included, in the parsed model's order, the first one other than the view the node is in. A move may change that order, and so the view LikeC4 picks; a written `navigateTo` keeps its target.
- **Unnamed views** are renumbered in both files; the result's `address` is the moved view's new one, and a later write — a later step of a batch included — selects by the new numbering.
- **Manual layouts** are not touched.
- **Rejected**, with nothing changed: the selector as for [Updating views](#updating-views), a view in a read-only file or one holding text the parser could not recover (`id`); a folder with a line break, a blank one included (`folder`); a `file` that is not loaded, read-only or the view's current file (a move within the file is `updateView({ folder })`); moved text with an `icon` or `link` value starting with `./` or `../` (LikeC4 resolves it from the declaring file; `/` and `@alias` values move); a project that reads the old file but not `file`; the view's id declared by another authored view in a project that reads `file`; a reference that would lose its binding, link to another declaration or become ambiguous, or that cannot be proved; and a reference that needs different outcomes in different projects (`interpretation-conflict`) — on `file` when supplied. With only an address, same-file moves, relative values, loss of project or import visibility and syntax errors use `block`. Conflicting selectors use `block`. Duplicate ids found in the destination and changed reference bindings still use `file`.

### Removing views

`removeView(id, { cascade? })` removes the declaration of the view its selector `id` names — a view id, or an unnamed view's address `{ file, occurrence }` (see [Writing views](#writing-views)) — and returns `{ changedFiles }` — with `cascade: true` also `cascaded`, the references the cascade removed (see [Removing referenced elements](write-behavior.md#removing-referenced-elements) for the shapes). A manual layout snapshot of the view (a file kept by LikeC4's layout tooling) is not touched.

An unnamed view has no id, so no reference names it: its removal only shifts the addresses of the unnamed views after it in its file. References to a named view from outside its declaration follow the reference policy:
- a `navigateTo` in an element predicate's `with` (any view, or a global predicate group), or in a relation predicate's `with`, a dynamic step, the body of a relationship or a deployment relationship (a dynamic view) rejects the removal by default; with `cascade: true` the `navigateTo` property is removed, and a predicate's `with { … }` it leaves empty goes with it (a step or relationship body keeps its braces);
- `extends` of an element view rejects the removal in both modes, listing every view of the `extends` chain;
- `navigateTo` in a recovered step is reported once as a typed navigation reference, including inside a dropped branch or handler. A cascade clears only that property and preserves the surrounding step, its other properties and its path. An import or a reference the parser could not recover retains conservative protection.

A rejection is a `ReferencedRemovalError` on `id` listing each reference with its file, line, column, role, whether `cascade` removes it, and the view it is written in (or `global: { type, name }`, the definition). References inside the removed declaration itself (a view that navigates to itself) go with it and do not block. A view declared more than once, or not at all, is a plain `InvalidWriteError` on `id`; a malformed selector, or an address whose file is not loaded or that is past the unnamed views of the file, is one on `id`, `id.file` or `id.occurrence`, as for every view write.
