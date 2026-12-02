/**
 * `moveViewStep`, `removeViewStep` and `addViewParallel` (US-11, D31, D37,
 * D40; rows 82–88 and 96 of the lc4m-15.29 test matrix): the D37 move
 * examples, moves in and out of `par` blocks, removals, the D40 block rules
 * with the `try` / `alt` contribution classes, and the rejections.
 *
 * Expected texts are written by hand from the spec's examples and the
 * input; expected sequences are LikeC4 1.60.0's computed sequence before the
 * write, transformed as the spec says (SEQ); every accepted write passes the
 * conventions of `view-writes.ts`.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError } from '../../src/mutator/write-checks.js';
import { computedViews, expectValidLikeC4, linkedViewReferences, observeDynamicFlow, parsedViews, validateLikeC4 } from '../helpers/likec4-model.js';
import { editedLines, expectFlowTree, expectStepSequence, expectValidViewWrite, type LinkOptions, type SequenceGroup, type SequenceStep } from '../helpers/view-writes.js';

// Each accepted write is checked against several LikeC4 builds.
const SLOW = { timeout: 120_000 };

/** The write is rejected on `field` and changes nothing (BI); the error. */
function expectRejected(m: LikeC4Mutator, write: () => unknown, field: string): InvalidWriteError {
  const files = m.serialize();
  const views = m.listViews();
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, 'the write is rejected').toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(m.serialize()).toEqual(files);
  expect(m.listViews()).toEqual(views);
  return error as InvalidWriteError;
}

const MODEL = `specification {
  element system
}
model {
  a = system
  b = system
  c = system
  d = system
}
`;

/** One file with the dynamic view `v` holding `body` (lines at 4 spaces) and another view. */
const files = (body: string, crlf = false): Record<string, string> => {
  const text = `${MODEL}views {\n  dynamic view v {\n${body}  }\n  dynamic view other {\n    a -> d\n  }\n}\n`;
  return { 'm.c4': crlf ? text.replace(/\n/g, '\r\n') : text };
};

const s = (source: string, target: string, title: string | null = null): SequenceStep => ({ source, target, title, backward: false });
const one = (step: SequenceStep): SequenceGroup => ({ parallel: false, steps: [step] });
const par = (...steps: SequenceStep[]): SequenceGroup => ({ parallel: true, steps });

/** The accepted write: expected text, Wv and SEQ against literal groups. */
async function expectAccepted(
  m: LikeC4Mutator,
  before: Record<string, string>,
  expected: Record<string, string>,
  groups: SequenceGroup[] | ((g: SequenceGroup[]) => SequenceGroup[]),
  removal = false,
): Promise<Record<string, string>> {
  const after = m.serialize();
  expect(after).toEqual(expected);
  // A removal takes its references with it; a move keeps them, matched by ordinal.
  const link: LinkOptions = removal ? editedLines(before, after, 'm.c4') : {};
  await expectValidViewWrite(m, before, link);
  await expectStepSequence(before, after, 'v', typeof groups === 'function' ? groups : () => groups);
  return after;
}

/** `groups` without the steps from `source` to `target`; groups left empty go too. */
const without = (source: string, target: string) => (groups: SequenceGroup[]): SequenceGroup[] =>
  groups
    .map((g) => ({ ...g, steps: g.steps.filter((x) => !(x.source === source && x.target === target)) }))
    .filter((g) => g.steps.length > 0);

const A = "    a -> b 'A'\n";
const B = "    b -> c 'B'\n";
const C = "    c -> d 'C'\n";

const nestedFiles = (body: string) => ({
  'm.c4': files(body)['m.c4']!
    .replace('  element system\n', '  element system\n  relationship reply\n')
    .replace('  a = system\n', '  a = system { leaf = system }\n')
    .replace('  dynamic view other', '  view index { include * }\n  dynamic view other'),
});
const placement = (source: string, token: string) => {
  const offset = source.indexOf(token);
  return { file: 'm.c4', severity: 1, offset, end: offset + token.split(' ')[0]!.length };
};

describe('nested flow transfer and cleanup', SLOW, () => {
  it('removes an entire nested chain and reports each emptied wrapper in original paths', async () => {
    const chain = "        a -> b -> c 'End'\n";
    const body = "    // outside\n\n    opt 'Outer' {\n      // inside outer\n      parallel 'Fan' {\n        // inside parallel\n" +
      chain + '      }\n    }\n\n    // trailing\n';
    const m = LikeC4Mutator.fromFiles(files(body));
    expectRejected(m, () => m.removeViewStep('v', { path: [0, 0, 0], segment: 1 }), 'segment');
    const result = m.removeViewStep('v', { path: [0, 0, 0], text: chain.trim() });
    expect(result.changedFiles).toEqual(['m.c4']);
    expect(result.removedParallelBlocks).toEqual([[0, 0]]);
    expect(result.implicitFlowRemovals).toEqual([
      { kind: 'parallel', view: 'v', path: [0, 0] }, { kind: 'opt', view: 'v', path: [0] },
    ]);
    const expected = files('    // outside\n\n\n    // trailing\n');
    expect(m.serialize()).toEqual(expected);
    expect(m.getView('v')!.steps).toEqual([]);
    const observed = await observeDynamicFlow(expected, 'v');
    expect(observed.parsed).toEqual([]);
    expect(observed.computed).toEqual([]);
    expect(observed.diagnostics).toEqual([]);
  });

  it('transfers a chain to finally and carries the whole try to a branch without changing bindings', async () => {
    const body = [
      '    alt {', "      when 'Cut' {", '        // carried chain', "        leaf -> b -> leaf 'Reply' // chain tail", '      }',
      "      else 'Keep' {", "        c -> leaf 'Sibling'", '      }', '    }',
      "    try 'Work' {", "      leaf -> c 'Work step'", '    }',
      '    // between parts', "    finally 'Cleanup' {", "      leaf -> d 'Cleanup step'", '    } // try tail',
      "    d -> leaf 'Root sibling'", '',
    ].join('\n');
    const main = nestedFiles(body);
    const movedReference = "leaf -> b -> leaf 'Reply'";
    const offset = Buffer.byteLength(main['m.c4'].slice(0, main['m.c4'].indexOf(movedReference)));
    const observerPrefix = 'views {\n  dynamic view observer {\n    ';
    const observerText = observerPrefix.padEnd(offset) + 'a.leaf -> d\n  }\n}\n';
    expect(Buffer.byteLength(observerText.slice(0, observerText.indexOf('a.leaf')))).toBe(offset);
    const observerFile = { 'observer.c4': observerText };
    const input = { ...main, ...observerFile };
    const m = LikeC4Mutator.fromFiles(input);
    const result = m.moveViewStep('v', { path: [0, 0, 0], text: "leaf -> b -> leaf 'Reply'" }, [1, 1, 1]);
    expect(result.implicitFlowRemovals).toEqual([{ kind: 'when', view: 'v', path: [0, 0] }]);
    const intermediate = { ...nestedFiles([
      '    alt {', "      else 'Keep' {", "        c -> leaf 'Sibling'", '      }', '    }',
      "    try 'Work' {", "      leaf -> c 'Work step'", '    }',
      '    // between parts', "    finally 'Cleanup' {", "      leaf -> d 'Cleanup step'",
      '      // carried chain', "      leaf -> b -> leaf 'Reply' // chain tail", '    } // try tail',
      "    d -> leaf 'Root sibling'", '',
    ].join('\n')), ...observerFile };
    expect(m.serialize()).toEqual(intermediate);
    expect(m.getView('v')!.steps![1]).toMatchObject({ path: [1], flow: { parts: [
      { keyword: 'try', path: [1, 0] }, { keyword: 'finally', path: [1, 1], statements: [
        { path: [1, 1, 0], text: "leaf -> d 'Cleanup step'" },
        { path: [1, 1, 1], text: "leaf -> b -> leaf 'Reply'" },
      ] },
    ] } });

    expect(m.moveViewStep('v', { path: [1] }, [0, 0, 0]).changedFiles).toEqual(['m.c4']);
    const expected = { ...nestedFiles([
      '    alt {', "      else 'Keep' {",
      "        try 'Work' {", "          leaf -> c 'Work step'", '        }',
      '        // between parts', "        finally 'Cleanup' {", "          leaf -> d 'Cleanup step'",
      '          // carried chain', "          leaf -> b -> leaf 'Reply' // chain tail", '        } // try tail',
      "        c -> leaf 'Sibling'", '      }', '    }', "    d -> leaf 'Root sibling'", '',
    ].join('\n')), ...observerFile };
    expect(m.serialize()).toEqual(expected);
    expect(m.getView('v')!.steps![0]).toMatchObject({ flow: { parts: [{ path: [0, 0], statements: [
      { path: [0, 0, 0], keyword: 'try', flow: { parts: [{ keyword: 'try' }, { keyword: 'finally', statements: [
        { path: [0, 0, 0, 1, 0] }, { path: [0, 0, 0, 1, 1], text: "leaf -> b -> leaf 'Reply'" },
      ] }] } },
      { path: [0, 0, 1], text: "c -> leaf 'Sibling'" },
    ] }] } });
    const observed = await observeDynamicFlow(expected, 'v');
    expect(observed.diagnostics).toEqual([]);
    expect(observed.edgeEndpoints).toEqual([
      ['a.leaf', 'c'], ['a.leaf', 'd'], ['a.leaf', 'b'], ['b', 'a.leaf'], ['c', 'a.leaf'], ['d', 'a.leaf'],
    ]);
    for (const snapshot of [input, intermediate, expected]) {
      const allReferences = await linkedViewReferences(snapshot);
      const references = allReferences.filter(({ view, role }) => view === 'v' && role === 'step');
      expect(references.filter(({ text }) => text === 'leaf').map(({ target }) => target)).toEqual(Array(6).fill({ model: 'a.leaf' }));
      expect(allReferences.filter(({ file, view }) => file === 'observer.c4' && view === 'observer')
        .map(({ text, target }) => [text, target])).toEqual([
        ['a.leaf', { model: 'a.leaf' }], ['d', { model: 'd' }],
      ]);
    }

    const adjacentBlock = '    opt { a -> b }';
    const adjacentInput = files(adjacentBlock + "c -> d 'Neighbor'\n");
    const adjacentBefore = await observeDynamicFlow(adjacentInput, 'v');
    expect(adjacentBefore.diagnostics).toEqual([]);
    expect(adjacentBefore.edgeEndpoints).toEqual([['a', 'b'], ['c', 'd']]);
    const adjacent = LikeC4Mutator.fromFiles(adjacentInput);
    const [block, afterBlock] = adjacent.getView('v')!.steps!;
    const neighborOffset = adjacentInput['m.c4']!.indexOf("c -> d 'Neighbor'");
    expect(block!.sourceRange.end).toBe(neighborOffset);
    expect(afterBlock!.sourceRange.offset).toBe(neighborOffset);
    expect(adjacent.moveViewStep('v', { path: [0] }, [2]).changedFiles).toEqual(['m.c4']);
    const adjacentExpected = files("c -> d 'Neighbor'\n" + adjacentBlock + '\n');
    expect(adjacent.serialize()).toEqual(adjacentExpected);
    expect(adjacent.getView('v')!.steps).toMatchObject([
      { type: 'step', path: [0], text: "c -> d 'Neighbor'" },
      { type: 'opaque', path: [1], flow: { statements: [{ path: [1, 0], text: 'a -> b' }] } },
    ]);
    for (const [snapshot, endpoints] of [
      [adjacentInput, ['a', 'b', 'c', 'd']], [adjacentExpected, ['c', 'd', 'a', 'b']],
    ] as const) {
      const refs = (await linkedViewReferences(snapshot)).filter(({ view, role }) => view === 'v' && role === 'step');
      expect(refs.map(({ text, target }) => [text, target])).toEqual(endpoints.map((fqn) => [fqn, { model: fqn }]));
    }
  });

  it('keeps a nested no-op and rejects wrong path kinds and a stale guard without changing the reads', async () => {
    const input = files("    alt { when { a -> b 'Leaf' } }\n    try { b -> c } finally { c -> d }\n");
    const m = LikeC4Mutator.fromFiles(input);
    const before = m.getView('v');
    const from = { path: [0, 0, 0], text: "a -> b 'Leaf'" };
    for (const to of [[0, 0, 0], [0, 0, 1]]) {
      expect(m.moveViewStep('v', from, to).changedFiles).toEqual([]);
    }
    expectRejected(m, () => m.moveViewStep('v', { path: [0] }, [0, 0, 0]), 'to');
    expectRejected(m, () => m.moveViewStep('v', { path: [0, 0] }, [2]), 'from');
    expectRejected(m, () => m.moveViewStep('v', from, [0, 1]), 'to');
    expectRejected(m, () => m.moveViewStep('v', from, [1, 1]), 'to');
    expectRejected(m, () => m.moveViewStep('v', { ...from, text: 'a -> b' }, [2]), 'text');
    expectRejected(m, () => m.addViewParallel('v', { statements: [[0], [0, 0, 0]] }), 'statements[1]');
    expect(m.getView('v')).toEqual(before);
    expect(m.serialize()).toEqual(input);

    const source = '    opt {\n      opt { a -> b }\n      loop {\n        b -> c\n      }\n    }\n';
    const siblingMove = LikeC4Mutator.fromFiles(files(source + C));
    expectRejected(siblingMove, () => siblingMove.moveViewStep('v', { path: [0, 0] }, [0, 0, 0]), 'to');
    expect(siblingMove.moveViewStep('v', { path: [0, 0] }, [0, 1, 0]).changedFiles).toEqual(['m.c4']);
    const siblingExpected = files('    opt {\n      loop {\n        opt { a -> b }\n        b -> c\n      }\n    }\n' + C);
    expect(siblingMove.serialize()).toEqual(siblingExpected);
    expect((await observeDynamicFlow(siblingExpected, 'v')).edgeEndpoints).toEqual([['a', 'b'], ['b', 'c'], ['c', 'd']]);

    const lone = LikeC4Mutator.fromFiles(files('    opt {\n      a -> b\n      opt { }\n    }\n'));
    expect(lone.moveViewStep('v', { path: [0, 0] }, [0, 2])).toEqual({ changedFiles: ['m.c4'], removedParallelBlocks: [] });
    const loneExpected = files('    opt {\n      opt { }\n      a -> b\n    }\n');
    expect(lone.serialize()).toEqual(loneExpected);
    expect(lone.getView('v')!.steps![0]).toMatchObject({ flow: { inModel: true, statements: [
      { path: [0, 0], inModel: false }, { path: [0, 1], type: 'step', step: { inModel: true } },
    ] } });
    expect((await observeDynamicFlow(loneExpected, 'v')).edgeEndpoints).toEqual([['a', 'b']]);

    const hidden = files(A + '    try { } catch { missing -> d }\n' + C);
    const activatesInvalid = LikeC4Mutator.fromFiles(hidden);
    expectRejected(activatesInvalid, () => activatesInvalid.moveViewStep('v', { path: [0] }, [1, 0, 0]), 'to');
    expect(activatesInvalid.serialize()).toEqual(hidden);
  });

  it('names malformed move and remove indices and keeps the fields for unresolved addresses', () => {
    const input = files('    opt { a -> b }\n' + C);
    const m = LikeC4Mutator.fromFiles(input);
    expectRejected(m, () => m.moveViewStep('v', { path: [0, 0.5] }, [2]), 'from.path[1]');
    expectRejected(m, () => m.moveViewStep('v', null as unknown as Parameters<LikeC4Mutator['moveViewStep']>[1], [2]), 'from');
    expectRejected(m, () => m.moveViewStep('v', { path: [1] }, [0, -1]), 'to[1]');
    expectRejected(m, () => m.removeViewStep('v', { path: [0, 0.5] }), 'address.path[1]');
    expectRejected(m, () => m.moveViewStep('v', { path: [0, 9] }, [2]), 'from');
    expectRejected(m, () => m.moveViewStep('v', { path: [1] }, [0, 9]), 'to');
    expectRejected(m, () => m.removeViewStep('v', { path: [0, 9] }), 'address');
    expect(m.serialize()).toEqual(input);
  });

  it('reorders a diagnosed inner parallel under its own parent, then repairs its placement', async () => {
    const inner = "      parallel 'Inner' { a -> b }\n";
    const sibling = '      b -> c\n';
    const outer = '    par {\n';
    const other = '    par { c -> d }\n';
    const root = "    parallel 'Legal' { d -> a }\n";
    const input = nestedFiles(outer + inner + sibling + '    }\n' + other + root);
    const m = LikeC4Mutator.fromFiles(input);
    expectRejected(m, () => m.moveViewStep('v', { path: [2] }, [0, 0]), 'to');
    expectRejected(m, () => m.moveViewStep('v', { path: [0, 0] }, [1, 0]), 'to');
    const first = await observeDynamicFlow(input, 'v');
    expect(first.diagnostics).toMatchObject([placement(input['m.c4'], "parallel 'Inner'")]);
    m.moveViewStep('v', { path: [0, 0] }, [0, 2]);
    const reordered = nestedFiles(outer + sibling + inner + '    }\n' + other + root);
    expect(m.serialize()).toEqual(reordered);
    expect((await observeDynamicFlow(reordered, 'v')).diagnostics).toMatchObject([placement(reordered['m.c4'], "parallel 'Inner'")]);
    m.moveViewStep('v', { path: [0, 1] }, [1]);
    const repaired = nestedFiles(outer + sibling + '    }\n' + "    parallel 'Inner' { a -> b }\n" + other + root);
    expect(m.serialize()).toEqual(repaired);
    expect(m.getView('v')!.steps![1]).toMatchObject({ path: [1], type: 'parallel', title: 'Inner' });
    const observed = await observeDynamicFlow(repaired, 'v');
    expect(observed.diagnostics).toEqual([]);
    expect(observed.edgeEndpoints).toEqual([['b', 'c'], ['a', 'b'], ['c', 'd'], ['d', 'a']]);

    const legal = LikeC4Mutator.fromFiles(files(root + '    opt {\n      b -> c\n    }\n' + C));
    expect(legal.moveViewStep('v', { path: [0] }, [1, 0]).changedFiles).toEqual(['m.c4']);
    const legalExpected = files("    opt {\n      parallel 'Legal' { d -> a }\n      b -> c\n    }\n" + C);
    expect(legal.serialize()).toEqual(legalExpected);
    const computedLegal = await observeDynamicFlow(legalExpected, 'v');
    expect(computedLegal.diagnostics).toEqual([]);
    expect(computedLegal.edgeEndpoints).toEqual([['d', 'a'], ['b', 'c'], ['c', 'd']]);

    const whole = LikeC4Mutator.fromFiles(input);
    expect(whole.moveViewStep('v', { path: [0] }, [3]).changedFiles).toEqual(['m.c4']);
    const wholeExpected = nestedFiles(other + root + outer + inner + sibling + '    }\n');
    expect(whole.serialize()).toEqual(wholeExpected);
    expect(whole.getView('v')!.steps![2]).toMatchObject({ path: [2], statements: [{ path: [2, 0], title: 'Inner' }, { path: [2, 1] }] });
    const wholeRead = await observeDynamicFlow(wholeExpected, 'v');
    expect(wholeRead.diagnostics).toMatchObject([placement(wholeExpected['m.c4'], "parallel 'Inner'")]);
    expect(wholeRead.edgeEndpoints).toEqual([['c', 'd'], ['d', 'a'], ['a', 'b'], ['b', 'c']]);

    const badStep = '      a -> leaf\n';
    const diagnosedBefore = nestedFiles('    opt {\n' + badStep + sibling + '    }\n');
    const diagnostics = (await observeDynamicFlow(diagnosedBefore, 'v')).diagnostics;
    expect(diagnostics).toHaveLength(1);
    const diagnosed = LikeC4Mutator.fromFiles(diagnosedBefore);
    expect(diagnosed.moveViewStep('v', { path: [0, 0] }, [0, 2]).changedFiles).toEqual(['m.c4']);
    const diagnosedExpected = nestedFiles('    opt {\n' + sibling + badStep + '    }\n');
    expect(diagnosed.serialize()).toEqual(diagnosedExpected);
    const reorderedDiagnosis = await observeDynamicFlow(diagnosedExpected, 'v');
    expect(reorderedDiagnosis.diagnostics.map(({ offset, end, ...issue }) => ({ ...issue, offset: offset - sibling.length, end: end - sibling.length }))).toEqual(diagnostics);
    expect(reorderedDiagnosis.edgeEndpoints).toEqual([['b', 'c'], ['a', 'a.leaf']]);
  });
});

describe('recovery and preservation in flow transfers', SLOW, () => {
  const alternate = [
    '    alt {', "      when 'Existing' { c -> d }", "      when 'Repeated' { d -> a }", '    }', '',
  ].join('\n');
  const destination = [1, 0];

  it.each([
    { placement: 'view root', from: [0], start: '', rest: '', path: [0, 0], prefix: [],
      loose: "    // branch lead\n    when 'Recover' {\n      a -> b\n    } // branch tail\n" },
    { placement: 'inside a parallel block', from: [0, 0], start: '    par {\n', rest: "      b -> c 'Neighbor'\n    }\n",
      path: [1, 0], prefix: [['b', 'c']],
      loose: "      // branch lead\n      when 'Recover' {\n        a -> b\n      } // branch tail\n" },
  ])('recovers a contributing branch from $placement at a pre-edit branch boundary', async (test) => {
    const input = files(test.start + test.loose + test.rest + alternate);
    const before = await observeDynamicFlow(input, 'v');
    expect(before.diagnostics).toMatchObject([placement(input['m.c4']!, "when 'Recover'")]);
    const m = LikeC4Mutator.fromFiles(input);
    const plainStep = test.path[0] === 0 ? A : '    par {\n  ' + A + test.rest;
    const control = LikeC4Mutator.fromFiles(files(plainStep + alternate));
    expectRejected(control, () => control.moveViewStep('v', { path: test.from }, destination), 'to');
    m.moveViewStep('v', { path: test.from }, destination);
    const expected = files(test.start + test.rest + alternate.replace('    alt {\n', [
      '    alt {', '      // branch lead', "      when 'Recover' {", '        a -> b', '      } // branch tail', '',
    ].join('\n')));
    expect(m.serialize()).toEqual(expected);
    expect(m.getView('v')!.steps![test.path[0]!]).toMatchObject({ flow: { parts: [
      { path: test.path, keyword: 'when', title: 'Recover', inModel: true, statements: [{ path: [...test.path, 0], text: 'a -> b' }] },
      { path: [test.path[0], 1], keyword: 'when', title: 'Existing' },
      { path: [test.path[0], 2], keyword: 'when', title: 'Repeated' },
    ] } });
    if (test.path[0] === 1) expect(m.getView('v')!.steps![0]).toMatchObject({ statements: [{ path: [0, 0], text: "b -> c 'Neighbor'" }] });
    const observed = await observeDynamicFlow(expected, 'v');
    expect(observed.diagnostics).toEqual([]);
    expect(observed.edgeEndpoints).toEqual([...test.prefix, ['a', 'b'], ['c', 'd'], ['d', 'a']]);

    if (test.placement === 'view root') {
      const appended = LikeC4Mutator.fromFiles(input);
      expect(appended.moveViewStep('v', { path: [0] }, [1, 2]).changedFiles).toEqual(['m.c4']);
      const appendedExpected = files([
        '    alt {', "      when 'Existing' { c -> d }", "      when 'Repeated' { d -> a }",
        '      // branch lead', "      when 'Recover' {", '        a -> b', '      } // branch tail', '    }', '',
      ].join('\n'));
      expect(appended.serialize()).toEqual(appendedExpected);
      expect(appended.getView('v')!.steps![0]).toMatchObject({ flow: { parts: [
        { path: [0, 0], title: 'Existing' }, { path: [0, 1], title: 'Repeated' },
        { path: [0, 2], title: 'Recover', statements: [{ path: [0, 2, 0], text: 'a -> b' }] },
      ] } });
      expect((await observeDynamicFlow(appendedExpected, 'v')).edgeEndpoints).toEqual([['c', 'd'], ['d', 'a'], ['a', 'b']]);

      const emptyAltInput = files("    when 'Recover' { a -> b }\n    alt {\n      when { }\n    }\n" + C);
      expect((await observeDynamicFlow(emptyAltInput, 'v')).edgeEndpoints).toEqual([['c', 'd']]);
      const emptyAlt = LikeC4Mutator.fromFiles(emptyAltInput);
      expect(emptyAlt.moveViewStep('v', { path: [0] }, [1, 1]).changedFiles).toEqual(['m.c4']);
      const emptyAltExpected = files("    alt {\n      when { }\n      when 'Recover' { a -> b }\n    }\n" + C);
      expect(emptyAlt.serialize()).toEqual(emptyAltExpected);
      expect(emptyAlt.getView('v')!.steps![0]).toMatchObject({ inModel: true, flow: { parts: [
        { path: [0, 0], inModel: false }, { path: [0, 1], title: 'Recover', inModel: true },
      ] } });
      expect((await observeDynamicFlow(emptyAltExpected, 'v')).edgeEndpoints).toEqual([['a', 'b'], ['c', 'd']]);

      const displaced = files('    try { } finally { unknown -> d }\n    alt {\n      opt {\n        a -> b\n      }\n      when { c -> d }\n    }\n');
      const hidden = LikeC4Mutator.fromFiles(displaced);
      expect(hidden.moveViewStep('v', { path: [0, 1, 0] }, [1, 0, 1])).toEqual({
        changedFiles: ['m.c4'], removedParallelBlocks: [], implicitFlowRemovals: [{ kind: 'finally', view: 'v', path: [0, 1] }],
      });
      const displacedExpected = files('    try { }\n    alt {\n      opt {\n        a -> b\n        unknown -> d\n      }\n      when { c -> d }\n    }\n');
      expect(hidden.serialize()).toEqual(displacedExpected);
      expect(hidden.getView('v')!.steps![1]).toMatchObject({ flow: { parts: [
        { keyword: 'opt', inModel: false, statements: [{}, { path: [1, 0, 1], text: 'unknown -> d', inModel: false }] },
        { keyword: 'when', inModel: true },
      ] } });
      for (const snapshot of [displaced, displacedExpected]) {
        expect((await observeDynamicFlow(snapshot, 'v')).edgeEndpoints).toEqual([['c', 'd']]);
      }
    }
  });

  it.each(['if', 'when', 'else'])('recovers an empty %s while only the existing branches compute', async (kind) => {
    const input = files('    // lead\n    ' + kind + " 'Empty' { } // tail\n" + alternate);
    const m = LikeC4Mutator.fromFiles(input);
    m.moveViewStep('v', { path: [0] }, destination);
    const expected = files(alternate.replace('    alt {\n', '    alt {\n      // lead\n      ' + kind + " 'Empty' { } // tail\n"));
    expect(m.serialize()).toEqual(expected);
    expect(m.getView('v')!.steps![0]).toMatchObject({ flow: { parts: [
      { path: [0, 0], keyword: kind, inModel: false, statements: [], text: kind + " 'Empty' { }" },
      { path: [0, 1], keyword: 'when', title: 'Existing', inModel: true },
      { path: [0, 2], keyword: 'when', title: 'Repeated', inModel: true },
    ] } });
    const observed = await observeDynamicFlow(expected, 'v');
    expect(observed.diagnostics).toEqual([]);
    expectFlowTree(observed.computed, [{ type: 'alt', children: [
      { type: 'alt-when', title: 'Existing', children: [{ type: 'step', step: { source: 'c', target: 'd' } }] },
      { type: 'alt-when', title: 'Repeated', children: [{ type: 'step', step: { source: 'd', target: 'a' } }] },
    ] }], 'empty recovered branch is unwritten in the computed model');
  });

  it.each([['-[reply]->', 'bracket'], ['.reply', 'dot']])('recovers a chain return with the written %s connector', async (connector, form) => {
    const leaf = 'a -> b ' + connector + ' a';
    const input = nestedFiles("    when 'Recover' { " + leaf + ' }\n' + alternate);
    expect((await observeDynamicFlow(input, 'v')).diagnostics).toMatchObject([placement(input['m.c4'], "when 'Recover'")]);
    const m = LikeC4Mutator.fromFiles(input);
    m.moveViewStep('v', { path: [0] }, destination);
    const expected = nestedFiles(alternate.replace('    alt {\n', "    alt {\n      when 'Recover' { " + leaf + ' }\n'));
    expect(m.serialize()).toEqual(expected);
    expect(m.getView('v')!.steps![0]).toMatchObject({ flow: { parts: [
      { path: [0, 0], statements: [{ type: 'chain', path: [0, 0, 0], segments: [
        { text: 'a -> b', direction: 'forward', arrow: '->', source: { target: 'a' }, target: { target: 'b' } },
        { text: ' ' + connector + ' a', direction: 'backward', arrow: connector, kind: { name: 'reply', form },
          source: { target: 'b' }, target: { target: 'a' } },
      ] }] },
      { path: [0, 1] }, { path: [0, 2] },
    ] } });
    const observed = await observeDynamicFlow(expected, 'v');
    expect(observed.diagnostics).toEqual([]);
    expectFlowTree(observed.computed, [{ type: 'alt', children: [
      { type: 'alt-when', title: 'Recover', children: [
        { type: 'step', step: { source: 'a', target: 'b', dir: undefined, kind: undefined } },
        { type: 'step', step: { source: 'b', target: 'a', dir: 'back', kind: 'reply' } },
      ] },
      { type: 'alt-when', title: 'Existing', children: [{ type: 'step', step: { source: 'c', target: 'd' } }] },
      { type: 'alt-when', title: 'Repeated', children: [{ type: 'step', step: { source: 'd', target: 'a' } }] },
    ] }], 'computed return and alternative branches');
  });

  it.each([
    ['unknown connector kind', 'c -[absent]-> d'],
    ['navigation to a static view', 'c -> d { navigateTo index }'],
    ['unresolved endpoint', 'unknown -> d'],
    ['newly active parent-child step', 'a -> leaf'],
    ['undeclared color', 'c -> d { color nocolor }'],
    ['undeclared color before a later valid color', 'c -> d { color nocolor color red }'],
    ['chain after a backward step', 'a <- b -> c'],
    ['an unresolved endpoint in a misplaced if', 'unknown -> d', 'if'],
    ['an unresolved endpoint in a misplaced else', 'unknown -> d', 'else'],
  ])('rejects recovery that activates %s', async (_name, invalid, keyword = 'when') => {
    const loose = `    ${keyword} 'Recover' {\n      a -> b\n      ${invalid}\n    }\n`;
    const input = nestedFiles(loose + alternate);
    const m = LikeC4Mutator.fromFiles(input);
    const references = await linkedViewReferences(input);
    const before = await observeDynamicFlow(input, 'v');
    expect(before.edgeEndpoints).toEqual([['c', 'd'], ['d', 'a']]);
    expectRejected(m, () => m.moveViewStep('v', { path: [0] }, destination), 'to');
    expect(m.serialize()).toEqual(input);
    expect(await linkedViewReferences(m.serialize())).toEqual(references);
    const after = await observeDynamicFlow(m.serialize(), 'v');
    expect(after.computed).toEqual(before.computed);

    if (keyword !== 'when') {
      const ordinary = nestedFiles(loose + '    opt { c -> d }\n' + C);
      const misplaced = LikeC4Mutator.fromFiles(ordinary);
      expectRejected(misplaced, () => misplaced.moveViewStep('v', { path: [0] }, [1, 0]), 'to');
      expect(misplaced.serialize()).toEqual(ordinary);
    }
  });

  it('rejects grouping a misplaced branch on its selected index and keeps valid root grouping behavior', () => {
    const misplaced = '    when { a -> b }\n';
    const titled = "    opt 'Keep' { leaf -> d }\n";
    const alias = "    parallel 'Grouped independently' { b -> c }\n";
    const input = nestedFiles(misplaced + A + titled + alias);
    const m = LikeC4Mutator.fromFiles(input);
    const steps = [{ source: 'd', target: 'a', title: 'New' }];
    expectRejected(m, () => m.addViewParallel('v', { statements: [[0]], steps }), 'statements[0]');
    expectRejected(m, () => m.addViewParallel('v', { statements: [[0]], steps: [{ source: 'd', target: 'missing' }] }), 'statements[0]');
    const extraStep = { source: 'a', target: 'd', extra: true };
    expectRejected(m, () => m.addViewParallel('v', { steps: [...steps, extraStep] }), 'steps[1].extra');
    expectRejected(m, () => m.addViewParallel('v', { path: [2, 0], steps }), 'path');
    expectRejected(m, () => m.addViewParallel('v', { path: [3, 0], steps }), 'path');
    const result = m.addViewParallel('v', { statements: [[2], [1]], steps });
    expect(result).toEqual({ changedFiles: ['m.c4'] });
    expect(m.serialize()).toEqual(nestedFiles(misplaced + alias + [
      '    par {', "      opt 'Keep' { leaf -> d }", "      a -> b 'A'", "      d -> a 'New'", '    }', '',
    ].join('\n')));
    expect(m.getView('v')!.steps![2]).toMatchObject({ path: [2], keyword: 'par', statements: [
      { path: [2, 0], flow: { title: 'Keep' } }, { path: [2, 1], text: "a -> b 'A'" }, { path: [2, 2], text: "d -> a 'New'" },
    ] });
  });

  it('rejects extraction that strands a nested alternative and moves the same source when a sibling contributes', async () => {
    const prior = A + '    opt {\n      alt {\n        when { a -> c }\n';
    const suffix = '      }\n    }\n' + C;
    const bad = files(prior + '        else { }\n' + suffix);
    const m = LikeC4Mutator.fromFiles(bad);
    expectRejected(m, () => m.moveViewStep('v', { path: [1, 0, 0, 0] }, [3]), 'from');
    expect(m.serialize()).toEqual(bad);
    const other = LikeC4Mutator.fromFiles(files(prior + '        else { d -> b }\n' + suffix));
    expect(other.moveViewStep('v', { path: [1, 0, 0, 0] }, [3]).implicitFlowRemovals).toEqual([
      { kind: 'when', view: 'v', path: [1, 0, 0] },
    ]);
    const expected = files(A + '    opt {\n      alt {\n        else { d -> b }\n' + suffix + '    a -> c\n');
    expect(other.serialize()).toEqual(expected);
    const computed = await observeDynamicFlow(expected, 'v');
    expect(computed.diagnostics).toEqual([]);
    expect(computed.edgeEndpoints).toEqual([['a', 'b'], ['d', 'b'], ['c', 'd'], ['a', 'c']]);
  });

  it.each([
    { name: 'a single step', selected: "    a -> b 'Visible'\n", expected: [['a', 'b']], last: [] },
    { name: 'a chain', selected: '    a -> b -> c\n', expected: [['a', 'b'], ['b', 'c']], last: [] },
    { name: 'a block with a chain and a healthy root sibling', selected: '    opt { a -> b -> c }\n',
      expected: [['a', 'b'], ['b', 'c'], ['c', 'd']], last: [C] },
    { name: 'a whole try', selected: '    try { a -> b } catch { b -> c }\n', expected: [['a', 'b'], ['b', 'c']], last: [] },
    { name: 'a whole alternative', selected: '    alt { when { a -> b } }\n', expected: [['a', 'b']], last: [] },
  ])('rejects moving $name into a suppressed destination on to', async ({ selected, expected, last }) => {
    const input = files(selected + '    try { } finally { b -> c }\n' + last.join(''));
    const original = await observeDynamicFlow(input, 'v');
    expect(original.edgeEndpoints).toEqual(expected);
    expect(original.diagnostics).toEqual([]);
    const m = LikeC4Mutator.fromFiles(input);
    const steps = m.getView('v')!.steps;
    expectRejected(m, () => m.moveViewStep('v', { path: [0] }, [1, 1, 1]), 'to');
    expect(m.getView('v')!.steps).toEqual(steps);
    const after = await observeDynamicFlow(m.serialize(), 'v');
    expect(after.computed).toEqual(original.computed);
    expect(after.edgeEndpoints).toEqual(expected);
  });

  it.each([
    { token: "when 'Loose'", from: [0], before: "    when 'Loose' { a -> b }\n" + C, after: C,
      remaining: { path: [0], step: { source: { target: 'c' }, target: { target: 'd' } } } },
    { token: "par 'Inner'", from: [0, 0], before: "    par {\n      par 'Inner' { a -> b }\n      c -> d 'C'\n    }\n",
      after: "    par {\n      c -> d 'C'\n    }\n",
      remaining: { path: [0], statements: [{ path: [0, 0], step: { source: { target: 'c' }, target: { target: 'd' } } }] } },
  ])('removes diagnosed $token while preserving the healthy sibling', async ({ token, from, before, after, remaining }) => {
    const input = files(before);
    const original = await observeDynamicFlow(input, 'v');
    expect(original.diagnostics).toMatchObject([placement(input['m.c4']!, token)]);
    const m = LikeC4Mutator.fromFiles(input);
    expect(m.removeViewStep('v', { path: from }).removedParallelBlocks).toEqual([]);
    expect(m.serialize()).toEqual(files(after));
    expect(m.getView('v')!.steps).toMatchObject([remaining]);
    const observed = await observeDynamicFlow(files(after), 'v');
    expect(observed.diagnostics).toEqual([]);
    expect(observed.edgeEndpoints).toEqual([['c', 'd']]);
  });
});

// ---------------------------------------------------------------------------
// Row 82: the D37 examples
// ---------------------------------------------------------------------------

describe('D37 move examples (row 82)', SLOW, () => {
  const ABC = files(A + B + C);

  it.each([
    { name: '[0] → [2] gives [B, A, C]', from: [0], to: [2], body: B + A + C, groups: [one(s('b', 'c', 'B')), one(s('a', 'b', 'A')), one(s('c', 'd', 'C'))] },
    { name: '[0] → [3] gives [B, C, A]', from: [0], to: [3], body: B + C + A, groups: [one(s('b', 'c', 'B')), one(s('c', 'd', 'C')), one(s('a', 'b', 'A'))] },
    { name: '[2] → [0] gives [C, A, B]', from: [2], to: [0], body: C + A + B, groups: [one(s('c', 'd', 'C')), one(s('a', 'b', 'A')), one(s('b', 'c', 'B'))] },
  ])('$name', async ({ from, to, body, groups }) => {
    await expectValidLikeC4(ABC);
    const m = LikeC4Mutator.fromFiles(ABC);
    expect(m.moveViewStep('v', { path: from }, to)).toEqual({ changedFiles: ['m.c4'], removedParallelBlocks: [] });
    await expectAccepted(m, ABC, files(body), groups);
  });

  it('[0] → [2, 0] with C a par block moves A into it', async () => {
    const before = files(A + B + '    par {\n  ' + C + '    }\n');
    await expectValidLikeC4(before);
    const m = LikeC4Mutator.fromFiles(before);
    m.moveViewStep('v', { path: [0] }, [2, 0]);
    await expectAccepted(m, before, files(B + '    par {\n  ' + A + '  ' + C + '    }\n'), [one(s('b', 'c', 'B')), par(s('a', 'b', 'A'), s('c', 'd', 'C'))]);
  });

  it.each([
    { name: '[0] → [0]', to: [0] },
    { name: '[0] → [1]', to: [1] },
  ])('$name changes nothing and writes nothing', ({ to }) => {
    const m = LikeC4Mutator.fromFiles(ABC);
    expect(m.moveViewStep('v', { path: [0] }, to)).toEqual({ changedFiles: [], removedParallelBlocks: [] });
    expect(m.serialize()).toEqual(ABC);
  });
});

describe('a read path changed by the caller', SLOW, () => {
  const ABC = files(A + B + C);

  it('leaves the addresses of later reads and moves as written', async () => {
    const m = LikeC4Mutator.fromFiles(ABC);
    const to = m.getView('v')!.steps![0]!.path;
    to[0] = 2;
    expect(m.getView('v')!.steps!.map((x) => x.path)).toEqual([[0], [1], [2]]);
    expect(m.listViews().find((v) => v.id === 'v')!.steps!.map((x) => x.path)).toEqual([[0], [1], [2]]);
    expect(m.moveViewStep('v', { path: [0] }, to)).toEqual({ changedFiles: ['m.c4'], removedParallelBlocks: [] });
    await expectAccepted(m, ABC, files(B + A + C), [one(s('b', 'c', 'B')), one(s('a', 'b', 'A')), one(s('c', 'd', 'C'))]);
  });
});

// ---------------------------------------------------------------------------
// Row 83: moves in and out of par blocks
// ---------------------------------------------------------------------------

describe('moves in and out of par blocks (row 83)', SLOW, () => {
  const D = "    d -> a 'D'\n";
  const PAR_BC = '    par {\n  ' + B + '  ' + C + '    }\n';

  it('moves a statement into a block', async () => {
    const before = files(A + PAR_BC + D);
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.moveViewStep('v', { path: [0] }, [1, 1])).toEqual({ changedFiles: ['m.c4'], removedParallelBlocks: [] });
    await expectAccepted(m, before, files('    par {\n  ' + B + '  ' + A + '  ' + C + '    }\n' + D), [par(s('b', 'c', 'B'), s('a', 'b', 'A'), s('c', 'd', 'C')), one(s('d', 'a', 'D'))]);
  });

  it('moves a statement out of a block', async () => {
    const before = files(A + PAR_BC + D);
    const m = LikeC4Mutator.fromFiles(before);
    m.moveViewStep('v', { path: [1, 0] }, [0]);
    await expectAccepted(m, before, files(B + A + '    par {\n  ' + C + '    }\n' + D), [one(s('b', 'c', 'B')), one(s('a', 'b', 'A')), par(s('c', 'd', 'C')), one(s('d', 'a', 'D'))]);
  });

  it('removes the block its last statement leaves, reporting its pre-write path', async () => {
    const before = files(A + '    par {\n  ' + B + '    }\n' + C);
    const m = LikeC4Mutator.fromFiles(before);
    const result = m.moveViewStep('v', { path: [1, 0] }, [3]);
    expect(result.changedFiles).toEqual(['m.c4']);
    expect(result.removedParallelBlocks).toEqual([[1]]);
    expect(result.implicitFlowRemovals).toEqual([{ kind: 'par', view: 'v', path: [1] }]);
    const after = await expectAccepted(m, before, files(A + C + B), [one(s('a', 'b', 'A')), one(s('c', 'd', 'C')), one(s('b', 'c', 'B'))]);
    // OP: no par block is left in LikeC4's parsed steps.
    const steps = (await parsedViews(after)).find((e) => e.view.id === 'v')!.view.steps as Array<Record<string, unknown>>;
    expect(steps.every((step) => !Array.isArray(step.steps))).toBe(true);
  });

  it('moves a whole chain', async () => {
    const before = files("    a -> b -> c 'X'\n" + C);
    const m = LikeC4Mutator.fromFiles(before);
    m.moveViewStep('v', { path: [0] }, [2]);
    await expectAccepted(m, before, files(C + "    a -> b -> c 'X'\n"), [one(s('c', 'd', 'C')), one(s('a', 'b')), one(s('b', 'c', 'X'))]);
  });
});

describe('legacy moveViewStep and addViewParallel source transfer', SLOW, () => {
  const outside = '    // Stays with the view\n\n';
  const rule = '    include a\n';
  const interaction = (indent: string, titleIndent?: string) => `${indent}a -> b${
    titleIndent === undefined ? ' ' : `\n${titleIndent}'Step title\nMore title'\n${indent}`
  }{
${indent}  description '
  First
    Plain continuation
  '
${indent}  notes '''
  **First**
    Markdown continuation
  '''
${indent}}`;
  const step = (indent: string) => `${indent}// Lead step
${interaction(indent)} // End step
`;
  const opt = (indent: string, titleIndent: string) => `${indent}/* Lead option
  Comment continuation
*/
${indent}opt 'Retry' {

${interaction(indent + '  ', titleIndent)}
${indent}}   // End option
`;

  it.each([
    {
      name: 'moves a root step into an existing par',
      before: outside + step('    ') + rule + '    par {\n      c -> d\n    }\n',
      after: outside + rule + '    par {\n' + step('      ') + '      c -> d\n    }\n',
      write: (m: LikeC4Mutator) => m.moveViewStep('v', { path: [0] }, [1, 0]),
      option: false,
    },
    {
      name: 'groups a titled flow into a new par',
      before: outside + opt('    ', '') + rule + '    c -> d\n',
      after: outside + rule + '    par {\n' + opt('      ', '      ') + '      c -> d\n    }\n',
      write: (m: LikeC4Mutator) => m.addViewParallel('v', { statements: [[0], [1]], path: [2] }),
      option: true,
    },
  ])('$name with comments and multiline literal bytes intact', async ({ before, after, write, option }) => {
    const input = files(before, option);
    if (option) {
      input['m.c4'] = input['m.c4']!
        .replace("    opt 'Retry' {\r\n\r\n", "    opt 'Retry' {\n    \r\n")
        .replace("  '\r\n", "  '\n");
    }
    const m = LikeC4Mutator.fromFiles(input);
    expect(write(m).changedFiles).toEqual(['m.c4']);
    const actual = m.serialize();
    expect(actual).toEqual(files(after, option));
    const [wrapper] = m.getView('v')!.steps!;
    expect(wrapper).toMatchObject({ type: 'parallel', path: [0], statements: [{ path: [0, 0] }, { path: [0, 1] }] });
    expect(m.getView('v')!.rules.map(({ text }) => text)).toEqual(['include a']);

    const observed = await observeDynamicFlow(actual, 'v');
    const literalBreak = option ? '\r\n' : '\n';
    const leaf = {
      type: 'step', step: {
        source: 'a', target: 'b',
        description: { txt: `First${literalBreak}  Plain continuation` }, notes: { md: `**First**${literalBreak}  Markdown continuation` },
      },
    };
    expect(observed.parsed).toMatchObject([{
      type: 'par', children: [
        option ? { type: 'opt', title: 'Retry', children: [leaf] } : leaf,
        { type: 'step', step: { source: 'c', target: 'd' } },
      ],
    }]);
    expect(observed.edgeEndpoints).toEqual([['a', 'b'], ['c', 'd']]);
    expect(observed.diagnostics).toEqual([]);
    const references = await linkedViewReferences(actual);
    expect(references.filter(({ view, role }) => view === 'v' && role === 'step').map(({ text, target }) => [text, target])).toEqual([
      ['a', { model: 'a' }], ['b', { model: 'b' }], ['c', { model: 'c' }], ['d', { model: 'd' }],
    ]);

    if (!option) {
      const terminalTitle = "'Line one\nLine two'";
      const crlf = (body: string) => ({ 'm.c4': files(body, true)['m.c4']!.replace("'Line one\r\nLine two'", terminalTitle) });
      const terminalInput = crlf(`    a -> b ${terminalTitle}\n    par {\n      c -> d\n    }\n`);
      const terminal = LikeC4Mutator.fromFiles(terminalInput);
      expect(terminal.getView('v')!.steps![0]).toMatchObject({ text: `a -> b ${terminalTitle}`, step: { title: 'Line one\nLine two' } });
      expect(terminal.moveViewStep('v', { path: [0] }, [1, 0]).changedFiles).toEqual(['m.c4']);
      const terminalExpected = crlf(`    par {\n      a -> b ${terminalTitle}\n      c -> d\n    }\n`);
      expect(terminal.serialize()).toEqual(terminalExpected);
      expect(terminal.getView('v')!.steps![0]).toMatchObject({ statements: [{
        path: [0, 0], text: `a -> b ${terminalTitle}`, step: { title: 'Line one\nLine two' },
      }, { path: [0, 1] }] });
      const terminalRead = await observeDynamicFlow(terminalExpected, 'v');
      expect(terminalRead.diagnostics).toEqual([]);
      expect(terminalRead.edgeEndpoints).toEqual([['a', 'b'], ['c', 'd']]);
    }
  });

  const first = "    a -> b 'A' // On the preceding step\n";
  const separated = '    // Outside the attachment\n\n';
  const destination = "    // On the destination\n    /* More on the destination */\n    b -> c 'B'\n";
  const nestedFirst = "      b -> c 'B' // On the preceding step\n";
  const nestedDestination = "      // On the destination\n      /* More on the destination */\n      c -> d 'C'\n";
  const outgoing = "    d -> a 'D'\n";
  const grouped = "    par {\n      c -> d 'C'\n    }\n";

  it.each([
    {
      name: 'moves before a root step',
      before: first + separated + destination + C,
      afterInsert: first + separated + C + destination,
      afterExtract: C + first + separated + destination,
      insert: (m: LikeC4Mutator) => m.moveViewStep('v', { path: [2] }, [1]),
      inserted: [1],
    },
    {
      name: 'moves before a parallel child',
      before: A + '    par {\n' + nestedFirst + nestedDestination + '    }\n' + outgoing,
      afterInsert: A + '    par {\n' + nestedFirst + "      d -> a 'D'\n" + nestedDestination + '    }\n',
      afterExtract: outgoing + A + '    par {\n' + nestedFirst + nestedDestination + '    }\n',
      insert: (m: LikeC4Mutator) => m.moveViewStep('v', { path: [2] }, [1, 1]),
      inserted: [1, 1],
    },
    {
      name: 'groups a step cut immediately before the destination',
      before: first + separated + C + destination,
      afterInsert: first + separated + grouped + destination,
      afterExtract: grouped + first + separated + destination,
      insert: (m: LikeC4Mutator) => m.addViewParallel('v', { statements: [[1]], path: [2] }),
      inserted: [1],
    },
  ])('$name and leaves its comments attached through a second move', ({ before, afterInsert, afterExtract, insert, inserted }) => {
    const m = LikeC4Mutator.fromFiles(files(before));
    expect(insert(m).changedFiles).toEqual(['m.c4']);
    expect(m.serialize()).toEqual(files(afterInsert));
    expect(m.moveViewStep('v', { path: inserted }, [0]).changedFiles).toEqual(['m.c4']);
    expect(m.serialize()).toEqual(files(afterExtract));
  });
});

// ---------------------------------------------------------------------------
// Row 84: removeViewStep
// ---------------------------------------------------------------------------

describe('removeViewStep (row 84)', SLOW, () => {
  const BODY = A + "    b -> c -> d 'X'\n" + '    include a\n' + '    par {\n  ' + C + '    }\n' + '    opt {\n      d -> a\n    }\n' + B;
  const BEFORE = files(BODY);

  it.each([
    { name: 'a single step', path: [0], body: BODY.replace(A, ''), edit: without('a', 'b') },
    {
      name: 'a whole chain',
      path: [1],
      body: BODY.replace("    b -> c -> d 'X'\n", ''),
      // The chain's two segments; `c -> d 'C'` of the par block stays.
      edit: (g: SequenceGroup[]) => g.filter((x) => !x.steps.some((y) => (y.source === 'b' && y.target === 'c' && y.title === null) || y.title === 'X')),
    },
    { name: 'a par block with its contents', path: [2], body: BODY.replace('    par {\n  ' + C + '    }\n', ''), edit: (g: SequenceGroup[]) => g.filter((x) => !x.parallel) },
    { name: 'an opaque block', path: [3], body: BODY.replace('    opt {\n      d -> a\n    }\n', ''), edit: without('d', 'a') },
  ])('removes $name', async ({ path, body, edit }) => {
    await expectValidLikeC4(BEFORE);
    const m = LikeC4Mutator.fromFiles(BEFORE);
    expect(m.removeViewStep('v', { path })).toEqual({ changedFiles: ['m.c4'], removedParallelBlocks: [] });
    expect(m.getView('v')!.rules.map((r) => r.text)).toEqual(['include a']);
    await expectAccepted(m, BEFORE, files(body), edit, true);
  });

  it('removes the block its last statement leaves, in a CRLF file', async () => {
    const before = files(A + '    par {\n  ' + B + '    }\n' + C, true);
    const m = LikeC4Mutator.fromFiles(before);
    const result = m.removeViewStep('v', { path: [1, 0] });
    expect(result.changedFiles).toEqual(['m.c4']);
    expect(result.removedParallelBlocks).toEqual([[1]]);
    expect(result.implicitFlowRemovals).toEqual([{ kind: 'par', view: 'v', path: [1] }]);
    const after = await expectAccepted(m, before, files(A + C, true), [one(s('a', 'b', 'A')), one(s('c', 'd', 'C'))], true);
    expect(/(?<!\r)\n/.test(after['m.c4']!)).toBe(false);
  });
});

describe('explicit removal and parallel result compatibility', SLOW, () => {
  const outside = '    // Before\n\n';
  const after = '\n    // After\n';

  it.each([
    { name: 'root step', body: A, path: [0], removedParallelBlocks: [] },
    { name: 'only child of a par', body: '    par {\n      // Inside\n' + '  ' + A + '    }\n', path: [0, 0], removedParallelBlocks: [[0]] },
  ])('permits an empty view after explicitly removing its $name', async ({ body, path, removedParallelBlocks }) => {
    const m = LikeC4Mutator.fromFiles(files(outside + body + after));
    const result = m.removeViewStep('v', { path });
    expect(result.changedFiles).toEqual(['m.c4']);
    expect(result.removedParallelBlocks).toEqual(removedParallelBlocks);
    expect(result.implicitFlowRemovals).toEqual(path.length === 1 ? undefined : [{ kind: 'par', view: 'v', path: [0] }]);
    expect(m.getView('v')!.steps).toEqual([]);
    expect(m.serialize()).toEqual(files(outside + after));
    const observed = await observeDynamicFlow(m.serialize(), 'v');
    expect(observed.parsed).toEqual([]);
    expect(observed.edgeEndpoints).toEqual([]);
    expect(observed.diagnostics).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Row 85 and row 96 (leaving a block): D40
// ---------------------------------------------------------------------------

/** The text of a par block holding `a -> b` and then `rest`, at the top of the view. */
const block = (rest: string): string => `    par {\n      a -> b\n      ${rest}\n    }\n`;

describe('leaving a block (rows 85 and 96)', SLOW, () => {
  it.each([
    { name: 'an empty opt (row 85)', rest: 'opt { }' },
    { name: 'an alt whose branches are empty (row 96)', rest: 'alt { if { } else { } }' },
    { name: 'a try whose try part is empty (row 96)', rest: 'try { } catch { c -> d }' },
  ])('rejects moving or removing a -> b when only $name would be left', async ({ rest }) => {
    const before = files(block(rest) + C);
    // OP: on the text the write would produce, LikeC4 drops the block and validate() is clean.
    const result = files(`    par {\n      ${rest}\n    }\n` + C + '    a -> b\n');
    expect(await validateLikeC4(result)).toEqual([]);
    const parsed = (await parsedViews(result)).find((e) => e.view.id === 'v')!.view.steps as Array<Record<string, unknown>>;
    expect(parsed.every((step) => !Array.isArray(step.steps))).toBe(true);

    for (const field of ['from', 'address']) {
      const m = LikeC4Mutator.fromFiles(before);
      expectRejected(m, () => field === 'from'
        ? m.moveViewStep('v', { path: [0, 0] }, [2])
        : m.removeViewStep('v', { path: [0, 0] }), field);
      expect(m.removeViewStep('v', { path: [0] }).removedParallelBlocks).toEqual([]);
      expect(m.serialize()).toEqual(files(C));
      expect(m.getView('v')!.steps).toMatchObject([{ type: 'step', path: [0], text: "c -> d 'C'" }]);
    }
  });

  it.each([
    { name: 'an alt with a contributing else', rest: 'alt { if { } else { c -> d } }' },
    { name: 'a try whose try part contributes', rest: 'try { c -> d } catch { }' },
  ])('accepts moving and removing a -> b when $name is left (row 96)', async ({ rest }) => {
    const before = files(block(rest) + C);
    await expectValidLikeC4(before);
    const moved = LikeC4Mutator.fromFiles(before);
    expect(moved.moveViewStep('v', { path: [0, 0] }, [2])).toEqual({ changedFiles: ['m.c4'], removedParallelBlocks: [] });
    await expectAccepted(moved, before, files(`    par {\n      ${rest}\n    }\n` + C + '    a -> b\n'), (g) => [...without('a', 'b')(g), one(s('a', 'b'))]);
    const removed = LikeC4Mutator.fromFiles(before);
    removed.removeViewStep('v', { path: [0, 0] });
    await expectAccepted(removed, before, files(`    par {\n      ${rest}\n    }\n` + C), without('a', 'b'), true);
  });
});

// ---------------------------------------------------------------------------
// Rows 86, 87 and 96 (creation): addViewParallel
// ---------------------------------------------------------------------------

describe('addViewParallel accepted forms (row 86)', SLOW, () => {
  const BEFORE = files(A + '    include a\n' + B + C);

  it('moves statements only, the rule between them staying', async () => {
    const m = LikeC4Mutator.fromFiles(BEFORE);
    expect(m.addViewParallel('v', { statements: [[0], [1]], path: [2] })).toEqual({ changedFiles: ['m.c4'] });
    await expectAccepted(m, BEFORE, files('    include a\n    par {\n  ' + A + '  ' + B + '    }\n' + C), [par(s('a', 'b', 'A'), s('b', 'c', 'B')), one(s('c', 'd', 'C'))]);
    expect(m.getView('v')!.rules.map((r) => [r.index, r.text])).toEqual([[0, 'include a']]);
    expect(m.getView('v')!.steps![0]).toMatchObject({ type: 'parallel', keyword: 'par', path: [0] });
  });

  it('writes new steps only, after the last statement by default', async () => {
    const m = LikeC4Mutator.fromFiles(BEFORE);
    m.addViewParallel('v', { steps: [{ source: 'd', target: 'a', title: 'N' }, { source: 'd', target: 'b' }] });
    await expectAccepted(m, BEFORE, files(A + '    include a\n' + B + C + "    par {\n      d -> a 'N'\n      d -> b\n    }\n"), (g) => [...g, par(s('d', 'a', 'N'), s('d', 'b'))]);
  });

  it('writes moved statements first, then new steps, at the pre-move boundary', async () => {
    const m = LikeC4Mutator.fromFiles(BEFORE);
    m.addViewParallel('v', { statements: [[2]], steps: [{ source: 'd', target: 'a', title: 'N' }], path: [0] });
    await expectAccepted(m, BEFORE, files('    par {\n  ' + C + "      d -> a 'N'\n    }\n" + A + '    include a\n' + B), [par(s('c', 'd', 'C'), s('d', 'a', 'N')), one(s('a', 'b', 'A')), one(s('b', 'c', 'B'))]);
  });
});

describe('addViewParallel with a stage-6 statement (row 96)', SLOW, () => {
  it.each([
    { name: 'try with a contributing try part', statement: 'try {\n      a -> b\n    } catch {\n    }' },
    { name: 'alt with a contributing else', statement: 'alt {\n      if {\n      }\n      else {\n        a -> b\n      }\n    }' },
  ])('accepts moving in $name', async ({ statement }) => {
    const before = files(`    ${statement}\n` + C);
    await expectValidLikeC4(before);
    const m = LikeC4Mutator.fromFiles(before);
    m.addViewParallel('v', { statements: [[0]] });
    const inner = statement.replace(/\n/g, '\n  ');
    const after = await expectAccepted(m, before, files(C + `    par {\n      ${inner}\n    }\n`), (g) => [one(s('c', 'd', 'C')), ...g.filter((x) => x.steps.some((y) => y.source === 'a')).map((x) => ({ parallel: true, steps: x.steps }))]);
    void after;
  });

  it.each([
    { name: 'try whose steps are in catch only', statement: 'try { } catch { a -> b }' },
    { name: 'try whose steps are in finally only', statement: 'try { } finally { a -> b }' },
    { name: 'alt whose branches are empty', statement: 'alt { if { } else { } }' },
  ])('rejects moving in $name on statements', async ({ statement }) => {
    const before = files(`    ${statement}\n` + C);
    // OP: LikeC4 drops such a block written alone in a par, with a clean validate().
    const result = files(C + `    par {\n      ${statement}\n    }\n`);
    expect(await validateLikeC4(result)).toEqual([]);
    expect(((await parsedViews(result)).find((e) => e.view.id === 'v')!.view.steps as unknown[]).length).toBe(1);
    const m = LikeC4Mutator.fromFiles(before);
    expectRejected(m, () => m.addViewParallel('v', { statements: [[0]] }), 'statements');
  });
});

describe('addViewParallel rejections (row 87)', () => {
  const BEFORE = files(A + '    par {\n  ' + B + '    }\n' + '    opt { }\n' + C);

  it.each([
    { name: 'null options', opts: null, field: 'opts' },
    { name: 'an unknown option', opts: { steps: [{ source: 'a', target: 'b' }], extra: true }, field: 'opts.extra' },
    { name: 'no statement and no step', opts: {}, field: 'statements' },
    { name: 'only an empty opt moved in', opts: { statements: [[2]] }, field: 'statements' },
    { name: 'a path that is not top-level', opts: { statements: [[1, 0]] }, field: 'statements[0]' },
    { name: 'a par block (nested parallel)', opts: { statements: [[1]] }, field: 'statements[0]' },
    { name: 'a duplicate path', opts: { statements: [[0], [0]] }, field: 'statements[1]' },
    { name: 'a path that does not exist', opts: { statements: [[9]] }, field: 'statements[0]' },
    { name: 'an invalid new step', opts: { steps: [{ source: 'nope', target: 'a' }] }, field: 'steps[0].source' },
  ] as Array<{ name: string; opts: Parameters<LikeC4Mutator['addViewParallel']>[1]; field: string }>)('rejects $name on $field', ({ opts, field }) => {
    const m = LikeC4Mutator.fromFiles(BEFORE);
    expectRejected(m, () => m.addViewParallel('v', opts), field);
  });

  it('rejects an unknown id, an id declared in two files and a generated id on id', async () => {
    const m = LikeC4Mutator.fromFiles(BEFORE);
    expectRejected(m, () => m.addViewParallel('nope', { statements: [[0]] }), 'id');
    const twice = LikeC4Mutator.fromFiles({ ...BEFORE, 'z.c4': 'views {\n  dynamic view v {\n    a -> b\n  }\n}\n' });
    expectRejected(twice, () => twice.addViewParallel('v', { statements: [[0]] }), 'id');
    const withUnnamed = { ...BEFORE, 'z.c4': 'views {\n  view of a {\n    include *\n  }\n}\n' };
    const generated = Object.keys(await computedViews(withUnnamed)).filter((id) => !['v', 'other', 'index'].includes(id));
    expect(generated).toHaveLength(1);
    const unnamed = LikeC4Mutator.fromFiles(withUnnamed);
    expectRejected(unnamed, () => unnamed.addViewParallel(generated[0]!, { statements: [[0]] }), 'id');
  });
});

// ---------------------------------------------------------------------------
// Row 88: move and remove rejections
// ---------------------------------------------------------------------------

describe('move and remove rejections (row 88)', () => {
  const BEFORE = files(A + '    par {\n  ' + B + '    }\n' + '    par {\n  ' + C + '    }\n' + "    a -> b -> c 'X'\n");

  it('rejects a par block moved into a par block on to', () => {
    const m = LikeC4Mutator.fromFiles(BEFORE);
    expectRejected(m, () => m.moveViewStep('v', { path: [1] }, [2, 0]), 'to');
  });

  it('rejects a destination inside the moved statement on to', () => {
    const m = LikeC4Mutator.fromFiles(BEFORE);
    expectRejected(m, () => m.moveViewStep('v', { path: [1] }, [1, 0]), 'to');
  });

  it('rejects a single segment of a chain on segment', () => {
    const m = LikeC4Mutator.fromFiles(BEFORE);
    expectRejected(m, () => m.moveViewStep('v', { path: [3], segment: 1 }, [0]), 'segment');
    expectRejected(m, () => m.removeViewStep('v', { path: [3], segment: 1 }), 'segment');
  });

  it('rejects a missing path on from and on address', () => {
    const m = LikeC4Mutator.fromFiles(BEFORE);
    expectRejected(m, () => m.moveViewStep('v', { path: [9] }, [0]), 'from');
    expectRejected(m, () => m.removeViewStep('v', { path: [9] }), 'address');
  });

  it('rejects a destination that does not exist on to', () => {
    const m = LikeC4Mutator.fromFiles(BEFORE);
    expectRejected(m, () => m.moveViewStep('v', { path: [0] }, [9]), 'to');
  });

  it('rejects a guard mismatch on text', () => {
    const m = LikeC4Mutator.fromFiles(BEFORE);
    expectRejected(m, () => m.moveViewStep('v', { path: [0], text: 'a -> b' }, [4]), 'text');
    expectRejected(m, () => m.removeViewStep('v', { path: [0], text: 'a -> b' }), 'text');
  });

  it('rejects an unknown id, an id declared in two files and a generated id on id', async () => {
    const m = LikeC4Mutator.fromFiles(BEFORE);
    expectRejected(m, () => m.moveViewStep('nope', { path: [0] }, [2]), 'id');
    expectRejected(m, () => m.removeViewStep('nope', { path: [0] }), 'id');
    const twice = LikeC4Mutator.fromFiles({ ...BEFORE, 'z.c4': 'views {\n  dynamic view v {\n    a -> b\n  }\n}\n' });
    expectRejected(twice, () => twice.moveViewStep('v', { path: [0] }, [2]), 'id');
    expectRejected(twice, () => twice.removeViewStep('v', { path: [0] }), 'id');
    const withUnnamed = { ...BEFORE, 'z.c4': 'views {\n  view of a {\n    include *\n  }\n}\n' };
    const generated = Object.keys(await computedViews(withUnnamed)).filter((id) => !['v', 'other', 'index'].includes(id));
    const unnamed = LikeC4Mutator.fromFiles(withUnnamed);
    expectRejected(unnamed, () => unnamed.moveViewStep(generated[0]!, { path: [0] }, [1]), 'id');
    expectRejected(unnamed, () => unnamed.removeViewStep(generated[0]!, { path: [0] }), 'id');
  });
});

// ---------------------------------------------------------------------------
// D52: step writes on a view that is not a dynamic view
// ---------------------------------------------------------------------------

describe('step writes on a view that is not a dynamic view are rejected on id (D52)', () => {
  const OTHER_TYPES = {
    'm.c4': `${MODEL}views {\n  dynamic view v {\n${A}${B}  }\n  view ev {\n    include *\n  }\n  deployment view dv {\n    include *\n  }\n}\n`,
  };
  const STEP = { source: 'a', target: 'b' };
  const WRITES: Array<[string, (m: LikeC4Mutator, id: string) => unknown]> = [
    ['addViewStep', (m, id) => m.addViewStep(id, STEP, { path: [0] })],
    ['updateViewStep', (m, id) => m.updateViewStep(id, { path: [0] }, { title: 'T' })],
    ['moveViewStep', (m, id) => m.moveViewStep(id, { path: [0] }, [2])],
    ['removeViewStep', (m, id) => m.removeViewStep(id, { path: [0] })],
    ['addViewParallel', (m, id) => m.addViewParallel(id, { statements: [[0]], steps: [STEP] })],
  ];

  it.each(WRITES)('%s', (_name, write) => {
    for (const id of ['ev', 'dv']) {
      const m = LikeC4Mutator.fromFiles(OTHER_TYPES);
      const error = expectRejected(m, () => write(m, id), 'id');
      expect(error.detail).toContain('only dynamic views have steps');
    }
    // The same arguments are accepted on the dynamic view: the view type alone is rejected.
    const m = LikeC4Mutator.fromFiles(OTHER_TYPES);
    expect(() => write(m, 'v')).not.toThrow();
  });
});
