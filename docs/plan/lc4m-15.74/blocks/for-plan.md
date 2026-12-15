<!-- выдержка -->
- Empty `newName`: the shared required-string check (`src/mutations-file.ts` `requireString`) treats `""` as missing, so in `apply` it is a shape refusal before the first operation runs; the plan keeps this released behaviour and tests it (critic r3 [FOR-PLAN]).
