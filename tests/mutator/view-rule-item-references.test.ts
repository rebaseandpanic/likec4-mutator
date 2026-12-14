/**
 * References in the parts written by the item writes (lc4m-64 INV-7,
 * SC-008, ОСТ-2-8; rows 27–30 of the test matrix): what `addViewRuleItem`,
 * `updateViewRuleItem` and the global item writes write is indexed as the
 * released rule writes' text is, so the released rename, move, removal and
 * cascade operations keep their released outcomes on it, and the released
 * re-resolution guard accepts the references a patch replaces or removes on
 * purpose.
 *
 * Expected values come from the spec and the inputs: literal texts are the
 * inputs with the written and the renamed parts put in by hand, and the
 * references before and after a write are what LikeC4's linker reports
 * (`linkedCatalogueReferences`, `expectLinksKept`).
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError, ReferencedRemovalError } from '../../src/mutator/write-checks.js';
import { expectValidLikeC4, linkedCatalogueReferences, type LinkedCatalogueReference } from '../helpers/likec4-model.js';
import { expectLinksKept } from '../helpers/view-writes.js';

// Each accepted write is checked against LikeC4 builds.
const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const SPEC = `specification {
  element system
  element service
  deploymentNode zone
  deploymentNode vm
  relationship calls
  tag hot
  color brand #ff0000
}
`;

const MODEL = `model {
  app = system {
    api = service
    db = service
  }
  other = system
}
`;

/** One file: the specification, the model and `tail` (views or globals). */
function single(tail: string, model = MODEL): Files {
  return { 'm.c4': `${SPEC}${model}${tail}` };
}

/** The text of `files['m.c4']` from its `marker` on: the views or the globals. */
function from(files: Files, marker: string): string {
  const text = files['m.c4']!;
  const at = text.indexOf(marker);
  if (at < 0) throw new Error(`test: '${marker}' not in the file`);
  return text.slice(at);
}

/** `write` is rejected with an error of `type` on `field`; nothing changes. */
function expectRejected(m: LikeC4Mutator, type: typeof InvalidWriteError, field: string, write: () => unknown): InvalidWriteError {
  const sources = m.serialize();
  let error: unknown;
  try {
    write();
  } catch (err) {
    error = err;
  }
  expect(error, 'the write is rejected').toBeInstanceOf(type);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(m.serialize()).toEqual(sources);
  return error as InvalidWriteError;
}

/** The comparable form of a linked reference: what it is and where it links. */
function key(reference: LinkedCatalogueReference): string {
  return JSON.stringify([reference.file, reference.role, reference.text, reference.target]);
}

/** The linked references of `files` with the text `text`, as `[role, text, target]`. */
async function linkedAs(files: Files, text: string): Promise<unknown[]> {
  return (await linkedCatalogueReferences(files, { globalReferences: true }))
    .filter((r) => r.text === text)
    .map((r) => [r.role, r.text, r.target]);
}

// ----- row 27 ---------------------------------------------------------------

describe('element references written by item writes (row 27)', SLOW, () => {
  const VIEW = 'views {\n  view v {\n    include other\n  }\n}\n';
  const NESTED = 'views {\n  view v {\n    include other\n    group {\n      include app.db\n    }\n  }\n}\n';

  /** The view `v` with `app.api` added by `addViewRuleItem`. */
  function added(tail = VIEW): { m: LikeC4Mutator; before: Files } {
    const before = single(tail);
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.addViewRuleItem('v', { index: 0 }, 'app.api')).toEqual({ changedFiles: ['m.c4'] });
    return { m, before };
  }

  it('writes the item, linked to the element as an authored item is', async () => {
    const { m } = added();
    const after = m.serialize();
    expect(from(after, 'views {')).toBe('views {\n  view v {\n    include other, app.api\n  }\n}\n');
    await expectValidLikeC4(after);
    // Exactly the one written item, linked to the element (review W2-W3: an empty result does not pass).
    expect(await linkedAs(after, 'app.api')).toEqual([['predicate-item', 'app.api', { model: 'app.api' }]]);
  });

  it('renameElement rewrites the written item', async () => {
    const { m } = added();
    m.renameElement('app.api', 'svc');
    const after = m.serialize();
    expect(after['m.c4']).toBe(single('views {\n  view v {\n    include other, app.svc\n  }\n}\n', MODEL.replace('api = service', 'svc = service'))['m.c4']);
    await expectValidLikeC4(after);
  });

  it('moveElement rewrites the written item', async () => {
    const { m } = added();
    m.moveElement('app.api', { parent: 'other' });
    const after = m.serialize();
    expect(from(after, 'views {')).toBe('views {\n  view v {\n    include other, other.api\n  }\n}\n');
    await expectValidLikeC4(after);
  });

  it('removeElement rejects by default, listing the written item as cascadable', () => {
    const { m } = added();
    const written = m.serialize();
    const error = expectRejected(m, ReferencedRemovalError, 'fqn', () => m.removeElement('app.api')) as ReferencedRemovalError;
    const line = written['m.c4']!.split('\n').indexOf('    include other, app.api') + 1;
    expect(error.references).toEqual([{ file: 'm.c4', line, column: 20, role: 'predicate-item', cascadable: true, view: 'v' }]);
  });

  it('removeElement with cascade removes the written item', async () => {
    const { m, before } = added();
    m.removeElement('app.api', { cascade: true });
    const after = m.serialize();
    expect(after['m.c4']).toBe(before['m.c4']!.replace('    api = service\n', ''));
    await expectValidLikeC4(after);
  });

  it('a relation predicate written by an add is cascaded with the element', async () => {
    const before = single(VIEW);
    const m = LikeC4Mutator.fromFiles(before);
    m.addViewRuleItem('v', { index: 0 }, 'app.api -> other');
    expect(from(m.serialize(), 'views {')).toBe('views {\n  view v {\n    include other, app.api -> other\n  }\n}\n');
    m.removeElement('app.api', { cascade: true });
    expect(m.serialize()['m.c4']).toBe(before['m.c4']!.replace('    api = service\n', ''));
  });

  it('an item added in a nested group is rewritten and cascaded', async () => {
    const { m, before } = added(NESTED);
    // The add above went to the top-level rule; the nested group takes one more.
    m.addViewRuleItem('v', { path: [1, 0] }, 'app.api', { before: { index: 0, text: 'app.db' } });
    expect(from(m.serialize(), 'views {')).toBe(
      'views {\n  view v {\n    include other, app.api\n    group {\n      include app.api, app.db\n    }\n  }\n}\n',
    );
    m.renameElement('app.api', 'svc');
    expect(from(m.serialize(), 'views {')).toBe(
      'views {\n  view v {\n    include other, app.svc\n    group {\n      include app.svc, app.db\n    }\n  }\n}\n',
    );
    m.removeElement('app.svc', { cascade: true });
    expect(m.serialize()['m.c4']).toBe(before['m.c4']!.replace('    api = service\n', ''));
  });

  it('a cascade removes the rule and the group an item update left naming only the element', async () => {
    const before = single(NESTED);
    const m = LikeC4Mutator.fromFiles(before);
    m.updateViewRuleItem('v', { path: [1, 0], item: { index: 0 } }, { expression: 'app.api' });
    expect(from(m.serialize(), 'views {')).toBe('views {\n  view v {\n    include other\n    group {\n      include app.api\n    }\n  }\n}\n');
    m.removeElement('app.api', { cascade: true });
    expect(m.serialize()['m.c4']).toBe(single('views {\n  view v {\n    include other\n  }\n}\n', MODEL.replace('    api = service\n', ''))['m.c4']);
  });

  it('keeps the protection of the view\'s last content', () => {
    const m = LikeC4Mutator.fromFiles(single('views {\n  view u {\n    include app.db\n    exclude other\n  }\n}\n'));
    m.updateViewRuleItem('u', { index: 0, item: { index: 0 } }, { expression: 'app.api' });
    expectRejected(m, ReferencedRemovalError, 'fqn', () => m.removeElement('app.api', { cascade: true }));
  });

  describe('in a predicate group', () => {
    const GLOBAL = 'global {\n  predicateGroup g {\n    include other\n  }\n}\n';

    it('the written item is renamed, moved and cascaded', async () => {
      const before = single(GLOBAL);
      const m = LikeC4Mutator.fromFiles(before);
      expect(m.addGlobalRuleItem('predicateGroup', 'g', { index: 0 }, 'app.api')).toEqual({ changedFiles: ['m.c4'] });
      expect(from(m.serialize(), 'global {')).toBe('global {\n  predicateGroup g {\n    include other, app.api\n  }\n}\n');
      await expectValidLikeC4(m.serialize());
      m.renameElement('app.api', 'svc');
      expect(from(m.serialize(), 'global {')).toBe('global {\n  predicateGroup g {\n    include other, app.svc\n  }\n}\n');
      m.moveElement('app.svc', { parent: 'other' });
      expect(from(m.serialize(), 'global {')).toBe('global {\n  predicateGroup g {\n    include other, other.svc\n  }\n}\n');
      expectRejected(m, ReferencedRemovalError, 'fqn', () => m.removeElement('other.svc'));
      m.removeElement('other.svc', { cascade: true });
      expect(from(m.serialize(), 'global {')).toBe(GLOBAL);
    });

    it('a cascade that would empty the definition is rejected', () => {
      const m = LikeC4Mutator.fromFiles(single(GLOBAL));
      m.updateGlobalRuleItem('predicateGroup', 'g', { index: 0, item: { index: 0 } }, { expression: 'app.api' });
      expect(from(m.serialize(), 'global {')).toBe('global {\n  predicateGroup g {\n    include app.api\n  }\n}\n');
      expectRejected(m, ReferencedRemovalError, 'fqn', () => m.removeElement('app.api', { cascade: true }));
    });
  });

  it('in a dynamic predicate group the written item is renamed and cascaded', async () => {
    const before = single('global {\n  dynamicPredicateGroup dg {\n    include other\n  }\n}\n');
    const m = LikeC4Mutator.fromFiles(before);
    m.addGlobalRuleItem('dynamicPredicateGroup', 'dg', { index: 0 }, 'app.api');
    m.renameElement('app.api', 'svc');
    expect(from(m.serialize(), 'global {')).toBe('global {\n  dynamicPredicateGroup dg {\n    include other, app.svc\n  }\n}\n');
    await expectValidLikeC4(m.serialize());
    m.removeElement('app.svc', { cascade: true });
    expect(from(m.serialize(), 'global {')).toBe(from(before, 'global {'));
  });

  describe('in a deployment view', () => {
    const DEPLOY = `${SPEC}model {
  app = system
  other = system
}
deployment {
  zone prod {
    vm host {
      inst = instanceOf app
    }
    vm spare
  }
  zone dev
}
views {
  deployment view dv {
    include prod
  }
}
`;
    const fresh = (): LikeC4Mutator => {
      const m = LikeC4Mutator.fromFiles({ 'm.c4': DEPLOY });
      m.addViewRuleItem('dv', { index: 0 }, 'prod.host.inst');
      expect(from(m.serialize(), 'views {')).toBe('views {\n  deployment view dv {\n    include prod, prod.host.inst\n  }\n}\n');
      return m;
    };
    const viewWith = (item: string): string => `views {\n  deployment view dv {\n    include prod, ${item}\n  }\n}\n`;

    it('renameDeploymentNode rewrites the written item', async () => {
      const m = fresh();
      m.renameDeploymentNode('prod.host', 'box');
      expect(from(m.serialize(), 'views {')).toBe(viewWith('prod.box.inst'));
      await expectValidLikeC4(m.serialize());
    });

    it('moveDeploymentNode rewrites the written item', () => {
      const m = fresh();
      m.moveDeploymentNode('prod.host', { parent: 'dev' });
      expect(from(m.serialize(), 'views {')).toBe(viewWith('dev.host.inst'));
    });

    it('renameDeploymentInstance rewrites the written item', () => {
      const m = fresh();
      m.renameDeploymentInstance('prod.host.inst', 'copy');
      expect(from(m.serialize(), 'views {')).toBe(viewWith('prod.host.copy'));
    });

    it('moveDeploymentInstance rewrites the written item', () => {
      const m = fresh();
      m.moveDeploymentInstance('prod.host.inst', { parent: 'prod.spare' });
      expect(from(m.serialize(), 'views {')).toBe(viewWith('prod.spare.inst'));
    });

    it('removeDeploymentInstance rejects by default and cascades the written item', () => {
      const m = fresh();
      expectRejected(m, ReferencedRemovalError, 'id', () => m.removeDeploymentInstance('prod.host.inst'));
      m.removeDeploymentInstance('prod.host.inst', { cascade: true });
      expect(m.serialize()['m.c4']).toBe(DEPLOY.replace('    vm host {\n      inst = instanceOf app\n    }\n', '    vm host {\n    }\n'));
    });

    it('removeDeploymentNode rejects by default and cascades the written item', () => {
      const m = fresh();
      expectRejected(m, ReferencedRemovalError, 'id', () => m.removeDeploymentNode('prod.host'));
      m.removeDeploymentNode('prod.host', { cascade: true });
      expect(m.serialize()['m.c4']).toBe(DEPLOY.replace('    vm host {\n      inst = instanceOf app\n    }\n', ''));
    });

    it('removeElement with cascade removes the instance and the written item', () => {
      const m = fresh();
      m.removeElement('app', { cascade: true });
      expect(from(m.serialize(), 'views {')).toBe('views {\n  deployment view dv {\n    include prod\n  }\n}\n');
    });
  });
});

// ----- row 28 ---------------------------------------------------------------

describe('navigateTo in a with written by addViewRuleItem (row 28)', SLOW, () => {
  const VIEWS = 'views {\n  view v {\n    include other\n  }\n  view w {\n    include app\n  }\n}\n';
  const fresh = (): LikeC4Mutator => {
    const m = LikeC4Mutator.fromFiles({ ...single(VIEWS), 'b.c4': 'model {\n}\n' });
    m.addViewRuleItem('v', { index: 0 }, 'app with { navigateTo w }');
    expect(from(m.serialize(), 'views {')).toBe(VIEWS.replace('include other\n', 'include other, app with { navigateTo w }\n'));
    return m;
  };

  it('renameView rewrites it', async () => {
    const m = fresh();
    m.renameView('w', 'w2');
    const after = m.serialize();
    expect(from(after, 'views {')).toBe(
      'views {\n  view v {\n    include other, app with { navigateTo w2 }\n  }\n  view w2 {\n    include app\n  }\n}\n',
    );
    await expectValidLikeC4(after);
  });

  it('moveView keeps it', async () => {
    const m = fresh();
    m.moveView('w', { file: 'b.c4' });
    const after = m.serialize();
    expect(from(after, 'views {')).toBe('views {\n  view v {\n    include other, app with { navigateTo w }\n  }\n}\n');
    expect(after['b.c4']).toContain('view w {');
    await expectValidLikeC4(after);
  });

  it('removeView rejects by default', () => {
    const m = fresh();
    const error = expectRejected(m, InvalidWriteError, 'id', () => m.removeView('w'));
    const line = m.serialize()['m.c4']!.split('\n').indexOf('    include other, app with { navigateTo w }') + 1;
    expect(error.detail).toContain(`m.c4:${line}`);
  });

  it('removeView with cascade removes the property and the emptied with', async () => {
    const m = fresh();
    m.removeView('w', { cascade: true });
    const after = m.serialize();
    expect(from(after, 'views {')).toBe('views {\n  view v {\n    include other, app\n  }\n}\n');
    await expectValidLikeC4(after);
  });
});

// ----- row 29 ---------------------------------------------------------------

describe('kinds, tags, colors and icons written by item writes (row 29)', SLOW, () => {
  const VIEW = 'views {\n  view v {\n    include other\n  }\n}\n';

  /** The view `v` with `item` added. */
  function withItem(item: string, model = MODEL, tail = VIEW): LikeC4Mutator {
    const m = LikeC4Mutator.fromFiles(single(tail, model));
    m.addViewRuleItem('v', { index: 0 }, item);
    expect(from(m.serialize(), 'views {')).toBe(tail.replace('include other\n', `include other, ${item}\n`));
    return m;
  }

  const ELEMENT_KINDS = [
    ['element.kind', 'element.kind = service', 'element.kind = svc'],
    ['the kind leaf of an element predicate', 'app.* where kind is service', 'app.* where kind is svc'],
    ['source.kind', 'app.* -> * where source.kind is service', 'app.* -> * where source.kind is svc'],
    ['target.kind', '* -> app.* where target.kind is service', '* -> app.* where target.kind is svc'],
  ] as const;

  it.each(ELEMENT_KINDS)('an element kind in %s: renameKind rewrites it, removeKind rejects', async (_, item, renamed) => {
    const m = withItem(item);
    const error = expectRejected(m, ReferencedRemovalError, 'name', () => m.removeKind('element', 'service')) as ReferencedRemovalError;
    expect(error.references.filter((r) => r.view === 'v')).toHaveLength(1);
    m.renameKind('element', 'service', 'svc');
    const after = m.serialize();
    expect(after['m.c4']).toBe(
      single(VIEW.replace('include other\n', `include other, ${renamed}\n`), MODEL.replaceAll('= service', '= svc'))['m.c4']!.replace('element service', 'element svc'),
    );
    await expectValidLikeC4(after);
  });

  it('an element kind written by patch.expression is renamed', () => {
    const m = LikeC4Mutator.fromFiles(single(VIEW));
    m.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, { expression: 'element.kind = service' });
    m.renameKind('element', 'service', 'svc');
    expect(from(m.serialize(), 'views {')).toBe(VIEW.replace('include other', 'include element.kind = svc'));
  });

  it('a kind leaf written by a where string is renamed', () => {
    const m = LikeC4Mutator.fromFiles(single(VIEW.replace('include other', 'include app.*')));
    m.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, { where: 'kind is service' });
    m.renameKind('element', 'service', 'svc');
    expect(from(m.serialize(), 'views {')).toBe(VIEW.replace('include other', 'include app.* where kind is svc'));
  });

  it('a deployment-node-only kind in element.kind stays rejected', () => {
    const m = LikeC4Mutator.fromFiles(single(VIEW));
    expectRejected(m, InvalidWriteError, 'item', () => m.addViewRuleItem('v', { index: 0 }, 'element.kind = zone'));
  });

  it('a deployment node kind in a kind leaf of a deployment view: renameKind rewrites it, removeKind rejects', async () => {
    const DEPLOY = 'deployment {\n  zone prod {\n    vm host\n  }\n}\n';
    const DV = 'views {\n  deployment view dv {\n    include prod\n  }\n}\n';
    const m = LikeC4Mutator.fromFiles(single(DV, `${MODEL}${DEPLOY}`));
    m.addViewRuleItem('dv', { index: 0 }, 'prod.** where kind is vm');
    const error = expectRejected(m, ReferencedRemovalError, 'name', () => m.removeKind('deploymentNode', 'vm')) as ReferencedRemovalError;
    expect(error.references.filter((r) => r.view === 'dv')).toHaveLength(1);
    m.renameKind('deploymentNode', 'vm', 'machine');
    const after = m.serialize();
    expect(after['m.c4']).toBe(
      single(DV.replace('include prod\n', 'include prod, prod.** where kind is machine\n'), `${MODEL}${DEPLOY.replace('vm host', 'machine host')}`)['m.c4']!
        .replace('deploymentNode vm', 'deploymentNode machine'),
    );
    await expectValidLikeC4(after);
  });

  it('renameKind of a name that is both an element and a deployment node kind, used in a written leaf, keeps its released rejection', () => {
    const shared = SPEC.replace('  deploymentNode vm\n', '  deploymentNode vm\n  element vm\n');
    const m = LikeC4Mutator.fromFiles({ 'm.c4': `${shared}${MODEL}${VIEW}` });
    m.addViewRuleItem('v', { index: 0 }, '* where kind is vm');
    expectRejected(m, InvalidWriteError, 'name', () => m.renameKind('element', 'vm', 'box'));
    expectRejected(m, InvalidWriteError, 'name', () => m.renameKind('deploymentNode', 'vm', 'box'));
  });

  it('renameKind into a name that is a kind of the other type, used in a written leaf, keeps its released rejection', () => {
    const m = LikeC4Mutator.fromFiles(single(VIEW));
    m.addViewRuleItem('v', { index: 0 }, '* where kind is service');
    expectRejected(m, InvalidWriteError, 'newName', () => m.renameKind('element', 'service', 'vm'));
  });

  const RELATIONSHIP_KINDS = [
    ['a bracket connector', 'app.api -[calls]-> other', 'app.api -[rpc]-> other'],
    ['a dot connector', 'app.api .calls other', 'app.api .rpc other'],
    ['a relation kind leaf', 'app.* -> * where kind is calls', 'app.* -> * where kind is rpc'],
  ] as const;

  it.each(RELATIONSHIP_KINDS)('a relationship kind in %s: renameKind rewrites it, removeKind rejects', async (_, item, renamed) => {
    const m = withItem(item);
    expectRejected(m, ReferencedRemovalError, 'name', () => m.removeKind('relationship', 'calls'));
    m.renameKind('relationship', 'calls', 'rpc');
    const after = m.serialize();
    expect(after['m.c4']).toBe(single(VIEW.replace('include other\n', `include other, ${renamed}\n`))['m.c4']!.replace('relationship calls', 'relationship rpc'));
    await expectValidLikeC4(after);
  });

  const TAGS = [
    ['element.tag', 'element.tag = #hot', 'element.tag = #warm'],
    ['a condition', 'app.* where tag is #hot', 'app.* where tag is #warm'],
  ] as const;

  it.each(TAGS)('a tag in %s: renameTag rewrites it, removeTag rejects', async (_, item, renamed) => {
    const m = withItem(item);
    expectRejected(m, ReferencedRemovalError, 'name', () => m.removeTag('hot'));
    m.renameTag('hot', 'warm');
    const after = m.serialize();
    expect(after['m.c4']).toBe(single(VIEW.replace('include other\n', `include other, ${renamed}\n`))['m.c4']!.replace('tag hot', 'tag warm'));
    await expectValidLikeC4(after);
  });

  it.each([
    ['color', 'app with { color brand }'],
    ['iconColor', 'app with { iconColor brand }'],
  ])('a custom color in %s: removeColor is rejected', (_, item) => {
    const m = withItem(item);
    expectRejected(m, InvalidWriteError, 'name', () => m.removeColor('brand'));
  });

  describe('a custom library icon in icon', () => {
    const ICON = 'tech:storefront-oracle';
    const ICONS = `likec4lib {\n  icons {\n    ${ICON}\n  }\n}\n`;

    const WRITES = [
      ['written by addViewRuleItem', (m: LikeC4Mutator) => m.addViewRuleItem('v', { index: 0 }, `app with { icon ${ICON} }`)],
      ['written by patch.with.style.icon', (m: LikeC4Mutator) => m.updateViewRuleItem('v', { index: 0, item: { index: 0 } }, { with: { style: { icon: ICON } } })],
    ] as const;

    it.each(WRITES)('%s: the use is indexed and the declaration cannot be removed', async (_, write) => {
      const files = { ...single(VIEW), 'icons.c4': ICONS };
      const m = LikeC4Mutator.fromFiles(files);
      write(m);
      const written = m.serialize();
      expect(written['m.c4']).toContain(`with { icon ${ICON} }`);
      await expectValidLikeC4(written);
      const uses = m.listLibraryIconUses({ name: ICON });
      expect(uses).toMatchObject([{ file: 'm.c4', target: { kind: 'custom', name: ICON, file: 'icons.c4' } }]);

      expectRejected(m, InvalidWriteError, 'name', () => m.removeLibraryIcon({ name: ICON }));
      const [declaration] = m.listLibraryIcons({ kind: 'custom' });
      expect(declaration).toMatchObject({ name: ICON, file: 'icons.c4' });
      expectRejected(m, InvalidWriteError, 'address', () => m.removeLibraryIcon({ address: declaration!.address! }));
      expect(m.serialize()).toEqual(written);
      expect(m.listLibraryIconUses({ name: ICON })).toEqual(uses);
    });
  });
});

// ----- row 30 ---------------------------------------------------------------

describe('the re-resolution guard with the replaced and removed references (row 30)', SLOW, () => {
  const VIEW = 'views {\n  view v {\n    include other, app.api\n  }\n}\n';
  const GLOBAL = 'global {\n  predicateGroup g {\n    include other, app.api\n  }\n}\n';

  it('updateViewRuleItem replaces the expression of an item with a reference', async () => {
    const before = single(VIEW);
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.updateViewRuleItem('v', { index: 0, item: { index: 1, text: 'app.api' } }, { expression: 'app.db' })).toEqual({ changedFiles: ['m.c4'] });
    const after = m.serialize();
    expect(after['m.c4']).toBe(before['m.c4']!.replace('include other, app.api', 'include other, app.db'));
    await expectValidLikeC4(after);
    await expectLinksKept(before, after, { editedBefore: (r) => r.text === 'app.api', insertedAfter: (r) => r.text === 'app.db' });
  });

  it('removeViewRuleItem removes an item with a reference', async () => {
    const before = single(VIEW);
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.removeViewRuleItem('v', { index: 0, item: { index: 1 } })).toEqual({ changedFiles: ['m.c4'] });
    const after = m.serialize();
    expect(after['m.c4']).toBe(before['m.c4']!.replace('include other, app.api', 'include other'));
    await expectLinksKept(before, after, { editedBefore: (r) => r.text === 'app.api' });
  });

  /** The linker's references after the write are those before it, minus `gone` and plus `added` (by `[file, role, text]`). */
  async function expectReferences(before: Files, after: Files, gone: string, added?: string): Promise<void> {
    const was = await linkedCatalogueReferences(before, { globalReferences: true });
    const now = await linkedCatalogueReferences(after, { globalReferences: true });
    const kept = was.filter((r) => r.text !== gone).map(key);
    expect(now.filter((r) => r.text !== added).map(key).sort()).toEqual(kept.sort());
    // The written reference itself: one predicate item linked to its element (review W2-W3: an empty result does not pass).
    if (added !== undefined) expect(now.filter((r) => r.text === added).map((r) => [r.role, r.text, r.target])).toEqual([['predicate-item', added, { model: added }]]);
  }

  it('updateGlobalRuleItem replaces the expression of an item with a reference', async () => {
    const before = single(GLOBAL);
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.updateGlobalRuleItem('predicateGroup', 'g', { index: 0, item: { index: 1 } }, { expression: 'app.db' })).toEqual({ changedFiles: ['m.c4'] });
    const after = m.serialize();
    expect(after['m.c4']).toBe(before['m.c4']!.replace('include other, app.api', 'include other, app.db'));
    await expectValidLikeC4(after);
    await expectReferences(before, after, 'app.api', 'app.db');
  });

  it('removeGlobalRuleItem removes an item with a reference', async () => {
    const before = single(GLOBAL);
    const m = LikeC4Mutator.fromFiles(before);
    expect(m.removeGlobalRuleItem('predicateGroup', 'g', { index: 0, item: { index: 1 } })).toEqual({ changedFiles: ['m.c4'] });
    const after = m.serialize();
    expect(after['m.c4']).toBe(before['m.c4']!.replace('include other, app.api', 'include other'));
    await expectReferences(before, after, 'app.api');
  });
});
