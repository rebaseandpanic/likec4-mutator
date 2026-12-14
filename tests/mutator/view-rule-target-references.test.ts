/**
 * References in the targets written by the target writes (lc4m-64 INV-7,
 * SC-008, ОСТ-2-8; row 38 of the test matrix): what `addViewRuleTarget`,
 * `updateViewRuleTarget`, the `views`-block and the global target writes
 * write is indexed as an authored target is, so the released rename, move,
 * removal and cascade operations keep their released outcomes on it, in a
 * view, a `views` block, a global style, a style group and a deployment
 * view.
 *
 * Expected values come from the spec and the inputs: literal texts are the
 * inputs with the written and the renamed targets put in by hand, and the
 * links are what LikeC4's linker reports (`linkedCatalogueReferences`),
 * compared with exact one-element lists.
 */
import { describe, expect, it } from 'vitest';
import { LikeC4Mutator } from '../../src/mutator/mutator.js';
import { InvalidWriteError, ReferencedRemovalError } from '../../src/mutator/write-checks.js';
import { expectValidLikeC4, linkedCatalogueReferences } from '../helpers/likec4-model.js';

// Each accepted write is checked against LikeC4 builds.
const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const SPEC = `specification {
  element system
  element service
  element queue
  deploymentNode zone
  deploymentNode vm
  tag hot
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

/** The text of `files['m.c4']` from its `marker` on. */
function from(files: Files, marker: string): string {
  const text = files['m.c4']!;
  const at = text.indexOf(marker);
  if (at < 0) throw new Error(`test: '${marker}' not in the file`);
  return text.slice(at);
}

/** `write` is rejected with an error of `type` on `field`; nothing changes. */
function expectRejected(m: LikeC4Mutator, type: typeof InvalidWriteError, field: string, write: () => unknown): void {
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
}

/** The linked target references of `files` with the text `text`, as `[role, text, target]`. */
async function linkedTargets(files: Files, text: string): Promise<unknown[]> {
  return (await linkedCatalogueReferences(files, { globalReferences: true }))
    .filter((r) => r.text === text && (r.role === 'style-target' || r.role === 'rank-target'))
    .map((r) => [r.role, r.text, r.target]);
}

/** A container of a target list, its source tail, the write that adds `app.api` and the tail after it. */
interface Container {
  name: string;
  tail: string;
  add: (m: LikeC4Mutator) => unknown;
  added: string;
  /** The tail with the list's first target replaced by `app.api` */
  update: (m: LikeC4Mutator) => unknown;
  updated: string;
  role: 'style-target' | 'rank-target';
}

const STYLE = '    style other {\n      color red\n    }\n';

const CONTAINERS: Container[] = [
  {
    name: 'a style rule of a view',
    tail: `views {\n  view v {\n    include *\n${STYLE}  }\n}\n`,
    add: (m) => m.addViewRuleTarget('v', { index: 1 }, 'app.api'),
    added: 'views {\n  view v {\n    include *\n    style other, app.api {\n      color red\n    }\n  }\n}\n',
    update: (m) => m.updateViewRuleTarget('v', { index: 1, target: { index: 0, text: 'other' } }, 'app.api'),
    updated: 'views {\n  view v {\n    include *\n    style app.api {\n      color red\n    }\n  }\n}\n',
    role: 'style-target',
  },
  {
    name: 'a rank rule of a view',
    tail: 'views {\n  view v {\n    include *\n    rank source {\n      app.db\n    }\n  }\n}\n',
    add: (m) => m.addViewRuleTarget('v', { index: 1 }, 'app.api'),
    added: 'views {\n  view v {\n    include *\n    rank source {\n      app.db, app.api\n    }\n  }\n}\n',
    update: (m) => m.updateViewRuleTarget('v', { index: 1, target: { index: 0 } }, 'app.api'),
    updated: 'views {\n  view v {\n    include *\n    rank source {\n      app.api\n    }\n  }\n}\n',
    role: 'rank-target',
  },
  {
    name: 'a shared style of a views block',
    tail: 'views {\n  style other {\n    color red\n  }\n  view v {\n    include *\n  }\n}\n',
    add: (m) => m.addViewsBlockStyleTarget({ file: 'm.c4', index: 0 }, { index: 0 }, 'app.api'),
    added: 'views {\n  style other, app.api {\n    color red\n  }\n  view v {\n    include *\n  }\n}\n',
    update: (m) => m.updateViewsBlockStyleTarget({ file: 'm.c4', index: 0 }, { index: 0, target: { index: 0 } }, 'app.api'),
    updated: 'views {\n  style app.api {\n    color red\n  }\n  view v {\n    include *\n  }\n}\n',
    role: 'style-target',
  },
  {
    name: 'a global style',
    tail: 'global {\n  style gs other {\n    color red\n  }\n}\n',
    add: (m) => m.addGlobalTarget('style', 'gs', {}, 'app.api'),
    added: 'global {\n  style gs other, app.api {\n    color red\n  }\n}\n',
    update: (m) => m.updateGlobalTarget('style', 'gs', { target: { index: 0 } }, 'app.api'),
    updated: 'global {\n  style gs app.api {\n    color red\n  }\n}\n',
    role: 'style-target',
  },
  {
    name: 'a style of a style group',
    tail: `global {\n  styleGroup sg {\n${STYLE}  }\n}\n`,
    add: (m) => m.addGlobalTarget('styleGroup', 'sg', { index: 0 }, 'app.api'),
    added: 'global {\n  styleGroup sg {\n    style other, app.api {\n      color red\n    }\n  }\n}\n',
    update: (m) => m.updateGlobalTarget('styleGroup', 'sg', { index: 0, target: { index: 0 } }, 'app.api'),
    updated: 'global {\n  styleGroup sg {\n    style app.api {\n      color red\n    }\n  }\n}\n',
    role: 'style-target',
  },
];

/** The marker the tail of `container` starts with. */
function marker(container: Container): string {
  return container.tail.slice(0, container.tail.indexOf(' {'));
}

describe('element references in targets written by target writes (row 38)', SLOW, () => {
  describe.each(CONTAINERS)('$name', (container) => {
    const added = (): { m: LikeC4Mutator; before: Files } => {
      const before = single(container.tail);
      const m = LikeC4Mutator.fromFiles(before);
      expect(container.add(m)).toEqual({ changedFiles: ['m.c4'] });
      return { m, before };
    };

    it('writes the target, linked to the element as an authored target is', async () => {
      const { m } = added();
      const after = m.serialize();
      expect(from(after, marker(container))).toBe(container.added);
      await expectValidLikeC4(after);
      expect(await linkedTargets(after, 'app.api')).toEqual([[container.role, 'app.api', { model: 'app.api' }]]);
    });

    it('renameElement rewrites the written target', async () => {
      const { m } = added();
      m.renameElement('app.api', 'svc');
      const after = m.serialize();
      expect(after['m.c4']).toBe(single(container.added.replace('app.api', 'app.svc'), MODEL.replace('api = service', 'svc = service'))['m.c4']);
      await expectValidLikeC4(after);
    });

    it('moveElement rewrites the written target', async () => {
      const { m } = added();
      m.moveElement('app.api', { parent: 'other' });
      expect(from(m.serialize(), marker(container))).toBe(container.added.replace('app.api', 'other.api'));
      await expectValidLikeC4(m.serialize());
    });

    it('removeElement rejects by default; with cascade it removes the written target', async () => {
      const { m, before } = added();
      expectRejected(m, ReferencedRemovalError, 'fqn', () => m.removeElement('app.api'));
      m.removeElement('app.api', { cascade: true });
      const after = m.serialize();
      expect(after['m.c4']).toBe(before['m.c4']!.replace('    api = service\n', ''));
      await expectValidLikeC4(after);
    });

    it('an updated target is renamed, and the cascade or its protection acts on it', async () => {
      const m = LikeC4Mutator.fromFiles(single(container.tail));
      expect(container.update(m)).toEqual({ changedFiles: ['m.c4'] });
      expect(from(m.serialize(), marker(container))).toBe(container.updated);
      await expectValidLikeC4(m.serialize());
      expect(await linkedTargets(m.serialize(), 'app.api')).toEqual([[container.role, 'app.api', { model: 'app.api' }]]);
      m.renameElement('app.api', 'svc');
      expect(from(m.serialize(), marker(container))).toBe(container.updated.replace('app.api', 'app.svc'));
      if (container.tail.startsWith('global')) {
        // The only target of a global definition: the cascade would empty it.
        expectRejected(m, ReferencedRemovalError, 'fqn', () => m.removeElement('app.svc', { cascade: true }));
      } else {
        // The emptied rule goes with its only target; `include *` stays the view's content.
        m.removeElement('app.svc', { cascade: true });
        expect(from(m.serialize(), marker(container))).toBe(container.updated.replace(container.role === 'rank-target' ? '    rank source {\n      app.api\n    }\n' : container.tail.startsWith('views {\n  style') ? '  style app.api {\n    color red\n  }\n' : STYLE.replace('other', 'app.api'), ''));
        await expectValidLikeC4(m.serialize());
      }
    });
  });

  it("keeps the protection of the view's last content", () => {
    const m = LikeC4Mutator.fromFiles(single(`views {\n  view u {\n    include app.api\n${STYLE}  }\n}\n`));
    m.updateViewRuleTarget('u', { index: 1, target: { index: 0 } }, 'app.api');
    expect(from(m.serialize(), 'views {')).toBe('views {\n  view u {\n    include app.api\n    style app.api {\n      color red\n    }\n  }\n}\n');
    expectRejected(m, ReferencedRemovalError, 'fqn', () => m.removeElement('app.api', { cascade: true }));
  });
});

describe('kinds and tags in targets written by target writes (row 38)', SLOW, () => {
  const VIEW = `views {\n  view v {\n    include *\n${STYLE}  }\n}\n`;

  it('renameKind rewrites a written element.kind target; removeKind rejects while it is used', async () => {
    const m = LikeC4Mutator.fromFiles(single(VIEW));
    m.addViewRuleTarget('v', { index: 1 }, 'element.kind = queue');
    expect(from(m.serialize(), 'views {')).toBe('views {\n  view v {\n    include *\n    style other, element.kind = queue {\n      color red\n    }\n  }\n}\n');
    await expectValidLikeC4(m.serialize());
    m.renameKind('element', 'queue', 'topic');
    const after = m.serialize();
    expect(after['m.c4']).toBe(single(VIEW.replace('style other {', 'style other, element.kind = topic {'))['m.c4']!.replace('element queue', 'element topic'));
    await expectValidLikeC4(after);
    expectRejected(m, ReferencedRemovalError, 'name', () => m.removeKind('element', 'topic'));
  });

  it('renameTag rewrites a written element.tag target; removeTag rejects while it is used', async () => {
    const m = LikeC4Mutator.fromFiles(single(VIEW));
    m.updateViewRuleTarget('v', { index: 1, target: { index: 0 } }, 'element.tag = #hot');
    expect(from(m.serialize(), 'views {')).toBe('views {\n  view v {\n    include *\n    style element.tag = #hot {\n      color red\n    }\n  }\n}\n');
    await expectValidLikeC4(m.serialize());
    m.renameTag('hot', 'warm');
    const after = m.serialize();
    expect(after['m.c4']).toBe(single(VIEW.replace('style other {', 'style element.tag = #warm {'))['m.c4']!.replace('tag hot', 'tag warm'));
    await expectValidLikeC4(after);
    expectRejected(m, ReferencedRemovalError, 'name', () => m.removeTag('warm'));
  });
});

describe('deployment references in targets written by target writes (row 38)', SLOW, () => {
  const DEPLOYMENT = `${MODEL}deployment {
  zone prod {
    vm host {
      inst = instanceOf app.api
    }
    vm spare
  }
}
`;
  const VIEW = 'views {\n  deployment view d {\n    include *\n    style prod.spare {\n      color red\n    }\n  }\n}\n';
  const files = (): Files => single(VIEW, DEPLOYMENT);
  const styled = (targets: string): string => VIEW.replace('style prod.spare {', `style ${targets} {`);

  /** The deployment view with `target` added to its style rule. */
  function added(target: string): LikeC4Mutator {
    const m = LikeC4Mutator.fromFiles(files());
    expect(m.addViewRuleTarget('d', { index: 1 }, target)).toEqual({ changedFiles: ['m.c4'] });
    expect(from(m.serialize(), 'views {')).toBe(styled(`prod.spare, ${target}`));
    return m;
  }

  it('a written node target is linked, renamed and moved', async () => {
    const m = added('prod.host');
    await expectValidLikeC4(m.serialize());
    expect(await linkedTargets(m.serialize(), 'prod.host')).toEqual([['style-target', 'prod.host', { deployment: 'prod.host' }]]);
    m.renameDeploymentNode('prod.host', 'box');
    expect(from(m.serialize(), 'views {')).toBe(styled('prod.spare, prod.box'));
    m.moveDeploymentNode('prod.box', { parent: null });
    expect(from(m.serialize(), 'views {')).toBe(styled('prod.spare, box'));
    await expectValidLikeC4(m.serialize());
  });

  it('removeDeploymentNode rejects by default; with cascade it removes the written target', async () => {
    const m = added('prod.host');
    expectRejected(m, ReferencedRemovalError, 'id', () => m.removeDeploymentNode('prod.host'));
    m.removeDeploymentNode('prod.host', { cascade: true });
    const after = m.serialize();
    expect(after['m.c4']).toBe(single(VIEW, DEPLOYMENT.replace('    vm host {\n      inst = instanceOf app.api\n    }\n', ''))['m.c4']);
    await expectValidLikeC4(after);
  });

  it('a written instance target is linked, renamed and moved', async () => {
    const m = added('prod.host.inst');
    await expectValidLikeC4(m.serialize());
    expect(await linkedTargets(m.serialize(), 'prod.host.inst')).toEqual([['style-target', 'prod.host.inst', { deployment: 'prod.host.inst' }]]);
    m.renameDeploymentInstance('prod.host.inst', 'i2');
    expect(from(m.serialize(), 'views {')).toBe(styled('prod.spare, prod.host.i2'));
    m.moveDeploymentInstance('prod.host.i2', { parent: 'prod.spare' });
    expect(from(m.serialize(), 'views {')).toBe(styled('prod.spare, prod.spare.i2'));
    await expectValidLikeC4(m.serialize());
  });

  it('removeDeploymentInstance rejects by default; with cascade it removes the written target', async () => {
    const m = added('prod.host.inst');
    expectRejected(m, ReferencedRemovalError, 'id', () => m.removeDeploymentInstance('prod.host.inst'));
    m.removeDeploymentInstance('prod.host.inst', { cascade: true });
    const after = m.serialize();
    expect(after['m.c4']).toBe(single(VIEW, DEPLOYMENT.replace('      inst = instanceOf app.api\n', ''))['m.c4']);
    await expectValidLikeC4(after);
  });
});
