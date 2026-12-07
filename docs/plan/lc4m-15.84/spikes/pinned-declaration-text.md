# Pinned declaration and positional text grammar

Static review of the generated grammar in `@likec4/language-server` 1.60.0 and the mutator at `2f80bd1dc426b315e5b85615319601cb0b390b41`.

| Receiver | Authored header and text |
| --- | --- |
| Element | Both `kind name` and `name = kind` precede the ordered text. The grammar accepts up to four strings. The first three are title, summary and technology. The fourth has no semantic slot. |
| Deployment node | Both header spellings precede a title and an optional summary. |
| Deployment instance | A named or unnamed `instanceOf` header precedes a title and an optional summary. |
| Declaration body | A named `title`, `summary`, `description` or `technology` property uses `MarkdownOrString`. The rule allows optional `:` and `;`. |

The project readers give positional title and logical technology precedence whenever a value is written. A nonempty positional summary takes precedence over a named summary. Otherwise the last named summary counts. An empty named summary can suppress inheritance. Deployment instance reads expose summary and description separately. Kind and instance defaults apply after resolving directly authored values.

The parser grammar, existing source edit tests and query code support reusing the source-range editing approach. Slot removal needs explicit handling of trailing values because compacting the header alone changes their meaning. The published fixture suite contains both declaration spellings, mixed positional and named fields, and empty summary controls.

[Coverage matrix](../../../likec4-coverage.md#model) · [Logical query](../../../../src/query/query.ts) · [Deployment query](../../../../src/query/deployment-query.ts) · [Repeated property tests](../../../../tests/mutator/repeated-string-properties.test.ts)
