# LikeC4 1.60.0 grammar and model behavior

## Validator probe

Ten focused inputs were checked with the installed 1.60.0 language server, with layout disabled. The fixtures used a minimal specification and the declaration or view containing the construct in question. All expectations below passed.

| Input | Expected and observed |
| --- | --- |
| Model element body with `icon none` | Accepted |
| Model element body with `notation 'Service'` | Rejected |
| Element kind with triple-quoted multiline `notation` | Accepted |
| View `style` rule with triple-quoted multiline `notation` | Accepted |
| Group with a quoted title | Accepted |
| Group with a triple-quoted title | Rejected |
| Metadata entry with bare `false` | Accepted |
| Metadata array with bare `false` | Rejected |
| Element kind with `style { sizing fixed }` | Accepted |
| A named hex color referenced by a tag and an element kind style | Accepted |

## Installed grammar and parser

The generated language-server grammar identifies element string properties and `IconProperty` in the element body. `NotationProperty` occurs in rule styles, `with { }` and supported step bodies. Element and deployment-node kinds use `SpecificationElementStringProperty`, while relationship kinds use `SpecificationRelationshipStringProperty`. Both rules allow Markdown notation. Only the former has `summary`. The group title and positional step title use the plain `String` rule.

`StyleProperty` includes `SizingProperty` with tokens `auto` and `fixed`. `RelationshipStyleProperty` does not. The element-style grammar applies to element and deployment kind style blocks, body styles, element predicate overrides and view/global style rules. The relationship-kind body uses its own relationship style rules directly and has a separate `MultipleProperty`.

`SpecificationTag` accepts `ColorRef` or `ColorLiteral`. `SpecificationColor` uses a `CustomColorId` name and requires `ColorLiteral`. The validator checks the converted hex value, including its length, and the ranges of RGB channels and alpha. Numeric hex nodes can lose leading zeros during conversion, so the source spelling and validity are separate observations. Style `color` and `iconColor` use references. The specification model renders an AST RGB literal canonically, including conversion of percentage alpha to a number. The model parser filters out invalid nodes and keeps the first usable local tag or color, with later contributing documents replacing earlier entries. Duplicate-tag diagnostics and invalid color literals can therefore change the result relative to source-order recovery. Inherited object keys can prevent both kinds of declarations from appearing in the computed maps.

`MetadataAttribute` has a `boolValue` branch. `MetadataArray` has one or more `MarkdownOrString` values. A source Boolean is distinguishable through the AST. The language server's model parser coerces it to its string spelling, then groups values by key. An oracle that compares only computed metadata would miss accidental conversion of the source Boolean to a quoted string.

`MarkdownString` uses either triple-single or triple-double quotes. The language server's Markdown value converter applies ordinary string escapes after removing the extra quotes. Effective text goes through dedent/trim, with further single-line or title handling on specific fields. A validator check confirms that a placement is grammatical. For a value-preserving mutation, compare the parsed form and effective content as well.

Public references for the pinned version are the [specification syntax](https://github.com/likec4/likec4/blob/v1.60.0/skills/likec4-dsl/references/specification.md), [styling guide](https://github.com/likec4/likec4/blob/v1.60.0/apps/docs/src/content/docs/dsl/styling.mdx) and [model text guide](https://github.com/likec4/likec4/blob/v1.60.0/apps/docs/src/content/docs/dsl/model.mdx).
