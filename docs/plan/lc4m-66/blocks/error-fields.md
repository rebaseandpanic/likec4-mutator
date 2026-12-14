<!-- выдержка -->
- Error fields. The SDK names the parts of an address alone, as the released step writers do; the batch puts them under the address field of the operation, and the standalone command under its flag:

| Defect | SDK field | `apply` field (after `mutations[i].`) |
|---|---|---|
| view selector: the new operations take the same `id` selector as the released flow writes and reject it with the same fields (an unknown, unnamed or non-dynamic view on `id`) | `id` | `id` |
| malformed chain or statement | `chain` (not an object), `chain.<key>` (unknown field, as US-2 and the released input checks name it), `chain.segments` (not an array, fewer than two), `chain.segments[i]`, `chain.segments[i].<field>`; inside flows and `addView` the statement path | same |
| malformed boundary | `path`, `path[k]` | same |
| chain or hop address | the field `updateViewStep` reports for the same defect: `address` (not an object), `path` (missing, empty or malformed path, a path to no statement), `segment`, `text` (stale guard), and `path` for a statement that is not a chain | the same under `address.` |
| part address in a move | the field `removeViewFlowPart` reports for the same defect, with `from` in place of `address` (`from`, `path`, `text`), and `from` for an address that selects no branch or handler | the same under `from.` |
| destination of a move | `to`, `to[k]` | same |
| boundary `at`; inserted segment | `at`; `segment`, `segment.<field>` | same |
| a new hop failing authored checks | `chain.segments[i].<field>` / `segment.<field>` | same |
| a created chain that does not contribute or activates invalid content (INV-9) | `chain` (or the statement's field inside flows and `addView`) | same |
| a rebound hop failing authored checks, INV-3, INV-9 | `at` (insertion), `segment` (removal) | `at`, `address.segment` |
| `addView` statements | `steps`, `steps[i]…` | same |

The standalone command renders each field as `--<flag>.<rest>` (`--address.path`, `--from.text`, `--chain.segments`). The channels are equivalent after each one's own pre-load decoding (US-1 shows a double defect).
