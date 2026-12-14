<!-- выдержка -->
The change stays in the import write path: the declaration edit computation, the import operations of the project-bound mutator, the operation descriptors of `apply` and the CLI, and the guides. The reference reads are reused. The project-aware write verification keeps its policy for every other write; the replacement applies INV-3b in its place for the references it may retarget.

### Data flow

A call validates its inputs, selects the declaration or occurrence from the current reads, computes the text edits of one file, stages them, verifies the affected interpretation, and only then publishes the file. A refusal discards the staged text.
