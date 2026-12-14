<!-- выдержка -->
- **INV-7 · Released contract.** Released operations keep their inputs, outputs and errors except these additions: a chain object is accepted where authored statements are accepted (`addViewFlow`, `addViewFlowPart`); `addView` accepts `steps`. Before this change a chain object was rejected there; nothing that was accepted changes meaning. (US-2, US-7)
