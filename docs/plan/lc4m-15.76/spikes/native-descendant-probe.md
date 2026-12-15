# Spike: imported descendant through a local instance on LikeC4 1.60.0

Source commit: d9a3e113421ab581757511f30636872fcbcd9e33. Probes ran as temporary Vitest files through Progon on the test VM and were deleted afterwards.

## Root cause in the pinned services

`@likec4/language-server` 1.60.0, `model/parser/FqnRefParser.mjs`, `parseFqnRef`: when the referenced element is reached through a deployed instance, the parser returns `{ deployment, element: resolveFqn(refValue) }`. Unlike the imported branches, this one has no `project`. For an element of a provider project the element FQN is the provider-local one (`remote.leaf`).

`@likec4/core` 1.60.0 stores imported elements under their global FQN (`@provider.remote.leaf`, `addImportedElement`). `LikeC4DeploymentModel.deploymentRef` looks the element up by the unqualified FQN through `LikeC4Model.element`, which throws `Element remote.leaf not found`.

`@likec4/language-server` 1.61.1 (latest on 2026-12-15, `npm view`) has the same `parseFqnRef` branch.

## Probe 1

Workspace: `app` imports `remote` from `provider` (`remote = service { leaf = service }`), `zone prod { replica = instanceOf remote }`, `zone origin`.

| Relationship | validateModel layout false | validateModel | listComputedViews / getComputedView('index') | updateView('index') | updateView('missing') |
| --- | --- | --- | --- | --- | --- |
| `origin -> prod.replica.leaf` | `[]` | one record: origin `views`, project `app`, message `Element remote.leaf not found` | reject `GeneratedViewsUnavailableError` reason `generated-views-unavailable`, message `[generated-views-unavailable] Element remote.leaf not found` | `ViewIdentityError` reason `generated-view` | `InvalidWriteError`, no reason |
| `prod.replica.leaf -> origin` | same | same | same | same | same |
| `origin -> prod.replica` (control) | `[]` | `[]` | `index` listed | `generated-view` | no reason |

The provider project's computed views are listed in every case.

## Probe 2

| Source | validateModel layout false | validateModel | listComputedViews | updateView('missing') |
| --- | --- | --- | --- | --- |
| `origin -> replica.leaf` inside the instance body of `replica` | `[]` | one `views` record of `app`, `Element remote.leaf not found` | reject `generated-views-unavailable` | `InvalidWriteError`, no reason |
| deployment view `include prod.replica.leaf` (no relationship) | language error `Must reference deployment nodes or instances, but not internals` (app/model.c4:8:13) | the same language error | `index` listed | `InvalidWriteError`, no reason |

## Conclusions

- The failure is the native model materialization of a deployment relationship that steps into an imported element through an instance, in any written place of the relationship. Language diagnostics do not report it; the layout step and the computed-view reads do.
- A deployment view predicate with the same reference is a language error in 1.60.0, so it is not this boundary.
- The generated-id write decision disagrees with the reads in the affected project: the documented contract in `docs/guides/views.md` ("Writes by a generated id") requires `generated-views-unavailable` whenever the reads reject.
