**Non-editable file and check order (one definition; lead's decision on the owner's round limit, INV-7 after spec repair 2; plan.md «Key design decisions»).** Every new write runs its checks in this order:
1. input form — the T001 input shape checks (`blocks/input-shapes.md`), as the released `apply` preflight checks the whole file before it reads any source. A malformed input is rejected on its own field even in a non-editable file.
2. container selection;
3. the editable check of the container's file;
4. only then any other address, `text` guard, and value or meaning check.

Per operation family:
- view writes: after `selectWrittenView(id)`, `requireEditable(view file, field)` with `rule` for an add and `address` for an update or remove; then `ruleAt`, the item / target / `before` addresses and their guards;
- global writes: after `globalDefinitionAt(type, name)` (type and duplicate-name checks), `requireEditable(definition file, field)` with `name` for an add and `address` for an update or remove; then the rule / style / target addresses;
- `views`-block writes: the shape of `block` (`file` a string, `index` an integer ≥ 0) is part of step 1, so `block.index: -1` is rejected on `block.index` even in a read-only file; then the released `viewsBlockAt(views, editableFiles, block)`, which rejects a non-editable file on `block.file` before the range of `block.index` (a well-formed index out of range in a read-only file → `block.file`) and before the style, target and value checks.

The released operations keep their released fields and order. In a read-only file, a well-formed input with a stale `text` guard or a bad value is therefore rejected on the container field, never on the guard. A malformed input is rejected on its shape field. The SDK, CLI and batch report the same path.
