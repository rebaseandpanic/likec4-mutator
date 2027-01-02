/**
 * P3 ≡ LikeC4 (lc4m-59 P3, FOR-PLAN Codex r1 #7, ОСТ-3-2; row R072 of the
 * lc4m-59 test matrix): the synchronous classification of a write's id
 * (`src/query/generated-views.ts`) against the views LikeC4 1.60.0
 * generates for the same sources.
 *
 * Expected sides: per fixture, the native set written literally, and the
 * same set read from LikeC4's model data ({@link nativeGeneratedViews}, the
 * views without `docUri` of the joined data the public `parseModel`
 * materializes).  The candidates are every id of the literal set, the
 * fixture's explicit negative ids, `index`, `nope`, the `__` id of each
 * element and each authored id.  Classification is compared only for
 * candidates with no authored declaration: in the set → `generated-view`,
 * not in it → the released "no such view", a failed native build →
 * `generated-views-unavailable`; a candidate with one authored declaration
 * is selected (and edited, unless its file is one no write may change), a
 * duplicated one is refused by P6 as a duplicate.
 */
import { describe, expect, it } from 'vitest';
import { GeneratedViewsUnavailableError, InvalidWriteError, LikeC4Mutator, LikeC4Workspace, ViewIdentityError } from '../../src/index.js';
import { nativeGeneratedViews } from '../helpers/likec4-model.js';

const SLOW = { timeout: 120_000 };

type Files = Record<string, string>;

const SP = 'specification { element system }\n';
const S = SP + 'model { app = system }\n';
const SO = SP + 'model {\n  app = system\n  other = system\n}\n';
const AB = SP + 'model {\n  a = system {\n    b = system\n  }\n  a_b = system\n}\n';
const BAD_COLOUR = 'specification {\n  color broken #1' + '0'.repeat(100) + '\n}\n';
const GOOD_COLOUR = 'specification {\n  color broken #ff0000\n}\n';

/** A provider whose `target` has an `extend` with metadata key `key`, imported by `consumer`. */
const provider = (key: string, target = 'app') =>
  SP + `model {\n  app = system {\n    inner = system\n  }\n  lib = system\n}\nmodel {\n  extend ${target} {\n    metadata {\n      ${key} 'x'\n    }\n  }\n}\n`;
const consumer = (imported: string) => `import ${imported} from 'provider'\n` + SP + `model {\n  svc = system\n  svc -> ${imported}\n}\n`;

interface ProjectFixture {
  name: string;
  implicitViews?: boolean;
  /** `include.paths` of the project's configuration */
  include?: string[];
  files: Files;
}

interface Fixture {
  name: string;
  /** Flat sources; otherwise a workspace of `projects` bound to `select` */
  flat?: Files;
  projects?: ProjectFixture[];
  select?: string;
  /** Files of the workspace outside every project folder (read through `include`) */
  shared?: Files;
  /** The native generated ids in LikeC4's order, or `failed` */
  expected: string[] | 'failed';
  /** Ids LikeC4 does not generate here that the fixture is about */
  negatives?: string[];
  /** Authored ids whose file no write may change (a parse error, or read-only in the project): selected, but the write is refused */
  unwritable?: string[];
  /** The read's refusal carries the message of LikeC4's own failure on the same sources */
  nativeMessage?: boolean;
}

/** One project `app` with `implicitViews: true`. */
const implicit = (source: string): Pick<Fixture, 'projects' | 'select'> => ({ projects: [{ name: 'app', implicitViews: true, files: { 'm.c4': source } }], select: 'app' });

const join = (name: string, key: string, imported: string, expected: Fixture['expected'], target = 'app', extra = ''): Fixture => ({
  name,
  projects: [{ name: 'provider', files: { 'a.c4': provider(key, target) + extra } }, { name: 'consumer', files: { 'b.c4': consumer(imported) } }],
  select: 'consumer',
  expected,
});

const DSP = 'specification {\n  element system\n  deploymentNode node\n}\n';
const DEPLOY_GHOST = 'deployment {\n  n = node {\n    i = instanceOf ghost\n  }\n}\n';
const DEPLOY_REMOTE = 'deployment {\n  n = node {\n    i = instanceOf remote\n  }\n}\n';
/** A model with `app` and its child `c`, for deployment ids declared twice with both types. */
const DUP = DSP + 'model {\n  app = system {\n    c = system\n  }\n}\n';

/** A provider `remote` of `kind`, imported by a consumer with implicit views whose `local` has `relation`, plus `extra`. */
const materialize = (name: string, kind: string, relation: string, expected: Fixture['expected'], extra = ''): Fixture => ({
  name,
  projects: [
    { name: 'provider', files: { 'a.c4': DSP + `model {\n  remote = ${kind}\n}\n` } },
    { name: 'consumer', implicitViews: true, files: { 'b.c4': "import remote from 'provider'\n" + DSP + `model {\n  local = system\n  ${relation}\n}\n` + extra } },
  ],
  select: 'consumer',
  expected,
});

/** A specification with element kind `system`, deployment node kind `zone` and `kinds`. */
const DZ = (kinds = '') => `specification {\n  element system\n  deploymentNode zone\n${kinds}}\n`;
/** The provider of lc4m-15.76: `remote` with a child `leaf` and a child `mid` that has its own `leaf`. */
const REMOTE = DZ() + 'model {\n  remote = system {\n    leaf = system\n    mid = system {\n      leaf = system\n    }\n  }\n}\n';

/** Where the consumer of {@link descendant} writes its deployment relationships, and what it adds. */
interface DescendantSource {
  /** Lines at the top level of the `deployment` block */
  top?: string;
  /** Lines in the body of the node `prod` */
  prod?: string;
  /** One line in the body of the instance `prod.replica` */
  replica?: string;
  /** Text after the `deployment` block */
  after?: string;
  /** Lines added to the `model` block */
  model?: string;
  /** Lines added to the specification */
  kinds?: string;
  /** Declare `prod.deep = instanceOf remote.mid` (default true) */
  deep?: boolean;
}

/** The consumer `app`: imports `remote`, has `local`, `prod` hosts an instance of `remote` and of `remote.mid`, `origin` is a plain zone. */
const descendantSource = ({ top = '', prod = '', replica, after = '', model = '', kinds = '', deep = true }: DescendantSource): string =>
  "import remote from 'provider'\n" + DZ(kinds) + `model {\n  local = system\n${model}}\n` +
  'deployment {\n  prod = zone {\n    replica = instanceOf remote' + (replica === undefined ? '' : ` {\n      ${replica}\n    }`) + '\n' +
  (deep ? '    deep = instanceOf remote.mid\n' : '') + prod + '  }\n  origin = zone\n' + top + '}\n' + after;

/** lc4m-15.76: the consumer `app` with implicit views, bound, beside `provider`. */
const descendant = (name: string, source: DescendantSource, expected: Fixture['expected']): Fixture => ({
  name,
  projects: [{ name: 'provider', files: { 'a.c4': REMOTE } }, { name: 'app', implicitViews: true, files: { 'b.c4': descendantSource(source) } }],
  select: 'app',
  expected,
  nativeMessage: expected === 'failed',
});

/**
 * A read-only file of the workspace, `shared/v.c4`, included by projects
 * `pa` and `pb` with implicit views: its `view detail of x` links to the
 * root `x` in `pa` and to nothing in `pb`, whose `x` is `y.x`.
 */
const shared = (select: string, expected: string[], negatives: string[]): Fixture => ({
  name: `a shared file whose of links differently, bound to ${select}`,
  projects: [
    { name: 'pa', implicitViews: true, include: ['../shared'], files: { 'a.c4': SP + 'model {\n  x = system\n  y = system\n}\n' } },
    { name: 'pb', implicitViews: true, include: ['../shared'], files: { 'b.c4': SP + 'model {\n  y = system {\n    x = system\n  }\n}\n' } },
  ],
  shared: { 'shared/v.c4': 'views {\n  view detail of x { include * }\n}\n' },
  select,
  expected,
  negatives,
  unwritable: ['detail'],
});

const FIXTURES: Fixture[] = [
  { name: 'view detail of app twice, impl', ...implicit(S + 'views {\n  view detail of app { include * }\n  view detail of app { include * }\n}\n'), expected: ['index'] },
  { name: 'view this of app with element other, impl', ...implicit(SO + 'views {\n  view this of app { include * }\n}\n'), expected: ['index', '__other'] },
  { name: 'an unresolved of and an unresolved extends stay, impl', ...implicit(SO + 'views {\n  view v of nope { include * }\n  view w extends missing { include * }\n}\n'), expected: ['index', '__app', '__other'] },
  { name: 'view index of nope, impl', ...implicit(S + 'views {\n  view index of nope { include * }\n}\n'), expected: ['__app'] },
  { name: 'an element of an undeclared kind, impl', ...implicit(SP + 'model {\n  app = system\n  x = undeclared\n}\n'), expected: ['index', '__app'] },
  { name: 'an authored __app, impl', ...implicit(S + 'views {\n  view __app { include * }\n}\n'), expected: ['index'] },
  { name: 'a bodyless view index', flat: { 'a.c4': S + 'views {\n  view index\n}\n' }, expected: ['index'] },
  { name: 'index extends missing', flat: { 'a.c4': S + 'views {\n  view index extends missing { include * }\n}\n' }, expected: ['index'] },
  { name: 'index extends a bodyless parent', flat: { 'a.c4': S + 'views {\n  view parent\n  view index extends parent { include * }\n}\n' }, expected: [] },
  { name: 'a bodyless dynamic view index', flat: { 'a.c4': S + 'views {\n  dynamic view index\n}\n' }, expected: ['index'] },
  { name: 'a bodyless deployment view index', flat: { 'a.c4': S + 'views {\n  deployment view index\n}\n' }, expected: ['index'] },
  { name: 'a bodyless dynamic view __app, impl', ...implicit(S + 'views {\n  dynamic view __app\n}\n'), expected: ['index', '__app'] },
  { name: 'a bodyless view detail of app, impl', ...implicit(S + 'views {\n  view detail of app\n}\n'), expected: ['index', '__app'] },
  { name: 'a.b and a_b, impl', ...implicit(AB), expected: ['index', '__a', '__a_b'] },
  { name: 'a.b and a_b with view x of a_b, impl', ...implicit(AB + 'views {\n  view x of a_b { include * }\n}\n'), expected: ['index', '__a', '__a_b'] },
  {
    name: 'a semantic error and a recovered syntax error',
    flat: { 'a.c4': SP + 'model {\n  app = system\n  ghost = unknownkind\n}\nviews {\n  view v {\n    include *\n  }\n}\n', 'b.c4': 'model {\n  app ->\n}\n' },
    expected: ['index'],
  },
  { name: 'an invalid custom colour', flat: { 'a.c4': S + BAD_COLOUR }, expected: 'failed' },
  { name: 'a colour invalid, then valid in a later file', flat: { 'a.c4': S + BAD_COLOUR, 'b.c4': GOOD_COLOUR }, expected: ['index'] },
  { name: 'a colour valid, then invalid in a later file', flat: { 'a.c4': S + GOOD_COLOUR, 'b.c4': BAD_COLOUR }, expected: 'failed' },
  join('the join of an extend with metadata key toString', 'toString', 'app', 'failed'),
  join('the join control importing lib', 'toString', 'lib', ['index']),
  join('the join of a descendant extend with metadata key constructor (audit)', 'constructor', 'app', 'failed', 'app.inner'),
  join('the join with metadata key __proto__ (audit)', '__proto__', 'app', ['index']),
  // The relationship to the element the failed provider does not bring fails `parseModel`.
  join('the join from a provider whose own build fails (audit)', 'toString', 'app', 'failed', 'app', BAD_COLOUR),
  join('the join of an extend whose metadata has toString and another key', "toString 'x'\n      foo", 'app', 'failed'),
  {
    name: 'the join without a relationship from a provider whose own build fails',
    projects: [{ name: 'provider', files: { 'a.c4': provider('toString') + BAD_COLOUR } }, { name: 'consumer', files: { 'b.c4': "import app from 'provider'\n" + SP + 'model {\n  svc = system\n}\n' } }],
    select: 'consumer',
    expected: ['index'],
  },
  {
    name: 'the join of an extend with metadata key toString, two roots imported',
    projects: [{ name: 'provider', files: { 'a.c4': provider('toString') } }, { name: 'consumer', files: { 'b.c4': "import { app, lib } from 'provider'\n" + SP + 'model {\n  svc = system\n}\n' } }],
    select: 'consumer',
    expected: 'failed',
  },
  {
    name: 'the join of an extend with metadata key toString, beside a provider file without one',
    projects: [{ name: 'provider', files: { 'a.c4': provider('toString'), 'b.c4': 'model {\n}\n' } }, { name: 'consumer', files: { 'b.c4': consumer('app') } }],
    select: 'consumer',
    expected: 'failed',
  },
  {
    name: 'a relationship to one of two imported roots',
    projects: [
      { name: 'provider', files: { 'a.c4': SP + 'model {\n  app = system\n  lib = system\n}\n' } },
      { name: 'consumer', files: { 'b.c4': "import { app, lib } from 'provider'\n" + SP + 'model {\n  svc = system\n  svc -> app\n}\n' } },
    ],
    select: 'consumer',
    expected: ['index'],
  },
  {
    name: 'a relationship to a descendant of an imported element',
    projects: [
      { name: 'provider', files: { 'a.c4': SP + 'model {\n  app = system {\n    inner = system\n  }\n}\n' } },
      { name: 'consumer', files: { 'b.c4': "import app from 'provider'\n" + SP + 'model {\n  svc = system\n  svc -> app.inner\n}\n' } },
    ],
    select: 'consumer',
    expected: ['index'],
  },
  {
    name: 'index extends a name only a dynamic view declares',
    flat: { 'a.c4': S + "views {\n  dynamic view d { title 'D' }\n  view index extends d { include * }\n}\n" },
    expected: ['index'],
  },
  {
    name: 'bound colour order: m9 invalid, m10 valid',
    projects: [{ name: 'app', files: { 'm10.c4': S + GOOD_COLOUR, 'm9.c4': BAD_COLOUR } }],
    select: 'app',
    expected: ['index'],
  },
  {
    name: 'bound colour order: m9 valid, m10 invalid',
    projects: [{ name: 'app', files: { 'm10.c4': S + BAD_COLOUR, 'm9.c4': GOOD_COLOUR } }],
    select: 'app',
    expected: 'failed',
  },
  // LikeC4 orders documents naturally per `/` segment: m9 before m10, a/b.c4 before a.c4.
  { name: 'flat colour order: m9 valid, m10 invalid', flat: { 'm10.c4': S + BAD_COLOUR, 'm9.c4': GOOD_COLOUR }, expected: 'failed' },
  { name: 'flat colour order: a/b.c4 invalid before a.c4 valid', flat: { 'a.c4': S + GOOD_COLOUR, 'a/b.c4': BAD_COLOUR }, expected: ['index'] },
  {
    name: 'flat colour order: tied paths keep the later valid declaration',
    flat: { 'a9007199254740993.c4': BAD_COLOUR, 'a9007199254740992.c4': S + GOOD_COLOUR },
    expected: ['index'],
  },
  {
    name: 'flat colour order: tied paths keep the later invalid declaration',
    flat: { 'a9007199254740992.c4': S + GOOD_COLOUR, 'a9007199254740993.c4': BAD_COLOUR },
    expected: 'failed',
  },
  { name: 'an import name at an unmodelled place is no unrecovered text', flat: { 'a.c4': "import ghost from 'provider'\n" + S }, expected: ['index'], negatives: ['ghost'] },
  { name: 'a child of an element of an undeclared kind named tags, impl', ...implicit(SP + 'model {\n  app = system\n  tags = undeclared {\n    x = system\n  }\n}\n'), expected: ['index', '__app'], negatives: ['__tags_x'] },
  { name: 'an element and a deployment node the parser left without a kind', flat: { 'a.c4': DSP + 'model {\n  app =\n}\ndeployment {\n  n =\n}\n' }, expected: ['index'] },
  { name: 'an rgb colour declared first wins over a later invalid one in its file', flat: { 'a.c4': S + 'specification {\n  color c rgb(10, 20, 30)\n  color c #1' + '0'.repeat(100) + '\n}\n' }, expected: ['index'] },
  { name: 'rgba colours with a float, a small float and a percent alpha', flat: { 'a.c4': S + 'specification {\n  color c1 rgba(10, 20, 30, 0.5)\n  color c2 rgba(10, 20, 30, 0.00001)\n  color c3 rgba(10, 20, 30, 50%)\n}\n' }, expected: ['index'] },
  { name: 'an rgba alpha that renders as 1e-7 fails', flat: { 'a.c4': S + 'specification {\n  color c rgba(10, 20, 30, 0.0000001)\n}\n' }, expected: 'failed' },
  { name: 'a colour declared without a literal leaves its name to a later invalid one', flat: { 'a.c4': S + 'specification {\n  color c\n  color c #1' + '0'.repeat(100) + '\n}\n' }, expected: 'failed' },
  { name: 'a lone colour declared without a literal', flat: { 'a.c4': S + 'specification {\n  color c\n}\n' }, expected: ['index'] },
  { name: 'an extend of a relationship to toString of an undeclared kind (audit)', flat: { 'a.c4': SP + "model {\n  a = system\n  toString = unknownKind\n  extend a -> toString {\n    metadata {\n      k 'v'\n    }\n  }\n}\n" }, expected: ['index'] },
  { name: 'a relationship whose source does not resolve', flat: { 'a.c4': S + 'model {\n  ghost -> app\n}\n' }, expected: ['index'] },
  { name: 'elements named toString and __proto__, impl (audit)', ...implicit(SP + 'model {\n  toString = system\n  __proto__ = system\n}\n'), expected: ['index', '__toString'] },
  { name: 'a child of __proto__, impl (audit)', ...implicit(SP + 'model {\n  __proto__ = system {\n    x = system\n  }\n}\n'), expected: 'failed', negatives: ['____proto___x'] },
  {
    name: 'view detail of a, with a declared in two other files, impl',
    projects: [{ name: 'app', implicitViews: true, files: { 'a.c4': SP + 'model { a = system }\n', 'b.c4': SP + 'model { a = system }\n', 'c.c4': 'views {\n  view detail of a { include * }\n}\n' } }],
    select: 'app',
    expected: ['index'],
    negatives: ['__a'],
  },
  { name: 'view detail of a, with a declared twice in its file, impl', ...implicit(SP + 'model {\n  a = system\n  a = system\n}\nviews {\n  view detail of a { include * }\n}\n'), expected: ['index'], negatives: ['__a'] },
  {
    name: 'an error inside the of that still links a.b, impl',
    ...implicit(SP + 'model {\n  a = system {\n    b = system\n  }\n}\nviews {\n  view detail of a.%b { include * }\n}\n'),
    expected: ['index', '__a'],
    negatives: ['__a_b'],
    unwritable: ['detail'],
  },
  shared('pa', ['index', '__y'], ['__x', '__y_x']),
  shared('pb', ['index', '__y', '__y_x'], ['__x']),
  { name: 'view detail of a. (an empty final segment), impl', ...implicit(SP + 'model { a = system }\nviews {\n  view detail of a. { include * }\n}\n'), expected: ['index', '__a'], unwritable: ['detail'] },
  materialize('parseModel: a relationship to an imported element of an undeclared kind, impl', 'unknownKind', 'local -> remote', 'failed'),
  materialize('parseModel control: the imported element of a declared kind, impl', 'system', 'local -> remote', ['index', '__local']),
  materialize('parseModel: an instance of an imported element of an undeclared kind, impl', 'unknownKind', '', 'failed', DEPLOY_REMOTE),
  materialize('parseModel control: an imported element of an undeclared kind with no relationship, impl', 'unknownKind', '', ['index', '__local']),
  { name: 'parseModel: an instance of an element of an undeclared kind', flat: { 'a.c4': DSP + 'model {\n  ghost = unknownKind\n}\n' + DEPLOY_GHOST }, expected: 'failed' },
  { name: 'parseModel control: an instance of an element of a declared kind', flat: { 'a.c4': DSP + 'model {\n  ghost = system\n}\n' + DEPLOY_GHOST }, expected: ['index'] },
  {
    name: 'parseModel: a deployment relationship into an element of an undeclared kind of an instance',
    flat: { 'a.c4': DSP + 'model {\n  app = system {\n    x = system\n    g = unknownKind\n  }\n}\ndeployment {\n  n = node {\n    i = instanceOf app\n  }\n  n.i.x -> n.i.g\n}\n' },
    expected: 'failed',
  },
  { name: 'parseModel: a relationship to toString of an undeclared kind (audit)', flat: { 'a.c4': SP + 'model {\n  a = system\n  toString = unknownKind\n  a -> toString\n}\n' }, expected: 'failed' },
  { name: 'parseModel control: a relationship to an element of an undeclared kind', flat: { 'a.c4': SP + 'model {\n  a = system\n  b = unknownKind\n  a -> b\n}\n' }, expected: ['index'] },
  // A deployment id declared twice: the later declaration the builder reduces overwrites the earlier one (N1).
  {
    name: 'parseModel: an instance overwrites the node that is the parent of a kept node',
    flat: { 'a.c4': DUP + 'deployment {\n  n = node {\n    x = node {\n      y = node\n    }\n    x = instanceOf app\n  }\n}\n' },
    expected: 'failed',
  },
  {
    name: 'parseModel control: the parent node declared once',
    flat: { 'a.c4': DUP + 'deployment {\n  n = node {\n    x = node {\n      y = node\n    }\n  }\n}\n' },
    expected: ['index'],
  },
  {
    name: 'parseModel control: a node overwrites an instance, and the kept child has a node parent',
    flat: { 'a.c4': DUP + 'deployment {\n  n = node {\n    x = instanceOf app\n    x = node {\n      y = node\n    }\n  }\n}\n' },
    expected: ['index'],
  },
  {
    name: 'parseModel: a later document overwrites the parent node with an instance',
    flat: {
      'a.c4': DUP + 'deployment {\n  n = node {\n    x = node {\n      y = node\n    }\n  }\n}\n',
      'b.c4': 'deployment {\n  extend n {\n    x = instanceOf app\n  }\n}\n',
    },
    expected: 'failed',
  },
  {
    name: 'parseModel control: a later document overwrites the instance with the parent node',
    flat: {
      'a.c4': DUP + 'deployment {\n  n = node {\n    x = instanceOf app\n  }\n}\n',
      'b.c4': 'deployment {\n  extend n {\n    x = node {\n      y = node\n    }\n  }\n}\n',
    },
    expected: ['index'],
  },
  // Breadth first: the top-level `extend n.m` yields its x before the x of m's body.
  {
    name: 'parseModel: breadth first, the instance in the body overwrites the parent node of the extend',
    flat: { 'a.c4': DUP + 'deployment {\n  n = node {\n    m = node {\n      x = instanceOf app\n    }\n  }\n  extend n.m {\n    x = node {\n      y = node\n    }\n  }\n}\n' },
    expected: 'failed',
  },
  {
    name: 'parseModel control: breadth first, the node in the body overwrites the instance of the extend',
    flat: { 'a.c4': DUP + 'deployment {\n  n = node {\n    m = node {\n      x = node {\n        y = node\n      }\n    }\n  }\n  extend n.m {\n    x = instanceOf app\n  }\n}\n' },
    expected: ['index'],
  },
  // The step into an element: LikeC4 links no reference through a duplicated id, so the relationship is dropped.
  {
    name: 'parseModel control: a node overwrites an instance a relationship steps into',
    flat: { 'a.c4': DUP + 'deployment {\n  n = node {\n    x = instanceOf app\n    x = node\n    z = instanceOf app\n  }\n  n.x.c -> n.z\n}\n' },
    expected: ['index'],
  },
  {
    name: 'parseModel control: a later document overwrites with a node the instance a relationship steps into',
    flat: {
      'a.c4': DUP + 'deployment {\n  n = node {\n    x = instanceOf app\n    z = instanceOf app\n  }\n  n.x.c -> n.z\n}\n',
      'b.c4': 'deployment {\n  extend n {\n    x = node\n  }\n}\n',
    },
    expected: ['index'],
  },
  {
    name: 'parseModel control: the instance a relationship steps into declared once',
    flat: { 'a.c4': DUP + 'deployment {\n  n = node {\n    x = instanceOf app\n    z = instanceOf app\n  }\n  n.x.c -> n.z\n}\n' },
    expected: ['index'],
  },
  // In the node body only the instance `x` of its own document is visible, so `x.c` links through it; the builder keeps the later node.
  {
    name: 'parseModel: a later document overwrites with a node the instance a relationship in the node body steps into',
    flat: {
      'a.c4': DUP + 'deployment {\n  n = node {\n    x = instanceOf app\n    z = instanceOf app\n    x.c -> z\n  }\n}\n',
      'b.c4': 'deployment {\n  extend n {\n    x = node\n  }\n}\n',
    },
    expected: 'failed',
  },
  {
    name: 'parseModel control: a relationship in the node body steps into the instance declared once',
    flat: { 'a.c4': DUP + 'deployment {\n  n = node {\n    x = instanceOf app\n    z = instanceOf app\n    x.c -> z\n  }\n}\n' },
    expected: ['index'],
  },
  {
    name: 'parseModel control: an instance whose element does not resolve leaves the node it duplicates',
    flat: { 'a.c4': DUP + 'deployment {\n  n = node {\n    x = node {\n      y = node\n    }\n    x = instanceOf ghost\n  }\n}\n' },
    expected: ['index'],
  },
  {
    name: 'parseModel: a node of an undeclared kind leaves the instance it duplicates the parent of a kept node',
    flat: { 'a.c4': DUP + 'deployment {\n  n = node {\n    x = instanceOf app\n    x = undeclared {\n      y = node\n    }\n  }\n}\n' },
    expected: 'failed',
  },
  {
    name: 'parseModel control: the child of a node of an undeclared kind is dropped',
    flat: { 'a.c4': DUP + 'deployment {\n  n = node {\n    u = undeclared {\n      y = node\n    }\n  }\n}\n' },
    expected: ['index'],
  },
  { name: 'parseModel: the child of a root node toString of an undeclared kind (audit)', flat: { 'a.c4': DSP + 'deployment {\n  toString = undeclared {\n    y = node\n  }\n}\n' }, expected: 'failed' },
  { name: 'parseModel: a deployment relationship to a node toString of an undeclared kind (audit)', flat: { 'a.c4': DSP + 'deployment {\n  n = node\n  toString = undeclared\n  n -> toString\n}\n' }, expected: 'failed' },
  // lc4m-15.76: LikeC4 looks up the element a deployment relationship steps into through an instance without its project.
  descendant('lc4m-15.76: a top-level relationship to an imported descendant through an instance, impl', { top: '  origin -> prod.replica.leaf\n' }, 'failed'),
  descendant('lc4m-15.76: a top-level relationship from an imported descendant through an instance, impl', { top: '  prod.replica.leaf -> origin\n' }, 'failed'),
  descendant('lc4m-15.76: a relationship through an instance of an imported descendant, impl', { top: '  origin -> prod.deep.leaf\n' }, 'failed'),
  descendant('lc4m-15.76: a relationship from an imported descendant through an instance of an imported descendant, impl', { top: '  prod.deep.leaf -> origin\n' }, 'failed'),
  descendant('lc4m-15.76: a relationship in the body of a node, impl', { prod: '    origin -> replica.leaf\n' }, 'failed'),
  descendant('lc4m-15.76: a relationship in the body of the instance, impl', { replica: 'origin -> replica.leaf' }, 'failed'),
  descendant('lc4m-15.76: a relationship in the body of an extend, impl', { after: 'deployment {\n  extend prod {\n    origin -> prod.replica.leaf\n  }\n}\n' }, 'failed'),
  descendant('lc4m-15.76: a relationship with two affected ends, impl', { top: '  prod.replica.leaf -> prod.deep.leaf\n' }, 'failed'),
  descendant('lc4m-15.76: two affected relationships, impl', { top: '  origin -> prod.replica.leaf\n  origin -> prod.deep.leaf\n' }, 'failed'),
  descendant('lc4m-15.76: a kept relationship to the instance declared before an affected one, impl', { top: '  origin -> prod.replica\n  origin -> prod.replica.leaf\n' }, 'failed'),
  descendant('lc4m-15.76 control: a relationship to the instance of an imported element, impl', { top: '  origin -> prod.replica\n' }, ['index', '__local']),
  descendant('lc4m-15.76 control: a relationship to the instance of an imported descendant, impl', { top: '  origin -> prod.deep\n' }, ['index', '__local']),
  descendant(
    'lc4m-15.76 control: a relationship to a descendant of a local element through an instance, impl',
    { model: '  svc = system {\n    part = system\n  }\n', prod: '    box = instanceOf svc\n', top: '  origin -> prod.box.part\n' },
    ['index', '__local', '__svc', '__svc_part'],
  ),
  descendant(
    'lc4m-15.76 control: a local root remote shadows the import, impl',
    { model: '  remote = system {\n    leaf = system\n  }\n', deep: false, top: '  origin -> prod.replica.leaf\n' },
    ['index', '__local', '__remote', '__remote_leaf'],
  ),
  descendant('lc4m-15.76 control: the source node of an undeclared kind drops the relationship, impl', { top: '  ghost = cache\n  ghost -> prod.replica.leaf\n' }, ['index', '__local']),
  descendant('lc4m-15.76 control: the target node of an undeclared kind drops the relationship, impl', { top: '  ghost = cache\n  prod.replica.leaf -> ghost\n' }, ['index', '__local']),
  descendant('lc4m-15.76: the source node of a declared kind keeps the relationship, impl', { kinds: '  deploymentNode cache\n', top: '  ghost = cache\n  ghost -> prod.replica.leaf\n' }, 'failed'),
  descendant('lc4m-15.76: the target node of a declared kind keeps the relationship, impl', { kinds: '  deploymentNode cache\n', top: '  ghost = cache\n  prod.replica.leaf -> ghost\n' }, 'failed'),
];

/** The fixture's mutator, and the native outcome of the same sources. */
async function load(fixture: Fixture) {
  if (fixture.flat) return { mutator: LikeC4Mutator.fromFiles(fixture.flat), native: await nativeGeneratedViews(fixture.flat) };
  const files: Files = {};
  const configs: Files = {};
  const configured = fixture.projects!.map((project) => ({
    root: project.name,
    config: {
      name: project.name,
      ...(project.implicitViews !== undefined && { implicitViews: project.implicitViews }),
      ...(project.include !== undefined && { include: { paths: project.include } }),
    },
  }));
  for (const { root, config } of configured) configs[`${root}/likec4.config.json`] = JSON.stringify(config);
  for (const project of fixture.projects!) {
    for (const [file, source] of Object.entries(project.files)) files[`${project.name}/${file}`] = source;
  }
  Object.assign(files, fixture.shared);
  const workspace = await LikeC4Workspace.fromFiles({ rootName: 'workspace', files, configs });
  return {
    mutator: workspace.bind(fixture.select),
    native: await nativeGeneratedViews(files, { select: fixture.select, configuredProjects: configured }),
  };
}

/** The error `write` throws; fails when it throws none. */
function refusal(write: () => unknown): unknown {
  try {
    write();
  } catch (error) {
    return error;
  }
  throw new Error('expected the write to be refused');
}

describe('P3 classifies ids as LikeC4 generates them (R072)', SLOW, () => {
  it.each(FIXTURES.map((fixture) => [fixture.name, fixture] as const))('%s', async (_name, fixture) => {
    const { mutator, native } = await load(fixture);
    if (fixture.expected === 'failed') {
      expect(native.kind).toBe('failed');
      const read = mutator.listComputedViews();
      await expect(read).rejects.toBeInstanceOf(GeneratedViewsUnavailableError);
      if (fixture.nativeMessage) await expect(read).rejects.toMatchObject({ detail: native.kind === 'failed' ? native.message : undefined });
    } else {
      expect(native).toMatchObject({ kind: 'views' });
      expect(native.kind === 'views' && native.views.map((view) => view.id)).toEqual(fixture.expected);
      expect((await mutator.listComputedViews()).map((view) => view.id)).toEqual(fixture.expected);
    }

    const authored = new Map<string, number>();
    for (const block of mutator.listViewsBlocks()) {
      for (const id of block.views) if (id !== null) authored.set(id, (authored.get(id) ?? 0) + 1);
    }
    const candidates = new Set([
      ...(fixture.expected === 'failed' ? [] : fixture.expected),
      ...(fixture.negatives ?? []),
      'index',
      'nope',
      ...mutator.listElements().map((element) => `__${element.fqn.replaceAll('.', '_')}`),
      ...authored.keys(),
    ]);
    const files = mutator.serialize();
    for (const id of candidates) {
      const count = authored.get(id) ?? 0;
      if (count === 0) {
        const error = refusal(() => mutator.removeView(id));
        expect(error, id).toBeInstanceOf(InvalidWriteError);
        expect(error, id).toMatchObject({ field: 'id' });
        if (fixture.expected === 'failed') expect(error, id).toMatchObject({ reason: 'generated-views-unavailable' });
        else if (fixture.expected.includes(id)) expect(error, id).toMatchObject({ reason: 'generated-view' });
        else {
          expect(error, id).not.toBeInstanceOf(ViewIdentityError);
          expect(error, id).not.toHaveProperty('reason');
        }
      } else if (count > 1) {
        const error = refusal(() => mutator.updateView(id, { title: 'Edited' }));
        expect(error, id).toBeInstanceOf(InvalidWriteError);
        expect(error, id).not.toBeInstanceOf(ViewIdentityError);
        expect(error, id).toMatchObject({ field: 'id' });
      } else if (fixture.unwritable?.includes(id)) {
        expect(mutator.getView(id), id).toMatchObject({ id });
        const error = refusal(() => mutator.updateView(id, { title: 'Edited' }));
        expect(error, id).toBeInstanceOf(InvalidWriteError);
        expect(error, id).not.toBeInstanceOf(ViewIdentityError);
      } else {
        const { mutator: fresh } = await load(fixture);
        fresh.updateView(id, { title: 'Edited' });
        expect(fresh.getView(id), id).toMatchObject({ id, title: 'Edited' });
      }
    }
    expect(mutator.serialize()).toEqual(files);
  });
});
