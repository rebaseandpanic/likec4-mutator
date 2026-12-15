# Spike: include.fileThreshold in LikeC4 1.60.0

Sources read: `@likec4/language-server` 1.60.0 `dist/workspace/WorkspaceManager.mjs` (`performStartup`, `scanProjectIncludePaths`), `dist/workspace/ProjectsManager.mjs` (`registerProject`, `updateIncludesExcludes`, `getAllIncludePaths`, `ensureProjectsOrder`), `dist/filesystem/LikeC4FileSystem.mjs` (`readDirectory`), `dist/filesystem/utils.mjs`; `@likec4/config` 1.60.0 include schema and `normalizeInclude`.

Observed with the published CLI: LikeC4 CLI 1.60.0, `likec4 validate --no-layout <fixture>`, fixtures built by `native-threshold-fixture.sh` (ws1) and `native-threshold-order-fixture.sh` (ws2).

## Facts

1. Stage. `performStartup` registers every config file, then, when at least one project registered, calls `scanProjectIncludePaths` once. Nothing else calls it.
2. Unit. One check per entry of `getAllIncludePaths()`: each project in `ProjectsManager` order, each include path in declared order. A repeated path in one project (`../shared`, `../shared/`) and the same path in another project each give their own warning. ws1 gives five warnings in this order: alpha `../shared` (4/2), beta `../shared` (4/3), gamma `../shared` (3/1), gamma `../shared/` (3/1), gamma `../edge` (2/1).
3. Order of projects. Folders compared with `compareNaturalHierarchically('/', true)`: ws2 prints `inner` (`a/b`), then `outer` (`a`), then `zed` (`z`). Observed counts for ws2 without the `lib/linked` symlink: inner `lib` 2/1, outer `lib` 2/1, outer `a` 3/1, zed `lib` 2/1 (with the symlink each `lib` count is 3).
4. Count. `readDirectory(includePath, { recursive: true, maxDepth })`: files with a LikeC4 extension, fdir `withMaxDepth(include.maxDepth)`, symlinks followed, directories `node_modules`, `.git`, `.svn`, `.yarn`, `.pnpm` skipped, editor-level workspace excludes removed (none in the CLI). Project `exclude` is not applied: beta (`exclude: ["**/skip/**"]`) counts `shared/skip/three.c4`. Membership in another project's folder is not applied: outer's include `.` counts `a/b/m.c4`, a file of `inner`.
5. Depth. ws1 `maxDepth: 3` counts `shared/a/b/c/deep.c4` (three directory levels below the include root); `maxDepth: 1` counts `shared/a/two.c4` and `shared/skip/three.c4` but not the depth-3 file.
6. Condition. `files.length > includeConfig.fileThreshold`. Observed: beta counts 4 with threshold 3 and warns; ws3 (`native-threshold-equal-fixture.sh`) project `equal` counts 2 with threshold 2 and prints nothing.
7. Threshold. `include.fileThreshold` integer 1..10000, default 30 (observed: ws3 project `fallback` without `fileThreshold` warns at 31 files with `(threshold: 30)`) (`normalizeInclude`; on an invalid include object the normalizer falls back to `{ paths: [], maxDepth: 3, fileThreshold: 30 }`, but the config validator rejects such a config first).
8. Missing path. `../missing` gives no warning and no error line.
9. Presentation. A logger WARN on stderr, absolute include path:
   `Loaded <N> files from include path <absolute path> (project: <id>) (threshold: <T>).` followed by the line `Large include directories may slow workspace initialization. Consider adjusting "include.fileThreshold" or "include.maxDepth" in your project configuration.`
   INFO lines go to stdout. `validate` still prints `Valid` and exits 0.
10. Other startup warnings (include path overlapping another project's folder or include path) are separate messages from `ProjectsManager`; out of scope here.

## Mutator comparison (code reading, base bc2f1e5)

- Directory discovery walks each existing include root of each configured project with the project's normalized `maxDepth`; the walk skips the same five directories and counts LikeC4 extensions only. The include walk is independent of the root walk, as natively.
- Registration order of configured projects uses the same comparator on config file paths, not on folders. It differs when one project folder is a prefix of another and a sibling segment sorts after the config file name: `a/likec4.config.json` precedes `a/z/likec4.config.json`, while LikeC4 lists folder `a/z` before `a` when it scans include paths. Registration order assigns ids (`store`, `store-1`) and stays; the warning order follows folders.
- An include root inside a skipped directory (`node_modules`, `.git`, `.svn`, `.yarn`, `.pnpm`), by its written path or physically through a link, is not walked by the mutator (count 0). LikeC4 filters those names only for child directories and walks such a start directory.
- The two walks match on depth and on skipping ordinary child directories by name. A child link whose physical target lies inside a skipped directory is not walked by the mutator; LikeC4 walks it under the link name. The mutator count is then the remaining files.
- Include roots outside the workspace, symlink cycles and two paths to one physical file are refused by the mutator before any count (ws2 `lib/linked` would be refused as an alias), so those native counts have no mutator counterpart.
- Supplied inputs (`fromFiles`) have no include walk: the native stage does not exist there.
