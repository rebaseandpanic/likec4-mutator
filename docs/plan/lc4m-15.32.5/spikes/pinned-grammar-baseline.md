# Pinned LikeC4 1.60.0 behavior

Compared the pinned Langium parser and computed model with the current SDK on
otherwise valid fixtures. All nine assertions passed on this baseline.

| Case | Result |
| --- | --- |
| `service backend { summary '' }` and `vm prod { backend = instanceOf backend }` | Both declarations parse and link. The logical kind's nonempty default summary applies to an element with no assignment. The exact empty assignment overrides it with `{ txt: '' }` in the computed model. |
| Add a logical element with a declared kind and `summary: ''` via the SDK | The existing SDK produces the inherited default, reproducing the coverage gap. |
| `include -[http-request]-> backend` and `include .http-request backend` | Both fail to parse. A predicate with both endpoints and an incoming predicate with `where kind is http-request` parse. |
| `global style applications` in a deployment view | Fails to parse even with the global style declared. Including an explicit deployment instance in the same context parses. |
| Leading U+FEFF in a DSL source string | The native parser diagnoses a lexer error at offset zero. Treat any file encoding signature at the application boundary and compare the remaining DSL text with LikeC4. |
| `summary: '';` and `link: https://example.com 'Help';` | Optional separators parse. The link is computed with its URL and title. |

Two follow-up probes checked deployment inheritance and link token boundaries.

- A node with `summary ''` and named and unnamed instances with the same property each retain an empty string in native model data. LikeC4's deployment getters expose their summary as absent. The source-facing SDK reads the authored value as an empty string. With the property omitted, the node getter reports the kind's default and the instance getters report their targets' respective summaries. A neighboring description keeps its own value.
- A labeled link ending with a semicolon keeps its URL and label. An unlabeled `link: https://example.com ;` has URL `https://example.com`. With no separating space, `link: https://example.com;` has URL `https://example.com;`. Both are valid. A retained statement terminator on an unlabeled link therefore needs to remain separate from the URL.

The [pinned grammar suite](../../../../tests/parser/pinned-grammar-boundaries.test.ts) records the finished release checks. G01 pairs the two incoming predicate rejections with a two-ended predicate and an incoming predicate with a kind condition. G02 keeps the global style declared, includes an explicit deployment instance, and uses the style in a logical view in the same source. The rejected input adds the style rule to the deployment view. The accepted input builds both views through the native model.
