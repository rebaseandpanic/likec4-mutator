/**
 * The view selector of the SDK (lc4m-59 US-2, P6; rows R003–R006 and the
 * flat half of R011 of the lc4m-59 test matrix): the shape check before any
 * other check, the write mode selecting an unnamed element view by its
 * address `{ file, occurrence }`, the dynamic-type refusal of the step, flow
 * and parallel writes, and the address misses.
 *
 * Expected sides: the selector and its parts from the contract; which view
 * an edit lands on from LikeC4 1.60.0's own parse of the written files
 * (`parsedViews`), never from the library's reads.
 */
import { describe, expect, it } from 'vitest';
import { InvalidWriteError, LikeC4Workspace, ViewIdentityError, type ViewSelector } from '../../src/index.js';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { expectValidLikeC4, parsedViews } from '../helpers/likec4-model.js';

const SPEC = `specification {
  element system
  element container
}
model {
  app = system {
    web = container
    api = container
  }
}
`;

/**
 * Two unnamed element views with a named one between them: the second
 * unnamed view (`of app.api`) has three rules, the first one rule, so a
 * rule address of the second cannot land on the first.
 */
const VIEWS = `views {
  view of app.web {
    include *
  }
  view named {
    include *
  }
  view of app.api {
    include *
    exclude app.web
    style app.api {
      color red
    }
  }
}
`;

const FILES = { 'a.c4': `${SPEC}${VIEWS}` };
const SECOND = { file: 'a.c4', occurrence: 2 } as const;

/** The refusal `run` throws; fails when it throws nothing or something else. */
function refusal(run: () => unknown): InvalidWriteError {
  try {
    run();
  } catch (error) {
    if (error instanceof InvalidWriteError) return error;
    throw error;
  }
  throw new Error('expected an InvalidWriteError');
}

/** LikeC4's parse of the unnamed views of `file`, in source order. */
async function unnamedViews(files: Record<string, string>, file = 'a.c4') {
  return (await parsedViews(files)).filter((entry) => entry.file === file && !entry.named).map((entry) => entry.view);
}

/** Every selecting write, with an argument after the selector that its own checks refuse. */
const INVALID_ARGUMENTS: ReadonlyArray<readonly [string, (m: LikeC4Mutator, id: ViewSelector) => unknown]> = [
  ['updateView', (m, id) => m.updateView(id, null as never)],
  ['removeView', (m, id) => m.removeView(id, null as never)],
  ['addViewRule', (m, id) => m.addViewRule(id, null as never)],
  ['replaceViewRule', (m, id) => m.replaceViewRule(id, null as never, null as never)],
  ['updateViewRule', (m, id) => m.updateViewRule(id, null as never, null as never)],
  // The autoLayout patch and the target writes check their selector first too.
  ['updateViewRule with an autoLayout patch', (m, id) => m.updateViewRule(id, null as never, { kind: 'autoLayout', direction: null } as never)],
  ['addViewRuleTarget', (m, id) => m.addViewRuleTarget(id, null as never, null as never)],
  ['updateViewRuleTarget', (m, id) => m.updateViewRuleTarget(id, null as never, null as never)],
  ['removeViewRuleTarget', (m, id) => m.removeViewRuleTarget(id, null as never)],
  ['moveViewRule', (m, id) => m.moveViewRule(id, null as never, null as never)],
  ['removeViewRule', (m, id) => m.removeViewRule(id, null as never)],
  ['addViewFlow', (m, id) => m.addViewFlow(id, null as never, null as never)],
  ['addViewFlowPart', (m, id) => m.addViewFlowPart(id, null as never, null as never)],
  ['updateViewFlow', (m, id) => m.updateViewFlow(id, null as never, null as never)],
  ['updateViewFlowPart', (m, id) => m.updateViewFlowPart(id, null as never, null as never)],
  ['removeViewFlowPart', (m, id) => m.removeViewFlowPart(id, null as never)],
  ['addViewStep', (m, id) => m.addViewStep(id, null as never)],
  ['addViewChain', (m, id) => m.addViewChain(id, null as never)],
  ['addViewChainSegment', (m, id) => m.addViewChainSegment(id, null as never, -1, null as never)],
  ['removeViewChainSegment', (m, id) => m.removeViewChainSegment(id, null as never)],
  ['moveViewFlowPart', (m, id) => m.moveViewFlowPart(id, null as never, null as never)],
  ['updateViewStep', (m, id) => m.updateViewStep(id, null as never, null as never)],
  ['moveViewStep', (m, id) => m.moveViewStep(id, null as never, null as never)],
  ['removeViewStep', (m, id) => m.removeViewStep(id, null as never)],
  ['addViewParallel', (m, id) => m.addViewParallel(id, null as never)],
];

/** Step, chain, flow and parallel writes, with arguments of the right shape. */
const STEP_WRITES: ReadonlyArray<readonly [string, (m: LikeC4Mutator, id: ViewSelector) => unknown]> = [
  ['addViewFlow', (m, id) => m.addViewFlow(id, [0], { keyword: 'alt', parts: [{ keyword: 'when', statements: [{ source: 'app.web', target: 'app.api' }] }] } as never)],
  ['addViewFlowPart', (m, id) => m.addViewFlowPart(id, [0, 0], { keyword: 'else', statements: [{ source: 'app.web', target: 'app.api' }] } as never)],
  ['updateViewFlow', (m, id) => m.updateViewFlow(id, { path: [0] }, { title: 'T' })],
  ['updateViewFlowPart', (m, id) => m.updateViewFlowPart(id, { path: [0, 0] }, { title: 'T' })],
  ['removeViewFlowPart', (m, id) => m.removeViewFlowPart(id, { path: [0, 0] })],
  ['addViewStep', (m, id) => m.addViewStep(id, { source: 'app.web', target: 'app.api' })],
  ['addViewChain', (m, id) => m.addViewChain(id, { segments: [
    { source: 'app.web', target: 'app.api' }, { target: 'app.web' },
  ] })],
  ['addViewChainSegment', (m, id) => m.addViewChainSegment(id, { path: [0] }, 1, { target: 'app.web' })],
  ['removeViewChainSegment', (m, id) => m.removeViewChainSegment(id, { path: [0], segment: 0 })],
  ['moveViewFlowPart', (m, id) => m.moveViewFlowPart(id, { path: [0, 0] }, [0, 1])],
  ['updateViewStep', (m, id) => m.updateViewStep(id, { path: [0] }, { title: 'T' })],
  ['moveViewStep', (m, id) => m.moveViewStep(id, { path: [0] }, [1])],
  ['removeViewStep', (m, id) => m.removeViewStep(id, { path: [0] })],
  ['addViewParallel', (m, id) => m.addViewParallel(id, { steps: [{ source: 'app.web', target: 'app.api' }] })],
];

/** The seven writes that select any view type, valid for the second unnamed view. */
const VIEW_WRITES: ReadonlyArray<readonly [string, (m: LikeC4Mutator, id: ViewSelector) => unknown]> = [
  ['updateView', (m, id) => m.updateView(id, { title: 'Second' })],
  ['removeView', (m, id) => m.removeView(id)],
  ['addViewRule', (m, id) => m.addViewRule(id, { kind: 'exclude', expression: 'app' })],
  ['replaceViewRule', (m, id) => m.replaceViewRule(id, { index: 1 }, { kind: 'include', expression: 'app.web' })],
  ['updateViewRule', (m, id) => m.updateViewRule(id, { index: 2 }, { kind: 'style', style: { color: 'green' } })],
  ['moveViewRule', (m, id) => m.moveViewRule(id, { index: 1 }, [0])],
  ['removeViewRule', (m, id) => m.removeViewRule(id, { index: 1 })],
];

describe('R003: a malformed selector is refused before any other check, for writes and reads', () => {
  const MALFORMED: ReadonlyArray<readonly [string, unknown, string]> = [
    ['a number', 5, 'id'],
    ['an array', [], 'id'],
    ['null', null, 'id'],
    ['an empty object', {}, 'id'],
    ['an extra key', { file: 'a.c4', occurrence: 1, extra: true }, 'id'],
    ['a file that is not a string', { file: 1, occurrence: 1 }, 'id.file'],
    ['occurrence 0', { file: 'a.c4', occurrence: 0 }, 'id.occurrence'],
    ['occurrence -1', { file: 'a.c4', occurrence: -1 }, 'id.occurrence'],
    ['occurrence 1.5', { file: 'a.c4', occurrence: 1.5 }, 'id.occurrence'],
    ["occurrence '1'", { file: 'a.c4', occurrence: '1' }, 'id.occurrence'],
    // Values JSON cannot write: the refusal is still an InvalidWriteError on the part.
    ['occurrence 1n (a BigInt)', { file: 'a.c4', occurrence: 1n }, 'id.occurrence'],
    ['a circular file', (() => { const file: Record<string, unknown> = {}; file.self = file; return { file, occurrence: 1 }; })(), 'id.file'],
    ['undefined', undefined, 'id'],
    ['a function', () => 'a.c4', 'id'],
    ['a symbol file', { file: Symbol('f'), occurrence: 1 }, 'id.file'],
    ['an undefined occurrence', { file: 'a.c4', occurrence: undefined }, 'id.occurrence'],
    ['a circular array file', (() => { const file: unknown[] = []; file.push(file); return { file, occurrence: 1 }; })(), 'id.file'],
  ];

  // The rows name each case and carry no selector: a title formats every row value it references, and a
  // circular selector would send the formatter of some Vitest versions into endless recursion at collection.
  const selectorOf = new Map(MALFORMED.map(([what, selector]) => [what, selector]));
  const CASES = MALFORMED.map(([what, , field]) => [what, field] as const);

  it.each(CASES)('getView: %s on %s', (what, field) => {
    const error = refusal(() => LikeC4Mutator.fromFiles(FILES).getView(selectorOf.get(what) as ViewSelector));
    expect(error).not.toBeInstanceOf(ViewIdentityError);
    expect(error.field).toBe(field);
  });

  it.each(INVALID_ARGUMENTS.flatMap(([op, write]) => CASES.map(([what, field]) => [op, what, field, write] as const)))(
    '%s: %s on %s, not on its other argument',
    (_, what, field, write) => {
      const m = LikeC4Mutator.fromFiles(FILES);
      const error = refusal(() => write(m, selectorOf.get(what) as ViewSelector));
      expect(error).not.toBeInstanceOf(ViewIdentityError);
      expect(error.field).toBe(field);
      expect(m.serialize()).toEqual(FILES);
    },
  );
});

/**
 * The body of the second unnamed view each write leaves, by the documented
 * effect of the call on the fixture (view-rules.md: a rule is added after
 * the last item of the body; `[0]` is before the first rule): `undefined`
 * for `removeView`.
 */
const SECOND_AFTER: Readonly<Record<string, string | undefined>> = {
  updateView: "    title 'Second'\n    include *\n    exclude app.web\n    style app.api {\n      color red\n    }",
  removeView: undefined,
  addViewRule: '    include *\n    exclude app.web\n    style app.api {\n      color red\n    }\n    exclude app',
  replaceViewRule: '    include *\n    include app.web\n    style app.api {\n      color red\n    }',
  updateViewRule: '    include *\n    exclude app.web\n    style app.api {\n      color green\n    }',
  moveViewRule: '    exclude app.web\n    include *\n    style app.api {\n      color red\n    }',
  removeViewRule: '    include *\n    style app.api {\n      color red\n    }',
};

/** LikeC4's parse of the second unnamed view written with `body`: what the view must read as after the write. */
async function expectedSecond(body: string) {
  const second = VIEWS.slice(VIEWS.indexOf('  view of app.api {'), VIEWS.lastIndexOf('}'));
  const views = VIEWS.replace(second, `  view of app.api {\n${body}\n  }\n`);
  return (await unnamedViews({ 'a.c4': `${SPEC}${views}` }))[1]!;
}

describe('R004: an address selects the addressed unnamed view in every view write', () => {
  it.each(VIEW_WRITES)('%s edits only the second unnamed view, as the call documents', async (op, write) => {
    await expectValidLikeC4(FILES);
    const before = await unnamedViews(FILES);
    expect(before.map((view) => view.viewOf)).toEqual(['app.web', 'app.api']);
    const m = LikeC4Mutator.fromFiles(FILES);
    write(m, SECOND);
    const files = m.serialize();
    await expectValidLikeC4(files);
    const after = await unnamedViews(files);
    // The named view between them is untouched.
    const named = async (f: Record<string, string>) => (await parsedViews(f)).filter((entry) => entry.named).map((entry) => entry.view);
    expect(await named(files)).toEqual(await named(FILES));
    if (op === 'removeView') {
      expect(after).toEqual([before[0]]);
      return;
    }
    expect(after.map((view) => view.viewOf)).toEqual(['app.web', 'app.api']);
    expect(after[0]).toEqual(before[0]);
    const expected = await expectedSecond(SECOND_AFTER[op]!);
    expect({ title: after[1]!.title, rules: after[1]!.rules }).toEqual({ title: expected.title, rules: expected.rules });
  });
});

describe('R005: the step, flow and parallel writes refuse an addressed view as not dynamic', () => {
  it.each(STEP_WRITES)('%s', (_, write) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const error = refusal(() => write(m, SECOND));
    // The refusal is identified by its class, field and unchanged files; the text is for the diagnosis only.
    expect(error, error.message).not.toBeInstanceOf(ViewIdentityError);
    expect('reason' in error, error.message).toBe(false);
    expect(error.field, error.message).toBe('id');
    expect(m.serialize()).toEqual(FILES);
  });
});

describe('R006: a write refuses an address miss on its part', () => {
  const WRITES = [...VIEW_WRITES, ...STEP_WRITES];
  it.each(WRITES.flatMap(([op, write]) => [
    [op, 'a file that is not loaded', { file: 'missing.c4', occurrence: 1 }, 'id.file', write],
    [op, 'an occurrence past the end', { file: 'a.c4', occurrence: 3 }, 'id.occurrence', write],
  ] as const))('%s: %s on %s', (_, __, selector, field, write) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const error = refusal(() => write(m, selector));
    expect(error).not.toBeInstanceOf(ViewIdentityError);
    expect('reason' in error).toBe(false);
    expect(error.field).toBe(field);
    expect(m.serialize()).toEqual(FILES);
  });

  it('bound: a file outside the workspace is not one loaded file, for writes and reads', async () => {
    const files = { 'p/a.c4': FILES['a.c4'] };
    const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs: { 'p/likec4.config.json': '{"name":"p"}' } })).bind('p');
    const outside = { file: '../outside.c4', occurrence: 1 };
    const error = refusal(() => m.updateView(outside, { title: 'x' }));
    expect(error).not.toBeInstanceOf(ViewIdentityError);
    expect('reason' in error).toBe(false);
    expect(error.field).toBe('id.file');
    expect(m.serialize()).toEqual(files);
    expect(m.getView(outside)).toBeNull();
  });
});

describe('R011 (flat): address files use the flat key normalization', () => {
  const files = {
    'model.c4': `${SPEC}views {\n  view of app.web {\n    include *\n  }\n}\n`,
    'sub/model.c4': 'views {\n  view of app.api {\n    include *\n  }\n}\n',
  };

  it.each([
    ['./tmp/../model.c4', 'model.c4'],
    ['sub\\model.c4', 'sub/model.c4'],
  ])('%s selects the unnamed view of %s, for reads and writes', async (given, loaded) => {
    const m = LikeC4Mutator.fromFiles(files);
    const view = m.getView({ file: given, occurrence: 1 });
    expect(view).toEqual(m.listViews({ file: loaded })[0]);
    expect(view!.address).toEqual({ file: loaded, occurrence: 1 });
    expect(m.updateView({ file: given, occurrence: 1 }, { title: 'Picked' })).toEqual({ changedFiles: [loaded] });
    const written = m.serialize();
    await expectValidLikeC4(written);
    const titles = Object.fromEntries((await parsedViews(written)).map((entry) => [entry.file, entry.view.title]));
    expect(titles).toEqual(Object.fromEntries(Object.keys(files).map((file) => [file, file === loaded ? 'Picked' : null])));
  });
});
