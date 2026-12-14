<!-- выдержка -->
| # | Decision | Source |
|---|---|---|
| D1 | The append target is chosen by an occurrence address, not by form or by a changed default | Q1 |
| D2 | A one-item bare declaration is a bare list and can be extended | Q2 |
| D3 | Replacement is a separate operation with `removeImport`'s selector and a `{ project?, name? }` patch | Q3 |
| D4 | References keep their spelling; targets may change only through the replaced occurrence, with the same relative path of the full target identity | Q4 |
| D5 | The replacement's binding checks cover every reference of the affected interpretation, wherever it is written, and refuse capture of references the occurrence did not bind | Q5 |
| D6 | A provider change of one item of a longer list writes a new declaration directly after the original, in the same form | Q6 |
| D7 | The selected import-item reference is the subject of the write and follows the membership checks; the reference policies cover every other reference | Q4, Q5 |
| D8 | The append with `into` allows activation of unresolved references, as the released `addImport`, and refuses a change of the target or of the import occurrence of a reference that resolved before; `addImport` without `into` keeps its released checks | Q1, Q5 |
| D9 | A provider change keeps the set of written relationships every unchanged `extend` relationship block applies to; a loss or gain is refused | Q5 |
