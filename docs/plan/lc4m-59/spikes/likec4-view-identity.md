# Spike: view identity in LikeC4 1.60.0

Source-reading spike against the pinned `@likec4/language-server` 1.60.0 distribution installed for the project. It runs no product code.

## Grammar

- `ElementView` is `view` + optional name + optional alternative (`extends` ElementViewRef | `of` ElementRef) + optional body. A name, `of` and `extends` are all optional, and `of` and `extends` exclude each other. `view { }`, `view of x { }` and `view extends p { }` are unnamed element views. (generated grammar, rule `ElementView`)
- `DynamicView` is `dynamic view` + required name + optional body. `DeploymentView` is `deployment view` + required name + optional body. Unnamed dynamic and deployment views do not parse. (generated AST: `DynamicView.name: Id`, `DeploymentView.name: Id`, `ElementView.name?: Id`)
- `ViewRef` cross-references any view; `ElementViewRef` cross-references element views; `DynamicViewRef` cross-references dynamic views. References link to authored declarations only.

## Generated ids

- An unnamed element view gets `view_` + hash(document URI, AST path, resolved `of` FQN or empty). The id changes when the view moves, when anything before it in the document changes its AST path, and when its `of` changes. (`ViewsParser`, element view parse)
- The parser also has a `dynamic_` + hash fallback for an unnamed dynamic view, which the grammar never produces.

## Generated views

`buildModel` builds the parsed model of a project:

- When no parsed view has id `index`, it prepends an element view `index` titled `Landscape view` with `include *`. It carries no source document.
- When the project config has `implicitViews: true`, for every element FQN that is neither the `of` of an authored element view nor a global FQN, it adds an element view `__` + FQN with `.` replaced by `_`, `viewOf` the FQN, title `Auto / <element title>` and `include *`, skipping ids already taken. It carries no source document.
- Authored views carry `docUri` and `sourcePath`; the generated ones do not, so provenance is decidable from the parsed model alone.
- `ModelBuilder.parseModel(projectId)` returns the parsed model with these views asynchronously; `computeModel` computes them. When the project has no documents, or when building the model data throws, the internal builder logs and returns `null`, and `parseModel` substitutes the empty model; the returned model alone does not tell the two apart (`model-builder.mjs`, `unsafeSyncParseModelData`).
- An element view without a body is not added to the parsed views (`ViewsParser`), so a bodyless authored `view index` does not suppress the generated `index`.

## Consequences for the spec

- The unnamed view address cannot use the native id: it is unstable under ordinary edits.
- Unnamed authoring applies to element views only.
- Computed views have no source declaration and no references can link to them from source.
- An authored view whose id equals a generated id suppresses generation only when it survives parsing (`ViewsParser`); a bodyless one, or one whose `extends` does not resolve (the parser's invariant throws and the view is skipped), does not. Generation (`buildModel`) runs before `resolveRulesExtendedViews` (`@likec4/core` compute-view), which drops an extending view whose parent was not parsed: `view index extends parent { … }` with a bodyless `parent` suppresses the generated `index` and is then dropped, so the final model has no `index`.
- Automatic drill-down (`assignNavigateTo`, after `computeModel`): for a node without `navigateTo`, the first successfully computed element view with that `viewOf` and no `extends`, in parsed order, other than the node's own view.
- Telling a failed build from an empty project needs more than the public `parseModel` result.
