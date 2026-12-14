import { describe, expect, it } from 'vitest';
import {
  InvalidWriteError, LikeC4Mutator, LikeC4Workspace, type ViewFlowAddress, type ViewFlowPartMoveResult,
} from '../../src/index.js';
import { linkedCatalogueReferences, linkedKindReferences, observeDynamicFlow, parsedViews } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };
const FILE = 'm.c4';
const SPEC = 'specification { element service relationship http relationship rpc }\n';
const MODEL = 'model { a = service b = service c = service d = service q = service }\n';
const OTHER = '  dynamic view later { q -> a }\n  dynamic view next { b -> c }\n  view index { include * }\n';
const views = (body: string) => 'views {\n  dynamic view flow {\n' + body + '  }\n' + OTHER + '}\n';
const files = (body: string, eol = '\n') => ({
  [FILE]: (SPEC + MODEL + views(body)).replaceAll('\n', eol),
  'keep.c4': '// unchanged\n',
});
const branch = (keyword: string, title: string, leaf: string) => '      ' + keyword + " '" + title + "' { " + leaf + ' }\n';
const alt = (branches: string) => '    alt {\n' + branches + '    }\n';
const tryPart = (keyword: string, leaf: string) => '    ' + keyword + ' { ' + leaf + ' }\n';
const keep = '    d -> q\n';

function reject(m: LikeC4Mutator, field: string, call: () => unknown, detail?: string): void {
  const before = m.serialize();
  const reads = m.listViews();
  expect(call).toThrow(expect.objectContaining({ name: InvalidWriteError.name, field, ...(detail !== undefined && { detail }) }));
  expect(m.serialize()).toEqual(before);
  expect(m.listViews()).toEqual(reads);
}

function assertWritten(m: LikeC4Mutator, expected: Record<string, string>): void {
  expect(m.serialize()).toEqual(expected);
  expect(m.getView('flow')).toEqual(LikeC4Mutator.fromFiles(expected).getView('flow'));
}

async function assertNative(m: LikeC4Mutator, expected: Record<string, string>): Promise<void> {
  const actual = await observeDynamicFlow(m.serialize(), 'flow');
  const literal = await observeDynamicFlow(expected, 'flow');
  expect(actual.parsed).toEqual(literal.parsed);
  expect(actual.computed).toEqual(literal.computed);
}

describe('moving alternative branches by original boundaries (row 40)', SLOW, () => {
  const one = branch('when', 'One', 'a -> b');
  const two = branch('if', 'Two', 'b -> c');
  const three = branch('when', 'Three', 'c -> d');
  const four = branch('else', 'Four', 'd -> a');
  const before = alt(one + two + three + four) + keep;

  it.each([
    { from: 0, to: 2, result: [two, one, three, four] },
    { from: 0, to: 4, result: [two, three, four, one] },
    { from: 2, to: 1, result: [one, three, two, four] },
    { from: 3, to: 0, result: [four, one, two, three] },
  ])('moves branch $from to original boundary $to', async ({ from, to, result }) => {
    const m = LikeC4Mutator.fromFiles(files(before));
    const guard = [one, two, three, four][from]!.trim();
    const moved: ViewFlowPartMoveResult = m.moveViewFlowPart('flow', { path: [0, from], text: guard }, [0, to]);
    expect(moved).toEqual({ changedFiles: [FILE] });
    const expected = files(alt(result.join('')) + keep);
    assertWritten(m, expected);
    expect(m.getView('flow')!.steps).toMatchObject([
      { keyword: 'alt', flow: { parts: result.map((text, i) => ({ path: [0, i], text: text.trim() })) } },
      { type: 'step', path: [1] },
    ]);
    await assertNative(m, expected);
  });

  it.each([1, 2])('returns a no-op at adjacent boundary %s', (to) => {
    const m = LikeC4Mutator.fromFiles(files(before));
    expect(m.moveViewFlowPart('flow', { path: [0, 1], text: two.trim() }, [0, to])).toEqual({ changedFiles: [] });
    assertWritten(m, files(before));
  });

  it('moves a part across alternatives and into an alternative within a sibling branch', async () => {
    const across = LikeC4Mutator.fromFiles(files(alt(one + two) + alt(three + four)));
    expect(across.moveViewFlowPart('flow', { path: [0, 0] }, [1, 1])).toEqual({ changedFiles: [FILE] });
    const expectedAcross = files(alt(two) + alt(three + one + four));
    assertWritten(across, expectedAcross);
    await assertNative(across, expectedAcross);
    const nested = "      else 'Outer' {\n        alt {\n          when 'Inner' { c -> d }\n        }\n      }\n";
    const m = LikeC4Mutator.fromFiles(files(alt(one + nested) + keep));
    m.moveViewFlowPart('flow', { path: [0, 0] }, [0, 1, 0, 1]);
    const expected = files(alt(nested.replace("          when 'Inner' { c -> d }\n",
      "          when 'Inner' { c -> d }\n          when 'One' { a -> b }\n")) + keep);
    assertWritten(m, expected);
    await assertNative(m, expected);
  });
});

describe('moving handlers in grammar order (row 41)', SLOW, () => {
  const primary = tryPart('try', 'a -> b');
  const second = tryPart('try', 'c -> d');
  const sourceCatch = tryPart('catch', 'b -> a');
  const sourceFinally = tryPart('finally', 'b -> c');
  const destinationCatch = tryPart('catch', 'd -> c');
  const destinationFinally = tryPart('finally', 'd -> a');

  it.each([
    { keyword: 'catch', from: [0, 1], to: [1], before: primary + sourceCatch + sourceFinally + second + destinationFinally,
      after: primary + sourceFinally + second + sourceCatch + destinationFinally },
    { keyword: 'catch', from: [1, 1], to: [0], before: primary + second + destinationCatch,
      after: primary + destinationCatch + second },
    { keyword: 'finally', from: [0, 2], to: [1], before: primary + sourceCatch + sourceFinally + second + destinationCatch,
      after: primary + sourceCatch + second + destinationCatch + sourceFinally },
    { keyword: 'finally', from: [1, 1], to: [0], before: primary + second + destinationFinally,
      after: primary + destinationFinally + second },
  ])('moves $keyword from $from to $to', async ({ from, to, before, after }) => {
    const m = LikeC4Mutator.fromFiles(files(before + keep));
    expect(m.moveViewFlowPart('flow', { path: from }, to)).toEqual({ changedFiles: [FILE] });
    const expected = files(after + keep);
    assertWritten(m, expected);
    await assertNative(m, expected);
  });

  it('refuses loss of contribution and permits an inactive handler to stay inactive', async () => {
    const empty = '    try { }\n';
    const active = LikeC4Mutator.fromFiles(files(primary + sourceCatch + empty + keep));
    reject(active, 'to', () => active.moveViewFlowPart('flow', { path: [0, 1] }, [1]));
    const inactive = LikeC4Mutator.fromFiles(files(empty + sourceCatch + empty + keep));
    expect(inactive.moveViewFlowPart('flow', { path: [0, 1] }, [1])).toEqual({ changedFiles: [FILE] });
    assertWritten(inactive, files(empty + empty + sourceCatch + keep));
    expect((await observeDynamicFlow(inactive.serialize(), 'flow')).edgeEndpoints).toEqual([['d', 'q']]);
  });
});

describe('cleanup and activation of stationary parts (row 42)', SLOW, () => {
  const moved = branch('when', 'Moved', 'a -> b');
  const wrapped = '    opt {\n      alt {\n        when ' + "'Moved'" + ' { a -> b }\n      }\n    }\n';
  const inactiveTry = '    try {\n      alt {\n      }\n    }\n';
  const target = '    try {\n      alt {\n        when ' + "'Moved'" + ' { a -> b }\n      }\n    }\n';

  it('checks a stationary handler after the source and its parent are removed', async () => {
    const bad = LikeC4Mutator.fromFiles(files(wrapped + inactiveTry + tryPart('catch', 'missing -> d') + keep));
    reject(bad, 'to', () => bad.moveViewFlowPart('flow', { path: [0, 0, 0] }, [1, 0, 0, 0]));
    const good = tryPart('catch', 'b -> d');
    const m = LikeC4Mutator.fromFiles(files(wrapped + inactiveTry + good + keep));
    expect((await observeDynamicFlow(m.serialize(), 'flow')).edgeEndpoints).toEqual([['a', 'b'], ['d', 'q']]);
    expect(m.moveViewFlowPart('flow', { path: [0, 0, 0] }, [1, 0, 0, 0])).toEqual({
      changedFiles: [FILE], implicitFlowRemovals: [
        { kind: 'alt', view: 'flow', path: [0, 0] }, { kind: 'opt', view: 'flow', path: [0] },
      ],
    });
    assertWritten(m, files(target + good + keep));
    expect((await observeDynamicFlow(m.serialize(), 'flow')).edgeEndpoints).toEqual([['a', 'b'], ['b', 'd'], ['d', 'q']]);
  });

  it('rejects stranding remaining written branches and a destination inside the moved branch', () => {
    const invalid = branch('else', 'Dormant', 'missing -> d');
    const m = LikeC4Mutator.fromFiles(files(alt(moved + invalid) + alt(branch('when', 'On', 'c -> d'))));
    reject(m, 'from', () => m.moveViewFlowPart('flow', { path: [0, 0] }, [1, 0]));
    const inside = LikeC4Mutator.fromFiles(files('    alt { when { alt { when { a -> b } } } }\n' + keep));
    reject(inside, 'to', () => inside.moveViewFlowPart('flow', { path: [0, 0] }, [0, 0, 0, 0]));
  });
});

describe('contribution and activation of a moved chain (row 43)', SLOW, () => {
  it('rejects suppressing a branch whose only contribution is a chain', () => {
    const body = alt(branch('when', 'Move', 'a -> b -> c'))
      + '    try { } catch { alt { when { c -> d } } }\n' + keep;
    const m = LikeC4Mutator.fromFiles(files(body));
    reject(m, 'to', () => m.moveViewFlowPart('flow', { path: [0, 0] }, [1, 1, 0, 1]));
  });

  it.each([
    { name: 'unresolved target', chain: 'a -> missing -> c', contributes: false, accepted: false },
    { name: 'invalid authored navigation', chain: 'a -> b -> c { navigateTo index }', contributes: true, accepted: false },
    { name: 'valid chain', chain: 'a -> b -> c', contributes: true, accepted: true },
  ])('checks a $name when a branch and a handler become active', async ({ chain, contributes, accepted }) => {
    const active = await observeDynamicFlow(files('    ' + chain + '\n' + keep), 'flow');
    expect(active.edgeEndpoints).toEqual(contributes ? [['a', 'b'], ['b', 'c'], ['d', 'q']] : [['d', 'q']]);
    if (contributes) expect(active.parsed[0]).toMatchObject({ type: 'series' });
    const dest = alt(branch('when', 'Stay', 'c -> d'));
    const dormantBranch = '    try { }\n    catch {\n      alt {\n        when { ' + chain + ' }\n      }\n    }\n';
    const m = LikeC4Mutator.fromFiles(files(dormantBranch + dest + keep));
    expect((await observeDynamicFlow(m.serialize(), 'flow')).edgeEndpoints).toEqual([['c', 'd'], ['d', 'q']]);
    const moveBranch = () => m.moveViewFlowPart('flow', { path: [0, 1, 0, 0] }, [1, 1]);
    const handler = LikeC4Mutator.fromFiles(files('    try { }\n' + tryPart('catch', chain) + tryPart('try', 'c -> d') + keep));
    const moveHandler = () => handler.moveViewFlowPart('flow', { path: [0, 1] }, [1]);
    if (accepted) {
      expect(moveBranch().changedFiles).toEqual([FILE]);
      const result = '    try { }\n' + dest.replace('    }\n', '      when { ' + chain + ' }\n    }\n') + keep;
      assertWritten(m, files(result));
      expect((await observeDynamicFlow(m.serialize(), 'flow')).edgeEndpoints).toEqual([['c', 'd'], ['a', 'b'], ['b', 'c'], ['d', 'q']]);
      expect(moveHandler().changedFiles).toEqual([FILE]);
      assertWritten(handler, files('    try { }\n' + tryPart('try', 'c -> d') + tryPart('catch', chain) + keep));
      expect((await observeDynamicFlow(handler.serialize(), 'flow')).edgeEndpoints).toEqual([['c', 'd'], ['a', 'b'], ['b', 'c'], ['d', 'q']]);
    } else {
      reject(m, 'to', moveBranch);
      reject(handler, 'to', moveHandler);
    }
  });
});

describe('source layout and comment ownership (row 44)', () => {
  it('keeps opener whitespace when the first inline branch touches its neighbour', () => {
    const source = '    alt {   when { a -> b }else { b -> c } }\n';
    const destination = alt(branch('when', 'Stay', 'c -> d'));
    const m = LikeC4Mutator.fromFiles(files(source + destination));
    m.moveViewFlowPart('flow', { path: [0, 0] }, [1, 1]);
    assertWritten(m, files('    alt {   else { b -> c } }\n'
      + alt(branch('when', 'Stay', 'c -> d') + '      when { a -> b }\n')));
  });

  it('takes all trailing whitespace of a later inline handler before the next handler', () => {
    const before = '    try { a -> b } catch { b -> c } \t  finally { c -> a }\n    try { d -> q }\n';
    const m = LikeC4Mutator.fromFiles(files(before));
    m.moveViewFlowPart('flow', { path: [0, 1] }, [1]);
    assertWritten(m, files('    try { a -> b } finally { c -> a }\n    try { d -> q }\n    catch { b -> c }\n'));
  });

  it('retains CRLF and trailing spaces after cutting an inline handler at line end', () => {
    const m = LikeC4Mutator.fromFiles(files('    try { a -> b } catch { b -> c }  \n    try { d -> q }\n', '\r\n'));
    m.moveViewFlowPart('flow', { path: [0, 1] }, [1]);
    assertWritten(m, files('    try { a -> b }  \n    try { d -> q }\n    catch { b -> c }\n', '\r\n'));
  });

  it('takes the leading separator when a later inline handler has no trailing space', () => {
    const before = "    try { a -> b }  catch { b -> c }finally { c -> a }\n    try { d -> q }\n";
    const m = LikeC4Mutator.fromFiles(files(before));
    m.moveViewFlowPart('flow', { path: [0, 1] }, [1]);
    assertWritten(m, files('    try { a -> b }finally { c -> a }\n    try { d -> q }\n    catch { b -> c }\n'));
  });

  it('splits an inline destination before the following statement and consumes its full separator', () => {
    const m = LikeC4Mutator.fromFiles(files('    try { a -> b }\n    finally { b -> c }\n    try { d -> q } \t  a -> q\n'));
    expect(m.moveViewFlowPart('flow', { path: [0, 1] }, [1])).toEqual({ changedFiles: [FILE] });
    assertWritten(m, files('    try { a -> b }\n    try { d -> q }\n    finally { b -> c }\n    a -> q\n'));
  });

  it('appends after the existing handler comment, leaving the next statement in place', () => {
    const before = '    try { a -> b }\n    finally { b -> c }\n    try { d -> q }    // destination comment\n    a -> q\n';
    const m = LikeC4Mutator.fromFiles(files(before));
    m.moveViewFlowPart('flow', { path: [0, 1] }, [1]);
    assertWritten(m, files('    try { a -> b }\n    try { d -> q }    // destination comment\n    finally { b -> c }\n    a -> q\n'));
  });

  it('splits the entire separator before an inline finally and preserves the mixed catch text', () => {
    const marked = (body: string) => {
      const source = files(body, '\r\n');
      source[FILE] = source[FILE].replace('MOVED', '    catch {\n      b -> c\r\n    }');
      return source;
    };
    const m = LikeC4Mutator.fromFiles(marked('    try { a -> b }\nMOVED\n    try { d -> q } \t  finally { q -> d }\n'));
    m.moveViewFlowPart('flow', { path: [0, 1] }, [1]);
    assertWritten(m, marked('    try { a -> b }\n    try { d -> q }\nMOVED\n    finally { q -> d }\n'));
  });

  it('copies owned comments out of an emptied container and preserves a remaining part’s comments', () => {
    const source = '    alt {\n      // Removed with the container\n\n      // Move with branch\n'
      + "      when 'Move' { a -> b } // branch tail\n    }\n";
    const destination = '    alt {\n      // Stays with destination branch\n      else { c -> d }\n    }\n';
    const m = LikeC4Mutator.fromFiles(files(source + destination));
    expect(m.moveViewFlowPart('flow', { path: [0, 0] }, [1, 0])).toEqual({
      changedFiles: [FILE], implicitFlowRemovals: [{ kind: 'alt', view: 'flow', path: [0] }],
    });
    assertWritten(m, files('    alt {\n      // Move with branch\n      when \'Move\' { a -> b } // branch tail\n'
      + '      // Stays with destination branch\n      else { c -> d }\n    }\n'));
  });

  it('cuts the first inline branch and leaves the original separator after the alt opener', () => {
    const source = "    alt { when 'Move' { a -> b } else { b -> c } }\n";
    const dest = alt(branch('when', 'Stay', 'c -> d'));
    const m = LikeC4Mutator.fromFiles(files(source + dest));
    m.moveViewFlowPart('flow', { path: [0, 0] }, [1, 1]);
    assertWritten(m, files("    alt { else { b -> c } }\n" + alt(branch('when', 'Stay', 'c -> d') + branch('when', 'Move', 'a -> b'))));
  });

  it.each([['LF', '\n'], ['CRLF', '\r\n']] as const)('separates an inline catch and its trailing comment in %s', (_encoding, eol) => {
    const first = '    try { a -> b } catch { b -> c } // moved comment\n    finally { c -> a }\n';
    const second = "    try { c -> d } finally 'Keep' { d -> q } // neighbour\n";
    const m = LikeC4Mutator.fromFiles(files(first + second, eol));
    m.moveViewFlowPart('flow', { path: [0, 1] }, [1]);
    assertWritten(m, files('    try { a -> b }\n    finally { c -> a }\n'
      + "    try { c -> d }\n    catch { b -> c } // moved comment\n    finally 'Keep' { d -> q } // neighbour\n", eol));
  });

  it('leaves the block comment between inline parts where it was', () => {
    const m = LikeC4Mutator.fromFiles(files('    try { a -> b } catch { b -> c } /* keep */ finally { c -> a }\n'
      + '    try { d -> q }\n'));
    m.moveViewFlowPart('flow', { path: [0, 1] }, [1]);
    assertWritten(m, files('    try { a -> b } /* keep */ finally { c -> a }\n    try { d -> q }\n    catch { b -> c }\n'));
  });

  it('reindents a branch without changing mixed line endings in its body, comments or literal', () => {
    const literal = "'''\r\n            first\n\tsecond\r\n          '''";
    const withPart = (body: string, part: string) => {
      const result = files(body, '\r\n');
      result[FILE] = result[FILE].replace('PART', () => part);
      return result;
    };
    const dest = '    opt {\n      alt {\n        when { d -> q }\n      }\n    }\n';
    const part = "      // first owned\n      // second owned\r\n      when 'Move' {\n        a -> b {\r\n          title " + literal
      + '\n        }\n      } // owned tail';
    const moved = "        // first owned\n        // second owned\r\n        when 'Move' {\n          a -> b {\r\n            title " + literal
      + '\n          }\n        } // owned tail';
    const m = LikeC4Mutator.fromFiles(withPart('    alt {\nPART\n      else { c -> d }\n    }\n' + dest, part));
    m.moveViewFlowPart('flow', { path: [0, 0] }, [1, 0, 1]);
    assertWritten(m, withPart('    alt {\n      else { c -> d }\n    }\n'
      + dest.replace('      }\n', 'PART\n      }\n'), moved));
  });
});

describe('reference pairing uses the written span of a handler (row 45)', SLOW, () => {
  it('preserves the catch spelling and its distinct physical bindings in both shared projections', async () => {
    const file = 'app/flow.c4';
    const shared = 'shared/flow.c4';
    const primary = tryPart('try', 'start -> finish');
    const caught = tryPart('catch', 'start -> finish { navigateTo later }');
    const second = tryPart('try', 'finish -> start');
    const view = (id: string, body: string) => `views {\n  dynamic view ${id} {\n${body}  }\n}\n`;
    const declarations = SPEC + 'model { start = service finish = service spare = service }\n'
      + 'views { dynamic view later { finish -> start } }\n';
    const before: Record<string, string> = {
      [file]: view('flow', primary + caught + second),
      [shared]: view('sharedFlow', primary + caught + second),
      'app/model.c4': declarations,
      'reader/model.c4': '// independent declarations\n' + declarations,
    };
    const after = { ...before, [file]: view('flow', primary + second + caught) };
    const app = { name: 'app', include: { paths: ['../shared'] } };
    const reader = { name: 'reader', include: { paths: ['../shared'] } };
    const configs = {
      'app/likec4.config.json': JSON.stringify(app),
      'reader/likec4.config.json': JSON.stringify(reader),
    };
    const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: before, configs });
    const m = workspace.bind('app');
    for (const config of [app, reader]) {
      const projection = workspace.bind(config.name);
      expect(projection.getView('sharedFlow')).toMatchObject({ file: shared });
      reject(projection, 'id', () => projection.moveViewFlowPart('sharedFlow', { path: [0, 1] }, [1]));
    }
    expect(m.moveViewFlowPart('flow', { path: [0, 1] }, [1])).toEqual({ changedFiles: [file] });
    expect(m.serialize()).toEqual(after);

    const sharedAfter: Record<string, string> = { ...after, [shared]: view('sharedFlow', primary + second + caught) };
    for (const config of [app, reader]) {
      const model = `${config.name}/model.c4`;
      for (const source of [before, sharedAfter]) {
        const offset = source[shared].indexOf(caught);
        const refs = await linkedCatalogueReferences({ [shared]: source[shared], [model]: source[model] }, {
          declarationLocations: true, viewDeclarationLocations: true,
          configuredProjects: [{ root: config.name, config, members: [shared, model] }],
        });
        expect(refs.filter((ref) => ref.file === shared && ref.offset >= offset && ref.offset < offset + caught.length))
          .toMatchObject([
            ...['start', 'finish'].map((name) => ({ role: 'step-endpoint', text: name, offset: offset + caught.indexOf(name),
              target: { model: name }, declaration: { file: model, offset: source[model].indexOf(`${name} = service`) } })),
            { role: 'navigate-to', text: 'later', offset: offset + caught.indexOf('later'), target: { view: 'later' },
              declaration: { file: model, offset: source[model].indexOf('dynamic view later') } },
          ]);
      }
    }
    const model = 'reader/model.c4';
    const changed = sharedAfter[shared].replace(caught, caught.replace('finish', 'spare'));
    const refs = await linkedCatalogueReferences({ [shared]: changed, [model]: sharedAfter[model] }, {
      declarationLocations: true,
      configuredProjects: [{ root: 'reader', config: reader, members: [shared, model] }],
    });
    expect(refs.filter((ref) => ref.file === shared && ref.text === 'spare')).toMatchObject([
      { role: 'step-endpoint', offset: changed.indexOf('spare'), target: { model: 'spare' },
        declaration: { file: model, offset: sharedAfter[model].indexOf('spare = service') } },
    ]);
  });

  it('carries the intended references past same-spelling and differently bound neighbours in two projects', async () => {
    const declaration = 'app/model.c4';
    const targetViews = 'app/other-views.c4';
    const file = 'app/flow.c4';
    const first = tryPart('try', 'a -> q');
    const caught = tryPart('catch', 'b -[http]-> c { navigateTo later }');
    const closed = tryPart('finally', 'b .rpc d { navigateTo next }');
    const second = tryPart('try', 'q -> a');
    const final = tryPart('finally', 'b .http c { navigateTo later }');
    const before = {
      [declaration]: SPEC + MODEL,
      [targetViews]: 'views {\n' + OTHER + '}\n',
      [file]: 'views {\n  dynamic view flow {\n' + first + caught + closed + second + final + '  }\n}\n',
    };
    const after = { ...before,
      [file]: 'views {\n  dynamic view flow {\n' + first + closed + second + caught + final + '  }\n}\n',
    };
    const configs = {
      'app/likec4.config.json': '{"name":"app"}',
      'reader/likec4.config.json': '{"name":"reader","include":{"paths":["../app"]}}',
    };
    const m = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: before, configs })).bind('app');
    expect(m.moveViewFlowPart('flow', { path: [0, 1] }, [1])).toEqual({ changedFiles: [file] });
    expect(m.serialize()).toEqual(after);
    const literal = (await LikeC4Workspace.fromFiles({ rootName: 'workspace', files: after, configs })).bind('app');
    expect(m.getView('flow')).toEqual(literal.getView('flow'));
    expect(m.getView('flow')!.steps).toMatchObject([
      { flow: { parts: [{ keyword: 'try' }, { keyword: 'finally' }] } },
      { flow: { parts: [{ keyword: 'try' }, { keyword: 'catch', path: [1, 1] }, { keyword: 'finally', path: [1, 2] }] } },
    ]);
    const expectedRefs = (text: string) => Array.from(text.matchAll(/\b(a|b|c|d|q|later|next)\b/g), ({ 0: spelling, index }) => ({
      text: spelling, offset: index,
      ...((spelling === 'later' || spelling === 'next') ? { role: 'navigate-to', target: { view: spelling },
        declaration: { file: targetViews, offset: before[targetViews].indexOf(`dynamic view ${spelling}`) } }
        : { role: 'step-endpoint', target: { model: spelling },
          declaration: { file: declaration, offset: SPEC.length + MODEL.indexOf(spelling + ' = service') } }),
    }));
    for (const project of ['app', 'reader']) {
      const config = project === 'reader' ? { name: project, include: { paths: ['../app'] } } : { name: project };
      const configuredProjects = [{ root: project, config, members: [declaration, targetViews, file] }];
      for (const source of [before, after]) {
        const refs = await linkedCatalogueReferences(source, {
          declarationLocations: true, viewDeclarationLocations: true, configuredProjects,
        });
        expect(refs.filter((ref) => ref.file === file)).toMatchObject(expectedRefs(source[file]));
        const kinds = await linkedKindReferences(source, { configuredProjects, declarationLocations: true });
        expect(kinds.filter((ref) => ref.file === file && ref.kindType === 'relationship')).toMatchObject(
          Array.from(source[file].matchAll(/([.\[])(http|rpc)\b/g), ({ 2: name, index }) => ({
            target: name, offset: index + 1, place: { construct: 'connector', context: 'step' },
            declaration: { file: declaration, offset: SPEC.indexOf(name) },
          })),
        );
        const views = await parsedViews(source, undefined, configuredProjects);
        expect(views.filter(({ view }) => ['later', 'next'].includes(view.id)).map(({ file }) => file))
          .toEqual([targetViews, targetViews]);
      }
    }
  });
});

describe('view, source and destination rejections (row 46)', SLOW, () => {
  const alternatives = alt(branch('when', 'First', 'a -> b') + branch('else', 'Second', 'b -> c'));
  const primary = tryPart('try', 'c -> d');
  const handler = tryPart('catch', 'd -> a');
  const more = tryPart('try', 'q -> d') + tryPart('catch', 'd -> q');
  const before = files(alternatives + primary + handler + more + keep);

  it.each([
    [{ path: [0, 0], text: 2 }, [0, 2], 'from.text', 'expected a string'],
    [{ path: [1, 0] }, [0, 2], 'from', 'expected a complete branch or handler'],
    [{ path: [0, 0] }, [1, 1], 'to', 'expected a branch boundary inside an alt'],
    [{ path: [1, 1] }, [0], 'to', 'expected another try as the handler destination'],
    [{ path: [1, 1] }, [1], 'to', 'expected another try as the handler destination'],
    [{ path: [1, 1] }, [2], 'to', 'the destination already has a catch'],
  ] as const)('reports the precise reason for a rejected part move %#', (source, to, field, detail) => {
    const m = LikeC4Mutator.fromFiles(before);
    reject(m, field, () => m.moveViewFlowPart('flow', { ...source, path: [...source.path] } as ViewFlowAddress, [...to]), detail);
  });

  it('reports a same-file parse refusal on the destination and rolls back the edited text', () => {
    const m = LikeC4Mutator.fromFiles({ ...before, [FILE]: before[FILE] + 'model {' });
    reject(m, 'to', () => m.moveViewFlowPart('flow', { path: [0, 0] }, [0, 2]));
  });

  it.each([
    ['from', null, [0, 2]], ['from.extra', { path: [0, 0], extra: true }, [0, 2]],
    ['from.path', {}, [0, 2]], ['from.path[1]', { path: [0, -1] }, [0, 2]], ['from.text', { path: [0, 0], text: 2 }, [0, 2]],
    ['text', { path: [0, 0], text: 'stale' }, [0, 2]], ['to', { path: [0, 0] }, []], ['to[1]', { path: [0, 0] }, [0, 1.5]],
    ['from', { path: [0] }, [0, 2]], ['from', { path: [0, 8] }, [0, 2]], ['from', { path: [1, 0] }, [0, 2]],
    ['to', { path: [0, 0] }, [2]], ['to', { path: [0, 0] }, [1, 1]], ['to', { path: [0, 0] }, [3, 1]],
    ['to', { path: [1, 1] }, [0, 1]], ['to', { path: [1, 1] }, [3]], ['to', { path: [1, 1] }, [1]],
    ['to', { path: [1, 1] }, [2]], ['to', { path: [1, 1] }, [9]],
  ] as const)('reports %s for source %j, destination %j', (field, source, destination) => {
    const m = LikeC4Mutator.fromFiles(before);
    reject(m, field, () => m.moveViewFlowPart('flow', source as ViewFlowAddress, [...destination]));
  });

  it('rejects loose or incomplete parts and destinations inside moved text', () => {
    const loose = LikeC4Mutator.fromFiles(files('    when { a -> b }\n' + alternatives));
    reject(loose, 'from', () => loose.moveViewFlowPart('flow', { path: [0] }, [1, 0]));
    const nested = LikeC4Mutator.fromFiles(files('    try { a -> b } catch { try { b -> d } }\n' + keep));
    reject(nested, 'to', () => nested.moveViewFlowPart('flow', { path: [0, 1] }, [0, 1, 0]), 'the destination is inside the moved part');
    const recovered = LikeC4Mutator.fromFiles({ [FILE]: SPEC + MODEL
      + 'views {\n  dynamic view flow {\n    try { a -> b } catch { c -> d }\n    try {\n      b -> c\n' });
    reject(recovered, 'to', () => recovered.moveViewFlowPart('flow', { path: [0, 1] }, [1]), 'the destination has no recovered insertion boundary');
    const incomplete = LikeC4Mutator.fromFiles({ [FILE]: SPEC + MODEL
      + 'views {\n  dynamic view flow {\n    alt { when { a -> b }\n    }\n    alt {\n      when { c -> d\n' });
    reject(incomplete, 'from', () => incomplete.moveViewFlowPart('flow', { path: [1, 0] }, [0, 1]));
  });

  it('rejects an unclosed destination alternative and an incomplete source cleanup range', () => {
    const input = (body: string) => ({ [FILE]: SPEC + MODEL + 'views {\n  dynamic view flow {\n' + body });
    const destination = LikeC4Mutator.fromFiles(input(alternatives + '    alt {\n      when { c -> d }\n'));
    reject(destination, 'to', () => destination.moveViewFlowPart('flow', { path: [0, 0] }, [1, 1]),
      'the destination has no recovered insertion boundary');
    const source = LikeC4Mutator.fromFiles(input(alternatives + '    alt {\n      when { q -> d }\n'
      + '      else {\n        alt { when { a -> b } }\n'));
    reject(source, 'from', () => source.moveViewFlowPart('flow', { path: [1, 1, 0, 0] }, [0, 1]), 'no complete source span at [1,1]');
  });

  it('checks view selection before editability and accepts unrelated parse errors', async () => {
    const loaded = LikeC4Mutator.fromFiles({ ...before, 'keep.c4': 'model {' });
    reject(loaded, 'id', () => loaded.moveViewFlowPart('index', { path: [0, 0] }, [0, 2]));
    reject(loaded, 'id', () => loaded.moveViewFlowPart('unknown', { path: [0, 0] }, [0, 2]));
    expect(loaded.moveViewFlowPart('flow', { path: [0, 0] }, [0, 2])).toEqual({ changedFiles: [FILE] });
    expect(loaded.serialize()['keep.c4']).toBe('model {');
    expect(loaded.getView('flow')!.steps?.[0]).toMatchObject({ flow: { parts: [{ keyword: 'else' }, { keyword: 'when' }] } });
    const bound = (await LikeC4Workspace.fromFiles({
      rootName: 'workspace', files: { 'app/m.c4': SPEC + MODEL, 'shared/v.c4': views(alternatives) },
      configs: { 'app/likec4.config.json': '{"name":"app","include":{"paths":["../shared"]}}' },
    })).bind('app');
    reject(bound, 'id', () => bound.moveViewFlowPart('flow', { path: [] }, []));
  });
});

describe('released operations on a moved part (row 47)', () => {
  it('retitles and removes the relocated branch with the released cleanup result', () => {
    const source = alt(branch('when', 'Move', 'a -> b'));
    const destination = alt(branch('else', 'Stay', 'c -> d'));
    const m = LikeC4Mutator.fromFiles(files(source + destination));
    m.moveViewFlowPart('flow', { path: [0, 0] }, [1, 1]);
    const manual = LikeC4Mutator.fromFiles(files(alt(branch('else', 'Stay', 'c -> d') + branch('when', 'Move', 'a -> b'))));
    const address = { path: [0, 1], text: "when 'Move' { a -> b }" };
    expect(m.getView('flow')!.steps?.[0]).toMatchObject({
      flow: { parts: [{ keyword: 'else' }, { path: address.path, text: address.text }] },
    });
    const titled = "when 'Renamed' { a -> b }";
    for (const current of [m, manual]) {
      expect(current.updateViewFlowPart('flow', address, { title: 'Renamed' })).toEqual({ changedFiles: [FILE] });
      expect(current.getView('flow')!.steps?.[0]).toMatchObject({ flow: { parts: [{ keyword: 'else' }, { text: titled }] } });
      expect(current.removeViewFlowPart('flow', { ...address, text: titled })).toEqual({ changedFiles: [FILE] });
      assertWritten(current, files(destination));
    }
  });
});
