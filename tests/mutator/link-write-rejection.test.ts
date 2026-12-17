import { describe, expect, it } from 'vitest';
import { generateElement, generateRelationship, InvalidWriteError, LikeC4Mutator } from '../../src/index.js';

/**
 * lc4m-15.78 T001: one library link check for the twenty write operations
 * that accept `links`.  A faulty link — C1 malformed URL, C2 missing URL,
 * C2a bad item, C3 bad label, C4 bad container — is an `InvalidWriteError`
 * on `links[i].url`, `links[i].label` or `links`, raised before any edit:
 * every file text of the mutator stays as it was (spec US-1, US-2, US-5,
 * ИНВ-1, ИНВ-4, SC-001, SC-005 … SC-008).
 */

const SPEC = `specification {
  element service
  element boxed {
    #ok
  }
  relationship calls
  relationship styled {
    #ok
  }
  deploymentNode zone
  deploymentNode area {
    #ok
  }
  tag ok
}
`;

const MODEL = `model {
  withBody = service {
    description 'd'
  }
  bare = service
  linked = service
  kinded = boxed
  withBody -> bare 'with body' {
    description 'd'
  }
  bare -> withBody 'no body'
  bare -[styled]-> kinded 'styled'
  linked -> kinded 'extended'
}
model {
  second = service
}
views {
  view v {
    include *
  }
  dynamic view dv {
    bare -> withBody
  }
  deployment view dpv {
    include *
  }
}
`;

const DEPLOY = `deployment {
  zone prod {
    description 'd'
    instanceOf withBody {
      description 'd'
    }
    instanceOf bare
  }
  zone stage
  area region
  prod.withBody -> prod.bare 'with body' {
    description 'd'
  }
  prod.bare -> stage 'no body'
}
deployment {
  zone other
}
`;

const EXT = `model {
  extend linked {
    link https://example.com/ext
  }
  extend linked -> kinded 'extended' {
    #ok
  }
}
deployment {
  extend stage {
    #ok
    zone inner
  }
}
`;

const FILES = { 'spec.c4': SPEC, 'model.c4': MODEL, 'deploy.c4': DEPLOY, 'ext.c4': EXT };

type Links = unknown;
type Fields = Record<string, unknown>;
type LinkList = Array<{ url: string; label?: string }> | undefined;

interface Route {
  /** The public operation */
  op: string;
  /** The destination or target variant */
  name: string;
  /** Call the operation with its base fields and `fields` (overriding them). */
  write(m: LikeC4Mutator, fields: Fields): unknown;
  /** The effective links of the subject the write gives links to. */
  read(m: LikeC4Mutator): LinkList;
}

const OK_URL = 'https://example.com/ok';
const OK = { url: OK_URL };
const TAGGED = { tags: ['ok'] };

const element = (fqn: string) => (m: LikeC4Mutator) => m.getElement(fqn)?.links;
const relationship = (title: string) => (m: LikeC4Mutator) => m.getRelationships().find(r => r.title === title)?.links;
const node = (id: string) => (m: LikeC4Mutator) => m.getDeploymentNode(id)?.links;
const instance = (id: string) => (m: LikeC4Mutator) => m.getDeploymentInstance(id)?.links;
const deploymentRelationship = (title: string) => (m: LikeC4Mutator) =>
  m.listDeploymentRelationships().find(r => r.title === title)?.links;
const kind = (type: 'element' | 'relationship' | 'deploymentNode', name: string) => (m: LikeC4Mutator) => {
  const spec = m.getSpecification()!;
  const details = type === 'element' ? spec.elementKindDetails
    : type === 'relationship' ? spec.relationshipKindDetails : spec.deploymentNodeKindDetails;
  return details.find(d => d.kind === name)?.links;
};
const view = (id: string) => (m: LikeC4Mutator) => m.getView(id)?.links;

function route(op: string, name: string, write: Route['write'], read: Route['read']): Route {
  return { op, name, write, read };
}

const NEW_ELEMENT = { name: 'added', kind: 'service' };
const NEW_NODE = { name: 'added', kind: 'zone' };

/** Every in-scope operation × the destinations and targets it supports (matrix row 1, FOR-PLAN 2). */
const ROUTES: readonly Route[] = [
  route('addElement', 'model block', (m, f) => m.addElement(null, { ...NEW_ELEMENT, ...f } as never), element('added')),
  route('addElement', 'parent body', (m, f) => m.addElement('withBody', { ...NEW_ELEMENT, ...f } as never), element('withBody.added')),
  route('addElement', 'addressed block', (m, f) => m.addElement(null, { ...NEW_ELEMENT, block: { file: 'model.c4', index: 1 }, ...f } as never),
    element('added')),
  route('addElement', 'extend body', (m, f) => m.addElement('linked', { ...NEW_ELEMENT, extend: { file: 'ext.c4' }, ...f } as never),
    element('linked.added')),
  route('updateElement', 'target with a body', (m, f) => m.updateElement('withBody', { ...TAGGED, ...f } as never), element('withBody')),
  route('updateElement', 'target without a body', (m, f) => m.updateElement('bare', { ...TAGGED, ...f } as never), element('bare')),
  route('updateElement', 'links in an extend of another file', (m, f) => m.updateElement('linked', { ...TAGGED, ...f } as never),
    element('linked')),
  route('addRelationship', 'model block', (m, f) => m.addRelationship('withBody', 'linked', 'added', { ...f } as never),
    relationship('added')),
  route('addRelationship', 'addressed block',
    (m, f) => m.addRelationship('withBody', 'linked', 'added', { block: { file: 'model.c4', index: 1 }, ...f } as never),
    relationship('added')),
  route('addRelationship', 'nested in the source body',
    (m, f) => m.addRelationship('withBody', 'linked', 'added', { placement: 'nested', ...f } as never), relationship('added')),
  route('addRelationship', 'extend body',
    (m, f) => m.addRelationship('linked', 'bare', 'added', { extend: { file: 'ext.c4' }, ...f } as never), relationship('added')),
  route('updateRelationship', 'target with a body',
    (m, f) => m.updateRelationship({ source: 'withBody', target: 'bare' }, { ...TAGGED, ...f } as never), relationship('with body')),
  route('updateRelationship', 'target without a body',
    (m, f) => m.updateRelationship({ source: 'bare', target: 'withBody' }, { ...TAGGED, ...f } as never), relationship('no body')),
  route('addDeploymentNode', 'deployment block', (m, f) => m.addDeploymentNode(null, { ...NEW_NODE, ...f } as never), node('added')),
  route('addDeploymentNode', 'parent body', (m, f) => m.addDeploymentNode('prod', { ...NEW_NODE, ...f } as never), node('prod.added')),
  route('addDeploymentNode', 'addressed block',
    (m, f) => m.addDeploymentNode(null, { ...NEW_NODE, block: { file: 'deploy.c4', index: 1 }, ...f } as never), node('added')),
  route('addDeploymentNode', 'extend body',
    (m, f) => m.addDeploymentNode('stage', { ...NEW_NODE, extend: { file: 'ext.c4' }, ...f } as never), node('stage.added')),
  route('updateDeploymentNode', 'target with a body', (m, f) => m.updateDeploymentNode('prod', { ...TAGGED, ...f } as never), node('prod')),
  route('updateDeploymentNode', 'target without a body', (m, f) => m.updateDeploymentNode('region', { ...TAGGED, ...f } as never),
    node('region')),
  route('addDeploymentInstance', 'node body', (m, f) => m.addDeploymentInstance('stage', { element: 'bare', ...f } as never),
    instance('stage.bare')),
  route('addDeploymentInstance', 'extend body',
    (m, f) => m.addDeploymentInstance('stage', { element: 'withBody', extend: { file: 'ext.c4' }, ...f } as never),
    instance('stage.withBody')),
  route('updateDeploymentInstance', 'target with a body',
    (m, f) => m.updateDeploymentInstance('prod.withBody', { ...TAGGED, ...f } as never), instance('prod.withBody')),
  route('updateDeploymentInstance', 'target without a body',
    (m, f) => m.updateDeploymentInstance('prod.bare', { ...TAGGED, ...f } as never), instance('prod.bare')),
  route('addDeploymentRelationship', 'deployment block',
    (m, f) => m.addDeploymentRelationship({ id: 'prod' }, { id: 'stage' }, { title: 'added', ...f } as never),
    deploymentRelationship('added')),
  route('addDeploymentRelationship', 'addressed block',
    (m, f) => m.addDeploymentRelationship({ id: 'prod' }, { id: 'stage' },
      { title: 'added', block: { file: 'deploy.c4', index: 1 }, ...f } as never),
    deploymentRelationship('added')),
  route('addDeploymentRelationship', 'extend body',
    (m, f) => m.addDeploymentRelationship({ id: 'inner' }, { id: 'prod' },
      { title: 'added', extend: { node: 'stage', file: 'ext.c4' }, ...f } as never),
    deploymentRelationship('added')),
  route('addDeploymentRelationship', 'nested in the source body',
    (m, f) => m.addDeploymentRelationship({ id: 'prod' }, { id: 'stage' }, { title: 'added', placement: 'nested', ...f } as never),
    deploymentRelationship('added')),
  route('updateDeploymentRelationship', 'target with a body',
    (m, f) => m.updateDeploymentRelationship({ source: { id: 'prod.withBody' }, target: { id: 'prod.bare' } }, { ...TAGGED, ...f } as never),
    deploymentRelationship('with body')),
  route('updateDeploymentRelationship', 'target without a body',
    (m, f) => m.updateDeploymentRelationship({ source: { id: 'prod.bare' }, target: { id: 'stage' } }, { ...TAGGED, ...f } as never),
    deploymentRelationship('no body')),
  ...(['element', 'relationship', 'deploymentNode'] as const).map(type =>
    route('addKind', type, (m, f) => m.addKind(type, 'addedkind', { ...f } as never), kind(type, 'addedkind'))),
  ...(['element', 'relationship', 'deploymentNode'] as const).map(type =>
    route('addKind', type + ' in an addressed block',
      (m, f) => m.addKind(type, 'addedkind', { block: { file: 'spec.c4', index: 0 }, ...f } as never), kind(type, 'addedkind'))),
  ...([['element', 'boxed', 'service'], ['relationship', 'styled', 'calls'], ['deploymentNode', 'area', 'zone']] as const)
    .flatMap(([type, withBody, bare]) => [
      route('updateKind', type + ' kind with a body', (m, f) => m.updateKind(type, withBody, { ...TAGGED, ...f } as never), kind(type, withBody)),
      route('updateKind', type + ' kind without a body', (m, f) => m.updateKind(type, bare, { ...TAGGED, ...f } as never), kind(type, bare)),
    ]),
  route('addElementExtend', 'file', (m, f) => m.addElementExtend('bare', { file: 'ext.c4', ...TAGGED, ...f } as never), element('bare')),
  route('addElementExtend', 'addressed block',
    (m, f) => m.addElementExtend('bare', { block: { file: 'ext.c4', index: 0 }, ...TAGGED, ...f } as never), element('bare')),
  route('addRelationshipExtend', 'file',
    (m, f) => m.addRelationshipExtend({ source: 'withBody', target: 'bare' }, { file: 'ext.c4', ...TAGGED, ...f } as never),
    relationship('with body')),
  route('addRelationshipExtend', 'addressed block',
    (m, f) => m.addRelationshipExtend({ source: 'withBody', target: 'bare' },
      { block: { file: 'ext.c4', index: 0 }, ...TAGGED, ...f } as never),
    relationship('with body')),
  route('addDeploymentExtend', 'addressed block',
    (m, f) => m.addDeploymentExtend('prod', { block: { file: 'ext.c4', index: 0 }, ...TAGGED, ...f } as never), node('prod')),
  route('addDeploymentExtend', 'file', (m, f) => m.addDeploymentExtend('prod', { file: 'ext.c4', ...TAGGED, ...f } as never), node('prod')),
  route('updateElementExtend', 'authored extension',
    (m, f) => m.updateElementExtend({ fqn: 'linked', file: 'ext.c4' }, { ...TAGGED, ...f } as never), element('linked')),
  route('updateRelationshipExtend', 'authored extension',
    (m, f) => m.updateRelationshipExtend({ source: 'linked', target: 'kinded', file: 'ext.c4' }, { ...TAGGED, ...f } as never),
    relationship('extended')),
  route('updateDeploymentExtend', 'authored extension',
    (m, f) => m.updateDeploymentExtend({ node: 'stage', file: 'ext.c4' }, { ...TAGGED, ...f } as never), node('stage')),
  ...(['element', 'dynamic', 'deployment'] as const).map(type =>
    route('addView', type + ' view', (m, f) => m.addView({ id: 'added', type, ...f } as never), view('added'))),
  ...(['element', 'dynamic', 'deployment'] as const).map(type =>
    route('addView', type + ' view in an addressed block',
      (m, f) => m.addView({ id: 'added', type, block: { file: 'model.c4', index: 0 }, ...f } as never), view('added'))),
  ...([['element', 'v'], ['dynamic', 'dv'], ['deployment', 'dpv']] as const).map(([type, id]) =>
    route('updateView', type + ' view', (m, f) => m.updateView(id, { ...TAGGED, ...f } as never), view(id))),
];

/** One route per operation (the first of the table). */
const PRIMARY: readonly Route[] = ROUTES.filter((r, i) => ROUTES.findIndex(other => other.op === r.op) === i);

/** The nine operations indexed before lc4m-15.78. */
const INDEXED = new Set([
  'addKind', 'updateKind', 'addElementExtend', 'addRelationshipExtend',
  'updateElementExtend', 'updateRelationshipExtend', 'updateDeploymentExtend', 'addView', 'updateView',
]);
/** Extension patches: their C4 rejection names no value (unchanged, spec D3). */
const PATCHES = new Set(['updateElementExtend', 'updateRelationshipExtend', 'updateDeploymentExtend']);

const fresh = () => LikeC4Mutator.fromFiles(FILES);

/** What `run` throws; `undefined` when it returns. */
function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (caught) {
    return caught;
  }
  return undefined;
}

/** Run `write` on a fresh mutator; it must throw an `InvalidWriteError` on `field` and change no file text. */
function rejected(r: Route, fields: Fields, field: string): InvalidWriteError {
  const m = fresh();
  const before = m.serialize();
  let error: unknown;
  try {
    r.write(m, fields);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(InvalidWriteError);
  expect((error as InvalidWriteError).field).toBe(field);
  expect(m.serialize()).toEqual(before);
  return error as InvalidWriteError;
}

/** The detail `addView` gives for `links` (the views' text, plan D3). */
function viewDetail(links: Links): string {
  const error = thrown(() => fresh().addView({ id: 'probe', type: 'element', links } as never));
  if (!(error instanceof InvalidWriteError)) throw new Error('addView accepted the links it must reject: ' + String(error));
  return error.detail;
}

/** A value `JSON.stringify` rejects and `String` names. */
const BIG = 12345678901234567890n;
const cyclic = (): object => {
  const value: { self?: object } = {};
  value.self = value;
  return value;
};
/** A value both `JSON.stringify` and `String` reject (plan D4). */
const unnameable = () => ({ toString: 0, n: 1n });

/**
 * The detail names the value: it holds `named` — for a value that neither
 * `JSON.stringify` nor `String` names, its type `object` alone, without the
 * text `String` would give (plan D4).  The wording around it is not asserted.
 */
function expectNamed(detail: string, named: string): void {
  expect(detail).toContain(named);
  if (named === TYPE_ONLY) expect(detail).not.toContain('[object Object]');
}
const TYPE_ONLY = 'object';

describe('C1: a malformed URL is an InvalidWriteError on links[i].url (row 1: US-1, SC-001, SC-006, ИНВ-1, ИНВ-2)', () => {
  const links = [OK, { url: 'bad url' }];

  it.each(ROUTES)('$op ($name): links[1].url with the views\' detail, files unchanged', r => {
    const error = rejected(r, { links }, 'links[1].url');
    expect(error.detail).toContain('"bad url"');
    expect(error.detail).toBe(viewDetail(links));
  });
});

describe('library order: index order, url before label (row 2: US-1, US-5 library rule)', () => {
  const cases: Array<{ title: string; links: Links; field: string }> = [
    { title: 'two malformed URLs', links: [{ url: 'bad url' }, { url: 'x y' }], field: 'links[0].url' },
    { title: 'a malformed URL then an empty one', links: [{ url: 'bad url' }, { url: '' }], field: 'links[0].url' },
    { title: 'a malformed URL and a bad label in one link', links: [{ url: 'bad url', label: false }], field: 'links[0].url' },
    { title: 'a bad label then a malformed URL', links: [{ url: OK_URL, label: false }, { url: 'bad url' }], field: 'links[0].label' },
  ];
  it.each(PRIMARY.flatMap(r => cases.map(c => ({ ...c, r, op: r.op }))))('$op: $title → $field', ({ r, links, field }) => {
    rejected(r, { links }, field);
  });
});

describe('the accepted URL forms do not change (row 3: US-1, ИНВ-4)', () => {
  const urls = ['https://example.com\n evil = actor', 'https://example.com/a b', 'example.com', './a', 'mailto:me@example.com'];
  it.each(PRIMARY.flatMap(r => urls.map(url => ({ r, op: r.op, url }))))('$op rejects $url', ({ r, url }) => {
    const m = fresh();
    const before = m.serialize();
    let error: unknown;
    try {
      r.write(m, { links: [{ url }] });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('links[0].url');
    expect((error as InvalidWriteError).detail).toContain(JSON.stringify(url));
    expect(m.serialize()).toEqual(before);
    expect(m.getElement('evil')).toBeNull();
  });
});

describe('C2: a missing URL is rejected on links[i].url (row 4: US-2, SC-005, ОСТ-план-1)', () => {
  const values: Array<{ title: string; item: () => object; named: string }> = [
    { title: 'absent', item: () => ({}), named: 'undefined' },
    { title: 'undefined', item: () => ({ url: undefined }), named: 'undefined' },
    { title: 'empty', item: () => ({ url: '' }), named: '""' },
    { title: 'a number', item: () => ({ url: 12345 }), named: '12345' },
    { title: 'null', item: () => ({ url: null }), named: 'null' },
    { title: 'a one-string array', item: () => ({ url: ['https://x.io'] }), named: '["https://x.io"]' },
    { title: 'a BigInt', item: () => ({ url: BIG }), named: '12345678901234567890' },
    { title: 'a cyclic object', item: () => ({ url: cyclic() }), named: '[object Object]' },
    { title: 'an unnameable value', item: () => ({ url: unnameable() }), named: TYPE_ONLY },
  ];
  it.each(ROUTES.flatMap(r => values.map(v => ({ ...v, r, op: r.op, name: r.name }))))(
    '$op ($name): url $title', ({ r, item, named }) => {
      const error = rejected(r, { links: [OK, item()] }, 'links[1].url');
      expectNamed(error.detail, named);
    },
  );
});

describe('C2a: a position that holds no link object is rejected on its own links[i].url (row 5: US-2, SC-005, ОСТ-спека-2)', () => {
  const lists: Array<{ title: string; links: () => unknown[] }> = [
    { title: 'null', links: () => [OK, null, OK] },
    { title: 'a string', links: () => [OK, 'https://x.io', OK] },
    { title: 'a number', links: () => [OK, 5, OK] },
    { title: 'an empty position of a sparse array', links: () => [OK, , OK] },
    {
      title: 'an empty position of a sparse array whose prototype holds a link there',
      links: () => Object.setPrototypeOf([OK, , OK], Object.setPrototypeOf([, OK], Array.prototype)) as unknown[],
    },
  ];
  it.each(ROUTES.flatMap(r => lists.map(l => ({ ...l, r, op: r.op, name: r.name }))))(
    '$op ($name): item $title', ({ r, links }) => {
      rejected(r, { links: links() }, 'links[1].url');
    },
  );
});

describe('C3: a label that is not a string is rejected on links[i].label (row 6: US-2, SC-005, ОСТ-план-1)', () => {
  const values: Array<{ title: string; label: () => unknown; named: string }> = [
    { title: 'null', label: () => null, named: 'null' },
    { title: 'false', label: () => false, named: 'false' },
    { title: '0', label: () => 0, named: '0' },
    { title: 'an object', label: () => ({}), named: '{}' },
    { title: 'a BigInt', label: () => BIG, named: '12345678901234567890' },
    { title: 'a cyclic object', label: () => cyclic(), named: '[object Object]' },
    { title: 'an unnameable value', label: () => unnameable(), named: TYPE_ONLY },
  ];
  it.each(ROUTES.flatMap(r => values.map(v => ({ ...v, r, op: r.op, name: r.name }))))(
    '$op ($name): label $title', ({ r, label, named }) => {
      const error = rejected(r, { links: [OK, { url: OK_URL, label: label() }] }, 'links[1].label');
      expectNamed(error.detail, named);
    },
  );
});

describe('C4: links that are not an array are rejected on links (row 7: US-2, SC-005, ОСТ-спека-2, ОСТ-план-1)', () => {
  const values: Array<{ title: string; links: () => unknown; named: string; rendered: boolean }> = [
    { title: 'null', links: () => null, named: 'null', rendered: true },
    { title: 'an object', links: () => ({}), named: '{}', rendered: true },
    { title: 'a string', links: () => 'https://x.io', named: '"https://x.io"', rendered: true },
    { title: 'a number', links: () => 5, named: '5', rendered: true },
    { title: 'a BigInt', links: () => BIG, named: '12345678901234567890', rendered: false },
    { title: 'a cyclic object', links: () => cyclic(), named: '[object Object]', rendered: false },
    { title: 'an unnameable value', links: () => unnameable(), named: TYPE_ONLY, rendered: false },
  ];
  it.each(ROUTES.flatMap(r => values.map(v => ({ ...v, r, op: r.op, name: r.name }))))(
    '$op ($name): links $title', ({ r, links, named, rendered }) => {
      const error = rejected(r, { links: links() }, 'links');
      if (PATCHES.has(r.op)) return;
      expectNamed(error.detail, named);
      if (rendered) expect(error.detail).toBe(viewDetail(links()));
    },
  );
});

describe('special cases (row 8: US-2, ИНВ-1, empty links)', () => {
  it('updateElement with links: null on a bodyless element whose links live in an extend of another file changes neither file', () => {
    const m = fresh();
    const links = m.getElement('linked')!.links;
    expect(links).toEqual([{ url: 'https://example.com/ext' }]);
    const before = m.serialize();
    let error: unknown;
    try {
      m.updateElement('linked', { links: null } as never);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('links');
    expect(m.serialize()).toEqual(before);
    expect(m.getElement('linked')!.links).toEqual(links);
  });

  it.each([['boxed', 'a kind with a body'], ['service', 'a kind without a body']])('updateKind with links: null on %s (%s) → links', name => {
    const m = fresh();
    const before = m.serialize();
    const error = thrown(() => m.updateKind('element', name, { links: null } as never));
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('links');
    expect(m.serialize()).toEqual(before);
  });

  it('addDeploymentExtend whose only contribution is links: null is rejected on links, not for lack of a contribution', () => {
    const m = fresh();
    const before = m.serialize();
    const error = thrown(() => m.addDeploymentExtend('prod', { file: 'ext.c4', links: null } as never));
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('links');
    expect(m.serialize()).toEqual(before);
  });

  it('addDeploymentExtend whose only contribution is links: [] is still refused on tags', () => {
    const m = fresh();
    const before = m.serialize();
    const error = thrown(() => m.addDeploymentExtend('prod', { file: 'ext.c4', links: [] }));
    expect(error).toBeInstanceOf(InvalidWriteError);
    expect((error as InvalidWriteError).field).toBe('tags');
    expect(m.serialize()).toEqual(before);
  });
});

describe('calls without link defects write as before (row 9: ИНВ-4, SC-008, undefined counts as omitted)', () => {
  it.each(ROUTES)('$op ($name): links: undefined writes the text of a call without links', r => {
    const omitted = fresh();
    r.write(omitted, {});
    const undefinedLinks = fresh();
    r.write(undefinedLinks, { links: undefined });
    expect(undefinedLinks.serialize()).toEqual(omitted.serialize());
  });

  it.each(ROUTES)('$op ($name): label: undefined writes the text of a link without a label', r => {
    const plain = fresh();
    r.write(plain, { links: [{ url: OK_URL }] });
    const undefinedLabel = fresh();
    r.write(undefinedLabel, { links: [{ url: OK_URL, label: undefined }] });
    expect(undefinedLabel.serialize()).toEqual(plain.serialize());
  });

  it.each(ROUTES)('$op ($name): a valid link with a label is written and read back', r => {
    const m = fresh();
    const before = m.serialize();
    r.write(m, { links: [{ url: OK_URL, label: 'Docs' }] });
    const after = m.serialize();
    expect(after).not.toEqual(before);
    expect(Object.values(after).join('')).toContain("link https://example.com/ok 'Docs'");
    expect(r.read(m)).toContainEqual({ url: OK_URL, label: 'Docs' });
  });
});

describe('the exported generators keep their plain error (row 10: Scope, plan D6)', () => {
  it.each([
    ['generateElement', () => generateElement({ indent: '', name: 'svc', kind: 'service', links: [{ url: 'bad url' }] })],
    ['generateRelationship', () => generateRelationship({ indent: '', source: 'a', target: 'b', links: [{ url: 'bad url' }] })],
  ] as const)('%s rejects a malformed URL with an Error that is not an InvalidWriteError', (_name, generate) => {
    let error: unknown;
    try {
      generate();
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(InvalidWriteError);
  });
});

describe('the indexed operations keep tags before links (row 21: US-5, SC-007)', () => {
  it.each(PRIMARY.filter(r => INDEXED.has(r.op)))('$op: a bad tag and a malformed URL → tags[0]', r => {
    rejected(r, { tags: ['bad tag'], links: [{ url: 'bad url' }] }, 'tags[0]');
  });
});
