import { AstUtils, type AstNode } from 'langium';
import { describe, expect, it } from 'vitest';
import { C4Parser, LikeC4Mutator, type ElementStyle } from '../../src/index.js';
import {
  computedViews,
  expectGlobalsAgreeWithLikeC4,
  expectRulesAgreeWithLikeC4,
  expectValidLikeC4,
  expectViewsBlocksAgreeWithLikeC4,
} from '../helpers/likec4-model.js';

const FILES = {
  'm.c4': `specification {
  element e
  deploymentNode env
}
model {
  a = e
  b = e
  a -> b
}
deployment {
  prod = env {
    api = instanceOf a
  }
}
global {
  predicateGroup logicalGroup {
    include b
  }
  dynamicPredicateGroup flowGroup {
    include b
  }
  styleGroup bundle {
    style a { color amber }
  }
}
views {
  view logical {
    include a, b
  }
  dynamic view flow {
    a -> b
  }
  deployment view deployedView {
    include prod.api
  }
}
views 'Shared' {
  view sharedView {
    include a
  }
}
`,
};

type Sizing = NonNullable<ElementStyle['sizing']>;

function expectRejected(m: LikeC4Mutator, field: string, write: () => unknown): void {
  const before = m.serialize();
  expect(write).toThrow(expect.objectContaining({ name: 'InvalidWriteError', field }));
  expect(m.serialize()).toEqual(before);
}

async function expectComputedSizing(m: LikeC4Mutator, view: string, node: string, sizing: Sizing): Promise<void> {
  const files = m.serialize();
  await expectValidLikeC4(files);
  expect((await computedViews(files))[view]?.nodeDetails[node]?.style.sizing).toBe(sizing);
}

describe('sizing placements', { timeout: 60_000 }, () => {
  it.each([
    { id: 'logical', target: 'a', node: 'a' },
    { id: 'flow', target: 'a', node: 'a' },
    { id: 'deployedView', target: 'prod.api', node: 'prod.api' },
  ])('View rule sizing ($id)', async ({ id, target, node }) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const address = { index: m.getView(id)!.rules.length };
    const assertRule = async (sizing: Sizing) => {
      const read = m.getView(id)!;
      expect(read.rules[address.index]?.text).toContain(`sizing ${sizing}`);
      expect(read.rules[address.index]?.style?.sizing).toBe(sizing);
      await expectRulesAgreeWithLikeC4(m.listViews(), m.serialize());
      await expectComputedSizing(m, id, node, sizing);
    };
    m.addViewRule(id, { kind: 'style', targets: target, style: { sizing: 'fixed' } });
    await assertRule('fixed');
    m.replaceViewRule(id, address, { kind: 'style', targets: target, style: { sizing: 'auto' } });
    await assertRule('auto');
    m.updateViewRule(id, address, { kind: 'style', style: { color: 'red' } });
    await assertRule('auto');
    m.updateViewRule(id, address, { kind: 'style', style: { sizing: 'fixed' } });
    await assertRule('fixed');
    expectRejected(m, 'patch.style.sizing', () =>
      m.updateViewRule(id, address, { kind: 'style', style: { sizing: 'elastic' as never } }),
    );
  });

  it.each(['shared', 'named', 'group'] as const)('Shared and global sizing writes (%s)', async (place) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const shared = { file: 'm.c4', index: 1 };
    const target = place === 'group' ? 'b' : 'a';
    const view = place === 'shared' ? 'sharedView' : 'logical';
    const rule = { kind: 'style', targets: target, style: { sizing: 'fixed' } } as const;
    let update: (style: { sizing?: Sizing | null; color?: string }) => unknown;
    let read: () => ElementStyle | undefined;
    let errorField: string;
    if (place === 'shared') {
      m.addViewsBlockStyle(shared, rule);
      update = (style) => m.updateViewsBlockStyle(shared, { index: 0 }, { kind: 'style', style });
      read = () => m.listViewsBlocks().find((block) => block.index === 1)?.styles[0]?.style;
      errorField = 'patch.style.sizing';
    } else if (place === 'named') {
      m.addGlobalStyle('sized', rule);
      m.addViewRule(view, { kind: 'globalStyle', name: 'sized' });
      update = (style) => m.updateGlobalStyle('sized', { style });
      read = () => m.getGlobals().styles.find((style) => style.name === 'sized')?.style;
      errorField = 'patch.style.sizing';
    } else {
      m.addGlobalRule('styleGroup', 'bundle', rule);
      m.addViewRule(view, { kind: 'globalStyle', name: 'bundle' });
      update = (style) => m.updateGlobalRule('styleGroup', 'bundle', { index: 1 }, { kind: 'style', style });
      read = () => m.getGlobals().styleGroups.find((group) => group.name === 'bundle')?.styles[1]?.style;
      errorField = 'rule.style.sizing';
    }
    const assertStyle = async (sizing: Sizing | undefined) => {
      expect(read()).toBeDefined();
      expect(read()?.sizing).toBe(sizing);
      const files = m.serialize();
      if (place === 'shared') await expectViewsBlocksAgreeWithLikeC4(m.listViewsBlocks(), files);
      else await expectGlobalsAgreeWithLikeC4(m.getGlobals(), files);
      if (sizing === undefined) await expectValidLikeC4(files);
      else await expectComputedSizing(m, view, target, sizing);
    };
    await assertStyle('fixed');
    update({ sizing: 'auto' });
    await assertStyle('auto');
    update({ color: 'red' });
    await assertStyle('auto');
    expect(read()?.color).toBe('red');
    expectRejected(m, errorField, () => update({ sizing: 'elastic' as never }));
    update({ sizing: null });
    await assertStyle(undefined);
    expect(read()).toEqual({ color: 'red' });
  });

  it.each(['view', 'predicateGroup', 'dynamicPredicateGroup'] as const)('Predicate sizing and restrictions (%s)', async (place) => {
    const m = LikeC4Mutator.fromFiles(FILES);
    const view = place === 'dynamicPredicateGroup' ? 'flow' : 'logical';
    const name = place === 'dynamicPredicateGroup' ? 'flowGroup' : 'logicalGroup';
    const include = (sizing: string) => ({ kind: 'include' as const, expression: `a with { sizing ${sizing} }` });
    const address = { index: 1 };
    if (place === 'view') m.addViewRule(view, include('fixed'));
    else {
      m.addGlobalRule(place, name, include('fixed'));
      m.addViewRule(view, { kind: 'globalPredicate', name });
    }
    const assertPredicate = async (sizing: Sizing) => {
      const files = m.serialize();
      const { ast, errors } = new C4Parser().parse(files['m.c4']!);
      expect(errors).toEqual([]);
      const written = AstUtils.streamAst(ast as AstNode).filter((node) => node.$type === 'SizingProperty').toArray();
      expect(written).toHaveLength(1);
      expect(written[0]).toMatchObject({ value: sizing });
      const rules = place === 'view'
        ? m.getView(view)?.rules
        : m.getGlobals()[place === 'dynamicPredicateGroup' ? 'dynamicPredicateGroups' : 'predicateGroups']
          .find((group) => group.name === name)?.predicates;
      expect(rules?.[address.index]?.items?.[0]?.with?.style).toEqual({ sizing });
      if (place === 'view') await expectRulesAgreeWithLikeC4(m.listViews(), files);
      else await expectGlobalsAgreeWithLikeC4(m.getGlobals(), files);
      await expectComputedSizing(m, view, 'a', sizing);
    };
    await assertPredicate('fixed');
    if (place === 'view') m.replaceViewRule(view, address, include('auto'));
    else m.updateGlobalRule(place, name, address, include('auto'));
    await assertPredicate('auto');
    m.updateView(view, { title: 'Other property' });
    await assertPredicate('auto');
    if (place === 'view') expectRejected(m, 'rule.expression', () => m.replaceViewRule(view, address, include('elastic')));
    else expectRejected(m, 'rule.expression', () => m.updateGlobalRule(place, name, address, include('elastic')));
    expectRejected(m, 'rule.expression', () =>
      m.addViewRule('logical', { kind: 'include', expression: 'a -> b with { sizing fixed }' }),
    );
    expectRejected(m, 'rule.expression', () =>
      m.addViewRule('deployedView', { kind: 'include', expression: 'prod.api with { sizing fixed }' }),
    );
  });
});
