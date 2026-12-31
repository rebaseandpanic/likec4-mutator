/**
 * The rules of a view and their structured predicates (US-2, US-3), read by
 * the rule builder of `src/query/view-query.ts`.
 *
 * Expected values come from LikeC4 1.60.0's own parse of the same files
 * (`parsedViews`, compared through `expectRulesAgreeWithLikeC4`), its linker
 * (`linkedViewReferences`), its diagnostics, and from the input text itself
 * (ranges, source text, written forms).
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AstUtils, type AstNode } from 'langium';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { C4Parser } from '../../src/parser/parser.js';
import { DeploymentIndex } from '../../src/query/deployment-index.js';
import { toSourceRange } from '../../src/query/source-range.js';
import type { ViewPredicateItem, ViewRuleInfo } from '../../src/query/types.js';
import { ViewIndex } from '../../src/query/view-index.js';
import { buildViewRules } from '../../src/query/view-query.js';
import { ViewReferenceResolver } from '../../src/query/view-resolver.js';
import { WorkspaceIndex } from '../../src/query/workspace-index.js';
import {
  buildLikeC4Model,
  computedViews,
  expectGlobalsAgreeWithLikeC4,
  expectRulesAgreeWithLikeC4,
  expectValidLikeC4,
  linkedViewReferences,
  parsedViews,
  type ReportedViewRules,
} from '../helpers/likec4-model.js';

const FIXTURES = ['views-catalog', 'views-flows'] as const;

it('Predicate text forms and effective description', { timeout: 120_000 }, async () => {
  const files = {
    'm.c4': `specification { element service deploymentNode vm }
model { a = service b = service a -> b 'Base' }
deployment { vm host { first = instanceOf a } }
views {
  view landscape { include b }
  view globalView { include b }
  dynamic view flowView { a -> b }
  deployment view placement { include * }
}\n`,
  };
  const m = LikeC4Mutator.fromFiles(files);
  const element = (last: 'description' | 'summary' | 'plain') => {
    const summary = "  summary '''**Rich summary**'''";
    const description = "  description 'Plain description'";
    const order = last === 'description' ? [summary, description] : last === 'summary' ? [description, summary] : ["  summary 'Restored summary'"];
    return {
      kind: 'include' as const,
      expression: ["a with {", "  title 'Display A'", ...order, "  technology '''Go'''", "  notes '''**Element notes**'''", "  notation 'Element legend'", "}"].join('\n'),
    };
  };
  const relationship = {
    kind: 'include' as const,
    expression: `a -> b with {
  title '''Custom relationship'''
  description '''**Relationship description**'''
  technology 'HTTP'
  notes 'Plain relation notes'
  notation '''Relationship legend'''
}`,
  };
  m.addViewRule('landscape', element('description'));
  m.addViewRule('landscape', relationship);
  m.addGlobalPredicateGroup('both', [element('description'), relationship]);
  m.addGlobalDynamicPredicateGroup('dynamicCustom', [element('description')]);
  m.addViewRule('globalView', { kind: 'globalPredicate', name: 'both' });
  m.addViewRule('flowView', { kind: 'globalPredicate', name: 'dynamicCustom' });

  const get = (index: number) => m.getView('landscape')!.rules[index]!.items![0]!.with;
  expect(get(1)).toMatchObject({ title: 'Display A', description: { txt: 'Plain description' }, technology: 'Go', notes: { md: '**Element notes**' }, notation: 'Element legend' });
  expect(get(2)).toMatchObject({ title: 'Custom relationship', description: { md: '**Relationship description**' }, technology: 'HTTP', notes: { txt: 'Plain relation notes' }, notation: 'Relationship legend' });
  const ast = new C4Parser().parse(m.serialize()['m.c4']!);
  expect(ast.errors).toEqual([]);
  const custom = [...AstUtils.streamAst(ast.ast)].filter((node) => ['CustomElementProperties', 'CustomRelationProperties'].includes(node.$type)) as
    Array<AstNode & { props: Array<{ key: string; value: { markdown?: string; text?: string } }> }>;
  expect(custom).toHaveLength(5);
  for (const [branch, key, sample] of [['markdown', 'notes', '**Element notes**'], ['text', 'notes', 'Plain relation notes'], ['markdown', 'notation', 'Relationship legend']] as const) {
    expect(custom.flatMap(({ props }) => props).some((prop) => prop.key === key && prop.value[branch] === sample)).toBe(true);
  }
  await expectValidLikeC4(m.serialize());
  const initial = await computedViews(m.serialize());
  for (const view of [initial.landscape, initial.globalView, initial.flowView]) {
    expect(view?.nodeDetails.a).toMatchObject({ title: 'Display A', notation: 'Element legend' });
  }
  expect(initial.landscape?.edges).toContainEqual({ source: 'a', target: 'b' });

  m.replaceViewRule('landscape', { path: [1] }, element('summary'));
  m.updateGlobalRule('predicateGroup', 'both', { index: 0 }, element('summary'));
  m.updateGlobalRule('dynamicPredicateGroup', 'dynamicCustom', { index: 0 }, element('summary'));
  expect(get(1)?.description).toEqual({ md: '**Rich summary**' });
  expect(m.getGlobals().predicateGroups[0]?.predicates[0]?.items?.[0]?.with?.description).toEqual({ md: '**Rich summary**' });
  expect(m.getGlobals().dynamicPredicateGroups[0]?.predicates[0]?.items?.[0]?.with?.description).toEqual({ md: '**Rich summary**' });
  await expectRulesAgreeWithLikeC4(libraryRules(m.serialize()), m.serialize());
  await expectGlobalsAgreeWithLikeC4(m.getGlobals(), m.serialize());

  m.replaceViewRule('landscape', { path: [1] }, element('plain'));
  expect(get(1)?.description).toEqual({ txt: 'Restored summary' });
  m.replaceViewRule('landscape', { path: [2] }, { kind: 'include', expression: "a -> b with { description 'Restored detail' }" });
  expect(get(2)?.description).toEqual({ txt: 'Restored detail' });
  const saved = m.serialize();
  expect(() => m.addViewRule('placement', { kind: 'include', expression: "host.first with { description '''Rich''' }" }))
    .toThrow(expect.objectContaining({ name: 'InvalidWriteError', field: 'rule.expression' }));
  expect(m.serialize()).toEqual(saved);
  await expectRulesAgreeWithLikeC4(libraryRules(saved), saved);
});

/** Every `.c4` file of a fixture workspace, keyed by its path relative to the workspace. */
function readWorkspace(name: string): Record<string, string> {
  const root = join(import.meta.dirname, '..', 'fixtures', name);
  const files: Record<string, string> = {};
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir).sort()) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith('.c4')) files[relative(root, path)] = readFileSync(path, 'utf8');
    }
  };
  walk(root);
  return files;
}

/** The library's rules of every view declaration of `files`, in the shape the comparison reads. */
function libraryRules(files: Record<string, string>): Array<ReportedViewRules & { rules: ViewRuleInfo[] }> {
  const parser = new C4Parser();
  const documents = Object.entries(files).map(([file, source]) => ({ file, ast: parser.parse(source).ast }));
  const views = new ViewIndex(documents);
  const resolver = new ViewReferenceResolver(new WorkspaceIndex(documents), new DeploymentIndex(documents), views);
  return views.declarations().map((view) => ({
    id: view.id ?? null,
    type: view.type,
    file: view.file!,
    sourceRange: toSourceRange(view.node.$cstNode),
    inModel: view.body !== undefined,
    rules: buildViewRules(view, resolver),
  }));
}

/** The library's rules of the view `id`. */
function rulesOf(files: Record<string, string>, id: string): ViewRuleInfo[] {
  const view = libraryRules(files).find((v) => v.id === id);
  expect(view, id).toBeDefined();
  return view!.rules;
}

/** `{ offset, end, line, column }` of `text`, found in `source` at or after `from`. */
function rangeOf(source: string, text: string, from = 0): { offset: number; end: number; line: number; column: number } {
  const offset = source.indexOf(text, from);
  expect(offset, text).toBeGreaterThanOrEqual(0);
  const before = source.slice(0, offset);
  const line = before.split('\n').length - 1;
  return { offset, end: offset + text.length, line, column: offset - (before.lastIndexOf('\n') + 1) };
}

/** LikeC4's diagnostics of `files` at `<file>:<line>` (1-based). */
async function diagnosticsAt(files: Record<string, string>, at: string): Promise<string[]> {
  const { diagnostics } = await buildLikeC4Model(files);
  return diagnostics.filter((d) => d.startsWith(`${at}: `)).map((d) => d.slice(at.length + 2));
}

describe('rules equal LikeC4 parsed rules (row 10)', () => {
  it('on both fixtures, every rule equals LikeC4\'s parsed rules', async () => {
    // P: both fixtures are valid and together hold every predicate form and rule kind.
    const parsed: string[] = [];
    const written: string[] = [];
    for (const fixture of FIXTURES) {
      const files = readWorkspace(fixture);
      await expectValidLikeC4(files);
      const views = await parsedViews(files);
      expect(views.length).toBeGreaterThan(0);
      parsed.push(...views.map((v) => JSON.stringify(v.view.rules.slice(v.prepended.length))));
      written.push(...Object.values(files));
    }
    const lc4 = parsed.join('\n');
    const text = written.join('\n');
    const forms: Array<[string, boolean]> = [
      ['wildcard', lc4.includes('{"wildcard":true}')],
      ['reference', lc4.includes('{"ref":{"model"')],
      ['selector .*', lc4.includes('"selector":"children"')],
      ['selector .**', lc4.includes('"selector":"descendants"')],
      ['selector ._', lc4.includes('"selector":"expanded"')],
      ['element.kind =', lc4.includes('"isEqual":true') && lc4.includes('"elementKind"')],
      ['element.kind !=', /"elementKind":"[^"]+","isEqual":false/.test(lc4)],
      ['element.tag =', /"elementTag":"[^"]+","isEqual":true/.test(lc4)],
      ['element.tag !=', /"elementTag":"[^"]+","isEqual":false/.test(lc4)],
      ['direct', lc4.includes('"source":') && lc4.includes('"isBidirectional":false')],
      ['bidirectional', lc4.includes('"isBidirectional":true')],
      ['incoming', lc4.includes('"incoming"')],
      ['outgoing', lc4.includes('"outgoing"')],
      ['in-out', lc4.includes('"inout"')],
      ['relationship kind (bracket)', /-\[\w+\]->/.test(text)],
      ['relationship kind (dot)', /\w \.\w+ \w/.test(text)],
      ['element with', lc4.includes('"custom":')],
      ['relation with', lc4.includes('"customRelation":')],
      ['navigateTo', lc4.includes('"navigateTo"')],
      ['custom color', /"custom":\{"expr":.*?"color":"(brand|accent)"/.test(lc4)],
      ['library icon', lc4.includes('"icon":"tech:')],
      ['where and / or / not', lc4.includes('"and":') && lc4.includes('"or":') && lc4.includes('"not":')],
      ['where tag', lc4.includes('{"tag":{"eq"')],
      ['where kind', lc4.includes('{"kind":{"eq"')],
      ['where metadata key', /"metadata":\{"key":"[^"]+"\}/.test(lc4)],
      ['where metadata value', /"metadata":\{"key":"[^"]+","value"/.test(lc4)],
      ['where participant', lc4.includes('"participant":"source"') && lc4.includes('"participant":"target"')],
      ['operator =', / (tag|kind) = /.test(text)],
      ['operator !=', / (tag|kind) != /.test(text)],
      ['operator is', / (tag|kind) is #?\w/.test(text)],
      ['operator is not', / is not /.test(text)],
      ['autoLayout spacing', lc4.includes('"rankSep"') && lc4.includes('"nodeSep"')],
      ['style', lc4.includes('"style":{')],
      ['group', lc4.includes('"groupRules"')],
      ['rank', lc4.includes('"rank":')],
      ['global predicate', lc4.includes('"predicateId"')],
      ['global style', lc4.includes('"styleId"')],
      ['includeAncestors', lc4.includes('"includeAncestors"')],
    ];
    expect(forms.filter(([, present]) => !present).map(([form]) => form)).toEqual([]);

    for (const fixture of FIXTURES) {
      const files = readWorkspace(fixture);
      const views = libraryRules(files);
      expect(views.some((v) => v.rules.length > 0), fixture).toBe(true);
      await expectRulesAgreeWithLikeC4(views, files);
    }
  });
});

describe('source-only rule fields (row 11)', () => {
  const catalog = readWorkspace('views-catalog');
  const flows = readWorkspace('views-flows');

  it('index, text and range of each rule; both autoLayout rules are listed', () => {
    const source = catalog['views.c4']!;
    const view = source.indexOf('view landscape {');
    const expected = ['include *', 'exclude partner', 'autoLayout LeftRight', 'autoLayout TopBottom 120 60'];
    const rules = rulesOf(catalog, 'landscape');
    expect(rules.map((r) => r.kind)).toEqual(['include', 'exclude', 'autoLayout', 'autoLayout']);
    expect(rules.map((r) => r.index)).toEqual([0, 1, 2, 3]);
    expect(rules.map((r) => r.text)).toEqual(expected);
    expect(rules.map((r) => r.sourceRange)).toEqual(expected.map((text) => rangeOf(source, text, view)));
    expect(rules.map((r) => source.slice(r.sourceRange.offset, r.sourceRange.end))).toEqual(expected);
    expect(rules.slice(2).map((r) => r.autoLayout)).toEqual([
      { direction: 'LeftRight' },
      { direction: 'TopBottom', rankSep: 120, nodeSep: 60 },
    ]);
  });

  it('opaque stage-6 kinds are named', () => {
    const shop = rulesOf(catalog, 'shopView');
    expect(shop.slice(-5).map((r) => [r.kind, r.text.split(/\s*\{/)[0]])).toEqual([
      ['style', 'style shop.orders'],
      ['group', "group 'Core'"],
      ['rank', 'rank same'],
      ['globalPredicate', 'global predicate coreServices'],
      ['globalStyle', 'global style faded'],
    ]);
    expect(rulesOf(catalog, 'runtime').map((r) => r.kind)).toEqual(['include', 'exclude', 'exclude', 'style', 'includeAncestors', 'autoLayout']);
    // Top-level rules: the path is the index (lc4m-15.32.1 row 5, D178).
    for (const rule of [...shop, ...rulesOf(catalog, 'runtime')]) expect(rule.path, rule.text).toEqual([rule.index]);
  });

  it('a dynamic view whose rules and steps interleave lists only its rules', () => {
    const source = flows['flows.c4']!;
    const view = source.indexOf('dynamic view checkout {');
    const starts = [
      'include visitor',
      'include portal.gateway with {',
      'autoLayout LeftRight',
      'style portal.web {',
      'global predicate frontDoor',
      'global style highlight',
      'include portal.worker with {',
      'autoLayout TopBottom',
    ];
    const rules = rulesOf(flows, 'checkout');
    expect(rules.map((r) => r.index)).toEqual(starts.map((_, i) => i));
    expect(rules.map((r) => r.kind)).toEqual(['include', 'include', 'autoLayout', 'style', 'globalPredicate', 'globalStyle', 'include', 'autoLayout']);
    expect(rules.map((r) => r.sourceRange.offset)).toEqual(starts.map((text) => rangeOf(source, text, view).offset));
    for (const rule of rules) expect(source.slice(rule.sourceRange.offset, rule.sourceRange.end)).toBe(rule.text);
    // A step is never a rule: no rule text starts with a step written between them.
    expect(rules.some((r) => /->|<-/.test(r.text.split('\n')[0]!) && r.kind !== 'include')).toBe(false);
  });
});

describe('block-level styles are not the view\'s rules (row 12)', () => {
  it.each([
    { fixture: 'views-catalog', id: 'operations', first: 'include shop.**' },
    { fixture: 'views-flows', id: 'landing', first: 'include *' },
  ])('$fixture: $id', async ({ fixture, id, first }) => {
    const files = readWorkspace(fixture);
    // OP: LikeC4's parsed rules of the view start with the block's style rule.
    const entry = (await parsedViews(files)).find((p) => p.view.id === id)!;
    expect(entry.prepended.length).toBeGreaterThan(0);
    expect(entry.view.rules.slice(0, entry.prepended.length)).toEqual(entry.prepended);
    expect(JSON.stringify(entry.prepended[0])).toContain('"style"');
    const rules = rulesOf(files, id);
    expect(rules[0]!.index).toBe(0);
    expect(rules[0]!.text).toBe(first);
    expect(rules.some((r) => r.kind === 'style')).toBe(false);
  });
});

const SPEC = `specification {
  element system
  element container
  deploymentNode env
  deploymentNode vm
  relationship async
}
`;

const MODEL = `model {
  ext = system 'External'
  app = system 'App' {
    web = container 'Web'
    api = container 'API'
    db = container 'DB'
  }
  app.web -> app.api 'calls'
  app.api -[async]-> ext 'notifies'
}
`;

describe('outgoing bidirectional flag (INV-4 source-only field)', () => {
  // LikeC4's parse keeps no bidirectional flag on an outgoing expression, so
  // the oracle comparison cannot check it: the expected flag comes from the
  // connector written in the input.
  it('`a ->` reads false and `a <->` reads true, through the public reader', () => {
    const files = readWorkspace('views-catalog');
    const items = LikeC4Mutator.fromFiles(files)
      .getView('shopView')!
      .rules.flatMap((r) => r.items ?? [])
      .filter((i) => i.expression.type === 'outgoing');
    const written = items.map((i) => i.text);
    expect(written).toEqual(expect.arrayContaining(['shop.orders ->', 'partner <->']));
    for (const item of items) {
      expect((item.expression as { bidirectional: boolean }).bidirectional, item.text).toBe(/<->\s*$/.test(item.text));
    }
  });

  it.each([
    { written: 'app.web ->', bidirectional: false },
    { written: 'app.web <->', bidirectional: true },
    { written: 'app.web -[async]->', bidirectional: false },
  ])('`$written`', ({ written, bidirectional }) => {
    const source = `${SPEC}${MODEL}views {\n  view v {\n    include ${written}\n  }\n}\n`;
    const [rule] = LikeC4Mutator.fromFiles({ 'a.c4': source }).getView('v')!.rules;
    expect(rule!.items![0]!.expression).toMatchObject({ type: 'outgoing', bidirectional });
  });
});

describe('trailing comma (row 13)', () => {
  it('`include a, b,` reads two items, the rule text keeps the comma', async () => {
    const source = `${SPEC}${MODEL}views {\n  view v {\n    include app.web, app.api,\n  }\n}\n`;
    const files = { 'a.c4': source };
    // OP: LikeC4's parsed include has two items.
    const entry = (await parsedViews(files)).find((p) => p.view.id === 'v')!;
    expect(entry.view.rules).toEqual([{ include: [{ ref: { model: 'app.web' } }, { ref: { model: 'app.api' } }] }]);
    const [rule] = rulesOf(files, 'v');
    expect(rule!.text).toBe('include app.web, app.api,');
    expect(rule!.items!.map((i) => i.text)).toEqual(['app.web', 'app.api']);
    const ruleStart = source.indexOf('include app.web');
    expect(rule!.items!.map((i) => i.sourceRange)).toEqual([rangeOf(source, 'app.web', ruleStart), rangeOf(source, 'app.api', ruleStart)]);
  });
});

describe('D34 constructs are reported as written (row 14)', () => {
  const dynamic = (include: string) => ({
    'a.c4': `${SPEC}${MODEL}views {\n  dynamic view d {\n    app.web -> app.api\n    include ${include}\n  }\n}\n`,
  });

  it('a relation predicate in a dynamic include', async () => {
    const files = dynamic('app.web -> app.api');
    // OP: LikeC4's parsed include omits the item.
    const entry = (await parsedViews(files)).find((p) => p.view.id === 'd')!;
    expect(entry.view.rules).toEqual([{ include: [] }]);
    const [rule] = rulesOf(files, 'd');
    expect(rule!.items!.map((i) => i.expression)).toEqual([
      {
        type: 'direct',
        source: { type: 'element', ref: { text: 'app.web', target: 'app.web' } },
        target: { type: 'element', ref: { text: 'app.api', target: 'app.api' } },
        bidirectional: false,
      },
    ]);
  });

  it.each([
    { name: '`* with { … }`', include: '* with { color red }', expression: { type: 'wildcard' } },
    {
      name: '`element.kind = k with { … }`',
      include: 'element.kind = container with { color red }',
      expression: { type: 'elementKind', operator: '=', kind: 'container' },
    },
  ])('$name in a dynamic include', async ({ include, expression }) => {
    const files = dynamic(include);
    // OP: LikeC4 ignores the item in a dynamic view (it parses it, then warns
    // and leaves it out of the computed view).
    const line = files['a.c4'].split('\n').findIndex((l) => l.includes(`include ${include}`)) + 1;
    expect(await diagnosticsAt(files, `a.c4:${line}`)).toContain('Predicate is ignored, as not supported in dynamic views');
    const [rule] = rulesOf(files, 'd');
    expect(rule!.items).toHaveLength(1);
    expect(rule!.items![0]!.expression).toEqual(expression);
    expect(rule!.items![0]!.with).toEqual({ style: { color: 'red' } });
  });
});

describe('the rule reader uses the view resolver (row 15)', () => {
  const OTHER_API = `model {\n  ops = system 'Ops' {\n    api = container 'Ops API'\n  }\n}\n`;
  const DEPLOYMENT = `deployment {\n  env prod {\n    vm vm1 {\n      instanceOf app.api\n    }\n  }\n}\n`;
  const files = (views: string, extra = '') => ({ 'a.c4': `${SPEC}${MODEL}${extra}views {\n${views}\n}\n` });
  /** The first predicate item of the first rule of `id`. */
  const firstItem = (input: Record<string, string>, id: string): ViewPredicateItem => rulesOf(input, id)[0]!.items![0]!;

  it('`include api` under `view of app`, ambiguous in the document → app.api', async () => {
    const input = files('view v of app {\n include api\n}', OTHER_API);
    const linked = (await linkedViewReferences(input)).find((r) => r.role === 'rule' && r.text === 'api')!;
    expect(linked.target).toEqual({ model: 'app.api' });
    expect(firstItem(input, 'v').expression).toEqual({ type: 'element', ref: { text: 'api', target: 'app.api' } });
  });

  it('the same text in a view without `of` → unresolved', async () => {
    const input = files('view v {\n include api\n}', OTHER_API);
    const linked = (await linkedViewReferences(input)).find((r) => r.role === 'rule' && r.text === 'api')!;
    expect(linked.target).toBeNull();
    expect(firstItem(input, 'v').expression).toEqual({ type: 'element', ref: { text: 'api', target: null } });
  });

  it('a deployment view: a node and an instance in the LinkedTarget shape', async () => {
    const input = files('deployment view v {\n include prod.vm1, prod.vm1.api\n}', DEPLOYMENT);
    const linked = (await linkedViewReferences(input)).filter((r) => r.role === 'rule').map((r) => r.target);
    expect(linked).toEqual([{ deployment: 'prod.vm1' }, { deployment: 'prod.vm1.api' }]);
    expect(rulesOf(input, 'v')[0]!.items!.map((i) => i.expression)).toEqual([
      { type: 'element', ref: { text: 'prod.vm1', target: { deployment: 'prod.vm1' } } },
      { type: 'element', ref: { text: 'prod.vm1.api', target: { deployment: 'prod.vm1.api' } } },
    ]);
  });

  it('a relation `with { navigateTo }` to an element view → unresolved', async () => {
    const input = files('view t {\n include *\n}\nview v {\n include app.web -> app.api with { navigateTo t }\n}');
    const linked = (await linkedViewReferences(input)).find((r) => r.role === 'relationWithNavigateTo')!;
    expect(linked.target).toBeNull();
    expect(firstItem(input, 'v').with).toEqual({ navigateTo: { text: 't', target: null } });
  });
});

// ---------------------------------------------------------------------------
// Items the parser recovers without an operand (lc4m-61, rows 2–7)
// ---------------------------------------------------------------------------

describe('items recovered without an operand (lc4m-61)', () => {
  const HEAD = `specification {
  element system
  deploymentNode node
  relationship calls
  tag a
  tag b
}
model {
  s = system
  q = system
  s -[calls]-> q
}
deployment {
  node n1
}
views {
`;
  const files = (view: string): Record<string, string> => ({ 'm.c4': `${HEAD}${view}\n}\n` });

  type Content = Omit<ViewPredicateItem, 'text' | 'sourceRange'>;
  const EMPTY = { type: 'element' as const, ref: { text: '', target: null } };
  const INCOMING: Content = { expression: { type: 'incoming', target: EMPTY } };
  const IN_OUT: Content = { expression: { type: 'inOut', element: EMPTY } };
  const WILDCARD: Content = { expression: { type: 'wildcard' } };
  const element = (name: string): Content => ({ expression: { type: 'element', ref: { text: name, target: name } } });
  const A = { field: 'tag' as const, operator: 'is' as const, value: 'a' };
  const B = { field: 'tag' as const, operator: 'is' as const, value: 'b' };
  const CALLS = { field: 'kind' as const, operator: 'is' as const, value: 'calls' };
  const TITLE = { title: 'x' };

  /**
   * The rule `text` at `path`, found in the file of `view` at or after
   * `from`, with its items as [source text, content] in source order.
   */
  function expectedRule(
    view: string,
    kind: 'include' | 'exclude',
    path: number[],
    text: string,
    items: Array<[string, Content]>,
    from = text,
  ): ViewRuleInfo {
    const source = files(view)['m.c4']!;
    const sourceRange = rangeOf(source, text, source.indexOf(from, HEAD.length));
    let cursor = sourceRange.offset + kind.length;
    return {
      index: path.at(-1)!,
      path,
      kind,
      text,
      sourceRange,
      items: items.map(([itemText, content]) => {
        const range = rangeOf(source, itemText, cursor);
        cursor = range.end;
        return { text: itemText, sourceRange: range, ...content };
      }),
    };
  }

  /** The rule at `path` of the view `v`. */
  function ruleAt(view: string, path: number[]): ViewRuleInfo {
    let rules = rulesOf(files(view), 'v');
    for (const index of path.slice(0, -1)) {
      expect(rules.length, `group ${index}`).toBeGreaterThan(index);
      rules = rules[index]!.rules!;
    }
    expect(rules).toHaveLength(path.at(-1)! + 1);
    return rules[path.at(-1)!]!;
  }

  const n1: Content = { expression: { type: 'element', ref: { text: 'n1', target: { deployment: 'n1' } } } };
  const PLACES: Array<{ place: string; kinds: Array<'include' | 'exclude'>; path: number[]; neighbour: [string, Content]; view: (rule: string) => string }> = [
    { place: 'an element view', kinds: ['include', 'exclude'], path: [0], neighbour: ['s', element('s')], view: (rule) => `  view v {\n    ${rule}\n  }` },
    {
      place: 'a group', kinds: ['include', 'exclude'], path: [0, 0], neighbour: ['s', element('s')],
      view: (rule) => `  view v {\n    group 'G' {\n      ${rule}\n    }\n  }`,
    },
    {
      place: 'a group in a group', kinds: ['include', 'exclude'], path: [0, 0, 0], neighbour: ['s', element('s')],
      view: (rule) => `  view v {\n    group 'G' {\n      group {\n        ${rule}\n      }\n    }\n  }`,
    },
    // The step comes first: directly before a step, `->` would take the step's source.
    { place: 'a dynamic view', kinds: ['include'], path: [0], neighbour: ['q', element('q')], view: (rule) => `  dynamic view v {\n    s -> q\n    ${rule}\n  }` },
    { place: 'a deployment view', kinds: ['include', 'exclude'], path: [0], neighbour: ['n1', n1], view: (rule) => `  deployment view v {\n    ${rule}\n  }` },
  ];
  const FORMS: Array<[string, Content]> = [['->', INCOMING], ['-> ->', IN_OUT]];

  it.each(
    PLACES.flatMap(({ kinds, ...place }) => kinds.flatMap((kind) => FORMS.map(([form, content]) => ({ ...place, kind, form, content })))),
  )('row 2: `$kind $form` in $place, alone and first in a list', ({ kind, form, content, path, neighbour, view }) => {
    const alone = view(`${kind} ${form}`);
    expect(ruleAt(alone, path)).toStrictEqual(expectedRule(alone, kind, path, `${kind} ${form}`, [[form, content]]));
    const text = `${kind} ${form}, ${neighbour[0]}`;
    const list = view(text);
    expect(ruleAt(list, path)).toStrictEqual(expectedRule(list, kind, path, text, [[form, content], neighbour]));
  });

  const VIEW_TYPES = PLACES.filter(({ path }) => path.length === 1);

  const TAILS: Array<[string, Omit<Content, 'expression'>]> = [
    [' where kind is calls', { where: CALLS }],
    [' where', {}],
    [" with { title 'x' }", { with: TITLE }],
    [' with { }', { with: {} }],
    [' with', { with: {} }],
    [" where kind is calls with { title 'x' }", { where: CALLS, with: TITLE }],
  ];

  it.each(
    VIEW_TYPES.flatMap(({ place, view }) => FORMS.flatMap(([form, content]) => TAILS.map(([tail, rest]) => ({ place, view, item: `${form}${tail}`, content: { ...content, ...rest } })))),
  )('row 3: `$item` in $place keeps its recovered tail', ({ view, item, content }) => {
    const source = view(`include ${item}`);
    expect(ruleAt(source, [0])).toStrictEqual(expectedRule(source, 'include', [0], `include ${item}`, [[item, content]]));
  });

  const CONDITIONS: Array<[string, Omit<Content, 'expression'>]> = [
    ['not', {}],
    ['(not)', {}],
    ['not not', {}],
    ['not (not)', {}],
    ['(not) and tag is #a', { where: { and: [A] } }],
    ['(not) or tag is #a', { where: { or: [A] } }],
    ['((not) and tag is #a) and tag is #b', { where: { and: [A, B] } }],
    ['((not) or tag is #a) or tag is #b', { where: { or: [A, B] } }],
    ['((not) or tag is #a) and tag is #b', { where: { and: [{ or: [A] }, B] } }],
    ['not ((not) and tag is #a)', { where: { not: { and: [A] } } }],
    ['((not) or tag is #a) and not tag is #b', { where: { and: [{ or: [A] }, { not: B }] } }],
    ["not with { title 'x' }", { with: TITLE }],
    ["(not) and tag is #a with { title 'x' }", { where: { and: [A] }, with: TITLE }],
  ];
  const [ELEMENT_VIEW, ...OTHER_VIEWS] = VIEW_TYPES;

  it.each([
    ...CONDITIONS.map(([condition, rest]) => ({ ...ELEMENT_VIEW!, condition, rest })),
    ...OTHER_VIEWS.flatMap((type) => CONDITIONS.filter(([condition]) => condition === 'not' || condition === '(not) and tag is #a').map(([condition, rest]) => ({ ...type, condition, rest }))),
  ])('row 4: `* where $condition` in $place leaves the empty `not` out', ({ view, condition, rest }) => {
    const item = `* where ${condition}`;
    const source = view(`include ${item}`);
    expect(ruleAt(source, [0])).toStrictEqual(expectedRule(source, 'include', [0], `include ${item}`, [[item, { ...WILDCARD, ...rest }]]));
  });

  // What the parser cuts is not read: these forms are recorded, not promised.
  it.each<[string, string, Content]>([
    ['* where tag is #a and not', '* where tag is #a', { ...WILDCARD, where: A }],
    ['* where (tag is #a and not) and tag is #b', '* where (tag is #a', { ...WILDCARD, where: A }],
    ['* where (tag is #a or not) and tag is #b', '* where (tag is #a', { ...WILDCARD, where: A }],
    [
      's -> q where not',
      's -> q where',
      {
        expression: {
          type: 'direct',
          source: { type: 'element', ref: { text: 's', target: 's' } },
          target: { type: 'element', ref: { text: 'q', target: 'q' } },
          bidirectional: false,
        },
      },
    ],
    ["-> where (not) and kind is calls with { title 'x' }", '-> where', INCOMING],
  ])('row 5: the parser cuts `%s` to `%s`', (written, recovered, content) => {
    const source = `  view v {\n    include ${written}\n  }`;
    const [rule] = rulesOf(files(source), 'v');
    expect(rule!.items).toStrictEqual(expectedRule(source, 'include', [0], `include ${recovered}`, [[recovered, content]]).items);
  });

  it('row 6: valid neighbours keep their place and content, in the view and in groups', () => {
    const view = `  view v {
    include q
    group 'G' {
      include s where tag is #a with { title 'S' }
      include * where not, s where tag is #b with { title 'T' }
      exclude -> , q
      group {
        include -> ->
        exclude s, * where (not) and tag is #a, q
        include q
      }
    }
    exclude s
    style q { color red }
    exclude ->,, q,
    include ->, * where not, s
    include s
  }`;
    const source = files(view)['m.c4']!;
    const s = element('s');
    const q = element('q');
    const rules = rulesOf(files(view), 'v');
    expect(rules.map((r) => r.kind)).toEqual(['include', 'group', 'exclude', 'style', 'exclude', 'include', 'include']);
    const [first, group, exclude, style, gaps, several, last] = rules;
    expect(first).toStrictEqual(expectedRule(view, 'include', [0], 'include q', [['q', q]]));
    expect(exclude).toStrictEqual(expectedRule(view, 'exclude', [2], 'exclude s', [['s', s]], 'exclude s\n'));
    expect(style).toStrictEqual({
      index: 3,
      path: [3],
      kind: 'style',
      text: 'style q { color red }',
      sourceRange: rangeOf(source, 'style q { color red }'),
      targets: [{ text: 'q', sourceRange: rangeOf(source, 'q', source.indexOf('style q') + 'style '.length), ...q }],
      style: { color: 'red' },
    });
    expect(gaps).toStrictEqual(expectedRule(view, 'exclude', [4], 'exclude ->,, q,', [['->', INCOMING], ['q', q]]));
    expect(several).toStrictEqual(
      expectedRule(view, 'include', [5], 'include ->, * where not, s', [['->', INCOMING], ['* where not', WILDCARD], ['s', s]]),
    );
    expect(last).toStrictEqual(expectedRule(view, 'include', [6], 'include s', [['s', s]], 'include s\n'));

    const groupText = view.slice(view.indexOf("group 'G'"), view.indexOf('    exclude s\n')).trimEnd();
    expect([group!.index, group!.path, group!.title, group!.text, group!.sourceRange]).toEqual([1, [1], 'G', groupText, rangeOf(source, groupText)]);
    expect(group!.rules).toHaveLength(4);
    const inner = group!.rules![3]!;
    expect(group!.rules!.slice(0, 3)).toStrictEqual([
      expectedRule(view, 'include', [1, 0], "include s where tag is #a with { title 'S' }", [
        ["s where tag is #a with { title 'S' }", { ...s, where: A, with: { title: 'S' } }],
      ]),
      expectedRule(view, 'include', [1, 1], "include * where not, s where tag is #b with { title 'T' }", [
        ['* where not', WILDCARD],
        ["s where tag is #b with { title 'T' }", { ...s, where: B, with: { title: 'T' } }],
      ]),
      expectedRule(view, 'exclude', [1, 2], 'exclude -> , q', [['->', INCOMING], ['q', q]]),
    ]);

    const innerText = groupText.slice(groupText.indexOf('group {'), groupText.lastIndexOf('}')).trimEnd();
    expect([inner.kind, inner.index, inner.path, inner.text, inner.sourceRange]).toEqual(['group', 3, [1, 3], innerText, rangeOf(source, innerText)]);
    expect(inner.rules).toStrictEqual([
      expectedRule(view, 'include', [1, 3, 0], 'include -> ->', [['-> ->', IN_OUT]]),
      expectedRule(view, 'exclude', [1, 3, 1], 'exclude s, * where (not) and tag is #a, q', [
        ['s', s],
        ['* where (not) and tag is #a', { ...WILDCARD, where: { and: [A] } }],
        ['q', q],
      ]),
      expectedRule(view, 'include', [1, 3, 2], 'include q', [['q', q]], 'include q\n      }'),
    ]);
  });

  it('row 7: a view without an incomplete item reads as before', () => {
    const view = `  view v {
    include -> nope
    include s ->
    include s, * where (
    include * where not and tag is #a
    exclude (
  }`;
    const source = files(view)['m.c4']!;
    // The condition the parser fills in for a missing leaf.
    const PLACEHOLDER = { field: 'metadata' as const, key: '' };
    expect(rulesOf(files(view), 'v')).toStrictEqual([
      expectedRule(view, 'include', [0], 'include -> nope', [
        ['-> nope', { expression: { type: 'incoming', target: { type: 'element', ref: { text: 'nope', target: null } } } }],
      ]),
      expectedRule(view, 'include', [1], 'include s ->', [
        ['s ->', { expression: { type: 'outgoing', source: { type: 'element', ref: { text: 's', target: 's' } }, bidirectional: false } }],
      ]),
      expectedRule(view, 'include', [2], 'include s, * where (', [['s', element('s')], ['* where (', { ...WILDCARD, where: PLACEHOLDER }]]),
      expectedRule(view, 'include', [3], 'include * where not and tag is #a', [
        ['* where not and tag is #a', { ...WILDCARD, where: { not: PLACEHOLDER } }],
      ]),
      { index: 4, path: [4], kind: 'exclude', text: 'exclude', sourceRange: rangeOf(source, 'exclude'), items: [] },
    ]);
  });
});
