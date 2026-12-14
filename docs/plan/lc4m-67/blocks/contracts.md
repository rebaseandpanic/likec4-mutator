<!-- выдержка -->
| Surface | Change |
|---|---|
| `addImport(options)` | optional `into: SourceAddress` (kind `import`); `form` with `into` refused |
| `updateImport(selector, patch)` | new; selector as `removeImport`; patch `{ project?: string, name?: string }`; returns `{ changedFiles }` |
| `apply` | `addImport.into`; op `updateImport` with `address` or `project`/`name`/`file`, and `patch` |
| CLI | `add-import --into <json>`; `update-import` with `--address <json>` or `--provider`/`--name`/`--file`, and `--patch <json>` |
| Errors | `InvalidWriteError` with fields `into` (and its nested keys), `project`, `name`, `file`, `form`, `address` (and its nested keys), `patch`, `patch.project`, `patch.name`; reference refusals are on `into` for the append, `patch.name` when the name changes and `patch.project` otherwise, and carry related locations as `removeImport` does |
